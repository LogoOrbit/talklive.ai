'use strict';
/*
 * Acquisition experiments: every new traffic engine, landing-page concept,
 * distribution mechanism and product-led growth idea gets an entry here, and
 * is judged by the same funnel and the same rules.
 *
 * How attribution works
 * - An experiment's id (optionally ".variant") is a "tag". A browser that
 *   first arrives through an experiment keeps that tag as its first touch
 *   (localStorage "tl_acq", public/play.js and public/app.js) and sends it
 *   with every register, so the server can attribute what happens next.
 * - Every step is a daily counter in the normal analytics store, named
 *   xp_<tag>_<step>, so the existing traffic report, dashboard export and
 *   Monday digest can read it with nothing new to persist.
 *
 * Steps, in funnel order
 *   land    a person (not a crawler) viewed the experiment's page or widget
 *   engage  they used it (voted, drew a question, opened a card)
 *   share   they shared it
 *   cta     they pressed "talk to someone" on it
 *   start   a search for a partner started with this first touch
 *   match   they were matched with someone
 *   real    the conversation passed the real-conversation threshold
 *   brief   it ended before that
 *   return  the browser came back on a later day
 *
 * Decision rule (scoreExperiment): nothing is judged before `minLand` people
 * and `minDays` days. Then real conversations per 1,000 landings decides:
 * below `kill` the experiment should be switched off or reworked, above
 * `scale` it deserves more pages, placement or promotion. In between: keep
 * collecting. The numbers are starting points; each entry can override them.
 */

const STEPS = ['land', 'engage', 'share', 'cta', 'start', 'match', 'real', 'brief', 'return'];
const CLIENT_STEPS = new Set(['land', 'engage', 'share', 'cta', 'return']);

const DEFAULT_RULE = { minLand: 400, minDays: 14, kill: 2, scale: 15 };

