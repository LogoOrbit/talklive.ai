// Community: a small forum where people share problems, ideas and bug reports,
// and help each other. The website shows it at /community; the dashboard's
// Community tab answers and moderates it.
//
//   store.data.community = [{ id, clientId, name, avatar, handle, category, title, body, ts,
//     lastAt, pinned?, locked?, solved?, hidden?,
//     replies: [{ id, clientId, name, avatar, handle, text, ts, admin?, hidden?, replyTo?, replyToName? }] }]
//
// Anyone can read. Starting a topic or replying needs a signed-in account with
// a verified email (or Google), and every word passes the same checks as
// comments on posts. Admin replies carry an Admin badge.

const crypto = require('crypto');
const express = require('express');

const CATEGORIES = { help: 'Problems & help', bug: 'Bug reports', idea: 'Ideas', general: 'General' };
const MAX_TITLE = 120;
const MAX_BODY = 4000;
const MAX_REPLY = 2000;
const MAX_TOPICS = 2000;
const MAX_REPLIES = 500;
const PER_MINUTE = 4;

const newId = (p) => p + crypto.randomBytes(6).toString('hex');
function cleanText(v, max) {
  const s = String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return s.length > max ? null : s;
}

function createCommunity({ store, httpRateLimit, validIdentityToken, isVerifiedClient, identify, textCheck, isBanned, resolveAvatar, now = () => Date.now() }) {
  const list = () => (Array.isArray(store.data.community) ? store.data.community : (store.data.community = []));
  const find = (id) => list().find((t) => t.id === id) || null;
  const identityOk = (cid, tok) => typeof cid === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(cid) && typeof tok === 'string' && validIdentityToken(cid, tok);
  const face = (c) => (resolveAvatar && c.clientId ? resolveAvatar(c.clientId, c.avatar || null) : (c.avatar || null));

  const times = new Map();
  function rateOk(cid) {
    const t = now();
    const recent = (times.get(cid) || []).filter((x) => t - x < 60000);
    if (recent.length >= PER_MINUTE) { times.set(cid, recent); return false; }
    recent.push(t);
    times.set(cid, recent);
    if (times.size > 5000) for (const [k, v] of times) if (!v.some((x) => t - x < 60000)) times.delete(k);
    return true;
  }

  const visibleReplies = (t) => (t.replies || []).filter((r) => !r.hidden);
  function summary(t, cid) {
    const reps = visibleReplies(t);
    return {
      id: t.id, category: t.category, title: t.title, excerpt: String(t.body || '').slice(0, 180),
      name: t.name || '', avatar: face(t), ts: t.ts, lastAt: t.lastAt || t.ts,
      replyCount: reps.length, pinned: !!t.pinned, locked: !!t.locked, solved: !!t.solved,
      adminReplied: reps.some((r) => r.admin), mine: !!cid && t.clientId === cid,
    };
  }
  function full(t, cid) {
    return {
      ...summary(t, cid), body: t.body, handle: t.handle || '',
      replies: visibleReplies(t).map((r) => {
        const out = { id: r.id, name: r.admin ? 'TalkLive' : (r.name || ''), avatar: r.admin ? null : face(r), handle: r.handle || '', text: r.text, ts: r.ts, mine: !!cid && r.clientId === cid };
        if (r.admin) out.admin = true;
        if (r.replyTo) { out.replyTo = r.replyTo; out.replyToName = r.replyToName || ''; }
        return out;
      }),
    };
  }
  const order = (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.lastAt || b.ts) - (a.lastAt || a.ts);

  function checkWriter(b, res) {
    if (!identityOk(b.clientId, b.identityToken)) { res.status(401).json({ ok: false, reason: 'identity' }); return false; }
    if (isBanned && isBanned(b.clientId)) { res.status(403).json({ ok: false, reason: 'banned' }); return false; }
    if (!isVerifiedClient(b.clientId)) { res.status(403).json({ ok: false, reason: 'verify' }); return false; }
    return true;
  }
  function who(cid) {
    const w = identify(cid) || {};
    return { clientId: cid, name: String(w.name || '').slice(0, 40), avatar: w.avatar || null, handle: String(w.handle || '').slice(0, 40) };
  }

  const router = express.Router();
  router.use(express.json({ limit: '8kb' }));

  router.get('/', httpRateLimit('community-list', 120, 60000), (req, res) => {
    const cid = identityOk(String(req.query.clientId || ''), String(req.query.identityToken || '')) ? String(req.query.clientId) : '';
    const cat = CATEGORIES[req.query.category] ? req.query.category : null;
    const q = String(req.query.q || '').trim().toLowerCase().slice(0, 80);
    const rows = list().filter((t) => !t.hidden && (!cat || t.category === cat)
      && (!q || (t.title + ' ' + t.body).toLowerCase().includes(q))).sort(order).slice(0, 200).map((t) => summary(t, cid));
    res.setHeader('Cache-Control', 'no-store');
    res.json({ topics: rows, categories: CATEGORIES, canPost: !!cid && !!isVerifiedClient(cid) });
  });

  router.get('/:id', httpRateLimit('community-read', 240, 60000), (req, res) => {
    const t = find(req.params.id);
    if (!t || t.hidden) return res.status(404).json({ ok: false, reason: 'missing' });
    const cid = identityOk(String(req.query.clientId || ''), String(req.query.identityToken || '')) ? String(req.query.clientId) : '';
    res.setHeader('Cache-Control', 'no-store');
    res.json({ topic: full(t, cid), canPost: !!cid && !!isVerifiedClient(cid) });
  });

  router.post('/', httpRateLimit('community-post', 10, 60000), (req, res) => {
    const b = req.body || {};
    if (!checkWriter(b, res)) return;
    const title = cleanText(b.title, MAX_TITLE);
    const body = cleanText(b.body, MAX_BODY);
    if (!title || title.length < 4 || !body) return res.status(400).json({ ok: false, reason: 'invalid' });
    if (!rateOk(b.clientId)) return res.status(429).json({ ok: false, reason: 'rate' });
    if (textCheck && (textCheck(b.clientId, title) || textCheck(b.clientId, body))) return res.status(422).json({ ok: false, reason: 'blocked' });
    const t = { id: newId('t'), ...who(b.clientId), category: CATEGORIES[b.category] ? b.category : 'general', title, body, ts: now(), lastAt: now(), replies: [] };
    list().push(t);
    while (list().length > MAX_TOPICS) {
      const i = list().findIndex((x) => !x.pinned);
      list().splice(i === -1 ? 0 : i, 1);
    }
    store.save();
    res.json({ ok: true, topic: full(t, b.clientId) });
  });

  router.post('/:id/replies', httpRateLimit('community-reply', 30, 60000), (req, res) => {
    const b = req.body || {};
    if (!checkWriter(b, res)) return;
    const t = find(req.params.id);
    if (!t || t.hidden) return res.status(404).json({ ok: false, reason: 'missing' });
    if (t.locked) return res.status(403).json({ ok: false, reason: 'locked' });
    const text = cleanText(b.text, MAX_REPLY);
    if (!text) return res.status(400).json({ ok: false, reason: 'invalid' });
    let target = null;
    if (b.replyTo) {
      target = (t.replies || []).find((r) => r.id === String(b.replyTo) && !r.hidden);
      if (!target) return res.status(404).json({ ok: false, reason: 'missing-reply' });
    }
    if (!rateOk(b.clientId)) return res.status(429).json({ ok: false, reason: 'rate' });
    if (textCheck && textCheck(b.clientId, text)) return res.status(422).json({ ok: false, reason: 'blocked' });
    const r = { id: newId('r'), ...who(b.clientId), text, ts: now() };
    if (target) { r.replyTo = target.id; r.replyToName = target.admin ? 'TalkLive' : target.name || ''; }
    if (!t.replies) t.replies = [];
    t.replies.push(r);
    while (t.replies.length > MAX_REPLIES) t.replies.shift();
    t.lastAt = now();
    store.save();
    res.json({ ok: true, topic: full(t, b.clientId) });
  });

  // The person who started a topic can mark it solved (or not).
  router.post('/:id/solved', httpRateLimit('community-solve', 30, 60000), (req, res) => {
    const b = req.body || {};
    if (!identityOk(b.clientId, b.identityToken)) return res.status(401).json({ ok: false, reason: 'identity' });
    const t = find(req.params.id);
    if (!t || t.hidden) return res.status(404).json({ ok: false, reason: 'missing' });
    if (t.clientId !== b.clientId) return res.status(403).json({ ok: false, reason: 'not-yours' });
    t.solved = !!b.solved;
    store.save();
    res.json({ ok: true, topic: full(t, b.clientId) });
  });

  // --- Owner API (inside the authenticated /owner router) ---------------------
  function mountOwner(r) {
    const audit = (req, what, detail) => { try { store.audit(what, req.ip || '', detail); } catch (_) { /* best effort */ } };
    const bad = (res, error, code = 400) => res.status(code).json({ ok: false, error });
    const owner = (t) => ({ ...t, replies: (t.replies || []).map((x) => ({ ...x })), unanswered: !(t.replies || []).some((x) => x.admin) });

    r.get('/api/community', (req, res) => {
      res.json({ topics: list().slice().sort(order).map(owner), categories: CATEGORIES });
    });
    r.post('/api/community/:id/reply', (req, res) => {
      const t = find(req.params.id);
      if (!t) return bad(res, 'No such topic.', 404);
      const text = cleanText((req.body || {}).text, MAX_REPLY);
      if (!text) return bad(res, 'Write a reply first.');
      const rep = { id: newId('r'), clientId: '', name: 'TalkLive', avatar: null, handle: 'talklive', text, ts: now(), admin: true };
      const to = (req.body || {}).replyTo;
      if (to) {
        const target = (t.replies || []).find((x) => x.id === to);
        if (!target) return bad(res, 'No such reply.', 404);
        rep.replyTo = target.id;
        rep.replyToName = target.admin ? 'TalkLive' : target.name || '';
      }
      if (!t.replies) t.replies = [];
      t.replies.push(rep);
      t.lastAt = now();
      store.save();
      audit(req, 'community_reply', t.id);
      res.json({ ok: true });
    });
    const flag = (name) => r.post(`/api/community/:id/${name}`, (req, res) => {
      const t = find(req.params.id);
      if (!t) return bad(res, 'No such topic.', 404);
      const key = name === 'hide' ? 'hidden' : name === 'pin' ? 'pinned' : name === 'lock' ? 'locked' : 'solved';
      t[key] = !!(req.body || {}).on;
      store.save();
      audit(req, `community_${name}`, `${t.id} ${t[key]}`);
      res.json({ ok: true });
    });
    ['pin', 'lock', 'hide', 'solve'].forEach(flag);
    r.post('/api/community/:id/delete', (req, res) => {
      const i = list().findIndex((t) => t.id === req.params.id);
      if (i === -1) return bad(res, 'No such topic.', 404);
      list().splice(i, 1);
      store.save();
      audit(req, 'community_delete', req.params.id);
      res.json({ ok: true });
    });
    r.post('/api/community/:id/replies/:rid/:act', (req, res) => {
      const t = find(req.params.id);
      const rep = t && (t.replies || []).find((x) => x.id === req.params.rid);
      if (!rep) return bad(res, 'No such reply.', 404);
      if (req.params.act === 'delete') t.replies = t.replies.filter((x) => x !== rep);
      else if (req.params.act === 'hide') rep.hidden = !!(req.body || {}).on;
      else return bad(res, 'Unknown action.');
      store.save();
      audit(req, `community_reply_${req.params.act}`, `${t.id}/${rep.id}`);
      res.json({ ok: true });
    });
  }

  // --- Server-rendered pages (what search engines read) ------------------------
  // The page's script fills itself in from /api/community, which robots.txt
  // keeps crawlers out of, so the topics are also written into the HTML here,
  // each on its own URL: /community and /community/<id>.
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SITE = `https://${process.env.CANONICAL_HOST || 'talklive.app'}`;
  const ago = (ts) => new Date(Number(ts)).toISOString().slice(0, 10);
  const publicTopics = () => list().filter((t) => !t.hidden).sort(order);

  function listHtml() {
    const rows = publicTopics().slice(0, 100);
    if (!rows.length) return '<p class="cm-empty">Be the first to start a topic. The answers to the most common questions are below.</p>';
    return rows.map((t) => {
      const n = visibleReplies(t).length;
      return `<a class="cm-card cm-item" href="/community/${esc(t.id)}"><div class="cm-item-main"><p class="cm-item-title">${esc(t.title)}</p>`
        + `<p class="cm-item-ex">${esc(String(t.body || '').slice(0, 180))}</p>`
        + `<div class="cm-meta"><span class="cm-tag cm-tag-${esc(t.category)}">${esc(CATEGORIES[t.category] || t.category)}</span>${t.solved ? '<span class="cm-tag cm-tag-solved">Solved</span>' : ''}`
        + `<span>${esc(t.name || 'Someone')} · ${ago(t.lastAt || t.ts)}</span><span class="cm-count">${n} ${n === 1 ? 'reply' : 'replies'}</span></div></div></a>`;
    }).join('');
  }
  function topicHtml(t) {
    const reps = visibleReplies(t).map((r) => {
      const who = r.admin ? 'TalkLive' : (r.name || 'Someone');
      const at = r.replyTo ? `<span class="cm-at">@${esc(r.replyToName || 'someone')}</span> ` : '';
      const text = r.replyTo && String(r.text).startsWith('@' + (r.replyToName || '')) ? String(r.text).slice(1 + (r.replyToName || '').length).replace(/^[\s,:]+/, '') : r.text;
      return `<div class="cm-r"><div class="cm-r-body"><div class="cm-r-head"><b>${esc(who)}</b>${r.admin ? '<span class="cm-tag cm-tag-team">Admin</span>' : ''}<span class="cm-meta">${ago(r.ts)}</span></div><div class="cm-r-text">${at}${esc(text)}</div></div></div>`;
    }).join('');
    return `<a class="cm-back" href="/community" style="text-decoration:none;display:inline-block">&larr; All topics</a><article class="cm-card"><div class="cm-meta"><span class="cm-tag cm-tag-${esc(t.category)}">${esc(CATEGORIES[t.category] || t.category)}</span>${t.solved ? '<span class="cm-tag cm-tag-solved">Solved</span>' : ''}</div>`
      + `<h2 class="cm-topic-title">${esc(t.title)}</h2><div class="cm-meta"><b>${esc(t.name || 'Someone')}</b><span>${ago(t.ts)}</span></div><p class="cm-body">${esc(t.body)}</p>`
      + `<div class="cm-replies">${reps || '<p class="cm-meta">No replies yet.</p>'}</div></article>`;
  }

  // Both pages are the static community.html with the content written in.
  function page(req, res) {
    const fs = require('fs');
    const path = require('path');
    let html;
    try { html = fs.readFileSync(path.join(__dirname, '..', 'public', 'community.html'), 'utf8'); } catch (_) { return res.status(500).end(); }
    const id = req.params.id;
    const t = id ? find(id) : null;
    if (id && (!t || t.hidden)) { res.status(404); res.setHeader('X-Robots-Tag', 'noindex'); return res.type('html').send(html.replace('<p class="cm-empty">Loading…</p>', '<p class="cm-empty">This topic is not available. <a href="/community">See all topics</a></p>')); }
    if (t) {
      const title = `${t.title} - TalkLive Community`;
      const desc = String(t.body || '').replace(/\s+/g, ' ').slice(0, 155);
      const url = `${SITE}/community/${t.id}`;
      const ld = JSON.stringify({ '@context': 'https://schema.org', '@type': 'DiscussionForumPosting', headline: t.title, text: String(t.body || '').slice(0, 500), datePublished: ago(t.ts), url, author: { '@type': 'Person', name: t.name || 'TalkLive user' }, commentCount: visibleReplies(t).length, interactionStatistic: { '@type': 'InteractionCounter', interactionType: 'https://schema.org/CommentAction', userInteractionCount: visibleReplies(t).length } }).replace(/</g, '\\u003c');
      html = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
        .replace(/<meta name="description" content="[^"]*"/, `<meta name="description" content="${esc(desc)}"`)
        .replace(/<link rel="canonical" href="[^"]*"/, `<link rel="canonical" href="${url}"`)
        .replace(/<meta property="og:title" content="[^"]*"/, `<meta property="og:title" content="${esc(title)}"`)
        .replace(/<meta property="og:url" content="[^"]*"/, `<meta property="og:url" content="${url}"`)
        .replace('</head>', `<script type="application/ld+json">${ld}</script>\n</head>`)
        .replace('<section id="cmTopic" hidden></section>', `<section id="cmTopic">${topicHtml(t)}</section>`)
        .replace('<section id="cmList" aria-live="polite">', '<section id="cmList" aria-live="polite" hidden>')
        .replace('<section id="cmAbout" class="cm-about"', '<section id="cmAbout" class="cm-about" hidden')
        .replace('<section id="cmFaq" class="cm-about cm-faq"', '<section id="cmFaq" class="cm-about cm-faq" hidden')
        .replace(/<script type="application\/ld\+json">\{"@context":"https:\/\/schema.org","@type":"FAQPage"[\s\S]*?<\/script>\n/, '');
    } else {
      html = html.replace('<p class="cm-empty">Loading…</p>', listHtml());
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(html);
  }
  router.pageHandler = page;

  function sitemap(req, res) {
    const topics = publicTopics().map((t) => `  <url><loc>${SITE}/community/${esc(t.id)}</loc><lastmod>${ago(t.lastAt || t.ts)}</lastmod></url>`);
    const rows = [`  <url><loc>${SITE}/community</loc></url>`].concat(topics).join('\n');
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows}\n</urlset>\n`);
  }

  return { router, mountOwner, page, sitemap };
}

module.exports = { createCommunity, CATEGORIES };
