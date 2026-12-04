/*
 * The "Coming sooner than you expect" card for Google Play links, shown until
 * the Android app is public (see section 5b of pwa.js, which loads this file
 * on the first tap of a Play link and calls window.TalkLiveSoonCard.open()).
 * Kept out of pwa.js because every page loads pwa.js and this card is dead
 * code once the app is live. Sign-ups post to /subscribe as notify:app.
 */
(function () {
  'use strict';
  if (window.TalkLiveSoonCard) return;
  function appEvent(name) {
    try {
      fetch('/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: name }), keepalive: true })
        .catch(function () { /* analytics only */ });
    } catch (_) { /* analytics only */ }
  }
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
          appEvent('app_notify_signup');
          form.remove();
          note.textContent = 'Almost done: check your inbox and tap the link to confirm.';
        })
        .catch(function (err) { btn.disabled = false; note.textContent = (err && err.message) || 'Something went wrong. Please try again.'; });
    });
    setTimeout(function () { if (soonEl === el && form.isConnected && window.matchMedia('(pointer:fine)').matches) input.focus({ preventScroll: true }); }, 700);
  }
  window.TalkLiveSoonCard = { open: openSoon };
})();
