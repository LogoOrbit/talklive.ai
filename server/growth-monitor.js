'use strict';
/*
 * Growth monitor: the numbers that say whether TalkLive is growing, emailed,
 * so nobody has to remember to open the dashboard.
 *
 *  - Daily, shortly after midnight UTC: yesterday against the median of the
 *    seven days before it. A drop of DROP_PCT or more on a meaningful base
 *    (human visits, unique visitors, matches, messages, new accounts, peak
 *    online, arrivals from Google, Bing and ChatGPT) sends one alert email.
 *    November 2026's Google core update cut search traffic by two thirds over
 *    ten days; this is the email that would have said so on day two.
 *  - Weekly, on Monday: the last seven complete days against the seven before:
 *    totals, top countries and sources, the Android funnel (Play button taps,
 *    "coming soon" opens, app notify sign-ups), sharing, and Google Search
 *    Console clicks and impressions when it is configured.
 *
 * Reads only the aggregate counters in store.data.analytics.days; no personal
 * data. Sends to GROWTH_EMAIL, else ALERT_EMAIL, else OWNER_EMAIL. Without
 * a mailer or a recipient it only logs. State lives in store.data.growthMonitor
 * so a restart never sends the same email twice.
 */
const { renderEmail, esc } = require('./email-layout');

const DROP_PCT = 35;
const HISTORY_WEEKS = 26;
const DAY_MS = 86400000;

// [key, label, minimum baseline worth alerting on]
const DAILY = [
  ['visits', 'Human page views', 100],
  ['uniques', 'Unique visitors', 50],
  ['matches', 'Matches', 50],
  ['messages', 'Chat messages', 100],
  ['newAccounts', 'New accounts', 8],
  ['peakOnline', 'Peak online', 10],
];
const SOURCES = [['Google', 50], ['Bing', 30], ['ChatGPT', 30]];
const FUNNEL = [
  ['play_click', 'Taps through to Google Play'],
  ['play_soon_open', '"Coming soon" card opened'],
  ['app_notify_signup', 'App launch email sign-ups'],
  ['share_prompt', 'Share prompts shown'],
  ['share_success', 'Shares completed'],
];

// First-visit activation (public/app.js fvTrack, once per first-time
// session; both arms of the progressive-disclosure flag summed): of the
// browsers that had never opened TalkLive, how many started a conversation.
const ACTIVATION = [
  ['session', 'First-time sessions'],
  ['start', 'Tapped Talk'],
  ['chat', 'Tapped Chat'],
  ['explainer_cancel', 'Cancelled the mic explainer'],
  ['mic_denied', 'Microphone refused'],
  ['matched', 'Heard a partner'],
  ['talk30', 'Talked 30+ seconds'],
];

// Return visits (public/app.js trackReturnVisit, once per browser per day).
const RETURNS = [
  ['return_1d', 'Next day'],
  ['return_7d', '2-7 days'],
  ['return_30d', '8-30 days'],
  ['return_older', 'Over 30 days'],
];

