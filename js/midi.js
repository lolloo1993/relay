'use strict';
/* MIDI ports, and Play/Stop to and from the gear. No MIDI clock: the gear keeps its own tempo. */
(function (R) {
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

  /* A mixer has nothing to start and makes no sound from a note. */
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
   * Timing: converts between audio time and the browser's clock, and sends Start and Stop at the
   * right moment. Set the gear to the project's BPM by hand.
   */
  const clock = (R.clock = { offset: null, start: null, end: null, startSentAt: 0, ended: false });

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
    const horizon = performance.now() + LOOKAHEAD_MS;
    if (clock.start !== null && clock.toPerf(clock.start) <= horizon) {
      clock.startSentAt = clock.toPerf(clock.start);
      midi.send([START], clock.startSentAt);
      clock.start = null;
    }
    if (clock.end !== null && clock.toPerf(clock.end) <= horizon) {
      midi.send([STOP], clock.toPerf(clock.end) - 1); /* just ahead of the beat that would follow */
      clock.end = null;
      clock.ended = true;
    }
  };

  /* Send Start when the audio reaches this time; null when the gear is already running or stays still. */
  clock.startAt = function (audioTime) {
    clock.start = audioTime;
    clock.end = null;
    clock.ended = false;
  };
  clock.stopAt = (audioTime) => { clock.end = audioTime; };

  clock.stop = function (sendStop) {
    const nothingToStop = clock.start !== null || clock.ended;
    clock.start = clock.end = null;
    clock.ended = false;
    /* a queued Start must not arrive after the Stop */
    if (sendStop && !nothingToStop) midi.send([STOP], Math.max(performance.now(), clock.startSentAt + 2));
  };
})(window.Relay);
