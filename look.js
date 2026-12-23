// SPDX-License-Identifier: AGPL-3.0-only
// Light or dark. Light is what everyone gets, whatever the computer is set to. A person can choose Dark, or Match my computer.
// It runs before the page is drawn, so the page does not flash. The choice is kept in this browser; it says nothing about research.
(function () {
  'use strict';
  var KEY = 'margin-qda-look', LOOKS = ['light', 'dark', 'match'], system = window.matchMedia('(prefers-color-scheme: dark)'), look = read();

  function known(v) { return LOOKS.indexOf(v) < 0 ? 'light' : v; }
  function read() { try { return known(window.localStorage.getItem(KEY)); } catch (e) { return 'light'; } }
  function show() {
    document.documentElement.classList.toggle('dark', look === 'dark' || (look === 'match' && system.matches));
    var pick = document.getElementById('look-pick');
    if (pick) pick.value = look;
  }
  show();
  system.addEventListener('change', show);
  window.addEventListener('storage', function (ev) { if (ev.key === KEY || ev.key === null) { look = read(); show(); } });   // chosen in another tab
  document.addEventListener('DOMContentLoaded', function () {
    var pick = document.getElementById('look-pick');
    if (!pick) return;
    show();
    pick.addEventListener('change', function () {
      look = known(pick.value);
      try { window.localStorage.setItem(KEY, look); } catch (e) { /* it still works until the page is closed */ }
      show();
    });
  });
  // All data is being removed: this choice too.
  window.MarginLook = { forget: function () { window.localStorage.removeItem(KEY); look = 'light'; show(); } };
})();
