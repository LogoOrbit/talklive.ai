// End-to-end checks for the conversation games (server/play), the acquisition
// experiments (server/experiments.js) and the in-call question card relay.
//
//   node scripts/test-play-games.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { io } = require('socket.io-client');

const PORT = 6200 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-play-'));

let failed = 0;
const ok = (name, cond, extra) => {
  if (!cond) failed++;
  console.log(cond ? 'PASS' : 'FAIL', name, cond || extra === undefined ? '' : JSON.stringify(extra));
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function once(sock, ev, ms = 5000) {
  return new Promise((res, rej) => {
    const timer = setTimeout(() => { sock.off(ev, on); rej(new Error('timeout waiting for ' + ev)); }, ms);
    function on(data) { clearTimeout(timer); sock.off(ev, on); res(data); }
    sock.on(ev, on);
  });
}
const maybe = (sock, ev, ms) => once(sock, ev, ms).catch(() => null);

function connect(name, extra = {}) {
  const sock = io(BASE, { transports: ['websocket'], forceNew: true });
  sock.emit('register', { clientId: 'c_play_' + name, username: name, gender: 'male', ...extra });
  return sock;
}

const UA = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36' };
const vote = (body, headers = {}) => fetch(`${BASE}/api/play/vote`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...UA, ...headers }, body: JSON.stringify(body),
});
const event = (name, headers = {}) => fetch(`${BASE}/events`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...UA, ...headers }, body: JSON.stringify({ event: name }),
});

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR, NODE_ENV: 'development', CALL_GAME_SHARE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  srv.stdout.on('data', (d) => { log += d; });
  srv.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${BASE}/healthz`)).ok) break; } catch (_) { /* not up yet */ }
    await wait(150);
  }

  try {
    // --- The questions API -------------------------------------------------
    let r = await fetch(`${BASE}/api/v1/questions`, { headers: UA });
    let j = await r.json();
    ok('API index answers', r.status === 200 && j.decks && j.decks.length === 12, j);
    ok('API lists the Spanish games with their Spanish pages', j.decks.filter((d) => d.lang === 'es').map((d) => d.url).join() === [
      'https://talklive.app/es/play/que-prefieres', 'https://talklive.app/es/play/yo-nunca-nunca', 'https://talklive.app/es/play/preguntas-para-conocer-a-alguien'].join(), j.decks.map((d) => d.url));
    ok('API lists the Portuguese games with their Portuguese pages', j.decks.filter((d) => d.lang === 'pt').map((d) => d.url).join() === [
      'https://talklive.app/pt/play/voce-prefere', 'https://talklive.app/pt/play/eu-nunca', 'https://talklive.app/pt/play/perguntas-para-conhecer-alguem'].join(), j.decks.map((d) => d.url));
    ok('API is open to every origin', r.headers.get('access-control-allow-origin') === '*');
    ok('API names its licence and credit', /CC BY 4\.0/.test(j.license) && j.attribution.url === 'https://talklive.app/play/?utm_source=api');

    r = await fetch(`${BASE}/api/v1/questions/would-you-rather/random?count=3&category=funny`, { headers: UA });
    j = await r.json();
    ok('random questions: count and category', j.items.length === 3 && j.items.every((q) => q.category === 'funny' && q.options.length === 2), j);
    ok('random questions carry their page link', /^https:\/\/talklive\.app\/play\/would-you-rather#q\d+$/.test(j.items[0].url), j.items[0]);

    r = await fetch(`${BASE}/api/v1/questions/conversation-starters/1`, { headers: UA });
    j = await r.json();
    ok('one question by id', r.status === 200 && j.item.id === 1 && !j.item.options, j);
    r = await fetch(`${BASE}/api/v1/questions/nope`, { headers: UA });
    ok('unknown deck is a 404', r.status === 404);
    for (const k of ['__proto__', 'constructor', 'toString']) {
      r = await fetch(`${BASE}/api/v1/questions/${k}/random`, { headers: UA });
      ok(`"${k}" is not a deck`, r.status === 404, r.status);
    }
    r = await fetch(`${BASE}/api/v1/questions/unpopular-opinions/4`, { headers: UA });
    j = await r.json();
    ok('unpopular opinions: a statement with Agree / Disagree', r.status === 200 && j.item.text === 'Cereal is a kind of soup.' && j.item.options.join() === 'Agree,Disagree', j);
    r = await fetch(`${BASE}/api/v1/questions/que-prefieres/26`, { headers: UA });
    j = await r.json();
    ok('Spanish question reads in Spanish', r.status === 200 && j.item.text === '¿Qué prefieres: poder volver al pasado o poder ver el futuro?'
      && j.item.options.join() === 'Poder volver al pasado,Poder ver el futuro' && j.item.url === 'https://talklive.app/es/play/que-prefieres#q26', j);
    r = await fetch(`${BASE}/api/v1/questions/yo-nunca-nunca/3`, { headers: UA });
    j = await r.json();
    ok('Yo nunca nunca: the statement with Yo sí / Yo nunca', r.status === 200 && j.item.text === 'Yo nunca nunca he dormido en un aeropuerto.' && j.item.options.join() === 'Yo sí,Yo nunca', j);
    r = await fetch(`${BASE}/api/v1/questions/voce-prefere/26`, { headers: UA });
    j = await r.json();
    ok('Portuguese question reads in Portuguese', r.status === 200 && j.item.text === 'Você prefere poder voltar ao passado ou poder ver o futuro?'
      && j.item.options.join() === 'Poder voltar ao passado,Poder ver o futuro' && j.item.url === 'https://talklive.app/pt/play/voce-prefere#q26', j);
    r = await fetch(`${BASE}/api/v1/questions/eu-nunca/3`, { headers: UA });
    j = await r.json();
    ok('Eu nunca: the statement with Eu já / Eu nunca', r.status === 200 && j.item.text === 'Eu nunca dormi num aeroporto.' && j.item.options.join() === 'Eu já,Eu nunca', j);
    r = await fetch(`${BASE}/api/v1/questions/perguntas-para-conhecer-alguem/7`, { headers: UA });
    j = await r.json();
    ok('Portuguese get-to-know-you question by id', r.status === 200 && j.item.text === 'Qual é o seu programa perfeito para um domingo?' && !j.item.options, j);
    r = await fetch(`${BASE}/api/play/deck/esyn`, { headers: UA });
    j = await r.json();
    ok('compact Spanish deck carries its language and wording', j.lang === 'es' && j.say && j.say.line === 'Yo nunca nunca {a}.', { lang: j.lang, say: j.say });
    r = await fetch(`${BASE}/api/v1/questions/deep-questions/random?category=zzz`, { headers: UA });
    ok('unknown category is a 400', r.status === 400);
    r = await fetch(`${BASE}/api/play/deck/tot`, { headers: UA });
    j = await r.json();
    ok('compact deck for the call card', j.deck === 'tot' && Array.isArray(j.items) && j.items[0].length === 4, j.items && j.items[0]);

    // --- World votes -------------------------------------------------------
    r = await vote({ deck: 'wyr', id: 1, choice: 0, vid: 'aaaaaaaaaaaa01' }, { 'Sec-Fetch-Site': 'cross-site' });
    ok('cross-site vote refused', r.status === 403);
    r = await vote({ deck: 'cs', id: 1, choice: 0 });
    ok('prompt decks cannot be voted on', r.status === 400);
    r = await vote({ deck: 'wyr', id: 99999, choice: 0 });
    ok('unknown question refused', r.status === 400);

    let last = null;
    for (let i = 0; i < 19; i++) {
      last = await (await vote({ deck: 'wyr', id: 2, choice: i % 3 === 0 ? 1 : 0, vid: `voter${String(i).padStart(9, '0')}` })).json();
    }
    ok('under 20 answers: count only, no percentages', last.n === 19 && last.shown === false && last.pa === null, last);
    const dupe = await (await vote({ deck: 'wyr', id: 2, choice: 1, vid: 'voter000000000' })).json();
    ok('same voter twice is not counted again', dupe.n === 19, dupe);
    const twentieth = await (await vote({ deck: 'wyr', id: 2, choice: 0, vid: 'voter000000099' })).json();
    ok('at 20 answers percentages appear', twentieth.n === 20 && twentieth.shown && twentieth.pa + twentieth.pb === 100, twentieth);
    const changed = await (await vote({ deck: 'wyr', id: 2, choice: 0, vid: 'voter000000000' })).json();
    ok('changing an answer moves the vote, never counts it twice', changed.n === 20 && changed.pa === twentieth.pa + 5, { before: twentieth, after: changed });
    const back = await (await vote({ deck: 'wyr', id: 2, choice: 1, vid: 'voter000000000' })).json();
    ok('changing it back moves it back', back.n === 20 && back.pa === twentieth.pa, back);
    r = await fetch(`${BASE}/api/play/results?deck=wyr&ids=2,3,99999`, { headers: UA });
    j = await r.json();
    ok('batch results', j.results['2'].n === 20 && j.results['3'].n === 0 && !j.results['99999'], j);
    const bot = await (await vote({ deck: 'wyr', id: 3, choice: 0, vid: 'botvoter000001' }, { 'User-Agent': 'Googlebot/2.1' })).json();
    ok('crawlers do not vote', bot.n === 0, bot);
    const hot = await (await vote({ deck: 'hot', id: 4, choice: 1, vid: 'hotvoter000001' })).json();
    ok('an unpopular opinion takes a vote', hot.n === 1, hot);

    // --- Share previews ------------------------------------------------------
    const meta = (h, re) => ((re.exec(h) || [])[1] || '');
    r = await fetch(`${BASE}/play/would-you-rather?q=2&utm_source=share`, { headers: UA });
    let page = await r.text();
    ok('a shared question is the game page', r.status === 200 && /id="pgCard"/.test(page) && /text\/html/.test(r.headers.get('content-type')));
    ok('its preview title is the question', meta(page, /<meta property="og:title" content="([^"]*)"/).startsWith('Would you rather '), meta(page, /<meta property="og:title" content="([^"]*)"/));
    ok('its preview text carries the world split at 20 answers', /\d+% picked .+, \d+% picked .+\. What would you pick\?/.test(meta(page, /<meta property="og:description" content="([^"]*)"/)), meta(page, /<meta property="og:description" content="([^"]*)"/));
    ok('og:url is the question, canonical stays the game page', meta(page, /<meta property="og:url" content="([^"]*)"/) === 'https://talklive.app/play/would-you-rather?q=2'
      && meta(page, /<link rel="canonical" href="([^"]*)"/) === 'https://talklive.app/play/would-you-rather');
    r = await fetch(`${BASE}/play/unpopular-opinions?q=4`, { headers: UA });
    page = await r.text();
    ok('an opinion preview asks agree or disagree before 20 answers', /^Unpopular opinion: Cereal is a kind of soup\. Agree or disagree\?/.test(meta(page, /<meta property="og:description" content="([^"]*)"/)), meta(page, /<meta property="og:description" content="([^"]*)"/));
    r = await fetch(`${BASE}/play/would-you-rather?q=999999`, { headers: UA });
    page = await r.text();
    ok('an unknown question gets the plain page', r.status === 200 && /<meta property="og:url" content="https:\/\/talklive\.app\/play\/would-you-rather"/.test(page));
    r = await fetch(`${BASE}/play/__proto__?q=1`, { headers: UA });
    ok('"__proto__" is not a game page', r.status === 404, r.status);
    r = await fetch(`${BASE}/es/play/que-prefieres?q=26&utm_source=share`, { headers: UA });
    page = await r.text();
    ok('a shared Spanish question previews in Spanish', r.status === 200 && /<html lang="es"/.test(page)
      && meta(page, /<meta property="og:title" content="([^"]*)"/).startsWith('¿Qué prefieres: poder volver al pasado')
      && meta(page, /<meta property="og:url" content="([^"]*)"/) === 'https://talklive.app/es/play/que-prefieres?q=26', meta(page, /<meta property="og:title" content="([^"]*)"/));
    r = await fetch(`${BASE}/es/play/`, { headers: UA });
    page = await r.text();
    ok('the Spanish games hub is served in Spanish', r.status === 200 && /<html lang="es"/.test(page) && /hreflang="en" href="https:\/\/talklive\.app\/play\/"/.test(page));
    r = await fetch(`${BASE}/play/que-prefieres?q=26`, { headers: UA });
    ok('a Spanish game is not served under the English path', r.status === 404, r.status);
    r = await fetch(`${BASE}/es/play/would-you-rather?q=2`, { headers: UA });
    ok('an English game is not served under the Spanish path', r.status === 404, r.status);
    r = await fetch(`${BASE}/pt/play/eu-nunca?q=3&utm_source=share`, { headers: UA });
    page = await r.text();
    ok('a shared Portuguese question previews in Portuguese', r.status === 200 && /<html lang="pt"/.test(page)
      && meta(page, /<meta property="og:title" content="([^"]*)"/) === 'Eu nunca dormi num aeroporto.'
      && /^Eu nunca dormi num aeroporto\. (Responda e veja|.*E você\?)/.test(meta(page, /<meta property="og:description" content="([^"]*)"/))
      && meta(page, /<meta property="og:url" content="([^"]*)"/) === 'https://talklive.app/pt/play/eu-nunca?q=3', {
      title: meta(page, /<meta property="og:title" content="([^"]*)"/), desc: meta(page, /<meta property="og:description" content="([^"]*)"/) });
    r = await fetch(`${BASE}/pt/play/`, { headers: UA });
    page = await r.text();
    ok('the Portuguese games hub is served in Portuguese with every language linked', r.status === 200 && /<html lang="pt"/.test(page)
      && /hreflang="en" href="https:\/\/talklive\.app\/play\/"/.test(page) && /hreflang="es" href="https:\/\/talklive\.app\/es\/play\/"/.test(page));
    r = await fetch(`${BASE}/es/play/`, { headers: UA });
    page = await r.text();
    ok('the Spanish hub links the Portuguese one', /hreflang="pt" href="https:\/\/talklive\.app\/pt\/play\/"/.test(page));
    r = await fetch(`${BASE}/pt/play/que-prefieres`, { headers: UA });
    ok('a Spanish game is not served under the Portuguese path', r.status === 404, r.status);
    r = await fetch(`${BASE}/es/play/voce-prefere`, { headers: UA });
    ok('a Portuguese game is not served under the Spanish path', r.status === 404, r.status);

    // --- The widget ----------------------------------------------------------
    r = await fetch(`${BASE}/embed/would-you-rather?theme=dark&cat=food`, { headers: { ...UA, Referer: 'https://blog.example.org/post' } });
    const html = await r.text();
    ok('widget renders', r.status === 200 && /Would you rather/.test(html) && /talk to a stranger/.test(html));
    ok('widget may be framed anywhere', !r.headers.get('x-frame-options') && /frame-ancestors \*/.test(r.headers.get('content-security-policy') || ''), {
      xfo: r.headers.get('x-frame-options'), csp: r.headers.get('content-security-policy'),
    });
    ok('widget is never indexed', /noindex/.test(r.headers.get('x-robots-tag') || ''));
    ok('widget sets no device cookie', !r.headers.get('set-cookie'));
    r = await fetch(`${BASE}/embed/yo-nunca-nunca`, { headers: UA });
    page = await r.text();
    ok('Spanish widget renders in Spanish', r.status === 200 && /<html lang="es"/.test(page) && /Yo nunca nunca/.test(page), page.slice(0, 300));
    r = await fetch(`${BASE}/embed/voce-prefere`, { headers: UA });
    page = await r.text();
    ok('Portuguese widget renders in Portuguese', r.status === 200 && /<html lang="pt"/.test(page) && /Você prefere/.test(page) && /Outra pergunta/.test(page), page.slice(0, 300));
    r = await fetch(`${BASE}/`, { headers: UA });
    ok('the site itself still refuses framing', /frame-ancestors 'none'/.test(r.headers.get('content-security-policy') || ''));

    // --- Experiment events ---------------------------------------------------
    ok('registered experiment step accepted', (await event('xp_play-wyr.a_land')).status === 204);
    ok('unregistered experiment refused', (await event('xp_bogus_land')).status === 400);
    ok('unknown variant refused', (await event('xp_play-wyr.z_land')).status === 400);
    ok('server-only step refused from a browser', (await event('xp_play-wyr.a_real')).status === 400);
    ok('ordinary events still work', (await event('share_open')).status === 204);
    ok('Spanish game and hub experiment steps accepted', (await event('xp_play-esqp.b_land')).status === 204 && (await event('xp_play-eshub_land')).status === 204);
    ok('Portuguese game and hub experiment steps accepted', (await event('xp_play-ptvp.a_land')).status === 204 && (await event('xp_play-pthub_land')).status === 204);

    // --- The question card inside a call -----------------------------------
    // A player from a game page: the call opens on that deck and question.
    const a = connect('alice', { acq: 'play-wyr.b' });
    const b = connect('bob', { acq: 'not-a-real-tag' });
    await Promise.all([once(a, 'register-result').catch(() => null), once(b, 'register-result').catch(() => null)]);
    await wait(300);
    a.emit('find-partner', { mode: 'talk', deck: 'wyr', q: 5 });
    await wait(150);
    const am = once(a, 'matched');
    const bm = once(b, 'matched');
    b.emit('find-partner', { mode: 'talk' });
    const [ma, mb] = await Promise.all([am, bm]);
    ok('both sides get the game from a game-page player', ma.game && mb.game && ma.game.deck === 'wyr' && mb.game.q === 5, { ma: ma.game, mb: mb.game });

    let got = maybe(b, 'play-card', 1500);
    a.emit('play-card', { deck: 'wyr', id: 7 });
    let card = await got;
    ok('a drawn card reaches the partner', card && card.deck === 'wyr' && card.id === 7, card);
    got = maybe(b, 'play-card', 800);
    a.emit('play-card', { deck: 'wyr', id: 7, text: '<script>' });
    card = await got;
    ok('only deck and id are relayed', card && Object.keys(card).sort().join() === 'deck,id', card);
    got = maybe(b, 'play-card', 800);
    a.emit('play-card', { deck: 'wyr', id: 7, v: 4 });
    card = await got;
    ok('the card count rides along when it is a number', card && card.v === 4, card);
    got = maybe(b, 'play-card', 800);
    a.emit('play-card', { deck: 'wyr', id: 7, v: '4; drop' });
    card = await got;
    ok('a bad card count is dropped', card && !('v' in card), card);
    got = maybe(b, 'play-card', 800);
    a.emit('play-card', { deck: 'wyr', id: 999999 });
    ok('a fake question is not relayed', (await got) === null);
    got = maybe(a, 'play-pick', 1500);
    b.emit('play-pick', { deck: 'wyr', id: 7, choice: 1 });
    const pick = await got;
    ok('a pick reaches the partner', pick && pick.choice === 1 && pick.id === 7, pick);
    got = maybe(a, 'play-pick', 800);
    b.emit('play-pick', { deck: 'cs', id: 3, choice: 1 });
    ok('no picks on open questions', (await got) === null);

    // A plain call (no game page) is a call-game trial; with
    // CALL_GAME_SHARE=1 every trial is arm a, which shows the card.
    a.emit('find-partner', { mode: 'talk', deck: null });
    await wait(400);
    const c = connect('carol');
    const d = connect('dave');
    await wait(400);
    a.disconnect(); b.disconnect();
    await wait(300);
    const cm = once(c, 'matched');
    const dm = once(d, 'matched');
    c.emit('find-partner', { mode: 'talk' });
    await wait(150);
    d.emit('find-partner', { mode: 'talk' });
    const [mc, md] = await Promise.all([cm, dm]);
    ok('arm a calls get the default deck', mc.game && md.game && mc.game.deck === 'wyr' && !mc.game.q, { mc: mc.game, md: md.game });
    c.disconnect(); d.disconnect();
    await wait(500);

    // --- The funnel counters --------------------------------------------------
    // The store is a single JSON document; give the debounced save a moment.
    await wait(2500);
    const file = 'owner-data.json';
    const doc = fs.existsSync(path.join(DATA_DIR, file)) ? JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8')) : null;
    const today = new Date().toISOString().slice(0, 10);
    const f = (doc && doc.analytics && doc.analytics.days && doc.analytics.days[today] && doc.analytics.days[today].features) || null;
    if (!f) {
      ok('analytics persisted (file ' + file + ')', false);
    } else {
      ok('acquisition start counted for the tagged player', f['xp_play-wyr.b_start'] >= 1, f);
      ok('acquisition match counted', f['xp_play-wyr.b_match'] >= 1);
      ok('call outcome counted for the tagged player', (f['xp_play-wyr.b_brief'] || 0) + (f['xp_play-wyr.b_real'] || 0) >= 1);
      ok('call-game arm a: land and outcome', f['xp_call-game.a_land'] >= 1 && (f['xp_call-game.a_brief'] || 0) >= 1, f);
      ok('client-side land event stored', f['xp_play-wyr.a_land'] === 1);
      ok('bad tag kept out of the counters', !Object.keys(f).some((k) => /not-a-real-tag/.test(k)));
      ok('in-call pick counted as a world vote', f.play_vote_call === 1, f.play_vote_call);
      ok('card use counted once per call', f.play_call_used === 1, f.play_call_used);
      ok('page votes counted', f.play_vote === 21, f.play_vote);
      ok('votes stored as aggregates only', doc.play && doc.play.v && doc.play.v['wyr:2'] && JSON.stringify(doc.play).indexOf('voter') === -1);
      ok('embedding host noted', doc.play && doc.play.hosts && doc.play.hosts['blog.example.org'] >= 1, doc.play && doc.play.hosts);
    }

    // --- Spanish games inside a call ------------------------------------------
    // Two Spanish speakers keep the Spanish game; with anyone else the call
    // falls back to the same game in English, which both can read.
    const callPair = async (n1, x1, find1, n2, x2) => {
      const p = connect(n1, x1);
      const q = connect(n2, x2);
      await Promise.all([maybe(p, 'register-result', 3000), maybe(q, 'register-result', 3000)]);
      await wait(300);
      const pm = once(p, 'matched');
      const qm = once(q, 'matched');
      p.emit('find-partner', find1);
      await wait(150);
      q.emit('find-partner', { mode: 'talk' });
      const res = await Promise.all([pm, qm]);
      p.disconnect(); q.disconnect();
      await wait(400);
      return res;
    };
    const [es1, es2] = await callPair('elena', { lang: 'es' }, { mode: 'talk', deck: 'esqp', q: 26 }, 'pablo', { lang: 'es' });
    ok('two Spanish speakers keep the Spanish game', es1.game && es2.game && es1.game.deck === 'esqp' && es2.game.q === 26, { a: es1.game, b: es2.game });
    const [mix1, mix2] = await callPair('lucia', { lang: 'es' }, { mode: 'talk', deck: 'esyn', q: 3 }, 'tom', { lang: 'en' });
    ok('with an English speaker the call falls back to the English game', mix1.game && mix2.game && mix1.game.deck === 'nhie' && !mix2.game.q, { a: mix1.game, b: mix2.game });
    const [pt1, pt2] = await callPair('joana', { lang: 'pt' }, { mode: 'talk', deck: 'pten', q: 3 }, 'rafael', { lang: 'pt' });
    ok('two Portuguese speakers keep the Portuguese game', pt1.game && pt2.game && pt1.game.deck === 'pten' && pt2.game.q === 3, { a: pt1.game, b: pt2.game });
    const [px1, px2] = await callPair('bruna', { lang: 'pt' }, { mode: 'talk', deck: 'ptvp', q: 26 }, 'diego', { lang: 'es' });
    ok('a Portuguese and a Spanish speaker fall back to the English game', px1.game && px2.game && px1.game.deck === 'wyr' && !px2.game.q, { a: px1.game, b: px2.game });
  } catch (err) {
    failed++;
    console.log('FAIL exception', err.message);
    console.log(log.slice(-3000));
  } finally {
    srv.kill();
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll play/experiment checks passed');
  process.exit(failed ? 1 : 0);
})();
