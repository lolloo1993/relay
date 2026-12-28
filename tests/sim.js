'use strict';
/*
 * Simulated gear, loaded only with ?sim in the address. It stands in for the MIDI port and the
 * audio input: a "synth" that beeps on test notes and on every beat of the MIDI clock, with a
 * known delay, so recording alignment can be checked without hardware. Nothing reaches the speakers.
 */
(function (R) {
  const E = R.engine;
  const sim = (window.sim = { delay: 0.08, bleed: 0, log: [], running: false, ticks: 0, deaf: false });
  let dest = null;
  let bleedGain = null;
  let click = null;

  R.on('audio', () => {
    const ctx = E.ctx;
    dest = ctx.createMediaStreamDestination();
    E.out.disconnect();
    const silent = ctx.createGain();
    silent.gain.value = 0;
    E.out.connect(silent).connect(ctx.destination);
    bleedGain = ctx.createGain();
    bleedGain.gain.value = sim.bleed;
    E.out.connect(bleedGain).connect(dest);
    click = ctx.createBuffer(1, 1440, ctx.sampleRate);
    const data = click.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = 0.7 * Math.cos((2 * Math.PI * 300 * i) / ctx.sampleRate) * (1 - i / data.length);
  });
  sim.setBleed = (v) => { sim.bleed = v; if (bleedGain) bleedGain.gain.value = v; };

  function play(perfTime) {
    if (sim.deaf || !dest) return;
    const src = E.ctx.createBufferSource();
    src.buffer = click;
    src.connect(dest);
    src.start(Math.max(E.ctx.currentTime, R.clock.toAudio(perfTime) + sim.delay));
  }

  const port = {
    id: 'sim-out', name: 'Digitakt (simulated)', state: 'connected',
    open: () => Promise.resolve(),
    send(data, time) {
      const at = time === undefined ? performance.now() : time;
      const status = data[0];
      sim.log.push({ status, at, sent: performance.now() });
      if (sim.log.length > 20000) sim.log.splice(0, 10000);
      if (status === 0xfa) { sim.running = true; sim.ticks = 0; }
      else if (status === 0xfc) sim.running = false;
      else if (status === 0xf8 && sim.running) { if (sim.ticks % 24 === 0) play(at); sim.ticks++; }
      else if ((status & 0xf0) === 0x90) play(at);
    },
  };
  const inPort = { id: 'sim-in', name: 'Digitakt (simulated)', state: 'connected', onmidimessage: null };
  /* A button on the gear: like a clock slave, it starts on the first tick after the press. */
  sim.press = (what) => {
    const now = performance.now();
    if (what === 'stop') sim.running = false;
    else {
      sim.running = true;
      sim.ticks = 0;
      /* ticks already queued for later than the press have to be played now */
      sim.log.filter((m) => m.status === 0xf8 && m.at >= now).forEach((m) => { if (sim.ticks++ % 24 === 0) play(m.at); });
    }
    inPort.onmidimessage({ data: [what === 'stop' ? 0xfc : 0xfa], timeStamp: now });
  };

  const access = { inputs: new Map([['in', inPort]]), outputs: new Map([['out', port]]), onstatechange: null };
  /* Plug in another silent MIDI device (a mixer, say) while the page is open. */
  sim.plug = (name) => {
    access.outputs.set(name, { id: name, name, state: 'connected', open: () => Promise.resolve(), send() {} });
    access.onstatechange?.();
  };
  Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: () => Promise.resolve(access) });
  navigator.mediaDevices.getUserMedia = () => {
    const stream = dest.stream.clone();
    Object.defineProperty(stream.getAudioTracks()[0], 'label', { value: 'Digitakt (simulated)' });
    return Promise.resolve(stream);
  };
  navigator.mediaDevices.enumerateDevices = () => Promise.resolve([
    { kind: 'audioinput', deviceId: 'sim-in', label: 'Digitakt (simulated)' },
    { kind: 'audiooutput', deviceId: 'sim-out', label: 'Speakers (simulated)' },
  ]);
})(window.Relay);
