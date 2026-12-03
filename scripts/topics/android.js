'use strict';
// /android: "Screen off, still talking". The page for TalkLive's Android app:
// what it does that a browser tab cannot, every permission it asks for (and
// the ones it never asks for), where to get it safely, and web vs app.
// Facts come from android-native/ (AndroidManifest.xml, FEATURES.md) and
// mobile/PLAY-LISTING.md; keep them in step when the app changes.
// Night-blue lock screen with a live-call notification in the hero; Bricolage
// Grotesque for display, DM Sans to read.
const SITE = 'https://talklive.app';
const PLAY = 'https://play.google.com/store/apps/details?id=app.talklive';

const PLAY_LOGO = '<svg viewBox="0 0 24 26" aria-hidden="true"><path fill="#00d7fe" d="M1.1.6C.8.9.6 1.4.6 2v22c0 .6.2 1.1.5 1.4l.1.1L13.5 13.2v-.3L1.2.5z"/><path fill="#ffce00" d="m17.6 17.3-4.1-4.1v-.3l4.1-4.1.1.1 4.9 2.8c1.4.8 1.4 2.1 0 2.9l-4.9 2.8z"/><path fill="#ff3a44" d="M17.7 17.3 13.5 13 1.1 25.4c.5.5 1.2.5 2.1.1l14.5-8.2"/><path fill="#00f076" d="M17.7 8.7 3.2.5C2.3 0 1.6.1 1.1.6L13.5 13z"/></svg>';

// The Play button. Until Google Play publishes the app, public/pwa.js opens the
// "coming soon" card instead and later swaps "Coming soon on" for "Get it on".
function playButton(medium) {
  return `<a class="an-play" href="${PLAY}&amp;utm_source=website&amp;utm_medium=${medium}&amp;utm_campaign=android" data-play-medium="${medium}" target="_blank" rel="noopener">${PLAY_LOGO}<span><small>Coming soon on</small><b>Google Play</b></span></a>`;
}

