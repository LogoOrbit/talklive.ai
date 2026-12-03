'use strict';
/*
 * The Spanish conversation games: /es/play/ (the hub) and one page per Spanish
 * deck in server/play/decks (lang 'es'). The same game client as the English
 * pages (public/play.js, which takes its words from the page's language), the
 * same live world results, and call buttons that open the app in Spanish.
 *
 * The header and footer are written here in Spanish; their classes
 * ("c-bar c-bar-es", "j-foot j-foot-es") keep scripts/migrate-chrome.js from
 * swapping in the English site menu.
 */
const S = require('../journal/shared');
const { DECKS, ES_ORDER, text: qText, options: qOptions } = require('../../server/play');
const { head, esc, cap, SITE } = require('./index');

const GAMES = {
  'que-prefieres': {
    title: '150 preguntas de ¿Qué prefieres? con resultados en vivo',
    description: 'Juega a ¿Qué prefieres? con 150 preguntas divertidas, difíciles y profundas. Elige una opción y mira en vivo qué eligió el resto del mundo.',
    h1: '¿Qué <span>prefieres?</span>',
    crumb: '¿Qué prefieres?',
    all: 'Las 150 preguntas de ¿Qué prefieres?',
    colors: { acc: '#ff5a4e', pa: '#ff5a4e', pb: '#3a6cff' },
    short: 'Dos opciones, una elección y el resultado mundial en vivo.',
    dek: 'Elige entre dos opciones imposibles y mira al instante qué eligió el resto del mundo. Después hazle la misma pregunta a alguien real.',
    cta: ['Hazle esta pregunta a alguien real', 'Una llamada de voz gratis se abre con esta pregunta, en las dos pantallas.'],
    answers: [
      { q: '¿Cómo se juega a ¿Qué prefieres?', a: 'Alguien plantea dos opciones y cada persona elige una y explica por qué. Aquí eliges con un toque y ves qué porcentaje del mundo eligió lo mismo que tú.' },
    ],
    how: [
      ['Lee las dos opciones', '«¿Qué prefieres: volar o ser invisible?»'],
      ['Elige una', 'Sin términos medios: hay que decidirse.'],
      ['Compara', 'Mira qué eligió el resto del mundo y defiende tu respuesta.'],
    ],
    intro: [
      '¿Qué prefieres? es el juego de conversación más sencillo que existe: dos opciones, una elección y, casi siempre, una buena historia detrás de cada respuesta. Funciona en una primera cita, con un grupo de amigos, en el trabajo o en una llamada con alguien que acabas de conocer.',
      'Aquí tienes 150 preguntas divididas en divertidas, difíciles, profundas, de viajes, de comida y de superpoderes. Ninguna es grosera ni subida de tono. Toca una opción y verás en vivo cómo respondió el resto del mundo.',
    ],
    faq: [
      { q: '¿Cuáles son las mejores preguntas de ¿Qué prefieres?', a: 'Las que no tienen una respuesta obvia, como «¿Qué prefieres: poder volver al pasado o poder ver el futuro?» o «¿Qué prefieres: tener mucho dinero y poco tiempo libre o tener poco dinero y mucho tiempo libre?». Obligan a pensar y siempre abren un debate.' },
      { q: '¿Qué significan los porcentajes?', a: 'Muestran qué parte de todas las personas que respondieron a esa pregunta eligió cada opción. Aparecen cuando la han respondido 20 personas. Solo se guardan totales: nada identifica quién respondió qué.' },
      { q: '¿Puedo jugar a ¿Qué prefieres? con alguien en línea?', a: 'Sí. TalkLive te conecta con otra persona adulta en una llamada de voz gratis. Si empiezas desde aquí, la pregunta en la que estabas aparece en las dos pantallas, ambas personas responden y las respuestas se revelan a la vez.' },
      { q: '¿Puedo usar estas preguntas en mi web o en mi grupo?', a: 'Sí. Son gratuitas bajo la licencia CC BY 4.0, con un enlace a TalkLive, y el juego se puede insertar en cualquier web con una línea de HTML.' },
    ],
  },
  'yo-nunca-nunca': {
    title: 'Yo nunca nunca: 120 frases para jugar con resultados en vivo',
    description: '120 frases de Yo nunca nunca sobre viajes, comida, internet, trabajo y momentos incómodos. Responde y mira cuánta gente del mundo lo ha hecho.',
    h1: 'Yo nunca <span>nunca</span>',
    crumb: 'Yo nunca nunca',
    all: 'Las 120 frases de Yo nunca nunca',
    colors: { acc: '#d61f7c', pa: '#d61f7c', pb: '#2f2a44' },
    short: 'Confiesa y descubre cuánta gente ha hecho lo mismo.',
    dek: 'Responde con sinceridad: lo has hecho o nunca lo has hecho. Después mira cuánta gente del mundo ha hecho lo mismo.',
    cta: ['Juega con alguien real', 'Una llamada de voz gratis se abre con esta frase, en las dos pantallas.'],
    answers: [
      { q: '¿Cómo se juega a Yo nunca nunca?', a: 'Alguien dice «yo nunca nunca» seguido de algo que no ha hecho, y quien sí lo haya hecho tiene que admitirlo y, claro, contar la historia. Aquí respondes «Yo sí» o «Yo nunca» y ves qué porcentaje de la gente lo ha hecho.' },
    ],
    how: [
      ['Di la frase', '«Yo nunca nunca he perdido un vuelo.»'],
      ['Confiesa', 'Quien lo haya hecho, lo admite. Y después viene la historia.'],
      ['Compara', 'Toca tu respuesta para ver cuánta gente del mundo lo ha hecho.'],
    ],
    intro: [
      'Yo nunca nunca es un juego de confesiones que trae la siguiente pregunta incluida: en cuanto alguien admite que ha dormido en un aeropuerto, todo el mundo quiere saber la historia. Por eso funciona tan bien en una llamada larga, en un grupo de chat o en una reunión.',
      'Todas las frases hablan de viajes, comida, trabajo, internet y momentos incómodos del día a día. No hay nada sexual ni relacionado con el alcohol, así que se puede jugar con cualquier grupo de adultos o con alguien que acabas de conocer.',
    ],
    faq: [
      { q: '¿Cuáles son las reglas de Yo nunca nunca?', a: 'Por turnos, cada persona dice algo que nunca ha hecho empezando por «yo nunca nunca». Quien sí lo haya hecho lo reconoce, tradicionalmente bajando un dedo; quien se queda sin dedos pierde. La puntuación es opcional: lo importante son las historias.' },
      { q: '¿Hay que beber para jugar?', a: 'No. Aunque a menudo se juega como juego de beber, aquí solo se responde «Yo sí» o «Yo nunca», y ninguna frase menciona el alcohol.' },
      { q: '¿Qué significan los porcentajes?', a: 'Muestran qué parte de todas las personas que respondieron a esa frase dijo «Yo sí». Aparecen cuando la han respondido 20 personas. Solo se guardan totales: nada identifica quién respondió qué.' },
      { q: '¿Puedo jugar a Yo nunca nunca con alguien en línea?', a: 'Sí. TalkLive te conecta con otra persona adulta en una llamada de voz gratis. Si empiezas desde aquí, la frase en la que estabas aparece en las dos pantallas, ambas personas responden y las respuestas se revelan a la vez.' },
    ],
  },
  'preguntas-para-conocer-a-alguien': {
    title: '150 preguntas para conocer a alguien (y romper el hielo)',
    description: '150 preguntas para conocer a alguien: fáciles, divertidas y profundas, ordenadas por tema. Juega con ellas o hazlas en una llamada gratis con alguien real.',
    h1: 'Preguntas para <span>conocer a alguien</span>',
    crumb: 'Preguntas para conocer a alguien',
    all: 'Las 150 preguntas para conocer a alguien',
    colors: { acc: '#6b4cff', pa: '#6b4cff', pb: '#6b4cff' },
    short: 'Preguntas que van más allá del «¿a qué te dedicas?».',
    dek: 'Preguntas fáciles para empezar, divertidas para soltarse y profundas para cuando ya hay confianza. Saca una, respóndela y pásale la siguiente a la otra persona.',
    cta: ['Hazla en una llamada', 'Una llamada de voz gratis se abre con esta pregunta, en las dos pantallas.'],
    answers: [
      { q: '¿Qué preguntas hacer para conocer a alguien?', a: 'Las que no se responden con una palabra y piden un recuerdo o una preferencia en lugar de un dato: «¿Qué te hizo sonreír hoy?» funciona mejor que «¿A qué te dedicas?». Empieza por las fáciles y ve subiendo poco a poco.' },
    ],
    how: [
      ['Saca una pregunta', '«¿Cuál es tu plan perfecto para un domingo?»'],
      ['Responde tú también', 'Una conversación en la que solo habla una persona es una entrevista.'],
      ['Sigue el hilo', 'La mejor pregunta casi siempre es la que nace de la última respuesta.'],
    ],
    intro: [
      'Conocer a alguien es más fácil con buenas preguntas. Las de esta lista empiezan ligeras, como el plan perfecto para un domingo o la canción que más escuchas, y van ganando profundidad: recuerdos, sueños y lo que de verdad importa.',
      'Sirven para una primera cita, para un grupo nuevo, para el trabajo o para una llamada con alguien que no conoces. Dos reglas: responde tú también y escucha la respuesta antes de pensar en la siguiente pregunta.',
    ],
    faq: [
      { q: '¿Cuáles son buenas preguntas para romper el hielo?', a: 'Preguntas fáciles y abiertas sobre el presente: qué hiciste hoy, qué serie estás viendo o cuál es tu plan perfecto para un domingo. Son cómodas de responder y casi siempre llevan a otra pregunta.' },
      { q: '¿Cómo pasar de una charla superficial a una conversación profunda?', a: 'Poco a poco y por turnos. Empieza con preguntas fáciles, sigue con gustos y recuerdos, y deja las más profundas para cuando ya haya confianza. Si la otra persona responde con pocas palabras, vuelve a algo más ligero.' },
      { q: '¿Puedo hacer estas preguntas en una llamada con alguien que no conozco?', a: 'Sí. TalkLive te conecta con otra persona adulta en una llamada de voz gratis. Si empiezas desde aquí, la pregunta en la que estabas aparece en las dos pantallas y cualquiera de las dos personas puede sacar la siguiente.' },
    ],
  },
};

