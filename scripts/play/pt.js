'use strict';
// The Portuguese (Brazil) conversation games (/pt/play/): the words. The pages
// are built by scripts/play/local.js from these and the Portuguese decks
// (lang 'pt').
const { makeLocale } = require('./local');

const GAMES = {
  'voce-prefere': {
    title: '150 perguntas de Você prefere? com resultados ao vivo',
    description: 'Jogue Você prefere? com 150 perguntas engraçadas, difíceis e profundas. Escolha uma opção e veja ao vivo o que o resto do mundo escolheu.',
    h1: 'Você <span>prefere?</span>',
    crumb: 'Você prefere?',
    all: 'As 150 perguntas de Você prefere?',
    colors: { acc: '#ff5a4e', pa: '#ff5a4e', pb: '#3a6cff' },
    short: 'Duas opções, uma escolha e o resultado mundial ao vivo.',
    dek: 'Escolha entre duas opções impossíveis e veja na hora o que o resto do mundo escolheu. Depois, faça a mesma pergunta para uma pessoa real.',
    cta: ['Faça esta pergunta para uma pessoa real', 'Uma chamada de voz grátis abre com esta pergunta, nas duas telas.'],
    answers: [
      { q: 'Como se joga Você prefere?', a: 'Alguém apresenta duas opções e cada pessoa escolhe uma e explica o porquê. Aqui você escolhe com um toque e vê qual porcentagem do mundo escolheu o mesmo que você.' },
    ],
    how: [
      ['Leia as duas opções', '"Você prefere voar ou ficar invisível?"'],
      ['Escolha uma', 'Nada de ficar em cima do muro: tem que decidir.'],
      ['Compare', 'Veja o que o resto do mundo escolheu e defenda a sua resposta.'],
    ],
    intro: [
      'Você prefere? é o jogo de conversa mais simples que existe: duas opções, uma escolha e, quase sempre, uma boa história por trás de cada resposta. Funciona num primeiro encontro, com amigos, no trabalho ou numa chamada com alguém que você acabou de conhecer.',
      'Aqui estão 150 perguntas divididas em engraçadas, difíceis, profundas, de viagem, de comida e de superpoderes. Nenhuma é grosseira ou picante. Toque numa opção e veja ao vivo como o resto do mundo respondeu.',
    ],
    faq: [
      { q: 'Quais são as melhores perguntas de Você prefere?', a: 'As que não têm resposta óbvia, como "Você prefere poder voltar ao passado ou poder ver o futuro?" ou "Você prefere ter muito dinheiro e pouco tempo livre ou ter pouco dinheiro e muito tempo livre?". Elas fazem pensar e sempre rendem um bom debate.' },
      { q: 'O que significam as porcentagens?', a: 'Mostram que parte de todas as pessoas que responderam àquela pergunta escolheu cada opção. Elas aparecem quando 20 pessoas já responderam. Só os totais ficam guardados: nada identifica quem respondeu o quê.' },
      { q: 'Dá para jogar Você prefere com alguém online?', a: 'Sim. O TalkLive conecta você com outra pessoa adulta numa chamada de voz grátis. Se você começar por aqui, a pergunta em que estava aparece nas duas telas, as duas pessoas respondem e as respostas aparecem ao mesmo tempo.' },
      { q: 'Posso usar estas perguntas no meu site ou no meu grupo?', a: 'Sim. Elas são gratuitas sob a licença CC BY 4.0, com um link para o TalkLive, e o jogo pode ser incorporado em qualquer site com uma linha de HTML.' },
    ],
  },
  'eu-nunca': {
    title: 'Eu nunca: 120 frases para jogar com resultados ao vivo',
    description: '120 frases de Eu nunca sobre viagens, comida, internet, trabalho e micos. Responda e veja quantas pessoas no mundo já fizeram o mesmo.',
    h1: 'Eu <span>nunca</span>',
    crumb: 'Eu nunca',
    all: 'As 120 frases de Eu nunca',
    colors: { acc: '#d61f7c', pa: '#d61f7c', pb: '#2f2a44' },
    short: 'Confesse e descubra quantas pessoas já fizeram o mesmo.',
    dek: 'Responda com sinceridade: você já fez ou nunca fez. Depois veja quantas pessoas no mundo já fizeram o mesmo.',
    cta: ['Jogue com uma pessoa real', 'Uma chamada de voz grátis abre com esta frase, nas duas telas.'],
    answers: [
      { q: 'Como se joga Eu nunca?', a: 'Alguém diz "eu nunca" seguido de algo que nunca fez, e quem já fez tem que admitir e, claro, contar a história. Aqui você responde "Eu já" ou "Eu nunca" e vê qual porcentagem das pessoas já fez aquilo.' },
    ],
    how: [
      ['Diga a frase', '"Eu nunca perdi um voo."'],
      ['Confesse', 'Quem já fez, admite. E depois vem a história.'],
      ['Compare', 'Toque na sua resposta para ver quantas pessoas no mundo já fizeram isso.'],
    ],
    intro: [
      'Eu nunca é um jogo de confissões que já traz a próxima pergunta embutida: assim que alguém admite que já dormiu num aeroporto, todo mundo quer saber a história. Por isso funciona tão bem numa chamada longa, num grupo de conversa ou numa reunião de amigos.',
      'Todas as frases falam de viagens, comida, trabalho, internet e micos do dia a dia. Não tem nada sexual nem ligado a bebida, então dá para jogar com qualquer grupo de adultos ou com alguém que você acabou de conhecer.',
    ],
    faq: [
      { q: 'Quais são as regras do Eu nunca?', a: 'Cada pessoa, na sua vez, diz algo que nunca fez começando com "eu nunca". Quem já fez reconhece, tradicionalmente abaixando um dedo; quem fica sem dedos perde. A pontuação é opcional: o que importa são as histórias.' },
      { q: 'Precisa beber para jogar?', a: 'Não. Mesmo que muita gente jogue Eu nunca como jogo de bebida, aqui você só responde "Eu já" ou "Eu nunca", e nenhuma frase fala de álcool.' },
      { q: 'O que significam as porcentagens?', a: 'Mostram que parte de todas as pessoas que responderam àquela frase disse "Eu já". Elas aparecem quando 20 pessoas já responderam. Só os totais ficam guardados: nada identifica quem respondeu o quê.' },
      { q: 'Dá para jogar Eu nunca com alguém online?', a: 'Sim. O TalkLive conecta você com outra pessoa adulta numa chamada de voz grátis. Se você começar por aqui, a frase em que estava aparece nas duas telas, as duas pessoas respondem e as respostas aparecem ao mesmo tempo.' },
    ],
  },
  'perguntas-para-conhecer-alguem': {
    title: '150 perguntas para conhecer alguém (e quebrar o gelo)',
    description: '150 perguntas para conhecer alguém: fáceis, engraçadas e profundas, separadas por tema. Jogue com elas ou faça as perguntas numa chamada grátis.',
    h1: 'Perguntas para <span>conhecer alguém</span>',
    crumb: 'Perguntas para conhecer alguém',
    all: 'As 150 perguntas para conhecer alguém',
    colors: { acc: '#6b4cff', pa: '#6b4cff', pb: '#6b4cff' },
    short: 'Perguntas que vão além do "o que você faz?".',
    dek: 'Perguntas fáceis para começar, engraçadas para descontrair e profundas para quando já existe confiança. Tire uma, responda e passe a próxima para a outra pessoa.',
    cta: ['Faça numa chamada', 'Uma chamada de voz grátis abre com esta pergunta, nas duas telas.'],
    answers: [
      { q: 'Que perguntas fazer para conhecer alguém?', a: 'As que não se respondem com uma palavra e pedem uma lembrança ou uma preferência em vez de um dado: "O que te fez sorrir hoje?" funciona melhor do que "O que você faz?". Comece pelas fáceis e vá aprofundando aos poucos.' },
    ],
    how: [
      ['Tire uma pergunta', '"Qual é o seu programa perfeito para um domingo?"'],
      ['Responda também', 'Uma conversa em que só uma pessoa fala é uma entrevista.'],
      ['Siga o fio', 'A melhor pergunta quase sempre nasce da última resposta.'],
    ],
    intro: [
      'Conhecer alguém fica mais fácil com boas perguntas. As desta lista começam leves, como o programa perfeito para um domingo ou a música que você mais ouve, e vão ganhando profundidade: lembranças, sonhos e o que realmente importa.',
      'Servem para um primeiro encontro, para um grupo novo, para o trabalho ou para uma chamada com alguém que você não conhece. Duas regras: responda também e escute a resposta antes de pensar na próxima pergunta.',
    ],
    faq: [
      { q: 'Quais são boas perguntas para quebrar o gelo?', a: 'Perguntas fáceis e abertas sobre o agora: o que você fez hoje, que série está assistindo ou qual é o seu programa perfeito para um domingo. São confortáveis de responder e quase sempre puxam outra pergunta.' },
      { q: 'Como passar de uma conversa superficial para uma conversa profunda?', a: 'Aos poucos e cada um na sua vez. Comece com perguntas fáceis, siga com gostos e lembranças e deixe as mais profundas para quando já existir confiança. Se a outra pessoa responder com poucas palavras, volte para algo mais leve.' },
      { q: 'Posso fazer estas perguntas numa chamada com alguém que não conheço?', a: 'Sim. O TalkLive conecta você com outra pessoa adulta numa chamada de voz grátis. Se você começar por aqui, a pergunta em que estava aparece nas duas telas e qualquer uma das duas pessoas pode tirar a próxima.' },
    ],
  },
};

