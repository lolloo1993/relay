'use strict';
/* Shared helpers: events, settings, toasts, WAV and zip. */
window.Relay = window.Relay || {};
(function (R) {
  R.SIM = new URLSearchParams(location.search).has('sim');
  R.$ = (sel, el = document) => el.querySelector(sel);
  R.uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  R.sleep = (ms) => new Promise((done) => setTimeout(done, ms));

  const listeners = {};
  R.on = (name, fn) => (listeners[name] = listeners[name] || []).push(fn);
  R.emit = (name, arg) => (listeners[name] || []).forEach((fn) => fn(arg));

  /* ---- settings, kept per browser ---- */
  const KEY = R.SIM ? 'relay-settings-sim' : 'relay-settings';
  const defaults = {
    name: '', inputId: null, inputLabel: '', channelMode: 'stereo', outputId: null, outputLabel: '',
    midiOuts: null, midiSeen: [], follow: true, playMode: 'both', monitor: false, latency: {}, testChannel: 1, configured: false,
  };
  let stored = {};
  try { stored = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { stored = {}; }
  R.settings = Object.assign({}, defaults, stored);
  R.saveSettings = () => localStorage.setItem(KEY, JSON.stringify(R.settings));

  /* ---- toast messages ---- */
  R.toast = function (message, opts = {}) {
    const box = R.$('#toasts');
    const el = document.createElement('div');
    el.className = 'toast' + (opts.warn ? ' warn' : '');
    const text = document.createElement('span');
    text.textContent = message;
    el.appendChild(text);
    if (opts.label) {
      const btn = document.createElement('button');
      btn.textContent = opts.label;
      btn.onclick = () => { opts.action(); el.remove(); };
      el.appendChild(btn);
    }
    box.appendChild(el);
    setTimeout(() => el.remove(), opts.timeout || (opts.warn ? 9000 : 4500));
  };

  /* ---- WAV (16-bit PCM) ---- */
  R.encodeWav = function (channels, sampleRate) {
    const n = channels[0].length;
    const ch = channels.length;
    const buf = new ArrayBuffer(44 + n * ch * 2);
    const v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE');
    str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
    v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * ch * 2, true);
    v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, n * ch * 2, true);
    let o = 44;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < ch; c++, o += 2) {
        v.setInt16(o, Math.round(Math.max(-1, Math.min(1, channels[c][i])) * 32767), true);
      }
    }
    return new Uint8Array(buf);
  };

  R.decodeWav = function (bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tag = (o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
    if (bytes.byteLength < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file');
    let o = 12;
    let fmt = null;
    let data = null;
    while (o + 8 <= bytes.byteLength) {
      const id = tag(o);
      const size = v.getUint32(o + 4, true);
      if (id === 'fmt ') {
        fmt = { format: v.getUint16(o + 8, true), channels: v.getUint16(o + 10, true), rate: v.getUint32(o + 12, true), bits: v.getUint16(o + 22, true) };
      }
      if (id === 'data') data = { offset: o + 8, size: Math.min(size, bytes.byteLength - o - 8) };
      o += 8 + size + (size & 1);
    }
    if (!fmt || !data || fmt.format !== 1 || fmt.bits !== 16) throw new Error('Unsupported WAV format');
    const n = Math.floor(data.size / (fmt.channels * 2));
    const channels = Array.from({ length: fmt.channels }, () => new Float32Array(n));
    let p = data.offset;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < fmt.channels; c++, p += 2) channels[c][i] = v.getInt16(p, true) / 32767;
    }
    return { channels, sampleRate: fmt.rate };
  };

  /* ---- zip: written uncompressed, read uncompressed or deflated ---- */
  const CRC = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    CRC[n] = c >>> 0;
  }
  const crc32 = (b) => {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const record = (length, fields) => {
    const u = new Uint8Array(length);
    const v = new DataView(u.buffer);
    fields.forEach(([offset, size, value]) => (size === 2 ? v.setUint16(offset, value, true) : v.setUint32(offset, value, true)));
    return u;
  };

  R.zip = function (files) {
    const enc = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    for (const file of files) {
      const name = enc.encode(file.name);
      const crc = crc32(file.data);
      const len = file.data.length;
      const local = record(30, [[0, 4, 0x04034b50], [4, 2, 20], [6, 2, 0x0800], [12, 2, 0x21], [14, 4, crc], [18, 4, len], [22, 4, len], [26, 2, name.length]]);
      const head = record(46, [[0, 4, 0x02014b50], [4, 2, 20], [6, 2, 20], [8, 2, 0x0800], [14, 2, 0x21], [16, 4, crc], [20, 4, len], [24, 4, len], [28, 2, name.length], [42, 4, offset]]);
      parts.push(local, name, file.data);
      central.push(head, name);
      offset += local.length + name.length + len;
    }
    const size = central.reduce((s, p) => s + p.length, 0);
    const end = record(22, [[0, 4, 0x06054b50], [8, 2, files.length], [10, 2, files.length], [12, 4, size], [16, 4, offset]]);
    return new Blob([...parts, ...central, end], { type: 'application/zip' });
  };

  R.unzip = async function (buffer) {
    const u = new Uint8Array(buffer);
    const v = new DataView(buffer);
    let end = u.length - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('Not a Relay file');
    const count = v.getUint16(end + 10, true);
    let p = v.getUint32(end + 16, true);
    const files = new Map();
    const dec = new TextDecoder();
    for (let i = 0; i < count; i++) {
      const method = v.getUint16(p + 10, true);
      const csize = v.getUint32(p + 20, true);
      const nlen = v.getUint16(p + 28, true);
      const skip = v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
      const local = v.getUint32(p + 42, true);
      const name = dec.decode(u.subarray(p + 46, p + 46 + nlen));
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      let data = u.subarray(start, start + csize);
      if (method === 8) {
        const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        data = new Uint8Array(await new Response(stream).arrayBuffer());
      } else if (method !== 0) {
        throw new Error('Unsupported zip compression');
      }
      files.set(name, data);
      p += 46 + nlen + skip;
    }
    return files;
  };

  R.download = function (blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };
})(window.Relay);
