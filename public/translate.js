// Chat translation for every chat on the website: the text chat (/chat), the
// in-call chat and friend chats. Each message from the other person gets a
// small "Translate" link that turns it into the reader's own language (the
// device / browser language), and a switch at the top of the chat translates
// every incoming message automatically. Server: POST /api/translate.
//
// It works on the rendered messages, so no chat code has to call it: a
// MutationObserver finds new incoming bubbles in the known chat containers.
(function () {
  'use strict';
  if (window.TalkLiveTranslate) return;

  var CONTAINERS = ['msgs', 'friendChatMsgs', 'chatMessages', 'friendChatMessages'];
  var INCOMING = '.msg.them, .chat-msg.them';
  var AUTO_KEY = 'tl_auto_translate';
  var LANG = String((navigator.languages && navigator.languages[0]) || navigator.language || 'en').split('-')[0].toLowerCase();
  var NAMES = {};
  try { NAMES = new Intl.DisplayNames([LANG], { type: 'language' }); } catch (e) { NAMES = null; }
  var langName = NAMES ? (NAMES.of(LANG) || LANG) : LANG;

  function tr(key, fallback, vars) {
    if (typeof window.t === 'function') {
      var v = window.t(key, vars);
      if (v && v !== key) return v;
    }
    return vars ? fallback.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; }) : fallback;
  }
  function auto() { try { return localStorage.getItem(AUTO_KEY) === '1'; } catch (e) { return false; } }
  function setAuto(on) { try { localStorage.setItem(AUTO_KEY, on ? '1' : '0'); } catch (e) { /* storage blocked */ } }
  function ident() {
    try {
      if (typeof window.TalkLiveIdentity === 'function') { var i = window.TalkLiveIdentity(); if (i && i.clientId) return i; }
      return { clientId: localStorage.getItem('talklive_client_id') || '', identityToken: localStorage.getItem('talklive_identity_token') || '' };
    } catch (e) { return {}; }
  }

  // Batches requests made in the same moment into one call.
  var queue = [];
  var timer = null;
  function request(text) {
    return new Promise(function (resolve) {
      queue.push({ text: text, resolve: resolve });
      if (!timer) timer = setTimeout(flush, 60);
    });
  }
  function flush() {
    timer = null;
    var batch = queue.splice(0, 20);
    if (queue.length) timer = setTimeout(flush, 60);
    var id = ident();
    fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: id.clientId, identityToken: id.identityToken, to: LANG, texts: batch.map(function (b) { return b.text; }) }),
    }).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (j) {
      batch.forEach(function (b, i) { b.resolve(j && j.ok && j.translations ? j.translations[i] : null); });
    }, function () { batch.forEach(function (b) { b.resolve(null); }); });
  }

  function textEl(msg) { return msg.querySelector('.msg-text, .chat-msg-text'); }

  function showState(msg, translated) {
    var body = textEl(msg);
    var link = msg.querySelector('.tl-tr');
    if (!body || !link) return;
    if (translated) {
      body.textContent = msg.dataset.trText;
      link.textContent = tr('translatedShowOriginal', 'Translated · Show original');
      msg.dataset.trOn = '1';
    } else {
      body.textContent = msg.dataset.trOrig;
      link.textContent = tr('translateTo', 'Translate to {lang}', { lang: langName });
      msg.dataset.trOn = '0';
    }
  }

  function translate(msg) {
    var body = textEl(msg);
    if (!body) return;
    if (msg.dataset.trText) { showState(msg, msg.dataset.trOn !== '1'); return; }
    var link = msg.querySelector('.tl-tr');
    var orig = msg.dataset.trOrig || body.textContent;
    msg.dataset.trOrig = orig;
    if (link) link.textContent = tr('translating', 'Translating…');
    request(orig).then(function (out) {
      if (!out) { if (link) link.textContent = tr('translateFailed', 'Could not translate. Tap to retry'); return; }
      if (out.trim() === orig.trim()) {
        // Already in the reader's language.
        if (link) link.remove();
        return;
      }
      msg.dataset.trText = out;
      showState(msg, true);
    });
  }

  function decorate(msg) {
    if (msg.dataset.trDone) return;
    var body = textEl(msg);
    if (!body || !body.textContent.trim() || body.textContent.length > 1000) return;
    // An emoji-only reaction or a GIF needs no translation.
    if (!/[\p{L}]{2,}/u.test(body.textContent)) return;
    msg.dataset.trDone = '1';
    var link = document.createElement('button');
    link.type = 'button';
    link.className = 'tl-tr';
    link.textContent = tr('translateTo', 'Translate to {lang}', { lang: langName });
    link.addEventListener('click', function (e) { e.stopPropagation(); translate(msg); });
    body.insertAdjacentElement('afterend', link);
    if (auto()) translate(msg);
  }

  function addToggle(box) {
    if (box.parentNode.querySelector(':scope > .tl-tr-bar')) return;
    var bar = document.createElement('div');
    bar.className = 'tl-tr-bar';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'switch');
    function paint() {
      var on = auto();
      btn.setAttribute('aria-checked', String(on));
      btn.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 8 6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/></svg><span></span><i aria-hidden="true"></i>';
      btn.querySelector('span').textContent = tr('autoTranslate', 'Auto-translate to {lang}', { lang: langName });
    }
    paint();
    btn.addEventListener('click', function () {
      var on = !auto();
      setAuto(on);
      document.querySelectorAll('.tl-tr-bar button').forEach(function (b) { b.setAttribute('aria-checked', String(on)); });
      if (on) document.querySelectorAll(INCOMING).forEach(function (m) { if (m.dataset.trOn !== '1') translate(m); });
      else document.querySelectorAll(INCOMING).forEach(function (m) { if (m.dataset.trText) showState(m, false); });
    });
    bar.appendChild(btn);
    box.parentNode.insertBefore(bar, box);
  }

  function scan(root) {
    if (root.matches && root.matches(INCOMING)) decorate(root);
    if (root.querySelectorAll) root.querySelectorAll(INCOMING).forEach(decorate);
  }

  var css = document.createElement('style');
  css.textContent = '.tl-tr{display:block;margin:3px 0 0;padding:0;border:0;background:none;font:inherit;font-size:11.5px;font-weight:700;opacity:.7;color:inherit;cursor:pointer;text-align:start}.tl-tr:hover{opacity:1;text-decoration:underline}'
    + '.tl-tr-bar{display:flex;justify-content:center;padding:6px 8px 2px}'
    + '.tl-tr-bar button{display:inline-flex;align-items:center;gap:7px;border:1px solid rgba(127,127,127,.3);background:rgba(127,127,127,.08);color:inherit;font:inherit;font-size:12px;font-weight:600;border-radius:999px;padding:4px 6px 4px 10px;cursor:pointer;opacity:.85}'
    + '.tl-tr-bar button:hover{opacity:1}.tl-tr-bar i{width:26px;height:15px;border-radius:999px;background:rgba(127,127,127,.4);position:relative;transition:background .2s}'
    + '.tl-tr-bar i::after{content:"";position:absolute;top:2px;left:2px;width:11px;height:11px;border-radius:50%;background:#fff;transition:transform .2s}'
    + '.tl-tr-bar button[aria-checked="true"] i{background:#2a6fe8}.tl-tr-bar button[aria-checked="true"] i::after{transform:translateX(11px)}';
  document.head.appendChild(css);

  function attach() {
    CONTAINERS.forEach(function (id) {
      var box = document.getElementById(id);
      if (!box || box.dataset.trWatch) return;
      box.dataset.trWatch = '1';
      addToggle(box);
      scan(box);
      new MutationObserver(function (list) {
        list.forEach(function (m) { m.addedNodes.forEach(function (n) { if (n.nodeType === 1) scan(n); }); });
      }).observe(box, { childList: true, subtree: true });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attach);
  else attach();

  window.TalkLiveTranslate = { translate: translate, language: LANG };
}());
