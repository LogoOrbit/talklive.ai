'use strict';
/*
 * TalkLive conversation games: /play (the hub), each game and /play/api.
 *
 * A traffic engine of its own, independent of "random chat" searches: people
 * look for would-you-rather questions, conversation starters, deep questions,
 * this-or-that and never-have-i-ever in very large numbers, and the useful
 * answer to that search is a game you can play right now, with every
 * question listed in full, and with the live answer of everyone else who
 * played. The natural next step is the product: ask the question to a real
 * person. The call opens on that same question, on both screens
 * (public/play-call.js).
 *
 * The questions come from server/play/decks, the single source the API, the
 * widget and the in-call card also read, so a question has one id
 * everywhere: /play/would-you-rather#q12 is question 12 in the API too.
 *
 * The page works without JavaScript (every question is in the HTML);
 * public/play.js turns the card into the game, fetches the world's answers
 * and reports the experiment funnel (server/experiments.js).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const S = require('../journal/shared');
const SOCIAL = require('../data/social');
const { DECKS, ORDER, LOCAL_ORDER, text: qText } = require('../../server/play');
// What one item of a deck is called in running text.
const noun = (deck) => (deck.kind === 'confess' ? 'prompt' : deck.kind === 'opinion' ? 'opinion' : 'question');

const SITE = S.SITE;
const DATE = '2026-12-03';
// Share images (rendered by scripts/play/og.js). URLs built from a slug are
// not stamped by scripts/stamp-assets.js, so the cache-buster is computed here.
function ogUrl(file) {
  let v = '0';
  try { v = crypto.createHash('sha256').update(fs.readFileSync(path.join(S.PUBLIC, 'og', file))).digest('hex').slice(0, 10); } catch (_) { /* not rendered yet */ }
  return `${SITE}/og/${file}?v=${v}`;
}
const OG = { '/play/': ogUrl('play.png'), '/play/api': ogUrl('play.png') };
for (const slug of ORDER) OG[`/play/${slug}`] = ogUrl(`play-${slug}.png`);
for (const [lang, slugs] of Object.entries(LOCAL_ORDER)) {
  OG[`/${lang}/play/`] = ogUrl(`play-${lang}.png`);
  for (const slug of slugs) OG[`/${lang}/play/${slug}`] = ogUrl(`play-${slug}.png`);
}

// The same game in the other languages (hreflang), every way round: an
// English game and its counterparts share one set, as do the hubs.
const ALTERNATES = {};
const hubs = { en: '/play/' };
const sets = {}; // English slug -> { en, es, pt, ... }
for (const [lang, slugs] of Object.entries(LOCAL_ORDER)) {
  hubs[lang] = `/${lang}/play/`;
  for (const slug of slugs) {
    const en = DECKS[slug].pair;
    sets[en] = sets[en] || { en: `/play/${en}` };
    sets[en][lang] = `/${lang}/play/${slug}`;
  }
}
for (const set of [hubs, ...Object.values(sets)]) for (const p of Object.values(set)) ALTERNATES[p] = set;
function alternateLinks(pathname) {
  const alt = ALTERNATES[pathname];
  if (!alt) return '';
  return `${Object.entries(alt).map(([l, p]) => `<link rel="alternate" hreflang="${l}" href="${SITE}${p}" />\n`).join('')}<link rel="alternate" hreflang="x-default" href="${SITE}${alt.en}" />
`;
}
// Per page language: og:locale and the share image's alt text.
const OG_LOCALE = { en: 'en_US', es: 'es_ES', pt: 'pt_BR' };
const GAMES_OF = { en: 'TalkLive games', es: 'juegos de TalkLive', pt: 'jogos do TalkLive' };

