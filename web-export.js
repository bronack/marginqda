// SPDX-License-Identifier: AGPL-3.0-only
// marginQDA web-page export: one offline, read-only HTML file with no dependencies.
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var P = isNode ? require('./project-file.js') : root.MarginProjectFile;

  function fields(record, names) {
    var out = {};
    names.forEach(function (name) {
      if (Object.prototype.hasOwnProperty.call(record, name)) out[name] = record[name];
    });
    return out;
  }

  // When each line of a linked transcript is said, in milliseconds. marks: four numbers for each word (start, end, from, to).
  function lineTimes(text, marks) {
    var out = [], at = 0, i = 0;
    for (;;) {
      var end = text.indexOf('\n\n', at), stop = end < 0 ? text.length : end;
      while (i < marks.length && marks[i] < at) i += 4;
      out.push(i < marks.length && marks[i] < stop ? marks[i + 2] : null);
      if (end < 0) return out;
      at = end + 2;
    }
  }

  // Only what the page shows. Recordings, the time of each word, sizes, and the times when things were made or coded stay out:
  // the person who gets the file could read those in it without ever seeing them on the page.
  // A code or a memo that points at something that is gone cannot be shown. It is left out and counted, so that the page can say so.
  function portable(snapshot) {
    if (!snapshot || !snapshot.project) throw new Error('No project to export');
    var project = fields(snapshot.project, ['name', 'memo']), lost = 0;
    if (!project.memo) project.memo = '';
    var fileIds = new Set((snapshot.files || []).map(function (f) { return f.id; }));
    var codeIds = new Set((snapshot.codes || []).map(function (c) { return c.id; }));
    function whole(ok) { if (!ok) lost++; return ok; }
    var out = {
      project: project,
      files: (snapshot.files || []).map(function (file) {
        if (file.kind === 'audio' || file.kind === 'video') return fields(file, ['id', 'name', 'kind', 'added']);
        var f = fields(file, ['id', 'name', 'text', 'added']);
        if (file.timing) { f.recordingId = file.timing.recordingId; f.times = lineTimes(file.text, file.timing.marks || []); }
        return f;
      }),
      codes: (snapshot.codes || []).map(function (code) { return fields(code, ['id', 'name', 'description', 'example', 'memo', 'parentId']); }),
      codings: (snapshot.codings || []).filter(function (c) { return whole(fileIds.has(c.fileId) && codeIds.has(c.codeId)); })
        .map(function (c) { return fields(c, ['fileId', 'codeId', 'start', 'end', 'text']); }),
      passageMemos: (snapshot.passageMemos || []).filter(function (m) { return whole(fileIds.has(m.fileId)); })
        .map(function (m) { return fields(m, ['fileId', 'start', 'end', 'text', 'memo']); })
    };
    out.lost = lost;
    return out;
  }

  // JSON in a script element must not be able to close that element. Escaping also keeps line separators valid JS.
  function safeJson(value) {
    return JSON.stringify(value).replace(/&/g, '\\u0026').replace(/</g, '\\u003c')
      .replace(/>/g, '\\u003e').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  }

  function downloadName(name) { return P.downloadName(name, '.html'); }

  var CSS = `
:root { --fg:#111; --bg:#fff; --muted:#333; --accent:#00386b; --line:#111; --focus:#0057b8; --mark:#ffe7a0; color-scheme:light; }
* { box-sizing:border-box; }
html { font-size:125%; }
body { margin:0 auto; max-width:72rem; padding:1rem; background:var(--bg); color:var(--fg); font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; line-height:1.6; }
h1 { font-size:1.8rem; margin:.5rem 0 0; }
h2 { font-size:1.5rem; margin:.5rem 0; overflow-wrap:anywhere; }
h3 { font-size:1.2rem; margin:1.25rem 0 .4rem; }
h4 { font-size:1rem; margin:.5rem 0; overflow-wrap:anywhere; }
p { overflow-wrap:anywhere; }
button { font:inherit; padding:.5rem 1rem; min-height:2.75rem; color:var(--bg); background:var(--accent); border:2px solid var(--line); border-radius:4px; cursor:pointer; }
button.plain { color:var(--fg); background:var(--bg); }
button:disabled { opacity:.55; cursor:default; }
:focus-visible { outline:4px solid var(--focus); outline-offset:3px; }
.skip { position:absolute; left:-999px; }
.skip:focus { left:1rem; top:1rem; padding:.5rem; background:var(--bg); color:var(--fg); z-index:2; }
main:focus { outline:none; }
nav, .row, .sizer { display:flex; gap:.5rem; flex-wrap:wrap; align-items:center; }
nav { padding:.75rem 0; border-top:2px solid var(--line); border-bottom:2px solid var(--line); }
nav button[aria-current=page] { color:var(--bg); background:var(--fg); }
.sizer { margin:.75rem 0; }
.hint, .meta { color:var(--muted); }
.meta { display:block; margin:.2rem 0 .5rem; }
h1, h3, .meta, .hint, li { overflow-wrap:anywhere; }
.time { color:var(--muted); font-size:.85em; margin-right:.6rem; }
button.passage.chosen { outline:4px solid var(--focus); outline-offset:2px; }
.preserve { white-space:pre-wrap; overflow-wrap:anywhere; }
ul { list-style:none; padding:0; }
li { border:2px solid var(--line); border-radius:4px; padding:.75rem; margin:.75rem 0; }
.codes li { padding:.4rem .6rem; margin:.4rem 0; }
.codes .codeline { display:flex; gap:.75rem; flex-wrap:wrap; align-items:center; justify-content:space-between; }
.codes ul { margin-left:1rem; }
.count { white-space:nowrap; color:var(--muted); }
blockquote { margin:.5rem 0; padding:.4rem .8rem; border-left:6px solid var(--line); white-space:pre-wrap; overflow-wrap:anywhere; }
dl { display:grid; grid-template-columns:minmax(7rem,auto) 1fr; gap:.35rem .75rem; }
dt { font-weight:bold; }
dd { margin:0; white-space:pre-wrap; overflow-wrap:anywhere; }
.transcript { max-width:68ch; font-size:1.15rem; line-height:1.75; }
.transcript p { margin:0 0 1.1em; white-space:pre-wrap; overflow-wrap:anywhere; }
button.passage { display:inline; appearance:none; -webkit-appearance:none; min-height:0; padding:0; border:0; border-radius:0; color:var(--fg); background:var(--mark); font:inherit; line-height:inherit; text-align:left; white-space:pre-wrap; text-decoration:underline; text-decoration-thickness:2px; text-underline-offset:4px; }
button.passage.memo-only { background:transparent; text-decoration-style:dotted; outline:2px dotted var(--line); outline-offset:1px; }
button.passage:hover { outline:2px solid var(--line); }
.panel { white-space:normal; border:3px solid var(--line); border-radius:4px; padding:.75rem; margin:1rem 0; }
.note { border:2px solid var(--line); border-radius:4px; padding:.75rem; }
[hidden] { display:none !important; }
@media (max-width:32rem) { body { padding:.65rem; } dl { display:block; } dd { margin-bottom:.65rem; } }
`;

  var SCRIPT = `
(function () {
  'use strict';
  var data = JSON.parse(document.getElementById('margin-export-data').textContent);
  var view = document.getElementById('view');
  var files = new Map(data.files.map(function (f) { return [f.id, f]; }));
  var codes = new Map(data.codes.map(function (c) { return [c.id, c]; }));
  var codeCounts = new Map();
  data.codings.forEach(function (coding) { codeCounts.set(coding.codeId, (codeCounts.get(coding.codeId) || 0) + 1); });
  var navButtons = Array.from(document.querySelectorAll('nav button'));
  var sizes = [100, 112.5, 125, 140, 160, 180, 200];
  var sizeIndex = 2;

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }
  function button(text, action, plain, label) {
    var b = el('button', { type:'button', 'class':plain ? 'plain' : '' }, text);
    if (label) b.setAttribute('aria-label', label);
    b.addEventListener('click', action);
    return b;
  }
  function plural(n, one, many) { return n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many); }
  var hasMedia = data.files.some(isMedia);
  function passages(n, kind) {
    var k = kind ? kind + ' ' : '';
    return plural(n, k + 'passage' + (hasMedia ? ' or stretch of time' : ''), k + 'passages' + (hasMedia ? ' or stretches of time' : ''));
  }
  function isMedia(file) { return file && (file.kind === 'audio' || file.kind === 'video'); }
  function byName(a, b) {
    var an = a.name.toLocaleLowerCase(), bn = b.name.toLocaleLowerCase();
    return an < bn ? -1 : an > bn ? 1 : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  }
  function dateText(iso) {
    var date = new Date(iso);
    return isNaN(date) ? '' : date.toLocaleDateString(undefined, { year:'numeric', month:'long', day:'numeric' });
  }
  function memoText(text) { return el('p', { 'class':'preserve' }, text); }
  function keyFor(record) { return JSON.stringify([record.fileId, record.start, record.end]); }

  var groupMap = new Map();
  function groupFor(record) {
    var key = keyFor(record), group = groupMap.get(key);
    if (!group) {
      var file = files.get(record.fileId);
      group = { id:'g' + groupMap.size, fileId:record.fileId, start:record.start, end:record.end,
        text:isMedia(file) ? record.text : file.text.slice(record.start, record.end), codeIds:[], memo:null };
      groupMap.set(key, group);
    }
    return group;
  }
  data.codings.forEach(function (coding) {
    var group = groupFor(coding);
    if (group.codeIds.indexOf(coding.codeId) < 0) group.codeIds.push(coding.codeId);
  });
  data.passageMemos.forEach(function (memo) {
    if (memo.memo) groupFor(memo).memo = memo;
  });
  var groups = Array.from(groupMap.values());
  var groupsById = new Map(groups.map(function (group) { return [group.id, group]; }));
  groups.forEach(function (group) {
    group.codeIds.sort(function (a, b) { return byName(codes.get(a), codes.get(b)); });
  });
  function byPlace(a, b) {
    var af = files.get(a.fileId), bf = files.get(b.fileId);
    var order = byName(af, bf);
    return order || a.start - b.start || a.end - b.end || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  }
  function groupsForCode(codeId) { return groups.filter(function (g) { return g.codeIds.indexOf(codeId) >= 0; }).sort(byPlace); }
  function groupsForFile(fileId) { return groups.filter(function (g) { return g.fileId === fileId; }).sort(byPlace); }
  function codeMemos() { return data.codes.filter(function (c) { return !!c.memo; }).sort(byName); }
  function passageMemos() { return groups.filter(function (g) { return !!g.memo; }).sort(byPlace); }
  function memoCount() { return (data.project.memo ? 1 : 0) + codeMemos().length + passageMemos().length; }

  function currentNav(name) {
    navButtons.forEach(function (b) {
      if (b.getAttribute('data-view') === name) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
  }
  function start(title, nav) {
    currentNav(nav);
    view.textContent = '';
    var heading = el('h2', { id:'view-heading', tabindex:'-1' }, title);
    view.appendChild(heading);
    return heading;
  }
  function focusHeading() { document.getElementById('view-heading').focus(); }
  // The transcript passage the reader came from, so that one button goes back to it.
  var cameFrom = null;
  function placeBack() {
    if (!cameFrom) return;
    var from = cameFrom;
    view.appendChild(back('Back to your place in ' + files.get(from.fileId).name, function () { showFile(from.fileId, from.groupId, null, from.at); }));
  }
  function back(text, action) { return button(text, action, true); }
  function addSectionHeading(text) { view.appendChild(el('h3', {}, text)); }

  function showOverview(moveFocus) {
    start('Project overview', 'overview');
    view.appendChild(el('p', {}, 'Choose Codes to see each code and everything tagged with it. Choose Transcripts and recordings to read. Choose Memos to read the researcher\\'s notes.'));
    var exported = dateText(data.exportedAt);
    if (exported) view.appendChild(el('p', { 'class':'hint' }, 'Exported ' + exported + '.'));
    addSectionHeading('Project memo');
    view.appendChild(data.project.memo ? memoText(data.project.memo) : el('p', { 'class':'hint' }, 'There is no project memo.'));
    addSectionHeading('In this file');
    var transcripts = data.files.filter(function (f) { return !isMedia(f); }).length;
    var recordings = data.files.length - transcripts;
    var distinctCoded = groups.filter(function (g) { return g.codeIds.length > 0; }).length;
    view.appendChild(el('p', {}, plural(transcripts, 'transcript', 'transcripts') + ', ' + plural(recordings, 'recording', 'recordings') + ', ' +
      plural(data.codes.length, 'code', 'codes') + ', ' + passages(distinctCoded, 'coded') + ', and ' + plural(memoCount(), 'memo', 'memos') + '.'));
    if (recordings) view.appendChild(el('p', { 'class':'note' }, 'Audio and video recordings are not included. Their names, coded times and memos are included.'));
    if (data.lost) view.appendChild(el('p', { 'class':'note' }, plural(data.lost, 'code or memo points', 'codes or memos point') + ' at something that is no longer in the project, so ' + (data.lost === 1 ? 'it is' : 'they are') + ' not shown.'));
    if (moveFocus) focusHeading();
  }

  function showCodes(focusCode) {
    start('Codes', 'codes');
    view.appendChild(el('p', { 'class':'hint' }, 'Choose a code to see its description, example, memo, and everything tagged with it.'));
    if (!data.codes.length) {
      view.appendChild(el('p', {}, 'There are no codes in this project.'));
      focusHeading();
      return;
    }
    var list = el('ul', { 'class':'codes', 'aria-label':'Codebook' });
    var placed = new Set();
    var codeButtons = new Map();
    function addCode(code, into) {
      if (placed.has(code.id)) return;
      placed.add(code.id);
      var item = el('li', {});
      var line = el('div', { 'class':'codeline' });
      var open = button(code.name, function () { showCode(code.id); }, true, 'View code ' + code.name);
      codeButtons.set(code.id, open);
      line.appendChild(open);
      var count = codeCounts.get(code.id) || 0;
      line.appendChild(el('span', { 'class':'count' }, passages(count)));
      item.appendChild(line);
      var children = data.codes.filter(function (c) { return c.parentId === code.id && !placed.has(c.id); }).sort(byName);
      if (children.length) {
        var nested = el('ul', { 'class':'codes', 'aria-label':'Codes under ' + code.name });
        children.forEach(function (child) { addCode(child, nested); });
        item.appendChild(nested);
      }
      into.appendChild(item);
    }
    data.codes.slice().sort(byName).filter(function (c) { return !c.parentId || !codes.has(c.parentId); }).forEach(function (c) { addCode(c, list); });
    data.codes.slice().sort(byName).forEach(function (c) { addCode(c, list); });
    view.appendChild(list);
    focusHeading();
    if (focusCode && codeButtons.has(focusCode)) codeButtons.get(focusCode).focus();
  }

  function codeDetails(code) {
    var details = el('dl', {});
    function row(label, value) {
      if (!value) return;
      details.appendChild(el('dt', {}, label));
      details.appendChild(el('dd', {}, value));
    }
    row('Description', code.description);
    row('Example', code.example);
    if (code.parentId && codes.has(code.parentId)) row('Parent code', codes.get(code.parentId).name);
    if (!details.children.length) return el('p', { 'class':'hint' }, 'This code has no description, example or parent code.');
    return details;
  }

  function groupCard(group, options) {
    options = options || {};
    var file = files.get(group.fileId);
    var item = el(options.listItem ? 'li' : 'div', { 'data-group':group.id });
    item.appendChild(el('blockquote', {}, group.text));
    item.appendChild(el('span', { 'class':'meta' }, (isMedia(file) ? 'Recording: ' : 'Transcript: ') + file.name));
    if (group.codeIds.length && options.showCodes !== false) {
      var line = el('div', { 'class':'row' });
      line.appendChild(el('span', {}, group.codeIds.length === 1 ? 'Code:' : 'Codes:'));
      group.codeIds.forEach(function (id) {
        var code = codes.get(id);
        line.appendChild(button(code.name, function () { showCode(id, options.from); }, true, 'View code ' + code.name));
      });
      item.appendChild(line);
    }
    if (group.memo) {
      item.appendChild(el('h4', {}, 'Passage memo'));
      item.appendChild(memoText(group.memo.memo));
    }
    if (options.showSource) {
      item.appendChild(button(isMedia(file) ? 'See coded stretches in this recording' : 'Show in transcript', function () {
        showFile(file.id, group.id, options.back);
      }, true));
    }
    return item;
  }

  function showCode(codeId, from) {
    cameFrom = from || null;
    var code = codes.get(codeId);
    start('Code: ' + code.name, 'codes');
    placeBack();
    view.appendChild(back('Back to all codes', function () { showCodes(codeId); }));
    addSectionHeading('About this code');
    view.appendChild(codeDetails(code));
    if (code.memo) {
      addSectionHeading('Code memo');
      view.appendChild(memoText(code.memo));
    }
    var matches = groupsForCode(codeId);
    addSectionHeading(passages(matches.length, 'tagged'));
    if (!matches.length) view.appendChild(el('p', {}, 'Nothing has this code.'));
    else {
      var list = el('ul', {});
      matches.forEach(function (group) {
        var card = groupCard(group, { listItem:true, showSource:true, showCodes:false, back:{ text:'Back to the code ' + code.name, go:function () { showCode(codeId, from); } } });
        var others = group.codeIds.filter(function (id) { return id !== codeId; });
        if (others.length) {
          var names = others.map(function (id) { return codes.get(id).name; }).join(', ');
          card.insertBefore(el('p', { 'class':'hint' }, 'Also coded as: ' + names + '.'), card.children[2]);
        }
        list.appendChild(card);
      });
      view.appendChild(list);
    }
    focusHeading();
  }

  function showFiles() {
    start('Transcripts and recordings', 'files');
    view.appendChild(el('p', { 'class':'hint' }, 'Read a transcript with its marked passages, or see the coded times and memos for a recording.'));
    if (!data.files.length) view.appendChild(el('p', {}, 'There are no transcripts or recordings in this project.'));
    else {
      var list = el('ul', {});
      data.files.slice().sort(byName).forEach(function (file) {
        var item = el('li', {});
        item.appendChild(el('h3', {}, file.name));
        var added = dateText(file.added);
        item.appendChild(el('p', { 'class':'meta' }, (isMedia(file) ? (file.kind === 'video' ? 'Video recording' : 'Audio recording') : 'Transcript') + (added ? ', added ' + added : '')));
        if (!isMedia(file) && file.recordingId && files.has(file.recordingId)) {
          item.appendChild(el('p', { 'class':'hint' }, 'Transcript of ' + files.get(file.recordingId).name));
        }
        var matches = groupsForFile(file.id);
        var coded = matches.filter(function (g) { return g.codeIds.length; }).length;
        var memos = matches.filter(function (g) { return !!g.memo; }).length;
        item.appendChild(el('p', {}, passages(coded, 'coded') + ', ' + plural(memos, 'passage memo', 'passage memos') + '.'));
        item.appendChild(button(isMedia(file) ? 'See coded stretches' : 'Read transcript', function () { showFile(file.id); }, false,
          (isMedia(file) ? 'See coded stretches in ' : 'Read transcript ') + file.name));
        list.appendChild(item);
      });
      view.appendChild(list);
    }
    focusHeading();
  }

  function clock(ms) {
    var t = Math.floor(ms / 1000), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function paragraphs(text) {
    var out = [], i = 0;
    for (;;) {
      var end = text.indexOf('\\n\\n', i);
      if (end < 0) { out.push({ start:i, end:text.length }); break; }
      out.push({ start:i, end:end });
      i = end + 2;
    }
    return out;
  }
  function paragraphAt(paras, offset) {
    var low = 0, high = paras.length - 1;
    while (low < high) {
      var middle = (low + high + 1) >> 1;
      if (paras[middle].start <= offset) low = middle; else high = middle - 1;
    }
    return low;
  }
  function segmentize(start, end, items) {
    if (start >= end) return [];
    var points = [start, end], clipped = [];
    items.forEach(function (item, index) {
      var a = Math.max(start, item.start), b = Math.min(end, item.end);
      if (a < b) { clipped.push({ id:item.id, start:a, end:b, index:index }); points.push(a, b); }
    });
    if (!clipped.length) return [{ start:start, end:end, ids:[] }];
    points.sort(function (a, b) { return a - b; });
    clipped.sort(function (a, b) { return a.start - b.start || a.index - b.index; });
    var out = [], active = [], next = 0;
    for (var i = 0; i < points.length - 1; i++) {
      var a = points[i], b = points[i + 1];
      if (a === b) continue;
      var added = false;
      while (next < clipped.length && clipped[next].start <= a) { active.push(clipped[next++]); added = true; }
      active = active.filter(function (item) { return item.end > a; });
      if (added) active.sort(function (x, y) { return x.index - y.index; });
      out.push({ start:a, end:b, ids:active.map(function (item) { return item.id; }) });
    }
    return out;
  }

  // at: which piece of the passage was chosen, when it runs over several lines.
  function showFile(fileId, selectedGroup, cameBy, at) {
    var file = files.get(fileId);
    start(file.name, 'files');
    if (cameBy) view.appendChild(back(cameBy.text, cameBy.go));
    view.appendChild(back('Back to transcripts and recordings', showFiles));
    var added = dateText(file.added);
    view.appendChild(el('p', { 'class':'hint' }, (isMedia(file) ? (file.kind === 'video' ? 'Video recording' : 'Audio recording') : 'Transcript') + (added ? ', added ' + added : '') + '.'));
    var matches = groupsForFile(fileId);
    if (isMedia(file)) {
      data.files.filter(function (f) { return f.recordingId === fileId; }).sort(byName).forEach(function (f) {
        view.appendChild(button('Read its transcript', function () { showFile(f.id); }, true, 'Read its transcript: ' + f.name));
      });
      view.appendChild(el('p', { 'class':'note' }, 'The recording itself is not included in this web page. Its coded times and memos are below.'));
      addSectionHeading('Coded stretches and memos');
      if (!matches.length) view.appendChild(el('p', {}, 'This recording has no coded stretches or passage memos.'));
      else {
        var mediaList = el('ul', {});
        matches.forEach(function (group) { mediaList.appendChild(groupCard(group, { listItem:true })); });
        view.appendChild(mediaList);
      }
      focusHeading();
      return;
    }

    if (file.recordingId && files.has(file.recordingId)) {
      view.appendChild(el('p', {}, 'This is the transcript of ' + files.get(file.recordingId).name + '. The time before a line is its place in the recording.'));
    }
    view.appendChild(el('p', { id:'mark-help', 'class':'hint' }, 'Shaded and underlined text has codes. A dotted outline means a memo without a code. Choose marked text to see its codes and memo.'));
    var article = el('article', { 'class':'transcript', 'aria-label':'Transcript text', 'aria-describedby':'mark-help' });
    var paras = paragraphs(file.text), buckets = new Array(paras.length);
    matches.forEach(function (group) {
      var first = paragraphAt(paras, group.start), last = paragraphAt(paras, Math.max(group.start, group.end - 1));
      for (var i = first; i <= last; i++) (buckets[i] || (buckets[i] = [])).push(group);
    });
    var firstMarks = new Map(), marksOf = new Map();
    paras.forEach(function (para, index) {
      var p = el('p', {});
      if (file.times && file.times[index] !== null) p.appendChild(el('span', { 'class':'time' }, clock(file.times[index])));
      segmentize(para.start, para.end, buckets[index] || []).forEach(function (segment) {
        var text = file.text.slice(segment.start, segment.end);
        if (!segment.ids.length) { p.appendChild(el('span', {}, text)); return; }
        var ids = segment.ids.slice();
        var withCodes = ids.some(function (id) { return groupsById.get(id).codeIds.length > 0; });
        var mark = button(text, function () { showPassageDetails(ids, mark); }, false);
        mark.setAttribute('class', 'passage' + (withCodes ? '' : ' memo-only'));
        ids.forEach(function (id) {
          if (!firstMarks.has(id)) { firstMarks.set(id, mark); marksOf.set(id, []); }
          marksOf.get(id).push(mark);
        });
        p.appendChild(mark);
      });
      article.appendChild(p);
    });
    view.appendChild(article);
    var detail = el('section', { 'class':'panel', 'aria-labelledby':'passage-heading', tabindex:'-1', hidden:'' });

    // Outline the chosen passage, so that the words and the box about them are seen to belong together.
    function choose(ids) {
      article.querySelectorAll('.chosen').forEach(function (m) { m.classList.remove('chosen'); });
      ids.forEach(function (id) { marksOf.get(id).forEach(function (m) { m.classList.add('chosen'); }); });
    }
    // Puts the box right under the chosen words. A transcript with no empty lines is one very tall paragraph,
    // so there the box goes in at the end of the chosen line and not under the whole transcript.
    function takeOut() {
      var home = detail.parentNode;
      detail.remove();
      if (home) home.normalize();
    }
    function putUnder(mark) {
      takeOut();
      var p = mark.closest('p');
      if (p.offsetHeight < window.innerHeight / 2) { p.after(detail); return; }
      var node = mark;
      while (node.nextSibling) {
        node = node.nextSibling;
        var cut = node.className === 'time' ? -1 : node.textContent.indexOf('\\n');
        if (cut < 0) continue;
        if (node.localName === 'button') { node.before(detail); return; }   // never cut a marked passage in two
        var words = node.firstChild, rest = el('span', {}, words.data.slice(cut + 1));
        node.after(detail, rest);
        words.data = words.data.slice(0, cut + 1);
        return;
      }
      p.after(detail);
    }
    function closeDetails(returnTo) {
      detail.hidden = true;
      detail.textContent = '';
      detail.onkeydown = null;
      takeOut();
      choose([]);
      if (returnTo) returnTo.focus();
    }
    function showPassageDetails(ids, returnTo) {
      detail.textContent = '';
      detail.hidden = false;
      putUnder(returnTo);
      choose(ids);
      var heading = el('h3', { id:'passage-heading', tabindex:'-1' }, ids.length === 1 ? 'This passage' : 'Passages at this place');
      detail.appendChild(heading);
      ids.forEach(function (id) { detail.appendChild(groupCard(groupsById.get(id), { showCodes:true, from:{ fileId:fileId, groupId:id, at:marksOf.get(id).indexOf(returnTo) } })); });
      var close = back('Close passage details', function () { closeDetails(returnTo); });
      detail.appendChild(close);
      detail.onkeydown = function (event) {
        if (event.key === 'Escape') { event.preventDefault(); closeDetails(returnTo); }
      };
      heading.focus({ preventScroll:true });
      detail.scrollIntoView({ block:'nearest' });
      // Both should be in view. When the box is too tall for that, the words are at the top and the box starts under them.
      var words = returnTo.getBoundingClientRect(), room = window.innerHeight;
      if (words.top < 0 && heading.getBoundingClientRect().top - words.top < room - 80) returnTo.scrollIntoView({ block:'start' });
    }
    if (selectedGroup && firstMarks.has(selectedGroup)) showPassageDetails([selectedGroup], marksOf.get(selectedGroup)[at] || firstMarks.get(selectedGroup));
    else focusHeading();
  }

  function showMemos() {
    start('Memos', 'memos');
    view.appendChild(el('p', { 'class':'hint' }, 'Read the project memo, code memos, and memos on passages' + (hasMedia ? ' and stretches of time.' : '.')));
    addSectionHeading('Project memo');
    view.appendChild(data.project.memo ? memoText(data.project.memo) : el('p', {}, 'There is no project memo.'));
    addSectionHeading('Code memos');
    var codeList = codeMemos();
    if (!codeList.length) view.appendChild(el('p', {}, 'There are no code memos.'));
    else {
      var codesUl = el('ul', {});
      codeList.forEach(function (code) {
        var item = el('li', {});
        item.appendChild(el('h4', {}, code.name));
        item.appendChild(memoText(code.memo));
        item.appendChild(button('View this code', function () { showCode(code.id); }, true, 'View this code: ' + code.name));
        codesUl.appendChild(item);
      });
      view.appendChild(codesUl);
    }
    addSectionHeading('Passage memos');
    var passages = passageMemos();
    if (!passages.length) view.appendChild(el('p', {}, 'There are no passage memos.'));
    else {
      var list = el('ul', {});
      passages.forEach(function (group) { list.appendChild(groupCard(group, { listItem:true, showSource:true, back:{ text:'Back to memos', go:showMemos } })); });
      view.appendChild(list);
    }
    focusHeading();
  }

  document.getElementById('project-name').textContent = data.project.name;
  document.getElementById('nav-overview').addEventListener('click', function () { showOverview(true); });
  document.getElementById('nav-codes').addEventListener('click', function () { showCodes(); });
  document.getElementById('nav-files').addEventListener('click', showFiles);
  document.getElementById('nav-memos').addEventListener('click', showMemos);
  document.getElementById('nav-codes').textContent = 'Codes (' + data.codes.length.toLocaleString('en-US') + ')';
  document.getElementById('nav-files').textContent = 'Transcripts and recordings (' + data.files.length.toLocaleString('en-US') + ')';
  document.getElementById('nav-memos').textContent = 'Memos (' + memoCount().toLocaleString('en-US') + ')';

  function setSize() {
    document.documentElement.style.fontSize = sizes[sizeIndex] + '%';
    document.getElementById('size-label').textContent = 'Text size: ' + sizes[sizeIndex] + '%';
    document.getElementById('smaller').disabled = sizeIndex === 0;
    document.getElementById('larger').disabled = sizeIndex === sizes.length - 1;
  }
  document.getElementById('smaller').addEventListener('click', function () { if (sizeIndex > 0) { sizeIndex--; setSize(); } if (this.disabled) document.getElementById('larger').focus(); });
  document.getElementById('larger').addEventListener('click', function () { if (sizeIndex < sizes.length - 1) { sizeIndex++; setSize(); } if (this.disabled) document.getElementById('smaller').focus(); });
  setSize();
  showOverview(false);
})();
`;

  // Only this exact script may run in the page. A unit test works the number out again.
  var SCRIPT_HASH = 'Tbf1ph43T98bdOfZzIF2KXI91pkVhCLLfxv6j2IpT7I=';

  function createHtml(snapshot, exportedAt) {
    var model = portable(snapshot);
    model.exportedAt = exportedAt || new Date().toISOString();
    return '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n' +
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'sha256-' + SCRIPT_HASH + '\'; style-src \'unsafe-inline\'; connect-src \'none\'; object-src \'none\'; base-uri \'none\'; form-action \'none\'; frame-src \'none\'; worker-src \'none\'">\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>marginQDA project</title>\n<style>' + CSS + '</style>\n</head>\n<body>\n' +
      '<a class="skip" href="#main">Skip to main content</a>\n<header><h1 id="project-name">marginQDA project</h1>' +
      '<p>This is a read-only copy of a research project, made with marginQDA. Nothing you do here changes the project. It works without internet.</p>' +
      '<div class="sizer" role="group" aria-label="Text size"><button type="button" id="smaller" class="plain">Smaller text</button>' +
      '<button type="button" id="larger" class="plain">Larger text</button><span id="size-label" role="status" aria-live="polite"></span></div></header>\n' +
      '<nav aria-label="Explore this project"><button type="button" id="nav-overview" class="plain" data-view="overview">Project overview</button>' +
      '<button type="button" id="nav-codes" class="plain" data-view="codes">Codes</button>' +
      '<button type="button" id="nav-files" class="plain" data-view="files">Transcripts and recordings</button>' +
      '<button type="button" id="nav-memos" class="plain" data-view="memos">Memos</button></nav>\n' +
      '<main id="main" tabindex="-1"><div id="view"></div></main>\n' +
      '<noscript><p>This page needs JavaScript to show the project. Turn on JavaScript for this file. No internet connection is needed.</p></noscript>\n' +
      '<script id="margin-export-data" type="application/json">' + safeJson(model) + '</script>\n' +
      '<script>' + SCRIPT + '</script>\n</body>\n</html>\n';
  }

  var api = { createHtml:createHtml, downloadName:downloadName };
  if (isNode) module.exports = api; else root.MarginWebExport = api;
})(typeof window !== 'undefined' ? window : globalThis);
