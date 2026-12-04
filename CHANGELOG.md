# Changelog

## 2026-12-03 (second release) — Acquisition push

- **Homepage retargeted to "random call"**, the query it held near position
  4 in India for months and lost in the November core update (now about 15):
  new title, description and hero line. `/late-night-chat` retitled for
  "midnight chat"; the Russian and Arabic homepages retitled to the native
  queries that grew.
- **Google Play pill**: once the app is live, Android browsers without it
  installed see the homepage's one-line "What's new" link become "TalkLive is
  on Google Play: get the app", in their language, attributed `home_pill`.
  Same size, no popup.
- **First-visit activation counters** (`fv_on_*` / `fv_off_*`): Talk and Chat
  taps, mic explainer cancels, microphone refusals, partner heard, 30-second
  talks. **Return-visit counters** (`return_visit`, `return_1d`, `return_7d`,
  `return_30d`, `return_older`). The Monday digest shows both.
- **Passport story picture**: on phones the passport is shared as a
  1080x1920 image (country count and flags only) with the link; counted as
  `passport_share_picture`.
- **Traffic report**: query x page, query x country, page x country and query
  x device cuts for baseline, surge and post-update windows; the workflow
  runs the dispatched branch's script.
- Docs: `docs/distribution-kit-2026-12.md`; growth plan section 7 with the
  7/30/90-day plan.

## 2026-12-03 — Android launch switch, /android, growth monitor

- **Play launch switch** (`server/app-status.js`, `GET /app-status`): the
  server checks the Google Play listing (US, IN, PK stores) every 20 minutes;
  when it goes live every Play link on the site stops opening the "coming
  soon" card and goes to the store, with no deploy, and the owner is emailed.
  `APP_LIVE=1` / `APP_LIVE=0` override it.
- **Install attribution**: Play links carry `utm_source=website`,
  `utm_medium=<button>`, `utm_campaign=<page>` and a matching `referrer`, so
  Play Console shows which page and button earned an install. New funnel
  counters `play_click`, `play_soon_open`, `app_notify_signup`.
- The "coming soon" card moved to `public/app-soon.js`, loaded on the first
  tap: initial JavaScript on every page is about 1 KB (gzip) smaller.
- The Plus popup links to Google Play once the app is live.
- **Invite in one tap**: Invite / Share buttons open the phone's share sheet
  directly, with the user's referral link (the code is requested on
  pointerdown, and the sheet waits up to a second for it). The old card needed
  a second tap, and from 19 Nov to 2 Dec not one of ~100 people who saw it
  shared. Browsers without a share sheet still get the card, now titled
  "Bring more people online" instead of "Enjoyed that call?", opaque, and
  clear of the phone tab bar.
- **`/android`**: the app's own page (what it adds over the browser, every
  permission and the ones it never asks for, install only from Google Play,
  web vs app). Linked from the homepage and every guide; llms.txt lists it.
- **Growth monitor** (`server/growth-monitor.js`): a daily email when a key
  number falls 35% or more below its 7-day median, and a Monday digest
  (week over week, sources, countries, Android funnel, Search Console). Set
  `GROWTH_EMAIL` (else `ALERT_EMAIL`, else `OWNER_EMAIL`).
- Baselines, diagnosis, launch kit and localized Play listings:
  `docs/growth-engine-2026-12.md`.

## 2026-11-29 — Community, translation, threads, one site header and footer

- **Community forum** at `/community` (`server/community.js`, `public/community.*`):
  topics by category (help, bugs, ideas, general), replies with threads,
  "Solved" by the author, verified accounts only. Dashboard **Community** tab
  answers as TalkLive and pins, closes, hides or deletes.
- **Chat translation** (`server/translate.js`, `public/translate.js`,
  `android-native/.../chat/Translator.kt`): every incoming message gets
  "Translate to <device language>", plus an auto-translate switch, in the text
  chat, in-call chat and friend chats (web and Android),
  via Google's free public translate endpoint (no key, no cost).
- **Comment threads**: anyone verified can reply to a comment; replies sit under
  it and start with "@Name" (owner replies too). Web, Android and dashboard.
