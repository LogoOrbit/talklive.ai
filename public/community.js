// /community - the TalkLive forum. Lists topics by category, opens one with
// its replies (threaded, "@Name" on every reply), and lets verified accounts
// start topics and reply. Server: server/community.js, /api/community.
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var state = { cat: '', q: '', topics: [], categories: {}, canPost: false, topic: null, replyTo: null };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function ident() {
    try { return { clientId: localStorage.getItem('talklive_client_id') || '', identityToken: localStorage.getItem('talklive_identity_token') || '' }; } catch (e) { return {}; }
  }
  function qs(extra) {
    var id = ident();
    var p = 'clientId=' + encodeURIComponent(id.clientId || '') + '&identityToken=' + encodeURIComponent(id.identityToken || '');
    return extra ? p + '&' + extra : p;
  }
  function send(method, url, body) {
    var o = { method: method, headers: { Accept: 'application/json' }, cache: 'no-store' };
    if (body) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(Object.assign({}, ident(), body)); }
    return fetch(url, o).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j || {} }; }); });
  }
  function when(ts) {
    var s = Math.round((Date.now() - Number(ts)) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.round(s / 60) + 'm ago';
    if (s < 86400) return Math.round(s / 3600) + 'h ago';
    if (s < 86400 * 7) return Math.round(s / 86400) + 'd ago';
    return new Date(Number(ts)).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function av(name, admin) {
    if (admin) return '<span class="cm-av adm" aria-hidden="true">T</span>';
    var n = String(name || '?').trim() || '?';
    var h = 0; for (var i = 0; i < n.length; i++) h = (h + n.charCodeAt(i) * 7) % 360;
    return '<span class="cm-av" aria-hidden="true" style="background:hsl(' + h + ' 55% 45%)">' + esc(n.charAt(0).toUpperCase()) + '</span>';
  }
  var REASONS = {
    verify: 'Only signed-in accounts with a verified email can post.', rate: 'Slow down a little - try again in a minute.',
    blocked: 'That cannot be posted. Please keep it kind and leave out links and personal details.', invalid: 'Write a title (4+ characters) and some details.',
    locked: 'This topic is closed.', banned: 'Your account cannot post right now.', identity: 'Please reload the page and try again.',
  };
  function reason(b) { return REASONS[b && b.reason] || 'Something went wrong. Please try again.'; }

  // --- list -------------------------------------------------------------
  function renderCats() {
    var cats = [['', 'All']].concat(Object.keys(state.categories).map(function (k) { return [k, state.categories[k]]; }));
    $('cmCats').innerHTML = cats.map(function (c) {
      return '<button type="button" data-cat="' + esc(c[0]) + '" aria-pressed="' + (state.cat === c[0]) + '">' + esc(c[1]) + '</button>';
    }).join('');
    $('cmCat').innerHTML = Object.keys(state.categories).map(function (k) { return '<option value="' + esc(k) + '"' + (k === 'help' ? ' selected' : '') + '>' + esc(state.categories[k]) + '</option>'; }).join('');
  }
  function tag(cat) { return '<span class="cm-tag cm-tag-' + esc(cat) + '">' + esc(state.categories[cat] || cat) + '</span>'; }
  function renderList() {
    var el = $('cmList');
    if (!state.topics.length) {
      el.innerHTML = '<p class="cm-empty">' + (state.q ? 'No topics match that search.' : 'Be the first to start a topic. The answers to the most common questions are below.') + '</p>';
      return;
    }
    el.innerHTML = state.topics.map(function (t) {
      return '<a class="cm-card cm-item" href="/community/' + encodeURIComponent(t.id) + '" data-topic="' + esc(t.id) + '">' + av(t.name)
        + '<div class="cm-item-main"><p class="cm-item-title">' + (t.pinned ? '📌 ' : '') + esc(t.title) + '</p>'
        + '<p class="cm-item-ex">' + esc(t.excerpt) + '</p>'
        + '<div class="cm-meta">' + tag(t.category) + (t.solved ? '<span class="cm-tag cm-tag-solved">Solved</span>' : '') + (t.adminReplied ? '<span class="cm-tag cm-tag-team">Team replied</span>' : '')
        + '<span>' + esc(t.name || 'Someone') + ' · ' + esc(when(t.lastAt)) + '</span>'
        + '<span class="cm-count">' + t.replyCount + (t.replyCount === 1 ? ' reply' : ' replies') + '</span></div></div></a>';
    }).join('');
  }
  function loadList() {
    var extra = (state.cat ? 'category=' + encodeURIComponent(state.cat) : '') + (state.q ? (state.cat ? '&' : '') + 'q=' + encodeURIComponent(state.q) : '');
    return send('GET', '/api/community?' + qs(extra)).then(function (r) {
      // Keep what the server already wrote into the page if the list cannot be fetched.
      if (r.status !== 200) return;
      state.topics = r.body.topics || [];
      state.categories = r.body.categories || state.categories;
      state.canPost = !!r.body.canPost;
      renderCats();
      renderList();
      $('cmSignin').hidden = state.canPost;
    });
  }

  // --- one topic ----------------------------------------------------------
  function replyText(r) {
    var t = String(r.text || '');
    if (!r.replyTo) return esc(t);
    var at = '@' + (r.replyToName || 'someone');
    if (t.indexOf(at) === 0) t = t.slice(at.length).replace(/^[\s,:]+/, '');
    return '<span class="cm-at">' + esc(at) + '</span> ' + esc(t);
  }
  function threaded(list) {
    var by = {}, kids = {}, out = [];
    list.forEach(function (r) { by[r.id] = r; });
    function rootOf(r) { var n = 0; while (r.replyTo && by[r.replyTo] && n++ < 50) r = by[r.replyTo]; return r.id; }
    list.forEach(function (r) { if (r.replyTo && by[r.replyTo]) { var k = rootOf(r); (kids[k] = kids[k] || []).push(r); } });
    list.forEach(function (r) {
      if (r.replyTo && by[r.replyTo]) return;
      out.push([r, 0]);
      (kids[r.id] || []).forEach(function (k) { out.push([k, 1]); });
    });
    return out;
  }
  function renderTopic() {
    var t = state.topic;
    var el = $('cmTopic');
    var replies = threaded(t.replies || []).map(function (p) {
      var r = p[0];
      var name = r.admin ? 'TalkLive' : (r.name || 'Someone');
      return '<div class="cm-r' + (p[1] ? ' sub' : '') + '">' + av(name, r.admin) + '<div class="cm-r-body"><div class="cm-r-head"><b>' + esc(name) + '</b>'
        + (r.admin ? '<span class="cm-tag cm-tag-team">Admin</span>' : '') + '<span class="cm-meta">' + esc(when(r.ts)) + '</span></div>'
        + '<div class="cm-r-text">' + replyText(r) + '</div>'
        + (state.canPost && !t.locked ? '<div class="cm-r-acts"><button type="button" data-reply="' + esc(r.id) + '" data-name="' + esc(name) + '">Reply</button></div>' : '')
        + '</div></div>';
    }).join('');
    var form = '';
    if (t.locked) form = '<p class="cm-signin">This topic is closed to new replies.</p>';
    else if (state.canPost) {
      form = '<form class="cm-reply" id="cmReplyForm">' + (state.replyTo ? '<p class="cm-replying">Replying to <b>' + esc(state.replyTo.name) + '</b><button type="button" id="cmReplyCancel" aria-label="Cancel">&times;</button></p>' : '')
        + '<textarea id="cmReplyText" rows="3" maxlength="2000" placeholder="Write a reply…"></textarea><p class="cm-err" id="cmReplyErr" hidden></p>'
        + '<div class="cm-row"><button type="submit" class="cm-btn">Reply</button></div></form>';
    } else form = '<p class="cm-signin">Sign in with a verified account to reply. <a href="/login">Sign in</a></p>';
    el.innerHTML = '<button type="button" class="cm-back" id="cmBack">&larr; All topics</button>'
      + '<article class="cm-card"><div class="cm-meta">' + tag(t.category) + (t.solved ? '<span class="cm-tag cm-tag-solved">Solved</span>' : '') + (t.locked ? '<span class="cm-tag">Closed</span>' : '') + '</div>'
      + '<h2 class="cm-topic-title">' + esc(t.title) + '</h2>'
      + '<div class="cm-r-head">' + av(t.name) + '<b>' + esc(t.name || 'Someone') + '</b><span class="cm-meta">' + esc(when(t.ts)) + '</span>'
      + (t.mine ? '<button type="button" class="cm-btn cm-ghost" style="margin-inline-start:auto;padding:6px 12px;font-size:13px" id="cmSolve">' + (t.solved ? 'Mark as not solved' : 'Mark as solved') + '</button>' : '') + '</div>'
      + '<p class="cm-body">' + esc(t.body) + '</p>'
      + '<div class="cm-replies">' + (replies || '<p class="cm-meta" style="margin:8px 0 0">No replies yet.</p>') + '</div>' + form + '</article>';
  }
  function openTopic(id, push) {
    return send('GET', '/api/community/' + encodeURIComponent(id) + '?' + qs()).then(function (r) {
      if (r.status !== 200) { showList(true); return; }
      state.topic = r.body.topic;
      state.canPost = !!r.body.canPost;
      state.replyTo = null;
      if (push) history.pushState({ t: id }, '', '/community/' + encodeURIComponent(id));
      document.title = state.topic.title + ' - TalkLive Community';
      ['cmList', 'cmForm', 'cmSignin', 'cmAbout', 'cmFaq'].forEach(function (k) { $(k).hidden = true; });
      document.querySelector('.cm-tools').hidden = true;
      document.querySelector('.cm-hero').hidden = true;
      $('cmTopic').hidden = false;
      renderTopic();
      window.scrollTo(0, 0);
    });
  }
  function showList(push) {
    if (push) history.pushState({}, '', '/community');
    state.topic = null;
    document.title = 'TalkLive Community - Help, Ideas and Bug Reports';
    $('cmTopic').hidden = true;
    $('cmList').hidden = false;
    $('cmAbout').hidden = false;
    $('cmFaq').hidden = false;
    document.querySelector('.cm-tools').hidden = false;
    document.querySelector('.cm-hero').hidden = false;
    loadList();
  }

  // --- events ------------------------------------------------------------
  $('cmCats').addEventListener('click', function (e) {
    var b = e.target.closest('[data-cat]');
    if (!b) return;
    state.cat = b.dataset.cat;
    loadList();
  });
  var searchTimer;
  $('cmSearch').addEventListener('input', function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () { state.q = $('cmSearch').value.trim(); loadList(); }, 250);
  });
  $('cmList').addEventListener('click', function (e) {
    var a = e.target.closest('[data-topic]');
    if (!a || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    openTopic(a.dataset.topic, true);
  });
  $('cmNewBtn').addEventListener('click', function () {
    if (!state.canPost) { $('cmSignin').hidden = false; $('cmSignin').scrollIntoView({ block: 'center' }); return; }
    $('cmForm').hidden = false;
    $('cmTitle').focus();
  });
  $('cmCancel').addEventListener('click', function () { $('cmForm').hidden = true; });
  $('cmForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = $('cmForm').querySelector('button[type=submit]');
    btn.disabled = true;
    $('cmFormErr').hidden = true;
    send('POST', '/api/community', { title: $('cmTitle').value, body: $('cmBody').value, category: $('cmCat').value }).then(function (r) {
      btn.disabled = false;
      if (r.body.ok && r.body.topic) {
        $('cmForm').reset();
        $('cmForm').hidden = true;
        openTopic(r.body.topic.id, true);
        return;
      }
      $('cmFormErr').textContent = reason(r.body);
      $('cmFormErr').hidden = false;
    }, function () { btn.disabled = false; $('cmFormErr').textContent = reason(null); $('cmFormErr').hidden = false; });
  });
  $('cmTopic').addEventListener('click', function (e) {
    if (e.target.closest('#cmBack')) { showList(true); return; }
    if (e.target.closest('#cmSolve')) {
      send('POST', '/api/community/' + encodeURIComponent(state.topic.id) + '/solved', { solved: !state.topic.solved }).then(function (r) {
        if (r.body.ok) { state.topic = r.body.topic; renderTopic(); }
      });
      return;
    }
    var rb = e.target.closest('[data-reply]');
    if (rb) {
      var ta0 = $('cmReplyText');
      var typed = ta0 ? ta0.value : '';
      if (state.replyTo && typed.indexOf('@' + state.replyTo.name + ' ') === 0) typed = typed.slice(state.replyTo.name.length + 2);
      state.replyTo = { id: rb.dataset.reply, name: rb.dataset.name };
      renderTopic();
      var ta = $('cmReplyText');
      ta.value = '@' + state.replyTo.name + ' ' + typed;
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
      return;
    }
    if (e.target.closest('#cmReplyCancel')) {
      var old = state.replyTo, keep = $('cmReplyText').value.replace('@' + old.name + ' ', '');
      state.replyTo = null;
      renderTopic();
      $('cmReplyText').value = keep;
    }
  });
  $('cmTopic').addEventListener('submit', function (e) {
    if (e.target.id !== 'cmReplyForm') return;
    e.preventDefault();
    var text = $('cmReplyText').value.trim();
    if (!text) return;
    var body = { text: text };
    if (state.replyTo) body.replyTo = state.replyTo.id;
    var btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    send('POST', '/api/community/' + encodeURIComponent(state.topic.id) + '/replies', body).then(function (r) {
      btn.disabled = false;
      if (r.body.ok && r.body.topic) { state.topic = r.body.topic; state.replyTo = null; renderTopic(); return; }
      $('cmReplyErr').textContent = reason(r.body);
      $('cmReplyErr').hidden = false;
    }, function () { btn.disabled = false; });
  });
  window.addEventListener('popstate', function () {
    var id = topicFromUrl();
    if (id) openTopic(id, false); else showList(false);
  });

  function topicFromUrl() {
    var m = /^\/community\/([A-Za-z0-9_-]+)/.exec(location.pathname);
    return m ? m[1] : new URLSearchParams(location.search).get('t');
  }
  var first = topicFromUrl();
  loadList().then(function () { if (first) openTopic(first, false); }, function () { /* offline or blocked: the server-rendered page stays */ });
}());