const HUB = {
  path: '/es/play/',
  title: 'Juegos de conversación: ¿Qué prefieres? y Yo nunca nunca',
  description: 'Juegos de conversación gratis en español: ¿Qué prefieres?, Yo nunca nunca y preguntas para conocer a alguien, con resultados en vivo de todo el mundo.',
  faq: [
    { q: '¿Qué son los juegos de conversación?', a: 'Juegos sencillos de preguntas que dan algo de qué hablar: ¿Qué prefieres?, Yo nunca nunca y preguntas para conocer a alguien. No necesitan cartas ni preparación, por eso funcionan en citas, en llamadas, en reuniones y en grupos de chat.' },
    { q: '¿Son gratis?', a: 'Sí. Todos los juegos son gratis y no hace falta cuenta. Las preguntas también se pueden reutilizar en otras webs y apps bajo la licencia CC BY 4.0, con un enlace a esta página.' },
    { q: '¿De dónde salen los resultados en vivo?', a: 'De todas las personas que respondieron la misma pregunta en estas páginas, en el widget o dentro de una llamada de TalkLive. Solo se guardan totales, y los porcentajes aparecen cuando una pregunta tiene 20 respuestas.' },
    { q: '¿Puedo jugar con una persona real?', a: 'Sí. Toca «Hablar» en cualquier juego y TalkLive te conecta con otra persona adulta en una llamada de voz gratis que empieza con la pregunta en la que estabas.' },
  ],
};

