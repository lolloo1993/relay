'use strict';
/* Picking devices, quick presets and the timing check. */
(function (R) {
  const S = (R.setup = {});
  const E = R.engine;
  const s = R.settings;

  const PRESETS = {
    digi: { name: 'Digitakt', input: /digitakt/i, output: /digitakt/i, midi: /digitakt/i },
    combo: { name: 'Digitakt + EP-136', input: /ep.?136|sidekick/i, output: 'default', midi: /digitakt/i },
    xd: { name: 'Minilogue XD', midi: /minilogue/i },
  };
  let connecting = null;
  S.connected = false;

  /* Windows lists the default device twice more, under aliases that move when the default changes. */
  async function devices() {
    const list = await navigator.mediaDevices.enumerateDevices();
    const real = (kind) => list.filter((d) => d.kind === kind && d.deviceId !== 'default' && d.deviceId !== 'communications');
    /* the 'default' alias names the device Windows is using right now */
    E.defaultOutputLabel = list.find((d) => d.kind === 'audiooutput' && d.deviceId === 'default')?.label || '';
    return { inputs: real('audioinput'), outputs: real('audiooutput') };
  }
  const saved = (list, id, label) => list.find((d) => d.deviceId === id && d.label === label) || list.find((d) => label && d.label === label);
  const guess = (list) => [/ep.?136|sidekick/i, /digitakt/i].map((re) => list.find((d) => re.test(d.label))).find(Boolean);

  async function useInput(device, remember = true) {
    await E.openInput(device.deviceId);
    if (remember) { s.inputId = device.deviceId; s.inputLabel = device.label; R.saveSettings(); }
  }
  async function useOutput(device, remember = true) {
    const id = device ? device.deviceId : 'default';
    try {
      await E.setOutput(id);
    } catch (e) {
      R.toast('Could not switch the output: ' + e.message, { warn: true });
      return;
    }
    E.outputLabel = !device || id === 'default' ? '' : device.label;
    if (remember) { s.outputId = id; s.outputLabel = E.outputLabel; R.saveSettings(); }
  }

  async function connect() {
    await E.init();
    try {
      await R.midi.init();
    } catch (e) {
      R.toast('MIDI is not available: ' + e.message, { warn: true });
    }
    try {
      if (!E.stream) await E.openInput(null); /* first call asks for permission and reveals device names */
      const { inputs, outputs } = await devices();
      const preferred = s.inputLabel;
      const wanted = saved(inputs, s.inputId, preferred);
      const input = wanted || guess(inputs);
      if (input) await useInput(input, !preferred);
      if (preferred && !wanted) R.toast(`"${preferred}" is not connected, using "${E.inputLabel}".`, { warn: true });
      let output = saved(outputs, s.outputId, s.outputLabel);
      if (!s.configured && input && /digitakt/i.test(input.label)) output = outputs.find((d) => /digitakt/i.test(d.label));
      if (output) await useOutput(output, !s.configured);
      else if (s.outputLabel) R.toast(`"${s.outputLabel}" is not connected, playing on the computer default.`, { warn: true });
      s.configured = true;
      R.saveSettings();
      S.connected = true;
    } catch (e) {
      R.toast('No audio input: allow microphone access for this page (that covers line and USB inputs).', { warn: true });
    }
    R.emit('devices');
  }
  S.connect = function () {
    if (S.connected && E.stream) return E.init();
    if (!connecting) connecting = connect().finally(() => { connecting = null; });
    return connecting;
  };

  /* ---- dialog ---- */
  const $ = (id) => R.$('#' + id);
  function options(select, list, current, extra) {
    select.textContent = '';
    if (extra) select.add(new Option(extra, 'default'));
    list.forEach((d) => select.add(new Option(d.label || 'Unnamed device', d.deviceId)));
    if (!extra && current && !list.some((d) => d.label === current)) select.add(new Option(current, '', true, true));
    const match = [...select.options].find((o) => o.text === current);
    if (match) match.selected = true;
  }

  S.refresh = async function () {
    if (!$('setup').open) return;
    const { inputs, outputs } = await devices();
    options($('sIn'), inputs, E.inputLabel);
    const usual = E.defaultOutputName();
    options($('sOut'), outputs, E.outputLabel, 'Computer default' + (usual ? ` (${usual})` : ''));
    const loops = E.loops();
    $('sLoop').textContent = loops
      ? 'The EP-136 sends everything the computer plays into it straight back, so backing tracks and the click would be recorded again. Choose the laptop speakers here and plug headphones into the laptop.'
      : '';
    $('sMonitor').disabled = loops;
    $('sOut').disabled = !(E.ctx && E.ctx.setSinkId);
    $('sName').value = s.name;
    $('sMode').value = s.channelMode;
    const n = E.inputChannels;
    $('sInCh').textContent = n ? `The browser hands Relay ${n} channel${n > 1 ? 's' : ''}${n > 2 ? '; the first two are recorded' : ''}.` : '';
    $('sFollow').checked = s.follow;
    $('sMonitor').checked = s.monitor;
    $('sChan').value = s.testChannel;
    $('sLatency').value = E.latencyMs();
    $('sLatencyNote').textContent = E.latencyMeasured() ? 'measured or set by you' : 'estimate, run the check';
    const box = $('sMidi');
    box.textContent = '';
    for (const out of R.midi.outputs()) {
      const label = document.createElement('label');
      label.className = 'check';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = (s.midiOuts || []).includes(out.name);
      input.onchange = () => {
        const names = new Set(s.midiOuts || []);
        if (input.checked) names.add(out.name); else names.delete(out.name);
        s.midiOuts = [...names];
        R.saveSettings();
        R.emit('devices');
      };
      label.append(input, ' ' + out.name);
      box.appendChild(label);
    }
    if (!box.children.length) box.textContent = 'No MIDI gear found. Plug it in via USB and close other music software.';
  };

  async function preset(key) {
    const p = PRESETS[key];
    const { inputs, outputs } = await devices();
    const missing = [];
    if (p.input) {
      const input = inputs.find((d) => p.input.test(d.label));
      if (input) await useInput(input); else missing.push('audio input');
    }
    let moved = '';
    if (p.output === 'default') {
      /* Windows often makes the EP-136 its speaker when you plug it in: then play somewhere else */
      let other = null;
      if (/ep.?136|sidekick/i.test(E.defaultOutputName())) {
        const free = outputs.filter((d) => !/ep.?136|sidekick|digitakt/i.test(d.label));
        other = free.find((d) => /speaker|lautsprecher|headphone|kopfh|realtek/i.test(d.label)) || free[0] || null;
      }
      await useOutput(other);
      if (other) moved = ` Relay now plays on ${other.label}: plug headphones into the laptop, because sound played into the EP-136 gets recorded.`;
    } else if (p.output) {
      const output = outputs.find((d) => p.output.test(d.label));
      if (output) await useOutput(output); else missing.push('audio output');
    }
    const ports = R.midi.outputs().filter((o) => p.midi.test(o.name));
    if (ports.length) s.midiOuts = ports.map((o) => o.name); else missing.push('MIDI');
    s.channelMode = 'stereo';
    R.saveSettings();
    R.emit('devices');
    /* shown inside the dialog: toasts would sit behind it */
    const note = $('sPresetNote');
    note.className = 'result ' + (missing.length ? 'warn' : 'ok');
    const noDigi = key === 'combo' && missing.includes('MIDI');
    note.textContent = missing.length
      ? `${p.name}: no ${missing.join(' or ')} found. ` + (noDigi
        ? 'The Digitakt needs its own USB cable to the laptop, even with its sound going through the EP-136.'
        : 'Is it plugged in, switched on and in the right USB mode?')
      : `${p.name} selected.` + moved + (key === 'xd' ? ' Now pick your audio interface as Sound in.' : '');
  }

  /* ---- timing check ---- */
  function toneLevel(x, rate, freq) {
    const n = Math.round(rate * 0.02);
    const c = 2 * Math.cos((2 * Math.PI * freq) / rate);
    let max = 0;
    for (let start = 0; start + n <= x.length; start += n) {
      let a = 0;
      let b = 0;
      for (let i = start; i < start + n; i++) { const v = x[i] + c * a - b; b = a; a = v; }
      max = Math.max(max, (Math.sqrt(Math.max(0, a * a + b * b - c * a * b)) * 2) / n);
    }
    return max;
  }
  const peakOf = (channels) => channels.reduce((m, c) => c.reduce((p, v) => Math.max(p, Math.abs(v)), m), 0);
  const mix = ([l, r]) => l.map((v, i) => (v + r[i]) / 2);

  S.check = async function (report) {
    if (!E.stream) throw new Error('No audio input connected.');
    if (E.state !== 'stopped') E.stop();
    R.clock.sync();
    const rate = E.ctx.sampleRate;
    const capture = E.startCapture();
    try {
      report('Listening to the input...');
      await R.sleep(600);
      const beepAt = E.ctx.currentTime + 0.1;
      E.beep(beepAt, 1000, 0.3, 0.5);
      await E.waitFor(beepAt + 0.9);
      const quiet = E.slice(capture, beepAt - 0.4, beepAt);
      const during = E.slice(capture, beepAt, beepAt + 0.8);
      const tone = toneLevel(mix(during), rate, 1000);
      const result = { bleed: tone > 0.004 && tone > 8 * toneLevel(mix(quiet), rate, 1000), latency: null, problem: '' };
      const noise = peakOf(quiet);
      if (!R.midi.instruments().length) {
        result.problem = R.midi.selected().length
          ? 'Timing not measured: only the EP-136 is ticked, and it makes no sound from a test note. Plug the Digitakt into the laptop with its own USB cable (its sound can stay in the EP-136), then run the check again.'
          : 'Timing not measured: no instrument is ticked under MIDI.';
        return result;
      }

      const found = [];
      let heard = noise;
      let busy = 0;
      const threshold = Math.max(noise * 4, 0.02);
      for (let k = 0; k < 5; k++) {
        report(`Playing test note ${k + 1} of 5...`);
        const at = E.ctx.currentTime + 0.3;
        R.midi.note(s.testChannel, 60, R.clock.toPerf(at), 150);
        await E.waitFor(at + 0.6);
        const [l, r] = E.slice(capture, at - 0.02, at + 0.55);
        heard = Math.max(heard, peakOf([l, r]));
        const onset = l.findIndex((v, i) => Math.abs(v) > threshold || Math.abs(r[i]) > threshold);
        if (onset >= 0 && onset < rate * 0.005) busy++;
        else if (onset >= 0) found.push((onset / rate - 0.02) * 1000);
        await R.sleep(400);
      }
      found.sort((a, b) => a - b);
      const median = found[Math.floor(found.length / 2)];
      const close = found.filter((v) => Math.abs(v - median) <= 8);
      if (busy >= 3) result.problem = 'Something is already making sound. Stop the sequencer and try again.';
      else if (heard < 0.001) {
        /* below -60 dB the input is as good as unplugged */
        result.silent = true;
        result.problem = `No sound at all arrived from ${E.inputLabel}. ` + (/ep.?136|sidekick/i.test(E.inputLabel)
          ? "On the EP-136, push up the fader of the Digitakt's channel: USB carries the main mix, while cue headphones play a channel even with its fader down. The level bar above must move when you hit a pad."
          : 'Check the audio cable and the volume. The level bar above must move when you hit a pad.');
      }
      else if (!found.length) {
        const names = R.midi.instruments().map((o) => o.name).join(', ');
        result.problem = `The test note was not heard. It went to ${names} on channel ${s.testChannel}, listening on ${E.inputLabel}. Check that RECEIVE NOTES is on, the volume is up, and the level bar moves when you hit a pad.`;
      }
      else if (close.length < 3) result.problem = 'The results varied too much. Use a sound with a sharp start and try again.';
      else {
        result.latency = Math.max(0, Math.round(close.reduce((a, b) => a + b, 0) / close.length));
        s.latency[E.latencyKey()] = result.latency;
        R.saveSettings();
      }
      return result;
    } finally {
      E.endCapture(capture);
    }
  };

  async function runCheck() {
    const box = $('sResult');
    const button = $('sCheck');
    button.disabled = true;
    box.className = 'result';
    try {
      const r = await S.check((msg) => { box.textContent = msg; });
      const lines = [];
      if (r.latency !== null) lines.push(`Timing measured: ${r.latency} ms. New takes are shifted by that much.`);
      else lines.push(r.problem);
      /* a silent input says nothing about leaks either way */
      if (r.bleed) lines.push('Warning: the input hears the output, so backing tracks would be recorded again. Listen on a different output (or headphones) and re-run.');
      else if (!r.silent) lines.push('Good: the output is not leaking into the input.');
      box.textContent = lines.join('\n');
      box.classList.add(r.latency !== null && !r.bleed ? 'ok' : 'warn');
    } catch (e) {
      box.textContent = e.message;
      box.classList.add('warn');
    }
    button.disabled = false;
    S.refresh();
    R.emit('devices');
  }

  S.open = async function () {
    await S.connect();
    const dialog = $('setup');
    if (!dialog.open) dialog.showModal();
    $('sResult').textContent = '';
    $('sPresetNote').textContent = '';
    await S.refresh();
    const meter = () => {
      if (!dialog.open) return;
      const db = 20 * Math.log10(E.level + 1e-6);
      $('sMeter').style.width = Math.max(0, Math.min(100, ((db + 54) / 54) * 100)) + '%';
      $('sMeter').classList.toggle('hot', E.level > 0.95);
      requestAnimationFrame(meter);
    };
    meter();
  };

  S.init = function () {
    $('sIn').onchange = async (e) => {
      const d = (await devices()).inputs.find((x) => x.deviceId === e.target.value);
      if (d) await useInput(d).catch((err) => R.toast('Could not open that input: ' + err.message, { warn: true }));
      S.refresh();
    };
    $('sOut').onchange = async (e) => {
      const d = (await devices()).outputs.find((x) => x.deviceId === e.target.value);
      await useOutput(e.target.value === 'default' ? null : d);
      S.refresh();
      R.emit('devices');
    };
    $('sName').oninput = (e) => { s.name = e.target.value.trim(); R.saveSettings(); };
    $('sMode').onchange = (e) => { s.channelMode = e.target.value; R.saveSettings(); };
    $('sFollow').onchange = (e) => { s.follow = e.target.checked; R.saveSettings(); };
    $('sMonitor').onchange = (e) => { s.monitor = e.target.checked; E.setMonitor(s.monitor); R.saveSettings(); };
    $('sChan').onchange = (e) => { s.testChannel = Math.min(16, Math.max(1, Math.round(+e.target.value) || 1)); R.saveSettings(); };
    $('sLatency').onchange = (e) => {
      if (e.target.value === '') delete s.latency[E.latencyKey()];
      else s.latency[E.latencyKey()] = Math.min(1000, Math.max(0, Math.round(+e.target.value) || 0));
      R.saveSettings();
      S.refresh();
      R.emit('devices');
    };
    $('sCheck').onclick = runCheck;
    document.querySelectorAll('[data-preset]').forEach((b) => { b.onclick = () => preset(b.dataset.preset).then(S.refresh); });
    R.on('devices', S.refresh);
    /* reopen the input when the gear is plugged back in */
    navigator.mediaDevices?.addEventListener?.('devicechange', async () => {
      if (S.connected && !E.stream) return S.connect();
      if (!S.connected) return S.refresh();
      await devices(); /* Windows may have switched its default speaker */
      R.emit('devices');
    });
  };
})(window.Relay);
