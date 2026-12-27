/* vb-panes.js (New Dawn, round 2): what the editor shows for hiding private data, saying a sentence again and cleaning up. The work
   itself is in vb-hide.js, vb-say.js and vb-tidy.js. VB.editPanes(P) is made by the edit page (vb-screens.js); P gives it the page:
     {view, q, id, D(), E(), plan(), player(), scene(), sel(), take(id), srcs, envs, change(fn, opts), drawPane(), seekSrc(t), playheadSrc(), tab(name), dead()}
   -> {hide(), check(), clean(scene, take, words), lines(scene), click(target) -> true when handled, change(target), find(), select(), say()} */
(function () {
  'use strict';
  var VB = window.VB, UI = window.UI, esc = UI.esc, clamp = VB.clamp, T = VB.fmtTime;
  var KIND = { again: 'said again', oops: 'oops mark', repeat: 'said twice', filler: 'filler', pause: 'pause' };

  /* A picture of the take to draw a rectangle on. o: {take, t, from, to, title, text, ok, box, stay} -> Promise<{x, y, w, h, t, follow} | null> */
  VB.pickArea = function (o) {
    return new Promise(function (done) {
      var box = o.box || null, t = clamp(o.t, o.from, o.to), own = null, out = null, drag = null, seeking = false, want = null;
      var m = UI.modal('<h2>' + esc(o.title) + '</h2><p class="muted">' + esc(o.text) + '</p>' +
        '<div class="nd-vbarea" tabindex="0" role="application" aria-label="Picture of the recording. Drag to draw the area. With the keyboard: arrow keys move the area, Shift and arrow keys change its size."><canvas width="960" height="540"></canvas><i hidden></i></div>' +
        '<label class="ui-field"><span>Moment <b data-at></b></span><input type="range" data-t min="' + o.from + '" max="' + o.to + '" step="0.1" value="' + t + '"></label>' +
        (o.stay ? '<label class="ui-check"><input type="checkbox" data-stay><span>Don\'t follow it, cover this place in the whole recording<small>For something that never moves, like the name in a corner.</small></span></label>' : '') +
        '<div class="ui-row end"><button class="ui-btn ghost" data-close>Cancel</button><button class="ui-btn primary" data-ok disabled>' + esc(o.ok) + '</button></div>', { wide: true, onclose: function () { if (own) own.release(); done(out); } });
      var pic = m.el.querySelector('.nd-vbarea'), c = pic.querySelector('canvas'), mark = pic.querySelector('i'), ok = m.el.querySelector('[data-ok]');
      function show() {
        mark.hidden = !box; ok.disabled = !box || box.w < 0.004 || box.h < 0.004; m.el.querySelector('[data-at]').textContent = T(t, true);
        if (box) { mark.style.left = box.x * 100 + '%'; mark.style.top = box.y * 100 + '%'; mark.style.width = box.w * 100 + '%'; mark.style.height = box.h * 100 + '%'; }
      }
      async function frame() {
        if (!own || seeking) { want = t; return; }
        seeking = true; want = null;
        try { if (own.kind === 'video') await VB.seek(own.main.el, t); else own.frame(t); c.width = own.main.w; c.height = own.main.h; c.getContext('2d').drawImage(own.main.img, 0, 0, c.width, c.height); }
        catch (e) { console.warn('picture: ' + e.message); }
        seeking = false; if (want != null) frame();
      }
      VB.openTake(o.take, { fresh: true }).then(function (s) { if (s.missing) { m.close(); UI.toast('This take is on another computer: re-link its file first.', 'error'); return; } own = s; if (!m.el.isConnected) { s.release(); return; } frame(); });
      function at(e) { var r = pic.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)]; }
      pic.addEventListener('pointerdown', function (e) { drag = at(e); try { pic.setPointerCapture(e.pointerId); } catch (x) { /* synthetic */ } box = { x: drag[0], y: drag[1], w: 0, h: 0 }; show(); e.preventDefault(); pic.focus(); });
      pic.addEventListener('pointermove', function (e) { if (!drag) return; var p = at(e); box = { x: Math.min(p[0], drag[0]), y: Math.min(p[1], drag[1]), w: Math.abs(p[0] - drag[0]), h: Math.abs(p[1] - drag[1]) }; show(); });
      pic.addEventListener('pointerup', function () { drag = null; });
      pic.addEventListener('keydown', function (e) {
        var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault();
        if (!box) box = { x: 0.4, y: 0.45, w: 0.2, h: 0.06 };
        else if (e.shiftKey) { box.w = clamp(box.w + d[0] * 0.01, 0.01, 1 - box.x); box.h = clamp(box.h + d[1] * 0.01, 0.01, 1 - box.y); }
        else { box.x = clamp(box.x + d[0] * 0.01, 0, 1 - box.w); box.y = clamp(box.y + d[1] * 0.01, 0, 1 - box.h); }
        show();
      });
      m.el.querySelector('[data-t]').addEventListener('input', function () { t = +this.value; show(); frame(); });
      ok.onclick = function () { var st = m.el.querySelector('[data-stay]'); out = { x: +box.x.toFixed(4), y: +box.y.toFixed(4), w: +box.w.toFixed(4), h: +box.h.toFixed(4), t: +t.toFixed(2), follow: !(st && st.checked) }; m.close(); };
      show();
    });
  };

  VB.editPanes = function (P) {
    var job = null, clean = null, pre = 0, names = UI.store.get('hide.names', ''), open = {};
    function mine(tid) { return P.E().hides.filter(function (h) { return h.take === tid; }); }
    function theTake() {
      var s = P.scene(), t = s && s.type === 'take' && P.take(s.take);
      if (!t) { UI.toast('Select a take in the strip first.'); return null; }
      if (!P.srcs[t.id]) { UI.toast('This take can\'t be opened yet. Wait a moment, or record it again if its picture stays empty.', 'error'); return null; }
      if (P.srcs[t.id].missing) { UI.toast('This take is on another computer: re-link its file first.', 'error'); return null; }
      return t;
    }
    /* ---------------- hide private data */
    function hidePane() {
      var s = P.scene(), t = s && s.type === 'take' && P.take(s.take); if (!t) return '';
      var list = mine(t.id), old = (s.boxes || []).filter(function (b) { return b.kind === 'blur'; }).length;
      var top = '<div class="nd-vbhide"><h4>Hide private data</h4>';
      if (job && job.take === t.id) return top + '<div class="ed-find"><b data-hjob>' + esc(job.msg) + '</b><div class="ed-prog"><i data-hjobp style="width:' + (job.f * 100).toFixed(1) + '%"></i></div><div class="ui-row between"><span class="small muted">On this computer, nothing is sent.</span><button class="ui-btn sm" data-hstop>Stop</button></div></div></div>';
      return top + '<p class="small muted" style="margin:0 0 8px">Select it once. It is covered in the whole recording and in every scene made from it, also when the page scrolls.</p>' +
        '<div class="ui-row"><button class="ui-btn sm primary" data-hpick>' + UI.icon('lock') + 'Select it on the picture</button><button class="ui-btn sm" data-hread>' + UI.icon('search') + 'Find emails, keys and names</button></div>' +
        list.map(function (h) {
          var n = (h.lost || []).filter(function (l) { return !l[2]; }).length;
          return '<div class="nd-vbitem" data-hid="' + esc(h.id) + '"><div class="ui-row between"><input type="text" data-hlabel maxlength="60" value="' + esc(h.label) + '" aria-label="Name of this cover"><span class="ui-row"><button class="ui-btn ghost sm" data-hgo aria-label="Show where it is covered">' + UI.icon('play') + '</button><button class="ui-btn ghost sm" data-hdel aria-label="Show it again, remove this cover">' + UI.icon('trash') + '</button></span></div>' +
            '<small class="' + (n ? 'warn' : 'muted') + '">' + (h.path ? 'Follows it' + (n ? '. ' + UI.plural(n, 'place') + ' to check, the whole area is covered there.' : '.') : 'This place is covered from ' + T(h.s) + ' to ' + T(Math.min(h.e, t.duration)) + '.') + '</small>' + lostRows(h) + '</div>';
        }).join('') + (old ? '<p class="small muted" style="margin:8px 0 0">' + UI.plural(old, 'hide box', 'hide boxes') + ' of this scene from before ' + (old === 1 ? 'is' : 'are') + ' below.</p>' : '') + '</div>';
    }
    function lostRows(h) {
      return (h.lost || []).map(function (l, i) {
        return l[2] ? '' : '<div class="nd-vblost" data-lost="' + i + '"><button class="vb-link" data-lgo>' + T(l[0], true) + ' to ' + T(l[1], true) + '</button><span class="small">Couldn\'t follow it here.</span><div class="ui-row"><button class="ui-btn sm" data-lpoint>Point at it</button><button class="ui-btn sm" data-lclear>It isn\'t on the screen</button><button class="ui-btn sm ghost" data-lkeep>Keep all covered</button></div></div>';
      }).join('');
    }
    function progress(f, msg) { if (!job) return; job.f = f; if (msg) job.msg = msg; var p = P.q('[data-hjobp]'), m = P.q('[data-hjob]'); if (p) p.style.width = (f * 100).toFixed(1) + '%'; if (m) m.textContent = job.msg; }
    async function work(t, msg, fn) {
      if (job) { UI.toast('One moment, the last one is still running.'); return null; }
      P.player().pause(); job = { take: t.id, f: 0, msg: msg, signal: { aborted: false } }; P.tab('text'); P.drawPane();
      try { return await fn(job.signal); }
      catch (e) { if (!P.dead() && !e.cancelled) { console.error(e); UI.toast(e.message || 'That didn\'t work.', 'error'); } return null; }
      finally { job = null; if (!P.dead()) P.drawPane(); }
    }
    /* boxes -> covers that follow. What can't be followed is covered in its place, and we say so. */
    async function cover(t, boxes) {
      var src = P.srcs[t.id], dur = t.duration + 2;
      if (P.E().hides.length + boxes.length > 40) { UI.toast('One video can hide up to 40 things. Draw one bigger area instead.', 'error'); return; }
      var items = boxes.map(function (b) { return Object.assign({ id: VB.uid('h').slice(0, 20) }, b); }), moving = items.filter(function (b) { return b.follow !== false; });
      function hide(b, r) { return { id: b.id, take: t.id, label: (b.label || 'Private').slice(0, 60), kind: b.kind || 'area', x: +b.x.toFixed(4), y: +b.y.toFixed(4), w: +Math.min(b.w, 1 - b.x).toFixed(4), h: +Math.min(b.h, 1 - b.y).toFixed(4), t: b.t, s: 0, e: +dur.toFixed(2), path: r ? r.path : null, lost: r ? r.lost : [] }; }
      var got = moving.length ? await work(t, 'Following ' + UI.plural(moving.length, 'thing') + ' through the recording', function (signal) { return VB.follow(src, moving, { from: 0, to: t.duration, signal: signal, onProgress: function (f) { progress(f); } }); }) : [];
      if (!got || P.dead()) return;                                            // stopped, or it failed and said so
      var stuck = 0, fresh = items.map(function (b) { var r = got.filter(function (x) { return x.id === b.id; })[0]; if (b.follow !== false && (!r || !r.path)) stuck++; if (r && r.box) b = Object.assign({}, b, { x: r.box[0], y: r.box[1], w: r.box[2], h: r.box[3] }); return hide(b, r && r.path ? r : null); });
      P.change(function () { var e = P.E(); e.hides = e.hides.concat(fresh); });
      var look = fresh.reduce(function (n, h) { return n + h.lost.length; }, 0);
      UI.toast(stuck ? 'Covered in its place for the whole recording: there is too little to recognise it by when it moves. Play the video to check.' : look ? 'Covered. ' + UI.plural(look, 'place') + ' to check: there the whole area is covered.' : 'Covered in the whole recording. Play the video once to check.', look || stuck ? '' : 'ok');
      P.tab('text'); P.drawPane(); restill(t);
    }
    /* Stills made before (cards, the thumbnail, the saved screens) are made again without the private data */
    async function restill(t) {
      var D = P.D(), E = P.E(), v = D.video, d = v.thumb_design || {}, bad = 0;
      async function still(take, at, w) { var f = await VB.grabFrame(take, at, E), c = f && (f.screen || f.face); return c ? VB.smallJpeg(c, w, 0.72) : null; }
      try { var a = await still(t, Math.min(8, t.duration / 3), 320); if (a) { Object.assign(t, (await UI.apiQuiet('take_update', t.id, { thumb: a })).take); if (!P.dead()) P.drawStrip(); } } catch (e) { bad++; console.error(e); }
      try {
        var p = {}, dt = d.text && P.take(d.take);
        if (d.text) {
          await VB.vault.del('thumb:' + P.id);                                   // the big one for YouTube is drawn again when it is needed
          var c = document.createElement('canvas'); c.width = 1280; c.height = 720;
          VB.drawThumb(c.getContext('2d'), 1280, 720, d, dt ? await VB.grabFrame(dt, d.t, E) : null, D.product); p.thumb = VB.smallJpeg(c, 320, 0.75);
        } else if (t.thumb && v.thumb) p.thumb = t.thumb;
        if ((v.screens || []).length) { p.screens = []; for (var q of v.screens) { var sc = E.scenes.filter(function (s) { return s.id === q.scene; })[0], pic = sc && sc.take === t.id ? await still(t, q.t, 480) : null; p.screens.push(pic ? Object.assign({}, q, { pic: pic }) : q); } }
        if (Object.keys(p).length) D.video = Object.assign((await UI.apiQuiet('video_update', P.id, p)).video, { edit: v.edit });
      } catch (e) { bad++; console.error(e); }
      if (bad && !P.dead()) UI.toast('The small pictures of this video could not be made again, so they may still show it. Save the thumbnail again.', 'error');
    }
    async function select(o) {
      var t = theTake(); if (!t) return;
      var s = P.scene(), r = await VB.pickArea({ take: t, t: P.playheadSrc(), from: 0, to: Math.max(0.1, t.duration - 0.05), stay: true, title: 'What should nobody see?', text: 'Move to a moment where all of it is visible, then drag a tight box around it.', ok: 'Cover it everywhere' });
      if (r && !P.dead() && s) await cover(t, [Object.assign({ label: 'Private area' }, r)]);
    }
    async function find() {
      var t = theTake(); if (!t) return;
      var m = UI.modal('<h2>Find private data</h2><p>The app reads the text in your recording, on this computer. It looks for email addresses, keys and passwords, phone numbers and card numbers.</p>' +
        '<label class="ui-field"><span>Names to look for too, with commas between them</span><input type="text" data-names maxlength="300" value="' + esc(names) + '" placeholder="Maya Chen, Acme Ltd"></label>' +
        '<p class="small muted">It can miss small, faint or unusual text. Play the video once before you publish it. The names stay in this browser.</p><div class="ui-row end"><button class="ui-btn ghost" data-close>Cancel</button><button class="ui-btn primary" data-hgo>' + UI.icon('search') + 'Read the recording</button></div>');
      m.el.querySelector('[data-hgo]').onclick = async function () {
        names = m.el.querySelector('[data-names]').value; UI.store.set('hide.names', names); m.close();
        var r = await work(t, 'Reading the recording', function (signal) { return VB.readScreen(P.srcs[t.id], { from: 0, to: t.duration, names: names.split(/[,;\n]/).map(function (x) { return x.trim(); }).filter(Boolean), signal: signal, onProgress: progress }); });
        if (!r || P.dead()) return;
        if (!r.found.length) { UI.toast('Nothing private found in ' + UI.plural(r.looked, 'picture') + '. It can miss small text, so play the video once to be sure.'); return; }
        found(t, r);
      };
    }
    function found(t, r) {
      var m = UI.modal('<h2>' + UI.plural(r.found.length, 'thing') + ' found</h2><p class="muted">Untick what may stay visible. Each one is followed through the whole recording.</p><div class="nd-vbfound">' + r.found.map(function (f, i) {
        return '<label class="ui-check"><input type="checkbox" data-fi="' + i + '" checked><span><b>' + esc(f.text) + '</b><small>' + esc(VB.privateName(f.kind)) + ', first seen at ' + T(f.t) + '</small></span></label>'; }).join('') +
        '</div><p class="small muted">Read in ' + UI.plural(r.looked, 'picture') + '. It can miss small or faint text.</p><div class="ui-row end"><button class="ui-btn ghost" data-close>Cancel</button><button class="ui-btn primary" data-hgo>' + UI.icon('lock') + 'Cover what is ticked</button></div>', { wide: true });
      m.el.querySelector('[data-hgo]').onclick = function () {
        var on = r.found.filter(function (f, i) { return m.el.querySelector('[data-fi="' + i + '"]').checked; }); m.close();
        if (on.length) cover(t, on.map(function (f) { return { x: f.x, y: f.y, w: f.w, h: f.h, t: f.t, kind: f.kind, label: VB.privateName(f.kind) }; }));   // the label never holds the secret itself: it is saved on the server
      };
    }
    function byId(el) { var id = el.closest('[data-hid]').getAttribute('data-hid'); return P.E().hides.filter(function (h) { return h.id === id; })[0]; }
    function goTo(h, at) {   // the scene that shows this moment of the take
      var pl = P.plan(), si = -1, o = -1;
      pl.scenes.forEach(function (s, i) { if (si < 0 && s.type === 'take' && s.sc.take === h.take) { var x = VB.outOf(pl, i, at); if (x >= 0) { si = i; o = x; } } });
      if (si < 0) { UI.toast('That moment is cut out of the video.'); return; }
      P.player().seek(o + 0.02);
    }
    async function point(h, i) {
      var l = h.lost[i], t = P.take(h.take), src = P.srcs[h.take]; if (!t || !src || src.missing) { UI.toast('This take is on another computer: re-link its file first.', 'error'); return; }
      var r = await VB.pickArea({ take: t, t: (l[0] + l[1]) / 2, from: l[0], to: l[1], title: 'Where is it now?', text: 'Move to a moment where all of it is visible, then drag a tight box around it. It is followed from there.', ok: 'Follow it from here' });
      if (!r || P.dead()) return;
      var got = await work(t, 'Following it from here', function (signal) { return VB.follow(src, [Object.assign({ id: h.id }, r)], { from: l[0], to: l[1], signal: signal, onProgress: function (f) { progress(f); } }); });
      if (!got || P.dead()) return;
      var fresh = got[0].path ? got[0] : { path: [[l[0], l[1], r.x, r.y, r.w, r.h]], lost: [[l[0], l[1], 0]] };
      if (!got[0].path) { UI.toast('It can\'t be recognised there. The whole area stays covered.'); return; }
      P.change(function () { var now = P.E().hides.filter(function (x) { return x.id === h.id; })[0]; if (now) VB.mendLost(now, i, fresh); });
      UI.toast(fresh.lost.length ? 'Better, but ' + UI.plural(fresh.lost.length, 'place') + ' still need a look.' : 'Found it again there.', fresh.lost.length ? '' : 'ok');
    }
    function checkBox() {   // Check tab
      var list = VB.toCheck(P.E()), all = P.E().hides.length;
      if (!all) return '<div class="ed-plat"><h4>Private data</h4><p class="small muted" style="margin:0">Is there an email address, a key or a customer\'s name in the picture?</p><div class="ui-row"><button class="ui-btn sm" data-hread>' + UI.icon('search') + 'Look for it</button></div></div>';
      return '<div class="ed-plat"><h4>Private data</h4>' + (list.length ? '<p class="small" style="margin:0">' + UI.plural(list.length, 'place') + ' where a cover lost its target. The whole area is covered there. Have a look before you publish.</p>' +
        P.E().hides.filter(function (h) { return (h.lost || []).some(function (l) { return !l[2]; }); }).map(function (h) { return '<div class="nd-vbitem" data-hid="' + esc(h.id) + '"><b class="small">' + esc(h.label) + '</b>' + lostRows(h) + '</div>'; }).join('')
        : '<p class="small" style="margin:0">' + UI.plural(all, 'cover') + ' in place, nothing left to check. Play the video once to be sure.</p>') + '</div>';
    }

    /* ---------------- one sentence again */
    function lines(s) {
      var list = s.fixes || []; if (!list.length) return '';
      return '<div class="nd-vblines"><h4>New lines</h4>' + list.map(function (f, i) {
        return '<div class="nd-vbitem" data-fix="' + i + '"><p>' + esc(f.text) + '</p><div class="ui-row"><button class="ui-btn sm" data-fplay>' + UI.icon('play') + 'Play</button><select data-fshow aria-label="The picture while this line is said">' + SHOWS.map(function (o) { return '<option value="' + o[0] + '"' + (f.show === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
          '<button class="ui-btn sm ghost" data-fdel>Back to the old line</button></div></div>'; }).join('') + '</div>';
    }
    var SHOWS = [['keep', 'Same picture'], ['zoom', 'Slow zoom'], ['still', 'Picture stands still']];
    function say(wsel) {
      var t = theTake(), s = P.scene(); if (!t) return;
      var ws = VB.wordsOf(t), a = VB.sentenceAt(ws, wsel.a), b = VB.sentenceAt(ws, wsel.b), i = a.i, j = b.j, slot = VB.slotOf(ws, i, j, s['in'], s.out), src = P.srcs[t.id];
      if (slot[1] - slot[0] < 0.2) { UI.toast('That line is outside this scene.'); return; }
      P.player().pause();
      var old = ws.slice(i, j + 1).map(function (w) { return w[2]; }).join(' '), mic = null, raf = 0, line = null, heard = null, ac = null, phase = 'ready', closed = false, busy = false;
      var m = UI.modal('<h2>Say it again</h2><p class="muted">Only this line changes. Your new voice gets the loudness and the room of the recording around it.</p><blockquote class="ed-hook">' + esc(old) + '</blockquote>' +
        '<label class="ui-field"><span>The new line, for the captions</span><textarea data-txt rows="2" maxlength="400">' + esc(old) + '</textarea></label><div class="nd-vbsay" data-say></div>', { wide: true, onclose: function () { closed = true; cancelAnimationFrame(raf); if (mic) mic.cancel(); if (ac) ac.close(); } });
      var box = m.el.querySelector('[data-say]');
      function draw(err) {
        box.innerHTML = phase === 'rec' ? '<div class="ui-row"><button class="ui-btn primary" data-stop>' + UI.icon('stop') + 'Stop</button><div class="vb-meter" style="flex:1"><i data-lv></i></div><span class="small">Old line: ' + (slot[1] - slot[0]).toFixed(1) + ' s</span></div>'
          : phase === 'work' ? '<p class="small" role="status">Matching your voice to the recording…</p>'
          : phase === 'done' ? '<p class="small" role="status">' + line.len.toFixed(1) + ' s instead of ' + (slot[1] - slot[0]).toFixed(1) + ' s. ' + fit() + (line.room ? '' : ' There was no quiet moment to take the room from, so listen to it once.') + '</p><div class="ui-row"><button class="ui-btn" data-hear>' + UI.icon('play') + 'Hear it in place</button>' +
            '<label class="ui-row small">Picture <select data-show>' + SHOWS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === show ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label></div>' +
            '<div class="ui-row end"><button class="ui-btn ghost" data-rec>' + UI.icon('refresh') + 'Say it once more</button><button class="ui-btn primary" data-use>' + UI.icon('check') + 'Use it</button></div>'
          : (err ? '<div class="ui-error">' + esc(err) + '</div>' : '') + '<div class="ui-row end"><button class="ui-btn ghost" data-close>Cancel</button><button class="ui-btn primary" data-rec><i class="rec-dot"></i>Record the line</button></div>';
      }
      var show = 'keep';
      function fit() { var k = (slot[1] - slot[0]) / line.len; return show === 'still' ? 'The picture stands still while you talk.' : k > 1.02 ? 'The picture runs ' + Math.round((k - 1) * 100) + '% faster there.' : k < 0.98 ? 'The picture runs ' + Math.round((1 - k) * 100) + '% slower there.' : 'It fits as it is.'; }
      box.addEventListener('change', function (e) { if (e.target.matches('[data-show]')) { show = e.target.value; draw(); } });
      box.addEventListener('click', async function (e) {
        if (busy) return;
        if (e.target.closest('[data-rec]')) {
          busy = true;
          try { mic = await VB.micLine(UI.store.get('rec', {}).micId); } catch (x) { busy = false; phase = 'ready'; draw(x.name === 'NotFoundError' || x.name === 'OverconstrainedError' ? 'No microphone was found.' : x.name === 'NotAllowedError' ? 'The browser blocked the microphone. Allow it in the address bar, then try again.' : 'The microphone didn\'t start: ' + x.message); return; }
          busy = false; if (closed) { mic.cancel(); return; }
          phase = 'rec'; draw();
          (function lv() { var el = box.querySelector('[data-lv]'); if (!el || phase !== 'rec') return; el.style.width = Math.round(mic.level() * 100) + '%'; raf = requestAnimationFrame(lv); })();
        } else if (e.target.closest('[data-stop]')) {
          phase = 'work'; draw(); var rec = mic; mic = null;
          try {
            var pcm = await rec.stop(); line = await VB.makeLine(pcm, { src: src, an: P.envs[t.id], words: ws, a: slot[0], b: slot[1] });
            var k = (slot[1] - slot[0]) / line.len; show = k < 0.6 || k > 1.8 ? 'still' : 'keep'; phase = 'done'; if (!closed) draw();
          } catch (x) { console.warn(x); phase = 'ready'; if (!closed) draw(x.message); }
        } else if (e.target.closest('[data-hear]')) {   // a second before, the line, a second after
          busy = true;
          try {
            if (ac) ac.close(); ac = new AudioContext({ sampleRate: 48000 });
            var q0 = Math.max(0, slot[0] - 1.5), hasSound = t.sample || (t.main && t.main.audio), before = hasSound ? await VB.takeSound(src, q0, slot[0]) : new Float32Array(0), after = hasSound ? await VB.takeSound(src, slot[1], Math.min(t.duration, slot[1] + 1.5)) : new Float32Array(0);
            var at = ac.currentTime + 0.05; [before, line.pcm, after].forEach(function (x) { if (!x.length) return; var b = ac.createBuffer(1, x.length, 48000), n = ac.createBufferSource(); b.copyToChannel(x, 0); n.buffer = b; n.connect(ac.destination); n.start(at); at += x.length / 48000; });
          } catch (x) { UI.toast(x.message, 'error'); } busy = false;
        } else if (e.target.closest('[data-use]')) {
          busy = true; var text = m.el.querySelector('[data-txt]').value.trim() || old;
          try { heard = await VB.keepLine(t.key, line, text, slot[0], slot[1], show); }
          catch (x) { busy = false; UI.toast(x.name === 'QuotaExceededError' ? 'No room left in this browser for the new line. Delete old recordings first.' : 'Couldn\'t keep the new line: ' + x.message, 'error'); return; }
          var sid = s.id; m.close();
          P.change(function () {
            var now = P.E().scenes.filter(function (x) { return x.id === sid; })[0]; if (!now) return;
            now.fixes = (now.fixes || []).filter(function (f) { return f.b <= slot[0] + 0.01 || f.a >= slot[1] - 0.01; }).concat([heard]).sort(function (x, y) { return x.a - y.a; });
            var nk = []; (now.cuts || []).forEach(function (c) { if (c[1] <= slot[0] || c[0] >= slot[1]) nk.push(c); else { if (c[0] < slot[0]) nk.push([c[0], slot[0]]); if (c[1] > slot[1]) nk.push([slot[1], c[1]]); } }); now.cuts = VB.mergeCuts(nk, now['in'], now.out);
          });
          P.drawPane(); P.seekSrc(Math.max(s['in'], slot[0] - 0.8)); UI.toast('The new line is in. Ctrl+Z brings the old one back.', 'ok');
        }
      });
      draw();
    }

    /* ---------------- clean up: everything that could go, in one list */
    function cleanPane(s, t, ws) {
      var o = opts(), head = '<div class="nd-vbclean" data-cleanbox><div class="ui-row between"><h4 style="margin:0">Clean up</h4>' + (clean && clean.sid === s.id ? '<button class="ui-btn sm ghost" data-cclose aria-label="Close the list">✕</button>' : '') + '</div>';
      if (!clean || clean.sid !== s.id) return head + '<p class="small muted" style="margin:0">Finds long pauses, fillers and lines you said again. While recording, say “' + esc(o.word) + '” on its own after a slip: the try before it goes.</p><div class="ui-row"><button class="ui-btn sm primary" data-cfind>' + UI.icon('scissors') + 'Find what can go</button></div></div>';
      var it = clean.items, on = it.filter(function (x) { return x.on; }), secs = on.reduce(function (n, x) { return n + x.b - x.a; }, 0), big = it.filter(function (x) { return /again|oops|repeat/.test(x.kind); }), fill = it.filter(function (x) { return x.kind === 'filler'; }), pause = it.filter(function (x) { return x.kind === 'pause'; });
      function row(x) {
        var n = it.indexOf(x); return '<div class="ed-rtrow"><label class="ui-check"><input type="checkbox" data-ci="' + n + '"' + (x.on ? ' checked' : '') + '><span>' + (x.text ? '<s>' + esc(x.text.length > 120 ? x.text.slice(0, 118) + '…' : x.text) + '</s>' : (x.b - x.a).toFixed(1) + ' s of silence') +
          '<small>' + KIND[x.kind] + ', ' + T(x.a, true) + (x.keeps ? ', keeps “' + esc(x.keeps) + '…”' : '') + (x.sure ? '' : '. Not sure where the try before it starts, so listen first.') + '</small></span></label><button class="ui-btn sm ghost" data-cplay="' + n + '" aria-label="Hear it with this cut">' + UI.icon('play') + '</button></div>';
      }
      function group(k, name, list) { return !list.length ? '' : '<details data-cg="' + k + '"' + (open[k] ? ' open' : '') + '><summary><label class="ui-check"><input type="checkbox" data-call="' + k + '"' + (list.every(function (x) { return x.on; }) ? ' checked' : '') + '><span>' + name + ', ' + list.reduce(function (n, x) { return n + x.b - x.a; }, 0).toFixed(1) + ' s</span></label></summary>' + list.map(row).join('') + '</details>'; }
      return head + '<div class="ed-2"><label class="ui-field"><span>Word that throws a try away</span><input type="text" data-cword maxlength="30" list="nd-vbwords" value="' + esc(o.word) + '"><datalist id="nd-vbwords">' + VB.AGAIN_WORDS.map(function (w) { return '<option value="' + w + '">'; }).join('') + '</datalist></label>' +
        '<label class="ui-field"><span>Pauses longer than <b data-gapv>' + o.gap.toFixed(1) + '</b> s</span><input type="range" min="0.4" max="2.5" step="0.1" data-gap data-cgap value="' + o.gap + '"></label></div>' +
        (it.length ? big.map(row).join('') + group('filler', UI.plural(fill.length, 'filler word'), fill) + group('pause', UI.plural(pause.length, 'long pause'), pause) +
          '<div class="ui-row"><button class="ui-btn sm primary" data-ccut' + (on.length ? '' : ' disabled') + '>' + UI.icon('scissors') + 'Cut ' + (on.length ? on.length + ', ' + secs.toFixed(1) + ' s' : 'nothing') + '</button><span class="small muted">Ctrl+Z brings it back. A cut on the track can be restored alone.</span></div>'
          : '<p class="small muted" style="margin:0">Nothing left to cut' + (ws.length ? '' : '. Write captions first to find fillers and lines you said again') + '.</p>') + '</div>';
    }
    function opts() { return { word: UI.store.get('ed.again', 'again') || 'again', gap: UI.store.get('ed.gap', 0.8) }; }
    async function findClean() {
      var s = P.scene(), t = theTake(); if (!t) return;
      var an = P.envs[t.id]; if (!an) { try { an = P.envs[t.id] = (await VB.analyze(P.srcs[t.id])) || { none: true }; } catch (e) { UI.toast('Couldn\'t read the sound of this take: ' + e.message, 'error'); return; } }
      if (P.dead()) return;
      var was = clean && clean.sid === s.id ? clean.items : [];
      clean = { sid: s.id, items: VB.cleanPlan(t, an.none ? null : an, s, opts()).map(function (x) { var o = was.filter(function (y) { return y.kind === x.kind && Math.abs(y.a - x.a) < 0.02; })[0]; x.on = o ? o.on : x.sure; return x; }) };
      P.tab('words'); P.drawPane(); var b = P.q('[data-cleanbox]'); if (b) b.scrollIntoView({ block: 'nearest' });
    }
    /* Plays a second before and after a cut, as it would be. The edit itself doesn't change. */
    function hearCut(x) {
      var s = JSON.parse(JSON.stringify(P.scene())), pl = P.player(), back = pl.o; clearTimeout(pre);
      s.cuts = VB.mergeCuts((s.cuts || []).concat([[x.a, x.b]]), s['in'], s.out);
      var tmp = VB.plan(Object.assign({}, P.E(), { scenes: [s], frames: [] }), P.D().takes, P.srcs), o = VB.outOf(tmp, 0, Math.max(s['in'], x.a - 0.02)); if (o < 0) o = 0;
      pl.pause(); pl.setPlan(tmp, true); pl.seek(Math.max(0, o - 1.5)).then(function () { if (!P.dead()) pl.play(); });
      pre = setTimeout(function () { if (P.dead()) return; pl.pause(); pl.setPlan(P.plan(), true); pl.seek(back); }, 3400);
    }

    /* ---------------- events */
    function click(t) {
      var b, h;
      if (t.closest('[data-hstop]')) { if (job) job.signal.aborted = true; return true; }
      if (t.closest('[data-hpick]')) { select(); return true; }
      if (t.closest('[data-hread]')) { find(); return true; }
      if (t.closest('[data-hdel]')) { h = byId(t); P.change(function () { var e = P.E(); e.hides = e.hides.filter(function (x) { return x.id !== h.id; }); }); UI.toast('Visible again in this video.'); return true; }
      if (t.closest('[data-hgo]')) { h = byId(t); goTo(h, h.path && h.path.length ? h.path.reduce(function (m, r) { return Math.abs(r[0] - h.t) < Math.abs(m - h.t) ? Math.max(r[0], Math.min(r[1], h.t)) : m; }, h.path[0][0]) : Math.max(h.s, h.t)); return true; }
      if ((b = t.closest('[data-lost]'))) {
        h = byId(t); var i = +b.getAttribute('data-lost');
        if (t.closest('[data-lgo]')) goTo(h, (h.lost[i][0] + h.lost[i][1]) / 2);
        else if (t.closest('[data-lpoint]')) point(h, i);
        else if (t.closest('[data-lclear], [data-lkeep]')) P.change(function () { VB.answerLost(P.E().hides.filter(function (x) { return x.id === h.id; })[0], i, t.closest('[data-lclear]') ? 'clear' : 'keep'); });
        return true;
      }
      if ((b = t.closest('[data-fix]'))) {
        var n = +b.getAttribute('data-fix'), f = P.scene().fixes[n];
        if (t.closest('[data-fplay]')) { P.seekSrc(Math.max(P.scene()['in'], f.a - 1)); P.player().play(); }
        else if (t.closest('[data-fdel]')) P.change(function () { P.scene().fixes.splice(n, 1); });
        return true;
      }
      if (t.closest('[data-cfind], [data-clean]')) { findClean(); return true; }
      if (t.closest('[data-cclose]')) { clean = null; P.drawPane(); return true; }
      if ((b = t.closest('[data-cplay]'))) { hearCut(clean.items[+b.getAttribute('data-cplay')]); return true; }
      if (t.closest('[data-ccut]')) {
        var on = clean.items.filter(function (x) { return x.on; }), sid = clean.sid; clean.items = clean.items.filter(function (x) { return !x.on; });
        P.change(function () { var s = P.E().scenes.filter(function (x) { return x.id === sid; })[0]; if (s) s.cuts = VB.mergeCuts((s.cuts || []).concat(on.map(function (x) { return [x.a, x.b]; })), s['in'], s.out); });
        UI.toast('Cut ' + UI.plural(on.length, 'part') + ', ' + on.reduce(function (n, x) { return n + x.b - x.a; }, 0).toFixed(1) + ' s.', 'ok'); return true;
      }
      return false;
    }
    function changed(t) {
      if (t.matches('[data-hlabel]')) { var h = byId(t), v = t.value.trim(); P.change(function () { P.E().hides.filter(function (x) { return x.id === h.id; })[0].label = v || 'Private area'; }, { light: true }); return true; }
      if (t.matches('[data-fshow]')) { var n = +t.closest('[data-fix]').getAttribute('data-fix'); P.change(function () { P.scene().fixes[n].show = t.value; }); return true; }
      if (t.matches('[data-ci]')) { clean.items[+t.getAttribute('data-ci')].on = t.checked; P.drawPane(); return true; }
      if (t.matches('[data-call]')) { var k = t.getAttribute('data-call'); clean.items.forEach(function (x) { if (x.kind === k) x.on = t.checked; }); P.drawPane(); return true; }
      if (t.matches('[data-cword]')) { UI.store.set('ed.again', t.value.trim().slice(0, 30) || 'again'); findClean(); return true; }
      if (t.matches('[data-cgap]')) { findClean(); return true; }
      return false;
    }
    P.view.addEventListener('toggle', function (e) { var g = e.target.getAttribute && e.target.getAttribute('data-cg'); if (g) open[g] = e.target.open; }, true);
    return { hide: hidePane, check: checkBox, clean: cleanPane, lines: lines, say: say, find: find, select: select, click: click, change: changed, cover: cover, busy: function () { return !!job; },
      stop: function () { clearTimeout(pre); if (job) job.signal.aborted = true; }, reset: function () { clean = null; } };
  };
})();
