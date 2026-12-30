'use strict';
/* The project: tracks, autosave in the browser, .relay files, mixdown. */
(function (R) {
  const DB_NAME = R.SIM ? 'relay-sim' : 'relay';
  const blank = () => ({ id: R.uid(), name: 'Untitled jam', bpm: 120, tracks: [], deleted: [], sections: [], loop: { on: false, startBar: 0, endBar: 4 } });

  R.project = blank();

  const store = (R.store = {});
  const savedAudio = new Set();
  let db = null;
  let timer = null;

  const request = (req) => new Promise((ok, fail) => { req.onsuccess = () => ok(req.result); req.onerror = () => fail(req.error); });
  const openDb = () => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('meta'); req.result.createObjectStore('audio'); };
    return request(req);
  };

  const trackMeta = (t) => ({
    id: t.id, name: t.name, author: t.author, created: t.created, offset: t.clips.length ? t.clips[0].at : t.offset,
    nudge: t.nudge, volume: t.volume, mute: t.mute, solo: t.solo, ref: t.ref, color: t.color, clips: t.clips,
  });
  const meta = (p) => ({
    format: 'relay', version: 1, id: p.id, name: p.name, bpm: p.bpm, loop: p.loop,
    deleted: p.deleted, sections: p.sections, tracks: p.tracks.map(trackMeta),
  });

  /* Accept only well-formed values: project files come from someone else. */
  const num = (x, fallback, min, max) => (Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : fallback);
  const str = (x, fallback) => (typeof x === 'string' && x ? x.slice(0, 80) : fallback);
  const color = (x) => (/^#[0-9a-f]{6}$/i.test(x) ? x : '');
  const seconds = (t) => t.channels[0].length / t.sampleRate;
  /* A clip plays `len` seconds of the take, starting `from` seconds in, at project time `at`. */
  function cleanClips(m, dur) {
    if (!Array.isArray(m.clips)) return [{ at: num(m.offset, 0, -36000, 36000), from: 0, len: dur }];
    return m.clips.slice(0, 2000).map((c) => {
      const from = num(c && c.from, 0, 0, dur);
      return { at: num(c && c.at, 0, -36000, 36000), from, len: num(c && c.len, 0, 0, dur - from) };
    }).filter((c) => c.len > 0.005);
  }
  const cleanSections = (list) => (Array.isArray(list) ? list : [])
    .filter((s) => s && Number.isInteger(s.bar) && s.bar >= 0 && s.bar <= 4000 && typeof s.name === 'string' && s.name)
    .map((s) => ({ bar: s.bar, name: s.name.slice(0, 40) })).sort((a, b) => a.bar - b.bar);
  function cleanTrack(m, audio) {
    return {
      color: color(m.color), clips: cleanClips(m, audio.channels[0].length / audio.sampleRate),
      id: str(m.id, R.uid()), name: str(m.name, 'Take'), author: str(m.author, ''), created: num(m.created, Date.now(), 0, 1e14),
      offset: num(m.offset, 0, -36000, 36000), nudge: num(m.nudge, 0, -500, 500), volume: num(m.volume, 1, 0, 1.5),
      mute: !!m.mute, solo: !!m.solo, ref: !!m.ref, sampleRate: audio.sampleRate, channels: audio.channels,
    };
  }
  function cleanProject(m, tracks) {
    const loop = m.loop || {};
    const startBar = Math.round(num(loop.startBar, 0, 0, 4000));
    return {
      id: str(m.id, R.uid()), name: str(m.name, 'Untitled jam'), bpm: num(m.bpm, 120, 40, 240),
      loop: { on: !!loop.on, startBar, endBar: Math.round(num(loop.endBar, startBar + 4, startBar + 1, 4001)) },
      sections: cleanSections(m.sections),
      deleted: Array.isArray(m.deleted) ? m.deleted.filter((x) => typeof x === 'string') : [], tracks,
    };
  }

  store.changed = function (what = 'project') {
    R.emit(what);
    clearTimeout(timer);
    timer = setTimeout(store.save, 400);
  };

  store.save = async function () {
    if (!db) return;
    try {
      const tx = db.transaction(['meta', 'audio'], 'readwrite');
      tx.objectStore('meta').put(meta(R.project), 'project');
      for (const t of R.project.tracks) {
        if (savedAudio.has(t.id)) continue;
        tx.objectStore('audio').put({ sampleRate: t.sampleRate, channels: t.channels }, t.id);
        savedAudio.add(t.id);
      }
      tx.onerror = () => R.toast('Autosave failed. Use Save to keep your work.', { warn: true });
    } catch (e) {
      R.toast('Autosave failed. Use Save to keep your work.', { warn: true });
    }
  };

  store.load = async function () {
    try {
      db = await openDb();
      const m = await request(db.transaction('meta').objectStore('meta').get('project'));
      const keys = await request(db.transaction('audio').objectStore('audio').getAllKeys());
      const tracks = [];
      for (const t of (m && m.tracks) || []) {
        const audio = await request(db.transaction('audio').objectStore('audio').get(t.id));
        if (audio) { tracks.push(cleanTrack(t, audio)); savedAudio.add(t.id); }
      }
      if (m) R.project = cleanProject(m, tracks);
      /* drop audio of tracks deleted in an earlier session */
      const live = new Set(tracks.map((t) => t.id));
      const tx = db.transaction('audio', 'readwrite');
      keys.filter((k) => !live.has(k)).forEach((k) => tx.objectStore('audio').delete(k));
    } catch (e) {
      console.warn('Autosave unavailable', e);
    }
    R.emit('project');
  };

  store.addTrack = function (data) {
    const t = Object.assign({ id: R.uid(), author: R.settings.name, created: Date.now(), nudge: 0, volume: 1, mute: false, solo: false, ref: false }, data);
    t.clips = t.clips || [{ at: t.offset, from: 0, len: seconds(t) }];
    t.color = t.color || '';
    t.name = t.name || 'Take ' + (R.project.tracks.filter((x) => !x.ref).length + R.project.deleted.length + 1);
    R.project.tracks.push(t);
    store.changed();
    return t;
  };

  /* A reference track: any audio file the browser can decode, placed at the start marker. */
  store.addReference = async function (file) {
    let audio;
    try {
      audio = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await file.arrayBuffer());
    } catch (e) {
      R.toast(`Could not read "${file.name}" as audio. WAV, MP3, FLAC, OGG and M4A work.`, { warn: true });
      return;
    }
    if (audio.duration > 600) { R.toast(`"${file.name}" is longer than 10 minutes. Trim it first.`, { warn: true }); return; }
    const channels = [];
    for (let i = 0; i < Math.min(2, audio.numberOfChannels); i++) channels.push(audio.getChannelData(i).slice());
    const name = file.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'Reference';
    store.addTrack({ name, ref: true, offset: R.engine.cursorBar * R.engine.barSeconds(), channels, sampleRate: audio.sampleRate });
    R.toast(`Added "${name}". Set the BPM here and on your gear to its tempo.`, { timeout: 8000 });
  };

  store.removeTrack = function (id) {
    const p = R.project;
    const index = p.tracks.findIndex((t) => t.id === id);
    if (index < 0) return;
    const [t] = p.tracks.splice(index, 1);
    p.deleted.push(id);
    store.changed();
    R.toast(`Deleted "${t.name}"`, {
      label: 'Undo',
      timeout: 8000,
      action: () => {
        p.deleted = p.deleted.filter((x) => x !== id);
        p.tracks.splice(index, 0, t);
        store.changed();
      },
    });
  };

  /* Undo for clip edits and section names. Audio is never changed, so only the positions are kept. */
  const history = [];
  store.snapshot = () => ({
    project: R.project.id,
    sections: R.project.sections.map((s) => ({ ...s })),
    clips: new Map(R.project.tracks.map((t) => [t.id, t.clips.map((c) => ({ ...c }))])),
  });
  store.remember = (snapshot = store.snapshot()) => { history.push(snapshot); if (history.length > 50) history.shift(); };
  store.canUndo = () => history.length > 0 && history[history.length - 1].project === R.project.id;
  store.undo = function () {
    if (!store.canUndo()) { R.toast('Nothing to undo.'); return false; }
    const last = history.pop();
    R.project.sections = last.sections;
    for (const t of R.project.tracks) if (last.clips.has(t.id)) t.clips = last.clips.get(t.id);
    store.changed();
    return true;
  };

  store.reset = function () {
    R.project = blank();
    store.changed();
  };

  store.toBlob = function () {
    const files = [{ name: 'project.json', data: new TextEncoder().encode(JSON.stringify(meta(R.project), null, 1)) }];
    for (const t of R.project.tracks) files.push({ name: `audio/${t.id}.wav`, data: R.encodeWav(t.channels, t.sampleRate) });
    return R.zip(files);
  };

  const filename = (ext) => `${R.project.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'jam'}.${ext}`;
  store.saveFile = () => {
    R.download(store.toBlob(), filename('relay'));
    R.toast('Project file saved to your downloads. Send it to your friend.');
  };

  store.readFile = async function (file) {
    const files = await R.unzip(await file.arrayBuffer());
    const json = files.get('project.json');
    if (!json) throw new Error('Not a Relay file');
    const m = JSON.parse(new TextDecoder().decode(json));
    if (m.format !== 'relay') throw new Error('Not a Relay file');
    const tracks = [];
    for (const t of m.tracks || []) {
      const wav = files.get(`audio/${t.id}.wav`);
      if (wav) tracks.push(cleanTrack(t, R.decodeWav(wav)));
    }
    return cleanProject(m, tracks);
  };

  /* Same project: add the tracks you don't have yet. Different project: replace (after asking). */
  store.open = async function (file) {
    let incoming;
    try {
      incoming = await store.readFile(file);
    } catch (e) {
      R.toast('Could not open that file: ' + e.message, { warn: true });
      return;
    }
    const current = R.project;
    if (incoming.id === current.id) {
      const known = new Set([...current.tracks.map((t) => t.id), ...current.deleted]);
      const fresh = incoming.tracks.filter((t) => !known.has(t.id));
      if (!current.tracks.length) current.bpm = incoming.bpm;
      else if (incoming.bpm !== current.bpm) R.toast(`That file is at ${incoming.bpm} BPM, yours at ${current.bpm}. Kept yours.`, { warn: true });
      current.tracks.push(...fresh);
      for (const s of incoming.sections) if (!current.sections.some((x) => x.bar === s.bar)) current.sections.push(s);
      current.sections.sort((a, b) => a.bar - b.bar);
      store.changed();
      R.toast(fresh.length ? `Added ${fresh.length} new track${fresh.length > 1 ? 's' : ''} to this jam.` : 'Nothing new in that file.');
      return;
    }
    if (current.tracks.length && !confirm(`Open "${incoming.name}"? It replaces "${current.name}" on screen. Save that one first if you want to keep it.`)) return;
    R.project = incoming;
    store.changed();
    R.toast(`Opened "${incoming.name}".`);
  };

  store.audible = (t) => !t.mute && (t.solo || !R.project.tracks.some((x) => x.solo));

  store.toBuffer = function (t) {
    if (!t.buffer) {
      t.buffer = new AudioBuffer({ length: Math.max(1, t.channels[0].length), numberOfChannels: t.channels.length, sampleRate: t.sampleRate });
      t.channels.forEach((c, i) => t.buffer.copyToChannel(c, i));
    }
    return t.buffer;
  };

  /* All audible tracks as one stereo mix, or null when there is nothing to hear. */
  async function renderMix() {
    const tracks = R.project.tracks.filter((t) => store.audible(t) && t.clips.length);
    if (!tracks.length) { R.toast('Nothing to export yet.'); return null; }
    const rate = 48000;
    const end = Math.max(...tracks.flatMap((t) => t.clips.map((c) => c.at + t.nudge / 1000 + c.len)));
    const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(end * rate)), rate);
    for (const t of tracks) {
      const gain = ctx.createGain();
      gain.gain.value = t.volume;
      gain.connect(ctx.destination);
      for (const c of t.clips) {
        const src = ctx.createBufferSource();
        src.buffer = store.toBuffer(t);
        src.connect(gain);
        const at = c.at + t.nudge / 1000;
        const skip = Math.max(0, -at);
        if (c.len > skip) src.start(Math.max(0, at), c.from + skip, c.len - skip);
      }
    }
    const out = await ctx.startRendering();
    const mix = [out.getChannelData(0), out.getChannelData(1)];
    /* stacked layers can add up past full scale: turn the whole mix down instead of clipping */
    const peak = mix.reduce((m, c) => c.reduce((p, v) => Math.max(p, Math.abs(v)), m), 0);
    if (peak > 0.99) mix.forEach((c) => { for (let i = 0; i < c.length; i++) c[i] *= 0.99 / peak; });
    return { mix, rate };
  }

  /* 192 kbit/s stereo, about an eighth of the WAV. Pauses now and then so the page stays responsive. */
  async function encodeMp3(mix, rate) {
    const encoder = new window.lamejs.Mp3Encoder(2, rate, 192);
    const pcm = mix.map((c) => Int16Array.from(c, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767)));
    const parts = [];
    const step = 1152; /* samples in one MP3 frame */
    for (let i = 0; i < pcm[0].length; i += step) {
      parts.push(new Uint8Array(encoder.encodeBuffer(pcm[0].subarray(i, i + step), pcm[1].subarray(i, i + step))));
      if ((i / step) % 200 === 199) await R.sleep(0);
    }
    parts.push(new Uint8Array(encoder.flush()));
    return new Blob(parts, { type: 'audio/mpeg' });
  }

  store.exportMix = async function (format) {
    const result = await renderMix();
    if (!result) return;
    const { mix, rate } = result;
    if (format !== 'mp3') {
      R.download(new Blob([R.encodeWav(mix, rate)], { type: 'audio/wav' }), filename('wav'));
      return;
    }
    R.toast('Making the MP3…');
    R.download(await encodeMp3(mix, rate), filename('mp3'));
  };
})(window.Relay);