const EXPERIMENTS = [
  {
    id: 'play-wyr', name: 'Would You Rather game page', channel: 'SEO tool', started: '2026-12-03', status: 'running',
    page: '/play/would-you-rather', variants: ['a', 'b'],
    hypothesis: 'A live-results Would You Rather game ranks for a question-game search market TalkLive has no presence in, and some players take a question to a real stranger.',
  },
  {
    id: 'play-tot', name: 'This or That game page', channel: 'SEO tool', started: '2026-12-03', status: 'running',
    page: '/play/this-or-that', variants: ['a', 'b'],
    hypothesis: 'Quick two-word votes get shared on stories and chats and pull new visitors.',
  },
  {
    id: 'play-cs', name: 'Conversation starters generator', channel: 'SEO tool', started: '2026-12-03', status: 'running',
    page: '/play/conversation-starters', variants: ['a', 'b'],
    hypothesis: 'People looking for something to say are the people most likely to try saying it to someone.',
  },
  {
    id: 'play-deep', name: 'Deep questions page', channel: 'SEO tool', started: '2026-12-03', status: 'running',
    page: '/play/deep-questions', variants: ['a', 'b'],
    hypothesis: 'Deep-question searchers want a real conversation, which is the product.',
  },
  {
    id: 'play-nhie', name: 'Never Have I Ever page', channel: 'SEO tool', started: '2026-12-03', status: 'running',
    page: '/play/never-have-i-ever', variants: ['a', 'b'],
    hypothesis: 'A party-game search market with live "how many people have" results.',
  },
  {
    id: 'play-hot', name: 'Unpopular opinions page', channel: 'SEO tool', started: '2026-12-03', status: 'running',
    page: '/play/unpopular-opinions', variants: ['a', 'b'],
    hypothesis: 'Hot takes are made to be argued about, and the world split shows whether one really is unpopular; "argue it out on a call" is the product.',
  },
  {
    id: 'play-hub', name: 'Conversation games hub', channel: 'SEO tool', started: '2026-12-03', status: 'running',
    page: '/play',
    hypothesis: 'A hub that ranks for "conversation games" and routes to the games.',
  },
  {
    id: 'play-esqp', name: '¿Qué prefieres? (Spanish) page', channel: 'SEO tool (Spanish)', started: '2026-12-03', status: 'running',
    page: '/es/play/que-prefieres', variants: ['a', 'b'],
    hypothesis: 'Spanish searchers look for "preguntas de qué prefieres" in large numbers and few results let them play; Spanish speakers who play get matched in Spanish.',
  },
  {
    id: 'play-esyn', name: 'Yo nunca nunca (Spanish) page', channel: 'SEO tool (Spanish)', started: '2026-12-03', status: 'running',
    page: '/es/play/yo-nunca-nunca', variants: ['a', 'b'],
    hypothesis: '"Yo nunca nunca" is searched as a party game; a clean, live-results version ranks and feeds Spanish voice calls.',
  },
  {
    id: 'play-escon', name: 'Preguntas para conocer a alguien page', channel: 'SEO tool (Spanish)', started: '2026-12-03', status: 'running',
    page: '/es/play/preguntas-para-conocer-a-alguien', variants: ['a', 'b'],
    hypothesis: 'People searching for questions to get to know someone are about to talk to someone; a call that opens on the question is the next step.',
  },
  {
    id: 'play-eshub', name: 'Spanish conversation games hub', channel: 'SEO tool (Spanish)', started: '2026-12-03', status: 'running',
    page: '/es/play/',
    hypothesis: 'A Spanish hub that ranks for "juegos de conversación" and routes to the Spanish games.',
  },
  {
    id: 'play-ptvp', name: 'Você prefere? (Portuguese) page', channel: 'SEO tool (Portuguese)', started: '2026-12-03', status: 'running',
    page: '/pt/play/voce-prefere', variants: ['a', 'b'],
    hypothesis: 'Brazilian searchers look for "perguntas de você prefere" in large numbers and the results are static lists; a playable version with live results ranks and feeds Portuguese voice calls.',
  },
  {
    id: 'play-pten', name: 'Eu nunca (Portuguese) page', channel: 'SEO tool (Portuguese)', started: '2026-12-03', status: 'running',
    page: '/pt/play/eu-nunca', variants: ['a', 'b'],
    hypothesis: '"Eu nunca" is searched as a party game in Brazil; a clean, live-results version ranks and feeds Portuguese voice calls.',
  },
  {
    id: 'play-ptcon', name: 'Perguntas para conhecer alguém page', channel: 'SEO tool (Portuguese)', started: '2026-12-03', status: 'running',
    page: '/pt/play/perguntas-para-conhecer-alguem', variants: ['a', 'b'],
    hypothesis: 'People searching for questions to get to know someone are about to talk to someone; a call that opens on the question is the next step.',
  },
  {
    id: 'play-pthub', name: 'Portuguese conversation games hub', channel: 'SEO tool (Portuguese)', started: '2026-12-03', status: 'running',
    page: '/pt/play/',
    hypothesis: 'A Portuguese hub that ranks for "jogos de conversa" and routes to the Portuguese games.',
  },
  {
    id: 'embed', name: 'Embeddable question widget', channel: 'Distribution', started: '2026-12-03', status: 'running',
    page: '/play/api', rule: { minLand: 1000, minDays: 28, kill: 0.5, scale: 5 },
    hypothesis: 'Other sites embed a free question card; its credit link and players bring visitors.',
  },
  {
    id: 'api', name: 'Free questions API', channel: 'Distribution', started: '2026-12-03', status: 'running',
    page: '/play/api', rule: { minLand: 1000, minDays: 28, kill: 0.5, scale: 5 },
    hypothesis: 'Bot and app developers use the API and its attribution sends people to TalkLive.',
  },
  {
    id: 'share-q', name: 'Shared question links', channel: 'Product-led', started: '2026-12-03', status: 'running',
    page: '/play',
    hypothesis: 'A shared "would you rather" with the world\'s answer brings friends of players.',
  },
  {
    // A true A/B test at the level of calls: every voice match that did not
    // come from a game page is randomly put in arm "a" (both people get the
    // shared question card) or arm "b" (no card, today's call screen). land =
    // matched pairs, real/brief = how those calls ended. The verdict compares
    // the arms: realPer1k of a over b (see scoreExperiment's `lift`).
    id: 'call-game', name: 'Question game inside calls', channel: 'Product-led', started: '2026-12-03', status: 'running',
    page: '/', variants: ['a', 'b'], control: 'b', rule: { minLand: 2000, minDays: 7, kill: -5, scale: 10 },
    hypothesis: 'A shared question card in the first seconds of a call turns more brief calls into real conversations (baseline: about 12% of calls are real).',
  },
];

const BY_ID = new Map(EXPERIMENTS.map((e) => [e.id, e]));
const TAG_RE = /^([a-z0-9-]{2,24})(?:\.([a-z]))?$/;

// A tag sent by a browser, if it names a registered experiment (and, when a
// variant is given, one of its variants). Anything else is dropped, so the
// counter namespace cannot be filled with junk by a client.
function cleanTag(raw) {
  const m = TAG_RE.exec(String(raw || '').trim().toLowerCase());
  if (!m) return null;
  const exp = BY_ID.get(m[1]);
  if (!exp) return null;
  if (m[2] && !(exp.variants || []).includes(m[2])) return null;
  return m[2] ? `${m[1]}.${m[2]}` : m[1];
}

function counterName(tag, step) { return `xp_${tag}_${step}`; }

// "xp_play-wyr.b_cta" from the browser: allowed only for client-side steps of
// registered experiments.
function clientEvent(name) {
  const m = /^xp_([a-z0-9.-]{2,28})_([a-z]+)$/.exec(String(name || ''));
  if (!m || !CLIENT_STEPS.has(m[2])) return null;
  const tag = cleanTag(m[1]);
  return tag ? counterName(tag, m[2]) : null;
}

