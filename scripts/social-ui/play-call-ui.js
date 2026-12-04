// The shared question card in a real two-browser call (public/play-call.js):
//   - a call started from a /play page (?deck=tot&q=3) opens on that question,
//     on both screens, while the other person came from the plain homepage
//   - answers stay hidden until both have picked, then show together
//   - "next" and a game switch on one side show the same card on the other
//   - hide collapses it to a pill; leaving the call removes it
//   - CALL_GAME_SHARE=1 (arm "a"): a plain call gets the card (Would you rather)
//   - CALL_GAME_SHARE=0: a plain call keeps the one-line icebreaker, no card
//   - the server counted the game search, the card's use and the experiment arm
//
// ICE cannot connect between two browsers in the test sandbox (see
// webrtc-call.js), so media is declared flowing with the app's own
// confirmMediaFlowing() once the pair is matched; the card does not depend on
// the audio path.
//
//   node scripts/social-ui/play-call-ui.js
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const H = require('./harness');
const { ok, wait } = H;
const REPO = path.join(__dirname, '..', '..');
const SECRET = 'social-ui-harness-secret';

async function startServer(port, share) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-play-'));
  const srv = spawn(process.execPath, [REPO + '/server/index.js'], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dir, DATABASE_URL: '', NODE_ENV: 'development', GIPHY_API_KEY: '', IDENTITY_SECRET: SECRET, CALL_GAME_SHARE: String(share) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  srv.logs = [];
  srv.stdout.on('data', (d) => srv.logs.push(String(d)));
  srv.stderr.on('data', (d) => srv.logs.push(String(d)));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) { try { await fetch(base + '/healthz'); break; } catch (_) { await wait(250); } }
  return { srv, base, dir };
}

function loadPlaywright() {
  try { return require('playwright'); } catch (_) { /* not a local dependency */ }
  const globalRoot = require('child_process').execSync('npm root -g').toString().trim();
  return require(path.join(globalRoot, 'playwright'));
}
const { chromium } = loadPlaywright();

async function caller(base, clientId, urlPath, viewport) {
  const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args } : { args });
  const ctx = await b.newContext({ viewport: viewport || { width: 1280, height: 900 }, permissions: ['microphone'] });
  await ctx.addInitScript(([cid, tok]) => {
    try {
      localStorage.setItem('talklive_client_id', cid);
      localStorage.setItem('talklive_identity_token', tok);
      localStorage.setItem('talklive_lang', 'en');
      localStorage.setItem('tl_whatsnew_voice_v1', '1');
      localStorage.setItem('talklive_age_consent', 'yes');
      localStorage.setItem('talklive_mic_explained', '1');
    } catch (_) { /* none */ }
  }, [clientId, H.tokenFor(clientId)]);
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push('pageerror: ' + e.message));
  await page.goto(base + urlPath, { waitUntil: 'domcontentloaded' });
  return { b, page };
}

const until = async (fn, ms = 8000) => {
  for (let t = 0; t < ms; t += 150) {
    try { if (await fn()) return true; } catch (_) { /* not yet */ }
    await wait(150);
  }
  return false;
};
const card = (page) => page.evaluate(() => {
  const el = document.querySelector('.tlq');
  if (!el) return null;
  const btns = [...el.querySelectorAll('.tlq-o button')];
  const pill = document.querySelector('.tlq-pill');
  return {
    hidden: el.hidden, game: el.querySelector('.tlq-sel').value, q: el.querySelector('.tlq-q').textContent,
    st: el.querySelector('.tlq-st').textContent, opts: btns.map((b) => b.textContent), optsHidden: el.querySelector('.tlq-o').hidden,
    pill: pill ? !pill.hidden : false,
  };
});

// Both browsers search, get paired and are declared connected.
async function pairUp(a, b) {
  await wait(2000);
  await a.page.evaluate(() => begin());
  await wait(400);
  await b.page.evaluate(() => begin());
  const matched = (p) => p.evaluate(() => !!currentPairId);
  const both = await until(async () => (await matched(a.page)) && (await matched(b.page)), 12000);
  if (both) {
    await a.page.evaluate(() => confirmMediaFlowing());
    await b.page.evaluate(() => confirmMediaFlowing());
  }
  return both;
}

