/* vb-keep.js (New Dawn, round 2): what happens around and after publishing. The video page (vb-screens.js) shows it.
     VB.chaptersOf(video, plan)     the maker's chapters in the finished video, or the automatic ones: [{t, label}]
     VB.chaptersCard(P)             the chapters in the publish kit: draft, change, check, put in the description
     VB.afterPane(P)                the "Page & updates" tab: the public demo page, and which screens may be out of date
     VB.compareShots(ref, file)     an old picture of a screen and a new screenshot -> {state: 'same'|'small'|'changed'|'other', share, boxes, canvas}
     VB.toReelstuber(o)             hands a finished video over as files: the video, captions and a small settings file
     VB.demoVideo(el, id, poster)   the public page's player: YouTube is only loaded after a click
   P: {view, q, id, video(), takes(), product(), edit(), plan(), player(), patch(p, quiet), handle(), readPub(), dead()} */
(function () {
  'use strict';
  var VB = window.VB, UI = window.UI, esc = UI.esc, clamp = VB.clamp, T = VB.fmtTime;

  /* ------------------------------------------------------------------ chapters */
  VB.chaptersOf = function (video, plan) {
    var own = video && video.publish && video.publish.chapters;
    if (!own || !own.length) return VB.chapters(plan);
    return VB.chapterTimes(plan, own).filter(function (c) { return !c.gone && c.label; }).map(function (c) { return { t: c.t, label: c.label }; });
  };
  /* The chapter lines in a description are replaced, or put before the hashtags */
  VB.putChapters = function (text, lines) {
    var L = String(text || '').split('\n'), isT = function (x) { return /^\s*(\d+:)?\d{1,2}:\d{2}\s+\S/.test(x); }, a = L.findIndex(isT), b = a;
    if (a >= 0) { while (b < L.length && isT(L[b])) b++; if (a > 0 && /^\s*chapters?:?\s*$/i.test(L[a - 1])) a--; L.splice.apply(L, [a, b - a].concat(lines ? ['Chapters:'].concat(lines.split('\n')) : [])); return L.join('\n').replace(/\n{3,}/g, '\n\n').trim(); }
    if (!lines) return String(text || '');
    var h = L.length; while (h > 0 && (/^\s*#/.test(L[h - 1]) || !L[h - 1].trim())) h--;
    L.splice(h, 0, '', 'Chapters:', lines, ''); return L.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  };
  function readTime(s) { var p = String(s).trim().split(':').map(Number); return p.some(isNaN) || !p.length ? NaN : p.reduce(function (a, x) { return a * 60 + x; }, 0); }
  VB.chaptersCard = function (P) {
    var box = P.q('[data-chapters]'); if (!box) return;
    var v = P.video(), plan = P.plan(), own = (v.publish && v.publish.chapters) || [], times = own.length ? VB.chapterTimes(plan, own) : [], words = plan.scenes.some(function (s) { return s.words && s.words.length; }), vert = VB.isVertical(v.kind);
    if (vert || !plan.outDur) { box.innerHTML = ''; return; }
    var checks = times.length ? VB.checkChapters(times, plan.outDur) : [], ok = !checks.some(function (c) { return c[0] === 'bad'; });
    box.innerHTML = '<div class="ui-row between"><h3>Chapters</h3><button class="ui-btn sm' + (own.length ? '' : ' primary') + '" data-chdraft>' + UI.icon('wand') + (own.length ? 'Draft them again' : 'Draft from what I say') + '</button></div>' +
      (own.length ? '<ol class="nd-vbch">' + times.map(function (c) {
        return '<li data-ch="' + c.i + '"' + (c.gone ? ' class="gone"' : '') + '><input type="text" data-cht value="' + (c.gone ? 'cut' : T(c.t)) + '" aria-label="Time of this chapter"><input type="text" data-chl maxlength="80" value="' + esc(c.label) + '" aria-label="Name of this chapter"><button class="ui-btn ghost sm" data-chdel aria-label="Delete this chapter">' + UI.icon('trash') + '</button></li>'; }).join('') + '</ol>' +
        '<ul class="ed-pcheck">' + checks.map(function (c) { return '<li class="' + c[0] + '"><span>' + esc(c[1]) + '</span></li>'; }).join('') + '</ul>' +
        '<div class="ui-row"><button class="ui-btn sm" data-chadd>' + UI.icon('plus') + 'Add a chapter</button><button class="ui-btn sm primary" data-chput' + (ok ? '' : ' disabled') + '>' + UI.icon('check') + 'Put them in the description</button></div>'
        : '<p class="small muted" style="margin:0">' + (words ? 'Made from your captions, title cards and markers, in your own words. You can change every name and time.' : 'No captions yet, so only title cards and markers can be used. Write captions in the editor\'s Words tab for better ones.') + '</p>') +
      (words ? '<div class="ui-row"><button class="ui-btn sm" data-chsay title="Two sentences you really said, at the top">' + UI.icon('text') + 'Start the description with my own words</button></div>' : '');
    function keep(list, quiet) { var pub = P.readPub(); pub.chapters = list; v.publish = pub; return P.patch({ publish: pub }, true).then(function () { if (!P.dead()) VB.chaptersCard(P); }, function (e) { UI.toast(e.message, 'error'); }); }
    function at(o) { var L = VB.locate(plan, o); return { s: L.s.sc.id, t: L.srcT == null ? null : +L.srcT.toFixed(2) }; }
    function desc(fn, msg) { var el = P.q('[data-pk=description]'); el.value = fn(el.value).slice(0, 5000); el.dispatchEvent(new Event('input', { bubbles: true })); UI.toast(msg, 'ok'); }
    box.onclick = function (e) {
      var t = e.target, li = t.closest('[data-ch]');
      if (t.closest('[data-chdraft]')) { var d = VB.draftChapters(plan); if (!d.length) { UI.toast('Nothing to make chapters from yet: no captions, cards or markers.'); return; } keep(d); return; }
      if (t.closest('[data-chdel]')) { var i = +li.getAttribute('data-ch'); keep(own.filter(function (c, n) { return n !== i; })); return; }
      if (t.closest('[data-chadd]')) { var free = times.filter(function (c) { return !c.gone; }), best = 0, gap = 0; free.forEach(function (c, n) { var end = n + 1 < free.length ? free[n + 1].t : plan.outDur; if (end - c.t > gap) { gap = end - c.t; best = c.t + gap / 2; } }); keep(own.concat([Object.assign(at(best), { label: 'New chapter' })])); return; }
      if (t.closest('[data-chput]')) { desc(function (x) { return VB.putChapters(x, VB.chapterLines(times)); }, 'The chapters are in the description.'); return; }
      if (t.closest('[data-chsay]')) { var s = VB.saidSummary(plan); if (!s) { UI.toast('No full sentences found in the captions.'); return; } desc(function (x) { return x.indexOf(s) >= 0 ? x : s + '\n\n' + x; }, 'Two of your own sentences are at the top. Change them as you like.'); }
    };
    box.onchange = function (e) {
      var li = e.target.closest('[data-ch]'); if (!li) return;
      var i = +li.getAttribute('data-ch'), list = own.slice();
      if (e.target.matches('[data-chl]')) { list[i] = Object.assign({}, list[i], { label: e.target.value.trim() }); keep(list); }
      else { var o = readTime(e.target.value); if (isNaN(o) || o < 0 || o >= plan.outDur) { UI.toast('Type a time like 1:23, before the end of the video.'); VB.chaptersCard(P); return; } list[i] = Object.assign({}, list[i], at(o + 0.01)); keep(list); }
    };
  };

  /* ------------------------------------------------------------------ old screenshot, new screenshot */
  function grayAt(img, w, h, fit) {   // fit [x, y, k]: the picture placed on a w x h sheet
    var c = document.createElement('canvas'); c.width = w; c.height = h; var g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high';
    var W = img.naturalWidth || img.width, H = img.naturalHeight || img.height; g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    if (fit) g.drawImage(img, fit[0], fit[1], w * fit[2], w * fit[2] * H / W); else g.drawImage(img, 0, 0, w, h);
    var d = g.getImageData(0, 0, w, h).data, out = new Float32Array(w * h); for (var i = 0, j = 0; i < out.length; i++, j += 4) out[i] = d[j] * 0.3 + d[j + 1] * 0.59 + d[j + 2] * 0.11; return out;
  }
  function alike(a, b, w, h, step) { var n = 0, sa = 0, sb = 0, aa = 0, bb = 0, ab = 0; for (var y = 2; y < h - 2; y += step) for (var x = 2; x < w - 2; x += step) { var p = a[y * w + x], q = b[y * w + x]; n++; sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q; } var d = Math.sqrt((aa - sa * sa / n) * (bb - sb * sb / n)); return d < 1 ? 0 : (ab - sa * sb / n) / d; }
  VB.loadPic = function (src) { return new Promise(function (ok, no) { var i = new Image(), url = typeof src === 'string' ? src : URL.createObjectURL(src); i.onload = function () { ok(i); }; i.onerror = function () { no(new Error('That file isn\'t a picture this browser can open.')); }; i.src = url; }); };
  VB.compareShots = async function (ref, shot, skip) {
    var a = await VB.loadPic(ref), b = await VB.loadPic(shot), w = 96, h = Math.max(20, Math.round(w * a.naturalHeight / a.naturalWidth)), A = grayAt(a, w, h), best = [-1, 0, 0, 1], k, x, y, v;
    /* a new screenshot has other edges (a tab bar, another window size), so first find how it lies over the old one */
    var B0 = {}; function test(k2, x2, y2, W, H, R, st) { v = alike(R, grayAt(b, W, H, [x2, y2, k2]), W, H, st); return v; }
    for (k = 0.8; k <= 1.3; k += 0.05) { for (y = -14; y <= 14; y += 2) for (x = (k === 1 ? -6 : -Math.round((k - 0.8) * w)); x <= 6; x += 3) { v = test(k, x, y, w, h, A, 2); if (v > best[0]) best = [v, x, y, k]; } await new Promise(function (ok) { setTimeout(ok); }); }
    v = test(1, 0, 0, w, h, A, 2); if (v >= best[0] - 0.01) best = [v, 0, 0, 1];
    var W = 384, H = Math.round(W * a.naturalHeight / a.naturalWidth), R = grayAt(a, W, H), f = W / w, top = [-1, best[1] * f, best[2] * f, best[3]], step = [6, 0.024];
    for (var round = 0; round < 4; round++) { var c0 = top.slice(); for (var dk = -1; dk <= 1; dk++) for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) { var q = [c0[1] + dx * step[0], c0[2] + dy * step[0], c0[3] + dk * step[1]]; v = test(q[2], q[0], q[1], W, H, R, 3); if (v > top[0]) top = [v].concat(q); } step = [step[0] / 2, step[1] / 2]; await new Promise(function (ok) { setTimeout(ok); }); }
    var N = grayAt(b, W, H, [top[1], top[2], top[3]]), C = 12, cw = Math.floor(W / C), ch = Math.floor(H / C), hit = new Uint8Array(cw * ch), seen = 0, n = 0, bh = W * top[3] * b.naturalHeight / b.naturalWidth;
    for (y = 0; y < ch; y++) for (x = 0; x < cw; x++) {
      var px = x * C, py = y * C, out = px < top[1] || py < top[2] || px + C > top[1] + W * top[3] || py + C > top[2] + bh || (skip || []).some(function (r) { return (px + C) / W > r[0] && px / W < r[0] + r[2] && (py + C) / H > r[1] && py / H < r[1] + r[3]; });
      if (out) continue; seen++;
      /* the best of a few small shifts, so softer edges of a small picture don't count */
      var low = 1e9; for (var oy = -1; oy <= 1; oy++) for (var ox = -1; ox <= 1; ox++) { var s = 0, m = 0; for (var i = 0; i < C; i++) for (var j = 0; j < C; j++) { var Y = clamp(py + i + oy, 0, H - 1), X = clamp(px + j + ox, 0, W - 1), d = Math.abs(R[(py + i) * W + px + j] - N[Y * W + X]); s += d; if (d > 48) m++; } low = Math.min(low, s / (C * C) + m * 0.5); }
      if (low > 17) { hit[y * cw + x] = 1; n++; }
    }
    var share = seen ? n / seen : 1, boxes = [], mark = new Uint8Array(hit.length);
    for (i = 0; i < hit.length; i++) if (hit[i] && !mark[i]) { var st = [i], x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1; mark[i] = 1; while (st.length) { var z = st.pop(), zx = z % cw, zy = (z - zx) / cw; x0 = Math.min(x0, zx); x1 = Math.max(x1, zx); y0 = Math.min(y0, zy); y1 = Math.max(y1, zy); for (dy = -1; dy <= 1; dy++) for (dx = -2; dx <= 2; dx++) { var nx = zx + dx, ny = zy + dy, nn = ny * cw + nx; if (nx >= 0 && ny >= 0 && nx < cw && ny < ch && hit[nn] && !mark[nn]) { mark[nn] = 1; st.push(nn); } } } boxes.push([x0 * C / W, y0 * C / H, (x1 - x0 + 1) * C / W, (y1 - y0 + 1) * C / H]); }
    var state = top[0] < 0.3 ? 'other' : share < 0.012 ? 'same' : share < 0.12 ? 'small' : 'changed', cv = document.createElement('canvas'); cv.width = 768; cv.height = Math.round(768 * H / W);
    var g = cv.getContext('2d'), u = 768 / W; g.fillStyle = '#ddd'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(b, top[1] * u, top[2] * u, W * top[3] * u, bh * u); g.lineWidth = 4; g.strokeStyle = '#d70015'; if (state !== 'other') boxes.forEach(function (q2) { g.strokeRect(q2[0] * 768, q2[1] * cv.height, q2[2] * 768, q2[3] * cv.height); });
    return { state: state, share: +share.toFixed(4), like: +top[0].toFixed(3), boxes: boxes, canvas: cv };
  };
  VB.SCREEN_SAYS = { same: ['good', 'Looks the same'], small: ['warn', 'Small changes'], changed: ['bad', 'Changed: record this part again'], other: ['warn', 'Doesn\'t look like this screen'], '': ['', 'Not compared yet'] };

  /* ------------------------------------------------------------------ the tab: public page + updates */
  var SITE = function () { return location.origin + location.pathname; };
  VB.afterPane = function (P) {
    var box = P.q('[data-body]'), page = null, loaded = false, results = {}, busy = false;
    box.innerHTML = '<div class="nd-vbafter"><section data-dp></section><section data-up></section></div>';
    var dp = box.querySelector('[data-dp]'), up = box.querySelector('[data-up]');
    /* ---- the public page */
    function f(name) { var el = dp.querySelector('[data-p=' + name + ']'); return el ? el.value.trim() : ''; }
    function values() { return { title: f('title'), lines: [f('l0'), f('l1'), f('l2')], button: f('button'), url: f('url'), youtube: f('youtube') }; }
    function drawPage(err) {
      var v = P.video(), p = P.product() || {}, d = page || { title: (v.publish && v.publish.title) || v.title, lines: [], button: '', url: p.url || '', youtube: v.youtube_url || '' }, feats = String(p.features || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
      if (!page) d.lines = [p.tagline || ''].concat(feats).filter(Boolean).slice(0, 3);
      var link = page ? SITE() + '#demo/' + page.slug : '';
      dp.innerHTML = '<h3>Demo page</h3><p class="muted">One link with your video, three lines and one button. For a chat, an email or your profile.</p>' +
        (page && page.blocked ? '<div class="ui-error">This page was taken down after a check.</div>' : page && page.published ? '<p><span class="ui-badge good">' + UI.icon('check') + 'Online</span> <a class="vb-link" href="' + esc(link) + '" target="_blank" rel="noopener">' + esc(link.replace(/^https?:\/\//, '')) + '</a></p>' : page ? '<p><span class="ui-badge">Draft, only you can open it</span></p>' : '') +
        '<div class="nd-vbform"><label class="ui-field"><span>Title</span><input type="text" data-p="title" maxlength="90" value="' + esc(d.title) + '"></label>' +
        '<label class="ui-field"><span>The video on YouTube, public or unlisted</span><input type="url" data-p="youtube" maxlength="300" placeholder="https://youtu.be/…" value="' + esc(d.youtube && d.youtube.length === 11 ? 'https://youtu.be/' + d.youtube : d.youtube || '') + '"></label>' +
        [0, 1, 2].map(function (i) { return '<label class="ui-field"><span>Line ' + (i + 1) + '</span><input type="text" data-p="l' + i + '" maxlength="140" value="' + esc((d.lines || [])[i] || '') + '"' + (i ? '' : ' placeholder="What it does, for whom"') + '></label>'; }).join('') +
        '<div class="ed-2"><label class="ui-field"><span>The button says</span><input type="text" data-p="button" maxlength="30" placeholder="Try it free" value="' + esc(d.button || (page ? '' : p.cta || '')) + '"></label><label class="ui-field"><span>It opens</span><input type="url" data-p="url" maxlength="400" placeholder="https://yourapp.com" value="' + esc(d.url || '') + '"></label></div></div>' +
        (err ? '<div class="ui-error" role="alert">' + esc(err) + '</div>' : '') +
        '<div class="ui-row">' + (page && page.published ? '<button class="ui-btn primary" data-dpsave="keep">' + UI.icon('check') + 'Save changes</button><button class="ui-btn" data-dpcopy>' + UI.icon('copy') + 'Copy the link</button><button class="ui-btn ghost danger" data-dpsave="off">Take it down</button>'
          : '<button class="ui-btn primary" data-dpsave="on"' + (page && page.blocked ? ' disabled' : '') + '>' + UI.icon('external') + 'Put it online</button><button class="ui-btn" data-dpsave="draft">Save as a draft</button>' + (page ? '<a class="ui-btn ghost" href="' + esc(link) + '">Look at it</a>' : '')) + '</div>' +
        '<p class="small muted">Visitors see where the button goes. YouTube is only loaded when somebody presses play. Your name and email are not on the page. The picture is the video\'s thumbnail.</p>';
    }
    /* the page shows the video's thumbnail: a video that has none yet gets a still from the finished cut (private data covered) */
    async function picture() {
      if (P.video().thumb) return;
      try {
        var dur = P.plan().outDur, at = [0.3, 0.12, 0.5, 0.75], s = null;
        for (var i = 0; i < at.length && !s; i++) s = await still(dur * at[i]);
        if (s) await P.patch({ thumb: s.pic }, true);
      } catch (e) { console.warn('demo page picture', e); }   // the page works without one
    }
    /* ---- the screens that may be out of date */
    var today = new Date().toISOString().slice(0, 10);
    function inMonths(n) { var d = new Date(); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 10); }
    function drawUpdates() {
      var v = P.video(), list = v.screens || [], due = v.check_on && v.check_on <= today;
      up.innerHTML = '<h3>Still up to date?</h3><p class="muted">Keep a small picture of each screen in the video. After a change in your app, drop a new screenshot on it and see what is different. The app can\'t look into your app by itself.</p>' +
        (due ? '<div class="nd-vbdue">' + UI.icon('calendar') + '<span>You wanted to check this video on ' + esc(UI.fmtDate ? UI.fmtDate(v.check_on) : v.check_on) + '.</span></div>' : '') +
        (list.length ? '<div class="nd-vbscr">' + list.map(function (s, i) {
          var r = results[s.id], says = VB.SCREEN_SAYS[r ? r.state : s.state] || VB.SCREEN_SAYS[''];
          return '<article data-scr="' + i + '"><label class="pic" data-drop title="Drop a new screenshot here">' + '<img src="' + esc(r ? r.url : s.pic) + '" alt="' + esc(r ? 'Your new screenshot with the differences outlined' : 'How ' + s.label + ' looks in the video') + '"><input type="file" accept="image/*" data-shot class="sr-only"><span>' + (busy === s.id ? 'Comparing…' : 'Drop a new screenshot, or choose a file') + '</span></label>' +
            '<input type="text" data-scrl maxlength="60" value="' + esc(s.label) + '" aria-label="Name of this screen"><p class="' + says[0] + '">' + esc(says[1]) + (s.at && says[0] ? ', ' + esc(UI.ago(s.at)) : '') + '</p><div class="ui-row">' + ((r ? r.state : s.state) === 'changed' && s.scene ? '<a class="ui-btn sm" href="#record/' + esc(P.id) + (/^part-/.test(s.scene) ? '/' + esc(s.scene.slice(5)) : '') + '">' + UI.icon('record') + 'Record it again</a>' : '') + '<button class="ui-btn sm ghost" data-scrdel>Remove</button></div></article>'; }).join('') + '</div>' : '') +
        '<div class="ui-row"><button class="ui-btn' + (list.length ? '' : ' primary') + ' sm" data-scrall>' + UI.icon('image') + (list.length ? 'Take them from the video again' : 'Take the screens from my video') + '</button>' + (list.length < 10 ? '<button class="ui-btn sm" data-scradd>Add what the player shows now</button>' : '') + '</div>' +
        '<div class="nd-vbdate"><label class="ui-field"><span>Remind me to check on</span><input type="date" data-check min="' + today + '" value="' + esc(v.check_on || '') + '"></label><button class="ui-btn sm" data-in="1">In a month</button><button class="ui-btn sm" data-in="3">In 3 months</button>' + (v.check_on ? '<button class="ui-btn sm" data-ics>' + UI.icon('calendar') + 'Add to my calendar</button><button class="ui-btn sm ghost" data-in="0">No reminder</button>' : '') + '</div>' +
        '<p class="small muted">You see the reminder in your Studio the next time you open it. There is no email, so add it to your calendar if you want a nudge.</p>';
    }
    async function still(o) {
      var L = VB.locate(P.plan(), o); if (!L || L.s.type !== 'take') return null;
      var fr = await VB.grabFrame(L.s.take, L.srcT, P.edit()); if (!fr || !(fr.screen || fr.face)) return null;
      var c = fr.screen || fr.face, pic = VB.smallJpeg(c, 480, 0.72); if (pic.length > 58000) pic = VB.smallJpeg(c, 400, 0.5); if (pic.length > 58000) return null;
      return { id: VB.uid('p').slice(0, 20), pic: pic, scene: L.s.sc.id, t: +L.srcT.toFixed(2), state: '', at: '' };
    }
    async function fromVideo() {
      var plan = P.plan(), names = VB.chaptersOf(P.video(), plan), list = [];
      plan.scenes.forEach(function (s) { if (s.type !== 'take' || s.take.mode === 'cam') return; var parts = Math.max(1, Math.min(4, Math.round(s.dur / 15))); for (var i = 0; i < parts; i++) list.push(s.start + s.dur * (i + 0.7) / parts); });
      if (list.length > 8) { var keep = []; for (var i = 0; i < 8; i++) keep.push(list[Math.floor(i * list.length / 8)]); list = keep; }
      var out = []; for (var o of list) { var s = await still(o); if (!s) continue; var n = names.filter(function (c) { return c.t <= o; }).pop(), name = n ? n.label : 'Screen', same = out.filter(function (x) { return x.base === name; }).length; s.base = name; s.label = (same ? name.slice(0, 54) + ' (' + (same + 1) + ')' : name).slice(0, 60); out.push(s); }
      out.forEach(function (s) { delete s.base; }); return out;
    }
    function saveScreens(list) { return P.patch({ screens: list }, true).then(function () { if (!P.dead()) drawUpdates(); }, function (e) { UI.toast(e.message, 'error'); drawUpdates(); }); }
    async function shot(i, file) {
      var list = P.video().screens.slice(), s = list[i]; if (!file || busy) return;
      busy = s.id; drawUpdates();
      try {
        var sc = P.edit().scenes.filter(function (x) { return x.id === s.scene; })[0], skip = sc && sc.take ? VB.covers(VB.hidesOf(P.edit(), sc.take, sc), s.t) : [], r = await VB.compareShots(s.pic, file, skip); if (P.dead()) return;
        results[s.id] = { state: r.state, url: r.canvas.toDataURL('image/jpeg', 0.85) }; busy = false;
        list[i] = Object.assign({}, s, { state: r.state === 'other' ? '' : r.state, at: new Date().toISOString() }); await saveScreens(list);
      } catch (e) { busy = false; drawUpdates(); UI.toast(e.message, 'error'); }
    }
    function ics() {
      var v = P.video(), d = v.check_on.replace(/-/g, ''), e = new Date(v.check_on + 'T12:00:00Z'); e.setUTCDate(e.getUTCDate() + 1);
      function safe(s) { return String(s).replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n'); }
      VB.download(new Blob([['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//VideoBlog Buddy//EN', 'BEGIN:VEVENT', 'UID:' + VB.uid('vb') + '@videoblogbuddy', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]|\.\d+/g, ''), 'DTSTART;VALUE=DATE:' + d, 'DTEND;VALUE=DATE:' + e.toISOString().slice(0, 10).replace(/-/g, ''),
        'SUMMARY:' + safe('Check the demo video: ' + v.title.slice(0, 40)), 'DESCRIPTION:' + safe('Compare its screens with the app:'), ' ' + SITE() + '#video/' + P.id + '/after', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n')], { type: 'text/calendar' }), 'check-demo-video.ics');
    }
    box.onclick = function (e) {
      var t = e.target, b;
      if ((b = t.closest('[data-dpsave]'))) {
        var how = b.getAttribute('data-dpsave');
        var typed = values();
        UI.busy(b, picture().then(function () { return UI.apiQuiet('demo_page_save', P.id, typed, how === 'on' ? true : how === 'off' || how === 'draft' ? false : null); })).then(function (r) { if (P.dead()) return; page = r.page; drawPage(); UI.toast(how === 'on' ? 'Your page is online.' : how === 'off' ? 'Taken down. The link no longer works.' : 'Saved', 'ok'); },
          function (x) { if (P.dead()) return; var keep = values(), was = page; page = Object.assign({ slug: '' }, was || {}, keep); drawPage(x.message); page = was; }); return;
      }
      if (t.closest('[data-dpcopy]')) { VB.copy(SITE() + '#demo/' + page.slug, 'The link'); return; }
      if ((b = t.closest('[data-scrall]'))) { UI.busy(b, fromVideo()).then(function (l) { if (!l.length) { UI.toast('No screen takes on this computer to take pictures from.'); return; } results = {}; return saveScreens(l); }, function (x) { UI.toast(x.message, 'error'); }); return; }
      if ((b = t.closest('[data-scradd]'))) { UI.busy(b, still(P.player() ? P.player().o : 0)).then(function (s) { if (!s) { UI.toast('Move the player to a moment that shows your app.'); return; } s.label = 'Screen ' + ((P.video().screens || []).length + 1); return saveScreens((P.video().screens || []).concat([s])); }, function (x) { UI.toast(x.message, 'error'); }); return; }
      if (t.closest('[data-scrdel]')) { var i = +t.closest('[data-scr]').getAttribute('data-scr'); saveScreens(P.video().screens.filter(function (s, n) { return n !== i; })); return; }
      if ((b = t.closest('[data-in]'))) { var n = +b.getAttribute('data-in'); P.patch({ check_on: n ? inMonths(n) : '' }, true).then(drawUpdates, function (x) { UI.toast(x.message, 'error'); }); return; }
      if (t.closest('[data-ics]')) ics();
    };
    box.onchange = function (e) {
      var t = e.target;
      if (t.matches('[data-shot]')) shot(+t.closest('[data-scr]').getAttribute('data-scr'), t.files[0]);
      else if (t.matches('[data-scrl]')) { var i = +t.closest('[data-scr]').getAttribute('data-scr'), l = P.video().screens.slice(); l[i] = Object.assign({}, l[i], { label: t.value.trim() || l[i].label }); saveScreens(l); }
      else if (t.matches('[data-check]')) P.patch({ check_on: t.value || '' }, true).then(drawUpdates, function (x) { UI.toast(x.message, 'error'); drawUpdates(); });
    };
    ['dragover', 'drop'].forEach(function (ev) { box['on' + ev] = function (e) { var d = e.target.closest && e.target.closest('[data-drop]'); if (!d) return; e.preventDefault(); if (ev === 'drop' && e.dataTransfer.files[0]) shot(+d.closest('[data-scr]').getAttribute('data-scr'), e.dataTransfer.files[0]); }; });
    drawUpdates(); dp.innerHTML = '<div class="ui-skel" style="height:240px"></div>';
    UI.apiQuiet('demo_page_mine', P.id).then(function (r) { if (P.dead() || !dp.isConnected) return; page = r.page; drawPage(); }, function (e) { if (!P.dead()) dp.innerHTML = '<div class="ui-error">' + esc(e.message) + '</div>'; });
  };

  /* ------------------------------------------------------------------ Reelstuber */
  VB.REELSTUBER = 'https://reelstuber.arvifun.com';
  VB.reelSettings = function (o) {
    var ch = (o.chapters || []), cues = VB.planCues(o.plan), pub = o.video.publish || {};
    return { format: 'videoblogbuddy.handover', version: 1, title: o.video.title, video: o.file.name, seconds: +o.plan.outDur.toFixed(2), aspect: o.plan.edit.aspect, handle: o.handle || '', hashtags: pub.hashtags || '',
      clips: ch.map(function (c, i) { return { start: +c.t.toFixed(2), end: +(i + 1 < ch.length ? ch[i + 1].t : o.plan.outDur).toFixed(2), title: c.label }; }), captions: cues.map(function (c) { return { start: +(+c.s).toFixed(2), end: +(+c.e).toFixed(2), text: c.text }; }) };
  };
  VB.toReelstuber = function (o) {
    var s = VB.reelSettings(o), base = o.file.name.replace(/\.[^.]+$/, ''), lines = s.clips.map(function (c) { return T(c.start) + ' ' + c.title; }).join('\n');
    var m = UI.modal('<h2>Send to Reelstuber</h2><p class="muted">Reelstuber turns a finished video into short reels. Nothing is uploaded: you take the files over yourself.</p><ol class="nd-vbsteps">' +
      '<li><b>Save the files</b><div class="ui-row"><button class="ui-btn sm primary" data-r="all">' + UI.icon('download') + 'Save ' + (s.captions.length ? 'video, captions and settings' : 'video and settings') + '</button></div><small>' + esc(o.file.name) + (s.captions.length ? ', ' + esc(base) + '.srt' : '') + ' and ' + esc(base) + '.reelstuber.json</small></li>' +
      '<li><b>Open Reelstuber and drop the video in together with its settings file</b><div class="ui-row"><a class="ui-btn sm" href="' + VB.REELSTUBER + '" target="_blank" rel="noopener">' + UI.icon('external') + 'Open Reelstuber</a></div><small>The settings file fills in the title, handle, hashtags, clips and captions there.</small></li>' +
      '</ol>' + (s.clips.length > 1 || s.captions.length ? '<p class="small muted">If it doesn\'t take the settings file, drop the video alone' + (s.captions.length ? ', import the .srt under Captions' : '') + (s.clips.length > 1 ? ' and paste the chapter lines under Chapters. <button class="ui-btn sm" data-r="copy">' + UI.icon('copy') + 'Copy the chapter lines</button>' : '.') + '</p>' : ''));
    m.el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-r]'); if (!b) return;
      if (b.getAttribute('data-r') === 'copy') { VB.copy(lines, 'The chapter lines'); return; }
      VB.download(o.file.blob, o.file.name);
      if (s.captions.length) setTimeout(function () { VB.download(new Blob([VB.toSRT(VB.planCues(o.plan))], { type: 'application/x-subrip' }), base + '.srt'); }, 400);
      setTimeout(function () { VB.download(new Blob([JSON.stringify(s, null, 1)], { type: 'application/json' }), base + '.reelstuber.json'); }, 800);
    });
    return m;
  };

  /* ------------------------------------------------------------------ the public page */
  VB.noindex = function (on) { var m = document.querySelector('meta[data-nd-robots]'); if (m) m.remove(); if (on) { m = document.createElement('meta'); m.name = 'robots'; m.content = 'noindex, nofollow'; m.setAttribute('data-nd-robots', ''); document.head.appendChild(m); } };
  VB.demoVideo = function (el, id, poster, title, color) {
    if (!/^[A-Za-z0-9_-]{11}$/.test(id || '')) { el.innerHTML = ''; return; }
    var col = /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#cc181e';   // pages without a picture get the app's colour
    el.innerHTML = '<button type="button" class="nd-vbplay" aria-label="Play the video">' + (/^data:image\//.test(poster || '') ? '<img src="' + esc(poster) + '" alt="">'
      : '<span class="nd-vbnopic" style="background:linear-gradient(135deg,' + esc(VB.mix(col, -0.3)) + ',' + esc(VB.mix(col, -0.7)) + ')">Play the video</span>') + '<i aria-hidden="true">' + UI.icon('play') + '</i></button>';
    el.querySelector('button').onclick = function () {
      var f = document.createElement('iframe'); f.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0'; f.title = title || 'Video'; f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'; f.allowFullscreen = true; f.referrerPolicy = 'strict-origin-when-cross-origin';
      el.innerHTML = ''; el.appendChild(f); f.focus();
    };
  };
})();
