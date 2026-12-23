// SPDX-License-Identifier: AGPL-3.0-only
// Fix a word everywhere: finding every place where a word was spelled wrong, and changing them in one go. No browser parts here.
// Codes, memos and the times of the words stay on the same words: every place in the old text has one place in the new text.
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var C = isNode ? require('./coding.js') : root.MarginCoding;
  var S = isNode ? require('./speech.js') : root.MarginSpeech;
  var MAX_WORDS = 30, MAX_LENGTH = 100, AROUND = 60;
  var UNSPACED = '\\u0E00-\\u0EFF\\u1000-\\u109F\\u3000-\\u30FF\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF\\uFF00-\\uFFEF';   // no spaces between words, so any place is the edge of one
  var PART = new RegExp('^(?![' + UNSPACED + '])[\\p{L}\\p{N}\\p{M}]', 'u'), UPPER = /^\p{Lu}/u, LOWER = /^\p{Ll}/u, REAL = /[\p{L}\p{N}]/u;

  function clean(s) { return String(s == null ? '' : s).split(/\s+/).filter(Boolean).join(' '); }
  // The spellings typed, one on each line: { words, error }.
  function spellings(typed) {
    var seen = new Set(), out = [];
    String(typed == null ? '' : typed).split(/[\r\n\u2028\u2029]+/).map(clean).forEach(function (w) { var k = w.toLowerCase(); if (w && !seen.has(k)) { seen.add(k); out.push(w); } });
    if (!out.length) return { error: 'Type at least one word to find.' };
    if (out.length > MAX_WORDS) return { error: 'That is too many at once. Type up to ' + MAX_WORDS + ' spellings.' };
    var bad = out.find(function (w) { return Array.from(w).length > MAX_LENGTH; });
    if (bad) return { error: 'One of the lines is too long. Type one word or name on each line.' };
    bad = out.find(function (w) { return !REAL.test(w); });
    if (bad) return { error: '"' + bad + '" has no letters or numbers, so marginQDA cannot look for it.' };
    return { words: out };
  }
  function correct(typed) {
    var w = clean(typed);
    if (!w || !REAL.test(w)) return { error: 'Type the correct spelling.' };
    if (Array.from(w).length > MAX_LENGTH) return { error: 'The correct spelling is too long. Keep it under ' + MAX_LENGTH + ' letters.' };
    return { word: w };
  }

  function pointAt(s, i) { return String.fromCodePoint(s.codePointAt(i)); }
  function pointBefore(s, i) { var c = s.charCodeAt(i - 1); return i > 1 && c >= 0xDC00 && c <= 0xDFFF ? s.slice(i - 2, i) : s.charAt(i - 1); }

  function edge(s, i) { return i <= 0 || i >= s.length || !(PART.test(pointAt(s, i)) && PART.test(pointBefore(s, i))); }   // not in the middle of a word

  // Gives a function that finds whole words in a text: [{ start, end, was, now, word: which spelling }], in reading order. Capitals do not matter, but a
  // place that already reads `now` is left out. A word that begins a sentence keeps its capital.
  // The pattern is only a list of fixed words, so the work grows evenly with the text.
  function finder(words, now) {
    var by = new Map();
    words.forEach(function (w, i) { [w, w.normalize('NFC'), w.normalize('NFD')].forEach(function (v) { if (!by.has(v)) by.set(v, i); }); });
    var list = Array.from(by.keys()).sort(function (a, b) { return b.length - a.length; });
    var pattern = '(?:' + list.map(function (v) {
      return '(' + v.replace(/[\\^$.*+?()[\]{}|\/]/g, '\\$&').replace(/ /g, '[ \\t\\u00a0]+').replace(/['’ʼ]/g, "['’ʼ]") + ')' + (PART.test(pointBefore(v, v.length)) ? '(?!(?![' + UNSPACED + '])[\\p{L}\\p{N}\\p{M}])' : '');
    }).join('|') + ')';
    // The correct spelling can hold the wrong one ("Manuel", "San Manuel"): where it already reads right, nothing is to be done.
    var right = now.toLowerCase();
    function reads(text, at, was) {
      if (was.length >= now.length) return false;
      for (var o = right.indexOf(was.toLowerCase()); o >= 0; o = right.indexOf(was.toLowerCase(), o + 1)) if (at >= o && text.slice(at - o, at - o + now.length).toLowerCase() === right && edge(text, at - o) && edge(text, at - o + now.length)) return true;
      return false;
    }
    return function (text) {
      var re = new RegExp(pattern, 'giu'), out = [], m;
      while ((m = re.exec(text))) {
        var at = m.index, was = m[0];
        if (at && PART.test(pointAt(text, at)) && PART.test(pointBefore(text, at))) { re.lastIndex = at + pointAt(text, at).length; continue; }   // inside a longer word
        var i = by.get(list[m.slice(1).findIndex(function (g) { return g !== undefined; })]), to = now;
        if (LOWER.test(now) && UPPER.test(was) && !UPPER.test(words[i])) { var first = pointAt(now, 0); to = first.toUpperCase() + now.slice(first.length); }
        if (to !== was && !reads(text, at, was)) out.push({ start: at, end: at + was.length, was: was, now: to, word: i });
      }
      return out;
    };
  }

  // The words around a match, from its own line: { before, after }.
  function around(text, m) {
    // Looks no further than AROUND: a transcript can be one very long line.
    var a = Math.max(0, m.start - AROUND), b = Math.min(text.length, m.end + AROUND), z = text.slice(m.end, b).indexOf('\n');
    a += text.slice(a, m.start).lastIndexOf('\n') + 1;
    if (z >= 0) b = m.end + z;
    var before = text.slice(a, m.start), after = text.slice(m.end, b), i;
    if (a > 0 && text.charAt(a - 1) !== '\n') { i = before.indexOf(' '); before = '…' + (i < 0 ? '' : before.slice(i + 1)); }
    if (b < text.length && text.charAt(b) !== '\n') { i = after.lastIndexOf(' '); after = (i < 0 ? '' : after.slice(0, i)) + '…'; }
    return { before: before, after: after };
  }

  // edits: [{ start, end, now }] in reading order, not touching each other. marks: the times of the words, or null.
  // Returns { text, marks, codings, memos, back: the edits that undo it }. codings and memos keep their order.
  function apply(text, marks, codings, memos, edits) {
    var out = [], back = [], shift = [], from = 0, moved = 0;
    edits.forEach(function (e) {
      out.push(text.slice(from, e.start), e.now);
      back.push({ start: e.start + moved, end: e.start + moved + e.now.length, now: text.slice(e.start, e.end) });
      from = e.end;
      moved += e.now.length - (e.end - e.start);
      shift.push(moved);
    });
    out.push(text.slice(from));
    var next = out.join('');
    // Where a place in the old text is now. Inside a changed word it is the edge of the new one: its start, or its end if `end`.
    function place(p, end) {
      var lo = 0, hi = edits.length;   // the first edit that ends after p
      while (lo < hi) { var mid = (lo + hi) >> 1; if (edits[mid].end <= p) lo = mid + 1; else hi = mid; }
      var d = lo ? shift[lo - 1] : 0, e = edits[lo];
      if (!e || p <= e.start) return p + d;
      return end ? e.end + shift[lo] : e.start + d;
    }
    function move(r) { var s = place(r.start), e = place(r.end, true); return Object.assign({}, r, { start: s, end: e, text: next.slice(s, e) }); }
    return { text: next, marks: marks && times(marks, next, edits, place), codings: codings.map(move), memos: memos.map(move), back: back };
  }
  // A changed word keeps its time. If one word became two, or two became one, they share the time there was.
  function times(marks, next, edits, place) {
    var out = [], n = marks.length / 4, i = 0, k = 0;
    function same(j) { out.push(place(marks[j * 4]), place(marks[j * 4 + 1], true), marks[j * 4 + 2], marks[j * 4 + 3]); }
    while (k < edits.length) {
      while (i < n && marks[i * 4 + 1] <= edits[k].start) same(i++);
      var a = edits[k].start, b = edits[k].end, j = i;
      for (;;) {   // everything that touches: words with their edits, edits with their words
        if (j < n && marks[j * 4] < b) { a = Math.min(a, marks[j * 4]); b = Math.max(b, marks[j * 4 + 1]); j++; } else if (k < edits.length && edits[k].start < b) { b = Math.max(b, edits[k].end); k++; } else break;
      }
      var parts = S.tokens(next, place(a), place(b, true)), c = parts.length;
      if (j - i === c) parts.forEach(function (t, x) { out.push(t[0], t[1], marks[(i + x) * 4 + 2], marks[(i + x) * 4 + 3]); });
      else {
        var t0 = j > i ? marks[i * 4 + 2] : i ? marks[i * 4 - 1] : n ? marks[2] : 0, t1 = j > i ? marks[j * 4 - 1] : i < n ? marks[i * 4 + 2] : t0;
        parts.forEach(function (t, x) { out.push(t[0], t[1], t0 + Math.round((t1 - t0) * x / c), t0 + Math.round((t1 - t0) * (x + 1) / c)); });
      }
      i = j;
    }
    while (i < n) same(i++);
    return out;
  }

  var api = { clean: clean, spellings: spellings, correct: correct, finder: finder, around: around, apply: apply };
  if (isNode) module.exports = api; else root.MarginWords = api;
})(typeof window !== 'undefined' ? window : globalThis);
