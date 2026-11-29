'use strict';
/*
 * TalkLive's own social profiles - the single source for the Organization
 * `sameAs` list (scripts/build-seo.js, scripts/countries/, scripts/journal/,
 * public/index.html) and the "Follow TalkLive" row that
 * scripts/migrate-social.js adds to every page footer. The same sweep sets
 * `sameAs` on every TalkLive Organization node in every page's JSON-LD.
 *
 * Only accounts TalkLive actually controls belong here: `sameAs` asserts
 * ownership, and a wrong entry tells search engines the wrong thing about who
 * we are. Facebook is the resolved page URL behind the share link.
 */
const EMAIL = 'info@talklive.app';
const X_HANDLE = '@talkliveapp';

// `icon` is the inner markup of a 24x24 SVG drawn in currentColor, so every
// glyph is the same size and takes the same grey wherever it lands.
const PROFILES = [
  { name: 'Instagram', handle: '@talklive.app', url: 'https://www.instagram.com/talklive.app/',
    icon: '<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.4" cy="6.6" r="1.3" fill="currentColor"/>' },
  { name: 'Facebook', handle: 'TalkLive', url: 'https://www.facebook.com/people/TalkLive/61591751700039/',
    icon: '<path fill="currentColor" d="M13.5 21v-7.6h2.6l.4-3h-3V8.5c0-.9.3-1.5 1.5-1.5h1.6V4.3c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.8v3h2.6V21z"/>' },
  { name: 'X', handle: X_HANDLE, url: 'https://x.com/talkliveapp',
    icon: '<path fill="currentColor" d="M3.5 3.5h5.2l11.8 17h-5.2z"/><path d="M19.8 3.5 4.2 20.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' },
  { name: 'TikTok', handle: '@talkliveapp', url: 'https://www.tiktok.com/@talkliveapp',
    icon: '<path d="M14 3.5v11.2a3.7 3.7 0 1 1-3.7-3.7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M14 3.5c.4 2.7 2.3 4.6 5 4.9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>' },
  { name: 'YouTube', handle: '@talkliveapp', url: 'https://www.youtube.com/@talkliveapp',
    icon: '<path fill="currentColor" fill-rule="evenodd" d="M6.5 5h11A4.5 4.5 0 0 1 22 9.5v5a4.5 4.5 0 0 1-4.5 4.5h-11A4.5 4.5 0 0 1 2 14.5v-5A4.5 4.5 0 0 1 6.5 5zm3.5 3.6v6.8l5.6-3.4z"/>' },
  { name: 'Pinterest', handle: '@talklive.app', url: 'https://www.pinterest.com/talklive.app/',
    icon: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M11.6 8.2c2.6-.6 4.6.8 4.3 3.1-.3 2.3-2.5 3.4-4.3 2.4M11.9 9.6 9.8 20.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' },
];
const MAIL_ICON = '<rect x="3" y="5" width="18" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="m4 7 8 6 8-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>';

// Profiles that identify the organisation but are not social accounts to
// follow: structured data only, not the footer row.
const LISTINGS = [
  { name: 'Crunchbase', url: 'https://www.crunchbase.com/organization/talklive' },
];

const SAME_AS = PROFILES.concat(LISTINGS).map((p) => p.url);

// One row of equal grey icons, styled by /site-chrome.css (.tl-social).
function footerRow() {
  const svg = (inner) => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">${inner}</svg>`;
  const links = PROFILES.map((p) => `<a href="${p.url}" rel="me noopener" target="_blank" aria-label="TalkLive on ${p.name} (${p.handle})" title="${p.name}">${svg(p.icon)}</a>`).join('');
  return `<nav class="tl-social" data-social aria-label="TalkLive on social media">${links}<a href="mailto:${EMAIL}" aria-label="Email ${EMAIL}" title="${EMAIL}">${svg(MAIL_ICON)}</a></nav>`;
}

module.exports = { EMAIL, X_HANDLE, PROFILES, LISTINGS, SAME_AS, MAIL_ICON, footerRow };
