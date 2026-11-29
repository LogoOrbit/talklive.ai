// ============================================================================
// TalkLive - chat extras: replies, emoji, GIFs and reactions.
//
// One small ES5 file shared by every chat surface in the product (the stranger
// panel in the voice app, the friend chat in both apps, and the whole /chat
// page). Nothing here depends on a framework and nothing is imported: the file
// is ~10 kB and attaches on demand.
//
// The rules it is built to:
//   * Nothing is created until it is opened. The emoji grid, the GIF grid and
//     the long-press menu are each built once, on first use, and reused after.
//     A user who never taps them pays for four buttons and two listeners.
//   * One delegated listener per surface instead of one per message. A 200
//     message conversation adds no listeners at all.
//   * No layout thrash while scrolling: GIF tiles reserve their box up front
//     with aspect-ratio, images are lazy and async-decoded, and the reaction
//     row is appended inside the bubble it belongs to.
//   * Emoji are text, not images or a font - zero bytes over the wire, and they
//     render with whatever the phone already has.
//
// Usage:
//   var extras = TalkLiveChatExtras.attach({ form, input, messages, send, ... });
//   extras.decorate(bubbleEl, { id, mine, text, replyTo, gif });
// ============================================================================
(function () {
  'use strict';

  // Kept in sync with REACTIONS in server/index.js - the server rejects anything
  // outside this set, so adding one here alone would silently do nothing.
  var REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];

  // Deliberately older Unicode blocks: these render on the stock font of a
  // 2016 Android phone. Newer additions show as tofu boxes on exactly the
  // devices this product is popular on.
  var EMOJI_GROUPS = [
    ['Smileys', '😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 😉 😌 😍 😘 😚 😋 😛 😜 🤪 😎 🤓 🤗 🤔 😐 😶 🙄 😏 😬 😒 😞 😔 😟 😕 🙁 ☹️ 😫 😩 😪 😓 😥 😢 😭 😱 😨 😰 😳 🥵 🥶 😡 😠 🤬 😈 👿 💀 💩 🤡 👹 👽 🤖 😻 😹 😿'],
    ['Gestures', '👋 🤚 🖐️ ✋ 👌 ✌️ 🤞 🤘 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 👏 🙌 🤲 🙏 ✍️ 💪 🤳 🤝'],
    ['Hearts', '❤️ 🧡 💛 💚 💙 💜 🖤 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 💯 💥 ✨ ⭐ 🌟 🔥 🎉 🎊 🎁'],
    ['Life', '🐶 🐱 🐭 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐷 🐸 🐵 🐔 🐧 🐦 🦆 🦉 🐝 🦋 🐟 🐬 🐳 🌺 🌻 🌹 🌲 🌴 🌍 🌙 ☀️ ⛅ 🌧️ ❄️'],
    ['Food & fun', '🍕 🍔 🍟 🌮 🍜 🍣 🍩 🍪 🎂 🍦 ☕ 🍺 🍷 🍹 🍎 🍌 🍉 ⚽ 🏀 🎮 🎲 🎵 🎸 🎤 🎧 📷 ✈️ 🚗 🚀 🏆 💰 💡 📱 💻 🕒 ✅ ❌ ❓ ❗'],
  ];

  var RECENT_KEY = 'talklive_recent_emoji';
  var RECENT_MAX = 16;

  function readRecent() {
    try {
      var raw = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
      return Array.isArray(raw) ? raw.slice(0, RECENT_MAX) : [];
    } catch (e) { return []; }
  }
  function pushRecent(emoji) {
    try {
      var list = readRecent().filter(function (e) { return e !== emoji; });
      list.unshift(emoji);
      localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
    } catch (e) { /* private mode - recents are a nicety, not a feature */ }
  }

  // --- translation ----------------------------------------------------------
  // i18n.js defines a global t(); fall back to the English literal so this file
  // also works on a page that never loaded it.
  function tr(key, fallback) {
    if (typeof window.t === 'function') {
      var s = window.t(key);
      if (s && s !== key) return s;
    }
    return fallback;
  }

  // --- GIF backend ----------------------------------------------------------
  // One config probe per page, shared by every surface. Resolves to false when
  // GIPHY_API_KEY is unset server-side, and the GIF button is then never built.
  var gifConfig = null;
  function gifsAvailable() {
    if (!gifConfig) {
      gifConfig = fetch('/api/gifs/config')
        .then(function (r) { return r.ok ? r.json() : { enabled: false }; })
        .then(function (j) { return !!(j && j.enabled); })
        .catch(function () { return false; });
    }
    return gifConfig;
  }

  // Query -> results, for the life of the page. Retyping a search or reopening
  // the picker costs nothing; the server caches the same lookups again behind
  // this, so a popular query rarely reaches Giphy at all.
  var gifCache = {};
  function gifSearch(q) {
    var key = q || '*';
    if (gifCache[key]) return Promise.resolve(gifCache[key]);
    var lang = (document.documentElement.lang || 'en').slice(0, 2);
    var url = '/api/gifs?lang=' + encodeURIComponent(lang) + (q ? '&q=' + encodeURIComponent(q) : '');
    return fetch(url)
      .then(function (r) { return r.ok ? r.json() : { results: [] }; })
      .then(function (j) {
        var list = (j && j.results) || [];
        gifCache[key] = list;
        return list;
      })
      .catch(function () { return []; });
  }

  // --- small DOM helpers ----------------------------------------------------
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function iconBtn(cls, label, glyph) {
    var b = el('button', cls, glyph);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.title = label;
    return b;
  }
  function newId() {
    return 'm' + Math.random().toString(36).slice(2, 10);
  }

  // ==========================================================================
  // attach()
  // ==========================================================================
  //
  // opts:
  //   form      <form> composer
  //   input     text <input> inside it
  //   messages  scrolling message container
  //   send(payload)          required - { text, gif, replyTo, id }
  //   react(id, emoji, on)   optional - omit to disable reactions
  //   unsend(id)             optional - offers "Unsend" on your own messages
  //   deleteForMe(id)        optional - "Delete for me" on any message: gone from
  //                          this side for good, the other person keeps it. Without
  //                          it the bubble is still removed from this screen.
  //   edit(id, text)         optional - offers "Edit" on your own recent text
  //                          messages; return false to keep the composer
  //   editWindowMs           how long after sending "Edit" is offered
  //   msgSelector  CSS selector matching one message bubble ('.msg')
  //   gifs         false to force the GIF button off for this surface
  //
  // Returns a controller the host uses when it renders a message.
  function attach(opts) {
    var form = opts.form;
    var input = opts.input;
    var messages = opts.messages;
    var msgSelector = opts.msgSelector || '.msg';
    var canReact = typeof opts.react === 'function';
    var canUnsend = typeof opts.unsend === 'function';
    var canEdit = typeof opts.edit === 'function';
    var editWindowMs = opts.editWindowMs || 15 * 60 * 1000;
    var editing = null;      // id currently being edited

    // id -> { el, text, mine }. Rebuilt whenever the host calls reset(), which
    // it does on every new conversation, so this never grows unbounded.
    var index = {};
    var replyTo = null;      // id currently being replied to

    // --- panel host: reply bar + emoji/GIF panel, above the composer ---------
    var host = el('div', 'cx-host');
    form.parentNode.insertBefore(host, form);

    var replyBar = null;     // built on first reply
    var panel = null;        // built on first picker open
    var panelMode = '';      // 'emoji' | 'gif' | ''
    var emojiPane = null;
    var gifPane = null;

    // --- composer buttons ----------------------------------------------------
    var emojiBtn = iconBtn('cx-btn cx-emoji-btn', tr('emojiPicker', 'Emoji'), '😊');
    input.parentNode.insertBefore(emojiBtn, input);
    var gifBtn = null;
    if (opts.gifs !== false) {
      gifsAvailable().then(function (ok) {
        if (!ok) return;
        gifBtn = iconBtn('cx-btn cx-gif-btn', tr('gifPicker', 'GIF'), 'GIF');
        input.parentNode.insertBefore(gifBtn, input);
        gifBtn.addEventListener('click', function () { togglePanel('gif'); });
      });
    }
    emojiBtn.addEventListener('click', function () { togglePanel('emoji'); });

    // --- panel ---------------------------------------------------------------
    function buildPanel() {
      panel = el('div', 'cx-panel');
      panel.hidden = true;
      host.appendChild(panel);
    }

    function togglePanel(mode) {
      if (!panel) buildPanel();
      if (panelMode === mode) { closePanel(); return; }
      panelMode = mode;
      panel.hidden = false;
      emojiBtn.classList.toggle('on', mode === 'emoji');
      if (gifBtn) gifBtn.classList.toggle('on', mode === 'gif');
      if (mode === 'emoji') {
        if (!emojiPane) emojiPane = buildEmojiPane();
        swap(emojiPane);
        renderRecent();
      } else {
        if (!gifPane) gifPane = buildGifPane();
        swap(gifPane.root);
        gifPane.open();
      }
      scrollToBottom();
    }

    function swap(node) {
      if (panel.firstChild === node) return;
      panel.innerHTML = '';
      panel.appendChild(node);
    }

    function closePanel() {
      panelMode = '';
      if (panel) { panel.hidden = true; panel.innerHTML = ''; }
      emojiBtn.classList.remove('on');
      if (gifBtn) gifBtn.classList.remove('on');
    }

    // --- emoji pane ----------------------------------------------------------
    var recentRow = null;
    function buildEmojiPane() {
      var pane = el('div', 'cx-emoji');
      recentRow = el('div', 'cx-emoji-grid cx-recent');
      var recentHead = el('div', 'cx-emoji-head', tr('emojiRecent', 'Recent'));
      pane.appendChild(recentHead);
      pane.appendChild(recentRow);
      for (var i = 0; i < EMOJI_GROUPS.length; i++) {
        pane.appendChild(el('div', 'cx-emoji-head', EMOJI_GROUPS[i][0]));
        var grid = el('div', 'cx-emoji-grid');
        var list = EMOJI_GROUPS[i][1].split(' ');
        for (var j = 0; j < list.length; j++) grid.appendChild(emojiCell(list[j]));
        pane.appendChild(grid);
      }
      // One listener for ~250 cells.
      pane.addEventListener('click', function (e) {
        var cell = e.target.closest('.cx-emoji-cell');
        if (!cell) return;
        insertAtCursor(cell.textContent);
        pushRecent(cell.textContent);
      });
      return pane;
    }

    function emojiCell(ch) {
      var b = el('button', 'cx-emoji-cell', ch);
      b.type = 'button';
      return b;
    }

    function renderRecent() {
      if (!recentRow) return;
      var list = readRecent();
      recentRow.innerHTML = '';
      recentRow.parentNode.firstChild.hidden = !list.length;
      recentRow.hidden = !list.length;
      for (var i = 0; i < list.length; i++) recentRow.appendChild(emojiCell(list[i]));
    }

    // Insert at the caret rather than appending, so an emoji dropped mid-
    // sentence lands where the user is actually typing.
    function insertAtCursor(text) {
      var start = input.selectionStart, end = input.selectionEnd;
      if (start == null) {
        input.value += text;
      } else {
        input.value = input.value.slice(0, start) + text + input.value.slice(end);
        var pos = start + text.length;
        input.setSelectionRange(pos, pos);
      }
      input.focus();
      // Keeps the typing indicator and any send-button enabling in sync.
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    // --- GIF pane ------------------------------------------------------------
    function buildGifPane() {
      var root = el('div', 'cx-gif');
      var bar = el('div', 'cx-gif-bar');
      var search = el('input', 'cx-gif-search');
      search.type = 'search';
      search.placeholder = tr('gifSearch', 'Search GIFs');
      search.setAttribute('aria-label', tr('gifSearch', 'Search GIFs'));
      search.maxLength = 50;
      bar.appendChild(search);
      var grid = el('div', 'cx-gif-grid');
      var status = el('p', 'cx-gif-status');
      root.appendChild(bar);
      root.appendChild(status);
      root.appendChild(grid);
      // Giphy's attribution, which their terms require, on its own line: sharing the
      // row with the search box squeezed both on a narrow phone.
      root.appendChild(el('p', 'cx-gif-credit', 'Powered by GIPHY'));

      var timer = null, token = 0;
      function run(q) {
        var mine = ++token;
        status.textContent = tr('gifLoading', 'Loading…');
        status.hidden = false;
        gifSearch(q).then(function (list) {
          if (mine !== token) return; // a newer keystroke already won
          render(list);
        });
      }
      function render(list) {
        grid.innerHTML = '';
        if (!list.length) {
          status.textContent = tr('gifNone', 'No GIFs found.');
          status.hidden = false;
          return;
        }
        status.hidden = true;
        var frag = document.createDocumentFragment();
        for (var i = 0; i < list.length; i++) frag.appendChild(gifTile(list[i]));
        grid.appendChild(frag);
      }
      search.addEventListener('input', function () {
        clearTimeout(timer);
        var q = search.value.trim();
        // Debounced: one request per pause, not one per keystroke.
        timer = setTimeout(function () { run(q); }, 350);
      });
      // Enter must not submit the chat composer.
      search.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); run(search.value.trim()); }
      });
      grid.addEventListener('click', function (e) {
        var tile = e.target.closest('.cx-gif-tile');
        if (!tile || !tile._gif) return;
        sendPayload({ text: '', gif: tile._gif });
        closePanel();
      });

      return {
        root: root,
        open: function () { if (!grid.firstChild) run(search.value.trim()); },
      };
    }

    function gifTile(g) {
      var tile = el('button', 'cx-gif-tile');
      tile.type = 'button';
      // Reserve the box before the image arrives: the grid never reflows as
      // tiles load in, which is what makes this scroll smoothly on a slow phone.
      tile.style.aspectRatio = (g.w && g.h) ? (g.w + ' / ' + g.h) : '1 / 1';
      var img = document.createElement('img');
      img.src = g.preview;
      img.alt = g.alt || 'GIF';
      img.loading = 'lazy';
      img.decoding = 'async';
      tile.appendChild(img);
      tile._gif = g;
      return tile;
    }

    // --- reply bar -----------------------------------------------------------
    function buildReplyBar() {
      replyBar = el('div', 'cx-reply-bar');
      replyBar.hidden = true;
      var body = el('div', 'cx-reply-body');
      body.appendChild(el('span', 'cx-reply-to'));
      body.appendChild(el('span', 'cx-reply-text'));
      replyBar.appendChild(body);
      var x = iconBtn('cx-reply-cancel', tr('cancel', 'Cancel'), '×');
      x.addEventListener('click', cancelReply);
      replyBar.appendChild(x);
      host.insertBefore(replyBar, host.firstChild);
    }

    function startReply(id) {
      var rec = index[id];
      if (!rec) return;
      if (!replyBar) buildReplyBar();
      if (editing) stopEdit(true);
      replyTo = id;
      replyBar.querySelector('.cx-reply-to').textContent = rec.mine
        ? tr('replyToYou', 'Replying to you')
        : tr('replyToThem', 'Replying to them');
      replyBar.querySelector('.cx-reply-text').textContent = rec.text;
      replyBar.hidden = false;
      input.focus();
      scrollToBottom();
    }

    function cancelReply() {
      replyTo = null;
      if (editing) stopEdit(true);
      if (replyBar) replyBar.hidden = true;
    }

    // Editing reuses the reply bar: "Editing message" over the old words,
    // with the words themselves in the composer.
    function startEdit(id) {
      var rec = index[id];
      if (!rec || !rec.mine || !rec.plain) return;
      if (!replyBar) buildReplyBar();
      replyTo = null;
      editing = id;
      replyBar.classList.add('cx-editing');
      replyBar.querySelector('.cx-reply-to').textContent = tr('editingMessage', 'Editing message');
      replyBar.querySelector('.cx-reply-text').textContent = rec.plain;
      replyBar.hidden = false;
      input.value = rec.plain;
      input.focus();
      try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* not a text input */ }
    }

    function stopEdit(clearInput) {
      editing = null;
      if (replyBar) { replyBar.classList.remove('cx-editing'); replyBar.hidden = true; }
      if (clearInput) input.value = '';
    }

    function canEditRec(rec) {
      return canEdit && rec.mine && !!rec.plain && !rec.voice
        && (!rec.ts || Date.now() - rec.ts < editWindowMs);
    }

    // --- long-press / right-click action menu --------------------------------
    var menu = null, menuTarget = null;
    function buildMenu() {
      menu = el('div', 'cx-menu');
      menu.hidden = true;
      if (canReact) {
        var row = el('div', 'cx-menu-reactions');
        for (var i = 0; i < REACTIONS.length; i++) {
          var b = el('button', 'cx-menu-react', REACTIONS[i]);
          b.type = 'button';
          b.dataset.emoji = REACTIONS[i];
          row.appendChild(b);
        }
        menu.appendChild(row);
      }
      var item = function (act, label) {
        var b = el('button', 'cx-menu-item', label);
        b.type = 'button';
        b.dataset.act = act;
        menu.appendChild(b);
        return b;
      };
      item('reply', tr('reply', 'Reply'));
      item('copy', tr('copyText', 'Copy'));
      if (canEdit) item('edit', tr('editMessage', 'Edit'));
      if (canUnsend) item('unsend', tr('unsend', 'Unsend')).classList.add('cx-menu-danger');
      item('hide', tr('deleteForMe', 'Delete for me')).classList.add('cx-menu-danger');
      menu.addEventListener('click', function (e) {
        var btn = e.target.closest('button');
        if (!btn || !menuTarget) return;
        var act = btn.dataset.act;
        if (act === 'reply') startReply(menuTarget);
        else if (act === 'copy') copyText(menuTarget);
        else if (act === 'unsend') opts.unsend(menuTarget);
        else if (act === 'hide') deleteForMe(menuTarget);
        else if (act === 'edit') startEdit(menuTarget);
        else if (btn.dataset.emoji) toggleReaction(menuTarget, btn.dataset.emoji);
        hideMenu();
      });
      document.body.appendChild(menu);
    }

    function deleteForMe(id) {
      var rec = index[id];
      if (!rec) return;
      if (!window.confirm(tr('deleteForMeConfirm', 'Delete this message for you? The other person will still see it.'))) return;
      if (typeof opts.deleteForMe === 'function') opts.deleteForMe(id);
      if (rec.el && rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
      delete index[id];
    }

    function copyText(id) {
      var rec = index[id];
      if (!rec || !rec.plain) return;
      var done = function () { buzz(10); };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(rec.plain).then(done, function () {});
        }
      } catch (e) { /* clipboard blocked - nothing to do */ }
    }

    function showMenu(id, x, y) {
      if (!index[id]) return;
      if (!menu) buildMenu();
      menuTarget = id;
      // Mark which reactions I have already given, so the menu doubles as state.
      var rec = index[id];
      // Copy only makes sense for words, Unsend only for your own message.
      var copyBtn = menu.querySelector('[data-act="copy"]');
      if (copyBtn) copyBtn.hidden = !rec.plain;
      var unsendBtn = menu.querySelector('[data-act="unsend"]');
      if (unsendBtn) unsendBtn.hidden = !rec.mine;
      var editBtn = menu.querySelector('[data-act="edit"]');
      if (editBtn) editBtn.hidden = !canEditRec(rec);
      var btns = menu.querySelectorAll('.cx-menu-react');
      for (var i = 0; i < btns.length; i++) {
        btns[i].classList.toggle('on', !!(rec.mineReacts && rec.mineReacts[btns[i].dataset.emoji]));
      }
      menu.hidden = false;
      // Not every way of opening this carries coordinates - the keyboard's
      // context-menu key is the common one. Fall back to the bubble itself, so
      // the menu never ends up positioned off the screen.
      if (!isFinite(x) || !isFinite(y)) {
        var b = rec.el.getBoundingClientRect();
        x = b.left + b.width / 2;
        y = b.top + b.height / 2;
      }
      // Measure once it is laid out, then clamp inside the viewport. Parked at
      // the origin first so it lays out at its full width (left where it was
      // last time it shrink-wraps against the right edge), and measured with
      // offset sizes, which the scale-in animation does not distort.
      menu.style.left = '0px';
      menu.style.top = '0px';
      var r = { width: menu.offsetWidth, height: menu.offsetHeight };
      var left = Math.min(Math.max(8, x - r.width / 2), Math.max(8, window.innerWidth - r.width - 8));
      var top = y - r.height - 10;
      if (top < 8) top = Math.min(y + 14, Math.max(8, window.innerHeight - r.height - 8));
      menu.style.left = left + 'px';
      menu.style.top = top + 'px';
    }

    function hideMenu() {
      menuTarget = null;
      if (menu) menu.hidden = true;
    }

    // ------------------------------------------------------------------------
    // Gestures
    //
    // Three on one bubble, from one set of delegated listeners for the whole
    // conversation - a 200 message chat still adds none of its own:
    //
    //   swipe right  -> reply to that message
    //   double tap   -> heart it
    //   long press    -> the full menu (every reaction, plus Reply)
    //
    // The first two are the shortcuts people already have the muscle memory
    // for from every other messenger; the menu stays as the discoverable path
    // and as the only way to reach the other five reactions.
    // ------------------------------------------------------------------------
    var SWIPE_TRIGGER = 52;   // px of travel past which a release fires Reply
    var SWIPE_MAX = 76;       // px the bubble can travel, however far the finger goes
    var SWIPE_CLAIM = 12;     // px before the gesture is declared a swipe, not a scroll
    // Long enough for an ordinary double tap: at 320ms a normal-speed pair was missed.
    var DOUBLE_TAP_MS = 480;
    var HEART = '❤️';

    var pressTimer = null, pressX = 0, pressY = 0;
    // Live swipe state. axis is '' until the direction is known, then 'x' (we
    // own the gesture) or 'y' (the user is scrolling - hands off for the rest
    // of this touch).
    var swipeEl = null, swipeId = null, swipeAxis = '', swipeTravel = 0, swipeArmed = false;
    var hint = null;          // the reply glyph revealed behind the bubble
    var lastTapId = null, lastTapAt = 0;

    function bubbleIdFrom(target) {
      var bubble = target.closest ? target.closest(msgSelector) : null;
      return bubble && bubble.dataset ? bubble.dataset.cxId : null;
    }

    function buzz(ms) {
      if (!navigator.vibrate) return;
      try { navigator.vibrate(ms); } catch (err) { /* iOS and desktop: no-op */ }
    }

    // The glyph lives in the message list, not in the bubble: a bubble from the
    // other side starts flush against the left padding, so an icon parented to
    // it would sit outside the scroller and be clipped away. One shared node,
    // moved into place, also means no per-message DOM.
    function buildHint() {
      hint = el('div', 'cx-swipe-hint');
      hint.setAttribute('aria-hidden', 'true');
      hint.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"'
        + ' stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/>'
        + '<path d="M4 9h7.5A6.5 6.5 0 0 1 18 15.5V20"/></svg>';
      // The scroller is the positioning context; `position: static` here would
      // throw the glyph out to the page and it would never line up.
      if (getComputedStyle(messages).position === 'static') messages.style.position = 'relative';
      messages.appendChild(hint);
    }

    function paintSwipe() {
      var ratio = Math.min(1, swipeTravel / SWIPE_TRIGGER);
      swipeEl.style.transform = 'translate3d(' + swipeTravel + 'px,0,0)';
      hint.style.opacity = String(ratio);
      // The glyph grows into place with the swipe and settles the moment the
      // threshold is crossed, so the arm point is felt as well as seen.
      hint.style.transform = 'translateY(-50%) scale(' + (0.6 + ratio * 0.4) + ')';
      hint.classList.toggle('is-armed', swipeArmed);
    }

    function endSwipe(fire) {
      if (!swipeEl) return;
      var el2 = swipeEl, id = swipeId, armed = swipeArmed;
      swipeEl.classList.remove('cx-swiping');
      swipeEl.style.transform = '';
      if (hint) { hint.classList.remove('is-visible', 'is-armed'); hint.style.opacity = '0'; }
      swipeEl = null; swipeId = null; swipeAxis = ''; swipeTravel = 0; swipeArmed = false;
      if (fire && armed && id) startReply(id);
    }

    messages.addEventListener('touchstart', function (e) {
      // A second finger means a pinch or a two-finger scroll; drop everything
      // rather than dragging a bubble around underneath it.
      if (e.touches.length > 1) { clearTimeout(pressTimer); pressTimer = null; endSwipe(false); return; }
      var bubble = e.target.closest ? e.target.closest(msgSelector) : null;
      var id = bubble && bubble.dataset ? bubble.dataset.cxId : null;
      if (!id) return;
      var touch = e.touches[0];
      pressX = touch.clientX; pressY = touch.clientY;
      swipeEl = bubble; swipeId = id; swipeAxis = ''; swipeTravel = 0; swipeArmed = false;
      clearTimeout(pressTimer);
      pressTimer = setTimeout(function () {
        pressTimer = null;
        endSwipe(false);      // the menu wins; the bubble goes back to rest
        buzz(12);
        showMenu(id, pressX, pressY);
      }, 420);
    }, { passive: true });

    // Non-passive on purpose, and only this one: once the gesture is claimed as
    // a swipe it has to stop the scroller from also moving under the finger,
    // and preventDefault() is ignored in a passive listener. It bails in three
    // comparisons when there is nothing to drag, so the scroll path stays cheap.
    messages.addEventListener('touchmove', function (e) {
      if (!swipeEl || swipeAxis === 'y' || !e.touches.length) return;
      var dx = e.touches[0].clientX - pressX;
      var dy = e.touches[0].clientY - pressY;
      if (swipeAxis === '') {
        if (Math.abs(dy) > SWIPE_CLAIM && Math.abs(dy) > Math.abs(dx)) { swipeAxis = 'y'; endSwipe(false); return; }
        // Right only. Dragging a bubble left is how you scroll a wide GIF, and
        // a reply gesture that fires in both directions fires by accident.
        if (dx < SWIPE_CLAIM || Math.abs(dx) < Math.abs(dy) * 1.2) return;
        swipeAxis = 'x';
        clearTimeout(pressTimer); pressTimer = null;
        // The host empties the list between conversations, which takes the
        // glyph with it - so the node is rebuilt whenever it is not attached,
        // not only the first time.
        if (!hint || !hint.parentNode) buildHint();
        // offsetLeft/Top are read once per gesture, not per frame: everything
        // after this is a transform, so nothing below re-lays out the list.
        // They are offsets inside the scrolled content, which is exactly the
        // box the glyph is positioned against, so scrollTop does not come into it.
        hint.style.top = (swipeEl.offsetTop + swipeEl.offsetHeight / 2) + 'px';
        hint.style.left = Math.max(0, swipeEl.offsetLeft - 36) + 'px';
        hint.classList.add('is-visible');
        swipeEl.classList.add('cx-swiping');
      }
      e.preventDefault();
      // Rubber band: the first 52px track the finger, the rest of the drag is
      // increasingly resisted, so the bubble cannot be flung across the screen.
      var raw = dx - SWIPE_CLAIM;
      swipeTravel = raw <= SWIPE_TRIGGER
        ? Math.max(0, raw)
        : SWIPE_TRIGGER + Math.min(SWIPE_MAX - SWIPE_TRIGGER, (raw - SWIPE_TRIGGER) * 0.35);
      var armed = swipeTravel >= SWIPE_TRIGGER;
      if (armed !== swipeArmed) { swipeArmed = armed; if (armed) buzz(10); }
      paintSwipe();
    }, { passive: false });

    messages.addEventListener('touchend', function (e) {
      clearTimeout(pressTimer); pressTimer = null;
      // A drag is never half of a double tap.
      if (swipeAxis === 'x') { lastTapId = null; endSwipe(true); return; }
      var wasSwiping = !!swipeEl;
      var id = swipeId;
      endSwipe(false);
      if (!wasSwiping || !id || !canReact) return;
      // Double tap to heart. A tap that wandered is a scroll that did not quite
      // take, and a tap on a chip or a quote already means something else.
      var touch = e.changedTouches && e.changedTouches[0];
      if (touch && (Math.abs(touch.clientX - pressX) > 10 || Math.abs(touch.clientY - pressY) > 10)) return;
      if (e.target.closest && e.target.closest('.cx-reaction, .cx-quote')) return;
      var now = Date.now();
      if (lastTapId === id && now - lastTapAt < DOUBLE_TAP_MS) {
        lastTapId = null; lastTapAt = 0;
        // The browser would otherwise follow this up with a synthetic click on
        // the bubble, and on some Androids a zoom.
        if (e.cancelable) e.preventDefault();
        heartTap(id);
      } else {
        lastTapId = id; lastTapAt = now;
      }
    }, { passive: false });

    messages.addEventListener('touchcancel', function () {
      clearTimeout(pressTimer); pressTimer = null;
      endSwipe(false);
    }, { passive: true });

    // The same heart on a desktop, where there is no swipe and no double tap.
    messages.addEventListener('dblclick', function (e) {
      if (!canReact) return;
      if (e.target.closest('.cx-reaction, .cx-quote')) return;
      var id = bubbleIdFrom(e.target);
      if (id) heartTap(id);
    });

    messages.addEventListener('contextmenu', function (e) {
      var id = bubbleIdFrom(e.target);
      if (!id) return;
      e.preventDefault();
      showMenu(id, e.clientX, e.clientY);
    });

    // --- hover actions (mouse) ------------------------------------------------
    // A laptop has no swipe and no long press, and a right-click menu is not
    // something anyone finds on their own. Hovering a bubble shows a small
    // toolbar beside it: Reply, and "more" for the full menu. One shared node,
    // moved into place, so a long chat adds no per-message DOM.
    var hoverBar = null, hoverId = null, hoverHideTimer = null;
    var finePointer = !!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
    var REPLY_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"'
      + ' stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/>'
      + '<path d="M4 9h7.5A6.5 6.5 0 0 1 18 15.5V20"/></svg>';
    function buildHoverBar() {
      hoverBar = el('div', 'cx-hover-bar');
      var r = el('button', 'cx-hover-btn');
      r.type = 'button';
      r.dataset.act = 'reply';
      r.title = tr('reply', 'Reply');
      r.setAttribute('aria-label', r.title);
      r.innerHTML = REPLY_SVG;
      hoverBar.appendChild(r);
      var m = el('button', 'cx-hover-btn', '⋯');
      m.type = 'button';
      m.dataset.act = 'more';
      m.title = tr('more', 'More');
      m.setAttribute('aria-label', m.title);
      hoverBar.appendChild(m);
      hoverBar.addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b || !hoverId) return;
        e.stopPropagation();
        var id = hoverId;
        if (b.dataset.act === 'reply') { hideHoverBar(); startReply(id); }
        else {
          var br = b.getBoundingClientRect();
          showMenu(id, br.left + br.width / 2, br.top);
        }
      });
      if (getComputedStyle(messages).position === 'static') messages.style.position = 'relative';
    }
    function showHoverBar(id) {
      var rec = index[id];
      if (!rec) return;
      if (!hoverBar) buildHoverBar();
      if (!hoverBar.parentNode) messages.appendChild(hoverBar);
      hoverId = id;
      var m = messages.getBoundingClientRect();
      var b = rec.el.getBoundingClientRect();
      hoverBar.style.display = 'flex';
      var w = hoverBar.offsetWidth, h = hoverBar.offsetHeight;
      var left = rec.mine ? b.left - m.left - w - 4 : b.right - m.left + 4;
      left = Math.max(2, Math.min(left, messages.clientWidth - w - 2));
      hoverBar.style.left = (left + messages.scrollLeft) + 'px';
      hoverBar.style.top = (b.top - m.top + messages.scrollTop + Math.max(0, (Math.min(b.height, 40) - h) / 2)) + 'px';
    }
    function hideHoverBar() {
      clearTimeout(hoverHideTimer);
      hoverId = null;
      if (hoverBar) hoverBar.style.display = 'none';
    }
    if (finePointer) {
      messages.addEventListener('mouseover', function (e) {
        if (hoverBar && hoverBar.contains(e.target)) { clearTimeout(hoverHideTimer); return; }
        var id = bubbleIdFrom(e.target);
        if (id) { clearTimeout(hoverHideTimer); if (id !== hoverId || !hoverBar || !hoverBar.parentNode) showHoverBar(id); return; }
        clearTimeout(hoverHideTimer);
        hoverHideTimer = setTimeout(hideHoverBar, 250);
      });
      messages.addEventListener('mouseleave', function () {
        clearTimeout(hoverHideTimer);
        hoverHideTimer = setTimeout(hideHoverBar, 250);
      });
    }

    // Double tap only ever adds a heart - it never takes one back. Undoing is
    // deliberate by design: tap the chip under the message, or use the menu.
    // Two fast taps are far too easy to produce by accident for one of them to
    // silently undo what the other just did.
    function heartTap(id) {
      var rec = index[id];
      if (!rec) return;
      if (!(rec.mineReacts && rec.mineReacts[HEART])) toggleReaction(id, HEART);
      burstHeart(rec.el);
      buzz(14);
    }

    // The burst answers the gesture on the message you tapped, which the chip
    // alone does not: it appears under the bubble, where you are not looking.
    function burstHeart(node) {
      var h = el('span', 'cx-heart-burst', HEART);
      h.setAttribute('aria-hidden', 'true');
      node.appendChild(h);
      var done = false;
      function drop() { if (done) return; done = true; if (h.parentNode) h.parentNode.removeChild(h); }
      h.addEventListener('animationend', drop);
      // animationend never fires under prefers-reduced-motion, and a stray node
      // per double tap would pile up for the life of the conversation.
      setTimeout(drop, 1200);
    }

    // Tapping a message's own reaction chip toggles it - the quickest path back
    // out of a reaction you did not mean to send.
    messages.addEventListener('click', function (e) {
      var chip = e.target.closest('.cx-reaction');
      if (chip) {
        var id = bubbleIdFrom(e.target);
        if (id) toggleReaction(id, chip.dataset.emoji);
        return;
      }
      var quote = e.target.closest('.cx-quote');
      if (quote && quote.dataset.cxTarget) jumpTo(quote.dataset.cxTarget);
    });

    document.addEventListener('click', function (e) {
      if (menu && !menu.hidden && !menu.contains(e.target)) hideMenu();
      if (panel && !panel.hidden && !host.contains(e.target) && !form.contains(e.target)) closePanel();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' && e.key !== 'Esc') return;
      if (menu && !menu.hidden) { hideMenu(); return; }
      if (panel && !panel.hidden) { closePanel(); return; }
      if (replyTo || editing) cancelReply();
    });

    // --- reactions -----------------------------------------------------------
    function toggleReaction(id, emoji) {
      var rec = index[id];
      if (!rec || !canReact) return;
      if (!rec.mineReacts) rec.mineReacts = {};
      var on = !rec.mineReacts[emoji];
      if (on) rec.mineReacts[emoji] = true; else delete rec.mineReacts[emoji];
      paintReaction(rec, emoji, on, true);
      opts.react(id, emoji, on);
    }

    // Renders one reaction chip inside a bubble. counts are kept on the record
    // so a chip disappears only when both sides have removed it.
    function paintReaction(rec, emoji, on, mine) {
      if (!rec.counts) rec.counts = {};
      var c = rec.counts[emoji] || { mine: false, theirs: false };
      if (mine) c.mine = on; else c.theirs = on;
      rec.counts[emoji] = c;
      var total = (c.mine ? 1 : 0) + (c.theirs ? 1 : 0);

      var row = rec.el.querySelector('.cx-reactions');
      var chip = row && row.querySelector('[data-emoji="' + emoji + '"]');
      if (!total) {
        if (chip) chip.remove();
        if (row && !row.firstChild) row.remove();
        return;
      }
      if (!row) {
        row = el('div', 'cx-reactions');
        // The voice app's bubbles are inline-flex so text and delivery ticks sit
        // on one line; a reaction row has to push them into a column or the
        // chip lands beside the text instead of under it.
        rec.el.classList.add('cx-has-reactions');
        rec.el.appendChild(row);
      }
      if (!chip) {
        chip = el('button', 'cx-reaction');
        chip.type = 'button';
        chip.dataset.emoji = emoji;
        row.appendChild(chip);
      }
      chip.textContent = total > 1 ? emoji + ' ' + total : emoji;
      chip.classList.toggle('own', !!c.mine);
      // Optimistic: the chip pops the moment it is tapped, before the server answers.
      if (on) { chip.classList.remove('cx-pop'); void chip.offsetWidth; chip.classList.add('cx-pop'); }
    }

    // --- jump to a quoted message --------------------------------------------
    function jumpTo(id) {
      var rec = index[id];
      if (!rec) return;
      rec.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      rec.el.classList.add('cx-flash');
      setTimeout(function () { rec.el.classList.remove('cx-flash'); }, 900);
    }

    // --- sending -------------------------------------------------------------
    function sendPayload(extra) {
      var payload = {
        id: newId(),
        text: extra.text || '',
        gif: extra.gif || null,
        replyTo: replyTo,
      };
      var ok = opts.send(payload);
      // A host that returns false rejected the message (link filter, no
      // partner); keep the reply context so the user can correct and retry, and
      // report the refusal back so the composer is not cleared either.
      if (ok === false) return false;
      cancelReply();
      return payload;
    }

    function scrollToBottom() {
      messages.scrollTop = messages.scrollHeight;
    }

    // ------------------------------------------------------------------------
    // Controller
    // ------------------------------------------------------------------------
    return {
      REACTIONS: REACTIONS,

      // Turns a plain bubble into an addressable one: registers its id, renders
      // the quoted message it replies to, the GIF it carries and any reactions
      // already on it. Called by the host right after it appends the bubble.
      decorate: function (node, data) {
        data = data || {};
        var id = data.id || newId();
        node.dataset.cxId = id;
        var rec = {
          el: node,
          mine: !!data.mine,
          text: data.text || (data.gif ? 'GIF' : data.voice ? tr('voiceMessage', 'Voice message') : ''),
          plain: data.text || '',
          voice: !!data.voice,
          ts: data.ts || 0,
        };
        index[id] = rec;

        if (data.replyTo) {
          var src = index[data.replyTo];
          // Class rather than a :has() selector - :has() is absent on the older
          // Android WebViews a lot of this traffic arrives on.
          node.classList.add('cx-has-quote');
          var quote = el('div', 'cx-quote');
          quote.dataset.cxTarget = data.replyTo;
          quote.appendChild(el('span', 'cx-quote-who', src && src.mine
            ? tr('replyYou', 'You')
            : tr('replyThem', 'Them')));
          quote.appendChild(el('span', 'cx-quote-text', src ? src.text : tr('replyGone', 'Message')));
          node.insertBefore(quote, node.firstChild);
        }

        if (data.gif) {
          node.classList.add('cx-has-gif');
          var img = document.createElement('img');
          img.className = 'cx-gif-img';
          img.src = data.gif.url;
          img.alt = data.gif.alt || 'GIF';
          img.loading = 'lazy';
          img.decoding = 'async';
          if (data.gif.w && data.gif.h) img.style.aspectRatio = data.gif.w + ' / ' + data.gif.h;
          // Late-loading media would otherwise push the newest message off
          // screen just as it is read.
          img.addEventListener('load', scrollToBottom, { once: true });
          node.appendChild(img);
        }

        if (data.reactions) {
          for (var emoji in data.reactions) {
            if (!Object.prototype.hasOwnProperty.call(data.reactions, emoji)) continue;
            var who = data.reactions[emoji] || [];
            var mineHere = data.myClientId && who.indexOf(data.myClientId) !== -1;
            if (mineHere) {
              if (!rec.mineReacts) rec.mineReacts = {};
              rec.mineReacts[emoji] = true;
              paintReaction(rec, emoji, true, true);
            }
            if (who.length > (mineHere ? 1 : 0)) paintReaction(rec, emoji, true, false);
          }
        }
        return id;
      },

      // A reaction arrived from the other side.
      remoteReaction: function (id, emoji, on) {
        var rec = index[id];
        if (rec) paintReaction(rec, emoji, on, false);
      },

      // Builds the outgoing payload (id + current reply target) for a host that
      // sends from its own submit handler.
      compose: function (text) {
        if (editing) {
          var id = editing;
          if (opts.edit(id, text) === false) return false;
          stopEdit(false);
          return { id: id, text: text, edited: true };
        }
        return sendPayload({ text: text });
      },

      editing: function () { return editing; },
      cancelEdit: function () { if (editing) stopEdit(true); },

      // A message was taken back: forget it, and drop the reply if it was the
      // one being answered.
      forget: function (id) {
        if (replyTo === id) cancelReply();
        if (editing === id) stopEdit(true);
        if (menuTarget === id) hideMenu();
        delete index[id];
      },

      replyTarget: function () { return replyTo; },
      cancelReply: cancelReply,
      closePanel: closePanel,

      // New conversation: drop every id, reply state and open panel.
      // { keep: true } is a re-render of the same conversation: the ids come
      // back as the bubbles are redrawn, so a reply or edit being typed and
      // an open emoji/GIF panel stay put instead of vanishing whenever the
      // other person sends something.
      reset: function (o) {
        index = {};
        hideHoverBar();
        var keep = !!(o && o.keep);
        if (!keep) {
          if (editing) stopEdit(true);
          cancelReply();
          closePanel();
        }
        hideMenu();
        endSwipe(false);
        lastTapId = null;
        // The host is about to empty the list, which detaches the glyph; the
        // next swipe rebuilds it rather than writing to an orphaned node.
        if (hint && hint.parentNode) hint.parentNode.removeChild(hint);
        hint = null;
      },
    };
  }

  window.TalkLiveChatExtras = { attach: attach, REACTIONS: REACTIONS };

  // Full-screen messaging on a desktop: the expand button in a chat panel's
  // header widens it to the whole window. Remembered for next time.
  function initExpand() {
    var KEY = 'tl_chat_full';
    var on = false;
    try { on = localStorage.getItem(KEY) === '1'; } catch (e) { /* storage blocked */ }
    function paint() {
      document.querySelectorAll('[data-chat-expand]').forEach(function (b) {
        var panel = b.closest('aside');
        if (panel) panel.classList.toggle('chat-full', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        var label = on ? 'Exit full screen' : 'Full screen';
        b.title = label; b.setAttribute('aria-label', label);
      });
    }
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-chat-expand]');
      if (!b) return;
      on = !on;
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (err) { /* storage blocked */ }
      paint();
    });
    paint();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initExpand);
  else initExpand();
})();