const CRUMBS = (p) => [{ name: 'Inicio', url: '/es/' }].concat(p.path === HUB.path ? [] : [{ name: 'Juegos', url: HUB.path }], [{ name: p.crumb, url: p.path }]);

function bar() {
  return `<a class="skip" href="#game">Saltar al juego</a>
<header class="c-bar c-bar-es">
  <a class="c-brand" href="/es/">TalkLive</a>
  <nav aria-label="Sitio"><a href="/es/play/">Juegos</a><a href="/es/">Inicio</a><a href="/play/">Juegos en inglés</a><a href="/safety">Seguridad</a><a class="c-bar-talk" href="/?talk=1&amp;utm_source=play" rel="nofollow">Hablar ahora</a></nav>
</header>`;
}

function footer() {
  return `<footer class="j-foot j-foot-es">
  <nav aria-label="Legal"><a href="/es/">Inicio</a><a href="/about">Quiénes somos</a><a href="/contact">Contacto</a><a href="/privacy">Privacidad</a><a href="/terms">Términos</a><a href="/community-guidelines">Normas de la comunidad</a><a href="/safety">Seguridad</a><a href="/play/">Juegos en inglés</a></nav>
  <p>&copy; ${new Date().getFullYear()} TalkLive. Chat de voz y texto gratis, uno a uno, solo para mayores de 18 años. Preguntas reutilizables bajo CC BY 4.0 con un enlace a talklive.app/es/play/. Contacto: info@talklive.app</p>
</footer>`;
}

