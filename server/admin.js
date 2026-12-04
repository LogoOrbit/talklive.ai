// Owner dashboard: authentication (password + Google Authenticator TOTP),
// admin API, email alerts, maintenance mode and the rule-based site conclusion.
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const store = require('./store');
const totp = require('./totp');
const analytics = require('./analytics');
const audience = require('./audience');
const modTags = require('./moderation-tags');
const { createAgent } = require('./ai-agent');
const { clientIpFrom, ipBucket } = require('./client-ip');

let QRCode = null;
try { QRCode = require('qrcode'); } catch (_) { /* optional */ }
const mail = require('./mailer');
const searchConsole = require('./search-console');
const health = require('./health');
const insights = require('./insights');
const plusStats = require('./plus-stats');
const paymentLog = require('./payment-log');
const flags = require('./flags');
const voiceCheck = require('./voice-check');
const ageCase = require('./age-case');
const badges = require('./badges');
const experiments = require('./experiments');

const SESSION_HOURS = 12;
const OWNER_EMAIL = process.env.OWNER_EMAIL || '';
// Alert emails (reports, auto-mod, errors) go only to ALERT_EMAIL, kept
// separate from OWNER_EMAIL so the owner's own inbox isn't flooded. Unset =
// no alert emails; the dashboard and phone alerts still show everything.
const ALERT_EMAIL = (process.env.ALERT_EMAIL || '').trim();
const SETUP_TOKEN = (process.env.OWNER_SETUP_TOKEN || '').trim();

// --- Email alerts (shared SMTP transport, see mailer.js) ---
const emailThrottle = new Map(); // key -> last sent ts
function sendAlertEmail(kind, subject, text) {
  if (!mail.configured() || !ALERT_EMAIL) return;
  // At most one email per kind per 10 minutes so a burst can't flood the inbox.
  const last = emailThrottle.get(kind) || 0;
  if (Date.now() - last < 10 * 60000) return;
  emailThrottle.set(kind, Date.now());
  mail.sendMail({
    to: ALERT_EMAIL,
    subject: `[TalkLive] ${subject}`,
    text,
    fromName: 'TalkLive Dashboard',
  });
}

// --- Auth helpers ---
// Async so the ~100ms key derivation runs on libuv's thread pool instead of the
// event loop this process shares with every live call's WebRTC signalling.
function hashPassword(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, derived) => {
      if (err) reject(err);
      else resolve(derived.toString('hex'));
    });
  });
}

// Forgotten owner password: set OWNER_RESET to any new value and restart. The
// login is wiped once, so /owner shows first-run setup again; the value is
// remembered (hashed) so later restarts with the same value change nothing.
function applyOwnerReset() {
  const value = process.env.OWNER_RESET;
  if (!value) return;
  const tag = crypto.createHash('sha256').update(value).digest('hex');
  if (!store.data.secrets) store.data.secrets = {};
  if (store.data.secrets.ownerReset === tag) return;
  store.data.secrets.ownerReset = tag;
  store.data.admin = null;
  store.data.sessions = [];
  store.audit('owner_reset', '', 'Owner login cleared by OWNER_RESET');
  store.persistNow();
  console.warn('[owner] OWNER_RESET: login cleared - open /owner now to set a new password and authenticator.');
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function createSession(ip) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  store.data.sessions.push({ token, createdAt: now, expiresAt: now + SESSION_HOURS * 3600000, ip });
  // Prune expired sessions.
  store.data.sessions = store.data.sessions.filter((s) => s.expiresAt > now);
  store.save();
  return token;
}

function validSession(req) {
  const cookies = String(req.headers.cookie || '');
  const match = cookies.match(/(?:^|;\s*)tl_owner=([a-f0-9]{64})/);
  if (!match) return false;
  const now = Date.now();
  return store.data.sessions.some((s) => s.expiresAt > now && safeEqual(s.token, match[1]));
}

// Brute-force protection: 5 attempts per 15 minutes per IP (per /64 for IPv6,
// see ipBucket), then lockout.
const loginAttempts = new Map();
function rateLimited(ip) {
  const net = ipBucket(ip);
  const rec = loginAttempts.get(net);
  if (!rec) return false;
  if (Date.now() - rec.first > 15 * 60000) { loginAttempts.delete(net); return false; }
  return rec.count >= 5;
}
function noteFailedLogin(ip) {
  const net = ipBucket(ip);
  const rec = loginAttempts.get(net) || { first: Date.now(), count: 0 };
  rec.count += 1;
  loginAttempts.set(net, rec);
  if (rec.count === 5) {
    store.audit('login_lockout', ip, 'Too many failed dashboard login attempts');
    sendAlertEmail('lockout', 'Security: dashboard login lockout', `IP ${ip} was locked out after 5 failed dashboard login attempts.`);
  }
}

function reqIp(req) {
  return clientIpFrom(req.headers, req.socket.remoteAddress);
}

// The timezone the dashboard cuts its days on. Owner-configurable; everything
// is still *stored* in UTC hour buckets (see analytics.js).
function reportTimezone(req) {
  const asked = req && req.query ? req.query.tz : null;
  return analytics.normalizeTimezone(asked, store.data.settings.timezone || 'UTC');
}

function activityReport(req) {
  return analytics.buildReport(store.data.analytics.days, reportTimezone(req));
}

// --- Subscription rows -------------------------------------------------------
// Read-only projection of store.data.premium. A grant with no expiresAt is
// permanent (that is what every grant made before billing existed looks like),
// a revoked one is dead, and everything else lives or lapses on its own clock -
// the same rules store.isPremiumClient() applies, spelled out for display.
function premiumRows() {
  const now = Date.now();
  return Object.entries(store.data.premium || {}).map(([clientId, p]) => {
    const status = p.revokedAt ? 'revoked'
      : (p.expiresAt && p.expiresAt <= now) ? 'expired'
        : 'active';
    return {
      clientId,
      status,
      permanent: status === 'active' && !p.expiresAt,
      source: p.source || (p.subscriptionId ? 'stripe' : 'unknown'),
      activatedAt: p.activatedAt || null,
      updatedAt: p.updatedAt || null,
      expiresAt: p.expiresAt || null,
      revokedAt: p.revokedAt || null,
      lastEvent: p.lastEvent || '',
      paying: !!p.subscriptionId,
    };
  }).sort((a, b) => (b.updatedAt || b.activatedAt || 0) - (a.updatedAt || a.activatedAt || 0));
}

