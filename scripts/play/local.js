'use strict';
/*
 * The conversation games in another language: /<lang>/play/ (the hub) and one
 * page per deck of that language in server/play/decks. A language is a file
 * of words (scripts/play/es.js, pt.js) handed to makeLocale(); everything
 * else is shared: the game client (public/play.js, which reads the page's
 * language and the deck's own sentence templates), the live world results,
 * the call that opens on the question, the API and the widget.
 *
 * The header and footer are written in the page's language; their classes
 * ("c-bar c-bar-<lang>", "j-foot j-foot-<lang>") keep scripts/migrate-chrome.js
 * from swapping in the English site menu.
 *
 * Adding a language: decks in server/play/decks (with `lang` and `pair`), the
 * language in LOCAL_ORDER and CODES (server/play/index.js), the /:lang route
 * (server/index.js), a words file here, then its strings in public/play.js,
 * public/play-call.js and scripts/play/og.js.
 */
const S = require('../journal/shared');
const { DECKS, LOCAL_ORDER, text: qText, options: qOptions } = require('../../server/play');
const { head, esc, cap, SITE } = require('./index');

function makeLocale(L) {
  const { lang, T, games: GAMES, hub: HUB } = L;
  const ORDER = LOCAL_ORDER[lang];
  if (!ORDER) throw new Error(`play: no decks for "${lang}"`);
  for (const slug of ORDER) if (!GAMES[slug]) throw new Error(`play: no ${lang} copy for ${slug}`);
  const HOME = `/${lang}/`;
  const HUB_PATH = `/${lang}/play/`;
  const plural = (deck) => T.noun[deck.kind === 'confess' ? 'confess' : 'other'][1];
  const singular = (deck) => T.noun[deck.kind === 'confess' ? 'confess' : 'other'][0];
  const crumbs = (p) => [{ name: T.home, url: HOME }].concat(p.path === HUB_PATH ? [] : [{ name: T.games, url: HUB_PATH }], [{ name: p.crumb, url: p.path }]);

  function bar() {
    return `<a class="skip" href="#game">${T.skip}</a>
<header class="c-bar c-bar-${lang}">
  <a class="c-brand" href="${HOME}">TalkLive</a>
  <nav aria-label="${T.navL}"><a href="${HUB_PATH}">${T.games}</a><a href="${HOME}">${T.home}</a><a href="/play/">${T.enGames}</a><a href="/safety">${T.safety}</a><a class="c-bar-talk" href="/?talk=1&amp;utm_source=play" rel="nofollow">${T.talkNow}</a></nav>
</header>`;
  }

  function footer() {
    return `<footer class="j-foot j-foot-${lang}">
  <nav aria-label="Legal"><a href="${HOME}">${T.home}</a><a href="/about">${T.about}</a><a href="/contact">${T.contact}</a><a href="/privacy">${T.privacy}</a><a href="/terms">${T.terms}</a><a href="/community-guidelines">${T.guidelines}</a><a href="/safety">${T.safety}</a><a href="/play/">${T.enGames}</a></nav>
  <p>${T.footP(new Date().getFullYear())}</p>
</footer>`;
  }

  function faqHtml(list) {
    return `<section class="c-faq" aria-labelledby="faq-h"><h2 id="faq-h">${T.faqH}</h2>${list
      .map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</section>`;
  }

  function answersHtml(list) {
    return `<section class="c-answer" aria-label="${T.answersL}">${list.map((x) => `<h2>${esc(x.q)}</h2><p>${esc(x.a)}</p>`).join('')}</section>`;
  }

  // The call opens on the game (deck); public/play.js adds the question on
  // the card (&q=) as the player moves.
  function ctaRow(code, q) {
    const talk = S.ctaTalk('play', T.ctaTalk[0], T.ctaTalk[1])
      .replace('/?talk=1&amp;utm_source=play', `/?talk=1&amp;deck=${code}${q ? `&amp;q=${q}` : ''}&amp;utm_source=play`)
      .replace('data-tl-go="talk"', 'data-tl-go="talk" data-pg-talk');
    return `<div class="tl-go-row">${talk}${S.ctaChat('play', T.ctaChat[0], T.ctaChat[1])}</div>`;
  }

  const fine = () => `<p class="pg-fine">${T.fine}</p>`;

  function itemHtml(deck, q) {
    let body;
    // A question starts with a capital ("¿Tener…?", "Ter…?"); data-lc tells
    // public/play.js to lower it again where the option goes mid-sentence.
    if (deck.kind === 'choice') {
      const a = cap(q.a);
      body = T.listChoice(`<span class="pg-la"${a !== q.a ? ' data-lc' : ''}>${esc(a)}</span>`, `<span class="pg-lb">${esc(q.b)}</span>`);
    } else if (deck.kind === 'confess') {
      body = T.listConfess(`<span class="pg-la">${esc(q.a)}</span>`);
    } else {
      body = `<span class="pg-la">${esc(q.a)}</span>`;
    }
    return `<li id="q${q.id}" data-id="${q.id}" data-c="${q.c}"><span class="pg-num">${q.id}</span><span>${body}</span><button type="button" class="pg-play" data-play="${q.id}">${T.play}</button></li>`;
  }

  function gameCard(deck, first) {
    const choice = deck.kind !== 'prompt';
    const opts = choice ? qOptions(deck, first) : null;
    const qLine = deck.kind === 'choice' ? deck.say.card : qText(deck, first);
    const cats = Object.entries(deck.categories);
    return `<section class="pg-game" id="game" aria-label="${esc(T.playL(deck.name))}">
<div class="pg-cats" role="group" aria-label="${T.cats}"><button type="button" data-c="" aria-pressed="true">${T.all}</button>${cats.map(([k, v]) => `<button type="button" data-c="${k}" aria-pressed="false">${esc(v)}</button>`).join('')}</div>
<div class="pg-card" id="pgCard" data-id="${first.id}">
<p class="pg-qk"><span id="pgCat">${esc(deck.categories[first.c])}</span><span id="pgNum">#${first.id} ${T.of} ${deck.list.length}</span></p>
<p class="pg-q" id="pgQ">${esc(qLine)}</p>
${choice ? `<div class="pg-opts" id="pgOpts"><button type="button" class="pg-opt pg-a" data-i="0"><span class="pg-bar"></span><span class="pg-lab">${esc(opts[0])}</span><span class="pg-pc"></span></button><span class="pg-or">${T.or}</span><button type="button" class="pg-opt pg-b" data-i="1"><span class="pg-bar"></span><span class="pg-lab">${esc(opts[1])}</span><span class="pg-pc"></span></button></div>` : ''}
<p class="pg-n" id="pgN" aria-live="polite">${choice ? T.pick : T.ask}</p>
<div class="pg-tools"><button type="button" class="pg-next" id="pgNext">${T.next} <span aria-hidden="true">&rarr;</span></button><div class="pg-side"><button type="button" class="pg-ghost" id="pgShare"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><path d="m16 6-4-4-4 4"/><path d="M12 2v13"/></svg>${T.share}</button></div></div>
<span class="pg-toast" id="pgToast" role="status"></span>
</div>
<div class="pg-turn" id="pgTurn" hidden><p>${T.turn}</p><div class="pg-row"><a class="pg-go" href="/?talk=1&amp;deck=${deck.code}&amp;utm_source=play" rel="nofollow" data-pg-talk data-pg-turn-go>${T.turnGo}</a><button type="button" id="pgTurnNo">${T.turnNo}</button></div></div>
</section>`;
  }

  function otherGames(slug) {
    const items = ORDER.filter((s) => s !== slug).map((s) => {
      const g = GAMES[s];
      return `<li><a href="${HUB_PATH}${s}" style="--ga:${g.colors.pa};--gb:${g.colors.pb}"><i></i><b>${esc(DECKS[s].name)}</b><span>${esc(g.short)}</span></a></li>`;
    }).join('');
    return `<section class="pg-sec" aria-labelledby="more-h"><h2 id="more-h">${T.moreH}</h2><ul class="pg-games">${items}<li><a href="/play/" style="--ga:#1d1630;--gb:#9a90b8"><i></i><b>${T.enGames}</b><span>${T.enDesc}</span></a></li></ul></section>`;
  }

  function page(p, inner, data) {
    return `${head({ ...p, lang, crumbs: crumbs(p) })}
<body class="pg ${p.bodyClass || ''}">
${bar()}
${inner}
${footer()}
<script type="application/json" id="pgData">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
<script defer src="/play.js?v=9773066811"></script>
</body>
</html>
`;
  }

  function gamePage(slug) {
    const deck = DECKS[slug];
    const g = GAMES[slug];
    const path = `${HUB_PATH}${slug}`;
    const first = deck.list[0];
    const byCat = Object.entries(deck.categories).map(([k, v]) => [k, v, deck.list.filter((q) => q.c === k)]);
    const example = qText(deck, deck.list[Math.floor(deck.list.length / 3)]);
    const inner = `<main id="story">
<div class="pg-wrap">
<header class="pg-head">
<p class="pg-kick"><i aria-hidden="true"></i>${deck.kind === 'prompt' ? T.kickPrompt(deck.list.length) : T.kickLive}</p>
<h1>${g.h1}</h1>
<p class="pg-dek">${esc(g.dek)}</p>
</header>
${gameCard(deck, first)}
<aside class="pg-cta" id="pgCta" aria-label="${T.ctaL}"><div><h2>${esc(g.cta[0])}</h2><p>${esc(g.cta[1])}</p></div>${ctaRow(deck.code)}${fine()}</aside>
${answersHtml(g.answers)}
<section class="pg-sec" aria-labelledby="about-h"><h2 id="about-h">${T.howH}</h2>
${g.intro.map((x) => `<p>${esc(x)}</p>`).join('\n')}
<ol class="pg-steps">${g.how.map(([b, t]) => `<li><b>${esc(b)}</b>${esc(t)}</li>`).join('')}</ol>
</section>
<section class="pg-sec" id="all" aria-labelledby="all-h"><h2 id="all-h">${esc(g.all)}</h2>
<p>${T.allP(deck.kind, plural(deck))}</p>
<ul class="pg-toc">${byCat.map(([k, v, list]) => `<li><a href="#cat-${k}">${esc(v)} (${list.length})</a></li>`).join('')}</ul>
${byCat.map(([k, v, list]) => `<h3 id="cat-${k}">${esc(v)}</h3>\n<ol class="pg-list">${list.map((q) => itemHtml(deck, q)).join('')}</ol>`).join('\n')}
</section>
<section class="pg-sec" aria-labelledby="call-h"><h2 id="call-h">${T.callH}</h2>
<p>${T.callP1(singular(deck))}</p>
<p>${T.callP2(deck.kind)}</p>
<blockquote class="pg-quote">${esc(example)}<cite>${T.cite(deck.list.length)}</cite></blockquote>
</section>
${faqHtml(g.faq)}
${otherGames(slug)}
<section class="pg-sec" aria-labelledby="embed-h"><h2 id="embed-h">${T.embedH}</h2>
<p>${T.embedP}</p>
</section>
</div>
</main>`;
    const p = {
      path, title: g.title, description: g.description, crumb: g.crumb, faq: g.faq, colors: g.colors,
      about: { '@type': 'Thing', name: deck.name }, wordCount: S.words(inner), bodyClass: `pg-${deck.code}`,
    };
    return page(p, inner, {
      deck: deck.code, slug, kind: deck.kind, total: deck.list.length, cats: deck.categories, xp: `play-${deck.code}`,
      lang, say: deck.say || null, path,
    });
  }

  function hubPage() {
    const fd = DECKS[HUB.featured.slug];
    const featured = fd.list.find((q) => q.c === HUB.featured.cat) || fd.list[0];
    const games = ORDER.map((slug) => {
      const g = GAMES[slug];
      const d = DECKS[slug];
      return `<li><a href="${HUB_PATH}${slug}" style="--ga:${g.colors.pa};--gb:${g.colors.pb}"><i></i><b>${esc(d.name)}</b><span>${esc(g.short)} ${d.list.length} ${plural(d)}.</span></a></li>`;
    }).join('');
    const inner = `<main id="story">
<div class="pg-wrap">
<header class="pg-head">
<p class="pg-kick"><i aria-hidden="true"></i>${HUB.kick}</p>
<h1>${HUB.h1}</h1>
<p class="pg-dek">${esc(HUB.dek)}</p>
</header>
<section class="pg-sec" id="game" aria-labelledby="games-h"><h2 id="games-h">${HUB.chooseH}</h2><ul class="pg-games">${games}</ul></section>
<aside class="pg-cta" style="margin-top:28px" aria-label="${T.ctaL}"><div><h2>${esc(qText(fd, featured))}</h2><p>${esc(HUB.ctaP)}</p></div>${ctaRow(fd.code, featured.id)}${fine()}</aside>
<section class="pg-sec" aria-labelledby="why-h"><h2 id="why-h">${HUB.whyH}</h2>
${HUB.why.map((x) => `<p>${esc(x)}</p>`).join('\n')}
</section>
${faqHtml(HUB.faq)}
<section class="pg-sec" aria-labelledby="en-h"><h2 id="en-h">${HUB.enH}</h2>
${HUB.enHtml}
</section>
</div>
</main>`;
    const p = {
      path: HUB_PATH, title: HUB.title, description: HUB.description, crumb: HUB.crumb, faq: HUB.faq, collection: true,
      colors: { acc: '#ff5a4e', pa: '#ff5a4e', pb: '#3a6cff' },
      about: { '@type': 'Thing', name: HUB.crumb }, wordCount: S.words(inner),
      itemList: {
        '@type': 'ItemList', '@id': `${SITE}${HUB_PATH}#games`,
        itemListElement: ORDER.map((slug, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}${HUB_PATH}${slug}`, name: DECKS[slug].name })),
      },
    };
    return page(p, inner, { hub: true, xp: `play-${lang}hub`, lang });
  }

  const PAGES = [
    { path: HUB_PATH, name: HUB.pageName, description: HUB.description },
    ...ORDER.map((slug) => ({ path: `${HUB_PATH}${slug}`, name: DECKS[slug].name, description: GAMES[slug].description })),
  ];

  function build() {
    S.write(`${lang}/play/index.html`, hubPage());
    for (const slug of ORDER) S.write(`${lang}/play/${slug}.html`, gamePage(slug));
    return PAGES.length;
  }

  return { lang, build, PAGES, GAMES };
}

module.exports = { makeLocale };