const HUB = {
  title: 'Jogos de conversa: Você prefere? e Eu nunca',
  description: 'Jogos de conversa grátis em português: Você prefere?, Eu nunca e perguntas para conhecer alguém, com resultados ao vivo do mundo todo.',
  faq: [
    { q: 'O que são jogos de conversa?', a: 'Jogos simples de perguntas que dão assunto: Você prefere?, Eu nunca e perguntas para conhecer alguém. Não precisam de cartas nem de preparação, por isso funcionam em encontros, chamadas, reuniões e grupos de conversa.' },
    { q: 'São grátis?', a: 'Sim. Todos os jogos são grátis e não precisam de cadastro. As perguntas também podem ser usadas em outros sites e apps sob a licença CC BY 4.0, com um link para esta página.' },
    { q: 'De onde vêm os resultados ao vivo?', a: 'De todas as pessoas que responderam à mesma pergunta nestas páginas, no widget ou dentro de uma chamada do TalkLive. Só os totais ficam guardados, e as porcentagens aparecem quando uma pergunta tem 20 respostas.' },
    { q: 'Posso jogar com uma pessoa real?', a: 'Sim. Em qualquer jogo, o botão de chamada conecta você com outra pessoa adulta numa chamada de voz grátis que começa com a pergunta em que você estava.' },
  ],
  kick: 'Grátis &middot; Resultados ao vivo do mundo todo',
  h1: 'Jogos de <span>conversa</span>',
  dek: 'Três jogos para quebrar o gelo e conhecer gente, com resultados ao vivo do mundo todo. Jogue aqui ou faça as perguntas para uma pessoa real numa chamada grátis.',
  chooseH: 'Escolha um jogo',
  featured: { slug: 'voce-prefere', cat: 'dificeis' },
  ctaP: 'Pergunte para uma pessoa real. Uma chamada de voz grátis abre com esta pergunta, nas duas telas.',
  whyH: 'Por que funcionam',
  why: [
    'A parte mais difícil de conversar com alguém novo é o começo. Uma boa pergunta resolve isso: dá às duas pessoas algo concreto para falar e, quase sempre, leva a uma história. Estes jogos são isso, perguntas pensadas para começar uma conversa e não deixar o papo morrer.',
    'No Você prefere? e no Eu nunca, cada resposta entra num resultado mundial ao vivo, então dá para ver se você está com a maioria ou com a minoria. As perguntas para conhecer alguém não têm resposta certa: servem só para a outra pessoa falar de si.',
  ],
  enH: 'Está aprendendo inglês?',
  enHtml: '<p>Os mesmos jogos e mais alguns estão <a href="/play/" hreflang="en">em inglês</a>: Would You Rather, This or That, Unpopular Opinions, Never Have I Ever e perguntas profundas. É um jeito simples de praticar inglês conversando com uma pessoa real.</p>',
  crumb: 'Jogos de conversa',
  pageName: 'Jogos de conversa (português)',
};

