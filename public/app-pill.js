// TalkLive: the homepage's Google Play pill. Fetched by pwa.js only on an
// Android phone's homepage once the app is live.
'use strict';

// On an Android phone's home screen, the one-line "What's new" pill under
// the Talk and Chat buttons becomes the Play link once the app is public:
// returning web users are the app's first installs. Same element, same
// height, so nothing on the page moves, and no pop-up. Not inside the app's
// own WebView, and not once Chrome reports the app installed.
window.tlHomePlayPill = function (playHref) {
  var pill = document.querySelector('.tl-news-btn');
  var ua = navigator.userAgent || '';
  if (!pill || pill.getAttribute('data-play') || !/Android/i.test(ua) || /; wv\)/.test(ua)) return;
  var swap = function () {
    pill.setAttribute('data-play', '1');
    pill.setAttribute('data-play-medium', 'home_pill');
    pill.href = playHref('home_pill');
    pill.target = '_blank';
    pill.rel = 'noopener';
    var label = pill.querySelector('span');
    // Translated by i18n.js (key playPill); data-i18n re-translates it if
    // the page's language file lands after the swap.
    if (label) {
      label.setAttribute('data-i18n', 'playPill');
      label.textContent = typeof t === 'function' ? t('playPill') : 'TalkLive is on Google Play: get the app';
    }
    var icon = pill.querySelector('i.ti-news');
    if (icon) icon.outerHTML = '<svg width="16" height="17" viewBox="0 0 24 26" aria-hidden="true" focusable="false"><path fill="#00d7fe" d="M1.1.6C.8.9.6 1.4.6 2v22c0 .6.2 1.1.5 1.4l.1.1L13.5 13.2v-.3L1.2.5z"/><path fill="#ffce00" d="m17.6 17.3-4.1-4.1v-.3l4.1-4.1.1.1 4.9 2.8c1.4.8 1.4 2.1 0 2.9l-4.9 2.8z"/><path fill="#ff3a44" d="M17.7 17.3 13.5 13 1.1 25.4c.5.5 1.2.5 2.1.1l14.5-8.2"/><path fill="#00f076" d="M17.7 8.7 3.2.5C2.3 0 1.6.1 1.1.6L13.5 13z"/></svg>';
  };
  if (navigator.getInstalledRelatedApps) {
    navigator.getInstalledRelatedApps().then(function (apps) { if (!apps || !apps.length) swap(); }).catch(swap);
  } else swap();
};
