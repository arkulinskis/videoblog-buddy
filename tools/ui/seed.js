/* For screenshots of member pages: sign up a fresh account and add one item. Resolves to window.SEED.
   Here: the sample project, so the editor and the video page have takes (drawn live, no files). */
(async function () {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function until(fn, what, ms) {
    const end = Date.now() + (ms || 30000);
    while (Date.now() < end) { try { const v = fn(); if (v) return v; } catch (e) {} await sleep(150); }
    throw new Error('timed out waiting for: ' + what);
  }
  const $ = (s) => document.querySelector(s), $$ = (s) => Array.from(document.querySelectorAll(s));
  function type(input, value) {
    input.focus(); input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  try {
    if (location.hash !== '#auth/signup') window.UI_READY = false;
    location.hash = '#auth/signup';
    await until(() => window.UI_READY && $$('.au-card input').length >= 3, 'sign-up');
    const inputs = $$('.au-card input[type=text], .au-card input[type=email], .au-card input[type=password]');
    type(inputs[0], 'Sam Rivera'); type(inputs[1], 'shots' + Date.now() + '@example.com'); type(inputs[2], 'Hb-' + Math.random().toString(36).slice(2) + '-Kq7');
    const tick = $('.au-card input[type=checkbox]'); if (tick && !tick.checked) tick.click();
    $$('.anvil-role-btn-block button').find((b) => /Create account/.test(b.textContent)).click();
    await until(() => location.hash.length > 1 && !/^#auth/.test(location.hash) && window.UI_READY, 'the first page after sign-up', 60000);
    const call = async (fn, ...args) => {
      const r = JSON.parse(await window.VB_BRIDGE('call', JSON.stringify({ fn, args, quiet: true })));
      if (r.error || (r.result && r.result.ok === false)) throw new Error(fn + ': ' + (r.error || r.result.error));
      return r.result;
    };
    const made = await call('sample_create');
    const id = made.video_id || (made.video && made.video.id) || (await call('planner_get')).videos[0].id;
    const made2 = await call('video_create', { title: 'Demo of my app', kind: 'youtube' });
    const rid = made2.video.id;
    await call('video_update', rid, { recipe: window.VB.RECIPE ? { parts: window.VB.RECIPE.map((p) => ({ k: p.k, title: p.title, say: p.say || 'Say what happens here.', show: p.show || '', secs: p.secs || 15 })) } : {}, check_on: '2026-01-05' });
    const page = await call('demo_page_save', id, { title: 'Plan your week in one minute', lines: ['Put every task on one page.', 'Move a day with one drag.', 'Free for one person.'], button: 'Try it free', url: 'https://yourapp.example.com/start', youtube: 'https://youtu.be/dQw4w9WgXcQ' }, true);
    window.SEED = { home: '#home', edit: '#edit/' + id, video: '#video/' + id, publish: '#video/' + id + '/publish', after: '#video/' + id + '/after',
      record: '#record/' + rid, recipe: '#record/' + rid + '/recipe', prompter: '#prompter/' + rid, demo: '#demo/' + page.page.slug };
    return window.SEED;
  } catch (e) {
    return { error: String(e && e.message || e) };
  }
})();
