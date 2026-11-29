// TalkLive premium bundles on the web: each bundle's animated avatar, its
// connection effect (full-screen, ~3 seconds), sounds and optional music,
// all drawn and synthesised here, so there are no asset files to load.
//
//   TalkLiveBundles.load()                  -> Promise<{ bundles, equipped }>
//   TalkLiveBundles.avatar(id, size)        -> HTML of the animated avatar
//   TalkLiveBundles.playConnect(id, opts)   -> plays the connection effect
//   TalkLiveBundles.onMatched(partner)      -> plays the partner's and/or your own on connect
//   TalkLiveBundles.music(id|null)          -> starts/stops a bundle's music
//   TalkLiveBundles.waiting(on)             -> music while searching, if switched on
//   TalkLiveBundles.mountCollection(el)     -> "My collection" list (preview, equip)
(function (global) {
  'use strict';
  if (global.TalkLiveBundles) return;

  var STATE = { bundles: [], equipped: null, loaded: false };
  var MUSIC_KEY = 'tl_bundle_music';
  var uid = 0;
  var reduce = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function ident() {
    try {
      if (typeof global.TalkLiveIdentity === 'function') { var i = global.TalkLiveIdentity(); if (i && i.clientId) return i; }
      return { clientId: localStorage.getItem('talklive_client_id') || '', identityToken: localStorage.getItem('talklive_identity_token') || '' };
    } catch (e) { return {}; }
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function load() {
    var id = ident();
    return fetch('/api/bundles?clientId=' + encodeURIComponent(id.clientId || '') + '&identityToken=' + encodeURIComponent(id.identityToken || ''), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        STATE.bundles = d.bundles || []; STATE.equipped = d.equipped || null; STATE.loaded = true;
        try { localStorage.setItem('tl_has_bundle', STATE.bundles.some(function (b) { return b.owned; }) ? '1' : '0'); } catch (e) { /* ignore */ }
        emit(); return STATE;
      });
  }
  function equip(bundleId) {
    var id = ident();
    return fetch('/api/bundles/equip', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId: id.clientId, identityToken: id.identityToken, bundleId: bundleId }) })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (d && d.ok) { STATE.bundles = d.bundles; STATE.equipped = d.equipped; emit(); } return d; });
  }
  var listeners = [];
  function emit() { listeners.forEach(function (f) { try { f(STATE); } catch (e) { /* ignore */ } }); }
  function onChange(f) { listeners.push(f); }
  var NAMES = { christmas: 'Winter Wonder', cyberpunk: 'Neon Runner', dark_fantasy: 'Ashen Crown', samurai: 'Way of the Blade', galactic: 'Event Horizon' };
  var COLORS = { christmas: ['#c81e3a', '#1f8a4c'], cyberpunk: ['#ff2bd6', '#00f0ff'], dark_fantasy: ['#7c1d1d', '#d97706'], samurai: ['#e11d48', '#fbcfe8'], galactic: ['#7c3aed', '#38bdf8'] };
  function byId(id) { return STATE.bundles.filter(function (b) { return b.id === id; })[0] || (NAMES[id] ? { id: id, name: NAMES[id], colors: COLORS[id] } : null); }
  function name(id) { var b = byId(id); return b ? b.name : id; }

  // ---------------------------------------------------------------------------
  // Animated avatars: SVG with SMIL, unique ids per copy.
  // ---------------------------------------------------------------------------
  var AVATARS = {
    christmas: function (u) {
      var snow = '';
      for (var i = 0; i < 9; i++) {
        var x = 8 + (i * 11) % 86, d = (3 + (i % 4)).toFixed(1), b = (i * 0.37).toFixed(2);
        snow += '<circle cx="' + x + '" cy="-4" r="' + (1 + (i % 3) * 0.5) + '" fill="#fff" opacity=".9"><animate attributeName="cy" values="-4;104" dur="' + d + 's" begin="' + b + 's" repeatCount="indefinite"/></circle>';
      }
      return '<defs><radialGradient id="bg' + u + '" cx="50%" cy="40%" r="70%"><stop offset="0" stop-color="#2b5c46"/><stop offset="1" stop-color="#0d2219"/></radialGradient></defs>'
        + '<rect width="100" height="100" fill="url(#bg' + u + ')"/>' + snow
        + '<g><animateTransform attributeName="transform" type="translate" values="0 0;0 -2;0 0" dur="2.4s" repeatCount="indefinite"/>'
        + '<path d="M30 30 C22 18 26 10 20 6 M30 30 C24 26 16 26 12 20 M70 30 C78 18 74 10 80 6 M70 30 C76 26 84 26 88 20" stroke="#8a5a2b" stroke-width="4" fill="none" stroke-linecap="round"/>'
        + '<ellipse cx="50" cy="56" rx="26" ry="28" fill="#a86b36"/><ellipse cx="50" cy="70" rx="15" ry="11" fill="#e9c79c"/>'
        + '<circle cx="40" cy="50" r="4" fill="#1a1a1a"/><circle cx="60" cy="50" r="4" fill="#1a1a1a"/><circle cx="41.5" cy="48.5" r="1.3" fill="#fff"/><circle cx="61.5" cy="48.5" r="1.3" fill="#fff"/>'
        + '<circle cx="50" cy="64" r="6" fill="#e11d2e"><animate attributeName="opacity" values="1;.55;1" dur="1.2s" repeatCount="indefinite"/></circle>'
        + '<circle cx="50" cy="64" r="11" fill="#ff4d5e" opacity=".25"><animate attributeName="r" values="8;13;8" dur="1.2s" repeatCount="indefinite"/></circle>'
        + '<path d="M44 74 Q50 79 56 74" stroke="#5a3418" stroke-width="2" fill="none" stroke-linecap="round"/>'
        + '<path d="M26 32 Q50 2 74 32 Z" fill="#c81e3a"/><rect x="24" y="30" width="52" height="7" rx="3.5" fill="#f4f1e8"/><circle cx="72" cy="12" r="5" fill="#f4f1e8"/>'
        + '</g>';
    },
    cyberpunk: function (u) {
      return '<defs><linearGradient id="bg' + u + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1a0b2e"/><stop offset="1" stop-color="#05050f"/></linearGradient>'
        + '<linearGradient id="vz' + u + '" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff2bd6"/><stop offset="1" stop-color="#00f0ff"/></linearGradient>'
        + '<clipPath id="cl' + u + '"><rect x="24" y="44" width="52" height="14" rx="7"/></clipPath></defs>'
        + '<rect width="100" height="100" fill="url(#bg' + u + ')"/>'
        + '<g stroke="#ff2bd6" stroke-width=".6" opacity=".35"><path d="M0 84H100M0 92H100M10 100L40 76M90 100L60 76M50 100V76"/></g>'
        + '<g><animateTransform attributeName="transform" type="translate" values="0 0;1.5 0;-1 0;0 0;0 0" keyTimes="0;.04;.08;.12;1" dur="3s" repeatCount="indefinite"/>'
        + '<path d="M22 56 C22 26 78 26 78 56 L74 78 Q50 90 26 78 Z" fill="#c9d3e6"/><path d="M22 56 C22 26 78 26 78 56" fill="none" stroke="#fff" stroke-width="2" opacity=".6"/>'
        + '<rect x="24" y="44" width="52" height="14" rx="7" fill="url(#vz' + u + ')"/>'
        + '<g clip-path="url(#cl' + u + ')"><rect x="-20" y="44" width="10" height="14" fill="#fff" opacity=".7"><animate attributeName="x" values="-20;110" dur="1.6s" repeatCount="indefinite"/></rect></g>'
        + '<path d="M34 70H66M38 75H62" stroke="#5b6478" stroke-width="2"/>'
        + '<path d="M22 56 C22 26 78 26 78 56 L74 78 Q50 90 26 78 Z" fill="none" stroke="#00f0ff" stroke-width="1.5"><animate attributeName="stroke" values="#00f0ff;#ff2bd6;#00f0ff" dur="2s" repeatCount="indefinite"/></path>'
        + '</g>';
    },
    dark_fantasy: function (u) {
      var embers = '';
      for (var i = 0; i < 8; i++) {
        var x = 14 + (i * 13) % 74, d = (2.2 + (i % 3) * 0.7).toFixed(1), b = (i * 0.45).toFixed(2);
        embers += '<circle cx="' + x + '" cy="104" r="1.4" fill="#f59e0b"><animate attributeName="cy" values="104;20" dur="' + d + 's" begin="' + b + 's" repeatCount="indefinite"/><animate attributeName="opacity" values="1;0" dur="' + d + 's" begin="' + b + 's" repeatCount="indefinite"/></circle>';
      }
      return '<defs><radialGradient id="bg' + u + '" cx="50%" cy="60%" r="70%"><stop offset="0" stop-color="#3b0d0d"/><stop offset="1" stop-color="#0a0508"/></radialGradient></defs>'
        + '<rect width="100" height="100" fill="url(#bg' + u + ')"/>' + embers
        + '<g><animateTransform attributeName="transform" type="translate" values="0 0;0 -1.5;0 0" dur="3s" repeatCount="indefinite"/>'
        + '<path d="M24 34 L30 16 L38 28 L44 12 L50 26 L56 12 L62 28 L70 16 L76 34 Z" fill="#c9a227"/><circle cx="50" cy="22" r="3" fill="#dc2626"/>'
        + '<path d="M26 40 C26 26 74 26 74 40 L72 62 Q66 74 60 76 L58 84 H42 L40 76 Q34 74 28 62 Z" fill="#d8d2c4"/>'
        + '<path d="M33 48 Q40 44 45 50 Q40 58 33 54 Z M67 48 Q60 44 55 50 Q60 58 67 54 Z" fill="#120a14"/>'
        + '<circle cx="39" cy="51" r="2.6" fill="#ff7a1a"><animate attributeName="opacity" values="1;.3;1;.8;1" dur="1.4s" repeatCount="indefinite"/></circle>'
        + '<circle cx="61" cy="51" r="2.6" fill="#ff7a1a"><animate attributeName="opacity" values="1;.8;.3;1;1" dur="1.4s" repeatCount="indefinite"/></circle>'
        + '<path d="M46 60 L50 66 L54 60 Z" fill="#120a14"/><path d="M40 72 V78 M45 73 V80 M50 73 V80 M55 73 V80 M60 72 V78" stroke="#120a14" stroke-width="1.6"/>'
        + '</g>';
    },
    samurai: function (u) {
      var petals = '';
      for (var i = 0; i < 7; i++) {
        var x = 6 + (i * 15) % 88, d = (3.2 + (i % 3) * 0.8).toFixed(1), b = (i * 0.6).toFixed(2);
        petals += '<ellipse cx="' + x + '" cy="-4" rx="2.6" ry="1.6" fill="#fbcfe8"><animate attributeName="cy" values="-4;104" dur="' + d + 's" begin="' + b + 's" repeatCount="indefinite"/><animate attributeName="cx" values="' + x + ';' + (x + 10) + ';' + x + '" dur="' + d + 's" begin="' + b + 's" repeatCount="indefinite"/></ellipse>';
      }
      return '<defs><radialGradient id="bg' + u + '" cx="70%" cy="25%" r="80%"><stop offset="0" stop-color="#3a1426"/><stop offset="1" stop-color="#0b0d18"/></radialGradient></defs>'
        + '<rect width="100" height="100" fill="url(#bg' + u + ')"/><circle cx="86" cy="14" r="8" fill="#f8e7c9" opacity=".85"/>' + petals
        + '<g><animateTransform attributeName="transform" type="rotate" values="0 50 60;-2 50 60;0 50 60;2 50 60;0 50 60" dur="4s" repeatCount="indefinite"/>'
        + '<path d="M30 36 L22 16 L38 30 Z M70 36 L78 16 L62 30 Z" fill="#f3e9d2"/>'
        + '<path d="M26 44 C26 26 74 26 74 44 L72 66 Q50 86 28 66 Z" fill="#c81e3a"/>'
        + '<path d="M32 46 L46 50 L32 54 Z M68 46 L54 50 L68 54 Z" fill="#111"/><circle cx="38" cy="50" r="1.8" fill="#facc15"><animate attributeName="opacity" values="1;.4;1" dur="2s" repeatCount="indefinite"/></circle><circle cx="62" cy="50" r="1.8" fill="#facc15"><animate attributeName="opacity" values="1;.4;1" dur="2s" repeatCount="indefinite"/></circle>'
        + '<path d="M36 66 Q50 58 64 66 Q50 74 36 66 Z" fill="#111"/><path d="M40 66 L42 70 L44 66 M56 66 L58 70 L60 66" fill="#f3e9d2"/>'
        + '<path d="M26 40 Q50 30 74 40" stroke="#111" stroke-width="3" fill="none"/>'
        + '<path d="M88 92 L16 8" stroke="#e5e7eb" stroke-width="1.2" opacity="0"><animate attributeName="opacity" values="0;0;.95;0" keyTimes="0;.85;.88;1" dur="3.5s" repeatCount="indefinite"/></path>'
        + '</g>';
    },
    galactic: function (u) {
      var stars = '';
      for (var i = 0; i < 14; i++) {
        var x = (i * 37) % 100, y = (i * 53) % 100, b = (i * 0.31).toFixed(2);
        stars += '<circle cx="' + x + '" cy="' + y + '" r=".9" fill="#fff"><animate attributeName="opacity" values=".2;1;.2" dur="2s" begin="' + b + 's" repeatCount="indefinite"/></circle>';
      }
      return '<defs><radialGradient id="bg' + u + '" cx="40%" cy="40%" r="80%"><stop offset="0" stop-color="#2a1259"/><stop offset=".6" stop-color="#0b0b2b"/><stop offset="1" stop-color="#03030d"/></radialGradient>'
        + '<linearGradient id="vs' + u + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#38bdf8"/><stop offset=".5" stop-color="#7c3aed"/><stop offset="1" stop-color="#f472b6"/></linearGradient></defs>'
        + '<rect width="100" height="100" fill="url(#bg' + u + ')"/>' + stars
        + '<g><animateTransform attributeName="transform" type="translate" values="0 0;0 -3;0 0" dur="3.2s" repeatCount="indefinite"/>'
        + '<circle cx="50" cy="52" r="28" fill="#e5e7f0"/><circle cx="50" cy="52" r="28" fill="none" stroke="#9aa3b8" stroke-width="1.5"/>'
        + '<ellipse cx="50" cy="52" rx="20" ry="17" fill="url(#vs' + u + ')"><animate attributeName="opacity" values="1;.8;1" dur="3s" repeatCount="indefinite"/></ellipse>'
        + '<path d="M38 44 Q44 38 52 40" stroke="#fff" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".7"/>'
        + '<rect x="40" y="78" width="20" height="8" rx="3" fill="#cbd2e1"/>'
        + '</g>'
        + '<g><animateTransform attributeName="transform" type="rotate" values="0 50 52;360 50 52" dur="9s" repeatCount="indefinite"/><ellipse cx="50" cy="52" rx="44" ry="10" fill="none" stroke="#38bdf8" stroke-width="1" opacity=".55"/><circle cx="94" cy="52" r="2.4" fill="#facc15"/></g>';
    },
  };
  function avatar(id, size) {
    var f = AVATARS[id];
    if (!f) return '';
    var u = 'tlb' + (++uid);
    var s = size || 64;
    return '<svg class="tlb-avatar" viewBox="0 0 100 100" width="' + s + '" height="' + s + '" role="img" aria-label="' + esc((byId(id) || {}).name || id) + '" style="border-radius:50%;display:block;overflow:hidden">' + f(u) + '</svg>';
  }

  // ---------------------------------------------------------------------------
  // Sound: small synthesised cues per bundle, and an ambient loop for music.
  // ---------------------------------------------------------------------------
  var ac = null;
  function ctx() {
    if (ac) return ac;
    var C = global.AudioContext || global.webkitAudioContext;
    if (!C) return null;
    try { ac = new C(); } catch (e) { ac = null; }
    return ac;
  }
  function tone(type, freq, t0, dur, gain, freqTo) {
    var a = ctx(); if (!a) return;
    var o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (freqTo) o.frequency.exponentialRampToValueAtTime(freqTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(a.destination);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  function noise(t0, dur, gain, freq, q) {
    var a = ctx(); if (!a) return;
    var len = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q || 1;
    g.gain.value = gain;
    s.connect(f); f.connect(g); g.connect(a.destination); s.start(t0);
  }
  function soundsOn() {
    try { return localStorage.getItem('talklive_sounds') !== 'off' && localStorage.getItem('tl_sounds') !== '0'; } catch (e) { return true; }
  }
  var SOUNDS = {
    christmas: function (t) {
      for (var i = 0; i < 6; i++) noise(t + i * 0.09, 0.12, 0.35, 7000 + (i % 2) * 1500, 6);
      [1047, 1319, 1568, 2093].forEach(function (f, k) { tone('sine', f, t + 0.5 + k * 0.12, 0.6, 0.12); });
    },
    cyberpunk: function (t) {
      tone('sawtooth', 110, t, 0.6, 0.08, 880);
      [880, 1320, 1760].forEach(function (f, k) { tone('square', f, t + 0.55 + k * 0.07, 0.08, 0.05); });
      tone('sine', 55, t + 0.7, 0.5, 0.2);
    },
    dark_fantasy: function (t) {
      tone('sawtooth', 55, t, 1.6, 0.07); tone('sawtooth', 82.4, t + 0.1, 1.5, 0.05);
      tone('sine', 220, t + 0.4, 1.2, 0.08, 110);
      [659, 988].forEach(function (f, k) { tone('triangle', f, t + 0.9 + k * 0.25, 1.1, 0.07); });
    },
    samurai: function (t) {
      noise(t, 0.35, 0.5, 3000, 0.7);
      [587, 659, 880, 988, 1175].forEach(function (f, k) { tone('triangle', f, t + 0.35 + k * 0.11, 0.5, 0.1); });
    },
    galactic: function (t) {
      tone('sine', 140, t, 1.2, 0.12, 1400);
      tone('sine', 280, t + 0.1, 1.1, 0.06, 2100);
      [523, 784, 1047].forEach(function (f, k) { tone('sine', f, t + 1 + k * 0.08, 1.2, 0.06); });
    },
  };
  function playSound(id) {
    if (!soundsOn() || !SOUNDS[id]) return;
    var a = ctx(); if (!a) return;
    if (a.state === 'suspended') a.resume().catch(function () {});
    SOUNDS[id](a.currentTime + 0.05);
  }

  // Music: a slow generative loop per bundle (scale + tempo + timbre).
  var MUSIC = {
    christmas: { scale: [523, 587, 659, 784, 880, 1047], type: 'sine', every: 0.42, bass: 131 },
    cyberpunk: { scale: [220, 261, 330, 392, 440, 523], type: 'square', every: 0.24, bass: 55 },
    dark_fantasy: { scale: [147, 175, 196, 220, 262, 294], type: 'sawtooth', every: 0.9, bass: 49 },
    samurai: { scale: [294, 330, 440, 494, 587, 660], type: 'triangle', every: 0.6, bass: 73 },
    galactic: { scale: [262, 392, 523, 659, 784, 1047], type: 'sine', every: 0.75, bass: 65 },
  };
  var musicTimer = null, musicGain = null, musicId = null;
  function music(id) {
    if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
    if (musicGain) { var g = musicGain; musicGain = null; try { g.gain.setTargetAtTime(0.0001, ctx().currentTime, 0.4); setTimeout(function () { g.disconnect(); }, 1500); } catch (e) { /* ignore */ } }
    musicId = null;
    var m = id && MUSIC[id];
    var a = m && ctx();
    if (!a) return;
    if (a.state === 'suspended') a.resume().catch(function () {});
    musicId = id;
    musicGain = a.createGain(); musicGain.gain.value = 0.0001; musicGain.connect(a.destination);
    musicGain.gain.setTargetAtTime(0.5, a.currentTime, 0.8);
    var step = 0;
    function note() {
      if (!musicGain) return;
      var t = a.currentTime + 0.05;
      var f = m.scale[Math.floor(Math.random() * m.scale.length)];
      var o = a.createOscillator(), g2 = a.createGain();
      o.type = m.type; o.frequency.value = f;
      g2.gain.setValueAtTime(0.0001, t); g2.gain.exponentialRampToValueAtTime(m.type === 'sine' ? 0.06 : 0.025, t + 0.05); g2.gain.exponentialRampToValueAtTime(0.0001, t + m.every * 2.2);
      o.connect(g2); g2.connect(musicGain); o.start(t); o.stop(t + m.every * 2.3);
      if (step % 8 === 0) {
        var b = a.createOscillator(), bg = a.createGain();
        b.type = 'sine'; b.frequency.value = m.bass;
        bg.gain.setValueAtTime(0.0001, t); bg.gain.exponentialRampToValueAtTime(0.08, t + 0.3); bg.gain.exponentialRampToValueAtTime(0.0001, t + m.every * 8);
        b.connect(bg); bg.connect(musicGain); b.start(t); b.stop(t + m.every * 8.1);
      }
      step++;
    }
    note();
    musicTimer = setInterval(note, m.every * 1000);
  }
  function musicPref() { try { return localStorage.getItem(MUSIC_KEY) === '1'; } catch (e) { return false; } }
  function setMusicPref(on) { try { localStorage.setItem(MUSIC_KEY, on ? '1' : '0'); } catch (e) { /* ignore */ } }
  // Music while searching for someone: only with a bundle on and the switch on.
  function waiting(on) {
    if (on && musicPref() && STATE.equipped) { if (musicId !== STATE.equipped) music(STATE.equipped); }
    else if (!on && musicId) music(null);
  }

  // ---------------------------------------------------------------------------
  // Connection effects: one canvas over everything for ~3 seconds.
  // ---------------------------------------------------------------------------
  var CSS = '.tlb-fx{position:fixed;inset:0;z-index:2147482000;pointer-events:auto;cursor:pointer;opacity:0;transition:opacity .25s}'
    + '.tlb-fx.on{opacity:1}.tlb-fx canvas{position:absolute;inset:0;width:100%;height:100%}'
    + '.tlb-fx-card{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) scale(.6);opacity:0;text-align:center;color:#fff;transition:transform .6s cubic-bezier(.2,1.5,.4,1),opacity .4s;font-family:inherit}'
    + '.tlb-fx.on .tlb-fx-card{transform:translate(-50%,-50%) scale(1);opacity:1}'
    + '.tlb-fx-ring{display:inline-block;padding:5px;border-radius:50%;box-shadow:0 0 40px var(--tlb-glow),0 0 0 3px var(--tlb-ring)}'
    + '.tlb-fx-name{margin-top:14px;font-size:24px;font-weight:800;letter-spacing:-.01em;text-shadow:0 2px 16px rgba(0,0,0,.6)}'
    + '.tlb-fx-sub{margin-top:4px;font-size:14px;opacity:.85;text-shadow:0 1px 8px rgba(0,0,0,.6)}'
    + '';
  function css() {
    if (document.getElementById('tlbCss')) return;
    var s = document.createElement('style'); s.id = 'tlbCss'; s.textContent = CSS; document.head.appendChild(s);
  }

  function particles(id, w, h) {
    var p = [], n, i;
    var rnd = Math.random;
    if (id === 'christmas') {
      for (i = 0; i < 160; i++) p.push({ x: rnd() * w, y: -rnd() * h, vx: (rnd() - 0.5) * 0.6, vy: 1 + rnd() * 2.4, r: 1 + rnd() * 3, c: rnd() < 0.85 ? '#ffffff' : (rnd() < 0.5 ? '#e11d2e' : '#22c55e'), t: 'snow' });
    } else if (id === 'cyberpunk') {
      for (i = 0; i < 26; i++) p.push({ y: rnd() * h, hh: 2 + rnd() * 18, x: 0, w: w, c: rnd() < 0.5 ? 'rgba(255,43,214,.5)' : 'rgba(0,240,255,.5)', life: rnd() * 60, t: 'bar' });
    } else if (id === 'dark_fantasy') {
      for (i = 0; i < 140; i++) p.push({ x: rnd() * w, y: h + rnd() * h * 0.5, vx: (rnd() - 0.5) * 0.8, vy: -(1 + rnd() * 2.6), r: 0.8 + rnd() * 2.2, c: rnd() < 0.7 ? '#f59e0b' : '#ef4444', t: 'ember' });
    } else if (id === 'samurai') {
      for (i = 0; i < 90; i++) p.push({ x: rnd() * w, y: -rnd() * h, vx: 0.6 + rnd() * 1.4, vy: 0.8 + rnd() * 1.8, r: 3 + rnd() * 4, a: rnd() * 6, c: rnd() < 0.8 ? '#fbcfe8' : '#f472b6', t: 'petal' });
    } else {
      for (i = 0; i < 260; i++) { n = rnd() * Math.PI * 2; p.push({ a: n, d: rnd() * 40, v: 2 + rnd() * 9, c: rnd() < 0.8 ? '#ffffff' : (rnd() < 0.5 ? '#38bdf8' : '#c084fc'), t: 'warp' }); }
    }
    return p;
  }
  function draw(id, g, p, w, h, k) {
    var i, q;
    var colors = { christmas: ['rgba(20,60,40,', 'rgba(200,30,58,'], cyberpunk: ['rgba(20,5,40,', 'rgba(255,43,214,'], dark_fantasy: ['rgba(20,5,8,', 'rgba(217,119,6,'], samurai: ['rgba(15,10,25,', 'rgba(225,29,72,'], galactic: ['rgba(5,5,26,', 'rgba(124,58,237,'] }[id];
    var fade = k < 0.12 ? k / 0.12 : k > 0.85 ? (1 - k) / 0.15 : 1;
    g.clearRect(0, 0, w, h);
    g.fillStyle = colors[0] + (0.9 * fade) + ')'; g.fillRect(0, 0, w, h);
    var glow = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.55);
    glow.addColorStop(0, colors[1] + (0.45 * fade) + ')'); glow.addColorStop(1, colors[1] + '0)');
    g.fillStyle = glow; g.fillRect(0, 0, w, h);
    g.globalAlpha = fade;
    if (id === 'cyberpunk') {
      for (i = 0; i < p.length; i++) { q = p[i]; q.life -= 1; if (q.life < 0) { q.life = 10 + Math.random() * 40; q.y = Math.random() * h; } if (q.life % 7 < 3) { g.fillStyle = q.c; g.fillRect((Math.random() - 0.5) * 40, q.y, w, q.hh); } }
      var sy = (k * 2.4 % 1) * h; g.fillStyle = 'rgba(0,240,255,.35)'; g.fillRect(0, sy, w, 3);
      g.strokeStyle = 'rgba(255,43,214,.35)'; g.lineWidth = 1;
      for (i = 0; i < 12; i++) { var yy = h * 0.6 + i * i * 3 + (k * 40 % 12); g.beginPath(); g.moveTo(0, yy); g.lineTo(w, yy); g.stroke(); }
    } else if (id === 'galactic') {
      var cx = w / 2, cy = h / 2;
      for (i = 0; i < p.length; i++) {
        q = p[i]; q.d += q.v * (0.6 + k * 2.2);
        var x1 = cx + Math.cos(q.a) * q.d, y1 = cy + Math.sin(q.a) * q.d, x0 = cx + Math.cos(q.a) * (q.d - q.v * 4), y0 = cy + Math.sin(q.a) * (q.d - q.v * 4);
        if (q.d > Math.max(w, h)) q.d = Math.random() * 30;
        g.strokeStyle = q.c; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      }
    } else {
      for (i = 0; i < p.length; i++) {
        q = p[i]; q.x += q.vx; q.y += q.vy;
        if (q.t === 'snow' && q.y > h) { q.y = -5; q.x = Math.random() * w; }
        if (q.t === 'ember' && q.y < -5) { q.y = h + 5; q.x = Math.random() * w; }
        if (q.t === 'petal' && (q.y > h || q.x > w)) { q.y = -5; q.x = Math.random() * w * 0.8; }
        g.fillStyle = q.c;
        if (q.t === 'petal') { q.a += 0.05; g.save(); g.translate(q.x, q.y); g.rotate(q.a); g.beginPath(); g.ellipse(0, 0, q.r, q.r * 0.55, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
        else { g.beginPath(); g.arc(q.x, q.y, q.r, 0, Math.PI * 2); if (q.t === 'ember') { g.shadowColor = q.c; g.shadowBlur = 8; } g.fill(); g.shadowBlur = 0; }
      }
      if (id === 'samurai' && k > 0.08 && k < 0.3) {
        var s = (k - 0.08) / 0.22;
        g.strokeStyle = 'rgba(255,255,255,' + (1 - s) + ')'; g.lineWidth = 3 + 10 * (1 - s);
        g.beginPath(); g.moveTo(w * 0.05, h * 0.85); g.lineTo(w * (0.05 + 0.9 * Math.min(1, s * 2)), h * (0.85 - 0.7 * Math.min(1, s * 2))); g.stroke();
      }
      if (id === 'dark_fantasy') {
        g.save(); g.translate(w / 2, h / 2); g.rotate(k * 2);
        g.strokeStyle = 'rgba(245,158,11,' + (0.6 * fade) + ')'; g.lineWidth = 2;
        var R = Math.min(w, h) * 0.32;
        g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2 * Math.min(1, k * 3)); g.stroke();
        for (i = 0; i < 6; i++) { var an = i / 6 * Math.PI * 2; g.beginPath(); g.moveTo(Math.cos(an) * R, Math.sin(an) * R); g.lineTo(Math.cos(an + 2.1) * R, Math.sin(an + 2.1) * R); g.stroke(); }
        g.restore();
      }
    }
    g.globalAlpha = 1;
  }

  var active = null;
  function playConnect(id, opts) {
    opts = opts || {};
    var b = byId(id) || { id: id, name: id, colors: ['#4ea1ff', '#7c3aed'] };
    if (!AVATARS[id]) return Promise.resolve();
    css();
    if (active) active.stop();
    return new Promise(function (resolve) {
      var el = document.createElement('div');
      el.className = 'tlb-fx';
      el.setAttribute('role', 'presentation');
      var cv = document.createElement('canvas');
      el.appendChild(cv);
      var card = document.createElement('div');
      card.className = 'tlb-fx-card';
      card.style.setProperty('--tlb-glow', b.colors[0]);
      card.style.setProperty('--tlb-ring', b.colors[1]);
      card.innerHTML = '<span class="tlb-fx-ring">' + avatar(id, Math.min(160, global.innerWidth * 0.36)) + '</span>'
        + '<div class="tlb-fx-name">' + esc(b.name) + '</div>'
        + (opts.subtitle ? '<div class="tlb-fx-sub">' + esc(opts.subtitle) + '</div>' : '');
      el.appendChild(card);
      document.body.appendChild(el);
      var dpr = Math.min(2, global.devicePixelRatio || 1), w = global.innerWidth, h = global.innerHeight;
      cv.width = w * dpr; cv.height = h * dpr;
      var g = cv.getContext('2d'); g.scale(dpr, dpr);
      var p = particles(id, w, h);
      var dur = reduce ? 1400 : (opts.duration || 3200), start = performance.now(), raf = 0, stopped = false;
      requestAnimationFrame(function () { el.classList.add('on'); });
      if (opts.sound !== false) playSound(id);
      function frame(now) {
        var k = Math.min(1, (now - start) / dur);
        if (!reduce) draw(id, g, p, w, h, k);
        if (k < 1 && !stopped) raf = requestAnimationFrame(frame); else stop();
      }
      function stop() {
        if (stopped) return; stopped = true; cancelAnimationFrame(raf);
        el.classList.remove('on');
        setTimeout(function () { el.remove(); }, 300);
        if (active && active.el === el) active = null;
        resolve();
      }
      el.addEventListener('click', stop);
      active = { el: el, stop: stop };
      raf = requestAnimationFrame(frame);
    });
  }

  // On connect: the partner's bundle (what they bring), then your own, once each.
  function onMatched(partner) {
    var theirs = partner && partner.bundle && AVATARS[partner.bundle] ? partner.bundle : null;
    var mine = STATE.equipped;
    waiting(false);
    var go = function () {
      var name = partner && (partner.username || partner.name) ? (partner.username || partner.name) : '';
      var first = theirs ? playConnect(theirs, { subtitle: name ? name + ' connected' : 'Connected' }) : Promise.resolve();
      first.then(function () { if (mine && mine !== theirs) playConnect(mine, { subtitle: 'Your bundle', duration: 2200 }); });
    };
    if (!STATE.loaded) load().then(function () { mine = STATE.equipped; go(); }, go); else go();
  }

  // ---------------------------------------------------------------------------
  // My collection: owned bundles with Preview and Equip.
  // ---------------------------------------------------------------------------
  function mountCollection(el) {
    if (!el || el.dataset.tlb) return;
    el.dataset.tlb = '1';
    css();
    function paint() {
      var owned = STATE.bundles.filter(function (b) { return b.owned; });
      if (!owned.length) {
        el.innerHTML = '<div class="tlb-col-empty"><p>No bundles yet. Each one adds an animated avatar, a connection effect both of you see, and its own sounds.</p><a class="tlb-col-link" href="/bundles">Browse bundles</a></div>';
        return;
      }
      el.innerHTML = owned.map(function (b) {
        var on = STATE.equipped === b.id;
        return '<div class="tlb-col-row" data-b="' + esc(b.id) + '">' + avatar(b.id, 48)
          + '<div class="tlb-col-txt"><b>' + esc(b.name) + '</b><small>' + esc(b.theme) + (on ? ' · Equipped' : '') + '</small></div>'
          + '<button type="button" class="tlb-col-btn" data-act="preview">Preview</button>'
          + '<button type="button" class="tlb-col-btn' + (on ? '' : ' primary') + '" data-act="' + (on ? 'unequip' : 'equip') + '">' + (on ? 'Unequip' : 'Equip') + '</button></div>';
      }).join('') + '<label class="tlb-col-music"><input type="checkbox"' + (musicPref() ? ' checked' : '') + '> Play my bundle\'s music while I look for someone</label>'
        + '<a class="tlb-col-link" href="/bundles">All bundles</a>';
    }
    if (!document.getElementById('tlbColCss')) {
      var s = document.createElement('style'); s.id = 'tlbColCss';
      s.textContent = '.tlb-col-row{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid rgba(127,127,127,.15)}.tlb-col-txt{flex:1;min-width:0;display:flex;flex-direction:column}.tlb-col-txt small{opacity:.7}'
        + '.tlb-col-btn{border:1px solid rgba(127,127,127,.35);background:transparent;color:inherit;border-radius:999px;padding:6px 12px;font:inherit;font-size:13px;font-weight:600;cursor:pointer}.tlb-col-btn.primary{background:#2a6fe8;border-color:#2a6fe8;color:#fff}'
        + '.tlb-col-empty p{margin:0 0 8px;opacity:.8;font-size:14px}.tlb-col-link{display:inline-block;margin-top:8px;font-weight:700;font-size:14px}.tlb-col-music{display:flex;gap:8px;align-items:center;margin-top:10px;font-size:13px;opacity:.85}';
      document.head.appendChild(s);
    }
    el.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-act]');
      var row = e.target.closest('[data-b]');
      if (!btn || !row) return;
      var id = row.dataset.b, act = btn.dataset.act;
      if (act === 'preview') playConnect(id, { subtitle: 'Preview' });
      else equip(act === 'equip' ? id : null);
    });
    el.addEventListener('change', function (e) { if (e.target.type === 'checkbox') setMusicPref(e.target.checked); });
    onChange(paint);
    if (STATE.loaded) paint(); else { el.innerHTML = '<p style="opacity:.7;font-size:14px">Loading…</p>'; load().catch(function () { el.innerHTML = ''; }); }
  }

  global.TalkLiveBundles = {
    load: load, equip: equip, state: function () { return STATE; }, onChange: onChange,
    avatar: avatar, name: name, playConnect: playConnect, playSound: playSound, onMatched: onMatched,
    music: music, waiting: waiting, musicPref: musicPref, setMusicPref: setMusicPref,
    mountCollection: mountCollection, ids: Object.keys(AVATARS),
  };
}(window));
