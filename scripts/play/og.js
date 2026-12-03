// Renders the /play share images (public/og/play*.png) with the site's own
// fonts, which need a local server on :5077 so @font-face resolves:
//   PORT=5077 node server/index.js & node scripts/play/og.js [slug|hub ...]
/* global document */
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..', '..');
const { DECKS, ORDER } = require(ROOT + '/server/play');
const OUT = path.join(ROOT, 'public', 'og');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const COLORS = {
  'would-you-rather': ['#ff5a4e', '#3a6cff', 'Would You', 'Rather', 17],
  'this-or-that': ['#ff8a00', '#00a99d', 'This', 'or That', 1],
  'conversation-starters': ['#6b4cff', '#6b4cff', 'Conversation', 'Starters', 11],
  'deep-questions': ['#2b48b5', '#2b48b5', 'Deep', 'Questions', 2],
  'never-have-i-ever': ['#d61f7c', '#2f2a44', 'Never Have', 'I Ever', 3],
  'unpopular-opinions': ['#13803d', '#c92a2a', 'Unpopular', 'Opinions', 4],
};
const FONT = `@font-face{font-family:B;src:url(/fonts/mag/bricolage-grotesque-latin-700-normal.woff2) format('woff2');font-weight:700}
@font-face{font-family:B;src:url(/fonts/mag/bricolage-grotesque-latin-400-normal.woff2) format('woff2');font-weight:400}`;
function page(slug) {
  const hub = !slug;
  const [pa, pb, t1, t2, qid] = hub ? ['#ff5a4e', '#3a6cff', 'Conversation', 'Games', 17] : COLORS[slug];
  const deck = DECKS[hub ? 'would-you-rather' : slug];
  const q = deck.byId.get(qid) || deck.list[0];
  let body;
  if (deck.kind === 'choice') {
    const cap = (s) => (deck.slug === 'would-you-rather' ? s.charAt(0).toUpperCase() + s.slice(1) : s);
    body = `<div class="opts"><div class="o" style="background:${pa}">${esc(cap(q.a))}</div><div class="or">or</div><div class="o" style="background:${pb}">${esc(cap(q.b))}</div></div>`;
  } else if (deck.kind === 'confess') {
    body = `<div class="card"><div class="q">Never have I ever ${esc(q.a)}.</div><div class="opts small"><div class="o" style="background:${pa}">I have</div><div class="o" style="background:${pb}">Never</div></div></div>`;
  } else if (deck.kind === 'opinion') {
    body = `<div class="card"><div class="q">${esc(q.a)}</div><div class="opts small"><div class="o" style="background:${pa}">Agree</div><div class="o" style="background:${pb}">Disagree</div></div></div>`;
  } else {
    body = `<div class="card"><div class="q">${esc(q.a)}</div></div>`;
  }
  const count = hub ? ORDER.reduce((n, s) => n + DECKS[s].list.length, 0) : deck.list.length;
  return `<!doctype html><html><head><meta charset="utf-8"><style>${FONT}
*{box-sizing:border-box}html,body{margin:0;width:1200px;height:630px;overflow:hidden}
body{background:#fff8ee;color:#1d1630;font-family:B,sans-serif;padding:56px 64px;display:flex;flex-direction:column;justify-content:space-between}
.k{font:700 22px/1 B;letter-spacing:.14em;text-transform:uppercase;color:#5f5873;display:flex;align-items:center;gap:12px}
.k i{width:14px;height:14px;border-radius:50%;background:#1fbf62;box-shadow:0 0 0 6px rgba(31,191,98,.2)}
h1{font:700 96px/.92 B;letter-spacing:-.04em;margin:18px 0 0}h1 span{color:${pa}}
.opts{display:grid;grid-template-columns:1fr auto 1fr;gap:16px;align-items:center}
.opts.small{grid-template-columns:1fr 1fr;margin-top:22px}
.o{color:#fff;border-radius:26px;padding:26px 28px;font:700 34px/1.18 B;min-height:150px;display:flex;align-items:center}
.opts.small .o{min-height:0;font-size:28px;padding:16px 22px}
.or{font:700 20px/1 B;text-transform:uppercase;letter-spacing:.1em;color:#5f5873;background:#f4ead8;border-radius:999px;padding:12px}
.card{background:#fff;border:2px solid #eadbc4;border-radius:30px;padding:30px 34px}
.q{font:700 44px/1.15 B;letter-spacing:-.02em}
.f{display:flex;justify-content:space-between;align-items:center;font:700 26px/1 B}
.f b{background:#1d1630;color:#fff;border-radius:999px;padding:16px 26px;font-size:24px}
</style></head><body>
<div><div class="k"><i></i>${hub ? 'Free · Live world results' : deck.kind === 'prompt' ? `${count} questions · Free, no sign-up` : `${count} ${deck.kind === 'confess' ? 'prompts' : deck.kind === 'opinion' ? 'hot takes' : 'questions'} · Live world results`}</div><h1>${esc(t1)} <span>${esc(t2)}</span></h1></div>
${body}
<div class="f"><span>talklive.app/play</span><b>Play free, then ask a real person</b></div>
</body></html>`;
}
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await p.goto('http://127.0.0.1:5077/play/', { waitUntil: 'domcontentloaded' });
  // Optional slugs on the command line ("hub" for the hub image) render only those.
  const only = process.argv.slice(2);
  for (const slug of ['', ...ORDER].filter((x) => !only.length || only.includes(x || 'hub'))) {
    await p.setContent(page(slug), { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(150);
    const file = path.join(OUT, slug ? `play-${slug}.png` : 'play.png');
    await p.screenshot({ path: file, type: 'png' });
    console.log('wrote', file);
  }
  await b.close();
})();
