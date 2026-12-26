// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  var S = window.MarginStore;
  var T = window.MarginTranscript;
  var I = window.MarginImport;
  var R = window.MarginReader;
  var P = window.MarginProjectFile;
  var E = window.MarginOpenExport;
  var D = window.MarginDocxExport;
  var W = window.MarginWebExport;
  var M = window.MarginMedia;

  var $status = document.getElementById('status');
  var $warn = document.getElementById('warn');
  var $home = document.getElementById('home');
  var $project = document.getElementById('project');
  var $reader = document.getElementById('reader');
  var $ai = document.getElementById('ai');
  var $aiLog = document.getElementById('ailog');
  var $list = document.getElementById('list');
  var $empty = document.getElementById('empty');
  var $listH = document.getElementById('list-h');
  var $removeAll = document.getElementById('remove-all');
  var $removeAllConfirm = document.getElementById('remove-all-confirm');
  var $removeAllYes = document.getElementById('remove-all-yes');
  var $removeAllNo = document.getElementById('remove-all-no');
  // Messages that a person has to see, each beside what it is about. Everything else goes to $status, which only a screen reader finds.
  var $pageMsg = document.getElementById('page-msg');            // on top of any screen: what happened somewhere else, or what is kept
  var $listMsg = document.getElementById('list-msg');
  var $openMsg = document.getElementById('project-file-msg');
  var $filesMsg = document.getElementById('files-msg');
  var $fileBusy = document.getElementById('file-busy');
  var $mediaBusy = document.getElementById('media-busy');
  var $goneBusy = document.getElementById('media-gone-busy');
  var $saveMsg = document.getElementById('save-msg');
  var $webMsg = document.getElementById('export-web-msg');
  var $removeAllMsg = document.getElementById('remove-all-msg');
  var $form = document.getElementById('new-form');
  var $name = document.getElementById('new-name');
  var $projectFile = document.getElementById('project-file');
  var $projectOpen = document.getElementById('project-open-confirm');
  var $projectOpenH = document.getElementById('project-open-h');
  var $projectOpenSummary = document.getElementById('project-open-summary');
  var $projectH = document.getElementById('project-h');
  var $saveProject = document.getElementById('save-project');
  var $exportWeb = document.getElementById('export-web');
  var $exportMsg = document.getElementById('export-open-msg');
  var $file = document.getElementById('file-in');
  var $media = document.getElementById('media-in');
  var $fileMsgs = document.getElementById('file-msgs');
  var $mediaMsgs = document.getElementById('media-msgs');
  var $files = document.getElementById('files');
  var $filesEmpty = document.getElementById('files-empty');
  var $undo = document.getElementById('undo');
  var $undoText = document.getElementById('undo-text');
  var $undoBtn = document.getElementById('undo-btn');
  var $readerH = document.getElementById('reader-h');
  var $readerMeta = document.getElementById('reader-meta');
  var $sizeLabel = document.getElementById('size-label');

  var editing = null;      // project id being renamed
  var confirmingProjectId = null; // project id waiting for permanent deletion
  var wiping = false;      // true while all marginQDA data is being removed
  var confirmingId = null; // transcript id waiting for "Yes, remove it"
  // What clearing the AI log does not reach.
  var COPIES = 'Other copies may remain: project files and exports you saved, another copy of the project in this browser, the original file, your own memos and codes, and anything already sent to an AI company.';
  var clearToo = false;    // the box in the question about removing: also clear its words from the AI log?
  var undoRec = null;      // the last removed transcript, until the next change to this project's transcripts
  var undoCodings = [];    // its codings, which go back with it
  var undoMemos = [];      // and its passage memos
  var busy = false;        // true while a save is running; extra actions are ignored
  var temporary = false;   // true when projects are only held in memory
  var asked = false;       // asked the browser to keep storage already
  var current = null;      // project on screen
  var pendingProject = null; // validated project file waiting for Open project or Cancel
  var routeToken = 0;      // newest route wins

  var persistentStore = S.createStore(S.idbBackend({ onBlocked: function () {
    sayAt($pageMsg, 'marginQDA needs your other marginQDA tabs closed to finish an update. Please close them. This page will continue by itself.', 'error');
  }, onDeleteBlocked: function () {
    sayAt($removeAllMsg, 'Waiting. Nothing has been removed yet. Keep this page open and close every other marginQDA tab. This page will then finish by itself.', 'warn');
    $removeAllMsg.focus();
  }, onWiped: function () {
    // Another tab is removing everything. This tab must not go on showing research, or keep it in memory.
    var working = busy;
    clearEverything();
    if (working) { location.reload(); return; }   // reading or saving something: a reload stops it, so it cannot bring data back
    sayAt($listMsg, 'All marginQDA data is being removed in another marginQDA tab, so this tab was cleared too. You can close this tab.', 'warn');
    $listH.focus();
  } }));
  var store = persistentStore;
  // These change what the project panel counts, on whatever screen they happen.
  function counted(s) {
    ['finishAiLog', 'acceptTheme', 'rejectTheme', 'undoTheme', 'rejectSuggestions', 'createCode', 'removeCode', 'acceptSuggestion', 'undoSuggestion'].forEach(function (name) {
      var fn = s[name];
      s[name] = function () { var done = fn.apply(s, arguments); done.then(function () { shell.refresh(); }, function () {}); return done; };
    });
    return s;
  }
  counted(persistentStore);

  var SAVE_FAIL = 'marginQDA could not save this. Try a normal (not private) browser window.';
  var TEMP_WARN = 'Warning: this browser will not let marginQDA keep projects. ' +
    'Projects you make now will be lost when you close or reload this page. ' +
    'Try a normal (not private) browser window.';

  // Text sizes in rem (the page's base is 20px, so 1.2 is 24px).
  var SIZES = [0.9, 1, 1.1, 1.2, 1.35, 1.5, 1.7, 1.9, 2.2, 2.5];
  var DEFAULT_SIZE = 3;
  var SIZE_KEY = 'margin-qda-text-size';
  var sizeIndex = DEFAULT_SIZE;
  try {
    var saved = parseInt(window.localStorage.getItem(SIZE_KEY), 10);
    if (saved >= 0 && saved < SIZES.length) sizeIndex = saved;
  } catch (e) { /* a preference only; fine to lose */ }

  if (location.protocol === 'file:') document.getElementById('file-note').hidden = false;

  var sayTimer = null, lastPlace = null, mirrored = false;
  var LINES = [$pageMsg, $listMsg, $openMsg, $removeAllMsg, $filesMsg, $fileBusy, $mediaBusy, $goneBusy, $saveMsg, $exportMsg, $webMsg];
  // Only for a screen reader: what the person can see for themselves, or what is also shown beside a field.
  function say(msg, kind) { sayAt($status, msg, kind); }
  // Say it in one of the page's message lines, and empty the others so that no old message is left standing.
  // heard: something more, only for a screen reader.
  function sayAt(where, msg, kind, heard) {
    clearTimeout(sayTimer);   // a newer message replaces one that is still waiting
    lastPlace = where;
    mirrored = false;
    $status.textContent = '';
    LINES.forEach(function (m) { m.className = 'homemsg'; m.textContent = ''; });
    $pageMsg.setAttribute('aria-live', 'polite');
    if (kind && where !== $status) where.classList.add(kind);
    sayTimer = setTimeout(function () {
      if (heard) $status.textContent = heard;
      where.textContent = (kind === 'error' ? 'Problem: ' : '') + msg;
      if (where !== $status && where !== $pageMsg && msg) where.scrollIntoView({ block: 'nearest' });   // a message off the screen looks like a frozen page
    }, 50);
  }
  // The words of a message that a screen reader has from its own place, when that place is off the screen.
  function mirror(msg, kind) {
    clearTimeout(sayTimer);
    $status.textContent = '';
    $pageMsg.setAttribute('aria-live', 'off');
    $pageMsg.className = 'homemsg' + (kind ? ' ' + kind : '');
    $pageMsg.textContent = msg;
    mirrored = !!msg;
  }
  document.addEventListener('click', function () { if (mirrored) { mirrored = false; $pageMsg.textContent = ''; } }, true);   // the next thing the person does

  function setBusy(b) {
    busy = b;
    document.querySelectorAll('#main button, #nav button, #bar .tool, #left-foot button, #file-in, #media-in, #project-file').forEach(function (x) { x.disabled = b; });
  }

  // Run a save with the in-flight guard. Returns undefined if one is already running, or if it failed.
  // failTo: where to say a failure (default: on top of the screen; most actions say it beside what failed).
  async function guarded(fn, failTo) {
    if (busy) return;
    var was = document.activeElement;
    setBusy(true);
    try { return await fn(); }
    catch (e) { if (failTo) failTo(SAVE_FAIL, 'error', e); else sayAt($pageMsg, SAVE_FAIL, 'error'); }
    finally {
      setBusy(false);
      // The browser drops the focus from a button that is switched off for a while. Without this, a person who uses the keyboard starts
      // again at the top of the page.
      if (document.activeElement === document.body && was && was !== document.body && was.isConnected && was.getClientRects().length) was.focus({ preventScroll: true });
    }
  }

  // said: the caller also says it in a message line. Otherwise, when the person is still in the field (they pressed Enter there), the focus
  // does not move, so a screen reader would say nothing: then the message is an alert.
  function fieldError(input, msg, said) {
    var id = input.id + '-err';
    var e = document.getElementById(id);
    if (!e) {
      e = document.createElement('p'); e.id = id; e.className = 'err';
      input.insertAdjacentElement('afterend', e);
    }
    var base = input.getAttribute('data-base-describedby');
    if (!msg) {
      e.remove(); input.removeAttribute('aria-invalid');
      if (base) input.setAttribute('aria-describedby', base); else input.removeAttribute('aria-describedby');
      return;
    }
    if (!said && document.activeElement === input) e.setAttribute('role', 'alert'); else e.removeAttribute('role');
    e.textContent = 'Problem: ' + msg;
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', (base ? base + ' ' : '') + id);
  }

  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) e.setAttribute(k, attrs[k]);
    if (text) e.textContent = text;
    return e;
  }

  // Memo text typed but not saved yet. It is kept here, so closing a panel, redrawing a list, Undo or going to another
  // screen never throws it away. The box shows it again, marked as not saved. Only a save, or emptying the box to match, ends it.
  var drafts = Object.create(null);
  function hasDraft(key) { return drafts[key] !== undefined; }
  function dropDraft(key) { delete drafts[key]; }
  function dropDraftsStarting(prefix) { Object.keys(drafts).forEach(function (k) { if (k.indexOf(prefix) === 0) delete drafts[k]; }); }   // the thing it belonged to is gone: a draft never outlives its record

  // Tell the person when a text box has reached its limit, or a paste was cut. Text boxes with a limit stop typing silently otherwise.
  function watchLimit(ta, max, what) {
    var msg = el('p', { id: ta.id + '-limit', 'class': 'hint', role: 'status', 'aria-live': 'polite' });
    msg.hidden = true;
    ta.insertAdjacentElement('afterend', msg);
    function show(t) { msg.hidden = !t; msg.textContent = ''; if (t) setTimeout(function () { msg.textContent = t; }, 50); }
    var cut = false;   // the message about a cut paste stays until the text is under the limit again
    ta.addEventListener('paste', function (ev) {
      var t = ev.clipboardData ? ev.clipboardData.getData('text') : '';
      if (t && ta.value.length - (ta.selectionEnd - ta.selectionStart) + t.length > max) {
        cut = true;
        show('The pasted text was too long for the ' + what + ', so part of it was cut off. The limit is ' + max.toLocaleString('en-US') + ' characters.');
      }
    });
    ta.addEventListener('input', function () {
      if (ta.value.length < max) { cut = false; show(''); }
      else if (!cut) show('The ' + what + ' is at its limit of ' + max.toLocaleString('en-US') + ' characters. Anything more will not fit.');
    });
    // Call after setting ta.value in code (which fires no input event), so an old message never shows for new text.
    return { msg: msg, reset: function () { cut = false; show(ta.value.length >= max ? 'The ' + what + ' is at its limit of ' + max.toLocaleString('en-US') + ' characters. Anything more will not fit.' : ''); } };
  }
  window.addEventListener('beforeunload', function (ev) {
    if (wiping || ai.working() || transcriber.running() || transcriber.unsaved() || Object.keys(drafts).length) { ev.preventDefault(); ev.returnValue = ''; }   // a reload or closing the tab would lose it
  });

  // A memo box: a label, a plain text area and a Save memo button. Nothing is saved until the button is chosen.
  // o: { id, key, label, hint (optional), describedBy (optional shared hint id), value, saveLabel, summary, rows, onSave(text, box) }.
  // The caller does the saving and the messages.
  function memoBox(o) {
    var MAXM = window.MarginCodebook.MAX.memo;
    var saved = o.value || '';
    var root = el(o.summary ? 'details' : 'div', { 'class': 'memo' });
    var sum = null;
    if (o.summary) {   // a short box in a crowded panel: closed until it is wanted, open if it holds a memo or unsaved text
      sum = el('summary', {}, o.summary);
      root.appendChild(sum);
    }
    root.appendChild(el('label', o.titled ? { 'for': o.id, 'class': 'sr' } : { 'for': o.id }, o.label));   // titled: the heading above says it already
    var base = o.describedBy || '';
    if (o.hint) {
      root.appendChild(el('p', { id: o.id + '-hint', 'class': 'hint' }, o.hint));
      base = o.id + '-hint';
    }
    var ta = el('textarea', { id: o.id, rows: String(o.rows || 5), autocomplete: 'off', maxlength: String(MAXM) });
    if (hasDraft(o.key) && drafts[o.key] === saved) dropDraft(o.key);   // the saved memo changed to match: not a draft any more
    ta.value = hasDraft(o.key) ? drafts[o.key] : saved;
    root.appendChild(ta);
    watchLimit(ta, MAXM, 'memo');
    // a memo made by joining older ones can be over the limit: say so beside the box, until it is shortened and saved
    var over = el('p', { id: o.id + '-over', 'class': 'hint' }, 'This memo is longer than the limit of ' + MAXM.toLocaleString('en-US') + ' characters, because older memos were joined. Shorten it to save changes.');
    root.appendChild(over);
    var flag = el('p', { id: o.id + '-draft', 'class': 'hint' }, 'The text in this box is not saved yet. Choose Save memo to keep it.');
    root.appendChild(flag);
    function sync() {
      var dirty = ta.value !== saved;
      flag.hidden = !dirty;
      var inv = ta.getAttribute('aria-invalid');
      over.hidden = saved.length <= MAXM;
      var b2 = (base ? base + ' ' : '') + (over.hidden ? '' : over.id + ' ') + (dirty ? flag.id : '');
      b2 = b2.trim();
      if (b2) ta.setAttribute('data-base-describedby', b2); else ta.removeAttribute('data-base-describedby');
      if (!inv) { if (b2) ta.setAttribute('aria-describedby', b2); else ta.removeAttribute('aria-describedby'); }
      if (sum) sum.textContent = o.summary + (dirty ? ' (unsaved text)' : saved ? ' (has a memo)' : '');
    }
    sync();
    if (sum && ta.value) root.open = true;
    var btn = el('button', { type: 'button', id: o.id + '-save', 'aria-label': o.saveLabel || 'Save memo' }, 'Save memo');
    var row = el('div', { 'class': 'row' });
    row.appendChild(btn);
    root.appendChild(row);
    var box = { root: root, area: ta, button: btn,
      setValue: function (v) { saved = v || ''; ta.value = saved; delete drafts[o.key]; sync(); },
      setError: function (m) { fieldError(ta, m); } };
    ta.addEventListener('input', function () {
      if (ta.value === saved) delete drafts[o.key]; else drafts[o.key] = ta.value;
      sync();
    });
    btn.addEventListener('click', function () { if (!busy) o.onSave(ta.value, box); });
    return box;
  }

  function go(hash) { location.hash = hash; }

  // The coding id rides in the address only until the reader opens; route() takes it straight back out,
  // so a reload, Back or Forward never repeats the jump.
  function goToCoding(projectId, fileId, codingId) {
    go('#project=' + encodeURIComponent(projectId) + '&file=' + encodeURIComponent(fileId) +
      '&coding=' + encodeURIComponent(codingId));
  }

  var reader = R.create({
    store: function () { return store; },
    temporary: function () { return temporary; },
    busy: function () { return busy; },
    ai: function () { return ai; },
    guarded: guarded, fieldError: fieldError, el: el, navigate: goToCoding, memoBox: memoBox, hasDraft: hasDraft, dropDraft: dropDraft, watchLimit: watchLimit,
    lost: function (msg) { sayAt($pageMsg, msg, 'error'); }, mirror: mirror,
    counted: function (n) { shell.counts({ codes: n }); },
    getDraft: function (key) { return drafts[key]; },
    setDraft: function (key, value) { drafts[key] = value; },
    draftKeys: function () { return Object.keys(drafts); },
    textChanged: function (file) { $readerMeta.textContent = fmtWords(file.words) + ', added ' + fmtDate(file.added) + '.'; },
    changed: function (fileId) { if (tabs && !temporary) tabs.postMessage({ changed: fileId }); }   // an id only, never words
  });

  var transcriber = window.MarginTranscribeUI.create({
    el: el, store: function () { return store; }, temporary: function () { return temporary; }, busy: function () { return busy; }, go: go,
    added: function (projectId) {   // the list on screen should now say the recording has a transcript
      if ($project.hidden || !current || current.id !== projectId || busy || confirmingId) return;
      var at = document.activeElement && $files.contains(document.activeElement) ? document.activeElement.id : null;
      renderFiles(at);
    }
  });

  var ai = window.MarginAIUI.create({
    el: el, store: function () { return store; }, busy: function () { return busy; }, temporary: function () { return temporary; }, go: go,
    fieldError: fieldError, say: say, fmtDate: fmtDate, wordsInLog: S.wordsInLog, goneFromLog: S.goneFromLog, copies: COPIES, share: function () { return sharer; }
  });
  // Where the numbers of an AI log can be sent, if this copy of marginQDA has a place for them: see margin-share in index.html.
  var sharer = window.MarginShareUI.create({
    el: el, store: function () { return store; }, busy: function () { return busy; }, fmtDate: fmtDate,
    address: function () { return document.getElementById('share-about').textContent.trim() ? window.MarginShare.place(document.querySelector('meta[name="margin-share"]').content, window.location) : null; },
    changed: async function (projectId) { var p = await store.getProject(projectId); if (p) await ai.showLog(p); }
  });

  // A passage of an answer, or of a theme, is opened in its transcript. The place is kept here, not in the address, so a reload does not repeat it.
  var place = null, answer = null;   // answer: { ask, n } or { themes: which one }, with projectId and fileId: where "Back to your answer" in the reading view leads
  var asker = window.MarginAskUI.create({
    el: el, busy: function () { return busy; }, store: function () { return store; }, ai: function () { return ai; }, go: go, fieldError: fieldError, fmtDate: fmtDate, isMedia: M.isMedia,
    openPassage: function (projectId, passage, from) {
      place = passage; answer = { ask: from.ask, n: from.n, projectId: projectId, fileId: passage.fileId };
      go('#project=' + encodeURIComponent(projectId) + '&file=' + encodeURIComponent(passage.fileId));
    }
  });
  var themer = window.MarginThemesUI.create({
    el: el, busy: function () { return busy; }, store: function () { return store; }, ai: function () { return ai; }, go: go, fieldError: fieldError, fmtDate: fmtDate, isMedia: M.isMedia,
    openPassage: function (projectId, passage, key) {
      place = Object.assign({ from: 'the theme' }, passage); answer = { themes: key, projectId: projectId, fileId: passage.fileId };
      go('#project=' + encodeURIComponent(projectId) + '&file=' + encodeURIComponent(passage.fileId));
    }
  });
  var fixer = window.MarginWordsUI.create({
    el: el, busy: function () { return busy; }, guarded: guarded, store: function () { return store; }, go: go, fieldError: fieldError, isMedia: M.isMedia, temporary: function () { return temporary; },
    changed: function (fileId) { if (tabs && !temporary) tabs.postMessage({ changed: fileId }); },
    moved: function (fileId, was, edits, memos) { reader.wordsFixed(fileId, was, edits, memos); }
  });
  var searcher = window.MarginSearchUI.create({
    el: el, busy: function () { return busy; }, store: function () { return store; }, go: go, fieldError: fieldError, isMedia: M.isMedia,
    openPassage: function (projectId, passage) {
      place = Object.assign({ from: 'your search' }, passage); answer = { search: true, projectId: projectId, fileId: passage.fileId };
      go('#project=' + encodeURIComponent(projectId) + '&file=' + encodeURIComponent(passage.fileId));
    }
  });
  document.getElementById('fix-open').addEventListener('click', function () { if (!busy && current) go('#project=' + encodeURIComponent(current.id) + '&words=1'); });
  document.getElementById('back-ask').addEventListener('click', function () { if (!busy && answer) go('#project=' + encodeURIComponent(answer.projectId) + (answer.search ? '&search=1' : answer.themes ? '&themes=1' : '&ask=' + encodeURIComponent(answer.ask))); });

  var shell = window.MarginShell.create({ store: function () { return store; }, busy: function () { return busy; }, go: go, project: function () { return current; } });

  // ---------- Home: the list of projects ----------

  async function render(focusId) {
    var token = routeToken;
    var projects = await store.list();
    if (token !== routeToken) return null;   // a newer screen has taken over; do not draw over it
    transcriber.renderModels();
    ai.renderHome();
    $list.textContent = '';
    $empty.hidden = projects.length > 0;
    projects.forEach(function (p) {
      var li = el('li', { 'data-id': p.id });
      if (editing === p.id) {
        var f = el('form', { novalidate: '' });
        var inputId = 'rename-' + p.id;
        f.appendChild(el('label', { 'for': inputId }, 'New name for "' + p.name + '"'));
        var inp = el('input', { type: 'text', id: inputId, autocomplete: 'off' });
        inp.value = p.name;
        f.appendChild(inp);
        var row = el('div', { 'class': 'row' });
        row.appendChild(el('button', { type: 'submit' }, 'Save name'));
        var cancel = el('button', { type: 'button', 'class': 'plain' }, 'Cancel');
        cancel.addEventListener('click', function () {
          if (busy) return;
          editing = null; render(p.id).then(function () { say('Rename canceled.'); });
        });
        row.appendChild(cancel);
        f.appendChild(row);
        f.addEventListener('submit', function (ev) {
          ev.preventDefault();
          guarded(async function () {
            fieldError(inp, null);
            var r = await store.rename(p.id, inp.value);
            if (r.error) { fieldError(inp, r.error, true); say(r.error, 'error'); return; }
            editing = null;
            await render(p.id);
            say(r.unchanged ? 'Name unchanged.' : 'Project renamed to "' + r.project.name + '".', r.unchanged ? '' : 'ok');
          }, function (m) { fieldError(inp, m, true); say(m, 'error'); }).then(function () { var i = document.getElementById(inputId); if (i && i.getAttribute('aria-invalid')) i.focus(); });
        });
        f.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') cancel.click(); });
        li.appendChild(f);
      } else if (confirmingProjectId === p.id) {
        li.appendChild(el('span', { 'class': 'name' }, p.name));
        var confirm = el('div', { 'class': 'panel', role: 'group', 'aria-labelledby': 'delete-project-h', 'aria-describedby': 'delete-project-warning delete-project-limits' + (p.share ? ' delete-project-shared' : '') });
        confirm.appendChild(el('h3', { id: 'delete-project-h' }, 'Delete "' + p.name + '"?'));
        confirm.appendChild(el('p', { id: 'delete-project-warning', 'class': 'warn' },
          'This deletes the project and all its transcripts and recordings, codes, coded passages and stretches of time, memos, and AI log from marginQDA. This cannot be undone.'));
        confirm.appendChild(el('p', { id: 'delete-project-limits' }, 'Traces may stay on this computer or in its backups. Original files and project files you saved are not deleted. If your IRB has rules for destroying data, follow those too.'));
        if (p.share) confirm.appendChild(el('p', { id: 'delete-project-shared', 'class': 'warn' }, 'You sent numbers from this project\'s AI log to the study, and deleting the project does not delete them there. To have them deleted, choose No, open the project, then the AI log, and ask there. Or copy your share code first: ' + p.share.code));
        confirm.appendChild(el('p', { 'class': 'hint' }, 'To keep a copy, choose No, and save the project as a file first.'));
        var deleteRow = el('div', { 'class': 'row' });
        var yesDelete = el('button', { type: 'button', id: 'delete-project-yes', 'class': 'danger' }, 'Yes, delete this project');
        var noDelete = el('button', { type: 'button', id: 'delete-project-no', 'class': 'plain' }, 'No, keep this project');
        var ofProject = function (u) { return u.projectId === p.id; };
        yesDelete.addEventListener('click', function () { if (!busy && !warnUnsaved(confirm, deleteRow, ofProject)) doDeleteProject(p); });
        function keepProject() {
          if (busy) return;
          confirmingProjectId = null;
          render('delete-btn-' + p.id).then(function () { sayAt($listMsg, 'Kept "' + p.name + '". Nothing was deleted.'); });
        }
        noDelete.addEventListener('click', keepProject);
        confirm.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') { ev.preventDefault(); keepProject(); } });
        deleteRow.appendChild(yesDelete);
        deleteRow.appendChild(noDelete);
        confirm.appendChild(deleteRow);
        warnUnsaved(confirm, deleteRow, ofProject);
        confirm.appendChild(el('p', { id: 'delete-project-msg', 'class': 'homemsg', 'aria-live': 'polite' }));
        li.appendChild(confirm);
      } else {
        li.appendChild(el('span', { 'class': 'name' }, p.name));
        var meta = el('span', { 'class': 'meta' }, 'Made ' + fmtDate(p.created));
        li.appendChild(meta);
        store.counts(p.id).then(function (n) { meta.textContent = n.files + (n.files === 1 ? ' file, ' : ' files, ') + n.codes + (n.codes === 1 ? ' code' : ' codes') + '. Made ' + fmtDate(p.created); }, function () { /* the date is enough */ });
        var row2 = el('span', { 'class': 'btns' });
        var open = el('button', { type: 'button', id: 'open-btn-' + p.id, 'aria-label': 'Open project ' + p.name }, 'Open');
        open.addEventListener('click', function () { if (busy) return; go('#project=' + p.id); });
        row2.appendChild(open);
        var b = el('button', { type: 'button', 'class': 'plain', id: 'rename-btn-' + p.id,
          'aria-label': 'Rename project ' + p.name }, 'Rename');
        b.addEventListener('click', function () { if (busy) return; editing = p.id; render(p.id); });
        row2.appendChild(b);
        var del = el('button', { type: 'button', 'class': 'plain', id: 'delete-btn-' + p.id, 'aria-label': 'Delete project ' + p.name }, 'Delete');
        del.addEventListener('click', function () {
          if (busy) return;
          editing = null;
          confirmingProjectId = p.id;
          $removeAllConfirm.hidden = true;
          clearProjectOpen();
          say('');   // the question itself is read out when focus reaches No
          render('delete-project-no').then(function () { showWhole(document.getElementById('delete-project-no')); });
        });
        row2.appendChild(del);
        li.appendChild(row2);
      }
      $list.appendChild(li);
    });
    if (focusId) {
      var target = editing === focusId ? document.getElementById('rename-' + focusId)
                                       : document.getElementById(focusId) || document.getElementById('rename-btn-' + focusId);
      if (target) { target.focus(); if (target.select) target.select(); }
    }
    return projects;
  }

  $form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    guarded(async function () {
      fieldError($name, null);
      var r = await store.create($name.value);
      if (r.error) { fieldError($name, r.error, true); say(r.error, 'error'); return; }
      $name.value = '';
      await render();
      say(temporary
        ? 'Project "' + r.project.name + '" created, but it will be lost when you close this page.'
        : 'Project "' + r.project.name + '" created and saved.', temporary ? 'warn' : 'ok');
    }, function (m) { fieldError($name, m, true); say(m, 'error'); }).then(function () { $name.focus(); });
  });

  function clearProjectOpen() {
    pendingProject = null;
    $projectOpen.hidden = true;
    $projectOpenSummary.textContent = '';
  }

  // A transcript written out and not yet saved is named in any question about removing what it came from.
  // matches({ projectId, recordingId }). True if the warning was not there yet and has just been added.
  function warnUnsaved(panel, before, matches) {
    var u = transcriber.unsaved();
    if (!u || !matches(u) || panel.querySelector('.unsaved')) return false;
    panel.insertBefore(el('p', { 'class': 'warn unsaved' }, 'The transcript of "' + u.name +
      '" is not saved yet. If you go on, it is thrown away too, and Undo will not bring it back.'), before);
    return true;
  }

  // Scroll so that a whole confirmation panel shows, not only the button that has focus.
  function showWhole(button) { var panel = button && button.closest('.panel'); if (panel) panel.scrollIntoView({ block: 'nearest' }); }

  // Empty the project and transcript screens, so no research text stays in the page behind the Home screen.
  function clearWorkScreens() {
    closeGone();
    transcriber.hide();
    ai.hide();
    reader.leave();
    current = null;
    confirmingId = null;
    memoBoxP = null;
    [$projectH, $memoHolder, $files, $fileMsgs, $mediaMsgs, $readerH, $readerMeta].forEach(function (e) { e.textContent = ''; });
    $file.removeAttribute('aria-invalid');
    $media.removeAttribute('aria-invalid');
    document.querySelectorAll('#project input, #project textarea, #reader input, #reader textarea').forEach(function (input) {
      if (input.type === 'checkbox' || input.type === 'radio') input.checked = input.defaultChecked;
      else input.value = '';
    });
    ['save-light-names', 'save-gone', 'tag-quote', 'tag-list', 'passage-list', 'code-passages-h', 'code-passages-list', 'code-passages-summary', 'code-list', 'code-edit-h', 'ce-parent', 'ce-merge-into', 'ce-merge-h', 'ce-merge-text', 'ce-memo', 'tip'].forEach(function (id) {
      document.getElementById(id).textContent = '';
    });
  }

  // All marginQDA data is gone (removed here or in another tab): forget everything this page holds and show an empty Home.
  function clearEverything() {
    routeToken++;
    transcriber.clear(transcriber.running() ? 'All marginQDA data was removed, so writing out the recording stopped. Nothing was added.' : '');
    Object.keys(drafts).forEach(dropDraft);
    ai.clear();
    asker.leave(); themer.leave(); fixer.leave(); fixer.forget(); searcher.leave(); searcher.forget();
    clearWorkScreens();
    editing = null;
    confirmingProjectId = null;
    clearProjectOpen();
    clearUndo();
    clearMemoUndo();
    fieldError($name, null);
    fieldError($projectFile, null);
    $name.value = '';
    $projectFile.value = '';
    $list.textContent = '';
    $empty.hidden = false;
    $removeAllConfirm.hidden = true;
    sizeIndex = DEFAULT_SIZE;
    applySize();
    history.replaceState(null, '', location.pathname + location.search);
    show('home');
    document.title = 'Your projects – marginQDA';
  }

  // One project is gone (deleted here or in another tab): forget its unsaved memos and undo, and leave its screens.
  // gone: { id, fileIds, codeIds }. Resolves to true if this page was showing that project and went Home.
  async function forgetProject(gone, elsewhere) {
    dropDraft('project:' + gone.id);
    ai.stopFor(gone.id);
    fixer.forget(gone.id); searcher.forget(gone.id);
    gone.fileIds.forEach(function (id) { dropDraftsStarting('passage:' + id + ':'); dropDraftsStarting('line:' + id + ':'); });
    var stopped = 'The project was deleted, so writing out the recording stopped. Nothing was added.';
    if (elsewhere) transcriber.removedElsewhere(gone.fileIds, stopped, gone.id);
    else transcriber.stopFor(gone.fileIds.concat(gone.id), stopped);
    gone.codeIds.forEach(function (id) { dropDraft('code:' + id); });
    if (undoRec && undoRec.projectId === gone.id) clearUndo();
    if (memoUndoRec && memoUndoRec.projectId === gone.id) clearMemoUndo();
    if (!$home.hidden) { clearWorkScreens(); return false; }
    if (!current || current.id !== gone.id) return false;
    routeToken++;
    clearWorkScreens();
    history.replaceState(null, '', location.pathname + location.search);
    await showHome(false);
    return true;
  }

  // Tell other marginQDA tabs in this browser which project was deleted. Only made-up ids are sent, never names or text.
  // A browser that blocks site storage may refuse the channel. The app must still start, in temporary mode.
  var tabs = null;
  try { if (window.BroadcastChannel) tabs = new BroadcastChannel('margin-qda'); } catch (e) { /* other tabs are not told */ }
  if (tabs) tabs.onmessage = function (ev) {
    var removedFile = ev.data && ev.data.removed, changedFile = ev.data && ev.data.changed;
    if (temporary) return;
    if (removedFile) transcriber.removedElsewhere([removedFile], 'The recording was removed in another marginQDA tab, so writing it out stopped. Nothing was added.');
    if (changedFile && !$reader.hidden && reader.showing() === changedFile && reader.missing()) {   // its recording was put back there
      recordingBack('This recording was added in another marginQDA tab, so it is here now too.', $pageMsg).catch(function () { sayAt($pageMsg, 'This recording was added in another marginQDA tab. Please reload this page.', 'error'); });
    } else if (changedFile && !$reader.hidden && reader.showing() === changedFile) {
      reader.reload().then(function (note) { sayAt($pageMsg, 'This transcript was changed in another marginQDA tab, so it was read again.' + (note || ''), 'warn'); })
        .catch(function () { sayAt($pageMsg, 'This transcript was changed in another marginQDA tab. Please reload this page.', 'error'); });
    }
    var gone = ev.data && ev.data.deleted;
    if (!gone || temporary) return;
    if (editing === gone.id) editing = null;
    if (confirmingProjectId === gone.id) confirmingProjectId = null;
    var working = busy, lostRow = false;
    Array.from($list.children).forEach(function (li) {
      if (li.getAttribute('data-id') !== gone.id) return;
      lostRow = !$home.hidden && li.contains(document.activeElement);
      li.remove();
    });
    $empty.hidden = $list.children.length > 0;
    forgetProject(gone, true).then(function (left) {
      if (left && working) { location.reload(); return; }   // as above: stop whatever was being read or saved for it
      if (!left && !lostRow) return;
      sayAt($listMsg, left ? 'The project you had open was deleted in another marginQDA tab, so it was closed here.'
                           : 'That project was deleted in another marginQDA tab.', 'warn');
      $listH.focus();
    }).catch(function () { sayAt($pageMsg, 'That project was deleted in another marginQDA tab. Please reload this page.', 'error'); });
  };

  function doDeleteProject(p) {
    var gone = null;
    guarded(async function () {
      var r = await store.deleteProject(p.id);
      confirmingProjectId = null;
      if (r.error) {
        await render();
        sayAt($listMsg, r.error, 'error');
        return;
      }
      gone = { id: p.id, fileIds: r.fileIds, codeIds: r.codeIds };
      if (tabs && !temporary) tabs.postMessage({ deleted: gone });
      await forgetProject(gone);
      await render();
      sayAt($listMsg, 'Project "' + p.name + '" and all its work were deleted from marginQDA. Original files, saved project files and backups were not changed.', 'ok');
    }, function () {
      if (gone) { sayAt($listMsg, 'Project "' + p.name + '" was deleted, but this page could not show the new list. Please reload the page.', 'warn'); return; }
      var m = document.getElementById('delete-project-msg');
      var t = 'marginQDA could not delete "' + p.name + '". Nothing was deleted. Try again.';
      if (!m) { sayAt($listMsg, t, 'error'); return; }
      m.className = 'homemsg error'; m.textContent = 'Problem: ' + t;
    }).then(function () {
      (document.getElementById('delete-project-no') || $listH).focus();
    });
  }

  function projectOpenError(msg) {
    clearProjectOpen();
    fieldError($projectFile, msg);
    say(msg, 'error');
  }

  $projectFile.setAttribute('data-base-describedby', 'project-file-hint');
  $projectFile.addEventListener('change', function () {
    var picked = ($projectFile.files || [])[0];
    $projectFile.value = '';
    clearProjectOpen();
    fieldError($projectFile, null);
    if (!picked) return;
    var big = P.tooLarge(picked.size);
    if (big) { projectOpenError(big.error); $projectFile.focus(); return; }
    guarded(async function () {
      sayAt($openMsg, 'Reading "' + picked.name + '". Nothing has been opened yet.');
      var result = await P.decodeAsync(await picked.text());
      if (result.error) { projectOpenError(result.error); return; }
      pendingProject = result.data;
      var d = result.data;
      function count(n, word) { return n.toLocaleString() + ' ' + word + (n === 1 ? '' : 's'); }
      var recordings = d.files.filter(M.isMedia).length;
      var sources = recordings ? count(d.files.length - recordings, 'transcript') + ' and ' + count(recordings, 'recording') : count(d.files.length, 'transcript');
      $projectOpenSummary.textContent = '"' + d.project.name + '" has ' + sources + ', ' +
        count(d.codes.length, 'code') + ', ' + count(new Set(d.codings.map(function (c) { return c.fileId + ':' + c.start + ':' + c.end; })).size, 'coded passage') + ', and ' +
        count(d.passageMemos.length, 'passage memo') + '.' + (d.aiLog && d.aiLog.length ? ' Its AI log has ' + (d.aiLog.length === 1 ? '1 entry' : d.aiLog.length.toLocaleString() + ' entries') + '.' : '') +
        (P.missing(d.files).length ? ' It was saved without ' + (P.missing(d.files).length === 1 ? 'the recording ' : P.missing(d.files).length.toLocaleString() + ' recordings: ') + nameList(P.missing(d.files)) + '. Their codes, times and memos are here, and you can add the recordings after you open the project: choose See codes and times beside each one.' : '');
      $projectOpen.hidden = false;
      say('Project file read. Review it, then choose Open project or Cancel.');
    }, function () {
      projectOpenError('marginQDA could not read that file. Nothing was opened. Choose the file again, or try another copy.');
    }).then(function () {
      if (pendingProject) $projectOpenH.focus();
      else if ($projectFile.getAttribute('aria-invalid')) $projectFile.focus();
    });
  });

  document.getElementById('project-open-yes').addEventListener('click', function () {
    if (busy || !pendingProject) return;
    var data = pendingProject;
    guarded(async function () {
      var r = await store.importProject(data);
      clearProjectOpen();
      fieldError($projectFile, null);
      await render();
      var opened = 'Project "' + r.project.name + '" opened from its file', renamed = r.renamedFrom ? ' You already have a project called "' + r.renamedFrom + '", so this copy has a new name.' : '';
      sayAt(r.renamedFrom ? $listMsg : $status, (temporary ? opened + ', but it will be lost when you close this page.' : opened + ' and saved in this browser.') + renamed, temporary ? 'warn' : 'ok');
      return r.project.id;
    }, function (m, kind, e) {
      projectOpenError('marginQDA could not open this project. Nothing was opened, and your other projects were not changed. ' + (e && e.name === 'QuotaExceededError'
        ? 'Your browser has no room left for it. Delete a project or recording you no longer need, or free up space on this computer.'
        : 'Try a normal (not private) browser window.'));
    }).then(function (id) {
      var open = id && document.getElementById('open-btn-' + id);
      if (open) open.focus();
      else if ($projectFile.getAttribute('aria-invalid')) $projectFile.focus();   // failed: back to the file picker
    });
  });

  // The practice project (sample.js, made by tools/make-sample.js). It is loaded only when someone asks for it.
  var $sample = document.getElementById('sample-open'), $sampleErr = document.getElementById('sample-err'), sampleLoading = null;
  function loadSample() {
    if (window.MarginSample) return Promise.resolve();
    if (!sampleLoading) sampleLoading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      function no() { s.remove(); sampleLoading = null; reject(new Error('sample.js did not load')); }
      var late = setTimeout(no, 20000);
      s.src = 'sample.js'; s.onload = function () { clearTimeout(late); resolve(); };
      s.onerror = function () { clearTimeout(late); no(); };
      document.head.appendChild(s);
    });
    return sampleLoading;
  }
  $sample.addEventListener('click', function () {
    if (busy) return;
    $sampleErr.hidden = true;
    var added = false;
    guarded(async function () {
      await loadSample();
      var read = await P.decodeAsync(window.MarginSample);
      if (read.error) throw new Error(read.error);
      var r = await store.importProject(read.data);
      added = true;
      await render();
      say('The practice project is in your list, as "' + r.project.name + '".' + (temporary ? ' It will be lost when you close this page.' : ''), temporary ? 'warn' : 'ok');
      return r.project.id;
    }, function () {
      $sampleErr.textContent = added ? 'marginQDA added the practice project, but could not show it in your list. ' + (temporary ? 'It will be lost when you close or reload this page.' : 'Reload the page to see it.')
        : 'marginQDA could not open the practice project. Nothing was changed. ' + (temporary ? 'Try again.' : 'Reload the page and try again.');
      $sampleErr.hidden = false;
    }).then(function (id) {
      var open = id && document.getElementById('open-btn-' + id);
      (open || $sample).focus();
    });
  });

  var $projectOpenCancel = document.getElementById('project-open-cancel');
  $projectOpenCancel.addEventListener('click', function () {
    if (busy) return;
    clearProjectOpen();
    fieldError($projectFile, null);
    $projectFile.focus();
    say('Cancelled. No project was opened.');
  });
  $projectOpen.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && !busy) { ev.preventDefault(); $projectOpenCancel.click(); }
  });

  // ---------- Home: permanently remove all marginQDA data ----------

  $removeAll.addEventListener('click', function () {
    if (busy) return;
    editing = null;
    confirmingProjectId = null;
    clearProjectOpen();
    fieldError($projectFile, null);
    render();
    $removeAllConfirm.hidden = false;
    var sharedNote = document.getElementById('remove-all-shared');
    sharedNote.hidden = true;
    store.list().then(function (all) {
      var by = all.filter(function (p) { return p.share; });
      sharedNote.hidden = !by.length;
      sharedNote.textContent = by.length ? 'You sent numbers from an AI log to the study, and this does not delete them there. To have them deleted, choose No. Then open the AI log of ' + window.MarginCoding.joinNames(by.map(function (p) { return '"' + p.name + '"'; })) + ' and ask there. If you go on, marginQDA forgets your share codes.' : '';
    }).catch(function () {
      sharedNote.hidden = false;
      sharedNote.textContent = 'marginQDA could not check if you sent numbers from an AI log to the study. If you did, this does not delete them there, and marginQDA forgets your share codes.';
    });
    var old = $removeAllConfirm.querySelector('.unsaved');
    if (old) old.remove();
    warnUnsaved($removeAllConfirm, $removeAllYes.parentNode, anyUnsaved);
    $removeAllNo.focus();
    showWhole($removeAllNo);
    say('');
  });

  function anyUnsaved() { return true; }

  function keepAllData() {
    if (busy) return;
    $removeAllConfirm.hidden = true;
    $removeAll.focus();
    sayAt($removeAllMsg, 'Cancelled. No marginQDA data was removed.');
  }
  $removeAllNo.addEventListener('click', keepAllData);
  $removeAllConfirm.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') { ev.preventDefault(); keepAllData(); }
  });

  $removeAllYes.addEventListener('click', function () {
    if (busy || warnUnsaved($removeAllConfirm, $removeAllYes.parentNode, anyUnsaved)) return;
    var removed = false, preferenceFailed = false;
    wiping = true;
    sayAt($removeAllMsg, 'Removing all marginQDA data. If this does not finish, close every other marginQDA tab.');
    var wasWriting = transcriber.writing();
    transcriber.stop('All marginQDA data is being removed, so writing out the recording stopped. Nothing was added.');
    ai.stopAll();
    guarded(async function () {
      // Temporary mode still has to delete the real database: old projects may be there even though they could not be opened.
      await persistentStore.removeAll();
      removed = true;
      if (temporary) await store.removeAll();
      try {
        window.localStorage.removeItem(SIZE_KEY);
        window.localStorage.removeItem('margin-qda-speed');
        window.localStorage.removeItem('margin-qda-look');   // left by an older version, which had a dark look
      } catch (e) { preferenceFailed = true; }
      var modelsLeft = false;
      try {
        await transcriber.removeModels(function () {
          sayAt($removeAllMsg, 'Waiting to delete the speech models and the AI model. Keep this page open and close every other marginQDA tab.', 'warn');
        });
      } catch (e) { modelsLeft = true; }
      clearEverything();
      transcriber.renderModels();
      if (modelsLeft) {
        sayAt($listMsg, 'Your projects and their work were removed, but the speech models or the AI model could not be. Delete them under Speech models, or use your browser\'s Clear site data for this page.', 'warn');
        return;
      }
      sayAt($listMsg, preferenceFailed
        ? 'All marginQDA projects and their work were removed, but your text-size choice could not be. Use your browser\'s Clear site data for this page to finish.'
        : 'All marginQDA data kept here was removed.' + (wasWriting ? ' Writing out a recording was stopped.' : '') + ' Original files, saved project files and backups were not changed.', preferenceFailed ? 'warn' : 'ok');
    }, function () {
      if (removed) { sayAt($listMsg, 'All marginQDA projects were removed, but this page could not clear itself. Please close this tab.', 'warn'); return; }
      sayAt($removeAllMsg, temporary
        ? 'marginQDA could not remove browser storage. Temporary projects on this page are still here. Use your browser\'s Clear site data for this page in a normal browser window.'
        : 'marginQDA could not remove your data. Your projects are still here. Try again. If another marginQDA tab is open, close it first.', 'error');
    }).then(function () { wiping = false; (removed ? $listH : $removeAllNo).focus(); });
  });

  // ---------- Project screen: save one open project file ----------

  $saveProject.addEventListener('click', function () { saveProject(false); });
  document.getElementById('save-light-go').addEventListener('click', function () { saveProject(true); });
  function nameList(files) { return MarginCoding.joinNames(files.slice(0, 5).map(function (f) { return '"' + f.name + '"'; }).concat(files.length > 5 ? [(files.length - 5).toLocaleString() + ' more'] : [])); }
  // light: without the recordings.
  function saveProject(light) {
    if (busy || !current) return;
    var projectId = current.id;
    guarded(async function () {
      sayAt($saveMsg, 'Preparing "' + current.name + '" as a project file. Please wait.');
      var exported = await store.exportProject(projectId);
      if (exported.error) { sayAt($saveMsg, exported.error, 'error'); return; }
      if (light) exported.data = await P.withoutRecordings(exported.data);
      var encoded = await P.encodeAsync(exported.data), gone = P.missing(exported.data.files);
      if (encoded.error) { sayAt($saveMsg, encoded.error, 'error'); return; }
      var url = URL.createObjectURL(new Blob([encoded.text], { type: 'application/json;charset=utf-8' }));
      var a = el('a', { href: url, download: P.downloadName(exported.data.project.name + (!gone.length ? '' : exported.data.files.some(function (f) { return M.isMedia(f) && !f.missing; }) ? ' (without some recordings)' : ' (without recordings)')), hidden: '' });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      sayAt($saveMsg, 'Download started for "' + exported.data.project.name + '". If your browser asks, choose where to save the file. ' + (gone.length ? 'The file has everything except ' + (gone.length === 1 ? 'the recording ' : gone.length.toLocaleString() + ' recordings: ') + nameList(gone) + '. Keep ' + (gone.length === 1 ? 'that recording' : 'those recordings') + ' somewhere safe.' : 'The file holds the whole saved project.'), 'ok');
    }, function () {
      sayAt($saveMsg, 'marginQDA could not make that project file. Try reloading the page, then save it again.', 'error');
    });
  }

  // ---------- Project screen: reports, the AI methods appendix and open data ----------

  function downloadOpenFile(contents, type, name) {
    var url = URL.createObjectURL(new Blob([contents], { type: type }));
    var a = el('a', { href: url, download: name, hidden: '' });
    try {
      document.body.appendChild(a);
      a.click();
    } finally {
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }
  }

  function makeOpenExport(kind, data) {
    if (kind === 'word') return D.report(data);
    if (kind === 'ai-log') return D.appendix(data);
    if (kind === 'markdown') return E.markdown(data);
    if (kind === 'json') return E.json(data);
    return E.csv(data, kind);
  }

  // The message goes under these buttons, and the pressed button gets the keyboard back: it was switched off while working.
  // The note about removed transcripts whose words are still in the AI log: { kind, projectId, ids }. Saying yes to it counts only for
  // that project and the transcripts it names.
  var goneAsk = null;
  function closeGone() { goneAsk = null; document.getElementById('export-gone').hidden = true; document.getElementById('export-gone-text').textContent = ''; }
  async function openExport(kind, button, yes) {
    if (busy || !current) return;
    closeGone();
    var projectId = current.id;
    function tell(msg, kindOfMsg) { sayAt($exportMsg, msg, kindOfMsg); }
    await guarded(async function () {
      tell('Preparing the file. Please wait.');
      var exported = await store.exportProject(projectId);
      if (!current || current.id !== projectId) return;   // the person went elsewhere meanwhile
      if (exported.error) { tell(exported.error, 'error'); return; }
      var gone = (kind === 'word' || kind === 'ai-log') ? S.goneFromLog(exported.data.aiLog || [], exported.data.files) : [];
      if (gone.some(function (f) { return !yes || yes.projectId !== projectId || yes.ids.indexOf(f.id) === -1; })) {
        goneAsk = { kind: kind, projectId: projectId, ids: gone.map(function (f) { return f.id; }) };
        document.getElementById('export-gone-text').textContent = 'You removed ' + nameGone(gone) + ', but the AI log still has words from ' + (gone.length === 1 ? 'it' : 'them') + ', and this Word file would have them too. If someone withdrew from your study, open the AI log and clear those words first.';
        document.getElementById('export-gone').hidden = false;
        tell('Nothing was downloaded yet. Read the note about a removed transcript, then choose.');
        return;
      }
      var made = makeOpenExport(kind, exported.data);
      if (made.error) { tell(made.error, 'error'); return; }
      var name = E.downloadName(exported.data.project.name, kind);
      var type = kind === 'word' || kind === 'ai-log' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : kind === 'markdown' ? 'text/markdown;charset=utf-8' : kind === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8';
      downloadOpenFile(made.bytes || made.text, type, name);
      tell('Download started: "' + name + '". Look in your Downloads folder. If your browser asks, choose where to save the file.', 'ok');
    }, function () {
      tell('marginQDA could not make that file. Nothing was downloaded. Your project is still in this browser. Try reloading the page, then choose the download again.', 'error');
    });
    if (goneAsk) { var h = document.getElementById('export-gone-h'); h.focus(); setTimeout(function () { h.scrollIntoView({ block: 'nearest' }); }, 100); }   // after the message, which scrolls too
    else if (document.activeElement === document.body) button.focus({ preventScroll: true });
  }
  function nameGone(list) { return MarginCoding.joinNames(list.slice(0, 5).map(function (f) { return '"' + f.name + '"'; }).concat(list.length > 5 ? [(list.length - 5).toLocaleString() + ' more'] : [])); }
  function onGone(id, fn) { document.getElementById(id).addEventListener('click', function () { if (!busy && goneAsk) fn(goneAsk, document.getElementById('export-' + goneAsk.kind)); }); }
  onGone('export-gone-yes', function (ask, button) { openExport(ask.kind, button, ask).then(function () { if (!goneAsk && current && current.id === ask.projectId) button.focus(); }); });
  onGone('export-gone-log', function () { closeGone(); go('#project=' + encodeURIComponent(current.id) + '&ai=log'); });
  onGone('export-gone-no', function (ask, button) { closeGone(); sayAt($exportMsg, 'Nothing was downloaded.'); button.focus(); });

  document.getElementById('export-gone').addEventListener('keydown', function (ev) { if (ev.key === 'Escape') { ev.preventDefault(); document.getElementById('export-gone-no').click(); } });

  ['word', 'markdown', 'ai-log', 'json', 'codes', 'passages', 'memos'].forEach(function (kind) {
    document.getElementById('export-' + kind).addEventListener('click', function () { openExport(kind, this); });
  });

  // ---------- Project screen: export a read-only web page ----------

  $exportWeb.addEventListener('click', function () {
    if (busy || !current) return;
    var projectId = current.id;
    guarded(async function () {
      sayAt($webMsg, 'Preparing "' + current.name + '" as a web page. Please wait.');
      var exported = await store.exportProject(projectId);
      if (exported.error) { sayAt($webMsg, exported.error, 'error'); return; }
      var html = W.createHtml(exported.data);
      var url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
      var a = el('a', { href: url, download: W.downloadName(exported.data.project.name), hidden: '' });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      sayAt($webMsg, 'Download started for "' + exported.data.project.name + '". If your browser asks, choose where to save the file. The web page holds the saved research text, codes and memos.', 'ok');
    }, function () {
      sayAt($webMsg, 'marginQDA could not make that web page. Nothing was downloaded. Try reloading the page, then choose Export a web page again.', 'error');
    });
  });

  // ---------- Project screen: the project memo ----------

  var $memoHolder = document.getElementById('project-memo');
  var $memoUndo = document.getElementById('memo-undo');
  var $memoUndoText = document.getElementById('memo-undo-text');
  var $memoUndoBtn = document.getElementById('memo-undo-btn');
  var memoBoxP = null;
  var memoUndoRec = null;   // { projectId, before }: the memo as it was before the last save

  function clearMemoUndo() { memoUndoRec = null; $memoUndo.hidden = true; $memoUndoText.textContent = ''; }

  function drawProjectMemo(project) {
    $memoHolder.textContent = '';
    memoBoxP = memoBox({ id: 'pmemo', key: 'project:' + project.id, label: 'Memo for this project', titled: true, value: project.memo || '',
      hint: 'Your questions, plans and thoughts about the study.', saveLabel: 'Save memo for this project',
      onSave: saveProjectMemo });
    $memoHolder.appendChild(memoBoxP.root);
  }

  function saveProjectMemo(text, box) {
    var pid = current.id;
    guarded(async function () {
      box.setError(null);
      var r = await store.setProjectMemo(pid, text);
      if (r.error) { box.setError(r.error); say(r.error, 'error'); return 'bad'; }
      if (r.unchanged) { box.setValue(r.project.memo); say('The memo has not changed, so nothing was saved.'); return; }
      current = r.project;
      box.setValue(r.project.memo);
      memoUndoRec = { projectId: pid, before: r.before };
      $memoUndoText.textContent = 'You can undo your last memo change.';
      $memoUndoBtn.setAttribute('aria-label', 'Undo: ' + (r.project.memo ? 'saved the project memo' : 'cleared the project memo'));
      $memoUndo.hidden = false;
      var cleared = !r.project.memo;
      say(temporary
        ? (cleared ? 'Project memo cleared' : 'Project memo changed') + ', but it will be lost when you close this page. You can choose Undo.'
        : (cleared ? 'Project memo cleared.' : 'Project memo saved.') + ' You can choose Undo to take it back.', temporary ? 'warn' : 'ok');
    }, function (m) { box.setError(m); say(m, 'error'); }).then(function (res) { if (res === 'bad') box.area.focus(); else box.button.focus(); });
  }

  $memoUndoBtn.addEventListener('click', function () {
    if (busy || !memoUndoRec || !current) return;
    var rec = memoUndoRec;
    guarded(async function () {
      var r = await store.setProjectMemo(rec.projectId, rec.before);
      if (r.error) { clearMemoUndo(); memoBoxP.setError(r.error); say(r.error, 'error'); return; }
      clearMemoUndo();
      if (current && current.id === rec.projectId) { current = r.project; memoBoxP.setValue(r.project.memo); memoBoxP.setError(null); }
      say('Undone. The project memo is back as it was.' + (temporary ? ' It is held on this page only and will be lost when you close it.' : ''), temporary ? 'warn' : 'ok');
    }, function (m) { memoBoxP.setError(m); say(m, 'error'); }).then(function () { if (memoBoxP) memoBoxP.area.focus(); });
  });

  // ---------- Project screen: transcripts ----------

  function clearUndo() {
    undoRec = null; undoCodings = []; undoMemos = [];
    $undo.hidden = true;
    $undoText.textContent = '';
  }

  function fmtDate(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  }

  function fmtTagged(n, f) { return n + (M.isMedia(f) ? ' coded stretch' + (n === 1 ? '' : 'es') : ' coded passage' + (n === 1 ? '' : 's')); }

  function fmtWords(n) { return n.toLocaleString() + (n === 1 ? ' word' : ' words'); }

  async function renderFiles(focus) {
    closeGone();   // it may name too few transcripts now
    var token = routeToken;
    var files = await store.listFiles(current.id);
    var confirmCodings = confirmingId ? await store.listFileCodings(confirmingId) : [];
    var tagged = MarginCoding.countPassages(confirmCodings);   // so the question can say what else goes
    var memoCount = confirmingId ? (await store.listPassageMemos(confirmingId)).length : 0;
    var inLog = confirmingId ? await store.inAiLog(confirmingId) : { own: 0, quoted: 0 };
    if (token !== routeToken) return null;   // a newer screen has taken over; do not draw over it
    $files.textContent = '';
    $filesEmpty.hidden = files.length > 0;
    shell.counts({ files: files.length });
    document.getElementById('fix-open').hidden = !files.some(function (f) { return !M.isMedia(f); });
    var sound = files.filter(function (f) { return M.isMedia(f) && !f.missing; });
    document.getElementById('save-light').hidden = !sound.length;
    document.getElementById('save-light-names').textContent = sound.length ? 'This will leave out: ' + nameList(sound) + ' (' + P.mb(P.recordingBytes(sound)) + ').' : '';
    var gone = P.missing(files);
    document.getElementById('save-gone').hidden = !gone.length;
    document.getElementById('save-gone').textContent = gone.length ? 'This project was opened from a file without all its recordings. ' + (gone.length === 1 ? 'This one is' : 'These are') + ' not here, so a file you save now will not have ' + (gone.length === 1 ? 'it' : 'them') + ': ' + nameList(gone) + '.' : '';
    var names = Object.create(null), written = Object.create(null);
    files.forEach(function (f) { names[f.id] = f.name; if (f.timing && f.timing.recordingId) written[f.timing.recordingId] = true; });
    files.forEach(function (f) {
      var li = el('li', { 'data-id': f.id });
      if (f.missing) li.className = 'gone';
      if (confirmingId === f.id) {
        var g = el('div', { role: 'group', 'aria-label': 'Confirm removing ' + f.name });
        g.appendChild(el('p', { 'class': 'name' }, 'Remove "' + f.name + '" from this project?'));
        g.appendChild(el('p', { 'class': 'hint' }, (M.isMedia(f) ? 'The recording' : 'The transcript') + ' will disappear from this list.' +
          (tagged ? ' Its ' + fmtTagged(tagged, f) + ' will be removed with it.' : '') +
          (memoCount ? ' Your ' + (memoCount === 1 ? '1 memo' : memoCount + ' memos') + ' on ' + (M.isMedia(f) ? 'it' : 'its passages') + ' will go too.' : '') +
          ' You will be able to undo this right after.' +
          (M.isMedia(f) ? ' The copy kept in this browser may stay on this computer\'s disk until you close or reload marginQDA.' : '')));
        if (inLog.own + inLog.quoted) {
          var n = inLog.own + inLog.quoted;
          g.appendChild(el('p', { id: 'remove-log-hint' }, 'The AI log also has words from it, in ' + (n === 1 ? '1 entry' : n.toLocaleString() + ' entries') + (inLog.own ? '' : ', because a code description quotes it') +
            '. If the person withdrew from your study, clear them too. When it was, which AI, and what you decided will stay in the log.'));
          var check = el('div', { 'class': 'check' }), box = el('input', { type: 'checkbox', id: 'remove-log', 'aria-describedby': 'remove-log-hint' });
          box.checked = clearToo;
          box.addEventListener('change', function () { clearToo = box.checked; });
          check.appendChild(box);
          check.appendChild(el('label', { 'for': 'remove-log' }, 'Also clear its words from the AI log. This part cannot be undone. Copies outside the log are not changed.'));
          g.appendChild(check);
        }
        var row = el('div', { 'class': 'row' });
        var yes = el('button', { type: 'button', id: 'remove-yes' }, 'Yes, remove it');
        var no = el('button', { type: 'button', 'class': 'plain', id: 'remove-no' }, 'No, keep it');
        var fromThis = function (u) { return u.recordingId === f.id; };
        yes.addEventListener('click', function () { if (!warnUnsaved(g, row, fromThis)) doRemove(f); });
        no.addEventListener('click', function () {
          if (busy) return;
          confirmingId = null;
          renderFiles('remove-' + f.id).then(function () { say('Kept "' + f.name + '".'); });
        });
        g.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') no.click(); });
        row.appendChild(yes); row.appendChild(no);
        g.appendChild(row);
        warnUnsaved(g, row, fromThis);
        li.appendChild(g);
      } else {
        li.appendChild(el('span', { 'class': 'name' }, f.name));
        var m = el('span', { 'class': 'meta' });
        m.appendChild(document.createTextNode(M.isMedia(f)
          ? (f.kind === 'video' ? 'Video' : 'Audio') + ', length ' + M.lengthLabel(f.duration) + ', added '
          : fmtWords(f.words) + ', added '));
        var tm = el('time', { datetime: f.added }, fmtDate(f.added));
        m.appendChild(tm);
        li.appendChild(m);
        if (f.missing) li.appendChild(el('span', { 'class': 'meta' }, 'The recording is not in this project. Its codes, times and memos are. To add it, choose See codes and times.'));
        if (written[f.id]) li.appendChild(el('span', { 'class': 'meta' }, 'Has a transcript'));
        if (f.timing && names[f.timing.recordingId]) li.appendChild(el('span', { 'class': 'meta' }, 'Transcript of ' + names[f.timing.recordingId]));
        var btns = el('span', { 'class': 'btns' });
        var read = el('button', { type: 'button', id: 'read-' + f.id,
          'aria-label': (f.missing ? 'See codes and times of ' : M.isMedia(f) ? 'Play and code ' : 'Read ') + f.name }, f.missing ? 'See codes and times' : M.isMedia(f) ? 'Play and code' : 'Read');
        read.addEventListener('click', function () { if (busy) return; go('#project=' + current.id + '&file=' + f.id); });
        var rm = el('button', { type: 'button', 'class': 'plain', id: 'remove-' + f.id, 'aria-label': 'Remove ' + f.name }, 'Remove');
        rm.addEventListener('click', function () {
          if (busy) return;
          clearUndo();
          confirmingId = f.id; clearToo = false;
          renderFiles('remove-no').then(function () { say('Remove "' + f.name + '"? Choose Yes or No.' + (document.getElementById('remove-log') ? ' There is also a box to clear its words from the AI log.' : '')); });
        });
        btns.appendChild(read); btns.appendChild(rm);
        li.appendChild(btns);
      }
      $files.appendChild(li);
    });
    if (focus) { var t = document.getElementById(focus); if (t) t.focus(); }
    return files;
  }

  function storageMsg(e, name) {
    if (e && e.name === 'QuotaExceededError') {
      return 'Your browser has no room left to keep "' + name + '". Remove a transcript or recording you no longer need, or free up space on this computer.';
    }
    return 'marginQDA could not save "' + name + '". Try a normal (not private) browser window.';
  }

  function askToKeepStorage() {
    if (asked) return;
    asked = true;
    try {
      if (navigator.storage && navigator.storage.persist) {
        Promise.resolve(navigator.storage.persist()).catch(function () {});
      }
    } catch (e) { /* ignore: only a request */ }
  }

  // On a phone, what was wrong with a file can be under the edge of the window.
  function near(box) { if (box.firstChild) box.scrollIntoView({ block: 'nearest' }); }
  function showFileMsgs(problems, notes) {
    $fileMsgs.textContent = '';
    // Several refused files: say the "how to make a .txt file" steps once, not on every line.
    var how = false;
    if (problems.length > 1) {
      problems = problems.map(function (m) {
        if (m.indexOf(' ' + T.HOW) === -1) return m;
        how = true;
        return m.split(' ' + T.HOW).join('');
      });
    }
    problems.forEach(function (m) { $fileMsgs.appendChild(el('p', { 'class': 'err' }, 'Problem: ' + m)); });
    if (how) $fileMsgs.appendChild(el('p', { 'class': 'note' }, 'How to make a .txt file: ' + T.HOW.charAt(0).toLowerCase() + T.HOW.slice(1)));
    notes.forEach(function (m) { $fileMsgs.appendChild(el('p', { 'class': 'note' }, m)); });
    if (problems.length) $file.setAttribute('aria-invalid', 'true'); else $file.removeAttribute('aria-invalid');
  }

  $file.addEventListener('change', function () {
    var picked = Array.prototype.slice.call($file.files || []);
    $file.value = '';   // so the same file can be picked again
    if (!picked.length || !current) return;
    var projectId = current.id;
    guarded(async function () {
      clearUndo(); confirmingId = null;
      var problems = [], notes = [], added = [], renameNote = null, pageNote = false;
      for (var i = 0; i < picked.length; i++) {
        var file = picked[i];
        var pre = T.checkFile(file.name, file.size);
        if (pre) { problems.push(pre); continue; }
        var bytes;
        try { bytes = new Uint8Array(await file.arrayBuffer()); }
        catch (e) { problems.push('marginQDA could not read "' + file.name + '". Try adding it again.'); continue; }
        if (T.extension(file.name) !== 'txt') {
          sayAt($fileBusy, picked.length > 1 ? 'Reading file ' + (i + 1) + ' of ' + picked.length + ': "' + file.name + '". Please wait.'
                                : 'Reading "' + file.name + '". Please wait.');
        }
        var p = await I.prepare(file.name, bytes);
        if (p.error) { problems.push(p.error); continue; }
        try {
          var r = await store.addFile(projectId, { name: file.name, text: p.text, words: p.words, bytes: p.bytes });
          if (r.error) { problems.push(r.error); continue; }
          added.push(r.file);
          if (p.notes && p.notes.length) { notes = notes.concat(p.notes); pageNote = true; }
          if (p.encoding === 'windows-1252') {
            notes.push('"' + r.file.name + '" was read as Windows text. If any letters look wrong, open the file in a text editor, save it as UTF-8 (Unicode) text, remove this transcript here, and add it again.');
          }
          if (r.renamed) {
            renameNote = ('"' + r.originalName + '" was already in this project, so this one was added as "' + r.file.name + '".');
            notes.push('"' + r.originalName + '" was already in this project, so this one was added as "' + r.file.name + '".');
          }
        } catch (e) { problems.push(storageMsg(e, file.name)); }
      }
      if (added.length) askToKeepStorage();
      showFileMsgs(problems, notes);
      await renderFiles();
      var summary;
      if (!added.length) {
        say(problems.length === 1 ? problems[0] : 'None of those files could be added. The problems are listed under the file picker.', 'error');
        return;
      }
      summary = added.length === 1 ? 'Added "' + added[0].name + '" (' + fmtWords(added[0].words) + ').'
                                   : 'Added ' + added.length + ' transcripts.';
      if (temporary) summary = summary.replace(/\.$/, '') + (added.length === 1 ? ', but it' : ', but they') +
        ' will be lost when you close this page.';
      if (renameNote && added.length === 1) summary += ' ' + renameNote;   // the Windows-text note is shown once, under the picker
      if (pageNote) summary += ' Some pages had no readable text, so their words are missing. See the note under the file picker.';
      if (problems.length) summary += ' ' + problems.length + (problems.length === 1 ? ' file' : ' files') +
        ' could not be added. The problems are listed under the file picker.';
      say(summary, (problems.length || temporary || pageNote) ? 'warn' : 'ok');
    }).then(function () { $file.focus(); near($fileMsgs); });
  });

  function showMediaMsgs(problems, notes) {
    $mediaMsgs.textContent = '';
    problems.forEach(function (m) { $mediaMsgs.appendChild(el('p', { 'class': 'err' }, 'Problem: ' + m)); });
    (notes || []).forEach(function (m) { $mediaMsgs.appendChild(el('p', { 'class': 'note' }, m)); });
    if (problems.length) $media.setAttribute('aria-invalid', 'true'); else $media.removeAttribute('aria-invalid');
  }

  $media.addEventListener('change', function () {
    var picked = Array.prototype.slice.call($media.files || []);
    $media.value = '';
    if (!picked.length || !current) return;
    var projectId = current.id;
    guarded(async function () {
      clearUndo(); confirmingId = null;
      var problems = [], notes = [], added = [];
      for (var i = 0; i < picked.length; i++) {
        var file = picked[i], kind = M.kind(file.name, file.type);
        var pre = M.checkFile(file.name, file.size, file.type);
        if (pre) { problems.push(pre); continue; }
        sayAt($mediaBusy, picked.length > 1 ? 'Checking recording ' + (i + 1) + ' of ' + picked.length + ': "' + file.name + '". Please wait.'
                              : 'Checking "' + file.name + '". Please wait.');
        try {
          if (M.isPlaylist(await file.slice(0, 512).text())) {
            problems.push('"' + file.name + '" is a playlist, not a recording. It only points to files somewhere else, so it was not added.');
            continue;
          }
          var duration = await M.readMetadata(file, kind);
          var r = await store.addFile(projectId, { name: file.name, kind: kind, mime: M.mimeFor(file.name, file.type, kind),
            blob: file, duration: duration, bytes: file.size });
          if (r.error) { problems.push(r.error); continue; }
          added.push(r.file);
          if (r.renamed) notes.push('"' + r.originalName + '" was already in this project, so this one was added as "' + r.file.name + '".');
        } catch (e) {
          if (!e || !e.media) problems.push(storageMsg(e, file.name));   // the recording is fine, but it could not be kept
          else if (/timed out/.test(e.message)) problems.push('Reading "' + file.name + '" took too long, so it was not added. Try adding it once more. If that does not work, try a different copy.');
          else problems.push('"' + file.name + '" could not be played by this browser, so it was not added. It may be damaged, or in a format this browser cannot play. Check that it plays on your computer, then save a copy as MP3 (audio) or MP4 (video) and add that.');
        }
      }
      if (added.length) {
        askToKeepStorage();
        var kept = await store.listFiles(projectId);
        if (P.recordingsTooLarge(kept)) {
          notes.push('The recordings in this project now add up to ' + P.mb(P.recordingBytes(kept)) + '. Save project as a file can hold about 150 MB of recordings, so this project can only be saved without its recordings. ' +
            'If you want the recordings in the file too, remove the large one now, before you code it, and add a smaller copy. An MP3 of the sound is often small enough.');
        }
      }
      showMediaMsgs(problems, notes);
      await renderFiles();
      if (!added.length) {
        say(problems.length === 1 ? problems[0] : 'None of those recordings could be added. The problems are listed under the recording picker.', 'error');
        return;
      }
      var summary = added.length === 1 ? 'Added the recording "' + added[0].name + '".' : 'Added ' + added.length + ' recordings.';
      if (temporary) summary += ' ' + (added.length === 1 ? 'It' : 'They') + ' will be lost when you close this page.';
      if (problems.length) summary += ' Some other files were not added.';
      if (problems.length || notes.length) summary += ' See the notes under the recording picker.';
      say(summary, (temporary || problems.length) ? 'warn' : 'ok');
    }).then(function () { $media.focus(); near($mediaMsgs); });
  });

  // The sound of a recording that was left out of its project file. Nothing else about it changes, so its codes stay.
  var $goneIn = document.getElementById('media-gone-in');
  $goneIn.addEventListener('change', function () {
    var blob = ($goneIn.files || [])[0], id = reader.showing(), project = current;
    $goneIn.value = '';
    fieldError($goneIn, null);
    if (!blob || !id || !project) return;
    var no = null;
    guarded(async function () {
      sayAt($goneBusy, 'Checking "' + blob.name + '". Please wait.');
      var f = await store.getFile(id), print = f && blob.size === f.bytes ? await M.fingerprint(blob) : '', r;
      if (f && f.missing && print === f.print) {
        if (M.isPlaylist(await blob.slice(0, 512).text())) { no = 'That file is a playlist, not a recording, so it was not added.'; return; }
        try { await M.readMetadata(blob, f.kind); } catch (e) {
          if (!e || !e.media) throw e;
          no = /timed out/.test(e.message) ? 'Reading that file took too long, so it was not added. Try once more.' : 'That is the right file, but this browser cannot play it, so it was not added. Try another browser.';
          return;
        }
      }
      r = await store.putRecordingBack(id, blob, print);
      if (r.file) { askToKeepStorage(); return true; }
      no = r.refused === 'other' ? '"' + blob.name + '" is not the same recording, so it was not added. The coded times fit only the original. Choose the file with the size and length shown above.' : r.error;
    }, function (m, kind, e) { no = storageMsg(e, blob.name); }).then(async function (done) {
      if (reader.showing() !== id) return;
      if (no) { say('That recording was not added. The reason is beside Add the file of this recording.', 'error'); fieldError($goneIn, no, true); $goneIn.focus(); return; }
      if (!done) return;
      if (tabs && !temporary) tabs.postMessage({ changed: id });
      await recordingBack('The recording is back. Its codes, times and memos are as they were.' + (temporary ? ' It will be lost when you close this page.' : ''));
      document.getElementById(reader.showing() === id ? (document.getElementById('video-player').hidden ? 'audio-player' : 'video-player') : 'reader-h').focus();
    });
  });
  // The recording on screen can be played now. Everything that was typed stays as it is.
  async function recordingBack(words, where) {
    var id = reader.showing(), project = current;
    if (!(await reader.recordingBack())) return;
    var f = await store.getFile(id);
    if (f && reader.showing() === id) transcriber.showRecording(project, f);
    sayAt(where || $status, words, temporary ? 'warn' : 'ok');
  }

  function doRemove(f) {
    guarded(async function () {
      var r = await store.removeFile(f.id, clearToo);
      confirmingId = null;
      if (r.error) { await renderFiles(); sayAt($filesMsg, r.error, 'error'); return; }
      $readerH.textContent = ''; $readerMeta.textContent = '';   // it may have been the last one read
      undoRec = r.file; undoCodings = r.codings || []; undoMemos = r.memos || [];
      dropDraftsStarting('passage:' + f.id + ':');   // its passages are gone, so are any memos not yet saved for them
      dropDraftsStarting('line:' + f.id + ':');
      transcriber.stopFor([f.id], 'The recording was removed, so writing it out stopped. Nothing was added.');
      if (tabs && !temporary) tabs.postMessage({ removed: f.id });
      $undoText.textContent = 'Removed "' + f.name + '".';
      $undo.hidden = false;
      await renderFiles();
      var passages = MarginCoding.countPassages(undoCodings), here = new Set((await store.listFiles(f.projectId)).map(function (x) { return x.id; }));
      var words = (await store.listAiLog(f.projectId)).flatMap(S.wordsFrom).filter(function (x) { return !here.has(x.id); });
      var ofIt = words.some(function (x) { return x.id === f.id; }), ofOthers = words.some(function (x) { return x.id !== f.id; });
      // On the screen, the Undo line says what was removed. What is left in the AI log has to be seen too.
      var removed = 'Removed "' + f.name + '"' + (passages ? ' and its ' + fmtTagged(passages, f) : '') +
        (undoMemos.length ? (passages ? ', and ' : ' and its ') + (undoMemos.length === 1 ? '1 memo' : undoMemos.length + ' memos') : '') +
        '. You can choose Undo to put it back.';
      var log = (r.cleared ? 'Its words were cleared from ' + (r.cleared === 1 ? '1 entry' : r.cleared.toLocaleString() + ' entries') + ' of the AI log. Undo does not bring those back. ' + COPIES : '') +
        (ofIt ? ' The AI log still has words from it, and goes into the saved project file. You can clear them in the AI log.' :
          r.cleared && ofOthers ? ' The AI log also has words from a transcript you removed before. You can clear them in the AI log.' : '');
      if (log) sayAt($filesMsg, log.trim(), '', removed); else say(removed, 'ok');
    }, function (m, kind) { sayAt($filesMsg, m, kind); }).then(function () { if (undoRec) $undoBtn.focus(); });   // after the buttons are enabled again
  }

  $undoBtn.addEventListener('click', function () {
    if (busy || !undoRec) return;
    var rec = undoRec, recCodings = undoCodings, recMemos = undoMemos;
    guarded(async function () {
      var r = await store.restoreFile(rec, recCodings, recMemos);
      if (r.error) { sayAt($filesMsg, r.error, 'error'); return; }
      clearUndo();
      await renderFiles('read-' + r.file.id);
      var lostNote = r.lostTags ? ' ' + (r.lostTags === 1 ? '1 coded passage' : r.lostTags + ' coded passages') + ' could not come back, because ' +
        (r.lostTags === 1 ? 'its code was' : 'their codes were') + ' deleted.' : '';
      sayAt(lostNote || r.renamed ? $filesMsg : $status, 'Put "' + rec.name + '" back.' + lostNote +
        (r.renamed ? ' Another ' + (M.isMedia(rec) ? 'recording' : 'transcript') + ' had taken that name, so it is now "' + r.file.name + '".' : '') +
        (temporary ? ' It is still held on this page only and will be lost when you close it.' : ''), (temporary || lostNote) ? 'warn' : 'ok');
    }, function (m, kind) { sayAt($filesMsg, m, kind); });
  });

  document.getElementById('back-home').addEventListener('click', function () { if (!busy) go(''); });

  // ---------- Reading view ----------

  var $text = document.getElementById('text');
  function applySize() {
    $text.style.fontSize = SIZES[sizeIndex] + 'rem';
    $sizeLabel.textContent = 'Text size ' + (sizeIndex + 1) + ' of ' + SIZES.length;
  }

  function changeSize(delta) {
    var next = sizeIndex + delta;
    if (next < 0) { say('This is already the smallest text.'); return; }
    if (next >= SIZES.length) { say('This is already the largest text.'); return; }
    sizeIndex = next;
    applySize();
    try { window.localStorage.setItem(SIZE_KEY, String(sizeIndex)); } catch (e) { /* preference only */ }
    say('Text size ' + (sizeIndex + 1) + ' of ' + SIZES.length + '.');
  }
  document.getElementById('smaller').addEventListener('click', function () { changeSize(-1); });
  document.getElementById('larger').addEventListener('click', function () { changeSize(1); });
  document.getElementById('back-top').addEventListener('click', function () {
    $readerH.focus();   // focusing the heading scrolls to the top and keeps keyboard users in place
    window.scrollTo(0, 0);
  });
  document.getElementById('close-text').addEventListener('click', function () { if (current) go('#project=' + current.id); });
  document.getElementById('back-project').addEventListener('click', function () { if (current) go('#project=' + current.id); });

  // ---------- Screens, by the address hash ----------

  function parseHash() {
    var p = new URLSearchParams(location.hash.replace(/^#/, ''));
    return { project: p.get('project'), file: p.get('file'), coding: p.get('coding'), ai: p.get('ai'), ask: p.get('ask'), themes: p.get('themes'), words: p.get('words'), search: p.get('search'), codes: p.get('codes'), view: p.get('view') };
  }

  // view: which part of the project screen, or 'codes' for the codebook without a transcript.
  function show(which, view) {
    $home.hidden = which !== 'home';
    $project.hidden = which !== 'project';
    $reader.hidden = which !== 'reader';
    $ai.hidden = which !== 'ai';
    $aiLog.hidden = which !== 'ailog';
    document.getElementById('ask').hidden = which !== 'ask';
    document.getElementById('themes').hidden = which !== 'themes';
    document.getElementById('words').hidden = which !== 'words';
    document.getElementById('search').hidden = which !== 'search';
    document.body.className = which + (view === 'codes' ? ' codes' : '');
    if (which === 'project') $project.setAttribute('data-view', view);
    shell.show(view || which, which === 'home' || (which === 'ai' && !parseHash().project) ? null : current);
    window.scrollTo(0, 0);
  }

  function arrive(heading, announce, moved, note) {
    if (!moved) { if (note) sayAt($pageMsg, note); return; }
    heading.focus();
    if (note) sayAt($pageMsg, note, '', announce); else say(announce);
  }

  // What to tell the person when a screen closes with a memo they typed and did not save (it is kept).
  function leaveNote(fromReader) {
    var parts = [], stopped = asker.leave() || themer.leave();
    fixer.leave();
    searcher.leave();
    if (stopped) parts.push(stopped);
    if (fromReader) parts.push(fromReader);
    if (!$project.hidden && current && hasDraft('project:' + current.id)) parts.push('Your memo on this project is not saved yet. It is kept for now.');
    return parts.join(' ');
  }

  async function showHome(moved) {
    transcriber.hide();
    ai.hide();
    var note = leaveNote(reader.leave());
    clearMemoUndo();
    show('home');
    document.title = 'Your projects – marginQDA';   // never a project or file name: titles go into browser history
    var projects = await render();
    if (projects === null) return null;   // the address changed while waiting
    arrive($listH, 'Showing all projects.', moved, note);
    return projects;
  }

  var VIEWS = { memo: ['pmemo-h', 'Project memo opened.'], export: ['export-h', 'Save and export opened.'] };
  async function showProject(project, moved, view) {
    if (!VIEWS[view]) view = 'files';
    transcriber.hide();
    ai.hide();
    var note = leaveNote(reader.leave());
    if (!current || current.id !== project.id) clearMemoUndo();
    current = project;
    closeGone();
    show('project', view);
    document.title = 'Project – marginQDA';
    $projectH.textContent = project.name;
    drawProjectMemo(project);
    showFileMsgs([], []);
    showMediaMsgs([]);
    if ((await renderFiles()) === null) return;   // the address changed while waiting
    var token = routeToken;
    await ai.renderProject(project);
    if (token !== routeToken) return;
    if (VIEWS[view]) arrive(document.getElementById(VIEWS[view][0]), VIEWS[view][1], moved, note);
    else arrive($projectH, 'Project "' + project.name + '" opened.', moved, note);
    shell.arrived();
  }

  async function showReader(project, file, moved, jump) {
    var token = routeToken;
    if (!current || current.id !== project.id) clearMemoUndo();
    current = project;
    transcriber.hide();
    ai.hide();
    var note = leaveNote(reader.leave());   // never flash the previous transcript
    show('reader');
    var media = M.isMedia(file);
    document.title = media ? 'Playing a recording – marginQDA' : 'Reading a transcript – marginQDA';
    $readerH.textContent = file.name;
    $readerMeta.textContent = media ? (file.kind === 'video' ? 'Video' : 'Audio') + ', length ' + M.lengthLabel(file.duration) + ', added ' + fmtDate(file.added) + '.' : fmtWords(file.words) + ', added ' + fmtDate(file.added) + '.';
    applySize();
    if (answer && answer.fileId !== file.id) answer = null;
    document.getElementById('back-ask').hidden = !answer;
    document.getElementById('back-ask').textContent = answer && answer.search ? 'Back to your search' : answer && answer.themes ? 'Back to the themes' : 'Back to your answer';
    if (jump) jump.failed = function () { $readerH.focus(); };   // the passage is gone: start at the top, the message says why
    if (!(await reader.open(project, file, function () { return token !== routeToken; }, jump))) return;   // the address changed while waiting
    if (media && !file.missing) transcriber.showRecording(project, file);
    if (!jump) arrive($readerH, (file.missing ? 'Showing the codes and times of "' : media ? 'Playing "' : 'Reading "') + file.name + '".', moved, note);
    else if (note) sayAt($pageMsg, note);   // a jump puts focus on the passage itself once it is drawn
  }

  // The codebook on its own, without a transcript.
  async function showCodes(project, moved) {
    var token = routeToken;
    if (!current || current.id !== project.id) clearMemoUndo();
    current = project;
    transcriber.hide();
    ai.hide();
    var note = leaveNote(reader.leave());
    show('reader', 'codes');
    document.title = 'Codes – marginQDA';
    $readerH.textContent = 'Codes';
    $readerMeta.textContent = '';
    answer = null;
    document.getElementById('back-ask').hidden = true;
    if (!(await reader.openBook(project, function () { return token !== routeToken; }))) return;
    arrive($readerH, 'Codes opened.', moved, note);
  }

  // The AI settings (for a project, or from Home when project is null) and the AI log of a project.
  async function showAi(project, which, moved, fileId, from) {
    var token = routeToken;
    transcriber.hide();
    ai.hide();
    var note = leaveNote(reader.leave());
    if (project && (!current || current.id !== project.id)) clearMemoUndo();
    if (project) current = project;
    var log = which === 'log';
    show(log ? 'ailog' : 'ai');
    document.title = (log ? 'AI log' : 'AI settings') + ' – marginQDA';
    await (log ? ai.showLog(project) : ai.showSettings(project, fileId, from));
    if (token !== routeToken) return;
    arrive(document.getElementById(log ? 'ailog-h' : 'ai-h'), log ? 'AI log opened.' : 'AI settings opened.', moved, note);
  }

  async function showAsk(project, id, moved) {
    var token = routeToken, n = answer && answer.ask === id ? answer.n : 0;
    answer = null;
    transcriber.hide();
    ai.hide();
    var note = leaveNote(reader.leave());
    if (!current || current.id !== project.id) clearMemoUndo();
    current = project;
    show('ask');
    document.title = 'Ask your data – marginQDA';   // never the question
    var there = await asker.show(project, id, n);
    if (!there || token !== routeToken) return;
    if (there === 'placed') { if (note) sayAt($pageMsg, note); return; }
    var old = id !== 'new' && !document.getElementById('qa-result').hidden;
    arrive(document.getElementById(old ? 'qa-r-h' : 'qa-h'), old ? 'Your question opened.' : 'Ask your data opened.', moved, note);
  }

  async function showThemes(project, moved) {
    var token = routeToken, key = answer && answer.themes;
    answer = null;
    transcriber.hide();
    ai.hide();
    var note = leaveNote(reader.leave());
    if (!current || current.id !== project.id) clearMemoUndo();
    current = project;
    show('themes');
    document.title = 'Find themes – marginQDA';
    var there = await themer.show(project, key);
    if (!there || token !== routeToken) return;
    if (there === 'placed') { if (note) sayAt($pageMsg, note); return; }
    arrive(document.getElementById('th-h'), 'Find themes opened.', moved, note);
  }

  async function showWords(project, moved) {
    var token = routeToken;
    transcriber.hide();
    ai.hide();
    var note = leaveNote(reader.leave());
    if (!current || current.id !== project.id) clearMemoUndo();
    current = project;
    show('words');
    document.title = 'Fix a word – marginQDA';
    if (!(await fixer.show(project)) || token !== routeToken) return;
    arrive(document.getElementById('fw-h'), 'Fix a word opened.', moved, note);
  }

  async function showSearch(project, moved) {
    var token = routeToken, back = !!(answer && answer.search);
    answer = null;
    transcriber.hide();
    ai.hide();
    var note = leaveNote(reader.leave());
    if (!current || current.id !== project.id) clearMemoUndo();
    current = project;
    show('search');
    document.title = 'Search – marginQDA';   // never what was typed
    var there = await searcher.show(project, back);
    if (!there || token !== routeToken) return;
    if (there === 'placed') { if (note) sayAt($pageMsg, note); return; }
    arrive(document.getElementById('sr-h'), 'Search opened.', moved, note);
  }

  async function route(moved) {
    var token = ++routeToken, r = parseHash(), to = place;
    place = null;   // for this one address only
    // Undo for a removed transcript stays while the person only looks around (a transcript, Home, back to the project).
    // It ends when they change something, or open a different project.
    if (undoRec && r.project && undoRec.projectId !== r.project) clearUndo();
    confirmingId = null; editing = null; confirmingProjectId = null;
    $removeAllConfirm.hidden = true;
    if (!r.project) { return r.ai ? showAi(null, 'settings', moved) : showHome(moved); }
    var project = await store.getProject(r.project);
    if (token !== routeToken) return;
    if (!project) {
      dropDraft('project:' + r.project);
      history.replaceState(null, '', location.pathname + location.search);
      await showHome(false);
      sayAt($pageMsg, 'That project could not be found. It may be in a different browser.', 'error');
      return;
    }
    if (r.ai) return showAi(project, r.ai, moved, r.file, r.ask ? 'ask' : r.themes ? 'themes' : null);
    if (r.ask) return showAsk(project, r.ask, moved);
    if (r.themes) return showThemes(project, moved);
    if (r.words) return showWords(project, moved);
    if (r.search) return showSearch(project, moved);
    if (r.codes) return showCodes(project, moved);
    if (r.file) {
      var file = await store.getFile(r.file);
      if (token !== routeToken) return;
      if (file && file.projectId === project.id) {
        var jump = null;
        if (r.coding) {   // once only: take the coding out of the address before drawing
          history.replaceState(null, '', location.pathname + location.search + '#project=' + encodeURIComponent(project.id) + '&file=' + encodeURIComponent(file.id));
          jump = { coding: r.coding };
        } else if (to && to.fileId === file.id) jump = { place: to };
        await showReader(project, file, moved, jump);
        return;
      }
      history.replaceState(null, '', location.pathname + location.search + '#project=' + project.id);
      await showProject(project, false);
      sayAt($pageMsg, 'That recording or transcript could not be found.', 'error');
      return;
    }
    await showProject(project, moved, r.view);
  }

  document.querySelector('.skip').addEventListener('click', function (ev) {
    ev.preventDefault();   // move focus only; the address (and so the screen) stays as it is
    document.getElementById('main').focus();
  });

  window.addEventListener('hashchange', function () {
    // An address the app does not know (a stray link, for example) changes nothing.
    var h = location.hash.replace(/^#/, '');
    if (h && !new URLSearchParams(h).has('project') && !new URLSearchParams(h).has('ai')) return;
    route(true).catch(function () { sayAt($pageMsg, 'marginQDA could not open that. Try reloading the page.', 'error'); });
  });

  async function start() {
    say('Loading your projects...');
    try {
      await store.list();   // is storage really there? (a missing or blocked IndexedDB fails here)
    } catch (e) {
      // Hold projects in memory only, and say so.
      temporary = true;
      store = counted(S.createStore(S.memoryBackend()));
      $warn.textContent = TEMP_WARN;
      $warn.hidden = false;
      document.querySelector('.keep').hidden = true;
      history.replaceState(null, '', location.pathname + location.search);
      await showHome(false);
      say('Projects will not be kept.', 'error');
      return;
    }
    say('');
    try {
      await route(false);
    } catch (e) {
      try { history.replaceState(null, '', location.pathname + location.search); await showHome(false); } catch (e2) { /* the message below still tells the person */ }
      sayAt($pageMsg, 'marginQDA could not open that. Try reloading the page.', 'error');
      return;
    }
    if (lastPlace === $pageMsg) return;   // it says what went wrong with the address
    if (!$home.hidden) {
      var n = $list.children.length;
      say(n ? n + (n === 1 ? ' project' : ' projects') + ' loaded.' : '');
    } else {
      say('');
    }
  }
  start();
})();
