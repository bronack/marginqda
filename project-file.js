// SPDX-License-Identifier: AGPL-3.0-only
// marginQDA project files: versioned, documented JSON with no browser dependencies.
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var C = isNode ? require('./coding.js') : root.MarginCoding;
  var B = isNode ? require('./codebook.js') : root.MarginCodebook;
  var M = isNode ? require('./media.js') : root.MarginMedia;
  var S = isNode ? require('./speech.js') : root.MarginSpeech;
  var R = isNode ? require('./share.js') : root.MarginShare;
  var FORMAT = 'margin-qda-project';
  var VERSION = 11;   // the newest version read; a file is written with the lowest version that holds it
  var MAX_BYTES = 200 * 1024 * 1024;   // a project file larger than this is refused before it is read
  var INVALID = 'This project file is damaged or incomplete. Nothing was opened. Try another copy, or save the project again from the other browser.';

  function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
  function string(value) { return typeof value === 'string'; }
  // Names like "constructor" or "__proto__" already exist on every object, so they are never accepted as ids.
  function id(value) { return string(value) && value.length > 0 && value.length <= 200 && /^[A-Za-z0-9:_-]+$/.test(value) && !(value in Object.prototype); }
  // A passage memo's id holds its place, and a recording's times can have a decimal point: "pm:f1:10.2:40".
  function memoId(value) { return string(value) && value.length <= 300 && /^pm:[A-Za-z0-9:_.-]+$/.test(value); }
  function integer(value) { return Number.isSafeInteger(value) && value >= 0; }
  function has(record, key) { return Object.prototype.hasOwnProperty.call(record, key); }
  function bad() { return { error: INVALID }; }

  function optionalString(record, key, out) {
    if (!has(record, key)) return true;
    if (!string(record[key])) return false;
    out[key] = record[key];
    return true;
  }

  function projectRecord(p) {
    if (!object(p) || !id(p.id) || !string(p.name) || !p.name || C.cleanName(p.name) !== p.name ||
        !string(p.created) || !string(p.modified)) return null;
    var out = { id: p.id, name: p.name, created: p.created, modified: p.modified };
    if (!optionalString(p, 'memo', out)) return null;
    return out;
  }

  // The link from a transcript to its recording, and the time of every word.
  function timingRecord(t, textLength) {
    if (!object(t) || Object.keys(t).sort().join() !== 'language,marks,model,recordingId' ||
        (t.recordingId !== null && !id(t.recordingId)) || !string(t.model) || !t.model || t.model.length > 40 ||
        !string(t.language) || !t.language || t.language.length > 40 || !S.checkMarks(t.marks, textLength)) return null;
    return { recordingId: t.recordingId, model: t.model, language: t.language, marks: t.marks };
  }

  function fileRecord(f, allowMedia, allowTiming, allowMissing) {
    if (!object(f) || !id(f.id) || !id(f.projectId) || !string(f.name) || !f.name ||
        !integer(f.bytes) || !string(f.added)) return null;
    if (M.isMedia(f)) {
      if (!allowMedia || !integer(f.bytes) || !f.bytes || !string(f.mime) || !M.mimeAllowed(f.mime, f.kind) ||
          M.kind(f.name, f.mime) !== f.kind ||
          typeof f.duration !== 'number' || !isFinite(f.duration) || f.duration <= 0 || f.duration > M.MAX_DURATION) return null;
      if (has(f, 'missing')) {   // version 10: the project was saved without this recording
        if (!allowMissing || f.missing !== true || has(f, 'data') || !string(f.print) || !/^[0-9a-f]{16}$/.test(f.print)) return null;
        return { id: f.id, projectId: f.projectId, name: f.name, bytes: f.bytes, added: f.added, kind: f.kind, mime: f.mime, duration: f.duration, missing: true, print: f.print };
      }
      if (!validBase64(f.data, f.bytes) || M.isPlaylist(root.atob(f.data.slice(0, 256)))) return null;
      return { id: f.id, projectId: f.projectId, name: f.name, bytes: f.bytes, added: f.added,
        kind: f.kind, mime: f.mime, duration: f.duration, data: f.data };
    }
    if (!string(f.text) || !f.text || !integer(f.words)) return null;
    var out = { id: f.id, projectId: f.projectId, name: f.name, text: f.text, words: f.words, bytes: f.bytes, added: f.added };
    if (allowTiming && has(f, 'timing')) {
      out.timing = timingRecord(f.timing, f.text.length);
      if (!out.timing) return null;
    }
    return out;
  }

  function validBase64(data, bytes) {
    if (!string(data) || !data.length || data.length % 4) return false;
    var padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
    for (var i = 0; i < data.length - padding; i++) {
      var c = data.charCodeAt(i);
      if (!((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 43 || c === 47)) return false;
    }
    for (var j = data.length - padding; j < data.length; j++) if (data.charCodeAt(j) !== 61) return false;
    return data.length / 4 * 3 - padding === bytes;
  }

  function codeRecord(c) {
    if (!object(c) || !id(c.id) || !id(c.projectId) || !string(c.name) || !string(c.created)) return null;
    var out = { id: c.id, projectId: c.projectId, name: c.name, created: c.created };
    if (!optionalString(c, 'description', out) || !optionalString(c, 'example', out) || !optionalString(c, 'memo', out)) return null;
    if (has(c, 'parentId')) {
      if (c.parentId !== null && !id(c.parentId)) return null;
      out.parentId = c.parentId;
    }
    return out;
  }

  function codingRecord(c) {
    if (!object(c) || !id(c.id) || !id(c.projectId) || !id(c.fileId) || !id(c.codeId) ||
        typeof c.start !== 'number' || !isFinite(c.start) || c.start < 0 ||
        typeof c.end !== 'number' || !isFinite(c.end) || c.end < 0 || !string(c.text) || !string(c.created)) return null;
    return { id: c.id, projectId: c.projectId, fileId: c.fileId, codeId: c.codeId,
      start: c.start, end: c.end, text: c.text, created: c.created };
  }

  function memoRecord(m) {
    if (!object(m) || !memoId(m.id) || !id(m.projectId) || !id(m.fileId) ||
        typeof m.start !== 'number' || !isFinite(m.start) || m.start < 0 ||
        typeof m.end !== 'number' || !isFinite(m.end) || m.end < 0 ||
        !string(m.text) || !string(m.memo) || !string(m.created) || !string(m.modified)) return null;
    return { id: m.id, projectId: m.projectId, fileId: m.fileId, start: m.start, end: m.end,
      text: m.text, memo: m.memo, created: m.created, modified: m.modified };
  }

  // One request made to an AI. Everything in it is words to show, so only the shape is checked.
  var LOG_WORDS = ['created', 'purpose', 'provider', 'model', 'sentTo', 'system', 'prompt', 'response', 'error'];
  var DECISION_WORDS = ['suggested', 'quote', 'why', 'code', 'passage'];
  // Nothing but '[removed]' or nothing, where the words of a transcript would be. Else words could hide where nobody can clear them.
  function blank(e) {
    return ['file', 'prompt', 'response', 'error', 'suggested', 'quote', 'why', 'code', 'passage'].every(function (k) { return !has(e, k) || e[k] === '' || e[k] === '[removed]'; }) && (!has(e, 'cites') || (Array.isArray(e.cites) && !e.cites.length));
  }
  function citeRecord(c) {
    if (!object(c) || !id(c.fileId) || !string(c.file) || !integer(c.start) || !integer(c.end) || c.end <= c.start || !string(c.text) || !c.text || !string(c.why)) return null;
    return { fileId: c.fileId, file: c.file, start: c.start, end: c.end, text: c.text, why: c.why };
  }
  // Version 8: a request for themes, with the codes and passages that were sent, or what the person decided about one of the themes.
  function codeOf(c) { return object(c) && id(c.id) && string(c.name) && c.name && Array.from(c.name).length <= C.MAX_CODE_NAME && integer(c.n) ? { id: c.id, name: c.name, n: c.n } : null; }
  function themeRecord(e, out) {
    if (e.themes !== true || !Array.isArray(e.codes) || e.codes.length > 10000 || has(e, 'ask') || has(e, 'event')) return null;
    out.themes = true; out.codes = e.codes.map(codeOf);
    if (out.codes.indexOf(null) !== -1) return null;
    if (has(e, 'cleared')) {
      if (!string(e.cleared) || !blank(e)) return null;
      out.cleared = e.cleared;
    }
    if (has(e, 'about')) {
      if (!id(e.about) || ['accepted', 'changed', 'rejected', 'undone'].indexOf(e.decision) === -1 || !integer(e.order) || has(e, 'cites') || !DECISION_WORDS.every(function (k) { return string(e[k]); })) return null;
      out.about = e.about; out.decision = e.decision; out.order = e.order;
      DECISION_WORDS.forEach(function (k) { out[k] = e[k]; });
      if (e.decision === 'accepted' || e.decision === 'changed') {   // what Undo needs
        if (!id(e.theme) || typeof e.made !== 'boolean' || typeof e.filled !== 'boolean' || !e.codes.every(function (c) { return c.from === null || id(c.from); })) return null;
        out.theme = e.theme; out.made = e.made; out.filled = e.filled;
        out.codes.forEach(function (c, i) { c.from = e.codes[i].from; });
      }
      return out;
    }
    if (!Array.isArray(e.cites) || e.cites.length > 200 || (!e.cites.length && !has(e, 'cleared'))) return null;
    out.cites = e.cites.map(citeRecord);
    if (out.cites.indexOf(null) !== -1 || out.cites.some(function (c) { return c.text.length > 2000; }) || (e.cites.length && out.codes.reduce(function (n, c) { return n + c.n; }, 0) !== e.cites.length)) return null;
    return out;
  }
  function logRecord(e) {
    if (!object(e) || !id(e.id) || !id(e.projectId) || (e.place !== 'computer' && e.place !== 'cloud') ||
        ['sent', 'done', 'failed', 'stopped'].indexOf(e.status) === -1 || (e.finished !== null && !string(e.finished)) ||
        !LOG_WORDS.every(function (k) { return string(e[k]); })) return null;
    var out = { id: e.id, projectId: e.projectId, status: e.status, place: e.place, finished: e.finished };
    LOG_WORDS.forEach(function (k) { out[k] = e[k]; });
    if (has(e, 'unlisted')) {   // version 9: the question was taken out of the list of questions
      if (e.unlisted !== true || !has(e, 'ask') || has(e, 'about') || has(e, 'event')) return null;
      out.unlisted = true;
    }
    if (e.event === 'shared' || e.event === 'unshared') {   // version 11: the numbers of the log were sent to the study, or taken back
      if (!integer(e.entries) || e.purpose !== R.PURPOSE[e.event] || !R.isAddress(e.sentTo) || ['fileId', 'file', 'about', 'ask', 'themes', 'cites', 'codes', 'cleared'].some(function (k) { return has(e, k); }) ||
          ['provider', 'model', 'system', 'response', 'error'].some(function (k) { return e[k] !== ''; }) || (e.event === 'shared' ? !R.isBody(e.prompt, R.HIDDEN) : e.prompt !== '')) return null;
      out.event = e.event; out.entries = e.entries;
      return out;
    }
    if (has(e, 'themes')) return has(e, 'fileId') ? null : themeRecord(e, out);
    if (has(e, 'fileId')) {   // version 5: which transcript the words came from
      if (!id(e.fileId) || !string(e.file)) return null;
      out.fileId = e.fileId; out.file = e.file;
      if (has(e, 'event')) {   // version 6: the words of a removed transcript were cleared from the log
        if (e.event !== 'cleared' || !integer(e.entries) || has(e, 'about') || !blank(e)) return null;
        out.event = e.event; out.entries = e.entries;
        return out;
      }
      if (has(e, 'cleared')) {
        if (!string(e.cleared) || !blank(e)) return null;
        out.cleared = e.cleared;
      }
      if (has(e, 'about')) {   // and what the person decided about one suggestion
        if (!id(e.about) || ['accepted', 'changed', 'rejected', 'undone'].indexOf(e.decision) === -1 || !integer(e.order) ||
            !DECISION_WORDS.every(function (k) { return string(e[k]); })) return null;
        out.about = e.about; out.decision = e.decision; out.order = e.order;
        DECISION_WORDS.forEach(function (k) { out[k] = e[k]; });
      } else {
        if ((e.scope !== 'file' && e.scope !== 'passage') || !integer(e.start) || !integer(e.end) || e.end < e.start) return null;
        out.scope = e.scope; out.start = e.start; out.end = e.end;
        if (has(e, 'ask')) {   // version 7: read for a question
          if (!id(e.ask) || !integer(e.part) || !integer(e.parts) || e.part < 1 || e.part > e.parts) return null;
          out.ask = e.ask; out.part = e.part; out.parts = e.parts;
        }
      }
    } else if (has(e, 'ask')) {   // version 7: the written answer to a question
      if (!id(e.ask) || !Array.isArray(e.cites) || !integer(e.used) || e.used > e.cites.length || e.used > 60 || e.cites.length > 10000 || (!e.cites.length && !has(e, 'cleared'))) return null;
      out.ask = e.ask; out.used = e.used; out.cites = e.cites.map(citeRecord);
      if (out.cites.indexOf(null) !== -1) return null;
      if (has(e, 'cleared')) {
        if (!string(e.cleared) || !blank(e)) return null;
        out.cleared = e.cleared;
      }
    }
    return out;
  }

  function normalize(input, allowMedia, allowTiming, allowLog, allowMissing) {
    if (!object(input) || !Array.isArray(input.files) || !Array.isArray(input.codes) ||
        !Array.isArray(input.codings) || !Array.isArray(input.passageMemos)) return bad();
    var project = projectRecord(input.project);
    if (!project) return bad();
    var out = { project: project, files: [], codes: [], codings: [], passageMemos: [] };
    var files = new Map(), codes = new Map(), codingIds = new Set(), memoIds = new Set(), codingPlaces = new Set();
    var i, r;

    for (i = 0; i < input.files.length; i++) {
      r = fileRecord(input.files[i], allowMedia, allowTiming, allowMissing);
      if (!r || r.projectId !== project.id || files.has(r.id)) return bad();
      files.set(r.id, r); out.files.push(r);
    }
    for (i = 0; i < out.files.length; i++) {
      var link = out.files[i].timing && out.files[i].timing.recordingId;
      if (link && !(files.has(link) && M.isMedia(files.get(link)))) return bad();
    }
    for (i = 0; i < input.codes.length; i++) {
      r = codeRecord(input.codes[i]);
      if (!r || r.projectId !== project.id || codes.has(r.id) || C.cleanName(r.name) !== r.name) return bad();
      var checked = C.checkCodeName(r.name, out.codes);
      if (checked.error || checked.name !== r.name) return bad();
      codes.set(r.id, r); out.codes.push(r);
    }
    for (i = 0; i < out.codes.length; i++) {
      r = out.codes[i];
      if (r.parentId != null && (!codes.has(r.parentId) || B.wouldCycle(out.codes, r.id, r.parentId))) return bad();
    }
    for (i = 0; i < input.codings.length; i++) {
      r = codingRecord(input.codings[i]);
      if (!r || r.projectId !== project.id || codingIds.has(r.id) || !files.has(r.fileId) || !codes.has(r.codeId)) return bad();
      var f = files.get(r.fileId);
      var tr = M.isMedia(f) ? M.normalizeRange(r.start, r.end, f.duration) : null;
      if (M.isMedia(f)) {
        if (!tr || tr.start !== r.start || tr.end !== r.end || r.text !== M.rangeLabel(r.start, r.end)) return bad();
      } else if (!Number.isSafeInteger(r.start) || !Number.isSafeInteger(r.end) ||
          r.start >= r.end || r.end > f.text.length || r.text !== f.text.slice(r.start, r.end)) return bad();
      var place = JSON.stringify([r.fileId, r.codeId, r.start, r.end]);
      if (codingPlaces.has(place)) return bad();
      codingPlaces.add(place); codingIds.add(r.id); out.codings.push(r);
    }
    for (i = 0; i < input.passageMemos.length; i++) {
      r = memoRecord(input.passageMemos[i]);
      if (!r || r.projectId !== project.id || memoIds.has(r.id) || !files.has(r.fileId)) return bad();
      var file = files.get(r.fileId);
      var mr = M.isMedia(file) ? M.normalizeRange(r.start, r.end, file.duration) : null;
      if (M.isMedia(file)) {
        if (!mr || mr.start !== r.start || mr.end !== r.end || r.text !== M.rangeLabel(r.start, r.end)) return bad();
      } else if (!Number.isSafeInteger(r.start) || !Number.isSafeInteger(r.end) ||
          r.start >= r.end || r.end > file.text.length || r.text !== file.text.slice(r.start, r.end)) return bad();
      if (r.id !== B.passageKey(r.fileId, r.start, r.end)) return bad();
      memoIds.add(r.id); out.passageMemos.push(r);
    }
    if (allowLog && has(input, 'aiLog')) {   // left out when there is none, as in every older file
      var logIds = new Set(), log = [];
      if (!Array.isArray(input.aiLog)) return bad();
      for (i = 0; i < input.aiLog.length; i++) {
        r = logRecord(input.aiLog[i]);
        if (!r || r.projectId !== project.id || logIds.has(r.id)) return bad();
        logIds.add(r.id); log.push(r);
      }
      // A decision about a theme repeats words of its request, and they are cleared together. So it cannot stand without one that has them.
      var asked = new Map();
      log.forEach(function (e) { if (e.themes && !e.about) asked.set(e.id, e); });
      if (!log.every(function (e) { return e.themes ? !e.about || (asked.has(e.about) && (!asked.get(e.about).cleared || !!e.cleared)) : !asked.has(e.about); })) return bad();
      if (log.length) out.aiLog = log;
    }
    return { data: out };
  }

  function document(d, version, exportedAt) {
    var out = { format: FORMAT, version: version, exportedAt: exportedAt || new Date().toISOString(),
      project: d.project, files: d.files, codes: d.codes, codings: d.codings, passageMemos: d.passageMemos };
    if (version >= 4 && d.aiLog) out.aiLog = d.aiLog;
    return out;
  }

  function logVersion(log) { return log.some(function (e) { return e.event === 'shared' || e.event === 'unshared'; }) ? 11 : log.some(function (e) { return !!e.unlisted; }) ? 9 : log.some(function (e) { return !!e.themes; }) ? 8 : log.some(function (e) { return !!e.ask; }) ? 7 : log.some(function (e) { return !!(e.event || e.cleared); }) ? 6 : log.some(function (e) { return !!e.fileId; }) ? 5 : 4; }
  function timed(data) { return data.files.some(function (f) { return !!f.timing; }); }

  // A transcript whose recording has been deleted is saved without the link: the recording is not in the file.
  function unlinkMissing(snapshot) {
    if (!snapshot || !Array.isArray(snapshot.files)) return snapshot;
    var recordings = new Set(snapshot.files.filter(M.isMedia).map(function (f) { return f.id; }));
    return Object.assign({}, snapshot, { files: snapshot.files.map(function (f) {
      if (!f.timing || f.timing.recordingId === null || recordings.has(f.timing.recordingId)) return f;
      return Object.assign({}, f, { timing: Object.assign({}, f.timing, { recordingId: null }) });
    }) });
  }

  function encode(snapshot, exportedAt) {
    var checked = normalize(unlinkMissing(snapshot), false, true, true);
    if (checked.error) return { error: 'marginQDA could not make a project file because this project has damaged or incomplete information.' };
    return { text: JSON.stringify(document(checked.data, checked.data.aiLog ? logVersion(checked.data.aiLog) : timed(checked.data) ? 3 : 1, exportedAt), null, 2) + '\n' };
  }

  // How many characters the recordings take in a project file (base64: 4 for every 3 bytes), from their sizes alone.
  function recordingChars(files) {
    return files.reduce(function (n, f) { return M.isMedia(f) && !f.missing ? n + Math.ceil(f.bytes / 3) * 4 : n; }, 0);
  }
  function recordingsTooLarge(files) { return recordingChars(files) > MAX_BYTES; }
  function mb(bytes) { return Math.max(1, Math.round(bytes / 1e6)).toLocaleString('en-US') + ' MB'; }
  function recordingBytes(files) { return files.reduce(function (n, f) { return M.isMedia(f) && !f.missing ? n + f.bytes : n; }, 0); }
  function missing(files) { return files.filter(function (f) { return M.isMedia(f) && f.missing; }); }
  // The project without the sound and pictures of its recordings. Their names, lengths, codes, times and memos stay.
  // print says which recording it was, so that only the same one can be put back.
  async function withoutRecordings(snapshot) {
    var files = [];
    for (var i = 0; i < snapshot.files.length; i++) {
      var f = snapshot.files[i];
      if (!M.isMedia(f) || f.missing) { files.push(f); continue; }
      var out = Object.assign({}, f, { missing: true, print: await M.fingerprint(f.blob) });
      delete out.blob; delete out.data;
      files.push(out);
    }
    return Object.assign({}, snapshot, { files: files });
  }

  function tooLargeToSave(files) {
    var media = files.filter(function (f) { return M.isMedia(f) && !f.missing; });
    if (!media.length) return 'This project is too large to save as one file (over 200 MB). Nothing was downloaded. The project is still in this browser.';
    var big = media.reduce(function (a, b) { return b.bytes > a.bytes ? b : a; });
    return 'This project is too large to save as one file. Its recordings add up to ' + mb(recordingBytes(media)) +
      ', and a project file can hold about 150 MB of recordings. Nothing was downloaded. The project is still in this browser. ' +
      'Choose Save without the recordings to keep everything else in a file, and keep your original recordings somewhere safe. The largest one is "' + big.name + '" (' + mb(big.bytes) + ').';
  }

  async function encodeAsync(snapshot, exportedAt) {
    var converted;
    // Check before reading anything: converting a very large recording can use up the memory of the page.
    if (recordingsTooLarge(snapshot.files)) return { error: tooLargeToSave(snapshot.files) };
    try { converted = await M.encodeProject(unlinkMissing(snapshot)); } catch (e) {
      return { error: 'marginQDA could not read a recording to save it. Nothing was downloaded. Try again, or add the recording again.' };
    }
    var checked = normalize(converted, true, true, true, true);
    if (checked.error) return { error: 'marginQDA could not make a project file because this project has damaged or incomplete information.' };
    var media = checked.data.files.some(M.isMedia);
    var text = JSON.stringify(document(checked.data, missing(checked.data.files).length ? Math.max(10, logVersion(checked.data.aiLog || [])) : checked.data.aiLog ? logVersion(checked.data.aiLog) : timed(checked.data) ? 3 : media ? 2 : 1, exportedAt), null, 2) + '\n';
    if (new Blob([text]).size > MAX_BYTES) {
      return { error: tooLargeToSave(snapshot.files) };
    }
    return { text: text };
  }

  function parse(text) {
    var doc;
    try { doc = JSON.parse(text); } catch (e) { return { error: 'This file is not a marginQDA project file, or it is damaged. Nothing was opened. Choose a file made by Save project as a file.' }; }
    if (!object(doc) || doc.format !== FORMAT) return { error: 'This is not a marginQDA project file. Nothing was opened. Choose a file made by Save project as a file.' };
    if (Number.isSafeInteger(doc.version) && doc.version > VERSION) {
      return { error: 'This project file was made by a newer version of marginQDA. Nothing was opened. Open it with the newest marginQDA.' };
    }
    if (!Number.isSafeInteger(doc.version) || doc.version < 1 || (has(doc, 'exportedAt') && !string(doc.exportedAt))) return bad();
    return { doc: doc };
  }

  function decode(text) {
    var parsed = parse(text);
    if (parsed.error) return parsed;
    if (parsed.doc.version !== 1) return bad();
    return normalize(parsed.doc, false);
  }

  async function decodeAsync(text) {
    var parsed = parse(text);
    if (parsed.error) return parsed;
    var checked = normalize(parsed.doc, parsed.doc.version >= 2, parsed.doc.version >= 3, parsed.doc.version >= 4, parsed.doc.version >= 10);
    if (checked.error) return checked;
    if (parsed.doc.version === 1) return checked;
    try { return { data: await M.decodeProject(checked.data) }; } catch (e) { return bad(); }
  }

  function tooLarge(bytes) {
    return bytes > MAX_BYTES ? { error: 'This file is too large to be a marginQDA project file (over 200 MB). Nothing was opened. Choose a file made by Save project as a file.' } : null;
  }

  function downloadName(name, extension) {
    var clean = C.cleanName(name).replace(/: /g, ' - ').replace(/[<>:"/\\|?*\x00-\x1F]/g, '-');
    var short = '', count = 0;
    for (var ch of clean) {
      if (count++ === 80) break;
      short += ch;
    }
    while (short.endsWith('.') || short.endsWith(' ')) short = short.slice(0, -1);
    return (short || 'marginQDA project') + (extension || '.margin.json');
  }

  var api = { FORMAT: FORMAT, VERSION: VERSION, MAX_BYTES: MAX_BYTES, encode: encode, decode: decode,
    encodeAsync: encodeAsync, decodeAsync: decodeAsync, tooLarge: tooLarge,
    recordingsTooLarge: recordingsTooLarge, recordingBytes: recordingBytes, missing: missing, withoutRecordings: withoutRecordings, mb: mb, downloadName: downloadName };
  if (isNode) module.exports = api; else root.MarginProjectFile = api;
})(typeof window !== 'undefined' ? window : globalThis);