- **Delete for me** on any message (web and Android): gone from your copy for
  good, the other person keeps it (`friend-message-hide`).
- **Dashboard**: Posts tab redesigned (compact cards, long posts folded,
  threaded comments, "needs reply" markers); new **Subscribers** tab lists
  email sign-ups and sends one email to all of them (e.g. "the app is live"),
  once per address, resumable, with a signed one-click unsubscribe.
- **Website**: one header menu and one footer on every page (Home, About,
  Privacy, Contact, Terms, Pricing; grey social icons) via
  `scripts/migrate-chrome.js`; Shop removed; the sidebar Plus card is now a
  "Get the app" card (Plus is sold only in the app); games are back in the
  text chat menu with an in-chat "Play a game" card; About rewritten as the
  founder's story with a founder `Person` in the schema.
- **Android**: About TalkLive screen (story, journey, social links), grey social
  icon row in Profile, new orbit/scanner searching animation in text chat.

## 2026-11-23 — TalkLive Plus avatars, story replies, games with friends

- **Premium avatars** (`public/premium-avatars.js`, `public/premium-art.js`,
  `android-native/tools/gen-premium.js`): the 21 offered faces are redrawn as
  detailed, lit portraits on their own scenes, each with its own idle loop, plus
  10 new ones (axolotl, snow leopard, red panda, chameleon, kitsune, crystal
  golem, forest spirit, aviator, neon DJ, desert nomad). One scene format drives
  the website (inline SVG + CSS, paused off-screen, still under reduced motion)
  and Android (VectorDrawable + AnimatedVectorDrawable; still on low-memory
  phones). All 31 are **Plus only**; the free set is the classic owl, penguin,
  koala, bear, wolf, chef, cowboy, doctor, scientist and viking. Locked faces
  open a live preview with "Unlock with Plus".
- **Stories**: like (heart, or double tap), quick reactions and replies, which
  arrive in the author's inbox with a tile of the story; swipe up on your own
  story for viewers (likes first, with reactions).
- **Games with friends** from their chat thread, no call needed (`friend-game`).
- **Reports keep the pair apart for 7 days** in random matching, across
  unblocks and new profiles on the same device or account.
- Android: news and Home's latest post retry until they load; a friend leaving a
  random chat continues in their inbox thread instead of a stranger being dealt.

## 2026-11-22 — Auto-bans for major offenses, and a case file for every warning and ban

- **Major offenses climb their own ladder** (`server/automod.js`): a threat or
  "go kill yourself" typed in a call chat, said on a voice call (the speaker's
  own device reports what it heard) or sent as a voice message is a **warning**,
  then a **7-day**, **30-day** and **1-year** ban (strikes count for 90 days; the
  same incident within 10 minutes is one strike). An AI-confirmed severe
  violation on a report is a 30-day ban at once. Someone already warned who is
  reported for something serious (abuse, harassment, nudity, hate, underage,
  scam) by 5 different authentic people within 48 hours gets the 7-day ban.
  Spam / fake-profile / "other" reports still never ban. Sexual talk where
  someone said they are under 18 still only goes to your review queue (the
  sender may be the minor). Dry run first (nothing sent, logged as would-have),
  and `majorBans` switches the ladder off in Safety → Auto-mod → Rules.
- **Cases** (Safety → Cases, `server/case-files.js`): every warning and ban,
  automatic or yours, keeps a frozen case file: the rule that fired and why,
  the words that triggered it, the conversation (call lines marked), the
  reports, what was sent or the ban's reach, and the appeal thread. Answer an
  appeal, lift a ban, withdraw a warning, warn, ban or add a private note from
  the case itself. The list filters by automatic / yours / active bans /
  appealed / dry run and counts appeals waiting.
- Cases are capped at 500 and trimmed (24 lines each) to keep the store small;
  real bans are dropped last. The dashboard's 60 s GET cache skips `/api/cases`.
- Tests: `npm run test:major` (ladder, dry run, critical, report cluster,
  case files, caps; and an end-to-end threat → warning → ban → appeal → lift).

