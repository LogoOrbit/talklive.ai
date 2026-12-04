'use strict';
/*
 * TalkLive conversation games (/play): the question decks, live world votes,
 * the free public questions API, the embeddable question widget, and the
 * validation for the shared question card inside calls.
 *
 * The decks (./decks) are the single source of truth: the static game pages
 * (scripts/play), the API, the widget and the in-call card all read them, so a
 * question has one id everywhere. Ids are positions in each deck's list and are
 * append-only, because vote counts are keyed by them.
 *
 * Votes are aggregate counters (server/store.js playVote): no account, no
 * clientId and no IP is stored with a vote. A random voter id kept by the
 * browser (or, for a pick made inside a call, the caller's clientId) is held
 * in memory for two days only, to stop one person voting twice on a question.
 */
const experiments = require('../experiments');

const SITE = 'https://talklive.app';
const ORDER = ['would-you-rather', 'this-or-that', 'unpopular-opinions', 'conversation-starters', 'deep-questions', 'never-have-i-ever'];
// The games in other languages (/<lang>/play/), each with an English
// counterpart (`pair`) that a call falls back to when the other person does
// not use that language.
const ES_ORDER = ['que-prefieres', 'yo-nunca-nunca', 'preguntas-para-conocer-a-alguien'];
const PT_ORDER = ['voce-prefere', 'eu-nunca', 'perguntas-para-conhecer-alguem'];
const LOCAL_ORDER = { es: ES_ORDER, pt: PT_ORDER };
const ALL = ORDER.concat(...Object.values(LOCAL_ORDER));
const CODES = {
  'would-you-rather': 'wyr', 'this-or-that': 'tot', 'conversation-starters': 'cs',
  'deep-questions': 'deep', 'never-have-i-ever': 'nhie', 'unpopular-opinions': 'hot',
  'que-prefieres': 'esqp', 'yo-nunca-nunca': 'esyn', 'preguntas-para-conocer-a-alguien': 'escon',
  'voce-prefere': 'ptvp', 'eu-nunca': 'pten', 'perguntas-para-conhecer-alguem': 'ptcon',
};
const BY_CODE = Object.fromEntries(Object.entries(CODES).map(([slug, code]) => [code, slug]));

// Percentages appear only once enough people have answered; before that the
// page says how many have, so a 2-1 split is never presented as "67%".
const MIN_SHOW = 20;
const MIN_SHOW_COUNTRY = 10;

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

const DECKS = {};
for (const slug of ALL) {
  const raw = require(`./decks/${slug}`);
  const list = [];
  raw.items.forEach((it, i) => {
    if (!it) return; // retired, id kept
    const [c, a, b] = it;
    if (!raw.categories[c]) throw new Error(`play deck ${slug}: unknown category ${c} at #${i + 1}`);
    list.push({ id: i + 1, c, a, b: b || null });
  });
  DECKS[slug] = { lang: 'en', ...raw, code: CODES[slug], list, byId: new Map(list.map((q) => [q.id, q])) };
}
for (const [lang, slugs] of Object.entries(LOCAL_ORDER)) {
  for (const slug of slugs) {
    if (DECKS[slug].lang !== lang) throw new Error(`play deck ${slug}: not in ${lang}`);
    if (!DECKS[DECKS[slug].pair]) throw new Error(`play deck ${slug}: no English pair`);
  }
}

// Where a deck's page lives.
const pagePath = (deck) => (deck.lang === 'en' ? `/play/${deck.slug}` : `/${deck.lang}/play/${deck.slug}`);

// Own keys only: a request for "__proto__" or "constructor" is not a deck.
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
function deckFor(slugOrCode) {
  const s = String(slugOrCode || '').toLowerCase();
  if (own(DECKS, s)) return DECKS[s];
  return own(BY_CODE, s) ? DECKS[BY_CODE[s]] : null;
}

// A deck can carry its own wording (`say`): the Spanish ones do.
const fill = (t, q) => t.replace('{a}', q.a).replace('{b}', q.b || '');

function text(deck, q) {
  if (deck.say && deck.say.line) return fill(deck.say.line, q);
  if (deck.slug === 'would-you-rather') return `Would you rather ${q.a} or ${q.b}?`;
  if (deck.kind === 'choice') return `${q.a} or ${q.b}?`;
  if (deck.kind === 'confess') return `Never have I ever ${q.a}.`;
  return q.a;
}