const esc = S.esc;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Per game: colours, words and the questions people ask about it.
const GAMES = {
  'would-you-rather': {
    title: 'Would You Rather Questions: Play & See What Everyone Picked',
    description: `${DECKS['would-you-rather'].list.length} Would You Rather questions, from funny to impossible. Pick one, see live what the world chose, then ask a real stranger. Free, no sign-up.`,
    h1: 'Would You <span>Rather</span>',
    crumb: 'Would You Rather',
    colors: { acc: '#ff5a4e', pa: '#ff5a4e', pb: '#3a6cff' },
    short: 'Two options, one choice, and the live answer of everyone who played.',
    dek: 'Pick one. See what everyone else picked, live. Then ask a real person and find out why they chose the other one.',
    cta: ['Ask a real person this', 'A free voice call opens on this question, on both screens.'],
    answers: [
      { q: 'What is a good Would You Rather question?', a: 'A good one has two options that are close enough that people split, and different enough that each choice says something about the person. "Know the date of your death or the cause of it?" splits people almost in half, and everyone has a reason.' },
    ],
    how: [
      ['Read it out', 'One person reads the question. Everyone answers before anyone explains.'],
      ['Defend it', 'Each person gets one sentence on why. The fun is in the why, not the pick.'],
      ['Check the world', 'Tap your pick here to see what everyone else chose, and who is in the minority.'],
    ],
    intro: [
      'Would you rather is the oldest conversation game there is because it does two jobs at once. It is easy: anyone can answer in a second, with no wrong answer. And it is revealing: the reason someone gives for picking invisibility over flight tells you more than a direct question about them would.',
      'Every question here is one you can ask a stranger, a date, a coworker or a group chat. The hard ones are hard, the funny ones are silly, and none of them are crude. Tap a side to see the live split from everyone who has played.',
    ],
    faq: [
      { q: 'How do you play Would You Rather?', a: 'One person asks a question with two options, everyone picks one, and then each person explains their choice. There are no points and no wrong answers; the explanations are the game. With two people it works as a conversation; in a group it works best when people answer at the same time and then defend their pick.' },
      { q: 'Where do the percentages come from?', a: 'From everyone who has played on this page or inside a TalkLive call. Each answer is added to a running total for that question. Percentages appear once at least 20 people have answered, so an early 2 to 1 split is never shown as 67 percent. No account or personal data is stored with an answer.' },
      { q: 'What are good Would You Rather questions for adults?', a: 'Questions about real trade-offs: money against time, knowing against not knowing, comfort against adventure. The Hard choices and Deep categories are written for adults who want a real conversation. Nothing on this page is sexual or crude.' },
      { q: 'Can I play Would You Rather with a stranger?', a: 'Yes. Tap Ask a real person and TalkLive pairs you with another adult for a free voice call. The question you were on opens on both screens, both of you pick, and your answers are revealed together, which gives a call with a stranger a first minute that is not awkward.' },
      { q: 'Can I use these questions on my site, stream or app?', a: 'Yes. The questions are free to use with a credit link to TalkLive, through the free questions API or an embeddable widget. See the developer page for both.' },
    ],
  },
  'this-or-that': {
    title: 'This or That Questions: 150 Quick Picks With Live Results',
    description: `${DECKS['this-or-that'].list.length} This or That questions on food, travel, films, music and personality. Pick one, see the world's split live, then try them on a real person.`,
    h1: 'This <span>or</span> That',
    crumb: 'This or That',
    colors: { acc: '#ff8a00', pa: '#ff8a00', pb: '#00a99d' },
    short: 'Two words, one pick, a second each. The fastest way to learn someone.',
    dek: 'Coffee or tea. Beach or mountains. Call or text. Answer fast, then see how the rest of the world answered.',
    cta: ['Play This or That with a stranger', 'A free voice call opens on this question, on both screens.'],
    answers: [
      { q: 'What is This or That?', a: 'A rapid-fire game of two options, like coffee or tea, where you answer without thinking. Ten answers in a minute give a surprisingly complete picture of someone, and every pick is an easy follow-up question.' },
    ],
    how: [
      ['Go fast', 'Answer in under two seconds. Thinking ruins it.'],
      ['Stop on the surprises', 'When an answer surprises you, ask why. That is the conversation.'],
      ['Compare with everyone', 'Tap your pick to see the world\'s split live.'],
    ],
    intro: [
      'This or That is speed dating for opinions: two options, no explanation required, and the next one already coming. It is the game people use to break the ice on a first date, in a team meeting, in a group chat or on a stream, because nobody has to be clever to play it.',
      'The questions below are grouped so you can stay on food or jump to personality. Every one has a live result from everyone who answered it, so you can find out whether pineapple on pizza really divides the world.',
    ],
    faq: [
      { q: 'How do you play This or That?', a: 'One person reads two options and the other picks one immediately. Keep the pace high and stop only when an answer surprises you; that is where the conversation is. In a group, everyone points or calls their pick at the same time.' },
      { q: 'What are good This or That questions?', a: 'The best ones are fifty-fifty splits with a story behind them: call or text, sunrise or sunset, plan everything or wing it. The live results on this page show which ones really divide people.' },
      { q: 'Is This or That good for a first conversation?', a: 'It is one of the best openers there is, because every answer is easy and nothing is personal, yet each one gives the other person something to ask about. That is why TalkLive offers it inside calls with strangers.' },
      { q: 'Where do the percentages come from?', a: 'From everyone who answered the question here, in the widget on other sites, or inside a TalkLive call. Percentages appear once 20 people have answered. No personal data is stored with an answer.' },
    ],
  },
  'conversation-starters': {
    title: 'Conversation Starters: 215 Questions That Actually Work',
    description: `${DECKS['conversation-starters'].list.length} conversation starters for strangers, dates, friends and new people: easy openers, funny questions, what-ifs and deeper ones. Draw one at random.`,
    h1: 'Conversation <span>Starters</span>',
    crumb: 'Conversation Starters',
    colors: { acc: '#6b4cff', pa: '#6b4cff', pb: '#6b4cff' },
    short: 'Questions that are easy to answer and hard to answer in one word.',
    dek: 'Open questions that are easy to answer and impossible to answer with "fine". Draw one at random, or pick a kind.',
    cta: ['Try one on a real person', 'A free voice call opens on this question, on both screens.'],
    answers: [
      { q: 'What makes a good conversation starter?', a: 'It is easy to answer, it cannot be answered in one word, and it invites a story rather than a fact. "What is something you are looking forward to?" works; "Where are you from?" usually stops after one word.' },
    ],
    how: [
      ['Ask, then wait', 'Let the silence sit for three seconds. People need a moment to find a real answer.'],
      ['Follow the detail', 'The best follow-up picks one thing they said: "wait, why a llama?"'],
      ['Answer it yourself', 'Offer your own answer too. A conversation is a trade, not an interview.'],
    ],
    intro: [
      'Most conversations do not fail because people are boring. They fail because the first question was closed: where are you from, what do you do, how are you. Each has a one-word answer, and then both people are back where they started.',
      'Every starter here was chosen because it opens rather than closes. They are grouped from easy openers you can ask anyone to deeper ones for when the conversation is going well. Draw one at random above, or browse them all below.',
    ],
    faq: [
      { q: 'What is the best way to start a conversation with a stranger?', a: 'Start with something easy and open, like what made their day better or what they are into lately, and then follow the most specific thing they say. People enjoy being asked about details far more than about facts.' },
      { q: 'How do you keep a conversation going?', a: 'Ask about the detail, not the topic: if they mention a trip, ask what surprised them there. Share something of your own in return. And let a pause be a pause; the other person often fills it with the best part.' },
      { q: 'Are these conversation starters good for texting or dating?', a: 'Yes. The easy openers and the funny ones work well in text, and the get-to-know-someone and deeper sets suit a date or a long call. Avoid stacking several questions at once in a message; one good question gets a better answer.' },
      { q: 'Where can I practise talking to new people?', a: 'TalkLive pairs you with another adult for a free, anonymous voice call. If you start from this page, the question you were on opens on both screens, so neither of you has to think of the first thing to say.' },
    ],
  },
  'deep-questions': {
    title: 'Deep Questions to Ask: 120 Meaningful Conversation Prompts',
    description: `${DECKS['deep-questions'].list.length} deep questions to ask friends, a partner or a stranger: about values, people, the past, the future and the big questions. Free, draw one at random.`,
    h1: 'Deep <span>Questions</span>',
    crumb: 'Deep Questions',
    colors: { acc: '#2b48b5', pa: '#2b48b5', pb: '#2b48b5' },
    short: 'For when small talk is done and you want the real conversation.',
    dek: 'For when small talk is over. Questions about what people value, who shaped them and what they are still hoping for.',
    cta: ['Have a real conversation', 'A free voice call opens on this question, on both screens.'],
    answers: [
      { q: 'What is a deep question?', a: 'A question with no quick or polished answer, one the other person has to think about, such as "When do you feel most like yourself?" Deep questions work best once there is some trust, and when the asker answers too.' },
    ],
    how: [
      ['Earn it', 'Start lighter. A deep question lands better ten minutes in than in the first line.'],
      ['Go first', 'Answer it yourself first, honestly. It tells the other person this is safe.'],
      ['No fixing', 'Listen without solving. The question is the gift, not your advice.'],
    ],
    intro: [
      'Research on conversations between strangers keeps finding the same thing: people expect deep talk to be awkward, and then enjoy it more and feel closer afterwards than after small talk. The awkwardness is mostly in the anticipation.',
      'These questions are grouped by what they open up: who someone is, the people in their life, how they live, where they have been, where they are going, and the questions nobody can fully answer. Some are tender; skip any that are not right for the moment.',
    ],
    faq: [
      { q: 'What are good deep questions to ask?', a: 'Ones about values and experiences rather than opinions on the news: what they are proud of, who shaped them, what they would tell their younger self. The best deep questions make the other person feel understood, not tested.' },
      { q: 'Is it weird to ask a stranger a deep question?', a: 'Less than people fear. Studies of conversations between strangers found that both sides enjoyed deep conversations more than they predicted, and that people underestimate how much others want to go beyond small talk.' },
      { q: 'How do I ask a deep question without making it awkward?', a: 'Ask it after some easy conversation, say why you are curious, and offer your own answer. Give the other person room to answer lightly if they prefer; a deep question should be an invitation, not a demand.' },
      { q: 'Can I talk to a stranger about this?', a: 'Yes. TalkLive pairs you with another adult for a free, anonymous voice call. Starting from this page opens the call on the question you were on, and either of you can draw another or move on whenever you like.' },
    ],
  },
  'never-have-i-ever': {
    title: 'Never Have I Ever Questions: 120 Prompts With Live Results',
    description: `${DECKS['never-have-i-ever'].list.length} Never Have I Ever prompts on travel, food, work, the internet and awkward moments. Answer and see how many people have done it, live.`,
    h1: 'Never Have <span>I Ever</span>',
    crumb: 'Never Have I Ever',
    colors: { acc: '#d61f7c', pa: '#d61f7c', pb: '#2f2a44' },
    short: 'Confess, then find out how many people have done the same thing.',
    dek: 'Answer honestly: you have, or you never have. Then see how many people around the world have done the same thing.',
    cta: ['Play it with a stranger', 'A free voice call opens on this prompt, on both screens.'],
    answers: [
      { q: 'How does Never Have I Ever work?', a: 'Someone says "never have I ever" followed by something they have not done, and everyone who has done it admits it. Here you answer "I have" or "Never" and see what share of everyone else has done it.' },
    ],
    how: [
      ['Say it', 'Read the prompt: "Never have I ever missed a flight."'],
      ['Admit it', 'Anyone who has done it says so. Then comes the story.'],
      ['Compare', 'Tap your answer here to see how many people worldwide have done it too.'],
    ],
    intro: [
      'Never Have I Ever is a confession game with a built-in follow-up: the moment someone admits they have slept in an airport, everyone wants the story. That is why it works on a long call, in a group chat or at a party.',
      'Every prompt here is about everyday adventures and embarrassments: travel, food, work, the internet, daring moments. Nothing is sexual or crude, so it is safe for a team, a group chat or a call with a stranger. Answer honestly and see where you stand against everyone else.',
    ],
    faq: [
      { q: 'What are the rules of Never Have I Ever?', a: 'Players take turns saying something they have never done. Anyone who has done it admits it, traditionally by lowering a finger; the first person out of fingers loses. The scoring is optional; the stories are the point.' },
      { q: 'Are these questions clean?', a: 'Yes. Every prompt here is about travel, food, work, school, the internet and everyday awkward moments. None is sexual, and none involves drinking.' },
      { q: 'What do the percentages mean?', a: 'They show what share of everyone who answered that prompt said "I have". Results appear once 20 people have answered. Answers are counted as totals only; nothing identifies who answered what.' },
      { q: 'Can I play Never Have I Ever with someone online?', a: 'Yes. TalkLive pairs you with another adult for a free voice call. If you start here, the prompt you were on opens on both screens, you both answer, and the answers are revealed together.' },
    ],
  },
  'unpopular-opinions': {
    title: 'Unpopular Opinions: 150 Hot Takes, Agree or Disagree?',
    description: `${DECKS['unpopular-opinions'].list.length} unpopular opinions and hot takes about food, phones, work, manners and films. Agree or disagree, then see how many people side with you.`,
    h1: 'Unpopular <span>Opinions</span>',
    crumb: 'Unpopular Opinions',
    colors: { acc: '#c2410c', pa: '#13803d', pb: '#c92a2a' },
    short: 'Hot takes to agree or disagree with, and the live world split on each.',
    dek: 'Everyday hot takes on food, phones, work and manners. Agree or disagree, then find out whether your opinion is actually unpopular.',
    cta: ['Argue it out with a stranger', 'A free voice call opens on this opinion, on both screens.'],
    answers: [
      { q: 'What is an unpopular opinion?', a: 'An opinion most people disagree with, or are assumed to. Here every one has a live count, so you can see whether a take is really unpopular or only sounds it.' },
    ],
    how: [
      ['Read the take', '"Breakfast is the most overrated meal of the day."'],
      ['Pick a side', 'Agree or disagree. No sitting on the fence.'],
      ['See the split', 'Find out what share of people worldwide agree, and in your country.'],
    ],
    intro: [
      'An unpopular opinion is only fun when someone pushes back. Every take here is about everyday things, such as food, phones, work, manners, travel and films, so you can disagree loudly without anyone getting hurt.',
      'Tap Agree or Disagree and the live split shows whether the take really is unpopular, or whether everyone secretly agrees. Nothing here touches politics, religion or anyone\'s identity.',
    ],
    faq: [
      { q: 'What are some good unpopular opinions?', a: 'The best ones are about things everyone has a view on: "Cereal is a kind of soup", "Most films are too long", "Arriving early is as rude as arriving late". They are easy to argue either way, which is the point.' },
      { q: 'How do you play unpopular opinions?', a: 'One person reads a hot take, everyone says whether they agree, and whoever is in the minority has to defend their side. Online, you answer here and see how the world split.' },
      { q: 'What do the percentages mean?', a: 'They show what share of everyone who answered that opinion agreed with it. Results appear once 20 people have answered. Answers are counted as totals only; nothing identifies who answered what.' },
      { q: 'Can I argue about these with someone online?', a: 'Yes. TalkLive pairs you with another adult for a free voice call. Start here and the opinion you were on opens on both screens, you both answer, and the answers are revealed together.' },
    ],
  },
};

