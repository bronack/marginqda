// SPDX-License-Identifier: AGPL-3.0-only
// The screen "Ask your data": a question, the answer with links to its passages, and the questions asked before.
// Everything shown here is read back from the AI log, so nothing has to be saved apart from it. The logic is in ask.js.
(function (root) {
  'use strict';
  var A = root.MarginAI, C = root.MarginCoding, G = root.MarginSuggest, K = root.MarginAsk;
  var LQ = '“', RQ = '”';
  var PAGE = 10;            // earlier questions drawn at a time
  var PASSAGES = 60;        // passages drawn at a time: more than an answer is made from, so every number leads somewhere

  // c: { el, busy(), store(), ai() (from ai-ui.js), go(hash), fieldError, fmtDate, isMedia(file),
  //      openPassage(project id, { fileId, start, end, text }, { ask, n }) opens the transcript at a passage }
  function create(c) {
    function $(id) { return document.getElementById(id); }
    var on = false, visit = 0, project = null, files = [], log = [], asked = [], open = null, drawn = PAGE;   // open: the question on screen
    var found = null, listed = 0;   // what K.show gave for it, and how many of its passages are drawn
    var job = null, fits = false, shown = '';
    var typed = {};   // project id -> { words, off: Set of transcripts not to read }: kept while the person sets up an AI

    function plural(n, one, many) { return n.toLocaleString() + ' ' + (n === 1 ? one : many); }
    function text(id, words) { $(id).textContent = words; }
    function hide(id, yes) { $(id).hidden = yes; }
    function client() { return c.ai().client; }
    function problem(words) { hide('qa-err', !words); text('qa-err', words ? 'Problem: ' + words : ''); }
    function address(id) { return '#project=' + encodeURIComponent(project.id) + '&ask=' + encodeURIComponent(id || 'new'); }
    function mine() { return typed[project.id] || (typed[project.id] = { words: '', off: new Set() }); }

    // ---------- opening and leaving ----------

    // id: a question asked before, or 'new'. n: the passage to go back to. Resolves to false if another screen was opened meanwhile.
    async function show(p, id, n) {
      var v = ++visit;
      on = true; project = p; open = null; drawn = PAGE;
      problem(''); text('qa-msg', ''); text('qa-b-msg', ''); $('qa-off').open = false;
      $('qa-q').value = mine().words;
      c.fieldError($('qa-q'), null);
      working(false);
      hide('qa-form', true); hide('qa-need', true); hide('qa-result', true); hide('qa-before', true); hide('qa-empty', true);
      var got = await Promise.all([c.store().listFiles(p.id), c.store().listAiLog(p.id), c.ai().where(p), client().settings()]);
      if (v !== visit) return false;
      files = got[0].filter(function (f) { return !c.isMedia(f); });
      setLog(got[1]);
      var bad = client().placeProblem();
      showWhere(got[2]);
      fits = !!got[3].choice && A.canDo(got[3].choice, 'ask');
      hide('qa-empty', files.length > 0);
      hide('qa-form', !!bad || !fits || !files.length);
      hide('qa-need', !!bad || fits || !files.length);
      drawFiles();
      drawBefore();
      if (id && id !== 'new') {
        var q = asked.find(function (x) { return x.id === id; });
        if (!q) { problem('That question could not be found. It may be in a different browser.'); return true; }
        if (!(await draw(q))) return false;
        if (n) { while (listed < n && listed < found.list.length) drawPassages(true); var li = $('qa-passages').querySelector('[data-n="' + n + '"]'); if (li) { li.focus(); li.scrollIntoView({ block: 'center' }); return 'placed'; } }
      }
      return true;
    }
    function setLog(entries) { log = entries; asked = K.questions(log); }
    function showWhere(words) { shown = words; text('qa-where', words); }
    // Gives back what to tell the person, or ''.
    function leave() {
      if (!on) return '';
      var was = job;
      visit++; on = false; job = null; found = null;
      if (was) was.control.abort();
      ['qa-r-h', 'qa-when', 'qa-note', 'qa-where', 'qa-msg', 'qa-err', 'qa-step', 'qa-b-msg'].forEach(function (id) { text(id, ''); });
      ['qa-lines', 'qa-passages', 'qa-list', 'qa-off-list', 'qa-files'].forEach(function (id) { text(id, ''); });
      $('qa-q').value = '';
      files = []; log = []; asked = []; open = null;
      return was ? 'The AI stopped, because you left the question. The passages it found so far are kept.' : '';
    }

    // ---------- the question ----------

    function drawFiles() {
      var box = $('qa-files'), off = mine().off;
      box.textContent = '';
      hide('qa-which', files.length < 2);
      files.forEach(function (f, i) {
        var row = c.el('div', { 'class': 'check' }), input = c.el('input', { type: 'checkbox', id: 'qa-f-' + i, 'data-file': f.id });
        input.checked = !off.has(f.id);
        input.addEventListener('change', function () { if (input.checked) off.delete(f.id); else off.add(f.id); });
        row.appendChild(input);
        row.appendChild(c.el('label', { 'for': 'qa-f-' + i }, f.name));
        box.appendChild(row);
      });
    }
    var clock = null;
    function working(yes) {
      clearInterval(clock); text('qa-time', '');
      if (yes) {   // so a long wait does not look frozen; it is not read out
        var from = Date.now();
        clock = setInterval(function () {
          if (!job) { clearInterval(clock); return; }
          var s = Math.round((Date.now() - from) / 1000), m = Math.floor(s / 60);
          text('qa-time', 'Working for ' + (m ? plural(m, 'minute', 'minutes') + ' and ' : '') + plural(s % 60, 'second', 'seconds') + '.');
        }, 1000);
      }
      hide('qa-work', !yes);
      hide('qa-go', yes);
      $('qa-q').disabled = yes;
      $('qa-which').disabled = yes;
      document.querySelectorAll('#qa-list button, #qa-off-list button').forEach(function (b) { b.disabled = yes; });
      $('qa-again').disabled = yes; $('qa-more').disabled = yes;
    }
    function ago(ms) { var s = ms / 1000; return s < 50 ? 'Less than a minute' : 'About ' + plural(Math.max(1, Math.round(s / 60)), 'minute', 'minutes'); }
    function progress(i, n, times, name) {
      if (n === 1) $('qa-bar').removeAttribute('value'); else $('qa-bar').value = Math.round(i / (n + 1) * 1000);   // one part: only that it is busy
      var each = times.length ? times.reduce(function (a, b) { return a + b; }, 0) / times.length : 0;
      text('qa-step', 'Reading ' + (n === 1 ? '' : 'part ' + (i + 1) + ' of ' + n + ', ') + 'in ' + LQ + name + RQ + '.' + (each ? ' ' + ago(each * (n - i + 1)) + ' left.' : ' The first answer can take a minute or two.'));
    }
    // Not worth going on for any other problem: every part would fail in the same way.
    function skips(e) { return e.code === 'refused' || e.code === 'cut' || e.code === 'empty'; }

    async function ask() {
      if (c.busy() || job || moving || !on) return;
      problem(''); text('qa-msg', ''); text('qa-b-msg', '');
      var words = K.cleanQuestion($('qa-q').value), picked = files.filter(function (f) { return !mine().off.has(f.id); });
      var wrong = !words ? 'Type a question first.' : Array.from(words).length > K.MAX_QUESTION ? 'That question is too long. Keep it under ' + K.MAX_QUESTION + ' letters.' : null;
      c.fieldError($('qa-q'), wrong);
      if (wrong) { $('qa-q').focus(); return; }
      if (!picked.length) { problem('Choose at least one transcript to read.'); $('qa-f-0').focus(); return; }
      var v = visit, p = project, j = job = { control: new AbortController(), from: Infinity, warned: false }, signal = j.control.signal;
      var ready = await c.ai().ready(p.id, null, 'ask').catch(function () { return false; });
      if (v !== visit || job !== j) return;
      if (!ready) { job = null; return; }
      hide('qa-result', true); open = null;
      working(true);
      $('qa-bar').value = 0;
      text('qa-step', 'Starting. The first answer can take a minute or two.');
      $('qa-stop').focus();
      j.from = Date.now();
      var id = 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10), error = null, lists = [], times = [], todo = [];
      var refused = false;   // did it refuse to write the answer?
      try {
        var plan = await client().plan(p.id, K.MAX_TOKENS, signal);
        // The line on screen says where the words go. If the AI was changed in another window since, say so before anything is sent.
        var place = await c.ai().where(await c.store().getProject(p.id) || p);
        if (v !== visit) return;
        if (place !== shown) { showWhere(place); throw A.fail('changed', 'The AI was changed in another window, so nothing was sent. Read where your words go now, above the question, and then choose Ask again.'); }
        if (!A.canDo(plan.provider, 'ask')) throw A.fail('setup', 'The built-in AI does not answer questions. Choose Ollama or your own key in AI settings.');
        var room = Math.min(G.PART, plan.room - A.tokens(K.READ) - 2 * A.tokens(words) - 100);
        if (room < G.SMALLEST) throw A.fail('long', 'This AI can hold too few words to read your transcripts. Choose another AI in AI settings.');
        for (var k = 0; k < picked.length; k++) {
          var full = await c.store().getFile(picked[k].id);
          if (v !== visit) return;
          if (!full) throw A.fail('changed', 'A transcript was removed in another window, so nothing was sent. Open this screen again.');
          G.parts(full.text, 0, full.text.length, room, A.tokens).forEach(function (r) { todo.push({ file: { id: full.id, name: full.name }, start: r.start, end: r.end, words: full.text.slice(r.start, r.end) }); });
        }
        if (!todo.length) throw A.fail('empty', 'Those transcripts have no words to read.');
        for (var i = 0; i < todo.length; i++) {
          if (signal.aborted) throw A.fail('stopped', '');
          var t = todo[i], from = Date.now(), answer = '';
          progress(i, todo.length, times, t.file.name);
          try {
            answer = (await client().ask({ projectId: p.id, purpose: 'Answer a question: read part ' + (i + 1) + ' of ' + todo.length, system: K.READ, prompt: K.prompt(words, t.words), signal: signal, plan: plan, think: false,
              from: { fileId: t.file.id, file: t.file.name, scope: 'file', start: t.start, end: t.end, ask: id, part: i + 1, parts: todo.length } })).text;
          } catch (e) {
            if (!skips(e)) throw e;
            answer = e.response || '';   // the log keeps what went wrong, and K.show counts it
          }
          if (v !== visit) return;
          var l = K.locate(t.words, 0, t.words.length, answer);
          lists.push(l.list.map(function (x) { return { fileId: t.file.id, file: t.file.name, start: t.start + x.start, end: t.start + x.end, text: x.text, why: x.why }; }));
          times.push(Date.now() - from);
        }
        var chosen = K.choose(lists, plan.room - A.tokens(K.WRITE) - A.tokens(words) - 100, A.tokens);
        if (chosen.used) {
          $('qa-bar').value = Math.round(todo.length / (todo.length + 1) * 1000);
          text('qa-step', 'Writing the answer from ' + plural(chosen.used, 'passage', 'passages') + '.');
          try {
            await client().ask({ projectId: p.id, purpose: 'Answer a question: write the answer from the passages', system: K.WRITE, prompt: K.answerPrompt(words, chosen.list.slice(0, chosen.used)), signal: signal, plan: plan, think: false,
              answer: { ask: id, cites: chosen.list, used: chosen.used } });
          } catch (e) { if (!skips(e)) throw e; if (e.code === 'refused') refused = true; }
        }
      } catch (e) { error = e && e.code ? e : A.fail('failed', 'Something went wrong. Try again.'); }
      if (v !== visit || job !== j) return;
      var entries = await c.store().listAiLog(p.id).catch(function () { return null; });
      if (v !== visit || job !== j) return;
      job = null;
      var here = document.activeElement === $('qa-stop') || document.activeElement === document.body;
      if (entries) setLog(entries);
      working(false);
      drawBefore();
      var stopped = signal.aborted || (error && error.code === 'stopped'), q = asked.find(function (x) { return x.id === id; });
      if (error && !stopped) problem(error.message + (error.message.indexOf('Test connection') !== -1 ? ' You find that button in AI settings, on the project screen.' : '') + (times.length ? ' The passages found before this are kept.' : ''));
      if (stopped) text('qa-msg', 'Stopped after ' + times.length + ' of ' + plural(todo.length || 1, 'part', 'parts') + '.');
      if (!q) { if (here) $('qa-go').focus(); return; }
      history.replaceState(null, '', root.location.pathname + root.location.search + address(id));   // so a reload shows it again
      if (!(await draw(q, refused))) return;
      if (!stopped && !error) { text('qa-msg', 'The AI is done.'); mine().words = ''; $('qa-q').value = ''; }
      if (here) $('qa-r-h').focus();
    }

    // ---------- the answer ----------

    // refused: known only right after asking: the AI would not write the answer.
    var drawing = 0;
    async function draw(q, refused) {
      var v = visit, at = ++drawing, ids = new Set(), texts = new Map();
      (q.answer ? q.answer.cites : []).concat(q.reads).forEach(function (x) { ids.add(x.fileId); });
      var got = await Promise.all(files.filter(function (f) { return ids.has(f.id); }).map(function (f) { return c.store().getFile(f.id); }));
      if (v !== visit || at !== drawing) return false;
      got.forEach(function (f) { if (f) texts.set(f.id, { name: f.name, text: f.text }); });
      var r = K.show(q, texts), notes = [], all = q.reads.length && r.read >= q.parts, unread = notRead(q);
      open = q; found = r; listed = 0;
      text('qa-r-h', titleOf(q));
      var e = q.answer || q.reads[0], ai = A.provider(e.provider);
      text('qa-when', 'Asked ' + c.fmtDate(q.created) + '. ' + (ai ? ai.name : e.provider) + ', ' + e.model + '. It read ' + (all ? 'all of ' : r.read + ' of ' + plural(q.parts, 'part', 'parts') + ' of ') + readFrom(q) + '.' + (unread.length ? ' You did not ask about ' + (unread.length > 3 ? plural(unread.length, 'other transcript', 'other transcripts') : C.joinNames(unread)) + '.' : ''));
      drawLines(r);
      if (!r.lines.length) {
        if (r.cleared) notes.push('The words of a removed transcript were cleared from this question' + (q.answer && q.answer.cleared ? ', and the written answer with them' : '') + '. You can ask it again.');
        else if (!r.list.length) notes.push(all && (r.unusable || r.missing) ? 'The AI found no passage that marginQDA can show.' : all ? 'The AI found nothing about this in ' + readFrom(q) + '. It can miss things, and other words for the same idea may find more.' : 'The AI did not read every part, and found nothing in the parts it read.');
        else notes.push((r.old ? 'The written answer is not shown, because it came from words that were corrected or removed since.' : refused ? 'The AI would not write an answer. Its safety rules stopped it.' : !q.answer || !K.hasAnswer(q) ? 'There is no written answer, because the AI did not finish.' : 'There is no written answer, because the AI did not write one that points to these passages.') + ' You can read the passages it found.');
      }
      if (r.old && r.lines.length) notes.push('marginQDA left out ' + plural(r.old, 'sentence', 'sentences') + ' of the answer, because the words behind ' + (r.old === 1 ? 'it' : 'them') + ' were corrected or removed since.');
      if (r.dropped) notes.push('marginQDA left out ' + plural(r.dropped, 'sentence', 'sentences') + ' of the answer, because a sentence did not point to a passage, or quoted words that are not in its passage.');
      if (r.used && r.used < r.list.length) notes.push('The answer was made from passages 1 to ' + r.used + '. The others did not fit.');
      if (r.missing) notes.push('marginQDA left out ' + plural(r.missing, 'passage', 'passages') + ', because it did not find the quoted words in your transcripts.');
      if (r.unusable) notes.push('The AI gave no answer that marginQDA can use about ' + r.unusable + ' of ' + plural(q.parts, 'part', 'parts') + ', so passages there may be missing. The AI log says what came back. You can ask again.');
      text('qa-note', notes.join(' '));
      hide('qa-check', !r.lines.length);
      drawPassages();
      hide('qa-result', false);
      return true;
    }
    // The transcripts that were in the project when this was asked, and that the person left out.
    function notRead(q) {
      var ids = new Set(q.reads.map(function (e) { return e.fileId; }));
      return files.filter(function (f) { return !ids.has(f.id) && f.added < q.created; }).map(function (f) { return LQ + f.name + RQ; });
    }
    function readFrom(q) {
      var names = new Map();
      q.reads.forEach(function (e) { var f = files.find(function (x) { return x.id === e.fileId; }); names.set(e.fileId, f ? LQ + f.name + RQ : 'a removed transcript'); });
      var list = Array.from(names.values());
      return list.length > 3 ? plural(list.length, 'transcript', 'transcripts') : C.joinNames(list);
    }
    function drawLines(r) {
      var box = $('qa-lines');
      box.textContent = '';
      hide('qa-lines', !r.lines.length);
      r.lines.forEach(function (line) {
        var p = c.el('p');
        line.forEach(function (sentence) { sentence.bits.forEach(function (bit, k) {
          var words = bit.words.trim();
          if (k === sentence.bits.length - 1 && '.!?。！？”"’»'.indexOf(words.slice(-1)) === -1) words += '.';   // it stood after the number
          p.appendChild(document.createTextNode(words + ' '));
          bit.cites.forEach(function (n) {
            var b = c.el('button', { type: 'button', 'class': 'cite', 'data-cite': n, 'aria-label': 'Show passage ' + n }, String(n));
            p.appendChild(b); p.appendChild(document.createTextNode(' '));
          });
        }); });
        box.appendChild(p);
      });
    }
    function drawPassages(more) {
      var list = $('qa-passages'), r = found, from = more ? listed : 0;
      if (!more) list.textContent = '';
      listed = Math.min(r.list.length, from + PASSAGES);
      hide('qa-p-more', listed >= r.list.length);
      hide('qa-p-h', !r.list.length);
      text('qa-p-h', 'Passages (' + r.list.length.toLocaleString() + ')');
      r.list.slice(from, listed).forEach(function (x, i) {
        var n = from + i + 1, li = c.el('li', { 'data-n': n, tabindex: '-1' });
        li.appendChild(c.el('p', { 'class': 'name' }, 'Passage ' + n + ', ' + x.file));
        if (x.gone) {
          li.appendChild(c.el('p', { 'class': 'hint' }, x.gone === 'file' ? 'This transcript is not in the project now, so its words are not shown.' : 'These words were corrected in the transcript after you asked, so the old ones are not shown.'));
        } else {
          li.appendChild(c.el('blockquote', {}, x.text));
          if (x.why) li.appendChild(c.el('p', { 'class': 'hint' }, 'What the AI says about it: ' + x.why));
          var b = c.el('button', { type: 'button', 'class': 'plain', 'aria-label': 'Go to this passage, number ' + n + ', in ' + x.file }, 'Go to this passage');
          b.addEventListener('click', function () { if (!c.busy() && !job) c.openPassage(project.id, { fileId: x.fileId, start: x.start, end: x.end, text: x.text }, { ask: open.id, n: n }); });
          li.appendChild(b);
        }
        list.appendChild(li);
      });
    }

    // ---------- the questions asked before ----------

    function titleOf(q) { return q.question && q.question !== '[removed]' ? q.question : 'A question whose words were cleared'; }
    function drawBefore(focusAt) {
      var list = $('qa-list');
      list.textContent = '';
      var all = asked.filter(function (q) { return q.reads.some(K.answered); }), shown = all.filter(function (q) { return !q.unlisted; }), off = all.filter(function (q) { return q.unlisted; });   // one stopped before the AI said anything is only in the log
      hide('qa-before', !all.length);
      drawOff(off);
      shown.slice(0, drawn).forEach(function (q) {
        var li = c.el('li'), b = c.el('button', { type: 'button', 'class': 'plain' }, titleOf(q));
        b.addEventListener('click', function () {
          if (c.busy() || job) return;
          if (root.location.hash === address(q.id)) { draw(q).then(function (ok) { if (ok) $('qa-r-h').focus(); }); return; }
          c.go(address(q.id));
        });
        li.appendChild(b);
        li.appendChild(c.el('span', { 'class': 'meta' }, c.fmtDate(q.created) + (K.hasAnswer(q) && !q.answer.cleared ? '' : ', no written answer')));
        var x = c.el('button', { type: 'button', 'class': 'plain', 'aria-label': 'Remove from this list: ' + titleOf(q) }, 'Remove from this list');
        x.addEventListener('click', function () { move(q, false); });
        li.appendChild(x);
        list.appendChild(li);
      });
      hide('qa-more', drawn >= shown.length);
      if (focusAt !== undefined && list.children[focusAt]) list.children[focusAt].querySelector('button').focus();
    }

    function drawOff(off) {
      var list = $('qa-off-list');
      list.textContent = '';
      hide('qa-off', !off.length);
      if (!off.length) $('qa-off').open = false;
      text('qa-off-sum', 'Questions you removed from this list (' + off.length.toLocaleString() + ')');
      off.forEach(function (q) {
        var li = c.el('li', {}, titleOf(q)), b = c.el('button', { type: 'button', 'class': 'plain', 'aria-label': 'Put back in the list: ' + titleOf(q) }, 'Put back in the list');
        b.addEventListener('click', function () { move(q, true); });
        li.appendChild(b);
        list.appendChild(li);
      });
    }
    var moving = false;
    // Takes a question out of the list, or puts it back.
    async function move(q, listed) {
      if (c.busy() || job || moving) return;
      var v = visit, p = project, r, entries;
      moving = true;
      problem(''); text('qa-msg', ''); text('qa-b-msg', '');
      if (!listed) drawing++;   // an answer that is still being opened does not come up any more
      try { r = await c.store().listQuestion(p.id, q.id, listed); entries = r.error ? null : await c.store().listAiLog(p.id); } catch (e) { r = { error: 'marginQDA could not show the change. Reload the page to see your list as it is now.' }; }
      moving = false;
      if (v !== visit) return;
      if (r.error) { text('qa-b-msg', 'Problem: ' + r.error); return; }
      setLog(entries);
      if (!listed && open && open.id === q.id) {   // its answer leaves the screen too, also after a reload
        open = null; found = null;
        hide('qa-result', true);
        history.replaceState(null, '', root.location.pathname + root.location.search + address('new'));
      }
      drawBefore();
      text('qa-b-msg', listed ? 'The question is back in your list.' : 'Removed from this list. Nothing was deleted: the AI log still has the question. To put it back, open ' + LQ + 'Questions you removed from this list' + RQ + ' below.');
      $('qa-b-h').focus();
    }

    // ---------- events ----------

    function click(id, fn) { $(id).addEventListener('click', function () { if (!c.busy()) fn(); }); }
    $('qa-form').addEventListener('submit', function (ev) { ev.preventDefault(); ask(); });
    $('qa-q').addEventListener('input', function () { if (project) mine().words = $('qa-q').value; c.fieldError($('qa-q'), null); });
    $('qa-q').addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); ask(); } });
    $('qa-stop').addEventListener('click', function () { if (job && Date.now() - job.from > 700) { text('qa-step', 'Stopping.'); job.control.abort(); } });
    click('qa-more', function () { var at = drawn; drawn += PAGE; drawBefore(at); });
    click('qa-again', function () { if (open && open.question && open.question !== '[removed]') { mine().words = $('qa-q').value = open.question; } if (!$('qa-form').hidden) $('qa-q').focus(); else $('qa-setup').focus(); });
    click('qa-p-more', function () { var at = listed; drawPassages(true); $('qa-passages').children[at].focus(); });
    click('qa-back', function () {
      if (job && !job.warned) { job.warned = true; text('qa-msg', 'The AI is still working. To stop it and leave, choose Back to project again.'); return; }
      c.go('#project=' + encodeURIComponent(project.id));
    });
    click('qa-setup', async function () {
      var v = visit;
      try {
        if (!(await c.ai().ready(project.id, null, 'ask')) || v !== visit) return;
        if ((await show(project, 'new')) && !$('qa-form').hidden) { text('qa-msg', 'AI is ready. You can ask a question now.'); $('qa-q').focus(); }
      } catch (e) { if (v === visit) problem('marginQDA could not read the AI settings. Reload the page, then try again.'); }
    });
    $('qa-lines').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-cite]'), li = b && $('qa-passages').querySelector('[data-n="' + b.getAttribute('data-cite') + '"]');
      if (li) { li.focus({ preventScroll: true }); li.scrollIntoView({ block: 'center' }); }
    });

    return { show: show, leave: leave };
  }

  root.MarginAskUI = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