// The page's own words (HTML allowed where a value carries markup).
const T = {
  skip: 'Pular para o jogo', navL: 'Site', games: 'Jogos', home: 'Início', enGames: 'Jogos em inglês', safety: 'Segurança', talkNow: 'Falar agora',
  about: 'Quem somos', contact: 'Contato', privacy: 'Privacidade', terms: 'Termos', guidelines: 'Diretrizes da comunidade',
  footP: (y) => `&copy; ${y} TalkLive. Chat de voz e texto grátis, um a um, só para maiores de 18 anos. Perguntas reutilizáveis sob CC BY 4.0 com um link para talklive.app/pt/play/. Contato: info@talklive.app`,
  faqH: 'Perguntas frequentes', answersL: 'Respostas rápidas',
  ctaTalk: ['Toque para falar', 'Chamada de voz grátis, sem cadastro'], ctaChat: ['Ou converse por texto', 'Chat de texto ao vivo com uma pessoa real'],
  ctaL: 'Converse com alguém',
  fine: 'Grátis &middot; Sem conta &middot; Sem câmera &middot; Só maiores de 18 &middot; Pule ou denuncie quando quiser',
  listChoice: (a, b) => `${a} <em>ou</em> ${b}?`,
  listConfess: (a) => `Eu nunca ${a}.`,
  play: 'Jogar', playL: (name) => `Jogar ${name}`, cats: 'Categorias', all: 'Todas', of: 'de', or: 'ou',
  pick: 'Escolha uma opção para ver o que o resto do mundo escolheu.', ask: 'Faça a pergunta, responda também e tire a próxima.',
  next: 'Outra pergunta', share: 'Compartilhar',
  turn: '<b>Sua vez de perguntar.</b> Você já respondeu várias. Faça a próxima para uma pessoa real: ela vê a mesma pergunta, as duas pessoas respondem e as respostas aparecem juntas.',
  turnGo: 'Pergunte para uma pessoa real', turnNo: 'Continuar jogando',
  moreH: 'Mais jogos de conversa', enDesc: 'Would You Rather, This or That, Unpopular Opinions e mais, para praticar inglês.',
  kickPrompt: (n) => `${n} perguntas`, kickLive: 'Resultados ao vivo do mundo todo', howH: 'Como jogar',
  noun: { confess: ['frase', 'frases'], other: ['pergunta', 'perguntas'] },
  allP: (kind, pl) => `Todas as ${pl} do jogo, por categoria. Toque em "Jogar" em qualquer uma para colocá-la no cartão acima${kind === 'prompt' ? '' : ' e ver o resultado ao vivo'}.`,
  callH: 'Jogue com uma pessoa real',
  callP1: (noun) => `O TalkLive conecta você com outra pessoa adulta numa chamada de voz grátis: sem conta, sem câmera e sem número de telefone. Se você começar a chamada por esta página, a ${noun} em que estava aparece nas duas telas, então os primeiros dez segundos, justamente quando muitas chamadas entre pessoas desconhecidas ficam em silêncio, já têm assunto.`,
  callP2: (kind) => `${kind === 'prompt' ? 'Qualquer uma das duas pessoas pode tirar a próxima pergunta, e ela muda nas duas telas ao mesmo tempo.' : 'As duas pessoas respondem, as respostas aparecem juntas e depois é hora de explicar o porquê.'} Você pode pular para outra pessoa, bloquear ou denunciar com um toque, quando quiser.`,
  cite: (n) => `Uma das ${n} desta página`,
  embedH: 'Coloque este jogo no seu site',
  embedP: 'O jogo pode ser incorporado de graça em qualquer site com uma linha de HTML, e todas as perguntas estão numa API JSON gratuita. <a href="/play/api" hreflang="en">Ver a página para desenvolvedores</a> (em inglês).',
};

module.exports = makeLocale({ lang: 'pt', T, games: GAMES, hub: HUB });