// --- Shared chrome ------------------------------------------------------------

function head(p) {
  const canonical = `${SITE}${p.path}`;
  const og = OG[p.path] || `${SITE}/og-image.png?v=74c36de039`;
  const lang = p.lang || 'en';
  const crumbs = p.crumbs || [{ name: 'Home', url: '/' }].concat(p.path === '/play/' ? [] : [{ name: 'Games', url: '/play/' }], [{ name: p.crumb, url: p.path }]);
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization', '@id': `${SITE}/#organization`, name: 'TalkLive', url: `${SITE}/`, sameAs: SOCIAL.SAME_AS,
        logo: { '@type': 'ImageObject', url: `${SITE}/favicon-192.png`, width: 192, height: 192 },
      },
      { '@type': 'WebSite', '@id': `${SITE}/#website`, url: `${SITE}/`, name: 'TalkLive', publisher: { '@id': `${SITE}/#organization` } },
      {
        '@type': p.collection ? 'CollectionPage' : 'WebPage', '@id': `${canonical}#webpage`, url: canonical, name: p.title, description: p.description,
        inLanguage: lang, datePublished: DATE, dateModified: DATE, wordCount: p.wordCount,
        about: p.about, isPartOf: { '@id': `${SITE}/#website` }, publisher: { '@id': `${SITE}/#organization` },
        primaryImageOfPage: { '@type': 'ImageObject', url: og, width: 1200, height: 630 },
      },
      ...(p.itemList ? [p.itemList] : []),
      {
        '@type': 'BreadcrumbList', '@id': `${canonical}#breadcrumb`,
        itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: `${SITE}${c.url}` })),
      },
      ...(p.faq && p.faq.length ? [{
        '@type': 'FAQPage', '@id': `${canonical}#faq`,
        mainEntity: p.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
      }] : []),
    ],
  };
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.description)}" />
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />
<meta name="theme-color" content="#fff8ee" />
<meta name="author" content="TalkLive" />
<link rel="canonical" href="${canonical}" />
${alternateLinks(p.path)}<meta property="og:type" content="website" />
<meta property="og:site_name" content="TalkLive" />
<meta property="og:title" content="${esc(p.ogTitle || p.title)}" />
<meta property="og:description" content="${esc(p.description)}" />
<meta property="og:url" content="${canonical}" />
<meta property="og:image" content="${og}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="${esc(p.crumb)} - ${GAMES_OF[lang] || GAMES_OF.en}" />
<meta property="og:locale" content="${OG_LOCALE[lang] || OG_LOCALE.en}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(p.ogTitle || p.title)}" />
<meta name="twitter:description" content="${esc(p.description)}" />
<meta name="twitter:image" content="${og}" />
<meta name="twitter:image:alt" content="${esc(p.crumb)} - ${GAMES_OF[lang] || GAMES_OF.en}" />
<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
<link rel="apple-touch-icon" href="/favicon-192.png" />
<link rel="manifest" href="/site.webmanifest" />
<link rel="preload" href="/fonts/mag/bricolage-grotesque-latin-700-normal.woff2" as="font" type="font/woff2" crossorigin />
<link rel="preload" href="/fonts/mag/bricolage-grotesque-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin />
<link rel="stylesheet" href="/journal.css?v=${S.CSS_VERSION}" />
<link rel="stylesheet" href="/play.css?v=ff82eef1f8" />
${p.colors ? `<style>:root{--acc:${p.colors.acc};--pa:${p.colors.pa};--pb:${p.colors.pb}}</style>` : ''}
<script defer src="/pwa.js?v=1b67671ca3"></script>
<script type="application/ld+json">${JSON.stringify(ld)}</script>
</head>`;
}

function bar(skipTo) {
  return `<a class="skip" href="#${skipTo}">Skip to the game</a>