async function counters(dir) {
  await wait(2500); // store.save() is debounced
  const doc = JSON.parse(fs.readFileSync(path.join(dir, 'owner-data.json'), 'utf8'));
  const out = {};
  for (const day of Object.values((doc.analytics && doc.analytics.days) || {})) {
    for (const [k, v] of Object.entries(day.features || {})) out[k] = (out[k] || 0) + v;
  }
  return out;
}

(async () => {
  const browsers = [];
  const servers = [];
  try {
    // 1. A call from a /play page, with arm "a" on: the page's deck wins.
    let s = await startServer(6800 + Math.floor(Math.random() * 90), 1);
    servers.push(s);
    let a = await caller(s.base, 'c_play_card_a1', '/?deck=tot&q=3');
    let b = await caller(s.base, 'c_play_card_b1', '/', { width: 390, height: 760 });
    browsers.push(a.b, b.b);
    ok('the two browsers are paired', await pairUp(a, b));
    ok('the card shows on both screens', await until(async () => {
      const x = await card(a.page);
      const y = await card(b.page);
      return x && y && !x.hidden && !y.hidden && x.q && y.q;
    }));
    let ca = await card(a.page);
    let cb = await card(b.page);
    const tot3 = await (await fetch(s.base + '/api/v1/questions/this-or-that/3')).json();
    ok('it opens on the question from the game page', ca && ca.game === 'tot' && ca.q === cb.q && ca.q.includes(tot3.item.options[0]) && ca.q.includes(tot3.item.options[1]), JSON.stringify([ca && ca.q, tot3.item]));
    ok('both see the same game and options', cb.game === 'tot' && JSON.stringify(ca.opts) === JSON.stringify(cb.opts), JSON.stringify([ca, cb]));

    await a.page.click('.tlq-o button[data-i="0"]');
    ok('the picker waits for the other answer', await until(async () => /Waiting for/.test((await card(a.page)).st)));
    ok('the other side is told, without seeing the answer', await until(async () => {
      const c = await card(b.page);
      return /has answered\. Your turn\./.test(c.st) && JSON.stringify(c.opts) === JSON.stringify(cb.opts);
    }));
    await b.page.click('.tlq-o button[data-i="1"]');
    const shots = process.env.PLAY_SHOTS;
    ok('both answers show together on both sides', await until(async () => /You disagree/.test((await card(a.page)).st) && /You disagree/.test((await card(b.page)).st)));
    if (shots) {
      await wait(800);
      await a.page.screenshot({ path: path.join(shots, 'call-card-desktop.png') });
      await b.page.screenshot({ path: path.join(shots, 'call-card-phone.png') });
    }
    ca = await card(a.page);
    ok('each side sees whose answer is whose', /You$/.test(ca.opts[0]) && !/Your answer/.test(ca.opts[0]), JSON.stringify(ca.opts));

    const before = (await card(a.page)).q;
    await a.page.click('.tlq-next');
    ok('"next" on one side shows the same new card on the other', await until(async () => {
      const x = await card(a.page);
      const y = await card(b.page);
      return x.q !== before && x.q === y.q && /You both answer/.test(y.st);
    }));
    await b.page.selectOption('.tlq-sel', 'deep');
    ok('a game switch on one side switches both', await until(async () => {
      const x = await card(a.page);
      const y = await card(b.page);
      return x.game === 'deep' && y.game === 'deep' && x.q === y.q && x.optsHidden && /Take turns/.test(x.st);
    }), JSON.stringify([await card(a.page), await card(b.page)]));

    await a.page.selectOption('.tlq-sel', 'hot');
    ok('unpopular opinions: the same take, Agree or Disagree, on both', await until(async () => {
      const x = await card(a.page);
      const y = await card(b.page);
      return x.game === 'hot' && y.game === 'hot' && x.q === y.q && /\.$/.test(x.q) && x.opts.join() === 'Agree,Disagree' && y.opts.join() === 'Agree,Disagree';
    }), JSON.stringify([await card(a.page), await card(b.page)]));
    await a.page.click('.tlq-o button[data-i="0"]');
    await b.page.click('.tlq-o button[data-i="1"]');
    ok('opposite sides are told to argue it out', await until(async () => /Opposite sides/.test((await card(a.page)).st) && /Opposite sides/.test((await card(b.page)).st)));
    await a.page.click('.tlq-hide');
    ok('hide collapses the card to a pill', await until(async () => { const x = await card(a.page); return x.hidden && x.pill; }));
    await a.page.click('.tlq-pill');
    ok('the pill brings it back', await until(async () => { const x = await card(a.page); return !x.hidden && !x.pill; }));
    ok('no icebreaker line next to the card', await a.page.evaluate(() => { const ib = document.getElementById('callIcebreaker'); return !ib || ib.classList.contains('hidden') || ib.hidden || !ib.textContent.trim(); }));

    await a.page.evaluate(() => setCallState('idle'));
    ok('leaving the call removes the card', await until(async () => (await card(a.page)) === null));
    const errs = a.page.errors.concat(b.page.errors);
    ok('no page errors', errs.length === 0, errs.join(' | '));
    let n = await counters(s.dir);
    ok('server counted the game search and the card\'s use', n.play_search >= 1 && n.play_call_used >= 1, JSON.stringify(n));
    ok('a call from a game page is outside the A/B', !n['xp_call-game.a_land'] && !n['xp_call-game.b_land'], JSON.stringify(n));
    await a.b.close(); await b.b.close();

    // 2. A plain call with arm "a" for everyone: the card, on Would you rather.
    a = await caller(s.base, 'c_play_card_a2', '/');
    b = await caller(s.base, 'c_play_card_b2', '/');
    browsers.push(a.b, b.b);
    ok('arm a: paired', await pairUp(a, b));
    ok('arm a: the card shows, on Would you rather, the same question on both', await until(async () => {
      const x = await card(a.page);
      const y = await card(b.page);
      return x && y && x.game === 'wyr' && y.game === 'wyr' && x.q && x.q === y.q;
    }));
    await a.page.evaluate(() => setCallState('idle'));
    n = await counters(s.dir);
    ok('arm a: the call is counted in the experiment', n['xp_call-game.a_land'] >= 1, JSON.stringify(n));
    await a.b.close(); await b.b.close();

    // 2b. Two people using TalkLive in Spanish, one from /es/play/que-prefieres:
    // the card is in Spanish and the menu lists the Spanish games.
    a = await caller(s.base, 'c_play_card_a4', '/?deck=esqp&q=26&lang=es');
    b = await caller(s.base, 'c_play_card_b4', '/?lang=es', { width: 390, height: 760 });
    browsers.push(a.b, b.b);
    ok('Spanish: paired', await pairUp(a, b));
    const QP26 = '¿Qué prefieres: poder volver al pasado o poder ver el futuro?';
    ok('Spanish: the card opens on the question from the Spanish page, on both', await until(async () => {
      const x = await card(a.page);
      const y = await card(b.page);
      return x && y && x.game === 'esqp' && y.game === 'esqp' && x.q === QP26 && y.q === QP26 && x.opts.join() === 'Poder volver al pasado,Poder ver el futuro';
    }), JSON.stringify([await card(a.page), await card(b.page)]));
    const menu = (p) => p.evaluate(() => [...document.querySelectorAll('.tlq-sel option')].map((o) => o.value).join());
    ok('Spanish: the menu lists the Spanish games', (await menu(a.page)) === 'esqp,esyn,escon' && (await menu(b.page)) === 'esqp,esyn,escon');
    ok('Spanish: the instructions are in Spanish', /Responden las dos personas/.test((await card(a.page)).st));
    await a.page.click('.tlq-o button[data-i="0"]');
    ok('Spanish: the picker waits, the other is told', await until(async () => /Esperando la respuesta de/.test((await card(a.page)).st) && /ya respondió\. Te toca\./.test((await card(b.page)).st)));
    await b.page.click('.tlq-o button[data-i="1"]');
    ok('Spanish: both answers show together', await until(async () => /Respuestas distintas/.test((await card(a.page)).st) && /Respuestas distintas/.test((await card(b.page)).st)));
    await b.page.selectOption('.tlq-sel', 'esyn');
    ok('Spanish: switching to Yo nunca nunca switches both', await until(async () => {
      const x = await card(a.page);
      const y = await card(b.page);
      return x.game === 'esyn' && y.game === 'esyn' && x.q === y.q && /^Yo nunca nunca .+\.$/.test(x.q) && x.opts.join() === 'Yo sí,Yo nunca';
    }), JSON.stringify([await card(a.page), await card(b.page)]));
    if (shots) {
      await wait(800);
      await b.page.screenshot({ path: path.join(shots, 'call-card-es-phone.png') });
    }
    ok('Spanish: no page errors', a.page.errors.concat(b.page.errors).length === 0, a.page.errors.concat(b.page.errors).join(' | '));
    await a.page.evaluate(() => setCallState('idle'));
    await a.b.close(); await b.b.close();

    // 2b'. Two people using TalkLive in Portuguese, one from /pt/play/eu-nunca.
    a = await caller(s.base, 'c_play_card_a6', '/?deck=pten&q=3&lang=pt');
    b = await caller(s.base, 'c_play_card_b6', '/?lang=pt', { width: 390, height: 760 });
    browsers.push(a.b, b.b);
    ok('Portuguese: paired', await pairUp(a, b));
    ok('Portuguese: the card opens on the statement from the Portuguese page, on both', await until(async () => {
      const x = await card(a.page);
      const y = await card(b.page);
      return x && y && x.game === 'pten' && y.game === 'pten' && x.q === 'Eu nunca dormi num aeroporto.' && y.q === x.q && x.opts.join() === 'Eu já,Eu nunca';
    }), JSON.stringify([await card(a.page), await card(b.page)]));
    ok('Portuguese: the menu lists the Portuguese games', (await menu(a.page)) === 'ptvp,pten,ptcon' && (await menu(b.page)) === 'ptvp,pten,ptcon');
    ok('Portuguese: the instructions are in Portuguese', /As duas pessoas respondem/.test((await card(a.page)).st));
    await a.page.click('.tlq-o button[data-i="0"]');
    ok('Portuguese: the picker waits, the other is told', await until(async () => /Esperando a resposta de/.test((await card(a.page)).st) && /já respondeu\. Sua vez\./.test((await card(b.page)).st)));
    await b.page.click('.tlq-o button[data-i="0"]');
    ok('Portuguese: both answers show together', await until(async () => /As duas pessoas já fizeram/.test((await card(a.page)).st) && /As duas pessoas já fizeram/.test((await card(b.page)).st)),
      JSON.stringify([(await card(a.page)).st, (await card(b.page)).st]));
    await b.page.selectOption('.tlq-sel', 'ptvp');
    ok('Portuguese: switching to Você prefere? switches both', await until(async () => {
      const x = await card(a.page);
      const y = await card(b.page);
      return x.game === 'ptvp' && y.game === 'ptvp' && x.q === y.q && /^Você prefere .+ ou .+\?$/.test(x.q) && x.opts.every((o) => /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/.test(o));
    }), JSON.stringify([await card(a.page), await card(b.page)]));
    if (shots) {
      await wait(800);
      await b.page.screenshot({ path: path.join(shots, 'call-card-pt-phone.png') });
    }
    ok('Portuguese: no page errors', a.page.errors.concat(b.page.errors).length === 0, a.page.errors.concat(b.page.errors).join(' | '));
    await a.page.evaluate(() => setCallState('idle'));
    await a.b.close(); await b.b.close();

    // 2c. The same Spanish page with an English speaker: the call falls back
    // to the English game, so both can read it.
    a = await caller(s.base, 'c_play_card_a5', '/?deck=esyn&q=3&lang=es');
    b = await caller(s.base, 'c_play_card_b5', '/?lang=en');
    browsers.push(a.b, b.b);
    ok('mixed: paired', await pairUp(a, b));
    ok('mixed: both get Never Have I Ever in English', await until(async () => {
      const x = await card(a.page);
      const y = await card(b.page);
      return x && y && x.game === 'nhie' && y.game === 'nhie' && x.q === y.q && /^Never have I ever /.test(x.q);
    }), JSON.stringify([await card(a.page), await card(b.page)]));
    await a.page.evaluate(() => setCallState('idle'));
    await a.b.close(); await b.b.close();
    s.srv.kill();

    // 3. Experiment off: a plain call keeps the icebreaker and gets no card.
    s = await startServer(6900 + Math.floor(Math.random() * 90), 0);
    servers.push(s);
    a = await caller(s.base, 'c_play_card_a3', '/');
    b = await caller(s.base, 'c_play_card_b3', '/');
    browsers.push(a.b, b.b);
    ok('control: paired', await pairUp(a, b));
    await wait(1500);
    ok('control: no card', (await card(a.page)) === null && (await card(b.page)) === null);
    ok('control: the play-call module is not even loaded', await a.page.evaluate(() => !window.TalkLivePlayCall));
  } catch (e) {
    ok('test ran', false, e.stack);
  } finally {
    for (const b of browsers) await b.close().catch(() => {});
    for (const s of servers) s.srv.kill();
  }
  process.exit(H.failed() ? 1 : 0);
})();
