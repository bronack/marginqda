// SPDX-License-Identifier: AGPL-3.0-only
// The frame around the screens: the project panel on the left, the menus and tools on top, and the line at the bottom.
// It only leads to screens that app.js draws. Names and counts go in through textContent.
(function (root) {
  'use strict';
  // d: { store(), busy(), go(hash), project() }
  function create(d) {
    function $(id) { return document.getElementById(id); }
    var $bar = $('bar'), $msg = $('page-msg'), $back = $('backbar'), $foot = $('foot'), $quick = $('quick'), $menu = $('menu-btn'), html = document.documentElement;
    var MENU = { files: 'home', memo: 'home', export: 'export', reader: 'code', codes: 'code', words: 'code', search: 'explore', ask: 'explore', themes: 'explore', ailog: 'explore', ai: 'home' };
    var NAV = { files: 'nav-files', reader: 'nav-files', words: 'nav-files', search: 'nav-search', memo: 'nav-memo', export: 'nav-export', codes: 'nav-codes', ask: 'ai-project-ask', themes: 'ai-project-themes', ailog: 'ai-project-log', ai: 'ai-project-open' };
    var next = null, asked = 0, on = null;   // on: the project in the panel. next: what a tool leads to, for when its screen is there

    // How much of the window the bars take, so that nothing that scrolls into view ends up behind them.
    function measure() {
      function high(e) { return e.getClientRects().length && getComputedStyle(e).position === 'sticky' ? e.offsetHeight : 0; }
      html.style.setProperty('--tools', high($bar) + 'px');
      html.style.setProperty('--back', high($back) + 'px');
      html.style.setProperty('--bar', high($bar) + high($msg) + high($back) + 'px');
      html.style.setProperty('--foot', high($foot) + 'px');
      html.style.setProperty('--quick', high($quick) + 'px');
    }
    if (root.ResizeObserver) { var watch = new ResizeObserver(measure); watch.observe($bar); watch.observe($msg); watch.observe($back); watch.observe($foot); watch.observe($quick); }
    root.addEventListener('resize', measure);
    // In a narrow window the help and settings come after the start screen, so that the start screen itself is what people see first.
    var narrow = root.matchMedia('(max-width: 59.99rem)');
    function place() { $(narrow.matches ? 'col' : 'left').append($('left-foot')); }
    narrow.addEventListener('change', place); place();

    function pickMenu(name) {
      document.querySelectorAll('#menus button').forEach(function (b) {
        var on = b.getAttribute('data-menu') === name;
        b.setAttribute('aria-pressed', String(on));
        $('m-' + b.getAttribute('data-menu')).hidden = !on;
      });
    }
    function openMenu(yes) { $menu.setAttribute('aria-expanded', String(yes)); document.body.classList.toggle('menu', yes); }
    document.querySelectorAll('#menus button').forEach(function (b) { b.addEventListener('click', function () { pickMenu(b.getAttribute('data-menu')); }); });
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape' || !$('left').contains(ev.target) || $menu.getAttribute('aria-expanded') !== 'true') return;
      openMenu(false); $menu.focus();
    });
    $menu.addEventListener('click', function () { openMenu($menu.getAttribute('aria-expanded') !== 'true'); });

    function lead(rest) {
      var p = d.project(), to = p && '#project=' + encodeURIComponent(p.id) + (rest ? '&' + rest : '');
      if (!p) return;
      if (root.location.hash !== to) { d.go(to); return; }
      // It is on view already. Drawing it again could stop an AI at work, so only go to its heading.
      openMenu(false);
      var h = Array.from(document.querySelectorAll('#main h2[tabindex], #pmemo-h')).find(function (e) { return e.getClientRects().length; });
      h.focus(); h.scrollIntoView({ block: 'nearest' });
      if (next && $(next.id).getClientRects().length) arrived();   // not drawn yet: it follows when it is
    }
    document.querySelectorAll('#nav [data-go]').forEach(function (b) { b.addEventListener('click', function () { if (d.busy()) return; next = null; lead(b.getAttribute('data-go')); }); });

    // A tool: the screen it is on, and what gets the focus there. pick: also open the browser's own window for choosing a file.
    function reach(id, pick) {
      var e = $(id);
      e.focus();
      e.scrollIntoView({ block: 'nearest' });
      if (pick) try { e.click(); } catch (x) { /* the person can still choose the field, which has the focus */ }
    }
    [['t-files', '', 'file-in', true], ['t-text', '', 'file-in', true], ['t-media', '', 'media-in', true], ['t-codes', 'codes=1'], ['t-book', 'codes=1'], ['t-memo', 'view=memo'],
     ['t-save', 'view=export', 'save-project-h'], ['t-project', 'view=export', 'save-project-h'], ['t-word', 'view=export', 'export-open-h'], ['t-data', 'view=export', 'export-data-h'], ['t-web', 'view=export', 'export-web-h'],
     ['t-fix', 'words=1'], ['t-search', 'search=1'], ['t-ask', 'ask=new'], ['t-themes', 'themes=1'], ['t-log', 'ai=log']].forEach(function (t) {
      $(t[0]).addEventListener('click', function () {
        if (d.busy() || !d.project()) return;
        if (t[2] && $(t[2]).getClientRects().length) { openMenu(false); reach(t[2], t[3]); return; }
        next = t[2] ? { on: t[1] ? 'export' : 'files', id: t[2], go: function () { reach(t[2], t[3]); } } : null;
        lead(t[1]);
      });
    });

    function counts(n) {
      if (n.files !== undefined) $('n-files').textContent = n.files.toLocaleString();
      if (n.codes !== undefined) $('n-codes').textContent = n.codes.toLocaleString();
      if (n.log !== undefined) {
        $('ai-project-log').textContent = 'AI log (' + n.log.toLocaleString() + ')';
        $('ai-project-log').setAttribute('aria-label', 'AI log, ' + n.log.toLocaleString() + (n.log === 1 ? ' entry' : ' entries'));
      }
    }

    // which: the screen on view (see NAV). project: null on the start screen and in the AI settings opened from there.
    function show(which, project) {
      openMenu(false);
      if (next && next.on !== which) next = null;   // the person went somewhere else instead
      on = project;
      pickMenu(MENU[which] || 'home');
      document.querySelectorAll('#nav [aria-current]').forEach(function (b) { b.removeAttribute('aria-current'); });
      if (NAV[which]) $(NAV[which]).setAttribute('aria-current', 'page');
      document.body.classList.toggle('noproject', !project);
      $('nav-project').textContent = project ? project.name : '';
      measure();
      refresh();
    }
    function refresh() {
      var mine = ++asked, project = on;
      if (!project) {
        ['n-files', 'n-codes'].forEach(function (id) { $(id).textContent = ''; });
        $('ai-project-log').textContent = 'AI log';
        $('ai-project-log').removeAttribute('aria-label');
        return;
      }
      d.store().counts(project.id).then(function (n) { if (mine === asked) counts(n); }, function () { /* the lists themselves say what is wrong */ });
    }
    // The screen is drawn and has the focus: go on to what the tool asked for.
    function arrived() { var n = next; next = null; if (n) n.go(); }

    measure();
    return { show: show, refresh: refresh, counts: counts, arrived: arrived };
  }
  // The first line of the window that is not behind the bar on top.
  function top() { return parseFloat(document.documentElement.style.getPropertyValue('--bar')) || 0; }
  function bottom() { return root.innerHeight - (parseFloat(document.documentElement.style.getPropertyValue('--foot')) || 0) - (parseFloat(document.documentElement.style.getPropertyValue('--quick')) || 0); }
  root.MarginShell = { create: create, top: top, bottom: bottom };
})(typeof window !== 'undefined' ? window : globalThis);