function options(deck, q) {
  if (deck.say && deck.say.options) return deck.say.options.slice();
  if (deck.say && deck.say.capOptions) return [cap(q.a), cap(q.b)];
  if (deck.kind === 'choice') return deck.slug === 'would-you-rather' ? [cap(q.a), cap(q.b)] : [q.a, q.b];
  if (deck.kind === 'confess') return ['I have', 'Never'];
  if (deck.kind === 'opinion') return ['Agree', 'Disagree'];
  return null;
}

function voteKey(deck, id) { return `${deck.code}:${id}`; }

const seenVotes = new Map(); // `${voter}|${key}` -> { t: expiry, c: choice, cc: country }
const VOTE_TTL = 48 * 3600 * 1000;
function sweepVotes(now = Date.now()) {
  for (const [k, s] of seenVotes) if (s.t <= now) seenVotes.delete(k);
}

// One vote into the world counts. A voter who answers the same question again
// within two days changes their answer: the vote moves, it is never counted
// twice. False when nothing new was counted.
function castVote(store, deck, id, choice, country, voter, src) {
  const key = voteKey(deck, id);
  const k = voter ? `${voter}|${key}` : '';
  const prev = k ? seenVotes.get(k) : null;
  if (prev) {
    if (prev.c !== choice) { store.playMoveVote(key, prev.c, prev.cc); prev.c = choice; }
    return false;
  }
  const cc = /^[A-Z]{2}$/.test(country || '') && country !== 'XX' ? country : '';
  if (k) {
    if (seenVotes.size > 300000) seenVotes.clear();
    seenVotes.set(k, { t: Date.now() + VOTE_TTL, c: choice, cc });
  }
  store.playVote(key, choice, cc);
  store.recordFeature(src === 'call' ? 'play_vote_call' : src === 'embed' ? 'play_vote_embed' : 'play_vote');
  return true;
}

// Public results for one question. `country` adds that country's split.
function results(store, deck, id, country) {
  const rec = store.playCounts(voteKey(deck, id)) || [0, 0, {}];
  const a = Number(rec[0]) || 0;
  const b = Number(rec[1]) || 0;
  const n = a + b;
  const out = { n, shown: n >= MIN_SHOW, pa: null, pb: null };
  if (out.shown) { out.pa = Math.round((a / n) * 100); out.pb = 100 - out.pa; }
  if (country && rec[2] && Array.isArray(rec[2][country])) {
    const [ca, cb] = rec[2][country].map((x) => Number(x) || 0);
    const cn = ca + cb;
    out.country = { code: country, n: cn, shown: cn >= MIN_SHOW_COUNTRY, pa: cn >= MIN_SHOW_COUNTRY ? Math.round((ca / cn) * 100) : null };
    if (out.country.shown) out.country.pb = 100 - out.country.pa;
  }
  return out;
}

function publicItem(deck, q, store) {
  const item = {
    id: q.id, deck: deck.slug, category: q.c, categoryName: deck.categories[q.c],
    text: text(deck, q), url: `${SITE}${pagePath(deck)}#q${q.id}`,
  };
  const opts = options(deck, q);
  if (opts) {
    item.options = opts;
    if (store) {
      const r = results(store, deck, q.id);
      item.votes = { total: r.n, percent: r.shown ? [r.pa, r.pb] : null };
    }
  }
  return item;
}

function pick(deck, { category = '', count = 1, exclude = [] } = {}) {
  const ex = new Set(exclude);
  if (category && !own(deck.categories, category)) category = '';
  let pool = deck.list.filter((q) => (!category || q.c === category) && !ex.has(q.id));
  if (!pool.length) pool = deck.list.filter((q) => !category || q.c === category);
  const out = [];
  const copy = pool.slice();
  for (let i = 0; i < Math.min(count, copy.length); i++) {
    const j = i + Math.floor(Math.random() * (copy.length - i));
    [copy[i], copy[j]] = [copy[j], copy[i]];
    out.push(copy[i]);
  }
  return out;
}