function faqHtml(list) {
  return `<section class="c-faq" aria-labelledby="faq-h"><h2 id="faq-h">Preguntas frecuentes</h2>${list
    .map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</section>`;
}

function answersHtml(list) {
  return `<section class="c-answer" aria-label="Respuestas breves">${list.map((x) => `<h2>${esc(x.q)}</h2><p>${esc(x.a)}</p>`).join('')}</section>`;
}

// The call opens on the game (deck); public/play.js adds
// the question on the card (&q=) as the player moves.
function ctaRow(code, q) {
  const talk = S.ctaTalk('play', 'Toca para hablar', 'Llamada de voz gratis, sin registro')
    .replace('/?talk=1&amp;utm_source=play', `/?talk=1&amp;deck=${code}${q ? `&amp;q=${q}` : ''}&amp;utm_source=play`)
    .replace('data-tl-go="talk"', 'data-tl-go="talk" data-pg-talk');
  const chat = S.ctaChat('play', 'O chatea por texto', 'Chat de texto en vivo con una persona real')
    .replace('/chat?go=1&amp;utm_source=play', `/chat?go=1&amp;utm_source=play`);
  return `<div class="tl-go-row">${talk}${chat}</div>`;
}

const FINE = '<p class="pg-fine">Gratis &middot; Sin cuenta &middot; Sin cámara &middot; Solo mayores de 18 &middot; Salta o denuncia cuando quieras</p>';

function itemHtml(deck, q) {
  let body;
  // A question opens with a capital ("¿Tener…?"); data-lc tells public/play.js
  // to lower it again where the option goes mid-sentence ("¿Qué prefieres: tener…").
  if (deck.kind === 'choice') {
    const a = cap(q.a);
    body = `¿<span class="pg-la"${a !== q.a ? ' data-lc' : ''}>${esc(a)}</span> <em>o</em> <span class="pg-lb">${esc(q.b)}</span>?`;
  }
  else if (deck.kind === 'confess') body = `Yo nunca nunca <span class="pg-la">${esc(q.a)}</span>.`;
  else body = `<span class="pg-la">${esc(q.a)}</span>`;
  return `<li id="q${q.id}" data-id="${q.id}" data-c="${q.c}"><span class="pg-num">${q.id}</span><span>${body}</span><button type="button" class="pg-play" data-play="${q.id}">Jugar</button></li>`;
}

