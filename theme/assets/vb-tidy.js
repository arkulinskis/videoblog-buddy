/* vb-tidy.js (New Dawn, round 2): cleaning up what was said, and chapters from it. Rules only, in this browser.
     VB.cleanPlan(take, an, sc, o)   everything that could go from a scene, as one list to look at first:
                                     [{kind: 'again' | 'oops' | 'repeat' | 'filler' | 'pause', a, b (seconds), text, keeps, sure}]
                                     o: {word: 'again', gap: 0.8 (pauses, 0 = leave them), fillers, retakes}
     VB.againCuts(words, word, a, b) the spoken command: the word said alone, between two pauses, throws away the try before it
     VB.draftChapters(plan, o)       [{s: scene id, t: take second or null, label}] from cards, markers and what is said; labels are the
                                     maker's own words, never made up
     VB.chapterTimes(plan, list)     [{t, label, gone}] in the finished video, whatever was cut since
     VB.checkChapters(times, dur)    YouTube's rules: [[level, text]] */
(function () {
  'use strict';
  var VB = window.VB, END = /[.?!…]["')\]]*$/;
  function toks(ws) { return ws.map(function (w) { return VB.plainWord(w[2]); }).filter(function (x) { return x && VB.FILLERS.indexOf(x) < 0; }); }
  function say(ws) { return ws.map(function (w) { return w[2]; }).join(' '); }

  /* ------------------------------------------------------------------ "again" */
  VB.AGAIN_WORDS = ['again', 'encore', 'retake', 'on recommence'];
  function alike(p, q) {
    var k = 0; while (k < p.length && k < q.length && p[k] === q[k]) k++;
    if (k >= 3 || (k >= 2 && (k === p.length || k === q.length))) return true;
    if (p.length < 3 || q.length < 3) return false;
    var has = {}, hit = 0; q.forEach(function (w) { has[w] = 1; }); p.forEach(function (w) { if (has[w]) hit++; });
    return p[0] === q[0] && hit / p.length >= 0.6 || hit / p.length >= 0.75;
  }
  /* -> [{a, b (word indexes to cut), kept, sure}]. Not a command: "once again", "and again" or any other "again" in a sentence. */
  VB.againCuts = function (words, word, a, b) {
    var want = String(word || 'again').split(/\s+/).map(VB.plainWord).filter(Boolean), out = [], n = want.length; if (!n) return out;
    function gap(i) { return i <= 0 || i >= words.length ? 9 : words[i][0] - words[i - 1][1]; }   // silence before word i
    for (var i = 0; i + n <= words.length; i++) {
      if (words[i][0] < a - 0.01 || words[i + n - 1][1] > b + 0.01) continue;
      if (!want.every(function (w, k) { return VB.plainWord(words[i + k][2]) === w; })) continue;
      var e = i + n - 1, before = gap(i), after = gap(e + 1), stop = i > 0 && END.test(words[i - 1][2]), own = END.test(words[e][2]);
      if (!(before >= 0.3 || (stop && before >= 0.12)) || !(after >= 0.3 || (own && after >= 0.12))) continue;
      if (i === 0 || e === words.length - 1) continue;                        // nothing before it, or nothing said after it
      /* the new try: up to its first stop; the old one starts where the same words were said */
      var j = e + 1, z = j; while (z < words.length - 1 && !END.test(words[z][2]) && gap(z + 1) < 0.7 && z - j < 24) z++;
      var next = toks(words.slice(j, z + 1)), start = -1, x = i - 1, back = out.length ? out[out.length - 1].kept : 0;
      while (x >= 0 && words[i][0] - words[x][0] < 40 && words[x][0] >= a - 0.01) {
        if (x === back || gap(x) >= 0.45 || END.test(words[x - 1][2])) { if (alike(toks(words.slice(x, i)).slice(0, Math.max(4, next.length)), next)) { start = x; break; } }
        if (x === back) break; x--;
      }
      var sure = start >= 0;
      if (!sure) { start = i - 1; while (start > back && gap(start) < 0.9 && !END.test(words[start - 1][2]) && words[start - 1][0] >= a - 0.01) start--; }
      out.push({ a: start, b: e, kept: j, sure: sure, why: 'again' });
      i = e;
    }
    return out;
  };

  /* ------------------------------------------------------------------ everything that could go */
  VB.cleanPlan = function (take, an, sc, o) {
    o = o || {}; var ws = VB.wordsOf(take), out = [], a = sc['in'], b = sc.out, done = VB.mergeCuts(sc.cuts || [], a, b);
    function cut(kind, i, j, kept, sure) {
      var r = VB.wordCut(ws, i, j); if (kept != null && ws[kept]) r[1] = +Math.max(r[1], Math.min(ws[kept][0] - 0.12, b)).toFixed(2);   // up to just before the good try
      out.push({ kind: kind, a: Math.max(a, r[0]), b: Math.min(b, r[1]), text: say(ws.slice(i, j + 1)), keeps: kept != null ? say(ws.slice(kept, kept + 8)) : '', sure: sure !== false });
    }
    if (o.retakes !== false && ws.length) {
      var again = VB.againCuts(ws, o.word, a, b);
      again.forEach(function (f) { cut('again', f.a, f.b, f.kept, f.sure); });
      VB.findRetakes(ws, take.markers, a, b).forEach(function (f) { if (!again.some(function (g) { return f.a <= g.b && f.b >= g.a && (g.sure || f.why === 'oops') ; })) cut(f.why === 'oops' ? 'oops' : 'repeat', f.a, f.b, f.kept); });
    }
    if (o.fillers !== false) ws.forEach(function (w, i) { if (VB.isFiller(w[2])) VB.fillerCuts(ws.slice(Math.max(0, i - 1), i + 2), a, b).slice(0, 2).forEach(function (c) { if (c[0] <= w[0] && c[1] >= w[1] - 0.01) out.push({ kind: 'filler', a: c[0], b: c[1], text: w[2], keeps: '', sure: true }); }); });
    if (o.gap && an) VB.silences(an, a, b, { minGap: o.gap }).forEach(function (c) { out.push({ kind: 'pause', a: c[0], b: c[1], text: '', keeps: '', sure: true }); });
    function inside(x, list) { return list.some(function (c) { return x.a >= c[0] - 0.06 && x.b <= c[1] + 0.06; }); }
    var fixes = sc.fixes || [];
    out = out.filter(function (x) { return x.b - x.a >= 0.05 && !inside(x, done) && !fixes.some(function (f) { return x.a < f.b && x.b > f.a; }); });
    var big = out.filter(function (x) { return x.sure && /again|oops|repeat/.test(x.kind); }).map(function (x) { return [x.a, x.b]; });
    return out.filter(function (x) { return !(x.kind === 'filler' || x.kind === 'pause') || !inside(x, big); }).sort(function (x, y) { return x.a - y.a; });
  };

  /* ------------------------------------------------------------------ chapters */
  var OPEN = /^(?:(?:so|ok|okay|alright|all right|right|well|and|but|now|then|next|also|first|second|third|finally|first of all|after that|great|good|perfect|cool|um|uh|alors|donc|bon|ensuite|puis|maintenant|enfin|d'abord|et|voilà)[,.!]?\s+)+/i;
  var LEAD = /^(?:let's|let us|let me|we're going to|we are going to|i'm going to|i am going to|i'll|we'll|i will|we will|you can|we can|i want to|i can|here (?:is|are|you see|we have)|this is|there is|it's|on va|je vais|nous allons|vous pouvez|voici|c'est)\s+(?:(?:look at|see|show you|talk about|take a look at|have a look at|start with|start by|go to|regarder|voir|vous montrer)\s+)?/i;
  var CUE = /^(?:(?:so|ok|okay|alright|and|bon|alors)[, ]+)?(?:first|second|third|next|now|then|finally|after that|let's|let me|step (?:one|two|three|four|five|\d)|the (?:problem|result|first|second|third|next|last)|here's|here is|to (?:start|finish|sum)|d'abord|ensuite|maintenant|enfin|pour (?:commencer|finir)|étape|passons|voici|le (?:problème|résultat))\b/i;
  var SMALL = 'a an the of to in on for and or with your my our is are it that this so at by from le la les un une des de du et ou à en pour avec'.split(' ');
  VB.chapterName = function (text) {
    var t = String(text).replace(/\s+/g, ' ').trim(), was;
    do { was = t; t = t.replace(OPEN, '').replace(LEAD, ''); } while (t !== was);
    if (t.split(' ').length < 2) t = String(text).trim();
    var out = [], ws = t.split(' ');
    for (var i = 0; i < ws.length && out.length < 7; i++) { if (out.length >= 3 && /^(and|so|because|which|where|when|but|et|donc|parce|qui|mais)$/i.test(ws[i])) break; out.push(ws[i]); if (out.length >= 2 && /[,.;:!?]$/.test(ws[i])) break; }
    while (out.length > 2 && SMALL.indexOf(out[out.length - 1].toLowerCase()) >= 0) out.pop();
    t = out.join(' ').replace(/[,.;:!?\s]+$/, ''); return (t.charAt(0).toUpperCase() + t.slice(1)).slice(0, 80);
  };
  function sentences(plan) {
    var out = [];
    plan.scenes.forEach(function (s, si) {
      if (s.type !== 'take' || !s.words || s.sc.mute) return;
      var cur = null;
      s.words.forEach(function (w, i) {
        var p = s.words[i - 1];
        if (!cur || END.test(p[2]) || w[0] - p[1] > 0.8) { cur = { si: si, s: s.sc.id, t: w[0], o: VB.outOf(plan, si, w[0]), ws: [], gap: p ? w[0] - p[1] : 9, first: !p }; out.push(cur); }
        cur.ws.push(w);
      });
    });
    return out.filter(function (x) { return x.o >= 0; }).map(function (x) { x.text = say(x.ws); x.k = toks(x.ws).filter(function (w) { return w.length > 3; }); return x; });
  }
  VB.draftChapters = function (plan) {
    var list = [], dur = plan.outDur, room = Math.max(10, dur / 14);
    function add(c, need) { if (list.some(function (x) { return Math.abs(x.o - c.o) < need; }) || (c.o > 0.01 && dur - c.o < 10)) return false; list.push(c); return true; }
    plan.scenes.forEach(function (s, si) {                                     // what the maker named themselves
      if (s.type === 'card') { if (['subscribe', 'endscreen'].indexOf(s.sc.style) < 0 && s.sc.title) add({ s: s.sc.id, t: null, o: s.start, label: s.sc.title }, 10); return; }
      (s.take.markers || []).filter(function (m) { return m[1] === 'chapter'; }).forEach(function (m) { var o = VB.outOf(plan, si, m[0]); if (o >= 0) add({ s: s.sc.id, t: m[0], o: o, label: m[2] || 'Chapter' }, 10); });
    });
    var said = sentences(plan), want = Math.max(3, Math.min(12, Math.round(dur / 35)));
    said.forEach(function (x, i) {
      var before = [].concat.apply([], said.slice(Math.max(0, i - 4), i).map(function (y) { return y.k; })), after = [].concat.apply([], said.slice(i, i + 4).map(function (y) { return y.k; }));
      var shared = after.filter(function (w) { return before.indexOf(w) >= 0; }).length;
      x.score = (CUE.test(x.text) ? 3 : 0) + (x.first ? 2.5 : 0) + (x.gap > 1 ? 1 : 0) + (before.length && after.length ? 1.5 * (1 - shared / after.length) : 0) + (x.ws.length < 3 ? -3 : 0);
    });
    said.slice().sort(function (x, y) { return y.score - x.score; }).forEach(function (x) {
      if (list.length >= want || (x.score < 1.5 && list.length >= 3)) return;
      add({ s: x.s, t: +x.t.toFixed(2), o: x.o, label: VB.chapterName(x.text) }, list.length < 3 ? 10 : room);
    });
    list.sort(function (x, y) { return x.o - y.o; });
    /* the first one is at 0:00: whatever is said or shown first */
    if (list.length && list[0].o > 0.01) { if (list[0].o < 10) list[0].zero = true; else { var f = plan.scenes[0], h = said.filter(function (x) { return x.o < list[0].o; })[0]; list.unshift({ s: f.sc.id, t: f.type === 'card' ? null : f.segs[0].a, o: 0, label: f.type === 'card' && f.sc.title ? f.sc.title : h ? VB.chapterName(h.text) : 'Intro' }); } }
    return list.map(function (c) { return { s: c.s, t: c.t, label: c.label.slice(0, 80) }; });
  };
  VB.chapterTimes = function (plan, list) {
    var out = (list || []).map(function (c, i) {
      var si = plan.scenes.findIndex(function (s) { return s.sc.id === c.s; }), s = plan.scenes[si], o = -1;
      if (s) { if (c.t == null || s.type === 'card') o = s.start; else { o = VB.outOf(plan, si, c.t); if (o < 0) { var g = s.segs.filter(function (x) { return x.a >= c.t; })[0]; o = g ? s.start + g.o : -1; } } }
      return { t: o, label: c.label, gone: o < 0, i: i };
    });
    out.sort(function (a, b) { return (a.gone ? 1e9 : a.t) - (b.gone ? 1e9 : b.t); });
    if (out.length && !out[0].gone && out[0].t < 10) out[0].t = 0;             // YouTube wants 0:00: the first chapter also covers the seconds before it
    return out;
  };
  VB.checkChapters = function (times, dur) {
    var out = [], ok = times.filter(function (c) { return !c.gone; });
    if (!ok.length) return [['bad', 'No chapters yet.']];
    if (Math.floor(ok[0].t) !== 0) out.push(['bad', 'The first chapter has to start at 0:00. Yours starts at ' + VB.fmtTime(ok[0].t) + '.']);
    if (ok.length < 3) out.push(['bad', 'YouTube shows chapters from three on. You have ' + ok.length + '.']);
    ok.forEach(function (c, i) {
      var end = i + 1 < ok.length ? Math.floor(ok[i + 1].t) : dur, len = end - Math.floor(c.t);
      if (len < 10) out.push(['bad', '“' + (c.label || 'No name') + '” lasts ' + Math.max(0, Math.round(len)) + ' s. Every chapter needs at least 10 s.']);
      if (!String(c.label || '').trim()) out.push(['bad', 'The chapter at ' + VB.fmtTime(c.t) + ' has no name.']);
    });
    times.forEach(function (c) { if (c.gone) out.push(['warn', '“' + c.label + '” points at a part that is no longer in the edit, so it is left out.']); });
    if (!out.some(function (x) { return x[0] === 'bad'; })) out.unshift(['good', 'These chapters follow YouTube\'s rules: from 0:00, three or more, 10 s or longer.']);
    return out;
  };
  VB.chapterLines = function (times) { return times.filter(function (c) { return !c.gone && c.label; }).map(function (c) { return VB.fmtTime(c.t) + ' ' + c.label; }).join('\n'); };
  /* Two sentences the maker really said, for the top of the description */
  VB.saidSummary = function (plan) {
    var said = sentences(plan).filter(function (x) { return x.ws.length >= 6 && x.ws.length <= 34 && END.test(x.text) && !/^(hi|hey|hello|welcome|bonjour|salut|thanks|thank you|merci)\b/i.test(x.text); });
    if (!said.length) return '';
    var top = said.slice(0, 5).sort(function (a, b) { return b.k.length / b.ws.length - a.k.length / a.ws.length; })[0], end = said.filter(function (x) { return x.o > top.o && x !== top; }).sort(function (a, b) { return b.k.length - a.k.length; })[0];
    return [top, end].filter(Boolean).map(function (x) { var t = x.text.replace(OPEN, ''); return t.charAt(0).toUpperCase() + t.slice(1); }).join(' ');
  };
})();