## 2026-11-16 — Phone UI pass (web)

- **Panels are full screens on a phone.** Friends, History, Filters and
  Settings used to stop 51px short of the left edge. They now take the whole
  width and change with a short rise and fade.
- **The tab bar follows what is open.** It used to say "Home" under every
  panel. Tapping a tab while another panel is open now switches straight to it
  (one tap, not two). Settings counts as More.
- **Home is one column.** The two actions, the support banner, Today's
  question and the cards under the avatars were 296, 253 and 340px wide; they
  now all run gutter to gutter. Today's question lost its dashed outline.
- **Dialogs are bottom sheets on a phone** when they have nothing to type
  (Before You Start, Shop, the avatar picker, confirmations). A dialog with a
  text field stays centred so the keyboard does not cover it. All dialogs fade
  and rise in; reduced-motion turns this off.
- The Filters header sat 14px lower than the other panels' headers; fixed.
- Home page JS budget raised 254 -> 255 KB gzipped for the tab-bar logic
  (about 0.3 KB).
- Removed 222 CSS rules that no page or script uses (`style.css`, `chat.css`,
  `games.css`). Home CSS went from 98.8 to 96.3 KB gzipped with the new styles
  included. Computed styles were compared before and after across 64 app
  states (phone and desktop, dark and light): no differences.

## 2026-11-16 — Voice check v2, fairer matching, safety and messaging (web + server + Android 3.10.0 (129))

**Voice check v2**
- The phone (or browser) sends voice features, not audio. The server makes an
  estimate with a trained model (`server/voice-model.json`) and uses it for the
  Men/Women filter. It is an estimate, not proof.
- Retry, appeal and a review queue for people the check gets wrong. A daily
  call limit applies. After a gender-filtered match you can tap "Not who I
  filtered for"; it is feedback, not a report.
- Can be turned off with `FEATURE_FLAGS='{"voiceCheck":false}'`.

**Matchmaking**
- Fair waiting (longer waits rank higher), memory of recent partners so you do
  not get the same person again at once, and a real wait estimate.
- A gender filter is never dropped silently. If nobody matches, you see a wait
  line and a "Match with anyone" button.
- A call can resume after a short connection loss.
- WebRTC tuning: Opus settings, adaptive bitrate, ICE restart, faster setup.
  A warning is logged when `TURN_URLS` has no TCP/TLS entry.

**Moderation and security**
- A ban follows the account, the device (cookie and Android id, hashed) and the
  IPv6 /64. The dashboard has a bans view.
- Rate limits for feedback, client errors, reports, blocks, rename, typing and
  ICE. Push endpoints are checked against an allowlist. A race in Play token
  handling is fixed.
- Disguised links and addresses are folded before the link filter; disguised
  social links are allowed like plain ones. New spam signals: the same long
  text sent again, link-first identities, friend-request and voice-note spraying.
- Blocks cannot be detected by the blocked person; they are hidden from
  who-liked-you and hearts are cleared.

**Banned screen and appeals**
- Banned people can still sign in. They see only a banned screen with Appeal,
  Delete account and Sign out (web and Android, 17 languages). Appeals appear
  in the dashboard.

**Messaging**
- Friend chat loads history a page at a time, catches up after a reconnect,
  shows delivered ticks, and unread markers follow their message.

**Plus**
- Price anchors ("was ...") come from the server and are honest. One shared
  upgrade-moment policy on web and Android. Entitlement sync: expiry timers,
  filter drop on expiry, a guest purchase moves to the account.
- Shop modal on the web: removed an empty, disabled buy button (it never had
  a label or an action). The only buy button is the link to the Android app.

**Docs**
- `docs/web-payments-2026-11.md`: research on taking payments on the web
  (non-Stripe options, Google Play rules). Nothing is built.

## 2026-11-15 — Sharing socials is allowed (web + Android)