function gameCard(deck, first) {
  const choice = deck.kind !== 'prompt';
  const opts = choice ? qOptions(deck, first) : null;
  const qLine = deck.kind === 'choice' ? deck.say.card : qText(deck, first);
  const cats = Object.entries(deck.categories);
  return `<section class="pg-game" id="game" aria-label="Jugar a ${esc(deck.name)}">
<div class="pg-cats" role="group" aria-label="Categorías"><button type="button" data-c="" aria-pressed="true">Todas</button>${cats.map(([k, v]) => `<button type="button" data-c="${k}" aria-pressed="false">${esc(v)}</button>`).join('')}</div>
<div class="pg-card" id="pgCard" data-id="${first.id}">
<p class="pg-qk"><span id="pgCat">${esc(deck.categories[first.c])}</span><span id="pgNum">#${first.id} de ${deck.list.length}</span></p>
<p class="pg-q" id="pgQ">${esc(qLine)}</p>
${choice ? `<div class="pg-opts" id="pgOpts"><button type="button" class="pg-opt pg-a" data-i="0"><span class="pg-bar"></span><span class="pg-lab">${esc(opts[0])}</span><span class="pg-pc"></span></button><span class="pg-or">o</span><button type="button" class="pg-opt pg-b" data-i="1"><span class="pg-bar"></span><span class="pg-lab">${esc(opts[1])}</span><span class="pg-pc"></span></button></div>` : ''}
<p class="pg-n" id="pgN" aria-live="polite">${choice ? 'Elige una opción para ver qué eligió el resto del mundo.' : 'Hazla, respóndela tú también y saca la siguiente.'}</p>
<div class="pg-tools"><button type="button" class="pg-next" id="pgNext">Otra pregunta <span aria-hidden="true">&rarr;</span></button><div class="pg-side"><button type="button" class="pg-ghost" id="pgShare"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><path d="m16 6-4-4-4 4"/><path d="M12 2v13"/></svg>Compartir</button></div></div>
<span class="pg-toast" id="pgToast" role="status"></span>
</div>
<div class="pg-turn" id="pgTurn" hidden><p><b>Te toca preguntar.</b> Ya has respondido varias. Hazle la siguiente a una persona real: verá la misma pregunta, ambas personas responden y las respuestas aparecen juntas.</p><div class="pg-row"><a class="pg-go" href="/?talk=1&amp;deck=${deck.code}&amp;utm_source=play" rel="nofollow" data-pg-talk data-pg-turn-go>Pregúntale a alguien real</a><button type="button" id="pgTurnNo">Seguir jugando</button></div></div>
</section>`;
}

function otherGames(slug) {
  const items = ES_ORDER.filter((s) => s !== slug).map((s) => {
    const g = GAMES[s];
    return `<li><a href="/es/play/${s}" style="--ga:${g.colors.pa};--gb:${g.colors.pb}"><i></i><b>${esc(DECKS[s].name)}</b><span>${esc(g.short)}</span></a></li>`;
  }).join('');
  return `<section class="pg-sec" aria-labelledby="more-h"><h2 id="more-h">Más juegos de conversación</h2><ul class="pg-games">${items}<li><a href="/play/" style="--ga:#1d1630;--gb:#9a90b8"><i></i><b>Juegos en inglés</b><span>Would You Rather, This or That, Unpopular Opinions y más, para practicar inglés.</span></a></li></ul></section>`;
}

function page(p, inner, data) {
  return `${head({ ...p, lang: 'es', crumbs: CRUMBS(p) })}
<body class="pg ${p.bodyClass || ''}">
${bar()}
${inner}
${footer()}
<script type="application/json" id="pgData">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
<script defer src="/play.js?v=4255140f46"></script>
</body>
</html>
`;
}

