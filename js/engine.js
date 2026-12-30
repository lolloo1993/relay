'use strict';
/* Audio: input capture, playback, loop, metronome, recording. */
(function (R) {
  const RATE = 48000;
  const PRE = 0.01; /* cut points sit this far before the bar line so attacks survive */
  const TAKE_PREROLL = 0.03;

  const WORKLET = `
    class RelayCapture extends AudioWorkletProcessor {
      constructor() { super(); this.reset(); }
      reset() { this.l = new Float32Array(1024); this.r = new Float32Array(1024); this.n = 0; }
      process(inputs) {
        const input = inputs[0];
        if (this.n === 0) this.frame = currentFrame;
        /* the first two channels only: a mixer's other channels must not be blended in */
        if (input && input[0]) { this.l.set(input[0], this.n); this.r.set(input[1] || input[0], this.n); this.channels = input.length; }
        this.n += 128;
        if (this.n >= 1024) {
          this.port.postMessage({ frame: this.frame, channels: this.channels, l: this.l, r: this.r }, [this.l.buffer, this.r.buffer]);
          this.reset();
        }
        return true;
      }
    }
    registerProcessor('relay-capture', RelayCapture);
  `;

  const E = (R.engine = {
    ctx: null, stream: null, state: 'stopped', cursorBar: 0, click: false,
    armed: false, stoppedAt: 0, run: null, level: 0, frames: 0,
  });
  const captures = new Set();
  const recent = []; /* the last half second of input, so a take can begin at a downbeat just passed */
  const gains = new Map();
  let starting = null;
  let inputNode = null;

  const blobUrl = (code) => URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));

  E.init = function () {
    if (!starting) {
      starting = (async () => {
        const ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
        await ctx.audioWorklet.addModule(blobUrl(WORKLET));
        E.master = ctx.createGain();
        E.out = ctx.createGain();
        E.master.connect(E.out).connect(ctx.destination);
        E.monitor = ctx.createGain();
        E.monitor.gain.value = 0; /* set once the devices are known */
        E.monitor.channelCount = 2;
        E.monitor.channelCountMode = 'explicit';
        E.monitor.connect(E.out);
        /* 'max': the capture sees every channel as it comes, with no mixing on the way */
        E.capture = new AudioWorkletNode(ctx, 'relay-capture', { numberOfInputs: 1, numberOfOutputs: 1, channelCountMode: 'max' });
        const silent = ctx.createGain();
        silent.gain.value = 0;
        E.capture.connect(silent).connect(ctx.destination);
        /* After 30 s of pure silence Chrome swaps the real output for a stand-in, which upsets the timing and
           the recording. An inaudible trace of signal (-100 dB) keeps the real output running. */
        const awake = ctx.createConstantSource();
        awake.offset.value = 1e-5;
        awake.connect(ctx.destination);
        awake.start();
        E.capture.port.onmessage = (e) => onChunk(e.data);
        E.ctx = ctx;
        const ticker = new Worker(blobUrl('setInterval(() => postMessage(0), 15);'));
        ticker.onmessage = tick;
        R.emit('audio');
      })().catch((e) => { starting = null; throw e; });
    }
    return starting.then(() => E.ctx.resume());
  };

  /* ---- input ---- */
  E.openInput = async function (deviceId) {
    await E.init();
    /* ask for every channel: left to make stereo of a mixer's 8, the browser blends them all together */
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 8 }, sampleRate: RATE, latency: 0 };
    if (deviceId) audio.deviceId = { exact: deviceId };
    const stream = await navigator.mediaDevices.getUserMedia({ audio });
    E.closeInput();
    E.stream = stream;
    E.inputChannels = 0; /* known once audio arrives */
    inputNode =E.ctx.createMediaStreamSource(stream);
    inputNode.connect(E.capture);
    inputNode.connect(E.monitor);
    const track = stream.getAudioTracks()[0];
    E.inputLabel = track.label;
    track.onended = () => { E.closeInput(); R.toast('The audio input was disconnected.', { warn: true }); R.emit('devices'); };
    R.emit('devices');
  };
  E.closeInput = function () {
    if (inputNode) inputNode.disconnect();
    if (E.stream) E.stream.getTracks().forEach((t) => t.stop());
    inputNode = null;
    E.stream = null;
  };

  E.setOutput = async function (deviceId) {
    if (E.ctx && E.ctx.setSinkId) await E.ctx.setSinkId(!deviceId || deviceId === 'default' ? '' : deviceId);
  };

  /* The EP-136 sends whatever the computer plays into it straight back on the channels being recorded. */
  const MIXER = /ep.?136|sidekick/i;
  E.defaultOutputName = () => (E.defaultOutputLabel || '').replace(/^[^-]+ - /, '');
  E.loops = () => MIXER.test(E.inputLabel || '') && MIXER.test(E.outputLabel || E.defaultOutputName());

  /* Monitoring into such a loop would feed back on itself, so it stays off there. */
  E.setMonitor = (on) => { if (E.monitor) E.monitor.gain.value = on && E.defaultOutputLabel !== undefined && !E.loops() ? 1 : 0; };
  R.on('devices', () => E.setMonitor(R.settings.monitor));

  function onChunk(chunk) {
    let peak = 0;
    for (let i = 0; i < chunk.l.length; i += 4) peak = Math.max(peak, Math.abs(chunk.l[i]), Math.abs(chunk.r[i]));
    E.level = Math.max(peak, E.level * 0.85);
    E.frames = chunk.frame + chunk.l.length;
    recent.push(chunk);
    if (recent.length > 24) recent.shift();
    captures.forEach((c) => c.chunks.push(chunk));
    if (chunk.channels && chunk.channels !== E.inputChannels) {
      E.inputChannels = chunk.channels;
      /* monitor the same two channels that are recorded; a mono input still goes to both ears */
      E.monitor.channelInterpretation = chunk.channels > 2 ? 'discrete' : 'speakers';
      R.emit('devices');
    }
  }

  E.startCapture = function () {
    const c = { chunks: [...recent] };
    captures.add(c);
    return c;
  };
  E.endCapture = (c) => captures.delete(c);

  E.waitFor = async function (audioTime) {
    const target = audioTime * E.ctx.sampleRate;
    for (let i = 0; i < 400 && E.frames < target; i++) await R.sleep(10);
  };

  /* Cut [from, to) in seconds of audio time out of a capture, as two channels. */
  E.slice = function (capture, from, to) {
    const a = Math.round(from * E.ctx.sampleRate);
    const n = Math.max(0, Math.round(to * E.ctx.sampleRate) - a);
    const l = new Float32Array(n);
    const r = new Float32Array(n);
    for (const c of capture.chunks) {
      const lo = Math.max(a, c.frame);
      const hi = Math.min(a + n, c.frame + c.l.length);
      if (hi <= lo) continue;
      l.set(c.l.subarray(lo - c.frame, hi - c.frame), lo - a);
      r.set(c.r.subarray(lo - c.frame, hi - c.frame), lo - a);
    }
    return [l, r];
  };

  /* ---- latency correction ---- */
  E.latencyKey = () => `${E.inputLabel || R.settings.inputLabel}|${E.outputLabel || ''}`;
  E.latencyMeasured = () => R.settings.latency[E.latencyKey()] !== undefined;
  E.latencyMs = function () {
    if (E.latencyMeasured()) return R.settings.latency[E.latencyKey()];
    if (!E.ctx) return 0;
    const input = E.stream ? E.stream.getAudioTracks()[0].getSettings().latency || 0.01 : 0.01;
    return Math.round(((E.ctx.outputLatency || 0) + (E.ctx.baseLatency || 0) + input) * 1000);
  };

  /* ---- playback ---- */
  E.barSeconds = () => (60 / R.project.bpm) * 4;
  E.loopRange = function () {
    const loop = R.project.loop;
    return loop.on ? { start: loop.startBar * E.barSeconds(), end: loop.endBar * E.barSeconds() } : null;
  };

  function gainFor(track) {
    if (!gains.has(track.id)) {
      const g = E.ctx.createGain();
      g.gain.value = R.store.audible(track) ? track.volume : 0;
      g.connect(E.master);
      gains.set(track.id, g);
    }
    return gains.get(track.id);
  }
  E.applyMix = function () {
    if (!E.ctx) return;
    /* a deleted track goes silent at once, even mid-playback */
    for (const [id, g] of gains) {
      const t = R.project.tracks.find((x) => x.id === id);
      g.gain.setTargetAtTime(t && R.store.audible(t) ? t.volume : 0, E.ctx.currentTime, 0.015);
    }
  };
  R.on('mix', E.applyMix);

  /* Play project time [from, to) of one track, with `from` sounding at audio time `at`. */
  function playSlice(run, track, clip, at, from, to) {
    const clipStart = clip.at + track.nudge / 1000;
    const buffer = R.store.toBuffer(track);
    const lo = Math.max(from - PRE, clipStart);
    const hi = Math.min(to - PRE, clipStart + clip.len);
    let when = at + (lo - from);
    let offset = clip.from + (lo - clipStart);
    let length = hi - lo;
    const late = E.ctx.currentTime + 0.003 - when;
    if (late > 0) { when += late; offset += late; length -= late; }
    if (length <= 0.008) return;
    const src = E.ctx.createBufferSource();
    const fade = E.ctx.createGain();
    src.buffer = buffer;
    fade.gain.setValueAtTime(0, when);
    fade.gain.linearRampToValueAtTime(1, when + 0.003);
    fade.gain.setValueAtTime(1, when + length - 0.003);
    fade.gain.linearRampToValueAtTime(0, when + length);
    src.connect(fade).connect(gainFor(track));
    src.start(when, offset, length);
    run.sources.push(src);
    src.onended = () => { run.sources = run.sources.filter((s) => s !== src); };
  }

  function playSegment(run, at, from, to) {
    if (R.settings.playMode === 'gear') return; /* only the gear starts: the tracks stay silent */
    for (const t of R.project.tracks) for (const c of t.clips) playSlice(run, t, c, at, from, to);
    run.segmentEnd = to === Infinity ? Infinity : at + (to - from);
  }

  E.beep = function (at, freq, length, level, list) {
    const osc = E.ctx.createOscillator();
    const gain = E.ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(level, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + length);
    osc.connect(gain).connect(E.out);
    osc.start(at);
    osc.stop(at + length);
    if (list) list.push(osc);
  };

  /* ---- transport ---- */
  E.start = async function ({ record = false, gearTime = null } = {}) {
    if (E.state !== 'stopped' || E.busy) return;
    E.busy = true;
    try {
      await E.init();
      if (record && !E.stream) { R.emit('need-setup'); return; }
      if (record && E.loops()) R.toast('Relay is playing into the EP-136, so its own sound gets recorded again. Change Sound out under ⚙ Gear.', { warn: true });
      R.clock.sync();
      const bar = E.barSeconds();
      const loop = E.loopRange();
      const pos = loop ? loop.start : E.cursorBar * bar;
      /* t0: when the downbeat is heard. A gear started by hand began when Play was pressed, which is
         just behind us: playback and recording pick up from there. */
      const t0 = gearTime === null
        ? E.ctx.currentTime + 0.25 + (record ? bar : 0)
        : R.clock.toAudio(gearTime);
      const beat = bar / 4;
      const run = (E.run = {
        t0, pos, loop, record, sources: [], clicks: [], startedAt: performance.now(),
        nextClick: t0 + (Math.ceil(pos / beat - 1e-6) * beat - pos),
        capture: record ? E.startCapture() : null,
      });
      E.state = !record ? 'playing' : gearTime === null ? 'countin' : 'recording';
      if (record && gearTime === null) {
        for (let i = 0; i < 4; i++) E.beep(t0 - bar + i * beat, i ? 1000 : 1600, 0.06, 0.4, run.clicks);
      }
      playSegment(run, t0, pos, loop ? loop.end : Infinity);
      R.clock.startAt(gearTime === null && R.settings.playMode !== 'relay' ? t0 : null);
      if (record && loop && R.settings.playMode !== 'relay') R.clock.stopAt(t0 + (loop.end - pos));
      R.emit('state');
    } finally {
      E.busy = false;
    }
  };

  E.play = () => E.start();
  E.record = () => E.start({ record: true });

  E.stop = function ({ fromGear = false, atEnd = false } = {}) {
    const run = E.run;
    if (!run) return;
    const end = atEnd ? run.t0 + (run.loop.end - run.pos) : R.clock.toAudio(performance.now());
    E.run = null;
    E.state = 'stopped';
    if (!fromGear) E.stoppedAt = performance.now();
    [...run.sources, ...run.clicks].forEach((s) => { try { s.stop(); } catch (e) { /* already ended */ } });
    R.clock.stop(R.settings.playMode !== 'relay' && !fromGear);
    if (run.capture) finishTake(run, end);
    R.emit('state');
  };

  /* Play, from the app or the gear, also records while "Rec on Play" is on. */
  E.toggle = () => (E.state === 'stopped' ? E.start({ record: E.armed }) : E.stop());

  /* Restart after the loop or position changed while running. */
  E.restart = function () {
    if (E.state !== 'playing') return;
    E.stop();
    E.play();
  };

  async function finishTake(run, end) {
    if (end - run.t0 < 0.25) {
      E.endCapture(run.capture);
      R.toast('Stopped before anything was recorded.');
      return;
    }
    const comp = E.latencyMs() / 1000;
    await E.waitFor(end + comp);
    const [l, r] = E.slice(run.capture, run.t0 + comp - TAKE_PREROLL, end + comp);
    E.endCapture(run.capture);
    const mode = R.settings.channelMode;
    let channels = [l, r];
    if (mode === 'left') channels = [l];
    if (mode === 'right') channels = [r];
    if (mode === 'mono') channels = [l.map((v, i) => (v + r[i]) / 2)];
    let peak = 0;
    for (const c of channels) for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]));
    R.store.addTrack({ offset: run.pos - TAKE_PREROLL, channels, sampleRate: E.ctx.sampleRate });
    if (peak < 0.003) R.toast('That take is silent. Check the input and level in Setup.', { warn: true });
    else if (peak >= 0.999) R.toast('That take clipped. Turn your gear down a little.', { warn: true });
  }

  E.onGear = function (what, time) {
    if (!R.settings.follow || !E.ctx) return;
    /* set to start the instrument only: its own Play leaves Relay alone, unless it is to record */
    if (what === 'start' && R.settings.playMode === 'gear' && !E.armed) return;
    /* a Start right after our own Stop is an echo of a Start we had already queued */
    if (what === 'start' && E.state === 'stopped' && performance.now() - E.stoppedAt > 250) E.start({ record: E.armed, gearTime: time || performance.now() });
    else if (what === 'stop' && E.run && performance.now() - E.run.startedAt > 500) E.stop({ fromGear: true });
  };

  function tick() {
    R.clock.pump();
    const run = E.run;
    if (!run) return;
    const now = E.ctx.currentTime;
    if (E.state === 'countin' && now >= run.t0) { E.state = 'recording'; R.emit('state'); }
    const recordingPass = run.record && run.loop;
    if (run.loop && !run.record && run.segmentEnd - now < 0.3) playSegment(run, run.segmentEnd, run.loop.start, run.loop.end);
    const beat = E.barSeconds() / 4;
    while (run.nextClick < now + 0.15) {
      const last = recordingPass ? run.t0 + (run.loop.end - run.pos) : Infinity;
      if (E.click && run.nextClick >= now - 0.02 && run.nextClick < last - 0.02) {
        const beatIndex = Math.round((run.pos + run.nextClick - run.t0) / beat);
        E.beep(run.nextClick, beatIndex % 4 ? 1000 : 1600, 0.05, 0.3, run.clicks);
      }
      run.nextClick += beat;
    }
    /* with a loop set, recording is exactly one pass */
    if (recordingPass && R.clock.toAudio(performance.now()) >= run.t0 + (run.loop.end - run.pos)) E.stop({ atEnd: true });
  }

  /* Project time that is being heard right now. */
  E.position = function () {
    const run = E.run;
    if (!run) return E.loopRange() ? E.loopRange().start : E.cursorBar * E.barSeconds();
    let pos = run.pos + (R.clock.toAudio(performance.now()) - run.t0);
    if (run.loop && pos >= run.loop.end) pos = run.loop.start + ((pos - run.loop.start) % (run.loop.end - run.loop.start));
    return Math.max(0, E.state === 'countin' ? run.pos : pos);
  };
})(window.Relay);
