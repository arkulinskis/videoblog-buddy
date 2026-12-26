/* vb-nd.js (New Dawn, 2026-12-25): "Layers in 3D". The picture at the playhead taken apart into the planes the engine draws:
   background, screen, camera, frames, text, captions. Each plane stands on its own rail, and the rail shows when that layer is
   on during the whole video, so a maker sees at a glance what covers what and where a layer is missing. Click a plane to open
   its settings, click a rail to go to that moment. The planes are drawn by VB.render itself (opt.only), not by a copy of it.
     VB.layers(box, {plan(), time(), seek(o), pick(key)}) -> {time(o), refresh(), close()}
     VB.layersDemo(box) -> stop()     the landing page: the sample video, with its own play button and slider */
(function () {
  'use strict';
  var VB = window.VB, esc = window.UI.esc, clamp = VB.clamp;
  var KINDS = [['bg', 'Background', '#8e8e93'], ['screen', 'Screen', '#0a84ff'], ['cam', 'Camera', '#ff6b5e'], ['frames', 'Frames', '#c04df0'], ['text', 'Text', '#ffb300'], ['captions', 'Captions', '#22b07d']];

  /* When is each layer on? -> {key: [[from, to, level]]} in seconds of the finished video; level 1 = a zoom, 2 = a 3D shot */
  VB.layerTimes = function (plan) {
    var out = {}, e = plan.edit; KINDS.forEach(function (k) { out[k[0]] = []; });
    plan.scenes.forEach(function (s, si) {
      var a = s.start, b = s.start + s.dur;
      out.bg.push([a, b, s.type === 'card' ? 1 : 0]);
      if (s.type !== 'take') return;
      function span(x, y, key, level) {   // seconds of the take -> the parts of it that are left after the cuts
        s.segs.forEach(function (g) { var p = Math.max(x, g.a), q = Math.min(y, g.b); if (q > p) out[key].push([a + g.o + (p - g.a) / s.speed, a + g.o + (q - g.a) / s.speed, level || 0]); });
      }
      var Lo = VB.layoutOf(plan, s), only = s.take.mode === 'cam' || Lo.lay === 'camfull';
      if (!only) { out.screen.push([a, b, 0]); s.zooms.forEach(function (z) { span(z.s, z.e, 'screen', 1); }); (s.sc.shots || []).forEach(function (z) { span(z.s, z.e, 'screen', 2); }); }
      if (only || Lo.has) out.cam.push([a, b, 0]);
      (s.sc.texts || []).forEach(function (t) { span(t.s, t.e, 'text'); });
      if (e.captions && e.captions.on) (s.cues || []).forEach(function (c) { span(c.s, c.hold, 'captions'); });
    });
    (e.frames || []).forEach(function (f) { out.frames.push(f.all ? [0, plan.outDur, 0] : [Math.min(f.s, plan.outDur), Math.min(f.e, plan.outDur), 0]); });
    return out;
  };
  function total(list, all) { return list.reduce(function (n, x) { return n + (x[2] && !all ? 0 : x[1] - x[0]); }, 0); }

  VB.layers = function (box, opt) {
    var together = false, times = null, dirty = true, h = null, api = null, now = {}, dead = false;
    box.innerHTML = '<div class="ly-stage"><canvas class="nd-still" width="960" height="540" aria-hidden="true"></canvas></div><div class="ly-keys"></div>';
    var stage = box.querySelector('.ly-stage'), keys = box.querySelector('.ly-keys'), still = box.querySelector('.nd-still');
    function on(k, o) { return times[k].some(function (x) { return !x[2] && o >= x[0] && o <= x[1]; }) || (k === 'bg'); }
    function legend() {
      keys.innerHTML = '<button class="ly-put" aria-pressed="' + together + '">' + (together ? 'Take it apart' : 'Put it together') + '</button>' + KINDS.map(function (k) {
        var s = total(times[k[0]], k[0] === 'bg'), d = opt.plan().outDur;
        return '<button data-ly="' + k[0] + '" class="' + (s ? '' : 'none') + '"><i style="background:' + k[2] + '"></i><b>' + k[1] + '</b><small>' + (s < 0.05 ? 'not used' : s > d - 0.3 ? 'all the time' : VB.fmtTime(s) + ' of ' + VB.fmtTime(d)) + '</small></button>';
      }).join('');
    }
    function paintStill() { var p = opt.plan(), d = VB.previewDims(p.edit.aspect); still.width = d[0]; still.height = d[1]; VB.render(still.getContext('2d'), d[0], d[1], p, opt.time(), { noTransitions: true }); }
    function refresh() { if (dead) return; times = VB.layerTimes(opt.plan()); legend(); if (api) { api.rails(); api.stale(); } else paintStill(); }
    function click(e) {
      var b = e.target.closest('[data-ly]'); if (b) { opt.pick(b.getAttribute('data-ly')); return; }
      if (e.target.closest('.ly-put')) { together = !together; legend(); keys.querySelector('.ly-put').focus(); if (api) api.stale(); }
    }
    keys.addEventListener('click', click);
    refresh();

    h = window.ND && window.ND.stage(stage, { fov: 30, camera: [0, 0, 20], look: [0, 0, 0], build: function (ctx) {
      var T = ctx.THREE, root = new T.Group(), a = VB.ASPECTS[opt.plan().edit.aspect], k = 6.4 / Math.max(a[0], a[1] * 1.25), w = a[0] * k, ht = a[1] * k, GAP = 1.75, floor = -ht / 2 - 0.55;
      var railW = Math.max(w, 5.2), planes = {}, spread = 0, turn = 0, yaw = -0.62, drag = null, bars = null, last = 0, ink, line, used = [];
      ctx.scene.add(root);
      /* layers this video never uses take no room; the buttons under the scene still name them */
      function z(k) { return (used.indexOf(k) - (used.length - 1) / 2) * GAP; }
      KINDS.forEach(function (q, i) {
        var c = document.createElement('canvas'), f = 640 / Math.max(a[0], a[1]); c.width = Math.round(a[0] * f); c.height = Math.round(a[1] * f);
        var tx = new T.CanvasTexture(c); tx.colorSpace = T.SRGBColorSpace; tx.generateMipmaps = false; tx.minFilter = T.LinearFilter;
        var m = new T.Mesh(new T.PlaneGeometry(w, ht), new T.MeshBasicMaterial({ map: tx, transparent: true, side: T.DoubleSide, toneMapped: false, depthWrite: i === 0 }));
        m.renderOrder = i; m.userData.key = q[0]; root.add(m); ctx.pickables.push(m);
        var edge = new T.LineSegments(new T.EdgesGeometry(m.geometry), new T.LineBasicMaterial({ color: q[2], transparent: true, opacity: 0.9 })); edge.renderOrder = i; m.add(edge);
        var rail = new T.Mesh(new T.BoxGeometry(railW, 0.04, 0.62), new T.MeshBasicMaterial({ transparent: true, opacity: 0.5, toneMapped: false })); rail.userData.rail = true; root.add(rail); ctx.pickables.push(rail);
        var lc = document.createElement('canvas'); lc.width = 320; lc.height = 72; var lt = new T.CanvasTexture(lc); lt.colorSpace = T.SRGBColorSpace;
        var tag = new T.Sprite(new T.SpriteMaterial({ map: lt, transparent: true, toneMapped: false, depthTest: false })); tag.scale.set(2.4, 0.54, 1); tag.center.set(1, 0.5); tag.renderOrder = 20; root.add(tag);
        planes[q[0]] = { m: m, g: c.getContext('2d'), c: c, tx: tx, edge: edge, rail: rail, tag: tag, lg: lc.getContext('2d'), lt: lt, i: i };
      });
      var head = new T.Mesh(new T.BoxGeometry(0.06, 0.24, 1), new T.MeshBasicMaterial({ color: '#e62117', toneMapped: false })); root.add(head);
      function colours() {
        ink = ctx.color('--c-ink', '#1d1d1f'); line = ctx.color('--c-line-2', '#c7c7cc');
        KINDS.forEach(function (q) {
          var p = planes[q[0]], g = p.lg; p.rail.material.color.copy(line);
          g.clearRect(0, 0, 320, 72); g.font = '600 34px -apple-system, "SF Pro Text", Roboto, Arial, sans-serif'; g.textAlign = 'right'; g.textBaseline = 'middle'; g.fillStyle = '#' + ink.getHexString(); g.fillText(q[1], 312, 38); p.lt.needsUpdate = true;
        });
      }
      function rails() {
        if (bars) { root.remove(bars); bars.geometry.dispose(); bars.material.dispose(); }
        used = KINDS.map(function (q) { return q[0]; }).filter(function (k) { return times[k].length; });
        KINDS.forEach(function (q) { var p = planes[q[0]], v = used.indexOf(q[0]) >= 0; p.m.visible = p.rail.visible = p.tag.visible = v; });
        head.scale.z = GAP * used.length;
        var list = [], d = Math.max(0.1, opt.plan().outDur), M = new T.Matrix4(), C = new T.Color();
        KINDS.forEach(function (q) { times[q[0]].forEach(function (x) { if (list.length < 1500) list.push([q, x]); }); });
        bars = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial({ toneMapped: false }), Math.max(1, list.length)); bars.count = list.length;
        list.forEach(function (it, n) {
          var x = it[1], bw = Math.max(0.02, (x[1] - x[0]) / d * railW - 0.025), up = x[2] ? 0.2 : 0.09;
          M.makeScale(bw, up, x[2] ? 0.26 : 0.46); M.setPosition(((x[0] + x[1]) / 2 / d - 0.5) * railW, floor + 0.02 + up / 2 + (x[2] ? 0.09 : 0), z(it[0][0]));
          bars.setMatrixAt(n, M); C.set(x[2] === 2 ? '#22b07d' : it[0][2]); if (x[2] === 1) C.lerp(new T.Color('#ffffff'), 0.5); bars.setColorAt(n, C);
        });
        root.add(bars);
      }
      function paint() {
        var p = opt.plan(), o = opt.time();
        KINDS.forEach(function (q) {
          var L = planes[q[0]]; now[q[0]] = on(q[0], o);
          L.g.clearRect(0, 0, L.c.width, L.c.height);
          if (now[q[0]] || (q[0] === 'text' && planes.text.m.visible)) VB.render(L.g, L.c.width, L.c.height, p, o, { only: q[0], noTransitions: true });
          L.tx.needsUpdate = true; L.edge.material.opacity = now[q[0]] ? 0.95 : 0.22;
        });
        head.position.x = (clamp(o / Math.max(0.1, p.outDur), 0, 1) - 0.5) * railW;
      }
      /* the distance at which everything fits, from the real corners */
      function fit() {
        var pts = [], v = new T.Vector3(), lo = 6, hi = 60, zz = GAP * (used.length - 0.4) / 2, box;
        [-railW / 2 - 2.1, railW / 2].forEach(function (x) { [floor - 0.1, ht / 2].forEach(function (y) { [-zz, zz].forEach(function (q) { pts.push([y > 0 ? clamp(x, -w / 2, w / 2) : x, y, q]); }); }); });
        root.rotation.set(0.24, yaw, 0); root.updateMatrixWorld();
        for (var n = 0; n < 14; n++) {
          var d = (lo + hi) / 2; ctx.camera.position.set(0, 0, d); ctx.camera.updateMatrixWorld();
          box = [9, -9, 9, -9];
          pts.forEach(function (p) { v.set(p[0], p[1], p[2]).applyMatrix4(root.matrixWorld).project(ctx.camera); box = [Math.min(box[0], v.x), Math.max(box[1], v.x), Math.min(box[2], v.y), Math.max(box[3], v.y)]; });
          if (box[1] - box[0] < 1.94 && box[3] - box[2] < 1.92) hi = d; else lo = d;
        }
        /* slide the picture so the whole thing sits in the middle */
        var cam = ctx.camera; cam.position.z = hi; var FW = cam.aspect * 1000;
        cam.setViewOffset(FW, 1000, (box[0] + box[1]) / 4 * FW, -(box[2] + box[3]) / 4 * 1000, FW, 1000);
      }
      function place(dt) {
        var to = together ? 0 : 1; spread = ctx.still ? to : spread + (to - spread) * Math.min(1, dt * 4.5); if (Math.abs(to - spread) < 0.002) spread = to;
        KINDS.forEach(function (q) {
          if (!planes[q[0]].m.visible) return;
          var p = planes[q[0]], at = z(q[0]); p.m.position.z = at * spread + p.i * 0.012; p.edge.visible = spread > 0.04; p.rail.position.set(0, floor, at); p.tag.position.set(-railW / 2 - 0.1, floor + 0.06, at);
        });
        head.position.y = floor + 0.24;
        root.rotation.y = (yaw + turn) * (0.25 + 0.75 * spread) + (ctx.still || drag ? 0 : Math.sin(performance.now() / 3800) * 0.035);
      }
      function down(e) { if (e.isPrimary && !e.target.closest('button')) drag = { x: e.clientX, t: turn, moved: false }; }
      function move(e) { if (!drag) return; var dx = e.clientX - drag.x; if (Math.abs(dx) > 5) drag.moved = true; turn = clamp(drag.t + dx / 260, -0.55, 1.5); if (h) h.redraw(); }
      function up() { if (drag) { var d = drag; setTimeout(function () { if (drag === d) drag = null; }); } }
      stage.addEventListener('pointerdown', down); window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
      var mo = new MutationObserver(function () { colours(); if (h) h.redraw(); }); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
      colours(); rails(); paint(); place(1);
      api = { rails: function () { var n = used.length; rails(); if (used.length !== n) { ctx.camera.clearViewOffset(); fit(); } }, stale: function () { dirty = true; if (ctx.still) { paint(); place(1); if (h) h.redraw(); } } };
      return {
        frame: function (t, dt) { if (dirty && performance.now() - last > 80) { dirty = false; last = performance.now(); paint(); } place(dt); },
        resize: function () { var r = root.rotation.y; ctx.camera.clearViewOffset(); fit(); root.rotation.y = r; },
        pick: function (obj, hit) {
          if (drag && drag.moved) return;
          if (obj.userData.key) opt.pick(obj.userData.key);
          else if (obj.userData.rail) { var x = root.worldToLocal(hit.point.clone()).x; opt.seek(clamp((x / railW + 0.5) * opt.plan().outDur, 0, opt.plan().outDur)); }
        },
        dispose: function () { api = null; mo.disconnect(); stage.removeEventListener('pointerdown', down); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); }
      };
    } });
    return {
      time: function () { if (dead) return; dirty = true; if (api) { if (window.ND.calm()) api.stale(); } else paintStill(); },
      refresh: refresh,
      close: function () { dead = true; if (h) h.dispose(); keys.removeEventListener('click', click); box.innerHTML = ''; }
    };
  };

  /* The landing page: the sample video taken apart, playing on a loop. Everything in it is the example app's. */
  VB.layersDemo = function (box) {
    var o = 21.2, playing = !window.UI.reducedMotion(), raf = 0, dead = false, last = 0, view = null, plan = null;
    box.innerHTML = '<div class="ly-demo"></div><div class="ly-play"><button class="ly-pp" aria-label="Pause the example">' + window.UI.icon('pause') + '</button><input type="range" min="0" max="100" step="0.1" aria-label="Move through the example video"><span class="ly-t"></span></div><p class="ly-say" role="status"></p>';
    var pp = box.querySelector('.ly-pp'), sl = box.querySelector('input'), tt = box.querySelector('.ly-t'), say = box.querySelector('.ly-say');
    var ABOUT = { bg: 'Background: one of eight colours or a blur of your own screen. Title cards live here too.', screen: 'Screen: your recording, with zooms (pale) and 3D shots (green) on its rail.', cam: 'Camera: your face as a bubble, beside the screen, or alone.',
      frames: 'Frames: newsroom graphics such as a lower third or a ticker. This example has none.', text: 'Text: name tags, callouts, big titles, your watermark.', captions: 'Captions: your words, written down on your own computer.' };
    function show() { sl.value = o; tt.textContent = VB.fmtTime(o) + ' / ' + VB.fmtTime(plan.outDur); }
    function state() { pp.innerHTML = window.UI.icon(playing ? 'pause' : 'play'); pp.setAttribute('aria-label', playing ? 'Pause the example' : 'Play the example'); }
    function seek(x) { o = x; playing = false; state(); show(); if (view) view.time(o); }
    function tick(n) {
      raf = 0; if (dead || !playing) return;
      if (!box.isConnected) { stop(); return; }
      if (last) { o += Math.min(0.1, (n - last) / 1000); if (o > plan.outDur) o = 0; } last = n;
      show(); view.time(o); raf = requestAnimationFrame(tick);
    }
    function stop() { dead = true; cancelAnimationFrame(raf); if (view) view.close(); }
    pp.onclick = function () { playing = !playing; last = 0; state(); if (playing && plan && !raf) raf = requestAnimationFrame(tick); };
    sl.addEventListener('input', function () { seek(+sl.value); });
    state();
    VB.samplePlan().then(function (p) {
      if (dead) return;
      plan = p; sl.max = p.outDur.toFixed(1); show();
      view = VB.layers(box.querySelector('.ly-demo'), { plan: function () { return plan; }, time: function () { return o; }, seek: seek, pick: function (k) { say.textContent = ABOUT[k]; } });
      if (playing) raf = requestAnimationFrame(tick);
    });
    return stop;
  };

  /* The landing page: pick one of the 3D shots and see it on the example recording. -> stop() */
  VB.shotDemo = function (box) {
    var dead = false, raf = 0, plan = null, k = 'left', t0 = 0, near = false, FROM = 12.4, LEN = 4.4, seen = new IntersectionObserver(function (es) { near = es[es.length - 1].isIntersecting; if (near) go(); });
    box.innerHTML = '<div class="sd"><canvas width="1120" height="630" role="img" aria-label="The example app window, turned in space"></canvas><div class="ed-shots">' + VB.SHOTS.map(function (s) { return '<button data-k="' + s[0] + '" aria-pressed="false" title="' + esc(s[2]) + '"><i class="k-' + s[0] + '" aria-hidden="true"></i>' + s[1] + '</button>'; }).join('') + '</div></div>';
    var cv = box.querySelector('canvas'), g = cv.getContext('2d');
    function mark() { box.querySelectorAll('[data-k]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-k') === k); }); }
    function choose(key) {
      k = key; mark(); t0 = 0;
      if (plan) { plan.scenes[0].sc.shots = [{ s: FROM, e: FROM + LEN, k: k }]; go(); }
    }
    function draw(x) { VB.render(g, cv.width, cv.height, plan, clamp(x, 0, plan.outDur - 0.01), { noTransitions: true }); }
    /* plays the shot once and rests on its fullest moment: motion only when asked for, or on first sight */
    function go() { if (!raf && plan && near && !dead) raf = requestAnimationFrame(tick); }
    function tick(n) {
      raf = 0; if (dead) return;
      if (!box.isConnected) { stop(); return; }
      if (!t0) t0 = n;
      var u = (n - t0) / 1000, rest = LEN * 0.55;
      if (window.UI.reducedMotion() || u >= rest) { draw(FROM + rest); return; }
      draw(FROM + u); go();
    }
    function stop() { dead = true; cancelAnimationFrame(raf); seen.disconnect(); }
    box.onclick = function (e) { var b = e.target.closest('[data-k]'); if (b) choose(b.getAttribute('data-k')); };
    VB.samplePlan().then(function (p) {
      if (dead) return;
      var e = JSON.parse(JSON.stringify(p.edit)), s = e.scenes[2], src = {}; src[s.take] = p.scenes[2].src;
      e.scenes = [s]; e.watermark = ''; e.captions.on = false; e.zoom.auto = false; s.cuts = []; s.texts = []; s.zooms = []; s['in'] = 0; s.out = 40;
      FROM = 13; plan = VB.plan(e, [p.scenes[2].take], src); choose('left'); seen.observe(cv);
    });
    mark();
    return stop;
  };
})();
