// TalkLive conversation games (/play/*, pages built by scripts/play).
//
// The page already holds every question (the list under the game), so this
// script needs no deck download: it reads the list, runs the card (draw,
// answer, see the world's split, share), keeps the talk buttons pointing at
// the question on the card, and reports the acquisition experiment's funnel
// (server/experiments.js): land, engage, share and cta, once per page view.
//
// Nothing here is needed to read the page: without it the list is the page.
(function () {
  'use strict';

  var dataEl = document.getElementById('pgData');
  if (!dataEl) return;
  var D;
  try { D = JSON.parse(dataEl.textContent); } catch (e) { return; }

  function store(key, val) {
    try {
      if (val === undefined) return localStorage.getItem(key);
      localStorage.setItem(key, val);
    } catch (e) { /* storage blocked: the game still works */ }
    return null;
  }
  function ev(name) {
    try {
      fetch('/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: name }), keepalive: true }).catch(function () {});
    } catch (e) { /* offline */ }
  }

  // --- Experiment tag and first touch ---------------------------------------
  // One variant per browser for every game page, so a person sees one
  // version of the site, not a different one on each page.
  var variant = store('tl_xpv');
  if (variant !== 'a' && variant !== 'b') {
    variant = Math.random() < 0.5 ? 'a' : 'b';
    store('tl_xpv', variant);
  }
  var tag = D.xp ? (D.deck ? D.xp + '.' + variant : D.xp) : '';
  var params;
  try { params = new URLSearchParams(location.search); } catch (e) { params = { get: function () { return null; } }; }
  var src = String(params.get('utm_source') || '').toLowerCase();
  var ARRIVAL = { share: 'share-q', embed: 'embed', api: 'api' };
  // First touch: only a browser that has never used TalkLive gets one, and it
  // is never overwritten. app.js sends it with the registration, which is how
  // a conversation is credited to the page that brought the person.
  if (!store('tl_acq') && !store('talklive_client_id')) {
    var first = ARRIVAL[src] || (D.api ? '' : tag);
    if (first) store('tl_acq', first);
  }
  var sent = {};
  function step(name) {
    if (!tag || sent[name]) return;
    sent[name] = true;
    ev('xp_' + tag + '_' + name);
  }
  step('land');
  if (src === 'share') ev('xp_share-q_land');
  else if (src === 'embed') ev('xp_embed_cta');
  else if (src === 'api') ev('xp_api_land');
  // A returning browser that first came through an experiment, once a day.
  (function () {
    var acq = store('tl_acq');
    if (!acq) return;
    var today = String(Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000));
    var last = store('tl_xp_day');
    if (last === today) return;
    store('tl_xp_day', today);
    if (last) ev('xp_' + acq + '_return');
  }());

  // Every way into a conversation on the page counts as the CTA step.
  document.addEventListener('click', function (e) {
    var a = e.target.closest ? e.target.closest('a[data-tl-go], a.c-bar-talk, a[data-pg-talk]') : null;
    if (a) step('cta');
  }, true);

  if (!D.deck) return;

  // --- The game ---------------------------------------------------------------
  var $ = function (id) { return document.getElementById(id); };
  var card = $('pgCard');
  var qEl = $('pgQ');
  var catEl = $('pgCat');
  var numEl = $('pgNum');
  var optsEl = $('pgOpts');
  var noteEl = $('pgN');
  var toastEl = $('pgToast');
  var turnEl = $('pgTurn');
  if (!card || !qEl) return;

  var choice = D.kind !== 'prompt';
  var questions = [];
  var byId = {};
  var items = document.querySelectorAll('.pg-list li[data-id]');
  for (var i = 0; i < items.length; i++) {
    var li = items[i];
    var la = li.querySelector('.pg-la');
    var lb = li.querySelector('.pg-lb');
    var qa = la ? la.textContent : '';
    if (la && la.hasAttribute('data-lc')) qa = qa.charAt(0).toLowerCase() + qa.slice(1);
    var q = { id: Number(li.getAttribute('data-id')), c: li.getAttribute('data-c'), a: qa, b: lb ? lb.textContent : '' };
    questions.push(q);
    byId[q.id] = q;
  }
  if (!questions.length) return;

  var cat = '';
  var seen = {};
  var cur = null;
  var answered = 0;
  var voted = {};
  var vid = store('tl_vid');
  if (!/^[a-z0-9]{12,32}$/.test(vid || '')) {
    vid = (Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)).replace(/[^a-z0-9]/g, '').slice(0, 24);
    store('tl_vid', vid);
  }
  var cap = function (s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; };
  // The page's own language (a Spanish page reads in Spanish whatever the
  // browser's language), and its deck's sentence templates (D.say).
  var LANG = D.lang && D.lang !== 'en' ? D.lang : '';
  var say = D.say || {};
  var TT = {};
  TT.es = {
    of: ' de ', pick: 'Elige una opción para ver qué eligió el resto del mundo.', ask: 'Hazla, respóndela tú también y saca la siguiente.',
    counting: 'Contando…', offline: 'No se pudieron cargar los resultados ahora mismo. Tu respuesta cuenta igual.',
    first: 'Eres la primera persona en responder.', firstN: function (n) { return 'Eres una de las primeras ' + n + ' personas en responder.'; },
    at20: ' El resultado mundial aparece con 20 respuestas.',
    have: function (pc, n) { return 'Lo ha hecho el <b>' + pc + '%</b> de ' + n + ' personas.'; },
    same: function (pc, n) { return 'El <b>' + pc + '%</b> de ' + n + ' personas eligió lo mismo que tú.'; },
    minority: ' Eres de la minoría.', inC: ' En ', haveC: '% lo ha hecho.', copied: 'Enlace copiado',
    youToo: ' ¿Y tú?', withMe: function (pc) { return ' El ' + pc + '% eligió lo mismo que yo. ¿Y tú?'; },
  };
  TT.pt = {
    of: ' de ', pick: 'Escolha uma opção para ver o que o resto do mundo escolheu.', ask: 'Faça a pergunta, responda também e tire a próxima.',
    counting: 'Contando…', offline: 'Não foi possível carregar os resultados agora. A sua resposta vale do mesmo jeito.',
    first: 'Você é a primeira pessoa a responder.', firstN: function (n) { return 'Você está entre as primeiras ' + n + ' pessoas a responder.'; },
    at20: ' O resultado mundial aparece com 20 respostas.',
    have: function (pc, n) { return '<b>' + pc + '%</b> de ' + n + ' pessoas já fizeram isso.'; },
    same: function (pc, n) { return '<b>' + pc + '%</b> de ' + n + ' pessoas escolheram o mesmo que você.'; },
    minority: ' Você está com a minoria.', inC: ' Em ', haveC: '% já fizeram.', copied: 'Link copiado',
    youToo: ' E você?', withMe: function (pc) { return ' ' + pc + '% escolheram o mesmo que eu. E você?'; },
  };
  TT.en = {
    of: ' of ', pick: 'Pick one to see what everyone else chose.', ask: 'Ask it, answer it yourself, then draw the next one.',
    counting: 'Counting…', offline: 'Could not reach the results right now. Your pick still counts for you.',
    first: 'You are the first person to answer this one.', firstN: function (n) { return 'You are one of the first ' + n + ' people to answer this one.'; },
    at20: ' The world\'s split appears at 20 answers.',
    have: function (pc, n) { return '<b>' + pc + '%</b> of ' + n + ' people have done this.'; },
    same: function (pc, n) { return '<b>' + pc + '%</b> of ' + n + ' people picked the same as you.'; },
    minority: ' You are in the minority.', inC: ' In ', haveC: '% have.', copied: 'Link copied',
    youToo: ' Have you?', withMe: function (pc) { return ' ' + pc + '% of people agree with me. What would you pick?'; },
  };
  var T = TT[LANG] || TT.en;
  var fmt = function (n) { try { return Number(n).toLocaleString(LANG || undefined); } catch (e) { return String(n); } };
  var countryName = function (code) {
    try { return new Intl.DisplayNames([LANG || navigator.language || 'en'], { type: 'region' }).of(code); } catch (e) { return code; }
  };
  var fill = function (t, q) { return t.replace('{a}', q.a).replace('{b}', q.b || ''); };

  function lineFor(q) {
    if (D.kind === 'choice' && say.card) return say.card;
    if (say.line && D.kind !== 'choice') return fill(say.line, q);
    if (D.kind === 'confess') return 'Never have I ever ' + q.a + '.';
    if (D.kind === 'prompt' || D.kind === 'opinion') return q.a;
    return D.slug === 'would-you-rather' ? 'Would you rather…' : 'This or that?';
  }
  function optionsFor(q) {
    if (say.options) return say.options.slice(0, 2);
    if (say.capOptions) return [cap(q.a), cap(q.b)];
    if (D.kind === 'confess') return ['I have', 'Never'];
    if (D.kind === 'opinion') return ['Agree', 'Disagree'];
    if (D.slug === 'would-you-rather') return [cap(q.a), cap(q.b)];
    return [q.a, q.b];
  }
  function shareText(q) {
    if (D.kind === 'prompt') return q.a;
    if (say.line) return fill(say.line, q) + (D.kind === 'confess' ? T.youToo : '');
    if (D.kind === 'confess') return 'Never have I ever ' + q.a + '.' + T.youToo;
    if (D.kind === 'opinion') return 'Unpopular opinion: ' + q.a + ' Agree or disagree?';
    if (D.slug === 'would-you-rather') return 'Would you rather ' + q.a + ' or ' + q.b + '?';
    return q.a + ' or ' + q.b + '?';
  }

  // The talk buttons carry the card's question, so the call opens on it.
  function syncTalkLinks() {
    var links = document.querySelectorAll('a[data-pg-talk]');
    for (var k = 0; k < links.length; k++) {
      var href = links[k].getAttribute('href').replace(/&q=\d+/, '');
      links[k].setAttribute('href', href.indexOf('&utm_source=') > -1
        ? href.replace('&utm_source=', '&q=' + cur.id + '&utm_source=') : href + '&q=' + cur.id);
    }
  }

  function show(q) {
    cur = q;
    seen[q.id] = true;
    card.setAttribute('data-id', q.id);
    catEl.textContent = (D.cats && D.cats[q.c]) || '';
    numEl.textContent = '#' + q.id + T.of + D.total;
    qEl.textContent = lineFor(q);
    if (choice && optsEl) {
      var labels = optionsFor(q);
      var btns = optsEl.querySelectorAll('.pg-opt');
      for (var k = 0; k < btns.length; k++) {
        btns[k].disabled = false;
        btns[k].classList.remove('pg-mine', 'pg-lose');
        btns[k].querySelector('.pg-lab').textContent = labels[k];
        btns[k].querySelector('.pg-pc').textContent = '';
        btns[k].querySelector('.pg-bar').style.width = '0';
      }
      noteEl.textContent = T.pick;
      if (voted[q.id]) paint(voted[q.id].r, voted[q.id].i);
    } else {
      noteEl.textContent = T.ask;
    }
    syncTalkLinks();
  }

  function draw() {
    var pool = questions.filter(function (x) { return (!cat || x.c === cat) && !seen[x.id]; });
    if (!pool.length) {
      // Seen them all (in this category): start the round again.
      for (var k = 0; k < questions.length; k++) if (!cat || questions[k].c === cat) seen[questions[k].id] = false;
      pool = questions.filter(function (x) { return !cat || x.c === cat; });
    }
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function paint(r, mine) {
    var btns = optsEl.querySelectorAll('.pg-opt');
    var p = [r.pa, r.pb];
    for (var k = 0; k < btns.length; k++) {
      // Both stay clickable: tapping the other option changes the answer.
      btns[k].disabled = false;
      btns[k].setAttribute('aria-pressed', k === mine ? 'true' : 'false');
      btns[k].classList.toggle('pg-mine', k === mine);
      if (!r.shown) {
        btns[k].querySelector('.pg-bar').style.width = '0';
        btns[k].querySelector('.pg-pc').textContent = '';
        btns[k].classList.remove('pg-lose');
      }
      if (r.shown) {
        btns[k].querySelector('.pg-bar').style.width = p[k] + '%';
        btns[k].querySelector('.pg-pc').textContent = p[k] + '%';
        btns[k].classList.toggle('pg-lose', p[k] < p[1 - k]);
      }
    }
    var msg;
    if (!r.shown) {
      msg = (r.n > 1 ? T.firstN(fmt(r.n)) : T.first) + T.at20;
    } else {
      var same = p[mine];
      msg = D.kind === 'confess'
        ? T.have(r.pa, fmt(r.n))
        : D.kind === 'opinion'
          ? '<b>' + r.pa + '%</b> of ' + fmt(r.n) + ' people agree. ' + (r.pa < 35 ? 'It really is unpopular.' : r.pa > 65 ? 'Not so unpopular after all.' : 'The world is split.')
          : T.same(same, fmt(r.n)) + (same < 35 ? T.minority : '');
      if (r.country && r.country.shown) {
        msg += T.inC + countryName(r.country.code) + ': ' + (D.kind === 'confess' ? r.country.pa + T.haveC
          : D.kind === 'opinion' ? r.country.pa + '% agree.' : r.country.pa + '% / ' + r.country.pb + '%.');
      }
    }
    noteEl.innerHTML = msg;
  }

  function engaged() {
    step('engage');
    answered += 1;
    // Variant b: after a few answers, an inline "your turn to ask" card. It
    // sits in the flow (no overlay) and "Keep playing" closes it for good.
    if (variant === 'b' && turnEl && answered === 4 && store('tl_pg_turn_no') !== '1') turnEl.hidden = false;
  }

  if (choice && optsEl) {
    optsEl.addEventListener('click', function (e) {
      var b = e.target.closest('.pg-opt');
      if (!b || b.disabled || !cur) return;
      var idx = Number(b.getAttribute('data-i'));
      var q = cur;
      var before = voted[q.id];
      if (before && before.i === idx) return;
      var btns = optsEl.querySelectorAll('.pg-opt');
      for (var k = 0; k < btns.length; k++) { btns[k].disabled = true; btns[k].classList.toggle('pg-mine', btns[k] === b); }
      noteEl.textContent = T.counting;
      if (!before) engaged();
      fetch('/api/play/vote', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deck: D.deck, id: q.id, choice: idx, vid: vid }),
      }).then(function (r) { return r.json(); }).then(function (r) {
        voted[q.id] = { r: r, i: idx };
        if (cur === q) paint(r, idx);
      }).catch(function () {
        if (cur !== q) return;
        if (before) paint(before.r, before.i);
        else for (var k = 0; k < btns.length; k++) { btns[k].disabled = false; btns[k].classList.remove('pg-mine'); }
        noteEl.textContent = T.offline;
      });
    });
  }

  $('pgNext').addEventListener('click', function () {
    if (!choice) engaged();
    show(draw());
  });

  var catBtns = document.querySelectorAll('.pg-cats button');
  for (var c = 0; c < catBtns.length; c++) {
    catBtns[c].addEventListener('click', function () {
      cat = this.getAttribute('data-c') || '';
      for (var k = 0; k < catBtns.length; k++) catBtns[k].setAttribute('aria-pressed', catBtns[k] === this ? 'true' : 'false');
      show(draw());
    });
  }

  // "Play" on any question in the list puts it on the card.
  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-play]') : null;
    if (!b) return;
    var q = byId[Number(b.getAttribute('data-play'))];
    if (!q) return;
    show(q);
    try { card.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (err) { card.scrollIntoView(); }
  });

  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    setTimeout(function () { toastEl.classList.remove('on'); }, 2200);
  }

  $('pgShare').addEventListener('click', function () {
    if (!cur) return;
    step('share');
    var url = location.origin + (D.path || '/play/' + D.slug) + '?q=' + cur.id + '&utm_source=share';
    var text = shareText(cur);
    var v = voted[cur.id];
    if (v && v.r.shown && D.kind === 'choice') text += T.withMe(v.r[v.i ? 'pb' : 'pa']);
    if (v && v.r.shown && D.kind === 'opinion') text = 'Unpopular opinion: ' + cur.a + ' I ' + (v.i ? 'disagree' : 'agree') + ', and so do ' + v.r[v.i ? 'pb' : 'pa'] + '% of people. You?';
    if (navigator.share) {
      navigator.share({ title: document.title, text: text, url: url }).catch(function () {});
      return;
    }
    var full = text + ' ' + url;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(full).then(function () { toast(T.copied); }, function () { toast(full); });
    } else {
      toast(full);
    }
  });

  if (turnEl) {
    var no = $('pgTurnNo');
    if (no) no.addEventListener('click', function () { turnEl.hidden = true; store('tl_pg_turn_no', '1'); });
  }

  // First question: the one a shared link or anchor named, else a random one.
  var start = byId[Number(params.get('q'))] || byId[Number((location.hash.match(/^#q(\d+)$/) || [])[1])] || draw();
  show(start);
  if (params.get('q') && byId[Number(params.get('q'))]) {
    try { history.replaceState(history.state, '', location.pathname); } catch (e) { /* keep the URL */ }
  }
}());
