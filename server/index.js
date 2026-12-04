const path = require('path');
const fs = require('fs');
const net = require('net');
const crypto = require('crypto');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
// Country only: geoip-lite's city database cost 143MB of memory on its own;
// this one costs about 20MB. Cities are no longer recorded.
const geoip = require('geoip-country');
const { OAuth2Client } = require('google-auth-library');
const { generateUsername } = require('./usernames');
// Shared with the browser: public/countries.js exports for Node and defines a
// global when loaded as a plain <script>, so there is one country list, not two.
const { COUNTRIES } = require('../public/countries.js');
// Same deal for what a display name may contain.
const Nick = require('../public/nickname-rules.js');
const { stripSocialLinks } = require('../public/social-links.js');
// English fallbacks; the pages show their own translation of `errorKey`.
const NICK_ERRORS = {
  nickEmpty: 'Display name cannot be empty.',
  nickBadChars: 'Use letters, numbers, spaces and . _ - \' only. No emoji or symbols.',
  nickEdges: 'Start and end your display name with a letter or number.',
  nickSeparators: 'Only one space or symbol in a row.',
  nickRepeat: 'Too many of the same character in a row.',
  nickTooShort: `Display name needs at least ${Nick.MIN_LEN} letters or numbers.`,
  nickTooLong: `Display name can be at most ${Nick.MAX_LEN} characters.`,
  nickNotAllowed: 'That name is not allowed. Please pick a friendly one.',
};
const store = require('./store');
const reputation = require('./reputation');
const voiceCheck = require('./voice-check');
const matchModel = require('./match-model');
const matchQueue = require('./match-queue');
const { TrackedMap } = require('./doc-json');
const modTags = require('./moderation-tags');
const { createAutomod } = require('./automod');
const { createTalkGuard } = require('./talkguard');
const { createPatterns } = require('./patterns');
const { createChatGuard } = require('./chat-guard');
const textNorm = require('./text-normalize');
const compress = require('./compress');
const pricing = require('./pricing');
const playBilling = require('./play-billing');
const play = playBilling.createPlayBilling();
const push = require('./push');
// Kinds of push a person turned off in the app are skipped.
push.setFilter((clientId, category) => store.getNotifPrefs(clientId)[category] !== false);
// Old guest talk-time records go once a day (and shortly after start).
setTimeout(() => { try { store.compactStore(); } catch (_) { /* store not loaded yet */ } }, 5 * 60 * 1000).unref();
setInterval(() => { try { store.compactStore(); store.pruneVoice(voiceCheck.empty); } catch (_) { /* ignore */ } }, 24 * 60 * 60 * 1000).unref();
const flags = require('./flags');
const { minifiedScripts } = require('./minified');
const ageAssurance = require('./age-assurance');
const ageCase = require('./age-case');
ageAssurance.setCaseLookup((clientId) => ageCase.isRestricted(store.ageCaseGet(clientId)));
const mail = require('./mailer');
const { renderEmail } = require('./email-layout');
const { botLabel, isPrefetch, isBotUserAgent } = require('./bots');
// Conversation games (/play), the questions API, the embeddable widget and the
// in-call question card; and the acquisition experiment registry they report to.
const games = require('./play');
const experiments = require('./experiments');
const Engage = require('./engage');
const { createAdmin, applyOwnerReset } = require('./admin');
const { createSupport } = require('./support');
const { createPosts, isVerifiedAccount, mediaHandler } = require('./posts');
const { createStories } = require('./stories');
const { createProgress, SPECIAL_FACES } = require('./progress');
const Badges = require('./badges');
const { createGameTracker } = require('./game-tracker');
const { isValidTimezone } = require('./analytics');
const audience = require('./audience');
const { extractContacts } = require('./contact-capture');
const { clientIpFrom, ipBucket } = require('./client-ip');

const app = express();
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
// Client IDs are browser-visible, so they are not an identity proof.  Bind
// them to an HMAC token issued by the server; without this an attacker can
// copy a peer's clientId and hijack social routing/premium state.
// Set from the durable store at boot (see store.ready below) unless the
// environment pins one. It must not change between restarts: the token is an
// HMAC of the clientId, so a fresh secret invalidates every browser's token at
// once, and a browser whose token is refused rotates to a brand-new clientId -
// losing its friends, friend chats and premium in the process. That is why a
// per-process random key made friends "disappear" and show as permanently
// offline after every deploy.
let IDENTITY_SECRET = process.env.IDENTITY_SECRET || crypto.randomBytes(32).toString('hex');
const identityTokens = new Map(); // clientId -> signed token for this process
const identityTokenSeen = new Map(); // clientId -> last registration, for the sweeper below
// Version 0 is the original HMAC of the clientId, so every token issued
// before versions existed stays valid. A password change/reset bumps the
// version of the account's identity, which revokes every older token for it.
function signIdentity(clientId) {
  const epoch = store.identityEpoch(clientId);
  return crypto.createHmac('sha256', IDENTITY_SECRET).update(epoch ? `${clientId}:${epoch}` : clientId).digest('hex');
}
// Revoke the account's identity tokens and hand this socket the new one.
function rotateAccountIdentity(usernameLower, socket) {
  const clientId = store.getAccountClientId(usernameLower);
  if (!clientId) return;
  store.bumpIdentityEpoch(clientId);
  const token = signIdentity(clientId);
  identityTokens.set(clientId, token);
  const p = profiles.get(socket.id);
  if (p && p.clientId === clientId) socket.emit('identity-token', { clientId, token });
}
function validIdentityToken(clientId, token) {
  return typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)
    && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(signIdentity(clientId)));
}
const server = http.createServer(app);
// Socket.IO configured to prefer a real WebSocket and allow polling only as a
// bootstrap/fallback. The "breaks past ~6-7 concurrent clients" symptom comes
// from connections being stuck on HTTP long-polling: long-polling holds HTTP
// requests open, and proxies/browsers cap concurrent HTTP/1.1 connections per
// host, so the Nth late joiner can never complete its handshake (its socket
// never connects, so it never receives online-count and tap-to-talk is dead).
// WebSockets are not subject to that per-host HTTP connection pool, so allowing
// (and quickly upgrading to) WebSocket removes the ceiling entirely - no
// hardcoded limit was involved. pingTimeout is generous for flaky mobile links.
const io = new Server(server, {
  transports: ['websocket', 'polling'],
  allowUpgrades: true,
  pingInterval: 25000,
  pingTimeout: 60000,
  maxHttpBufferSize: 1e6,
  perMessageDeflate: false,
});

// Node's default is unlimited, but make it explicit so no environment default
// silently caps concurrent sockets.
server.maxConnections = Infinity;

// Behind Fly's edge proxy, so trust X-Forwarded-* to detect the real
// protocol and host for canonical redirects below.
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Security headers on every response. The CSP allowlists exactly the external
// origins the app legitimately uses (Google Sign-In, flag images) and blocks
// everything else, so an injected <script src> or exfil
// request to an attacker's host is refused by the browser. frame-ancestors and
// X-Frame-Options stop the site being embedded for clickjacking; nosniff stops
// MIME-confusion attacks. 'unsafe-inline' is required by the existing inline
// scripts/handlers and styles. 'unsafe-eval' is kept for third-party runtimes
// (Google sign-in, analytics) and is limited to this host-restricted list.
// The CSP remains defense-in-depth on top of the output-escaping fixes rather
// than the sole XSS barrier.
const CSP = [
  "default-src 'self'",
  // Google sign-in, analytics and Google Ads conversion measurement origins
  // are allowlisted explicitly. Script execution on the page is restricted to
  // the named script-src hosts.
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://accounts.google.com https://challenges.cloudflare.com"
    + ' https://www.googletagmanager.com'
    + ' https://*.gstatic.com'
    + ' https://www.google.com'
    // Google Ads conversion measurement (the AW- config in the gtag snippet).
    + ' https://www.googleadservices.com https://*.doubleclick.net'
    // Google AdSense (the adsbygoogle script on the public pages) and the
    // scripts it loads for ad rendering and measurement.
    + ' https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.adtrafficquality.google https://fundingchoicesmessages.google.com',
  // Google Identity Services injects its own stylesheet from accounts.google.com
  // to render the Sign-In button; without it listed the browser blocks the
  // sheet and the button renders unstyled.
  "style-src 'self' 'unsafe-inline' https://accounts.google.com",
  "img-src 'self' data: https:",
  "font-src 'self' data:",
  "connect-src 'self' ws: wss: https:",
  // https: covers Google sign-in's frame.
  "frame-src 'self' https:",
  "media-src 'self' blob:",
  // Both would fall back to default-src 'self' anyway, but stated explicitly so
  // that widening default-src later cannot silently widen where the service
  // worker or the manifest may come from.
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=(), payment=(self)');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Device cookie for ban enforcement (see "Device identity" below). Set once on
// an HTML page response when the browser has none: a random token, first-party,
// HttpOnly so page scripts and trackers cannot read it, one year. A person who
// clears localStorage to get a new clientId keeps it. It is sent to the socket
// in the handshake and used only to enforce bans and abuse limits. Never set on
// API calls, the owner dashboard or for crawlers.
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const p = req.path;
  const isPage = p === '/' || p.endsWith('.html') || !/\.[A-Za-z0-9]{1,6}$/.test(p);
  // /embed/ pages live inside other sites' iframes: no device cookie there.
  if (!isPage || p.startsWith('/owner') || p.startsWith('/api/') || p.startsWith('/socket.io') || p.startsWith('/embed/')) return next();
  if (isBotUserAgent(req.headers['user-agent'])) return next();
  if (cleanDeviceId(cookieFromHeader(req.headers.cookie, DEVICE_COOKIE))) return next();
  const token = crypto.randomBytes(24).toString('hex');
  res.append('Set-Cookie', `${DEVICE_COOKIE}=${token}; Max-Age=31536000; Path=/; HttpOnly; SameSite=Lax${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
  // A page that sets a cookie must never be stored by a shared cache and handed
  // to someone else: every visitor would then share one device id. Static HTML
  // is sent as `public`, so it is downgraded just before the headers go out.
  const writeHead = res.writeHead;
  res.writeHead = function patchedWriteHead(...args) {
    const cc = res.getHeader('Cache-Control');
    res.setHeader('Cache-Control', typeof cc === 'string' ? cc.replace(/\bpublic\b/, 'private') : 'private, max-age=0, must-revalidate');
    return writeHead.apply(this, args);
  };
  next();
});

// Brotli/gzip every text response. Fly's edge proxy forwards bodies untouched
// and Express compresses nothing on its own, so without this the homepage costs
// a cold visitor ~430 kB of raw transfer (112 kB index.html + 127 kB style.css
// + 192 kB app.js) - by far the largest Core Web Vitals cost on the site, and
// pure waste, since those files compress to roughly a fifth of that. Mounted
// after the security headers (so they are set regardless) but ahead of every
// route and the static middleware, because it works by wrapping res.write /
// res.end and can only capture handlers that run after it.
//
// Socket.IO is unaffected: engine.io handles /socket.io/ at the HTTP server
// level, before Express ever sees the request.
app.use(compress());

// Tiny health check for uptime pingers (cron-job.org / UptimeRobot). Returns a
// few bytes instead of the full homepage, so the pinger doesn't abort with
// "output too large", yet the request still hits the server every few minutes -
// which is what keeps the Supabase database from sleeping. The Fly machine
// itself no longer sleeps (auto_stop_machines is off in fly.toml), so this
// only matters for the database now.
// Placed before maintenance mode and analytics so it always answers cheaply and
// never inflates visit counts.
app.get(['/healthz', '/ping'], (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  // ?mem adds memory in MB, to size the machine against what it really uses.
  if ('mem' in req.query) {
    const m = process.memoryUsage();
    const mb = (n) => Math.round(n / 1048576);
    return res.type('text/plain').send(`ok rss=${mb(m.rss)} heap=${mb(m.heapUsed)}/${mb(m.heapTotal)} ext=${mb(m.external + m.arrayBuffers)} up=${Math.round(process.uptime() / 60)}m`);
  }
  res.type('text/plain').send('ok');
});

// Queue/partner invariants (match-queue.js checkInvariants), for the churn
// tests. Only exists when MATCH_INVARIANTS=1 and never in production: it
// exposes socket ids.
if (process.env.MATCH_INVARIANTS === '1' && process.env.NODE_ENV !== 'production') {
  app.get('/__match-invariants', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const alive = (id) => !!io.sockets.sockets.get(id) || parkedSockets.has(id);
    res.json({
      problems: matchQueue.checkInvariants({ queue: waitingQueue, partners, alive }),
      queued: waitingQueue.length,
      paired: partners.size,
      parked: parkedPairings.size,
    });
  });
}

const PORT = process.env.PORT || 5000;
// Canonical origin used for host/protocol normalization. Override via env.
const CANONICAL_HOST = process.env.CANONICAL_HOST || 'talklive.app';
const { createSubscribers } = require('./subscribers');
const ENFORCE_CANONICAL = process.env.ENFORCE_CANONICAL !== 'off' && process.env.NODE_ENV === 'production';
// Other domains we own (talklive.xyz, talklive.site) that must funnel into the
// canonical origin. Serving the site on them would be duplicate content
// competing with talklive.app, so they are redirected rather than rendered.
// Platform hostnames (*.fly.dev) deliberately do NOT belong here: Fly's health
// check needs a 200 from /healthz, and a 301 would fail it.
const ALIAS_HOSTS = new Set(
  (process.env.ALIAS_HOSTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
);

// The owner dashboard lives on its own subdomain (ADMIN_HOST, e.g.
// admin.talklive.app) so the browser keeps it apart from the public site: a
// script that ever got onto a talklive.app page could not reach the dashboard
// as the owner. The admin host serves only the dashboard and the few static
// files it loads; everything else goes back to the public site, and /owner on
// the public site goes to the admin host. Unset, the dashboard stays at /owner
// on every host, as before.
const ADMIN_HOST = String(process.env.ADMIN_HOST || '').trim().toLowerCase();
const OWNER_URL = `https://${ADMIN_HOST || CANONICAL_HOST}/owner`;
const ADMIN_HOST_FILES = new Set(['/favicon.svg', '/characters.js', '/animals.js', '/sw.js', '/offline', '/robots.txt']);
const isOwnerPath = (p) => p === '/owner' || p.startsWith('/owner/');
app.use((req, res, next) => {
  if (!ADMIN_HOST) return next();
  const host = (req.headers.host || '').toLowerCase();
  if (host === ADMIN_HOST) {
    if (req.headers['x-forwarded-proto'] === 'http') {
      return res.redirect(301, 'https://' + ADMIN_HOST + req.originalUrl);
    }
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (req.path === '/robots.txt') return res.type('text/plain').send('User-agent: *\nDisallow: /\n');
    if (req.path === '/') return res.redirect(302, '/owner');
    if (isOwnerPath(req.path) || ADMIN_HOST_FILES.has(req.path)) return next();
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(404).end();
    return res.redirect(301, 'https://' + CANONICAL_HOST + req.originalUrl);
  }
  if (isOwnerPath(req.path)) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(404).end();
    return res.redirect(301, 'https://' + ADMIN_HOST + req.originalUrl);
  }
  next();
});

// Consolidate link equity on a single canonical origin: force HTTPS and the
// bare apex domain (drop www) so search engines index exactly one URL per page.
app.use((req, res, next) => {
  if (!ENFORCE_CANONICAL) return next();
  const host = (req.headers.host || '').toLowerCase();
  const proto = req.headers['x-forwarded-proto'] || req.protocol;
  const wantsWww = host.startsWith('www.');
  const rootHost = wantsWww ? host.slice(4) : host;
  const isCanonicalHost = host === CANONICAL_HOST;
  // Only redirect for our own domains; leave preview/other hosts untouched.
  // An alias domain redirects with or without www, preserving path and query,
  // so a visitor typing talklive.xyz/pricing lands on talklive.app/pricing and
  // every link to an alias credits the canonical origin.
  if (ALIAS_HOSTS.has(rootHost)
    || (wantsWww && rootHost === CANONICAL_HOST)
    || (isCanonicalHost && proto !== 'https')) {
    return res.redirect(301, 'https://' + CANONICAL_HOST + req.originalUrl);
  }
  // Platform hostnames (talklive.fly.dev, *.onrender.com) serve the same pages
  // as the canonical domain, so they are duplicate content if crawled. Keep
  // them reachable for previews and health checks, but keep them out of the
  // index.
  // Any other plain-HTTP request that came through Fly's proxy (a preview
  // hostname): upgrade it in place. fly.toml leaves force_https off so that
  // the redirects above can take http://www.talklive.app straight to
  // https://talklive.app in one hop; with Fly upgrading first it took two
  // (http://www -> https://www -> https://apex), which PageSpeed reports as
  // "Avoid multiple page redirects". /healthz is answered before this runs.
  if (req.headers['x-forwarded-proto'] === 'http') {
    return res.redirect(301, 'https://' + host + req.originalUrl);
  }
  if (!isCanonicalHost && !(wantsWww && host.slice(4) === CANONICAL_HOST)) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }
  next();
});

// Search-engine ownership files (Yandex Webmaster, ...), served byte for byte
// at the site root. They live in server/verification/ rather than public/ so
// the build sweeps never inject ad/analytics/PWA tags into them, and they are
// answered before the clean-URL redirect below, which would otherwise 301
// /yandex_*.html to /yandex_* and fail the check. Delete a file and the site
// is un-verified, so leave them in place.
const VERIFICATION_DIR = path.join(__dirname, 'verification');
const VERIFICATION_FILES = new Set(
  fs.existsSync(VERIFICATION_DIR) ? fs.readdirSync(VERIFICATION_DIR).filter((f) => /^[\w-]+\.(html|txt)$/.test(f)) : []
);
app.get('/:file', (req, res, next) => {
  if (!VERIFICATION_FILES.has(req.params.file)) return next();
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.sendFile(path.join(VERIFICATION_DIR, req.params.file));
});

// Keep one crawlable URL for every static HTML page. Express's `extensions`
// option serves both `/guide` and `/guide.html`, while directory indexes also
// make `/blog/index.html` and `/blog/` equivalent. Redirect only paths that map
// to a real public HTML file, preserve the query string, and reject protocol-
// relative/backslash paths so user input can never turn this into an open
// redirect. Real index directories such as /blog/ and /es/ keep their slash.
function publicFileExists(urlPath) {
  if (typeof urlPath !== 'string' || !urlPath.startsWith('/')
    || urlPath.startsWith('//') || urlPath.includes('\\') || urlPath.includes('\0')) {
    return false;
  }
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch (_) {
    return false;
  }
  if (!decoded.startsWith('/') || decoded.startsWith('//')
    || decoded.includes('\\') || decoded.includes('\0') || decoded.split('/').includes('..')) {
    return false;
  }
  const filePath = path.resolve(PUBLIC_DIR, '.' + decoded);
  const relative = path.relative(PUBLIC_DIR, filePath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return false;
  try {
    return fs.statSync(filePath).isFile();
  } catch (_) {
    return false;
  }
}

function originalQuery(req) {
  const i = req.originalUrl.indexOf('?');
  return i === -1 ? '' : req.originalUrl.slice(i);
}

app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const pathname = req.path;
  if (!pathname.startsWith('/') || pathname.startsWith('//') || pathname.includes('\\')) return next();

  const host = (req.headers.host || '').toLowerCase();
  if (host === CANONICAL_HOST
    && (pathname === '/landing' || pathname === '/landing/' || pathname === '/landing.html')) {
    return res.redirect(301, '/' + originalQuery(req));
  }

  if (/\/index\.html$/i.test(pathname) && publicFileExists(pathname)) {
    return res.redirect(301, pathname.slice(0, -'index.html'.length) + originalQuery(req));
  }

  if (/\.html$/i.test(pathname) && publicFileExists(pathname)) {
    return res.redirect(301, pathname.slice(0, -'.html'.length) + originalQuery(req));
  }

  if (pathname.length > 1 && pathname.endsWith('/')) {
    const cleanPath = pathname.slice(0, -1);
    // Strip the slash only when nothing else claims the directory form. If BOTH
    // `foo.html` and `foo/index.html` exist, this rule sends /foo/ -> /foo while
    // express.static sends /foo -> /foo/ (a real directory is there), and the
    // two redirects chase each other forever: /countries and /languages were
    // both wholly unreachable, browsers reporting ERR_TOO_MANY_REDIRECTS and
    // crawlers dropping them along with the country and language pages they
    // link to. The directory index is the canonical form when both exist, so
    // leave the slashed URL alone rather than start a loop.
    if (publicFileExists(cleanPath + '.html') && !publicFileExists(pathname + 'index.html')) {
      return res.redirect(301, cleanPath + originalQuery(req));
    }
  }

  next();
});
/*
 * Retired URLs: the country and city pages (merged into /regions/), the
 * competitor "-alternative" pages, the per-language pages (merged into the
 * /languages/ feature) and the blog posts the Journal replaced. Each 301s to
 * the page that now holds its content. The map lives in scripts/data/retired.js
 * so the build's link rewriter uses exactly the same targets.
 */
const { retiredTarget } = require('../scripts/data/retired');

app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const target = retiredTarget(req.path);
  if (!target) return next();
  // The query belongs before any #fragment (/languages/?x=1#urdu).
  const [base, hash] = target.split('#');
  res.redirect(301, base + originalQuery(req) + (hash ? `#${hash}` : ''));
});

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
// Bot check (Cloudflare Turnstile): before a guest's first search the page
// shows a short challenge. Off until both keys are set. Accounts older than a
// week and Plus members are never asked; a pass lasts 7 days per device id.
const TURNSTILE_SITE_KEY = process.env.TURNSTILE_SITE_KEY || '';
const TURNSTILE_SECRET = process.env.TURNSTILE_SECRET || '';
const TURNSTILE_ON = !!(TURNSTILE_SITE_KEY && TURNSTILE_SECRET);
const TURNSTILE_VERIFY_URL = process.env.TURNSTILE_VERIFY_URL || 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const CAPTCHA_PASS_MS = 7 * 24 * 60 * 60 * 1000;
const captchaPassed = new Map(); // clientId -> expiry
async function verifyTurnstile(token, ip) {
  try {
    const body = new URLSearchParams({ secret: TURNSTILE_SECRET, response: String(token).slice(0, 2048) });
    if (ip) body.set('remoteip', ip);
    const r = await fetch(TURNSTILE_VERIFY_URL, { method: 'POST', body, signal: AbortSignal.timeout(8000) });
    const j = await r.json();
    return !!(j && j.success);
  } catch (_) { return false; }
}
const googleClient = new OAuth2Client(GOOGLE_CLIENT_ID);

// --- Premium (TalkLive Plus) -------------------------------------------------
// Free-tier limits; premium removes all of them. Friends are unlimited for
// everyone.
const FREE_LIMITS = {
  countries: 2, // max countries per preferred/not-preferred list
  interests: 2, // interest tags used for matching (Plus: up to 10)
};
// Premium registry lives in the persistent store (Postgres/file) so grants
// survive restarts and deploys. Grants come from: Google Play (server/play-billing.js;
// earlier Stripe grants just run to their expiry), a referral reward, or a manual grant
// (PREMIUM_CLIENT_IDS / store.setPremium) for testing and support.
const envPremiumClients = new Set(
  (process.env.PREMIUM_CLIENT_IDS || '').split(',').map((s) => s.trim()).filter(Boolean)
);
function isPremium(clientId) {
  return envPremiumClients.has(clientId) || store.isPremiumClient(clientId);
}

// What the pages need to show the true state of someone's Plus: where it came
// from, when it ends, and whether it renews. `source` is one of play (a
// Google Play subscription), pass (a Google Play pass), granted (given by
// TalkLive or the owner) or earlier (a purchase from before Google Play).
function premiumInfo(clientId) {
  if (envPremiumClients.has(clientId)) return { expiresAt: null, source: 'granted', renews: false, state: 'active' };
  const rec = store.data.premium[clientId];
  const live = isPremium(clientId);
  const src = !rec ? null : rec.source === 'play' ? 'play' : rec.source === 'play-pass' ? 'pass' : rec.source === 'stripe' ? 'earlier' : 'granted';
  const ps = rec && rec.playState;
  return {
    expiresAt: store.premiumExpiry(clientId),
    source: live ? src : null,
    // Only a Google Play subscription that Google still reports as active renews.
    renews: !!(live && src === 'play' && ps === 'SUBSCRIPTION_STATE_ACTIVE'),
    state: !live ? (rec && rec.expiresAt ? 'expired' : 'none') : ps === 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD' ? 'grace' : ps === 'SUBSCRIPTION_STATE_CANCELED' ? 'ending' : 'active',
  };
}

// Lets the pricing page (a separate static page) confirm activation. It answers
// for any clientId, so it is rate limited to stop anyone sweeping through ids;
// the pricing page itself asks at most 11 times.
app.get('/premium-status', httpRateLimit('premium-status', 60, 60000), (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const clientId = String(req.query.clientId || '');
  res.json({
    premium: isPremium(clientId),
    // null when the grant is permanent (manual/env) - the client renders
    // "Plus is active" rather than a renewal date. Only shown to the holder of
    // the identity token: a clientId alone is not a secret.
    ...(validIdentityToken(clientId, String(req.query.identityToken || ''))
      ? premiumInfo(clientId) : {}),
  });
});

// --- Billing -----------------------------------------------------------------

// Fly terminates TLS at its edge, so req.socket.remoteAddress is the proxy on
// every production request. See server/client-ip.js for which header is trusted.
function clientIp(req) {
  return clientIpFrom(req.headers, req.socket.remoteAddress);
}

// A crude fixed-window limiter for the handful of unauthenticated POST routes
// added below. Socket.IO traffic has its own per-socket token bucket (see the
// connection handler); these are plain HTTP and had nothing.
const httpHits = new Map(); // `${route}:${ip}` -> { count, resetAt }
function httpRateLimit(route, max, windowMs) {
  return (req, res, next) => {
    const key = `${route}:${ipBucket(clientIp(req))}`;
    const now = Date.now();
    const rec = httpHits.get(key);
    if (!rec || rec.resetAt <= now) {
      httpHits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (rec.count >= max) return res.status(429).json({ error: 'Too many requests.' });
    rec.count += 1;
    next();
  };
}
// Unbounded growth would be a slow leak on a long-lived process; expired
// windows are dead weight, so sweep them rather than keeping a key per IP
// forever.
setInterval(() => {
  const now = Date.now();
  for (const [key, rec] of httpHits) if (rec.resetAt <= now) httpHits.delete(key);
}, 10 * 60000).unref();

// Contact form on /contact. Delivered by email to the support inbox; the
// visitor's address goes in Reply-To so replying answers them directly.
const CONTACT_TO = process.env.CONTACT_TO || 'info@talklive.app';
app.post('/contact', httpRateLimit('contact', 5, 10 * 60000), express.json({ limit: '16kb' }), async (req, res) => {
  const b = req.body || {};
  // Honeypot: real users never see or fill this field.
  if (b.website) return res.json({ ok: true });
  const name = String(b.name || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 100);
  const email = String(b.email || '').trim().slice(0, 200);
  const topic = String(b.topic || 'General').replace(/[\r\n]+/g, ' ').trim().slice(0, 50);
  const message = String(b.message || '').trim().slice(0, 5000);
  if (!name) return res.status(400).json({ error: 'Please enter your name.' });
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (message.length < 10) return res.status(400).json({ error: 'Please write a message (at least 10 characters).' });
  if (!mail.configured()) return res.status(503).json({ error: `Messaging is unavailable right now. Please email ${CONTACT_TO} directly.` });
  const sent = await mail.sendMail({
    to: CONTACT_TO,
    subject: `[Contact] ${topic} - ${name}`,
    text: `From: ${name} <${email}>\nTopic: ${topic}\nIP: ${clientIp(req)}\n\n${message}`,
    html: `<p><b>From:</b> ${escapeHtmlText(name)} &lt;${escapeHtmlText(email)}&gt;<br><b>Topic:</b> ${escapeHtmlText(topic)}</p><p style="white-space:pre-wrap">${escapeHtmlText(message)}</p>`,
    replyTo: `"${name.replace(/"/g, '')}" <${email}>`,
  });
  if (!sent) return res.status(502).json({ error: `We could not send your message. Please email ${CONTACT_TO} directly.` });
  res.json({ ok: true });
});

// Chat Support: the help bubble on every page (public/support-chat.js). The
// owner answers from /owner#support; see server/support.js.
const support = createSupport({
  store, mail, push,
  contactTo: CONTACT_TO,
  siteUrl: `https://${CANONICAL_HOST}`,
  ownerUrl: OWNER_URL,
  httpRateLimit,
  clientIp,
  geoOf: (ip) => lookupGeo(ip),
});
app.use('/support/api', support.router);

// Owner posts with reactions and comments on the home page (server/posts.js).
// Comments are for verified accounts only and pass the same checks as chat.
function isVerifiedClient(clientId) {
  const usernameLower = clientId && store.findUsernameByClientId(clientId);
  return !!usernameLower && isVerifiedAccount(accounts.get(usernameLower) || store.data.accounts[usernameLower]);
}
const postDeps = {
  store,
  httpRateLimit,
  validIdentityToken,
  isVerifiedClient,
  isBanned: (clientId) => !!store.findActiveBan(clientId, '', {}),
  resolveAvatar: (clientId, stored) => liveAvatarFor(clientId, stored),
  // "TalkLive replied to your comment": in the inbox, live on screen, and a push.
  notifyReply: (clientId, { postId, commentId, text, username }) => pushNotification(clientId, { type: 'post_reply', postId, commentId, text, username: username || 'TalkLive' }),
  identify: (clientId) => {
    const usernameLower = store.findUsernameByClientId(clientId);
    const acc = usernameLower && accounts.get(usernameLower);
    return {
      name: (acc && Nick.clean(acc.nickname)) || guestNameFor(clientId),
      avatar: liveAvatarFor(clientId, acc && faceKey(acc.animal)),
      handle: publicIdOf(clientId) || '',
    };
  },
  textCheck: (clientId, text) => {
    if (chatGuard.check(clientId, text, { rate: false })) return 'spam';
    if (containsLink(text) || UNSAFE_RE.test(text)) return 'unsafe';
    const sc = talkguard.check(text, { source: 'post', fromClientId: clientId });
    const th = talkguard.thresholds();
    if (sc && (sc.abuse >= th.strike || sc.sexual >= 0.85)) return 'abusive';
    const usernameLower = store.findUsernameByClientId(clientId);
    automod.onChatText({
      from: { clientId, account: usernameLower || null, ip: '', deviceId: null, username: usernameLower || '', country: '' },
      to: 'post', pair: `post|${clientId}`, text, kind: 'chat',
    });
    return null;
  },
};
const posts = createPosts(postDeps);
app.use('/api/posts', posts.router);
// Community forum: same identity, verification and text checks as post comments.
const community = require('./community').createCommunity(postDeps);
app.use('/api/community', community.router);
// The forum's pages carry their topics in the HTML so search engines can read them.
app.get(['/community', '/community/:id'], community.page);
app.get('/sitemap-community.xml', community.sitemap);
// Chat translation for the website and the app (server/translate.js).
app.use('/api/translate', require('./translate').createTranslate({ httpRateLimit, validIdentityToken }).router);
// Photos uploaded with posts and news from the dashboard.
app.use('/media/u', mediaHandler);

// "Get email updates" form, injected into every page footer by pwa.js. Double
// opt-in: the address joins the list only after its owner clicks the link we
// mail to it, so the list never holds an address someone else typed. The
// response is the same whether or not the address was already on the list,
// so the form cannot be used to find out who is subscribed.
app.post('/subscribe', httpRateLimit('subscribe', 5, 10 * 60000), express.json({ limit: '2kb' }), async (req, res) => {
  const b = req.body || {};
  const fetchSite = String(req.headers['sec-fetch-site'] || 'same-origin');
  if (fetchSite !== 'same-origin' && fetchSite !== 'none') return res.status(403).json({ error: 'Cross-site request rejected.' });
  if (b.website) return res.json({ ok: true });
  const email = normalizeEmail(b.email);
  if (!email) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (!mail.configured() && process.env.NODE_ENV === 'production') {
    return res.status(503).json({ error: 'Sign-up is not available right now. Please try again later.' });
  }
  const token = crypto.randomBytes(24).toString('base64url');
  const source = String(b.source || '').replace(/[\r\n]+/g, ' ').slice(0, 200);
  const state = store.addPendingSubscriber(email, hashToken(token), { source, country: lookupGeo(clientIp(req)).country || '' });
  if (state !== 'pending') return res.json({ ok: true });
  const link = `https://${CANONICAL_HOST}/subscribe/confirm?t=${token}`;
  if (!mail.configured()) {
    console.log(`[subscribe] confirmation link for ${email}: ${link}`);
    return res.json({ ok: true });
  }
  // "Notify me" sign-ups are waiting for one launch; say so, so the email
  // they get makes sense.
  const launch = /^notify:/.test(source) ? ({ 'notify:shop': 'TalkLive match passes', 'notify:plus': 'TalkLive Plus', 'notify:app': 'the TalkLive Android app' }[source] || 'TalkLive Premium') : '';
  if (launch) {
    const sentLaunch = await mail.sendMail({
      to: email,
      subject: `Confirm: get notified when ${launch} launches`,
      text: `Hi,\n\nSomeone (hopefully you) asked to be told when ${launch} goes live. To confirm, open this link:\n\n${link}\n\nIf it wasn't you, just ignore this email and you won't hear from us.\n\nTalkLive · info@talklive.app`,
      html: renderEmail({
        preheader: `Confirm to hear when ${launch} launches`,
        title: `Get notified when ${launch} launches`,
        body: `Someone (hopefully you) asked to be told when ${launch} goes live. Tap below to confirm.`,
        button: { label: 'Yes, tell me when it launches', url: link },
        note: "If it wasn't you, just ignore this email and you won't hear from us.",
      }),
    });
    if (!sentLaunch) return res.status(502).json({ error: 'We could not send the confirmation email. Please try again later.' });
    return res.json({ ok: true });
  }
  const sent = await mail.sendMail({
    to: email,
    subject: 'Confirm your TalkLive email updates',
    text: `Hi,\n\nSomeone (hopefully you) asked for occasional emails from TalkLive at this address. To confirm, open this link:\n\n${link}\n\nIf it wasn't you, just ignore this email and you won't hear from us.\n\nTalkLive · info@talklive.app`,
    html: renderEmail({
      preheader: 'Confirm your TalkLive email updates',
      title: 'Confirm your email updates',
      body: 'Someone (hopefully you) asked for occasional emails from TalkLive at this address. Tap below to confirm.',
      button: { label: 'Yes, send me TalkLive updates', url: link },
      note: "If it wasn't you, just ignore this email and you won't hear from us.",
    }),
  });
  if (!sent) return res.status(502).json({ error: 'We could not send the confirmation email. Please try again later.' });
  res.json({ ok: true });
});

app.get('/subscribe/confirm', httpRateLimit('subscribe-confirm', 30, 10 * 60000), (req, res) => {
  const token = String(req.query.t || '').slice(0, 100);
  const email = token ? store.confirmSubscriber(hashToken(token)) : null;
  const msg = email
    ? `<h1>You're in 🎉</h1><p>${escapeHtmlText(email)} will get the occasional email from TalkLive. Every email has an unsubscribe link.</p>`
    : '<h1>This link has expired</h1><p>Confirmation links work for 7 days. You can sign up again from the bottom of any TalkLive page.</p>';
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.status(email ? 200 : 410).type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TalkLive email updates</title><style>body{font-family:system-ui,sans-serif;background:#0b0d12;color:#e6e8ee;margin:0;padding:48px 16px;text-align:center}main{max-width:480px;margin:0 auto}a{display:inline-block;margin-top:16px;padding:12px 22px;border-radius:999px;background:#16a34a;color:#fff;text-decoration:none;font-weight:700}</style></head><body><main>${msg}<a href="/">Start talking</a></main></body></html>`);
});

// Plus prices for wherever the visitor is (server/pricing.js).
app.get('/pricing.json', (req, res) => {
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.json(pricing.forCountry(lookupGeo(clientIp(req)).country));
});

// --- Google Play subscriptions (the Android app) ------------------------------
//
// See server/play-billing.js. The app sends the purchase token after buying
// and on every start; Google's answer decides, never the app.

function playTokenKey(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex').slice(0, 32);
}

// Applies what Google says about one purchase to the clientId that owns it.
// Returns the premium step taken.
async function applyPlayPurchase(clientId, token, sub, productId) {
  const premium = store.data.premium;
  const existing = Object.prototype.hasOwnProperty.call(premium, clientId) ? premium[clientId] : null;
  const decision = playBilling.decide(sub);
  const step = playBilling.nextPremium(existing, decision, token);
  if (step.op === 'set') {
    store.setPremium(clientId, step.info);
    if (!existing || existing.revokedAt) store.recordFeature('premium_activated');
  } else if (step.op === 'revoke') {
    store.revokePremium(clientId, step.info);
    store.recordFeature('premium_cancelled');
  }
  if (step.op !== 'skip') {
    // A payment must survive a crash: write now rather than on the debounce.
    store.persistDurable();
    await Promise.race([store.whenPersisted(), new Promise((r) => setTimeout(r, 8000))]);
    emitPremiumStatus(clientId);
  }
  // Unacknowledged purchases are refunded by Google after three days.
  if (decision.action === 'grant' && !sub.acknowledged) {
    try { await play.acknowledge(productId || sub.productId, token); } catch (err) { console.error('[play] acknowledge failed:', err.message); }
  }
  return step;
}

app.post('/billing/play/verify', httpRateLimit('play-verify', 30, 60000), express.json({ limit: '8kb' }), async (req, res) => {
  if (!play.configured()) return res.status(503).json({ error: 'Google Play billing is not set up on the server yet.' });
  const { clientId, identityToken, purchaseToken, productId } = req.body || {};
  if (!clientId || !validIdentityToken(String(clientId), String(identityToken || ''))) {
    return res.status(403).json({ error: 'Unrecognised client.' });
  }
  if (!playBilling.validToken(purchaseToken)) return res.status(400).json({ error: 'Invalid purchase.' });
  if (typeof productId === 'string' && Object.prototype.hasOwnProperty.call(playBilling.PASS_DAYS, productId)) {
    return verifyPlayPass(req, res, String(clientId), productId, purchaseToken);
  }
  const key = playTokenKey(purchaseToken);
  const owner = store.data.playPurchases[key];
  const ownerIsAccount = !!(owner && store.findUsernameByClientId(owner));
  const requesterIsAccount = !!store.findUsernameByClientId(String(clientId));
  // A token belongs to the profile that bought it. A signed-in person on a new
  // phone gets that profile back by signing in. The one exception is a purchase
  // made while signed out: see playBilling.canMovePurchase, decided below once
  // Google has confirmed who made it.
  if (owner && owner !== clientId && (ownerIsAccount || !requesterIsAccount)) {
    return res.status(403).json({ error: 'This purchase belongs to another TalkLive profile. Sign in with the account that bought it.' });
  }
  let sub;
  try {
    sub = await play.lookup(purchaseToken);
  } catch (err) {
    console.error('[play] lookup failed:', err.message);
    return res.status(err.status && err.status < 500 ? 400 : 502).json({ error: 'Could not check this purchase with Google. Try again.' });
  }
  const moving = !!owner && owner !== clientId && playBilling.canMovePurchase({
    ownerId: owner, requesterId: String(clientId), ownerIsAccount, requesterIsAccount, subAccountId: sub && sub.accountId,
  });
  if (owner && owner !== clientId && !moving) {
    return res.status(403).json({ error: 'This purchase belongs to another TalkLive profile. Sign in with the account that bought it.' });
  }
  if (!moving && sub && sub.accountId && sub.accountId !== playBilling.accountIdFor(clientId)) {
    return res.status(403).json({ error: 'This purchase was made by another TalkLive profile.' });
  }
  // Re-read after the awaits above: two profiles presenting the same token at
  // once both saw no owner, and the later one would otherwise take it over.
  const ownerNow = store.data.playPurchases[key];
  if (ownerNow !== owner && ownerNow && ownerNow !== String(clientId)) {
    return res.status(403).json({ error: 'This purchase belongs to another TalkLive profile. Sign in with the account that bought it.' });
  }
  if (!owner || moving) store.data.playPurchases[key] = String(clientId);
  if (moving) {
    // The guest profile gives the subscription up; the account now has it.
    const old = store.data.premium[owner];
    if (old && old.source === 'play' && old.playToken === playTokenKey(purchaseToken)) {
      store.revokePremium(owner, { lastEvent: 'play:moved-to-account' });
      emitPremiumStatus(owner);
    }
  }
  const step = await applyPlayPurchase(String(clientId), purchaseToken, sub, typeof productId === 'string' ? productId : '');
  if (step.op === 'skip' && step.reason !== 'ignored') console.log(`[play] ${clientId}: ${step.reason}`);
  res.json({ premium: isPremium(clientId), expiresAt: store.premiumExpiry(clientId), state: sub ? sub.state : null, moved: moving });
});

// A one-time pass (1, 7 or 15 days of Plus). Each purchase token is granted
// once, recorded before the days are added, then consumed so the same pass can
// be bought again later.
async function verifyPlayPass(req, res, clientId, productId, purchaseToken) {
  const key = playTokenKey(purchaseToken);
  const granted = store.data.playPassGrants || (store.data.playPassGrants = {});
  if (granted[key] && granted[key].clientId !== clientId) {
    return res.status(403).json({ error: 'This purchase belongs to another TalkLive profile.' });
  }
  let p;
  try {
    p = await play.lookupProduct(productId, purchaseToken);
  } catch (err) {
    console.error('[play] pass lookup failed:', err.message);
    return res.status(err.status && err.status < 500 ? 400 : 502).json({ error: 'Could not check this purchase with Google. Try again.' });
  }
  if (p && p.accountId && p.accountId !== playBilling.accountIdFor(clientId)) {
    return res.status(403).json({ error: 'This purchase was made by another TalkLive profile.' });
  }
  if (p && p.pending) return res.json({ premium: isPremium(clientId), pending: true });
  if (!p || !p.purchased) return res.status(400).json({ error: 'This purchase is not complete.' });
  if (!granted[key]) {
    const premium = store.data.premium;
    const existing = Object.prototype.hasOwnProperty.call(premium, clientId) ? premium[clientId] : null;
    const step = playBilling.nextPassPremium(existing, playBilling.PASS_DAYS[productId], purchaseToken);
    granted[key] = { clientId, productId, at: Date.now(), orderId: p.orderId };
    if (step.op === 'set') {
      store.setPremium(clientId, step.info);
      if (!existing || existing.revokedAt) store.recordFeature('premium_activated');
      store.recordFeature('pass_' + productId);
    }
    store.persistDurable();
    await Promise.race([store.whenPersisted(), new Promise((r) => setTimeout(r, 8000))]);
    emitPremiumStatus(clientId);
  }
  if (!p.consumed) {
    try { await play.consume(productId, purchaseToken); } catch (err) { console.error('[play] consume failed:', err.message); }
  }
  res.json({ premium: isPremium(clientId), expiresAt: store.premiumExpiry(clientId), pass: productId });
}

// Real-time Developer Notifications, pushed by Pub/Sub. Each is re-checked
// with Google; only the token is taken from the message.
app.post('/billing/play/rtdn', httpRateLimit('play-rtdn', 600, 60000), express.json({ limit: '64kb' }), async (req, res) => {
  const secret = process.env.PLAY_RTDN_SECRET;
  if (!secret || !play.configured()) return res.status(503).end();
  const given = String(req.query.secret || '');
  if (given.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret))) return res.status(403).end();
  const n = playBilling.parseRtdn(req.body);
  // Acknowledge anything we cannot use, or Pub/Sub retries it for a week.
  if (!n || !n.purchaseToken || (n.packageName && n.packageName !== play.packageName)) return res.status(204).end();
  const clientId = store.data.playPurchases[playTokenKey(n.purchaseToken)];
  if (!clientId) return res.status(204).end(); // the app verifies it on its next start
  try {
    const sub = await play.lookup(n.purchaseToken);
    await applyPlayPurchase(clientId, n.purchaseToken, sub, n.productId);
    res.status(204).end();
  } catch (err) {
    console.error('[play] RTDN re-check failed:', err.message);
    // Non-2xx: Pub/Sub tries again later, which is what a Google outage needs.
    res.status(500).end();
  }
});

// --- Owner: give Plus by hand ------------------------------------------------
// Answers only connections from inside the machine (flyctl ssh, see
// .github/workflows/grant-plus.yml): the raw socket address is checked, not
// any header, so nothing from the internet can reach it through Fly's proxy.
app.post('/internal/premium/grant', express.json({ limit: '2kb' }), (req, res) => {
  const ip = String((req.socket && req.socket.remoteAddress) || '');
  if (!/^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(ip)) return res.status(404).end();
  // A proxy running on the same machine would also look like loopback; a request
  // that went through any proxy carries one of these, and flyctl ssh does not.
  if (req.headers['fly-client-ip'] || req.headers['x-forwarded-for'] || req.headers['cf-connecting-ip'] || req.headers['forwarded']) return res.status(404).end();
  const r = grantPlusTo(req.body && req.body.who, req.body && req.body.days, 'ssh');
  res.status(r.status || 200).json(r);
});

// Plus for `days` days to an account found by email, ID (alex#1234 or the
// 8-letter code) or username. Adds to any time left; a permanent grant stays.
function grantPlusTo(whoRaw, daysRaw, by) {
  const who = String(whoRaw || '').trim();
  const days = Math.min(3650, Math.max(0, Number(daysRaw) || 0));
  if (!who || !days) return { ok: false, status: 400, error: 'Enter an email or ID, and a number of days.' };
  let clientId = null;
  if (who.includes('@') && !who.includes('#')) {
    const u = store.findUsernameByEmail(normalizeEmail(who));
    clientId = u ? store.getAccountClientId(u) : null;
  }
  if (!clientId) clientId = clientIdForFriendId(normalizeFriendId(who));
  if (!clientId) clientId = store.getAccountClientId(who.toLowerCase());
  if (!clientId) return { ok: false, status: 404, error: 'No account found for ' + who };
  const p = store.extendPremium(clientId, days * 24 * 60 * 60 * 1000, { source: 'manual', lastEvent: 'manual:grant' });
  store.persistDurable();
  emitPremiumStatus(clientId);
  console.log(`[premium] owner (${by}) granted ${days} day(s) of Plus to ${who}`);
  return { ok: true, clientId, expiresAt: p && p.expiresAt ? new Date(p.expiresAt).toISOString() : null, permanent: !!(p && !p.expiresAt) };
}

// --- Web push ----------------------------------------------------------------

// Handed to the service worker registration so the browser can build a
// subscription. Public half of the VAPID pair, safe to expose.
app.get('/push/key', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600');
  // `app`: whether the mobile app can register for push (FCM is configured).
  res.json({ key: push.publicKey(), enabled: push.configured(), app: push.fcmConfigured() });
});

app.post('/push/subscribe', httpRateLimit('push', 20, 60000), express.json({ limit: '4kb' }), (req, res) => {
  if (!push.configured()) return res.status(503).json({ error: 'Push is not available.' });
  const { clientId, identityToken, subscription } = req.body || {};
  if (!clientId || !validIdentityToken(String(clientId), String(identityToken || ''))) {
    return res.status(403).json({ error: 'Unrecognised client.' });
  }
  if (!subscription || !push.allowedEndpoint(subscription.endpoint)) {
    return res.status(400).json({ error: 'Invalid subscription.' });
  }
  // Only the two key strings web push needs, kept short.
  const k = subscription.keys && typeof subscription.keys === 'object' ? subscription.keys : {};
  const keys = {};
  for (const name of ['p256dh', 'auth']) if (typeof k[name] === 'string' && k[name].length <= 200) keys[name] = k[name];
  store.savePushSubscription(String(clientId), {
    endpoint: subscription.endpoint,
    keys,
  }, req.headers['user-agent']);
  store.recordFeature('push_subscribed');
  res.status(204).end();
});

app.post('/push/unsubscribe', httpRateLimit('push', 20, 60000), express.json({ limit: '4kb' }), (req, res) => {
  const { clientId, identityToken, endpoint } = req.body || {};
  if (!clientId || !validIdentityToken(String(clientId), String(identityToken || ''))) {
    return res.status(403).json({ error: 'Unrecognised client.' });
  }
  store.removePushSubscription(String(clientId), String(endpoint || ''));
  res.status(204).end();
});

// The mobile app (mobile/) registers its Firebase token here instead of a web
// push subscription; push.send delivers to both kinds.
app.post('/push/native-subscribe', httpRateLimit('push', 20, 60000), express.json({ limit: '4kb' }), (req, res) => {
  if (!push.fcmConfigured()) return res.status(503).json({ error: 'Push is not available.' });
  const { clientId, identityToken, token, platform } = req.body || {};
  if (!clientId || !validIdentityToken(String(clientId), String(identityToken || ''))) {
    return res.status(403).json({ error: 'Unrecognised client.' });
  }
  if (typeof token !== 'string' || !/^[\w:.-]{20,4096}$/.test(token)) {
    return res.status(400).json({ error: 'Invalid token.' });
  }
  store.savePushSubscription(String(clientId), {
    endpoint: push.FCM_PREFIX + token,
    keys: { platform: platform === 'ios' ? 'ios' : 'android' },
  }, req.headers['user-agent']);
  store.recordFeature('push_subscribed');
  res.status(204).end();
});

app.post('/push/native-unsubscribe', httpRateLimit('push', 20, 60000), express.json({ limit: '4kb' }), (req, res) => {
  const { clientId, identityToken, token } = req.body || {};
  if (!clientId || !validIdentityToken(String(clientId), String(identityToken || ''))) {
    return res.status(403).json({ error: 'Unrecognised client.' });
  }
  store.removePushSubscription(String(clientId), push.FCM_PREFIX + String(token || ''));
  res.status(204).end();
});

// Public client ID handed to the browser so it can render the Google Sign-In
// button - safe to expose, it's not a secret.
app.get('/config.js', (req, res) => {
  res.type('application/javascript');
  // Only changes when the deployment's env changes, so let browsers keep it for
  // an hour (and serve it stale for a day while revalidating) instead of
  // re-fetching it on the critical path of every single page view.
  res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  res.send(`window.GOOGLE_CLIENT_ID = ${JSON.stringify(GOOGLE_CLIENT_ID)};\nwindow.TURNSTILE_SITE_KEY = ${JSON.stringify(TURNSTILE_ON ? TURNSTILE_SITE_KEY : '')};\nwindow.TL_FLAGS = ${JSON.stringify(flags.clientFlags())};`);
});

// Small same-origin conversion endpoint. Only a fixed vocabulary is accepted,
// so public traffic cannot create unbounded dashboard keys. These counters are
// deliberately aggregate and contain no message text or personal data.
// Plus upgrade moments (public/plus-moments.js, PlusMoments.kt): one view,
// dismiss and tap counter per moment, web and Android apart, so the dashboard
// shows which moment converts. Built from a fixed list, never from user input.
const PLUS_MOMENTS = require('./plus-moments');
const GROWTH_EVENTS = new Set([
  ...PLUS_MOMENTS.eventNames(),
  'pricing_view',
  'premium_checkout_click',
  'premium_upsell_click',
  'quality_call',
  'share_prompt',
  'share_open',
  'share_success',
  // Website -> Android funnel (public/pwa.js): taps through to Google Play,
  // the "coming soon" card before launch, and its notify-me sign-ups.
  'play_click',
  'play_soon_open',
  'app_notify_signup',
  // Call reachability. media_ok vs media_failed is the ratio that says whether
  // a TURN relay is urgently needed: media_failed counts matches that
  // negotiated fine and then carried no audio, which is what happens to users
  // whose network has no direct path. See DEPLOY-TURN.md.
  'call_media_ok',
  'call_media_failed',
  'call_media_blocked_notice',
  // Voice funnel counters. These expose where users drop without recording
  // identity, country, message content or microphone data.
  'call_start_intent',
  'call_mic_denied', 'mic_fallback_text_chat',
  'call_partner_found',
  // Install and notification funnels. Installed users and push opt-ins are the
  // only two things that bring an anonymous visitor back without an email
  // address, so both are worth measuring separately from the ratio of the two.
  'pwa_install_click',
  'pwa_installed',
  'push_optin',
  // Someone tapped "Notify me" on Premium or the pass shop. The clearest
  // demand signal the app has for a thing that does not exist yet: it is a
  // person asking to be told when it does.
  'premium_notify_click',
  // The Premium card was shown, and the engagement features (engage.js).
  'premium_upsell_view', 'likes_locked_tap', 'passport_share', 'passport_share_picture', 'whats_new_open',
  // Chat Support launch announcement (support-chat.js, engage.js).
  'support_promo_view', 'support_promo_click', 'support_promo_chip', 'support_chat_from_help',
  // Progressive disclosure (fix list 2.3). One exposure event per first-time
  // session, per arm, and one event per surface opened within the first two
  // minutes of it. "on" is the flag's arm, "off" is everyone else's first
  // visit, so the two can be compared on the same dashboard.
  'fv_on_session', 'fv_off_session',
  'fv_on_open_friends', 'fv_off_open_friends',
  'fv_on_open_history', 'fv_off_open_history',
  'fv_on_open_shop', 'fv_off_open_shop',
  'fv_on_open_settings', 'fv_off_open_settings',
  'fv_on_open_games', 'fv_off_open_games',
  'fv_on_open_more',
  'fv_on_friend_prompt', 'fv_on_friend_prompt_add',
  // First-visit activation (app.js fvTrack, once per first-time session): of
  // the sessions above, how many tapped Talk or Chat, cancelled the mic
  // explainer, were refused the mic, heard a partner, and talked 30 seconds.
  ...['start', 'chat', 'explainer_cancel', 'mic_denied', 'matched', 'talk30']
    .flatMap((step) => [`fv_on_${step}`, `fv_off_${step}`]),
  // Return visits (app.js trackReturnVisit, once per browser per day): any
  // returning browser, then the gap since its previous day on TalkLive.
  'return_visit', 'return_1d', 'return_7d', 'return_30d', 'return_older',
]);
app.post('/events', httpRateLimit('events', 120, 60000), express.json({ limit: '2kb' }), (req, res) => {
  const event = req.body && req.body.event;
  // Funnel steps of the acquisition experiments ("xp_play-wyr.b_cta"): only
  // the browser-side steps of registered experiments (server/experiments.js).
  const xp = GROWTH_EVENTS.has(event) ? null : experiments.clientEvent(event);
  if (!xp && !GROWTH_EVENTS.has(event)) return res.status(400).json({ error: 'Unknown event.' });
  const fetchSite = String(req.headers['sec-fetch-site'] || 'same-origin');
  if (fetchSite !== 'same-origin' && fetchSite !== 'none') return res.status(403).json({ error: 'Cross-site event rejected.' });
  if (xp && isBotUserAgent(req.headers['user-agent'])) return res.status(204).end();
  store.recordFeature(xp || event);
  res.status(204).end();
});

// /api/v1/questions (the free questions API), /api/play/* (votes, results,
// decks) and /embed/:deck (the widget). See server/play/index.js.
games.mount(app, { store, httpRateLimit, clientIp, lookupGeo, isBotUserAgent });

// Google Sign-In, redirect mode (used on phones). The popup flow opens Google in
// a new tab there, and when it closes the browser often lands on whatever tab
// was open before TalkLive - or the opener was discarded in the background and
// the credential is lost. Redirect mode keeps it in one tab: Google POSTs the
// ID token here. It is not trusted or verified here - it is handed back to the
// page, which forwards it over the socket exactly like the popup flow, where
// the server verifies it. The double-submit CSRF check (Google sets the
// g_csrf_token cookie and posts the same value) stops another site from
// posting its own token and signing a visitor into the wrong account.
function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i !== -1 && part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch (_) { return ''; }
    }
  }
  return '';
}
app.post('/auth/google', httpRateLimit('google-redirect', 20, 60000), express.urlencoded({ extended: false, limit: '8kb' }), (req, res) => {
  const body = req.body || {};
  const credential = typeof body.credential === 'string' ? body.credential : '';
  const csrfBody = typeof body.g_csrf_token === 'string' ? body.g_csrf_token : '';
  const csrfCookie = readCookie(req, 'g_csrf_token');
  res.setHeader('Cache-Control', 'no-store');
  if (!credential || !csrfBody || csrfBody !== csrfCookie) return res.redirect(303, '/login');
  // JSON-encoded and with "<" escaped so the token can never close the script.
  const payload = JSON.stringify(credential).replace(/</g, '\\u003c');
  res.type('html').send('<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex">'
    + '<title>Signing in… · TalkLive</title><script>'
    + `try{sessionStorage.setItem('talklive_google_credential',${payload})}catch(e){}`
    + "location.replace('/login');</script>");
});

// ICE servers handed to the browser.
//
// STUN is always published. Withholding it (to avoid revealing each peer's
// public IP) only works if a TURN relay is configured to carry the media
// instead; with neither, the browser gathers no usable candidates, the SDP
// handshake still completes, and every call connects in name only - no audio in
// either direction. Operators who need IP privacy configure TURN_URLS with
// either TURN_SHARED_SECRET (short-lived HMAC credentials, coturn's
// `use-auth-secret`) or a static TURN_USERNAME / TURN_CREDENTIAL pair, and set
// TURN_FORCE_RELAY=1 to make the browser use relay candidates exclusively.
//
// STUN reachability is not uniform across the world, and a user whose only STUN
// server is unreachable gathers no server-reflexive candidate at all - which
// looks exactly like a call that connects and then carries no audio.
//
//  - Google's STUN hosts resolve to Google infrastructure, which is blocked
//    outright in mainland China and unreliable in Iran and (increasingly)
//    Russia. Those users previously had no working STUN server whatsoever.
//  - UDP 19302 is a non-standard high port that plenty of corporate, school and
//    mobile-carrier firewalls drop while allowing 80/443.
//
// So the list spans several independent operators and deliberately includes
// endpoints on 3478, 80 and 443. Browsers query them in parallel and use
// whichever answers, so an unreachable entry costs nothing but a timeout on a
// gathering pass that is already happening. This is not a substitute for TURN
// (see DEPLOY-TURN.md) - symmetric NAT still needs a relay - but it removes a
// whole class of "nobody in my country can call" failures.
const PUBLIC_STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
  // Non-Google operators, for networks where Google itself is unreachable.
  'stun:stun.cloudflare.com:3478',
  'stun:stun.cloudflare.com:53',
  'stun:global.stun.twilio.com:3478',
  // Ports 80/443 punch through firewalls that only allow "web" traffic.
  'stun:stun.relay.metered.ca:80',
  'stun:stun.nextcloud.com:443',
];

function buildIceServers() {
  const servers = [
    { urls: PUBLIC_STUN_URLS.slice() },
  ];
  const envUrls = (process.env.TURN_URLS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const turnSharedSecret = process.env.TURN_SHARED_SECRET || '';
  if (envUrls.length && turnSharedSecret) {
    const expiry = Math.floor(Date.now() / 1000) + 3600;
    const username = `${expiry}:${crypto.randomBytes(8).toString('hex')}`;
    const credential = crypto.createHmac('sha1', turnSharedSecret).update(username).digest('base64');
    servers.push({ urls: envUrls, username, credential });
  } else if (envUrls.length && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
    servers.push({
      urls: envUrls,
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_CREDENTIAL,
    });
  }
  return servers;
}

// --- Managed TURN providers --------------------------------------------------
//
// TURN_URLS above assumes the operator runs (or rents) a relay and knows its
// hostnames. That is the flexible path, not the fast one, and until a relay
// exists *somewhere* the app simply does not work for the large share of users
// behind symmetric NAT - most mobile carriers, and effectively every corporate,
// school and campus network. Those users see a call negotiate and then stay
// silent, which is the single biggest "the app is broken in my country" report.
//
// So the two managed providers with a free tier and a global anycast footprint
// are supported directly: set two secrets, get a relay everywhere, no host to
// operate. Credentials from both are short-lived and minted server-side, so
// they are never long-lived shared passwords sitting in the page.
//
//  - Cloudflare Realtime TURN: TURN_KEY_ID + TURN_KEY_API_TOKEN
//  - Metered:                  METERED_SUBDOMAIN + METERED_API_KEY
//
// Both are additive: whatever TURN_URLS provides is still published alongside,
// so a self-hosted relay and a managed one can back each other up.
const PROVIDER_TTL_SECONDS = 3600;
// Refresh before the credentials actually expire. A client that fetched at the
// last second still has to survive a whole call on them.
const PROVIDER_REFRESH_MARGIN_MS = 10 * 60 * 1000;
// /ice-servers is on the critical path of starting a call - the browser awaits
// it. A provider having a bad day must cost a moment, never the call.
const PROVIDER_TIMEOUT_MS = 4000;

let providerCache = null; // { servers, expiresAt }
let providerInFlight = null;
// While a renewal is under way the current set is still handed out, as long
// as it has this long left to run.
const PROVIDER_USABLE_MARGIN_MS = 8 * 60 * 1000;
let providerFailedAt = 0;

function normaliseIceEntries(raw) {
  // Cloudflare answers with a single object, Metered with an array. Keep only
  // entries that carry a usable urls field, and only the three keys the
  // RTCPeerConnection constructor reads - a provider echoing anything else back
  // must not end up in the page.
  const list = Array.isArray(raw) ? raw : [raw];
  const out = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const urls = [].concat(entry.urls || entry.url || [])
      .map((u) => String(u).trim())
      .filter((u) => /^(stun|stuns|turn|turns):/i.test(u));
    if (!urls.length) continue;
    const username = entry.username ? String(entry.username) : '';
    const credential = entry.credential ? String(entry.credential) : '';
    // RTCPeerConnection's constructor is strict about credentials, and it throws
    // *synchronously* on a bad entry - which kills the whole call setup before a
    // single candidate is gathered and before the connect watchdog is armed, so
    // the caller sits on "Connecting…" forever. Two rules the browser enforces:
    //
    //  - a turn:/turns: URL with no username or credential  -> InvalidAccessError
    //  - a stun:/stuns: URL that carries a username/credential -> SyntaxError
    //
    // A provider whose key is wrong, whose free quota is exhausted, or that is
    // mid-incident can answer 200 with exactly the first shape (empty-string
    // credentials on real turn URLs), so this is not hypothetical: one bad entry
    // from an upstream API breaks every call for every user on the site. Split
    // the entry by scheme and drop what the browser would reject.
    const relayUrls = urls.filter((u) => /^turns?:/i.test(u));
    const stunUrls = urls.filter((u) => !/^turns?:/i.test(u));
    if (stunUrls.length) out.push({ urls: stunUrls });
    if (relayUrls.length) {
      if (username && credential) out.push({ urls: relayUrls, username, credential });
      else console.warn('[turn] dropping relay entry with no credentials:', relayUrls.join(','));
    }
  }
  return out;
}

async function fetchJson(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    const res = await fetch(url, Object.assign({ signal: controller.signal }, options));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchCloudflareTurn() {
  const keyId = process.env.TURN_KEY_ID || process.env.CLOUDFLARE_TURN_KEY_ID || '';
  const token = process.env.TURN_KEY_API_TOKEN || process.env.CLOUDFLARE_TURN_API_TOKEN || '';
  if (!keyId || !token) return [];
  const data = await fetchJson(
    `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: PROVIDER_TTL_SECONDS }),
    },
  );
  return normaliseIceEntries(data && data.iceServers);
}

async function fetchMeteredTurn() {
  const subdomain = process.env.METERED_SUBDOMAIN || '';
  const apiKey = process.env.METERED_API_KEY || '';
  if (!subdomain || !apiKey) return [];
  const data = await fetchJson(
    `https://${encodeURIComponent(subdomain)}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(apiKey)}`,
  );
  return normaliseIceEntries(data);
}

function managedTurnConfigured() {
  return Boolean(
    (process.env.TURN_KEY_ID || process.env.CLOUDFLARE_TURN_KEY_ID)
    || (process.env.METERED_SUBDOMAIN && process.env.METERED_API_KEY),
  );
}

// Credentials are per-deployment, not per-user, so one set is fetched and shared
// until it nears expiry. Without this every page load would hit the provider's
// API, which is both rate-limited and slower than the call can afford.
function getManagedTurnServers() {
  if (!managedTurnConfigured()) return Promise.resolve([]);
  const now = Date.now();
  if (providerCache && providerCache.expiresAt - PROVIDER_REFRESH_MARGIN_MS > now) {
    return Promise.resolve(providerCache.servers);
  }
  // Close to expiry but still valid: hand these out now and renew behind the
  // caller's back, so no call ever waits on the provider's API to start.
  const usable = providerCache && providerCache.expiresAt - PROVIDER_USABLE_MARGIN_MS > now ? providerCache.servers : null;
  if (providerInFlight) return usable ? Promise.resolve(usable) : providerInFlight;
  // Both providers just failed: do not make every caller wait out the timeout again.
  if (now - providerFailedAt < 20000) return Promise.resolve(usable || (providerCache ? providerCache.servers : []));

  providerInFlight = Promise.all([
    fetchCloudflareTurn().catch((err) => {
      console.warn('[turn] Cloudflare TURN credentials unavailable:', err.message);
      return [];
    }),
    fetchMeteredTurn().catch((err) => {
      console.warn('[turn] Metered TURN credentials unavailable:', err.message);
      return [];
    }),
  ]).then(([cloudflare, metered]) => {
    const servers = cloudflare.concat(metered);
    if (servers.length) {
      providerCache = { servers, expiresAt: Date.now() + PROVIDER_TTL_SECONDS * 1000 };
      providerFailedAt = 0;
      return servers;
    }
    providerFailedAt = Date.now();
    // Every provider failed. Stale-but-unexpired credentials still relay media,
    // and a relay that might work beats no relay at all; only once they are
    // genuinely expired is it honest to drop them.
    if (providerCache && providerCache.expiresAt > Date.now()) return providerCache.servers;
    providerCache = null;
    return [];
  }).finally(() => {
    providerInFlight = null;
  });

  return usable ? Promise.resolve(usable) : providerInFlight;
}

function hasRelay(servers) {
  return servers.some((s) => [].concat(s.urls || []).some((u) => /^turns?:/i.test(String(u))));
}

// Said at boot, not on failure, because the operator is looking at the logs
// then. A deployment with no relay works fine for the developer testing it at
// home and fails for a large share of real users - the gap this warning closes.
function warnIfNoRelay() {
  // UDP-only relays do nothing for the networks that need a relay most: many
  // corporate, school and hotel firewalls pass only TCP 443. Managed providers
  // already hand out turn:...?transport=tcp and turns: on 443.
  const selfHosted = (process.env.TURN_URLS || '').split(',').map((u) => u.trim()).filter(Boolean);
  if (selfHosted.length && !selfHosted.some((u) => /^turns:|transport=tcp/i.test(u))) {
    console.warn('[turn] TURN_URLS has no TCP/TLS entry (e.g. turns:host:443?transport=tcp); locked-down networks that only pass TCP 443 cannot reach the relay. See DEPLOY-TURN.md.');
  }
  if (hasRelay(buildIceServers()) || managedTurnConfigured()) {
    getManagedTurnServers().then((servers) => {
      if (managedTurnConfigured() && !servers.length) {
        console.warn('[turn] managed TURN is configured but returned no relay - check the credentials.');
      }
    }).catch(() => { /* already logged */ });
    return;
  }
  console.warn(
    '[turn] No TURN relay configured. Calls will fail for users behind symmetric NAT '
    + '(most mobile carriers, corporate/school networks). See DEPLOY-TURN.md.',
  );
}

app.get('/ice-servers', httpRateLimit('ice', 120, 60000), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const iceServers = buildIceServers();
  // When the soonest TURN credential in this answer stops working, so a client
  // knows how long it may cache the list (older clients ignore it). Shared-secret
  // credentials are minted for an hour; managed ones are shared server-side and
  // may already be most of the way through theirs.
  const expiries = [];
  if ((process.env.TURN_URLS || '').trim() && process.env.TURN_SHARED_SECRET) expiries.push(Date.now() + 3600 * 1000);
  // A provider outage must degrade to STUN + any static TURN, never to an error
  // page: the browser treats a failed fetch as "keep the bare STUN fallback".
  let managed = [];
  try {
    managed = await getManagedTurnServers();
  } catch (err) {
    console.warn('[turn] managed TURN lookup failed:', err.message);
  }
  const all = iceServers.concat(managed);
  if (managed.length && providerCache && providerCache.expiresAt) expiries.push(providerCache.expiresAt);
  // Relay-only is only ever safe to ask for when a relay actually exists.
  const relayOnly = process.env.TURN_FORCE_RELAY === '1' && hasRelay(all);
  const out = { iceServers: all, iceTransportPolicy: relayOnly ? 'relay' : 'all' };
  if (expiries.length) out.expiresAt = Math.min(...expiries);
  res.json(out);
});

// sendFile bypasses the static middleware, so page shells served this way need
// the same revalidate-always policy it applies to every other HTML file.
function sendPage(res, file) {
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  res.sendFile(path.join(__dirname, '..', 'public', file));
}

// Screens inside the single-page shell serve `public/index.html` byte for
// byte, canonical included - so to a crawler they are duplicates of the
// homepage that resolve to it, which is the "Alternate page with proper
// canonical tag" bucket in Search Console. The canonical already tells Google
// which URL wins; `noindex` keeps it from spending a crawl on them at all.
// The header is the only way to say so, since the shell is one shared file.
const HREFLANG_LINK_TAG = /<link\b[^>]*\bhreflang=[^>]*>\s*/gi;
const appShellCache = new Map();
function appShellHtml(file, { keepHreflang = false } = {}) {
  const full = path.join(PUBLIC_DIR, file);
  const mtime = fs.statSync(full).mtimeMs;
  const cacheKey = `${file}|${keepHreflang}`;
  const cached = appShellCache.get(cacheKey);
  if (cached && cached.mtime === mtime) return withSiteStrips(cached.html);
  let html = fs.readFileSync(full, 'utf8');
  if (!keepHreflang) {
    // The homepage's hreflang set says "this URL is the English homepage".
    // On /signup or /login that contradicts the canonical (which points at
    // /), and Semrush reports it as an hreflang conflict. Screens are not
    // part of the language cluster, so they carry none.
    html = html.replace(HREFLANG_LINK_TAG, '');
  }
  appShellCache.set(cacheKey, { mtime, html });
  return withSiteStrips(html);
}
function sendAppShell(res, file) {
  res.setHeader('X-Robots-Tag', 'noindex, follow');
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  res.type('html').send(appShellHtml(file));
}

// The announcement strip above the top bar (#siteAnnounce) in index.html and
// chat.html. Switched on by the socket once the page was up, it would push the
// whole app ~70px down on a cold visit (Cumulative Layout Shift). Its state is
// written into the HTML instead, so a strip that is on is there from the first
// paint; the inline script beside it hides one the visitor already closed.
function withSiteStrips(html) {
  const ann = store.siteModes().announce || {};
  if (ann.on && ann.text) {
    html = html.replace(
      /<div id="siteAnnounce" class="tl-devbanner tl-announce" role="status" hidden>(\s*)<span class="tl-devbanner-text"><\/span>/,
      (m, gap) => `<div id="siteAnnounce" class="tl-devbanner tl-announce" role="status" data-since="${Number(ann.since) || 0}">${gap}<span class="tl-devbanner-text">${escapeHtmlText(ann.text)}</span>`
    );
  }
  return html;
}

// The three app-screen routes (/call, /chat, /settings) used to be registered
// here. They are further down now, below maintenance mode and the visit
// counter, because being above both meant they were exempt from both: turning
// maintenance on left the whole app reachable at /chat, and no page view of
// any of them was ever counted.

// --- Owner dashboard, analytics & maintenance mode ---------------------------

// Runtime snapshot handed to the dashboard: everything live, straight from memory.
function getRuntime() {
  const users = [];
  const reportCounts = store.reportCounts();
  for (const [sid, p] of profiles) {
    const sock = io.sockets.sockets.get(sid);
    if (!sock) continue;
    users.push({
      clientId: p.clientId,
      username: p.username,
      country: p.countryName,
      countryCode: p.country,
      city: p.city,
      gender: p.gender,
      ageGroup: p.ageGroup || 'unspecified',
      device: p.device || null,
      ip: getClientIp(sock),
      inCall: partners.has(sid),
      waiting: waitingQueue.includes(sid),
      mode: p.mode === 'chat' ? 'chat' : 'talk',
      account: socketAuth.get(sid) || null,
      premium: isPremium(p.clientId),
      reports: reportCounts.get(p.clientId) || 0,
    });
  }
  return {
    online: onlineCount(),
    inCall: partners.size,
    waiting: waitingQueue.length,
    live: getLiveCounts(),
    users,
    uptimeSeconds: Math.round(process.uptime()),
    memoryMB: Math.round(process.memoryUsage().rss / 1048576),
  };
}

// Who is in a conversation right now, split by voice and text. Cheap enough to
// run every second for the dashboard's live stream: it only walks the pairs
// and the queue, never the whole user list.
function getLiveCounts() {
  let voice = 0;
  let text = 0;
  for (const sid of partners.keys()) {
    const p = profiles.get(sid);
    if (p && p.mode === 'chat') text++;
    else voice++;
  }
  let waitingText = 0;
  for (const sid of waitingQueue) {
    const p = profiles.get(sid);
    if (p && p.mode === 'chat') waitingText++;
  }
  return {
    online: onlineCount(),
    chatting: voice + text,
    voice,
    text,
    conversations: Math.floor((voice + text) / 2),
    waiting: waitingQueue.length,
    waitingVoice: waitingQueue.length - waitingText,
    waitingText,
  };
}

// Today's peak of people in voice calls and in text chats, sampled every 2s.
setInterval(() => {
  const c = getLiveCounts();
  store.recordPeakLive(c.voice, c.text);
}, 2000).unref();

// Force-disconnect a freshly banned user so a ban takes effect instantly.
// --- Keeping minors out ------------------------------------------------------
// Two different people reporting someone as under 18 within 30 days puts them
// on a week-long hold the owner reviews (Bans / Reports in the dashboard).
const UNDERAGE_REPORTERS = 2;
function checkUnderage(reported) {
  if (!reported || !reported.clientId) return;
  const since = Date.now() - 30 * 864e5;
  const who = new Set();
  for (const r of store.data.reports) {
    if (r.ts < since) break;
    if (r.reason === 'underage' && r.reported && r.reported.clientId === reported.clientId && r.reporter) who.add(r.reporter.clientId);
  }
  if (who.size < UNDERAGE_REPORTERS) return;
  if (store.data.bans.some((b) => b.clientId === reported.clientId && !b.liftedAt && b.expiresAt > Date.now())) return;
  const ban = store.addBan({
    clientId: reported.clientId, ip: reported.ip || null, username: reported.username, country: reported.country, city: reported.city,
    reason: `Possible minor: reported as under 18 by ${who.size} people. On hold until reviewed.`, minutes: 7 * 24 * 60,
  });
  kickBanned(reported.clientId, null, ban);
  console.log(`[underage] ${reported.username || reported.clientId} on hold after ${who.size} under-18 reports`);
}
// Someone saying they are a child in a text chat: flagged to the dashboard
// as a report (no automatic ban - phrasing is easy to misread).
const UNDERAGE_SAYS_RE = /\b(?:i'?m|i am|im)\s+(?:only\s+)?(?:1[0-7]|[5-9])\s*(?:years?\s*old|yrs?\s*old|y\/?o)\b|\b(?:i'?m|i am|im)\s+in\s+(?:[5-9]|1[01])(?:st|nd|rd|th)\s+grade\b|\b(?:1[0-7]|[5-9])\s*(?:years?\s*old|y\/?o)\s+(?:here|girl|boy|m|f)\b/i;
const underageFlagged = new Map(); // clientId -> ts, one flag a day
function flagUnderageText(profile, text) {
  if (!profile || !text || !UNDERAGE_SAYS_RE.test(text)) return;
  if (Date.now() - (underageFlagged.get(profile.clientId) || 0) < 864e5) return;
  underageFlagged.set(profile.clientId, Date.now());
  store.addReport({
    reporter: { clientId: 'system', username: 'Auto-check', country: '', city: '' },
    reported: { clientId: profile.clientId, username: profile.username, country: profile.countryName, city: profile.city },
    reason: 'underage-said', detail: String(text).slice(0, 200),
  });
}

// A ban can name a profile, a network, an account and a device (see
// store.findActiveBan); everyone online who matches any of them is dropped now.
function kickBanned(clientId, ip, ban) {
  const account = ban && ban.account ? ban.account : '';
  const deviceId = ban && ban.deviceId ? ban.deviceId : '';
  for (const [sid, p] of profiles) {
    const sock = io.sockets.sockets.get(sid);
    if (!sock) continue;
    if ((clientId && p.clientId === clientId) || (ip && store.sameNetwork(getClientIp(sock), ip))
      || (account && socketAuth.get(sid) === account) || (deviceId && p.deviceId === deviceId)) {
      enterBanned(sock, ban);
    }
  }
}

// --- Banned state ------------------------------------------------------------
// A banned person can still sign in and connect, but every TalkLive feature is
// off: the socket only answers BANNED_EVENTS (see the middleware in the
// connection handler). They are shown why, can appeal to the owner and can
// delete their account.
const BANNED_EVENTS = new Set([
  'register', 'login', 'resume-session', 'google-auth', 'logout', 'delete-account',
  'ban-appeal', 'ban-status', 'app-ping',
]);
const BAN_PERMANENT_MS = 3 * 365 * 864e5;
function bannedPayload(ban) {
  const list = ban.appeals || [];
  const open = list.some((a) => !a.reply);
  const last = list[list.length - 1];
  const appeal = { state: open ? 'open' : (last ? 'answered' : 'none') };
  if (last) {
    appeal.text = last.text;
    appeal.at = last.reply ? last.repliedAt : last.ts;
    if (last.reply) appeal.reply = last.reply;
  }
  return {
    until: ban.expiresAt,
    reason: ban.reason,
    permanent: ban.expiresAt - ban.createdAt >= BAN_PERMANENT_MS,
    appeal,
    canAppeal: !open && list.length < store.APPEALS_PER_BAN,
  };
}
// Takes someone off the matching floor without closing their connection.
function dropBannedPresence(sock) {
  const sid = sock.id;
  disconnectPartner(sid, { dropped: true });
  noteSearchAbandoned(sid);
  clearFromQueue(sid);
  clearWaitFallbackTimer(sid);
  clearChatAway(sid);
  const profile = profiles.get(sid);
  if (profile) {
    if (clientSockets.get(profile.clientId) === sid) {
      clientSockets.delete(profile.clientId);
      resyncWatchers(profile.clientId);
    }
    profiles.delete(sid);
    broadcastOnlineCount();
  }
}
function sendBanned(sock, ban) {
  sock.emit('banned', bannedPayload(ban));
  if ((ban.appeals || []).some((a) => a.reply && !a.seenAt)) store.markBanAppealsSeen(ban);
}
function enterBanned(sock, ban, before) {
  dropBannedPresence(sock);
  sock.data.ban = ban;
  if (before) before();
  sendBanned(sock, ban);
}
// The owner answered an appeal or lifted the ban: tell whoever is on the screen.
function pushBanUpdate(ban) {
  for (const sock of io.sockets.sockets.values()) {
    const b = sock.data.ban;
    if (!b || b.id !== ban.id) continue;
    if (ban.liftedAt || ban.expiresAt <= Date.now()) {
      sock.data.ban = null;
      sock.emit('ban-lifted');
    } else {
      sendBanned(sock, ban);
    }
  }
}

// --- Device identity (ban evasion) -------------------------------------------
// A ban on a clientId is dodged by clearing site data, and a ban on an IP by
// switching network. A device id survives both: on the web a random token the
// server puts in a first-party cookie on the HTML page response (it outlives
// localStorage being cleared), on Android a hashed app-scoped id the app sends
// at register. It is used only to enforce bans and abuse limits, never for
// analytics or ads, and never shown to other users.
const DEVICE_COOKIE = 'tl_dev';
const DEVICE_ID_RE = /^[A-Za-z0-9_-]{16,128}$/;
function cleanDeviceId(v) { return typeof v === 'string' && DEVICE_ID_RE.test(v) ? v : ''; }
function cookieFromHeader(header, name) {
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i !== -1 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}
// The cookie wins over a value the client types into the register packet: a
// browser cannot be made to look like a different device by editing the packet,
// while the app has no cookie jar and has nothing else to offer.
function deviceIdFrom(socket, fromPacket) {
  const cookie = cleanDeviceId(cookieFromHeader(socket.handshake.headers.cookie, DEVICE_COOKIE));
  if (cookie) return 'w:' + cookie;
  const app = cleanDeviceId(fromPacket);
  return app ? 'a:' + app : '';
}
// clientId -> device id for people who have gone offline since, so the owner can
// still ban "this device" from a report or the review queue. Bounded.
const deviceByClient = new Map();
const DEVICE_BY_CLIENT_MAX = 50000;
function rememberDevice(clientId, deviceId) {
  if (!clientId || !deviceId) return;
  deviceByClient.delete(clientId);
  deviceByClient.set(clientId, deviceId);
  if (deviceByClient.size > DEVICE_BY_CLIENT_MAX) deviceByClient.delete(deviceByClient.keys().next().value);
}
// A hashed key for the device behind a socket (never the raw id), for the
// once-a-day claim and once-ever redeem limits.
function deviceKeyOf(socket) {
  const id = socket && socket.data && socket.data.deviceId;
  return id ? crypto.createHash('sha256').update(String(id)).digest('hex').slice(0, 24) : '';
}
function deviceIdOfClient(clientId) {
  for (const p of profiles.values()) if (p.clientId === clientId && p.deviceId) return p.deviceId;
  return deviceByClient.get(clientId) || null;
}

// Refuses the socket when any identity it carries is banned. `via` names why a
// sign-in is checked (the account the person is signing in to); a match that
// came through a different identity than the banned one is recorded on the ban
// as an evasion attempt. It never extends the ban.
function refuseBanned(socket, clientId, account, before) {
  const ip = getClientIp(socket);
  const who = { account: account || socketAuth.get(socket.id) || null, deviceId: socket.data.deviceId || '' };
  const ban = store.findActiveBan(clientId, ip, who);
  if (!ban) { socket.data.ban = null; return false; }
  const kind = store.banMatchKind(ban, clientId, who);
  const current = (profiles.get(socket.id) || {}).clientId || clientId;
  if (kind === 'device' || kind === 'account' || (kind === 'client' && account)) {
    if (store.noteBanEvasion(ban, { clientId: current, via: kind === 'device' ? 'device' : 'account', ip })) {
      console.log(`[ban] ${current} tried to get around a ban through ${kind}`);
    }
  }
  // The account is known so it can be deleted and its appeal tied to it.
  if (account) socketAuth.set(socket.id, account);
  enterBanned(socket, ban, before);
  return true;
}

// Owner warnings: shown as a notice the person has to acknowledge. Sent now to
// every open tab of theirs (by device, or by account when signed in); if none
// is open it waits and is shown on their next visit - see sendPendingWarnings.
function warningPayload(w) {
  return { id: w.id, ts: w.ts, reason: w.reason, message: w.message };
}
function deliverWarning(w) {
  let sent = 0;
  for (const [sid, p] of profiles) {
    const sock = io.sockets.sockets.get(sid);
    if (!sock) continue;
    const acct = socketAuth.get(sid) || null;
    if ((w.clientId && p.clientId === w.clientId) || (w.account && acct === w.account)) {
      sock.emit('owner-warning', warningPayload(w));
      sent++;
    }
  }
  if (sent) store.markWarningDelivered(w.id);
  return sent;
}
function sendPendingWarnings(socket) {
  const p = profiles.get(socket.id);
  if (!p) return;
  for (const w of store.pendingWarningsFor(p.clientId, socketAuth.get(socket.id))) {
    socket.emit('owner-warning', warningPayload(w));
    store.markWarningDelivered(w.id);
  }
}

// Owner replies to feedback: same delivery as warnings - live to every open tab
// of the sender, otherwise on their next visit until they dismiss it.
function feedbackReplyPayload(f) {
  return { id: f.id, ts: f.reply.ts, feedback: f.text, message: f.reply.text };
}
function deliverFeedbackReply(f) {
  let sent = 0;
  for (const [sid, p] of profiles) {
    const sock = io.sockets.sockets.get(sid);
    if (!sock) continue;
    const acct = socketAuth.get(sid) || null;
    if ((f.clientId && p.clientId === f.clientId) || (f.account && acct === f.account)) {
      sock.emit('feedback-reply', feedbackReplyPayload(f));
      sent++;
    }
  }
  if (sent) store.markFeedbackReplyDelivered(f.id);
  return sent;
}
function sendPendingFeedbackReplies(socket) {
  const p = profiles.get(socket.id);
  if (!p) return;
  for (const f of store.pendingFeedbackRepliesFor(p.clientId, socketAuth.get(socket.id))) {
    socket.emit('feedback-reply', feedbackReplyPayload(f));
    store.markFeedbackReplyDelivered(f.id);
  }
}

const gameTracker = createGameTracker({
  store,
  profileOf: (sid) => profiles.get(sid),
  // An unanswered invite timed out: the inviter hears "no", the invitee's prompt goes away.
  onExpire: ({ from, to }) => {
    io.to(from).emit('game', { type: 'decline' });
    io.to(to).emit('game', { type: 'left' });
  },
});
// For the owner's Users tab: per person, how many friends they have, the
// avatar others see for them, whether they are online, and (when `since` is
// given) how many friend messages they sent before that time.
function getUserStats(since) {
  const out = new Map();
  const get = (cid) => {
    let r = out.get(cid);
    if (!r) out.set(cid, r = { friends: 0, avatar: null, online: false, friendMsgs: 0 });
    return r;
  };
  for (const [cid, m] of friends) {
    let n = 0;
    for (const [fid, info] of m) {
      if (!info || info.temporary) continue;
      n++;
      if (info.avatar) get(fid).avatar = info.avatar;
    }
    if (n) get(cid).friends = n;
  }
  for (const list of chatHistory.values()) {
    for (const e of list || []) if (e && e.clientId && e.avatar && !(out.get(e.clientId) || {}).avatar) get(e.clientId).avatar = e.avatar;
  }
  for (const p of profiles.values()) {
    if (!p || !p.clientId) continue;
    const r = get(p.clientId);
    r.online = true;
    const a = shownAvatar(p);
    if (a) r.avatar = a;
  }
  // A guest's temporary "G-XXXXXX" ID, so the dashboard can search it.
  for (const [cid, code] of guestFriendIds) get(cid).guestId = displayFriendId(code);
  if (since) {
    for (const list of friendChats.values()) {
      for (const m of list || []) if (m && m.from && (m.ts || 0) < since) get(m.from).friendMsgs++;
    }
  }
  return out;
}

// Automatic warnings and the owner's review queue (server/automod.js). It
// never bans on its own; the review queue has the ban button.
// TalkGuard is TalkLive's own text-safety model (server/talkguard.js); its
// weights are served to browsers so the same model runs there for free.
const talkguard = createTalkGuard({ store });
const automod = createAutomod({ store, deliverWarning, kickBanned, talkguard });
const accountOfClient = (clientId) => { const sk = getSocketByClientId(clientId); return sk ? socketAuth.get(sk.id) || null : null; };
const patterns = createPatterns({
  talkguard,
  onSpam: (x) => automod.onPattern({ ...x, account: accountOfClient(x.clientId) }),
  isFlagged: (clientId) => automod.isFlagged(clientId),
  // The link filter's own verdict, so whatever it allows (the site's own address,
  // social profile links) is never counted as a funnel link.
  isLink: (text) => containsLink(text),
  isNewIdentity: (clientId) => !identityHasState(clientId),
  count: (name) => store.recordFeature(name),
});
app.get('/talkguard/model.json', (req, res) => {
  const m = talkguard.modelJson();
  if (!m) return res.status(503).json({ error: 'not ready' });
  const tag = '"tg' + m.v + '"';
  res.setHeader('Cache-Control', 'public, max-age=900');
  res.setHeader('ETag', tag);
  if (req.headers['if-none-match'] === tag) return res.status(304).end();
  res.json(m);
});
const subscribers = createSubscribers({ store, siteUrl: `https://${CANONICAL_HOST}` });
app.use(subscribers.publicRouter);
const admin = createAdmin({
  io, getRuntime, getLiveCounts, kickBanned, pushBanUpdate, deviceIdOfClient, deliverWarning, deliverFeedbackReply, getUserStats, automod, talkguard, patterns, support, posts, subscribers, community,
  // Bot quarantine (noteMatchEnd): who is in it, and releasing people from it.
  quarantineTools: {
    list: () => {
      const now = Date.now();
      return [...quarantine].filter(([, v]) => v.until > now).map(([key, v]) => ({ key, until: v.until, strikes: v.strikes || 1 }))
        .sort((a, b) => b.until - a.until);
    },
    release: (key) => {
      const keys = key === 'all' ? [...quarantine.keys()] : [String(key || '')];
      let n = 0;
      for (const k of keys) {
        if (!quarantine.has(k)) continue;
        quarantine.delete(k); delete store.data.quarantine[k];
        matchEnds.delete(k); matchEnds.delete('f' + k); matchDurs.delete(k);
        n++;
      }
      if (n) store.save();
      return n;
    },
  },
  getLiveGames: () => gameTracker.live(), grantPlus: (who, days) => grantPlusTo(who, days, 'dashboard'),
  // An appeal was decided: show the person the outcome if they are online.
  onVoiceDecision: (clientId) => {
    const sid = clientSockets.get(clientId);
    const sock = sid ? io.sockets.sockets.get(sid) : null;
    if (sock && profiles.get(sid)) sendVoiceView(sock, profiles.get(sid));
  },
  // A friend restriction was set: tell the person's screen if they are online.
  onFriendRestriction: (rec) => {
    const sid = rec.clientId ? clientSockets.get(rec.clientId) : null;
    const sock = sid ? io.sockets.sockets.get(sid) : null;
    if (sock) sock.emit('friend-restricted', { until: rec.expiresAt });
  },
  // An age case was flagged or decided: tell the person's screen if they are online.
  onAgeDecision: (clientId) => {
    const sid = clientSockets.get(clientId);
    const sock = sid ? io.sockets.sockets.get(sid) : null;
    if (sock) sock.emit('age-restricted', { feature: 'account', restricted: ageAssurance.isRestricted(clientId) });
  },
});
app.use('/owner', admin.router);

// Maintenance mode: when on, every non-dashboard page gets a friendly 503.
app.use((req, res, next) => {
  if (!store.data.settings.maintenance.on) return next();
  if (req.path.startsWith('/owner')) return next();
  if (/\.(css|js|svg|png|ico|webmanifest|xml|txt)$/i.test(req.path)) return next();
  res.setHeader('Retry-After', '3600');
  res.status(503).type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>TalkLive - Maintenance</title><meta name="robots" content="noindex"><style>body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#0d0d0d;color:#fff;display:flex;align-items:center;justify-content:center;min-height:100vh;min-height:100dvh;text-align:center;padding:24px;padding-left:calc(24px + env(safe-area-inset-left));padding-right:calc(24px + env(safe-area-inset-right))}h1{font-size:2rem;margin:.4em 0}.orb{width:72px;height:72px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#6da7ec,#184f95);margin:0 auto 18px;animation:p 2s ease-in-out infinite}@keyframes p{50%{transform:scale(1.08);opacity:.85}}p{color:#c3c2b7;max-width:420px;margin:0 auto;line-height:1.5}</style></head><body><div><div class="orb"></div><h1>We&rsquo;ll be right back</h1><p>${store.data.settings.maintenance.message.replace(/</g, '&lt;')}</p></div></body></html>`);
});

/*
 * Count page visits.
 *
 * Three things were wrong with how this used to work, and all three pushed the
 * owner's traffic numbers in directions that had nothing to do with people.
 *
 * 1. It only counted `/` and single-segment paths (`/^\/[a-z0-9-]+$/`). That
 *    silently excluded every page below the root: all 32 blog posts, 45
 *    country pages, 17 language pages, 114 city pages, the hub indexes, and
 *    all 16 localized homepages (`/es/`, `/hi/`, `/ur/` - they keep their
 *    trailing slash, which the regex rejects). Roughly three quarters of the
 *    indexed site reported zero traffic forever. A site whose entire content
 *    arm is invisible cannot tell "the blog is growing" from "nothing is
 *    happening", and a shift of search traffic from the root pages into the
 *    long tail - the normal outcome of the SEO work in this repo - reads on
 *    the dashboard as a decline.
 *
 * 2. It counted before routing, so a 404 and a 301 were both "visits". The
 *    301s mattered: `/foo.html` -> `/foo` and `/foo/` -> `/foo` each counted
 *    the redirect and then the page, double-counting every crawler that
 *    followed a legacy URL.
 *
 * 3. It made no distinction between a person and a crawler. See
 *    server/bots.js - on a site with a submitted sitemap and IndexNow pings,
 *    crawlers are a large share of HTML requests and arrive from hundreds of
 *    IPs, so they inflate `uniques` hardest of all. Removing the 1,098
 *    duplicate internal URLs in scripts/migrate-internal-utm.js cut a large
 *    block of Googlebot re-fetches of `/` - which, counted as people, looks
 *    exactly like losing visitors.
 *
 * So: count on `finish`, only a 200 that actually returned HTML, at any depth,
 * and put crawlers in their own bucket.
 */
const traffic = require('./traffic');
// Hostnames that are this site, so a referrer from one of them is internal
// navigation rather than an arrival. The request's own Host is added per
// request, which covers localhost and preview hosts too.
const OWN_HOSTS = new Set([CANONICAL_HOST, ...ALIAS_HOSTS, process.env.LANDING_HOST || '', ADMIN_HOST]
  .filter(Boolean).map((h) => h.toLowerCase().replace(/^www\./, '')));

const ACQUISITION_SOURCES = new Set([
  'member_share', 'seo', 'blog', 'google', 'bing', 'reddit', 'youtube',
  'tiktok', 'instagram', 'facebook', 'x', 'producthunt', 'app',
  // Launches of the Android/iOS app (mobile/capacitor.config.json).
  'mobile_app',
  // Outside channels in marketing/campaign-2026-10-recovery.md.
  'alternativeto', 'pinterest', 'telegram', 'email', 'zhihu', 'xiaohongshu',
  // The conversation games (/play) and what spreads them: a shared question,
  // the embeddable widget and the questions API's credit link.
  'play', 'share', 'embed', 'api',
]);

/*
 * Which part of the site a URL belongs to. Now that pages below the root are
 * counted at all, this is what makes them legible: "blog is up, country pages
 * are flat" is an answer, where one undifferentiated visit total is not.
 *
 * Mirrors the clusters in scripts/build-seo.js so the dashboard's sections and
 * Search Console's per-sitemap coverage can be read side by side.
 */
const LOCALE_SECTION_RE = /^\/(ar|bn|de|es|fa|fr|hi|id|it|ja|ko|pt|ru|tr|ur|zh)(\/|$)/;
function pageSection(pathname) {
  if (pathname === '/' || pathname === '/landing') return 'home';
  if (LOCALE_SECTION_RE.test(pathname)) return 'localized home';
  if (pathname.startsWith('/blog')) return 'blog';
  if (pathname.startsWith('/countries')) return 'country pages';
  if (pathname.startsWith('/cities')) return 'city pages';
  if (pathname.startsWith('/regions')) return 'region pages';
  if (pathname.startsWith('/languages')) return 'language pages';
  if (pathname.startsWith('/guides')) return 'guides';
  if (pathname === '/play' || pathname.startsWith('/play/')) return 'games';
  if (pathname === '/chat' || pathname === '/call' || pathname === '/settings') return 'app';
  return 'landing pages';
}

// A path whose last segment carries a file extension other than .html. Checked
// before anything else is done, so the ~15 asset requests behind every page
// view cost one regex instead of a listener and a user-agent classification.
// The bound reaches 12 so `site.webmanifest` is caught; no HTML page in
// public/ has a dot in its slug, so nothing real is excluded by it.
const ASSET_PATH_RE = /\.(?!html?$)[a-z0-9]{1,12}$/i;

app.use((req, res, next) => {
  if (req.method !== 'GET') return next();
  if (req.path.startsWith('/owner') || req.path.startsWith('/socket.io/')) return next();
  if (ASSET_PATH_RE.test(req.path)) return next();
  // /offline is only ever fetched by the service worker precaching it on
  // install (a person who is really offline gets the cached copy and never
  // reaches us), and any other fetch() of an HTML page - Sec-Fetch-Dest
  // "empty" - is a script, not someone viewing a page. Counting these made
  // /offline look like the third most-viewed page on the site.
  if (req.path === '/offline') return next();
  const dest = req.headers['sec-fetch-dest'];
  if (dest && dest !== 'document' && dest !== 'iframe' && dest !== 'frame') return next();

  // Captured now because Express rewrites req.url as it routes, and the socket
  // the IP is read from may be gone by the time `finish` fires. Headers are
  // not rewritten, so the user-agent work can wait until we know it is needed.
  const ip = clientIp(req);
  const headers = req.headers;
  const pathname = req.path;
  const source = String(req.query.utm_source || '').toLowerCase();
  const invited = req.query.ref === 'invite';
  const referer = String(headers.referer || headers.referrer || '');
  const query = req.query;
  const requestHost = String(headers.host || '').toLowerCase().split(':')[0].replace(/^www\./, '');

  res.on('finish', () => {
    // Only a page that was actually delivered. This is what keeps redirects,
    // 404s and the maintenance 503 out, and - because it tests the response's
    // own content type rather than the request's `Accept` - it needs no path
    // pattern to tell a page from an asset or a JSON endpoint.
    if (res.statusCode !== 200) return;
    if (!/^text\/html/i.test(String(res.getHeader('Content-Type') || ''))) return;

    // Classified here rather than above: this is the first point at which we
    // know the request was a page view worth attributing to someone.
    const crawler = botLabel(headers['user-agent']);
    if (crawler || isPrefetch(headers)) {
      store.recordVisit(ip, null, null, crawler || 'Browser prefetch');
      return;
    }

    const geo = lookupGeo(ip);
    store.recordVisit(ip, geo.countryName, geo.city);
    store.recordSection(pageSection(pathname));
    if (ACQUISITION_SOURCES.has(source)) store.recordFeature(`acq_${source}`);
    // Per-page views, and where each outside arrival came from (traffic.js).
    const page = traffic.normalizePath(pathname);
    store.recordPageView(page);
    const ownHosts = requestHost && !OWN_HOSTS.has(requestHost) ? new Set([...OWN_HOSTS, requestHost]) : OWN_HOSTS;
    const arrival = traffic.classifyArrival({ referer, ownHosts, query });
    if (arrival && !traffic.isRepeatArrival(ip, page)) store.recordArrival({ ...arrival, path: page });
    if (invited) store.recordFeature('invite_arrival');
  });

  next();
});

// --- App screens -------------------------------------------------------------
// Below maintenance mode and the visit counter on purpose, so they obey both.

// The voice-call screen is its own URL (reached via history.replaceState once
// the user taps Talk) but shares the main single-page shell.
app.get('/call', (req, res) => {
  sendAppShell(res, 'index.html');
});

// A shareable "add me" link (/add/K7MX29QP). It lands on the app with the ID
// already looked up; the app then clears it from the address bar. A redirect
// rather than its own page, so there is no second URL for search engines.
app.get('/add/:code', (req, res) => {
  const code = normalizeFriendId(req.params.code);
  res.set('X-Robots-Tag', 'noindex');
  res.redirect(302, code ? `/?add=${encodeURIComponent(displayFriendId(code))}` : '/');
});

// The text-chat app is a genuinely separate, lightweight page - no voice/WebRTC
// code is loaded here at all, so the two sub-apps can never bleed into each
// other and it stays fast on weak phones.
app.get('/chat', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  res.type('html').send(appShellHtml('chat.html'));
});

// Settings is a screen inside the same single-page shell, at its own URL, so
// a reload or a bookmark lands back on it rather than 404ing. app.js opens the
// screen when it sees this path (see the deep-link block at the bottom of it).
app.get('/settings', (req, res) => {
  sendAppShell(res, 'index.html');
});

// Log in and Sign up are pages of their own, at their own URLs, rather than a
// dialog over whatever was on screen. They are still screens of the one shell
// - the page needs the live socket and the browser's registered profile so
// that signing up keeps it - and app.js opens the right one from the path.
app.get(['/login', '/signup'], (req, res) => {
  sendAppShell(res, 'index.html');
});

// Marketing landing page on its own subdomain (e.g. start.talklive.app or
// www.talklive.app pointed here via LANDING_HOST). The root of that host
// serves the landing page; the main app stays on the canonical host. The
// page is also always reachable at /landing on any host.
const LANDING_HOST = (process.env.LANDING_HOST || '').toLowerCase();
app.get('/', (req, res, next) => {
  const host = (req.headers.host || '').toLowerCase();
  if (LANDING_HOST && host === LANDING_HOST) {
    return res.sendFile(path.join(__dirname, '..', 'public', 'landing.html'));
  }
  // The homepage keeps its hreflang set and stays indexable; it only goes
  // through here for the banner state (see withSiteStrips).
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  res.type('html').send(appShellHtml('index.html', { keepHreflang: true }));
});

// Digital Asset Links for the Android app (android/). Android only opens the
// site full screen, without a browser URL bar, when this file lists the app's
// package and signing certificate. The certificates are committed in
// server/assetlinks.json; ANDROID_CERT_SHA256 (comma-separated) adds more
// without a code change, e.g. the Play app signing key once it is known.
// Served by a route because express.static skips dot-directories.
const ASSET_LINKS = (() => {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'assetlinks.json'), 'utf8'));
    const extra = String(process.env.ANDROID_CERT_SHA256 || '').split(',').map((s) => s.trim()).filter(Boolean);
    const fingerprints = [...new Set([...(cfg.sha256 || []), ...extra].map((s) => s.toUpperCase()))];
    return JSON.stringify([{
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: cfg.package, sha256_cert_fingerprints: fingerprints },
    }]);
  } catch (err) {
    console.error('assetlinks.json unreadable:', err.message);
    return '[]';
  }
})();
app.get('/.well-known/assetlinks.json', (req, res) => {
  res.type('application/json').set('Cache-Control', 'public, max-age=3600').send(ASSET_LINKS);
});

// Is the Android app live on Google Play yet? (server/app-status.js) Every Play
// link on the site reads this, so launch day needs no deploy: the links switch
// from the "coming soon" card to the store as soon as Play publishes the app.
const growthRecipient = () => (process.env.GROWTH_EMAIL || process.env.ALERT_EMAIL || process.env.OWNER_EMAIL || '').trim();
const appStatus = require('./app-status').createAppStatus({
  store,
  onLive: () => mail.sendMail({
    to: growthRecipient(),
    subject: '[TalkLive] TalkLive is live on Google Play',
    text: `Google Play now serves the TalkLive listing (${require('./app-status').PLAY_URL}).\n\n`
      + 'Every Play link on talklive.app now opens the store instead of the "coming soon" card.\n'
      + `Send the launch email to the people who asked to be notified: ${OWNER_URL} (Subscribers tab).`,
    fromName: 'TalkLive Dashboard',
  }),
});
app.get('/app-status', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300').json(appStatus.publicStatus());
});

// Daily drop alerts and a Monday growth digest by email (server/growth-monitor.js).
const growthMonitor = require('./growth-monitor').createGrowthMonitor({
  store,
  mailer: mail,
  searchConsole: require('./search-console'),
  recipient: growthRecipient,
  siteUrl: `https://${ADMIN_HOST || CANONICAL_HOST}`,
});

// --- GIF search (Giphy) ------------------------------------------------------
//
// Was Tenor until Google shut that API down to external developers on
// 2026-06-30. Giphy is where the rest of the industry landed, and the shape of
// the integration is unchanged: same /api/gifs endpoint, same trimmed payload,
// so only this block and the URL allowlist below knew the difference.
//
// Proxied rather than called from the browser for three reasons: the API key
// never ships to the client, every response is cached here so a hundred people
// typing "lol" cost one upstream call, and we hand the client a trimmed payload
// (two URLs and a size) instead of Giphy's ~8 kB-per-result JSON - which is what
// keeps the picker usable on a slow phone.
//
// Without GIPHY_API_KEY the feature reports itself disabled and the clients hide
// the GIF button entirely, so an unconfigured deploy shows no dead UI.
const GIPHY_KEY = process.env.GIPHY_API_KEY || '';
// "g" is Giphy's most restrictive rating. On a product that pairs strangers
// anonymously this is not a preference, it is the only defensible default.
const GIPHY_RATING = 'g';
const GIF_LIMIT = 18;
// Longer than it would otherwise need to be, because a Giphy beta key allows
// only 100 calls an hour: the cache is what turns that into a usable feature
// rather than a quota that runs out mid-evening.
const GIF_CACHE_TTL = 30 * 60 * 1000;
const GIF_CACHE_MAX = 500;
const gifCache = new Map(); // key -> { expires, body }

// A stale entry is kept rather than dropped: when the hourly budget below is
// spent, yesterday's results for a query beat an empty grid.
function gifCacheGet(key, allowStale) {
  const hit = gifCache.get(key);
  if (!hit) return null;
  if (!allowStale && hit.expires < Date.now()) return null;
  // Refresh LRU position so popular searches survive eviction.
  gifCache.delete(key);
  gifCache.set(key, hit);
  return hit.body;
}

function gifCacheSet(key, body) {
  gifCache.set(key, { expires: Date.now() + GIF_CACHE_TTL, body });
  while (gifCache.size > GIF_CACHE_MAX) gifCache.delete(gifCache.keys().next().value);
}

// Giphy's free tier is 100 calls/hour for the whole key, not per user. Going
// over does not degrade politely - it starts returning errors - so we spend at
// most GIPHY_HOURLY_BUDGET and serve stale cache after that. Raise it once the
// key is upgraded to production.
const GIPHY_HOURLY_BUDGET = Number(process.env.GIPHY_HOURLY_BUDGET || 90);
let upstreamWindow = 0;
let upstreamCalls = 0;
function upstreamBudgetOk() {
  const hour = Math.floor(Date.now() / 3600000);
  if (hour !== upstreamWindow) { upstreamWindow = hour; upstreamCalls = 0; }
  return upstreamCalls < GIPHY_HOURLY_BUDGET;
}

// Per-IP sliding window. The picker debounces and caches client-side, so a real
// user never comes close to this; a script hammering it does.
const gifRate = new Map(); // ip -> { start, n }
function gifRateOk(ip) {
  const now = Date.now();
  let rl = gifRate.get(ip);
  if (!rl || now - rl.start > 60000) { rl = { start: now, n: 0 }; gifRate.set(ip, rl); }
  return ++rl.n <= 40;
}
setInterval(() => {
  const cutoff = Date.now() - 120000;
  for (const [ip, rl] of gifRate) if (rl.start < cutoff) gifRate.delete(ip);
}, 120000).unref();

// Trim a Giphy result to what the picker actually renders: a small preview for
// the grid and a bubble-sized GIF for the message. fixed_width is ~200px wide,
// which is exactly the width the bubble caps at - sending the original would
// push multi-megabyte files at phones for no visible gain. Anything missing a
// usable rendition is dropped rather than rendered as a broken tile.
function giphyItem(r) {
  const im = (r && r.images) || {};
  const full = im.fixed_width || im.downsized || im.original;
  const preview = im.fixed_width_small || im.preview_gif || full;
  if (!full || !full.url || !preview || !preview.url) return null;
  return {
    url: full.url,
    preview: preview.url,
    w: Number(full.width) || 0,
    h: Number(full.height) || 0,
    alt: String(r.title || '').slice(0, 80),
  };
}

// Overridable so the proxy can be pointed at a local mock in tests; there is no
// reason to set it in production.
const GIPHY_BASE = process.env.GIPHY_API_BASE || 'https://api.giphy.com/v1/gifs/';

async function giphyFetch(endpoint, params) {
  const url = new URL(GIPHY_BASE + endpoint);
  url.searchParams.set('api_key', GIPHY_KEY);
  url.searchParams.set('rating', GIPHY_RATING);
  url.searchParams.set('limit', String(GIF_LIMIT));
  url.searchParams.set('bundle', 'messaging_non_clips');
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  // A stuck upstream must not hold a socket open: give up and let the client
  // show "no results" rather than spinning forever.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);
  upstreamCalls++;
  try {
    const resp = await fetch(url, { signal: ctl.signal });
    if (!resp.ok) throw new Error('giphy ' + resp.status);
    const json = await resp.json();
    return { results: (json.data || []).map(giphyItem).filter(Boolean) };
  } finally {
    clearTimeout(timer);
  }
}

// The landing page's live line ("1.2k people visited today · 14 online now").
// The app gets the same two numbers over its socket; the landing page has no
// socket, and opening one per marketing visit to print a number is waste.
app.get('/api/live', (req, res) => {
  res.set('Cache-Control', 'public, max-age=30');
  res.json({ visitors: visitorCount(), online: onlineCount() });
});

app.get('/api/gifs/config', (req, res) => {
  // Short enough that turning the key on reaches existing visitors in minutes
  // rather than the next hour, which is what an operator expects after setting
  // a secret and redeploying.
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ enabled: !!GIPHY_KEY });
});

app.get('/api/gifs', async (req, res) => {
  if (!GIPHY_KEY) return res.status(503).json({ enabled: false, results: [] });
  if (!gifRateOk(clientIp(req))) return res.status(429).json({ results: [] });
  const q = String(req.query.q || '').trim().slice(0, 50);
  // Locale only ever reaches Giphy as a language tag we recognise, never raw
  // query input.
  const lang = /^[a-z]{2}$/.test(String(req.query.lang || '')) ? String(req.query.lang) : 'en';
  const key = (q ? 's:' + q.toLowerCase() : 'trending') + '|' + lang;
  const cached = gifCacheGet(key, false);
  if (cached) {
    res.set('Cache-Control', 'public, max-age=600');
    return res.json(cached);
  }
  // Out of upstream budget: stale results, or an empty grid, but never a burst
  // of calls that gets the key rate-limited for everyone.
  if (!upstreamBudgetOk()) {
    const stale = gifCacheGet(key, true);
    res.set('Cache-Control', 'public, max-age=120');
    return res.json(stale || { results: [] });
  }
  try {
    const body = q
      ? await giphyFetch('search', { q, lang })
      : await giphyFetch('trending', {});
    gifCacheSet(key, body);
    res.set('Cache-Control', 'public, max-age=600');
    res.json(body);
  } catch (err) {
    console.warn('[gifs] lookup failed:', err.message);
    const stale = gifCacheGet(key, true);
    if (stale) return res.json(stale);
    res.status(502).json({ results: [] });
  }
});

// --- Favourite films ---------------------------------------------------------
//
// "Top 3 films or shows" on a profile. Searching happens entirely in the
// visitor's browser (public/fav-films.js: Wikidata finds films, Apple finds
// shows, Apple supplies every poster), so this server makes no upstream calls
// and needs no API key - it only checks and stores the three picks.
//
// Posters are Apple's promotional artwork, which Apple allows only to promote
// its store: every poster links to its Apple TV / iTunes page.
const FILM_MAX = 3;
// Free profiles keep one favourite; Plus shows all three.
const FILM_FREE = 1;
function shownFilms(clientId) {
  return store.getFavFilms(clientId).slice(0, isPremium(clientId) ? FILM_MAX : FILM_FREE);
}
const FILM_ART_RE = /^https:\/\/is\d{1,2}-ssl\.mzstatic\.com\/image\/thumb\/[A-Za-z0-9._/%-]{1,300}\/\d{2,4}x\d{2,4}bb\.(?:jpg|png|webp)$/;
const FILM_URL_RE = /^https:\/\/(?:itunes|tv)\.apple\.com\/[A-Za-z0-9._/%?=&-]{1,300}$/;

// One pick from the client, or null. The poster and link must point at Apple,
// and the title is cleaned and screened like any other text shown to others.
function cleanFilm(f) {
  if (!f || (f.t !== 'movie' && f.t !== 'tv')) return null;
  const id = Number(f.id);
  if (!Number.isInteger(id) || id <= 0 || id > 1e12) return null;
  const title = typeof f.title === 'string'
    ? f.title.normalize('NFKC').replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 80)
    : '';
  if (!title || containsLink(title) || UNSAFE_RE.test(title)) return null;
  if (typeof f.art !== 'string' || !FILM_ART_RE.test(f.art)) return null;
  if (typeof f.url !== 'string' || !FILM_URL_RE.test(f.url)) return null;
  const year = /^\d{4}$/.test(String(f.year)) ? String(f.year) : '';
  return { t: f.t, id, title, year, art: f.art, url: f.url };
}

// The Socket.IO client. Socket.IO serves its own copy at /socket.io/, but with
// max-age=0 and compressed afresh for every request, and every page waits on
// it before its own script can run. Here it gets a stamped URL, so a browser
// fetches it once and never asks again. (/socket.io/socket.io.min.js stays for
// pages already open and for the Android wrapper.)
const SOCKET_IO_CLIENT = path.join(path.dirname(require.resolve('socket.io/package.json')), 'client-dist', 'socket.io.min.js');
app.get('/vendor/socket.io.min.js', (req, res) => {
  res.sendFile(SOCKET_IO_CLIENT, { cacheControl: false, headers: { 'Cache-Control': /[?&]v=/.test(req.url) ? 'public, max-age=31536000, immutable' : 'public, max-age=86400' } });
});

// A shared game question gets that question as its link preview (server/play).
app.get(['/play/:slug', '/:lang(es|pt)/play/:slug'], games.sharePreview(PUBLIC_DIR, store));

// Minified copies of the scripts (scripts/minify-assets.js, run in CI), each
// served only while it still matches the source in public/.
app.use(minifiedScripts(PUBLIC_DIR, path.join(__dirname, '..', 'build', 'min'), staticHeaders));

app.use(
  express.static(PUBLIC_DIR, {
    // Serve clean URLs: /talk-to-strangers resolves to talk-to-strangers.html.
    extensions: ['html'],
    setHeaders: staticHeaders,
  })
);

function staticHeaders(res, filePath) {
  if (/\.html$/i.test(filePath)) {
    // HTML changes with deploys - revalidate so updates show up fast.
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  } else if (/\.(css|js|svg|png|jpg|jpeg|webp|avif|ico|woff2?|mp4|webm|m4a|mp3)$/i.test(filePath)) {
    // The bundled mime table predates AVIF and would send it as
    // application/octet-stream; send() keeps a Content-Type set here.
    if (/\.avif$/i.test(filePath)) res.setHeader('Content-Type', 'image/avif');
    // Assets requested with a ?v= cache buster get a brand new URL on every
    // deploy, so the bytes behind a given URL never change - cache them for
    // a year. Everything else keeps the conservative one-day window.
    const versioned = /[?&]v=/.test(res.req && res.req.url ? res.req.url : '');
    res.setHeader(
      'Cache-Control',
      versioned
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=86400, stale-while-revalidate=604800'
    );
  } else if (/\.(xml|txt|webmanifest)$/i.test(filePath)) {
    res.setHeader('Cache-Control', 'public, max-age=3600');
  }
}

// Friendly 404 for unknown pages: correct status code (so search engines drop
// dead URLs) plus links back into the site instead of Express's plain text.
app.use((req, res) => {
  res.status(404).type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Page not found - TalkLive</title><meta name="robots" content="noindex"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><style>body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#0b0f1a;color:#eef1f9;display:flex;align-items:center;justify-content:center;min-height:100vh;min-height:100dvh;text-align:center;padding:24px;padding-left:calc(24px + env(safe-area-inset-left));padding-right:calc(24px + env(safe-area-inset-right))}h1{font-size:2rem;margin:.4em 0}p{color:#9aa3b8;max-width:420px;margin:0 auto 20px;line-height:1.5}a.btn{display:inline-block;background:#4f7cff;color:#fff;text-decoration:none;padding:12px 26px;border-radius:999px;font-weight:600}a{color:#8fb0ff}nav{margin-top:18px;display:flex;gap:16px;justify-content:center;flex-wrap:wrap;font-size:14px}img{display:block;width:100%;max-width:320px;height:auto;margin:0 auto 8px}</style></head><body><div><img src="/illustrations/page-not-found.svg" width="860" height="571" alt=""><h1>404 - page not found</h1><p>That page doesn't exist. Start a free call, or try one of the pages below.</p><a class="btn" href="/">Start Talking Free</a><nav><a href="/random-voice-chat">Voice Chat</a><a href="/random-text-chat">Text Chat</a><a href="/blog/">Blog</a><a href="/contact">Contact</a></nav></div></body></html>`);
});

// --- State ---
const waitingQueue = []; // socket ids waiting for a partner
const partners = new Map(); // socketId -> partnerSocketId
const profiles = new Map(); // socketId -> { username, country, city, gender, prefGender, includeCountries, excludeCountries, interests, clientId, countryFallbackActive }
const blocks = new Map(); // clientId -> Set<clientId>
// Who each person blocked, as they knew them: clientId -> Map<blockedId,
// { username, countryCode, avatar, ts }>. `blocks` alone is a set of opaque ids,
// which is why blocking used to be forever - there was nothing to list, so
// nothing to undo.
const blockMeta = new Map();
const MAX_BLOCKS = 500;
// "Clear chat" is one-sided: `${clientId}|${pairKey}` -> ts. Messages at or
// before it are hidden from that person only; the other side keeps the thread.
const chatClears = new Map();
// Disappearing messages, per conversation: pairKey -> { by: clientId, at }.
// While on, each new message is stamped to expire 24 hours after it is sent
// and is removed then for both people.
const disappearing = new Map();
const DISAPPEAR_MS = (process.env.NODE_ENV !== 'production' && Number(process.env.DISAPPEAR_MS)) || 24 * 60 * 60 * 1000;
// Muted conversations: clientId -> Set<otherClientId>. Messages still arrive and
// still count as unread; they just never wake a phone or play a sound. The
// other person is never told - muting is a private volume knob, not a signal.
const mutedChats = new Map();
// When someone is usually around: one bit per UTC hour, per UTC day, for the
// last two weeks (clientId -> { dayNumber: 24-bit mask }).
const activeHours = new Map();
// "Tell me when they're online": watcher -> Set of friends' clientIds.
const onlineAlerts = new Map();
const MAX_MUTED = 500;
function isMuted(ownerClientId, otherClientId) {
  const set = mutedChats.get(ownerClientId);
  return !!(set && set.has(otherClientId));
}
// Pinned friends ride on the friendship entry itself (like a private nickname),
// capped so the top of the list stays a shortlist.
const MAX_PINNED = 10;
// A friend who drops off and comes back inside this window (a reload, a tunnel,
// hopping between the call and chat pages) was never really gone: announcing
// "<name> is online" again each time turned a flaky connection into a stream of
// toasts on every friend's screen.
const FRIEND_ONLINE_QUIET_MS = Number(process.env.FRIEND_ONLINE_QUIET_MS) || 5 * 60000;
// How long an in-chat voice invite can be answered. The popup is a question in
// the moment; an answer to it minutes later is answering nobody.
const VOICE_INVITE_ANSWER_MS = 60 * 1000;
const hearts = new Map(); // pairKey ("clientIdA|clientIdB" sorted) -> Set<clientId who hearted>
const reportCooldowns = new Map(); // reporter|target -> last report timestamp

// Pairs that were matched a moment ago and are already apart again.
//
// Nothing used to stop the matcher from handing two people straight back to
// each other: skipping put both of them back in the same short queue, so the
// very next scan paired them again. On a site with a handful of people online
// that is a loop, and it is the loop behind "I keep getting disconnected
// without ever getting connected": two peers whose media path cannot be
// established (both behind symmetric NAT with no relay between them) fail the
// 20s connect watchdog, both auto-skip, and the matcher immediately reunites
// them for another 20s of "Connecting…" - forever, while the site shows plenty
// of other people online.
//
// So a parted pair is held apart for a while. Two strengths, because the two
// cases are not the same:
//  - someone skipped (or the tab closed): a soft hold, so the next match is a
//    new person, but a long wait may still fall back to them.
//  - the call never connected: a hard hold. Re-matching that pair provably
//    cannot produce a working call, so the random-match fallback must not
//    override it either.
const pairCooldowns = new Map(); // pairKey -> { until, failed }
const PAIR_COOLDOWN_MS = 60 * 1000;
// Long enough to break the loop outright, short enough that a genuine change of
// network on either side (cellular to wifi, a VPN switched off) gets another go.
const FAILED_PAIR_COOLDOWN_MS = 10 * 60 * 1000;

function notePairParted(clientIdA, clientIdB, failed) {
  if (!clientIdA || !clientIdB || clientIdA === clientIdB) return;
  const key = pairKey(clientIdA, clientIdB);
  const prev = pairCooldowns.get(key);
  const prevLive = prev && prev.until > Date.now();
  // A pair that has already failed stays "failed" for the rest of the session's
  // hold: one side later leaving voluntarily must not downgrade it.
  const isFailed = !!failed || !!(prevLive && prev.failed);
  const until = Date.now() + (isFailed ? FAILED_PAIR_COOLDOWN_MS : PAIR_COOLDOWN_MS);
  pairCooldowns.set(key, {
    until: prevLive ? Math.max(prev.until, until) : until,
    failed: isFailed,
  });
}

// `soft` false asks only about a hold the random-match fallback may not
// override - i.e. a pair whose call never connected.
function pairOnCooldown(clientIdA, clientIdB, soft) {
  const key = pairKey(clientIdA, clientIdB);
  const rec = pairCooldowns.get(key);
  if (!rec) return false;
  if (rec.until <= Date.now()) {
    pairCooldowns.delete(key);
    return false;
  }
  return soft ? true : rec.failed;
}

// In-chat voice-call invites: a /chat user invites their current text partner
// to a voice call. On accept the server mints a one-time token; both browsers
// navigate to /call?invite=<token> (which creates brand-new sockets) and
// 'voice-invite-join' pairs the two token holders there in talk mode.
const voiceInvites = new Map(); // token -> { clients: [clientIdA, clientIdB], joined: Map<clientId, socketId>, timer }
const VOICE_INVITE_TTL_MS = 2 * 60 * 1000; // plenty for two page loads; then it's dead

// How long after a skip "Undo skip" can still bring that person back.
const UNDO_SKIP_MS = 15000;

// If a search takes longer than this, the searcher's own preferences give way
// for the rest of this search: "Speaks" and "Preferred countries" are dropped
// so nobody waits forever for a language or a country.
//
// The Men/Women filter is not: it is something Plus members pay for, and
// quietly handing them whoever was around after ten seconds broke the promise.
// They keep waiting for the gender they asked for, are told so ('waiting' and
// 'search-status' carry waitingFor: 'gender'), and can drop it for this one
// search with 'widen-search' ("Match with anyone"). Avoided countries, blocks,
// mode and failed-pair holds are hard gates and never relax.
const RANDOM_FALLBACK_MS = 10000;
const waitFallbackTimers = new Map(); // socketId -> Timeout

// Per-socket search and call state on a profile, as opposed to who the person
// is and what they filter for: kept when the same socket registers again.
const SESSION_FIELDS = [
  'mode', 'queuedAt', 'searchSince', 'randomFallbackActive', 'widened', 'matchedAt', 'pairId',
  'mx', 'mPos', 'lastSkipped', 'filterMatch', 'pendingRating', 'micMuted', 'voiceInviteFrom', 'lastVoiceInviteAt',
  'playDeck', 'playQ', 'callGame',
];

// Recent partners per person (ranking penalty, see match-queue.js) and the
// real waits behind "Usually matches in about Ns".
const recentPartners = matchQueue.createRecentPartners();
const waitStats = matchQueue.createWaitStats();

// clientId -> true when the user chose to hide their online status from their
// added friends. Never affects the global online-user count.
const statusHidden = new Map();

// clientId -> false when the user turned off "Receive incoming calls", so
// friends can still message them but cannot ring them. Absent means on.
const callsOpen = new Map();

function acceptsCalls(clientId) {
  return callsOpen.get(clientId) !== false;
}

// Whether a clientId carries anything worth taking over: people, messages,
// requests, blocks, mutes, a paid plan or a linked account. Only a never-used
// (or fully expired) identity may be claimed without its token.
function identityHasState(clientId) {
  if (friends.has(clientId) || chatHistory.has(clientId) || notifications.has(clientId)
    || friendRequests.has(clientId) || sentRequests.has(clientId) || blocks.has(clientId)
    || mutedChats.has(clientId) || isPremium(clientId)) return true;
  // A streak or passport is something to lose, too.
  const engaged = store.engageGet(clientId);
  if (engaged && ((engaged.passport && engaged.passport.length) || (engaged.streak && engaged.streak.best))) return true;
  for (const acc of Object.values(store.data.accounts || {})) {
    if (acc && acc.clientId === clientId) return true;
  }
  const head = clientId + '|';
  const tail = '|' + clientId;
  for (const key of friendChats.keys()) {
    if (key.startsWith(head) || key.endsWith(tail)) return true;
  }
  return false;
}

function clearWaitFallbackTimer(socketId) {
  const timer = waitFallbackTimers.get(socketId);
  if (timer) {
    clearTimeout(timer);
    waitFallbackTimers.delete(socketId);
  }
}

// Accounts are held in memory for fast access but are also written through to
// the persistent store (Postgres/file), so a signed-in user keeps their account
// across restarts and deploys. socketAuth stays in-memory (per-connection).
const accounts = new Map(); // username (lowercase) -> { passwordHash, salt, nickname, googleId, email, google }
const socketAuth = new Map(); // socketId -> logged-in username (lowercase)
// A password change or reset ends every other session of the account,
// including sockets that are connected right now - deleting the stored tokens
// alone left an already-connected session signed in until it disconnected.
// Both clients treat a refused resume as "signed out".
function signOutOtherSockets(usernameLower, keepSocketId) {
  for (const [sid, user] of socketAuth) {
    if (user !== usernameLower || sid === keepSocketId) continue;
    socketAuth.delete(sid);
    const other = io.sockets.sockets.get(sid);
    if (other) other.emit('resume-session-result', { ok: false, reason: 'signed-out' });
  }
}
// Every sign-in path (password, Google, signup, resume, reset) goes through
// set(), so the day's signed-in user count is recorded here once.
socketAuth.set = function set(socketId, usernameLower) {
  if (usernameLower) store.recordSignedIn(usernameLower);
  const result = Map.prototype.set.call(this, socketId, usernameLower);
  // Signing in shows the account's saved display name straight away, even
  // when the socket stays on its guest profile.
  const account = usernameLower && accounts.get(usernameLower);
  const profile = profiles.get(socketId);
  const name = account && Nick.clean(account.nickname);
  if (profile && name) profile.username = name;
  // Gender and age group follow the account too (only real answers are kept).
  if (profile && account) {
    if (account.gender) profile.gender = account.gender;
    else if (profile.gender && profile.gender !== 'unspecified') { account.gender = profile.gender; persistAccount(usernameLower); }
    if (account.ageGroup) profile.ageGroup = account.ageGroup;
    else if (profile.ageGroup && profile.ageGroup !== 'unspecified') { account.ageGroup = profile.ageGroup; persistAccount(usernameLower); }
  }
  if (profile && account && account.animal) {
    // The account's saved face is only worn if this profile may wear it.
    const face = safeAccountFace(profile.clientId, account.animal);
    // A character face lives in the avatar slot; an animal in the animal slot.
    if (sanitizeAnimal(face)) profile.animal = face;
    else if (sanitizeFace(face)) { profile.animal = null; profile.avatar = face; }
    if (profile.clientId) store.noteFace(profile.clientId, faceKey(face) || '');
  } else if (profile && account && profile.animal) { account.animal = profile.animal; persistAccount(usernameLower); }
  return result;
};
const googleAccounts = new Map(); // Google "sub" id -> username (lowercase)

// --- Linking an account to the profile that holds the friends --------------
// Credentials and profile are two different things here: the account is a
// username and a password, while friends, friend chats, call history and
// premium all hang off the anonymous clientId the browser generated on its
// first visit. Signing in on a second device used to leave those behind,
// because nothing tied the two together.
//
// So the first sign-in donates this device's profile to the account, and every
// later sign-in is handed that same clientId back (with a fresh identity token,
// since the new device has never held one for it) and adopts it. The link is
// written once and never repointed - see store.setAccountClientId - so signing
// in from a fresh browser can't swap the account's real profile for an empty
// one.
// A copy of cloud settings without any face value the profile may not wear (a
// Plus face without Plus, a special face below its tier).
function withoutLockedFaces(clientId, settings) {
  if (!settings || typeof settings !== 'object') return settings;
  const out = {};
  for (const [k, v] of Object.entries(settings)) {
    if (typeof v === 'string' && (faceKey(v) || sanitizeAvatar(v))) {
      if (!clientId || !faceAllowed(clientId, v, isPremium(clientId))) continue;
    }
    out[k] = v;
  }
  return out;
}
function linkAccountProfile(usernameLower, socketId) {
  const profile = profiles.get(socketId);
  const currentClientId = profile ? profile.clientId : null;
  let linked = store.getAccountClientId(usernameLower);
  // A guest who signs up keeps the friends they made: the account adopts this
  // device's profile unless another account already owns it. Otherwise (no
  // profile, or one that belongs to someone else) the account starts fresh.
  if (!linked) {
    const adopt = currentClientId && !store.findUsernameByClientId(currentClientId);
    linked = store.setAccountClientId(usernameLower, adopt ? currentClientId : 'a_' + crypto.randomBytes(16).toString('hex'));
    if (linked && currentClientId && linked !== currentClientId) store.moveReferralClaim(currentClientId, linked);
  }
  // The account's settings travel with every sign-in, on any device.
  const settings = withoutLockedFaces(linked, store.getAccountSettings(usernameLower));
  if (!linked || linked === currentClientId) return { settings };
  return { profileClientId: linked, identityToken: signIdentity(linked), settings };
}

// Persist the live accounts Map back to the durable store.
function persistAccount(usernameLower) {
  const acc = accounts.get(usernameLower);
  if (acc) store.saveAccount(usernameLower, acc);
}

// --- Friends / notifications / call-back state - all in-memory, keyed by the
// persistent per-browser clientId so it survives reconnects (works for both
// temporary/guest users and signed-in accounts). Resets on server restart.
const clientSockets = new Map(); // clientId -> current socketId, for online lookup
// A guest's generated name, kept per clientId. 'register' is re-sent on every
// call start, animal/filter change and socket reconnect, and rolling a fresh
// name each time meant the stranger saw one name in the call and another on
// the friend request, and friends saw the guest renamed after every re-register.
const guestNames = new Map(); // clientId -> generated username (insertion-ordered, capped)
const GUEST_NAMES_MAX = 50000;
function guestNameFor(clientId) {
  let name = guestNames.get(clientId);
  if (name) { guestNames.delete(clientId); } else { name = generateUsername(); }
  guestNames.set(clientId, name);
  if (guestNames.size > GUEST_NAMES_MAX) guestNames.delete(guestNames.keys().next().value);
  return name;
}
const friends = new Map(); // clientId -> Map<friendClientId, { username, countryCode, temporary }>
const friendRequests = new Map(); // clientId -> Map<fromClientId, { username, countryCode, temporary, ts }>
// The same requests seen from the sender's side: clientId -> Map<targetClientId,
// { username, countryCode, avatar, ts }>. Kept as its own index rather than
// derived, because "have I already asked this person?" is a question the
// profile sheet asks about one person and answering it by scanning every
// recipient's inbox would walk the whole graph.
const sentRequests = new Map();

// Declined requests: `${from}>${to}` -> ts. Declining used to clear the request
// and nothing else, so the sender's button reset to "Add friend" and the same
// person could be asked again, and again - on a stranger app that is a
// harassment channel with a friendly name. For a while after a decline a new
// request is accepted quietly on the sender's side ("Pending", exactly as
// before) and never delivered. The sender is not told they were declined.
const declinedRequests = new Map();
// Voice messages between two friends are off until one asks and the other
// agrees. pairKey -> { state: 'pending' | 'on', by: requesterClientId, ts }.
// Ends with the friendship (see removeFriendPair), so a block or an unfriend
// always turns it off and a later re-add has to be agreed again.
const voiceConsent = new Map();
// 'off' | 'sent' (I asked) | 'received' (they asked me) | 'on'
function voiceStateFor(me, other) {
  const c = voiceConsent.get(pairKey(me, other));
  if (!c) return 'off';
  if (c.state === 'on') return 'on';
  return c.by === me ? 'sent' : 'received';
}
const DECLINE_HOLD_MS = 7 * 24 * 60 * 60000;

function recentlyDeclined(fromClientId, targetClientId) {
  const ts = declinedRequests.get(`${fromClientId}>${targetClientId}`);
  if (!ts) return false;
  if (Date.now() - ts < DECLINE_HOLD_MS) return true;
  declinedRequests.delete(`${fromClientId}>${targetClientId}`);
  return false;
}

function noteSentRequest(fromClientId, targetClientId, info) {
  if (!sentRequests.has(fromClientId)) sentRequests.set(fromClientId, new Map());
  sentRequests.get(fromClientId).set(targetClientId, { ...info, ts: Date.now() });
}

// Drop a request from both indexes at once - they only ever describe the same
// request from the two ends, so they have to go together.
function clearRequestPair(fromClientId, targetClientId) {
  const inbox = friendRequests.get(targetClientId);
  if (inbox) {
    inbox.delete(fromClientId);
    if (!inbox.size) friendRequests.delete(targetClientId);
  }
  const outbox = sentRequests.get(fromClientId);
  if (outbox) {
    outbox.delete(targetClientId);
    if (!outbox.size) sentRequests.delete(fromClientId);
  }
}
const notifications = new Map(); // clientId -> Array<notification>
const friendChats = new TrackedMap(); // pairKey -> Array<{ from, text, ts }>
// Edit and unsend markers per thread, so a person who was away (or has the
// thread cached) is told what changed since they last looked: pairKey ->
// Array<{ id, t: 'del'|'edit', at, text?, edited? }>. Bounded, pruned by age
// and with the thread.
const threadChanges = new Map();
const THREAD_CHANGES_MAX = 60;
const THREAD_CHANGES_TTL_MS = 30 * 24 * 3600 * 1000;
function noteThreadChange(key, entry) {
  let list = threadChanges.get(key);
  if (!list) { list = []; threadChanges.set(key, list); }
  const at = Date.now();
  // Latest word on a message wins: an unsend replaces its edits.
  for (let i = list.length - 1; i >= 0; i--) if (list[i].id === entry.id) list.splice(i, 1);
  list.push({ ...entry, at });
  while (list.length > THREAD_CHANGES_MAX) list.shift();
}
function changesSince(clientId, since) {
  const out = [];
  const floor = Number(since);
  if (!Number.isFinite(floor)) return out;
  for (const [key, list] of threadChanges) {
    const cut = key.indexOf('|');
    const a = key.slice(0, cut);
    const b = key.slice(cut + 1);
    if (a !== clientId && b !== clientId) continue;
    const other = a === clientId ? b : a;
    if (isBlockedPair(clientId, other)) continue;
    for (const c of list) if (c.at > floor) out.push({ friendClientId: other, id: c.id, type: c.t === 'del' ? 'deleted' : 'edited', text: c.text, edited: c.edited, at: c.at });
  }
  out.sort((x, y) => x.at - y.at);
  return out.slice(-200);
}
const chatHistory = new TrackedMap(); // clientId -> Array<{ clientId, username, countryCode, mode, ts }> (newest last)
// When each person was last connected: clientId -> ts. Only kept for people
// someone could be looking for (friends, recent matches) - see the sweep.
const lastSeen = new Map();

// Voice and text matches both land here, so it is sized for a session of
// skipping: ten was gone after a few minutes of "next", taking with it the one
// person worth calling back.
// Rows expire after 30 days (CHAT_HISTORY_TTL_MS); the cap only bounds how
// much one profile can hold.
const MAX_CHAT_HISTORY = 50;
const MAX_NOTIFICATIONS = 50;
// Pending requests and queued notifications older than this are dead weight:
// nobody acts on a month-old "wants to talk".
const SOCIAL_INBOX_TTL_MS = 30 * 24 * 60 * 60000;
// A friend request ("You asked" for the sender, "Waiting on you" for the
// other person) lapses after a day. It is one request, so both sides go.
const FRIEND_REQUEST_TTL_MS = 24 * 60 * 60000;

// Serialize the live social Maps back to plain JSON and persist them, so users'
// friends and their chat history ("memories") survive restarts. Debounced by
// the store, so calling it on each mutation is cheap.
// Coalesced to one write per event-loop turn: a single friend message touches
// the chat log and the inbox, and serialising the whole graph twice for it was
// pure waste.
// Now cheaper still: this only marks the graph dirty, and the store builds it
// once when its debounced write fires (or on shutdown) - see
// store.setSocialProvider.
function persistSocial() {
  store.markSocialDirty();
}

function writeSocial() {
  const friendsObj = {};
  for (const [cid, m] of friends) {
    if (m.size) friendsObj[cid] = Object.fromEntries(m);
  }
  const chatsObj = {};
  for (const [key, list] of friendChats) {
    if (list.length) chatsObj[key] = list;
  }
  const blocksObj = {};
  for (const [cid, set] of blocks) {
    if (set.size) blocksObj[cid] = Array.from(set);
  }
  const historyObj = {};
  for (const [cid, list] of chatHistory) {
    if (list.length) historyObj[cid] = list;
  }
  const mapOfMaps = (outer) => {
    const obj = {};
    for (const [cid, m] of outer) {
      if (m.size) obj[cid] = Object.fromEntries(m);
    }
    return obj;
  };
  const notifObj = {};
  for (const [cid, list] of notifications) {
    if (list.length) notifObj[cid] = list;
  }
  return {
    friends: friendsObj,
    friendChats: chatsObj,
    threadChanges: Object.fromEntries(Array.from(threadChanges).filter(([, l]) => l.length)),
    blocks: blocksObj,
    chatHistory: historyObj,
    friendRequests: mapOfMaps(friendRequests),
    sentRequests: mapOfMaps(sentRequests),
    notifications: notifObj,
    lastSeen: Object.fromEntries(lastSeen),
    blockMeta: mapOfMaps(blockMeta),
    chatClears: Object.fromEntries(chatClears),
    disappearing: Object.fromEntries(disappearing),
    declinedRequests: Object.fromEntries(declinedRequests),
    voiceConsent: Object.fromEntries(voiceConsent),
    activeHours: Object.fromEntries(activeHours),
    onlineAlerts: Object.fromEntries(Array.from(onlineAlerts, ([k, v]) => [k, Array.from(v)])),
    mutedChats: Object.fromEntries(Array.from(mutedChats).filter(([, s]) => s.size).map(([cid, s]) => [cid, Array.from(s)])),
    privacy: privacyObj(),
  };
}
store.setSocialProvider(writeSocial, { friendChats, chatHistory });

// "Appear offline" and "no incoming calls" are persisted with the graph. In
// memory only, a restart forgot them until the person next connected - and in
// that gap a hidden user's last-seen time was shown to everyone watching, and
// call-backs could be queued at someone who had turned calls off. Only the
// non-default choices are stored.
function privacyObj() {
  const out = {};
  for (const [cid, hidden] of statusHidden) {
    if (hidden) out[cid] = { hidden: true };
  }
  for (const [cid, open] of callsOpen) {
    if (open === false) out[cid] = { ...(out[cid] || {}), calls: false };
  }
  return out;
}

// Load durable accounts + social graph from the store into the in-memory Maps
// on boot, before the server starts accepting connections.
function hydrateFromStore() {
  for (const [usernameLower, acc] of Object.entries(store.data.accounts || {})) {
    accounts.set(usernameLower, {
      passwordHash: acc.passwordHash || null,
      salt: acc.salt || null,
      nickname: acc.nickname || '',
      animal: acc.animal || null,
      gender: acc.gender || null,
      ageGroup: acc.ageGroup || null,
      googleId: acc.googleId || null,
      email: acc.email || null,
      emailVerified: acc.emailVerified,
      google: acc.google || null,
    });
  }
  for (const [googleId, usernameLower] of Object.entries(store.data.googleIndex || {})) {
    googleAccounts.set(googleId, usernameLower);
  }
  // Quarantine survives a restart; entries that have run out are dropped.
  for (const [key, rec] of Object.entries(store.data.quarantine || {})) {
    if (rec && rec.until > Date.now()) quarantine.set(key, { until: rec.until, strikes: rec.strikes || 1 });
    else delete store.data.quarantine[key];
  }
  // Trust scores live directly in store.data.reputation; the match model is tiny.
  store.attachReputation();
  matchModel.load(store.data.matchModel);
  const social = store.data.social || {};
  for (const [cid, m] of Object.entries(social.friends || {})) {
    friends.set(cid, new Map(Object.entries(m)));
  }
  for (const [key, list] of Object.entries(social.friendChats || {})) {
    friendChats.set(key, Array.isArray(list) ? list : []);
  }
  for (const [key, list] of Object.entries(social.threadChanges || {})) {
    if (Array.isArray(list) && list.length) threadChanges.set(key, list.filter((c) => c && typeof c.id === 'string' && Number.isFinite(c.at)).slice(-THREAD_CHANGES_MAX));
  }
  for (const [cid, arr] of Object.entries(social.blocks || {})) {
    blocks.set(cid, new Set(arr));
  }
  for (const [cid, list] of Object.entries(social.chatHistory || {})) {
    chatHistory.set(cid, Array.isArray(list) ? list.slice(-MAX_CHAT_HISTORY) : []);
  }
  for (const [cid, m] of Object.entries(social.friendRequests || {})) {
    if (m && typeof m === 'object') friendRequests.set(cid, new Map(Object.entries(m)));
  }
  for (const [cid, m] of Object.entries(social.sentRequests || {})) {
    if (m && typeof m === 'object') sentRequests.set(cid, new Map(Object.entries(m)));
  }
  for (const [cid, list] of Object.entries(social.notifications || {})) {
    if (Array.isArray(list) && list.length) notifications.set(cid, list.slice(-MAX_NOTIFICATIONS));
  }
  for (const [cid, ts] of Object.entries(social.lastSeen || {})) {
    if (typeof ts === 'number') lastSeen.set(cid, ts);
  }
  for (const [cid, rec] of Object.entries(social.activeHours || {})) {
    if (rec && typeof rec === 'object') activeHours.set(cid, rec);
  }
  for (const [cid, arr] of Object.entries(social.onlineAlerts || {})) {
    if (Array.isArray(arr) && arr.length) onlineAlerts.set(cid, new Set(arr));
  }
  for (const [cid, m] of Object.entries(social.blockMeta || {})) {
    if (m && typeof m === 'object') blockMeta.set(cid, new Map(Object.entries(m)));
  }
  for (const [key, v] of Object.entries(social.disappearing || {})) {
    if (v && typeof v === 'object') disappearing.set(key, { by: String(v.by || ''), at: Number(v.at) || Date.now() });
  }
  for (const [key, ts] of Object.entries(social.chatClears || {})) {
    if (typeof ts === 'number') chatClears.set(key, ts);
  }
  for (const [key, c] of Object.entries(social.voiceConsent || {})) {
    if (c && (c.state === 'on' || c.state === 'pending') && typeof c.by === 'string') voiceConsent.set(key, c);
  }
  for (const [key, ts] of Object.entries(social.declinedRequests || {})) {
    if (typeof ts === 'number') declinedRequests.set(key, ts);
  }
  for (const [cid, arr] of Object.entries(social.mutedChats || {})) {
    if (Array.isArray(arr) && arr.length) mutedChats.set(cid, new Set(arr.slice(0, MAX_MUTED)));
  }
  for (const [cid, p] of Object.entries(social.privacy || {})) {
    if (!p || typeof p !== 'object') continue;
    if (p.hidden === true) statusHidden.set(cid, true);
    if (p.calls === false) callsOpen.set(cid, false);
  }
}

function isFriend(a, b) {
  const setA = friends.get(a);
  return !!(setA && setA.has(b));
}

// Record that `owner` just chatted with `partner`, keeping only the newest
// MAX_CHAT_HISTORY unique partners (most recent moved to the end).
function recordChatHistory(ownerClientId, partner) {
  if (!ownerClientId || !partner || !partner.clientId || partner.clientId === ownerClientId) return;
  let list = chatHistory.get(ownerClientId);
  if (!list) { list = []; chatHistory.set(ownerClientId, list); }
  const idx = list.findIndex((e) => e.clientId === partner.clientId);
  const prev = idx !== -1 ? list.splice(idx, 1)[0] : null;
  const row = {
    clientId: partner.clientId,
    username: partner.username,
    countryCode: partner.country,
    avatar: shownAvatar(partner),
    mode: partner.mode === 'chat' ? 'chat' : 'talk',
    ts: Date.now(),
    // Meeting the same person again is the strongest hint there is that they
    // are worth keeping, so the history remembers it.
    met: ((prev && prev.met) || (prev ? 1 : 0)) + 1,
  };
  list.push(row);
  while (list.length > MAX_CHAT_HISTORY) list.shift();
  return { row, prev };
}

// Undo one side's recordChatHistory: the row it added goes, and the row it
// replaced (same person met before) comes back as it was.
function revertChatHistory(ownerClientId, undo) {
  const list = chatHistory.get(ownerClientId);
  if (!list || !undo || !undo.row) return;
  const idx = list.indexOf(undo.row);
  if (idx === -1) return;
  list.splice(idx, 1);
  if (undo.prev) list.push(undo.prev);
  list.sort((a, b) => (a.ts || 0) - (b.ts || 0));
  if (!list.length) chatHistory.delete(ownerClientId);
}

// How long the last conversation with `otherClientId` lasted, written onto
// the owner's history row once it ends. Only this session's calls knew their
// length before, so after a reload every row read the same and a twenty-minute
// call was indistinguishable from a two-second skip.
function noteConversationLength(ownerClientId, otherClientId, seconds) {
  const list = chatHistory.get(ownerClientId);
  const entry = list && list.find((e) => e.clientId === otherClientId);
  if (!entry) return false;
  entry.durationSeconds = seconds;
  return true;
}

// A direct conversation with someone who is not a friend lives in "recent
// people" - that list is where it is opened from. Twenty more random matches
// used to push the person out of it, and with them the whole conversation:
// messages to them were silently dropped and the thread could not be loaded.
// Talking keeps the row fresh on both sides, the way a messenger's inbox does.
// Returns true when the row was missing and had to be added back, which is the
// case where the owner's list needs a fresh state-sync to show it.
function touchChatHistory(ownerClientId, otherClientId, fallback) {
  if (!ownerClientId || !otherClientId || ownerClientId === otherClientId) return false;
  if (isFriend(ownerClientId, otherClientId)) return false;
  let list = chatHistory.get(ownerClientId);
  const idx = list ? list.findIndex((e) => e.clientId === otherClientId) : -1;
  let entry = idx !== -1 ? list[idx] : null;
  if (!entry) {
    if (!fallback || !fallback.username) return false;
    entry = {
      clientId: otherClientId,
      username: fallback.username,
      countryCode: fallback.countryCode || '',
      avatar: fallback.avatar || null,
      mode: 'chat',
    };
  } else {
    list.splice(idx, 1);
  }
  if (!list) { list = []; chatHistory.set(ownerClientId, list); }
  list.push({ ...entry, ts: Date.now() });
  while (list.length > MAX_CHAT_HISTORY) list.shift();
  return idx === -1;
}

// What one person knows about another, from the freshest place that has it:
// their live profile, a friendship, a recent match, or a request.
function snapshotOf(clientId, viewerClientId) {
  const sock = getSocketByClientId(clientId);
  const live = sock ? profiles.get(sock.id) : null;
  if (live) return { username: live.username, countryCode: live.country, avatar: shownAvatar(live) };
  // Offline: the name and country come from the saved row, but the face is
  // always the current one (account / last noted face), never a stale or empty copy.
  const face = (saved) => resolveFace(clientId, null, saved || null);
  const friend = (friends.get(viewerClientId) || new Map()).get(clientId);
  if (friend) return { username: friend.username, countryCode: friend.countryCode, avatar: face(friend.avatar) };
  const past = (chatHistory.get(viewerClientId) || []).find((e) => e.clientId === clientId);
  if (past) return { username: past.username, countryCode: past.countryCode, avatar: face(past.avatar) };
  const req = (friendRequests.get(viewerClientId) || new Map()).get(clientId)
    || (sentRequests.get(viewerClientId) || new Map()).get(clientId);
  if (req) return { username: req.username, countryCode: req.countryCode, avatar: face(req.avatar) };
  return { username: '', countryCode: '', avatar: clientId ? face(null) : null };
}

// The point before which `viewer` has cleared their copy of a conversation.
function clearedAt(viewerClientId, otherClientId) {
  return chatClears.get(`${viewerClientId}|${pairKey(viewerClientId, otherClientId)}`) || 0;
}

function visibleThread(viewerClientId, otherClientId) {
  const list = friendChats.get(pairKey(viewerClientId, otherClientId)) || [];
  const cut = clearedAt(viewerClientId, otherClientId);
  const now = Date.now();
  return list.filter((m) => (!cut || m.ts > cut) && !(m.exp && m.exp <= now)
    && !(m.hiddenFor && m.hiddenFor.includes(viewerClientId)));
}

// One page of a thread, newest last. `before` (a timestamp, with the id of the
// message it belongs to, since two messages can share a millisecond) asks for
// the page that ends just under that message. Anything malformed means "no
// paging", which is the whole thread - never an error a chat could stall on.
const THREAD_PAGE_MAX = 100;
function pageThread(thread, { limit, before, beforeId } = {}) {
  const n = Number(limit);
  if (!Number.isFinite(n) || n < 1) return { messages: thread, paged: false };
  const size = Math.min(Math.floor(n), THREAD_PAGE_MAX);
  let end = thread.length;
  const cut = Number(before);
  if (Number.isFinite(cut) && before !== null && typeof before !== 'object') {
    const at = typeof beforeId === 'string' ? thread.findIndex((m) => m.id === beforeId) : -1;
    end = at !== -1 ? at : thread.filter((m) => m.ts < cut).length;
  }
  const start = Math.max(0, end - size);
  return { messages: thread.slice(start, end), paged: true, hasMore: start > 0, older: end < thread.length };
}

// What each side is told about a conversation's disappearing setting.
function disappearingFor(viewerClientId, otherClientId) {
  const d = disappearing.get(pairKey(viewerClientId, otherClientId));
  return d ? { on: true, byMe: d.by === viewerClientId, at: d.at } : { on: false };
}

// Messages past their 24 hours go, for both people, and both apps are told.
function sweepDisappearing(now = Date.now()) {
  for (const [key, list] of friendChats) {
    if (!list.some((m) => m && m.exp && m.exp <= now)) continue;
    const gone = list.filter((m) => m && m.exp && m.exp <= now);
    friendChats.set(key, list.filter((m) => !(m && m.exp && m.exp <= now)));
    const clips = gone.filter((m) => m.voice && m.voice.id).map((m) => m.voice.id);
    if (clips.length) store.deleteVoiceNotes(clips).catch(() => {});
    const cut = key.indexOf('|');
    const a = key.slice(0, cut);
    const b = key.slice(cut + 1);
    const ids = gone.map((m) => m.id).filter(Boolean);
    for (const [me, other] of [[a, b], [b, a]]) {
      // An expired message must not keep counting as unread.
      const unreadGone = removeNotificationsWhere(me, (n) => n.type === 'message' && n.fromClientId === other && ids.includes(n.msgId));
      const s = getSocketByClientId(me);
      if (s) {
        s.emit('friend-messages-expired', { friendClientId: other, ids });
        if (unreadGone) syncClientState(s, me);
      }
    }
    persistSocial();
  }
}
setInterval(() => { try { sweepDisappearing(); } catch (err) { console.error('[disappearing] sweep failed', err.message); } }, 5 * 60 * 1000).unref();

// Inbox items nobody opened in a month are not coming back for.
function sweepOldNotifications(now = Date.now()) {
  const cutoff = now - 30 * 24 * 60 * 60 * 1000;
  let dropped = 0;
  for (const [cid, list] of notifications) {
    const fresh = list.filter((n) => (n.ts || 0) >= cutoff);
    if (fresh.length === list.length) continue;
    dropped += list.length - fresh.length;
    if (fresh.length) notifications.set(cid, fresh); else notifications.delete(cid);
  }
  if (dropped) persistSocial();
  return dropped;
}
setTimeout(() => { try { sweepOldNotifications(); } catch (_) { /* ignore */ } }, 6 * 60 * 1000).unref();
setInterval(() => { try { sweepOldNotifications(); } catch (_) { /* ignore */ } }, 24 * 60 * 60 * 1000).unref();

function dropFromChatHistory(ownerClientId, otherClientId) {
  const list = chatHistory.get(ownerClientId);
  if (!list) return;
  const left = list.filter((e) => e.clientId !== otherClientId);
  if (left.length === list.length) return;
  if (left.length) chatHistory.set(ownerClientId, left); else chatHistory.delete(ownerClientId);
}

// Recent people (the call and chat history) is kept for 30 days. Forever, for
// everyone who ever visited, was 15,000 lists and ~10MB of the store by October
// 2026; one day was so short people thought their history had been lost.
const CHAT_HISTORY_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// Drop history rows older than a day, then the conversations nobody can open
// any more: one between two people who are not friends is reached only from
// their recent lists, so once it has left both lists it is unreachable (and
// can never be sent to again without a new match). A pending friend request
// between them keeps it. Returns true when anything was removed.
function pruneChatHistory(now = Date.now()) {
  let changed = false;
  for (const [cid, list] of chatHistory) {
    const fresh = list.filter((e) => now - (e.ts || 0) <= CHAT_HISTORY_TTL_MS);
    if (fresh.length === list.length) continue;
    changed = true;
    if (fresh.length) chatHistory.set(cid, fresh); else chatHistory.delete(cid);
  }
  const inHistory = (owner, other) => (chatHistory.get(owner) || []).some((e) => e.clientId === other);
  const requested = (to, from) => !!(friendRequests.get(to) && friendRequests.get(to).has(from));
  for (const [key, list] of friendChats) {
    const cut = key.indexOf('|');
    const a = key.slice(0, cut);
    const b = key.slice(cut + 1);
    if (isFriend(a, b) || isFriend(b, a)) continue;
    if (inHistory(a, b) || inHistory(b, a)) continue;
    if (requested(a, b) || requested(b, a)) continue;
    friendChats.delete(key);
    threadChanges.delete(key);
    const clips = list.filter((m) => m && m.voice && m.voice.id).map((m) => m.voice.id);
    if (clips.length) store.deleteVoiceNotes(clips).catch(() => {});
    changed = true;
  }
  return changed;
}

// One-time clean-up at boot for the shorter free list (spec section 8): anyone
// without Plus who is stored wearing a Plus face - account record, last noted
// face, or the face copied into other people's friend and history rows - is
// switched to a free face of the same kind. The chosen Plus face is remembered
// (plusFaces) so it returns with Plus. Idempotent: a second run changes nothing.
function migratePlusFaces() {
  let changed = false;
  const lockedPlus = (cid, key) => {
    if (!key || !isPlusFace(key) || isPremium(cid)) return false;
    const look = store.plusLook(cid);
    return !(look && (!look.face || look.face === key));
  };
  const remember = (cid, key) => {
    if (!store.data.plusFaces[cid]) store.data.plusFaces[cid] = { face: key, free: freeFaceOf(key) };
  };
  const slot = (free) => (free.startsWith('a:') ? free.slice(2) : free);
  for (const [usernameLower, rec] of Object.entries(store.data.accounts || {})) {
    const cid = rec.clientId;
    // Cloud settings may carry the face too (a client-defined key such as animal / avatar).
    const cloud = store.data.accountSettings && store.data.accountSettings[usernameLower];
    if (cid && cloud) {
      for (const k of ['animal', 'avatar', 'face']) {
        const ck = typeof cloud[k] === 'string' ? faceKey(cloud[k]) : null;
        if (lockedPlus(cid, ck)) { cloud[k] = cloud[k].startsWith('a:') ? freeFaceOf(ck) : (cloud[k].startsWith('c:') ? freeFaceOf(ck) : slot(freeFaceOf(ck))); changed = true; }
      }
    }
    const key = faceKey(rec.animal);
    if (!cid || !lockedPlus(cid, key)) continue;
    const free = freeFaceOf(key);
    remember(cid, key);
    const acc = accounts.get(usernameLower);
    if (acc) acc.animal = slot(free);
    rec.animal = slot(free);
    persistAccount(usernameLower);
    store.noteFace(cid, free);
    changed = true;
  }
  for (const [cid, face] of Object.entries(store.data.heldFace || {})) {
    const key = faceKey(face);
    if (!lockedPlus(cid, key)) continue;
    remember(cid, key);
    store.noteFace(cid, freeFaceOf(key));
    changed = true;
  }
  const fix = (cid, entry) => {
    const key = entry && faceKey(entry.avatar);
    if (!lockedPlus(cid, key)) return;
    entry.avatar = freeFaceOf(key);
    changed = true;
  };
  for (const m of friends.values()) for (const [fid, entry] of m) fix(fid, entry);
  for (const list of chatHistory.values()) for (const e of list) fix(e && e.clientId, e);
  for (const m of friendRequests.values()) for (const [fid, entry] of m) fix(fid, entry);
  for (const m of sentRequests.values()) for (const [fid, entry] of m) fix(fid, entry);
  if (changed) store.save();
  return changed;
}

// Both sides of a fresh pairing remember each other - whether it was a random
// match, an accepted call-back or an in-chat voice invite - so either can
// message, call back, add or report the other afterwards.
function rememberPairing(sockA, profA, sockB, profB) {
  const undoA = recordChatHistory(profA.clientId, profB);
  const undoB = recordChatHistory(profB.clientId, profA);
  // Kept for a moment so a Cancel that crossed this pairing on the wire can
  // take it back (see undoCancelledPairing).
  const pairUndo = { at: Date.now(), a: profA.clientId, b: profB.clientId, undoA, undoB };
  profA.pairUndo = pairUndo;
  profB.pairUndo = pairUndo;
  persistSocial();
  syncClientState(sockA, profA.clientId);
  syncClientState(sockB, profB.clientId);
}

// Re-send state to everyone whose lists show this person - their friends and
// anyone with them among recent matches - so a green dot flips live.
//
// Coalesced: presence changes come in bursts (a deploy reconnects everyone, a
// mobile network drops a whole region), and each one used to rebuild and send
// every watcher's full state on the spot. A person watched by twenty others
// going offline and back cost forty full syncs; three hundred reconnecting at
// once stalled the event loop that also relays every live call's signalling.
// A watcher touched several times inside the window gets one sync.
const PRESENCE_SYNC_MS = 40;
const presenceDirty = new Set();
let presenceTimer = null;
function schedulePresenceSync(clientId) {
  presenceDirty.add(clientId);
  if (presenceTimer) return;
  presenceTimer = setTimeout(() => {
    presenceTimer = null;
    const due = Array.from(presenceDirty);
    presenceDirty.clear();
    for (const cid of due) {
      const sock = getSocketByClientId(cid);
      if (sock) syncClientState(sock, cid);
    }
  }, PRESENCE_SYNC_MS);
}

function resyncWatchers(clientId) {
  const seen = new Set();
  for (const [fid] of friends.get(clientId) || new Map()) {
    seen.add(fid);
    if (clientSockets.has(fid)) schedulePresenceSync(fid);
  }
  // Only someone connected right now can be shown anything, so walk the
  // online set rather than every history list ever stored: the latter is every
  // user who has ever matched, and this runs on each connect and disconnect.
  for (const otherId of clientSockets.keys()) {
    if (otherId === clientId || seen.has(otherId)) continue;
    const list = chatHistory.get(otherId);
    if (!list || !list.some((e) => e.clientId === clientId)) continue;
    schedulePresenceSync(otherId);
  }
}

// The newest stored message between two people, trimmed to what a list row
// needs to show - so a friend list reads like an inbox, not a phone book.
function lastMessageBetween(me, other) {
  const list = friendChats.get(pairKey(me, other));
  let m = list && list[list.length - 1];
  // A message deleted "for me" is not the preview either.
  for (let i = list ? list.length - 1 : -1; i >= 0 && m && m.hiddenFor && m.hiddenFor.includes(me); i--) m = list[i - 1];
  if (!m || m.ts <= clearedAt(me, other)) return null;
  return {
    id: m.id,
    mine: m.from === me,
    text: m.text ? m.text.slice(0, 80) : '',
    gif: !!m.gif,
    voice: !!m.voice,
    ts: m.ts,
    seen: !!m.seen,
    // Seen implies delivered; the list and the thread read the same flags.
    delivered: !!(m.delivered || m.seen),
  };
}

// Presence as friends see it: live, or when they were last here. Someone who
// hides their status shows neither.
function markActive(clientId, now = Date.now()) {
  if (!clientId || statusHidden.get(clientId)) return;
  const day = Math.floor(now / 864e5);
  const bit = 1 << new Date(now).getUTCHours();
  let rec = activeHours.get(clientId);
  if (!rec) { rec = {}; activeHours.set(clientId, rec); }
  const before = rec[day] || 0;
  if (before & bit) return;
  rec[day] = before | bit;
  for (const k of Object.keys(rec)) if (day - Number(k) > 14) delete rec[k];
  persistSocial();
}
// The hours (UTC) someone is usually online, as { from, to } with to exclusive,
// or null when there is too little to go on or they are around all day.
function usualHours(clientId) {
  if (statusHidden.get(clientId)) return null;
  const rec = activeHours.get(clientId);
  const days = rec ? Object.values(rec) : [];
  if (days.length < 3) return null;
  const counts = new Array(24).fill(0);
  for (const mask of days) for (let h = 0; h < 24; h++) if (mask & (1 << h)) counts[h]++;
  const need = Math.max(2, Math.ceil(days.length * 0.4));
  const on = counts.map((c) => c >= need);
  if (on.every(Boolean) || !on.some(Boolean)) return null;
  // Longest run of usual hours, wrapping past midnight.
  let best = { from: 0, len: 0 };
  for (let start = 0; start < 24; start++) {
    if (!on[start] || on[(start + 23) % 24]) continue;
    let len = 0;
    while (len < 24 && on[(start + len) % 24]) len++;
    if (len > best.len) best = { from: start, len };
  }
  if (!best.len || best.len > 16) return null;
  return { from: best.from, to: (best.from + best.len) % 24 };
}
setInterval(() => { for (const cid of clientSockets.keys()) markActive(cid); }, 10 * 60000).unref();

function presenceOf(clientId) {
  if (statusHidden.get(clientId)) return { online: false, lastSeen: null };
  if (clientSockets.has(clientId)) return { online: true, lastSeen: null };
  return { online: false, lastSeen: lastSeen.get(clientId) || null };
}

// True if `b` appears in `a`'s recent chat history (either direction) - used to
// let someone message a past partner back even though they never became friends.
function hasChatHistory(a, b) {
  const la = chatHistory.get(a);
  if (la && la.some((e) => e.clientId === b)) return true;
  const lb = chatHistory.get(b);
  return !!(lb && lb.some((e) => e.clientId === a));
}

function addFriendPair(clientIdA, infoA, clientIdB, infoB) {
  if (!friends.has(clientIdA)) friends.set(clientIdA, new Map());
  if (!friends.has(clientIdB)) friends.set(clientIdB, new Map());
  friends.get(clientIdA).set(clientIdB, infoB);
  friends.get(clientIdB).set(clientIdA, infoA);
  // A friendship answers every request between the two, in either direction.
  // Clearing only the one that was accepted left the other side's own ask
  // behind, so a friend's profile could still read "Pending".
  clearRequestPair(clientIdA, clientIdB);
  clearRequestPair(clientIdB, clientIdA);
  declinedRequests.delete(`${clientIdA}>${clientIdB}`);
  declinedRequests.delete(`${clientIdB}>${clientIdA}`);
  removeNotificationsWhere(clientIdA, (n) => n.type === 'friend_request' && n.fromClientId === clientIdB);
  removeNotificationsWhere(clientIdB, (n) => n.type === 'friend_request' && n.fromClientId === clientIdA);
  persistSocial();
}

// Forget one profile everywhere the live social graph holds it: both sides of
// every friendship, requests, inbox, blocks, history and every friend thread
// (with its voice clips). The store persists the result via persistSocial().
function purgeSocialState(clientId) {
  const has = (key) => String(key).split(/[|>]/).includes(clientId);
  for (const [fid] of friends.get(clientId) || new Map()) {
    removeFriendPair(clientId, fid);
    const fs = getSocketByClientId(fid);
    if (fs) syncClientState(fs, fid);
  }
  for (const m of [friends, friendRequests, sentRequests, notifications, chatHistory, blocks, blockMeta,
    lastSeen, mutedChats, onlineAlerts, activeHours, statusHidden, callsOpen]) m.delete(clientId);
  // Other people's maps that point at this profile.
  for (const m of [friends, friendRequests, sentRequests, blockMeta]) {
    for (const inner of m.values()) inner.delete(clientId);
  }
  for (const m of [blocks, mutedChats, onlineAlerts]) {
    for (const set of m.values()) set.delete(clientId);
  }
  for (const [cid, list] of notifications) {
    const next = list.filter((n) => n && n.fromClientId !== clientId);
    if (next.length) notifications.set(cid, next); else notifications.delete(cid);
  }
  for (const [cid, list] of chatHistory) {
    if (list.some((h) => h && h.clientId === clientId)) chatHistory.set(cid, list.filter((h) => !(h && h.clientId === clientId)));
  }
  const clips = [];
  for (const [key, list] of Array.from(friendChats)) {
    if (!has(key)) continue;
    for (const m of list) if (m && m.voice && m.voice.id) clips.push(m.voice.id);
    friendChats.delete(key);
    threadChanges.delete(key);
  }
  if (clips.length) store.deleteVoiceNotes(clips).catch(() => {});
  for (const m of [chatClears, disappearing, voiceConsent, hearts, declinedRequests]) {
    for (const key of Array.from(m.keys())) if (has(key)) m.delete(key);
  }
  persistSocial();
}

function removeFriendPair(clientIdA, clientIdB) {
  const a = friends.get(clientIdA);
  if (a) a.delete(clientIdB);
  const b = friends.get(clientIdB);
  if (b) b.delete(clientIdA);
  voiceConsent.delete(pairKey(clientIdA, clientIdB));
  persistSocial();
}

function getSocketByClientId(clientId) {
  const socketId = clientSockets.get(clientId);
  return socketId ? io.sockets.sockets.get(socketId) : null;
}

// What a web push says for each in-app notification type. Deliberately no
// message text: an anonymous chat product's notifications land on lock screens
// in front of other people, and "Ana: <the actual message>" is not something to
// put there. Returning null means "worth queueing in-app, not worth waking a
// phone for".
function pushCopyFor(notif) {
  switch (notif.type) {
    case 'message':
      // Each lands where the tap meant to go: the conversation itself, or the
      // request waiting for an answer - not a panel to hunt through.
      return {
        topic: `msg:${notif.fromClientId}`, title: `${notif.username} messaged you`, body: 'Open TalkLive to read it.',
        url: `/?open=chat&with=${encodeURIComponent(notif.fromClientId)}`, kind: 'message',
        // Android app only (web push never carries the text): the app builds
        // its own notification from this, with the preview and a Reply action.
        data: {
          kind: 'message',
          fromClientId: notif.fromClientId,
          fromName: String(notif.username || '').slice(0, 60),
          preview: notif.media === 'gif' ? 'GIF' : notif.media === 'voice' ? 'Voice message' : String(notif.text || '').slice(0, 120),
          media: notif.media || '',
          msgId: String(notif.msgId || ''),
          ts: String(notif.ts || Date.now()),
        },
      };
    case 'friend_request':
      return { topic: `req:${notif.fromClientId}`, title: `${notif.username} wants to be friends`, body: 'Tap to accept or decline.', url: '/?open=requests', kind: 'social' };
    case 'friend_accepted':
      return { topic: `acc:${notif.byClientId}`, title: `${notif.username} accepted your friend request`, body: 'Say hello - you can message them any time.', url: `/?open=chat&with=${encodeURIComponent(notif.byClientId)}`, kind: 'social' };
    case 'call_back_request':
      return { topic: `call:${notif.fromClientId}`, title: `${notif.username} wants to talk`, body: 'They asked you to call back.', url: '/?open=requests', kind: 'call' };
    case 'post_reply':
      return { topic: `post:${notif.postId}`, title: 'TalkLive replied to your comment', body: 'Tap to read it.', url: `/?open=post&id=${encodeURIComponent(notif.postId)}`, kind: 'social' };
    default:
      return null;
  }
}

// How much two people actually talk: stored messages, plus time spent on calls
// and times met. Pinning someone is the owner saying it outright.
function talkScore(ownerClientId, otherClientId, info) {
  const chat = friendChats.get(pairKey(ownerClientId, otherClientId));
  let score = chat ? chat.length : 0;
  const hist = chatHistory.get(ownerClientId);
  const entry = hist && hist.find((e) => e.clientId === otherClientId);
  if (entry) score += Math.round((entry.durationSeconds || 0) / 30) + (entry.met || 0) * 2;
  if (info && info.pinned) score += 1000;
  return score;
}

// "Your closest friends" for online alerts: the few people this owner talks to
// most. Everyone else coming online stays an in-app dot, never a phone buzz.
const TOP_CONTACTS = 3;
function isTopContact(ownerClientId, otherClientId) {
  const mine = friends.get(ownerClientId);
  if (!mine || !mine.has(otherClientId)) return false;
  const target = talkScore(ownerClientId, otherClientId, mine.get(otherClientId));
  if (target <= 0) return false;
  let ahead = 0;
  for (const [fid, info] of mine) {
    if (fid === otherClientId) continue;
    if (talkScore(ownerClientId, fid, info) > target && ++ahead >= TOP_CONTACTS) return false;
  }
  return true;
}

// At most one "<name> is online" push per pair in this window: someone whose
// connection comes and goes all evening is still one alert.
const ONLINE_PUSH_COOLDOWN_MS = 3 * 60 * 60 * 1000;
const onlinePushSent = new Map(); // `${owner}>${other}` -> ts
setInterval(() => {
  const cutoff = Date.now() - ONLINE_PUSH_COOLDOWN_MS;
  for (const [key, ts] of onlinePushSent) if (ts < cutoff) onlinePushSent.delete(key);
}, 60 * 60000).unref();

function pushTopContactOnline(clientId, username) {
  for (const [fid] of friends.get(clientId) || new Map()) {
    // A friend looking at the tab already got the in-app toast.
    const sock = getSocketByClientId(fid);
    const prof = sock && profiles.get(sock.id);
    if (prof && !prof.hidden) continue;
    if (isMuted(fid, clientId) || isBlockedPair(fid, clientId)) continue;
    // Only friends who asked to be told (the bell on a friend).
    const wants = onlineAlerts.get(fid);
    if (!wants || !wants.has(clientId)) continue;
    const key = `${fid}>${clientId}`;
    if (Date.now() - (onlinePushSent.get(key) || 0) < ONLINE_PUSH_COOLDOWN_MS) continue;
    onlinePushSent.set(key, Date.now());
    push.send(fid, {
      topic: `online:${clientId}`,
      title: `${username} is online`,
      body: 'Tap to say hi or give them a call.',
      url: `/?open=chat&with=${encodeURIComponent(clientId)}`,
      kind: 'social',
    }).catch(() => {});
  }
}

function pushNotification(clientId, notif) {
  if (!notifications.has(clientId)) notifications.set(clientId, []);
  const list = notifications.get(clientId);
  const full = { id: crypto.randomUUID(), ts: Date.now(), ...notif };
  list.push(full);
  // Over the cap, drop the oldest unread-message marker first. Evicting purely
  // by age let one chatty friend push a pending friend request or call-back
  // out of the inbox before it was ever seen - and a message marker only
  // drives a badge count, while the chat itself is stored separately.
  while (list.length > MAX_NOTIFICATIONS) {
    const idx = list.findIndex((n) => n.type === 'message');
    list.splice(idx === -1 ? 0 : idx, 1);
  }
  persistSocial();
  const targetSocket = getSocketByClientId(clientId);
  if (targetSocket) {
    targetSocket.emit('notification', full);
    // Someone looking at the tab has already been told. Sending a system
    // notification on top of the in-app one is the fastest way to get push
    // permission revoked. But a tab in the background (another tab in front,
    // the phone locked, the app switched away from) keeps its socket for a
    // long while, and treating that as "looking" meant a message sent then
    // reached nobody: no push because the socket was up, and nobody watching
    // the socket.
    const targetProfile = profiles.get(targetSocket.id);
    if (!targetProfile || !targetProfile.hidden) return full;
  }
  // A muted conversation still lands in the inbox and the unread count; it
  // just never wakes a phone.
  if (full.type === 'message' && isMuted(clientId, full.fromClientId)) return full;
  const copy = pushCopyFor(full);
  // Fire and forget: a slow push service must never hold up the sender's
  // socket handler. Failures are logged inside push.send.
  if (copy) push.send(clientId, copy).catch(() => {});
  return full;
}

function removeNotification(clientId, notificationId) {
  const list = notifications.get(clientId);
  if (!list) return;
  const idx = list.findIndex((n) => n.id === notificationId);
  if (idx !== -1) {
    list.splice(idx, 1);
    persistSocial();
  }
}

// Remove every notification in clientId's inbox that matches `pred`. Returns
// whether anything went, so callers know whether a re-sync is worth sending.
function removeNotificationsWhere(clientId, pred) {
  const list = notifications.get(clientId);
  if (!list) return false;
  const remaining = list.filter((n) => !pred(n));
  if (remaining.length === list.length) return false;
  if (remaining.length) notifications.set(clientId, remaining);
  else notifications.delete(clientId);
  persistSocial();
  return true;
}

// Who the notification is about, whichever field the type carries it in.
function notifSubject(n) {
  return n.fromClientId || n.byClientId || null;
}

// Two people with any standing connection: friends, or a recent random match
// on either side's history. The bar for anything addressed by clientId alone
// (call-backs, direct chat) - without it, a clientId seen once is enough to
// ring or message someone forever.
function knowsEachOther(a, b) {
  return isFriend(a, b) || hasChatHistory(a, b) || friendChats.has(pairKey(a, b));
}

function hasPendingRequest(from, to) {
  return (sentRequests.get(from) || new Map()).has(to)
    || (friendRequests.get(to) || new Map()).has(from);
}

// Who may open a direct thread: anyone met, plus either end of a pending
// friend request (someone added by friend ID has not been met yet).
function canOpenThread(a, b) {
  return knowsEachOther(a, b) || hasPendingRequest(a, b) || hasPendingRequest(b, a);
}

// Whether `me` may send a direct message to `other` right now:
//   open    - friends, no limit
//   accept  - they asked to be friends; accept to reply
//   request - send a friend request first
//   one     - request sent: one message allowed until they accept
//   waiting - that one message is sent; wait for them to accept
// The one message is "one unanswered message": the thread ending on this
// user's own message sent since the request uses it up. One that predates
// the current request does not, unless the request is held after a decline -
// otherwise cancel-and-ask-again would buy a fresh message each time.
function dmGate(me, other) {
  if (isFriend(me, other)) return 'open';
  if ((friendRequests.get(me) || new Map()).has(other)) return 'accept';
  const req = (sentRequests.get(me) || new Map()).get(other);
  if (!req) return 'request';
  const list = friendChats.get(pairKey(me, other)) || [];
  const last = list[list.length - 1];
  if (!last || last.from !== me) return 'one';
  if (req.held) return 'waiting';
  return last.ts >= (req.ts || 0) ? 'waiting' : 'one';
}

// Per-client sliding budget for social actions that reach another person
// (friend requests, call-backs, direct messages). Keyed by clientId rather
// than socket so reconnecting does not reset it.
const socialRate = new Map(); // `${action}|${clientId}` -> { start, n }
function socialRateOk(action, clientId, max, windowMs) {
  const key = `${action}|${clientId}`;
  const now = Date.now();
  let rl = socialRate.get(key);
  if (!rl || now - rl.start > windowMs) { rl = { start: now, n: 0, windowMs }; socialRate.set(key, rl); }
  return ++rl.n <= max;
}

// Call-back asks that are still waiting for an answer: target -> Map<from, ts>.
// 'call-back-respond' only pairs two people when the one being paired actually
// asked for it - otherwise any client could name any online clientId and be
// force-connected to them, dropping whatever call they were in.
const pendingCallBacks = new Map();
const CALL_BACK_TTL_MS = SOCIAL_INBOX_TTL_MS;

function notePendingCallBack(fromClientId, targetClientId) {
  if (!pendingCallBacks.has(targetClientId)) pendingCallBacks.set(targetClientId, new Map());
  pendingCallBacks.get(targetClientId).set(fromClientId, Date.now());
}

// Returns when the ask was made, or 0 when there is none (or it expired).
function takePendingCallBack(fromClientId, targetClientId) {
  const m = pendingCallBacks.get(targetClientId);
  const ts = m && m.get(fromClientId);
  if (!ts) return 0;
  m.delete(fromClientId);
  if (!m.size) pendingCallBacks.delete(targetClientId);
  return Date.now() - ts < CALL_BACK_TTL_MS ? ts : 0;
}

// An ask the caller is still ringing out on. The client gives up after 45s;
// anything older was queued for later and the caller has since moved on.
// Overridable so an end-to-end test need not wait a minute; production never sets it.
// How long after sending a direct message its author can still edit it.
const FRIEND_EDIT_WINDOW_MS = 15 * 60 * 1000;

const CALL_BACK_LIVE_MS = Number(process.env.CALL_BACK_LIVE_MS) || 60 * 1000;

// Whether this socket's page can take a voice call right now. /chat is text
// only: it ignores voice matches and has no call-back banner, so ringing or
// force-pairing it left the other person on "Connecting…" until the watchdog
// gave up and held the pair apart as a failed connection.
function canTakeCall(profile) {
  return !!profile && profile.surface !== 'chat';
}

// Whether a socket can at least ring for a direct call: the voice page, or a
// /chat page that answers by moving to the voice page.
function canRing(profile) {
  return canTakeCall(profile) || (!!profile && profile.ringable === true);
}

// Keep the name, avatar and country friends see for this person current. The
// friend entry is a snapshot taken when the friendship began, so a later
// nickname change or new avatar never reached anyone's list. The private
// label a friend gave them (`nickname`) is theirs and is left alone.
function refreshFriendSnapshots(clientId, profile) {
  if (!profile) return;
  let changed = false;
  for (const [fid] of friends.get(clientId) || new Map()) {
    const entry = (friends.get(fid) || new Map()).get(clientId);
    if (!entry) continue;
    if (profile.username && entry.username !== profile.username) { entry.username = profile.username; changed = true; }
    const avatar = shownAvatar(profile);
    if (avatar && entry.avatar !== avatar) { entry.avatar = avatar; changed = true; }
    if (profile.country && profile.country !== 'XX' && entry.countryCode !== profile.country) { entry.countryCode = profile.country; changed = true; }
  }
  if (changed) persistSocial();
}

// A row saved while someone's country was unknown picks it up once known.
function liveCountryFor(clientId, saved) {
  if (saved && saved !== 'XX') return saved;
  const sock = getSocketByClientId(clientId);
  const profile = sock ? profiles.get(sock.id) : null;
  return (profile && profile.country) || saved || 'XX';
}

function liveAvatarFor(clientId, fallback) {
  const sock = getSocketByClientId(clientId);
  const profile = sock ? profiles.get(sock.id) : null;
  const live = profile ? (profile.avatar || (profile.animal ? `a:${profile.animal}` : null)) : null;
  return resolveFace(clientId, live, fallback || null);
}

// Stories (server/stories.js): friends see each other's for 24 hours.
const stories = createStories({
  store,
  cleanGif,
  friendIdsOf: (cid) => Array.from((friends.get(cid) || new Map()).keys()),
  isBlockedPair: (a, b) => isBlockedPair(a, b),
  checkText: (cid, text) => {
    if (containsLink(text)) return 'Links are not allowed in stories.';
    if (UNSAFE_RE.test(text)) return 'That story is not allowed.';
    const spam = chatSpam(cid, text, { rate: false });
    return spam ? 'That story is not allowed.' : null;
  },
});
function storiesFeed(viewer) {
  const mine = friends.get(viewer) || new Map();
  return stories.feed(viewer, {
    faceOf: (cid, saved) => liveAvatarFor(cid, saved),
    nameOf: (cid) => {
      const f = mine.get(cid);
      return f ? (f.nickname || f.username || null) : null;
    },
  });
}
// A friend posted or removed a story: their friends who are online refresh the row.
function notifyStoryFriends(clientId) {
  for (const fid of (friends.get(clientId) || new Map()).keys()) {
    if (isBlockedPair(clientId, fid)) continue;
    const s = getSocketByClientId(fid);
    if (s) s.emit('stories-changed', { clientId });
  }
  const own = getSocketByClientId(clientId);
  if (own) own.emit('stories-changed', { clientId });
}
setInterval(() => { try { stories.prune(); } catch { /* next time */ } }, 30 * 60000).unref();

const FREE_HISTORY = 3;
function syncClientState(socket, clientId) {
  const friendList = Array.from((friends.get(clientId) || new Map()).entries()).map(([fid, info]) => ({
    clientId: fid,
    ...info,
    friendId: publicIdOf(fid),
    avatar: liveAvatarFor(fid, info.avatar),
    // Friends who hid their status always appear offline to friends - this
    // only masks the per-friend indicator, never the global online count.
    ...presenceOf(fid),
    last: lastMessageBetween(clientId, fid),
    premium: isPremium(fid),
    ring: hasRing(fid),
    usual: usualHours(fid),
    alert: !!(onlineAlerts.get(clientId) && onlineAlerts.get(clientId).has(fid)),
    ...profileExtras(fid),
    // Seconds a message lasts in this chat, 0 when disappearing messages are off.
    disappearing: disappearingSeconds(clientId, fid),
  }));
  const requestList = Array.from((friendRequests.get(clientId) || new Map()).entries()).map(([fid, info]) => ({
    clientId: fid,
    ...info,
    friendId: publicIdOf(fid),
    dm: 'accept',
    premium: isPremium(fid),
    ...profileExtras(fid),
  }));
  // Recent random-chat partners (newest first), each carrying a live online
  // flag so the history panel can show who's around to message back right now.
  // Free profiles see their last 3 people; Plus sees the whole history.
  const fullHistory = Array.from(chatHistory.get(clientId) || []).slice().reverse();
  const historyLimit = isPremium(clientId) ? fullHistory.length : FREE_HISTORY;
  const historyList = fullHistory
    .slice(0, historyLimit)
    .map((e) => ({
      clientId: e.clientId,
      username: e.username,
      countryCode: liveCountryFor(e.clientId, e.countryCode),
      avatar: liveAvatarFor(e.clientId, e.avatar),
      mode: e.mode || 'chat',
      ts: e.ts,
      friendId: publicIdOf(e.clientId),
      met: e.met || 1,
      durationSeconds: e.durationSeconds || 0,
      ...presenceOf(e.clientId),
      last: lastMessageBetween(clientId, e.clientId),
      dm: dmGate(clientId, e.clientId),
      premium: isPremium(e.clientId),
      ...profileExtras(e.clientId),
    }));
  // Who this user has asked and not heard back from, so a profile can say
  // "Pending" instead of offering to send the same request twice.
  const sentList = Array.from((sentRequests.get(clientId) || new Map()).entries()).map(([fid, info]) => {
    const { held, ...rest } = info;
    return { clientId: fid, ...rest, friendId: publicIdOf(fid), online: clientSockets.has(fid) && !statusHidden.get(fid), dm: dmGate(clientId, fid), ...profileExtras(fid) };
  });
  // Only the people this user blocked - never who blocked them, which would
  // tell a blocked person exactly who shut them out.
  const metaMap = blockMeta.get(clientId) || new Map();
  const blockedList = Array.from(blocks.get(clientId) || [])
    // The kept friendship stays server-side: it holds the other person's own
    // copy of this one, private nickname included.
    .map((bid) => {
      const { friendship, ...shown } = metaMap.get(bid) || {};
      return { clientId: bid, ...shown, wasFriend: !!friendship };
    })
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));
  // An unread marker only means something while the conversation can still be
  // opened from the Friends or History list. Markers from someone who dropped
  // out of both (unfriended, aged out of history, blocked) counted in the
  // badge forever, with nothing on screen that could clear them.
  const ownHistory = chatHistory.get(clientId) || [];
  // The same goes for a marker whose message is gone - unsent, cleared away,
  // expired, or pushed out of the 200 a chat keeps. The count has to be what
  // the thread can show, or the badge says 3 and the chat holds nothing new.
  const liveIds = new Map(); // sender -> Set of message ids still in view
  const stillThere = (n) => {
    if (!n.msgId) return true; // markers from before ids were recorded
    let ids = liveIds.get(n.fromClientId);
    if (!ids) {
      ids = new Set(visibleThread(clientId, n.fromClientId).map((m) => m.id));
      liveIds.set(n.fromClientId, ids);
    }
    return ids.has(n.msgId);
  };
  removeNotificationsWhere(clientId, (n) => n.type === 'message' && (
    !n.fromClientId
    || isBlockedPair(clientId, n.fromClientId)
    || (!isFriend(clientId, n.fromClientId) && !ownHistory.some((e) => e.clientId === n.fromClientId))
    || !stillThere(n)
  ));
  socket.emit('state-sync', {
    friends: friendList,
    friendRequests: requestList,
    sentRequests: sentList,
    notifications: notifications.get(clientId) || [],
    chatHistory: historyList,
    // How many older people are kept but only shown with Plus.
    historyHidden: Math.max(0, fullHistory.length - historyList.length),
    blocked: blockedList,
    muted: Array.from(mutedChats.get(clientId) || []),
    // The person's own talk-time badges and effective cover.
    ...ownExtras(clientId),
  });
}

function pairKey(a, b) {
  return [a, b].sort().join('|');
}

// Links to other websites are not allowed in chat - protocols, www-prefixed
// hosts, bare domains with a TLD, or "example dot com" style obfuscation.
// Links to social and messaging profiles (Instagram, WhatsApp, Snapchat...)
// are the exception: people may move to them (public/social-links.js).
const LINK_RE = new RegExp(
  '(?:[a-z][a-z0-9+.-]*:\\/\\/)' // any protocol://
  + '|(?:\\bwww\\.)'
  // name.tld, but only real web endings: "asadsyed.director" or "asad.123"
  // is a username, "google.com" and "site.pk" are links.
  + '|(?:\\b[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.(?:com|net|org|io|co|me|app|gg|ly|xyz|info|biz|tv|live|site|online|link|store|shop|club|top|vip|pro|dev|ai|to|cc|ws|fm|us|uk|ca|au|in|pk|ru|de|fr|br|es|it|nl|jp|cn|kr|tr|id|ph|ng|za|mx|ar|eu|bd|ae|sa|asia|mobi|page|click|lol|fun|icu|cyou|world|today|life|space|website|tech|news|blog|art|xxx|porn|sex|cam|chat|social|tk|ml|ga|cf|gq|ir|ua|pl|vn|th|my|sg|nz|ch|se|no|dk|be|at|gr|pt|ro|cz|hu|il|eg|ke|gh|lk|np|af|iq)(?:\\/|\\b))'
  + '|(?:\\b\\w+\\s*[(\\[{]?\\s*dot\\s*[)\\]}]?\\s*(?:com|net|org|io|gg|me|ly|co|xyz|site|online|app|tv|link|live|pk|ru|info|biz|store|shop)\\b)'
  // Any name.word followed by a path ("shop.anything/abc") is a link whatever the ending.
  + '|(?:\\b[a-z0-9-]+\\.[a-z]{2,}\\/\\S)'
  // A bare IP address.
  + '|(?:\\b\\d{1,3}(?:\\.\\d{1,3}){3}\\b)'
  // Dots in disguise: "google . com", "google[.]com", "google(.)com", "google。com".
  + '|(?:\\b[a-z0-9-]+\\s*(?:\\s\\.\\s|\\[\\.\\]|\\(\\.\\)|\\{\\.\\}|[\\u3002\\uff0e\\u2024\\u00b7])\\s*(?:com|net|org|io|app|gg|ly|xyz|info|biz|tv|site|online|link|store|shop|pk|ru|uk|de|fr|br|xxx|me)\\b)',
  'i'
);
// TalkLive's own site and email addresses are the one exception.
const OWN_LINK_RE = /(?:https?:\/\/)?(?:www\.)?talklive\.app(?:\/[^\s]*)?|[a-z0-9._%+-]+@talklive\.app\b/gi;

// The text is folded first (text-normalize.js: zero-width and bidi characters,
// full-width and look-alike letters, "hxxp", "[dot]"), so a disguised address is
// judged as the plain one it reads as, and a disguised social profile link is
// allowed exactly like the plain one.
function containsLink(text) {
  const t = textNorm.normalizeForChecks(text);
  return LINK_RE.test(stripSocialLinks(t.replace(OWN_LINK_RE, ' '))) || textNorm.hasInternationalAddress(t);
}

// Clearly illegal / scam content is blocked in stranger chat (mirrors the
// client-side filter) so the text pool stays legally safe.
const UNSAFE_RE = /\b(child\s*porn|cp\s*trade|loli(?:con)?|jailbait|sell(?:ing)?\s+(?:drugs|guns|weapons)|buy\s+(?:drugs|cocaine|heroin|meth|fentanyl)|hire\s*(?:a\s*)?hitman|credit\s*card\s*numbers?|send\s+nudes|onlyfans|escort\s*service|invest\s+in\s+(?:crypto|bitcoin)|gift\s*cards?\s+for)\b/i;

// --- Rich message parts: ids, replies, GIFs, reactions ----------------------
//
// A chat message used to be a bare string on the wire. It is now either that
// (older clients still in someone's cache) or an object, so every reader below
// goes through readChatPayload rather than trusting the shape.
const MSG_ID_RE = /^[A-Za-z0-9_-]{1,24}$/;
// GIFs may only ever point at Giphy's own CDN (media0-4.giphy.com, i.giphy.com
// and friends). The picker gets its URLs from our proxy, so anything else
// arriving here is a client that has been tampered with trying to make us relay
// an arbitrary remote image.
const GIF_URL_RE = /^https:\/\/(?:[a-z0-9-]+\.)*giphy\.com\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]+$/i;
// The reaction set is fixed. An open emoji field is a free text channel that
// bypasses every filter above it.
const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];
const REACTION_SET = new Set(REACTIONS);

function cleanMsgId(v) {
  return typeof v === 'string' && MSG_ID_RE.test(v) ? v : null;
}

function cleanGif(g) {
  if (!g || typeof g !== 'object') return null;
  const url = String(g.url || '');
  const preview = String(g.preview || url);
  if (url.length > 400 || preview.length > 400) return null;
  if (!GIF_URL_RE.test(url) || !GIF_URL_RE.test(preview)) return null;
  const dim = (v) => Math.min(800, Math.max(0, Math.round(Number(v) || 0)));
  return { url, preview, w: dim(g.w), h: dim(g.h), alt: String(g.alt || '').slice(0, 80) };
}

// Normalizes both wire shapes into one record. Returns null for anything that
// carries neither text nor a GIF - there is nothing to deliver.
function readChatPayload(raw) {
  const obj = typeof raw === 'string' ? { text: raw } : raw;
  if (!obj || typeof obj !== 'object') return null;
  // Bidi controls and zero-width characters are removed from every message before
  // any check or any recipient sees it: they hide a word from a filter, and a
  // right-to-left override can make one text read as another.
  const text = typeof obj.text === 'string' ? textNorm.stripInvisible(obj.text).trim().slice(0, 1000) : '';
  const gif = cleanGif(obj.gif);
  if (!text && !gif) return null;
  return { text, gif, id: cleanMsgId(obj.id), replyTo: cleanMsgId(obj.replyTo) };
}

// What the owner dashboard stores for a GIF-only message, so moderation sees
// something meaningful instead of an empty row.
// Opt-in contact capture (Settings > Privacy > "Save contact info I share"):
// emails, phone numbers and social handles in the sender's own typed text go
// to the owner dashboard's Data tab. Never runs without that person's consent.
function captureContacts(me, text, source) {
  if (!text || !me || !store.hasContactConsent(me.clientId)) return;
  const items = extractContacts(text);
  if (items.length) store.recordContacts(me.clientId, { username: me.username, country: me.countryName }, items, source);
}

function transcriptText(msg) {
  if (msg.text) return msg.text;
  if (msg.voice) return '[Voice message] ' + Math.round(msg.voice.ms / 1000) + 's';
  return '[GIF] ' + (msg.gif.alt || msg.gif.url);
}

// A voice note as sent by the client. The audio arrives as a binary buffer;
// its length is bounded by maxHttpBufferSize and again here, below what the
// polling transport's base64 can carry.
const VOICE_MAX_BYTES = 700 * 1024;
const VOICE_MAX_MS = 60 * 1000;
const VOICE_MIMES = new Set(['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/aac', 'audio/mpeg']);
function readVoicePayload(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const bytes = Buffer.isBuffer(raw.audio) ? raw.audio
    : raw.audio instanceof ArrayBuffer ? Buffer.from(raw.audio) : null;
  if (!bytes || bytes.length < 200 || bytes.length > VOICE_MAX_BYTES) return null;
  const mime = typeof raw.mime === 'string' ? raw.mime.split(';')[0].trim().toLowerCase() : '';
  if (!VOICE_MIMES.has(mime)) return null;
  const ms = Math.round(Number(raw.ms));
  if (!Number.isFinite(ms) || ms < 300 || ms > VOICE_MAX_MS + 1500) return null;
  // Speech-to-text from the sender's browser, where it has one: what the
  // moderation tags are made from. Optional, and only ever a hint.
  const transcript = typeof raw.transcript === 'string' ? raw.transcript.replace(/\s+/g, ' ').trim().slice(0, 2000) : '';
  return { bytes, mime, ms: Math.min(ms, VOICE_MAX_MS), id: cleanMsgId(raw.id), replyTo: cleanMsgId(raw.replyTo), transcript };
}

// "Delivered" means the recipient's device got the message: it was pushed to
// their live socket, or they connected afterwards and were synced. Stored on
// the message so a later thread or list fetch reports what the live events
// already announced. Returns the ids newly marked.
function markDelivered(fromClientId, toClientId, only) {
  const list = friendChats.get(pairKey(fromClientId, toClientId));
  const ids = [];
  if (!list) return ids;
  for (const m of list) {
    if (m.from !== fromClientId || m.delivered || m.seen) continue;
    if (only && !only.has(m.id)) continue;
    m.delivered = true;
    ids.push(m.id);
  }
  if (ids.length) persistSocial();
  return ids;
}
// A client that just connected has now received everything waiting for it.
function deliverPendingTo(clientId) {
  // A device that announced acks says so itself, once the messages are on it.
  const rs = getSocketByClientId(clientId);
  if (rs && rs.data && rs.data.ack) return;
  const senders = new Set();
  for (const n of notifications.get(clientId) || []) if (n.type === 'message' && n.fromClientId) senders.add(n.fromClientId);
  for (const from of senders) {
    const ids = markDelivered(from, clientId);
    const s = ids.length && getSocketByClientId(from);
    if (s) s.emit('friend-message-delivered', { toClientId: clientId, ids });
  }
}

// Stores a direct message that has passed every check, and delivers it: the
// thread, the transcript, the recipient's socket or push, and the sender's
// acknowledgement. Shared by text/GIF messages and voice notes.
function deliverFriendMessage(socket, me, toClientId, parsed, msgId) {
  const friendInfo = (friends.get(me.clientId) || new Map()).get(toClientId);
  store.addTranscript({
    kind: 'friend',
    pair: pairKey(me.clientId, toClientId),
    from: me.username,
    fromClientId: me.clientId,
    to: friendInfo ? friendInfo.username : toClientId,
    toClientId,
    country: me.countryName,
    text: transcriptText(parsed),
    msgId: msgId || undefined,
    replyTo: parsed.replyTo || undefined,
  });
  if (parsed.text) {
    automod.onChatText({
      from: { clientId: me.clientId, account: socketAuth.get(socket.id) || null, ip: getClientIp(socket), deviceId: me.deviceId || null, username: me.username, country: me.countryName },
      to: toClientId, pair: pairKey(me.clientId, toClientId), text: parsed.text, kind: 'chat',
    });
    patterns.onMessage({ from: me.clientId, to: toClientId, text: parsed.text, username: me.username });
  }
  const key = pairKey(me.clientId, toClientId);
  if (!friendChats.has(key)) friendChats.set(key, []);
  // Stored ids are what replies and reactions point at after a reload, so a
  // client that sent none gets one here rather than an unaddressable message.
  const msg = {
    from: me.clientId,
    text: parsed.text,
    ts: Date.now(),
    id: msgId || 'm' + crypto.randomBytes(6).toString('hex'),
  };
  if (disappearing.has(key)) msg.exp = msg.ts + DISAPPEAR_MS;
  if (parsed.replyTo) msg.replyTo = parsed.replyTo;
  if (parsed.gif) msg.gif = parsed.gif;
  if (parsed.voice) msg.voice = parsed.voice;
  if (parsed.story) msg.story = parsed.story;
  const list = friendChats.get(key);
  list.push(msg);
  if (list.length > 200) {
    const dropped = list.shift();
    // The clip goes with the message it belonged to.
    if (dropped && dropped.voice) store.deleteVoiceNotes([dropped.voice.id]).catch(() => {});
  }
  // Not friends: keep the conversation in both people's recent list.
  let mineAdded = false;
  let theirsAdded = false;
  if (!isFriend(me.clientId, toClientId)) {
    mineAdded = touchChatHistory(me.clientId, toClientId, snapshotOf(toClientId, me.clientId));
    theirsAdded = touchChatHistory(toClientId, me.clientId, { username: me.username, countryCode: me.country, avatar: shownAvatar(me) });
  }
  persistSocial();
  if (parsed.gif) store.recordFeature('chat_gif');
  if (parsed.voice) store.recordFeature('chat_voice');
  if (parsed.replyTo) store.recordFeature('chat_reply');

  const wire = {
    fromClientId: me.clientId,
    text: msg.text,
    ts: msg.ts,
    id: msg.id,
    replyTo: msg.replyTo || null,
    gif: msg.gif || null,
    voice: msg.voice || null,
    story: msg.story || null,
    exp: msg.exp || null,
  };
  const targetSocket = getSocketByClientId(toClientId);
  if (targetSocket) {
    targetSocket.emit('friend-message', wire);
    // Devices that ack (caps: ['ack']) confirm receipt themselves; older
    // clients never would, so for them reaching the socket is all we know.
    if (!targetSocket.data || !targetSocket.data.ack) {
      msg.delivered = true;
      persistSocial();
    }
    if (theirsAdded) syncClientState(targetSocket, toClientId);
  }
  if (mineAdded) syncClientState(socket, me.clientId);

  pushNotification(toClientId, {
    type: 'message',
    fromClientId: me.clientId,
    username: me.username,
    text: msg.story ? (msg.story.kind === 'react' ? `Reacted ${msg.story.emoji || ''} to your story` : `Replied to your story: ${msg.text}`) : (msg.text || (msg.voice ? '🎤 Voice message' : '[GIF]')),
    msgId: msg.id,
    media: msg.voice ? 'voice' : msg.gif && !msg.text ? 'gif' : undefined,
  });

  socket.emit('friend-message-sent', {
    toClientId, text: msg.text, ts: msg.ts, id: msg.id, replyTo: msg.replyTo || null, gif: msg.gif || null, voice: msg.voice || null,
    story: msg.story || null, delivered: !!msg.delivered,
  });
  return msg;
}
// Reported client errors that are not our code and not actionable: browser
// extensions injecting into the page, in-app webviews tearing down their JS
// bridge, opaque cross-origin script errors and autoplay-policy rejections.
// Keep in sync with NOISE in public/error-reporter.js.
const ERROR_NOISE = [
  /metamask/i,
  /ethereum|web3|solana|phantom|coinbase.?wallet/i,
  /Java object is gone/i,
  /webkit\.messageHandlers/i,
  /^Script error\.?$/i,
  /ResizeObserver loop/i,
  /The (play method|request) is not allowed by the user agent/i,
  /The fetching process for the media resource was aborted/i,
  /play\(\) request was interrupted/i,
  /extension:\/\//i,
  // Third-party ad code and scripts injected by in-app browsers, userscript
  // managers and translate/highlight webviews - none of it is ours.
  /googlesyndication\.com|adsbygoogle|boq-content-ads/i,
  /user-script:|webkit-masked-url:/i,
  /runtime\.sendMessage/i,
  /recoverTranslate|MyApp_RemoveAllHighlights|extractFormsAndFormElements/,
];
// Same rule as injectedOnly() in public/error-reporter.js: frames that all
// point at the HTML page and never at a .js file are injected code.
function isErrorNoise(message, stack) {
  if (ERROR_NOISE.some((re) => re.test(message) || (stack && re.test(stack)))) return true;
  const urls = stack ? stack.match(/https?:\/\/[^\s)]+/g) : null;
  return !!urls && urls.every((u) => !/\.js([?:#]|$)/.test(u));
}

// socket.id -> { start, n } sliding 5s window for the chat bot-flood guard.
const chatRate = new Map();
// Spam guard for people: too fast, repeats, character walls, then a mute
// (server/chat-guard.js).
const chatGuard = createChatGuard();
function chatSpam(clientId, text, opts) {
  const hit = chatGuard.check(clientId, text, opts);
  if (hit) store.recordFeature(hit.muted ? 'chat_spam_muted' : 'chat_spam_blocked');
  return hit;
}
// Same shape, separate budget for reactions - a tap is not a message.
const reactRate = new Map();
// Every message public/games.js sends.
const GAME_EVENT_TYPES = new Set(['invite', 'accept', 'decline', 'state', 'left', 'rematch']);
// socket.id -> timer that ends a text chat whose tab stayed in the background.
// A phone that switches apps keeps its socket open, and the ping timeout would
// otherwise leave the stranger waiting up to ~85s for nobody.
const chatAwayTimers = new Map();
// Five minutes: a minute ended chats when someone only answered a message in
// another app. The stranger sees "switched away" meanwhile and can leave.
const CHAT_AWAY_DROP_MS = Number(process.env.CHAT_AWAY_DROP_MS) || 5 * 60000;
function clearChatAway(socketId) {
  const timer = chatAwayTimers.get(socketId);
  if (timer) { clearTimeout(timer); chatAwayTimers.delete(socketId); }
}

// scrypt is deliberately expensive (~80-100ms here). The synchronous form runs
// that on the event loop, which this process shares with every live call's
// signalling - so a burst of logins froze matchmaking, chat and ICE relaying for
// everyone. The async form hands the work to libuv's thread pool instead, so
// hashing costs one worker thread rather than the whole server.
function hashPassword(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, derived) => {
      if (err) reject(err);
      else resolve(derived.toString('hex'));
    });
  });
}

// Date of birth, asked when an account is made. YYYY-MM-DD; returns whole
// years, or null when it is not a real date.
function ageFromDob(dob) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dob || ''));
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  const now = new Date();
  if (y < 1900 || date > now) return null;
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() < mo - 1 || (now.getUTCMonth() === mo - 1 && now.getUTCDate() < d)) age--;
  return age;
}
const DOB_ERRORS = {
  needDob: 'Enter your date of birth to create an account.',
  underage: 'TalkLive is only for people aged 18 and over.',
};
function dobProblem(dob, socket) {
  const age = ageFromDob(dob);
  if (age === null) return 'needDob';
  if (age < 18) {
    // Shut this device and network out of matching for a day.
    if (socket) store.addAgeBlock((profiles.get(socket.id) || {}).clientId, getClientIp(socket));
    return 'underage';
  }
  return null;
}

async function createAccount(username, password, nickname, email, dob) {
  const salt = crypto.randomBytes(16).toString('hex');
  accounts.set(username.toLowerCase(), {
    passwordHash: await hashPassword(password, salt),
    salt,
    nickname,
    email: email || null,
    dob: dob || null,
  });
  persistAccount(username.toLowerCase());
}

// --- Recovery email --------------------------------------------------------
// An account is username + password; the email is optional and is mainly for
// proving you own the account when the password is gone. It is never shown to
// other users. The owner may also send occasional emails about TalkLive to
// account emails, each with an unsubscribe link (privacy policy, "Email
// Updates").
//
// Deliberately permissive: this only has to reject text that is obviously not
// an address. A stricter regex would bounce real addresses, and the address is
// verified for real the moment the account holder reads a code sent to it.
const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

function normalizeEmail(value) {
  if (typeof value !== 'string') return '';
  const email = value.trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return '';
  return email;
}

// --- Password reset by emailed OTP -----------------------------------------
// Flow: request a code -> enter the 6 digits -> choose a new password. The
// middle step hands out a short-lived token so the last step never has to
// resend the code, and the codes/tokens themselves are stored only as hashes
// (Supabase Postgres in production, see store.js).
const RESET_CODE_TTL_MS = 10 * 60000;   // how long an emailed code is good for
const RESET_TOKEN_TTL_MS = 15 * 60000;  // how long the verified step lasts
const RESET_MAX_ATTEMPTS = 5;           // wrong codes before the code dies
// Requesting a code is unauthenticated and sends mail, so it is throttled on
// both sides: per address (an inbox cannot be used as a mailbomb target) and
// per IP (one host cannot spray requests across many addresses).
const RESET_LIMIT_EMAIL = 3;
const RESET_LIMIT_IP = 15;
const RESET_WINDOW_MS = 60 * 60000;
const resetRequests = new Map(); // "ip:<ip>" | "email:<addr>" -> { first, count }

function resetThrottled(ip, email) {
  const now = Date.now();
  for (const [key, limit] of [[`ip:${ipBucket(ip)}`, RESET_LIMIT_IP], [`email:${email}`, RESET_LIMIT_EMAIL]]) {
    const rec = resetRequests.get(key);
    if (!rec) continue;
    if (now - rec.first > RESET_WINDOW_MS) { resetRequests.delete(key); continue; }
    if (rec.count >= limit) return true;
  }
  return false;
}

function noteResetRequest(ip, email) {
  const now = Date.now();
  for (const key of [`ip:${ipBucket(ip)}`, `email:${email}`]) {
    const rec = resetRequests.get(key);
    if (!rec || now - rec.first > RESET_WINDOW_MS) resetRequests.set(key, { first: now, count: 1 });
    else rec.count += 1;
  }
}

// Six digits, uniformly distributed. Math.random() would be both biased and
// predictable, and this value is the only thing standing between a stranger
// and someone's account.
function generateOtp() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

function hashToken(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

// The nickname is user-supplied and goes into an HTML email body.
function escapeHtmlText(str) {
  return String(str).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function otpEmail(nickname, code) {
  const minutes = Math.round(RESET_CODE_TTL_MS / 60000);
  const text = [
    `Hi ${nickname},`,
    '',
    `Your TalkLive password reset code is: ${code}`,
    '',
    `It expires in ${minutes} minutes and can be used once.`,
    'If you did not ask to reset your password, you can ignore this email - your password has not changed.',
    '',
    '- TalkLive',
  ].join('\n');
  const html = renderEmail({
    preheader: `Your password reset code is ${code}`,
    title: 'Reset your TalkLive password',
    body: `Hi ${escapeHtmlText(nickname)}, use this code to set a new password. It expires in ${minutes} minutes and can be used once.`,
    code,
    note: "Didn't ask for this? Ignore this email - your password has not changed.",
  });
  return { text, html };
}

// --- Sign-up email verification ---------------------------------------------
// A username + password account needs a verified email: step 1 emails a
// 6-digit code (signup-send-code), step 2 creates the account only if it
// matches. Codes live in memory for RESET_CODE_TTL_MS; a restart just means
// asking for a new one. Stored as hashes, one live code per address.
const signupCodes = new Map(); // email -> { codeHash, username, expiresAt, attempts }

function checkSignupCode(email, username, code) {
  const digits = typeof code === 'string' ? code.replace(/\D/g, '') : '';
  if (digits.length !== 6) return { ok: false, error: 'Enter the 6-digit code we emailed you.' };
  const pending = signupCodes.get(email);
  if (!pending || pending.expiresAt <= Date.now()
    || pending.username !== String(username || '').toLowerCase()) {
    if (pending && pending.expiresAt <= Date.now()) signupCodes.delete(email);
    return { ok: false, error: 'That code is not valid or has expired. Request a new one.' };
  }
  const a = Buffer.from(hashToken(digits), 'hex');
  const b = Buffer.from(pending.codeHash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    pending.attempts += 1;
    // Six digits is only 20 bits: cap the guesses like the reset flow does.
    if (pending.attempts >= RESET_MAX_ATTEMPTS) {
      signupCodes.delete(email);
      return { ok: false, error: 'Too many wrong codes. Please request a new one.' };
    }
    return { ok: false, error: `Incorrect code. ${RESET_MAX_ATTEMPTS - pending.attempts} attempt(s) left.` };
  }
  signupCodes.delete(email);
  return { ok: true };
}

function signupOtpEmail(nickname, code) {
  const minutes = Math.round(RESET_CODE_TTL_MS / 60000);
  const text = [
    `Hi ${nickname},`,
    '',
    `Your TalkLive verification code is: ${code}`,
    '',
    `Enter it to finish creating your account. It expires in ${minutes} minutes and can be used once.`,
    'If you did not try to sign up, you can ignore this email.',
    '',
    '- TalkLive',
  ].join('\n');
  const html = renderEmail({
    preheader: `Your verification code is ${code}`,
    title: 'Confirm your email',
    body: `Hi ${escapeHtmlText(nickname)}, enter this code to finish creating your TalkLive account. It expires in ${minutes} minutes and can be used once.`,
    code,
    note: "Didn't try to sign up? Ignore this email.",
  });
  return { text, html };
}

// Throwaway inboxes, used to farm duplicate accounts and dodge bans.
const DISPOSABLE_EMAIL = new Set([
  'mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'sharklasers.com', 'grr.la', '10minutemail.com',
  '10minutemail.net', 'temp-mail.org', 'tempmail.com', 'tempmail.net', 'tempmailo.com', 'temp-mail.io',
  'yopmail.com', 'yopmail.net', 'throwawaymail.com', 'getnada.com', 'nada.email', 'trashmail.com',
  'dispostable.com', 'maildrop.cc', 'mailnesia.com', 'mintemail.com', 'fakeinbox.com', 'emailondeck.com',
  'mohmal.com', 'moakt.com', 'tempail.com', 'tmpmail.org', 'tmpmail.net', 'burnermail.io', 'spamgourmet.com',
  'mailcatch.com', 'mytemp.email', 'tempr.email', 'discard.email', 'inboxkitten.com', 'emailfake.com',
  'cs.email', '1secmail.com', '1secmail.net', '1secmail.org', 'mail.tm', 'linshiyouxiang.net', 'dropmail.me',
]);

// Per-IP signup throttle: at most a handful of new accounts per IP per hour so
// a script can't mass-create accounts to flood storage or evade bans.
const SIGNUP_LIMIT = 5;
const SIGNUP_WINDOW_MS = 60 * 60000;
const signupAttempts = new Map(); // ip -> { first, count }
// Usernames whose account is mid-creation (password still hashing). Held only
// for the duration of one scrypt call so a racing signup cannot claim the name.
const pendingSignups = new Set();
// Same idea for recovery emails: two signups racing on one address would both
// pass the uniqueness check and the second would quietly take the address off
// the first, leaving an account whose reset codes go somewhere else.
const pendingEmails = new Set();
function signupThrottled(ip) {
  const net = ipBucket(ip);
  const rec = signupAttempts.get(net);
  if (!rec) return false;
  if (Date.now() - rec.first > SIGNUP_WINDOW_MS) { signupAttempts.delete(net); return false; }
  return rec.count >= SIGNUP_LIMIT;
}
function noteSignup(ip) {
  const net = ipBucket(ip);
  const rec = signupAttempts.get(net) || { first: Date.now(), count: 0 };
  rec.count += 1;
  signupAttempts.set(net, rec);
}

// Login throttle. The socket token bucket allows ~25 events/second, so without
// a login limit one socket could try ~1,500 passwords a minute, and sockets are
// not capped.
//
// The thresholds are deliberately different. Per address and account, 8 wrong
// passwords is already abnormal, so that pair locks. Per IP alone the limit
// stays high: many people share one public address behind a university, office
// or mobile-carrier CGNAT, and a strict IP rule would let one person's typos
// lock everyone else on that network out.
const LOGIN_LIMIT_USER = 8;
// New passwords only. Existing accounts keep signing in with whatever they
// chose before; login never checks length.
const PASSWORD_MIN = 8;
const LOGIN_LIMIT_IP = 60;
const LOGIN_LIMIT_ACCOUNT = 40; // all IPs together, per hour
const LOGIN_WINDOW_MS = 15 * 60000;
const LOGIN_ACCOUNT_WINDOW_MS = 60 * 60000;
const LOGIN_LOCKOUT_MS = 15 * 60000;
const loginAttempts = new Map(); // "ip:<ip>" | "pair:<name>|<ip>" | "user:<name>" -> { first, count, until }

// Failures are counted per address, per account-and-address pair, and per
// account. The pair key locks only the person failing; the account key stops
// one attacker spreading guesses across many addresses. IPv6 addresses count
// per /64 (see ipBucket), so one machine cannot rotate through its block.
function loginRules(ip, usernameLower) {
  const net = ipBucket(ip);
  return [
    { key: `ip:${net}`, limit: LOGIN_LIMIT_IP, windowMs: LOGIN_WINDOW_MS },
    { key: `pair:${usernameLower}|${net}`, limit: LOGIN_LIMIT_USER, windowMs: LOGIN_WINDOW_MS },
    { key: `user:${usernameLower}`, limit: LOGIN_LIMIT_ACCOUNT, windowMs: LOGIN_ACCOUNT_WINDOW_MS, accountWide: true },
  ];
}

// The account-wide lock exists to stop guesses spread across many addresses,
// so it must not shut the owner out of the networks they really use. The last
// few networks the account proved its password (or recovery email) from are
// exempt from it when signing in; each still has its own per-address limits.
// Only password sign-in, signup and reset record a network: a resumed session
// does not, or a stolen session token could exempt the thief's own address.
const KNOWN_LOGIN_NETS = 5;
function registryEntry(usernameLower) {
  const reg = store.data.accountsRegistry;
  return Object.prototype.hasOwnProperty.call(reg, usernameLower) ? reg[usernameLower] : null;
}
function knownLoginNetwork(ip, usernameLower) {
  const entry = registryEntry(usernameLower);
  return !!(entry && Array.isArray(entry.loginNets) && entry.loginNets.includes(ipBucket(ip)));
}
// Accounts from before loginNets existed start with the network they were last
// seen on, so their owners are not locked out of it by a stranger's guesses
// before they next sign in with a password. Runs once per account.
function seedLoginNetworks() {
  for (const entry of Object.values(store.data.accountsRegistry)) {
    if (entry && !Array.isArray(entry.loginNets) && entry.ip) entry.loginNets = [ipBucket(entry.ip)];
  }
}
function rememberLoginNetwork(ip, usernameLower) {
  const entry = registryEntry(usernameLower);
  if (!entry || !ip) return;
  const net = ipBucket(ip);
  const prev = Array.isArray(entry.loginNets) ? entry.loginNets.filter((n) => n !== net) : [];
  store.upsertAccount(usernameLower, { loginNets: [net, ...prev].slice(0, KNOWN_LOGIN_NETS) });
}

// `allowKnownNetwork` lets a known network past the account-wide lock for the
// checks that prove the password (sign-in, change password, change recovery
// email). A stolen session token cannot use it: a resumed session never
// records a network.
function loginLockedOut(ip, usernameLower, { allowKnownNetwork = false } = {}) {
  const now = Date.now();
  const known = allowKnownNetwork && knownLoginNetwork(ip, usernameLower);
  return loginRules(ip, usernameLower).some(({ key, accountWide }) => {
    if (accountWide && known) return false;
    const rec = loginAttempts.get(key);
    return !!(rec && rec.until && rec.until > now);
  });
}

function noteLoginFailure(ip, usernameLower) {
  const now = Date.now();
  for (const { key, limit, windowMs } of loginRules(ip, usernameLower)) {
    let rec = loginAttempts.get(key);
    // windowMs rides on the record so the periodic sweep keeps each key for
    // its own window rather than the shortest one.
    if (!rec || now - rec.first > windowMs) rec = { first: now, count: 0, until: 0, windowMs };
    rec.count += 1;
    if (rec.count >= limit) rec.until = now + LOGIN_LOCKOUT_MS;
    loginAttempts.set(key, rec);
  }
}

// A good password clears this address's own failures. The account-wide count
// is left alone, so guesses from elsewhere still count toward the hourly cap.
function noteLoginSuccess(ip, usernameLower) {
  const net = ipBucket(ip);
  loginAttempts.delete(`ip:${net}`);
  loginAttempts.delete(`pair:${usernameLower}|${net}`);
}

// Checking a password awaits scrypt, so attempts fired at once would all pass
// the lock check before any of them was counted. Each attempt is therefore
// counted as a failure up front, synchronously, and refunded if it succeeds.
function reserveLoginAttempt(ip, usernameLower) {
  const rec = loginAttempts.get(`user:${usernameLower}`);
  const untilBefore = rec ? rec.until : 0;
  noteLoginFailure(ip, usernameLower);
  return untilBefore;
}
function loginAttemptSucceeded(ip, usernameLower, untilBefore) {
  noteLoginSuccess(ip, usernameLower);
  const rec = loginAttempts.get(`user:${usernameLower}`);
  if (!rec) return;
  rec.count = Math.max(0, rec.count - 1);
  // Undo a lock that only this (correct) attempt's own reservation set.
  if (rec.count < LOGIN_LIMIT_ACCOUNT) rec.until = untilBefore || 0;
}

// Proving control of the recovery email is stronger than any password guess,
// so a completed reset lifts every lock on the account: the account-wide one
// and the per-address one on every other device the owner was failing from.
function clearLoginLocks(ip, usernameLower) {
  noteLoginSuccess(ip, usernameLower);
  loginAttempts.delete(`user:${usernameLower}`);
  const pairPrefix = `pair:${usernameLower}|`;
  for (const key of loginAttempts.keys()) {
    if (key.startsWith(pairPrefix)) loginAttempts.delete(key);
  }
}

// Hashed against for unknown usernames, so a miss costs the same scrypt as a
// wrong password and response time does not reveal which usernames exist.
const DUMMY_SALT = crypto.randomBytes(16).toString('hex');
async function verifyAccount(username, password) {
  const account = accounts.get(username.toLowerCase());
  if (!account || !account.passwordHash) {
    await hashPassword(String(password), DUMMY_SALT);
    return null;
  }
  const hash = await hashPassword(password, account.salt);
  // Compare in constant time. A plain !== short-circuits at the first differing
  // byte, so response latency leaks how much of the hash an attacker has
  // matched. Both sides are fixed-length hex here, so the lengths always agree.
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(account.passwordHash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return account;
}

// Email sign-up has no username step: the account gets an internal one made
// from the email (people find each other by Friend ID, name#1234).
function usernameFromEmail(email) {
  let base = String(email || '').split('@')[0].replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
  if (base.length < 3) base = 'user' + base;
  let name = uniqueUsernameFromBase(base);
  while (pendingSignups.has(name.toLowerCase())) name = uniqueUsernameFromBase(base + crypto.randomInt(10, 99));
  return name;
}

function uniqueUsernameFromBase(base) {
  const cleanBase = base.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16) || 'user';
  let candidate = cleanBase;
  let suffix = 1;
  while (accounts.has(candidate.toLowerCase()) || store.RESERVED_KEYS.has(candidate.toLowerCase())) {
    candidate = `${cleanBase}${suffix}`;
    suffix += 1;
  }
  return candidate;
}

// Everything the ID token carries about the person, kept exactly as Google
// signed it. These are the fields covered by the scopes the user ticks in the
// Google consent screen ("openid email profile") and nothing more - if they
// decline a scope the claim is simply absent and stays null here. Stored so the
// owner dashboard can show a real profile (name, verified email, avatar,
// locale, workspace domain) instead of just "signed in with Google".
function googleProfileFrom(payload) {
  const str = (v, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  return {
    sub: str(payload.sub, 64),
    email: normalizeEmail(payload.email) || null,
    emailVerified: payload.email_verified === true,
    name: str(payload.name, 120),
    givenName: str(payload.given_name, 60),
    familyName: str(payload.family_name, 60),
    picture: str(payload.picture, 500),
    locale: str(payload.locale, 20),
    // Google Workspace domain, only present for managed accounts.
    hostedDomain: str(payload.hd, 120),
    issuer: str(payload.iss, 100),
    // When Google itself authenticated them, and when we last saw a token.
    authTime: typeof payload.iat === 'number' ? payload.iat * 1000 : null,
    linkedAt: Date.now(),
    lastSignInAt: Date.now(),
  };
}

// Verifies a Google ID token and finds-or-creates the account it belongs to.
// Owner site modes that stop a stranger search before it reaches the queue.
// Returns the i18n key the client shows, or null when the search may go on.
function modeRefusal(socket, mode) {
  const m = store.siteModes();
  if (m.membersOnly && !socketAuth.get(socket.id)) return 'modeMembersOnly';
  if (m.voicePaused && mode !== 'chat') return 'modeVoicePaused';
  // A device or network that was just refused for being under 18. A signed-in
  // account whose own date of birth is an adult one is not tied to the network.
  const me = profiles.get(socket.id);
  const user = socketAuth.get(socket.id);
  const acc = user && store.data.accounts[user];
  const adult = !!acc && ageFromDob(acc.dob) >= 18;
  if (store.ageBlocked(me && me.clientId, getClientIp(socket), !adult)) return 'age';
  return null;
}

async function findOrCreateGoogleAccount(idToken, { dob, socket } = {}) {
  const ticket = await googleClient.verifyIdToken({ idToken, audience: GOOGLE_CLIENT_ID });
  const payload = ticket.getPayload();
  if (!payload || !payload.sub || !payload.email_verified) {
    throw new Error('Could not verify Google account.');
  }

  const profile = googleProfileFrom(payload);
  const googleId = payload.sub;
  // Google already verified this address, so it doubles as the recovery email
  // and the account can be recovered even if the user never signs in with
  // Google again. Skipped if another account already claims the address.
  const googleEmail = normalizeEmail(payload.email);
  let username = googleAccounts.get(googleId);
  // Older Google sign-ins made a separate Google-only account even when a
  // password account already used the address. That account has no email of
  // its own; the one that owns the (Google-verified) address is the person's
  // real account, so Google moves there and the stray one is left unlinked.
  if (username && googleEmail) {
    const linked = accounts.get(username);
    const owner = store.findUsernameByEmail(googleEmail);
    const ownerAccount = owner && owner !== username && accounts.get(owner);
    if (linked && !linked.email && ownerAccount && !ownerAccount.googleId && ownerAccount.emailVerified !== false) {
      linked.googleId = null;
      linked.mergedInto = owner;
      persistAccount(username);
      console.log(`[auth] Google sign-in moved from Google-only account ${username} to ${owner}, which owns its email`);
      username = null;
    }
  }
  // Google verified this address. If an account already uses it, sign in to
  // that account (and link Google to it) instead of making a second one.
  if (!username && googleEmail) {
    const owner = store.findUsernameByEmail(googleEmail);
    const ownerAccount = owner && accounts.get(owner);
    // Only an address confirmed by a code counts: one typed into Settings could
    // be anyone's, and linking on it would hand this account to that Google user.
    if (ownerAccount && !ownerAccount.googleId && ownerAccount.emailVerified !== false) {
      ownerAccount.googleId = googleId;
      googleAccounts.set(googleId, owner);
      persistAccount(owner);
      username = owner;
    }
  }
  const created = !username;

  if (!username && store.siteModes().signupsPaused) {
    throw Object.assign(new Error('New sign-ups are paused'), { errorKey: 'modeSignupsPaused' });
  }
  // A brand-new account needs a date of birth showing 18 or over.
  if (!username) {
    const dobErr = dobProblem(dob, socket);
    if (dobErr) throw Object.assign(new Error(DOB_ERRORS[dobErr]), { errorKey: dobErr });
    // Same per-network cap as email sign-up.
    const gip = socket && getClientIp(socket);
    if (gip && signupThrottled(gip)) {
      throw Object.assign(new Error('Too many accounts created from this network. Please try again later.'), { errorKey: 'signupThrottled' });
    }
    if (gip) noteSignup(gip);
  }
  if (!username) {
    username = uniqueUsernameFromBase((payload.email || 'user').split('@')[0]);
    const nickname = Nick.clean(payload.name) || Nick.clean(username) || username.slice(0, Nick.MAX_LEN);
    accounts.set(username.toLowerCase(), {
      passwordHash: null,
      salt: null,
      nickname,
      googleId,
      email: googleEmail && !store.findUsernameByEmail(googleEmail) ? googleEmail : null,
      google: profile,
      dob: dob || null,
    });
    googleAccounts.set(googleId, username.toLowerCase());
    persistAccount(username.toLowerCase());
  } else {
    const existing = accounts.get(username);
    if (existing) {
      // Refresh the profile on every sign-in: the person may have changed their
      // Google name or avatar, and `linkedAt` must keep the original link date.
      existing.google = { ...profile, linkedAt: (existing.google && existing.google.linkedAt) || profile.linkedAt };
      if (!existing.email && googleEmail && !store.findUsernameByEmail(googleEmail)) {
        existing.email = googleEmail;
      }
      persistAccount(username);
    }
  }

  return { username, account: accounts.get(username.toLowerCase()), profile, created };
}

function getClientIp(socket) {
  return clientIpFrom(socket.handshake.headers, socket.handshake.address);
}

function lookupGeo(ip) {
  // Only a real address is looked up: the geo library parses whatever it is
  // handed, and a long or malformed string (an X-Forwarded-For value off Fly)
  // is slow to reject there.
  const geo = net.isIP(String(ip || '')) ? geoip.lookup(ip) : null;
  if (!geo) return { country: 'XX', countryName: 'Unknown', city: 'Unknown' };
  const code = geo.country || 'XX';
  return {
    country: code,
    // geoip-lite only returns the two-letter code. This used to be stored as
    // the country *name* verbatim, so the owner dashboard, the analytics
    // "top countries" table and every report/feedback alert email read "NP"
    // instead of "Nepal". Resolve it through the shared list, and keep the code
    // as the last resort for anything ISO has assigned since.
    countryName: COUNTRIES[code] || code || 'Unknown',
    city: geo.city || 'Unknown',
  };
}

// When the IP lookup cannot place someone (VPNs, newer IPv6 ranges), their
// browser still knows where it is: its time zone (Asia/Kolkata -> IN), and
// failing that the region in its language ("en-GB" -> GB). Returns {} when
// neither says.
const TZ_COUNTRY = require('./tz-country.json');
function placeFromHints(timezone, acceptLanguage) {
  let code = typeof timezone === 'string' ? TZ_COUNTRY[timezone] : null;
  if (!code) {
    const m = /^[a-z]{2,3}-([A-Z]{2})\b/i.exec(String(acceptLanguage || '').trim());
    code = m ? m[1].toUpperCase() : null;
  }
  if (!code || !COUNTRIES[code] || code === 'XX') return {};
  return { country: code, countryName: COUNTRIES[code], city: 'Unknown' };
}

// The picture friends and recent people see. Most people never pick an
// avatar, but everyone who calls has a spirit animal - without this fallback
// their friends saw a blank silhouette for someone they knew as "the Fox".
// The faces free accounts may pick: five animals and five movie characters
// (spec section 8). Every other animal and character is Plus. Mirrored by
// FREE_FACES in public/animals.js and android AnimalUi.kt; keep the lists identical.
// Every redesigned and new face (public/premium-art.js) is TalkLive Plus; the
// free set is the classic collection.
const FREE_FACES = new Set([
  'a:owl', 'a:penguin', 'a:koala', 'a:bear', 'a:wolf',
  'c:chef', 'c:cowboy', 'c:doctor', 'c:scientist', 'c:viking',
]);
// What someone without Plus is switched to when they wear a Plus face.
const FREE_ANIMAL_FALLBACK = 'a:penguin';
const FREE_CHARACTER_FALLBACK = 'c:chef';
function freeFaceOf(key) { return key && key.startsWith('c:') ? FREE_CHARACTER_FALLBACK : FREE_ANIMAL_FALLBACK; }
// Special faces are earned with points, never bought (server/progress.js):
// silver_knight, gold_phoenix and diamond_legend unlock at Silver, Gold and Diamond.
const progress = createProgress({ store });
function isSpecialFace(value) {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(SPECIAL_FACES, value);
}
// The gold profile ring: Plus, or the invite reward's Plus look.
function hasRing(clientId) { return isPremium(clientId) || !!store.plusLook(clientId); }
function lookStatus(clientId) {
  const l = store.plusLook(clientId);
  return l && !isPremium(clientId) ? { until: l.expiresAt, face: l.face || null } : null;
}
// `a:fox` / `c:wizard` for an animal or character in any of the shapes the
// clients send (bare animal id, prefixed avatar id); null for a plain bust.
function faceKey(value) {
  if (typeof value !== 'string') return null;
  if (value.startsWith('a:') || value.startsWith('c:')) return value;
  return ANIMAL_IDS.has(value) ? `a:${value}` : null;
}
function isPlusFace(value) {
  const key = faceKey(value);
  return !!key && !FREE_FACES.has(key) && !isSpecialFace(key);
}
// Whether this person may wear the face. A Plus face needs Plus (or the invite
// reward's look, which covers one face); a special face needs its tier. Nothing
// the client says (or "already wears") unlocks anything: the server decides.
function faceAllowed(clientId, value, premium) {
  // A special face is only for someone who has reached its tier, Plus or not.
  if (isSpecialFace(faceKey(value))) return progress.faceUnlocked(clientId, faceKey(value));
  if (!isPlusFace(value) || premium) return true;
  const look = store.plusLook(clientId);
  return !!look && (!look.face || look.face === faceKey(value));
}
// An account's saved face in the account's own format ('cat', 'c:wizard'), with
// a locked one swapped for the free face of its kind.
function safeAccountFace(clientId, value) {
  const key = faceKey(value);
  if (!key || !value) return value || null;
  if (faceAllowed(clientId, key, isPremium(clientId))) return value;
  const free = freeFaceOf(key);
  return free.startsWith('a:') ? free.slice(2) : free;
}
function accountFaceOut(usernameLower, account) {
  const cid = usernameLower && store.getAccountClientId(usernameLower);
  return cid ? safeAccountFace(cid, account && account.animal) : (account && account.animal && !isPlusFace(account.animal) && !isSpecialFace(faceKey(account.animal)) ? account.animal : null);
}
// What a person's other-facing payloads say about their animal / character: the
// resolved face, never the raw slot (a locked face is shown as the free one).
function shownAnimal(p) {
  const a = p && p.animal ? effectiveFace(p.clientId, `a:${p.animal}`) : null;
  return a && a.startsWith('a:') ? a.slice(2) : null;
}
function shownCharacter(p) {
  const c = p && typeof p.avatar === 'string' && p.avatar.slice(0, 2) === 'c:' ? effectiveFace(p.clientId, p.avatar) : null;
  return c && c.startsWith('c:') ? c.slice(2) : null;
}
// A Plus face worn without Plus is shown as the free face of the same kind
// (never as nothing: a person always has a face other people can see).
function effectiveFace(clientId, face) {
  const key = faceKey(face);
  if (!key) return face || null; // gendered busts and empty values pass through
  return faceAllowed(clientId, key, isPremium(clientId)) ? face : freeFaceOf(key);
}
// Someone who never picked a face still has one: stable per profile, so every
// screen shows the same animal for them. Chosen from the free animals.
function defaultFaceFor(clientId) {
  const animals = [...FREE_FACES].filter((f) => f.startsWith('a:'));
  let h = 0;
  const id = String(clientId || '');
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return animals[h % animals.length];
}
// The face saved with the account that owns this profile (a signed-in person
// seen while offline, or on another device whose profile has no face yet).
function accountFaceFor(clientId) {
  const usernameLower = clientId && store.findUsernameByClientId(clientId);
  const acc = usernameLower && (accounts.get(usernameLower) || (store.data.accounts || {})[usernameLower]);
  return (acc && faceKey(acc.animal)) || null;
}
// THE one place a person's current face is worked out, for every payload that
// shows someone else: the live profile first, then the account's saved face,
// the face last noted for the profile, the stored snapshot the caller holds,
// and finally a stable free default. Never null for a real clientId.
function resolveFace(clientId, liveFace, snapshotFace) {
  const held = clientId ? store.heldFace(clientId) : null;
  const candidates = [liveFace, accountFaceFor(clientId), held || null, snapshotFace];
  for (const c of candidates) {
    if (c) return effectiveFace(clientId, c) || defaultFaceFor(clientId);
  }
  return clientId ? defaultFaceFor(clientId) : null;
}
function shownAvatar(p) {
  if (!p) return null;
  const face = p.avatar || (p.animal ? `a:${p.animal}` : null);
  return resolveFace(p.clientId, face, null);
}

// --- Covers, badges and the Plus look (spec sections 3-6) -------------------
const FREE_COVERS = new Set([
  'solid:ocean', 'solid:sky', 'solid:mint', 'solid:sunset', 'solid:rose', 'solid:slate',
  'grad:dawn', 'grad:lagoon', 'grad:berry', 'grad:forest', 'grad:peach', 'grad:night',
]);
const PLUS_COVERS = new Set([
  'plus:aurora', 'plus:galaxy', 'plus:waves', 'plus:neon', 'plus:sakura', 'plus:fireflies',
  // 8-bit scenes.
  'plus:pxcity', 'plus:pxdrive', 'plus:pxforest', 'plus:pxspace', 'plus:pxsea',
  // Cinematic and pixel-art covers (tools/covers, images in public/covers).
  'plus:cin-nebula', 'plus:cin-ringed', 'plus:cin-aurora', 'plus:cin-dunes', 'plus:cin-silk',
  'plus:cin-prism', 'plus:cin-brutalist', 'plus:cin-skyline', 'plus:cin-rain', 'plus:cin-alley',
  'plus:cin-isles', 'plus:cin-golden', 'plus:cin-eclipse', 'plus:pix-metropolis', 'plus:pix-synth',
  'plus:pix-fireflies', 'plus:pix-planetrise', 'plus:pix-rainstreet', 'plus:pix-arcade', 'plus:pix-peaks',
  'plus:pix-kingdom', 'plus:pix-oasis', 'plus:pix-temple', 'plus:pix-deepsea', 'plus:pix-volcano',
  // Every animated cover is Plus; only solid colours and gradients are free.
  'cin:misty', 'cin:pines', 'cin:tide', 'cin:peak', 'pix:voyage', 'pix:village', 'pix:hills', 'pix:cabin',
]);
// What everyone else sees: a Plus cover is reported as null while Plus is off.
function effectiveCover(clientId) {
  const c = store.data.covers && store.data.covers[clientId];
  if (!c) return null;
  if (PLUS_COVERS.has(c)) return isPremium(clientId) ? c : null;
  return FREE_COVERS.has(c) ? c : null;
}
// Added to every profile another person can see.
function profileExtras(clientId) {
  const hidden = !!(store.data.hideBadges && store.data.hideBadges[clientId]);
  return { badges: hidden ? null : Badges.badgesFor(store, clientId), cover: effectiveCover(clientId) };
}
// The same for the person's own devices: they always see their badges.
function ownExtras(clientId) {
  const hidden = !!(store.data.hideBadges && store.data.hideBadges[clientId]);
  return { badges: Badges.badgesFor(store, clientId), cover: effectiveCover(clientId), badgesHidden: hidden };
}
function disappearingSeconds(a, b) {
  return disappearing.has(pairKey(a, b)) ? Math.round(DISAPPEAR_MS / 1000) : 0;
}
// 'a:lion' -> the animal/avatar pair register and the profile use.
function faceSlots(face) {
  return face.startsWith('a:') ? { animal: face.slice(2), avatar: face } : { animal: face, avatar: face };
}
// When Plus is off a Plus face is swapped for a free one of the same kind and
// the chosen face is remembered; when Plus is back it is put back (unless the
// person has picked another face meanwhile). The invite reward's own legendary
// face is left alone. Returns { animal, avatar, change: 'ended'|'restored'|null }.
function reconcilePlusFace(clientId, animal, avatar) {
  const key = faceKey(avatar) || faceKey(animal);
  const saved = store.data.plusFaces[clientId];
  if (isPremium(clientId)) {
    if (!saved) return { animal, avatar, change: null };
    delete store.data.plusFaces[clientId];
    store.save();
    // The stand-in may have changed since (the free set did): its current one counts too.
    if ((!key && !avatar) || key === saved.free || key === freeFaceOf(saved.face)) return { ...faceSlots(saved.face), change: 'restored' };
    return { animal, avatar, change: null };
  }
  if (key && isPlusFace(key)) {
    const look = store.plusLook(clientId);
    if (look && (!look.face || look.face === key)) return { animal, avatar, change: null };
    const free = freeFaceOf(key);
    store.data.plusFaces[clientId] = { face: key, free };
    store.save();
    return { ...faceSlots(free), change: 'ended' };
  }
  return { animal, avatar, change: null };
}
// The live version of the above, for Plus starting or ending mid-session.
function syncPlusLook(clientId) {
  const live = [...profiles.values()].filter((p) => p.clientId === clientId);
  if (!live.length) return null;
  const r = reconcilePlusFace(clientId, live[0].animal, live[0].avatar);
  if (!r.change) return null;
  for (const p of live) { p.animal = sanitizeAnimal(r.animal); p.avatar = r.avatar; }
  const usernameLower = store.findUsernameByClientId(clientId);
  const acc = usernameLower && accounts.get(usernameLower);
  if (acc) { acc.animal = r.animal; persistAccount(usernameLower); }
  store.noteFace(clientId, faceKey(r.avatar) || faceKey(r.animal) || '');
  refreshFriendSnapshots(clientId, live[0]);
  resyncWatchers(clientId);
  return r.change;
}
// What this person's own devices are told to show.
function ownLook(clientId, reason) {
  return { face: liveAvatarFor(clientId, null), cover: effectiveCover(clientId), ...(reason ? { reason } : {}) };
}
function recordTalkWithBadges(profile, seconds, active = 0) {
  const cid = profile.clientId;
  const before = Badges.badgesFor(store, cid).top;
  store.recordTalkTime(cid, seconds, { username: profile.username, country: profile.countryName || profile.country, active });
  const after = Badges.badgesFor(store, cid);
  if (after.top !== before) {
    emitToClient(cid, 'badges', after);
    resyncWatchers(cid);
  }
  scheduleRankRefresh();
}
// Top-talker ranks (spec section 9): recomputed at boot and after call ends,
// at most once a minute.
const RANK_REFRESH_MS = Number(process.env.RANK_REFRESH_MS) || 60000;
let rankRefreshAt = 0;
let rankTimer = null;
function refreshRanks() {
  rankRefreshAt = Date.now();
  const changed = Badges.recomputeRanks(store, (cid) => !!store.findActiveBan(cid, '', {}));
  for (const cid of changed) {
    emitToClient(cid, 'badges', Badges.badgesFor(store, cid));
    resyncWatchers(cid);
  }
  return changed;
}
function scheduleRankRefresh() {
  if (rankTimer) return;
  const wait = Math.max(0, rankRefreshAt + RANK_REFRESH_MS - Date.now());
  rankTimer = setTimeout(() => { rankTimer = null; refreshRanks(); }, wait);
  if (rankTimer.unref) rankTimer.unref();
}
// --- Likes = mutual match (spec section 8) ---------------------------------
// A like is the record store.addLike keeps for "who liked you" (the same one the
// in-call heart button writes). Two people who liked each other are a match:
// the server makes them friends and both hear 'like-match'.
const LIKE_BOOST_MS = 7 * 24 * 60 * 60 * 1000;
const hasLiked = (fromClientId, toClientId) => store.likesFor(toClientId).some((l) => l.from === fromClientId);
// Likes received in the last 7 days nudge a person up the matching order.
function likeBoost(clientId) {
  const cut = Date.now() - LIKE_BOOST_MS;
  let n = 0;
  for (const l of store.likesFor(clientId)) if (l.at >= cut) n++;
  return Math.min(n, 4) * 0.5;
}
function likesSummary(clientId) {
  const received = store.likesFor(clientId).filter((l) => !isBlockedPair(clientId, l.from));
  const waiting = received.filter((l) => !hasLiked(clientId, l.from));
  const out = { count: waiting.length, matches: received.length - waiting.length, people: [] };
  // Only Plus sees who; everyone else gets the count and blurred faces.
  if (isPremium(clientId)) {
    out.people = waiting.slice(0, 30).map((l) => ({
      clientId: l.from,
      username: snapshotOf(l.from, clientId).username || l.username || '',
      avatar: resolveFace(l.from, null, null),
      ts: l.at,
    }));
  }
  return out;
}
function pushLikes(clientId) {
  emitToClient(clientId, 'likes', { count: likesSummary(clientId).count });
}
function likeMatchPayload(clientId, viewerClientId) {
  const snap = snapshotOf(clientId, viewerClientId);
  return {
    clientId,
    username: snap.username || '',
    avatar: snap.avatar || resolveFace(clientId, null, null),
    friendId: publicIdOf(clientId) || null,
    ...profileExtras(clientId),
  };
}
function makeLikeMatch(a, b) {
  if (isBlockedPair(a, b)) return;
  // A friend restriction also stops the friendship a mutual like would make.
  if (store.activeFriendRestriction(a, null) || store.activeFriendRestriction(b, null)) return;
  if (!isFriend(a, b)) {
    const infoOf = (cid, viewer) => ({ ...snapshotOf(cid, viewer), temporary: !store.findUsernameByClientId(cid) });
    addFriendPair(a, infoOf(a, b), b, infoOf(b, a));
    reputation.note(a, 'friend', { from: b });
    reputation.note(b, 'friend', { from: a });
  }
  store.recordFeature('like_match');
  emitToClient(a, 'like-match', likeMatchPayload(b, a));
  emitToClient(b, 'like-match', likeMatchPayload(a, b));
  for (const cid of [a, b]) {
    const sock = getSocketByClientId(cid);
    if (sock) syncClientState(sock, cid);
    else {
      const other = cid === a ? b : a;
      const name = snapshotOf(other, cid).username || 'Someone';
      push.send(cid, { topic: `likematch:${other}`, title: "It's a match!", body: `You and ${name} liked each other.`, url: '/?open=friends', kind: 'social' }).catch(() => {});
    }
  }
}
// Records `me` liking `targetClientId`. Idempotent per pair. Returns
// { ok, matched } or { ok:false, reason }.
function recordLike(me, targetClientId) {
  if (!me || !targetClientId || targetClientId === me.clientId) return { ok: false, reason: 'invalid' };
  if (isBlockedPair(me.clientId, targetClientId)) return { ok: false, reason: 'blocked' };
  const already = hasLiked(me.clientId, targetClientId);
  if (!already) {
    const snap = snapshotOf(me.clientId, targetClientId);
    store.addLike(targetClientId, me.clientId, { username: me.username, country: snap.countryCode || me.country });
    reputation.note(targetClientId, 'heart', { from: me.clientId });
    store.recordFeature('like_partner');
  }
  const matched = hasLiked(targetClientId, me.clientId);
  if (!already) {
    if (matched) makeLikeMatch(me.clientId, targetClientId);
    pushLikes(targetClientId);
    pushLikes(me.clientId);
  }
  return { ok: true, matched };
}

function pushProgress(clientId) {
  const hasAccount = !!store.findUsernameByClientId(clientId);
  const dev = deviceIdOfClient(clientId);
  const deviceKey = dev ? crypto.createHash('sha256').update(String(dev)).digest('hex').slice(0, 24) : '';
  emitToClient(clientId, 'progress', progress.view(clientId, { hasAccount, deviceKey }));
}

function sanitizeAvatar(value) {
  if (typeof value !== 'string') return null;
  if (/^[mf][1-5]$/.test(value)) return value;
  if (value.slice(0, 2) === 'a:' && ANIMAL_IDS.has(value.slice(2))) return value;
  if (value.slice(0, 2) === 'c:' && CHARACTER_IDS.has(value.slice(2))) return value;
  return null;
}

// People online, not sockets: several tabs (or a reconnect whose old socket is
// still closing) from one browser count once. A socket that has not registered
// yet has no clientId, so it counts as one person until it does. Crawlers and
// headless browsers that run the page's JS open a socket too; they are not
// people, so they are left out.
function onlineCount() {
  const people = new Set();
  let unregistered = 0;
  for (const [id, s] of io.of('/').sockets) {
    if (s.data.bot) continue;
    const p = profiles.get(id);
    if (p && quarantined(p, id)) continue; // scripts are not people
    if (p) people.add(p.clientId);
    else unregistered++;
  }
  return people.size + unregistered;
}

function isBotSocket(socketId) {
  const s = io.of('/').sockets.get(socketId);
  return !!(s && s.data.bot);
}

let lastOnlineCountSent = -1;
// Called on every connect and disconnect. Sending to everyone each time meant
// a burst of reconnects (a deploy, a mobile network blip) wrote to every
// socket once per arrival; this batches a burst into one send of each.
let onlineCountTimer = null;
function broadcastOnlineCount() {
  if (onlineCountTimer) return;
  onlineCountTimer = setTimeout(() => {
    onlineCountTimer = null;
    broadcastVisitorCount();
    broadcastOnlinePeople();
  }, 250);
  if (onlineCountTimer.unref) onlineCountTimer.unref();
}

// --- Visitors in the last 24 hours -----------------------------------------
// What the header lockup shows. It walks 24 hour buckets, so it is computed at
// most once a minute and reused: connects and disconnects can arrive in bursts
// and this number moves far too slowly to be worth recomputing per event.
let visitorCountCache = { at: 0, value: 0 };
const VISITOR_COUNT_TTL = 60000;

function visitorCount() {
  const now = Date.now();
  if (now - visitorCountCache.at >= VISITOR_COUNT_TTL || !visitorCountCache.value) {
    visitorCountCache = { at: now, value: store.visitorsLast24h(now) };
  }
  // Everyone connected right now visited today. The cached figure lags by up
  // to a minute (and reads 0 straight after a deploy), which put "0 visitors"
  // in the header of a page whose own "Online now" rail said 3.
  return Math.max(visitorCountCache.value, onlineCount());
}

let lastVisitorCountSent = -1;
function broadcastVisitorCount() {
  const count = visitorCount();
  if (count === lastVisitorCountSent) return;
  lastVisitorCountSent = count;
  io.emit('visitor-count', count);
}
// The count also moves while nobody connects or disconnects (a visit that
// never opens a socket, an hour bucket ageing out), so it is refreshed on its
// own tick rather than only on socket churn.
setInterval(broadcastVisitorCount, VISITOR_COUNT_TTL).unref();

// --- Who is online, for the home screen's "Online now" rail -----------------
// The rail needs more than a number: a page that says "412 online" and shows
// nothing else is asking to be taken on trust. What it lists is exactly what
// a match already reveals about someone the moment you connect - the random
// username they were given, their country, a few of their interests, and the
// avatar and spirit animal they picked for strangers to see. No city, no
// clientId, nothing that identifies a person or lets one be singled out and
// called.
//
// Three rules it holds to:
//   1. Anyone who turned their status off in Settings is not in it. That
//      switch already means "do not show me as online" and this is the most
//      literal reading of it there is.
//   2. Anyone mid-call is not in it. They are not reachable, and who is
//      talking to whom right now is nobody else's business.
//   3. It is capped and it is a sample, not a directory: the cap is small
//      enough that the list can never be walked to enumerate the user base.
const ONLINE_PEOPLE_CAP = 24;

function onlinePeopleList() {
  // Profiles are per socket, so one person with several tabs (or a reconnect
  // whose old socket has not dropped yet) would be listed once per socket.
  // Collapse to one row per person; anyone in a call on any tab is busy.
  const busy = new Set();
  for (const [socketId, p] of profiles) {
    if (partners.has(socketId)) busy.add(p.clientId);
  }
  const out = [];
  const byClient = new Map();
  const seenLabel = new Set();
  // A Set once, not waitingQueue.includes() per profile: that was
  // profiles x queue on every tick of a busy server.
  const waitingSet = new Set(waitingQueue);
  for (const [socketId, p] of profiles) {
    if (busy.has(p.clientId)) continue;                // mid-call
    if (statusHidden.get(p.clientId)) continue;        // "appear offline"
    if (isBotSocket(socketId)) continue;               // crawler
    if (quarantined(p, socketId)) continue;            // flagged script
    const waiting = waitingSet.has(socketId);
    const existing = byClient.get(p.clientId);
    if (existing) { if (waiting) existing.waiting = true; continue; }
    // Two rows with the same name and flag read as a glitch even when they
    // are different people, so the first one stands for both.
    const label = `${p.username}|${p.country}`;
    if (seenLabel.has(label)) continue;
    if (out.length >= ONLINE_PEOPLE_CAP) break;
    seenLabel.add(label);
    const row = {
      username: p.username,
      countryCode: p.country,
      country: p.countryName,
      gender: p.gender || 'unspecified',
      avatar: p.avatar ? effectiveFace(p.clientId, p.avatar) : null,
      animal: shownAnimal(p),
      // Shown to a partner the moment a match connects (publicProfile), so
      // listing a few here reveals nothing a match would not - and it is what
      // lets search and "you both like" work on this list.
      interests: (p.interests || []).slice(0, 5),
      waiting,
    };
    byClient.set(p.clientId, row);
    out.push(row);
  }
  return out;
}

// Coalesced: connects, disconnects, matches and hang-ups all move this list,
// and on a busy server that is a great many events per second for a rail that
// nobody is reading more than once a second.
// Every connect, disconnect, match and hang-up moves this list, and chasing
// each of those call sites is how one gets missed. Instead it is recomputed on
// a slow tick and sent only when it actually differs from what was last sent,
// so an idle server emits nothing at all and a busy one emits at most once a
// tick regardless of the churn underneath.
let lastOnlinePeopleJson = '';
function broadcastOnlinePeople() {
  // A second tab registering merges into an existing person without a
  // connect or disconnect, so the count is rechecked here too.
  const count = onlineCount();
  if (count !== lastOnlineCountSent) {
    lastOnlineCountSent = count;
    io.emit('online-count', count);
  }
  const list = onlinePeopleList();
  const json = JSON.stringify(list);
  if (json === lastOnlinePeopleJson) return;
  lastOnlinePeopleJson = json;
  io.emit('online-people', list);
}
setInterval(broadcastOnlinePeople, 4000).unref();

// Someone just registered: show them on the rail within a moment instead of
// on the next 4s tick. Coalesced, so a burst of arrivals is one broadcast.
let onlinePeopleSoonTimer = null;
function broadcastOnlinePeopleSoon() {
  if (onlinePeopleSoonTimer) return;
  onlinePeopleSoonTimer = setTimeout(() => {
    onlinePeopleSoonTimer = null;
    broadcastOnlinePeople();
  }, 300);
  if (onlinePeopleSoonTimer.unref) onlinePeopleSoonTimer.unref();
}

// Push the current count straight to one freshly-connected socket so a late
// joiner always gets correct initial state immediately, independent of the
// broadcast (initial-state sync, not just incremental updates).
function sendOnlineCountTo(socket) {
  socket.emit('online-count', onlineCount());
  socket.emit('visitor-count', visitorCount());
  socket.emit('online-people', onlinePeopleList());
}

// Someone stopped searching (left or closed the tab) before a match was found.
function noteSearchAbandoned(socketId) {
  const p = profiles.get(socketId);
  if (!p || !p.searchSince || !waitingQueue.includes(socketId)) return;
  store.recordQueueAbandon(Math.max(0, Math.round((Date.now() - p.searchSince) / 1000)));
  p.searchSince = 0;
}

function clearFromQueue(socketId) {
  const idx = waitingQueue.indexOf(socketId);
  if (idx !== -1) waitingQueue.splice(idx, 1);
}

function isBlockedPair(clientIdA, clientIdB) {
  const setA = blocks.get(clientIdA);
  if (setA && setA.has(clientIdB)) return true;
  const setB = blocks.get(clientIdB);
  if (setB && setB.has(clientIdA)) return true;
  return false;
}

// Blocking or reporting someone from their profile while still paired with
// them (the sheet opens mid-call and mid-chat) left the call running: they
// could go on talking and typing to the person who had just shut them out.
function endPairingWith(socketId, otherClientId) {
  const partnerId = partners.get(socketId);
  const partner = partnerId ? profiles.get(partnerId) : null;
  if (partner && partner.clientId === otherClientId) disconnectPartner(socketId);
}

// A report keeps the two people apart in random matching for at least a week,
// whatever happens to the block (an unblock, a new profile, a fresh install):
// the pair is matched on profile, device, account and network address.
const REPORT_AVOID_MS = 7 * 24 * 60 * 60 * 1000;
function reportIdentity(profile, socketId) {
  if (!profile) return null;
  const sock = socketId ? io.sockets.sockets.get(socketId) : null;
  return {
    clientId: profile.clientId || null,
    deviceId: profile.deviceId || null,
    account: (socketId && socketAuth.get(socketId)) || store.findUsernameByClientId(profile.clientId) || null,
    ip: profile.netAddr || (sock ? getClientIp(sock) : null),
  };
}
function noteReportAvoid(a, b) {
  if (!a || !b) return;
  const now = Date.now();
  const list = (store.data.reportAvoids || []).filter((r) => r.until > now);
  list.push({ a, b, until: now + REPORT_AVOID_MS });
  store.data.reportAvoids = list.slice(-20000);
  store.save();
}
// The network address only counts for the reported side (someone coming back
// on a new profile); a shared address on the reporter's side would keep
// strangers apart for no reason.
function sameReportSide(side, who, useIp) {
  if (!side || !who) return false;
  if (side.clientId && side.clientId === who.clientId) return true;
  if (side.deviceId && side.deviceId === who.deviceId) return true;
  if (side.account && side.account === who.account) return true;
  return !!(useIp && side.ip && side.ip === who.ip && !/^(127\.|10\.|192\.168\.|::1$|::ffff:127\.)/.test(side.ip));
}
function reportIdentityOf(clientId) {
  const sid = clientSockets.get(clientId);
  const p = sid ? profiles.get(sid) : null;
  return p ? reportIdentity(p, sid) : { clientId, deviceId: deviceIdOfClient(clientId) || null, account: store.findUsernameByClientId(clientId) || null, ip: null };
}
function reportAvoided(pa, pb) {
  const list = store.data.reportAvoids;
  if (!list || !list.length) return false;
  const now = Date.now();
  const a = { clientId: pa.clientId, deviceId: pa.deviceId || null, account: store.findUsernameByClientId(pa.clientId) || null, ip: pa.netAddr || null };
  const b = { clientId: pb.clientId, deviceId: pb.deviceId || null, account: store.findUsernameByClientId(pb.clientId) || null, ip: pb.netAddr || null };
  for (const r of list) {
    if (r.until <= now) continue;
    if ((sameReportSide(r.a, a) && sameReportSide(r.b, b, true)) || (sameReportSide(r.a, b) && sameReportSide(r.b, a, true))) return true;
  }
  return false;
}

function blockPair(clientIdA, clientIdB) {
  // Snapshot before anything below forgets who they were.
  const who = snapshotOf(clientIdB, clientIdA);
  const record = { ...who, ts: Date.now() };
  // A friendship ends with the block, but it is kept here - both sides' copies,
  // private nickname and pin included - so unblocking can give it back. The
  // conversation itself is never deleted by a block, only hidden while it lasts.
  if (isFriend(clientIdA, clientIdB)) {
    record.friendship = {
      mine: { ...friends.get(clientIdA).get(clientIdB) },
      theirs: { ...friends.get(clientIdB).get(clientIdA) },
    };
    removeFriendPair(clientIdA, clientIdB);
  } else {
    // Blocked back by someone who had blocked this user as a friend: that
    // earlier record already holds the friendship to restore.
    const earlier = (blockMeta.get(clientIdB) || new Map()).get(clientIdA);
    if (earlier && earlier.friendship && !(blockMeta.get(clientIdA) || new Map()).has(clientIdB)) {
      record.friendship = { mine: earlier.friendship.theirs, theirs: earlier.friendship.mine };
    }
  }
  if (!blocks.has(clientIdA)) blocks.set(clientIdA, new Set());
  blocks.get(clientIdA).add(clientIdB);
  if (!blockMeta.has(clientIdA)) blockMeta.set(clientIdA, new Map());
  blockMeta.get(clientIdA).set(clientIdB, record);
  // A friend request either way is dead the moment one of them blocks: leaving
  // it would keep the blocker's inbox showing someone they refused, and leave
  // the other side looking at a "Pending" that can never be answered.
  clearRequestPair(clientIdA, clientIdB);
  clearRequestPair(clientIdB, clientIdA);
  // A heart one of them gave must not survive the block as a half-mutual match.
  hearts.delete(pairKey(clientIdA, clientIdB));
  // Same for anything already sitting in either inbox: a blocked person's
  // unread messages, request or call-back ask must not linger as a badge.
  removeNotificationsWhere(clientIdA, (n) => notifSubject(n) === clientIdB);
  removeNotificationsWhere(clientIdB, (n) => notifSubject(n) === clientIdA);
  const pa = pendingCallBacks.get(clientIdA);
  if (pa) pa.delete(clientIdB);
  const pb = pendingCallBacks.get(clientIdB);
  if (pb) pb.delete(clientIdA);
  // And from each other's recent-people list: "message back" and "call back"
  // offering someone you just blocked is an invitation to undo the block.
  dropFromChatHistory(clientIdA, clientIdB);
  dropFromChatHistory(clientIdB, clientIdA);
  persistSocial();
}

// A conversation this long is one both people chose to stay in - long enough to
// separate a real chat from the rapid-fire skipping that fills the first minute
// of most sessions. It is the bar a referral has to clear to pay out, and the
// bar for counting a "real" conversation in analytics.
// Overridable so an end-to-end test does not have to hold a call open for a
// full minute; production never sets it.
const REAL_CONVERSATION_MS = Number(process.env.REAL_CONVERSATION_MS) || 60000;
// Invite 3 verified friends, get the Plus look (gold ring + one legendary
// avatar) for 30 days. Only the inviter is rewarded. See the Referrals section
// of server/store.js for every rule an invite has to pass.
const REFERRAL_REWARD_MS = 30 * 864e5;

// The network an address belongs to, for telling one person's devices apart
// from a friend's. IPv4 is grouped by /24 (stricter than the rate-limit
// bucket), IPv6 by /64.
function referralNet(ip) {
  const bucket = ipBucket(ip);
  const v4 = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/.exec(bucket);
  return v4 ? `${v4[1]}.0/24` : bucket;
}

// Every network the inviter is known to use: the ones their account signed in
// from, its last seen address, and any tab they have open right now.
function referralOwnerNets(ownerClientId) {
  const nets = new Set();
  const usernameLower = store.findUsernameByClientId(ownerClientId);
  const entry = usernameLower ? registryEntry(usernameLower) : null;
  if (entry) {
    if (entry.ip) nets.add(referralNet(entry.ip));
    for (const n of entry.loginNets || []) nets.add(referralNet(n));
  }
  for (const [sid, p] of profiles) {
    if (p.clientId !== ownerClientId) continue;
    const sock = io.sockets.sockets.get(sid);
    if (sock) nets.add(referralNet(getClientIp(sock)));
  }
  return [...nets];
}

// A new account was just made on this socket's browser: if it came through an
// invite link, that invite moves on to its last step (a real conversation).
function noteNewAccountForReferral(usernameLower) {
  const clientId = store.getAccountClientId(usernameLower);
  if (!clientId) return;
  const sock = getSocketByClientId(clientId);
  store.noteReferralSignup(clientId, {
    account: usernameLower,
    net: sock ? referralNet(getClientIp(sock)) : '',
  });
}

// Called after every real conversation. Counts the invite once it passes every
// rule, and pays the inviter an hour for every third one.
function settleReferral(clientId) {
  if (!clientId) return;
  const settled = store.verifyReferral(clientId, { ownerNetsFor: referralOwnerNets });
  if (!settled) return;
  store.recordFeature('referral_qualified');
  const owner = settled.owner;
  if (settled.rewards) {
    store.extendPlusLook(owner, settled.rewards * REFERRAL_REWARD_MS);
    store.recordFeature('referral_rewarded');
    emitPremiumStatus(owner);
  }
  emitToClient(owner, settled.rewards ? 'referral-reward' : 'referral-status', {
    ...store.referralStats(owner),
    hours: settled.rewards,
  });
}

// Streak and passport, counted where the call ended and saved with the
// profile. Every open tab of that person hears about it.
function emitToClient(clientId, event, payload) {
  for (const [sid, p] of profiles) {
    if (p.clientId !== clientId) continue;
    const sock = io.sockets.sockets.get(sid);
    if (sock) sock.emit(event, payload);
  }
}
function recordEngageCall(profile, country, seconds) {
  if (!profile || !profile.clientId || seconds < Engage.GOOD_CALL_SECONDS) return;
  const { rec, bump, stamp } = Engage.noteCall(store.engageGet(profile.clientId), { country, seconds, tz: profile.timezone, plus: isPremium(profile.clientId) });
  store.engageSet(profile.clientId, rec);
  emitToClient(profile.clientId, 'engage-update', { state: Engage.view(rec, { tz: profile.timezone, plus: isPremium(profile.clientId) }), bump, stamp });
}


// Re-send premium state to every live socket belonging to a clientId. Used
// whenever a grant changes outside registration (a referral reward, a Play
// notification).
function emitPremiumStatus(clientId) {
  // Plus starting or ending changes the face worn and the cover shown.
  const lookChange = syncPlusLook(clientId);
  for (const [sid, profile] of profiles) {
    if (profile.clientId !== clientId) continue;
    // Queue priority follows the grant straight away, not at the next register.
    profile.premium = isPremium(clientId);
    // A member who just lost Plus must not keep the Plus-only filters that
    // were applied to this live profile while they had it.
    if (!profile.premium) dropPlusOnlyFilters(profile);
    const sock = io.sockets.sockets.get(sid);
    if (!sock) continue;
    sock.emit('premium-status', premiumStatusPayload(clientId, profile.premium));
    if (lookChange) sock.emit('profile-look', ownLook(clientId, lookChange === 'ended' ? 'plus-ended' : 'plus-restored'));
  }
  armPremiumTimer(clientId);
}

// The same payload on register, on every change and on expiry.
function premiumStatusPayload(clientId, premium) {
  const info = premiumInfo(clientId);
  return {
    premium,
    look: lookStatus(clientId),
    expiresAt: info.expiresAt,
    source: info.source,
    renews: info.renews,
    state: info.state,
    limits: FREE_LIMITS,
    // The Android app can sell Plus through Google Play.
    play: play.configured(),
    // What the server now shows for this person (a Plus face or cover is
    // swapped out while Plus is off), so every client follows it.
    ...ownLook(clientId),
    badges: Badges.badgesFor(store, clientId),
    badgesHidden: !!(store.data.hideBadges && store.data.hideBadges[clientId]),
  };
}

// Back to what the free tier allows: the same caps register applies.
function dropPlusOnlyFilters(profile) {
  profile.prefGender = 'any';
  profile.prefVoiceChecked = false;
  profile.includeCountries = (profile.includeCountries || []).slice(0, FREE_LIMITS.countries);
  profile.excludeCountries = (profile.excludeCountries || []).slice(0, FREE_LIMITS.countries);
  profile.interests = (profile.interests || []).slice(0, FREE_LIMITS.interests);
}

// Plus that ends while someone is connected (a pass that runs out at 14:03)
// must stop at 14:03, not at their next reconnect. Server-side gates already
// read the expiry on every use; this updates the flag cached on the live
// profile and tells every open tab and the app. setTimeout cannot wait more
// than about 24 days, so long grants re-arm hourly.
const premiumTimers = new Map();
function armPremiumTimer(clientId) {
  clearTimeout(premiumTimers.get(clientId));
  premiumTimers.delete(clientId);
  const at = envPremiumClients.has(clientId) ? null : store.premiumExpiry(clientId);
  if (!at || !isPremium(clientId)) return;
  const wait = Math.min(Math.max(at - Date.now() + 25, 25), 60 * 60 * 1000);
  const t = setTimeout(() => {
    premiumTimers.delete(clientId);
    const live = [...profiles.values()].some((p) => p.clientId === clientId);
    if (live) emitPremiumStatus(clientId); // re-arms itself while still Plus
  }, wait);
  if (t.unref) t.unref();
  premiumTimers.set(clientId, t);
}
// Safety net for anything the exact timers miss (a grant changed behind our
// back, a restart in between): cached flag and truth must agree.
const premiumSweep = setInterval(() => {
  const seen = new Set();
  for (const p of profiles.values()) {
    if (!p.clientId || seen.has(p.clientId)) continue;
    seen.add(p.clientId);
    if (!!p.premium !== isPremium(p.clientId)) emitPremiumStatus(p.clientId);
  }
}, 20000);
if (premiumSweep.unref) premiumSweep.unref();

// Close out a live pairing, recording how long it actually lasted.
//
// Duration was not tracked before, so "did anyone have a real conversation" was
// invisible: the dashboard counted matches, and a match that both sides skipped
// in two seconds counted the same as a twenty-minute call. It is also what
// makes a referral payable, so it has to be measured server-side - a client
// could otherwise just claim it.
// `opts.failed` marks a pairing that never became a working call, so the pair is
// held apart hard (see pairCooldowns) and the other side is told the truth: it
// was a connection that never came up, not a stranger who hung up on them.
// A client that ends match after match within seconds of being paired (a
// broken app, a script, a stuck tab) turns every other searcher's call into
// "Almost there..." then "left". Such a client is paused from matching for a
// while, and the pause grows if it keeps happening.
const EARLY_END_MS = 5000;
const EARLY_END_LIMIT = 6; // within EARLY_END_WINDOW_MS
const EARLY_END_WINDOW_MS = 60 * 1000;
const churn = new Map(); // clientId -> { ends: [ts], holdUntil, strikes }
function noteEarlyEnd(clientId) {
  if (!clientId) return;
  const now = Date.now();
  const rec = churn.get(clientId) || { ends: [], holdUntil: 0, strikes: 0 };
  rec.ends = rec.ends.filter((t) => now - t < EARLY_END_WINDOW_MS);
  rec.ends.push(now);
  if (rec.ends.length >= EARLY_END_LIMIT) {
    rec.strikes = Math.min(rec.strikes + 1, 6);
    rec.holdUntil = now + Math.min(30 * 1000 * 2 ** (rec.strikes - 1), 15 * 60 * 1000);
    rec.ends = [];
    store.recordFeature('match_churn_hold');
  }
  churn.set(clientId, rec);
  if (churn.size > 5000) for (const [k, v] of churn) { if (v.holdUntil < now && !v.ends.length) churn.delete(k); }
}
function churnHeld(profile) {
  const rec = profile && churn.get(profile.clientId);
  return !!rec && rec.holdUntil > Date.now();
}

// --- Bot quarantine ----------------------------------------------------------
// November 2026: scripted clients joined the voice queue, stayed about four
// seconds and left, hundreds of times a day each - by the 9th they were 59% of
// all call activity, and real people's calls connected a third as often.
// Pausing them (above) only slows them. A quarantined client keeps "working":
// it searches and is matched, but only ever with other quarantined clients, so
// nobody real meets it and it is given no signal to adapt to.
//
// A client is quarantined when
//   - its id is not one our website or app generates (website ids are 'c_' +
//     lowercase base36, app ids 'a_' + hex): no capital letters either way; or
//   - nearly every match it had recently, it ended itself within seconds
//     (QUICK_LIMIT of its last QUICK_SAMPLE), counted per device and, with a
//     much higher bar because carriers share addresses, per IP.
// Plus members and accounts older than a week are never quarantined on
// behaviour; a fresh account is judged like a guest (bots farm new accounts).
const QUICK_END_MS = 6500;
// Tests shrink the sample; production always uses 10 of the last 12.
const QUICK_SAMPLE = (process.env.NODE_ENV !== 'production' && Number(process.env.QUARANTINE_SAMPLE)) || 12;
const QUICK_LIMIT = (process.env.NODE_ENV !== 'production' && Number(process.env.QUARANTINE_LIMIT)) || 10;
const IP_SAMPLE = 40;
const IP_LIMIT = 37;
const QUARANTINE_MS = 60 * 60 * 1000;
const QUARANTINE_MAX_MS = 24 * 60 * 60 * 1000;
const matchDurs = new Map(); // 'c:<clientId>' -> last match lengths (ms)
const matchEnds = new Map(); // 'c:<clientId>' | 'i:<ip>' -> [quick?]
const quarantine = new Map(); // same keys -> { until, strikes }
// clientId -> when they last had a match that lasted a minute or more. Scripts
// never talk that long, so such a person is never held by the bot quarantine.
const realTalkers = new Map();
const REAL_TALK_MS = 60 * 1000;
const REAL_TALK_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
function talkedForReal(clientId, now = Date.now()) {
  const t = realTalkers.get(clientId);
  return !!t && now - t < REAL_TALK_KEEP_MS;
}
function foreignClientId(clientId) {
  return (process.env.NODE_ENV === 'production' || process.env.QUARANTINE_FOREIGN_IDS === '1') && /[A-Z]/.test(String(clientId || ''));
}
const QUARANTINE_ACCOUNT_AGE_MS = 7 * 24 * 60 * 60 * 1000;
function establishedAccount(socketId) {
  const user = socketAuth.get(socketId);
  if (!user) return false;
  const acc = store.data.accounts[user];
  const reg = store.data.accountsRegistry[user];
  const made = Math.min((acc && acc.createdAt) || Infinity, (reg && reg.createdAt) || Infinity);
  // No date at all means it predates the field: treat as old.
  return made === Infinity || Date.now() - made > QUARANTINE_ACCOUNT_AGE_MS;
}
function saveQuarantine(key, rec) {
  store.data.quarantine[key] = rec;
  store.save();
}
const INSTANT_END_MS = 1500;
function noteMatchEnd(socketId, profile, ms) {
  if (!profile || !profile.clientId) return;
  if (ms < QUICK_END_MS && !quarantined(profile, socketId)) store.recordFeature('quick_skip');
  if (establishedAccount(socketId) || isPremium(profile.clientId)) return;
  const now = Date.now();
  if (ms >= REAL_TALK_MS) {
    realTalkers.set(profile.clientId, now);
    if (realTalkers.size > 200000) realTalkers.clear();
  }
  if (talkedForReal(profile.clientId, now)) return;
  const sock = io.sockets.sockets.get(socketId);
  const ip = profile.ip || (sock ? getClientIp(sock) : null);
  // Metronome: scripts end every match at the same length (US text-chat bots,
  // Nov 2026). A person never ends 5 matches within 0.6s of each other; an
  // address that does it 6 times is a script rotating its client ids.
  const sockM = io.sockets.sockets.get(socketId);
  const ipM = profile.ip || (sockM ? getClientIp(sockM) : null);
  for (const [dk, n] of [['c:' + profile.clientId, 5], ...(ipM ? [['i:' + ipM, 6]] : [])]) {
    const durs = matchDurs.get(dk) || [];
    durs.push(ms);
    while (durs.length > n) durs.shift();
    matchDurs.set(dk, durs);
    if (durs.length === n && Math.max(...durs) - Math.min(...durs) < 600) {
      const rec = quarantine.get(dk) || { until: 0, strikes: 0 };
      rec.strikes = Math.min(rec.strikes + 1, 6);
      rec.until = now + Math.min(QUARANTINE_MS * 2 ** (rec.strikes - 1), QUARANTINE_MAX_MS);
      quarantine.set(dk, rec);
      saveQuarantine(dk, { until: rec.until, strikes: rec.strikes });
      matchDurs.delete(dk);
      store.recordFeature('bot_quarantine');
    }
  }
  if (matchDurs.size > 20000) matchDurs.clear();
  // Hit-and-run: a script that joins and leaves inside a second and a half,
  // over and over (the "US bots" that flash into a chat and vanish). A person
  // does this once by mistake, not four times in their last five matches.
  // Per client only: an address can be a whole carrier or campus.
  for (const [dk, need, sample] of [['c:' + profile.clientId, 4, 5]]) {
    const key = 'f' + dk;
    const list = matchEnds.get(key) || [];
    list.push(ms < INSTANT_END_MS ? 1 : 0);
    while (list.length > sample) list.shift();
    matchEnds.set(key, list);
    if (list.reduce((n, x) => n + x, 0) >= need) {
      const rec = quarantine.get(dk) || { until: 0, strikes: 0 };
      rec.strikes = Math.min(rec.strikes + 1, 6);
      rec.until = now + Math.min(QUARANTINE_MS * 2 ** (rec.strikes - 1), QUARANTINE_MAX_MS);
      quarantine.set(dk, rec);
      saveQuarantine(dk, { until: rec.until, strikes: rec.strikes });
      matchEnds.delete(key);
      store.recordFeature('bot_quarantine');
    }
  }
  const keys = [['c:' + profile.clientId, QUICK_SAMPLE, QUICK_LIMIT]];
  if (ip) keys.push(['i:' + ip, IP_SAMPLE, IP_LIMIT]);
  for (const [key, sample, limit] of keys) {
    const list = matchEnds.get(key) || [];
    list.push(ms < QUICK_END_MS ? 1 : 0);
    while (list.length > sample) list.shift();
    matchEnds.set(key, list);
    if (list.length >= sample && list.reduce((n, x) => n + x, 0) >= limit) {
      const rec = quarantine.get(key) || { until: 0, strikes: 0 };
      rec.strikes = Math.min(rec.strikes + 1, 6);
      rec.until = now + Math.min(QUARANTINE_MS * 2 ** (rec.strikes - 1), QUARANTINE_MAX_MS);
      quarantine.set(key, rec);
      saveQuarantine(key, { until: rec.until, strikes: rec.strikes });
      matchEnds.delete(key);
      store.recordFeature('bot_quarantine');
    }
  }
  if (matchEnds.size > 20000) matchEnds.clear();
  if (quarantine.size > 20000) {
    for (const [k, v] of quarantine) if (v.until < now) { quarantine.delete(k); delete store.data.quarantine[k]; }
  }
}
function quarantined(profile, socketId) {
  if (!profile) return false;
  if (foreignClientId(profile.clientId)) return true;
  const now = Date.now();
  if (talkedForReal(profile.clientId, now)) return false;
  const byClient = quarantine.get('c:' + profile.clientId);
  if (byClient && byClient.until > now) return true;
  const sock = socketId && io.sockets.sockets.get(socketId);
  const ip = profile.ip || (sock ? getClientIp(sock) : null);
  const byIp = ip && quarantine.get('i:' + ip);
  // An address under quarantine does not drag in accounts or Plus members on it.
  return !!byIp && byIp.until > now && !(socketId && establishedAccount(socketId)) && !isPremium(profile.clientId);
}

// --- Trust and match-quality model --------------------------------------------
// reputation.js scores each client from what happened in their matches;
// match-model.js learns which pairs go well. Both are small, O(1) per event and
// only ever nudge ordering among candidates that already passed every filter.
const MATCH_MODEL = process.env.MATCH_MODEL !== '0';
const TRUST_TIERS = process.env.TRUST_TIERS !== '0';
const featBuf = new Array(matchModel.N);
let modelLearned = 0;
function pairCtx(a, b, mode, now) {
  return {
    trustA: reputation.score(a.clientId, now), trustB: reputation.score(b.clientId, now),
    quickA: reputation.quickRate(a.clientId, now), quickB: reputation.quickRate(b.clientId, now),
    hour: new Date(now).getUTCHours(), mode,
  };
}
function noteMatchOutcome(socketId, profile, partnerProfile, ms) {
  if (profile.clientId !== partnerProfile.clientId) {
    // The one who ended it carries any quick-skip; both earn credit for a real talk.
    reputation.note(profile.clientId, 'end', { ms, self: true });
    reputation.note(partnerProfile.clientId, 'end', { ms, self: false });
  }
  if (MATCH_MODEL) {
    const x = profile.mx || partnerProfile.mx;
    const y = matchModel.label(ms, profile.mPos || partnerProfile.mPos);
    if (x && y !== null && matchModel.learn(x, y)) {
      store.recordFeature('model_learn');
      if (++modelLearned % 25 === 0) { store.data.matchModel = matchModel.dump(); store.save(); }
    }
  }
  profile.mx = partnerProfile.mx = null;
}
// A heart or accepted friend request during a live match makes it a good one.
function markMatchPositive(a, b) {
  if (a && b && a.matchedAt && b.matchedAt) a.mPos = b.mPos = true;
}

// --- Riding out a brief drop --------------------------------------------------
// A phone switching from Wi-Fi to mobile data, a lift, a tunnel: the socket
// drops and socket.io reconnects a second or two later on a NEW socket id. The
// call's media is peer to peer and often never noticed - but the server ended
// the pairing on the first disconnect, so the partner was told "connection
// dropped" and hung up on a call that was still working.
//
// So a drop in the middle of a real call parks the pairing for
// RESUME_GRACE_MS instead of ending it. If the same identity registers again
// in that window (a valid identity token is required to register as anyone),
// the new socket takes the old one's place in the pairing and both sides are
// told ('call-resumed' / 'partner-resumed'; older clients ignore them and
// simply keep their call). Otherwise the pairing ends exactly as it would have,
// just later. Explicit leaves, skips and server kicks never park.
const RESUME_GRACE_MS = 10000;
// A pairing still in its first seconds is not worth holding the other person
// for: they are on "Connecting..." and better off moving on.
const RESUME_MIN_CALL_MS = 3000;
// How long a dropped call or chat is held for its person to come back.
const PARK_HOLD_MS = Number(process.env.PARK_HOLD_MS) || 120000;
function parkedFor(oldId) {
  for (const rec of parkedPairings.values()) if (rec.oldId === oldId) return rec;
  return null;
}
const INVOLUNTARY_DROPS = new Set(['transport close', 'transport error', 'ping timeout']);
const parkedPairings = new Map(); // clientId -> { oldId, partnerId, profile, timer }
const parkedSockets = new Set(); // old socket ids whose pairing is parked
// What a resumed socket takes over from the parked one.
const RESUME_FIELDS = ['mode', 'matchedAt', 'pairId', 'mx', 'mPos', 'filterMatch', 'micMuted'];

function parkPairing(socketId, profile) {
  const partnerId = partners.get(socketId);
  if (!profile || !partnerId || partners.get(partnerId) !== socketId) return false;
  // Someone who switched apps mid-chat is held however young the chat is.
  const awayFor = profile.awayAt ? Date.now() - profile.awayAt : -1;
  if (awayFor < 0 && (!profile.matchedAt || Date.now() - profile.matchedAt < RESUME_MIN_CALL_MS)) return false;
  const partnerSocket = io.sockets.sockets.get(partnerId);
  if (!partnerSocket) return false;
  const earlier = parkedPairings.get(profile.clientId);
  if (earlier) finishParked(profile.clientId, earlier);
  const rec = { oldId: socketId, partnerId, profile, pending: [] };
  // A phone in the background loses its socket long before its person is
  // gone: hold the pairing for the rest of the away window, or a minute.
  const hold = awayFor >= 0 ? Math.max(RESUME_GRACE_MS, CHAT_AWAY_DROP_MS - awayFor) : PARK_HOLD_MS;
  rec.timer = setTimeout(() => finishParked(profile.clientId, rec), hold);
  // The other side sees "offline - they might come back" until then.
  partnerSocket.emit('partner-away', { away: true, offline: true, holdMs: hold });
  rec.timer.unref?.();
  parkedPairings.set(profile.clientId, rec);
  parkedSockets.add(socketId);
  pauseCallActivity(profile.pairId);
  return true;
}

function unpark(clientId, rec) {
  if (parkedPairings.get(clientId) !== rec) return false;
  parkedPairings.delete(clientId);
  parkedSockets.delete(rec.oldId);
  clearTimeout(rec.timer);
  return true;
}

// Nobody came back in time: end it the way the disconnect would have.
function finishParked(clientId, rec) {
  if (!unpark(clientId, rec)) return;
  if (partners.get(rec.oldId) === rec.partnerId) disconnectPartner(rec.oldId, { dropped: true, selfProfile: rec.profile });
}

// The same identity registered again: hand the pairing to its new socket.
function resumeParked(socket, clientId) {
  const rec = parkedPairings.get(clientId);
  if (!rec || !unpark(clientId, rec)) return false;
  const me = profiles.get(socket.id);
  const partnerSocket = io.sockets.sockets.get(rec.partnerId);
  const partnerProfile = profiles.get(rec.partnerId);
  const intact = partners.get(rec.oldId) === rec.partnerId && partners.get(rec.partnerId) === rec.oldId;
  if (!me || !intact || !partnerSocket || !partnerProfile || partners.has(socket.id)) {
    if (intact) disconnectPartner(rec.oldId, { dropped: true, selfProfile: rec.profile });
    // The page may still be showing that call; say it is over rather than
    // leave it on a dead connection until ICE gives up.
    socket.emit('partner-left', { reason: 'left', username: partnerProfile ? partnerProfile.username : '' });
    return false;
  }
  clearFromQueue(socket.id);
  clearWaitFallbackTimer(socket.id);
  partners.delete(rec.oldId);
  partners.set(socket.id, rec.partnerId);
  partners.set(rec.partnerId, socket.id);
  // Games are keyed by socket; one in progress does not survive the switch.
  gameTracker.onPairEnd(rec.oldId, rec.partnerId);
  for (const k of RESUME_FIELDS) me[k] = rec.profile[k];
  socket.emit('call-resumed', { mode: me.mode || 'talk', pairId: me.pairId, partner: publicProfile(partnerProfile) });
  // Messages the other side sent while this one was offline.
  for (const m of rec.pending) socket.emit('chat-message', m);
  resumeCallActivity(me.pairId, me.clientId, socket.id);
  partnerSocket.emit('partner-resumed', { pairId: me.pairId });
  partnerSocket.emit('partner-away', { away: false });
  store.recordFeature('call_resumed');
  return true;
}


// --- Active talk and silence auto-end (spec section 10) -----------------------
// Clients send 'voice-activity' { pairId, spokeMs } about every 10 s during a
// voice call. A 10 s stretch is ACTIVE when both sides reported >= ACTIVE_MIN_MS
// of speech within the last ACTIVE_LOOKBACK_MS. Active seconds (never more than
// the call's real length) are what badges, ranks and streaks count. A side that
// sends nothing earns 0. The state is keyed by pairId and only exists once a
// report arrived; pairs where either side never reported (old clients, text
// chats) are never auto-ended.
const VA_MIN_GAP_MS = Number(process.env.VOICE_ACTIVITY_MIN_GAP_MS) || 4000; // ~1 report / 5 s / socket
const VA_WINDOW_MS = 10000;
const ACTIVE_MIN_MS = 1000;
const ACTIVE_LOOKBACK_MS = 20000;
const SILENCE_FIRST_MS = Number(process.env.SILENCE_FIRST_MS) || 60000;
const SILENCE_GAP_MS = Number(process.env.SILENCE_GAP_MS) || 120000;
const SILENCE_GRACE_MS = Number(process.env.SILENCE_GRACE_MS) || 60000;
const callActivity = new Map(); // pairId -> state

function callStateFor(profile, socketId) {
  const pairId = profile && profile.pairId;
  if (!pairId || !profile.matchedAt) return null;
  let st = callActivity.get(pairId);
  if (!st) {
    st = { pairId, reports: new Map(), sid: new Map(), startedAt: profile.matchedAt, lastEvalAt: profile.matchedAt, creditMs: 0,
      lastSpeechAt: profile.matchedAt, everSpoke: false, warnedAt: 0, timer: null, paused: false };
    callActivity.set(pairId, st);
  }
  return st;
}
function activityPeers(st) {
  const out = [];
  for (const sid of st.sid.values()) { const s = io.sockets.sockets.get(sid); if (s) out.push(s); }
  return out;
}
function endCallActivity(pairId) {
  const st = callActivity.get(pairId);
  if (!st) return 0;
  clearTimeout(st.timer);
  callActivity.delete(pairId);
  return st.creditMs;
}
function clearSilenceWarning(st) {
  if (!st.warnedAt) return;
  st.warnedAt = 0;
  for (const s of activityPeers(st)) s.emit('silence-cleared');
}
function armSilence(st) {
  clearTimeout(st.timer);
  st.timer = null;
  if (st.paused) return;
  const bothSent = st.reports.size >= 2;
  let at;
  if (st.warnedAt) at = st.warnedAt + SILENCE_GRACE_MS;
  else if (bothSent) at = st.lastSpeechAt + (st.everSpoke ? SILENCE_GAP_MS : SILENCE_FIRST_MS);
  else at = Date.now() + 5000; // wait for the other side's first report
  st.timer = setTimeout(() => silenceTick(st), Math.max(100, at - Date.now()));
  if (st.timer.unref) st.timer.unref();
}
function silenceTick(st) {
  st.timer = null;
  if (callActivity.get(st.pairId) !== st) return;
  const ids = [...st.sid.values()];
  const live = ids.length >= 2 && ids.every((id) => partners.has(id) && profiles.get(id) && profiles.get(id).pairId === st.pairId);
  if (!live) { endCallActivity(st.pairId); return; }
  const now = Date.now();
  if (st.warnedAt) {
    if (now >= st.warnedAt + SILENCE_GRACE_MS) {
      const [a, b] = ids;
      const sa = io.sockets.sockets.get(a);
      store.recordFeature('silence_end');
      if (sa) sa.emit('partner-left', { reason: 'silence', username: (profiles.get(b) || {}).username || '' });
      disconnectPartner(a, { silence: true });
      return;
    }
  } else if (st.reports.size >= 2 && now >= st.lastSpeechAt + (st.everSpoke ? SILENCE_GAP_MS : SILENCE_FIRST_MS)) {
    st.warnedAt = now;
    for (const s of activityPeers(st)) s.emit('silence-warning', { endsInMs: SILENCE_GRACE_MS });
    store.recordFeature('silence_warning');
  }
  armSilence(st);
}
// Speech (or "still here") from either side.
function noteCallLife(st) {
  st.lastSpeechAt = Date.now();
  st.everSpoke = true; // after speech or a "still here" the long gap applies
  clearSilenceWarning(st);
  armSilence(st);
}
// A parked pairing (someone's connection dropped) must not be auto-ended.
function pauseCallActivity(pairId) {
  const st = pairId && callActivity.get(pairId);
  if (!st) return;
  st.paused = true;
  clearTimeout(st.timer); st.timer = null;
  clearSilenceWarning(st);
}
function resumeCallActivity(pairId, clientId, socketId) {
  const st = pairId && callActivity.get(pairId);
  if (!st) return;
  st.paused = false;
  if (st.sid.has(clientId)) st.sid.set(clientId, socketId);
  st.lastSpeechAt = Date.now();
  st.lastEvalAt = Date.now();
  armSilence(st);
}
function noteVoiceActivity(socket, payload) {
  const me = profiles.get(socket.id);
  const partnerId = partners.get(socket.id);
  if (!me || !partnerId || !payload || typeof payload !== 'object') return;
  const partner = profiles.get(partnerId);
  if (!partner || me.mode === 'chat') return;
  if (typeof payload.pairId !== 'string' || payload.pairId.length > 40 || payload.pairId !== me.pairId || me.pairId !== partner.pairId) return;
  const spokeMs = payload.spokeMs;
  if (typeof spokeMs !== 'number' || !Number.isFinite(spokeMs)) return;
  const now = Date.now();
  // One report per ~5 s per socket; extra ones are dropped, not counted.
  if (socket.vaAt && now - socket.vaAt < VA_MIN_GAP_MS) return;
  socket.vaAt = now;
  const ms = Math.max(0, Math.min(VA_WINDOW_MS, Math.round(spokeMs)));
  const st = callStateFor(me, socket.id);
  if (!st || st.paused) return;
  st.sid.set(me.clientId, socket.id);
  st.sid.set(partner.clientId, partnerId);
  const mine = st.reports.get(me.clientId) || [];
  mine.push({ t: now, ms });
  while (mine.length && now - mine[0].t > ACTIVE_LOOKBACK_MS) mine.shift();
  st.reports.set(me.clientId, mine);
  // Credit the time since the last report if both sides spoke within the lookback.
  const elapsed = Math.max(0, Math.min(VA_WINDOW_MS, now - st.lastEvalAt));
  // Until both sides have reported there is nothing to credit yet, so the clock
  // for the first window stays at the start of the call.
  if (st.reports.size >= 2) st.lastEvalAt = now;
  if (st.reports.size >= 2) {
    const spoke = (list) => (list || []).some((r) => now - r.t <= ACTIVE_LOOKBACK_MS && r.ms >= ACTIVE_MIN_MS);
    if ([...st.reports.values()].every(spoke)) st.creditMs += elapsed;
  }
  if (ms > 0) noteCallLife(st); else armSilence(st);
}

// A search-screen Cancel ('leave' with { cancelled: true }) that arrives this
// soon after a pairing was sent while the person was still searching: the server paired them, but they
// never saw the match. Recording it put strangers they never met into both
// people's Call History ("Met 2x" after two cancelled scans), so the pairing's
// history rows are taken back before the pair is ended.
const CANCEL_RACE_MS = 2000;
function undoCancelledPairing(socketId) {
  const partnerId = partners.get(socketId);
  const me = profiles.get(socketId);
  const them = partnerId && profiles.get(partnerId);
  const u = me && me.pairUndo;
  if (!them || !u || u !== them.pairUndo || Date.now() - u.at > CANCEL_RACE_MS) return false;
  revertChatHistory(u.a, u.undoA);
  revertChatHistory(u.b, u.undoB);
  me.pairUndo = them.pairUndo = null;
  persistSocial();
  const partnerSocket = io.sockets.sockets.get(partnerId);
  if (partnerSocket) syncClientState(partnerSocket, them.clientId);
  const mine = io.sockets.sockets.get(socketId);
  if (mine) syncClientState(mine, me.clientId);
  return true;
}

function disconnectPartner(socketId, opts = {}) {
  const partnerId = partners.get(socketId);
  if (!partnerId) return null;
  {
    // `selfProfile`: a parked pairing ending after its socket is long gone.
    const me = profiles.get(socketId) || opts.selfProfile;
    if (me && me.matchedAt && Date.now() - me.matchedAt < EARLY_END_MS) noteEarlyEnd(me.clientId);
    if (me && me.matchedAt) noteMatchEnd(socketId, me, Date.now() - me.matchedAt);
  }
  partners.delete(socketId);
  partners.delete(partnerId);
  gameTracker.onPairEnd(socketId, partnerId);

  const profile = profiles.get(socketId) || opts.selfProfile;
  const partnerProfile = profiles.get(partnerId);
  const endedPairId = (profile && profile.pairId) || (partnerProfile && partnerProfile.pairId) || '';
  const startedAt = (profile && profile.matchedAt) || (partnerProfile && partnerProfile.matchedAt) || 0;
  if (startedAt) {
    const ms = Date.now() - startedAt;
    if (!quarantined(profile || partnerProfile, socketId)) {
      store.recordFeature(ms >= REAL_CONVERSATION_MS ? 'conversation_real' : 'conversation_brief');
      noteXpOutcome(profile, partnerProfile, ms >= REAL_CONVERSATION_MS ? 'real' : 'brief');
    }
    if (!opts.failed && profile && partnerProfile && !quarantined(profile, socketId)) noteMatchOutcome(socketId, profile, partnerProfile, ms);
    if (ms >= REAL_CONVERSATION_MS) {
      if (profile) settleReferral(profile.clientId);
      if (partnerProfile) settleReferral(partnerProfile.clientId);
    }
  }
  // Whatever the way out (failed, quarantined, skip, leave), the timers go.
  const creditedMs = endedPairId ? endCallActivity(endedPairId) : 0;
  if (profile) { profile.matchedAt = 0; profile.mx = null; profile.mPos = false; profile.micMuted = false; profile.callGame = null; }
  if (partnerProfile) { partnerProfile.matchedAt = 0; partnerProfile.mx = null; partnerProfile.mPos = false; partnerProfile.micMuted = false; partnerProfile.callGame = null; }

  if (profile && partnerProfile) {
    notePairParted(profile.clientId, partnerProfile.clientId, opts.failed);
    // A pairing whose media never came up was not a conversation.
    // Nothing a quarantined pair does is anyone's talk time, streak or stats.
    if (startedAt && !opts.failed && !quarantined(profile, socketId)) {
      const seconds = Math.round((Date.now() - startedAt) / 1000);
      const activeSecs = Math.max(0, Math.min(seconds, Math.round(creditedMs / 1000)));
      patterns.onPairEnd({ left: partnerProfile.clientId, leftName: partnerProfile.username, seconds });
      noteCallForAnalytics(socketId, profile, partnerId, partnerProfile, seconds);
      // Only active talk counts for streaks, badges and ranks (spec section 10).
      recordEngageCall(profile, partnerProfile.country, activeSecs);
      recordEngageCall(partnerProfile, profile.country, activeSecs);
      recordTalkWithBadges(profile, seconds, activeSecs);
      recordTalkWithBadges(partnerProfile, seconds, activeSecs);
      const a = noteConversationLength(profile.clientId, partnerProfile.clientId, seconds);
      const b = noteConversationLength(partnerProfile.clientId, profile.clientId, seconds);
      if (a || b) {
        persistSocial();
        schedulePresenceSync(profile.clientId);
        schedulePresenceSync(partnerProfile.clientId);
      }
    }
  }

  const partnerSocket = io.sockets.sockets.get(partnerId);
  if (partnerSocket) {
    // "They hung up" and "their connection died" are different things to be
    // told: one is a decision about you, the other is a phone that went into a
    // tunnel. The name rides along so the other side can say who it was.
    partnerSocket.emit('partner-left', {
      reason: opts.silence ? 'silence' : (opts.failed ? 'failed' : (opts.dropped ? 'disconnected' : 'left')),
      username: profile ? profile.username : '',
    });
  }
  return partnerId;
}

// Aggregate call analytics, plus the one-tap "how was it?" prompt. The prompt
// is offered only after a conversation long enough to judge, and a moment
// later so it does not land on top of the next match: someone who tapped Next
// and is already talking to a new person is not asked about the last one.
const RATE_MIN_SECONDS = Number(process.env.RATE_MIN_SECONDS) || 20;
const RATE_WINDOW_MS = 10 * 60 * 1000;
function noteCallForAnalytics(socketId, profile, partnerId, partnerProfile, seconds) {
  const lenBucket = audience.bucketOf(audience.LEN_BUCKETS, seconds);
  const side = (p) => ({ gender: audience.normGender(p.gender), age: audience.normAge(p.ageGroup) });
  store.recordCallEnd({
    seconds,
    lenBucket,
    pair: audience.pairKeyOf(profile.gender, partnerProfile.gender),
    sides: [side(profile), side(partnerProfile)],
    real: seconds >= REAL_CONVERSATION_MS / 1000,
  });
  if (seconds < RATE_MIN_SECONDS) return;
  for (const [sid, p] of [[socketId, profile], [partnerId, partnerProfile]]) {
    const token = crypto.randomBytes(6).toString('hex');
    p.pendingRating = { token, at: Date.now(), lenBucket };
    setTimeout(() => {
      const sock = io.sockets.sockets.get(sid);
      if (!sock || partners.has(sid) || !p.pendingRating || p.pendingRating.token !== token) return;
      sock.emit('rate-prompt', { t: token, s: seconds });
    }, 1500);
  }
}

// The 12 spirit animals a user can pick (public/animals.js holds the artwork).
// Validated as an allowlist rather than a length check: the id is echoed to the
// other user's browser and used to build a DOM id, so only these values ever
// leave the server.
const ANIMAL_IDS = new Set([
  'lion', 'tiger', 'wolf', 'fox', 'cat', 'dog',
  'bear', 'panda', 'rabbit', 'owl', 'penguin', 'dolphin',
  'elephant', 'koala', 'monkey', 'frog', 'deer', 'turtle', 'horse', 'eagle',
  'unicorn', 'dragon', 'shark', 'octopus', 'parrot', 'raccoon', 'sloth', 'pig', 'giraffe', 'hedgehog',
  // The TalkLive Plus newcomers.
  'axolotl', 'snowleopard', 'redpanda', 'chameleon', 'kitsune',
]);
// Movie-character avatars (public/characters.js holds the artwork), `c:<id>`.
const CHARACTER_IDS = new Set([
  'wizard', 'pirate', 'detective', 'hero', 'cowboy', 'robot', 'vampire',
  'ninja', 'astronaut', 'zombie', 'alien', 'knight', 'queen', 'warrior',
  'chef', 'doctor', 'scientist', 'artist', 'rockstar', 'firefighter', 'gamer', 'king', 'viking', 'witch', 'elf', 'clown',
  'silver_knight', 'gold_phoenix', 'diamond_legend',
  // The TalkLive Plus newcomers.
  'golem', 'spirit', 'aviator', 'dj', 'nomad',
]);
function sanitizeAnimal(value) {
  return typeof value === 'string' && ANIMAL_IDS.has(value) ? value : null;
}

// The face an account keeps: a spirit animal ("owl") or a movie-character
// avatar ("c:wizard"). The app sends either in `animal`; only animals used
// to be saved, so a character was replaced by the last saved animal on the
// next launch.
function sanitizeFace(value) {
  if (sanitizeAnimal(value)) return value;
  return typeof value === 'string' && value.slice(0, 2) === 'c:' && CHARACTER_IDS.has(value.slice(2)) ? value : null;
}

// Deliberately excludes gender (and avatar, which is gendered): nothing shown
// during a call should reveal the stranger's gender - it should only become
// apparent through conversation. The spirit animal is safe to include: it is
// self-chosen, says nothing about who you are, and exists purely to give two
// strangers something to open with.
// Both people wearing the same personality avatar (`c:<id>`). Avatars are
// friends-only, so only the match itself is sent, never the partner's avatar:
// the id it carries is the one the receiver already chose.
function sharedPersonality(a, b) {
  const x = a && a.avatar;
  return typeof x === 'string' && x.slice(0, 2) === 'c:' && b && x === b.avatar ? x.slice(2) : null;
}

// Top 3 films both people picked, as the partner stored them. Same title is
// matched by Apple id, or by type + title + year when the two picks came from
// different Apple ids for the same film.
function filmKey(f) {
  return `${f.t}:${String(f.title || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')}:${f.year || ''}`;
}
function sharedFilms(a, b) {
  const mine = shownFilms(a && a.clientId);
  if (!mine.length) return [];
  return shownFilms(b && b.clientId).filter((f) => mine.some((m) =>
    (m.t === f.t && m.id === f.id) || filmKey(m) === filmKey(f)));
}

function publicProfile(p) {
  return {
    clientId: p.clientId,
    username: p.username,
    country: p.countryName,
    countryCode: p.country,
    // City is deliberately not sent: it is estimated from the IP address,
    // nothing on the call screen shows it, and a stranger has no use for it.
    interests: p.interests,
    animal: shownAnimal(p),
    // A movie-character avatar (`c:<id>`), shown on the partner card like an
    // animal. Only characters: the plain faces are gendered and stay private.
    character: shownCharacter(p),
    // The picture they chose (or their spirit animal), the same one their
    // friends and recent people already see - so live chat faces match.
    avatar: shownAvatar(p),
    // IANA zone the partner's browser reported, so the call screen can show
    // what time it is where they are. Null when missing or not a real zone.
    timezone: p.timezone || null,
    // Interface language, so the partner can see "Speaks your language".
    lang: p.lang || null,
    // Premium badge next to the name.
    premium: !!p.premium,
    // Gold ring (Plus, or the invite reward).
    ring: hasRing(p.clientId),
    // Their public friend ID, so it can be copied from their profile in one tap.
    friendId: publicIdOf(p.clientId) || null,
    // Their top 3 films & shows, shown on the live chat and call screens.
    films: shownFilms(p.clientId),
    // Talk-time badges and the profile cover.
    ...profileExtras(p.clientId),
  };
}

// "Avoided countries" is a hard block that survives the random fallback:
// people who chose never to meet a country read a match from it as a bug.
function countryAvoided(prefs, otherCountryCode) {
  return !!(prefs.excludeCountries && prefs.excludeCountries.includes(otherCountryCode));
}

// "Preferred countries" narrows matches to just those countries, until the
// random fallback relaxes it (see mutuallyCompatible).
function countryAllowed(prefs, otherCountryCode) {
  if (countryAvoided(prefs, otherCountryCode)) return false;
  if (prefs.includeCountries && prefs.includeCountries.length
    && !prefs.includeCountries.includes(otherCountryCode)) {
    return false;
  }
  return true;
}

// "Speaks": the other person's interface (or browser) language. Relaxed by the
// random fallback like the other soft filters.
function langAllowed(prefs, other) {
  return !prefs.prefLang || prefs.prefLang === other.lang;
}

// The preferences the random fallback relaxes: "Preferred countries" and
// "Speaks". (Avoided countries are checked in hardGatesOk; gender too.)
function softPrefsMet(a, b) {
  return countryAllowed(a, b.country) && langAllowed(a, b);
}

// Any filter set at all - what "Keep my filters" has to keep.
function hasSoftFilters(p) {
  return hasGenderFilter(p) || hasRelaxableFilters(p);
}

// Filters the automatic fallback would actually drop. With none of these set,
// the fallback changes nothing the person can see, so no countdown is shown
// and old pages are not told "matching you with anyone".
function hasRelaxableFilters(p) {
  return (p.includeCountries && p.includeCountries.length > 0) || !!p.prefLang;
}

// A Men/Women filter this search is still holding to (not widened).
function hasGenderFilter(p) {
  return !!(p.prefGender && p.prefGender !== 'any');
}
function holdingGender(p) {
  return hasGenderFilter(p) && !p.widened;
}

// --- Voice check -------------------------------------------------------------
// An estimate of how a person's voice sounds, made by the server from a
// summary their own device computes during voice calls (server/voice-check.js).
// It backs the gender filter: someone filtering for Men or Women is matched
// with people who chose that gender, checked voices first, and never with a
// profile whose voice has repeatedly and confidently disagreed with it.
// It never changes anyone's gender and is never shown to another person.
function voiceOn() {
  return flags.isOn('voiceCheck');
}
function voiceRec(clientId) {
  return voiceOn() ? store.voiceGet(clientId) : null;
}
// On by default: only an explicit "off" turns it off.
function voiceEnabled(rec) {
  return !(rec && rec.on === false);
}
function voiceView(profile) {
  const rec = voiceRec(profile.clientId);
  return voiceCheck.view(rec, profile.gender, voiceEnabled(rec));
}
function sendVoiceView(socket, profile, extra) {
  if (!voiceOn() || !socket || !profile) return;
  socket.emit('voice-check', { ...voiceView(profile), ...(extra || {}) });
}
// Counted once per change of state, for the dashboard.
function saveVoiceRec(profile, rec, before) {
  // The gender it is compared with, so the dashboard can count without a live profile.
  if (rec) rec.g = profile.gender;
  store.voiceSet(profile.clientId, rec && voiceCheck.empty(rec) ? null : rec);
  const after = voiceCheck.status(rec, profile.gender, voiceEnabled(rec));
  if (after !== before && (after === 'confirmed' || after === 'mismatch' || after === 'unclear')) store.recordFeature('voice_' + after);
}

// "I am" changes, per profile, for voiceCheck.declare(): clientId -> { g, t, at }.
const declaredGender = new Map();
// Entries nobody has touched for two days can no longer hold anything back.
setInterval(() => {
  const cutoff = Date.now() - 2 * 24 * 60 * 60 * 1000;
  for (const [id, e] of declaredGender) if ((e.at || 0) < cutoff) declaredGender.delete(id);
}, 6 * 60 * 60 * 1000).unref();

function genderPrefMet(seeker, candidate) {
  if (!seeker.prefGender || seeker.prefGender === 'any') return true;
  if (!voiceOn()) return candidate.gender === seeker.prefGender;
  const rec = store.voiceGet(candidate.clientId);
  return voiceCheck.eligible(rec, candidate.gender, voiceEnabled(rec), seeker.prefGender, !!seeker.prefVoiceChecked);
}

// Among people who pass the filter, a checked voice goes first.
function genderRankBonus(seeker, candidate) {
  if (!voiceOn() || !seeker.prefGender || seeker.prefGender === 'any') return 0;
  const rec = store.voiceGet(candidate.clientId);
  return voiceCheck.rankBonus(rec, candidate.gender, voiceEnabled(rec));
}

// The gender used for matching. "I am" can be changed freely, but a profile
// that keeps flipping it in one day stays on its earlier choice until tomorrow.
function declaredAs(clientId, wanted) {
  if (!voiceOn()) return wanted;
  const out = voiceCheck.declare(declaredGender.get(clientId), wanted);
  // `held` is read at registration to tell the person their change did not apply yet.
  declaredGender.set(clientId, { ...out.entry, held: out.held });
  return out.gender;
}

// Turning Voice check on is consent to estimates being kept; turning it off
// forgets them (complaints and an appeal are safety records and stay).
function setVoiceConsent(profile, on) {
  if (!profile) return;
  const rec = store.voiceGet(profile.clientId);
  if (voiceEnabled(rec) === on && rec) return;
  const before = voiceCheck.status(rec, profile.gender, voiceEnabled(rec));
  const next = { s: [], r: [], d: [], ...(rec || {}), on };
  if (!on) next.s = [];
  store.recordFeature(on ? 'voice_on' : 'voice_off');
  saveVoiceRec(profile, next, before);
}

// The gates no fallback, mutual heart or "Undo skip" may open: the same
// person, a block, the other pool, a pair whose media path already failed,
// an avoided country on either side, and a gender filter on either side that
// its owner has not widened for this search. Every way two people can be
// put together goes through this.
function hardGatesOk(a, b) {
  // Never match a user with themselves (e.g. two tabs of the same browser).
  if (a.clientId === b.clientId) return false;
  if (isBlockedPair(a.clientId, b.clientId)) return false;
  if (reportAvoided(a, b)) return false;
  // Tap to Talk and Tap to Chat are separate pools: a voice caller must never
  // land in a text chat and vice versa - that would put a mic-less chatter in
  // a call.
  if ((a.mode || 'talk') !== (b.mode || 'talk')) return false;
  // A pair whose last call never connected: there is no filter to relax that
  // would make that media path work, so handing them back to each other only
  // costs both of them another failed connect.
  if (pairOnCooldown(a.clientId, b.clientId, false)) return false;
  // People who chose never to meet a country read a match from it as a bug.
  if (countryAvoided(a, b.country) || countryAvoided(b, a.country)) return false;
  // A gender filter is a promise to the person who set it (see
  // RANDOM_FALLBACK_MS), so it holds on both sides until its owner widens.
  if (holdingGender(a) && !genderPrefMet(a, b)) return false;
  if (holdingGender(b) && !genderPrefMet(b, a)) return false;
  return true;
}

// Returns true if candidate's profile satisfies seeker's filters, and vice versa.
function mutuallyCompatible(seeker, candidate) {
  if (!hardGatesOk(seeker, candidate)) return false;

  // Just parted voluntarily - give them someone new first. Soft, so the random
  // fallback can still reunite them rather than leave anyone waiting on a
  // near-empty site.
  const relaxed = seeker.randomFallbackActive || candidate.randomFallbackActive;
  if (!relaxed && pairOnCooldown(seeker.clientId, candidate.clientId, true)) return false;

  // After a long wait a side's country and language preferences give way. The
  // other side's still apply, so someone who chose to keep their filters is
  // never handed a match outside them.
  if (!seeker.randomFallbackActive && !softPrefsMet(seeker, candidate)) return false;
  if (!candidate.randomFallbackActive && !softPrefsMet(candidate, seeker)) return false;
  return true;
}

// Trimmed, non-empty, at most 10, and no two that differ only by case - a
// list holding both "Music" and "music" counted double against one partner.
// Interests are free text shown to strangers (a partner, the Online now list),
// so they get the chat's rules: no links, nothing unsafe, and no run of digits
// long enough to be a phone number or a handle.
function cleanInterests(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    if (typeof raw !== 'string') continue;
    const i = textNorm.stripInvisible(raw).replace(/\s+/g, ' ').trim().slice(0, 40);
    const key = i.toLowerCase();
    if (!i || seen.has(key)) continue;
    if (containsLink(i) || UNSAFE_RE.test(i) || /\d{5,}/.test(i.replace(/[\s().+-]/g, ''))) continue;
    seen.add(key);
    out.push(i);
    if (out.length >= 10) break;
  }
  return out;
}

// Case-insensitive: "Music" typed by one person and the "music" quick-pick
// chosen by the other are the same interest, and used to score as nothing.
function sharedInterestCount(a, b) {
  const setB = new Set((b.interests || []).map((i) => i.toLowerCase()));
  return (a.interests || []).filter((i) => setB.has(i.toLowerCase())).length;
}

// Drop queue entries whose socket is gone or whose profile was cleared. These
// used to be skipped on every scan but never removed, so a queue could fill up
// with corpses that made the waiting list look busy while nobody was matchable.
function pruneQueue() {
  for (let i = waitingQueue.length - 1; i >= 0; i--) {
    const id = waitingQueue[i];
    if (!profiles.get(id) || !io.sockets.sockets.get(id)) {
      waitingQueue.splice(i, 1);
      clearWaitFallbackTimer(id);
    }
  }
}

// Feedback keeps asking for the same thing in many languages: "can't speak
// English", "someone who speaks French", "Tamil people please". A shared
// interface or browser language is a cheap, honest signal of a language both
// people can talk in, so it breaks ties. It is worth less than one shared
// interest and is never a filter, so nobody waits longer because of it.
function matchLang(chosen, acceptLanguage) {
  const pick = String(chosen || '').toLowerCase();
  if (/^[a-z]{2}$/.test(pick)) return pick;
  const parsed = audience.parseLang(acceptLanguage);
  return /^[a-z]{2}$/.test(parsed) ? parsed : null;
}

// Premium "instant rematch": a Premium member waiting in the queue is the first
// pick for whoever searches next, ahead of any interest or language score.
// It only reorders compatible candidates - filters, blocks and modes still
// decide who can be matched at all, so nobody else waits longer than a turn.
const PREMIUM_QUEUE_BONUS = 1000;

function matchScore(a, b) {
  return sharedInterestCount(a, b) * 2 + (a.lang && a.lang === b.lang ? 1 : 0)
    // Both came from a game page: they want the same thing from the call.
    + (a.playDeck && b.playDeck ? (a.playDeck === b.playDeck ? 2 : 1) : 0)
    + (b.premium ? PREMIUM_QUEUE_BONUS : 0)
    + likeBoost(b.clientId)
    + genderRankBonus(a, b) + genderRankBonus(b, a);
}

function findBestMatch(socketId) {
  const seeker = profiles.get(socketId);
  if (!seeker) return -1;
  pruneQueue();
  // Paused for dropping matches: waits in the queue, matched with nobody.
  if (churnHeld(seeker)) return -1;
  // Quarantined clients and everyone else are two separate pools.
  const seekerQuarantined = quarantined(seeker, socketId);

  // Prioritize reconnecting with a recent match if both hearted each other last time.
  for (let i = 0; i < waitingQueue.length; i++) {
    const candidateId = waitingQueue[i];
    const candidate = profiles.get(candidateId);
    if (!candidate || !io.sockets.sockets.get(candidateId)) continue;
    if (churnHeld(candidate)) continue;
    if (quarantined(candidate, candidateId) !== seekerQuarantined) continue;
    // A mutual heart may override the soft preferences (the 60s hold, preferred
    // countries, language), never the hard gates. This path used to check only
    // blocks, mode and failed holds, so a mutual heart matched someone into a
    // country they had chosen to avoid, or a Plus member filtering for women
    // with a man they had hearted on an earlier search.
    if (!hardGatesOk(seeker, candidate)) continue;
    const key = pairKey(seeker.clientId, candidate.clientId);
    const heartSet = hearts.get(key);
    if (heartSet && heartSet.has(seeker.clientId) && heartSet.has(candidate.clientId)) {
      return i;
    }
  }

  let bestIdx = -1;
  let bestScore = -Infinity;
  const now = Date.now();
  const seekerTier = TRUST_TIERS && !seekerQuarantined && waitingQueue.length >= matchModel.MIN_POOL_FOR_RANKING ? reputation.tier(seeker.clientId, now) : 'normal';
  const rankPool = !seekerQuarantined && waitingQueue.length >= matchModel.MIN_POOL_FOR_RANKING;
  const useModel = rankPool && MATCH_MODEL && matchModel.ready();
  const seekerMode = seeker.mode || 'talk';

  for (let i = 0; i < waitingQueue.length; i++) {
    const candidateId = waitingQueue[i];
    const candidate = profiles.get(candidateId);
    if (!candidate || !io.sockets.sockets.get(candidateId)) continue;
    if (churnHeld(candidate)) continue;
    if (quarantined(candidate, candidateId) !== seekerQuarantined) continue;
    if (!mutuallyCompatible(seeker, candidate)) continue;

    // Ranking preference only (see matchModel.rankScore): never skips a
    // candidate, and does nothing unless the pool is big enough to choose from.
    let adj = 0;
    if (rankPool) {
      const ct = TRUST_TIERS && !seekerQuarantined ? reputation.tier(candidate.clientId, now) : 'normal';
      const md = useModel ? matchModel.adjust(seeker, candidate, pairCtx(seeker, candidate, seekerMode, now), featBuf) : 0;
      adj = matchModel.rankAdjust(seekerTier, ct, md);
    }

    // Fair waiting and fewer repeats (see match-queue.js): the longer someone
    // has been waiting the more they count, and someone met recently counts
    // less. Both only reorder people who already passed every filter.
    const since = candidate.searchSince || candidate.queuedAt || now;
    const fair = matchQueue.waitAging(now - since) - recentPartners.penalty(seeker.clientId, candidate.clientId, now);

    const score = matchScore(seeker, candidate) + adj + fair;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

// What the search is holding out for, for the client to say so: a gender
// filter is never dropped automatically, so "Looking for women..." and a
// "Match with anyone" button ('widen-search') replace the old promise that
// everyone would be matched with anyone after ten seconds.
function searchStatus(p) {
  const g = !!p && holdingGender(p);
  return { waitingFor: g ? 'gender' : null, gender: g ? p.prefGender : null, canWiden: g };
}

// The fallback countdown is only worth showing when it would change anything:
// country or language filters set, not already relaxed, and not opted out with
// "keep waiting".
function waitingPayload(socketId) {
  const p = profiles.get(socketId);
  const counting = p && !p.randomFallbackActive && !p.keepFilters && hasRelaxableFilters(p);
  return {
    estimatedSeconds: estimatedWaitSeconds(p && p.mode),
    predicted: predictedMatch(socketId),
    fallbackInSeconds: counting && p.queuedAt
      ? Math.max(0, Math.ceil((RANDOM_FALLBACK_MS - (Date.now() - p.queuedAt)) / 1000)) : null,
    keepingFilters: !!(p && p.keepFilters && hasSoftFilters(p)),
    ...searchStatus(p),
    // True only while a free member is waiting alongside at least two other
    // people, i.e. the queue really is contended. The app uses it to show the
    // true line "Plus members are matched first" and never otherwise.
    contended: !!(p && !p.premium && waitingQueue.filter((id) => id !== socketId).length >= 2),
  };
}

// The median of what people in this pool really waited lately (see
// match-queue.js), clamped to what the sentence can say. With too few recent
// matches to go on - a quiet hour, a fresh deploy - the old guess from the
// online count stands in.
function estimatedWaitSeconds(mode) {
  const real = waitStats.median(mode === 'chat' ? 'chat' : 'talk', Date.now());
  if (real !== null) return Math.max(2, Math.min(120, Math.round(real)));
  const online = onlineCount() || 1;
  return Math.max(2, Math.min(20, Math.round(12 / Math.sqrt(online))));
}

// The search has waited RANDOM_FALLBACK_MS: relax its country and language
// preferences (never gender, see RANDOM_FALLBACK_MS) and the 60s soft hold.
// 'random-fallback' (all that older pages know) is sent only when a filter
// they can see actually relaxed, so a page whose only filter is gender is
// never told "matching you with anyone" while it is not; 'search-status' says
// precisely what happened. Returns whether anything changed.
function applyRandomFallback(socketId) {
  const p = profiles.get(socketId);
  if (!p || p.randomFallbackActive || p.keepFilters) return false;
  clearWaitFallbackTimer(socketId);
  p.randomFallbackActive = true;
  const sock = io.sockets.sockets.get(socketId);
  if (!sock) return true;
  const relaxed = [];
  if (p.includeCountries && p.includeCountries.length) relaxed.push('countries');
  if (p.prefLang) relaxed.push('lang');
  if (relaxed.length) sock.emit('random-fallback', { relaxed, ...searchStatus(p) });
  if (relaxed.length || holdingGender(p)) sock.emit('search-status', { fallback: true, relaxed, ...searchStatus(p) });
  return true;
}

// Re-run matching for a socket that is already waiting, without pulling it out
// of the queue first: tryMatch() re-queues at the back and restarts the
// fallback clock, which a waiter whose filters just changed must not pay for.
function rematchInPlace(socketId) {
  if (!waitingQueue.includes(socketId)) return;
  if (findBestMatch(socketId) !== -1) return tryMatch(socketId);
  const sock = io.sockets.sockets.get(socketId);
  if (sock) sock.emit('waiting', waitingPayload(socketId));
}

// A short id per pairing, sent with 'matched' and stamped on every relayed
// signal as `pid`, so a client can drop an offer or candidate that belongs to
// a call it has already left (older clients ignore both fields).
function newPairId() {
  return crypto.randomBytes(6).toString('hex');
}

// The shared question card in voice calls (public/play-call.js). A call
// where either person came from a game page always gets it, on that deck and
// question. Every other voice call is one trial of the call-game experiment
// (server/experiments.js): arm "a" gets the card, arm "b" is today's call
// screen, so the two can be compared on how many calls become conversations.
// CALL_GAME_SHARE=0 turns the card off for everyone but game-page players;
// 1 gives it to every call.
const CALL_GAME_SHARE = (() => {
  const v = Number(process.env.CALL_GAME_SHARE);
  return Number.isFinite(v) && v >= 0 && v <= 1 ? v : 0.5;
})();
function callGameFor(a, b, mode, bots) {
  if (mode !== 'talk' || bots) return null;
  const from = a.playDeck ? a : (b.playDeck ? b : null);
  if (from) {
    // A game page in another language (Spanish, Portuguese) for someone who
    // does not use TalkLive in that language: the call opens on its English
    // counterpart instead (a fresh question).
    const deck = games.deckFor(from.playDeck);
    const other = from === a ? b : a;
    if (deck && deck.lang !== 'en' && other.lang !== deck.lang) return { deck: games.deckFor(deck.pair).code, q: null, arm: '' };
    return { deck: from.playDeck, q: from.playQ || null, arm: '' };
  }
  // The questions are written in English: the trial runs only between two
  // people whose interface is English, so nobody is shown a card they cannot
  // read and the experiment measures the card, not a language barrier.
  if (!CALL_GAME_SHARE || (a.lang && a.lang !== 'en') || (b.lang && b.lang !== 'en')) return null;
  return { deck: 'wyr', q: null, arm: Math.random() < CALL_GAME_SHARE ? 'a' : 'b' };
}

// How a call ended, credited to the acquisition experiment each person first
// arrived through, and once per call to its call-game arm.
function noteXpOutcome(a, b, step) {
  for (const p of [a, b]) if (p && p.acq) experiments.record(store, p.acq, step);
  const game = (a && a.callGame) || (b && b.callGame);
  if (game && game.arm) experiments.record(store, `call-game.${game.arm}`, step);
}

// Put two sockets in a call. Both must be live and out of the queue already.
function pairSockets(socketId, partnerId, opts = {}) {
  const seekerSocket = io.sockets.sockets.get(socketId);
  const partnerSocket = io.sockets.sockets.get(partnerId);
  partners.set(socketId, partnerId);
  partners.set(partnerId, socketId);

  const seekerProfile = profiles.get(socketId);
  const partnerProfile = profiles.get(partnerId);
  const key = pairKey(seekerProfile.clientId, partnerProfile.clientId);
  const rematched = hearts.has(key) && hearts.get(key).size === 2;
  hearts.delete(key);

  // Stamped on both sides so disconnectPartner can measure how long the
  // conversation actually lasted, whichever side ends it.
  seekerProfile.matchedAt = Date.now();
  partnerProfile.matchedAt = seekerProfile.matchedAt;
  // Time each side spent searching, for the dashboard's wait-time view.
  const mode = seekerProfile.mode || 'talk';
  const bots = quarantined(seekerProfile, socketId);
  for (const p of [seekerProfile, partnerProfile]) {
    const since = p.searchSince || p.queuedAt || 0;
    const waited = since ? Math.max(0, Math.round((p.matchedAt - since) / 1000)) : 0;
    store.recordWait(waited, audience.bucketOf(audience.WAIT_BUCKETS, waited));
    // Only real searches feed the "usually matches in" estimate: an undo is
    // not a wait, and quarantined scripts live in their own little pool.
    if (since && !bots && !opts.undo) waitStats.add(mode, (p.matchedAt - since) / 1000, p.matchedAt);
    p.searchSince = 0;
  }
  recentPartners.note(seekerProfile.clientId, partnerProfile.clientId, seekerProfile.matchedAt);
  seekerProfile.pairId = partnerProfile.pairId = newPairId();
  // Whose gender filter chose whom, so only that person can say the filter
  // gave them the wrong match (see 'gender-feedback').
  const filtered = (a, b) => voiceOn() && holdingGender(a) && b.gender === a.prefGender;
  for (const [a, b] of [[seekerProfile, partnerProfile], [partnerProfile, seekerProfile]]) {
    a.filterMatch = filtered(a, b) ? { clientId: b.clientId, gender: b.gender, at: a.matchedAt } : null;
    a.micMuted = false;
    // "Match with anyone" was for the search that just ended.
    a.widened = false;
  }
  // Feature vector captured now, learned from when the match ends.
  seekerProfile.mPos = partnerProfile.mPos = false;
  partnerProfile.mx = null;
  seekerProfile.mx = null;
  if (!quarantined(seekerProfile, socketId)) {
    if (MATCH_MODEL) seekerProfile.mx = matchModel.features(seekerProfile, partnerProfile, pairCtx(seekerProfile, partnerProfile, mode, seekerProfile.matchedAt));
    if (TRUST_TIERS && reputation.tier(seekerProfile.clientId) === 'low' && reputation.tier(partnerProfile.clientId) === 'low') store.recordFeature('trust_low_pair');
  }
  // Quarantined pairs are counted on their own, so the dashboard's matches are people.
  store.recordFeature(quarantined(seekerProfile) ? 'bot_match' : (mode === 'chat' ? 'chat_match' : 'match'));
  const samePersonality = sharedPersonality(seekerProfile, partnerProfile);
  // `voice`: this side's device should send a voice summary this call. Asked
  // for until a few calls agree, and now and then afterwards so an estimate
  // made on someone else's voice does not vouch for a profile for months.
  const wantsVoice = (p) => {
    if (mode !== 'talk' || !voiceOn() || (p.gender !== 'male' && p.gender !== 'female')) return undefined;
    const rec = store.voiceGet(p.clientId);
    if (!voiceEnabled(rec)) return undefined;
    const est = voiceCheck.estimate(rec);
    const settled = est && est.sessions >= 3 && voiceCheck.status(rec, p.gender, true) === 'confirmed';
    return !settled || Math.random() < 0.25 ? true : undefined;
  };
  // The question card for this call (callGameFor). One object on both
  // profiles, so whichever side ends the call credits the same arm once.
  const game = callGameFor(seekerProfile, partnerProfile, mode, bots);
  seekerProfile.callGame = partnerProfile.callGame = game;
  const gameOut = game && game.arm !== 'b' ? { deck: game.deck, q: game.q || undefined } : undefined;
  if (!bots) {
    if (game && game.arm) experiments.record(store, `call-game.${game.arm}`, 'land');
    for (const p of [seekerProfile, partnerProfile]) if (p.acq) experiments.record(store, p.acq, 'match');
    // The question from the game page is for the first call only.
    for (const p of [seekerProfile, partnerProfile]) p.playQ = null;
  }
  // `filtered`: this side's gender filter picked the partner, so its call
  // screen may offer "Not who I filtered for".
  // `game`: show the shared question card on this deck (public/play-call.js).
  partnerSocket.emit('matched', { initiator: true, partner: publicProfile(seekerProfile), rematched, mode, samePersonality, sameFilms: sharedFilms(partnerProfile, seekerProfile), undo: opts.undo ? 'them' : undefined, pairId: seekerProfile.pairId, filtered: partnerProfile.filterMatch ? true : undefined, voice: wantsVoice(partnerProfile), game: gameOut });
  seekerSocket.emit('matched', { initiator: false, partner: publicProfile(partnerProfile), rematched, mode, samePersonality, sameFilms: sharedFilms(seekerProfile, partnerProfile), undo: opts.undo ? 'me' : undefined, pairId: seekerProfile.pairId, filtered: seekerProfile.filterMatch ? true : undefined, voice: wantsVoice(seekerProfile), game: gameOut });

  // Remember each other so either side can message back, call back, add or
  // report later. This used to happen for text matches only, which left every
  // voice-call partner unknown to the server: calling one back from the call
  // history, messaging them, or reporting them from their profile was refused.
  rememberPairing(seekerSocket, seekerProfile, partnerSocket, partnerProfile);
}

function tryMatch(socketId) {
  disconnectPartner(socketId);
  clearFromQueue(socketId);
  clearWaitFallbackTimer(socketId);

  const seekerSocket = io.sockets.sockets.get(socketId);
  if (!seekerSocket) return;

  const matchIdx = findBestMatch(socketId);

  if (matchIdx !== -1) {
    const partnerId = waitingQueue.splice(matchIdx, 1)[0];
    clearWaitFallbackTimer(partnerId);
    const partnerSocket = io.sockets.sockets.get(partnerId);
    if (!partnerSocket) return tryMatch(socketId);

    pairSockets(socketId, partnerId);
  } else {
    waitingQueue.push(socketId);
    const seekerProfile = profiles.get(socketId);
    if (seekerProfile) {
      seekerProfile.queuedAt = Date.now();
      // queuedAt resets whenever the fallback re-queues; this is when the
      // search itself began.
      if (!seekerProfile.searchSince) seekerProfile.searchSince = seekerProfile.queuedAt;
    }
    seekerSocket.emit('waiting', waitingPayload(socketId));

    if (seekerProfile && !seekerProfile.randomFallbackActive && !seekerProfile.keepFilters) {
      const timer = setTimeout(() => {
        waitFallbackTimers.delete(socketId);
        const p = profiles.get(socketId);
        if (!p || p.keepFilters || !waitingQueue.includes(socketId)) return;
        applyRandomFallback(socketId);
        rematchInPlace(socketId);
      }, RANDOM_FALLBACK_MS);
      waitFallbackTimers.set(socketId, timer);
    }
  }
}

// Matching used to be driven purely by two events: somebody new arriving, and a
// per-socket fallback timer firing. Miss both - a timer lost because the socket
// re-entered the queue by another path, two waiters queued a moment apart who
// only became compatible once one of them hit the fallback - and a pair could
// sit in the same short queue indefinitely while the site showed people online.
// This pass costs nothing on a queue of a few dozen and makes the queue
// self-healing: prune the dead, apply any overdue fallback, and re-run matching
// for everyone still waiting.
const QUEUE_SWEEP_MS = 3000;
function sweepQueue() {
  pruneQueue();
  // Premium waiters pick first (see PREMIUM_QUEUE_BONUS); then whoever has
  // been searching longest, so the pass itself is fair as well.
  const since = (id) => { const p = profiles.get(id); return (p && (p.searchSince || p.queuedAt)) || Infinity; };
  const order = [...waitingQueue].sort((x, y) =>
    ((profiles.get(y)?.premium ? 1 : 0) - (profiles.get(x)?.premium ? 1 : 0)) || (since(x) - since(y)));
  for (const socketId of order) {
    // Matched by an earlier iteration of this same pass.
    if (!waitingQueue.includes(socketId)) continue;
    const p = profiles.get(socketId);
    if (!p) continue;
    if (!p.randomFallbackActive && !p.keepFilters && p.queuedAt && Date.now() - p.queuedAt >= RANDOM_FALLBACK_MS) {
      applyRandomFallback(socketId);
    }
    if (findBestMatch(socketId) !== -1) tryMatch(socketId);
  }
}
setInterval(sweepQueue, QUEUE_SWEEP_MS).unref?.();

// Best guess at who the seeker will get, so the client can show a live
// "Connecting to someone in Japan…" style message before the match completes.
function predictedMatch(socketId) {
  const seeker = profiles.get(socketId);
  if (!seeker) return null;
  const candidates = [];
  for (const [sid, p] of profiles) {
    if (sid === socketId || p.clientId === seeker.clientId) continue;
    if (isBlockedPair(seeker.clientId, p.clientId) || reportAvoided(seeker, p)) continue;
    if (pairOnCooldown(seeker.clientId, p.clientId, false)) continue;
    if ((seeker.mode || 'talk') !== (p.mode || 'talk')) continue;
    candidates.push(p);
  }
  if (candidates.length === 0) return null;
  const pick = candidates[Math.floor(Math.random() * candidates.length)];
  return { countryCode: pick.country, country: pick.countryName };
}


// Reject non-string / malformed ids coming off the wire before they're used as
// Map keys or echoed to other clients.
function validId(id) {
  if (id === '__proto__' || id === 'constructor' || id === 'prototype') return null;
  return typeof id === 'string' && id.length >= 1 && id.length <= 64 ? id : null;
}

// --- Public friend IDs ------------------------------------------------------
// Everyone gets a short letters-and-digits code others can search to add them,
// like a Discord or Riot tag. An account keeps its code forever (persisted via
// store.ensureAccountFriendId). A guest gets a temporary one held only in
// memory and released shortly after their last socket goes away, so closing
// the app for good retires it; a reload inside the grace window keeps it.
//
// Account codes are 8 characters ("K7MX29QP"). Guest codes are "G-" plus 6
// ("G-4RT9KQ", canonically "G4RT9KQ"), so the two can never collide.
const FRIEND_ID_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I/L
const ACCOUNT_FRIEND_ID_LENGTH = 8;
const GUEST_FRIEND_ID_LENGTH = 6;
// Long enough for a phone to sit in the background or lose signal without its
// temporary ID changing under someone who has just been given it.
const GUEST_FRIEND_ID_GRACE_MS = 10 * 60000;
const guestFriendIds = new Map(); // clientId -> canonical guest code
const guestFriendIdOwners = new Map(); // canonical guest code -> clientId
const guestFriendIdTimers = new Map(); // clientId -> release Timeout

function randomFriendCode(length) {
  for (;;) {
    const bytes = crypto.randomBytes(length);
    let code = '';
    for (let i = 0; i < length; i += 1) code += FRIEND_ID_ALPHABET[bytes[i] % FRIEND_ID_ALPHABET.length];
    // "Numeric plus alphabetic": always at least one of each.
    if (/[A-Z]/.test(code) && /[0-9]/.test(code)) return code;
  }
}

// Whatever the user typed ("#g-4rt9kq", "K7MX 29QP") -> canonical code, or null.
function normalizeFriendId(raw) {
  if (typeof raw !== 'string') return null;
  // A chosen account ID: "alex#1234" (any case, an "@" or spaces tolerated).
  const handle = normalizeHandle(raw);
  if (handle) return handle;
  const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length === ACCOUNT_FRIEND_ID_LENGTH) return code;
  if (code.length === GUEST_FRIEND_ID_LENGTH + 1 && code[0] === 'G') return code;
  return null;
}

// --- Chosen account IDs ---------------------------------------------------
// Every account has a public ID like "alex#1234": a name of 3-20 letters,
// numbers, dots or underscores, then # and four digits. Unique across all
// accounts, shown on every profile, searchable, and changeable by its owner
// to any ID nobody else has. (The older 8-character codes still find the same
// account, so links already shared keep working.)
const HANDLE_RE = /^([a-z0-9_.]{1,20})#(\d{1,4})$/;
// The shape every ID now has, like a Riot ID: 1-16 letters, then # and 1-4
// numbers ("anakin#1101"). HANDLE_RE above stays wider only so an ID someone
// shared before this rule still looks up; accountHandle() replaces it.
const ID_RE = /^[a-z]{1,16}#\d{1,4}$/;
const ID_NAME_RE = /^[a-z]{1,16}$/;
// Names that read as the service or its staff: never handed out as an ID.
const RESERVED_HANDLES = new Set(['talklive', 'talk', 'live', 'admin', 'administrator', 'owner', 'support', 'help', 'staff', 'team', 'official', 'moderator', 'mod', 'system', 'root', 'security', 'billing', 'plus', 'anthropic']);
function normalizeHandle(raw) {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().replace(/^@/, '').replace(/\s+/g, '').toLowerCase();
  return HANDLE_RE.test(v) ? v : null;
}
function isHandle(code) {
  return typeof code === 'string' && code.includes('#');
}
function handleBaseFrom(name) {
  let base = String(name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z]/g, '').slice(0, 16);
  if (base.length < 3) base = (base + 'user').slice(0, 16);
  return base;
}
function randomDiscriminator() {
  return String(1 + crypto.randomInt(9999)).padStart(4, '0');
}
function accountHandle(usernameLower) {
  const acc = accounts.get(usernameLower);
  const base = handleBaseFrom((acc && acc.nickname) || usernameLower);
  // A crowded name falls back to a generic one rather than looping forever.
  const pick = (attempt) => `${attempt < 150 ? base : 'user'}#${randomDiscriminator()}`;
  const current = store.ensureAccountHandle(usernameLower, pick);
  if (!current || ID_RE.test(current)) return current;
  // An ID from before the letters-then-numbers rule gets a new one that fits.
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const next = pick(attempt);
    if (store.isHandleTaken(next)) continue;
    const r = store.setAccountHandle(usernameLower, next);
    if (r.ok) return r.handle;
  }
  return current;
}
// The account a searched ID belongs to (chosen ID or the older code).
function accountForFriendKey(code) {
  if (!code || isGuestFriendId(code)) return null;
  return isHandle(code) ? store.findUsernameByHandle(code) : store.findUsernameByFriendId(code);
}
// Someone's public ID, for showing on their profile: their account's chosen
// ID, or - for a guest who is here right now - their temporary one.
function publicIdOf(clientId) {
  const usernameLower = store.findUsernameByClientId(clientId);
  if (usernameLower && accounts.has(usernameLower)) return accountHandle(usernameLower);
  const guest = guestFriendIds.get(clientId);
  return guest ? displayFriendId(guest) : null;
}

function isGuestFriendId(code) {
  return !isHandle(code) && code.length === GUEST_FRIEND_ID_LENGTH + 1;
}

// How a code is shown: guests keep the dash so "temporary" reads at a glance.
function displayFriendId(code) {
  if (isHandle(code)) return code;
  return isGuestFriendId(code) ? `G-${code.slice(1)}` : code;
}

function releaseGuestFriendId(clientId) {
  const timer = guestFriendIdTimers.get(clientId);
  if (timer) clearTimeout(timer);
  guestFriendIdTimers.delete(clientId);
  const code = guestFriendIds.get(clientId);
  if (!code) return;
  guestFriendIds.delete(clientId);
  if (guestFriendIdOwners.get(code) === clientId) guestFriendIdOwners.delete(code);
}

// `fresh` means the browser started a new app session (its sessionStorage was
// empty), so a code still in its grace window belongs to the closed session.
function guestFriendIdFor(clientId, fresh) {
  const timer = guestFriendIdTimers.get(clientId);
  if (timer) {
    clearTimeout(timer);
    guestFriendIdTimers.delete(clientId);
    if (fresh) releaseGuestFriendId(clientId);
  }
  let code = guestFriendIds.get(clientId);
  if (code) return code;
  do {
    code = `G${randomFriendCode(GUEST_FRIEND_ID_LENGTH)}`;
  } while (guestFriendIdOwners.has(code));
  guestFriendIds.set(clientId, code);
  guestFriendIdOwners.set(code, clientId);
  return code;
}

function scheduleGuestFriendIdRelease(clientId) {
  if (!guestFriendIds.has(clientId) || guestFriendIdTimers.has(clientId)) return;
  const timer = setTimeout(() => {
    guestFriendIdTimers.delete(clientId);
    if (!clientSockets.has(clientId)) releaseGuestFriendId(clientId);
  }, GUEST_FRIEND_ID_GRACE_MS);
  timer.unref();
  guestFriendIdTimers.set(clientId, timer);
}

function accountFriendId(usernameLower) {
  return store.ensureAccountFriendId(usernameLower, () => randomFriendCode(ACCOUNT_FRIEND_ID_LENGTH));
}

// The profile (clientId) a code currently points at, or null.
function clientIdForFriendId(code) {
  if (!code) return null;
  if (isGuestFriendId(code)) return guestFriendIdOwners.get(code) || null;
  const usernameLower = accountForFriendKey(code);
  return usernameLower ? store.getAccountClientId(usernameLower) : null;
}

// Tell this socket its own ID: the account's permanent one when signed in,
// otherwise a temporary guest one.
function sendFriendId(socket, { fresh = false } = {}) {
  const usernameLower = socketAuth.get(socket.id);
  const profile = profiles.get(socket.id);
  if (usernameLower) {
    accountFriendId(usernameLower); // the older code still finds them
    const handle = accountHandle(usernameLower);
    // Signed in: this browser is no longer a guest, so its guest code goes.
    if (profile) releaseGuestFriendId(profile.clientId);
    if (handle) socket.emit('friend-id', { friendId: handle, temporary: false, editable: true });
    return;
  }
  if (!profile) return;
  const code = guestFriendIdFor(profile.clientId, fresh);
  socket.emit('friend-id', { friendId: displayFriendId(code), temporary: true });
}

// Events that need a registered profile and are worth delivering late rather
// than never (see the hold in the connection handler). Live, time-bound asks -
// a ring, a search - are deliberately absent: those answer 'needs-register' or
// are simply re-sent by the client.
const HOLD_UNTIL_REGISTERED = new Set([
  'friend-message', 'friend-reaction', 'friend-message-delete', 'friend-typing',
  'get-friend-chat', 'mark-messages-read', 'chat-seen', 'friend-message-received', 'get-friend-changes',
  'friend-request', 'friend-request-respond', 'cancel-friend-request',
  'remove-friend', 'rename-friend', 'block-friend', 'unblock-user', 'clear-friend-chat',
  'clear-notification', 'mark-notifications-seen', 'call-back-request-later',
  'set-status-visibility', 'set-call-availability', 'find-by-friend-id', 'voice-invite-join',
  'pin-friend', 'mute-chat', 'remove-history-entry', 'voice-check-set',
]);
const MAX_HELD_EVENTS = 40;
const HELD_EVENTS_TTL_MS = 20 * 1000;

// A socket handler that throws is a bug in that one event, not a reason to
// restart: logged for the Errors tab, capped so a client hammering the same
// broken event cannot flood the store.
const handlerErrorLog = { windowStart: 0, count: 0 };
function reportHandlerError(event, err) {
  console.error(`[socket:${event}]`, err);
  const now = Date.now();
  if (now - handlerErrorLog.windowStart > 60000) { handlerErrorLog.windowStart = now; handlerErrorLog.count = 0; }
  if (++handlerErrorLog.count > 20) return;
  store.addError({ source: 'server', message: `socket '${event}': ${String((err && err.message) || err).slice(0, 360)}`, stack: String((err && err.stack) || '').slice(0, 1500), url: '', username: '', country: '' });
}

// Per-address caps. Carrier NAT puts thousands of people behind one address,
// so these are far above anything a household or office reaches.
const MAX_SOCKETS_PER_IP = Number(process.env.MAX_SOCKETS_PER_IP) || 40;
const MAX_NEW_IDS_PER_IP_HOUR = Number(process.env.MAX_NEW_IDS_PER_IP_HOUR) || 80;
const socketsPerIp = new Map(); // ip bucket -> live sockets
const newIdsPerIp = new Map(); // ip bucket -> { first, ids: Set }
function newIdAllowed(ip, clientId) {
  const key = ipBucket(ip);
  let rec = newIdsPerIp.get(key);
  if (!rec || Date.now() - rec.first > 60 * 60000) { rec = { first: Date.now(), ids: new Set() }; newIdsPerIp.set(key, rec); }
  if (rec.ids.has(clientId)) return true;
  if (rec.ids.size >= MAX_NEW_IDS_PER_IP_HOUR) return false;
  rec.ids.add(clientId);
  if (newIdsPerIp.size > 20000) for (const [k, v] of newIdsPerIp) if (Date.now() - v.first > 60 * 60000) newIdsPerIp.delete(k);
  return true;
}

io.on('connection', (socket) => {
  const ip = getClientIp(socket);
  const ipKey = ipBucket(ip);
  const openFromIp = (socketsPerIp.get(ipKey) || 0) + 1;
  if (openFromIp > MAX_SOCKETS_PER_IP) {
    socket.disconnect(true);
    return;
  }
  socketsPerIp.set(ipKey, openFromIp);
  socket.once('disconnect', () => {
    const left = (socketsPerIp.get(ipKey) || 1) - 1;
    if (left > 0) socketsPerIp.set(ipKey, left); else socketsPerIp.delete(ipKey);
  });
  const geo = lookupGeo(ip);
  // Kept out of the online count and the Online Now rail.
  socket.data.bot = isBotUserAgent(socket.handshake.headers['user-agent']);

  // One malformed packet must never take the whole server down. Handlers
  // destructure their payload (`({ token } = {}) =>`), and a default only
  // covers `undefined`: a client sending `null` threw, the throw reached the
  // uncaughtException handler, and that exits the process - a single emit from
  // anyone dropped every call on the site. Null arguments are passed on as
  // undefined, and whatever a handler still throws is logged, not fatal.
  const listen = socket.on.bind(socket);
  socket.on = (event, handler) => listen(event, (...args) => {
    for (let i = 0; i < args.length; i++) if (args[i] === null) args[i] = undefined;
    try {
      const result = handler(...args);
      if (result && typeof result.catch === 'function') result.catch((err) => reportHandlerError(event, err));
    } catch (err) {
      reportHandlerError(event, err);
    }
  });

  // Per-socket event rate limiter (token bucket): a hostile or buggy client
  // can otherwise emit unlimited events and flood the server, spam friend
  // requests/notifications, or drown real traffic. High-frequency signalling
  // events (WebRTC 'signal', 'typing', 'game') are exempt from the strict cap
  // but still bounded generously so normal calls are never throttled.
  const RATE = { tokens: 40, last: Date.now() };
  const REFILL_PER_SEC = 25;
  const BURST_EXEMPT = new Set(['signal', 'typing', 'game', 'mic-state', 'reaction']);
  socket.use((packet, next) => {
    const now = Date.now();
    RATE.tokens = Math.min(120, RATE.tokens + ((now - RATE.last) / 1000) * REFILL_PER_SEC);
    RATE.last = now;
    const event = Array.isArray(packet) ? packet[0] : '';
    const cost = BURST_EXEMPT.has(event) ? 0.2 : 1;
    if (RATE.tokens < cost) {
      return next(new Error('rate-limited'));
    }
    RATE.tokens -= cost;
    next();
  });
  // A banned socket answers only a handful of events; the rest are dropped.
  socket.use((packet, next) => {
    if (!socket.data.ban) return next();
    const event = Array.isArray(packet) ? packet[0] : '';
    if (BANNED_EVENTS.has(event)) next();
  });
  // Swallow rate-limit errors quietly instead of disconnecting on the first
  // over-limit event, so a brief burst just drops packets rather than the call.
  socket.on('error', () => { /* rate-limited or malformed packet - ignore */ });

  // Social events that arrive before this socket has a profile are held, not
  // dropped. The client's socket.io buffer flushes everything typed while it
  // was offline the instant it reconnects - *before* its own 'register' - and
  // a register that has to ping a stale incumbent takes up to 2.5s more. Every
  // handler below starts with `profiles.get(socket.id)` and quietly returns on
  // a miss, so a message sent from a phone coming back from the background
  // vanished: the composer had cleared, nothing was stored, nothing was said.
  // Released in order once 'register' succeeds; dropped if it never does.
  const heldEvents = [];
  let heldTimer = null;
  socket.use((packet, next) => {
    const event = Array.isArray(packet) ? packet[0] : '';
    if (!HOLD_UNTIL_REGISTERED.has(event) || profiles.has(socket.id)) return next();
    if (heldEvents.length >= MAX_HELD_EVENTS) return next(new Error('not-registered'));
    heldEvents.push(next);
    if (!heldTimer) {
      heldTimer = setTimeout(() => { heldEvents.length = 0; heldTimer = null; }, HELD_EVENTS_TTL_MS);
    }
  });
  socket.releaseHeldEvents = () => {
    clearTimeout(heldTimer);
    heldTimer = null;
    const due = heldEvents.splice(0);
    for (const next of due) next();
  };

  // Maintenance mode: only the owner dashboard stays live.
  if (store.data.settings.maintenance.on) {
    socket.emit('maintenance', { message: store.data.settings.maintenance.message });
    socket.disconnect(true);
    return;
  }
  socket.emit('siteModes', store.publicModes());

  // Banned by IP: the socket is put in the banned state (no features) until the ban expires or is lifted.
  // Only the network is checked here. The device is checked when the browser
  // registers (or signs in), so that the new clientId it tries can be recorded
  // against the ban as an evasion attempt.
  refuseBanned(socket, null, null);
  socket.data.deviceId = deviceIdFrom(socket, '');

  store.recordConnection();
  store.recordPeakOnline(onlineCount());
  // A browser that says it is signed in waits for 'resume-session' before it
  // is given an ID; this records that the resume came back refused.
  let resumeRefused = false;

  // Age-assurance gate for account, friends and premium features (fix list
  // 3.1). Answers { ok: true } while the ageAssurance flag is off.
  // A moderator's friend restriction (dashboard > Bans): no sending or
  // accepting friend requests until it ends. Everything else keeps working.
  const friendRestrictionOf = () => {
    const p = profiles.get(socket.id);
    return p ? store.activeFriendRestriction(p.clientId, socketAuth.get(socket.id) || null) : null;
  };
  const friendRestrictedResult = (r) => ({
    ok: false,
    error: `You cannot add friends or send friend requests until ${new Date(r.expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.`,
    restricted: true,
    until: r.expiresAt,
  });
  const ageGate = (feature) => {
    const p = profiles.get(socket.id);
    return ageAssurance.check(feature, { clientId: p && p.clientId, country: p && p.country });
  };

  // Everything a new username + email must pass, shared by both sign-up steps
  // so a code is never sent for an account that could not be created.
  // Returns { error, errorKey?, ageCheck? } or { nickname, email }.
  const checkSignup = ({ username, password, nickname, email }, { needPassword }) => {
    const gate = ageGate('account');
    if (!gate.ok) return { error: gate.message, ageCheck: gate.reason };
    if (store.siteModes().signupsPaused) {
      return { error: 'New sign-ups are paused right now. Please try again later.', errorKey: 'modeSignupsPaused' };
    }
    if (typeof username !== 'string' || username.length < 3) {
      return { error: 'Username too short (min 3 chars).' };
    }
    if (needPassword && (typeof password !== 'string' || password.length < PASSWORD_MIN)) {
      return { error: `Password too short (min ${PASSWORD_MIN} chars).` };
    }
    // Email is required for a username + password account and is verified with
    // a one-time code before the account exists. Google accounts skip this:
    // Google has already verified the address.
    const signupEmail = normalizeEmail(email);
    if (!signupEmail) return { error: 'Enter a valid email address. We send it a code to confirm it is yours.' };
    if (store.findUsernameByEmail(signupEmail) || pendingEmails.has(signupEmail)) {
      return { error: 'That email is already used by another account.' };
    }
    if (DISPOSABLE_EMAIL.has(signupEmail.split('@')[1])) {
      return { error: 'Please use your real email address. Temporary inboxes are not accepted.' };
    }
    // Nickname is optional - the display name defaults to the username
    // (changeable later).
    let nick;
    if (typeof nickname === 'string' && nickname.trim()) {
      const n = Nick.check(nickname);
      if (!n.ok) return { error: NICK_ERRORS[n.error], errorKey: n.error };
      nick = n.value;
    } else {
      nick = Nick.clean(username) || username.slice(0, Nick.MAX_LEN);
    }
    if (!/^[A-Za-z0-9_.-]{3,24}$/.test(username)) {
      return { error: 'Username may only contain letters, numbers, dot, dash or underscore (3-24 chars).' };
    }
    // Account records are keyed by username in plain objects, where these
    // names reach Object.prototype instead of an account of their own.
    if (store.RESERVED_KEYS.has(username.toLowerCase())) {
      return { error: 'That username is already taken.' };
    }
    if (signupThrottled(ip)) {
      return { error: 'Too many accounts created from this network. Please try again later.' };
    }
    if (accounts.has(username.toLowerCase()) || pendingSignups.has(username.toLowerCase())) {
      return { error: 'That username is already taken.' };
    }
    return { nickname: nick, email: signupEmail };
  };

  // Sign-up step 1: check the details and email a 6-digit code.
  socket.on('signup-send-code', async ({ username, nickname, email, dob } = {}) => {
    const reply = (r) => socket.emit('signup-code-result', r);
    const dobErr = dobProblem(dob, socket);
    if (dobErr) return reply({ ok: false, error: DOB_ERRORS[dobErr], errorKey: dobErr });
    const autoName = typeof username !== 'string' || !username.trim();
    if (autoName) username = usernameFromEmail(normalizeEmail(email) || '');
    const checked = checkSignup({ username, nickname, email }, { needPassword: false });
    if (checked.error) return reply({ ok: false, ...checked });
    const address = checked.email;
    // See forgot-password: without SMTP a code can only go to the console,
    // which is fine in development and never allowed in production.
    if (!mail.configured() && process.env.NODE_ENV === 'production') {
      return reply({ ok: false, error: 'Email verification is not available right now. Try Google sign-up instead.' });
    }
    if (resetThrottled(ip, `signup:${address}`)) {
      return reply({ ok: false, error: 'Too many codes requested. Please wait a while before trying again.' });
    }
    noteResetRequest(ip, `signup:${address}`);
    const code = generateOtp();
    signupCodes.set(address, {
      codeHash: hashToken(code),
      username: username.toLowerCase(),
      name: username,
      expiresAt: Date.now() + RESET_CODE_TTL_MS,
      attempts: 0,
    });
    let sent = false;
    try {
      const { text, html } = signupOtpEmail(checked.nickname, code);
      if (mail.configured()) {
        sent = await mail.sendMail({ to: address, subject: `${code} is your TalkLive verification code`, text, html });
      } else {
        console.log(`[signup] SMTP not configured; verification code for ${address} is ${code}`);
        sent = true;
      }
    } catch (err) {
      console.error('[signup-send-code] failed:', err.message);
    }
    if (!sent) {
      signupCodes.delete(address);
      return reply({ ok: false, error: 'We could not send the email just now. Please try again in a few minutes.' });
    }
    store.recordFeature('signup_code_sent');
    reply({ ok: true, email: address });
  });

  // Sign-up step 2: the same details plus the emailed code. The account is
  // only created once the code matches.
  socket.on('signup', async ({ username, password, nickname, email, code, dob } = {}) => {
    const dobErr = dobProblem(dob, socket);
    if (dobErr) return socket.emit('signup-result', { ok: false, error: DOB_ERRORS[dobErr], errorKey: dobErr });
    // No username given: use the one made for this email when the code was sent.
    if (typeof username !== 'string' || !username.trim()) {
      const pending = signupCodes.get(normalizeEmail(email) || '');
      username = pending ? pending.name : '';
      if (!username) return socket.emit('signup-result', { ok: false, error: 'That code is not valid or has expired. Request a new one.', errorKey: 'signupCode' });
    }
    const checked = checkSignup({ username, password, nickname, email }, { needPassword: true });
    if (checked.error) return socket.emit('signup-result', { ok: false, ...checked });
    nickname = checked.nickname;
    const signupEmail = checked.email;
    const verdict = checkSignupCode(signupEmail, username, code);
    if (!verdict.ok) return socket.emit('signup-result', { ok: false, error: verdict.error, errorKey: 'signupCode' });
    noteSignup(ip);
    // Hashing yields the event loop, so two racing signups for the same name
    // would both pass the check above and the second would overwrite the first.
    // Reserve the name synchronously, before the first await.
    pendingSignups.add(username.toLowerCase());
    if (signupEmail) pendingEmails.add(signupEmail);
    try {
      await createAccount(username, password, nickname, signupEmail, dob);
    } finally {
      pendingSignups.delete(username.toLowerCase());
      if (signupEmail) pendingEmails.delete(signupEmail);
    }
    // The socket can go away while scrypt runs on the thread pool; emitting to a
    // dead socket is harmless but persisting a session for it is pointless work.
    if (!io.sockets.sockets.has(socket.id)) return;
    socketAuth.set(socket.id, username.toLowerCase());
    store.recordFeature('signup');
    store.upsertAccount(username.toLowerCase(), {
      username,
      nickname: nickname.slice(0, 24),
      method: 'password',
      email: signupEmail,
      emailVerified: true,
      country: geo.countryName,
      city: geo.city,
      ip,
      lastSeen: Date.now(),
    });
    rememberLoginNetwork(ip, username.toLowerCase());
    // The brand-new account gets its own fresh profile.
    const linked = linkAccountProfile(username.toLowerCase(), socket.id);
    noteNewAccountForReferral(username.toLowerCase());
    socket.emit('signup-result', {
      ok: true,
      username,
      nickname: nickname.slice(0, 24),
      email: signupEmail,
      ...linked,
      // Durable session token: the browser stores it and stays signed in
      // across page reloads, server restarts and deploys.
      sessionToken: store.createAuthSession(username.toLowerCase()),
    });
  });

  socket.on('login', async ({ username, password } = {}) => {
    if (typeof username !== 'string') username = '';
    if (typeof password !== 'string') password = '';
    username = username.trim();
    // Usernames cannot contain '@', so anything that does is the account's
    // recovery email - people remember that far more often than the handle.
    if (username.includes('@')) username = store.findUsernameByEmail(normalizeEmail(username)) || username;
    const usernameLower = username.toLowerCase();
    if (loginLockedOut(ip, usernameLower, { allowKnownNetwork: true })) {
      return socket.emit('login-result', { ok: false, error: 'Too many failed attempts. Please try again in 15 minutes.' });
    }
    const reserved = reserveLoginAttempt(ip, usernameLower);
    const account = await verifyAccount(username, password);
    if (!account) {
      return socket.emit('login-result', { ok: false, error: 'Invalid username or password.' });
    }
    loginAttemptSucceeded(ip, usernameLower, reserved);
    if (!io.sockets.sockets.has(socket.id)) return;
    // A banned account stays banned on a fresh browser or phone.
    if (refuseBanned(socket, store.getAccountClientId(usernameLower), usernameLower, () => socket.emit('login-result', {
      ok: true, banned: true, username, nickname: account.nickname, email: account.email || '',
      sessionToken: store.createAuthSession(usernameLower),
    }))) return;
    socketAuth.set(socket.id, (username || '').toLowerCase());
    store.recordFeature('login');
    store.upsertAccount((username || '').toLowerCase(), {
      username, nickname: account.nickname, country: geo.countryName, city: geo.city, ip, lastSeen: Date.now(),
    });
    rememberLoginNetwork(ip, usernameLower);
    socket.emit('login-result', {
      ok: true,
      username,
      nickname: account.nickname,
      animal: accountFaceOut(usernameLower, account),
      gender: account.gender || null,
      ageGroup: account.ageGroup || null,
      email: account.email || '',
      sessionToken: store.createAuthSession((username || '').toLowerCase()),
      // Hands this device the account's profile, so a sign-in on a new phone
      // arrives with the same friends and history as the old one.
      ...linkAccountProfile((username || '').toLowerCase(), socket.id),
    });
  });

  // Silent re-login with the durable session token the browser saved. Runs on
  // every page load / reconnect so an account is never "lost" to a reload,
  // server restart or deploy.
  socket.on('resume-session', ({ token } = {}) => {
    const usernameLower = store.getAuthSessionUser(token);
    const account = usernameLower ? accounts.get(usernameLower) : null;
    if (!account) {
      resumeRefused = true;
      socket.emit('resume-session-result', { ok: false });
      return sendFriendId(socket);
    }
    if (refuseBanned(socket, store.getAccountClientId(usernameLower), usernameLower, () => socket.emit('resume-session-result', {
      ok: true, banned: true, username: usernameLower, nickname: account.nickname, email: account.email || '',
    }))) return;
    socketAuth.set(socket.id, usernameLower);
    store.upsertAccount(usernameLower, {
      nickname: account.nickname, country: geo.countryName, city: geo.city, ip, lastSeen: Date.now(),
    });
    socket.emit('resume-session-result', {
      ok: true,
      username: usernameLower,
      nickname: account.nickname,
      animal: accountFaceOut(usernameLower, account),
      gender: account.gender || null,
      ageGroup: account.ageGroup || null,
      email: account.email || '',
      ...linkAccountProfile(usernameLower, socket.id),
    });
    sendFriendId(socket);
  });

  // Settings changed on a signed-in device are saved to the account.
  // Notification switches from the app: pushes of a kind turned off are skipped.
  socket.on('notif-prefs', ({ prefs } = {}) => {
    const me = profiles.get(socket.id);
    if (me) store.setNotifPrefs(me.clientId, prefs);
  });

  socket.on('settings-save', ({ settings, times } = {}) => {
    const usernameLower = socketAuth.get(socket.id);
    if (!usernameLower) return;
    // Cloud settings are preferences, not entitlements: a face in them is only
    // kept if this account may wear it (the face itself is the account's record).
    const cid = store.getAccountClientId(usernameLower);
    store.mergeAccountSettings(usernameLower, withoutLockedFaces(cid, settings), times && typeof times === 'object' ? times : {});
  });

  socket.on('logout', ({ token, pushToken, pushEndpoint, all } = {}) => {
    const usernameLower = socketAuth.get(socket.id);
    const me = profiles.get(socket.id);
    socketAuth.delete(socket.id);
    // Kill the durable session too, so the token in localStorage (or a stolen
    // copy of it) can't silently sign back in.
    store.deleteAuthSession(token);
    // This device stops getting the account's notifications.
    if (me) {
      if (typeof pushToken === 'string' && pushToken) store.removePushSubscription(me.clientId, 'fcm:' + pushToken.slice(0, 4096));
      if (typeof pushEndpoint === 'string' && pushEndpoint) store.removePushSubscription(me.clientId, pushEndpoint.slice(0, 4096));
    }
    // "Sign out of all devices": every session ends and every open tab or
    // phone of the account is told.
    if (all === true && usernameLower) {
      store.deleteAuthSessionsForUser(usernameLower, null);
      for (const [sid, u] of socketAuth) {
        if (u !== usernameLower || sid === socket.id) continue;
        socketAuth.delete(sid);
        const other = io.sockets.sockets.get(sid);
        if (other) other.emit('signed-out', { reason: 'all-devices' });
      }
      // A device that was offline (or kept the profile after its session
      // ended) still held the account's identity token, and with it the
      // friends, chats and Plus. Revoking it means every device, app or web,
      // comes back as a guest; signing in again hands out a fresh token.
      const accountClientId = store.getAccountClientId(usernameLower);
      if (accountClientId) {
        store.bumpIdentityEpoch(accountClientId);
        identityTokens.delete(accountClientId);
        for (const sub of store.pushSubscriptions(accountClientId).slice()) {
          store.removePushSubscription(accountClientId, sub && (sub.endpoint || sub));
        }
      }
    }
    sendFriendId(socket);
    socket.emit('logout-result', { ok: true });
  });

  socket.on('google-auth', async ({ credential, dob } = {}) => {
    const gate = ageGate('account');
    if (!gate.ok) return socket.emit('google-auth-result', { ok: false, error: gate.message, ageCheck: gate.reason });
    if (!GOOGLE_CLIENT_ID) {
      return socket.emit('google-auth-result', { ok: false, error: 'Google Sign-In is not configured on this server.' });
    }
    if (!credential || typeof credential !== 'string') {
      return socket.emit('google-auth-result', { ok: false, error: 'Missing Google credential.' });
    }
    try {
      const { username, account, profile, created } = await findOrCreateGoogleAccount(credential, { dob, socket });
      if (refuseBanned(socket, store.getAccountClientId(username.toLowerCase()), username.toLowerCase(), () => socket.emit('google-auth-result', {
        ok: true, banned: true, username, nickname: account.nickname, email: account.email || '',
        sessionToken: store.createAuthSession(username.toLowerCase()),
      }))) return;
      socketAuth.set(socket.id, username.toLowerCase());
      store.recordFeature('google_signin');
      store.upsertAccount(username.toLowerCase(), {
        username, nickname: account.nickname, method: 'google', country: geo.countryName, city: geo.city, ip, lastSeen: Date.now(),
        // The consented profile, mirrored into the analytics registry so the
        // dashboard's accounts table has it without a second lookup.
        email: profile.email || account.email || null,
        emailVerified: profile.emailVerified,
        fullName: profile.name,
        givenName: profile.givenName,
        familyName: profile.familyName,
        picture: profile.picture,
        locale: profile.locale,
        hostedDomain: profile.hostedDomain,
        googleId: profile.sub,
      });
      const linked = linkAccountProfile(username.toLowerCase(), socket.id);
      if (created) noteNewAccountForReferral(username.toLowerCase());
      socket.emit('google-auth-result', {
        ok: true,
        username,
        nickname: account.nickname,
        animal: accountFaceOut(username.toLowerCase(), account),
        gender: account.gender || null,
        ageGroup: account.ageGroup || null,
        email: account.email || '',
        sessionToken: store.createAuthSession(username.toLowerCase()),
        ...linked,
      });
    } catch (err) {
      if (err.errorKey === 'signupThrottled') return socket.emit('google-auth-result', { ok: false, error: err.message });
      if (err.errorKey && DOB_ERRORS[err.errorKey]) return socket.emit('google-auth-result', { ok: false, error: err.message, errorKey: err.errorKey });
      if (err.errorKey) return socket.emit('google-auth-result', { ok: false, error: 'New sign-ups are paused right now. Please try again later.', errorKey: err.errorKey });
      console.error('[google-auth] verification failed:', err.message);
      socket.emit('google-auth-result', { ok: false, error: 'Google sign-in failed. Please try again.' });
    }
  });

  socket.on('update-nickname', ({ nickname } = {}) => {
    const authedUsername = socketAuth.get(socket.id);
    if (!authedUsername) return socket.emit('update-nickname-result', { ok: false, error: 'Not logged in.' });
    if (typeof nickname !== 'string' || !nickname.trim()) {
      return socket.emit('update-nickname-result', { ok: false, error: 'Display name cannot be empty.' });
    }
    const nick = Nick.check(nickname);
    if (!nick.ok) return socket.emit('update-nickname-result', { ok: false, error: NICK_ERRORS[nick.error], errorKey: nick.error });
    // A rename is pushed to every friend's screen; renaming in a loop is a way
    // to spam them.
    if (!socialRateOk('rename-self', authedUsername, 10, 3600000)) return socket.emit('update-nickname-result', { ok: false, error: 'You changed your name a lot just now. Please try again later.' });
    const account = accounts.get(authedUsername);
    account.nickname = nick.value;
    persistAccount(authedUsername);
    const profile = profiles.get(socket.id);
    if (profile) {
      profile.username = account.nickname;
      refreshFriendSnapshots(profile.clientId, profile);
      for (const [fid] of friends.get(profile.clientId) || new Map()) {
        const friendSocket = getSocketByClientId(fid);
        if (friendSocket) syncClientState(friendSocket, fid);
      }
    }
    socket.emit('update-nickname-result', { ok: true, nickname: account.nickname });
  });

  // Delete account (Google Play requires it in the app). A password account
  // proves its password; a Google-only account, which has none, types DELETE.
  socket.on('delete-account', async ({ currentPassword, confirm } = {}) => {
    const authedUsername = socketAuth.get(socket.id);
    const reply = (o) => socket.emit('delete-account-result', o);
    if (!authedUsername) return reply({ ok: false, error: 'Not logged in.' });
    const account = accounts.get(authedUsername);
    if (!account) return reply({ ok: false, error: 'Not logged in.' });
    if (account.passwordHash) {
      if (loginLockedOut(ip, authedUsername, { allowKnownNetwork: true })) {
        return reply({ ok: false, error: 'Too many failed attempts. Please try again in 15 minutes.' });
      }
      const reserved = reserveLoginAttempt(ip, authedUsername);
      if (!(await verifyAccount(authedUsername, typeof currentPassword === 'string' ? currentPassword : ''))) {
        return reply({ ok: false, error: 'Password is incorrect.' });
      }
      loginAttemptSucceeded(ip, authedUsername, reserved);
    } else if (confirm !== 'DELETE') {
      return reply({ ok: false, error: 'Type DELETE to confirm.' });
    }
    const gone = store.deleteAccount(authedUsername);
    accounts.delete(authedUsername);
    if (account.googleId && googleAccounts.get(account.googleId) === authedUsername) googleAccounts.delete(account.googleId);
    const clientId = (gone && gone.clientId) || (profiles.get(socket.id) || {}).clientId;
    if (clientId) purgeSocialState(clientId);
    store.recordFeature('account_deleted');
    // Every device signed in to it is signed out now.
    signOutOtherSockets(authedUsername, socket.id);
    socketAuth.delete(socket.id);
    reply({ ok: true });
  });

  socket.on('change-password', async ({ currentPassword, newPassword } = {}) => {
    const authedUsername = socketAuth.get(socket.id);
    if (!authedUsername) return socket.emit('change-password-result', { ok: false, error: 'Not logged in.' });
    if (typeof currentPassword !== 'string') currentPassword = '';
    // Guessing the current password is a login by another name, so it is bound
    // by the same lockout - otherwise a hijacked session becomes an unmetered
    // oracle for the account's password.
    if (loginLockedOut(ip, authedUsername, { allowKnownNetwork: true })) {
      return socket.emit('change-password-result', { ok: false, error: 'Too many failed attempts. Please try again in 15 minutes.' });
    }
    if (typeof newPassword !== 'string' || newPassword.length < PASSWORD_MIN) {
      return socket.emit('change-password-result', { ok: false, error: `New password must be at least ${PASSWORD_MIN} characters.` });
    }
    const reserved = reserveLoginAttempt(ip, authedUsername);
    if (!(await verifyAccount(authedUsername, currentPassword))) {
      return socket.emit('change-password-result', { ok: false, error: 'Current password is incorrect.' });
    }
    loginAttemptSucceeded(ip, authedUsername, reserved);
    const account = accounts.get(authedUsername);
    if (!account) return socket.emit('change-password-result', { ok: false, error: 'Not logged in.' });
    const salt = crypto.randomBytes(16).toString('hex');
    account.passwordHash = await hashPassword(newPassword, salt);
    account.salt = salt;
    // A password change signs out every other device; this one gets a fresh
    // durable token so it stays logged in. The answer goes out first: the
    // writes below (a full store flush for the identity epoch) took long
    // enough on a big store that the app timed out and reported an error for
    // a change that had in fact been made.
    store.deleteAuthSessionsForUser(authedUsername, null);
    const freshToken = store.createAuthSession(authedUsername);
    signOutOtherSockets(authedUsername, socket.id);
    socket.emit('change-password-result', { ok: true, sessionToken: freshToken });
    try {
      persistAccount(authedUsername);
      rotateAccountIdentity(authedUsername, socket);
    } catch (err) {
      console.error('[auth] after password change:', err && err.message);
    }
  });

  // Set or change the address password-reset codes are sent to. Changing it is
  // as good as owning the account, so an account that has a password must
  // prove it here; an account created through Google has none to prove.
  socket.on('update-recovery-email', async ({ email, currentPassword } = {}) => {
    const authedUsername = socketAuth.get(socket.id);
    if (!authedUsername) return socket.emit('update-recovery-email-result', { ok: false, error: 'Not logged in.' });
    const account = accounts.get(authedUsername);
    if (!account) return socket.emit('update-recovery-email-result', { ok: false, error: 'Not logged in.' });

    const next = normalizeEmail(email);
    if (!next) return socket.emit('update-recovery-email-result', { ok: false, error: 'That email address does not look valid.' });

    const owner = store.findUsernameByEmail(next);
    if (owner && owner !== authedUsername) {
      return socket.emit('update-recovery-email-result', { ok: false, error: 'That email is already used by another account.' });
    }

    if (account.passwordHash) {
      if (loginLockedOut(ip, authedUsername, { allowKnownNetwork: true })) {
        return socket.emit('update-recovery-email-result', { ok: false, error: 'Too many failed attempts. Please try again in 15 minutes.' });
      }
      const reserved = reserveLoginAttempt(ip, authedUsername);
      if (!(await verifyAccount(authedUsername, typeof currentPassword === 'string' ? currentPassword : ''))) {
        return socket.emit('update-recovery-email-result', { ok: false, error: 'Current password is incorrect.' });
      }
      loginAttemptSucceeded(ip, authedUsername, reserved);
    }

    const live = accounts.get(authedUsername);
    if (!live) return socket.emit('update-recovery-email-result', { ok: false, error: 'Not logged in.' });
    // Re-check after the password hash: another account could have claimed the
    // address while scrypt was running.
    const ownerNow = store.findUsernameByEmail(next);
    if (ownerNow && ownerNow !== authedUsername) {
      return socket.emit('update-recovery-email-result', { ok: false, error: 'That email is already used by another account.' });
    }
    if (live.email !== next) live.emailVerified = false;
    live.email = next;
    persistAccount(authedUsername);
    socket.emit('update-recovery-email-result', { ok: true, email: next });
  });

  // Step 1 of "forgot password": email in, six-digit code out.
  //
  // The reply is deliberately the same whether or not the address belongs to
  // an account. Saying "no account with that email" would turn this into a
  // free membership oracle for any address someone cares to type, and this is
  // an anonymous chat product where that leak is the whole privacy promise.
  socket.on('forgot-password', async ({ email } = {}) => {
    const address = normalizeEmail(email);
    const generic = {
      ok: true,
      message: 'If that email is on an account, a 6-digit code is on its way. It expires in 10 minutes.',
    };
    if (!address) {
      return socket.emit('forgot-password-result', { ok: false, error: 'Please enter a valid email address.' });
    }
    // Without SMTP credentials there is no way to deliver a code. In
    // development that would make the whole flow untestable, so the code goes
    // to the server console instead - never in production, where NODE_ENV is
    // set by both the Dockerfile and fly.toml.
    if (!mail.configured() && process.env.NODE_ENV === 'production') {
      return socket.emit('forgot-password-result', {
        ok: false,
        error: 'Password reset by email is not available on this server right now.',
      });
    }
    if (resetThrottled(ip, address)) {
      return socket.emit('forgot-password-result', {
        ok: false,
        error: 'Too many reset requests. Please wait a while before trying again.',
      });
    }
    noteResetRequest(ip, address);

    const usernameLower = store.findUsernameByEmail(address);
    const account = usernameLower ? accounts.get(usernameLower) : null;
    if (!account) return socket.emit('forgot-password-result', generic);

    try {
      const code = generateOtp();
      await store.startPasswordReset({
        username: usernameLower,
        email: address,
        codeHash: hashToken(code),
        ttlMs: RESET_CODE_TTL_MS,
      });
      const { text, html } = otpEmail(account.nickname || usernameLower, code);
      let sent = false;
      if (mail.configured()) {
        sent = await mail.sendMail({
          to: address,
          subject: `${code} is your TalkLive password reset code`,
          text,
          html,
        });
      } else {
        console.log(`[forgot-password] SMTP not configured; reset code for ${address} is ${code}`);
        sent = true;
      }
      if (!sent) {
        return socket.emit('forgot-password-result', {
          ok: false,
          error: 'We could not send the email just now. Please try again in a few minutes.',
        });
      }
      store.recordFeature('password_reset_request');
    } catch (err) {
      console.error('[forgot-password] failed:', err.message);
      return socket.emit('forgot-password-result', {
        ok: false,
        error: 'Something went wrong starting the reset. Please try again.',
      });
    }
    socket.emit('forgot-password-result', generic);
  });

  // Step 2: check the code and hand back a short-lived token for step 3, so the
  // new password is not sent in the same message as the code.
  socket.on('verify-reset-code', async ({ email, code } = {}) => {
    const address = normalizeEmail(email);
    const digits = typeof code === 'string' ? code.replace(/\D/g, '') : '';
    const invalid = { ok: false, error: 'That code is not valid or has expired. Request a new one.' };
    if (!address || digits.length !== 6) {
      return socket.emit('verify-reset-code-result', { ok: false, error: 'Enter the 6-digit code from your email.' });
    }
    try {
      const pending = await store.findPasswordReset(address);
      if (!pending || pending.codeHash === 'consumed') {
        return socket.emit('verify-reset-code-result', invalid);
      }
      const a = Buffer.from(hashToken(digits), 'hex');
      const b = Buffer.from(pending.codeHash, 'hex');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        const attempts = await store.notePasswordResetFailure(pending.id);
        // A six-digit code is only 20 bits; without a hard attempt cap it is
        // guessable inside the ten minutes it stays alive.
        if (attempts >= RESET_MAX_ATTEMPTS) {
          await store.deletePasswordReset(pending.id);
          return socket.emit('verify-reset-code-result', {
            ok: false,
            error: 'Too many wrong codes. Please request a new one.',
          });
        }
        return socket.emit('verify-reset-code-result', {
          ok: false,
          error: `Incorrect code. ${RESET_MAX_ATTEMPTS - attempts} attempt(s) left.`,
        });
      }
      const resetToken = crypto.randomBytes(32).toString('hex');
      await store.markPasswordResetVerified(pending.id, hashToken(resetToken), RESET_TOKEN_TTL_MS);
      socket.emit('verify-reset-code-result', { ok: true, resetToken });
    } catch (err) {
      console.error('[verify-reset-code] failed:', err.message);
      socket.emit('verify-reset-code-result', { ok: false, error: 'Something went wrong. Please try again.' });
    }
  });

  // Step 3: spend the token, set the new password, and sign this device in.
  socket.on('reset-password', async ({ resetToken, newPassword } = {}) => {
    if (typeof newPassword !== 'string' || newPassword.length < PASSWORD_MIN) {
      return socket.emit('reset-password-result', { ok: false, error: `New password must be at least ${PASSWORD_MIN} characters.` });
    }
    if (typeof resetToken !== 'string' || !/^[a-f0-9]{64}$/.test(resetToken)) {
      return socket.emit('reset-password-result', { ok: false, error: 'This reset has expired. Please start again.' });
    }
    try {
      const claim = await store.consumePasswordResetToken(hashToken(resetToken));
      if (!claim) {
        return socket.emit('reset-password-result', { ok: false, error: 'This reset has expired. Please start again.' });
      }
      const usernameLower = claim.username;
      const account = accounts.get(usernameLower);
      if (!account) {
        return socket.emit('reset-password-result', { ok: false, error: 'That account no longer exists.' });
      }
      const salt = crypto.randomBytes(16).toString('hex');
      account.passwordHash = await hashPassword(newPassword, salt);
      account.salt = salt;
      persistAccount(usernameLower);
      // Whoever knew the old password (and any stale session anywhere) loses
      // access: a reset only means anything if it ends every other session.
      store.deleteAuthSessionsForUser(usernameLower, null);
      signOutOtherSockets(usernameLower, socket.id);
      rotateAccountIdentity(usernameLower, socket);
      // The failed-login lockout would otherwise keep the real owner out with
      // the password they just chose, on this device and every other one.
      clearLoginLocks(ip, usernameLower);
      store.recordFeature('password_reset_complete');
      if (!io.sockets.sockets.has(socket.id)) return;
      if (refuseBanned(socket, store.getAccountClientId(usernameLower), usernameLower, () => socket.emit('reset-password-result', {
        ok: true, banned: true, username: usernameLower, nickname: account.nickname, email: account.email || '',
        sessionToken: store.createAuthSession(usernameLower),
      }))) return;
      socketAuth.set(socket.id, usernameLower);
      store.upsertAccount(usernameLower, {
        nickname: account.nickname, country: geo.countryName, city: geo.city, ip, lastSeen: Date.now(),
      });
      rememberLoginNetwork(ip, usernameLower);
      socket.emit('reset-password-result', {
        ok: true,
        username: usernameLower,
        nickname: account.nickname,
        animal: accountFaceOut(usernameLower, account),
        gender: account.gender || null,
        ageGroup: account.ageGroup || null,
        email: account.email || '',
        sessionToken: store.createAuthSession(usernameLower),
      });
    } catch (err) {
      console.error('[reset-password] failed:', err.message);
      socket.emit('reset-password-result', { ok: false, error: 'Something went wrong. Please try again.' });
    }
  });

  socket.on('register', async (data = {}) => {
    // Only accept well-formed client IDs: they are echoed back to other users'
    // browsers inside HTML attributes (friends list, notifications), so an
    // arbitrary string here would be a stored-XSS vector.
    const rawClientId = typeof data.clientId === 'string' ? data.clientId : '';
    const clientId = /^[A-Za-z0-9_-]{8,64}$/.test(rawClientId) && validId(rawClientId) ? rawClientId : socket.id;
    const identityToken = typeof data.identityToken === 'string' ? data.identityToken : '';
    const tokenOk = !!identityToken && validIdentityToken(clientId, identityToken);
    // A wrong or missing token is only a hijack attempt when the identity is
    // *currently in use* by a live socket. Otherwise it is the ordinary case of
    // a browser whose token predates a secret change or was never stored, and
    // refusing it is far more destructive than the attack it guards against:
    // both clients respond to a refusal by throwing away their clientId, which
    // orphans that person's friends, friend chats, history and premium. So
    // refuse only a contested identity, and re-issue a token otherwise.
    if (!tokenOk && clientSockets.has(clientId) && io.sockets.sockets.get(clientSockets.get(clientId))) {
      return socket.emit('register-result', { ok: false, error: 'Client identity is already active.' });
    }
    // Nor is a missing token fine for an identity that owns something. A
    // clientId is not a secret - every stranger someone is matched with is
    // sent theirs, and so is every friend - so without this, anyone could wait
    // for a person to go offline, register as them and read their direct
    // messages, write to their friends as them and take their Plus. A browser
    // that really is that person has held the signed token since its first
    // visit; one that cannot show it gets a fresh identity, and an account
    // gets its profile back by signing in (linkAccountProfile re-issues the
    // token).
    if (!tokenOk && identityHasState(clientId)) {
      return socket.emit('register-result', { ok: false, error: 'Client identity could not be verified.', reason: 'unverified' });
    }
    // A flood of brand-new identities from one address is a script minting ids.
    if (!tokenOk && !newIdAllowed(ip, clientId)) {
      return socket.emit('register-result', { ok: false, error: 'Too many new visitors from this network. Please try again later.', reason: 'busy' });
    }
    // Captured before the identity takeover below, which clears the old entry:
    // otherwise every reconnect looked like a fresh login and re-fired the
    // "James is online" notification to all of this user's friends.
    const wasOffline = !clientSockets.has(clientId);
    const existingSocketId = clientSockets.get(clientId);
    if (existingSocketId && existingSocketId !== socket.id
      && io.sockets.sockets.has(existingSocketId)) {
      // A dropped socket is not noticed until the ping timeout expires - up to
      // pingInterval + pingTimeout (85s) later - so a phone that backgrounded
      // for a moment, switched networks, or rode out a deploy reconnects while
      // the server still believes the dead socket is live. Refusing that
      // registration was the single biggest cause of "searching forever":
      // profiles.set() below never ran, so the new socket had no profile, and
      // every 'find-partner' it sent afterwards silently no-opped. The user sat
      // in the search UI indefinitely while the online count still counted them.
      //
      // Anyone presenting a valid signed identity token is the same user, so
      // hand the identity to the live socket and drop the stale one instead of
      // turning the newcomer away.
      //
      // But "the same user" covers two very different situations, and taking
      // the identity in the wrong one is what made buttons look dead: a phone
      // reconnecting after its old socket died (take over - the old socket is
      // never coming back), and the same person with the app open in a second
      // tab (do not - kicking the other tab just makes it reconnect and kick
      // this one straight back, and whichever tab is losing that exchange has a
      // socket that keeps dropping, so everything it sends is silently buffered
      // and every button in it does nothing).
      //
      // Asking the incumbent to answer a ping tells the two apart exactly: a
      // dead socket cannot reply. An older client that does not know the ping
      // also cannot, so it is treated as dead - which is simply the behaviour
      // this had before.
      const incumbent = io.sockets.sockets.get(existingSocketId);
      const incumbentAlive = (tokenOk && incumbent && !data.takeover)
        ? await new Promise((resolve) => {
          let settled = false;
          let giveUp = null;
          const done = (alive) => { if (!settled) { settled = true; clearTimeout(giveUp); resolve(alive); } };
          // A socket whose connection is already closing cannot answer: do
          // not make the phone that is replacing it wait to find that out.
          if (!incumbent.connected || (incumbent.conn && incumbent.conn.readyState !== 'open')) return done(false);
          try {
            incumbent.timeout(1200).emit('identity-ping', (err) => done(!err));
          } catch (_) { done(false); }
          giveUp = setTimeout(() => done(false), 1500);
        })
        : false;

      // The ping can take 2.5s. A socket that dropped meanwhile has already
      // run its disconnect cleanup, so a profile set now would never be
      // removed and would count as someone online forever.
      if (!socket.connected) return;

      if (!tokenOk || incumbentAlive) {
        // `reason` lets the client say something true instead of retrying into
        // a loop: the foreground tab re-registers with takeover, the background
        // one waits until it is looked at again.
        return socket.emit('register-result', {
          ok: false,
          error: 'Client identity is already active.',
          reason: incumbentAlive ? 'active-elsewhere' : 'contested',
        });
      }

      const stale = io.sockets.sockets.get(existingSocketId);
      if (stale) {
        // The stale socket may be half of a call that is still flowing peer to
        // peer: hand it to this socket below (resumeParked) instead of ending it.
        if (!parkPairing(existingSocketId, profiles.get(existingSocketId))) disconnectPartner(existingSocketId);
        clearFromQueue(existingSocketId);
        clearWaitFallbackTimer(existingSocketId);
        profiles.delete(existingSocketId);
        stale.disconnect(true);
      }
      clientSockets.delete(clientId);
    }
    if (data.notifPrefs && typeof data.notifPrefs === 'object') store.setNotifPrefs(clientId, data.notifPrefs);
    const issuedIdentityToken = signIdentity(clientId);
    identityTokens.set(clientId, issuedIdentityToken);
    identityTokenSeen.set(clientId, Date.now());
    // Banned by persistent clientId: refuse until the ban expires or is lifted.
    socket.data.deviceId = deviceIdFrom(socket, data.deviceId);
    if (refuseBanned(socket, clientId, null)) return;
    rememberDevice(clientId, socket.data.deviceId);
    if (geo.country === 'XX') Object.assign(geo, placeFromHints(data.timezone, socket.handshake.headers['accept-language']));
    const premium = isPremium(clientId);
    // Free-tier caps enforced server-side: gender preference and country lists
    // beyond the free limit are premium-only.
    const countryCap = premium ? 50 : FREE_LIMITS.countries;
    const sanitizeCountryList = (list) => (Array.isArray(list) ? list.filter((c) => typeof c === 'string').slice(0, countryCap) : []);
    const prev = profiles.get(socket.id);
    // A signed-in socket always shows the account's saved display name.
    const authedAccount = socketAuth.get(socket.id) ? accounts.get(socketAuth.get(socket.id)) : null;
    const chosenName = (authedAccount && Nick.clean(authedAccount.nickname)) || Nick.clean(data.nickname);
    // A signed-in person's avatar is saved with the account, so it follows them.
    let sentAnimal = sanitizeFace(data.animal);
    let sentAvatar = sanitizeAvatar(data.avatar);
    // A locked face is only accepted if it is the one already worn; anything
    // else falls back to what this person had (see faceAllowed).
    if (!faceAllowed(clientId, sentAnimal, premium) || !faceAllowed(clientId, sentAvatar, premium)) {
      const tried = faceKey(sentAvatar) || faceKey(sentAnimal);
      const heldNow = store.heldFace(clientId) || null;
      const held = heldNow && faceAllowed(clientId, heldNow, premium) ? heldNow : freeFaceOf(tried);
      sentAnimal = held.startsWith('a:') ? held.slice(2) : held;
      sentAvatar = held;
    }
    // Plus faces only last as long as Plus does (and come back with it).
    const lookFix = reconcilePlusFace(clientId, sentAnimal, sentAvatar);
    if (lookFix.change) { sentAnimal = lookFix.animal; sentAvatar = lookFix.avatar; }
    // Last line of defence: whatever got here, a face this person may not wear
    // is never stored, noted or shown.
    if (!faceAllowed(clientId, sentAnimal, premium)) sentAnimal = freeFaceOf(faceKey(sentAnimal)).replace(/^a:/, '');
    if (!faceAllowed(clientId, sentAvatar, premium)) sentAvatar = freeFaceOf(faceKey(sentAvatar));
    store.noteFace(clientId, faceKey(sentAvatar) || faceKey(sentAnimal) || '');
    const sentGender = audience.normGender(data.gender);
    const sentAge = audience.normAge(data.ageGroup);
    if (authedAccount && ((sentGender !== 'unspecified' && authedAccount.gender !== sentGender)
      || (sentAge !== 'unspecified' && authedAccount.ageGroup !== sentAge))) {
      if (sentGender !== 'unspecified') authedAccount.gender = sentGender;
      if (sentAge !== 'unspecified') authedAccount.ageGroup = sentAge;
      persistAccount(socketAuth.get(socket.id));
    }
    // The invite reward unlocks one legendary face: the first one worn.
    if (sentAnimal && !premium && isPlusFace(sentAnimal)) store.setPlusLookFace(clientId, faceKey(sentAnimal));
    if (authedAccount && sentAnimal && authedAccount.animal !== sentAnimal) {
      authedAccount.animal = sentAnimal;
      persistAccount(socketAuth.get(socket.id));
    }
    // A Plus face swapped for a free one (or put back) is written to the account
    // that owns this profile too - even when this socket is not signed in - so
    // other people's friend rows and profile sheets show the same face.
    if (lookFix.change && sentAnimal) {
      const ownerName = store.findUsernameByClientId(clientId);
      const ownerAcc = ownerName && accounts.get(ownerName);
      if (ownerAcc && ownerAcc.animal !== sentAnimal) { ownerAcc.animal = sentAnimal; persistAccount(ownerName); }
    }
    patterns.onConnect({ ip: getClientIp(socket), clientId, username: chosenName || '' });
    profiles.set(socket.id, {
      clientId,
      deviceId: socket.data.deviceId || null,
      // Only for keeping reported pairs apart (reportAvoided); not the quarantine's address.
      netAddr: getClientIp(socket),
      // A name saved before the nickname rules is tidied rather than refused.
      username: chosenName || guestNameFor(clientId),
      country: geo.country,
      countryName: geo.countryName,
      city: geo.city,
      // Echoed to other people (online list, owner dashboard) and compared in
      // matching, so only the three values the UI offers are kept.
      gender: declaredAs(clientId, (authedAccount && authedAccount.gender && audience.normGender(data.gender) === 'unspecified') ? authedAccount.gender : audience.normGender(data.gender)),
      // Self-reported in Settings, never verified; only used for the owner's
      // aggregate audience analytics.
      ageGroup: (authedAccount && authedAccount.ageGroup && audience.normAge(data.ageGroup) === 'unspecified') ? authedAccount.ageGroup : audience.normAge(data.ageGroup),
      device: audience.parseUA(socket.handshake.headers['user-agent']).device,
      prefGender: premium && (data.prefGender === 'male' || data.prefGender === 'female') ? data.prefGender : 'any',
      // "Voice-checked only": with a gender preference, match only people whose
      // voice check agreed with the gender they picked themselves.
      prefVoiceChecked: premium && voiceOn() && data.prefVoiceChecked === true,
      includeCountries: sanitizeCountryList(data.includeCountries),
      excludeCountries: sanitizeCountryList(data.excludeCountries),
      randomFallbackActive: false,
      mode: 'talk',
      interests: cleanInterests(data.interests).slice(0, premium ? 10 : FREE_LIMITS.interests),
      // `m1`-`f5` are the gendered busts; `a:<animal>` is a spirit-animal
      // avatar, validated against the same list the picker is built from so a
      // client cannot store an animal that does not exist.
      // The app sends a character face in `animal` ("c:wizard"); show it as the avatar.
      avatar: sentAvatar || (String(sentAnimal || '').startsWith('c:') ? sentAnimal : null),
      animal: sanitizeAnimal(sentAnimal),
      // Which page this socket lives on. /chat is text only, and call-backs
      // must not ring or force-pair it (see canTakeCall).
      surface: data.surface === 'chat' ? 'chat' : 'call',
      // A /chat page that can show a ringing call and hand the answer over to
      // the voice page. Older cached /chat pages don't send it and are not rung.
      ringable: data.surface === 'chat' && data.ringable === true,
      // Echoed to partners, so only a short, real IANA zone is kept.
      timezone: typeof data.timezone === 'string' && data.timezone.length <= 64
        && isValidTimezone(data.timezone) ? data.timezone : null,
      // The interface language the person chose (or their browser's), used only
      // to break ties in matching - see matchScore().
      lang: matchLang(data.lang, socket.handshake.headers['accept-language']),
      // "Speaks" filter: match only people whose language is this one.
      prefLang: typeof data.prefLang === 'string' && /^[a-z]{2}$/.test(data.prefLang) ? data.prefLang : null,
      // Premium members jump the matching queue (see PREMIUM_QUEUE_BONUS).
      premium,
      // "Keep waiting" survives a re-register mid-search (saving filters).
      keepFilters: !!(prev && prev.keepFilters),
      // The acquisition experiment this browser first arrived through, if any
      // (server/experiments.js): its searches, matches and conversations are
      // counted against that experiment. Only registered tags are kept.
      acq: experiments.cleanTag(data.acq),
    });
    // Re-registering the same socket (saving filters or a new avatar
    // mid-search, the app's register() after any settings change) replaces the
    // profile object, and the search and call state on it used to go with it:
    // a text-chat searcher came back in the voice pool while still sitting in
    // the queue, the fallback clock and wait time were lost, and a live call
    // lost its start time. Carry the session state over; only the person's
    // details and filters are new.
    if (prev) {
      const now = profiles.get(socket.id);
      for (const k of SESSION_FIELDS) if (prev[k] !== undefined) now[k] = prev[k];
    }
    clientSockets.set(clientId, socket.id);
    socket.emit('contact-consent', { on: store.hasContactConsent(clientId) });
    // Voice check is switched with 'voice-check-set'. Registration can only
    // turn it on (how apps before 3.10 said so): cached pages from before
    // this feature send `voiceCheck: false` on every visit, which must not
    // undo a choice made on another device.
    if (voiceOn()) {
      if (data.voiceCheck === true) setVoiceConsent(profiles.get(socket.id), true);
      const held = declaredGender.get(clientId);
      sendVoiceView(socket, profiles.get(socket.id), held && held.held ? { genderHeld: true } : null);
    }
    {
      const p = profiles.get(socket.id);
      const ua = audience.parseUA(socket.handshake.headers['user-agent']);
      store.recordPerson(clientId, {
        gender: audience.normGender(p.gender),
        age: p.ageGroup,
        device: ua.device,
        os: ua.os,
        browser: ua.browser,
        lang: audience.parseLang(socket.handshake.headers['accept-language']),
        lifecycle: audience.lifecycleOf(clientId),
        interests: p.interests,
      });
    }
    // The device's own copy of these switches wins: it is what the person
    // last saw and set. The stored copy covers the time they are away.
    if (typeof data.hideStatus === 'boolean' && !!statusHidden.get(clientId) !== data.hideStatus) {
      statusHidden.set(clientId, data.hideStatus);
      if (data.hideStatus) lastSeen.delete(clientId);
      persistSocial();
    }
    if (typeof data.acceptCalls === 'boolean' && acceptsCalls(clientId) !== data.acceptCalls) {
      callsOpen.set(clientId, data.acceptCalls);
      persistSocial();
    }

    socket.emit('profile', {
      username: profiles.get(socket.id).username,
      country: geo.countryName,
      countryCode: geo.country,
      city: geo.city,
      ...ownExtras(clientId),
    });

    socket.emit('premium-status', premiumStatusPayload(clientId, premium));
    if (lookFix.change) socket.emit('profile-look', ownLook(clientId, lookFix.change === 'ended' ? 'plus-ended' : 'plus-restored'));
    armPremiumTimer(clientId);
    socket.emit('identity-token', { clientId, token: issuedIdentityToken });
    socket.emit('engage-state', Engage.view(store.engageGet(clientId), { tz: profiles.get(socket.id).timezone, plus: isPremium(clientId) }));
    // Unacknowledged owner warnings. Checked again shortly after, because a
    // signed-in person's account is attached by its own event, which can land
    // after 'join'; the page ignores a warning it is already showing.
    sendPendingWarnings(socket);
    sendPendingFeedbackReplies(socket);
    setTimeout(() => {
      if (!socket.connected) return;
      sendPendingWarnings(socket);
      sendPendingFeedbackReplies(socket);
    }, 3000).unref?.();

    // Referrals. The code travels in ?ref= on the landing URL and is held in the
    // browser until registration, because the person clicking the link has no
    // clientId until then. Claiming only records the attribution - the reward is
    // counted later, once they have made an account and had a real
    // conversation (see settleReferral).
    const inviteCode = typeof data.referralCode === 'string' ? data.referralCode.slice(0, 16) : '';
    if (inviteCode) {
      const owner = store.claimReferral(clientId, inviteCode, { net: referralNet(ip) });
      if (owner) store.recordFeature('referral_claimed');
    }
    socket.emit('referral-status', store.referralStats(clientId));
    // Positive acknowledgement, not just the failure case: a client that was
    // mid-search when its socket dropped needs to know the new socket carries a
    // profile again before it re-enters the queue.
    socket.data.ack = Array.isArray(data.caps) && data.caps.includes('ack');
    socket.emit('register-result', { ok: true, now: Date.now() });
    // Back within the grace window of a dropped call: carry on with it.
    if (parkedPairings.has(clientId)) resumeParked(socket, clientId);
    // Back too late: the page still shows the chat, so say it ended.
    else if (typeof data.pairId === 'string' && data.pairId && !partners.has(socket.id)) socket.emit('partner-left', { reason: 'away' });
    refreshFriendSnapshots(clientId, profiles.get(socket.id));
    syncClientState(socket, clientId);
    deliverPendingTo(clientId);
    // A signed-in browser gets its account ID from 'resume-session' instead,
    // so it is never handed a guest code it would drop a moment later.
    if (socketAuth.get(socket.id) || !data.signedIn || resumeRefused) {
      sendFriendId(socket, { fresh: data.freshSession === true && wasOffline });
    }

    // "James from UK is online": tell each online friend this user just came
    // online (only on a genuine offline→online transition, and never when the
    // user hides their status). Also re-sync their friend lists so the green
    // dot flips live.
    const awayFor = Date.now() - (lastSeen.get(clientId) || 0);
    if (wasOffline && !statusHidden.get(clientId)) {
      const me = profiles.get(socket.id);
      // Back from a blip, not from being away: the dot still flips below, but
      // nobody gets told again that someone who never really left is here.
      const friendsToTell = awayFor >= FRIEND_ONLINE_QUIET_MS ? friends.get(clientId) || new Map() : new Map();
      for (const [fid] of friendsToTell) {
        const friendSocket = getSocketByClientId(fid);
        if (!friendSocket) continue;
        friendSocket.emit('friend-online', {
          clientId,
          username: me.username,
          countryCode: me.country,
          country: me.countryName,
        });
      }
      // Friends who are away and talk to this user the most get a push.
      if (awayFor >= FRIEND_ONLINE_QUIET_MS) pushTopContactOnline(clientId, me.username);
      // Flip the dot on for friends and for anyone who has them in their
      // recent matches, so "message back" shows them online.
      resyncWatchers(clientId);
    }
    markActive(clientId);
    broadcastOnlinePeopleSoon();
    // Anything sent while this socket had no profile runs now, in order.
    socket.releaseHeldEvents();
  });

  // Codes are minted on demand rather than for every visitor: the overwhelming
  // majority of people never open the share panel, and a code per anonymous
  // visit would grow the store without ever being used.
  socket.on('get-referral-link', () => {
    const profile = profiles.get(socket.id);
    if (!profile) return;
    const code = store.referralCodeFor(profile.clientId);
    if (!code) return;
    socket.emit('referral-status', store.referralStats(profile.clientId));
  });

  // --- Points, levels and covers (server/progress.js, spec sections 2 and 4) ---
  const progressView = (clientId) => progress.view(clientId, { hasAccount: !!store.findUsernameByClientId(clientId), deviceKey: deviceKeyOf(socket) });
  socket.on('progress-get', (ack) => {
    const me = profiles.get(socket.id);
    if (!me || typeof ack !== 'function') return;
    ack(progressView(me.clientId));
  });
  socket.on('progress-claim', (ack) => {
    const me = profiles.get(socket.id);
    if (!me || typeof ack !== 'function') return;
    if (!socialRateOk('progress-claim', me.clientId, 10, 60000)) return ack({ ok: false, reason: 'wait' });
    // One claim per device a day, whichever profile it is made under.
    const r = progress.claim(me.clientId, { deviceKey: deviceKeyOf(socket) });
    if (!r.ok) return ack(r);
    store.recordFeature('progress_claim');
    ack({ ...progressView(me.clientId), ok: true });
    pushProgress(me.clientId);
  });
  socket.on('progress-redeem', (payload, ack) => {
    const me = profiles.get(socket.id);
    if (typeof ack !== 'function') return;
    if (!me) return ack({ ok: false, reason: 'invalid' });
    if (!socialRateOk('progress-redeem', me.clientId, 10, 10 * 60000)) return ack({ ok: false, reason: 'invalid' });
    const usernameLower = store.findUsernameByClientId(me.clientId);
    const acc = usernameLower && accounts.get(usernameLower);
    const entry = usernameLower ? registryEntry(usernameLower) : null;
    const r = progress.redeem(me.clientId, payload && payload.code, {
      verified: isVerifiedAccount(acc),
      accountCreatedAt: entry && entry.createdAt,
      ownerHasAccount: (owner) => !!store.findUsernameByClientId(owner),
      // The same checks that stop an invite from a friend's own network or
      // device counting for the inviter (see referralOwnerNets).
      // One redeem per device ever, and at most 5 per network a day: a pile of
      // accounts made on one phone or one connection must not farm invite points.
      refuse: () => {
        if (!store.data.claimDevices) store.data.claimDevices = {};
        const dk = deviceKeyOf(socket);
        const dev = dk ? `redeem:${dk}` : '';
        const net = `redeemnet:${referralNet(getClientIp(socket))}`;
        const t = Date.now();
        if (dev && store.data.claimDevices[dev]) return 'same-device';
        const n = store.data.claimDevices[net];
        if (n && t - n.at < 86400000 && n.n >= 5) return 'rate';
        return null;
      },
      sameDevice: (owner) => {
        const mine = new Set([referralNet(getClientIp(socket)), ...referralOwnerNets(me.clientId)]);
        if (referralOwnerNets(owner).some((n) => mine.has(n))) return true;
        const theirs = deviceIdOfClient(owner);
        return !!(socket.data.deviceId && theirs && socket.data.deviceId === theirs);
      },
    });
    if (!r.ok) return ack({ ok: false, reason: r.reason });
    {
      const t = Date.now();
      const cd = store.data.claimDevices;
      const dk = deviceKeyOf(socket);
      if (dk) cd[`redeem:${dk}`] = { by: me.clientId, at: t };
      const nk = `redeemnet:${referralNet(getClientIp(socket))}`;
      cd[nk] = cd[nk] && t - cd[nk].at < 86400000 ? { n: cd[nk].n + 1, at: cd[nk].at } : { n: 1, at: t };
      store.save();
    }
    store.recordFeature('progress_redeem');
    ack({ ok: true, points: r.points });
    pushProgress(me.clientId);
    pushProgress(r.owner);
  });
  // Covers: free solids and gradients for everyone, animated ones with Plus.
  socket.on('set-cover', (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const me = profiles.get(socket.id);
    if (!me) return reply({ ok: false, reason: 'invalid' });
    if (!socialRateOk('set-cover', me.clientId, 30, 60000)) return reply({ ok: false, reason: 'invalid' });
    const cover = payload && typeof payload.cover === 'string' ? payload.cover : '';
    if (cover && !FREE_COVERS.has(cover) && !PLUS_COVERS.has(cover)) return reply({ ok: false, reason: 'invalid' });
    if (PLUS_COVERS.has(cover) && !isPremium(me.clientId)) return reply({ ok: false, reason: 'plus' });
    if (cover) store.data.covers[me.clientId] = cover; else delete store.data.covers[me.clientId];
    store.save();
    reply({ ok: true, cover: cover || null });
    emitToClient(me.clientId, 'profile-look', ownLook(me.clientId, 'cover'));
    resyncWatchers(me.clientId);
  });

  // "Show badges on my profile": off hides badges from everyone else.
  socket.on('show-badges', (payload, ack) => {
    if (typeof payload === 'function') { ack = payload; payload = {}; }
    const reply = typeof ack === 'function' ? ack : () => {};
    const me = profiles.get(socket.id);
    if (!me) return reply({ ok: false, reason: 'invalid' });
    if (!socialRateOk('show-badges', me.clientId, 30, 60000)) return reply({ ok: false, reason: 'invalid' });
    const on = !(payload && payload.on === false);
    if (on) delete store.data.hideBadges[me.clientId]; else store.data.hideBadges[me.clientId] = true;
    store.save();
    reply({ ok: true, on });
    emitToClient(me.clientId, 'badges', { ...Badges.badgesFor(store, me.clientId), badgesHidden: !on });
    resyncWatchers(me.clientId);
  });

  // Active-talk report (spec section 10) and the "Still here" answer.
  socket.on('voice-activity', (payload) => { noteVoiceActivity(socket, payload); });
  socket.on('still-here', () => {
    const me = profiles.get(socket.id);
    if (!me || !partners.has(socket.id) || !me.pairId) return;
    const now = Date.now();
    if (socket.stillAt && now - socket.stillAt < 1000) return;
    socket.stillAt = now;
    const st = callActivity.get(me.pairId);
    if (!st || st.paused || !st.warnedAt) return;
    noteCallLife(st);
  });

  // Give the just-connected client its initial count right away, then tell
  // everyone (including it) the new total.
  sendOnlineCountTo(socket);
  broadcastOnlineCount();

  // Searches and skips cost a scan of the queue each. A token bucket per
  // socket (match-queue.js: a burst of 20, then one a second) stops a script
  // from spinning the matcher, while someone hammering Next never runs dry.
  // Refused like any other search the server will not run, so every client
  // already stops and says so instead of retrying into a loop.
  const searchBucket = matchQueue.createTokenBucket({}, Date.now());
  const searchAllowed = () => {
    if (searchBucket.take(Date.now())) return true;
    store.recordFeature('search_rate_limited');
    socket.emit('search-refused', { reason: 'searchTooFast', retryIn: searchBucket.retryIn() });
    return false;
  };

  socket.on('captcha-token', async (token) => {
    const profile = profiles.get(socket.id);
    if (!profile || !TURNSTILE_ON || typeof token !== 'string' || !token) return;
    if (!socialRateOk('captcha', profile.clientId, 10, 600000)) return;
    const ok = await verifyTurnstile(token, getClientIp(socket));
    if (ok) captchaPassed.set(profile.clientId, Date.now() + CAPTCHA_PASS_MS);
    if (captchaPassed.size > 50000) captchaPassed.clear();
    socket.emit(ok ? 'captcha-ok' : 'captcha-failed');
  });

  socket.on('find-partner', (opts = {}) => {
    const profile = profiles.get(socket.id);
    if (!profile) {
      // No profile means registration never completed on this socket (it raced
      // ahead of 'register', or an identity clash refused it). Dropping the
      // search on the floor left the user watching the search animation with
      // nothing happening on the server. Tell them to register again so the
      // client can retry instead of hanging.
      socket.emit('needs-register');
      return;
    }
    // Banned users can never connect to anyone until the ban is lifted.
    if (refuseBanned(socket, profile.clientId, null)) return;
    if (TURNSTILE_ON && !(captchaPassed.get(profile.clientId) > Date.now())
      && !establishedAccount(socket.id) && !isPremium(profile.clientId)) {
      socket.emit('captcha-required');
      return;
    }
    // Quarantined scripts get no partner at all: they wait forever.
    if (quarantined(profile, socket.id)) { store.recordFeature('bot_search'); return; }
    let mode = (opts && opts.mode === 'chat') ? 'chat' : 'talk';
    // Restricted profile (fix list 3.1, age-band signal): text-only. Only ever
    // set when the ageBandSignal flag is on and a signal reported an under-18
    // band, so this is dead code until then.
    const restrictions = ageAssurance.restrictionsFor(profile.clientId);
    if (restrictions && !restrictions.voice && mode === 'talk') {
      socket.emit('age-restricted', { feature: 'voice' });
      mode = 'chat';
    }
    const refused = modeRefusal(socket, mode);
    if (refused) return socket.emit('search-refused', { reason: refused });

    // The client re-sends its search when one goes unanswered (a socket that
    // reconnected, a registration that had not landed). If this socket is
    // already queued in the same pool, that request is a duplicate: re-running
    // tryMatch() for it would pull it out of the queue, push it to the back and
    // reset the random-match fallback clock, so a client re-asserting a healthy
    // search would keep starving itself. Just re-send the waiting state.
    if (waitingQueue.includes(socket.id) && (profile.mode || 'talk') === mode) {
      socket.emit('waiting', waitingPayload(socket.id));
      return;
    }

    if (!searchAllowed()) return;

    // Which pool this search joins: 'talk' (voice call) or 'chat' (text only).
    // Sticky on the profile so skip/auto-next re-searches stay in the same pool.
    profile.mode = mode;
    // The spirit animal rides along with every search, so picking a different
    // one mid-session applies to the very next match without a re-register
    // round trip. `null` (nothing picked) is a valid value, hence the
    // property check rather than a truthiness one.
    if (Object.prototype.hasOwnProperty.call(opts, 'animal')) {
      const animal = sanitizeAnimal(opts.animal);
      if (animal !== profile.animal && faceAllowed(profile.clientId, animal, isPremium(profile.clientId))) {
        profile.animal = animal;
        if (animal) store.recordFeature('animal_picked');
      }
    }
    store.recordFeature(quarantined(profile, socket.id) ? 'bot_search' : (profile.mode === 'chat' ? 'chat_search' : 'search'));
    // A search started from a game page (/play/...) carries its deck, and the
    // first one the question it was on: the call opens on that question, and
    // two people who came to play meet each other first (matchScore).
    if (opts && Object.prototype.hasOwnProperty.call(opts, 'deck')) {
      const deck = mode === 'talk' ? games.deckFor(opts.deck) : null;
      const q = Number(opts.q);
      profile.playDeck = deck ? deck.code : null;
      profile.playQ = deck && Number.isInteger(q) && deck.byId.has(q) ? q : null;
      if (deck) store.recordFeature('play_search');
    }
    if (profile.acq) experiments.record(store, profile.acq, 'start');
    // A fresh, explicit search starts with the full set of filters again.
    profile.randomFallbackActive = false;
    profile.keepFilters = false;
    profile.widened = false;
    tryMatch(socket.id);
  });

  // "Match with anyone": drop this person's own Men/Women filter for the
  // current search only. Their country and language preferences, and every
  // hard gate (avoided countries, blocks, the other side's own filters), are
  // untouched. The next search starts with the gender filter again.
  socket.on('widen-search', () => {
    const profile = profiles.get(socket.id);
    if (!profile || !waitingQueue.includes(socket.id) || !holdingGender(profile)) return;
    if (!searchAllowed()) return;
    profile.widened = true;
    store.recordFeature('widen_search');
    rematchInPlace(socket.id);
  });

  // "Keep my filters": stop (or undo) the random fallback for this search.
  socket.on('keep-filters', () => {
    const profile = profiles.get(socket.id);
    if (!profile) return;
    profile.keepFilters = true;
    profile.randomFallbackActive = false;
    clearWaitFallbackTimer(socket.id);
    if (waitingQueue.includes(socket.id)) socket.emit('waiting', waitingPayload(socket.id));
  });

  // People online per country, for the filter panel's suggestion chips.
  // Aggregate only, and crawlers and hidden people are left out.
  socket.on('country-counts', (ack) => {
    if (typeof ack !== 'function') return;
    const me = profiles.get(socket.id);
    if (!me || !socialRateOk('country-counts', me.clientId, 20, 60000)) return ack({});
    const seen = new Set();
    const counts = {};
    for (const [socketId, p] of profiles) {
      if (seen.has(p.clientId) || isBotSocket(socketId) || statusHidden.get(p.clientId)) continue;
      seen.add(p.clientId);
      if (!p.country || p.country === 'XX') continue;
      counts[p.country] = (counts[p.country] || 0) + 1;
    }
    ack(counts);
  });

  socket.on('skip', (opts = {}) => {
    // The client emits 'skip' both for a deliberate "next stranger" tap and for
    // an involuntary advance - a call whose media never arrived, a reconnect
    // that ran out of time. Only the latter says anything about the pair, and
    // it says a lot: keep the two of them apart instead of looping them
    // through the same dead connection.
    const failed = !!(opts && opts.failed);
    const skippedId = partners.get(socket.id);
    const skipped = skippedId ? profiles.get(skippedId) : null;
    disconnectPartner(socket.id, { failed });
    const profile = profiles.get(socket.id);
    // For Premium "Undo skip": who was just skipped, and when.
    if (profile) profile.lastSkipped = !failed && skipped ? { clientId: skipped.clientId, at: Date.now() } : null;
    if (profile) { profile.randomFallbackActive = false; profile.widened = false; }
    const refused = modeRefusal(socket, (profile && profile.mode) || 'talk');
    if (refused) return socket.emit('search-refused', { reason: refused });
    // Ending the call above is always allowed; only the new search is limited.
    if (!searchAllowed()) return;
    // Everyone skips straight to the next stranger. The free tier used to be
    // held back ~5s here, which cost far more than it earned: the client also
    // emits 'skip' for involuntary advances (a call whose media never arrived,
    // a failed reconnect), so the people the delay punished hardest were the
    // ones whose calls were already failing - a 20s watchdog and then another
    // 5s of dead air before they could even try again.
    tryMatch(socket.id);
  });

  // Premium "Undo skip": bring back the person just skipped, if they are still
  // looking for someone. Answers with the reason when it cannot.
  socket.on('undo-skip', (ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const me = profiles.get(socket.id);
    if (!me) return reply({ ok: false, reason: 'gone' });
    if (!isPremium(me.clientId)) return reply({ ok: false, reason: 'premium' });
    const last = me.lastSkipped;
    if (!last || Date.now() - last.at > UNDO_SKIP_MS) return reply({ ok: false, reason: 'expired' });
    const otherId = clientSockets.get(last.clientId);
    const other = otherId ? profiles.get(otherId) : null;
    // The person may have changed since the skip: blocked, filtered for a
    // gender this one is not, avoiding this country. Undo used to check only
    // blocks and mode, so it could pair two people their own filters ruled
    // out. The other side's search must also still be one this fits.
    if (!other || !waitingQueue.includes(otherId) || partners.has(otherId)
      || !hardGatesOk(me, other)
      || quarantined(me, socket.id) !== quarantined(other, otherId)) {
      return reply({ ok: false, reason: 'busy' });
    }
    me.lastSkipped = null;
    disconnectPartner(socket.id);
    clearFromQueue(socket.id);
    clearFromQueue(otherId);
    clearWaitFallbackTimer(socket.id);
    clearWaitFallbackTimer(otherId);
    store.recordFeature('undo_skip');
    store.recordFeatureUser('undo_skip', me.clientId);
    pairSockets(socket.id, otherId, { undo: true });
    reply({ ok: true });
  });

  // A browser's own streak and passport from before they lived here, carried
  // over once per profile (capped: see Engage.merge).
  // TalkLive Plus: bring back a streak that just broke (server/engage.js restore).
  socket.on('streak-restore', (ack) => {
    const me = profiles.get(socket.id);
    const reply = typeof ack === 'function' ? ack : () => {};
    if (!me) return reply({ ok: false });
    if (!isPremium(me.clientId)) return reply({ ok: false, reason: 'premium' });
    const { rec, ok, count } = Engage.restore(store.engageGet(me.clientId), { tz: me.timezone, plus: isPremium(me.clientId) });
    if (!ok) return reply({ ok: false, reason: 'not-restorable' });
    store.engageSet(me.clientId, rec);
    store.recordFeature('streak_restore');
    emitToClient(me.clientId, 'engage-update', { state: Engage.view(rec, { tz: me.timezone, plus: isPremium(me.clientId) }) });
    reply({ ok: true, count });
  });

  socket.on('engage-merge', (local = {}) => {
    const me = profiles.get(socket.id);
    if (!me) return;
    const current = Engage.normalise(store.engageGet(me.clientId));
    if (current.merged) return socket.emit('engage-state', Engage.view(current, { tz: me.timezone, plus: isPremium(me.clientId) }));
    const rec = Engage.merge(current, local, { tz: me.timezone });
    // Only a browser that actually had something spends the one carry-over.
    const had = (local.passport && local.passport.length) || (local.streak && local.streak.count);
    if (had) rec.merged = true;
    store.engageSet(me.clientId, rec);
    socket.emit('engage-state', Engage.view(rec, { tz: me.timezone, plus: isPremium(me.clientId) }));
  });

  // People who hearted you. Premium sees who; everyone else sees how many.
  socket.on('get-likes', (ack) => {
    if (typeof ack !== 'function') return;
    const me = profiles.get(socket.id);
    if (!me) return ack({ count: 0, list: [] });
    // Someone this person blocked (or who blocked them) is not shown as a admirer: it
    // would hand back the very contact the block was meant to end.
    const list = store.likesFor(me.clientId).filter((l) => !isBlockedPair(me.clientId, l.from));
    if (!isPremium(me.clientId)) {
      return ack({ count: list.length, locked: true, countries: list.slice(0, 5).map((l) => l.country) });
    }
    ack({
      count: list.length,
      list: list.slice(0, 30).map((l) => ({
        clientId: l.from,
        username: l.username,
        countryCode: l.country,
        at: l.at,
        online: clientSockets.has(l.from) && !statusHidden.get(l.from),
      })),
    });
  });

  // Like the person you just met (current partner, or anyone in recent history).
  // Two likes make a match: both get 'like-match' and become friends.
  socket.on('like-partner', (payload, ack) => {
    if (typeof payload === 'function') { ack = payload; payload = {}; }
    const reply = typeof ack === 'function' ? ack : () => {};
    const me = profiles.get(socket.id);
    if (!me) return reply({ ok: false, reason: 'not-registered' });
    const target = validId(payload && payload.clientId);
    if (!target || target === me.clientId) return reply({ ok: false, reason: 'invalid' });
    if (!socialRateOk('like-partner', me.clientId, 20, 60000) || !socialRateOk('like-partner-day', me.clientId, 300, 24 * 3600000)) return reply({ ok: false, reason: 'rate' });
    const partnerSock = partners.get(socket.id);
    const partnerProfile = partnerSock ? profiles.get(partnerSock) : null;
    const recent = (chatHistory.get(me.clientId) || []).some((e) => e.clientId === target);
    if (!recent && !(partnerProfile && partnerProfile.clientId === target)) return reply({ ok: false, reason: 'not-recent' });
    reply(recordLike(me, target));
  });

  // The likes badge and the "who liked you" list. `count` = likes received in
  // the last 30 days that are not a match yet; `people` only for Plus.
  // --- Stories: text + emoji + GIFs for friends, gone after 24 hours ---------
  socket.on('stories-get', (ack) => {
    if (typeof ack !== 'function') return;
    const me = profiles.get(socket.id);
    if (!me || !socialRateOk('stories-get', me.clientId, 60, 60000)) return ack({ ok: false, people: [] });
    ack({ ok: true, people: storiesFeed(me.clientId) });
  });
  socket.on('story-post', (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const me = profiles.get(socket.id);
    if (!me) return reply({ ok: false, error: 'Not connected.' });
    if (!ageGate('friends').ok) return reply({ ok: false, error: 'Stories are not available.' });
    if (!socialRateOk('story-post', me.clientId, 10, 10 * 60000)) return reply({ ok: false, error: 'Too many stories. Try again in a few minutes.' });
    const r = stories.post({ clientId: me.clientId, name: me.username, avatar: liveAvatarFor(me.clientId, null) }, payload);
    if (!r.ok) return reply(r);
    reply({ ok: true, id: r.story.id });
    notifyStoryFriends(me.clientId);
  });
  socket.on('story-delete', ({ id } = {}, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const me = profiles.get(socket.id);
    if (!me || typeof id !== 'string') return reply({ ok: false });
    const ok = stories.remove(me.clientId, id);
    reply({ ok });
    if (ok) notifyStoryFriends(me.clientId);
  });
  socket.on('story-seen', ({ clientId, id } = {}) => {
    const me = profiles.get(socket.id);
    const owner = validId(clientId);
    if (!me || !owner || typeof id !== 'string') return;
    if (!socialRateOk('story-seen', me.clientId, 120, 60000)) return;
    if (stories.markSeen(me.clientId, owner, id)) {
      const s = getSocketByClientId(owner);
      if (s) s.emit('stories-changed', { clientId: owner });
    }
  });

  // Instagram-style answers to a friend's story: a heart (the author sees it in
  // the viewer list), a quick emoji reaction or a written reply. Reactions and
  // replies arrive in the author's inbox thread with a preview of the story.
  const STORY_EMOJI = ['😂', '😮', '😍', '😢', '👏', '🔥', '🎉', '💯', '❤️'];
  socket.on('story-like', ({ clientId, id, on } = {}, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const me = profiles.get(socket.id);
    const owner = validId(clientId);
    if (!me || !owner || typeof id !== 'string') return reply({ ok: false });
    if (!socialRateOk('story-like', me.clientId, 60, 60000)) return reply({ ok: false });
    const changed = stories.like(me.clientId, owner, id, on !== false);
    reply({ ok: true, liked: on !== false });
    if (changed) {
      store.recordFeature('story_like');
      const s = getSocketByClientId(owner);
      if (s) s.emit('stories-changed', { clientId: owner });
    }
  });
  function storyAnswer(me, owner, id, kind, text, emoji) {
    const s = stories.find(owner, id);
    if (!s || !stories.canSee(me.clientId, owner) || owner === me.clientId) return 'gone';
    if (!canOpenThread(me.clientId, owner) || isBlockedPair(me.clientId, owner)) return 'unreachable';
    if (kind === 'react') stories.noteReaction(me.clientId, owner, id, emoji);
    else stories.noteReaction(me.clientId, owner, id, null);
    const snap = stories.snapshot(owner, s, kind, emoji);
    deliverFriendMessage(socket, me, owner, { text, gif: null, id: null, replyTo: null, story: snap }, null);
    store.recordFeature(kind === 'react' ? 'story_react' : 'story_reply');
    const os = getSocketByClientId(owner);
    if (os) os.emit('stories-changed', { clientId: owner });
    return null;
  }
  socket.on('story-react', ({ clientId, id, emoji } = {}, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const me = profiles.get(socket.id);
    const owner = validId(clientId);
    if (!me || !owner || typeof id !== 'string' || !STORY_EMOJI.includes(emoji)) return reply({ ok: false });
    if (!ageGate('friends').ok || !socialRateOk('story-answer', me.clientId, 30, 60000)) return reply({ ok: false, error: 'rate' });
    const err = storyAnswer(me, owner, id, 'react', emoji, emoji);
    reply(err ? { ok: false, error: err } : { ok: true });
  });
  socket.on('story-reply', ({ clientId, id, text } = {}, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const me = profiles.get(socket.id);
    const owner = validId(clientId);
    const clean = typeof text === 'string' ? textNorm.stripInvisible(text).trim().slice(0, 1000) : '';
    if (!me || !owner || typeof id !== 'string' || !clean) return reply({ ok: false });
    if (!ageGate('friends').ok || !socialRateOk('story-answer', me.clientId, 30, 60000)) return reply({ ok: false, error: 'rate' });
    if (containsLink(clean)) return reply({ ok: false, error: 'link' });
    if (UNSAFE_RE.test(clean)) return reply({ ok: false, error: 'unsafe' });
    const err = storyAnswer(me, owner, id, 'reply', clean, null);
    reply(err ? { ok: false, error: err } : { ok: true });
  });

  socket.on('likes-summary', (ack) => {
    if (typeof ack !== 'function') return;
    const me = profiles.get(socket.id);
    if (!me) return ack({ count: 0, matches: 0, people: [] });
    ack(likesSummary(me.clientId));
  });

  // Personal online-status visibility: hides this user's status only from
  // their added friends. Never affects the global online-user count.
  // Top 3 films on a profile. With no clientId, it is this user's own list.
  socket.on('get-fav-films', ({ clientId } = {}) => {
    const me = profiles.get(socket.id);
    if (!me || !socialRateOk('get-fav-films', me.clientId, 120, 60000)) return;
    const target = clientId === undefined ? me.clientId : validId(clientId);
    if (!target) return;
    const films = isBlockedPair(me.clientId, target) ? [] : shownFilms(target);
    socket.emit('fav-films', { clientId: target, films, self: target === me.clientId, max: target === me.clientId ? (isPremium(me.clientId) ? FILM_MAX : FILM_FREE) : undefined });
  });

  socket.on('set-fav-films', ({ films } = {}) => {
    const me = profiles.get(socket.id);
    const reply = (r) => socket.emit('set-fav-films-result', r);
    if (!me) return;
    if (!socialRateOk('set-fav-films', me.clientId, 30, 10 * 60000)) {
      return reply({ ok: false, error: 'Too many changes. Try again later.' });
    }
    const picks = [];
    const max = isPremium(me.clientId) ? FILM_MAX : FILM_FREE;
    for (const f of Array.isArray(films) ? films.slice(0, 10) : []) {
      if (picks.length === max) break;
      const film = cleanFilm(f);
      if (film && !picks.some((p) => p.t === film.t && p.id === film.id)) picks.push(film);
    }
    // A free profile that saved three while on Plus keeps the other two
    // stored (hidden), so they come back if Plus does.
    const kept = max < FILM_MAX ? store.getFavFilms(me.clientId).slice(max) : [];
    const all = picks.concat(kept.filter((k) => !picks.some((p) => p.t === k.t && p.id === k.id))).slice(0, FILM_MAX);
    store.setFavFilms(me.clientId, all);
    store.recordFeature('fav_films');
    reply({ ok: true, films: picks, max });
  });

  // Settings > Privacy > "Save contact info I share". Opt-in; off erases.
  socket.on('set-contact-consent', ({ on } = {}) => {
    const profile = profiles.get(socket.id);
    if (!profile) return;
    store.setContactConsent(profile.clientId, on === true);
    socket.emit('contact-consent', { on: store.hasContactConsent(profile.clientId) });
  });

  socket.on('set-status-visibility', ({ hidden } = {}) => {
    const profile = profiles.get(socket.id);
    if (!profile) return;
    statusHidden.set(profile.clientId, !!hidden);
    // Whatever "last seen" was recorded before going invisible must not be
    // what everyone sees the moment this person disconnects.
    if (hidden) lastSeen.delete(profile.clientId);
    persistSocial();
    // Re-sync everyone who sees this user's dot - friends and recent matches -
    // so going invisible (or coming back) shows up live.
    resyncWatchers(profile.clientId);
  });

  // "Receive incoming calls": when off, friends can still message but their
  // call-backs are refused instead of ringing this device.
  socket.on('set-call-availability', ({ accept } = {}) => {
    const profile = profiles.get(socket.id);
    if (!profile) return;
    callsOpen.set(profile.clientId, accept !== false);
    persistSocial();
  });

  socket.on('leave', (opts) => {
    // Hanging up is a skip too, as far as "Undo skip" is concerned.
    const leftId = partners.get(socket.id);
    const left = leftId ? profiles.get(leftId) : null;
    const me = profiles.get(socket.id);
    // Only a Cancel pressed on the search screen (the person never saw the
    // match) takes the pairing back; a quick skip of someone seen must keep
    // them in history so they can still be reported.
    const cancelled = !!(opts && opts.cancelled) && undoCancelledPairing(socket.id);
    if (me && left && !cancelled) me.lastSkipped = { clientId: left.clientId, at: Date.now() };
    disconnectPartner(socket.id);
    noteSearchAbandoned(socket.id);
    clearFromQueue(socket.id);
    clearWaitFallbackTimer(socket.id);
  });

  const REPORTS_PER_HOUR = 10; // in-call and profile reports share this budget
  socket.on('report', (payload = {}) => {
    const partnerId = partners.get(socket.id);
    const seeker = profiles.get(socket.id);
    const partner = partnerId ? profiles.get(partnerId) : null;
    const reason = typeof payload.reason === 'string' ? payload.reason.slice(0, 40) : 'unspecified';
    const detail = typeof payload.detail === 'string' ? payload.detail.slice(0, 300) : '';
    if (seeker && partner) {
      const reportKey = `${seeker.clientId}|${partner.clientId}`;
      const now = Date.now();
      // Reports against many different people are what a script (or a grudge)
      // produces. Past the hourly cap the person is just moved on, exactly as for
      // a repeat report, so nothing tells a script it has been limited.
      if (!socialRateOk('report', seeker.clientId, REPORTS_PER_HOUR, 3600000)
        || now - (reportCooldowns.get(reportKey) || 0) < 24 * 60 * 60 * 1000) {
        disconnectPartner(socket.id);
        return tryMatch(socket.id);
      }
      reportCooldowns.set(reportKey, now);
      noteReportAvoid(reportIdentity(seeker, socket.id), reportIdentity(partner, partnerId));
      blockPair(seeker.clientId, partner.clientId);
      const partnerSocket = io.sockets.sockets.get(partnerId);
      const reportedIp = partnerSocket ? getClientIp(partnerSocket) : null;
      store.recordFeature('report');
      reputation.note(partner.clientId, 'reported', { reporter: seeker.clientId });
      const rec = store.addReport({
        reporter: { clientId: seeker.clientId, username: seeker.username, country: seeker.countryName, city: seeker.city },
        reported: { clientId: partner.clientId, username: partner.username, country: partner.countryName, city: partner.city, ip: reportedIp, deviceId: partner.deviceId || null },
        reason,
        detail,
      });
      if (reason === 'underage') checkUnderage(rec.reported);
      const totalReports = store.reportCountFor(partner.clientId);
      console.log(`[report] ${seeker.username} reported ${partner.username} - reason: ${reason}${detail ? ` - "${detail}"` : ''} (total reports: ${totalReports})`);
      // No email alert for user reports: they arrive far too often to be useful
      // in an inbox. Every report is still recorded above and reviewable in the
      // owner dashboard at /owner.
      // The old "3 reports = 30-minute ban" rule is gone: reports now go
      // through the auto-mod, which weighs how genuine each one is and only
      // ever warns; bans are the owner's call from its review queue.
      automod.onReport({
        reportId: rec.id,
        reporter: { clientId: seeker.clientId, account: socketAuth.get(socket.id) || null, ip: getClientIp(socket), username: seeker.username, country: seeker.countryName },
        reported: { clientId: partner.clientId, account: socketAuth.get(partnerId) || null, ip: reportedIp, deviceId: partner.deviceId || null, username: partner.username, country: partner.countryName },
        reason, detail,
        seconds: partner.matchedAt ? Math.round((Date.now() - partner.matchedAt) / 1000) : null,
      });
    }
    disconnectPartner(socket.id);
    tryMatch(socket.id);
  });

  // Reporting someone you are not currently in a call with (from their profile
  // in the friends panel). Same record, same cooldown and same mutual block as
  // an in-call report - it just has no call to end, so it never touches
  // matchmaking. Reports are only accepted about people this user actually
  // knows: an arbitrary clientId would let anyone file reports against
  // strangers they picked out of thin air.
  socket.on('report-user', ({ targetClientId, reason, detail } = {}) => {
    const me = profiles.get(socket.id);
    targetClientId = validId(targetClientId);
    if (!me || !targetClientId || targetClientId === me.clientId) return;
    // Anyone with a standing connection, or who sent this user a request: the
    // profile sheet offers Report on all of them.
    const known = (friends.get(me.clientId) || new Map()).get(targetClientId)
      || (chatHistory.get(me.clientId) || []).find((h) => h.clientId === targetClientId)
      || (friendRequests.get(me.clientId) || new Map()).get(targetClientId)
      || (knowsEachOther(me.clientId, targetClientId) ? {} : null);
    if (!known) return;
    const reportKey = `${me.clientId}|${targetClientId}`;
    const now = Date.now();
    if (!socialRateOk('report', me.clientId, REPORTS_PER_HOUR, 3600000)) return;
    if (now - (reportCooldowns.get(reportKey) || 0) < 24 * 60 * 60 * 1000) return;
    reportCooldowns.set(reportKey, now);
    // Same outcome as blocking them from this screen: the friendship goes and
    // the pair is blocked, which is what "you will also stop seeing each
    // other" in the confirmation promises.
    endPairingWith(socket.id, targetClientId);
    noteReportAvoid(reportIdentity(me, socket.id), reportIdentityOf(targetClientId));
    blockPair(me.clientId, targetClientId);
    const targetSocketId = clientSockets.get(targetClientId);
    const targetSocket = targetSocketId ? io.sockets.sockets.get(targetSocketId) : null;
    const targetProfile = targetSocketId ? profiles.get(targetSocketId) : null;
    store.recordFeature('report');
    reputation.note(targetClientId, 'reported', { reporter: me.clientId });
    const rec = store.addReport({
      reporter: { clientId: me.clientId, username: me.username, country: me.countryName, city: me.city },
      reported: {
        clientId: targetClientId,
        username: (targetProfile && targetProfile.username) || known.username || '',
        country: (targetProfile && targetProfile.countryName) || '',
        city: (targetProfile && targetProfile.city) || '',
        ip: targetSocket ? getClientIp(targetSocket) : null,
        deviceId: (targetProfile && targetProfile.deviceId) || deviceIdOfClient(targetClientId),
      },
      reason: typeof reason === 'string' ? reason.slice(0, 40) : 'profile',
      detail: typeof detail === 'string' ? detail.slice(0, 300) : '',
    });
    if (rec.reason === 'underage') checkUnderage(rec.reported);
    console.log(`[report] ${me.username} reported ${targetClientId} from a profile (total reports: ${store.reportCountFor(targetClientId)})`);
    automod.onReport({
      reportId: rec.id,
      reporter: { clientId: me.clientId, account: socketAuth.get(socket.id) || null, ip: getClientIp(socket), username: me.username, country: me.countryName },
      reported: {
        clientId: targetClientId, account: targetSocketId ? socketAuth.get(targetSocketId) || null : null,
        ip: targetSocket ? getClientIp(targetSocket) : null, deviceId: rec.reported.deviceId || null, username: rec.reported.username, country: rec.reported.country,
      },
      reason: rec.reason, detail: rec.detail, seconds: null,
    });
    syncClientState(socket, me.clientId);
    // The other side's friends list has lost someone too.
    if (targetSocket) syncClientState(targetSocket, targetClientId);
  });

  // Post-call thumbs up / down, answering a 'rate-prompt'. One answer per
  // prompt, only for a conversation this socket actually had.
  // "I understand" on an owner warning. Only the person it was sent to can
  // acknowledge it; anything else is ignored.
  socket.on('owner-warning-ack', (payload = {}) => {
    const p = profiles.get(socket.id);
    if (!p || typeof payload.id !== 'string') return;
    store.acknowledgeWarning(payload.id, p.clientId, socketAuth.get(socket.id));
  });

  // "Got it" on an owner reply to this person's feedback.
  socket.on('feedback-reply-ack', (payload = {}) => {
    const p = profiles.get(socket.id);
    if (!p || typeof payload.id !== 'string') return;
    store.acknowledgeFeedbackReply(payload.id, p.clientId, socketAuth.get(socket.id));
  });

  // One quality summary per voice call, measured by the browser (see
  // reportCallQuality in public/app.js). Numbers only, clamped; at most one per
  // 20 seconds per connection so a tampered client cannot flood the totals.
  socket.on('call-quality', (q = {}) => {
    const now = Date.now();
    if (socket.data.lastQualityAt && now - socket.data.lastQualityAt < 20000) return;
    const n = (v, max) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(0, Number(v))) : null);
    const samples = n(q.samples, 100000);
    if (!samples || samples < 3) return;
    socket.data.lastQualityAt = now;
    store.recordCallQuality({
      rttMs: n(q.rttMs, 10000),
      lossPct: n(q.lossPct, 100) || 0,
      jitterMs: n(q.jitterMs, 10000),
      poorShare: n(q.poorShare, 1) || 0,
      relay: q.relay === true,
    });
  });

  socket.on('rate-call', (payload = {}) => {
    const p = profiles.get(socket.id);
    const pending = p && p.pendingRating;
    if (!pending || typeof payload.t !== 'string' || payload.t !== pending.token) return;
    p.pendingRating = null;
    if (Date.now() - pending.at > RATE_WINDOW_MS) return;
    if (payload.v !== 'up' && payload.v !== 'down') return;
    store.recordRating(payload.v === 'up', {
      gender: audience.normGender(p.gender),
      age: audience.normAge(p.ageGroup),
      lenBucket: pending.lenBucket,
    });
  });

  // User-submitted product feedback. Logged for the operator; kept lightweight
  // (no storage layer yet) but rate-limited implicitly by being a manual action.
  socket.on('feedback', (payload = {}) => {
    const text = typeof payload.text === 'string' ? payload.text.trim().slice(0, 1000) : '';
    if (!text) return;
    const p = profiles.get(socket.id);
    // Each submission is stored forever and shows on the owner's dashboard: a few
    // an hour per person, and a looser cap per network so a script that mints
    // identities cannot fill it either.
    if (!socialRateOk('feedback', p ? p.clientId : socket.id, 6, 3600000) || !socialRateOk('feedback-ip', ipKey, 30, 3600000)) return;
    const who = p ? `${p.username} (${p.country})` : socket.id;
    // Which surface it was sent from - Settings, or the landing screen's
    // "still under development" notice. Both land in the same dashboard list;
    // the tag is what makes "what do first-time visitors say" answerable.
    const source = payload.source === 'dev-notice' ? 'dev-notice' : payload.source === 'problem' ? 'problem' : 'settings';
    console.log(`[feedback:${source}] from ${who}: ${text}`);
    store.recordFeature('feedback');
    // clientId/account are what let the owner reply from the dashboard.
    store.addFeedback({
      username: p ? p.username : 'Unknown', country: p ? p.countryName : '', city: p ? p.city : '', text, source,
      clientId: p ? p.clientId : null, account: socketAuth.get(socket.id) || null,
    });
    // Ordinary feedback has no alert (it is reviewed in /owner). A problem
    // report does: a push to the owner's phone and an email, at most one per
    // person every two minutes.
    if (source === 'problem') {
      const now = Date.now();
      if (now - (socket.data.lastProblemAt || 0) < 120000) return;
      socket.data.lastProblemAt = now;
      const device = typeof payload.device === 'string' ? payload.device.slice(0, 200) : '';
      push.send('owner:support', {
        topic: 'problem:' + (p ? p.clientId : socket.id),
        title: `Problem report from ${p ? p.username : 'someone'}`,
        body: text.slice(0, 120),
        url: '/owner#feedback',
        tag: 'problem',
      }).catch(() => {});
      if (mail.configured()) {
        mail.sendMail({
          to: CONTACT_TO,
          subject: `[Problem report] ${p ? p.username : 'Unknown'}`,
          text: `From: ${who}${socketAuth.get(socket.id) ? ` (account: ${socketAuth.get(socket.id)})` : ' (guest)'}\nDevice: ${device || 'unknown'}\n\n${text}\n\nDashboard: ${OWNER_URL || ''}#feedback`,
        }).catch(() => {});
      }
    }
  });

  // Client-side JS errors reported by the browser for the Errors dashboard tab.
  socket.on('client-error', (payload = {}) => {
    const message = typeof payload.message === 'string' ? payload.message.slice(0, 400) : '';
    if (!message) return;
    // A page stuck in an error loop reports it thousands of times; the Errors tab
    // needs a sample, not all of them.
    if (!socialRateOk('client-error', ipKey, 30, 600000)) return;
    // Same filter as public/error-reporter.js. Repeated here because app.js is
    // served immutable for a year: browsers still running a cached copy from
    // before that filter existed would otherwise keep filling the Errors tab
    // with browser-extension and in-app-webview noise.
    const stack = typeof payload.stack === 'string' ? payload.stack.slice(0, 1500) : '';
    if (isErrorNoise(message, stack)) return;
    const p = profiles.get(socket.id);
    // Logged to the dashboard's Errors tab only; no email.
    store.addError({
      source: 'client',
      message,
      stack,
      url: typeof payload.url === 'string' ? payload.url.slice(0, 200) : '',
      username: p ? p.username : 'Unknown',
      country: p ? p.countryName : '',
    });
  });

  // Only the four buttons on the call screen (public/index.html .reaction-btn).
  const CALL_REACTIONS = new Set(['like', 'laugh', 'clap', 'heart']);
  // The shared question card (public/play-call.js). Only a deck and a
  // question id cross between the two people, never text, and only real deck
  // questions pass (games.validCard), so there is nothing here to moderate.
  // play-card: "show us this question"; play-pick: "my answer is 0 or 1".
  const playRelay = (event, valid) => (data) => {
    const partnerId = partners.get(socket.id);
    const me = profiles.get(socket.id);
    if (!partnerId || !me || !me.callGame || me.callGame.arm === 'b') return;
    const now = Date.now();
    if (!me.playWindow || now - me.playWindow.at > 10000) me.playWindow = { at: now, n: 0 };
    if (++me.playWindow.n > 12) return;
    const msg = valid(data);
    if (!msg) return;
    io.to(partnerId).emit(event, msg);
    const game = me.callGame;
    if (event === 'play-card' && !game.used) {
      // Counted once per call: calls in which the card was actually used.
      game.used = true;
      store.recordFeature('play_call_used');
      if (game.arm) experiments.record(store, `call-game.${game.arm}`, 'engage');
    }
    if (event === 'play-pick') {
      const deck = games.deckFor(msg.deck);
      games.castVote(store, deck, msg.id, msg.choice, me.country, `c:${me.clientId}`, 'call');
    }
  };
  socket.on('play-card', playRelay('play-card', games.validCard));
  socket.on('play-pick', playRelay('play-pick', games.validPick));

  socket.on('reaction', (reaction) => {
    const partnerId = partners.get(socket.id);
    const seeker = profiles.get(socket.id);
    const partner = partnerId ? profiles.get(partnerId) : null;
    if (!partnerId || !seeker || !partner || !CALL_REACTIONS.has(reaction)) return;
    // A held-down button or a script could flood the partner's screen and the
    // feature counts; a person taps a few times a second at most.
    const now = Date.now();
    if (!seeker.reactWindow || now - seeker.reactWindow.at > 5000) seeker.reactWindow = { at: now, n: 0 };
    if (++seeker.reactWindow.n > 12) return;
    store.recordFeature(reaction === 'heart' ? 'heart_reaction' : 'reaction');
    if (reaction === 'heart') store.recordFeatureUser('heart_reaction', seeker.clientId);
    io.to(partnerId).emit('reaction', reaction);

    if (reaction === 'heart') {
      const key = pairKey(seeker.clientId, partner.clientId);
      if (!hearts.has(key)) hearts.set(key, new Set());
      const set = hearts.get(key);
      const wasMutual = set.size === 2;
      if (!set.has(seeker.clientId)) reputation.note(partner.clientId, 'heart', { from: seeker.clientId });
      markMatchPositive(seeker, partner);
      set.add(seeker.clientId);
      // Stamped so the sweeper can retire it. A heart is only consumed if the
      // pair actually meets again; without an expiry, every one-sided heart
      // that never got reciprocated stayed in memory for the process's life.
      set.ts = Date.now();
      // "Who liked you": kept per person, shown in full to Premium.
      recordLike(seeker, partner.clientId);
      if (!wasMutual && set.size === 2) {
        store.recordFeature('heart_mutual');
        store.recordFeatureUser('heart_mutual', seeker.clientId);
        store.recordFeatureUser('heart_mutual', partner.clientId);
        socket.emit('mutual-heart', { partner: publicProfile(partner) });
        io.to(partnerId).emit('mutual-heart', { partner: publicProfile(seeker) });
      }
    }
  });

  // WebRTC signaling relay - only forwarded to the current partner
  socket.on('signal', (data) => {
    const partnerId = partners.get(socket.id);
    if (!partnerId || partners.get(partnerId) !== socket.id) return;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'offer' || data.type === 'answer') {
      if (!data.sdp || typeof data.sdp !== 'object'
        || data.sdp.type !== data.type || typeof data.sdp.sdp !== 'string'
        || data.sdp.sdp.length > 32768) return;
    } else if (data.type === 'ice-candidate') {
      if (!data.candidate || typeof data.candidate !== 'object'
        || typeof data.candidate.candidate !== 'string'
        || data.candidate.candidate.length > 8192) return;
    } else return;
    // Forward only the fields WebRTC needs, never whatever else the sender
    // attached to the object.
    let out;
    if (data.type === 'ice-candidate') {
      const c = data.candidate;
      out = { type: data.type, candidate: { candidate: c.candidate } };
      if (typeof c.sdpMid === 'string' && c.sdpMid.length <= 64) out.candidate.sdpMid = c.sdpMid;
      if (Number.isInteger(c.sdpMLineIndex) && c.sdpMLineIndex >= 0 && c.sdpMLineIndex < 64) out.candidate.sdpMLineIndex = c.sdpMLineIndex;
      if (typeof c.usernameFragment === 'string' && c.usernameFragment.length <= 256) out.candidate.usernameFragment = c.usernameFragment;
    } else {
      out = { type: data.type, sdp: { type: data.sdp.type, sdp: data.sdp.sdp } };
    }
    // Which pairing this belongs to: socket.io keeps order per socket, but a
    // client's async handling of an offer can outlive the call it was for.
    const mine = profiles.get(socket.id);
    if (mine && mine.pairId) out.pid = mine.pairId;
    io.to(partnerId).emit('signal', out);
  });

  // Client-side call moderation (moderation.js): keyword / sentiment /
  // shouting triggers detected from the local mic's live transcript. Log the
  // incident to the dashboard transcript store (no email). Rate-limited per
  // socket so a hostile client can't spam the log.
  const lastModerationAlert = {};
  // --- Voice check ---------------------------------------------------------
  // The device's summary of this person's own speech in the current voice
  // call. The server scores it; a device cannot report a result of its own.
  // (Apps before 3.10 sent 'voice-gender' with a label; that is ignored.)
  socket.on('voice-features', (summary) => {
    const p = profiles.get(socket.id);
    if (!p || !voiceOn()) return;
    const rec = store.voiceGet(p.clientId);
    if (!voiceEnabled(rec)) return;
    // Only in a live voice call, a few times per call at most.
    if (!partners.has(socket.id) || (p.mode || 'talk') !== 'talk' || !p.matchedAt || quarantined(p, socket.id)) return;
    if (p.voiceCall !== p.matchedAt) { p.voiceCall = p.matchedAt; p.voiceSends = 0; p.voiceScored = false; }
    if (++p.voiceSends > 3) return;
    const before = voiceCheck.status(rec, p.gender, true);
    const out = voiceCheck.addSession(rec, summary, {
      callMs: Date.now() - p.matchedAt,
      muted: !!p.micMuted,
      alreadyThisCall: p.voiceScored,
    });
    if (out.ok) {
      p.voiceScored = true;
      store.recordFeature('voice_scored');
      saveVoiceRec(p, out.rec, before);
    }
    // `more`: keep listening and send a longer summary. `again`: this one
    // could not be used (muted, or too early in the call), send a fresh one.
    const again = !out.ok && (out.reason === 'early' || out.reason === 'muted') && p.voiceSends < 3;
    sendVoiceView(socket, p, { more: (out.ok && out.more && p.voiceSends < 3) || again, again });
  });

  // The Settings switch, without waiting for the next registration.
  socket.on('voice-check-set', ({ on } = {}) => {
    const p = profiles.get(socket.id);
    if (!p || !voiceOn() || typeof on !== 'boolean') return;
    if (!socialRateOk('voice-set', p.clientId, 20, 60 * 60000)) return;
    setVoiceConsent(p, on);
    sendVoiceView(socket, p);
  });

  // "Check again": forget the estimates so the next calls start fresh.
  socket.on('voice-retry', (ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const p = profiles.get(socket.id);
    if (!p || !voiceOn()) return reply({ ok: false });
    const rec = store.voiceGet(p.clientId);
    if (!voiceEnabled(rec)) return reply({ ok: false, reason: 'off' });
    const before = voiceCheck.status(rec, p.gender, true);
    const out = voiceCheck.retry(rec);
    if (!out.ok) return reply({ ok: false, reason: out.reason, retryAt: out.retryAt });
    store.recordFeature('voice_retry');
    saveVoiceRec(p, out.rec, before);
    p.voiceCall = 0;
    sendVoiceView(socket, p);
    reply({ ok: true });
  });

  // Ask a person on the team to review it (the owner's dashboard decides).
  socket.on('voice-appeal', ({ note } = {}, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const p = profiles.get(socket.id);
    if (!p || !voiceOn()) return reply({ ok: false });
    if (!socialRateOk('voice-appeal', p.clientId, 5, 24 * 60 * 60000)) return reply({ ok: false, reason: 'limit' });
    const rec = store.voiceGet(p.clientId);
    const out = voiceCheck.openAppeal(rec, p.gender, typeof note === 'string' ? note.trim() : '');
    if (!out.ok) return reply({ ok: false, reason: out.reason, retryAt: out.retryAt });
    out.rec.appeal.username = p.username;
    out.rec.appeal.country = p.countryName || p.country || '';
    out.rec.appeal.account = socketAuth.get(socket.id) || null;
    store.recordFeature('voice_appeal');
    store.voiceSet(p.clientId, out.rec);
    admin.sendAlertEmail('voice-appeal', 'TalkLive: a voice check review was requested',
      `${p.username} asked for their voice check to be reviewed by a person.\n\nReview it at ${OWNER_URL}#voice`);
    sendVoiceView(socket, p);
    reply({ ok: true });
  });

  // "I am 18 or older", from someone a moderator is reviewing. It is recorded
  // for the moderator and changes nothing by itself.
  socket.on('age-claim', ({ text } = {}, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const p = profiles.get(socket.id);
    if (!p || !ageCase.isRestricted(store.ageCaseGet(p.clientId))) return reply({ ok: false });
    if (!socialRateOk('age-claim', p.clientId, 3, 24 * 60 * 60000)) return reply({ ok: false, reason: 'limit' });
    const next = ageCase.addClaim(store.ageCaseGet(p.clientId), typeof text === 'string' ? text : '', { source: 'user' });
    if (!next) return reply({ ok: false });
    store.ageCaseSet(p.clientId, next);
    reply({ ok: true });
  });

  // "Not who I filtered for": only from someone whose own gender filter chose
  // this partner, about that partner, during the call or just after it.
  socket.on('gender-feedback', (ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const p = profiles.get(socket.id);
    const via = p && p.filterMatch;
    if (!p || !voiceOn() || !via || Date.now() - via.at > 30 * 60000) return reply({ ok: false });
    p.filterMatch = null;
    if (!socialRateOk('gender-feedback', p.clientId, 10, 24 * 60 * 60000)) return reply({ ok: false, reason: 'limit' });
    const targetSocketId = clientSockets.get(via.clientId);
    const target = targetSocketId ? profiles.get(targetSocketId) : null;
    const rec = store.voiceGet(via.clientId);
    const wasDisputed = voiceCheck.disputed(rec, via.gender, voiceEnabled(rec));
    const next = voiceCheck.addDispute(rec, p.clientId);
    store.voiceSet(via.clientId, next);
    store.recordFeature('voice_dispute');
    // The two are not offered to each other again today.
    pairCooldowns.set(pairKey(p.clientId, via.clientId), { until: Date.now() + 24 * 60 * 60000, failed: true });
    if (target && !wasDisputed && voiceCheck.disputed(next, target.gender, voiceEnabled(next))) {
      store.recordFeature('voice_disputed');
      sendVoiceView(io.sockets.sockets.get(targetSocketId), target);
    }
    reply({ ok: true });
  });

  socket.on('moderation-alert', ({ type, detail, transcript } = {}) => {
    const now = Date.now();
    if (!['keyword', 'sentiment', 'shouting', 'model'].includes(type)) return;
    // Throttled per kind, so a shouting alert can't hide what was said.
    if (now - (lastModerationAlert[type] || 0) < 30000) return;
    lastModerationAlert[type] = now;
    const me = profiles.get(socket.id);
    const partnerId = partners.get(socket.id);
    const them = partnerId ? profiles.get(partnerId) : null;
    const detailStr = String(detail || '').slice(0, 200);
    const transcriptStr = String(transcript || '').slice(0, 500);
    if (me) {
      store.addTranscript({
        kind: 'moderation',
        pair: them ? pairKey(me.clientId, them.clientId) : me.clientId,
        from: me.username,
        fromClientId: me.clientId,
        to: them ? them.username : '',
        toClientId: them ? them.clientId : '',
        country: me.countryName,
        text: `[${type}] ${detailStr}${transcriptStr ? ` - "${transcriptStr}"` : ''}`,
      });
      // What they said is re-scored here: the browser's verdict is only the
      // reason it was sent, never trusted on its own.
      if (them && transcriptStr && type !== 'shouting') {
        automod.onChatText({
          from: { clientId: me.clientId, account: socketAuth.get(socket.id) || null, ip: getClientIp(socket), deviceId: me.deviceId || null, username: me.username, country: me.countryName },
          to: them.clientId, pair: pairKey(me.clientId, them.clientId), text: transcriptStr, kind: 'voice',
        });
      }
    }
  });

  socket.on('mic-state', (muted) => {
    const self = profiles.get(socket.id);
    if (self) self.micMuted = !!muted;
    const partnerId = partners.get(socket.id);
    if (partnerId) {
      // Clients send and read a plain boolean; never relay anything else.
      io.to(partnerId).emit('partner-mic-state', !!muted);
    }
  });

  socket.on('chat-message', (raw) => {
    const partnerId = partners.get(socket.id);
    if (!partnerId) return;
    const msg = readChatPayload(raw);
    if (!msg) return;
    // Bot-flood guard: humans don't send 8+ messages in 5 seconds. Checked
    // first, so a flood is dropped before it reaches contact capture or storage.
    const now = Date.now();
    let rl = chatRate.get(socket.id);
    if (!rl || now - rl.start > 5000) { rl = { start: now, n: 0 }; chatRate.set(socket.id, rl); }
    if (++rl.n > 8) return;
    const spam = chatSpam((profiles.get(socket.id) || {}).clientId || socket.id, msg.text);
    if (spam) return socket.emit('chat-blocked', { reason: spam.reason });
    // A GIF carries a giphy.com URL by definition, so the link filter only
    // applies to what the user actually typed.
    // Before the link filter, as for friend messages (see captureContacts).
    captureContacts(profiles.get(socket.id), msg.text, 'stranger');
    flagUnderageText(profiles.get(socket.id), msg.text);
    if (msg.text && containsLink(msg.text)) {
      return socket.emit('chat-blocked', { reason: 'link' });
    }
    if (msg.text && UNSAFE_RE.test(msg.text)) {
      return socket.emit('chat-blocked', { reason: 'unsafe' });
    }
    store.recordFeature('chat_message');
    if (msg.gif) store.recordFeature('chat_gif');
    if (msg.replyTo) store.recordFeature('chat_reply');
    if (msg.text) store.recordTopics(msg.text);
    const me = profiles.get(socket.id);
    const them = profiles.get(partnerId);
    if (me && them) {
      store.addTranscript({
        kind: 'stranger',
        pair: pairKey(me.clientId, them.clientId),
        from: me.username,
        fromClientId: me.clientId,
        to: them.username,
        toClientId: them.clientId,
        country: me.countryName,
        text: transcriptText(msg),
        msgId: msg.id || undefined,
        replyTo: msg.replyTo || undefined,
      });
      if (msg.text) {
        automod.onChatText({
          from: { clientId: me.clientId, account: socketAuth.get(socket.id) || null, ip: getClientIp(socket), deviceId: me.deviceId || null, username: me.username, country: me.countryName },
          to: them.clientId, pair: pairKey(me.clientId, them.clientId), text: msg.text, kind: 'chat',
        });
        patterns.onMessage({ from: me.clientId, to: them.clientId, text: msg.text, username: me.username });
      }
    }
    // The server's clock is the only one both sides agree on, so it stamps the
    // message rather than letting each browser date it by its own (often
    // wrong, sometimes wildly wrong) local time.
    const out = { text: msg.text, id: msg.id, replyTo: msg.replyTo, gif: msg.gif, ts: now };
    // The other side is offline but held: keep it for when they are back.
    const held = parkedSockets.has(partnerId) && parkedFor(partnerId);
    if (held) { if (held.pending.length < 50) held.pending.push(out); return; }
    io.to(partnerId).emit('chat-message', out);
  });

  // Reactions on a stranger message. Pure relay: the pair is live, both sides
  // hold the same message list in memory, and nothing is worth persisting once
  // the call ends.
  socket.on('chat-reaction', ({ id, emoji, on } = {}) => {
    const partnerId = partners.get(socket.id);
    const msgId = cleanMsgId(id);
    if (!partnerId || !msgId || !REACTION_SET.has(emoji)) return;
    // Tapping a reaction is cheap for a human and cheaper for a script, so it
    // gets its own budget rather than eating into the message allowance.
    const now = Date.now();
    let rl = reactRate.get(socket.id);
    if (!rl || now - rl.start > 5000) { rl = { start: now, n: 0 }; reactRate.set(socket.id, rl); }
    if (++rl.n > 25) return;
    if (on) store.recordFeature('chat_reaction');
    io.to(partnerId).emit('chat-reaction', { id: msgId, emoji, on: !!on });
  });

  // Text chat only: this side's tab went to the background (switched apps,
  // locked the phone) or came back. The stranger hears it now instead of
  // whenever the ping times out, and the chat ends if the tab stays hidden.
  socket.on('chat-away', ({ away } = {}) => {
    clearChatAway(socket.id);
    const partnerId = partners.get(socket.id);
    const me = profiles.get(socket.id);
    if (!partnerId || !me || me.mode !== 'chat') return;
    me.awayAt = away ? Date.now() : 0;
    io.to(partnerId).emit('partner-away', { away: !!away });
    if (!away) return;
    chatAwayTimers.set(socket.id, setTimeout(() => {
      chatAwayTimers.delete(socket.id);
      if (partners.get(socket.id) !== partnerId) return;
      disconnectPartner(socket.id, { dropped: true });
      socket.emit('partner-left', { reason: 'away' });
    }, CHAT_AWAY_DROP_MS));
  });

  socket.on('typing', () => {
    const partnerId = partners.get(socket.id);
    // The indicator is useful a few times a second at most; the generic bucket
    // lets 125 a second through for the signalling events it also covers.
    const nowT = Date.now();
    if (nowT - (socket.data.lastTypingAt || 0) < 300) return;
    socket.data.lastTypingAt = nowT;
    if (partnerId) {
      io.to(partnerId).emit('typing');
    }
  });

  // Mini-game (Tic Tac Toe) relay - forwards game events to the current partner only.
  // Only the game's own message types, of a board's size, at a human pace -
  // it was a blind relay of any object the partner's browser then trusted.
  let gameRl = { start: 0, n: 0 };
  socket.on('game', (data) => {
    const partnerId = partners.get(socket.id);
    if (!data || typeof data !== 'object' || !GAME_EVENT_TYPES.has(data.type)) return;
    if (!partnerId) {
      // No partner any more (the pairing ended server-side): tell the sender its game is over.
      if (data.type !== 'left' && data.type !== 'decline') socket.emit('game', { type: 'left' });
      return;
    }
    const now = Date.now();
    if (now - gameRl.start > 5000) gameRl = { start: now, n: 0 };
    if (++gameRl.n > 30) return;
    let size = 0;
    try { size = JSON.stringify(data).length; } catch (_) { return; }
    if (size > 4096) return;
    const verdict = gameTracker.judge(socket.id, partnerId, data);
    if (verdict.reply) socket.emit('game', verdict.reply);
    if (!verdict.relay) return;
    if (data.type === 'invite') store.recordFeature('mini_game');
    try { gameTracker.onEvent(socket.id, partnerId, data); } catch (err) { console.warn('[games] stats:', err.message); }
    io.to(partnerId).emit('game', verdict.relay);
  });

  // Games with a friend from the chat thread, no call needed: the same game
  // messages as the in-call relay, addressed to one friend who is online.
  let friendGameRl = { start: 0, n: 0 };
  socket.on('friend-game', (payload = {}) => {
    const me = profiles.get(socket.id);
    const to = validId(payload && payload.toClientId);
    const data = payload && payload.data;
    if (!me || !to || to === me.clientId || !data || typeof data !== 'object' || !GAME_EVENT_TYPES.has(data.type)) return;
    const now = Date.now();
    if (now - friendGameRl.start > 5000) friendGameRl = { start: now, n: 0 };
    if (++friendGameRl.n > 30) return;
    let size = 0;
    try { size = JSON.stringify(data).length; } catch (_) { return; }
    if (size > 4096) return;
    const back = (d) => socket.emit('friend-game', { fromClientId: to, data: d });
    if (!isFriend(me.clientId, to) || isBlockedPair(me.clientId, to) || !ageGate('friends').ok) {
      if (data.type !== 'left' && data.type !== 'decline') back({ type: data.type === 'invite' ? 'decline' : 'left', reason: 'unreachable' });
      return;
    }
    const target = getSocketByClientId(to);
    if (!target) {
      if (data.type !== 'left' && data.type !== 'decline') back({ type: data.type === 'invite' ? 'decline' : 'left', reason: 'offline' });
      return;
    }
    if (data.type === 'invite') store.recordFeature('friend_game');
    target.emit('friend-game', { fromClientId: me.clientId, name: me.username, avatar: shownAvatar(me), data });
  });

  // --- Friends ---
  // Look someone up by their public friend ID, to add them without having met.
  socket.on('find-by-friend-id', ({ friendId } = {}) => {
    const me = profiles.get(socket.id);
    if (!me) return;
    const code = normalizeFriendId(friendId);
    const reply = (result) => socket.emit('find-by-friend-id-result', { query: code ? displayFriendId(code) : '', ...result });
    if (!code) return reply({ ok: false, error: 'IDs look like alex#1234, or G-4RT9KQ for guests.' });
    // Codes are short enough to guess at, so searching is metered - per
    // profile, and per network too, since a fresh clientId costs nothing.
    if (!socialRateOk('find-by-friend-id', me.clientId, 30, 10 * 60000)
      || !socialRateOk('find-by-friend-id-ip', ip, 90, 10 * 60000)) {
      return reply({ ok: false, error: 'Too many searches. Try again in a few minutes.' });
    }
    const targetClientId = clientIdForFriendId(code);
    if (targetClientId === me.clientId) return reply({ ok: false, self: true, error: 'That is your own ID.' });
    if (!targetClientId || isBlockedPair(me.clientId, targetClientId) || ageAssurance.isRestricted(targetClientId)) {
      // A guest ID is temporary: it changes when its owner reopens the app or
      // has been offline a while, so a miss is usually a stale ID. The same
      // words are used whatever the reason (including a block), so a search
      // never tells anyone why.
      return reply({ ok: false, error: isGuestFriendId(code)
        ? 'That guest ID is not active right now. Guest IDs change when someone reopens the app. Ask for their current ID, or add them from your call or History.'
        : 'No one has that ID right now.' });
    }
    store.recordFeature('friend_id_search');
    const snap = snapshotOf(targetClientId, me.clientId);
    const usernameLower = accountForFriendKey(code);
    const account = usernameLower ? accounts.get(usernameLower) : null;
    reply({
      ok: true,
      user: {
        clientId: targetClientId,
        // Found by an older code: shown by the ID they use now.
        friendId: publicIdOf(targetClientId) || displayFriendId(code),
        username: snap.username || (account && account.nickname) || 'Stranger',
        countryCode: snap.countryCode || '',
        avatar: snap.avatar || resolveFace(targetClientId, null, null),
        temporary: isGuestFriendId(code),
        isFriend: isFriend(me.clientId, targetClientId),
        pending: (sentRequests.get(me.clientId) || new Map()).has(targetClientId),
        ...presenceOf(targetClientId),
        ...profileExtras(targetClientId),
      },
    });
  });

  // Change this account's public ID. "alex#1234" asks for exactly that one;
  // just "asad" takes any free number after it.
  socket.on('set-handle', ({ handle } = {}) => {
    const usernameLower = socketAuth.get(socket.id);
    const reply = (r) => socket.emit('set-handle-result', r);
    if (!usernameLower || !accounts.has(usernameLower)) {
      return reply({ ok: false, error: 'Sign in to choose your own ID.' });
    }
    if (!socialRateOk('set-handle', usernameLower, 10, 60 * 60000)) {
      return reply({ ok: false, error: 'Too many changes. Try again later.' });
    }
    const raw = typeof handle === 'string' ? handle.trim().replace(/^@/, '').replace(/\s+/g, '').toLowerCase() : '';
    let next = ID_RE.test(raw) ? raw : null;
    if (!next && ID_NAME_RE.test(raw)) {
      for (let i = 0; i < 60 && !next; i += 1) {
        const pick = `${raw}#${randomDiscriminator()}`;
        if (!store.isHandleTaken(pick)) next = pick;
      }
      if (!next) return reply({ ok: false, taken: true, error: 'That name is very popular. Pick your own 4 numbers, like anakin#1101.' });
    }
    if (!next) {
      return reply({ ok: false, error: 'Use 1-16 letters, then # and 1-4 numbers - like anakin#1101.' });
    }
    if (RESERVED_HANDLES.has(next.split('#')[0])) return reply({ ok: false, error: 'That name is reserved. Pick another.' });
    {
      const sc = talkguard.check(next.split('#')[0], { source: 'handle', fromClientId: store.getAccountClientId(usernameLower) });
      const th = talkguard.thresholds();
      if (sc && (sc.abuse >= th.strike || sc.sexual >= 0.85)) return reply({ ok: false, error: 'Pick a different name.' });
    }
    const current = accountHandle(usernameLower);
    if (next === current) return reply({ ok: true, friendId: current, unchanged: true });
    const result = store.setAccountHandle(usernameLower, next);
    if (!result.ok) return reply({ ok: false, taken: !!result.taken, error: result.taken ? 'That ID is already in use. Try another.' : 'Could not save that ID.' });
    store.recordFeature('handle_change');
    reply({ ok: true, friendId: result.handle });
    socket.emit('friend-id', { friendId: result.handle, temporary: false, editable: true });
    // Friends and recent people see the new ID on their next look.
    const me = profiles.get(socket.id);
    if (me) resyncWatchers(me.clientId);
  });

  socket.on('friend-request', ({ targetClientId, message, friendId } = {}) => {
    const me = profiles.get(socket.id);
    targetClientId = validId(targetClientId);
    if (!me || !targetClientId || targetClientId === me.clientId) return;
    const fr = friendRestrictionOf();
    if (fr) return socket.emit('friend-request-result', friendRestrictedResult(fr));
    const gate = ageGate('friends');
    if (!gate.ok) return socket.emit('friend-request-result', { ok: false, error: gate.message, ageCheck: gate.reason });
    // A restricted recipient cannot be added either.
    if (ageAssurance.isRestricted(targetClientId)) {
      return socket.emit('friend-request-result', { ok: false, error: 'Unable to send friend request.' });
    }
    store.recordFeature('friend_request');
    if (isBlockedPair(me.clientId, targetClientId)) {
      return socket.emit('friend-request-result', { ok: false, error: 'Unable to send friend request.' });
    }
    // Same bar as messaging and call-backs: only someone this user has actually
    // met (a match, a conversation, a request from them). A clientId on its own
    // must not be enough to land in somebody's inbox.
    const inboxReq = (friendRequests.get(me.clientId) || new Map()).get(targetClientId);
    // ...or someone whose friend ID this user typed in, which is the other way
    // people are meant to find each other.
    const viaFriendId = clientIdForFriendId(normalizeFriendId(friendId)) === targetClientId;
    if (!inboxReq && !viaFriendId && !knowsEachOther(me.clientId, targetClientId)) {
      return socket.emit('friend-request-result', { ok: false, error: 'Unable to send friend request.' });
    }
    if (isFriend(me.clientId, targetClientId)) {
      return socket.emit('friend-request-result', { ok: true, alreadyFriends: true });
    }
    const temporary = !socketAuth.get(socket.id);
    const myInfo = { username: me.username, countryCode: me.country, temporary, avatar: shownAvatar(me) };

    // They already asked me: this is an answer, not a second question. Two
    // people tapping "Add friend" on each other used to leave two pending
    // requests that each side had to accept separately.
    // A request of theirs this user declined earlier and that is being held on
    // their side counts too: asking them now is the change of mind it waits for.
    const heldReq = (sentRequests.get(targetClientId) || new Map()).get(me.clientId);
    const theirRequest = inboxReq || (heldReq && heldReq.held ? heldReq : null);
    if (theirRequest) {
      let theirInfo;
      if (inboxReq) {
        theirInfo = { username: inboxReq.username, countryCode: inboxReq.countryCode, temporary: inboxReq.temporary, avatar: inboxReq.avatar };
      } else {
        const theirSock = getSocketByClientId(targetClientId);
        theirInfo = { ...snapshotOf(targetClientId, me.clientId), temporary: !(theirSock && socketAuth.get(theirSock.id)) };
      }
      addFriendPair(me.clientId, myInfo, targetClientId, theirInfo);
      pushNotification(targetClientId, { type: 'friend_accepted', byClientId: me.clientId, username: myInfo.username });
      const theirSocket = getSocketByClientId(targetClientId);
      if (theirSocket) syncClientState(theirSocket, targetClientId);
      syncClientState(socket, me.clientId);
      return socket.emit('friend-request-result', { ok: true, accepted: true });
    }

    // Asking again while the first request is still pending is a no-op, not a
    // fresh notification - otherwise repeated taps stack the same request in
    // their inbox.
    const alreadyPending = (sentRequests.get(me.clientId) || new Map()).has(targetClientId);
    if (alreadyPending) {
      return socket.emit('friend-request-result', { ok: true, sent: true, pending: true });
    }
    // A script's tell is the hourly total, not the burst: 20 per ten minutes is
    // 120 an hour. The hourly cap is lenient for a real person; the pattern
    // below queues spraying for the owner well before it.
    if (!socialRateOk('friend-request', me.clientId, 20, 10 * 60000) || !socialRateOk('friend-request-hour', me.clientId, 40, 3600000)) {
      return socket.emit('friend-request-result', { ok: false, rateLimited: true, error: 'Too many friend requests. Try again in a few minutes.' });
    }
    patterns.onAction({ kind: 'friend-request', from: me.clientId, to: targetClientId, username: me.username });
    // They said no a moment ago: this looks sent from here and goes nowhere.
    if (recentlyDeclined(me.clientId, targetClientId)) {
      noteSentRequest(me.clientId, targetClientId, { ...snapshotOf(targetClientId, me.clientId), held: true });
      persistSocial();
      syncClientState(socket, me.clientId);
      return socket.emit('friend-request-result', { ok: true, sent: true });
    }

    // Optional intro message ("remind them who you are") - links stripped,
    // capped, and only ever shown to the recipient. Kept on the request itself
    // too, not just the notification, so the requests list can show it.
    const intro = (typeof message === 'string' && !containsLink(message) && !UNSAFE_RE.test(message))
      ? message.trim().slice(0, 200) : '';
    // The intro is chat text too: walls and repeats get the same treatment.
    if (intro && chatSpam(me.clientId, intro, { rate: false })) {
      return socket.emit('friend-request-result', { ok: false, error: 'Unable to send friend request.' });
    }
    if (!friendRequests.has(targetClientId)) friendRequests.set(targetClientId, new Map());
    const reqEntry = { ...myInfo, ts: Date.now() };
    if (intro) reqEntry.message = intro;
    friendRequests.get(targetClientId).set(me.clientId, reqEntry);
    // Asked while they were offline (from recent people): their live profile
    // is not there to read, so fall back to what this user knows of them -
    // otherwise the "You asked" list showed a nameless "Stranger".
    const targetSnap = snapshotOf(targetClientId, me.clientId);
    // Found by an account's friend ID while they are offline: nothing above
    // knows their name yet, but the account does.
    if (!targetSnap.username && viaFriendId) {
      const owner = accountForFriendKey(normalizeFriendId(friendId));
      const account = owner ? accounts.get(owner) : null;
      if (account) targetSnap.username = account.nickname;
    }
    noteSentRequest(me.clientId, targetClientId, targetSnap);

    pushNotification(targetClientId, {
      type: 'friend_request',
      fromClientId: me.clientId,
      username: myInfo.username,
      countryCode: myInfo.countryCode,
      temporary: myInfo.temporary,
      message: intro || undefined,
    });

    const targetSocket = getSocketByClientId(targetClientId);
    if (targetSocket) syncClientState(targetSocket, targetClientId);

    syncClientState(socket, me.clientId);
    socket.emit('friend-request-result', { ok: true, sent: true });
  });

  socket.on('friend-request-respond', ({ fromClientId, accept, notificationId } = {}) => {
    const me = profiles.get(socket.id);
    fromClientId = validId(fromClientId);
    if (!me || !fromClientId) return;
    if (accept) {
      const fr = friendRestrictionOf();
      if (fr) return socket.emit('friend-request-result', friendRestrictedResult(fr));
      // Nor can a request from a restricted person be accepted meanwhile.
      if (store.activeFriendRestriction(fromClientId, null)) {
        return socket.emit('friend-request-result', { ok: false, error: 'Unable to accept this request right now.' });
      }
      const gate = ageGate('friends');
      if (!gate.ok) return socket.emit('friend-request-result', { ok: false, error: gate.message, ageCheck: gate.reason });
    }
    const reqMap = friendRequests.get(me.clientId);
    const req = reqMap && reqMap.get(fromClientId);
    if (!req) {
      // Nothing pending (already answered on another device, or cleared by a
      // block): still drop the stale notification so the row goes away.
      if (removeNotificationsWhere(me.clientId, (n) => n.type === 'friend_request' && n.fromClientId === fromClientId)) {
        syncClientState(socket, me.clientId);
      }
      return;
    }

    const outboxEntry = (sentRequests.get(fromClientId) || new Map()).get(me.clientId);
    clearRequestPair(fromClientId, me.clientId);
    if (notificationId) removeNotification(me.clientId, notificationId);
    removeNotificationsWhere(me.clientId, (n) => n.type === 'friend_request' && n.fromClientId === fromClientId);
    if (!accept) {
      // Their side keeps reading "Pending", as any messenger does: a button
      // that snaps back to "Add friend" is both a tell and an invitation to
      // ask again. The hold stops a re-ask from reaching this inbox.
      declinedRequests.set(`${fromClientId}>${me.clientId}`, Date.now());
      if (outboxEntry) {
        if (!sentRequests.has(fromClientId)) sentRequests.set(fromClientId, new Map());
        sentRequests.get(fromClientId).set(me.clientId, { ...outboxEntry, held: true });
      }
      store.recordFeature('friend_request_decline');
    }
    persistSocial();
    if (accept) {
      const temporary = !socketAuth.get(socket.id);
      const myInfo = { username: me.username, countryCode: me.country, temporary, avatar: shownAvatar(me) };
      addFriendPair(
        me.clientId, myInfo,
        fromClientId, { username: req.username, countryCode: req.countryCode, temporary: req.temporary, avatar: req.avatar }
      );
      pushNotification(fromClientId, {
        type: 'friend_accepted',
        byClientId: me.clientId,
        username: myInfo.username,
      });
      socket.emit('friend-request-result', { ok: true, accepted: true });
      reputation.note(fromClientId, 'friend', { from: me.clientId });
      reputation.note(me.clientId, 'friend', { from: fromClientId });
      const theirSocket = clientSockets.get(fromClientId);
      if (theirSocket && partners.get(socket.id) === theirSocket) markMatchPositive(me, profiles.get(theirSocket));
    }

    syncClientState(socket, me.clientId);
    const fromSocket = getSocketByClientId(fromClientId);
    if (fromSocket) syncClientState(fromSocket, fromClientId);
  });

  socket.on('remove-friend', ({ friendClientId } = {}) => {
    const me = profiles.get(socket.id);
    friendClientId = validId(friendClientId);
    if (!me || !friendClientId || !isFriend(me.clientId, friendClientId)) return;
    // Snapshots first: once the friendship is gone, so is what each knew of
    // the other.
    const them = snapshotOf(friendClientId, me.clientId);
    const mine = snapshotOf(me.clientId, friendClientId);
    removeFriendPair(me.clientId, friendClientId);
    store.recordFeature('friend_remove');
    // "<name> accepted your friend request" is not true any more, and its Chat
    // button pointed at a friendship that is gone. It went on counting in the
    // badge until dismissed by hand.
    removeNotificationsWhere(me.clientId, (n) => n.type === 'friend_accepted' && n.byClientId === friendClientId);
    removeNotificationsWhere(friendClientId, (n) => n.type === 'friend_accepted' && n.byClientId === me.clientId);
    // Unfriending is not blocking. Both people stay in each other's recent
    // people, so the conversation (if any) can still be opened and either can
    // add the other again. It used to be listed only under Friends - so it
    // vanished from both screens, and with no thread and no recent match left
    // between them the two could not even find each other to re-add.
    touchChatHistory(me.clientId, friendClientId, them);
    touchChatHistory(friendClientId, me.clientId, mine);
    persistSocial();
    syncClientState(socket, me.clientId);
    const friendSocket = getSocketByClientId(friendClientId);
    if (friendSocket) syncClientState(friendSocket, friendClientId);
  });

  // Take someone off this user's own "people you've met" / history list. Only
  // this side's copy: the other person is not told. A new message from them
  // puts them back, since the conversation itself is kept.
  socket.on('remove-history-entry', ({ clientId: otherClientId } = {}) => {
    const me = profiles.get(socket.id);
    otherClientId = validId(otherClientId);
    if (!me || !otherClientId) return;
    const list = chatHistory.get(me.clientId);
    if (!list) return;
    const remaining = list.filter((e) => e.clientId !== otherClientId);
    if (remaining.length === list.length) return;
    if (remaining.length) chatHistory.set(me.clientId, remaining);
    else chatHistory.delete(me.clientId);
    persistSocial();
    store.recordFeature('history_remove');
    // Also prunes any unread markers from them that nothing can open now.
    syncClientState(socket, me.clientId);
  });

  // Rename a friend. The nickname is written only onto *this* user's copy of
  // the friendship, so it is a private label: the friend is never told, never
  // sees it, and keeps whatever name they chose for themselves. Clearing it
  // (empty string) falls back to their own name everywhere.
  socket.on('rename-friend', ({ friendClientId, nickname } = {}) => {
    const me = profiles.get(socket.id);
    friendClientId = validId(friendClientId);
    if (!me || !friendClientId) return;
    const mine = friends.get(me.clientId);
    const info = mine && mine.get(friendClientId);
    if (!info) return; // not a friend of theirs - nothing to label
    const clean = Nick.clean(nickname);
    if (clean) info.nickname = clean;
    else delete info.nickname;
    persistSocial();
    store.recordFeature('friend_rename');
    syncClientState(socket, me.clientId);
  });

  // Pin a friend to the top of the list. Like a nickname, it is written onto
  // this user's copy of the friendship only.
  socket.on('pin-friend', ({ friendClientId, pinned } = {}) => {
    const me = profiles.get(socket.id);
    friendClientId = validId(friendClientId);
    if (!me || !friendClientId) return;
    const mine = friends.get(me.clientId);
    const info = mine && mine.get(friendClientId);
    if (!info) return;
    if (pinned) {
      if (info.pinned) return;
      let count = 0;
      for (const f of mine.values()) if (f.pinned) count++;
      if (count >= MAX_PINNED) return socket.emit('pin-friend-result', { ok: false, error: `You can pin up to ${MAX_PINNED} friends.` });
      info.pinned = true;
      store.recordFeature('friend_pin');
    } else {
      if (!info.pinned) return;
      delete info.pinned;
    }
    persistSocial();
    syncClientState(socket, me.clientId);
  });

  // Mute a conversation: no sound, no push. Anyone this user could hear from
  // can be muted - a friend, or a recent match who messages back.
  socket.on('mute-chat', ({ targetClientId, muted } = {}) => {
    const me = profiles.get(socket.id);
    targetClientId = validId(targetClientId);
    if (!me || !targetClientId || targetClientId === me.clientId) return;
    let set = mutedChats.get(me.clientId);
    if (muted) {
      if (!set) { set = new Set(); mutedChats.set(me.clientId, set); }
      if (set.has(targetClientId) || set.size >= MAX_MUTED) return syncClientState(socket, me.clientId);
      set.add(targetClientId);
      store.recordFeature('chat_mute');
    } else {
      if (!set || !set.delete(targetClientId)) return;
      if (!set.size) mutedChats.delete(me.clientId);
    }
    persistSocial();
    syncClientState(socket, me.clientId);
  });

  // Whether this tab is in front of the person. A hidden tab keeps its socket,
  // so without this a message to someone who had switched away reached neither
  // their eyes nor their phone (see pushNotification).
  // The app checks its connection is really alive after coming back from the
  // background (a socket can look connected long after the network dropped it).
  // --- Banned screen: appeal + status -----------------------------------------
  socket.on('ban-status', () => {
    const ban = socket.data.ban;
    if (!ban) return socket.emit('ban-lifted');
    // The ban may have been lifted or expired since this socket was marked.
    if (ban.liftedAt || ban.expiresAt <= Date.now()) {
      socket.data.ban = null;
      return socket.emit('ban-lifted');
    }
    sendBanned(socket, ban);
  });
  socket.on('ban-appeal', (payload = {}, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const ban = socket.data.ban;
    if (!ban || ban.liftedAt || ban.expiresAt <= Date.now()) return reply({ ok: false, error: 'gone' });
    const text = typeof payload.text === 'string' ? payload.text.trim() : '';
    const out = store.addBanAppeal(ban.id, text);
    if (out.error) return reply({ ok: false, error: out.error });
    store.recordFeature('ban_appeal');
    if (admin.clearCache) admin.clearCache();
    const who = ban.username || socketAuth.get(socket.id) || ban.clientId || 'someone';
    admin.sendAlertEmail('ban-appeal', 'TalkLive: a banned user sent an appeal',
      `${who} appealed their ban.\nBan reason: ${ban.reason}\n\n${text}\n\nReply at ${OWNER_URL}#bans`);
    push.send('owner:support', {
      topic: 'ban-appeal:' + ban.id, title: `Ban appeal from ${who}`, body: text.slice(0, 120), url: '/owner#bans', tag: 'ban-appeal',
    }).catch(() => {});
    pushBanUpdate(ban);
    reply({ ok: true });
  });

  socket.on('app-ping', (ack) => { if (typeof ack === 'function') ack({ ok: true }); });

  // The bell on a friend: tell me when they come online.
  socket.on('online-alert', ({ clientId: fid, on } = {}) => {
    const me = profiles.get(socket.id);
    fid = validId(fid);
    if (!me || !fid || !isFriend(me.clientId, fid)) return;
    let set = onlineAlerts.get(me.clientId);
    if (on === true) {
      if (!set) { set = new Set(); onlineAlerts.set(me.clientId, set); }
      set.add(fid);
    } else if (set) {
      set.delete(fid);
      if (!set.size) onlineAlerts.delete(me.clientId);
    }
    persistSocial();
    syncClientState(socket, me.clientId);
  });

  // "Send a test notification", so people can see notifications work.
  socket.on('push-test', async (ack) => {
    const me = profiles.get(socket.id);
    if (!me || typeof ack !== 'function') return;
    if (!socialRateOk('push-test', me.clientId, 5, 10 * 60000)) return ack({ ok: false, sent: 0 });
    const sent = await push.send(me.clientId, {
      topic: 'test', title: 'Notifications are on ✅', body: 'You will hear here when friends message, call or come online.',
      url: '/?open=friends', kind: 'message',
    }).catch(() => 0);
    ack({ ok: true, sent: sent || 0 });
  });

  socket.on('app-visibility', ({ hidden } = {}) => {
    const me = profiles.get(socket.id);
    if (me) me.hidden = hidden === true;
  });

  socket.on('block-friend', ({ friendClientId } = {}) => {
    const me = profiles.get(socket.id);
    friendClientId = validId(friendClientId);
    if (!me || !friendClientId || friendClientId === me.clientId) return;
    // Anyone can be blocked from their profile - a friend, a recent match or
    // someone who sent a request - but the list has a ceiling so a scripted
    // client cannot grow it without bound.
    const mine = blocks.get(me.clientId);
    if (mine && mine.size >= MAX_BLOCKS && !mine.has(friendClientId)) return;
    const already = !!(mine && mine.has(friendClientId));
    // Each new block counts against the other person's reputation, so blocking
    // people in bulk would be a way to smear them.
    if (!already && !socialRateOk('block', me.clientId, 60, 3600000)) return;
    if (!already) {
      store.recordFeature('block');
      reputation.note(friendClientId, 'blocked', { from: me.clientId });
    }
    endPairingWith(socket.id, friendClientId);
    blockPair(me.clientId, friendClientId);
    syncClientState(socket, me.clientId);
    // Their list has lost a friend and any pending request between the two is
    // gone - without this they kept seeing the friendship until a reload.
    const friendSocket = getSocketByClientId(friendClientId);
    if (friendSocket) syncClientState(friendSocket, friendClientId);
  });

  // Undo a block from Settings > Privacy. Only lifts this user's side: if the
  // other person blocked them too, that block still stands. Otherwise
  // everything the block took away comes back: a friend returns to both
  // friends lists (with this user's nickname and pin for them), and the whole
  // conversation - which the block only hid - is there to open again.
  socket.on('unblock-user', ({ targetClientId } = {}) => {
    const me = profiles.get(socket.id);
    targetClientId = validId(targetClientId);
    if (!me || !targetClientId) return;
    const mine = blocks.get(me.clientId);
    if (!mine || !mine.delete(targetClientId)) return;
    if (!mine.size) blocks.delete(me.clientId);
    const meta = blockMeta.get(me.clientId);
    const record = (meta && meta.get(targetClientId)) || {};
    if (meta) {
      meta.delete(targetClientId);
      if (!meta.size) blockMeta.delete(me.clientId);
    }
    let restored = false;
    if (isBlockedPair(me.clientId, targetClientId)) {
      // They blocked this user too. Hand the friendship to their block record,
      // so it comes back if and when they lift theirs.
      const theirs = (blockMeta.get(targetClientId) || new Map()).get(me.clientId);
      if (record.friendship && theirs && !theirs.friendship) {
        theirs.friendship = { mine: record.friendship.theirs, theirs: record.friendship.mine };
      }
    } else if (record.friendship) {
      addFriendPair(me.clientId, record.friendship.theirs, targetClientId, record.friendship.mine);
      restored = true;
      store.recordFeature('unblock_friend_restored');
    } else if (friendChats.has(pairKey(me.clientId, targetClientId))) {
      // Not a friend, but they had talked: back into each other's recent
      // people, which is where that conversation is opened from.
      touchChatHistory(me.clientId, targetClientId, { username: record.username, countryCode: record.countryCode, avatar: record.avatar });
      touchChatHistory(targetClientId, me.clientId, { username: me.username, countryCode: me.country, avatar: shownAvatar(me) });
    }
    persistSocial();
    store.recordFeature('unblock');
    syncClientState(socket, me.clientId);
    socket.emit('unblock-result', { ok: true, targetClientId, friendRestored: restored });
    const targetSocket = getSocketByClientId(targetClientId);
    if (targetSocket) syncClientState(targetSocket, targetClientId);
  });

  // Take back a friend request that has not been answered yet. The request
  // leaves their inbox too, so a tap on "Confirm" there cannot resurrect it.
  socket.on('cancel-friend-request', ({ targetClientId } = {}) => {
    const me = profiles.get(socket.id);
    targetClientId = validId(targetClientId);
    if (!me || !targetClientId) return;
    const pending = (sentRequests.get(me.clientId) || new Map()).has(targetClientId)
      || (friendRequests.get(targetClientId) || new Map()).has(me.clientId);
    if (!pending) return syncClientState(socket, me.clientId);
    clearRequestPair(me.clientId, targetClientId);
    removeNotificationsWhere(targetClientId,
      (n) => n.type === 'friend_request' && n.fromClientId === me.clientId);
    persistSocial();
    store.recordFeature('friend_request_cancel');
    syncClientState(socket, me.clientId);
    const targetSocket = getSocketByClientId(targetClientId);
    if (targetSocket) syncClientState(targetSocket, targetClientId);
  });

  // "Clear chat": hides everything so far from this user only. The other
  // person keeps their copy - wiping someone else's history is not a thing a
  // messenger lets you do (unsend is the per-message tool for that).
  socket.on('clear-friend-chat', ({ friendClientId } = {}) => {
    const me = profiles.get(socket.id);
    friendClientId = validId(friendClientId);
    if (!me || !friendClientId) return;
    const key = pairKey(me.clientId, friendClientId);
    const list = friendChats.get(key);
    if (!list || !list.length) return;
    chatClears.set(`${me.clientId}|${key}`, list[list.length - 1].ts);
    removeNotificationsWhere(me.clientId, (n) => n.type === 'message' && n.fromClientId === friendClientId);
    persistSocial();
    store.recordFeature('chat_clear');
    socket.emit('friend-chat-history', { friendClientId, messages: [] });
    syncClientState(socket, me.clientId);
  });

  // --- Friend-to-friend chat (separate from the ephemeral in-call chat) ---
  socket.on('friend-message', (payload = {}) => {
    const me = profiles.get(socket.id);
    const toClientId = validId(payload && payload.toClientId);
    const parsed = readChatPayload(payload);
    if (!me || !toClientId || !parsed || toClientId === me.clientId) return;
    // Friends can always message; so can two people who recently chatted at
    // random (the "message back from history" path), even without a friendship.
    // Refusals are said out loud: the composer had already cleared, so a
    // silent drop looked like a message that was sent and never answered.
    // Every refusal names the message it refuses and the chat it was typed in,
    // so the client can take back exactly that pending bubble (and give the
    // text back to the composer) instead of guessing.
    const refuse = (reason) => socket.emit('chat-blocked', {
      reason, scope: 'friend', toClientId, id: parsed.id || null, text: parsed.text || '',
    });
    if (!ageGate('friends').ok || ageAssurance.isRestricted(toClientId)) return refuse('unreachable');
    // Said out loud, as above. This refusal is shared with people who cannot be
    // reached for other reasons (restricted, never met), so it does not name a
    // block; hiding it completely (acknowledging and dropping the message) is a
    // product decision left to the owner.
    if (!canOpenThread(me.clientId, toClientId) || isBlockedPair(me.clientId, toClientId)) {
      return refuse('unreachable');
    }
    // Friends can message each other any time - no call required. If the friend
    // is offline the message is still stored and a notification is queued, so it
    // reaches them the next time they come online.
    // Before the link filter: an email typed into a blocked message is still
    // what this (opted-in) person chose to share.
    captureContacts(me, parsed.text, 'friend');
    if (parsed.text && containsLink(parsed.text)) return refuse('link');
    if (parsed.text && UNSAFE_RE.test(parsed.text)) return refuse('unsafe');
    const trimmed = parsed.text;
    // Ids are chosen by the client, and are what replies, reactions and unsend
    // point at. One already in the thread is either a resend of the same
    // message (a flaky connection) - stored once, not twice - or a collision,
    // which must not make two messages answer to one id.
    // A resend is answered with the stored copy: the client is resending
    // because it never saw the first acknowledgement, and staying silent left
    // its bubble on "sending" for good. Checked before the rate limit, which a
    // reconnect flushing a backlog must not trip.
    let msgId = parsed.id;
    if (msgId) {
      const dup = (friendChats.get(pairKey(me.clientId, toClientId)) || []).find((m) => m.id === msgId);
      if (dup && dup.from === me.clientId && dup.text === trimmed) {
        return socket.emit('friend-message-sent', {
          toClientId, text: dup.text, ts: dup.ts, id: dup.id, replyTo: dup.replyTo || null, gif: dup.gif || null,
          delivered: !!(dup.delivered || dup.seen), seen: !!dup.seen,
        });
      }
      if (dup) msgId = null;
    }
    // Not friends: a friend request first, then one message until they accept.
    const gateBefore = dmGate(me.clientId, toClientId);
    if (gateBefore !== 'open' && gateBefore !== 'one') {
      socket.emit('dm-gate', { clientId: toClientId, gate: gateBefore });
      return refuse(gateBefore === 'accept' ? 'accept-first' : gateBefore === 'waiting' ? 'awaiting-accept' : 'request-first');
    }
    // Direct messages are stored and notified, so a flood costs the recipient
    // far more than one in a live chat does. Same human-speed ceiling.
    if (!socialRateOk('friend-message', me.clientId, 10, 5000)) return refuse('rate');
    const spam = parsed.text ? chatSpam(me.clientId, parsed.text, { rate: false }) : null;
    if (spam) return refuse(spam.reason);
    deliverFriendMessage(socket, me, toClientId, parsed, msgId);
    if (gateBefore !== 'open') socket.emit('dm-gate', { clientId: toClientId, gate: dmGate(me.clientId, toClientId) });
  });

  // Voice notes: friends only - unlike text, not even the one message a
  // pending friend request allows. The clip is stored first and the message
  // only exists once it has been, so a message never points at missing audio.
  // Acknowledged either way; the client's bubble waits on that answer.
  socket.on('friend-voice-note', async (payload = {}, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const me = profiles.get(socket.id);
    const toClientId = validId(payload && payload.toClientId);
    const note = readVoicePayload(payload);
    if (!me || !toClientId || toClientId === me.clientId) return reply({ ok: false, reason: 'unreachable' });
    if (!note) return reply({ ok: false, reason: 'invalid' });
    if (!ageGate('friends').ok || ageAssurance.isRestricted(toClientId)) return reply({ ok: false, reason: 'unreachable' });
    if (!isFriend(me.clientId, toClientId)) return reply({ ok: false, reason: 'friends-only' });
    if (isBlockedPair(me.clientId, toClientId)) return reply({ ok: false, reason: 'unreachable' });
    if (voiceStateFor(me.clientId, toClientId) !== 'on') return reply({ ok: false, reason: 'needs-consent' });
    const key = pairKey(me.clientId, toClientId);
    // A resend after a lost acknowledgement: answer with what is stored.
    const dup = note.id && (friendChats.get(key) || []).find((m) => m.id === note.id);
    if (dup) {
      if (dup.from !== me.clientId || !dup.voice) return reply({ ok: false, reason: 'invalid' });
      reply({ ok: true, id: dup.id, ts: dup.ts, voice: dup.voice });
      return;
    }
    if (!socialRateOk('friend-voice-note', me.clientId, 5, 60000) || !socialRateOk('friend-voice-note-hour', me.clientId, 60, 3600000)) return reply({ ok: false, reason: 'rate' });
    patterns.onAction({ kind: 'voice-note', from: me.clientId, to: toClientId, username: me.username });
    const noteId = 'v' + crypto.randomBytes(12).toString('hex');
    const friendInfo = (friends.get(me.clientId) || new Map()).get(toClientId);
    try {
      await store.saveVoiceNote({
        id: noteId, pair: key, from: me.clientId, fromName: me.username,
        to: toClientId, toName: friendInfo ? friendInfo.username : '',
        mime: note.mime, durationMs: note.ms, bytes: note.bytes,
        transcript: note.transcript, tags: modTags.quickTags(note.transcript),
      });
    } catch (err) {
      console.error('[voice-note] store failed:', err.message);
      return reply({ ok: false, reason: 'store' });
    }
    // The upload took a moment; the socket may have gone or the friendship
    // ended meanwhile. Then the clip is not a message, so it is not kept.
    if (profiles.get(socket.id) !== me || !isFriend(me.clientId, toClientId) || isBlockedPair(me.clientId, toClientId)
      || voiceStateFor(me.clientId, toClientId) !== 'on') {
      store.deleteVoiceNotes([noteId]).catch(() => {});
      return reply({ ok: false, reason: 'unreachable' });
    }
    const msg = deliverFriendMessage(socket, me, toClientId, {
      text: '', gif: null, replyTo: note.replyTo, voice: { id: noteId, ms: note.ms, mime: note.mime },
    }, note.id);
    reply({ ok: true, id: msg.id, ts: msg.ts, voice: msg.voice });
    if (note.transcript) {
      automod.onChatText({
        from: { clientId: me.clientId, account: socketAuth.get(socket.id) || null, ip: getClientIp(socket), deviceId: me.deviceId || null, username: me.username, country: me.countryName },
        to: toClientId, pair: pairKey(me.clientId, toClientId), text: note.transcript, kind: 'voice-note',
      });
    }
    // Better tags for the owner's review queue, off the request path.
    if (note.transcript && modTags.aiConfigured()) {
      modTags.tagTranscript(note.transcript)
        .then((tags) => store.setVoiceNoteTags(noteId, tags))
        .catch((err) => console.error('[voice-note] tagging failed:', err.message));
    }
  });

  // Asking a friend to turn voice messages on. Answered by that friend with
  // 'voice-note-respond'; both sides are told every change of state.
  const emitVoiceState = (a, b, extra) => {
    const sa = getSocketByClientId(a);
    if (sa) sa.emit('voice-note-state', { clientId: b, state: voiceStateFor(a, b), ...(extra && extra[a]) });
    const sb = getSocketByClientId(b);
    if (sb) sb.emit('voice-note-state', { clientId: a, state: voiceStateFor(b, a), ...(extra && extra[b]) });
  };
  socket.on('voice-note-request', ({ toClientId } = {}) => {
    const me = profiles.get(socket.id);
    toClientId = validId(toClientId);
    if (!me || !toClientId || toClientId === me.clientId) return;
    if (!ageGate('friends').ok || ageAssurance.isRestricted(toClientId)) return;
    if (!isFriend(me.clientId, toClientId) || isBlockedPair(me.clientId, toClientId)) return;
    const state = voiceStateFor(me.clientId, toClientId);
    // Already on, already asked, or they asked first (answered with respond).
    if (state !== 'off') return emitVoiceState(me.clientId, toClientId);
    if (!socialRateOk('voice-note-request', me.clientId, 5, 60 * 60 * 1000)) return;
    voiceConsent.set(pairKey(me.clientId, toClientId), { state: 'pending', by: me.clientId, ts: Date.now() });
    persistSocial();
    store.recordFeature('voice_request');
    emitVoiceState(me.clientId, toClientId, { [toClientId]: { fromUsername: me.username } });
  });

  socket.on('voice-note-respond', ({ fromClientId, accept } = {}) => {
    const me = profiles.get(socket.id);
    fromClientId = validId(fromClientId);
    if (!me || !fromClientId) return;
    const key = pairKey(me.clientId, fromClientId);
    const c = voiceConsent.get(key);
    // Only the person who was asked can answer.
    if (!c || c.state !== 'pending' || c.by !== fromClientId) return;
    if (accept && isFriend(me.clientId, fromClientId) && !isBlockedPair(me.clientId, fromClientId)) {
      voiceConsent.set(key, { state: 'on', by: fromClientId, ts: Date.now() });
      store.recordFeature('voice_accept');
    } else {
      voiceConsent.delete(key);
    }
    persistSocial();
    emitVoiceState(me.clientId, fromClientId, { [fromClientId]: accept ? { accepted: true } : { declined: true } });
  });

  // Either friend can turn voice messages off again at any time.
  socket.on('voice-note-disable', ({ clientId: otherClientId } = {}) => {
    const me = profiles.get(socket.id);
    otherClientId = validId(otherClientId);
    if (!me || !otherClientId) return;
    if (!voiceConsent.delete(pairKey(me.clientId, otherClientId))) return;
    persistSocial();
    emitVoiceState(me.clientId, otherClientId);
  });

  // The audio behind a voice message, for either person in that conversation.
  socket.on('voice-note-get', async ({ id, chatWith } = {}, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const me = profiles.get(socket.id);
    chatWith = validId(chatWith);
    const noteId = typeof id === 'string' && /^v[a-f0-9]{24}$/.test(id) ? id : null;
    if (!me || !chatWith || !noteId) return reply({ ok: false });
    if (!socialRateOk('voice-note-get', me.clientId, 60, 60000)) return reply({ ok: false });
    let rec = null;
    try { rec = await store.getVoiceNote(noteId); } catch (err) {
      console.error('[voice-note] read failed:', err.message);
    }
    if (!rec || rec.pair !== pairKey(me.clientId, chatWith)) return reply({ ok: false });
    reply({ ok: true, mime: rec.mime, data: rec.bytes });
  });

  // Reactions on a stored friend message. Unlike stranger reactions these are
  // persisted, so they survive a reload on both sides - a reaction that vanishes
  // when you reopen the chat reads as a bug.
  socket.on('friend-reaction', ({ toClientId, id, emoji, on } = {}) => {
    const me = profiles.get(socket.id);
    toClientId = validId(toClientId);
    const msgId = cleanMsgId(id);
    if (!me || !toClientId || !msgId || !REACTION_SET.has(emoji)) return;
    if (!canOpenThread(me.clientId, toClientId) || isBlockedPair(me.clientId, toClientId)) return;
    const now = Date.now();
    let rl = reactRate.get(socket.id);
    if (!rl || now - rl.start > 5000) { rl = { start: now, n: 0 }; reactRate.set(socket.id, rl); }
    if (++rl.n > 25) return;

    const list = friendChats.get(pairKey(me.clientId, toClientId));
    const msg = list && list.find((m) => m.id === msgId);
    if (!msg) return;
    // reactions: emoji -> array of clientIds, so each side can tell its own
    // reaction from the other's and toggle only its own.
    if (!msg.reactions) msg.reactions = {};
    const who = msg.reactions[emoji] || [];
    const has = who.indexOf(me.clientId) !== -1;
    if (on && !has) msg.reactions[emoji] = who.concat(me.clientId);
    else if (!on && has) {
      const left = who.filter((c) => c !== me.clientId);
      if (left.length) msg.reactions[emoji] = left; else delete msg.reactions[emoji];
    } else return;
    if (!Object.keys(msg.reactions).length) delete msg.reactions;
    persistSocial();
    if (on) store.recordFeature('chat_reaction');

    const targetSocket = getSocketByClientId(toClientId);
    if (targetSocket) {
      targetSocket.emit('friend-reaction', { fromClientId: me.clientId, id: msgId, emoji, on: !!on });
    }
  });

  // Unsend: the author takes a stored message back. It goes from the thread on
  // both sides and from the recipient's unread count. The moderation transcript
  // keeps it - unsending is for regret, not for erasing evidence.
  socket.on('friend-message-delete', ({ toClientId, id } = {}) => {
    const me = profiles.get(socket.id);
    toClientId = validId(toClientId);
    const msgId = cleanMsgId(id);
    if (!me || !toClientId || !msgId) return;
    const key = pairKey(me.clientId, toClientId);
    const list = friendChats.get(key);
    const idx = list ? list.findIndex((m) => m.id === msgId && m.from === me.clientId) : -1;
    if (idx === -1) return;
    const [removed] = list.splice(idx, 1);
    if (!list.length) friendChats.delete(key);
    if (removed.voice) store.deleteVoiceNotes([removed.voice.id]).catch(() => {});
    const unreadGone = removeNotificationsWhere(toClientId,
      (n) => n.type === 'message' && n.fromClientId === me.clientId && n.msgId === msgId);
    noteThreadChange(key, { id: msgId, t: 'del' });
    persistSocial();
    store.recordFeature('chat_unsend');
    socket.emit('friend-message-deleted', { chatWith: toClientId, id: msgId });
    const targetSocket = getSocketByClientId(toClientId);
    if (targetSocket) {
      targetSocket.emit('friend-message-deleted', { chatWith: me.clientId, id: msgId });
      if (unreadGone) syncClientState(targetSocket, toClientId);
    }
  });

  // Delete for me: anyone in the thread can remove any message from their own
  // copy, permanently. The other person keeps it (this is not unsend), and the
  // moderation transcript is untouched. Once both sides have deleted it, it is
  // gone from the thread.
  socket.on('friend-message-hide', ({ friendClientId, id } = {}) => {
    const me = profiles.get(socket.id);
    friendClientId = validId(friendClientId);
    const msgId = cleanMsgId(id);
    if (!me || !friendClientId || !msgId) return;
    const key = pairKey(me.clientId, friendClientId);
    const list = friendChats.get(key);
    const idx = list ? list.findIndex((m) => m.id === msgId) : -1;
    if (idx === -1) return;
    const msg = list[idx];
    const hidden = new Set(msg.hiddenFor || []);
    hidden.add(me.clientId);
    if (hidden.has(friendClientId)) {
      list.splice(idx, 1);
      if (!list.length) friendChats.delete(key);
      if (msg.voice) store.deleteVoiceNotes([msg.voice.id]).catch(() => {});
    } else {
      msg.hiddenFor = Array.from(hidden);
    }
    const unreadGone = removeNotificationsWhere(me.clientId,
      (n) => n.type === 'message' && n.fromClientId === friendClientId && n.msgId === msgId);
    persistSocial();
    store.recordFeature('chat_delete_for_me');
    // Every device of mine drops it; the friend is not told.
    socket.emit('friend-message-hidden', { chatWith: friendClientId, id: msgId });
    if (unreadGone) syncClientState(socket, me.clientId);
  });

  // Edit: the author fixes a typo in a text message they sent recently. Same
  // filters as sending. The moderation transcript keeps the original and gets
  // the new wording as its own row, so an edit cannot launder what was said.
  // A refused edit answers with the stored copy, so the sender's optimistic
  // bubble goes back to what the other person actually sees.
  socket.on('friend-message-edit', ({ toClientId, id, text } = {}) => {
    const me = profiles.get(socket.id);
    toClientId = validId(toClientId);
    const msgId = cleanMsgId(id);
    if (!me || !toClientId || !msgId || typeof text !== 'string') return;
    const key = pairKey(me.clientId, toClientId);
    const msg = (friendChats.get(key) || []).find((m) => m.id === msgId && m.from === me.clientId);
    if (!msg || !msg.text || msg.voice) return;
    const next = text.trim().slice(0, 1000);
    const restore = (reason) => socket.emit('friend-message-edited', {
      chatWith: toClientId, id: msgId, text: msg.text, edited: msg.edited || null, refused: reason,
    });
    if (!next) return restore('empty');
    if (next === msg.text) return restore(null);
    if (Date.now() - msg.ts > FRIEND_EDIT_WINDOW_MS) return restore('too-old');
    if (!canOpenThread(me.clientId, toClientId) || isBlockedPair(me.clientId, toClientId)) return restore('unreachable');
    if (containsLink(next)) return restore('link');
    if (UNSAFE_RE.test(next)) return restore('unsafe');
    if (!socialRateOk('friend-message-edit', me.clientId, 10, 60000)) return restore('rate');
    msg.text = next;
    msg.edited = Date.now();
    const friendInfo = (friends.get(me.clientId) || new Map()).get(toClientId);
    store.addTranscript({
      kind: 'friend', pair: key, from: me.username, fromClientId: me.clientId,
      to: friendInfo ? friendInfo.username : toClientId, toClientId,
      country: me.countryName, text: '[edited] ' + next, msgId,
    });
    automod.onChatText({
      from: { clientId: me.clientId, account: socketAuth.get(socket.id) || null, ip: getClientIp(socket), deviceId: me.deviceId || null, username: me.username, country: me.countryName },
      to: toClientId, pair: key, text: next, kind: 'chat',
    });
    // An unread notification still quoting the old words shows the new ones.
    for (const n of notifications.get(toClientId) || []) {
      if (n.type === 'message' && n.fromClientId === me.clientId && n.msgId === msgId) n.text = next;
    }
    noteThreadChange(key, { id: msgId, t: 'edit', text: next, edited: msg.edited });
    persistSocial();
    store.recordFeature('chat_edit');
    store.recordFeatureUser('chat_edit', me.clientId);
    const wire = { id: msgId, text: next, edited: msg.edited };
    socket.emit('friend-message-edited', { chatWith: toClientId, ...wire });
    const targetSocket = getSocketByClientId(toClientId);
    if (targetSocket) targetSocket.emit('friend-message-edited', { chatWith: me.clientId, ...wire });
  });

  // "typing…" in a direct chat. Relayed only between people who could message
  // each other anyway, and never faster than a human types.
  socket.on('friend-typing', ({ toClientId } = {}) => {
    const me = profiles.get(socket.id);
    toClientId = validId(toClientId);
    if (!me || !toClientId || toClientId === me.clientId) return;
    const now = Date.now();
    if (me.lastFriendTypingAt && now - me.lastFriendTypingAt < 1000) return;
    me.lastFriendTypingAt = now;
    if (!canOpenThread(me.clientId, toClientId) || isBlockedPair(me.clientId, toClientId)) return;
    // Someone who cannot send right now is not "typing" to anyone either.
    const gate = dmGate(me.clientId, toClientId);
    if (gate !== 'open' && gate !== 'one') return;
    if (statusHidden.get(me.clientId)) return; // appearing offline means not typing either
    const targetSocket = getSocketByClientId(toClientId);
    if (targetSocket) targetSocket.emit('friend-typing', { fromClientId: me.clientId });
  });

  // Device acknowledgement: these friend messages are on this device. Only
  // then are they "delivered" for devices that announced caps: ['ack'].
  socket.on('friend-message-received', ({ friendClientId, ids } = {}) => {
    const me = profiles.get(socket.id);
    friendClientId = validId(friendClientId);
    if (!me || !friendClientId || !Array.isArray(ids) || isBlockedPair(me.clientId, friendClientId)) return;
    const want = new Set(ids.slice(0, 200).map(cleanMsgId).filter(Boolean));
    if (!want.size) return;
    const done = markDelivered(friendClientId, me.clientId, want);
    if (!done.length) return;
    const s = getSocketByClientId(friendClientId);
    if (s) s.emit('friend-message-delivered', { toClientId: me.clientId, ids: done });
  });

  // What was edited or unsent in my threads since `since` (a server time the
  // client was last told), for chats it has cached but not open.
  socket.on('get-friend-changes', ({ since } = {}) => {
    const me = profiles.get(socket.id);
    if (!me || typeof since !== 'number') return;
    socket.emit('friend-changes', { ts: Date.now(), changes: changesSince(me.clientId, since) });
  });

  socket.on('get-friend-chat', ({ friendClientId, limit, before, beforeId } = {}) => {
    const me = profiles.get(socket.id);
    friendClientId = validId(friendClientId);
    // Same bar as sending: a "message back" conversation with a recent match
    // is stored like any other, so it has to be loadable too - otherwise the
    // chat opened empty and every earlier message looked lost.
    if (!me || !friendClientId || !canOpenThread(me.clientId, friendClientId)) return;
    if (isBlockedPair(me.clientId, friendClientId)) return;
    // Paging is opt-in: a client that names a `limit` gets the newest page and
    // walks back with `before`; one that sends nothing (a cached page, Android
    // 3.9.x) gets the whole stored thread as it always did. The store keeps at
    // most 200 messages per chat, so that is bounded, just not small.
    const thread = visibleThread(me.clientId, friendClientId);
    const paged = pageThread(thread, { limit, before, beforeId });
    socket.emit('friend-chat-history', {
      friendClientId,
      messages: paged.messages,
      ...(paged.paged ? { hasMore: paged.hasMore, older: paged.older } : {}),
      gate: dmGate(me.clientId, friendClientId),
      voice: voiceStateFor(me.clientId, friendClientId),
      disappearing: disappearingFor(me.clientId, friendClientId),
    });
  });

  // Disappearing messages on or off for one conversation. Both people see it
  // in the chat itself (no push), and either can turn it off again.
  socket.on('chat-disappearing', ({ friendClientId, on } = {}) => {
    const me = profiles.get(socket.id);
    friendClientId = validId(friendClientId);
    if (!me || !friendClientId || !canOpenThread(me.clientId, friendClientId)) return;
    if (isBlockedPair(me.clientId, friendClientId)) return;
    const key = pairKey(me.clientId, friendClientId);
    if (on === true) disappearing.set(key, { by: me.clientId, at: Date.now() }); else disappearing.delete(key);
    persistSocial();
    store.recordFeature(on === true ? 'disappearing_on' : 'disappearing_off');
    for (const [who, other] of [[me.clientId, friendClientId], [friendClientId, me.clientId]]) {
      const s = getSocketByClientId(who);
      if (s) s.emit('chat-disappearing', { friendClientId: other, ...disappearingFor(who, other), byName: me.username });
    }
  });

  socket.on('mark-messages-read', ({ friendClientId } = {}) => {
    const me = profiles.get(socket.id);
    friendClientId = validId(friendClientId);
    // Deliberately not gated on isFriend(): messages also arrive from people in
    // the chat-history "message back" list, and from someone who has since been
    // removed as a friend. Gating on friendship left those notifications in the
    // store forever - the client hid the badge locally, and the next state-sync
    // or reload brought the same unread count straight back.
    if (!me || !friendClientId) return;
    const list = notifications.get(me.clientId);
    if (!list) return;
    const remaining = list.filter((n) => !(n.type === 'message' && n.fromClientId === friendClientId));
    if (remaining.length === list.length) return;
    notifications.set(me.clientId, remaining);
    persistSocial();
    // Push the truth back: the badge is rendered from state-sync, so without
    // this the count only looks cleared until the next sync.
    syncClientState(socket, me.clientId);
  });

  // Read receipts: when I (the viewer) open a chat, mark every message the
  // friend sent me as seen and persist it, so the sender still sees "Seen"
  // after reopening the chat or reconnecting - not just while both are live.
  socket.on('chat-seen', ({ friendClientId } = {}) => {
    const me = profiles.get(socket.id);
    friendClientId = validId(friendClientId);
    if (!me || !friendClientId || !canOpenThread(me.clientId, friendClientId)) return;
    if (isBlockedPair(me.clientId, friendClientId)) return;
    const key = pairKey(me.clientId, friendClientId);
    const list = friendChats.get(key);
    let changed = false;
    if (list) {
      for (const m of list) {
        if (m.from === friendClientId && !m.seen) { m.seen = true; m.delivered = true; changed = true; }
      }
      if (changed) persistSocial();
    }
    const targetSocket = getSocketByClientId(friendClientId);
    if (targetSocket) targetSocket.emit('chat-seen', { byClientId: me.clientId, ts: Date.now() });
  });

  socket.on('clear-notification', ({ notificationId } = {}) => {
    const me = profiles.get(socket.id);
    if (!me || typeof notificationId !== 'string') return;
    removeNotification(me.clientId, notificationId);
  });

  // The Requests tab was looked at. Informational rows ("<name> accepted your
  // friend request") stop counting in the badge but stay in the list; rows
  // that need an answer (a request, a call-back) keep counting until answered.
  // Before this, an accepted-request row counted until dismissed one by one,
  // so the badge read as an alert that would not go away.
  socket.on('mark-notifications-seen', () => {
    const me = profiles.get(socket.id);
    if (!me) return;
    let changed = false;
    for (const n of notifications.get(me.clientId) || []) {
      if ((n.type === 'friend_accepted' || n.type === 'post_reply') && !n.seen) { n.seen = true; changed = true; }
    }
    if (!changed) return;
    persistSocial();
    syncClientState(socket, me.clientId);
  });

  // --- Call back: re-connect directly with someone from call history ---
  socket.on('call-back-request', ({ targetClientId } = {}) => {
    const me = profiles.get(socket.id);
    targetClientId = validId(targetClientId);
    if (!me || !targetClientId || targetClientId === me.clientId) return;
    store.recordFeature('call_back');
    // A block must not be detectable by the person it is aimed at, so a blocked
    // pair is answered exactly like someone who is offline (and the later ask
    // below is acknowledged and dropped). Only someone never met is told so.
    if (!knowsEachOther(me.clientId, targetClientId)) {
      return socket.emit('call-back-request-result', { ok: false, reason: 'blocked' });
    }
    if (isBlockedPair(me.clientId, targetClientId)) {
      return socket.emit('call-back-request-result', { ok: false, reason: 'offline', canQueue: true });
    }
    if (!socialRateOk('call-back', me.clientId, 6, 60000)) {
      return socket.emit('call-back-request-result', { ok: false, reason: 'rate' });
    }
    if (!acceptsCalls(targetClientId)) {
      // Deliberately not "offline": they are here, they just aren't taking
      // calls, and queueing one for later would ring them anyway.
      return socket.emit('call-back-request-result', { ok: false, reason: 'calls-off' });
    }
    const targetSocketId = clientSockets.get(targetClientId);
    const targetSocket = targetSocketId ? io.sockets.sockets.get(targetSocketId) : null;
    if (!targetSocket) {
      // The peer is offline: don't yank the caller off their screen. Let the
      // client keep its calling-back panel and offer to queue the request for
      // later (delivered as a notification when the peer comes back online).
      // Their phone still rings: a push alone, so the inbox only gets a row
      // if the caller chooses to queue one.
      push.send(targetClientId, {
        topic: `call:${me.clientId}`,
        title: `${me.username} is calling you`,
        body: 'Open TalkLive to pick up.',
        url: `/?open=chat&with=${encodeURIComponent(me.clientId)}`,
        kind: 'call',
      }).catch(() => {});
      return socket.emit('call-back-request-result', { ok: false, reason: 'offline', canQueue: true });
    }
    // Deliver even if the target is currently on a call: they get the banner and
    // can choose to switch (which ends their current call). No 'busy' rejection.

    // One ask at a time per pair: a retry replaces the queued notification
    // rather than stacking another "wants to talk" row.
    removeNotificationsWhere(targetClientId, (n) => n.type === 'call_back_request' && n.fromClientId === me.clientId);
    notePendingCallBack(me.clientId, targetClientId);
    // Online, but on an old text-only page with no ringing UI: the caller
    // used to ring into silence for 45s. Leave the ask in their inbox and tell
    // the caller the truth straight away. Current /chat pages ring (canRing).
    if (!canRing(profiles.get(targetSocketId))) {
      pushNotification(targetClientId, {
        type: 'call_back_request',
        fromClientId: me.clientId,
        username: me.username,
        countryCode: me.country,
      });
      return socket.emit('call-back-request-result', { ok: false, reason: 'away', queued: true });
    }
    targetSocket.emit('call-back-request', {
      fromClientId: me.clientId,
      username: me.username,
      countryCode: me.country,
    });
    pushNotification(targetClientId, {
      type: 'call_back_request',
      fromClientId: me.clientId,
      username: me.username,
      countryCode: me.country,
    });

    // Tells the caller what the other phone is doing: on another call, open
    // (ringing on screen) or in the background (a notification only).
    const targetProfile = profiles.get(targetSocketId);
    socket.emit('call-back-request-result', {
      ok: true,
      pending: true,
      busy: partners.has(targetSocketId),
      inApp: !(targetProfile && targetProfile.hidden),
    });
  });

  // Queue a call-back request for an offline peer ("send request for later").
  // Stored as a notification and delivered when they next come online; if they
  // happen to be online right now it's delivered live too.
  socket.on('call-back-request-later', ({ targetClientId } = {}) => {
    const me = profiles.get(socket.id);
    targetClientId = validId(targetClientId);
    if (!me || !targetClientId || targetClientId === me.clientId) return;
    if (!knowsEachOther(me.clientId, targetClientId)) {
      return socket.emit('call-back-later-result', { ok: false, reason: 'blocked', targetClientId });
    }
    if (isBlockedPair(me.clientId, targetClientId)) {
      return socket.emit('call-back-later-result', { ok: true, targetClientId });
    }
    if (!acceptsCalls(targetClientId)) {
      return socket.emit('call-back-later-result', { ok: false, reason: 'calls-off', targetClientId });
    }
    if (!socialRateOk('call-back', me.clientId, 6, 60000)) {
      return socket.emit('call-back-later-result', { ok: false, reason: 'rate', targetClientId });
    }
    removeNotificationsWhere(targetClientId, (n) => n.type === 'call_back_request' && n.fromClientId === me.clientId);
    notePendingCallBack(me.clientId, targetClientId);
    pushNotification(targetClientId, {
      type: 'call_back_request',
      fromClientId: me.clientId,
      username: me.username,
      countryCode: me.country,
    });
    const targetSocket = getSocketByClientId(targetClientId);
    if (targetSocket && canRing(profiles.get(targetSocket.id))) {
      targetSocket.emit('call-back-request', {
        fromClientId: me.clientId,
        username: me.username,
        countryCode: me.country,
      });
    }
    socket.emit('call-back-later-result', { ok: true, targetClientId });
  });

  socket.on('call-back-respond', ({ fromClientId, accept } = {}) => {
    const me = profiles.get(socket.id);
    fromClientId = validId(fromClientId);
    if (!me || !fromClientId) return;

    // Only an ask that is actually pending can be answered. Without this, any
    // client could "accept" a call-back nobody made and be force-paired with
    // whichever online clientId it named. A queued ask sitting in this inbox
    // counts too - the in-memory index does not outlive a restart, the inbox does.
    const queued = (notifications.get(me.clientId) || [])
      .some((n) => n.type === 'call_back_request' && n.fromClientId === fromClientId);
    const askedAt = takePendingCallBack(fromClientId, me.clientId);
    const wasAsked = !!askedAt || queued;
    // The badge is drawn from state-sync; without this it kept counting the
    // answered ask until the next sync came along for some other reason.
    if (removeNotificationsWhere(me.clientId, (n) => n.type === 'call_back_request' && n.fromClientId === fromClientId)) {
      syncClientState(socket, me.clientId);
    }

    const requesterSocketId = clientSockets.get(fromClientId);
    const requesterSocket = requesterSocketId ? io.sockets.sockets.get(requesterSocketId) : null;

    if (!accept) {
      if (wasAsked && requesterSocket) requesterSocket.emit('call-back-declined', { byClientId: me.clientId, username: me.username });
      return;
    }

    if (!wasAsked || isBlockedPair(me.clientId, fromClientId)) {
      return socket.emit('call-back-request-result', { ok: false, reason: 'expired' });
    }
    const requesterProfile = requesterSocket ? profiles.get(requesterSocketId) : null;
    if (!requesterSocket || !requesterProfile) {
      return socket.emit('call-back-request-result', { ok: false, reason: 'offline' });
    }

    // The ask may be hours old - queued while this user was away. By now the
    // person who made it may be deep in another call, or on the text-only
    // page. Force-pairing them then dropped the call they were in, or left
    // this side on "Connecting…" to a page that ignores voice matches. So only
    // a caller who is still ringing (or free) is connected; otherwise the ask
    // turns around and they get "<name> is free to talk", theirs to answer.
    const requesterPartner = partners.get(requesterSocketId);
    const stillRinging = !!askedAt && Date.now() - askedAt < CALL_BACK_LIVE_MS;
    const requesterBusy = !!requesterPartner && requesterPartner !== socket.id && !stillRinging;
    if (!canTakeCall(requesterProfile) || requesterBusy) {
      removeNotificationsWhere(fromClientId, (n) => n.type === 'call_back_request' && n.fromClientId === me.clientId);
      notePendingCallBack(me.clientId, fromClientId);
      pushNotification(fromClientId, {
        type: 'call_back_request',
        fromClientId: me.clientId,
        username: me.username,
        countryCode: me.country,
      });
      if (canRing(requesterProfile)) {
        requesterSocket.emit('call-back-request', { fromClientId: me.clientId, username: me.username, countryCode: me.country });
      }
      store.recordFeature('call_back_turned');
      return socket.emit('call-back-request-result', { ok: false, reason: 'busy-queued' });
    }

    // Force-pair directly, bypassing the normal matching queue/filters.
    disconnectPartner(socket.id);
    disconnectPartner(requesterSocketId);
    clearFromQueue(socket.id);
    clearFromQueue(requesterSocketId);
    clearWaitFallbackTimer(socket.id);
    clearWaitFallbackTimer(requesterSocketId);

    partners.set(socket.id, requesterSocketId);
    partners.set(requesterSocketId, socket.id);

    const key = pairKey(me.clientId, requesterProfile.clientId);
    hearts.delete(key);
    me.matchedAt = Date.now();
    requesterProfile.matchedAt = me.matchedAt;

    // Call-backs are always voice calls, whatever pool either side was in.
    me.mode = 'talk';
    requesterProfile.mode = 'talk';
    me.pairId = requesterProfile.pairId = newPairId();
    const samePersonality = sharedPersonality(me, requesterProfile);
    requesterSocket.emit('matched', { initiator: true, partner: publicProfile(me), rematched: false, callback: true, mode: 'talk', pairId: me.pairId, samePersonality, sameFilms: sharedFilms(requesterProfile, me) });
    socket.emit('matched', { initiator: false, partner: publicProfile(requesterProfile), rematched: false, callback: true, mode: 'talk', pairId: me.pairId, samePersonality, sameFilms: sharedFilms(me, requesterProfile) });
    rememberPairing(socket, me, requesterSocket, requesterProfile);
  });

  // The caller gave up before an answer: take the ask back, so the other side's
  // banner and inbox row stop offering a call nobody is waiting on.
  socket.on('call-back-cancel', ({ targetClientId } = {}) => {
    const me = profiles.get(socket.id);
    targetClientId = validId(targetClientId);
    if (!me || !targetClientId) return;
    const m = pendingCallBacks.get(targetClientId);
    const live = !!(m && m.delete(me.clientId));
    if (m && !m.size) pendingCallBacks.delete(targetClientId);
    // The in-memory index does not outlive a restart but the inbox row does,
    // so a cancel must still take a queued row back.
    const queued = removeNotificationsWhere(targetClientId, (n) => n.type === 'call_back_request' && n.fromClientId === me.clientId);
    if (!live && !queued) return;
    const targetSocket = getSocketByClientId(targetClientId);
    if (targetSocket) {
      targetSocket.emit('call-back-cancelled', { fromClientId: me.clientId });
      syncClientState(targetSocket, targetClientId);
    }
  });

  // --- In-chat voice-call invites ------------------------------------------
  // 1) Inviter (on /chat, mid-conversation) taps the phone icon → the current
  //    partner gets a popup.
  socket.on('voice-invite', () => {
    const me = profiles.get(socket.id);
    const partnerId = partners.get(socket.id);
    if (!me || !partnerId) return;
    // Throttle: one invite per 5s per socket so the popup can't be spammed.
    const now = Date.now();
    if (me.lastVoiceInviteAt && now - me.lastVoiceInviteAt < 5000) return;
    me.lastVoiceInviteAt = now;
    const partnerSocket = io.sockets.sockets.get(partnerId);
    const partnerProfile = profiles.get(partnerId);
    if (!partnerSocket || !partnerProfile) return;
    // Remember who asked, so only a real invite can be answered (below).
    partnerProfile.voiceInviteFrom = { socketId: socket.id, ts: now };
    partnerSocket.emit('voice-invite', { username: me.username, countryCode: me.country });
  });

  // 2) Invitee answers the popup. Decline → tell the inviter. Accept → mint a
  //    one-time rendezvous token and send it to BOTH sides; each browser then
  //    navigates to /call?invite=<token>.
  socket.on('voice-invite-respond', ({ accept } = {}) => {
    const me = profiles.get(socket.id);
    const partnerId = partners.get(socket.id);
    if (!me || !partnerId) return;
    const partnerSocket = io.sockets.sockets.get(partnerId);
    const partnerProfile = profiles.get(partnerId);
    if (!partnerSocket || !partnerProfile) return;
    // Only an invite this partner actually sent, and recently, can be
    // answered. Without this either side of a text chat could "accept" an
    // invite nobody made and pull the other person off /chat into a call.
    const asked = me.voiceInviteFrom;
    delete me.voiceInviteFrom;
    if (!asked || asked.socketId !== partnerId || Date.now() - asked.ts > VOICE_INVITE_ANSWER_MS) return;
    if (!accept) {
      partnerSocket.emit('voice-invite-declined', { username: me.username });
      return;
    }
    const token = 'vi_' + crypto.randomBytes(12).toString('hex');
    const invite = { clients: [me.clientId, partnerProfile.clientId], joined: new Map() };
    invite.timer = setTimeout(() => voiceInvites.delete(token), VOICE_INVITE_TTL_MS);
    voiceInvites.set(token, invite);
    store.recordFeature('voice_invite');
    socket.emit('voice-invite-accepted', { token });
    partnerSocket.emit('voice-invite-accepted', { token });
  });

  // 3) Both land on /call with the token (fresh sockets). First arrival waits;
  //    the second one triggers a force-pair in talk mode, exactly like an
  //    accepted call-back.
  socket.on('voice-invite-join', ({ token } = {}) => {
    const me = profiles.get(socket.id);
    if (!me || typeof token !== 'string' || !/^vi_[a-f0-9]{24}$/.test(token)) return;
    const invite = voiceInvites.get(token);
    if (!invite || !invite.clients.includes(me.clientId)) return;
    invite.joined.set(me.clientId, socket.id);

    const otherClientId = invite.clients.find((c) => c !== me.clientId);
    const otherSocketId = invite.joined.get(otherClientId);
    const otherSocket = otherSocketId ? io.sockets.sockets.get(otherSocketId) : null;
    const otherProfile = otherSocket ? profiles.get(otherSocketId) : null;
    // First one here - wait for the partner. A socket that has since lost its
    // profile (re-registering) is waited on too, not paired half-built.
    if (!otherSocket || !otherProfile) return;

    clearTimeout(invite.timer);
    voiceInvites.delete(token);
    // One of them blocked the other on the way over: no call.
    if (isBlockedPair(me.clientId, otherClientId)) return;

    for (const id of [socket.id, otherSocketId]) {
      disconnectPartner(id);
      clearFromQueue(id);
      clearWaitFallbackTimer(id);
    }
    partners.set(socket.id, otherSocketId);
    partners.set(otherSocketId, socket.id);

    hearts.delete(pairKey(me.clientId, otherProfile.clientId));
    me.matchedAt = Date.now();
    otherProfile.matchedAt = me.matchedAt;
    me.mode = 'talk';
    otherProfile.mode = 'talk';
    me.pairId = otherProfile.pairId = newPairId();
    const samePersonality = sharedPersonality(me, otherProfile);
    otherSocket.emit('matched', { initiator: true, partner: publicProfile(me), rematched: false, callback: true, mode: 'talk', pairId: me.pairId, samePersonality, sameFilms: sharedFilms(otherProfile, me) });
    socket.emit('matched', { initiator: false, partner: publicProfile(otherProfile), rematched: false, callback: true, mode: 'talk', pairId: me.pairId, samePersonality, sameFilms: sharedFilms(me, otherProfile) });
    rememberPairing(socket, me, otherSocket, otherProfile);
  });

  socket.on('disconnect', (reason) => {
    // The socket went away rather than the user pressing anything, so tell
    // whoever they were talking to exactly that - unless it looks like a blip
    // in a live call, which is held open for a moment (see parkPairing).
    if (!parkedSockets.has(socket.id)
      && !(INVOLUNTARY_DROPS.has(reason) && parkPairing(socket.id, profiles.get(socket.id)))) {
      disconnectPartner(socket.id, { dropped: true });
    }
    noteSearchAbandoned(socket.id);
    clearFromQueue(socket.id);
    clearWaitFallbackTimer(socket.id);
    clearChatAway(socket.id);
    const profile = profiles.get(socket.id);
    if (profile && clientSockets.get(profile.clientId) === socket.id) {
      clientSockets.delete(profile.clientId);
      scheduleGuestFriendIdRelease(profile.clientId);
      // Someone appearing offline leaves no "last seen" behind either.
      if (statusHidden.get(profile.clientId)) {
        if (lastSeen.delete(profile.clientId)) persistSocial();
      } else if (friends.has(profile.clientId) || chatHistory.has(profile.clientId)) {
        lastSeen.set(profile.clientId, Date.now());
        persistSocial();
      }
      // Flip this user's green dot off in friends' lists and in anyone's
      // "message back" panel right away.
      resyncWatchers(profile.clientId);
    }
    profiles.delete(socket.id);
    socketAuth.delete(socket.id);
    // Keyed by socket.id, which is never reused - without this the chat-flood
    // counter accumulates one entry per socket that ever sent a message and is
    // never reclaimed.
    chatRate.delete(socket.id);
    reactRate.delete(socket.id);
    broadcastOnlineCount();
  });
});

// --- Periodic sweep of short-lived bookkeeping ----------------------------
//
// These maps are keyed by clientId, IP or pair - none of which have a
// disconnect hook that can retire them - and every one of them only ever grew.
// On a single 512MB machine that is a slow leak with a hard ending: the app
// already idles around 218MB and OOM-restarted in a loop when it was given
// 256MB, so an unbounded map is a crash, not just untidiness.
//
// Each entry below is either time-stamped or tied to a live socket, so a sweep
// every 10 minutes reclaims them safely. Unref'd so it never holds the process
// open on shutdown.
const IDENTITY_TOKEN_TTL_MS = 7 * 24 * 60 * 60000; // a returning browser re-registers well inside a week
const HEART_TTL_MS = 60 * 60000;                   // a "talk again" wish is stale after an hour
const REPORT_COOLDOWN_TTL_MS = 24 * 60 * 60000;    // matches the cooldown the report handler enforces

function sweepEphemeralState() {
  const now = Date.now();

  // Identity tokens: drop any whose browser has neither registered recently nor
  // has a live socket. A returning user simply gets a freshly signed token.
  for (const [clientId, seenAt] of identityTokenSeen) {
    if (now - seenAt < IDENTITY_TOKEN_TTL_MS || clientSockets.has(clientId)) continue;
    identityTokenSeen.delete(clientId);
    identityTokens.delete(clientId);
  }
  // Any token with no seen-at record at all predates this bookkeeping.
  for (const clientId of identityTokens.keys()) {
    if (!identityTokenSeen.has(clientId) && !clientSockets.has(clientId)) identityTokens.delete(clientId);
  }

  for (const [key, rec] of signupAttempts) {
    if (now - rec.first > SIGNUP_WINDOW_MS) signupAttempts.delete(key);
  }
  for (const [email, rec] of signupCodes) {
    if (rec.expiresAt <= now) signupCodes.delete(email);
  }
  for (const [key, rec] of loginAttempts) {
    // Each key keeps its own window: the account-wide count lasts an hour.
    if (now - rec.first > (rec.windowMs || LOGIN_WINDOW_MS) && (!rec.until || rec.until < now)) loginAttempts.delete(key);
  }
  for (const [key, rec] of resetRequests) {
    if (now - rec.first > RESET_WINDOW_MS) resetRequests.delete(key);
  }
  // Expired reset codes are already unusable; this only stops the table from
  // accumulating dead rows on a server nobody is resetting passwords on.
  store.purgePasswordResets().catch(() => { /* swept again next pass */ });
  for (const [key, rec] of hearts) {
    if (now - (rec.ts || 0) > HEART_TTL_MS) hearts.delete(key);
  }
  for (const [key, ts] of reportCooldowns) {
    if (now - ts > REPORT_COOLDOWN_TTL_MS) reportCooldowns.delete(key);
  }
  for (const [clientId, entry] of declaredGender) {
    if (now - (entry.at || 0) > 24 * 60 * 60 * 1000 && !clientSockets.has(clientId)) declaredGender.delete(clientId);
  }
  recentPartners.sweep(now);
  // Pair holds carry their own expiry; this only reclaims the ones no matcher
  // pass happened to look at again.
  for (const [key, rec] of pairCooldowns) {
    if (!rec || rec.until <= now) pairCooldowns.delete(key);
  }
  // Status visibility and call availability are per-client preferences with
  // no expiry, but they only matter while someone could be watching or
  // calling: the client is online, has friends or has recent people.
  const stillSocial = (cid) => clientSockets.has(cid) || friends.has(cid) || chatHistory.has(cid);
  for (const [clientId, hidden] of statusHidden) {
    if (hidden && stillSocial(clientId)) continue;
    statusHidden.delete(clientId);
  }
  for (const [clientId, open] of callsOpen) {
    if (open === false && stillSocial(clientId)) continue;
    callsOpen.delete(clientId);
  }
  // Rate-limit records for sockets that are already gone.
  for (const socketId of chatRate.keys()) {
    if (!io.sockets.sockets.has(socketId)) chatRate.delete(socketId);
  }
  for (const socketId of reactRate.keys()) {
    if (!io.sockets.sockets.has(socketId)) reactRate.delete(socketId);
  }
  for (const [key, rl] of socialRate) {
    if (now - rl.start > rl.windowMs) socialRate.delete(key);
  }
  for (const [target, m] of pendingCallBacks) {
    for (const [from, ts] of m) {
      if (now - ts > CALL_BACK_TTL_MS) m.delete(from);
    }
    if (!m.size) pendingCallBacks.delete(target);
  }
  // Day-old friend requests and month-old inbox rows: requests expire on both
  // indexes together.
  let socialChanged = false;
  for (const [target, inbox] of friendRequests) {
    for (const [from, req] of inbox) {
      if (now - (req.ts || 0) > FRIEND_REQUEST_TTL_MS) { clearRequestPair(from, target); socialChanged = true; }
    }
  }
  // Outbox rows with no inbox row behind them (a request held after a
  // decline) expire on their own clock.
  for (const [from, outbox] of sentRequests) {
    for (const [target, req] of outbox) {
      if (now - (req.ts || 0) > FRIEND_REQUEST_TTL_MS) { clearRequestPair(from, target); socialChanged = true; }
    }
  }
  for (const [key, ts] of declinedRequests) {
    if (now - ts > DECLINE_HOLD_MS) { declinedRequests.delete(key); socialChanged = true; }
  }
  for (const [cid, list] of notifications) {
    const fresh = list.filter((n) => now - (n.ts || 0) <= SOCIAL_INBOX_TTL_MS);
    if (fresh.length === list.length) continue;
    socialChanged = true;
    if (fresh.length) notifications.set(cid, fresh); else notifications.delete(cid);
  }
  if (pruneChatHistory(now)) socialChanged = true;
  for (const cid of lastSeen.keys()) {
    if (friends.has(cid) || chatHistory.has(cid)) continue;
    lastSeen.delete(cid);
    socialChanged = true;
  }
  // Change markers expire with age; an emptied thread keeps its unsend markers
  // until then, so they are not tied to the thread still holding messages.
  for (const [key, list] of threadChanges) {
    const fresh = list.filter((c) => c.at > now - THREAD_CHANGES_TTL_MS);
    if (fresh.length === list.length) continue;
    if (fresh.length) threadChanges.set(key, fresh); else threadChanges.delete(key);
    socialChanged = true;
  }
  // A clear marker outlives its purpose once the thread itself is gone.
  for (const key of chatClears.keys()) {
    if (friendChats.has(key.slice(key.indexOf('|') + 1))) continue;
    chatClears.delete(key);
    socialChanged = true;
  }
  if (socialChanged) persistSocial();
}

const sweepTimer = setInterval(sweepEphemeralState, 10 * 60000);
if (sweepTimer.unref) sweepTimer.unref();

// Capture server-side crashes/rejections for the Errors dashboard tab. The
// uncaughtException handler logs + persists, then exits so the process manager
// restarts us in a clean state.
process.on('unhandledRejection', (err) => {
  console.error('[unhandledRejection]', err);
  store.addError({ source: 'server', message: String((err && err.message) || err).slice(0, 400), stack: String((err && err.stack) || '').slice(0, 1500), url: '', username: '', country: '' });
  admin.sendAlertEmail('server-error', 'Server error on TalkLive', `Unhandled rejection: ${String((err && err.message) || err)}\n\nReview at ${OWNER_URL}`);
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
  store.addError({ source: 'server', message: String(err.message || err).slice(0, 400), stack: String(err.stack || '').slice(0, 1500), url: '', username: '', country: '' });
  admin.sendAlertEmail('server-error', 'CRITICAL: server crash on TalkLive', `Uncaught exception: ${String(err.message || err)}\n${String(err.stack || '')}\n\nThe server is restarting. Review at ${OWNER_URL}`);
  store.persistNow();
  process.exit(1);
});

/*
 * Say plainly, at every boot, when nothing being stored will survive a deploy.
 *
 * With no DATABASE_URL the store falls back to a JSON file under DATA_DIR.
 * fly.toml points that at /data but mounts no volume there, so on the live app
 * it is an ordinary directory inside the container: every account, ban, report
 * and the owner dashboard's own password hash is destroyed by the next deploy -
 * and deploys are automatic on push. Until now the only trace was a cheerful
 * "[accounts] restored 0 account(s) from the store", which reads like a fresh
 * install rather than the third time this month the users were deleted.
 *
 * This warns; it does not refuse to boot. Halting would convert a durability
 * problem into an outage, and the file backend is entirely correct in local
 * development - which is why the warning is limited to production.
 */
function warnIfStorageIsEphemeral() {
  if (process.env.NODE_ENV !== 'production') return;
  const status = store.backendStatus;
  if (status.mode === 'postgres') return;

  // Serving the copy on the volume while the database is slow or down: every
  // save lands on disk and goes up when the database answers, so nothing is
  // at risk. Boots in this state are routine (a slow database at deploy time)
  // and reconnect within a minute, so only email if it lasts.
  if (status.mode === 'postgres-offline') {
    console.warn(`[storage] database unreachable (${status.error || 'unknown'}) - serving and saving the copy in ${status.dataDir}; it is pushed up when the database answers.`);
    setTimeout(() => {
      const st = store.backendStatus;
      if (st.mode === 'postgres') return;
      admin.sendAlertEmail(
        'database-offline',
        'TalkLive: database unreachable for 10+ minutes (nothing lost)',
        `The server has not been able to reach the database (${st.host}) for over 10 minutes.\n`
        + `Last error: ${st.error || 'unknown'}\n\n`
        + `Nothing is being lost: the app is running on the copy of the data kept on the Fly volume `
        + `and saves every change there. It retries the database every minute and copies `
        + `everything up as soon as it answers.\n\n`
        + `Worth checking: the Supabase project status and dashboard.\n\n`
        + `Dashboard: ${OWNER_URL}`
      );
    }, 10 * 60 * 1000).unref();
    return;
  }

  // Warn only when the data is genuinely at risk: either the configured
  // database is unreachable, or the file store is on disposable storage. A
  // file backend on a properly mounted volume is a supported setup and must
  // not be shouted about - a warning that fires when nothing is wrong is one
  // nobody reads the day something is.
  const dbBroken = status.configured && status.mode !== 'postgres';
  if (!dbBroken && status.ephemeral !== true) {
    if (status.ephemeral === null) {
      console.warn(`[storage] could not confirm whether ${status.dataDir} is a mounted volume; assuming it is.`);
    }
    return;
  }

  const detail = status.ephemeral === true
    ? `DATA_DIR (${status.dataDir}) is not a mounted volume - it lives inside the container image.`
    : `DATA_DIR (${status.dataDir}) is the fallback while the database is unreachable.`;
  const configured = status.configured
    ? `DATABASE_URL is set but the connection failed${status.error ? ` (${status.error})` : ''}, so the file backend is in use.`
    : 'DATABASE_URL is not set, so the file backend is in use.';

  console.error(
    '\n[storage] ****  STORED DATA WILL NOT SURVIVE THE NEXT DEPLOY  ****\n'
    + `[storage] ${configured}\n`
    + `[storage] ${detail}\n`
    + `[storage] Currently holding ${accounts.size} account(s), `
    + `${store.data.reports.length} report(s), ${store.activeBans().length} active ban(s).\n`
    + '[storage] Fix: set DATABASE_URL (see CODEX-HANDOFF.md) or mount a Fly volume at that path.\n'
  );

  // One email, so this is visible to the owner without reading boot logs.
  // sendAlertEmail is throttled per topic and is a no-op when SMTP is unset.
  if (dbBroken) {
    admin.sendAlertEmail(
      'database-unreachable',
      'TalkLive: database unreachable - new changes are not being saved',
      `${configured}\n\n`
      + `The data in the database is untouched, but this server has no copy of it on its disk, `
      + `so it is not saving anything until the database answers. It retries every minute and `
      + `loads the data as soon as it does.\n\n`
      + `Worth checking: the Supabase project status, and the DATABASE_URL secret.\n\n`
      + `Dashboard: ${OWNER_URL}`
    );
    return;
  }
  admin.sendAlertEmail(
    'ephemeral-storage',
    'TalkLive: stored data is being lost on every deploy',
    `${configured}\n${detail}\n\n`
    + `The server is running normally, but everything it stores - accounts, bans, `
    + `reports, feedback and the dashboard's own password - is discarded the next `
    + `time the app deploys, which happens automatically on every push to main.\n\n`
    + `Currently holding ${accounts.size} account(s), ${store.data.reports.length} report(s), `
    + `${store.activeBans().length} active ban(s).\n\n`
    + `Fix: set DATABASE_URL to the Supabase connection string (see CODEX-HANDOFF.md, `
    + `task 2) so the data lives in Postgres instead.\n\n`
    + `Dashboard: ${OWNER_URL}`
  );
}

// Wait for the store (Postgres or file) to load before accepting traffic so
// bans, maintenance mode and admin credentials apply from the first request.
store.ready.then(() => {
  // Built-in news items (server/news-seed.js): after the store has loaded, or the load would replace them.
  try { require('./news-seed').seedNews(store); } catch (e) { console.error('[news-seed]', e.message); }
  try { require('./news-seed').seedLaunchPost(store); } catch (e) { console.error('[launch-post]', e.message); }
  // Durable identity secret before anything can register.
  if (!process.env.IDENTITY_SECRET) IDENTITY_SECRET = store.getOrCreateSecret('identity');
  else {
    // A pinned secret that differs from the stored one invalidates every
    // browser's identity token. Say so loudly rather than let users quietly
    // lose their friends and chats.
    const stored = store.data.secrets && store.data.secrets.identity;
    if (stored && stored !== IDENTITY_SECRET) {
      console.error('[identity] WARNING: IDENTITY_SECRET differs from the stored secret. Existing users will lose their identity. Unset it or set it to the stored value (see pin-identity-secret.yml).');
    }
  }
  // Restore durable accounts + social graph before accepting traffic so
  // returning users can log in and see their friends/chats immediately.
  applyOwnerReset();
  hydrateFromStore();
  Badges.recomputeRanks(store, (cid) => !!store.findActiveBan(cid, '', {}));
  rankRefreshAt = Date.now();
  if (migratePlusFaces()) persistSocial();
  // Expired history goes at once, not ten minutes after a deploy.
  if (pruneChatHistory()) persistSocial();
  seedLoginNetworks();
  console.log(`[accounts] restored ${accounts.size} account(s) from the store`);
  warnIfStorageIsEphemeral();
  server.listen(PORT, '0.0.0.0', () => {
    try { subscribers.resume(); } catch (e) { console.error('[subscribers] resume failed:', e.message); }
    if (process.env.NODE_ENV === 'production') { appStatus.start(); growthMonitor.start(); }
    console.log(`TalkLive server running on port ${PORT}`);
    warnIfNoRelay();
    // Tell the IndexNow network (Bing/Yandex/Seznam/Naver) about every URL in
    // the sitemap shortly after each production boot, so fresh deploys get
    // crawled within minutes. Local dev skips it to avoid noise.
    if (process.env.NODE_ENV === 'production') {
      setTimeout(() => { try { require('./indexnow').ping(); } catch (e) { console.warn('[indexnow]', e.message); } }, 60000);
    }
  });
});
