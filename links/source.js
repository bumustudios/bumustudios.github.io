// Names the profile a visitor came from in the Play links: /links/games/?s=fb -> utm_source=facebook.
// Without ?s (or with an unknown value) the links stay as written in the page. Nothing is stored or sent.
(function () {
  var names = { fb: 'facebook', yt: 'youtube', tt: 'tiktok', x: 'x', ig: 'instagram' };
  var key = (new URLSearchParams(location.search).get('s') || '').toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(names, key)) return;
  document.querySelectorAll('a[href^="https://play.google.com/store/apps/details"]').forEach(function (a) {
    a.href = a.href.replace(/utm_source%3D[^%&]*/, 'utm_source%3D' + names[key]);
  });
})();
