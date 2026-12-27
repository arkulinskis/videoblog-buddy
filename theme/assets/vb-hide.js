/* vb-hide.js (New Dawn, round 2): "Hide private data". An email address, a key, a name: select it once and it is covered in the
   whole recording, also while the page scrolls or the window moves. Everything runs in this browser.
     VB.covers(list, t)            the rectangles [x, y, w, h] (0..1) to cover at take time t
     VB.covered(pic, list, t)      the picture with those rectangles painted over. The drawing code (vb-engine.js) uses this picture for
                                   everything it draws, so nothing under a cover reaches a frame, a zoom, a blurred background or a still.
     VB.hidesOf(edit, takeId, sc)  every cover of a take: edit.hides (they belong to the recording) and the scene's own blur boxes
     VB.follow(src, items, opts)   finds the items in every picture -> [{id, path, lost, weak, seen}]
     VB.readScreen(src, opts)      reads the letters in the pictures that differ -> {found: [{kind, text, t, x, y, w, h}], looked}
   A cover is a made-up pattern, never computed from what is under it: a mosaic or a soft blur of the real picture can partly be undone.
   A hide: {id, take, label, kind, x, y, w, h, t, s, e, path: [[from, to, x, y, w, h, 1 when lost]], lost: [[from, to, looked at 0/1]]}.
   Without a path it stays in one place. When the item can't be found any more, everything that changed since stays covered and the
   span goes into `lost`, so the person can look. Over-covering is fine, a gap is not: a cover always spans where the item was AND is. */
