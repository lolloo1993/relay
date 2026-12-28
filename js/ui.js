'use strict';
/* The one screen: transport, timeline, track rows. */
(function (R) {
  const E = R.engine;
  const $ = (id) => R.$('#' + id);
  const HEAD = 250;
  const LANE = 92;
  const view = { bars: 16, barPx: 80 };
  const peaks = new WeakMap();

  const color = (author) => {
    let h = 0;
    for (const ch of author || 'me') h = (h * 31 + ch.charCodeAt(0)) % 360;
    return `hsl(${(h + 160) % 360} 70% 62%)`;
  };
  const busy = () => E.state === 'recording' || E.state === 'countin';
  const tint = (t) => (t.ref ? '#7aa2ff' : color(t.author));

  /* ---- drawing ---- */
  function layout() {
    const bar = E.barSeconds();
    const end = R.project.tracks.reduce((m, t) => Math.max(m, t.offset + t.channels[0].length / t.sampleRate), 0);
    view.bars = Math.max(16, Math.ceil(end / bar) + 4, R.project.loop.endBar + 2);
    view.barPx = Math.max(48, ($('scroll').clientWidth - HEAD - 2) / view.bars);
  }

  function canvasSize(canvas, width, height) {
    const dpr = Math.min(window.devicePixelRatio || 1, width > 8000 ? 1 : 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return g;
  }

  function grid(g, height, beats) {
    const loop = R.project.loop;
    if (loop.on) {
      g.fillStyle = 'rgba(255, 178, 62, .13)';
      g.fillRect(loop.startBar * view.barPx, 0, (loop.endBar - loop.startBar) * view.barPx, height);
    }
    for (let b = 0; b <= view.bars; b++) {
      g.fillStyle = b % 4 ? '#2a2f3a' : '#3a4150';
      g.fillRect(Math.round(b * view.barPx), 0, 1, height);
      if (beats && view.barPx >= 120) {
        g.fillStyle = '#222630';
        for (let q = 1; q < 4; q++) g.fillRect(Math.round((b + q / 4) * view.barPx), 0, 1, height);
      }
    }
  }

  function drawRuler() {
    const g = canvasSize($('ruler'), view.bars * view.barPx, 30);
    grid(g, 30, false);
    const loop = R.project.loop;
    if (loop.on) {
      g.fillStyle = '#ffb23e';
      g.fillRect(loop.startBar * view.barPx, 25, (loop.endBar - loop.startBar) * view.barPx, 5);
    }
    g.fillStyle = '#9aa3b5';
    g.font = '12px system-ui, sans-serif';
    for (let b = 0; b < view.bars; b++) g.fillText(String(b + 1), b * view.barPx + 5, 18);
    g.fillStyle = '#fff';
    g.beginPath();
    const x = E.cursorBar * view.barPx;
    g.moveTo(x, 20); g.lineTo(x + 8, 25); g.lineTo(x, 30); g.fill();
  }

  function peaksOf(t) {
    if (!peaks.has(t)) {
      const out = new Float32Array(Math.ceil(t.channels[0].length / 256));
      for (const c of t.channels) {
        for (let i = 0; i < c.length; i++) {
          const j = i >> 8;
          if (Math.abs(c[i]) > out[j]) out[j] = Math.abs(c[i]);
        }
      }
      peaks.set(t, out);
    }
    return peaks.get(t);
  }

  function drawLane(canvas, t) {
    const width = view.bars * view.barPx;
    const g = canvasSize(canvas, width, LANE);
    grid(g, LANE, true);
    const p = peaksOf(t);
    const perPx = (E.barSeconds() / view.barPx) * (t.sampleRate / 256);
    const startPx = ((t.offset + t.nudge / 1000) / E.barSeconds()) * view.barPx;
    g.fillStyle = R.store.audible(t) ? tint(t) : '#4a5163';
    for (let x = Math.max(0, Math.floor(startPx)); x < width; x++) {
      const a = Math.floor((x - startPx) * perPx);
      if (a >= p.length) break;
      let v = 0;
      for (let i = Math.max(0, a); i < Math.min(p.length, a + Math.max(1, Math.ceil(perPx))); i++) v = Math.max(v, p[i]);
      const h = Math.max(1, Math.min(1, v) * (LANE - 16));
      g.fillRect(x, (LANE - h) / 2, 1, h);
    }
  }

  const el = (tag, cls, props) => Object.assign(document.createElement(tag), { className: cls || '' }, props);

  function trackRow(t) {
    const row = el('div', 'row lane');
    const head = el('div', 'head');
    head.style.borderLeftColor = tint(t);
    const top = el('div', 'line');
    const name = el('input', 'tname', { value: t.name, title: 'Rename' });
    name.onchange = () => { t.name = name.value.trim().slice(0, 80) || t.name; R.store.changed(); };
    const del = el('button', 'icon', { textContent: '✕', title: 'Delete track' });
    del.onclick = () => R.store.removeTrack(t.id);
    top.append(name, del);

    const mid = el('div', 'line');
    const mute = el('button', 'ms mute' + (t.mute ? ' on' : ''), { textContent: 'M', title: 'Mute' });
    const solo = el('button', 'ms solo' + (t.solo ? ' on' : ''), { textContent: 'S', title: 'Solo' });
    mute.onclick = () => { t.mute = !t.mute; R.store.changed(); R.emit('mix'); };
    solo.onclick = () => { t.solo = !t.solo; R.store.changed(); R.emit('mix'); };
    const vol = el('input', 'vol', { type: 'range', min: 0, max: 1.5, step: 0.01, title: 'Volume' });
    vol.value = t.volume;
    vol.oninput = () => { t.volume = +vol.value; R.emit('mix'); };
    vol.onchange = () => R.store.changed('mix');
    mid.append(mute, solo, vol);

    const bottom = el('div', 'line small');
    bottom.append(el('span', 'who', { textContent: t.ref ? 'reference' : t.author || 'unnamed' }));
    const nudge = el('input', 'nudge', { type: 'number', step: 1, value: t.nudge });
    nudge.onchange = () => { t.nudge = Math.max(-500, Math.min(500, Math.round(+nudge.value) || 0)); R.store.changed(); };
    const label = el('label', '', { title: 'Shift this take: positive is later, negative is earlier' });
    label.append('nudge ', nudge, ' ms');
    bottom.append(label);

    head.append(top, mid, bottom);
    const canvas = el('canvas');
    row.append(head, canvas);
    drawLane(canvas, t);
    if (t.ref) dragToMove(canvas, t);
    return row;
  }

  /* Reference audio rarely starts on its downbeat, so it can be slid along the timeline. */
  function dragToMove(canvas, t) {
    canvas.className = 'movable';
    canvas.title = 'Drag to line it up with the bars';
    let from = null;
    canvas.onpointerdown = (e) => {
      if (busy() || e.button !== 0) return;
      from = { x: e.clientX, offset: t.offset };
      canvas.setPointerCapture(e.pointerId);
    };
    canvas.onpointermove = (e) => {
      if (!from) return;
      const bar = E.barSeconds();
      const pxPerSecond = view.barPx / bar;
      let offset = from.offset + (e.clientX - from.x) / pxPerSecond;
      const onBar = Math.round(offset / bar) * bar;
      if (Math.abs(onBar - offset) * pxPerSecond < 6) offset = onBar; /* snaps to bar lines */
      t.offset = Math.max(1 - t.channels[0].length / t.sampleRate, offset);
      drawLane(canvas, t);
    };
    canvas.onpointerup = () => {
      if (!from) return;
      const moved = t.offset !== from.offset;
      from = null;
      if (!moved) return;
      R.store.changed();
      E.restart();
    };
  }

  /* Dropped or picked files: a .relay jam is opened, anything else becomes a reference track. */
  async function takeFiles(files) {
    if (busy()) { R.toast('Stop recording first.'); return; }
    for (const file of files) {
      if (!/\.(relay|zip)$/i.test(file.name)) await R.store.addReference(file);
      else if (E.state === 'stopped') await R.store.open(file);
      else R.toast('Stop playback before opening a jam.');
    }
  }

  function dropTarget() {
    let hide = null;
    const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    window.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (!hasFiles(e)) return;
      $('drop').hidden = false;
      clearTimeout(hide); /* dragover repeats while the file hovers; when it stops, the file left */
      hide = setTimeout(() => { $('drop').hidden = true; }, 200);
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      $('drop').hidden = true;
      takeFiles([...e.dataTransfer.files]);
    });
  }

  function render() {
    layout();
    const p = R.project;
    if (document.activeElement !== $('name')) $('name').value = p.name;
    if (document.activeElement !== $('bpm')) $('bpm').value = p.bpm;
    drawRuler();
    $('lanes').textContent = '';
    p.tracks.forEach((t) => $('lanes').appendChild(trackRow(t)));
    $('content').style.width = HEAD + view.bars * view.barPx + 'px';
    $('empty').hidden = p.tracks.length > 0;
    buttons();
  }

  function buttons() {
    const playing = E.state !== 'stopped';
    $('btnPlay').textContent = playing ? '■' : '▶';
    $('btnPlay').classList.toggle('on', E.state === 'playing');
    $('btnRec').classList.toggle('on', busy());
    $('btnArm').classList.toggle('on', E.armed);
    $('btnArm').setAttribute('aria-pressed', E.armed);
    $('btnPlay').classList.toggle('armed', E.armed && !playing);
    $('btnLoop').classList.toggle('on', R.project.loop.on);
    $('btnClick').classList.toggle('on', E.click);
    for (const b of document.querySelectorAll('[data-mode]')) {
      const on = b.dataset.mode === R.settings.playMode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
      b.disabled = playing;
    }
    for (const id of ['bpm', 'btnNew', 'btnOpen']) $(id).disabled = playing;
    $('status').disabled = $('btnGear').disabled = busy();
  }

  function status() {
    if (!R.setup.connected) {
      $('status').textContent = 'Gear not connected. Click here to connect.';
      $('status').classList.add('warn');
      return;
    }
    const midi = R.midi.selected().map((o) => o.name).join(', ');
    const usual = E.defaultOutputName();
    $('status').textContent = [
      ...(E.loops() ? ['⚠ Relay records its own playback: change Sound out'] : []),
      'In: ' + (E.inputLabel || 'none'),
      'Out: ' + (E.outputLabel || 'computer default' + (usual ? ` (${usual})` : '')),
      'MIDI: ' + (midi || 'no gear ticked') + (midi && !R.midi.instruments().length ? ' only, nothing to start or stop' : ''),
      `Timing ${E.latencyMs()} ms (${E.latencyMeasured() ? 'checked' : 'not checked yet'})`,
    ].join('   ·   ');
    $('status').classList.toggle('warn', E.loops() || !R.midi.instruments().length || !E.latencyMeasured());
  }

  /* ---- moving parts ---- */
  function frame() {
    const bar = E.barSeconds();
    const pos = E.position();
    const x = (pos / bar) * view.barPx;
    $('playhead').style.transform = `translateX(${HEAD + x}px)`;
    $('pos').textContent = `${Math.floor(pos / bar + 1e-6) + 1}.${Math.floor((pos % bar) / (bar / 4) + 1e-6) % 4 + 1}`;
    const taking = E.state === 'recording' && E.run;
    $('rectime').hidden = !taking;
    if (taking) {
      const s = Math.max(0, Math.floor(R.clock.toAudio(performance.now()) - E.run.t0));
      $('rectime').textContent = `● ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }
    const count = $('countin');
    const left = E.state === 'countin' && E.run ? E.run.t0 - R.clock.toAudio(performance.now()) : 0;
    count.hidden = !(left > 0 && left <= bar);
    if (!count.hidden) count.textContent = Math.ceil(left / (bar / 4));
    if (E.state !== 'stopped') {
      const s = $('scroll');
      if (x > s.scrollLeft + s.clientWidth - HEAD - 30 || x < s.scrollLeft) s.scrollLeft = Math.max(0, x - 30);
    }
    requestAnimationFrame(frame);
  }

  /* ---- actions ---- */
  async function withGear(action) {
    await R.setup.connect();
    await action();
  }
  const toggle = () => withGear(E.toggle);
  const record = () => (E.state === 'stopped' ? withGear(E.record) : E.stop());

  function setLoop(change) {
    if (busy()) { R.toast('Stop recording first.'); return; }
    Object.assign(R.project.loop, change);
    R.store.changed();
    E.restart();
  }
  const toStart = () => {
    if (busy()) return;
    E.cursorBar = 0;
    render();
    E.restart();
  };

  function ruler() {
    const canvas = $('ruler');
    let from = null;
    let startX = 0;
    const barAt = (e) => Math.max(0, Math.min(view.bars - 1, Math.floor((e.clientX - canvas.getBoundingClientRect().left) / view.barPx)));
    canvas.onpointerdown = (e) => {
      if (busy()) return;
      from = barAt(e);
      startX = e.clientX;
      canvas.setPointerCapture(e.pointerId);
    };
    canvas.onpointermove = (e) => {
      if (from === null || Math.abs(e.clientX - startX) < 6) return;
      const to = barAt(e);
      Object.assign(R.project.loop, { on: true, startBar: Math.min(from, to), endBar: Math.max(from, to) + 1 });
      drawRuler();
    };
    canvas.onpointerup = (e) => {
      if (from === null) return;
      if (Math.abs(e.clientX - startX) < 6) {
        E.cursorBar = from;
        setLoop({ on: false });
      } else setLoop({});
      from = null;
    };
  }

  function controls() {
    $('btnPlay').onclick = toggle;
    $('btnRec').onclick = record;
    $('btnArm').onclick = () => {
      E.armed = !E.armed;
      buttons();
      R.setup.connect(); /* so Play on the gear is heard right away */
      R.toast(E.armed ? 'Play, here or on your gear, now starts recording.' : 'Play only plays.');
    };
    $('btnStart').onclick = toStart;
    $('btnLoop').onclick = () => setLoop({ on: !R.project.loop.on });
    $('btnClick').onclick = () => { E.click = !E.click; buttons(); };
    const MODES = {
      both: 'Play now starts your tracks and your instrument.',
      relay: 'Play now starts only the tracks; your instrument stays still.',
      gear: 'Play now starts only your instrument; the tracks stay silent.',
    };
    for (const b of document.querySelectorAll('[data-mode]')) {
      b.onclick = () => {
        R.settings.playMode = b.dataset.mode;
        R.saveSettings();
        buttons();
        R.toast(MODES[b.dataset.mode]);
      };
    }
    $('bpm').onchange = (e) => {
      const bpm = Math.round(Math.max(40, Math.min(240, +e.target.value || 120)) * 10) / 10;
      if (R.project.tracks.some((t) => !t.ref) && !confirm('Recorded tracks do not stretch to a new tempo and will drift off the grid. Change anyway?')) { e.target.value = R.project.bpm; return; }
      R.project.bpm = bpm;
      e.target.value = bpm;
      R.toast(`Set your gear to ${bpm} BPM too.`);
      R.store.changed();
    };
    $('name').onchange = (e) => { R.project.name = e.target.value.trim() || 'Untitled jam'; R.store.changed(); };
    $('btnSave').onclick = R.store.saveFile;
    $('btnExport').onclick = () => R.store.exportMix('wav');
    $('btnMp3').onclick = () => R.store.exportMix('mp3');
    $('btnOpen').onclick = () => $('file').click();
    $('file').onchange = async (e) => { await takeFiles([...e.target.files]); e.target.value = ''; };
    $('btnNew').onclick = () => {
      if (R.project.tracks.length && !confirm(`Start a new jam? "${R.project.name}" is removed from the screen. Save it first if you want to keep it.`)) return;
      E.cursorBar = 0;
      R.store.reset();
    };
    $('status').onclick = $('btnGear').onclick = () => R.setup.open();
    $('emptySetup').onclick = () => R.setup.open();

    document.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !$('setup').open) b.blur(); });
    document.addEventListener('keydown', (e) => {
      if ($('setup').open || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.target.matches('input:not([type=range]), select, textarea')) { if (e.key === 'Enter') e.target.blur(); return; }
      const key = e.key.toLowerCase();
      if (key === ' ') { e.preventDefault(); toggle(); }
      else if (key === 'r') record();
      else if (key === 'a') $('btnArm').click();
      else if (key === 'l') $('btnLoop').click();
      else if (key === 'c') $('btnClick').click();
      else if (key === 'home') { e.preventDefault(); toStart(); }
    });
    dropTarget();
    window.addEventListener('beforeunload', () => { E.stop(); R.store.save(); });
    window.addEventListener('resize', render);
  }

  async function start() {
    R.setup.init();
    controls();
    ruler();
    R.on('project', () => { render(); E.applyMix(); });
    R.on('mix', () => { document.querySelectorAll('.lane').forEach((row, i) => {
      const t = R.project.tracks[i];
      row.querySelector('.mute').classList.toggle('on', t.mute);
      row.querySelector('.solo').classList.toggle('on', t.solo);
      drawLane(row.querySelector('canvas'), t);
    }); });
    R.on('state', buttons);
    R.on('devices', status);
    R.on('need-setup', () => R.setup.open());
    await R.store.load();
    status();
    /* browsers only start audio after a click or key press */
    if (R.settings.configured) {
      const wake = () => R.setup.connect();
      document.addEventListener('pointerdown', wake, { once: true, capture: true });
    }
    requestAnimationFrame(frame);
  }
  start();
})(window.Relay);
