# TalkLive SEO

How search visibility is built here, what is automated, and the short list of
things that still need a human with credentials.

Everything in `public/` that is a landing page, a blog post, a localized
homepage, a sitemap, `llms.txt` or the IndexNow key file is **generated**. Do
not hand-edit those files - run `npm run build:seo` and edit the source:

| Source | Produces |
|---|---|
| `scripts/build-seo.js` | the page/blog/locale templates, all schema, sitemaps, RSS, `llms.txt` |
| `scripts/data/geo.js` | country + city + language facts |
| `scripts/geo-pages.js` | orphaned; once produced `/countries/*`, `/cities/*`, `/languages/*` |
| `scripts/topics/`, `scripts/countries/` | hand-designed landing pages and hubs, one module each |
| `scripts/migrate-retired-links.js` | rewrites links to retired country/city/alternative URLs in pages on disk |
| `scripts/blog-extra.js`, `blog-extra2.js` | hand-written articles |
| `scripts/locales.js` | the 16 localized homepages |
| `scripts/seo-lastmod.json` | committed `lastmod` manifest (see below) |

Hand-maintained pages that the builder does **not** touch: `index.html`,
`chat.html`, `landing.html`, `about.html`, `contact.html`, `pricing.html`,
`privacy.html`, `terms.html`, `refund.html`.

---

## The three domains

We own `talklive.app`, `talklive.xyz` and `talklive.site`.

**Only `talklive.app` is a website.** The other two 301 to it, preserving path
and query, with or without `www`. That is not a limitation - it is the correct
configuration, and the alternative is actively harmful. Three domains serving
the same pages is three sites competing with each other for the same queries,
splitting inbound links three ways and giving Google a duplicate-content
problem to resolve on its own. Consolidating means every link to any of the
three credits one origin.

How it is enforced, in two layers:

- `fly.toml` sets `ALIAS_HOSTS = 'talklive.xyz,talklive.site'`, and
  `server/index.js` 301s any request whose host is an alias (or `www.` of the
  canonical) to `https://talklive.app` + the original path.
- Any host that is not the canonical one is additionally served
  `X-Robots-Tag: noindex, nofollow`, which covers `*.fly.dev` preview
  hostnames.

Verified working, single hop each:

```
talklive.xyz/pricing      301 -> https://talklive.app/pricing
www.talklive.xyz/pricing  301 -> https://talklive.app/pricing
talklive.site/pricing     301 -> https://talklive.app/pricing
www.talklive.site/pricing 301 -> https://talklive.app/pricing
www.talklive.app/pricing  301 -> https://talklive.app/pricing
```

**Do not** "activate" the other two domains by serving content on them, and do
not change `CANONICAL_HOST`. Both would deindex or fragment the site.

**Do** add all three domains to Google Search Console and Bing Webmaster Tools
as separate properties even though two of them only redirect - that is how you
see whether anyone still links to the old domains and whether the redirects are
being followed.

---

## What is on the site

> **December 2026:** four finished competitor guides (`/ometv-alternative`,
> `/chatroulette-alternative`, `/monkey-app-alternative`,
> `/emerald-chat-alternative`, hand-written in `scripts/topics/`) were still
> listed in `RETIRED_ALTERNATIVES`, so the server 301'd them away and the
> sitemap dropped them. They are live, in the sitemap and linked from the
> homepage now. The homepage also links all 35 country guides (it listed 30).
> `site.webmanifest` declares the Play app (`app.talklive`), and
> `mobile/PLAY-LISTING.md` has a descriptive title and short description.
> Open question for the owner: the AdSense loader and `ads.txt` came back on
> the hand-maintained pages on 24 Nov (commit fc85a0b), contradicting the
> October removal below. Remove it if that was not intended.

> **October 2026 (12):** every ad was removed: the AdSense loader, `ads.js`,
> `ads-config.json`, `/ads.txt`, all ad slots and their CSS, and the
> `migrate-ads.js` sweep. Copy that said the site is "supported by ads" and the
> policies' advertising sections were rewritten. The AdSense notes below are
> history.

