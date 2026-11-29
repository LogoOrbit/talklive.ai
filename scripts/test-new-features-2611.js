// End-to-end check of the November 29 additions:
//   - comment threads on posts: anyone verified can reply to a comment
//   - the community forum: topics, replies, threads, owner moderation
//   - "Delete for me" in friend chats: gone for me, kept for them
//   - /api/translate: identity and language checks
//   - the dashboard's Subscribers panel and the signed unsubscribe link
//
//   node scripts/test-new-features-2611.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { io } = require('socket.io-client');
const totp = require('../server/totp');

const PORT = 5900 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-new2611-'));

let failed = 0;
const ok = (name, cond, extra) => {
  if (!cond) failed++;
  console.log(cond ? 'PASS' : 'FAIL', name, cond || extra === undefined ? '' : JSON.stringify(extra));
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let logs = '';
async function until(fn, ms = 6000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return true; await wait(80); }
  return false;
}
function once(sock, ev, ms = 4000) {
  return new Promise((res, rej) => {
    const timer = setTimeout(() => { sock.off(ev, on); rej(new Error('timeout ' + ev)); }, ms);
    function on(d) { clearTimeout(timer); sock.off(ev, on); res(d); }
    sock.on(ev, on);
  });
}
const json = { 'Content-Type': 'application/json' };
const api = (p, opts = {}) => fetch(BASE + p, { ...opts, headers: { ...json, ...(opts.headers || {}) } })
  .then(async (r) => ({ code: r.status, body: await r.json().catch(() => ({})) }));

let seq = 0;
const stamp = Date.now();
async function connect(name) {
  const socket = io(BASE, { transports: ['websocket'], forceNew: true, extraHeaders: { 'fly-client-ip': `10.9.${seq}.1` } });
  const st = { socket, name, clientId: `${name}NF${stamp}${seq++}`, token: '', tokens: 0 };
  socket.on('identity-token', (d) => { if (d && d.token) { st.tokens++; st.token = d.token; if (d.clientId) st.clientId = d.clientId; } });
  await until(() => socket.connected);
  const n = st.tokens;
  socket.emit('register', { clientId: st.clientId, nickname: name });
  await until(() => st.tokens > n);
  return st;
}
async function signUp(st) {
  const username = `u${st.name}${seq++}`.toLowerCase().slice(0, 24);
  const email = `${username}@example.com`;
  const sent = once(st.socket, 'signup-code-result');
  st.socket.emit('signup-send-code', { dob: '1990-01-01', username, email });
  if (!(await sent).ok) return false;
  let code = '';
  await until(() => {
    const m = new RegExp(`verification code for ${email.replace(/\./g, '\\.')} is (\\d{6})`).exec(logs);
    code = m ? m[1] : '';
    return !!code;
  }, 3000);
  const done = once(st.socket, 'signup-result');
  st.socket.emit('signup', { dob: '1990-01-01', username, password: 'secret123', email, code });
  const res = await done;
  if (res.ok && res.profileClientId) {
    st.clientId = res.profileClientId;
    const n = st.tokens;
    st.socket.emit('register', { clientId: res.profileClientId, identityToken: res.identityToken });
    await until(() => st.tokens > n);
  }
  st.displayName = username;
  return !!res.ok;
}
const id = (st) => ({ clientId: st.clientId, identityToken: st.token });

