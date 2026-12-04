'use strict';
/*
 * Every landing page and hub outside the Journal and the country guides:
 * /talk-to-strangers, /random-voice-chat, /random-text-chat, /safety,
 * /how-it-works and the rest listed in SLUGS.
 *
 * Like the country guides, each is written and designed on its own (its own
 * concept, layout, palette and type) rather than poured into the landing-page
 * template, and each answers a different question so none is a keyword
 * variant of another. They share the country guides' renderer
 * (scripts/countries/index.js): head, structured data, site bar, FAQ and
 * footer.
 */
const S = require('../journal/shared');
const { render } = require('../countries');

const SLUGS = [
  'talk-to-strangers', 'random-voice-chat', 'random-text-chat', 'anonymous-chat', 'random-call',
  'talk-to-someone', 'late-night-chat', 'make-friends-online', 'practice-english-speaking',
  'language-exchange', 'voice-chat-vs-video-chat', 'omegle-alternative',
  'ometv-alternative', 'chatroulette-alternative', 'monkey-app-alternative', 'emerald-chat-alternative',
  'how-it-works', 'safety', 'language-chat-guide', 'country-chat-guide', 'resources', 'android',
];
const TOPICS = SLUGS.map((slug) => require(`./${slug}`));

// Journal pieces that go deeper on each guide's question. Contextual links
// from the guides that already rank are how new articles get found.
const READING = {
  'talk-to-strangers': ['science-of-talking-to-strangers', 'how-to-end-a-conversation', 'introvert-guide-to-talking-to-strangers'],
  'random-voice-chat': ['why-a-call-beats-texting', 'phone-anxiety-how-to-get-comfortable-talking'],
  'random-text-chat': ['why-a-call-beats-texting', 'how-to-spot-a-bot-or-scam-in-random-chat'],
  'random-call': ['why-a-call-beats-texting', 'phone-anxiety-how-to-get-comfortable-talking'],
  'anonymous-chat': ['why-talking-to-strangers-feels-easier', 'how-to-spot-a-bot-or-scam-in-random-chat'],
  'talk-to-someone': ['loneliness-what-actually-helps', 'why-am-i-so-bored', 'lonely-after-moving-abroad'],
  'late-night-chat': ['why-am-i-so-bored', 'loneliness-what-actually-helps'],
  'make-friends-online': ['lonely-after-moving-abroad', 'introvert-guide-to-talking-to-strangers', 'what-to-talk-about-with-a-stranger'],
  'practice-english-speaking': ['how-to-practise-a-language-by-speaking', 'small-talk-around-the-world'],
  'language-exchange': ['small-talk-around-the-world', 'how-to-practise-a-language-by-speaking'],
  'language-chat-guide': ['small-talk-around-the-world', 'how-to-practise-a-language-by-speaking'],
  'country-chat-guide': ['small-talk-around-the-world', 'lonely-after-moving-abroad'],
  'omegle-alternative': ['what-happened-to-omegle', 'how-to-spot-a-bot-or-scam-in-random-chat'],
  'ometv-alternative': ['what-happened-to-omegle', 'why-a-call-beats-texting'],
  'chatroulette-alternative': ['what-happened-to-omegle', 'why-a-call-beats-texting'],
  'monkey-app-alternative': ['what-happened-to-omegle', 'why-a-call-beats-texting'],
  'emerald-chat-alternative': ['what-happened-to-omegle', 'why-a-call-beats-texting'],
  'voice-chat-vs-video-chat': ['why-a-call-beats-texting', 'phone-anxiety-how-to-get-comfortable-talking'],
  'safety': ['how-to-spot-a-bot-or-scam-in-random-chat', 'how-to-end-a-conversation'],
  'how-it-works': ['how-random-matchmaking-works', 'how-to-end-a-conversation'],
  'android': ['how-to-spot-a-bot-or-scam-in-random-chat', 'why-a-call-beats-texting'],
};

function readingFor(slug) {
  const { ARTICLES } = require('../journal');
  const picks = (READING[slug] || []).map((s) => ARTICLES.find((a) => a.slug === s)).filter(Boolean);
  if (!picks.length) return '';
  return `<aside class="c-guides" aria-label="From the Journal"><h2>Read more in the Journal</h2><ul>${picks
    .map((a) => `<li><a href="/blog/${a.slug}">${S.esc(a.h1)}</a></li>`).join('')}</ul></aside>`;
}

function asideFor(slug) {
  // Retired pages redirect (scripts/data/retired.js); link only the pages that still exist.
  const items = TOPICS.filter((t) => t.slug !== slug && !require('../data/retired').retiredTarget('/' + t.slug))
    .map((t) => `<li><a href="/${t.slug}">${S.esc(t.name)}</a></li>`).join('');
  return `${readingFor(slug)}<aside class="c-guides" aria-label="Other guides"><h2>More guides</h2><ul>${items}</ul></aside>`;
}

// Pages whose voice button should start the search with an interest already
// picked, so the people who arrive from them meet each other first. The value
// must be one of QUICK_INTERESTS in public/app.js.
const START_INTEREST = { 'practice-english-speaking': 'english' };

function build() {
  for (const t of TOPICS) {
    let html = render({ ...t, path: `/${t.slug}`, crumbs: [] }, asideFor(t.slug));
    if (START_INTEREST[t.slug]) html = html.split('/?talk=1&amp;').join(`/?talk=1&amp;interest=${START_INTEREST[t.slug]}&amp;`);
    S.write(`${t.slug}.html`, html);
  }
  return TOPICS.length;
}

module.exports = { build, TOPICS, SLUGS };
