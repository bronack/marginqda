// SPDX-License-Identifier: AGPL-3.0-only
// AI suggestions in the reading view: ask for them, look at them one at a time beside the words, and accept, change or reject each.
// Nothing is coded until the person chooses it. The suggestions are read from the AI log each time, so leaving the page loses none.
(function (root) {
  'use strict';
  var C = root.MarginCoding;
  var A = root.MarginAI;
  var G = root.MarginSuggest;
  var LQ = '“', RQ = '”';

  // c: { el, busy(), guarded, store(), fieldError, temporary(), say(msg, kind), ai() (from ai-ui.js), project(), file(), text(), sents(), pick(),
  //      codes(), codings(), added(coding, code or null), removed(coding or null, id of a code that went or null), hint({ start, end } or null, scroll),
  //      undo(what, words) offers Undo for it, focusText() }
  function create(c) {
    function $(id) { return document.getElementById(id); }
    var on = false, visit = 0, log = [], look = null;   // look: finds quotes in the text on screen (see MarginSuggest.finder)
    var fits = false;              // an AI that can suggest codes is chosen
    var shown = '';                // the line that says which AI is used and where the words go
    var list = [], at = 0;         // the suggestions still to decide, and the one on screen
    var job = null;                // { control, id } while the AI works
    var turned = [];               // the suggestions rejected earlier
    var range = null;              // the passage in the change form

    function plural(n, one, many) { return n.toLocaleString() + ' ' + (n === 1 ? one : many); }
    function text(id, words) { $(id).textContent = words; }
    function hide(id, yes) { $(id).hidden = yes; }
    function client() { return c.ai().client; }
    function problem(words) { hide('sg-err', !words); text('sg-err', words ? 'Problem: ' + words : ''); }
    function same(a, b) { return !!a && !!b && a.about === b.about && a.code === b.code && a.quote === b.quote; }
    function changing() { return !$('sg-change').hidden; }

    // ---------- opening and leaving ----------

    async function open() {
      var mine = ++visit;
      on = true; log = []; look = null; list = []; at = 0;
      hide('sg-area', false); hide('sg-jump', false);
      problem(''); text('sg-msg', '');
      working(false);
      hide('sg-ask', true); hide('sg-need', true); hide('sg-sees', true);   // until the line above the buttons says which AI is used
      draw();
      var got = await Promise.all([c.store().listAiLog(c.project().id), c.ai().where(c.project()), usable()]);
      if (mine !== visit) return;
      log = got[0];
      var bad = client().placeProblem();
      showWhere(got[1]);
      fits = !!got[2];
      hide('sg-sees', !!bad || !fits);
      hide('sg-need', !!bad || fits);
      hide('sg-ask', !!bad || !fits);
      refresh();
    }
    function showWhere(words) {
      shown = words;
      text('sg-where', words);
    }
    // Is an AI chosen that can suggest codes? The built-in AI cannot.
    async function usable() { var s = await client().settings(); return !!s.choice && A.canDo(s.choice, 'codes'); }
    // Gives back what to tell the person, or ''.
    function leave() {
      var was = job;
      visit++; on = false;
      if (job) { job.control.abort(); job = null; }
      log = []; list = []; turned = []; look = null; range = null; shown = '';
      hide('sg-area', true); hide('sg-jump', true); hide('sg-return', true); hide('sg-again', true); hide('sg-card', true); hide('sg-change', true);
      ['sg-h2', 'sg-code', 'sg-quote', 'sg-why', 'sg-now', 'sg-msg', 'sg-err', 'sg-codes', 'sg-where', 'sg-live', 'sg-jump'].forEach(function (id) { text(id, ''); });
      $('sg-name').value = '';
      return was ? 'The AI stopped, because you left the transcript. The suggestions it had made are kept there.' : '';
    }

    // The words, the codes or the tags changed, or the log did: work out again what is still to decide.
    function refresh() {
      if (!on || !c.file()) return;
      var now = list[at], n;
      if (!look) look = G.finder(c.text());
      var found = G.pending(c.text(), c.file().id, log, c.codes(), c.codings(), look);
      list = found.list; turned = found.rejected;
      n = list.findIndex(function (s) { return same(s, now); });
      if (n >= 0) at = n; else { at = Math.min(at, Math.max(0, list.length - 1)); closeChange(); }
      draw();
    }
    function textChanged() { look = null; closeChange(); refresh(); }
    async function readLog() {
      var mine = visit, all = await c.store().listAiLog(c.project().id);
      if (mine !== visit) return false;
      log = all;
      refresh();
      return true;
    }

    // ---------- the suggestion on screen ----------

    function draw() {
      var s = list[at];
      hide('sg-card', !s);
      text('sg-jump', 'AI suggestions' + (s ? ' (' + list.length.toLocaleString() + ' waiting)' : ''));
      hide('sg-again', !turned.length);
      text('sg-again', 'Bring back ' + plural(turned.length, 'rejected suggestion', 'rejected suggestions'));
      if (!s) hide('sg-return', true);
      c.hint(s ? (changing() ? range : s) : null, false);
      if (!s) return;
      text('sg-h2', 'Suggestion ' + (at + 1).toLocaleString() + ' of ' + list.length.toLocaleString());
      text('sg-code', s.known ? s.known.name : s.code);
      text('sg-kind', s.known ? 'This code is in your codebook.' : 'This would be a new code.');
      text('sg-quote', LQ + C.shorten(c.text().slice(s.start, s.end), 600) + RQ);
      text('sg-why', s.why);
      hide('sg-move', list.length < 2);
      hide('sg-rest', list.length < 2);
      text('sg-rest', 'Reject all ' + list.length.toLocaleString() + ' that are left');
    }
    function focusCard() {
      if (!list.length) { $('sg-h').focus(); $('sg-h').scrollIntoView({ block: 'nearest' }); return; }
      c.hint(list[at], true);
      $('sg-h2').focus({ preventScroll: true });
      bring();
      setTimeout(bring, 80);   // the message above it is written a moment later, and moves it down
    }
    // Shows the suggestion with the message and the Undo button above it.
    function bring() {
      if (document.activeElement !== $('sg-h2')) return;
      var side = $('side'), top = $('coding-msg').textContent || !$('coding-undo').hidden ? $('coding-msg') : $('sg-h');
      if (side.scrollHeight > side.clientHeight + 1) side.scrollTop += top.getBoundingClientRect().top - side.getBoundingClientRect().top - 8;
      else top.scrollIntoView({ block: 'start' });
    }
    function step(by) {
      if (!list.length) return;
      closeChange();
      at = (at + by + list.length) % list.length;
      draw();   // focus stays on the button, so that it can be pressed again; the suggestion is read out
      text('sg-live', $('sg-h2').textContent + '. Code: ' + $('sg-code').textContent + '. ' + $('sg-quote').textContent + ' Why: ' + $('sg-why').textContent);
      c.hint(list[at], true);
    }

    // ---------- deciding ----------

    function quoted(words) { return LQ + C.shorten(words, 60) + RQ; }
    function kept() { return c.temporary() ? ' It will be lost when you close this page.' : ''; }
    // Runs one decision, then shows the next suggestion. fn(gone) resolves to a function that tells what was done, or to false.
    // gone(): has the person left the transcript meanwhile? Then nothing of it may come back on the page.
    function decide(fn) {
      var mine = visit;
      function gone() { return mine !== visit; }
      return c.guarded(async function () {
        problem('');
        var tell = await fn(gone);
        if (!tell || gone()) return 'stay';
        text('sg-msg', '');
        if (await readLog()) tell();
        return 'next';
      }, c.say).then(function (res) { if (res === 'next' && on) focusCard(); });
    }
    function accept(final) {
      var s = list[at];
      if (c.busy() || !s) return;
      var f = final || { name: s.known ? s.known.name : s.code, start: s.start, end: s.end };
      f.text = c.text().slice(f.start, f.end);
      return decide(async function (gone) {
        c.fieldError($('sg-name'), null);
        var r = await c.store().acceptSuggestion(c.project().id, c.file().id, s, f);
        if (gone()) return false;
        if (r.error) {
          if (r.field && final) { c.fieldError($('sg-name'), r.error); setTimeout(function () { $('sg-name').focus(); }, 0); } else await failed(r);
          return false;
        }
        closeChange();
        c.added(r.already ? null : r.coding, r.madeCode ? r.code : null);
        var words = (r.already ? 'This passage already has ' + r.code.name + '. ' : 'Tagged ' + quoted(f.text) + ' with ' + r.code.name + '.') + (r.madeCode ? ' ' + r.code.name + ' is now in your codebook.' : '');
        c.undo(r.undo, 'Tagged ' + quoted(f.text) + ' with ' + r.code.name + '.');
        return function () { c.say(words + ' You can choose Undo to take it back.' + kept() + last(), 'ok'); };
      });
    }
    async function failed(r) { if (r.stale) await readLog(); c.say(r.error, 'error'); }
    // Goes to the first suggestion in the list that is one of these.
    function showOneOf(those) {
      var n = list.findIndex(function (s) { return those.some(function (x) { return same(s, x); }); });
      if (n >= 0) { at = n; draw(); }
    }
    function last() { return list.length || job ? '' : ' That was the last suggestion.'; }
    function reject(all) {
      var those = all ? list.slice() : list.slice(at, at + 1);
      if (c.busy() || !those.length) return;
      return decide(async function (gone) {
        var r = await c.store().rejectSuggestions(c.project().id, c.file().id, those);
        if (gone()) return false;
        if (r.error) { await failed(r); return false; }
        var one = r.undo.list[0], n = r.undo.list.length;
        closeChange();
        var words = all ? 'Rejected ' + plural(n, 'suggestion', 'suggestions') + '.' : 'Rejected ' + (one.known ? one.known.name : one.code) + ' for ' + quoted(c.text().slice(one.start, one.end)) + '.';
        c.undo(r.undo, words);
        return function () { c.say(words + ' Nothing was tagged. You can choose Undo to bring ' + (n === 1 ? 'it' : 'them') + ' back.' + last(), 'ok'); };
      });
    }
    // Rejecting is never final: everything rejected in this transcript can come back.
    function bringBack() {
      var those = turned.slice();
      if (c.busy() || !those.length) return;
      return decide(async function (gone) {
        var r = await c.store().undoSuggestion(c.project().id, c.file().id, { list: those, entries: those.map(function (s) { return s.decision; }), codingId: null, codeId: null });
        if (gone()) return false;
        if (r.error) { await failed(r); return false; }
        c.undo(null);
        return function () { showOneOf(those); c.say('Brought back ' + plural(r.count, 'suggestion', 'suggestions') + ' to decide.', 'ok'); };
      });
    }
    // Called by the reader's Undo button, inside its own guard. Resolves to { error } or { message }.
    async function undo(u) {
      var mine = visit, r = await c.store().undoSuggestion(c.project().id, c.file().id, u);
      if (mine !== visit) return { message: '' };
      if (r.error) { if (r.stale) await readLog(); return r; }
      c.removed(r.coding, r.codeGone);
      await readLog();
      showOneOf(u.list);
      return { message: 'Undone. ' + (r.count === 1 ? 'The suggestion is' : 'The suggestions are') + ' back to decide.' };
    }

    // ---------- changing a suggestion before accepting it ----------

    function openChange() {
      var s = list[at];
      if (!s) return;
      range = { start: s.start, end: s.end };
      $('sg-name').value = s.known ? s.known.name : s.code;
      c.fieldError($('sg-name'), null);
      var box = $('sg-codes');
      box.textContent = '';
      box.appendChild(c.el('option', { value: '' }, 'Choose a code'));
      c.codes().forEach(function (k) { box.appendChild(c.el('option', { value: k.name }, k.name)); });
      box.value = s.known ? s.known.name : '';
      hide('sg-have', !c.codes().length);
      hide('sg-change', false); hide('sg-decide', true); hide('sg-quote', true);
      drawRange('');
      $('sg-name').focus();
    }
    function closeChange() {
      hide('sg-change', true); hide('sg-decide', false); hide('sg-quote', false);
      range = null;
    }
    function drawRange(note) {
      text('sg-now', note + LQ + C.shorten(c.text().slice(range.start, range.end), 600) + RQ);
      c.hint(range, true);
    }
    function move(edge, by) {
      var next = G.moveEdge(c.sents(), range, edge, by), stuck = next.start === range.start && next.end === range.end;
      range = next;
      drawRange(stuck ? 'The passage cannot go further that way. ' : '');
    }

    // ---------- asking ----------

    function working(yes) {
      hide('sg-ask', yes || !fits || !!client().placeProblem());
      hide('sg-work', !yes);
    }
    function ago(ms) {
      var s = ms / 1000;
      return s < 50 ? 'less than a minute' : 'about ' + plural(Math.max(1, Math.round(s / 60)), 'minute', 'minutes');
    }
    // Not worth going on: every other part would fail in the same way. A refusal or a broken answer is about one part only.
    function skips(e) { return e.code === 'refused' || e.code === 'cut' || e.code === 'empty'; }

    async function ask(passage, button) {
      if (c.busy() || job || !on) return;
      problem(''); text('sg-msg', '');
      var pick = passage ? c.pick() : { start: 0, end: c.text().length };
      if (!pick) { problem('Pick a passage first. Drag across the text, or click the text and press the Up or Down arrow key.'); c.focusText(); return; }
      pick = C.trimRange(c.text(), pick.start, pick.end);
      if (!pick) return;
      var mine = visit, project = c.project(), file = c.file(), words = c.text(), codes = c.codes().slice();
      var j = job = { control: new AbortController() };   // before anything is waited for, so that two clicks ask once
      var ready = await c.ai().ready(project.id, file.id, 'codes').catch(function () { return false; });
      if (mine !== visit || job !== j) return;
      if (!ready) { job = null; return; }
      working(true);
      $('sg-bar').value = 0;
      text('sg-step', 'Starting. The first answer can take a minute or two.');
      $('sg-stop').focus();
      var signal = j.control.signal, error = null, asked = [], skipped = { refused: 0, other: 0 }, todo = [], left = 0, times = [];
      try {
        var plan = await client().plan(project.id, G.MAX_TOKENS, signal);
        // The line on screen says where the words go. If the AI was changed in another window since, say so before anything is sent.
        var place = await c.ai().where(await c.store().getProject(project.id) || project);
        if (mine !== visit) return;
        if (place !== shown) { showWhere(place); throw A.fail('changed', 'The AI was changed in another window, so nothing was sent. Read where your words go now, under the buttons, and then choose the button again.'); }
        if (!A.canDo(plan.provider, 'codes')) throw A.fail('setup', 'The built-in AI does not suggest codes. Choose Ollama or your own key in AI settings.');
        var system = G.system(passage), room = plan.room - A.tokens(system) - 50;
        var book = G.codebook(codes, Math.max(0, Math.floor(room / 3)), A.tokens);
        left = book.left;
        room = Math.min(G.PART, room - A.tokens(book.text));
        if (room < G.SMALLEST) throw A.fail('long', 'This AI can hold too few words to suggest codes. Choose another AI in AI settings.');
        if (passage && A.tokens(words.slice(pick.start, pick.end)) > room) throw A.fail('long', 'That passage is too long to look at as one. Pick a shorter one, or choose Suggest codes for the whole transcript.');
        todo = passage ? [pick] : G.parts(words, pick.start, pick.end, room, A.tokens);
        for (var i = 0; i < todo.length; i++) {
          if (signal.aborted) throw A.fail('stopped', '');
          var now = await c.store().getFile(file.id);   // a name may have been taken out of the transcript since the start
          if (mine !== visit) return;
          if (!now || now.text !== words) throw A.fail('changed', now ? 'You corrected this transcript, so the AI stopped before it read more of the old words. Choose the button again to go on with the new ones.' : 'This transcript was removed, so nothing more was sent.');
          progress(i, todo.length, times);
          var t = Date.now(), p = todo[i];
          try {
            var r = await client().ask({ projectId: project.id, purpose: passage ? 'Suggest codes for a passage' : 'Suggest codes for a transcript' + (todo.length > 1 ? ', part ' + (i + 1) + ' of ' + todo.length : ''),
              system: system, prompt: G.prompt(book.text, words.slice(p.start, p.end)), signal: signal, plan: plan, think: false,
              from: { fileId: file.id, file: file.name, scope: passage ? 'passage' : 'file', start: p.start, end: p.end } });
            if (r.entry) asked.push(r.entry.id);
            if (!G.read(r.text, passage).length && !/\bNONE\b/i.test(r.text)) skipped.other++;
          } catch (e) {
            if (!skips(e)) throw e;
            if (e.code === 'refused') skipped.refused++; else if (G.read(e.response || '', passage).length < G.MOST) skipped.other++;
            if (e.entry) asked.push(e.entry.id);
          }
          times.push(Date.now() - t);
          if (mine !== visit) return;
          await readLog();
          if (mine !== visit) return;
        }
      } catch (e) { error = e && e.code ? e : A.fail('failed', 'Something went wrong. Try again.'); }
      if (mine !== visit || job !== j) return;
      job = null;
      var here = document.activeElement === $('sg-stop') || document.activeElement === document.body;
      working(false);
      finish(error, signal.aborted || (error && error.code === 'stopped'), { ids: asked, parts: todo.length, done: times.length, skipped: skipped, left: left, passage: passage });
      if (here) { if (list.length && !changing() && !(error && !asked.length)) focusCard(); else button.focus(); }
    }
    function progress(i, n, times) {
      $('sg-bar').value = Math.round(i / n * 1000);
      var each = times.length ? times.reduce(function (a, b) { return a + b; }, 0) / times.length : 0;
      text('sg-step', (n === 1 ? 'Reading.' : 'Reading part ' + (i + 1) + ' of ' + n + '.') + (each ? ' ' + ago(each * (n - i)).replace(/^./, function (x) { return x.toUpperCase(); }) + ' left.' : ' The first answer can take a minute or two.'));
    }
    // What came of it, in plain words. o: { ids, parts, done, skipped, left, passage }.
    function finish(error, stopped, o) {
      var ids = new Set(o.ids), out = [];
      var r = G.pending(c.text(), c.file().id, log, c.codes(), c.codings(), look, ids);
      r.list = r.list.filter(function (s) { return ids.has(s.about); });
      var chosen = Array.from(C.lastDecisions(log).values()).some(function (e) { return ids.has(e.about) && e.decision !== 'undone'; });
      if (error && !stopped) problem(error.message + (o.ids.length ? ' The suggestions made before this are kept.' : ''));
      if (stopped) out.push('Stopped after ' + o.done + ' of ' + plural(o.parts, 'part', 'parts') + '.');
      if (o.ids.length || !error) out.push(r.list.length ? 'The AI made ' + plural(r.list.length, 'suggestion', 'suggestions') + '. Decide about each one. Nothing is tagged until you accept it.' + (list.length > r.list.length ? ' With earlier ones, ' + list.length.toLocaleString() + ' are waiting.' : '') :
        stopped ? '' : chosen ? 'The AI is done. You have decided about every suggestion.' : 'The AI made no new suggestions.');
      if (r.missing) out.push('marginQDA left out ' + plural(r.missing, 'suggestion', 'suggestions') + ', because it did not find the quoted words in your transcript.');
      if (r.had) out.push('marginQDA left out ' + plural(r.had, 'suggestion', 'suggestions') + ' that you already have or already decided about.');
      if (o.skipped.refused) out.push('The AI would not answer for ' + plural(o.skipped.refused, 'part', 'parts') + '. Its safety rules stopped it.');
      if (o.skipped.other) out.push('The answer for ' + plural(o.skipped.other, 'part', 'parts') + ' could not be used, or only partly.');
      if (o.left) out.push('Your codebook is long, so the AI did not see ' + plural(o.left, 'code', 'codes') + ' of it.');
      text('sg-msg', out.filter(Boolean).join(' '));
    }

    // ---------- events ----------

    function click(id, fn) { $(id).addEventListener('click', function () { if (!c.busy()) fn(); }); }
    click('sg-setup', async function () {
      var mine = visit;
      try {
        if (!(await c.ai().ready(c.project().id, c.file().id, 'codes')) || mine !== visit) return;
        await open();   // it was set up in another window meanwhile: show the buttons
        if (!on || $('sg-ask').hidden) return;
        text('sg-msg', 'AI is ready. You can ask for suggestions now.');
        $('sg-file').focus();
      } catch (e) { if (mine === visit) problem('marginQDA could not read the AI settings. Reload the page, then try again.'); }
    });
    click('sg-passage', function () { ask(true, $('sg-passage')); });
    click('sg-file', function () { ask(false, $('sg-file')); });
    $('sg-stop').addEventListener('click', function () { if (job) { text('sg-step', 'Stopping.'); job.control.abort(); } });
    click('sg-accept', function () { accept(null); });
    click('sg-edit', openChange);
    click('sg-reject', function () { reject(false); });
    click('sg-rest', function () { reject(true); });
    click('sg-prev', function () { step(-1); });
    click('sg-next', function () { step(1); });
    click('sg-show', function () {
      if (!list[at]) return;
      c.hint(list[at], 'far');
      if (root.matchMedia('(min-width: 60rem)').matches) return;   // the suggestion is still beside the text
      hide('sg-return', false); $('sg-return').focus({ preventScroll: true });
    });
    click('sg-return', function () { hide('sg-return', true); focusCard(); });
    click('sg-jump', focusCard);
    click('sg-again', bringBack);
    click('sg-s-early', function () { move('start', -1); });
    click('sg-s-late', function () { move('start', 1); });
    click('sg-e-early', function () { move('end', -1); });
    click('sg-e-late', function () { move('end', 1); });
    $('sg-name').addEventListener('input', function () { c.fieldError($('sg-name'), null); $('sg-codes').value = ''; });
    $('sg-codes').addEventListener('change', function () { if ($('sg-codes').value) { $('sg-name').value = $('sg-codes').value; c.fieldError($('sg-name'), null); } });
    function cancelChange() { closeChange(); draw(); $('sg-edit').focus(); }
    click('sg-cancel', cancelChange);
    $('sg-change').addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && !c.busy()) { ev.preventDefault(); cancelChange(); } });
    $('sg-change').addEventListener('submit', function (ev) { ev.preventDefault(); if (range) accept({ name: $('sg-name').value, start: range.start, end: range.end }); });

    return { open: open, leave: leave, refresh: refresh, textChanged: textChanged, undo: undo, focus: focusCard };
  }

  root.MarginSuggestUI = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
