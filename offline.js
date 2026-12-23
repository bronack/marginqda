// SPDX-License-Identifier: AGPL-3.0-only
// In the published marginQDA only (see tools/publish.js): keep marginQDA's files on this computer, and say when it works without internet.
(function () {
  'use strict';
  var p = document.getElementById('offline-note'), sw = navigator.serviceWorker;
  if (!p || !sw || !window.isSecureContext) return;
  function say(words) { p.textContent = words; p.hidden = false; }
  var NEW = 'A new version of marginQDA is ready. To use it, close every marginQDA tab and window, and open marginQDA again.';
  sw.register('sw.js', { updateViaCache: 'none' }).then(function (r) {
    function watch(w) { if (w) w.addEventListener('statechange', function () { if (w.state === 'installed' && r.active) say(NEW); }); }
    if (r.waiting && r.active) say(NEW);
    else sw.ready.then(function () {
      function ready() { if (!r.waiting && p.textContent !== NEW) say('marginQDA now also opens without internet. This is not a backup of your work. AI from a company, and downloading a model, still need internet.'); }
      if (sw.controller) ready(); else sw.addEventListener('controllerchange', ready, { once: true });
    });
    // A window can stay open for days, so ask for a new version now and then.
    var asked = Date.now();
    function ask() { if (document.hidden || Date.now() - asked < 3600000) return; asked = Date.now(); r.update().catch(function () {}); }
    document.addEventListener('visibilitychange', ask);
    setInterval(ask, 600000);
    watch(r.installing);
    r.addEventListener('updatefound', function () { watch(r.installing); });
  }).catch(function () {});   // marginQDA works as before, with internet
})();
