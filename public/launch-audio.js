// ============================================================================
// TalkLive - dark ambient score for the Android launch countdown.
//
// Synthesised live with Web Audio, so there is no audio file to download or
// license: a sub drone, slow minor pads (Dm - Bb - Gm - A), distant low hits
// and sparse bell notes, all through a long generated reverb.
//
//   TalkLiveAmbient.toggle() -> Promise<boolean playing>
//   TalkLiveAmbient.playing
//
// Browsers only allow audio after a tap, so call toggle()/start() from one.
// ============================================================================
(function (global) {
  'use strict';

  var ctx = null, master = null, timers = [], nodes = [], playing = false;

  function hz(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }

  function impulse(seconds, decay) {
    var rate = ctx.sampleRate, len = Math.floor(rate * seconds);
    var buf = ctx.createBuffer(2, len, rate);
    for (var c = 0; c < 2; c++) {
      var d = buf.getChannelData(c);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  function build() {
    ctx = new (global.AudioContext || global.webkitAudioContext)();
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 3;
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(comp); comp.connect(ctx.destination);

    var verb = ctx.createConvolver();
    verb.buffer = impulse(6, 2.6);
    var wet = ctx.createGain(); wet.gain.value = 0.85;
    verb.connect(wet); wet.connect(master);
    var dry = ctx.createGain(); dry.gain.value = 0.45;
    dry.connect(master);
    return { verb: verb, dry: dry };
  }

  function send(node, bus, toVerb, toDry) {
    var a = ctx.createGain(); a.gain.value = toVerb; node.connect(a); a.connect(bus.verb);
    var b = ctx.createGain(); b.gain.value = toDry; node.connect(b); b.connect(bus.dry);
  }

  // Sub drone on D with a slowly breathing filter.
  function drone(bus) {
    var f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 180; f.Q.value = 6;
    var lfo = ctx.createOscillator(), lfoAmt = ctx.createGain();
    lfo.frequency.value = 0.045; lfoAmt.gain.value = 110;
    lfo.connect(lfoAmt); lfoAmt.connect(f.frequency); lfo.start();
    var g = ctx.createGain(); g.gain.value = 0.32;
    [[26, 'sine', 0], [38, 'sawtooth', -6], [38, 'sawtooth', 7], [45, 'sawtooth', 3]].forEach(function (v) {
      var o = ctx.createOscillator();
      o.type = v[1]; o.frequency.value = hz(v[0]); o.detune.value = v[2];
      var og = ctx.createGain(); og.gain.value = v[1] === 'sine' ? 0.9 : 0.18;
      o.connect(og); og.connect(f); o.start();
      nodes.push(o);
    });
    f.connect(g);
    send(g, bus, 0.5, 0.8);
    nodes.push(lfo);
  }

  // Minor pads, one chord every ~9 seconds, slow swell in and out.
  var CHORDS = [[50, 53, 57, 62], [46, 50, 53, 58], [43, 46, 50, 55], [45, 49, 52, 57]];
  function pad(bus, idx) {
    var t = ctx.currentTime, dur = 11;
    var f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.setValueAtTime(400, t); f.frequency.linearRampToValueAtTime(1100, t + 5); f.frequency.linearRampToValueAtTime(500, t + dur);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.075, t + 4);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    f.connect(g);
    send(g, bus, 0.9, 0.35);
    CHORDS[idx % CHORDS.length].forEach(function (n) {
      [-8, 8].forEach(function (det) {
        var o = ctx.createOscillator();
        o.type = 'sawtooth'; o.frequency.value = hz(n); o.detune.value = det;
        o.connect(f); o.start(t); o.stop(t + dur + 0.1);
      });
    });
  }

  // A distant low hit: falling sine plus a dark noise thud.
  function boom(bus) {
    var t = ctx.currentTime;
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(28, t + 2.5);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + 4);
    o.connect(g); o.start(t); o.stop(t + 4.2);
    send(g, bus, 0.6, 0.7);
    var n = ctx.createBufferSource(), nb = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = nb.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    n.buffer = nb;
    var nf = ctx.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 220;
    var ng = ctx.createGain(); ng.gain.setValueAtTime(0.35, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 1);
    n.connect(nf); nf.connect(ng); n.start(t);
    send(ng, bus, 1, 0.2);
  }

  // Sparse bell notes high up, mostly reverb.
  var BELLS = [74, 77, 79, 81, 84, 86];
  function bell(bus) {
    var t = ctx.currentTime, n = BELLS[Math.floor(Math.random() * BELLS.length)];
    [[1, 0.06], [2.76, 0.018]].forEach(function (p) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = hz(n) * p[0];
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(p[1], t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 5);
      o.connect(g); o.start(t); o.stop(t + 5.2);
      send(g, bus, 1, 0.15);
    });
  }

  function every(ms, fn, first) {
    if (first != null) timers.push(setTimeout(fn, first));
    timers.push(setInterval(fn, ms));
  }

  var bus = null;
  function start() {
    if (playing) return Promise.resolve(true);
    if (!ctx) {
      bus = build();
      drone(bus);
    }
    playing = true;
    var chord = 0;
    pad(bus, chord++);
    every(9000, function () { pad(bus, chord++); });
    every(18000, function () { boom(bus); }, 2500);
    every(4200, function () { if (Math.random() < 0.55) bell(bus); }, 6000);
    return ctx.resume().then(function () {
      var t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      master.gain.linearRampToValueAtTime(0.9, t + 4);
      return true;
    });
  }

  function stop() {
    if (!playing) return Promise.resolve(false);
    playing = false;
    timers.forEach(function (id) { clearTimeout(id); clearInterval(id); });
    timers = [];
    var t = ctx.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.setValueAtTime(master.gain.value, t);
    master.gain.linearRampToValueAtTime(0, t + 1.5);
    return new Promise(function (res) {
      setTimeout(function () { if (!playing) ctx.suspend(); res(false); }, 1600);
    });
  }

  global.TalkLiveAmbient = {
    start: start,
    stop: stop,
    toggle: function () { return playing ? stop() : start(); },
    get playing() { return playing; }
  };
}(window));