People can now share their social media accounts and move to other apps.
- **Allowed:** handles ("my insta is @name"), asking for someone's Instagram,
  Snapchat, TikTok and so on, moving to WhatsApp / Telegram / Snapchat /
  Discord, phone numbers, and links to those sites' profiles (Instagram,
  WhatsApp `wa.me`, Telegram `t.me`, Snapchat, TikTok, Facebook, X, Threads,
  YouTube, LinkedIn, Discord, Reddit, Pinterest, Twitch and a few more). This
  applies to stranger chat and to messages between friends, on the website and
  in the Android app (the server decides, so the installed app changes at once).
- **Still blocked:** links to any other website (phishing and scam risk),
  OnlyFans, look-alike hosts and redirects dressed up as social links
  (`instagram.com.evil.ru`, `l.instagram.com/?u=...`, `instagram.com@evil.com`),
  money requests, and the same pitch copy-pasted to many strangers.
- **No more warnings** from auto-mod for swapping socials or moving to another
  app; the AI review prompt, dashboard text, Community Guidelines and Terms say
  the same. Links to other websites keep their one-warning-per-12-hours rule.
- One shared allowlist, `public/social-links.js`, is used by the server and both
  web chats, so every place agrees on what counts as a social link.
- Messages: the blocked-link text now says it is *other websites* that are
  blocked; the "stay in touch" tip no longer steers people away from sharing and
  reminds them to share only with people they trust (17 languages, web and app).
- Tests: `test-link-filter`, `test-guard-policy`, new `test-social-sharing`
  (real server, two chatters), and a real-browser check on `/chat`.

## 2026-11-11 — Speed, storage and reliability pass (web + Android 3.9.6)

**Website and server**
- Repeat visits: a page the browser already has is answered with `304`
  instead of being sent whole again (home was 44 KB every visit).
- `?v=` stamps are now a hash of the file: `npm run stamp` writes them,
  `npm test` and the site build check them. Hand-typed stamps had left some
  files (`owner-warning.js?v=1`, `rate-prompt.js?v=1`) cached for a year
  whatever changed, and linked the same file under two stamps on `/` and `/chat`.
- Socket.IO client is served from a stamped URL (fetched once; it was
  revalidated and recompressed on every page load). `/chat` connects by
  WebSocket first.
- Connect/disconnect bursts send the online count and people list once,
  not once per arrival to every socket.
- A phone reconnecting on a new network no longer waits 1.2 s on a ping to
  its dead old connection. TURN credentials renew in the background.
- Home: less layout shift for first-time visitors (0.055 -> 0.029 measured
  with the support banner on, ~0.008 without), no forced reflow during parse.
- Sign-in form and the Friends/History/Settings panels use the site typeface
  (40+ controls were falling back to the system font).

**Android**
- Tapping a message or friend-request notification opens that chat / the
  requests list (it opened Home).
- "Seen" is no longer sent for messages that arrive while the app is in the
  background with a chat open.
- A shortcut launch no longer starts a second call after rotating the phone;
  sign-in and a minimised call survive rotation.
- Saved account signs back in even when the server answers before the first
  screen exists.
- Networks that block WebSockets: long-polls are no longer cut at 10 s.
  App start no longer restarts its own connection attempt.
- In calls: audio analysis no longer shifts a 1024-sample buffer per sample
  and stops when the visualiser is not shown; tilt sensor pauses in the
  background; no per-frame gradient allocations; the relay-credential refresh
  loop ends when a search is refused.
- Plus page, onboarding background and Home orb animate without recomposing
  the screen each frame; full-screen blur removed from onboarding.
- Chat no longer jumps to the bottom while reading older messages.
- Storage: image cache capped at 48 MB (default allowed 250 MB), voice-note
  cache at 20 MB; voice notes load off the main thread.
- Launch animation hands over ~260 ms sooner.
- `./gradlew assembleRelease -PabiSplit` builds one APK per chip: 16.3 MB
  (arm64) / 11.3 MB (32-bit) instead of 22.9 MB. The workflow uploads them
  as `talklive-native-release-apks` on manual runs.

## 2026-11-01 — New-feature usage, fixes from production errors

