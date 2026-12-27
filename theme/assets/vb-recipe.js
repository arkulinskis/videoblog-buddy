/* vb-recipe.js (New Dawn, round 2): the app demo recipe, and a teleprompter that listens.
     VB.recipeStart(product)          a new recipe {parts: [{k, title, say, show, secs}]}: the problem, three steps, the result
     VB.recipeScript(recipe)          the recipe as a script (for the teleprompter page and captions from the script)
     VB.recipeDialog(o)               o: {recipe, product, save(recipe) -> Promise}: fill in or change the parts
     VB.RecipeRun(parts)              which part is being recorded, and every try of it as [part, from, to] in take seconds
     VB.recipeEdit(o)                 o: {video, take, runs, parts, product, handle} -> the edit: the last try of every part, cut and in order
     VB.voiceEar(level)               for VB.Prompter.setEar: rolls while somebody talks, waits in the pauses, follows the pace
     VB.wordEar(prompter, o)          follows the words themselves (the browser's speech recognition)
     VB.listenTo(prompter, mode, o)   'off' | 'voice' | 'words' -> Promise<the mode that is on>; asks before any sound leaves the computer
     VB.placeIn(tokens, heard, at)    where in the script we are */
(function () {
  'use strict';
  var VB = window.VB, UI = window.UI, esc = UI.esc, clamp = VB.clamp;

  /* ------------------------------------------------------------------ the recipe */
  VB.RECIPE = [
    { k: 'problem', title: 'The problem', ask: 'What is slow or annoying without your app? One real situation.', show: 'The old way, or an empty screen', secs: 12 },
    { k: 'step1', title: 'Step 1', ask: 'The first thing somebody does in your app.', show: 'The first screen', secs: 15 },
    { k: 'step2', title: 'Step 2', ask: 'The part your app does for them.', show: 'The main screen while it works', secs: 15 },
    { k: 'step3', title: 'Step 3', ask: 'The last thing they do.', show: 'The last click', secs: 15 },
    { k: 'result', title: 'The result', ask: 'What they have now, and where to try it.', show: 'The finished thing', secs: 12 }];
  VB.recipeAsk = function (k) { return VB.RECIPE.filter(function (p) { return p.k === k; })[0] || { ask: '', show: '', title: '', secs: 15 }; };
  VB.recipeStart = function (product) {
    var feats = String((product && product.features) || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);   // the maker's own feature list names the steps
    return { parts: VB.RECIPE.map(function (p, i) { return { k: p.k, title: i > 0 && i < 4 && feats[i - 1] ? feats[i - 1].slice(0, 60) : p.title, say: '', show: '', secs: p.secs }; }) };
  };
  VB.recipeParts = function (r) { return (r && r.parts) || []; };
  VB.recipeScript = function (r) {
    return VB.recipeParts(r).map(function (p) { return '# ' + p.title + '\n' + (p.show ? '[SHOW: ' + p.show + ']\n' : '') + (p.say || ''); }).join('\n\n').trim();
  };
  VB.recipeDialog = function (o) {
    var r = JSON.parse(JSON.stringify(VB.recipeParts(o.recipe).length ? o.recipe : VB.recipeStart(o.product)));
    function words(t) { return String(t || '').split(/\s+/).filter(Boolean).length; }
    function sum() { return r.parts.reduce(function (n, p) { return n + (+p.secs || 0); }, 0); }
    function est(p) { var w = words(p.say), s = Math.round(w / 2.5); return !w ? '' : s > p.secs * 1.25 ? 'About ' + s + ' s to say. Too long for ' + p.secs + ' s.' : 'About ' + s + ' s to say.'; }
    var m = UI.modal('<h2>App demo recipe</h2><p class="muted">One problem, three steps, one result. You record part by part, and the parts land in a cut video.</p>' +
      '<div class="nd-vbrcp">' + r.parts.map(function (p, i) {
        var a = VB.recipeAsk(p.k);
        return '<fieldset data-rp="' + i + '"><legend class="sr-only">' + esc(p.title) + '</legend><div class="top"><input type="text" data-rk="title" maxlength="60" value="' + esc(p.title) + '" aria-label="Name of part ' + (i + 1) + '">' +
          '<label><input type="number" data-rk="secs" min="3" max="180" value="' + p.secs + '" aria-label="Seconds for part ' + (i + 1) + '"> s</label></div>' +
          '<textarea data-rk="say" rows="2" maxlength="600" aria-label="What you say in part ' + (i + 1) + '" placeholder="' + esc(a.ask) + '">' + esc(p.say) + '</textarea>' +
          '<input type="text" data-rk="show" maxlength="140" value="' + esc(p.show) + '" aria-label="What is on the screen in part ' + (i + 1) + '" placeholder="On screen: ' + esc(a.show) + '"><small data-rest>' + est(p) + '</small></fieldset>';
      }).join('') + '</div><div class="ui-row between" style="margin-top:12px"><b data-rsum></b><span class="ui-row"><button class="ui-btn ghost" data-close>Cancel</button><button class="ui-btn primary" data-rsave>' + UI.icon('check') + 'Use this recipe</button></span></div>', { wide: true });
    function total() { m.el.querySelector('[data-rsum]').textContent = 'About ' + VB.fmtTime(sum()) + ' in all'; }
    total();
    m.el.addEventListener('input', function (e) {
      var k = e.target.getAttribute('data-rk'); if (!k) return;
      var f = e.target.closest('[data-rp]'), p = r.parts[+f.getAttribute('data-rp')];
      p[k] = k === 'secs' ? clamp(Math.round(+e.target.value || 0), 3, 180) : e.target.value;
      f.querySelector('[data-rest]').textContent = est(p); total();
    });
    m.el.querySelector('[data-rsave]').onclick = function () {
      r.parts.forEach(function (p, i) { if (!p.title.trim()) p.title = VB.recipeAsk(p.k).title || 'Part ' + (i + 1); });
      UI.busy(this, o.save(r)).then(function () { m.close(); }, function (e) { if (!e || !e.uiApi) UI.toast((e && e.message) || 'Couldn\'t save the recipe.', 'error'); });
    };
    return m;
  };

  VB.RecipeRun = function (parts) {
    var self = { parts: parts, i: 0, runs: [], from: null, wait: false };
    self.part = function () { return parts[self.i]; };
    self.begin = function (t) { self.from = t; self.wait = false; self.redo = false; };
    self.full = function () { return self.wait && !self.redo && !self.left().length; };   // every part has a try, and nobody asked for another
    self.end = function (t, keep) { if (self.from != null && keep !== false && t - self.from >= 0.5) self.runs.push([self.part().k, +self.from.toFixed(2), +t.toFixed(2)]); self.from = null; self.wait = true; };
    self.tries = function (k) { return self.runs.filter(function (r) { return r[0] === k; }).length; };
    self.done = function (k) { return self.tries(k) > 0; };
    self.left = function () { return parts.filter(function (p) { return !self.done(p.k); }); };
    /* the next part nobody has recorded yet; -1 when every part has a try */
    self.next = function () { for (var n = 1; n <= parts.length; n++) { var j = (self.i + n) % parts.length; if (!self.done(parts[j].k)) return j; } return -1; };
    return self;
  };
  VB.recipeEdit = function (o) {
    var had = !!(o.video.edit && o.video.edit.scenes && o.video.edit.scenes.length), e = VB.fullEdit(o.video.edit, o.video.kind), last = {}, p = o.product || {}, put = 0;
    (o.runs || []).forEach(function (r) { last[r[0]] = r; });
    if (!had) e.transition = 'cut';
    o.parts.forEach(function (part) {
      var r = last[part.k], id = 'part-' + part.k, at = e.scenes.findIndex(function (s) { return s.id === id; });
      if (!r) { if (at >= 0) put = at + 1; return; }
      var sc = Object.assign(VB.takeScene(o.take), { id: id, 'in': r[1], out: r[2] });
      if (at >= 0) { e.scenes[at] = sc; put = at + 1; } else { e.scenes.splice(put, 0, sc); put++; }
    });
    if (!had && (p.cta || p.url)) e.scenes.push(VB.cardScene('subscribe', (p.cta || 'Try it') + (p.name ? ': ' + p.name : ''), String(p.url || '').replace(/^https?:\/\//, ''), p.color, p.emoji));
    return e;
  };

  /* ------------------------------------------------------------------ the teleprompter listens */
  /* Loudness and pace only, in this browser: no words are recognised and nothing is sent. level() is 0..1. */
  VB.voiceEar = function (level) {
    var floor = 0.02, last = -9, soft = 0, was = 0, up = false, low = 1, beats = [], pace = 1;
    return function (now, dt) {
      var v = level(), t = now / 1000;
      soft += (v - soft) * Math.min(1, dt * 14);
      floor += (soft < floor ? (soft - floor) * Math.min(1, dt * 6) : (soft - floor) * dt * 0.03);       // the room: sinks fast, rises slowly
      if (soft > Math.max(0.03, floor * 1.9 + 0.012)) last = t;
      /* syllables are little hills in the loudness: their number says how quickly somebody talks */
      if (soft > was + 0.0004) { up = true; } else if (up && soft < was - 0.0004) { if (was - low > Math.max(0.012, was * 0.12) && t - last < 0.2) beats.push(t); up = false; low = was; }
      low = Math.min(low, soft); was = soft;
      while (beats.length && t - beats[0] > 4) beats.shift();
      if (beats.length >= 6) pace += (clamp((beats.length - 1) / Math.max(1, t - beats[0]) / 4, 0.7, 1.4) - pace) * Math.min(1, dt);
      return t - last < 0.45 ? pace : 0;
    };
  };
  function near(a, b) { return a === b || (a.length > 4 && b.length > 4 && (a.indexOf(b.slice(0, 5)) === 0 || b.indexOf(a.slice(0, 5)) === 0)); }
  /* tokens: the script's words; heard: the last words that were said; at: where we were. Looks a little back and further ahead. */
  VB.placeIn = function (tokens, heard, at) {
    var h = heard.slice(-6); if (h.length < 2) return at;
    var best = at, top = 0;
    for (var e = Math.max(1, at - 12); e <= Math.min(tokens.length, at + 45); e++) {
      var s = 0, k = e - 1, miss = 0;
      for (var j = h.length - 1; j >= 0 && k >= 0; j--) { if (near(tokens[k], h[j])) { s += tokens[k].length > 3 ? 1.4 : 1; k--; } else if (k > 0 && near(tokens[k - 1], h[j])) { s += 0.8; k -= 2; } else { miss++; if (miss > 2) break; } }
      s -= Math.abs(e - at) * 0.02;
      if (s > top) { top = s; best = e; }
    }
    return top >= Math.min(2.4, h.length * 0.7) ? best : at;
  };
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  VB.canHearWords = function () { return !!SR; };
  VB.wordEar = function (prompter, o) {
    var rec = new SR(), on = true, said = [], fails = 0;
    rec.continuous = true; rec.interimResults = true; rec.lang = o.lang;
    if (o.local) rec.processLocally = true;
    rec.onresult = function (e) {
      fails = 0; var t = ''; for (var i = Math.max(0, e.results.length - 3); i < e.results.length; i++) t += ' ' + e.results[i][0].transcript;
      said = t.split(/\s+/).map(VB.plainWord).filter(Boolean);
      prompter.toWord(VB.placeIn(prompter.tokens, said, prompter.word()));
    };
    rec.onerror = function (e) { if (e.error === 'no-speech' || e.error === 'aborted') return; fails++; if (fails > 2 || e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'language-not-supported' || e.error === 'network') { on = false; if (o.onLost) o.onLost(e.error); } };
    rec.onend = function () { if (on) setTimeout(function () { if (on) try { rec.start(); } catch (x) { /* already running */ } }, 200); };
    rec.start();
    return { stop: function () { on = false; try { rec.abort(); } catch (x) { /* stopped */ } } };
  };
  async function askWords(lang) {
    if (!SR) { UI.toast('This browser can\'t recognise words. The prompter waits for your voice instead.'); return null; }
    if (SR.available) {
      try {
        var st = await SR.available({ langs: [lang], processLocally: true });
        if (st === 'downloadable' && SR.install) { UI.toast('Your browser is getting its speech pack, so the words stay on this computer…'); if (await SR.install({ langs: [lang], processLocally: true })) st = 'available'; }
        if (st === 'available') return { local: true };
      } catch (e) { console.info('no speech recognition on this device: ' + e.message); }
    }
    if (UI.store.get('pp.sent', 0) === 1) return { local: false };
    var yes = await UI.confirm({ title: 'Send your voice to the browser\'s speech service?', text: 'This browser can\'t recognise words on your computer. While the prompter listens, the sound of your microphone goes to the company that makes your browser (Google for Chrome). Your recording stays here. “Waits for my voice” works without sending anything.', ok: 'Send the sound', cancel: 'Don\'t send it' });
    if (yes) UI.store.set('pp.sent', 1);
    return yes ? { local: false } : null;
  }
  VB.listenTo = async function (prompter, mode, o) {
    o = o || {};
    VB.stopListening(prompter);
    if (mode === 'words') {
      var how = await askWords(o.lang || navigator.language || 'en-US'); if (prompter.gone) return 'off';
      if (how) { prompter.words = VB.wordEar(prompter, { lang: o.lang || navigator.language || 'en-US', local: how.local, onLost: function (why) { if (prompter.gone) return; UI.toast(why === 'network' ? 'The speech service can\'t be reached. The prompter waits for your voice instead.' : 'The browser stopped recognising words. The prompter waits for your voice instead.'); VB.listenTo(prompter, 'voice', o); if (o.onMode) o.onMode('voice'); } }); prompter.follow(true); return 'words'; }
      mode = 'voice';
    }
    if (mode === 'voice') {
      var level = o.level;
      if (!level) { var line = await VB.micLevel(); if (prompter.gone) { line.stop(); return 'off'; } prompter.mic = line; level = line.level; }
      prompter.setEar(VB.voiceEar(level)); return 'voice';
    }
    return 'off';
  };
  VB.stopListening = function (p) { if (!p) return; if (p.words) { p.words.stop(); p.words = null; } if (p.mic) { p.mic.stop(); p.mic = null; } p.follow(false); p.setEar(null); };
  /* The microphone's loudness, for a page that isn't recording */
  VB.micLevel = async function () {
    var s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } }), ac = new AudioContext(), an = ac.createAnalyser(), buf = new Float32Array(1024);
    an.fftSize = 1024; ac.createMediaStreamSource(s).connect(an);
    return { level: function () { an.getFloatTimeDomainData(buf); var x = 0; for (var i = 0; i < buf.length; i++) x += buf[i] * buf[i]; return clamp(Math.sqrt(x / buf.length) * 4.5, 0, 1); }, stop: function () { s.getTracks().forEach(function (t) { t.stop(); }); ac.close(); } };
  };
  VB.LISTEN = [['off', 'Rolls at its own speed'], ['voice', 'Waits for my voice'], ['words', 'Follows my words']];
})();
