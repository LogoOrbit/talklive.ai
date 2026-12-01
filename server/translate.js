// Chat translation: POST /api/translate turns chat messages into the reader's
// language (the website and the Android app both call it, for one tapped
// message or for every incoming message when auto-translate is on).
//
//   POST /api/translate { clientId, identityToken, to: 'es', texts: ['...'] }
//     -> { ok: true, to, translations: ['...'] }   (same order, same length)
//
// Translation uses Google's free public translate endpoints (no API key, no
// cost). The batch endpoint (/translate_a/t) takes every text of a request in
// one call; the per-text endpoint (/translate_a/single) is only a fallback,
// because Google answers it with 429 from server IPs after a few calls. Each
// upstream call has a timeout and is retried with backoff; an endpoint that
// answers 429 is rested for a while. Results are cached in memory and
// identical texts in flight share one upstream call. When only some texts
// fail, the ones that worked are cached, so the client's retry is cheap.

const crypto = require('crypto');
const express = require('express');

const MAX_TEXTS = 20;
const MAX_CHARS = 1000;
const CACHE_MAX = 5000;
const PER_MINUTE = 120; // uncached texts per client per minute
const BATCH_CHARS = 4000; // characters per upstream batch call
const UPSTREAM_TIMEOUT_MS = 6000;
const REST_MS = 60000; // how long an endpoint rests after a 429
const DEADLINE_MS = 12000; // whole request, retries and fallback included

const LANG_NAMES = {
  en: 'English', es: 'Spanish', pt: 'Portuguese', fr: 'French', de: 'German', ru: 'Russian', tr: 'Turkish', ar: 'Arabic',
  fa: 'Persian', hi: 'Hindi', bn: 'Bengali', ur: 'Urdu', id: 'Indonesian', it: 'Italian', ja: 'Japanese', ko: 'Korean',
  zh: 'Chinese (Simplified)', nl: 'Dutch', pl: 'Polish', uk: 'Ukrainian', vi: 'Vietnamese', th: 'Thai', ms: 'Malay',
  fil: 'Filipino', tl: 'Filipino', sv: 'Swedish', no: 'Norwegian', da: 'Danish', fi: 'Finnish', el: 'Greek', he: 'Hebrew',
  ro: 'Romanian', hu: 'Hungarian', cs: 'Czech', sk: 'Slovak', bg: 'Bulgarian', sr: 'Serbian', hr: 'Croatian', ta: 'Tamil',
  te: 'Telugu', mr: 'Marathi', gu: 'Gujarati', pa: 'Punjabi', kn: 'Kannada', ml: 'Malayalam', sw: 'Swahili', az: 'Azerbaijani',
  kk: 'Kazakh', uz: 'Uzbek', ne: 'Nepali', si: 'Sinhala', km: 'Khmer', my: 'Burmese', am: 'Amharic', ps: 'Pashto',
};

function normLang(v) {
  const s = String(v || '').trim().toLowerCase().replace('_', '-');
  const base = s.split('-')[0];
  return LANG_NAMES[base] ? base : null;
}

