// The shared question card inside a voice call.
//
// Both people see the same question. On a two-option question each picks
// one; the picks stay hidden until both have answered, then show together
// ("you both picked..." or "you disagree: talk about it"), with how the rest
// of the world answered. Either person can draw the next question or switch
// game, and it changes on both screens. Only a deck code and a question id
// ever cross between the two (server/index.js play-card / play-pick), so the
// card can carry nothing but the questions in server/play/decks.
//
// Loaded by app.js only when a call has a card (the 'matched' event's
// `game`): a call from a /play page, or arm "a" of the call-game experiment.
//
// window.TalkLivePlayCall.start({ deck, q, pairId, initiator, mount, send, partnerName })
//   .stop()            the call ended
//   .card({deck, id})  the partner drew a question
//   .pick({deck, id, choice})  the partner answered
(function () {
  'use strict';

  // The games the card offers, by language: the menu lists the games in the
  // language of the one the call started on (server/index.js callGameFor
  // starts a game in another language only when both people use TalkLive in
  // that language).
  var GAMES = {
    en: [
      ['wyr', 'Would You Rather'], ['tot', 'This or That'], ['cs', 'Conversation starters'],
      ['deep', 'Deep questions'], ['nhie', 'Never Have I Ever'], ['hot', 'Unpopular opinions'],
    ],
    es: [['esqp', '¿Qué prefieres?'], ['esyn', 'Yo nunca nunca'], ['escon', 'Preguntas para conocer a alguien']],
    pt: [['ptvp', 'Você prefere?'], ['pten', 'Eu nunca'], ['ptcon', 'Perguntas para conhecer alguém']],
  };
  // The card's words. `name` is the partner's display name, or ''.
  var TXT = {
    en: {
      group: 'Question game', game: 'Game', next: 'Next question', hide: 'Hide', hideL: 'Hide the question game', show: 'Show the question game',
      both: function () { return 'You both'; }, you: 'You', yours: 'Your answer', other: function (name) { return name || 'They'; },
      prompt: 'Take turns answering. Either of you can draw the next one.', start: 'You both answer, then the answers show together.',
      theyDid: function (name) { return (name || 'They') + ' has answered. Your turn.'; },
      wait: function (name) { return 'Waiting for ' + (name || 'them') + ' to answer…'; },
      same: 'Same answer. Why?', diff: 'You disagree. Talk about it.',
      cBoth: 'You both have. Who goes first?', cNone: 'Neither of you has. Would you?', cOne: 'One of you has. Story time.',
      have: function (p) { return ' ' + p + '% of people have.'; }, world: function (a, b) { return ' The world: ' + a + '% / ' + b + '%.'; },
    },
    es: {
      group: 'Juego de preguntas', game: 'Juego', next: 'Otra pregunta', hide: 'Ocultar', hideL: 'Ocultar el juego de preguntas', show: 'Mostrar el juego de preguntas',
      both: function (name) { return 'Tú y ' + (name || 'la otra persona'); }, you: 'Tú', yours: 'Tu respuesta', other: function (name) { return name || 'La otra persona'; },
      prompt: 'Por turnos: cualquiera de las dos personas puede sacar la siguiente.', start: 'Responden las dos personas y las respuestas se muestran a la vez.',
      theyDid: function (name) { return (name || 'La otra persona') + ' ya respondió. Te toca.'; },
      wait: function (name) { return 'Esperando la respuesta de ' + (name || 'la otra persona') + '…'; },
      same: 'La misma respuesta. ¿Por qué?', diff: 'Respuestas distintas. ¿Quién tiene razón?',
      cBoth: 'Lo han hecho las dos personas. ¿Quién empieza?', cNone: 'Nadie lo ha hecho todavía. ¿Quién se atrevería?', cOne: 'Solo una persona lo ha hecho. Hora de contar la historia.',
      have: function (p) { return ' Lo ha hecho el ' + p + '% de la gente.'; }, world: function (a, b) { return ' El mundo: ' + a + '% / ' + b + '%.'; },
    },
    pt: {
      group: 'Jogo de perguntas', game: 'Jogo', next: 'Outra pergunta', hide: 'Esconder', hideL: 'Esconder o jogo de perguntas', show: 'Mostrar o jogo de perguntas',
      both: function (name) { return 'Você e ' + (name || 'a outra pessoa'); }, you: 'Você', yours: 'Sua resposta', other: function (name) { return name || 'A outra pessoa'; },
      prompt: 'Cada um na sua vez: qualquer uma das duas pessoas pode tirar a próxima.', start: 'As duas pessoas respondem e as respostas aparecem juntas.',
      theyDid: function (name) { return (name || 'A outra pessoa') + ' já respondeu. Sua vez.'; },
      wait: function (name) { return 'Esperando a resposta de ' + (name || 'a outra pessoa') + '…'; },
      same: 'A mesma resposta. Por quê?', diff: 'Respostas diferentes. Quem tem razão?',
      cBoth: 'As duas pessoas já fizeram. Quem conta primeiro?', cNone: 'Ninguém fez ainda. Quem teria coragem?', cOne: 'Só uma pessoa já fez. Hora de contar a história.',
      have: function (p) { return ' ' + p + '% das pessoas já fizeram.'; }, world: function (a, b) { return ' O mundo: ' + a + '% / ' + b + '%.'; },
    },
  };
  function langOf(code) {
    for (var l in GAMES) {
      if (!Object.prototype.hasOwnProperty.call(GAMES, l)) continue;
      for (var i = 0; i < GAMES[l].length; i++) if (GAMES[l][i][0] === code) return l;
    }
    return null;
  }
  var decks = {};
  var loading = {};
  var S = null; // the running card, or null between calls

  var CSS = '.tlq{margin:10px auto 0;max-width:460px;box-sizing:border-box;padding:12px 14px 12px;border-radius:18px;'
    + 'border:1px solid color-mix(in srgb,var(--accent,#2a6fe8) 40%,transparent);background:color-mix(in srgb,var(--accent,#2a6fe8) 11%,transparent);'
    + 'text-align:left;font-size:14px;line-height:1.35;animation:tlqIn .3s ease-out}'
    + '.tlq-top{display:flex;align-items:center;gap:8px;margin:0 0 8px}'
    + '.tlq-sel{flex:1;min-width:0;appearance:none;-webkit-appearance:none;border:0;background:transparent;color:inherit;font:700 11.5px/1.2 inherit;letter-spacing:.08em;text-transform:uppercase;opacity:.75;padding:2px 0;cursor:pointer}'
    + '.tlq-sel option{color:#111;text-transform:none;letter-spacing:0}'
    + '.tlq-ic{flex:none;border:0;background:transparent;color:inherit;opacity:.7;width:30px;height:30px;border-radius:50%;display:grid;place-items:center;cursor:pointer;padding:0}'
    + '.tlq-ic:hover{opacity:1;background:color-mix(in srgb,currentColor 10%,transparent)}.tlq-ic svg{width:17px;height:17px}'
    + '.tlq-q{font-weight:700;font-size:15.5px;margin:0 0 9px}'
    + '.tlq-o{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 8px}'
    + '.tlq-o[hidden]{display:none}'
    + '.tlq-o button{position:relative;overflow:hidden;border:1.5px solid transparent;border-radius:12px;padding:9px 10px;font:600 13.5px/1.25 inherit;color:#fff;cursor:pointer;text-align:left;min-height:44px}'
    + '.tlq-o button:nth-child(1){background:#e2493e}.tlq-o button:nth-child(2){background:#2f5fe0}'
    + '.tlq-o button[disabled]{cursor:default}'
    + '.tlq-o button.tlq-me{border-color:currentColor;box-shadow:0 0 0 2px rgba(255,255,255,.7) inset}'
    + '.tlq-o .tlq-tag{display:block;font-size:11px;font-weight:700;letter-spacing:.04em;opacity:.9;margin-top:3px}'
    + '.tlq-st{margin:0;font-size:12.5px;opacity:.8;min-height:16px}'
    + '.tlq-st b{opacity:1}'
    + '.tlq-pill{display:inline-flex;align-items:center;gap:6px;margin:10px auto 0;padding:7px 13px;border-radius:999px;border:1px solid color-mix(in srgb,var(--accent,#2a6fe8) 40%,transparent);'
    + 'background:color-mix(in srgb,var(--accent,#2a6fe8) 11%,transparent);color:inherit;font:600 13px/1 inherit;cursor:pointer}'
    + '@keyframes tlqIn{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}'
    + '@media (prefers-reduced-motion:reduce){.tlq{animation:none}}'
    + '@media (max-width:979px) and (max-height:700px){.tlq{padding:8px 10px;margin-top:6px}.tlq-st{display:none}.tlq-q{font-size:14px;margin-bottom:6px}.tlq-o button{min-height:38px;padding:7px 9px}}';

  var ICON_NEXT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>';
  var ICON_HIDE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

  function injectCss() {
    if (document.getElementById('tlqCss')) return;
    var st = document.createElement('style');
    st.id = 'tlqCss';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  function loadDeck(code, done) {
    if (decks[code]) { done(decks[code]); return; }
    (loading[code] = loading[code] || []).push(done);
    if (loading[code].length > 1) return;
    fetch('/api/play/deck/' + code).then(function (r) { return r.json(); }).then(function (d) {
      var byId = {};
      for (var i = 0; i < d.items.length; i++) byId[d.items[i][0]] = d.items[i];
      d.byId = byId;
      decks[code] = d;
      var cbs = loading[code] || [];
      loading[code] = null;
      for (var k = 0; k < cbs.length; k++) cbs[k](d);
    }).catch(function () { loading[code] = null; });
  }

  // Same first question on both screens without a message: both sides know
  // the pairing id, so both derive the same index from it.
  function firstFor(deck, pairId) {
    var h = 0;
    var s = String(pairId || Math.random());
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return deck.items[h % deck.items.length][0];
  }

  function cap(t) { return t ? t.charAt(0).toUpperCase() + t.slice(1) : t; }
  function lineFor(deck, it) {
    if (deck.say && deck.say.line) return deck.say.line.replace('{a}', it[2]).replace('{b}', it[3] || '');
    if (deck.kind === 'confess') return 'Never have I ever ' + it[2] + '.';
    if (deck.kind === 'prompt' || deck.kind === 'opinion') return it[2];
    if (deck.deck === 'wyr') return 'Would you rather ' + it[2] + ' or ' + it[3] + '?';
    return it[2] + ' or ' + it[3] + '?';
  }
  function optsFor(deck, it) {
    if (deck.say && deck.say.options) return deck.say.options.slice(0, 2);
    if (deck.say && deck.say.capOptions) return [cap(it[2]), cap(it[3])];
    if (deck.kind === 'confess') return ['I have', 'Never'];
    if (deck.kind === 'opinion') return ['Agree', 'Disagree'];
    if (deck.deck === 'wyr') return [cap(it[2]), cap(it[3])];
    return [it[2], it[3]];
  }

  // The menu and the labels, in the card's language.
  function applyLang(el, lang) {
    var T = TXT[lang];
    el.setAttribute('aria-label', T.group);
    var sel = el.querySelector('.tlq-sel');
    sel.setAttribute('aria-label', T.game);
    sel.innerHTML = '';
    for (var i = 0; i < GAMES[lang].length; i++) {
      var o = document.createElement('option');
      o.value = GAMES[lang][i][0];
      o.textContent = GAMES[lang][i][1];
      sel.appendChild(o);
    }
    var next = el.querySelector('.tlq-next');
    next.title = T.next;
    next.setAttribute('aria-label', T.next);
    var hide = el.querySelector('.tlq-hide');
    hide.title = T.hide;
    hide.setAttribute('aria-label', T.hideL);
  }

  function build(lang) {
    var el = document.createElement('div');
    el.className = 'tlq';
    el.setAttribute('role', 'group');
    el.innerHTML = '<div class="tlq-top"><select class="tlq-sel"></select>'
      + '<button type="button" class="tlq-ic tlq-next">' + ICON_NEXT + '</button>'
      + '<button type="button" class="tlq-ic tlq-hide">' + ICON_HIDE + '</button></div>'
      + '<p class="tlq-q" aria-live="polite"></p>'
      + '<div class="tlq-o"><button type="button" data-i="0"></button><button type="button" data-i="1"></button></div>'
      + '<p class="tlq-st" aria-live="polite"></p>';
    applyLang(el, lang);
    var sel = el.querySelector('.tlq-sel');
    // The card sits inside the partner card, which opens the partner's
    // profile when tapped; nothing on the card should.
    el.addEventListener('click', function (e) { e.stopPropagation(); });
    sel.addEventListener('change', function () { drawFrom(sel.value, true); });
    el.querySelector('.tlq-next').addEventListener('click', function () { drawFrom(S.deck.deck, true); });
    el.querySelector('.tlq-hide').addEventListener('click', function () { collapse(true); });
    el.querySelector('.tlq-o').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b || b.disabled || !S || S.mine !== null) return;
      S.mine = Number(b.getAttribute('data-i'));
      S.send('play-pick', { deck: S.deck.deck, id: S.id, choice: S.mine });
      render();
    });
    return el;
  }

  function collapse(on) {
    if (!S) return;
    S.collapsed = on;
    S.el.hidden = on;
    if (on && !S.pill) {
      S.pill = document.createElement('button');
      S.pill.type = 'button';
      S.pill.className = 'tlq-pill';
      S.pill.textContent = TXT[S.lang].show;
      S.pill.addEventListener('click', function (e) { e.stopPropagation(); collapse(false); });
      S.el.parentNode.insertBefore(S.pill, S.el.nextSibling);
    }
    if (S.pill) S.pill.hidden = !on;
  }

  function show(deck, id) {
    if (!S) return;
    S.deck = deck;
    S.id = id;
    S.mine = null;
    S.theirs = null;
    S.world = null;
    S.worldAsked = false;
    S.seen[deck.deck + ':' + id] = true;
    var lang = langOf(deck.deck) || S.lang;
    if (lang !== S.lang) {
      S.lang = lang;
      applyLang(S.el, lang);
      if (S.pill) S.pill.textContent = TXT[lang].show;
    }
    S.el.querySelector('.tlq-sel').value = deck.deck;
    if (!S.collapsed) S.el.hidden = false;
    render();
  }

  function render() {
    if (!S || !S.deck) return;
    var deck = S.deck;
    var it = deck.byId[S.id];
    if (!it) return;
    var el = S.el;
    el.querySelector('.tlq-q').textContent = lineFor(deck, it);
    var optsEl = el.querySelector('.tlq-o');
    var st = el.querySelector('.tlq-st');
    var T = TXT[S.lang];
    var name = (S.partnerName && S.partnerName()) || '';
    if (deck.kind === 'prompt') {
      optsEl.hidden = true;
      st.textContent = T.prompt;
      return;
    }
    optsEl.hidden = false;
    var labels = optsFor(deck, it);
    var btns = optsEl.querySelectorAll('button');
    var both = S.mine !== null && S.theirs !== null;
    for (var i = 0; i < 2; i++) {
      var tag = '';
      if (both) {
        if (S.mine === i && S.theirs === i) tag = T.both(name);
        else if (S.mine === i) tag = T.you;
        else if (S.theirs === i) tag = T.other(name);
      } else if (S.mine === i) tag = T.yours;
      btns[i].innerHTML = '';
      btns[i].appendChild(document.createTextNode(labels[i]));
      if (tag) {
        var t = document.createElement('span');
        t.className = 'tlq-tag';
        t.textContent = tag;
        btns[i].appendChild(t);
      }
      btns[i].disabled = S.mine !== null;
      btns[i].classList.toggle('tlq-me', S.mine === i);
    }
    if (S.mine === null && S.theirs === null) st.textContent = T.start;
    else if (S.mine === null) st.textContent = T.theyDid(name);
    else if (S.theirs === null) st.textContent = T.wait(name);
    else {
      // Both answered: now (and only now) ask how the world answered.
      if (!S.worldAsked) { S.worldAsked = true; fetchWorld(); }
      st.innerHTML = '';
      var b = document.createElement('b');
      b.textContent = S.mine === S.theirs
        ? (deck.kind === 'confess' ? (S.mine === 0 ? T.cBoth : T.cNone)
          : deck.kind === 'opinion' ? (S.mine === 0 ? 'You both agree. Is it really unpopular?' : 'You both disagree. Who would argue for it?')
            : T.same)
        : (deck.kind === 'confess' ? T.cOne
          : deck.kind === 'opinion' ? 'Opposite sides. Argue it out.' : T.diff);
      st.appendChild(b);
      if (S.world && S.world.shown) {
        st.appendChild(document.createTextNode(deck.kind === 'confess'
          ? T.have(S.world.pa)
          : deck.kind === 'opinion' ? ' ' + S.world.pa + '% of people agree.'
            : T.world(S.world.pa, S.world.pb)));
      }
    }
  }

  function fetchWorld() {
    if (!S || !S.deck || S.deck.kind === 'prompt') return;
    var key = S.deck.deck + ':' + S.id;
    fetch('/api/play/results?deck=' + S.deck.deck + '&ids=' + S.id).then(function (r) { return r.json(); }).then(function (r) {
      if (!S || S.deck.deck + ':' + S.id !== key) return;
      S.world = r.results && r.results[S.id];
      render();
    }).catch(function () {});
  }

  function drawFrom(code, announce) {
    loadDeck(code, function (deck) {
      if (!S) return;
      var pool = [];
      for (var i = 0; i < deck.items.length; i++) if (!S.seen[code + ':' + deck.items[i][0]]) pool.push(deck.items[i][0]);
      if (!pool.length) for (var k = 0; k < deck.items.length; k++) pool.push(deck.items[k][0]);
      var id = pool[Math.floor(Math.random() * pool.length)];
      show(deck, id);
      if (announce) {
        S.ver += 1;
        S.send('play-card', { deck: code, id: id, v: S.ver });
      }
    });
  }

  function start(opts) {
    stop();
    if (!opts || !opts.mount || !opts.send) return;
    injectCss();
    var code = decksHas(opts.deck) ? opts.deck : 'wyr';
    var lang = langOf(code);
    S = {
      el: build(lang), pill: null, deck: null, id: 0, mine: null, theirs: null, world: null, seen: {},
      send: opts.send, partnerName: opts.partnerName, initiator: !!opts.initiator, ver: 0, collapsed: false, lang: lang,
    };
    // Hidden until its first question has loaded, rather than an empty card.
    S.el.hidden = true;
    opts.mount.parentNode.insertBefore(S.el, opts.mount.nextSibling);
    loadDeck(code, function (deck) {
      if (!S) return;
      var id = opts.q && deck.byId[opts.q] ? opts.q : firstFor(deck, opts.pairId);
      show(deck, id);
    });
  }

  function decksHas(code) {
    return langOf(code) !== null;
  }

  function stop() {
    if (!S) return;
    if (S.el && S.el.parentNode) S.el.parentNode.removeChild(S.el);
    if (S.pill && S.pill.parentNode) S.pill.parentNode.removeChild(S.pill);
    S = null;
  }

  function card(msg) {
    if (!S || !msg || !decksHas(msg.deck)) return;
    // Every card counts up from the last one either side has seen. A count
    // that is not ahead of ours was drawn while ours was on its way: both
    // drew at once, and the side that started the call keeps its card while
    // the other follows it, so the two screens agree.
    var v = Number(msg.v) || 0;
    if (v < S.ver || (v === S.ver && S.initiator)) return;
    S.ver = v;
    loadDeck(msg.deck, function (deck) {
      if (!S || !deck.byId[msg.id]) return;
      show(deck, msg.id);
      if (S.collapsed) collapse(false);
    });
  }

  function pick(msg) {
    if (!S || !msg || !S.deck || msg.deck !== S.deck.deck || msg.id !== S.id) return;
    if (msg.choice !== 0 && msg.choice !== 1) return;
    S.theirs = msg.choice;
    render();
  }

  window.TalkLivePlayCall = { start: start, stop: stop, card: card, pick: pick };
}());