// The in-call question card: { deck: code, id } from one side of a call,
// relayed to the other. Only real deck questions pass, so the relay can never
// carry free text between strangers.
function validCard(data) {
  const deck = deckFor(data && data.deck);
  const id = Number(data && data.id);
  if (!deck || !Number.isInteger(id) || !deck.byId.has(id)) return null;
  // v: the sender's card count, which settles two cards drawn at once
  // (public/play-call.js). Anything else is dropped.
  const v = Number(data.v);
  return Number.isInteger(v) && v > 0 && v < 1e6 ? { deck: deck.code, id, v } : { deck: deck.code, id };
}

function validPick(data) {
  const card = validCard(data);
  if (!card) return null;
  const deck = deckFor(card.deck);
  if (deck.kind === 'prompt') return null;
  const choice = Number(data.choice);
  return choice === 0 || choice === 1 ? { ...card, choice } : null;
}

// Compact deck for the in-call card and the embed: [id, category, a, b].
function compactDeck(deck) {
  return {
    deck: deck.code, slug: deck.slug, kind: deck.kind, name: deck.name, lang: deck.lang, say: deck.say || null, categories: deck.categories,
    items: deck.list.map((q) => (q.b ? [q.id, q.c, q.a, q.b] : [q.id, q.c, q.a])),
  };
}

// ---------------------------------------------------------------------------
// HTTP: votes, the public API, the widget
// ---------------------------------------------------------------------------

const API_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'X-Robots-Tag': 'noindex',
};

const EMBED_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  'frame-ancestors *',
].join('; ');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The widget's own words, by deck language.
const EMBED_TEXT = {
  en: {
    next: 'Next question', by: 'Questions by', talk: 'talk to a stranger', suffix: 'questions by TalkLive',
    answered: ' people answered', first: 'You are one of the first {n} to answer. Percentages appear at 20.',
  },
  es: {
    next: 'Otra pregunta', by: 'Preguntas de', talk: 'habla con alguien real', suffix: 'preguntas de TalkLive',
    answered: ' personas respondieron', first: 'Eres una de las primeras {n} personas en responder. Los porcentajes aparecen a las 20.',
  },
  pt: {
    next: 'Outra pergunta', by: 'Perguntas do', talk: 'fale com uma pessoa real', suffix: 'perguntas do TalkLive',
    answered: ' pessoas responderam', first: 'Você está entre as primeiras {n} pessoas a responder. As porcentagens aparecem com 20.',
  },
};

