// Premium collectible bundles: themed sets (avatar, connection effect, visual
// effects, sounds, optional music) bought once and owned for good. Sold in the
// Android app as one-time Google Play products; the website shows the shop and
// your collection, and both read ownership from here.
//
//   store.data.bundleOwners[owner]   { [bundleId]: { at, source, orderId? } }
//   store.data.bundleEquipped[owner] bundleId
//   store.data.bundleGrants[tokenKey] { owner, bundleId, at, orderId }
//
// `owner` is the account (lowercase username) when signed in, otherwise the
// guest clientId, so a bundle follows the account to every phone and browser.
// Signing in later merges a guest's bundles into the account.

const crypto = require('crypto');
const express = require('express');

// Prices are what Play charges in the US; Play converts them per country.
const BUNDLES = [
  { id: 'christmas', name: 'Winter Wonder', theme: 'Christmas', price: 9.99, productId: 'bundle_christmas',
    tagline: 'Snowfall, sleigh bells and a reindeer who never stops grinning.',
    colors: ['#c81e3a', '#1f8a4c', '#0f2a1d'],
    items: ['Animated Reindeer avatar', 'Snowstorm connection effect', 'Frost frame and name glow', 'Sleigh-bell connect sound', 'Fireside music (optional)'] },
  { id: 'cyberpunk', name: 'Neon Runner', theme: 'Cyberpunk', price: 14.99, productId: 'bundle_cyberpunk',
    tagline: 'Rain-soaked neon, glitch scans and a chrome-masked runner.',
    colors: ['#ff2bd6', '#00f0ff', '#0a0a1f'],
    items: ['Animated Chrome Runner avatar', 'Glitch-scan connection effect', 'Neon frame and name glow', 'Synth power-up sound', 'Night-city synth music (optional)'] },
  { id: 'dark_fantasy', name: 'Ashen Crown', theme: 'Dark Fantasy', price: 19.99, productId: 'bundle_dark_fantasy',
    tagline: 'Embers, old magic and a crowned lich who has seen a thousand calls.',
    colors: ['#7c1d1d', '#d97706', '#120a14'],
    items: ['Animated Lich King avatar', 'Ember-rune connection effect', 'Ashen frame and ember glow', 'Rune-cast sound', 'Cathedral drone music (optional)'] },
  { id: 'samurai', name: 'Way of the Blade', theme: 'Samurai', price: 14.99, productId: 'bundle_samurai',
    tagline: 'Cherry blossoms, moonlight and one clean stroke of steel.',
    colors: ['#e11d48', '#fbcfe8', '#111827'],
    items: ['Animated Oni Ronin avatar', 'Blossom-slash connection effect', 'Ink frame and petal glow', 'Blade-draw sound', 'Koto night music (optional)'] },
  { id: 'galactic', name: 'Event Horizon', theme: 'Galactic', price: 19.99, productId: 'bundle_galactic',
    tagline: 'A warp jump to whoever is on the other side of the galaxy.',
    colors: ['#7c3aed', '#38bdf8', '#05051a'],
    items: ['Animated Star Voyager avatar', 'Warp-jump connection effect', 'Nebula frame and star glow', 'Hyperdrive sound', 'Deep-space ambient music (optional)'] },
];
const BY_ID = Object.fromEntries(BUNDLES.map((b) => [b.id, b]));
const BY_PRODUCT = Object.fromEntries(BUNDLES.map((b) => [b.productId, b]));