> **October 2026 (11):** a pass over eight third-party audits (Yoast, Rank
> Math, SEOptimer, Sitechecker, Backlinko/Semrush, HubSpot Website Grader,
> Semrush Site Audit, websiteseochecker) - every finding either fixed or
> explained below.
> - **Search snippets.** 65 titles ran past 60 characters (39 past 70, which
>   Semrush flags) and 76 descriptions past 160. Short versions live in
>   `scripts/data/serp.js`; the long editorial copy stays where people read it
>   (Journal teasers, `llms.txt`). `audit-seo.js` now fails a sitemap page
>   whose title is over 60, whose description is outside 70-160, or that
>   duplicates another page's description.
> - **Structured data.** The `#app` node was a `WebApplication`, which Google
>   only accepts with `aggregateRating` or `review` - Semrush counted it as 21
>   invalid items. It is now a `Service` with `additionalType`
>   `https://schema.org/WebApplication` (same facts, no required rating), and
>   without the shipping/return blocks that only merchant listings need. The
>   sweep in `migrate-schema.js` converts any unrated app node it finds; the
>   audit fails if one comes back.
> - **hreflang conflicts.** `/signup`, `/login`, `/call` and `/settings` serve
>   the homepage shell; they no longer carry its hreflang set
>   (`appShellHtml()` in `server/index.js`), which contradicted their
>   canonical.
> - **Homepage.** The ~50 app-screen titles (Settings, Shop, modals) are
>   `<div role="heading" aria-level>` (class `ui-h2`/`ui-h3`), so the page's
>   outline starts at its `<h1>` instead of 29 `<h2>`s; screen readers get the
>   same headings and computed styles were verified identical. The H1 is
>   "Talk to strangers by voice or text"; `i18n.js` no longer replaces the
>   English `<title>` with its own; the skip link is the first element; links
>   to all 30 country guides and 6 regional features; FAQs for "Is TalkLive
>   safe?" and "Is TalkLive the same as Talkliv?" (brand confusion in the
>   keyword data).
> - **Images.** Every image has alt text (localized on the 16 language
>   homepages); the audit fails an empty one unless it is `aria-hidden`.
> - **Thin pages.** More FAQ content on `/zh/`, `/ja/`, `/ko/`, `/contact`
>   and `/pricing`. Word counts on Chinese and Japanese pages stay "low" in
>   tools that count spaces - a false positive.
> - **Redirects.** `force_https` is off in `fly.toml`; the server upgrades
>   plain HTTP itself, so `http://www.talklive.app` reaches
>   `https://talklive.app` in one hop instead of two.
> - **Performance/a11y.** `content-visibility: auto` on the homepage's
>   below-the-fold sections; the footer "Sign up" button meets 4.5:1 contrast
>   (Lighthouse accessibility 96 -> 100).

> **October 2026 (10):** a "visits down 22%" alert turned out to be the
> 5 October change in what counts as a visit; unique visitors were flat and
> Google clicks doubled. Two Journal articles
> were added: `/blog/how-many-hours-to-make-a-friend` (Hall's 50/90/200-hour
> research) and the first Chinese article,
> `/blog/english-speaking-practice-guide-zh`, linked from `/zh/` (the Journal
> shell now takes a per-article `lang`/`ogLocale`). Promotion plan and
> counted UTM sources: `marketing/campaign-2026-10-recovery.md`.

> **October 2026 (9):** seven more hand-designed country guides - China,
> Turkey, Brazil, Mexico, Malaysia, Kenya and South Africa - taking the set to
> 21. China is among the largest visitor sources (see `llms.txt`); the others
> are the biggest remaining markets whose old `/countries/*` and `/cities/*`
> URLs still carried search history, and those URLs now 301 to the new guides
> instead of to a regional feature. The `/country-chat-guide` atlas lists all
> 21, and the Europe, Americas, Africa, Middle East and Southeast Asia features
> now link to the guides for their countries.