// --- CSV ---------------------------------------------------------------------
// A leading =, +, - or @ makes a spreadsheet treat the cell as a formula, so a
// username like "=cmd()" would execute on open. Prefixing with an apostrophe
// keeps the text visible and inert.
function csvCell(v) {
  if (v === null || v === undefined) return '';
  let out = String(v);
  if (/^[=+\-@]/.test(out)) out = "'" + out;
  return /[",\n\r]/.test(out) ? '"' + out.replace(/"/g, '""') + '"' : out;
}
function toCsv(headers, rows) {
  return [headers.join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n') + '\r\n';
}
const isoOr = (ts) => (ts ? new Date(ts).toISOString() : '');

// --- ZIP ---------------------------------------------------------------------
// Minimal ZIP writer (deflate, no zip64) for the "download everything" export,
// so it needs no dependency. files: [{ name, data: Buffer }].
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function zipFiles(files) {
  const zlib = require('zlib');
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const body = zlib.deflateRawSync(f.data);
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(f.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const cdSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cdSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

// --- Feature ranking -----------------------------------------------------------
// store.recordFeature() counts every tracked event: product features, but also
// plumbing (searches, logins, acquisition sources, billing steps, password
// resets, media health). Ranking all of it together put "chat_search" above
// the features people actually choose to use. Only what a user would call a
// feature is ranked, under a readable name, with related events folded in.
const PRODUCT_FEATURES = [
  ['Voice calls', ['match']],
  ['Text chat', ['chat_match']],
  ['Friends', ['friend_request', 'friend_id_search']],
  ['Call back & voice invites', ['call_back', 'voice_invite']],
  ['Reactions', ['reaction', 'heart_reaction', 'chat_reaction']],
  ['GIFs', ['chat_gif']],
  ['Replies', ['chat_reply']],
  ['Mini games', ['mini_game']],
  ['Animal avatars', ['animal_picked']],
  ['Sharing', ['share_open']],
];
function rankFeatures(raw) {
  return PRODUCT_FEATURES
    .map(([label, keys]) => [label, keys.reduce((n, k) => n + (raw[k] || 0), 0)])
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
}

// Days from which the meaning of a "visit" changed, after the crawler split
// (`humanSince`). A week compared across one measures bookkeeping, not people.
const VISIT_DEFINITION_CHANGES = [
  // 5 October 2026, 14:49 UTC: the service worker's /offline precache and
  // script-initiated fetches of HTML pages stopped counting. From 21 September
  // they made up most of the ~7,000 daily visits; visits fell to ~2,500
  // overnight while unique visitors held at ~1,400. First full day: 6 October.
  { day: '2026-10-06', note: 'Since 5 October, background fetches by the service worker and scripts no longer count as visits' },
];

// --- Rule-based "AI" conclusion over the last 7 days of real metrics ---
// `report` is an analytics.buildReport() result, so "the last 7 days" means
// seven of the owner's local days - not seven UTC days.
function generateConclusion(runtime, report) {
  const days = store.data.analytics.days;
  const keys = Object.keys(days).sort();
  const last7Days = report.daily.slice(-7);

  const visits = report.last7.visits;
  const prevVisits = report.prev7.visits;
  const matches = report.last7.matches;
  const connections = report.last7.connections;
  const reports = report.last7.reports;
  const errors = report.last7.errors;
  const today = report.today;
  const last7 = keys.slice(-7).map((k) => days[k]); // country/feature maps are per UTC day

  const lines = [];
  let health = 'good';

  /*
   * Crawler traffic used to be counted as people (see server/bots.js). Days
   * recorded before the split are humans and bots added together, so putting
   * one of them next to a human-only week produces a "traffic collapsed"
   * reading out of a change in bookkeeping. `humanSince` is the first day
   * counted the new way; while either comparison window still reaches behind
   * it, say so instead of reporting a trend that is not there.
   */
  const humanSince = store.data.analytics.humanSince || null;
  const prevWeekStart = report.daily.length >= 14 ? report.daily[report.daily.length - 14].day : null;
  const lastDay = report.daily.length ? report.daily[report.daily.length - 1].day : null;
  const crawlersComparable = !humanSince || !prevWeekStart || prevWeekStart >= humanSince;
  // Later changes to what counts as a visit, once the data reaches them.
  const definitionChange = VISIT_DEFINITION_CHANGES
    .filter((c) => prevWeekStart && lastDay && c.day > prevWeekStart && c.day <= lastDay)
    .pop() || null;
  const weekComparable = crawlersComparable && !definitionChange;

  // The headline follows unique visitors - people - rather than visits, which
  // are page views: one person reading three pages is three visits, and a
  // change in what counts as a page view moves visits without anyone arriving
  // or leaving. The 22% "decline" of 18 October 2026 was exactly that.
  const people = report.last7.uniques;
  const prevPeople = report.prev7.uniques;
  if (!crawlersComparable) {
    lines.push(`Visitor counts now exclude search-engine crawlers and bots; days before ${humanSince} still include them. Week-over-week traffic comparisons become meaningful again from ${analytics.addDays(humanSince, 14)}.`);
    lines.push(`${visits} human visits in the last 7 days${report.last7.bots ? `, plus ${report.last7.bots} crawler page views` : ''}.`);
  } else if (definitionChange) {
    lines.push(`${definitionChange.note}, so the previous week is not like-for-like. Week-over-week comparisons resume from ${analytics.addDays(definitionChange.day, 14)}.`);
    lines.push(`${people} unique visitors and ${visits} page views in the last 7 days.`);
  } else if (prevPeople > 0) {
    const change = Math.round(((people - prevPeople) / prevPeople) * 100);
    const views = `page views ${visits} vs ${prevVisits}`;
    const trend = `Unique visitors are ${change >= 0 ? 'up' : 'down'} ${Math.abs(change)}% versus the previous week (${people} vs ${prevPeople}; ${views}).`;
    if (change >= 10) lines.push(`Traffic is growing. ${trend}`);
    else if (change <= -10) { lines.push(`Traffic is declining. ${trend} Check where arrivals come from before acting.`); health = 'warning'; }
    else lines.push(`Traffic is stable. ${trend}`);
  } else {
    lines.push(`${visits} visits recorded in the last 7 days.`);
  }

  // Crawlers, as their own story. A crawl-budget swing is worth knowing about
  // - it is an early signal about indexing - but it is not an audience, and
  // reading it as one is what sent this dashboard chasing a decline that never
  // happened to a single person.
  if (report.last7.bots) {
    const topCrawlers = Object.entries(last7.reduce((acc, d) => {
      for (const [c, n] of Object.entries(d.crawlers || {})) acc[c] = (acc[c] || 0) + n;
      return acc;
    }, {})).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const share = Math.round((report.last7.bots / Math.max(1, report.last7.bots + visits)) * 100);
    lines.push(`Crawlers and bots made ${report.last7.bots} page requests this week (${share}% of all HTML traffic)${topCrawlers.length ? ` - mostly ${topCrawlers.map(([c, n]) => `${c} (${n})`).join(', ')}` : ''}. They are counted separately and never as visitors.`);
    if (report.prev7.bots && weekComparable) {
      const botChange = Math.round(((report.last7.bots - report.prev7.bots) / report.prev7.bots) * 100);
      if (Math.abs(botChange) >= 25) {
        lines.push(`Crawl volume is ${botChange > 0 ? 'up' : 'down'} ${Math.abs(botChange)}% week-over-week (${report.last7.bots} vs ${report.prev7.bots}). A sustained fall is worth checking in Search Console; it does not affect how many people visited.`);
      }
    }
  }

  // Where the people actually landed. The site is 169 indexable pages and
  // three quarters of them sit below the root; before this was recorded, a
  // shift of search traffic into the long tail was indistinguishable from
  // losing traffic altogether.
  const sections = Object.entries(last7.reduce((acc, d) => {
    for (const [s, n] of Object.entries(d.sections || {})) acc[s] = (acc[s] || 0) + n;
    return acc;
  }, {})).sort((a, b) => b[1] - a[1]);
  if (sections.length > 1) {
    lines.push(`Where people landed this week: ${sections.slice(0, 4).map(([s, n]) => `${s} (${n})`).join(', ')}.`);
  }

  if (connections > 0) {
    const matchRate = Math.round((matches / Math.max(1, connections)) * 100);
    if (matchRate < 30) { lines.push(`Only ${matchRate}% of connected users end up in a call - users may be waiting too long for a match. More concurrent users or looser default filters would help.`); health = 'warning'; }
    else lines.push(`${matchRate}% of connected users get matched into a call - matchmaking is working well.`);
  }

  const topCountry = Object.entries(last7.reduce((acc, d) => {
    for (const [c, n] of Object.entries(d.countries || {})) acc[c] = (acc[c] || 0) + n;
    return acc;
  }, {})).sort((a, b) => b[1] - a[1])[0];
  if (topCountry) lines.push(`Your biggest audience this week is ${topCountry[0]}.`);

  if (reports > 10) { lines.push(`${reports} user reports this week is high - review the Reports tab and consider bans.`); health = health === 'good' ? 'warning' : health; }
  else if (reports > 0) lines.push(`${reports} user report(s) this week - normal levels, but worth a look.`);
  else lines.push('No user reports this week - the community is behaving well.');

  if (errors > 5) { lines.push(`${errors} distinct error events were logged this week. Check the Errors tab - recurring errors hurt user experience.`); health = 'serious'; }
  else if (errors > 0) lines.push(`${errors} error event(s) logged this week - low, but keep an eye on the Errors tab.`);
  else lines.push('No errors logged this week - the app is running cleanly.');

  const features = last7.reduce((acc, d) => {
    for (const [f, n] of Object.entries(d.features || {})) acc[f] = (acc[f] || 0) + n;
    return acc;
  }, {});
  const sorted = rankFeatures(features);
  if (sorted.length) {
    lines.push(`Top features this week: ${sorted.slice(0, 3).map(([f, n]) => `${f} (${n}×)`).join(', ')}.`);
  }

  // Yesterday vs. the same slice of today, so a "we're down" reading is never
  // just an artefact of the day being half over.
  const y = report.yesterdaySoFar;
  lines.push(`Yesterday (${report.yesterdayWindow}): ${report.yesterday.visits} visits, ${report.yesterday.uniques} unique visitors, peak of ${report.yesterday.peakOnline} online at once.`);
  if (y.visits || today.visits) {
    const delta = today.visits - y.visits;
    const dir = delta > 0 ? `ahead by ${delta}` : delta < 0 ? `behind by ${Math.abs(delta)}` : 'exactly level';
    lines.push(`So far today (${y.hoursElapsed}h in) you're ${dir} versus the same point yesterday (${today.visits} vs ${y.visits} visits).`);
  }

  const busiest = last7Days.reduce((best, d) => (d.peakOnline > (best ? best.peakOnline : -1) ? d : best), null);
  if (busiest && busiest.peakOnline) lines.push(`Busiest day of the week: ${busiest.day}, peaking at ${busiest.peakOnline} users online at once.`);
  // Same caveat as the visits comparison above: a week of people measured
  // against a week of people-plus-crawlers is not a trend.
  // When the weeks compare, the headline above already gives the change.
  if (!crawlersComparable && report.last7.uniques) {
    lines.push(`${report.last7.uniques} unique human visitors in the last 7 days. Week-over-week comparison resumes once both weeks exclude crawlers.`);
  }

  lines.push(`Right now: ${runtime.online} user(s) online, today's peak was ${today.peakOnline} (day measured in ${report.timezone}, ${report.offset}).`);

  return { health, summary: lines };
}

// --- Module wiring ---
function createAdmin({ io, getRuntime, getLiveCounts, kickBanned, pushBanUpdate, deviceIdOfClient, deliverWarning, deliverFeedbackReply, getLiveGames, getUserStats, automod, talkguard, patterns, support, posts, subscribers, community, quarantineTools, grantPlus, onVoiceDecision, onAgeDecision, onFriendRestriction }) {
  if (automod) automod.setAlert(sendAlertEmail);
  try { paymentLog.installPaymentLog(store); } catch (e) { console.log('[owner] payment log not installed:', e.message); }
  const router = express.Router();
  router.use(express.json({ limit: '64kb' }));

  // --- Live stream (Server-Sent Events) ---------------------------------------
  // One shared 1s ticker for every open dashboard tab. It only writes when the
  // numbers actually change, plus a comment line every 20s so proxies keep the
  // connection open. Stops itself when the last tab goes away.
  const MAX_STREAMS = 20;
  const streams = new Set();
  let streamTimer = null;
  let lastCounts = '';
  let lastWriteAt = 0;
  let lastAuthCheck = 0;

  function streamTick() {
    if (!streams.size) {
      clearInterval(streamTimer);
      streamTimer = null;
      lastCounts = '';
      return;
    }
    const now = Date.now();
    // A session can expire or be logged out while its stream is open.
    if (now - lastAuthCheck > 60000) {
      lastAuthCheck = now;
      for (const s of streams) {
        if (!validSession(s.req)) { streams.delete(s); s.res.end(); }
      }
    }
    const counts = JSON.stringify(getLiveCounts());
    if (counts !== lastCounts) {
      lastCounts = counts;
      lastWriteAt = now;
      const frame = `data: ${counts.slice(0, -1)},"ts":${now}}\n\n`;
      for (const s of streams) s.res.write(frame);
    } else if (now - lastWriteAt > 20000) {
      lastWriteAt = now;
      for (const s of streams) s.res.write(': ping\n\n');
    }
  }

  // Hardened headers for everything under /owner.
  router.use((req, res, next) => {
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.get('/', (req, res) => {
    // Revalidate instead of re-downloading: an unchanged page is a 304.
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(__dirname, 'dashboard.html'), { etag: true, lastModified: true });
  });

  // First-run setup: only available while no admin exists.
  router.get('/api/status', (req, res) => {
    const b = store.backendStatus;
    const authed = validSession(req);
    res.json({
      setupDone: !!store.data.admin,
      authed,
      // Backend health, so a misconfigured DB is visible on the login screen
      // without needing server logs. Anyone can reach this page, so the host,
      // error text and data path are shown only to a signed-in owner.
      storage: {
        configured: b.configured,
        mode: b.mode,
        ...(authed ? { host: b.host, error: b.error, dataDir: b.dataDir } : {}),
        // File backend on storage that is not a mounted volume: everything
        // stored is discarded by the next deploy. This is the case that has
        // actually been losing data, and atRisk below used to miss it
        // entirely - it only fired when DATABASE_URL was set and broken, never
        // when it was simply absent.
        ephemeral: b.mode !== 'postgres' && b.ephemeral === true,
        // Data will not survive: either the configured database is unreachable,
        // or the fallback file store is sitting on disposable storage.
        // The database is unreachable but the server is serving and saving the
        // copy on the Fly volume, which it pushes up when the database is back.
        // Nothing is being lost, so this is a notice, not an alarm.
        offline: b.mode === 'postgres-offline',
        atRisk: (b.configured && b.mode !== 'postgres' && b.mode !== 'postgres-offline')
          || (b.mode !== 'postgres' && b.ephemeral === true),
      },
    });
  });

  // First-run setup must not be claimable by whoever reaches /owner first. The
  // owner sets OWNER_SETUP_TOKEN on the server and types it into the setup form.
  // Once an admin exists these routes refuse anyway, so this never affects an
  // existing dashboard.
  const setupRefused = (body) => {
    if (store.data.admin) return 'Setup already completed.';
    if (!SETUP_TOKEN) return 'Set OWNER_SETUP_TOKEN on the server, then restart it, before setting up the dashboard.';
    if (!safeEqual(String((body || {}).setupToken || '').trim(), SETUP_TOKEN)) return 'Wrong setup token.';
    return null;
  };

  router.post('/api/setup', async (req, res) => {
    const refused = setupRefused(req.body);
    if (refused) return res.status(403).json({ error: refused });
    const { password } = req.body || {};
    if (!password || password.length < 10) {
      return res.status(400).json({ error: 'Password must be at least 10 characters.' });
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const secret = totp.generateSecret();
    // Held pending until the first correct code confirms the authenticator scan.
    pendingSetup = { passwordHash: await hashPassword(password, salt), salt, totpSecret: secret };
    const url = totp.otpauthURL(secret, OWNER_EMAIL || 'owner', 'TalkLive Dashboard');
    let qr = null;
    if (QRCode) qr = await QRCode.toDataURL(url, { margin: 1, width: 220 });
    res.json({ ok: true, secret, otpauth: url, qr });
  });

  let pendingSetup = null;
  router.post('/api/setup-confirm', (req, res) => {
    const refused = setupRefused(req.body);
    if (refused) return res.status(403).json({ error: refused });
    if (!pendingSetup) return res.status(400).json({ error: 'Run setup first.' });
    const { code } = req.body || {};
    if (!totp.verifyCode(pendingSetup.totpSecret, code)) {
      return res.status(401).json({ error: 'Wrong code. Check your authenticator app and try again.' });
    }
    store.data.admin = { ...pendingSetup, createdAt: Date.now() };
    pendingSetup = null;
    store.audit('setup', reqIp(req), 'Dashboard admin created');
    store.persistNow();
    const token = createSession(reqIp(req));
    res.setHeader('Set-Cookie', `tl_owner=${token}; HttpOnly; Path=/owner; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
    res.json({ ok: true });
  });

  router.post('/api/login', async (req, res) => {
    const ip = reqIp(req);
    if (rateLimited(ip)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
    const admin = store.data.admin;
    if (!admin) return res.status(400).json({ error: 'Dashboard not set up yet.' });
    const { password, code } = req.body || {};
    const passOk = typeof password === 'string' && !!password
      && safeEqual(await hashPassword(password, admin.salt), admin.passwordHash);
    const codeOk = totp.verifyCode(admin.totpSecret, code);
    if (!passOk || !codeOk) {
      noteFailedLogin(ip);
      store.audit('login_failed', ip, passOk ? 'bad TOTP code' : 'bad password');
      return res.status(401).json({ error: 'Invalid password or authenticator code.' });
    }
    loginAttempts.delete(ipBucket(ip));
    store.audit('login', ip, 'Dashboard login');
    const token = createSession(ip);
    res.setHeader('Set-Cookie', `tl_owner=${token}; HttpOnly; Path=/owner; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
    res.json({ ok: true });
  });

  router.post('/api/logout', (req, res) => {
    const cookies = String(req.headers.cookie || '');
    const match = cookies.match(/(?:^|;\s*)tl_owner=([a-f0-9]{64})/);
    if (match) store.data.sessions = store.data.sessions.filter((s) => !safeEqual(s.token, match[1]));
    store.save();
    res.setHeader('Set-Cookie', 'tl_owner=; HttpOnly; Path=/owner; Max-Age=0');
    res.json({ ok: true });
  });

  // Everything below requires a valid session.
  router.use('/api', (req, res, next) => {
    if (!validSession(req)) return res.status(401).json({ error: 'Not authenticated.' });
    next();
  });

  // Reports are rebuilt from the whole store on every poll, and each open
  // dashboard tab polls on its own. Identical GETs within a few seconds share
  // one answer; any write (ban, delete, settings...) clears it so actions
  // show up at once. Streams, audio, exports and the Data tab are never cached.
  // The dashboard polls every 12s; a cache shorter than that never hit, so
  // every poll rebuilt every report. Writes still clear it at once.
  const REPORT_TTL = 60000;
  const reportCache = new Map();
  router.use('/api', (req, res, next) => {
    if (req.method !== 'GET') { reportCache.clear(); voiceCache = null; return next(); }
    // Case files change from the server side too (auto-mod, appeals), so they are never cached.
    if (/^\/(live\/stream|status|export\/|voice-notes\/.+\/audio|data(\/|$)|support|posts(\/|$)|cases(\/|$))/.test(req.path)) return next();
    const key = req.originalUrl;
    const hit = reportCache.get(key);
    if (hit && Date.now() - hit.at < REPORT_TTL) return res.json(hit.body);
    const json = res.json.bind(res);
    const started = Date.now();
    res.json = (body) => {
      const ms = Date.now() - started;
      // Slow reports show up in the server log, so they can be made faster.
      if (ms > 250) console.log(`[owner] slow report ${req.path} took ${ms}ms`);
      if (res.statusCode === 200) {
        if (reportCache.size > 200) reportCache.clear();
        reportCache.set(key, { at: Date.now(), body });
      }
      return json(body);
    };
    next();
  });

  // Chat Support inbox (server/support.js). Its GETs skip the cache above so a
  // new message shows on the next poll; its POSTs still clear it.
  if (support) support.mountOwner(router, { reqIp });

  // Owner posts with reactions and comments (server/posts.js): the Posts tab.
  if (posts) posts.mountOwner(router);
  if (subscribers) subscribers.mountOwner(router);
  if (community) community.mountOwner(router);

  // People by talk hours with the badge they hold, and a count per badge.
  router.get('/api/badges', (req, res) => {
    res.json(badges.dashboardView(store));
  });

  // Summing 30 days of per-country/city/feature maps was the most expensive
  // part of the Overview (tens of thousands of keys, every 12s poll). Only
  // today's UTC day is still being written, so the other 29 are summed once
  // and cached until the day rolls over; today is added on top each time.
  let aggCache = { sig: '', fields: {} };
  function aggregateDays(days, keys, field) {
    const done = keys.slice(0, -1);
    const sig = done.join(',');
    if (aggCache.sig !== sig) aggCache = { sig, fields: {} };
    let base = aggCache.fields[field];
    if (!base) {
      base = new Map();
      for (const k of done) {
        for (const [name, n] of Object.entries(days[k][field] || {})) base.set(name, (base.get(name) || 0) + n);
      }
      aggCache.fields[field] = base;
    }
    const out = Object.fromEntries(base);
    const last = keys[keys.length - 1];
    if (last) for (const [name, n] of Object.entries(days[last][field] || {})) out[name] = (out[name] || 0) + n;
    return out;
  }

  function peakHour(dayBucket, field) {
    let best = null;
    (dayBucket.hours || []).forEach((h, i) => { if ((h[field] || 0) > 0 && (best === null || h[field] > dayBucket.hours[best][field])) best = i; });
    return best;
  }

  router.get('/api/overview', (req, res) => {
    const runtime = getRuntime();
    const days = store.data.analytics.days;
    const keys = Object.keys(days).sort().slice(-30);
    // The traffic chart and the tiles are cut on the owner's local day, so
    // "today" on the dashboard is the same day the owner is living in.
    const report = activityReport(req);
    const series = report.daily.map((d) => ({
      day: d.day, visits: d.visits, uniques: d.uniques, connections: d.connections, matches: d.matches,
      messages: d.messages, reports: d.reports, errors: d.errors, peakOnline: d.peakOnline, newAccounts: d.newAccounts,
      bots: d.bots,
    }));
    const today = report.today;
    const agg = (field) => aggregateDays(days, keys, field);
    const topics = Object.entries(store.data.analytics.topics).sort((a, b) => b[1] - a[1]).slice(0, 30);
    res.json({
      // Everyone online, with IPs, is the Live tab's job; the Overview only
      // needs the counts, so don't ship (and serialise) the whole list here.
      runtime: { ...runtime, users: undefined },
      timezone: report.timezone,
      offset: report.offset,
      todayWindow: report.todayWindow,
      yesterdayWindow: report.yesterdayWindow,
      today: {
        day: today.day, visits: today.visits, uniques: today.uniques, connections: today.connections, matches: today.matches,
        messages: today.messages, peakOnline: today.peakOnline, bots: today.bots,
        peakVoice: today.peakVoice || 0, peakText: today.peakText || 0,
        // Local hour (0-23) each peak happened in, or null when there was none.
        peakVoiceHour: peakHour(today, 'peakVoice'), peakTextHour: peakHour(today, 'peakText'),
      },
      yesterday: { day: report.yesterday.day, visits: report.yesterday.visits, uniques: report.yesterday.uniques, connections: report.yesterday.connections, matches: report.yesterday.matches, messages: report.yesterday.messages, peakOnline: report.yesterday.peakOnline, peakVoice: report.yesterday.peakVoice || 0, peakText: report.yesterday.peakText || 0, bots: report.yesterday.bots },
      yesterdaySoFar: report.yesterdaySoFar,
      changeVsYesterday: report.changeVsYesterday,
      totals: store.data.analytics.totals,
      series,
      countries: Object.entries(agg('countries')).sort((a, b) => b[1] - a[1]).slice(0, 15),
      cities: Object.entries(agg('cities')).sort((a, b) => b[1] - a[1]).slice(0, 15),
      features: rankFeatures(agg('features')),
      // Human page views by area of the site, and crawler hits by crawler.
      // Both are new: before this the dashboard could see neither.
      sections: Object.entries(agg('sections')).sort((a, b) => b[1] - a[1]),
      crawlers: Object.entries(agg('crawlers')).sort((a, b) => b[1] - a[1]).slice(0, 15),
      // The day visitor counts stopped including crawlers, so the UI can mark
      // the discontinuity rather than draw one misleading line across it.
      humanSince: store.data.analytics.humanSince || null,
      topics,
      conclusion: generateConclusion(runtime, report),
      maintenance: store.data.settings.maintenance,
      modes: store.siteModes(),
      counts: {
        reports: store.data.reports.length,
        unhandledReports: store.data.reports.filter((r) => !r.handled).length,
        autoReview: automod ? automod.openReviews() : 0,
        voiceAppeals: store.voiceAppeals().length,
        ageCases: store.ageCases().filter((c) => c.state === 'open').length,
        banAppeals: store.unansweredAppeals(),
        errors: store.data.errors.length,
        feedback: store.data.feedback.length,
        activeBans: store.activeBans().length,
        ...(support ? support.counts() : {}),
        accounts: Object.keys(store.data.accountsRegistry).length,
        premium: premiumRows().filter((r) => r.status === 'active').length,
      },
    });
  });

  router.get('/api/online', (req, res) => {
    const runtime = getRuntime();
    res.json({ users: runtime.users, live: runtime.live });
  });

  router.get('/api/live/stream', (req, res) => {
    if (streams.size >= MAX_STREAMS) return res.status(429).json({ error: 'Too many open dashboard streams.' });
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Accel-Buffering', 'no');
    req.socket.setTimeout(0);
    const client = { req, res };
    streams.add(client);
    // First frame immediately, so the page never shows a blank counter.
    res.write(`retry: 3000\ndata: ${JSON.stringify({ ...getLiveCounts(), ts: Date.now() })}\n\n`);
    req.on('close', () => streams.delete(client));
    if (!streamTimer) streamTimer = setInterval(streamTick, 2000);
  });

  // Activity reports: today (hour by hour), yesterday, the last 30 days and the
  // last 8 weeks - all cut on the owner's timezone rather than on UTC.
  router.get('/api/activity', (req, res) => {
    const report = activityReport(req);
    res.json({
      ...report,
      runtime: getRuntime(),
      savedTimezone: store.data.settings.timezone || 'UTC',
      // Flagged so the UI can say which days predate hourly recording and
      // therefore couldn't be re-cut precisely on the local day boundary.
      estimatedDays: report.daily.filter((d) => d.estimated).map((d) => d.day),
    });
  });

  // Audience (gender, age group, device, language, new vs returning) and
  // experience (wait, give-ups, call length, pairings, ratings) over the last
  // 1, 7 or 30 UTC days, plus a live breakdown of who is connected now.
  function audienceReport(req) {
    const range = [1, 7, 30].includes(Number(req.query.range)) ? Number(req.query.range) : 7;
    return audience.buildReport(store.data.analytics.days, range, getRuntime().users);
  }
  router.get('/api/audience', (req, res) => {
    res.json(audienceReport(req));
  });

  // Visits and activity between any two local times ("7am to 7am the next
  // day"), or a run of such days starting at a chosen hour.
  router.get('/api/window', (req, res) => {
    const tz = String(req.query.tz || store.data.settings.timezone || 'UTC');
    const shifted = analytics.shiftedDays(store.data.analytics.days, { tz, startHour: req.query.startHour, count: req.query.count });
    if (!req.query.preset && !req.query.from && !req.query.to) return res.json({ shifted });
    const report = analytics.windowReport(store.data.analytics.days, {
      from: String(req.query.from || ''), to: String(req.query.to || ''), tz,
      preset: req.query.preset ? String(req.query.preset) : '', startHour: req.query.startHour,
    });
    if (report.error) return res.status(400).json({ error: report.error });
    res.json({ ...report, shifted });
  });

  router.post('/api/timezone', (req, res) => {
    const tz = (req.body || {}).timezone;
    if (!analytics.isValidTimezone(tz)) return res.status(400).json({ error: 'Unknown timezone.' });
    store.data.settings.timezone = tz;
    store.audit('timezone', reqIp(req), `Report timezone set to ${tz}`);
    store.persistDurable();
    res.json({ ok: true, timezone: tz });
  });

  // Bot quarantine: guests (and addresses) that ended many matches within
  // seconds are matched only with each other. Testing the app by skipping
  // fast trips it, so the owner can see it and let people out.
  router.get('/api/quarantine', (req, res) => {
    res.json({ entries: quarantineTools ? quarantineTools.list() : [] });
  });
  router.post('/api/quarantine/release', (req, res) => {
    const key = String((req.body || {}).key || '');
    if (!quarantineTools || !key) return res.status(400).json({ error: 'Which one?' });
    const released = quarantineTools.release(key);
    store.audit('quarantine', reqIp(req), `Released ${key === 'all' ? 'everyone' : key} from bot quarantine (${released})`);
    res.json({ ok: true, released });
  });

  router.get('/api/reports', (req, res) => {
    const counts = store.reportCounts();
    // ?user=<clientId> returns every report on that one person, not just the
    // newest 300, so the "Most reported" drill-down shows their full record.
    const user = typeof req.query.user === 'string' ? req.query.user : '';
    // ?status=open|handled filters before the 300 cap so older handled
    // reports are still reachable.
    const status = req.query.status;
    let source = user
      ? store.data.reports.filter((r) => r.reported && r.reported.clientId === user)
      : store.data.reports;
    if (status === 'handled') source = source.filter((r) => r.handled);
    else if (status === 'open') source = source.filter((r) => !r.handled);
    if (!user) source = source.slice(0, 300);
    const withCounts = source.map((r) => ({
      ...r,
      totalReportsOnUser: r.reported ? counts.get(r.reported.clientId) || 0 : 0,
      activeBan: r.reported ? !!store.findActiveBan(r.reported.clientId, r.reported.ip, { deviceId: r.reported.deviceId }) : false,
    }));
    // Leaderboard of the most-reported people over the chosen window (days,
    // 0 = everything on record), with their ban state for one-click action.
    const days = Math.max(0, Math.min(Number(req.query.days) || 0, 3650));
    const since = days ? Date.now() - days * 86400000 : 0;
    const top = store.topReported({ since, limit: 100 }).map((u) => ({
      ...u,
      activeBan: !!store.findActiveBan(u.clientId, u.ip),
    }));
    const reasons = new Map();
    for (const r of store.data.reports) {
      if (r.ts < since) continue;
      const k = r.reason || 'Other';
      reasons.set(k, (reasons.get(k) || 0) + 1);
    }
    res.json({
      reports: withCounts,
      total: store.data.reports.length,
      open: store.data.reports.filter((r) => !r.handled).length,
      handled: store.data.reports.filter((r) => r.handled).length,
      top,
      days,
      reasons: [...reasons.entries()].sort((a, b) => b[1] - a[1]),
    });
  });

  router.post('/api/reports/:id/handled', (req, res) => {
    const rec = store.data.reports.find((r) => r.id === req.params.id);
    if (!rec) return res.status(404).json({ error: 'Report not found.' });
    rec.handled = true;
    store.save();
    res.json({ ok: true });
  });

  router.post('/api/reports/user/:clientId/handled', (req, res) => {
    const n = store.markReportsHandledFor(req.params.clientId);
    store.audit('reports', reqIp(req), `Marked ${n} report(s) on ${req.params.clientId} handled`);
    res.json({ ok: true, handled: n });
  });

  // Clears the whole unhandled queue in one step. Only flips the flag; every
  // report stays on record under the Handled filter.
  router.post('/api/reports/handled-all', (req, res) => {
    const n = store.markAllReportsHandled();
    store.audit('reports', reqIp(req), `Marked all ${n} open report(s) handled`);
    res.json({ ok: true, handled: n });
  });

  router.get('/api/bans', (req, res) => {
    res.json({ bans: store.data.bans.slice(0, 300).map(({ deviceId, ...b }) => ({ ...b, deviceBound: !!deviceId })), now: Date.now() });
  });

  router.post('/api/ban', (req, res) => {
    const { clientId, ip, username, country, city, reason, minutes, account } = req.body || {};
    if (!clientId && !ip && !account) return res.status(400).json({ error: 'clientId, account or ip required.' });
    const mins = Math.min(Math.max(Number(minutes) || 30, 30), 5 * 365 * 24 * 60); // 30 min .. 5 years
    // "Also ban this device" is on unless the owner turns it off: a ban on a
    // clientId alone is undone by clearing site data. The id comes from the
    // dashboard row when it knows one, else from the person's live profile.
    const body = req.body || {};
    const wantDevice = body.alsoDevice !== false;
    let deviceId = null;
    if (wantDevice) {
      const given = typeof body.deviceId === 'string' && /^[wa]:[A-Za-z0-9_-]{16,128}$/.test(body.deviceId) ? body.deviceId : '';
      deviceId = given || (clientId && deviceIdOfClient ? deviceIdOfClient(clientId) : null) || null;
    }
    const ban = store.addBan({ clientId, ip, username, country, city, reason, minutes: mins, account, deviceId });
    // The evidence behind it (conversation, reports) is frozen on a case file.
    const bc = automod && automod.recordManual({ type: 'ban', clientId: ban.clientId, account: ban.account, username, country, ip, reason, minutes: mins, banId: ban.id });
    if (bc) ban.caseId = bc.id;
    store.audit('ban', reqIp(req), `Banned ${username || clientId || account || ip} for ${mins} min${ban.deviceId ? ' (device too)' : ''}${ban.account ? ` (account ${ban.account})` : ''} - ${reason || 'no reason'}`);
    kickBanned(ban.clientId, ip, ban);
    res.json({ ok: true, ban });
  });

  // --- Case files (server/case-files.js) --------------------------------------
  // Every warning and ban with its evidence: the rule that fired, the
  // conversation, the reports, the sanction and the appeal thread.
  router.get('/api/cases', (req, res) => {
    if (!automod) return res.status(503).json({ error: 'Auto-mod is not running.' });
    res.json(automod.cases.listRows({ q: req.query.q, filter: String(req.query.filter || ''), limit: Math.min(Number(req.query.limit) || 300, 500) }));
  });
  router.get('/api/cases/:id', (req, res) => {
    if (!automod) return res.status(503).json({ error: 'Auto-mod is not running.' });
    const d = automod.cases.detail(req.params.id);
    if (!d) return res.status(404).json({ error: 'Case not found (the oldest cases are dropped to keep the store small).' });
    store.audit('case_view', reqIp(req), `Opened case file for ${d.case.person.username || d.case.person.clientId || 'a user'}`);
    res.json(d);
  });
  router.post('/api/cases/:id/note', (req, res) => {
    if (!automod) return res.status(503).json({ error: 'Auto-mod is not running.' });
    const c = automod.cases.addNote(req.params.id, (req.body || {}).text, 'owner');
    if (!c) return res.status(400).json({ error: 'Case not found or note empty.' });
    store.audit('case_note', reqIp(req), `Added a note to the case for ${c.person.username || c.person.clientId || 'a user'}`);
    res.json({ ok: true, notes: c.notes });
  });

  // --- Auto-mod (server/automod.js) ------------------------------------------
  router.get('/api/automod', (req, res) => {
    if (!automod) return res.status(503).json({ error: 'Auto-mod is not running.' });
    res.json({ ...automod.summary(), emailAlerts: !!(mail.configured() && ALERT_EMAIL) });
  });
  router.get('/api/automod/simulate', (req, res) => {
    if (!automod) return res.status(503).json({ error: 'Auto-mod is not running.' });
    res.json(automod.simulate());
  });
  router.post('/api/automod/settings', (req, res) => {
    if (!automod) return res.status(503).json({ error: 'Auto-mod is not running.' });
    res.json({ ok: true, settings: automod.updateSettings(req.body || {}, reqIp(req)) });
  });
  router.post('/api/automod/decide', (req, res) => {
    const b = req.body || {};
    const out = automod ? automod.decide(String(b.key || ''), String(b.action || ''), { minutes: b.minutes, ip: reqIp(req) }) : { error: 'Auto-mod is not running.' };
    if (out.error) return res.status(400).json(out);
    res.json(out);
  });
  router.post('/api/automod/undo/:id', (req, res) => {
    const out = automod ? automod.undo(req.params.id, reqIp(req)) : { error: 'Auto-mod is not running.' };
    if (out.error) return res.status(400).json(out);
    res.json(out);
  });

  // --- Voice check (server/voice-check.js) -----------------------------------
  // How many profiles stand where, how the model scored on speech it never
  // trained on, and the appeals waiting for a person to decide.
  router.get('/api/voice', (req, res) => {
    const now = Date.now();
    const counts = { on: 0, pending: 0, confirmed: 0, unclear: 0, mismatch: 0, reviewed: 0, disputed: 0 };
    for (const rec of Object.values(store.data.voice || {})) {
      if (!rec) continue;
      if (rec.on !== false) counts.on++;
      const st = voiceCheck.status(rec, rec.g, rec.on !== false, now);
      if (counts[st] !== undefined) counts[st]++;
      if (voiceCheck.disputed(rec, rec.g, rec.on !== false, now)) counts.disputed++;
    }
    const appeals = store.voiceAppeals().map(({ clientId, rec }) => {
      const est = voiceCheck.estimate(rec, now);
      return {
        clientId,
        username: rec.appeal.username || '',
        country: rec.appeal.country || '',
        account: rec.appeal.account || null,
        gender: rec.appeal.gender,
        note: rec.appeal.note || '',
        at: rec.appeal.at,
        calls: est ? est.sessions : 0,
        // What the model heard, in the words the product uses: never a gender.
        sounds: est ? (est.label === 'female' ? 'feminine' : 'masculine') : null,
        confidence: est ? Math.round(est.confidence * 100) : null,
        disputes: (rec.d || []).length,
      };
    });
    const m = voiceCheck.MODEL;
    res.json({
      enabled: flags.isOn('voiceCheck'),
      counts,
      appeals,
      model: { kind: m.kind, trainedAt: m.trainedAt, thresholds: m.thresholds, test: m.metrics && m.metrics.test, data: m.data },
    });
  });
  router.post('/api/voice/appeal', (req, res) => {
    const b = req.body || {};
    const clientId = String(b.clientId || '');
    const next = voiceCheck.decideAppeal(store.voiceGet(clientId), b.grant === true);
    if (!next) return res.status(400).json({ error: 'No open appeal for that profile.' });
    store.voiceSet(clientId, next);
    store.audit('voice_appeal', reqIp(req), `${b.grant === true ? 'Granted' : 'Declined'} voice check review for ${next.appeal.username || clientId}`);
    if (onVoiceDecision) onVoiceDecision(clientId);
    res.json({ ok: true });
  });

  // --- Age disputes (server/age-case.js) -------------------------------------
  // Someone flagged as a possible minor who says they are 18+. There is no
  // third-party check: a moderator decides from the evidence, with a reason,
  // and the person stays restricted until then. A claim never lifts anything.
  router.get('/api/age-cases', (req, res) => {
    const all = store.ageCases();
    const counts = { open: 0, restricted: 0, cleared: 0 };
    for (const c of all) if (counts[c.state] !== undefined) counts[c.state]++;
    const order = { open: 0, restricted: 1, cleared: 2 };
    const cases = all.slice().sort((a, b) => (order[a.state] - order[b.state]) || (b.updatedAt - a.updatedAt)).slice(0, 200);
    res.json({ counts, cases });
  });
  router.post('/api/age-cases/flag', (req, res) => {
    const b = req.body || {};
    const clientId = typeof b.clientId === 'string' ? b.clientId.trim().slice(0, 100) : '';
    const reason = String(b.reason || '').trim();
    if (!clientId) return res.status(400).json({ error: 'Pick a user to flag.' });
    if (reason.length < 5) return res.status(400).json({ error: 'Say why they look like a minor (at least 5 characters).' });
    const rec = ageCase.flag(store.ageCaseGet(clientId), { clientId, username: b.username, account: b.account, source: 'moderator', reason });
    store.ageCaseSet(clientId, rec);
    store.audit('age_flag', reqIp(req), `Flagged ${rec.username || clientId} as a possible minor`);
    if (onAgeDecision) onAgeDecision(clientId);
    res.json({ ok: true, case: rec });
  });
  router.post('/api/age-cases/claim', (req, res) => {
    const b = req.body || {};
    const clientId = String(b.clientId || '');
    const next = ageCase.addClaim(store.ageCaseGet(clientId), b.text, { source: 'moderator-note' });
    if (!next) return res.status(400).json({ error: 'Write what they said, on a case that exists.' });
    store.ageCaseSet(clientId, next);
    res.json({ ok: true, case: next });
  });
  router.post('/api/age-cases/decide', (req, res) => {
    const b = req.body || {};
    const clientId = String(b.clientId || '');
    const out = ageCase.decide(store.ageCaseGet(clientId), { outcome: b.outcome, reason: b.reason, by: 'owner' });
    if (!out.ok) return res.status(400).json({ error: out.error });
    store.ageCaseSet(clientId, out.rec);
    store.audit('age_decision', reqIp(req), `${out.rec.state === 'cleared' ? 'Cleared' : 'Confirmed restriction for'} ${out.rec.username || clientId}: ${String(b.reason).trim().slice(0, 120)}`);
    if (onAgeDecision) onAgeDecision(clientId);
    res.json({ ok: true, case: out.rec });
  });

  // --- Friend restrictions ---------------------------------------------------
  // A step short of a ban: for a number of days the person cannot send or
  // accept friend requests. They can still talk, chat and use everything else.
  router.get('/api/friend-restrictions', (req, res) => {
    res.json({ restrictions: store.friendRestrictions(), now: Date.now() });
  });
  router.post('/api/friend-restrictions', (req, res) => {
    const b = req.body || {};
    let clientId = typeof b.clientId === 'string' ? b.clientId.trim().slice(0, 100) : '';
    let account = typeof b.account === 'string' ? b.account.trim().slice(0, 100) : '';
    // The dashboard's free-text box sends one value: an account name if one
    // exists by that name, otherwise a client ID.
    if (clientId && !account && store.getAccountClientId && store.getAccountClientId(clientId.toLowerCase())) { account = clientId; clientId = ''; }
    const days = Math.round(Number(b.days));
    if (!clientId && !account) return res.status(400).json({ error: 'Pick a user to restrict.' });
    if (!(days >= 1 && days <= 365)) return res.status(400).json({ error: 'Choose 1 to 365 days.' });
    const rec = store.addFriendRestriction({ clientId, account, username: b.username, reason: b.reason, days });
    store.audit('friend_restrict', reqIp(req), `Restricted friend requests for ${rec.username || rec.clientId || rec.account} for ${days} day(s) - ${rec.reason || 'no reason'}`);
    if (onFriendRestriction) onFriendRestriction(rec);
    res.json({ ok: true, restriction: rec });
  });
  router.post('/api/friend-restrictions/lift', (req, res) => {
    const rec = store.liftFriendRestriction((req.body || {}).id);
    if (!rec) return res.status(404).json({ error: 'Restriction not found or already over.' });
    store.audit('friend_unrestrict', reqIp(req), `Lifted friend restriction on ${rec.username || rec.clientId || rec.account}`);
    res.json({ ok: true });
  });

  // --- TalkGuard model + behaviour patterns ---------------------------------
  router.get('/api/talkguard', (req, res) => {
    if (!talkguard) return res.status(503).json({ error: 'TalkGuard is not running.' });
    // Today's counts of the behaviour signals (patterns.js) and ban evasion, so a
    // quiet day and a script run read differently at a glance.
    const f = (store.day() || {}).features || {};
    const counters = {};
    for (const k of ['spam_copypaste', 'spam_same_text', 'spam_link_first', 'spam_friend_spray', 'spam_voice_spray', 'ban_evasion']) counters[k] = f[k] || 0;
    res.json({ model: talkguard.summary(), patterns: patterns ? { ...patterns.summary(), counters } : null });
  });
  router.post('/api/talkguard/score', (req, res) => {
    const text = String((req.body || {}).text || '').slice(0, 600);
    res.json({ scores: talkguard ? talkguard.score(text) : null });
  });
  router.post('/api/talkguard/label', (req, res) => {
    const b = req.body || {};
    const lbl = String(b.label || '');
    if (!['abuse', 'sexual', 'spam', 'fine', 'skip'].includes(lbl)) return res.status(400).json({ error: 'Unknown label.' });
    const ok = b.id ? talkguard.label(String(b.id), lbl) : talkguard.addExample(String(b.text || ''), lbl, 'owner');
    if (!ok) return res.status(404).json({ error: 'Not found.' });
    res.json({ ok: true });
  });
  router.post('/api/talkguard/retrain', (req, res) => {
    const st = talkguard.retrain();
    store.audit('talkguard', reqIp(req), `Retrained TalkGuard (v${st.version})`);
    res.json({ ok: true, stats: st });
  });

  // Send one person a warning about their behaviour. It appears in the app as a
  // notice they must acknowledge - immediately if they are online, otherwise on
  // their next visit. Nothing is blocked; a ban is still the separate step.
  router.post('/api/warn', (req, res) => {
    const b = req.body || {};
    const clientId = typeof b.clientId === 'string' ? b.clientId.slice(0, 100) : '';
    const account = typeof b.account === 'string' ? b.account.slice(0, 100) : '';
    const message = String(b.message || '').trim().slice(0, 600);
    const reason = String(b.reason || '').trim().slice(0, 80);
    if (!clientId && !account) return res.status(400).json({ error: 'Pick a user to warn.' });
    if (message.length < 5) return res.status(400).json({ error: 'Write the warning message (at least 5 characters).' });
    const w = store.addWarning({
      clientId, account,
      username: String(b.username || '').slice(0, 60),
      country: String(b.country || '').slice(0, 60),
      reason, message,
    });
    const wc = automod && automod.recordManual({ type: 'warning', clientId, account, username: w.username, country: w.country, reason: reason || message, message, warningId: w.id });
    if (wc) w.caseId = wc.id;
    const sentTo = deliverWarning ? deliverWarning(w) : 0;
    store.audit('warn', reqIp(req), `Warned ${w.username || clientId || account}${reason ? ` (${reason})` : ''}${sentTo ? ' - delivered live' : ' - queued for next visit'}`);
    res.json({ ok: true, warning: w, delivered: sentTo > 0 });
  });

  // Every warning, newest first, or one person's history when clientId /
  // account is given (the send dialog shows it before you write another).
  router.get('/api/warnings', (req, res) => {
    const clientId = String(req.query.clientId || '');
    const account = String(req.query.account || '').toLowerCase();
    let list = store.data.warnings || [];
    if (clientId || account) list = list.filter((w) => (clientId && w.clientId === clientId) || (account && w.account === account));
    res.json({ warnings: list.slice(0, 500), total: list.length });
  });

  router.post('/api/warnings/:id/withdraw', (req, res) => {
    const w = store.withdrawWarning(req.params.id);
    if (!w) return res.status(404).json({ error: 'Already acknowledged, withdrawn or not found.' });
    store.audit('warn_withdraw', reqIp(req), `Withdrew warning to ${w.username || w.clientId || w.account}`);
    res.json({ ok: true });
  });

  // Answer a ban appeal and decide what happens to the person, in one step.
  //   action: reply (answer only), keep (answer, ban stays), lift (answer and
  //           lift it: they leave the banned screen now) or change (answer and
  //           set a new length from now, shorter or longer, `minutes`).
  // Extras, on top of any action:
  //   restrictDays  also stop friend requests for that many days (1-365)
  //   ageReview     also open an age case: restricted until a moderator decides
  router.post('/api/bans/:id/appeals/:aid/reply', (req, res) => {
    const body = req.body || {};
    const text = String(body.message || '').trim().slice(0, 1000);
    if (text.length < 2) return res.status(400).json({ error: 'Write the reply first.' });
    const action = ['lift', 'keep', 'change'].includes(body.action) ? body.action : 'reply';
    const minutes = Math.round(Number(body.minutes));
    if (action === 'change' && !(minutes >= 30 && minutes <= 5 * 365 * 24 * 60)) return res.status(400).json({ error: 'Choose how long the ban should last.' });
    const restrictDays = body.restrictDays ? Math.round(Number(body.restrictDays)) : 0;
    if (body.restrictDays && !(restrictDays >= 1 && restrictDays <= 365)) return res.status(400).json({ error: 'Friend restriction: choose 1 to 365 days.' });
    const ban = store.data.bans.find((b) => b.id === req.params.id);
    if (!ban) return res.status(404).json({ error: 'Appeal not found.' });
    const who = ban.username || ban.account || ban.clientId || ban.ip;
    const wantsPerson = restrictDays || body.ageReview === true;
    if (wantsPerson && !ban.clientId && !ban.account) return res.status(400).json({ error: 'This ban has no profile or account to restrict.' });
    const out = store.replyBanAppeal(req.params.id, req.params.aid, text);
    if (!out) return res.status(404).json({ error: 'Appeal not found.' });
    const did = [];
    if (action === 'lift') { store.liftBan(ban.id); did.push('lifted the ban'); }
    else if (action === 'change') { store.setBanExpiry(ban.id, minutes); did.push(`set the ban to ${minutes} min from now`); }
    else if (action === 'keep') did.push('kept the ban');
    if (restrictDays) {
      const rec = store.addFriendRestriction({ clientId: ban.clientId, account: ban.account, username: ban.username, reason: `After ban appeal: ${ban.reason || 'no reason'}`, days: restrictDays });
      did.push(`restricted friend requests for ${restrictDays} day(s)`);
      if (onFriendRestriction) onFriendRestriction(rec);
    }
    if (body.ageReview === true) {
      const cid = ban.clientId || store.getAccountClientId(ban.account);
      if (cid) {
        store.ageCaseSet(cid, ageCase.flag(store.ageCaseGet(cid), { clientId: cid, username: ban.username, account: ban.account, source: 'ban-appeal', reason: `Ban: ${ban.reason || 'no reason'}. They appealed: ${String(out.appeal.text || '').slice(0, 200)}` }));
        did.push('opened an age review (restricted until decided)');
        if (onAgeDecision) onAgeDecision(cid);
      }
    }
    store.audit('ban-appeal-reply', reqIp(req), `Replied to ban appeal from ${who}${did.length ? ' and ' + did.join(', ') : ''}`);
    if (pushBanUpdate) pushBanUpdate(ban);
    res.json({ ok: true, lifted: action === 'lift', did });
  });

  router.post('/api/unban', (req, res) => {
    const ban = store.liftBan((req.body || {}).banId);
    if (!ban) return res.status(404).json({ error: 'Ban not found or already lifted.' });
    store.audit('unban', reqIp(req), `Lifted ban on ${ban.username || ban.clientId || ban.ip}`);
    if (pushBanUpdate) pushBanUpdate(ban);
    res.json({ ok: true });
  });

  router.get('/api/errors', (req, res) => {
    res.json({ errors: store.data.errors.slice(0, 300) });
  });

  // Errors are collapsed by message and never expire on their own, so a bug
  // fixed weeks ago keeps sitting at the top of the tab. Let the owner clear
  // one (or all) and see whether it comes back.
  router.post('/api/errors/dismiss', (req, res) => {
    const { id, all } = req.body || {};
    if (all) {
      const n = store.data.errors.length;
      store.data.errors = [];
      store.audit('errors_cleared', reqIp(req), `Cleared ${n} error record(s)`);
    } else {
      const before = store.data.errors.length;
      store.data.errors = store.data.errors.filter((e) => e.id !== id);
      if (store.data.errors.length === before) return res.status(404).json({ error: 'Error not found.' });
    }
    store.persistDurable();
    res.json({ ok: true, remaining: store.data.errors.length });
  });

  router.get('/api/feedback', (req, res) => {
    // clientId/account stay server-side; the dashboard only needs to know
    // whether a reply is possible.
    res.json({
      feedback: store.data.feedback.slice(0, 300).map(({ clientId, account, ...f }) => ({ ...f, canReply: !!(clientId || account) })),
    });
  });

  // Reply to one feedback message. Shown in the app to whoever sent it - now if
  // they are online, otherwise on their next visit. Replying again replaces it.
  router.post('/api/feedback/:id/reply', (req, res) => {
    const text = String((req.body || {}).message || '').trim().slice(0, 1000);
    if (text.length < 2) return res.status(400).json({ error: 'Write the reply first.' });
    const f = store.setFeedbackReply(req.params.id, text);
    if (!f) return res.status(404).json({ error: 'Feedback not found, or sent before replies were supported.' });
    const sentTo = deliverFeedbackReply ? deliverFeedbackReply(f) : 0;
    store.audit('feedback-reply', reqIp(req), `Replied to feedback from ${f.username || 'unknown'}${sentTo ? ' - delivered live' : ' - queued for next visit'}`);
    const { clientId, account, ...out } = f;
    res.json({ ok: true, feedback: { ...out, canReply: true }, delivered: sentTo > 0 });
  });

  router.get('/api/accounts', (req, res) => {
    const accounts = Object.entries(store.data.accountsRegistry)
      // loginNets only feeds the login lockout; it is not dashboard data.
      .map(([key, { loginNets, ...a }]) => {
        // The credentials record holds the Google profile the user consented to
        // share; the registry holds the analytics metadata. The dashboard wants
        // both on one row, so join them here (credentials win - they are
        // refreshed on every Google sign-in), and never leak the password hash.
        const cred = (store.data.accounts || {})[key] || {};
        const g = cred.google || null;
        return {
          key,
          ...a,
          handle: cred.handle || null,
          friendId: cred.friendId || null,
          clientId: cred.clientId || a.clientId || null,
          email: (g && g.email) || cred.email || a.email || null,
          google: g && {
            id: g.sub || null,
            email: g.email || null,
            emailVerified: !!g.emailVerified,
            name: g.name || null,
            givenName: g.givenName || null,
            familyName: g.familyName || null,
            picture: g.picture || null,
            locale: g.locale || null,
            hostedDomain: g.hostedDomain || null,
            linkedAt: g.linkedAt || null,
            lastSignInAt: g.lastSignInAt || null,
          },
        };
      })
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    res.json({ accounts });
  });

  // --- Users tab --------------------------------------------------------------
  // One row per person with their profile and activity: friends, calls, talk
  // time and messages sent. Registered accounts always; guests only with
  // ?who=all, and only those who did something (called, messaged, befriended).
  const USERS_MAX_GUESTS = 3000;
  function userRows(who) {
    const mc = store.data.msgCounts || { since: 0, users: {}, base: null };
    // The history from before live counting began is counted once, as soon as
    // the transcript log is fully loaded, and saved - the log only keeps the
    // newest messages, so counting it again later would come out lower.
    const needBase = !mc.base && mc.since && store.transcriptsReady();
    const stats = getUserStats ? getUserStats(needBase ? mc.since : 0) : new Map();
    if (needBase) {
      const base = {};
      for (const [cid, r] of stats) if (r.friendMsgs) base[cid] = { f: r.friendMsgs, s: 0 };
      for (const m of store.data.transcripts) {
        if (m.kind !== 'stranger' || !m.fromClientId || !(m.ts < mc.since)) continue;
        (base[m.fromClientId] || (base[m.fromClientId] = { f: 0, s: 0 })).s += 1;
      }
      store.setMsgBase(base);
    }
    const baseUsers = (mc.base && mc.base.users) || {};
    const talk = store.data.talkTime || {};
    const lastSeenMap = (store.data.social && store.data.social.lastSeen) || {};
    const activity = (cid) => {
      const t = talk[cid] || {};
      const live = mc.users[cid] || {};
      const b = baseUsers[cid] || {};
      const st = stats.get(cid) || {};
      const strangerMessages = (live.s || 0) + (b.s || 0);
      const friendMessages = (live.f || 0) + (b.f || 0);
      return {
        friends: st.friends || 0,
        avatar: st.avatar || null,
        online: !!st.online,
        calls: t.calls || 0,
        talkSeconds: t.seconds || 0,
        activeSeconds: badges.countedSeconds(t),
        longestCall: t.longest || 0,
        lastTalkAt: t.lastAt || null,
        messages: strangerMessages + friendMessages,
        strangerMessages,
        friendMessages,
        lastMessageAt: live.t || null,
        plus: store.isPremiumClient ? !!store.isPremiumClient(cid) : false,
      };
    };
    const rows = [];
    const seen = new Set();
    for (const [key, a] of Object.entries(store.data.accountsRegistry)) {
      const cred = (store.data.accounts || {})[key] || {};
      const g = cred.google || {};
      const clientId = cred.clientId || a.clientId || null;
      if (clientId) seen.add(clientId);
      rows.push({
        clientId,
        account: key,
        handle: cred.handle || '',
        friendId: cred.friendId || '',
        username: a.username || key,
        name: g.name || a.nickname || '',
        method: a.method || '',
        email: g.email || cred.email || a.email || '',
        emailVerified: !!(g.email && g.emailVerified),
        picture: g.picture || '',
        country: a.country || '',
        city: a.city || '',
        createdAt: a.createdAt || null,
        lastSeen: a.lastSeen || lastSeenMap[clientId] || null,
        ...(clientId ? activity(clientId) : activity('')),
      });
    }
    if (who === 'all') {
      const guests = new Set([...Object.keys(talk), ...Object.keys(mc.users), ...Object.keys(baseUsers)]);
      for (const [cid, st] of stats) if (st.friends || st.online || st.guestId) guests.add(cid);
      const extra = [];
      for (const cid of guests) {
        if (seen.has(cid)) continue;
        const act = activity(cid);
        const gid = (stats.get(cid) || {}).guestId || '';
        if (!act.calls && !act.messages && !act.friends && !act.online && !gid) continue;
        const t = talk[cid] || {};
        extra.push({
          clientId: cid, account: null, friendId: gid,
          username: t.username || (mc.users[cid] || {}).u || cid,
          name: '', method: 'guest', email: '', emailVerified: false, picture: '',
          country: t.country || '', city: '', createdAt: null,
          lastSeen: lastSeenMap[cid] || t.lastAt || (mc.users[cid] || {}).t || null,
          ...act,
        });
      }
      extra.sort((x, y) => (y.talkSeconds - x.talkSeconds) || (y.messages - x.messages) || (y.friends - x.friends));
      rows.push(...extra.slice(0, USERS_MAX_GUESTS));
      return { rows, guestsTotal: extra.length };
    }
    return { rows, guestsTotal: null };
  }

  router.get('/api/users', (req, res) => {
    const { rows, guestsTotal } = userRows(req.query.who === 'all' ? 'all' : 'accounts');
    const mc = store.data.msgCounts || {};
    res.json({
      rows,
      guestsTotal,
      guestsCap: USERS_MAX_GUESTS,
      // When live message counting began, and whether older messages are in.
      msgSince: mc.since || null,
      msgHistory: !!mc.base,
    });
  });

  // --- Data tab ---------------------------------------------------------------
  // One row per person: account details (email, Google profile, location) joined
  // with the contact details captured from their chats, which only exist for
  // people who opted in (Settings > Privacy). Guests appear only once they have
  // opted in and shared something.
  function dataRows() {
    const rows = [];
    const byClient = new Map();
    for (const [key, a] of Object.entries(store.data.accountsRegistry)) {
      const cred = (store.data.accounts || {})[key] || {};
      const g = cred.google || {};
      const clientId = cred.clientId || a.clientId || null;
      const row = {
        clientId,
        account: key,
        username: a.username || key,
        name: g.name || a.nickname || '',
        method: a.method || '',
        email: g.email || cred.email || a.email || '',
        emailVerified: !!(g.email && g.emailVerified),
        picture: g.picture || '',
        locale: g.locale || '',
        country: a.country || '',
        city: a.city || '',
        ip: a.ip || '',
        createdAt: a.createdAt || null,
        lastSeen: a.lastSeen || null,
        consent: null,
        contacts: [],
      };
      rows.push(row);
      if (clientId) byClient.set(clientId, row);
    }
    const consent = store.data.contactConsent || {};
    for (const [clientId, c] of Object.entries(consent)) {
      const row = byClient.get(clientId);
      if (row) row.consent = c;
    }
    for (const [clientId, rec] of Object.entries(store.data.contactCapture || {})) {
      let row = byClient.get(clientId);
      if (!row) {
        row = {
          clientId, account: null, username: rec.username || clientId, name: '', method: 'guest',
          email: '', emailVerified: false, picture: '', locale: '', country: rec.country || '', city: '', ip: '',
          createdAt: null, lastSeen: rec.updatedAt || null, consent: consent[clientId] || null, contacts: [],
        };
        rows.push(row);
        byClient.set(clientId, row);
      }
      row.contacts = rec.items.slice();
      row.capturedAt = rec.updatedAt || null;
    }
    return rows.sort((a, b) => (b.capturedAt || b.lastSeen || 0) - (a.capturedAt || a.lastSeen || 0));
  }

  router.get('/api/data', (req, res) => {
    const subs = Object.values(store.data.subscribers || {});
    const wait = subs.filter((x) => /^notify:/.test(x.source || ''));
    res.json({ rows: dataRows(), subscribers: {
      confirmed: subs.filter((x) => x.status === 'confirmed').length,
      pending: subs.filter((x) => x.status === 'pending').length,
      // "Notify me" sign-ups for the Premium / shop launch.
      waitlist: wait.filter((x) => x.status === 'confirmed').length,
      waitlistPending: wait.filter((x) => x.status === 'pending').length,
    } });
  });

  // Everything held about one person, as a JSON file.
  router.get('/api/data/user/:id', (req, res) => {
    const id = String(req.params.id).replace(/\.json$/i, '');
    const row = dataRows().find((r) => r.clientId === id || r.account === id);
    if (!row) return res.status(404).json({ error: 'Not found.' });
    store.audit('export', reqIp(req), `Downloaded data for ${row.username}`);
    const safe = String(row.username).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40) || 'user';
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="talklive-user-${safe}.json"`);
    res.send(JSON.stringify({ exportedAt: new Date().toISOString(), ...row }, null, 2));
  });

  router.post('/api/data/delete', (req, res) => {
    const { clientId, type, value } = req.body || {};
    if (!clientId) return res.status(400).json({ error: 'clientId required.' });
    const ok = store.deleteCapturedContact(String(clientId), type ? String(type) : null, value ? String(value) : null);
    if (!ok) return res.status(404).json({ error: 'Nothing to delete.' });
    store.audit('data-delete', reqIp(req), type ? `Deleted captured ${type} for ${clientId}` : `Deleted all captured contacts for ${clientId}`);
    res.json({ ok: true });
  });

  // --- Chat transcripts -----------------------------------------------------
  //
  // Reading chat for quality is a conversation-level job, not a message-level
  // one: a flat feed of the newest 500 lines from 200 different pairs cannot be
  // read at all. So the store is folded into conversations here, each one
  // scored, and the client asks for the messages of a single conversation only
  // when it opens it. That keeps the list response a few kB no matter how much
  // is stored, which is what makes the tab usable on a phone.

  // Patterns worth an operator's attention, cheapest and most specific first.
  // These are triage hints for a human, never an automated action - so they are
  // deliberately broad, and a false positive costs one glance.
  // Shared with voice-message tagging, see moderation-tags.js.
  const { SEVERE, riskFlags } = modTags;

  // Folds the flat transcript store into conversations, newest activity first.
  // `store.data.transcripts` is newest-first and capped at 5000, so this is a
  // single pass over a bounded list.
  // Rebuilt only when a message arrives (the newest timestamp or the count
  // changes) or after 30s: every list view, search and thread used to redo the
  // whole 5,000-message pass, including the risk-word scan of every message.
  let convCache = { key: '', at: 0, map: null };
  function buildConversations() {
    const t = store.data.transcripts;
    const key = `${t.length}:${t.length ? t[0].ts : 0}`;
    if (convCache.map && convCache.key === key && Date.now() - convCache.at < 30000) return convCache.map;
    const map = buildConversationsUncached();
    convCache = { key, at: Date.now(), map };
    return map;
  }
  function buildConversationsUncached() {
    const byPair = new Map();
    for (const m of store.data.transcripts) {
      const key = m.pair || `${m.fromClientId}|${m.toClientId}`;
      let c = byPair.get(key);
      if (!c) {
        c = {
          pair: key,
          kind: m.kind || 'stranger',
          country: m.country || '',
          count: 0,
          start: m.ts,
          end: m.ts,
          // clientId -> display name, so a conversation knows both sides even
          // when only one of them ever sent anything.
          people: new Map(),
          senders: new Set(),
          flags: new Set(),
          severe: 0,
          // The store is newest-first, so the message that creates the
          // conversation is its most recent one - seed the preview from it here
          // rather than waiting for a later message to beat c.end, which by
          // construction none of them can.
          preview: String(m.text || '').slice(0, 120),
          messages: [],
        };
        byPair.set(key, c);
      }
      const flags = riskFlags(m.text);
      for (const f of flags) {
        c.flags.add(f);
        if (SEVERE.has(f)) c.severe++;
      }
      c.count++;
      if (m.ts > c.end) { c.end = m.ts; c.preview = String(m.text || '').slice(0, 120); }
      if (m.ts < c.start) c.start = m.ts;
      if (m.fromClientId) { c.people.set(m.fromClientId, m.from); c.senders.add(m.fromClientId); }
      if (m.toClientId) if (!c.people.has(m.toClientId)) c.people.set(m.toClientId, m.to);
      if (!c.country && m.country) c.country = m.country;
      c.messages.push({
        ts: m.ts,
        from: m.from,
        fromClientId: m.fromClientId,
        text: m.text,
        flags,
        id: m.msgId || null,
        replyTo: m.replyTo || null,
      });
    }
    return byPair;
  }

  // The list row: everything needed to decide whether to open it, and nothing
  // else. Message bodies stay behind the detail request.
  function conversationMeta(c) {
    const people = [...c.people.entries()].map(([clientId, name]) => ({
      clientId, name: name || clientId, spoke: c.senders.has(clientId),
    }));
    return {
      pair: c.pair,
      kind: c.kind,
      country: c.country,
      count: c.count,
      start: c.start,
      end: c.end,
      people,
      flags: [...c.flags],
      severe: c.severe,
      preview: c.preview,
      // A conversation only one side ever spoke in is the signature of a bot,
      // a scraper, or someone who got ignored - all worth seeing at a glance.
      oneSided: c.senders.size < 2,
    };
  }

  router.get('/api/transcripts', (req, res) => {
    const q = String(req.query.q || '').toLowerCase().trim();
    const pair = String(req.query.pair || '');
    const byPair = buildConversations();

    // Detail view: one conversation, oldest message first so it reads top down.
    if (pair) {
      const c = byPair.get(pair);
      if (!c) return res.status(404).json({ error: 'not found' });
      const meta = conversationMeta(c);
      meta.messages = c.messages.slice().reverse();
      return res.json({ conversation: meta });
    }

    let list = [...byPair.values()];
    if (q) {
      list = list.filter((c) => {
        for (const [clientId, name] of c.people) {
          if (clientId.toLowerCase().includes(q) || String(name || '').toLowerCase().includes(q)) return true;
        }
        return c.messages.some((m) => String(m.text || '').toLowerCase().includes(q));
      });
    }
    const kind = String(req.query.kind || '');
    if (kind === 'friend' || kind === 'stranger') list = list.filter((c) => c.kind === kind);
    if (req.query.flagged === '1') list = list.filter((c) => c.flags.size > 0);

    const sort = String(req.query.sort || 'recent');
    if (sort === 'longest') list.sort((a, b) => b.count - a.count || b.end - a.end);
    else if (sort === 'risk') list.sort((a, b) => (b.severe - a.severe) || (b.flags.size - a.flags.size) || (b.end - a.end));
    else list.sort((a, b) => b.end - a.end);

    // Server-side paging: 50 threads a page by default, so the list stays a
    // few KB however many conversations match.
    const size = Math.min(200, Math.max(10, Number(req.query.size) || 50));
    const pages = Math.max(1, Math.ceil(list.length / size));
    const page = Math.min(pages, Math.max(1, Number(req.query.page) || 1));
    res.json({
      total: store.data.transcripts.length,
      conversations: list.slice((page - 1) * size, page * size).map(conversationMeta),
      matched: list.length,
      page, pages, size,
    });
  });

  // Friend voice messages, newest first, with their transcript and triage
  // tags. Audio is fetched per clip, only when the owner presses play.
  let voiceCache = null;
  router.get('/api/voice-notes', async (req, res) => {
    try {
      const q = String(req.query.q || '').toLowerCase().trim();
      // Listing reads every clip's header from disk; the metadata is cached
      // for 45s (any owner action clears it) and audio is never in the list.
      if (!voiceCache || Date.now() - voiceCache.at > 45000) voiceCache = { at: Date.now(), all: await store.listVoiceNotes(500) };
      const all = voiceCache.all;
      let list = all;
      if (req.query.flagged === '1') list = list.filter((n) => n.tags && n.tags.flags && n.tags.flags.length);
      if (q) {
        list = list.filter((n) => [n.fromName, n.toName, n.from, n.to, n.transcript,
          ...((n.tags && n.tags.topics) || []), ...((n.tags && n.tags.flags) || [])]
          .some((v) => String(v || '').toLowerCase().includes(q)));
      }
      const flagged = all.filter((n) => n.tags && n.tags.flags && n.tags.flags.length).length;
      const severe = (n) => ((n.tags && n.tags.flags) || []).some((f) => SEVERE.has(f));
      if (req.query.sort === 'risk') list = list.slice().sort((a, b) => (severe(b) - severe(a)) || (b.ts - a.ts));
      const vsize = Math.min(100, Math.max(10, Number(req.query.size) || 50));
      const vpages = Math.max(1, Math.ceil(list.length / vsize));
      const vpage = Math.min(vpages, Math.max(1, Number(req.query.page) || 1));
      res.json({
        total: all.length,
        flagged,
        matched: list.length,
        ai: modTags.aiConfigured(),
        notes: list.slice((vpage - 1) * vsize, vpage * vsize).map((n) => ({ ...n, severe: severe(n) })),
        page: vpage, pages: vpages, size: vsize,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  const listenLog = new Map(); // id -> ts, so replays and range requests log once
  router.get('/api/voice-notes/:id/audio', async (req, res) => {
    const id = String(req.params.id || '');
    if (!/^v[a-f0-9]{24}$/.test(id)) return res.status(404).json({ error: 'not found' });
    try {
      const rec = await store.getVoiceNote(id);
      if (!rec) return res.status(404).json({ error: 'not found' });
      // Listening to someone's voice message is logged, like any other
      // moderation action.
      const last = listenLog.get(id) || 0;
      if (Date.now() - last > 10 * 60000) {
        listenLog.set(id, Date.now());
        store.audit('voice_listen', reqIp(req), id);
      }
      res.setHeader('Content-Type', rec.mime || 'audio/webm');
      res.setHeader('Content-Length', rec.bytes.length);
      res.end(rec.bytes);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Talk time per person, re-cut to a range: all | today | 7d | 30d.
  function talkTimeRows(range) {
    const days = range === 'today' ? 1 : range === '7d' ? 7 : range === '30d' ? 30 : 0;
    const since = days ? store.dayKey(Date.now() - (days - 1) * 86400000) : '';
    const rows = [];
    for (const [clientId, r] of Object.entries(store.data.talkTime || {})) {
      let seconds = r.seconds || 0;
      let calls = r.calls || 0;
      // Active = what counts for badges: base + active talk (all time), or the
      // active talk of the range.
      let active = badges.countedSeconds(r);
      if (days) {
        seconds = 0; calls = 0; active = 0;
        for (const [k, d] of Object.entries(r.days || {})) if (k >= since) { seconds += d.s || 0; calls += d.n || 0; active += d.a || 0; }
      }
      if (!calls) continue;
      const key = store.findUsernameByClientId(clientId);
      const acc = key ? (store.data.accountsRegistry[key] || {}) : null;
      rows.push({
        clientId,
        username: r.username || (acc && acc.username) || clientId,
        account: acc ? (acc.username || key) : null,
        country: r.country || '',
        seconds,
        active,
        base: days ? 0 : (r.base || 0),
        calls,
        avg: Math.round(seconds / calls),
        longest: r.longest || 0,
        lastAt: r.lastAt || 0,
      });
    }
    return rows.sort((a, b) => b.seconds - a.seconds);
  }

  router.get('/api/talktime', (req, res) => {
    res.json({ rows: talkTimeRows(String(req.query.range || 'all')) });
  });

  // --- Daily log: one row per UTC day, from every counter the store keeps ------
  // Newer counters (calls, games, signed-in users) didn't exist on the oldest
  // days; those cells fall back to the closest older counter and are listed in
  // `est` so the dashboard can mark them as estimates.
  function dailyRows() {
    const days = store.data.analytics.days || {};
    // Talk time per day from the per-person records (last 30 days). Each call
    // is recorded once per side, so the sum is halved.
    const talkByDay = {};
    for (const rec of Object.values(store.data.talkTime || {})) {
      for (const [k, d] of Object.entries(rec.days || {})) talkByDay[k] = (talkByDay[k] || 0) + (d.s || 0) / 2;
    }
    // Every day from the first record to today, so a day with no traffic shows
    // as a zero row instead of silently missing from the list.
    const keys = [];
    const first = Object.keys(days).sort()[0];
    for (let t = Date.now(); first && store.dayKey(t) >= first; t -= 86400000) keys.push(store.dayKey(t));
    const rows = [];
    for (const key of keys) {
      const d = days[key] || {};
      const f = d.features || {};
      const est = [];
      const visits = d.visits || 0;
      const uniques = Math.min(d.uniques || 0, visits);
      const life = (d.people && d.people.lifecycle) || {};
      let registered = d.registered;
      if (registered === undefined) {
        registered = (f.login || 0) + (f.google_signin || 0) + (f.signup || 0);
        if (registered) est.push('registered');
      }
      let calls = d.calls ? d.calls.n : undefined;
      if (calls === undefined) {
        calls = (f.conversation_real || 0) + (f.conversation_brief || 0) || (d.matches || 0) + (f.chat_match || 0);
        if (calls) est.push('calls');
      }
      let talkSeconds = d.calls ? d.calls.s : undefined;
      if (talkSeconds === undefined) {
        talkSeconds = Math.round(talkByDay[key] || 0);
        if (talkSeconds) est.push('talk');
      }
      let games = d.games ? d.games.sess : undefined;
      if (games === undefined) {
        games = f.mini_game || 0;
        if (games) est.push('games');
      }
      rows.push({
        day: key,
        visits,
        uniques,
        repeat: visits - uniques,
        registered,
        people: (d.people && d.people.n) || 0,
        newPeople: life.new || 0,
        returningPeople: (life['1-7d'] || 0) + (life['8-30d'] || 0) + (life['30d+'] || 0),
        talkSeconds,
        calls,
        messages: d.messages || 0,
        clicks: Object.values(f).reduce((a, v) => a + (v || 0), 0),
        games,
        voiceNotes: f.chat_voice || 0,
        signups: d.newAccounts || 0,
        peakOnline: d.peakOnline || 0,
        est,
      });
    }
    return rows;
  }

  router.get('/api/daily', (req, res) => {
    res.json({ rows: dailyRows(), today: store.dayKey() });
  });

  // --- Mini games: who played, for how long, and who turned invites down ------
  const GAME_NAMES = { ttt: 'Tic Tac Toe', dab: 'Dots & Boxes' };
  function rangeDays(range) {
    const n = range === 'today' ? 1 : range === '7d' ? 7 : range === '30d' ? 30 : 0;
    if (!n) return null; // all time
    const out = [];
    for (let i = n - 1; i >= 0; i--) out.push(store.dayKey(Date.now() - i * 86400000));
    return out;
  }
  function gameCounters(rec, days) {
    if (!days) return rec.t || {};
    const t = {};
    for (const k of days) {
      const d = rec.days && rec.days[k];
      if (d) for (const f of store.GAME_FIELDS) t[f] = (t[f] || 0) + (d[f] || 0);
    }
    return t;
  }
  function gameRows(range) {
    const days = rangeDays(range);
    const rows = [];
    for (const [clientId, rec] of Object.entries((store.data.games || {}).players || {})) {
      const t = gameCounters(rec, days);
      if (!t.r && !t.sent && !t.recv) continue;
      const key = store.findUsernameByClientId(clientId);
      const acc = key ? (store.data.accountsRegistry[key] || {}) : null;
      const bg = rec.byGame || {};
      const fav = Object.keys(bg).sort((a, b) => (bg[b].r || 0) - (bg[a].r || 0))[0] || '';
      const fin = (t.w || 0) + (t.l || 0) + (t.d || 0);
      rows.push({
        clientId,
        username: rec.username || (acc && acc.username) || clientId,
        account: acc ? (acc.username || key) : null,
        country: rec.country || '',
        seconds: t.s || 0,
        sessions: t.n || 0,
        rounds: t.r || 0,
        wins: t.w || 0,
        losses: t.l || 0,
        draws: t.d || 0,
        winRate: fin ? Math.round((t.w || 0) / fin * 100) : null,
        invitesSent: t.sent || 0,
        sentAccepted: t.sAcc || 0,
        invitesReceived: t.recv || 0,
        accepted: t.acc || 0,
        declined: t.dec || 0,
        ignored: t.ign || 0,
        withdrawn: t.can || 0,
        favorite: fav ? (GAME_NAMES[fav] || fav) : '',
        firstAt: rec.firstAt || 0,
        lastAt: rec.lastAt || 0,
      });
    }
    return rows.sort((a, b) => b.seconds - a.seconds || b.rounds - a.rounds);
  }
  function gamesReport(range) {
    const days = rangeDays(range);
    const allDays = store.data.analytics.days || {};
    const keys = days || Object.keys(allDays).sort();
    const sum = { inv: 0, acc: 0, dec: 0, ign: 0, can: 0, waitMs: 0, sess: 0, rounds: 0, fin: 0, draws: 0, secs: 0 };
    const byGame = {};
    const byMode = {};
    const addSlot = (to, from) => {
      for (const [k, v] of Object.entries(from || {})) {
        const o = to[k] || (to[k] = { inv: 0, acc: 0, sess: 0, rounds: 0, secs: 0 });
        for (const f of Object.keys(o)) o[f] += v[f] || 0;
      }
    };
    for (const k of keys) {
      const g = allDays[k] && allDays[k].games;
      if (!g) continue;
      for (const f of Object.keys(sum)) sum[f] += g[f] || 0;
      addSlot(byGame, g.byGame);
      addSlot(byMode, g.byMode);
    }
    const rows = gameRows(range);
    const players = rows.filter((r) => r.rounds > 0).length;
    const talkers = talkTimeRows(range).length;
    const pct = (a, b) => (b ? Math.round(a / b * 1000) / 10 : 0);
    // Daily trend over the last 30 days, with unique players per day.
    const trendKeys = rangeDays('30d');
    const playersPerDay = {};
    for (const rec of Object.values((store.data.games || {}).players || {})) {
      for (const [k, d] of Object.entries(rec.days || {})) if (d.r) playersPerDay[k] = (playersPerDay[k] || 0) + 1;
    }
    const daily = trendKeys.map((k) => {
      const g = (allDays[k] && allDays[k].games) || {};
      return { day: k, invites: g.inv || 0, accepted: g.acc || 0, declined: g.dec || 0, ignored: g.ign || 0, sessions: g.sess || 0, rounds: g.rounds || 0, seconds: g.secs || 0, players: playersPerDay[k] || 0 };
    });
    const since = days ? Date.parse(days[0] + 'T00:00:00Z') : 0;
    const log = ((store.data.games || {}).log || []).filter((x) => x.ts >= since).slice(0, 100)
      .map((x) => ({ ...x, gameName: GAME_NAMES[x.game] || x.game }));
    const notAccepted = sum.dec + sum.ign;
    return {
      range,
      summary: {
        players,
        talkers,
        playedPct: Math.min(100, pct(players, talkers)),
        sessions: sum.sess,
        rounds: sum.rounds,
        finished: sum.fin,
        draws: sum.draws,
        seconds: sum.secs,
        invites: sum.inv,
        accepted: sum.acc,
        declined: sum.dec,
        ignored: sum.ign,
        cancelled: sum.can,
        notAccepted,
        answered: sum.inv - sum.can,
        acceptRate: pct(sum.acc, sum.inv - sum.can),
        declineRate: pct(notAccepted, sum.inv - sum.can),
        avgAcceptWait: sum.acc ? Math.round(sum.waitMs / sum.acc / 1000) : 0,
        avgSession: sum.sess ? Math.round(sum.secs / sum.sess) : 0,
        avgRound: sum.rounds ? Math.round(sum.secs / sum.rounds) : 0,
        roundsPerSession: sum.sess ? Math.round(sum.rounds / sum.sess * 10) / 10 : 0,
        avgPerPlayer: players ? Math.round(rows.reduce((a, r) => a + r.seconds, 0) / players) : 0,
      },
      byGame: Object.entries(byGame).map(([k, v]) => ({ game: k, name: GAME_NAMES[k] || k, ...v, acceptRate: pct(v.acc, v.inv), avgRound: v.rounds ? Math.round(v.secs / v.rounds) : 0 })),
      byMode: Object.entries(byMode).map(([k, v]) => ({ mode: k, name: k === 'chat' ? 'Text chat' : 'Voice call', ...v, acceptRate: pct(v.acc, v.inv) })),
      daily,
      live: typeof getLiveGames === 'function' ? getLiveGames() : { sessions: [], pendingInvites: 0 },
      log,
      rows,
    };
  }

  /*
   * Traffic: where visitors came from, the page they landed on, and the search
   * terms known for them (server/traffic.js), over UTC days. ?range=today|7d|
   * 30d|90d. Search Console keywords are a separate call (/api/search-console)
   * because they come from Google and take a moment.
   */
  const TRAFFIC_MEDIUMS = ['search', 'ai', 'social', 'referral', 'campaign', 'app', 'direct'];
  // Summing up to 90 days of per-page, per-source and per-term maps is the
  // slow part (about 100ms at 90 days) and only today's day still changes, so
  // each range is kept for 2 minutes. Lists the page draws as "top 20" are cut
  // to 50 here instead of shipping every key.
  const trafficCache = new Map();
  function trafficReport(range) {
    const hit = trafficCache.get(range);
    if (hit && Date.now() - hit.at < 120000) return hit.body;
    const body = trafficReportUncached(range);
    if (trafficCache.size > 8) trafficCache.clear();
    trafficCache.set(range, { at: Date.now(), body });
    return body;
  }
  function trafficReportUncached(range) {
    const days = store.data.analytics.days;
    const n = { today: 1, '7d': 7, '30d': 30, '90d': 90 }[range] || 30;
    const keys = Object.keys(days).sort().slice(-n);
    const sum = (field) => {
      const out = {};
      for (const k of keys) for (const [name, v] of Object.entries(days[k][field] || {})) out[name] = (out[name] || 0) + v;
      return Object.entries(out).sort((a, b) => b[1] - a[1]);
    };
    const tracked = Object.keys(days).sort().find((k) => days[k].sources && Object.keys(days[k].sources).length);
    const mediums = sum('mediums');
    const pagesAll = sum('pages');
    return {
      range: range in { today: 1, '7d': 1, '30d': 1, '90d': 1 } ? range : '30d',
      since: tracked || null,
      arrivals: mediums.reduce((a, [, v]) => a + v, 0),
      pageViews: pagesAll.reduce((a, [, v]) => a + v, 0),
      mediums,
      sources: sum('sources').slice(0, 50),
      landings: sum('landings').slice(0, 50),
      pages: pagesAll.slice(0, 50),
      sourcePages: sum('sourcePages').slice(0, 100),
      searchTerms: sum('searchTerms').slice(0, 200),
      termPages: sum('termPages').slice(0, 200),
      daily: keys.map((k) => {
        const m = days[k].mediums || {};
        const row = { day: k };
        for (const x of TRAFFIC_MEDIUMS) row[x] = m[x] || 0;
        return row;
      }),
    };
  }

  router.get('/api/traffic', (req, res) => {
    res.json(trafficReport(String(req.query.range || '30d')));
  });

  router.get('/api/search-console', async (req, res) => {
    res.json(await searchConsole.report(req.query.days));
  });

  // Health tab: call quality, page speed, Google Analytics and uptime
  // (server/health.js). ?refresh=1 bypasses the caches.
  router.get('/api/health', async (req, res) => {
    res.json(await health.report(store, { refresh: req.query.refresh === '1' }));
  });

  // Intelligence tab (server/insights.js). Built from the hourly/daily
  // analytics and the talk-time records, cached for 10 minutes (an owner
  // opening the tab twice, or two tabs, costs one build). Each section is
  // computed on its own so one failure shows as { error: true } for that
  // card and never takes the others down. The 8-week hourly series is at
  // most ~1,400 small rows.
  const INSIGHTS_TTL = 10 * 60000;
  let insightsCache = null;
  // Hourly counters the store may record under several names; the first that
  // exists is used, a missing one simply skips that check.
  const pick = (h, ...names) => { for (const n of names) if (typeof h[n] === 'number') return h[n]; return undefined; };
  function hourlySeries(days, keys) {
    const rows = [];
    for (const k of keys) {
      const d = days[k];
      if (!d || !d.hours) continue;
      const base = Date.parse(k + 'T00:00:00Z');
      for (const hr of Object.keys(d.hours)) {
        const h = d.hours[hr];
        if (!h) continue;
        rows.push({
          t: base + Number(hr) * 3600000,
          connections: pick(h, 'connections'), newIds: pick(h, 'newIds', 'newClients', 'uniques'),
          searches: pick(h, 'searches', 'search'), matches: pick(h, 'matches'),
          mediaOk: pick(h, 'mediaOk', 'callMediaOk', 'call_media_ok'), mediaFailed: pick(h, 'mediaFailed', 'callMediaFailed', 'call_media_failed'),
          reports: pick(h, 'reports'), quickSkips: pick(h, 'quickSkips', 'quickSkip', 'quick_skip'),
          botMatch: pick(h, 'botMatch', 'bot_match'), botSearch: pick(h, 'botSearch', 'bot_search'),
          botQuarantine: pick(h, 'botQuarantine', 'bot_quarantine'), talkSeconds: pick(h, 'talkSeconds'),
        });
      }
    }
    return rows;
  }
  function buildInsights() {
    const now = Date.now();
    const days = store.data.analytics.days || {};
    const keys = Object.keys(days).sort().slice(-56);
    const talk = store.data.talkTime || {};
    const today = store.dayKey(now);
    const section = (fn) => { try { return fn(); } catch (e) { console.log('[owner] insights section failed:', e.message); return { error: true }; } };
    let hourly = null;
    try { hourly = hourlySeries(days, keys); } catch (e) { console.log('[owner] insights series failed:', e.message); }
    const out = { generatedAt: now };
    out.alerts = hourly ? section(() => insights.anomalies(hourly, now)) : { error: true };
    out.forecast = section(() => {
      const dailyRows = keys.filter((k) => k < today).map((k) => ({
        day: k, dau: days[k].uniques || 0, matches: days[k].matches || 0,
      }));
      return insights.forecast(dailyRows, 7, hourly || []);
    });
    out.retention = section(() => ({ ...insights.retention(talk, now), stickiness: insights.stickiness(talk, now) }));
    out.health = section(() => {
      const week = keys.filter((k) => k < today).slice(-7);
      let ok = 0; let bad = 0; let matches = 0; let reports = 0; let quick = 0; let haveQuick = false;
      for (const k of week) {
        const d = days[k]; const f = d.features || {};
        ok += f.call_media_ok || 0; bad += f.call_media_failed || 0;
        matches += d.matches || 0; reports += d.reports || 0;
        if (typeof f.quick_skip === 'number') { quick += f.quick_skip; haveQuick = true; }
      }
      return insights.health({
        audioSuccess: ok + bad >= 10 ? ok / (ok + bad) : null,
        medianMatchSec: insights.medianCallSeconds(talk, now),
        quickSkipShare: haveQuick && matches >= 20 ? quick / matches : null,
        reportRate: matches >= 20 ? reports / matches : null,
      });
    });
    out.trust = section(() => insights.trustPanel());
    out.model = section(() => insights.modelPanel());
    return out;
  }
  router.get('/api/insights', (req, res) => {
    try {
      if (!insightsCache || Date.now() - insightsCache.at > INSIGHTS_TTL) insightsCache = { at: Date.now(), body: buildInsights() };
      res.json(insightsCache.body);
    } catch (e) {
      res.json({ generatedAt: Date.now(), alerts: { error: true }, forecast: { error: true }, retention: { error: true }, health: { error: true }, trust: null, model: null });
    }
  });

  router.get('/api/games', (req, res) => {
    res.json(gamesReport(String(req.query.range || '7d')));
  });

  // Acquisition experiments (server/experiments.js): each new engine's funnel
  // from landing to real conversation, its verdict (collecting / keep / scale
  // / kill) and the call-game A/B lift; plus the sites that embed the
  // question widget and how many world votes the games have collected.
  router.get('/api/experiments', (req, res) => {
    const days = Math.max(1, Math.min(90, Number(req.query.days) || 28));
    const playData = (store.data && store.data.play) || {};
    const hosts = Object.entries(playData.hosts || {})
      .map(([host, n]) => ({ host, views: Number(n) || 0 }))
      .sort((a, b) => b.views - a.views).slice(0, 50);
    res.json({ ...experiments.report(store, days), embedHosts: hosts, worldVotes: store.playTotalVotes() });
  });

  // New features: how many people use streaks, passport, hearts / who liked
  // you, undo skip and the rest, all-time and last 7 days. Distinct people
  // come from the per-profile records; taps from the daily feature counts.
  router.get('/api/new-features', (req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const st = { people: 0, any: 0, d2: 0, d3: 0, d7: 0, d14: 0, d30: 0, best: 0, alive: 0, today: 0, saved: 0 };
    const pp = { any: 0, c5: 0, c10: 0, c25: 0, stamps: 0, max: 0 };
    const topCountries = {};
    for (const rec of Object.values(store.data.engage || {})) {
      if (!rec || typeof rec !== 'object') continue;
      st.people += 1;
      const s = rec.streak || {};
      const best = Number(s.best) || 0;
      if (best >= 1) st.any += 1;
      if (best >= 2) st.d2 += 1;
      if (best >= 3) st.d3 += 1;
      if (best >= 7) st.d7 += 1;
      if (best >= 14) st.d14 += 1;
      if (best >= 30) st.d30 += 1;
      st.best = Math.max(st.best, best);
      // Day keys are the person's local day, so "today" here is approximate.
      if (s.last === today || s.last === yesterday) st.alive += 1;
      if (s.last === today) st.today += 1;
      if (s.freezeWeek) st.saved += 1;
      const n = Array.isArray(rec.passport) ? rec.passport.length : 0;
      if (n >= 1) pp.any += 1;
      if (n >= 5) pp.c5 += 1;
      if (n >= 10) pp.c10 += 1;
      if (n >= 25) pp.c25 += 1;
      pp.stamps += n;
      pp.max = Math.max(pp.max, n);
      if (n) for (const c of rec.passport) topCountries[c] = (topCountries[c] || 0) + 1;
    }
    const likes = store.data.likes || {};
    const likers = new Set();
    let liked = 0;
    for (const list of Object.values(likes)) {
      if (!Array.isArray(list) || !list.length) continue;
      liked += 1;
      for (const l of list) if (l && l.from) likers.add(l.from);
    }
    const fu = store.data.featureUsers || {};
    const people = (k) => Object.keys(fu[k] || {}).length;
    const days = store.data.analytics.days || {};
    const keys = Object.keys(days).sort();
    const last7 = keys.slice(-7);
    const EVENTS = [
      ['Undo skip', 'undo_skip', people('undo_skip')],
      ['Hearts sent', 'heart_reaction', people('heart_reaction')],
      ['Mutual hearts', 'heart_mutual', people('heart_mutual')],
      ['"Who liked you" locked taps', 'likes_locked_tap', null],
      ['Passport shared', 'passport_share', null],
      ['Edited a DM', 'chat_edit', people('chat_edit')],
      ['Top 3 films set', 'fav_films', null],
      ['Free trial started (retired 30 Oct)', 'trial_started', null],
      ['Invite reward claimed', 'referral_claimed', null],
      ['Premium card shown', 'premium_upsell_view', null],
      ['Premium card tapped', 'premium_upsell_click', null],
      ['Premium "Notify me"', 'premium_notify_click', null],
      ['Chat Support opened', 'support_chat', null],
      ['Chat Support promo tapped', 'support_promo_click', null],
      ["What's new opened", 'whats_new_open', null],
      // Plus upgrade moments: web, then the Android app (server/plus-moments.js).
      ...require('./plus-moments').MOMENTS.flatMap((m) => ['view', 'dismiss', 'tap'].flatMap((a) => [
        [`Plus moment, ${require('./plus-moments').LABELS[m]}: ${a} (web)`, `plus_${m}_${a}`, null],
        [`Plus moment, ${require('./plus-moments').LABELS[m]}: ${a} (app)`, `plus_app_${m}_${a}`, null],
      ])),
    ].map(([label, key, ppl]) => {
      let all = 0, week = 0, first = null;
      const series = [];
      for (const k of keys) {
        const n = (days[k].features || {})[key] || 0;
        if (n && !first) first = k;
        all += n;
        if (last7.includes(k)) week += n;
      }
      for (const k of keys.slice(-14)) series.push([k, (days[k].features || {})[key] || 0]);
      return { label, key, all, week, first, people: ppl, series };
    });
    res.json({
      streak: st,
      passport: { ...pp, top: Object.entries(topCountries).sort((a, b) => b[1] - a[1]).slice(0, 10) },
      likes: { liked, likers: likers.size, heartSenders: people('heart_reaction') },
      events: EVENTS,
      peopleSince: Object.values(fu).reduce((m, map) => {
        for (const t of Object.values(map || {})) if (!m || t < m) m = t;
        return m;
      }, null),
    });
  });

  // Subscriptions, referrals and push reach - all read from existing records,
  // nothing here writes or removes anything.
  // Give someone Plus by hand: email, ID or username, and a number of days.
  router.post('/api/premium/grant', (req, res) => {
    if (typeof grantPlus !== 'function') return res.status(503).json({ error: 'Not available.' });
    const r = grantPlus((req.body || {}).who, (req.body || {}).days);
    if (r.ok) store.audit('premium-grant', reqIp(req), `Gave ${Number((req.body || {}).days) || 0} day(s) of Plus to ${String((req.body || {}).who || '').slice(0, 80)}`);
    res.status(r.status || 200).json(r);
  });

  // --- Plus tab: subscriptions and (estimated) payments -----------------------
  // The summary is one pass over premium records and the capped payment log;
  // the two tables are paged on the server (50 a page) and searched there.
  const who = (clientId) => {
    try {
      const key = store.findUsernameByClientId(clientId);
      const a = key && (store.data.accounts || {})[key];
      const email = a && ((a.google && a.google.email) || a.email);
      return { account: email ? plusStats.mask(email) : (key || ''), search: `${email || ''} ${key || ''} ${clientId}` };
    } catch (_) { return { account: '', search: clientId }; }
  };
  let plusSummaryCache = null;
  router.get('/api/plus', (req, res) => {
    const now = Date.now();
    if (plusSummaryCache && now - plusSummaryCache.at < 60000) return res.json(plusSummaryCache.body);
    let active30 = 0;
    const cutoff = store.dayKey(now - 30 * 86400000);
    for (const id in (store.data.talkTime || {})) {
      const dd = store.data.talkTime[id] && store.data.talkTime[id].days;
      if (!dd) continue;
      for (const k in dd) if (k >= cutoff) { active30++; break; }
    }
    const body = plusStats.summarize({ premium: store.data.premium, log: store.data.paymentLog, now, activeAccounts30: active30 });
    plusSummaryCache = { at: now, body };
    res.json(body);
  });
  router.get('/api/plus/subscribers', (req, res) => {
    const now = Date.now();
    const last = new Map();
    for (const e of (store.data.paymentLog || [])) if (e.kind !== 'cancelled') last.set(e.clientId, e);
    const rows = premiumRows().filter((r) => plusStats.PAID.has(r.source) || r.paying).map((r) => {
      const l = last.get(r.clientId);
      const w = who(r.clientId);
      return { ...r, ...w, plan: (l && l.plan) || (r.source === 'play-pass' ? 'pass' : 'monthly'), country: (l && l.country) || '', amount: l ? l.amount : null, currency: l ? l.currency : '', usd: l ? l.usd : null, now };
    });
    res.json(plusStats.page(rows, req.query, (r) => r.search + ' ' + r.plan + ' ' + r.source + ' ' + r.country + ' ' + r.status));
  });
  router.get('/api/plus/payments', (req, res) => {
    const log = store.data.paymentLog || [];
    const rows = [];
    for (let i = log.length - 1; i >= 0; i--) { // newest first, no copy of the whole log
      const e = log[i]; const w = who(e.clientId);
      rows.push({ ...e, account: w.account, search: w.search });
    }
    res.json(plusStats.page(rows, req.query, (r) => r.search + ' ' + r.plan + ' ' + r.source + ' ' + r.country + ' ' + r.kind));
  });

  router.get('/api/premium', (req, res) => {
    const rows = premiumRows();
    const now = Date.now();
    const active = rows.filter((r) => r.status === 'active');
    const bySource = {};
    for (const r of active) bySource[r.source] = (bySource[r.source] || 0) + 1;
    const owners = Object.entries(store.data.referrals.owners || {}).map(([clientId, o]) => ({
      clientId, code: o.code, joined: o.joined || 0, verified: o.verified || 0,
      rewardedHours: o.rewardedHours || 0, createdAt: o.createdAt || null,
    }));
    const claims = Object.values(store.data.referrals.claims || {});
    const days = store.data.analytics.days;
    const dayKeys = Object.keys(days).sort().slice(-30);
    res.json({
      rows: rows.slice(0, 500),
      totals: {
        all: rows.length,
        active: active.length,
        permanent: active.filter((r) => r.permanent).length,
        paying: active.filter((r) => r.paying).length,
        expired: rows.filter((r) => r.status === 'expired').length,
        revoked: rows.filter((r) => r.status === 'revoked').length,
        expiringIn7Days: active.filter((r) => r.expiresAt && r.expiresAt - now < 7 * 86400000).length,
      },
      bySource: Object.entries(bySource).sort((a, b) => b[1] - a[1]),
      activations: dayKeys.map((k) => ({
        day: k,
        activated: (days[k].features || {}).premium_activated || 0,
        cancelled: (days[k].features || {}).premium_cancelled || 0,
      })),
      referrals: {
        codes: Object.keys(store.data.referrals.codes || {}).length,
        joined: owners.reduce((a, o) => a + o.joined, 0),
        verified: owners.reduce((a, o) => a + o.verified, 0),
        rewardedHours: owners.reduce((a, o) => a + o.rewardedHours, 0),
        // Made an account through a link but not yet counted.
        pendingClaims: claims.filter((c) => c.signedUpAt && !c.verifiedAt && !c.rejected).length,
        rejected: claims.filter((c) => c.rejected).length,
        top: owners.filter((o) => o.joined).sort((a, b) => b.verified - a.verified || b.joined - a.joined).slice(0, 15),
      },
      accounts: Object.keys(store.data.accountsRegistry).length,
      push: {
        subscribers: store.pushSubscriberCount(),
        endpoints: Object.values(store.data.push || {}).reduce((a, l) => a + (l ? l.length : 0), 0),
      },
    });
  });

  // One box that looks everywhere: accounts, live users, bans, reports,
  // feedback and chat messages. Purely a read.
  router.get('/api/search', (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    if (q.length < 2) return res.json({ q, groups: [] });
    const hit = (...vals) => vals.some((v) => String(v || '').toLowerCase().includes(q));
    const groups = [];
    const push = (kind, label, items) => { if (items.length) groups.push({ kind, label, items }); };

    const credOf = (key) => (store.data.accounts || {})[key] || {};
    push('accounts', 'Accounts', Object.entries(store.data.accountsRegistry)
      .filter(([key, a]) => hit(key, a.username, a.nickname, a.country, a.city, a.ip, a.email, a.fullName,
        credOf(key).handle, credOf(key).friendId, credOf(key).email, credOf(key).clientId))
      .slice(0, 12)
      .map(([key, a]) => ({
        title: a.username || key,
        sub: [credOf(key).handle, a.fullName || a.nickname, a.email, a.country, a.method === 'google' ? 'Google' : 'Password'].filter(Boolean).join(' · '),
        ts: a.createdAt || null,
      })));

    const runtime = getRuntime();
    push('live', 'Online now', runtime.users
      .filter((u) => hit(u.username, u.account, u.clientId, u.country, u.city, u.ip))
      .slice(0, 12)
      .map((u) => ({
        title: u.username,
        sub: [u.country, u.inCall ? 'in call' : u.waiting ? 'waiting' : 'idle'].filter(Boolean).join(' · '),
        ts: null,
      })));

    push('bans', 'Bans', store.data.bans
      .filter((b) => hit(b.username, b.clientId, b.ip, b.reason, b.country))
      .slice(0, 12)
      .map((b) => ({
        title: b.username || b.clientId || b.ip,
        sub: `${b.reason || 'no reason'} · ${b.liftedAt ? 'lifted' : b.expiresAt > Date.now() ? 'active' : 'expired'}`,
        ts: b.createdAt || null,
      })));

    push('reports', 'Reports', store.data.reports
      .filter((r) => hit(r.reported && r.reported.username, r.reporter && r.reporter.username, r.reason, r.detail))
      .slice(0, 12)
      .map((r) => ({
        title: (r.reported && r.reported.username) || 'unknown',
        sub: `${r.reason || ''}${r.handled ? ' · handled' : ' · NEW'}`,
        ts: r.ts || null,
      })));

    push('feedback', 'Feedback', store.data.feedback
      .filter((f) => hit(f.username, f.text, f.country))
      .slice(0, 8)
      .map((f) => ({ title: f.username || 'anonymous', sub: String(f.text || '').slice(0, 90), ts: f.ts || null })));

    push('chats', 'Chat messages', store.data.transcripts
      .filter((m) => hit(m.from, m.to, m.text, m.fromClientId))
      .slice(0, 12)
      .map((m) => ({ title: `${m.from} → ${m.to}`, sub: String(m.text || '').slice(0, 90), ts: m.ts || null })));

    res.json({ q, groups });
  });

  // CSV downloads. Every one is a projection of records that stay exactly where
  // they are - exporting never mutates or clears anything.
  function buildCsv(kind, req) {
    let csv = null;
    if (kind === 'overview') {
      // Everything the Overview tab shows, flattened to metric/key/value.
      const days = store.data.analytics.days;
      const keys = Object.keys(days).sort().slice(-30);
      const agg = (field) => aggregateDays(days, keys, field);
      const rows = [];
      for (const [k, v] of Object.entries(store.data.analytics.totals || {})) rows.push(['total_all_time', k, v]);
      rows.push(['count', 'accounts', Object.keys(store.data.accountsRegistry).length]);
      rows.push(['count', 'premium_active', premiumRows().filter((r) => r.status === 'active').length]);
      rows.push(['count', 'active_bans', store.activeBans().length]);
      rows.push(['count', 'reports', store.data.reports.length]);
      rows.push(['count', 'unhandled_reports', store.data.reports.filter((r) => !r.handled).length]);
      rows.push(['count', 'feedback', store.data.feedback.length]);
      rows.push(['count', 'errors', store.data.errors.length]);
      for (const [k, v] of Object.entries(agg('countries')).sort((a, b) => b[1] - a[1])) rows.push(['country_visits_30d', k, v]);
      for (const [k, v] of Object.entries(agg('cities')).sort((a, b) => b[1] - a[1])) rows.push(['city_visits_30d', k, v]);
      for (const [k, v] of rankFeatures(agg('features'))) rows.push(['feature_use_30d', k, v]);
      for (const [k, v] of Object.entries(agg('sections')).sort((a, b) => b[1] - a[1])) rows.push(['site_section_views_30d', k, v]);
      for (const [k, v] of Object.entries(agg('crawlers')).sort((a, b) => b[1] - a[1])) rows.push(['crawler_hits_30d', k, v]);
      for (const [k, v] of Object.entries(store.data.analytics.topics || {}).sort((a, b) => b[1] - a[1])) rows.push(['chat_topic', k, v]);
      csv = toCsv(['metric', 'key', 'value'], rows);
    } else if (kind === 'traffic-daily') {
      const t = trafficReport(String(req.query.range || '90d'));
      csv = toCsv(['day_utc', ...TRAFFIC_MEDIUMS], t.daily.map((d) => [d.day, ...TRAFFIC_MEDIUMS.map((m) => d[m])]));
    } else if (kind === 'accounts') {
      csv = toCsv(['username', 'nickname', 'method', 'email', 'email_verified', 'google_id', 'full_name',
        'given_name', 'family_name', 'avatar_url', 'google_locale', 'workspace_domain', 'google_linked',
        'country', 'city', 'ip', 'created', 'last_seen'],
        Object.entries(store.data.accountsRegistry)
          .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0))
          .map(([key, a]) => {
            const cred = (store.data.accounts || {})[key] || {};
            const g = cred.google || {};
            return [a.username || key, a.nickname || '', a.method || '',
              g.email || cred.email || a.email || '', g.email ? (g.emailVerified ? 'yes' : 'no') : '',
              g.sub || '', g.name || '', g.givenName || '', g.familyName || '', g.picture || '',
              g.locale || '', g.hostedDomain || '', isoOr(g.linkedAt),
              a.country || '', a.city || '', a.ip || '', isoOr(a.createdAt), isoOr(a.lastSeen)];
          }));
    } else if (kind === 'traffic') {
      const t = trafficReport(String(req.query.range || '30d'));
      const rows = [];
      for (const [k, v] of t.sources) rows.push(['source', k, v]);
      for (const [k, v] of t.landings) rows.push(['landing_page', k, v]);
      for (const [k, v] of t.sourcePages) rows.push(['source_to_page', k, v]);
      for (const [k, v] of t.searchTerms) rows.push(['search_term', k, v]);
      for (const [k, v] of t.pages) rows.push(['page_views', k, v]);
      csv = toCsv(['kind', 'name', 'count'], rows);
    } else if (kind === 'daily') {
      const report = activityReport(req);
      csv = toCsv(['day', 'unique_visitors', 'visits', 'crawler_hits', 'connections', 'matches', 'messages', 'peak_online', 'new_accounts', 'reports', 'errors'],
        report.daily.map((d) => [d.day, d.uniques, d.visits, d.bots, d.connections, d.matches, d.messages, d.peakOnline, d.newAccounts, d.reports, d.errors]));
    } else if (kind === 'countries') {
      const days = store.data.analytics.days;
      const keys = Object.keys(days).sort().slice(-30);
      const agg = {};
      for (const k of keys) for (const [c, n] of Object.entries(days[k].countries || {})) agg[c] = (agg[c] || 0) + n;
      const accByCountry = {};
      for (const a of Object.values(store.data.accountsRegistry)) {
        const c = (a.country || '').trim() || 'Unknown';
        accByCountry[c] = (accByCountry[c] || 0) + 1;
      }
      const names = Array.from(new Set([...Object.keys(agg), ...Object.keys(accByCountry)]));
      csv = toCsv(['country', 'visits_30d', 'accounts'],
        names.sort((a, b) => (agg[b] || 0) - (agg[a] || 0)).map((c) => [c, agg[c] || 0, accByCountry[c] || 0]));
    } else if (kind === 'audience') {
      const r = audienceReport(req);
      const rows = [];
      for (const g of r.people.gender) rows.push(['gender', g.key, g.n, g.pct]);
      for (const a of r.people.age) rows.push(['age_group', a.key, a.n, a.pct]);
      for (const x of r.people.cross) r.people.ageKeys.forEach((a, i) => rows.push(['gender_x_age', x.gender + ' ' + a, x.cells[i], '']));
      for (const l of r.people.lifecycle) rows.push(['new_vs_returning', l.key, l.n, l.pct]);
      for (const [k, n] of r.people.device) rows.push(['device', k, n, '']);
      for (const [k, n] of r.people.os) rows.push(['os', k, n, '']);
      for (const [k, n] of r.people.browser) rows.push(['browser', k, n, '']);
      for (const [k, n] of r.people.lang) rows.push(['language', k, n, '']);
      for (const b of r.experience.length) rows.push(['call_length', b.key, b.n, b.pct]);
      for (const b of r.experience.wait) rows.push(['wait_time', b.key, b.n, b.pct]);
      for (const b of r.experience.pairs) rows.push(['pairing', b.key, b.n, b.pct]);
      for (const s of r.experience.byGender) rows.push(['avg_call_seconds_by_gender', s.key, s.avgSeconds, s.satisfaction == null ? '' : s.satisfaction]);
      for (const s of r.experience.byAge) rows.push(['avg_call_seconds_by_age', s.key, s.avgSeconds, s.satisfaction == null ? '' : s.satisfaction]);
      rows.push(['ratings', 'thumbs_up', r.experience.up, r.experience.satisfaction == null ? '' : r.experience.satisfaction]);
      rows.push(['ratings', 'thumbs_down', r.experience.down, '']);
      csv = toCsv(['metric', 'key', 'value', 'percent'], rows);
    } else if (kind === 'bans') {
      csv = toCsv(['username', 'client_id', 'ip', 'country', 'city', 'reason', 'created', 'expires', 'lifted'],
        store.data.bans.map((b) => [b.username || '', b.clientId || '', b.ip || '', b.country || '', b.city || '', b.reason || '', isoOr(b.createdAt), isoOr(b.expiresAt), isoOr(b.liftedAt)]));
    } else if (kind === 'reports') {
      csv = toCsv(['when', 'reported', 'reported_country', 'reason', 'detail', 'reporter', 'handled'],
        store.data.reports.map((r) => [isoOr(r.ts), (r.reported || {}).username || '', (r.reported || {}).country || '', r.reason || '', r.detail || '', (r.reporter || {}).username || '', r.handled ? 'yes' : 'no']));
    } else if (kind === 'feedback') {
      csv = toCsv(['when', 'username', 'country', 'text'],
        store.data.feedback.map((f) => [isoOr(f.ts), f.username || '', f.country || '', f.text || '']));
    } else if (kind === 'talktime') {
      csv = toCsv(['username', 'account', 'client_id', 'country', 'talk_seconds', 'active_seconds', 'conversations', 'avg_seconds', 'longest_seconds', 'last_talked'],
        talkTimeRows(String(req.query.range || 'all')).map((r) => [r.username, r.account || '', r.clientId, r.country, r.seconds, r.active, r.calls, r.avg, r.longest, isoOr(r.lastAt)]));
    } else if (kind === 'daily-log') {
      csv = toCsv(['day_utc', 'visits', 'unique_visitors', 'repeat_visits', 'registered_users', 'app_people', 'new_people', 'returning_people', 'talk_seconds', 'calls', 'messages', 'clicks', 'games', 'voice_notes', 'signups', 'peak_online', 'estimated'],
        dailyRows().map((r) => [r.day, r.visits, r.uniques, r.repeat, r.registered, r.people, r.newPeople, r.returningPeople, r.talkSeconds, r.calls, r.messages, r.clicks, r.games, r.voiceNotes, r.signups, r.peakOnline, r.est.join(' ')]));
    } else if (kind === 'games') {
      csv = toCsv(['username', 'account', 'client_id', 'country', 'play_seconds', 'sessions', 'rounds', 'wins', 'losses', 'draws', 'win_rate', 'invites_sent', 'sent_accepted', 'invites_received', 'accepted', 'declined', 'ignored', 'withdrawn', 'favorite_game', 'last_played'],
        gameRows(String(req.query.range || 'all')).map((r) => [r.username, r.account || '', r.clientId, r.country, r.seconds, r.sessions, r.rounds, r.wins, r.losses, r.draws, r.winRate === null ? '' : r.winRate, r.invitesSent, r.sentAccepted, r.invitesReceived, r.accepted, r.declined, r.ignored, r.withdrawn, r.favorite, isoOr(r.lastAt)]));
    } else if (kind === 'contacts') {
      const rows = [];
      for (const r of dataRows()) {
        for (const c of r.contacts) rows.push([r.username, r.account || '', r.clientId || '', r.email, r.country, c.type, c.value, c.source, c.count, isoOr(c.firstAt), isoOr(c.lastAt)]);
      }
      csv = toCsv(['username', 'account', 'client_id', 'account_email', 'country', 'type', 'value', 'source', 'times_shared', 'first_shared', 'last_shared'], rows);
    } else if (kind === 'user-data') {
      csv = toCsv(['username', 'account', 'client_id', 'name', 'method', 'email', 'email_verified', 'country', 'city', 'ip', 'created', 'last_seen', 'contact_consent', 'consent_since', 'emails_shared', 'phones_shared', 'socials_shared'],
        dataRows().map((r) => {
          const of = (pred) => r.contacts.filter(pred).map((c) => (c.type === 'email' || c.type === 'phone' ? c.value : `${c.type}:${c.value}`)).join(' ');
          return [r.username, r.account || '', r.clientId || '', r.name, r.method, r.email, r.email ? (r.emailVerified ? 'yes' : 'no') : '',
            r.country, r.city, r.ip, isoOr(r.createdAt), isoOr(r.lastSeen), r.consent && r.consent.on ? 'yes' : 'no', isoOr(r.consent && r.consent.at),
            of((c) => c.type === 'email'), of((c) => c.type === 'phone'), of((c) => c.type !== 'email' && c.type !== 'phone')];
        }));
    } else if (kind === 'premium') {
      csv = toCsv(['client_id', 'status', 'source', 'paying', 'permanent', 'activated', 'expires', 'revoked', 'last_event'],
        premiumRows().map((r) => [r.clientId, r.status, r.source, r.paying ? 'yes' : 'no', r.permanent ? 'yes' : 'no', isoOr(r.activatedAt), isoOr(r.expiresAt), isoOr(r.revokedAt), r.lastEvent]));
    } else if (kind === 'subscribers') {
      // Confirmed double opt-in sign-ups only: the list that is safe to mail.
      csv = toCsv(['email', 'country', 'source', 'signed_up', 'confirmed'],
        Object.values(store.data.subscribers || {}).filter((s) => s.status === 'confirmed')
          .sort((a, b) => (b.confirmedAt || 0) - (a.confirmedAt || 0))
          .map((s) => [s.email, s.country || '', s.source || '', isoOr(s.createdAt), isoOr(s.confirmedAt)]));
    }
    return csv;
  }

  // Every dataset in one ZIP of clean CSVs, at the widest range each report
  // supports, plus a README describing each file.
  const BUNDLE = [
    ['01-daily-log', 'daily-log', {}, 'One row per UTC day, full history: visits, uniques, people, calls, talk time, messages, games, signups, peak online. "estimated" lists cells derived from older counters.'],
    ['02-daily-activity', 'daily', {}, 'Last 30 days cut on the dashboard timezone: visitors, crawler hits, connections, matches, messages, reports, errors.'],
    ['03-overview', 'overview', {}, 'All-time totals, current counts, and last-30-day breakdowns (countries, cities, features, site sections, crawlers, chat topics).'],
    ['04-traffic-sources', 'traffic', { range: '90d' }, 'Last 90 days: sources, landing pages, source->page, search terms, page views.'],
    ['05-traffic-daily', 'traffic-daily', { range: '90d' }, 'Last 90 days: arrivals per day by medium (search, ai, social, referral, campaign, app, direct).'],
    ['06-countries', 'countries', {}, 'Visits per country (last 30 days) and registered accounts per country.'],
    ['07-audience', 'audience', { range: '30' }, 'Last 30 days: gender, age, device, OS, browser, language, new vs returning, call length, wait time, ratings.'],
    ['08-talk-time', 'talktime', { range: 'all' }, 'Per person, all time: talk seconds, conversations, average and longest call.'],
    ['09-games', 'games', { range: 'all' }, 'Per player, all time: play time, sessions, rounds, results, invites.'],
    ['10-accounts', 'accounts', {}, 'Registered accounts with sign-in method, location and timestamps. Contains personal data.'],
    ['11-subscriptions', 'premium', {}, 'Plus subscriptions: status, source, activation and expiry.'],
    ['12-reports', 'reports', {}, 'User reports with reason and handled state.'],
    ['13-bans', 'bans', {}, 'Bans with reason, expiry and lift time.'],
    ['14-feedback', 'feedback', {}, 'User feedback messages.'],
    ['15-user-data', 'user-data', {}, 'One row per person: account email, Google profile, location, contact-capture consent and the contact details they shared. Contains personal data.'],
    ['16-shared-contacts', 'contacts', {}, 'One row per contact detail (email, phone, social handle) shared in chat by people who opted in. Contains personal data.'],
    ['17-email-subscribers', 'subscribers', {}, 'Confirmed (double opt-in) "Get email updates" sign-ups from the site footer: the list that is safe to email. Contains personal data.'],
  ];

  router.get('/api/export/all.zip', (req, res) => {
    const stamp = new Date().toISOString();
    const files = [];
    const readme = [`TalkLive dashboard export`, `Generated: ${stamp}`, `Timezone for "daily-activity": ${reportTimezone(req)}`,
      `All timestamps are ISO 8601 UTC. CSVs are UTF-8 with BOM, comma-separated, one header row.`, ``, `Files:`];
    for (const [name, kind, query, about] of BUNDLE) {
      const csv = buildCsv(kind, { query: { ...req.query, ...query } });
      if (csv === null) continue;
      files.push({ name: `${name}.csv`, data: Buffer.from('﻿' + csv, 'utf8') });
      readme.push(`  ${name}.csv - ${about}`);
    }
    files.unshift({ name: 'README.txt', data: Buffer.from(readme.join('\r\n') + '\r\n', 'utf8') });
    store.audit('export', reqIp(req), 'Exported all dashboard data (zip)');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="talklive-data-${stamp.slice(0, 10)}.zip"`);
    res.send(zipFiles(files));
  });

  router.get('/api/export/:kind', (req, res) => {
    const kind = String(req.params.kind).replace(/\.csv$/i, '');
    const csv = buildCsv(kind, req);
    if (csv === null) return res.status(404).json({ error: 'Unknown export.' });
    store.audit('export', reqIp(req), `Exported ${kind}.csv`);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="talklive-${kind}-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send('\ufeff' + csv);
  });

  router.get('/api/audit', (req, res) => {
    res.json({ audit: store.data.auditLog.slice(0, 300) });
  });

  // --- AI agent ---------------------------------------------------------------
  // The agent's tools are this router's own endpoints, run in-process with the
  // asking owner's cookie - so they pass the same session check, validation and
  // audit logging as a click in the dashboard. Reads go anywhere but the
  // streams and exports; writes only to the moderation endpoints below, and
  // only after the owner approves each one in the chat (see ai-agent.js).
  // The Data tab is personal contact data; it stays out of the AI agent.
  const AI_READ_BLOCK = /^(ai\/|live\/stream|export\/|data(\/|$))/;
  const AI_WRITE_ALLOW = /^(reports\/[^/]+\/handled|reports\/user\/[^/]+\/handled|ban|unban|warn|warnings\/[^/]+\/withdraw|errors\/dismiss|maintenance)$/;
  function callApi(method, pathQuery, body, req) {
    return new Promise((resolve) => {
      const u = new URL('/api/' + pathQuery, 'http://local');
      const sub = u.pathname.slice(5);
      const allowed = method === 'GET' ? !AI_READ_BLOCK.test(sub) : AI_WRITE_ALLOW.test(sub);
      if (!allowed) return resolve({ status: 403, body: { error: 'Not available to the agent.' } });
      const fake = {
        method,
        url: u.pathname + u.search,
        headers: {
          cookie: req.headers.cookie || '',
          'fly-client-ip': req.headers['fly-client-ip'] || '',
          'x-forwarded-for': req.headers['x-forwarded-for'] || '',
        },
        query: Object.fromEntries(u.searchParams),
        // Pre-parsed, so express.json() leaves it alone.
        body: body || {},
        _body: true,
        socket: req.socket,
        connection: req.socket,
        on() {},
      };
      let status = 200;
      let done = false;
      const finish = (b) => { if (!done) { done = true; resolve({ status, body: b }); } };
      const res = {
        headersSent: false,
        setHeader() {}, getHeader() {}, removeHeader() {},
        status(c) { status = c; return res; },
        json: finish,
        send: (b) => finish(typeof b === 'string' ? { text: b } : b),
        end: () => finish(null),
        write() { return true; },
        sendFile: () => finish(null),
      };
      router.handle(fake, res, (err) => { status = err ? 500 : 404; finish({ error: err ? err.message : 'Not found' }); });
    });
  }
  const agent = createAgent({
    callApi,
    ownerTimezone: (tz) => reportTimezone({ query: { tz } }),
    audit: (req, detail) => store.audit('ai_action', reqIp(req), detail),
  });
  router.get('/api/ai/status', (req, res) => res.json(agent.status()));
  router.post('/api/ai/chat', (req, res) => { agent.chat(req, res); });
  router.post('/api/ai/reset', (req, res) => { agent.reset((req.body || {}).conversationId); res.json({ ok: true }); });

  router.post('/api/maintenance', (req, res) => {
    const { on, message } = req.body || {};
    store.data.settings.maintenance.on = !!on;
    if (typeof message === 'string' && message.trim()) {
      store.data.settings.maintenance.message = message.trim().slice(0, 300);
    }
    store.audit('maintenance', reqIp(req), on ? 'Maintenance mode ON' : 'Maintenance mode OFF');
    store.persistDurable();
    if (on) io.emit('maintenance', { message: store.data.settings.maintenance.message });
    res.json({ ok: true, maintenance: store.data.settings.maintenance });
  });

  // Site modes: any subset of { announce: { on, text }, signupsPaused,
  // membersOnly, voicePaused }. Pushed to every open page at once.
  const MODE_LABEL = { signupsPaused: 'Pause sign-ups', membersOnly: 'Members-only matching', voicePaused: 'Voice calls paused' };
  router.post('/api/modes', (req, res) => {
    const body = req.body || {};
    const cur = store.data.settings.modes = store.siteModes();
    for (const k of Object.keys(MODE_LABEL)) {
      if (typeof body[k] === 'boolean' && body[k] !== !!cur[k]) {
        cur[k] = body[k];
        store.audit('site_mode', reqIp(req), `${MODE_LABEL[k]} ${body[k] ? 'ON' : 'OFF'}`);
      }
    }
    if (body.announce && typeof body.announce === 'object') {
      const prev = cur.announce || { on: false, text: '', since: 0 };
      const text = typeof body.announce.text === 'string' ? body.announce.text.trim().slice(0, 280) : prev.text;
      const on = !!body.announce.on && !!text;
      // A new `since` re-shows the strip to people who closed the last one.
      const since = on && (!prev.on || text !== prev.text) ? Date.now() : prev.since || 0;
      cur.announce = { on, text, since };
      if (on !== !!prev.on || text !== prev.text) {
        store.audit('site_mode', reqIp(req), on ? `Announcement ON: "${text}"` : 'Announcement OFF');
      }
    }
    store.persistDurable();
    io.emit('siteModes', store.publicModes());
    res.json({ ok: true, modes: cur });
  });

  // A change that did not come through the dashboard (a ban appeal) must show up at once.
  const clearCache = () => { reportCache.clear(); voiceCache = null; };
  return { router, sendAlertEmail, clearCache };
}

// `generateConclusion` is exported for scripts/test-analytics-visits.js: the
// summary it writes is the one place the dashboard states a trend in words, so
// it is worth being able to assert on those words directly rather than only
// through an authenticated HTTP round trip.
module.exports = { createAdmin, sendAlertEmail, generateConclusion, applyOwnerReset };