function embedHtml(deck, q, opts) {
  const T = EMBED_TEXT[deck.lang] || EMBED_TEXT.en;
  const dark = opts.theme === 'dark';
  const data = JSON.stringify({ deck: deck.code, slug: deck.slug, kind: deck.kind, cat: opts.cat || '', first: publicItem(deck, q) }).replace(/</g, '\\u003c');
  const opt = options(deck, q);
  return `<!DOCTYPE html>
<html lang="${deck.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(deck.name)} - ${T.suffix}</title>
<style>
:root{--bg:${dark ? '#16131f' : '#fffaf2'};--ink:${dark ? '#f6f1ff' : '#1c1530'};--mute:${dark ? '#b9b0cf' : '#6b6380'};--a:#ff5a4e;--b:#3a6cff;--line:${dark ? '#2e2840' : '#eadfce'}}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.w{padding:16px 16px 12px;border:1px solid var(--line);border-radius:16px;min-height:100%}
.k{font:700 11px/1 system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:var(--mute);margin:0 0 10px}
.q{font:800 clamp(18px,4.6vw,23px)/1.25 system-ui,sans-serif;margin:0 0 14px;letter-spacing:-.01em}
.o{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:0 0 10px}
.o button{position:relative;overflow:hidden;border:0;border-radius:12px;padding:12px 10px;min-height:56px;font:700 15px/1.25 system-ui,sans-serif;color:#fff;cursor:pointer;text-align:left}
.o button:nth-child(1){background:var(--a)}.o button:nth-child(2){background:var(--b)}
.o button[disabled]{cursor:default}
.o .bar{position:absolute;inset:0 auto 0 0;background:rgba(255,255,255,.22);width:0;transition:width .5s ease}
.o .lab{position:relative}.o .pc{position:relative;display:block;font-size:22px;margin-top:4px}
.o button.mine{outline:3px solid var(--ink);outline-offset:2px}
.n{font-size:13px;color:var(--mute);min-height:18px;margin:0 0 10px}
.r{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.next{border:1.5px solid var(--ink);background:transparent;color:var(--ink);border-radius:999px;padding:8px 16px;font:700 14px system-ui,sans-serif;cursor:pointer}
.by{font-size:12.5px;color:var(--mute)}.by a{color:var(--ink);font-weight:700}
</style></head><body><div class="w" id="w">
<p class="k" id="k">${esc(deck.name)}</p>
<p class="q" id="q">${esc(text(deck, q))}</p>
<div class="o" id="o"${opt ? '' : ' hidden'}>${opt ? opt.map((o, i) => `<button type="button" data-i="${i}"><span class="bar"></span><span class="lab">${esc(o)}</span><span class="pc"></span></button>`).join('') : ''}</div>
<p class="n" id="n" aria-live="polite"></p>
<div class="r"><button type="button" class="next" id="next">${T.next}</button>
<span class="by">${T.by} <a href="${SITE}${pagePath(deck)}?utm_source=embed" target="_blank" rel="noopener">TalkLive</a> · <a href="${SITE}/?talk=1&amp;deck=${deck.code}&amp;utm_source=embed${deck.lang === 'en' ? '' : `&amp;lang=${deck.lang}`}" target="_blank" rel="noopener">${T.talk}</a></span></div>
</div>
<script>
(function(){
  var S=${data};
  var cur=S.first, seen=[cur.id], busy=false;
  var vid='';try{vid=localStorage.getItem('tl_vid')||'';if(!/^[a-z0-9]{12,32}$/.test(vid)){vid=Math.random().toString(36).slice(2)+Math.random().toString(36).slice(2);vid=vid.slice(0,24);localStorage.setItem('tl_vid',vid);}}catch(e){vid='';}
  var $=function(id){return document.getElementById(id)};
  function ev(name){try{fetch('/events',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({event:name}),keepalive:true});}catch(e){}}
  function size(){try{parent.postMessage({type:'tl-embed-height',h:document.documentElement.scrollHeight},'*');}catch(e){}}
  function show(item){cur=item;$('q').textContent=item.text;$('n').textContent='';var o=$('o');o.innerHTML='';
    if(item.options){o.hidden=false;item.options.forEach(function(t,i){var b=document.createElement('button');b.type='button';b.setAttribute('data-i',i);b.innerHTML='<span class="bar"></span><span class="lab"></span><span class="pc"></span>';b.querySelector('.lab').textContent=t;o.appendChild(b);});}else{o.hidden=true;}
    size();}
  function paint(r,mine){var bs=$('o').querySelectorAll('button');var p=[r.pa,r.pb];
    for(var i=0;i<bs.length;i++){bs[i].className=i===mine?'mine':'';if(r.shown){bs[i].querySelector('.bar').style.width=p[i]+'%';bs[i].querySelector('.pc').textContent=p[i]+'%';}}
    $('n').textContent=r.shown?(r.n.toLocaleString()+${JSON.stringify(T.answered)}):(${JSON.stringify(T.first)}.replace('{n}',r.n));size();}
  $('o').addEventListener('click',function(e){var b=e.target.closest('button');if(!b||busy)return;var i=+b.getAttribute('data-i');if(cur.mine===i)return;var first=cur.mine==null;busy=true;var q=cur;
    fetch('/api/play/vote',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({deck:S.deck,id:cur.id,choice:i,vid:vid,src:'embed'})})
    .then(function(r){return r.json()}).then(function(r){busy=false;q.mine=i;if(cur===q)paint(r,i);}).catch(function(){busy=false;});if(first)ev('xp_embed_engage');});
  $('next').addEventListener('click',function(){if(busy)return;busy=true;
    fetch('/api/v1/questions/'+S.slug+'/random?exclude='+seen.slice(-40).join(',')+(S.cat?'&category='+encodeURIComponent(S.cat):''))
    .then(function(r){return r.json()}).then(function(r){busy=false;var it=r.items&&r.items[0];if(it){seen.push(it.id);show(it);}}).catch(function(){busy=false;});ev('xp_embed_engage');});
  size();window.addEventListener('resize',size);
})();
</script></body></html>`;
}

