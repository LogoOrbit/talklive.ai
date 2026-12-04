#!/usr/bin/env node
/*
 * Growth monitor (server/growth-monitor.js), on a fake store and mailer:
 *   - a 35%+ drop against the 7-day median sends one daily alert, once per day
 *   - normal days, tiny baselines and thin history send nothing
 *   - the Monday digest compares the last 7 complete days with the 7 before,
 *     includes sources, countries, the Android funnel and Search Console, and
 *     goes once per ISO week; its summary is kept in history
 *   - no recipient or mailer: nothing is sent and nothing throws
 */
const { createGrowthMonitor, isoWeek } = require('../server/growth-monitor');

let failed = 0;
const ok = (name, cond) => { if (!cond) failed++; console.log(cond ? 'PASS' : 'FAIL', name); };
const DAY = 86400000;
const key = (ts) => new Date(ts).toISOString().slice(0, 10);
const quiet = { log() {}, warn() {}, error() {} };

function dayRec(scale = 1, extra = {}) {
  return {
    visits: Math.round(2000 * scale), uniques: Math.round(1200 * scale), matches: Math.round(1600 * scale),
    messages: Math.round(5000 * scale), newAccounts: Math.round(12 * scale), peakOnline: Math.round(30 * scale), connections: 4000,
    sources: { Google: Math.round(300 * scale), ChatGPT: 200, Bing: 120, Direct: 800 },
    countries: { India: 300, 'United States': 600, Pakistan: 90 },
    features: { play_soon_open: 10, app_notify_signup: 2, share_prompt: 40, share_success: 3, fv_off_session: 80, fv_on_session: 20, fv_off_start: 30, fv_on_start: 10, fv_off_talk30: 12, fv_on_talk30: 3, return_visit: 300, return_1d: 120, return_7d: 90 },
    ...extra,
  };
}
function storeWith(now, build) {
  const days = {};
  for (let i = 1; i <= 20; i++) days[key(now - i * DAY)] = build(i);
  return { data: { analytics: { days } }, saves: 0, save() { this.saves++; } };
}
function fakeMailer() {
  const sent = [];
  return { sent, configured: () => true, sendMail: async (m) => { sent.push(m); return true; } };
}

