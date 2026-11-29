// Premium bundles end to end (server/bundles.js): catalog, owner grant, equip,
// ownership that follows the account, the partner's bundle in `matched`, and
// purchase verification refusing what it cannot check.
//
//   node scripts/test-bundles.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { io } = require('socket.io-client');
const totp = require('../server/totp');
const Bundles = require('../server/bundles');

const PORT = 6200 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-bundles-'));
let failed = 0;
const ok = (name, cond, extra) => {
  if (!cond) failed++;
  console.log(cond ? 'PASS' : 'FAIL', name, cond || extra === undefined ? '' : JSON.stringify(extra).slice(0, 300));
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const json = { 'Content-Type': 'application/json' };
const api = (p, opts = {}) => fetch(BASE + p, { ...opts, headers: { ...json, ...(opts.headers || {}) } })
  .then(async (r) => ({ code: r.status, body: await r.json().catch(() => ({})) }));
function once(sock, ev, ms = 5000) {
  return new Promise((res, rej) => {
    const t = setTimeout(() => { sock.off(ev, on); rej(new Error('timeout ' + ev)); }, ms);
    function on(d) { clearTimeout(t); sock.off(ev, on); res(d); }
    sock.on(ev, on);
  });
}
let seq = 0;
async function connect(name) {
  const socket = io(BASE, { transports: ['websocket'], forceNew: true, extraHeaders: { 'fly-client-ip': `10.7.${seq}.1` } });
  const st = { socket, clientId: `${name}BN${Date.now()}${seq++}`, token: '' };
  const got = once(socket, 'identity-token');
  socket.emit('register', { clientId: st.clientId, nickname: name });
  const t = await got;
  st.token = t.token; if (t.clientId) st.clientId = t.clientId;
  return st;
}

(async () => {
  // Unit: the catalog.
  ok('five bundles', Bundles.BUNDLES.length >= 5);
  ok('prices are 9.99, 14.99 or 19.99', Bundles.BUNDLES.every((b) => [9.99, 14.99, 19.99].includes(b.price)));
  ok('each has a Play product', Bundles.BUNDLES.every((b) => /^bundle_/.test(b.productId) && Bundles.BY_PRODUCT[b.productId] === b));

  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR, NODE_ENV: 'development', OWNER_SETUP_TOKEN: 'tok', DATABASE_URL: '', RESEND_API_KEY: '', SMTP_USER: '', SMTP_PASS: '', PLAY_SERVICE_ACCOUNT: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  srv.stdout.on('data', (d) => { logs += d; });
  srv.stderr.on('data', (d) => { logs += d; });
  const done = (code) => { try { srv.kill('SIGKILL'); } catch (_) { /* gone */ } fs.rmSync(DATA_DIR, { recursive: true, force: true }); process.exit(code); };
  try {
    for (let i = 0; i < 80; i++) { try { await fetch(BASE + '/healthz'); break; } catch (_) { await wait(250); } }
    const a = await connect('Ana');
    const b = await connect('Bo');
    const q = (st) => `clientId=${st.clientId}&identityToken=${encodeURIComponent(st.token)}`;

    const c0 = await api(`/api/bundles?${q(a)}`);
    ok('catalog lists five, none owned', c0.body.bundles && c0.body.bundles.length >= 5 && c0.body.bundles.every((x) => !x.owned) && c0.body.equipped === null, c0.body);
    const eq0 = await api('/api/bundles/equip', { method: 'POST', body: JSON.stringify({ clientId: a.clientId, identityToken: a.token, bundleId: 'galactic' }) });
    ok('cannot equip what you do not own', eq0.code === 403, eq0);

    const setup = await (await fetch(BASE + '/owner/api/setup', { method: 'POST', headers: json, body: JSON.stringify({ password: 'correct horse battery', setupToken: 'tok' }) })).json();
    const conf = await fetch(BASE + '/owner/api/setup-confirm', { method: 'POST', headers: json, body: JSON.stringify({ code: totp.totpCode(setup.secret), setupToken: 'tok' }) });
    const owner = { cookie: String(conf.headers.get('set-cookie') || '').split(';')[0] };
    const g = await api('/owner/api/bundles/grant', { method: 'POST', headers: owner, body: JSON.stringify({ who: a.clientId, bundleId: 'galactic' }) });
    ok('owner grants a bundle', g.body.ok && g.body.owned.includes('galactic'), g.body);
    const c1 = await api(`/api/bundles?${q(a)}`);
    ok('it shows as owned and is worn at once', c1.body.bundles.find((x) => x.id === 'galactic').owned && c1.body.equipped === 'galactic', c1.body);
    await api('/owner/api/bundles/grant', { method: 'POST', headers: owner, body: JSON.stringify({ who: a.clientId, bundleId: 'samurai' }) });
    const eq1 = await api('/api/bundles/equip', { method: 'POST', body: JSON.stringify({ clientId: a.clientId, identityToken: a.token, bundleId: 'samurai' }) });
    ok('equip another owned bundle', eq1.body.ok && eq1.body.equipped === 'samurai', eq1.body);
    const eq2 = await api('/api/bundles/equip', { method: 'POST', body: JSON.stringify({ clientId: a.clientId, identityToken: a.token, bundleId: null }) });
    ok('take it off', eq2.body.ok && eq2.body.equipped === null, eq2.body);
    await api('/api/bundles/equip', { method: 'POST', body: JSON.stringify({ clientId: a.clientId, identityToken: a.token, bundleId: 'samurai' }) });

    // Both sides learn the bundle when they connect.
    const ma = once(a.socket, 'matched');
    const mb = once(b.socket, 'matched');
    a.socket.emit('find-partner', { mode: 'chat' });
    b.socket.emit('find-partner', { mode: 'chat' });
    const [ra, rb] = await Promise.all([ma, mb]);
    ok('the partner sees the bundle in matched', rb.partner && rb.partner.bundle === 'samurai', rb.partner && rb.partner.bundle);
    ok('no bundle shows for someone without one', ra.partner && ra.partner.bundle === null, ra.partner && ra.partner.bundle);

    // Purchases: refused when they cannot be checked, never granted blind.
    const v0 = await api('/api/bundles/verify', { method: 'POST', body: JSON.stringify({ clientId: b.clientId, identityToken: b.token, productId: 'bundle_cyberpunk', purchaseToken: 'x'.repeat(40) }) });
    ok('verify without Play set up is refused', v0.code === 503 && v0.body.reason === 'billing-off', v0);
    const v1 = await api('/api/bundles/verify', { method: 'POST', body: JSON.stringify({ clientId: b.clientId, identityToken: b.token, productId: 'nope', purchaseToken: 'x'.repeat(40) }) });
    ok('unknown product refused', v1.code === 400, v1);
    const v2 = await api('/api/bundles/verify', { method: 'POST', body: JSON.stringify({ clientId: b.clientId, identityToken: 'bad', productId: 'bundle_cyberpunk', purchaseToken: 'x'.repeat(40) }) });
    ok('bad identity refused', v2.code === 401, v2);

    const rv = await api('/owner/api/bundles/grant', { method: 'POST', headers: owner, body: JSON.stringify({ who: a.clientId, bundleId: 'samurai', revoke: true }) });
    ok('owner can take a bundle back', rv.body.ok && !rv.body.owned.includes('samurai'), rv.body);
    const c2 = await api(`/api/bundles?${q(a)}`);
    ok('a taken-back bundle is no longer worn', c2.body.equipped === null, c2.body);
  } catch (e) {
    ok('no exception', false, e.message);
  }
  console.log(failed ? `${failed} FAILED` : 'All bundle checks passed');
  done(failed ? 1 : 0);
})();