- **Owner dashboard → New features** (`/owner#features`): people with a
  streak (2+/3+/7+ days, alive now, best ever), passport stamps (5+/10+/25+
  countries, top countries), hearts, and every new feature's uses all-time,
  last 7 days and per day. Numbers cover everything since launch.
- Distinct people are now counted per feature (hearts, mutual hearts, undo
  skip, DM edits). Hearts already saved in "Who liked you" are counted from
  the first boot.
- **Call reactions**: only the four real reactions are passed to the
  partner, max 12 per 5 s. Any string of any size used to be relayed.
- **Old phones**: the dots-and-boxes game no longer crashes where canvas
  `roundRect` is missing (Safari < 16, Chrome < 99), and the name rules
  script loads on browsers without `\p{...}` regex support (the server still
  enforces the rules there).
- Passport share: a refused clipboard no longer throws an uncaught error.

## 2026-11-01 — Help & Support

- **No floating chat bubble** on any page or screen size.
- **Help & Support** (menu, Settings, drawer) now opens a help centre:
  29 answers in 7 topics (getting started, calls and sound, account,
  friends and messages, safety, Plus and billing, notifications), with
  search. **Chat with Support** comes last, under "Still need help?".
  The Contact page's "Chat with us now" still goes straight to chat.
- An unread reply from Support shows as a red dot on Help & Support, and a
  banner at the top of the help centre.

## 2026-10-31 — follow-up

### Done
- **IDENTITY_SECRET pinned** in Fly, copied from the value the server
  already stored (never a new one), via the new one-click workflow
  `Pin identity secret`. It checked that the running app uses the same value.
  The server now logs a loud warning at boot if the two ever differ.
- **Identity tokens are revocable** (AUDIT M6). Tokens carry a per-identity
  version; existing tokens are version 0 and stay valid. A password change
  or reset rotates the account's identity: old tokens are refused, the
  device that made the change gets the new one, other devices get it by
  signing in. Tested in `test-auth-sessions.js`.
- **Mobile performance:** homepage Lighthouse (mobile) **57 → 96**,
  `/random-voice-chat` 100; accessibility, best practices and SEO 100.
  Layout shift fixed by reserving the streak strip's space; Google tags now
  load on first interaction or 3.5 s after load. GA may miss visitors who
  leave within ~3.5 s without touching the page; TalkLive's own `/events`
  count still has them.
- **ESLint** added (`npm run lint`, runs in CI): 0 errors.
- **README** corrected (unlimited friends, Stripe, current referral reward,
  test commands).
- **TURN:** GitHub's scheduled production TURN health check passes. It can't
  be tested from the cloud sandbox, which blocks relay ports.
- `inspect-store-files.js` now reports each part's size, to plan the
  database split.

### Still open
- **Database split** (AUDIT M5): needs the size breakdown from production
  first, then a staged migration. Not started; see the reply in chat.
- **Stripe live checkout** needs a real card; only the owner can do it.
- `test-push-alerts` failed once in a full run and passed on two re-runs
  (timing flake).

## 2026-10-31 — audit and fix pass

Full findings, with file:line references, are in [AUDIT.md](AUDIT.md).

### Fixed

**Payments (Stripe)**
- Out-of-order webhooks no longer cost subscribers their Plus. A late
  `checkout.session.completed` used to cut a paid month down to one day;
  cancelling an **old** subscription revoked the **current** one; a webhook
  could revoke or downgrade a manual/referral grant. `billing.nextPremium`
  now never shortens an active expiry, skips events older than the last one
  applied, skips revokes for a different subscription, leaves non-Stripe
  grants alone, and skips repeated event ids. (C2)
- The webhook writes the grant to the store before answering 200, so a
  crash or deploy inside the 15 s save window cannot lose a payment. (H1)

**Auth**
- Session tokens are stored as SHA-256 hashes, not raw. Old raw entries are
  re-keyed on first use, so nobody is signed out. (H2)
- Changing or resetting a password now signs out the account's other
  **connected** devices too, not only the stored tokens. (H3)
- Unknown usernames take the same scrypt time as a wrong password, so login
  timing no longer reveals which usernames exist. (L2)

