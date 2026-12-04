// ============================================================================
// TalkLive - "From TalkLive": posts from the team, on the home page
// (docs/SPEC-PROFILE-PROGRESS-POSTS.md section 7).
//
// A Facebook-style card per post: text and image, a reaction bar (like, love,
// haha, wow, sad) with a count per kind and a total, the comment count, the
// comments (the team's replies carry an Admin badge) and a comment box for
// verified accounts - everybody else is asked to sign in with one.
//
// Loaded by app.js the moment the sentinel above the section is scrolled near
// (IntersectionObserver), so the landing page never pays for it. If the server
// has no /api/posts yet, or there is nothing to show, the section stays hidden.
//
//   TalkLivePosts.mount(sectionEl)
//
//   GET  /api/posts?clientId=&identityToken=         -> { posts: [...], canComment }
//   POST /api/posts/:id/react    { clientId, identityToken, type|null } -> post
//   POST /api/posts/:id/comments { clientId, identityToken, text }      -> { ok, comment } | { ok:false, reason }
// ============================================================================
(function (global) {
  'use strict';

  var TYPES = ['like', 'love', 'haha', 'wow', 'sad'];
  var REFRESH_MS = 60000;
  var MAX_COMMENT = 500;

  function tr(key, fallback, vars) {
    var s = fallback;
    if (typeof global.t === 'function') {
      var v = global.t(key, vars);
      if (v && v !== key) return v;
    }
    return vars ? s.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; }) : s;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function identity() {
    try { if (typeof global.TalkLiveIdentity === 'function') return global.TalkLiveIdentity() || {}; } catch (e) { /* not ready */ }
    // Pages without the app (the News page) read the saved identity directly.
    try { return { clientId: localStorage.getItem('talklive_client_id') || '', identityToken: localStorage.getItem('talklive_identity_token') || '' }; } catch (e) { /* storage blocked */ }
    return {};
  }
  function safeImage(src) { return typeof src === 'string' && /^(https?:\/\/|\/[^/])/.test(src) ? src : ''; }

  // --- the five reactions, drawn rather than typed as emoji ------------------------
  var ICON = {
    like: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#2a6fe8"/><path d="M7 11h2.500v7H7zM10.500 11l2.500-5c1.200 0 2 .9 1.700 2.200L14.300 10H17.500c1 0 1.700 1 1.400 1.900l-1.300 4.600c-.2.800-.9 1.500-1.800 1.500h-5.800z" fill="#fff"/></svg>',
    love: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#f0476b"/><path d="M12 18.200s-5.500-3.400-5.500-7.200a3 3 0 0 1 5.500-1.600A3 3 0 0 1 17.500 11c0 3.800-5.500 7.200-5.500 7.200z" fill="#fff"/></svg>',
    haha: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#ffc83d"/><path d="M6.500 10c.7-1.200 2-1.200 2.700 0M14.800 10c.7-1.200 2-1.200 2.700 0" stroke="#4a3200" stroke-width="1.500" stroke-linecap="round" fill="none"/><path d="M6.800 13.200h10.400c0 3-2.300 5-5.200 5s-5.200-2-5.200-5z" fill="#4a3200"/><path d="M9 16.800c1.700-1 4.300-1 6 0-.8 1-1.900 1.400-3 1.400s-2.200-.4-3-1.400z" fill="#f0476b"/></svg>',
    wow: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#ffc83d"/><circle cx="8.600" cy="10" r="1.500" fill="#4a3200"/><circle cx="15.400" cy="10" r="1.500" fill="#4a3200"/><ellipse cx="12" cy="16.400" rx="2.300" ry="3" fill="#4a3200"/><path d="M6.500 6.500c.8-.8 2-1 3-.6M17.500 6.500c-.8-.8-2-1-3-.6" stroke="#4a3200" stroke-width="1.200" stroke-linecap="round" fill="none"/></svg>',
    sad: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#ffc83d"/><circle cx="8.600" cy="10.200" r="1.400" fill="#4a3200"/><circle cx="15.400" cy="10.200" r="1.400" fill="#4a3200"/><path d="M8.200 17c1.100-1.500 2.400-2.100 3.800-2.100s2.700.6 3.800 2.100" stroke="#4a3200" stroke-width="1.600" stroke-linecap="round" fill="none"/><path d="M17.600 12.500c.8 1 1.100 1.800.6 2.500-.6.700-1.700.3-1.500-.9z" fill="#5bc0ff"/></svg>',
  };
  var TAGS = { update: 'Update', feature: 'New feature', upcoming: 'Coming soon', fix: 'Fix', event: 'Event' };
  var NAME = { like: 'Like', love: 'Love', haha: 'Haha', wow: 'Wow', sad: 'Sad' };
  function typeName(k) { return tr('reaction_' + k, NAME[k]); }
  // The team's avatar: a clean person silhouette on a calm brand-blue disc.
  var LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="tlpg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3b4a66"/><stop offset="1" stop-color="#1f2a40"/></linearGradient></defs><circle cx="16" cy="16" r="16" fill="url(#tlpg)"/><circle cx="16" cy="12.500" r="5" fill="#cfe0ff"/><path d="M6.500 27c.4-5.200 4.300-8.300 9.500-8.300s9.100 3.100 9.500 8.300A15.900 15.900 0 0 1 16 32a15.900 15.900 0 0 1-9.500-5z" fill="#cfe0ff"/></svg>';
  // A custom pushpin: domed brand-blue head with a highlight, a collar and a
  // silver needle, tilted like it was just pressed in.
  var PIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><defs>'
    + '<linearGradient id="tlPinHead" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5aa2ff"/><stop offset="1" stop-color="#1f5fd6"/></linearGradient>'
    + '<linearGradient id="tlPinNeedle" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e5e9f0"/><stop offset="1" stop-color="#8b95a7"/></linearGradient></defs>'
    + '<path d="M11.2 14.6 12 22.4l.8-7.8z" fill="url(#tlPinNeedle)"/>'
    + '<path d="M8.2 13.2h7.6c.5 0 .8-.5.6-.9l-1.3-2.4H8.9l-1.3 2.4c-.2.4.1.9.6.9z" fill="#174bb0"/>'
    + '<path d="M9 9.9 8.4 4.6C8.3 3.7 9 3 9.9 3h4.2c.9 0 1.6.7 1.5 1.6L15 9.9z" fill="url(#tlPinHead)"/>'
    + '<path d="M10.3 4.4c.6-.3 1.4-.3 1.9 0l-.4 4.3h-1.2z" fill="#fff" opacity=".45"/></svg>';

  var CSS = '.tl-posts{width:100%;max-width:none;align-self:stretch;box-sizing:border-box;margin:18px auto 0;padding:0;text-align:start;contain:layout}.tl-posts[hidden]{display:none}'
    + '.tl-posts .tl-posts-title{margin:0 0 10px;font-size:13px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}'
    + '.tl-post{background:var(--bg-2);border:1px solid var(--line);border-radius:16px;margin:0 0 16px;overflow:hidden;color:var(--text);box-shadow:0 6px 24px -14px rgba(0,0,0,.5)}'
    + '.tl-post-head{display:flex;align-items:center;gap:10px;padding:12px 14px 4px}'
    + '.tl-post-av{width:40px;height:40px;flex:none;border-radius:50%;overflow:hidden}.tl-post-av svg{width:100%;height:100%}'
    + '.tl-post-who{display:flex;flex-direction:column;min-width:0}.tl-post-who strong{font-size:15px;display:flex;align-items:center;gap:6px}'
    + '.tl-post-who small{color:var(--muted);font-size:12.5px}'
    + '.tl-post-tag{display:inline-block;padding:1px 7px;border-radius:999px;font-size:10.5px;font-weight:800;letter-spacing:.03em;text-transform:uppercase;color:#fff;background:linear-gradient(135deg,#2a6fe8,#00a8cc)}'
    + '.tl-post-pin{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;margin-inline-start:4px;border-radius:50%;background:rgba(42,111,232,.14);transform:rotate(28deg);filter:drop-shadow(0 1px 1px rgba(0,0,0,.35))}.tl-post-pin svg{width:15px;height:15px}'
    + '.tl-posts .tl-news-title{margin:8px 14px 0;font-size:19px;line-height:1.3;font-weight:800;color:var(--text)}'
    + '.tl-news-tag{display:inline-block;vertical-align:2px;margin-inline-end:8px;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#fff;background:#2a6fe8}'
    + '.tl-news-tag-feature{background:#1f9d55}.tl-news-tag-upcoming{background:#8b5cf6}.tl-news-tag-fix{background:#d97706}.tl-news-tag-event{background:#e0457b}'
    + '.tl-news-empty{text-align:center;color:var(--muted);padding:40px 12px}'
    + '.tl-posts .tl-post-text{margin:6px 14px 12px;font-size:15.5px;line-height:1.55;color:var(--text);overflow-wrap:anywhere}.tl-ln{display:block}.tl-ln.tl-li{padding-inline-start:1.1em;text-indent:-1.1em;margin-top:.35em}.tl-ln.tl-h{font-weight:800;margin-top:.1em}.tl-ln.tl-gap{height:.7em}'
    + '.tl-post-img{display:block;width:100%;max-height:560px;object-fit:contain;background:var(--bg-glow)}'
    + '.tl-post-stats{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;color:var(--muted);font-size:13.5px}'
    + '.tl-post-reacts{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-height:22px}'
    + '.tl-post-reacts span{display:inline-flex;align-items:center;gap:3px}.tl-post-reacts svg{width:18px;height:18px}'
    + '.tl-post-total{font-weight:700;color:var(--text)}'
    + '.tl-post-cc{background:none;border:0;padding:0;font:inherit;color:inherit;cursor:pointer}.tl-post-cc:hover{text-decoration:underline}'
    + '.tl-post-bar{position:relative;display:flex;border-top:1px solid var(--line);margin:0 14px}'
    + '.tl-post-act{flex:1;display:flex;align-items:center;justify-content:center;gap:7px;padding:10px 6px;margin:2px 0;background:none;border:0;border-radius:10px;font:inherit;font-size:14.5px;font-weight:700;color:var(--muted);cursor:pointer}'
    + '.tl-post-act:hover{background:color-mix(in srgb,var(--text) 7%,transparent)}.tl-post-act svg{width:19px;height:19px}'
    + '.tl-post-act.on{color:var(--accent-2)}'
    + '.tl-post-pick{position:absolute;left:0;bottom:calc(100% + 6px);z-index:3;display:flex;gap:4px;padding:6px 8px;border-radius:999px;background:var(--bg-2);border:1px solid var(--line);box-shadow:0 10px 30px rgba(0,0,0,.45);opacity:0;visibility:hidden;transform:translateY(6px) scale(.96);transition:opacity .15s,transform .15s,visibility .15s}'
    + '.tl-post-pick.open{opacity:1;visibility:visible;transform:none}'
    + '.tl-post-pick button{display:flex;flex-direction:column;align-items:center;gap:1px;width:46px;padding:4px 0;background:none;border:0;border-radius:12px;color:var(--muted);font:inherit;font-size:10.5px;cursor:pointer;transition:transform .12s}'
    + '.tl-post-pick button:hover,.tl-post-pick button:focus-visible{transform:translateY(-4px) scale(1.12)}'
    + '.tl-post-pick button.on{background:color-mix(in srgb,var(--accent) 22%,transparent)}.tl-post-pick svg{width:30px;height:30px}'
    + '.tl-post-comments{padding:4px 14px 14px;border-top:1px solid var(--line)}.tl-post-comments[hidden]{display:none}'
    + '.tl-cm{display:flex;gap:9px;margin-top:10px}.tl-cm-av{width:32px;height:32px;flex:none;border-radius:50%;overflow:hidden;display:grid;place-items:center;background:var(--bg-glow)}'
    + '.tl-cm-av svg{width:100%;height:100%}.tl-cm-body{min-width:0;padding:8px 12px;border-radius:16px;background:color-mix(in srgb,var(--text) 7%,transparent)}'
    + '.tl-cm-name{font-size:13px;font-weight:800;display:flex;align-items:center;gap:6px;flex-wrap:wrap}.tl-cm-time{font-weight:500;color:var(--muted);font-size:11.5px}'
    + '.tl-posts .tl-cm-text{margin:2px 0 0;font-size:14.5px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere}'
    + '.tl-posts .tl-cm-re{font-size:12px;color:var(--muted);margin-top:1px}.tl-posts .tl-cm-liked{font-size:12px;color:var(--muted);margin-top:4px}'
    + '.tl-cm.tl-cm-reply{margin-inline-start:41px}.tl-cm.tl-cm-reply .tl-cm-av{width:26px;height:26px}'
    + '.tl-cm-wrap{min-width:0}.tl-cm-acts{display:flex;gap:12px;padding:3px 12px 0;font-size:12px}.tl-cm-acts button{background:none;border:0;padding:0;color:var(--muted);font:inherit;font-weight:700;cursor:pointer}.tl-cm-acts button:hover{color:var(--text);text-decoration:underline}'
    + '.tl-cm-at{color:var(--accent-2,#4ea1ff);font-weight:700}'
    + '.tl-post-replying{display:flex;align-items:center;gap:8px;margin:10px 0 -4px;font-size:12.5px;color:var(--muted)}.tl-post-replying b{color:var(--text)}.tl-post-replying button{background:none;border:0;color:var(--muted);font-size:16px;line-height:1;cursor:pointer;padding:0 4px}'
    + '.tl-post-form{display:flex;gap:8px;align-items:flex-end;margin-top:12px}'
    + '.tl-post-form textarea{flex:1;min-height:40px;max-height:120px;resize:vertical;padding:9px 14px;border-radius:20px;border:1px solid var(--line);background:color-mix(in srgb,var(--text) 6%,transparent);color:var(--text);font:inherit;font-size:14.5px}'
    + '.tl-post-form button{flex:none;padding:10px 16px;border-radius:999px;border:0;font:inherit;font-weight:800;font-size:14px;color:#fff;cursor:pointer;background:linear-gradient(135deg,#2a6fe8,#00a8cc)}'
    + '.tl-post-form button:disabled{opacity:.5;cursor:default}'
    + '.tl-posts .tl-post-note{margin:12px 0 0;padding:10px 14px;border-radius:12px;background:color-mix(in srgb,var(--text) 6%,transparent);font-size:13.5px;color:var(--muted);display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}'
    + '.tl-post-note button{border:0;border-radius:999px;padding:7px 14px;font:inherit;font-weight:800;font-size:13px;color:#fff;cursor:pointer;background:linear-gradient(135deg,#2a6fe8,#00a8cc)}'
    + '.tl-posts .tl-post-err{margin:8px 0 0;font-size:13px;color:var(--danger,#ff5470)}'
    + '@media (prefers-reduced-motion:reduce){.tl-post-pick,.tl-post-pick button{transition:none}}';

  function when(ts) {
    var d = Number(ts);
    if (!d) return '';
    var s = Math.round((Date.now() - d) / 1000);
    if (s < 60) return tr('postJustNow', 'just now');
    try {
      var rtf = new Intl.RelativeTimeFormat(document.documentElement.lang || undefined, { numeric: 'auto', style: 'short' });
      if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
      if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
      if (s < 86400 * 7) return rtf.format(-Math.round(s / 86400), 'day');
      return new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    } catch (e) { return new Date(d).toLocaleDateString(); }
  }

  // opts.poll === false: load once and never refresh (the call screen).
  function mount(root, opts) {
    if (!root || root.dataset.mounted) return;
    root.dataset.mounted = '1';
    var style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    var state = { posts: [], canComment: false, open: {}, pickFor: null, replyTo: {} };
    var inner = root.querySelector('.tl-posts-inner');
    var pickTimer = null;

    function request(method, url, body) {
      var opts = { method: method, headers: { Accept: 'application/json' }, cache: 'no-store' };
      if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
      return fetch(url, opts).then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { return { status: r.status, body: j }; }); });
    }
    function withId(extra) {
      var id = identity();
      return Object.assign({ clientId: id.clientId || '', identityToken: id.identityToken || '' }, extra || {});
    }

    function faceFor(c) {
      if (c.admin) return '<span class="tl-cm-av">' + LOGO + '</span>';
      var html = '';
      try { if (typeof global.avatarFaceHtml === 'function' && c.avatar) html = global.avatarFaceHtml(c.avatar, 32); } catch (e) { html = ''; }
      return '<span class="tl-cm-av">' + html + '</span>';
    }
    // A reply starts with "@Name" in the accent colour, so everyone can see
    // whom it answers - the owner's replies included.
    function replyText(c) {
      var who = c.replyTo ? (c.replyToName || tr('someone', 'Someone')) : '';
      var text = String(c.text || '');
      if (!who) return esc(text);
      var at = '@' + who;
      if (text.indexOf(at) === 0) text = text.slice(at.length).replace(/^[\s,:]+/, '');
      return '<span class="tl-cm-at">' + esc(at) + '</span> ' + esc(text);
    }
    function commentHtml(c, postId) {
      var name = c.admin ? 'TalkLive' : (c.name || tr('someone', 'Someone'));
      return '<div class="tl-cm' + (c.depth ? ' tl-cm-reply' : '') + '">' + faceFor(c) + '<div class="tl-cm-wrap"><div class="tl-cm-body"><div class="tl-cm-name">' + esc(name)
        + (c.admin ? '<span class="tl-post-tag">' + esc(tr('adminBadge', 'Admin')) + '</span>' : '')
        + '<span class="tl-cm-time">' + esc(when(c.ts)) + (c.editedAt ? ' · ' + esc(tr('postEdited', 'edited')) : '') + '</span></div>'
        + '<p class="tl-cm-text">' + replyText(c) + '</p>'
        + (c.liked ? '<div class="tl-cm-liked">\u2764\ufe0f ' + esc(tr('postLikedByTalkLive', 'Liked by TalkLive')) + '</div>' : '')
        + '</div>'
        + (canCommentOn(find(postId)) ? '<div class="tl-cm-acts"><button type="button" data-reply-post="' + esc(postId) + '" data-reply-id="' + esc(c.id) + '" data-reply-name="' + esc(name) + '">' + esc(tr('postReply', 'Reply')) + '</button></div>' : '')
        + '</div></div>';
    }

    // A thread: each top-level comment, then every reply under it (replies to
    // replies included) in the order they were written, one level indented.
    function threaded(list) {
      var byId = {}, kids = {}, out = [];
      list.forEach(function (c) { byId[c.id] = c; });
      function rootOf(c) {
        var seen = 0;
        while (c.replyTo && byId[c.replyTo] && seen++ < 50) c = byId[c.replyTo];
        return c.id;
      }
      list.forEach(function (c) {
        if (c.replyTo && byId[c.replyTo]) { var r = rootOf(c); (kids[r] = kids[r] || []).push(c); }
      });
      list.forEach(function (c) {
        if (c.replyTo && byId[c.replyTo]) return;
        out.push(Object.assign({}, c, { depth: 0 }));
        (kids[c.id] || []).forEach(function (k) { out.push(Object.assign({}, k, { depth: 1 })); });
      });
      return out;
    }

    // Plain text with line breaks: "• " lines become hanging bullets, a line before a bullet is a heading.
    function textHtml(t) {
      var lines = String(t).split('\n');
      return lines.map(function (ln, i) {
        if (!ln.trim()) return '<span class="tl-ln tl-gap"></span>';
        if (ln.indexOf('\u2022 ') === 0) return '<span class="tl-ln tl-li">' + esc(ln) + '</span>';
        var next = lines[i + 1] || '';
        return '<span class="tl-ln' + (next.indexOf('\u2022 ') === 0 ? ' tl-h' : '') + '">' + esc(ln) + '</span>';
      }).join('');
    }

    function postHtml(p) {
      var counts = p.counts || {};
      var total = Number(counts.total) || 0;
      var open = !!state.open[p.id];
      var cc = Number(p.commentCount) || (p.comments ? p.comments.length : 0);
      var img = safeImage(p.image);
      var reacts = TYPES.filter(function (k) { return counts[k] > 0; }).map(function (k) {
        return '<span title="' + esc(typeName(k)) + '">' + ICON[k] + counts[k] + '</span>';
      }).join('');
      var mine = p.mine && ICON[p.mine] ? p.mine : null;
      var comments = threaded(p.comments || []).map(function (c) { return commentHtml(c, p.id); }).join('');
      var rt = state.replyTo[p.id];
      var form;
      if (canCommentOn(p)) {
        form = (rt ? '<p class="tl-post-replying">' + tr('postReplyingTo', 'Replying to {name}', { name: '<b>' + esc(rt.name) + '</b>' }) + '<button type="button" data-reply-cancel="' + esc(p.id) + '" aria-label="' + esc(tr('cancel', 'Cancel')) + '">&times;</button></p>' : '')
          + '<form class="tl-post-form" data-form="' + esc(p.id) + '"><textarea rows="1" maxlength="' + MAX_COMMENT + '" placeholder="' + esc(tr('postCommentPlaceholder', 'Write a comment...'))
          + '" aria-label="' + esc(tr('postCommentPlaceholder', 'Write a comment...')) + '"></textarea><button type="submit">' + esc(tr('postSend', 'Send')) + '</button></form><p class="tl-post-err" hidden></p>';
      } else {
        form = '<p class="tl-post-note"><span>' + esc(tr('postSignInToComment', 'Sign in with a verified account to comment')) + '</span><button type="button" data-signin="1">'
          + esc(tr('signIn', 'Sign in')) + '</button></p>';
      }
      return '<article class="tl-post" data-post="' + esc(p.id) + '">'
        + '<div class="tl-post-head"><span class="tl-post-av">' + LOGO + '</span><span class="tl-post-who"><strong>TalkLive <span class="tl-post-tag">' + esc(tr('adminBadge', 'Admin')) + '</span>'
        + (p.pinned ? '<span class="tl-post-pin" role="img" title="' + esc(tr('postPinned', 'Pinned')) + '" aria-label="' + esc(tr('postPinned', 'Pinned')) + '">' + PIN + '</span>' : '') + '</strong><small>' + esc(when(p.createdAt)) + '</small></span></div>'
        + (p.kind === 'news' && p.title ? '<h3 class="tl-news-title">' + (p.tag && TAGS[p.tag] ? '<span class="tl-news-tag tl-news-tag-' + esc(p.tag) + '">' + esc(tr('newsTag_' + p.tag, TAGS[p.tag])) + '</span>' : '') + esc(p.title) + '</h3>' : '')
        + (p.countdown ? '<div class="tl-lc-host"></div>' : '')
        + (p.text && !p.countdown ? '<p class="tl-post-text">' + textHtml(p.text) + '</p>' : '')
        + (img && !p.countdown ? '<img class="tl-post-img" src="' + esc(img) + '" alt="" loading="lazy" decoding="async">' : '')
        + '<div class="tl-post-stats"><div class="tl-post-reacts">' + reacts + (total ? '<span class="tl-post-total">' + total + '</span>' : '') + '</div>'
        + '<button type="button" class="tl-post-cc" data-toggle="' + esc(p.id) + '">' + esc(tr('postComments', '{n} comments', { n: cc })) + '</button></div>'
        + '<div class="tl-post-bar">'
        + '<div class="tl-post-pick' + (state.pickFor === p.id ? ' open' : '') + '" role="group" aria-label="' + esc(tr('postReact', 'React')) + '">'
        + TYPES.map(function (k) {
          return '<button type="button" data-react="' + k + '" class="' + (mine === k ? 'on' : '') + '" aria-label="' + esc(typeName(k)) + '" aria-pressed="' + (mine === k ? 'true' : 'false') + '">' + ICON[k]
            + '<span>' + (counts[k] || 0) + '</span></button>';
        }).join('') + '</div>'
        + '<button type="button" class="tl-post-act' + (mine ? ' on' : '') + '" data-main="' + esc(p.id) + '" aria-haspopup="true">'
        + (mine ? ICON[mine] : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 11h-3v9h3zM7 11l4-7c1.700 0 2.600 1.300 2.200 2.800L12.600 10H19c1.200 0 2 1.100 1.700 2.200l-1.500 6c-.3 1-1.100 1.800-2.200 1.800H7"/></svg>')
        + '<span>' + esc(mine ? typeName(mine) : typeName('like')) + '</span></button>'
        + '<button type="button" class="tl-post-act" data-toggle="' + esc(p.id) + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a7.500 7.500 0 0 1-11 6.600L4 20l1.400-4.600A7.500 7.500 0 1 1 20 12z"/></svg><span>'
        + esc(tr('postComment', 'Comment')) + '</span></button>'
        + (p.countdown ? '<button type="button" class="tl-post-act" data-share="' + esc(p.id) + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.600 13.500l6.800 4M15.400 6.500l-6.800 4"/></svg><span>' + esc(tr('postShare', 'Share')) + '</span></button>' : '')
        + '</div>'
        + '<div class="tl-post-comments"' + (open ? '' : ' hidden') + '>' + comments + form + '</div></article>';
    }

    function render() {
      if (!state.posts.length) {
        if (opts && opts.emptyText) { root.hidden = false; inner.innerHTML = '<p class="tl-news-empty">' + esc(opts.emptyText) + '</p>'; return; }
        root.hidden = true; return;
      }
      root.hidden = false;
      var focus = document.activeElement;
      var keep = null;
      if (focus && focus.tagName === 'TEXTAREA' && inner.contains(focus)) {
        var form = focus.closest('[data-form]');
        keep = { id: form && form.dataset.form, value: focus.value, start: focus.selectionStart };
      }
      inner.innerHTML = (opts && opts.kind === 'news' ? '' : '<h2 class="tl-posts-title">' + esc(tr('postsTitle', 'From TalkLive')) + '</h2>') + shownPosts().map(postHtml).join('');
      if (opts && opts.launchCard) placeLaunchCard(inner);
      if (keep && keep.id) {
        var ta = inner.querySelector('[data-form="' + CSS_escape(keep.id) + '"] textarea');
        if (ta) { ta.value = keep.value; try { ta.focus({ preventScroll: true }); ta.setSelectionRange(keep.start, keep.start); } catch (e) { /* ignore */ } }
      }
    }
    // The countdown post sits right after the pinned post(s), and only where
    // the countdown card is drawn (the home feed); elsewhere it is left out.
    function shownPosts() {
      var cd = state.posts.filter(function (p) { return p.countdown; });
      var rest = state.posts.filter(function (p) { return !p.countdown; });
      if (!(opts && opts.launchCard) || !cd.length) return rest;
      var at = 0;
      while (at < rest.length && rest[at].pinned) at++;
      return rest.slice(0, at).concat(cd.slice(0, 1), rest.slice(at));
    }
    // Verified accounts comment anywhere; guests only on the countdown post.
    function canCommentOn(p) { return state.canComment || !!(p && p.countdown && state.canCommentOpen); }
    function CSS_escape(s) { return String(s).replace(/["\\]/g, '\\$&'); }

    function replacePost(updated) {
      if (!updated || !updated.id) return;
      state.posts = state.posts.map(function (p) { return p.id === updated.id ? updated : p; });
    }
    function find(id) { return state.posts.filter(function (p) { return p.id === id; })[0]; }

    function react(id, type) {
      var p = find(id);
      if (!p) return;
      var next = p.mine === type ? null : type;
      // Painted straight away; the server's answer replaces it.
      var counts = Object.assign({}, p.counts || {});
      if (p.mine) counts[p.mine] = Math.max(0, (counts[p.mine] || 0) - 1);
      if (next) counts[next] = (counts[next] || 0) + 1;
      counts.total = TYPES.reduce(function (n, k) { return n + (counts[k] || 0); }, 0);
      var before = p;
      replacePost(Object.assign({}, p, { counts: counts, mine: next }));
      state.pickFor = null;
      render();
      request('POST', '/api/posts/' + encodeURIComponent(id) + '/react', withId({ type: next })).then(function (r) {
        if (r.status === 200 && r.body && r.body.id) replacePost(r.body);
        else replacePost(before);
        render();
      }, function () { replacePost(before); render(); });
    }

    function sendComment(id, form) {
      var ta = form.querySelector('textarea');
      var btn = form.querySelector('button');
      var err = form.nextElementSibling;
      var text = ta.value.trim();
      if (!text) return;
      btn.disabled = true;
      if (err) err.hidden = true;
      var rt = state.replyTo[id];
      var body = { text: text.slice(0, MAX_COMMENT) };
      if (rt) body.replyTo = rt.id;
      request('POST', '/api/posts/' + encodeURIComponent(id) + '/comments', withId(body)).then(function (r) {
        var b = r.body || {};
        if (b.ok && b.comment) {
          delete state.replyTo[id];
          var p = find(id);
          if (p) replacePost(Object.assign({}, p, { comments: (p.comments || []).concat([b.comment]), commentCount: (Number(p.commentCount) || 0) + 1 }));
          render();
          return;
        }
        btn.disabled = false;
        var msg = { verify: tr('postNeedVerify', 'Only verified accounts can comment.'), rate: tr('postRate', 'Slow down a little - try again in a minute.'), blocked: tr('postBlocked', 'That comment cannot be posted.') }[b.reason]
          || tr('postFailed', 'Could not post your comment.');
        if (err) { err.textContent = msg; err.hidden = false; }
      }, function () {
        btn.disabled = false;
        if (err) { err.textContent = tr('postFailed', 'Could not post your comment.'); err.hidden = false; }
      });
    }

    inner.addEventListener('click', function (e) {
      var post = e.target.closest('[data-post]');
      var id = post && post.dataset.post;
      var rbtn = e.target.closest('[data-react]');
      if (rbtn && id) { react(id, rbtn.dataset.react); return; }
      var main = e.target.closest('[data-main]');
      if (main && id) {
        // A tap on the main button likes (or undoes); hover or long-press opens the picker.
        var p = find(id);
        react(id, p && p.mine ? p.mine : 'like');
        return;
      }
      var rb = e.target.closest('[data-reply-id]');
      if (rb) {
        var pid = rb.dataset.replyPost, nm = rb.dataset.replyName, prev = state.replyTo[pid];
        var ta0 = inner.querySelector('[data-form="' + CSS_escape(pid) + '"] textarea');
        var typed = ta0 ? ta0.value : '';
        if (prev && typed.indexOf('@' + prev.name + ' ') === 0) typed = typed.slice(prev.name.length + 2);
        state.replyTo[pid] = { id: rb.dataset.replyId, name: nm };
        state.open[pid] = true;
        render();
        var ta = inner.querySelector('[data-form="' + CSS_escape(pid) + '"] textarea');
        if (ta) {
          ta.value = '@' + nm + ' ' + typed;
          ta.focus();
          try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (er) { /* ignore */ }
        }
        return;
      }
      var rc = e.target.closest('[data-reply-cancel]');
      if (rc) {
        var cid = rc.dataset.replyCancel, old = state.replyTo[cid];
        delete state.replyTo[cid];
        var t2 = inner.querySelector('[data-form="' + CSS_escape(cid) + '"] textarea');
        var keepText = t2 && old ? t2.value.replace('@' + old.name + ' ', '') : '';
        render();
        var t3 = inner.querySelector('[data-form="' + CSS_escape(cid) + '"] textarea');
        if (t3) { t3.value = keepText; t3.focus(); }
        return;
      }
      var sh = e.target.closest('[data-share]');
      if (sh) { sharePost(sh); return; }
      var tg = e.target.closest('[data-toggle]');
      if (tg && id) { state.open[id] = !state.open[id]; state.pickFor = null; render(); return; }
      if (e.target.closest('[data-signin]')) {
        if (typeof global.openAuthPage === 'function') global.openAuthPage('login');
        else location.href = '/login';
      }
    });
    inner.addEventListener('submit', function (e) {
      var form = e.target.closest('[data-form]');
      if (!form) return;
      e.preventDefault();
      sendComment(form.dataset.form, form);
    });
    inner.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && e.target.tagName === 'TEXTAREA') {
        var form = e.target.closest('[data-form]');
        if (form) { e.preventDefault(); sendComment(form.dataset.form, form); }
      }
    });
    // The picker: open on hover (mouse) or a long press (touch), close when the pointer leaves.
    function setPick(id, on) {
      var el = id && inner.querySelector('[data-post="' + CSS_escape(id) + '"] .tl-post-pick');
      if (!el) return;
      el.classList.toggle('open', on);
      state.pickFor = on ? id : null;
    }
    inner.addEventListener('pointerover', function (e) {
      if (e.pointerType === 'touch') return;
      var bar = e.target.closest('.tl-post-bar');
      var post = bar && bar.closest('[data-post]');
      if (!post) return;
      clearTimeout(pickTimer);
      if (e.target.closest('[data-main], .tl-post-pick')) setPick(post.dataset.post, true);
    });
    inner.addEventListener('pointerout', function (e) {
      var post = e.target.closest('[data-post]');
      if (!post || post.contains(e.relatedTarget) && e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.tl-post-bar')) return;
      clearTimeout(pickTimer);
      pickTimer = setTimeout(function () { if (state.pickFor) setPick(state.pickFor, false); }, 250);
    });
    var pressTimer = null;
    inner.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'touch') return;
      var main = e.target.closest('[data-main]');
      if (!main) return;
      var id = main.closest('[data-post]').dataset.post;
      pressTimer = setTimeout(function () { pressTimer = null; setPick(id, true); main.dataset.long = '1'; }, 450);
    });
    ['pointerup', 'pointercancel'].forEach(function (n) {
      inner.addEventListener(n, function () { clearTimeout(pressTimer); });
    });
    inner.addEventListener('click', function (e) {
      var main = e.target.closest('[data-main]');
      if (main && main.dataset.long) { delete main.dataset.long; e.stopImmediatePropagation(); }
    }, true);
    document.addEventListener('click', function (e) {
      if (state.pickFor && !e.target.closest('.tl-post-bar')) setPick(state.pickFor, false);
    });

    // Open one post's comments and bring it into view (a reply notification).
    var wantOpen = null;
    function reveal() {
      if (!wantOpen) return;
      var art = inner.querySelector('[data-post="' + wantOpen.replace(/[^A-Za-z0-9_-]/g, '') + '"]');
      if (!art) {
        // A news item is not in the home feed: open it on the News page.
        if (state.posts.length && opts && opts.kind === 'post') location.href = '/news#' + encodeURIComponent(wantOpen);
        return;
      }
      wantOpen = null;
      art.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    root.tlOpenPost = function (id) {
      if (!id) return;
      wantOpen = String(id);
      state.open[wantOpen] = true;
      if (state.posts.length) { render(); reveal(); } else load();
    };

    // The last posts this browser saw, drawn at once while fresh ones load,
    // so the section never sits empty on a slow connection.
    var CACHE_KEY = 'tl_posts_cache_' + ((opts && opts.kind) || 'all');
    try {
      var cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (cached && Array.isArray(cached.posts) && cached.posts.length && Date.now() - cached.t < 14 * 864e5) {
        state.posts = cached.posts;
        state.canComment = !!cached.canComment;
        state.canCommentOpen = !!cached.canCommentOpen;
        root.classList.remove('tl-posts-wait');
        render();
      }
    } catch (e) { /* storage blocked or bad JSON */ }

    var loading = false;
    function load() {
      if (loading) return Promise.resolve();
      loading = true;
      var id = identity();
      var qs = '?clientId=' + encodeURIComponent(id.clientId || '') + '&identityToken=' + encodeURIComponent(id.identityToken || '')
        + (opts && opts.kind ? '&kind=' + encodeURIComponent(opts.kind) : '');
      // The home page starts this request in its <head> (index.html), long
      // before this script arrives; use it once.
      // On a first visit it went out before this browser had an ID: draw it,
      // then ask again as this person (their reactions, whether they can comment).
      var e = global.tlPostsEarly;
      var early = e && /[?&]kind=post(&|$)/.test(qs) ? e.p : null;
      var again = !!early && e.qs !== qs;
      if (early) global.tlPostsEarly = null;
      if (again) early = early.then(function (r) { setTimeout(load, 0); return r; });
      return (early || request('GET', '/api/posts' + qs)).then(function (r) {
        loading = false;
        root.classList.remove('tl-posts-wait');
        var b = r.body;
        if (r.status !== 200 || !b || !Array.isArray(b.posts)) { if (!state.posts.length) root.hidden = true; return; }
        state.posts = b.posts.filter(function (p) { return p && p.id; });
        state.canComment = !!b.canComment;
        state.canCommentOpen = !!b.canCommentOpen;
        try { localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), posts: state.posts.slice(0, 20), canComment: state.canComment, canCommentOpen: state.canCommentOpen })); } catch (e) { /* storage full or blocked */ }
        render();
        reveal();
      }, function () { loading = false; root.classList.remove('tl-posts-wait'); root.hidden = !state.posts.length; });
    }
    load();
    // Reactions and comments from other people show up without a reload, while
    // the section is on screen.
    var visible = false;
    if (opts && opts.poll === false) { global.addEventListener('i18n-changed', render); return; }
    if ('IntersectionObserver' in global) {
      new IntersectionObserver(function (entries) { visible = entries[0].isIntersecting; }).observe(root);
    }
    setInterval(function () {
      if (!document.hidden && visible && !(document.activeElement && document.activeElement.tagName === 'TEXTAREA')) load();
    }, REFRESH_MS);
    // Signing in changes whether comments are open.
    global.addEventListener('i18n-changed', render);
  }

  // ---- Android launch countdown: a card right after the pinned post. -------
  // Counts down to midnight on 9 Dec 2026 in the visitor's own timezone. One
  // node lives for the page's lifetime and is moved back in after every
  // render, so the clock and its animation never restart.
  var LAUNCH_AT = new Date(2026, 11, 9, 0, 0, 0, 0).getTime();
  var LC_CSS = '.tl-lc{position:relative;overflow:hidden;margin:0 0 16px;border-radius:16px;padding:22px 16px 20px;text-align:center;color:#eef0ff;'
    + 'background:radial-gradient(120% 90% at 50% 0%,#1b1640 0%,#0a0b16 55%,#05060b 100%);border:1px solid rgba(139,123,255,.28);box-shadow:0 10px 40px -18px rgba(110,90,255,.6);text-decoration:none;display:block;cursor:pointer;isolation:isolate}'
    + '.tl-lc-host{padding:2px 12px 12px}.tl-lc-host .tl-lc{margin:0}'
    + '.tl-lc canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}'
    + '.tl-lc-ghost{position:absolute;inset:0;display:grid;place-items:center;pointer-events:none}'
    + '.tl-lc-ghost img{width:min(70%,300px);height:auto;opacity:.18;mix-blend-mode:screen;filter:blur(9px) grayscale(.3);animation:tlLcGhost 14s ease-in-out infinite}'
    + '@keyframes tlLcGhost{50%{opacity:.3;transform:scale(1.05);filter:blur(5px) grayscale(.15)}}'
    + '.tl-lc-fog{position:absolute;inset:-20% -60%;pointer-events:none;filter:blur(30px)}'
    + '.tl-lc-fog.a{background:radial-gradient(24% 20% at 32% 45%,rgba(120,110,190,.22),transparent 70%),radial-gradient(20% 18% at 64% 60%,rgba(90,100,170,.2),transparent 70%);animation:tlLcFogA 60s linear infinite alternate}'
    + '.tl-lc-fog.b{background:radial-gradient(22% 16% at 55% 40%,rgba(70,150,200,.13),transparent 70%),radial-gradient(26% 20% at 40% 65%,rgba(140,130,210,.15),transparent 70%);animation:tlLcFogB 80s linear infinite alternate}'
    + '@keyframes tlLcFogA{from{transform:translateX(-12%)}to{transform:translateX(12%)}}'
    + '@keyframes tlLcFogB{from{transform:translateX(10%)}to{transform:translateX(-10%)}}'
    + '.tl-lc-snd{position:absolute;top:10px;right:10px;z-index:2;width:34px;height:34px;display:grid;place-items:center;border-radius:50%;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.04);color:rgba(238,240,255,.7);cursor:pointer;padding:0}'
    + '.tl-lc-snd[aria-pressed="true"]{color:#fff;border-color:rgba(139,123,255,.6)}'
    + '.tl-lc-snd .bars{display:inline-flex;align-items:flex-end;gap:2px;height:12px}'
    + '.tl-lc-snd .bars,.tl-lc-snd[aria-pressed="true"] .spk{display:none}.tl-lc-snd[aria-pressed="true"] .bars{display:inline-flex}'
    + '.tl-lc-snd .bars b{width:2px;height:3px;background:currentColor;border-radius:1px}'
    + '.tl-lc-snd[aria-pressed="true"] .bars b{animation:tlLcEq 1.1s ease-in-out infinite}'
    + '.tl-lc-snd[aria-pressed="true"] .bars b:nth-child(2){animation-delay:-.4s}'
    + '.tl-lc-snd[aria-pressed="true"] .bars b:nth-child(3){animation-delay:-.7s}'
    + '@keyframes tlLcEq{50%{height:12px}}'
    + '.tl-lc>*:not(canvas):not(.tl-lc-ghost):not(.tl-lc-fog):not(.tl-lc-snd){position:relative}'
    + '.tl-lc-eye{display:flex;align-items:center;justify-content:center;gap:10px;font-size:12px;letter-spacing:.06em;color:rgba(238,240,255,.72)}'
    + '.tl-lc-eye:before,.tl-lc-eye:after{content:"";height:1px;width:44px}'
    + '.tl-lc-eye:before{background:linear-gradient(90deg,transparent,rgba(139,123,255,.7))}'
    + '.tl-lc-eye:after{background:linear-gradient(90deg,rgba(62,224,255,.7),transparent)}'
    + '.tl-lc-eye svg{width:14px;height:14px;flex:none;filter:drop-shadow(0 0 5px rgba(139,123,255,.6))}'
    + '.tl-lc-h{margin:14px 0 4px;font-size:clamp(20px,5.4vw,28px);font-weight:300;letter-spacing:-.01em;line-height:1.2;color:#fff;min-height:1.2em}'
    + '.tl-lc-h .s{color:#3ee0ff}'
    + '.tl-lc-sub{margin:0;font:400 12px/1.5 ui-monospace,Menlo,Consolas,monospace;color:rgba(238,240,255,.5);transition:opacity .6s}'
    + '.tl-lc-clock{display:flex;justify-content:center;gap:clamp(8px,3vw,18px);margin:18px 0 0}'
    + '.tl-lc-u{display:flex;flex-direction:column;align-items:center}'
    + '.tl-lc-d{display:flex;gap:3px}'
    + '.tl-lc-slot{position:relative;overflow:hidden;width:clamp(26px,7.4vw,40px);height:clamp(40px,11vw,58px);border-radius:9px;background:linear-gradient(180deg,rgba(255,255,255,.07),rgba(255,255,255,.02));border:1px solid rgba(255,255,255,.08)}'
    + '.tl-lc-slot:after{content:"";position:absolute;left:0;right:0;top:50%;height:1px;background:rgba(0,0,0,.45)}'
    + '.tl-lc-slot span{position:absolute;inset:0;display:grid;place-items:center;font-weight:200;font-size:clamp(24px,6.6vw,36px);font-variant-numeric:tabular-nums;color:#fff;text-shadow:0 0 16px rgba(139,123,255,.6)}'
    + '.tl-lc-slot span.in{animation:tlLcIn .7s cubic-bezier(.2,.8,.2,1) both}'
    + '.tl-lc-slot span.out{animation:tlLcOut .7s cubic-bezier(.4,0,.2,1) both}'
    + '@keyframes tlLcIn{from{transform:translateY(-70%) scale(.9);opacity:0;filter:blur(6px)}}'
    + '@keyframes tlLcOut{to{transform:translateY(70%) scale(.9);opacity:0;filter:blur(6px)}}'
    + '.tl-lc-l{margin-top:8px;font:600 9px/1 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.26em;text-transform:uppercase;color:rgba(238,240,255,.5)}'
    + '.tl-lc-bar{height:1px;margin:16px auto 0;width:80%;background:rgba(255,255,255,.12);overflow:hidden}'
    + '.tl-lc-bar i{display:block;height:100%;transform-origin:left;transform:scaleX(0);background:linear-gradient(90deg,transparent,#8b7bff,#3ee0ff)}'
    + '.tl-lc-when{margin:12px 0 0;font:400 11px/1.5 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.12em;color:rgba(238,240,255,.55)}'
    + '.tl-lc-when b{color:#fff;font-weight:600}'
    + '.tl-lc-cta{display:inline-block;margin-top:14px;padding:11px 18px;border-radius:999px;font:600 11px/1 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.18em;text-transform:uppercase;color:#05060b;background:linear-gradient(90deg,#8b7bff,#3ee0ff)}'
    + '.tl-lc:not(.live) .tl-lc-cta,.tl-lc.live .tl-lc-clock,.tl-lc.live .tl-lc-bar{display:none}'
    + '@media (prefers-reduced-motion:reduce){.tl-lc *{animation:none!important;transition:none!important}}';
  var LC_LINES = [
    ['Something is coming.', 'Not everything is meant to be seen yet.'],
    ['Strangers are waiting.', 'Somewhere, a voice is about to find yours.'],
    ['It fits in your pocket.', 'Android only. For now.'],
    ['One tap. Anywhere.', 'The world gets a little smaller soon.'],
    ['Are you ready to be heard?', 'Mark the date. Tell no one. Or tell everyone.']
  ];
  var lcNode = null;

  function sharePost(btn) {
    var url = 'https://talklive.app/launch';
    var data = { title: 'TalkLive for Android', text: 'Something is coming to Google Play. 9 December 2026, midnight your time.', url: url };
    var label = btn.querySelector('span');
    var done = function (msg) {
      if (!label) return;
      var was = label.textContent;
      label.textContent = msg;
      setTimeout(function () { label.textContent = was; }, 1800);
    };
    if (navigator.share) { navigator.share(data).catch(function () {}); return; }
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { done(tr('postLinkCopied', 'Link copied')); }, function () { done(url); });
    else done(url);
  }

  function placeLaunchCard(inner) {
    var card = launchCard();
    if (!card) return;
    var host = inner.querySelector('.tl-lc-host');
    if (host) { host.appendChild(card); return; }
    var posts = inner.querySelectorAll('.tl-post');
    var after = null;
    for (var i = 0; i < posts.length; i++) {
      if (posts[i].querySelector('.tl-post-pin')) after = posts[i];
      else if (after) break;
    }
    after = after || posts[0];
    if (after) after.parentNode.insertBefore(card, after.nextSibling);
    else inner.appendChild(card);
  }

  function launchCard() {
    if (lcNode) return lcNode;
    var reduced = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var st = document.createElement('style');
    st.textContent = LC_CSS;
    document.head.appendChild(st);

    var el = document.createElement('div');
    el.className = 'tl-lc';
    el.setAttribute('role', 'link');
    el.tabIndex = 0;
    el.setAttribute('aria-label', 'TalkLive for Android launches 9 December 2026');
    var href = '/launch';
    var unit = function (id, label) { return '<div class="tl-lc-u"><div class="tl-lc-d" data-u="' + id + '"></div><div class="tl-lc-l">' + label + '</div></div>'; };
    el.innerHTML = '<canvas aria-hidden="true"></canvas>'
      + '<div class="tl-lc-ghost" aria-hidden="true"><img src="/talklive-icon-512.png" alt="" width="512" height="512" loading="lazy"></div>'
      + '<div class="tl-lc-fog a" aria-hidden="true"></div><div class="tl-lc-fog b" aria-hidden="true"></div>'
      + '<button type="button" class="tl-lc-snd" aria-pressed="false" aria-label="Play ambient music"><svg class="spk" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9.500l4 5M21 9.500l-4 5"/></svg><span class="bars" aria-hidden="true"><b></b><b></b><b></b></span></button>'
      + '<span class="tl-lc-eye"><svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="tlLcPg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8b7bff"/><stop offset="1" stop-color="#3ee0ff"/></linearGradient></defs><path d="M6 3.8v16.4c0 .7.8 1.2 1.400 .8l13-8.200c.6-.4.6-1.200 0-1.600l-13-8.200C6.800 2.600 6 3.100 6 3.800z" fill="none" stroke="url(#tlLcPg)" stroke-width="1.500" stroke-linejoin="round"/></svg><span class="tl-lc-eyet">Soon on Google Play</span></span>'
      + '<div class="tl-lc-h">' + LC_LINES[0][0] + '</div><p class="tl-lc-sub">' + LC_LINES[0][1] + '</p>'
      + '<div class="tl-lc-clock" role="timer">' + unit('d', 'Days') + unit('h', 'Hours') + unit('m', 'Mins') + unit('s', 'Secs') + '</div>'
      + '<div class="tl-lc-bar" aria-hidden="true"><i></i></div>'
      + '<p class="tl-lc-when">09 · 12 · 2026 — <b>00:00</b> your local time</p>'
      + '<span class="tl-lc-cta">Get it on Google Play</span>';
    lcNode = el;

    function open() { if (href.charAt(0) === '/') location.href = href; else global.open(href, '_blank', 'noopener'); }
    el.addEventListener('click', function (e) { if (!e.target.closest('.tl-lc-snd')) open(); });
    el.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target === el) open(); });
    var snd = el.querySelector('.tl-lc-snd');
    function setSnd(on) { snd.setAttribute('aria-pressed', on ? 'true' : 'false'); snd.setAttribute('aria-label', on ? 'Mute ambient music' : 'Play ambient music'); }
    snd.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      var go = function () {
        if (!global.TalkLiveAmbient) return;
        setSnd(!global.TalkLiveAmbient.playing);
        global.TalkLiveAmbient.toggle().then(setSnd, function () { setSnd(false); });
      };
      go();
    });
    // Loaded up front (it is small) so the tap itself starts the audio: Safari
    // only allows it inside the tap handler.
    if (!global.TalkLiveAmbient) {
      var sc = document.createElement('script');
      sc.src = '/launch-audio.js';
      sc.async = true;
      document.head.appendChild(sc);
    }

    var groups = {}, shown = {};
    ['d', 'h', 'm', 's'].forEach(function (k) { groups[k] = el.querySelector('[data-u="' + k + '"]'); shown[k] = ''; });
    var bar = el.querySelector('.tl-lc-bar i');
    var head = el.querySelector('.tl-lc-h'), sub = el.querySelector('.tl-lc-sub');
    var visible = true, live = false, rot = null;

    function setGroup(k, v) {
      if (shown[k] === v) return;
      var g = groups[k];
      while (g.children.length < v.length) { var s = document.createElement('div'); s.className = 'tl-lc-slot'; g.insertBefore(s, g.firstChild); }
      while (g.children.length > v.length) g.removeChild(g.firstChild);
      var prev = shown[k];
      while (prev.length < v.length) prev = ' ' + prev;
      for (var i = 0; i < v.length; i++) {
        if (prev[i] === v[i]) continue;
        var slot = g.children[i], old = slot.querySelector('span:not(.out)');
        if (old) { old.className = 'out'; setTimeout(function (o) { return function () { if (o.parentNode) o.parentNode.removeChild(o); }; }(old), 750); }
        var n = document.createElement('span');
        n.textContent = v[i];
        if (shown[k] && !reduced) n.className = 'in';
        slot.appendChild(n);
      }
      shown[k] = v;
    }
    function pad(n) { return n < 10 ? '0' + n : String(n); }
    function update() {
      var diff = LAUNCH_AT - Date.now();
      if (diff <= 0) { goLive(); return; }
      var s = Math.floor(diff / 1000);
      setGroup('d', pad(Math.floor(s / 86400)));
      setGroup('h', pad(Math.floor(s % 86400 / 3600)));
      setGroup('m', pad(Math.floor(s % 3600 / 60)));
      setGroup('s', pad(s % 60));
      if (!reduced) bar.style.transform = 'scaleX(' + ((diff % 1000) / 1000).toFixed(3) + ')';
    }
    function goLive() {
      if (live) return;
      live = true;
      if (rot) clearInterval(rot);
      el.classList.add('live');
      href = 'https://play.google.com/store/apps/details?id=app.talklive';
      el.querySelector('.tl-lc-eyet').textContent = 'Now on Google Play';
      head.textContent = 'It’s here.';
      sub.textContent = 'TalkLive is now on Google Play.';
      el.querySelector('.tl-lc-when').textContent = 'Launched 09 · 12 · 2026';
    }

    var GLYPHS = '!<>-_\\/[]{}=+*^?#01';
    function scramble(text) {
      if (reduced) { head.textContent = text; return; }
      var from = head.textContent, len = Math.max(from.length, text.length), q = [], frame = 0;
      for (var i = 0; i < len; i++) { var a = Math.floor(Math.random() * 24); q.push({ f: from[i] || '', t: text[i] || '', a: a, b: a + 10 + Math.floor(Math.random() * 24), c: '' }); }
      (function step() {
        var out = '', done = 0;
        for (var j = 0; j < q.length; j++) {
          var x = q[j];
          if (frame >= x.b) { done++; out += esc(x.t); } else if (frame >= x.a) {
            if (!x.c || Math.random() < .28) x.c = GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
            out += '<span class="s">' + esc(x.c) + '</span>';
          } else out += esc(x.f);
        }
        head.innerHTML = out;
        if (done < q.length) { frame++; requestAnimationFrame(step); }
      })();
    }
    var li = 0;
    rot = setInterval(function () {
      if (!visible || live) return;
      li = (li + 1) % LC_LINES.length;
      scramble(LC_LINES[li][0]);
      sub.style.opacity = 0;
      setTimeout(function () { sub.textContent = LC_LINES[li][1]; sub.style.opacity = 1; }, 600);
    }, 6000);

    // Faint drifting "signals" behind the clock; paused while off screen.
    var cv = el.querySelector('canvas'), cx = cv.getContext && cv.getContext('2d'), W = 0, H = 0, DPR = 1, motes = [];
    function size() {
      var r = el.getBoundingClientRect();
      if (!r.width) return;
      DPR = Math.min(global.devicePixelRatio || 1, 2);
      W = cv.width = Math.floor(r.width * DPR); H = cv.height = Math.floor(r.height * DPR);
      motes = [];
      for (var i = 0; i < 26; i++) motes.push({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - .5) * .15 * DPR, vy: (Math.random() - .5) * .15 * DPR, r: (Math.random() * 1.1 + .5) * DPR });
    }
    function draw() {
      if (!cx || !W) return;
      cx.clearRect(0, 0, W, H);
      var L = 90 * DPR;
      for (var m = 0; m < motes.length; m++) {
        var p = motes[m];
        if (!reduced) { p.x = (p.x + p.vx + W) % W; p.y = (p.y + p.vy + H) % H; }
        for (var n = m + 1; n < motes.length; n++) {
          var o = motes[n], dx = p.x - o.x, dy = p.y - o.y, d = Math.sqrt(dx * dx + dy * dy);
          if (d < L) { cx.strokeStyle = 'rgba(139,123,255,' + (.18 * (1 - d / L)) + ')'; cx.lineWidth = .6 * DPR; cx.beginPath(); cx.moveTo(p.x, p.y); cx.lineTo(o.x, o.y); cx.stroke(); }
        }
        cx.fillStyle = 'rgba(160,220,255,.6)';
        cx.beginPath(); cx.arc(p.x, p.y, p.r, 0, 6.283); cx.fill();
      }
    }
    function frame() {
      if (visible) { update(); if (W !== Math.floor(el.getBoundingClientRect().width * DPR)) size(); draw(); }
      requestAnimationFrame(frame);
    }
    if ('IntersectionObserver' in global) {
      new IntersectionObserver(function (es) { visible = es[0].isIntersecting; }).observe(el);
    }
    update();
    requestAnimationFrame(frame);
    return el;
  }

  global.TalkLivePosts = { mount: mount };
}(window));
