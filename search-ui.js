// SPDX-License-Identifier: AGPL-3.0-only
// The screen "Search": a word or a phrase, and every place it is in the transcripts of the project. The logic is in search.js.
// What was typed stays in this page only: never in the address, the title or storage.
(function (root) {
  'use strict';
  var F = root.MarginSearch;
  var PAGE = 50, SLOW = 300, BIG = 2000000;

  // Searching changes nothing, so it does not hold up the rest of marginQDA: a newer search takes the place of an older one.
  // c: { el, busy(), store(), go(hash), fieldError, isMedia(file), openPassage(projectId, passage) }
  function create(c) {
    function $(id) { return document.getElementById(id); }
    var run = 0, project = null, files = [];   // run: the number of the newest search. Anything older draws nothing and leaves the focus alone.
    var groups = [], total = 0, drawn = 0, at = { group: 0, n: 0 }, list = null, look = null, adding = false;   // groups: { id, name, places }: never the text
    var kept = {};   // by project id: { text: what is typed, asked: what was searched for, shown, chosen: the match that was opened }

    function plural(n, one, many) { return n.toLocaleString() + ' ' + (n === 1 ? one : many); }
    function text(id, words) { $(id).textContent = words; }
    function hide(id, yes) { $(id).hidden = yes; }
    function problem(words) { hide('sr-err', !words); text('sr-err', words ? 'Problem: ' + words : ''); }
    function failed() { problem('That did not work. Reload the page, then try again.'); }
    function mine() { return kept[project.id] || (kept[project.id] = { text: '', asked: '', shown: 0, chosen: -1 }); }
    function close() { groups = []; total = 0; drawn = 0; at = { group: 0, n: 0 }; list = null; adding = false; hide('sr-result', true); text('sr-list', ''); }

    // back: the person came back from a match. Gives 'placed' when the focus is on that match again.
    async function show(p, back) {
      var v = ++run;
      project = p;
      problem(''); text('sr-msg', ''); close();
      hide('sr-form', true); hide('sr-empty', true);
      $('sr-q').value = mine().text;
      c.fieldError($('sr-q'), null);
      var got = await c.store().listFiles(p.id);
      if (v !== run) return false;
      files = got.filter(function (f) { return !c.isMedia(f); });
      hide('sr-form', !files.length); hide('sr-empty', files.length > 0);
      var m = mine();
      if (!m.asked || !files.length) return true;
      // Searched again, not kept: the transcripts may have changed since.
      var chosen = m.chosen, any = await search(m.asked, v, m.shown);
      if (v !== run) return false;
      var hit = any && chosen >= 0 && $('sr-hit-' + chosen);
      if (!hit) return true;
      m.chosen = chosen;
      hit.setAttribute('aria-current', 'true');
      if (!back) return true;
      hit.focus({ preventScroll: true });
      hit.scrollIntoView({ block: 'center' });
      return 'placed';
    }
    function leave() {
      run++;
      close();
      ['sr-msg', 'sr-err'].forEach(function (id) { text(id, ''); });
      $('sr-q').value = '';
      files = [];
    }

    // Search number v, showing at least `want` matches. Gives true if there are matches. A newer search can start at any wait.
    async function search(asked, v, want) {
      var found = F.finder(asked), n = 0, slow = setTimeout(function () { if (v === run) text('sr-msg', 'Searching.'); }, SLOW);
      close();
      look = found;
      want = Math.max(want || 0, PAGE);
      try {
        for (var i = 0; i < files.length; i++) {
          var f = await c.store().getFile(files[i].id);
          if (v !== run) return false;
          if (!f) continue;
          if (f.text.length > BIG) {   // the page cannot draw while it looks through a very long transcript: say so first
            text('sr-msg', 'Searching.');
            await new Promise(function (ok) { setTimeout(ok, 30); });
            if (v !== run) return false;
          }
          var places = look.find(f.text);
          if (!places.length) continue;
          groups.push({ id: f.id, name: f.name, places: places });
          n += places.length / 2;
          if (drawn < want) draw(f.text, want);
        }
      } finally { clearTimeout(slow); }
      total = n;
      text('sr-msg', total ? '' : 'No matches in your transcripts. Try fewer letters or another spelling.');
      mine().asked = asked; mine().shown = drawn; mine().chosen = -1;
      if (!total) return false;
      text('sr-r-h', plural(total, 'match', 'matches') + ' in ' + plural(groups.length, 'transcript', 'transcripts'));
      hide('sr-result', false);
      counted();
      return true;
    }
    // Draws matches of the transcript it has come to, from its text, until `upto` are shown. Only the words around them are kept, on screen.
    function draw(words, upto) {
      var g = groups[at.group];
      while (drawn < upto && at.n < g.places.length) {
        if (!at.n) {
          var box = $('sr-list');
          box.appendChild(c.el('h4', { id: 'sr-g-' + at.group }, g.name + ': ' + plural(g.places.length / 2, 'match', 'matches')));
          list = box.appendChild(c.el('ul', { 'aria-labelledby': 'sr-g-' + at.group }));
        }
        var start = g.places[at.n], end = g.places[at.n + 1], a = F.around(words, start, end);
        var b = c.el('button', { type: 'button', 'class': 'plain', id: 'sr-hit-' + drawn, 'data-n': drawn, 'data-g': at.group, 'data-at': at.n });
        b.appendChild(document.createTextNode(a.before));
        b.appendChild(c.el('mark', {}, words.slice(start, end)));
        b.appendChild(document.createTextNode(a.after));
        list.appendChild(c.el('li')).appendChild(b);
        drawn++;
        at.n += 2;
      }
      if (at.n >= g.places.length) at = { group: at.group + 1, n: 0 };
    }
    function counted() {
      hide('sr-more', drawn >= total);
      hide('sr-shown', total <= PAGE);
      text('sr-shown', 'Showing ' + drawn.toLocaleString() + ' of ' + total.toLocaleString() + '.');
    }
    function same(a, b) { return a.length === b.length && a.every(function (x, i) { return x === b[i]; }); }
    // 50 more. Their transcripts are read again; if one has changed since the search, everything is searched again.
    async function more() {
      var v = run, first = drawn, upto = Math.min(total, drawn + PAGE);
      adding = true;
      problem('');
      try {
        while (drawn < upto) {
          var g = groups[at.group], f = await c.store().getFile(g.id);
          if (v !== run) return;
          if (!f || !same(look.find(f.text), g.places)) {
            var got = await c.store().listFiles(project.id);
            if (v !== run) return;
            files = got.filter(function (x) { return !c.isMedia(x); });
            var any = await search(mine().asked, v, upto);
            if (v !== run) return;
            if (!any) { $('sr-q').focus(); return; }   // every match is gone
            break;
          }
          draw(f.text, upto);
        }
        mine().shown = drawn;
        counted();
        ($('sr-hit-' + first) || $('sr-r-h')).focus();
      } catch (e) {
        if (v === run) failed();   // an older one has nothing to say over a newer one
      } finally {
        if (v === run) adding = false;
      }
    }

    async function ask() {
      var v = ++run, typed = $('sr-q').value, error = F.finder(typed).error;
      problem(''); text('sr-msg', ''); close();
      mine().asked = '';
      c.fieldError($('sr-q'), error || null);
      if (error) { $('sr-q').focus(); return; }
      try {
        var any = await search(typed, v);
        if (v !== run) return;
        $(any ? 'sr-r-h' : 'sr-q').focus();
        if (!any) $('sr-msg').scrollIntoView({ block: 'nearest' });
      } catch (e) {
        if (v === run) { text('sr-msg', ''); failed(); }
      }
    }
    $('sr-form').addEventListener('submit', function (ev) { ev.preventDefault(); if (!c.busy()) ask(); });
    // The matches on screen no longer belong to what is typed.
    $('sr-q').addEventListener('input', function () {
      if (!project) return;
      run++;
      mine().text = $('sr-q').value; mine().asked = '';
      c.fieldError($('sr-q'), null); problem(''); text('sr-msg', ''); close();
    });
    $('sr-more').addEventListener('click', function () { if (!c.busy() && !adding) more(); });
    $('sr-list').addEventListener('click', function (ev) {
      var b = ev.target.closest('button');
      if (!b || c.busy()) return;
      var g = groups[Number(b.getAttribute('data-g'))], n = Number(b.getAttribute('data-at'));
      mine().chosen = Number(b.getAttribute('data-n'));
      c.openPassage(project.id, { fileId: g.id, start: g.places[n], end: g.places[n + 1], text: b.querySelector('mark').textContent });
    });
    $('sr-back').addEventListener('click', function () { if (!c.busy()) c.go('#project=' + encodeURIComponent(project.id)); });
    // A project is gone, or all of them: none of its words stay in this page.
    function forget(id) { if (id) delete kept[id]; else kept = {}; }
    return { show: show, leave: leave, forget: forget };
  }
  root.MarginSearchUI = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
