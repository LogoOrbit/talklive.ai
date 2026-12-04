# Growth engine, December 2026

What the numbers say, what shipped, the Android launch plan, and how growth is
measured from here. Figures marked **verified** come from production analytics
(`store.data.analytics.days`, via `traffic-report.yml`) and Google Search
Console, pulled 2026-12-03. Anything else is marked as an assumption.

## 1. Baseline

| Per day | Oct 28 - Nov 1 | Nov 25 - Dec 2 | Change |
|---|---|---|---|
| Unique visitors | 2,107 | 1,409 | -33% |
| Matches | 4,969 | 2,001 | -60% |
| Chat messages | 13,705 | 5,643 | -59% |
| Peak online | 40 | 36 | -10% |
| India page views | 641 | 338 | -47% |
| Google clicks (GSC, Nov 1-11 vs Nov 25 - Dec 1) | 1,355 | 562 | -59% |
| Google impressions (same windows) | 12,629 | 4,961 | -61% |
| Installed web app launches (`utm_source=pwa`) | ~200 | ~30 | -85% |

Arrivals per day now (verified): Direct 710, Google 390, ChatGPT 205, Bing
146, DuckDuckGo 34, Yandex 17.

Referral loop (verified, Nov 19 - Dec 2): invite card shown ~7 times a day,
share sheet opened 0 times, referral sign-ups 0. Quality calls: 524 a day.

Read the numbers with two cautions (verified):

- **Matches on Nov 2-10 were inflated by automated clients.** Searches hit
  57,000-101,000 a day and the `bot_search` counter starts on Nov 9; that is
  why the clean baseline above is Oct 28 - Nov 1.
- **Page views are inflated by automated page loads** (11,805 views from 1,688
  unique visitors on Nov 17). Use unique visitors and matches as the KPIs; the
  weekly digest leads with them.

## 2. Diagnosis

Verified:

- Google impressions fell by about 60% from Nov 12, inside Google's November
  2026 core update (Nov 10-24). Brand queries held; non-brand homepage
  queries fell back. No site change lines up with the date (git history).
  The deeper cut in section 7.1 shows this was mostly the end of a
  three-week surge, not a fall below the September-October baseline.
- The loss is concentrated in India, the densest market: Google-dependent,
  heavy users, peak hours 13:00-18:00 UTC. Matches fell twice as fast as
  visitors because each lost Indian visitor made more matches than average.
- Peak concurrency held up (36-40), so matching still works at peak.
- Installed web-app launches decayed from ~200 to ~30 a day: the installed
  base churns and fewer new visitors install.

Assumptions:

- Core-update losses usually come back, if at all, at a later core update.
  Site quality work now counts then; nothing restores it in days.
- The fastest lever for India is the Android app: India is overwhelmingly
  Android, and Play search does not depend on Google web rankings.

## 3. Shipped in this release

| Change | Where | Why |
|---|---|---|
| Play launch auto-switch: the server checks the Play listing (US, IN, PK) every 20 min; on launch every Play link stops opening the "coming soon" card and goes to the store, with no deploy. Owner gets an email. `APP_LIVE=1/0` overrides. | `server/app-status.js`, `GET /app-status`, `public/pwa.js` | Launch day costs nothing and cannot be forgotten |
| Install attribution on every Play link: `utm_source=website`, `utm_medium=<button>`, `utm_campaign=<page>`, plus `referrer` for the Install Referrer API | `public/pwa.js` | Play Console shows which page and button earned each install |
| Funnel counters `play_click`, `play_soon_open`, `app_notify_signup` | `server/index.js` (GROWTH_EVENTS), `public/pwa.js` | Measures website-to-Android conversion |
| Plus popup links to Google Play once the app is live (waitlist before) | `public/plus-app-popup.js` | Plus is only sold in the app |
| Invite in one tap: Invite / Share buttons open the share sheet directly with the referral link; the card remains only where there is no share sheet | `public/app.js` (`shareInvite`), `public/style.css` | The referral loop was dead: share prompt ~7 a day, 0 share-sheet opens in 14 days (verified), because the card asked for a second tap |
| `/android`: the app's own page (what it adds over the browser, every permission and the ones it never asks for, install only from Play, web vs app, FAQ) | `scripts/topics/android.js`, linked from the homepage and every guide | Captures "talklive app / apk", "voice chat app no camera"; the trust page Play reviewers and AI assistants can cite |
| llms.txt: Android facts, Plus sold only in the app | `scripts/build-seo.js` | AI answers (ChatGPT already sends ~205 visitors a day) |
| Growth monitor: daily drop alert (35%+ below the 7-day median on visitors, matches, messages, accounts, peak, Google, Bing, ChatGPT) and a Monday digest (week over week, sources, countries, Android funnel, Search Console) | `server/growth-monitor.js` | The core update would have been flagged on day two |

