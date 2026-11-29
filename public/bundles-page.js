// /bundles: the shop and "My collection" (public/bundles.js does the drawing).
(function () {
  'use strict';
  var B = window.TalkLiveBundles;
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function vars(b) { return '--c1:' + b.colors[0] + ';--c2:' + b.colors[1] + ';--c3:' + b.colors[2]; }
  function price(b) { return '$' + b.price.toFixed(2); }
  function cta(b, st) {
    if (!b.owned) return '<button type="button" class="bd-btn" data-play-soon>Get in the app</button>';
    if (st.equipped === b.id) return '<button type="button" class="bd-btn ghost" data-unequip>Equipped</button>';
    return '<button type="button" class="bd-btn" data-equip="' + esc(b.id) + '">Equip</button>';
  }
  function grid(st) {
    $('bdGrid').innerHTML = st.bundles.map(function (b) {
      return '<article class="bd-card" data-open="' + esc(b.id) + '" style="' + vars(b) + '">'
        + '<div class="bd-art"><span class="bd-badge">' + esc(b.theme) + '</span>' + (b.owned ? '<span class="bd-owned">Owned</span>' : '') + B.avatar(b.id, 140) + '</div>'
        + '<div class="bd-body"><h2>' + esc(b.name) + '</h2><p>' + esc(b.tagline) + '</p>'
        + '<div class="bd-row"><span class="bd-price">' + (b.owned ? 'Owned' : price(b)) + '</span>'
        + '<button type="button" class="bd-btn ghost" data-preview="' + esc(b.id) + '">Preview</button>' + cta(b, st) + '</div></div></article>';
    }).join('');
  }
  var openId = null;
  function sheet(st) {
    var b = st.bundles.filter(function (x) { return x.id === openId; })[0];
    if (!b) return;
    $('bdSheet').innerHTML = '<div class="bd-art" style="' + vars(b) + '"><span class="bd-badge">' + esc(b.theme) + '</span>' + B.avatar(b.id, 180) + '</div>'
      + '<div class="bd-sheet-body" style="' + vars(b) + '"><h2 id="bdTitle">' + esc(b.name) + '</h2><p class="tag">' + esc(b.tagline) + '</p>'
      + '<ul class="bd-items">' + b.items.map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') + '<li>Yours for good, on the app and the website</li></ul>'
      + '<div class="bd-actions"><button type="button" class="bd-btn ghost" data-preview="' + esc(b.id) + '">Preview connection</button>'
      + '<button type="button" class="bd-btn ghost" data-music="' + esc(b.id) + '">Play music</button>' + cta(b, st) + '</div>'
      + '<p class="bd-note">' + (b.owned ? 'Equip it and everyone you connect with sees its effect.' : price(b) + ' one-time, in the TalkLive Android app. No subscription.') + '</p></div>';
  }
  function paint(st) { grid(st); if (openId) sheet(st); }
  var musicOn = null;
  function stopMusic() { if (musicOn) { B.music(null); musicOn = null; } }
  document.addEventListener('click', function (e) {
    var t;
    if ((t = e.target.closest('[data-preview]'))) { e.stopPropagation(); B.playConnect(t.dataset.preview, { subtitle: 'Preview' }); return; }
    if ((t = e.target.closest('[data-music]'))) {
      e.stopPropagation();
      var id = t.dataset.music;
      if (musicOn === id) { stopMusic(); t.textContent = 'Play music'; } else { B.music(id); musicOn = id; t.textContent = 'Stop music'; }
      return;
    }
    if ((t = e.target.closest('[data-equip]'))) { e.stopPropagation(); B.equip(t.dataset.equip); return; }
    if ((t = e.target.closest('[data-unequip]'))) { e.stopPropagation(); B.equip(null); return; }
    if (e.target.closest('[data-play-soon]')) return;
    if ((t = e.target.closest('[data-open]'))) { openId = t.dataset.open; sheet(B.state()); $('bdModal').hidden = false; return; }
    if (e.target.id === 'bdModal' || e.target.closest('.bd-x')) { $('bdModal').hidden = true; openId = null; stopMusic(); }
    if ((t = e.target.closest('[data-tab]'))) {
      document.querySelectorAll('[data-tab]').forEach(function (b) { b.setAttribute('aria-selected', String(b === t)); });
      $('bdShop').hidden = t.dataset.tab !== 'shop';
      $('bdMine').hidden = t.dataset.tab !== 'mine';
      if (t.dataset.tab === 'mine') B.mountCollection($('bdCollection'));
    }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('bdModal').hidden) { $('bdModal').hidden = true; openId = null; stopMusic(); } });
  B.onChange(paint);
  if (location.hash === '#mine') document.querySelector('[data-tab="mine"]').click();
  B.load().catch(function () { $('bdGrid').innerHTML = '<p>The bundles could not be loaded. Please try again.</p>'; });
}());
