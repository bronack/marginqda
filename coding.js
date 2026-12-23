// SPDX-License-Identifier: AGPL-3.0-only
// Coding logic with no browser parts, so it can be tested in node.
// Every function here is linear (or n log n) in the size of its input. No regex runs on transcript text.
// All offsets are positions in the stored transcript text, counted in UTF-16 units, the same as the
// browser counts them in text nodes.
(function (root) {
  'use strict';

  var MAX_CODE_NAME = 80;

  function isSpace(c) {   // the same characters a regex \s matches
    return c === 32 || (c >= 9 && c <= 13) || c === 0xA0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200A) ||
      c === 0x2028 || c === 0x2029 || c === 0x202F || c === 0x205F || c === 0x3000 || c === 0xFEFF;
  }

  // Paragraphs are cut at a blank line (two line breaks), exactly as the reading view draws them.
  // The two line breaks between paragraphs belong to no paragraph. An empty text is one empty paragraph.
  function paragraphs(text) {
    var out = [], i = 0, n = text.length;
    for (;;) {
      var j = text.indexOf('\n\n', i);
      if (j < 0) { out.push({ start: i, end: n }); break; }
      out.push({ start: i, end: j });
      i = j + 2;
    }
    return out;
  }

  // Index of the paragraph that holds offset off (the last one that starts at or before it).
  function paraIndexAt(paras, off) {
    var lo = 0, hi = paras.length - 1;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (paras[mid].start <= off) lo = mid; else hi = mid - 1;
    }
    return lo;
  }

  // Full-width enders (。 ！ ？ ． ｡) end a sentence with no space after them, as CJK text is written.
  function isWideEnder(c) { return c === 0x3002 || c === 0xFF01 || c === 0xFF1F || c === 0xFF0E || c === 0xFF61; }
  function isEnder(c) { return c === 46 || c === 33 || c === 63 || c === 0x2026 || isWideEnder(c); }              // . ! ? ellipsis and the full-width forms
  function isCloser(c) { return c === 41 || c === 93 || c === 34 || c === 39 || c === 0x201D || c === 0x2019 || c === 0xBB ||
    c === 0x300D || c === 0x300F || c === 0xFF09 || c === 0x3011; }   // ) ] " ' right quotes, and 」 』 ） 】

  // Sentences: a run of . ! ? (with any closing quotes or brackets) followed by a space or the end,
  // or any line break. Spans never include the spaces around them. Simple on purpose: "Dr. Lee" splits
  // in two, and the word buttons let a person fix the end.
  function sentences(text) {
    var out = [], n = text.length, i = 0;
    while (i < n) {
      while (i < n && isSpace(text.charCodeAt(i))) i++;
      if (i >= n) break;
      var s = i, e = i;
      while (i < n) {
        var c = text.charCodeAt(i);
        if (c === 10) break;
        if (!isSpace(c)) e = i + 1;
        if (isEnder(c)) {
          var wide = isWideEnder(c), k = i + 1;
          while (k < n && (isEnder(text.charCodeAt(k)) || isCloser(text.charCodeAt(k)))) { if (isWideEnder(text.charCodeAt(k))) wide = true; k++; }
          e = k; i = k;
          if (wide || k >= n || isSpace(text.charCodeAt(k))) break;   // a real sentence end
          continue;                                            // "3.5" or "a.b": keep going
        }
        i++;
      }
      out.push({ start: s, end: e });
    }
    return out;
  }

  // Index of the sentence that holds off. An offset in the gap between two sentences gives the next one.
  function sentenceAt(sents, off) {
    if (!sents.length) return -1;
    var lo = 0, hi = sents.length - 1;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      if (sents[mid].end > off) hi = mid; else lo = mid + 1;
    }
    return lo;
  }

  // Cut spaces off both ends. Never splits a surrogate pair (an emoji). Returns null if nothing is left.
  function trimRange(text, start, end) {
    var n = text.length;
    var s = Math.max(0, Math.min(n, start | 0)), e = Math.max(0, Math.min(n, end | 0));
    if (e < s) { var t = s; s = e; e = t; }
    while (s < e && isSpace(text.charCodeAt(s))) s++;
    while (e > s && isSpace(text.charCodeAt(e - 1))) e--;
    if (s >= e) return null;
    var c = text.charCodeAt(s);
    if (c >= 0xDC00 && c <= 0xDFFF && s > 0 && text.charCodeAt(s - 1) >= 0xD800 && text.charCodeAt(s - 1) <= 0xDBFF) s--;
    c = text.charCodeAt(e - 1);
    if (c >= 0xD800 && c <= 0xDBFF && e < n && text.charCodeAt(e) >= 0xDC00 && text.charCodeAt(e) <= 0xDFFF) e++;
    return { start: s, end: e };
  }

  // The end of the next word after pos (pos itself if there is none).
  function nextWordEnd(text, pos) {
    var n = text.length, i = pos;
    while (i < n && isSpace(text.charCodeAt(i))) i++;
    if (i >= n) return pos;
    while (i < n && !isSpace(text.charCodeAt(i))) i++;
    return i;
  }

  // The end of the word before pos, never going below min (min itself if there is none).
  function prevWordEnd(text, pos, min) {
    var i = pos;
    while (i > min && isSpace(text.charCodeAt(i - 1))) i--;
    while (i > min && !isSpace(text.charCodeAt(i - 1))) i--;
    while (i > min && isSpace(text.charCodeAt(i - 1))) i--;
    return i;
  }

  // Widen a range outward to whole words, when it cuts one. The widening is small and sure, or it does not happen:
  //  - a word is letters, digits and apostrophes; spaces, line breaks, dashes, slashes and dots end it, so a URL or
  //    "more—and" is cut at its own joints
  //  - it never takes more than 30 units on either side (a longer run is not a word, so the selection stays exact)
  //  - Chinese, Japanese, Thai, Lao, Khmer and Myanmar are written without spaces, so they are never widened
  // At most about 60 characters are looked at, so it is linear whatever the text.
  var WORD_CHAR = /^[\p{L}\p{N}\p{M}_'’]$/u;
  var NO_SNAP = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]$/u;
  var MAX_SNAP = 30;

  function charAtUnit(text, i) {   // the whole character that holds unit i
    var c = text.charCodeAt(i);
    if (c >= 0xDC00 && c <= 0xDFFF && i > 0 && text.charCodeAt(i - 1) >= 0xD800 && text.charCodeAt(i - 1) <= 0xDBFF) return text.slice(i - 1, i + 1);
    if (c >= 0xD800 && c <= 0xDBFF && i + 1 < text.length) return text.slice(i, i + 2);
    return text.charAt(i);
  }
  function wordAt(text, i) { return WORD_CHAR.test(charAtUnit(text, i)); }
  function noSnapAt(text, i) { return NO_SNAP.test(charAtUnit(text, i)); }

  function snapToWords(text, start, end) {
    var n = text.length, s = Math.max(0, Math.min(n, start)), e = Math.max(s, Math.min(n, end));
    var i, k;
    if (s > 0 && s < n && wordAt(text, s - 1) && wordAt(text, s) && !noSnapAt(text, s - 1) && !noSnapAt(text, s)) {
      i = s; k = 0;
      while (i > 0 && wordAt(text, i - 1) && !noSnapAt(text, i - 1) && k <= MAX_SNAP) { i--; k++; }
      if (k <= MAX_SNAP && !(i > 0 && wordAt(text, i - 1))) s = i;   // only if the whole word was reached
    }
    if (e > 0 && e < n && wordAt(text, e - 1) && wordAt(text, e) && !noSnapAt(text, e - 1) && !noSnapAt(text, e)) {
      i = e; k = 0;
      while (i < n && wordAt(text, i) && !noSnapAt(text, i) && k <= MAX_SNAP) { i++; k++; }
      if (k <= MAX_SNAP && !(i < n && wordAt(text, i))) e = i;
    }
    return { start: s, end: e };
  }

  function wordsIn(text, start, end) {
    var n = 0, inWord = false;
    for (var i = start; i < end; i++) {
      var sp = isSpace(text.charCodeAt(i));
      if (!sp && !inWord) n++;
      inWord = !sp;
    }
    return n;
  }

  // Split [start, end) into pieces at every edge of every item. items: [{ id, start, end }].
  // Each piece lists the ids of all items that cover it, in the order the items were given.
  // Pieces cover the whole range with no gaps, so the text can be drawn piece by piece.
  function segmentize(start, end, items) {
    if (start >= end) return [];
    var clipped = [], pts = [start, end];
    for (var k = 0; k < items.length; k++) {
      var s = Math.max(items[k].start, start), e = Math.min(items[k].end, end);
      if (s < e) { clipped.push({ id: items[k].id, s: s, e: e, idx: k }); pts.push(s, e); }
    }
    if (!clipped.length) return [{ start: start, end: end, ids: [] }];
    pts.sort(function (a, b) { return a - b; });
    clipped.sort(function (a, b) { return a.s - b.s || a.idx - b.idx; });
    var out = [], active = [], next = 0;
    for (var p = 0; p < pts.length - 1; p++) {
      var a = pts[p], b = pts[p + 1];
      if (a === b) continue;
      var added = false;
      while (next < clipped.length && clipped[next].s <= a) { active.push(clipped[next]); next++; added = true; }
      active = active.filter(function (c) { return c.e > a; });
      if (added) active.sort(function (x, y) { return x.idx - y.idx; });
      out.push({ start: a, end: b, ids: active.map(function (c) { return c.id; }) });
    }
    return out;
  }

  function overlapping(list, start, end) {
    return list.filter(function (c) { return c.start < end && c.end > start; });
  }

  // How many coded passages each code has. Counts come from the codings, never from a stored number.
  function countByCode(codings) {
    var m = {};
    for (var i = 0; i < codings.length; i++) m[codings[i].codeId] = (m[codings[i].codeId] || 0) + 1;
    return m;
  }

  // How many distinct passages a list of codings covers. One passage tagged with two codes counts once.
  function countPassages(codings) {
    var seen = {}, n = 0;
    for (var i = 0; i < codings.length; i++) {
      var k = codings[i].fileId + ':' + codings[i].start + ':' + codings[i].end;
      if (!seen[k]) { seen[k] = true; n++; }
    }
    return n;
  }

  function cleanName(name) {   // same rule as project names
    var s = String(name == null ? '' : name), out = '', gap = false;
    for (var i = 0; i < s.length; i++) {
      if (isSpace(s.charCodeAt(i))) { gap = out !== ''; continue; }
      if (gap) { out += ' '; gap = false; }
      out += s.charAt(i);
    }
    return out;
  }

  function sameName(a, b) { return a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase(); }

  // existing: the project's codes. Returns { name } or { error } with a kind message.
  function checkCodeName(name, existing) {
    var n = cleanName(name);
    if (!n) return { error: 'Please type a name for the code.' };
    if (Array.from(n).length > MAX_CODE_NAME) return { error: 'Please use ' + MAX_CODE_NAME + ' characters or fewer for a code name.' };   // counted as people see them
    for (var i = 0; i < existing.length; i++) {
      if (sameName(existing[i].name, n)) {
        return { error: 'You already have a code called "' + existing[i].name + '". Please pick a different name.', clash: existing[i] };
      }
    }
    return { name: n };
  }

  // Short version of a passage for a message or a list. Line breaks become spaces.
  function shorten(text, max) {
    var s = text.length > max * 2 ? text.slice(0, max * 2) : text;
    s = cleanName(s);
    if (s.length > max || text.length > max * 2) {
      var cut = s.slice(0, max), sp = cut.lastIndexOf(' ');
      return (sp > max * 0.6 ? cut.slice(0, sp) : cut) + '…';
    }
    return s;
  }

  // Human list: "Fear", "Fear and Hope", "Fear, Hope and Cost".
  function joinNames(names) {
    if (names.length <= 1) return names.join('');
    return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  }

  // A request to an AI about a transcript is: the codebook, then this mark, then the words.
  var WORDS_MARK = '\n\nTRANSCRIPT:\n';
  // A request about a question starts with the question, on one line. The written answer is made from passages, after a mark of their own.
  var QUESTION = 'QUESTION: ', PASSAGES_MARK = '\n\nPASSAGES:\n';
  // The question is asked once more after the words: an AI that read a long text forgets what came before it.
  var WORDS_END = '\n\nEND OF TRANSCRIPT\n\n';
  // The words of the transcript that an entry of the log sent, or ''. Nothing before the mark has line breaks of its own, and nothing after the end does.
  function wordsSent(e) {
    var i = e.cites ? -1 : e.prompt.indexOf(WORDS_MARK), end = e.ask ? e.prompt.lastIndexOf(WORDS_END) : -1;
    return i < 0 ? '' : e.prompt.slice(i + WORDS_MARK.length, end >= i + WORDS_MARK.length ? end : e.prompt.length);
  }
  // Every four words in a row, in small letters. In writing without spaces, such as Chinese, every six signs. fn gives false to stop.
  var RUN = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]\p{M}*|(?:(?![\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}])[\p{L}\p{M}\p{N}])+/gu;
  var SIGN = /^[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]/u;
  function eachRun(text, fn) {
    var last = [], signs = [], re = new RegExp(RUN.source, 'gu'), m;
    while ((m = re.exec(text))) {
      last.push(m[0].normalize('NFC').toLowerCase()); signs.push(SIGN.test(m[0]));
      if (last.length > 6) { last.shift(); signs.shift(); }
      if (last.length >= 4 && signs.slice(-4).indexOf(true) === -1 && fn(last.slice(-4).join(' ')) === false) return;
      if (last.length === 6 && signs.indexOf(true) !== -1 && fn(last.join(' ')) === false) return;
    }
  }
  // Prompts with a code description or a question that quotes `texts` (see eachRun), with it replaced by
  // `mark`. entries: records with a prompt. Gives a Map from the entry to its new prompt; the others are not in it.
  function withoutQuotes(entries, texts, mark) {
    var runs = new Map(), hit = new Set(), out = new Map(), seen = new Set();
    function head(e) { var i = e.prompt.indexOf(e.cites ? PASSAGES_MARK : WORDS_MARK); return i < 0 ? '' : e.prompt.slice(0, i); }
    function tail(e) { var i = e.ask && !e.cites ? e.prompt.lastIndexOf(WORDS_END) : -1; return i < 0 ? '' : e.prompt.slice(i); }
    function about(line) { if (line.slice(0, QUESTION.length) === QUESTION) return QUESTION.length; var i = line.indexOf(': '); return line.slice(0, 2) === '- ' && i > 0 ? i + 2 : 0; }
    entries.forEach(function (e) {
      (head(e) + tail(e)).split('\n').forEach(function (line) {
        if (seen.has(line) || !about(line)) return;
        seen.add(line);
        eachRun(line.slice(about(line)), function (r) { if (runs.has(r)) runs.get(r).push(line); else runs.set(r, [line]); });
      });
    });
    if (runs.size) texts.forEach(function (t) { eachRun(t, function (r) { if (runs.has(r)) { runs.get(r).forEach(function (l) { hit.add(l); }); runs.delete(r); } return runs.size > 0; }); });
    if (hit.size) entries.forEach(function (e) {
      function clean(s) { return s.split('\n').map(function (l) { return hit.has(l) ? l.slice(0, about(l)) + mark : l; }).join('\n'); }
      var h = head(e), t = tail(e), n = clean(h) + e.prompt.slice(h.length, e.prompt.length - t.length) + clean(t);
      if (n !== e.prompt) out.set(e, n);
    });
    return out;
  }

  // The decisions about AI suggestions that are the last word on each, by suggestion. Taking one back adds an entry ('undone');
  // it never removes the first.
  function suggestionKey(about, code, quote) { return JSON.stringify([about, code, quote]); }
  function lastDecisions(log) {
    var last = new Map();
    log.filter(function (e) { return e.about; }).sort(function (a, b) { return a.created < b.created ? -1 : a.created > b.created ? 1 : a.order - b.order; })
      .forEach(function (e) { last.set(suggestionKey(e.about, e.suggested, e.quote), e); });
    return last;
  }

  var api = {
    WORDS_MARK: WORDS_MARK, QUESTION: QUESTION, WORDS_END: WORDS_END, wordsSent: wordsSent, PASSAGES_MARK: PASSAGES_MARK, withoutQuotes: withoutQuotes, suggestionKey: suggestionKey, lastDecisions: lastDecisions,
    MAX_CODE_NAME: MAX_CODE_NAME, isSpace: isSpace, paragraphs: paragraphs, paraIndexAt: paraIndexAt,
    sentences: sentences, sentenceAt: sentenceAt, trimRange: trimRange, nextWordEnd: nextWordEnd,
    prevWordEnd: prevWordEnd, snapToWords: snapToWords, sameName: sameName, wordsIn: wordsIn, segmentize: segmentize, overlapping: overlapping,
    countByCode: countByCode, countPassages: countPassages, cleanName: cleanName, checkCodeName: checkCodeName, shorten: shorten,
    joinNames: joinNames
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MarginCoding = api;
})(typeof window !== 'undefined' ? window : globalThis);
