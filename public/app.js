// Prefer a real WebSocket (falling back to polling only if it can't be
// established) so we never get stuck on HTTP long-polling, which is subject to
// per-host connection limits and breaks late joiners past a handful of
// concurrent clients. Reconnection is enabled so a dropped socket retries.
// How deep history was when this page loaded, so leaving back to /chat can
// skip every entry this page added (Settings, the Back-button guard).
const ARRIVAL_HISTORY_LENGTH = history.length;
const socket = io({
  transports: ['websocket', 'polling'],
  upgrade: true,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 800,
  reconnectionDelayMax: 5000,
});
window.tlSocket = socket;
// Bot check script: fetched only if the server asks for it.
socket.on('captcha-required', () => { if (window.tlCaptcha) return window.tlCaptcha(); const s = document.createElement('script'); s.src = '/captcha.js?v=61e543dea4'; s.onload = () => window.tlCaptcha(); document.head.appendChild(s); });

// --- DOM refs ---
const orb = document.getElementById('orb');
const orbRings = document.querySelectorAll('#orb .orb-ring');
const statusText = document.getElementById('statusText');
const subText = document.getElementById('subText');
const errorText = document.getElementById('errorText');
const setupErrorText = document.getElementById('setupErrorText');
const visitorCountEl = document.getElementById('visitorCount');
const brandLiveEl = document.getElementById('brandLive');
const remoteAudio = document.getElementById('remoteAudio');
const brandDot = document.getElementById('brandDot');

const setupPanel = document.getElementById('setupPanel');
const startBtn = document.getElementById('startBtn');
const startChatBtn = document.getElementById('startChatBtn');
const shareTalkLiveBtn = document.getElementById('shareTalkLiveBtn');
const callPanel = document.getElementById('callPanel');
const stageEl = document.getElementById('main');
const chatPanel = document.getElementById('chatPanel');
const chatOverlay = document.getElementById('chatOverlay');
const closeChatBtn = document.getElementById('closeChatBtn');

const filtersBtn = document.getElementById('filtersBtn');
const filtersPanel = document.getElementById('filtersPanel');
const filtersOverlay = document.getElementById('filtersOverlay');
const closeFiltersBtn = document.getElementById('closeFiltersBtn');

const termsModal = document.getElementById('termsModal');
const closeTermsBtn = document.getElementById('closeTermsBtn');
const openTermsLink = document.getElementById('openTermsLink');

const genderGroup = document.getElementById('genderGroup');
const prefGenderGroup = document.getElementById('prefGenderGroup');
const interestTagsEl = document.getElementById('interestTags');
const interestInput = document.getElementById('interestInput');
const autoCallCheckbox = document.getElementById('autoCallCheckbox');
const connectFlash = document.getElementById('connectFlash');

const includeCountrySearch = document.getElementById('includeCountrySearch');
const includeCountryResults = document.getElementById('includeCountryResults');
const includeCountryChips = document.getElementById('includeCountryChips');
const excludeCountrySearch = document.getElementById('excludeCountrySearch');
const excludeCountryResults = document.getElementById('excludeCountryResults');
const excludeCountryChips = document.getElementById('excludeCountryChips');
const saveFiltersBtn = document.getElementById('saveFiltersBtn');
const clearFiltersBtn = document.getElementById('clearFiltersBtn');

const partnerCard = document.getElementById('partnerCard');
const partnerName = document.getElementById('partnerName');
const partnerMeta = document.getElementById('partnerMeta');
const partnerLocalTime = document.getElementById('partnerLocalTime');
const partnerInterests = document.getElementById('partnerInterests');

const muteBtn = document.getElementById('muteBtn');
const muteIcon = document.getElementById('muteIcon');
const muteSlash = document.getElementById('muteSlash');
const chatToggleBtn = document.getElementById('chatToggleBtn');
const reportBtn = document.getElementById('reportBtn');
const addFriendBtn = document.getElementById('addFriendBtn');
const gameBtn = document.getElementById('gameBtn');
const callMainBtn = document.getElementById('callMainBtn');
const callMainLabel = document.getElementById('callMainLabel');
const autoCallRow = document.getElementById('autoCallRow');
const reassureLine = document.getElementById('reassureLine');
const searchTicker = document.getElementById('searchTicker');
const searchTickerText = document.getElementById('searchTickerText');
const qualityIndicator = document.getElementById('qualityIndicator');
const qualityLabel = document.getElementById('qualityLabel');

const chatMessages = document.getElementById('chatMessages');
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');
const chatSendBtn = document.getElementById('chatSendBtn');

const connectionIndicator = document.getElementById('connectionIndicator');
const connectionDot = document.getElementById('connectionDot');
const connectionLabel = document.getElementById('connectionLabel');
const callTimerEl = document.getElementById('orbTimer');
const orbEmojiFlash = document.getElementById('orbEmojiFlash');
const sharedInterestNote = document.getElementById('sharedInterestNote');
const reactionBar = document.getElementById('reactionBar');
const reactionOverlay = document.getElementById('reactionOverlay');

const chatBadge = document.getElementById('chatBadge');
const typingIndicator = document.getElementById('typingIndicator');

// Every partner search declares which pool it joins. The main app is voice
// only now - text chat lives on its own dedicated page at /chat.
// A call started from a /play game page (?deck=wyr&q=12, see the deep-link
// block at the bottom): searches carry the deck, and the first one the
// question that was on the page's card, so the call opens on it.
let playIntent = null;
function findPartnerPayload() {
  // The animal rides along with the search itself, so switching it between two
  // calls takes effect on the very next match without waiting for a
  // re-register round trip.
  const out = { mode: 'talk', animal: myAnimal };
  if (playIntent) {
    out.deck = playIntent.deck;
    if (playIntent.q) { out.q = playIntent.q; playIntent.q = 0; }
  }
  return out;
}

// Every search goes through here so one watchdog can tell an acknowledged
// search from a lost one. The server answers 'find-partner' with 'waiting' (or
// 'matched') straight away, so a search with no answer means the request never
// took effect - a socket that reconnected under a new id, a registration that
// had not landed yet - and the UI would otherwise spin forever.
let searchAcked = false;
function emitFindPartner() {
  searchAcked = false;
  // Looking for the next person: whoever dropped is no longer the news.
  if (typeof hidePeerGone === 'function') hidePeerGone();
  // Fetch fresh TURN credentials while we wait, so the call that follows never
  // waits on the network for them (a no-op while the cached list is fresh).
  try { refreshIceConfigIfStale(); } catch (_) { /* the call refetches if it must */ }
  socket.emit('find-partner', findPartnerPayload());
  gaEvent('search_start');
}
function markSearchAcked() {
  searchAcked = true;
}
const historyBtn = document.getElementById('historyBtn');
// Lite mode for weak hardware: fewer decorative effects, same features.
try {
  const conn = navigator.connection || {};
  if ((navigator.deviceMemory && navigator.deviceMemory <= 2) ||
      (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2) ||
      conn.saveData === true ||
      /(^|-)2g$/.test(conn.effectiveType || '')) {
    document.documentElement.classList.add('perf-lite');
  }
} catch (e) {}

// Shadow under the sticky header only once the page has actually scrolled.
(() => {
  const nav = document.querySelector('.topbar');
  if (!nav) return;
  let stuck = false;
  const onScroll = () => {
    const s = window.scrollY > 4;
    if (s !== stuck) { stuck = s; nav.classList.toggle('is-stuck', s); }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  // Not called synchronously: reading scrollY while app.js is still being
  // evaluated forces a full style + layout of the page mid-parse.
  requestAnimationFrame(onScroll);
})();

// Call history. Same button in the header rail, but it opens the same
// right-hand side panel every other list in the app uses. It used to be a
// floating dropdown, which needed its own outside-click handling and its own
// mobile repositioning, and gave the app two shapes for "a list of people".
const historyPanel = document.getElementById('historyPanel');
const historyOverlay = document.getElementById('historyOverlay');
const closeHistoryBtn = document.getElementById('closeHistoryBtn');
const historyList = document.getElementById('historyList');

const friendsBtn = document.getElementById('friendsBtn');
const friendsMsgBadge = document.getElementById('friendsMsgBadge');
const friendsDropdown = document.getElementById('friendsDropdown');
const friendsOverlay = document.getElementById('friendsOverlay');
const closeFriendsBtn = document.getElementById('closeFriendsBtn');
const friendsList = document.getElementById('friendsList');

const friendProfileModal = document.getElementById('friendProfileModal');
const friendProfileOverlay = document.getElementById('friendProfileOverlay');
const closeFriendProfileBtn = document.getElementById('closeFriendProfileBtn');
const friendProfileAvatar = document.getElementById('friendProfileAvatar');
const friendProfileName = document.getElementById('friendProfileName');
const friendProfileRealName = document.getElementById('friendProfileRealName');
const friendProfileRenameBtn = document.getElementById('friendProfileRenameBtn');
const friendProfileStatus = document.getElementById('friendProfileStatus');
const friendProfileChatBtn = document.getElementById('friendProfileChatBtn');
const friendProfileRemoveBtn = document.getElementById('friendProfileRemoveBtn');
const friendProfileBlockBtn = document.getElementById('friendProfileBlockBtn');
const friendProfileReportBtn = document.getElementById('friendProfileReportBtn');
const friendProfileAddBtn = document.getElementById('friendProfileAddBtn');
const friendProfileAcceptBtn = document.getElementById('friendProfileAcceptBtn');
const friendProfileDeclineBtn = document.getElementById('friendProfileDeclineBtn');
const friendProfilePending = document.getElementById('friendProfilePending');
const friendProfileCancelBtn = document.getElementById('friendProfileCancelBtn');
const peerGoneBanner = document.getElementById('peerGoneBanner');
const peerGoneTitle = document.getElementById('peerGoneTitle');
const peerGoneSub = document.getElementById('peerGoneSub');
const peerGoneLeaveBtn = document.getElementById('peerGoneLeave');
if (peerGoneLeaveBtn) {
  peerGoneLeaveBtn.addEventListener('click', () => {
    // Same as confirming a hang-up.
    hidePeerGone();
    callMainBtn.dataset.mode = 'confirm';
    callMainBtn.click();
  });
}
const friendChatPresence = document.getElementById('friendChatPresence');
const friendChatPresenceTitle = document.getElementById('friendChatPresenceTitle');
const friendChatPresenceSub = document.getElementById('friendChatPresenceSub');
const settingsProfileRow = document.getElementById('settingsProfileRow');
const settingsProfileAvatar = document.getElementById('settingsProfileAvatar');
const settingsProfileName = document.getElementById('settingsProfileName');
const settingsProfileJoined = document.getElementById('settingsProfileJoined');
const settingsShopRow = document.getElementById('settingsShopRow');
const settingsBillingRow = document.getElementById('settingsBillingRow');
const shopModal = document.getElementById('shopModal');
const closeShopBtn = document.getElementById('closeShopBtn');
const billingModal = document.getElementById('billingModal');
const closeBillingBtn = document.getElementById('closeBillingBtn');
const billingEmailValue = document.getElementById('billingEmailValue');

const notifList = document.getElementById('notifList');

const friendChatModal = document.getElementById('friendChatModal');
const friendChatOverlay = document.getElementById('friendChatOverlay');
const closeFriendChatBtn = document.getElementById('closeFriendChatBtn');
const friendChatTitle = document.getElementById('friendChatTitle');
const friendChatMessages = document.getElementById('friendChatMessages');
const friendChatForm = document.getElementById('friendChatForm');
const friendChatInput = document.getElementById('friendChatInput');

// Reply / emoji / GIF / reaction controllers for the two chat surfaces here.
// Declared up with the DOM refs because both the renderers and the attach calls
// below reference them, and a `let` further down would put every earlier line in
// its temporal dead zone - which throws at load and takes the whole app with it.
let strangerExtras = null;
let friendExtras = null;

// --- Side-panel helpers shared by the Friends / Friend-profile / Friend-chat panels ---
//
// Both of these refresh the page's scroll lock themselves. They used to leave
// it to the caller, and most callers forgot: closing the friend chat - by its
// X, by the overlay, or with the phone's Back button - left `panel-open` on
// the body, which is `overflow: hidden; touch-action: none`. The panel was
// gone and the landing page underneath it could no longer be scrolled or
// tapped, with nothing on screen to explain why and nothing but a reload to
// clear it. The lock is now derived from what is actually open, in one place,
// every time anything opens or closes.
function openSidePanel(panel, overlay) {
  panel.classList.add('open');
  overlay.classList.remove('hidden');
  updateScrollLock();
  if (panel === friendChatModal) syncChatViewport();
}
function closeSidePanel(panel, overlay) {
  panel.classList.remove('open');
  overlay.classList.add('hidden');
  updateScrollLock();
  if (panel === friendChatModal) syncChatViewport();
}

const callBackBanner = document.getElementById('callBackBanner');
const callBackBannerText = document.getElementById('callBackBannerText');
const callBackAcceptBtn = document.getElementById('callBackAcceptBtn');
const callBackDeclineBtn = document.getElementById('callBackDeclineBtn');

// Header auth: the always-visible pair, swapped for one account button when
// signed in. Mirrors the side panel's pair, which stays where it was.
const headerAuth = document.getElementById('headerAuth');
const headerSettingsBtn = document.getElementById('headerSettingsBtn');
const headerLoginBtn = document.getElementById('headerLoginBtn');
const headerAccountBtn = document.getElementById('headerAccountBtn');
const headerLinkProfileBtn = document.getElementById('headerLinkProfileBtn');
const linkProfileBanner = document.getElementById('linkProfileBanner');
const acceptCallsCheckbox = document.getElementById('acceptCallsCheckbox');
const authPage = document.getElementById('authPage');
const authTitle = document.getElementById('authTitle');
const authSub = document.getElementById('authSub');
const authDone = document.getElementById('authDone');
const closeAccountBtn = document.getElementById('closeAccountBtn');
const accountStatus = document.getElementById('accountStatus');
const accountLoggedOut = document.getElementById('accountLoggedOut');
const accountLoggedIn = document.getElementById('accountLoggedIn');
const accountNicknameDisplay = document.getElementById('accountNicknameDisplay');
const loginTab = document.getElementById('loginTab');
const signupTab = document.getElementById('signupTab');
const loginUsername = document.getElementById('loginUsername');
const loginPassword = document.getElementById('loginPassword');
const loginSubmitBtn = document.getElementById('loginSubmitBtn');
const signupUsername = document.getElementById('signupUsername');
const signupName = document.getElementById('signupName');
const signupPassword = document.getElementById('signupPassword');
const signupEmail = document.getElementById('signupEmail');
const signupSubmitBtn = document.getElementById('signupSubmitBtn');
const signupStepCode = document.getElementById('signupStepCode');
const signupCode = document.getElementById('signupCode');
const signupVerifyBtn = document.getElementById('signupVerifyBtn');
const signupCodeSentNote = document.getElementById('signupCodeSentNote');
const googleBtnLogin = document.getElementById('googleBtnLogin');
const googleBtnSignup = document.getElementById('googleBtnSignup');
// Inside the mobile app (mobile/) public/native.js does what a WebView cannot:
// keep calls alive, push, and Google sign-in. It loads only in the app, and may
// arrive after this script, so calls into it wait for it.
const IN_APP = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
function withNative(fn) {
  if (window.TalkLiveNative) fn(window.TalkLiveNative);
  else window.addEventListener('tl-native-ready', () => fn(window.TalkLiveNative), { once: true });
}

// Declared up here, not next to the Google sign-in code below: applyTheme()
// runs during start-up and calls renderGoogleButtons(), which reads this. A
// `let` further down would still be in its temporal dead zone at that point
// and throw, taking the rest of app.js (every button handler) with it.
let googleReady = false;
// Same reason: openAuthPage() can run during start-up (a direct /login load).
let googleScriptRequested = false;
const logoutBtn = document.getElementById('logoutBtn');
const currentPasswordInput = document.getElementById('currentPasswordInput');
const newPasswordInput = document.getElementById('newPasswordInput');
const changePasswordBtn = document.getElementById('changePasswordBtn');
const recoveryEmailInput = document.getElementById('recoveryEmailInput');
const recoveryEmailPassword = document.getElementById('recoveryEmailPassword');
const recoveryEmailState = document.getElementById('recoveryEmailState');
const updateRecoveryEmailBtn = document.getElementById('updateRecoveryEmailBtn');
// Forgot password (email -> OTP -> new password)
const forgotTab = document.getElementById('forgotTab');
const forgotPasswordLink = document.getElementById('forgotPasswordLink');
const forgotStepEmail = document.getElementById('forgotStepEmail');
const forgotStepCode = document.getElementById('forgotStepCode');
const forgotStepPassword = document.getElementById('forgotStepPassword');
const forgotEmail = document.getElementById('forgotEmail');
const forgotSendBtn = document.getElementById('forgotSendBtn');
const forgotCode = document.getElementById('forgotCode');
const forgotVerifyBtn = document.getElementById('forgotVerifyBtn');
const forgotResendBtn = document.getElementById('forgotResendBtn');
const forgotNewPassword = document.getElementById('forgotNewPassword');
const forgotResetBtn = document.getElementById('forgotResetBtn');
const forgotBackBtn = document.getElementById('forgotBackBtn');

const appSettingsBtn = document.getElementById('appSettingsBtn');
// Settings is a screen now, not a side panel, so there is no overlay and no
// swipe-to-dismiss: you leave it with Back, or with the browser's own back.
const settingsPage = document.getElementById('settingsPage');
const settingsBackBtn = document.getElementById('settingsBackBtn');
const settingsNav = document.getElementById('settingsNav');
const themeGroup = document.getElementById('themeGroup');
const soundToggle = document.getElementById('soundToggle');
const vibrationToggle = document.getElementById('vibrationToggle');
const statusVisibilityToggle = document.getElementById('statusVisibilityToggle');
const messageSeenToggle = document.getElementById('messageSeenToggle');
const sidePanelAuth = document.getElementById('sidePanelAuth');
const sidePanelSignInBtn = document.getElementById('sidePanelSignInBtn');
const sidePanelRegisterBtn = document.getElementById('sidePanelRegisterBtn');
const avatarGrid = document.getElementById('avatarGrid');


// --- Theme-matched inline icon set, used instead of emoji everywhere in the UI ---
const ICONS = {
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H9l-4 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/></svg>',
  block: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="5.5" y1="18.5" x2="18.5" y2="5.5"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 12 9 17 20 6"/></svg>',
  checkCircle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="8 12.5 11 15.5 16 9"/></svg>',
  call: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg>',
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4a4.2 4.2 0 0 0-4.2 4.2v2.6c0 .8-.3 1.6-.9 2.2l-1.1 1.1c-.5.5-.2 1.5.6 1.5h11.2c.8 0 1.1-1 .6-1.5l-1.1-1.1a3.2 3.2 0 0 1-.9-2.2V8.2A4.2 4.2 0 0 0 12 4z"/><path d="M9.7 18.5a2.4 2.4 0 0 0 4.6 0"/></svg>',
  person: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8.5" r="3.5"/><path d="M4.5 20c0-4.2 3.4-7 7.5-7s7.5 2.8 7.5 7"/></svg>',
};

const REACTION_ICONS = {
  like: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>',
  laugh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>',
  clap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><ellipse cx="8" cy="15" rx="3.2" ry="4.2" fill="currentColor" stroke="none" transform="rotate(-20 8 15)"/><ellipse cx="16" cy="15" rx="3.2" ry="4.2" fill="currentColor" stroke="none" transform="rotate(20 16 15)"/><line x1="12" y1="4" x2="12" y2="7"/><line x1="7.8" y1="5.6" x2="9.4" y2="8"/><line x1="16.2" y1="5.6" x2="14.6" y2="8"/></svg>',
  heart: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 1 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
};

// --- Country code -> flag image (works consistently across all browsers/OSes,
// unlike emoji regional-indicator flags which many platforms, e.g. Windows, render as plain letters) ---
function getFlagImg(code, size = 20) {
  if (typeof code !== 'string' || !/^[A-Za-z]{2}$/.test(code) || code === 'XX') {
    return `<svg class="flag-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.2" ry="9.5"/><line x1="2.5" y1="12" x2="21.5" y2="12"/></svg>`;
  }
  const cc = code.toLowerCase();
  // alt="" and a hard-failed image is removed, not left as a broken icon with
  // the country's name spilling out of it. flagcdn is a third party, and the
  // networks TalkLive is most used on are exactly the ones that block third
  // parties - so "the flag did not load" has to degrade to no flag at all
  // rather than to a row of alt text shoving every label out of line. The
  // country is already written next to every flag in this app, so nothing is
  // lost when one goes missing.
  return `<img class="flag-icon" src="https://flagcdn.com/24x18/${cc}.png" srcset="https://flagcdn.com/48x36/${cc}.png 2x" width="${size}" height="${Math.round(size * 0.75)}" loading="lazy" decoding="async" alt="" onerror="this.remove()" />`;
}

// --- Avatars: 5 male + 5 female inline-SVG busts. Shown only to yourself
// (left panel) and to your friends (friends list / profile) - never to the
// stranger during a call, so nothing about it can reveal anyone's gender. ---
// Ten gendered busts and every spirit animal. The animals were already drawn
// for the ice-breaker on the landing screen, and they are the thing people
// actually want as a picture of themselves: the busts are five skin/hair
// permutations of the same silhouette, and "which of these five identical men
// am I" is not a choice worth offering on its own.
//
// An animal avatar is stored as `a:<id>` - a prefix, so nothing that already
// parses `m`/`f` can mistake it for a gendered one, and so an unknown animal
// in storage (a rename, an older build) fails a lookup instead of rendering
// something wrong.
const ANIMAL_AVATAR_PREFIX = 'a:';
const AVATAR_IDS = {
  // One plain man and one plain woman; m2-m5 / f2-f5 were recolours of the
  // same bust. Their styles stay below so friends who still wear one render.
  male: ['m1'],
  female: ['f1'],
  get animal() {
    return (window.TalkLiveAnimals ? window.TalkLiveAnimals.ids : []).map((id) => ANIMAL_AVATAR_PREFIX + id);
  },
  // Movie characters (characters.js), stored as `c:<id>`.
  get character() {
    return (window.TalkLiveCharacters ? window.TalkLiveCharacters.ids : []).map((id) => 'c:' + id);
  },
};
function characterAvatarId(id) {
  return typeof id === 'string' && id.slice(0, 2) === 'c:' && window.TalkLiveCharacters
    && window.TalkLiveCharacters.has(id.slice(2)) ? id.slice(2) : null;
}

function isAnimalAvatar(id) {
  return typeof id === 'string' && id.slice(0, 2) === ANIMAL_AVATAR_PREFIX;
}
function animalAvatarId(id) {
  return isAnimalAvatar(id) ? id.slice(2) : null;
}
function validAvatarId(id) {
  if (characterAvatarId(id)) return true;
  if (isAnimalAvatar(id)) {
    return !!(window.TalkLiveAnimals && window.TalkLiveAnimals.has(animalAvatarId(id)));
  }
  return !!AVATAR_STYLES[id];
}
const AVATAR_STYLES = {
  m1: { bg: '#6c5ce7', skin: '#f2c9a0', hair: '#2f2a26', long: false },
  m2: { bg: '#00a8cc', skin: '#c68642', hair: '#101010', long: false },
  m3: { bg: '#2ed47a', skin: '#8d5524', hair: '#1b1b1b', long: false },
  m4: { bg: '#ff9500', skin: '#ffdbac', hair: '#a55728', long: false },
  m5: { bg: '#e21f3e', skin: '#e0ac69', hair: '#4a4a4a', long: false },
  f1: { bg: '#ff5fa2', skin: '#f2c9a0', hair: '#5a3825', long: true },
  f2: { bg: '#9b59b6', skin: '#c68642', hair: '#101010', long: true },
  f3: { bg: '#00d4ff', skin: '#ffdbac', hair: '#d19a3f', long: true },
  f4: { bg: '#ffb84d', skin: '#8d5524', hair: '#2b1b12', long: true },
  f5: { bg: '#16a34a', skin: '#e0ac69', hair: '#8c2f39', long: true },
};

// The one place that turns an avatar id into a picture, whichever kind it is.
// Everything that shows a person - the header button, the settings row, the
// friends list, the rail - goes through this, so adding a kind of avatar is a
// change in one function rather than in eight call sites.
function avatarFaceHtml(id, size = 36, plus = false) {
  const character = characterAvatarId(id);
  if (character) return window.TalkLiveCharacters.html(character, size, plus);
  const animal = animalAvatarId(id);
  if (animal && window.TalkLiveAnimals && window.TalkLiveAnimals.has(animal)) {
    window.TalkLiveAnimals.installSprite();
    // Plus members' faces are alive (avatar-motion.js); everyone else's stay still.
    const art = plus && window.TalkLiveAnimals.liveIcon ? window.TalkLiveAnimals.liveIcon(animal, size) : window.TalkLiveAnimals.icon(animal, size);
    return `<span class="avatar-animal" style="width:${size}px;height:${size}px">${art}</span>`;
  }
  if (AVATAR_STYLES[id]) return avatarSvg(id, size);
  return genderIcon(id, size);
}

function avatarSvg(id, size = 36) {
  const a = AVATAR_STYLES[id];
  if (!a) return '';
  const hair = a.long
    ? `<path d="M32 12c-11 0-17 8-17 17v13c0 3 2 5 5 5h4V30h16v17h4c3 0 5-2 5-5V29c0-9-6-17-17-17z" fill="${a.hair}"/>`
    : `<path d="M32 13c-9 0-15 6-15 14 0 2 1 4 2 5 1-6 5-10 13-10s12 4 13 10c1-1 2-3 2-5 0-8-6-14-15-14z" fill="${a.hair}"/>`;
  return `<svg class="avatar-svg" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">
    <circle cx="32" cy="32" r="32" fill="${a.bg}"/>
    <path d="M12 56c2-10 10-15 20-15s18 5 20 15a32 32 0 0 1-40 0z" fill="#ffffff" opacity="0.9"/>
    <circle cx="32" cy="29" r="12" fill="${a.skin}"/>
    ${hair}
  </svg>`;
}

// Friends list shows a simple gendered person avatar instead of an avatar
// image: a blue man for male, a pink woman for female, a grey person when the
// gender isn't known. Gender is derived from the chosen avatar id prefix (m*/f*).
function genderIcon(avatarId, size = 30) {
  // An animal avatar is a picture in its own right, not a gender to infer -
  // and the lists that call this are exactly where someone's chosen animal
  // should show up.
  const character = characterAvatarId(avatarId);
  if (character) return window.TalkLiveCharacters.html(character, size);
  const animal = animalAvatarId(avatarId);
  if (animal && window.TalkLiveAnimals && window.TalkLiveAnimals.has(animal)) {
    window.TalkLiveAnimals.installSprite();
    return `<span class="avatar-animal" style="width:${size}px;height:${size}px">${window.TalkLiveAnimals.icon(animal, size)}</span>`;
  }
  const g = typeof avatarId === 'string' && (avatarId[0] === 'm' || avatarId[0] === 'f') ? avatarId[0] : null;
  const cls = g === 'm' ? 'gender-male' : (g === 'f' ? 'gender-female' : 'gender-neutral');
  // Filled bust silhouettes: the woman gets a longer-hair outline so the two
  // read differently even at small sizes.
  const man = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="7.4" r="3.9"/><path d="M4.6 20.4c.5-4.3 3.5-6.9 7.4-6.9s6.9 2.6 7.4 6.9a.9.9 0 0 1-.9 1H5.5a.9.9 0 0 1-.9-1z"/></svg>';
  const woman = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.6c-3.4 0-5.6 2.5-5.6 5.8 0 1.9.4 3.3 1 4.4l-.9 2.1a.7.7 0 0 0 .6 1h9.8a.7.7 0 0 0 .6-1l-.9-2.1c.6-1.1 1-2.5 1-4.4 0-3.3-2.2-5.8-5.6-5.8z" opacity="0.55"/><circle cx="12" cy="8" r="3.4"/><path d="M4.9 20.5c.5-4 3.4-6.4 7.1-6.4s6.6 2.4 7.1 6.4a.85.85 0 0 1-.85.95H5.75a.85.85 0 0 1-.85-.95z"/></svg>';
  const person = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="7.4" r="3.9"/><path d="M4.6 20.4c.5-4.3 3.5-6.9 7.4-6.9s6.9 2.6 7.4 6.9a.9.9 0 0 1-.9 1H5.5a.9.9 0 0 1-.9-1z"/></svg>';
  const svg = g === 'm' ? man : (g === 'f' ? woman : person);
  return `<span class="gender-icon ${cls}" style="width:${size}px;height:${size}px" aria-hidden="true">${svg}</span>`;
}

let myAvatar = localStorage.getItem('talklive_avatar');
if (myAvatar && !validAvatarId(myAvatar)) myAvatar = null;
// The retired recolours fold into the one face of the same kind.
if (/^[mf][2-5]$/.test(myAvatar || '')) {
  myAvatar = myAvatar[0] + '1';
  try { localStorage.setItem('talklive_avatar', myAvatar); } catch (err) { /* storage blocked */ }
}
// --- Spirit animal -----------------------------------------------------------
// Unlike the avatar (private, gendered, friends-only) this is the one thing the
// stranger DOES see: it is self-chosen, says nothing about who you are, and
// exists purely so two people who have never spoken have something to open
// with. Artwork and storage live in animals.js, shared with /chat.
const Animals = window.TalkLiveAnimals;
const animalGrid = document.getElementById('animalGrid');
const animalChosenText = document.getElementById('animalChosen');
const partnerAnimalEl = document.getElementById('partnerAnimal');
let myAnimal = Animals ? Animals.stored() : null;
// One face: the avatar. The animal is only "which animal, if your avatar is
// one". Older visits could leave the two disagreeing (an animal picked on the
// landing screen, then a different avatar saved in Settings); the avatar was
// always the later, deliberate choice, so it wins.
if (myAvatar) {
  const fromAvatar = animalAvatarId(myAvatar);
  if (fromAvatar !== myAnimal) { myAnimal = fromAvatar; if (Animals) Animals.store(myAnimal); }
} else if (myAnimal) {
  myAvatar = ANIMAL_AVATAR_PREFIX + myAnimal;
  try { localStorage.setItem('talklive_avatar', myAvatar); } catch (err) { /* storage blocked */ }
}

// --- No links to other websites in chat. Mirrors the server-side filter.
// Links to social profiles (Instagram, WhatsApp, Snapchat...) are allowed:
// social-links.js takes them out before the check. ---
const LINK_RE = new RegExp(
  '(?:[a-z][a-z0-9+.-]*:\\/\\/)'
  + '|(?:\\bwww\\.)'
  + '|(?:\\b[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.(?:com|net|org|io|co|me|app|gg|ly|xyz|info|biz|tv|live|site|online|link|store|shop|ru|pk|in|uk|de|tk)(?:\\/|\\b))'
  + '|(?:\\b\\w+\\s*\\(?\\s*dot\\s*\\)?\\s*(?:com|net|org|io|gg|me|ly|co|xyz|site|online|app|tv|link|live)\\b)',
  'i'
);
// TalkLive's own site and email addresses are the one exception.
const OWN_LINK_RE = /(?:https?:\/\/)?(?:www\.)?talklive\.app(?:\/[^\s]*)?|[a-z0-9._%+-]+@talklive\.app\b/gi;
function messageHasLink(text) {
  const rest = String(text || '').replace(OWN_LINK_RE, ' ');
  return LINK_RE.test(window.SocialLinks ? window.SocialLinks.stripSocialLinks(rest) : rest);
}

// --- Clearly unsafe / illegal solicitations. Mirrors the server's UNSAFE_RE so
// the sender is told locally instead of the message being dropped silently. ---
const UNSAFE_RE = /\b(child\s*porn|cp\s*trade|loli(?:con)?|jailbait|sell(?:ing)?\s+(?:drugs|guns|weapons)|buy\s+(?:drugs|cocaine|heroin|meth|fentanyl)|hire\s*(?:a\s*)?hitman|credit\s*card\s*numbers?|send\s+nudes|onlyfans|escort\s*service|invest\s+in\s+(?:crypto|bitcoin)|gift\s*cards?\s+for)\b/i;
function messageIsUnsafe(text) {
  return UNSAFE_RE.test(String(text || ''));
}

// <sdp-tune> - pure functions, no DOM or globals. scripts/test-sdp-tune.js
// evaluates exactly this block in Node, so keep it self-contained.
//
// Opus as the browsers negotiate it by default is tuned for music on a good
// link: no DTX, in-band FEC only sometimes, up to ~40kbps or more for mono.
// A voice call between strangers on phones is the opposite case. The fmtp
// parameters in OUR description tell the OTHER side how to send to us:
//   useinbandfec=1       - carry a low-bitrate copy of the previous frame, so a
//                          lost packet is rebuilt instead of heard as a gap
//   usedtx=1             - send almost nothing during silence (half of a call)
//   maxaveragebitrate    - plenty for one voice, small enough for 3G
// Our own sending is capped separately with RTCRtpSender.setParameters, which
// works whatever the other side's SDP says.
const OPUS_MAX_AVG_BITRATE = 28000;
const AUDIO_LOW_BITRATE = 16000;
function tuneOpusSdp(sdp, opts) {
  if (typeof sdp !== 'string' || !sdp) return sdp;
  const o = Object.assign({ fec: true, dtx: true, maxAverageBitrate: OPUS_MAX_AVG_BITRATE }, opts);
  const eol = sdp.indexOf('\r\n') !== -1 ? '\r\n' : '\n';
  const lines = sdp.split(eol);
  const opus = new Set();
  const withFmtp = new Set();
  lines.forEach((l) => {
    const m = /^a=rtpmap:(\d+) opus\/48000/i.exec(l);
    if (m) opus.add(m[1]);
    const f = /^a=fmtp:(\d+) /.exec(l);
    if (f) withFmtp.add(f[1]);
  });
  if (!opus.size) return sdp;
  const want = { useinbandfec: o.fec ? '1' : '0', usedtx: o.dtx ? '1' : '0' };
  if (o.maxAverageBitrate) want.maxaveragebitrate = String(Math.round(o.maxAverageBitrate));
  const params = (rest) => {
    const kept = String(rest || '').split(';').map((x) => x.trim()).filter(Boolean)
      .filter((kv) => !(kv.split('=')[0].trim().toLowerCase() in want));
    return kept.concat(Object.keys(want).map((k) => k + '=' + want[k])).join(';');
  };
  const out = [];
  for (const l of lines) {
    const f = /^a=fmtp:(\d+) (.*)$/.exec(l);
    if (f && opus.has(f[1])) { out.push('a=fmtp:' + f[1] + ' ' + params(f[2])); continue; }
    out.push(l);
    const r = /^a=rtpmap:(\d+) opus\/48000/i.exec(l);
    // An Opus payload with no fmtp line at all gets one, right after its rtpmap.
    if (r && !withFmtp.has(r[1])) out.push('a=fmtp:' + r[1] + ' ' + params(''));
  }
  return out.join(eol);
}

// One step of the adaptive send bitrate, from a 2-second stats sample of how
// our audio is arriving at the other side (loss 0..1, round trip in ms; null
// when unknown). Three bad samples in a row (6s) drop to the low rate; five
// good ones (10s) bring the normal rate back. Unknown is neither.
function nextAudioBitrate(state, sample) {
  const st = Object.assign({ bitrate: OPUS_MAX_AVG_BITRATE, bad: 0, good: 0 }, state);
  const loss = sample && sample.loss != null ? sample.loss : null;
  const rtt = sample && sample.rttMs != null ? sample.rttMs : null;
  const bad = (loss != null && loss >= 0.05) || (rtt != null && rtt >= 400);
  const good = !bad && (loss == null || loss < 0.02) && (rtt == null || rtt < 250) && (loss != null || rtt != null);
  st.bad = bad ? st.bad + 1 : 0;
  st.good = good ? st.good + 1 : 0;
  st.changed = false;
  if (st.bitrate !== AUDIO_LOW_BITRATE && st.bad >= 3) { st.bitrate = AUDIO_LOW_BITRATE; st.changed = true; st.bad = 0; }
  else if (st.bitrate !== OPUS_MAX_AVG_BITRATE && st.good >= 5) { st.bitrate = OPUS_MAX_AVG_BITRATE; st.changed = true; st.good = 0; }
  return st;
}

// Minimum gap before ICE restart number `count` (0-based) of one call: the
// first at once, then 2s, 4s, 8s, 8s... ICE_RESTART_MAX bounds the total; the
// 30s reconnect window moves on regardless.
const ICE_RESTART_MAX = 6;
function iceRestartDelay(count) {
  return count <= 0 ? 0 : Math.min(2000 * 2 ** (count - 1), 8000);
}
// </sdp-tune>

// Static fallback used until (and if) the server's /ice-servers responds.
// STUN only: public "free TURN" endpoints are unreliable and the ones that used
// to sit here no longer exist, so relying on them just produced silent calls.
//
// Spread across independent operators and across ports 3478/80/443 on purpose -
// Google's STUN hosts are blocked outright in mainland China and unreliable in
// Iran and Russia, and UDP 19302 is dropped by many corporate, school and
// carrier firewalls that still pass 80/443. With a single provider those users
// gather no reflexive candidate at all, which presents as a call that connects
// and then stays silent. Mirrors PUBLIC_STUN_URLS in server/index.js.
const FALLBACK_STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
  'stun:stun.cloudflare.com:3478',
  'stun:stun.cloudflare.com:53',
  'stun:global.stun.twilio.com:3478',
  'stun:stun.relay.metered.ca:80',
  'stun:stun.nextcloud.com:443',
];
let ICE_SERVERS = [{ urls: FALLBACK_STUN_URLS.slice() }];

// 'relay' hides both peers' IPs but requires a working TURN server. Forcing it
// without one leaves the browser with zero candidates: the SDP still completes,
// so the UI looked "connected" while no audio could ever flow. Only the server
// may turn it on, and only when it actually publishes a TURN relay.
let ICE_TRANSPORT_POLICY = 'all';
try { if (localStorage.getItem('tl_ice_policy') === 'relay') ICE_TRANSPORT_POLICY = 'relay'; } catch (e) { /* none */ }

// Pull the authoritative (possibly env-configured, more reliable) TURN list from
// the server as early as possible so the very first call already relays properly.
// startCall() awaits this so the first match never races the fetch and gets
// built with the bare STUN fallback.
// TURN credentials minted by /ice-servers are HMACs that expire after one hour.
// Fetching the list once at page load meant a tab left open longer than that
// started its next call with credentials the relay rejects (TURN 401): the
// relay candidates are gathered, none of them authenticate, and the call
// negotiates and then carries no audio - the exact failure TURN exists to
// prevent, hitting the users who need it most. So the config is refetched
// whenever it is older than the refresh window below.
const ICE_CONFIG_MAX_AGE_MS = 45 * 60 * 1000; // comfortably inside the 1h credential TTL
// A hung request must not block the call forever - startCall() awaits this.
const ICE_FETCH_TIMEOUT_MS = 6000;
let iceConfigFetchedAt = 0;
// When the TURN credentials in the current list stop working, if the server
// said (`expiresAt`). Managed providers' credentials are shared and refreshed
// server-side ten minutes before they expire, so a list fetched late in that
// cycle can have far less than the 45 minutes assumed above.
let iceConfigExpiresAt = 0;

// The RTCPeerConnection constructor validates every ICE entry and throws
// *synchronously* if one is malformed - a turn: URL with no username/credential
// raises InvalidAccessError, a stun: URL that carries credentials raises
// SyntaxError. That exception aborts call setup before any candidate is
// gathered and before the connect watchdog exists, so the user is left on
// "Connecting…" indefinitely with nothing to recover them. The server already
// filters its own list, but this list arrives over the network from a
// third-party TURN provider, so re-check it here rather than trusting it: one
// bad entry from an upstream API would otherwise break every call on the site.
function sanitiseIceServers(list) {
  const out = [];
  for (const entry of Array.isArray(list) ? list : []) {
    if (!entry || typeof entry !== 'object') continue;
    const urls = [].concat(entry.urls || entry.url || [])
      .map((u) => String(u).trim())
      .filter((u) => /^(stun|stuns|turn|turns):/i.test(u));
    if (!urls.length) continue;
    const relay = urls.filter((u) => /^turns?:/i.test(u));
    const stun = urls.filter((u) => !/^turns?:/i.test(u));
    if (stun.length) out.push({ urls: stun });
    if (relay.length && entry.username && entry.credential) {
      out.push({ urls: relay, username: String(entry.username), credential: String(entry.credential) });
    }
  }
  return out;
}

function applyIceConfig(data) {
  const clean = data && sanitiseIceServers(data.iceServers);
  if (clean && clean.length) {
    ICE_SERVERS = clean;
    iceConfigFetchedAt = Date.now();
    iceConfigExpiresAt = Number(data.expiresAt) > 0 ? Number(data.expiresAt) : 0;
  }
  // A failed fetch keeps the last policy.
  if (!data) return;
  ICE_TRANSPORT_POLICY = data.iceTransportPolicy === 'relay' ? 'relay' : 'all';
  try { localStorage.setItem('tl_ice_policy', ICE_TRANSPORT_POLICY); } catch (e) { /* no storage */ }
}

function fetchIceConfig() {
  // AbortSignal.timeout is not everywhere yet; fall back to a plain race.
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), ICE_FETCH_TIMEOUT_MS));
  return Promise.race([
    fetch('/ice-servers', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
    timeout,
  ])
    .then(applyIceConfig)
    .catch(() => { /* keep whatever list we already have */ });
}

let iceConfigReady = fetchIceConfig();

// Called just before a call is set up. Cheap no-op while the cached config is
// still fresh; a refetch once its credentials are near expiry.
function refreshIceConfigIfStale() {
  const fresh = iceConfigFetchedAt && Date.now() - iceConfigFetchedAt < ICE_CONFIG_MAX_AGE_MS
    // A call can last a while on the same credentials: keep ten minutes in hand.
    && (!iceConfigExpiresAt || iceConfigExpiresAt - Date.now() > 10 * 60 * 1000);
  if (fresh) return iceConfigReady;
  iceConfigReady = fetchIceConfig();
  return iceConfigReady;
}

function iceListHasRelay(list) {
  return (list || []).some((s) => []
    .concat(s && s.urls ? s.urls : [])
    .some((u) => /^turns?:/i.test(String(u))));
}

const selectedInterests = new Set();
const includeCountries = new Set(); // draft "Interested Countries" - only match these, if any chosen
const excludeCountries = new Set(); // draft "Non Interested Countries" - never match these

let localStream = null;

// --- Voice check (opt-in; the analysis itself is voice-gender.js) ---
// Voice check: an estimate of whether this person's voice sounds like the
// gender they picked, used by the Men / Women filter. During some voice calls
// the device summarises their own speech into about 30 numbers
// (voice-features.js) and the server makes the estimate from those. No audio
// is sent. The switch and everything below it live on the server, so they
// follow the account from the website to the app; the local key only remembers
// the switch for the moment before the server answers.
const VOICE_CHECK_KEY = 'talklive_voice_check';
const voiceCheckToggle = document.getElementById('voiceCheckToggle');
const voiceCheckStatus = document.getElementById('voiceCheckStatus');
const voiceCheckRow = document.getElementById('voiceCheckRow');
const voiceCheckActions = document.getElementById('voiceCheckActions');
const voiceRetryBtn = document.getElementById('voiceRetryBtn');
const voiceAppealBtn = document.getElementById('voiceAppealBtn');
// FEATURE_FLAGS can switch the whole thing off.
const voiceCheckAvailable = featureFlag('voiceCheck');
let voiceCheckEnabled = false;
// What the server last said: { on, state, disputed, retriesLeft, appeal, calls }.
let voiceView = null;
// The server asked for a summary in the current call ('matched' with voice).
let voiceWantedThisCall = false;
try { voiceCheckEnabled = voiceCheckAvailable && localStorage.getItem(VOICE_CHECK_KEY) !== 'off'; } catch (_) { /* storage blocked */ }
try { localStorage.removeItem('talklive_voice_result'); } catch (_) { /* a verdict older versions kept on the device */ }

const VOICE_STATE_KEYS = {
  none: 'voiceCheckNoGender',
  pending: 'voiceCheckPending',
  confirmed: 'voiceCheckConfirmed',
  reviewed: 'voiceCheckReviewed',
  unclear: 'voiceCheckUnclear',
  mismatch: 'voiceCheckMismatch',
};

function renderVoiceCheck() {
  if (voiceCheckRow) {
    voiceCheckRow.hidden = !voiceCheckAvailable;
    voiceCheckRow.style.display = voiceCheckAvailable ? '' : 'none';
  }
  if (voiceCheckToggle) voiceCheckToggle.checked = voiceCheckEnabled;
  if (!voiceCheckStatus) return;
  const state = voiceCheckEnabled ? ((voiceView && voiceView.on && voiceView.state) || 'pending') : '';
  let text = state && VOICE_STATE_KEYS[state] ? t(VOICE_STATE_KEYS[state]) : '';
  if (voiceView && voiceView.disputed) text = t('voiceCheckDisputed');
  if (voiceView && voiceView.appeal === 'open') text += (text ? ' ' : '') + t('voiceCheckAppealOpen');
  voiceCheckStatus.textContent = text;
  voiceCheckStatus.hidden = !text;
  // Retry and review are offered when the result is not the one they chose.
  const stuck = voiceCheckEnabled && voiceView && (state === 'mismatch' || state === 'unclear' || voiceView.disputed);
  if (voiceCheckActions) voiceCheckActions.hidden = !stuck;
  if (voiceRetryBtn) voiceRetryBtn.disabled = !(voiceView && voiceView.retriesLeft > 0);
  if (voiceAppealBtn) voiceAppealBtn.hidden = !(voiceView && voiceView.appeal !== 'open' && (state === 'mismatch' || voiceView.disputed));
}

// Loaded on demand: only people who turn Voice check on download them.
let voiceGenderLoad = null;
function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.onload = resolve;
    el.onerror = reject;
    document.head.appendChild(el);
  });
}
function loadVoiceGender() {
  if (window.VoiceGender && window.VoiceFeatures) return Promise.resolve();
  if (!voiceGenderLoad) {
    voiceGenderLoad = loadScriptOnce('voice-features.js?v=88137958e0')
      .then(() => loadScriptOnce('voice-gender.js?v=1d9534eefd'))
      .catch((err) => { voiceGenderLoad = null; throw err; });
  }
  return voiceGenderLoad;
}

function startVoiceCheck() {
  if (!voiceCheckEnabled || !voiceWantedThisCall) return;
  if (!window.VoiceGender || !window.VoiceFeatures) {
    // Start once loaded, if a call is still up by then.
    loadVoiceGender().then(() => { if (pc && window.VoiceGender) startVoiceCheck(); }).catch(() => {});
    return;
  }
  if (!localStream) return;
  window.VoiceGender.start(localStream, (summary) => {
    if (voiceCheckEnabled && summary) socket.emit('voice-features', summary);
  });
}

function stopVoiceCheck() {
  voiceWantedThisCall = false;
  if (window.VoiceGender) window.VoiceGender.stop();
}
let pc = null;
let isMuted = false;
let isSearching = false;
let chatOpen = false;
let speakingCheckInterval = null;
let myProfile = null;
let callTimerInterval = null;
let callStartedAt = null;
let currentPartnerInterests = [];
let currentPartner = null;
// A call-back is a call with a friend, not a spin of the roulette: when it ends,
// "find me someone new" must not drop either side into a random search.
let currentCallIsCallback = false;
// The friend call button spinning while a call-back rings out (see
// startCallbackSpinner). Declared up here: renderFriendsList re-applies it.
let activeCallbackSpinner = null;
// Set while "They ended the call." is on screen after an auto-next, so the
// immediate 'waiting' reply does not paint over it (see 'partner-left').
let endedNoticeUntil = 0;
const ENDED_NOTICE_MS = 2200;
let callHistory = [];
let accountNickname = localStorage.getItem('talklive_nickname') || null;
// The account's recovery email, as the server last reported it. Cached locally
// only so the My Account panel can show it before the socket reconnects; the
// server is always the authority.
let accountEmail = localStorage.getItem('talklive_email') || '';
// Durable session token: proves the login to the server after every page
// reload / reconnect, so an account is never lost to a refresh or a deploy.
let sessionToken = localStorage.getItem('talklive_session') || null;
let tempUsername = localStorage.getItem('talklive_tempname') || null;
// Auto-connect is on unless the person has turned it off. It is what turns
// one call into an evening: without it, every conversation ends on a still
// screen that has to be tapped again, and the tap is where people leave.
//
// `!== 'off'` rather than `=== 'on'` on purpose - a first visit has nothing
// stored, and the default for nothing stored is on. Turning it off is
// remembered, so a deliberate choice survives a reload; it used to be reset
// to off every single time the app opened, which meant the switch never
// stayed where anyone put it.
//
// Shared with /chat through the same key, so the setting means one thing
// across both halves of the product.
let autoCallEnabled = localStorage.getItem('talklive_autocall') !== 'off';
let wasConnected = false;

// --- Friends / notifications / friend chat / call-back state ---
let friendsData = [];        // [{ clientId, username, nickname, countryCode, temporary, online }]

// What to call a friend. A nickname is a private label this account put on
// them - the friend is never told and keeps their own name everywhere else -
// so every friend-facing surface goes through here rather than reading
// .username directly, and they all change the moment one is set.
function friendLabel(person) {
  if (!person) return '';
  return (person.nickname && person.nickname.trim()) || person.username || '';
}

// The same, for a bare clientId: notifications and call-backs arrive carrying
// whatever name the *server* knows, which is never the private one.
function labelForClientId(clientId, fallback) {
  const friend = friendsData.find((f) => f.clientId === clientId);
  return (friend && friendLabel(friend)) || fallback || '';
}
let friendRequestsData = []; // [{ clientId, username, countryCode, temporary, ts }]
// Requests this user has sent and not heard back from, so a profile can say
// "Pending" rather than offering to ask the same person twice.
let sentRequestsData = [];   // [{ clientId, username, countryCode, avatar, ts }]
// Which set of actions the open profile sheet is showing (see relationTo).
let activeProfileRelation = 'friend';
let notifData = [];          // [{ id, type, ts, ... }]
let activeFriendChatId = null;
const friendChatCache = new Map(); // friendClientId -> [{ from, text, ts }]
// Recent people as the server remembers them (voice and text matches alike),
// newest first: [{ clientId, username, countryCode, mode, ts, online, lastSeen, last }].
// Unlike callHistory it survives a reload, which is exactly when "who was that
// person I liked talking to" gets asked.
let serverHistory = [];
// People this user blocked, newest first: [{ clientId, username, countryCode, avatar, ts }].
let blockedData = [];
// Conversations this user muted: no sound, no vibration, no push. Unread still
// counts - muting turns the volume down, it does not hide anything.
let mutedIds = new Set();
// clientId -> timeout, while that person is typing to this user.
const typingFrom = new Map();

// What to say under someone's name: live, when they were last here, or plain
// offline when they hide their status.
function presenceText(p) {
  if (!p) return '';
  if (p.online) return t('online');
  if (p.lastSeen) return t('lastSeen', { time: timeAgo(p.lastSeen) });
  return t('offline');
}

// When a list row last had news, the way a messenger's inbox says it: the
// time today, "Yesterday", a weekday within the week, a date beyond that.
function rowStamp(ts) {
  const T = window.TalkLiveTime;
  if (!ts || !T) return '';
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 86400000);
  if (days <= 0) return T.time(ts);
  if (days < 7) {
    if (days === 1) return T.day(ts);
    try { return new Intl.DateTimeFormat(document.documentElement.lang || undefined, { weekday: 'short' }).format(ts); } catch (_) { return T.day(ts); }
  }
  try { return new Intl.DateTimeFormat(document.documentElement.lang || undefined, { month: 'short', day: 'numeric' }).format(ts); } catch (_) { return T.day(ts); }
}

// One line of the newest message in a conversation, for list rows.
function previewText(last) {
  if (!last) return '';
  const body = last.text || (last.gif ? t('gifMessage') : last.voice ? t('voiceMessage') : '');
  return last.mine ? t('youSaid', { text: body }) : body;
}

// Keep the list rows' "last message" current between state-syncs, which the
// server only sends when something structural changes.
function noteLastMessage(clientId, last) {
  [friendsData, serverHistory].forEach((list) => {
    const row = list.find((p) => p.clientId === clientId);
    if (row) row.last = last;
  });
}

function lastFromCache(clientId) {
  const cache = friendChatCache.get(clientId);
  const m = cache && cache[cache.length - 1];
  if (!m) return null;
  return { id: m.id, mine: m.from === getClientId(), text: m.text || '', gif: !!m.gif, voice: !!m.voice, ts: m.ts, seen: !!m.seen };
}
let pendingCallBackFrom = null;

// Shortens a preview to max characters, marking the cut with an ellipsis
// rather than stopping mid-word with no sign anything is missing.
function clipText(str, max) {
  const s = String(str || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '\u2026' : s;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// --- Persistent client id so blocks survive reconnects in this browser ---
// Voice-call invite deep link: /call?invite=<token>, followed after a partner
// on /chat accepted a call request. Both sides land here with fresh sockets;
// 'voice-invite-join' tells the server who arrived, and it force-pairs the
// two token holders the moment both are present (see joinVoiceInvite below).
let pendingInviteToken = null;
try {
  pendingInviteToken = new URLSearchParams(location.search).get('invite');
} catch (e) { /* very old browser without URLSearchParams - ignore */ }

// First touch for the acquisition experiments (server/experiments.js): a
// browser with no TalkLive identity yet keeps the experiment it arrived
// through, and sends it with every registration so its searches and
// conversations are credited to it. Set here for arrivals from a shared
// question, the embeddable widget or the questions API's credit link; the
// /play pages set it themselves (public/play.js). Never overwritten.
const ACQ_ARRIVALS = { share: 'share-q', embed: 'embed', api: 'api' };
const acqTag = (() => {
  try {
    const have = localStorage.getItem('tl_acq');
    if (have) return have;
    if (localStorage.getItem('talklive_client_id')) return '';
    const tag = ACQ_ARRIVALS[String(new URLSearchParams(location.search).get('utm_source') || '').toLowerCase()] || '';
    if (tag) localStorage.setItem('tl_acq', tag);
    return tag;
  } catch (_) { return ''; }
})();

function getClientId() {
  let id = localStorage.getItem('talklive_client_id');
  if (!id) {
    id = 'c_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem('talklive_client_id', id);
    // When this profile came into existence, so the sign-up screen can show
    // what the new account is about to inherit. Only ever set alongside a
    // freshly minted id: profiles from before this existed stay undated rather
    // than claiming to have been created today.
    localStorage.setItem('talklive_profile_created', String(Date.now()));
  }
  return id;
}

// Timestamp this browser's profile was created, or null if it predates the
// bookkeeping above.
function profileCreatedAt() {
  const raw = Number(localStorage.getItem('talklive_profile_created'));
  return Number.isFinite(raw) && raw > 0 ? raw : null;
}

function getIdentityToken() {
  return localStorage.getItem('talklive_identity_token') || '';
}

// The server hands a signing-in device the profile its account is linked to
// (see linkAccountProfile on the server). Adopting it is what makes an account
// worth having: the friends, chats and history made on the first device come
// back on the second one instead of it starting empty. The identity token
// arrives with it, because this browser has never held one for that profile.
//
// Returns true when the identity actually changed, which every caller follows
// with a reload - half the app is already holding the old clientId.
function adoptLinkedProfile(profileClientId, identityToken) {
  if (!profileClientId || profileClientId === getClientId()) return false;
  localStorage.setItem('talklive_client_id', profileClientId);
  if (identityToken) localStorage.setItem('talklive_identity_token', identityToken);
  else localStorage.removeItem('talklive_identity_token');
  // This browser cannot know how old the adopted profile is, and the account
  // is its record from here on.
  localStorage.removeItem('talklive_profile_created');
  return true;
}

// --- Pill group (radio-style dot buttons) ---
function initPillGroup(group) {
  group.addEventListener('click', (e) => {
    const pill = e.target.closest('.pill');
    if (!pill) return;
    group.querySelectorAll('.pill').forEach((p) => {
      p.classList.remove('selected');
      p.setAttribute('aria-pressed', 'false');
    });
    pill.classList.add('selected');
    pill.setAttribute('aria-pressed', 'true');
    group.dataset.value = pill.dataset.value;
  });
  // select the first pill by default
  group.querySelectorAll('.pill').forEach((p, i) => {
    p.classList.toggle('selected', i === 0);
    p.setAttribute('aria-pressed', i === 0 ? 'true' : 'false');
  });
}

function setPillGroupValue(group, value) {
  group.dataset.value = value;
  group.querySelectorAll('.pill').forEach((p) => {
    const on = p.dataset.value === value;
    p.classList.toggle('selected', on);
    p.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

// --- Country multi-select (Interested / Non Interested Countries) ---
// Clicking the search box shows every country alphabetically with a flag icon;
// typing narrows the list. A country can only live in one of the two lists at
// a time, so adding it to one removes it from the other.
// Country names come from getCountryName() (Intl.DisplayNames), so the list is
// shown, searched, and sorted in the user's own language; the English name from
// countries.js still matches as a search fallback.
function getCountryEntries() {
  return Object.keys(COUNTRIES)
    .map((code) => [code, getCountryName(code)])
    .sort((a, b) => a[1].localeCompare(b[1], I18N_STATE.lang));
}

function makeCountryMultiSelect(searchInput, resultsEl, chipsEl, set, getOther) {
  function renderChips() {
    // Every path that changes this list ends here, so this is the one place
    // the count, the quick-picks and the summary need refreshing from - but
    // not during construction, when half of what the readout reads is still
    // in its temporal dead zone. The first render happens explicitly instead,
    // once everything it depends on exists.
    if (filtersReady) syncFilterReadout();
    chipsEl.innerHTML = '';
    Array.from(set)
      .sort((a, b) => getCountryName(a).localeCompare(getCountryName(b), I18N_STATE.lang))
      .forEach((code) => {
        const chip = document.createElement('span');
        chip.className = 'tag removable';
        chip.innerHTML = `${getFlagImg(code, 16)} ${escapeHtml(getCountryName(code))}<span class="tag-remove" role="button" tabindex="0" aria-label="${escapeHtml(t('remove'))}">&times;</span>`;
        chip.querySelector('.tag-remove').addEventListener('click', () => {
          set.delete(code);
          renderChips();
        });
        chipsEl.appendChild(chip);
      });
  }

  function renderResults(query) {
    const q = query.trim().toLowerCase();
    resultsEl.innerHTML = '';
    const matches = q
      ? getCountryEntries().filter(([code, name]) =>
          name.toLowerCase().includes(q) || (COUNTRIES[code] || '').toLowerCase().includes(q))
      : getCountryEntries();

    if (matches.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'search-result-empty';
      empty.textContent = t('noMatchingCountry');
      resultsEl.appendChild(empty);
    } else {
      matches.forEach(([code, name]) => {
        const item = document.createElement('div');
        item.className = `search-result-item${set.has(code) ? ' selected' : ''}`;
        item.innerHTML = `${set.has(code) ? '✓ ' : ''}${getFlagImg(code)} ${escapeHtml(name)}`;
        item.addEventListener('click', () => {
          if (set.has(code)) {
            set.delete(code);
          } else {
            // Free tier: each country list is capped; premium is unlimited.
            if (!isPremiumUser && set.size >= freeLimits.countries) {
              showPremiumUpsell(t('premiumCountryLimit', { n: freeLimits.countries }));
              return;
            }
            set.add(code);
            const other = getOther();
            if (other.set.delete(code)) other.renderChips();
          }
          renderChips();
          renderResults(searchInput.value);
        });
        resultsEl.appendChild(item);
      });
    }
    resultsEl.classList.remove('hidden');
  }

  searchInput.addEventListener('input', () => renderResults(searchInput.value));
  searchInput.addEventListener('focus', () => renderResults(searchInput.value));
  renderChips();

  // One place adds a country, whether it came from the search results or from
  // a quick-pick chip, so the free-tier cap and the "it cannot be in both
  // lists" rule are enforced once rather than at every call site.
  function add(code) {
    if (set.has(code)) { set.delete(code); renderChips(); return true; }
    if (!isPremiumUser && set.size >= freeLimits.countries) {
      showPremiumUpsell(t('premiumCountryLimit', { n: freeLimits.countries }));
      return false;
    }
    set.add(code);
    const other = getOther();
    if (other.set.delete(code)) other.renderChips();
    renderChips();
    return true;
  }

  function addMany(codes) {
    const fresh = codes.filter((c) => COUNTRIES[c] && !set.has(c));
    if (!fresh.length) return;
    if (!isPremiumUser && set.size + fresh.length > freeLimits.countries) {
      showPremiumUpsell(t('premiumCountryLimit', { n: freeLimits.countries }));
      return;
    }
    const other = getOther();
    let otherChanged = false;
    fresh.forEach((c) => { set.add(c); if (other.set.delete(c)) otherChanged = true; });
    if (otherChanged) other.renderChips();
    renderChips();
  }

  return { renderChips, renderResults, add, addMany, set };
}

const includeCountryWidget = makeCountryMultiSelect(
  includeCountrySearch, includeCountryResults, includeCountryChips, includeCountries,
  () => excludeCountryWidget
);
const excludeCountryWidget = makeCountryMultiSelect(
  excludeCountrySearch, excludeCountryResults, excludeCountryChips, excludeCountries,
  () => includeCountryWidget
);

document.addEventListener('click', (e) => {
  if (!e.target.closest('.country-search-wrap')) {
    includeCountryResults.classList.add('hidden');
    excludeCountryResults.classList.add('hidden');
  }
});

// --- The filters readout -----------------------------------------------------
// The panel used to ask four questions in four near-identical boxes and never
// once say what the answers added up to. People put a country in the wrong
// list and then waited for a match that could not come. These three pieces
// say it out loud: a sentence at the top, a count per list, and quick-picks
// so the common case needs no typing.

// Set once everything the readout depends on has been declared. A `var` on
// purpose: it is read by code that runs before this line, and `var` is the one
// declaration that is safely readable before its initialiser.
var filtersReady = false;

// The countries people actually reach for. Not a ranking of anything - just
// the ones that come up most in a random-chat queue, so the first tap is
// usually right there. Anything else is still one search away.
const QUICK_COUNTRIES = ['US', 'GB', 'CA', 'IN', 'PK', 'DE'];
// One tap for a whole part of the world. Premium only: a region is more
// countries than the free plan holds.
const FILTER_REGIONS = {
  europe: { icon: '🇪🇺', key: 'regionEurope', codes: ['GB', 'DE', 'FR', 'ES', 'IT', 'NL', 'PL', 'PT', 'SE', 'IE', 'BE', 'AT', 'CH', 'GR', 'RO'] },
  southAsia: { icon: '🌏', key: 'regionSouthAsia', codes: ['IN', 'PK', 'BD', 'LK', 'NP'] },
  middleEast: { icon: '🕌', key: 'regionMiddleEast', codes: ['AE', 'SA', 'EG', 'TR', 'IR', 'IQ', 'JO', 'KW', 'QA', 'MA'] },
  americas: { icon: '🌎', key: 'regionAmericas', codes: ['US', 'CA', 'MX', 'BR', 'AR', 'CO', 'CL', 'PE'] },
  eastAsia: { icon: '🗾', key: 'regionEastAsia', codes: ['JP', 'KR', 'CN', 'PH', 'ID', 'MY', 'TH', 'VN', 'SG'] },
};
// People online per country, asked for each time the panel opens.
var filterCountryCounts = null;
// 'english' leads: practising spoken English is the commonest reason people
// give for being here, and learners do best when they meet each other.
const QUICK_INTERESTS = ['english', 'music', 'gaming', 'movies', 'travel', 'football', 'coding', 'books', 'anime'];

// Everything below looks its elements up on use rather than capturing them in
// consts up here. The country widgets are built ABOVE this point and render
// their chips as they are constructed, and that first render calls straight
// into syncFilterReadout() - so anything declared here with const or let is
// still in its temporal dead zone when it is read, and reading it throws and
// takes the rest of app.js down with it.

// Updates the per-list counts and quick picks from the draft on screen.
function syncFilterReadout() {
  const includeCountryCountEl = document.getElementById('includeCountryCount');
  const excludeCountryCountEl = document.getElementById('excludeCountryCount');

  const cap = isPremiumUser ? null : freeLimits.countries;
  const countText = (n) => (cap ? t('countOfCap', { n, cap }) : String(n));
  if (includeCountryCountEl) {
    includeCountryCountEl.textContent = includeCountries.size ? countText(includeCountries.size) : '';
    includeCountryCountEl.classList.toggle('is-full', !!cap && includeCountries.size >= cap);
  }
  if (excludeCountryCountEl) {
    excludeCountryCountEl.textContent = excludeCountries.size ? countText(excludeCountries.size) : '';
    excludeCountryCountEl.classList.toggle('is-full', !!cap && excludeCountries.size >= cap);
  }
  [['includeCountryLimit', includeCountries], ['excludeCountryLimit', excludeCountries]].forEach(([id, set]) => {
    const el = document.getElementById(id);
    if (!el) return;
    const full = !!cap && set.size >= cap;
    el.hidden = !full;
    if (full) el.innerHTML = `${escapeHtml(t('freeCountryLimit', { n: cap }))} <a href="/pricing?utm_source=app&utm_medium=filters">${escapeHtml(t('getPremiumShort'))}</a>`;
  });
  scheduleFilterAutosave();
  // The never list stays folded until it is used, so it never hides a choice.
  const excludeBlock = document.getElementById('excludeCountryBlock');
  if (excludeBlock && excludeCountries.size > 0) excludeBlock.open = true;
  renderQuickPicks();
}

function renderQuickPicks() {
  const includeCountryQuickEl = document.getElementById('includeCountryQuick');
  const interestQuickEl = document.getElementById('interestQuick');
  const regionQuickEl = document.getElementById('regionQuick');
  if (includeCountryQuickEl) {
    includeCountryQuickEl.innerHTML = '';
    // Busiest countries right now first, so a pick is likely to match fast;
    // the usual favourites fill in while the counts are unknown.
    const counts = filterCountryCounts || {};
    const busiest = Object.keys(counts).filter((c) => COUNTRIES[c]).sort((a, b) => counts[b] - counts[a]);
    // A full list has no room for a suggestion.
    const full = !isPremiumUser && includeCountries.size >= freeLimits.countries;
    const picks = full ? [] : Array.from(new Set(busiest.concat(QUICK_COUNTRIES)))
      .filter((code) => !includeCountries.has(code) && !excludeCountries.has(code))
      .slice(0, 3);
    picks.forEach((code) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tl-quick-chip';
      btn.dataset.country = code;
      btn.innerHTML = `${getFlagImg(code, 15)} ${escapeHtml(getCountryName(code))}`;
      includeCountryQuickEl.appendChild(btn);
    });
  }
  if (regionQuickEl) {
    regionQuickEl.innerHTML = '';
    // A region is more countries than the free plan holds, so Premium only.
    if (isPremiumUser) Object.keys(FILTER_REGIONS).forEach((id) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tl-quick-chip tl-region-chip';
      btn.dataset.region = id;
      btn.textContent = `${FILTER_REGIONS[id].icon} ${t(FILTER_REGIONS[id].key)}`;
      regionQuickEl.appendChild(btn);
    });
  }
  if (interestQuickEl) {
    interestQuickEl.innerHTML = '';
    QUICK_INTERESTS.filter((i) => !selectedInterests.has(i)).slice(0, 6).forEach((interest) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tl-quick-chip';
      btn.dataset.interest = interest;
      btn.textContent = `+ ${t('interest_' + interest) === 'interest_' + interest ? interest : t('interest_' + interest)}`;
      interestQuickEl.appendChild(btn);
    });
  }
}

// Delegated from the panel, so the handlers survive every re-render of the
// chip rows without being re-attached.
if (document.getElementById('regionQuick')) {
  document.getElementById('regionQuick').addEventListener('click', (e) => {
    const chip = e.target.closest('.tl-region-chip');
    if (chip) includeCountryWidget.addMany(FILTER_REGIONS[chip.dataset.region].codes);
  });
}
if (document.getElementById('includeCountryQuick')) {
  document.getElementById('includeCountryQuick').addEventListener('click', (e) => {
    const chip = e.target.closest('.tl-quick-chip');
    if (chip) includeCountryWidget.add(chip.dataset.country);
  });
}
if (document.getElementById('interestQuick')) {
  document.getElementById('interestQuick').addEventListener('click', (e) => {
    const chip = e.target.closest('.tl-quick-chip');
    if (!chip) return;
    tryAddInterest(chip.dataset.interest);
  });
}
// The first readout is deliberately NOT here. It reads isPremiumUser and
// freeLimits, which the premium-status block declares near the bottom of this
// file, so it is run from there - after everything it depends on exists.

// --- Custom interest tags (free text, no suggestions) ---
// Free: 2 interest tags (the server matches on only that many); Plus: up to 10.
// Every way of adding one goes through tryAddInterest, so a third tag on Free
// is refused with the upsell instead of being shown and then quietly ignored.
function interestCap() {
  return isPremiumUser ? 10 : (freeLimits.interests || 2);
}
function tryAddInterest(value) {
  if (!value) return false;
  const cap = interestCap();
  if (!selectedInterests.has(value) && selectedInterests.size >= cap) {
    if (!isPremiumUser) showPremiumUpsell(t('premiumInterestLimit', { n: cap }), 'interests');
    renderInterestTags();
    return false;
  }
  selectedInterests.add(value);
  renderInterestTags();
  return true;
}
function renderInterestCapNote() {
  let note = document.getElementById('interestCapNote');
  if (!note) {
    note = document.createElement('p');
    note.id = 'interestCapNote';
    note.className = 'tl-filter-cap-note';
    note.setAttribute('aria-live', 'polite');
    note.style.cssText = 'margin:6px 0 0;font-size:12.5px;color:var(--muted,#8a90a8)';
    interestTagsEl.insertAdjacentElement('afterend', note);
  }
  const cap = interestCap();
  const n = selectedInterests.size;
  note.hidden = isPremiumUser && n < cap;
  note.textContent = isPremiumUser ? t('interestCapPlus', { n, cap }) : t('interestCapFree', { n: Math.min(n, cap), cap });
}
function renderInterestTags() {
  if (filtersReady) syncFilterReadout();
  if (filtersReady) renderInterestCapNote();
  interestTagsEl.innerHTML = '';
  selectedInterests.forEach((interest) => {
    const tag = document.createElement('span');
    tag.className = 'tag removable';
    tag.innerHTML = `${escapeHtml(interest)}<span class="tag-remove" role="button" tabindex="0" aria-label="${escapeHtml(t('remove'))}">&times;</span>`;
    tag.querySelector('.tag-remove').addEventListener('click', () => {
      selectedInterests.delete(interest);
      renderInterestTags();
    });
    interestTagsEl.appendChild(tag);
  });
}

function addInterestFromInput() {
  const value = interestInput.value.trim();
  if (tryAddInterest(value)) interestInput.value = '';
}

interestInput.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  addInterestFromInput();
});

// Explicit Add button - many mobile keyboards have no obvious Enter key.
document.getElementById('addInterestBtn').addEventListener('click', addInterestFromInput);

initPillGroup(genderGroup);
// "I am" is one profile field for both pages, stored where /chat keeps it
// ("" there means prefer not to say). It used to reset on every visit here,
// and a choice made on /chat never reached a call.
(function syncStoredGender() {
  let stored = null;
  try { stored = localStorage.getItem('talklive_gender'); } catch (_) { /* storage blocked */ }
  if (stored === 'male' || stored === 'female') setPillGroupValue(genderGroup, stored);
})();
genderGroup.addEventListener('click', (e) => {
  if (!e.target.closest('.pill')) return;
  const g = genderGroup.dataset.value;
  try {
    localStorage.setItem('talklive_gender', g === 'unspecified' ? '' : g);
    localStorage.setItem('talklive_gender_asked', 'yes');
  } catch (_) { /* storage blocked */ }
  registerProfile();
  renderVoiceCheck();
});
renderVoiceCheck();
if (voiceCheckToggle) {
  voiceCheckToggle.addEventListener('change', () => {
    voiceCheckEnabled = voiceCheckToggle.checked;
    try { localStorage.setItem(VOICE_CHECK_KEY, voiceCheckEnabled ? 'on' : 'off'); } catch (_) { /* storage blocked */ }
    if (!voiceCheckEnabled) { voiceView = null; stopVoiceCheck(); }
    socket.emit('voice-check-set', { on: voiceCheckEnabled });
    renderVoiceCheck();
  });
}
if (voiceRetryBtn) {
  voiceRetryBtn.addEventListener('click', () => {
    socket.emit('voice-retry', (res) => {
      showToast(t(res && res.ok ? 'voiceRetryDone' : 'voiceRetryLimit'));
    });
  });
}
if (voiceAppealBtn) {
  voiceAppealBtn.addEventListener('click', () => {
    socket.emit('voice-appeal', {}, (res) => {
      showToast(t(res && res.ok ? 'voiceAppealSent' : 'voiceAppealLater'));
    });
  });
}
// The server's view of this profile's voice check, at sign-in and after
// every change. `more` asks for a longer listen in the current call.
socket.on('voice-check', (view) => {
  if (!voiceCheckAvailable || !view || typeof view !== 'object') return;
  voiceView = view;
  voiceCheckEnabled = !!view.on;
  try { localStorage.setItem(VOICE_CHECK_KEY, voiceCheckEnabled ? 'on' : 'off'); } catch (_) { /* storage blocked */ }
  if (view.more && window.VoiceGender) window.VoiceGender.more(!!view.again);
  if (view.genderHeld) showToast(t('genderHeld'));
  renderVoiceCheck();
});
// Age group: optional, self-reported, only used in aggregate analytics.
const ageGroupEl = document.getElementById('ageGroup');
initPillGroup(ageGroupEl);
try { setPillGroupValue(ageGroupEl, localStorage.getItem('talklive_age_group') || 'unspecified'); } catch (_) {}
ageGroupEl.addEventListener('click', (e) => {
  if (!e.target.closest('.pill')) return;
  try { localStorage.setItem('talklive_age_group', ageGroupEl.dataset.value === 'unspecified' ? '' : ageGroupEl.dataset.value); } catch (_) {}
  registerProfile();
});
initPillGroup(prefGenderGroup);
prefGenderGroup.addEventListener('click', () => { syncFilterReadout(); syncVoiceCheckedRow(); });
const prefVoiceCheckedRow = document.getElementById('prefVoiceCheckedRow');
const prefVoiceCheckedBox = document.getElementById('prefVoiceChecked');
// "Voice-checked only" narrows a gender preference, so it only shows with one.
function syncVoiceCheckedRow() {
  if (prefVoiceCheckedRow) prefVoiceCheckedRow.hidden = !voiceCheckAvailable || prefGenderGroup.dataset.value === 'any';
}
initPillGroup(themeGroup);

autoCallCheckbox.checked = autoCallEnabled;

function setAutoCallEnabled(value) {
  autoCallEnabled = value;
  localStorage.setItem('talklive_autocall', autoCallEnabled ? 'on' : 'off');
  autoCallCheckbox.checked = autoCallEnabled;
  syncWakeLock();
}

autoCallCheckbox.addEventListener('change', () => setAutoCallEnabled(autoCallCheckbox.checked));

// --- Themes: dark (default), light, plus accent themes. ---
const THEMES = ['dark', 'light', 'ocean', 'sunset'];
let currentTheme = localStorage.getItem('talklive_theme');
if (!THEMES.includes(currentTheme)) currentTheme = 'dark';

function applyTheme(theme) {
  if (!THEMES.includes(theme)) theme = 'dark';
  currentTheme = theme;
  localStorage.setItem('talklive_theme', theme);
  document.documentElement.setAttribute('data-theme', theme);
  setPillGroupValue(themeGroup, theme);
  // Google renders its own button, so it has to be redrawn for the new theme.
  if (typeof renderGoogleButtons === 'function') renderGoogleButtons();
}

// Ocean and Sunset are Plus themes (Light and Dark are free). One capture-phase
// guard covers every theme control on the page: the settings pills, the
// drawer chips and the quick-settings panel.
const PLUS_THEMES = ['ocean', 'sunset'];
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-theme-pick], #qsTheme .pill, .tl-theme-opt, [data-setting="theme"] .pill');
  if (!el || isPremiumUser) return;
  const theme = el.dataset.themePick || el.dataset.value;
  if (!PLUS_THEMES.includes(theme)) return;
  e.stopPropagation();
  e.preventDefault();
  showPremiumUpsell(t('premiumThemeLocked'), 'themes');
}, true);

themeGroup.addEventListener('click', (e) => {
  if (e.target.closest('.pill')) applyTheme(themeGroup.dataset.value);
});

applyTheme(currentTheme);

// --- Vibration setting (used for connect/message haptics on supporting devices) ---
let vibrationEnabled = localStorage.getItem('talklive_vibration') !== 'off';
vibrationToggle.checked = vibrationEnabled;
vibrationToggle.addEventListener('change', () => {
  vibrationEnabled = vibrationToggle.checked;
  localStorage.setItem('talklive_vibration', vibrationEnabled ? 'on' : 'off');
});

function vibrate(pattern) {
  // Chrome logs an intervention error for every buzz before the first tap.
  const ua = navigator.userActivation;
  if (ua && !ua.hasBeenActive) return;
  if (vibrationEnabled && navigator.vibrate) {
    try { navigator.vibrate(pattern); } catch (e) { /* unsupported */ }
  }
}

// --- Online-status visibility: hides your status from your added friends only.
// Never affects the global online-user count. ---
let statusVisible = localStorage.getItem('talklive_status_visible') !== 'off';
statusVisibilityToggle.checked = statusVisible;
statusVisibilityToggle.addEventListener('change', () => {
  statusVisible = statusVisibilityToggle.checked;
  localStorage.setItem('talklive_status_visible', statusVisible ? 'on' : 'off');
  socket.emit('set-status-visibility', { hidden: !statusVisible });
});

// --- "Save contact info I share": opt-in, stored on the server per profile
// (the server's answer on connect is the source of truth for the switch). ---
const contactSaveToggle = document.getElementById('contactSaveToggle');
if (contactSaveToggle) {
  contactSaveToggle.addEventListener('change', () => {
    socket.emit('set-contact-consent', { on: contactSaveToggle.checked });
  });
}
socket.on('contact-consent', ({ on } = {}) => {
  if (contactSaveToggle) contactSaveToggle.checked = !!on;
});

// --- Sound effects -----------------------------------------------------------
// Synthesised, so there are no audio files to download. Each sound is rendered
// once into a buffer (bell-like notes with soft overtones, or a rising "bubble")
// and then plays the instant it is asked for. The Android app renders the same
// recipes (sound/Sounds.kt). A note is [hz, seconds, volume, delay, voice, hzTo]:
// b = bell, s = soft sine, p = pluck, u = bubble gliding to hzTo.
let soundEnabled = localStorage.getItem('talklive_sound') !== 'off';
let sfxCtx = null;
const SFX = {
  tap: [[420, 0.055, 0.3, 0, 'u', 980]],
  connect: [[392, 0.14, 0.2, 0, 'b'], [494, 0.14, 0.2, 0.07, 'b'], [587, 0.38, 0.22, 0.14, 'b']],
  hangup: [[330, 0.16, 0.2, 0, 's'], [262, 0.3, 0.2, 0.13, 's']],
  message: [[880, 0.09, 0.2, 0, 'b'], [1319, 0.3, 0.2, 0.07, 'b']],
  send: [[600, 0.05, 0.26, 0, 'u', 1250]],
  turn: [[784, 0.1, 0.18, 0, 's'], [1047, 0.2, 0.18, 0.09, 's']],
  move: [[700, 0.045, 0.22, 0, 'p']],
  win: [[523, 0.12, 0.2, 0, 'b'], [659, 0.12, 0.2, 0.09, 'b'], [784, 0.12, 0.2, 0.18, 'b'], [1047, 0.42, 0.22, 0.27, 'b']],
  invite: [[587, 0.12, 0.2, 0, 'b'], [880, 0.28, 0.2, 0.1, 'b']],
  lose: [[440, 0.16, 0.2, 0, 's'], [370, 0.16, 0.2, 0.12, 's'], [294, 0.4, 0.2, 0.24, 's']],
  draw: [[523, 0.14, 0.18, 0, 's'], [523, 0.3, 0.16, 0.16, 's']],
  friend: [[587, 0.1, 0.18, 0, 'b'], [784, 0.1, 0.18, 0.08, 'b'], [988, 0.1, 0.18, 0.16, 'b'], [1175, 0.4, 0.2, 0.24, 'b']],
};
const sfxBuf = {};

function getSfxCtx() {
  if (!sfxCtx) sfxCtx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  return sfxCtx;
}

function sfxRender(ctx, notes) {
  const sr = ctx.sampleRate;
  const buf = ctx.createBuffer(1, Math.ceil(sr * (Math.max(...notes.map((n) => n[3] + n[1])) + 0.02)), sr);
  const d = buf.getChannelData(0);
  for (const [hz, dur, vol, delay, v, hzTo] of notes) {
    let ph = 0;
    const at = Math.floor(delay * sr);
    for (let i = 0, n = Math.floor(dur * sr); i < n; i++) {
      const t = i / sr;
      ph += 2 * Math.PI * (v === 'u' ? hz + (hzTo - hz) * (1 - Math.exp(-t / (dur * 0.35))) : hz) / sr;
      const w = v === 'b' ? Math.sin(ph) + 0.38 * Math.sin(2 * ph) * Math.exp(-t * 18) + 0.16 * Math.sin(3.01 * ph) * Math.exp(-t * 30)
        : v === 'p' ? 2 / Math.PI * Math.asin(Math.sin(ph)) : Math.sin(ph) + 0.15 * Math.sin(2 * ph);
      // 3ms attack so nothing clicks; bells ring out, the rest fade faster.
      d[at + i] += w * vol * Math.min(1, i / (0.003 * sr)) * Math.exp(-t * (v === 'b' ? 6.9 : 5) / dur);
    }
  }
  return buf;
}

function sfx(name) {
  if (!soundEnabled) return;
  try {
    const ctx = getSfxCtx();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const src = ctx.createBufferSource();
    src.buffer = sfxBuf[name] || (sfxBuf[name] = sfxRender(ctx, SFX[name]));
    src.connect(ctx.destination);
    src.start();
  } catch (e) {
    // AudioContext may be unavailable; non-critical
  }
}
// Browsers keep audio asleep until a gesture. The first touch wakes it and
// renders every sound, so even the very first one is instant.
window.addEventListener('pointerdown', () => {
  if (!soundEnabled) return;
  try {
    const ctx = getSfxCtx();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    for (const k in SFX) if (!sfxBuf[k]) sfxBuf[k] = sfxRender(ctx, SFX[k]);
  } catch (e) { /* no audio */ }
}, { once: true, capture: true });

function playTapSound() { sfx('tap'); }
function playConnectSound() { sfx('connect'); }
function playHangupSound() { sfx('hangup'); }
function playMessageSound() { sfx('message'); }
function playSendSound() { sfx('send'); }
function playTurnSound() { sfx('turn'); }
function playMoveSound() { sfx('move'); }
function playWinSound() { sfx('win'); }
function playLoseSound() { sfx('lose'); }
function playDrawSound() { sfx('draw'); }
function playInviteSound() { sfx('invite'); }
function playFriendAddedSound() { sfx('friend'); }

function updateSoundToggleUi() {
  soundToggle.checked = soundEnabled;
}

function setSoundEnabled(value) {
  soundEnabled = value;
  localStorage.setItem('talklive_sound', soundEnabled ? 'on' : 'off');
  updateSoundToggleUi();
}

soundToggle.addEventListener('change', () => setSoundEnabled(soundToggle.checked));
updateSoundToggleUi();

// --- Message "Seen" read receipts: opt-in, so turning it off stops both
// sending your own read receipts and showing "Seen" on messages you sent.
// Controlled from two places, kept in sync: the Settings toggle and a small
// button in the chat's top bar. ---
let messageSeenEnabled = localStorage.getItem('talklive_message_seen') !== 'off';
const chatSeenToggleBtn = document.getElementById('chatSeenToggleBtn');

function syncMessageSeenUi() {
  if (messageSeenToggle) messageSeenToggle.checked = messageSeenEnabled;
  if (chatSeenToggleBtn) {
    chatSeenToggleBtn.classList.toggle('is-off', !messageSeenEnabled);
    chatSeenToggleBtn.setAttribute('aria-pressed', messageSeenEnabled ? 'true' : 'false');
  }
}

function setMessageSeenEnabled(value) {
  messageSeenEnabled = value;
  localStorage.setItem('talklive_message_seen', messageSeenEnabled ? 'on' : 'off');
  syncMessageSeenUi();
  // Turning it back on while a chat is open should immediately send a receipt
  // for what I'm looking at, and refresh whether "Seen" shows on my messages.
  if (activeFriendChatId != null) {
    if (messageSeenEnabled && friendChatModal.classList.contains('open')) {
      socket.emit('chat-seen', { friendClientId: activeFriendChatId });
    }
    renderFriendChatMessages();
  }
}

messageSeenToggle.addEventListener('change', () => setMessageSeenEnabled(messageSeenToggle.checked));
if (chatSeenToggleBtn) {
  chatSeenToggleBtn.addEventListener('click', () => setMessageSeenEnabled(!messageSeenEnabled));
}
syncMessageSeenUi();

// Lock the main screen's scroll whenever something is open over it, so
// scrolling only happens inside that layer - never the page behind it.
//
// This is the single source of truth for the lock, and it is derived rather
// than tracked: it asks the DOM what is open every time instead of counting
// opens and closes, because a missed decrement here does not show up as a
// scroll bug - it shows up as a landing page that has stopped responding to
// touch entirely, and the only way out of that is a reload. Anything that
// can cover the page belongs in this list.
// Looked up by id rather than through the module's own `const` bindings: this
// runs from every open and close in the file, including ones that fire while
// the script is still evaluating, and a `const` that has not been reached yet
// throws on any mention of it - `typeof` included. An id lookup cannot.
const COVERING_LAYERS = [
  ['chatPanel', 'open'],
  ['friendsDropdown', 'open'],
  ['historyPanel', 'open'],
  ['friendProfileModal', 'open'],
  ['friendChatModal', 'open'],
  ['myProfileSheet', 'open'],
  ['editProfileSheet', 'open'],
  ['settingsPanel', 'open'],
  ['filtersPanel', 'open'],
  ['navDrawer', '!hidden'],
  ['authPage', '!hidden'],
  ['gameOverlay', '!hidden'],
];
function updateScrollLock() {
  const anyOpen = COVERING_LAYERS.some(([id, test]) => {
    const el = document.getElementById(id);
    if (!el) return false;
    return test === '!hidden' ? !el.classList.contains('hidden') : el.classList.contains(test);
  }) || !!document.querySelector('.modal-overlay:not(.hidden)');
  document.body.classList.toggle('panel-open', anyOpen);
  syncNavTabs();
}

// The tab bar points at whatever is open (read from the DOM, like the lock).
const NAV_TABS = [['friendsBtn', 'friendsDropdown'], ['historyBtn', 'historyPanel'], ['filtersBtn', 'filtersPanel'], ['navMoreBtn', 'navDrawer', 'settingsPanel']];
function syncNavTabs() {
  const mark = (id, on, v) => {
    const b = document.getElementById(id);
    if (!b) return;
    b.classList.toggle('is-current', on);
    if (on) b.setAttribute('aria-current', v); else b.removeAttribute('aria-current');
  };
  let any = false;
  for (const [b, ...ps] of NAV_TABS) {
    const on = ps.some((p) => { const e = document.getElementById(p); return e && e.classList.contains('open'); });
    any = any || on;
    mark(b, on, 'true');
  }
  const home = document.getElementById('setupPanel');
  mark('navHomeBtn', !any && !!home && !home.classList.contains('hidden'), 'page');
}

function closeHistoryPanel() {
  closeSidePanel(historyPanel, historyOverlay);
  updateScrollLock();
}

// --- Settings, as a screen -------------------------------------------------
// It used to be a side panel: a 380px column stacked on top of the page you
// were trying to use, with the whole thing gone the moment you tapped
// outside it. Settings is not a quick action - it is somewhere you go - so
// the stage swaps the home screen out for it exactly the way a call does,
// at its own URL, in the same tab.
//
// That means the browser's Back button has to work, which is the whole reason
// this pushes a history entry rather than just toggling a class.
let settingsReturnPath = '/';

function settingsIsOpen() {
  return settingsPage && !settingsPage.classList.contains('hidden');
}

function openAppSettings(tab) {
  if (!settingsPage) return;
  // Remember where to go back to: /call if this was opened mid-call, / if not.
  if (!settingsIsOpen()) settingsReturnPath = location.pathname;
  setupPanel.classList.add('hidden');
  callPanel.classList.add('hidden');
  settingsPage.classList.remove('hidden');
  stageEl.classList.add('settings-live');
  enhanceSettingsPage();
  if (typeof renderSettingsIdentity === 'function') renderSettingsIdentity();
  // An unsaved face from a previous visit is not a choice you made; the picker
  // opens showing the face you actually wear.
  if (typeof renderAvatarGrid === 'function') {
    pendingAvatar = myAvatar;
    renderAvatarGrid();
  }
  // An explicit section (the account button asking for Profile, a deep link)
  // means "take me there", so on a phone it opens that section rather than
  // the list it lives in. Opening Settings with no section in mind lands on
  // the list, which is where you choose one.
  showSettingsTab(tab || activeSettingsTab, !!tab);
  if (typeof revealSelectedAvatar === 'function') revealSelectedAvatar();
  syncNavCurrent();
  updateScrollLock();
  window.scrollTo({ top: 0 });
  if (location.pathname !== '/settings') {
    history.pushState({ settings: true }, '', '/settings');
  }
}

// `fromHistory` is set when the browser's own Back button brought us here:
// the entry is already gone, so popping another one would skip a page.
function closeAppSettings(fromHistory) {
  if (!settingsIsOpen()) return;
  // Dialogs opened from Settings belong to it; none outlives the screen.
  [shopModal, billingModal].forEach((m) => m && closeModal(m));
  settingsPage.classList.add('hidden');
  stageEl.classList.remove('settings-live');
  // Back to whichever screen was underneath - the landing page, or the call
  // that was still running while its settings were being read.
  if (settingsReturnPath === '/call') callPanel.classList.remove('hidden');
  else setupPanel.classList.remove('hidden');
  syncNavCurrent();
  updateScrollLock();
  if (!fromHistory && location.pathname === '/settings') history.back();
}

// Five groups, one on screen at a time. A column of tabs on a desktop; on a
// phone the list itself is the screen, and picking one opens it - the pattern
// every phone settings app uses, because five screens of one thing beats one
// screen of five.
let activeSettingsTab = 'profile';

// `drill` is the difference between "this section is the current one" and
// "the user just asked to open it". On a phone those are two different
// screens, and opening Settings must land on the list - not inside whichever
// section happened to be current, with no way back to the other four.
function showSettingsTab(name, drill) {
  if (!settingsNav) return;
  const known = Array.from(settingsNav.querySelectorAll('[data-settings-tab]'))
    .map((b) => b.dataset.settingsTab);
  if (!known.includes(name)) name = known[0];
  activeSettingsTab = name;
  settingsNav.querySelectorAll('[data-settings-tab]').forEach((btn) => {
    const on = btn.dataset.settingsTab === name;
    btn.classList.toggle('selected', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  document.querySelectorAll('[data-settings-pane]').forEach((pane) => {
    pane.classList.toggle('hidden', pane.dataset.settingsPane !== name);
  });
  // On a phone the nav and the pane are two screens, not two columns.
  if (settingsPage) settingsPage.classList.toggle('is-drilled', !!drill);
}

if (settingsNav) {
  settingsNav.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-settings-tab]');
    if (btn) showSettingsTab(btn.dataset.settingsTab, true);
  });
}

// --- The Settings panel ------------------------------------------------------
// One side panel, the same on the landing page, in a call and on /chat
// (public/settings-panel.js). The everyday preferences live in it; "All
// settings" opens the full screen above. Every change is handed to the full
// screen's own control, so there is still only one handler per setting.
const quickSettingsPanel = document.getElementById('settingsPanel');
const quickSettingsOverlay = document.getElementById('settingsPanelOverlay');
let quickSettings = null;
function quickSettingsIsOpen() {
  return !!quickSettingsPanel && quickSettingsPanel.classList.contains('open');
}
function closeQuickSettings() {
  if (quickSettingsIsOpen()) closeSidePanel(quickSettingsPanel, quickSettingsOverlay);
}
// The panel's script is not part of the first page load (it would push the
// page over its size budget); it is fetched once the page is idle, or on the
// first tap of the gear if that comes sooner.
// It also brings settings.css, which the screen waits for (html.tl-set-css).
var SETTINGS_PANEL_SRC = '/settings-panel.js?v=0484df464a';
// Top 3 films on profiles (fav-films.js), loaded when a profile first opens.
var filmsLoading = null;
function withFilms(cb) {
  filmsLoading = filmsLoading || new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = '/fav-films.js?v=92f32405ab';
    s.onload = ok;
    s.onerror = () => { filmsLoading = null; fail(); };
    document.head.appendChild(s);
  });
  filmsLoading.then(() => cb(window.TalkLiveFilms), () => {});
}
var settingsPanelLoading = null; // var: openAppSettings can run before this line on /settings
function loadSettingsPanel() {
  if (window.TalkLiveSettingsPanel) return window.TalkLiveSettingsPanel.ready;
  if (!settingsPanelLoading) {
    settingsPanelLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = SETTINGS_PANEL_SRC;
      s.async = true;
      s.onload = () => window.TalkLiveSettingsPanel.ready.then(resolve);
      s.onerror = () => {
        settingsPanelLoading = null;
        // Offline: show the screen as it is rather than not at all.
        document.documentElement.classList.add('tl-set-css');
        reject();
      };
      document.head.appendChild(s);
    });
  }
  return settingsPanelLoading;
}
// Search, section headers and the "Saved" confirmation on the full screen.
function enhanceSettingsPage() {
  loadSettingsPanel().then(() => {
    window.TalkLiveSettingsPanel.enhancePage(settingsPage, {
      show: (tab, drill) => showSettingsTab(tab, drill),
    });
  }, () => {});
}
window.addEventListener('load', () => {
  const later = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
  later(() => loadSettingsPanel().catch(() => {}));
});
function openQuickSettings() {
  if (!quickSettingsPanel) { openAppSettings(); return; }
  if (!window.TalkLiveSettingsPanel) {
    // Offline or blocked: the full screen still works.
    loadSettingsPanel().then(openQuickSettings, () => openAppSettings());
    return;
  }
  if (!quickSettings && window.TalkLiveSettingsPanel) {
    const flip = (box, on) => { box.checked = on; box.dispatchEvent(new Event('change')); };
    quickSettings = window.TalkLiveSettingsPanel.mount(document.getElementById('quickSettings'), {
      openAll: () => { closeQuickSettings(); openAppSettings(); },
      saveName: (value) => {
        tempUsernameInput.value = value;
        syncSaveNameBtn();
        saveTempNameBtn.click();
      },
      onGender: (g) => { setPillGroupValue(genderGroup, g || 'unspecified'); registerProfile(); renderVoiceCheck(); },
      onAge: (a) => { setPillGroupValue(ageGroupEl, a || 'unspecified'); registerProfile(); },
      onTheme: (theme) => applyTheme(theme),
      onSound: (on) => flip(soundToggle, on),
      onVibration: (on) => flip(vibrationToggle, on),
      onStatusVisible: (on) => flip(statusVisibilityToggle, on),
      onMessageSeen: (on) => flip(messageSeenToggle, on),
      toast: (msg, tone) => showToast(msg, tone),
    });
  }
  if (quickSettings) quickSettings.render();
  if (friendsDropdown.classList.contains('open')) closeSidePanel(friendsDropdown, friendsOverlay);
  if (historyPanel.classList.contains('open')) closeHistoryPanel();
  openSidePanel(quickSettingsPanel, quickSettingsOverlay);
}
if (quickSettingsPanel) {
  document.getElementById('settingsPanelClose').addEventListener('click', closeQuickSettings);
  quickSettingsOverlay.addEventListener('click', closeQuickSettings);
}

const toggleQuickSettings = () => {
  // The gear opens the Settings panel; a second tap puts it (or the full
  // screen, if that is what is showing) away.
  if (settingsIsOpen()) closeAppSettings();
  else if (quickSettingsIsOpen()) closeQuickSettings();
  else openQuickSettings();
};
appSettingsBtn.addEventListener('click', toggleQuickSettings);
headerSettingsBtn.addEventListener('click', toggleQuickSettings);

if (settingsBackBtn) {
  settingsBackBtn.addEventListener('click', () => {
    // On a phone, Back steps out of the section first and out of Settings
    // second - two screens deep means two taps back, not one.
    if (settingsPage.classList.contains('is-drilled') && window.matchMedia('(max-width: 859px)').matches) {
      settingsPage.classList.remove('is-drilled');
      return;
    }
    if (maybeReturnToChat('settings')) return;
    closeAppSettings();
  });
}

// --- Filters side panel: who you get matched with ---
// What the filters were when the panel opened, for "Tap to undo" on close.
var filtersAtOpen = null;
function openFilters() {
  filtersAtOpen = JSON.stringify(appliedFilters);
  // Fresh "N online" counts for the suggestion chips; the panel works without.
  if (socket && socket.connected) {
    socket.emit('country-counts', (counts) => {
      filterCountryCounts = counts && typeof counts === 'object' ? counts : null;
      renderQuickPicks();
    });
  }
  filtersPanel.classList.add('open');
  filtersOverlay.classList.remove('hidden');
  updateScrollLock();
}

function closeFilters() {
  const wasOpen = filtersPanel.classList.contains('open');
  filtersPanel.classList.remove('open');
  filtersOverlay.classList.add('hidden');
  updateScrollLock();
  if (!wasOpen || filtersAtOpen === null) return;
  flushFilterAutosave();
  const before = filtersAtOpen;
  filtersAtOpen = null;
  if (filterKey(JSON.parse(before)) === filterKey(appliedFilters)) return;
  showToast(t('filtersSavedUndo'), 'success', () => {
    applyFilters(JSON.parse(before));
    syncFilterDraftUiFromApplied();
  });
}

filtersBtn.addEventListener('click', openFilters);

closeFiltersBtn.addEventListener('click', closeFilters);
filtersOverlay.addEventListener('click', closeFilters);

// --- Applied filters: the panel's controls are a draft; matching only uses
// what was last saved here. Uses sessionStorage (not localStorage) so a
// reload keeps the saved filters, but closing the tab/browser clears them. ---
const FILTERS_STORAGE_KEY = 'talklive_filters';
let appliedFilters = { prefGender: 'any', prefVoiceChecked: false, prefLang: '', includeCountries: [], excludeCountries: [], interests: [] };

(function loadAppliedFilters() {
  try {
    const raw = sessionStorage.getItem(FILTERS_STORAGE_KEY);
    if (raw) appliedFilters = Object.assign(appliedFilters, JSON.parse(raw));
  } catch (e) {
    // ignore malformed/missing storage
  }
  // A country on both lists can never match; "only" wins, as it does when one
  // is picked in the panel.
  const only = new Set(appliedFilters.includeCountries || []);
  appliedFilters.excludeCountries = (appliedFilters.excludeCountries || []).filter((c) => !only.has(c));
})();

// "Speaks": any, or one of the interface languages.
const prefLangSelect = document.getElementById('prefLangSelect');
function renderPrefLangOptions() {
  if (!prefLangSelect) return;
  const current = prefLangSelect.value || appliedFilters.prefLang || '';
  prefLangSelect.innerHTML = '';
  const any = document.createElement('option');
  any.value = '';
  any.textContent = t('anyLanguage');
  prefLangSelect.appendChild(any);
  Object.keys(I18N_LANGS).forEach((code) => {
    const opt = document.createElement('option');
    opt.value = code;
    opt.textContent = I18N_LANGS[code].name;
    prefLangSelect.appendChild(opt);
  });
  prefLangSelect.value = current;
}
renderPrefLangOptions();
if (prefLangSelect) prefLangSelect.addEventListener('change', () => syncFilterReadout());

function syncFilterDraftUiFromApplied() {
  if (prefLangSelect) prefLangSelect.value = appliedFilters.prefLang || '';
  setPillGroupValue(prefGenderGroup, appliedFilters.prefGender);
  if (prefVoiceCheckedBox) prefVoiceCheckedBox.checked = !!appliedFilters.prefVoiceChecked;
  syncVoiceCheckedRow();
  includeCountries.clear();
  (appliedFilters.includeCountries || []).forEach((c) => includeCountries.add(c));
  excludeCountries.clear();
  (appliedFilters.excludeCountries || []).forEach((c) => excludeCountries.add(c));
  includeCountryWidget.renderChips();
  excludeCountryWidget.renderChips();
  selectedInterests.clear();
  (appliedFilters.interests || []).forEach((i) => selectedInterests.add(i));
  renderInterestTags();
}

syncFilterDraftUiFromApplied();

// The panel's controls as filters. Every change is applied as it is made
// (debounced), so there is no Save step to forget.
function readFilterDraft() {
  return {
    prefGender: prefGenderGroup.dataset.value,
    prefVoiceChecked: voiceCheckAvailable && prefGenderGroup.dataset.value !== 'any' && !!(prefVoiceCheckedBox && prefVoiceCheckedBox.checked),
    prefLang: (prefLangSelect && prefLangSelect.value) || '',
    includeCountries: Array.from(includeCountries),
    excludeCountries: Array.from(excludeCountries),
    interests: Array.from(selectedInterests),
  };
}

function applyFilters(next) {
  appliedFilters = Object.assign({ prefLang: '' }, next);
  persistAppliedFilters();
  registerProfile();
  renderFilterPresets();
  // Who online shares an interest just changed.
  renderRailOnline();
}

var filterAutosaveTimer = null;
function scheduleFilterAutosave() {
  clearTimeout(filterAutosaveTimer);
  filterAutosaveTimer = setTimeout(flushFilterAutosave, 500);
}
function flushFilterAutosave() {
  clearTimeout(filterAutosaveTimer);
  filterAutosaveTimer = null;
  if (typeof appliedFilters === 'undefined') return;
  const draft = readFilterDraft();
  if (filterKey(draft) === filterKey(appliedFilters)) { renderFilterPresets(); return; }
  applyFilters(draft);
}

// How many filters are on, on the Filters button, so a slow search is never
// a mystery.
function activeFilterCount(f) {
  return (f.prefGender && f.prefGender !== 'any' ? 1 : 0)
    + (f.prefLang ? 1 : 0)
    + ((f.includeCountries || []).length ? 1 : 0)
    + ((f.excludeCountries || []).length ? 1 : 0)
    + ((f.interests || []).length ? 1 : 0);
}
// Display only. What the next search is limited to, in words that need no
// translation (symbols, flags, language and interest names), shown on Home and
// while searching. Never read by matchmaking. Gender only counts for Plus,
// as it does on the server.
function filterSummaryParts(f) {
  const parts = [];
  if (isPremiumUser && f.prefGender === 'female') parts.push('\u2640');
  else if (isPremiumUser && f.prefGender === 'male') parts.push('\u2642');
  const inc = f.includeCountries || [];
  if (inc.length) parts.push(inc.slice(0, 3).map(countryFlagEmoji).join('') + (inc.length > 3 ? '+' + (inc.length - 3) : ''));
  if (f.prefLang && I18N_LANGS[f.prefLang]) parts.push(I18N_LANGS[f.prefLang].name);
  const ints = f.interests || [];
  if (ints.length) parts.push(ints[0] + (ints.length > 1 ? ' +' + (ints.length - 1) : ''));
  const exc = f.excludeCountries || [];
  if (exc.length) parts.push('\u2715 ' + exc.slice(0, 3).map(countryFlagEmoji).join('') + (exc.length > 3 ? '+' : ''));
  return parts;
}
function renderFilterSummary() {
  const home = document.getElementById('homeFilterSummary');
  const search = document.getElementById('searchFilterSummary');
  let text;
  // Called from setState, which can run before the filter and premium state
  // below exist (let bindings are in their dead zone until then).
  try { text = filterSummaryParts(appliedFilters).join(' \u00b7 '); } catch (_) { return; }
  const searching = !!orb && orb.classList.contains('waiting');
  if (home) {
    home.textContent = text ? '\u2699 ' + text : '';
    home.classList.toggle('hidden', !text);
  }
  if (search) {
    search.textContent = text ? t('filters') + ': ' + text : '';
    search.classList.toggle('hidden', !text || !searching);
  }
}
function updateFiltersBadge() {
  renderFilterSummary();
  const el = document.getElementById('filtersBadge');
  if (!el) return;
  const n = activeFilterCount(appliedFilters);
  el.textContent = String(n);
  el.classList.toggle('hidden', n === 0);
}

// --- Saved presets (this device only) ---
const FILTER_PRESETS_KEY = 'talklive_filter_presets';
const FILTER_PRESETS_MAX = 5;
function loadFilterPresets() {
  try {
    const list = JSON.parse(localStorage.getItem(FILTER_PRESETS_KEY) || '[]');
    return Array.isArray(list) ? list.filter((p) => p && p.f).slice(0, FILTER_PRESETS_MAX) : [];
  } catch (_) { return []; }
}
function storeFilterPresets(list) {
  try { localStorage.setItem(FILTER_PRESETS_KEY, JSON.stringify(list)); } catch (_) { /* storage blocked */ }
}
// Comparable form: order does not matter inside a list.
function filterKey(f) {
  const sorted = (a) => (a || []).slice().sort();
  return JSON.stringify([f.prefGender || 'any', !!f.prefVoiceChecked, f.prefLang || '',
    sorted(f.includeCountries), sorted(f.excludeCountries), sorted((f.interests || []).map((i) => String(i).toLowerCase()))]);
}
// A name from what is in it, so saving needs no typing: "🇺🇸🇬🇧 · English · music".
function presetLabel(f) {
  const parts = [];
  if (f.prefGender === 'female') parts.push('♀');
  else if (f.prefGender === 'male') parts.push('♂');
  const inc = f.includeCountries || [];
  if (inc.length) parts.push(inc.slice(0, 3).map(countryFlagEmoji).join('') + (inc.length > 3 ? '+' : ''));
  if (f.prefLang && I18N_LANGS[f.prefLang]) parts.push(I18N_LANGS[f.prefLang].name);
  if ((f.interests || []).length) parts.push(f.interests[0] + (f.interests.length > 1 ? '…' : ''));
  if (!parts.length && (f.excludeCountries || []).length) parts.push('✕ ' + f.excludeCountries.slice(0, 3).map(countryFlagEmoji).join(''));
  return parts.join(' · ');
}
function countryFlagEmoji(code) {
  return /^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0))) : '';
}
function renderFilterPresets() {
  const el = document.getElementById('filterPresets');
  if (!el || typeof appliedFilters === 'undefined') return;
  const presets = loadFilterPresets();
  const nowKey = filterKey(appliedFilters);
  el.innerHTML = '';
  presets.forEach((p, i) => {
    const chip = document.createElement('span');
    chip.className = 'tl-preset' + (filterKey(p.f) === nowKey ? ' is-active' : '');
    const use = document.createElement('button');
    use.type = 'button';
    use.className = 'tl-preset-use';
    use.textContent = presetLabel(p.f) || '…';
    use.addEventListener('click', () => {
      applyFilters(Object.assign({}, p.f));
      syncFilterDraftUiFromApplied();
    });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'tl-preset-del';
    del.setAttribute('aria-label', t('remove'));
    del.textContent = '×';
    del.addEventListener('click', () => {
      const list = loadFilterPresets();
      list.splice(i, 1);
      storeFilterPresets(list);
      renderFilterPresets();
    });
    chip.append(use, del);
    el.appendChild(chip);
  });
  const saved = presets.some((p) => filterKey(p.f) === nowKey);
  if (activeFilterCount(appliedFilters) > 0 && !saved && presets.length < FILTER_PRESETS_MAX) {
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'tl-preset-add';
    add.textContent = t('presetSave');
    add.addEventListener('click', () => {
      flushFilterAutosave();
      const list = loadFilterPresets();
      list.push({ f: JSON.parse(JSON.stringify(appliedFilters)) });
      storeFilterPresets(list.slice(-FILTER_PRESETS_MAX));
      renderFilterPresets();
      showToast(t('presetSaved'), 'success');
    });
    el.appendChild(add);
  }
  el.classList.toggle('hidden', el.childElementCount === 0);
}

saveFiltersBtn.addEventListener('click', () => {
  flushFilterAutosave();
  closeFilters();
});
if (prefVoiceCheckedBox) prefVoiceCheckedBox.addEventListener('change', () => syncFilterReadout());

clearFiltersBtn.addEventListener('click', () => {
  if (prefLangSelect) prefLangSelect.value = '';
  setPillGroupValue(prefGenderGroup, 'any');
  if (prefVoiceCheckedBox) prefVoiceCheckedBox.checked = false;
  syncVoiceCheckedRow();
  includeCountries.clear();
  excludeCountries.clear();
  includeCountryWidget.renderChips();
  excludeCountryWidget.renderChips();
  selectedInterests.clear();
  renderInterestTags();
});

// --- Add Friend: sends a real friend request to the current call partner.
// Works the same whether the partner is a temporary (guest) user or signed in -
// friendship is keyed by their persistent clientId either way. ---
// Every add path (profile sheet, friend ID, history) shares the one result
// event. Only a request sent from this button is answered here, or a refusal
// from the profile sheet was reported twice and re-enabled this button.
let callAddPending = false;
addFriendBtn.addEventListener('click', () => {
  if (!currentPartner || !currentPartner.clientId) return;
  if (addFriendBtn.classList.contains('added')) return; // already sent to this partner
  callAddPending = true;
  socket.emit('friend-request', { targetClientId: currentPartner.clientId });
  addFriendBtn.classList.add('added');
  addFriendBtn.disabled = true;
  if (addFriendLabel) addFriendLabel.textContent = t('pending');
  // Say it out loud. The button going quiet is the state, not the receipt -
  // the friend-profile button next to it has always said "Request sent" and
  // this one left you guessing whether the tap had registered at all.
  showToast(t('friendRequestSent'), 'success');
});

// The in-call "Add friend" button reflects what is already true between the
// two of you: a friend, or someone you have asked, is not someone to ask again.
// It used to reset to "Add friend" on every match - call-backs included, which
// are mostly with friends - and tapping it sent a pointless request.
//
// And when they asked first, it says so: the request used to arrive as a toast
// and a badge on a panel the call screen hides, while the button right in
// front of you still read "Add friend". Now it reads "Accept" and lights up;
// tapping it sends the request that the server turns into the acceptance.
const addFriendLabel = addFriendBtn.closest('.call-action-wrap')?.querySelector('.action-label');
function syncAddFriendBtn() {
  const id = currentPartner && currentPartner.clientId;
  const known = !!id && (friendsData.some((f) => f.clientId === id)
    || sentRequestsData.some((r) => r.clientId === id));
  const theyAsked = !!id && !known && friendRequestsData.some((r) => r.clientId === id);
  const isFriend = !!id && friendsData.some((f) => f.clientId === id);
  if (known) {
    addFriendBtn.classList.add('added');
    addFriendBtn.disabled = true;
  }
  addFriendBtn.classList.toggle('is-incoming', theyAsked);
  // A greyed "Add friend" said nothing about why it was greyed: say what is
  // true instead - asked and waiting, or already friends.
  const label = t(theyAsked ? 'accept' : isFriend ? 'friends' : known ? 'pending' : 'addFriend');
  addFriendBtn.title = label;
  addFriendBtn.setAttribute('aria-label', theyAsked ? t('acceptFriendFrom', { name: currentPartner.username || t('stranger') }) : label);
  if (addFriendLabel) addFriendLabel.textContent = label;
}

socket.on('friend-request-result', ({ ok, error, accepted, alreadyFriends }) => {
  const fromCallBtn = callAddPending;
  callAddPending = false;
  if (ok && alreadyFriends) showToast(t('alreadyFriendsMsg'), 'info');
  // They had already asked: the server turned this request into an
  // acceptance, whichever button sent it, so say so instead of "Request sent".
  if (ok && accepted) {
    showToast(t('nowFriends'), 'social');
    playFriendAddedSound();
  }
  if (!fromCallBtn || ok || !error) return;
  showError(error);
  // Refused (blocked, restricted, rate-limited): the button went quiet on
  // the tap, so give it back rather than leave it claiming a request exists.
  addFriendBtn.classList.remove('added');
  addFriendBtn.disabled = !(callState === 'connected');
  if (addFriendLabel) addFriendLabel.textContent = t('addFriend');
});

// --- Public friend ID -------------------------------------------------------
// Everyone has one: an account's is permanent, a guest's lasts until the app
// is closed. Typing someone's ID finds them so they can be added without
// having met in a random match.
const myFriendIdEl = document.getElementById('myFriendId');
const myFriendIdNote = document.getElementById('myFriendIdNote');
const copyFriendIdBtn = document.getElementById('copyFriendIdBtn');
const shareFriendIdBtn = document.getElementById('shareFriendIdBtn');
const friendIdSearchForm = document.getElementById('friendIdSearchForm');
const friendIdSearchInput = document.getElementById('friendIdSearchInput');
const friendIdResult = document.getElementById('friendIdResult');
let myFriendId = '';
let friendIdFound = null;
let friendIdAddPending = false;

socket.on('friend-id', ({ friendId, temporary, editable } = {}) => {
  if (typeof friendId !== 'string' || !friendId) return;
  myFriendId = friendId;
  myFriendIdEditable = !!editable;
  renderIdEditor();
  if (myProfileIsOpen()) renderMyProfileCard();
  myFriendIdEl.textContent = friendId;
  // The empty friends list offers "Share my ID", disabled until there is one.
  if (friendsSynced && !friendsData.length) renderFriendsList();
  myFriendIdNote.classList.toggle('hidden', !temporary);
  copyFriendIdBtn.disabled = false;
  shareFriendIdBtn.disabled = false;
});

// --- Your ID, editable ----------------------------------------------------
// Every account has a unique public ID like "alex#1234" (a guest has a
// temporary one). It is shown on every profile, and its owner can change it
// here to any ID nobody else has. Lives in the Profile section, so it is in
// Settings > Profile and in the My profile sheet alike.
let myFriendIdEditable = false;
let idEditor = null;
function renderIdEditor() {
  const group = document.querySelector('#settingsPane-profile .tl-set-group');
  if (!group && !idEditor) return;
  if (!idEditor) {
    idEditor = document.createElement('div');
    idEditor.className = 'tl-set-control tl-set-control-stack id-editor';
    idEditor.innerHTML = `<label class="tl-set-label" for="idEditorInput"></label>
      <div class="tl-set-field">
        <input type="text" id="idEditorInput" class="search-input" maxlength="21" autocomplete="off" autocapitalize="none" spellcheck="false" />
        <button type="button" id="idEditorSave"></button>
      </div>
      <p class="tl-field-note id-editor-note"></p>`;
    const nameControl = document.getElementById('tempUsernameInput');
    const after = nameControl && nameControl.closest('.tl-set-control');
    if (after) after.after(idEditor); else group.appendChild(idEditor);
    const input = idEditor.querySelector('input');
    const save = idEditor.querySelector('button');
    if (window.TalkLiveSocial) window.TalkLiveSocial.maskIdInput(input);
    const submit = () => {
      const v = input.value.trim();
      if (!v || v.toLowerCase() === myFriendId.toLowerCase()) return;
      // A tap while the socket is down, or a reply that never comes, used to
      // leave the button greyed out and the old ID in place with no word why.
      if (!socket.connected) { idEditorError(t('errNoConnection')); return; }
      save.disabled = true;
      socket.emit('set-handle', { handle: v });
      clearTimeout(idEditorTimer);
      idEditorTimer = setTimeout(() => idEditorError(t('errNoServerReply')), 10000);
    };
    save.addEventListener('click', submit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    input.addEventListener('input', () => {
      save.disabled = !input.value.trim() || input.value.trim().toLowerCase() === myFriendId.toLowerCase();
      idEditor.querySelector('.id-editor-note').classList.remove('is-error');
      idEditor.querySelector('.id-editor-note').textContent = t('idHint');
    });
  }
  const input = idEditor.querySelector('input');
  const save = idEditor.querySelector('button');
  const note = idEditor.querySelector('.id-editor-note');
  idEditor.querySelector('label').textContent = t('yourFriendId');
  save.textContent = t('saveId');
  input.placeholder = 'name#1234';
  if (document.activeElement !== input) input.value = myFriendId || '';
  input.disabled = !myFriendIdEditable;
  // Re-rendered on every reconnect: an ID typed but not yet saved stays
  // saveable instead of the button going grey under it.
  save.disabled = !input.value.trim() || input.value.trim().toLowerCase() === (myFriendId || '').toLowerCase();
  save.classList.toggle('hidden', !myFriendIdEditable);
  note.classList.remove('is-error');
  note.textContent = myFriendIdEditable ? t('idHint') : t('idSignInHint');
}
let idEditorTimer = null;
function idEditorError(text) {
  clearTimeout(idEditorTimer);
  if (!idEditor) return;
  const note = idEditor.querySelector('.id-editor-note');
  idEditor.querySelector('button').disabled = false;
  note.classList.add('is-error');
  note.textContent = text;
}
socket.on('set-handle-result', ({ ok, error, friendId, unchanged } = {}) => {
  clearTimeout(idEditorTimer);
  if (!idEditor) return;
  const note = idEditor.querySelector('.id-editor-note');
  const save = idEditor.querySelector('button');
  if (ok) {
    if (friendId) {
      myFriendId = friendId;
      myFriendIdEl.textContent = friendId;
      if (myProfileIsOpen()) renderMyProfileCard();
    }
    idEditor.querySelector('input').value = myFriendId;
    save.disabled = true;
    note.classList.remove('is-error');
    note.textContent = t('idHint');
    if (!unchanged) showToast(t('idSaved', { id: myFriendId }), 'success');
    return;
  }
  // "Already in use" and format problems are said right under the box.
  idEditorError(error || 'Could not save that ID.');
});

// The link opens TalkLive with this ID already looked up, one tap from
// "Add friend" - so an ID can be posted anywhere (a bio, a group chat).
shareFriendIdBtn.addEventListener('click', async () => {
  if (!myFriendId) return;
  const url = `${location.origin}/add/${encodeURIComponent(myFriendId)}`;
  const text = t('friendIdShareText', { id: myFriendId });
  if (navigator.share) {
    try {
      await navigator.share({ title: 'TalkLive', text, url });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return; // the person closed the sheet
    }
  }
  try {
    await navigator.clipboard.writeText(`${text} ${url}`);
    showToast(t('friendIdLinkCopied'), 'info');
  } catch (e) {
    window.prompt(t('friendIdShareText', { id: myFriendId }), url);
  }
});

// Arrived through someone's /add/<ID> link: open Friends with it looked up.
// The search needs a registered socket, so it waits for the first successful
// registration.
let pendingAddFriendId = null;
try { pendingAddFriendId = new URLSearchParams(location.search).get('add'); } catch (e) { /* old browser */ }
if (pendingAddFriendId) {
  pendingAddFriendId = pendingAddFriendId.slice(0, 16);
  history.replaceState(history.state, '', '/');
  friendIdSearchInput.value = pendingAddFriendId;
  const onRegistered = ({ ok } = {}) => {
    if (!ok) return;
    socket.off('register-result', onRegistered);
    openSidePanel(friendsDropdown, friendsOverlay);
    showFriendsTab('friends');
    socket.emit('find-by-friend-id', { friendId: pendingAddFriendId });
  };
  socket.on('register-result', onRegistered);
}

copyFriendIdBtn.addEventListener('click', async () => {
  if (!myFriendId) return;
  try {
    await navigator.clipboard.writeText(myFriendId);
    showToast(t('friendIdCopied'), 'info');
  } catch (e) {
    // No clipboard access (insecure context, denied): select it instead.
    const range = document.createRange();
    range.selectNodeContents(myFriendIdEl);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }
});

friendIdSearchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const query = friendIdSearchInput.value.trim();
  if (!query) return friendIdSearchInput.focus();
  if (isOwnFriendId(query)) { showFriendIdIsYou(); return; }
  socket.emit('find-by-friend-id', { friendId: query });
});

// The action follows where the two of you stand, as on a profile: a friend
// gets Message (it used to say "Chat" and open the profile instead), someone
// who already asked you gets Accept, and a request you sent can be taken back.
function renderFriendIdResult() {
  const user = friendIdFound;
  if (!user) return;
  const relation = relationTo(user.clientId);
  const btn = (act, cls, key) => `<button type="button" class="btn ${cls}" data-act="${act}">${escapeHtml(t(key))}</button>`;
  const action = relation === 'friend' ? btn('chat', 'btn-secondary', 'message')
    : relation === 'incoming' ? btn('accept', 'btn-primary', 'acceptRequest')
      : relation === 'pending' ? btn('cancel', 'btn-secondary', 'cancelRequest')
        : btn('add', 'btn-primary', 'addFriend');
  const status = relation === 'friend' ? t('profileRelation_friend')
    : relation === 'pending' ? t('profileRelation_pending')
      : relation === 'incoming' ? t('profileRelation_incoming') : '';
  const sub = [user.friendId, status, user.temporary ? t('friendIdGuest') : '', user.online ? t('online') : '']
    .filter(Boolean).join(' · ');
  friendIdResult.classList.remove('hidden', 'is-error');
  friendIdResult.innerHTML = `<button type="button" class="friend-id-result-face" data-act="profile" aria-label="${escapeHtml(t('openProfile'))}">${genderIcon(user.avatar, 36)}</button>
    <span class="friend-id-result-who"><strong>${getFlagImg(user.countryCode)} ${escapeHtml(labelForClientId(user.clientId, user.username))}</strong><small>${escapeHtml(sub)}</small></span>
    ${action}`;
}

function isOwnFriendId(query) {
  const norm = (v) => String(v || '').trim().replace(/^@/, '').toLowerCase();
  return !!myFriendId && norm(query) === norm(myFriendId);
}
function showFriendIdIsYou() {
  friendIdFound = null;
  friendIdResult.classList.remove('hidden');
  friendIdResult.classList.add('is-error');
  friendIdResult.textContent = t('friendIdThatIsYou');
}

function clearFriendIdResult() {
  friendIdFound = null;
  friendIdResult.classList.add('hidden');
  friendIdResult.classList.remove('is-error');
  friendIdResult.innerHTML = '';
}

// An emptied box is a finished search: the old result (or error) under it
// read as the answer to whatever gets typed next.
friendIdSearchInput.addEventListener('input', () => {
  if (!friendIdSearchInput.value.trim()) clearFriendIdResult();
});

socket.on('find-by-friend-id-result', ({ ok, error, user } = {}) => {
  if (ok && user && user.clientId === getClientId()) { showFriendIdIsYou(); return; }
  friendIdFound = ok && user ? user : null;
  if (!friendIdFound) {
    friendIdResult.classList.remove('hidden');
    friendIdResult.classList.add('is-error');
    friendIdResult.textContent = error || '';
    return;
  }
  renderFriendIdResult();
});

friendIdResult.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn || !friendIdFound) return;
  const id = friendIdFound.clientId;
  if (btn.dataset.act === 'profile') {
    openUserProfile(personById(id, friendIdFound));
    return;
  }
  if (btn.dataset.act === 'chat') {
    openFriendChat(id);
    return;
  }
  if (btn.dataset.act === 'accept') {
    socket.emit('friend-request-respond', { fromClientId: id, accept: true });
    btn.disabled = true;
    return;
  }
  if (btn.dataset.act === 'cancel') {
    cancelFriendRequest(id);
    renderFriendIdResult();
    return;
  }
  btn.disabled = true;
  friendIdAddPending = true;
  socket.emit('friend-request', { targetClientId: friendIdFound.clientId, friendId: friendIdFound.friendId });
});

socket.on('friend-request-result', ({ ok, sent } = {}) => {
  if (!friendIdFound) return;
  if (friendIdAddPending && ok && sent) showToast(t('friendRequestSent'), 'success');
  friendIdAddPending = false;
  // The state-sync that follows updates the relation; this re-enables the
  // button when the request was refused.
  renderFriendIdResult();
});

socket.on('state-sync', () => { if (friendIdFound) renderFriendIdResult(); });

let lastFocusedBeforeModal = null;
// Long legal text is not shipped in the page. A .policy-remote[data-policy-src]
// block is filled from that standalone page the first time its dialog opens,
// so the text shown here is always the one published there. If the fetch
// fails the block keeps its link to the page, which is the same text.
function loadPolicyText(modal) {
  modal.querySelectorAll('.policy-remote[data-policy-src]').forEach((slot) => {
    if (slot.dataset.policyState) return;
    slot.dataset.policyState = 'loading';
    fetch(slot.dataset.policySrc, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((html) => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const main = doc.querySelector('main');
        if (!main) throw new Error('no <main>');
        // The page's own furniture has no place inside the dialog.
        main.querySelectorAll('h1, .page-art, .blog-cta, script').forEach((el) => el.remove());
        const frag = document.createDocumentFragment();
        [...main.childNodes].forEach((node) => frag.appendChild(document.importNode(node, true)));
        slot.replaceChildren(frag);
        slot.dataset.policyState = 'loaded';
      })
      .catch(() => { slot.dataset.policyState = ''; });
  });
}

function openModal(modal) {
  modal.classList.remove('hidden');
  loadPolicyText(modal);
  // Move focus into dialogs so keyboard/screen-reader users land inside them,
  // and remember where to return focus on close.
  if (modal.classList.contains('modal-overlay')) {
    lastFocusedBeforeModal = document.activeElement;
    const focusTarget = modal.querySelector('input:not([type="hidden"]):not(:disabled), .btn, button');
    if (focusTarget) focusTarget.focus();
  }
  updateScrollLock();
}

function closeModal(modal) {
  const wasOpen = !modal.classList.contains('hidden');
  modal.classList.add('hidden');
  if (wasOpen && modal.classList.contains('modal-overlay') && lastFocusedBeforeModal && document.body.contains(lastFocusedBeforeModal)) {
    lastFocusedBeforeModal.focus();
    lastFocusedBeforeModal = null;
  }
  updateScrollLock();
}

openTermsLink.addEventListener('click', () => openModal(termsModal));
closeTermsBtn.addEventListener('click', () => closeModal(termsModal));

[termsModal].forEach((modal) => {
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal(modal);
  });
});

friendsOverlay.addEventListener('click', () => {
  closeSidePanel(friendsDropdown, friendsOverlay);
  updateScrollLock();
});
friendProfileOverlay.addEventListener('click', () => {
  // A pending friend request must be answered with its buttons (or the close
  // button): a stray tap on the backdrop must not make it vanish.
  if (activeProfileFriendId && relationTo(activeProfileFriendId) === 'incoming') return;
  dismissFriendProfile();
});
friendChatOverlay.addEventListener('click', () => {
  closeSidePanel(friendChatModal, friendChatOverlay);
  activeFriendChatId = null;
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  // One press, one layer. This used to close every open thing at once, so
  // Escape out of a friend's chat also shut the friends list behind it and
  // the settings screen behind that - one keystroke and four screens of
  // navigation gone. closeTopmostLayer() is the same precedence the phone's
  // Back button uses, so the two now agree about what "back" means.
  // Declared below this handler, but only ever read here at event time.
  if (!ageConsentModal.classList.contains('hidden')) { dismissAgeConsent(); return; }
  closeTopmostLayer();
});

// --- Account (persisted server-side; a durable session token in localStorage
// keeps the user signed in across reloads, restarts and deploys) ---
// Header auth belongs to the Tap-to-Talk landing screen only. Once the user is
// on the call screen (/call) the top bar is for the conversation, and signing
// in is still one tap away inside Settings - which is where it lived before.
function onLandingScreen() {
  return callPanel.classList.contains('hidden');
}
function renderHeaderAuthVisibility() {
  const landing = onLandingScreen();
  headerAuth.classList.toggle('hidden', !landing || !!accountNickname);
  // Signed out on the landing screen there is one control: Sign in. The face
  // appears once signed in, and in a call (guests have a profile there too).
  headerAccountBtn.classList.toggle('hidden', landing && !accountNickname);
  headerSettingsBtn.classList.toggle('hidden', landing);
  renderHeaderAccountFace();
  if (headerLinkProfileBtn) {
    headerLinkProfileBtn.classList.toggle('hidden', !landing || !profileWorthLinking());
  }
}

// The button wears the avatar you actually picked - the animal, or the
// gendered bust - rather than a generic outline of a person. A face you chose
// is the only thing in that corner worth recognising at a glance.
function renderHeaderAccountFace() {
  const face = document.getElementById('headerAccountAvatar');
  const name = document.getElementById('headerAccountName');
  if (face && myAvatar) face.innerHTML = avatarFaceHtml(myAvatar, 30);
  if (name) name.textContent = accountNickname || '';
  headerAccountBtn.classList.toggle('is-icon', !accountNickname);
  if (myProfileIsOpen()) renderMyProfileCard();
}

function renderAccountState() {
  if (accountNickname) {
    accountLoggedOut.classList.add('hidden');
    accountLoggedIn.classList.remove('hidden');
    accountNicknameDisplay.textContent = accountNickname;
    renderRecoveryEmailState();

    // Signed in: the account controls replace the Sign in / Register pair,
    // and the log-in page (which only signs in) has nothing left to do.
    sidePanelAuth.classList.add('hidden');
    if (authPageIsOpen() && authDone.classList.contains('hidden')) closeAuthPage();
  } else {
    if (authDone.classList.contains('hidden')) accountLoggedOut.classList.remove('hidden');
    accountLoggedIn.classList.add('hidden');

    sidePanelAuth.classList.remove('hidden');
  }
  renderHeaderAuthVisibility();
  renderAvatarGrid();
  renderSettingsIdentity();
  renderLinkProfilePrompts();
  renderSettingsProfileRow();
}

// --- "Keep this profile": linking the anonymous profile to an account -------
// Everything a user builds here - their name, their friends, their chat
// history - hangs off a clientId that exists only in this browser's storage,
// so clearing site data or picking up another phone loses all of it. An
// account is the only way to keep it, and these prompts are how we say so: a
// pill in the header, a banner above the friends list, and a card on the
// sign-up form showing exactly what the new account will inherit.
//
// Shown only while there is something to lose and no account to lose it to.

function profileDisplayName() {
  return accountNickname || tempUsername || (myProfile && myProfile.username) || '';
}

// A profile worth keeping: one that has friends, or a name the user chose.
// Prompting someone who has done neither is nagging, not helping.
function profileWorthLinking() {
  return false;
}

function formatProfileCreated(ts) {
  try {
    return new Date(ts).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch (e) {
    return new Date(ts).toDateString();
  }
}

function renderLinkProfilePrompts() {
  // A guest's friends and history no longer move into an account (accounts
  // keep their own profile), so there is nothing to "save" by signing up.
  const show = false;
  if (headerLinkProfileBtn) {
    // The header pill belongs to the landing screen only - mid-call the top
    // bar is the conversation's, exactly as the sign-in buttons are.
    headerLinkProfileBtn.classList.toggle('hidden', !show || !onLandingScreen());
  }
  if (linkProfileBanner) linkProfileBanner.classList.toggle('hidden', !show);
}

if (headerLinkProfileBtn) {
  headerLinkProfileBtn.addEventListener('click', () => openAuthPage('signup'));
}
if (linkProfileBanner) {
  linkProfileBanner.addEventListener('click', () => {
    closeSidePanel(friendsDropdown, friendsOverlay);
    openAuthPage('signup');
  });
}

// --- "They dropped out" ----------------------------------------------------
// Someone whose connection died has not rejected you, and often comes straight
// back - so say which of the two happened, in the call and in a friend chat
// alike, instead of leaving the other person staring at a dead screen.

function showPeerGone(name, waiting) {
  if (!peerGoneBanner) return;
  peerGoneTitle.textContent = t(waiting ? 'peerWentOffline' : 'peerDisconnected', { name: name || t('stranger') });
  peerGoneSub.textContent = t(waiting ? 'peerWaitingBack' : 'peerDisconnectedSub');
  // While they may still come back, the person waiting can always walk away.
  peerGoneBanner.classList.toggle('is-waiting', !!waiting);
  if (peerGoneLeaveBtn) peerGoneLeaveBtn.classList.toggle('hidden', !waiting);
  peerGoneBanner.classList.remove('hidden');
}

function hidePeerGone() {
  if (peerGoneBanner) peerGoneBanner.classList.add('hidden');
}

// The friend whose chat is open going offline mid-conversation. Only ever
// shown for that transition: opening a chat with someone who was already
// offline is ordinary, and does not need announcing.
let friendChatWasOnline = false;

function renderFriendChatPresence() {
  if (!friendChatPresence) return;
  if (!activeFriendChatId || !friendChatModal.classList.contains('open')) {
    friendChatPresence.classList.add('hidden');
    return;
  }
  const friend = friendsData.find((f) => f.clientId === activeFriendChatId);
  const online = !!(friend && friend.online);
  if (online) {
    friendChatWasOnline = true;
    friendChatPresence.classList.add('hidden');
    return;
  }
  if (!friendChatWasOnline) return;
  friendChatPresenceTitle.textContent = t('peerDisconnected', { name: friendLabel(friend) || t('stranger') });
  friendChatPresenceSub.textContent = t('peerDisconnectedChatSub');
  friendChatPresence.classList.remove('hidden');
}

// --- Settings rows: who you are, the Shop, and Billing ---------------------

// The avatar this user is wearing: their spirit animal if they picked one,
// otherwise the plain gender silhouette.
function myAvatarIcon(size, plus) {
  if (myAvatar) return avatarFaceHtml(myAvatar, size, plus);
  return (myAnimal && typeof Animals !== 'undefined' && Animals)
    ? Animals.icon(myAnimal, size)
    : genderIcon(myAvatar, size);
}

function renderSettingsProfileRow() {
  if (!settingsProfileRow) return;
  settingsProfileAvatar.innerHTML = `${myAvatarIcon(52)}<span class="settings-row-online" aria-hidden="true"></span>`;
  settingsProfileName.textContent = profileDisplayName() || t('linkProfileAnonymous');
  const created = profileCreatedAt();
  settingsProfileJoined.textContent = created
    ? t('joinedOn', { date: formatProfileCreated(created) })
    : t(accountNickname ? 'settingsRowAccount' : 'settingsRowGuest');
}

// --- Shop ------------------------------------------------------------------
// Passes: every Plus feature for 1, 7 or 15 days, one-time payment. They are
// bought in the Android app through Google Play (the same prices as /pricing);
// the Play link below the tiers is the only buy button.
const SHOP_PASSES = [
  { id: 'd1', days: 1, price: '' },
  { id: 'd7', days: 7, price: '' },
  { id: 'd15', days: 15, price: '' },
];
let selectedPassId = 'd7';

// Plus prices for the visitor's country (server/pricing.js), fetched once. The
// server computes the struck-through "compare at" amounts; nothing is worked
// out here.
let plusPricing = null;
function loadPlusPricing() {
  if (!plusPricing) plusPricing = fetch('/pricing.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return plusPricing;
}
// A struck-through price with a spoken "was ...", so it does not rely on the line alone.
function wasHtml(label) {
  return `<s aria-hidden="true">${escapeHtml(label)}</s><span class="sr-only">${escapeHtml(t('plusWas', { price: label }))}</span>`;
}

function renderPasses() {
  const wrap = document.getElementById('passTiers');
  if (!wrap) return;
  wrap.innerHTML = '';
  SHOP_PASSES.forEach((p) => {
    const on = p.id === selectedPassId;
    const tier = document.createElement('button');
    tier.type = 'button';
    tier.className = 'pass-row pass-' + p.id + (on ? ' is-selected' : '');
    tier.setAttribute('role', 'radio');
    tier.setAttribute('aria-checked', on ? 'true' : 'false');
    tier.innerHTML = `
      <span class="pass-radio" aria-hidden="true"></span>
      <span class="pass-row-main">
        <span class="pass-row-title">${escapeHtml(t('passName', { days: p.days }))}${p.save ? `<em class="pass-badge">${escapeHtml(t('plusSaveDays', { n: p.save }))}</em>` : ''}</span>
        <span class="pass-row-sub">${escapeHtml(t('passAllPlus'))}</span>
      </span>
      <span class="pass-row-price"><strong class="${p.price ? '' : 'tl-skel'}">${p.price ? escapeHtml(p.price) : '&nbsp;'}</strong>${p.was ? wasHtml(p.was) : ''}</span>
    `;
    tier.addEventListener('click', () => {
      selectedPassId = p.id;
      renderPasses();
    });
    wrap.appendChild(tier);
  });
}

// The website cannot sell Plus (it is bought in the Android app); the pricing
// page shows prices and the Play link, so every "get Plus" button goes there.
function plusGo() {
  if (shopModal) closeModal(shopModal);
  openPlusPopup();
}

let shopPriced = false;
function openShop() {
  // The website has no shop any more: Plus and passes are sold in the app.
  if (!shopModal) { openPlusPopup(); return; }
  renderPasses();
  openModal(shopModal);
  if (shopPriced) return;
  shopPriced = true;
  loadPlusPricing().then((p) => {
    if (!p) { shopPriced = false; plusPricing = null; return; }
    (p.passes || []).forEach((it, i) => {
      if (!SHOP_PASSES[i]) return;
      SHOP_PASSES[i].price = it.label;
      SHOP_PASSES[i].was = it.compareAt ? it.compareAt.label : '';
      SHOP_PASSES[i].save = it.compareAt ? it.compareAt.savePercent : 0;
    });
    renderPasses();
  });
}

if (settingsShopRow) settingsShopRow.addEventListener('click', openShop);
{
  const link = document.getElementById('shopAppLink');
  if (link) link.addEventListener('click', () => { trackGrowthEvent('premium_upsell_click'); openPlusPopup(); });
}
if (closeShopBtn) closeShopBtn.addEventListener('click', () => closeModal(shopModal));

// --- Billing ---------------------------------------------------------------
const PLAY_MANAGE_URL = 'https://play.google.com/store/account/subscriptions?sku=talklive_plus&package=app.talklive';
function renderBilling() {
  if (!billingEmailValue) return;
  billingEmailValue.textContent = accountEmail || t('billingEmailNone');
  // The true state of Plus on this profile, as the server reports it.
  const val = document.getElementById('billingPlusValue');
  const hint = document.getElementById('billingPlusHint');
  const manage = document.getElementById('billingManageLink');
  if (!val || !hint) return;
  const date = (ms) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  const info = premiumInfoState;
  let v = t('billingPlusNone');
  let h = t('billingPlusNoneHint');
  let showManage = false;
  if (isPremiumUser) {
    v = premiumUntil ? t('billingPlusUntil', { date: date(premiumUntil) }) : t('billingPlusActive');
    const d = premiumUntil ? date(premiumUntil) : '';
    if (info.source === 'play') {
      h = t(info.state === 'grace' ? 'billingHintGrace' : info.renews ? 'billingHintRenews' : 'billingHintEnding', { date: d });
      showManage = true;
    } else if (info.source === 'pass') h = t('billingHintPass', { date: d });
    else if (info.source === 'earlier') h = t('billingHintEarlier', { date: d });
    else h = premiumUntil ? t('billingHintGranted', { date: d }) : t('billingHintGrantedForever');
  } else if (info.state === 'expired' && info.until) {
    v = t('billingPlusExpired');
    h = t('billingPlusExpiredHint', { date: date(info.until) });
  }
  val.textContent = v;
  hint.textContent = h;
  if (manage) { manage.hidden = !showManage; manage.href = PLAY_MANAGE_URL; }
}

function openBilling() {
  renderBilling();
  openModal(billingModal);
}

if (settingsBillingRow) settingsBillingRow.addEventListener('click', openBilling);
if (closeBillingBtn) closeBillingBtn.addEventListener('click', () => closeModal(billingModal));

// --- "Receive incoming calls" ----------------------------------------------
// Off means friends can still message, they just can't ring this device; the
// server refuses their call-back rather than this client silently ignoring it,
// so the caller is told instead of listening to a phone that never rings.
let acceptCallsEnabled = localStorage.getItem('talklive_accept_calls') !== 'off';

function renderAcceptCalls() {
  if (acceptCallsCheckbox) acceptCallsCheckbox.checked = acceptCallsEnabled;
}

if (acceptCallsCheckbox) {
  acceptCallsCheckbox.addEventListener('change', () => {
    acceptCallsEnabled = acceptCallsCheckbox.checked;
    localStorage.setItem('talklive_accept_calls', acceptCallsEnabled ? 'on' : 'off');
    socket.emit('set-call-availability', { accept: acceptCallsEnabled });
    showToast(acceptCallsEnabled ? t('acceptCallsOn') : t('acceptCallsOff'), acceptCallsEnabled ? 'success' : 'neutral');
    vibrate(15);
  });
}

// --- Lightweight toast for brief confirmations (settings, copy, etc.) ---
let toastTimer = null;
// The toast and the outgoing "Calling..." pill share the top-center spot;
// while the pill is up, the toast drops just below it instead of covering it.
let callingPill = null;
function placeToast() {
  const el = document.getElementById('tlToast');
  if (!el) return;
  const pillUp = callingPill && callingPill.classList.contains('show');
  // offsetTop ignores the pill's slide-in transform, so this is where it lands,
  // not where it is mid-animation (still above the screen).
  if (pillUp) { el.style.top = `${callingPill.offsetTop + callingPill.offsetHeight + 8}px`; return; }
  // The dev / announcement strip sits at the very top of the page, which is
  // exactly where toasts land: "Friend request sent" was printed on top of the
  // banner's text. Drop below whichever strip is still on screen.
  let below = 0;
  document.querySelectorAll('.tl-devbanner:not([hidden])').forEach((bar) => {
    below = Math.max(below, bar.getBoundingClientRect().bottom);
  });
  el.style.top = below > 0 ? `${Math.round(below) + 8}px` : '';
}

// tone: success | info | warn | error | social | plus | neutral (default).
let toastTap = null;
// `onTap` makes the toast a shortcut (a new message opens its chat).
function showToast(msg, tone, onTap) {
  let el = document.getElementById('tlToast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'tlToast';
    el.className = 'tl-toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.addEventListener('click', () => {
      if (!toastTap) return;
      const run = toastTap;
      toastTap = null;
      el.classList.remove('show', 'is-tappable');
      run();
    });
    document.body.appendChild(el);
  }
  // Toasts read as labels, not sentences: drop a lone trailing full stop.
  const text = String(msg || '').replace(/([^.])[.。।۔]$/, '$1');
  if (!text) return;
  el.textContent = text;
  el.dataset.tone = tone || 'neutral';
  toastTap = typeof onTap === 'function' ? onTap : null;
  el.classList.toggle('is-tappable', !!toastTap);
  placeToast();
  el.classList.add('show');
  clearTimeout(toastTimer);
  // Short confirmations get out of the way fast; longer ones stay readable.
  toastTimer = setTimeout(() => el.classList.remove('show'), Math.min(4000, 1300 + text.length * 45));
}

// --- Settings: temporary username, categories, feedback ---
const tempUsernameInput = document.getElementById('tempUsernameInput');
const saveTempNameBtn = document.getElementById('saveTempNameBtn');
const settingsAccordion = document.getElementById('settingsAccordion');
const feedbackBtn = document.getElementById('feedbackBtn');
const settingsTermsBtn = document.getElementById('settingsTermsBtn');
const feedbackModal = document.getElementById('feedbackModal');
const closeFeedbackBtn = document.getElementById('closeFeedbackBtn');
const feedbackInput = document.getElementById('feedbackInput');
const feedbackSendBtn = document.getElementById('feedbackSendBtn');

// Your name is your name, account or not. This field used to grey itself out
// the moment you signed in, sending you to the Account dialog for the one thing
// the settings page is most obviously for; now it edits whichever name you
// actually have - the account nickname if you are signed in, the local one if
// you are not - and Save does the right thing either way.
// The Save name button is only enabled when the field holds a new, non-empty
// name different from what's already saved - so it greys out right after saving.
function currentDisplayName() {
  return accountNickname || tempUsername || '';
}

// The result of Save, said right under the field: a toast alone was easy to
// miss (or hidden behind the settings screen), which read as "nothing happened".
function setNameStatus(text, tone) {
  const el = document.getElementById('tempNameStatus');
  if (!el) return;
  el.textContent = text || '';
  el.style.color = tone === 'error' ? 'var(--danger, #ff6b6b)' : tone === 'success' ? 'var(--green, #2ed47a)' : '';
}

function syncSaveNameBtn() {
  if (!saveTempNameBtn || !tempUsernameInput) return;
  const val = tempUsernameInput.value.trim();
  saveTempNameBtn.disabled = !(val.length > 0 && val !== currentDisplayName());
}

function renderSettingsIdentity() {
  if (tempUsernameInput && document.activeElement !== tempUsernameInput) {
    tempUsernameInput.value = currentDisplayName();
    tempUsernameInput.disabled = false;
    // No chosen name yet: show the one the server gave out, which is what
    // everyone this user meets actually sees - an empty box hid it.
    tempUsernameInput.placeholder = (myProfile && myProfile.username) || t('tempUsernamePlaceholder');
  }
  syncSaveNameBtn();
}

if (tempUsernameInput) {
  tempUsernameInput.addEventListener('input', () => { setNameStatus(''); syncSaveNameBtn(); });
  // Enter saves, the same as tapping the button next to it.
  tempUsernameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && saveTempNameBtn && !saveTempNameBtn.disabled) {
      e.preventDefault();
      saveTempNameBtn.click();
    }
  });
}

// Set while a nickname change is in flight from this panel, so the reply lands
// as a toast here instead of a status line in the account dialog nobody opened.
let nicknameSaveFromSettings = false;

if (saveTempNameBtn) {
  saveTempNameBtn.addEventListener('click', () => {
    if (!tempUsernameInput.value.trim()) return;
    // Emoji, symbols and invisible characters broke rows and badges for
    // everyone who met this user; say what is wrong before anything is sent.
    const nick = window.TalkLiveNickname ? window.TalkLiveNickname.check(tempUsernameInput.value) : { ok: true, value: tempUsernameInput.value.trim() };
    if (!nick.ok) {
      setNameStatus(t(nick.error), 'error');
      showToast(t(nick.error), 'error');
      tempUsernameInput.focus();
      return;
    }
    const val = nick.value;
    if (val === currentDisplayName()) { setNameStatus(t('nameSavedInline'), 'success'); return; }
    tempUsernameInput.value = val;
    vibrate(15);
    if (accountNickname) {
      // Signed in: the account owns the name, so the server has to agree.
      nicknameSaveFromSettings = true;
      saveTempNameBtn.disabled = true;
      setNameStatus(t('nameSaving'));
      if (!socket.connected) {
        nicknameSaveFromSettings = false;
        setNameStatus(t('errNoConnection'), 'error');
        syncSaveNameBtn();
        return;
      }
      socket.emit('update-nickname', { nickname: val });
      setTimeout(() => {
        if (!nicknameSaveFromSettings) return;
        nicknameSaveFromSettings = false;
        setNameStatus(t('errNoServerReply'), 'error');
        syncSaveNameBtn();
      }, 10000);
      return;
    }
    tempUsername = val;
    localStorage.setItem('talklive_tempname', val);
    // Push it to the server for the current/next match.
    registerProfile();
    showToast(t('tempNameSaved'), 'success');
    setNameStatus(t('nameSavedInline'), 'success');
    renderSettingsProfileRow();
    renderLinkProfilePrompts();
    // Grey the button out until the name is edited again.
    syncSaveNameBtn();
  });
}

// One-tap expanding accordion categories. Only one open at a time keeps it tidy.
if (settingsAccordion) {
  settingsAccordion.addEventListener('click', (e) => {
    const header = e.target.closest('.acc-header');
    if (!header) return;
    const item = header.parentElement;
    const isOpen = header.getAttribute('aria-expanded') === 'true';
    settingsAccordion.querySelectorAll('.acc-header').forEach((h) => {
      h.setAttribute('aria-expanded', 'false');
      h.parentElement.classList.remove('open');
    });
    if (!isOpen) {
      header.setAttribute('aria-expanded', 'true');
      item.classList.add('open');
    }
  });
  // Reflect the initial aria-expanded state in the classes.
  settingsAccordion.querySelectorAll('.acc-header').forEach((h) => {
    if (h.getAttribute('aria-expanded') === 'true') h.parentElement.classList.add('open');
  });
}

// Feedback for Improvement
if (feedbackBtn) {
  feedbackBtn.addEventListener('click', () => { feedbackInput.value = ''; openModal(feedbackModal); });
  closeFeedbackBtn.addEventListener('click', () => closeModal(feedbackModal));
  feedbackModal.addEventListener('click', (e) => { if (e.target === feedbackModal) closeModal(feedbackModal); });
  feedbackSendBtn.addEventListener('click', () => {
    const text = feedbackInput.value.trim().slice(0, 1000);
    if (!text) { showToast(t('feedbackEmpty'), 'warn'); return; }
    socket.emit('feedback', { text });
    closeModal(feedbackModal);
    showToast(t('feedbackThanks'), 'success');
    vibrate(20);
  });
}
if (settingsTermsBtn) settingsTermsBtn.addEventListener('click', () => openModal(termsModal));



// --- Avatar picker: every face and animal in one scrollable grid ---
// A tap used to be the save: the face changed everywhere before you had
// decided it was the one, and a stray tap while scrolling the grid was a new
// face for everyone who knows you. The grid now holds a pending choice and
// Save commits it - the same shape as the name field above it.
let pendingAvatar = myAvatar;

function renderAvatarGrid() {
  if (!avatarGrid) return;
  // Rebuilding empties each row, which would throw its scroll back to the
  // start on every tap; keep the user where they were.
  const keepScroll = {};
  avatarGrid.querySelectorAll('.avatar-grid').forEach((row) => { keepScroll[row.dataset.cat] = row.scrollLeft; });
  avatarGrid.innerHTML = '';
  [
    ['basic', 'avatarBasic', AVATAR_IDS.male.concat(AVATAR_IDS.female)],
    ['personality', 'avatarPersonality', pickerCharacters()],
    ['animals', 'animals', pickerAnimals()],
  ].forEach(([cat, labelKey, ids]) => {
    if (!ids.length) return;
    const section = document.createElement('div');
    section.className = 'avatar-group';
    const heading = document.createElement('span');
    heading.className = 'avatar-group-label';
    heading.textContent = t(labelKey);
    const row = document.createElement('div');
    row.className = 'avatar-grid avatar-grid-all';
    row.dataset.cat = cat;
    ids.forEach((id) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `avatar-option${pendingAvatar === id ? ' selected' : ''}`;
      btn.dataset.avatar = id;
      const animal = animalAvatarId(id);
      const character = characterAvatarId(id);
      const label = character ? window.TalkLiveCharacters.name(character)
        : (animal && window.TalkLiveAnimals ? window.TalkLiveAnimals.name(animal) : '');
      btn.setAttribute('aria-label', label || t('avatar'));
      btn.innerHTML = avatarFaceHtml(id, 52)
        + (label ? `<span class="avatar-option-name">${escapeHtml(label)}</span>` : '');
      decorateSpecialTile(btn, id);
      row.appendChild(btn);
    });
    section.append(heading, row);
    avatarGrid.appendChild(section);
    if (keepScroll[cat]) row.scrollLeft = keepScroll[cat];
  });
  }

// Opening the picker scrolls your current face into view inside its row.
function revealSelectedAvatar() {
  if (!avatarGrid) return;
  avatarGrid.querySelectorAll('.avatar-grid').forEach((row) => { row.scrollLeft = 0; });
  const sel = avatarGrid.querySelector('.avatar-option.selected');
  if (!sel) return;
  const row = sel.parentElement;
  // Measured from the rects so it lands right in RTL too, where scrollLeft
  // runs negative.
  row.scrollLeft += sel.getBoundingClientRect().left
    - row.getBoundingClientRect().left - 8;
}

// A tap in the Edit profile grid only previews: the face on the live card
// changes at once, and Save (profile-ui.js) decides whether it may be worn.
avatarGrid.addEventListener('click', (e) => {
  const option = e.target.closest('.avatar-option');
  if (!option) return;
  if (blockLockedSpecial(option.dataset.avatar)) return;
  pendingAvatar = option.dataset.avatar;
  renderAvatarGrid();          // move the tick to the one just picked
  document.dispatchEvent(new CustomEvent('tl-avatar-preview', { detail: pendingAvatar }));
  vibrate(8);
});

// Wearing a face for real. Plus faces need Plus and the three level faces need
// their level; the server checks again, this is so the page never even tries.
function faceAllowed(id) {
  if (!validAvatarId(id)) return false;
  if (specialTierOf(id)) return specialUnlocked(id);
  if (isPlusOnlyFace(id)) {
    const E = window.TalkLiveEngage;
    return !!(isPremiumUser || id === myAvatar || (E && E.faceOk && E.faceOk(id)));
  }
  return true;
}

// --- Avatar picker (home screen, call screen, gate) ---------------------------
// One face for everything: the animals and the movie characters, picked from
// the same row wherever it appears, saved the moment it is tapped. It used to
// be "your spirit animal" here and "your avatar" in Settings, and picking an
// animal before a call quietly replaced the avatar chosen in Settings.
// The home row shows a few and grows on request; your own pick is always in it.
const ANIMAL_PREVIEW_COUNT = 7;
const PREVIEW_ANIMALS = 4;
let animalPickerExpanded = false;

// What the pickers offer (spec section 1): the free faces, the Plus faces and
// the three level-locked special faces. Every other face stays valid for whoever
// already wears it; it is just not offered any more.
function pickerAnimals() { return Animals && Animals.pickerIds ? Animals.pickerIds.map((id) => ANIMAL_AVATAR_PREFIX + id) : []; }
function pickerCharacters() {
  const C = window.TalkLiveCharacters;
  return C && C.pickerIds ? C.pickerIds.concat(C.specialIds).map((id) => 'c:' + id) : [];
}

// --- Special faces: Silver, Gold and Diamond ----------------------------------
// Unlocked by points (earned in the Android app), never by Plus. The server says
// which tier this person has reached; until it does the faces stay locked.
const TIER_RANK = { none: 0, silver: 1, gold: 2, diamond: 3 };
let myProgress = null;
function specialTierOf(id) {
  const C = window.TalkLiveCharacters;
  const ch = characterAvatarId(id);
  return ch && C && C.specials ? C.specials[ch] || null : null;
}
function specialUnlocked(id) {
  const tier = specialTierOf(id);
  if (!tier) return true;
  if (id === myAvatar) return true;
  return !!(myProgress && TIER_RANK[myProgress.tier] >= TIER_RANK[tier]);
}
function specialHint(id) {
  const tier = specialTierOf(id);
  const name = t('tier_' + tier);
  return t('specialFaceLocked', { tier: name === 'tier_' + tier ? tier.charAt(0).toUpperCase() + tier.slice(1) : name });
}
// Returns true (and says why) when a tapped face cannot be worn yet.
// Plus faces and the level faces both open the one Plus popup; the face is
// never applied.
function blockLockedSpecial(id) {
  if (faceAllowed(id)) return false;
  showPremiumUpsell();
  return true;
}
function decorateSpecialTile(btn, id) {
  if (!specialTierOf(id)) return;
  const open = specialUnlocked(id);
  btn.classList.add('tl-special-face');
  btn.classList.toggle('is-locked', !open);
  if (!open) {
    btn.dataset.lock = '\u{1F512}';
    btn.title = specialHint(id);
  }
}
function refreshProgress() {
  if (!socket || !socket.connected) return;
  try {
    socket.emit('progress-get', (r) => {
      if (r && typeof r === 'object' && r.tier) applyProgress(r);
    });
  } catch (_) { /* an older server has no such event */ }
}
function applyProgress(r) {
  myProgress = r;
  if (typeof renderAvatarGrid === 'function') { renderAnimalPicker(); renderAvatarGrid(); }
}
socket.on('progress', (r) => { if (r && typeof r === 'object' && r.tier) applyProgress(r); });
function animalPreviewIds() {
  const ids = pickerAnimals().slice(0, PREVIEW_ANIMALS)
    .concat(pickerCharacters().slice(0, ANIMAL_PREVIEW_COUNT - PREVIEW_ANIMALS));
  if (myAvatar && (isAnimalAvatar(myAvatar) || characterAvatarId(myAvatar)) && !ids.includes(myAvatar)) ids[ids.length - 1] = myAvatar;
  return ids;
}

const callAnimalGrid = document.getElementById('callAnimalGrid');

// Drawn in two places - the landing screen and the call screen's More sheet -
// from one list, one storage key and one server call. The call screen always
// shows the whole set: you are waiting, and there is nothing else to get past.
function renderAnimalPicker() {
  paintAnimalPicker(animalGrid, animalPickerExpanded ? null : animalPreviewIds());
  paintAnimalPicker(callAnimalGrid, null);
  // The gate shows the whole set too: it is the one screen whose only job is
  // this choice, so there is nothing to get past and no reason to hide half.
  paintAnimalPicker(document.getElementById('animalGateGrid'), null);
  renderAnimalChoiceLine();
}

function avatarTileArt(id) {
  const animal = animalAvatarId(id);
  // The picker shows every face alive, so people can see what they are choosing.
  if (animal) return { art: (Animals.liveIcon || Animals.icon)(animal, 44), name: Animals.name(animal), color: Animals.color(animal) };
  const ch = characterAvatarId(id);
  if (ch) return { art: (window.TalkLiveCharacters.liveIcon || window.TalkLiveCharacters.icon)(ch, 44), name: window.TalkLiveCharacters.name(ch), color: '' };
  return null;
}

function paintAnimalPicker(grid, limitIds) {
  if (!grid || !Animals) return;
  Animals.installSprite();
  if (window.TalkLiveCharacters) window.TalkLiveCharacters.installSprite();
  grid.innerHTML = '';
  const shown = limitIds || pickerAnimals().concat(pickerCharacters());
  const frag = document.createDocumentFragment();
  shown.forEach((id) => {
    const tile = avatarTileArt(id);
    if (!tile) return;
    const on = myAvatar === id;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `animal-option${on ? ' selected' : ''}`;
    btn.dataset.avatar = id;
    if (tile.color) btn.style.setProperty('--animal-color', tile.color);
    decorateSpecialTile(btn, id);
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
    btn.innerHTML = `${tile.art}<span class="animal-option-name">${escapeHtml(tile.name)}</span>`;
    frag.appendChild(btn);
  });

  // The "More" tile only belongs on a grid that is actually holding something
  // back. The call screen shows the full set, so it never gets one.
  if (limitIds) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'animal-option animal-option-more';
    more.dataset.animalMore = '1';
    more.innerHTML = `
      <span class="animal-more-glyph" aria-hidden="true">${animalPickerExpanded ? '&minus;' : '+'}</span>
      <span class="animal-option-name">${escapeHtml(t(animalPickerExpanded ? 'animalLess' : 'animalMore'))}</span>
    `;
    frag.appendChild(more);
  }

  grid.appendChild(frag);
}

// Re-labels the existing buttons (language switch) without touching the icons.
function refreshAnimalLabels() {
  if (!animalGrid) return;
  // A rebuild rather than a relabel: the "More" tile's own label is
  // translated too, and which animals are on screen depends on the choice.
  renderAnimalPicker();
}

function renderAnimalChoiceLine() {
  if (!animalChosenText) return;
  const ch = characterAvatarId(myAvatar);
  if (myAnimal) {
    animalChosenText.textContent = t('animalChosen', { animal: Animals.name(myAnimal), trait: Animals.trait(myAnimal) });
  } else if (ch) {
    animalChosenText.textContent = t('avatarChosenCharacter', { name: window.TalkLiveCharacters.name(ch) });
  } else {
    animalChosenText.textContent = t('animalNoneChosen');
    animalChosenText.classList.remove('is-chosen');
    return;
  }
  animalChosenText.classList.add('is-chosen');
}

// The one way the face changes from a picker row: the avatar is saved, and the
// animal follows it (or clears, for a character). Everywhere re-renders.
function setMyAvatarChoice(id) {
  if (!validAvatarId(id) || id === myAvatar || !faceAllowed(id)) return;
  myAvatar = id;
  pendingAvatar = id;
  try { localStorage.setItem('talklive_avatar', id); } catch (e) { /* storage blocked */ }
  myAnimal = animalAvatarId(id);
  if (Animals) Animals.store(myAnimal);
  renderAnimalPicker();
  renderAvatarGrid();
  renderAccountState();
  renderHeaderAccountFace();
  // The Settings profile row wears this avatar, so it re-renders with it.
  renderSettingsProfileRow();
  registerProfile(); // so a search already queued picks the new face up
}

// Kept for callers that pick an animal by its bare id.
function setMyAnimal(id) {
  if (id) setMyAvatarChoice(ANIMAL_AVATAR_PREFIX + id);
}

if (callAnimalGrid) {
  callAnimalGrid.addEventListener('click', (e) => {
    const option = e.target.closest('.animal-option');
    if (!option || !option.dataset.avatar) return;
    if (blockLockedSpecial(option.dataset.avatar)) return;
    vibrate(8);
    setMyAvatarChoice(option.dataset.avatar);
  });
}

if (animalGrid) {
  animalGrid.addEventListener('click', (e) => {
    const option = e.target.closest('.animal-option');
    if (!option) return;
    vibrate(8);
    if (option.dataset.animalMore) {
      animalPickerExpanded = !animalPickerExpanded;
      renderAnimalPicker();
      return;
    }
    if (blockLockedSpecial(option.dataset.avatar)) return;
    setMyAvatarChoice(option.dataset.avatar);
  });
}
renderAnimalPicker();

// The stranger's animal, shown on their card once the call is actually
// connected (same moment as their name - never before, see revealPartner).
function renderPartnerAnimal(animalId, characterId, plus, bundleId) {
  if (!partnerAnimalEl) return;
  // A premium bundle's animated avatar outranks the animal (public/bundles.js).
  const BB = window.TalkLiveBundles;
  if (bundleId && BB && BB.ids.includes(bundleId)) {
    partnerAnimalEl.style.removeProperty('--animal-color');
    partnerAnimalEl.innerHTML = `
    <span class="partner-animal-art">${BB.avatar(bundleId, 46)}</span>
    <span class="partner-animal-text">
      <span class="partner-animal-label">${escapeHtml(t('bundleLabel') === 'bundleLabel' ? 'Premium bundle' : t('bundleLabel'))}</span>
      <strong class="partner-animal-name">${escapeHtml(BB.name(bundleId))}</strong>
    </span>`;
    partnerAnimalEl.classList.remove('hidden');
    return;
  }
  // Their avatar is a movie character rather than an animal: same card, the
  // character's art and name, no trait line.
  const Ch = window.TalkLiveCharacters;
  if (!animalId && characterId && Ch && Ch.has(characterId)) {
    Ch.installSprite();
    const same = myAvatar === 'c:' + characterId;
    partnerAnimalEl.style.removeProperty('--animal-color');
    partnerAnimalEl.innerHTML = `
    <span class="partner-animal-art">${plus ? Ch.html(characterId, 46, true) : Ch.icon(characterId, 46)}</span>
    <span class="partner-animal-text">
      <span class="partner-animal-label">${escapeHtml(t('partnerAnimalLabel'))}</span>
      <strong class="partner-animal-name">${escapeHtml(Ch.name(characterId))}</strong>
      ${same ? `<span class="partner-animal-same">${escapeHtml(t('personalitySameMatch', { character: Ch.name(characterId) }))}</span>` : ''}
    </span>`;
    partnerAnimalEl.classList.remove('hidden');
    return;
  }
  if (!animalId || !Animals || !Animals.has(animalId)) {
    partnerAnimalEl.classList.add('hidden');
    partnerAnimalEl.innerHTML = '';
    return;
  }
  Animals.installSprite();
  const same = myAnimal === animalId;
  partnerAnimalEl.style.setProperty('--animal-color', Animals.color(animalId));
  partnerAnimalEl.innerHTML = `
    <span class="partner-animal-art">${Animals.icon(animalId, 46)}</span>
    <span class="partner-animal-text">
      <span class="partner-animal-label">${escapeHtml(t('partnerAnimalLabel'))}</span>
      <strong class="partner-animal-name">${escapeHtml(Animals.name(animalId))}</strong>
      <span class="partner-animal-trait">${escapeHtml(Animals.trait(animalId))}</span>
      ${same ? `<span class="partner-animal-same">${escapeHtml(t('animalSameMatch', { animal: Animals.name(animalId) }))}</span>` : ''}
    </span>`;
  partnerAnimalEl.classList.remove('hidden');
}

function showAccountStatus(msg, kind) {
  // Account changes made in Settings have no log-in page to report into.
  if (!authPageIsOpen()) {
    if (msg) showToast(msg, kind);
    return;
  }
  accountStatus.textContent = msg;
  accountStatus.className = `account-status ${kind}`;
  accountStatus.classList.remove('hidden');
}

// --- Log in / Sign up: pages of their own, at /login and /signup ----------
// Not a dialog over whatever was on screen: a full page at its own URL, so
// it can be bookmarked, shared and reached with Back like any other page.
// Whatever happens on it - logging in, signing up, a Google sign-in, a reset
// password - ends the same way: a moment of "you're in", then the home
// screen, freshly loaded as the account. Logging out lands there too.
const AUTH_PATH_RE = /^\/(login|signup)\/?$/;
const AUTH_COPY = {
  login: ['authLoginTitle', 'authLoginSub', 'logIn'],
  signup: ['authSignupTitle', 'authSignupSub', 'signUp'],
  forgot: ['authForgotTitle', 'authForgotSub', 'forgotPassword'],
};
let authTab = 'login';
let authPushed = false;
let authBackPending = false;
let authPrevTitle = null;

function authPageIsOpen() {
  return !authPage.classList.contains('hidden');
}

function syncAuthTitle() {
  if (!authPageIsOpen()) return;
  document.title = `${t(AUTH_COPY[authTab][2])} · TalkLive`;
}

// Account sheets, code tiles and the birthday wheel load on first need, so
// they cost nothing on a page that never signs in or out.
let accountUiP = null;
function accountUi() {
  if (!accountUiP) {
    accountUiP = new Promise((resolve, reject) => {
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = '/account-ui.css?v=00ddfccc11';
      document.head.appendChild(css);
      const js = document.createElement('script');
      js.src = '/account-ui.js?v=8ec323d703';
      js.onload = () => resolve(window.AccountUI);
      js.onerror = (e) => { accountUiP = null; reject(e); };
      document.head.appendChild(js);
    });
  }
  return accountUiP;
}
function savedDob() {
  try { return localStorage.getItem('talklive_dob') || null; } catch (_) { return null; }
}
// The date of birth new accounts need: the one given before, or ask now.
async function ensureDob() {
  try {
    const ui = await accountUi();
    return ui.dob() || await ui.askDob();
  } catch (_) { return null; }
}
function blockUnderage() {
  accountUi().then((ui) => ui.blocked(true)).catch(() => {});
}

function openAuthPage(tab) {
  // Signed in, there is nothing to log in to: the account lives in Settings.
  if (accountNickname) { openAppSettings('profile'); return; }
  loadGoogleSignIn();
  const wasOpen = authPageIsOpen();
  if (!wasOpen) {
    authPrevTitle = document.title;
    if (!AUTH_PATH_RE.test(location.pathname)) {
      history.pushState({ auth: true }, '', tab === 'signup' ? '/signup' : '/login');
      authPushed = true;
    }
  }
  authDone.classList.add('hidden');
  renderAccountState();
  authPage.classList.remove('hidden');
  document.documentElement.classList.add('auth-route');
  selectAccountTab(tab);
  accountUi().then((ui) => {
    if (ui.isBlocked()) ui.blocked();
    ui.otp(signupCode, signupVerifyBtn);
    ui.otp(forgotCode, forgotVerifyBtn);
    ui.savedCard(loginTab, (acc) => {
      loginUsername.value = acc.email || acc.name || '';
      loginPassword.focus();
    });
  }).catch(() => {});
  authPage.scrollTop = 0;
  updateScrollLock();
  // Google's button can only be sized once the page has a layout; a phone
  // gets no keyboard thrown over it, a desktop gets the cursor in the field.
  requestAnimationFrame(() => {
    renderGoogleButtons();
    if (!wasOpen && window.matchMedia && matchMedia('(pointer: fine)').matches) {
      const first = (tab === 'signup' ? (signupName || signupEmail) : loginUsername);
      try { first.focus({ preventScroll: true }); } catch (_) { /* old browser */ }
    }
  });
}

// `fromHistory`: Back already left the URL, so there is no entry to pop.
function closeAuthPage(fromHistory) {
  if (!authPageIsOpen()) return;
  authPage.classList.add('hidden');
  document.documentElement.classList.remove('auth-route');
  if (authPrevTitle) document.title = authPrevTitle;
  endAccountRequest();
  updateScrollLock();
  if (AUTH_PATH_RE.test(location.pathname)) {
    if (!fromHistory && authPushed) {
      authBackPending = true;
      history.back();
    } else {
      history.replaceState(history.state, '', settingsIsOpen() ? '/settings' : '/');
    }
  }
  authPushed = false;
}

// Always a fresh load of the home screen, as whoever is now signed in (or
// nobody), with one line saying what just happened. A reload in place used to
// leave people on whatever screen they started from, half-updated.
function goHomeAfterAuth(message, delay) {
  try { if (message) sessionStorage.setItem('talklive_flash', message); } catch (_) { /* private mode */ }
  setTimeout(() => {
    suppressUnloadWarning = true;
    location.replace('/');
  }, delay || 0);
}

function finishAuth(message) {
  endAccountRequest();
  if (authPageIsOpen()) {
    accountStatus.classList.add('hidden');
    accountLoggedOut.classList.add('hidden');
    document.getElementById('authDoneTitle').textContent = message;
    authDone.classList.remove('hidden');
    authPage.classList.remove('is-code');
    authPage.classList.add('is-done');
  }
  goHomeAfterAuth(message, 900);
}

closeAccountBtn.addEventListener('click', () => closeAuthPage());
document.getElementById('authHomeLink').addEventListener('click', (e) => {
  e.preventDefault();
  closeAuthPage();
});
authPage.querySelectorAll('.tl-auth-go').forEach((link) => {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    selectAccountTab(link.dataset.go);
  });
});

function selectAccountTab(which) {
  authTab = AUTH_COPY[which] ? which : 'login';
  loginTab.classList.toggle('hidden', authTab !== 'login');
  signupTab.classList.toggle('hidden', authTab !== 'signup');
  forgotTab.classList.toggle('hidden', authTab !== 'forgot');
  accountStatus.classList.add('hidden');
  const [titleKey, subKey] = AUTH_COPY[authTab];
  authTitle.dataset.i18n = titleKey;
  authTitle.textContent = t(titleKey);
  authSub.dataset.i18n = subKey;
  authSub.textContent = t(subKey);
  // Log in and Sign up are two URLs; switching between them replaces the
  // entry rather than stacking one, so Back still leaves the page in one go.
  // The reset flow belongs to logging in and stays at /login.
  if (authPageIsOpen()) {
    const path = authTab === 'signup' ? '/signup' : '/login';
    if (AUTH_PATH_RE.test(location.pathname) && location.pathname !== path) {
      history.replaceState(history.state, '', path);
    }
    syncAuthTitle();
    renderGoogleButtons();
  }
}

// Show / hide password, on every password field of the page.
const EYE_OPEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_SHUT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24"/><path d="M1 1l22 22"/></svg>';
authPage.querySelectorAll('.tl-pw-toggle').forEach((btn) => {
  const input = btn.previousElementSibling;
  btn.innerHTML = EYE_OPEN;
  btn.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.innerHTML = show ? EYE_SHUT : EYE_OPEN;
    btn.setAttribute('aria-pressed', String(show));
    btn.dataset.i18nAria = show ? 'hidePassword' : 'showPassword';
    btn.setAttribute('aria-label', t(btn.dataset.i18nAria));
    // Keep the cursor where it was, at the end of what was typed.
    try { input.focus({ preventScroll: true }); input.setSelectionRange(input.value.length, input.value.length); } catch (_) { /* email/number inputs */ }
  });
});

// A wrong password typed with Caps Lock on is the commonest failed login there
// is, and nothing on screen said so.
authPage.querySelectorAll('input[type="password"]').forEach((input) => {
  const note = input.closest('.tl-field').querySelector('.tl-caps');
  if (!note) return;
  const check = (e) => {
    if (e.getModifierState) note.classList.toggle('hidden', !e.getModifierState('CapsLock'));
  };
  input.addEventListener('keydown', check);
  input.addEventListener('keyup', check);
  input.addEventListener('blur', () => note.classList.add('hidden'));
});

// Password strength, as you type it: three bars and a word.
const signupPwMeter = document.getElementById('signupPwMeter');
function passwordStrength(pw) {
  if (!pw) return 0;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(pw)).length;
  if (pw.length >= 12 && kinds >= 3) return 3;
  if (pw.length >= 8 && kinds >= 2) return 2;
  return 1;
}
function renderPasswordMeter() {
  const level = passwordStrength(signupPassword.value);
  signupPwMeter.dataset.level = String(level);
  signupPwMeter.querySelector('.tl-pw-label').textContent = level ? t(['', 'pwWeak', 'pwOkay', 'pwStrong'][level]) : '';
}
signupPassword.addEventListener('input', renderPasswordMeter);

// The username rules, checked as they are typed rather than after a round trip.
const signupUsernameNote = document.getElementById('signupUsernameNote');
signupUsername.addEventListener('input', () => {
  const v = signupUsername.value.trim();
  signupUsernameNote.classList.toggle('is-error', /[^A-Za-z0-9_.-]/.test(v));
});

// Header auth - the same three destinations as the side panel, one tap from
// anywhere in the app instead of behind the settings menu. The page opens on
// top of whatever is on screen, Settings included, and Back returns to it.
headerLoginBtn.addEventListener('click', () => openAuthPage('login'));
sidePanelSignInBtn.addEventListener('click', () => openAuthPage('login'));
sidePanelRegisterBtn.addEventListener('click', () => openAuthPage('signup'));
// Your face in the corner goes to your profile - not to a dialog on top of
// whatever you were doing. Settings owns the profile now, so this is a
// navigation to /settings with the Profile section open, which is also what
// the URL says afterwards.
headerAccountBtn.addEventListener('click', () => {
  renderAccountState();
  openMyProfile();
});
// The same sheet from the sidebar and the phone drawer, so a guest (no face in
// the header) can always reach their profile.
{
  const navProfileBtn = document.getElementById('navProfileBtn');
  if (navProfileBtn) navProfileBtn.addEventListener('click', () => { renderAccountState(); openMyProfile(); });
}
// The one entry in Settings for everything about how you appear.
{
  const myProfileEntry = document.getElementById('settingsMyProfileBtn');
  if (myProfileEntry) myProfileEntry.addEventListener('click', () => { renderAccountState(); openMyProfile(); });
}

// --- Covers and badges (public/covers.js, public/badges.js) --------------------
// Loaded the first time a profile needs them, so the landing page never pays
// for them. The server sends `cover` and `badges` on a person's own state and on
// every public profile (docs/SPEC-PROFILE-PROGRESS-POSTS.md); an older server
// sends neither, and then the cover picker and the badge shelf simply stay hidden.
var lazyScripts = {};
function loadLazyScript(name, src) {
  if (!lazyScripts[name]) {
    lazyScripts[name] = new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = src;
      el.onload = resolve;
      el.onerror = () => { delete lazyScripts[name]; reject(); };
      document.head.appendChild(el);
    });
  }
  return lazyScripts[name];
}
function withBadges(cb) {
  if (window.TalkLiveBadges) { cb(window.TalkLiveBadges); return; }
  loadLazyScript('badges', '/badges.js?v=89e37f1a68').then(() => cb(window.TalkLiveBadges), () => {});
}
function withCovers(cb) {
  if (window.TalkLiveCovers) { cb(window.TalkLiveCovers); return; }
  loadLazyScript('covers', '/covers.js?v=0c42228a47').then(() => cb(window.TalkLiveCovers), () => {});
}
var myCover = null;
var myBadges = null;
var myBadgesHidden = false;
var serverSendsExtras = false;
// Only solid colours and gradients are free; every animated cover is Plus.
function coverIsPlus(id) { return typeof id === 'string' && id !== '' && !/^(solid|grad):/.test(id); }
// A Plus cover is only ever shown while Plus is on, whatever was stored.
function effectiveCover(id) {
  if (typeof id !== 'string' || !id) return null;
  if (coverIsPlus(id) && !isPremiumUser) return null;
  return id;
}
// Paints a profile header (own or somebody else's) as a cover.
function paintCover(el, id, own) {
  // Somebody else's cover is whatever the server reports; only my own is
  // filtered by my own Plus state.
  const c = own ? effectiveCover(id) : (typeof id === 'string' && id ? id : null);
  if (!el) return;
  if (!c && !window.TalkLiveCovers) return; // nothing to undo, nothing to load
  withCovers((C) => C.apply(el, c));
}
// Their top badge next to a name, own or someone else's.
function paintBadgeChip(host, badges, size) {
  if (!host) return;
  host.querySelectorAll('.tl-badge-chip').forEach((n) => n.remove());
  if (!badges || !(badges.top || (badges.earned && badges.earned.length))) return;
  withBadges((B) => {
    if (host.querySelector('.tl-badge-chip')) return;
    host.insertAdjacentHTML('beforeend', B.chip(badges, size || 18));
  });
}
// The server's word on this person's own cover, badges and face (state-sync,
// profile and premium-status all may carry them). Plus ending changes the
// cover and the face server-side; this is how the page follows.
function ingestOwnExtras(o) {
  if (!o || typeof o !== 'object') return;
  const src = o.me && typeof o.me === 'object' ? Object.assign({}, o, o.me) : o;
  let changed = false;
  if ('cover' in src) {
    serverSendsExtras = true;
    const c = typeof src.cover === 'string' && src.cover ? src.cover : null;
    if (c !== myCover) { myCover = c; changed = true; }
  }
  if (src.badges && typeof src.badges === 'object') {
    serverSendsExtras = true;
    myBadges = src.badges;
    changed = true;
  }
  if (typeof src.badgesHidden === 'boolean' && src.badgesHidden !== myBadgesHidden) { myBadgesHidden = src.badgesHidden; changed = true; }
  if (typeof src.avatar === 'string' && src.avatar && src.avatar !== myAvatar && validAvatarId(src.avatar)) {
    adoptServerAvatar(src.avatar);
    changed = true;
  }
  if (changed && myProfileIsOpen()) renderMyProfileCard();
}
// The server decided which face this person wears (a Plus face replaced by a
// free one, or brought back): follow it without echoing it back.
function adoptServerAvatar(id) {
  myAvatar = id;
  pendingAvatar = id;
  try { localStorage.setItem('talklive_avatar', id); } catch (e) { /* storage blocked */ }
  myAnimal = animalAvatarId(id);
  if (Animals) Animals.store(myAnimal);
  renderAnimalPicker();
  renderAvatarGrid();
  renderAccountState();
  renderHeaderAccountFace();
  renderSettingsProfileRow();
}
// A face that needs Plus: offered, not free, and not one of the level faces.
function isPlusOnlyFace(id) {
  return typeof id === 'string' && /^[ac]:/.test(id) && !specialTierOf(id)
    && !!Animals && !Animals.isFree(id);
}
// Plus ended (or never was): stop showing Plus things, and follow whatever the
// server then reports.
function dropPlusCover() {
  if (isPremiumUser || !myCover || !coverIsPlus(myCover)) return;
  myCover = null;
  if (myProfileIsOpen()) renderMyProfileCard();
}
function dropPlusFace(look) {
  if (isPremiumUser || !isPlusOnlyFace(myAvatar)) return;
  // The invite reward's one face stays.
  if (look && (!look.face || look.face === myAvatar)) return;
  adoptServerAvatar(myAvatar.charAt(0) === 'a' ? 'a:penguin' : 'c:chef');
}
socket.on('state-sync', ingestOwnExtras);
socket.on('profile', ingestOwnExtras);

// --- My profile -----------------------------------------------------------
// Your face in the corner opens your Profile: one card on its cover (face with a
// pencil, name, ID, top badge, streak and countries), one Edit profile button,
// the badge shelf and a short grouped settings list. Everything lives in
// profile-ui.js, loaded the first time it is needed so the landing page never
// pays for it (docs/SPEC-PROFILE-PROGRESS-POSTS.md section 10).
// `var`/function: the header and friend-ID code call into these early.
var premiumUntil = null;
// A translated string, or the English one given when a language has none yet.
function mpText(key, fallback, vars) {
  const v = t(key, vars);
  if (v && v !== key) return v;
  let s = fallback;
  if (vars) for (const k in vars) s = s.split('{' + k + '}').join(vars[k]);
  return s;
}
function myProfileIsOpen() { return !!(window.TalkLiveProfile && window.TalkLiveProfile.isOpen()); }
function renderMyProfileCard() { if (window.TalkLiveProfile) window.TalkLiveProfile.render(); }
function withProfileUi(cb) {
  if (window.TalkLiveProfile) { cb(window.TalkLiveProfile); return; }
  loadLazyScript('profile', '/profile-ui.js?v=747beb0132')
    .then(() => window.TalkLiveProfile.ready)
    .then(() => cb(window.TalkLiveProfile), () => showToast(t('errNoConnection'), 'warn'));
}
function openMyProfile(opts) {
  loadSettingsPanel().catch(() => {});
  if (settingsIsOpen()) closeAppSettings();
  refreshProgress();
  withProfileUi((P) => P.open(opts));
}
// Opening the editor straight from somewhere else (the pencil on the avatar).
function openEditProfile(tab) { withProfileUi((P) => P.edit(tab)); }
// Leaving the sheet for somewhere else in the app: it closes without sending
// someone who came from /chat straight back there.
function leaveMyProfileFor(next) {
  if (returnToChatAfter === 'profile') returnToChatAfter = next === 'settings' ? 'settings' : null;
  closeMyProfile(true);
}
function closeMyProfile(now) {
  if (!myProfileIsOpen()) return;
  window.TalkLiveProfile.close(now === true);
  if (returnToChatAfter === 'profile') setTimeout(() => maybeReturnToChat('profile'), 280);
}
// /chat has no settings or profile screen of its own; it sends people here
// (?from=chat) and they go back to the chat when they are done with it.
var returnToChatAfter = null; // 'profile' | 'settings'
function maybeReturnToChat(what) {
  if (returnToChatAfter !== what) return false;
  returnToChatAfter = null;
  let fromChat = false;
  try { fromChat = new URL(document.referrer).pathname === '/chat'; } catch (_) { /* no referrer */ }
  const steps = history.length - ARRIVAL_HISTORY_LENGTH + 1;
  if (fromChat && steps >= 1 && history.length < 50) history.go(-steps);
  else location.replace('/chat');
  return true;
}

// "Update password" only becomes active once the password form is filled in.
function syncPasswordBtnState() {
  changePasswordBtn.disabled = !(currentPasswordInput.value && newPasswordInput.value);
}
currentPasswordInput.addEventListener('input', syncPasswordBtnState);
newPasswordInput.addEventListener('input', syncPasswordBtnState);
syncPasswordBtnState();

// Log in and Create Account are the two buttons whose whole job is to talk to
// the server, so they must never look inert. A tap that lands while the socket
// is down used to do nothing at all - socket.io quietly buffers the emit and
// there is no reply to react to - which reads exactly like a broken button.
let accountReplyTimer = null;
function beginAccountRequest(button) {
  if (!socket.connected) {
    showAccountStatus(t('errNoConnection'), 'error');
    return false;
  }
  button.disabled = true;
  button.classList.add('is-busy');
  accountStatus.classList.add('hidden');
  clearTimeout(accountReplyTimer);
  accountReplyTimer = setTimeout(() => {
    endAccountRequest();
    showAccountStatus(t('errNoServerReply'), 'error');
  }, 9000);
  return true;
}
function endAccountRequest() {
  clearTimeout(accountReplyTimer);
  accountReplyTimer = null;
  [loginSubmitBtn, signupSubmitBtn, signupVerifyBtn].forEach((btn) => {
    btn.disabled = false;
    btn.classList.remove('is-busy');
  });
}

loginSubmitBtn.addEventListener('click', () => {
  if (loginSubmitBtn.disabled) return;
  if (!loginUsername.value.trim() || !loginPassword.value) {
    showAccountStatus(t('authFillBoth'), 'error');
    markInvalidField(!loginUsername.value.trim() ? loginUsername : loginPassword);
    return;
  }
  if (!beginAccountRequest(loginSubmitBtn)) return;
  socket.emit('login', { username: loginUsername.value.trim(), password: loginPassword.value });
});

// Marks the field an error is about, so a message like "that email does not
// look valid" points at a box instead of leaving the user to guess which of
// three identical rounded fields it means.
function markInvalidField(input) {
  [signupUsername, signupPassword, signupEmail, signupCode, loginUsername, loginPassword]
    .forEach((el) => el && el.classList.remove('is-invalid'));
  if (!input) return;
  input.classList.add('is-invalid');
  input.focus();
  input.select && input.select();
}
[signupUsername, signupPassword, signupEmail, signupCode, loginUsername, loginPassword]
  .forEach((el) => el && el.addEventListener('input', () => el.classList.remove('is-invalid')));

// Creating an account takes a username, password and email. The display name
// defaults to the username and can be changed later in My Account. Step 1
// emails a 6-digit code; step 2 sends it back with the details, and only then
// does the server create the account.
function signupDetailsOk() {
  if (signupName && signupName.value.replace(/[^\p{L}\p{N}]/gu, '').length < 2) {
    showAccountStatus(t('yourNameNeeded') === 'yourNameNeeded' ? 'Enter your name.' : t('yourNameNeeded'), 'error');
    markInvalidField(signupName);
    return false;
  }
  if (signupPassword.value.length < 8) {
    showAccountStatus(t('authPasswordShort'), 'error');
    markInvalidField(signupPassword);
    return false;
  }
  if (!/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(signupEmail.value.trim())) {
    showAccountStatus(t('authEmailRequired'), 'error');
    markInvalidField(signupEmail);
    return false;
  }
  return true;
}

// Back to step 1, e.g. to fix a typo in the email.
function resetSignupStep() {
  authPage.classList.remove('is-code');
  signupStepCode.classList.add('hidden');
  signupSubmitBtn.classList.remove('hidden');
  [signupUsername, signupEmail].forEach((el) => { el.readOnly = false; });
  signupCode.value = '';
}

async function requestSignupCode() {
  if (signupSubmitBtn.disabled || !signupDetailsOk()) return;
  const dob = await ensureDob();
  if (!dob) return;
  if (!beginAccountRequest(signupSubmitBtn)) return;
  socket.emit('signup-send-code', {
    username: signupUsername.value.trim(),
    email: signupEmail.value.trim(),
    nickname: signupName ? signupName.value.trim() : undefined,
    dob,
  });
}
signupSubmitBtn.addEventListener('click', requestSignupCode);
document.getElementById('signupResendBtn').addEventListener('click', () => {
  if (!beginAccountRequest(signupVerifyBtn)) return;
  socket.emit('signup-send-code', {
    username: signupUsername.value.trim(),
    email: signupEmail.value.trim(),
    nickname: signupName ? signupName.value.trim() : undefined,
    dob: savedDob(),
  });
});
document.getElementById('signupChangeEmailBtn').addEventListener('click', () => {
  resetSignupStep();
  accountStatus.classList.add('hidden');
  signupEmail.focus();
});

socket.on('signup-code-result', ({ ok, email, error, errorKey } = {}) => {
  endAccountRequest();
  if (errorKey === 'underage') { blockUnderage(); return; }
  if (!ok) {
    showAccountStatus(errorKey === 'modeSignupsPaused' ? t(errorKey) : error, 'error');
    const about = /email/i.test(error || '') ? signupEmail : /username/i.test(error || '') ? signupUsername : null;
    if (about) { resetSignupStep(); markInvalidField(about); }
    return;
  }
  // Lock the details the code was sent for, so the code always matches them.
  [signupUsername, signupEmail].forEach((el) => { el.readOnly = true; });
  signupSubmitBtn.classList.add('hidden');
  signupStepCode.classList.remove('hidden');
  signupCodeSentNote.textContent = t('signupCodeSent', { email: email || signupEmail.value.trim() });
  authPage.classList.add('is-code');
  accountStatus.classList.add('hidden');
  signupCode.focus();
});

signupVerifyBtn.addEventListener('click', () => {
  if (signupVerifyBtn.disabled) return;
  if (signupCode.value.replace(/\D/g, '').length !== 6) {
    showAccountStatus(t('signupCodeLabel'), 'error');
    markInvalidField(signupCode);
    return;
  }
  if (!signupDetailsOk()) return;
  if (!beginAccountRequest(signupVerifyBtn)) return;
  socket.emit('signup', {
    username: signupUsername.value.trim(),
    password: signupPassword.value,
    email: signupEmail.value.trim(),
    code: signupCode.value,
    nickname: signupName ? signupName.value.trim() : undefined,
    dob: savedDob(),
  });
});
signupCode.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') signupVerifyBtn.click();
});

// --- Sign in / sign up with Google -----------------------------------------
//
// One flow covers both: Google returns a signed ID token, the server verifies
// it and either finds the existing account or creates one on the spot, so the
// same button is "Sign in" for a returning user and "Sign up" for a new one.
// Nothing here trusts the browser - the credential is only ever forwarded, and
// the account is decided server-side from the verified token.
// (googleReady is declared near the top of the file - see the note there.)

function handleGoogleCredential(response) {
  if (!response || !response.credential) return;
  // Reuse the shared in-flight guard so a slow/disconnected socket surfaces the
  // same "no connection" / "no reply" errors as the password buttons.
  if (!beginAccountRequest(authTab === 'signup' ? signupSubmitBtn : loginSubmitBtn)) return;
  loginSubmitBtn.disabled = true;
  signupSubmitBtn.disabled = true;
  showAccountStatus(t('statusSigningIn'), 'info');
  lastGoogleCredential = response.credential;
  socket.emit('google-auth', { credential: response.credential, dob: savedDob() || undefined });
}
let lastGoogleCredential = null;

// Google only accepts a pixel width, so the button is rendered at the width of
// the form it sits in - a hardcoded 280px left it visibly narrower than the
// inputs and the Create Account button. A hidden modal measures 0, so fall back
// to the panel width and finally to a sane default; Google clamps to 400.
function googleBtnWidth(slot) {
  const measured = Math.round(
    slot.getBoundingClientRect().width ||
    (slot.closest('.tl-auth-card') || {}).clientWidth ||
    0,
  );
  return Math.max(200, Math.min(400, measured || 320));
}

function renderGoogleButtons() {
  if (!googleReady) return;
  const dark = document.documentElement.getAttribute('data-theme') !== 'light';
  [[googleBtnLogin, 'signin_with'], [googleBtnSignup, 'signup_with']].forEach(([slot, text]) => {
    if (!slot) return;
    const width = googleBtnWidth(slot);
    // Keyed on the theme and width, so switching themes re-renders Google's
    // button in matching colours instead of leaving a dark button on a light
    // page, and a resize (or the modal opening at its real width) re-renders it
    // at the new size instead of leaving a stale, mismatched one.
    const key = `${text}:${dark ? 'dark' : 'light'}:${width}`;
    if (slot.dataset.rendered === key) return;
    // Google's button goes in its own host, behind our visible face - blowing
    // away the slot's contents would take the face with it.
    const host = slot.querySelector('.google-btn-real') || slot;
    host.innerHTML = '';
    slot.classList.remove('is-ready');
    // Google's pill in the page's own colours: dark on the dark theme, the
    // white outline on the light one. It must stay visible - see the note on
    // .google-btn-slot.
    window.google.accounts.id.renderButton(host, {
      type: 'standard', theme: dark ? 'filled_black' : 'outline', size: 'large',
      text, shape: 'pill', logo_alignment: 'center', width,
    });
    slot.dataset.rendered = key;
    // Fade in once Google's frame has drawn, rather than popping in half
    // built. The timer covers a frame whose load event never reaches us.
    const reveal = () => slot.classList.add('is-ready');
    const frame = host.querySelector('iframe');
    if (frame) frame.addEventListener('load', reveal, { once: true });
    setTimeout(reveal, frame ? 1500 : 0);
  });
}

// The slots have no width until the modal is actually on screen, and the window
// can be resized (or rotated) while it is open.
window.addEventListener('resize', () => renderGoogleButtons());

function initGoogleSignIn() {
  const clientId = window.GOOGLE_CLIENT_ID;
  // No client ID configured (or the Google script was blocked) - leave the
  // blocks hidden and the password forms working exactly as before.
  if (!clientId || !window.google || !window.google.accounts || !window.google.accounts.id) return;
  window.google.accounts.id.initialize({
    client_id: clientId,
    callback: handleGoogleCredential,
    // The user chooses their own account every time rather than being silently
    // signed into whichever Google session the browser happens to hold.
    auto_select: false,
    cancel_on_tap_outside: true,
    // Phones open the popup as a new tab, and closing it often drops the user
    // on the tab they had open before TalkLive (or the credential is lost with
    // a discarded opener). There, Google redirects this tab instead and posts
    // the credential to /auth/google, which hands it back - see
    // consumeRedirectedGoogleCredential().
    ...(googleUsesRedirect()
      ? { ux_mode: 'redirect', login_uri: `${location.origin}/auth/google` }
      : { ux_mode: 'popup' }),
  });
  googleReady = true;
  document.querySelectorAll('.google-block').forEach((el) => el.classList.remove('hidden'));
  renderGoogleButtons();
}

function googleUsesRedirect() {
  return !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
}

// Back from Google's redirect: /auth/google left the credential in this tab's
// sessionStorage and sent us to /login. Forward it once the socket is up.
function consumeRedirectedGoogleCredential() {
  let credential = null;
  try {
    credential = sessionStorage.getItem('talklive_google_credential');
    sessionStorage.removeItem('talklive_google_credential');
  } catch (_) { /* private mode */ }
  if (!credential) return;
  const send = () => handleGoogleCredential({ credential });
  if (socket.connected) send();
  else {
    showAccountStatus(t('statusSigningIn'), 'info');
    socket.once('connect', send);
  }
}

// Google's client is only needed on the Log in / Sign up page, so it is fetched
// when that page opens (openAuthPage, which a direct /login load also goes
// through) rather than on every visit. Loaded from <head> it cost every
// visitor its script, iframe and network chatter, and was one of the largest
// third-party items in PageSpeed's mobile Total Blocking Time. Its button
// already fades in once drawn, so arriving a moment later is not visible.
function loadGoogleSignIn() {
  // Google refuses its web sign-in inside apps; the app signs in natively.
  if (IN_APP) {
    withNative((n) => n.mountGoogleButtons([googleBtnLogin, googleBtnSignup], handleGoogleCredential,
      () => showAccountStatus(t('errGoogleSignIn'), 'error')));
    return;
  }
  if (googleScriptRequested || !window.GOOGLE_CLIENT_ID) return;
  googleScriptRequested = true;
  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.async = true;
  script.onload = initGoogleSignIn;
  // Blocked or offline: allow another try the next time the page opens.
  script.onerror = () => { googleScriptRequested = false; script.remove(); };
  document.head.appendChild(script);
}
// After the rest of this script has run, so the /login page is already open.
setTimeout(consumeRedirectedGoogleCredential, 0);

socket.on('google-auth-result', ({ ok, nickname, email, error, errorKey, sessionToken: token, profileClientId, identityToken, animal, settings }) => {
  endAccountRequest();
  // A new Google account needs a date of birth: ask, then send the same credential again.
  if (!ok && errorKey === 'needDob' && lastGoogleCredential) {
    accountStatus.classList.add('hidden');
    ensureDob().then((dob) => {
      if (!dob || !beginAccountRequest(authTab === 'signup' ? signupSubmitBtn : loginSubmitBtn)) return;
      socket.emit('google-auth', { credential: lastGoogleCredential, dob });
    });
    return;
  }
  if (!ok && errorKey === 'underage') { blockUnderage(); return; }
  if (!ok) {
    // Let the user try a different Google account instead of being stuck with
    // the one the failed attempt remembered.
    if (googleReady) window.google.accounts.id.disableAutoSelect();
    return showAccountStatus(errorKey ? t(errorKey) : (error || t('errGoogleSignIn')), 'error');
  }
  storeLogin(nickname, token, profileClientId, identityToken);
  applyAccountFace(animal);
  applyCloudSettings(settings);
  storeAccountEmail(email);
  finishAuth(t('authWelcome', { name: nickname }));
});

// Pressing Enter in any login/signup field submits that form.
loginUsername.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (loginPassword.value) loginSubmitBtn.click();
  else loginPassword.focus();
});
loginPassword.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') loginSubmitBtn.click();
});
[signupUsername, signupPassword, signupEmail].forEach((el) => el.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (signupStepCode.classList.contains('hidden')) signupSubmitBtn.click();
  else signupVerifyBtn.click();
}));

// --- Forgot password: email -> 6-digit code -> new password ---------------
// The reset token is what the server hands back once the code checks out; it
// is what authorizes the final password change, and it lives only in this
// variable (never in storage) so closing the tab ends the attempt.
let resetToken = null;

function showForgotStep(step) {
  forgotStepEmail.classList.toggle('hidden', step !== 'email');
  forgotStepCode.classList.toggle('hidden', step !== 'code');
  forgotStepPassword.classList.toggle('hidden', step !== 'password');
  forgotTab.dataset.step = step;
  authPage.classList.toggle('is-code', step === 'code');
  const focus = { email: forgotEmail, code: forgotCode, password: forgotNewPassword }[step];
  if (focus) setTimeout(() => focus.focus(), 50);
}

function openForgotPassword() {
  resetToken = null;
  forgotCode.value = '';
  forgotNewPassword.value = '';
  // Carry over whatever was typed as the username if it looks like an email -
  // people routinely type their email into the username box.
  if (!forgotEmail.value && loginUsername.value.includes('@')) {
    forgotEmail.value = loginUsername.value.trim();
  }
  selectAccountTab('forgot');
  showForgotStep('email');
}

function requestResetCode() {
  const email = forgotEmail.value.trim();
  if (!email) return showAccountStatus(t('enterEmail'), 'error');
  forgotSendBtn.disabled = true;
  forgotResendBtn.disabled = true;
  showAccountStatus(t('sendingCode'), 'success');
  socket.emit('forgot-password', { email });
}

forgotPasswordLink.addEventListener('click', openForgotPassword);
forgotSendBtn.addEventListener('click', requestResetCode);
forgotResendBtn.addEventListener('click', requestResetCode);

forgotBackBtn.addEventListener('click', () => {
  resetToken = null;
  selectAccountTab('login');
});

// The code is six digits and nothing else; strip anything pasted in with it.
forgotCode.addEventListener('input', () => {
  forgotCode.value = forgotCode.value.replace(/\D/g, '').slice(0, 6);
});

forgotVerifyBtn.addEventListener('click', () => {
  if (forgotCode.value.length !== 6) return showAccountStatus(t('enterCode'), 'error');
  forgotVerifyBtn.disabled = true;
  socket.emit('verify-reset-code', { email: forgotEmail.value.trim(), code: forgotCode.value });
});

forgotResetBtn.addEventListener('click', () => {
  if (!resetToken) return showAccountStatus(t('resetExpired'), 'error');
  if (forgotNewPassword.value.length < 8) return showAccountStatus(t('passwordTooShort'), 'error');
  forgotResetBtn.disabled = true;
  socket.emit('reset-password', { resetToken, newPassword: forgotNewPassword.value });
});

[forgotEmail, forgotCode, forgotNewPassword].forEach((el) => el.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (el === forgotEmail) forgotSendBtn.click();
  else if (el === forgotCode) forgotVerifyBtn.click();
  else forgotResetBtn.click();
}));

socket.on('forgot-password-result', ({ ok, message, error }) => {
  forgotSendBtn.disabled = false;
  forgotResendBtn.disabled = false;
  if (!ok) return showAccountStatus(error, 'error');
  showAccountStatus(message || t('codeSent'), 'success');
  showForgotStep('code');
});

socket.on('verify-reset-code-result', ({ ok, resetToken: token, error }) => {
  forgotVerifyBtn.disabled = false;
  if (window.AccountUI) window.AccountUI.otpResult(!!ok, error);
  if (!ok) return window.AccountUI ? undefined : showAccountStatus(error, 'error');
  resetToken = token;
  showAccountStatus(t('codeVerified'), 'success');
  showForgotStep('password');
});

socket.on('reset-password-result', ({ ok, nickname, email, error, sessionToken: token }) => {
  forgotResetBtn.disabled = false;
  if (!ok) return showAccountStatus(error, 'error');
  // The reset signed this device in, so treat it exactly like a login.
  resetToken = null;
  forgotCode.value = '';
  forgotNewPassword.value = '';
  storeLogin(nickname, token);
  storeAccountEmail(email);
  finishAuth(t('statusPasswordRestored', { name: nickname }));
});

// --- Recovery email (My Account) ------------------------------------------
function storeAccountEmail(email) {
  accountEmail = email || '';
  if (accountEmail) localStorage.setItem('talklive_email', accountEmail);
  else localStorage.removeItem('talklive_email');
}

function renderRecoveryEmailState() {
  if (!recoveryEmailState) return;
  recoveryEmailState.textContent = accountEmail
    ? t('recoveryEmailSet', { email: accountEmail })
    : t('recoveryEmailMissing');
  recoveryEmailInput.value = accountEmail;
  syncRecoveryEmailBtnState();
}

function syncRecoveryEmailBtnState() {
  const value = recoveryEmailInput.value.trim();
  updateRecoveryEmailBtn.disabled = !value || value === accountEmail;
}

recoveryEmailInput.addEventListener('input', syncRecoveryEmailBtnState);

updateRecoveryEmailBtn.addEventListener('click', () => {
  socket.emit('update-recovery-email', {
    email: recoveryEmailInput.value.trim(),
    // Ignored by the server for accounts that have no password (Google
    // sign-in), required for every other account.
    currentPassword: recoveryEmailPassword.value,
  });
});

socket.on('update-recovery-email-result', ({ ok, email, error }) => {
  if (!ok) return showAccountStatus(error, 'error');
  storeAccountEmail(email);
  recoveryEmailPassword.value = '';
  renderRecoveryEmailState();
  showAccountStatus(t('statusRecoveryEmailSaved'), 'success');
});

// Like the big apps: confirm who is signing out, wait for the server to end
// the session (and unlink this browser's push), then remember the account so
// the sign-in page can offer "Continue as".
function forgetLocalAccount() {
  sessionToken = null;
  accountNickname = null;
  storeAccountEmail('');
  localStorage.removeItem('talklive_session');
  localStorage.removeItem('talklive_nickname');
  // The profile belongs to the account: signed out, this browser is a fresh
  // guest (signing in again brings the profile back).
  localStorage.removeItem('talklive_client_id');
  localStorage.removeItem('talklive_identity_token');
  // The account's face stays with the account.
  localStorage.removeItem('talklive_avatar');
  localStorage.removeItem('talklive_animal');
}
logoutBtn.addEventListener('click', () => accountUi().then((ui) => ui.signOut({
  name: accountNickname, email: accountEmail, animal: myAnimal, avatarHtml: myAvatarIcon(64, isPremiumUser),
  send: (extra) => new Promise((resolve) => {
    const timer = setTimeout(resolve, 4000);
    socket.once('logout-result', () => { clearTimeout(timer); resolve(); });
    socket.emit('logout', { token: sessionToken, ...extra });
  }),
  done: () => { forgetLocalAccount(); goHomeAfterAuth(t('loggedOutToast'), 0); },
})).catch(() => {}));
// Signed out from another device ("Sign out on all devices").
socket.on('signed-out', () => {
  if (!sessionToken) return;
  forgetLocalAccount();
  goHomeAfterAuth(t('loggedOutToast'), 0);
});

changePasswordBtn.addEventListener('click', () => {
  socket.emit('change-password', {
    currentPassword: currentPasswordInput.value,
    newPassword: newPasswordInput.value,
  });
});

// Account settings (same names as the app). Each remembers when it last
// changed here; the newer side wins, so an older copy never wipes a choice.
const CLOUD_KEYS = {
  theme: 'talklive_theme', sounds: 'talklive_sound', vibration: 'talklive_vibration',
  autoConnect: 'talklive_autocall', acceptCalls: 'talklive_accept_calls', hideStatus: 'talklive_status_visible',
};
const lsSet = Storage.prototype.setItem;
const cloudTimes = () => { try { return JSON.parse(localStorage.getItem('tl_cloud_t')) || {}; } catch (_) { return {}; } };
function setCloudTime(k, t) { const m = cloudTimes(); m[k] = t; lsSet.call(localStorage, 'tl_cloud_t', JSON.stringify(m)); }
function cloudValue(k) {
  const v = localStorage.getItem(CLOUD_KEYS[k]);
  return v == null ? undefined : k === 'theme' ? v : (k === 'hideStatus') === (v === 'off');
}
function pushCloudKeys(keys) {
  const settings = {}; const times = {}; const t = cloudTimes();
  keys.forEach((k) => { const v = cloudValue(k); if (v !== undefined) { settings[k] = v; times[k] = t[k] || 1; } });
  if (sessionToken && Object.keys(settings).length) socket.emit('settings-save', { settings, times });
}
function applyCloudSettings(s) {
  s = s || {};
  const rT = s._t || {}; const lT = cloudTimes(); const up = [];
  for (const k in CLOUD_KEYS) {
    const rt = +rT[k] || 0; const lt = +lT[k] || 0;
    if (k in s && rt > lt) {
      lsSet.call(localStorage, CLOUD_KEYS[k], k === 'theme' ? String(s[k]) : (k === 'hideStatus' ? !s[k] : s[k]) ? 'on' : 'off');
      setCloudTime(k, rt);
    } else if (cloudValue(k) !== undefined && (lt > rt || !(k in s))) up.push(k);
  }
  pushCloudKeys(up);
}
let cloudTimer = 0;
const cloudDirty = new Set();
const cloudByKey = Object.fromEntries(Object.entries(CLOUD_KEYS).map(([k, v]) => [v, k]));
Storage.prototype.setItem = function (key, v) {
  lsSet.call(this, key, v);
  const k = this === localStorage && cloudByKey[key];
  if (!k) return;
  setCloudTime(k, Date.now());
  cloudDirty.add(k);
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(() => { pushCloudKeys([...cloudDirty]); cloudDirty.clear(); }, 600);
};
// The account's own face: a guest's avatar never carries into it.
// An account with no face yet keeps this browser's, which the next register
// saves to it, so nobody is asked to pick again. Returns true when it changed.
function applyAccountFace(face) {
  if (!face) return false;
  const avatar = String(face).slice(0, 2) === 'c:' ? face : ANIMAL_AVATAR_PREFIX + face;
  if (!validAvatarId(avatar) || avatar === localStorage.getItem('talklive_avatar')) return false;
  localStorage.setItem('talklive_avatar', avatar);
  if (avatar.slice(0, 2) === 'c:') localStorage.removeItem('talklive_animal');
  else localStorage.setItem('talklive_animal', face);
  return true;
}

function storeLogin(nickname, token, profileClientId, identityToken) {
  localStorage.setItem('talklive_nickname', nickname);
  if (token) {
    sessionToken = token;
    localStorage.setItem('talklive_session', token);
  }
  // Signing in on a new device: take on the profile the account is linked to.
  // Every caller reloads straight after, which is what this needs.
  adoptLinkedProfile(profileClientId, identityToken);
}

socket.on('login-result', ({ ok, nickname, email, error, sessionToken: token, profileClientId, identityToken, animal, settings }) => {
  endAccountRequest();
  if (!ok) return showAccountStatus(error, 'error');
  storeLogin(nickname, token, profileClientId, identityToken);
  applyAccountFace(animal);
  applyCloudSettings(settings);
  storeAccountEmail(email);
  finishAuth(t('authWelcomeBack', { name: nickname }));
});

socket.on('signup-result', ({ ok, nickname, email, error, errorKey, sessionToken: token, profileClientId, identityToken, settings }) => {
  endAccountRequest();
  if (window.AccountUI) window.AccountUI.otpResult(!!ok, error);
  if (errorKey === 'underage') { blockUnderage(); return; }
  // A wrong code is said under the code tiles, not twice.
  if (!ok && errorKey === 'signupCode' && window.AccountUI) return;
  if (!ok) {
    showAccountStatus(errorKey === 'modeSignupsPaused' ? t(errorKey) : error, 'error');
    if (errorKey === 'signupCode') { markInvalidField(signupCode); return; }
    // Anything else is about the details, not the code: back to step 1.
    resetSignupStep();
    // Point at the field the server is complaining about.
    const about = /email/i.test(error || '') ? signupEmail
      : /password/i.test(error || '') && !/username/i.test(error || '') ? signupPassword
      : /username/i.test(error || '') ? signupUsername
      : null;
    markInvalidField(about);
    return;
  }
  resetSignupStep();
  storeLogin(nickname, token, profileClientId, identityToken);
  applyCloudSettings(settings);
  storeAccountEmail(email);
  finishAuth(t('statusAccountCreated', { name: nickname }));
});

// Answer to the silent re-login sent on every (re)connect. Success refreshes
// the signed-in UI; failure (expired/revoked token) cleans up so the app never
// pretends to be signed in when the server disagrees.
socket.on('resume-session-result', ({ ok, nickname, email, profileClientId, identityToken, settings, animal }) => {
  if (ok) {
    if (settings && Object.keys(settings).length) applyCloudSettings(settings);
    // A face changed on another device: show it here too (once per load).
    if (applyAccountFace(animal)) {
      myAvatar = localStorage.getItem('talklive_avatar');
      myAnimal = animalAvatarId(myAvatar);
      renderLinkProfilePrompts();
      registerProfile();
    }
    // This device signed in elsewhere since it last loaded (or signed in
    // before profiles were linked at all), so it is holding the wrong profile.
    // Reload once on the right one; the guard keeps a server that keeps
    // answering with an unexpected id from turning that into a reload loop.
    if (adoptLinkedProfile(profileClientId, identityToken)) {
      let reloaded = false;
      try { reloaded = sessionStorage.getItem('talklive_profile_adopted') === '1'; } catch (e) { /* private mode */ }
      if (!reloaded) {
        try { sessionStorage.setItem('talklive_profile_adopted', '1'); } catch (e) { /* private mode */ }
        return reloadPage();
      }
    }
    const emailChanged = (email || '') !== accountEmail;
    if (emailChanged) storeAccountEmail(email);
    if (nickname && nickname !== accountNickname) {
      accountNickname = nickname;
      localStorage.setItem('talklive_nickname', nickname);
      renderAccountState();
      registerProfile();
    } else if (emailChanged) {
      renderAccountState();
    }
  } else {
    // The session was revoked (signed out on all devices, password changed
    // elsewhere): the account's profile leaves this browser with it.
    const heldAccountProfile = !!sessionToken && /^a_/.test(getClientId() || '');
    sessionToken = null;
    accountNickname = null;
    storeAccountEmail('');
    localStorage.removeItem('talklive_session');
    localStorage.removeItem('talklive_nickname');
    if (heldAccountProfile) {
      forgetLocalAccount();
      return reloadPage();
    }
    renderAccountState();
  }
});

socket.on('update-nickname-result', ({ ok, nickname, error, errorKey }) => {
  const fromSettings = nicknameSaveFromSettings;
  nicknameSaveFromSettings = false;
  if (!ok) {
    if (errorKey) error = t(errorKey);
    if (fromSettings) {
      showToast(error || t('statusNicknameUpdated'), error ? 'error' : 'success');
      setNameStatus(error || t('nameSavedInline'), error ? 'error' : 'success');
      syncSaveNameBtn();
      return;
    }
    return showAccountStatus(error, 'error');
  }
  accountNickname = nickname;
  localStorage.setItem('talklive_nickname', nickname);
  renderAccountState();
  renderSettingsProfileRow();
  if (fromSettings) { showToast(t('tempNameSaved'), 'success'); setNameStatus(t('nameSavedInline'), 'success'); }
  else showAccountStatus(t('statusNicknameUpdated'), 'success');
});

socket.on('change-password-result', ({ ok, error, sessionToken: token }) => {
  if (!ok) return showAccountStatus(error, 'error');
  // Other devices were signed out by the change; this one got a fresh token.
  if (token) {
    sessionToken = token;
    localStorage.setItem('talklive_session', token);
  }
  currentPasswordInput.value = '';
  newPasswordInput.value = '';
  syncPasswordBtnState();
  showAccountStatus(t('statusPasswordChanged'), 'success');
});

// --- Friends: dropdown menu under the header button (not a separate page) ---
friendsBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!friendsDropdown.classList.contains('open')) {
    renderFriendsList();
    renderSentRequests();
    syncFriendsTabCounts();
    // Open where the badge pointed: something to answer (a request, a
    // call-back) wins; otherwise unread messages live under Friends. News
    // alone ("accepted your request") used to pull the panel to Requests and
    // hide the messages the badge was actually counting.
    const answerable = requestRows().some((n) => n.type === 'friend_request' || n.type === 'call_back_request');
    const unseenNews = requestRows().some((n) => needsAttention(n));
    const tab = answerable || (unseenNews && !totalUnreadMessages()) ? 'requests' : 'friends';
    openSidePanel(friendsDropdown, friendsOverlay);
    showFriendsTab(tab);
    updateScrollLock();
  } else {
    closeSidePanel(friendsDropdown, friendsOverlay);
    updateScrollLock();
  }
});
closeFriendsBtn.addEventListener('click', () => {
  closeSidePanel(friendsDropdown, friendsOverlay);
  updateScrollLock();
});

// --- Swipe to close a side panel -------------------------------------------
// Swipes only ever close, never open. A side panel goes back out the edge it
// came in from: toward the left for one on the left, toward the right for one
// on the right (the side flips under RTL, so it is read from the page).
function makeSideSwipeClosable(panel, close) {
  if (!panel) return;
  let startX = null;
  let startY = 0;
  const fromLeft = () => {
    const r = panel.getBoundingClientRect();
    return r.left + r.width / 2 < window.innerWidth / 2
      || (r.width >= window.innerWidth - 1 && document.documentElement.dir === 'rtl');
  };
  panel.addEventListener('touchstart', (e) => {
    startX = null;
    if (!panel.classList.contains('open') || e.touches.length !== 1) return;
    // A slider is dragged sideways; that drag is not a swipe.
    if (e.target.closest && e.target.closest('input[type="range"]')) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
  }, { passive: true });
  panel.addEventListener('touchmove', (e) => {
    if (startX === null) return;
    const dx = e.touches[0].clientX - startX;
    const dy = e.touches[0].clientY - startY;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    startX = null;
    if ((dx < 0) === fromLeft()) close();
  }, { passive: true });
  panel.addEventListener('touchend', () => { startX = null; });
  panel.addEventListener('touchcancel', () => { startX = null; });
}
makeSideSwipeClosable(friendsDropdown, () => {
  closeSidePanel(friendsDropdown, friendsOverlay);
  updateScrollLock();
});

// Phone glyph shared by the live call button and its offline (greyed) state.
const FRIEND_CALL_SVG = '<svg viewBox="0 0 24 24" fill="white" aria-hidden="true"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg>';

// Each row: online/offline dot + flag + username on the left (tap → chat box),
// small green call button on the right. Tapping the avatar opens the profile view.
// Small glyphs for list rows: a pinned friend and a muted conversation.
const PIN_SVG = '<svg class="friend-flag-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M15 3l6 6-3 1-4 4 .5 4.5L13 20l-3.5-3.5L4 22l-.5-.5L9 16l-3.5-3.5L7 11l4.5.5 4-4z"/></svg>';
const DISAPPEAR_SVG = '<svg class="friend-flag-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/></svg>';
const MUTE_SVG = '<svg class="friend-flag-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4z"/><path d="M22 9l-6 6M16 9l6 6"/></svg>';

// Filter box above the friends list, only once the list is long enough to need
// one. Built here rather than in index.html: it is an affordance for the few
// with many friends, and the page's first paint stays as small as it was.
let friendsFilter = '';
let friendsSearchInput = null;
function ensureFriendsSearch() {
  const need = friendsData.length >= 6;
  if (!friendsSearchInput && need) {
    const wrap = document.createElement('div');
    wrap.className = 'friends-search';
    friendsSearchInput = document.createElement('input');
    friendsSearchInput.type = 'search';
    friendsSearchInput.className = 'friends-search-input';
    friendsSearchInput.autocomplete = 'off';
    friendsSearchInput.maxLength = 40;
    friendsSearchInput.addEventListener('input', () => {
      friendsFilter = friendsSearchInput.value.trim().toLowerCase();
      renderFriendsList();
    });
    wrap.appendChild(friendsSearchInput);
    friendsList.before(wrap);
  }
  if (!friendsSearchInput) return;
  friendsSearchInput.placeholder = t('searchFriends');
  friendsSearchInput.setAttribute('aria-label', t('searchFriends'));
  friendsSearchInput.parentNode.classList.toggle('hidden', !need);
  if (!need && friendsFilter) { friendsFilter = ''; friendsSearchInput.value = ''; }
}

const suggestedWrap = document.getElementById('suggestedWrap');
const suggestedList = document.getElementById('suggestedList');

// Name, private nickname, real name or country - whatever someone remembers.
function personMatches(p, q) {
  if (!q) return true;
  return [friendLabel(p), p.username, getCountryName(p.countryCode), p.countryCode]
    .some((v) => String(v || '').toLowerCase().includes(q));
}

function renderSuggested() {
  if (!suggestedWrap) return;
  const people = suggestedPeople();
  suggestedWrap.classList.toggle('hidden', people.length === 0);
  if (!people.length) return;
  suggestedList.innerHTML = '';
  people.forEach((p) => {
    const unread = unreadCountFor(p.clientId);
    const row = document.createElement('div');
    row.className = 'tl-suggest-item';
    row.innerHTML = `
      <button type="button" class="tl-suggest-who" data-id="${escapeHtml(p.clientId)}" title="${escapeHtml(t('openProfile'))}">
        <span class="tl-suggest-face" aria-hidden="true">${genderIcon(p.avatar, 30)}<span class="tl-rail-presence${p.online ? ' is-online' : ''}"></span></span>
        <span class="tl-suggest-text">
          <strong>${getFlagImg(p.countryCode)} ${escapeHtml(p.username || t('someone'))}</strong>
          <small>${escapeHtml(historySubline(p))}</small>
        </span>
      </button>
      ${unread ? `<button type="button" class="friend-msg-btn history-msg-btn" data-id="${escapeHtml(p.clientId)}" title="${escapeHtml(t('messageBack'))}" aria-label="${escapeHtml(t('messageBack'))}">${ICONS.chat}<span class="unread-badge">${unread > 99 ? '99+' : unread}</span></button>` : ''}
      ${relationTo(p.clientId) === 'stranger' ? `<button type="button" class="btn btn-primary tl-suggest-add history-add-btn" data-id="${escapeHtml(p.clientId)}">+ ${escapeHtml(t('addShort'))}</button>` : ''}
      <button type="button" class="tl-row-remove met-remove-btn" data-id="${escapeHtml(p.clientId)}" title="${escapeHtml(t('remove'))}" aria-label="${escapeHtml(t('remove'))}">${ICONS.close}</button>
    `;
    suggestedList.appendChild(row);
  });
}

if (suggestedList) {
  suggestedList.addEventListener('click', (e) => {
    const add = e.target.closest('.history-add-btn');
    if (add) {
      add.disabled = true;
      quickAddFriend(add.dataset.id);
      return;
    }
    const remove = e.target.closest('.met-remove-btn');
    if (remove) {
      const id = remove.dataset.id;
      // Gone from this list at once; the state-sync that follows agrees.
      callHistory = callHistory.filter((h) => h.clientId !== id);
      serverHistory = serverHistory.filter((h) => h.clientId !== id);
      socket.emit('remove-history-entry', { clientId: id });
      renderSuggested();
      renderHistory();
      updateFriendsMsgBadge();
      syncFriendsTabCounts();
      return;
    }
    const msg = e.target.closest('.history-msg-btn');
    if (msg) {
      closeSidePanel(friendsDropdown, friendsOverlay);
      openFriendChat(msg.dataset.id);
      return;
    }
    const who = e.target.closest('.tl-suggest-who');
    if (who) openUserProfile(personById(who.dataset.id));
  });
}

function renderFriendsList() {
  renderRailFriends();
  renderSuggested();
  ensureFriendsSearch();
  if (friendsData.length === 0) {
    // A dead end used to sit here: one line of text and nothing to press.
    // The two real ways to make a friend are one tap away instead.
    friendsList.innerHTML = `<div class="tl-empty"><p>${escapeHtml(t('noFriendsYet'))}</p>
      <div class="tl-empty-actions">
        <button type="button" class="btn btn-primary tl-empty-cta" data-empty-act="call">${escapeHtml(t('tapToTalk'))}</button>
        <button type="button" class="btn btn-secondary tl-empty-cta" data-empty-act="share"${myFriendId ? '' : ' disabled'}>${escapeHtml(t('shareMyId'))}</button>
      </div></div>`;
    return;
  }
  friendsList.innerHTML = '';
  // An inbox, not a phone book: pinned friends first, then whoever has
  // something unread, then whoever is here right now, then the most recent
  // conversation.
  const lastTs = (f) => (f.last && f.last.ts) || 0;
  const sorted = [...friendsData].sort((a, b) => (
    Number(!!b.pinned) - Number(!!a.pinned)
    || Number(unreadCountFor(b.clientId) > 0) - Number(unreadCountFor(a.clientId) > 0)
    || Number(!!b.online) - Number(!!a.online)
    || lastTs(b) - lastTs(a)
  ));
  // Matches the name shown, the name they chose, their country and their
  // friend ID (typed with or without the #).
  const shown = friendsFilter
    ? sorted.filter((f) => [friendLabel(f), f.username, getCountryName(f.countryCode) || '', f.friendId || '', String(f.friendId || '').replace('#', '')]
      .some((s) => String(s || '').toLowerCase().includes(friendsFilter)))
    : sorted;
  if (!shown.length) {
    friendsList.innerHTML = `<p class="tl-empty">${escapeHtml(t('noFriendsMatch'))}</p>`;
    return;
  }
  shown.forEach((f) => {
    const unread = unreadCountFor(f.clientId);
    const typing = typingFrom.has(f.clientId);
    const preview = typing ? t('friendTyping') : previewText(f.last);
    const item = document.createElement('div');
    item.className = 'friend-item' + (unread > 0 ? ' has-unread' : '') + (f.pinned ? ' is-pinned' : '');
    // Laid out like a messenger inbox: presence rides on the avatar, the name
    // has its line to itself (beside two actions it was cut to three letters),
    // and the second line is the conversation - or, before there is one, where
    // they are. When they last spoke sits beside the name, so the preview
    // keeps the full width of its line rather than five letters of it.
    const stamp = f.last && f.last.ts ? rowStamp(f.last.ts) : '';
    const second = preview
      ? `<span class="friend-item-preview${unread > 0 ? ' is-unread' : ''}${typing ? ' is-typing' : ''}">${escapeHtml(preview)}</span>`
      : `<span class="friend-status-text ${f.online ? 'is-online' : 'is-offline'}">${escapeHtml(presenceText(f))}</span>`;
    item.innerHTML = `
      <button type="button" class="friend-avatar-btn" data-id="${escapeHtml(f.clientId)}" title="${escapeHtml(t('profile'))}" aria-label="${escapeHtml(t('profile'))}">${genderIcon(f.avatar, 30)}<span class="friend-presence-dot${f.online ? ' is-online' : ''}" aria-hidden="true"></span></button>
      <div class="friend-item-info friend-row-main" data-id="${escapeHtml(f.clientId)}" role="button" tabindex="0" aria-label="${escapeHtml(t('chatWith', { name: friendLabel(f) }))}${f.online ? ' - ' + escapeHtml(t('online')) : ''}">
        <span class="friend-item-line">
          <span class="friend-item-name">${getFlagImg(f.countryCode)} <span class="friend-item-label">${escapeHtml(friendLabel(f))}</span>${f.pinned ? PIN_SVG : ''}${mutedIds.has(f.clientId) ? MUTE_SVG : ''}</span>
          ${stamp ? `<span class="friend-item-time${unread > 0 ? ' is-unread' : ''}">${escapeHtml(stamp)}</span>` : ''}
        </span>
        ${disappearingChats.has(f.clientId) ? `<span class="friend-item-line friend-item-disappearing">${DISAPPEAR_SVG}${escapeHtml(t('disappearingOn'))}</span>` : ''}
        <span class="friend-item-line">
          ${second}
          ${unread > 0 ? `<span class="unread-badge">${unread > 99 ? '99+' : unread}</span>` : ''}
        </span>
      </div>
      <button type="button" class="friend-msg-btn" data-id="${escapeHtml(f.clientId)}" title="${escapeHtml(t('chat'))}" aria-label="${escapeHtml(t('chat'))}">
        ${ICONS.chat}
      </button>
      <button type="button" class="friend-call-btn" data-id="${escapeHtml(f.clientId)}" data-name="${escapeHtml(friendLabel(f))}" title="${escapeHtml(t('callBack'))}" aria-label="${escapeHtml(t('callBack'))}">
        ${FRIEND_CALL_SVG}
      </button>
    `;
    friendsList.appendChild(item);
  });
  // A call-back ringing out: the re-render (any state-sync, which the call
  // itself triggers by re-registering) replaced the spinning button with a
  // plain one, so the tap looked like it had done nothing. Carry it over.
  reattachCallbackSpinner(friendsList, '.friend-call-btn');
}

friendsList.addEventListener('click', (e) => {
  const emptyAct = e.target.closest('[data-empty-act]');
  if (emptyAct) {
    if (emptyAct.dataset.emptyAct === 'share') shareFriendIdBtn.click();
    else {
      closeSidePanel(friendsDropdown, friendsOverlay);
      updateScrollLock();
      startTalkingFromPanel();
    }
    return;
  }
  const removeBtn = e.target.closest('.friend-remove-btn');
  if (removeBtn) {
    const id = removeBtn.dataset.id;
    showConfirm({ title: 'removeFriend', text: 'confirmRemoveFriend', okKey: 'remove' }).then((ok) => {
      if (ok) socket.emit('remove-friend', { friendClientId: id });
    });
    return;
  }
  const avatarBtn = e.target.closest('.friend-avatar-btn');
  const msgBtn = e.target.closest('.friend-msg-btn');
  const callBtn = e.target.closest('.friend-call-btn');
  const laterBtn = e.target.closest('.friend-call-later-btn');
  const rowMain = e.target.closest('.friend-row-main');
  if (laterBtn) {
    // Queue a call-back request for the offline friend, delivered when they're
    // back online. Reflect it inline so the user knows it went through.
    socket.emit('call-back-request-later', { targetClientId: laterBtn.dataset.id });
    laterBtn.textContent = t('requestSentLater');
    laterBtn.classList.add('sent');
    laterBtn.disabled = true;
  } else if (avatarBtn) {
    openFriendProfile(avatarBtn.dataset.id);
  } else if (msgBtn) {
    openFriendChat(msgBtn.dataset.id);
  } else if (callBtn) {
    // Rule 11: don't dismiss the menu - swap the call icon into an in-place
    // spinner and keep it there until the peer accepts (then we jump to the
    // call screen) or the request fails. If the peer turns out to be offline we
    // keep the panel and grey the button (see call-back-request-result) rather
    // than dropping back to the landing screen. Tapping a greyed button retries.
    startCallbackSpinner(callBtn);
    requestCallBack(callBtn.dataset.id, callBtn.dataset.name, { deferUI: true });
  } else if (rowMain) {
    openFriendChat(rowMain.dataset.id);
  }
});

friendsList.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const rowMain = e.target.closest('.friend-row-main');
  if (!rowMain) return;
  e.preventDefault();
  openFriendChat(rowMain.dataset.id);
});

// Turn a friend's call button into its offline (greyed, red-dotted) state and
// surface a "send request for later" chip. Keeps the friends panel intact so an
// offline callback never bounces the user to the "tap to talk" landing screen.
function markFriendCallOffline(clientId) {
  const btn = friendsList.querySelector(`.friend-call-btn[data-id="${CSS.escape(clientId)}"]`);
  if (!btn) return;
  btn.classList.remove('is-loading');
  btn.classList.add('is-offline');
  btn.disabled = false;
  btn.title = t('friendOffline');
  btn.setAttribute('aria-label', t('friendOffline'));
  btn.innerHTML = `${FRIEND_CALL_SVG}<span class="friend-call-offline-dot" aria-hidden="true"></span>`;
  const item = btn.closest('.friend-item');
  if (item && !item.querySelector('.friend-call-later-btn')) {
    const later = document.createElement('button');
    later.type = 'button';
    later.className = 'friend-call-later-btn';
    later.dataset.id = clientId;
    later.textContent = t('sendRequestLater');
    item.appendChild(later);
  }
}

// --- Friend profile view: avatar, name, status + Remove Friend / Block User ---
let activeProfileFriendId = null;

// Where this user and that one stand, which is what the profile's actions are:
//  'friend'   - chat, report, remove, block
//  'incoming' - they asked: confirm or dismiss
//  'pending'  - this user asked and is waiting: nothing to do but report
//  'stranger' - met in a call, never asked: ask
function relationTo(clientId) {
  if (friendsData.some((f) => f.clientId === clientId)) return 'friend';
  if (friendRequestsData.some((r) => r.clientId === clientId)) return 'incoming';
  if (sentRequestsData.some((r) => r.clientId === clientId)) return 'pending';
  return 'stranger';
}

// Everything this client knows about someone, from the freshest list that has
// them. A profile opened from a notification, or refreshed by a state-sync,
// used to get a bare { clientId } - a sheet with no name, flag or avatar.
function personById(clientId, fallback) {
  const lists = [friendsData, friendRequestsData, sentRequestsData, historyEntries()];
  for (const list of lists) {
    const hit = list.find((p) => p.clientId === clientId);
    if (hit) return fallback ? { ...fallback, ...hit } : hit;
  }
  return { clientId, ...(fallback || {}) };
}

// One profile sheet for everyone: friends opened from the friends list, and
// people met in a call who are not (yet) friends. Only the actions differ.
function openUserProfile(person) {
  if (!person || !person.clientId) return;
  const relation = relationTo(person.clientId);
  const friend = friendsData.find((f) => f.clientId === person.clientId);
  const known = friend || person;
  activeProfileFriendId = person.clientId;
  activeProfileRelation = relation;
  friendProfileAvatar.innerHTML = chatPersonFace(known, 72);
  friendProfileName.innerHTML = `${getFlagImg(known.countryCode)} ${escapeHtml(friendLabel(known))}`;
  // Their cover behind the header, and the badge they hold beside their name.
  const shown = Object.assign({}, person, known);
  paintBadgeChip(friendProfileName, shown.badges, 18);
  paintCover(friendProfileModal.querySelector('.friend-profile-cover'), shown.cover, false);
  const countryName = getCountryName(known.countryCode);
  // Whichever list knows them best carries their ID (callers often pass a bare
  // name and clientId).
  renderProfileIdLine(known.friendId || person.friendId || personById(person.clientId).friendId || null);
  const online = !!known.online;
  // Presence is shown to anyone the server reports it for - friends, and
  // recent people - so "message back" can say whether they are around.
  const hasPresence = relation === 'friend' || 'online' in known || !!known.lastSeen;
  const presence = hasPresence
    ? `<span class="friend-status-text ${online ? 'is-online' : 'is-offline'}">${escapeHtml(presenceText(known))}</span>`
    : '';
  // "You talked before" is only true of someone in the history - a person
  // found by their ID has never spoken to this user.
  const met = historyEntries().find((h) => h.clientId === person.clientId);
  const relationKey = relation === 'stranger' && !met ? 'profileRelation_new' : 'profileRelation_' + relation;
  friendProfileStatus.innerHTML = (countryName ? `${escapeHtml(countryName)} · ` : '') + (relation === 'friend'
    ? presence
    : `<span class="friend-relation-text">${escapeHtml(t(relationKey))}</span>${presence ? ' · ' + presence : ''}`);
  // How you know them: the one thing a profile on an app of strangers can
  // usefully remind you of.
  const metLine = met ? historySubline(met, { long: true }) : '';
  friendProfileMet.textContent = metLine;
  friendProfileMet.classList.toggle('hidden', !metLine);
  renderProfileFilms(person.clientId);

  // "Really <their own name>" - only when this account has renamed them, so a
  // friend you gave a private label to is still identifiable by the name they
  // chose for themselves.
  const renamed = relation === 'friend' && friend && friend.nickname && friend.nickname !== friend.username;
  friendProfileRealName.classList.toggle('hidden', !renamed);
  if (renamed) friendProfileRealName.textContent = t('realName', { name: friend.username });

  // Chat is for anyone the server lets this user message: friends, and
  // recent matches ("message back"). Block is for everyone - it used to be
  // friends-only, so the one person you most wanted gone after a bad call
  // could only be reported, never simply blocked.
  friendProfileChatBtn.classList.toggle('hidden', !canMessage(person.clientId) && !inCallWith(person.clientId));
  // A heart for someone from your recent people or the call you are in (likes.js).
  if (window.TalkLiveLikes) window.TalkLiveLikes.decorateProfile(person, !!met || inCallWith(person.clientId));
  // Calling: anyone this user can reach - friends, and people met before.
  // Someone offline is offered a call request for later instead of an error.
  // Never the person this user is already on a call with.
  if (friendProfileCallBtn) {
    const callable = !inCallWith(person.clientId)
      && (relation === 'friend' || canMessage(person.clientId));
    friendProfileCallBtn.classList.toggle('hidden', !callable);
  }
  friendProfileRenameBtn.classList.toggle('hidden', relation !== 'friend');
  renderProfilePinBtn(relation === 'friend' ? friend : null);
  friendProfileRemoveBtn.classList.toggle('hidden', relation !== 'friend');
  document.getElementById('friendProfileManageRow').classList.toggle('hidden', relation !== 'friend');
  friendProfileBlockBtn.classList.remove('hidden');
  friendProfileAddBtn.classList.toggle('hidden', relation !== 'stranger');
  friendProfileAcceptBtn.classList.toggle('hidden', relation !== 'incoming');
  friendProfileDeclineBtn.classList.toggle('hidden', relation !== 'incoming');
  friendProfilePending.classList.toggle('hidden', relation !== 'pending');
  if (friendProfileCancelBtn) friendProfileCancelBtn.classList.toggle('hidden', relation !== 'pending');

  // Opened from the Friends panel: closing the profile goes back there, not
  // all the way out to the screen underneath.
  profileBackToFriends = friendsDropdown.classList.contains('open') || (profileBackToFriends && friendProfileModal.classList.contains('open'));
  closeSidePanel(friendsDropdown, friendsOverlay);
  openSidePanel(friendProfileModal, friendProfileOverlay);
}

let profileFilmsBox = null;
function renderProfileFilms(clientId) {
  if (!profileFilmsBox) friendProfileMet.after(profileFilmsBox = document.createElement('div'));
  profileFilmsBox.hidden = true;
  profileFilmsBox.dataset.for = clientId;
  withFilms((F) => F.show(profileFilmsBox, clientId, socket));
}

let profileBackToFriends = false;
// Dismissing the profile (X, the backdrop, Back/Escape) - as opposed to an
// action in it that goes somewhere else, which closes it directly.
function dismissFriendProfile() {
  closeSidePanel(friendProfileModal, friendProfileOverlay);
  if (!profileBackToFriends) return;
  profileBackToFriends = false;
  renderFriendsList();
  openSidePanel(friendsDropdown, friendsOverlay);
}

// Their public ID under their name, with a copy button: the way to find
// them again from anywhere, and to tell two people with the same name apart.
let profileIdLine = null;
function renderProfileIdLine(id) {
  if (!profileIdLine) {
    profileIdLine = document.createElement('div');
    profileIdLine.className = 'friend-profile-idline';
    profileIdLine.innerHTML = '<span class="friend-profile-idlabel"></span><strong></strong><button type="button" class="friend-profile-idcopy"></button>';
    profileIdLine.querySelector('button').addEventListener('click', async () => {
      const v = profileIdLine.querySelector('strong').textContent;
      try { await navigator.clipboard.writeText(v); showToast(t('idCopiedTheirs'), 'info'); } catch (_) { /* no clipboard */ }
    });
    friendProfileName.after(profileIdLine);
  }
  profileIdLine.classList.toggle('hidden', !id);
  if (!id) return;
  profileIdLine.querySelector('.friend-profile-idlabel').textContent = t('idLabel');
  profileIdLine.querySelector('strong').textContent = id;
  const copy = profileIdLine.querySelector('button');
  copy.textContent = t('copyFriendId');
  copy.setAttribute('aria-label', `${t('copyFriendId')} ${id}`);
}

// Pin / unpin, next to Rename. Built on first use so index.html stays as it was.
let friendProfilePinBtn = null;
function renderProfilePinBtn(friend) {
  if (!friendProfilePinBtn) {
    friendProfilePinBtn = document.createElement('button');
    friendProfilePinBtn.type = 'button';
    friendProfilePinBtn.className = 'btn btn-secondary';
    friendProfilePinBtn.addEventListener('click', () => {
      const f = friendsData.find((x) => x.clientId === activeProfileFriendId);
      if (!f) return;
      const pinned = !f.pinned;
      socket.emit('pin-friend', { friendClientId: f.clientId, pinned });
      // Painted now; the state-sync that follows says the same (or undoes it
      // if the pin limit was reached).
      if (pinned) f.pinned = true; else delete f.pinned;
      renderFriendsList();
      renderProfilePinBtn(f);
      showToast(t(pinned ? 'friendPinned' : 'friendUnpinned', { name: friendLabel(f) }), 'info');
    });
    friendProfileRenameBtn.after(friendProfilePinBtn);
  }
  friendProfilePinBtn.classList.toggle('hidden', !friend);
  if (!friend) return;
  friendProfilePinBtn.innerHTML = `${PIN_SVG}<span>${escapeHtml(t(friend.pinned ? 'unpinFriend' : 'pinFriend'))}</span>`;
}

socket.on('pin-friend-result', ({ ok, error } = {}) => {
  if (!ok && error) showError(error);
});

// Mute / unmute the open conversation, from the chat header. Works for anyone
// who can message this user, friend or not.
let friendChatMuteBtn = null;
function renderFriendChatMuteBtn() {
  if (!friendChatMuteBtn) {
    const clearBtn = document.getElementById('friendChatClearBtn');
    if (!clearBtn) return;
    friendChatMuteBtn = document.createElement('button');
    friendChatMuteBtn.type = 'button';
    friendChatMuteBtn.className = 'chat-clear-btn chat-mute-btn';
    friendChatMuteBtn.addEventListener('click', () => {
      const id = activeFriendChatId;
      if (!id) return;
      const muted = !mutedIds.has(id);
      socket.emit('mute-chat', { targetClientId: id, muted });
      if (muted) mutedIds.add(id); else mutedIds.delete(id);
      renderFriendChatMuteBtn();
      renderFriendsList();
      showToast(t(muted ? 'chatMuted' : 'chatUnmuted'), 'neutral');
    });
    clearBtn.before(friendChatMuteBtn);
  }
  const muted = !!activeFriendChatId && mutedIds.has(activeFriendChatId);
  const label = t(muted ? 'unmuteChat' : 'muteChat');
  friendChatMuteBtn.classList.toggle('is-muted', muted);
  friendChatMuteBtn.title = label;
  friendChatMuteBtn.setAttribute('aria-label', label);
  friendChatMuteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
  friendChatMuteBtn.innerHTML = muted ? MUTE_SVG
    : '<svg class="friend-flag-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>';
}

// Whether a direct chat with this person can be opened: friends, and anyone
// among recent people (the server accepts both).
function canMessage(clientId) {
  return friendsData.some((f) => f.clientId === clientId)
    || serverHistory.some((h) => h.clientId === clientId)
    || callHistory.some((h) => h.clientId === clientId);
}

function openFriendProfile(friendClientId) {
  const friend = friendsData.find((f) => f.clientId === friendClientId);
  if (!friend) return;
  openUserProfile(friend);
}

closeFriendProfileBtn.addEventListener('click', () => dismissFriendProfile());

const friendProfileMet = document.getElementById('friendProfileMet');
const friendProfileCallBtn = document.getElementById('friendProfileCallBtn');
if (friendProfileCallBtn) {
  friendProfileCallBtn.addEventListener('click', () => {
    const id = activeProfileFriendId;
    if (!id) return;
    const person = personById(id);
    closeSidePanel(friendProfileModal, friendProfileOverlay);
    requestCallBack(id, labelForClientId(id, person.username) || t('stranger'));
  });
}

friendProfileChatBtn.addEventListener('click', () => {
  if (!activeProfileFriendId) return;
  closeSidePanel(friendProfileModal, friendProfileOverlay);
  // The person you are on a call with: their chat is the in-call one.
  if (inCallWith(activeProfileFriendId)) {
    openChatPanel();
    return;
  }
  openFriendChat(activeProfileFriendId);
});

// --- Renaming a friend ----------------------------------------------------
// Purely this account's own label. The server writes it onto this user's copy
// of the friendship only, so the friend is never notified and never sees it;
// clearing the field puts their own name back everywhere.
const renameFriendModal = document.getElementById('renameFriendModal');
const renameFriendInput = document.getElementById('renameFriendInput');
const renameFriendHint = document.getElementById('renameFriendHint');

function openRenameFriend() {
  const friend = friendsData.find((f) => f.clientId === activeProfileFriendId);
  if (!friend) return;
  renameFriendHint.textContent = t('renameFriendHint', { name: friend.username });
  renameFriendInput.value = friend.nickname || '';
  openModal(renameFriendModal);
  requestAnimationFrame(() => { try { renameFriendInput.focus(); renameFriendInput.select(); } catch (e) {} });
}

function commitRenameFriend(nickname) {
  if (!activeProfileFriendId) return;
  if (nickname && window.TalkLiveNickname) {
    const nick = window.TalkLiveNickname.check(nickname);
    if (!nick.ok) {
      showToast(t(nick.error), 'error');
      renameFriendInput.focus();
      return;
    }
    nickname = nick.value;
  }
  const friend = friendsData.find((f) => f.clientId === activeProfileFriendId);
  socket.emit('rename-friend', { friendClientId: activeProfileFriendId, nickname });
  // Paint it locally so the panels behind the modal change with the tap; the
  // state-sync that follows says exactly the same thing.
  if (friend) {
    if (nickname) friend.nickname = nickname;
    else delete friend.nickname;
    renderFriendsList();
    openUserProfile(friend);
  }
  closeModal(renameFriendModal);
  showToast(nickname
    ? t('renameFriendSaved', { name: nickname })
    : t('renameFriendCleared'), 'success');
}

friendProfileRenameBtn.addEventListener('click', openRenameFriend);
document.getElementById('renameFriendCloseBtn').addEventListener('click', () => closeModal(renameFriendModal));
document.getElementById('renameFriendSaveBtn').addEventListener('click', () => {
  commitRenameFriend(renameFriendInput.value.trim());
});
document.getElementById('renameFriendResetBtn').addEventListener('click', () => commitRenameFriend(''));
renameFriendInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    commitRenameFriend(renameFriendInput.value.trim());
  }
});

friendProfileRemoveBtn.addEventListener('click', async () => {
  if (!activeProfileFriendId) return;
  const ok = await showConfirm({ title: 'removeFriend', text: 'confirmRemoveFriend', okKey: 'remove' });
  if (!ok || !activeProfileFriendId) return;
  socket.emit('remove-friend', { friendClientId: activeProfileFriendId });
  closeSidePanel(friendProfileModal, friendProfileOverlay);
});

friendProfileAddBtn.addEventListener('click', () => {
  if (!activeProfileFriendId) return;
  // Someone found by their ID has never met this user; the ID is what lets
  // the server accept the request, so it has to ride along from here too.
  const viaId = friendIdFound && friendIdFound.clientId === activeProfileFriendId ? friendIdFound.friendId : undefined;
  socket.emit('friend-request', { targetClientId: activeProfileFriendId, friendId: viaId });
  // Flip to Pending immediately rather than waiting for the round trip: the
  // state-sync that follows says the same thing.
  friendProfileAddBtn.classList.add('hidden');
  friendProfilePending.classList.remove('hidden');
  if (friendProfileCancelBtn) friendProfileCancelBtn.classList.remove('hidden');
  activeProfileRelation = 'pending';
  friendProfileStatus.innerHTML = `<span class="friend-relation-text">${escapeHtml(t('profileRelation_pending'))}</span>`;
  // Confirmed by the server's answer below, not assumed: a refused request
  // (limit, block, rate) used to toast "sent" and leave the sheet on Pending.
  profileAddTarget = activeProfileFriendId;
});

let profileAddTarget = null;
socket.on('friend-request-result', ({ ok, sent, error, limitReached } = {}) => {
  const target = profileAddTarget;
  if (!target) return;
  profileAddTarget = null;
  if (ok) {
    if (sent) showToast(t('friendRequestSent'), 'success');
    return;
  }
  // limitReached opens the upgrade sheet elsewhere; anything else is said here,
  // where the user is looking, rather than on the call screen behind the sheet.
  if (error && !limitReached) showToast(error, 'error');
  if (activeProfileFriendId === target && friendProfileModal.classList.contains('open')) {
    openUserProfile(personById(target, { username: friendProfileName.textContent.trim() }));
  }
});

friendProfileAcceptBtn.addEventListener('click', () => {
  if (!activeProfileFriendId) return;
  socket.emit('friend-request-respond', { fromClientId: activeProfileFriendId, accept: true });
  closeSidePanel(friendProfileModal, friendProfileOverlay);
});

friendProfileDeclineBtn.addEventListener('click', () => {
  if (!activeProfileFriendId) return;
  socket.emit('friend-request-respond', { fromClientId: activeProfileFriendId, accept: false });
  closeSidePanel(friendProfileModal, friendProfileOverlay);
});

friendProfileReportBtn.addEventListener('click', async () => {
  if (!activeProfileFriendId) return;
  const ok = await showConfirm({ title: 'report', text: 'confirmReportUser', okKey: 'report' });
  if (!ok || !activeProfileFriendId) return;
  // Reporting someone you are not in a call with: the server records it and
  // blocks the pair, same as an in-call report, without touching any call.
  hangUpOn(activeProfileFriendId);
  socket.emit('report-user', { targetClientId: activeProfileFriendId, reason: 'profile' });
  closeSidePanel(friendProfileModal, friendProfileOverlay);
  showToast(t('reportUserSent'), 'success');
});

friendProfileBlockBtn.addEventListener('click', async () => {
  if (!activeProfileFriendId) return;
  const target = activeProfileFriendId;
  const wasFriend = relationTo(target) === 'friend';
  const name = friendLabel(personById(target)) || t('someone');
  const ok = await showConfirm({ title: 'blockNamed', titleVars: { name }, text: wasFriend ? 'confirmBlockFriend' : 'confirmBlockUser', okKey: 'block' });
  if (!ok) return;
  hangUpOn(target);
  socket.emit('block-friend', { friendClientId: target });
  closeSidePanel(friendProfileModal, friendProfileOverlay);
  // A chat with them may still be open behind the sheet; it is dead now.
  if (activeFriendChatId === target) {
    closeSidePanel(friendChatModal, friendChatOverlay);
    activeFriendChatId = null;
  }
  friendChatCache.delete(target);
  showToast(t('userBlocked'), 'error');
});

if (friendProfileCancelBtn) {
  friendProfileCancelBtn.addEventListener('click', () => {
    if (!activeProfileFriendId) return;
    cancelFriendRequest(activeProfileFriendId);
    friendProfileCancelBtn.classList.add('hidden');
    friendProfilePending.classList.add('hidden');
    friendProfileAddBtn.classList.remove('hidden');
    activeProfileRelation = 'stranger';
    friendProfileStatus.innerHTML = `<span class="friend-relation-text">${escapeHtml(t('profileRelation_stranger'))}</span>`;
  });
}

// Blocking or reporting the person on the other end of a live call ends it
// here too; the server has already cut the pairing, so the call screen must
// not sit on "connected" to nobody.
function hangUpOn(clientId) {
  if (!clientId || !currentPartner || currentPartner.clientId !== clientId) return;
  if (callState === 'idle') return;
  socket.emit('leave');
  goIdleOnCallScreen('statusYouLeft');
}

// Take back a request nobody has answered yet. Painted now; the state-sync
// that follows says the same.
function cancelFriendRequest(clientId) {
  socket.emit('cancel-friend-request', { targetClientId: clientId });
  sentRequestsData = sentRequestsData.filter((r) => r.clientId !== clientId);
  renderSentRequests();
  syncFriendsTabCounts();
  showToast(t('friendRequestCancelled'), 'neutral');
}

// --- Blocked people (Settings > Privacy) -----------------------------------
const blockedList = document.getElementById('blockedList');

function renderBlockedList() {
  if (!blockedList) return;
  if (!blockedData.length) {
    blockedList.innerHTML = `<p class="tl-empty">${escapeHtml(t('noBlockedPeople'))}</p>`;
    return;
  }
  blockedList.innerHTML = '';
  blockedData.forEach((b) => {
    const row = document.createElement('div');
    row.className = 'blocked-row';
    const name = b.username || t('someone');
    row.innerHTML = `
      <span class="blocked-row-avatar" aria-hidden="true">${genderIcon(b.avatar, 30)}</span>
      <span class="blocked-row-text">
        <span class="blocked-row-name">${getFlagImg(b.countryCode)} ${escapeHtml(name)}</span>
        ${b.ts ? `<span class="blocked-row-sub">${escapeHtml(timeAgo(b.ts))}</span>` : ''}
      </span>
      <button type="button" class="tl-unblock-btn" data-id="${escapeHtml(b.clientId)}" data-name="${escapeHtml(name)}">${escapeHtml(t('unblock'))}</button>
    `;
    blockedList.appendChild(row);
  });
}

if (blockedList) {
  blockedList.addEventListener('click', async (e) => {
    const btn = e.target.closest('.tl-unblock-btn');
    if (!btn) return;
    const name = btn.dataset.name;
    // A friend comes back as a friend, with the conversation intact - say so.
    const wasFriend = blockedData.some((b) => b.clientId === btn.dataset.id && b.wasFriend);
    const ok = await showConfirm({ title: 'unblock', text: wasFriend ? 'confirmUnblockFriend' : 'confirmUnblock', textVars: { name }, okKey: 'unblock', okClass: 'btn-primary' });
    if (!ok) return;
    socket.emit('unblock-user', { targetClientId: btn.dataset.id });
    blockedData = blockedData.filter((b) => b.clientId !== btn.dataset.id);
    renderBlockedList();
    showToast(t(wasFriend ? 'unblockedFriend' : 'unblocked', { name }), 'success');
  });
}

// The friends list starts as skeleton rows (index.html); the first state-sync
// replaces them. If no sync arrives (server hiccup, logged-out edge case),
// fall back to the normal empty state so the shimmer can't sit there forever.
let friendsSynced = false;
setTimeout(() => { if (!friendsSynced) renderFriendsList(); }, 5000);

socket.on('state-sync', ({ friends: friendList, friendRequests: requestList, sentRequests: sentList, notifications: notifList, chatHistory: historyList, blocked, muted } = {}) => {
  // Unread friend messages the server sent as notifications are on this device.
  const waiting = new Map();
  (notifList || []).forEach((n) => {
    if (n && n.type === 'message' && n.fromClientId && n.msgId) {
      if (!waiting.has(n.fromClientId)) waiting.set(n.fromClientId, []);
      waiting.get(n.fromClientId).push(n.msgId);
    }
  });
  waiting.forEach((ids, from) => ackFriendMessages(from, ids));
  friendsSynced = true;
  mutedIds = new Set(Array.isArray(muted) ? muted : []);
  friendsData = friendList || [];
  friendRequestsData = requestList || [];
  sentRequestsData = sentList || [];
  dmGateOverrides.clear();
  notifData = notifList || [];
  serverHistory = historyList || [];
  blockedData = blocked || [];
  renderBlockedList();
  renderHistory();
  renderFriendChatStatus();
  renderFriendChatMuteBtn();
  if (activeFriendChatId) { renderFriendChatHeadAv(); applyFriendChatLock(); }
  // Also redraws the friends list, the sent requests and the tab counts.
  renderNotifications();
  syncAddFriendBtn();
  // A first friend is exactly the moment the profile becomes worth keeping.
  renderLinkProfilePrompts();
  renderFriendChatPresence();
  // An open profile sheet is looking at data that just changed - a pending
  // request may have turned into a friendship while it sat there.
  if (activeProfileFriendId && friendProfileModal.classList.contains('open')) {
    // Blocked from another device, or they blocked this user: nothing left to
    // show, and the sheet's buttons would act on someone out of reach.
    if (blockedData.some((x) => x.clientId === activeProfileFriendId)) {
      closeSidePanel(friendProfileModal, friendProfileOverlay);
    } else {
      openUserProfile(personById(activeProfileFriendId, { username: friendProfileName.textContent.trim() }));
    }
  }
});

function notifIcon(type) {
  switch (type) {
    case 'friend_request': return ICONS.person;
    case 'friend_accepted': return ICONS.checkCircle;
    case 'call_back_request': return ICONS.call;
    case 'post_reply': return ICONS.chat;
    default: return ICONS.bell;
  }
}

function notifText(n) {
  // Someone you have renamed should read as the name you gave them here too,
  // otherwise a notification is the one place their old name resurfaces.
  const name = escapeHtml(labelForClientId(n.fromClientId || n.byClientId, n.username));
  switch (n.type) {
    case 'friend_request': return t('notifWantsFriends', { name });
    case 'friend_accepted': return t('notifAccepted', { name });
    case 'call_back_request': return t('notifWantsCallback', { name });
    case 'post_reply': return escapeHtml(t('notifPostReply'));
    default: return escapeHtml(t('notification'));
  }
}

function timeAgo(ts) {
  // A row with no timestamp (an old stored request) must not read "20,000 days ago".
  if (!ts) return '';
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return t('justNow');
  const m = Math.floor(s / 60);
  if (m < 60) return t('minAgo', { n: m });
  const h = Math.floor(m / 60);
  if (h < 24) return t('hourAgo', { n: h });
  return t('dayAgo', { n: Math.floor(h / 24) });
}

function removeNotifLocal(id) {
  notifData = notifData.filter((n) => n.id !== id);
  renderNotifications();
}

// --- Unread messages live on the Friends button/list instead of the requests bell ---
function unreadCountFor(friendClientId) {
  return notifData.filter((n) => n.type === 'message' && n.fromClientId === friendClientId).length;
}

// Only conversations the user can actually open (a friend, or someone in
// History) count. A marker from anyone else sat in the badge with nothing on
// screen that could ever clear it.
function canOpenChatWith(clientId) {
  return !!clientId && !blockedData.some((b) => b.clientId === clientId)
    && (friendsData.some((f) => f.clientId === clientId)
      || serverHistory.some((h) => h.clientId === clientId));
}

function totalUnreadMessages() {
  return notifData.filter((n) => n.type === 'message' && canOpenChatWith(n.fromClientId)).length;
}

// Whether a notification still wants the user. Messages count until read,
// requests and call-backs until answered; "<name> accepted your request" is
// news, and counts only until the Requests tab has been looked at. Every
// accepted request used to sit in the badge until dismissed by hand.
function needsAttention(n) {
  if (n.type === 'friend_accepted' || n.type === 'post_reply') return !n.seen;
  return true;
}

// The Requests tab, built from what is actually pending rather than from the
// inbox alone. A request is its own record on the server; its notification is
// a pointer to it that can be evicted or cleared, which used to leave a
// request nobody could see (and so nobody could answer), or a row for a
// request already answered on another device.
function requestRows() {
  const pending = new Set(friendRequestsData.map((r) => r.clientId));
  const rows = notifData.filter((n) => n.type !== 'message'
    && (n.type !== 'friend_request' || pending.has(n.fromClientId)));
  const shown = new Set(rows.filter((n) => n.type === 'friend_request').map((n) => n.fromClientId));
  friendRequestsData.forEach((r) => {
    if (shown.has(r.clientId)) return;
    rows.push({
      id: 'req:' + r.clientId, type: 'friend_request', fromClientId: r.clientId,
      username: r.username, countryCode: r.countryCode, message: r.message, ts: r.ts || 0,
    });
  });
  return rows.sort((a, b) => (a.ts || 0) - (b.ts || 0));
}

function friendsBadgeCount() {
  return totalUnreadMessages() + requestRows().filter(needsAttention).length;
}

function updateFriendsMsgBadge() {
  const count = friendsBadgeCount();
  friendsMsgBadge.textContent = count > 99 ? '99+' : String(count);
  friendsMsgBadge.classList.toggle('hidden', count === 0);
  showCountOutsidePage(count);
}

// The same count where it can be seen with the page in the background: the
// tab title, and the icon of the installed app. A message that arrived while
// you were in another tab used to leave no trace until you came back.
function showCountOutsidePage(count) {
  const base = document.title.replace(/^\(\d+\+?\)\s*/, '');
  const next = count > 0 ? `(${count > 99 ? '99+' : count}) ${base}` : base;
  if (document.title !== next) document.title = next;
  try {
    if (count > 0 && navigator.setAppBadge) navigator.setAppBadge(count).catch(() => {});
    else if (!count && navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
  } catch (_) { /* unsupported */ }
}

// Looking at the Requests tab is what "seen" means for news rows.
function markRequestsSeen() {
  const news = (n) => n.type === 'friend_accepted' || n.type === 'post_reply';
  if (!notifData.some((n) => news(n) && !n.seen)) return;
  notifData.forEach((n) => { if (news(n)) n.seen = true; });
  socket.emit('mark-notifications-seen');
  updateFriendsMsgBadge();
  syncFriendsTabCounts();
}

// The requests list (friend requests, accepted-friend confirmations, call-back
// requests) lives at the top of the Friends dropdown; new message notifications
// surface as unread badges on the Friends button/list instead.
const requestsSubhead = document.getElementById('requestsSubhead');
function renderNotifications() {
  const visible = requestRows();
  notifList.classList.toggle('no-requests', visible.length === 0);
  // "Waiting on you" is true of a request or a call-back to answer, never of
  // news ("Sam accepted your request"). Asks come first under that heading;
  // news gets its own "Updates" heading below them, instead of both sharing one
  // list that made news read as an unanswered ask.
  const isAsk = (n) => n.type === 'friend_request' || n.type === 'call_back_request';
  const asks = [...visible].reverse().filter(isAsk);
  const news = [...visible].reverse().filter((n) => !isAsk(n));
  if (requestsSubhead) {
    requestsSubhead.textContent = t(asks.length || !visible.length ? 'waitingOnYou' : 'updates');
  }

  if (visible.length === 0) {
    notifList.innerHTML = `<p class="tl-empty">${escapeHtml(t('noRequestsYet'))}</p>`;
  } else {
    notifList.innerHTML = '';
    [...asks, ...news].forEach((n) => {
      if (asks.length && n === news[0]) {
        const head = document.createElement('p');
        head.className = 'tl-subhead notif-updates-head';
        head.textContent = t('updates');
        notifList.appendChild(head);
      }
      const item = document.createElement('div');
      item.className = 'notif-item' + (needsAttention(n) ? '' : ' is-seen');
      let actions = '';
      if (n.type === 'friend_request') {
        actions = `
          <button type="button" class="btn-chip btn-chip-accept notif-confirm-btn" data-id="${n.id}" data-from="${escapeHtml(n.fromClientId)}">${ICONS.check} ${escapeHtml(t('confirm'))}</button>
          <button type="button" class="btn-chip notif-dismiss-btn" data-id="${n.id}" data-from="${escapeHtml(n.fromClientId)}">${ICONS.close} ${escapeHtml(t('dismiss'))}</button>
        `;
      } else if (n.type === 'friend_accepted') {
        actions = `
          <button type="button" class="btn-chip btn-chip-accept notif-open-chat-btn" data-id="${n.id}" data-from="${escapeHtml(n.byClientId)}">${ICONS.chat} ${escapeHtml(t('chat'))}</button>
          <button type="button" class="btn-chip notif-clear-btn" data-id="${n.id}">${ICONS.close} ${escapeHtml(t('dismiss'))}</button>
        `;
      } else if (n.type === 'call_back_request') {
        actions = `
          <button type="button" class="btn-chip btn-chip-accept notif-callback-accept-btn" data-id="${n.id}" data-from="${escapeHtml(n.fromClientId)}">${ICONS.call} ${escapeHtml(t('callBack'))}</button>
          <button type="button" class="btn-chip notif-callback-decline-btn" data-id="${n.id}" data-from="${escapeHtml(n.fromClientId)}">${ICONS.close} ${escapeHtml(t('dismiss'))}</button>
        `;
      } else if (n.type === 'post_reply') {
        actions = `
          <button type="button" class="btn-chip btn-chip-accept notif-open-post-btn" data-id="${n.id}" data-post="${escapeHtml(n.postId || '')}">${ICONS.chat} ${escapeHtml(t('notifViewReply'))}</button>
          <button type="button" class="btn-chip notif-clear-btn" data-id="${n.id}">${ICONS.close} ${escapeHtml(t('dismiss'))}</button>
        `;
      } else {
        actions = `<button type="button" class="btn-chip notif-clear-btn" data-id="${n.id}">${ICONS.close} ${escapeHtml(t('dismiss'))}</button>`;
      }
      const profileId = n.fromClientId || n.byClientId || '';
      if (profileId) item.dataset.profileId = profileId;
      item.innerHTML = `
        <div class="notif-item-icon">${notifIcon(n.type)}</div>
        <div class="notif-item-body">
          <div class="notif-item-text">${notifText(n)}${n.message ? `<span class="notif-req-message">“${escapeHtml(n.message)}”</span>` : ''}${n.type === 'post_reply' && n.text ? `<span class="notif-req-message">“${escapeHtml(n.text)}”</span>` : ''}</div>
          <div class="notif-item-time">${timeAgo(n.ts)}</div>
          <div class="notif-item-actions">${actions}</div>
        </div>
      `;
      notifList.appendChild(item);
    });
  }

  updateFriendsMsgBadge();
  renderFriendsList();
  renderSentRequests();
  syncFriendsTabCounts();
}

// --- Requests you sent -----------------------------------------------------
// The other half of the friends story. The client has always known about
// outgoing requests (sentRequestsData, used to decide what a profile sheet
// offers), but nothing ever listed them: you asked someone to be your friend
// and the app then behaved as though you never had.
const sentRequestsList = document.getElementById('sentRequestsList');

function renderSentRequests() {
  if (!sentRequestsList) return;
  if (!sentRequestsData.length) {
    sentRequestsList.innerHTML = `<p class="tl-empty">${escapeHtml(t('noSentRequests'))}</p>`;
    return;
  }
  sentRequestsList.innerHTML = '';
  [...sentRequestsData].sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, SENT_REQUESTS_MAX).forEach((r) => {
    const item = document.createElement('div');
    item.className = 'tl-sent-item';
    item.dataset.profileId = r.clientId;
    item.innerHTML = `
      <span class="tl-sent-avatar" aria-hidden="true">${genderIcon(r.avatar, 30)}</span>
      <span class="tl-sent-text">
        <span class="tl-sent-name">${getFlagImg(r.countryCode)} ${escapeHtml(r.username || t('stranger'))}</span>
        <span class="tl-sent-sub">${escapeHtml(timeAgo(r.ts))}</span>
      </span>
      <span class="tl-sent-chip">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 1.8"/></svg>
        ${escapeHtml(t('pending'))}
      </span>
      <button type="button" class="tl-sent-cancel" data-id="${escapeHtml(r.clientId)}" title="${escapeHtml(t('cancelFriendRequest'))}" aria-label="${escapeHtml(t('cancelFriendRequest'))}">${escapeHtml(t('cancelRequest'))}</button>
    `;
    sentRequestsList.appendChild(item);
  });
}

if (sentRequestsList) {
  sentRequestsList.addEventListener('click', (e) => {
    const cancel = e.target.closest('.tl-sent-cancel');
    if (cancel) {
      cancel.disabled = true;
      cancelFriendRequest(cancel.dataset.id);
      return;
    }
    const row = e.target.closest('.tl-sent-item');
    if (!row || !row.dataset.profileId) return;
    const person = sentRequestsData.find((r) => r.clientId === row.dataset.profileId);
    if (person) openUserProfile(person);
  });
}

// --- Friends panel tabs ----------------------------------------------------
const friendsTabs = document.getElementById('friendsTabs');
const friendsTabPanel = document.getElementById('friendsTabPanel');
const requestsTabPanel = document.getElementById('requestsTabPanel');
const friendsTabCount = document.getElementById('friendsTabCount');
const requestsTabCount = document.getElementById('requestsTabCount');

function setTabCount(el, n) {
  if (!el) return;
  el.textContent = n > 99 ? '99+' : String(n);
  el.classList.toggle('hidden', n === 0);
}

function syncFriendsTabCounts() {
  // Only friends are listed on this tab; unread messages from people you met
  // show on their row in Call History instead.
  const unreadFromFriends = friendsData.reduce((n, f) => n + unreadCountFor(f.clientId), 0);
  // Two numbers side by side on one tab ("Friends 2 2") read as a typo, so
  // while there is something unread the red count stands in for the total.
  setTabCount(friendsTabCount, unreadFromFriends ? 0 : friendsData.length);
  // Red means "waiting on you": requests to answer and news not yet seen.
  // Requests this user sent are waiting on someone else, so they are listed
  // but never counted here.
  setTabCount(requestsTabCount, requestRows().filter(needsAttention).length);
  // The friend count is not an alert, but unread messages are: they get their
  // own red dot on the Friends tab, or a panel opened on Requests hid them.
  if (friendsTabCount) {
    let dot = document.getElementById('friendsTabUnread');
    if (!dot) {
      dot = document.createElement('span');
      dot.id = 'friendsTabUnread';
      dot.className = 'tl-tab-count tl-tab-unread hidden';
      friendsTabCount.after(dot);
    }
    const unread = unreadFromFriends;
    setTabCount(dot, unread);
    dot.setAttribute('aria-label', t('unreadMessagesCount', { n: unread }));
  }
}

function showFriendsTab(name) {
  if (!friendsTabs) return;
  friendsTabs.querySelectorAll('.tl-tab').forEach((tab) => {
    const on = tab.dataset.tab === name;
    tab.classList.toggle('selected', on);
    tab.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  if (friendsTabPanel) friendsTabPanel.classList.toggle('hidden', name !== 'friends');
  if (requestsTabPanel) requestsTabPanel.classList.toggle('hidden', name !== 'requests');
  if (name === 'requests' && friendsDropdown.classList.contains('open')) markRequestsSeen();
}

if (friendsTabs) {
  friendsTabs.addEventListener('click', (e) => {
    const tab = e.target.closest('.tl-tab');
    if (tab) showFriendsTab(tab.dataset.tab);
  });
}

notifList.addEventListener('click', (e) => {
  // Anywhere on the row that is not one of its chips opens the profile of the
  // person the notification is about - the chips below keep working as before.
  if (!e.target.closest('.btn-chip')) {
    const row = e.target.closest('.notif-item');
    const notif = row && requestRows().find((n) => (n.fromClientId || n.byClientId) === row.dataset.profileId);
    const person = row && row.dataset.profileId
      ? personById(row.dataset.profileId, notif ? { username: notif.username, countryCode: notif.countryCode } : null)
      : null;
    if (person) {
      openUserProfile(person);
      return;
    }
  }
  const confirmBtn = e.target.closest('.notif-confirm-btn');
  const dismissBtn = e.target.closest('.notif-dismiss-btn');
  const clearBtn = e.target.closest('.notif-clear-btn');
  const openChatBtn = e.target.closest('.notif-open-chat-btn');
  const openPostBtn = e.target.closest('.notif-open-post-btn');
  if (openPostBtn) {
    socket.emit('clear-notification', { notificationId: openPostBtn.dataset.id });
    removeNotifLocal(openPostBtn.dataset.id);
    closeSidePanel(friendsDropdown, friendsOverlay);
    openPostFromNotice(openPostBtn.dataset.post);
    return;
  }
  const cbAccept = e.target.closest('.notif-callback-accept-btn');
  const cbDecline = e.target.closest('.notif-callback-decline-btn');

  if (openChatBtn) {
    socket.emit('clear-notification', { notificationId: openChatBtn.dataset.id });
    removeNotifLocal(openChatBtn.dataset.id);
    openFriendChat(openChatBtn.dataset.from);
  } else if (confirmBtn) {
    socket.emit('friend-request-respond', { fromClientId: confirmBtn.dataset.from, accept: true, notificationId: confirmBtn.dataset.id });
    removeNotifLocal(confirmBtn.dataset.id);
  } else if (dismissBtn) {
    socket.emit('friend-request-respond', { fromClientId: dismissBtn.dataset.from, accept: false, notificationId: dismissBtn.dataset.id });
    removeNotifLocal(dismissBtn.dataset.id);
  } else if (clearBtn) {
    socket.emit('clear-notification', { notificationId: clearBtn.dataset.id });
    removeNotifLocal(clearBtn.dataset.id);
  } else if (cbAccept) {
    acceptCallBack(cbAccept.dataset.from);
    removeNotifLocal(cbAccept.dataset.id);
  } else if (cbDecline) {
    socket.emit('call-back-respond', { fromClientId: cbDecline.dataset.from, accept: false });
    removeNotifLocal(cbDecline.dataset.id);
  }
});

socket.on('notification', (n) => {
  // Already on screen: the open chat marks it read, so counting it would only
  // flash a badge for a message the user is looking at.
  // A chat left open in a background tab is not being read, so it counts
  // there (tab title, app badge) until the tab is looked at again.
  if (n.type === 'message' && friendChatOnScreen(n.fromClientId)) return;
  notifData.push(n);
  renderNotifications();
  if (n.type === 'call_back_request') {
    showCallBackBanner(n.fromClientId, labelForClientId(n.fromClientId, n.username));
  }
  if (n.type === 'message') {
    if (!mutedIds.has(n.fromClientId)) {
      playMessageSound();
      vibrate(20);
      // A chime and a badge said something arrived, not who from - and the
      // Friends list is hidden on the call screen. Tap to open the chat.
      const who = labelForClientId(n.fromClientId, n.username);
      const preview = n.text === '[GIF]' ? 'GIF' : clipText(n.text, 60);
      showToast(preview ? `${who}: ${preview}` : who, 'social', () => openFriendChat(n.fromClientId));
    }
  } else if (n.type === 'post_reply') {
    playFriendAddedSound();
    vibrate([20, 40, 20]);
    showToast(t('notifPostReply'), 'social', () => openPostFromNotice(n.postId));
  } else if (n.type === 'friend_request' || n.type === 'friend_accepted') {
    // Both a new friend request and a request being accepted mean a friend
    // event - play the distinct friend chime, never the message chime.
    playFriendAddedSound();
    vibrate([20, 40, 20]);
    // A chime and a badge on a menu item were all the voice page gave, so a
    // stranger's "Add friend" mid-call went unnoticed. /chat already toasts.
    const who = labelForClientId(n.fromClientId || n.byClientId, n.username);
    // Tap: a request opens Requests to answer it; an acceptance opens the chat.
    const isReq = n.type === 'friend_request';
    showToast(t(isReq ? 'notifWantsFriends' : 'notifAccepted', { name: who }), 'social',
      isReq ? () => { if (!friendsDropdown.classList.contains('open')) friendsBtn.click(); }
        : () => openFriendChat(n.byClientId));
  }
  // The one moment notifications are self-evidently useful: this user now has
  // someone who can reach them, and every message after this one arrives while
  // the tab is closed unless they say yes. Asking here rather than on page load
  // is the difference between an opt-in and a permanent denial.
  // (No automatic push-permission card any more: notifications are turned on
  // from Settings.)
});

// --- Friend-to-friend chat ---
var lastRenderedFriendChat = null;
function renderFriendChatMessages(opts = {}) {
  const messages = friendChatCache.get(activeFriendChatId) || [];
  const box = friendChatMessages;
  // Every incoming message, receipt and reaction re-renders the thread. Always
  // jumping to the bottom yanked anyone reading back through older messages
  // down to the newest one; only follow the conversation when already there.
  const stick = opts.toBottom || box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const prevTop = box.scrollTop;
  const prevHeight = box.scrollHeight;
  friendChatMessages.innerHTML = '';
  // The whole list is re-rendered, so every id the controller knows about is
  // stale - drop them before the new bubbles register themselves. Same chat
  // as last time: keep the reply/edit being typed.
  if (friendExtras) friendExtras.reset({ keep: lastRenderedFriendChat === activeFriendChatId });
  lastRenderedFriendChat = activeFriendChatId;
  if (messages.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'tl-empty';
    empty.textContent = t('noMessagesYet');
    friendChatMessages.appendChild(empty);
    return;
  }
  const myId = getClientId();
  messages.forEach((m) => {
    const mine = m.from === myId;
    const ts = m.ts || Date.now();
    // A stored chat can span weeks, so this is where day separators earn their
    // keep: "Yesterday" above the first message of yesterday, a weekday name
    // for the past week, a date beyond that.
    appendDayDivider(friendChatMessages, ts);
    const el = document.createElement('div');
    el.className = `chat-msg ${mine ? 'me' : 'them'}`;
    el.dataset.ts = String(ts);
    if (m.story) appendStoryQuote(el, m.story, mine);
    if (m.text) {
      const body = document.createElement('span');
      body.className = 'chat-msg-text';
      body.textContent = m.text;
      if (m.story && m.story.kind === 'react') body.style.fontSize = '40px';
      el.appendChild(body);
    }
    if (m.voice) appendVoicePlayer(el, m, activeFriendChatId);
    // My messages carry a delivery tick: faded while on its way, solid once
    // the server has stored it. "Seen" is the label under the thread.
    const meta = appendMessageMeta(el, ts, mine);
    if (m.edited) {
      const ed = document.createElement('span');
      ed.className = 'chat-msg-edited';
      ed.textContent = t('editedLabel');
      meta.insertBefore(ed, meta.firstChild);
    }
    const ticks = meta.querySelector('.chat-msg-ticks');
    if (ticks && !m.pending) {
      // One tick: the server has it. Two: it reached their device. Two in the
      // accent colour: they have read it - shown only to someone who also
      // shares their own read receipts, as in every messenger.
      const state = m.seen && messageSeenEnabled ? 'seen' : (m.delivered || m.seen) ? 'delivered' : 'sent';
      ticks.classList.add('dm-ticks');
      ticks.classList.replace('sending', state);
      ticks.setAttribute('title', t(state === 'seen' ? 'seen' : state === 'delivered' ? 'delivered' : 'sentTick'));
    }
    if (m.pending) el.classList.add('is-pending');
    if (m.failed) el.classList.add('is-failed');
    friendChatMessages.appendChild(el);
    applyGrouping(friendChatMessages, el, mine ? 'me' : 'them', ts);
    if (m.failed) {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'chat-msg-retry';
      retry.dataset.retryId = m.id;
      retry.textContent = t('msgNotSentRetry');
      friendChatMessages.appendChild(retry);
    }
    if (friendExtras) {
      friendExtras.decorate(el, {
        id: m.id, mine, text: m.text, replyTo: m.replyTo, gif: m.gif, voice: m.voice,
        reactions: m.reactions, myClientId: myId, ts: m.pending ? 0 : m.ts,
      });
    }
  });
  // "Seen" label under my message when it is the newest one, once the
  // recipient has viewed the conversation (and only if I've opted into read
  // receipts). Once they have replied, their reply says it was seen; appended
  // at the bottom regardless, the label sat under *their* message instead.
  if (messageSeenEnabled) {
    const last = messages[messages.length - 1];
    if (last && last.from === getClientId() && last.seen) {
      const seenEl = document.createElement('div');
      seenEl.className = 'chat-seen-label';
      seenEl.textContent = t('seen');
      friendChatMessages.appendChild(seenEl);
    }
  }
  // An older page went in above: keep what was on screen where it was.
  if (opts.keepPlace) box.scrollTop = prevTop + (box.scrollHeight - prevHeight);
  else box.scrollTop = stick ? box.scrollHeight : prevTop;
}

// Whether a live (accepted) call is in progress with this friend. Kept so the
// composer can auto-focus during a call - but chatting no longer requires it.
function inCallWith(clientId) {
  return callState === 'connected' && currentPartner && currentPartner.clientId === clientId;
}

// Who may be messaged, as the server last said (see dmGate in server/index.js):
// friends any time; anyone else only after a friend request, and then just one
// message until they accept. 'dm-gate' events are newer than the last
// state-sync, which clears them.
const dmGateOverrides = new Map(); // clientId -> gate
function dmGateFor(clientId) {
  if (!clientId) return 'request';
  if (friendsData.some((f) => f.clientId === clientId)) return 'open';
  if (dmGateOverrides.has(clientId)) return dmGateOverrides.get(clientId);
  if (friendRequestsData.some((r) => r.clientId === clientId)) return 'accept';
  const sent = sentRequestsData.find((r) => r.clientId === clientId);
  if (sent) return sent.dm || 'one';
  return 'request';
}

const friendChatGate = document.getElementById('friendChatGate');
function renderFriendChatGate() {
  if (!friendChatGate || !activeFriendChatId) return;
  const gate = dmGateFor(activeFriendChatId);
  const name = friendChatName(activeFriendChatId) || t('someone');
  const text = { request: 'dmGateRequest', one: 'dmGateOne', waiting: 'dmGateWaiting', accept: 'dmGateAccept' }[gate];
  friendChatGate.classList.toggle('hidden', !text);
  friendChatGate.dataset.gate = gate;
  if (!text) { friendChatGate.innerHTML = ''; return; }
  let actions = '';
  if (gate === 'request') {
    actions = `<button type="button" class="btn btn-primary btn-sm" data-gate-act="add">${escapeHtml(t('dmGateAddBtn'))}</button>`;
  } else if (gate === 'accept') {
    actions = `<button type="button" class="btn btn-primary btn-sm" data-gate-act="accept">${escapeHtml(t('dmGateAcceptBtn'))}</button>`
      + `<button type="button" class="btn btn-secondary btn-sm" data-gate-act="decline">${escapeHtml(t('dmGateDeclineBtn'))}</button>`;
  }
  friendChatGate.innerHTML = `<p>${escapeHtml(t(text, { name }))}</p>${actions ? `<div class="dm-gate-actions">${actions}</div>` : ''}`;
}
if (friendChatGate) {
  friendChatGate.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-gate-act]');
    if (!btn || !activeFriendChatId) return;
    btn.disabled = true;
    const act = btn.dataset.gateAct;
    if (act === 'add') {
      quickAddPending = true;
      socket.emit('friend-request', { targetClientId: activeFriendChatId });
    } else {
      socket.emit('friend-request-respond', { fromClientId: activeFriendChatId, accept: act === 'accept' });
    }
  });
}

// Friends can message any time, whether or not a call is on. Offline messages
// are stored and delivered (with a notification) when they come back. Anyone
// else waits on a friend request - see dmGateFor.
function applyFriendChatLock() {
  const gate = activeFriendChatId ? dmGateFor(activeFriendChatId) : 'open';
  const locked = gate !== 'open' && gate !== 'one';
  friendChatInput.disabled = locked;
  friendChatInput.placeholder = t('typeMessage');
  friendChatForm.classList.toggle('locked', locked);
  const sendBtn = friendChatForm.querySelector('button[type="submit"]');
  if (sendBtn) sendBtn.disabled = locked;
  renderFriendChatGate();
  renderVoiceGate();
}

// The chat header is just the person's name, as a messenger's is. A "message
// back" chat with a recent match has no friend entry, so it is named from the
// call history rather than a bare "Chat".
function friendChatName(clientId) {
  const friend = friendsData.find((f) => f.clientId === clientId);
  if (friend) return friendLabel(friend);
  const past = historyEntries().find((h) => h.clientId === clientId);
  return (past && labelForClientId(clientId, past.username)) || '';
}

// A chat opens on its newest messages and loads older ones as you scroll up,
// so a long conversation costs one small page to open, not the whole thread.
const FRIEND_PAGE = 40;
const friendChatMore = new Map(); // clientId -> { hasMore, loading }
function loadOlderFriendMessages() {
  const id = activeFriendChatId;
  const more = id && friendChatMore.get(id);
  if (!more || !more.hasMore || more.loading) return;
  const first = (friendChatCache.get(id) || []).find((m) => !m.pending && !m.failed && m.ts);
  if (!first) return;
  more.loading = true;
  socket.emit('get-friend-chat', { friendClientId: id, limit: FRIEND_PAGE, before: first.ts, beforeId: first.id });
}
friendChatMessages.addEventListener('scroll', () => {
  if (friendChatMessages.scrollTop < 80) loadOlderFriendMessages();
}, { passive: true });

function openFriendChat(friendClientId) {
  // The composer belongs to a conversation: text typed to one person used to
  // stay in the box when another chat was opened, and went to the wrong one.
  // A fresh open: drop any half-done edit or reply first, so the words of an
  // edit are not saved as this chat's draft.
  if (friendExtras) friendExtras.reset();
  if (activeFriendChatId && activeFriendChatId !== friendClientId) saveFriendDraft();
  if (voiceRecorder) voiceRecorder.cancel();
  lastRenderedFriendChat = null;
  activeFriendChatId = friendClientId;
  friendChatInput.value = friendDrafts.get(friendClientId) || '';
  const friend = friendsData.find((f) => f.clientId === friendClientId);
  friendChatTitle.textContent = friendChatName(friendClientId) || t('chat');
  renderFriendChatHeadAv();
  closeSidePanel(friendsDropdown, friendsOverlay);
  closeSidePanel(friendProfileModal, friendProfileOverlay);
  openSidePanel(friendChatModal, friendChatOverlay);

  friendChatMore.delete(friendClientId);
  socket.emit('get-friend-chat', { friendClientId, limit: FRIEND_PAGE });
  socket.emit('mark-messages-read', { friendClientId });
  if (messageSeenEnabled) socket.emit('chat-seen', { friendClientId });
  notifData = notifData.filter((n) => !(n.type === 'message' && n.fromClientId === friendClientId));
  renderNotifications();
  renderFriendChatMessages({ toBottom: true });
  applyFriendChatLock();
  if (voiceRecorder) voiceRecorder.nudge();
  // Whoever is online right now is the baseline; only a drop from here is news.
  friendChatWasOnline = !!(friend && friend.online);
  friendChatPresence.classList.add('hidden');
  renderFriendChatStatus();
  renderFriendChatMuteBtn();
  focusComposer(friendChatInput);
}

closeFriendChatBtn.addEventListener('click', () => {
  saveFriendDraft();
  if (voiceRecorder) voiceRecorder.cancel();
  closeSidePanel(friendChatModal, friendChatOverlay);
  activeFriendChatId = null;
});

// --- Per-conversation drafts ------------------------------------------------
const friendDrafts = new Map(); // clientId -> unsent text
function saveFriendDraft() {
  if (!activeFriendChatId) return;
  const text = friendChatInput.value;
  if (text.trim()) friendDrafts.set(activeFriendChatId, text);
  else friendDrafts.delete(activeFriendChatId);
}
friendChatInput.addEventListener('input', saveFriendDraft);

// Whether this person's conversation is actually in front of the user: open,
// and in a tab that is being looked at. Read receipts and "read" markers are
// only honest when it is - a chat left open in a background tab used to tell
// the sender "Seen" for messages nobody had read.
function friendChatOnScreen(clientId) {
  return !!clientId && activeFriendChatId === clientId
    && friendChatModal.classList.contains('open')
    && document.visibilityState === 'visible';
}

// `always` for a message that just landed on screen: its unread marker is
// still on its way. Coming back to the tab only needs to say anything when
// something arrived while it was in the background.
function markActiveChatRead(always) {
  const id = activeFriendChatId;
  if (!friendChatOnScreen(id)) return;
  const unread = notifData.some((n) => n.type === 'message' && n.fromClientId === id);
  if (!always && !unread) return;
  socket.emit('mark-messages-read', { friendClientId: id });
  if (messageSeenEnabled) socket.emit('chat-seen', { friendClientId: id });
  if (unread) {
    notifData = notifData.filter((n) => !(n.type === 'message' && n.fromClientId === id));
    renderNotifications();
  }
}
document.addEventListener('visibilitychange', () => markActiveChatRead(false));

// Who you are talking to, as a profile: add, block and report live there.
const friendChatWho = document.getElementById('friendChatWho');
function openActiveChatProfile() {
  const id = activeFriendChatId;
  if (!id) return;
  closeSidePanel(friendChatModal, friendChatOverlay);
  openUserProfile(personById(id));
}
// Their face in the chat header, and beside each of their messages: both open
// the profile, which is where add, rename, mute, block and report live.
const Social = window.TalkLiveSocial;
function chatPersonFace(p, size) {
  return p && p.avatar ? genderIcon(p.avatar, size) : (Social ? Social.face(null, size, p && p.animal) : genderIcon(null, size));
}
let friendChatHeadAv = null;
function renderFriendChatHeadAv() {
  if (!friendChatWho) return;
  if (!friendChatHeadAv) {
    friendChatHeadAv = document.createElement('button');
    friendChatHeadAv.type = 'button';
    friendChatHeadAv.className = 'chat-head-av';
    friendChatHeadAv.addEventListener('click', openActiveChatProfile);
    friendChatWho.before(friendChatHeadAv);
  }
  const p = activeFriendChatId ? personById(activeFriendChatId) : null;
  friendChatHeadAv.innerHTML = chatPersonFace(p, 34);
  friendChatHeadAv.setAttribute('aria-label', t('openProfile'));
}
if (Social) {
  Social.attachMessageAvatars(friendChatMessages, {
    selector: '.chat-msg',
    them: 'them',
    person: () => {
      const p = activeFriendChatId ? personById(activeFriendChatId) : {};
      return { avatar: p.avatar, name: friendChatName(activeFriendChatId) };
    },
    face: (p) => chatPersonFace(p, 26),
    open: openActiveChatProfile,
  });
}
if (friendChatWho) {
  friendChatWho.addEventListener('click', openActiveChatProfile);
  friendChatWho.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openActiveChatProfile(); }
  });
}

// Clear this conversation - for this user only; the other side keeps theirs.
const friendChatClearBtn = document.getElementById('friendChatClearBtn');
if (friendChatClearBtn) {
  friendChatClearBtn.addEventListener('click', async () => {
    const id = activeFriendChatId;
    if (!id || !(friendChatCache.get(id) || []).length) return;
    const ok = await showConfirm({ title: 'clearChat', text: 'confirmClearChat', okKey: 'clearChat' });
    if (!ok || activeFriendChatId !== id) return;
    socket.emit('clear-friend-chat', { friendClientId: id });
    friendChatCache.set(id, []);
    noteLastMessage(id, null);
    renderFriendChatMessages();
    renderFriendsList();
    renderHistory();
    showToast(t('chatCleared'), 'neutral');
  });
}

// Call from inside the conversation, as any messenger offers: friends
// always, a recent match only while they are here.
const friendChatGameBtnEl = document.getElementById('friendChatGameBtn');
if (friendChatGameBtnEl) {
  friendChatGameBtnEl.addEventListener('click', () => {
    const id = activeFriendChatId;
    const f = id && friendsData.find((x) => x.clientId === id);
    if (f) playWithFriend(id, f.nickname || f.username || '');
  });
}
const friendChatCallBtn = document.getElementById('friendChatCallBtn');
if (friendChatCallBtn) {
  friendChatCallBtn.addEventListener('click', () => {
    const id = activeFriendChatId;
    if (!id) return;
    const person = personById(id);
    closeSidePanel(friendChatModal, friendChatOverlay);
    activeFriendChatId = null;
    requestCallBack(id, labelForClientId(id, person.username) || t('stranger'));
  });
}

// The line under the chat title: "typing…", "Online" or "Last seen 5m ago".
const friendChatStatus = document.getElementById('friendChatStatus');
function renderFriendChatStatus() {
  if (!friendChatStatus) return;
  const id = activeFriendChatId;
  const person = id && (friendsData.find((f) => f.clientId === id) || serverHistory.find((h) => h.clientId === id));
  if (friendChatCallBtn) {
    const isFriend = !!id && friendsData.some((f) => f.clientId === id);
    friendChatCallBtn.classList.toggle('hidden', !id || inCallWith(id) || !(isFriend || (person && person.online)));
  }
  const friendGameBtn = document.getElementById('friendChatGameBtn');
  if (friendGameBtn) {
    const isFriend = !!id && friendsData.some((f) => f.clientId === id);
    friendGameBtn.classList.toggle('hidden', !id || !isFriend || !(person && person.online) || callState === 'connected');
  }
  const typing = !!id && typingFrom.has(id);
  friendChatStatus.textContent = typing ? t('friendTyping') : presenceText(person);
  friendChatStatus.classList.toggle('is-online', !typing && !!(person && person.online));
  friendChatStatus.classList.toggle('is-typing', typing);
}

function setTyping(clientId, on) {
  clearTimeout(typingFrom.get(clientId));
  if (on) typingFrom.set(clientId, setTimeout(() => setTyping(clientId, false), 4000));
  else typingFrom.delete(clientId);
  renderFriendChatStatus();
  renderFriendsList();
}

socket.on('friend-typing', ({ fromClientId } = {}) => {
  if (fromClientId) setTyping(fromClientId, true);
});

let friendTypingThrottle = 0;
friendChatInput.addEventListener('input', () => {
  if (!activeFriendChatId || !friendChatInput.value) return;
  const now = Date.now();
  if (now - friendTypingThrottle < 2000) return;
  friendTypingThrottle = now;
  socket.emit('friend-typing', { toClientId: activeFriendChatId });
});

// Same extras as stranger chat. Reactions here are persisted server-side, so
// they survive a reload for both people rather than living only in the session.
friendExtras = window.TalkLiveChatExtras ? window.TalkLiveChatExtras.attach({
  form: friendChatForm,
  input: friendChatInput,
  messages: friendChatMessages,
  msgSelector: '.chat-msg',
  send: sendFriendMessage,
  react: (id, emoji, on) => {
    if (!activeFriendChatId) return;
    socket.emit('friend-reaction', { toClientId: activeFriendChatId, id, emoji, on });
    cacheReaction(activeFriendChatId, getClientId(), id, emoji, on);
  },
  unsend: (id) => {
    if (activeFriendChatId) socket.emit('friend-message-delete', { toClientId: activeFriendChatId, id });
  },
  deleteForMe: (id) => {
    if (activeFriendChatId) socket.emit('friend-message-hide', { friendClientId: activeFriendChatId, id });
  },
  edit: editFriendMessage,
}) : null;

// Edit one of my own text messages. Shown at once; the server answers with
// the stored copy either way, so a refused edit puts the old words back.
function editFriendMessage(id, text) {
  const toClientId = activeFriendChatId;
  text = String(text || '').trim();
  if (!toClientId || !id || !text) return false;
  if (messageHasLink(text)) { friendChatSystemNote(t('errNoLinks')); return false; }
  if (messageIsUnsafe(text)) { friendChatSystemNote(t('errUnsafeMessage')); return false; }
  const cache = friendChatCache.get(toClientId) || [];
  const m = cache.find((x) => x.id === id);
  if (!m || m.pending) return false;
  if (m.text !== text) {
    m.text = text;
    m.edited = Date.now();
    socket.emit('friend-message-edit', { toClientId, id, text });
    const row = friendsData.find((f) => f.clientId === toClientId) || serverHistory.find((h) => h.clientId === toClientId);
    if (row && row.last && row.last.id === id) noteLastMessage(toClientId, { ...row.last, text });
    renderFriendChatMessages();
    renderFriendsList();
  }
  return true;
}

function applyFriendEdited(chatWith, id, text, edited) {
  const cache = friendChatCache.get(chatWith);
  const m = cache && cache.find((x) => x.id === id);
  if (m) {
    m.text = text;
    if (edited) m.edited = edited; else delete m.edited;
  }
  const row = friendsData.find((f) => f.clientId === chatWith) || serverHistory.find((h) => h.clientId === chatWith);
  if (row && row.last && row.last.id === id) noteLastMessage(chatWith, { ...row.last, text });
  if (activeFriendChatId === chatWith) renderFriendChatMessages();
  renderFriendsList();
  renderHistory();
}
socket.on('friend-message-edited', ({ chatWith, id, text, edited, refused } = {}) => {
  if (!chatWith || !id || typeof text !== 'string') return;
  applyFriendEdited(chatWith, id, text, edited);
  if (refused && activeFriendChatId === chatWith) {
    const why = { link: 'errNoLinks', unsafe: 'errUnsafeMessage', 'too-old': 'editTooOld', rate: 'editRate' }[refused];
    if (why) friendChatSystemNote(t(why));
  }
});

function applyFriendDeleted(chatWith, id) {
  const cache = friendChatCache.get(chatWith);
  if (cache) {
    friendChatCache.set(chatWith, cache.filter((m) => m.id !== id));
    noteLastMessage(chatWith, lastFromCache(chatWith));
  } else {
    // Never opened this chat here: only the preview can be showing it.
    const row = friendsData.find((f) => f.clientId === chatWith) || serverHistory.find((h) => h.clientId === chatWith);
    if (row && row.last && row.last.id === id) noteLastMessage(chatWith, null);
  }
  if (friendExtras && activeFriendChatId === chatWith) friendExtras.forget(id);
  if (activeFriendChatId === chatWith) renderFriendChatMessages();
  renderFriendsList();
  renderHistory();
}
socket.on('friend-message-deleted', ({ chatWith, id } = {}) => applyFriendDeleted(chatWith, id));
// "Delete for me" (this device or another of mine): gone from my copy only.
socket.on('friend-message-hidden', ({ chatWith, id } = {}) => applyFriendDeleted(chatWith, id));

// --- Voice messages (friends only, by mutual consent) ------------------------
// Off for every friendship until one friend asks and the other agrees; both
// see the voice-message policy before their first use. The clip is uploaded
// with the message and fetched back only by the two people in the chat.
// var, not const/let: the chat code above calls into this at run time and
// must never hit a temporal dead zone if that happens early.
var VoiceNotes = window.TalkLiveVoiceNotes || null;
var friendVoiceState = new Map(); // clientId -> 'off' | 'sent' | 'received' | 'on'
var voiceOutbox = new Map();      // msg id -> { toClientId, blob, mime, ms }
// Bumped whenever the policy text changes in substance, so everyone reads it again.
const VOICE_POLICY_KEY = 'tl_voice_policy_v2';
var voiceRecorder = null;

function isFriendId(clientId) {
  return !!clientId && friendsData.some((f) => f.clientId === clientId);
}

function voicePolicyPoints() {
  return [
    { icon: '🤝', text: t('vnPolicyConsent') },
    { icon: '🚫', text: t('vnPolicyRules') },
    { icon: '🔒', text: t('vnPolicyPrivate') },
    { icon: '👂', text: t('vnPolicyReplay') },
    { icon: '🛡️', text: t('vnPolicyModeration') },
    { icon: '🗑️', text: t('vnPolicyUnsend') },
    { icon: '🚩', text: t('vnPolicyReport') },
  ];
}
const voicePolicyLink = () => ({ text: t('vnPolicyLink'), href: '/community-guidelines.html' });

// The sender's side: shown once per device, before the first voice message.
async function ensureVoicePolicy() {
  try { if (localStorage.getItem(VOICE_POLICY_KEY)) return true; } catch (_) { /* storage blocked */ }
  const ok = await VoiceNotes.dialog({
    title: t('vnPolicyTitle'),
    intro: t('vnPolicyIntro'),
    points: voicePolicyPoints(),
    link: voicePolicyLink(),
    agree: t('vnPolicyAgree'),
    ok: t('vnContinue'),
    cancel: t('cancel'),
  });
  if (ok) { try { localStorage.setItem(VOICE_POLICY_KEY, String(Date.now())); } catch (_) { /* storage blocked */ } }
  return ok;
}

// The receiving side: every request is its own decision, so this is shown
// each time, with the warnings that matter to the person being sent audio.
async function reviewVoiceRequest(fromClientId) {
  const name = friendChatName(fromClientId) || t('someone');
  const ok = await VoiceNotes.dialog({
    title: t('vnAcceptTitle', { name }),
    intro: t('vnAcceptIntro', { name }),
    points: [
      { icon: '🛡️', text: t('vnAcceptTrust') },
      { icon: '💸', text: t('vnAcceptScams') },
      { icon: '🚫', text: t('vnPolicyRules') },
      { icon: '🛡️', text: t('vnPolicyModeration') },
      { icon: '🔕', text: t('vnAcceptTurnOff', { name }) },
      { icon: '🚩', text: t('vnPolicyReport') },
    ],
    link: voicePolicyLink(),
    agree: t('vnAcceptAgree'),
    ok: t('vnAcceptBtn'),
    cancel: t('vnDeclineBtn'),
  });
  socket.emit('voice-note-respond', { fromClientId, accept: ok });
  // Accepting also covers this side's own policy agreement.
  if (ok) { try { localStorage.setItem(VOICE_POLICY_KEY, String(Date.now())); } catch (_) { /* storage blocked */ } }
}

// The strip above the composer: a pending request either way, or the switch
// to turn voice messages back off.
var friendVoiceGate = null;
function renderVoiceGate() {
  const id = activeFriendChatId;
  const friend = isFriendId(id) && VoiceNotes && VoiceNotes.supported();
  if (voiceRecorder) voiceRecorder.setVisible(friend);
  if (!friendChatGate) return;
  if (!friendVoiceGate) {
    friendVoiceGate = document.createElement('div');
    friendVoiceGate.className = 'vn-gate hidden';
    friendVoiceGate.setAttribute('role', 'status');
    friendChatGate.after(friendVoiceGate);
    friendVoiceGate.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-vn-act]');
      const who = activeFriendChatId;
      if (!btn || !who) return;
      const act = btn.dataset.vnAct;
      if (act === 'review') reviewVoiceRequest(who);
      else if (act === 'decline') socket.emit('voice-note-respond', { fromClientId: who, accept: false });
      else if (act === 'off') socket.emit('voice-note-disable', { clientId: who });
    });
  }
  const state = friend ? (friendVoiceState.get(id) || 'off') : 'off';
  const name = escapeHtml(friendChatName(id) || t('someone'));
  let html = '';
  if (state === 'received') {
    html = `<p>🎤 ${escapeHtml(t('vnGateReceived', { name: '\u0000' })).replace('\u0000', `<strong>${name}</strong>`)}</p>`
      + `<div class="dm-gate-actions"><button type="button" class="btn btn-primary btn-sm" data-vn-act="review">${escapeHtml(t('vnReviewBtn'))}</button>`
      + `<button type="button" class="btn btn-secondary btn-sm" data-vn-act="decline">${escapeHtml(t('vnDeclineBtn'))}</button></div>`;
  } else if (state === 'sent') {
    html = `<p>⏳ ${escapeHtml(t('vnGateSent', { name: '\u0000' })).replace('\u0000', `<strong>${name}</strong>`)}</p>`;
  } else if (state === 'on') {
    html = `<p class="vn-gate-on">🎤 ${escapeHtml(t('vnGateOn'))} <button type="button" class="vn-gate-link" data-vn-act="off">${escapeHtml(t('vnTurnOff'))}</button></p>`;
  }
  friendVoiceGate.classList.toggle('hidden', !html);
  friendVoiceGate.innerHTML = html;
}

async function onVoiceMic() {
  const id = activeFriendChatId;
  if (!isFriendId(id)) { friendChatSystemNote(t('voiceFriendsOnly')); return; }
  if (!(await ensureVoicePolicy()) || activeFriendChatId !== id) return;
  const state = friendVoiceState.get(id) || 'off';
  const name = friendChatName(id) || t('someone');
  if (state === 'on') { voiceRecorder.start(); return; }
  if (state === 'received') { reviewVoiceRequest(id); return; }
  if (state === 'sent') { showToast(t('vnGateSent', { name }), 'neutral'); return; }
  socket.emit('voice-note-request', { toClientId: id });
  friendVoiceState.set(id, 'sent');
  renderVoiceGate();
  showToast(t('vnRequestSent', { name }), 'neutral');
}

socket.on('voice-note-state', ({ clientId, state, fromUsername, accepted, declined } = {}) => {
  if (!clientId || !state) return;
  const before = friendVoiceState.get(clientId);
  friendVoiceState.set(clientId, state);
  if (activeFriendChatId === clientId) renderVoiceGate();
  const name = friendChatName(clientId) || labelForClientId(clientId, fromUsername) || t('someone');
  if (state === 'received' && before !== 'received') {
    showToast(t('vnGateReceived', { name }), 'social', () => openFriendChat(clientId));
  } else if (accepted && state === 'on') {
    showToast(t('vnAccepted', { name }), 'social', () => openFriendChat(clientId));
  } else if (declined && state === 'off') {
    showToast(t('vnDeclined', { name }), 'neutral');
  }
});

// A reply or reaction to a story carries a small tile of that story, as on Instagram.
const STORY_QUOTE_BG = {
  blue: ['#2a6fe8', '#1d3f9e'], purple: ['#8b5cf6', '#4c1d95'], pink: ['#ec4899', '#9d174d'], orange: ['#f97316', '#b45309'],
  green: ['#22c55e', '#166534'], teal: ['#14b8a6', '#0f766e'], dark: ['#1f2937', '#030712'], sunset: ['#fb7185', '#f59e0b'],
  ocean: ['#06b6d4', '#4f46e5'], berry: ['#db2777', '#7c3aed'],
};
function appendStoryQuote(el, st, mine) {
  const wrap = document.createElement('div');
  wrap.className = 'chat-story-quote';
  wrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;margin-bottom:6px';
  const label = document.createElement('small');
  label.style.opacity = '.8';
  const react = st.kind === 'react';
  label.textContent = react
    ? t(mine ? 'storyReactedTheirs' : 'storyReactedYours', { e: st.emoji || '' })
    : t(mine ? 'storyRepliedTheirs' : 'storyRepliedYours');
  const tile = document.createElement('div');
  const c = STORY_QUOTE_BG[st.bg] || STORY_QUOTE_BG.blue;
  tile.style.cssText = `width:72px;height:112px;border-radius:10px;overflow:hidden;position:relative;display:grid;place-items:center;background:linear-gradient(135deg,${c[0]},${c[1]})`;
  if (st.gif && /^https:\/\//.test(st.gif)) {
    const img = document.createElement('img');
    img.src = st.gif; img.alt = ''; img.loading = 'lazy';
    img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover';
    tile.appendChild(img);
  }
  if (st.text) {
    const tx = document.createElement('span');
    tx.textContent = st.text;
    tx.style.cssText = 'position:relative;color:#fff;font-size:10px;font-weight:700;text-align:center;padding:5px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:5;-webkit-box-orient:vertical';
    tile.appendChild(tx);
  }
  wrap.appendChild(label);
  wrap.appendChild(tile);
  el.appendChild(wrap);
}

function appendVoicePlayer(el, m, chatWith) {
  if (!VoiceNotes) return;
  el.classList.add('vn-has-voice');
  const key = m.voice.id || m.id;
  el.appendChild(VoiceNotes.renderPlayer({
    key,
    ms: m.voice.ms || 0,
    labels: { play: t('voicePlay'), pause: t('voicePause'), unavailable: t('voiceUnavailable') },
    load: () => new Promise((resolve, reject) => {
      if (!m.voice.id) { reject(new Error('not uploaded')); return; }
      socket.timeout(20000).emit('voice-note-get', { id: m.voice.id, chatWith }, (err, res) => {
        if (err || !res || !res.ok || !res.data) { reject(err || new Error('unavailable')); return; }
        resolve(new Blob([res.data], { type: res.mime || 'audio/webm' }));
      });
    }),
  }));
}

function settleVoiceNote(id, voice) {
  const entry = voiceOutbox.get(id);
  voiceOutbox.delete(id);
  const cache = entry ? friendChatCache.get(entry.toClientId) : null;
  const msg = cache && cache.find((m) => m.id === id);
  if (VoiceNotes && voice && voice.id) VoiceNotes.alias(id, voice.id);
  if (msg) { msg.voice = voice; msg.pending = false; msg.failed = false; }
}

function emitVoiceNote(id) {
  const entry = voiceOutbox.get(id);
  const cache = entry && friendChatCache.get(entry.toClientId);
  const msg = cache && cache.find((m) => m.id === id);
  if (!entry || !msg) return;
  msg.pending = true;
  msg.failed = false;
  repaintChat(entry.toClientId);
  entry.blob.arrayBuffer().then((audio) => {
    socket.timeout(45000).emit('friend-voice-note', {
      toClientId: entry.toClientId, id, mime: entry.mime, ms: entry.ms, audio, transcript: entry.transcript,
    }, (err, res) => {
      if (!err && res && res.ok) {
        settleVoiceNote(id, res.voice);
        msg.ts = res.ts || msg.ts;
        repaintChat(entry.toClientId);
        return;
      }
      const reason = res && res.reason;
      if (reason === 'needs-consent' || reason === 'friends-only' || reason === 'invalid' || reason === 'unreachable') {
        // Not something a retry fixes: take the bubble back and say why.
        voiceOutbox.delete(id);
        friendChatCache.set(entry.toClientId, cache.filter((m) => m.id !== id));
        noteLastMessage(entry.toClientId, lastFromCache(entry.toClientId));
        repaintChat(entry.toClientId);
        renderFriendsList();
        if (activeFriendChatId === entry.toClientId) {
          friendChatSystemNote(t(reason === 'needs-consent' ? 'vnNeedsConsent' : reason === 'friends-only' ? 'voiceFriendsOnly' : 'voiceFailed'));
        }
        if (reason === 'needs-consent') socket.emit('get-friend-chat', { friendClientId: entry.toClientId });
        return;
      }
      msg.pending = false;
      msg.failed = true;
      repaintChat(entry.toClientId);
    });
  });
}

function sendVoiceNote({ blob, mime, ms, transcript }) {
  const toClientId = activeFriendChatId;
  if (!toClientId || !isFriendId(toClientId)) return;
  const id = newFriendMsgId();
  VoiceNotes.remember(id, blob);
  const cache = friendChatCache.get(toClientId) || [];
  cache.push({ from: getClientId(), text: '', ts: Date.now(), id, voice: { id: null, ms, mime }, pending: true });
  friendChatCache.set(toClientId, cache);
  voiceOutbox.set(id, { toClientId, blob, mime, ms, transcript: transcript || '' });
  noteLastMessage(toClientId, { id, mine: true, text: '', voice: true, ts: Date.now() });
  renderFriendChatMessages({ toBottom: true });
  renderFriendsList();
  renderHistory();
  playSendSound();
  emitVoiceNote(id);
}

if (VoiceNotes) {
  voiceRecorder = VoiceNotes.createRecorder({
    form: friendChatForm,
    before: friendChatForm.querySelector('button[type="submit"]'),
    labels: { record: t('recordVoice'), cancel: t('voiceCancel'), send: t('voiceSend') },
    onMic: onVoiceMic,
    onDone: sendVoiceNote,
    onError: (key) => {
      friendChatSystemNote(t(key === 'too-long' ? 'voiceTooLong' : key === 'denied' ? 'voiceMicDenied' : 'voiceFailed'));
    },
  });
}

function friendChatSystemNote(text) {
  const el = document.createElement('div');
  el.className = 'chat-msg system';
  el.textContent = text;
  friendChatMessages.appendChild(el);
  friendChatMessages.scrollTop = friendChatMessages.scrollHeight;
}

// --- Outbox: direct messages the server has not acknowledged yet ------------
// A message is shown the instant it is sent, marked as on its way, and settled
// by the server's 'friend-message-sent'. One that never gets there is marked
// "Not sent" with a retry instead of vanishing, and everything still waiting is
// re-sent when the socket registers again (the server stores each id once).
const friendOutbox = new Map(); // id -> { toClientId, payload, tries, timer }
const FRIEND_SEND_TIMEOUT_MS = 12000;
const FRIEND_SEND_MAX_TRIES = 5;

function newFriendMsgId() {
  return 'm' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

function outboxMessage(id) {
  const entry = friendOutbox.get(id);
  const cache = entry && friendChatCache.get(entry.toClientId);
  return cache ? cache.find((m) => m.id === id) : null;
}

function repaintChat(clientId) {
  if (activeFriendChatId === clientId) renderFriendChatMessages();
}

function emitOutbox(id) {
  const entry = friendOutbox.get(id);
  if (!entry) return;
  entry.tries += 1;
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => markFriendMessageFailed(id), FRIEND_SEND_TIMEOUT_MS);
  socket.emit('friend-message', { toClientId: entry.toClientId, ...entry.payload });
}

function markFriendMessageFailed(id) {
  const entry = friendOutbox.get(id);
  const msg = outboxMessage(id);
  if (!entry || !msg) return;
  clearTimeout(entry.timer);
  msg.pending = false;
  msg.failed = true;
  repaintChat(entry.toClientId);
}

function retryFriendMessage(id) {
  const entry = friendOutbox.get(id);
  const msg = outboxMessage(id);
  if (!entry || !msg) return;
  msg.failed = false;
  msg.pending = true;
  entry.tries = 0;
  repaintChat(entry.toClientId);
  emitOutbox(id);
}

// The server stored it (or already had it): the bubble is real now.
function settleFriendMessage(id) {
  const entry = friendOutbox.get(id);
  if (!entry) return;
  clearTimeout(entry.timer);
  friendOutbox.delete(id);
}

// The server refused it for good: take the bubble back and give the text back
// to the composer, so a link or a typo can be fixed rather than retyped.
function dropFriendMessage(id) {
  const entry = friendOutbox.get(id);
  if (!entry) return null;
  clearTimeout(entry.timer);
  friendOutbox.delete(id);
  const cache = friendChatCache.get(entry.toClientId) || [];
  friendChatCache.set(entry.toClientId, cache.filter((m) => m.id !== id));
  noteLastMessage(entry.toClientId, lastFromCache(entry.toClientId));
  if (activeFriendChatId === entry.toClientId && !friendChatInput.value && entry.payload.text) {
    friendChatInput.value = entry.payload.text;
    saveFriendDraft();
  }
  repaintChat(entry.toClientId);
  renderFriendsList();
  renderHistory();
  return entry;
}

friendChatMessages.addEventListener('click', (e) => {
  const retry = e.target.closest('.chat-msg-retry');
  if (!retry) return;
  if (voiceOutbox.has(retry.dataset.retryId)) emitVoiceNote(retry.dataset.retryId);
  else retryFriendMessage(retry.dataset.retryId);
});

// Tell the server which friend messages are on this device; only then do
// senders see "delivered". Re-sent after a reconnect (the server ignores repeats).
const ackedFriendIds = new Set();
function ackFriendMessages(friendClientId, ids) {
  const fresh = (ids || []).filter((id) => id && !ackedFriendIds.has(id));
  if (!fresh.length || !friendClientId) return;
  if (ackedFriendIds.size > 3000) ackedFriendIds.clear();
  fresh.forEach((id) => ackedFriendIds.add(id));
  socket.emit('friend-message-received', { friendClientId, ids: fresh.slice(0, 200) });
}
// Server time of the last register-result / friend-changes: what "since" means.
let friendChangesSince = 0;

// Edits and unsends made while this page was away, for every cached thread.
socket.on('friend-changes', ({ ts, changes } = {}) => {
  if (typeof ts === 'number') friendChangesSince = Math.max(friendChangesSince, ts);
  (changes || []).forEach((c) => {
    if (c.type === 'deleted') applyFriendDeleted(c.friendClientId, c.id);
    else if (c.type === 'edited' && typeof c.text === 'string') applyFriendEdited(c.friendClientId, c.id, c.text, c.edited);
  });
});

// Re-registered after a drop: anything still unacknowledged goes again.
socket.on('register-result', ({ ok, now } = {}) => {
  if (ok === false) return;
  ackedFriendIds.clear();
  if (friendChangesSince) socket.emit('get-friend-changes', { since: friendChangesSince });
  if (typeof now === 'number') friendChangesSince = now;
  // Whatever happened while the socket was down - new messages, an unsend, an
  // edit, a receipt - is in the stored thread, not in this page. Fetch the
  // open chat's newest page again so it catches up without being reopened.
  if (activeFriendChatId && friendChatModal.classList.contains('open')) {
    socket.emit('get-friend-chat', { friendClientId: activeFriendChatId, limit: FRIEND_PAGE });
  }
  friendOutbox.forEach((entry, id) => {
    const msg = outboxMessage(id);
    if (msg && msg.failed) { msg.failed = false; msg.pending = true; repaintChat(entry.toClientId); }
    entry.tries = 0;
    emitOutbox(id);
  });
});

function sendFriendMessage(payload) {
  const text = payload.text || '';
  const toClientId = activeFriendChatId;
  if (!toClientId || (!text && !payload.gif)) return false;
  const gate = dmGateFor(toClientId);
  if (gate !== 'open' && gate !== 'one') {
    applyFriendChatLock();
    return false;
  }
  if (text && messageHasLink(text)) {
    friendChatSystemNote(t('errNoLinks'));
    return false;
  }
  if (text && messageIsUnsafe(text)) {
    friendChatSystemNote(t('errUnsafeMessage'));
    return false;
  }
  // The one message before they accept: lock at once rather than after the
  // server's answer, so a quick second tap cannot go out too.
  if (gate === 'one') {
    dmGateOverrides.set(toClientId, 'waiting');
    applyFriendChatLock();
  }
  const id = payload.id || newFriendMsgId();
  const wire = { text, id, replyTo: payload.replyTo || null, gif: payload.gif || null };
  const cache = friendChatCache.get(toClientId) || [];
  cache.push({ from: getClientId(), text, ts: Date.now(), id, replyTo: wire.replyTo, gif: wire.gif, pending: true });
  friendChatCache.set(toClientId, cache);
  friendOutbox.set(id, { toClientId, payload: wire, tries: 0, timer: null });
  noteLastMessage(toClientId, { id, mine: true, text, gif: !!wire.gif, ts: Date.now() });
  friendDrafts.delete(toClientId);
  renderFriendChatMessages({ toBottom: true });
  renderFriendsList();
  renderHistory();
  playSendSound();
  emitOutbox(id);
  return true;
}

friendChatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = friendChatInput.value.trim();
  if (!text || !activeFriendChatId) return;
  const sent = friendExtras
    ? friendExtras.compose(text)
    : sendFriendMessage({ text, id: null, replyTo: null });
  if (sent === false) return;
  friendChatInput.value = '';
});

// The friend-chat panel re-renders from friendChatCache on every incoming
// message and read receipt, so a reaction that only exists as a painted chip
// disappears the moment anything else arrives. Both directions write through
// to the cache here.
function cacheReaction(chatClientId, byClientId, id, emoji, on) {
  const cache = friendChatCache.get(chatClientId);
  const msg = cache && cache.find((m) => m.id === id);
  if (!msg) return;
  const reactions = msg.reactions || (msg.reactions = {});
  const who = reactions[emoji] || [];
  if (on) {
    if (who.indexOf(byClientId) === -1) reactions[emoji] = who.concat(byClientId);
  } else {
    const left = who.filter((c) => c !== byClientId);
    if (left.length) reactions[emoji] = left; else delete reactions[emoji];
  }
}

socket.on('friend-reaction', ({ fromClientId, id, emoji, on } = {}) => {
  cacheReaction(fromClientId, fromClientId, id, emoji, on);
  if (friendExtras && activeFriendChatId === fromClientId) {
    friendExtras.remoteReaction(id, emoji, on);
  }
});

socket.on('friend-message', ({ fromClientId, text, ts, id, replyTo, gif, voice }) => {
  const cache = friendChatCache.get(fromClientId) || [];
  // A history load that raced this delivery may already hold it.
  if (id && cache.some((m) => m.id === id)) return;
  cache.push({ from: fromClientId, text, ts, id, replyTo, gif, voice });
  friendChatCache.set(fromClientId, cache);
  noteLastMessage(fromClientId, { id, mine: false, text: text || '', gif: !!gif, voice: !!voice, ts });
  ackFriendMessages(fromClientId, [id]);
  // The message is what they were typing.
  if (typingFrom.has(fromClientId)) setTyping(fromClientId, false);
  else renderFriendsList();
  renderHistory();
  if (activeFriendChatId === fromClientId && friendChatModal.classList.contains('open')) {
    renderFriendChatMessages();
    markActiveChatRead(true);
  }
});

socket.on('chat-seen', ({ byClientId, ts } = {}) => {
  const cache = friendChatCache.get(byClientId);
  if (!cache) return;
  const myId = getClientId();
  cache.forEach((m) => {
    if (m.from === myId && (!m.ts || m.ts <= ts)) { m.seen = true; m.delivered = true; }
  });
  if (activeFriendChatId === byClientId) renderFriendChatMessages();
});

socket.on('friend-message-sent', ({ toClientId, text, ts, id, replyTo, gif, voice, delivered }) => {
  settleFriendMessage(id);
  const cache = friendChatCache.get(toClientId) || [];
  const mine = id && cache.find((m) => m.id === id);
  if (mine) {
    // The optimistic copy: it is delivered now, stamped with the server's time.
    const changed = mine.pending || mine.failed || (delivered && !mine.delivered);
    mine.pending = false;
    mine.failed = false;
    mine.ts = ts || mine.ts;
    if (delivered) mine.delivered = true;
    if (voice) settleVoiceNote(id, voice);
    if (changed) repaintChat(toClientId);
    return;
  }
  cache.push({ from: getClientId(), text, ts, id, replyTo, gif, voice, delivered: !!delivered });
  friendChatCache.set(toClientId, cache);
  noteLastMessage(toClientId, { id, mine: true, text: text || '', gif: !!gif, voice: !!voice, ts });
  renderFriendsList();
  renderHistory();
  if (activeFriendChatId === toClientId) renderFriendChatMessages();
});

socket.on('dm-gate', ({ clientId, gate } = {}) => {
  if (!clientId || !gate) return;
  dmGateOverrides.set(clientId, gate);
  if (activeFriendChatId === clientId) applyFriendChatLock();
});

// Which conversations have disappearing messages on. The server tells each side
// when a thread is opened or the setting changes (not in the friends list
// itself), so the row remembers what it was last told.
const disappearingChats = new Set();
try { JSON.parse(localStorage.getItem('tl_disappearing') || '[]').forEach((id) => disappearingChats.add(id)); } catch (_) { /* storage blocked */ }
function setDisappearing(friendClientId, on) {
  if (!friendClientId || disappearingChats.has(friendClientId) === !!on) return;
  if (on) disappearingChats.add(friendClientId); else disappearingChats.delete(friendClientId);
  try { localStorage.setItem('tl_disappearing', JSON.stringify([...disappearingChats])); } catch (_) { /* storage blocked */ }
  renderFriendsList();
}
socket.on('chat-disappearing', ({ friendClientId, on } = {}) => setDisappearing(friendClientId, on === true));
socket.on('friend-chat-history', ({ friendClientId, messages, gate, voice, hasMore, older, disappearing }) => {
  if (disappearing) setDisappearing(friendClientId, disappearing.on === true);
  if (voice) {
    friendVoiceState.set(friendClientId, voice);
    if (activeFriendChatId === friendClientId) renderVoiceGate();
  }
  if (gate) {
    dmGateOverrides.set(friendClientId, gate);
    if (activeFriendChatId === friendClientId) applyFriendChatLock();
  }
  // Anything still on its way is not in the server's copy yet - keep it.
  const stored = messages || [];
  const held = friendChatCache.get(friendClientId) || [];
  if (older) {
    // An older page: it goes in front of what is already loaded.
    const known = new Set(held.map((m) => m.id));
    friendChatCache.set(friendClientId, stored.filter((m) => !known.has(m.id)).concat(held));
    friendChatMore.set(friendClientId, { hasMore: !!hasMore, loading: false });
    if (activeFriendChatId === friendClientId) renderFriendChatMessages({ keepPlace: true });
    return;
  }
  ackFriendMessages(friendClientId, stored.filter((m) => m.from === friendClientId).map((m) => m.id));
  const have = new Set(stored.map((m) => m.id));
  const waiting = held.filter((m) => (m.pending || m.failed) && !have.has(m.id));
  stored.forEach((m) => { if (friendOutbox.has(m.id)) settleFriendMessage(m.id); });
  // The newest page replaces what was loaded for that stretch of time (that is
  // how an unsend or edit made while away reaches this screen), but older
  // pages already scrolled back to stay where they are.
  const floor = stored.length && hasMore !== undefined ? stored[0].ts : -Infinity;
  const kept = held.filter((m) => !m.pending && !m.failed && m.ts && m.ts < floor && !have.has(m.id));
  friendChatCache.set(friendClientId, kept.concat(stored, waiting));
  if (hasMore !== undefined) {
    const prev = friendChatMore.get(friendClientId);
    friendChatMore.set(friendClientId, { hasMore: kept.length && prev ? prev.hasMore : !!hasMore, loading: false });
  }
  if (activeFriendChatId === friendClientId) renderFriendChatMessages();
});

// The recipient's device has it: two ticks.
socket.on('friend-message-delivered', ({ toClientId, ids } = {}) => {
  const cache = friendChatCache.get(toClientId);
  if (!cache || !Array.isArray(ids)) return;
  const mine = new Set(ids);
  let changed = false;
  cache.forEach((m) => { if (mine.has(m.id) && !m.delivered) { m.delivered = true; changed = true; } });
  if (changed && activeFriendChatId === toClientId) renderFriendChatMessages();
});

// --- Recent people ---
// This session's calls (which know how long they lasted) merged with the
// server's memory of recent matches (which survives a reload and includes text
// chats), one row per person, newest first.
// Call history is the last 10 calls (the server keeps the same 10 for a day);
// the home rail shows the newest 5 of them, and "You asked" the newest 5.
const HISTORY_MAX = 10;
const RAIL_HISTORY_MAX = 5;
const SENT_REQUESTS_MAX = 5;

function historyEntries() {
  const live = new Map(serverHistory.map((h) => [h.clientId, h]));
  const byId = new Map();
  const out = [];
  [...callHistory].reverse().forEach((e) => {
    if (!e.clientId) { out.push(e); return; }
    if (byId.has(e.clientId)) return;
    const h = live.get(e.clientId);
    const row = h ? { ...h, ...e, ts: Math.max(e.ts || 0, h.ts || 0) } : { ...e };
    byId.set(e.clientId, row);
    out.push(row);
  });
  serverHistory.forEach((h) => {
    if (byId.has(h.clientId)) return;
    byId.set(h.clientId, h);
    out.push(h);
  });
  return out.sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, HISTORY_MAX);
}

// When, how long, and how often. Only this session's calls knew their length
// before, so after a reload a twenty-minute call and a two-second skip read
// the same; the server now remembers both, and how many times you have met.
function formatDuration(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function historySubline(entry, opts = {}) {
  const parts = [];
  if (entry.ts) parts.push(opts.long ? t('talkedAgo', { time: timeAgo(entry.ts) }) : timeAgo(entry.ts));
  if (entry.durationSeconds) {
    const d = formatDuration(entry.durationSeconds);
    parts.push(entry.mode === 'chat' ? t('chatLasted', { d }) : t('callLasted', { d }));
  } else if (entry.mode === 'chat') {
    parts.push(t('textChat'));
  }
  if (entry.met > 1) parts.push(t(opts.long ? 'metTimes' : 'metTimesShort', { n: entry.met }));
  return parts.join(' · ');
}

// People worth keeping: met and not yet friends, and either talked to for a
// while, met more than once, or written to since. Only ever people this user
// has already spoken to - there is no directory of strangers to suggest from,
// and there should not be one.
const SUGGEST_MIN_SECONDS = 60;
// Anyone with an unread message is always listed, first: the Friends badge
// counts their messages, so they have to be reachable from here.
function suggestedPeople(limit = 4) {
  const people = historyEntries()
    .filter((h) => h.clientId && relationTo(h.clientId) !== 'friend'
      && !blockedData.some((b) => b.clientId === h.clientId)
      && (unreadCountFor(h.clientId) > 0 || (relationTo(h.clientId) === 'stranger'
        && ((h.durationSeconds || 0) >= SUGGEST_MIN_SECONDS || (h.met || 1) > 1 || !!h.last))))
    .sort((a, b) => Number(unreadCountFor(b.clientId) > 0) - Number(unreadCountFor(a.clientId) > 0)
      || Number(!!b.online) - Number(!!a.online)
      || (b.met || 1) - (a.met || 1)
      || (b.durationSeconds || 0) - (a.durationSeconds || 0));
  const unread = people.filter((p) => unreadCountFor(p.clientId) > 0);
  return people.slice(0, Math.max(limit, unread.length));
}

// One tap to ask, right on the row - adding someone you met used to take
// opening their profile first, which is one step too many to bother with.
function relationChipHtml(clientId) {
  const relation = relationTo(clientId);
  if (relation === 'friend') return `<span class="tl-relation-chip is-friend">${escapeHtml(t('friendChip'))}</span>`;
  if (relation === 'pending') return `<span class="tl-relation-chip">${escapeHtml(t('pending'))}</span>`;
  if (relation === 'incoming') {
    return `<button type="button" class="tl-relation-chip is-action history-accept-btn" data-id="${escapeHtml(clientId)}">${escapeHtml(t('acceptRequest'))}</button>`;
  }
  if (blockedData.some((b) => b.clientId === clientId)) return '';
  return `<button type="button" class="tl-relation-chip is-action history-add-btn" data-id="${escapeHtml(clientId)}" aria-label="${escapeHtml(t('addFriend'))}">+ ${escapeHtml(t('addShort'))}</button>`;
}

// "Tap to Talk" from an empty list. Only from the home screen: mid-call or
// mid-search, closing the panel already puts the person back where they were.
function startTalkingFromPanel() {
  if (setupPanel.classList.contains('hidden') || isSearching) return;
  startBtn.click();
}

// Tapping "Add" on any list row. The button goes quiet on the tap; the
// state-sync that follows a sent request turns the row into "Pending", and a
// refusal (limit, block, rate) re-renders the rows so the button comes back.
let quickAddPending = false;
function quickAddFriend(clientId) {
  if (!clientId || relationTo(clientId) !== 'stranger') return;
  quickAddPending = true;
  socket.emit('friend-request', { targetClientId: clientId });
}

socket.on('friend-request-result', ({ ok, sent, error } = {}) => {
  if (activeFriendChatId) applyFriendChatLock();
  if (!quickAddPending) return;
  quickAddPending = false;
  if (ok && sent) showToast(t('friendRequestSent'), 'success');
  if (!ok) {
    // Refused (limit, block, rate): say why, not just put the button back.
    if (error) showToast(error, 'error');
    renderHistory();
    renderFriendsList();
  }
});

function renderHistory() {
  renderRailHistory();
  const entries = historyEntries();
  if (entries.length === 0) {
    historyList.innerHTML = `<div class="tl-empty"><p>${escapeHtml(t('noCallsYet'))}</p>
      <button type="button" class="btn btn-primary tl-empty-cta" data-empty-act="call">${escapeHtml(t('tapToTalk'))}</button></div>`;
    return;
  }
  historyList.innerHTML = '';
  entries.forEach((entry) => {
    const item = document.createElement('div');
    item.className = 'history-item';
    const id = escapeHtml(entry.clientId || '');
    const unread = entry.clientId ? unreadCountFor(entry.clientId) : 0;
    const actions = entry.clientId
      ? `${relationChipHtml(entry.clientId)}
        <button type="button" class="friend-msg-btn history-msg-btn" data-id="${id}" title="${escapeHtml(t('messageBack'))}" aria-label="${escapeHtml(t('messageBack'))}">${ICONS.chat}${unread ? `<span class="unread-badge">${unread}</span>` : ''}</button>
        <button type="button" class="call-back-btn" data-id="${id}" data-name="${escapeHtml(entry.username)}" title="${escapeHtml(t('callBack'))}" aria-label="${escapeHtml(t('callBack'))}">
          <svg viewBox="0 0 24 24" fill="white" aria-hidden="true"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg>
        </button>`
      : '';
    const preview = typingFrom.has(entry.clientId) ? t('friendTyping') : previewText(entry.last);
    item.innerHTML = `
      <span class="history-item-main">
        <button type="button" class="history-item-name history-profile-btn" data-id="${id}" title="${escapeHtml(t('openProfile'))}">
          <span class="history-presence${entry.online ? ' is-online' : ''}" aria-hidden="true"></span>
          ${getFlagImg(entry.countryCode)} ${escapeHtml(labelForClientId(entry.clientId, entry.username))}
        </button>
        <span class="history-item-sub">${escapeHtml(preview || historySubline(entry))}</span>
      </span>
      <span class="history-item-right">${actions}</span>
    `;
    historyList.appendChild(item);
  });
  reattachCallbackSpinner(historyList, '.call-back-btn');
}

function recordCallHistory() {
  if (!currentPartner || !callStartedAt) return;
  const durationSeconds = Math.floor((Date.now() - callStartedAt) / 1000);
  if (durationSeconds < 1) return;
  callHistory.push({
    username: currentPartner.username,
    countryCode: currentPartner.countryCode,
    clientId: currentPartner.clientId,
    ts: Date.now(),
    durationSeconds,
  });
  // Only the last HISTORY_MAX calls are ever shown, so only those are kept.
  if (callHistory.length > HISTORY_MAX) callHistory.splice(0, callHistory.length - HISTORY_MAX);
  renderHistory();
  if (durationSeconds >= 30) { trackGrowthEvent('quality_call'); fvTrack('talk30'); }
  if (window.TalkLiveEngage) window.TalkLiveEngage.onCall(currentPartner, durationSeconds);
  // The share pop-up after calls is gone: shown 6,264 times in a month for 71 shares.
  // (The post-call "add friend" card is disabled: no unsolicited popups.)
}

// --- Post-call share prompt -------------------------------------------------
// After a real call (30+ seconds) nudge the user to invite friends. Shown at
// most once per 24h so it never becomes nagging.
// Personalised when the server has issued this user a referral code, so the
// invite is attributable and counts toward their hour of Plus. Falls back to the plain
// tracked link when it has not (the code is minted on demand, and the first
// open of the share sheet can win the race with the round trip).
function shareUrl() {
  if (myReferral.code) {
    return `https://talklive.app/?ref=${encodeURIComponent(myReferral.code)}`
      + '&utm_source=member_share&utm_medium=referral&utm_campaign=invite';
  }
  return 'https://talklive.app/?ref=invite&utm_source=member_share&utm_medium=referral&utm_campaign=invite';
}

function trackGrowthEvent(event) {
  fetch('/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event }),
    keepalive: true,
  }).catch(() => {});
}

// Every Invite / Share button. On phones the share sheet opens on the tap
// itself: the card below used to ask for a second tap, and between 19 Nov and
// 2 Dec 2026 not one of ~100 people who saw it went on to share. The invite
// link carries this user's referral code, minted on first use, so the sheet
// waits up to a second for it (the button's pointerdown asks early, see
// below); a browser without a share sheet, or one that refuses it after the
// wait, gets the card, whose button is a fresh tap.
function shareInvite() {
  trackGrowthEvent('share_prompt');
  if (!navigator.share) { showSharePrompt(true); return; }
  const open = async () => {
    trackGrowthEvent('share_open');
    try {
      await navigator.share({ title: 'TalkLive', text: t('shareText'), url: shareUrl() });
      trackGrowthEvent('share_success');
    } catch (err) {
      if (err && err.name === 'NotAllowedError') showSharePrompt(true);
    }
  };
  if (myReferral.code) { open(); return; }
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    socket.off('referral-status', go);
    open();
  };
  socket.on('referral-status', go);
  socket.emit('get-referral-link');
  setTimeout(go, 1000);
}

function askReferralCodeEarly() {
  if (!myReferral.code) socket.emit('get-referral-link');
}

function showSharePrompt(tracked) {
  if (tracked !== true) trackGrowthEvent('share_prompt');
  // Mint this user's code (a no-op after the first time) so the link they are
  // about to share is attributable. Asking only here keeps the store free of a
  // code for every visitor who never opens the share sheet.
  socket.emit('get-referral-link');
  let card = document.getElementById('sharePromptCard');
  if (card) card.remove();
  card = document.createElement('div');
  card.id = 'sharePromptCard';
  card.className = 'share-prompt';
  card.innerHTML = `
    <h3></h3><p></p><p class="share-prompt-reward" id="referralStats"></p>
    <div class="share-prompt-actions">
      <button type="button" class="share-prompt-yes"></button>
      <button type="button" class="share-prompt-no"></button>
    </div>`;
  // Opened from an Invite button, never after a call, so not "Enjoyed that call?".
  card.querySelector('h3').textContent = t('railInviteTitle');
  card.querySelector('p').textContent = t('sharePromptBody') + ' ' + t('referralIncentive');
  renderReferralStats();
  const yes = card.querySelector('.share-prompt-yes');
  const no = card.querySelector('.share-prompt-no');
  yes.textContent = t('sharePromptBtn');
  no.textContent = t('sharePromptLater');
  const dismiss = () => { card.classList.remove('show'); setTimeout(() => card.remove(), 300); };
  no.addEventListener('click', dismiss);
  yes.addEventListener('click', async () => {
    dismiss();
    trackGrowthEvent('share_open');
    const payload = { title: 'TalkLive', text: t('shareText'), url: shareUrl() };
    if (navigator.share) {
      try {
        await navigator.share(payload);
        trackGrowthEvent('share_success');
      } catch (_) { /* user cancelled */ }
    } else {
      try {
        await navigator.clipboard.writeText(`${payload.text} ${payload.url}`);
        trackGrowthEvent('share_success');
        showToast(t('shareLinkCopied'), 'info');
      } catch (_) {}
    }
  });
  document.body.appendChild(card);
  requestAnimationFrame(() => card.classList.add('show'));
  setTimeout(() => { if (card.isConnected) dismiss(); }, 15000);
}

if (shareTalkLiveBtn) {
  shareTalkLiveBtn.addEventListener('pointerdown', askReferralCodeEarly);
  shareTalkLiveBtn.addEventListener('click', shareInvite);
}

historyBtn.addEventListener('click', () => {
  if (historyPanel.classList.contains('open')) { closeHistoryPanel(); return; }
  renderHistory();
  openSidePanel(historyPanel, historyOverlay);
  updateScrollLock();
});
closeHistoryBtn.addEventListener('click', closeHistoryPanel);
historyOverlay.addEventListener('click', closeHistoryPanel);

historyList.addEventListener('click', (e) => {
  if (e.target.closest('[data-empty-act="call"]')) {
    closeHistoryPanel();
    startTalkingFromPanel();
    return;
  }
  const addBtn = e.target.closest('.history-add-btn');
  if (addBtn) {
    addBtn.disabled = true;
    quickAddFriend(addBtn.dataset.id);
    return;
  }
  const acceptBtn = e.target.closest('.history-accept-btn');
  if (acceptBtn) {
    acceptBtn.disabled = true;
    socket.emit('friend-request-respond', { fromClientId: acceptBtn.dataset.id, accept: true });
    return;
  }
  // Tapping the name opens who they are (and whether you have already asked
  // to add them); the green button still calls them straight back.
  const msgBtn = e.target.closest('.history-msg-btn');
  if (msgBtn && msgBtn.dataset.id) {
    closeHistoryPanel();
    openFriendChat(msgBtn.dataset.id);
    return;
  }
  const nameBtn = e.target.closest('.history-profile-btn');
  if (nameBtn && nameBtn.dataset.id) {
    const entry = historyEntries().find((h) => h.clientId === nameBtn.dataset.id);
    closeHistoryPanel();
    openUserProfile({
      clientId: nameBtn.dataset.id,
      username: entry ? entry.username : '',
      countryCode: entry ? entry.countryCode : '',
      avatar: entry ? entry.avatar : null,
    });
    return;
  }
  const btn = e.target.closest('.call-back-btn');
  if (!btn || !btn.dataset.id) return;
  // Same as calling a friend: the panel stays, the button spins, and the
  // calling bar says what is happening until they answer.
  startCallbackSpinner(btn);
  requestCallBack(btn.dataset.id, btn.dataset.name, { deferUI: true });
});

// Wraps 'register' so we can safely re-send the same payload after a socket
// reconnect (mobile browsers frequently drop/re-open the socket, e.g. when
// backgrounded, without a full page reload). Without re-registering, the
// server's clientId -> socketId map goes stale and friend messages/notifications
// sent to this device silently fail to arrive until the page is reloaded.
let lastRegisterPayload = null;
// True only for the first registration of a brand-new app session (a fresh
// tab or a relaunched app has empty sessionStorage; a reload does not). It
// tells the server a guest's temporary friend ID from the closed session can
// go, instead of being handed back.
let freshAppSession = (() => {
  try {
    const fresh = sessionStorage.getItem('tl_app_session') !== '1';
    sessionStorage.setItem('tl_app_session', '1');
    return fresh;
  } catch (e) { return false; }
})();
// This device's IANA zone, sent at registration so a partner can see what
// time it is here. Empty when the browser will not say.
// Cached: the first Intl.DateTimeFormat() costs ~60ms on a slow phone, and
// this runs on every (re)registration.
let cachedTimezone = null;
function myTimezone() {
  if (cachedTimezone !== null) return cachedTimezone;
  try { cachedTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (_) { cachedTimezone = ''; }
  return cachedTimezone;
}

function registerClient(payload) {
  payload = {
    ...payload,
    timezone: myTimezone() || undefined,
    // Interface language: a soft matchmaking hint so people who chose the
    // same language tend to meet first. Never a filter.
    lang: (typeof I18N_STATE !== 'undefined' && I18N_STATE.lang) || undefined,
    // Tells the server this page confirms receipt of friend messages itself.
    caps: ['ack'],
  };
  lastRegisterPayload = { ...payload, freshSession: false };
  socket.emit('register', { ...payload, freshSession: freshAppSession });
  freshAppSession = false;
}

// --- Referrals ---------------------------------------------------------------
//
// The invite code arrives in ?ref= on the landing URL, but the person who
// clicked has no clientId until they register - and they may land on a
// marketing page and click through to the app first. So the code is parked in
// localStorage on arrival (public/pwa.js does that, since it loads on every
// page) and handed to the server at registration. Nothing is paid at that
// point: an invite counts only once the friend has made a verified account and
// had a real conversation, and every 3 counted invites earn the inviter an
// hour of Plus (see server/store.js).
const REFERRAL_PENDING_KEY = 'tl_ref_code';
let myReferral = { code: '', verified: 0, progress: 0, needed: 3, rewardedHours: 0 };

function takePendingReferralCode() {
  try {
    return localStorage.getItem(REFERRAL_PENDING_KEY) || '';
  } catch (_) {
    return '';
  }
}

registerClient({
  clientId: getClientId(),
  identityToken: getIdentityToken(),
  nickname: accountNickname || undefined,
  avatar: myAvatar || undefined,
  hideStatus: !statusVisible,
  referralCode: takePendingReferralCode() || undefined,
});
renderAccountState();

socket.on('referral-status', (info = {}) => {
  myReferral = { ...myReferral, ...info };
  // The code has been handed over and either counted or rejected; keeping it
  // would re-send it on every reconnect for the life of this browser.
  if (myReferral.code) { try { localStorage.removeItem(REFERRAL_PENDING_KEY); } catch (_) {} }
  renderReferralStats();
});

socket.on('referral-reward', (info = {}) => {
  myReferral = { ...myReferral, ...info };
  renderReferralStats();
  showToast(t('referralRewardToast'), 'plus');
});

// Shown on the invite card so the loop is visible: people share far more when
// they can see the invite actually landed.
function renderReferralStats() {
  const el = document.getElementById('referralStats');
  if (!el) return;
  if (!myReferral.code) { el.textContent = ''; return; }
  el.textContent = t('referralStats')
    .replace('{n}', String(myReferral.progress || 0))
    .replace('{needed}', String(myReferral.needed || 3));
}

socket.on('profile', (profile) => {
  myProfile = profile;
  renderRailOnline();
  renderSettingsIdentity();
  refreshProgress();
});

socket.on('identity-token', ({ clientId, token } = {}) => {
  if (clientId === getClientId() && typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)) {
    localStorage.setItem('talklive_identity_token', token);
    if (lastRegisterPayload) lastRegisterPayload.identityToken = token;
  }
});

// public/pwa.js loads on every page and has no socket of its own, so it reads
// the signed identity through here rather than duplicating the storage keys.
// Both values are needed: the server refuses a push subscription or a checkout
// for a clientId whose token does not verify.
window.TalkLiveIdentity = function () {
  return { clientId: getClientId(), identityToken: getIdentityToken() };
};

// The server drops a search request from a socket that has no profile yet, so
// re-register and let the search watchdog re-enter the queue once it lands.
socket.on('needs-register', () => {
  if (lastRegisterPayload) socket.emit('register', lastRegisterPayload);
});

// The server now refuses a registration only while this identity is actively
// held by another live socket - typically this same person in a second tab, or
// a socket of ours the server has not yet noticed is dead. Rotating the local
// identity there would be a disaster: a new clientId is a new person, so the
// friends, friend chats, call history and premium attached to the old one are
// orphaned. So retry the same identity a few times first, and only rotate if it
// truly stays claimed.
// The server asks the socket that currently holds this identity to prove it is
// still alive before handing the identity to anyone else. Answering is the
// whole contract.
socket.on('identity-ping', (ack) => { if (typeof ack === 'function') ack(); });

// Whichever copy of the app the user is actually looking at should own the
// identity; a tab sitting in the background waits its turn rather than kicking
// the foreground one and starting a fight neither wins. Rate-limited so two
// visible windows on a desktop settle instead of trading it forever.
let lastTakeoverAt = 0;
let takeoverPending = false;
function claimIdentityWhenVisible() {
  if (takeoverPending || !lastRegisterPayload) return;
  const claim = () => {
    takeoverPending = false;
    if (document.visibilityState !== 'visible') return watchForVisible();
    if (Date.now() - lastTakeoverAt < 10000) return;
    lastTakeoverAt = Date.now();
    if (socket.connected) socket.emit('register', { ...lastRegisterPayload, takeover: true });
  };
  const watchForVisible = () => {
    takeoverPending = true;
    document.addEventListener('visibilitychange', function onVis() {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', onVis);
      takeoverPending = false;
      claim();
    });
  };
  if (document.visibilityState === 'visible') { takeoverPending = true; setTimeout(claim, 600); }
  else watchForVisible();
}

let identityRetries = 0;
// Tell the server whether this tab is actually being looked at, so something
// that arrives while it sits in the background also reaches the phone's
// notification tray (see pushNotification on the server).
function reportVisibility() {
  if (socket.connected) socket.emit('app-visibility', { hidden: document.visibilityState === 'hidden' });
}
document.addEventListener('visibilitychange', reportVisibility);

socket.on('register-result', ({ ok, reason } = {}) => {
  if (ok !== false) {
    identityRetries = 0;
    // A fresh socket starts out "visible" on the server; correct it at once
    // for a tab that reconnected while in the background.
    if (document.visibilityState === 'hidden') reportVisibility();
    return;
  }
  if (!lastRegisterPayload) return;
  // Another live copy of the app holds this identity - not a stuck client, so
  // retrying on a timer would only spin.
  if (reason === 'active-elsewhere') {
    identityRetries = 0;
    claimIdentityWhenVisible();
    return;
  }
  // The identity has history and this browser cannot prove it owns it:
  // retrying cannot change that, so start a fresh one now. A signed-in
  // account gets its own profile back through resume-session.
  if (reason === 'unverified') identityRetries = 4;
  if (identityRetries < 4) {
    identityRetries += 1;
    setTimeout(() => {
      if (socket.connected && lastRegisterPayload) socket.emit('register', lastRegisterPayload);
    }, 1500 * identityRetries);
    return;
  }
  // Genuinely stuck: a client that can never register is worse than a new one.
  identityRetries = 0;
  localStorage.removeItem('talklive_client_id');
  localStorage.removeItem('talklive_identity_token');
  lastRegisterPayload.clientId = getClientId();
  lastRegisterPayload.identityToken = '';
  socket.emit('register', lastRegisterPayload);
});

// --- State helpers ---
function setState(state) {
  orb.className = `orb ${state}`;
  if (typeof renderFilterSummary === 'function') renderFilterSummary();
}

// green = connected, orange = searching/reconnecting, red = disconnected/skipped.
// The label argument is an i18n key so the indicator re-renders on language change.
let lastConn = null;
function setConnection(color, labelKey) {
  lastConn = { color, labelKey };
  connectionIndicator.classList.remove('hidden');
  connectionDot.className = `connection-dot ${color}`;
  connectionLabel.textContent = t(labelKey);
  const connected = color === 'green';
  // The chat button opens the panel any time; only the input is gated on a live
  // call so you can't type into the void before a stranger is connected.
  chatInput.disabled = !connected;
  chatSendBtn.disabled = !connected;

  if (connected && !wasConnected) {
    connectFlash.classList.remove('playing');
    // Force reflow so the animation replays every time we (re)connect.
    void connectFlash.offsetWidth;
    connectFlash.classList.add('playing');
    playConnectSound();
    vibrate([40, 60, 40]);
  }
  wasConnected = connected;
}

function hideConnection() {
  connectionIndicator.classList.add('hidden');
  hideKeepFilters();
}

// --- Network status: the brand dot next to "TalkLive" turns green when the
// internet + socket are healthy, red the moment either drops. ---
let socketConnected = false;
function refreshNetStatus() {
  const online = socketConnected && (typeof navigator.onLine === 'undefined' || navigator.onLine);
  brandDot.classList.toggle('is-online', online);
  brandDot.classList.toggle('is-offline', !online);
  brandDot.setAttribute('title', t(online ? 'netOnline' : 'netOffline'));
}
window.addEventListener('online', refreshNetStatus);
window.addEventListener('offline', refreshNetStatus);

// Tapping the "TalkLive" brand reloads the app (a clean way back to a fresh
// start from anywhere - search, an active call, or a game).
const brandHome = document.getElementById('brandHome');
// The logo goes home. From /call that is a real navigation back to the landing
// page; on the landing page itself there is nowhere to go, so it reloads as
// before. The unload warning is left in place deliberately - if a call is live,
// the browser asks before dropping it.
if (brandHome) {
  brandHome.addEventListener('click', () => {
    // On the call screen or in Settings the logo means what Home means - and
    // Home asks before ending a live call. Navigating away here dropped the
    // call with no question asked.
    if (navHomeBtn && (settingsIsOpen() || !callPanel.classList.contains('hidden'))) {
      navHomeBtn.click();
      return;
    }
    if (location.pathname !== '/') { location.href = '/'; return; }
    reloadPage();
  });
}

// --- The single Call button and its four visual modes ---
//   'call'    green phone   → tap to start searching
//   'loading' spinner       → searching / connecting, tap to cancel
//   'hangup'  red           → connected, tap to hang up
//   'confirm' yellow        → "are you sure?", tap again to actually hang up
let hangupConfirm = false;
let hangupConfirmTimer = null;

function clearHangupConfirm() {
  hangupConfirm = false;
  clearTimeout(hangupConfirmTimer);
  hangupConfirmTimer = null;
}

function setButtonMode(mode) {
  callMainBtn.classList.remove('is-call', 'is-loading', 'is-hangup', 'is-confirm');
  callMainBtn.classList.add('is-' + mode);
  callMainBtn.dataset.mode = mode;
  const labelKey = mode === 'hangup' ? 'hangUp'
    : mode === 'confirm' ? 'hangUpSure'
    : mode === 'loading' ? 'connSearching'
    : 'call';
  callMainLabel.textContent = t(labelKey);
  callMainLabel.className = 'action-label call-main-label is-' + mode;
  // The call screen's button is a pill with its caption inside it, so the
  // same word goes there too. The label below stays for the layouts that
  // still use it, and CSS hides it where the pill is showing.
  const callMainText = document.getElementById('callMainText');
  if (callMainText) callMainText.textContent = t(labelKey);
  callMainBtn.setAttribute('aria-label', t(labelKey));
}

// --- Call screen button states: idle · searching · connecting · connected ·
// reconnecting · disconnected - each maps to one of the four button modes. ---
let callState = 'idle';

function setCallState(state) {
  callState = state;
  // In the mobile app, keeps the call alive when the user leaves the app.
  if (IN_APP) withNative((n) => n.callState(state));
  const connected = state === 'connected';
  // Leaving the connected state cancels any pending "are you sure?".
  if (!connected) clearHangupConfirm();
  // Call state gates friend-chat DMs - keep an open chat's composer in sync.
  if (activeFriendChatId && friendChatModal.classList.contains('open')) applyFriendChatLock();


  let mode;
  if (connected) mode = hangupConfirm ? 'confirm' : 'hangup';
  else if (state === 'searching' || state === 'connecting' || state === 'reconnecting') mode = 'loading';
  else mode = 'call';
  setButtonMode(mode);

  // Mute / add-friend / report stay the same size always, but only work during
  // a live call - dimmed and disabled otherwise.
  muteBtn.disabled = !connected;
  addFriendBtn.disabled = !connected || addFriendBtn.classList.contains('added');
  reportBtn.disabled = !connected;
  // More holds report, reactions and auto-call, so it follows the same rule -
  // and it closes when the call does, rather than being left open over a
  // screen where none of it applies any more.
  if (typeof callMoreBtn !== 'undefined' && callMoreBtn) callMoreBtn.disabled = !connected;
  // Published on the panel so the stylesheet can act on it. While there is
  // nobody on the other end, Add friend / Mute / Report are dimmed
  // buttons that do nothing - they take a whole row of a phone screen to say
  // "not yet", and that row is exactly the space the waiting screen needs.
  callPanel.classList.toggle('is-connected', connected);
  if (!connected) setCallMoreOpen(false);
  // The bars only mean anything while there is a voice to draw.
  showCallWave(connected);
  // A live call is its own layout on a short phone: the corner already reads
  // CONNECTED, the timer is running in the orb and the partner's name is on
  // screen, so the "You're connected" line is three ways of saying the same
  // thing and it is the one that gives up its height. ui.css owns the rule;
  // this is only the hook, and it is off in every other state so "Searching",
  // "Connecting" and "Reconnecting" always have somewhere to be said.
  stageEl.classList.toggle('call-connected', connected);
  // The Tic Tac Toe game needs a live partner.
  gameBtn.disabled = !connected;
  gameBtn.classList.toggle('nav-btn-off', !connected);
  reassureLine.classList.toggle('hidden', !connected);

  if (state === 'searching') startSearchTicker();
  else stopSearchTicker();
  syncCallIcebreaker(state);
  if (!connected) stopQualityMonitor();
  // Nudge the user toward the game only while a call is live.
  if (typeof scheduleGameNudge === 'function') {
    if (connected) scheduleGameNudge();
    else stopGameNudge();
  }
  syncGamePlayCard();
  if (typeof syncChatHeader === 'function') syncChatHeader();
  syncWakeLock();
}

// --- Opening question for a voice call -------------------------------------
// Most calls that end badly end in the first ten seconds, often because
// neither person knows what to say. For the first 40 seconds of each call the
// partner card offers one question to open with; tapping it shows another.
// Shown once per call: a reconnect inside the same call does not bring it back.
const callIcebreakerEl = document.getElementById('callIcebreaker');
const callIcebreakerText = document.getElementById('callIcebreakerText');
const CALL_ICEBREAKER_MS = 40000;
let callIcebreakerTimer = null;
let callIcebreakerUsed = false;
let callIcebreakerLoading = false;

// icebreakers.js is only needed once someone is on the line, so it is fetched
// then rather than on every page load.
function loadIcebreakers(done) {
  if (window.TalkLiveIcebreakers) { done(); return; }
  if (callIcebreakerLoading) return;
  callIcebreakerLoading = true;
  const s = document.createElement('script');
  s.src = '/icebreakers.js?v=42657c1791';
  s.async = true;
  s.onload = () => { callIcebreakerLoading = false; done(); };
  s.onerror = () => { callIcebreakerLoading = false; };
  document.head.appendChild(s);
}

function showNextCallIcebreaker() {
  if (!callIcebreakerEl || !window.TalkLiveIcebreakers) return;
  const q = window.TalkLiveIcebreakers.draw(1)[0];
  if (!q) return;
  callIcebreakerText.textContent = q.emoji + ' ' + q.text;
}

function hideCallIcebreaker() {
  clearTimeout(callIcebreakerTimer);
  callIcebreakerTimer = null;
  if (callIcebreakerEl) callIcebreakerEl.classList.add('hidden');
}

// --- The shared question card (public/play-call.js) ---------------------------
// A call whose 'matched' event carries `game` (one started from a /play page,
// or arm "a" of the call-game experiment) gets the card instead of the
// one-line opener above: both people see the same question, answer it, and
// see each other's answer. Loaded only for those calls.
let currentCallGame = null;
let playCallLoading = false;
function loadPlayCall(done) {
  if (window.TalkLivePlayCall) { done(); return; }
  if (playCallLoading) return;
  playCallLoading = true;
  const s = document.createElement('script');
  s.src = '/play-call.js?v=a2e3edeff1';
  s.async = true;
  s.onload = () => { playCallLoading = false; done(); };
  s.onerror = () => { playCallLoading = false; };
  document.head.appendChild(s);
}
function startCallGame() {
  const game = currentCallGame;
  loadPlayCall(() => {
    if (callState !== 'connected' || currentCallGame !== game || !callIcebreakerEl) return;
    window.TalkLivePlayCall.start({
      deck: game.deck, q: game.q, pairId: currentPairId, initiator: amCallInitiator, mount: callIcebreakerEl,
      send: (event, data) => socket.emit(event, data),
      partnerName: () => (currentPartner && currentPartner.username) || '',
    });
  });
}
function stopCallGame() {
  if (window.TalkLivePlayCall) window.TalkLivePlayCall.stop();
}
socket.on('play-card', (msg) => { if (window.TalkLivePlayCall) window.TalkLivePlayCall.card(msg); });
socket.on('play-pick', (msg) => { if (window.TalkLivePlayCall) window.TalkLivePlayCall.pick(msg); });

function syncCallIcebreaker(state) {
  if (!callIcebreakerEl) return;
  if (state === 'reconnecting') return; // same call - leave it as it is
  if (state !== 'connected') {
    hideCallIcebreaker();
    stopCallGame();
    if (state === 'searching' || state === 'idle' || state === 'disconnected') callIcebreakerUsed = false;
    return;
  }
  if (callIcebreakerUsed) return;
  callIcebreakerUsed = true;
  if (currentCallGame) { startCallGame(); return; }
  loadIcebreakers(() => {
    if (callState !== 'connected') return;
    showNextCallIcebreaker();
    callIcebreakerEl.classList.remove('hidden');
    clearTimeout(callIcebreakerTimer);
    callIcebreakerTimer = setTimeout(hideCallIcebreaker, CALL_ICEBREAKER_MS);
  });
}

if (callIcebreakerEl) {
  callIcebreakerEl.addEventListener('click', (e) => {
    // The card around it opens the partner's profile; this button does not.
    e.stopPropagation();
    showNextCallIcebreaker();
    clearTimeout(callIcebreakerTimer);
    callIcebreakerTimer = setTimeout(hideCallIcebreaker, CALL_ICEBREAKER_MS);
  });
}

// --- Searching entertainment ticker: rotates fun facts, icebreakers, tips and
// a live online counter every few seconds so waiting never feels like dead air. ---
const TICKER_KEYS = [
  'funFact1', 'icebreaker1', 'tip1', 'funFact2', 'icebreaker2', 'tip2',
  'funFact3', 'icebreaker3', 'tip3', 'funFact4', 'icebreaker4', 'tip4',
  'funFact5', 'icebreaker5', 'funFact6', 'icebreaker6',
];
let lastOnlineCount = 0;
let tickerInterval = null;
let tickerIdx = 0;

function renderTickerItem() {
  // Every 4th slot shows the live "X people online now" counter.
  const text = tickerIdx % 4 === 3
    ? t('tickerOnlineNow', { n: lastOnlineCount })
    : t(TICKER_KEYS[(tickerIdx - Math.floor(tickerIdx / 4)) % TICKER_KEYS.length]);
  searchTickerText.classList.remove('ticker-fade-in');
  void searchTickerText.offsetWidth; // restart the fade animation
  searchTickerText.textContent = text;
  searchTickerText.classList.add('ticker-fade-in');
}

function startSearchTicker() {
  if (window.tlWithBundles) window.tlWithBundles(false, (B) => B.waiting(true));
  searchTicker.classList.remove('hidden');
  renderTickerItem();
  clearInterval(tickerInterval);
  // Longer dwell so users have time to actually read each tip (was 4s).
  tickerInterval = setInterval(() => {
    tickerIdx += 1;
    renderTickerItem();
  }, 9000);
}

function stopSearchTicker() {
  if (window.TalkLiveBundles) window.TalkLiveBundles.waiting(false);
  clearInterval(tickerInterval);
  tickerInterval = null;
  searchTicker.classList.add('hidden');
}

// --- Live connection quality indicator (RTT + packet loss via WebRTC stats) ---
let qualityInterval = null;
let lastQualityStats = null;

function setQualityLevel(level) {
  qualityIndicator.dataset.level = String(level);
  qualityLabel.textContent = level >= 4 ? t('qualityExcellent')
    : level === 3 ? t('qualityGood')
    : level === 2 ? t('qualityFair')
    : t('qualityPoor');
}

// Per-call totals behind the owner dashboard's call-quality card: averaged
// round-trip time, loss, jitter, how much of the call was "poor", and whether
// the audio went through the TURN relay. Sent once when the call ends.
let qualitySummary = null;
// Adaptive send bitrate (nextAudioBitrate): stepped down while the other side
// reports sustained loss or delay on our audio, restored once it recovers.
let audioBitrateState = { bitrate: OPUS_MAX_AVG_BITRATE, bad: 0, good: 0 };

function reportCallQuality() {
  const q = qualitySummary;
  qualitySummary = null;
  if (!q || q.samples < 3 || !socket) return;
  socket.emit('call-quality', {
    samples: q.samples,
    rttMs: q.rttN ? Math.round((q.rtt / q.rttN) * 1000) : null,
    lossPct: Math.round((q.lost / Math.max(1, q.lost + q.recv)) * 10000) / 100,
    jitterMs: q.jitN ? Math.round((q.jit / q.jitN) * 1000) : null,
    poorShare: q.poor / q.samples,
    relay: q.relay,
  });
}

function startQualityMonitor() {
  stopQualityMonitor();
  qualitySummary = { samples: 0, rtt: 0, rttN: 0, jit: 0, jitN: 0, lost: 0, recv: 0, poor: 0, relay: false };
  audioBitrateState = { bitrate: OPUS_MAX_AVG_BITRATE, bad: 0, good: 0 };
  qualityIndicator.classList.remove('hidden');
  setQualityLevel(3);
  qualityInterval = setInterval(async () => {
    if (!pc) return;
    try {
      const stats = await pc.getStats();
      let rtt = null;
      let lost = 0;
      let received = 0;
      let jitter = null;
      let localCandidate = null;
      // How OUR audio is arriving, as the other side reports it (RTCP).
      let sentLoss = null;
      let sentRtt = null;
      stats.forEach((r) => {
        if (r.type === 'remote-inbound-rtp' && r.kind === 'audio') {
          if (r.fractionLost != null) sentLoss = r.fractionLost;
          if (r.roundTripTime != null) sentRtt = r.roundTripTime;
        }
        if (r.type === 'candidate-pair' && r.state === 'succeeded' && r.currentRoundTripTime != null) {
          rtt = r.currentRoundTripTime;
          localCandidate = r.localCandidateId;
        }
        if (r.type === 'inbound-rtp' && r.kind === 'audio') {
          lost = r.packetsLost || 0;
          received = r.packetsReceived || 0;
          if (r.jitter != null) jitter = r.jitter;
        }
      });
      const relayed = Boolean(localCandidate && stats.get(localCandidate) && stats.get(localCandidate).candidateType === 'relay');
      let lossRate = 0;
      if (lastQualityStats) {
        const dLost = Math.max(0, lost - lastQualityStats.lost);
        const dRecv = Math.max(0, received - lastQualityStats.received);
        lossRate = dLost + dRecv > 0 ? dLost / (dLost + dRecv) : 0;
      }
      if (qualitySummary && lastQualityStats) {
        const qs = qualitySummary;
        qs.samples += 1;
        if (rtt != null) { qs.rtt += rtt; qs.rttN += 1; }
        if (jitter != null) { qs.jit += jitter; qs.jitN += 1; }
        qs.lost += Math.max(0, lost - lastQualityStats.lost);
        qs.recv += Math.max(0, received - lastQualityStats.received);
        if (relayed) qs.relay = true;
      }
      lastQualityStats = { lost, received };

      // Fall back to what we receive when the browser has no RTCP report yet:
      // on a phone link the two directions usually suffer together.
      const peer = pc;
      audioBitrateState = nextAudioBitrate(audioBitrateState, {
        loss: sentLoss != null ? sentLoss : lossRate,
        rttMs: (sentRtt != null ? sentRtt : rtt) != null ? (sentRtt != null ? sentRtt : rtt) * 1000 : null,
      });
      if (audioBitrateState.changed) applyAudioSendParams(peer, audioBitrateState.bitrate);

      let level = 4;
      if (rtt != null) {
        if (rtt > 0.5) level = 1;
        else if (rtt > 0.3) level = Math.min(level, 2);
        else if (rtt > 0.15) level = Math.min(level, 3);
      }
      if (lossRate > 0.08) level = 1;
      else if (lossRate > 0.03) level = Math.min(level, 2);
      else if (lossRate > 0.01) level = Math.min(level, 3);
      setQualityLevel(level);
      if (qualitySummary && level <= 1) qualitySummary.poor += 1;
    } catch (e) {
      // getStats can fail transiently while the connection is torn down
    }
  }, 2000);
}

function stopQualityMonitor() {
  reportCallQuality();
  clearInterval(qualityInterval);
  qualityInterval = null;
  lastQualityStats = null;
  qualityIndicator.classList.add('hidden');
}

// --- Screen wake lock: while auto-connect is enabled and we're searching or
// talking, keep the device awake so the loop never silently stops. ---
let wakeLock = null;

async function syncWakeLock() {
  const want = autoCallEnabled && (callState === 'searching' || callState === 'connected');
  if (want && !wakeLock && navigator.wakeLock) {
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch (e) {
      // wake lock denied (low battery, unsupported) - non-critical
    }
  } else if (!want && wakeLock) {
    try { wakeLock.release(); } catch (e) { /* already released */ }
    wakeLock = null;
  }
}

document.addEventListener('visibilitychange', () => {
  // The OS drops wake locks when the tab is backgrounded - re-acquire on return.
  if (document.visibilityState === 'visible') syncWakeLock();
});

// Colour milestones: the orb warms up the longer a call lasts, with a brief
// emoji flash at each one so the moment feels rewarding. Ordered longest-first
// so the highest reached milestone wins.
const CALL_MILESTONES = [
  { at: 3600, cls: 'phase-pink', emoji: '😍' },
  { at: 1800, cls: 'phase-orange', emoji: '😉' },
  { at: 600, cls: 'phase-purple', emoji: '😎' },
];
let lastMilestoneIdx = -1; // index into CALL_MILESTONES that's currently applied

function flashOrbEmoji(emoji) {
  if (!orbEmojiFlash) return;
  orbEmojiFlash.textContent = emoji;
  orbEmojiFlash.classList.remove('playing');
  void orbEmojiFlash.offsetWidth; // restart the animation
  orbEmojiFlash.classList.add('playing');
}

function applyCallPhase(elapsed) {
  // Find the highest milestone we've reached (CALL_MILESTONES is longest-first).
  let idx = CALL_MILESTONES.findIndex((m) => elapsed >= m.at);
  if (idx === lastMilestoneIdx) return;
  orb.classList.remove('phase-purple', 'phase-orange', 'phase-pink');
  // Only flash + play a chime when advancing to a *new, longer* milestone.
  const advancing = idx !== -1 && (lastMilestoneIdx === -1 || idx < lastMilestoneIdx);
  if (idx !== -1) {
    orb.classList.add(CALL_MILESTONES[idx].cls);
    if (advancing) {
      flashOrbEmoji(CALL_MILESTONES[idx].emoji);
      playTurnSound();
      vibrate([30, 40, 30]);
    }
  }
  lastMilestoneIdx = idx;
}

function startCallTimer() {
  callStartedAt = Date.now();
  lastMilestoneIdx = -1;
  orb.classList.remove('phase-purple', 'phase-orange', 'phase-pink');
  callTimerEl.classList.remove('hidden');
  clearInterval(callTimerInterval);
  const tick = () => {
    const elapsed = Math.floor((Date.now() - callStartedAt) / 1000);
    const mins = Math.floor(elapsed / 60);
    const secs = elapsed % 60;
    callTimerEl.textContent = `${mins}:${secs.toString().padStart(2, '0')}`;
    applyCallPhase(elapsed);
  };
  tick();
  callTimerInterval = setInterval(tick, 1000);
}

function stopCallTimer() {
  clearInterval(callTimerInterval);
  callTimerInterval = null;
  callStartedAt = null;
  lastMilestoneIdx = -1;
  orb.classList.remove('phase-purple', 'phase-orange', 'phase-pink');
  callTimerEl.classList.add('hidden');
  callTimerEl.textContent = '0:00';
}


function showReactionFloat(reaction) {
  const el = document.createElement('div');
  el.className = 'reaction-float';
  el.dataset.reaction = reaction;
  el.innerHTML = REACTION_ICONS[reaction] || '';
  el.style.left = `${40 + Math.random() * 20}%`;
  reactionOverlay.appendChild(el);
  setTimeout(() => el.remove(), 1800);
}

reactionBar.addEventListener('click', (e) => {
  const btn = e.target.closest('.reaction-btn');
  if (!btn) return;
  const reaction = btn.dataset.reaction;
  socket.emit('reaction', reaction);
  showReactionFloat(reaction);
});

function showError(msg, opts) {
  // On the Tap-to-Talk landing the callPanel is hidden, so surface errors there.
  const target = setupPanel.classList.contains('hidden') ? errorText : setupErrorText;
  target.textContent = msg;
  // Without a working mic a voice call cannot happen, but a text chat can:
  // offer it right in the message instead of leaving a dead end.
  if (opts && opts.textChatFallback) {
    const link = document.createElement('a');
    link.href = '/chat?go=1';
    link.className = 'error-alt-link';
    link.textContent = `${t('tapToChat')} →`;
    link.addEventListener('click', () => trackGrowthEvent('mic_fallback_text_chat'));
    target.append(document.createElement('br'), link);
  }
  target.classList.remove('hidden');
  if (target === setupErrorText) {
    // Manual, not scrollIntoView: that is a no-op here (the root clips
    // overflow-x) and knows nothing about the fixed bottom nav on phones.
    requestAnimationFrame(() => {
      const r = target.getBoundingClientRect();
      const overflow = r.bottom - (window.innerHeight - 120);
      if (overflow > 0) window.scrollBy({ top: Math.min(overflow, Math.max(0, r.top - 80)), behavior: 'smooth' });
    });
  }
}

function clearError() {
  errorText.classList.add('hidden');
  errorText.textContent = '';
  setupErrorText.classList.add('hidden');
  setupErrorText.textContent = '';
}

let subTextFadeTimer = null;

// Status/sub texts take i18n keys (+ optional vars) instead of raw strings and
// remember what they last showed, so switching language re-renders them live.
let lastStatusMsg = null;
let lastSubMsg = null;

function setStatusText(key, vars) {
  lastStatusMsg = key ? { key, vars } : null;
  statusText.textContent = key ? t(key, vars) : '';
}

// Every subText update goes through here so a pending fade-out from an
// earlier message can never fire on top of unrelated, newer text.
function setSubText(key, vars) {
  clearTimeout(subTextFadeTimer);
  subTextFadeTimer = null;
  subText.classList.remove('sub-text-fade-out');
  lastSubMsg = key ? { key, vars } : null;
  subText.textContent = key ? t(key, vars) : '';
}

function setSubTextFading(key, vars, delayMs = 5000) {
  setSubText(key, vars);
  subTextFadeTimer = setTimeout(() => {
    subText.classList.add('sub-text-fade-out');
    // Actually clear the text once the CSS fade completes. Relying on opacity
    // alone left the message stuck on screen on mobile browsers that skip the
    // transition while the tab/screen is inactive.
    subTextFadeTimer = setTimeout(() => {
      if (lastSubMsg && lastSubMsg.key === key) {
        lastSubMsg = null;
        subText.textContent = '';
        subText.classList.remove('sub-text-fade-out');
      }
    }, 1400);
  }, delayMs);
}

// --- Message time: every bubble is stamped, every new day gets a separator ---
// The stranger chat is a relay, so a message carries the server's timestamp
// (meta.ts) and only falls back to this browser's clock when it does not - two
// phones with two wrong clocks should still agree on the order of a
// conversation they are both in.
const Clock = () => window.TalkLiveTime || null;

// Drops a "Today / Yesterday / Monday / 4 Mar" row above the first message of
// a day. The last stamp is read off the list itself rather than held in a
// variable, so it survives clearChat(), a re-render, and messages arriving out
// of order relative to a panel being rebuilt.
function appendDayDivider(container, ts, className) {
  const clock = Clock();
  if (!clock) return;
  const rows = container.querySelectorAll('[data-day]');
  const last = rows.length ? rows[rows.length - 1].dataset.day : null;
  const stamp = clock.dayStamp(ts);
  if (last === stamp) return;
  container.appendChild(clock.dividerNode(ts, className || 'chat-day-divider'));
}

// The small time (and, for my own messages, the delivery ticks) that sits in
// the bottom corner of a bubble.
function appendMessageMeta(el, ts, withTicks) {
  const clock = Clock();
  const meta = document.createElement('span');
  meta.className = 'chat-msg-meta';
  const time = document.createElement('span');
  time.className = 'chat-msg-time';
  time.textContent = clock ? clock.time(ts) : '';
  // The full date is only ever a hover/long-press away.
  try { time.title = new Date(ts).toLocaleString(); } catch (e) { /* invalid date */ }
  meta.appendChild(time);
  if (withTicks) {
    const ticks = document.createElement('span');
    ticks.className = 'chat-msg-ticks sending';
    ticks.innerHTML = '<svg viewBox="0 0 16 11" aria-hidden="true"><path d="M11.1.6 4.9 8.4 1.9 5.4.5 6.8l4.4 4.4L12.5 2z"/><path d="M15.6.6 9.4 8.4l-.9-.9-1 1.3 1.9 1.9L17 2z"/></svg>';
    meta.appendChild(ticks);
  }
  el.appendChild(meta);
  return meta;
}

// Consecutive messages from the same side within a few minutes are one turn in
// the conversation, so they tuck together instead of each floating alone.
const GROUP_WINDOW_MS = 3 * 60 * 1000;
function applyGrouping(container, el, kind, ts) {
  const prev = el.previousElementSibling;
  if (!prev || !prev.classList.contains('chat-msg')) return;
  if (!prev.classList.contains(kind) || kind === 'system') return;
  const prevTs = Number(prev.dataset.ts);
  if (prevTs && ts - prevTs > GROUP_WINDOW_MS) return;
  el.classList.add('is-grouped');
}

// Returns the created element so the caller can transition its delivery state
// (WhatsApp-style: sending → sent). Uses a transform/opacity entrance animation
// that stays on the compositor for a smooth 60fps pop with no layout jank.
function addChatMessage(text, kind, meta) {
  const ts = (meta && meta.ts) || Date.now();
  if (kind !== 'system') appendDayDivider(chatMessages, ts);
  const el = document.createElement('div');
  // Sent messages get the punchy "pop" keyframe; received/system slide in.
  el.className = `chat-msg ${kind}` + (kind === 'me' ? ' chat-msg-pop' : ' chat-msg-enter');
  el.dataset.ts = String(ts);
  const bubble = document.createElement('span');
  bubble.className = 'chat-msg-text';
  bubble.textContent = text;
  el.appendChild(bubble);
  if (kind !== 'system') appendMessageMeta(el, ts, kind === 'me');
  setChatEmptyVisible(false);
  // Quote, GIF and reaction row, when the message carries them. After the ticks
  // so a GIF renders below the delivery state rather than shoving it down.
  if (meta && strangerExtras) {
    strangerExtras.decorate(el, {
      id: meta.id, mine: kind === 'me', text, replyTo: meta.replyTo, gif: meta.gif,
    });
  }
  chatMessages.appendChild(el);
  applyGrouping(chatMessages, el, kind, ts);
  if (kind !== 'me') {
    // Double rAF so the enter animation is guaranteed to run from its start frame.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => el.classList.remove('chat-msg-enter'));
    });
  }
  chatMessages.scrollTop = chatMessages.scrollHeight;
  return el;
}

function clearChat() {
  chatMessages.innerHTML = '';
  if (strangerExtras) strangerExtras.reset();
  syncChatEmpty();
  typingIndicator.classList.add('hidden');
  if (typeof setChatUnread === 'function') setChatUnread(0);
}

async function getMic() {
  if (localStream) {
    // A track can end while the stream object stays alive (device unplugged, an
    // incoming phone call, a mobile tab suspended). Reusing it sends silence for
    // the rest of the session - the classic "they can't hear me" report.
    if (localStream.getAudioTracks().some((t) => t.readyState === 'live')) return localStream;
    localStream.getTracks().forEach((t) => { try { t.stop(); } catch (_) { /* already gone */ } });
    localStream = null;
  }
  declareAudioSession();
  localStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
    video: false,
  });
  return localStream;
}

let connectWatchdog = null;      // initial "never connected" timeout
let reconnectDeadline = null;    // 30s window to recover a dropped call
let iceRestartAttempted = false;
let mediaConnected = false;      // true once we've actually received remote audio

// Poor connection / dropped peer handling: give the call up to 30s to recover
// (rules 15 & 16) before automatically moving on to the next person.
const RECONNECT_WINDOW_MS = 30000;

function clearConnectWatchdog() {
  clearTimeout(connectWatchdog);
  connectWatchdog = null;
}

// How long a match may sit on "Connecting…" before we give up and find someone
// else. Armed at match time rather than at peer-creation time: everything
// between the two - re-acquiring the mic, refreshing the TURN credentials,
// constructing the RTCPeerConnection, building the offer - can reject or simply
// never settle, and until this timer exists nothing recovers the user from that.
// It used to be armed inside createPeerConnection(), i.e. only once the risky
// part had already succeeded, so a failure there left the call screen frozen on
// "Connecting to someone in …" with no watchdog, no error and no way forward
// short of a reload.
const CONNECT_WATCHDOG_MS = 20000;

// An exception we catch never reaches the global handler, so route it to the
// same reporter by hand rather than losing it.
function reportClientError(where, err) {
  try {
    console.error('[talklive]', where, err);
    if (typeof reportError === 'function') {
      reportError(`${where}: ${(err && err.message) || err}`, err && err.stack);
    }
  } catch (_) { /* never let reporting break the call */ }
}

function armConnectWatchdog() {
  clearConnectWatchdog();
  connectWatchdog = setTimeout(() => {
    connectWatchdog = null;
    if (!mediaConnected) noteMediaFailure();
  }, CONNECT_WATCHDOG_MS);
}

function clearReconnectDeadline() {
  clearTimeout(reconnectDeadline);
  reconnectDeadline = null;
}

// Automatically move to the next available match. Used by skip, the initial
// connect watchdog, and the 30s reconnect deadline.
//
// `failed` tells the server this match never became a working call, so it keeps
// the two of us apart instead of handing us straight back to each other - which
// is what turned one dead media path into an endless cycle of 20s "Connecting…"
// screens. Read before teardownPeer(), which clears mediaConnected.
function autoNextMatch(statusKey, failed) {
  const neverConnected = failed === undefined ? !mediaConnected : !!failed;
  clearConnectWatchdog();
  clearReconnectDeadline();
  teardownPeer();
  clearChat();
  isSearching = true;
  setCallState('searching');
  setState('waiting');
  setConnection('red', 'connDisconnected');
  setStatusText(statusKey || 'statusFindingNew');
  setSubText('subHangTight');
  socket.emit('skip', neverConnected ? { failed: true } : {});
  setTimeout(() => { if (isSearching && callState === 'searching') setConnection('orange', 'connSearching'); }, 600);
}

// Kick off (or restart) the 30s recovery window. If the connection is still not
// healthy when it elapses, auto-advance to the next match.
function startReconnectWindow() {
  if (reconnectDeadline) return; // already counting down
  reconnectDeadline = setTimeout(() => {
    reconnectDeadline = null;
    if (pc && (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed')) return;
    autoNextMatch('statusReconnectFailed');
  }, RECONNECT_WINDOW_MS);
}

// ICE restart with backoff (iceRestartDelay: at once, then 2s, 4s, 8s...) and a
// bound (ICE_RESTART_MAX per call). It used to be a flat 5s throttle with no
// retry of its own: a restart whose offer was lost left ICE in 'failed', no
// further state change ever fired, and the call sat silent until the 30s
// window gave up. Now each restart schedules the next one in case it does not
// work. Both peers may call this; offer glare is resolved politely in
// handleSignal.
let lastIceRestartAt = 0;
let iceRestartCount = 0;
let iceRestartRetry = null;
function iceIsUp(peer) {
  return peer.iceConnectionState === 'connected' || peer.iceConnectionState === 'completed';
}
function attemptIceRestart(peer) {
  if (!peer || pc !== peer || iceRestartCount >= ICE_RESTART_MAX) return;
  const now = Date.now();
  if (now - lastIceRestartAt < Math.max(2000, iceRestartDelay(iceRestartCount))) return;
  lastIceRestartAt = now;
  iceRestartCount += 1;
  clearTimeout(iceRestartRetry);
  iceRestartRetry = setTimeout(() => {
    if (pc === peer && !iceIsUp(peer)) attemptIceRestart(peer);
  }, iceRestartDelay(iceRestartCount) + 500);
  peer.createOffer({ iceRestart: true })
    .then((offer) => (pc === peer ? setTunedLocalDescription(peer, offer) : null))
    .then((desc) => { if (desc && pc === peer) socket.emit('signal', { type: 'offer', sdp: desc }); })
    .catch(() => { /* the retry above, or the reconnect window, takes it from here */ });
}
// Back online (Wi-Fi to mobile data, a lift, a tunnel): retry a dropped call at
// once rather than waiting out the throttle, while the recovery window is open.
// A change of network type while the call still looks connected usually means
// the path in use is about to die (Wi-Fi gone, now on mobile data), so the
// caller re-gathers right away while signalling still works, instead of after
// ICE notices seconds later. Only one side does that unprompted (glare would
// be resolved anyway, but there is no need for two offers).
function retryDroppedCallNow(e) {
  if (!pc || callState === 'idle' || callState === 'searching') return;
  const s = pc.iceConnectionState;
  const broken = s === 'disconnected' || s === 'failed';
  const switched = !!e && e.type === 'change' && mediaConnected && amCallInitiator;
  if (!broken && !switched) return;
  lastIceRestartAt = 0;
  attemptIceRestart(pc);
}
window.addEventListener('online', retryDroppedCallNow);
// Switching between Wi-Fi and mobile data often never fires 'online' (the
// device was never offline), so listen for the network type changing too.
if (navigator.connection && typeof navigator.connection.addEventListener === 'function') {
  navigator.connection.addEventListener('change', retryDroppedCallNow);
}

// --- Loudspeaker routing -----------------------------------------------------
// A phone treats a live microphone capture as a phone call. Chrome on Android
// switches to the voice-call stream and iOS Safari puts WebKit's audio session
// into "play and record"; on both, the default output route for that mode is
// the receiver - the pinhole earpiece at the top of the handset. So a plain
// <audio> element carrying the remote track plays out of the earpiece, and the
// call is inaudible unless the phone is held against the ear, which is not what
// an audio-only chat room wants.
//
// A Web Audio graph is not a phone call. Audio that reaches
// AudioContext.destination plays on the ordinary media route - the
// loudspeaker - even while the mic is open. So the remote stream is played
// through the context that already analyses it for the orb, and the element is
// muted instead of being the thing you hear.
//
// The element stays attached rather than being torn down: Chrome only produces
// samples from createMediaStreamSource() on a WebRTC stream that is also bound
// to a media element, and it is what we fall back to the moment the graph is
// not actually running.
let speakerSink = null;          // gain node feeding the loudspeaker route
let speakerSource = null;        // the match's stream node, while it feeds that sink
let speakerRouteActive = false;  // true while the graph, not the element, is audible
let speakerRouteGivenUp = false; // this match tried the graph and it did not play

// Tell WebKit what kind of session this is instead of leaving it to infer one
// from the APIs we happen to call (iOS 17+). Declared once, before the first
// capture: flipping the type mid-session is what makes iOS lose the route
// altogether, so this never runs again once a type is set.
function declareAudioSession() {
  try {
    const session = navigator.audioSession;
    if (session && session.type === 'auto') session.type = 'play-and-record';
  } catch (_) { /* pre-iOS-17 and every non-WebKit browser: nothing to declare */ }
}

// Muting the element is only safe while the graph is genuinely running. A
// suspended context - a backgrounded tab, autoplay not yet unlocked by a tap -
// produces no sound at all, and muting against it would turn the call silent
// rather than merely quiet. Re-checked on every state change for that reason.
function syncSpeakerRoute(audioCtx) {
  speakerRouteActive = !!speakerSource && !speakerRouteGivenUp && audioCtx.state === 'running';
  if (remoteAudio) remoteAudio.muted = speakerRouteActive;
}

function routeRemoteToSpeaker(audioCtx, source) {
  try {
    // One sink per context, like the context itself: a node per match would
    // stack gain on every skip and leave the graph louder each time.
    if (!speakerSink || speakerSink.context !== audioCtx) {
      speakerSink = audioCtx.createGain();
      speakerSink.connect(audioCtx.destination);
      // A context that suspends mid-call (backgrounded tab, an incoming phone
      // call) stops playing without telling anyone, so the element has to be
      // handed the call back the moment that happens - and taken off it again
      // when the context comes back.
      audioCtx.onstatechange = () => syncSpeakerRoute(audioCtx);
    }
    // A fresh match gets a fresh verdict: whatever went wrong last time was
    // that call's problem, not a permanent one.
    speakerRouteGivenUp = false;
    speakerSource = source;
    source.connect(speakerSink);
    // Where the context can pick its own output device (Chrome 110+), ask for
    // the system default explicitly - a sink left set by an earlier call would
    // otherwise survive into this one.
    if (typeof audioCtx.setSinkId === 'function') audioCtx.setSinkId('').catch(() => {});
    syncSpeakerRoute(audioCtx);
  } catch (_) {
    // No Web Audio output available: leave the element unmuted and let the
    // earpiece have it. Quiet beats silent.
    releaseSpeakerRoute();
  }
}

// Hand the call back to the <audio> element. The graph has to be disconnected
// as well as un-muted: leaving both playing is the same voice out of the
// earpiece and the speaker a few milliseconds apart.
function releaseSpeakerRoute() {
  speakerRouteGivenUp = true;
  speakerRouteActive = false;
  if (speakerSource && speakerSink) {
    try { speakerSource.disconnect(speakerSink); } catch (_) { /* already detached */ }
  }
  speakerSource = null;
  if (remoteAudio) remoteAudio.muted = false;
}

// Playback can be refused if the tab lost its autoplay permission (a rejected
// play() is silent, not an error the user sees). Retry once on the next tap.
function playRemoteAudio() {
  if (!remoteAudio || !remoteAudio.play) return;
  // Unmuting here would double up on the loudspeaker route once it is live -
  // the same voice out of both the earpiece and the speaker.
  remoteAudio.muted = speakerRouteActive;
  const attempt = remoteAudio.play();
  if (!attempt || !attempt.catch) return;
  attempt.catch(() => {
    const retry = () => {
      document.removeEventListener('pointerdown', retry);
      // The same tap is the gesture a suspended context needs, and the graph is
      // where the loudspeaker route lives - resume it before falling back.
      if (visualizerCtx && visualizerCtx.state === 'suspended') {
        visualizerCtx.resume().then(() => syncSpeakerRoute(visualizerCtx)).catch(() => {});
      }
      if (remoteAudio.srcObject) remoteAudio.play().catch(() => {});
    };
    document.addEventListener('pointerdown', retry, { once: true });
  });
}

// A match that negotiates fine and then carries no audio means this user has no
// working network path to the other side. One is bad luck; a run of them is a
// network that needs a TURN relay to get through (see DEPLOY-TURN.md). Counting
// them tells the operator how big that population actually is, and tells the
// user why skipping forever is not helping them.
let consecutiveMediaFailures = 0;
// Two, not three: each failure costs the user a full 20s watchdog before we
// move on, and one failure really can just be the other person's network. Two
// in a row is a strong enough signal to be worth explaining after ~40s rather
// than leaving them cycling through strangers in silence.
const MEDIA_FAILURES_BEFORE_NOTICE = 2;

function noteMediaFailure() {
  gaEvent('call_failed');
  consecutiveMediaFailures += 1;
  trackGrowthEvent('call_media_failed');
  if (consecutiveMediaFailures === MEDIA_FAILURES_BEFORE_NOTICE) {
    // Say it once per run of failures, not on every subsequent match.
    showError(t('errNetworkBlocksCalls'));
    trackGrowthEvent('call_media_blocked_notice');
  }
  autoNextMatch('statusFindingNew');
}

// --- Real media confirmation -------------------------------------------------
// The only trustworthy proof that a call works is inbound audio bytes actually
// arriving. Everything the UI calls "connected" hangs off this.
let mediaFlowInterval = null;
let mediaFlowStartedAt = 0;
let lastInboundBytes = 0;
let sawInboundReport = false;

function stopMediaFlowWatch() {
  clearInterval(mediaFlowInterval);
  mediaFlowInterval = null;
}

function confirmMediaFlowing() {
  if (mediaConnected) return;
  mediaConnected = true;
  gaEvent('call_connected');
  // A working call disproves the "your network blocks calls" notice, so retract
  // it rather than leaving a stale warning over a live conversation.
  if (consecutiveMediaFailures >= MEDIA_FAILURES_BEFORE_NOTICE) clearError();
  consecutiveMediaFailures = 0;
  trackGrowthEvent('call_media_ok');
  fvTrack('matched');
  stopMediaFlowWatch();
  revealPartner();
  setState('connected');
  setCallState('connected');
  setStatusText('statusConnected');
  setSubTextFading('subSayHi');
  setConnection('green', 'connConnected');
  clearConnectWatchdog();
  clearReconnectDeadline();
  startQualityMonitor();
}

function watchMediaFlow(peer) {
  stopMediaFlowWatch();
  mediaFlowStartedAt = Date.now();
  lastInboundBytes = 0;
  sawInboundReport = false;
  mediaFlowInterval = setInterval(async () => {
    if (pc !== peer) return stopMediaFlowWatch();
    if (mediaConnected) return stopMediaFlowWatch();
    let stats;
    try {
      stats = await peer.getStats();
    } catch (e) {
      return; // transient; the connect watchdog still guards the call
    }
    if (pc !== peer || mediaConnected) return stopMediaFlowWatch();

    let bytes = null;
    stats.forEach((r) => {
      if (r.type === 'inbound-rtp' && (r.kind === 'audio' || r.mediaType === 'audio')) {
        bytes = Math.max(bytes || 0, r.bytesReceived || 0);
      }
    });
    if (bytes !== null) sawInboundReport = true;
    if (bytes !== null && bytes > 0 && bytes > lastInboundBytes) return confirmMediaFlowing();
    if (bytes !== null) lastInboundBytes = bytes;

    const iceUp = peer.iceConnectionState === 'connected' || peer.iceConnectionState === 'completed';
    const elapsed = Date.now() - mediaFlowStartedAt;
    // Fallback for browsers that never expose inbound-rtp audio stats: once ICE
    // is up and has stayed up, take that as connected rather than hanging.
    if (iceUp && !sawInboundReport && elapsed > 5000) return confirmMediaFlowing();
    // ICE agreed a path but nothing is arriving on it - a stale/half-open relay
    // pair. Re-gather instead of waiting out the watchdog in silence.
    if (iceUp && sawInboundReport && elapsed > 8000) attemptIceRestart(peer);
  }, 500);
}

// One audio m-line, so everything rides one transport: 'max-bundle' and
// 'require' skip gathering for (and checking) a second RTCP or media
// transport that will never be used. A pool of one starts gathering when the
// peer is built rather than when the offer is set, which on a TURN-heavy
// network is the slowest step of connecting.
const PEER_TRANSPORT = { bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require', iceCandidatePoolSize: 1 };

// Our description with Opus tuned (tuneOpusSdp). A browser that refuses the
// edited SDP gets its own back, unedited: a default-quality call beats none.
async function setTunedLocalDescription(peer, desc) {
  const tuned = { type: desc.type, sdp: tuneOpusSdp(desc.sdp) };
  try {
    await peer.setLocalDescription(tuned);
    return tuned;
  } catch (e) {
    await peer.setLocalDescription(desc);
    return desc;
  }
}

// Cap what we send (and mark it as the most important traffic on the device)
// whatever the other side's SDP asked for. Encodings only exist once
// negotiation has run, so this is applied when ICE connects and again on every
// adaptive step.
function applyAudioSendParams(peer, maxBitrate) {
  if (!peer || !peer.getSenders) return;
  peer.getSenders().forEach((sender) => {
    if (!sender.track || sender.track.kind !== 'audio' || !sender.getParameters) return;
    try {
      const p = sender.getParameters();
      if (!p.encodings || !p.encodings.length) return;
      p.encodings.forEach((enc) => {
        enc.maxBitrate = maxBitrate;
        enc.priority = 'high';
        enc.networkPriority = 'high';
      });
      sender.setParameters(p).catch(() => { /* older browsers: the SDP cap still applies */ });
    } catch (_) { /* never break a call over a bitrate */ }
  });
}

function createPeerConnection(isInitiator) {
  // ICE_TRANSPORT_POLICY is 'relay' only when the server published a real TURN
  // relay (relay-only hides both peers' IPs); otherwise 'all', so host/STUN
  // candidates can still form a working path instead of none at all.
  // Last line of defence behind sanitiseIceServers(): if the constructor still
  // rejects the list, fall back to bare STUN instead of throwing out of the
  // whole call setup. A STUN-only call fails for some networks; a thrown
  // constructor failed for everyone, silently.
  let peer;
  // Fail closed: never expose IPs when relay-only.
  if (ICE_TRANSPORT_POLICY === 'relay' && !iceListHasRelay(ICE_SERVERS)) throw new Error('no relay');
  try {
    peer = new RTCPeerConnection(Object.assign({
      iceServers: ICE_SERVERS,
      iceTransportPolicy: ICE_TRANSPORT_POLICY,
    }, PEER_TRANSPORT));
  } catch (e) {
    if (ICE_TRANSPORT_POLICY === 'relay') throw e;
    peer = new RTCPeerConnection(Object.assign({
      iceServers: [{ urls: FALLBACK_STUN_URLS.slice() }],
      iceTransportPolicy: 'all',
    }, PEER_TRANSPORT));
  }
  // A brand-new peer has no remote description yet, so start a fresh candidate
  // buffer (see handleSignal). Never carry candidates across connections.
  pendingCandidates = [];

  // startCall() guarantees a stream, but a teardown (ban, maintenance, an
  // abandoned call-back) can null it out between the match and this call. A
  // peer with no tracks is still better than a TypeError that kills the whole
  // handler and leaves the UI stuck on "connecting".
  if (localStream) {
    localStream.getTracks().forEach((track) => peer.addTrack(track, localStream));
  } else {
    // No mic: still negotiate an audio m-line. Without one the offer carries no
    // media at all and the call is silent in BOTH directions; with it we can at
    // least hear the other side.
    try { peer.addTransceiver('audio', { direction: 'recvonly' }); } catch (e) { /* older browsers */ }
  }
  // Force every audio transceiver that has a local track to send+receive.
  // Without this, a race where a track is briefly absent can leave a "recvonly"
  // transceiver, which silently produces one-way audio.
  peer.getTransceivers().forEach((tr) => {
    if (!tr.sender || !tr.sender.track) return;
    try { tr.direction = 'sendrecv'; } catch (e) { /* direction is read-only pre-negotiation on old builds */ }
  });

  peer.onicecandidate = (event) => {
    if (event.candidate) {
      socket.emit('signal', { type: 'ice-candidate', candidate: event.candidate });
    }
  };

  peer.ontrack = (event) => {
    // ontrack fires as soon as the remote SDP is applied - long before ICE has
    // agreed a candidate pair and any audio actually flows. Treating it as
    // "connected" was what left calls sitting on a green indicator in silence,
    // with the connect watchdog cancelled so they never even moved on. Attach
    // the stream here, but wait for real inbound audio before saying connected.
    remoteAudio.srcObject = event.streams[0];
    playRemoteAudio();
    monitorRemoteAudio(event.streams[0]);
    watchMediaFlow(peer);
  };

  // If a call never fully connects (common with flaky TURN relays across distant
  // networks), move on to a new match instead of stalling silently. The timer is
  // already running from match time; restart it here so the peer gets the full
  // window rather than whatever the mic/TURN setup left of it.
  clearReconnectDeadline();
  iceRestartAttempted = false;
  mediaConnected = false;
  // The 5s ICE-restart throttle is per-call, not global. Left carrying over, a
  // restart late in one call silently suppressed the first restart of the next
  // one - so a brand-new call that stalled had to wait out the full watchdog
  // instead of re-gathering straight away.
  lastIceRestartAt = 0;
  iceRestartCount = 0;
  clearTimeout(iceRestartRetry);
  armConnectWatchdog();

  peer.oniceconnectionstatechange = () => {
    // Only the live call may drive the call UI. A connection we have already
    // moved on from - or one whose events land after the user hung up and
    // started searching again - must not repaint the search screen as
    // "reconnecting" or arm a recovery window for a call that is over.
    if (pc !== peer || callState === 'idle' || callState === 'searching') return;
    const iceState = peer.iceConnectionState;
    if (iceState === 'connected' || iceState === 'completed') {
      clearReconnectDeadline();
      iceRestartAttempted = false;
      iceRestartCount = 0;
      clearTimeout(iceRestartRetry);
      applyAudioSendParams(peer, audioBitrateState.bitrate);
      // A live transport is not yet a working call: keep the connect watchdog
      // armed until watchMediaFlow() sees audio actually arriving. Restarting
      // the watcher also covers a recovery where ontrack never fires again.
      if (mediaConnected) setConnection('green', 'connConnected');
      else if (!mediaFlowInterval) watchMediaFlow(peer);
    } else if (iceState === 'checking') {
      if (!mediaConnected) setConnection('orange', 'connConnecting');
    } else if (iceState === 'disconnected' || iceState === 'failed') {
      // Peer degraded or (temporarily) went away - try to recover for 30s.
      setConnection('orange', 'connReconnecting');
      if (mediaConnected) setStatusText('statusReconnecting');
      startReconnectWindow();
      // The initiator (impolite peer) restarts immediately. The answerer only
      // restarts if it's still broken a few seconds later - this covers the case
      // where the initiator's own network dropped and its restart never sent,
      // while glare between the two restarts is handled politely in handleSignal.
      if (isInitiator) {
        attemptIceRestart(peer);
      } else {
        setTimeout(() => {
          if (pc === peer && (peer.iceConnectionState === 'disconnected' || peer.iceConnectionState === 'failed')) {
            attemptIceRestart(peer);
          }
        }, 3000);
      }
    } else if (iceState === 'closed') {
      setConnection('red', 'connDisconnected');
      clearConnectWatchdog();
    }
  };

  return peer;
}

let visualizerCtx = null;
let visualizerSource = null;

// --- Auto-connect -----------------------------------------------------------
// A mode, not a preference buried in a drawer: it is what turns one call into
// an evening. It sits under the three round buttons as a plain switch, wired
// straight to the checkbox the rest of the app already reads and writes, so
// there is still exactly one source of truth.
if (autoCallCheckbox) {
  autoCallCheckbox.addEventListener('change', () => {
    vibrate(10);
    showToast(t(autoCallCheckbox.checked ? 'autoConnectOnToast' : 'autoConnectOffToast'), autoCallCheckbox.checked ? 'success' : 'neutral');
  });
}

// --- The call screen's live waveform ---------------------------------------
// A voice call with a silent screen and a dead call look exactly the same.
// These bars are the proof that something is coming down the wire, and they
// are driven by the analyser monitorRemoteAudio already runs on the remote
// stream - so they cost one more read of numbers computed anyway, and they
// stop the moment that analyser does.
const callWaveEl = document.getElementById('callWave');
const CALL_WAVE_BARS = 28;
let callWaveBars = [];

function buildCallWave() {
  if (!callWaveEl || callWaveBars.length) return;
  const frag = document.createDocumentFragment();
  for (let i = 0; i < CALL_WAVE_BARS; i++) {
    const bar = document.createElement('span');
    bar.className = 'tl-call-wave-bar';
    frag.appendChild(bar);
    callWaveBars.push(bar);
  }
  callWaveEl.appendChild(frag);
}

function drawCallWave(data) {
  if (!callWaveEl || callWaveEl.classList.contains('hidden')) return;
  buildCallWave();
  // The spectrum is bass-heavy, so the bars sample the lower half of it and
  // mirror around the middle - a symmetric shape reads as a voice, a
  // left-loaded one reads as a bar chart.
  const half = Math.ceil(CALL_WAVE_BARS / 2);
  for (let i = 0; i < half; i++) {
    const bin = Math.floor((i / half) * (data.length * 0.55));
    const v = Math.min(1, (data[bin] || 0) / 190);
    const h = Math.round(8 + v * 92);
    if (callWaveBars[half - 1 - i]) callWaveBars[half - 1 - i].style.height = h + '%';
    if (callWaveBars[half + i]) callWaveBars[half + i].style.height = h + '%';
  }
}

function resetCallWave() {
  callWaveBars.forEach((bar) => { bar.style.height = '8%'; });
}

function showCallWave(on) {
  if (!callWaveEl) return;
  buildCallWave();
  callWaveEl.classList.toggle('hidden', !on);
  if (!on) resetCallWave();
}

// --- More ------------------------------------------------------------------
// Report, reactions and auto-call are all things you decide about, not things
// you reach for mid-sentence, so they sit one tap away where an accidental
// tap cannot reach them.
const callMoreBtn = document.getElementById('callMoreBtn');
const callMoreSheet = document.getElementById('callMoreSheet');

function setCallMoreOpen(open) {
  if (!callMoreSheet || !callMoreBtn) return;
  callMoreSheet.classList.toggle('hidden', !open);
  callMoreBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  callMoreBtn.classList.toggle('is-open', open);
  // On a phone the call screen already fills the viewport, so the sheet opens
  // below the fold: the button said "expanded" and nothing appeared to happen.
  // It brings itself into view instead, clearing the tab bar via the
  // scroll-margin set on it in ui.css.
  if (!open || !callMoreSheet.scrollIntoView) return;
  const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  requestAnimationFrame(() => {
    callMoreSheet.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
  });
}

if (callMoreBtn) {
  callMoreBtn.addEventListener('click', () => {
    setCallMoreOpen(callMoreSheet.classList.contains('hidden'));
  });
}

function monitorRemoteAudio(stream) {
  clearInterval(speakingCheckInterval);
  try {
    // One context for the whole session. Browsers cap concurrent AudioContexts
    // (~6 in Chrome), and creating a fresh one per match used to hit that cap
    // after a handful of skips, which broke audio handling from then on.
    if (!visualizerCtx || visualizerCtx.state === 'closed') {
      visualizerCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    const audioCtx = visualizerCtx;
    // resume() settles a tick later, and the loudspeaker route may not be muted
    // into the element until it has - so re-sync once it lands rather than
    // reading a state that is still 'suspended'.
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().then(() => syncSpeakerRoute(audioCtx)).catch(() => {});
    }
    // Release the previous match's graph so nodes don't pile up on the shared context.
    if (visualizerSource) {
      try { visualizerSource.disconnect(); } catch (_) { /* already detached */ }
      visualizerSource = null;
    }
    const source = audioCtx.createMediaStreamSource(stream);
    visualizerSource = source;
    // Play the remote voice out of the loudspeaker, not the earpiece.
    routeRemoteToSpeaker(audioCtx, source);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    // Guards the loudspeaker route below - see the check inside the tick.
    let graphEverHeard = false;
    let mutedTicks = 0;

    speakingCheckInterval = setInterval(() => {
      analyser.getByteFrequencyData(data);
      const avg = data.reduce((a, b) => a + b, 0) / data.length;
      const level = Math.min(1, avg / 90); // 0..1 normalized volume

      // Muting the element hands the whole call to the Web Audio graph, so a
      // browser that hands us a live-looking but sample-less source would make
      // the call completely silent. watchMediaFlow() already knows when RTP
      // audio is genuinely arriving; if it is, and the graph has still not seen
      // a single non-zero sample after five seconds, the graph is not playing
      // this call. Give it back to the element - the earpiece is a worse route,
      // not a dead one.
      if (avg > 0) graphEverHeard = true;
      if (speakerRouteActive && mediaConnected && !graphEverHeard) {
        if (++mutedTicks > 50) releaseSpeakerRoute();
      } else {
        mutedTicks = 0;
      }

      orb.classList.toggle('speaking', avg > 12);
      // The bars read the same spectrum the rings do - no second analyser,
      // no second timer, just one more use of numbers already computed.
      drawCallWave(data);

      // Drive the background rings from live audio amplitude, not a fixed loop.
      orbRings.forEach((ring, i) => {
        const scale = 1 + level * (0.5 + i * 0.25);
        ring.style.transform = `scale(${scale})`;
        ring.style.opacity = String(Math.max(0.15, 0.7 - level * 0.1 - i * 0.15) * (0.4 + level));
        ring.style.borderColor = level > 0.15
          ? 'rgba(0, 212, 255, 0.6)'
          : 'rgba(108, 92, 231, 0.35)';
      });

    }, 100);
  } catch (e) {
    // AudioContext may be unavailable; non-critical. The element is then the
    // only thing that can make sound, so make sure it is not left muted.
    releaseSpeakerRoute();
  }
}

// Bumped for every match and every teardown. startCall() awaits the mic and the
// TURN list, and either await can outlive the match that started it (a mic
// permission prompt nobody answers, a hung fetch). Without this check the late
// continuation would build a peer connection for a call the user has already
// been moved on from, quietly hijacking the next match's `pc`.
let callGeneration = 0;

async function startCall(initiator, generation) {
  const stale = () => generation !== undefined && generation !== callGeneration;
  // Re-acquire the mic if a teardown released it (or its track died) while we
  // were being matched, so the call starts with audio instead of silence.
  try { await getMic(); } catch (_) { /* fall through: peer negotiates recvonly */ }
  if (stale()) return;
  // Never build a peer before the server's TURN list has landed - the static
  // fallback is STUN-only and cannot cross a symmetric NAT. Also refreshes the
  // list if its TURN credentials are close to expiring.
  try { await refreshIceConfigIfStale(); } catch (_) { /* fallback list stands */ }
  if (stale()) return;
  pc = createPeerConnection(initiator);
  try { if (window.Moderation) window.Moderation.start(localStream, socket); } catch (_) { /* never break the call */ }
  try { startVoiceCheck(); } catch (_) { /* never break the call */ }
  if (initiator) {
    const peer = pc;
    const offer = await peer.createOffer();
    if (stale() || pc !== peer) return;
    const desc = await setTunedLocalDescription(peer, offer);
    if (stale() || pc !== peer) return;
    socket.emit('signal', { type: 'offer', sdp: desc });
  }
  await flushPendingSignals();
}

// Signals that arrived before this side finished building its peer connection.
// The other peer starts offering the moment the server matches us, which can be
// before our getUserMedia / ICE-config await resolves; dropping that offer left
// the call negotiating forever with no audio.
let pendingSignals = [];

async function flushPendingSignals() {
  const queued = pendingSignals;
  pendingSignals = [];
  for (const data of queued) await handleSignal(data);
}

// ICE candidates that arrived before the remote description was set. Adding a
// candidate with no remote description throws and the candidate is lost - the
// classic cause of one-way audio across high-latency (international) links,
// where trickled candidates routinely race ahead of the offer/answer SDP. We
// buffer them and flush once the remote description lands.
let pendingCandidates = [];

async function flushPendingCandidates() {
  if (!pc || !pc.remoteDescription) return;
  const queued = pendingCandidates;
  pendingCandidates = [];
  for (const cand of queued) {
    try {
      await pc.addIceCandidate(new RTCIceCandidate(cand));
    } catch (e) {
      // ignore individual bad/stale candidates
    }
  }
}

// The pairing this call belongs to ('matched' pairId). The server stamps every
// relayed signal with it as `pid`; one from a call already left is dropped.
// Either side missing (an older server) means no check, as before.
let currentPairId = null;

async function handleSignal(data) {
  if (data && data.pid && currentPairId && data.pid !== currentPairId) return;
  if (!pc) {
    // Only buffer while a match is actually being set up (currentPartner is set
    // by 'matched' and cleared by teardownPeer), so a straggler from the last
    // call can never be replayed into the next one.
    if (data && currentPartner && pendingSignals.length < 64) pendingSignals.push(data);
    return;
  }
  // Held for the whole exchange: the awaits below can outlive this call (a
  // skip, a new match), and reading the global `pc` after them answered the
  // OLD partner's offer on the NEW call's connection.
  const peer = pc;
  const live = () => pc === peer;
  try {
    if (data.type === 'offer') {
      // Glare: an offer arrived while we have our own outstanding offer (both
      // sides fired an ICE restart). The impolite peer (call initiator) keeps
      // its own offer and ignores theirs; the polite peer rolls back and accepts.
      if (peer.signalingState !== 'stable') {
        if (amCallInitiator) return;
        try {
          await Promise.all([
            peer.setLocalDescription({ type: 'rollback' }),
            peer.setRemoteDescription(new RTCSessionDescription(data.sdp)),
          ]);
        } catch (e) {
          await peer.setRemoteDescription(new RTCSessionDescription(data.sdp));
        }
      } else {
        await peer.setRemoteDescription(new RTCSessionDescription(data.sdp));
      }
      if (!live()) return;
      await flushPendingCandidates();
      const answer = await peer.createAnswer();
      if (!live()) return;
      const desc = await setTunedLocalDescription(peer, answer);
      if (!live()) return;
      socket.emit('signal', { type: 'answer', sdp: desc });
    } else if (data.type === 'answer') {
      // Ignore a stray/duplicate answer that arrives when we're not expecting
      // one (e.g. after an ICE-restart glare) - applying it would throw.
      if (peer.signalingState !== 'have-local-offer') return;
      await peer.setRemoteDescription(new RTCSessionDescription(data.sdp));
      if (live()) await flushPendingCandidates();
    } else if (data.type === 'ice-candidate') {
      if (!data.candidate) return;
      if (peer.remoteDescription && peer.remoteDescription.type) {
        await peer.addIceCandidate(new RTCIceCandidate(data.candidate));
      } else {
        pendingCandidates.push(data.candidate);
      }
    }
  } catch (e) {
    // A single failed signal step shouldn't kill the call; the connect
    // watchdog / 30s reconnect window will recover or advance if needed.
  }
}

function teardownPeer() {
  try { if (window.Moderation) window.Moderation.stop(); } catch (_) { /* never break teardown */ }
  try { stopVoiceCheck(); } catch (_) { /* never break teardown */ }
  recordCallHistory();
  // Invalidate any startCall() still sitting on an await for this call, so it
  // cannot finish building a peer after the call it belongs to is gone.
  callGeneration += 1;
  currentPartner = null;
  currentPairId = null;
  if (typeof hideSilenceWarning === 'function') hideSilenceWarning();
  clearTimeout(iceRestartRetry);
  clearConnectWatchdog();
  clearReconnectDeadline();
  pendingCandidates = [];
  pendingSignals = [];
  mediaConnected = false;
  stopMediaFlowWatch();
  clearInterval(speakingCheckInterval);
  orb.classList.remove('speaking');
  orb.classList.remove('muted-remote');
  orbRings.forEach((ring) => {
    ring.style.transform = '';
    ring.style.opacity = '';
    ring.style.borderColor = '';
  });
  if (pc) {
    // Detach every handler, not just two of them. close() itself fires no
    // events, so this is not what caused a stale indicator - but each handler
    // is a closure over this connection (and, via `peer`, its transceivers and
    // stats), so leaving four of them attached kept the whole closed
    // RTCPeerConnection reachable from the DOM-adjacent event machinery for as
    // long as the object lived. Over a long session of skipping, that is one
    // retained peer connection per stranger.
    pc.onicecandidate = null;
    pc.ontrack = null;
    pc.oniceconnectionstatechange = null;
    pc.onconnectionstatechange = null;
    pc.onicegatheringstatechange = null;
    pc.onsignalingstatechange = null;
    pc.onnegotiationneeded = null;
    pc.close();
    pc = null;
  }
  remoteAudio.srcObject = null;
  // The next match re-routes from scratch; leaving the mute flag set would hand
  // it a muted element if the graph fails that time.
  releaseSpeakerRoute();
  partnerCard.classList.add('hidden');
  stopPartnerClock();
  sharedInterestNote.classList.add('hidden');
  reactionBar.classList.add('hidden');
  stopQualityMonitor();
  stopCallTimer();
}

// Full reset back to the Tap-to-Talk landing (used after a ban / abandoned
// callback, and whenever the user has no live call to return to).
function resetUI() {
  if (typeof showPresence === 'function') showPresence(null);
  teardownPeer();
  hidePeerGone();
  isSearching = false;
  clearHangupConfirm();
  setCallState('idle');
  setState('idle');
  setStatusText('statusIdle');
  setSubText('subIdle');
  // Back to the Tap-to-Talk landing URL, without adding a history entry.
  if (location.pathname === '/call' || location.pathname === '/chat') {
    history.replaceState(history.state, '', '/');
  }
  callPanel.classList.add('hidden');
  setupPanel.classList.remove('hidden');
  // Back on the landing screen, so the header's Log In / Sign Up returns.
  renderHeaderAuthVisibility();
  stageEl.classList.remove('call-live');
  startBtn.disabled = false;
  syncNavCurrent();
  startBtn.classList.remove('is-connecting');
  closeChatPanel();
  clearChat();
  hideConnection();
  // Game + chat need a live partner; the rest of the toolbar (settings,
  // history, friends, filters) stays available on every screen.
  chatToggleBtn.classList.add('hidden');
  gameBtn.classList.add('hidden');
  if (typeof resetGame === 'function') resetGame();
}

// Return the single button to green "Call" (idle) on the persistent call screen.
// Used both after a manual hang-up and when the other side ends the call.
function goIdleOnCallScreen(statusKey) {
  isSearching = false;
  endedNoticeUntil = 0;
  teardownPeer();
  clearChat();
  closeChatPanel();
  clearHangupConfirm();
  if (typeof resetGame === 'function') resetGame();
  setCallState('idle');
  setState('idle');
  hideConnection();
  setStatusText(statusKey || 'statusReadyToTalk');
  // The default headline already says "tap Call"; repeating it underneath
  // read as a glitch. Keep the hint for the other headlines ("You hung up").
  setSubText(statusKey ? 'subTapCall' : null);
}

function registerProfile() {
  updateFiltersBadge();
  registerClient({
    clientId: getClientId(),
    identityToken: getIdentityToken(),
    gender: genderGroup.dataset.value,
    ageGroup: ageGroupEl.dataset.value,
    prefGender: appliedFilters.prefGender,
    prefVoiceChecked: !!appliedFilters.prefVoiceChecked,
    includeCountries: appliedFilters.includeCountries,
    excludeCountries: appliedFilters.excludeCountries,
    interests: appliedFilters.interests,
    prefLang: appliedFilters.prefLang || undefined,
    nickname: accountNickname || tempUsername || undefined,
    avatar: myAvatar || undefined,
    animal: myAnimal || (characterAvatarId(myAvatar) ? myAvatar : undefined),
    hideStatus: !statusVisible,
    acceptCalls: acceptCallsEnabled,
    // Signed in: the account's permanent friend ID arrives with the resume.
    signedIn: !!sessionToken,
    acq: acqTag || undefined,
  });
}

// Move from the Tap-to-Talk landing to the call screen and reveal the toolbar
// + big chat button. Safe to call repeatedly (e.g. on each new match).
function enterCallUI() {
  closeChatPanel();
  // Reflect the live screen as its own URL without adding a history entry, so
  // the existing back-button guard stack is untouched.
  if (location.pathname !== '/call') {
    history.replaceState(history.state, '', '/call');
  }
  setupPanel.classList.add('hidden');
  callPanel.classList.remove('hidden');
  mountCallPosts();
  stageEl.classList.add('call-live');
  chatToggleBtn.classList.remove('hidden');
  syncNavCurrent();
  appSettingsBtn.classList.remove('hidden');
  historyBtn.classList.remove('hidden');
  friendsBtn.classList.remove('hidden');
  filtersBtn.classList.remove('hidden');
  gameBtn.classList.remove('hidden');
  // Auth is the one header control the call screen drops.
  renderHeaderAuthVisibility();
}

let beginInFlight = false;
const MIC_EXPLAINED_KEY = 'talklive_mic_explained';
async function micAlreadyGranted() {
  try {
    const status = await navigator.permissions.query({ name: 'microphone' });
    return status.state === 'granted';
  } catch (_) { return false; } // Firefox/Safari may not know the name
}
// In-app browsers and some locked-down webviews ship without WebRTC, and the
// call then died inside createPeerConnection with no message to the user.
function webrtcSupported() {
  return typeof window.RTCPeerConnection === 'function'
    && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
}
async function begin() {
  if (beginInFlight) return;
  clearError();
  if (!webrtcSupported()) { showError(t('errNoWebRTC')); return; }
  beginInFlight = true;
  startBtn.disabled = true;
  // One-time explainer before the browser's mic prompt so the permission
  // request doesn't come out of nowhere (biggest drop-off point on first use).
  // Skipped when the browser already granted the mic - there is no prompt
  // coming to explain.
  if (!localStream && !localStorage.getItem(MIC_EXPLAINED_KEY) && !(await micAlreadyGranted())) {
    const proceed = await showConfirm({
      title: 'micPromptTitle', text: 'micPromptBody',
      okKey: 'micPromptOk', okClass: 'btn-primary',
    });
    if (!proceed) {
      fvTrack('explainer_cancel');
      beginInFlight = false;
      startBtn.disabled = false;
      startBtn.classList.remove('is-connecting');
      setButtonMode('call');
      return;
    }
    localStorage.setItem(MIC_EXPLAINED_KEY, 'yes');
  }
  try {
    await getMic();
  } catch (e) {
    trackGrowthEvent('call_mic_denied');
    fvTrack('mic_denied');
    beginInFlight = false;
    startBtn.disabled = false;
    startBtn.classList.remove('is-connecting');
    setButtonMode('call');
    const fallback = { textChatFallback: true };
    if (e.name === 'NotAllowedError' || e.name === 'SecurityError') {
      showError(t('errMicBlocked'), fallback);
    } else if (e.name === 'NotFoundError') {
      showError(t('errNoMic'), fallback);
    } else if (e.name === 'NotReadableError') {
      showError(t('errMicBusy'), fallback);
    } else {
      showError(t('errMicRequired'), fallback);
    }
    return;
  }
  beginInFlight = false;

  registerProfile();

  isSearching = true;
  enterCallUI();
  setCallState('searching');
  setState('waiting');
  setConnection('orange', 'connSearching');
  setStatusText('statusSearching');
  setSubText('subHangTight');

  emitFindPartner();
}

const ageConsentModal = document.getElementById('ageConsentModal');
const ageAgreeBtn = document.getElementById('ageAgreeBtn');
const closeAgeConsentBtn = document.getElementById('closeAgeConsentBtn');
const CONSENT_KEY = 'talklive_age_consent';

// --- The animal gate -------------------------------------------------------
// Nobody goes into a call faceless. The animal is the only thing the person
// on the other end sees before anyone has said a word, and it was optional -
// so most calls opened with two blanks looking at each other. Asked once,
// answered in one tap, and the tap goes straight on into whatever was being
// started. Whoever connects sees it, because it is the same choice the
// profile avatar is made of.
// Runs `next` once there is a face. Nobody is stopped to choose one before their
// first call: they get one at random and can change it from Home or mid-call.
function requireAnimal(next) {
  if (!myAvatar && Animals) setMyAnimal(Animals.random());
  next();
  return false;
}

// Start a call from the big button - gated by the one-time age/terms consent,
// then the animal, then mic permission handled in begin().
function startCallFlow() {
  playTapSound();
  clearError();
  trackGrowthEvent('call_start_intent');
  fvTrack('start');
  if (localStorage.getItem(CONSENT_KEY) === 'yes') {
    requireAnimal(begin);
  } else {
    openModal(ageConsentModal);
  }
}

// --- Landing "Tap to Talk" feedback: ripple + press + connecting spinner so
// the user gets instant confirmation and can't fire off repeated taps. ---
function spawnRipple(el, ev) {
  const rect = el.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height);
  const x = (ev && ev.clientX != null ? ev.clientX : rect.left + rect.width / 2) - rect.left;
  const y = (ev && ev.clientY != null ? ev.clientY : rect.top + rect.height / 2) - rect.top;
  const ripple = document.createElement('span');
  ripple.className = 'tap-ripple';
  ripple.style.width = ripple.style.height = size + 'px';
  ripple.style.left = (x - size / 2) + 'px';
  ripple.style.top = (y - size / 2) + 'px';
  el.appendChild(ripple);
  setTimeout(() => ripple.remove(), 650);
}

// --- Press feedback on the two landing cards. -----------------------------
// The CSS press (see .tl-action.is-pressed in ui.css) is driven from here
// rather than left to :active, because :active is the one state touch
// browsers will not commit to: iOS Safari holds it back until it has decided
// the touch is a tap and not the start of a scroll, which is precisely the
// ~100ms the feedback exists to fill. pointerdown fires immediately.
//
// The class is removed on pointerup/cancel/leave and on blur, so a press that
// turns into a scroll, a drag off the card, or a tab switch mid-touch cannot
// strand the card in its pressed state.
(function wireActionPress() {
  const cards = [startBtn, startChatBtn].filter(Boolean);
  if (!cards.length) return;

  const release = (card) => card.classList.remove('is-pressed');

  cards.forEach((card) => {
    card.addEventListener('pointerdown', (ev) => {
      // Primary button only - a right-click or a two-finger touch is not a tap.
      if (ev.button != null && ev.button !== 0) return;
      if (card.disabled || card.classList.contains('is-connecting')) return;
      card.classList.add('is-pressed');
      spawnRipple(card, ev);
    });
    ['pointerup', 'pointercancel', 'pointerleave', 'blur'].forEach((type) => {
      card.addEventListener(type, () => release(card));
    });
    // Keyboard activation gets the same press, briefly, so Enter and Space on
    // a focused card look like what a tap looks like.
    card.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      if (card.classList.contains('is-connecting')) return;
      card.classList.add('is-pressed');
    });
    card.addEventListener('keyup', () => release(card));
  });
})();

// The Tap-to-Talk landing card: same flow as the green Call button, guarded
// against double taps. The ripple and press already fired on pointerdown.
startBtn.addEventListener('click', () => {
  if (startBtn.disabled || startBtn.classList.contains('is-connecting')) return;
  startBtn.classList.remove('is-pressed');
  startBtn.classList.add('is-connecting');
  startCallFlow();
});

ageAgreeBtn.addEventListener('click', () => {
  localStorage.setItem(CONSENT_KEY, 'yes');
  closeModal(ageConsentModal);
  requireAnimal(() => {
    if (pendingInviteToken) joinVoiceInvite();
    else begin();
  });
});

// Backing out of the consent gate. Nothing is stored, so the gate is still a
// gate next time - but the button that opened it has to come back to life.
// It was put into its connecting state on the tap that opened the modal, and
// that state is also what guards against double taps, so leaving it set made
// "Tap to Talk" permanently inert until the page was reloaded.
function dismissAgeConsent() {
  closeModal(ageConsentModal);
  startBtn.disabled = false;
  startBtn.classList.remove('is-connecting');
}

closeAgeConsentBtn.addEventListener('click', dismissAgeConsent);
ageConsentModal.addEventListener('click', (e) => {
  if (e.target === ageConsentModal) dismissAgeConsent();
});

// Accepting a voice-call invite from /chat: same consent + mic setup as a
// normal call, but instead of joining the random-match queue we hand the
// invite token to the server, which pairs us with whoever holds the other
// half the moment they arrive too.
let joinInviteInFlight = false;
async function joinVoiceInvite() {
  if (joinInviteInFlight || !pendingInviteToken) return;
  clearError();
  if (!webrtcSupported()) { showError(t('errNoWebRTC')); return; }
  joinInviteInFlight = true;
  try {
    await getMic();
  } catch (e) {
    joinInviteInFlight = false;
    if (e.name === 'NotAllowedError' || e.name === 'SecurityError') showError(t('errMicBlocked'));
    else if (e.name === 'NotFoundError') showError(t('errNoMic'));
    else if (e.name === 'NotReadableError') showError(t('errMicBusy'));
    else showError(t('errMicRequired'));
    return;
  }
  joinInviteInFlight = false;

  registerProfile();
  isSearching = true;
  enterCallUI();
  setCallState('searching');
  setState('waiting');
  setConnection('orange', 'connConnecting');
  setStatusText('statusConnecting');
  setSubText(null);

  socket.emit('voice-invite-join', { token: pendingInviteToken });
}

// Kick off the invite flow as soon as we can - same one-time age gate as any
// other call, otherwise straight in (a mic prompt on load needs no fresh
// user gesture, unlike autoplay).
if (pendingInviteToken) {
  if (localStorage.getItem(CONSENT_KEY) === 'yes') {
    requireAnimal(joinVoiceInvite);
  } else {
    openModal(ageConsentModal);
  }
}

// Keep searching for a new person (used after a hang-up when auto-call is on).
// The old call has to be torn down before the new search starts. Leaving it up
// left the ex-partner's card, running timer and reaction bar on screen, and its
// still-attached ICE handler then saw the peer go away a moment later and
// painted "Connection dropped - reconnecting…" (plus a pointless 30s recovery
// window and ICE restart) over a search that was already under way.
function findNextPerson(statusKey) {
  clearError();
  endedNoticeUntil = 0;
  teardownPeer();
  clearChat();
  closeChatPanel();
  clearHangupConfirm();
  if (typeof resetGame === 'function') resetGame();
  isSearching = true;
  setCallState('searching');
  setState('waiting');
  setConnection('orange', 'connSearching');
  setStatusText(statusKey || 'statusSearching');
  setSubText('subHangTight');
  emitFindPartner();
}

// The single Call button, four modes:
//   call    → start searching
//   loading → cancel the current search
//   hangup  → ask "are you sure?" (yellow), call stays live
//   confirm → actually hang up; then re-search if the checkbox is checked
callMainBtn.addEventListener('click', () => {
  const mode = callMainBtn.dataset.mode;

  if (mode === 'confirm') {
    // Second press confirms the hang-up.
    clearHangupConfirm();
    playHangupSound();
    socket.emit('leave');
    if (autoCallEnabled && !currentCallIsCallback) {
      findNextPerson('statusFindingNew');
    } else {
      goIdleOnCallScreen('statusYouLeft');
    }
  } else if (mode === 'hangup') {
    // First press → yellow "are you sure?". The call is still live; auto-revert
    // to red after a few seconds so a stray tap doesn't strand the button.
    hangupConfirm = true;
    setButtonMode('confirm');
    clearTimeout(hangupConfirmTimer);
    hangupConfirmTimer = setTimeout(() => {
      if (hangupConfirm && callState === 'connected') {
        hangupConfirm = false;
        setButtonMode('hangup');
      }
    }, 4000);
  } else if (mode === 'loading') {
    // Cancel an in-progress search/connection.
    cancelOutgoingCallBack();
    searchCancelledAt = Date.now();
    socket.emit('leave', { cancelled: true });
    goIdleOnCallScreen();
  } else {
    // Green "Call" - begin a new search.
    startCallFlow();
  }
});

// --- Report dialog: quick reasons + optional custom detail ---
const reportModal = document.getElementById('reportModal');
const closeReportBtn = document.getElementById('closeReportBtn');
const reportReasons = document.getElementById('reportReasons');
const reportCustomInput = document.getElementById('reportCustomInput');
const reportSubmitBtn = document.getElementById('reportSubmitBtn');
let selectedReportReason = null;
// "Not who I filtered for" is only offered to the person whose own Men /
// Women filter chose this partner. It is feedback about the match, not a
// report about the person.
let matchedByGenderFilter = false;
const reportWrongMatch = document.getElementById('reportWrongMatch');

function openReportModal() {
  selectedReportReason = null;
  if (reportWrongMatch) reportWrongMatch.hidden = !matchedByGenderFilter;
  reportReasons.querySelectorAll('.report-reason').forEach((b) => b.classList.remove('selected'));
  reportCustomInput.value = '';
  openModal(reportModal);
}

reportBtn.addEventListener('click', () => {
  if (callState !== 'connected') return;
  openReportModal();
});
closeReportBtn.addEventListener('click', () => closeModal(reportModal));
reportModal.addEventListener('click', (e) => { if (e.target === reportModal) closeModal(reportModal); });

reportReasons.addEventListener('click', (e) => {
  const btn = e.target.closest('.report-reason');
  if (!btn) return;
  reportReasons.querySelectorAll('.report-reason').forEach((b) => b.classList.toggle('selected', b === btn));
  selectedReportReason = btn.dataset.reason;
});

reportSubmitBtn.addEventListener('click', () => {
  if (!selectedReportReason) { showError(t('reportPickReason')); return; }
  const detail = reportCustomInput.value.trim().slice(0, 300);
  closeModal(reportModal);
  teardownPeer();
  clearChat();
  isSearching = true;
  setCallState('searching');
  setState('waiting');
  if (selectedReportReason === 'wrong-match') {
    // Tell the matcher, then move on like a skip: nobody is reported or blocked.
    matchedByGenderFilter = false;
    socket.emit('gender-feedback');
    socket.emit('skip');
    setConnection('orange', 'connSearching');
    showToast(t('wrongMatchThanks'));
    return;
  }
  setConnection('red', 'connReported');
  setStatusText('statusReported');
  socket.emit('report', { reason: selectedReportReason, detail });
  setTimeout(() => setConnection('orange', 'connSearching'), 600);
});

muteBtn.addEventListener('click', () => {
  if (!localStream) return;
  isMuted = !isMuted;
  localStream.getAudioTracks().forEach((t) => (t.enabled = !isMuted));
  muteBtn.classList.toggle('muted', isMuted);
  muteBtn.setAttribute('aria-pressed', isMuted ? 'true' : 'false');
  muteSlash.classList.toggle('hidden', !isMuted);
  orb.classList.toggle('muted-self', isMuted);
  socket.emit('mic-state', isMuted);
});

// --- Unread message badge on the chat button ---
let chatUnread = 0;
function setChatUnread(n) {
  chatUnread = n;
  if (n > 0) {
    chatBadge.textContent = n > 99 ? '99+' : String(n);
    chatBadge.classList.remove('hidden');
    // Replay the little pop each time the count changes.
    chatBadge.style.animation = 'none';
    void chatBadge.offsetWidth;
    chatBadge.style.animation = '';
  } else {
    chatBadge.classList.add('hidden');
  }
}

// --- Chat peer header: partner name + flag + online/offline while on a call ---
const chatPeerAvatar = document.getElementById('chatPeerAvatar');
const chatPeerName = document.getElementById('chatPeerName');
const chatPeerFlag = document.getElementById('chatPeerFlag');
const chatPeerStatus = document.getElementById('chatPeerStatus');
const chatPeerStatusText = document.getElementById('chatPeerStatusText');
function syncChatHeader() {
  if (currentPartner && callState === 'connected') {
    chatPeerName.textContent = currentPartner.username;
    chatPeerFlag.innerHTML = getFlagImg(currentPartner.countryCode, 22);
    chatPeerStatus.classList.remove('hidden', 'is-offline');
    chatPeerStatus.classList.add('is-online');
    chatPeerStatusText.textContent = t('online');
  } else if (currentPartner && (callState === 'reconnecting' || callState === 'connecting')) {
    chatPeerName.textContent = currentPartner.username;
    chatPeerFlag.innerHTML = getFlagImg(currentPartner.countryCode, 22);
    chatPeerStatus.classList.remove('hidden', 'is-online');
    chatPeerStatus.classList.add('is-offline');
    chatPeerStatusText.textContent = t('offline');
  } else {
    chatPeerName.textContent = t('chat');
    chatPeerFlag.innerHTML = '';
    chatPeerStatus.classList.add('hidden');
  }
  // The stranger's spirit animal, next to their name. It is the one thing
  // either of you knows about the other, and it is already on the call screen -
  // repeating it here is what turns the panel header from the word "Chat" into
  // a person.
  const animalId = currentPartner && currentPartner.animal;
  const hasAnimal = !!(animalId && typeof Animals !== 'undefined' && Animals.has(animalId));
  if (chatPeerAvatar) {
    chatPeerAvatar.classList.toggle('hidden', !hasAnimal);
    if (hasAnimal) {
      Animals.installSprite();
      chatPeerAvatar.innerHTML = Animals.icon(animalId, 26);
    } else {
      chatPeerAvatar.innerHTML = '';
    }
  }
  syncChatEmpty();
}

// --- The person on the call, as a profile ---------------------------------
// Their name or animal on the call screen and in the in-call chat header opens
// the same profile sheet as everywhere else: add, report and block live there.
function openPartnerProfile() {
  const p = currentPartner;
  if (!p || !p.clientId) return;
  openUserProfile({
    clientId: p.clientId,
    username: p.username,
    countryCode: p.countryCode,
    avatar: p.animal ? ANIMAL_AVATAR_PREFIX + p.animal : null,
  });
}
[chatPeerAvatar, document.getElementById('chatPeer'),
  document.getElementById('partnerAnimal'), document.getElementById('partnerName'),
  document.getElementById('partnerMeta')].forEach((el) => {
  if (!el) return;
  el.addEventListener('click', openPartnerProfile);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPartnerProfile(); }
  });
});

// --- The empty chat -------------------------------------------------------
// A blank panel is the worst thing to open: it says nothing about who is on
// the other end and gives you no reason to type. This one names them, shows
// their animal, and hands over four openers that send on tap.
// Looked up on demand rather than held in a const: addChatMessage and
// clearChat both reach for this block, and either can run before this point in
// the file has executed.
function setChatEmptyVisible(show) {
  const box = document.getElementById('chatEmpty');
  if (!box) return;
  box.classList.toggle('hidden', !show);
  // The placeholder and the message list are both flex:1 siblings, so the
  // empty list has to be taken out of the flow or it keeps half the panel and
  // pushes the placeholder off centre. A class rather than :has(), which the
  // older Android WebViews a lot of this traffic arrives on do not support.
  if (box.parentNode) box.parentNode.classList.toggle('is-empty', show);
}

function syncChatEmpty() {
  const box = document.getElementById('chatEmpty');
  if (!box) return;
  // Only ever stands in for messages that are not there yet.
  if (chatMessages.querySelector('.chat-msg')) { setChatEmptyVisible(false); return; }
  const name = (currentPartner && currentPartner.username) || '';
  document.getElementById('chatEmptyTitle').textContent = name
    ? t('chatEmptyTitle', { name })
    : t('noMessagesYet');
  const avatar = document.getElementById('chatEmptyAvatar');
  const animalId = currentPartner && currentPartner.animal;
  if (animalId && typeof Animals !== 'undefined' && Animals.has(animalId)) {
    Animals.installSprite();
    avatar.innerHTML = Animals.icon(animalId, 54);
    avatar.classList.remove('hidden');
  } else {
    avatar.innerHTML = '';
    avatar.classList.add('hidden');
  }
  // Openers only make sense while there is somebody to send them to.
  document.getElementById('chatEmptyChips').classList.toggle('hidden', !currentPartner);
  setChatEmptyVisible(true);
}

document.getElementById('chatEmptyChips').addEventListener('click', (e) => {
  const chip = e.target.closest('.chat-ice-chip');
  if (!chip) return;
  const text = t(chip.dataset.ice);
  // Through the same path a typed message takes, so a starter carries the same
  // id, reply state, sound and delivery ticks as anything else.
  if (strangerExtras) strangerExtras.compose(text);
  else sendStrangerChat(text);
});

// Put the caret in the box the person is about to type in - on a match, and
// whenever anything with a composer opens. Two details it has to get right,
// both of which used to make a plain .focus() do nothing:
//   - the box is usually revealed in the same tick (the side panels animate in
//     from visibility:hidden, and a hidden element cannot take focus), so the
//     call waits for the frame after the style lands;
//   - a disabled input silently refuses focus, so callers re-enable first.
//
// This used to skip touch devices on the grounds that the keyboard would leap
// up over the conversation. It does not skip them any more: on a chat you
// opened on purpose, or a stranger who has just connected, typing is the
// entire next thing you are going to do, and making everyone tap the box
// first was a tap charged to every single message.
//
// What it will not do is take focus away from something else: if the person
// is already typing somewhere, or a dialog is up over the top, the caret
// stays where it is.
function focusComposer(el) {
  if (!el || el.disabled) return;
  const active = document.activeElement;
  if (active && active !== document.body && active !== el
      && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return;
  if (document.querySelector('.modal-overlay:not(.hidden)')) return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (el.disabled) return;
    if (document.querySelector('.modal-overlay:not(.hidden)')) return;
    try { el.focus({ preventScroll: true }); } catch (err) { el.focus(); }
  }));
}

// --- Chat panel: comes up from the bottom; swipe down to close. ---
function openChatPanel() {
  chatOpen = true;
  chatPanel.classList.add('open');
  chatOverlay.classList.remove('hidden');
  setChatUnread(0);
  focusComposer(chatInput);
  scrollChatToBottom();
  syncChatViewport();
  updateScrollLock();
}

function closeChatPanel() {
  chatOpen = false;
  chatPanel.classList.remove('open');
  chatOverlay.classList.add('hidden');
  clearSheetViewport(chatPanel);
  updateScrollLock();
}

function scrollChatToBottom() {
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

// Keep the phone chat sheets clear of the on-screen keyboard. A position:fixed
// panel sits against the window, not the *visual* viewport, so on iOS (and on
// Android Chrome, which resizes only the visual viewport) it stays put and the
// keyboard covers the composer.
//
// It lifts each open sheet by however much the keyboard is eating. While the
// keyboard is up it also grows the sheet into the room above it: at its resting
// height a lifted sheet left a sliver of messages between the header and the
// box, which made typing a conversation feel like typing through a letterbox.
// A strip of the call stays visible above it either way - that strip is the
// reason this is a sheet and not a page.
function clearSheetViewport(panel) {
  panel.style.bottom = '';
  panel.style.maxHeight = '';
  panel.style.height = '';
  panel.style.top = '';
}
function syncChatViewport() {
  const vv = window.visualViewport;
  const keyboard = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
  [chatPanel, friendChatModal].filter(Boolean).forEach((panel) => {
    if (!vv || window.innerWidth > 767 || !panel.classList.contains('open')) {
      clearSheetViewport(panel);
      return;
    }
    const cap = Math.round(vv.height * 0.88);
    panel.style.bottom = keyboard + 'px';
    panel.style.maxHeight = cap + 'px';
    panel.style.height = keyboard > 80 ? cap + 'px' : '';
  });
  if (chatOpen) scrollChatToBottom();
  if (friendChatModal && friendChatModal.classList.contains('open')) {
    friendChatMessages.scrollTop = friendChatMessages.scrollHeight;
  }
}
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', syncChatViewport);
  window.visualViewport.addEventListener('scroll', syncChatViewport);
}
// When the user taps an input, wait for the keyboard, then keep the newest
// messages in view.
[chatInput, friendChatInput].filter(Boolean).forEach((input) => {
  input.addEventListener('focus', () => { setTimeout(syncChatViewport, 250); });
  input.addEventListener('blur', () => { setTimeout(syncChatViewport, 100); });
});

chatToggleBtn.addEventListener('click', () => {
  if (chatOpen) closeChatPanel();
  else openChatPanel();
});
closeChatBtn.addEventListener('click', closeChatPanel);
chatOverlay.addEventListener('click', closeChatPanel);

// --- Putting the sheet away --------------------------------------------------
// On a phone the chat is a sheet sitting over a live call, and the gesture for
// a sheet is to push it back down - nobody has to be taught that one. The sheet
// tracks the finger the whole way rather than snapping shut at a threshold, so
// a half-hearted drag visibly springs back instead of silently doing nothing.
//
// The drag starts from the grab handle or from the header, never from the
// message list: dragging inside a scrollable list is how you scroll it, and
// the two gestures must not fight.
//
// Wider than 767px it is a docked window that also comes up from the bottom,
// so it goes back down the same way.
function makeSheetDismissable(panel, close) {
  if (!panel) return;
  const CLOSE_AT = 90;      // px dragged down before it stays closed
  const FLICK = 0.5;        // px/ms - a fast flick closes from anywhere
  let startY = null;
  let startT = 0;
  let dy = 0;
  let dragging = false;

  const fromGrip = (target) => !!(target.closest && target.closest('.tl-sheet-grip, .side-panel-header'));

  function reset() {
    panel.classList.remove('is-dragging');
    panel.style.transform = '';
    startY = null;
    dragging = false;
    dy = 0;
  }

  panel.addEventListener('touchstart', (e) => {
    if (!panel.classList.contains('open')) return;
    startY = e.touches[0].clientY;
    startT = Date.now();
    dy = 0;
    // A drag only counts from the handle or the header; a button in the header
    // is still a button.
    dragging = fromGrip(e.target) && !e.target.closest('button');
  }, { passive: true });

  panel.addEventListener('touchmove', (e) => {
    if (startY === null || !dragging) return;
    dy = e.touches[0].clientY - startY;
    // Downward only. Pulling up on a sheet that is already at the top has
    // nowhere to go, so it does not move.
    panel.classList.add('is-dragging');
    panel.style.transform = 'translateY(' + Math.max(0, dy) + 'px)';
  }, { passive: true });

  function end() {
    if (dragging) {
      const speed = dy / Math.max(1, Date.now() - startT);
      const shouldClose = dy > CLOSE_AT || (dy > 24 && speed > FLICK);
      // Hand the transform back to the stylesheet before deciding, so the
      // sheet animates from where the finger left it either way.
      panel.classList.remove('is-dragging');
      panel.style.transform = '';
      if (shouldClose) close();
    }
    reset();
  }
  panel.addEventListener('touchend', end);
  panel.addEventListener('touchcancel', end);
}

makeSheetDismissable(chatPanel, closeChatPanel);
// The friend chat is the same sheet on a phone, so it puts away the same way.
makeSheetDismissable(friendChatModal, () => {
  closeSidePanel(friendChatModal, friendChatOverlay);
  activeFriendChatId = null;
});
makeSideSwipeClosable(filtersPanel, closeFilters);
makeSideSwipeClosable(historyPanel, closeHistoryPanel);
makeSideSwipeClosable(quickSettingsPanel, closeQuickSettings);

// --- Periodic "come play" nudge: while on a live call and the game isn't
// open, wiggle the game button every 20-30s to invite the user to play. ---
let gameNudgeTimer = null;
function scheduleGameNudge() {
  clearTimeout(gameNudgeTimer);
  const delay = 20000 + Math.random() * 10000; // 20-30s
  gameNudgeTimer = setTimeout(() => {
    const overlayOpen = !gameOverlay.classList.contains('hidden');
    // Don't nudge if the game's open, or an "it's your move" badge already shows.
    if (callState === 'connected' && !overlayOpen && !gameBtn.disabled
        && !gameBtnBadge.classList.contains('is-move')) {
      gameBtn.classList.remove('game-nudge');
      void gameBtn.offsetWidth;
      gameBtn.classList.add('game-nudge');
      setTimeout(() => gameBtn.classList.remove('game-nudge'), 1200);
    }
    scheduleGameNudge();
  }, delay);
}
function stopGameNudge() {
  clearTimeout(gameNudgeTimer);
  gameNudgeTimer = null;
  gameBtn.classList.remove('game-nudge');
}

// =====================================================================
// Mini-games (Tic Tac Toe, Dots & Boxes) with whoever you're on a call with.
// The games themselves live in games.js, shared with the /chat page; this is
// only the wiring - which socket, who hosts, and how the call screen sounds.
// The host is the call initiator, so exactly one side builds the board.
// =====================================================================
const gameBtnBadge = document.getElementById('gameBtnBadge');
const gameOverlay = document.getElementById('gameOverlay');

let amCallInitiator = false;

const GAME_SOUNDS = {
  move: playMoveSound,
  turn: playTurnSound,
  win: playWinSound,
  lose: playLoseSound,
  draw: playDrawSound,
  tap: playTapSound,
  invite: playInviteSound,
};

// The same games with a friend from their chat thread, no call needed: the
// page's one game screen talks either to the call partner (the 'game' relay)
// or to one friend ('friend-game'), whichever this channel is set to.
const gameChannel = {
  friend: null,
  friendName: '',
  emit(ev, data) {
    if (ev !== 'game') return socket.emit(ev, data);
    if (this.friend) socket.emit('friend-game', { toClientId: this.friend, data });
    else socket.emit('game', data);
  },
  on(ev, fn) {
    if (ev !== 'game') { socket.on(ev, fn); return; }
    socket.on('game', (d) => { if (!this.friend) fn(d); });
    socket.on('friend-game', (m) => {
      if (!m || !m.data) return;
      if (this.friend === m.fromClientId) { fn(m.data); return; }
      if (m.data.type !== 'invite') return;
      // A friend's invite while this screen is free: it becomes the game's channel.
      const busy = this.friend || callState === 'connected' || (games && games.isActive && games.isActive());
      if (busy) { socket.emit('friend-game', { toClientId: m.fromClientId, data: { type: 'decline' } }); return; }
      this.friend = m.fromClientId;
      this.friendName = m.name || '';
      fn(m.data);
    });
  },
};
function playWithFriend(clientId, name) {
  if (!games || callState === 'connected') return;
  if (gameChannel.friend && gameChannel.friend !== clientId && games.isActive && games.isActive()) return;
  gameChannel.friend = clientId;
  gameChannel.friendName = name || '';
  games.open();
}

const games = window.TalkLiveGames ? window.TalkLiveGames.attach({
  socket: gameChannel,
  gameBtn,
  isConnected: () => (gameChannel.friend ? true : callState === 'connected'),
  // With a friend, the smaller profile id hosts, so exactly one side builds the board.
  isHost: () => (gameChannel.friend ? getClientId() < gameChannel.friend : amCallInitiator),
  onIdle: () => { gameChannel.friend = null; gameChannel.friendName = ''; },
  onClose: () => { gameChannel.friend = null; gameChannel.friendName = ''; },
  partnerName: () => (gameChannel.friend ? gameChannel.friendName : (currentPartner ? currentPartner.username : '')),
  myName: () => (myProfile && myProfile.username ? myProfile.username : ''),
  vibrate,
  openModal,
  closeModal,
  sound: (kind) => { const fn = GAME_SOUNDS[kind]; if (fn) fn(); },
}) : null;

// Thin wrappers so the rest of app.js reads the same as it did before the
// games moved into their own file.
function resetGame() { if (games) games.reset(); }
// Can run before `games` exists (early call-state changes), hence the guard.
function syncGamePlayCard() { try { if (games) games.sync(); } catch (_) { /* not attached yet */ } }
function markGamePartnerGone() { if (games) games.partnerGone(); }
function attemptCloseGame() { return games ? games.attemptClose() : true; }
function gameIsInProgress() { return !!games && (games.isPlaying() || games.isNegotiating()); }


// "Add me on WhatsApp / send your number" is the most common way a good
// conversation leaves TalkLive for good (and the first step of most scams).
// Once per page session, point at Add friend instead - nothing is blocked.
const CONTACT_SHARE_RE = /\b(whats\s*app|telegram|insta(?:gram)?|snap(?:chat)?|discord|wechat|weixin|line\s*id|my\s+(?:number|num|no)|your\s+(?:number|num|no))\b|\+?\d[\d\s().-]{7,}\d/i;
let contactTipShown = false;
function maybeContactTip(text) {
  if (contactTipShown || !text || !CONTACT_SHARE_RE.test(text)) return;
  contactTipShown = true;
  addChatMessage(t('contactShareTip'), 'system');
}

// Shared send path for both the in-call side panel and the /chat page.
// Blocks links (mirrors the server) and clearly unsafe content before it
// ever leaves the device.
function sendStrangerChat(text, meta) {
  const gif = meta && meta.gif;
  if (!text && !gif) return false;
  if (text && messageHasLink(text)) {
    addChatMessage(t('errNoLinks'), 'system');
    return false;
  }
  if (text && messageIsUnsafe(text)) {
    addChatMessage(t('errUnsafeMessage'), 'system');
    return false;
  }
  // "Are you sure?" before something that reads as abusive (TalkGuard, on
  // this device). Pressing send again with the same text sends it.
  if (text && window.TalkGuard && window.TalkGuard.shouldHold(text)) {
    addChatMessage(window.TalkGuard.nudgeText, 'system');
    return false;
  }
  const el = addChatMessage(text, 'me', meta);
  playSendSound();
  vibrate(15);
  socket.emit('chat-message', {
    text,
    id: meta ? meta.id : null,
    replyTo: meta ? meta.replyTo : null,
    gif: gif || null,
  });
  // Optimistic WhatsApp-style delivery: mark "sent" on the next tick once the
  // message has left the client (the relay is fire-and-forget server-side).
  const ticks = el.querySelector('.chat-msg-ticks');
  if (ticks) setTimeout(() => ticks.classList.replace('sending', 'sent'), 220);
  maybeContactTip(text);
  return true;
}

// Emoji picker, Giphy GIFs, reply-to and reactions for the in-call stranger
// panel. Everything it owns is built the first time it is opened, so a caller
// who never taps the buttons pays for two of them and nothing else.
// The stranger's face beside their messages is their spirit animal - their
// avatar is never shown to someone they have only just met.
if (Social) {
  Social.attachMessageAvatars(chatMessages, {
    selector: '.chat-msg',
    them: 'them',
    person: () => (currentPartner ? { avatar: currentPartner.avatar, animal: currentPartner.animal, name: currentPartner.username } : {}),
    face: (p) => chatPersonFace(p, 26),
    open: () => {
      if (!currentPartner || !currentPartner.clientId) return;
      openUserProfile(personById(currentPartner.clientId, {
        username: currentPartner.username, countryCode: currentPartner.countryCode, avatar: currentPartner.avatar, animal: currentPartner.animal,
      }));
    },
  });
}

strangerExtras = window.TalkLiveChatExtras ? window.TalkLiveChatExtras.attach({
  form: chatForm,
  input: chatInput,
  messages: chatMessages,
  msgSelector: '.chat-msg',
  send: (payload) => sendStrangerChat(payload.text || '', payload),
  react: (id, emoji, on) => socket.emit('chat-reaction', { id, emoji, on }),
}) : null;

// The safety model (public/talkguard.js + tens of KB of weights) only loads
// once someone starts typing, so it never weighs on the first page load.
function loadTalkGuard() {
  if (window.TalkGuard) { window.TalkGuard.load(); return; }
  if (document.getElementById('tgjs')) return;
  const s = document.createElement('script');
  s.id = 'tgjs';
  s.src = '/talkguard.js?v=2b180e6471';
  s.onload = () => { if (window.TalkGuard) window.TalkGuard.load(); };
  document.head.appendChild(s);
}
chatInput.addEventListener('focus', loadTalkGuard, { once: true });

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
  const sent = strangerExtras ? strangerExtras.compose(text) : sendStrangerChat(text);
  if (sent === false) return;
  chatInput.value = '';
  chatInput.focus();
});

socket.on('chat-reaction', ({ id, emoji, on } = {}) => {
  if (strangerExtras) strangerExtras.remoteReaction(id, emoji, on);
});

// Server-side link filter rejected a message we let through - surface it.
socket.on('chat-blocked', ({ reason, scope, id, toClientId, message } = {}) => {
  if (scope === 'friend' && id && friendOutbox.has(id)) {
    const entry = friendOutbox.get(id);
    // Too fast, usually a backlog flushed on reconnect: wait and go again.
    if (reason === 'rate' && entry.tries < FRIEND_SEND_MAX_TRIES) {
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => emitOutbox(id), 2500 * entry.tries);
      return;
    }
    dropFriendMessage(id);
    // Refused for its content: the one allowed message was not used up.
    if (reason === 'link' || reason === 'unsafe') dmGateOverrides.delete(toClientId);
    if (activeFriendChatId !== toClientId) return;
  }
  const target = friendChatModal.classList.contains('open') ? friendChatMessages : chatMessages;
  const el = document.createElement('div');
  el.className = 'chat-msg system';
  el.textContent = reason === 'call-required' ? t('errCallRequiredToChat')
    : reason === 'age' && message ? message
    : reason === 'unreachable' ? t('errCantMessage')
    : reason === 'request-first' ? t('errDmRequestFirst')
    : reason === 'awaiting-accept' ? t('errDmAwaitingAccept')
    : reason === 'accept-first' ? t('errDmAcceptFirst')
    : reason === 'unsafe' ? t('errUnsafeMessage')
    : reason === 'rate' ? t('errSlowDown') : t('errNoLinks');
  target.appendChild(el);
  target.scrollTop = target.scrollHeight;
  if (reason === 'call-required' || scope === 'friend') applyFriendChatLock();
});

// --- Typing indicator ---
let typingSendThrottle = null;
chatInput.addEventListener('input', () => {
  if (typingSendThrottle) return;
  socket.emit('typing');
  typingSendThrottle = setTimeout(() => {
    typingSendThrottle = null;
  }, 1500);
});

let typingHideTimeout = null;
socket.on('typing', () => {
  typingIndicator.classList.remove('hidden');
  clearTimeout(typingHideTimeout);
  typingHideTimeout = setTimeout(() => {
    typingIndicator.classList.add('hidden');
  }, 3000);
});

// --- Reusable confirm dialog ---
const confirmModal = document.getElementById('confirmModal');
const confirmModalTitle = document.getElementById('confirmModalTitle');
const confirmModalText = document.getElementById('confirmModalText');
const confirmOkBtn = document.getElementById('confirmOkBtn');
const confirmCancelBtn = document.getElementById('confirmCancelBtn');
let confirmOnOk = null;
function showConfirm({ title, titleVars, text, textVars, okKey, cancelKey, okClass }) {
  confirmModalTitle.textContent = t(title, titleVars);
  confirmModalText.textContent = t(text, textVars);
  confirmOkBtn.textContent = t(okKey);
  confirmCancelBtn.textContent = t(cancelKey || 'cancel');
  confirmOkBtn.className = 'btn ' + (okClass || 'btn-danger');
  openModal(confirmModal);
  return new Promise((resolve) => { confirmOnOk = resolve; });
}
confirmOkBtn.addEventListener('click', () => { closeModal(confirmModal); if (confirmOnOk) { confirmOnOk(true); confirmOnOk = null; } });
confirmCancelBtn.addEventListener('click', () => { closeModal(confirmModal); if (confirmOnOk) { confirmOnOk(false); confirmOnOk = null; } });
confirmModal.addEventListener('click', (e) => {
  if (e.target === confirmModal) { closeModal(confirmModal); if (confirmOnOk) { confirmOnOk(false); confirmOnOk = null; } }
});

// --- Mobile back button: close the topmost open layer instead of exiting the
// app; confirm before ending a live call. Uses a single re-armed history guard
// so every back press while something is open (or a call is live) is caught. ---
function closeTopmostLayer() {
  // A visible generic modal (report, feedback, account, terms, confirm, game-end…)
  const openModalEl = Array.from(document.querySelectorAll('.modal-overlay:not(.hidden)')).pop();
  if (openModalEl) {
    if (openModalEl === confirmModal && confirmOnOk) { confirmOnOk(false); confirmOnOk = null; }
    // The two gates in front of a call leave the Start button in its
    // connecting state, which is also what guards against double taps - so
    // closing one from here has to go through its own dismiss or "Tap to
    // Talk" stays inert until the page is reloaded.
    if (openModalEl === ageConsentModal) { dismissAgeConsent(); return true; }
    closeModal(openModalEl);
    return true;
  }
  if (authPageIsOpen()) { closeAuthPage(true); return true; }
  if (myProfileIsOpen()) { closeMyProfile(); return true; }
  if (quickSettingsIsOpen()) { closeQuickSettings(); return true; }
  if (navDrawer && !navDrawer.classList.contains('hidden')) { setNavDrawerOpen(false); return true; }
  if (!gameOverlay.classList.contains('hidden')) { attemptCloseGame(); return true; }
  if (chatOpen) { closeChatPanel(); return true; }
  if (settingsIsOpen()) { closeAppSettings(); return true; }
  if (filtersPanel.classList.contains('open')) { closeFilters(); return true; }
  if (friendChatModal.classList.contains('open')) { closeSidePanel(friendChatModal, friendChatOverlay); activeFriendChatId = null; return true; }
  if (friendProfileModal.classList.contains('open')) { dismissFriendProfile(); return true; }
  if (friendsDropdown.classList.contains('open')) { closeSidePanel(friendsDropdown, friendsOverlay); updateScrollLock(); return true; }
  if (historyPanel.classList.contains('open')) { closeHistoryPanel(); return true; }
  if (!callBackBanner.classList.contains('hidden')) { callBackDeclineBtn.click(); return true; }
  return false;
}

function primeBackGuard() {
  try { history.pushState({ tlGuard: true }, ''); } catch (e) { /* history unavailable */ }
}

let endCallConfirmOpen = false;
window.addEventListener('popstate', async () => {
  // The log-in page closing itself popped its own entry: nothing else to do.
  if (authBackPending) { authBackPending = false; return; }
  // Back out of /login or /signup: the page closes, whatever was under it stays.
  if (authPageIsOpen() && !AUTH_PATH_RE.test(location.pathname)) { closeAuthPage(true); return; }
  // Settings is a real history entry, so Back leaves it the ordinary way -
  // and it is handled before closeTopmostLayer(), which would otherwise pop a
  // second entry for the same press and skip a page.
  if (settingsIsOpen() && location.pathname !== '/settings') { closeAppSettings(true); return; }
  if (closeTopmostLayer()) { primeBackGuard(); updateScrollLock(); return; }
  // Still only looking for someone: there is no call to lose, so Back just
  // stops the search and goes back - asking "End the call?" of a search read
  // as though someone were on the line.
  if (callState === 'searching' && !callPanel.classList.contains('hidden')) {
    cancelOutgoingCallBack();
    searchCancelledAt = Date.now();
    socket.emit('leave', { cancelled: true });
    resetUI();
    primeBackGuard();
    return;
  }
  // On (or entering) a call: never exit silently - confirm ending first.
  const onCall = callState === 'connected' || callState === 'connecting'
    || callState === 'reconnecting';
  if (onCall) {
    primeBackGuard();
    if (endCallConfirmOpen) return;
    endCallConfirmOpen = true;
    const ok = await showConfirm({
      title: 'confirmEndCallTitle', text: 'confirmEndCallText',
      okKey: 'hangUp', cancelKey: 'keepTalking', okClass: 'btn-danger',
    });
    endCallConfirmOpen = false;
    if (ok) {
      socket.emit('leave');
      goIdleOnCallScreen('statusYouLeft');
    }
    return;
  }
  // Still on the call screen with no call running - a hang-up leaves you here,
  // looking at a green Call button. Back means "out of this screen", so it
  // goes to the Tap-to-Talk landing rather than off the site. Without this the
  // press ate the guard entry silently: the screen did not change, the URL
  // quietly became "/", and the next press left the app from what still looked
  // like the call screen.
  if (!callPanel.classList.contains('hidden')) {
    resetUI();
    primeBackGuard();
    return;
  }
  // Idle on the landing with nothing open - let this back actually leave.
});
primeBackGuard();

// A page restored from the back/forward cache keeps whatever classes it had
// when it was frozen, including a scroll lock belonging to a panel that is no
// longer open. Re-deriving it on restore is the cheap way to never hand
// somebody back a page they cannot scroll.
window.addEventListener('pageshow', updateScrollLock);

// Back/forward cache: an open WebSocket makes the page ineligible, so going
// Home -> a guide -> Back reloaded the whole app. When nothing is live, close
// the socket as the page is hidden and reopen it if the page is restored; the
// 'connect' handler re-registers, so the restored page carries on as normal.
let socketClosedForBfcache = false;
window.addEventListener('pagehide', (e) => {
  if (!e.persisted) return;
  const live = callState === 'connected' || callState === 'connecting'
    || callState === 'reconnecting' || callState === 'searching';
  if (live || (games && games.isPlaying())) return;
  socketClosedForBfcache = true;
  socket.disconnect();
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted && socketClosedForBfcache) {
    socketClosedForBfcache = false;
    socket.connect();
  }
});

// Guard against an *accidental* tab close, refresh, or navigation away while the
// user is actively engaged - a live/searching call or a game in progress. The
// browser shows its native "Leave site?" prompt; we only arm it when there's
// something to lose, so idle browsing is never nagged.
let suppressUnloadWarning = false;
function reloadPage() {
  suppressUnloadWarning = true;
  location.reload();
}
window.addEventListener('beforeunload', (e) => {
  if (suppressUnloadWarning) return;
  const onCall = callState === 'connected' || callState === 'connecting'
    || callState === 'reconnecting' || callState === 'searching';
  const inGame = !!games && games.isPlaying();
  if (onCall || inGame) {
    e.preventDefault();
    e.returnValue = '';
    return '';
  }
});


// --- The nav rail and the activity rail -------------------------------------
// The nav's tool buttons are the real ones - moved out of the header rail, not
// copied - so Friends, History, Filters and Settings need no wiring here; they
// are the same elements their handlers were already bound to. What is new is
// everything that had nowhere to live before: Home, Shop, and the rail.
const navHomeBtn = document.getElementById('navHomeBtn');
const navShopBtn = document.getElementById('navShopBtn');
const railOnlineCountEl = document.getElementById('railOnlineCount');
const railOnlineList = document.getElementById('railOnlineList');
const railHistoryList = document.getElementById('railHistoryList');
const railFriendsList = document.getElementById('railFriendsList');
const railStartBtn = document.getElementById('railStartBtn');

if (navHomeBtn) {
  navHomeBtn.addEventListener('click', () => {
    // Mid-call, Home means "back to the landing screen", which is what the
    // brand lockup already means. Off a call there is nowhere to go, so it is
    // the same no-op scroll-to-top the reference designs give it.
    //
    // It used to do that by setting location.href, which reloads the whole
    // app: a white flash, a dropped socket, a fresh handshake, and every panel
    // and filter in the page thrown away - to move between two screens that
    // are both already in the document. resetUI() is the same trip without
    // leaving the page.
    if (!settingsIsOpen() && callPanel.classList.contains('hidden')) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (settingsIsOpen()) closeAppSettings();
    if (!callPanel.classList.contains('hidden')) {
      const live = callState === 'connected' || callState === 'connecting'
        || callState === 'reconnecting';
      // Never drop a live call on a nav tap without asking - the same question
      // the Back button asks, so the two ways out of a call behave alike.
      if (live) {
        showConfirm({
          title: 'confirmEndCallTitle', text: 'confirmEndCallText',
          okKey: 'hangUp', cancelKey: 'keepTalking', okClass: 'btn-danger',
        }).then((ok) => {
          if (!ok) return;
          socket.emit('leave');
          resetUI();
        });
        return;
      }
      // Searching: leave the queue on the server too, or this user stays in
      // it and gets matched from a screen that is no longer listening.
      if (isSearching) {
        cancelOutgoingCallBack();
        socket.emit('leave');
      }
      resetUI();
    }
    window.scrollTo({ top: 0 });
  });
}

if (navShopBtn) navShopBtn.addEventListener('click', openShop);

// --- The phone drawer -------------------------------------------------------
// Everything the bottom bar has no room for. It is phone-only: on a desktop
// the nav rail shows all of it outright, and a drawer there would be a door
// in front of an open room.
const navMoreBtn = document.getElementById('navMoreBtn');
const navDrawer = document.getElementById('navDrawer');
const navDrawerOverlay = document.getElementById('navDrawerOverlay');
const closeNavDrawerBtn = document.getElementById('closeNavDrawerBtn');

function setNavDrawerOpen(open) {
  if (!navDrawer) return;
  navDrawer.classList.toggle('hidden', !open);
  navDrawer.classList.toggle('open', open);
  navDrawerOverlay.classList.toggle('hidden', !open);
  // Through updateScrollLock(), never straight onto the body: closing the
  // drawer used to clear the lock outright, which unfroze the page behind
  // whatever else was still open over it.
  updateScrollLock();
  if (open && closeNavDrawerBtn) closeNavDrawerBtn.focus();
}

// One tap moves between tabs: other open panels close first (capture phase,
// so this runs before the tapped button's own handler opens its panel).
const tlNavEl = document.querySelector('.tl-nav');
if (tlNavEl) {
  tlNavEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.tl-nav-item');
    if (!btn) return;
    if (btn !== friendsBtn && friendsDropdown.classList.contains('open')) closeSidePanel(friendsDropdown, friendsOverlay);
    if (btn !== historyBtn && historyPanel.classList.contains('open')) closeHistoryPanel();
    if (btn !== filtersBtn && filtersPanel.classList.contains('open')) closeFilters();
    if (btn !== navMoreBtn && navDrawer && navDrawer.classList.contains('open')) setNavDrawerOpen(false);
    if (btn !== appSettingsBtn) closeQuickSettings();
  }, true);
}

if (navMoreBtn) {
  navMoreBtn.addEventListener('click', () => setNavDrawerOpen(navDrawer.classList.contains('hidden')));
  closeNavDrawerBtn.addEventListener('click', () => setNavDrawerOpen(false));
  navDrawerOverlay.addEventListener('click', () => setNavDrawerOpen(false));
  // Anything picked in here goes somewhere else, so the drawer closes behind
  // it - a drawer left open over the screen it just opened is a second thing
  // to dismiss. The [data-opens] proxy handler does the navigation itself.
  navDrawer.addEventListener('click', (e) => {
    if (e.target.closest('[data-opens], a')) setNavDrawerOpen(false);
  });
}

// The theme chips write through the same applyTheme() the Settings control
// does, so the two can never disagree about which theme is on.
const drawerThemes = document.getElementById('drawerThemes');
function syncDrawerTheme() {
  if (!drawerThemes) return;
  drawerThemes.querySelectorAll('[data-theme-pick]').forEach((chip) => {
    chip.classList.toggle('selected', chip.dataset.themePick === currentTheme);
  });
}
if (drawerThemes) {
  drawerThemes.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-theme-pick]');
    if (!chip) return;
    applyTheme(chip.dataset.themePick);
    syncDrawerTheme();
    vibrate(8);
  });
  syncDrawerTheme();
}

// --- Progressive disclosure (fix list 2.3, flag: progressiveDisclosure) ------
// A first-time visitor came for one thing: to talk to someone. With the flag
// on, their first session shows the two start actions and a "More" drawer;
// Friends, Call History, Shop and Settings live in the drawer, the rail and the
// Premium card are hidden, and "Add friend" leaves the call controls to come
// back as a prompt after a call that went well. Games were already in-call only
// (the game button appears when a call connects), so they need no change.
//
// Returning visitors, signed-in users and everyone with the flag off see the
// app exactly as before. Either way a first-time session reports which arm it
// was in and which of those surfaces it opened in its first two minutes, as
// fv_on_* / fv_off_* counters on the owner dashboard (server GROWTH_EVENTS).
//
// QA: ?ff=progressiveDisclosure forces the flag on for this browser,
// ?ff=-progressiveDisclosure forces it off, ?ff= clears the override, and
// ?fv=1 treats this session as a first visit.
const FV_FIRST_SEEN_KEY = 'tl_first_seen_at';
const FV_SESSION_KEY = 'tl_fv_session';
const FV_WINDOW_MS = 2 * 60 * 1000;

function featureFlag(name) {
  let override = null;
  try {
    const q = new URLSearchParams(location.search);
    if (q.has('ff')) localStorage.setItem('tl_ff', q.get('ff'));
    override = localStorage.getItem('tl_ff');
  } catch (_) {}
  if (override === name) return true;
  if (override === `-${name}`) return false;
  return !!(window.TL_FLAGS && window.TL_FLAGS[name]);
}

// First visit = this browser had never loaded TalkLive before this session
// started, and nobody is signed in. Decided once per tab session, so a
// reload does not flip someone from "first-time" to "returning" mid-visit.
function isFirstTimeSession() {
  try {
    if (new URLSearchParams(location.search).get('fv') === '1') sessionStorage.setItem(FV_SESSION_KEY, '1');
    const decided = sessionStorage.getItem(FV_SESSION_KEY);
    if (decided !== null) return decided === '1';
    const first = !localStorage.getItem(FV_FIRST_SEEN_KEY) && !localStorage.getItem(CONSENT_KEY)
      && !sessionToken;
    if (!localStorage.getItem(FV_FIRST_SEEN_KEY)) localStorage.setItem(FV_FIRST_SEEN_KEY, String(Date.now()));
    sessionStorage.setItem(FV_SESSION_KEY, first ? '1' : '0');
    return first;
  } catch (_) {
    return false;
  }
}

const fvFirstTime = isFirstTimeSession();
const fvOn = fvFirstTime && featureFlag('progressiveDisclosure');
const fvStartedAt = Date.now();

function fvTrack(what) {
  if (!fvFirstTime) return;
  const name = `fv_${fvOn ? 'on' : 'off'}_${what}`;
  try {
    const sent = JSON.parse(sessionStorage.getItem('tl_fv_sent') || '[]');
    if (sent.includes(name)) return;
    sent.push(name);
    sessionStorage.setItem('tl_fv_sent', JSON.stringify(sent));
  } catch (_) { /* at worst an event is counted twice */ }
  trackGrowthEvent(name);
}

if (fvFirstTime) {
  fvTrack('session');
  // Activation: a first visit that picks text chat leaves for /chat here.
  if (startChatBtn) startChatBtn.addEventListener('click', () => fvTrack('chat'));
  [['friendsBtn', 'friends'], ['historyBtn', 'history'], ['navShopBtn', 'shop'],
    ['appSettingsBtn', 'settings'], ['gameBtn', 'games']].forEach(([id, what]) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('click', () => {
      if (Date.now() - fvStartedAt <= FV_WINDOW_MS) fvTrack(`open_${what}`);
    });
  });
}

// Return visits: once per local calendar day per browser, how long since this
// browser last opened TalkLive. Against unique visitors this is the
// retention number growth compounds on. First visits are fv_*_session; a
// browser that predates this counter is a return_visit with no gap bucket on
// its first day. Only pages that load app.js count (not /chat opened directly).
// A browser that first came through an acquisition experiment, back on a
// later day: once a day, under the same key public/play.js uses.
(function trackExperimentReturn() {
  try {
    const acq = localStorage.getItem('tl_acq');
    if (!acq) return;
    const today = String(Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000));
    const last = localStorage.getItem('tl_xp_day');
    if (last === today) return;
    localStorage.setItem('tl_xp_day', today);
    if (last) trackGrowthEvent('xp_' + acq + '_return');
  } catch (_) { /* storage blocked: not counted */ }
}());

(function trackReturnVisit() {
  try {
    const key = 'tl_last_visit_day';
    const today = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
    const last = Number(localStorage.getItem(key)) || 0;
    if (last === today) return;
    localStorage.setItem(key, String(today));
    if (fvFirstTime) return;
    trackGrowthEvent('return_visit');
    if (!last) return;
    const gap = today - last;
    trackGrowthEvent(gap <= 1 ? 'return_1d' : gap <= 7 ? 'return_7d' : gap <= 30 ? 'return_30d' : 'return_older');
  } catch (_) { /* storage blocked: not counted */ }
}());

if (fvOn) {
  document.documentElement.classList.add('tl-fv');
  const addFriendWrap = addFriendBtn.closest('.call-action-wrap');
  if (addFriendWrap) addFriendWrap.classList.add('tl-fv-hide');
  if (navMoreBtn) {
    navMoreBtn.addEventListener('click', () => {
      if (Date.now() - fvStartedAt <= FV_WINDOW_MS) fvTrack('open_more');
    });
  }
}

// (The post-call "add friend" card was removed: no unsolicited popups.)

// "See all" on a rail card opens the panel that owns the full list, by
// clicking the nav button that owns the panel - one path into each panel,
// rather than a second copy of its open/close logic living out here.
document.querySelectorAll('[data-opens]').forEach((el) => {
  el.addEventListener('click', () => {
    const target = document.getElementById(el.dataset.opens);
    if (target) target.click();
  });
});

// --- Header search ----------------------------------------------------------
// "Search people, countries or interests" has to mean something concrete on an
// app with no public directory. It searches what this user can actually act
// on: their friends and the people they have met (by name, nickname or
// country), a friend ID typed in full, countries to go looking in, and an
// interest to be matched on. It also narrows the Online now rail as you type.
// Enter takes the top result; the arrow keys move through them.
const headerSearchForm = document.getElementById('headerSearchForm');
const headerSearchInput = document.getElementById('headerSearchInput');
const headerSearchClear = document.getElementById('headerSearchClear');
const headerSearchResults = document.getElementById('headerSearchResults');
let onlineQuery = '';
let searchResults = [];
let searchActive = 0;

// Every country whose name - in the visitor's language or in English - starts
// with (or, failing that, contains) what was typed. Exact names first.
function matchedCountryCodes(query, limit = 3) {
  const q = query.trim().toLowerCase();
  if (q.length < 2 || typeof COUNTRIES !== 'object') return [];
  const scored = [];
  for (const code of Object.keys(COUNTRIES)) {
    const names = [String(COUNTRIES[code]).toLowerCase(), String(getCountryName(code) || '').toLowerCase()];
    let score = 0;
    if (names.includes(q) || code.toLowerCase() === q) score = 3;
    else if (names.some((n) => n.startsWith(q))) score = 2;
    else if (q.length >= 3 && names.some((n) => n.includes(q))) score = 1;
    if (score) scored.push([score, code]);
  }
  return scored.sort((a, b) => b[0] - a[0] || getCountryName(a[1]).localeCompare(getCountryName(b[1])))
    .slice(0, limit).map(([, code]) => code);
}

// Mirrors the server's normalizeFriendId: "k7mx 29qp", "#G-4RT9KQ" -> an ID.
function looksLikeFriendId(query) {
  const code = String(query || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const account = code.length === 8;
  const guest = code.length === 7 && code[0] === 'G';
  if (!account && !guest) return null;
  const body = guest ? code.slice(1) : code;
  if (!/[A-Z]/.test(body) || !/[0-9]/.test(body)) return null;
  return guest ? `G-${body}` : code;
}

function buildSearchResults(raw) {
  const q = raw.trim().toLowerCase();
  const out = [];
  if (!q) return out;
  const friendHits = friendsData.filter((f) => personMatches(f, q)).slice(0, 3);
  friendHits.forEach((f) => out.push({ kind: 'person', id: f.clientId, person: f, sub: presenceText(f) }));
  const friendIds = new Set(friendsData.map((f) => f.clientId));
  historyEntries()
    .filter((h) => h.clientId && !friendIds.has(h.clientId) && personMatches(h, q))
    .slice(0, 3)
    .forEach((h) => out.push({ kind: 'person', id: h.clientId, person: h, sub: historySubline(h) }));
  const id = looksLikeFriendId(raw);
  if (id && id !== myFriendId) out.unshift({ kind: 'id', id });
  // A country typed out in full is what the person meant, even when a friend
  // happens to live there: it goes to the top, where Enter takes it.
  matchedCountryCodes(raw).forEach((code) => {
    const exact = [COUNTRIES[code], getCountryName(code)].some((n) => String(n || '').toLowerCase() === q);
    if (exact) out.unshift({ kind: 'country', code });
    else out.push({ kind: 'country', code });
  });
  const interest = raw.trim().slice(0, 40);
  const exactCountry = out.some((r) => r.kind === 'country' && out[0] === r);
  if (interest.length >= 2 && !id && !exactCountry) {
    const online = onlineOthers().filter((p) => (p.interests || []).some((i) => String(i).toLowerCase() === q)).length;
    out.push({ kind: 'interest', interest, online });
  }
  return out;
}

function searchResultHtml(r, i) {
  const active = i === searchActive ? ' is-active' : '';
  const open = `<button type="button" class="nav-search-result${active}" role="option" aria-selected="${i === searchActive}" data-i="${i}">`;
  if (r.kind === 'person') {
    const chip = relationTo(r.id) === 'friend' ? `<span class="tl-relation-chip is-friend">${escapeHtml(t('friendChip'))}</span>` : '';
    return `${open}<span class="nav-search-result-icon">${genderIcon(r.person.avatar, 26)}</span>
      <span class="nav-search-result-text"><strong>${getFlagImg(r.person.countryCode)} ${escapeHtml(labelForClientId(r.id, r.person.username) || t('someone'))}</strong><small>${escapeHtml(r.sub || '')}</small></span>${chip}</button>`;
  }
  if (r.kind === 'id') {
    return `${open}<span class="nav-search-result-icon">${ICONS.person}</span>
      <span class="nav-search-result-text"><strong>${escapeHtml(t('searchFindId', { id: r.id }))}</strong><small>${escapeHtml(t('searchFindIdSub'))}</small></span></button>`;
  }
  if (r.kind === 'country') {
    const here = onlineOthers().filter((p) => p.countryCode === r.code).length;
    return `${open}<span class="nav-search-result-icon">${getFlagImg(r.code, 22)}</span>
      <span class="nav-search-result-text"><strong>${escapeHtml(t('searchTalkIn', { country: getCountryName(r.code) }))}</strong><small>${escapeHtml(here ? t('searchOnlineThere', { n: here }) : t('searchCountrySub'))}</small></span></button>`;
  }
  return `${open}<span class="nav-search-result-icon">#</span>
    <span class="nav-search-result-text"><strong>${escapeHtml(t('searchTalkAbout', { interest: r.interest }))}</strong><small>${escapeHtml(r.online ? t('searchInterestOnline', { n: r.online }) : t('searchInterestSub'))}</small></span></button>`;
}

function renderSearchResults() {
  if (!headerSearchResults) return;
  const raw = headerSearchInput.value;
  searchResults = buildSearchResults(raw);
  if (searchActive >= searchResults.length) searchActive = 0;
  const open = document.activeElement === headerSearchInput && raw.trim() !== '';
  headerSearchResults.classList.toggle('hidden', !open);
  headerSearchInput.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (!open) return;
  headerSearchResults.innerHTML = searchResults.length
    ? searchResults.map(searchResultHtml).join('')
    : `<p class="nav-search-empty">${escapeHtml(t('searchNothing'))}</p>`;
}

function closeSearchResults() {
  if (headerSearchResults) headerSearchResults.classList.add('hidden');
  if (headerSearchInput) headerSearchInput.setAttribute('aria-expanded', 'false');
}

// Look an ID up where the answer lives: the Friends panel, with its Add button.
function lookUpFriendId(id) {
  friendIdSearchInput.value = id;
  openSidePanel(friendsDropdown, friendsOverlay);
  showFriendsTab('friends');
  updateScrollLock();
  socket.emit('find-by-friend-id', { friendId: id });
}

function searchInterest(interest) {
  appliedFilters = Object.assign({}, appliedFilters, { interests: [interest] });
  persistAppliedFilters();
  syncFilterDraftUiFromApplied();
  registerProfile();
  showToast(t('searchInterest', { interest }), 'info');
  startTalkingFromPanel();
}

function runSearchResult(r) {
  if (!r) return;
  closeSearchResults();
  headerSearchInput.blur();
  if (r.kind === 'person') openUserProfile(personById(r.id, r.person));
  else if (r.kind === 'id') lookUpFriendId(r.id);
  else if (r.kind === 'country') searchCountry(r.code, COUNTRIES[r.code]);
  else searchInterest(r.interest);
}

if (headerSearchForm) {
  headerSearchInput.setAttribute('aria-autocomplete', 'list');
  headerSearchInput.setAttribute('aria-controls', 'headerSearchResults');
  headerSearchInput.setAttribute('aria-expanded', 'false');
  headerSearchInput.addEventListener('input', () => {
    onlineQuery = headerSearchInput.value.trim().toLowerCase();
    headerSearchClear.classList.toggle('hidden', onlineQuery === '');
    searchActive = 0;
    renderRailOnline();
    renderSearchResults();
  });
  headerSearchInput.addEventListener('focus', renderSearchResults);
  headerSearchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeSearchResults(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    if (!searchResults.length) return;
    e.preventDefault();
    const step = e.key === 'ArrowDown' ? 1 : -1;
    searchActive = (searchActive + step + searchResults.length) % searchResults.length;
    renderSearchResults();
  });
  // Closing on blur has to wait for a click inside the list to land.
  headerSearchInput.addEventListener('blur', () => setTimeout(() => {
    if (!headerSearchForm.contains(document.activeElement)) closeSearchResults();
  }, 150));
  if (headerSearchResults) {
    headerSearchResults.addEventListener('mousedown', (e) => e.preventDefault());
    headerSearchResults.addEventListener('click', (e) => {
      const row = e.target.closest('.nav-search-result');
      if (row) runSearchResult(searchResults[Number(row.dataset.i)]);
    });
  }
  headerSearchClear.addEventListener('click', () => {
    headerSearchInput.value = '';
    onlineQuery = '';
    headerSearchClear.classList.add('hidden');
    renderRailOnline();
    headerSearchInput.focus();
    renderSearchResults();
  });
  headerSearchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = headerSearchInput.value;
    if (!raw.trim()) return;
    runSearchResult(buildSearchResults(raw)[searchActive] || buildSearchResults(raw)[0]);
  });
}

function persistAppliedFilters() {
  try { sessionStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify(appliedFilters)); } catch (_) { /* private mode */ }
}

// Which of someone's interests this user also listed. Case-insensitive, like
// the server's scoring: "Music" and the "music" quick-pick are one interest.
function sharedInterests(theirs) {
  const mine = new Set((appliedFilters.interests || []).map((i) => String(i).toLowerCase()));
  return (theirs || []).filter((i) => mine.has(String(i).toLowerCase()));
}

// One country, replacing whatever was in the include list: a shortcut, not an
// edit of filters someone sat down and set. Saved the way Save saves, so the
// search that starts next uses it and the Filters panel shows the truth.
// It also comes off the "never" list: a country in both could never match,
// and the search would sit there until the random fallback gave up on it.
function searchCountry(code, countryName) {
  appliedFilters = Object.assign({}, appliedFilters, {
    includeCountries: [code],
    excludeCountries: (appliedFilters.excludeCountries || []).filter((c) => c !== code),
  });
  persistAppliedFilters();
  syncFilterDraftUiFromApplied();
  registerProfile();
  showToast(t('railFindIn', { country: getCountryName(code) || countryName || code }), 'info');
  startBtn.click();
}

if (railStartBtn) railStartBtn.addEventListener('click', () => startBtn.click());

document.querySelectorAll('.js-share-talklive').forEach((el) => {
  el.addEventListener('pointerdown', askReferralCodeEarly);
  el.addEventListener('click', shareInvite);
});

// Which section the nav is pointing at. Only Home and "a panel is open" are
// real states today; the panels set their own while they are open.
const tlFrameEl = document.querySelector('.tl-frame');

// Which screen the nav is pointing at, and how wide that screen gets.
function syncNavCurrent() {
  const home = !setupPanel.classList.contains('hidden');
  const onSettings = settingsIsOpen();
  // Anything that is not the home screen gets the whole width. The activity
  // rail is a home-screen thing: a column of "who you talked to before"
  // alongside the person you are talking to now is noise, and so is one
  // beside a settings form.
  if (tlFrameEl) tlFrameEl.classList.toggle('is-call', !home);

  const mark = (btn, on) => {
    if (!btn) return;
    btn.classList.toggle('is-current', on);
    if (on) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  };
  mark(navHomeBtn, home);
  mark(appSettingsBtn, onSettings);
  syncNavTabs();
}

// --- The rail's two lists ---------------------------------------------------
// Compact renders of data the panels already hold, so there is no second
// source of truth: both are called from the same place the panel list is.

function renderRailHistory() {
  if (!railHistoryList) return;
  const entries = historyEntries();
  if (entries.length === 0) {
    railHistoryList.innerHTML = `<p class="tl-rail-empty">${escapeHtml(t('railNoCalls'))}</p>`;
    return;
  }
  railHistoryList.innerHTML = '';
  entries.slice(0, RAIL_HISTORY_MAX).forEach((entry) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'tl-rail-row history-profile-btn';
    row.dataset.id = entry.clientId || '';
    row.title = t('openProfile');
    row.innerHTML = `
      <span class="tl-rail-row-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg>
      </span>
      <span class="tl-rail-row-text">
        <strong>${getFlagImg(entry.countryCode)} ${escapeHtml(labelForClientId(entry.clientId, entry.username))}</strong>
        <small>${escapeHtml(historySubline(entry))}</small>
      </span>
    `;
    railHistoryList.appendChild(row);
  });
}

function renderRailFriends() {
  if (!railFriendsList) return;
  if (friendsData.length === 0) {
    railFriendsList.innerHTML = `<p class="tl-rail-empty">${escapeHtml(t('railNoFriends'))}</p>`;
    return;
  }
  railFriendsList.innerHTML = '';
  // Online first: the only ones you can do anything with right now.
  [...friendsData]
    .sort((a, b) => Number(!!b.online) - Number(!!a.online) || Number(!!b.pinned) - Number(!!a.pinned))
    .slice(0, 5)
    .forEach((f) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'tl-rail-row friend-avatar-btn';
      row.dataset.id = f.clientId;
      row.title = t('profile');
      row.innerHTML = `
        <span class="tl-rail-row-icon" aria-hidden="true">
          ${genderIcon(f.avatar, 18)}
          <span class="tl-rail-presence${f.online ? ' is-online' : ''}"></span>
        </span>
        <span class="tl-rail-row-text">
          <strong>${getFlagImg(f.countryCode)} ${escapeHtml(friendLabel(f))}</strong>
          <small>${escapeHtml(f.online ? t('online') : t('offline'))}</small>
        </span>
      `;
      railFriendsList.appendChild(row);
    });
}

// The rows carry the same data-id and class the panel rows do, so the profile
// opens the same way from either place.
if (railHistoryList) {
  railHistoryList.addEventListener('click', (e) => {
    const btn = e.target.closest('.history-profile-btn');
    if (!btn || !btn.dataset.id) return;
    // openUserProfile takes a person, not an id - handed the bare id it
    // returned without doing anything, so these rows were dead to the touch.
    const entry = historyEntries().find((h) => h.clientId === btn.dataset.id);
    openUserProfile(entry || { clientId: btn.dataset.id });
  });
}
if (railFriendsList) {
  railFriendsList.addEventListener('click', (e) => {
    const btn = e.target.closest('.friend-avatar-btn');
    if (btn && btn.dataset.id) openFriendProfile(btn.dataset.id);
  });
}

// --- Online now -------------------------------------------------------------
// A sample of who is in the queue, as the server publishes it: the random
// username, the country, the avatar and animal they picked for strangers to
// see - the same things a match reveals the moment you connect. Nobody who
// turned their status off is in it, and nobody mid-call.
//
// Tapping a row is not "call this person": TalkLive matches at random and
// there is no way to dial someone. It searches their country instead, which
// is the real thing the list makes possible.
let onlinePeople = [];

// Anyone sharing an interest with this user comes first: that is the one
// thing on this list that makes a conversation more likely to go somewhere.
function onlineOthers() {
  const myName = myProfile && myProfile.username;
  const seen = new Set();
  return onlinePeople.filter((p) => {
    if (myName && p.username === myName) return false;
    const key = `${p.username}|${p.countryCode}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function filteredOnlinePeople() {
  // The list is the same broadcast for everyone, so it has this visitor in it
  // too - and "tap anyone to find a match" should never offer yourself. It
  // carries no ids, so the (stable, per-visitor) username is what identifies us.
  const others = onlineOthers();
  const list = !onlineQuery ? others : others.filter((p) => [p.username, p.country, p.countryCode, getCountryName(p.countryCode), ...(p.interests || [])]
    .some((v) => String(v || '').toLowerCase().includes(onlineQuery)));
  return list
    .map((p, i) => ({ p, i, shared: sharedInterests(p.interests).length }))
    .sort((a, b) => b.shared - a.shared || a.i - b.i)
    .map((x) => x.p);
}

function renderRailOnline() {
  if (!railOnlineList) return;
  const people = filteredOnlinePeople();
  if (people.length === 0) {
    railOnlineList.innerHTML = `<p class="tl-rail-empty">${escapeHtml(t(onlineQuery ? 'railNoMatch' : 'railNoOne'))}</p>`;
    return;
  }
  railOnlineList.innerHTML = '';
  people.slice(0, 8).forEach((person) => {
    const row = document.createElement('div');
    row.className = 'tl-rail-row tl-rail-person';
    row.dataset.country = person.countryCode || '';
    row.dataset.countryName = person.country || '';
    // A country the server could not place comes back as "Unknown"/"XX" -
    // no place is better than a wrong one. Named in the visitor's language.
    const placed = person.countryCode && person.countryCode !== 'XX' && person.country !== 'Unknown'
      ? (getCountryName(person.countryCode) || person.country || '') : '';
    row.title = placed ? t('railFindIn', { country: placed }) : '';
    const face = (person.animal && Animals && Animals.has(person.animal))
      ? Animals.icon(person.animal, 22)
      : genderIcon(person.avatar, 18);
    const genderLabel = person.gender === 'male' ? t('male')
      : person.gender === 'female' ? t('female')
      : '';
    // "Both like music" beats "Male · Japan" when there is something shared;
    // otherwise an interest or two says more than a gender does.
    const shared = sharedInterests(person.interests);
    const likes = shared.length ? t('bothLike', { list: shared.slice(0, 2).join(', ') })
      : (person.interests || []).length ? t('railLikes', { list: person.interests.slice(0, 2).join(', ') }) : '';
    const meta = [likes || genderLabel, placed].filter(Boolean).join(' · ') || t('railSomewhere');
    if (shared.length) row.classList.add('is-shared');
    row.innerHTML = `
      <span class="tl-rail-row-icon" aria-hidden="true">
        ${face}
        <span class="tl-rail-presence is-online"></span>
      </span>
      <span class="tl-rail-row-text">
        <strong>${getFlagImg(person.countryCode)} ${escapeHtml(person.username)}</strong>
        <small>${escapeHtml(meta)}</small>
      </span>
    `;
    railOnlineList.appendChild(row);
  });
}

// Rows are display only: nothing on the site sets a filter but the person.

// First paint. Every list is empty on a fresh visit, and an empty card that
// says nothing reads as a card that failed to load - so they are rendered once
// here rather than only when their first row arrives. After this they refresh
// from renderHistory() / renderFriendsList(), including on a language change.
renderRailOnline();
renderRailHistory();
renderRailFriends();

// --- Socket events ---
socket.on('online-people', (people) => {
  onlinePeople = Array.isArray(people) ? people : [];
  renderRailOnline();
});

socket.on('online-count', (count) => {
  lastOnlineCount = count;
  if (railOnlineCountEl) railOnlineCountEl.textContent = count;
});

// Visitors in the last 24 hours, not people online this second: a live count
// on a quiet minute says "two online" and reads as a dead site, where the day's
// footfall is both truer to the traffic and stable enough to be worth showing.
socket.on('visitor-count', (count) => {
  if (visitorCountEl) visitorCountEl.textContent = formatVisitorCount(count);
  // "1 Visitors" read as a typo.
  const label = brandLiveEl && brandLiveEl.querySelector('.nav-live-label');
  if (label) { label.dataset.i18n = Number(count) === 1 ? 'visitor' : 'visitors'; label.textContent = t(label.dataset.i18n); }
  // The lockup's live line ships as a grey dot and an em dash - "0 visitors" on
  // first paint reads as "nobody is here". The first real count lights it up.
  if (brandLiveEl) brandLiveEl.classList.remove('is-waiting');
});

// 1_240 visitors is a wider number than the lockup has room for; 1.2k is not.
function formatVisitorCount(count) {
  const n = Number(count) || 0;
  if (n < 1000) return String(n);
  if (n < 10000) return (Math.floor(n / 100) / 10).toFixed(1).replace(/\.0$/, '') + 'k';
  return Math.floor(n / 1000) + 'k';
}

// --- "Widening in Ns" / Keep my filters ---------------------------------------
// With filters on, the wait says when they will give way, and offers to keep
// them instead. The same button undoes a fallback that already happened.
// `var`s: hideConnection() can run before this point is reached.
var keepFiltersBtn = document.getElementById('keepFiltersBtn');
var wideningTimer = null;
function stopWideningCountdown() {
  clearInterval(wideningTimer);
  wideningTimer = null;
}
var widenSearchBtn = document.getElementById('widenSearchBtn');
function hideKeepFilters() {
  stopWideningCountdown();
  if (keepFiltersBtn) keepFiltersBtn.classList.add('hidden');
  if (widenSearchBtn) widenSearchBtn.classList.add('hidden');
}
// A Men/Women filter is a promise the server keeps: it is never dropped after
// ten seconds the way country and language are. So the wait says who it is
// holding out for, and offers to drop it for this search ('widen-search').
// Returns whether it took over the sub line.
function showGenderWait(info) {
  const holding = !!(info && info.waitingFor === 'gender');
  if (widenSearchBtn) widenSearchBtn.classList.toggle('hidden', !(holding && info.canWiden));
  if (holding) setSubText(info.gender === 'male' ? 'subWaitingForMen' : 'subWaitingForWomen');
  return holding;
}
if (widenSearchBtn) {
  widenSearchBtn.addEventListener('click', () => {
    widenSearchBtn.classList.add('hidden');
    socket.emit('widen-search');
    setStatusText('statusSearching');
    setSubText('subHangTight');
  });
}
function startWideningCountdown(seconds) {
  stopWideningCountdown();
  let left = Math.max(1, seconds);
  setSubText('subWidening', { s: left });
  if (keepFiltersBtn) keepFiltersBtn.classList.remove('hidden');
  wideningTimer = setInterval(() => {
    left -= 1;
    if (left <= 0) { stopWideningCountdown(); return; }
    setSubText('subWidening', { s: left });
  }, 1000);
}
if (keepFiltersBtn) {
  keepFiltersBtn.addEventListener('click', () => {
    hideKeepFilters();
    socket.emit('keep-filters');
    setStatusText('statusSearching');
    setSubText('subKeepingFilters');
  });
}

socket.on('waiting', (info = {}) => {
  const { estimatedSeconds, predicted, fallbackInSeconds, keepingFilters } = info;
  markSearchAcked();
  setState('waiting');
  if (Date.now() < endedNoticeUntil) return;
  setConnection('orange', 'connSearching');
  // Predicted match preview, e.g. "Connecting to someone in Japan…", based on
  // who's online right now - shown before the actual connection completes.
  if (predicted && predicted.countryCode && predicted.countryCode !== 'XX') {
    setStatusText('statusConnectingTo', { country: getCountryName(predicted.countryCode) || predicted.country });
  } else {
    setStatusText('statusSearching');
  }
  hideKeepFilters();
  if (typeof fallbackInSeconds === 'number' && fallbackInSeconds > 0) {
    startWideningCountdown(fallbackInSeconds);
    // The countdown is about country and language; gender still holds.
    if (widenSearchBtn) widenSearchBtn.classList.toggle('hidden', !(info.waitingFor === 'gender' && info.canWiden));
  } else if (showGenderWait(info)) { /* the gender line says it */ }
  else if (keepingFilters) setSubText('subKeepingFilters');
  else if (estimatedSeconds) setSubText('subUsuallyMatches', { s: estimatedSeconds });
  else setSubText('subHangTight');
});

// After ~10s of waiting the server drops every filter and auto-matches with
// any random stranger instead of leaving the user stuck.
// It used to blame "your chosen countries" whatever was set - including when
// nothing was, or when it was the gender filter doing the narrowing.
socket.on('random-fallback', (info) => {
  // A server that keeps the gender filter also sends 'search-status', which
  // says exactly what relaxed; "connecting you with anyone" would be untrue.
  if (info && info.waitingFor) return;
  const f = appliedFilters;
  const filtered = (f.prefGender && f.prefGender !== 'any' && isPremiumUser)
    || (f.includeCountries || []).length || (f.excludeCountries || []).length;
  stopWideningCountdown();
  setStatusText('statusConnectingRandom');
  setSubText(filtered ? 'subFiltersFallback' : 'subHangTight');
  if (keepFiltersBtn) keepFiltersBtn.classList.toggle('hidden', !(filtered || appliedFilters.prefLang));
});

// The fallback fired (or the search changed) and the gender filter is still
// holding: country and language may have relaxed, gender has not.
socket.on('search-status', (info = {}) => {
  if (!isSearching || callState !== 'searching' || Date.now() < endedNoticeUntil) return;
  stopWideningCountdown();
  setStatusText('statusSearching');
  if (!showGenderWait(info)) setSubText('subHangTight');
  // "Keep my filters" can still take back a relaxed country or language.
  if (keepFiltersBtn) keepFiltersBtn.classList.toggle('hidden', !(info.relaxed && info.relaxed.length));
});

// GA4 funnel: search -> match -> audio flowing (or failed). Before this, GA4
// had no product events at all, so landing pages could not be compared on
// whether visitors actually reached a call. No ids or partner data: only the
// step and the mode. gtag queues into dataLayer until gtag.js loads.
function gaEvent(name, params) {
  try { if (typeof window.gtag === 'function') window.gtag('event', name, Object.assign({ mode: 'voice' }, params || {})); } catch (_) { /* never break the call */ }
}

// Google Ads conversion: a visitor actually connected to someone. Once per
// page load, so a long session of calls counts as one converted visitor.
let adsConversionSent = false;
function sendAdsConversion() {
  if (adsConversionSent || typeof window.gtag !== 'function') return;
  adsConversionSent = true;
  window.gtag('event', 'conversion', { send_to: 'AW-18500257801/LPruCP3u4ZQdEImQzvVE' });
}

// A match the server made while the Cancel was on its way: the server takes it
// back (undoCancelledPairing), so it is not shown either.
let searchCancelledAt = 0;
socket.on('matched', async ({ initiator, partner, rematched, callback, samePersonality, sameFilms, filtered, voice, pairId, game }) => {
  if (!callback && !isSearching && Date.now() - searchCancelledAt < 3000) return;
  markSearchAcked();
  // Premium bundles: the partner's connection effect, and your own (public/bundles.js).
  if (!rematched && window.tlWithBundles) {
    window.tlWithBundles(!!(partner && partner.bundle), (B) => {
      B.onMatched(partner);
      // The partner card may have drawn before bundles.js arrived.
      if (partner && partner.bundle && currentPartner && currentPartner.clientId === partner.clientId) renderPartnerAnimal(partner.animal, partner.character, partner.premium, partner.bundle);
    });
  }
  // The server picks which calls to listen to for Voice check, and says when
  // this person's own gender filter chose the partner.
  voiceWantedThisCall = !!voice;
  matchedByGenderFilter = !!filtered;
  hideKeepFilters();
  sendAdsConversion();
  gaEvent('match_found');
  endedNoticeUntil = 0;
  currentCallIsCallback = !!callback;
  clearOutgoingCallBack();
  // A deferred-UI callback (rule 11) is on the friends menu with a spinner -
  // now that the peer accepted, restore the icon and enter the call screen.
  restoreCallbackSpinner();
  hideCallBackBanner();
  // Switching directly from a previous call (e.g. accepting a callback while
  // already connected) - tear the old peer down first so it never leaks.
  if (pc) teardownPeer();
  // Ending the old call (just above) clears this, so it is set again here.
  voiceWantedThisCall = !!voice;
  currentPairId = typeof pairId === 'string' ? pairId : null;
  currentCallGame = game && typeof game.deck === 'string' ? game : null;
  if (typeof friendsDropdown !== 'undefined') closeSidePanel(friendsDropdown, friendsOverlay);
  if (callback && historyPanel.classList.contains('open')) closeHistoryPanel();
  enterCallUI();
  // Game mark (X/O) roles are fixed by who initiated the call; clear any old game.
  amCallInitiator = !!initiator;
  if (typeof resetGame === 'function') resetGame();

  // Never let a mute from a previous call silently carry into a new one.
  if (isMuted) {
    isMuted = false;
    if (localStream) localStream.getAudioTracks().forEach((t) => (t.enabled = true));
    muteBtn.classList.remove('muted');
    muteSlash.classList.add('hidden');
    orb.classList.remove('muted-self');
    socket.emit('mic-state', false);
  }

  // State: 'connecting' - a peer was found but the media path is NOT yet
  // established. Deliberately keep "You're connected" and the stranger's
  // username hidden until ontrack confirms a real connection (rule 3).
  setState('waiting');
  setCallState('connecting');
  trackGrowthEvent('call_partner_found');
  setConnection('orange', 'connConnecting');
  if (callback) setStatusText('statusCallingBack', { name: partner.username });
  // No country when the geo lookup found nothing: the server sends 'XX' /
  // 'Unknown', and "Connecting to someone in Unknown…" is worse than just
  // saying we are connecting.
  else if (partner.countryCode && partner.countryCode !== 'XX') {
    setStatusText('statusConnectingTo', { country: getCountryName(partner.countryCode) || partner.country });
  } else setStatusText('statusConnecting');
  if (rematched) setSubText('subRematched');
  else setSubText(null);

  // Stash everything needed to reveal the partner once media actually flows.
  currentPartner = partner;
  currentPartnerInterests = partner.interests || [];
  currentSamePersonality = samePersonality || null;
  currentSameFilms = Array.isArray(sameFilms) ? sameFilms : [];
  twinNoticeFor = null;
  partnerCard.classList.add('hidden');
  renderPartnerAnimal(null); // never let the last stranger's animal linger
  sharedInterestNote.classList.add('hidden');
  reactionBar.classList.add('hidden');


  // Armed before the setup, not after it - see armConnectWatchdog(). Everything
  // below can hang or throw, and this is what guarantees the user moves on.
  armConnectWatchdog();
  const generation = ++callGeneration;
  try {
    await startCall(initiator, generation);
  } catch (e) {
    // Call setup itself failed (a mic that never came back, an ICE list the
    // browser refused, an offer that could not be built). Nothing here is
    // recoverable for this match, and leaving it to the watchdog would cost the
    // user 20s of a frozen screen, so advance now - unless they already moved
    // on themselves, in which case skipping again would jump a match.
    reportClientError('startCall', e);
    if (generation === callGeneration) noteMediaFailure();
  }
});

// Same spirit animal and/or same personality avatar: worth saying out loud,
// once per match, the moment the two of you are actually connected.
let currentSamePersonality = null;
let currentSameFilms = [];
// "You both love X!" - films themselves show on the profile (fav-films.js).
function sameFilmsToast() {
  if (currentSameFilms.length) withFilms((F) => F.sameLine && showToast(`🎬 ${F.sameLine(currentSameFilms)}`, 'success'));
}
let twinNoticeFor = null;
function twinMatchMessage(partner, characterId) {
  const animal = partner && partner.animal && Animals && Animals.has(partner.animal) && partner.animal === myAnimal
    ? Animals.name(partner.animal) : '';
  const character = characterId && window.TalkLiveCharacters && window.TalkLiveCharacters.has(characterId)
    && myAvatar === 'c:' + characterId ? window.TalkLiveCharacters.name(characterId) : '';
  if (animal && character) return t('twinSameBoth', { animal, character });
  if (character) return t('personalitySameMatch', { character });
  if (animal) return t('animalSameMatch', { animal });
  return '';
}

// Populate + reveal the stranger's card only once the connection is confirmed.
function revealPartner() {
  const partner = currentPartner;
  if (!partner) return;
  addFriendBtn.classList.remove('added');
  addFriendBtn.disabled = false;
  syncAddFriendBtn();
  partnerName.textContent = partner.username;
  // Country/flag only - never show anything gendered about the stranger.
  // A flag alone made people guess the country; an unknown one ('XX') drew a
  // lone globe on its own row, which says less than no row at all.
  const countryName = getCountryName(partner.countryCode);
  partnerMeta.innerHTML = countryName
    ? `${getFlagImg(partner.countryCode)}<span>${escapeHtml(countryName)}</span>` : '';
  partnerMeta.classList.toggle('hidden', !countryName);
  renderPartnerAnimal(partner.animal, partner.character, partner.premium, partner.bundle);
  startPartnerClock(partner.timezone);
  if (window.TalkLiveEngage) window.TalkLiveEngage.onReveal(partner);
  if (twinNoticeFor !== partner) {
    twinNoticeFor = partner;
    const twin = twinMatchMessage(partner, currentSamePersonality);
    if (twin) { showToast(twin, 'success'); vibrate([20, 40, 20]); }
    sameFilmsToast();
  }

  partnerInterests.innerHTML = '';
  currentPartnerInterests.forEach((i) => {
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = i;
    partnerInterests.appendChild(tag);
  });
  partnerCard.classList.remove('hidden');

  // Why these two were matched, so the filters are seen to work and there is
  // something to open with.
  const reasons = [];
  const shared = sharedInterests(currentPartnerInterests);
  if (shared.length > 0) reasons.push(t('bothLike', { list: shared.join(', ') }));
  if ((appliedFilters.includeCountries || []).includes(partner.countryCode)) reasons.push(t('reasonPreferredCountry'));
  if (appliedFilters.prefLang && partner.lang === appliedFilters.prefLang && I18N_LANGS[partner.lang]) {
    reasons.push(t('reasonSpeaks', { lang: I18N_LANGS[partner.lang].name }));
  }
  sharedInterestNote.textContent = reasons.join(' · ');
  sharedInterestNote.classList.toggle('hidden', reasons.length === 0);

  reactionBar.classList.remove('hidden');
  syncGamePlayCard();
  if (!callStartedAt) startCallTimer();
}

// --- Partner's local time ----------------------------------------------------
// "🌙 2:00 AM their time · 9h ahead", under the partner's flag for the whole
// call. The zone comes from the partner's own browser via the server; an older
// client or a browser that hides it simply shows nothing.
let partnerClockTimer = null;
let partnerClockZone = '';

function partnerTimeEmoji(hour) {
  if (hour < 5) return '🌙';
  if (hour < 8) return '🌅';
  if (hour < 17) return '☀️';
  if (hour < 20) return '🌇';
  return '🌃';
}

// Minutes east of UTC for `zone` at `now`.
function zoneOffsetMinutes(zone, now) {
  const parts = {};
  new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
  }).formatToParts(now).forEach((p) => { parts[p.type] = Number(p.value); });
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute);
  return Math.round((asUtc - Math.floor(now.getTime() / 60000) * 60000) / 60000);
}

function renderPartnerClock() {
  const zone = partnerClockZone;
  if (!zone) return;
  try {
    const now = new Date();
    const lang = (typeof I18N_STATE !== 'undefined' && I18N_STATE.lang) || undefined;
    const time = new Intl.DateTimeFormat(lang, { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(now);
    const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', hourCycle: 'h23' }).format(now)) % 24;
    const diff = zoneOffsetMinutes(zone, now) + now.getTimezoneOffset();
    const abs = Math.abs(diff);
    const span = [abs >= 60 ? Math.floor(abs / 60) + 'h' : '', abs % 60 ? (abs % 60) + 'm' : ''].filter(Boolean).join(' ');
    const rel = diff === 0 ? t('partnerTimeSame')
      : t(diff > 0 ? 'partnerTimeAhead' : 'partnerTimeBehind', { diff: span });
    partnerLocalTime.textContent = `${partnerTimeEmoji(hour)} ${t('partnerLocalTime', { time })} · ${rel}`;
    partnerLocalTime.classList.remove('hidden');
  } catch (_) {
    stopPartnerClock();
  }
}

function startPartnerClock(zone) {
  stopPartnerClock();
  if (!zone || typeof zone !== 'string') return;
  partnerClockZone = zone;
  renderPartnerClock();
  // Every 15s keeps the minute honest without a timer per second.
  partnerClockTimer = setInterval(renderPartnerClock, 15000);
}

function stopPartnerClock() {
  clearInterval(partnerClockTimer);
  partnerClockTimer = null;
  partnerClockZone = '';
  if (partnerLocalTime) {
    partnerLocalTime.classList.add('hidden');
    partnerLocalTime.textContent = '';
  }
}

socket.on('reaction', (reaction) => {
  showReactionFloat(reaction);
});

// Banned: nothing else works. The full-screen view (appeal, delete account,
// sign out) loads on demand; the server keeps this socket in a banned state.
let bannedLoad = null;
socket.on('banned', (info) => {
  if (localStream) {
    localStream.getTracks().forEach((t) => t.stop());
    localStream = null;
  }
  resetUI();
  if (!bannedLoad) {
    bannedLoad = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = '/banned-screen.js?v=2139b0c69b';
      s.onload = resolve;
      s.onerror = () => { bannedLoad = null; showError(t('errBanned')); };
      document.head.appendChild(s);
    });
  }
  bannedLoad.then(() => window.TalkLiveBanned && window.TalkLiveBanned.show(socket, info));
});

// Owner site modes (dashboard Settings): the announcement strip, and searches
// the server turned away (members-only, voice paused).
socket.on('siteModes', (m) => { if (window.tlSiteModes) window.tlSiteModes(m); });
socket.on('search-refused', ({ reason } = {}) => {
  markSearchAcked();
  goIdleOnCallScreen();
  showError(t(reason || 'modeVoicePaused'));
});

socket.on('maintenance', (info) => {
  showError((info && info.message) || 'TalkLive is under maintenance. Please come back soon!');
  socket.io.reconnection(false);
  resetUI();
});

// Report client-side JS errors to the server so the owner dashboard can
// surface the bugs real users are hitting. Shared with /chat - see
// error-reporter.js for what is filtered out and why.
// install() returns its reporter so failures we catch ourselves can still reach
// the dashboard. A swallowed exception in call setup is exactly the kind of bug
// that is invisible without this: the user just sees a call that never starts.
const reportError = window.TalkLiveErrors ? window.TalkLiveErrors.install(() => socket) : null;

// --- Call back: re-connect directly with someone from Call History ---
let pendingCallBackName = null;
function showCallBackBanner(fromClientId, username) {
  pendingCallBackFrom = fromClientId;
  pendingCallBackName = username;
  callBackBannerText.innerHTML = `${ICONS.call} ${t('incomingCallFrom', { name: escapeHtml(username) })}`;
  callBackBannerText.title = username || '';
  callBackAcceptBtn.textContent = t('answer');
  callBackDeclineBtn.textContent = t('decline');
  callBackBanner.classList.remove('hidden');
  vibrate([200, 100, 200]);
}

function hideCallBackBanner() {
  callBackBanner.classList.add('hidden');
  pendingCallBackFrom = null;
}

// In-place spinner for the friends-list call icon (rule 11).
function startCallbackSpinner(btn) {
  if (activeCallbackSpinner) restoreCallbackSpinner();
  activeCallbackSpinner = { btn, html: btn.innerHTML };
  btn.classList.add('is-loading');
  btn.disabled = true;
  btn.innerHTML = '<span class="callback-spinner" aria-label="Connecting…"></span>';
  showCallingPill(btn.dataset.name || '');
}

// Calling someone from Friends or History stays where you are: the button
// spins and this bar says, live, what is happening - calling, then ringing
// once their phone has it - with a Cancel. The call screen opens only when
// they pick up. (callingPill is declared with the toast, which steps around it.)
function showCallingPill(name) {
  if (!callingPill) {
    callingPill = document.createElement('div');
    callingPill.className = 'calling-pill';
    callingPill.setAttribute('role', 'status');
    callingPill.setAttribute('aria-live', 'polite');
    callingPill.innerHTML = '<span class="calling-pill-ring" aria-hidden="true"></span>'
      + '<span class="calling-pill-text"></span><button type="button" class="calling-pill-cancel"></button>';
    callingPill.querySelector('.calling-pill-cancel').addEventListener('click', () => {
      cancelOutgoingCallBack();
      isSearching = false;
      if (localStream) {
        localStream.getTracks().forEach((tr) => tr.stop());
        localStream = null;
      }
      restoreCallbackSpinner();
    });
    document.body.appendChild(callingPill);
  }
  callingPill.dataset.name = name;
  callingPill.querySelector('.calling-pill-text').textContent = t('statusCalling', { name: name || t('stranger') });
  callingPill.querySelector('.calling-pill-cancel').textContent = t('cancel');
  callingPill.classList.remove('is-ringing');
  requestAnimationFrame(() => {
    if (!callingPill) return;
    callingPill.classList.add('show');
    placeToast();
  });
}
function setCallingPillRinging() {
  if (!callingPill || !callingPill.classList.contains('show')) return;
  callingPill.classList.add('is-ringing');
  callingPill.querySelector('.calling-pill-text').textContent = t('ringingName', { name: callingPill.dataset.name || t('stranger') });
}
function hideCallingPill() {
  if (callingPill) callingPill.classList.remove('show', 'is-ringing');
  placeToast();
}

// The friends and history lists are redrawn whenever anything changes (a
// state-sync, a message, someone coming online) - which used to swap the
// spinning button for a plain one mid-call. Put the spinner back on the new
// button for the same person.
function reattachCallbackSpinner(container, selector) {
  if (!activeCallbackSpinner || activeCallbackSpinner.btn.isConnected || !container) return;
  const id = activeCallbackSpinner.btn.dataset.id;
  const btn = id && container.querySelector(`${selector}[data-id="${CSS.escape(id)}"]`);
  if (!btn) return;
  activeCallbackSpinner.btn = btn;
  btn.classList.add('is-loading');
  btn.disabled = true;
  btn.innerHTML = '<span class="callback-spinner" aria-label="Connecting…"></span>';
}

function restoreCallbackSpinner() {
  hideCallingPill();
  if (!activeCallbackSpinner) return;
  const { btn, html } = activeCallbackSpinner;
  btn.classList.remove('is-loading');
  btn.disabled = false;
  btn.innerHTML = html;
  activeCallbackSpinner = null;
}

// Anti-spam: at most one call-back attempt every 10s.
const CALLBACK_COOLDOWN_MS = 10000;
let lastCallbackAt = 0;

// The call-back this user is ringing out on, if any. It used to spin forever
// when nobody answered, and cancelling left the other side's banner offering
// a call nobody was waiting on.
const CALLBACK_RING_MS = 45000;
let outgoingCallBack = null; // { targetClientId, timer }

function clearOutgoingCallBack() {
  if (!outgoingCallBack) return;
  clearTimeout(outgoingCallBack.timer);
  outgoingCallBack = null;
}

// Take the ask back on the server (and so off their screen).
function cancelOutgoingCallBack() {
  if (!outgoingCallBack) return;
  socket.emit('call-back-cancel', { targetClientId: outgoingCallBack.targetClientId });
  clearOutgoingCallBack();
}

async function requestCallBack(targetClientId, targetUsername, opts = {}) {
  // Already ringing someone: one outgoing call at a time.
  if (outgoingCallBack) {
    restoreCallbackSpinner();
    showError(t('errFinishCall'));
    return;
  }
  const waitMs = CALLBACK_COOLDOWN_MS - (Date.now() - lastCallbackAt);
  if (waitMs > 0) {
    restoreCallbackSpinner();
    showToast(t('callbackCooldown', { s: Math.ceil(waitMs / 1000) }), 'warn');
    return;
  }
  // Waiting in the random queue is not a call - calling a friend simply takes
  // this user out of it. A live call is: ask before ending it, the way
  // accepting an incoming call-back does. Refusing outright left anyone with
  // "find me someone new" ticked unable to ever call a friend.
  if (isSearching) {
    if (callState === 'connected') {
      const name = targetUsername || t('stranger');
      const ok = await showConfirm({
        title: 'callSwitchTitle', text: 'callSwitchOutText', textVars: { name },
        okKey: 'callSwitchConfirm', cancelKey: 'keepTalking', okClass: 'btn-danger',
      });
      if (!ok) { restoreCallbackSpinner(); return; }
    }
    socket.emit('leave');
    goIdleOnCallScreen();
  }
  clearError();
  try {
    await getMic();
  } catch (e) {
    restoreCallbackSpinner();
    showError(t('errMicCallback'));
    return;
  }

  registerProfile();
  isSearching = true;
  lastCallbackAt = Date.now();
  // deferUI keeps us on the friends menu with the spinner until the peer
  // accepts; the call screen is entered from the 'matched' handler instead.
  if (!opts.deferUI) {
    enterCallUI();
    setCallState('searching');
    setState('waiting');
    setConnection('orange', 'connCalling');
    setStatusText('statusCalling', { name: targetUsername });
    setSubText('subWaitingAccept');
  }

  clearOutgoingCallBack();
  outgoingCallBack = {
    targetClientId,
    timer: setTimeout(() => {
      if (!outgoingCallBack || outgoingCallBack.targetClientId !== targetClientId) return;
      cancelOutgoingCallBack();
      if (activeCallbackSpinner) {
        isSearching = false;
        if (localStream) {
          localStream.getTracks().forEach((tr) => tr.stop());
          localStream = null;
        }
        restoreCallbackSpinner();
      } else {
        abandonCallBack();
      }
      showToast(t('callbackNoAnswer'), 'warn');
    }, CALLBACK_RING_MS),
  };
  socket.emit('call-back-request', { targetClientId });
}

async function acceptCallBack(fromClientId) {
  clearError();
  // If already on a live call, warn that accepting will end it and switch.
  if (callState === 'connected') {
    const name = pendingCallBackName || (currentPartner && currentPartner.username) || t('you');
    const ok = await showConfirm({
      title: 'callSwitchTitle', text: 'callSwitchText', textVars: { name },
      okKey: 'callSwitchConfirm', cancelKey: 'keepTalking', okClass: 'btn-danger',
    });
    if (!ok) { socket.emit('call-back-respond', { fromClientId, accept: false }); return; }
  }
  try {
    await getMic();
  } catch (e) {
    socket.emit('call-back-respond', { fromClientId, accept: false });
    showError(t('errMicAccept'));
    return;
  }

  // Drop whatever we were doing (a live call, or an in-progress search) so we
  // can connect to the incoming caller instantly - even mid-search.
  if (callState === 'connected' || isSearching) {
    socket.emit('leave');
    teardownPeer();
  }

  registerProfile();
  isSearching = true;
  enterCallUI();
  setCallState('searching');
  setState('waiting');
  setConnection('orange', 'connConnecting');
  setStatusText('statusConnecting');
  setSubText(null);

  socket.emit('call-back-respond', { fromClientId, accept: true });
}

function abandonCallBack() {
  restoreCallbackSpinner();
  isSearching = false;
  if (localStream) {
    localStream.getTracks().forEach((t) => t.stop());
    localStream = null;
  }
  resetUI();
}

callBackAcceptBtn.addEventListener('click', () => {
  if (!pendingCallBackFrom) return;
  const fromClientId = pendingCallBackFrom;
  hideCallBackBanner();
  acceptCallBack(fromClientId);
});

callBackDeclineBtn.addEventListener('click', () => {
  if (!pendingCallBackFrom) return;
  socket.emit('call-back-respond', { fromClientId: pendingCallBackFrom, accept: false });
  hideCallBackBanner();
});

socket.on('call-back-request', ({ fromClientId, username }) => {
  showCallBackBanner(fromClientId, labelForClientId(fromClientId, username));
});

// The caller hung up before we answered: stop offering the call.
socket.on('call-back-cancelled', ({ fromClientId } = {}) => {
  if (pendingCallBackFrom === fromClientId) hideCallBackBanner();
  notifData = notifData.filter((n) => !(n.type === 'call_back_request' && n.fromClientId === fromClientId));
  renderNotifications();
});

socket.on('call-back-request-result', ({ ok, reason, canQueue }) => {
  if (ok) { setCallingPillRinging(); return; }
  const calledId = outgoingCallBack && outgoingCallBack.targetClientId;
  clearOutgoingCallBack();
  // Deferred (friends-list) callback: keep the friends panel up. On "offline"
  // we grey the button + offer "send request for later"; other failures just
  // restore the green icon. We never resetUI() here, so the user isn't yanked
  // back to the "tap to talk" landing screen.
  if (activeCallbackSpinner) {
    const clientId = activeCallbackSpinner.btn.dataset.id;
    isSearching = false;
    if (localStream) {
      localStream.getTracks().forEach((tr) => tr.stop());
      localStream = null;
    }
    restoreCallbackSpinner();
    if (reason === 'offline') {
      markFriendCallOffline(clientId);
      showToast(t('friendWentOffline'), 'warn');
    } else if (reason === 'away') {
      showToast(t('callbackAway'), 'warn');
    } else if (reason === 'calls-off') {
      showToast(t('friendCallsOff'), 'warn');
    } else if (reason === 'blocked') {
      showError(t('errBlocked'));
    } else if (reason === 'rate') {
      showError(t('errCallbackRate'));
    } else {
      showError(t('errCallbackFailed'));
    }
    return;
  }
  abandonCallBack();
  // Not failures: the ask is waiting in their inbox, so say that rather than
  // painting it red.
  if (reason === 'away') { showToast(t('callbackAway'), 'warn'); return; }
  if (reason === 'busy-queued') { showToast(t('callbackBusyQueued'), 'warn'); return; }
  // Offline is not the end of it: the same ask can wait in their inbox and
  // ring them when they are back. Only the friends list used to offer that;
  // calling from history or a profile ended on a red error and nothing else.
  if (reason === 'offline' && canQueue && calledId) {
    offerCallBackLater(calledId);
    return;
  }
  if (reason === 'offline') showError(t('errOffline'));
  else if (reason === 'calls-off') showError(t('friendCallsOff'));
  else if (reason === 'busy') showError(t('errBusy'));
  else if (reason === 'blocked') showError(t('errBlocked'));
  else if (reason === 'rate') showError(t('errCallbackRate'));
  else if (reason === 'expired') showError(t('errCallbackExpired'));
  else showError(t('errCallbackFailed'));
});

async function offerCallBackLater(clientId) {
  const name = labelForClientId(clientId, personById(clientId).username) || t('someone');
  const yes = await showConfirm({
    title: 'callbackOfflineTitle', text: 'callbackOfflineAsk', textVars: { name },
    okKey: 'sendRequestLater', okClass: 'btn-primary',
  });
  if (!yes) return;
  socket.emit('call-back-request-later', { targetClientId: clientId });
}

socket.on('call-back-later-result', ({ ok, reason, targetClientId }) => {
  if (ok) {
    showToast(t('callbackLaterSent', { name: labelForClientId(targetClientId, personById(targetClientId).username) || t('someone') }), 'success');
    return;
  }
  const chip = targetClientId && friendsList.querySelector(`.friend-call-later-btn[data-id="${CSS.escape(targetClientId)}"]`);
  if (chip) {
    chip.textContent = t('sendRequestLater');
    chip.classList.remove('sent');
    chip.disabled = false;
  }
  showError(reason === 'blocked' ? t('errBlocked')
    : reason === 'calls-off' ? t('friendCallsOff')
    : reason === 'rate' ? t('errCallbackRate')
    : t('errCallbackFailed'));
});

socket.on('call-back-declined', ({ username }) => {
  clearOutgoingCallBack();
  abandonCallBack();
  showError(t('errDeclined', { name: username }));
});

socket.on('signal', (data) => {
  handleSignal(data);
});

// Our socket dropped mid-call and came back within the server's grace window:
// the pairing is ours again, on the new socket. The media may never have
// noticed; if it did, re-gather now that signalling works again.
// Presence under the call status: thin red while someone is offline, green
// for a moment once they are back.
let presenceEl = null;
let presenceTimer = null;
function showPresence(key, back) {
  clearTimeout(presenceTimer);
  if (!key) { if (presenceEl) presenceEl.remove(); presenceEl = null; return; }
  if (!presenceEl) {
    presenceEl = document.createElement('p');
    presenceEl.className = 'call-presence';
    presenceEl.setAttribute('role', 'status');
    subText.insertAdjacentElement('afterend', presenceEl);
  }
  const name = (currentPartner && currentPartner.username) || t('stranger');
  presenceEl.textContent = t(key, { name });
  presenceEl.classList.toggle('is-back', !!back);
  if (back) presenceTimer = setTimeout(() => showPresence(null), 3500);
}
socket.on('partner-away', ({ away } = {}) => {
  if (callState !== 'connected' && callState !== 'reconnecting') return;
  if (away) {
    showPresence(null);
    showPeerGone(currentPartner && currentPartner.username, true);
  } else {
    hidePeerGone();
    showPresence('chatPartnerBack', true);
  }
});
socket.on('disconnect', () => {
  if (callState === 'connected' || callState === 'reconnecting') showPresence('chatYouOffline');
});
socket.on('call-resumed', ({ pairId } = {}) => {
  if (typeof pairId === 'string') currentPairId = pairId;
  if (presenceEl) showPresence('chatYouBack', true);
  if (pc && !iceIsUp(pc)) { lastIceRestartAt = 0; attemptIceRestart(pc); }
});
// The other side's socket dropped and came back: same, from this end.
socket.on('partner-resumed', () => {
  hidePeerGone();
  if (pc && !iceIsUp(pc) && amCallInitiator) { lastIceRestartAt = 0; attemptIceRestart(pc); }
});

// A warning from the owner about this person's behaviour. The notice script
// loads only when one actually arrives.
let ownerWarningLoad = null;
socket.on('owner-warning', (w) => {
  if (!ownerWarningLoad) {
    ownerWarningLoad = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = '/owner-warning.js?v=2c8f1949a2';
      s.onload = resolve;
      s.onerror = () => { ownerWarningLoad = null; };
      document.head.appendChild(s);
    });
  }
  ownerWarningLoad.then(() => window.TalkLiveWarning && window.TalkLiveWarning.show(socket, w));
});

// The owner's reply to feedback this person sent; loaded only when one arrives.
let feedbackReplyLoad = null;
socket.on('feedback-reply', (r) => {
  if (!feedbackReplyLoad) {
    feedbackReplyLoad = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = '/feedback-reply.js?v=6827637846';
      s.onload = resolve;
      s.onerror = () => { feedbackReplyLoad = null; };
      document.head.appendChild(s);
    });
  }
  feedbackReplyLoad.then(() => window.TalkLiveFeedbackReply && window.TalkLiveFeedbackReply.show(socket, r));
});

// Post-call "how was it?" - the card loads only when first needed.
// (The automatic 'rate-prompt' card is disabled: no unsolicited popups.)
socket.on('partner-left', (info) => {
  showPresence(null);
  // Their connection dropped rather than them leaving: say so, by name, and
  // leave the door open instead of declaring the call over.
  const dropped = !!(info && info.reason === 'disconnected') && mediaConnected;
  if (dropped) showPeerGone(info.username || (currentPartner && currentPartner.username));
  else hidePeerGone();
  // Two very different endings arrive on this event, and treating them alike is
  // why people reported being "disconnected without ever getting connected":
  // the stranger hanging up mid-conversation, and a pairing whose media never
  // came up at all (the other side's connect watchdog fired first, so it moved
  // on before either of us heard anything). The second is not someone ending a
  // call on you - there was no call - so it must not show "your friend ended
  // the call" and must not drop the user out of their search. Read before
  // teardownPeer(), which clears mediaConnected.
  const neverConnected = (info && info.reason === 'failed') || !mediaConnected;
  const wasCallback = currentCallIsCallback;
  // A hang-up tone for a call that never had any audio just reads as a bug.
  if (!neverConnected) playHangupSound();
  const wasInGame = gameIsInProgress();
  teardownPeer();
  clearChat();
  // If a game was open, surface it there too (grayscale + red banner handled by
  // markGamePartnerGone) before resetting.
  if (wasInGame && typeof markGamePartnerGone === 'function') markGamePartnerGone();
  else if (typeof resetGame === 'function') resetGame();
  if (!isSearching) return;
  // The pairing never produced a call. The user is still mid-search as far as
  // they are concerned, so carry the search straight on to the next person -
  // regardless of the auto-connect setting, which is about what happens after a
  // conversation ends, not about abandoning a search that never started.
  if (neverConnected && !wasCallback) {
    setCallState('searching');
    setState('waiting');
    setConnection('orange', 'connSearching');
    setStatusText('statusFindingNew');
    setSubText('subHangTight');
    emitFindPartner();
    return;
  }
  // The partner ended the call. Show the single red "your friend ended the call"
  // message. Only keep hunting for a new person if auto-connect is on; otherwise
  // stop on the red message so the user isn't yanked into a new search.
  const silent = !!(info && info.reason === 'silence');
  const endedKey = dropped ? 'statusPartnerDropped' : silent ? 'statusSilenceEnded' : 'statusFriendEnded';
  const connKey = dropped ? 'connPartnerDropped' : 'connFriendEnded';
  if (autoCallEnabled && !wasCallback) {
    setCallState('searching');
    setState('waiting');
    setConnection('red', connKey);
    setStatusText(endedKey);
    setSubText('statusFindingNew');
    // The server answers the new search with 'waiting' within milliseconds,
    // which used to repaint "Looking for someone…" over this before anyone
    // could read it - the stranger simply vanished with no word of why.
    endedNoticeUntil = Date.now() + ENDED_NOTICE_MS;
    emitFindPartner();
    setTimeout(() => {
      if (!isSearching || callState !== 'searching') return;
      setConnection('orange', 'connSearching');
      setStatusText('statusSearching');
      setSubText('subHangTight');
    }, ENDED_NOTICE_MS);
  } else {
    isSearching = false;
    socket.emit('leave');
    setCallState('idle');
    setState('idle');
    setConnection('red', connKey);
    setStatusText(endedKey);
    setSubText(null);
  }
});

// --- Only active talk counts (spec section 10) -----------------------------------
// While a voice call is connected this device measures how long ITS OWN mic
// heard speech and reports it every 10 s as `voice-activity` { pairId, spokeMs }.
// The server pairs the two sides' reports to decide which seconds were really
// a conversation; a client that reports nothing earns no talk time. Text chats
// never get here (no media). The mic is read through an analyser, never recorded.
const VOICE_REPORT_MS = 10000;
const VOICE_LEVEL = 0.025;    // RMS (0..1) above which the mic counts as speech
const VOICE_HANG_MS = 350;    // speech continues this long after the level drops
const vad = { pair: null, stream: null, node: null, src: null, data: null, spoke: 0, last: 0, windowAt: 0, heardAt: 0 };
function vadReset() {
  if (vad.src) { try { vad.src.disconnect(); } catch (_) { /* already gone */ } }
  vad.pair = null; vad.stream = null; vad.node = null; vad.src = null; vad.data = null;
  vad.spoke = 0; vad.last = 0; vad.windowAt = 0; vad.heardAt = 0;
}
function vadStart() {
  vadReset();
  try {
    if (!visualizerCtx || visualizerCtx.state === 'closed') {
      visualizerCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    const track = localStream && localStream.getAudioTracks()[0];
    if (!track || track.readyState !== 'live') return;
    const src = visualizerCtx.createMediaStreamSource(new MediaStream([track]));
    const node = visualizerCtx.createAnalyser();
    node.fftSize = 1024;
    src.connect(node);
    vad.src = src; vad.node = node; vad.data = new Uint8Array(node.fftSize);
    vad.stream = localStream; vad.pair = currentPairId;
    vad.last = vad.windowAt = Date.now();
  } catch (_) { vadReset(); /* no Web Audio: nothing is reported, nothing is earned */ }
}
function vadTick() {
  const live = currentPairId && mediaConnected && localStream && socket.connected;
  if (!live) { if (vad.pair || vad.stream) vadReset(); return; }
  if (vad.pair !== currentPairId || vad.stream !== localStream || !vad.node) {
    vadStart();
    if (!vad.node) return;
  }
  const now = Date.now();
  // A throttled background tab ticks about once a second; count that as it is.
  const dt = Math.min(1500, now - vad.last);
  vad.last = now;
  const track = localStream.getAudioTracks()[0];
  if (track && track.enabled && !isMuted) {
    vad.node.getByteTimeDomainData(vad.data);
    let sum = 0;
    for (let i = 0; i < vad.data.length; i += 1) { const v = (vad.data[i] - 128) / 128; sum += v * v; }
    if (Math.sqrt(sum / vad.data.length) > VOICE_LEVEL) vad.heardAt = now;
  }
  if (now - vad.heardAt < VOICE_HANG_MS) vad.spoke += dt;
  if (now - vad.windowAt >= VOICE_REPORT_MS) {
    socket.emit('voice-activity', { pairId: currentPairId, spokeMs: Math.max(0, Math.min(VOICE_REPORT_MS, Math.round(vad.spoke))) });
    vad.spoke = 0;
    vad.windowAt = now;
  }
}
setInterval(vadTick, 100);

// "No one is talking": the server warns both sides, then ends the call after a
// minute unless someone speaks or taps Still here.
let silenceBanner = null;
let silenceTimer = null;
function silenceText(secs) {
  const m = Math.floor(secs / 60);
  const ss = String(secs % 60).padStart(2, '0');
  return mpText('silenceWarn', "No one's talking - call ends in {time}", { time: `${m}:${ss}` });
}
function hideSilenceWarning() {
  clearInterval(silenceTimer);
  silenceTimer = null;
  if (silenceBanner) silenceBanner.classList.add('hidden');
}
function showSilenceWarning(endsInMs) {
  if (!silenceBanner) {
    silenceBanner = document.createElement('div');
    silenceBanner.className = 'tl-silence hidden';
    silenceBanner.setAttribute('role', 'alert');
    silenceBanner.innerHTML = '<span class="tl-silence-text"></span><button type="button" class="tl-silence-btn"></button>';
    silenceBanner.querySelector('button').addEventListener('click', () => {
      socket.emit('still-here', { pairId: currentPairId });
      hideSilenceWarning();
    });
    callPanel.insertBefore(silenceBanner, callPanel.firstChild);
  }
  silenceBanner.querySelector('button').textContent = mpText('stillHere', 'Still here');
  const until = Date.now() + (Number(endsInMs) > 0 ? Math.min(Number(endsInMs), 60000) : 60000);
  const paint = () => {
    const left = Math.max(0, Math.ceil((until - Date.now()) / 1000) - 1);
    silenceBanner.querySelector('.tl-silence-text').textContent = silenceText(left);
  };
  paint();
  silenceBanner.classList.remove('hidden');
  clearInterval(silenceTimer);
  silenceTimer = setInterval(paint, 250);
}
socket.on('silence-warning', (info) => { if (mediaConnected) showSilenceWarning(info && info.endsInMs); });
socket.on('silence-cleared', hideSilenceWarning);
socket.on('partner-left', () => { hideSilenceWarning(); });

socket.on('partner-mic-state', (muted) => {
  orb.classList.toggle('muted-remote', muted);
  if (muted) {
    setSubText('subStrangerMuted');
  } else {
    setSubTextFading('subSayHi');
  }
});

socket.on('chat-message', ({ text, id, replyTo, gif, ts } = {}) => {
  if (!text && !gif) return;
  // Their message is the end of their typing. Left alone, the indicator ran
  // on under the bubble it had just announced until its own 3s timeout.
  typingIndicator.classList.add('hidden');
  clearTimeout(typingHideTimeout);
  addChatMessage(text || '', 'them', { id, replyTo, gif, ts });
  maybeContactTip(text);
  playMessageSound();
  vibrate(20);
  if (!chatOpen) {
    // Red numeric badge: "1" for the first unread, the running total after.
    setChatUnread(chatUnread + 1);
  } else {
    scrollChatToBottom();
  }
});

socket.on('disconnect', () => {
  socketConnected = false;
  refreshNetStatus();
  showError(t('errConnLost'));
  if (isSearching) setConnection('red', 'connDisconnected');
});

// Search watchdog. Deliberately does NOT re-send an acknowledged search:
// 'find-partner' resets the server's random-match fallback, so re-asserting a
// healthy search would keep pushing the fallback out of reach and make matching
// worse, not better. It only fires for a search the server never answered.
setInterval(() => {
  if (!searchAcked && isSearching && callState === 'searching' && socket.connected) {
    emitFindPartner();
  }
}, 4000);

socket.on('connect', () => {
  socketConnected = true;
  refreshNetStatus();
  clearError();
  if (isSearching) setConnection('orange', 'connReconnecting');
  // Re-register on every (re)connect so the server always has a live socket
  // for this clientId, and so friends/notifications resync after being offline.
  // Mid-call it also lets the server hand the call back, or say it ended.
  const inCall = callState === 'connected' || callState === 'reconnecting';
  if (lastRegisterPayload) socket.emit('register', { ...lastRegisterPayload, pairId: inCall && currentPairId ? currentPairId : undefined });
  // Silently re-authenticate with the durable session token so the account
  // survives page reloads, dropped sockets and server deploys.
  if (sessionToken) socket.emit('resume-session', { token: sessionToken });
  // Mobile browsers drop the socket when backgrounded or when the screen goes
  // off, and a deploy drops every socket at once. The server queue is keyed by
  // socket id, so the old search died with the old socket: without re-entering
  // the queue here the user waits forever on a search the server has never
  // heard of. This used to be gated on auto-connect being on, which is off by
  // default - so most people who lost a socket mid-search simply never matched
  // again. It is not an auto-connect feature: it resumes a search the user
  // started themselves and has not cancelled.
  //
  // Clearing the ack is what actually restarts the search: the watchdog above
  // re-sends 'find-partner' a moment later, by which time the 'register' just
  // emitted has landed and the new socket has a profile to search with.
  if (isSearching && callState !== 'connected') searchAcked = false;
});

// --- Language switching: re-render every dynamic (JS-generated) piece of UI.
// Static HTML is handled by applyI18n() in i18n.js via data-i18n attributes;
// this covers text that was set from JS with t() and needs a fresh render.
window.addEventListener('i18n-changed', () => {
  renderVoiceCheck();
  renderPrefLangOptions();
  if (filtersReady) syncFilterReadout();
  if (lastStatusMsg) statusText.textContent = t(lastStatusMsg.key, lastStatusMsg.vars);
  if (lastSubMsg) subText.textContent = t(lastSubMsg.key, lastSubMsg.vars);
  if (lastConn) connectionLabel.textContent = t(lastConn.labelKey);
  // Re-render the single Call button's label in its current mode.
  setButtonMode(callMainBtn.dataset.mode || 'call');
  refreshNetStatus();
  syncChatHeader();

  renderNotifications(); // also re-renders the friends list + badges
  renderHistory();
  renderRailOnline();
  renderAccountState();
  syncAuthTitle();
  if (authPageIsOpen() && signupPwMeter) renderPasswordMeter();
  includeCountryWidget.renderChips();
  excludeCountryWidget.renderChips();
  renderInterestTags();
  refreshAnimalLabels();
  if (currentPartner && !partnerCard.classList.contains('hidden')) renderPartnerAnimal(currentPartner.animal, currentPartner.character, currentPartner.premium, currentPartner.bundle);

  if (activeFriendChatId) {
    friendChatTitle.textContent = friendChatName(activeFriendChatId) || t('chat');
    renderFriendChatMessages();
  }
});

// A direct load of /call (bookmark, refresh, share) has no live session to
// resume - send the URL back to the landing page without adding a history
// entry, so the back button still behaves normally. An invite link is the one
// exception: it's a legitimate fresh entry point, so keep it on /call.
if (location.pathname === '/call' && !pendingInviteToken) {
  history.replaceState(history.state, '', '/');
} else if (pendingInviteToken) {
  history.replaceState(history.state, '', '/call');
} else if (AUTH_PATH_RE.test(location.pathname)) {
  // Landed on /login or /signup directly. Already signed in, there is nothing
  // to do there: go home, without leaving the page in the history.
  if (accountNickname) {
    history.replaceState(history.state, '', '/');
    document.documentElement.classList.remove('auth-route');
  } else {
    openAuthPage(location.pathname.startsWith('/signup') ? 'signup' : 'login');
  }
} else if (location.pathname === '/settings') {
  // Landed on /settings directly - a bookmark, a reload, a shared link. The
  // URL is already right, so the screen is opened in place without pushing a
  // second entry, and Back leaves for the home screen.
  if (new URLSearchParams(location.search).get('from') === 'chat') returnToChatAfter = 'settings';
  history.replaceState({ settings: true }, '', '/settings');
  openAppSettings();
}

// Where a push notification and the manifest's Friends shortcut both land.
// Without this the notification opens the app but not the message that
// prompted it, which is the whole reason the person tapped. Returns whether
// the link was one of these.
function openSocialDeepLink(params) {
  const open = params.get('open');
  if (open === 'friends' || open === 'requests') {
    closeSidePanel(friendChatModal, friendChatOverlay);
    closeSidePanel(friendProfileModal, friendProfileOverlay);
    openSidePanel(friendsDropdown, friendsOverlay);
    showFriendsTab(open === 'requests' ? 'requests' : 'friends');
    return true;
  }
  // "Call" from the text app (/chat): voice lives here, so it lands here and
  // starts ringing them straight away, with the usual Calling screen.
  const callWho = open === 'call' ? params.get('with') : null;
  if (callWho && /^[A-Za-z0-9_-]{8,64}$/.test(callWho)) {
    const ringWhenKnown = () => requestCallBack(callWho, friendChatName(callWho) || t('stranger'));
    if (friendsSynced) ringWhenKnown();
    else socket.once('state-sync', () => setTimeout(ringWhenKnown, 0));
    return true;
  }
  // Answer from /chat's ringing card.
  const answerFrom = open === 'answer' ? params.get('from') : null;
  if (answerFrom && /^[A-Za-z0-9_-]{8,64}$/.test(answerFrom)) {
    const answerWhenKnown = () => {
      pendingCallBackName = friendChatName(answerFrom) || t('stranger');
      acceptCallBack(answerFrom);
    };
    if (friendsSynced) answerWhenKnown();
    else socket.once('state-sync', () => setTimeout(answerWhenKnown, 0));
    return true;
  }
  // A message notification opens that conversation. The lists that say who
  // this user may message arrive with the first state-sync, so it waits for
  // that (once) rather than opening a chat the server would refuse.
  const chatWith = open === 'chat' ? params.get('with') : null;
  if (!chatWith || !/^[A-Za-z0-9_-]{8,64}$/.test(chatWith)) return false;
  const openWhenKnown = () => {
    if (canMessage(chatWith)) openFriendChat(chatWith);
    else {
      openSidePanel(friendsDropdown, friendsOverlay);
      showFriendsTab('friends');
    }
  };
  if (friendsSynced) openWhenKnown();
  else socket.once('state-sync', () => setTimeout(openWhenKnown, 0));
  return true;
}

// A notification tapped while the app is already open is handed over by the
// service worker instead of reloading the tab - a reload would drop whatever
// call was going on in it.
if (navigator.serviceWorker) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    const data = e.data || {};
    if (data.type !== 'tl-open' || typeof data.url !== 'string') return;
    try {
      const url = new URL(data.url, location.origin);
      if (url.origin === location.origin) openSocialDeepLink(url.searchParams);
    } catch (_) { /* malformed - ignore */ }
  });
}

// Deep link from the SEO landing pages: /?mode=chat sends the visitor straight
// to the dedicated text-chat app.
try {
  const params = new URLSearchParams(location.search);
  if (params.get('mode') === 'chat') {
    location.replace('/chat');
  }
  // ?interest=english (from /practice-english-speaking): add that quick-pick
  // interest before the search starts. Only quick-pick values are accepted.
  const deepInterest = String(params.get('interest') || '').toLowerCase();
  if (QUICK_INTERESTS.includes(deepInterest)) {
    const current = appliedFilters.interests || [];
    if (!current.some((i) => String(i).toLowerCase() === deepInterest)) {
      appliedFilters = Object.assign({}, appliedFilters, { interests: [deepInterest].concat(current) });
      persistAppliedFilters();
      syncFilterDraftUiFromApplied();
      if (socket.connected) registerProfile();
    }
  }
  // ?deck=wyr&q=12 from a /play game page: the call opens on that game.
  const deepDeck = String(params.get('deck') || '').toLowerCase();
  if (/^(wyr|tot|cs|deep|nhie)$/.test(deepDeck)) playIntent = { deck: deepDeck, q: Number(params.get('q')) || 0 };
  // Arrivals through the games' distribution, counted against their
  // experiment: a widget's or the API credit's link, or a shared question.
  const arrival = String(params.get('utm_source') || '').toLowerCase();
  if (arrival === 'embed') trackGrowthEvent('xp_embed_cta');
  else if (arrival === 'api') trackGrowthEvent('xp_api_land');
  else if (arrival === 'share') trackGrowthEvent('xp_share-q_land');
  // ?talk=1: the visitor already pressed "Tap to Talk" on a landing page, so
  // start the call flow instead of showing them a second button to press. The
  // same gates run (age consent, avatar, mic explainer); only the repeat tap
  // is gone - the voice twin of /chat?go=1.
  if (params.get('talk') === '1') {
    history.replaceState(history.state, '', '/');
    setTimeout(() => { if (!startBtn.disabled) startBtn.click(); }, 0);
  }
  if (openSocialDeepLink(params)) history.replaceState(history.state, '', '/');
  if (params.get('open') === 'post') {
    const pid = params.get('id');
    history.replaceState(history.state, '', '/');
    if (pid && /^[A-Za-z0-9_-]{1,40}$/.test(pid)) setTimeout(() => openPostFromNotice(pid), 0);
  }
  // The account screens live here, so /chat's Settings rows link to them
  // rather than the chat app carrying its own copy of the account stack.
  const open = params.get('open');
  if (open === 'account') {
    // Old links to the account dialog: the pages have their own URLs now.
    history.replaceState(history.state, '', params.get('tab') === 'login' ? '/login' : '/signup');
    if (accountNickname) history.replaceState(history.state, '', '/');
    else openAuthPage(params.get('tab') === 'login' ? 'login' : 'signup');
  } else if (open === 'shop') {
    openShop();
    history.replaceState(history.state, '', '/');
  } else if (open === 'billing') {
    openBilling();
    history.replaceState(history.state, '', '/');
  } else if (open === 'profile') {
    // Your face on /chat: the same profile sheet as the one here.
    if (params.get('from') === 'chat') returnToChatAfter = 'profile';
    renderAccountState();
    openMyProfile();
    history.replaceState(history.state, '', '/');
  } else if (open === 'feedback' && feedbackModal) {
    if (feedbackInput) feedbackInput.value = '';
    openModal(feedbackModal);
    history.replaceState(history.state, '', '/');
  }
} catch (e) { /* very old browser without URLSearchParams - ignore */ }

// One line saying what just happened on the page before this one - "Welcome
// back", "You are logged out" - so arriving home reads as the end of that
// step rather than an unexplained reload.
try {
  const flash = sessionStorage.getItem('talklive_flash');
  if (flash) {
    sessionStorage.removeItem('talklive_flash');
    setTimeout(() => showToast(flash), 350);
  }
} catch (_) { /* private mode */ }

// Initial state: the Tap-to-Talk landing, a green idle Call button ready for
// when the call screen opens, and the auto-connect control showing whatever
// the setting actually is - which, unless it has been turned off, is on.
autoCallCheckbox.checked = autoCallEnabled;
renderAcceptCalls();
renderSettingsProfileRow();
setCallState('idle');
setState('idle');
setStatusText('statusIdle');
setSubText('subIdle');
refreshNetStatus();

// --- Premium (TalkLive Plus) -------------------------------------------------
// Free-tier limits arrive from the server with every register; premium users
// (who upgrade via /pricing) get everything unlocked. The server enforces
// all limits - this state only drives the UI.
let isPremiumUser = false;
let premiumInfoState = { source: null, renews: false, state: 'none', until: null };
let freeLimits = { countries: 2, interests: 2 };

// Now that the free limits and the premium flag exist, the filters panel can
// say what it is set to. From here on every change refreshes it (see the note
// in renderChips); this is just the first paint.
filtersReady = true;
syncFilterReadout();
renderInterestCapNote();
updateFiltersBadge();
renderFilterPresets();
{ const hs = document.getElementById('homeFilterSummary'); if (hs) hs.addEventListener('click', () => { const b = document.getElementById('filtersBtn'); if (b) b.click(); }); }

socket.on('premium-status', (status = {}) => {
  const { premium, limits, expiresAt, source, renews, state } = status;
  const plusJustEnded = isPremiumUser && !premium;
  isPremiumUser = !!premium;
  // The server also reports the effective cover and face; take them at once.
  ingestOwnExtras(status);
  // Plus covers go the moment Plus does. A Plus face does too when the end
  // happens in front of us; right after signing in the first answer is the
  // guest's (free) one, so there the face waits for the deferred check below.
  dropPlusCover();
  if (plusJustEnded) dropPlusFace(status.look);
  premiumInfoState = { source: source || null, renews: !!renews, state: state || (premium ? 'active' : 'none'), until: expiresAt || null };
  if (billingModal && !billingModal.classList.contains('hidden')) renderBilling();
  renderFilterSummary();
  premiumUntil = premium ? expiresAt || null : null;
  if (limits) {
    freeLimits = {
      countries: limits.countries || 2,
      interests: limits.interests || 2,
    };
  }
  // Deferred: signing in can re-register under the account's profile, and the
  // first answer (the guest's, free) is followed a moment later by the real
  // one. Trimming on the first would throw away a Plus member's filters.
  clearTimeout(dropLockedFiltersTimer);
  if (!isPremiumUser) dropLockedFiltersTimer = setTimeout(() => {
    dropLockedFilters();
    dropPlusFace(status.look);
    // A Plus theme left over from an ended subscription goes back to Dark.
    if (!isPremiumUser && PLUS_THEMES.includes(currentTheme)) { applyTheme('dark'); syncDrawerTheme(); }
  }, 4000);
  updatePremiumUi();
});
let dropLockedFiltersTimer = null;

// Filters saved while Plus was active (or on another tab) outlive it here, but
// the server ignores them on the free tier - so the panel said "Women in Japan,
// Korea and Brazil" while matching used anyone from the first two. Bring the
// saved filters down to what actually applies, and say so once.
function dropLockedFilters() {
  if (isPremiumUser) return;
  const cap = freeLimits.countries;
  const inc = appliedFilters.includeCountries || [];
  const exc = appliedFilters.excludeCountries || [];
  const ints = appliedFilters.interests || [];
  const intCap = freeLimits.interests || 2;
  const genderLocked = appliedFilters.prefGender && appliedFilters.prefGender !== 'any';
  if (!genderLocked && inc.length <= cap && exc.length <= cap && ints.length <= intCap) return;
  appliedFilters = Object.assign({}, appliedFilters, {
    prefGender: 'any',
    includeCountries: inc.slice(0, cap),
    excludeCountries: exc.slice(0, cap),
    interests: ints.slice(0, intCap),
  });
  persistAppliedFilters();
  syncFilterDraftUiFromApplied();
  showToast(t('filtersTrimmedFree'), 'plus');
}

function updatePremiumUi() {
  // "👑 Premium" locks/hints show only on the free tier.
  document.querySelectorAll('.premium-lock').forEach((el) => el.classList.toggle('hidden', isPremiumUser));
  document.documentElement.classList.toggle('tl-free', !isPremiumUser);
  if (filtersReady) { syncFilterReadout(); renderInterestCapNote(); }
}
updatePremiumUi();

// Plus upgrade moments (public/plus-moments.js) load once the page is idle:
// nothing in them is needed to talk, and the dialog below works without them.
window.addEventListener('load', () => setTimeout(() => {
  const s = document.createElement('script');
  s.src = '/plus-moments.js?v=c74ce7e23b';
  s.async = true;
  document.head.appendChild(s);
}, 3000), { once: true });

// The one Plus popup (public/plus-app-popup.js, lazy-loaded): every locked
// feature on the site opens it and nothing else. Plus is sold only in the
// Android app (not on Google Play yet), so the popup is a launch waitlist.
let plusPopupLoad = null;
function openPlusPopup() {
  if (window.TalkLivePlusPopup) { window.TalkLivePlusPopup.open(); return; }
  if (!plusPopupLoad) {
    plusPopupLoad = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '/plus-app-popup.js?v=5b49f5f988';
      s.async = true;
      s.onload = resolve;
      s.onerror = () => { plusPopupLoad = null; reject(new Error('plus popup')); };
      document.head.appendChild(s);
    });
  }
  plusPopupLoad.then(() => window.TalkLivePlusPopup.open()).catch(() => { location.href = '/pricing'; });
}
window.tlPlusPopup = openPlusPopup;
// Message and perk are kept by the callers; the popup is the same for all.
function showPremiumUpsell() {
  trackGrowthEvent('premium_upsell_view');
  openPlusPopup();
}
window.showPremiumUpsell = showPremiumUpsell;
// Any link to the pricing/Plus page from inside the app opens the popup
// instead (Plus is not sold on the web). The footer's plain "Pricing" link is
// a page link and stays.
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a[href^="/pricing"], [data-plus-popup]');
  if (!a || a.classList.contains('link-btn') || e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  showPremiumUpsell();
}, true);

// Gender preference is premium-only. Intercept taps on Male/Female in the
// capture phase so the pill never flips for free users.
prefGenderGroup.addEventListener('click', (e) => {
  const pill = e.target.closest('.pill');
  if (!pill || isPremiumUser || pill.dataset.value === 'any') return;
  e.stopPropagation();
  e.preventDefault();
  showPremiumUpsell(t('premiumGenderLocked'), 'gender');
}, true);

// --- "James from UK is online" - friend came online notification -------------
socket.on('friend-online', ({ clientId, username, countryCode, country } = {}) => {
  // Same 'XX' / 'Unknown' guard as the match line: no place is better than a
  // placeholder, and the toast already has a no-country wording.
  const where = (countryCode && countryCode !== 'XX') ? (getCountryName(countryCode) || country || '') : '';
  // A friend you renamed comes online under the name you gave them.
  const name = labelForClientId(clientId, username);
  // Every friend coming online, every time, was the noisiest pop-up in the app.
  // Only pinned friends announce themselves, and never over a conversation.
  const friend = personById(clientId);
  if (!friend || !friend.pinned || currentPartner) return;
  // Tap the toast to ring them.
  showToast(where ? t('friendOnlineToast', { name, country: where }) : t('friendOnlineToastNoCountry', { name }), 'social',
    () => requestCallBack(clientId, name));
  vibrate([30, 40, 30]);
});

// Streaks, passport, who liked you, undo skip (engage.js). Not needed to place
// a call, so it loads once the page is up and stays out of the first paint.
window.addEventListener('load', () => {
  const s = document.createElement('script');
  s.src = '/engage.js?v=96f43beb8e';
  s.async = true;
  document.head.appendChild(s);
});

// The same posts under the call screen's safety note: mounted the first time
// the call screen opens, loaded once, never polled.
function mountCallPosts() {
  const section = document.getElementById('tlCallPosts');
  if (!section || section.dataset.mounted) return;
  loadLazyScript('posts', '/posts.js?v=d339cd3b20').then(() => window.TalkLivePosts.mount(section, { poll: false, kind: 'post' }), () => {});
}

// A reply notification: load the home feed now if it is not yet, then open
// that post's comments and scroll to it.
function openPostFromNotice(postId) {
  const section = document.getElementById('tlPosts');
  if (!section || !postId) return;
  loadLazyScript('posts', '/posts.js?v=d339cd3b20').then(() => {
    window.TalkLivePosts.mount(section, { kind: 'post', launchCard: true });
    if (section.tlOpenPost) section.tlOpenPost(postId);
  }, () => {});
}

// --- "From TalkLive" posts: right under the Talk / Chat buttons. posts.js is
// fetched once the page is idle, so it never competes with the first paint. ---
{
  const section = document.getElementById('tlPosts');
  if (section) {
    const go = () => loadLazyScript('posts', '/posts.js?v=d339cd3b20').then(() => window.TalkLivePosts.mount(section, { kind: 'post', launchCard: true }), () => { section.classList.remove('tl-posts-wait'); section.hidden = true; });
    window.addEventListener('load', () => { (window.requestIdleCallback || ((f) => setTimeout(f, 300)))(go, { timeout: 2500 }); });
  }
}
