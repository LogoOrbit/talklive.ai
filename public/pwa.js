/*
 * TalkLive PWA + referral capture. Loads on every page (marketing pages
 * included), so it is deliberately small, dependency-free and does nothing that
 * could interfere with a page's own scripts.
 *
 * Four jobs:
 *
 * 1. Capture ?ref= on arrival. A referral click usually lands on a marketing
 *    page, not the app, and the visitor has no clientId until they register -
 *    so the code is parked in localStorage here and read by app.js later.
 * 2. Register the service worker, which is what makes the site installable and
 *    what receives push notifications.
 * 3. Offer "Add to home screen" - but only to someone who has come back, never
 *    on a first visit. A first-time visitor has not decided they want this yet,
 *    and the prompt is spendable exactly once.
 * 4. Ask for notification permission - and only after the user has a reason to
 *    say yes. See maybeAskForPush.
 * 5. The "Get email updates" footer form, and 6. the Chat Support bubble.
 *
 * The order matters: an install/notification prompt shown too early is not just
 * ignored, it is *denied*, and a denial is close to permanent. So both are
 * gated on evidence the person actually wants the product.
 */
(function () {
  'use strict';

  var VISIT_KEY = 'tl_visits';
  var INSTALL_DISMISSED_KEY = 'tl_install_dismissed_at';
  var PUSH_ASKED_KEY = 'tl_push_asked_at';
  var REF_KEY = 'tl_ref_code';

  function readLS(key, fallback) {
    try { var v = localStorage.getItem(key); return v === null ? fallback : v; } catch (_) { return fallback; }
  }
  function writeLS(key, value) {
    try { localStorage.setItem(key, value); } catch (_) {}
  }

  // --- 1. Referral capture ---------------------------------------------------

  try {
    var ref = new URLSearchParams(location.search).get('ref');
    // 'invite' is the legacy untracked value used by older shared links; it
    // names no owner, so storing it would only stop a real code arriving later.
    if (ref && ref !== 'invite' && /^[A-Z0-9]{4,16}$/i.test(ref)) {
      // First code wins for the life of this browser, matching the server's
      // first-claim-wins rule - otherwise the last link someone clicked would
      // silently reassign credit for a user who arrived through someone else.
      if (!readLS(REF_KEY, '')) writeLS(REF_KEY, ref.toUpperCase());
    }
  } catch (_) {}

  // --- 2. Service worker -----------------------------------------------------

  var swReady = null;
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    // After load, not during: registration competes with the page's own
    // resources otherwise, and this is never on the critical path.
    window.addEventListener('load', function () {
      swReady = navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () { return null; });
    });
  } else if ('serviceWorker' in navigator && location.hostname === 'localhost') {
    window.addEventListener('load', function () {
      swReady = navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () { return null; });
    });
  }

  var visits = Number(readLS(VISIT_KEY, '0')) || 0;
  visits += 1;
  writeLS(VISIT_KEY, String(visits));

  // --- 3. Install prompt -----------------------------------------------------

  var deferredPrompt = null;

  window.addEventListener('beforeinstallprompt', function (e) {
    // Suppress Chrome's own mini-infobar so the prompt can be shown at a moment
    // the user is receptive rather than the moment the page loads.
    e.preventDefault();
    // Kept for the menu: the install card is no longer shown on its own.
    deferredPrompt = e;
  });

  window.addEventListener('appinstalled', function () {
    deferredPrompt = null;
    removeCard('tlInstallCard');
    track('pwa_installed');
  });

  function maybeShowInstallCard() {
    if (!deferredPrompt) return;
    // Second visit onwards only. Someone who has come back once has shown more
    // intent than any first-visit heuristic can.
    if (visits < 2) return;
    var dismissed = Number(readLS(INSTALL_DISMISSED_KEY, '0')) || 0;
    if (Date.now() - dismissed < 14 * 24 * 60 * 60 * 1000) return;
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return;

    showCard({
      id: 'tlInstallCard',
      title: text('installTitle', 'Add TalkLive to your home screen'),
      body: text('installBody', 'One tap to open, and it works like an app.'),
      confirm: text('installBtn', 'Install'),
      dismiss: text('installLater', 'Not now'),
      onConfirm: function () {
        var prompt = deferredPrompt;
        deferredPrompt = null;
        if (!prompt) return;
        track('pwa_install_click');
        prompt.prompt();
      },
      onDismiss: function () { writeLS(INSTALL_DISMISSED_KEY, String(Date.now())); },
    });
  }

  // --- 4. Push permission ----------------------------------------------------

  /**
   * Ask for notification permission - called by app.js only after the user has
   * done something that makes notifications obviously useful (adding a friend,
   * or being sent a message). Never on page load: a permission prompt with no
   * context is denied, and Chrome's denials do not expire.
   */
  function maybeAskForPush(reason) {
    // In the mobile app, notifications are the app's own (public/native.js).
    var cap = window.Capacitor;
    if (cap && cap.isNativePlatform && cap.isNativePlatform()) {
      return window.TalkLiveNative ? window.TalkLiveNative.askForPush() : undefined;
    }
    if (!('Notification' in window) || !('PushManager' in window)) return;
    if (Notification.permission === 'granted') { enablePush(reason); return; }
    if (Notification.permission !== 'default') return;
    var asked = Number(readLS(PUSH_ASKED_KEY, '0')) || 0;
    if (Date.now() - asked < 30 * 24 * 60 * 60 * 1000) return;

    fetch('/push/key').then(function (r) { return r.json(); }).then(function (cfg) {
      if (!cfg || !cfg.enabled || !cfg.key) return;
      showCard({
        id: 'tlNotifyCard',
        title: text('notifyTitle', 'Get notified about messages and calls'),
        body: text('notifyBody', 'Messages, friend requests, calls, and when the friends you talk to most come online. Never marketing.'),
        confirm: text('notifyBtn', 'Turn on'),
        dismiss: text('notifyLater', 'No thanks'),
        onConfirm: function () {
          writeLS(PUSH_ASKED_KEY, String(Date.now()));
          // The browser's own dialog only appears after this soft prompt, so a
          // "no thanks" here costs nothing and can be asked again later.
          subscribe(cfg.key, reason);
        },
        onDismiss: function () { writeLS(PUSH_ASKED_KEY, String(Date.now())); },
      });
    }).catch(function () {});
  }

  function urlBase64ToUint8Array(base64) {
    var padding = '='.repeat((4 - (base64.length % 4)) % 4);
    var raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function enablePush(reason) {
    return fetch('/push/key').then(function (r) { return r.json(); }).then(function (cfg) {
      return cfg && cfg.enabled && cfg.key ? subscribe(cfg.key, reason) : false;
    }).catch(function () { return false; });
  }
  window.TalkLivePush = { enable: enablePush };

  function subscribe(vapidKey, reason) {
    if (!('serviceWorker' in navigator)) return Promise.resolve(false);
    return navigator.serviceWorker.ready.then(function (reg) {
      return reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      });
    }).then(function (sub) {
      var ids = window.TalkLiveIdentity && window.TalkLiveIdentity();
      if (!ids || !ids.clientId || !ids.identityToken) return;
      return fetch('/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: ids.clientId,
          identityToken: ids.identityToken,
          subscription: sub.toJSON(),
        }),
      }).then(function () {
        track('push_optin');
        return true;
      });
    }).catch(function () { return false; });
  }

  // --- Shared card UI --------------------------------------------------------

  function text(key, fallback) {
    try {
      return (typeof window.t === 'function' && window.t(key) !== key) ? window.t(key) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function track(event) {
    // Only the fixed vocabulary the server accepts; anything else is a 400 and
    // deliberately not retried.
    fetch('/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: event }),
      keepalive: true,
    }).catch(function () {});
  }

  function removeCard(id) {
    var el = document.getElementById(id);
    if (el) el.remove();
  }

  function showCard(opts) {
    if (document.getElementById(opts.id)) return;
    var card = document.createElement('div');
    card.id = opts.id;
    card.className = 'pwa-prompt';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-live', 'polite');

    var h = document.createElement('h3');
    h.textContent = opts.title;
    var p = document.createElement('p');
    p.textContent = opts.body;
    var actions = document.createElement('div');
    actions.className = 'pwa-prompt-actions';
    var yes = document.createElement('button');
    yes.type = 'button';
    yes.className = 'pwa-prompt-yes';
    yes.textContent = opts.confirm;
    var no = document.createElement('button');
    no.type = 'button';
    no.className = 'pwa-prompt-no';
    no.textContent = opts.dismiss;

    // textContent everywhere above rather than innerHTML: none of this is
    // user-supplied today, but a prompt built by string concatenation is how it
    // stops being true later.
    actions.appendChild(no);
    actions.appendChild(yes);
    card.appendChild(h);
    card.appendChild(p);
    card.appendChild(actions);

    function close() {
      card.classList.remove('show');
      setTimeout(function () { card.remove(); }, 300);
    }
    no.addEventListener('click', function () { close(); if (opts.onDismiss) opts.onDismiss(); });
    yes.addEventListener('click', function () { close(); if (opts.onConfirm) opts.onConfirm(); });

    document.body.appendChild(card);
    requestAnimationFrame(function () { card.classList.add('show'); });
  }

  // 5. "Get email updates" row in the page footer. Double opt-in on the server
  //    (POST /subscribe mails a confirmation link), so nothing joins the list
  //    until its owner clicks that link. Hidden once this browser has signed up.
  var SUB_KEY = 'tl_subscribed_at';
  function addSubscribeForm() {
    var footer = document.querySelector('footer');
    if (!footer || footer.querySelector('[data-subscribe]')) return;
    try { if (localStorage.getItem(SUB_KEY)) return; } catch (_) { /* storage blocked */ }

    var form = document.createElement('form');
    form.setAttribute('data-subscribe', '');
    form.setAttribute('novalidate', '');
    form.style.cssText = 'box-sizing:border-box;width:100%;max-width:420px;margin:14px auto 4px;padding:0 12px;font-size:14px;line-height:1.5;color:inherit;text-align:center';
    var label = document.createElement('label');
    label.htmlFor = 'tlSubEmail';
    label.textContent = 'Get the occasional email from TalkLive';
    label.style.cssText = 'display:block;font-weight:600;margin-bottom:6px';
    var row = document.createElement('div');
    row.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;justify-content:center';
    var input = document.createElement('input');
    input.type = 'email';
    input.id = 'tlSubEmail';
    input.name = 'email';
    input.required = true;
    input.autocomplete = 'email';
    input.placeholder = 'you@example.com';
    input.style.cssText = 'flex:1 1 160px;min-width:0;padding:9px 12px;border-radius:999px;border:1px solid rgba(127,127,127,.45);background:transparent;color:inherit;font:inherit;font-size:16px';
    // Honeypot: hidden from people, filled in by naive bots.
    var hp = document.createElement('input');
    hp.type = 'text';
    hp.name = 'website';
    hp.tabIndex = -1;
    hp.autocomplete = 'off';
    hp.setAttribute('aria-hidden', 'true');
    hp.style.cssText = 'position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;opacity:0';
    var btn = document.createElement('button');
    btn.type = 'submit';
    btn.textContent = 'Sign up';
    btn.style.cssText = 'flex:none;padding:9px 16px;border-radius:999px;border:0;background:#15803d;color:#fff;font:inherit;font-weight:700;cursor:pointer';
    var note = document.createElement('div');
    note.textContent = 'No spam. Unsubscribe anytime.';
    note.style.cssText = 'margin-top:6px;font-size:12px;opacity:.7';
    note.setAttribute('aria-live', 'polite');

    row.appendChild(input);
    row.appendChild(btn);
    form.appendChild(label);
    form.appendChild(row);
    form.appendChild(hp);
    form.appendChild(note);

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var email = input.value.trim();
      if (!/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email)) {
        note.textContent = 'Please enter a valid email address.';
        input.focus();
        return;
      }
      btn.disabled = true;
      note.textContent = 'Sending…';
      fetch('/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email, website: hp.value, source: location.pathname }),
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (!r.ok) throw new Error(d.error || 'Something went wrong. Please try again.');
        });
      }).then(function () {
        try { localStorage.setItem(SUB_KEY, String(Date.now())); } catch (_) { /* storage blocked */ }
        row.remove();
        label.textContent = 'Almost done ✉️';
        note.textContent = 'Check your inbox and tap the link to confirm.';
      }).catch(function (err) {
        btn.disabled = false;
        note.textContent = (!(err instanceof TypeError) && err.message) || 'Something went wrong. Please try again.';
      });
    });

    var slot = footer.querySelector('[data-subscribe-slot]');
    var social = footer.querySelector('[data-social]');
    if (slot) slot.appendChild(form);
    else if (social) footer.insertBefore(form, social);
    else footer.appendChild(form);
  }
  addSubscribeForm();

  // 5b. "Coming sooner than you expect": every link to the app's Play Store
  //     page (and anything marked data-play-soon) opens this card instead,
  //     until the app is public. Set APP_LIVE to true on launch day and the
  //     links go straight to Google Play again.
  var APP_LIVE = false;
  var soonEl = null;
  function soonCss() {
    if (document.getElementById('tlSoonCss')) return;
    var st = document.createElement('style');
    st.id = 'tlSoonCss';
    st.textContent = ''
      + '.tl-soon{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(5,8,18,.72);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);opacity:0;transition:opacity .25s ease;font-family:inherit}'
      + '.tl-soon.show{opacity:1}'
      + '.tl-soon-card{position:relative;width:100%;max-width:400px;box-sizing:border-box;padding:34px 26px 24px;border-radius:24px;text-align:center;color:#eef1fb;background:linear-gradient(160deg,#18213d,#0d1326);border:1px solid rgba(255,255,255,.1);box-shadow:0 30px 80px -20px rgba(0,0,0,.7);overflow:hidden;transform:translateY(24px) scale(.94);transition:transform .45s cubic-bezier(.2,1.3,.4,1)}'
      + '.tl-soon.show .tl-soon-card{transform:none}'
      + '.tl-soon-x{position:absolute;top:10px;right:12px;width:34px;height:34px;border:0;border-radius:50%;background:rgba(255,255,255,.08);color:#cfd5e6;font-size:20px;line-height:1;cursor:pointer}'
      + '.tl-soon-x:hover{background:rgba(255,255,255,.16)}'
      + '.tl-soon-stage{position:relative;width:120px;height:120px;margin:0 auto 14px}'
      + '.tl-soon-ring{position:absolute;inset:0;border-radius:50%;border:2px solid rgba(78,161,255,.35);animation:tlSoonRing 2.2s ease-out infinite}'
      + '.tl-soon-ring.r2{animation-delay:.73s}.tl-soon-ring.r3{animation-delay:1.46s}'
      + '.tl-soon-logo{position:absolute;inset:26px;display:grid;place-items:center;border-radius:22px;background:#0b0f1a;border:1px solid rgba(255,255,255,.12);animation:tlSoonPop .7s cubic-bezier(.2,1.6,.4,1) both,tlSoonFloat 3s ease-in-out .7s infinite}'
      + '.tl-soon-logo svg{width:38px;height:42px}'
      + '.tl-soon-spark{position:absolute;width:7px;height:7px;border-radius:50%;opacity:0;animation:tlSoonSpark 1.8s ease-out infinite}'
      + '.tl-soon-h{margin:0;font-size:27px;line-height:1.15;font-weight:800;letter-spacing:-.02em}'
      + '.tl-soon-h span{display:inline-block;opacity:0;transform:translateY(14px);animation:tlSoonWord .5s cubic-bezier(.2,1.2,.4,1) forwards}'
      + '.tl-soon-h em{font-style:normal;background:linear-gradient(90deg,#00d7fe,#4ea1ff,#00f076);-webkit-background-clip:text;background-clip:text;color:transparent}'
      + '.tl-soon-p{margin:12px 0 18px;color:#a9b1c7;font-size:15px;line-height:1.5;opacity:0;animation:tlSoonFade .5s ease .9s forwards}'
      + '.tl-soon-form{display:flex;gap:8px;opacity:0;animation:tlSoonFade .5s ease 1.05s forwards}'
      + '.tl-soon-form input{flex:1;min-width:0;padding:11px 14px;border-radius:999px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.05);color:#fff;font:inherit;font-size:16px}'
      + '.tl-soon-form button{flex:none;padding:11px 18px;border:0;border-radius:999px;background:#2a6fe8;color:#fff;font:inherit;font-weight:700;cursor:pointer}'
      + '.tl-soon-form button:disabled{opacity:.6}'
      + '.tl-soon-note{min-height:18px;margin:10px 0 0;font-size:13px;color:#8a93a8}'
      + '@keyframes tlSoonRing{0%{transform:scale(.55);opacity:.9}100%{transform:scale(1.25);opacity:0}}'
      + '@keyframes tlSoonPop{0%{transform:scale(.2) rotate(-25deg);opacity:0}100%{transform:none;opacity:1}}'
      + '@keyframes tlSoonFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}'
      + '@keyframes tlSoonSpark{0%{opacity:0;transform:translate(0,0) scale(.4)}30%{opacity:1}100%{opacity:0;transform:translate(var(--dx),var(--dy)) scale(1)}}'
      + '@keyframes tlSoonWord{to{opacity:1;transform:none}}'
      + '@keyframes tlSoonFade{to{opacity:1}}'
      + '@media (prefers-reduced-motion:reduce){.tl-soon *,.tl-soon-card{animation:none!important;transition:none!important;opacity:1!important;transform:none!important}.tl-soon-ring,.tl-soon-spark{display:none}}';
    document.head.appendChild(st);
  }
  var PLAY_LOGO = '<svg viewBox="0 0 24 26" aria-hidden="true"><path fill="#00d7fe" d="M1.1.6C.8.9.6 1.4.6 2v22c0 .6.2 1.1.5 1.4l.1.1L13.5 13.2v-.3L1.2.5z"/><path fill="#ffce00" d="m17.6 17.3-4.1-4.1v-.3l4.1-4.1.1.1 4.9 2.8c1.4.8 1.4 2.1 0 2.9l-4.9 2.8z"/><path fill="#ff3a44" d="M17.7 17.3 13.5 13 1.1 25.4c.5.5 1.2.5 2.1.1l14.5-8.2"/><path fill="#00f076" d="M17.7 8.7 3.2.5C2.3 0 1.6.1 1.1.6L13.5 13z"/></svg>';
  function closeSoon() {
    if (!soonEl) return;
    var el = soonEl;
    soonEl = null;
    el.classList.remove('show');
    document.removeEventListener('keydown', soonKey);
    setTimeout(function () { el.remove(); }, 260);
  }
  function soonKey(e) { if (e.key === 'Escape') closeSoon(); }
  function openSoon() {
    if (soonEl) return;
    soonCss();
    var words = ['Coming', '<em>sooner</em>', 'than', 'you', 'expect'];
    var sparks = '';
    var colors = ['#00d7fe', '#ffce00', '#ff3a44', '#00f076', '#4ea1ff', '#ffce00'];
    for (var i = 0; i < 6; i++) {
      var a = (i / 6) * Math.PI * 2;
      sparks += '<i class="tl-soon-spark" style="left:56px;top:56px;background:' + colors[i] + ';--dx:' + Math.round(Math.cos(a) * 58) + 'px;--dy:' + Math.round(Math.sin(a) * 58) + 'px;animation-delay:' + (0.5 + i * 0.12).toFixed(2) + 's"></i>';
    }
    var el = document.createElement('div');
    el.className = 'tl-soon';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'tlSoonH');
    el.innerHTML = '<div class="tl-soon-card">'
      + '<button type="button" class="tl-soon-x" aria-label="Close">&times;</button>'
      + '<div class="tl-soon-stage" aria-hidden="true"><span class="tl-soon-ring"></span><span class="tl-soon-ring r2"></span><span class="tl-soon-ring r3"></span>' + sparks + '<span class="tl-soon-logo">' + PLAY_LOGO + '</span></div>'
      + '<h2 class="tl-soon-h" id="tlSoonH">' + words.map(function (w, k) { return '<span style="animation-delay:' + (0.35 + k * 0.09).toFixed(2) + 's">' + w + '</span>'; }).join(' ') + '</h2>'
      + '<p class="tl-soon-p">The TalkLive app is almost on Google Play. Leave your email and you\'ll hear the day it lands.</p>'
      + '<form class="tl-soon-form" novalidate><input type="email" name="email" placeholder="you@example.com" autocomplete="email" aria-label="Your email" required><button type="submit">Notify me</button></form>'
      + '<p class="tl-soon-note" aria-live="polite"></p>'
      + '</div>';
    document.body.appendChild(el);
    soonEl = el;
    requestAnimationFrame(function () { el.classList.add('show'); });
    el.addEventListener('click', function (e) { if (e.target === el || e.target.closest('.tl-soon-x')) closeSoon(); });
    document.addEventListener('keydown', soonKey);
    var form = el.querySelector('form');
    var input = form.querySelector('input');
    var btn = form.querySelector('button');
    var note = el.querySelector('.tl-soon-note');
    try { if (localStorage.getItem('tl_app_notify')) { form.remove(); note.textContent = 'You\'re on the list. We\'ll email you the day it lands.'; } } catch (_) { /* storage blocked */ }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var email = input.value.trim();
      if (!/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email)) { note.textContent = 'Please enter a valid email address.'; input.focus(); return; }
      btn.disabled = true;
      note.textContent = 'Sending…';
      fetch('/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email, source: 'notify:app' }) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(d.error || ''); }); })
        .then(function () {
          try { localStorage.setItem('tl_app_notify', String(Date.now())); } catch (_) { /* storage blocked */ }
          form.remove();
          note.textContent = 'Almost done: check your inbox and tap the link to confirm.';
        })
        .catch(function (err) { btn.disabled = false; note.textContent = (err && err.message) || 'Something went wrong. Please try again.'; });
    });
    setTimeout(function () { if (soonEl === el && form.isConnected && window.matchMedia('(pointer:fine)').matches) input.focus({ preventScroll: true }); }, 700);
  }
  document.addEventListener('click', function (e) {
    if (APP_LIVE) return;
    var t = e.target.closest && e.target.closest('a[href*="play.google.com/store/apps/details"], [data-play-soon]');
    if (!t) return;
    e.preventDefault();
    e.stopPropagation();
    openSoon();
  }, true);
  document.addEventListener('keydown', function (e) {
    if (APP_LIVE || (e.key !== 'Enter' && e.key !== ' ')) return;
    var t = e.target.closest && e.target.closest('[data-play-soon]');
    if (t && t.tagName !== 'A' && t.tagName !== 'BUTTON') { e.preventDefault(); openSoon(); }
  });
  window.TalkLiveComingSoon = openSoon;

  // Premium bundles (bundles.js) load only for people who will see one: when
  // a partner wears a bundle, or this browser has owned one before.
  var bundlesWaiting = null;
  window.tlWithBundles = function (need, cb) {
    if (window.TalkLiveBundles) { cb(window.TalkLiveBundles); return; }
    var owns = false;
    try { owns = localStorage.getItem('tl_has_bundle') === '1'; } catch (_) { /* storage blocked */ }
    if (!need && !owns) return;
    if (bundlesWaiting) { bundlesWaiting.push(cb); return; }
    bundlesWaiting = [cb];
    var s = document.createElement('script');
    s.src = '/bundles.js?v=c46a05c140';
    s.onload = function () { var q = bundlesWaiting; bundlesWaiting = null; if (window.TalkLiveBundles) q.forEach(function (f) { f(window.TalkLiveBundles); }); };
    s.onerror = function () { bundlesWaiting = null; };
    document.head.appendChild(s);
  };

  // 6. Chat Support bubble (support-chat.js), once the page is idle.
  function loadSupport() {
    var s = document.createElement('script');
    s.src = '/support-chat.js?v=37b833cfc9';
    document.head.appendChild(s);
  }
  if (document.readyState === 'complete') setTimeout(loadSupport, 1500);
  else window.addEventListener('load', function () { setTimeout(loadSupport, 1500); });

  // app.js calls this once the user has done something that makes push worth
  // asking about.
  window.TalkLivePWA = {
    askForPush: maybeAskForPush,
    promptInstall: maybeShowInstallCard,
    visits: function () { return visits; },
  };
}());
