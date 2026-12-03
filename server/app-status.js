'use strict';
/*
 * Is TalkLive for Android live on Google Play?
 *
 * Until it is, every Play link on the site opens the "coming soon" card
 * (public/pwa.js). Flipping that by hand on launch day means a deploy at
 * midnight, and getting it wrong costs either way: a "coming soon" card after
 * launch loses installs, a link to a Play page that says "not found" loses
 * trust. So the server asks Play: the public listing answers 200 once the app
 * is published and 404 before. Checked a minute after boot, every 20 minutes
 * until it is live, then every 6 hours (an app can be unpublished; two misses
 * in a row are needed to turn it off again).
 *
 * The page is fetched for a few store countries, because a listing that is not
 * offered in the server's own country answers 404 there even after launch.
 *
 * Overrides: APP_LIVE=1 forces live, APP_LIVE=0 forces not live.
 * The answer reaches browsers through GET /app-status (cached five minutes).
 */

const PACKAGE = 'app.talklive';
const PLAY_URL = `https://play.google.com/store/apps/details?id=${PACKAGE}`;
const COUNTRIES = ['US', 'IN', 'PK'];
const PENDING_EVERY_MS = 20 * 60 * 1000;
const LIVE_EVERY_MS = 6 * 60 * 60 * 1000;
const TIMEOUT_MS = 15000;

function override() {
  const v = String(process.env.APP_LIVE || '').trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(v)) return true;
  if (['0', 'false', 'no', 'off'].includes(v)) return false;
  return null;
}

// One store country. true = listed, false = Play says it does not exist there,
// null = could not tell (network error, timeout, consent page, rate limit).
async function listed(gl, fetchImpl) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${PLAY_URL}&hl=en&gl=${gl}`, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; TalkLiveLaunchCheck/1.0; +https://talklive.app)', 'accept-language': 'en' },
    });
    if (res.status === 404) return false;
    if (res.status !== 200) return null;
    const body = await res.text();
    // A real listing names the package in its links and data; a consent or
    // error page served with 200 does not.
    return body.includes(`id=${PACKAGE}`) || body.includes(`"${PACKAGE}"`) ? true : null;
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function createAppStatus({ store, onLive, fetchImpl = globalThis.fetch, countries = COUNTRIES, log = console } = {}) {
  const state = () => {
    if (!store.data.appStatus) store.data.appStatus = { live: false, since: 0, checkedAt: 0, misses: 0 };
    return store.data.appStatus;
  };
  let timer = null;
  let running = false;

  function isLive() {
    const forced = override();
    return forced === null ? !!state().live : forced;
  }

  async function check() {
    if (running || typeof fetchImpl !== 'function') return isLive();
    running = true;
    try {
      const results = [];
      for (const gl of countries) {
        const r = await listed(gl, fetchImpl);
        results.push(r);
        if (r === true) break;
      }
      const s = state();
      s.checkedAt = Date.now();
      if (results.includes(true)) {
        s.misses = 0;
        if (!s.live) {
          s.live = true;
          s.since = Date.now();
          log.log('[app-status] TalkLive is live on Google Play');
          if (typeof onLive === 'function') {
            try { await onLive(); } catch (err) { log.error('[app-status] onLive failed:', err.message); }
          }
        }
      } else if (results.length && results.every((r) => r === false)) {
        // Only a clear "not found" everywhere counts; a timeout proves nothing.
        s.misses = (s.misses || 0) + 1;
        if (s.live && s.misses >= 2) {
          s.live = false;
          log.warn('[app-status] the Play listing is gone; Play links show "coming soon" again');
        }
      }
      if (typeof store.save === 'function') store.save();
    } finally {
      running = false;
    }
    return isLive();
  }

  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      await check();
      schedule(state().live ? LIVE_EVERY_MS : PENDING_EVERY_MS);
    }, ms);
    if (timer.unref) timer.unref();
  }

  function start(firstDelayMs = 60 * 1000) {
    if (override() !== null) return; // decided by the environment
    schedule(firstDelayMs);
  }

  function stop() { clearTimeout(timer); }

  function publicStatus() {
    const s = state();
    return { live: isLive(), url: PLAY_URL, since: isLive() && s.since ? new Date(s.since).toISOString().slice(0, 10) : null };
  }

  return { check, start, stop, isLive, publicStatus, PLAY_URL };
}

module.exports = { createAppStatus, PLAY_URL, PACKAGE, _listed: listed };
