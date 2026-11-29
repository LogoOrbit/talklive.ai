// Email subscribers: everyone who signed up for TalkLive emails or a "Notify
// me" launch alert (double opt-in, POST /subscribe in index.js).
//
// The dashboard's Subscribers tab lists them and sends one email to every
// confirmed address - "the app is live" on launch day. A send is a campaign:
// each address is mailed once per campaign, one after another, so a restart
// mid-send resumes where it stopped instead of mailing anyone twice. Every
// email carries a one-click unsubscribe link (signed, no login).
//
//   store.data.subscribers[email]     { email, status, source, country, createdAt, confirmedAt?, lastMailedAt? }
//   store.data.subscriberCampaigns    [{ id, subject, createdAt, total, sent, failed, done, finishedAt? }]
//   store.data.subscriberSent[id]     { [email]: ts }   who got campaign `id`

const crypto = require('crypto');
const express = require('express');
const mail = require('./mailer');
const { renderEmail, esc } = require('./email-layout');

const SEND_GAP_MS = 1200; // Gmail SMTP is happiest well under one message a second.
const MAX_CAMPAIGNS = 50;
const PLAY_URL = 'https://play.google.com/store/apps/details?id=app.talklive';

function createSubscribers({ store, siteUrl }) {
  const subs = () => store.data.subscribers || (store.data.subscribers = {});
  const campaigns = () => (Array.isArray(store.data.subscriberCampaigns) ? store.data.subscriberCampaigns : (store.data.subscriberCampaigns = []));
  const sentMap = () => store.data.subscriberSent || (store.data.subscriberSent = {});
  let running = null; // id of the campaign being sent now

  function secret() { return store.getOrCreateSecret('subscribers'); }
  function unsubSig(email) {
    return crypto.createHmac('sha256', secret()).update('unsub:' + String(email).toLowerCase()).digest('base64url').slice(0, 32);
  }
  function unsubUrl(email) {
    return `${siteUrl}/subscribe/unsubscribe?e=${encodeURIComponent(email)}&s=${unsubSig(email)}`;
  }

  const kindOf = (s) => (/^notify:/.test(s.source || '') ? 'launch' : 'updates');
  function row(s) {
    return {
      email: s.email, status: s.status, kind: kindOf(s), source: s.source || '', country: s.country || '',
      createdAt: s.createdAt || null, confirmedAt: s.confirmedAt || null, lastMailedAt: s.lastMailedAt || null,
    };
  }
  function summary() {
    const all = Object.values(subs());
    const conf = all.filter((s) => s.status === 'confirmed');
    return {
      total: all.length,
      confirmed: conf.length,
      pending: all.length - conf.length,
      launch: conf.filter((s) => kindOf(s) === 'launch').length,
      updates: conf.filter((s) => kindOf(s) === 'updates').length,
    };
  }

  function emailFor(c, to) {
    const unsub = unsubUrl(to);
    const paragraphs = String(c.body || '').split(/\n{2,}/).map((p) => esc(p).replace(/\n/g, '<br>')).join('<br><br>');
    return {
      to,
      subject: c.subject,
      text: `${c.body}\n\n${c.buttonLabel ? `${c.buttonLabel}: ${c.buttonUrl}\n\n` : ''}You get this because you signed up for TalkLive emails. Unsubscribe: ${unsub}\n\nTalkLive · info@talklive.app`,
      html: renderEmail({
        preheader: c.preheader || c.subject,
        title: c.title || c.subject,
        body: paragraphs,
        button: c.buttonUrl ? { label: c.buttonLabel || 'Open', url: c.buttonUrl } : null,
        note: `You get this because you signed up for TalkLive emails. <a href="${esc(unsub)}" style="color:#6b6b76">Unsubscribe</a>.`,
      }),
      headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    };
  }

  async function runCampaign(c) {
    if (running) return;
    running = c.id;
    try {
      const got = sentMap()[c.id] || (sentMap()[c.id] = {});
      for (;;) {
        const next = Object.values(subs()).find((s) => s.status === 'confirmed' && !got[s.email] && (c.audience === 'all' || kindOf(s) === c.audience));
        if (!next) break;
        let ok = false;
        try { ok = await mail.sendMail(emailFor(c, next.email)); } catch (_) { ok = false; }
        got[next.email] = Date.now();
        if (ok) { c.sent += 1; next.lastMailedAt = Date.now(); } else c.failed += 1;
        store.save();
        await new Promise((r) => setTimeout(r, SEND_GAP_MS));
      }
      c.done = true;
      c.finishedAt = Date.now();
      store.save();
    } finally {
      running = null;
    }
  }

  // A send interrupted by a restart picks up again on boot.
  function resume() {
    const c = campaigns().find((x) => !x.done);
    if (c && mail.configured()) runCampaign(c);
  }

  function mountOwner(r) {
    const audit = (req, what, detail) => { try { store.audit(what, req.ip || '', detail); } catch (_) { /* best effort */ } };
    const bad = (res, error, code = 400) => res.status(code).json({ ok: false, error });

    r.get('/api/subscribers', (req, res) => {
      const rows = Object.values(subs()).map(row).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      res.json({ summary: summary(), rows, campaigns: campaigns().slice().reverse(), sending: running, mailConfigured: mail.configured(), playUrl: PLAY_URL });
    });

    r.post('/api/subscribers/:email/delete', (req, res) => {
      const key = String(req.params.email || '').toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(subs(), key)) return bad(res, 'Not on the list.', 404);
      delete subs()[key];
      store.save();
      audit(req, 'subscriber_delete', key);
      res.json({ ok: true });
    });

    function campaignFrom(b) {
      const subject = String(b.subject || '').trim().slice(0, 150);
      const body = String(b.body || '').trim().slice(0, 5000);
      if (!subject || !body) return null;
      const buttonUrl = /^https:\/\//.test(String(b.buttonUrl || '')) ? String(b.buttonUrl).slice(0, 500) : '';
      return {
        subject, body, title: String(b.title || '').trim().slice(0, 150) || subject,
        buttonLabel: String(b.buttonLabel || '').trim().slice(0, 60), buttonUrl,
        audience: ['all', 'launch', 'updates'].includes(b.audience) ? b.audience : 'all',
      };
    }

    // One email to one address (the owner's own), to see it before everyone does.
    r.post('/api/subscribers/test', async (req, res) => {
      const c = campaignFrom(req.body || {});
      if (!c) return bad(res, 'Write a subject and a message first.');
      const to = String((req.body || {}).to || process.env.ALERT_EMAIL || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return bad(res, 'No test address. Type one, or set ALERT_EMAIL.');
      if (!mail.configured()) return bad(res, 'Email is not set up on the server (SMTP_USER / SMTP_PASS).', 503);
      const ok = await mail.sendMail(emailFor(c, to));
      if (!ok) return bad(res, 'The email could not be sent.', 502);
      res.json({ ok: true, to });
    });

    r.post('/api/subscribers/send', (req, res) => {
      const c = campaignFrom(req.body || {});
      if (!c) return bad(res, 'Write a subject and a message first.');
      if (!mail.configured()) return bad(res, 'Email is not set up on the server (SMTP_USER / SMTP_PASS).', 503);
      if (running) return bad(res, 'Another email is still being sent.', 409);
      const total = Object.values(subs()).filter((s) => s.status === 'confirmed' && (c.audience === 'all' || kindOf(s) === c.audience)).length;
      if (!total) return bad(res, 'Nobody to send to yet.');
      const camp = { id: 'm' + crypto.randomBytes(5).toString('hex'), ...c, createdAt: Date.now(), total, sent: 0, failed: 0, done: false };
      campaigns().push(camp);
      while (campaigns().length > MAX_CAMPAIGNS) {
        const old = campaigns().shift();
        delete sentMap()[old.id];
      }
      store.save();
      audit(req, 'subscriber_campaign', `${camp.subject} (${total})`);
      runCampaign(camp);
      res.json({ ok: true, campaign: camp });
    });
  }

  // GET /subscribe/unsubscribe?e=&s=  (and the one-click POST mail apps send)
  const publicRouter = express.Router();
  function unsubscribe(req, res) {
    const email = String(req.query.e || '').toLowerCase().slice(0, 254);
    const sig = String(req.query.s || '');
    const ok = email && sig.length === 32 && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(unsubSig(email)));
    if (ok) {
      delete subs()[email];
      store.save();
    }
    if (req.method === 'POST') return res.status(ok ? 200 : 400).end();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    const msg = ok ? `<h1>You're unsubscribed</h1><p>${esc(email)} won't get any more emails from TalkLive.</p>` : '<h1>This link does not work</h1><p>Write to info@talklive.app and we will take you off the list by hand.</p>';
    res.status(ok ? 200 : 400).type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TalkLive emails</title><style>body{font-family:system-ui,sans-serif;background:#0b0d12;color:#e6e8ee;margin:0;padding:48px 16px;text-align:center}main{max-width:480px;margin:0 auto}a{display:inline-block;margin-top:16px;padding:12px 22px;border-radius:999px;background:#16a34a;color:#fff;text-decoration:none;font-weight:700}</style></head><body><main>${msg}<a href="/">Back to TalkLive</a></main></body></html>`);
  }
  publicRouter.get('/subscribe/unsubscribe', unsubscribe);
  publicRouter.post('/subscribe/unsubscribe', unsubscribe);

  return { mountOwner, publicRouter, resume, unsubUrl, summary };
}

module.exports = { createSubscribers, PLAY_URL };