<header class="c-bar">
  <a class="c-brand" href="/">TalkLive</a>
  <nav aria-label="Site"><a href="/play/">Games</a><a href="/random-voice-chat">Voice chat</a><a href="/random-text-chat">Text chat</a><a href="/safety">Safety</a><a class="c-bar-talk" href="/?talk=1&amp;utm_source=play" rel="nofollow">Talk now</a></nav>
</header>`;
}

function footer() {
  return `<footer class="j-foot">
  <nav aria-label="Legal"><a href="/about">About</a><a href="/contact">Contact</a><a href="/privacy">Privacy Policy</a><a href="/terms">Terms</a><a href="/community-guidelines">Community Guidelines</a><a href="/safety">Safety</a><a href="/blog/">Journal</a><a href="/">TalkLive home</a></nav>
  <p>&copy; ${new Date().getFullYear()} TalkLive. Free one-to-one voice and text chat for adults 18+. Questions free to reuse under CC BY 4.0 with a link to talklive.app/play/. Corrections: info@talklive.app</p>
</footer>`;
}

function faqHtml(list, heading) {
  return `<section class="c-faq" aria-labelledby="faq-h"><h2 id="faq-h">${esc(heading || 'Questions people ask')}</h2>${list
    .map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</section>`;
}

function answersHtml(list) {
  if (!list || !list.length) return '';
  return `<section class="c-answer" aria-label="Short answers">${list.map((x) => `<h2>${esc(x.q)}</h2><p>${esc(x.a)}</p>`).join('')}</section>`;
}

// The talk button carries the deck, so the call opens on the game; public/
// play.js adds the question the card is on (&q=) as the player moves.
function ctaRow(code, label, sub) {
  const talk = S.ctaTalk('play', label, sub).replace('/?talk=1&amp;utm_source=play', `/?talk=1&amp;deck=${code}&amp;utm_source=play`)
    .replace('data-tl-go="talk"', 'data-tl-go="talk" data-pg-talk');
  return `<div class="tl-go-row">${talk}${S.ctaChat('play', 'Or chat by text', 'Live text chat with a real person')}</div>`;
}

function otherGames(slug) {
  return `<section class="pg-sec" aria-labelledby="more-h"><h2 id="more-h">More conversation games</h2><ul class="pg-games">${ORDER.filter((s) => s !== slug).map((s) => {
    const g = GAMES[s];
    return `<li><a href="/play/${s}" style="--ga:${g.colors.pa};--gb:${g.colors.pb}"><i></i><b>${esc(DECKS[s].name)}</b><span>${esc(g.short)}</span></a></li>`;
  }).join('')}<li><a href="/play/api" style="--ga:#1d1630;--gb:#9a90b8"><i></i><b>Questions API &amp; widget</b><span>Put these games on your site, stream or app, free.</span></a></li></ul></section>`;
}

// --- A game page --------------------------------------------------------------

function itemHtml(deck, q) {
  let body;
  if (deck.kind === 'choice') {
    body = deck.slug === 'would-you-rather'
      ? `<span class="pg-la">${esc(q.a)}</span> <em>or</em> <span class="pg-lb">${esc(q.b)}</span>?`
      : `<span class="pg-la">${esc(q.a)}</span> <em>or</em> <span class="pg-lb">${esc(q.b)}</span>?`;
  } else if (deck.kind === 'confess') {
    body = `Never have I ever <span class="pg-la">${esc(q.a)}</span>.`;
  } else {
    body = `<span class="pg-la">${esc(q.a)}</span>`;
  }
  return `<li id="q${q.id}" data-id="${q.id}" data-c="${q.c}"><span class="pg-num">${q.id}</span><span>${body}</span><button type="button" class="pg-play" data-play="${q.id}">Play</button></li>`;
}

function gameCard(deck, first) {
  const choice = deck.kind !== 'prompt';
  const opts = choice
    ? (deck.kind === 'confess' ? ['I have', 'Never'] : deck.kind === 'opinion' ? ['Agree', 'Disagree']
      : deck.slug === 'would-you-rather' ? [cap(first.a), cap(first.b)] : [first.a, first.b])
    : null;
  const qLine = deck.kind === 'prompt' || deck.kind === 'opinion' ? first.a
    : deck.kind === 'confess' ? `Never have I ever ${first.a}.`
      : deck.slug === 'would-you-rather' ? 'Would you rather…' : 'This or that?';
  const cats = Object.entries(deck.categories);
  return `<section class="pg-game" id="game" aria-label="Play ${esc(deck.name)}">
<div class="pg-cats" role="group" aria-label="Categories"><button type="button" data-c="" aria-pressed="true">All</button>${cats.map(([k, v]) => `<button type="button" data-c="${k}" aria-pressed="false">${esc(v)}</button>`).join('')}</div>
<div class="pg-card" id="pgCard" data-id="${first.id}">
<p class="pg-qk"><span id="pgCat">${esc(deck.categories[first.c])}</span><span id="pgNum">#${first.id} of ${deck.list.length}</span></p>
<p class="pg-q" id="pgQ">${esc(qLine)}</p>
${choice ? `<div class="pg-opts${deck.kind === 'opinion' ? ' pg-two' : ''}" id="pgOpts"><button type="button" class="pg-opt pg-a" data-i="0"><span class="pg-bar"></span><span class="pg-lab">${esc(opts[0])}</span><span class="pg-pc"></span></button>${deck.kind === 'opinion' ? '' : '<span class="pg-or">or</span>'}<button type="button" class="pg-opt pg-b" data-i="1"><span class="pg-bar"></span><span class="pg-lab">${esc(opts[1])}</span><span class="pg-pc"></span></button></div>` : ''}
<p class="pg-n" id="pgN" aria-live="polite">${choice ? 'Pick one to see what everyone else chose.' : 'Ask it, answer it yourself, then draw the next one.'}</p>
<div class="pg-tools"><button type="button" class="pg-next" id="pgNext">Next question <span aria-hidden="true">&rarr;</span></button><div class="pg-side"><button type="button" class="pg-ghost" id="pgShare"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><path d="m16 6-4-4-4 4"/><path d="M12 2v13"/></svg>Share</button></div></div>
<span class="pg-toast" id="pgToast" role="status"></span>
</div>
<div class="pg-turn" id="pgTurn" hidden><p><b>Your turn to ask.</b> You have answered a few. Ask the next one to a real person: they see the same question, you both answer, and the answers show up together.</p><div class="pg-row"><a class="pg-go" href="/?talk=1&amp;deck=${deck.code}&amp;utm_source=play" rel="nofollow" data-pg-talk data-pg-turn-go>Ask a real person</a><button type="button" id="pgTurnNo">Keep playing</button></div></div>
</section>`;
}

function gamePage(slug) {
  const deck = DECKS[slug];
  const g = GAMES[slug];
  const path = `/play/${slug}`;
  const first = deck.list[0];
  const byCat = Object.entries(deck.categories).map(([k, v]) => [k, v, deck.list.filter((q) => q.c === k)]);
  const exampleQs = deck.list.filter((_, i) => i % Math.ceil(deck.list.length / 3) === 0).slice(0, 3).map((q) => qText(deck, q));
  const inner = `<main id="story">
<div class="pg-wrap">
<header class="pg-head">
<p class="pg-kick"><i aria-hidden="true"></i>${deck.kind === 'prompt' ? `${deck.list.length} questions` : 'Live results from players worldwide'}</p>
<h1>${g.h1}</h1>
<p class="pg-dek">${esc(g.dek)}</p>
</header>
${gameCard(deck, first)}
<aside class="pg-cta" id="pgCta" aria-label="Talk to someone"><div><h2>${esc(g.cta[0])}</h2><p>${esc(g.cta[1])}</p></div>${ctaRow(deck.code, 'Tap to Talk', 'Free voice call, no sign-up')}<p class="pg-fine">Free &middot; No account &middot; No camera &middot; Adults 18+ &middot; Skip or report anytime</p></aside>
${answersHtml(g.answers)}
<section class="pg-sec" aria-labelledby="about-h"><h2 id="about-h">How to play ${esc(deck.name)}</h2>
${g.intro.map((p) => `<p>${esc(p)}</p>`).join('\n')}
<ol class="pg-steps">${g.how.map(([b, t]) => `<li><b>${esc(b)}</b>${esc(t)}</li>`).join('')}</ol>
</section>
<section class="pg-sec" id="all" aria-labelledby="all-h"><h2 id="all-h">All ${deck.list.length} ${esc(deck.name)}${deck.kind === 'opinion' ? '' : ` ${noun(deck)}s`}</h2>
<p>Every ${noun(deck)} in the game, by category. Press Play on any of them to put it on the card above${deck.kind === 'prompt' ? '' : ' and see the live result'}.</p>
<ul class="pg-toc">${byCat.map(([k, v, list]) => `<li><a href="#cat-${k}">${esc(v)} (${list.length})</a></li>`).join('')}</ul>
${byCat.map(([k, v, list]) => `<h3 id="cat-${k}">${esc(v)}</h3>\n<ol class="pg-list">${list.map((q) => itemHtml(deck, q)).join('')}</ol>`).join('\n')}
</section>
<section class="pg-sec" aria-labelledby="call-h"><h2 id="call-h">Play it with a stranger</h2>
<p>TalkLive pairs you with another adult for a free voice call: no account, no camera and no phone number. Start the call from this page and the ${noun(deck)} you were on opens on both screens, so the first ten seconds, the ones where most calls between strangers die in silence, already have something in them.</p>
<p>${deck.kind === 'prompt' ? 'Either of you can draw the next question, and it changes on both screens at once.' : 'You both answer, the two answers appear together, and then you find out why the other person picked the opposite.'} Skip the person, block or report in one tap, whenever you want.</p>
<blockquote class="pg-quote">${esc(exampleQs[0] || '')}<cite>One of the ${deck.list.length} on this page</cite></blockquote>
</section>
${faqHtml(g.faq)}
${otherGames(slug)}
<section class="pg-sec" aria-labelledby="embed-h"><h2 id="embed-h">Put this game on your site</h2>
<p>Bloggers, streamers, community managers and app makers use these questions. The game is free to embed with one line of HTML, and every question is in a free JSON API. <a href="/play/api">See the developer page</a>.</p>
</section>
</div>
</main>`;
  const page = {
    path, title: g.title, description: g.description, crumb: g.crumb, faq: g.faq, colors: g.colors,
    about: { '@type': 'Thing', name: `${deck.name} questions` },
    wordCount: S.words(inner),
  };
  const data = JSON.stringify({ deck: deck.code, slug, kind: deck.kind, total: deck.list.length, cats: deck.categories, xp: `play-${deck.code}` }).replace(/</g, '\\u003c');
  return `${head(page)}
<body class="pg pg-${deck.code}">
${bar('game')}
${inner}
${footer()}
<script type="application/json" id="pgData">${data}</script>
<script defer src="/play.js?v=3dcb588a52"></script>
</body>
</html>
`;
}

// --- The hub ------------------------------------------------------------------

const HUB_FAQ = [
  { q: 'What are conversation games?', a: 'Simple question games that give people something to talk about: Would You Rather, This or That, Never Have I Ever, conversation starters and deep questions. They need no board, no cards and no preparation, which is why they work on dates, on calls, in team meetings and in group chats.' },
  { q: 'Are these games free?', a: 'Yes. Every game is free to play here with no account. The questions are also free to reuse on other sites and apps under CC BY 4.0, with a link back to this page.' },
  { q: 'Where do the live results come from?', a: 'From everyone who answered the same question on these pages, in the embeddable widget or inside a TalkLive call. Only running totals are kept, and percentages appear once 20 people have answered a question.' },
  { q: 'Can I play with a real person?', a: 'Yes. Tap Talk on any game and TalkLive pairs you with another adult for a free voice call that opens on the question you were on. Both of you see it, both answer, and either can draw the next one.' },
];

function hubPage() {
  const games = ORDER.map((slug) => {
    const g = GAMES[slug];
    const d = DECKS[slug];
    return `<li><a href="/play/${slug}" style="--ga:${g.colors.pa};--gb:${g.colors.pb}"><i></i><b>${esc(d.name)}</b><span>${esc(g.short)} ${d.list.length} ${noun(d)}s.</span></a></li>`;
  }).join('');
  const wyr = DECKS['would-you-rather'];
  const featured = wyr.list.find((q) => q.c === 'hard') || wyr.list[0];
  const inner = `<main id="story">
<div class="pg-wrap">
<header class="pg-head">
<p class="pg-kick"><i aria-hidden="true"></i>Free &middot; No sign-up &middot; Live world results</p>
<h1>Conversation <span>Games</span></h1>
<p class="pg-dek">Question games for two people or twenty: play here, see how the world answered, then take the question to a real person.</p>
</header>
<section class="pg-sec" style="margin-top:28px" aria-labelledby="games-h"><h2 id="games-h">Pick a game</h2><ul class="pg-games">${games}<li><a href="/play/api" style="--ga:#1d1630;--gb:#9a90b8"><i></i><b>Questions API &amp; widget</b><span>All ${ORDER.reduce((n, s) => n + DECKS[s].list.length, 0)} questions as free JSON, and a one-line embed for your site.</span></a></li></ul></section>
<aside class="pg-cta" style="margin-top:28px" aria-label="Talk to someone"><div><h2>Would you rather ${esc(featured.a)} or ${esc(featured.b)}?</h2><p>Ask a real person. A free voice call opens on this question, on both screens.</p></div><div class="tl-go-row">${S.ctaTalk('play', 'Tap to Talk', 'Free voice call, no sign-up').replace('/?talk=1&amp;utm_source=play', `/?talk=1&amp;deck=wyr&amp;q=${featured.id}&amp;utm_source=play`)}</div><p class="pg-fine">Free &middot; No account &middot; No camera &middot; Adults 18+</p></aside>
<section class="pg-sec" aria-labelledby="why-h"><h2 id="why-h">Why questions beat small talk</h2>
<p>Small talk asks for facts: where are you from, what do you do. Facts end in a word. A good question asks for a choice or a story, and a choice always has a reason behind it. That is all these games are: a supply of good questions, and a reason to ask them.</p>
<p>They also take the pressure off. When a conversation is "just a game", nobody has to be interesting on demand, and the awkward first minute, the one where most calls between strangers end, has something in it from the start.</p>
<ol class="pg-steps"><li><b>Play solo</b>Answer here and see the live split from everyone who played.</li><li><b>Play together</b>Read them out in class, on a date, in a meeting or a group chat.</li><li><b>Play with a stranger</b>Start a free TalkLive call and the question opens on both screens.</li></ol>
</section>
${faqHtml(HUB_FAQ)}
</div>
</main>`;
  const page = {
    path: '/play/', title: 'Conversation Games: Would You Rather, This or That & More',
    ogTitle: 'Conversation Games - TalkLive',
    description: 'Free conversation games with live world results: Would You Rather, This or That, Never Have I Ever, conversation starters and deep questions.',
    crumb: 'Games', faq: HUB_FAQ, collection: true,
    about: { '@type': 'Thing', name: 'Conversation games' },
    itemList: {
      '@type': 'ItemList', '@id': `${SITE}/play/#games`,
      itemListElement: ORDER.map((slug, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/play/${slug}`, name: DECKS[slug].name })),
    },
    wordCount: S.words(inner),
  };
  const data = JSON.stringify({ hub: true, xp: 'play-hub' });
  return `${head(page)}
<body class="pg pg-hub">
${bar('games-h')}
${inner}
${footer()}
<script type="application/json" id="pgData">${data}</script>
<script defer src="/play.js?v=3dcb588a52"></script>
</body>
</html>
`;
}

// --- The developer page -----------------------------------------------------------

function apiPage() {
  const total = ORDER.reduce((n, s) => n + DECKS[s].list.length, 0);
  const faq = [
    { q: 'Is the questions API really free?', a: 'Yes, including for commercial use. The only condition is the CC BY 4.0 licence: show a visible credit, "Questions by TalkLive", linking to https://talklive.app/play/ wherever the questions appear.' },
    { q: 'Do I need an API key?', a: 'No. Requests are anonymous and limited to 120 a minute per IP address, which is plenty for a bot or an app that caches. If you need more, cache the full deck: GET /api/v1/questions/{deck} returns every question at once.' },
    { q: 'Will question ids change?', a: 'No. Ids are permanent: new questions are only ever added at the end, and a retired question keeps its id and simply stops being served. You can store ids safely.' },
    { q: 'Does the widget track my visitors?', a: 'No. The widget sets no cookies and loads no third-party scripts. It records that it was shown and which site embedded it, and counts answers as totals, with nothing that identifies a person.' },
  ];
  const deckRows = ORDER.map((slug) => {
    const d = DECKS[slug];
    return `<tr><td><code>${slug}</code></td><td>${esc(d.name)}</td><td>${d.list.length}</td><td>${Object.keys(d.categories).map((k) => `<code>${k}</code>`).join(' ')}</td></tr>`;
  }).join('');
  const inner = `<main id="story">
<div class="pg-wrap">
<header class="pg-head">
<p class="pg-kick"><i aria-hidden="true"></i>Free &middot; No key &middot; CC BY 4.0</p>
<h1>Questions <span>API</span> &amp; Widget</h1>
<p class="pg-dek">${total} conversation questions as free JSON, and a one-line widget with live world results. For Discord bots, streams, apps and sites.</p>
</header>
<section class="pg-sec" id="widget" aria-labelledby="w-h"><h2 id="w-h">The widget: one line of HTML</h2>
<p>Paste this where you want the game. It shows a question, lets your visitors answer, shows them what the world picked, and draws the next one. No cookies, no tracking scripts, about 6 kB.</p>
<pre class="pg-code">&lt;iframe src="https://talklive.app/embed/would-you-rather" width="100%" height="330"
  style="border:0;max-width:520px" title="Would You Rather" loading="lazy"&gt;&lt;/iframe&gt;</pre>
<p>Use any game in place of <code>would-you-rather</code>: <code>this-or-that</code>, <code>never-have-i-ever</code>, <code>conversation-starters</code>, <code>deep-questions</code>. Add <code>?theme=dark</code> for a dark card and <code>?cat=funny</code> to stay in one category.</p>
<iframe class="pg-embed-demo" src="/embed/would-you-rather" title="Would You Rather widget preview" loading="lazy"></iframe>
</section>
<section class="pg-sec" id="api" aria-labelledby="a-h"><h2 id="a-h">The API</h2>
<p>JSON over HTTPS, no key, CORS open to every origin, 120 requests a minute per IP.</p>
<table><thead><tr><th>Request</th><th>Returns</th></tr></thead><tbody>
<tr><td><code>GET /api/v1/questions</code></td><td>The decks, their sizes and categories</td></tr>
<tr><td><code>GET /api/v1/questions/{deck}/random</code></td><td>Random questions. <code>count</code> (1 to 10), <code>category</code>, <code>exclude</code> (ids, comma-separated)</td></tr>
<tr><td><code>GET /api/v1/questions/{deck}/{id}</code></td><td>One question, with its live vote split for two-option decks</td></tr>
<tr><td><code>GET /api/v1/questions/{deck}</code></td><td>The whole deck, optionally one <code>category</code>; cache it</td></tr>
</tbody></table>
<pre class="pg-code">curl https://talklive.app/api/v1/questions/would-you-rather/random?count=1

{
  "attribution": { "text": "Questions by TalkLive", "url": "https://talklive.app/play/would-you-rather?utm_source=api" },
  "items": [{
    "id": 42, "deck": "would-you-rather", "category": "hard", "categoryName": "Hard choices",
    "text": "Would you rather ... or ...?",
    "url": "https://talklive.app/play/would-you-rather#q42",
    "options": ["...", "..."],
    "votes": { "total": 1234, "percent": [58, 42] }
  }]
}</pre>
<table><thead><tr><th>Deck</th><th>Game</th><th>Questions</th><th>Categories</th></tr></thead><tbody>${deckRows}</tbody></table>
</section>
<section class="pg-sec" aria-labelledby="l-h"><h2 id="l-h">Licence and credit</h2>
<p>The questions are © TalkLive and licensed under Creative Commons Attribution 4.0 (CC BY 4.0): use them anywhere, including commercially, translate and adapt them, as long as you show a visible credit, <b>Questions by TalkLive</b>, linking to <a href="/play/">talklive.app/play</a>. The widget carries its credit itself.</p>
<p>Questions are written for adults and kept clean: nothing sexual, nothing about drinking, nothing that targets a group. Ids never change.</p>
</section>
${faqHtml(faq)}
${otherGames('')}
</div>
</main>`;
  const page = {
    path: '/play/api', title: 'Free Questions API & Embed Widget - Would You Rather & More',
    ogTitle: 'Free Questions API & Embed Widget - TalkLive',
    description: `${total} conversation questions as a free JSON API and a one-line embeddable widget: Would You Rather, This or That, Never Have I Ever and more.`,
    crumb: 'Questions API', faq,
    about: { '@type': 'Thing', name: 'Free questions API' },
    wordCount: S.words(inner),
  };
  return `${head(page)}
<body class="pg pg-api">
${bar('widget')}
${inner}
${footer()}
<script type="application/json" id="pgData">${JSON.stringify({ api: true, xp: 'api' })}</script>
<script defer src="/play.js?v=3dcb588a52"></script>
</body>
</html>
`;
}

const PAGES = [
  { path: '/play/', name: 'Conversation Games', description: 'Free conversation games with live world results.' },
  ...ORDER.map((slug) => ({ path: `/play/${slug}`, name: DECKS[slug].name, description: GAMES[slug].description })),
  { path: '/play/api', name: 'Questions API & widget', description: 'Free JSON API and embeddable widget for the questions.' },
];

function build() {
  S.write('play/index.html', hubPage());
  for (const slug of ORDER) S.write(`play/${slug}.html`, gamePage(slug));
  S.write('play/api.html', apiPage());
  return PAGES.length;
}

module.exports = { build, PAGES, GAMES, head, esc, cap, SITE, DATE };
