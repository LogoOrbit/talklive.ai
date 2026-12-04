// TalkLive: the passport as a story picture. Loaded by engage.js when the
// passport opens, so the share tap finds it ready; until then (or if it
// never loads) the share sends the link alone.
'use strict';

// A story-sized picture of the passport (1080x1920), because WhatsApp
// Status and Instagram Stories carry pictures, not links. Drawn on the
// phone from what the passport already shows: a count and flags. No name,
// no partner, nothing else. Emoji flags, so nothing cross-origin taints the
// canvas; skipped on Windows, which draws them as two letters.
window.tlPassportPicture = function (codes, title, sub, flag) {
  return new Promise(function (resolve) {
    try {
      if (/Windows/i.test(navigator.userAgent || '') || typeof File !== 'function') { resolve(null); return; }
      var W = 1080, H = 1920, cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      var g = cv.getContext('2d');
      var bg = g.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#0b1430'); bg.addColorStop(1, '#1a2f66');
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
      g.fillStyle = 'rgba(124,242,156,.06)';
      g.beginPath(); g.arc(W + 40, 120, 340, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(-40, H - 120, 300, 0, Math.PI * 2); g.fill();
      var sans = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif';
      var emoji = '"Apple Color Emoji", "Noto Color Emoji", "Segoe UI Emoji", sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.direction = document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr';
      g.fillStyle = '#ffffff'; g.font = '800 68px ' + sans;
      g.fillText('TalkLive', W / 2, 210);
      var size = 132;
      g.font = '800 ' + size + 'px ' + sans;
      while (size > 60 && g.measureText(title).width > W - 140) { size -= 6; g.font = '800 ' + size + 'px ' + sans; }
      g.fillText(title, W / 2, 420);
      // Up to 25 flags, five to a row; past that, 24 and a "+N".
      var max = 25, overflow = codes.length > max;
      var shown = overflow ? codes.slice(0, max - 1) : codes.slice(0, max);
      var slots = overflow ? max : shown.length;
      var cols = slots <= 4 ? Math.max(1, slots) : slots <= 12 ? 4 : 5;
      var cell = cols === 5 ? 180 : 220, top = 660;
      var place = function (i) {
        var row = Math.floor(i / cols), col = i % cols;
        var inRow = Math.min(cols, slots - row * cols);
        return [W / 2 + (col - (inRow - 1) / 2) * cell, top + row * cell];
      };
      g.font = (cols === 5 ? 124 : 150) + 'px ' + emoji;
      shown.forEach(function (c, i) { var xy = place(i); g.fillText(flag(c), xy[0], xy[1]); });
      if (overflow) {
        var last = place(max - 1);
        g.fillStyle = '#ffffff'; g.font = '800 84px ' + sans;
        g.fillText('+' + (codes.length - (max - 1)), last[0], last[1]);
      }
      g.fillStyle = '#a9b1c7'; g.font = '500 40px ' + sans;
      if (g.measureText(sub).width > W - 120) {
        while (sub.length > 12 && g.measureText(sub + '…').width > W - 120) sub = sub.slice(0, -1);
        sub += '…';
      }
      g.fillText(sub, W / 2, H - 290);
      g.fillStyle = '#7cf29c'; g.font = '800 64px ' + sans;
      g.fillText('talklive.app', W / 2, H - 190);
      cv.toBlob(function (blob) {
        resolve(blob ? new File([blob], 'talklive-passport.jpg', { type: 'image/jpeg' }) : null);
      }, 'image/jpeg', 0.9); // about 95 KB; the same picture as a PNG is 1.5 MB
    } catch (_) { resolve(null); }
  });
};