/*
 * A shared question (/play/<game>?q=12, the link the Share button makes): the
 * game page as built, with the title and preview text of that question, so a
 * link pasted into a chat shows the question itself and, once 20 people have
 * answered it, how the world split. The canonical link stays the game page;
 * og:url is the question's own address, because Facebook re-reads whatever
 * og:url names. Mounted after the page-view counter (server/index.js) so these
 * arrivals count as visits; anything else falls through to the static page.
 */
const PREVIEW = {
  es: {
    prompt: (t) => `${t} Una de las preguntas para conocer a alguien: respóndela, saca la siguiente o házsela a alguien real en una llamada gratis.`,
    ask: (t) => `${t} Responde y mira qué contestó el resto del mundo. Gratis, sin registro.`,
    confess: (t, r) => `${t} El ${r.pa} % de ${r.n.toLocaleString('es')} personas lo ha hecho. ¿Y tú?`,
    choice: (t, r, oa, ob) => `${t} El ${r.pa} % eligió «${oa}» y el ${r.pb} % «${ob}». ¿Tú qué eliges?`,
  },
  pt: {
    prompt: (t) => `${t} Uma das perguntas para conhecer alguém: responda, tire a próxima ou faça a pergunta para uma pessoa real numa chamada grátis.`,
    ask: (t) => `${t} Responda e veja o que o resto do mundo respondeu. Grátis, sem cadastro.`,
    confess: (t, r) => `${t} ${r.pa}% de ${r.n.toLocaleString('pt-BR')} pessoas já fizeram isso. E você?`,
    choice: (t, r, oa, ob) => `${t} ${r.pa}% escolheram "${oa}" e ${r.pb}% "${ob}". E você?`,
  },
};

function previewText(deck, q, r) {
  const t = text(deck, q);
  const P = own(PREVIEW, deck.lang) ? PREVIEW[deck.lang] : null;
  if (P) {
    if (deck.kind === 'prompt') return P.prompt(t);
    if (!r.shown) return P.ask(t);
    const [oa, ob] = options(deck, q);
    return deck.kind === 'confess' ? P.confess(t, r) : P.choice(t, r, oa, ob);
  }
  if (deck.kind === 'prompt') return `${t} A ${deck.name.toLowerCase()} question: answer it, then draw the next one, or ask a real person on a free call.`;
  if (!r.shown) {
    return deck.kind === 'opinion' ? `Unpopular opinion: ${t} Agree or disagree? Answer, then see how the world split.`
      : `${t} Answer, then see how everyone else answered. Free, no sign-up.`;
  }
  const [oa, ob] = options(deck, q);
  if (deck.kind === 'confess') return `${t} ${r.pa}% of ${r.n.toLocaleString('en')} people have. Have you?`;
  if (deck.kind === 'opinion') return `Unpopular opinion: ${t} ${r.pa}% of ${r.n.toLocaleString('en')} people agree. Do you?`;
  return `${t} ${r.pa}% picked ${oa}, ${r.pb}% picked ${ob}. What would you pick?`;
}