> **October 2026 (8):** traffic recovery, from the dashboard export of
> 6 October. Daily unique visitors held at about 1,400-1,900; the fall in
> "visits" is mostly the 5 October counting fix. Search and AI arrivals did
> fall after the retirements (search 649 -> 536 -> 438 a day, AI 418 -> 331 ->
> 240), so:
> - **Keywords back in titles.** The 15 localized homepages get back the
>   "strangers" title, description and H1 that held their rankings
>   (desconocidos, Fremden, inconnus, अजनबियों...); `/zh/` keeps 匿名聊天,
>   which Bing ranks, and adds 陌生人. Ten product pages lead with their
>   search phrase again ("Random Voice Chat with Strangers", "Random Call
>   App", "Best Omegle Alternative"...).
> - **Six more country guides**, picked from the countries sending the most
>   visitors without one: Germany, Saudi Arabia, the UAE, Morocco, Canada
>   and the Philippines. Each is hand-designed like the first eight, and
>   their old `/countries/*` and `/cities/*` URLs now 301 to them.
> - **Redirects that match the topic.** Retired country and city URLs in
>   regions that gained a Journal feature on 5 October (Middle East, Africa,
>   Southeast Asia) now go there, not to `/languages/`; `/regions/asia-pacific`
>   and `/regions/middle-east-africa` go to their successors, and `/regions/`
>   to `/country-chat-guide` instead of `/blog/`.

> **October 2026 (7):** the landing-page template is retired. Every landing
> page and hub (`scripts/topics/`, 17 pages) and every country guide
> (`scripts/countries/`, 8 pages) is written and designed on its own, with its
> own layout and typefaces, real sources and TalkLive's own data where used.
> AdSense: at most one ad slot per page, below the content; no ad code at all
> on `/talk-to-someone` (crisis-line information) or on the navigation hubs
> `/resources`, `/language-chat-guide` and `/country-chat-guide`.

> **October 2026 (6):** restored search pages. Arrivals from search into the
> app halved within a day of the October retirements, and the countries that
> lost their pages fell hardest. These URLs come back, rewritten by hand, at
> their original addresses (so they keep their search history):
> `/talk-to-strangers`, `/anonymous-chat`, `/random-call`, `/talk-to-someone`
> and `/omegle-alternative` (`scripts/pages-restored.js`), and country guides
> for India, Pakistan, Bangladesh, the United States, the United Kingdom,
> Egypt, Nigeria and Indonesia (`scripts/countries/`, each hand-designed; sitemap
> `sitemap-countries.xml`). Retired URLs on the same topics (city pages in
> those countries, `/pakistani-chat`, `/alternatives`, OmeTV/Chatroulette
> alternatives, `/random-chat`, ...) now 301 to them. The homepage title leads
> with "Talk to Strangers" again. `migrate-retired-links.js` now drops only
> links that are actually retired, so restored `/countries/*` links survive.

> **October 2026 (5):** third AdSense pass. The 16 localized homepages carry no
> ad code (150-500 words each - too thin for ads; `NO_AD_DIRS` in
> `scripts/migrate-ads.js`) and no longer claim "millions of conversations".
> The never-filled ad markup on the app screens (start, call, chat) is gone,
> and the homepage's second slot moved from under the app into the content
> section.
>
> **October 2026 (4):** a second AdSense pass. Five more templated pages were
> retired - `/talk-to-strangers`, `/random-call`, `/anonymous-chat`,
> `/talk-to-someone` (keyword variants of the voice, text and late-night pages)
> and `/alternatives` (duplicated `/voice-chat-vs-video-chat`) - plus the stale
> hand-kept `/guides/` list, which titled several links after retired posts.
> Titles, descriptions and H1s across the product pages and the 16 localized
> homepages no longer lead with "strangers" / "anonymous"; the Journal's
> editorial articles keep their wording. Fixed ad slots are capped at 3 a page
> (`maxSlotsPerPage` in `public/ads-config.json`).
>
> **October 2026 (3):** `/regions/` is now three hand-written Journal features
> (`scripts/journal/regions/`): South Asia, Europe and the Americas. The hub,
> Asia-Pacific and Middle East & Africa pages were retired; see
> `scripts/data/retired.js` for where they redirect.
>
> **October 2026 (3):** for AdSense review, 18 keyword-variant landing pages
> were retired (`RETIRED_PAGES` in `scripts/data/retired.js`): near-duplicates
> such as `/free-voice-chat` and `/call-random-people`, and pages promising
> features TalkLive does not have (`/random-video-chat`, `/voice-chat-rooms`).
> The affiliate VPN/tutoring blocks were removed from all landing pages.
>
> **October 2026 (2):** the blog is now the TalkLive Journal - ten hand-designed
> articles and the `/languages/` feature, built by `scripts/journal/` (each
> article has its own typography; fonts are self-hosted in `public/fonts/mag/`
> because the CSP blocks Google Fonts). The 17 per-language pages, 25 older
> posts and the remaining five competitor pages were retired. Every retired URL
> and its new home is listed in `scripts/data/retired.js`, which drives both the
> server's 301s and `scripts/migrate-retired-links.js`.
>
> **October 2026:** the 45 country pages, 113 city pages and nine thinner
> "X alternative" pages (Chatspin, Shagle, Camsurf, ChatHub, Azar, Holla,
> Tinychat, Wakie, Free4Talk) were removed after AdSense rejected the site for
> low-value content. Their facts now live in five regional guides under
> `/regions/`, and `server/index.js` 301s every old URL to the page that holds
> its content. The table below predates that change.

| Cluster | URLs | Sitemap |
|---|---|---|
| Homepage, 16 localized homepages, policy pages | 23 | `sitemap-main.xml` |
| Hand-written landing pages + hubs | 49 | `sitemap-pages.xml` |
| 45 country pages + hub | 46 | `sitemap-countries.xml` |
| 113 city pages + hub | 114 | `sitemap-cities.xml` |
| 16 language pages + hub | 17 | `sitemap-languages.xml` |
| 22 blog posts + index | 23 | `sitemap-blog.xml` |

**272 indexable URLs**, up from 76.

`/sitemap.xml` is a **sitemap index** pointing at those six. Search Console
reports indexing coverage per submitted sitemap, so splitting them is what
turns "612 of 700 indexed" into knowing *which cluster* is being dropped.

All seven files are written by `writeSitemaps()` in `scripts/build-seo.js` from
one list of URLs, and a page is assigned to a child by its URL path rather than
by which generator produced it - so the 177 geo pages that ship from disk with
no live generator are classified correctly too. The build then deletes any
`sitemap-*.xml` it did not just write, and `scripts/audit-seo.js` fails if a
child on disk is missing from the index or a child in the index is missing from
disk. That is deliberate: the previous per-cluster sitemaps were hand-maintained,
drifted until they listed URLs that 301'd, and had to be deleted wholesale.
Nothing here is hand-maintained, so it cannot drift the same way.

Only the index is submitted - `robots.txt` points at `/sitemap.xml` alone, and
crawlers discover the six children from it. `server/indexnow.js` follows the
index one level down before submitting, so IndexNow still pushes 272 page URLs
rather than six sitemap URLs.

### On programmatic pages

The country, city and language pages are generated from data, which is the
format Google is most suspicious of - the usual version is one template with a
name swapped in, which is a doorway page. The defence is in `scripts/data/geo.js`:
every entry carries facts true of exactly one place (languages actually spoken,
local timezone and peak hours, cities searched alongside it, a paragraph of
genuine context). No two generated pages share a paragraph of body copy, and
every page would be *wrong* under any other heading. That is the real test.

If you add countries or cities, hold to that standard. A city whose `note` could
be pasted onto another city should not get a page.

---

## Structured data

Every generated page emits one JSON-LD `@graph` with stable `@id`s:

- `#organization` and `#website` - identical on every page, so search engines
  consolidate them into one entity instead of 260 unrelated publisher blocks.
- `#app` - one `WebApplication` for the whole site, not one per page.
- `#primaryimage` - the shared `ImageObject`, referenced by `@id`.
- Per page: `WebPage` (with `speakable`), `BreadcrumbList`, `FAQPage`, `HowTo`.

Breadcrumbs are emitted **twice** - as `BreadcrumbList` and as visible markup -
because structured data describing navigation the user cannot see is the exact
mismatch Google's guidelines warn about.

### Merchant listings: why a free app carried shipping and return fields

> Superseded in October 2026: `#app` is now a `Service` (see "What is on the
> site"), which Google does not treat as a merchant listing, so its offer no
> longer carries the shipping and return fields. The history below explains
> why they were added.

The `#app` node advertises the free tier as an `Offer` at $0. Google reads any
price-bearing offer as a **merchant listing** and validates it against the
Product/Offer rules, so Search Console filed three warnings against a site that
sells nothing:

| Search Console warning | Cause | Fix |
|---|---|---|
| Invalid object type for field `brand` | `brand` fell back to `publisher`, a bare `{"@id": ...}` reference Google declines to resolve across the graph | explicit `{"@type": "Brand", "name": "TalkLive"}` |
| Missing `hasMerchantReturnPolicy` (in `offers`) | never emitted | `MerchantReturnNotPermitted`, linked to `/refund` - nothing is charged for the free tier, so there is nothing to return |
| Missing `shippingDetails` (in `offers`) | never emitted | $0 rate, zero handling and transit days - literally true of a page you open in a browser |

None of those values are invented retail facts; the reasoning per field is in
`scripts/data/commerce.js`, which is the single source for both the builder and
the sweep below. `applicableCountry` / `shippingDestination` reuse the country
codes from `scripts/data/geo.js` - schema.org has no "worldwide" value, so the
served-country list is the honest stand-in and cannot drift.

**The sweep exists because three page sets are orphaned.** `scripts/geo-pages.js`
(177 country/city/language pages), `scripts/pages-extra2.js` and
`scripts/blog-extra2.js` are required by nothing - `npm run build:seo` does not
regenerate their output any more, though the pages ship and Google crawls them.
`scripts/migrate-schema.js` therefore runs as part of `build:seo` and completes
the offer fields in every `public/**/*.html`, filling only what is missing and
rewriting only files that changed. It is idempotent: on a correct site it
reports `0 HTML files`.

### Do not "fix" the orphaned generators by wiring them back in

The obvious next move - `PAGES.concat(require('./geo-pages').GEO_PAGES, ...)` -
looks right and is destructive. It was tried and measured, and the output was
thrown away:

- The renderer that produced the geo pages is **not** the current `pageHtml`.
  Regenerating `countries/india.html` drops it from 32,282 to 25,068 bytes and
  loses 14% of its visible text; city and language pages lose ~18%.
- What disappears is the site furniture, not filler: the **visible breadcrumb
  trail**, the entire **footer link graph** (chat-by-country, chat-by-city, the
  40-odd landing page links, the 17-language switcher) and the city
  cross-links. Losing the visible breadcrumbs while keeping `BreadcrumbList` in
  the JSON-LD creates exactly the markup/no-markup mismatch the section above
  says we emit breadcrumbs twice to avoid, and `audit-seo.js` counts 18,590
  internal links that this would gut across 177 pages.
- The hub entries also write to `public/countries/.html` rather than
  `countries/index.html`, so the slug convention has drifted too.

So the page descriptors in `geo-pages.js` and the HTML on disk are a
generation apart. Reviving them means first bringing `pageHtml` up to the
template those pages were actually built with - a real piece of work with 177
pages of regression surface, not a one-line `concat`. Until someone does that,
the files on disk are the source of truth for the geo cluster and
`migrate-schema.js` is how sitewide schema changes reach them. `pages-extra2.js`
and `blog-extra2.js` are the same situation and were not measured separately.

**This is why sitewide `<head>` changes go in a sweep, not a template.** Editing
the templates in `build-seo.js` reaches only the page sets that file rebuilds -
which excludes all 177 geo pages and the later page/blog batches, i.e. most of
the long tail. `scripts/migrate-pwa.js` is the sweep for the PWA bootstrap
(`public/pwa.js`), which must load everywhere because it captures the `?ref=`
referral code - shared invite links usually land on a city or marketing page,
not on the app - and because installability is judged on whichever page the
visitor is actually on. Like the other `migrate-*` scripts it is idempotent and
runs as part of `build:seo`.

One thing a sweep like this must not do is restamp `lastmod`. Adding a script
tag to 284 pages is not 284 content updates, and telling search engines it was
is exactly the signal a site should not send - so `contentFingerprint()` in
`build-seo.js` strips the `ads.js` and `pwa.js` tags before hashing, the same
way it strips cache-buster query strings.

### Removed: fabricated review ratings

Every landing page previously claimed `aggregateRating: 4.7 from 2,840 ratings`.
No review system ever produced that number. Fabricated review markup violates
Google's structured data policies, risks a manual action against the whole
domain, and gets rich results pulled site-wide. It has been removed from all 37
pages that carried it.

If real ratings are ever collected, they can go back - sourced from real
reviews, displayed on the page, visible to the user. Do not reintroduce them
otherwise.

Search Console lists `aggregateRating` and `review` under **Improve item
appearance** for exactly this reason, and those two warnings are expected to
stay open. They are non-critical suggestions, not errors: the pages remain
valid and eligible without them. The site collects free-text feedback only
(`server/index.js`, the `feedback` socket event) - there is no rating data
anywhere in this codebase to source stars from. Closing those two warnings
means building a review system, not writing numbers into JSON-LD.

### Excluded by 'noindex' tag - intentional

Search Console's page indexing report lists `Excluded by 'noindex' tag`. That is
`/chat` and only `/chat`: it is the app shell, it carries
`<meta name="robots" content="noindex, follow">`, and it is deliberately absent
from `sitemap.xml` (`SITEMAP_EXCLUDE` in `scripts/build-seo.js`, plus the
robots-tag check in `extraSitemapEntries`). It stays crawlable on purpose -
`noindex` only works if Google can fetch the page - and `follow` passes link
equity onward. `scripts/audit-seo.js` fails the build if a sitemap page ever
becomes `noindex`, so a real regression here would be caught rather than
reported by Google. Nothing to fix.

The same header goes on `/call` and `/settings` (`sendAppShell()` in
`server/index.js`). Both are screens inside the single-page app and both serve
`public/index.html` byte for byte, canonical included, so to a crawler they are
the homepage at two more URLs. The 113 city pages under `/cities/` are
`noindex` too, for the reason in `noindexUnsupportedCityPages()`.

### Alternate page with proper canonical tag - the link graph, not the canonicals

Search Console reported 30 pages under `Alternate page with proper canonical
tag` and climbing. No page on the site canonicalizes to a different page, so
the duplicates were not pages at all - they were **query strings on our own
internal links**.

Every CTA was tagged `utm_source` + `utm_medium` + `utm_campaign`, and the
campaign was the linking page's own slug:

```
/?utm_source=seo&utm_medium=landing&utm_campaign=countries/india
/?utm_source=seo&utm_medium=landing&utm_campaign=countries/japan
/chat?utm_source=seo&utm_medium=locale&utm_campaign=home-zh&lang=zh
```

277 pages linking that way produced **1,098 distinct crawlable URLs that all
serve `/` or `/chat`**. Google fetches each one, reads the canonical, discards
it and files it under that heading - four duplicates for every real page on a
272-page site, all of it crawl budget not spent on the pages sitting in
`Discovered - currently not indexed`.

UTM is for inbound links from somewhere else. A site that tags its own internal
links also overwrites the visitor's original acquisition source in any
analytics that reads them, so the tags cost accuracy as well as crawl budget.

What is left is exactly what something reads:

| Parameter | Kept? | Why |
|---|---|---|
| `utm_source` | yes, one constant value per cluster | `server/index.js` counts `acq_seo` / `acq_blog` / `acq_app` from it (`ACQUISITION_SOURCES`). One value per cluster adds one URL, not one per page. |
| `utm_medium`, `utm_campaign`, other `utm_*` | no | Written by the builder, read by nothing. |
| `lang` | no | No client code has ever read it; the app picks its language from the browser and the stored preference. |
| `mode`, `open`, `tab`, `ref`, `v` | yes | Functional. `app.js` opens text chat on `?mode=chat`, `pwa.js` captures `?ref=`. |

That is 1,109 distinct query URLs down to 18, of which 11 are pages.

Three places hold it there:

- `appHref()` in `scripts/build-seo.js` - what the generator emits.
- `scripts/migrate-internal-utm.js` - the sweep, because most page sets ship
  from disk with no live generator (see above). Idempotent; runs in
  `npm run build:seo`.
- `scripts/audit-seo.js` - fails the build if any internal link carries a
  dropped parameter, so the duplicate pile cannot silently regrow.

Existing entries in the report clear on recrawl, which takes weeks; the count
goes up before it goes down as Google works through URLs it already queued.
It will not reach zero and does not need to - `/?utm_source=seo`,
`/?mode=chat`, `/pricing?utm_source=app` and the other functional variants are
duplicates Google is *supposed* to resolve with our canonical, and this status
is informational, not an error. Do not press "Validate fix" on it: validation
fails by design while those functional variants exist.

### Page with redirect - only links to the destination

The seven hand-maintained pages (`/about`, `/pricing`, `/contact`, `/terms`,
`/refund`, `/community-guidelines`, `/landing`) linked "Home" to `/landing`,
which 301s to `/` on the canonical host. They now link `/` (which also serves
the landing page on `LANDING_HOST`). `audit-seo.js` fails if an internal link
points at anything the server redirects: `/landing`, `*.html`,
`*/index.html` or a retired URL. What remains in the report is retired URLs,
the alias domains and `http://`/`www.` variants - redirects working as
intended.

A crawl of the local server (7 October 2026) and of all 313 URLs that ever
appeared in a sitemap or as a page on disk found no 404s and no redirect
chains; the only 404 is `/sitemap-cities.xml`, a removed sitemap, which is the
correct response. If Search Console's single "Not found (404)" URL is not that,
it is an external link to a URL that never existed - open the row to see it.

---

## Accurate `lastmod`

`scripts/seo-lastmod.json` is committed and maps each URL to a hash of its
**source data** plus the date that hash last changed. A build only moves a
page's `lastmod` when its content actually changed.

This matters: previously every deploy stamped all ~700 URLs with the build date,
telling Google the whole site had changed every time. Google's guidance is that
it starts ignoring `lastmod` entirely from sites that do that - and `lastmod` is
the signal that gets a genuinely updated page recrawled quickly.

The hash is taken over the page's source object, not its rendered HTML, because
the rendered HTML embeds the build date and would always differ.

`contentFingerprint()` normalizes away the things a sweep changes without
changing what the page says: the ads/PWA script tags, empty ad slots, `?v=`
cache busters and internal-link tracking parameters. When those rules change,
bump `LEDGER_VERSION` - an entry written by an older version is re-hashed but
**keeps its recorded date**, so a sitewide cleanup never dates 169 pages to the
day someone edited the link markup.

---

## Multilingual

16 localized homepages at `/<code>/`, plus English at `/`. Every member of the
cluster lists the full hreflang set including `x-default`, as Google requires,
and reciprocity is verified by the checks below.

The localized pages are also linked from the footer of every English page, with
`hreflang` on each anchor. Before that they were reachable only through hreflang
annotations and the sitemap - neither of which is a link - so all 16 were
orphans. That is the worst thing you can do to a multilingual setup, because
those pages are exactly the ones with no other discovery path in their market.

**Not done:** translated *landing pages*. Only the homepages are localized. The
honest reason is that machine-translating 260 pages into 16 languages produces
precisely the thin auto-generated content that gets a site demoted, and there is
nobody to review the output. The localized homepages link into the English pages
under a heading, in each language, that says the linked pages are in English.

The right next step is to translate the highest-traffic 5-10 landing pages
properly, per language, prioritised by which markets Search Console shows
impressions in.

---

## Performance

`server/compress.js` Brotli/gzips every text response. Before it existed, Fly
passed bodies through untouched and Express compressed nothing, so every cold
visit transferred everything raw:

| Asset | Was | Now (br) |
|---|---|---|
| `style.css` | 121.8 kB | 26.3 kB |
| `app.js` | 189.0 kB | 48.5 kB |
| homepage HTML | 112.3 kB | 26.9 kB |
| a landing page | ~24 kB | ~8 kB |
| `sitemap.xml` | 37.6 kB | 1.0 kB |

Implemented on Node's built-in `zlib` rather than the `compression` package: no
new dependency on a repo that deploys via `npm ci`, and `compression` still
cannot do Brotli, which beats gzip by another 15-20% on HTML and CSS. Compressed
static bodies are cached by ETag so a repeat hit costs a map lookup.

`loading.js` also no longer runs on the ~260 server-rendered pages as a
render-blocking script painting an opaque full-viewport curtain. Those pages
arrive fully rendered with one stylesheet - there is no flash to hide, so the
curtain could only ever delay the paint it was covering. It now loads with
`defer` and `data-mode="nav-only"` there, keeping the click-to-navigate feedback.
The app shells at `/` and `/chat` are unchanged; they build their UI in
JavaScript and genuinely need it.

Measured on a landing page: **CLS 0**, single render-blocking resource
(`seo.css`, which is the one you want).

---

## Verification

Run the server locally and check, before any deploy that touches SEO:

```sh
npm run build:seo
node server/index.js            # then, against it:
```

- **Broken links / orphans** - crawl from `/` and compare against files on disk.
  Current state: 0 broken, 0 orphans across 268 pages.
- **Canonicals** - every page self-canonical except `/landing`, which
  deliberately canonicalises to `/` (it is an alternate rendering of the
  homepage served on `LANDING_HOST`).
- **hreflang reciprocity** - if A lists B, B must list A.
- **Sitemap parity** - every indexable page in exactly one sitemap, and no
  `noindex` page in any of them. `/chat` is `noindex` and correctly excluded.
- **SERP budgets** - titles ≤ 60 chars, descriptions 70-160, both unique.
  Hand-written pages set short versions in `scripts/data/serp.js`;
  `audit-seo.js` enforces the limits on every sitemap page.
- **Accessibility** - skip link, one `h1`, no heading-level jumps, `<main>`
  landmark, accessible names on all links and buttons, no duplicate ids.
- **JSON-LD** - all blocks must parse. Paste a page into
  <https://validator.schema.org/> and Google's Rich Results Test.

---

## Still needs a human with credentials

These cannot be done from the repo. Roughly in order of value.

### 1. Search Console + Bing Webmaster Tools

Add all three domains as properties. Submit `https://talklive.app/sitemap.xml`.
Bing Webmaster Tools can import directly from Search Console.

Then watch the per-sitemap coverage: the country and city clusters are the ones
worth monitoring, because if Google decides they are thin it will show up there
first as "Crawled - currently not indexed".

### 2. `sameAs` - social profiles (done)

TalkLive's real profiles - Instagram, Facebook, X, TikTok, YouTube and
Pinterest - live in `scripts/data/social.js`. That file feeds the
Organization `sameAs` in every generator, `llms.txt`, and
`scripts/migrate-social.js`, the sweep that adds a "Follow TalkLive" row to
every page footer and `twitter:site` to every page. The hand-maintained
`index.html`, `about.html` and `contact.html` carry the same list in their
JSON-LD, and the sweep also sets the full `sameAs` list - the six profiles plus
the Crunchbase listing - on every TalkLive Organization node on every page,
nested ones included. `contentFingerprint()` ignores the row, the tag and `sameAs`, so the
change did not restamp `lastmod`. Add a new account to `social.js` only once
it really exists and belongs to TalkLive.

### 3. Google Business Profile - not applicable, and that is the right answer

GBP requires either a physical storefront customers visit or a defined
service area where staff travel to customers. TalkLive is a global digital
product with neither. Creating a profile with an address that is not a real
place of business is a policy violation and gets the listing suspended.

The genuine equivalents for a product like this are already built: a strong
`Organization` entity with a stable `@id`, and geographic relevance through the
country and city pages rather than through a map pin. If a registered business
address ever exists and customers can visit it, revisit this - otherwise the
correct action is to not create one.

### 4. Backlinks

Nothing in this repo affects off-site authority, and it is the largest remaining
lever. `marketing/LAUNCH-PLAN.md` and `marketing/POST-KIT.md` cover the
channels. The pages most likely to earn links on merit are the researched ones -
`/blog/what-happened-to-omegle`, `/voice-chat-vs-video-chat`,
`/blog/how-random-matchmaking-works`, `/blog/science-of-talking-to-strangers` -
rather than the commercial landing pages.

### 5. Real ratings

If you want rating stars in results, collect actual reviews. See the removal
note above; do not shortcut this.

---

## IndexNow

`server/indexnow.js` pushes every sitemap URL to Bing, Yandex, Seznam and Naver
about a minute after boot, so every deploy re-submits automatically. Manual run:
`npm run seo:ping`.

It follows the sitemap **index** one level down into the child sitemaps. Reading
`/sitemap.xml` alone would submit six sitemap URLs and zero pages - a silent
no-op. If you change the sitemap structure, check this still resolves to page
URLs.
