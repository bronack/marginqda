// SPDX-License-Identifier: AGPL-3.0-only
// The reading view with coding: pick a passage (mouse, touch or keyboard), tag it, see the marks, remove a tag.
// Everything a person typed or a transcript says goes into the page through textContent, never innerHTML.
// Offsets (start, end) always count characters in the stored transcript text. The drawn paragraphs keep an
// exact map back to it: every piece of text sits in an element with data-s = its start offset in the stored text.
(function (root) {
  'use strict';
  var C = root.MarginCoding;
  var B = root.MarginCodebook;
  var M = root.MarginMedia;
  var SEL = '__pick';         // the keyboard marker is drawn as one more item in the piece-splitting
  var HINT = '__hint';        // and so is the passage of the AI suggestion on screen
  var LQ = '“', RQ = '”';

  // d: { store(), temporary(), busy(), guarded(fn, failTo), fieldError(input, msg), el(tag, attrs, text) }
  function create(d) {
    function $(id) { return document.getElementById(id); }
    var $text = $('text'), $descs = $('coding-descs'), $tip = $('tip');
    var $mediaView = $('media-view'), $mediaBox = $('media-list'), $audio = $('audio-player'), $video = $('video-player');
    var $mediaList = $('media-codings'), $mediaEmpty = $('media-codings-empty'), $mediaPosition = $('media-position');
    var $timePick = $('time-pick'), $timeStart = $('time-start'), $timeEnd = $('time-end');
    var $pickHelp = $('pick-help'), $pickTools = $('pick-tools'), $markKey = $('mark-key');
    var $live = $('pick-live'), $tagBtn = $('tag-btn'), $msg = $('coding-msg');
    var $undo = $('coding-undo'), $undoText = $('coding-undo-text'), $undoBtn = $('coding-undo-btn');
    var WORDS = /[\p{L}\p{N}]/u;
    var $tag = $('tag-form'), $tagH = $('tag-h'), $tagQuote = $('tag-quote'), $tagList = $('tag-list');
    var $tagEmpty = $('tag-empty'), $tagNew = $('tag-new'), $tagNewBtn = $('tag-new-btn'), $tagMsg = $('tag-msg');
    var $tagErr = $('tag-err'), $tagCancel = $('tag-cancel');
    var $pass = $('passage-panel'), $passH = $('passage-h'), $passList = $('passage-list'), $passClose = $('passage-close');
    var $passMemos = $('passage-memos'), $passNoCodes = $('passage-nocodes'), $memoBtn = $('memo-btn');
    var $codePass = $('code-passages-panel'), $codePassH = $('code-passages-h'), $codePassSummary = $('code-passages-summary');
    var $codePassList = $('code-passages-list'), $codePassClose = $('code-passages-close');
    var $book = $('codebook'), $bookSum = $('codebook-sum'), $codeList = $('code-list'), $codeEmpty = $('code-empty');
    var $codeForm = $('code-form'), $codeName = $('code-name'), $codeMsg = $('code-msg');
    var $ce = $('code-edit-panel'), $ceH = $('code-edit-h'), $ceForm = $('code-edit-form'), $ceName = $('ce-name');
    var $ceDesc = $('ce-desc'), $ceEx = $('ce-ex'), $ceParent = $('ce-parent'), $ceClose = $('ce-close'), $ceMemoHolder = $('ce-memo');
    $ceDesc.maxLength = B.MAX.description; $ceEx.maxLength = B.MAX.example;
    var ceLimits = [d.watchLimit($ceDesc, B.MAX.description, 'description'), d.watchLimit($ceEx, B.MAX.example, 'example')];
    function resetCeLimits() { ceLimits.forEach(function (l) { l.reset(); }); }   // the store checks again
    var $quick = $('quick'), $quickName = $('quick-name'), $quickCodes = $('quick-codes'), $quickUndo = $('quick-undo'), $quickMsg = $('quick-msg');
    var $del = $('ce-del'), $delBox = $('ce-del-confirm'), $delH = $('ce-del-h'), $delText = $('ce-del-text'), $delYes = $('ce-del-yes'), $delNo = $('ce-del-no');
    var delShown = null;         // what the question on screen says will happen: the delete goes ahead only if that is still so
    var $merge = $('ce-merge'), $mergeNone = $('ce-merge-none'), $mergePick = $('ce-merge-pick'), $mergeInto = $('ce-merge-into');
    var $mergeBox = $('ce-merge-confirm'), $mergeH = $('ce-merge-h'), $mergeText = $('ce-merge-text');
    var mergeShown = null;       // the same for the merge question
    var ceCodeId = null, ceReturn = null, ceMemoBox = null;
    var ceOpened = null;         // the details as the form was filled: only what the person changed is sent

    // ----- state for the transcript on screen -----
    var project = null, file = null, text = '';
    var paras = [], paraEls = [], buckets = [], sents = null;
    var codes = [], codeById = {}, fileCodings = [], projectCodings = [], fileById = {}, byId = {}, counts = {};
    var pick = null;             // { start, end, mode: 'mouse' | 'kb', A, F, custom }
    var undo = null;             // the latest undo: { kind: 'tag' | 'remove', ... }
    var tagReturn = null, passReturn = null, passIds = [], passSpans = [];   // passSpans: the passages the panel shows ({ start, end }); passIds: the codings on them
    var fileMemos = [], memoByKey = {};   // the passage memos of this transcript, and the same by 'start:end'
    var codePassCodeId = null, codePassReturn = null;
    var pendingJump = null;      // { coding, codeId }: a jump asked for while the transcript was still drawing
    var tagPick = null;          // the passage the tagging panel was opened for: what Apply tags, whatever happens to the selection
    var hint = null;             // { start, end } of the AI suggestion on screen
    var clicked = null;          // where the person last clicked in the text: the next Up or Down picks that sentence
    var resume = null;           // sentences { lo, hi } of the last passage tagged or cleared: the next Down continues after it
    var pickMsgShown = false;    // the "Pick a passage first" message is showing
    var paintToken = 0, readoutTimer = null, msgTimer = null, codeMsgTimer = null;
    var mediaUrl = null;
    var stretch = null, stopTimer = null;   // the coded stretch being played, and the timer that ends it

    function isMedia() { return M.isMedia(file); }
    // What gets the focus on a recording: the player, or the note that stands in its place.
    function stage() { return file && file.missing ? $('media-gone-h') : player(); }
    function player() { return file && file.kind === 'video' ? $video : $audio; }
    function passageLabel(s, max) {
      return isMedia() ? M.rangeLabel(s.start, s.end) : C.shorten(text.slice(s.start, s.end), max || 160);
    }

    // Another window may have taken a code back: read the codes again so the panel and codebook drop it.
    async function refreshCodes() {
      var before = codes;
      codes = await d.store().listCodes(project.id);
      var still = {};
      codes.forEach(function (c) { still[c.id] = true; });
      var gone = before.filter(function (c) { return !still[c.id]; });   // removed in another window
      gone.forEach(function (c) { d.dropDraft('code:' + c.id); });
      indexCodes();
      // Its marks and counts go with it.
      if (gone.length) redraw(projectCodings.filter(function (c) { return still[c.codeId]; }), fileCodings.filter(function (c) { return still[c.codeId]; }), fileMemos);
      else renderCodebook();
    }

    // Draw the codebook, the marks and the open panels from these records.
    function redraw(all, mine, memos) {
      index(all);
      fileCodings = mine; fileMemos = memos; indexMemos();
      if (file) {
        rebuildBuckets();
        describeAll();
        for (var i = 0; i < paraEls.length; i++) if (paraEls[i]) renderPara(i);
      }
      renderCodebook();
      if (file) renderMediaCodings();
      if (!$pass.hidden) refreshPassagePanel();
    }

    var STALE = 'This page could not show the change. Reload the page.';
    // Read the codes and codings again, after a change that reaches all over the project. False if the reading failed.
    async function reread() {
      try { await readAgain(); return true; } catch (e) { return false; }
    }
    async function readAgain() {
      var f = file, pr = project, store = d.store();
      if (f && !isMedia()) {
        var now = await store.getFile(f.id);
        if (file === f && now && now.text !== text) await reload();   // its words were corrected in another window
        f = file;
      }
      var got = await Promise.all([store.listCodes(pr.id), store.listCodings(pr.id), store.listFiles(pr.id),
        f ? store.listFileCodings(f.id) : [], f ? store.listPassageMemos(f.id) : []]);
      if (file !== f || project !== pr) return;
      codes = got[0]; indexCodes();
      fileById = {};
      got[2].forEach(function (source) { fileById[source.id] = source; });
      if (f) fileById[f.id] = f;
      redraw(got[1], got[3], got[4]);
    }

    function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

    var pointerDown = false, pendingSync = false, strictKey = '';   // see the change handler on the time boxes
    var TIME_FORM = ' with a colon, such as 0:30 for 30 seconds or 1:30 for 1 minute 30 seconds.';

    function timeError(input, msg) {
      [$timeStart, $timeEnd].forEach(function (box) { d.fieldError(box, box === input ? msg : null); });
    }

    function timeKey() { return $timeStart.value + '|' + $timeEnd.value; }

    // Read the two boxes. strict: the person asked to tag or write a memo, so anything missing is a problem beside its box.
    // Otherwise only a time that cannot be right is a problem, because the person may still be filling the boxes in.
    function syncTimePick(strict, note) {
      if (!isMedia()) return null;
      pendingSync = false;
      var start = M.parseTime($timeStart.value), end = M.parseTime($timeEnd.value), length = M.lengthLabel(file.duration);
      var bad = null, msg = '', next = '';
      if (start === null && (strict || $timeStart.value.trim())) { bad = $timeStart; msg = 'Type the start time' + TIME_FORM; }
      else if (start !== null && start >= file.duration) { bad = $timeStart; msg = 'The start time is past the end. This recording is ' + length + ' long.'; }
      else if (end === null && (strict || $timeEnd.value.trim())) { bad = $timeEnd; msg = 'Type the end time' + TIME_FORM; }
      else if (end !== null && end > M.lastSecond(file.duration)) { bad = $timeEnd; msg = 'The end time is past the end. This recording is ' + length + ' long.'; }
      var range = !bad && start !== null && end !== null ? M.normalizeRange(start, end, file.duration) : null;
      if (!bad && !range && start !== null && end !== null) {
        next = 'The end time must be after the start time.';
        if (strict) { bad = $timeEnd; msg = next; }
      } else if (!bad && start !== null && end === null) next = 'Now set the end time.';
      else if (!bad && start === null && end !== null) next = 'Now set the start time.';
      timeError(bad, msg);
      strictKey = strict && bad ? timeKey() : '';
      pick = range ? { start: range.start, end: range.end, mode: 'time' } : null;
      resume = null;
      if (bad) note = 'Nothing picked yet. Check the ' + (bad === $timeStart ? 'start' : 'end') + ' time.';
      else if (next) note = (note ? note + ' ' : 'Nothing picked yet. ') + next;
      updateReadout(note);
      return pick;
    }

    function useCurrentTime(which) {
      if (!isMedia()) return;
      // Tenths of a second are as close as a person can pause.
      var p = player(), t = Math.min(M.normalizeRange(0, file.duration, file.duration).end, Math.round((p.currentTime || 0) * 10) / 10);
      (which === 'start' ? $timeStart : $timeEnd).value = M.formatTime(t);
      syncTimePick(false, (which === 'start' ? 'Start' : 'End') + ' set to ' + M.formatTime(t) + '.');
    }

    function renderMediaCodings() {
      if (!isMedia()) return;
      $mediaList.textContent = '';
      var spans = [], seen = {};
      fileCodings.concat(fileMemos).forEach(function (c) {
        var k = spanKey(c);
        if (!seen[k]) { seen[k] = true; spans.push({ start: c.start, end: c.end }); }
      });
      spans.sort(byPlace);
      $mediaEmpty.hidden = spans.length > 0;
      spans.forEach(function (s) {
        var same = fileCodings.filter(function (c) { return c.start === s.start && c.end === s.end; });
        var names = [];
        same.forEach(function (c) { var n = codeById[c.codeId]; if (n && names.indexOf(n.name) === -1) names.push(n.name); });
        var label = M.rangeLabel(s.start, s.end) + ' (' + M.durationLabel(s.start, s.end) + ')';
        var li = d.el('li', { 'class': 'media-coding' });
        li.appendChild(d.el('span', { 'class': 'name' }, label));
        li.appendChild(d.el('span', { 'class': 'meta' }, names.length ? 'Codes: ' + C.joinNames(names) : 'Memo, no codes'));
        var play = d.el('button', { type: 'button', id: 'play-' + same.concat(memoByKey[spanKey(s)] || []).map(function (c) { return c.id; }).join('-'),
          'aria-label': 'Play this stretch, ' + label }, 'Play this stretch');
        play.addEventListener('click', function () { playStretch(s); });
        var view = d.el('button', { type: 'button', 'class': 'plain', 'aria-label': 'View codes and memo for ' + label }, 'View codes and memo');
        view.addEventListener('click', function () { if (!d.busy()) openPassageSpans([s], s.start, false, view); });
        if (!file.missing) li.appendChild(play);
        li.appendChild(view);
        $mediaList.appendChild(li);
      });
      if (pick) updateReadout();   // it names the codes already on the stretch in the time boxes
    }

    function playStretch(s) {
      if (!isMedia()) return;
      var p = player(), f = file;
      clearTimeout(stopTimer);
      stretch = s;
      p.currentTime = s.start;
      p.scrollIntoView({ block: 'nearest' });   // the list can be far below the picture
      var played = p.play();
      if (played && played.catch) played.catch(function (e) {
        if (file !== f || (e && e.name === 'AbortError')) return;   // paused, or left the recording, before it began
        stretch = null;
        sayCoding('The browser could not play this recording. Try its playback controls, or add a different copy.', 'error');
      });
      sayCoding('Playing ' + M.rangeLabel(s.start, s.end) + '. It will pause at the end.');
    }

    function endStretch(p) {
      if (!stretch) return;
      var s = stretch;
      stretch = null;
      p.pause();
      sayCoding('Paused at ' + M.formatTime(s.end) + ', the end of the stretch.');
    }

    [$audio, $video].forEach(function (p) {
      p.addEventListener('timeupdate', function () {
        if (!isMedia() || p !== player()) return;
        $mediaPosition.textContent = 'Current time: ' + M.formatTime(Math.floor(p.currentTime || 0)) + ' of ' + M.lengthLabel(file.duration) + '.';
        clearTimeout(stopTimer);
        if (!stretch || p.paused) return;
        var left = (stretch.end - p.currentTime) / (p.playbackRate || 1);
        if (left <= 0) endStretch(p);
        // This event comes about four times a second. A timer covers the last part, so it does not run past the end.
        else if (left < 0.5) stopTimer = setTimeout(function () { if (stretch && !p.paused) endStretch(p); }, left * 1000);
      });
      p.addEventListener('seeking', function () {   // the person moved somewhere else: play on from there
        if (stretch && (p.currentTime < stretch.start - 0.1 || p.currentTime > stretch.end + 0.1)) { stretch = null; clearTimeout(stopTimer); }
      });
      p.addEventListener('pause', function () { if (p.paused) { stretch = null; clearTimeout(stopTimer); } });
    });
    $('time-start-now').addEventListener('click', function () { useCurrentTime('start'); });
    $('time-end-now').addEventListener('click', function () { useCurrentTime('end'); });
    // Leaving a box changes the lines above the Tag button. If that happened while the mouse was going down on the button,
    // the button would move away and the click would be lost. So wait until the mouse button is up again.
    document.addEventListener('pointerdown', function (ev) { pointerDown = ev.button === 0; }, true);
    document.addEventListener('keydown', function () { pointerDown = false; }, true);   // a press that ended outside the page
    window.addEventListener('blur', function () { pointerDown = false; if (pendingSync) syncTimePick(false); });
    ['pointerup', 'pointercancel'].forEach(function (type) {
      document.addEventListener(type, function () {
        pointerDown = false;
        if (pendingSync) setTimeout(function () { if (pendingSync) syncTimePick(false); }, 0);
      }, true);
    });
    [$timeStart, $timeEnd].forEach(function (input) {
      input.addEventListener('change', function () {
        if (!isMedia()) return;
        // Enter shows a problem, then moves to the box that needs a time. Leaving this box must not wipe that problem.
        if (strictKey && strictKey === timeKey() && ($timeStart.getAttribute('aria-invalid') || $timeEnd.getAttribute('aria-invalid'))) return;
        if (pointerDown) pendingSync = true; else syncTimePick(false);
      });
      input.addEventListener('input', function () { if (input.getAttribute('aria-invalid')) d.fieldError(input, null); });
      input.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); if (!d.busy()) openTag(input); }
      });
    });

    // ---------- messages near the action ----------

    // Can the person see it? The tools beside the text scroll by themselves on a wide screen.
    function onView(e) {
      var r = e.getBoundingClientRect(), side = $('side'), s = side.getBoundingClientRect();
      var own = getComputedStyle(side).overflowY === 'auto';
      return r.height > 0 && r.top >= Math.max(window.MarginShell.top(), own ? s.top : 0) - 1 && r.bottom <= Math.min(window.MarginShell.bottom(), own ? s.bottom : Infinity) + 1;
    }
    // When $msg is off the screen, the same words go in the bar for coding, or on top if there is no bar. Only to look at: a screen reader gets them from $msg.
    function sayNear(msg, kind) {
      var bar = $quick.getClientRects().length > 0, seen = !msg || onView($msg);
      $quickMsg.className = kind || '';
      $quickMsg.textContent = seen || !bar ? '' : msg;
      d.mirror(seen || bar ? '' : msg, kind);
    }
    document.addEventListener('click', function () { $quickMsg.textContent = ''; }, true);   // the next thing the person does
    function sayCoding(msg, kind) {
      sayNear('');
      clearTimeout(codeMsgTimer); $codeMsg.textContent = '';   // the "Code added" line goes with the next action
      clearTimeout(msgTimer);   // a newer message replaces one that is still waiting
      $msg.className = kind || '';
      $msg.textContent = '';
      msgTimer = setTimeout(function () { $msg.textContent = (kind === 'error' ? 'Problem: ' : '') + msg; sayNear($msg.textContent, kind); }, 50);
    }
    function sayCode(msg) {
      clearTimeout(codeMsgTimer);
      $codeMsg.textContent = '';
      codeMsgTimer = setTimeout(function () { $codeMsg.textContent = msg; }, 50);
    }
    var KEEP_NOTE = ' It will be lost when you close this page.';
    // "saved" is only ever said when it is true. Held in memory, the change is described as a change on this page.
    function savedMsg(what, verb) { return d.temporary() ? what + ' ' + (verb || 'changed') + ' on this page only.' + KEEP_NOTE : what + ' ' + (verb === 'cleared' ? 'cleared' : 'saved') + '.'; }

    // ---------- offset map: browser position <-> stored text ----------

    function domToOffset(node, off) {
      if (node === $text) {
        if (off >= paraEls.length) return paraEls.length < paras.length ? paras[paraEls.length].start : text.length;
        return paras[off].start;
      }
      if (node.nodeType === 3 && node.parentNode.dataset.s !== undefined) return Number(node.parentNode.dataset.s) + off;
      if (node.nodeName === 'P') {
        var ch = node.childNodes[off];
        return ch ? Number(ch.dataset.s) : paras[Number(node.dataset.i)].end;
      }
      if (node.nodeType === 1 && node.dataset.s !== undefined) return Number(node.dataset.s) + (off > 0 ? node.textContent.length : 0);
      // A linked transcript also has, around each paragraph: its line, the time before it, and boxes after it.
      var line = (node.nodeType === 1 ? node : node.parentNode).closest('.line');
      var at = paras[Number(line.dataset.i)], words = line.querySelector('p');
      var after = node === line ? off > 1 : !!(words.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING);
      return after ? at.end : at.start;
    }

    // The mouse or touch selection as { start, end } in the stored text, spaces trimmed. Null if none.
    function readSelection() {
      var sel = window.getSelection();
      if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
      if (document.activeElement && document.activeElement.nodeName === 'TEXTAREA') return null;   // typing a correction
      var r = sel.getRangeAt(0);
      var sIn = $text.contains(r.startContainer), eIn = $text.contains(r.endContainer);
      var s, e;
      if (sIn && eIn) {
        s = domToOffset(r.startContainer, r.startOffset);
        e = domToOffset(r.endContainer, r.endOffset);
      } else {   // the drag ran past the text, or Select All: keep the part inside
        var all = document.createRange();
        all.selectNodeContents($text);
        s = sIn ? domToOffset(r.startContainer, r.startOffset) : (r.compareBoundaryPoints(Range.START_TO_START, all) <= 0 ? 0 : -1);
        e = eIn ? domToOffset(r.endContainer, r.endOffset) : (r.compareBoundaryPoints(Range.END_TO_END, all) >= 0 ? text.length : -1);
        if (s < 0 || e < 0) return null;
      }
      var t = C.trimRange(text, s, e);
      return t ? C.snapToWords(text, t.start, t.end) : null;   // a drag that cuts a word takes the whole word
    }

    // ---------- drawing ----------

    function spanKey(s) { return s.start + ':' + s.end; }
    function draftKey(s) { return 'passage:' + file.id + ':' + s.start + ':' + s.end; }
    function indexMemos() { memoByKey = {}; fileMemos.forEach(function (m) { memoByKey[spanKey(m)] = m; }); }

    function describe(c) {   // the hidden sentence a screen reader uses for a coded passage
      var n = codeById[c.codeId];
      return d.el('span', { id: 'cd-' + c.id }, 'Coded with ' + (n ? n.name : 'a code') + '.' + (memoByKey[spanKey(c)] ? ' This passage has a memo.' : ''));
    }
    function codedKeys() {
      var k = {};
      fileCodings.forEach(function (c) { k[spanKey(c)] = true; });
      return k;
    }
    function describeAll() {
      $descs.textContent = '';
      var frag = document.createDocumentFragment(), coded = codedKeys();
      fileCodings.forEach(function (c) { frag.appendChild(describe(c)); });
      fileMemos.forEach(function (m) {
        if (!coded[spanKey(m)]) frag.appendChild(d.el('span', { id: 'cm-' + spanKey(m) }, 'This passage has a memo and no codes.'));
      });
      $descs.appendChild(frag);
    }

    function rebuildBuckets() {
      buckets = new Array(paras.length);
      byId = {};
      fileCodings.forEach(function (c) { byId[c.id] = c; });
      if (isMedia()) return;
      function put(c) {
        var a = C.paraIndexAt(paras, c.start), b = C.paraIndexAt(paras, Math.max(c.start, c.end - 1));
        for (var i = a; i <= b; i++) (buckets[i] || (buckets[i] = [])).push(c);
      }
      fileCodings.forEach(function (c) { put(c); });
      // A passage with a memo and no codes is marked too, so it can be found and opened. Its item id holds a colon, a coding id never does.
      var coded = codedKeys();
      fileMemos.forEach(function (m) { if (!coded[spanKey(m)]) put({ id: 'm:' + spanKey(m), start: m.start, end: m.end }); });
    }

    function renderPara(i) {
      var p = paraEls[i], pr = paras[i];
      p.textContent = '';
      if (pr.start >= pr.end) return;
      var items = buckets[i] ? buckets[i].slice() : [];
      if (pick && pick.mode === 'kb') items.push({ id: SEL, start: pick.start, end: pick.end });
      if (hint) items.push({ id: HINT, start: hint.start, end: hint.end });
      var frag = document.createDocumentFragment();
      C.segmentize(pr.start, pr.end, items).forEach(function (seg) {
        var all = seg.ids.filter(function (x) { return x !== SEL && x !== HINT; });
        var picked = seg.ids.indexOf(SEL) !== -1, hinted = seg.ids.indexOf(HINT) !== -1;
        var ids = all.filter(function (x) { return x.indexOf(':') < 0; });
        var mids = all.filter(function (x) { return x.indexOf(':') >= 0; }).map(function (x) { return x.slice(2); });
        var e;
        if (all.length) {
          e = document.createElement('mark');
          // has-memo: this piece lies in a passage that has a memo. memo-end: it is the piece where such a passage ends, so the pencil is drawn once.
          var spansHere = ids.filter(function (x) { return byId[x]; }).map(function (x) { return byId[x]; }).concat(mids.map(function (k) { return memoByKey[k]; }).filter(Boolean));
          var withMemo = spansHere.filter(function (sp) { return memoByKey[spanKey(sp)]; });
          e.className = 'coded ' + (ids.length ? 'd' + Math.min(ids.length, 3) : 'memo-only') + (withMemo.length ? ' has-memo' : '') +
            (withMemo.some(function (sp) { return sp.end === seg.end; }) ? ' memo-end' : '') + (picked ? ' picked' : '');
          // Not for a space or a full stop that is left over where passages overlap: there is nothing to read out, and the rest of the
          // passage has its own stop.
          if (WORDS.test(text.slice(seg.start, seg.end)) || spansHere.some(function (sp) { return !WORDS.test(text.slice(sp.start, sp.end)); })) {
            e.tabIndex = 0;
            e.setAttribute('role', 'button');   // so that a screen reader says it can be pressed
          }
          e.setAttribute('data-ids', ids.join(' '));
          if (mids.length) e.setAttribute('data-memos', mids.join(' '));
          e.setAttribute('aria-describedby', ids.map(function (x) { return 'cd-' + x; }).concat(mids.map(function (x) { return 'cm-' + x; })).join(' '));
        } else {
          e = document.createElement('span');
          if (picked) e.className = 'picked';
        }
        if (hinted) e.classList.add('hinted');
        e.setAttribute('data-s', String(seg.start));
        e.textContent = text.slice(seg.start, seg.end);
        frag.appendChild(e);
      });
      p.appendChild(frag);
    }

    // Draw again only the paragraphs that touch [a, b]. Keeps focus in the text if the focused piece was replaced.
    function rerenderRange(a, b) {
      if (!paras.length) return;
      var ia = C.paraIndexAt(paras, a), ib = C.paraIndexAt(paras, Math.max(a, b - 1));
      var had = $text.contains(document.activeElement) && document.activeElement !== $text;
      for (var i = ia; i <= ib; i++) if (paraEls[i]) renderPara(i);
      if (had && !$text.contains(document.activeElement)) $text.focus({ preventScroll: true });
    }

    // Draw a paragraph batch at a time so a very long transcript does not freeze the page.
    function paint(done) {
      var token = ++paintToken, i = 0, BATCH = 120;
      paraEls = [];
      $text.textContent = '';
      $text.setAttribute('aria-busy', 'true');
      (function step() {
        if (token !== paintToken) return;
        var frag = document.createDocumentFragment();
        for (var n = 0; n < BATCH && i < paras.length; n++, i++) {
          var p = document.createElement('p');
          p.setAttribute('data-i', String(i));
          paraEls[i] = p;
          renderPara(i);
          frag.appendChild(linked.isOpen() ? linked.line(i, p) : p);
        }
        $text.appendChild(frag);
        if (i < paras.length) setTimeout(step, 0);
        else {
          $text.removeAttribute('aria-busy');
          linked.painted();
          if (done) done();
          if (pendingJump) { var j = pendingJump; pendingJump = null; jumpInPlace(j.coding, j.codeId); }
        }
      })();
    }

    // ---------- the codebook ----------

    function sortCodes() {
      codes.sort(function (a, b) {
        var x = a.name.toLowerCase(), y = b.name.toLowerCase();
        return x < y ? -1 : x > y ? 1 : (a.created < b.created ? -1 : a.created > b.created ? 1 : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      });
    }
    function indexCodes() { codeById = {}; codes.forEach(function (c) { codeById[c.id] = c; }); }

    // A code with codes under it, such as a theme: all of them, with itself first.
    function withUnder(node) { return [node.code].concat([].concat.apply([], node.children.map(withUnder))); }
    function nodeOf(list, id) { for (var i = 0, x; i < list.length; i++) { x = list[i].code.id === id ? list[i] : nodeOf(list[i].children, id); if (x) return x; } return null; }

    function renderCodebook() {
      var tagged = new Map();   // code -> its passages, as places
      projectCodings.forEach(function (x) { if (!tagged.has(x.codeId)) tagged.set(x.codeId, []); tagged.get(x.codeId).push(x.fileId + ':' + x.start + ':' + x.end); });
      function countUnder(n) { var all = new Set(); withUnder(n).slice(1).forEach(function (x) { (tagged.get(x.id) || []).forEach(function (p) { all.add(p); }); }); return all.size; }
      suggest.refresh();
      $quickCodes.textContent = '';
      codes.forEach(function (c) { $quickCodes.appendChild(d.el('option', { value: c.name })); });
      if (d.counted && project) d.counted(codes.length);
      $bookSum.textContent = 'Codebook (' + plural(codes.length, 'code', 'codes') + ')';
      $codeList.setAttribute('aria-label', 'Codebook, ' + plural(codes.length, 'code', 'codes') + ' in this project');
      $codeList.textContent = '';
      $codeEmpty.hidden = codes.length > 0;
      document.getElementById('code-hint').hidden = codes.length === 0;
      // Codes sit in a nested list: a child is inside its parent's item, so a screen reader announces the levels.
      (function draw(list, into) {
        list.forEach(function (n) {
          var c = n.code;
          var li = d.el('li', { 'data-code-id': c.id });
          var line = d.el('div', { 'class': 'codeline' });
          var open = d.el('button', { type: 'button', 'class': 'name plain', 'aria-label': 'See passages coded with ' + c.name }, c.name);
          open.addEventListener('click', function () { openCodePassages(c.id, open); });
          line.appendChild(open);
          line.appendChild(d.el('span', { 'class': 'count' }, plural(counts[c.id] || 0, 'passage', 'passages')));
          if (n.children.length) line.appendChild(d.el('span', { 'class': 'under' }, plural(countUnder(n), 'passage', 'passages') + ' in the codes under it'));
          var edit = d.el('button', { type: 'button', 'class': 'plain edit', 'aria-label': 'Edit details of ' + c.name }, 'Edit details');
          edit.addEventListener('click', function () { openCodeEdit(c.id, edit); });
          line.appendChild(edit);
          li.appendChild(line);
          if (c.description) li.appendChild(d.el('p', { 'class': 'hint codedesc' }, C.shorten(c.description, 160)));
          if (n.children.length) {
            var ul = d.el('ul', { 'class': 'codes', 'aria-label': 'Codes under ' + c.name });
            draw(n.children, ul);
            li.appendChild(ul);
          }
          into.appendChild(li);
        });
      })(B.buildTree(codes), $codeList);
      if (!$tag.hidden) renderTagList();
      if (!$codePass.hidden) renderCodePassages();
      if (!$ce.hidden) refreshCodeEdit();
      markOpen();
    }

    function byCodePassage(a, b) {
      var af = fileById[a.fileId], bf = fileById[b.fileId];
      var an = af ? af.name.toLowerCase() : '', bn = bf ? bf.name.toLowerCase() : '';
      if (an !== bn) return an < bn ? -1 : 1;
      if (a.fileId !== b.fileId) return a.fileId < b.fileId ? -1 : 1;   // two transcripts with one name stay apart
      return byPlace(a, b);
    }

    function renderCodePassages() {
      var code = codeById[codePassCodeId];
      if (!code) { closeCodePassages(true); return; }
      var node = nodeOf(B.buildTree(codes), code.id), ids = new Set(withUnder(node).map(function (c) { return c.id; })), more = ids.size > 1;
      var list = projectCodings.filter(function (c) { return ids.has(c.codeId); }).sort(byCodePassage), names = new Map();
      if (more) list = list.filter(function (c) {   // a passage with two of these codes is one passage
        var k = c.fileId + ':' + c.start + ':' + c.end, had = names.get(k), name = codeById[c.codeId].name;
        if (had) had.push(name); else names.set(k, [name]);
        return !had;
      });
      $codePassH.textContent = 'Passages coded with "' + code.name + '"' + (more ? ' or a code under it' : '');
      $codePassSummary.textContent = list.length ? 'Showing ' + plural(list.length, 'passage', 'passages') + ' from this project, by transcript name and then in reading order.' : 'This code has no passages yet.';
      $codePassList.textContent = '';
      if (!list.length) {
        $codePassList.appendChild(d.el('li', { 'class': 'hint' }, 'No passages have this code yet.'));
        return;
      }
      list.forEach(function (c) {
        var source = fileById[c.fileId];
        var li = d.el('li', { 'data-coding-id': c.id });
        var recording = source && M.isMedia(source);
        li.appendChild(d.el('blockquote', {}, recording ? c.text : LQ + C.shorten(c.text, 300) + RQ));
        li.appendChild(d.el('span', { 'class': 'meta' }, source ? (recording ? 'Recording: ' : 'Transcript: ') + source.name : 'This file was removed in another window. Reload the page to update this list.'));
        if (more) li.appendChild(d.el('span', { 'class': 'meta' }, 'Coded with: ' + names.get(c.fileId + ':' + c.start + ':' + c.end).join(', ')));
        if (source) {
          var b = d.el('button', { type: 'button', 'class': 'plain', 'aria-label': 'Go to ' + (recording ? 'stretch' : 'passage') + ' in ' + source.name + ': ' + C.shorten(c.text, 40) }, recording ? 'Go to stretch' : 'Go to passage');
          b.addEventListener('click', function () { goToCodePassage(c); });
          li.appendChild(b);
        }
        $codePassList.appendChild(li);
      });
    }

    // Mark the code whose passages or details are open.
    function markOpen() {
      $codeList.querySelectorAll('.codeline').forEach(function (e) { e.classList.toggle('on', e.parentNode.getAttribute('data-code-id') === (codePassCodeId || ceCodeId)); });
    }

    function openCodePassages(codeId, returnTo) {
      if (d.busy() || !project || !codeById[codeId]) return;
      closeTag(false);
      closePassage(false);
      closeCodeEdit(false);
      codePassCodeId = codeId;
      codePassReturn = returnTo || document.activeElement;
      $codePass.hidden = false;
      renderCodePassages();
      markOpen();
      if (typeof $codePass.scrollIntoView === 'function') $codePass.scrollIntoView({ block: 'nearest' });
      $codePassH.focus();
    }

    function closeCodePassages(refocus) {
      if ($codePass.hidden) return;
      $codePass.hidden = true;
      $codePassList.textContent = '';
      var back = codePassReturn && document.body.contains(codePassReturn) ? codePassReturn : null;
      if (!back && codePassCodeId) back = codeButton(codePassCodeId);   // the codebook was redrawn
      if (!back) back = $codeName;
      codePassCodeId = null;
      codePassReturn = null;
      markOpen();
      if (refocus) back.focus({ preventScroll: true });
    }

    // ---------- details and note for one code ----------

    function fillParents(selected) {
      var choices = B.parentChoices(codes, ceCodeId);
      $ceParent.textContent = '';
      $ceParent.appendChild(d.el('option', { value: '' }, 'No parent (top level)'));
      choices.forEach(function (c) { $ceParent.appendChild(d.el('option', { value: c.id }, c.name)); });
      $ceParent.value = selected && codeById[selected] && choices.some(function (c) { return c.id === selected; }) ? selected : '';
    }

    function drawCeMemo(code) {
      $ceMemoHolder.textContent = '';
      ceMemoBox = d.memoBox({ id: 'ce-memo-text', key: 'code:' + code.id, label: 'Memo on this code', value: code.memo || '',
        hint: 'How you use this code, and what to watch for.', saveLabel: 'Save memo on ' + code.name,
        onSave: saveCodeMemo });
      $ceMemoHolder.appendChild(ceMemoBox.root);
    }

    function fillCodeEdit(code) {
      hideDelete(); hideMerge();
      $mergeInto.value = '';
      $ceName.value = code.name; $ceDesc.value = code.description || ''; $ceEx.value = code.example || ''; resetCeLimits();
      fillParents(code.parentId);
      ceOpened = { name: code.name, description: code.description || '', example: code.example || '', parentId: code.parentId || '' };
      [$ceName, $ceDesc, $ceEx, $ceParent].forEach(function (i) { d.fieldError(i, null); });
      drawCeMemo(code);
    }

    // The codebook changed under an open panel (another window, Undo): follow it without wiping what is being typed.
    function refreshCodeEdit() {
      var code = codeById[ceCodeId];
      if (!code) { closeCodeEdit(true); return; }
      fillParents($ceParent.value);
      fillMergeChoices();
    }

    // The same after an Undo that changed this code: boxes the person has not typed in show what is stored now.
    function followCodeEdit() {
      var code = codeById[ceCodeId];
      if ($ce.hidden || !code) return;
      var stored = { name: code.name, description: code.description || '', example: code.example || '', parentId: code.parentId || '' };
      Object.keys(stored).forEach(function (k) {
        var box = CE_FIELD[k];
        if (box.value !== ceOpened[k]) return;
        if (k === 'parentId') fillParents(stored[k]); else box.value = stored[k];
        ceOpened[k] = stored[k];
      });
      resetCeLimits();
      $ceH.textContent = 'Details for "' + code.name + '"';
      drawCeMemo(code);
    }

    function openCodeEdit(codeId, returnTo) {
      if (d.busy() || !project || !codeById[codeId]) return;
      closeTag(false); closePassage(false); closeCodePassages(false);
      ceCodeId = codeId;
      ceReturn = returnTo || document.activeElement;
      $ce.hidden = false;
      $ceH.textContent = 'Details for "' + codeById[codeId].name + '"';
      fillCodeEdit(codeById[codeId]);
      fillMergeChoices();
      markOpen();
      if (typeof $ce.scrollIntoView === 'function') $ce.scrollIntoView({ block: 'nearest' });
      $ceH.focus();
    }

    function editButton(codeId) {
      var sel = 'li[data-code-id="' + (window.CSS && CSS.escape ? CSS.escape(codeId) : codeId) + '"] button.edit';
      return $codeList.querySelector(sel);
    }

    function closeCodeEdit(refocus) {
      if ($ce.hidden) return;
      var id = ceCodeId;
      if (id && d.hasDraft('code:' + id)) sayCoding('Your memo on "' + (codeById[id] ? codeById[id].name : 'this code') + '" is not saved yet. It is kept for now.');
      $ce.hidden = true;
      hideDelete(); hideMerge();
      ceMemoBox = null; $ceMemoHolder.textContent = '';
      var back = ceReturn && document.body.contains(ceReturn) ? ceReturn : null;
      if (!back && id) back = editButton(id);
      if (!back) back = $codeName;
      ceCodeId = null; ceReturn = null;
      markOpen();
      if (refocus) back.focus({ preventScroll: true });
    }

    function putCode(code) {   // one code changed: swap it in and redraw
      codes = codes.map(function (c) { return c.id === code.id ? code : c; });
      sortCodes(); indexCodes();
      if (!$ce.hidden && ceCodeId === code.id) $ceH.textContent = 'Details for "' + code.name + '"';
      renderCodebook();
    }

    var CE_FIELD = { name: $ceName, description: $ceDesc, example: $ceEx, parentId: $ceParent };

    $ceForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (d.busy() || !project || !ceCodeId) return;
      var id = ceCodeId, old = codeById[id];
      d.guarded(async function () {
        Object.keys(CE_FIELD).forEach(function (k) { d.fieldError(CE_FIELD[k], null); });
        // Only the boxes the person changed are sent, so a change made in another window to a different box is never undone.
        var mine = { name: $ceName.value, description: $ceDesc.value, example: $ceEx.value, parentId: $ceParent.value };
        var send = {};
        Object.keys(mine).forEach(function (k) { if (mine[k] !== ceOpened[k]) send[k] = k === 'parentId' ? (mine[k] || null) : mine[k]; });
        if (!Object.keys(send).length) { sayCoding('Nothing was changed, so nothing was saved.'); return; }
        var r = await d.store().updateCode(id, send);
        if (r.error) {
          if (r.codesChanged) await refreshCodes();
          var f = CE_FIELD[r.field];
          if (f && !$ce.hidden) d.fieldError(f, r.error); else sayCoding(r.error, 'error');
          return f || 'bad';
        }
        if (!r.changed.length) { sayCoding('Nothing was changed, so nothing was saved.'); return; }
        putCode(r.code);
        $ceName.value = r.code.name; $ceDesc.value = r.code.description || ''; $ceEx.value = r.code.example || ''; resetCeLimits();
        ceOpened = { name: r.code.name, description: r.code.description || '', example: r.code.example || '', parentId: r.code.parentId || '' };
        undo = { kind: 'edit', id: id, before: r.before, text: 'Changed the details of "' + (old ? old.name : r.code.name) + '".',
          done: 'The details of "' + r.code.name + '" are back as they were.', focus: 'edit' };
        showUndo();
        sayCoding(savedMsg('Details of "' + r.code.name + '"') + ' You can choose Undo to take it back.', 'ok');
      }, sayCoding).then(function (res) {
        if (res && res.focus) res.focus();
        else if (res === 'bad') $ceName.focus();
        else if ($ceForm.contains(document.activeElement) === false && !$ce.hidden) $('ce-save').focus();
      });
    });
    // ---------- delete a code ----------

    function hideDelete() { delShown = null; $delBox.hidden = true; $del.hidden = false; }

    function askDelete(shown) {
      hideMerge();
      delShown = shown;
      var what = counted(shown.passages, shown.stretches), lines = [];
      lines.push(what ? what + ' will lose this code.' : 'No passages have this code.');
      if (shown.passages) lines.push(shown.stretches ? 'The words, recording and passage memos stay.' : 'The words and passage memos stay.');
      else if (shown.stretches) lines.push('The recording and its memos stay.');
      if (shown.under) lines.push(plural(shown.under, 'code', 'codes') + ' under it will move up.');
      if (shown.details.length) lines.push('Its ' + C.joinNames(shown.details) + ' will be deleted.');
      var unsaved = [];
      if ($ceDesc.value !== ceOpened.description) unsaved.push('description');
      if ($ceEx.value !== ceOpened.example) unsaved.push('example');
      if (d.hasDraft('code:' + ceCodeId)) unsaved.push('memo');
      if (unsaved.length) lines.push('Unsaved ' + C.joinNames(unsaved) + ' text will be lost.');
      lines.push('You can Undo right after.');
      $delH.textContent = 'Delete the code "' + shown.name + '"?';
      $delText.textContent = '';
      lines.forEach(function (line) { $delText.appendChild(d.el('p', {}, line)); });
      $del.hidden = true;
      $delBox.hidden = false;
    }
    // "2 passages and 1 stretch of time", or '' for none.
    function counted(passages, stretches) {
      var what = [];
      if (passages) what.push(plural(passages, 'passage', 'passages'));
      if (stretches) what.push(plural(stretches, 'stretch of time', 'stretches of time'));
      return what.join(' and ');
    }
    // The heading and both answers on screen together, with the focus on No.
    function showQuestion(box, no) {
      box.scrollIntoView({ block: 'start' });   // the middle would put the lower answer under the bar for coding
      no.focus({ preventScroll: true });
    }

    // The focus goes to Undo where it can be seen: in the middle, clear of the bars at the top and bottom.
    function focusUndo() {
      $undoBtn.focus({ preventScroll: true });
      $undoBtn.scrollIntoView({ block: 'center' });
    }

    // Without okayed, nothing is deleted: the store says what would happen, and the person is asked.
    function deleteCode(okayed) {
      if (d.busy() || !project || !ceCodeId) return;
      var id = ceCodeId, name = codeById[id].name;
      d.guarded(async function () {
        var r = await d.store().deleteCode(id, okayed);
        if (r.error) { await refreshCodes(); sayCoding(r.error, 'error'); return 'gone'; }
        if (r.confirm) {
          askDelete(r.confirm);
          if (okayed) sayCoding('This code changed since you were asked, so nothing was deleted. Please check again.', 'error');
          return 'ask';
        }
        name = r.undo.code.name;
        d.dropDraft('code:' + id);
        closeCodeEdit(false);
        undo = { kind: 'delcode', rec: r.undo, text: 'Deleted the code "' + name + '".' };
        showUndo();
        if (!(await reread())) { sayCoding('Deleted the code "' + name + '". ' + STALE, 'error'); return 'deleted'; }
        var had = counted(r.passages, r.stretches);
        sayCoding('Deleted the code "' + name + '".' + (had ? ' ' + had + ' no longer ' + (r.passages + r.stretches === 1 ? 'has' : 'have') + ' it.' : '') +
          ' You can choose Undo to put it back.' + (d.temporary() ? KEEP_NOTE : ''), 'ok');
        return 'deleted';
      }, sayCoding).then(function (res) {
        if (res === 'ask') showQuestion($delBox, $delNo);
        else if (res === 'deleted') focusUndo();
        else if (res === 'gone') $codeName.focus();
      });
    }
    function keepCode() {
      var name = delShown.name;
      hideDelete();
      sayCoding('Kept "' + name + '". Nothing was deleted.');
      $del.focus();
    }
    $del.addEventListener('click', function () { deleteCode(); });
    $delYes.addEventListener('click', function () { if (delShown) deleteCode(delShown); });
    $delNo.addEventListener('click', function () { if (!d.busy() && delShown) keepCode(); });

    // ---------- merge into another code ----------

    function hideMerge() {
      mergeShown = null; $mergePick.hidden = true; $mergeBox.hidden = true; d.fieldError($mergeInto, null);
      $merge.hidden = !$mergeNone.hidden;
    }
    function fillMergeChoices() {
      var chosen = $mergeInto.value, others = codes.filter(function (c) { return c.id !== ceCodeId; });
      $mergeInto.textContent = '';
      $mergeInto.appendChild(d.el('option', { value: '' }, 'Choose a code'));
      others.forEach(function (c) { $mergeInto.appendChild(d.el('option', { value: c.id }, c.name)); });
      var still = others.some(function (c) { return c.id === chosen; });
      $mergeInto.value = still ? chosen : '';
      $mergeNone.hidden = others.length > 0;
      if (!others.length || (chosen && !still)) hideMerge();
      else if ($mergePick.hidden && $mergeBox.hidden) $merge.hidden = false;
    }
    function pickMerge(error) {
      hideDelete(); hideMerge();
      if (!$mergeNone.hidden) { if (error) sayCoding(error, 'error'); return; }   // nothing left to merge into
      $merge.hidden = true;
      $mergePick.hidden = false;
      if (error) d.fieldError($mergeInto, error);
      $mergeInto.focus();
    }
    function cancelMerge() {
      hideMerge();
      sayCoding('Nothing was merged.');
      $merge.focus();
    }

    // One short line for each fact that applies.
    function askMerge(shown) {
      mergeShown = shown;
      // The long names are in the heading. The lines say them as little as they can, so that both answers stay on screen.
      var from = '"' + shown.name + '"', into = '"' + shown.into + '"', what = counted(shown.passages, shown.stretches), lines = [];
      var both = counted(shown.both.passages, shown.both.stretches), one = shown.both.passages + shown.both.stretches === 1;
      lines.push(what ? what + ' will move.' : 'No passages have ' + from + '.');
      if (both) lines.push(both + ' had both codes. ' + (one ? 'It counts once.' : 'They count once.'));
      lines.push(from + ' will be removed.');
      var moves = shown.details.length;
      if (moves) lines.push('Its ' + C.joinNames(shown.details) + (moves === 1 ? ' moves too.' : ' move too.'));
      if (shown.under) lines.push(plural(shown.under, 'code', 'codes') + ' under it ' + (shown.under === 1 ? 'moves' : 'move') + ' too.');
      if (shown.up) lines.push(into + ' moves up.');
      lines.push('You can Undo right after.');
      $mergeH.textContent = 'Merge ' + from + ' into ' + into + '?';
      $mergeText.textContent = '';
      lines.forEach(function (line) { $mergeText.appendChild(d.el('p', {}, line)); });
      $mergePick.hidden = true;
      $mergeBox.hidden = false;
    }

    // Typing that is not saved would be lost, or would later be saved over the merged text. So it is dealt with first.
    function mergeWaits(intoId) {
      var typed = $ceName.value !== ceOpened.name || $ceDesc.value !== ceOpened.description || $ceEx.value !== ceOpened.example || $ceParent.value !== ceOpened.parentId;
      if (typed) return 'Save your changes to this code first.';
      var id = [ceCodeId, intoId].find(function (x) { return d.hasDraft('code:' + x); });
      return id ? 'The memo on "' + codeById[id].name + '" has text that is not saved. Save it first.' : '';
    }

    function mergeCode(okayed) {
      if (d.busy() || !project || !ceCodeId) return;
      var id = ceCodeId, into = $mergeInto.value;
      if (!codeById[into]) { pickMerge('Please choose the code to keep.'); return; }
      var waits = mergeWaits(into);
      if (waits) { pickMerge(waits); return; }
      var failed = '';
      d.guarded(async function () {
        var r = await d.store().mergeCodes(id, into, okayed);
        if (r.error) {
          if (r.codesChanged) await refreshCodes();
          if ($ce.hidden) { sayCoding(r.error, 'error'); return 'gone'; }
          failed = r.error;
          return 'pick';
        }
        if (r.confirm) {
          askMerge(r.confirm);
          if (okayed) sayCoding('These codes changed since you were asked, so nothing was merged. Please check again.', 'error');
          return 'ask';
        }
        var done = 'Merged "' + r.undo.code.name + '" into "' + r.undo.into.name + '".';
        closeCodeEdit(false);
        undo = { kind: 'merge', rec: r.undo, text: done };
        showUndo();
        if (!(await reread())) { sayCoding(done + ' ' + STALE, 'error'); return 'merged'; }
        // What the kept code has now, not what moved: passages that had both codes are one.
        var places = { true: new Set(), false: new Set() };
        projectCodings.forEach(function (c) { if (c.codeId === into) places[!!fileById[c.fileId] && M.isMedia(fileById[c.fileId])].add(c.fileId + ':' + c.start + ':' + c.end); });
        var has = counted(places.false.size, places.true.size);
        sayCoding(done + (has ? ' "' + r.undo.into.name + '" now has ' + has + '.' : '') + ' You can choose Undo to have both codes again.' + (d.temporary() ? KEEP_NOTE : ''), 'ok');
        return 'merged';
      }, sayCoding).then(function (res) {
        if (res === 'ask') showQuestion($mergeBox, $('ce-merge-no'));
        else if (res === 'pick') pickMerge(failed);
        else if (res === 'merged') focusUndo();
        else if (res === 'gone') $codeName.focus();
      });
    }
    $merge.addEventListener('click', function () { if (!d.busy()) pickMerge(); });
    $mergeInto.addEventListener('change', function () { d.fieldError($mergeInto, null); });
    $('ce-merge-next').addEventListener('click', function () { mergeCode(); });
    $('ce-merge-cancel').addEventListener('click', function () { if (!d.busy()) cancelMerge(); });
    $('ce-merge-yes').addEventListener('click', function () { if (mergeShown) mergeCode(mergeShown); });
    $('ce-merge-no').addEventListener('click', function () { if (!d.busy() && mergeShown) cancelMerge(); });

    function restoredMsg(r, was) {
      var out = ['Undone. The code "' + r.code.name + '" is back.'];
      if (r.renamed) out.push('Another code is now called "' + was + '", so this one has a new name.');
      if (r.topLevel) out.push('Its parent code is gone, so it is at the top level.');
      if (r.unmoved) out.push(plural(r.unmoved, 'code', 'codes') + ' did not move back under it, because of changes made since.');
      var gone = counted(r.gone.passages, r.gone.stretches);
      if (gone) out.push(gone + ' could not get it back, because the transcript or recording was removed.');
      function named(list) {
        var some = list.slice(0, 3).map(function (t) { return LQ + C.shorten(t, 40) + RQ; });
        if (list.length > 3) some.push((list.length - 3) + ' more');
        return C.joinNames(some);
      }
      if (r.left.length) out.push('It could not be put back on ' + named(r.left) + ', because the words there changed.');
      if (r.lost && r.lost.length) out.push('"' + r.kept + '" could not be kept on ' + named(r.lost) + ' as it was, because the words there changed.');
      // after a merge only
      var since = r.changedSince ? counted(r.changedSince.passages, r.changedSince.stretches) : '';
      if (since) out.push(since + ' did not get it back, because of changes made since.');
      if (r.edited && r.edited.length) out.push('The ' + C.joinNames(r.edited) + ' of "' + r.kept + '" changed since, so ' + (r.edited.length === 1 ? 'it stays as it is' : 'they stay as they are') + '.');
      if (r.stayed) out.push('"' + r.kept + '" stays where it is now.');
      return out.join(' ');
    }

    // Closing never loses typing: an unsaved memo is kept, and the message says so.
    function closeCodeEditByPerson() { closeCodeEdit(true); }
    $ceClose.addEventListener('click', function () { if (!d.busy()) closeCodeEditByPerson(); });
    $ce.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') { ev.preventDefault(); if (!d.busy()) { if (delShown) keepCode(); else if (!$mergePick.hidden || !$mergeBox.hidden) cancelMerge(); else closeCodeEditByPerson(); } }
    });

    function saveCodeMemo(text, box) {
      if (d.busy() || !ceCodeId) return;
      var id = ceCodeId;
      d.guarded(async function () {
        box.setError(null);
        var r = await d.store().updateCode(id, { memo: text });
        if (r.error) {
          if (r.codesChanged) await refreshCodes();
          if (!$ce.hidden) box.setError(r.error); else sayCoding(r.error, 'error');
          return 'bad';
        }
        if (!r.changed.length) { box.setValue(r.code.memo); sayCoding('The memo has not changed, so nothing was saved.'); return; }
        putCode(r.code);
        box.setValue(r.code.memo);
        undo = { kind: 'edit', id: id, before: r.before, text: (r.code.memo ? 'Saved' : 'Cleared') + ' the memo on "' + r.code.name + '".',
          done: 'The memo on "' + r.code.name + '" is back as it was.', focus: 'memo' };
        showUndo();
        sayCoding(savedMsg('Memo on "' + r.code.name + '"', r.code.memo ? 'changed' : 'cleared') + ' You can choose Undo to take it back.', 'ok');
      }, sayCoding).then(function (res) { if (res === 'bad') box.area.focus(); else box.button.focus(); });
    }

    function codeButton(codeId) {
      var sel = 'li[data-code-id="' + (window.CSS && CSS.escape ? CSS.escape(codeId) : codeId) + '"] button.name';
      return $codeList.querySelector(sel);
    }

    // A jump inside the transcript on screen. If the passage is gone, focus goes back to its code, not to the top of the page.
    function jumpInPlace(codingId, codeId) {
      if (jumpTo(codingId)) return;
      var b = codeButton(codeId);
      (b || $codeName).focus({ preventScroll: true });
    }

    function goToCodePassage(c) {
      if (d.busy()) return;
      var source = fileById[c.fileId];
      if (!source) { sayCoding('That recording or transcript could not be found.', 'error'); return; }
      closeCodePassages(false);
      if (file && file.id === c.fileId) {
        if ($text.hasAttribute('aria-busy')) { pendingJump = { coding: c.id, codeId: c.codeId }; sayCoding('Going to the passage once the transcript has finished loading.', 'ok'); }
        else jumpInPlace(c.id, c.codeId);
      }
      else if (d.navigate) d.navigate(project.id, c.fileId, c.id);
    }

    $codeName.addEventListener('input', function () { $codeMsg.textContent = ''; });
    $tagNew.addEventListener('input', function () { $tagMsg.textContent = ''; });

    $codeForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (d.busy() || !project) return;
      d.guarded(async function () {
        d.fieldError($codeName, null);
        var r = await d.store().createCode(project.id, $codeName.value);
        if (r.error) { if (r.codesChanged) await refreshCodes(); d.fieldError($codeName, r.error); return; }
        codes.push(r.code); sortCodes(); indexCodes();
        $codeName.value = '';
        renderCodebook();
        undo = { kind: 'code', codeId: r.code.id, name: r.code.name, text: 'Added the code "' + r.code.name + '".' };
        showUndo();
        sayCode('Code "' + r.code.name + '" added to the codebook.' + (d.temporary() ? KEEP_NOTE : ''));
      }, sayCoding).then(function () { $codeName.focus(); });
    });

    // ---------- picking a passage ----------

    function ensureSents() { if (!sents) sents = C.sentences(text); return sents; }

    function pickedQuote() { return text.slice(pick.start, pick.end); }

    function updateReadout(note) {
      clearTimeout(readoutTimer);
      if (pick) { clearTimeout(codeMsgTimer); $codeMsg.textContent = ''; }
      if (pick && pickMsgShown) { pickMsgShown = false; clearTimeout(msgTimer); $msg.textContent = ''; $msg.className = ''; d.fieldError($quickName, null); }
      var out;
      if (!pick) {
        out = note || 'Nothing picked yet.';
      } else if (isMedia()) {
        out = (note ? note + ' ' : '') + 'Stretch of time: ' + M.rangeLabel(pick.start, pick.end) + ', ' + M.durationLabel(pick.start, pick.end) + '.';
        var mediaNames = [];
        C.overlapping(fileCodings, pick.start, pick.end).forEach(function (c) {
          var n = codeById[c.codeId];
          if (n && mediaNames.indexOf(n.name) === -1) mediaNames.push(n.name);
        });
        if (mediaNames.length) out += ' Already coded: ' + C.joinNames(mediaNames) + '.';
      } else {
        var words = C.wordsIn(text, pick.start, pick.end), label = 'Passage';
        if (pick.mode === 'kb' && !pick.custom && pick.A != null) {
          var S = ensureSents(), lo = Math.min(pick.A, pick.F), hi = Math.max(pick.A, pick.F);
          label = lo === hi ? 'Sentence ' + (lo + 1) + ' of ' + S.length : 'Sentences ' + (lo + 1) + ' to ' + (hi + 1) + ' of ' + S.length;
        }
        out = (note ? note + ' ' : '') + label + ', ' + plural(words, 'word', 'words') + ': ' + LQ + C.shorten(pickedQuote(), 300) + RQ;
        var names = [];
        C.overlapping(fileCodings, pick.start, pick.end).forEach(function (c) {
          var n = codeById[c.codeId];
          if (n && names.indexOf(n.name) === -1) names.push(n.name);
        });
        if (names.length) out += '. Already coded: ' + C.joinNames(names) + '.';
      }
      $live.textContent = out;
    }

    function scrollPick() {
      var e = $text.querySelector('.picked');
      if (e && e.scrollIntoView) e.scrollIntoView({ block: 'nearest' });
    }

    function dropNativeSelection() {
      var sel = window.getSelection();
      if (sel && !sel.isCollapsed && $text.contains(sel.anchorNode)) sel.removeAllRanges();
    }

    // Show a keyboard passage (or none) and draw only the paragraphs that changed.
    function setKbPick(next, note) {
      var old = pick;
      dropNativeSelection();
      pick = next;
      var a = Infinity, b = -Infinity;
      if (old && old.mode === 'kb') { a = Math.min(a, old.start); b = Math.max(b, old.end); }
      if (next) { a = Math.min(a, next.start); b = Math.max(b, next.end); }
      if (a < b) rerenderRange(a, b);
      if (next) scrollPick();
      updateReadout(note);
    }

    function sentenceSpan(r) {
      var S = ensureSents();
      return S.length ? { lo: C.sentenceAt(S, r.start), hi: C.sentenceAt(S, r.end - 1) } : null;
    }

    function clearPick(note) {
      if (!pick) { updateReadout(note); return; }
      if (isMedia()) { pick = null; $timeStart.value = ''; $timeEnd.value = ''; updateReadout(note || 'Stretch of time cleared.'); return; }
      resume = sentenceSpan(pick);
      var wasKb = pick.mode === 'kb';
      dropNativeSelection();   // Escape clears what the browser shows selected, too
      if (wasKb) setKbPick(null, note);
      else { pick = null; updateReadout(note); }
    }

    // The first sentence a person can see, for when nothing is picked yet.
    function viewportOffset() {
      var lo = 0, hi = paraEls.length - 1;
      if (hi < 0) return 0;
      while (lo < hi) {
        var mid = (lo + hi) >> 1;
        if (paraEls[mid].getBoundingClientRect().bottom > root.MarginShell.top()) hi = mid; else lo = mid + 1;
      }
      return paras[lo].start;
    }

    // Is any of the sentence at this offset on the screen? After scrolling away, Down starts from what is on screen.
    function onScreen(off) {
      var S = ensureSents(), s = S[C.sentenceAt(S, off)], lo = 0, hi = paraEls.length - 1;
      if (!s || hi < 0) return false;
      while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (paras[mid].start <= s.start) lo = mid; else hi = mid - 1; }
      var b = paraEls[lo].getBoundingClientRect();
      return b.bottom > root.MarginShell.top() && b.top < root.MarginShell.bottom();
    }

    function kbRange(A, F) {
      var S = ensureSents(), lo = Math.min(A, F), hi = Math.max(A, F);
      return { start: S[lo].start, end: S[hi].end, mode: 'kb', A: A, F: F, custom: false };
    }

    // down: true for next, false for previous. ext: add to the passage instead of moving it.
    function kbMove(down, ext, fromOff) {
      var S = ensureSents(), n = S.length, A, F, note = '';
      if (!n) { updateReadout('This transcript has no sentences to pick.'); return; }
      if (!pick && resume && fromOff == null) {   // carry on after the passage just tagged or cleared
        var t0 = down ? resume.hi + 1 : resume.lo - 1;
        if (t0 < 0 || t0 >= n) { note = down ? 'This is the last sentence.' : 'This is the first sentence.'; t0 = down ? n - 1 : 0; }
        A = F = t0;
      } else if (!pick) {
        A = F = C.sentenceAt(S, fromOff != null ? fromOff : clicked != null && onScreen(clicked) ? clicked : viewportOffset());
      } else {
        if (pick.mode !== 'kb' || pick.A == null) { A = C.sentenceAt(S, pick.start); F = C.sentenceAt(S, pick.end - 1); }
        else { A = pick.A; F = pick.F; }
        if (!ext) {
          var t = down ? Math.max(A, F) + 1 : Math.min(A, F) - 1;
          if (t < 0 || t >= n) note = down ? 'This is the last sentence.' : 'This is the first sentence.';
          else A = F = t;
        } else {
          var f2 = F + (down ? 1 : -1);
          if (f2 < 0 || f2 >= n) note = down ? 'This is the last sentence.' : 'This is the first sentence.';
          else F = f2;
        }
      }
      resume = clicked = null;
      setKbPick(kbRange(A, F), note);
    }

    function wordAdjust(dir) {
      if (!pick) { updateReadout('Pick a passage first. Use the sentence keys or buttons.'); return; }
      var S = ensureSents(), end;
      if (dir > 0) {
        end = C.nextWordEnd(text, pick.end);
        if (end === pick.end) { updateReadout('This is the end of the transcript.'); return; }
      } else {
        end = C.prevWordEnd(text, pick.end, pick.start);
        if (end <= pick.start) { updateReadout('The passage cannot get any shorter.'); return; }
      }
      var si = C.sentenceAt(S, pick.start), ei = C.sentenceAt(S, end - 1);
      var up = pick.mode === 'kb' && pick.A != null && pick.F < pick.A;
      setKbPick({ start: pick.start, end: end, mode: 'kb', A: up ? ei : si, F: up ? si : ei, custom: true });
    }

    // Mouse and touch: remember the passage the browser has selected. The browser keeps drawing it.
    function onSelectionChange() {
      if (!file) return;
      var sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      var r = readSelection();
      if (!r) {
        if (sel.isCollapsed && $text.contains(sel.anchorNode) && pick && pick.mode === 'mouse') { pick = null; scheduleReadout(); }
        return;
      }
      if (pick && pick.mode === 'mouse' && pick.start === r.start && pick.end === r.end) return;
      if (pick && pick.mode === 'kb') {   // the browser selection takes over; drop the old marker without redrawing
        $text.querySelectorAll('.picked').forEach(function (e) { e.classList.remove('picked'); });
      }
      resume = null;
      pick = { start: r.start, end: r.end, mode: 'mouse', A: null, F: null, custom: false };
      scheduleReadout();
    }
    function scheduleReadout() {   // wait for the drag to settle, so a screen reader is not flooded
      clearTimeout(readoutTimer);
      readoutTimer = setTimeout(function () { updateReadout(); }, 250);
    }
    document.addEventListener('selectionchange', onSelectionChange);
    $text.addEventListener('mouseup', onSelectionChange);
    $text.addEventListener('touchend', function () { setTimeout(onSelectionChange, 0); });
    $text.addEventListener('pointerdown', function () {   // a new drag replaces a keyboard marker
      resume = clicked = null;   // the person is going somewhere else: Down starts from where they click, or from what is on screen
      // Only take the marking off. Redrawing the paragraph under the pointer would make the browser lose the start of the drag.
      if (pick && pick.mode === 'kb') {
        $text.querySelectorAll('.picked').forEach(function (e) { e.classList.remove('picked'); });
        pick = null;
        updateReadout();
      }
    });

    $text.addEventListener('keydown', function (ev) {
      var t = ev.target, onMark = t !== $text && t.matches && t.matches('mark.coded');
      if (onMark && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); openPassage(t); return; }
      if (t !== $text && !onMark) return;
      if (ev.ctrlKey || ev.metaKey) return;
      var k = ev.key;
      if (ev.altKey) {
        if (ev.shiftKey && (k === 'ArrowRight' || k === 'ArrowLeft')) {
          ev.preventDefault(); wordAdjust(k === 'ArrowRight' ? 1 : -1);
          if (onMark) $text.focus({ preventScroll: true });
        }
        return;
      }
      if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'j' || k === 'k' || k === 'J' || k === 'K') {
        ev.preventDefault();
        var down = k === 'ArrowDown' || k === 'j' || k === 'J';
        if (onMark && !pick) {   // from a coded passage, Down goes to the sentence after it (Up, the one before)
          var S0 = ensureSents(), st = Number(t.dataset.s);
          if (S0.length) resume = { lo: C.sentenceAt(S0, st), hi: C.sentenceAt(S0, st + t.textContent.length - 1) };
        }
        kbMove(down, ev.shiftKey, null);
        if (onMark) $text.focus({ preventScroll: true });   // Enter on the text now tags; Enter on a coded passage shows its codes
      } else if (k === 'Enter' && t === $text) {
        ev.preventDefault();
        openTag($text);
      } else if (k === 'Escape' && pick) {
        ev.preventDefault();
        clearPick('Passage cleared.');
      }
    });

    [['pk-up', function () { kbMove(false, false); }], ['pk-down', function () { kbMove(true, false); }],
     ['pk-xup', function () { kbMove(false, true); }], ['pk-xdown', function () { kbMove(true, true); }],
     ['pk-short', function () { wordAdjust(-1); }], ['pk-long', function () { wordAdjust(1); }],
     ['pk-clear', function () { clearPick('Passage cleared.'); }]
    ].forEach(function (x) {
      $(x[0]).addEventListener('click', function () { if (!d.busy()) x[1](); });
    });

    // ---------- tag it ----------

    function renderTagList() {
      var checked = {};
      $tagList.querySelectorAll('input:checked').forEach(function (i) { checked[i.value] = true; });
      $tagList.textContent = '';
      $tagEmpty.hidden = codes.length > 0;
      codes.forEach(function (c) {
        var row = d.el('div', { 'class': 'check' });
        var id = 'tc-' + c.id;
        var inp = d.el('input', { type: 'checkbox', id: id, value: c.id });
        if (checked[c.id]) inp.checked = true;
        row.appendChild(inp);
        row.appendChild(d.el('label', { 'for': id }, c.name));
        $tagList.appendChild(row);
      });
    }

    function setTagErr(msg) {
      $tagErr.textContent = msg || '';
      $tagErr.hidden = !msg;
    }

    function openTag(origin) {
      if (!file) return;
      if (isMedia() && !syncTimePick(true)) {
        ($timeEnd.getAttribute('aria-invalid') === 'true' ? $timeEnd : $timeStart).focus();
        return;
      }
      if (!pick) {
        sayCoding(isMedia() ? 'Pick a stretch of time first. Enter its start and end times.' : 'Pick a passage first. Drag across the text with the mouse, or click the text and press the Up or Down arrow key.', 'error');
        pickMsgShown = true;
        (isMedia() ? $timeStart : $text).focus({ preventScroll: true });
        return;
      }
      closePassage(false);
      closeCodePassages(false);
      closeCodeEdit(false);
      if ($tag.hidden) tagReturn = origin || document.activeElement;
      tagPick = { start: pick.start, end: pick.end };   // Apply tags this passage, even if the selection changes while the panel is open
      $tag.hidden = false;
      $tagQuote.textContent = isMedia() ? M.rangeLabel(tagPick.start, tagPick.end) + ' (' + M.durationLabel(tagPick.start, tagPick.end) + ')' : LQ + C.shorten(text.slice(tagPick.start, tagPick.end), 600) + RQ;
      setTagErr('');
      d.fieldError($tagNew, null);
      $tagMsg.textContent = '';
      $tagList.textContent = '';   // every tagging starts with nothing ticked
      renderTagList();
      if (typeof $tag.scrollIntoView === 'function') $tag.scrollIntoView({ block: 'nearest' });
      $tagH.focus();
    }

    function closeTag(refocus) {
      if ($tag.hidden) return;
      $tag.hidden = true;
      tagPick = null;
      $tagNew.value = '';
      d.fieldError($tagNew, null);
      setTagErr('');
      if (refocus) {
        var back = tagReturn && document.body.contains(tagReturn) && !tagReturn.disabled ? tagReturn : (isMedia() ? stage() : $text);
        back.focus({ preventScroll: true });
      }
      if (refocus) tagReturn = null;
    }

    $tagCancel.addEventListener('click', function () { if (d.busy()) return; closeTag(true); sayCoding('Coding canceled. Nothing was changed.'); });
    $tag.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') { ev.preventDefault(); if (d.busy()) return; closeTag(true); sayCoding('Coding canceled. Nothing was changed.'); }
    });
    $tagBtn.addEventListener('click', function () { if (!d.busy()) openTag($tagBtn); });

    // Make a new code inside the tagging panel and tick it.
    function existingCode(name) {
      var n = C.cleanName(name);
      for (var i = 0; i < codes.length; i++) if (n && C.sameName(codes[i].name, n)) return codes[i];
      return null;
    }

    function addCodeHere() {
      if (d.busy() || !project) return;
      var have = existingCode($tagNew.value);
      if (have) {   // in this panel, typing a name that exists means "use that code"
        var box0 = document.getElementById('tc-' + have.id);
        if (box0) box0.checked = true;
        d.fieldError($tagNew, null);
        $tagNew.value = '';
        $tagMsg.textContent = '';
        setTimeout(function () { $tagMsg.textContent = 'You already have the code "' + have.name + '", so it is selected.'; }, 50);
        $tagNew.focus();
        return;
      }
      d.guarded(async function () {
        d.fieldError($tagNew, null);
        var r = await d.store().createCode(project.id, $tagNew.value);
        if (r.error) { if (r.codesChanged) await refreshCodes(); d.fieldError($tagNew, r.error); return 'bad'; }
        codes.push(r.code); sortCodes(); indexCodes();
        $tagNew.value = '';
        renderCodebook();
        var box = document.getElementById('tc-' + r.code.id);
        if (box) box.checked = true;
        setTagErr('');
        $tagMsg.textContent = '';
        undo = { kind: 'code', codeId: r.code.id, name: r.code.name, text: 'Added the code "' + r.code.name + '".' };
        showUndo();
        setTimeout(function () { $tagMsg.textContent = 'Code "' + r.code.name + '" added and selected.' + (d.temporary() ? KEEP_NOTE : ''); }, 50);
      }, sayCoding).then(function () { $tagNew.focus(); });
    }
    $tagNewBtn.addEventListener('click', addCodeHere);
    $tagNew.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); addCodeHere(); }   // Enter here adds the code; it does not apply the tags
    });

    $tag.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (d.busy() || !project || !tagPick) return;
      var snap = { start: tagPick.start, end: tagPick.end }, f = file;
      var chosen = [];
      $tagList.querySelectorAll('input:checked').forEach(function (i) { chosen.push(i.value); });
      var typed = $tagNew.value;
      d.guarded(async function () {
        d.fieldError($tagNew, null);
        setTagErr('');
        var have = existingCode(typed);
        if (have) {   // a typed name that is already a code means that code
          if (chosen.indexOf(have.id) === -1) chosen.push(have.id);
          $tagNew.value = '';
        } else if (C.cleanName(typed)) {   // a name typed but not added yet counts as chosen
          var cr = await d.store().createCode(project.id, typed);
          var made = cr.code;
          if (cr.error && cr.codesChanged) {   // another window added this name just now: use that code
            await refreshCodes();
            made = existingCode(typed);
            if (made) { cr = { code: made }; }
          }
          if (cr.error) { d.fieldError($tagNew, cr.error); return 'bad'; }
          if (!codeById[made.id]) { codes.push(made); sortCodes(); indexCodes(); }
          chosen.push(made.id);
          $tagNew.value = '';
          renderCodebook();
          var b = document.getElementById('tc-' + made.id);
          if (b) b.checked = true;
        }
        if (!chosen.length) { setTagErr('Please choose at least one code, or type a new code name.'); return 'bad'; }
        var r = await d.store().addCodings(f.projectId, f.id, chosen, snap);
        if (file !== f) {
          if (r.error) d.lost('The codes were not added to the passage. ' + r.error); else if (sameFile(f)) await reload();
          return 'left';
        }
        if (r.error) { if (r.codesChanged) await refreshCodes(); sayCoding(r.error, 'error'); return 'bad'; }
        var done = r.codings.map(function (c) { return codeById[c.codeId].name; });
        var had = r.skipped.map(function (c) { return c.name; });
        var quote = isMedia() ? M.rangeLabel(r.start, r.end) : LQ + C.shorten(text.slice(r.start, r.end), 60) + RQ;
        var msg;
        if (r.codings.length) {
          applyAdded(r.codings);
          undo = { kind: 'tag', ids: r.codings.map(function (c) { return c.id; }), text: 'Coded ' + quote + ' with ' + C.joinNames(done) + '.' };
          msg = 'Coded ' + quote + ' with ' + C.joinNames(done) + '.' +
            (had.length ? ' ' + C.joinNames(had) + (had.length === 1 ? ' was' : ' were') + ' already on this ' + (isMedia() ? 'stretch of time' : 'passage') + '.' : '') +
            ' You can choose Undo to take it back.' + (d.temporary() ? KEEP_NOTE : '');
        } else {
          msg = 'This ' + (isMedia() ? 'stretch of time' : 'passage') + ' already has ' + C.joinNames(had) + '. Nothing was changed.';
        }
        closeTag(false);
        resume = isMedia() ? null : sentenceSpan(snap);
        if (!isMedia() && pick && pick.start === snap.start && pick.end === snap.end) {   // the passage just tagged is no longer "picked"
          var old = pick;
          pick = null;
          if (old.mode === 'kb') rerenderRange(old.start, old.end);
          dropNativeSelection();
          updateReadout('Nothing picked yet.');
        }
        showUndo();
        sayCoding(msg, r.codings.length ? 'ok' : '');
        return 'ok';
      }, sayCoding).then(function (res) {
        if (file !== f) return;
        if (res === 'bad') {
          var bad = $tagNew.getAttribute('aria-invalid') ? $tagNew : $tagList.querySelector('input') || $tagNew;
          bad.focus();
        } else if (res !== 'ok') {
          if (!$tag.hidden) $tagH.focus();   // a save failed: stay in the panel, nothing was lost
        } else {
          var back = tagReturn && document.body.contains(tagReturn) ? tagReturn : (isMedia() ? stage() : $text);
          back.focus({ preventScroll: true });
          tagReturn = null;
        }
      });
    });

    // The bar under the text: name a code, and the picked passage gets it. Open panels stay as they are, and what was typed stays in the
    // box until it is saved.
    // Is this the transcript on the screen, read again or opened again since?
    function sameFile(f) { return !!file && file.id === f.id; }
    function quickError(msg) { d.fieldError($quickName, msg); $quickMsg.textContent = ''; $quickName.focus({ preventScroll: true }); $('quick-name-err').scrollIntoView({ block: 'nearest' }); }
    $quick.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (d.busy() || !file) return;
      d.fieldError($quickName, null);
      var name = $quickName.value, f = file, snap = pick && { start: pick.start, end: pick.end }, failed = null;
      if (!snap) { quickError('Pick some words in the text first. Then choose Code it.'); pickMsgShown = true; return; }
      if (!C.cleanName(name)) { quickError('Type the name of a code.'); return; }
      d.guarded(async function () {
        var code = existingCode(name), made = null, r;
        if (!code) {
          r = await d.store().createCode(project.id, name);
          if (r.error) { if (r.codesChanged) await refreshCodes(); code = existingCode(name); if (!code) { failed = r.error; return; } }
          else code = made = r.code;
        }
        async function takeBack() { if (made) await d.store().removeCode(made.id).catch(function () {}); }   // no code without its passage
        try { r = await d.store().addCodings(f.projectId, f.id, [code.id], snap); }
        catch (e) { await takeBack(); throw e; }
        if (r.error) {
          await takeBack();
          failed = r.codesChanged ? 'That code was removed in another window. Choose Code it again to make it new.' : r.error;
          if (file === f && r.codesChanged) await refreshCodes();
          return;
        }
        if (file !== f) { if (sameFile(f)) { $quickName.value = ''; await reload(); sayCoding('Coded with ' + code.name + '.', 'ok'); } return; }
        if (made) { codes.push(made); sortCodes(); indexCodes(); }
        $quickName.value = '';
        var quote = LQ + C.shorten(text.slice(r.start, r.end), 60) + RQ;
        if (!r.codings.length) { sayCoding('This passage already has ' + code.name + '. Nothing was changed.'); return; }
        applyAdded(r.codings);
        if (!$pass.hidden) refreshPassagePanel();
        undo = { kind: 'tag', ids: r.codings.map(function (c) { return c.id; }), made: made, text: 'Coded ' + quote + ' with ' + code.name + '.' };
        resume = sentenceSpan(snap);
        if (pick && pick.start === snap.start && pick.end === snap.end) {
          var old = pick;
          pick = null;
          if (old.mode === 'kb') rerenderRange(old.start, old.end);
          dropNativeSelection();
          updateReadout('Nothing picked yet.');
        }
        showUndo();
        sayCoding('Coded ' + quote + ' with ' + code.name + '.' + (made ? ' This is a new code.' : '') + ' You can choose Undo to take it back.' + (d.temporary() ? KEEP_NOTE : ''), 'ok');
      }, function (msg) { failed = msg; }).then(function () {
        if (file !== f && !sameFile(f)) { if (failed) d.lost('The code was not added to the passage. ' + failed); return; }
        if (failed) quickError(failed); else $quickName.focus({ preventScroll: true });
      });
    });
    $quickUndo.addEventListener('click', function () { $undoBtn.click(); });
    // The browser shows only one selection, so the picked words would lose their marking while the person types.
    $quickName.addEventListener('focus', function () {
      if (!pick || pick.mode !== 'mouse') return;
      var S = ensureSents();
      setKbPick({ start: pick.start, end: pick.end, mode: 'kb', A: C.sentenceAt(S, pick.start), F: C.sentenceAt(S, pick.end - 1), custom: true });
    });
    $quickName.addEventListener('input', function () { if ($quickName.getAttribute('aria-invalid')) d.fieldError($quickName, null); });

    // ---------- keeping the codings in step ----------

    function byPlace(a, b) {
      return a.start - b.start || a.end - b.end || (a.created < b.created ? -1 : a.created > b.created ? 1 : (a.id < b.id ? -1 : 1));
    }
    function span(records) {
      var a = Infinity, b = -Infinity;
      records.forEach(function (c) { a = Math.min(a, c.start); b = Math.max(b, c.end); });
      return [a, b];
    }
    function applyAdded(records) {
      records.forEach(function (c) {
        fileCodings.push(c);
        projectCodings.push(c);
        counts[c.codeId] = (counts[c.codeId] || 0) + 1;
      });
      fileCodings.sort(byPlace);
      rebuildBuckets();
      var s = span(records);
      rerenderRange(s[0], s[1]);
      renderCodebook();
      describeAll();   // a passage that had only a memo now has codes
      renderMediaCodings();
    }
    function applyRemoved(records) {
      var gone = {};
      records.forEach(function (c) {
        gone[c.id] = true;
        counts[c.codeId] = Math.max(0, (counts[c.codeId] || 0) - 1);
        var e = document.getElementById('cd-' + c.id);
        if (e) e.remove();
      });
      fileCodings = fileCodings.filter(function (c) { return !gone[c.id]; });
      projectCodings = projectCodings.filter(function (c) { return !gone[c.id]; });
      rebuildBuckets();
      var s = span(records);
      rerenderRange(s[0], s[1]);
      renderCodebook();
      describeAll();   // a passage left with only a memo is described as such
      renderMediaCodings();
    }

    // ---------- a coded passage: see its codes, remove one ----------

    function openPassage(mark) {
      if (d.busy() || !file) return;
      var spans = [], seen = {};
      function add(s) { if (!seen[spanKey(s)]) { seen[spanKey(s)] = true; spans.push({ start: s.start, end: s.end }); } }
      (mark.getAttribute('data-ids') || '').split(' ').forEach(function (id) { if (byId[id]) add(byId[id]); });
      (mark.getAttribute('data-memos') || '').split(' ').forEach(function (k) { if (memoByKey[k]) add(memoByKey[k]); });
      if (!spans.length) return;
      // A leftover space or full stop can be clicked but is not a stop for the keyboard: go back to its passage, not to the next one.
      openPassageSpans(spans, mark.hasAttribute('tabindex') ? Number(mark.dataset.s) : spans[0].start, false);
    }

    // Show the panel for these passages. focusMemo: put focus in the memo box (a person who chose Write a memo wants to type).
    function openPassageSpans(spans, returnOff, focusMemo, returnTo) {
      closeTag(false);
      closeCodePassages(false);
      closeCodeEdit(false);
      passSpans = spans;
      passReturn = returnTo || returnOff;
      $pass.hidden = false;
      renderPassageList();
      if (typeof $pass.scrollIntoView === 'function') $pass.scrollIntoView({ block: 'nearest' });
      var box = focusMemo ? $passMemos.querySelector('textarea') : null;
      if (box) { box.closest('details').open = true; box.focus(); } else $passH.focus();
    }

    // A passage stays in the panel while it has a code, a memo, or text typed for a memo.
    function prunePassSpans() {
      var coded = codedKeys();
      passSpans = passSpans.filter(function (s) { return coded[spanKey(s)] || memoByKey[spanKey(s)] || d.hasDraft(draftKey(s)); });
    }
    function refreshPassagePanel() { prunePassSpans(); renderPassageList(); }

    function renderPassageList() {
      var keys = {};
      passSpans.forEach(function (s) { keys[spanKey(s)] = true; });
      passIds = fileCodings.filter(function (c) { return keys[spanKey(c)]; }).map(function (c) { return c.id; });
      $passList.textContent = '';
      $passMemos.textContent = '';
      var oldQ = $pass.querySelector('#passage-quote');
      if (oldQ) oldQ.remove();
      if (!passSpans.length) { closePassage(true); return; }
      if (passSpans.length === 1) {   // one passage: show its words once, above its memo and its codes
        var q = d.el('blockquote', { id: 'passage-quote' }, isMedia() ? passageLabel(passSpans[0]) : LQ + C.shorten(text.slice(passSpans[0].start, passSpans[0].end), 160) + RQ);
        $passMemos.parentNode.insertBefore(q, $passMemos);
      }
      // One memo box for each passage, whatever codes it has.
      passSpans.forEach(function (s) {
        var words = passageLabel(s, 40), many = passSpans.length > 1;
        var rec = memoByKey[spanKey(s)];
        var what = isMedia() ? 'stretch ' + words : 'passage ' + LQ + words + RQ;
        var pm = d.memoBox({ id: 'pm-' + s.start + '-' + s.end, key: draftKey(s),
          label: many ? 'Memo on the ' + what : (isMedia() ? 'Memo on this stretch of time' : 'Memo on this passage'), value: rec ? rec.memo : '',
          describedBy: 'pm-hint', rows: 3, summary: many ? 'Memo on the ' + what : (isMedia() ? 'Memo on this stretch of time' : 'Memo on this passage'),
          saveLabel: many ? 'Save memo on the ' + what : (isMedia() ? 'Save memo on this stretch of time' : 'Save memo on this passage'),
          onSave: function (t, box) { savePassageMemo(s, t, box); } });
        $passMemos.appendChild(pm.root);
      });
      $passNoCodes.hidden = passIds.length > 0;
      $passH.textContent = passSpans.length > 1 ? (isMedia() ? 'These stretches of time' : 'These passages') : (isMedia() ? 'This stretch of time' : 'This passage');
      var shown = {};
      var same = passSpans.length === 1;
      passIds.forEach(function (id) {
        var c = byId[id], n = codeById[c.codeId], name = n ? n.name : 'a code';
        var li = d.el('li', { 'data-coding-id': c.id });
        li.appendChild(d.el('span', { 'class': 'name' }, name));
        if (!same) {   // several passages: each wording once, later codes on the same words point back to it
          if (shown[c.text]) li.appendChild(d.el('p', { 'class': 'hint' }, 'Same words as above.'));
          else { shown[c.text] = true; li.appendChild(d.el('blockquote', {}, LQ + C.shorten(c.text, 160) + RQ)); }
        }
        var b = d.el('button', { type: 'button', 'class': 'plain' }, 'Remove code ' + name + (isMedia() ? ' from this stretch' : ' from this passage'));
        b.addEventListener('click', function () { removeOne(c.id); });
        li.appendChild(b);
        $passList.appendChild(li);
      });
    }

    // The coded passage that holds offset off, or the next one after it. The pieces may have been
    // split differently since the person opened the panel.
    function markNear(off, codingId) {
      var els = $text.querySelectorAll('mark.coded[tabindex]'), after = null;
      for (var i = 0; i < els.length; i++) {
        if (codingId && (els[i].getAttribute('data-ids') || '').split(' ').indexOf(codingId) === -1) continue;
        var st = Number(els[i].dataset.s);
        if (st <= off && off < st + els[i].textContent.length) return els[i];
        if (st > off && !after) after = els[i];
      }
      return after;
    }

    // A passage from an answer: it is picked, so it can be tagged or get a memo right away.
    function jumpToPlace(p) {
      if (isMedia() || p.start >= p.end || text.slice(p.start, p.end) !== p.text) { sayCoding('Those words were changed in this transcript, so the passage could not be found.', 'error'); return false; }
      var S = ensureSents();
      setKbPick({ start: p.start, end: p.end, mode: 'kb', A: C.sentenceAt(S, p.start), F: C.sentenceAt(S, p.end - 1), custom: true }, 'This is the passage from ' + (p.from || 'your answer') + '. It is picked, so you can code it or write a memo.');
      $text.focus({ preventScroll: true });
      var e = $text.querySelector('.picked');
      if (e) e.scrollIntoView({ block: 'center' });
      return true;
    }
    function jumpBy(jump) { return jump.place ? jumpToPlace(jump.place) : jumpTo(jump.coding); }

    function jumpTo(codingId) {
      var c = typeof codingId === 'string' && Object.prototype.hasOwnProperty.call(byId, codingId) ? byId[codingId] : null;
      if (isMedia()) {
        if (!c) { sayCoding('That coded stretch could not be found in this recording. It may have been removed.', 'error'); return false; }
        if (!file.missing) player().currentTime = c.start;
        openPassageSpans([{ start: c.start, end: c.end }], c.start, false, stage());
        var mediaCode = codeById[c.codeId];
        sayCoding(mediaCode ? 'Moved to the stretch coded with "' + mediaCode.name + '".' : 'Moved to the coded stretch.', 'ok');
        return true;
      }
      var m = c ? markNear(c.start, c.id) : null;
      if (!m) { sayCoding('That coded passage could not be found in this transcript. It may have been removed.', 'error'); return false; }
      m.focus({ preventScroll: true });
      if (typeof m.scrollIntoView === 'function') m.scrollIntoView({ block: 'center' });
      var n = c && codeById[c.codeId];
      sayCoding(n ? 'Moved to the passage coded with "' + n.name + '".' : 'Moved to the coded passage.', 'ok');
      return true;
    }

    function closePassage(refocus) {
      if ($pass.hidden) return;
      var drafted = passSpans.filter(function (s) { return d.hasDraft(draftKey(s)); });
      var mediaDraft = isMedia();
      if (drafted.length) sayCoding('A memo on this ' + (mediaDraft ? 'stretch of time' : 'passage') + ' is not saved yet. It is kept for now.' + (drafted.some(function (s) { return !memoByKey[spanKey(s)] && !fileCodings.some(function (c) { return spanKey(c) === spanKey(s); }); }) ? (mediaDraft ? ' To get back to it, enter the same times and choose Write a memo for this stretch.' : ' To get back to it, pick the same words and choose Write a memo for this passage.') : ''));
      $pass.hidden = true;
      $passList.textContent = ''; $passMemos.textContent = '';
      if (refocus) {
        var m = passReturn && passReturn.nodeType && document.body.contains(passReturn) ? passReturn : (isMedia() ? null : (passReturn != null ? markNear(passReturn) : null));
        (m || (isMedia() ? stage() : $text)).focus({ preventScroll: true });
      }
      passReturn = null;
      passIds = []; passSpans = [];
    }
    function closePassageByPerson() { closePassage(true); }
    $passClose.addEventListener('click', function () { if (!d.busy()) closePassageByPerson(); });
    $pass.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') { ev.preventDefault(); if (!d.busy()) closePassageByPerson(); return; }
      if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && !ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && !d.busy()) {
        if (isMedia() || /^(TEXTAREA|INPUT)$/.test(ev.target.tagName)) return;   // in a memo, the arrows move between its lines
        // Up or Down in the codes box: close it and carry on picking from the passage it showed
        ev.preventDefault();
        var shown = passSpans.slice(), S = ensureSents();
        closePassage(false);
        if (!shown.length || !S.length) { $text.focus({ preventScroll: true }); return; }
        var a = Infinity, b = -Infinity;
        shown.forEach(function (c) { a = Math.min(a, c.start); b = Math.max(b, c.end); });
        if (pick) { var old = pick; pick = null; dropNativeSelection(); if (old.mode === 'kb') rerenderRange(old.start, old.end); }
        resume = { lo: C.sentenceAt(S, a), hi: C.sentenceAt(S, b - 1) };
        kbMove(ev.key === 'ArrowDown', false, null);
        $text.focus({ preventScroll: true });
      }
    });

    $codePassClose.addEventListener('click', function () { if (!d.busy()) closeCodePassages(true); });
    $codePass.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') { ev.preventDefault(); if (!d.busy()) closeCodePassages(true); }
    });

    $text.addEventListener('click', function (ev) {
      var m = ev.target.closest ? ev.target.closest('mark.coded') : null;
      var sel = window.getSelection();
      if (!m && !ev.target.closest('button, textarea') && sel && sel.isCollapsed && $text.contains(sel.anchorNode)) clicked = domToOffset(sel.anchorNode, sel.anchorOffset);
      if (!m || !$text.contains(m)) return;
      if (sel && !sel.isCollapsed) return;   // the person was dragging to pick text, not clicking a passage
      openPassage(m);
    });

    function patchMemo(s, rec) {   // swap this passage's memo record in or out, and redraw its marks
      fileMemos = fileMemos.filter(function (m) { return spanKey(m) !== spanKey(s); });
      if (rec) fileMemos.push(rec);
      indexMemos();
      rebuildBuckets();
      rerenderRange(s.start, s.end);
      describeAll();
      renderMediaCodings();
    }

    function savePassageMemo(s, text, box) {
      if (d.busy() || !file) return;
      d.guarded(async function () {
        box.setError(null);
        // The words on screen: another tab may have corrected them since.
        var r = await d.store().setPassageMemo(project.id, file.id, s.start, s.end, text, isMedia() ? {} : { expect: passageWords(s) });
        if (r.error) {
          if (r.refused === 'changed') { await reload(); sayCoding(r.error, 'error'); return; }
          if (r.gone) { sayCoding(r.error, 'error'); return; }
          box.setError(r.error);
          return 'bad';
        }
        if (r.unchanged) { box.setValue(r.memo ? r.memo.memo : ''); sayCoding('The memo has not changed, so nothing was saved.'); return; }
        patchMemo(s, r.memo);
        box.setValue(r.memo ? r.memo.memo : '');
        var memoSubject = isMedia() ? 'this stretch of time' : 'the passage';
        undo = { kind: 'pmemo', fileId: file.id, span: { start: s.start, end: s.end }, beforeRecord: r.beforeRecord,
          text: (r.memo ? 'Saved' : 'Cleared') + ' the memo on ' + memoSubject + '.' };
        showUndo();
        sayCoding(savedMsg('Memo on ' + memoSubject, r.memo ? 'changed' : 'cleared') + ' You can choose Undo to take it back.', 'ok');
      }, sayCoding).then(function (res) { if (res === 'bad') box.area.focus(); else box.button.focus(); });
    }

    // Write a memo for the picked passage, even if it has no code yet.
    $memoBtn.addEventListener('click', function () {
      if (d.busy() || !file) return;
      if (isMedia() && !syncTimePick(true)) {
        ($timeEnd.getAttribute('aria-invalid') === 'true' ? $timeEnd : $timeStart).focus();
        return;
      }
      if (!pick) {
        sayCoding(isMedia() ? 'Pick a stretch of time first. Enter its start and end times.' : 'Pick a passage first. Drag across the text with the mouse, or click the text and press the Up or Down arrow key.', 'error');
        pickMsgShown = true;
        (isMedia() ? $timeStart : $text).focus({ preventScroll: true });
        return;
      }
      openPassageSpans([{ start: pick.start, end: pick.end }], pick.start, true);
    });

    function removeOne(id) {
      if (d.busy()) return;
      var c = byId[id];
      if (!c) return;
      var name = codeById[c.codeId] ? codeById[c.codeId].name : 'the code';
      d.guarded(async function () {
        var r = await d.store().removeCodings([id]);
        if (r.error) { sayCoding(r.error, 'error'); return; }
        applyRemoved(r.codings);
        var what = isMedia() ? 'stretch of time' : 'passage';
        undo = { kind: 'remove', records: r.codings, name: name, text: 'Removed ' + name + ' from the ' + what + '.' };
        showUndo();
        var kept = memoByKey[spanKey(c)];
        refreshPassagePanel();
        sayCoding('Removed "' + name + '" from the ' + what + '.' + (kept ? ' The memo stays with the ' + what + '.' : '') + ' You can choose Undo to put it back.', 'ok');
        return 'removed';
      }, sayCoding).then(function (res) { if (res === 'removed') $undoBtn.focus(); });
    }

    // ---------- undo: stays until the next change ----------

    function showUndo() {
      if (!undo || undo.kind !== 'line') linked.clearSaved();   // that note's Undo is gone with this one
      $quickUndo.hidden = !undo;
      if (!undo) { $undo.hidden = true; $undoText.textContent = ''; $undoBtn.removeAttribute('aria-label'); return; }
      $undoText.textContent = 'You can undo your last change.';   // the message above says what it was; the button's label repeats it for a screen reader
      $undoBtn.setAttribute('aria-label', 'Undo: ' + undo.text);
      $undo.hidden = false;
    }
    function clearUndo() { undo = null; showUndo(); }

    $undoBtn.addEventListener('click', function () {
      if (d.busy() || !undo) return;
      var u = undo;
      d.guarded(async function () {
        var focusAt = null, msg;
        if (u.kind === 'line') {
          var head = 'passage:' + u.fileId + ':';
          if (d.draftKeys().some(function (k) { return k.indexOf(head) === 0; })) {
            sayCoding('You have a memo on a passage that is not saved yet. Save that memo first, then choose Undo.', 'error');
            return;
          }
          var rl = await d.store().undoEditLine(u.rec);
          clearUndo();
          if (rl.error) { sayCoding(rl.error, 'error'); return; }
          await reload();
          if (d.changed) d.changed(u.fileId);
          sayCoding('Undone. The line is back as it was.' + (d.temporary() ? KEEP_NOTE : ''), 'ok');
          return { line: u.line };
        }
        if (u.kind === 'code') {
          var r0 = await d.store().removeCode(u.codeId);
          if (r0.error) { clearUndo(); sayCoding(r0.error, 'error'); return; }
          codes = codes.filter(function (c) { return c.id !== u.codeId; }); indexCodes();
          d.dropDraft('code:' + u.codeId);
          renderCodebook();
          msg = 'Undone. The code "' + u.name + '" is removed from the codebook.';
          focusAt = 'codes';
        } else if (u.kind === 'delcode' || u.kind === 'merge') {
          var rc = u.kind === 'merge' ? await d.store().restoreMerge(u.rec) : await d.store().restoreCode(u.rec);
          clearUndo();
          var drawn = await reread();
          if (drawn && !rc.error) followCodeEdit();
          if (rc.error) { sayCoding(rc.error, 'error'); return 'codes'; }
          if (!drawn) { sayCoding(restoredMsg(rc, u.rec.code.name) + ' ' + STALE, 'error'); return 'codes'; }
          msg = restoredMsg(rc, u.rec.code.name);
          focusAt = { code: rc.code.id };
        } else if (u.kind === 'edit') {
          var re = await d.store().updateCode(u.id, u.before);
          if (re.error) { if (re.codesChanged) await refreshCodes(); clearUndo(); sayCoding(re.error, 'error'); return; }
          putCode(re.code);
          if (!$ce.hidden && ceCodeId === u.id) { fillCodeEdit(re.code); }
          msg = 'Undone. ' + u.done;
          focusAt = { edit: u.id, memo: u.focus === 'memo' };
        } else if (u.kind === 'pmemo') {
          var rp = await d.store().setPassageMemo(project.id, u.fileId, u.span.start, u.span.end, null, { record: u.beforeRecord });
          if (rp.error) { clearUndo(); sayCoding(rp.error, 'error'); return; }
          patchMemo(u.span, rp.memo);
          msg = 'Undone. The memo on ' + (isMedia() ? 'this stretch of time' : 'the passage') + ' is back as it was.';
          focusAt = { passage: u.span.start + '-' + u.span.end };
        } else if (u.kind === 'suggest') {
          var rs = await suggest.undo(u.what);
          if (rs.error) { clearUndo(); sayCoding(rs.error, 'error'); return; }
          msg = rs.message;
          focusAt = 'suggestion';
        } else if (u.kind === 'tag') {
          var r = await d.store().removeCodings(u.ids);
          if (r.error) {
            if (u.made) await d.store().removeCode(u.made.id);   // refused if something else has it by now
            await refreshCodes(); clearUndo(); sayCoding(r.error, 'error');
            return 'text';
          }
          applyRemoved(r.codings);
          msg = 'Undone. The codes are removed from the ' + (isMedia() ? 'stretch of time' : 'passage') + '.';
          if (u.made && !(await d.store().removeCode(u.made.id)).error) {   // the code was new with this tag, and nothing else has it
            codes = codes.filter(function (c) { return c.id !== u.made.id; }); indexCodes();
            d.dropDraft('code:' + u.made.id);
            renderCodebook();
            msg = 'Undone. The new code "' + u.made.name + '" is removed.';
          }
        } else {
          var r2 = await d.store().restoreCodings(u.records);
          if (r2.error) { if (r2.codesChanged) await refreshCodes(); clearUndo(); sayCoding(r2.error, 'error'); return; }
          applyAdded(r2.codings);   // only what was really put back, so the counts match storage
          focusAt = u.records[0].start;
          msg = 'Undone. "' + u.name + '" is back on the ' + (isMedia() ? 'stretch of time' : 'passage') + '.';
        }
        clearUndo();
        if (!$pass.hidden) { if (u.kind === 'pmemo') renderPassageList(); else refreshPassagePanel(); }
        sayCoding(msg + (d.temporary() ? KEEP_NOTE : ''), 'ok');
        return focusAt == null ? 'text' : focusAt;
      }, sayCoding).then(function (res) {
        if (res === undefined) return;
        if (res === 'codes') { $codeName.focus(); return; }
        if (res === 'suggestion') { suggest.focus(); return; }
        if (res && typeof res === 'object') {
          var target = null;
          if (res.line !== undefined) { linked.focusLine(res.line); return; }
          if (res.code) target = codeButton(res.code);
          if (res.edit) target = (res.memo && ceMemoBox && !$ce.hidden) ? ceMemoBox.area : (!$ce.hidden ? $ceName : editButton(res.edit));
          else if (res.passage) {
            var ta = document.getElementById('pm-' + res.passage);
            if (ta && !$pass.hidden) { ta.closest('details').open = true; target = ta; }
          }
          (target || $codeName).focus({ preventScroll: true });
          return;
        }
        var m = !isMedia() && typeof res === 'number' ? markNear(res) : null;
        (m || (isMedia() ? stage() : $text)).focus({ preventScroll: true });
      });
    });

    // ---------- hover and focus: show a passage's codes ----------

    function showTip(m) {
      var names = [];
      (m.getAttribute('data-ids') || '').split(' ').forEach(function (id) {
        var c = byId[id], n = c && codeById[c.codeId];
        if (n && names.indexOf(n.name) === -1) names.push(n.name);
      });
      var hasMemo = m.classList.contains('has-memo');
      var memoOnly = !names.length && m.getAttribute('data-memos');
      if (!names.length && !memoOnly) return;
      $tip.textContent = memoOnly ? 'A memo, and no codes. Click or press Enter to open it.' : 'Codes: ' + names.join(', ') + (hasMemo ? ', and a memo' : '') + '. Click or press Enter to see them or remove one.';
      $tip.hidden = false;
      var r = m.getBoundingClientRect();
      $tip.style.top = Math.min(window.innerHeight - 70, r.bottom + 4) + 'px';
      $tip.style.left = Math.max(8, Math.min(window.innerWidth - 330, r.left)) + 'px';
    }
    function hideTip() { $tip.hidden = true; }
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') hideTip(); });
    function markOf(t) { return t.closest ? t.closest('mark.coded') : null; }
    $text.addEventListener('mouseover', function (ev) { var m = markOf(ev.target); if (m) showTip(m); });
    $text.addEventListener('mouseout', function (ev) { if (markOf(ev.target)) hideTip(); });
    $text.addEventListener('focusin', function (ev) { var m = markOf(ev.target); if (m) showTip(m); });
    $text.addEventListener('focusout', hideTip);
    // Going to a passage with the keyboard can scroll the page: its label then follows it. A label shown for the mouse goes away.
    window.addEventListener('scroll', function () {
      var m = !$tip.hidden && markOf(document.activeElement);
      if (m && $text.contains(m)) showTip(m); else hideTip();
    }, { passive: true });

    // ---------- opening and leaving ----------

    // The words of the transcript on screen changed. Read it again and redraw in place, so the screen does not move.
    async function reload() {
      if (!file || isMedia()) return;
      var f = file, pr = project, store = d.store();
      var got = await Promise.all([store.getFile(f.id), store.listCodes(pr.id), store.listFileCodings(f.id), store.listCodings(pr.id), store.listPassageMemos(f.id)]);
      if (file !== f || !got[0]) return;
      var open = !$pass.hidden && !isMedia(), typing = $passMemos.contains(document.activeElement) && document.activeElement.id;
      var moved = rekeyDrafts(f.id, text, got[0].text);
      var spans = open ? passSpans.map(function (s) { return moved.place(s); }) : [];
      closeTag(false); closeCodePassages(false);
      if (open) { $pass.hidden = true; passSpans = []; passIds = []; } else closePassage(false);
      if (!undo || (undo.kind !== 'delcode' && undo.kind !== 'merge')) clearUndo();   // what it remembers may point at places that have moved (a deleted or merged code is followed to them)
      dropNativeSelection();
      file = got[0]; text = file.text; paras = C.paragraphs(text); sents = null;
      pick = null; resume = clicked = null; pendingSync = false;
      codes = got[1]; indexCodes();
      fileCodings = got[2];
      projectCodings = got[3]; counts = C.countByCode(got[3]);
      fileMemos = got[4]; indexMemos();
      fileById[file.id] = file;
      rebuildBuckets();
      describeAll();
      renderCodebook();
      updateReadout();
      if (paras.length === paraEls.length && !$text.hasAttribute('aria-busy')) for (var i = 0; i < paras.length; i++) renderPara(i);
      else paint();
      linked.update();
      suggest.textChanged();
      if (d.textChanged) d.textChanged(file);
      showDrafted(spans);
      var box = typing && !$pass.hidden ? $passMemos.querySelector('textarea') : null;
      if (box) { box.closest('details').open = true; box.focus(); }
      return moved.note;
    }

    // Words typed for a memo stay in front of the person, on the passage as it is now.
    function showDrafted(spans) {
      if (!spans.some(function (s) { return d.hasDraft(draftKey(s)); })) return;
      passSpans = spans;
      passReturn = spans[0].start;
      $pass.hidden = false;
      refreshPassagePanel();
    }

    function passageWords(s) { return text.slice(s.start, s.end); }

    // Memos typed and not saved are remembered by where their passage is. When the words have changed, carry them to
    // where the passage is now, or to its whole line if its words are gone.
    // Returns { place({ start, end }) -> the passage now, note: what to tell the person }.
    function rekeyDrafts(fileId, was, now) {
      var oldParas = C.paragraphs(was), newParas = C.paragraphs(now), lost = [], kept = false;
      function place(s) {
        var to = was === now ? s : MarginSpeech.movePassage(was, now, s);
        if (to) return { start: to.start, end: to.end };
        var i = 0;
        while (i < oldParas.length - 1 && oldParas[i + 1].start <= s.start) i++;
        var p = newParas[Math.min(i, newParas.length - 1)];
        return { start: p.start, end: p.end };
      }
      if (was !== now) {
        var head = 'passage:' + fileId + ':', next = {};
        d.draftKeys().forEach(function (k) {
          if (k.indexOf(head) !== 0) return;
          var at = k.slice(head.length).split(':'), s = { start: Number(at[0]), end: Number(at[1]) };
          var to = place(s), key = head + to.start + ':' + to.end;
          if (MarginSpeech.movePassage(was, now, s)) kept = true; else lost.push(to);
          next[key] = next[key] === undefined ? d.getDraft(k) : next[key] + '\n\n' + d.getDraft(k);
          d.dropDraft(k);
        });
        Object.keys(next).forEach(function (k) { d.setDraft(k, next[k]); });
      }
      return { place: place, lost: lost, note: lost.length ? ' Words you had typed a memo about were changed, so that memo, not saved yet, is now on the whole line.' :
        kept ? ' The memo you had not saved is still here.' : '' };
    }

    var linked = root.MarginLinked.create({
      el: d.el, fieldError: d.fieldError, busy: d.busy, guarded: d.guarded, store: d.store,
      getDraft: d.getDraft, setDraft: d.setDraft, dropDraft: d.dropDraft, draftKeys: d.draftKeys,
      say: function (msg, kind) { sayCoding(msg, kind); },
      file: function () { return file; }, paras: function () { return paras; }, text: function () { return text; },
      paraEls: function () { return paraEls; }, offsetAt: domToOffset, pick: function () { return pick; },
      reload: reload,
      savedNote: function () { return d.temporary() ? 'Line changed on this page only.' + KEEP_NOTE : 'Line saved.'; },
      undo: function () { $undoBtn.click(); },
      edited: function (fileId, rec, line) {
        undo = { kind: 'line', fileId: fileId, rec: rec, line: line, text: 'Corrected a line.' };
        showUndo();
        sayCoding(savedMsg('Line', 'changed') + ' You can choose Undo to take it back.', 'ok');
        if (d.changed) d.changed(fileId);
      }
    });

    // The passage of the suggestion on screen is boxed in the text. scroll: true shows it if the text is beside the tools; 'far' always.
    function setHint(r, scroll) {
      var old = hint;
      hint = r && r.start < r.end ? { start: r.start, end: r.end } : null;
      if (old && !(hint && hint.start === old.start && hint.end === old.end)) rerenderRange(old.start, old.end);
      if (!hint) return;
      if (!old || hint.start !== old.start || hint.end !== old.end) rerenderRange(hint.start, hint.end);
      if (!scroll || (scroll !== 'far' && !window.matchMedia('(min-width: 60rem)').matches)) return;
      var e = $text.querySelector('.hinted'), b = e && e.getBoundingClientRect();
      if (b && (scroll === 'far' || b.top < root.MarginShell.top() + 60 || b.bottom > root.MarginShell.bottom() - 60)) e.scrollIntoView({ block: 'center' });
    }
    var suggest = root.MarginSuggestUI.create({
      el: d.el, busy: d.busy, guarded: d.guarded, store: d.store, fieldError: d.fieldError, temporary: d.temporary, say: sayCoding, ai: d.ai,
      project: function () { return project; }, file: function () { return file; }, text: function () { return text; }, sents: ensureSents,
      pick: function () { return pick; }, codes: function () { return codes; }, codings: function () { return fileCodings; }, hint: setHint,
      added: function (coding, code) {
        if (code && !codeById[code.id]) { codes.push(code); sortCodes(); indexCodes(); }
        else if (coding && !codeById[coding.codeId]) { d.store().listCodes(project.id).then(function (all) { if (project) { codes = all; indexCodes(); renderCodebook(); describeAll(); } }); }   // made in another window
        if (coding) applyAdded([coding]); else renderCodebook();
      },
      removed: function (coding, codeId) {
        if (codeId) { codes = codes.filter(function (c) { return c.id !== codeId; }); indexCodes(); d.dropDraft('code:' + codeId); }
        if (coding) applyRemoved([coding]); else renderCodebook();
      },
      undo: function (what, words) { undo = what ? { kind: 'suggest', what: what, text: words } : null; showUndo(); },
      focusText: function () { $text.focus({ preventScroll: true }); }
    });

    var seen = Object.create(null);   // by transcript: the text its unsaved passage memos were typed against

    function leave() {
      if (file && !isMedia()) seen[file.id] = text;
      var keptAi = suggest.leave();
      hint = null;
      var keptLine = linked.leave();   // first: it looks at the transcript still on screen
      var kept = '';
      if (!$ce.hidden && ceCodeId && d.hasDraft('code:' + ceCodeId)) kept = 'Your memo on a code is not saved yet. It is kept for now.';
      else if (!$pass.hidden && file && passSpans.some(function (s) { return d.hasDraft(draftKey(s)); })) kept = 'Your memo on ' + (isMedia() ? 'this stretch of time' : 'a passage') + ' is not saved yet. It is kept for now.';
      paintToken++;
      clearTimeout(readoutTimer);
      stretch = null; clearTimeout(stopTimer); pendingSync = false;
      [$audio, $video].forEach(function (p) { p.pause(); p.removeAttribute('src'); p.removeAttribute('aria-label'); p.load(); p.hidden = true; });
      if (mediaUrl) { URL.revokeObjectURL(mediaUrl); mediaUrl = null; }
      $mediaList.textContent = ''; $mediaPosition.textContent = ''; $mediaView.hidden = true; $mediaBox.hidden = true; $timePick.hidden = true; $('media-gone').hidden = true; $('media-gone-name').textContent = '';
      $timeStart.value = ''; $timeEnd.value = ''; timeError(null);
      $text.textContent = '';
      $text.removeAttribute('aria-busy');
      $descs.textContent = '';
      project = null; file = null; text = ''; paras = []; paraEls = []; buckets = []; sents = null;
      codes = []; codeById = {}; fileCodings = []; projectCodings = []; fileById = {}; byId = {}; counts = {};
      pick = null; resume = clicked = null; tagPick = null; pickMsgShown = false; undo = null; tagReturn = null; passReturn = null; passIds = []; passSpans = []; fileMemos = []; memoByKey = {};
      codePassCodeId = null; codePassReturn = null; pendingJump = null;
      ceCodeId = null; ceReturn = null; ceMemoBox = null; ceOpened = null; $ceMemoHolder.textContent = ''; $ce.hidden = true;
      hideDelete(); hideMerge();
      $passMemos.textContent = '';
      var quote = $pass.querySelector('#passage-quote');
      if (quote) quote.remove();
      $tag.hidden = true; $pass.hidden = true; $codePass.hidden = true; $codePassList.textContent = ''; $tip.hidden = true;
      $tagNew.value = ''; setTagErr('');
      clearTimeout(msgTimer); $msg.textContent = ''; $msg.className = ''; $quickMsg.textContent = '';
      clearTimeout(codeMsgTimer); $codeMsg.textContent = ''; $codeName.value = ''; $tagMsg.textContent = '';
      d.fieldError($codeName, null);
      $quickName.value = ''; $quickCodes.textContent = ''; d.fieldError($quickName, null);
      $('book-none').hidden = true;
      showUndo();
      $live.textContent = 'Nothing picked yet.';
      return [kept || keptLine, keptAi].filter(Boolean).join(' ');
    }

    // marginQDA itself changed words of a transcript (Fix a word), and knows where: memos typed and not saved go to exactly that place.
    // saved: the saved memos just before. Where passages became one, what is typed is shown in place of the saved memo there, so it
    // takes in the words of the other memos: saving it then loses nothing.
    function wordsFixed(fileId, was, edits, saved) {
      if (seen[fileId] !== was) return;
      var head = 'passage:' + fileId + ':', typed = [], own = {}, next = {};
      d.draftKeys().forEach(function (k) {
        if (k.indexOf(head) !== 0) return;
        var at = k.slice(head.length).split(':');
        own[k] = true;
        typed.push({ start: Number(at[0]), end: Number(at[1]), words: d.getDraft(k), typed: true });
      });
      saved.forEach(function (m) { if (!own[head + m.start + ':' + m.end]) typed.push({ start: m.start, end: m.end, words: m.memo }); });
      typed.sort(function (a, b) { return a.start - b.start || a.end - b.end; });
      var r = root.MarginWords.apply(was, null, [], typed, edits);
      Object.keys(own).forEach(function (k) { d.dropDraft(k); });
      r.memos.forEach(function (m) { var k = head + m.start + ':' + m.end; (next[k] = next[k] || []).push(m); });
      Object.keys(next).forEach(function (k) {
        if (next[k].some(function (m) { return m.typed; })) d.setDraft(k, next[k].map(function (m) { return m.words; }).filter(Boolean).join('\n\n'));
      });
      seen[fileId] = r.text;
    }

    function sizeOf(bytes) { return bytes < 1e6 ? Math.max(1, Math.round(bytes / 1e3)).toLocaleString() + ' KB' : (bytes / 1e6).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' MB'; }

    // The parts of the screen that depend on whether the sound of a recording is here.
    function stageFor(f) {
      var media = M.isMedia(f);
      $('media-gone').hidden = !(media && f.missing);
      $('time-start-now').hidden = $('time-end-now').hidden = !!f.missing;
      if (media && f.missing) { $('media-gone-name').textContent = 'The original file is "' + f.name + '", ' + M.lengthLabel(f.duration) + ' long, ' + sizeOf(f.bytes) + '.'; d.fieldError($('media-gone-in'), null); }
      $pickHelp.textContent = media && f.missing ? 'Type the start and end times.' : media ? 'Play the recording and pause where you want to start or end, or type the times.' : 'Drag across the text. Or click the text, press Up and Down to move by sentence, hold Shift to add sentences, and press Enter to code.';
      if (media && f.missing) $mediaPosition.textContent = 'Recording length: ' + M.lengthLabel(f.duration) + '.';
      else if (media) {
        mediaUrl = URL.createObjectURL(f.blob);
        var p = player();
        p.hidden = false;
        p.src = mediaUrl;
        p.setAttribute('aria-label', (f.kind === 'video' ? 'Video recording: ' : 'Audio recording: ') + f.name);
        $mediaPosition.textContent = 'Recording length: ' + M.lengthLabel(f.duration) + '.';
      }
    }

    // The sound of the recording on screen was put back, here or in another tab. Only the player comes in: nothing that is being typed
    // is touched. Resolves to true if it did.
    async function recordingBack() {
      var f = file, got = f && f.missing ? await d.store().getFile(f.id) : null;
      if (!got || got.missing || file !== f) return false;
      var inside = $('media-gone').contains(document.activeElement);
      file = got; fileById[got.id] = got;
      stageFor(got);
      renderMediaCodings();
      if (inside) player().focus();
      return true;
    }

    function index(list) { projectCodings = list; counts = C.countByCode(list); }

    // The codebook on its own. There is no file, so nothing can be picked or tagged. Returns false if the screen changed while waiting.
    async function openBook(proj, stale) {
      leave();
      var store = d.store(), got = await Promise.all([store.listCodes(proj.id), store.listCodings(proj.id), store.listFiles(proj.id)]);
      if (stale()) return false;
      project = proj;
      codes = got[0]; indexCodes();
      index(got[1]);
      fileById = {};
      got[2].forEach(function (f) { fileById[f.id] = f; });
      $codeEmpty.textContent = 'Your codebook is empty. Type a name above and choose Add code. To code words, open a transcript.';
      $('code-hint').textContent = 'Choose a code name to see every passage coded with it, in all project files.';
      $('book-none').hidden = false;
      $quick.hidden = true;
      $book.open = true;
      renderCodebook();
      return true;
    }

    // Load the codes and codings, then draw. Returns false if the screen changed while waiting.
    async function open(proj, f, stale, jump) {
      leave();
      var store = d.store();
      var from = !M.isMedia(f) && f.timing && f.timing.recordingId;
      var got = await Promise.all([store.listCodes(proj.id), store.listFileCodings(f.id), store.listCodings(proj.id), store.listFiles(proj.id), store.listPassageMemos(f.id),
        from ? store.getFile(from) : null]);
      if (stale()) return false;
      var recording = got[5] && got[5].projectId === proj.id && M.isMedia(got[5]) ? got[5] : null;
      project = proj; file = f;
      var media = isMedia();
      var moved = !media && seen[f.id] !== undefined && seen[f.id] !== f.text ? rekeyDrafts(f.id, seen[f.id], f.text) : null;
      text = media ? '' : f.text;
      paras = media ? [] : C.paragraphs(text);
      $text.hidden = media;
      $mediaView.hidden = !media;
      $mediaBox.hidden = !media;
      $mediaView.parentNode.classList.toggle('media', media);
      $timePick.hidden = !media;
      stageFor(f);
      $pickTools.hidden = media;
      $markKey.hidden = media;
      $quick.hidden = media;
      document.querySelector('#reader .topbar .sizer').hidden = media;
      $('pick-h').textContent = media ? 'Pick a stretch of time' : 'Pick a passage';
      $tagBtn.textContent = media ? 'Code this stretch of time' : 'Code this passage';
      $memoBtn.textContent = media ? 'Write a memo for this stretch' : 'Write a memo for this passage';
      $tagH.textContent = media ? 'Code this stretch of time' : 'Code this passage';
      $('pm-hint').textContent = media ? 'A stretch of time has one memo, whatever codes it has. It is not saved until you choose Save memo. To remove it, empty the box and save.' : 'A passage has one memo, whatever codes it has. It is not saved until you choose Save memo. To remove it, empty the box and save.';
      $passNoCodes.textContent = media ? 'This stretch has no codes. Use Code this stretch of time to add one.' : 'This passage has no codes. Use Code this passage to add one.';
      $('close-text').textContent = media ? 'Close this recording' : 'Close this transcript';
      $codeEmpty.textContent = media ? 'Your codebook is empty. Type a name above and choose Add code. Then pick a stretch of time and choose Code this stretch of time.' : 'Your codebook is empty. Type a name above and choose Add code. Then pick a passage in the text and choose Code this passage.';
      document.getElementById('code-hint').textContent = media ? 'Choose a code name to see every passage or stretch coded with it, in all project files.' : 'Choose a code name to see every passage coded with it, in all transcripts.';
      codes = got[0]; indexCodes();
      fileCodings = got[1];
      fileMemos = got[4]; indexMemos();
      index(got[2]);
      fileById = {};
      got[3].forEach(function (source) { fileById[source.id] = source; });
      fileById[f.id] = f;
      rebuildBuckets();
      describeAll();
      renderCodebook();
      $book.open = !(window.matchMedia && window.matchMedia('(max-width: 60rem)').matches);
      updateReadout();
      if (media) {
        renderMediaCodings();
        if (jump && !stale() && !jumpBy(jump) && jump.failed) jump.failed();
      } else {
        if (f.timing) linked.open(f, recording);
        suggest.open().catch(function () { sayCoding('marginQDA could not read the AI suggestions for this transcript. Reload the page to try again.', 'error'); });
        paint(jump ? function () { if (!stale() && !jumpBy(jump) && jump.failed) jump.failed(); } : null);
        if (moved && moved.lost.length) { showDrafted(moved.lost); sayCoding(moved.note.trim(), 'error'); }
      }
      return true;
    }

    return { open: open, openBook: openBook, leave: leave, jumpTo: jumpTo, reload: reload, wordsFixed: wordsFixed,
      showing: function () { return file && file.id; }, missing: function () { return !!(file && file.missing); }, recordingBack: recordingBack };
  }

  root.MarginReader = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
