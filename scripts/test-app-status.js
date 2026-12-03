#!/usr/bin/env node
/*
 * Google Play launch detection (server/app-status.js), with a fake fetch:
 *   - 404 everywhere keeps the app "coming soon"
 *   - a 200 listing that names the package flips it live once, and onLive runs once
 *   - a 200 page without the package (consent/error page) proves nothing
 *   - timeouts and network errors never turn a live app off
 *   - two clear "not found" checks in a row turn it off again
 *   - APP_LIVE=1 / APP_LIVE=0 override the store state
 */
const { createAppStatus } = require('../server/app-status');

let failed = 0;
const ok = (name, cond) => { if (!cond) failed++; console.log(cond ? 'PASS' : 'FAIL', name); };

function fakeStore() { return { data: {}, saves: 0, save() { this.saves++; } }; }
function fetchSeq(answers) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    const a = typeof answers === 'function' ? answers(url, calls.length) : answers;
    if (a instanceof Error) throw a;
    return { status: a.status, text: async () => a.body || '' };
  };
  fn.calls = calls;
  return fn;
}
const quiet = { log() {}, warn() {}, error() {} };

(async () => {
  delete process.env.APP_LIVE;

  {
    const store = fakeStore();
    const fetchImpl = fetchSeq({ status: 404 });
    const s = createAppStatus({ store, fetchImpl, log: quiet });
    ok('not live before any check', s.isLive() === false);
    await s.check();
    ok('404 in every country keeps it coming soon', s.isLive() === false);
    ok('checks the US, IN and PK listings', ['US', 'IN', 'PK'].every((gl) => fetchImpl.calls.some((u) => u.includes(`gl=${gl}`))));
    ok('state is saved', store.saves === 1 && store.data.appStatus.checkedAt > 0);
  }

  {
    const store = fakeStore();
    let fired = 0;
    const fetchImpl = fetchSeq((url) => (url.includes('gl=IN')
      ? { status: 200, body: '<a href="/store/apps/details?id=app.talklive">TalkLive</a>' }
      : { status: 404 }));
    const s = createAppStatus({ store, fetchImpl, onLive: () => { fired++; }, log: quiet });
    await s.check();
    ok('a listing in one store country flips it live', s.isLive() === true);
    ok('stops asking after the first country that has it', fetchImpl.calls.length === 2);
    await s.check();
    ok('onLive runs once, not on every check', fired === 1);
    const pub = s.publicStatus();
    ok('public status has live, url and since', pub.live === true && /id=app\.talklive/.test(pub.url) && /^\d{4}-\d{2}-\d{2}$/.test(pub.since));

    const flaky = createAppStatus({ store, fetchImpl: fetchSeq(new Error('timeout')), log: quiet });
    await flaky.check();
    ok('network errors do not turn a live app off', flaky.isLive() === true);
    const gone = createAppStatus({ store, fetchImpl: fetchSeq({ status: 404 }), log: quiet });
    await gone.check();
    ok('one "not found" is not enough to turn it off', gone.isLive() === true);
    await gone.check();
    ok('two "not found" checks in a row turn it off', gone.isLive() === false);
  }

  {
    const store = fakeStore();
    const s = createAppStatus({ store, fetchImpl: fetchSeq({ status: 200, body: '<html>Before you continue to Google</html>' }), log: quiet });
    await s.check();
    ok('a 200 page that does not name the package proves nothing', s.isLive() === false);
    const r = createAppStatus({ store, fetchImpl: fetchSeq({ status: 429 }), log: quiet });
    await r.check();
    ok('rate limits prove nothing', r.isLive() === false && !store.data.appStatus.misses);
  }

  {
    const store = fakeStore();
    const s = createAppStatus({ store, fetchImpl: fetchSeq({ status: 404 }), log: quiet });
    process.env.APP_LIVE = '1';
    ok('APP_LIVE=1 forces live', s.isLive() === true && s.publicStatus().live === true);
    process.env.APP_LIVE = '0';
    store.data.appStatus = { live: true, since: Date.now() };
    ok('APP_LIVE=0 forces not live', s.isLive() === false);
    delete process.env.APP_LIVE;
  }

  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