(function () {
  'use strict';
  var VB = window.VB, clamp = VB.clamp, SLACK = 0.05;

  /* ------------------------------------------------------------------ drawing */
  VB.covers = function (list, t) {
    var out = [];
    (list || []).forEach(function (h) {
      if (h.kind && h.kind !== 'blur' && h.take === undefined) return;             // spotlights and red boxes
      if (t < h.s - SLACK || t > h.e + SLACK) return;
      if (!h.path || !h.path.length) { if (!h.path) out.push([h.x, h.y, h.w, h.h]); return; }
      for (var i = 0; i < h.path.length; i++) { var p = h.path[i]; if (p[0] - SLACK <= t && p[1] + SLACK >= t) out.push([p[2], p[3], p[4], p[5]]); }
    });
    return out;
  };
  VB.hidesOf = function (edit, takeId, sc) {
    var a = ((edit && edit.hides) || []).filter(function (h) { return h.take === takeId; });
    return sc && sc.boxes ? a.concat(sc.boxes.filter(function (b) { return b.kind === 'blur'; })) : a;
  };
  var frost = null;
  function pattern() {   // looks like frosted glass; the same for every cover, made of nothing but numbers
    if (frost) return frost;
    frost = document.createElement('canvas'); frost.width = 256; frost.height = 128;
    var g = frost.getContext('2d'), seed = 7; function r() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    g.fillStyle = '#8b939c'; g.fillRect(0, 0, 256, 128);
    for (var i = 0; i < 90; i++) {
      var x = r() * 256, y = r() * 128, q = 14 + r() * 26, gr = g.createRadialGradient(x, y, 0, x, y, q), c = r() > 0.5 ? '176,184,192' : '104,112,122';
      gr.addColorStop(0, 'rgba(' + c + ',.42)'); gr.addColorStop(1, 'rgba(' + c + ',0)'); g.fillStyle = gr; g.fillRect(x - q, y - q, q * 2, q * 2);
    }
    return frost;
  }
  var sheets = {};
  VB.covered = function (pic, list, t, slot) {
    if (!pic || !pic.img || !list || !list.length) return pic;
    var rects = VB.covers(list, t); if (!rects.length) return pic;
    var c = sheets[slot || 'main'] || (sheets[slot || 'main'] = document.createElement('canvas'));
    if (c.width !== pic.w || c.height !== pic.h) { c.width = pic.w; c.height = pic.h; }
    var g = c.getContext('2d', { alpha: false });
    try { g.drawImage(pic.img, 0, 0, pic.w, pic.h); } catch (e) { g.fillStyle = '#777'; g.fillRect(0, 0, pic.w, pic.h); }
    var tex = pattern();
    rects.forEach(function (r) {
      var x = Math.floor(r[0] * pic.w), y = Math.floor(r[1] * pic.h), w = Math.ceil(r[2] * pic.w) + 1, h = Math.ceil(r[3] * pic.h) + 1;
      g.fillStyle = '#8b939c'; g.fillRect(x, y, w, h); g.drawImage(tex, 0, 0, Math.min(256, w / 2 + 8), Math.min(128, h / 2 + 8), x, y, w, h);
    });
    return { img: c, w: pic.w, h: pic.h, under: true };
  };

  /* ------------------------------------------------------------------ finding the item in every picture */
  var BLOCK = 16, FOUND = 0.72, SURE = 0.86, PART = 0.88;
  function grayOf(g, w, h) {
    var d = g.getImageData(0, 0, w, h).data, n = w * h, out = new Uint8Array(n);
    for (var i = 0, j = 0; i < n; i++, j += 4) out[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
    return out;
  }
  function halfOf(p, w, h) {
    var hw = w >> 1, hh = h >> 1, out = new Uint8Array(hw * hh);
    for (var y = 0, o = 0; y < hh; y++) for (var x = 0, i = y * 2 * w; x < hw; x++, i += 2) out[o++] = (p[i] + p[i + 1] + p[i + w] + p[i + w + 1] + 2) >> 2;
    return out;
  }
  /* A piece of a picture to look for: offsets of its points and their values, centred */
  function patch(img, W, x, y, w, h, max) {
    var step = Math.max(1, Math.sqrt(w * h / max)), xs = [], ys = [], v = [], fx, fy;
    for (fy = 0; fy < h; fy += step) for (fx = 0; fx < w; fx += step) { var px = Math.floor(fx), py = Math.floor(fy); xs.push(px); ys.push(py); v.push(img[(y + py) * W + x + px]); }
    var n = v.length, m = 0, e = 0, i; for (i = 0; i < n; i++) m += v[i]; m /= n;
    var off = new Int32Array(n), val = new Float32Array(n);
    for (i = 0; i < n; i++) { off[i] = ys[i] * W + xs[i]; val[i] = v[i] - m; e += val[i] * val[i]; }
    return { off: off, val: val, n: n, norm: Math.sqrt(e), w: w, h: h, flat: Math.sqrt(e / n) };
  }
  /* Likeness -1..1 of the patch at a place, whatever the brightness or contrast there */
  function like(img, p, at) {
    var s = 0, q = 0, c = 0, off = p.off, val = p.val, n = p.n;
    for (var i = 0; i < n; i++) { var v = img[at + off[i]]; s += v; q += v * v; c += v * val[i]; }
    var d = q - s * s / n;
    return d < n * 2 ? 0 : c / (Math.sqrt(d) * p.norm);
  }
  function bits(it, F) {   // the item, and halves of it for when an edge or a pointer covers a part
    var x = it.px, y = it.py, w = it.pw, h = it.ph, W = F.W, hw = W >> 1;
    function pair(dx, dy, w2, h2) {
      return { dx: dx, dy: dy, w: w2, h: h2, full: patch(F.p, W, x + dx, y + dy, w2, h2, 900), small: patch(F.s, hw, (x + dx) >> 1, (y + dy) >> 1, Math.max(4, w2 >> 1), Math.max(3, h2 >> 1), 110) };
    }
    var list = [pair(0, 0, w, h)], a = Math.max(5, Math.ceil(h * 0.55)), b = Math.max(10, Math.ceil(w * 0.5));
    if (h >= 9) list.push(pair(0, 0, w, a), pair(0, h - a, w, a));
    if (w >= 28) list.push(pair(0, 0, b, h), pair(w - b, 0, b, h));
    return list;
  }
  /* Every place that looks like the patch, best first: [[score, x, y]] in full-size pixels of the item's corner */
  function search(F, b, hints, dirty) {
    var W = F.W, H = F.H, hw = W >> 1, hh = H >> 1, s = b.small, sw = s.w, sh = s.h, cand = [], x, y, i;
    function test(cx, cy) { var v = Math.abs(like(F.s, s, cy * hw + cx)); if (v > 0.42) cand.push([v, cx, cy]); }
    if (!dirty || dirty.all) { for (y = 0; y + sh < hh; y++) for (x = 0; x + sw < hw; x++) test(x, y); }
    else {
      var bw = F.bw, seen = new Uint8Array(hw * hh), k = BLOCK >> 1;
      for (i = 0; i < dirty.list.length; i++) {
        var bx = dirty.list[i] % bw * k, by = Math.floor(dirty.list[i] / bw) * k;
        for (y = Math.max(0, by - sh); y < Math.min(hh - sh, by + k); y++) for (x = Math.max(0, bx - sw); x < Math.min(hw - sw, bx + k); x++) { var at = y * hw + x; if (!seen[at]) { seen[at] = 1; test(x, y); } }
      }
    }
    cand.sort(function (p, q) { return q[0] - p[0]; });
    var tops = [], got = [];
    for (i = 0; i < cand.length && tops.length < 26; i++) { var c = cand[i]; if (!tops.some(function (t) { return Math.abs(t[0] - c[1]) <= 2 && Math.abs(t[1] - c[2]) <= 1; })) tops.push([c[1], c[2]]); }
    var spots = tops.map(function (t) { return [t[0] * 2, t[1] * 2, 3]; }).concat((hints || []).map(function (h2) { return [h2[0] + b.dx, h2[1] + b.dy, 4]; }));
    spots.forEach(function (t) {
      var best = null;
      for (var yy = Math.max(0, t[1] - t[2]); yy <= Math.min(H - b.h - 1, t[1] + t[2]); yy++) for (var xx = Math.max(0, t[0] - t[2]); xx <= Math.min(W - b.w - 1, t[0] + t[2]); xx++) {
        var v = Math.abs(like(F.p, b.full, yy * W + xx)); if (!best || v > best[0]) best = [v, xx, yy];
      }
      if (best && best[0] >= FOUND) got.push(best);
    });
    got.sort(function (p, q) { return q[0] - p[0]; });
    var out = [];
    got.forEach(function (g) { if (out.length < 8 && !out.some(function (o) { return Math.abs(o[1] + 0 - (g[1] - b.dx)) < 6 && Math.abs(o[2] - (g[2] - b.dy)) < 6; })) out.push([g[0], g[1] - b.dx, g[2] - b.dy]); });
    return out;
  }
  /* A box drawn a little too tight cuts a letter off: it grows to the end of the word or the line it touches. When no gap comes soon
     (a photo, a filled area) it stays as it was drawn. */
  function whole(F, x, y, w, h) {
    var W = F.W, H = F.H, p = F.p, gap = Math.max(3, Math.round(h * 0.2)), x1 = x + w, y1 = y + h;
    function ink(px, py, dx, dy, n) { var a = 255, b = 0; for (var i = 0; i < n; i++) { var v = p[(py + dy * i) * W + px + dx * i]; if (v < a) a = v; if (v > b) b = v; } return b - a > 24; }
    function grow(from, step, cap, end, test) { for (var at = from, empty = 0, n = 0; n <= cap && at !== end; n++, at += step) { empty = test(at) ? 0 : empty + 1; if (empty >= gap) return at - step * gap + step; } return at === end ? end : from; }
    var top = grow(y - 1, -1, Math.round(h * 0.5), 0, function (r) { return ink(x, r, 1, 0, w); }) + 1, low = grow(y1, 1, Math.round(h * 0.5), H, function (r) { return ink(x, r, 1, 0, w); });
    var left = grow(x - 1, -1, h * 12, 0, function (c) { return ink(c, y, 0, 1, h); }) + 1, right = grow(x1, 1, h * 12, W, function (c) { return ink(c, y, 0, 1, h); });
    return [Math.min(x, left), Math.min(y, top), Math.max(x1, right) - Math.min(x, left), Math.max(y1, low) - Math.min(y, top)];
  }
  function union(a, b) { var x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]); return [x, y, Math.max(a[0] + a[2], b[0] + b[2]) - x, Math.max(a[1] + a[3], b[1] + b[3]) - y]; }

  /* items: [{id, x, y, w, h, t}] (0..1, seen at take time t). opts: {from, to, onProgress(0..1), signal} */
  VB.follow = async function (src, items, opts) {
    opts = opts || {};
    if (src.kind !== 'video') return items.map(function (it) { return { id: it.id, path: null, lost: [], weak: true, seen: 0 }; });
    var own = await VB.openFrames(src.take), el = null;
    if (!own) { own = await VB.openTake(src.take, { fresh: true }); el = own.main.el; }
    var from = Math.max(0, opts.from || 0), end = opts.to || src.duration || src.take.duration, dur = src.duration || src.take.duration;
    var W = Math.min(1280, own.main.w) & ~1, H = Math.round(own.main.h * W / own.main.w) & ~1, bw = Math.ceil(W / BLOCK), bh = Math.ceil(H / BLOCK);
    var c = document.createElement('canvas'); c.width = W; c.height = H;
    var g = c.getContext('2d', { willReadFrequently: true, alpha: false }), step = 1 / (end - from > 600 ? 10 : 15), t0 = performance.now();
    async function look(t) {
      if (own.want) await own.want(t, true); else await VB.seek(el, t);
      g.drawImage(own.main.img, 0, 0, W, H);
      var p = grayOf(g, W, H); return { p: p, s: null, W: W, H: H, bw: bw, t: t };
    }
    function need(F) { if (!F.s) F.s = halfOf(F.p, W, H); return F; }
    function changed(A, B) {   // blocks that differ
      var list = [], a = A.p, b = B.p;
      for (var by = 0; by < bh; by++) for (var bx = 0; bx < bw; bx++) {
        var hit = false;
        for (var y = by * BLOCK; y < Math.min(H, by * BLOCK + BLOCK) && !hit; y++) for (var x = bx * BLOCK, i = y * W + x, x1 = Math.min(W, x + BLOCK); x < x1; x++, i++) { var d = a[i] - b[i]; if (d > 14 || d < -14) { hit = true; break; } }
        if (hit) list.push(by * bw + bx);
      }
      return { list: list, all: list.length > bw * bh * 0.45 };
    }
    try {
      /* 1. what to look for */
      var T = [];
      for (var it0 of items) {
        var F0 = need(await look(clamp(it0.t, 0, Math.max(0, dur - 0.05)))), it = { id: it0.id, src: it0 };
        it.px = clamp(Math.round(it0.x * W), 0, W - 8); it.py = clamp(Math.round(it0.y * H), 0, H - 6);
        it.pw = clamp(Math.round(it0.w * W), 6, W - it.px - 2); it.ph = clamp(Math.round(it0.h * H), 5, H - it.py - 2);
        var all = whole(F0, it.px, it.py, it.pw, it.ph); it.px = all[0]; it.py = all[1]; it.pw = Math.min(all[2], W - it.px - 2); it.ph = Math.min(all[3], H - it.py - 2);
        it.box = [it.px / W, it.py / H, it.pw / W, it.ph / H];
        it.b = bits(it, F0); it.weak = it.b[0].full.flat < 5;                  // an even area: nothing to recognise it by
        it.pad = [Math.max(3, it.ph * 0.12), Math.max(3, it.ph * 0.16)];
        it.out = []; it.lost = []; it.state = 'before'; it.at = []; it.moved = -9; it.v = [0, 0]; it.seen = 0; it.ctx = null;
        T.push(it);
      }
      /* 2. every picture in order */
      var prev = null, N = Math.max(1, Math.ceil((end - from) / step));
      for (var k = 0; k <= N; k++) {
        if (opts.signal && opts.signal.aborted) throw Object.assign(new Error('Stopped.'), { cancelled: true });
        var t = Math.min(from + k * step, end), F = await look(t), dirty = prev ? changed(prev, F) : { all: true, list: [] };
        for (var q of T) if (!q.weak) one(q, F, prev, dirty, k === N);
        prev = F;
        if (performance.now() - t0 > 40) { if (opts.onProgress) opts.onProgress(k / N); await new Promise(function (ok) { setTimeout(ok); }); t0 = performance.now(); }
      }
      return T.map(function (it) { return finish(it); });
    } finally { own.release(); }

    function rect(it, p) { return [p[0] - it.pad[0], p[1] - it.pad[1], it.pw + 2 * it.pad[0], it.ph + 2 * it.pad[1]]; }
    function put(it, a, b, r, lost) {
      var x = clamp(r[0], 0, W), y = clamp(r[1], 0, H), x1 = clamp(r[0] + r[2], 0, W), y1 = clamp(r[1] + r[3], 0, H);
      if (x1 - x < 1 || y1 - y < 1) return;
      it.out.push([a, b, x, y, x1 - x, y1 - y, lost ? 1 : 0]);
    }
    function one(it, F, P, dirty, last) {
      var t = F.t, tp = P ? P.t : t, still = P && !dirty.list.length, now;
      if (still) { hold(it, tp, t); return; }
      need(F);
      var hints = it.at.concat(it.at.length ? [[it.at[0][0] + it.v[0], it.at[0][1] + it.v[1]]] : []);
      /* places in parts of the picture that didn't change are still true */
      var part = !dirty.all && P, keep = part ? it.at.filter(function (p) { return !touches(p, it, dirty); }) : [];
      var hit = search(F, it.b[0], hints, part ? dirty : null).map(function (h) { return [h[1], h[2], h[0]]; });
      now = keep.concat(hit.filter(function (h) { return !keep.some(function (p) { return Math.abs(p[0] - h[0]) < 6 && Math.abs(p[1] - h[1]) < 6; }); }));
      if (!now.some(function (p) { return (p[2] || 1) >= SURE; })) {   // half of it may be behind something
        for (var j = 1; j < it.b.length; j++) search(F, it.b[j], hints, part ? dirty : null).forEach(function (h) {
          if (h[0] >= PART && !now.some(function (p) { return Math.abs(p[0] - h[1]) < 6 && Math.abs(p[1] - h[2]) < 6; })) now.push([h[1], h[2], h[0]]);
        });
      }
      var was = it.at, before = it.state;
      if (now.length) {
        /* the one that continues the old place goes first */
        if (was.length) { var g0 = [was[0][0] + it.v[0], was[0][1] + it.v[1]]; now.sort(function (a, b) { return Math.min(far(a, was[0]), far(a, g0)) - Math.min(far(b, was[0]), far(b, g0)); }); }
        var d = was.length ? [now[0][0] - was[0][0], now[0][1] - was[0][1]] : [0, 0];
        if (before === 'on') {
          var used = {};
          was.forEach(function (p) {
            var n = -1, best = 1e9; now.forEach(function (o, i) { var f = far(o, [p[0] + d[0], p[1] + d[1]]); if (f < best) { best = f; n = i; } });
            if (best < 12 || was.length === 1) { used[n] = 1; put(it, tp, t, union(rect(it, p), rect(it, now[n]))); } else put(it, tp, t, rect(it, p));
          });
          now.forEach(function (o, i) { if (!used[i]) early(it, tp, t, o); });
        } else {
          if (before === 'gone') it.gate.forEach(function (r) { put(it, tp, t, union(r, rect(it, now[0]))); });
          if (before === 'lost') { put(it, tp, t, it.area, 1); it.lost[it.lost.length - 1][1] = t; }
          now.forEach(function (o) { early(it, tp, t, o); });
        }
        if (d[0] || d[1]) { it.v = d; it.moved = t; } else if (t - it.moved > 0.4) it.v = [0, 0];
        it.at = now; it.state = 'on'; it.seen++; it.gate = null; it.ref = null; around(it, F);
        return;
      }
      if (before === 'before') return;
      if (before === 'on') {
        var p0 = was[0], shift = (it.v[0] || it.v[1]) && t - it.moved < 0.4 ? it.v : scrolled(it, F);
        if (shift) {   // it slid out of sight: under an edge or a bar. Keep the place covered where it went, it comes back there.
          var to = rect(it, [p0[0] + shift[0], p0[1] + shift[1]]), way = union(rect(it, p0), to), h2 = it.ph * 0.6;
          var gate = Math.abs(shift[0]) + Math.abs(shift[1]) > 3 * it.ph ? way : union(to, [to[0], to[1] - (shift[1] < 0 ? h2 : 0), to[2], to[3] + h2]);
          it.gate = [gate]; it.state = 'gone'; it.at = [];
          put(it, tp, t, union(way, gate)); was.slice(1).forEach(function (p) { put(it, tp, t, rect(it, p)); });
          return;
        }
        it.state = 'lost'; it.ref = P; it.area = rect(it, p0); was.slice(1).forEach(function (p) { it.area = union(it.area, rect(it, p)); });
        it.lost.push([tp, t]); it.at = [];
      }
      if (it.state === 'gone') {
        if (dirty.all && !scrolled(it, F)) { it.gate.forEach(function (r) { put(it, tp, t, r); }); it.gate = []; return; }   // another page
        around(it, F, true); hold(it, tp, t); return;
      }
      /* lost: it can only be where something changed since it was last seen */
      changed(it.ref, F).list.forEach(function (n) { it.area = union(it.area, [n % bw * BLOCK - 2, Math.floor(n / bw) * BLOCK - 2, BLOCK + 4, BLOCK + 4]); });
      hold(it, tp, t);
    }
    function far(a, b) { return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]); }
    function touches(p, it, dirty) {
      return dirty.list.some(function (n) { var x = n % bw * BLOCK, y = Math.floor(n / bw) * BLOCK; return x < p[0] + it.pw && x + BLOCK > p[0] && y < p[1] + it.ph && y + BLOCK > p[1]; });
    }
    function hold(it, a, b) {
      if (it.state === 'on') it.at.forEach(function (p) { put(it, a, b, rect(it, p)); });
      if (it.state === 'gone') it.gate.forEach(function (r) { put(it, a, b, r); });
      if (it.state === 'lost') { put(it, a, b, it.area, 1); it.lost[it.lost.length - 1][1] = b; }
    }
    /* Newly seen: it may have been half in the picture already, or fading in. Cover its surroundings for the second before. */
    function early(it, tp, t, p) {
      var r = rect(it, p), h = it.ph * 1.3;
      put(it, tp, t, r); if (tp > from) put(it, Math.max(from, tp - 1), tp, [r[0] - h, r[1] - h, r[2] + 2 * h, r[3] + 2 * h]);
    }
    /* Strips above and below the item: when they moved, the page scrolled */
    function around(it, F, virtual) {
      if (virtual) return;
      var p = it.at[0], w = clamp(Math.max(it.pw, 220), 20, W - 4), x = clamp(p[0] - 20, 0, W - w - 2), h = clamp(it.ph * 2.2, 24, 70) | 0, list = [];
      [p[1] - h - 4, p[1] + it.ph + 4].forEach(function (y) { y = Math.round(y); if (y >= 0 && y + h < H) { var q = patch(F.s, W >> 1, x >> 1, y >> 1, w >> 1, h >> 1, 160); if (q.flat > 6) list.push({ q: q, x: x >> 1, y: y >> 1 }); } });
      it.ctx = list;
    }
    function scrolled(it, F) {
      var best = null, hw = W >> 1, hh = H >> 1;
      (it.ctx || []).forEach(function (c2) {
        for (var y = 0; y + c2.q.h < hh; y++) { if (Math.abs(y - c2.y) < 2) continue; var v = like(F.s, c2.q, y * hw + c2.x); if (v > 0.8 && (!best || v > best[0])) best = [v, (y - c2.y) * 2]; }
      });
      return best ? [0, best[1]] : null;
    }
    function finish(it) {
      if (it.weak || !it.seen) return { id: it.id, box: it.box, path: null, lost: [], weak: true, seen: 0 };
      return { id: it.id, box: it.box, path: VB.tidyPath(it.out.map(function (r) { return [r[0], r[1], r[2] / W, r[3] / H, r[4] / W, r[5] / H, r[6]]; }), dur - end < 0.2 ? dur + 2 : 0),
        lost: it.lost.filter(function (l) { return l[1] - l[0] > 0.02; }).map(function (l) { return [+Math.max(0, l[0] - 0.01).toFixed(2), +(l[1] + 0.01).toFixed(2), 0]; }), weak: false, seen: it.seen };
    }
  };
  /* Thousands of small steps -> a few hundred rectangles. Joining only ever makes them bigger. */
  VB.tidyPath = function (list, last) {
    var i, out;
    function join(tol, room) {
      var open = [], done = [];
      list.forEach(function (r) {
        for (var k = open.length - 1; k >= 0; k--) {
          var o = open[k];
          if (r[0] - o[1] > 0.012) { done.push(o); open.splice(k, 1); continue; }
          if (o[6] !== r[6]) continue;
          var u = union(o.slice(2, 6), r.slice(2, 6)), big = Math.max(o[4] * o[5], r[4] * r[5]);
          if (u[2] * u[3] <= big * tol + 1e-7 && (u[2] * u[3] <= big * 1.02 || r[1] - o[0] < room)) { o[1] = Math.max(o[1], r[1]); o[0] = Math.min(o[0], r[0]); o[2] = u[0]; o[3] = u[1]; o[4] = u[2]; o[5] = u[3]; return; }
        }
        open.push(r.slice());
      });
      return done.concat(open);
    }
    list = list.slice().sort(function (a, b) { return a[0] - b[0]; });
    for (i = 0, out = list; i < 9; i++) { out = join(1.02 + i * 0.5, 0.3 + i * 0.6); if (out.length <= 420) break; list = i > 3 ? out : list; }
    out.sort(function (a, b) { return a[0] - b[0]; });
    var end = out.reduce(function (m, r) { return Math.max(m, r[1]); }, 0);
    return out.map(function (r) {
      var x = Math.floor(clamp(r[2], 0, 1) * 1e4) / 1e4, y = Math.floor(clamp(r[3], 0, 1) * 1e4) / 1e4, x1 = Math.ceil(clamp(r[2] + r[4], 0, 1) * 1e4) / 1e4, y1 = Math.ceil(clamp(r[3] + r[5], 0, 1) * 1e4) / 1e4;
      return [Math.floor(r[0] * 100) / 100, last && r[1] >= end - 0.02 ? +last.toFixed(2) : Math.ceil(r[1] * 100) / 100, x, y, +(x1 - x).toFixed(4), +(y1 - y).toFixed(4), r[6] ? 1 : 0];
    });
  };
  /* The answer to "is it on screen here?" for one lost span: 'clear' (not there: show the picture) or 'keep' */
  VB.answerLost = function (hide, i, how) {
    var l = hide.lost[i]; if (!l) return;
    l[2] = 1;
    if (how !== 'clear') return;
    var out = [];
    hide.path.forEach(function (r) {
      if (!r[6] || r[1] <= l[0] || r[0] >= l[1]) { out.push(r); return; }
      if (r[0] < l[0] - 0.02) { var a = r.slice(); a[1] = l[0]; out.push(a); }
      if (r[1] > l[1] + 0.02) { var b = r.slice(); b[0] = l[1]; out.push(b); }
    });
    hide.path = out;
  };
  /* A new selection inside a lost span: what was followed there replaces the big cover, the rest stays */
  VB.mendLost = function (hide, i, fresh) {
    VB.answerLost(hide, i, 'clear');
    hide.path = hide.path.concat(fresh.path || []).sort(function (a, b) { return a[0] - b[0]; });
    hide.lost = hide.lost.concat(fresh.lost || []).sort(function (a, b) { return a[0] - b[0]; });
  };
  VB.toCheck = function (edit) {
    var out = []; ((edit && edit.hides) || []).forEach(function (h, i) { (h.lost || []).forEach(function (l, j) { if (!l[2]) out.push({ h: i, l: j, hide: h, a: l[0], b: l[1] }); }); });
    return out;
  };

  /* ------------------------------------------------------------------ reading the letters (Tesseract.js, this app's own files) */
  var loading = null, here = document.currentScript && document.currentScript.src || '';
  function asset(name) { return (here ? here.replace(/vb-hide\.js.*$/, '') : new URL('_/theme/', location.href.split('#')[0]).href) + name; }
  function reader() {
    if (!loading) loading = new Promise(function (ok, no) {
      var s = document.createElement('script'); s.src = asset('ocr-main.min.js') + '?v=1'; s.onload = ok; s.onerror = function () { s.remove(); no(new Error('The reader could not be loaded. Check your connection and try again.')); }; document.head.appendChild(s);
    }).then(function () { return fetch(asset('ocr-eng.gz') + '?v=1'); }).then(function (r) { if (!r.ok) throw new Error('The reader could not be loaded. Try again.'); return r.arrayBuffer(); }).then(function (b) {
      return window.Tesseract.createWorker([{ code: 'eng', data: new Uint8Array(b) }], 1, { workerPath: asset('ocr-worker.min.js') + '?v=1', corePath: asset('ocr-core.wasm.js'), cacheMethod: 'none' });
    })['catch'](function (e) { loading = null; throw e; });
    return loading;
  }
  VB.stopReader = function () { if (loading) { loading.then(function (w) { w.terminate(); }, function () {}); loading = null; } };

  var KINDS = VB.PRIVATE = { email: 'Email address', key: 'Key or password', phone: 'Phone number', card: 'Card or account number', name: 'Name' };
  function luhn(d) { var s = 0, two = false; for (var i = d.length - 1; i >= 0; i--) { var n = +d[i]; if (two) { n *= 2; if (n > 9) n -= 9; } s += n; two = !two; } return s % 10 === 0; }
  function plain(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  /* What in a line of text is private -> [{kind, a, b}] (character places) */
  VB.privateIn = function (line, names) {
    var out = [], m, re;
    function add(kind, a, b) { if (!out.some(function (o) { return a < o.b && b > o.a; })) out.push({ kind: kind, a: a, b: b }); }
    re = /[^\s@<>()"',;:]{1,64}\s?@\s?[^\s@<>()"',;:]{1,63}(?:\s?[.,]\s?[A-Za-z]{2,12}\b)+/g; while ((m = re.exec(line))) add('email', m.index, m.index + m[0].length);
    re = /[^\s<>()"',;:@]{2,64}@[A-Za-z0-9-]{2,}/g; while ((m = re.exec(line))) add('email', m.index, m.index + m[0].length);
    re = /\b(?:sk|pk|rk|whsec|ghp|gho|ghs|github_pat|glpat|xox[abprs]|AKIA|ASIA|AIza|ya29|SG|key|token|secret)[-_.]?[A-Za-z0-9_\-./+=]{12,}/gi; while ((m = re.exec(line))) add('key', m.index, m.index + m[0].length);
    /* the reader often sees a space where a key has an underscore, or misses it */
    re = /(?:^|[^A-Za-z0-9])((?:sk|pk|rk|whsec|ghp|gho|ghs|github|glpat|xox[abprs])[ _.\-]{0,3}(?:pat|live|test|prod|proj|ant|api\d*)?[ _.\-]{0,3}[A-Za-z0-9]*\d[A-Za-z0-9_\-]*(?:[ _]{1,2}[A-Za-z0-9_\-]*\d[A-Za-z0-9_\-]*)*)/g;
    while ((m = re.exec(line))) if (m[1].replace(/[^A-Za-z0-9]/g, '').length >= 14) add('key', m.index + m[0].length - m[1].length, m.index + m[0].length);
    re = /\beyJ[A-Za-z0-9_\-.]{16,}/g; while ((m = re.exec(line))) add('key', m.index, m.index + m[0].length);
    re = /[A-Za-z0-9_\-+/=]{20,}/g; while ((m = re.exec(line))) { var w = m[0]; if (/\d/.test(w) && /[A-Za-z]/.test(w) && (w.match(/\d/g).length >= 3) && !/^https?/.test(w)) add('key', m.index, m.index + w.length); }
    re = /\b(?:password|passwort|mot de passe|secret|api key|token)\s*[:=]\s*(\S{4,})/gi; while ((m = re.exec(line))) add('key', m.index + m[0].length - m[1].length, m.index + m[0].length);
    re = /\b(?:\d[ -]?){13,19}\b/g; while ((m = re.exec(line))) { var d = m[0].replace(/\D/g, ''); if (luhn(d)) add('card', m.index, m.index + m[0].trimEnd().length); }
    re = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/g; while ((m = re.exec(line))) add('card', m.index, m.index + m[0].length);
    re = /(?:\+\d{1,3}[ .\-]?)?(?:\(\d{2,4}\)[ .\-]?)?\d{2,4}(?:[ .\-]\d{2,4}){1,4}/g;
    while ((m = re.exec(line))) {
      var n = m[0].replace(/\D/g, ''), date = /^\d{4}[-. ]\d{2}[-. ]\d{2}$|^\d{2}[-. ]\d{2}[-. ]\d{4}$/.test(m[0]);
      if (!date && (/^\+|\(/.test(m[0]) ? n.length >= 8 : n.length === 10 || n.length === 11) && n.length <= 15) add('phone', m.index, m.index + m[0].length);
    }
    var low = plain(line);
    (names || []).forEach(function (nm) { nm = plain(nm).trim(); if (nm.length < 2) return; var at = -1; while ((at = low.indexOf(nm, at + 1)) >= 0) { if (/[a-z0-9]/.test(low[at - 1] || '') || /[a-z0-9]/.test(low[at + nm.length] || '')) continue; add('name', at, at + nm.length); } });
    return out;
  };
  /* opts: {from, to, names: [..], most (pictures to read), onProgress(0..1, text), signal} */
  VB.readScreen = async function (src, opts) {
    opts = opts || {};
    var own = src.kind === 'video' ? await VB.openFrames(src.take) : null, el = null, from = opts.from || 0, to = Math.min(opts.to || src.duration, src.duration), most = opts.most || 24;
    if (!own && src.kind === 'video') { own = await VB.openTake(src.take, { fresh: true }); el = own.main.el; }
    var s = own || src, prog = opts.onProgress || function () {}, c = document.createElement('canvas'), w = 320, h = 180; c.width = w; c.height = h;
    var g = c.getContext('2d', { willReadFrequently: true }), last = null, before = null, picks = [], gap = Math.max(0.5, (to - from) / 1200);
    function stop() { if (opts.signal && opts.signal.aborted) throw Object.assign(new Error('Stopped.'), { cancelled: true }); }
    async function show(t) { if (s.want) await s.want(t, true); else if (el) await VB.seek(el, t); else s.frame(t); }
    function diff(a, b) { var n = 0; for (var i = 0; i < a.length; i += 2) if (Math.abs(a[i] - b[i]) > 18) n++; return n / (a.length / 2); }
    try {
      /* the pictures worth reading: each differs from the one read before it */
      for (var t = from; t < to; t += gap) {
        stop(); await show(t); g.drawImage(s.main.img, 0, 0, w, h);
        var p = grayOf(g, w, h), d = last ? diff(p, last) : 1, moving = before ? diff(p, before) : 1;
        if (d > 0.006 && (moving < 0.02 || !picks.length || t - picks[picks.length - 1].t > 2)) { picks.push({ t: +t.toFixed(2), d: d }); last = p; }
        before = p; prog(0.15 * (t - from) / Math.max(0.1, to - from), 'Looking for moments that differ');
      }
      if (picks.length > most) picks = picks.sort(function (a, b) { return b.d - a.d; }).slice(0, most).sort(function (a, b) { return a.t - b.t; });
      prog(0.16, 'Getting the reader ready (8 MB, only the first time)');
      var worker = await reader(), found = [], big = document.createElement('canvas'), k = clamp(2400 / s.main.w, 1, 2);
      big.width = Math.round(s.main.w * k); big.height = Math.round(s.main.h * k);
      var bg = big.getContext('2d', { alpha: false }); bg.imageSmoothingQuality = 'high';
      for (var i = 0; i < picks.length; i++) {
        stop(); prog(0.2 + 0.8 * i / picks.length, 'Reading picture ' + (i + 1) + ' of ' + picks.length);
        await show(picks[i].t); bg.drawImage(s.main.img, 0, 0, big.width, big.height);
        var r = await worker.recognize(big, {}, { blocks: true, text: true });
        (r.data.blocks || []).forEach(function (b) { b.paragraphs.forEach(function (pa) { pa.lines.forEach(function (ln) {
          var text = '', at = []; ln.words.forEach(function (x) { if (text) text += ' '; at.push([text.length, text.length + x.text.length, x.bbox]); text += x.text; });
          VB.privateIn(text, opts.names).forEach(function (hit) {
            var box = null; at.forEach(function (x) { if (x[0] < hit.b && x[1] > hit.a) box = box ? { x0: Math.min(box.x0, x[2].x0), y0: Math.min(box.y0, x[2].y0), x1: Math.max(box.x1, x[2].x1), y1: Math.max(box.y1, x[2].y1) } : Object.assign({}, x[2]); });
            if (!box) return;
            var word = text.slice(hit.a, hit.b), key = hit.kind + plain(word).replace(/[^a-z0-9]/g, ''), pad = 2 * k, same = found.filter(function (f) { return f.key === key; })[0];
            if (same) { same.n++; return; }
            found.push({ key: key, kind: hit.kind, text: word, t: picks[i].t, n: 1, x: clamp((box.x0 - pad) / big.width, 0, 1), y: clamp((box.y0 - pad) / big.height, 0, 1), w: (box.x1 - box.x0 + 2 * pad) / big.width, h: (box.y1 - box.y0 + 2 * pad) / big.height });
          });
        }); }); });
      }
      prog(1, 'Done');
      return { found: found, looked: picks.length };
    } finally { if (own) own.release(); }
  };
  VB.privateName = function (k) { return KINDS[k] || 'Private'; };
})();