**Security**
- Dependencies: `npm audit fix` (critical `proxy-addr`, high
  `socket.io-parser` memory exhaustion, `engine.io`, `body-parser`,
  `brace-expansion`) and `nodemailer` 9 → 10. 14 advisories → 9 (see
  "Remaining"). (C1)
- WebRTC signalling relays only the SDP/ICE fields, not the sender's whole
  object. (M2)
- `/events` is rate limited. (M3)
- Country codes are validated before going into a flag image URL. (L1)

**Calls**
- A dropped call retries immediately when the network type changes
  (Wi-Fi ↔ mobile data), not only on `online`. (M4)

**UI**
- The Chat Support bubble no longer covers the friend chat's Send and
  voice-message buttons on desktop. (H5)

### Improved

- `npm test` runs all 47 suites; `npm run test:critical` runs auth,
  payments, friends, messaging and signalling. CI now runs the critical set
  on every branch and PR (none of these ran in CI before). (H4)
- New tests: webhook ordering (11 unit cases + an end-to-end webhook run
  against a real server), `test-auth-sessions.js` (hashed storage, legacy
  re-keying, live sign-out, logout, re-login), signal field whitelist.
- `test-client-ip` fixed (it signed up without the email code, so 8 checks
  failed falsely). (M1)

### Verification

- `npm test`: 47/47 suites pass. Browser suites (`npm run test:social-ui`,
  real Chromium with fake mic): 4/4 pass.
- CI steps run locally: `build:seo`, `build:min`, compression/age tests,
  `audit:seo`, `check:bundle` all pass. `node --check` clean on every file.
  No linter or type checker is configured in this repo.
- Manual flows were exercised through the socket and browser suites, not by
  hand: sign-up (with email code), login, password change/reset, profile and
  nickname edit, add / accept / decline / cancel / remove / block / unblock
  friend, DMs (offline queue, delivery, receipts, de-dupe), voice notes,
  matchmaking and signalling, Stripe webhook. **Not tested:** a real 1-to-1
  call between two devices and a live Stripe Checkout (both need real
  hardware/keys).

### Remaining (not changed, with reasons)

- **Whole-document store** (25 MB JSONB rewritten every 15 s) is the main
  performance risk. Splitting it into tables is a production data migration,
  too big and risky for this pass. Start with analytics days and transcripts. (M5)
- **Identity token never rotates.** A leaked token gives permanent access to
  that identity's friends/DMs. Fixing it needs a versioned token and a client
  migration; a bad rotation orphans users (see comments in `server/index.js`). (M6)
- **A Stripe refund/dispute revoke is skipped** if a referral reward was the
  last thing to touch the grant (source becomes `referral`). The grant still
  lapses at its expiry. Low impact; worth a dedicated rule if refunds matter.
- **npm audit, 9 left (8 moderate, 1 high):** the high is `ip-address` inside
  `geoip-lite` (its HTML-emitting methods are not used here); that chain's fix is a breaking downgrade.
  Also `qs` pinned by Express 4, `uuid` via `google-auth-library`. None reachable
  in a way that matters here; revisit on upstream releases.
- **Lighthouse 90+ / full UI pass** needs real-device measurement. The
  existing bundle budget passes.
- **Avatar upload with compression:** not applicable, avatars are presets.
- **DM pagination:** threads are capped at 200 messages and sent whole; fine
  at that cap.
- `README.md` still says free accounts are capped at 5 friends and that
  upgrades go to Patreon; the code has unlimited friends and Stripe.
- `npm run build:seo` rewrites a few pages' `lastmod`/word counts on every
  run (generator drift, existed before this pass); left out of these commits.

### Deploy notes

- **No new env vars. No schema migration.** Session re-keying happens lazily
  in the existing store document; rolling back only signs out sessions
  already re-keyed (they sign in again).
- **Node 20+** required (`engines` bumped; Docker and CI already use 20).
- Make sure `STRIPE_WEBHOOK_SECRET` is set wherever Stripe is enabled
  (unchanged requirement).
