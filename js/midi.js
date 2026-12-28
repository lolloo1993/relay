'use strict';
/* MIDI ports and the clock that drives the gear (24 ticks per quarter note). */
(function (R) {
  const CLOCK = 0xf8;
  const START = 0xfa;
  const CONTINUE = 0xfb;
  const STOP = 0xfc;
  const LOOKAHEAD_MS = 120;
  const GEAR = /digitakt|minilogue|ep.?136|sidekick/i;

  const midi = (R.midi = { access: null });

  midi.init = async function () {
    if (midi.access) return;
    if (!navigator.requestMIDIAccess) throw new Error('This browser has no MIDI support. Use Chrome or Edge.');
    midi.access = await navigator.requestMIDIAccess();
    midi.access.onstatechange = () => { autoSelect(); midi.listen(); R.emit('devices'); };
    autoSelect();
    midi.listen();
  };

  /* Known gear is ticked the first time it shows up. What you untick afterwards stays unticked. */
  function autoSelect() {
    const seen = R.settings.midiSeen;
    const fresh = midi.outputs().map((o) => o.name).filter((name) => !seen.includes(name));
    if (!fresh.length) return;
    R.settings.midiSeen = [...seen, ...fresh];
    R.settings.midiOuts = [...new Set([...(R.settings.midiOuts || []), ...fresh.filter((name) => GEAR.test(name))])];
    R.saveSettings();
  }

  /* A mixer follows the clock but has nothing to start and makes no sound from a note. */
  midi.isMixer = (port) => /ep.?136|sidekick/i.test(port.name);
  midi.instruments = () => midi.selected().filter((o) => !midi.isMixer(o));

  midi.outputs = () => (midi.access ? [...midi.access.outputs.values()] : []);
  midi.selected = () => midi.outputs().filter((o) => (R.settings.midiOuts || []).includes(o.name) && o.state !== 'disconnected');

  midi.send = function (bytes, time) {
    for (const out of midi.selected()) {
      try {
        out.send(bytes, time);
      } catch (e) {
        console.warn('MIDI send failed', out.name, e);
      }
    }
  };

  /* Play/Stop pressed on the gear. */
  midi.listen = function () {
    for (const input of midi.access.inputs.values()) {
      input.onmidimessage = (e) => {
        const status = e.data[0];
        if (status === START || status === CONTINUE || status === STOP) R.engine.onGear(status === STOP ? 'stop' : 'start', e.timeStamp);
      };
    }
  };

  midi.note = function (channel, note, time, lengthMs) {
    const ch = (channel - 1) & 0x0f;
    midi.send([0x90 | ch, note, 120], time);
    midi.send([0x80 | ch, note, 0], time + lengthMs);
  };

  /*
   * Clock. While stopped it runs freely at the project tempo, so the gear can be played at that tempo.
   * While playing it is locked to the audio clock, so gear and backing tracks cannot drift apart.
   */
  const clock = (R.clock = { offset: null, next: null, anchor: null, ticks: 0, pendingStart: false, startSentAt: 0, end: null, ended: false });

  clock.interval = () => 60000 / (R.project.bpm * 24);

  /* offset: add it to an audio time (ms) to get the performance time at which that audio is heard */
  const readings = []; /* the browser's figure wobbles: go by the middle of the last half second */
  clock.sync = function () {
    const ctx = R.engine.ctx;
    const stamp = ctx.getOutputTimestamp ? ctx.getOutputTimestamp() : {};
    const raw = stamp.contextTime > 0
      ? stamp.performanceTime - stamp.contextTime * 1000
      : performance.now() - ctx.currentTime * 1000 + (ctx.outputLatency || 0) * 1000;
    readings.push(raw);
    if (readings.length > 31) readings.shift();
    const middle = [...readings].sort((a, b) => a - b)[readings.length >> 1];
    clock.offset = clock.offset === null || Math.abs(middle - clock.offset) > 40 ? middle : clock.offset * 0.95 + middle * 0.05;
  };
  clock.toPerf = (audioTime) => audioTime * 1000 + clock.offset;
  clock.toAudio = (perfTime) => (perfTime - clock.offset) / 1000;

  clock.pump = function () {
    clock.sync();
    const now = performance.now();
    const step = clock.interval();
    const horizon = now + LOOKAHEAD_MS;
    if (clock.next === null || clock.next < now - 100) clock.next = now + 5;
    for (;;) {
      const anchored = clock.anchor !== null;
      const beforeDownbeat = anchored && clock.ticks === 0 && clock.next < clock.toPerf(clock.anchor) - step / 2;
      if (anchored && !beforeDownbeat) {
        const at = clock.toPerf(clock.anchor + (clock.ticks * step) / 1000);
        if (at > horizon) break;
        /* a known end: Stop goes out just ahead of the beat that would follow it */
        if (clock.end !== null && at >= clock.toPerf(clock.end) - step / 2) {
          midi.send([STOP], clock.toPerf(clock.end) - 1);
          clock.anchor = clock.end = null;
          clock.ended = true;
          clock.next = at;
          continue;
        }
        if (clock.pendingStart) {
          clock.startSentAt = at - 1;
          midi.send([START], at - 1);
          clock.pendingStart = false;
        }
        midi.send([CLOCK], at);
        clock.ticks++;
        clock.next = at + step;
      } else {
        if (clock.next > horizon) break;
        midi.send([CLOCK], clock.next);
        clock.next += step;
      }
    }
  };

  /* Put the clock's downbeat on an audio time; optionally tell the gear to start there. */
  clock.lock = function (audioTime, sendStart) {
    clock.anchor = audioTime;
    clock.ticks = 0;
    clock.pendingStart = sendStart;
    clock.end = null;
    clock.ended = false;
  };
  clock.stopAt = (audioTime) => { clock.end = audioTime; };

  /* First tick of the running grid at or after a moment: where a gear started by hand begins. */
  clock.tickAfter = function (perfTime) {
    const step = clock.interval();
    return clock.next - Math.floor(Math.max(0, clock.next - perfTime) / step) * step;
  };

  clock.stop = function (sendStop) {
    const nothingToStop = clock.pendingStart || clock.ended;
    clock.pendingStart = clock.ended = false;
    clock.anchor = clock.end = null;
    /* a queued Start must not arrive after the Stop */
    if (sendStop && !nothingToStop) midi.send([STOP], Math.max(performance.now(), clock.startSentAt + 2));
  };
})(window.Relay);