function createTranslate({ httpRateLimit, validIdentityToken, fetchImpl }) {
  const cache = new Map();
  const hits = new Map();

  const cacheKey = (to, text) => to + ':' + crypto.createHash('sha1').update(text).digest('base64');
  function remember(k, v) {
    cache.set(k, v);
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  }
  function budgetOk(cid, n) {
    const t = Date.now();
    const recent = (hits.get(cid) || []).filter((x) => t - x < 60000);
    if (recent.length + n > PER_MINUTE) { hits.set(cid, recent); return false; }
    for (let i = 0; i < n; i++) recent.push(t);
    hits.set(cid, recent);
    if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((x) => t - x < 60000)) hits.delete(k);
    return true;
  }

  const doFetch = fetchImpl || ((...a) => fetch(...a));
  const BASE = 'https://translate.googleapis.com/translate_a/';
  const restUntil = { t: 0, single: 0 };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  class UpstreamError extends Error {
    constructor(msg, status) { super(msg); this.status = status; }
  }

  // One upstream call, retried on network errors and 5xx. A 429 rests the
  // endpoint and is not retried (retrying only extends Google's block).
  async function call(name, url, init, deadline) {
    let last = new Error(name + ' out of time');
    for (let attempt = 0; attempt < 3; attempt++) {
      if (Date.now() < restUntil[name]) throw new UpstreamError(name + ' resting', 429);
      if (attempt) await sleep(400 * 2 ** (attempt - 1) + Math.floor(Math.random() * 200));
      const left = deadline - Date.now();
      if (left < 500) break;
      try {
        const r = await doFetch(url, { ...init, signal: AbortSignal.timeout(Math.min(UPSTREAM_TIMEOUT_MS, left)) });
        if (r.status === 429) {
          restUntil[name] = Date.now() + REST_MS;
          throw new UpstreamError(name + ' HTTP 429', 429);
        }
        if (!r.ok) { last = new UpstreamError(name + ' HTTP ' + r.status, r.status); continue; }
        return await r.json();
      } catch (e) {
        if (e instanceof UpstreamError && e.status === 429) throw e;
        last = e; // timeout, reset, bad JSON: retry
      }
    }
    throw last;
  }

  // Batch endpoint: many `q` in one POST. Answers [[text, src], ...] (or
  // [text, ...] when the source language is fixed).
  async function viaBatch(texts, to, deadline) {
    const body = new URLSearchParams();
    texts.forEach((t) => body.append('q', t));
    const j = await call('t', `${BASE}t?client=gtx&sl=auto&tl=${encodeURIComponent(to)}&format=text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: body.toString(),
    }, deadline);
    // One text may come back flat as [text, src] instead of [[text, src]].
    const arr = Array.isArray(j) && texts.length === 1 && typeof j[0] === 'string' && j.length !== 1 ? [j] : j;
    if (!Array.isArray(arr) || arr.length !== texts.length) throw new Error('batch: unexpected reply');
    return arr.map((x, i) => {
      const v = Array.isArray(x) ? x[0] : x;
      if (typeof v !== 'string') throw new Error('batch: unexpected item');
      return v || texts[i];
    });
  }

  // Per-text endpoint (POST, so long non-Latin texts don't overflow the URL).
  async function viaSingle(text, to, deadline) {
    const j = await call('single', `${BASE}single?client=gtx&sl=auto&tl=${encodeURIComponent(to)}&dt=t`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: new URLSearchParams({ q: text }).toString(),
    }, deadline);
    if (!Array.isArray(j) || !Array.isArray(j[0])) throw new Error('single: unexpected reply');
    return j[0].map((seg) => (Array.isArray(seg) ? seg[0] || '' : '')).join('') || text;
  }

  // Splits texts into chunks small enough for one batch call.
  function chunks(texts) {
    const out = [];
    let cur = [];
    let len = 0;
    for (const t of texts) {
      if (cur.length && (len + t.length > BATCH_CHARS || cur.length >= MAX_TEXTS)) { out.push(cur); cur = []; len = 0; }
      cur.push(t);
      len += t.length;
    }
    if (cur.length) out.push(cur);
    return out;
  }

  // Translates unique texts; returns a Map text -> translation (missing = failed).
  async function upstream(texts, to) {
    const got = new Map();
    const deadline = Date.now() + DEADLINE_MS;
    for (const part of chunks(texts)) {
      try {
        const res = await viaBatch(part, to, deadline);
        part.forEach((t, i) => got.set(t, res[i]));
        continue;
      } catch (e) { console.warn('[translate] batch:', e.message); }
      // Fallback, one at a time so it doesn't trip Google's limit at once.
      for (const t of part) {
        try { got.set(t, await viaSingle(t, to, deadline)); } catch (e) { console.warn('[translate] single:', e.message); break; }
      }
    }
    return got;
  }

  // Identical texts requested at the same time share one upstream call.
  const inflight = new Map();
  async function translateMany(texts, to) {
    const result = new Map();
    const waits = [];
    const fresh = [];
    for (const t of new Set(texts)) {
      const k = cacheKey(to, t);
      if (inflight.has(k)) waits.push(inflight.get(k).then((v) => { if (v !== undefined) result.set(t, v); }));
      else fresh.push(t);
    }
    if (fresh.length) {
      const job = upstream(fresh, to);
      fresh.forEach((t) => {
        const k = cacheKey(to, t);
        const p = job.then((m) => m.get(t), () => undefined);
        inflight.set(k, p);
        p.finally(() => { if (inflight.get(k) === p) inflight.delete(k); });
      });
      const m = await job.catch(() => new Map());
      for (const [t, v] of m) { result.set(t, v); remember(cacheKey(to, t), v); }
    }
    await Promise.all(waits);
    return result;
  }

  const router = express.Router();
  router.post('/', httpRateLimit('translate', 120, 60000), express.json({ limit: '32kb' }), async (req, res) => {
    const b = req.body || {};
    const cid = String(b.clientId || '');
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(cid) || !validIdentityToken(cid, String(b.identityToken || ''))) return res.status(401).json({ ok: false, reason: 'identity' });
    const to = normLang(b.to);
    if (!to) return res.status(400).json({ ok: false, reason: 'language' });
    const texts = Array.isArray(b.texts) ? b.texts.slice(0, MAX_TEXTS).map((t) => String(t || '').slice(0, MAX_CHARS)) : [];
    if (!texts.length) return res.status(400).json({ ok: false, reason: 'empty' });
    const out = texts.map((t) => (t.trim() ? cache.get(cacheKey(to, t)) : t));
    const missing = [];
    out.forEach((v, i) => { if (v === undefined) missing.push(i); });
    if (missing.length) {
      if (!budgetOk(cid, missing.length)) return res.set('Retry-After', '20').status(429).json({ ok: false, reason: 'rate' });
      const done = await translateMany(missing.map((i) => texts[i]), to);
      missing.forEach((i) => { out[i] = done.get(texts[i]); });
      if (out.some((v) => v === undefined)) {
        // The parts that worked are cached; the client retries the rest.
        res.setHeader('Retry-After', '3');
        return res.status(503).json({ ok: false, reason: 'unavailable' });
      }
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, to, translations: out });
  });

  return { router };
}

module.exports = { createTranslate, normLang, LANG_NAMES };
