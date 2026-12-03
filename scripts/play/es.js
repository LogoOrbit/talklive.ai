'use strict';
// The Spanish conversation games (/es/play/): the words. The pages are built
// by scripts/play/local.js from these and the Spanish decks (lang 'es').
const { makeLocale } = require('./local');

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
  title: 'Juegos de conversación: ¿Qué prefieres? y Yo nunca nunca',
  description: 'Juegos de conversación gratis en español: ¿Qué prefieres?, Yo nunca nunca y preguntas para conocer a alguien, con resultados en vivo de todo el mundo.',
  faq: [
    { q: '¿Qué son los juegos de conversación?', a: 'Juegos sencillos de preguntas que dan algo de qué hablar: ¿Qué prefieres?, Yo nunca nunca y preguntas para conocer a alguien. No necesitan cartas ni preparación, por eso funcionan en citas, en llamadas, en reuniones y en grupos de chat.' },
    { q: '¿Son gratis?', a: 'Sí. Todos los juegos son gratis y no hace falta cuenta. Las preguntas también se pueden reutilizar en otras webs y apps bajo la licencia CC BY 4.0, con un enlace a esta página.' },
    { q: '¿De dónde salen los resultados en vivo?', a: 'De todas las personas que respondieron la misma pregunta en estas páginas, en el widget o dentro de una llamada de TalkLive. Solo se guardan totales, y los porcentajes aparecen cuando una pregunta tiene 20 respuestas.' },
    { q: '¿Puedo jugar con una persona real?', a: 'Sí. Toca «Hablar» en cualquier juego y TalkLive te conecta con otra persona adulta en una llamada de voz gratis que empieza con la pregunta en la que estabas.' },
  ],
  kick: 'Gratis &middot; Resultados en vivo de todo el mundo',
  h1: 'Juegos de <span>conversación</span>',
  dek: 'Tres juegos para romper el hielo y conocer gente, con resultados en vivo de todo el mundo. Juega aquí o hazle las preguntas a alguien real en una llamada gratis.',
  chooseH: 'Elige un juego',
  featured: { slug: 'que-prefieres', cat: 'dificiles' },
  ctaP: 'Pregúntaselo a una persona real. Una llamada de voz gratis se abre con esta pregunta, en las dos pantallas.',
  whyH: 'Por qué funcionan',
  why: [
    'La parte más difícil de hablar con alguien nuevo es el principio. Una buena pregunta lo resuelve: da a las dos personas algo concreto de qué hablar y, casi siempre, lleva a una historia. Estos juegos son eso, preguntas pensadas para empezar una conversación y que no se apague.',
    'En ¿Qué prefieres? y Yo nunca nunca cada respuesta se suma a un resultado mundial en vivo, así que puedes ver si eres de la mayoría o de la minoría. Las preguntas para conocer a alguien no tienen respuesta correcta: solo sirven para que la otra persona hable de sí misma.',
  ],
  enH: '¿Practicas inglés?',
  enHtml: '<p>Los mismos juegos y algunos más están <a href="/play/" hreflang="en">en inglés</a>: Would You Rather, This or That, Unpopular Opinions, Never Have I Ever y preguntas profundas. Son una forma sencilla de practicar inglés hablando con alguien real.</p>',
  crumb: 'Juegos de conversación',
  pageName: 'Juegos de conversación (español)',
};

// The page's own words (HTML allowed where a value carries markup).
const T = {
  skip: 'Saltar al juego', navL: 'Sitio', games: 'Juegos', home: 'Inicio', enGames: 'Juegos en inglés', safety: 'Seguridad', talkNow: 'Hablar ahora',
  about: 'Quiénes somos', contact: 'Contacto', privacy: 'Privacidad', terms: 'Términos', guidelines: 'Normas de la comunidad',
  footP: (y) => `&copy; ${y} TalkLive. Chat de voz y texto gratis, uno a uno, solo para mayores de 18 años. Preguntas reutilizables bajo CC BY 4.0 con un enlace a talklive.app/es/play/. Contacto: info@talklive.app`,
  faqH: 'Preguntas frecuentes', answersL: 'Respuestas breves',
  ctaTalk: ['Toca para hablar', 'Llamada de voz gratis, sin registro'], ctaChat: ['O chatea por texto', 'Chat de texto en vivo con una persona real'],
  ctaL: 'Habla con alguien',
  fine: 'Gratis &middot; Sin cuenta &middot; Sin cámara &middot; Solo mayores de 18 &middot; Salta o denuncia cuando quieras',
  listChoice: (a, b) => `¿${a} <em>o</em> ${b}?`,
  listConfess: (a) => `Yo nunca nunca ${a}.`,
  play: 'Jugar', playL: (name) => `Jugar a ${name}`, cats: 'Categorías', all: 'Todas', of: 'de', or: 'o',
  pick: 'Elige una opción para ver qué eligió el resto del mundo.', ask: 'Hazla, respóndela tú también y saca la siguiente.',
  next: 'Otra pregunta', share: 'Compartir',
  turn: '<b>Te toca preguntar.</b> Ya has respondido varias. Hazle la siguiente a una persona real: verá la misma pregunta, ambas personas responden y las respuestas aparecen juntas.',
  turnGo: 'Pregúntale a alguien real', turnNo: 'Seguir jugando',
  moreH: 'Más juegos de conversación', enDesc: 'Would You Rather, This or That, Unpopular Opinions y más, para practicar inglés.',
  kickPrompt: (n) => `${n} preguntas`, kickLive: 'Resultados en vivo de todo el mundo', howH: 'Cómo se juega',
  noun: { confess: ['frase', 'frases'], other: ['pregunta', 'preguntas'] },
  allP: (kind, pl) => `Todas las ${pl} del juego, por categoría. Toca «Jugar» en cualquiera para ponerla en la tarjeta de arriba${kind === 'prompt' ? '' : ' y ver el resultado en vivo'}.`,
  callH: 'Juega con alguien real',
  callP1: (noun) => `TalkLive te conecta con otra persona adulta en una llamada de voz gratis: sin cuenta, sin cámara y sin número de teléfono. Si empiezas la llamada desde esta página, la ${noun} en la que estabas aparece en las dos pantallas, así que los primeros diez segundos, justo cuando muchas llamadas entre desconocidos se quedan en silencio, ya tienen de qué hablar.`,
  callP2: (kind) => `${kind === 'prompt' ? 'Cualquiera de las dos personas puede sacar la siguiente pregunta, y cambia en las dos pantallas a la vez.' : 'Ambas personas responden, las dos respuestas aparecen a la vez y después toca explicar el porqué.'} Puedes pasar a otra persona, bloquear o denunciar con un toque, cuando quieras.`,
  cite: (n) => `Una de las ${n} de esta página`,
  embedH: 'Pon este juego en tu web',
  embedP: 'El juego se puede insertar gratis en cualquier web con una línea de HTML, y todas las preguntas están en una API JSON gratuita. <a href="/play/api" hreflang="en">Ver la página para desarrolladores</a> (en inglés).',
};

module.exports = makeLocale({ lang: 'es', T, games: GAMES, hub: HUB });
