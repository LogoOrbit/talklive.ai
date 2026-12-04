/*
 * One header menu and one footer on every page in ./public.
 *
 * The site grew five page families (hand-written pages, policy pages, the SEO
 * guides, the journal and the localized homepages), each with its own header
 * links and footer. This sweep gives all of them the same six links in the
 * same order - Home, About, Privacy, Contact, Terms, Pricing - in the header
 * and the footer, and the same footer underneath: the social icon row, a
 * quiet second row of policy links, and the copyright line. Styles live in
 * /site-chrome.css, which this adds to every page head.
 *
 * Runs after migrate-social.js in `npm run build:seo` and is idempotent.
 */
const fs = require('fs');
const path = require('path');
const { footerRow, EMAIL } = require('./data/social');

const publicDir = path.join(__dirname, '..', 'public');
const skipPages = new Set(['offline.html']);
const CSS_LINK = '<link rel="stylesheet" href="/site-chrome.css?v=bdf16dcf4a" />';

const MAIN = [
  ['/', 'Home', ''],
  ['/about', 'About', 'aboutLink'],
  ['/privacy', 'Privacy', 'privacyShort'],
  ['/contact', 'Contact', 'contactLink'],
  ['/terms', 'Terms', 'termsShort'],
  ['/pricing', 'Pricing', 'pricingLink'],
];
const MORE = [
  ['/community', 'Community'],
  ['/community-guidelines', 'Community Guidelines'],
  ['/safety', 'Safety Center'],
  ['/refund', 'Refund Policy'],
  ['/blog/', 'Blog'],
  ['/play/', 'Conversation Games'],
  ['/news', 'News'],
];

function pageRoute(file) {
  const rel = path.relative(publicDir, file).replace(/\\/g, '/');
  if (rel === 'index.html') return '/';
  return '/' + rel.replace(/index\.html$/, '').replace(/\.html$/, '');
}

function links(route) {
  return MAIN.map(([href, label]) => {
    const cur = href === route ? ' aria-current="page"' : '';
    return `<a href="${href}"${cur}>${label}</a>`;
  }).join('');
}

function headerNav(route, cls, extra) {
  return `<nav class="tl-hnav${cls ? ' ' + cls : ''}" aria-label="Site">${links(route)}${extra || ''}</nav>`;
}

function footer(route) {
  const more = MORE.map(([href, label]) => `<a href="${href}">${label}</a>`).join('');
  return [
    '<div class="tl-foot">',
    `<nav class="tl-foot-main" aria-label="Footer">${links(route)}</nav>`,
    footerRow(),
    '<div class="tl-foot-sub" data-subscribe-slot></div>',
    `<nav class="tl-foot-more" aria-label="More">${more}</nav>`,
    `<p class="tl-foot-copy">&copy; 2026 TalkLive &middot; 18+ only &middot; <a href="mailto:${EMAIL}">${EMAIL}</a></p>`,
    '</div>',
  ].join('\n');
}

const FOOTER_RE = /(<footer class="(?:page-footer|j-foot|site-footer|policy-page-footer|footer)"[^>]*>)[\s\S]*?(<\/footer>)/;

function migrate(html, route) {
  // Stylesheet.
  if (!html.includes('/site-chrome.css')) html = html.replace('</head>', `${CSS_LINK}\n</head>`);

  // Footer: the whole inside is replaced.
  html = html.replace(FOOTER_RE, (_, open, close) => `${open}\n${footer(route)}\n${close}`);

  // Headers, one family at a time. Each keeps its own call-to-action button.
  html = html.replace(/(<header class="page-header">[\s\S]*?)<nav class="(?:tl-hnav )?page-nav[^"]*"[^>]*>[\s\S]*?<\/nav>/, (_, head) =>
    `${head}${headerNav(route, 'page-nav', '<a class="nav-cta" href="/">Start Talking</a>')}`);
  html = html.replace(/(<header class="c-bar">[\s\S]*?)<nav (?:class="tl-hnav"\s*)?aria-label="Site">([\s\S]*?)<\/nav>/, (_, head, inner) => {
    const cta = (inner.match(/<a class="c-bar-talk"[\s\S]*?<\/a>/) || [''])[0];
    return `${head}${headerNav(route, '', cta)}`;
  });
  html = html.replace(/(<header class="j-mast">[\s\S]*?)<nav (?:class="tl-hnav"\s*)?aria-label="(?:Journal|Site)">[\s\S]*?<\/nav>/, (_, head) =>
    `${head}${headerNav(route)}`);
  html = html.replace(/(<header class="site-header">\s*<div class="wrap">[\s\S]*?)(?:<nav class="tl-hnav[^"]*"[^>]*>[\s\S]*?<\/nav>\s*)?(<span class="head-cta")/, (_, head, cta) =>
    `${head}${headerNav(route, 'tl-hnav-wide')}\n    ${cta}`);
  html = html.replace(/(<header class="policy-page-header">[\s\S]*?<\/a>\s*)(?:<a href="\/" class="link-btn">&larr; Back to TalkLive<\/a>|<nav class="tl-hnav[^"]*"[^>]*>[\s\S]*?<\/nav>)/, (_, head) =>
    `${head}${headerNav(route)}`);
  return html;
}

function htmlFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return htmlFiles(full);
    return entry.isFile() && entry.name.endsWith('.html') ? [full] : [];
  });
}

if (require.main === module) {
  let updated = 0;
  for (const file of htmlFiles(publicDir)) {
    if (skipPages.has(path.basename(file))) continue;
    const before = fs.readFileSync(file, 'utf8');
    const html = migrate(before, pageRoute(file));
    if (html !== before) {
      fs.writeFileSync(file, html);
      updated += 1;
    }
  }
  console.log(`Chrome: ${updated} HTML file(s) updated.`);
}

module.exports = { migrate, footer, headerNav };