function createBundles({ store, httpRateLimit, validIdentityToken, play, playBilling, isBanned, resolveWho }) {
  const owners = () => store.data.bundleOwners || (store.data.bundleOwners = {});
  const equipped = () => store.data.bundleEquipped || (store.data.bundleEquipped = {});
  const grants = () => store.data.bundleGrants || (store.data.bundleGrants = {});
  const identityOk = (cid, tok) => typeof cid === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(cid)
    && typeof tok === 'string' && validIdentityToken(cid, tok);
  const tokenKey = (t) => crypto.createHash('sha256').update(String(t)).digest('hex').slice(0, 32);

  function ownerKey(clientId) {
    const account = store.findUsernameByClientId(clientId);
    return account ? 'a:' + String(account).toLowerCase() : 'c:' + clientId;
  }
  // A guest who signs in keeps what they bought as a guest.
  function mergeGuest(clientId) {
    const acct = ownerKey(clientId);
    const guest = 'c:' + clientId;
    if (acct === guest || !owners()[guest]) return;
    owners()[acct] = { ...owners()[guest], ...(owners()[acct] || {}) };
    if (!equipped()[acct] && equipped()[guest]) equipped()[acct] = equipped()[guest];
    delete owners()[guest];
    delete equipped()[guest];
    store.save();
  }
  function ownedOf(clientId) {
    mergeGuest(clientId);
    return owners()[ownerKey(clientId)] || {};
  }
  function equippedOf(clientId) {
    if (!clientId) return null;
    const id = equipped()[ownerKey(clientId)];
    return id && ownedOf(clientId)[id] ? id : null;
  }
  function grant(clientId, bundleId, source, extra = {}) {
    const key = ownerKey(clientId);
    const mine = owners()[key] || (owners()[key] = {});
    if (!mine[bundleId]) mine[bundleId] = { at: Date.now(), source, ...extra };
    // A first bundle is worn straight away.
    if (!equipped()[key]) equipped()[key] = bundleId;
    store.save();
  }
  function catalog(clientId) {
    const mine = clientId ? ownedOf(clientId) : {};
    return {
      bundles: BUNDLES.map((b) => ({ ...b, owned: !!mine[b.id], ownedAt: mine[b.id] ? mine[b.id].at : null })),
      equipped: clientId ? equippedOf(clientId) : null,
      // Buying happens in the Android app (Google Play).
      buyIn: 'app',
    };
  }

  const router = express.Router();
  router.use(express.json({ limit: '8kb' }));

  router.get('/', httpRateLimit('bundles-list', 120, 60000), (req, res) => {
    const cid = String(req.query.clientId || '');
    const known = identityOk(cid, String(req.query.identityToken || ''));
    res.setHeader('Cache-Control', 'no-store');
    res.json(catalog(known ? cid : null));
  });

  router.post('/equip', httpRateLimit('bundles-equip', 60, 60000), (req, res) => {
    const b = req.body || {};
    if (!identityOk(b.clientId, b.identityToken)) return res.status(401).json({ ok: false, reason: 'identity' });
    const id = b.bundleId == null || b.bundleId === '' ? null : String(b.bundleId);
    if (id && !ownedOf(b.clientId)[id]) return res.status(403).json({ ok: false, reason: 'not-owned' });
    const key = ownerKey(b.clientId);
    if (id) equipped()[key] = id; else delete equipped()[key];
    store.save();
    res.json({ ok: true, ...catalog(b.clientId) });
  });

  // The Android app sends every bundle purchase (new, and restored ones on a new
  // phone). Google is asked about each token; a token is granted to one owner.
  router.post('/verify', httpRateLimit('bundles-verify', 30, 60000), async (req, res) => {
    const b = req.body || {};
    if (!identityOk(b.clientId, b.identityToken)) return res.status(401).json({ ok: false, reason: 'identity' });
    if (isBanned && isBanned(b.clientId)) return res.status(403).json({ ok: false, reason: 'banned' });
    const bundle = BY_PRODUCT[b.productId];
    if (!bundle) return res.status(400).json({ ok: false, reason: 'unknown-product' });
    if (!playBilling.validToken(b.purchaseToken)) return res.status(400).json({ ok: false, reason: 'invalid' });
    if (!play.configured()) return res.status(503).json({ ok: false, reason: 'billing-off' });
    const key = tokenKey(b.purchaseToken);
    const owner = ownerKey(b.clientId);
    const prior = grants()[key];
    if (prior && prior.owner !== owner) return res.status(403).json({ ok: false, reason: 'other-owner' });
    let p;
    try { p = await play.lookupProduct(bundle.productId, b.purchaseToken); } catch (err) {
      console.error('[bundles] lookup failed:', err.message);
      return res.status(err.status && err.status < 500 ? 400 : 502).json({ ok: false, reason: 'lookup' });
    }
    if (p && p.pending) return res.json({ ok: true, pending: true, ...catalog(b.clientId) });
    if (!p || !p.purchased) return res.status(400).json({ ok: false, reason: 'not-purchased' });
    if (p.accountId && p.accountId !== playBilling.accountIdFor(b.clientId)) {
      // Bought on this account's other profile (a guest profile before signing in) is fine;
      // anything else belongs to someone else.
      if (!prior) return res.status(403).json({ ok: false, reason: 'other-owner' });
    }
    if (!prior) grants()[key] = { owner, bundleId: bundle.id, at: Date.now(), orderId: p.orderId };
    grant(b.clientId, bundle.id, 'play', { orderId: p.orderId });
    store.recordFeature('bundle_' + bundle.id);
    // Non-consumable: acknowledged, never consumed (Play refunds unacknowledged buys).
    if (!p.acknowledged) {
      try { await play.acknowledgeProduct(bundle.productId, b.purchaseToken); } catch (err) { console.error('[bundles] acknowledge failed:', err.message); }
    }
    res.json({ ok: true, granted: bundle.id, ...catalog(b.clientId) });
  });

  function mountOwner(r) {
    const audit = (req, what, detail) => { try { store.audit(what, req.ip || '', detail); } catch (_) { /* best effort */ } };
    r.get('/api/bundles', (req, res) => {
      const rows = Object.entries(owners()).map(([owner, set]) => ({ owner, bundles: Object.keys(set), equipped: equipped()[owner] || null }));
      res.json({ catalog: BUNDLES, owners: rows });
    });
    // Give (or take back) a bundle by friend ID, username or clientId: gifts, support, testing.
    r.post('/api/bundles/grant', (req, res) => {
      const b = req.body || {};
      const bundle = BY_ID[b.bundleId];
      if (!bundle) return res.status(400).json({ ok: false, error: 'Unknown bundle.' });
      const who = String(b.who || '').trim();
      const cid = (resolveWho && resolveWho(who)) || who;
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(cid)) return res.status(404).json({ ok: false, error: 'No such person.' });
      if (b.revoke) {
        const key = ownerKey(cid);
        if (owners()[key]) delete owners()[key][bundle.id];
        if (equipped()[key] === bundle.id) delete equipped()[key];
        store.save();
      } else grant(cid, bundle.id, 'granted');
      audit(req, b.revoke ? 'bundle_revoke' : 'bundle_grant', `${bundle.id} ${cid}`);
      res.json({ ok: true, owned: Object.keys(ownedOf(cid)) });
    });
  }

  return { router, mountOwner, equippedOf, ownedOf, catalog, BUNDLES };
}

module.exports = { createBundles, BUNDLES, BY_PRODUCT };
