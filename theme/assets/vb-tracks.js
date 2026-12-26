/* vb-tracks.js (New Dawn, 2026-12-25): reads the recordings themselves instead of playing them. The recorder writes WebM; a
   small reader finds every picture and sound packet in it, and WebCodecs decodes exactly the ones asked for. So the
   exporter and the action finder get the right picture for any moment, also in a background tab, on any computer.
     VB.webm(blob)            -> Promise<{video, audio} | null>  (null: not a WebM this can read, e.g. an imported MP4)
     VB.Frames(blob, track, w, h)  .at(t) -> Promise<canvas with the picture shown at t>, .last (time of the last picture), .close()
     VB.pcm(blob, track, a, b)     -> Promise<[left, right]> 48 kHz samples of a..b seconds
     VB.openFrames(take)      -> a source like VB.openTake's, with want(t) -> Promise (null when the browser can't) */
(function () {
  'use strict';
  var VB = window.VB, RATE = 48000, WINDOW = 4 * 1048576;

  /* A sliding window over a big file: bytes(off, n) -> Uint8Array */
  function Bytes(blob) {
    var at = 0, buf = new Uint8Array(0);
    this.has = function (off, n) { return off >= at && off + n <= at + buf.length; };
    this.load = async function (off, n) { at = off; buf = new Uint8Array(await blob.slice(off, Math.min(blob.size, off + Math.max(n, WINDOW))).arrayBuffer()); };
    this.view = function (off, n) { return buf.subarray(off - at, off - at + n); };
    this.get = async function (off, n) { if (!this.has(off, n)) await this.load(off, n); return this.view(off, n); };
  }
  function num(b) { var v = 0; for (var i = 0; i < b.length; i++) v = v * 256 + b[i]; return v; }
  var OPEN = { 0x18538067: 1, 0x1F43B675: 1, 0x1654AE6B: 1, 0xAE: 1, 0xE0: 1, 0xE1: 1, 0xA0: 1, 0x1549A966: 1 };   // Segment, Cluster, Tracks, TrackEntry, Video, Audio, BlockGroup, Info

  VB.webm = async function (blob) {
    if (!blob || blob.size < 64) return null;
    var src = new Bytes(blob), pos = 0, end = blob.size, scale = 1e6, cluster = 0, cur = null, tracks = {}, group = null;
    var head = await src.get(0, Math.min(64, end));
    if (num(head.subarray(0, 4)) !== 0x1A45DFA3) return null;
    while (pos < end - 2) {
      var room = Math.min(24, end - pos);
      if (!src.has(pos, room)) await src.load(pos, room);
      var b = src.view(pos, room), l1 = Math.clz32(b[0]) - 23;
      if (l1 > 4 || l1 < 1) break;                                                  // cut off in the middle (a crash): what came before is fine
      var id = num(b.subarray(0, l1)), l2 = Math.clz32(b[l1]) - 23;
      if (l2 > 8 || l1 + l2 > room) break;
      var size = b[l1] & (255 >> l2), open = size === (255 >> l2);
      for (var i = 1; i < l2; i++) { size = size * 256 + b[l1 + i]; if (b[l1 + i] !== 255) open = false; }
      var body = pos + l1 + l2;
      if (OPEN[id]) { if (id === 0xAE) cur = { blocks: { off: [], size: [], t: [], key: [] } }; if (id === 0xA0) group = null; pos = body; continue; }
      if (open || body + size > end) break;
      if (id === 0xA3 || id === 0xA1) {
        var h = await src.get(body, Math.min(8, size)), l3 = Math.clz32(h[0]) - 23, no = num(h.subarray(0, l3)) - Math.pow(2, 7 * l3), tr = tracks[no];
        if (h[l3 + 2] & 6) return null;                                             // laced packets: nobody records like that
        if (tr) {
          var rel = (h[l3] << 8 | h[l3 + 1]) << 16 >> 16, k = tr.blocks;
          k.off.push(body + l3 + 3); k.size.push(size - l3 - 3); k.t.push((cluster + rel) * scale / 1e9); k.key.push(id === 0xA3 ? (h[l3 + 2] & 128 ? 1 : 0) : 1);
          if (id === 0xA1) group = k;
        }
      } else if (id === 0xFB) { if (group) group.key[group.key.length - 1] = 0; }    // refers to another picture: not a start point
      else if (size <= 64) {
        var v = await src.get(body, size);
        if (id === 0xE7) cluster = num(v); else if (id === 0x2AD7B1) scale = num(v);
        else if (cur) {
          if (id === 0xD7) tracks[num(v)] = cur;
          else if (id === 0x86) cur.codec = String.fromCharCode.apply(null, v).replace(/\0+$/, '');
          else if (id === 0xB0) cur.w = num(v); else if (id === 0xBA) cur.h = num(v); else if (id === 0x9F) cur.ch = num(v);
        }
      }
      pos = body + size;
    }
    var out = { video: null, audio: null };
    Object.keys(tracks).forEach(function (n) {
      var t = tracks[n]; if (!t.blocks.t.length) return;
      if (/^V_VP8/.test(t.codec)) { t.dec = 'vp8'; out.video = t; }
      if (/^V_VP9/.test(t.codec)) { t.dec = 'vp09.00.51.08'; out.video = t; }
      if (/^A_OPUS/.test(t.codec)) { t.dec = 'opus'; out.audio = t; }
    });
    return out;
  };
  /* The last packet at or before t */
  function find(ts, t) { var lo = 0, hi = ts.length - 1; while (lo < hi) { var m = (lo + hi + 1) >> 1; if (ts[m] <= t + 1e-4) lo = m; else hi = m - 1; } return lo; }

  VB.Frames = function (blob, track, w, h) {
    var k = track.blocks, src = new Bytes(blob), canvas = document.createElement('canvas'), self = { canvas: canvas, last: k.t[k.t.length - 1] };
    canvas.width = w; canvas.height = h;
    var g = canvas.getContext('2d', { alpha: false }), dec = null, fed = 0, shown = -1, want = -1, top = -1, ahead = {}, spare = null, broke = null, wake = null, flushed = false;
    function clear() { Object.keys(ahead).forEach(function (i) { ahead[i].close(); }); ahead = {}; if (spare) { spare.close(); spare = null; } }
    function restart(i) {
      if (dec && dec.state !== 'closed') dec.close();
      clear(); broke = null; flushed = false; top = -1; fed = i;
      var me = dec = new VideoDecoder({
        output: function (f) {
          if (me !== dec) { f.close(); return; }
          var n = f.timestamp; top = Math.max(top, n);
          if (n < want) { if (spare) spare.close(); spare = f; } else ahead[n] = f;   // spare: the newest picture before the wanted one
          if (wake) wake();
        },
        error: function (e) { if (me === dec) { broke = e; if (wake) wake(); } } });
      dec.configure({ codec: track.dec, hardwareAcceleration: 'prefer-software' });
    }
    function news() { return new Promise(function (ok, no) { var t = setTimeout(function () { wake = null; no(new Error('The video decoder stopped answering.')); }, 15000); wake = function () { clearTimeout(t); wake = null; ok(); }; }); }
    self.at = async function (t) {
      var i = find(k.t, t), s = i;
      if (i === shown) return canvas;
      while (s > 0 && !k.key[s]) s--;
      want = i;
      if (!dec || i < shown || s > fed || flushed && fed <= i) restart(s);
      while (!ahead[i] && top < i) {
        if (broke) throw broke;
        while (fed < k.t.length && fed <= i + 3 && dec.decodeQueueSize < 24) {
          var data = await src.get(k.off[fed], k.size[fed]);
          dec.decode(new EncodedVideoChunk({ type: k.key[fed] ? 'key' : 'delta', timestamp: fed, data: data })); fed++;
        }
        if (ahead[i] || top >= i) break;
        if (fed >= k.t.length && !flushed) { flushed = true; await dec.flush(); if (!ahead[i] && top < i) break; }
        else await news();
      }
      if (broke) throw broke;
      var f = ahead[i] || spare;
      if (f) {   // a window that changed size while recording is fitted into the first size
        var fw = f.displayWidth, fh = f.displayHeight, z = Math.min(w / fw, h / fh);
        if (Math.abs(fw * z - w) > 1 || Math.abs(fh * z - h) > 1) { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); }
        g.drawImage(f, (w - fw * z) / 2, (h - fh * z) / 2, fw * z, fh * z);
        Object.keys(ahead).forEach(function (n) { if (+n <= i) { ahead[n].close(); delete ahead[n]; } });
        if (spare) { spare.close(); spare = null; }
      }
      shown = i;
      return canvas;
    };
    self.close = function () { if (dec && dec.state !== 'closed') dec.close(); dec = null; clear(); };
    return self;
  };

  VB.pcm = async function (blob, track, a, b) {
    var k = track.blocks, src = new Bytes(blob), n = Math.max(1, Math.round((b - a) * RATE)), L = new Float32Array(n), R = new Float32Array(n), broke = null, at = null;
    var dec = new AudioDecoder({ error: function (e) { broke = e; }, output: function (d) {
      var t = Math.round((d.timestamp / 1e6 - a) * RATE);
      if (at == null || Math.abs(t - at) > RATE * 0.03) at = t;   // packets follow each other exactly; their written times are rounded to 1 ms
      var c = d.numberOfFrames, x = new Float32Array(c), y = x;
      d.copyTo(x, { planeIndex: 0, format: 'f32-planar' });
      if (d.numberOfChannels > 1) { y = new Float32Array(c); d.copyTo(y, { planeIndex: 1, format: 'f32-planar' }); }
      for (var i = Math.max(0, -at); i < c && at + i < n; i++) { L[at + i] = x[i]; R[at + i] = y[i]; }
      at += c; d.close();
    } });
    try {
      dec.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: track.ch || 2 });
      for (var i = find(k.t, a - 0.1); i < k.t.length && k.t[i] < b + 0.02; i++) {
        var data = await src.get(k.off[i], k.size[i]);
        dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(k.t[i] * 1e6), data: data }));
        if (broke) throw broke;
      }
      await dec.flush(); if (broke) throw broke;
    } finally { if (dec.state !== 'closed') dec.close(); }
    return [L, R];
  };

  VB.openFrames = async function (t) {
    if (t.sample || !window.VideoDecoder || !window.AudioDecoder) return null;
    var files = await Promise.all([VB.vault.get('take:' + t.key + ':main'), VB.vault.get('take:' + t.key + ':cam')]);
    if (!files[0]) return null;
    var m = await VB.webm(files[0].blob); if (!m || !m.video || (t.main && t.main.audio && !m.audio)) return null;
    var c = null;
    if (files[1]) { c = await VB.webm(files[1].blob); if (!c || !c.video) return null; }
    for (var x of [m, c]) if (x && !(await VideoDecoder.isConfigSupported({ codec: x.video.dec, hardwareAcceleration: 'prefer-software' })).supported) return null;
    var mf = VB.Frames(files[0].blob, m.video, m.video.w, m.video.h), cf = c ? VB.Frames(files[1].blob, c.video, c.video.w, c.video.h) : null, off = t.cam_offset || 0;
    var src = { take: t, id: t.id, kind: 'frames', duration: t.duration, offset: off, main: { img: mf.canvas, w: mf.canvas.width, h: mf.canvas.height },
      cam: cf ? { img: cf.canvas, w: cf.canvas.width, h: cf.canvas.height } : null, hasAudio: !!m.audio, frame: function () {},
      want: function (s, noCam) { src.camGone = !!cf && s - off > cf.last + 0.5; return Promise.all([mf.at(s), cf && !noCam && !src.camGone ? cf.at(s - off) : null]); },
      sound: m.audio ? function (a, b) { return VB.pcm(files[0].blob, m.audio, a, b); } : null,
      release: function () { mf.close(); if (cf) cf.close(); } };
    return src;
  };
})();