Previously on `main` (commit d57b403): the four competitor guides (OmeTV,
Chatroulette, Monkey, Emerald Chat) back online, web manifest
`related_applications`, descriptive Play title.

Assessed and deliberately not done:

- **Retired pages** `/video-chat`, `/free-calls`, `/pakistani-chat` stay
  retired: their searches want video or phone calls TalkLive does not offer,
  or duplicate a country guide.
- **Noindexing zero-impression Journal articles**: they are on-topic
  (conversation skills) and sourced; the evidence that pruning them helps is
  weak. Re-check in eight weeks with Search Console's page indexing report.

## 4. Android launch kit (launch: 9 December 2026)

Launch day, in order:

1. Release to production on Play. The site flips within 20 minutes (set
   `APP_LIVE=1` on the server to flip at once). Check `GET /app-status`.
2. Play Console > Store presence: add the localized titles and short
   descriptions below. For full descriptions use Play's built-in translation
   for the same languages and have a native speaker skim them.
3. `/owner` > Subscribers: send one campaign to the app launch list
   (`notify:app`). Subject: "TalkLive is on Google Play". Body: what the app
   adds (calls with the screen off, friends' calls ring, Plus), one button.
4. Update copy that still says "coming soon": the homepage FAQ answer and its
   JSON-LD ("an Android app is coming soon to Google Play"),
   `mobile/PLAY-LISTING.md`.
5. Official accounts (Instagram, X, TikTok, YouTube): one 15-second screen
   recording, "Screen off. Still talking.", linking to `/android`.
6. Listings: AlternativeTo (as an alternative to Omegle, OmeTV, Chatroulette,
   Monkey and Emerald Chat; list web and Android), Product Hunt (Tuesday to
   Thursday, 00:01 PT). Do **not** upload to APK mirror sites: `/android`
   tells people to install only from Play, and Plus is verified through Play.
7. Reddit and communities: genuine participation only, as in
   `docs/OFFSITE-SEO-PLAN.md` section 3.

Next Android release (recommended, not built here): ask for a Play rating with
the In-App Review API after a call the user rated well (the "Rate the call"
card). Ratings count and average weigh heavily in Play search; Google
throttles the prompt, and it must never be tied to a reward.

### Localized store listing (title max 30, short description max 80; lengths checked)

| Locale | Title | Short description |
|---|---|---|
| ar | TalkLive: دردشة صوتية مع غرباء | مكالمات صوتية ودردشة عشوائية مع أشخاص حقيقيين حول العالم. بلا تسجيل ولا كاميرا. |
| hi-IN | TalkLive: अजनबियों से बात करें | दुनिया भर के असली लोगों से रैंडम वॉइस कॉल और चैट। न साइन-अप, न कैमरा। |
| ur | TalkLive: اجنبیوں سے بات کریں | دنیا بھر کے حقیقی لوگوں سے رینڈم وائس کال اور چیٹ۔ نہ سائن اپ، نہ کیمرا۔ |
| bn-BD | TalkLive: অচেনাদের সাথে কথা | বিশ্বজুড়ে আসল মানুষের সাথে র‍্যান্ডম ভয়েস কল ও চ্যাট। সাইন-আপ বা ক্যামেরা নেই। |
| id | TalkLive: Ngobrol Orang Asing | Telepon suara dan chat acak dengan orang asli sedunia. Tanpa daftar dan kamera. |
| es-419 | TalkLive: Habla con extraños | Llamadas de voz y chat al azar con gente real del mundo. Sin registro ni cámara. |
| pt-BR | TalkLive: Fale com estranhos | Chamadas de voz e chat aleatório com pessoas reais. Sem cadastro e sem câmera. |
| tr | TalkLive: Yabancılarla Konuş | Dünyadan gerçek insanlarla rastgele sesli arama ve sohbet. Kayıt ve kamera yok. |
| ru | TalkLive: Чат с незнакомцами | Случайные голосовые звонки и чат с реальными людьми. Без регистрации и камеры. |
| fr-FR | TalkLive: Parle à des inconnus | Appels vocaux et chat au hasard avec de vraies personnes. Sans compte ni caméra. |
| de-DE | TalkLive: Mit Fremden reden | Zufällige Sprachanrufe und Chats mit echten Menschen. Ohne Konto, ohne Kamera. |

Priority (assumption): Arabic, Indonesian, Spanish, Portuguese, Turkish and
Russian first, because phones in those markets mostly run in the local
language; Indian phones mostly run in English, so en-IN keeps the English
listing and Hindi, Urdu and Bengali are second.

## 5. Measuring growth

Where to look:

- **Monday email** (`server/growth-monitor.js`): unique visitors, matches,
  messages, new accounts, peak online, sources, countries, Android funnel,
  Search Console week over week. Sent to `GROWTH_EMAIL`, else `ALERT_EMAIL`,
  else `OWNER_EMAIL`; set one of them on the server or it only logs.
- **Daily alert**: any of those numbers 35% or more below its 7-day median.
- **Play Console** > Statistics > Store listing acquisition, broken down by
  UTM campaign (= the website page) and medium (= the button).
- **Search Console**: non-brand impressions on the homepage and country
  guides, as the next core update rolls out.

Targets, four weeks after launch (assumptions to revisit with real data):

| Metric | Now | Target |
|---|---|---|
| Unique visitors per day (web + app) | 1,409 | 2,100 (late-October level) |
| Matches per day | 2,001 | 5,000 |
| Peak online | 36 | 50 |
| Bing + ChatGPT arrivals per day | ~350 | 450 |
| Play installs per week | 0 | track the first full week, then +10% a week |

## 6. Blockers and owner actions

- Semrush, Similarweb and Ahrefs connectors failed to connect (proxy), so
  competitor keyword volumes and backlink profiles are not verified; the
  competitor guides rely on public information and our own Search Console.
- Play Console is not reachable from here: localized listings, the release
  and the In-App Review release need the owner.
- Set `GROWTH_EMAIL` (or `ALERT_EMAIL`) on the Hetzner server to receive the
  digest and alerts.
- Posting, Product Hunt and AlternativeTo need the owner's accounts.

## 7. Acquisition push (2026-12-03, second release)

### 7.1 What the deep Search Console cut showed (verified)

| Google clicks per day | Sep 26 - Oct 20 (baseline) | Oct 24 - Nov 10 (surge) | Nov 19 - Dec 2 (now) |
|---|---|---|---|
| Non-brand | 83 | 480 | 127 |
| Brand ("talklive") | 122 | 231 | 242 |

- For three weeks Google tested the homepage for broad queries, then
  stopped. Non-brand clicks are now 53% above the September-October
  baseline and brand clicks have doubled and held. Unique visitors in
  mid-October (about 1,350-1,600 a day) match today's 1,409, so "recovering
  2,100" means getting back to the surge level, not repairing a penalty.
- Real losses: **"random call"** (homepage near position 4 for months, now
  about 15; ~20 clicks a day before the surge, 48 during it) and the retired
  pages (~65-75 clicks a day, but on video and phone-call searches TalkLive
  does not serve; they stay retired).
- The competitor guides never carried weight (at most 56 impressions a day
  combined): no new competitor pages.
- Google preannounced a December core update on Nov 24. Its rollout is the
  next chance for the homepage's broad queries.

### 7.2 Shipped

| Change | Where | Why |
|---|---|---|
| Homepage retargeted to "random call": title, description, hero line | `public/index.html`, `public/i18n.js`, `scripts/data/serp.js` | The biggest real loss (above) |
| `/late-night-chat` retitled for "midnight chat"; `/ru/` and `/ar/` retitled to the native queries that grew | `scripts/data/serp.js`, `scripts/locales.js` | Rising queries the pages were not titled for |
| Google Play pill on the homepage for Android browsers without the app (once the app is live), in 17 languages, attributed `home_pill` | `public/pwa.js` | Same size as the link it replaces: no popup, no layout shift |
| First-visit activation counters: Talk and Chat taps, mic explainer cancels, mic refusals, partner heard, 30-second talks | `public/app.js`, `server/index.js`, `server/growth-monitor.js` | Answers "why do visitors leave without a conversation?" step by step |
| Return-visit counters: returning browsers per day and the gap since their last visit | same | There was no retention number at all |
| Passport shared as a 1080x1920 story picture (count and flags only) | `public/engage.js` | A share that looks good on a story or WhatsApp status carries the link further |
| Traffic report: query x page, query x country, page x country, query x device for any windows | `scripts/traffic-report.js` | The cut that produced 7.1 |
| Distribution kit: listing copy, 12 roundup pitches, founder post, video and creator concepts | `docs/distribution-kit-2026-12.md` | Needs the owner's accounts and go-ahead |

### 7.3 Keywords and markets

| Target | Page or listing | Markets |
|---|---|---|
| random call, random call to stranger, free random call | Homepage; Play en-IN title "TalkLive: Random Call & Chat" | India, Pakistan, Bangladesh |
| talk to strangers, voice chat without camera | Play (all locales), roundups, AlternativeTo | Global |
| midnight chat, late night chat | `/late-night-chat` | US, UK, India |
| Russian: anonymous voice chat, chat with strangers | `/ru/`, Play ru | Russia and Russian speakers |
| Arabic: free random voice calls | `/ar/`, Play ar | Egypt, Saudi Arabia, Morocco, Algeria, Iraq |

Deliberately not targeted: "girls" queries (they promise something an
anonymous one-to-one chat cannot honestly offer) and video-call queries.

India first, in practice (verified unless marked): Indian phones and
searches mostly run in English, and Hinglish or Devanagari queries are
negligible in Search Console, so India is won in English, on Google Play,
at evening peak (13:00-18:00 UTC). Hindi and Urdu speakers understand each
other by voice, so India and Pakistan share one pool at peak (assumption,
from language). Localized homepages are thin next to the English site;
adding native FAQ answers from each language's own queries is a 30-day item.

### 7.4 Expected impact (assumptions, not measured)

| Change | Expected | Confidence |
|---|---|---|
| Homepage "random call" | +10-40 Google clicks a day if it returns to the top 5 | Low-medium: the update may have demoted the page, not the words |
| Midnight chat, `/ru/`, `/ar/` | +10-30 a day combined | Low-medium |
| Roundups (12 pitches) | 3-5 inclusions, 5-30 visits a day each | Low-medium |
| AlternativeTo, Microsoft Store | 10-30 a day combined | Low-medium |
| Product Hunt, founder posts | A few hundred to 1,500 visits once | Medium |
| Play pill, passport picture | Retention and word of mouth, read from `play_click` (`home_pill`) and `passport_share_picture` | Unknown |
| Google Play | The largest upside and the largest unknown | - |

Measured so far: nothing; this deploys on Dec 3. First full week: the
Monday digest of Dec 14 (Dec 7-13, launch week included).

Honest arithmetic: the web levers add perhaps 100-250 visitors a day within
30 days. 2,100 needs the Play launch or a good December core update; 5,000
and beyond need Google Play to become the main channel.

### 7.5 Plan

**7 days (to Dec 10)**

- Done: this release (Dec 3).
- Owner: Play release on Dec 9 with the localized listings (en-IN title
  above) and the launch-day steps in section 4; AlternativeTo; Microsoft
  Store account; roundup pitches once the Play link works.
- Read the Dec 7 digest: first activation and return-visit numbers.
- Targets: unique visitors hold at 1,400+ a day; first `home_pill` Play taps
  on Dec 9; first-week installs recorded as the Play baseline.

**30 days (to Jan 2)**

- Unique visitors (web) 2,100 a day; matches 3,500 a day; peak online 50.
- Fix the largest first-visit drop the counters show (Talk taps, mic
  explainer, mic refusals or the wait for a partner): "Heard a partner" up
  20% relative.
- Android release with the In-App Review prompt; 100+ Play ratings.
- Product Hunt; 3+ roundup inclusions; founder posts.
- Native FAQ answers on `/ru/`, `/ar/`, `/id/`, `/tr/`.
- Homepage back in the top 5 for "random call" in India (Search Console).

**90 days (to Mar 3)**

- Unique visitors (web and app) 5,000 a day; matches 10,000; peak online 100.
- Play: top 10 in India for "random call" and "talk to strangers" (Play
  Console search terms).
- Return visits: a rising share of unique visitors, week over week.
- 10,000 and then 50,000 a day are only reachable if Play installs grow
  10%+ week over week through February; if they do not, re-plan then.

### 7.6 Owner approvals needed

1. Play release and localized listings, including en-IN.
2. Sending the 12 roundup pitches (`docs/distribution-kit-2026-12.md` section 3).
3. AlternativeTo, Microsoft Store and Product Hunt (your accounts).
4. Founder posts and answers from your own accounts.
5. Creator outreach; any paid deal.
6. Launch-day email to the `notify:app` list and the site post.
