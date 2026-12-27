/* vb-say.js (New Dawn, round 2): "Replace one sentence". One line is recorded again and takes the place of the old one; the rest of
   the take stays. The new sound gets the loudness, the tone and the room of the take around it, and the picture is played a little
   slower or faster so it lasts exactly as long as the new words. All in this browser.
     VB.sentenceAt(words, i)          -> {i, j}: the sentence word i belongs to
     VB.slotOf(words, i, j, lo, hi)   -> [a, b]: the part of the take it fills, up to the words next to it
     VB.micLine()                     -> Promise<{stop() -> Promise<Float32Array 48 kHz>, level(), cancel()}>
     VB.makeLine(pcm, o)              o: {src, an, words, a, b, tight} -> Promise<{pcm, len, rate, gain, room}>
     VB.keepLine(takeKey, line, text) keeps it in the vault -> a fix for scene.fixes: {id, key, a, b, len, text, words, show}
     VB.loadFixes(plan) / fixPcm(fix) / fixBuffer(fix, ac)    what the preview and the export play
   show: 'keep' the picture as it is, 'zoom' a slow zoom over it, 'still' the picture stands while the line is said. */
(function () {
  'use strict';
  var VB = window.VB, clamp = VB.clamp, RATE = 48000, END = /[.?!…]["')\]]*$/, held = {}, asked = {};

  VB.sentenceAt = function (words, i) {
    var a = i, b = i;
    while (a > 0 && !END.test(words[a - 1][2]) && words[a][0] - words[a - 1][1] < 0.8 && i - a < 40) a--;
    while (b < words.length - 1 && !END.test(words[b][2]) && words[b + 1][0] - words[b][1] < 0.8 && b - i < 40) b++;
    return { i: a, j: b };
  };
  VB.slotOf = function (words, i, j, lo, hi) {
    var p = words[i - 1], n = words[j + 1], a = Math.max(lo, p ? Math.max(p[1], words[i][0] - 0.15) : words[i][0] - 0.15), b = Math.min(hi, n ? Math.min(n[0], words[j][1] + 0.25) : words[j][1] + 0.25);
    return [+Math.max(0, a).toFixed(3), +b.toFixed(3)];
  };

  VB.micLine = async function (micId) {
    var a = { echoCancellation: true, noiseSuppression: true, autoGainControl: true }; if (micId) a.deviceId = { exact: micId };
    var s = await navigator.mediaDevices.getUserMedia({ audio: a }), ac = new AudioContext(), an = ac.createAnalyser(), buf = new Float32Array(1024), parts = [];
    an.fftSize = 1024; ac.createMediaStreamSource(s).connect(an);
    var rec = new MediaRecorder(s, { audioBitsPerSecond: 192000 }), done = new Promise(function (ok) { rec.onstop = ok; });
    rec.ondataavailable = function (e) { if (e.data && e.data.size) parts.push(e.data); };
    rec.start(200);
    function off() { s.getTracks().forEach(function (t) { t.stop(); }); ac.close(); }
    return {
      level: function () { an.getFloatTimeDomainData(buf); var x = 0; for (var i = 0; i < buf.length; i++) x += buf[i] * buf[i]; return clamp(Math.sqrt(x / buf.length) * 4.5, 0, 1); },
      cancel: function () { if (rec.state !== 'inactive') rec.stop(); off(); },
      stop: async function () {
        if (rec.state !== 'inactive') rec.stop(); await done; off();
        var ab = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await new Blob(parts, { type: rec.mimeType }).arrayBuffer());
        return ab.getChannelData(0).slice();
      }
    };
  };

  /* ---- measuring */
  function frames(x) { var hop = 960, n = Math.floor(x.length / hop), out = new Float32Array(n); for (var i = 0; i < n; i++) { var s = 0; for (var j = i * hop; j < i * hop + hop; j++) s += x[j] * x[j]; out[i] = 10 * Math.log10(s / hop + 1e-10); } return out; }
  function pct(a, q) { var s = Array.from(a).sort(function (x, y) { return x - y; }); return s.length ? s[Math.floor(clamp(q, 0, 1) * (s.length - 1))] : -90; }
  /* loudness of the talking parts, and how much bass and treble it has against the middle */
  function voice(x) {
    var f = frames(x), top = pct(f, 0.95), floor = Math.max(top - 22, -60), lo = 0, hi = 0, l = 0, h = 0, e = [0, 0, 0], n = 0, kl = 1 - Math.exp(-2 * Math.PI * 300 / RATE), kh = 1 - Math.exp(-2 * Math.PI * 3000 / RATE), sum = 0;
    for (var i = 0; i < f.length; i++) for (var j = i * 960; j < i * 960 + 960; j++) {
      l += (x[j] - l) * kl; h += (x[j] - h) * kh; if (f[i] < floor) continue;
      e[0] += l * l; e[1] += (h - l) * (h - l); e[2] += (x[j] - h) * (x[j] - h); sum += x[j] * x[j]; n++;
    }
    lo = 10 * Math.log10((e[0] + 1e-9) / (e[1] + 1e-9)); hi = 10 * Math.log10((e[2] + 1e-9) / (e[1] + 1e-9));
    return { db: n ? 10 * Math.log10(sum / n + 1e-10) : -90, low: lo, high: hi, floor: floor, top: top };
  }
  VB._voiceOf = voice;
  async function sound(src, a, b) {
    if (src.kind === 'sample') { var sb = VB.sampleAudio(src.sample, new OfflineAudioContext(1, 1, RATE)).getChannelData(0); return sb.slice(Math.round(a * RATE), Math.round(b * RATE)); }
    var own = await VB.openFrames(src.take), l, r;
    try {
      if (own && own.sound) { var p = await own.sound(a, b); l = p[0]; r = p[1]; }
      else {
        if (src.blob.size > 8e8) throw new Error('This file is too big to match the sound to.');
        var ab = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await src.blob.arrayBuffer()), i0 = Math.round(a * RATE), i1 = Math.round(b * RATE);
        l = ab.getChannelData(0).subarray(i0, i1); r = ab.numberOfChannels > 1 ? ab.getChannelData(1).subarray(i0, i1) : l;
      }
    } finally { if (own) own.release(); }
    var out = new Float32Array(l.length); for (var i = 0; i < out.length; i++) out[i] = (l[i] + r[i]) / 2; return out;
  }
  VB.takeSound = sound;

  VB.makeLine = async function (pcm, o) {
    var f = frames(pcm), v = voice(pcm), first = -1, last = -1, i, slot = o.b - o.a;
    if (v.db < -58) throw new Error('No voice in this recording. Check the microphone and say it again.');
    var gate = Math.max(v.top - 30, pct(f, 0.1) + 8);
    for (i = 0; i < f.length - 1; i++) if (f[i] > gate && f[i + 1] > gate) { if (first < 0) first = i; last = i + 1; }
    if (first < 0) throw new Error('No voice in this recording. Say it again, closer to the microphone.');
    var x = pcm.slice(Math.max(0, first * 960 - 3360), Math.min(pcm.length, (last + 1) * 960 + 4800));
    var hasOld = !!(o.src.take.sample || (o.src.take.main && o.src.take.main.audio)), old = null, room = null, gain = 1, rv = null;
    if (hasOld) {
      var dur = o.src.duration || o.src.take.duration; old = await sound(o.src, Math.max(0, o.a - 15), Math.min(dur, o.b + 15)); rv = voice(old);
      if (rv.db > -55) {
        /* tone: bass and treble as in the take, at most 6 dB either way */
        var oc = new OfflineAudioContext(1, x.length, RATE), b = oc.createBuffer(1, x.length, RATE), n = oc.createBufferSource(), ls = oc.createBiquadFilter(), hs = oc.createBiquadFilter(), nv = voice(x);
        b.copyToChannel(x, 0); n.buffer = b; ls.type = 'lowshelf'; ls.frequency.value = 300; ls.gain.value = clamp(rv.low - nv.low, -6, 6); hs.type = 'highshelf'; hs.frequency.value = 3000; hs.gain.value = clamp(rv.high - nv.high, -6, 6);
        n.connect(ls); ls.connect(hs); hs.connect(oc.destination); n.start(); x = (await oc.startRendering()).getChannelData(0).slice();
        gain = Math.pow(10, clamp(rv.db - voice(x).db, -24, 24) / 20);
      }
      /* the room: the quietest third of a second near the sentence that isn't plain silence */
      var of = frames(old), best = 1e9, at = -1, len = 16;
      for (i = 0; i + len < of.length; i++) { var s = 0, dead = false; for (var j = i; j < i + len; j++) { s += of[j]; if (of[j] < -88) dead = true; } if (!dead && s < best) { best = s; at = i; } }
      if (at >= 0 && best / len < rv.db - 14) room = old.slice(at * 960, (at + len) * 960);
    }
    /* length: a little quicker or slower is not heard; the picture does the rest */
    var want = x.length / RATE / slot, k = o.tight ? clamp(want, 0.85, 1.25) : clamp(want, 0.93, 1.08);
    if (Math.abs(k - 1) > 0.01) x = VB._stretch(x, k, [x, x])[0].slice();
    var peak = 0, own = frames(x), g = 1, tv = voice(x), quiet = tv.top - 26; for (i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]) * gain); if (peak > 0.97) gain *= 0.97 / peak;
    for (i = 0; i < x.length; i++) { var to = own[Math.min(own.length - 1, Math.floor(i / 960))] < quiet && room ? 0.25 : 1; g += (to - g) * (to > g ? 0.004 : 0.0006); x[i] *= g * gain; }
    if (room) { var m = room.length, cf = 1920, per = m - cf; for (i = 0; i < x.length; i++) { var c = i % per, w = c < cf && i >= per ? c / cf : 1, y = room[c] * Math.sqrt(w); if (w < 1) y += room[c + per] * Math.sqrt(1 - w); x[i] += y; } }
    for (i = 0; i < 192; i++) { x[i] *= i / 192; x[x.length - 1 - i] *= i / 192; }
    var len2 = x.length / RATE;
    return { pcm: x, len: +len2.toFixed(4), rate: slot / len2, gain: 20 * Math.log10(gain), room: !!room, old: rv, now: voice(x) };
  };

  /* ---- keeping and playing */
  function wav(x) {
    var b = new ArrayBuffer(44 + x.length * 2), d = new DataView(b), i; function s(o, t) { for (var j = 0; j < t.length; j++) d.setUint8(o + j, t.charCodeAt(j)); }
    s(0, 'RIFF'); d.setUint32(4, 36 + x.length * 2, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, RATE, true); d.setUint32(28, RATE * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); s(36, 'data'); d.setUint32(40, x.length * 2, true);
    for (i = 0; i < x.length; i++) d.setInt16(44 + i * 2, Math.round(clamp(x[i], -1, 1) * 32767), true);
    return new Blob([b], { type: 'audio/wav' });
  }
  VB.keepLine = async function (takeKey, line, text, a, b, show) {
    var id = VB.uid('x').slice(0, 20), key = 'fix:' + takeKey + ':' + id;
    await VB.vault.put(key, wav(line.pcm), { name: 'New line: ' + String(text).slice(0, 40) });
    held[key] = line.pcm;
    return { id: id, key: key, a: a, b: b, len: line.len, text: String(text).slice(0, 400), words: VB.spread(text, 0.07, line.len - 0.1), show: show || 'keep' };
  };
  function open(fix) {
    if (held[fix.key]) return Promise.resolve(held[fix.key]);
    return asked[fix.key] = asked[fix.key] || VB.vault.get(fix.key).then(function (r) {
      delete asked[fix.key]; if (!r || !r.blob) return null;
      return r.blob.slice(44).arrayBuffer().then(function (b) { var i16 = new Int16Array(b), x = new Float32Array(i16.length); for (var i = 0; i < x.length; i++) x[i] = i16[i] / 32767; held[fix.key] = x; return x; });
    });
  }
  VB.openFix = open;
  VB.loadFixes = async function (plan) {
    for (var s of plan.scenes) for (var g of s.segs || []) if (g.fix && !(await open(g.fix))) throw Object.assign(new Error('The new line “' + g.fix.text.slice(0, 60) + '” isn\'t on this computer. Say it again here, or remove it in the Words tab.'), { missing: true });
  };
  VB.fixPcm = function (fix) { var x = held[fix.key]; if (!x) throw new Error('The new line isn\'t loaded.'); return x; };
  VB.fixBuffer = function (fix, ac) {
    var x = held[fix.key]; if (!x) { open(fix); return null; }
    var b = ac.createBuffer(1, x.length, RATE); b.copyToChannel(x, 0); return b;
  };
})();