function gamePage(slug) {
  const deck = DECKS[slug];
  const g = GAMES[slug];
  const path = `/es/play/${slug}`;
  const first = deck.list[0];
  const byCat = Object.entries(deck.categories).map(([k, v]) => [k, v, deck.list.filter((q) => q.c === k)]);
  const example = qText(deck, deck.list[Math.floor(deck.list.length / 3)]);
  const inner = `<main id="story">
<div class="pg-wrap">
<header class="pg-head">
<p class="pg-kick"><i aria-hidden="true"></i>${deck.kind === 'prompt' ? `${deck.list.length} preguntas` : 'Resultados en vivo de todo el mundo'}</p>
<h1>${g.h1}</h1>
<p class="pg-dek">${esc(g.dek)}</p>
</header>
${gameCard(deck, first)}
<aside class="pg-cta" id="pgCta" aria-label="Habla con alguien"><div><h2>${esc(g.cta[0])}</h2><p>${esc(g.cta[1])}</p></div>${ctaRow(deck.code)}${FINE}</aside>
${answersHtml(g.answers)}
<section class="pg-sec" aria-labelledby="about-h"><h2 id="about-h">Cómo se juega</h2>
${g.intro.map((x) => `<p>${esc(x)}</p>`).join('\n')}
<ol class="pg-steps">${g.how.map(([b, t]) => `<li><b>${esc(b)}</b>${esc(t)}</li>`).join('')}</ol>
</section>
<section class="pg-sec" id="all" aria-labelledby="all-h"><h2 id="all-h">${esc(g.all)}</h2>
<p>Todas las ${deck.kind === 'confess' ? 'frases' : 'preguntas'} del juego, por categoría. Toca «Jugar» en cualquiera para ponerla en la tarjeta de arriba${deck.kind === 'prompt' ? '' : ' y ver el resultado en vivo'}.</p>
<ul class="pg-toc">${byCat.map(([k, v, list]) => `<li><a href="#cat-${k}">${esc(v)} (${list.length})</a></li>`).join('')}</ul>
${byCat.map(([k, v, list]) => `<h3 id="cat-${k}">${esc(v)}</h3>\n<ol class="pg-list">${list.map((q) => itemHtml(deck, q)).join('')}</ol>`).join('\n')}
</section>
<section class="pg-sec" aria-labelledby="call-h"><h2 id="call-h">Juega con alguien real</h2>
<p>TalkLive te conecta con otra persona adulta en una llamada de voz gratis: sin cuenta, sin cámara y sin número de teléfono. Si empiezas la llamada desde esta página, la ${deck.kind === 'confess' ? 'frase' : 'pregunta'} en la que estabas aparece en las dos pantallas, así que los primeros diez segundos, justo cuando muchas llamadas entre desconocidos se quedan en silencio, ya tienen de qué hablar.</p>
<p>${deck.kind === 'prompt' ? 'Cualquiera de las dos personas puede sacar la siguiente pregunta, y cambia en las dos pantallas a la vez.' : 'Ambas personas responden, las dos respuestas aparecen a la vez y después toca explicar el porqué.'} Puedes pasar a otra persona, bloquear o denunciar con un toque, cuando quieras.</p>
<blockquote class="pg-quote">${esc(example)}<cite>Una de las ${deck.list.length} de esta página</cite></blockquote>
</section>
${faqHtml(g.faq)}
${otherGames(slug)}
<section class="pg-sec" aria-labelledby="embed-h"><h2 id="embed-h">Pon este juego en tu web</h2>
<p>El juego se puede insertar gratis en cualquier web con una línea de HTML, y todas las preguntas están en una API JSON gratuita. <a href="/play/api" hreflang="en">Ver la página para desarrolladores</a> (en inglés).</p>
</section>
</div>
</main>`;
  const p = {
    path, title: g.title, description: g.description, crumb: g.crumb, faq: g.faq, colors: g.colors,
    about: { '@type': 'Thing', name: deck.name }, wordCount: S.words(inner), bodyClass: `pg-${deck.code}`,
  };
  return page(p, inner, {
    deck: deck.code, slug, kind: deck.kind, total: deck.list.length, cats: deck.categories, xp: `play-${deck.code}`,
    lang: 'es', say: deck.say || null, path,
  });
}

