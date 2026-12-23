// SPDX-License-Identifier: AGPL-3.0-only
// Codebook details with no browser parts, so it can be tested in node.
// A code may have a description, an example, a memo and one parent code.
// Older records have none of these fields: a missing field reads as empty, and a missing parent as top level.
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var C = isNode ? require('./coding.js') : root.MarginCoding;

  var MAX = { description: 2000, example: 2000, memo: 20000 };
  var LABEL = { description: 'description', example: 'example', memo: 'memo' };

  // Free text keeps its line breaks. Line endings become \n and spaces at both ends go.
  function cleanText(s) {
    var t = String(s == null ? '' : s).split('\r\n').join('\n').split('\r').join('\n');
    var a = 0, b = t.length;
    while (a < b && C.isSpace(t.charCodeAt(a))) a++;
    while (b > a && C.isSpace(t.charCodeAt(b - 1))) b--;
    return t.slice(a, b);
  }

  // { text } or { error }
  function checkText(field, value) {
    var t = cleanText(value);
    if (t.length > MAX[field]) {
      return { error: 'Please use ' + MAX[field].toLocaleString('en-US') + ' characters or fewer for the ' + LABEL[field] + '. This one has ' + t.length.toLocaleString('en-US') + '.' };
    }
    return { text: t };
  }

  function indexById(codes) {
    var m = Object.create(null);
    codes.forEach(function (c) { m[c.id] = c; });
    return m;
  }

  // Would putting `id` under `parentId` make a loop? True if parentId is id, or sits somewhere below id.
  // Walks up from parentId. A loop already in the data (it should never be there) cannot trap the walk.
  function wouldCycle(codes, id, parentId) {
    if (parentId == null) return false;
    var by = indexById(codes), seen = Object.create(null), at = parentId;
    while (at != null) {
      if (at === id) return true;
      if (seen[at]) return false;
      seen[at] = true;
      at = by[at] ? (by[at].parentId == null ? null : by[at].parentId) : null;
    }
    return false;
  }

  // The codes that may become the parent of `id`: everything except itself and what sits below it.
  function parentChoices(codes, id) {
    return codes.filter(function (c) { return c.id !== id && !wouldCycle(codes, id, c.id); });
  }

  // codes: every code of the project, as stored (the one being changed included).
  // fields: any of { name, description, example, memo, parentId }.
  // Returns { error, field } or { code: the changed copy, before: the old values of the fields that changed, changed: [names] }.
  // `code` is the same object if nothing changed.
  function applyChanges(codes, id, fields) {
    var cur = null;
    codes.forEach(function (c) { if (c.id === id) cur = c; });
    if (!cur) return { error: 'That code could not be found. It may have been removed in another window.', field: null, missing: true };
    var next = Object.assign({}, cur), before = {}, changed = [];
    function set(key, value, old) {
      if (value === old) return;
      before[key] = old; next[key] = value; changed.push(key);
    }
    if ('name' in fields) {
      var others = codes.filter(function (c) { return c.id !== id; });
      var r = C.checkCodeName(fields.name, others);
      if (r.error) return { error: r.error, field: 'name', clash: !!r.clash };
      set('name', r.name, cur.name);
    }
    var keys = ['description', 'example', 'memo'];
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (!(k in fields)) continue;
      var t = checkText(k, fields[k]);
      if (t.error) return { error: t.error, field: k };
      set(k, t.text, cur[k] == null ? '' : cur[k]);
    }
    if ('parentId' in fields) {
      var p = fields.parentId == null || fields.parentId === '' ? null : fields.parentId;
      var by = indexById(codes);
      if (p !== null && !by[p]) return { error: 'The parent code could not be found. It may have been removed in another window.', field: 'parentId', codesChanged: true };
      if (p !== null && p === id) return { error: 'A code cannot sit under itself. Please choose a different parent.', field: 'parentId' };
      if (wouldCycle(codes, id, p)) return { error: 'That code sits under this one already, so it cannot be its parent. Please choose a different parent.', field: 'parentId' };
      set('parentId', p, cur.parentId == null ? null : cur.parentId);
    }
    return { code: changed.length ? next : cur, before: before, changed: changed };
  }

  // The codes as a nested tree. Siblings keep the order they have in `codes`.
  // A code whose parent is missing, or whose parents lead into a loop, shows at top level, so nothing is ever hidden.
  function buildTree(codes) {
    var by = indexById(codes), kids = Object.create(null), roots = [];
    function reachesTop(c) {   // follows parents; false if it never gets to a top-level code
      var seen = Object.create(null), at = c;
      while (at) {
        if (seen[at.id]) return false;
        seen[at.id] = true;
        if (at.parentId == null || !by[at.parentId]) return true;
        at = by[at.parentId];
      }
      return true;
    }
    codes.forEach(function (c) {
      var node = { code: c, children: [] };
      kids[c.id] = node;
    });
    codes.forEach(function (c) {
      var node = kids[c.id];
      if (c.parentId != null && by[c.parentId] && reachesTop(c)) kids[c.parentId].children.push(node);
      else roots.push(node);
    });
    return roots;
  }

  // The tree as a flat list in reading order: [{ code, depth }]
  function flatten(tree) {
    var out = [];
    (function walk(list, depth) {
      list.forEach(function (n) { out.push({ code: n.code, depth: depth }); walk(n.children, depth + 1); });
    })(tree, 0);
    return out;
  }

  function hasDetails(code) {
    return !!(code.description || code.example || code.memo);
  }

  // A passage is a span of one transcript: file + start + end. It has at most one memo, whatever codes it has.
  function passageKey(fileId, start, end) { return 'pm:' + fileId + ':' + start + ':' + end; }

  // Version 5 moves memos from codings to passages. Several memos on one passage (one per code, as version 4 kept them)
  // are joined, oldest first, with a blank line. Returns { memos: [passage memo records], codings: [the codings that carried
  // a memo field, without it] }. Nothing else is touched.
  function migrateCodingMemos(codings, stamp) {
    var groups = Object.create(null), order = [], cleaned = [];
    codings.forEach(function (c) {
      if (!('memo' in c)) return;
      var k = passageKey(c.fileId, c.start, c.end), text = c.memo == null ? '' : String(c.memo);
      if (text !== '') text = cleanText(text);
      if (text) {
        if (!groups[k]) { groups[k] = []; order.push(k); }
        groups[k].push(c);
      }
      var n = Object.assign({}, c);
      delete n.memo;
      cleaned.push(n);
    });
    var memos = order.map(function (k) {
      var list = groups[k].slice().sort(function (a, b) {
        return a.created < b.created ? -1 : a.created > b.created ? 1 : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      });
      var f = list[0];
      return { id: k, projectId: f.projectId, fileId: f.fileId, start: f.start, end: f.end, text: list.map(function (c) { return c.text; }).filter(Boolean)[0] || '',
        memo: list.map(function (c) { return cleanText(c.memo); }).join('\n\n'), created: f.created, modified: stamp || f.created };
    });
    return { memos: memos, codings: cleaned };
  }

  var api = { MAX: MAX, cleanText: cleanText, checkText: checkText, wouldCycle: wouldCycle, parentChoices: parentChoices,
    applyChanges: applyChanges, passageKey: passageKey, migrateCodingMemos: migrateCodingMemos, buildTree: buildTree, flatten: flatten, hasDetails: hasDetails };
  if (isNode) module.exports = api; else root.MarginCodebook = api;
})(typeof window !== 'undefined' ? window : globalThis);
