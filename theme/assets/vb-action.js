/* vb-action.js (New Dawn, 2026-12-25): "Find the action": zooms from the picture itself. Click zooms need the browser extension
   and a recorded tab; this works for any window, a whole screen, and imported videos. It looks at 4 pictures a second, sees
   where something changed (typing, a menu, a button, a new row), and plans zooms there. No zoom for changes all over the
   screen (scrolling, a new page) or things that never stop moving (a clock, a playing video). Nothing leaves the computer.
     VB.findAction(src, opts)   src from VB.openTake. opts: {from, to, level, lead, hold, onProgress(0..1), signal}
                                -> Promise<{zooms: [{s, e, z, pts}], seen: seconds looked at}>
     VB.planAction(samples, opts)  the rule part alone (no video): samples [{t, hot: [[column, row, power]...], share}] */
(function () {
  'use strict';
  var VB = window.VB, clamp = VB.clamp, W = 320, H = 180, CX = 24, CY = 14, STEP = 0.25, NET = 22, STAY = 5;   // STAY: a change counts if it is still there 5 pictures (1.25 s) later

  VB.findAction = async function (src, opts) {
    opts = opts || {};
    if (src.kind !== 'sample' && src.kind !== 'video') throw new Error('The video of this take is not on this computer, so there is nothing to look at.');
    var from = opts.from || 0, to = Math.min(opts.to || src.duration, src.duration), c = document.createElement('canvas'); c.width = W; c.height = H;
    var g = c.getContext('2d', { willReadFrequently: true }), ring = [], samples = [], own = null, el = null, t0 = performance.now();
    if (src.kind === 'video') { own = await VB.openFrames(src.take); if (!own) { own = await VB.openTake(src.take, { fresh: true }); el = own.main.el; } }
    var s = own || src, back = src.kind === 'sample' ? src : null;
    try {
      g.imageSmoothingQuality = 'medium';
      for (var t = from; t <= to; t += STEP) {
        if (opts.signal && opts.signal.aborted) throw Object.assign(new Error('Stopped.'), { cancelled: true });
        if (s.want) await s.want(t, true); else if (el) await VB.seek(el, t); else back.frame(t);
        g.drawImage(s.main.img, 0, 0, W, H);
        var d = g.getImageData(0, 0, W, H).data, now = new Uint8Array(W * H * 3);
        for (var i = 0, j = 0; i < d.length; i += 4) { now[j++] = d[i]; now[j++] = d[i + 1]; now[j++] = d[i + 2]; }
        ring.push({ t: t, px: now });
        if (ring.length > STAY + 1) { samples.push(compare(ring[0].px, ring[1].px, ring[STAY + 1].px, ring[1].t)); ring.shift(); }
        if (performance.now() - t0 > 40) { if (opts.onProgress) opts.onProgress((t - from) / Math.max(0.1, to - from)); await new Promise(function (ok) { setTimeout(ok); }); t0 = performance.now(); }
      }
      while (ring.length > 1) { samples.push(compare(ring[0].px, ring[1].px, ring[ring.length - 1].px, ring[1].t)); ring.shift(); }
    } finally { if (own) own.release(); }
    return { zooms: VB.planAction(samples, opts), seen: to - from };
  };
  /* a = before, b = just after, z = a moment later. `share` is everything that moved (a page change, a scroll); `hot` only what
     moved and stayed moved, so a pointer passing by, a blinking cursor or a hover that ends does not count. `net` is how much
     detail the picture gained or lost there: typing adds letters, but a pointer takes along what it brings, so its net is ~0. */
  function compare(a, b, z, t) {
    var power = new Float32Array(CX * CY), moved = new Uint16Array(CX * CY), hot = [], n = 0, net = 0;
    for (var y = 0, p = 0; y < H; y++) for (var x = 0, row = Math.floor(y * CY / H) * CX; x < W; x++, p += 3) {
      var c = row + Math.floor(x * CX / W), st = far(a, z, p), df = far(a, b, p);
      if (df <= 14) continue;
      moved[c]++; if (st > 14) power[c] += Math.min(1, Math.min(df, st) / 60);
    }
    for (var i = 0; i < power.length; i++) { if (moved[i] > 3) n++; if (power[i] > 1.6) hot.push([i % CX, Math.floor(i / CX), Math.min(40, power[i])]); }
    for (y = 0; y < H - 1; y++) for (x = 0, row = Math.floor(y * CY / H) * CX; x < W - 1; x++) if (moved[row + Math.floor(x * CX / W)]) { p = (y * W + x) * 3; net += edge(b, p) - edge(a, p); }
    return { t: t, hot: hot, share: n / power.length, net: net / 60 };
  }
  function edge(a, p) { return Math.min(90, Math.abs(a[p + 1] - a[p + 4]) + Math.abs(a[p + 1] - a[p + W * 3 + 1])); }
  function far(a, b, p) { return Math.max(Math.abs(a[p] - b[p]), Math.abs(a[p + 1] - b[p + 1]), Math.abs(a[p + 2] - b[p + 2])); }

  VB.planAction = function (samples, opts) {
    opts = opts || {};
    var level = opts.level || 1.7, lead = opts.lead == null ? 0.7 : opts.lead, hold = opts.hold || 2.4, from = opts.from || 0, to = opts.to || (samples.length ? samples[samples.length - 1].t : 0);
    /* cells that change more than half of the time are a clock or a video, not the action */
    var busy = {}, N = samples.length;
    samples.forEach(function (s) { s.hot.forEach(function (h) { var k = h[1] * CX + h[0]; busy[k] = (busy[k] || 0) + 1; }); });
    var spots = [];
    samples.forEach(function (s) {
      if (s.share > 0.4) { spots.push({ t: s.t, page: true }); return; }
      var hot = s.hot.filter(function (h) { return N < 24 || busy[h[1] * CX + h[0]] < N * 0.5; });
      if (!hot.length) return;
      var m = 0, mx = 0, my = 0; hot.forEach(function (h) { m += h[2]; mx += (h[0] + 0.5) * h[2]; my += (h[1] + 0.5) * h[2]; }); mx /= m; my /= m;
if (m >= 60 && s.net < -60) return;                              // something closed or faded away: nothing to look at there
      var vx = 0, vy = 0; hot.forEach(function (h) { vx += h[2] * Math.pow(h[0] + 0.5 - mx, 2); vy += h[2] * Math.pow(h[1] + 0.5 - my, 2); });
      spots.push({ t: s.t, x: mx / CX, y: my / CY, w: Math.min(1, 3.4 * Math.sqrt(vx / m) / CX), h: Math.min(1, 3.4 * Math.sqrt(vy / m) / CY), m: m, small: m < 60 && hot.length <= 5, net: s.net });
    });
    /* a pointer coming to rest is one small change; typing is several in a row at one place */
    spots = spots.filter(function (p) {
      if (p.page || !p.small || Math.abs(p.net) > 34) return true;   // (a small one with new detail: a badge, a tick, a switch)
var sum = 0, n = 0;
      spots.forEach(function (q) { if (!q.page && q.small && Math.abs(q.net) <= 34 && Math.abs(q.t - p.t) <= 1.3 && Math.hypot(q.x - p.x, (q.y - p.y) * 0.6) < 0.14) { sum += q.net; n++; } });
      return n >= 3 && Math.abs(sum) >= NET;
    });
    /* neighbours in time and place are one region; a jump pans, a page change ends it */
    var regs = [], r = null;
    spots.forEach(function (p) {
      if (p.page) { if (r) r.shut = p.t; r = null; return; }
      if (Math.max(p.w, p.h) > 0.8) return;                         // too wide to be worth a zoom
      var l = r && r.pts[r.pts.length - 1];
      if (!r || p.t - r.last > 1.5) { r = { s: p.t, last: p.t, pts: [], size: 0, m: 0, n: 0 }; regs.push(r); l = null; }
      if (!l || (Math.hypot(p.x - l[1], p.y - l[2]) > 0.16 && p.t - l[0] > 0.9)) r.pts.push([p.t, p.x, p.y, p.m]);
      else { var k = p.m / (l[3] + p.m); l[1] += (p.x - l[1]) * k; l[2] += (p.y - l[2]) * k; l[3] += p.m; }
      r.last = p.t; r.size = Math.max(r.size, p.w, p.h); r.m += p.m; r.n++;
    });
    var out = regs.filter(function (q) { return q.m >= 8; }).map(function (q) {
      var e = Math.min(to, q.last + Math.max(0.9, hold - 0.6)); if (q.shut) e = Math.min(e, Math.max(q.shut - 0.05, q.last + 0.5));
      var pts = q.pts.map(function (p) { return [+p[0].toFixed(2), +clamp(p[1], 0, 1).toFixed(3), +clamp(p[2], 0, 1).toFixed(3)]; });
      return { s: +Math.max(from, q.s - STEP - lead).toFixed(2), e: +e.toFixed(2), z: +clamp(Math.min(level, 0.92 / Math.max(0.3, q.size)), 1.2, 3).toFixed(1), pts: pts, auto: false, m: q.m, last: q.last + 0.8 };
    });
    /* two zooms with a blink between them are one */
    for (var i = out.length - 1; i > 0; i--) { var a = out[i - 1], b = out[i]; if (b.s - a.e >= 0.9) continue; if (b.s - 0.9 >= a.last) { a.e = +(b.s - 0.9).toFixed(2); continue; } a.last = b.last; a.e = b.e; a.z = Math.min(a.z, b.z); a.pts = a.pts.concat(b.pts); a.m += b.m; out.splice(i, 1); }
    out = out.filter(function (z) { return z.e - z.s >= 1.2; });
    if (out.length > 40) out = out.sort(function (a, b) { return b.m - a.m; }).slice(0, 40).sort(function (a, b) { return a.s - b.s; });   // the strongest 40
    out.forEach(function (z) { delete z.m; delete z.last; z.pts = z.pts.slice(0, 40); });
    return out;
  };
})();

