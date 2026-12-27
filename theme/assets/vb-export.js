/* vb-export.js (New Dawn, 2026-12-25): exports that are exact on any computer. The old export played the edit and recorded
   it live: a busy computer dropped pictures and shifted the sound, and the tab had to stay in front.
   Here picture k is drawn and stamped at k / 30 s, the sound is mixed offline to the same length (one minute at a time, so
   a long video needs no more memory than a short one), and a small MP4 writer puts them together, half a second of each in turn.
     VB.exactExport(W, H)             Promise<{video, audio} | null>: the encoder settings this browser supports
     VB.exportVideo(plan, opts)       same call and reply as VB.recordVideo (vb-engine.js, the live way), which browsers
                                      without the encoders and files that can't be read still use. reply.exact tells.
   The MP4 tables started as Reelstuber's rs-export.js. */
(function () {
  'use strict';
  var VB = window.VB, clamp = VB.clamp, FPS = 30, RATE = 48000, MINUTE = 60, WARM = 2;
  VB.recordVideo = VB.exportVideo;

  var support = {};
  VB.exactExport = function (W, H) {
    W = W || 1920; H = H || 1080; var k = W + 'x' + H;
    if (!support[k]) support[k] = (async function () {
      if (!window.VideoEncoder || !window.AudioEncoder || !window.VideoFrame || !window.AudioData || !window.OfflineAudioContext) return null;
      var audio = { codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 2, bitrate: 160000 };
      if (!(await AudioEncoder.isConfigSupported(audio)).supported) return null;
      var huge = W * H > 3e6;   // 4K: level 5.1
      for (var c of huge ? ['avc1.640033', 'avc1.4d0033', 'avc1.42e033'] : ['avc1.640028', 'avc1.4d0028', 'avc1.42e028']) {
        var video = { codec: c, width: W, height: H, bitrate: huge ? 32e6 : W * H > 1.2e6 ? 9e6 : 5e6, framerate: FPS, avc: { format: 'avc' } };
        try { if ((await VideoEncoder.isConfigSupported(video)).supported) return { video: video, audio: audio }; } catch (e) { /* next one */ }
      }
      return null;
    })()['catch'](function () { return null; });
    return support[k];
  };
  VB.exact = false;
  VB.exactExport().then(function (s) { VB.exact = !!s; });
  var liveOk = VB.canExport; VB.canExport = function () { return VB.exact || liveOk(); };
  var liveType = VB.recorderType; VB.exportsMp4 = function () { return VB.exact || /mp4/.test(liveType() || ''); };

  function cancelled() { return Object.assign(new Error('Export cancelled.'), { cancelled: true }); }
  /* A pause that isn't slowed down in a background tab (timers are) */
  var chan = new MessageChannel(), waiting = [];
  chan.port1.onmessage = function () { var f = waiting.shift(); if (f) f(); };
  function breathe() { return new Promise(function (ok) { waiting.push(ok); chan.port2.postMessage(0); }); }
  function bytes(b) { return b instanceof ArrayBuffer ? new Uint8Array(b.slice(0)) : new Uint8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }

  VB.exportVideo = async function (plan, opts) {
    opts = opts || {};
    if (!plan.outDur) throw new Error('The video is empty: add a take or a card first.');
    var d = VB.dims(plan.edit.aspect, opts.quality), cfg = await VB.exactExport(d[0], d[1]);
    if (cfg) {
      try { return await exact(plan, opts, d[0], d[1], cfg); }
      catch (e) {
        if (e.cancelled || e.missing || !liveOk() || opts.quality === '4k') throw e;
        console.warn('exact export failed, recording live instead: ' + (e && e.message));
      }
    }
    if (opts.quality === '4k') throw new Error('This browser can\'t make 4K files. Choose 1080p.');   // a live 4K recording would drop pictures
    return VB.recordVideo(plan, opts);
  };

  async function exact(plan, opts, W, H, cfg) {
    var sig = opts.signal || {}, clean = [], fail = null, srcs = {}, takes = {};
    function check() { if (sig.aborted) throw cancelled(); if (fail) throw fail; }
    plan.scenes.forEach(function (s) { if (s.type === 'take') takes[s.take.id] = s.take; });
    try {
      for (var id in takes) {
        var src = await VB.openFrames(takes[id]);
        if (!src) src = await VB.openTake(takes[id], { fresh: true });
        if (src.missing) throw Object.assign(new Error('“' + (takes[id].label || 'A take') + '” isn\'t on this computer. Re-link its file, or remove it from the edit.'), { missing: true });
        srcs[id] = src; clean.push(src.release); check();
      }
      var p2 = VB.plan(plan.edit, Object.keys(takes).map(function (k) { return takes[k]; }), srcs);
      await VB.loadFixes(p2); await VB.loadFrameFonts(); check();
      var total = Math.max(1, Math.round(p2.outDur * FPS)), dur = total / FPS, canvas = document.createElement('canvas');
      canvas.width = W; canvas.height = H;
      var g = canvas.getContext('2d', { alpha: false });

      /* the sound first (quick, and the file wants both side by side) */
      var aud = [], asc = null, ae = new AudioEncoder({ error: function (e) { fail = e; }, output: function (c, meta) {
        if (meta && meta.decoderConfig && meta.decoderConfig.description) asc = bytes(meta.decoderConfig.description);
        var b = new Uint8Array(c.byteLength); c.copyTo(b); aud.push(b);
      } });
      clean.push(function () { if (ae.state !== 'closed') ae.close(); });
      ae.configure(cfg.audio);
      var mix = await mixer(p2, dur, opts.music), samples = Math.round(dur * RATE);
      for (var w0 = 0; w0 < dur; w0 += MINUTE) {
        check();
        var pcm = await mix(w0, Math.min(dur, w0 + MINUTE)), at0 = Math.round(w0 * RATE), n = Math.min(pcm[0].length, samples - at0);
        for (var a = 0; a < n; a += 4800) {
          var z = Math.min(4800, n - a), buf = new Float32Array(z * 2); buf.set(pcm[0].subarray(a, a + z), 0); buf.set(pcm[1].subarray(a, a + z), z);
          var ad = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: z, numberOfChannels: 2, timestamp: Math.round((at0 + a) / RATE * 1e6), data: buf }); ae.encode(ad); ad.close();
        }
        if (opts.onProgress) opts.onProgress(0.06 * Math.min(1, (w0 + MINUTE) / dur), canvas);
      }
      await ae.flush(); check();

      /* the pictures */
      var file = writer({ W: W, H: H, fps: FPS, audio: aud, asc: asc || new Uint8Array([0x11, 0x90]) }), avcC = null, wake = null;
      var ve = new VideoEncoder({ error: function (e) { fail = e; if (wake) wake(); }, output: function (c, meta) {
        if (meta && meta.decoderConfig && meta.decoderConfig.description) avcC = bytes(meta.decoderConfig.description);
        var b = new Uint8Array(c.byteLength); c.copyTo(b); file.picture(b, c.timestamp, c.type === 'key'); if (wake) wake();
      } });
      clean.push(function () { if (ve.state !== 'closed') ve.close(); });
      ve.configure(cfg.video);
      var t0 = performance.now();
      for (var k = 0; k < total; k++) {
        check();
        var o = Math.min(k / FPS, p2.outDur - 0.001), L = VB.locate(p2, o);
        if (L && L.s.type === 'take') {
          var s = L.s.src;
          if (s.want) await s.want(L.picT);
          else if (s.kind === 'video') await Promise.all([VB.seek(s.main.el, L.picT), s.cam ? VB.seek(s.cam.el, L.picT - s.offset) : null]);
        }
        VB.render(g, W, H, p2, o, { product: opts.product, noCaptions: opts.noCaptions });
        var f = new VideoFrame(canvas, { timestamp: Math.round(k * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
        ve.encode(f, { keyFrame: k % (FPS * 2) === 0 }); f.close();
        while (ve.encodeQueueSize > 5) { check(); await new Promise(function (ok) { wake = function () { wake = null; ok(); }; }); }
        if (performance.now() - t0 > 60) { if (opts.onProgress) opts.onProgress(0.06 + 0.93 * (k + 1) / total, canvas); await breathe(); t0 = performance.now(); }
      }
      await ve.flush(); check();
      if (!avcC) throw new Error('the encoder gave no pictures');
      var blob = file.done(avcC);
      if (opts.onProgress) opts.onProgress(1, canvas);
      return { blob: blob, mime: 'video/mp4', ext: 'mp4', seconds: +dur.toFixed(1), width: W, height: H, exact: true };
    } finally { clean.forEach(function (f) { try { f(); } catch (e) { /* closing */ } }); }
  }

  /* ---------- the sound: mix(a, b) -> [left, right] of the finished video from a to b seconds */
  async function mixer(plan, dur, musicBlob) {
    var e = plan.edit, whole = {}, music = null, stretched = { seg: null };
    if (musicBlob && e.music.vol > 0) music = await decode(musicBlob)['catch'](function () { throw new Error('This music file can\'t be read. Try an MP3 or M4A.'); });
    function decode(blob) { return blob.arrayBuffer().then(function (b) { return new OfflineAudioContext(2, 1, RATE).decodeAudioData(b); }); }
    /* the take's own sound from a to b, in its own time */
    async function take(s, a, b) {
      var src = s.src;
      if (src.sound) return src.sound(a, b);
      var id = s.take.id;
      if (!whole[id]) {
        if (src.kind === 'sample') whole[id] = VB.sampleAudio(src.sample, new OfflineAudioContext(1, 1, RATE));
        else {
          if (src.duration > 20 * 60 || src.blob.size > 8e8) throw new Error('imported file too long to decode at once');
          whole[id] = await decode(src.blob)['catch'](function () { return new AudioBuffer({ length: 1, sampleRate: RATE, numberOfChannels: 2 }); });   // an imported clip without sound
        }
      }
      var ab = whole[id], n = Math.round((b - a) * RATE), i0 = Math.round(a * RATE), L = ab.getChannelData(0), R = ab.numberOfChannels > 1 ? ab.getChannelData(1) : L, l = new Float32Array(n), r = new Float32Array(n);
      l.set(L.subarray(i0, i0 + n)); r.set(R.subarray(i0, i0 + n));
      return [l, r];
    }
    return async function (from, to) {
      var a = Math.max(0, from - WARM), n = Math.ceil((to - a) * RATE), L = new Float32Array(n), R = new Float32Array(n);   // WARM seconds before, so filters and levels are settled at the seam
      for (var s of plan.scenes) {
        if (s.type !== 'take' || s.sc.mute || !s.src || s.start > to || s.start + s.dur < a) continue;
        for (var seg of s.segs) {
          if (s.src.hasAudio === false && !seg.fix) continue;
          var o0 = s.start + seg.o, x0 = Math.max(a, o0), x1 = Math.min(to, o0 + seg.len);
          if (x1 - x0 < 0.001) continue;
          var pcm;
          if (seg.fix && s.speed === 1) { var fp = VB.fixPcm(seg.fix), f0 = Math.round((x0 - o0) * RATE), f1 = f0 + Math.round((x1 - x0) * RATE); pcm = [fp.subarray(f0, f1), fp.subarray(f0, f1)]; }
          else if (s.speed === 1) pcm = await take(s, seg.a + (x0 - o0), seg.a + (x1 - o0));
          else {
            if (stretched.seg !== seg) { var raw = seg.fix ? [VB.fixPcm(seg.fix), VB.fixPcm(seg.fix)] : await take(s, seg.a, seg.b); stretched = { seg: seg, pcm: stretch(raw[0], s.speed, raw) }; }
            var j = Math.round((x0 - o0) * RATE), m = Math.round((x1 - x0) * RATE); pcm = [stretched.pcm[0].subarray(j, j + m), stretched.pcm[1].subarray(j, j + m)];
          }
          var at = Math.round((x0 - a) * RATE), len = Math.min(pcm[0].length, n - at), ramp = 192;   // 4 ms ramps: no click at a cut
          for (var i = 0; i < len; i++) {
            var k = 1; if (x0 === o0 && i < ramp) k = i / ramp; if (x1 === o0 + seg.len && len - i < ramp) k = Math.min(k, (len - i) / ramp);
            L[at + i] += pcm[0][i] * k; R[at + i] += pcm[1][i] * k;
          }
        }
      }
      var oc = new OfflineAudioContext(2, n, RATE), ab = oc.createBuffer(2, n, RATE); ab.copyToChannel(L, 0); ab.copyToChannel(R, 1);
      var vol = clamp(e.voice == null ? 1 : e.voice, 0, 2), node = oc.createBufferSource(), vg = oc.createGain(); node.buffer = ab; node.connect(vg);
      vg.gain.setValueAtTime(vol * VB.audioEnv(plan, a), 0);
      for (var t = a + 0.02; t < to; t += 0.02) vg.gain.linearRampToValueAtTime(vol * VB.audioEnv(plan, t), t - a);
      VB.voiceChain(oc, vg, e.voice_fx).connect(oc.destination); node.start(0);
      (plan.sfx || []).forEach(function (ev) {
        if (ev.t < a || ev.t >= to) return;
        var fx = oc.createBufferSource(), fg = oc.createGain(); fx.buffer = VB.sfx(oc, ev.kind);
        fg.gain.value = (e.sfx && e.sfx.vol != null ? e.sfx.vol : 0.6) * (ev.kind === 'click' ? 0.9 : 0.7); fx.connect(fg); fg.connect(oc.destination); fx.start(ev.t - a);
      });
      if (music) {
        var ms = oc.createBufferSource(), mg = oc.createGain(), want = null, hold = 0; ms.buffer = music; ms.loop = true; ms.connect(mg); mg.connect(oc.destination); ms.start(0, a % music.duration);
        for (var q = a; q < to; q += 0.05) {
          var i0 = Math.round((q - a) * RATE), sum = 0; for (var p = i0; p < i0 + 2400 && p < n; p += 4) sum += L[p] * L[p];
          if (Math.sqrt(sum / 600) * vol > 0.018) hold = q + 0.45;                                   // stays down between words
          var g = e.music.vol * (e.music.duck && q < hold ? 0.4 : 1) * clamp((dur - q) / 1.5, 0, 1);
          if (want === null) mg.gain.setValueAtTime(g, 0); else if (Math.abs(g - want) > 1e-4) mg.gain.setTargetAtTime(g, q - a, 0.15);
          want = g;
        }
      }
      var out = await oc.startRendering(), skip = Math.round((from - a) * RATE);
      return [out.getChannelData(0).subarray(skip), out.getChannelData(1).subarray(skip)];
    };
  }
  /* Faster or slower speech at the same pitch: overlapping pieces, each moved a little to where it fits the last one best. */
  function stretch(mono, speed, ch) {
    var N = 1920, hop = N / 2, seek = 480, n = Math.round(mono.length / speed), out = [new Float32Array(n + N), new Float32Array(n + N)], win = new Float32Array(N), prev = 0;
    for (var i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
    for (var o = 0, first = true; o < n; o += hop, first = false) {
      var ideal = Math.round(o * speed), best = ideal;
      if (!first) {
        var top = -Infinity, like = prev + hop;   // what would have come next without stretching
        for (var d = -seek; d <= seek; d += 6) {
          var p = ideal + d; if (p < 0) continue; var sum = 0, en = 1e-6;
          for (var j = 0; j < hop; j += 8) { var y = mono[p + j] || 0; sum += y * (mono[like + j] || 0); en += y * y; }
          sum /= Math.sqrt(en); if (sum > top) { top = sum; best = p; }
        }
      }
      for (var c = 0; c < 2; c++) for (var k = 0; k < N; k++) out[c][o + k] += (ch[c][best + k] || 0) * (first && k < hop ? 1 : win[k]);
      prev = best;
    }
    return [out[0].subarray(0, n), out[1].subarray(0, n)];
  }
  VB._stretch = stretch;

  /* ---------- the MP4 file: H.264 + AAC, index in front */
  function cat(list) { var n = 0, o = 0; list.forEach(function (x) { n += x.length; }); var r = new Uint8Array(n); list.forEach(function (x) { r.set(x, o); o += x.length; }); return r; }
  function u8() { return new Uint8Array(arguments); }
  function u16() { var a = arguments, r = new Uint8Array(a.length * 2), d = new DataView(r.buffer); for (var i = 0; i < a.length; i++) d.setUint16(i * 2, a[i] & 65535); return r; }
  function u32s(a) { var r = new Uint8Array(a.length * 4), d = new DataView(r.buffer); for (var i = 0; i < a.length; i++) d.setUint32(i * 4, a[i] >>> 0); return r; }
  function u32() { return u32s(Array.prototype.slice.call(arguments)); }
  function u64s(a) { var r = new Uint8Array(a.length * 8), d = new DataView(r.buffer); for (var i = 0; i < a.length; i++) { d.setUint32(i * 8, Math.floor(a[i] / 4294967296)); d.setUint32(i * 8 + 4, a[i] >>> 0); } return r; }
  function str(s) { return new Uint8Array(Array.from(s).map(function (c) { return c.charCodeAt(0); })); }
  function box(type) { var body = cat(Array.prototype.slice.call(arguments, 1)); return cat([u32(body.length + 8), str(type), body]); }
  function full(type, ver, flags) { return box.apply(null, [type, u32((ver << 24) | flags)].concat(Array.prototype.slice.call(arguments, 3))); }
  function runs(list) { var out = []; list.forEach(function (x) { var l = out[out.length - 1]; if (l && l[1] === x) l[0]++; else out.push([1, x]); }); return out; }
  function writer(o) {
    var VT = 90000, step = VT / o.fps, half = Math.round(o.fps / 2), parts = [], hold = [], held = 0, pos = 0, ai = 0, group = [];
    var V = { size: [], off: [], per: [], t: [], key: [] }, A = { size: [], off: [], per: [] };
    function put(tr, list) {
      if (!list.length) return;
      tr.off.push(pos); tr.per.push(list.length);
      list.forEach(function (d) { tr.size.push(d.length); hold.push(d); held += d.length; pos += d.length; });
      if (held > 8e6) { parts.push(new Blob(hold)); hold = []; held = 0; }   // the browser may keep finished parts on the disk
    }
    function turn(end) {
      put(V, group); group = [];
      var upto = end ? o.audio.length : Math.min(o.audio.length, Math.ceil(V.size.length / o.fps * RATE / 1024));
      if (upto > ai) { put(A, o.audio.slice(ai, upto)); ai = upto; }
    }
    return {
      picture: function (d, t, key) { group.push(d); V.t.push(t); V.key.push(key); if (group.length >= half) turn(false); },
      done: function (avcC) {
        turn(true);
        var vN = V.size.length, aN = A.size.length, ms = Math.round(vN / o.fps * 1000), MATRIX = u32(65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000), big = pos > 4.2e9;
        // some encoders store pictures out of order: then each one says how far its show time is from its place in the file
        var shift = V.t.map(function (t, i) { return Math.round(t * VT / 1e6) - i * step; }), mixed = shift.some(function (x) { return Math.abs(x) > 2; });
        function stsc(tr) { var out = [], prev = 0; tr.per.forEach(function (n, i) { if (n !== prev) { out.push(i + 1, n, 1); prev = n; } }); return full('stsc', 0, 0, u32(out.length / 3), u32s(out)); }
        function table(tr, n, stsd, stts, extra, base) {
          var offs = tr.off.map(function (x) { return x + base; });
          return box.apply(null, ['stbl', stsd, stts].concat(extra, [stsc(tr), full('stsz', 0, 0, u32(0, n), u32s(tr.size)), big ? full('co64', 0, 0, u32(offs.length), u64s(offs)) : full('stco', 0, 0, u32(offs.length), u32s(offs))]));
        }
        var dinf = box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1)));
        var avc1 = box('avc1', new Uint8Array(6), u16(1), new Uint8Array(16), u16(o.W, o.H), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 65535), box('avcC', avcC), box('colr', str('nclx'), u16(1, 1, 1), u8(0)));
        function desc(tag, body) { return cat([u8(tag, 0x80, 0x80, 0x80, body.length), body]); }
        var esds = full('esds', 0, 0, desc(3, cat([u16(2), u8(0), desc(4, cat([u8(0x40, 0x15, 0, 0, 0), u32(192000, 160000), desc(5, o.asc)])), desc(6, u8(2))])));
        var mp4a = box('mp4a', new Uint8Array(6), u16(1), new Uint8Array(8), u16(2, 16, 0, 0), u32(RATE * 65536), esds);
        function trak(id, w, h, vol, scale, dur, name, kind, head, stbl) {
          return box('trak', full('tkhd', 0, 3, u32(0, 0, id, 0, ms, 0, 0), u16(0, id === 2 ? 1 : 0, vol, 0), MATRIX, u32(w * 65536, h * 65536)),
            box('edts', full('elst', 0, 0, u32(1, ms, 0, 65536))),
            box('mdia', full('mdhd', 0, 0, u32(0, 0, scale, dur), u16(0x55C4, 0)), full('hdlr', 0, 0, u32(0), str(kind), new Uint8Array(12), str(name + '\0')), box('minf', head, dinf, stbl)));
        }
        function moov(base) {
          var keys = []; V.key.forEach(function (x, i) { if (x) keys.push(i + 1); });
          var extra = [full('stss', 0, 0, u32(keys.length), u32s(keys))];
          if (mixed) { var rr = runs(shift); extra.push(full('ctts', 1, 0, u32(rr.length), u32s([].concat.apply([], rr)))); }
          var list = [full('mvhd', 0, 0, u32(0, 0, 1000, ms, 65536), u16(256, 0), u32(0, 0), MATRIX, new Uint8Array(24), u32(3)),
            trak(1, o.W, o.H, 0, VT, vN * step, 'Video', 'vide', full('vmhd', 0, 1, new Uint8Array(8)), table(V, vN, full('stsd', 0, 0, u32(1), avc1), full('stts', 0, 0, u32(1, vN, step)), extra, base))];
          if (aN) list.push(trak(2, 0, 0, 256, RATE, aN * 1024, 'Sound', 'soun', full('smhd', 0, 0, new Uint8Array(4)), table(A, aN, full('stsd', 0, 0, u32(1), mp4a), full('stts', 0, 0, u32(1, aN, 1024)), [], base)));
          return box.apply(null, ['moov'].concat(list));
        }
        var ftyp = box('ftyp', str('isom'), u32(512), str('isomiso2avc1mp41')), hd = big ? 16 : 8, base = ftyp.length + moov(0).length + hd;
        if (hold.length) parts.push(new Blob(hold));
        return new Blob([ftyp, moov(base), big ? cat([u32(1), str('mdat'), u64s([pos + 16])]) : cat([u32(pos + 8), str('mdat')])].concat(parts), { type: 'video/mp4' });
      }
    };
  }
})();