module.exports = {
  slug: 'android',
  answers: [
    { q: 'Is there a TalkLive app?', a: 'Yes, for Android. TalkLive for Android comes from Google Play only, listed as "TalkLive: Talk to Strangers" (package app.talklive). It is free and needs Android 8.0 or later. On iPhone and computers, TalkLive runs in the browser at talklive.app.' },
  ],
  name: 'Android app',
  date: '2026-12-03',
  about: { '@id': `${SITE}/android#app` },
  extraLd: [
    {
      '@type': 'MobileApplication', '@id': `${SITE}/android#app`, name: 'TalkLive: Talk to Strangers', alternateName: 'TalkLive',
      operatingSystem: 'Android 8.0 or later', applicationCategory: 'SocialNetworkingApplication',
      installUrl: PLAY, url: `${SITE}/android`, inLanguage: ['en', 'es', 'hi', 'ar', 'ur', 'bn', 'pt', 'id', 'fr', 'de', 'it', 'ru', 'tr', 'fa', 'ja', 'ko', 'zh'],
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      publisher: { '@id': `${SITE}/#organization` },
      description: 'Random one-to-one voice calls and text chats with adults worldwide. No sign-up, no camera, no phone number.',
    },
  ],
  title: 'TalkLive for Android - Voice Chat App With No Camera | TalkLive',
  description: 'TalkLive for Android: free random voice calls and text chats that keep going with the screen off. Every permission explained, how to install it safely, and web vs app.',
  keywords: 'talklive app, talklive android, talk to strangers app, random voice call app, voice chat app android, talklive apk',
  h1: 'TalkLive for Android',
  theme: '#0b1430',
  preload: ['bricolage-grotesque-latin-700-normal', 'dm-sans-latin-400-normal'],
  css: `
:root{--night:#0b1430;--night2:#131f45;--mist:#f3f5fb;--ink:#101629;--line:#d9deec;--lime:#7cf29c;--sky:#5ab4ff;--amber:#ffc24b;--mast:#f3f5fb}
body{font-family:"DM Sans",system-ui,sans-serif;background:var(--mist);color:var(--ink)}
.c-bar{background:var(--night);color:var(--mast);max-width:none}
.an-hero{background:radial-gradient(120% 90% at 80% 10%,#1d3270 0,var(--night) 60%);color:#eef2ff;padding:46px 20px 64px;overflow:hidden}
.an-hero-in{max-width:1140px;margin:0 auto;display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:44px;align-items:center}
.an-hero h1{font:700 clamp(46px,7.4vw,96px)/.92 "Bricolage Grotesque",sans-serif;letter-spacing:-.045em;margin:0 0 18px}
.an-hero h1 span{color:var(--lime)}
.an-dek{font-size:19.5px;line-height:1.6;color:#c4cdea;margin:0 0 26px;max-width:620px}
.an-row{display:flex;flex-wrap:wrap;gap:14px;align-items:center}
.an-play{display:inline-flex;align-items:center;gap:12px;padding:12px 22px 12px 18px;border-radius:14px;background:#000;color:#fff;text-decoration:none;border:1px solid #3a4569;min-height:56px;box-sizing:border-box}
.an-play svg{width:26px;height:28px;flex:none}
.an-play span{display:flex;flex-direction:column;line-height:1.1}
.an-play small{font-size:11.5px;letter-spacing:.04em;text-transform:uppercase;color:#c9cfdf}
.an-play b{font:700 21px/1.1 "Bricolage Grotesque",sans-serif;letter-spacing:-.01em}
.an-play:hover{border-color:var(--lime)}
.an-web{color:#c4cdea;font-size:15.5px}
.an-web a{color:#fff}
.an-phone{justify-self:center;width:min(300px,78vw);aspect-ratio:9/18.5;border-radius:42px;background:#05080f;border:10px solid #1f2a4d;box-shadow:0 40px 90px -30px rgba(0,0,0,.8),inset 0 0 0 1px #33406b;padding:46px 14px 18px;box-sizing:border-box;position:relative;display:flex;flex-direction:column;gap:12px}
.an-phone::before{content:"";position:absolute;top:14px;left:50%;width:70px;height:18px;border-radius:12px;background:#111a33;transform:translateX(-50%)}
.an-clock{text-align:center;font:700 58px/1 "Bricolage Grotesque",sans-serif;color:#e9eeff;letter-spacing:-.03em}
.an-date{text-align:center;color:#8f9bc4;font-size:13.5px;margin-top:-6px}
.an-note{background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.12);border-radius:18px;padding:12px 14px;color:#e8ecfb;font-size:13.5px;line-height:1.4}
.an-note b{display:flex;align-items:center;gap:7px;font-size:12px;color:#aeb8dc;font-weight:500;margin-bottom:4px}
.an-note b i{width:16px;height:16px;border-radius:5px;background:linear-gradient(135deg,#2a6fe8,#00d7fe);display:inline-block}
.an-note strong{display:block;font-size:15px;color:#fff}
.an-live{display:inline-flex;align-items:center;gap:6px;color:var(--lime);font-weight:500}
.an-live::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--lime);animation:anPulse 1.6s ease-in-out infinite}
@keyframes anPulse{50%{opacity:.25}}
.an-btns{display:flex;gap:8px;margin-top:8px}
.an-btns span{flex:1;text-align:center;padding:7px 0;border-radius:10px;background:rgba(255,255,255,.1);font-size:12.5px}
.an-btns span:last-child{background:#d8424a;color:#fff}
.an-main{max-width:980px;margin:0 auto;padding:10px 20px 0}
.an-sec{padding:46px 0;border-bottom:1px solid var(--line)}
.an-sec h2{font:700 clamp(30px,4vw,46px)/1.04 "Bricolage Grotesque",sans-serif;letter-spacing:-.035em;margin:0 0 14px}
.an-sec p{font-size:18px;line-height:1.7;margin:0 0 1em}
.an-sec a{color:#2457c5}
.an-kicker{font:700 13px/1 "DM Sans",sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#5b6aa0;margin:0 0 12px}
.an-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin:18px 0 0}
.an-card{background:#fff;border:1px solid var(--line);border-radius:18px;padding:20px}
.an-card h3{font:700 20px/1.2 "Bricolage Grotesque",sans-serif;letter-spacing:-.02em;margin:0 0 8px}
.an-card p{font-size:16px;line-height:1.6;margin:0}
.an-perm{width:100%;border-collapse:collapse;margin:16px 0 8px;font-size:16px;background:#fff;border:1px solid var(--line);border-radius:14px;overflow:hidden}
.an-perm th,.an-perm td{text-align:left;padding:13px 14px;border-bottom:1px solid var(--line);vertical-align:top;line-height:1.5}
.an-perm th{background:#e9edf8;font-weight:500;font-size:14px;letter-spacing:.02em}
.an-perm td:first-child{font-weight:500;width:34%}
.an-never{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 6px;padding:0;list-style:none}
.an-never li{padding:8px 14px;border-radius:999px;background:#fff;border:1px dashed #b8c1dc;font-size:15px;text-decoration:line-through;text-decoration-color:#d8424a;text-decoration-thickness:2px}
.an-warn{background:#fff6e0;border:1px solid #f0d58e;border-left:8px solid var(--amber);border-radius:12px;padding:16px 18px;margin:16px 0}
.an-warn p{margin:0;font-size:17px}
.an-vs{width:100%;border-collapse:collapse;margin:16px 0 0;font-size:16px;background:#fff;border:1px solid var(--line)}
.an-vs th,.an-vs td{padding:12px 14px;border-bottom:1px solid var(--line);text-align:left;line-height:1.45;vertical-align:top}
.an-vs thead th{background:var(--night);color:#fff;font-weight:500}
.an-vs td:first-child{font-weight:500}
.an-steps{counter-reset:s;list-style:none;padding:0;margin:14px 0 0;display:grid;gap:10px}
.an-steps li{counter-increment:s;display:grid;grid-template-columns:44px 1fr;gap:12px;align-items:start;font-size:17px;line-height:1.6}
.an-steps li::before{content:counter(s);display:grid;place-items:center;width:44px;height:44px;border-radius:50%;background:var(--night);color:var(--lime);font:700 18px/1 "Bricolage Grotesque",sans-serif}
.c-faq{max-width:980px;margin:0 auto;padding:44px 20px 0}
.c-faq h2{font:700 38px/1 "Bricolage Grotesque",sans-serif;letter-spacing:-.03em;margin:0 0 14px}
.c-faq summary{font:500 17.5px/1.4 "DM Sans",sans-serif}
.c-faq p{font-size:16.5px;line-height:1.65}
.an-end{background:var(--night);color:#eef2ff;margin-top:60px;padding:56px 20px;text-align:center}
.an-end h2{font:700 clamp(34px,5.6vw,66px)/.98 "Bricolage Grotesque",sans-serif;letter-spacing:-.04em;margin:0 0 14px}
.an-end p{color:#c4cdea;font-size:18px;margin:0 auto 24px;max-width:560px}
.an-end .an-row,.an-end .c-ctas{justify-content:center}
.an-end .c-ctas{margin-top:18px}
@media (max-width:860px){.an-hero-in{grid-template-columns:1fr}.an-phone{width:min(260px,70vw)}.an-grid{grid-template-columns:1fr}.an-perm td:first-child{width:40%}}
@media (max-width:560px){.an-perm,.an-vs{font-size:14.5px}.an-perm th,.an-perm td,.an-vs th,.an-vs td{padding:10px}}
@media (prefers-reduced-motion:reduce){.an-live::before{animation:none}}
`,
  faq: [
    { q: 'Is the TalkLive app free?', a: 'Yes. Calls, text chats and friends are free in the app, as on the website. TalkLive is supported by ads; the optional TalkLive Plus subscription adds filters and extras and removes ads.' },
    { q: 'Is there a TalkLive app for iPhone?', a: 'Not yet. On iPhone, open talklive.app in Safari: calls and chats work the same. Use Share > Add to Home Screen for an app-like icon.' },
    { q: 'Which Android version do I need?', a: 'Android 8.0 (Oreo) or later, a working microphone and an internet connection. Wi-Fi or mobile data both work.' },
    { q: 'Does the TalkLive app use my camera?', a: 'No. The app does not request camera permission at all, so it cannot turn your camera on. Calls are audio only.' },
    { q: 'Does the app need my phone number?', a: 'No. You can start talking without an account. An account is optional, needs only an email address or Google sign-in, and is only for keeping friends and chats.' },
    { q: 'Where can I download the TalkLive APK?', a: 'Only from Google Play. TalkLive does not publish APK files anywhere else, and "mod" or "Plus unlocked" APKs on other sites are not made by TalkLive. Plus purchases are checked by the TalkLive server through Google Play, so a modified app cannot unlock them.' },
    { q: 'Can I use my website account in the app?', a: 'Yes. Sign in with the same email or Google account and your friends, chats and streak are there. If you are signed in on two devices, a banner lets you choose which one to use.' },
    { q: 'Why is there a notification while I am on a call?', a: 'Android requires a visible notification whenever an app keeps using the microphone in the background. It is what lets the call continue with the screen off, and it disappears when you hang up.' },
    { q: 'How do I delete my account from the app?', a: 'Open Profile, choose Delete account and confirm with your password (or type DELETE if you use Google sign-in). It removes your account, friends, chats, streak and passport for good. You can also do it at talklive.app/delete-account.' },
  ],
  body: (c) => `<main id="story">
<section class="an-hero">
  <div class="an-hero-in">
    <div>
      <h1>TalkLive for <span>Android</span></h1>
      <p class="an-dek">The same one-tap voice calls and text chats as talklive.app, in an app that keeps a call going when the screen turns off, rings when a friend calls, and never asks for your camera.</p>
      <div class="an-row">${playButton('android_hero')}<span class="an-web">Or <a href="/?talk=1&amp;utm_source=seo" rel="nofollow">talk in your browser now</a></span></div>
    </div>
    <div class="an-phone" aria-hidden="true">
      <div class="an-clock">23:41</div>
      <div class="an-date">Thursday</div>
      <div class="an-note"><b><i></i>TalkLive · now</b><strong>On a TalkLive call</strong><span class="an-live">Live · 12:08</span><div class="an-btns"><span>Mute</span><span>Hang up</span></div></div>
      <div class="an-note"><b><i></i>TalkLive · 2m</b><strong>Amara sent you a message</strong>Same time tomorrow? Bring the playlist.</div>
    </div>
  </div>
</section>

<div class="an-main">
  <section class="an-sec">
    <p class="an-kicker">Why an app at all</p>
    <h2>What the app does that a browser tab cannot</h2>
    <p>TalkLive started in the browser, and it still works there on any phone or computer. But a web page on Android lives on borrowed time: lock the screen or switch to another app and Android may pause the tab, and a call in progress can drop with it. The app was built for the things a tab cannot promise.</p>
    <div class="an-grid">
      <div class="an-card"><h3>Calls that survive the lock screen</h3><p>A live call runs in an Android foreground service, shown as the "On a TalkLive call" notification. Lock the phone, open your messages, and the call keeps going until one of you hangs up.</p></div>
      <div class="an-card"><h3>Friends can reach you</h3><p>Calls from friends ring and messages pop up as notifications while TalkLive is in the background. "Keep running in background" in Settings keeps that working after you swipe the app away.</p></div>
      <div class="an-card"><h3>TalkLive Plus lives here</h3><p>Plus (gender and wider country filters, every avatar, cover and theme, see who liked you, no ads) is sold only in the Android app, through Google Play Billing.</p></div>
      <div class="an-card"><h3>Links open in the app</h3><p>Once it is installed, talklive.app links (including friend invites) open straight in the app. Long-press the icon for Voice call or Text chat shortcuts.</p></div>
      <div class="an-card"><h3>Your language, per app</h3><p>Seventeen languages, from Hindi, Urdu and Bengali to Arabic, Indonesian and Turkish. On Android 13 and later you can give TalkLive its own language without changing the phone's.</p></div>
      <div class="an-card"><h3>Headsets just work</h3><p>Wired and Bluetooth headsets are picked up during calls, with a speaker toggle on the call screen for hands-free.</p></div>
    </div>
  </section>

  <section class="an-sec">
    <p class="an-kicker">Read before you tap Allow</p>
    <h2>Every permission, and why it is there</h2>
    <p>A voice app has to ask for some access. Here is the full list from the app's manifest, in plain words. Android asks you before the sensitive ones are used, and you can turn them off later in Settings &gt; Apps &gt; TalkLive.</p>
    <table class="an-perm">
      <thead><tr><th scope="col">Permission</th><th scope="col">What TalkLive uses it for</th></tr></thead>
      <tbody>
        <tr><td>Microphone</td><td>Voice calls and voice messages to friends. Asked the first time you tap Talk. Calls are never recorded.</td></tr>
        <tr><td>Notifications</td><td>Calls and messages from friends, missed-call alerts. Android 13 and later ask first; everything else works without it.</td></tr>
        <tr><td>Microphone in a foreground service</td><td>Keeps a live call going with the screen off. Only while you are on a call, always with a visible notification.</td></tr>
        <tr><td>Background messaging service</td><td>Only if you switch on "Keep running in background": holds the connection so friends' calls still reach you.</td></tr>
        <tr><td>Run at startup</td><td>Restarts that optional background connection after a reboot or an update. Does nothing if the setting is off.</td></tr>
        <tr><td>Nearby devices (Bluetooth)</td><td>Sends call audio to a Bluetooth headset.</td></tr>
        <tr><td>Internet, network state, audio settings, vibration, keep awake</td><td>Connecting calls, switching between earpiece and speaker, and ringing for incoming calls.</td></tr>
      </tbody>
    </table>
    <p>And the access TalkLive never asks for:</p>
    <ul class="an-never"><li>Camera</li><li>Location</li><li>Contacts</li><li>Phone calls and call logs</li><li>SMS</li><li>Photos and files</li></ul>
    <p>The country shown to the people you meet comes from your network, not from GPS, and it is only the country. More on what is kept and for how long is in the <a href="/privacy">privacy policy</a>.</p>
  </section>

  <section class="an-sec">
    <p class="an-kicker">Searching for an APK?</p>
    <h2>Get it from Google Play, and only there</h2>
    <div class="an-warn"><p>TalkLive does not publish APK files. A "TalkLive APK", "mod" or "Plus unlocked" download on a mirror site is not from us, and a modified app can carry malware with whatever access you grant it.</p></div>
    <p>There is nothing to gain from one either. Plus is checked by the TalkLive server against Google Play for every account, so a patched app cannot switch it on, and the app updates itself from Play with every fix. The real listing is "TalkLive: Talk to Strangers" by TalkLive, package name <code>app.talklive</code>, and every link on this site goes to it.</p>
    <ol class="an-steps">
      <li>Tap the Google Play button on this page from your Android phone, or search Play for "TalkLive".</li>
      <li>Check the developer is TalkLive and install. TalkLive is for adults 18 and over.</li>
      <li>Open it and tap Talk or Chat. No account needed; sign in later only if you want to keep friends.</li>
    </ol>
  </section>

  <section class="an-sec">
    <p class="an-kicker">Web or app</p>
    <h2>Which one should you use?</h2>
    <p>Both connect you to the same people: the website and the app share one matching pool, so nobody is split between them. Use whichever fits the moment.</p>
    <table class="an-vs">
      <thead><tr><th scope="col"></th><th scope="col">talklive.app (browser)</th><th scope="col">Android app</th></tr></thead>
      <tbody>
        <tr><td>Install</td><td>Nothing to install</td><td>From Google Play</td></tr>
        <tr><td>Works on</td><td>Android, iPhone, Windows, Mac, Linux</td><td>Android 8.0 and later</td></tr>
        <tr><td>Screen off during a call</td><td>The call may drop</td><td>The call keeps going</td></tr>
        <tr><td>Friend calls in the background</td><td>If your browser allows notifications</td><td>Rings like a call</td></tr>
        <tr><td>TalkLive Plus</td><td>Not sold on the web</td><td>Yes, through Google Play</td></tr>
        <tr><td>Camera</td><td>Never used</td><td>No camera permission</td></tr>
        <tr><td>Account</td><td colspan="2">Optional, and the same account works on both</td></tr>
      </tbody>
    </table>
  </section>
</div>

${c.faq('Questions about the app')}
<section class="an-end">
  <h2>Screen off. Still talking.</h2>
  <p>Get the app for calls that last, or start one right here in your browser.</p>
  <div class="an-row">${playButton('android_footer')}</div>
  ${c.ctas('Talk in the browser', 'Text chat instead')}
</section>
</main>`,
};
