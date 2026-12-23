// SPDX-License-Identifier: AGPL-3.0-only
// A transcript made from a recording, in the reader: the player above the text, a time button beside each line,
// click a word to hear it, the line being played, and correcting a line. reader.js draws the words and the codes.
(function (root) {
  'use strict';
  var S = root.MarginSpeech;
  var M = root.MarginMedia;
  var MISSING = 'The recording for this transcript is not in this project, so there is nothing to play.';
  var LEFT_OUT = 'This project was saved without its recordings, so there is nothing to play. To hear this one, open the recording in the project and add its file.';

  // c: { el, fieldError, busy(), guarded, store(), getDraft, setDraft, dropDraft, draftKeys(), say(msg, kind),
  //      file(), paras(), text(), paraEls(), offsetAt(node, off), pick(), reload(), edited(fileId, undo, line),
  //      savedNote(), undo() }
  function create(c) {
    function $(id) { return document.getElementById(id); }
    var $text = $('text'), $view = $('media-view'), $audio = $('audio-player'), $video = $('video-player');
    var $options = $('tx-options'), $missing = $('tx-missing'), $tools = $('line-area'), $note = $('media-note');
    var $position = $('media-position');
    var $hear = $('tx-hear'), $follow = $('tx-follow'), $here = $('play-here'), $pause = $('play-pause'), $edit = $('edit-line');

    var on = false, player = null, url = null, lineMs = [];
    var now = -1;          // the line being played (or paused on)
    var touched = -1;      // the line last clicked or played: what "Edit this line" acts on
    var roving = 0;        // the one time button in the Tab order
    var editing = null;    // { i, form, area }
    var olds = Object.create(null);   // the words of a line as they were when its correction was begun
    var down = null;       // where the mouse went down, to tell a click from a drag
    var waiting = null;    // a click that plays unless a second one follows
    var SECOND_CLICK = 500;   // ms
    var saved = null;      // the "Line saved." note under a corrected line
    // The Edit button on the line last picked. It sits in the gap under the line, so nothing moves when it does.
    var $ledit = c.el('button', { type: 'button', 'class': 'plain ledit' }, 'Edit');

    function fileId() { return c.file().id; }
    function key(i) { return 'line:' + fileId() + ':' + i; }
    function label(ms) { return M.formatTime(Math.floor(ms / 1000)); }
    function lineText(i) { var p = c.paras()[i]; return c.text().slice(p.start, p.end); }
    function lineOf(off) {
      var paras = c.paras(), lo = 0, hi = paras.length - 1;
      while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (paras[mid].start <= off) lo = mid; else hi = mid - 1; }
      return lo;
    }
    function wrapper(i) { var p = c.paraEls()[i]; return p ? p.parentNode : null; }
    function timeEl(i) { var w = wrapper(i); return w ? w.firstChild : null; }

    // ---------- opening, drawing, leaving ----------

    function open(file, recording) {
      var words = recording && recording.missing ? LEFT_OUT : MISSING;
      if (recording && recording.missing) recording = null;
      on = true;
      lineMs = S.lineTimes(file.text, file.timing.marks);
      now = -1; touched = -1; roving = 0;
      $view.hidden = false;
      $view.parentNode.classList.add('linked');
      $note.hidden = true;
      $position.hidden = true;
      $tools.hidden = false;
      $('line-h').textContent = recording ? 'Hear and correct' : 'Correct the words';
      $('line-hint').hidden = !recording;
      $options.hidden = !recording;
      $missing.hidden = !!recording;
      $missing.textContent = recording ? '' : words;
      $here.hidden = $pause.hidden = !recording;
      if (recording) {
        player = recording.kind === 'video' ? $video : $audio;
        url = URL.createObjectURL(recording.blob);
        player.hidden = false;
        player.src = url;
        player.setAttribute('aria-label', (recording.kind === 'video' ? 'Video recording: ' : 'Audio recording: ') + recording.name);
      }
      showPause();
    }

    function leave() {
      var kept = '';
      if (on && editing && c.getDraft(key(editing.i)) !== undefined) kept = 'Your correction to a line is not saved yet. It is kept for now.';
      clearTimeout(waiting);
      clearSaved();
      $ledit.remove();
      on = false; player = null; lineMs = []; editing = null; down = null;
      if (url) { URL.revokeObjectURL(url); url = null; }   // reader.leave() has already emptied the player
      $view.parentNode.classList.remove('linked');
      $note.hidden = false;
      $position.hidden = false;
      $options.hidden = $missing.hidden = $tools.hidden = true;
      $missing.textContent = '';
      return kept;
    }

    // A line: its time, outside the paragraph so that offsets in the paragraph stay right, then the words.
    // The time is drawn by the style sheet, so it is never selected or copied with the words.
    function line(i, p) {
      var w = c.el('div', { 'class': 'line', 'data-i': String(i) });
      var t = c.el(player ? 'button' : 'span', player ? { type: 'button', 'class': 'ltime', tabindex: i === roving ? '0' : '-1' } : { 'class': 'ltime', 'aria-hidden': 'true' });
      setTime(t, i);
      w.appendChild(t);
      w.appendChild(p);
      return w;
    }
    function setTime(t, i) {
      var playing = i === now && player && !player.paused;
      t.setAttribute('data-t', label(lineMs[i]));
      t.classList.toggle('playing', !!playing);
      if (player) t.setAttribute('aria-label', (playing ? 'Pause, ' : 'Play from ') + label(lineMs[i]));
    }

    // All lines are on screen: put back a correction that was begun and not saved.
    function painted() {
      if (!on) return;
      if (editing && !editing.form.isConnected) editing = null;   // the text was drawn afresh
      if (saved && !saved.isConnected) saved = null;
      var start = 'line:' + fileId() + ':';
      var first = c.draftKeys().filter(function (k) { return k.indexOf(start) === 0; })[0];
      if (first && !editing) openEditor(Number(first.slice(start.length)), false);
    }

    // The words changed (a correction, its Undo, or another tab).
    function update() {
      if (!on) return;
      var file = c.file();
      lineMs = S.lineTimes(file.text, file.timing.marks);
      for (var i = 0; i < c.paraEls().length; i++) setTime(timeEl(i), i);
      if (editing) {
        if (olds[key(editing.i)] !== lineText(editing.i)) c.fieldError(editing.area, 'This line was changed somewhere else. Choose Cancel, then edit it again.');
      }
    }

    // ---------- playing ----------

    function play(ms, i) {
      if (!player) return;
      var p = player, src = p.src;
      touch(i);
      setRoving(i);
      p.currentTime = ms / 1000;
      mark(i);
      var played = p.play();
      if (played && played.catch) played.catch(function (e) {
        if (p.src !== src || (e && e.name === 'AbortError')) return;
        c.say('The browser could not play this recording. Try its playback controls, or add a different copy.', 'error');
      });
    }

    function mark(i) {
      var was = now;
      now = i;
      if (was !== i && was >= 0 && wrapper(was)) { wrapper(was).classList.remove('now'); setTime(timeEl(was), was); }
      var w = i >= 0 ? wrapper(i) : null;
      if (!w) return;
      w.classList.add('now');
      setTime(w.firstChild, i);
      if (was !== i && $follow.checked && player && !player.paused) {
        var r = w.getBoundingClientRect();
        if (r.top < root.MarginShell.top() || r.bottom > root.MarginShell.bottom()) w.scrollIntoView({ block: 'center' });
      }
    }

    function lineAt(ms) {
      var lo = 0, hi = lineMs.length - 1;
      while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (lineMs[mid] <= ms) lo = mid; else hi = mid - 1; }
      return lo;
    }

    function showPause() {
      var playing = player && !player.paused;
      $pause.textContent = playing ? 'Pause' : 'Play';
      $pause.setAttribute('aria-label', playing ? 'Pause the recording' : 'Play the recording');
    }

    [$audio, $video].forEach(function (p) {
      p.addEventListener('timeupdate', function () {
        if (!on || p !== player || (p.paused && now < 0 && !p.currentTime)) return;
        mark(lineAt(Math.round((p.currentTime || 0) * 1000) + 5));
      });
      ['play', 'pause'].forEach(function (type) {
        p.addEventListener(type, function () {
          if (!on || p !== player) return;
          showPause();
          if (now >= 0 && timeEl(now)) setTime(timeEl(now), now);
        });
      });
    });

    function touch(i) {
      touched = i;
      var w = wrapper(i);
      if (!w || (editing && editing.i === i)) { $ledit.remove(); return; }
      $ledit.setAttribute('aria-label', 'Edit the line at ' + label(lineMs[i]));
      if ($ledit.parentNode !== w) w.appendChild($ledit);
    }
    $ledit.addEventListener('click', function () { if (!c.busy()) openEditor(Number($ledit.parentNode.getAttribute('data-i')), true); });

    // ---------- saved ----------

    function clearSaved() { if (saved) saved.remove(); saved = null; }
    function showSaved(i) {
      clearSaved();
      var w = wrapper(i);
      if (!w) return null;
      saved = c.el('div', { 'class': 'saved', role: 'group', tabindex: '-1', 'aria-labelledby': 'saved-h saved-how' });
      saved.appendChild(c.el('p', { id: 'saved-h' }, c.savedNote()));
      saved.appendChild(c.el('p', { id: 'saved-how', 'class': 'hint' }, 'Undo is available until you leave this transcript.'));
      var b = c.el('button', { type: 'button', 'class': 'plain' }, 'Undo');
      b.addEventListener('click', function () { c.undo(); });
      saved.appendChild(b);
      w.appendChild(saved);
      saved.focus({ preventScroll: true });
      saved.scrollIntoView({ block: 'nearest' });
      return saved;
    }
    function focusLine(i) {
      var t = timeEl(i);
      if (player && t) { setRoving(i); t.focus({ preventScroll: true }); } else $edit.focus({ preventScroll: true });
    }

    function setRoving(i) {
      var old = timeEl(roving);
      if (old && player) old.tabIndex = -1;
      roving = i;
      var t = timeEl(i);
      if (t && player) t.tabIndex = 0;
    }

    function timeButton(ev) { var t = ev.target; return t.classList && t.classList.contains('ltime') && t.nodeName === 'BUTTON' ? t : null; }

    // The word under a click. Only a click on the words themselves counts, not on the space around them.
    function offsetClicked(ev) {
      var t = ev.target;
      if (!t.getAttribute || t.getAttribute('data-s') === null || !document.caretRangeFromPoint) return null;
      var r = document.caretRangeFromPoint(ev.clientX, ev.clientY);
      return r && t.contains(r.startContainer) ? c.offsetAt(r.startContainer, r.startOffset) : Number(t.getAttribute('data-s'));
    }

    // Any new press cancels the play that is waiting: it may be the second click of a double click.
    $text.addEventListener('pointerdown', function (ev) { clearTimeout(waiting); down = { x: ev.clientX, y: ev.clientY }; });
    $text.addEventListener('click', function (ev) {
      if (!on) return;
      var b = timeButton(ev);
      if (b) {
        var i = Number(b.parentNode.getAttribute('data-i'));
        if (i === now && player && !player.paused) player.pause();
        else play(lineMs[i], i);
        return;
      }
      clearTimeout(waiting);
      var off = offsetClicked(ev);
      if (off === null) return;
      var line = lineOf(off);
      touch(line);
      var sel = window.getSelection();
      var dragged = down && Math.abs(ev.clientX - down.x) + Math.abs(ev.clientY - down.y) > 4;
      // Coded and memo text opens its panel; it never plays.
      if (dragged || ev.shiftKey || ev.detail > 1 || (sel && !sel.isCollapsed) || !player || !$hear.checked || ev.target.closest('mark')) return;
      var ms = S.timeAt(c.file().timing.marks, off), id = fileId();
      if (ms === null) return;
      waiting = setTimeout(function () {
        var now_ = window.getSelection();
        if (on && fileId() === id && !(now_ && !now_.isCollapsed)) play(ms, line);
      }, SECOND_CLICK);
    });

    $text.addEventListener('keydown', function (ev) {
      var b = on && timeButton(ev);
      if (!b || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      var i = Number(b.parentNode.getAttribute('data-i')), last = lineMs.length - 1, to;
      if (ev.key === 'e' || ev.key === 'E') { ev.preventDefault(); if (!c.busy()) openEditor(i, true); return; }
      if (ev.key === 'ArrowDown') to = Math.min(last, i + 1);
      else if (ev.key === 'ArrowUp') to = Math.max(0, i - 1);
      else if (ev.key === 'Home') to = 0;
      else if (ev.key === 'End') to = last;
      else return;
      ev.preventDefault();
      setRoving(to);
      touch(to);
      timeEl(to).focus();
    });
    $text.addEventListener('focusin', function (ev) {
      var b = on && timeButton(ev);
      if (!b) return;
      var i = Number(b.parentNode.getAttribute('data-i'));
      setRoving(i);
      touch(i);
    });

    $here.addEventListener('click', function () {
      var pick = c.pick();
      if (!pick) { c.say('Pick a passage first. Drag across the text, or click the text and press the Up or Down arrow key.', 'error'); return; }
      var ms = S.timeAt(c.file().timing.marks, pick.start);
      if (ms !== null) play(ms, lineOf(pick.start));
    });
    $pause.addEventListener('click', function () {
      if (!player) return;
      if (!player.paused) { player.pause(); return; }
      var played = player.play();
      if (played && played.catch) played.catch(function () {});
    });

    // ---------- correcting the words ----------

    function closeEditor(focus) {
      if (!editing) return;
      var i = editing.i;
      editing.form.remove();
      editing = null;
      if (c.paraEls()[i]) c.paraEls()[i].hidden = false;
      if (touched === i) touch(i);
      var t = timeEl(i);
      if (focus) (player && t ? t : $edit).focus({ preventScroll: true });
    }

    function openEditor(i, focus) {
      var w = wrapper(i);
      if (!w) return;
      if (editing && editing.i === i) { editing.area.focus(); return; }
      closeEditor(false);
      clearSaved();
      $ledit.remove();
      var k = key(i);
      if (c.getDraft(k) === undefined) olds[k] = lineText(i);
      var form = c.el('form', { 'class': 'lineedit', novalidate: '' });
      var id = 'line-box';
      form.appendChild(c.el('label', { 'for': id }, 'Correct the words at ' + label(lineMs[i])));
      var area = c.el('textarea', { id: id, rows: '3', autocomplete: 'off', 'data-base-describedby': 'line-box-hint' });
      area.setAttribute('aria-describedby', 'line-box-hint');
      area.value = c.getDraft(k) === undefined ? olds[k] : c.getDraft(k);
      form.appendChild(area);
      form.appendChild(c.el('p', { id: 'line-box-hint', 'class': 'hint' }, 'Press Enter to save. Nothing changes until you save.'));
      var row = c.el('div', { 'class': 'row' });
      var save = c.el('button', { type: 'submit' }, 'Save line');
      var cancel = c.el('button', { type: 'button', 'class': 'plain' }, 'Cancel');
      row.appendChild(save);
      row.appendChild(cancel);
      form.appendChild(row);
      area.addEventListener('input', function () {
        if (area.value === olds[k]) c.dropDraft(k); else c.setDraft(k, area.value);
        c.fieldError(area, null);
        unask();
      });
      cancel.addEventListener('click', function () {
        if (c.busy()) return;
        c.dropDraft(k);
        closeEditor(true);
        c.say('Cancelled. The line was not changed.');
      });
      area.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); form.requestSubmit(); }
      });
      form.addEventListener('keydown', function (ev) {   // Escape closes, and keeps what was typed
        if (ev.key !== 'Escape' || c.busy()) return;
        ev.preventDefault();
        if (unask()) { area.focus(); return; }
        var kept = c.getDraft(k) !== undefined;
        closeEditor(true);
        c.say(kept ? 'Your correction is not saved yet. It is kept for now. Choose Edit this line to go on with it.' : 'Nothing was changed.');
      });
      form.addEventListener('submit', function (ev) { ev.preventDefault(); save_(i); });
      w.appendChild(form);
      w.firstChild.nextSibling.hidden = true;
      editing = { i: i, form: form, area: area };
      area.style.height = Math.max(area.scrollHeight + 4, 60) + 'px';
      if (focus) { area.focus(); form.scrollIntoView({ block: 'nearest' }); }
    }

    function unask() {
      var q = editing && editing.form.querySelector('.ask');
      if (q) q.remove();
      return !!q;
    }
    // The correction would leave a code or memo on other words: show which, and let the person decide.
    function ask(i, passages) {
      unask();
      var area = editing.area, box = c.el('div', { 'class': 'ask', role: 'group', tabindex: '-1', 'aria-labelledby': 'ask-h' });
      var coded = passages.some(function (p) { return p.what === 'code'; });
      box.appendChild(c.el('p', { id: 'ask-h' }, coded ? 'This line has coded words.' : 'This line has words with a memo.'));
      passages.forEach(function (p) {
        box.appendChild(c.el('p', {}, 'The ' + p.what + ' covers now: \u201C' + p.before + '\u201D'));
        box.appendChild(c.el('p', {}, 'After saving, the ' + p.what + ' will cover: \u201C' + p.after + '\u201D'));
      });
      box.appendChild(c.el('p', {}, 'Save anyway?'));
      var row = c.el('div', { 'class': 'row' });
      var yes = c.el('button', { type: 'button' }, 'Save anyway');
      var no = c.el('button', { type: 'button', 'class': 'plain' }, 'Go back');
      yes.addEventListener('click', function () { save_(i, passages); });
      no.addEventListener('click', function () { if (!c.busy()) { unask(); area.focus(); } });
      row.appendChild(yes);
      row.appendChild(no);
      box.appendChild(row);
      editing.form.appendChild(box);
      box.focus({ preventScroll: true });
      box.scrollIntoView({ block: 'nearest' });
    }

    function save_(i, okayed) {
      if (c.busy() || !editing) return;
      var k = key(i), area = editing.area, id = fileId(), start = c.paras()[i].start;
      // A memo typed on a passage, and not saved, is remembered by where the passage is. A correction can move it.
      var head = 'passage:' + id + ':';
      if (c.draftKeys().some(function (x) { return x.indexOf(head) === 0 && Number(x.slice(x.lastIndexOf(':') + 1)) > start; })) {
        c.fieldError(area, 'You have a memo on a passage that is not saved yet. Save that memo first, then save this line.');
        area.focus();
        return;
      }
      var value = area.value, old = olds[k];
      c.guarded(async function () {
        c.fieldError(area, null);
        unask();
        var r = await c.store().editLine(id, start, old, value, okayed);
        if (!on || fileId() !== id) return;
        if (r.error) {
          if (r.refused === 'changed' || r.refused === 'gone') await c.reload();
          if (editing) c.fieldError(editing.area, r.error);
          return 'bad';
        }
        if (r.confirm) { ask(i, r.passages); return 'ask'; }
        c.dropDraft(k);
        closeEditor(false);
        if (r.unchanged) { c.say('The line has not changed, so nothing was saved.'); return 'same'; }
        await c.reload();
        c.edited(id, r.undo, i);
        return 'saved';
      }, c.say).then(function (res) {
        if (res === 'bad' && editing) editing.area.focus();
        else if (res === 'same') focusLine(i);
        else if (res === 'saved') showSaved(i);
        else if (res === 'ask' && editing) { var q = editing.form.querySelector('.ask'); if (q) q.focus({ preventScroll: true }); }
      });
    }

    $edit.addEventListener('click', function () {
      if (c.busy()) return;
      var pick = c.pick();
      var i = pick ? lineOf(pick.start) : touched;
      if (i < 0) { c.say('Pick a line first. Click in it, or click the text and press the Up or Down arrow key. Then choose Edit this line.', 'error'); return; }
      openEditor(i, true);
    });

    return { open: open, leave: leave, line: line, painted: painted, update: update, clearSaved: clearSaved, focusLine: focusLine,
      isOpen: function () { return on; } };
  }

  root.MarginLinked = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
