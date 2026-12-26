// SPDX-License-Identifier: AGPL-3.0-only
// Project storage. Logic is separate from the storage backend so it can be tested without a browser.
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var T = isNode ? require('./transcript.js') : root.MarginTranscript;
  var C = isNode ? require('./coding.js') : root.MarginCoding;
  var B = isNode ? require('./codebook.js') : root.MarginCodebook;
  var M = isNode ? require('./media.js') : root.MarginMedia;
  var S = isNode ? require('./speech.js') : root.MarginSpeech;
  var R = isNode ? require('./share.js') : root.MarginShare;
  var W = isNode ? require('./words.js') : root.MarginWords;

  function makeId(prefix) {
    return (prefix || 'p') + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function meta(f) {   // a file without its large content, for lists
    var m = Object.assign({}, f);
    delete m.text;
    delete m.blob;
    delete m.data;
    if (m.timing) m.timing = { recordingId: m.timing.recordingId, model: m.timing.model, language: m.timing.language };   // no word times in lists
    return m;
  }

  // What putFileWithCodings writes if the caller does not say: the codings whose code is still there.
  function onlyAlive(list) {
    return function (codes) {
      var alive = new Set(codes.map(function (c) { return c.id; }));
      return { codings: list.filter(function (c) { return alive.has(c.codeId); }), notes: [] };
    };
  }
  // A merge leaves a note of which code went into which, for codings that come back later with a removed transcript.
  function mergeKey(projectId, codeId) { return 'merged:' + projectId + ':' + (codeId || ''); }
  function utf8Length(text) { return new Blob([text]).size; }
  function sameList(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function byId(a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; }
  // A transcript's words can be corrected, so a passage picked on screen must still read the same when it is tagged.
  function stillReads(file, record) { return !file || M.isMedia(file) || file.text.slice(record.start, record.end) === record.text; }

  // A copy of a checked project file with new ids everywhere, links kept. Each kind of record has its own id map.
  function freshCopy(data) {
    var fileIds = new Map(), codeIds = new Map(), used = new Set();
    // Thousands of ids are made within a few milliseconds, so draw again until each one is unused in this copy.
    function makeId(prefix) {
      var out;
      do { out = (prefix || 'p') + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); } while (used.has(out));
      used.add(out);
      return out;
    }
    var project = Object.assign({}, data.project, { id: makeId() });
    var files = data.files.map(function (f) {
      fileIds.set(f.id, makeId('f'));
      return Object.assign({}, f, { id: fileIds.get(f.id), projectId: project.id });
    });
    files.forEach(function (f) {   // after every file has its new id, whatever order they came in
      if (f.timing) f.timing = Object.assign({}, f.timing, { recordingId: fileIds.get(f.timing.recordingId) || null });
    });
    data.codes.forEach(function (c) { codeIds.set(c.id, makeId('k')); });
    var codes = data.codes.map(function (c) {
      var out = Object.assign({}, c, { id: codeIds.get(c.id), projectId: project.id });
      if (c.parentId != null) out.parentId = codeIds.get(c.parentId);
      return out;
    });
    var codings = data.codings.map(function (c) {
      return Object.assign({}, c, { id: makeId('c'), projectId: project.id, fileId: fileIds.get(c.fileId), codeId: codeIds.get(c.codeId) });
    });
    var passageMemos = data.passageMemos.map(function (m) {
      var fileId = fileIds.get(m.fileId);
      return Object.assign({}, m, { id: B.passageKey(fileId, m.start, m.end), projectId: project.id, fileId: fileId });
    });
    var logIds = new Map(), askIds = new Map();
    (data.aiLog || []).forEach(function (e) {
      logIds.set(e.id, makeId('a'));
      (e.codes || []).map(function (c) { return c.id; }).concat((e.codes || []).map(function (c) { return c.from; }), e.theme).forEach(function (x) { if (x && !codeIds.has(x)) codeIds.set(x, makeId('k')); });   // a code that was removed since
      if (e.ask && !askIds.has(e.ask)) askIds.set(e.ask, makeId('q'));
      [e].concat(e.cites || []).forEach(function (x) { if (x.fileId && !fileIds.has(x.fileId)) fileIds.set(x.fileId, makeId('f')); });   // its transcript was removed: one id that nothing else has
    });
    var aiLog = (data.aiLog || []).map(function (e) {
      var out = Object.assign({}, e, { id: logIds.get(e.id), projectId: project.id });
      if (e.fileId) out.fileId = fileIds.get(e.fileId);
      if (e.ask) out.ask = askIds.get(e.ask);
      if (e.cites) out.cites = e.cites.map(function (c) { return Object.assign({}, c, { fileId: fileIds.get(c.fileId) }); });
      if (e.codes) out.codes = e.codes.map(function (c) { return Object.assign({}, c, { id: codeIds.get(c.id) }, c.from ? { from: codeIds.get(c.from) } : {}); });
      if (e.theme) out.theme = codeIds.get(e.theme);
      if (e.about) out.about = logIds.get(e.about) || makeId('a');
      return out;
    });
    return { project: project, files: files, codes: codes, codings: codings, passageMemos: passageMemos, aiLog: aiLog };
  }

  var REMOVED = '[removed]';   // stands in the AI log for the words of a transcript that was removed
  var CLEARED = ['file', 'prompt', 'response', 'error', 'suggested', 'quote', 'why', 'code', 'passage'];
  // Does this entry of the AI log still hold words of its transcript?
  function hasWords(e) { return !e.event && !e.cleared && !!(e.fileId || (e.cites && e.cites.length)); }
  // The transcripts whose words are in it: [{ id, name }]. The written answer to a question can hold words of several.
  function wordsFrom(e) {
    if (!hasWords(e)) return [];
    if (e.fileId) return [{ id: e.fileId, name: e.file }];
    var by = new Map();
    e.cites.forEach(function (c) { if (!by.has(c.fileId)) by.set(c.fileId, { id: c.fileId, name: c.file }); });
    return Array.from(by.values());
  }
  // The same for a whole log: a Map from each entry to its transcripts. A decision about a theme has no transcript of its own: it repeats
  // what the AI said in the request it is about, so it has the words of the same ones.
  function wordsInLog(log) {
    var by = new Map(), out = new Map();
    log.forEach(function (e) { by.set(e.id, e); });
    log.forEach(function (e) { out.set(e, e.about && e.themes && !e.cleared ? (by.has(e.about) ? wordsFrom(by.get(e.about)) : []) : wordsFrom(e)); });
    return out;
  }
  // Transcripts that are not in the project any more while the log still has their words: [{ id, name, n: number of entries }].
  function goneFromLog(log, files) {
    var here = new Set(files.map(function (f) { return f.id; })), by = new Map(), words = wordsInLog(log);
    log.forEach(function (e) {
      words.get(e).forEach(function (f) {
        if (here.has(f.id)) return;
        if (!by.has(f.id)) by.set(f.id, { id: f.id, name: f.name, n: 0 });
        by.get(f.id).n++;
      });
    });
    return Array.from(by.values());
  }
  function holding(log, fileId) { var w = wordsInLog(log); return log.filter(function (e) { return w.get(e).some(function (f) { return f.id === fileId; }); }); }

  // The first of name, "name (2)", "name (3)"... that no project in the list uses.
  function freeName(name, projects) {
    var taken = new Set(projects.map(function (p) { return p.name.toLowerCase(); }));
    var out = name;
    for (var n = 2; taken.has(out.toLowerCase()); n++) out = name + ' (' + n + ')';
    return out;
  }

  function cleanName(name) {
    return String(name == null ? '' : name).replace(/\s+/g, ' ').trim();
  }

  // backend: projects: getAll(), put(project), removeProjectCascade(id), removeAll()
  //          files:    getFiles(projectId), getFile(id), putFile(file), deleteFile(id)   (putFile checks the project in its write)
  //          codes:    getCodes(projectId), putCodeIfNameFree(code)   (checks the project and name in the same transaction)
  //          codings:  getCodings(projectId), getFileCodings(fileId), getCoding(id), putCodings(list), deleteCodings(ids)
  //          delete or merge a code: removeCodeCascade(codeId, fn, otherId), restoreCodeCascade(projectId, codeId, fileIds, fn)
  //                    (each one transaction; with otherId, fn also gets the codings of that code). Both can write the note of a merge,
  //                    a settings record: { id: mergeKey, into: codeId, came: [] }. It holds ids only.
  //          any:      mutate(kind, id, fn)   kind is 'project', 'code' or 'coding'. Reads the record (for a code, all codes of its
  //                    project too), calls fn(record, codes), and writes fn's { record } if it gives one, all in one transaction.
  //                    Resolves to { missing: true } or fn's answer.
  //          passage memos: getPassageMemos(fileId), mutatePassageMemo(fileId, key, fn)   (one transaction: checks the transcript, then writes what fn gives)
  //          transcripts: addTranscript(recordingId, projectId, make), mutateTranscript(fileId, fn)   (each one transaction)
  //          AI log:   getAiLog(projectId), countAiLog(projectId), addAiLog(projectId, ids of transcripts, make(project, the transcripts found)), mutateAiLog(id, fn)
  //          settings: getSetting(id), putSetting(record), deleteSetting(id), mutateSetting(id, fn)   (for this browser, not for one project)
  //          both:     putFileWithCodings(file, codings, memos, fn)   (each is one all-or-nothing change; fn(codes, notes of merges)
  //                    says, in that same transaction, which codings to put and which notes to write; without fn, those whose code is there)
  function createStore(backend, now) {
    now = now || function () { return new Date().toISOString(); };

    async function list() {
      const all = await backend.getAll();
      return all.sort(function (a, b) { return a.created < b.created ? -1 : a.created > b.created ? 1 : 0; });
    }

    function check(name, existing, selfId) {
      const n = cleanName(name);
      if (!n) return { error: 'Please type a name for the project.' };
      const clash = existing.find(function (p) {
        return p.id !== selfId && p.name.toLowerCase() === n.toLowerCase();
      });
      if (clash) return { error: 'You already have a project called "' + clash.name + '". Please pick a different name.' };
      return { name: n };
    }

    // Run one change at a time, so two quick submits cannot both pass the name check.
    let chain = Promise.resolve();
    function serial(fn) {
      const run = chain.then(fn);
      chain = run.catch(function () {});
      return run;
    }

    function create(name) { return serial(function () { return doCreate(name); }); }
    function rename(id, name) { return serial(function () { return doRename(id, name); }); }

    async function getProject(id) {
      var all = await list();
      return all.find(function (p) { return p.id === id; }) || null;
    }

    // One read transaction gives a consistent snapshot of every record in the project.
    async function exportProject(id) {
      var data = await backend.getProjectData(id);
      if (!data) return { error: 'That project could not be found.' };
      return { data: data };
    }

    // An opened file always becomes a new project with new ids, so it can never replace or touch existing work,
    // and opening the same file twice gives two separate projects. A taken name gets " (2)", " (3)" and so on.
    function importProject(data) { return serial(function () { return backend.putProjectData(freshCopy(data)); }); }
    function deleteProject(id) { return serial(function () { return doDeleteProject(id); }); }
    function removeAll() { return serial(function () { return backend.removeAll(); }); }

    async function listFiles(projectId) {
      var all = await backend.getFiles(projectId);
      return all.map(meta).sort(function (a, b) {
        return a.added < b.added ? -1 : a.added > b.added ? 1 : (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
      });
    }

    async function getFile(id) { return (await backend.getFile(id)) || null; }

    // prepared: { name, text, words, bytes }, or a media record with kind, mime, blob and duration.
    // A same-named file gets " (2)" etc.
    function addFile(projectId, prepared) { return serial(function () { return doAddFile(projectId, prepared); }); }
    // clearLog: also clear its words from the AI log, in the same write.
    function removeFile(id, clearLog) { return serial(function () { return doRemoveFile(id, clearLog); }); }
    function restoreFile(record, codings, memos) { return serial(function () { return doRestoreFile(record, codings, memos); }); }

    async function placeFile(record, codings, memos) {
      if (!(await getProject(record.projectId))) return { error: 'That project could not be found.' };
      var names = (await backend.getFiles(record.projectId)).map(function (f) { return f.name; });
      var name = T.uniqueName(record.name, names);
      var file = Object.assign({}, record, { name: name });
      var lost = 0, put;
      if ((codings && codings.length) || (memos && memos.length)) {
        // The transcript and its codings come back together. A coding whose code was merged since goes to the code that was kept.
        // One whose code was deleted is left out (the write checks the codes in the same transaction), and counted.
        put = await backend.putFileWithCodings(file, codings || [], memos || [], function (codes, notes) {
          return rehome(record.projectId, codings || [], codes, notes);
        });
        if (put.missing === 'project') return { error: 'That project was deleted in another window, so nothing was added.' };
        lost = put.lost;
      } else {
        put = await backend.putFile(file);
        if (put && put.missing === 'project') return { error: 'That project was deleted in another window, so nothing was added.' };
      }
      return { file: meta(file), renamed: name !== record.name, originalName: record.name, lostTags: lost };
    }

    // Where the codings of a returning transcript go. Those whose code is still there come back as they were. Those whose code was
    // merged go to the code that was kept, one for each place. Each merge they passed through notes, for Undo of that merge, the coding
    // that stands there now (id), the ones that came through this merge (from), and the others that it also stands for (stays).
    function rehome(projectId, list, codes, notes) {
      var alive = new Set(codes.map(function (c) { return c.id; }));
      var byKey = new Map(notes.map(function (n) { return [n.id, Object.assign({}, n, { came: n.came.slice() })]; }));
      var put = [], groups = new Map(), lost = 0;
      function at(c, codeId) { return JSON.stringify([codeId, c.start, c.end]); }
      list.forEach(function (c) {
        if (!alive.has(c.codeId)) return;
        put.push(c);
        groups.set(at(c, c.codeId), { id: c.id, members: [{ id: c.id, path: [] }] });
      });
      list.forEach(function (c) {
        if (alive.has(c.codeId)) return;
        var id = c.codeId, path = [], note;
        while (!alive.has(id) && (note = byKey.get(mergeKey(projectId, id))) && path.indexOf(note) === -1) { path.push(note); id = note.into; }
        if (!alive.has(id)) { lost++; return; }
        var group = groups.get(at(c, id));
        if (!group) { groups.set(at(c, id), group = { id: c.id, members: [] }); put.push(Object.assign({}, c, { codeId: id })); }
        group.members.push({ id: c.id, path: path });
      });
      var changed = new Set();
      groups.forEach(function (group) {
        new Set([].concat.apply([], group.members.map(function (x) { return x.path; }))).forEach(function (note) {
          var here = function (x) { return x.path.indexOf(note) !== -1; }, idOf = function (x) { return x.id; };
          note.came.push({ id: group.id, from: group.members.filter(here).map(idOf), stays: group.members.filter(function (x) { return !here(x); }).map(idOf) });
          changed.add(note);
        });
      });
      return { codings: put, notes: Array.from(changed), lost: lost };
    }

    async function doAddFile(projectId, p) {
      var t = now();
      var record = { id: makeId('f'), projectId: projectId, name: p.name, text: p.text,
        words: p.words, bytes: p.bytes, added: t };
      if (M.isMedia(p)) {
        record.kind = p.kind;
        record.mime = p.mime;
        record.blob = p.blob;
        record.duration = p.duration;
      }
      return placeFile(record);
    }

    async function doRemoveFile(id, clearLog) {
      // One all-or-nothing change: read the transcript and its codings, delete both. A coding added in
      // another tab cannot slip in between, so no coding is ever left without its transcript.
      var cleared = 0;
      var r = await backend.removeFileCascade(id, clearLog ? function (file, log) {
        var put = clearedLog(file.projectId, id, log, file.text);
        cleared = howMany(put);
        return put;
      } : null);
      if (!r) return { error: 'That recording or transcript could not be found.' };
      return { file: r.file, codings: r.codings, memos: r.memos || [], cleared: cleared };   // the full records, kept so Undo can put them back
    }

    // Puts the sound back into a recording that came from a file saved without it. blob: what the person chose. It has to be the same recording:
    // the coded times would be wrong on another one. print: MarginMedia.fingerprint(blob).
    function putRecordingBack(fileId, blob, print) {
      return serial(async function () {
        var r = await backend.mutateTranscript(fileId, function (file) {
          if (!M.isMedia(file) || !file.missing) return { out: { error: 'This recording is already here.', refused: 'here' } };
          if (blob.size !== file.bytes || print !== file.print) return { out: { refused: 'other' } };
          var next = Object.assign({}, file, { blob: blob });
          delete next.missing; delete next.print;
          return { file: next, out: { file: meta(next) } };
        });
        return r.missing ? { error: 'That recording was removed in another window, so nothing was changed.', refused: 'gone' } : r;
      });
    }

    async function doRestoreFile(record, codings, memos) { return placeFile(record, codings || [], memos || []); }

    async function doDeleteProject(id) {
      var gone = await backend.removeProjectCascade(id);
      if (!gone) return { error: 'That project could not be found. It may already have been deleted.' };
      return gone;   // { project, fileIds, codeIds }: the page drops unsaved memos that belonged to them
    }

    // ---------- transcripts made from recordings (T11) ----------

    // made: { name (optional), text, marks, model, language }.
    function addTranscript(projectId, recordingId, made) { return serial(function () { return doAddTranscript(projectId, recordingId, made); }); }
    // Corrects the line that starts at `start`. oldLine is what the screen showed there.
    // okayed: the passages a { confirm } answer showed the person, once they have chosen to save anyway.
    function editLine(fileId, start, oldLine, newLine, okayed) { return serial(function () { return doEditLine(fileId, start, oldLine, newLine, okayed); }); }
    function undoEditLine(undo) { return serial(function () { return doUndoEditLine(undo); }); }

    // p.unlinked: the name of a recording that may be gone by now. If it is, the transcript is added linked to none.
    async function doAddTranscript(projectId, recordingId, p) {
      var text = String(p.text || ''), language = String(p.language || ''), model = String(p.model || '');
      if (!text || !S.checkMarks(p.marks, text.length) || !model || model.length > 40 || !language || language.length > 40) {
        return { error: 'The transcript was not complete, so nothing was added.' };
      }
      var r = await backend.addTranscript(projectId, recordingId, function (recording, names) {
        if (!recording && !p.unlinked) return null;
        var base = cleanName(p.name) || (recording ? recording.name : String(p.unlinked)) + ' (transcript)', name = base;
        var taken = new Set(names.map(function (n) { return n.toLowerCase(); }));
        for (var i = 2; taken.has(name.toLowerCase()); i++) name = base + ' (' + i + ')';
        return { id: makeId('f'), projectId: projectId, name: name, text: text, words: C.wordsIn(text, 0, text.length),
          bytes: utf8Length(text), added: now(),
          timing: { recordingId: recording ? recordingId : null, model: model, language: language, marks: p.marks.slice() } };
      });
      if (r.missing === 'project') return { error: 'That project was deleted, so the transcript was not added.', missing: 'project' };
      if (r.missing === 'recording') return { error: 'That recording was deleted, so the transcript was not added.', missing: 'recording' };
      return { file: meta(r.written) };
    }

    function changedMeanwhile() {
      return { error: 'This transcript was changed somewhere else, so nothing was changed. Open it again and try once more.', refused: 'changed' };
    }

    // Two passages that now cover exactly the same words become one: a code is kept once, and memos are joined.
    function mergeCodings(list) {
      var seen = new Set();
      return list.filter(function (c) {
        var k = JSON.stringify([c.fileId, c.codeId, c.start, c.end]);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }
    function mergeMemos(list) {
      var found = new Map();
      list.forEach(function (m) {
        var id = B.passageKey(m.fileId, m.start, m.end), had = found.get(id);
        found.set(id, had ? Object.assign({}, had, { memo: had.memo + '\n\n' + m.memo }) : Object.assign({}, m, { id: id }));
      });
      return Array.from(found.values());
    }

    // The writes that turn the lists `from` into the lists `to`.
    function changes(from, to) {
      var old = new Map(from.map(function (r) { return [r.id, r]; })), keep = new Set(to.map(function (r) { return r.id; }));
      return {
        put: to.filter(function (r) { return !old.has(r.id) || !sameList(old.get(r.id), r); }),
        del: from.filter(function (r) { return !keep.has(r.id); }).map(function (r) { return r.id; })
      };
    }
    function write(file, codings, memos, nextCodings, nextMemos) {
      var c = changes(codings, nextCodings), m = changes(memos, nextMemos);
      return { file: file, putCodings: c.put, delCodings: c.del, putMemos: m.put, delMemos: m.del };
    }

    async function doEditLine(fileId, start, oldLine, newLine, okayed) {
      var r = await backend.mutateTranscript(fileId, function (file, codings, memos) {
        if (!file.timing) return { out: { error: 'Only a transcript made from a recording can be corrected.', refused: 'gone' } };
        var end = start + String(oldLine).length;
        if (file.text.slice(start, end) !== oldLine) return { out: changedMeanwhile() };
        codings.sort(byId); memos.sort(byId);
        var e = S.editLine(file.text, file.timing.marks, codings, start, end, newLine, memos);
        if (e.refused) {
          var why = e.refused === 'coding' ? (e.what === 'memo' ?
              'This change would remove words you have written a memo about. Remove the memo first, or keep some of those words.' :
              'This change would remove words you have coded. Remove the code first, or keep some of those words.') :
            e.refused === 'blank' ? 'A line cannot be empty. Type the words that were said.' :
            e.refused === 'newline' ? 'Keep each line as one line, without Enter.' : null;
          return { out: why ? { error: why, refused: e.refused } : changedMeanwhile() };
        }
        if (e.unchanged) return { out: { unchanged: true, file: meta(file), text: file.text, marks: file.timing.marks } };
        // Asked again if what would be covered is no longer what was shown (another tab added a code).
        if (e.confirm && JSON.stringify(e.confirm) !== JSON.stringify(okayed)) return { out: { confirm: true, passages: e.confirm } };
        var nextCodings = mergeCodings(e.codings), nextMemos = mergeMemos(e.memos).sort(byId);
        var next = Object.assign({}, file, { text: e.text, words: C.wordsIn(e.text, 0, e.text.length), bytes: utf8Length(e.text),
          timing: Object.assign({}, file.timing, { marks: e.marks }) });
        var w = write(next, codings, memos, nextCodings, nextMemos);
        w.out = { file: meta(next), text: e.text, marks: e.marks, undo: { fileId: fileId,
          before: { text: file.text, marks: file.timing.marks, words: file.words, bytes: file.bytes, codings: codings, memos: memos },
          after: { text: e.text, marks: e.marks, codings: nextCodings, memos: nextMemos } } };
        return w;
      });
      return r.missing ? { error: 'That transcript could not be found. It may have been removed in another window.', refused: 'gone' } : r;
    }

    // Puts the line, its codes and its memos back, only if nothing about this transcript has changed since.
    async function doUndoEditLine(undo) {
      var r = await backend.mutateTranscript(undo.fileId, function (file, codings, memos) {
        codings.sort(byId); memos.sort(byId);
        var a = undo.after, b = undo.before;
        if (!file.timing || file.text !== a.text || !sameList(file.timing.marks, a.marks) ||
            !sameList(codings, a.codings.slice().sort(byId)) || !sameList(memos, a.memos)) {
          return { out: { error: 'This transcript, or its codes or memos, changed after that correction, so it was not undone.', refused: 'changed' } };
        }
        var old = Object.assign({}, file, { text: b.text, words: b.words, bytes: b.bytes,
          timing: Object.assign({}, file.timing, { marks: b.marks }) });
        var w = write(old, codings, memos, b.codings, b.memos);
        w.out = { file: meta(old), text: b.text, marks: b.marks };
        return w;
      });
      return r.missing ? { error: 'That transcript could not be found. It may have been removed in another window.', refused: 'gone' } : r;
    }

    // ---------- fixing a word everywhere (T11b) ----------

    // list: [{ fileId, length: of the text that was searched, edits: [{ start, end, was, now }] in reading order }]. All transcripts are changed
    // together, or none is. Resolves to { undo } or { error }. undo is for undoFixWords, and holds each transcript as it was and as it is now.
    function fixWords(projectId, list) {
      return serial(async function () {
        return backend.mutateTranscripts(list.map(function (x) { return x.fileId; }), function (all) {
          var writes = [], undo = [];
          for (var i = 0; i < all.length; i++) {
            var x = all[i], f = x && x.file, edits = list[i].edits, at = 0;
            var fits = f && f.projectId === projectId && !M.isMedia(f) && f.text.length === list[i].length && edits.length && edits.every(function (e) {
              var ok = e.start >= at && e.end > e.start && f.text.slice(e.start, e.end) === e.was && e.now === W.clean(e.now) && !!e.now;
              at = e.end;
              return ok;
            });
            if (!fits) return { out: { error: 'A transcript was changed or removed in another window, so nothing was changed. Look for the matches again.' } };
            x.codings.sort(byId); x.memos.sort(byId);
            var r = W.apply(f.text, f.timing ? f.timing.marks : null, x.codings, x.memos, edits), codings = mergeCodings(r.codings), memos = mergeMemos(r.memos).sort(byId);
            writes.push(write(retold(f, r.text, r.marks), x.codings, x.memos, codings, memos));
            undo.push({ fileId: f.id, back: r.back, before: { marks: f.timing ? f.timing.marks : null, codings: x.codings, memos: x.memos }, after: { text: r.text, marks: r.marks, codings: codings, memos: memos },
              codingKeys: r.codings.map(codingPlace), memoKeys: r.memos.map(function (m) { return B.passageKey(m.fileId, m.start, m.end); }) });
          }
          return { writes: writes, out: { undo: undo } };
        });
      });
    }
    function codingPlace(c) { return JSON.stringify([c.codeId, c.start, c.end]); }
    function retold(f, text, marks) {
      return Object.assign({}, f, { text: text, words: C.wordsIn(text, 0, text.length), bytes: utf8Length(text) }, f.timing ? { timing: Object.assign({}, f.timing, { marks: marks }) } : {});
    }
    // Puts every word back, in all the transcripts or in none. Codes and memos that were added, changed or removed since are kept that way, and
    // move with their words. Not possible once the words themselves were changed again. over: it will not be possible later either.
    function undoFixWords(undo) {
      return serial(async function () {
        return backend.mutateTranscripts(undo.map(function (u) { return u.fileId; }), function (all) {
          var writes = [], had = [];
          for (var i = 0; i < all.length; i++) {
            var x = all[i], u = undo[i], f = x && x.file;
            if (!f) return { out: { error: 'A transcript was removed since, so nothing was undone. If you put it back, you can try again.' } };
            if (f.text !== u.after.text || (f.timing && !sameList(f.timing.marks, u.after.marks))) return { out: { error: 'The words of "' + f.name + '" were changed again since, so nothing was undone. You can fix the word again here to change it back.', over: true } };
            var r = W.apply(f.text, null, x.codings, x.memos, u.back);   // the times are put back as they were, not worked out again
            var codings = restored(x.codings, r.codings, u.after.codings, codingPlace, u.before.codings, u.codingKeys);
            var memos = restored(x.memos, r.memos, u.after.memos, function (m) { return m.id; }, u.before.memos, u.memoKeys);
            had.push(x.memos);
            writes.push(write(retold(f, r.text, u.before.marks), x.codings, x.memos, mergeCodings(codings), mergeMemos(memos)));
          }
          return { writes: writes, out: { memos: had } };   // memos: as they were just before, one list for each transcript
        });
      });
    }
    // A record that is just as the change left it becomes what it was before, also if it had been two. Any other one is moved with its words.
    function restored(now, moved, after, keyOf, before, keys) {
      var left = new Map(after.map(function (r) { return [r.id, r]; })), was = new Map(), out = [];
      before.forEach(function (r, i) { if (!was.has(keys[i])) was.set(keys[i], []); was.get(keys[i]).push(r); });
      now.forEach(function (r, i) {
        if (left.has(r.id) && sameList(left.get(r.id), r) && was.has(keyOf(r))) out = out.concat(was.get(keyOf(r))); else out.push(moved[i]);
      });
      return out;
    }

    // ---------- codes and codings (T03) ----------

    function byName(a, b) {
      var x = a.name.toLowerCase(), y = b.name.toLowerCase();
      return x < y ? -1 : x > y ? 1 : (a.created < b.created ? -1 : a.created > b.created ? 1 : 0);
    }
    function byPlace(a, b) {
      return a.start - b.start || a.end - b.end || (a.created < b.created ? -1 : a.created > b.created ? 1 : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    }

    async function listCodes(projectId) { return (await backend.getCodes(projectId)).sort(byName); }
    async function listCodings(projectId) { return backend.getCodings(projectId); }
    async function listFileCodings(fileId) { return (await backend.getFileCodings(fileId)).sort(byPlace); }
    async function codeCounts(projectId) { return C.countByCode(await backend.getCodings(projectId)); }

    function createCode(projectId, name) { return serial(function () { return doCreateCode(projectId, name); }); }
    function addCodings(projectId, fileId, codeIds, range) { return serial(function () { return doAddCodings(projectId, fileId, codeIds, range); }); }
    function removeCode(codeId) { return serial(function () { return doRemoveCode(codeId); }); }
    // Deletes a code that is in use (T25). okayed: what the person was shown and agreed to. If that is not how things are now, nothing is
    // written and it resolves to { confirm: { name, passages, stretches, under, details } }. Otherwise { undo, passages, stretches }.
    function deleteCode(codeId, okayed) { return serial(function () { return doDeleteCode(codeId, okayed); }); }
    // undo: what deleteCode gave. Puts back what still can be, and says what could not be.
    function restoreCode(undo) { return serial(function () { return doRestoreCode(undo); }); }
    // Merges one code into another (T26). okayed and confirm work as for deleteCode. Otherwise { undo, passages, stretches }.
    function mergeCodes(fromId, intoId, okayed) { return serial(function () { return doMergeCodes(fromId, intoId, okayed); }); }
    // undo: what mergeCodes gave. Never takes back work done since; says what stayed.
    function restoreMerge(undo) { return serial(function () { return doRestoreMerge(undo); }); }
    function removeCodings(ids) { return serial(function () { return doRemoveCodings(ids); }); }
    function restoreCodings(records) { return serial(function () { return doRestoreCodings(records); }); }
    // fields: any of { name, description, example, memo, parentId }. Every check runs inside the write.
    function updateCode(codeId, fields) { return serial(function () { return doUpdateCode(codeId, fields); }); }
    // opts.record: Undo puts back the exact old record (or removes the memo if it was null): dates and length are kept as they were.
    function setPassageMemo(projectId, fileId, start, end, text, opts) { return serial(function () { return doSetPassageMemo(projectId, fileId, start, end, text, opts); }); }
    async function listPassageMemos(fileId) { return (await backend.getPassageMemos(fileId)).sort(function (a, b) { return a.start - b.start || a.end - b.end; }); }
    function setProjectMemo(projectId, text) { return serial(function () { return doSetProjectMemo(projectId, text); }); }

    async function doCreateCode(projectId, name) {
      if (!(await getProject(projectId))) return { error: 'That project could not be found.' };
      var r = C.checkCodeName(name, await backend.getCodes(projectId));
      if (r.clash) return { error: r.error, codesChanged: true };   // the screen may not show that code yet
      if (r.error) return r;
      var code = { id: makeId('k'), projectId: projectId, name: r.name, created: now() };
      // The write checks the name again in the same transaction, so two tabs cannot both add the same name.
      var put = await backend.putCodeIfNameFree(code);
      if (put.missing === 'project') return { error: 'That project was deleted in another window, so no code was added.' };
      if (put.clash) return { error: 'You already have a code called "' + put.clash.name + '". Please pick a different name.', codesChanged: true };
      return { code: code };
    }

    // Text ranges are UTF-16 offsets. Media ranges are seconds, rounded to milliseconds.
    // The stored excerpt or time label is made here, so it cannot disagree with the range.
    async function doAddCodings(projectId, fileId, codeIds, range) {
      var file = await backend.getFile(fileId);
      if (!file || file.projectId !== projectId) return { error: 'That recording or transcript could not be found.' };
      var media = M.isMedia(file);
      var t = range ? (media ? M.normalizeRange(range.start, range.end, file.duration) : C.trimRange(file.text, range.start, range.end)) : null;
      if (!t) return { error: media ? 'Pick a stretch of time first.' : 'Pick a passage first.' };
      var codes = await backend.getCodes(projectId), known = {};
      codes.forEach(function (c) { known[c.id] = c; });
      var ids = [];
      (codeIds || []).forEach(function (id) { if (ids.indexOf(id) === -1) ids.push(id); });
      if (!ids.length) return { error: 'Please choose at least one code.' };
      for (var i = 0; i < ids.length; i++) if (!known[ids[i]]) return { error: 'That code could not be found.', codesChanged: true };
      var have = await backend.getFileCodings(fileId), made = [], skipped = [], stamp = now();
      ids.forEach(function (codeId) {
        var dup = have.some(function (c) { return c.codeId === codeId && c.start === t.start && c.end === t.end; });
        if (dup) { skipped.push(known[codeId]); return; }
        made.push({ id: makeId('c'), projectId: projectId, fileId: fileId, codeId: codeId, start: t.start, end: t.end,
          text: media ? M.rangeLabel(t.start, t.end) : file.text.slice(t.start, t.end), created: stamp });
      });
      if (made.length) {
        // The write itself checks, in the same transaction, that the transcript and every code are still there.
        var put = await backend.putCodingsForFile(fileId, made);
        if (put.missing === 'file') return { error: 'That recording or transcript was removed in another window, so nothing was coded.' };
        if (put.missing === 'code') return { error: 'That code was removed in another window, so nothing was coded.', codesChanged: true };
        if (put.missing === 'changed') return { error: 'The words of this transcript were changed in another window, so nothing was coded. Open it again.' };
        var written = put.written;
        made.forEach(function (c) { if (!written.some(function (w) { return w.id === c.id; })) skipped.push(known[c.codeId]); });
        made = written;
      }
      return { codings: made, skipped: skipped, start: t.start, end: t.end };
    }

    // Returns { code, before, changed } (before: the old values of what changed, to put back with Undo),
    // or { error, field }. Name, parent and loop checks are made on the codes as the write sees them.
    async function doUpdateCode(codeId, fields) {
      var r = await backend.mutate('code', codeId, function (code, codes) {
        var out = B.applyChanges(codes, codeId, fields);
        if (out.error) return out;
        return out.changed.length ? { record: out.code, out: out } : { out: out };
      });
      if (r.missing) return { error: 'That code could not be found. It may have been removed in another window.', field: null, codesChanged: true };
      if (r.error) return { error: r.error, field: r.field, codesChanged: !!(r.clash || r.codesChanged) };
      return { code: r.out.code, before: r.out.before, changed: r.out.changed };
    }

    // One memo per passage (transcript + start + end), whatever codes it has, even none. An empty memo removes the record.
    // Returns { memo: the record or null, before: the old memo text, unchanged } or { error }.
    async function doSetPassageMemo(projectId, fileId, start, end, text, opts) {
      var exact = !!opts && 'record' in opts;
      var t = exact ? { text: '' } : B.checkText('memo', text);
      if (t.error) return { error: t.error };
      var key = B.passageKey(fileId, start, end);
      var r = await backend.mutatePassageMemo(fileId, key, function (file, existing) {
        if (file.projectId !== projectId) return { error: 'That recording or transcript could not be found.' };
        var old = existing ? existing.memo : '';
        if (opts && typeof opts.expect === 'string' && !M.isMedia(file) && file.text.slice(start, end) !== opts.expect) {
          return { error: 'The words of this passage were changed in another tab, so the memo was not saved. What you typed is still here.', refused: 'changed' };
        }
        if (exact) {   // Undo: the record as it was, not a new edit
          if (opts.record && !stillReads(file, opts.record)) return { error: 'The words of this transcript have changed since, so the memo was not put back.' };
          if (opts.record) return { put: opts.record, out: { memo: opts.record, before: old, beforeRecord: existing || null } };
          if (existing) return { del: key, out: { memo: null, before: old, beforeRecord: existing } };
          return { out: { memo: null, before: old, beforeRecord: null, unchanged: true } };
        }
        var media = M.isMedia(file);
        var tr = media ? M.normalizeRange(start, end, file.duration) : C.trimRange(file.text, start, end);
        if (!tr || tr.start !== start || tr.end !== end) {
          return { error: media ? 'That stretch of time could not be found in the recording.' : 'That passage could not be found in the transcript.' };
        }
        if (old === t.text) return { out: { memo: existing || null, before: old, beforeRecord: existing, unchanged: true } };
        if (!t.text) return { del: key, out: { memo: null, before: old, beforeRecord: existing } };
        var rec = { id: key, projectId: projectId, fileId: fileId, start: start, end: end,
          text: media ? M.rangeLabel(start, end) : file.text.slice(start, end),
          memo: t.text, created: existing ? existing.created : now(), modified: now() };
        return { put: rec, out: { memo: rec, before: old, beforeRecord: existing || null } };
      });
      if (r.missing) return { error: 'That recording or transcript could not be found. It may have been removed in another window.', gone: true };
      if (r.error) return r.refused ? { error: r.error, refused: r.refused } : { error: r.error };
      return r.out;
    }

    async function doSetProjectMemo(id, text) {
      var t = B.checkText('memo', text);
      if (t.error) return { error: t.error };
      var r = await backend.mutate('project', id, function (p) {
        var old = p.memo == null ? '' : p.memo;
        if (old === t.text) return { out: { project: p, before: old, unchanged: true } };
        var n = Object.assign({}, p, { memo: t.text, modified: now() });
        return { record: n, out: { project: n, before: old } };
      });
      if (r.missing) return { error: 'That project could not be found.' };
      return r.out;
    }

    // Undo for "Add code". Only a code with no passages can go, checked in the same transaction as the delete.
    async function doRemoveCode(codeId) {
      var r = await backend.deleteCodeIfUnused(codeId);
      if (r === 'used') return { error: 'This code has passages now, so it cannot be taken back. Remove it from its passages first.' };
      if (r === 'detailed') return { error: 'This code has details or other codes under it now, so it cannot be taken back.' };
      if (r === 'missing') return { error: 'That code could not be found. It may already be removed.' };
      return { removed: true };
    }

    var NO_CODE = 'That code could not be found. It may already be deleted.';
    function placeOf(c) { return JSON.stringify([c.fileId, c.start, c.end]); }
    function filled(code) { return ['description', 'example', 'memo'].filter(function (k) { return !!code[k]; }); }
    // How many passages and stretches of time these codings are on, and the words of their transcripts as they are now.
    function placesOf(codings, files) {
      var byFile = new Map(files.map(function (f) { return [f.id, f]; }));
      var passages = new Set(), stretches = new Set(), texts = {};
      codings.forEach(function (c) {
        var f = byFile.get(c.fileId), media = !!f && M.isMedia(f);
        (media ? stretches : passages).add(placeOf(c));
        if (f && !media) texts[f.id] = f.text;
      });
      return { passages: passages.size, stretches: stretches.size, texts: texts };
    }

    async function doDeleteCode(codeId, okayed) {
      var r = await backend.removeCodeCascade(codeId, function (code, codes, codings, files) {
        var at = placesOf(codings, files);
        var children = codes.filter(function (c) { return c.parentId === codeId; });
        var shown = { name: code.name, passages: at.passages, stretches: at.stretches, under: children.length, details: filled(code) };
        if (!sameList(shown, okayed)) return { out: { confirm: shown } };
        // The codes under it move to its parent, if that is still there and no loop would come of it.
        var to = code.parentId != null && codes.some(function (c) { return c.id === code.parentId && c.id !== codeId; }) ? code.parentId : null;
        var moved = [];
        var putCodes = children.map(function (c) {
          var next = to !== null && B.wouldCycle(codes, c.id, to) ? null : to;
          moved.push({ id: c.id, to: next });
          return Object.assign({}, c, { parentId: next });
        });
        return { delCode: codeId, delCodings: codings.map(function (c) { return c.id; }), putCodes: putCodes,
          out: { passages: at.passages, stretches: at.stretches, undo: { code: code, codings: codings, children: moved, texts: at.texts } } };
      });
      return r.missing ? { error: NO_CODE, codesChanged: true } : r.out;
    }

    var JOINED = ['description', 'example', 'memo'];
    async function doMergeCodes(fromId, intoId, okayed) {
      if (fromId === intoId) return { error: 'Please choose a different code to keep.' };
      var r = await backend.removeCodeCascade(fromId, function (from, codes, codings, files, kept) {
        var into = codes.find(function (c) { return c.id === intoId; });
        if (!into) return { out: { error: 'The code to keep could not be found. It may have been deleted.', codesChanged: true } };
        var next = Object.assign({}, into), long = [];
        JOINED.forEach(function (k) {
          if (!from[k]) return;
          var joined = into[k] ? into[k] + '\n' + from[k] : from[k];
          if (joined.length > B.MAX[k]) long.push('Together, the ' + k + ' would be over ' + B.MAX[k].toLocaleString('en-US') + ' characters. Shorten the ' + k + ' of "' + from.name + '" or "' + into.name + '".');
          next[k] = joined;
        });
        if (long.length) return { out: { error: 'Nothing was merged. ' + long.join(' ') } };
        // The kept code may sit under the merged one: then it takes the merged code's old place.
        var below = B.wouldCycle(codes, from.id, into.id);
        if (below) {
          var up = parentOf(from);
          next.parentId = up !== null && codes.some(function (c) { return c.id === up && c.id !== from.id; }) && !B.wouldCycle(codes, into.id, up) ? up : null;
        }
        var children = codes.filter(function (c) { return c.parentId === from.id && c.id !== into.id; });
        var taken = new Set(kept.map(placeOf)), putCodings = [], delCodings = [];
        var both = placesOf(codings.filter(function (c) { return taken.has(placeOf(c)); }), files);
        codings.forEach(function (c) {
          if (taken.has(placeOf(c))) { delCodings.push(c.id); return; }
          taken.add(placeOf(c));
          putCodings.push(Object.assign({}, c, { codeId: into.id }));
        });
        var at = placesOf(codings, files);
        var shown = { name: from.name, into: into.name, passages: at.passages, stretches: at.stretches,
          both: { passages: both.passages, stretches: both.stretches }, under: children.length, details: filled(from), up: below };
        if (!sameList(shown, okayed)) return { out: { confirm: shown } };
        return { delCode: from.id, delCodings: delCodings, putCodings: putCodings,
          putNote: { id: mergeKey(from.projectId, from.id), into: into.id, came: [] },
          putCodes: [next].concat(children.map(function (c) { return Object.assign({}, c, { parentId: into.id }); })),
          out: { passages: at.passages, stretches: at.stretches, undo: { code: from, into: into, after: next, codings: codings, texts: at.texts, own: kept,
            moved: putCodings.map(function (c) { return c.id; }), children: children.map(function (c) { return { id: c.id, to: into.id }; }) } } };
      }, intoId);
      return r.missing ? { error: NO_CODE, codesChanged: true } : r.out;
    }

    function spareName(name, codes) {
      for (var n = 2; ; n++) {
        var tail = ' (' + n + ')', out = Array.from(name).slice(0, C.MAX_CODE_NAME - tail.length).join('').trim() + tail;
        if (!codes.some(function (c) { return C.sameName(c.name, out); })) return out;
      }
    }

    // Parts of the two Undos. The code as it can come back: under a new name if its own was taken, at the top if its parent is gone.
    function codeBack(code, codes, out) {
      var back = Object.assign({}, code);
      if (codes.some(function (c) { return C.sameName(c.name, back.name); })) { back.name = spareName(back.name, codes); out.renamed = true; }
      if (back.parentId != null && !codes.some(function (c) { return c.id === back.parentId; })) { back.parentId = null; out.topLevel = true; }
      return back;
    }
    // Only a code that is still where it was put goes back under. One that was moved since stays where the person put it.
    function childrenBack(all, children, backId, out) {
      var put = [];
      children.forEach(function (x) {
        var c = all.find(function (k) { return k.id === x.id; });
        if (!c || parentOf(c) !== x.to || B.wouldCycle(all, c.id, backId)) { out.unmoved++; return; }
        var next = Object.assign({}, c, { parentId: backId });
        all[all.indexOf(c)] = next;
        put.push(next);
      });
      return put;
    }
    // Says where each coding that is gone can be put back (T25's placing): where its passage certainly is now, with the words there.
    // Otherwise null, and out says which: gone (no transcript or recording), or left (the words of a passage that cannot be placed).
    function placing(u, byFile, out) {
      var places = new Map(), missed = new Set(), taken = new Map();
      // Where the passage of c is certainly now in transcript f, whose words were corrected. Null if that cannot be told.
      function where(c, f) {
        if (!places.has(f.id)) places.set(f.id, S.placer(u.texts[f.id], f.text));
        return places.get(f.id)({ start: c.start, end: c.end });
      }
      function place(c) {
        var f = byFile.get(c.fileId), was = u.texts[c.fileId], old = placeOf(c);
        if (!f) {
          if (!missed.has(old)) { missed.add(old); out.gone[was === undefined ? 'stretches' : 'passages']++; }
          return null;
        }
        var put = c;
        if (!M.isMedia(f) && f.text !== was) {   // words were corrected since
          var at = where(c, f);
          if (!at) {
            if (!missed.has(old)) { missed.add(old); out.left.push(c.text); }
            return null;
          }
          put = Object.assign({}, c, { start: at.start, end: at.end, text: f.text.slice(at.start, at.end) });
        }
        // Two passages of one transcript that are now one get one coding. Doubles that were there before stay.
        var now = placeOf(put);
        if (taken.has(now) && taken.get(now) !== old) return null;
        taken.set(now, old);
        return put;
      }
      place.where = where;
      return place;
    }

    // noteId: the note of the merge being undone, read in the same transaction and then taken away.
    function restoreWith(u, fn, noteId) {
      var code = u.code, fileIds = Array.from(new Set(u.codings.map(function (c) { return c.fileId; })));
      return backend.restoreCodeCascade(code.projectId, code.id, fileIds, function (codes, files, have, note) {
        if (codes.some(function (c) { return c.id === code.id; })) return { out: { error: 'That code is already back, so nothing was changed.' } };
        var out = { renamed: false, topLevel: false, unmoved: 0, gone: { passages: 0, stretches: 0 }, left: [] };
        var byFile = new Map(files.filter(function (f) { return f.projectId === code.projectId; }).map(function (f) { return [f.id, f]; }));
        var back = codeBack(code, codes, out);
        out.code = back;
        var o = fn(back, codes.concat([back]), byFile, new Map(have.map(function (c) { return [c.id, c]; })), out, note);
        if (noteId) o.delNote = noteId;
        return o;
      }, noteId).then(function (r) { return r.missing ? { error: 'That project was deleted in another window, so nothing was put back.' } : r.out; });
    }

    function doRestoreCode(u) {
      return restoreWith(u, function (back, all, byFile, have, out) {
        var putCodes = [back].concat(childrenBack(all, u.children, back.id, out)), putCodings = [], place = placing(u, byFile, out);
        u.codings.forEach(function (c) {
          var put = place(c);
          if (put && !have.has(put.id)) putCodings.push(put);
        });
        return { putCodes: putCodes, putCodings: putCodings, out: out };
      });
    }

    function doRestoreMerge(u) {
      return restoreWith(u, function (back, all, byFile, have, out, note) {
        var putCodes = [back].concat(childrenBack(all, u.children, back.id, out)), putCodings = [], moved = new Set(u.moved), place = placing(u, byFile, out);
        var changed = { passages: new Set(), stretches: new Set() };
        out.edited = []; out.stayed = false; out.kept = null; out.lost = [];
        var kept = all.find(function (c) { return c.id === u.into.id; });
        if (kept) {
          var was = Object.assign({}, kept);
          JOINED.forEach(function (k) {
            if ((u.after[k] || '') === (u.into[k] || '')) return;   // the merge did not change it
            if ((kept[k] || '') !== u.after[k]) { out.edited.push(k); return; }   // edited since: newer work stays
            if (k in u.into) was[k] = u.into[k]; else delete was[k];
          });
          var old = parentOf(u.into);
          if (parentOf(u.after) !== old && parentOf(kept) !== old) {
            if (parentOf(kept) === parentOf(u.after) && (old === null || all.some(function (c) { return c.id === old; })) && !B.wouldCycle(all, kept.id, old)) was.parentId = old;
            else out.stayed = true;
          }
          if (!sameList(was, kept)) putCodes.push(was);
          out.kept = kept.name;
        }
        var mine = u.codings.filter(function (c) { return moved.has(c.id); }), either = u.own.concat(mine);
        // A coding of one code under the kept one, still on its transcript.
        function present(c) { var cur = have.get(c.id); return cur && cur.codeId === u.into.id && byFile.has(c.fileId) ? cur : null; }
        // The transcript of c, if its words were corrected since the merge.
        function reworded(c) { var f = byFile.get(c.fileId); return f && !M.isMedia(f) && f.text !== u.texts[f.id] ? f : null; }
        function sameRange(a, b) { return !!a && !!b && a.start === b.start && a.end === b.end; }
        // Does any one word from start to end (as they were) still stand by itself somewhere?
        function apart(f, start, end) {
          if (end <= start) return false;
          var word = /\S+/g, part = u.texts[f.id].slice(start, end), m;
          while ((m = word.exec(part))) if (place.where({ fileId: f.id, start: start + m.index, end: start + m.index + m[0].length }, f)) return true;
          return false;
        }
        // Did a and b overlap, or have no words between them?
        function beside(f, a, b) { return !/\S/.test(u.texts[f.id].slice(Math.min(a.end, b.end), Math.max(a.start, b.start))) || Math.max(a.start, b.start) < Math.min(a.end, b.end); }
        function copyAt(c, cur, codeId) { return Object.assign({}, c, { codeId: codeId, start: cur.start, end: cur.end, text: cur.text }); }
        // c is gone and the words were corrected. The one of `others` it certainly became one with, as it is stored now, or null. Certain
        // means: the two passages together are now exactly that coding, and no words of them outside c are left by themselves.
        // stored: c was in storage during the correction. Of two that become one, the lower id is the one kept (see mergeCodings), so
        // one with a higher id cannot have taken c in: the person removed c.
        function joined(c, others, stored) {
          var f = reworded(c), found = null;
          if (!f) return null;
          var q = place.where(c, f);
          others.some(function (o) {
            if (o.id === c.id || o.fileId !== c.fileId || (stored && o.id > c.id)) return false;
            var cur = present(o), start = Math.min(o.start, c.start), end = Math.max(o.end, c.end);
            if (!cur || !stillReads(f, cur) || (q && !sameRange(q, cur))) return false;
            if (!sameRange(place.where({ fileId: f.id, start: start, end: end }, f), cur) || apart(f, start, c.start) || apart(f, c.end, end)) return false;
            found = cur;
            return true;
          });
          // Not certain either if another passage that overlapped or touched c is now somewhere else: c may have gone with that one.
          return found && !either.some(function (o) {
            var cur = o.id !== c.id && o.fileId === c.fileId && beside(f, o, c) && present(o);
            return !!cur && !sameRange(cur, found);
          }) ? found : null;
        }
                // Might the moved coding m now stand for one of the kept code's own too, without that being certain? Then it is not taken away.
        function mayHold(m) {
          var f = reworded(m), cur = present(m);
          if (!f || !cur || sameRange(place.where(m, f), cur)) return false;
          return u.own.some(function (o) {
            if (o.fileId !== m.fileId || have.get(o.id) || m.id > o.id || place.where(o, f) || joined(o, either, true)) return false;
            return !apart(f, Math.min(o.end, m.end), Math.max(o.start, m.start));   // nothing untouched lies between them
          });
        }
        var held = new Set((kept ? mine : []).filter(mayHold).map(function (c) { return c.id; }));
        u.codings.forEach(function (c) {
          var cur = have.get(c.id), put = null;
          if (!moved.has(c.id)) {   // left out as a double
            if (cur) return;
            // First the coding that was on exactly the same place: it has been carried along with the words.
            var f = reworded(c), twin = null;
            if (f) either.some(function (o) {
              var x = o.id !== c.id && placeOf(o) === placeOf(c) && present(o);
              if (x && stillReads(f, x)) twin = x;
              return !!twin;
            });
            twin = twin || joined(c, either);
            put = twin ? copyAt(c, twin, back.id) : place(c);
          } else if (!byFile.has(c.fileId)) place(c);   // counts it as gone with its transcript
          else if (present(c)) {
            if (held.has(c.id)) out.left.push(c.text); else put = Object.assign({}, cur, { codeId: back.id });
          } else if (!cur) {
            var one = joined(c, u.own, true), g = reworded(c);
            if (one) put = copyAt(c, one, back.id);
            else if (!kept) put = place(c);   // the kept code was deleted: the record still has it
            else {
              var q = g && place.where(c, g);
              // Named, unless it is certain the person removed it: its place is known and the kept code is not there.
              if (g && (!q || either.some(function (o) { return o.id < c.id && sameRange(present(o), q); }))) out.left.push(c.text);
              else changed[u.texts[c.fileId] === undefined ? 'stretches' : 'passages'].add(placeOf(c));
            }
          } else if (cur.codeId !== back.id) changed[u.texts[c.fileId] === undefined ? 'stretches' : 'passages'].add(placeOf(c));
          if (put) putCodings.push(put);
        });
        // The kept code's own: put back if it certainly became one with a moved coding, and named if that cannot be told.
        if (kept) u.own.forEach(function (o) {
          var f = !have.get(o.id) && reworded(o);
          if (!f) return;
          var one = joined(o, mine, true);
          if (one) { putCodings.push(copyAt(o, one, u.into.id)); return; }
          if (joined(o, u.own, true)) return;   // two of its own are one: it has the words still
          var q = place.where(o, f);
          if (!q || mine.some(function (m) { return m.id < o.id && sameRange(present(m), q); })) out.lost.push(o.text);
        });
        // Codings that came back with a removed transcript and went to the kept code.
        // If one stood for passages of both codes, each code gets one again.
        var given = new Set();
        function onKept(id) { var cur = have.get(id); return cur && cur.codeId === u.into.id ? cur : null; }
        (note ? note.came : []).forEach(function (x) {
          // One that came through this merge may be stored by itself by now (Undo of a later merge gave it its own), so look for that first.
          var own = x.from.find(onKept), cur = onKept(own || x.id);
          if (!cur || given.has(cur.id)) return;
          given.add(cur.id);
          if (own) putCodings.push(Object.assign({}, cur, { codeId: back.id }));
          var other = own ? (own === x.id && x.stays[0]) : x.from[0];
          if (other && !have.has(other)) putCodings.push(Object.assign({}, cur, { id: other, codeId: own ? u.into.id : back.id }));
        });
        out.changedSince = { passages: changed.passages.size, stretches: changed.stretches.size };
        return { putCodes: putCodes, putCodings: putCodings, out: out };
      }, mergeKey(u.code.projectId, u.code.id));
    }

    async function doRemoveCodings(ids) {
      var found = [];
      for (var i = 0; i < ids.length; i++) {
        var c = await backend.getCoding(ids[i]);
        if (c) found.push(c);
      }
      if (!found.length) return { error: 'That coding could not be found. It may already be removed.' };
      await backend.deleteCodings(found.map(function (c) { return c.id; }));
      return { codings: found };
    }

    // Puts removed codings back, exactly as they were. Ones already there are left alone.
    async function doRestoreCodings(records) {
      if (!records.length) return { codings: [] };
      var file = await backend.getFile(records[0].fileId);
      if (!file) return { error: 'That recording or transcript could not be found.' };
      var codes = await backend.getCodes(records[0].projectId), known = {};
      codes.forEach(function (c) { known[c.id] = true; });
      for (var i = 0; i < records.length; i++) {
        if (!known[records[i].codeId]) return { error: 'That code could not be found.', codesChanged: true };
      }
      // One transaction: checks the transcript and every code are still there, and puts back only what is missing.
      var put = await backend.putCodingsForFile(records[0].fileId, records);
      if (put.missing === 'file') return { error: 'That recording or transcript could not be found.' };
      if (put.missing === 'code') return { error: 'That code was removed in another window, so nothing was put back.', codesChanged: true };
      if (put.missing === 'changed') return { error: 'The words of this transcript have changed since, so nothing was put back.' };
      return { codings: put.written };   // only what was really put back, so a screen can match storage
    }

    // ---------- AI: settings, permission for each project, and the log (T12) ----------

    var AI_PLACES = ['computer', 'cloud'];
    function getSetting(id) { return backend.getSetting(id).then(function (s) { return s || null; }); }
    function putSetting(record) { return serial(function () { return backend.putSetting(record); }); }
    function deleteSetting(id) { return serial(function () { return backend.deleteSetting(id); }); }
    // fn(record or null) gives the record to keep. Read and written in one transaction, so two tabs cannot undo each other.
    function changeSetting(id, fn) { return serial(function () { return backend.mutateSetting(id, fn); }); }

    // A project's words may go to a company's AI only after the person has said so for this project and that company.
    // yes false takes it back.
    function allowAi(projectId, provider, yes) {
      return serial(async function () {
        var r = await backend.mutate('project', projectId, function (p) {
          var ai = Object.assign({}, p.aiAllowed);
          if (yes) ai[provider] = now(); else delete ai[provider];
          var n = Object.assign({}, p, { aiAllowed: ai });
          return { record: n, out: { project: n } };
        });
        return r.missing ? { error: 'That project could not be found.' } : r.out;
      });
    }

    // Written before anything is sent, so nothing can be sent without a record of it. The permission is checked in the same write.
    // e: { purpose, place, provider, model, sentTo, system, prompt }.
    function startAiLog(projectId, e) {
      return serial(async function () {
        if (AI_PLACES.indexOf(e.place) === -1) return { error: 'The AI request was not complete, so nothing was sent.' };
        var r = await backend.addAiLog(projectId, e.from ? [e.from.fileId] : e.answer || e.themes ? wordsFrom(e.answer || e.themes).map(function (f) { return f.id; }) : [], function (project, files) {
          var by = new Map(files.filter(function (f) { return f.projectId === projectId; }).map(function (f) { return [f.id, f]; })), file = e.from && by.get(e.from.fileId);
          if (e.from && !file) return 'file';
          var cites = (e.answer || e.themes || { cites: [] }).cites;
          if (!cites.every(function (c) { return by.has(c.fileId); })) return 'file';
          if (!cites.every(function (c) { return !!c.text && by.get(c.fileId).text.slice(c.start, c.end) === c.text; })) return 'words';
          if (e.from && C.wordsSent({ prompt: String(e.prompt), ask: e.from.ask }) !== file.text.slice(e.from.start, e.from.end)) return 'words';   // corrected a moment ago
          if (e.place !== 'computer' && !(project.aiAllowed && project.aiAllowed[e.provider])) return null;
          var entry = { id: makeId('a'), projectId: projectId, created: now(), finished: null, status: 'sent', error: '', response: '' };
          ['purpose', 'place', 'provider', 'model', 'sentTo', 'system', 'prompt'].forEach(function (k) { entry[k] = String(e[k] == null ? '' : e[k]); });
          if (e.from) {   // which transcript the words came from, and where in it: { fileId, file (its name), scope: 'file' | 'passage', start, end }
            ['fileId', 'file', 'scope', 'start', 'end'].forEach(function (k) { entry[k] = e.from[k]; });
            if (e.from.ask) { entry.ask = e.from.ask; entry.part = e.from.part; entry.parts = e.from.parts; }   // read for a question: which one, and part 2 of 6
          }
          if (e.answer) {   // the written answer to a question: { ask, cites: the passages by number [{ fileId, file, start, end, text, why }], used: how many of them were sent }
            entry.ask = e.answer.ask; entry.used = e.answer.used;
            entry.cites = e.answer.cites.map(function (c) { return { fileId: c.fileId, file: c.file, start: c.start, end: c.end, text: c.text, why: c.why }; });
          }
          if (e.themes) {   // asked for themes: { cites: the passages by number, codes: [{ id, name, n: how many of the passages are its own, in order }] }
            entry.themes = true;
            entry.cites = e.themes.cites.map(function (c) { return { fileId: c.fileId, file: c.file, start: c.start, end: c.end, text: c.text, why: c.why }; });
            entry.codes = e.themes.codes.map(function (c) { return { id: c.id, name: c.name, n: c.n }; });
          }
          return entry;
        });
        if (r.missing === 'project') return { error: 'That project was deleted, so nothing was sent.', missing: true };
        if (r.missing === 'file') return { error: 'That transcript was removed, so nothing more was sent.', missing: true };
        if (r.missing === 'words') return { error: 'The words of this transcript were changed, so nothing more was sent. Choose the button again to go on with the new ones.' };
        if (r.missing === 'permission') return { error: 'This project has not been allowed to use this AI, so nothing was sent.', refused: 'permission' };
        return { entry: r.written };
      });
    }
    // done: { status: 'done' | 'failed' | 'stopped', response, error, model }. Only a request still marked 'sent' can be finished.
    function finishAiLog(id, done) {
      return serial(async function () {
        var r = await backend.mutateAiLog(id, function (e) {
          if (e.status !== 'sent') return {};
          // Its transcript was removed and its words cleared while the AI was working: the answer has words of it too, and so may an error.
          var answer = String(done.response || ''), error = String(done.error || '');
          if (e.cleared) { answer = answer && REMOVED; error = error && REMOVED; }
          var n = Object.assign({}, e, { status: done.status, finished: now(), response: answer, error: error });
          if (done.model) n.model = String(done.model);
          return { record: n, out: n };
        });
        if (r.missing) return { error: 'That project was deleted, so the answer was thrown away.', missing: true };
        return { entry: r.out || null };
      });
    }
    // ---------- sharing the numbers of the log for study (T16b) ----------

    // project.share: { code, at, entries, state, confirmed: when the study last confirmed that it has the numbers }. state: 'sending' (not confirmed), 'sent', or 'off' (stopped, but the deletion is not
    // confirmed). None: never shared, or taken back. It stays in this browser: a project file does not have it.
    async function changeShare(projectId, fn) {
      var r = await backend.mutate('project', projectId, function (p) {
        var s = fn(p.share || null), n = Object.assign({}, p);
        if (s === undefined) return { out: {} };
        if (s) n.share = s; else delete n.share;
        return { record: n, out: { share: s } };
      });
      return r.missing ? null : r.out;
    }
    function shareEntry(projectId, event, entries, sentTo, text) {
      return backend.addAiLog(projectId, [], function () {
        return { id: makeId('a'), projectId: projectId, created: now(), finished: null, status: 'sent', place: 'cloud', event: event, entries: entries,
          purpose: R.PURPOSE[event], provider: '', model: '', sentTo: sentTo, system: '', prompt: text, response: '', error: '' };
      });
    }
    var NO_PROJECT = 'That project was deleted, so nothing was sent.';
    // Written before anything is sent. s: { code, entries, sentTo, text, again: this project was shared before }. The code is not kept in the log, for a log can be passed on, and
    // whoever has the code can delete what was sent.
    function startShare(projectId, s) {
      return serial(async function () {
        var done = await changeShare(projectId, function (old) { return !!old !== !!s.again || (old && (old.state === 'off' || old.code !== s.code)) ? undefined : Object.assign({ code: s.code, at: now(), entries: s.entries, state: 'sending' }, old && old.confirmed ? { confirmed: old.confirmed } : null); });
        if (!done) return { error: NO_PROJECT };
        if (!done.share) return { error: 'Sharing was changed in another window, so nothing was sent.' };
        var r = await shareEntry(projectId, 'shared', s.entries, s.sentTo, s.text.replace(JSON.stringify(s.code), JSON.stringify(R.HIDDEN)));
        return r.missing ? { error: NO_PROJECT } : { entry: r.written, at: done.share.at };
      });
    }
    // at: from startShare. Another window may have started to send newer numbers since then, and this answer says nothing about those.
    function finishShare(projectId, entryId, code, ok, at) {
      return serial(async function () {
        await finishEvent(entryId, ok);
        // Taken back in another window while this was on its way: the study has it, or had it, so the person can ask again to delete it.
        await changeShare(projectId, function (s) { return ok && !s ? { code: code, at: now(), entries: 0, state: 'off' } : ok && s.code === code && s.state === 'sending' ? Object.assign({}, s, s.at === at ? { state: 'sent', confirmed: at } : { confirmed: at }) : undefined; });
      });
    }
    function stopShare(projectId, sentTo) {
      return serial(async function () {
        var done = await changeShare(projectId, function (s) { return s ? Object.assign({}, s, { state: 'off' }) : undefined; });
        if (!done || !done.share) return { error: done ? 'Sharing was already off.' : NO_PROJECT };
        var r = await shareEntry(projectId, 'unshared', done.share.entries, sentTo, '');
        return r.missing ? { error: NO_PROJECT } : { entry: r.written, code: done.share.code };
      });
    }
    function finishStop(projectId, entryId, code, ok) {
      return serial(async function () {
        await finishEvent(entryId, ok);
        await changeShare(projectId, function (s) { return ok && s && s.code === code ? null : undefined; });
      });
    }
    function finishEvent(id, ok) {
      return backend.mutateAiLog(id, function (e) { return e.status === 'sent' ? { record: Object.assign({}, e, { status: ok ? 'done' : 'failed', finished: now() }) } : {}; });
    }
    async function listAiLog(projectId) {   // newest first
      return (await backend.getAiLog(projectId)).sort(function (a, b) { return a.created < b.created ? 1 : a.created > b.created ? -1 : byId(b, a); });
    }
    function countAiLog(projectId) { return backend.countAiLog(projectId); }
    function counts(projectId) { return backend.counts(projectId); }   // { files, codes, log }, without reading them

    // ---------- clearing a removed transcript's words from the AI log (T13b) ----------

    // The entries to write when the words of a removed transcript are cleared. In each entry about it: its name and its words go, and so
    // does what the AI said about them, an error too, for an AI may repeat the words there. When, which AI, which model and the kind of
    // decision stay. In entries about other transcripts, a code description that quotes it goes from the codebook that was sent.
    // Then one more entry, about the clearing. text: the transcript, if it is still at hand. [] if there is nothing to clear.
    function clearedLog(projectId, fileId, log, text) {
      var t = now(), its = holding(log, fileId);
      var texts = [].concat.apply([], its.map(function (e) {
        return e.about ? [] : e.cites ? e.cites.filter(function (c) { return c.fileId === fileId; }).map(function (c) { return c.text; }) : [C.wordsSent(e)];
      })).concat(text || '');
      var others = C.withoutQuotes(log.filter(function (e) { return its.indexOf(e) === -1 && e.prompt && !e.event; }), texts, REMOVED);
      var put = its.map(function (e) {
        var n = Object.assign({}, e, { cleared: t });
        CLEARED.forEach(function (k) { if (n[k]) n[k] = REMOVED; });
        if (n.cites) { n.cites = []; if ('used' in n) n.used = 0; }   // the answer as a whole: its sentences cannot be told apart by transcript
        return n;
      });
      others.forEach(function (prompt, e) { put.push(Object.assign({}, e, { prompt: prompt })); });
      if (!put.length) return [];
      put.push({ id: makeId('a'), projectId: projectId, created: t, finished: t, status: 'done', place: 'computer', purpose: 'Words of a removed transcript cleared',
        provider: '', model: '', sentTo: '', system: '', prompt: '', response: '', error: '', fileId: fileId, file: REMOVED, event: 'cleared', entries: put.length });
      return put;
    }
    function howMany(put) { return put.length ? put[put.length - 1].entries : 0; }
    // Before a transcript is removed: in how many entries of the log are words of it? { own: entries about it, quoted: others whose
    // codebook quotes it }.
    async function inAiLog(fileId) {
      var file = await backend.getFile(fileId), log = file && await backend.getAiLog(file.projectId);
      if (!log || !log.length) return { own: 0, quoted: 0 };
      var its = holding(log, fileId);
      return { own: its.length, quoted: C.withoutQuotes(log.filter(function (e) { return its.indexOf(e) === -1 && e.prompt && !e.event; }), [file.text || ''], REMOVED).size };
    }
    // Later on, from the AI log. Resolves to { cleared: number of entries } or { error }.
    function clearLogWords(projectId, fileId) {
      return serial(async function () {
        var r = await backend.decide(projectId, fileId, function (file, codes, codings, log) {
          if (file) return { out: { error: 'That transcript is in the project again, so nothing was cleared.' } };
          var put = clearedLog(projectId, fileId, log);
          return { log: put, out: put.length ? { cleared: howMany(put) } : { error: 'The words of that transcript were already cleared.' } };
        });
        return r.missing ? { error: 'That project was deleted, so nothing was changed.' } : r.out;
      });
    }

    // Takes a question out of the list "Questions you asked", or puts it back. Its entries stay in the log, with all their words.
    function listQuestion(projectId, askId, listed) {
      return serial(async function () {
        var r = await backend.decide(projectId, null, function (file, codes, codings, log) {
          var its = log.filter(function (e) { return e.ask === askId; });
          if (!its.length) return { out: { error: 'That question could not be found, so nothing was changed.' } };
          return { out: {}, log: its.map(function (e) { var n = Object.assign({}, e); if (listed) delete n.unlisted; else n.unlisted = true; return n; }) };
        });
        return r.missing ? { error: 'That project was deleted, so nothing was changed.' } : r.out;
      });
    }

    // ---------- AI suggestions: what the person decided (T13) ----------
    // Each decision is an entry of its own in the log: { about: the request's id, decision, suggested, quote, why, code, passage }.
    // The code, the coding and the entry are written together or not at all, so nothing is coded without a line in the log.

    var orders = 0;
    function decisionEntry(projectId, fileId, s, decision, code, passage) {
      var e = s.entry, t = now();
      return { id: makeId('a'), projectId: projectId, created: t, finished: t, status: 'done', error: '', response: '', system: '', prompt: '',
        purpose: 'Decision about a suggested code', place: e.place, provider: e.provider, model: e.model, sentTo: e.sentTo,
        fileId: fileId, file: e.file || '', about: e.id, order: ++orders, decision: decision, suggested: s.code, quote: s.quote, why: s.why, code: code || '', passage: passage || '' };
    }
    var GONE = 'That transcript was removed, so nothing was changed.';
    var OTHER = 'This was already decided in another window, so nothing was changed here. The list is up to date now.';
    function lastOf(log) { var m = C.lastDecisions(log); return function (s) { return m.get(C.suggestionKey(s.entry.id, s.code, s.quote)) || null; }; }
    function isOpen(d) { return !d || d.decision === 'undone'; }
    // s: a suggestion from MarginSuggest.pending. final: { name, start, end, text (the words there, as the person saw them) }.
    // Resolves to { coding, code, madeCode, already, undo } or { error, field }.
    function acceptSuggestion(projectId, fileId, s, final) {
      return serial(async function () {
        var r = await backend.decide(projectId, fileId, function (file, codes, codings, aiLog) {
          if (!isOpen(lastOf(aiLog)(s))) return { out: { error: OTHER, stale: true } };
          if (!file || file.text.slice(final.start, final.end) !== final.text || !final.text) {
            return { out: { error: 'The words of this transcript were changed in another window, so nothing was coded. Open it again.' } };
          }
          var name = C.cleanName(final.name), code = codes.find(function (c) { return C.sameName(c.name, name); }), made = null;
          if (!code) {
            var ok = C.checkCodeName(final.name, codes);
            if (ok.error) return { out: { error: ok.error, field: 'name' } };
            code = made = { id: makeId('k'), projectId: projectId, name: ok.name, created: now() };
          }
          var have = codings.find(function (c) { return c.fileId === fileId && c.codeId === code.id && c.start === final.start && c.end === final.end; });
          var coding = have || { id: makeId('c'), projectId: projectId, fileId: fileId, codeId: code.id, start: final.start, end: final.end, text: final.text, created: now() };
          var changed = !C.sameName(code.name, s.code) || final.start !== s.start || final.end !== s.end;
          var entry = decisionEntry(projectId, fileId, s, changed ? 'changed' : 'accepted', code.name, final.text);
          return { putCode: made, putCoding: have ? null : coding, log: [entry],
            out: { coding: coding, code: code, madeCode: !!made, already: !!have, undo: { list: [s], entries: [entry.id], codingId: have ? null : coding.id, codeId: made ? made.id : null } } };
        });
        return r.missing ? { error: 'That project was deleted, so nothing was coded.' } : r.out;
      });
    }
    function rejectSuggestions(projectId, fileId, list) {
      return serial(async function () {
        var r = await backend.decide(projectId, fileId, function (file, codes, codings, aiLog) {
          if (!file) return { out: { error: GONE } };   // a decision has words of the transcript in it
          var last = lastOf(aiLog), mine = list.filter(function (s) { return isOpen(last(s)); });
          if (!mine.length) return { out: { error: OTHER, stale: true } };
          var log = mine.map(function (s) { return decisionEntry(projectId, fileId, s, 'rejected'); });
          return { log: log, out: { undo: { list: mine, entries: log.map(function (e) { return e.id; }), codingId: null, codeId: null } } };
        });
        return r.missing ? { error: 'That project was deleted, so nothing was changed.' } : r.out;
      });
    }
    // undo.entries: the log entries to take back. One that is no longer the last word on its suggestion is left as it is.
    // Takes a decision back: the tag goes, and so does a code made for it that nothing else uses. The log keeps both steps.
    function undoSuggestion(projectId, fileId, undo) {
      return serial(async function () {
        var r = await backend.decide(projectId, fileId, function (file, codes, codings, aiLog) {
          if (!file) return { out: { error: GONE } };
          var last = lastOf(aiLog), mine = undo.list.filter(function (s) { var d = last(s); return d && undo.entries.indexOf(d.id) !== -1; });
          if (!mine.length) return { out: { error: OTHER, stale: true } };
          var coding = undo.codingId && codings.find(function (c) { return c.id === undo.codingId; });
          var code = undo.codeId && codes.find(function (c) { return c.id === undo.codeId; });
          var used = code && (B.hasDetails(code) || codes.some(function (c) { return c.parentId === code.id; }) || codings.some(function (c) { return c.codeId === code.id && c !== coding; }));
          return { delCoding: coding ? coding.id : null, delCode: code && !used ? code.id : null,
            log: mine.map(function (s) { return decisionEntry(projectId, fileId, s, 'undone'); }), out: { count: mine.length, coding: coding || null, codeGone: code && !used ? code.id : null } };
        });
        return r.missing ? { error: 'That project was deleted, so nothing was changed.' } : r.out;
      });
    }

    // ---------- themes: what the person decided (T15) ----------
    // A theme that is kept is a code with other codes under it. Its codes move, the theme is made, and the log gets its line, all in one
    // write. The line also says what is needed to take it back: which code it became, if that is new, and where each code was before.
    // t: a theme from MarginThemes.show or .kept.

    function themeEntry(projectId, t, decision, more) {
      var e = t.entry, at = now();
      return Object.assign({ id: makeId('a'), projectId: projectId, created: at, finished: at, status: 'done', error: '', response: '', system: '', prompt: '',
        purpose: 'Decision about a suggested theme', place: e.place, provider: e.provider, model: e.model, sentTo: e.sentTo,
        about: e.id, themes: true, order: ++orders, decision: decision, suggested: t.code, quote: '', why: t.about, code: '', passage: '', codes: [] }, more);
    }
    // A decision repeats the AI's words, so it is only written while the request still has them. Gives an error, or null.
    function themeCleared(t, log) {
      var e = log.find(function (x) { return x.id === t.entry.id; });
      return e && !e.cleared ? null : { error: 'The words behind this theme were cleared from the AI log, so nothing was changed.', stale: true };
    }
    function parentOf(c) { return c.parentId == null ? null : c.parentId; }
    // final: { name, about (the description, as the person wants it), codeIds }. Resolves to { code, made, moved: codes } or { error, field }.
    function acceptTheme(projectId, t, final) {
      return serial(async function () {
        var r = await backend.decide(projectId, null, function (file, codes, codings, log) {
          var no = themeCleared(t, log) || (isOpen(lastOf(log)(t)) ? null : { error: OTHER, stale: true });
          if (no) return { out: no };
          var name = C.cleanName(final.name), theme = codes.find(function (c) { return C.sameName(c.name, name); }), made = !theme;
          if (made) {
            var ok = C.checkCodeName(final.name, codes);
            if (ok.error) return { out: { error: ok.error.replace('name for the code', 'name for the theme').replace('for a code name', 'for the name of a theme'), field: 'name' } };
            theme = { id: makeId('k'), projectId: projectId, name: ok.name, created: now() };
          }
          var about = B.checkText('description', final.about);
          if (about.error) return { out: { error: about.error, field: 'about' } };
          var under = final.codeIds.map(function (x) { return codes.find(function (c) { return c.id === x; }); }).filter(Boolean);   // in the order the person saw
          // The codes and tags have to be as they were on the person's screen: it said where each code is now.
          if (under.length !== final.codeIds.length || under.some(function (c) { var s = t.codes.find(function (x) { return x.id === c.id; }); return !s || parentOf(s) !== parentOf(c); }) ||
              !t.passages.some(function (p) { return codings.some(function (c) { return c.codeId === p.codeId && c.fileId === p.fileId && c.start <= p.start && c.end >= p.end; }); })) {
            return { out: { error: 'Your codes or coded passages were changed in another window, so nothing was changed here. Look at this theme again.', stale: true } };
          }
          under = under.filter(function (c) { return c.id !== theme.id; });
          if (!under.length) return { out: { error: 'Choose at least one code to put under this theme.', field: 'codes' } };
          var above = !made && under.find(function (c) { return B.wouldCycle(codes, c.id, theme.id); });
          if (above) return { out: { error: '"' + theme.name + '" already sits under "' + above.name + '". Deselect "' + above.name + '", or use another name for the theme.', field: 'codes' } };
          var filled = !theme.description && !!about.text;   // a description the person wrote before is never replaced
          if (filled) theme = Object.assign({}, theme, { description: about.text });
          var moved = under.map(function (c) { return Object.assign({}, c, { parentId: theme.id }); });
          var same = C.sameName(theme.name, t.code) && about.text === B.cleanText(t.about) && sameList(t.codes.map(function (c) { return c.id; }).sort(), final.codeIds.slice().sort());
          var entry = themeEntry(projectId, t, same ? 'accepted' : 'changed', { code: theme.name, passage: about.text, theme: theme.id, made: made, filled: filled,
            codes: under.map(function (c) { return { id: c.id, name: c.name, n: 0, from: parentOf(c) }; }) });
          return { putCodes: (made || filled ? [theme] : []).concat(moved), log: [entry], out: { code: theme, made: made, moved: moved } };
        });
        return r.missing ? { error: 'That project was deleted, so nothing was changed.' } : r.out;
      });
    }
    function rejectTheme(projectId, t) {
      return serial(async function () {
        var r = await backend.decide(projectId, null, function (file, codes, codings, log) {
          var no = themeCleared(t, log) || (isOpen(lastOf(log)(t)) ? null : { error: OTHER, stale: true });
          return no ? { out: no } : { log: [themeEntry(projectId, t, 'rejected')], out: {} };
        });
        return r.missing ? { error: 'That project was deleted, so nothing was changed.' } : r.out;
      });
    }
    // Takes t.decision back. Codes that are still under the theme go back to where they were. A code made for the theme goes too, if
    // nobody used it or changed it since. Resolves to { kept: the theme's code when it had to stay, or null }.
    function undoTheme(projectId, t) {
      return serial(async function () {
        var r = await backend.decide(projectId, null, function (file, codes, codings, log) {
          var no = themeCleared(t, log), d = no ? null : lastOf(log)(t);
          if (no) return { out: no };
          if (!d || !t.decision || d.id !== t.decision.id || isOpen(d)) return { out: { error: OTHER, stale: true } };
          var after = codes.slice(), put = new Map();
          function byId(id) { return after.find(function (x) { return x.id === id; }); }
          function set(c) { after[after.findIndex(function (x) { return x.id === c.id; })] = c; put.set(c.id, c); }
          // Where a code was before this theme took it. If it was there because of another theme, and that one was undone since, then where
          // it was before that one, and so on back in time.
          var kept = C.lastDecisions(log);
          function older(a, b) { return a.created < b.created || (a.created === b.created && a.order < b.order); }
          function origin(codeId, from, than) {
            for (;;) {
              var e = null;
              log.forEach(function (x) { if (x.theme === from && older(x, than) && (!e || older(e, x)) && x.codes.some(function (c) { return c.id === codeId; })) e = x; });
              if (!from || !e || kept.get(C.suggestionKey(e.about, e.suggested, e.quote)).id === e.id) return from && byId(from) ? from : null;
              from = e.codes.find(function (c) { return c.id === codeId; }).from; than = e;
            }
          }
          if (d.theme) d.codes.forEach(function (f) {
            var c = byId(f.id);
            if (!c || c.parentId !== d.theme) return;   // moved by hand since
            var to = origin(c.id, f.from, d);
            set(Object.assign({}, c, { parentId: to && !B.wouldCycle(after, c.id, to) ? to : null }));
          });
          var theme = d.theme && byId(d.theme), gone = null;
          if (theme) {
            var bare = Object.assign({}, theme);
            if (d.filled && theme.description === d.passage) delete bare.description;
            if (d.made && theme.name === d.code && parentOf(theme) === null && !B.hasDetails(bare) && !after.some(function (c) { return c.parentId === theme.id; }) && !codings.some(function (c) { return c.codeId === theme.id; })) gone = theme.id;
            else if (!d.made && d.filled && !bare.description) set(bare);
          }
          return { putCodes: Array.from(put.values()), delCode: gone, log: [themeEntry(projectId, t, 'undone')], out: { kept: d.made && theme && !gone ? theme : null } };
        });
        return r.missing ? { error: 'That project was deleted, so nothing was changed.' } : r.out;
      });
    }

    async function doCreate(name) {
      const r = check(name, await list(), null);
      if (r.error) return r;
      const t = now();
      const project = { id: makeId(), name: r.name, created: t, modified: t };
      await backend.put(project);
      return { project: project };
    }

    async function doRename(id, name) {
      const all = await list();
      const p = all.find(function (x) { return x.id === id; });
      if (!p) return { error: 'That project could not be found.' };
      const r = check(name, all, id);
      if (r.error) return r;
      if (p.name === r.name) return { project: p, unchanged: true };
      // Only the name changes. The write reads the project again, so a note saved a moment ago is never lost.
      var w = await backend.mutate('project', id, function (cur) {
        var n = Object.assign({}, cur, { name: r.name, modified: now() });
        return { record: n, out: n };
      });
      if (w.missing) return { error: 'That project could not be found.' };
      return { project: w.out };
    }

    return { list: list, create: create, rename: rename, getProject: getProject, exportProject: exportProject, importProject: importProject,
      deleteProject: deleteProject, removeAll: removeAll, listFiles: listFiles, getFile: getFile, addFile: addFile, removeFile: removeFile, restoreFile: restoreFile, putRecordingBack: putRecordingBack,
      listCodes: listCodes, createCode: createCode, deleteCode: deleteCode, restoreCode: restoreCode, mergeCodes: mergeCodes, restoreMerge: restoreMerge, listCodings: listCodings, listFileCodings: listFileCodings,
      codeCounts: codeCounts, addCodings: addCodings, removeCodings: removeCodings, restoreCodings: restoreCodings, removeCode: removeCode,
      updateCode: updateCode, setPassageMemo: setPassageMemo, listPassageMemos: listPassageMemos, setProjectMemo: setProjectMemo, addTranscript: addTranscript, editLine: editLine, undoEditLine: undoEditLine, fixWords: fixWords, undoFixWords: undoFixWords,
      getSetting: getSetting, putSetting: putSetting, deleteSetting: deleteSetting, changeSetting: changeSetting, allowAi: allowAi,
      startAiLog: startAiLog, finishAiLog: finishAiLog, listAiLog: listAiLog, countAiLog: countAiLog, counts: counts, clearLogWords: clearLogWords, startShare: startShare, finishShare: finishShare, stopShare: stopShare, finishStop: finishStop, listQuestion: listQuestion, inAiLog: inAiLog,
      acceptSuggestion: acceptSuggestion, rejectSuggestions: rejectSuggestions, undoSuggestion: undoSuggestion, acceptTheme: acceptTheme, rejectTheme: rejectTheme, undoTheme: undoTheme };
  }

  function memoryBackend() {
    const m = new Map(), files = new Map(), codes = new Map(), codings = new Map(), pmemos = new Map(), aiLog = new Map(), settings = new Map();
    const copy = function (x) { return Object.assign({}, x); };
    const codingsOf = function (test) { return Array.from(codings.values()).filter(test).map(copy); };
    return {
      getAll: async function () { return Array.from(m.values()).map(function (p) { return Object.assign({}, p); }); },
      put: async function (p) { m.set(p.id, Object.assign({}, p)); },
      getProjectData: async function (projectId) {
        var p = m.get(projectId);
        if (!p) return null;
        return { project: copy(p),
          files: Array.from(files.values()).filter(function (f) { return f.projectId === projectId; }).map(copy),
          codes: Array.from(codes.values()).filter(function (c) { return c.projectId === projectId; }).map(copy),
          codings: codingsOf(function (c) { return c.projectId === projectId; }),
          passageMemos: Array.from(pmemos.values()).filter(function (x) { return x.projectId === projectId; }).map(copy),
          aiLog: Array.from(aiLog.values()).filter(function (x) { return x.projectId === projectId; }).map(copy) };
      },
      putProjectData: async function (data) {
        if (m.has(data.project.id)) throw new Error('project id already used');
        var asked = data.project.name, name = freeName(asked, Array.from(m.values()));
        data = Object.assign({}, data, { project: Object.assign({}, data.project, { name: name }) });
        var groups = [[files, data.files], [codes, data.codes], [codings, data.codings], [pmemos, data.passageMemos], [aiLog, data.aiLog || []]];
        for (var i = 0; i < groups.length; i++) {
          for (var j = 0; j < groups[i][1].length; j++) if (groups[i][0].has(groups[i][1][j].id)) throw new Error('record id already used');
        }
        m.set(data.project.id, copy(data.project));
        groups.forEach(function (g) { g[1].forEach(function (r) { g[0].set(r.id, copy(r)); }); });
        return name === asked ? { project: copy(data.project) } : { project: copy(data.project), renamedFrom: asked };
      },
      removeProjectCascade: async function (projectId) {
        var project = m.get(projectId);
        if (!project) return null;
        var idsIn = function (map) { return Array.from(map.values()).filter(function (r) { return r.projectId === projectId; }).map(function (r) { return r.id; }); };
        var gone = { project: copy(project), fileIds: idsIn(files), codeIds: idsIn(codes) };
        [files, codes, codings, pmemos, aiLog].forEach(function (map) {
          Array.from(map.values()).forEach(function (r) { if (r.projectId === projectId) map.delete(r.id); });
        });
        Array.from(settings.keys()).forEach(function (k) { if (k.indexOf(mergeKey(projectId)) === 0) settings.delete(k); });
        m.delete(projectId);
        return gone;
      },
      removeAll: async function () { [m, files, codes, codings, pmemos, aiLog, settings].forEach(function (map) { map.clear(); }); },
      getSetting: async function (id) { var s = settings.get(id); return s ? copy(s) : undefined; },
      putSetting: async function (s) { settings.set(s.id, copy(s)); },
      deleteSetting: async function (id) { settings.delete(id); },
      mutateSetting: async function (id, fn) {
        var had = settings.get(id), next = fn(had ? copy(had) : null);
        settings.set(id, copy(next));
        return copy(next);
      },
      getAiLog: async function (projectId) { return Array.from(aiLog.values()).filter(function (x) { return x.projectId === projectId; }).map(copy); },
      counts: async function (projectId) { function n(all) { return Array.from(all.values()).filter(function (x) { return x.projectId === projectId; }).length; } return { files: n(files), codes: n(codes), log: n(aiLog) }; },
      countAiLog: async function (projectId) { return Array.from(aiLog.values()).filter(function (x) { return x.projectId === projectId; }).length; },
      addAiLog: async function (projectId, fileIds, make) {
        var p = m.get(projectId);
        if (!p) return { missing: 'project' };
        var e = make(copy(p), fileIds.map(function (id) { return files.get(id); }).filter(Boolean).map(copy));
        if (!e || typeof e === 'string') return { missing: e || 'permission' };
        aiLog.set(e.id, copy(e));
        return { written: copy(e) };
      },
      decide: async function (projectId, fileId, fn) {
        if (!m.has(projectId)) return { missing: 'project' };
        var mine = function (r) { return r.projectId === projectId; }, f = files.get(fileId);
        var o = fn(f && mine(f) ? copy(f) : null, Array.from(codes.values()).filter(mine).map(copy), codingsOf(mine), Array.from(aiLog.values()).filter(mine).map(copy));
        if (o.putCode) codes.set(o.putCode.id, copy(o.putCode));
        (o.putCodes || []).forEach(function (c) { codes.set(c.id, copy(c)); });
        if (o.putCoding) codings.set(o.putCoding.id, copy(o.putCoding));
        if (o.delCoding) codings.delete(o.delCoding);
        if (o.delCode) codes.delete(o.delCode);
        (o.log || []).forEach(function (e) { aiLog.set(e.id, copy(e)); });
        return { out: o.out };
      },
      mutateAiLog: async function (id, fn) {
        var e = aiLog.get(id);
        if (!e) return { missing: true };
        var o = fn(copy(e));
        if (o.record) aiLog.set(id, copy(o.record));
        return o;
      },
      getFiles: async function (projectId) {
        return Array.from(files.values()).filter(function (f) { return f.projectId === projectId; })
          .map(function (f) { return Object.assign({}, f); });
      },
      getFile: async function (id) { var f = files.get(id); return f ? Object.assign({}, f) : undefined; },
      putFile: async function (f) {
        if (!m.has(f.projectId)) return { missing: 'project' };
        files.set(f.id, Object.assign({}, f));
        return { written: Object.assign({}, f) };
      },
      deleteFile: async function (id) { files.delete(id); },
      getCodes: async function (projectId) { return Array.from(codes.values()).filter(function (c) { return c.projectId === projectId; }).map(copy); },
      putCodeIfNameFree: async function (c) {
        if (!m.has(c.projectId)) return { missing: 'project' };
        var clash = Array.from(codes.values()).find(function (x) { return x.projectId === c.projectId && C.sameName(x.name, c.name); });
        if (clash) return { clash: copy(clash) };
        codes.set(c.id, copy(c));
        return { written: copy(c) };
      },
      deleteCodeIfUnused: async function (codeId) {
        var code = codes.get(codeId);
        if (!code) return 'missing';
        if (Array.from(codings.values()).some(function (c) { return c.codeId === codeId; })) return 'used';
        if (B.hasDetails(code) || Array.from(codes.values()).some(function (c) { return c.parentId === codeId; })) return 'detailed';
        codes.delete(codeId);
        return 'gone';
      },
      removeCodeCascade: async function (codeId, fn, otherId) {
        var code = codes.get(codeId);
        if (!code) return { missing: true };
        var list = codingsOf(function (c) { return c.codeId === codeId; });
        var used = Array.from(new Set(list.map(function (c) { return c.fileId; }))).map(function (id) { return files.get(id); }).filter(Boolean);
        var o = fn(copy(code), Array.from(codes.values()).filter(function (c) { return c.projectId === code.projectId; }).map(copy), list, used.map(copy),
          codingsOf(function (c) { return c.codeId === otherId; }));
        (o.delCodings || []).forEach(function (id) { codings.delete(id); });
        (o.putCodings || []).forEach(function (c) { codings.set(c.id, copy(c)); });
        (o.putCodes || []).forEach(function (c) { codes.set(c.id, copy(c)); });
        if (o.delCode) codes.delete(o.delCode);
        if (o.putNote) settings.set(o.putNote.id, copy(o.putNote));
        return { out: o.out };
      },
      restoreCodeCascade: async function (projectId, codeId, fileIds, fn, noteId) {
        if (!m.has(projectId)) return { missing: true };
        var o = fn(Array.from(codes.values()).filter(function (c) { return c.projectId === projectId; }).map(copy),
          fileIds.map(function (id) { return files.get(id); }).filter(Boolean).map(copy), codingsOf(function (c) { return c.projectId === projectId; }), settings.get(noteId));
        (o.putCodes || []).forEach(function (c) { codes.set(c.id, copy(c)); });
        (o.putCodings || []).forEach(function (c) { codings.set(c.id, copy(c)); });
        if (o.delNote) settings.delete(o.delNote);
        return { out: o.out };
      },
      mutate: async function (kind, id, fn) {
        var map = kind === 'project' ? m : kind === 'code' ? codes : codings;
        var rec = map.get(id);
        if (!rec) return { missing: true };
        var sibs = kind === 'code' ? Array.from(codes.values()).filter(function (c) { return c.projectId === rec.projectId; }).map(copy) : [];
        var out = fn(copy(rec), sibs);
        if (out.record) map.set(id, copy(out.record));
        return out;
      },
      getCodings: async function (projectId) { return codingsOf(function (c) { return c.projectId === projectId; }); },
      getFileCodings: async function (fileId) { return codingsOf(function (c) { return c.fileId === fileId; }); },
      getCoding: async function (id) { var c = codings.get(id); return c ? copy(c) : undefined; },
      putCodings: async function (list) { list.forEach(function (c) { codings.set(c.id, copy(c)); }); },
      deleteCodings: async function (ids) { ids.forEach(function (id) { codings.delete(id); }); },
      getPassageMemos: async function (fileId) { return Array.from(pmemos.values()).filter(function (x) { return x.fileId === fileId; }).map(copy); },
      mutatePassageMemo: async function (fileId, key, fn) {
        var f = files.get(fileId);
        if (!f) return { missing: true };
        var ex = pmemos.get(key);
        var out = fn(copy(f), ex ? copy(ex) : null);
        if (out.put) pmemos.set(out.put.id, copy(out.put));
        if (out.del) pmemos.delete(out.del);
        return out;
      },
      removeFileCascade: async function (fileId, change) {
        var f = files.get(fileId);
        if (!f) return null;
        var list = codingsOf(function (c) { return c.fileId === fileId; });
        var mlist = Array.from(pmemos.values()).filter(function (x) { return x.fileId === fileId; }).map(copy);
        list.forEach(function (c) { codings.delete(c.id); });
        mlist.forEach(function (x) { pmemos.delete(x.id); });
        files.delete(fileId);
        if (change) {
          var mine = function (r) { return r.projectId === f.projectId; };
          change(copy(f), Array.from(aiLog.values()).filter(mine).map(copy)).forEach(function (e) { aiLog.set(e.id, copy(e)); });
        }
        return { file: copy(f), codings: list, memos: mlist };
      },
      addTranscript: async function (projectId, recordingId, make) {
        if (!m.has(projectId)) return { missing: 'project' };
        var rec = files.get(recordingId);
        var file = make(rec && rec.projectId === projectId && M.isMedia(rec) ? copy(rec) : null,
          Array.from(files.values()).filter(function (f) { return f.projectId === projectId; }).map(function (f) { return f.name; }));
        if (!file) return { missing: 'recording' };
        files.set(file.id, copy(file));
        return { written: copy(file) };
      },
      mutateTranscript: async function (fileId, fn) {
        var f = files.get(fileId);
        if (!f) return { missing: true };
        var o = fn(copy(f), codingsOf(function (c) { return c.fileId === fileId; }),
          Array.from(pmemos.values()).filter(function (x) { return x.fileId === fileId; }).map(copy));
        if (o.file) files.set(fileId, copy(o.file));
        (o.delCodings || []).forEach(function (id) { codings.delete(id); });
        (o.delMemos || []).forEach(function (id) { pmemos.delete(id); });
        (o.putCodings || []).forEach(function (c) { codings.set(c.id, copy(c)); });
        (o.putMemos || []).forEach(function (x) { pmemos.set(x.id, copy(x)); });
        return o.out;
      },
      mutateTranscripts: async function (ids, fn) {
        var o = fn(ids.map(function (id) {
          var f = files.get(id);
          return f ? { file: copy(f), codings: codingsOf(function (c) { return c.fileId === id; }), memos: Array.from(pmemos.values()).filter(function (x) { return x.fileId === id; }).map(copy) } : null;
        }));
        (o.writes || []).forEach(function (w) {
          files.set(w.file.id, copy(w.file));
          w.delCodings.forEach(function (id) { codings.delete(id); });
          w.delMemos.forEach(function (id) { pmemos.delete(id); });
          w.putCodings.forEach(function (c) { codings.set(c.id, copy(c)); });
          w.putMemos.forEach(function (x) { pmemos.set(x.id, copy(x)); });
        });
        return o.out;
      },
      putCodingsForFile: async function (fileId, list) {
        if (!files.has(fileId)) return { missing: 'file' };
        if (list.some(function (c) { return !codes.has(c.codeId); })) return { missing: 'code' };   // nothing is written
        if (list.some(function (c) { return !stillReads(files.get(fileId), c); })) return { missing: 'changed' };
        var written = [];
        list.forEach(function (c) {
          var dup = codings.has(c.id) || Array.from(codings.values()).some(function (x) {
            return x.fileId === fileId && x.codeId === c.codeId && x.start === c.start && x.end === c.end; });
          if (!dup) { codings.set(c.id, copy(c)); written.push(copy(c)); }
        });
        return { written: written };
      },
      putFileWithCodings: async function (f, list, memos, fn) {
        if (!m.has(f.projectId)) return { missing: 'project', written: [] };
        var head = mergeKey(f.projectId);
        var o = (fn || onlyAlive(list))(Array.from(codes.values()).filter(function (c) { return c.projectId === f.projectId; }).map(copy),
          Array.from(settings.values()).filter(function (x) { return x.id.indexOf(head) === 0; }).map(copy));
        files.set(f.id, copy(f));
        (memos || []).forEach(function (x) { pmemos.set(x.id, Object.assign({}, x, { fileId: f.id })); });
        o.codings.forEach(function (c) { codings.set(c.id, copy(c)); });
        o.notes.forEach(function (x) { settings.set(x.id, copy(x)); });
        return { written: o.codings.map(copy), lost: o.lost };
      }
    };
  }

  // Real browser storage: IndexedDB. If it is missing or blocked, its calls reject; app.js then
  // switches to memoryBackend() and warns the user that nothing will be kept.
  // Version 2 added the "files" store. Version 3 added "codes" and "codings".
  // Version 4 added no store: projects and codes may carry a memo, and codes a description, an example and a parent.
  // These are optional fields: a record without them reads as empty.
  // Version 5 adds "passageMemos": one memo per passage (transcript, start, end). It takes over the memos that version 4
  // kept on each coding: those on one passage are joined, and the codings lose the memo field.
  // Version 6 adds "aiLog" (every request made to an AI, by project) and "settings" (which AI this browser uses).
  // The upgrade adds what is missing and moves the version 4 memos; projects and transcripts from every older version are kept as they are.
  // opts.onBlocked: called if another open tab on an older version is holding up the upgrade.
  function idbBackend(opts) {
    opts = opts || {};
    const DB = 'margin-qda', PROJECTS = 'projects', FILES = 'files', CODES = 'codes', CODINGS = 'codings', PMEMOS = 'passageMemos', AILOG = 'aiLog', SETTINGS = 'settings';
    let dbp = null;
    function open() {
      if (!dbp) {
        dbp = new Promise(function (resolve, reject) {
          const req = root.indexedDB.open(DB, 6);
          req.onupgradeneeded = function (event) {
            const db = req.result;
            if (!db.objectStoreNames.contains(PROJECTS)) db.createObjectStore(PROJECTS, { keyPath: 'id' });
            if (!db.objectStoreNames.contains(FILES)) {
              db.createObjectStore(FILES, { keyPath: 'id' }).createIndex('projectId', 'projectId', { unique: false });
            }
            if (!db.objectStoreNames.contains(CODES)) {
              db.createObjectStore(CODES, { keyPath: 'id' }).createIndex('projectId', 'projectId', { unique: false });
            }
            if (!db.objectStoreNames.contains(PMEMOS)) {
              const ps = db.createObjectStore(PMEMOS, { keyPath: 'id' });
              ps.createIndex('projectId', 'projectId', { unique: false });
              ps.createIndex('fileId', 'fileId', { unique: false });
              // Version 4 kept a memo on each coding. Version 5 keeps one memo per passage: memos on the same passage are
              // joined with a blank line, and the memo field goes from the codings.
              if (event.oldVersion >= 3) {
                const cs4 = req.transaction.objectStore(CODINGS), all4 = cs4.getAll();
                all4.onsuccess = function () {
                  const moved = B.migrateCodingMemos(all4.result, new Date().toISOString());
                  moved.memos.forEach(function (x) { ps.put(x); });
                  moved.codings.forEach(function (c) { cs4.put(c); });
                };
              }
            }
            if (!db.objectStoreNames.contains(CODINGS)) {
              const cs = db.createObjectStore(CODINGS, { keyPath: 'id' });
              cs.createIndex('projectId', 'projectId', { unique: false });
              cs.createIndex('fileId', 'fileId', { unique: false });
              cs.createIndex('codeId', 'codeId', { unique: false });
            }
            if (!db.objectStoreNames.contains(AILOG)) {
              db.createObjectStore(AILOG, { keyPath: 'id' }).createIndex('projectId', 'projectId', { unique: false });
            }
            if (!db.objectStoreNames.contains(SETTINGS)) db.createObjectStore(SETTINGS, { keyPath: 'id' });
          };
          req.onblocked = function () { if (opts.onBlocked) opts.onBlocked(); };
          req.onsuccess = function () {
            const db = req.result;
            // Let a newer version of the app in another tab upgrade the database.
            // A null new version means another tab is deleting the whole database, so this tab must drop what it shows.
            db.onversionchange = function (ev) { db.close(); dbp = null; if (ev.newVersion === null && opts.onWiped) opts.onWiped(); };
            resolve(db);
          };
          req.onerror = function () { dbp = null; reject(req.error); };
        });
      }
      return dbp;
    }
    // names: one store name or a list. fn(tx) starts the requests and returns the last one (or nothing).
    // The promise resolves when the whole transaction has finished, so a change is all in or all out.
    function run(names, mode, fn) {
      return open().then(function (db) {
        return new Promise(function (resolve, reject) {
          const tx = db.transaction(names, mode);
          const out = fn(tx);
          tx.oncomplete = function () { resolve(out && out.result); };
          tx.onerror = tx.onabort = function () { reject(tx.error); };
        });
      });
    }
    function notesOf(projectId) { return root.IDBKeyRange.bound(mergeKey(projectId), mergeKey(projectId) + '\uffff'); }
    function one(storeName, mode, fn) { return run(storeName, mode, function (tx) { return fn(tx.objectStore(storeName)); }); }
    return {
      getAll: function () { return one(PROJECTS, 'readonly', function (s) { return s.getAll(); }); },
      put: function (p) { return one(PROJECTS, 'readwrite', function (s) { return s.put(p); }); },
      getProjectData: function (projectId) {
        return run([PROJECTS, FILES, CODES, CODINGS, PMEMOS, AILOG], 'readonly', function (tx) {
          var out = { result: null };
          var project = tx.objectStore(PROJECTS).get(projectId);
          var files = tx.objectStore(FILES).index('projectId').getAll(projectId);
          var codes = tx.objectStore(CODES).index('projectId').getAll(projectId);
          var codings = tx.objectStore(CODINGS).index('projectId').getAll(projectId);
          var memos = tx.objectStore(PMEMOS).index('projectId').getAll(projectId);
          var log = tx.objectStore(AILOG).index('projectId').getAll(projectId);
          var waiting = 6;
          function collected() {
            if (--waiting) return;
            if (project.result) out.result = { project: project.result, files: files.result, codes: codes.result,
              codings: codings.result, passageMemos: memos.result, aiLog: log.result };
          }
          project.onsuccess = files.onsuccess = codes.onsuccess = codings.onsuccess = memos.onsuccess = log.onsuccess = collected;
          return out;
        });
      },
      putProjectData: function (data) {
        return run([PROJECTS, FILES, CODES, CODINGS, PMEMOS, AILOG], 'readwrite', function (tx) {
          var out = { result: null }, projects = tx.objectStore(PROJECTS), conflict = false, asked = data.project.name;
          var groups = [[FILES, data.files], [CODES, data.codes], [CODINGS, data.codings], [PMEMOS, data.passageMemos], [AILOG, data.aiLog || []]];
          var waiting = 1;
          function checked() {
            if (--waiting) return;
            // Ids are new, so a clash should never happen. If one does, abort: nothing is written and nothing is replaced.
            if (conflict) { tx.abort(); return; }
            projects.put(data.project);
            groups.forEach(function (g) { g[1].forEach(function (r) { tx.objectStore(g[0]).put(r); }); });
            out.result = data.project.name === asked ? { project: data.project } : { project: data.project, renamedFrom: asked };
          }
          var all = projects.getAll();
          all.onsuccess = function () {
            if (all.result.some(function (p) { return p.id === data.project.id; })) conflict = true;
            // The name is picked in this same write transaction, so two quick opens cannot take the same name.
            data = Object.assign({}, data, { project: Object.assign({}, data.project, { name: freeName(asked, all.result) }) });
            // Every id is checked in this same write transaction. An imported record must never overwrite another project.
            if (!conflict) groups.forEach(function (g) {
              g[1].forEach(function (r) {
                waiting++;
                var key = tx.objectStore(g[0]).getKey(r.id);
                key.onsuccess = function () { if (key.result !== undefined) conflict = true; checked(); };
              });
            });
            checked();
          };
          return out;
        });
      },
      // The project and every record that belongs to it go in one transaction. Only keys are read, not transcript text.
      removeProjectCascade: function (projectId) {
        return run([PROJECTS, FILES, CODES, CODINGS, PMEMOS, AILOG, SETTINGS], 'readwrite', function (tx) {
          var out = { result: null }, projects = tx.objectStore(PROJECTS);
          var g = projects.get(projectId);
          g.onsuccess = function () {
            if (!g.result) return;
            var stores = [FILES, CODES, CODINGS, PMEMOS, AILOG], waiting = stores.length, found = {};
            stores.forEach(function (name) {
              var store = tx.objectStore(name), keys = store.index('projectId').getAllKeys(projectId);
              keys.onsuccess = function () {
                found[name] = keys.result;
                keys.result.forEach(function (key) { store.delete(key); });
                if (--waiting === 0) {
                  projects.delete(projectId);
                  tx.objectStore(SETTINGS).delete(notesOf(projectId));
                  out.result = { project: g.result, fileIds: found[FILES], codeIds: found[CODES] };
                }
              };
            });
          };
          return out;
        });
      },
      // Close this tab's connection, if it has one, then ask the browser to delete the whole marginQDA database.
      // A database that cannot be opened may still be deletable, so a failed open does not stop this.
      removeAll: function () {
        var was = dbp;
        dbp = null;
        return Promise.resolve(was).then(function (db) { if (db) db.close(); }, function () {}).then(function () {
          return new Promise(function (resolve, reject) {
            var req = root.indexedDB.deleteDatabase(DB);
            req.onblocked = function () { if (opts.onDeleteBlocked) opts.onDeleteBlocked(); };
            req.onsuccess = function () { resolve(); };
            req.onerror = function () { reject(req.error); };
          });
        });
      },
      getSetting: function (id) { return one(SETTINGS, 'readonly', function (s) { return s.get(id); }); },
      putSetting: function (record) { return one(SETTINGS, 'readwrite', function (s) { s.put(record); }); },
      deleteSetting: function (id) { return one(SETTINGS, 'readwrite', function (s) { s.delete(id); }); },
      mutateSetting: function (id, fn) {
        return one(SETTINGS, 'readwrite', function (s) {
          var out = { result: null }, g = s.get(id);
          g.onsuccess = function () { out.result = fn(g.result || null); s.put(out.result); };
          return out;
        });
      },
      getAiLog: function (projectId) { return one(AILOG, 'readonly', function (s) { return s.index('projectId').getAll(projectId); }); },
      counts: async function (projectId) {
        function n(name) { return one(name, 'readonly', function (s) { return s.index('projectId').count(projectId); }); }
        return { files: await n(FILES), codes: await n(CODES), log: await n(AILOG) };
      },
      countAiLog: function (projectId) { return one(AILOG, 'readonly', function (s) { return s.index('projectId').count(projectId); }); },
      // In one transaction: is the project still there, and the transcript if there is one, and does make(project, file) agree to it?
      // Then the entry is written. make gives the entry, null (no permission), 'file' (the transcript is gone) or 'words' (it was corrected).
      addAiLog: function (projectId, fileIds, make) {
        return run([PROJECTS, FILES, AILOG], 'readwrite', function (tx) {
          var out = { result: { missing: 'project' } }, p = tx.objectStore(PROJECTS).get(projectId);
          var fs = fileIds.concat('').map(function (id) { return tx.objectStore(FILES).get(id); });
          fs[fs.length - 1].onsuccess = function () {   // asked for last, so the others are here too
            if (!p.result) return;
            var e = make(p.result, fs.map(function (f) { return f.result; }).filter(Boolean));
            if (!e || typeof e === 'string') { out.result = { missing: e || 'permission' }; return; }
            tx.objectStore(AILOG).put(e);
            out.result = { written: e };
          };
          return out;
        });
      },
      // In one transaction: read the transcript, the codes, the codings and the AI log, let fn decide, and write what it gives with its log entries.
      decide: function (projectId, fileId, fn) {
        return run([PROJECTS, FILES, CODES, CODINGS, AILOG], 'readwrite', function (tx) {
          const out = { result: { missing: 'project' } }, ks = tx.objectStore(CODES), cs = tx.objectStore(CODINGS);
          const p = tx.objectStore(PROJECTS).getKey(projectId), f = tx.objectStore(FILES).get(fileId || '');   // no transcript: a decision about the whole project
          const codes = ks.index('projectId').getAll(projectId), codings = cs.index('projectId').getAll(projectId);
          const log = tx.objectStore(AILOG).index('projectId').getAll(projectId);
          log.onsuccess = function () {   // the last of the five asked for, so the others are here
            if (p.result === undefined) return;
            const o = fn(f.result && f.result.projectId === projectId ? f.result : null, codes.result, codings.result, log.result);
            if (o.putCode) ks.put(o.putCode);
            (o.putCodes || []).forEach(function (c) { ks.put(c); });
            if (o.putCoding) cs.put(o.putCoding);
            if (o.delCoding) cs.delete(o.delCoding);
            if (o.delCode) ks.delete(o.delCode);
            (o.log || []).forEach(function (e) { tx.objectStore(AILOG).put(e); });
            out.result = { out: o.out };
          };
          return out;
        });
      },
      mutateAiLog: function (id, fn) {
        return one(AILOG, 'readwrite', function (s) {
          var out = { result: { missing: true } }, g = s.get(id);
          g.onsuccess = function () {
            if (!g.result) return;
            var o = fn(g.result);
            if (o.record) s.put(o.record);
            out.result = o;
          };
          return out;
        });
      },
      getFiles: function (projectId) {
        return one(FILES, 'readonly', function (s) { return s.index('projectId').getAll(projectId); });
      },
      getFile: function (id) { return one(FILES, 'readonly', function (s) { return s.get(id); }); },
      putFile: function (f) {
        return run([FILES, PROJECTS], 'readwrite', function (tx) {
          var out = { result: { missing: 'project' } }, p = tx.objectStore(PROJECTS).getKey(f.projectId);
          p.onsuccess = function () {
            if (p.result === undefined) return;
            tx.objectStore(FILES).put(f);
            out.result = { written: f };
          };
          return out;
        });
      },
      deleteFile: function (id) { return one(FILES, 'readwrite', function (s) { return s.delete(id); }); },
      getCodes: function (projectId) {
        return one(CODES, 'readonly', function (s) { return s.index('projectId').getAll(projectId); });
      },
      // In one transaction: does the project already have a code by this name (case and spacing aside)?
      // Adds the code only if not. Resolves to { written } or { clash: existingCode }.
      putCodeIfNameFree: function (c) {
        return run([CODES, PROJECTS], 'readwrite', function (tx) {
          const s = tx.objectStore(CODES), out = { result: { missing: 'project' } };
          const p = tx.objectStore(PROJECTS).getKey(c.projectId);
          p.onsuccess = function () {
            if (p.result === undefined) return;
            const all = s.index('projectId').getAll(c.projectId);
            all.onsuccess = function () {
              const clash = all.result.find(function (x) { return C.sameName(x.name, c.name); });
              if (clash) { out.result = { clash: clash }; return; }
              s.put(c);
              out.result = { written: c };
            };
          };
          return out;
        });
      },
      // In one transaction: is there a code, and does any coding use it? Deletes it only if none does,
      // and it has no details and no codes under it. Resolves to 'gone', 'used', 'detailed' or 'missing'.
      deleteCodeIfUnused: function (codeId) {
        return run([CODES, CODINGS], 'readwrite', function (tx) {
          const out = { result: 'missing' }, codesStore = tx.objectStore(CODES);
          const g = codesStore.get(codeId);
          g.onsuccess = function () {
            if (!g.result) return;
            const n = tx.objectStore(CODINGS).index('codeId').count(codeId);
            n.onsuccess = function () {
              if (n.result > 0) { out.result = 'used'; return; }
              const sibs = codesStore.index('projectId').getAll(g.result.projectId);
              sibs.onsuccess = function () {
                if (B.hasDetails(g.result) || sibs.result.some(function (c) { return c.parentId === codeId; })) { out.result = 'detailed'; return; }
                codesStore.delete(codeId);
                out.result = 'gone';
              };
            };
          };
          return out;
        });
      },
      // In one transaction: read a code, its project's codes, its codings and their files, let fn decide, write what fn gives.
      removeCodeCascade: function (codeId, fn, otherId) {
        return run([CODES, CODINGS, FILES, SETTINGS], 'readwrite', function (tx) {
          const out = { result: { missing: true } }, ks = tx.objectStore(CODES), cs = tx.objectStore(CODINGS);
          const g = ks.get(codeId);
          g.onsuccess = function () {
            if (!g.result) return;
            const codes = ks.index('projectId').getAll(g.result.projectId), other = otherId ? cs.index('codeId').getAll(otherId) : null;
            const codings = cs.index('codeId').getAll(codeId);   // asked for after the others, so they are here when it is
            codings.onsuccess = function () {
              const gets = Array.from(new Set(codings.result.map(function (c) { return c.fileId; }))).map(function (id) { return tx.objectStore(FILES).get(id); });
              const finish = function () {
                const o = fn(g.result, codes.result, codings.result, gets.map(function (x) { return x.result; }).filter(Boolean), other ? other.result : []);
                (o.delCodings || []).forEach(function (id) { cs.delete(id); });
                (o.putCodings || []).forEach(function (c) { cs.put(c); });
                (o.putCodes || []).forEach(function (c) { ks.put(c); });
                if (o.delCode) ks.delete(o.delCode);
                if (o.putNote) tx.objectStore(SETTINGS).put(o.putNote);
                out.result = { out: o.out };
              };
              if (gets.length) gets[gets.length - 1].onsuccess = finish; else finish();   // asked for last, so the others are here too
            };
          };
          return out;
        });
      },
      // The same the other way: is the project still there? Then fn(codes, files, codings of the project) says what to put back.
      restoreCodeCascade: function (projectId, codeId, fileIds, fn, noteId) {
        return run([PROJECTS, CODES, CODINGS, FILES, SETTINGS], 'readwrite', function (tx) {
          const out = { result: { missing: true } }, ks = tx.objectStore(CODES), cs = tx.objectStore(CODINGS);
          const p = tx.objectStore(PROJECTS).getKey(projectId), codes = ks.index('projectId').getAll(projectId);
          const gets = fileIds.map(function (id) { return tx.objectStore(FILES).get(id); });
          const note = noteId ? tx.objectStore(SETTINGS).get(noteId) : null;
          const have = cs.index('projectId').getAll(projectId);
          have.onsuccess = function () {   // the last one asked for, so the others are here
            if (p.result === undefined) return;
            const o = fn(codes.result, gets.map(function (x) { return x.result; }).filter(Boolean), have.result, note ? note.result : undefined);
            (o.putCodes || []).forEach(function (c) { ks.put(c); });
            (o.putCodings || []).forEach(function (c) { cs.put(c); });
            if (o.delNote) tx.objectStore(SETTINGS).delete(o.delNote);
            out.result = { out: o.out };
          };
          return out;
        });
      },
      // In one transaction: read the record (and, for a code, every code of its project), let fn decide, write what fn gives.
      mutate: function (kind, id, fn) {
        const name = kind === 'project' ? PROJECTS : kind === 'code' ? CODES : CODINGS;
        return run(name, 'readwrite', function (tx) {
          const s = tx.objectStore(name), out = { result: { missing: true } };
          const g = s.get(id);
          const finish = function (sibs) {
            const o = fn(g.result, sibs);
            if (o.record) s.put(o.record);
            out.result = o;
          };
          g.onsuccess = function () {
            if (!g.result) return;
            if (kind !== 'code') { finish([]); return; }
            const all = s.index('projectId').getAll(g.result.projectId);
            all.onsuccess = function () { finish(all.result); };
          };
          return out;
        });
      },
      getCodings: function (projectId) {
        return one(CODINGS, 'readonly', function (s) { return s.index('projectId').getAll(projectId); });
      },
      getFileCodings: function (fileId) {
        return one(CODINGS, 'readonly', function (s) { return s.index('fileId').getAll(fileId); });
      },
      getCoding: function (id) { return one(CODINGS, 'readonly', function (s) { return s.get(id); }); },
      putCodings: function (list) {
        return one(CODINGS, 'readwrite', function (s) { list.forEach(function (c) { s.put(c); }); });
      },
      deleteCodings: function (ids) {
        return one(CODINGS, 'readwrite', function (s) { ids.forEach(function (id) { s.delete(id); }); });
      },
      getPassageMemos: function (fileId) {
        return one(PMEMOS, 'readonly', function (s) { return s.index('fileId').getAll(fileId); });
      },
      // In one transaction: is the transcript still there? Then fn(file, existing memo) says what to write.
      mutatePassageMemo: function (fileId, key, fn) {
        return run([FILES, PMEMOS], 'readwrite', function (tx) {
          const out = { result: { missing: true } }, ps = tx.objectStore(PMEMOS);
          const g = tx.objectStore(FILES).get(fileId);
          g.onsuccess = function () {
            if (!g.result) return;
            const ex = ps.get(key);
            ex.onsuccess = function () {
              const o = fn(g.result, ex.result || null);
              if (o.put) ps.put(o.put);
              if (o.del) ps.delete(o.del);
              out.result = o;
            };
          };
          return out;
        });
      },
      // Reads the transcript and its codings and deletes them all in one transaction. Null if there is no such transcript.
      // change(file, log), if given, gives entries of the AI log to write in the same transaction.
      removeFileCascade: function (fileId, change) {
        return run([FILES, CODINGS, PMEMOS].concat(change ? [AILOG] : []), 'readwrite', function (tx) {
          const out = { result: null }, cs = tx.objectStore(CODINGS), fs = tx.objectStore(FILES), ps = tx.objectStore(PMEMOS);
          const g = fs.get(fileId);
          g.onsuccess = function () {
            if (!g.result) return;
            const all = cs.index('fileId').getAll(fileId);
            all.onsuccess = function () {
              const pm = ps.index('fileId').getAll(fileId);
              pm.onsuccess = function () {
                all.result.forEach(function (c) { cs.delete(c.id); });
                pm.result.forEach(function (x) { ps.delete(x.id); });
                fs.delete(fileId);
                out.result = { file: g.result, codings: all.result, memos: pm.result };
                if (!change) return;
                const log = tx.objectStore(AILOG).index('projectId').getAll(g.result.projectId);
                log.onsuccess = function () { change(g.result, log.result).forEach(function (e) { tx.objectStore(AILOG).put(e); }); };
              };
            };
          };
          return out;
        });
      },
      // In one transaction: are the transcript and every code still there? If so, add the codings that are not
      // there yet. Resolves to { written: [...] }, or { missing: 'file' | 'code' } with nothing written.
      putCodingsForFile: function (fileId, list) {
        return run([FILES, CODINGS, CODES], 'readwrite', function (tx) {
          const out = { result: { missing: 'file' } }, cs = tx.objectStore(CODINGS), codesStore = tx.objectStore(CODES);
          const g = tx.objectStore(FILES).get(fileId);
          g.onsuccess = function () {
            if (!g.result) return;
            if (list.some(function (c) { return !stillReads(g.result, c); })) { out.result = { missing: 'changed' }; return; }
            const ids = [];
            list.forEach(function (c) { if (ids.indexOf(c.codeId) === -1) ids.push(c.codeId); });
            let waiting = ids.length, lost = false;
            const proceed = function () {
              if (lost) { out.result = { missing: 'code' }; return; }
              const have = cs.index('fileId').getAll(fileId);
              have.onsuccess = function () {
                const written = [];
                list.forEach(function (c) {
                  const dup = have.result.some(function (x) { return x.id === c.id || (x.codeId === c.codeId && x.start === c.start && x.end === c.end); });
                  if (!dup) { cs.put(c); written.push(c); }
                });
                out.result = { written: written };
              };
            };
            if (!waiting) { proceed(); return; }
            ids.forEach(function (id) {
              const r = codesStore.getKey(id);
              r.onsuccess = function () { if (r.result === undefined) lost = true; if (--waiting === 0) proceed(); };
            });
          };
          return out;
        });
      },
      // In one transaction: are the project and the recording still there? make(recording, names) gives the new file.
      addTranscript: function (projectId, recordingId, make) {
        return run([FILES, PROJECTS], 'readwrite', function (tx) {
          const out = { result: { missing: 'project' } }, fs = tx.objectStore(FILES);
          const p = tx.objectStore(PROJECTS).getKey(projectId);
          p.onsuccess = function () {
            if (p.result === undefined) return;
            out.result = { missing: 'recording' };
            const all = fs.index('projectId').getAll(projectId);
            all.onsuccess = function () {
              const rec = all.result.find(function (f) { return f.id === recordingId; });
              const file = make(rec && M.isMedia(rec) ? rec : null, all.result.map(function (f) { return f.name; }));
              if (!file) return;
              fs.put(file);
              out.result = { written: file };
            };
          };
          return out;
        });
      },
      // In one transaction: read a transcript with its codings and memos, let fn decide, write what fn gives.
      mutateTranscript: function (fileId, fn) {
        return run([FILES, CODINGS, PMEMOS], 'readwrite', function (tx) {
          const out = { result: { missing: true } }, fs = tx.objectStore(FILES);
          const cs = tx.objectStore(CODINGS), ps = tx.objectStore(PMEMOS);
          const g = fs.get(fileId);
          g.onsuccess = function () {
            if (!g.result) return;
            const codings = cs.index('fileId').getAll(fileId);
            codings.onsuccess = function () {
              const memos = ps.index('fileId').getAll(fileId);
              memos.onsuccess = function () {
                const o = fn(g.result, codings.result, memos.result);
                if (o.file) fs.put(o.file);
                (o.delCodings || []).forEach(function (id) { cs.delete(id); });
                (o.delMemos || []).forEach(function (id) { ps.delete(id); });
                (o.putCodings || []).forEach(function (c) { cs.put(c); });
                (o.putMemos || []).forEach(function (x) { ps.put(x); });
                out.result = o.out;
              };
            };
          };
          return out;
        });
      },
      // The same for several transcripts at once. fn gets a list with { file, codings, memos }, or null for one that is gone.
      mutateTranscripts: function (ids, fn) {
        return run([FILES, CODINGS, PMEMOS], 'readwrite', function (tx) {
          const out = { result: { error: 'There was nothing to change.' } }, fs = tx.objectStore(FILES), cs = tx.objectStore(CODINGS), ps = tx.objectStore(PMEMOS);
          const got = ids.map(function (id) { return [fs.get(id), cs.index('fileId').getAll(id), ps.index('fileId').getAll(id)]; });
          if (!got.length) return out;
          got[got.length - 1][2].onsuccess = function () {   // the last one asked for, so all the others are here
            const o = fn(got.map(function (g) { return g[0].result ? { file: g[0].result, codings: g[1].result, memos: g[2].result } : null; }));
            (o.writes || []).forEach(function (w) {
              fs.put(w.file);
              w.delCodings.forEach(function (id) { cs.delete(id); });
              w.delMemos.forEach(function (id) { ps.delete(id); });
              w.putCodings.forEach(function (c) { cs.put(c); });
              w.putMemos.forEach(function (x) { ps.put(x); });
            });
            out.result = o.out;
          };
          return out;
        });
      },
      // In one transaction: does the project still exist? Put the transcript back, and each coding whose code still exists.
      // Resolves to { written: [...] }, or { missing: 'project', written: [] } with nothing written.
      putFileWithCodings: function (f, list, memos, fn) {
        return run([FILES, CODINGS, CODES, PMEMOS, PROJECTS, SETTINGS], 'readwrite', function (tx) {
          const out = { result: { missing: 'project', written: [] } };
          const p = tx.objectStore(PROJECTS).getKey(f.projectId), codes = tx.objectStore(CODES).index('projectId').getAll(f.projectId);
          const notes = tx.objectStore(SETTINGS).getAll(notesOf(f.projectId));
          notes.onsuccess = function () {   // the last one asked for, so the others are here
            if (p.result === undefined) return;
            const o = (fn || onlyAlive(list))(codes.result, notes.result);
            tx.objectStore(FILES).put(f);
            (memos || []).forEach(function (x) { tx.objectStore(PMEMOS).put(Object.assign({}, x, { fileId: f.id })); });
            o.codings.forEach(function (c) { tx.objectStore(CODINGS).put(c); });
            o.notes.forEach(function (x) { tx.objectStore(SETTINGS).put(x); });
            out.result = { written: o.codings, lost: o.lost };
          };
          return out;
        });
      }
    };
  }

  const api = { createStore: createStore, memoryBackend: memoryBackend, idbBackend: idbBackend, cleanName: cleanName, wordsFrom: wordsFrom, wordsInLog: wordsInLog, goneFromLog: goneFromLog, hasWords: hasWords };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MarginStore = api;
})(typeof window !== 'undefined' ? window : globalThis);