function sharePreview(publicDir, store) {
  const fs = require('fs');
  const path = require('path');
  const cache = new Map(); // slug -> { mtime, html }
  const attr = (html, re, value) => html.replace(re, (m, pre) => `${pre}${esc(value)}"`);
  return (req, res, next) => {
    const deck = own(DECKS, req.params.slug) ? DECKS[req.params.slug] : null;
    const id = Number(req.query.q);
    if (!deck || !Number.isInteger(id) || !deck.byId.has(id)) return next();
    if (deck.lang !== (req.params.lang || 'en')) return next();
    const file = path.join(publicDir, ...pagePath(deck).split('/').filter(Boolean)) + '.html';
    let built;
    try {
      const mtime = fs.statSync(file).mtimeMs;
      built = cache.get(deck.slug);
      if (!built || built.mtime !== mtime) {
        built = { mtime, html: fs.readFileSync(file, 'utf8') };
        cache.set(deck.slug, built);
      }
    } catch (_) { return next(); }
    const q = deck.byId.get(id);
    const title = deck.kind === 'opinion' ? `Unpopular opinion: ${text(deck, q)}` : text(deck, q);
    const desc = previewText(deck, q, results(store, deck, id));
    const url = `${SITE}${pagePath(deck)}?q=${id}`;
    let html = built.html.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)} - TalkLive</title>`);
    html = attr(html, /(<meta name="description" content=")[^"]*"/, desc);
    html = attr(html, /(<meta property="og:title" content=")[^"]*"/, title);
    html = attr(html, /(<meta property="og:description" content=")[^"]*"/, desc);
    html = attr(html, /(<meta property="og:url" content=")[^"]*"/, url);
    html = attr(html, /(<meta name="twitter:title" content=")[^"]*"/, title);
    html = attr(html, /(<meta name="twitter:description" content=")[^"]*"/, desc);
    res.set('Cache-Control', 'public, max-age=0, must-revalidate');
    res.type('html').send(html);
  };
}

/*
 * Mounts the routes. deps: { store, httpRateLimit, clientIp, ipBucket,
 * lookupGeo, isBotUserAgent }.
 */
function mount(app, deps) {
  const { store, httpRateLimit, clientIp, lookupGeo, isBotUserAgent } = deps;
  const express = require('express');
  setInterval(sweepVotes, 15 * 60000).unref();

  const api = (req, res, next) => { res.set(API_HEADERS); next(); };
  const countApi = (req) => {
    if (isBotUserAgent(req.headers['user-agent'])) return;
    store.recordFeature('api_questions');
    experiments.record(store, 'api', 'engage');
  };

  app.options('/api/v1/questions*', api, (req, res) => res.status(204).end());

  app.get('/api/v1/questions', httpRateLimit('qapi', 120, 60000), api, (req, res) => {
    countApi(req);
    res.set('Cache-Control', 'public, max-age=300');
    res.json({
      name: 'TalkLive questions API',
      docs: `${SITE}/play/api`,
      license: 'CC BY 4.0: free to use, including commercially, with a visible credit link to TalkLive (https://talklive.app/play/).',
      attribution: { text: 'Questions by TalkLive', url: `${SITE}/play/?utm_source=api` },
      decks: ALL.map((slug) => {
        const d = DECKS[slug];
        return { id: slug, name: d.name, lang: d.lang, kind: d.kind, count: d.list.length, categories: d.categories, url: `${SITE}${pagePath(d)}` };
      }),
    });
  });

  app.get('/api/v1/questions/:deck/random', httpRateLimit('qapi', 120, 60000), api, (req, res) => {
    const deck = deckFor(req.params.deck);
    if (!deck) return res.status(404).json({ error: 'Unknown deck. See https://talklive.app/play/api' });
    const category = String(req.query.category || '').toLowerCase();
    if (category && !own(deck.categories, category)) return res.status(400).json({ error: 'Unknown category.', categories: Object.keys(deck.categories) });
    const count = Math.max(1, Math.min(10, Number(req.query.count) || 1));
    const exclude = String(req.query.exclude || '').split(',').map(Number).filter(Number.isInteger).slice(0, 60);
    countApi(req);
    res.set('Cache-Control', 'no-store');
    res.json({
      attribution: { text: 'Questions by TalkLive', url: `${SITE}${pagePath(deck)}?utm_source=api` },
      items: pick(deck, { category, count, exclude }).map((q) => publicItem(deck, q, store)),
    });
  });

  app.get('/api/v1/questions/:deck/:id(\\d+)', httpRateLimit('qapi', 120, 60000), api, (req, res) => {
    const deck = deckFor(req.params.deck);
    const q = deck && deck.byId.get(Number(req.params.id));
    if (!q) return res.status(404).json({ error: 'No such question.' });
    countApi(req);
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ attribution: { text: 'Questions by TalkLive', url: `${SITE}${pagePath(deck)}?utm_source=api` }, item: publicItem(deck, q, store) });
  });

  app.get('/api/v1/questions/:deck', httpRateLimit('qapi', 120, 60000), api, (req, res) => {
    const deck = deckFor(req.params.deck);
    if (!deck) return res.status(404).json({ error: 'Unknown deck. See https://talklive.app/play/api' });
    const category = String(req.query.category || '').toLowerCase();
    countApi(req);
    res.set('Cache-Control', 'public, max-age=300');
    res.json({
      attribution: { text: 'Questions by TalkLive', url: `${SITE}${pagePath(deck)}?utm_source=api` },
      deck: { id: deck.slug, name: deck.name, kind: deck.kind, categories: deck.categories },
      items: deck.list.filter((q) => !category || q.c === category).map((q) => publicItem(deck, q)),
    });
  });

  // The whole deck in compact form, for the in-call card (public/play-call.js).
  app.get('/api/play/deck/:deck', (req, res) => {
    const deck = deckFor(req.params.deck);
    if (!deck) return res.status(404).json({ error: 'Unknown deck.' });
    res.set('Cache-Control', 'public, max-age=3600');
    res.set('X-Robots-Tag', 'noindex');
    res.json(compactDeck(deck));
  });

  // Results for up to 60 questions of one deck at once (the game pages fetch
  // the visible ones; the list below the game shows them as you scroll).
  app.get('/api/play/results', httpRateLimit('play-results', 120, 60000), (req, res) => {
    const deck = deckFor(req.query.deck);
    if (!deck || deck.kind === 'prompt') return res.status(400).json({ error: 'Unknown deck.' });
    const ids = String(req.query.ids || '').split(',').map(Number).filter((n) => deck.byId.has(n)).slice(0, 60);
    const country = lookupGeo(clientIp(req)).country;
    const out = {};
    for (const id of ids) out[id] = results(store, deck, id, country);
    res.set('Cache-Control', 'no-store');
    res.set('X-Robots-Tag', 'noindex');
    res.json({ country, results: out });
  });

  app.post('/api/play/vote', httpRateLimit('play-vote', 90, 60000), express.json({ limit: '1kb' }), (req, res) => {
    res.set('Cache-Control', 'no-store');
    const fetchSite = String(req.headers['sec-fetch-site'] || 'same-origin');
    if (fetchSite !== 'same-origin' && fetchSite !== 'none') return res.status(403).json({ error: 'Cross-site vote rejected.' });
    const body = req.body || {};
    const deck = deckFor(body.deck);
    const id = Number(body.id);
    const choice = Number(body.choice);
    if (!deck || deck.kind === 'prompt' || !deck.byId.has(id) || (choice !== 0 && choice !== 1)) return res.status(400).json({ error: 'Bad vote.' });
    const country = lookupGeo(clientIp(req)).country;
    const vid = /^[a-z0-9]{12,32}$/.test(String(body.vid || '')) ? body.vid : '';
    if (!isBotUserAgent(req.headers['user-agent'])) castVote(store, deck, id, choice, country, vid ? `v:${vid}` : '', body.src === 'embed' ? 'embed' : 'page');
    res.json(results(store, deck, id, country));
  });

  // The widget: an iframe page any site can embed (frame-ancestors *), and
  // never indexed itself, so it cannot compete with the game pages.
  app.get('/embed/:deck', httpRateLimit('play-embed', 240, 60000), (req, res) => {
    const deck = deckFor(req.params.deck);
    if (!deck) return res.status(404).type('text').send('Unknown deck');
    const cat = own(deck.categories, String(req.query.cat || '').toLowerCase()) ? String(req.query.cat).toLowerCase() : '';
    const theme = req.query.theme === 'dark' ? 'dark' : 'light';
    const [q] = pick(deck, { category: cat });
    res.removeHeader('X-Frame-Options');
    res.set('Content-Security-Policy', EMBED_CSP);
    res.set('X-Robots-Tag', 'noindex, nofollow');
    res.set('Cache-Control', 'no-store');
    if (!isBotUserAgent(req.headers['user-agent'])) {
      experiments.record(store, 'embed', 'land');
      const ref = String(req.headers.referer || '');
      try {
        const host = ref ? new URL(ref).hostname.replace(/^www\./, '') : '';
        if (host && host !== 'talklive.app') store.playNoteHost(host);
      } catch (_) { /* no usable referrer */ }
    }
    res.type('html').send(embedHtml(deck, q, { cat, theme }));
  });
}

module.exports = {
  sharePreview, pagePath,
  DECKS, ORDER, ES_ORDER, PT_ORDER, LOCAL_ORDER, ALL, CODES, MIN_SHOW, MIN_SHOW_COUNTRY,
  deckFor, text, options, results, publicItem, pick, validCard, validPick, compactDeck, mount, voteKey, castVote,
};
