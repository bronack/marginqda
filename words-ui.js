// SPDX-License-Identifier: AGPL-3.0-only
// The screen "Fix a word": what was spelled wrong, the correct spelling, every match to look at, then all of them at once. The logic is in words.js.
(function (root) {
  'use strict';
  var C = root.MarginCoding, W = root.MarginWords;
  var LQ = '“', RQ = '”', PAGE = 50, UNDOS = 10;

  // c: { el, busy(), guarded(fn), store(), go(hash), fieldError, isMedia(file), temporary(), changed(file id), moved(file id, old text, edits, the memos just before) }
  function create(c) {
    function $(id) { return document.getElementById(id); }
    var visit = 0, project = null, files = [], matches = [], off = new Set(), drawn = 0, spelled = [], to = '';   // off: the matches that were unticked
    var typed = {}, undos = {};   // by project id. undos: a list of { rec, n, to, files, find }, the newest last, until the page is closed

    function plural(n, one, many) { return n.toLocaleString() + ' ' + (n === 1 ? one : many); }
    function text(id, words) { $(id).textContent = words; }
    function hide(id, yes) { $(id).hidden = yes; }
    function q(s) { return LQ + s + RQ; }
    function problem(words) { hide('fw-err', !words); text('fw-err', words ? 'Problem: ' + words : ''); }
    function mine() { return typed[project.id] || (typed[project.id] = { find: '', now: '', off: new Set() }); }
    function closePreview() { matches = []; off = new Set(); drawn = 0; hide('fw-result', true); text('fw-list', ''); text('fw-note', ''); }

    async function show(p) {
      var v = ++visit;
      project = p;
      problem(''); text('fw-msg', '');
      closePreview();
      hide('fw-form', true); hide('fw-empty', true);
      $('fw-find').value = mine().find; $('fw-now').value = mine().now;
      c.fieldError($('fw-find'), null); c.fieldError($('fw-now'), null);
      var got = await c.store().listFiles(p.id);
      if (v !== visit) return false;
      files = got.filter(function (f) { return !c.isMedia(f); });
      hide('fw-form', !files.length); hide('fw-empty', files.length > 0);
      drawFiles(); drawUndo();
      return true;
    }
    function leave() {
      visit++;
      closePreview();
      ['fw-files', 'fw-msg', 'fw-err', 'fw-undo-text'].forEach(function (id) { text(id, ''); });
      $('fw-find').value = ''; $('fw-now').value = '';
      files = []; spelled = []; to = '';
    }
    function drawFiles() {
      var box = $('fw-files'), no = mine().off;
      box.textContent = '';
      hide('fw-which', files.length < 2);
      files.forEach(function (f, i) {
        var row = c.el('div', { 'class': 'check' }), input = c.el('input', { type: 'checkbox', id: 'fw-f-' + i });
        input.checked = !no.has(f.id);
        input.addEventListener('change', function () { if (input.checked) no.delete(f.id); else no.add(f.id); stale(); });
        row.appendChild(input);
        row.appendChild(c.el('label', { 'for': 'fw-f-' + i }, f.name));
        box.appendChild(row);
      });
    }
    // The matches on screen no longer belong to what is typed.
    function stale() { if (!$('fw-result').hidden) { closePreview(); text('fw-msg', 'Choose Show the matches again to see the new ones.'); } }

    async function find() {
      problem(''); text('fw-msg', '');
      closePreview();
      var s = W.spellings($('fw-find').value), w = W.correct($('fw-now').value), picked = files.filter(function (f) { return !mine().off.has(f.id); }), v = visit;
      c.fieldError($('fw-find'), s.error || null); c.fieldError($('fw-now'), w.error || null);
      if (s.error || w.error) return s.error ? 'fw-find' : 'fw-now';
      if (!picked.length) { problem('Tick at least one transcript to look in.'); return 'fw-f-0'; }
      var look = W.finder(s.words, w.word), found = [];
      for (var i = 0; i < picked.length; i++) {
        var f = await c.store().getFile(picked[i].id);
        if (v !== visit) return;
        if (f) look(f.text).forEach(function (m) { var a = W.around(f.text, m); m.file = f; m.before = a.before; m.after = a.after; found.push(m); });
      }
      matches = found; spelled = s.words; to = w.word;
      var counts = spelled.map(function (x, k) { return matches.filter(function (m) { return m.word === k; }).length; });
      var none = spelled.filter(function (x, k) { return !counts[k]; }).map(q);
      if (!matches.length) {
        text('fw-msg', 'No matches. Nothing needs changing in ' + (picked.length === files.length ? 'your transcripts' : 'the transcripts you ticked') + '. marginQDA looks for whole words, spelled just as you typed them.');
        return 'fw-find';
      }
      matches.sort(function (a, b) { return a.word - b.word; });   // one spelling after the other, each in reading order: easier to check
      text('fw-r-h', plural(matches.length, 'match', 'matches'));
      text('fw-note', (spelled.length > 1 ? C.joinNames(spelled.map(function (x, k) { return counts[k] ? q(x) + ' ' + counts[k].toLocaleString() : null; }).filter(Boolean)) + '. ' : '') +
        (none.length ? 'Not found: ' + C.joinNames(none) + '. ' : '') + 'Nothing has changed yet. Untick a match to leave it as it is.' + (matches.length > PAGE ? ' Only the first ' + PAGE + ' are shown. All ' + matches.length.toLocaleString() + ' are ticked.' : ''));
      hide('fw-result', false);
      draw();
      return 'fw-r-h';
    }
    function draw() {
      var list = $('fw-list'), from = drawn;
      drawn = Math.min(matches.length, from + PAGE);
      matches.slice(from, drawn).forEach(function (m, k) {
        var i = from + k, li = c.el('li'), row = c.el('div', { 'class': 'check' }), input = c.el('input', { type: 'checkbox', id: 'fw-m-' + i, 'data-m': i, 'aria-describedby': 'fw-c-' + i + (files.length > 1 ? ' fw-n-' + i : '') });
        input.checked = !off.has(i);
        row.appendChild(input);
        row.appendChild(c.el('label', { 'for': 'fw-m-' + i }, 'Change ' + q(m.was) + ' to ' + q(m.now)));
        li.appendChild(row);
        var p = c.el('p', { id: 'fw-c-' + i });
        p.appendChild(document.createTextNode(m.before));
        p.appendChild(c.el('mark', {}, m.was));
        p.appendChild(document.createTextNode(m.after));
        li.appendChild(p);
        if (files.length > 1) li.appendChild(c.el('p', { 'class': 'hint', id: 'fw-n-' + i }, m.file.name));
        list.appendChild(li);
      });
      hide('fw-more', drawn >= matches.length);
      hide('fw-shown', drawn >= matches.length);
      text('fw-shown', 'Showing ' + drawn.toLocaleString() + ' of ' + matches.length.toLocaleString() + '. The others are ticked too, unless you untick them.');
      count();
    }
    function count() { var n = matches.length - off.size; text('fw-go', n ? 'Change ' + plural(n, 'match', 'matches') : 'Nothing is ticked'); $('fw-go').disabled = !n; }
    function tick(all) {
      off = new Set(all ? [] : matches.map(function (m, i) { return i; }));
      $('fw-list').querySelectorAll('input').forEach(function (x) { x.checked = all; });
      text('fw-shown', 'Showing ' + drawn.toLocaleString() + ' of ' + matches.length.toLocaleString() + '. The others are ' + (all ? 'ticked' : 'not ticked') + ' too.');
      text('fw-msg', all ? 'All matches are ticked.' : 'No match is ticked.');
      count();
    }

    async function change() {
      var v = visit, p = project, by = new Map(), n = matches.length - off.size, word = to;
      matches.forEach(function (m, i) {
        if (off.has(i)) return;
        if (!by.has(m.file.id)) by.set(m.file.id, { fileId: m.file.id, length: m.file.text.length, edits: [] });
        by.get(m.file.id).edits.push({ start: m.start, end: m.end, was: m.was, now: m.now });
      });
      by.forEach(function (x) { x.edits.sort(function (a, b) { return a.start - b.start; }); });
      problem('');
      var find = $('fw-find').value, r = await c.store().fixWords(p.id, Array.from(by.values()));
      if (!r.error) {
        undos[p.id] = (undos[p.id] || []).concat({ rec: r.undo, n: n, to: word, files: by.size, find: find }).slice(-UNDOS);
        r.undo.forEach(function (u) { c.moved(u.fileId, W.apply(u.after.text, null, [], [], u.back).text, by.get(u.fileId).edits, u.before.memos); c.changed(u.fileId); });
      }
      if (v !== visit) return;
      if (r.error) { closePreview(); problem(r.error); return 'fw-h'; }
      closePreview();
      mine().find = ''; mine().now = ''; $('fw-find').value = ''; $('fw-now').value = '';
      drawUndo();
      text('fw-msg', 'Changed ' + plural(n, 'match', 'matches') + ' to ' + q(word) + ' in ' + plural(by.size, 'transcript', 'transcripts') + '. Codes and memos are on the same words as before.' + (c.temporary() ? ' This is held on this page only, and will be lost when you close it.' : ''));
      return 'fw-undo-go';
    }
    function last(id) { var l = undos[id] || []; return l[l.length - 1]; }
    function drawUndo() {
      var u = last(project.id), more = u && undos[project.id].length - 1;
      hide('fw-undo', !u);
      text('fw-undo-text', u ? 'You changed ' + plural(u.n, 'match', 'matches') + ' to ' + q(u.to) + ' in ' + plural(u.files, 'transcript', 'transcripts') + '. You can undo this here, until you close or reload this page, or correct the words of these transcripts again.' + (more ? ' After that, you can undo the change before it.' : '') : '');
    }
    async function undo() {
      var v = visit, p = project, u = last(p.id);
      if (!u) return;
      problem(''); text('fw-msg', '');
      var r = await c.store().undoFixWords(u.rec);
      if (!r.error) u.rec.forEach(function (x, i) { c.moved(x.fileId, x.after.text, x.back, r.memos[i]); c.changed(x.fileId); });
      if (!r.error || r.over) undos[p.id] = (undos[p.id] || []).filter(function (x) { return x !== u; });
      if (v !== visit) return;
      closePreview();
      drawUndo();
      if (!r.error && !mine().find && !mine().now) { mine().find = $('fw-find').value = u.find; mine().now = $('fw-now').value = u.to; }   // to try it another way
      if (r.error) problem(r.error); else text('fw-msg', 'Undone. ' + plural(u.n, 'match is', 'matches are') + ' back as before.');
      return 'fw-h';
    }

    function click(id, fn) { $(id).addEventListener('click', function () { if (!c.busy()) fn(); }); }
    // Each of these gives the id of what gets the focus. Only afterwards: while marginQDA is busy, buttons cannot have it.
    async function work(fn) {
      var v = visit, id = await c.guarded(fn, function () { problem('That did not work. Reload the page, then try again.'); });
      if (v !== visit) return;
      count();
      if (id) $(id).focus();
      ['fw-msg', 'fw-err'].forEach(function (m) { if ($(m).textContent) $(m).scrollIntoView({ block: 'nearest' }); });
    }
    $('fw-form').addEventListener('submit', function (ev) { ev.preventDefault(); if (!c.busy()) work(find); });
    [['fw-find', 'find'], ['fw-now', 'now']].forEach(function (x) { $(x[0]).addEventListener('input', function () { if (project) mine()[x[1]] = $(x[0]).value; c.fieldError($(x[0]), null); stale(); }); });
    $('fw-list').addEventListener('change', function (ev) { var i = Number(ev.target.getAttribute('data-m')); if (ev.target.checked) off.delete(i); else off.add(i); count(); });
    click('fw-more', function () { var at = drawn; draw(); $('fw-m-' + at).focus(); });
    click('fw-all', function () { tick(true); });
    click('fw-none', function () { tick(false); });
    click('fw-go', function () { work(change); });
    click('fw-undo-go', function () { work(undo); });
    click('fw-back', function () { c.go('#project=' + encodeURIComponent(project.id)); });
    // A project is gone, or all of them: none of its words stay in this page.
    function forget(id) { if (id) { delete typed[id]; delete undos[id]; } else { typed = {}; undos = {}; } }
    return { show: show, leave: leave, forget: forget };
  }
  root.MarginWordsUI = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