const dayKey = (ts) => new Date(ts).toISOString().slice(0, 10);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
function median(xs) {
  const s = xs.slice().sort((a, b) => a - b);
  if (!s.length) return 0;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function isoWeek(ts) {
  const d = new Date(ts);
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dow = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dow);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${String(Math.ceil(((t - y0) / DAY_MS + 1) / 7)).padStart(2, '0')}`;
}
const pct = (now, before) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);
const signed = (p) => (p === null ? 'new' : `${p > 0 ? '+' : ''}${p}%`);

function createGrowthMonitor({ store, mailer, searchConsole = null, recipient, siteUrl = 'https://talklive.app', log = console, now = () => Date.now() } = {}) {
  const to = () => (typeof recipient === 'function' ? recipient() : recipient) || '';
  const days = () => (store.data.analytics && store.data.analytics.days) || {};
  const state = () => store.data.growthMonitor || (store.data.growthMonitor = { lastDaily: '', lastWeekly: '', history: [] });
  const get = (key) => days()[key] || null;
  const metric = (d, key) => (d ? num(d[key]) : 0);
  const source = (d, name) => (d && d.sources ? num(d.sources[name]) : 0);
  const feature = (d, name) => (d && d.features ? num(d.features[name]) : 0);

  // Yesterday's numbers against the median of the seven days before. Returns
  // the drops worth an email (empty when the data is too thin to judge).
  function dailyDrops(ts = now()) {
    const yKey = dayKey(ts - DAY_MS);
    const y = get(yKey);
    if (!y) return { day: yKey, drops: [], checked: false };
    const prev = [];
    for (let i = 2; i <= 8; i++) { const d = get(dayKey(ts - i * DAY_MS)); if (d) prev.push(d); }
    if (prev.length < 5) return { day: yKey, drops: [], checked: false };
    const drops = [];
    const judge = (label, value, base, min) => {
      if (base < min) return;
      const p = pct(value, base);
      if (p !== null && p <= -DROP_PCT) drops.push({ label, value, base: Math.round(base), pct: p });
    };
    for (const [key, label, min] of DAILY) judge(label, metric(y, key), median(prev.map((d) => metric(d, key))), min);
    for (const [name, min] of SOURCES) judge(`Visitors from ${name}`, source(y, name), median(prev.map((d) => source(d, name))), min);
    return { day: yKey, drops, checked: true };
  }

  function sum(keys, pick) { return keys.reduce((n, k) => n + pick(get(k)), 0); }
  function topOf(keys, field, limit) {
    const acc = {};
    for (const k of keys) {
      const d = get(k);
      const m = d && d[field];
      if (!m) continue;
      for (const [name, v] of Object.entries(m)) acc[name] = (acc[name] || 0) + num(v);
    }
    return Object.entries(acc).sort((a, b) => b[1] - a[1]).slice(0, limit);
  }

  // The last seven complete days (ending yesterday) against the seven before.
  function weekly(ts = now()) {
    const cur = [];
    const prev = [];
    for (let i = 1; i <= 7; i++) cur.push(dayKey(ts - i * DAY_MS));
    for (let i = 8; i <= 14; i++) prev.push(dayKey(ts - i * DAY_MS));
    const rows = [];
    for (const [key, label] of DAILY) {
      const pick = (d) => metric(d, key);
      const a = key === 'peakOnline' ? Math.max(0, ...cur.map((k) => pick(get(k)))) : sum(cur, pick);
      const b = key === 'peakOnline' ? Math.max(0, ...prev.map((k) => pick(get(k)))) : sum(prev, pick);
      rows.push({ label: key === 'peakOnline' ? 'Peak online (week high)' : label, now: a, before: b, pct: pct(a, b) });
    }
    const perDay = (n) => Math.round(n / 7);
    const visitsRow = rows[0];
    const matchesRow = rows[2];
    const sources = topOf(cur, 'sources', 8).map(([name, v]) => {
      const b = sum(prev, (d) => source(d, name));
      return { name, now: v, before: b, pct: pct(v, b) };
    });
    const countries = topOf(cur, 'countries', 8).map(([name, v]) => ({ name, now: v }));
    const funnel = FUNNEL.map(([name, label]) => {
      const a = sum(cur, (d) => feature(d, name));
      const b = sum(prev, (d) => feature(d, name));
      return { label, now: a, before: b, pct: pct(a, b) };
    });
    const fv = (d, step) => feature(d, `fv_on_${step}`) + feature(d, `fv_off_${step}`);
    const firstSessions = sum(cur, (d) => fv(d, 'session'));
    const activation = ACTIVATION.map(([step, label]) => {
      const n = sum(cur, (d) => fv(d, step));
      return { label, now: n, share: firstSessions ? Math.round((n / firstSessions) * 1000) / 10 : 0 };
    });
    const returning = sum(cur, (d) => feature(d, 'return_visit'));
    const returns = {
      now: returning,
      before: sum(prev, (d) => feature(d, 'return_visit')),
      // Of unique visitors, the share who had been on TalkLive before.
      ofUniques: rows[1].now ? Math.round((returning / rows[1].now) * 1000) / 10 : 0,
      gaps: RETURNS.map(([name, label]) => ({ label, now: sum(cur, (d) => feature(d, name)) })),
    };
    returns.pct = pct(returns.now, returns.before);
    return {
      week: isoWeek(ts - DAY_MS), from: cur[6], to: cur[0], rows, sources, countries, funnel, activation, returns,
      perDay: { visits: perDay(visitsRow.now), matches: perDay(matchesRow.now) },
      matchesPerHundredVisits: visitsRow.now ? Math.round((matchesRow.now / visitsRow.now) * 1000) / 10 : 0,
    };
  }

  async function gscWeek() {
    if (!searchConsole || typeof searchConsole.report !== 'function') return null;
    try {
      const [w1, w2] = await Promise.all([searchConsole.report(7), searchConsole.report(14)]);
      if (!w1 || !w1.totals || !w2 || !w2.totals) return null;
      const prevClicks = Math.max(0, w2.totals.clicks - w1.totals.clicks);
      const prevImpr = Math.max(0, w2.totals.impressions - w1.totals.impressions);
      return {
        clicks: w1.totals.clicks, impressions: w1.totals.impressions,
        clicksPct: pct(w1.totals.clicks, prevClicks), imprPct: pct(w1.totals.impressions, prevImpr),
        position: Math.round((w1.totals.position || 0) * 10) / 10,
        queries: (w1.queries || []).slice(0, 10).map((q) => ({ query: q.query, clicks: q.clicks, impressions: q.impressions, position: Math.round(q.position * 10) / 10 })),
      };
    } catch (err) {
      log.warn('[growth] Search Console unavailable:', err.message);
      return null;
    }
  }

  const table = (head, body) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;margin:0 0 18px">`
    + `<tr>${head.map((h, i) => `<th align="${i ? 'right' : 'left'}" style="padding:6px 4px;border-bottom:2px solid #ddd">${esc(h)}</th>`).join('')}</tr>`
    + body.map((r) => `<tr>${r.map((c, i) => `<td align="${i ? 'right' : 'left'}" style="padding:6px 4px;border-bottom:1px solid #eee">${esc(String(c))}</td>`).join('')}</tr>`).join('')
    + '</table>';

  function weeklyEmail(w, gsc) {
    const lines = [
      `TalkLive week ${w.week} (${w.from} to ${w.to}) vs the week before`,
      '',
      ...w.rows.map((r) => `${r.label}: ${r.now} (${signed(r.pct)})`),
      `Per day: ${w.perDay.visits} page views, ${w.perDay.matches} matches; ${w.matchesPerHundredVisits} matches per 100 page views`,
      '',
      'Sources: ' + w.sources.map((s) => `${s.name} ${s.now} (${signed(s.pct)})`).join(', '),
      'Countries: ' + w.countries.map((c) => `${c.name} ${c.now}`).join(', '),
      '',
      ...w.funnel.map((f) => `${f.label}: ${f.now} (${signed(f.pct)})`),
      '',
      'First visits: ' + w.activation.map((f) => `${f.label} ${f.now}${f.label === ACTIVATION[0][1] ? '' : ` (${f.share}%)`}`).join(', '),
      `Return visits: ${w.returns.now} (${signed(w.returns.pct)}), ${w.returns.ofUniques}% of unique visitors; since last visit: `
        + w.returns.gaps.map((g) => `${g.label} ${g.now}`).join(', '),
    ];
    if (gsc) {
      lines.push('', `Google Search (last 7 days incl. partial data): ${gsc.clicks} clicks (${signed(gsc.clicksPct)}), ${gsc.impressions} impressions (${signed(gsc.imprPct)}), avg position ${gsc.position}`);
      lines.push('Top queries: ' + gsc.queries.map((q) => `${q.query} (${q.clicks}/${q.impressions}, #${q.position})`).join('; '));
    }
    lines.push('', `Dashboard: ${siteUrl}/owner`);
    const body = `<p style="margin:0 0 14px">The last seven complete days against the seven before.</p>`
      + table(['', 'This week', 'Change'], w.rows.map((r) => [r.label, r.now, signed(r.pct)]))
      + `<p style="margin:0 0 14px">${esc(`Per day: ${w.perDay.visits} page views and ${w.perDay.matches} matches (${w.matchesPerHundredVisits} matches per 100 page views).`)}</p>`
      + table(['Source', 'Visitors', 'Change'], w.sources.map((s) => [s.name, s.now, signed(s.pct)]))
      + table(['Country', 'Page views'], w.countries.map((c) => [c.name, c.now]))
      + table(['Android and sharing', 'This week', 'Change'], w.funnel.map((f) => [f.label, f.now, signed(f.pct)]))
      + table(['First visit', 'This week', 'Of first-time sessions'], w.activation.map((f, i) => [f.label, f.now, i ? `${f.share}%` : '']))
      + table(['Return visits', 'This week', 'Change'], [['Returning browsers', w.returns.now, signed(w.returns.pct)], ['Share of unique visitors', `${w.returns.ofUniques}%`, '']]
        .concat(w.returns.gaps.map((g) => [`Back after: ${g.label}`, g.now, ''])))
      + (gsc ? table(['Google Search, last 7 days', 'Value', 'Change'], [['Clicks', gsc.clicks, signed(gsc.clicksPct)], ['Impressions', gsc.impressions, signed(gsc.imprPct)], ['Average position', gsc.position, '']])
        + table(['Top queries', 'Clicks', 'Impr.', 'Pos.'], gsc.queries.map((q) => [q.query, q.clicks, q.impressions, q.position])) : '');
    return {
      // Unique visitors, not page views: automated page loads inflate views (November 2026: 11,805 views from 1,688 visitors in a day).
      subject: `[TalkLive] Week ${w.week}: ${w.rows[1].now} unique visitors (${signed(w.rows[1].pct)}), ${w.rows[2].now} matches (${signed(w.rows[2].pct)})`,
      text: lines.join('\n'),
      html: renderEmail({ preheader: `${w.perDay.visits} page views and ${w.perDay.matches} matches a day`, title: `Growth, week ${w.week}`, body, button: { url: `${siteUrl}/owner`, label: 'Open the dashboard' } }),
    };
  }

  async function send(msg) {
    const address = to();
    if (!mailer || typeof mailer.configured !== 'function' || !mailer.configured() || !address) {
      log.log(`[growth] ${msg.subject} (no mail recipient configured)`);
      return false;
    }
    try {
      return !!(await mailer.sendMail({ to: address, subject: msg.subject, text: msg.text, html: msg.html, fromName: 'TalkLive Growth' }));
    } catch (err) {
      log.warn('[growth] email failed:', err.message);
      return false;
    }
  }

  // Called every hour. Each email goes once: the daily check once per UTC day
  // (from 01:00, when yesterday is complete), the digest once per ISO week
  // (Mondays from 02:00).
  async function tick(ts = now()) {
    const s = state();
    const today = dayKey(ts);
    const hour = new Date(ts).getUTCHours();
    const sent = [];
    if (s.lastDaily !== today && hour >= 1) {
      s.lastDaily = today;
      const r = dailyDrops(ts);
      if (r.drops.length) {
        const text = [`Yesterday (${r.day}) against the median of the seven days before:`, '']
          .concat(r.drops.map((d) => `${d.label}: ${d.value}, usually ${d.base} (${d.pct}%)`))
          .concat(['', 'Usual causes: a search ranking change (check Search Console), a deploy that broke a page or the call flow, the server or TURN relay, or a holiday in a big market.', `Dashboard: ${siteUrl}/owner`]).join('\n');
        const body = `<p style="margin:0 0 14px">Yesterday (${esc(r.day)}) against the median of the seven days before.</p>`
          + table(['', 'Yesterday', 'Usually', 'Change'], r.drops.map((d) => [d.label, d.value, d.base, `${d.pct}%`]))
          + '<p style="margin:0">Usual causes: a search ranking change (check Search Console), a deploy that broke a page or the call flow, the server or TURN relay, or a holiday in a big market.</p>';
        await send({
          subject: `[TalkLive] Traffic drop on ${r.day}: ${r.drops.map((d) => `${d.label} ${d.pct}%`).slice(0, 2).join(', ')}`,
          text,
          html: renderEmail({ preheader: `${r.drops.length} number(s) fell ${DROP_PCT}% or more`, title: 'A drop worth a look', body, button: { url: `${siteUrl}/owner`, label: 'Open the dashboard' } }),
        });
        sent.push('daily');
      }
      if (typeof store.save === 'function') store.save();
    }
    const week = isoWeek(ts);
    if (new Date(ts).getUTCDay() === 1 && hour >= 2 && s.lastWeekly !== week) {
      s.lastWeekly = week;
      const w = weekly(ts);
      const gsc = await gscWeek();
      s.history = (Array.isArray(s.history) ? s.history : []).concat([{
        week: w.week, from: w.from, to: w.to,
        visits: w.rows[0].now, uniques: w.rows[1].now, matches: w.rows[2].now, messages: w.rows[3].now,
        newAccounts: w.rows[4].now, peakOnline: w.rows[5].now,
        sources: Object.fromEntries(w.sources.map((x) => [x.name, x.now])),
        funnel: Object.fromEntries(w.funnel.map((f) => [f.label, f.now])),
        activation: Object.fromEntries(w.activation.map((f) => [f.label, f.now])),
        returns: w.returns.now, returnsOfUniques: w.returns.ofUniques,
        gscClicks: gsc ? gsc.clicks : null, gscImpressions: gsc ? gsc.impressions : null,
      }]).slice(-HISTORY_WEEKS);
      await send(weeklyEmail(w, gsc));
      sent.push('weekly');
      if (typeof store.save === 'function') store.save();
    }
    return sent;
  }

  let timer = null;
  function start() {
    const run = () => { tick().catch((err) => log.warn('[growth] check failed:', err.message)); };
    setTimeout(run, 2 * 60 * 1000).unref();
    timer = setInterval(run, 60 * 60 * 1000);
    if (timer.unref) timer.unref();
  }
  function stop() { clearInterval(timer); }

  return { tick, dailyDrops, weekly, start, stop, history: () => state().history || [] };
}

module.exports = { createGrowthMonitor, isoWeek, DROP_PCT };