(async () => {
  const now = Date.now();
  fs.writeFileSync(path.join(DATA_DIR, 'owner-data.json'), JSON.stringify({
    posts: [{ id: 'pthread', text: 'Threads test', createdAt: now - 1000, pinned: false, reactions: { like: [], love: [], haha: [], wow: [], sad: [] }, comments: [] }],
  }));
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR, NODE_ENV: 'development', OWNER_SETUP_TOKEN: 'tok', SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '', RESEND_API_KEY: '', DATABASE_URL: '', ANTHROPIC_API_KEY: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  srv.stdout.on('data', (d) => { logs += String(d); });
  srv.stderr.on('data', (d) => { logs += String(d); });
  const done = (code) => {
    try { srv.kill('SIGKILL'); } catch (_) { /* gone */ }
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
    process.exit(code);
  };
  try {
    for (let i = 0; i < 80; i++) { try { await fetch(BASE + '/healthz'); break; } catch (_) { await wait(250); } }

    const a = await connect('Ann');
    const b = await connect('Ben');
    ok('Ann signs up', await signUp(a));
    ok('Ben signs up', await signUp(b));

    // --- Comment threads -------------------------------------------------------
    const c1 = await api('/api/posts/pthread/comments', { method: 'POST', body: JSON.stringify({ ...id(a), text: 'First!' }) });
    ok('a comment posts', c1.body.ok && c1.body.comment && c1.body.comment.id, c1.body);
    const r1 = await api('/api/posts/pthread/comments', { method: 'POST', body: JSON.stringify({ ...id(b), text: '@Ann nice', replyTo: c1.body.comment.id }) });
    ok('anyone verified can reply to a comment', r1.body.ok && r1.body.comment.replyTo === c1.body.comment.id && r1.body.comment.replyToName, r1.body);
    const bad = await api('/api/posts/pthread/comments', { method: 'POST', body: JSON.stringify({ ...id(b), text: 'to nothing', replyTo: 'nope' }) });
    ok('a reply to a missing comment is refused', bad.code === 404, bad);
    const list = await api(`/api/posts?clientId=${a.clientId}&identityToken=${a.token}`);
    const post = (list.body.posts || []).find((p) => p.id === 'pthread');
    ok('the reply is public with whom it answers', post && post.comments.some((c) => c.replyTo === c1.body.comment.id), post);

    // --- Community ---------------------------------------------------------------
    const guest = await api('/api/community', { method: 'POST', body: JSON.stringify({ clientId: 'nobodyNF0001', identityToken: 'x', title: 'Hello there', body: 'x' }) });
    ok('a guest cannot start a topic', guest.code === 401, guest);
    const t = await api('/api/community', { method: 'POST', body: JSON.stringify({ ...id(a), title: 'No sound on Chrome', body: 'I hear nothing', category: 'help' }) });
    ok('a verified account starts a topic', t.body.ok && t.body.topic && t.body.topic.category === 'help', t.body);
    const tid = t.body.topic.id;
    const rep = await api(`/api/community/${tid}/replies`, { method: 'POST', body: JSON.stringify({ ...id(b), text: 'Check permissions' }) });
    ok('someone replies', rep.body.ok && rep.body.topic.replies.length === 1, rep.body);
    const rid = rep.body.topic.replies[0].id;
    const rep2 = await api(`/api/community/${tid}/replies`, { method: 'POST', body: JSON.stringify({ ...id(a), text: 'thanks', replyTo: rid }) });
    ok('a reply to a reply carries @name', rep2.body.ok && rep2.body.topic.replies[1].replyTo === rid && rep2.body.topic.replies[1].replyToName, rep2.body);
    const solved = await api(`/api/community/${tid}/solved`, { method: 'POST', body: JSON.stringify({ ...id(a), solved: true }) });
    ok('the author marks it solved', solved.body.ok && solved.body.topic.solved === true, solved.body);
    const notMine = await api(`/api/community/${tid}/solved`, { method: 'POST', body: JSON.stringify({ ...id(b), solved: false }) });
    ok('someone else cannot', notMine.code === 403, notMine);
    const listed = await api('/api/community?category=help');
    ok('the topic is listed under its category', (listed.body.topics || []).some((x) => x.id === tid && x.replyCount === 2 && x.solved), listed.body);
    const searched = await api('/api/community?q=chrome');
    ok('search finds it', (searched.body.topics || []).length === 1);

    // Search engines get the topics in the HTML itself (the API is off limits to them).
    const pageHtml = await (await fetch(`${BASE}/community`)).text();
    ok('the community page lists topics in its HTML', pageHtml.includes('No sound on Chrome') && pageHtml.includes(`/community/${tid}`), pageHtml.slice(0, 80));
    const topicHtml = await (await fetch(`${BASE}/community/${tid}`)).text();
    ok('a topic has its own crawlable page with replies', topicHtml.includes('Check permissions') && topicHtml.includes(`canonical" href="https://talklive.app/community/${tid}"`) && topicHtml.includes('DiscussionForumPosting'));
    ok('an unknown topic page is a 404', (await fetch(`${BASE}/community/tnope`)).status === 404);

    // --- Owner dashboard -----------------------------------------------------------
    const setup = await (await fetch(BASE + '/owner/api/setup', { method: 'POST', headers: json, body: JSON.stringify({ password: 'correct horse battery', setupToken: 'tok' }) })).json();
    const conf = await fetch(BASE + '/owner/api/setup-confirm', { method: 'POST', headers: json, body: JSON.stringify({ code: totp.totpCode(setup.secret), setupToken: 'tok' }) });
    const owner = { cookie: String(conf.headers.get('set-cookie') || '').split(';')[0] };
    const oc = await api('/owner/api/community', { headers: owner });
    ok('owner sees the topic', (oc.body.topics || []).some((x) => x.id === tid && x.unanswered === true), oc.body);
    const orep = await api(`/owner/api/community/${tid}/reply`, { method: 'POST', headers: owner, body: JSON.stringify({ text: 'Fixed in 3.19', replyTo: rid }) });
    ok('owner answers as TalkLive', orep.body.ok, orep.body);
    const pub = await api(`/api/community/${tid}`);
    ok('the answer shows as Admin', pub.body.topic.replies.some((r) => r.admin && r.name === 'TalkLive' && r.replyTo === rid), pub.body);
    await api(`/owner/api/community/${tid}/hide`, { method: 'POST', headers: owner, body: JSON.stringify({ on: true }) });
    ok('a hidden topic is gone from the public', (await api(`/api/community/${tid}`)).code === 404);
    ok('...and its page is a 404 too', (await fetch(`${BASE}/community/${tid}`)).status === 404);

    // Subscribers: sign-up (dev prints the link), confirm, list, unsubscribe.
    const sub = await api('/subscribe', { method: 'POST', body: JSON.stringify({ email: 'fan@example.com', source: 'notify:plus' }) });
    ok('subscribe accepts', sub.code === 200, sub);
    let link = '';
    await until(() => { const m = /confirmation link for fan@example\.com: (\S+)/.exec(logs); link = m ? m[1] : ''; return !!link; }, 3000);
    const tok = link.split('t=')[1];
    ok('confirm works', tok && (await fetch(`${BASE}/subscribe/confirm?t=${tok}`)).status === 200);
    const subs = await api('/owner/api/subscribers', { headers: owner });
    ok('owner sees the subscriber as a launch alert', subs.body.summary && subs.body.summary.launch === 1 && subs.body.rows[0].email === 'fan@example.com', subs.body);
    const send = await api('/owner/api/subscribers/send', { method: 'POST', headers: owner, body: JSON.stringify({ subject: 'Live', body: 'The app is live' }) });
    ok('sending without email set up is refused, not faked', send.code === 503, send);
    const unsubBad = await fetch(`${BASE}/subscribe/unsubscribe?e=fan%40example.com&s=${'x'.repeat(32)}`);
    ok('a forged unsubscribe link does nothing', unsubBad.status === 400);
    const del = await api('/owner/api/subscribers/fan%40example.com/delete', { method: 'POST', headers: owner });
    ok('owner removes a subscriber', del.body.ok && (await api('/owner/api/subscribers', { headers: owner })).body.summary.total === 0);

    // --- Translate -------------------------------------------------------------------
    const tr0 = await api('/api/translate', { method: 'POST', body: JSON.stringify({ clientId: 'nobodyNF0001', identityToken: 'x', to: 'es', texts: ['hi'] }) });
    ok('translate needs an identity', tr0.code === 401, tr0);
    const tr1 = await api('/api/translate', { method: 'POST', body: JSON.stringify({ ...id(a), to: 'xx', texts: ['hi'] }) });
    ok('translate refuses an unknown language', tr1.code === 400 && tr1.body.reason === 'language', tr1);

    // --- Delete for me ---------------------------------------------------------------
    // A friend request needs a recent match first.
    const matched = Promise.all([once(a.socket, 'matched'), once(b.socket, 'matched')]);
    a.socket.emit('find-partner', { mode: 'chat' });
    b.socket.emit('find-partner', { mode: 'chat' });
    await matched;
    a.socket.emit('leave');
    b.socket.emit('leave');
    await wait(300);
    a.socket.emit('friend-request', { targetClientId: b.clientId });
    await once(a.socket, 'friend-request-result').catch(() => null);
    b.socket.emit('friend-request', { targetClientId: a.clientId });
    const mutual = await once(b.socket, 'friend-request-result').catch(() => ({}));
    ok('they become friends', mutual.ok && mutual.accepted, mutual);
    const got = once(b.socket, 'friend-message');
    a.socket.emit('friend-message', { toClientId: b.clientId, text: 'keep this', id: 'dfm1' });
    await got;
    const hidden = once(b.socket, 'friend-message-hidden');
    b.socket.emit('friend-message-hide', { friendClientId: a.clientId, id: 'dfm1' });
    ok('the hider is told', (await hidden).id === 'dfm1');
    b.socket.emit('get-friend-chat', { friendClientId: a.clientId });
    const hb = await once(b.socket, 'friend-chat-history');
    ok('gone from the hider\'s chat', !(hb.messages || []).some((m) => m.id === 'dfm1'), hb);
    a.socket.emit('get-friend-chat', { friendClientId: b.clientId });
    const ha = await once(a.socket, 'friend-chat-history');
    ok('still there for the other person', (ha.messages || []).some((m) => m.id === 'dfm1'), ha);
  } catch (e) {
    ok('no exception', false, e.message);
  }
  console.log(failed ? `${failed} FAILED` : 'All new-feature checks passed');
  done(failed ? 1 : 0);
})();