(async () => {
  // Wednesday 2026-12-02 03:00 UTC; yesterday (Dec 1) Google traffic fell by half.
  const wed = Date.UTC(2026, 11, 2, 3, 0, 0);
  {
    const store = storeWith(wed, (i) => (i === 1 ? dayRec(1, { sources: { Google: 140, ChatGPT: 200, Bing: 120, Direct: 800 } }) : dayRec(1)));
    const mailer = fakeMailer();
    const m = createGrowthMonitor({ store, mailer, recipient: 'owner@example.com', log: quiet, now: () => wed });
    const r = m.dailyDrops(wed);
    ok('a 53% fall in Google visitors is a drop', r.checked && r.drops.length === 1 && r.drops[0].label === 'Visitors from Google' && r.drops[0].pct === -53);
    await m.tick(wed);
    ok('the drop sends one alert', mailer.sent.length === 1 && /Traffic drop on 2026-12-01/.test(mailer.sent[0].subject) && /Visitors from Google/.test(mailer.sent[0].text));
    ok('the alert goes to the configured recipient', mailer.sent[0].to === 'owner@example.com');
    await m.tick(wed + 60 * 60 * 1000);
    ok('the same day is not alerted twice', mailer.sent.length === 1);
  }

  {
    const store = storeWith(wed, (i) => dayRec(i === 1 ? 0.9 : 1));
    const mailer = fakeMailer();
    const m = createGrowthMonitor({ store, mailer, recipient: 'owner@example.com', log: quiet, now: () => wed });
    await m.tick(wed);
    ok('a 10% dip sends nothing', mailer.sent.length === 0);
  }

  {
    const store = storeWith(wed, (i) => (i === 1 ? { visits: 20, uniques: 10, matches: 5, sources: { Google: 2 } } : { visits: 60, uniques: 30, matches: 20, sources: { Google: 10 } }));
    const mailer = fakeMailer();
    const m = createGrowthMonitor({ store, mailer, recipient: 'owner@example.com', log: quiet, now: () => wed });
    await m.tick(wed);
    ok('falls on tiny baselines send nothing', mailer.sent.length === 0);
  }

  {
    const store = { data: { analytics: { days: { [key(wed - DAY)]: dayRec(0.2), [key(wed - 2 * DAY)]: dayRec(1) } } }, save() {} };
    const m = createGrowthMonitor({ store, mailer: fakeMailer(), recipient: 'x@example.com', log: quiet, now: () => wed });
    ok('two days of history is too thin to judge', m.dailyDrops(wed).checked === false);
  }

  {
    const early = Date.UTC(2026, 11, 2, 0, 30, 0);
    const store = storeWith(early, (i) => (i === 1 ? dayRec(0.3) : dayRec(1)));
    const mailer = fakeMailer();
    const m = createGrowthMonitor({ store, mailer, recipient: 'owner@example.com', log: quiet, now: () => early });
    await m.tick(early);
    ok('waits until 01:00 UTC, when yesterday is complete', mailer.sent.length === 0);
  }

  // Monday 2026-12-07 02:30 UTC: this week 20% above the week before.
  const mon = Date.UTC(2026, 11, 7, 2, 30, 0);
  {
    const store = storeWith(mon, (i) => dayRec(i <= 7 ? 1.2 : 1));
    const mailer = fakeMailer();
    const gsc = {
      report: async (d) => (d === 7
        ? { totals: { clicks: 700, impressions: 9000, position: 8.2 }, queries: [{ query: 'talk to strangers', clicks: 90, impressions: 2000, position: 6.1 }] }
        : { totals: { clicks: 1300, impressions: 17000, position: 8.5 }, queries: [] }),
    };
    const m = createGrowthMonitor({ store, mailer, searchConsole: gsc, recipient: 'owner@example.com', log: quiet, now: () => mon });
    const sent = await m.tick(mon);
    ok('Monday sends the weekly digest', sent.includes('weekly'));
    const digest = mailer.sent.find((x) => /Week /.test(x.subject));
    ok('digest subject leads with unique visitors and matches', digest && digest.subject.includes(isoWeek(mon - DAY)) && /10080 unique visitors \(\+20%\)/.test(digest.subject) && /13440 matches/.test(digest.subject));
    ok('digest lists sources, countries and the Android funnel', digest && /Sources: .*Direct/.test(digest.text) && /Countries: .*United States/.test(digest.text) && /"Coming soon" card opened: 70/.test(digest.text));
    ok('digest includes Search Console week over week', digest && /700 clicks \(\+17%\)/.test(digest.text) && /talk to strangers/.test(digest.text));
    ok('digest has an HTML version', digest && /<table/.test(digest.html));
    ok('digest shows first-visit activation as a share of first-time sessions', digest && /First visits: First-time sessions 700, Tapped Talk 280 \(40%\)/.test(digest.text) && /Talked 30\+ seconds 105 \(15%\)/.test(digest.text) && /Of first-time sessions/.test(digest.html));
    ok('digest shows return visits against unique visitors, by gap', digest && /Return visits: 2100 \([^)]*\), 20\.8% of unique visitors; since last visit: Next day 840, 2-7 days 630, 8-30 days 0, Over 30 days 0/.test(digest.text) && /Returning browsers/.test(digest.html));
    ok('the week is kept in history', m.history().length === 1 && m.history()[0].visits === 2400 * 7 && m.history()[0].gscClicks === 700);
    await m.tick(mon + 60 * 60 * 1000);
    ok('the digest goes once per week', mailer.sent.filter((x) => /Week /.test(x.subject)).length === 1);
  }

  {
    const store = storeWith(wed, (i) => (i === 1 ? dayRec(0.3) : dayRec(1)));
    const unconfigured = { configured: () => false, sendMail: async () => { throw new Error('should not send'); } };
    const m = createGrowthMonitor({ store, mailer: unconfigured, recipient: '', log: quiet, now: () => wed });
    let threw = false;
    try { await m.tick(wed); } catch (_) { threw = true; }
    ok('without a mailer or recipient nothing is sent and nothing throws', !threw);
  }

  ok('ISO week numbering', isoWeek(Date.UTC(2026, 11, 7)) === '2026-W50' && isoWeek(Date.UTC(2027, 0, 1)) === '2026-W53');

  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
