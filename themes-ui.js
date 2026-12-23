// SPDX-License-Identifier: AGPL-3.0-only
// The screen "Find themes": the AI proposes themes from the person's codes and tagged passages, and the person keeps, changes or leaves out each one.
// Everything shown here is read back from the AI log. The logic is in themes.js.
(function (root) {
  'use strict';
  var A = root.MarginAI, C = root.MarginCoding, H = root.MarginThemes;
  var LQ = '“', RQ = '”';

  // c: { el, busy(), store(), ai() (from ai-ui.js), go(hash), fieldError, fmtDate, isMedia(file),
  //      openPassage(project id, { fileId, start, end, text }, key) opens the transcript at a passage; key comes back to show() }
  function create(c) {
    function $(id) { return document.getElementById(id); }
    var on = false, visit = 0, project = null, texts = new Map(), codes = [], codings = [], log = [], cards = [], before = [], request = null;
    var job = null, saving = false, shown = '', clock = null;
    var edits = new Map();   // key of a theme -> { name, about, picks: Map of code id to ticked or not }: what the person changed

    function plural(n, one, many) { return n.toLocaleString() + ' ' + (n === 1 ? one : many); }
    function text(id, words) { $(id).textContent = words; }
    function hide(id, yes) { $(id).hidden = yes; }
    function client() { return c.ai().client; }
    function problem(words) { hide('th-err', !words); text('th-err', words ? 'Problem: ' + words : ''); }
    function home() { return '#project=' + encodeURIComponent(project.id); }
    function keyOf(t) { return JSON.stringify([t.entry.id, t.code]); }

    // ---------- opening and leaving ----------

    // key: the theme to go back to, or nothing. Resolves to false if another screen was opened meanwhile, and to 'placed' when the focus is set.
    async function show(p, key) {
      var v = ++visit;
      on = true; project = p; saving = false;
      problem(''); text('th-msg', '');
      working(false);
      ['th-ask', 'th-need', 'th-result', 'th-empty', 'th-before'].forEach(function (id) { hide(id, true); });
      var got = await Promise.all([load(v), c.ai().where(p), client().settings()]);
      if (v !== visit || !got[0]) return false;
      showWhere(got[1]);
      var bad = client().placeProblem(), sent = plan(A.CLOUD_ROOM), few = sent.codes.length < H.FEWEST, fits = !!got[2].choice && A.canDo(got[2].choice, 'themes');
      hide('th-empty', !few);
      hide('th-ask', !!bad || !fits || few);
      hide('th-need', !!bad || fits || few);
      drawPlan(sent);
      draw();
      var i = key ? cards.findIndex(function (t) { return keyOf(t) === key; }) : -1;
      if (i >= 0) { focusCard(i); return 'placed'; }
      return true;
    }
    async function load(v) {
      var store = c.store(), id = project.id, got = await Promise.all([store.listFiles(id), store.listCodes(id), store.listCodings(id), store.listAiLog(id)]);
      var full = await Promise.all(got[0].filter(function (f) { return !c.isMedia(f); }).map(function (f) { return store.getFile(f.id); }));
      if (v !== visit) return false;
      texts = new Map(); full.forEach(function (f) { if (f) texts.set(f.id, { name: f.name, text: f.text }); });
      codes = got[1]; codings = got[2]; log = got[3];
      return true;
    }
    function plan(room) { return H.collect(texts, codes, codings, room, A.tokens); }
    function showWhere(words) { shown = words; text('th-where', words); }
    function names(list) { return list.length > 6 ? list.slice(0, 5).map(q).join(', ') + ' and ' + (list.length - 5) + ' more' : C.joinNames(list.map(q)); }
    function q(n) { return LQ + n + RQ; }
    function drawPlan(s) {
      var words = 'The AI will read ' + plural(s.codes.length, 'code', 'codes') + ' and ' + (s.cites.length < s.total ? s.cites.length.toLocaleString() + ' of their ' + plural(s.total, 'tagged passage', 'tagged passages') : plural(s.total, 'tagged passage', 'tagged passages')) + '.';
      if (s.left.length) words += ' These codes do not fit, so it will not read them: ' + names(s.left) + '.';
      if (s.bare.length) words += ' These codes have no tagged words in a transcript, so they are left out: ' + names(s.bare) + '.';
      text('th-plan', words);
    }
    // Gives back what to tell the person, or ''.
    function leave() {
      if (!on) return '';
      var was = job;
      visit++; on = false; job = null; saving = false;
      if (was) was.control.abort();
      clearInterval(clock);
      ['th-where', 'th-plan', 'th-msg', 'th-err', 'th-step', 'th-time', 'th-when', 'th-note', 'th-list', 'th-kept'].forEach(function (id) { text(id, ''); });
      texts = new Map(); codes = []; codings = []; log = []; cards = []; before = []; request = null;
      return was ? 'The AI stopped, because you left the themes.' : '';
    }

    // ---------- asking ----------

    function working(yes) {
      clearInterval(clock); text('th-time', '');
      if (yes) {   // so a long wait does not look frozen; it is not read out
        var from = Date.now();
        clock = setInterval(function () {
          var s = Math.round((Date.now() - from) / 1000), m = Math.floor(s / 60);
          text('th-time', 'Working for ' + (m ? plural(m, 'minute', 'minutes') + ' and ' : '') + plural(s % 60, 'second', 'seconds') + '.');
        }, 1000);
      }
      hide('th-work', !yes); hide('th-go', yes);
      document.querySelectorAll('#th-list button, #th-list input, #th-list textarea, #th-kept button').forEach(function (b) { b.disabled = yes; });
    }
    async function ask() {
      if (c.busy() || job || saving || !on) return;
      problem(''); text('th-msg', '');
      var v = visit, p = project, j = job = { control: new AbortController(), from: Infinity, warned: false }, signal = j.control.signal, error = null;
      var ready = await c.ai().ready(p.id, null, 'themes').catch(function () { return false; });
      if (v !== visit || job !== j) return;
      if (!ready) { job = null; return; }
      working(true);
      text('th-step', 'The AI is reading your codes and passages.');
      $('th-stop').focus();
      j.from = Date.now();
      try {
        var room = await client().plan(p.id, H.MAX_TOKENS, signal);
        if (!(await load(v))) return;   // as they are now: another window may have changed them
        // The line on screen says where the words go. If the AI was changed in another window since, say so before anything is sent.
        var place = await c.ai().where(await c.store().getProject(p.id) || p);
        if (v !== visit) return;
        if (place !== shown) { showWhere(place); throw A.fail('changed', 'The AI was changed in another window, so nothing was sent. Read where your words go now, at the top, and then choose the button again.'); }
        if (!A.canDo(room.provider, 'themes')) throw A.fail('setup', 'The built-in AI does not suggest themes. Choose Ollama or your own key in AI settings.');
        var s = plan(room.room - A.tokens(H.SYSTEM) - 200);
        drawPlan(s);
        if (s.codes.length < H.FEWEST) throw A.fail('few', 'There are not enough codes with tagged passages that this AI can read together.');
        await client().ask({ projectId: p.id, purpose: 'Suggest themes for the project', system: H.SYSTEM, prompt: H.prompt(s.codes, s.cites), signal: signal, plan: room, think: false, maxTokens: H.MAX_TOKENS,
          themes: { cites: s.cites, codes: s.codes } });
      } catch (e) { error = e && e.code ? e : A.fail('failed', 'Something went wrong. Try again.'); }
      if (v !== visit || job !== j) return;
      var ok = await load(v).catch(function () { return null; });
      if (v !== visit || job !== j) return;
      job = null;
      var here = document.activeElement === $('th-stop') || document.activeElement === document.body, stopped = signal.aborted || (error && error.code === 'stopped');
      working(false);
      if (ok) draw();
      if (stopped) text('th-msg', 'Stopped. No new themes were suggested.');
      else if (error) problem(error.message + (error.message.indexOf('Test connection') !== -1 ? ' You find that button in AI settings, on the project screen.' : ''));
      else { text('th-msg', 'The AI is done.'); if (here && !$('th-result').hidden) { $('th-r-h').focus(); return; } }
      if (here) $('th-go').focus();
    }

    // ---------- the themes ----------

    function draw() {
      request = H.newest(log);
      hide('th-result', !request);
      text('th-go', request ? 'Suggest themes again' : 'Suggest themes');
      hide('th-again', !request);
      cards = []; before = H.kept(log, codes, request);
      text('th-list', '');
      drawKept();
      if (!request) return;
      var r = H.show(request, texts, codes, codings, log), ai = A.provider(request.provider), notes = [], open = r.list.filter(function (t) { return !t.decision; }).length;
      cards = r.list;
      text('th-when', 'Suggested ' + c.fmtDate(request.created) + ' by ' + (ai ? ai.name : request.provider) + ', ' + request.model + '.');
      if (r.cleared) notes.push('The words of a removed transcript were cleared from these suggestions, so they are gone. You can ask again.');
      else if (r.unusable) notes.push('marginQDA could not use what the AI wrote. The AI log says what came back. You can ask again.');
      else if (!r.list.length && !r.dropped && !r.old) notes.push('The AI found no themes in these codes. More tagged passages may help.');
      if (r.dropped) notes.push('marginQDA left out ' + plural(r.dropped, 'theme', 'themes') + ', because the AI did not name two of your codes with a passage that shows it.');
      if (r.old) notes.push(plural(r.old, 'theme is', 'themes are') + ' not shown, because the passages, tags or codes behind ' + (r.old === 1 ? 'it' : 'them') + ' were changed or removed since.');
      if (r.list.length) notes.push(open ? plural(open, 'theme', 'themes') + ' to decide about.' : 'You decided about all of them.');
      text('th-note', notes.join(' '));
      r.list.forEach(function (t, i) { $('th-list').appendChild(card(t, i)); });
    }
    // Themes kept from earlier suggestions: they can still be undone.
    function drawKept() {
      text('th-kept', '');
      hide('th-before', !before.length);
      before.forEach(function (t, i) {
        var li = c.el('li', { 'data-k': i }), x = codeOf(t);
        li.appendChild(c.el('p', { 'class': 'name' }, x.name));
        li.appendChild(c.el('p', {}, below(x).length ? 'Codes under it: ' + C.joinNames(below(x)) + '.' : 'No codes are under it now.'));
        li.appendChild(c.el('button', { type: 'button', 'class': 'plain', 'aria-label': 'Undo keeping ' + x.name }, 'Undo'));
        $('th-kept').appendChild(li);
      });
    }
    function below(x) { return codes.filter(function (y) { return y.parentId === x.id; }).map(function (y) { return q(y.name); }); }
    function codeOf(t) { return codes.find(function (x) { return x.id === t.decision.theme; }) || null; }
    function edit(t) {
      var k = keyOf(t);
      if (!edits.has(k)) edits.set(k, { name: t.code, about: t.about, picks: new Map() });
      return edits.get(k);
    }
    // A code that already sits under another one stays there unless the person says so.
    function ticked(e, x) { return e.picks.has(x.id) ? e.picks.get(x.id) : !under(x); }
    function under(x) { return x.parentId == null ? null : codes.find(function (y) { return y.id === x.parentId; }) || null; }
    function card(t, i) {
      var li = c.el('li', { 'data-i': i }), d = t.decision, id = 'th-' + i, row = c.el('div', { 'class': 'row' });
      li.appendChild(c.el('p', { 'class': 'hint' }, 'Theme ' + (i + 1) + ' of ' + cards.length));
      li.appendChild(c.el('h4', { id: id + '-h', tabindex: '-1' }, d && H.isKept(d) ? (codeOf(t) || { name: d.code }).name : t.code));   // the name it has now
      function button(what, words, cls, label) {
        var b = c.el('button', Object.assign({ type: 'button', 'data-do': what }, cls ? { 'class': cls } : {}, label ? { 'aria-label': label } : {}), words);
        row.appendChild(b);
      }
      if (d) {
        var yes = H.isKept(d), is = yes && codeOf(t), n = is ? below(is) : [];
        li.appendChild(c.el('p', { id: id + '-d' }, yes ? 'You kept this theme. ' + (is ? 'It is a code now, with ' + (n.length ? C.joinNames(n) : 'no codes') + ' under it. To see it, open a transcript and look in the Codebook.' : 'Its code was removed since.') : 'You left this theme out.'));
        $id(li, id + '-h').setAttribute('aria-describedby', id + '-d');
        if (yes) button('undo', 'Undo', 'plain', 'Undo keeping ' + (is ? is.name : d.code)); else button('back', 'Decide again', 'plain', 'Decide again about ' + t.code);
        li.appendChild(row);
        if (t.about) li.appendChild(c.el('p', {}, 'What the AI wrote about it: ' + t.about));
        if (t.passages.length) passages(li, t);
        return li;
      }
      var e = edit(t), box = c.el('fieldset', { id: id + '-codes' });
      li.appendChild(c.el('p', {}, t.about || (t.quoted ? 'marginQDA left out what the AI wrote about this theme, because it quoted words that are not in the passages.' : 'The AI wrote nothing about this theme.')));
      box.appendChild(c.el('legend', {}, 'Codes to put under this theme'));
      t.codes.forEach(function (x, k) {
        var line = c.el('div', { 'class': 'check' }), input = c.el('input', { type: 'checkbox', id: id + '-c' + k, 'data-code': x.id }), p = under(x);
        input.checked = ticked(e, x);
        line.appendChild(input);
        line.appendChild(c.el('label', { 'for': id + '-c' + k }, x.name + (p ? ' (now under ' + q(p.name) + '; tick it to move it)' : '')));
        box.appendChild(line);
      });
      li.appendChild(box);
      var more = c.el('details', { id: id + '-more' });
      more.open = e.name !== t.code || e.about !== t.about;
      more.appendChild(c.el('summary', {}, 'Change the name or the description'));
      more.appendChild(c.el('label', { 'for': id + '-n' }, 'Name of the theme'));
      var name = c.el('input', { type: 'text', id: id + '-n', autocomplete: 'off' }); name.value = e.name; more.appendChild(name);
      more.appendChild(c.el('label', { 'for': id + '-a' }, 'Description'));
      var about = c.el('textarea', { id: id + '-a', rows: '3' }); about.value = e.about; more.appendChild(about);
      li.appendChild(more);
      passages(li, t);
      li.appendChild(c.el('p', { 'class': 'hint', id: id + '-what' }, 'If you keep it, marginQDA adds a code with this name and moves the ticked codes under it. Your tagged passages stay as they are.'));
      li.appendChild(c.el('p', { id: id + '-err', 'class': 'err', role: 'alert', hidden: '' }));
      button('keep', 'Keep this theme', '', 'Keep this theme: ' + t.code);
      button('drop', 'Leave it out', 'plain', 'Leave it out: ' + t.code);
      li.appendChild(row);
      return li;
    }
    function passages(li, t) {
      var from = new Set(t.passages.map(function (p) { return p.fileId; })), ul = c.el('ul', { 'class': 'th-ps' });
      li.appendChild(c.el('p', { 'class': 'name' }, 'Passages behind it, from ' + plural(from.size, 'transcript', 'transcripts')));
      t.passages.forEach(function (p, k) {
        var item = c.el('li');
        item.appendChild(c.el('p', { 'class': 'hint' }, p.file));
        item.appendChild(c.el('blockquote', {}, p.text));
        item.appendChild(c.el('button', { type: 'button', 'class': 'plain', 'data-go': k, 'aria-label': 'Go to this passage, ' + (k + 1) + ' of ' + t.passages.length + ' for ' + t.code + ', in ' + p.file }, 'Go to this passage'));
        ul.appendChild(item);
      });
      li.appendChild(ul);
    }
    function $id(li, id) { return li.querySelector('[id="' + id + '"]'); }
    function focusCard(i) { var h = $('th-' + i + '-h'); if (h) { h.focus({ preventScroll: true }); h.scrollIntoView({ block: 'center' }); } }

    // One decision at a time. do: gives the store's answer. After it the list is drawn from the log again.
    async function decide(i, what) {
      if (saving || job || c.busy()) return;
      var t = what === 'before' ? before[i] : cards[i], k = keyOf(t), e = edits.get(k), v = visit, id = project.id, store = c.store(), r;
      problem(''); text('th-msg', ''); if (what !== 'before') cardProblem(i, '');
      c.fieldError((what !== 'before' && $('th-' + i + '-n')) || document.createElement('input'), null);
      saving = true;
      try {
        r = what === 'keep' ? await store.acceptTheme(id, t, { name: e.name, about: e.about, codeIds: t.codes.filter(function (x) { return ticked(e, x); }).map(function (x) { return x.id; }) })
          : what === 'drop' ? await store.rejectTheme(id, t)
          : await store.undoTheme(id, t);
      } catch (x) { r = { error: 'The browser could not save this, so nothing was changed. Try again.' }; }
      saving = false;
      if (r.error && !r.stale) {
        if (v !== visit) return;
        if (what === 'before') { problem(r.error); return; }
        if (r.field === 'name' || r.field === 'about') { $('th-' + i + '-more').open = true; var f = $('th-' + i + (r.field === 'name' ? '-n' : '-a')); c.fieldError(f, r.error); f.focus(); } else {
          cardProblem(i, r.error);
          var box = r.field === 'codes' && $('th-' + i + '-codes').querySelector('input'); if (box) box.focus();
        }
        return;
      }
      if (!r.error && what === 'keep') e.picks.clear();
      if (v !== visit) return;
      if (!(await load(v).catch(function () { return null; }))) { if (v === visit) problem('marginQDA could not read the project again. Reload the page.'); return; }
      drawPlan(plan(A.CLOUD_ROOM));
      draw();
      if (r.error) problem(r.error);
      else text('th-msg', what === 'keep' ? 'Kept ' + q(r.code.name) + (r.made ? '' : ', a code you had') + ', with ' + plural(r.moved.length, 'code', 'codes') + ' under it.' : what === 'drop' ? 'Left out ' + q(t.code) + '.' :
        (what === 'before' ? 'Undone. Its codes are back where they were.' : 'You can decide about ' + q(t.code) + ' again.') + (r.kept ? ' The code ' + q(r.kept.name) + ' stays, because it was used or changed since.' : ''));
      var at = cards.findIndex(function (x) { return keyOf(x) === k; });
      if (at >= 0) focusCard(at); else (before.length && what === 'before' ? $('th-b-h') : $('th-result').hidden ? $('th-h') : $('th-r-h')).focus();
    }
    function cardProblem(i, words) { var p = $('th-' + i + '-err'); if (p) { p.hidden = !words; p.textContent = words ? 'Problem: ' + words : ''; } }

    // ---------- events ----------

    function click(id, fn) { $(id).addEventListener('click', function () { if (!c.busy()) fn(); }); }
    click('th-go', ask);
    $('th-stop').addEventListener('click', function () { if (job && Date.now() - job.from > 700) { text('th-step', 'Stopping.'); job.control.abort(); } });
    click('th-back', function () {
      if (job && !job.warned) { job.warned = true; text('th-msg', 'The AI is still working. To stop it and leave, choose Back to project again.'); return; }
      c.go(home());
    });
    click('th-setup', async function () {
      var v = visit;
      try {
        if (!(await c.ai().ready(project.id, null, 'themes')) || v !== visit) return;
        if ((await show(project)) && !$('th-ask').hidden) { text('th-msg', 'AI is ready. You can ask for themes now.'); $('th-go').focus(); }
      } catch (e) { if (v === visit) problem('marginQDA could not read the AI settings. Reload the page, then try again.'); }
    });
    $('th-list').addEventListener('click', function (ev) {
      var b = ev.target.closest('button'), li = b && b.closest('li[data-i]');
      if (!li || c.busy() || job || saving) return;
      var i = Number(li.dataset.i), p;
      if (b.dataset.do) decide(i, b.dataset.do);
      else if (b.dataset.go) { p = cards[i].passages[Number(b.dataset.go)]; c.openPassage(project.id, { fileId: p.fileId, start: p.start, end: p.end, text: p.text }, keyOf(cards[i])); }
    });
    $('th-kept').addEventListener('click', function (ev) { var li = ev.target.closest('button') && ev.target.closest('li[data-k]'); if (li) decide(Number(li.dataset.k), 'before'); });
    $('th-list').addEventListener('input', function (ev) {
      var li = ev.target.closest('li[data-i]'), e = li && edits.get(keyOf(cards[Number(li.dataset.i)])), x = ev.target;
      if (!e) return;
      if (x.dataset.code) { e.picks.set(x.dataset.code, x.checked); cardProblem(Number(li.dataset.i), ''); }
      else { if (x.tagName === 'TEXTAREA') e.about = x.value; else e.name = x.value; c.fieldError(x, null); }
    });

    return { show: show, leave: leave };
  }

  root.MarginThemesUI = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