function hubPage() {
  const qp = DECKS['que-prefieres'];
  const featured = qp.list.find((q) => q.c === 'dificiles') || qp.list[0];
  const games = ES_ORDER.map((slug) => {
    const g = GAMES[slug];
    const d = DECKS[slug];
    return `<li><a href="/es/play/${slug}" style="--ga:${g.colors.pa};--gb:${g.colors.pb}"><i></i><b>${esc(d.name)}</b><span>${esc(g.short)} ${d.list.length} ${d.kind === 'confess' ? 'frases' : 'preguntas'}.</span></a></li>`;
  }).join('');
  const inner = `<main id="story">
<div class="pg-wrap">
<header class="pg-head">
<p class="pg-kick"><i aria-hidden="true"></i>Gratis &middot; Resultados en vivo de todo el mundo</p>
<h1>Juegos de <span>conversación</span></h1>
<p class="pg-dek">Tres juegos para romper el hielo y conocer gente, con resultados en vivo de todo el mundo. Juega aquí o hazle las preguntas a alguien real en una llamada gratis.</p>
</header>
<section class="pg-sec" id="game" aria-labelledby="games-h"><h2 id="games-h">Elige un juego</h2><ul class="pg-games">${games}</ul></section>
<aside class="pg-cta" style="margin-top:28px" aria-label="Habla con alguien"><div><h2>${esc(qText(qp, featured))}</h2><p>Pregúntaselo a una persona real. Una llamada de voz gratis se abre con esta pregunta, en las dos pantallas.</p></div>${ctaRow(qp.code, featured.id)}${FINE}</aside>
<section class="pg-sec" aria-labelledby="why-h"><h2 id="why-h">Por qué funcionan</h2>
<p>La parte más difícil de hablar con alguien nuevo es el principio. Una buena pregunta lo resuelve: da a las dos personas algo concreto de qué hablar y, casi siempre, lleva a una historia. Estos juegos son eso, preguntas pensadas para empezar una conversación y que no se apague.</p>
<p>En ¿Qué prefieres? y Yo nunca nunca cada respuesta se suma a un resultado mundial en vivo, así que puedes ver si eres de la mayoría o de la minoría. Las preguntas para conocer a alguien no tienen respuesta correcta: solo sirven para que la otra persona hable de sí misma.</p>
</section>
${faqHtml(HUB.faq)}
<section class="pg-sec" aria-labelledby="en-h"><h2 id="en-h">¿Practicas inglés?</h2>
<p>Los mismos juegos y algunos más están <a href="/play/" hreflang="en">en inglés</a>: Would You Rather, This or That, Unpopular Opinions, Never Have I Ever y preguntas profundas. Son una forma sencilla de practicar inglés hablando con alguien real.</p>
</section>
</div>
</main>`;
  const p = {
    path: HUB.path, title: HUB.title, description: HUB.description, crumb: 'Juegos de conversación', faq: HUB.faq, collection: true,
    colors: { acc: '#ff5a4e', pa: '#ff5a4e', pb: '#3a6cff' },
    about: { '@type': 'Thing', name: 'Juegos de conversación' }, wordCount: S.words(inner),
    itemList: {
      '@type': 'ItemList', '@id': `${SITE}${HUB.path}#games`,
      itemListElement: ES_ORDER.map((slug, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/es/play/${slug}`, name: DECKS[slug].name })),
    },
  };
  return page(p, inner, { hub: true, xp: 'play-eshub', lang: 'es' });
}

const PAGES = [
  { path: HUB.path, name: 'Juegos de conversación (español)', description: HUB.description },
  ...ES_ORDER.map((slug) => ({ path: `/es/play/${slug}`, name: DECKS[slug].name, description: GAMES[slug].description })),
];

function build() {
  S.write('es/play/index.html', hubPage());
  for (const slug of ES_ORDER) S.write(`es/play/${slug}.html`, gamePage(slug));
  return PAGES.length;
}

module.exports = { build, PAGES, GAMES };