/* The first three seconds (hook check) and the second version of an edit. */
(function () {
  'use strict';
  var VB = window.VB, OPENERS = /^(hi|hey|hello|welcome|good (morning|evening)|what'?s up|so today|today|in this video|my name|this is|i'?m)\b/i;
  /* Words spoken in the finished video: [{t, end, w, si, i}] up to `until` seconds */
  function spoken(plan, until) {
    var out = [];
    plan.scenes.forEach(function (s, si) {
      if (s.start > until || s.type !== 'take' || s.sc.mute) return;
      VB.wordsOf(s.take).forEach(function (w, i) { var o = VB.outOf(plan, si, (w[0] + w[1]) / 2); if (o >= 0 && o <= until) out.push({ t: Math.max(s.start, o - (w[1] - w[0]) / 2 / s.speed), w: w[2], si: si, i: i }); });
    });
    return out;
  }
  /* -> {said, items: [[level, text, fix-key]]}; quiet(scene) -> seconds of silence before the first sound, or null (not known yet) */
  VB.hookCheck = function (plan, quiet) {
    var e = plan.edit, first = plan.scenes[0], items = [], said = spoken(plan, 12), in3 = said.filter(function (w) { return w.t < 3; }), start = said.length ? said[0].t : null;
    if (!first || !plan.outDur) return { said: '', items: [] };
    if (first.type === 'card' && first.dur > 1.2) items.push(['warn', 'Opens with a title card for ' + first.dur.toFixed(1) + ' s. Show the app or your face first, the card can come right after.', plan.scenes.some(function (s) { return s.type === 'take'; }) ? 'card' : '']);
    if (start == null) { var q = first.type === 'take' && quiet ? quiet(first) : null; if (q != null) start = q / first.speed; }
    if (start != null && first.type === 'take' && start > 0.8) items.push(['warn', 'Nothing is said for the first ' + start.toFixed(1) + ' s.', 'trim']);
    var line = said.slice(0, 14).map(function (w) { return w.w; }).join(' ');
    if (OPENERS.test(line)) items.push(['warn', 'Starts with a greeting: “' + said.slice(0, 6).map(function (w) { return w.w; }).join(' ') + '…”. Open with the problem or the result, say hello later.', greetEnd(said) ? 'greet' : 'words']);
    var text = e.captions && e.captions.on && said.length, over = false;
    plan.scenes.forEach(function (s, si) { if (s.start < 3 && s.type === 'take') (s.sc.texts || []).forEach(function (x) { var o = VB.outOf(plan, si, x.s); if (o >= 0 && o < 3) over = true; }); });
    if (!text && !over && first.type !== 'card') items.push(['warn', 'No words on the picture in the first 3 s. Many people watch without sound.', said.length ? 'captions' : 'title']);
    if (!items.length) items.push(['good', 'The first 3 seconds talk, show something and can be read without sound.', '']);
    return { said: in3.map(function (w) { return w.w; }).join(' '), known: said.length > 0, items: items };
  };
  /* The greeting ends with its sentence, if something follows it */
  function greetEnd(said) {
    for (var i = 0; i < Math.min(12, said.length - 3); i++) if (/[.!?]$/.test(said[i].w) && said[i + 1].si === said[0].si) return { si: said[0].si, a: said[0].i, b: said[i].i };
    return null;
  }
  VB.greeting = function (plan) { return greetEnd(spoken(plan, 12)); };
  VB.firstWord = function (plan) { return spoken(plan, 12)[0] || null; };

  /* The same edit in the other shape: the layout, the captions and the progress bar move with it; cuts, zooms, shots and words stay. */
  VB.otherVersion = function (edit, takes) {
    var e = JSON.parse(JSON.stringify(edit)), cam = (takes || []).some(function (t) { return t.mode === 'screen_cam' && edit.scenes.some(function (s) { return s.take === t.id; }); }) && !e.cam.hidden;
    if (e.aspect === '9:16') { e.aspect = '16:9'; if (e.layout === 'stack' || e.layout === 'crop') e.layout = cam ? 'pip' : 'screen'; e.pad = Math.max(e.pad, 0.05); e.captions.pos = 'bottom'; }
    else {
      e.aspect = '9:16'; e.layout = cam ? 'stack' : 'crop'; e.pad = Math.min(e.pad, 0.03); e.progress = true;
      if (e.captions.on) e.captions.pos = cam ? 'middle' : 'bottom';
      e.scenes.forEach(function (s) { if (s.layout === 'pip' || s.layout === 'side') s.layout = ''; (s.texts || []).forEach(function (x) { if (x.pos && x.pos[0] === 'b') x.pos = 'c'; }); });
    }
    return e;
  };
})();
