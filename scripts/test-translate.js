#!/usr/bin/env node
// Chat translation (server/translate.js) against a fake Google: batching,
// retry on 5xx, fallback when the batch endpoint answers 429, partial
// failures cached for the retry, and identical texts sharing one call.
const assert = require('assert');
const express = require('express');
const { createTranslate } = require('../server/translate');

let calls = [];
let mode = 'ok';
async function fakeFetch(url, init) {
  const u = new URL(url);
  const ep = u.pathname.split('/').pop();
  const qs = new URLSearchParams(init.body).getAll('q');
  calls.push({ ep, qs });
  const json = (status, body) => ({ status, ok: status < 400, json: async () => body });
  if (mode === 'flaky' && calls.length === 1) return json(502, {});
  if (mode === 'batch429' && ep === 't') return json(429, {});
  if (mode === 'down') throw new Error('ECONNRESET');
  if (mode === 'slow') await new Promise((r) => setTimeout(r, 150));
  const tr = (q) => (q === 'fail-me' && mode === 'partial' ? null : '[' + u.searchParams.get('tl') + '] ' + q);
  if (ep === 't') {
    if (qs.some((q) => tr(q) === null)) return json(500, {});
    return json(200, qs.map((q) => [tr(q), 'en']));
  }
  const v = tr(qs[0]);
  if (v === null) return json(500, {});
  return json(200, [[[v, qs[0], null, null]], null, 'en']);
}

const app = express();
app.use('/t', createTranslate({ httpRateLimit: () => (q, r, n) => n(), validIdentityToken: (c, t) => t === 'ok', fetchImpl: fakeFetch }).router);
const srv = app.listen(0, async () => {
  const url = `http://localhost:${srv.address().port}/t`;
  const post = (texts, to = 'es', token = 'ok') => fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId: 'testclient1', identityToken: token, to, texts }),
  }).then(async (r) => ({ status: r.status, retry: r.headers.get('retry-after'), body: await r.json() }));
  let failed = 0;
  async function check(name, fn) {
    calls = []; mode = 'ok';
    try { await fn(); console.log('ok  ' + name); } catch (e) { failed++; console.log('FAIL ' + name + ': ' + e.message); }
  }

  await check('batches every text into one upstream call', async () => {
    const r = await post(['a1', 'b1', 'a1']);
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(r.body.translations, ['[es] a1', '[es] b1', '[es] a1']);
    assert.strictEqual(calls.length, 1);
    assert.deepStrictEqual(calls[0].qs, ['a1', 'b1']);
  });
  await check('cached texts are not fetched again', async () => {
    const r = await post(['a1', 'b1']);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(calls.length, 0);
  });
  await check('retries a 5xx', async () => {
    mode = 'flaky';
    const r = await post(['c1']);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(calls.length, 2);
  });
  await check('falls back to the per-text endpoint on 429', async () => {
    mode = 'batch429';
    const r = await post(['d1', 'e1'], 'fr');
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(r.body.translations, ['[fr] d1', '[fr] e1']);
    assert.deepStrictEqual(calls.map((c) => c.ep), ['t', 'single', 'single']);
  });
  await check('a rested endpoint is skipped, not hammered', async () => {
    const r = await post(['f1'], 'fr');
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(calls.map((c) => c.ep), ['single']);
  });
  await check('partial failure: 503 with Retry-After, the rest cached', async () => {
    mode = 'partial';
    const r = await post(['g1', 'fail-me'], 'de');
    assert.strictEqual(r.status, 503);
    assert.ok(r.retry);
    calls = []; mode = 'ok';
    const r2 = await post(['g1', 'fail-me'], 'de');
    assert.strictEqual(r2.status, 200);
    assert.deepStrictEqual(calls.flatMap((c) => c.qs), ['fail-me']);
  });
  await check('upstream down: 503, no crash', async () => {
    mode = 'down';
    const r = await post(['h1'], 'it');
    assert.strictEqual(r.status, 503);
  });
  await check('identical texts in flight share one call', async () => {
    mode = 'slow';
    const [a, b] = await Promise.all([post(['i1'], 'pl'), post(['i1'], 'pl')]);
    assert.strictEqual(a.status, 200);
    assert.strictEqual(b.status, 200);
    assert.strictEqual(calls.length, 1);
  });
  await check('rejects a bad identity and an unknown language', async () => {
    assert.strictEqual((await post(['x'], 'es', 'bad')).status, 401);
    assert.strictEqual((await post(['x'], 'xx')).status, 400);
  });

  srv.close();
  process.exit(failed ? 1 : 0);
});