function record(store, tag, step) {
  const t = cleanTag(tag);
  if (!t || !STEPS.includes(step)) return false;
  store.recordFeature(counterName(t, step));
  return true;
}

// Sum of every step for an experiment (all variants together, and per
// variant) across the given day records.
function tally(days, exp) {
  const variants = [''].concat(exp.variants || []);
  const out = { all: Object.fromEntries(STEPS.map((s) => [s, 0])), variants: {} };
  for (const v of variants) if (v) out.variants[v] = Object.fromEntries(STEPS.map((s) => [s, 0]));
  let active = 0;
  for (const d of days) {
    const f = (d && d.features) || {};
    let any = false;
    for (const v of variants) {
      const tag = v ? `${exp.id}.${v}` : exp.id;
      for (const s of STEPS) {
        const n = Number(f[counterName(tag, s)]) || 0;
        if (!n) continue;
        any = true;
        out.all[s] += n;
        if (v) out.variants[v][s] += n;
      }
    }
    if (any) active += 1;
  }
  out.activeDays = active;
  return out;
}

function per1k(n, base) { return base ? Math.round((n / base) * 10000) / 10 : 0; }

function scoreExperiment(exp, t) {
  const rule = { ...DEFAULT_RULE, ...(exp.rule || {}) };
  const real = t.all.real;
  const land = t.all.land;
  const rate = per1k(real, land);
  const variants = Object.entries(t.variants).map(([v, s]) => ({
    variant: v, land: s.land, cta: s.cta, real: s.real, brief: s.brief,
    ctaPer1k: per1k(s.cta, s.land), realPer1k: per1k(s.real, s.land),
  }));
  // A controlled experiment is judged on lift, not on its absolute rate:
  // relative change (in %) of real conversations per landing, treatment over
  // control. kill/scale are then lift thresholds in percent.
  let lift = null;
  if (exp.control) {
    const ctl = variants.find((v) => v.variant === exp.control);
    const trt = variants.filter((v) => v.variant !== exp.control);
    const tLand = trt.reduce((s, v) => s + v.land, 0);
    const tReal = trt.reduce((s, v) => s + v.real, 0);
    if (ctl && ctl.realPer1k > 0 && tLand) lift = Math.round(((per1k(tReal, tLand) / ctl.realPer1k) - 1) * 1000) / 10;
  }
  let verdict = 'collecting';
  if (exp.status !== 'running') verdict = exp.status;
  else if (land >= rule.minLand && t.activeDays >= rule.minDays) {
    const score = exp.control ? lift : rate;
    if (score !== null) verdict = score < rule.kill ? 'kill' : score >= rule.scale ? 'scale' : 'keep';
  }
  return {
    id: exp.id, name: exp.name, channel: exp.channel, page: exp.page, status: exp.status,
    started: exp.started, hypothesis: exp.hypothesis, rule,
    totals: t.all, activeDays: t.activeDays,
    rates: {
      engagePer1k: per1k(t.all.engage, land), ctaPer1k: per1k(t.all.cta, land),
      matchPerStart: t.all.start ? Math.round((t.all.match / t.all.start) * 1000) / 10 : 0,
      realShare: (t.all.real + t.all.brief) ? Math.round((t.all.real / (t.all.real + t.all.brief)) * 1000) / 10 : 0,
      realPer1k: rate, returnPer1k: per1k(t.all.return, land),
    },
    variants, lift, verdict,
  };
}

// The whole board for the last `n` days of the analytics store.
function report(store, n = 28, now = Date.now()) {
  const all = (store.data && store.data.analytics && store.data.analytics.days) || {};
  const keys = [];
  for (let i = 0; i < n; i++) keys.push(new Date(now - i * 86400000).toISOString().slice(0, 10));
  const days = keys.map((k) => all[k]).filter(Boolean);
  const real = days.reduce((s, d) => s + (Number((d.features || {}).conversation_real) || 0), 0);
  const rows = EXPERIMENTS.map((e) => scoreExperiment(e, tally(days, e)));
  // Conversations the new acquisition engines brought in. call-game is not
  // acquisition (its calls are everyone's) and is reported by its lift.
  const attributedReal = rows.filter((r) => r.id !== 'call-game').reduce((s, r) => s + r.totals.real, 0);
  return {
    days: n, from: keys[keys.length - 1], to: keys[0], experiments: rows,
    // How much of all real conversations the new engines account for: the
    // incremental-growth number.
    incremental: { realConversations: real, attributedReal, share: real ? Math.round((attributedReal / real) * 1000) / 10 : 0 },
  };
}

module.exports = { EXPERIMENTS, STEPS, cleanTag, clientEvent, record, report, scoreExperiment, tally, counterName };
