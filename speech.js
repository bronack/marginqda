// SPDX-License-Identifier: AGPL-3.0-only
// Transcription logic with no browser parts, so it can be tested in node: cutting audio into chunks, turning timed
// words into transcript text, keeping word times through a correction, and the advice shown before a download.
// Everything is linear (or n log n). The only regexes look at one character at a time.
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var C = isNode ? require('./coding.js') : root.MarginCoding;

  var CHUNK = 28, SEEK = 20, QUIET = 0.3, STEP = 0.05, TAIL = 2;   // seconds
  var LINE_MIN = 40, LINE_MAX = 400, PAUSE_MS = 1200;

  // ---------- audio ----------

  // [[startSample, endSample]], each at most 28 s, cut in the middle of the quietest 0.3 s between 20 and 28 s.
  // The search stops 2 s short of the end, so no last piece is shorter than that.
  function chunks(samples, rate) {
    var out = [], n = samples.length, at = 0;
    var max = Math.round(CHUNK * rate), min = Math.round(SEEK * rate), tail = Math.round(TAIL * rate);
    var win = Math.max(1, Math.round(QUIET * rate)), step = Math.max(1, Math.round(STEP * rate));
    while (n - at > max) {
      var hi = Math.min(at + max, n - tail), best = Infinity, cut = hi;
      for (var k = at + min; k + win <= hi; k += step) {
        var e = 0;
        for (var i = k; i < k + win; i++) e += samples[i] * samples[i];
        if (e < best) { best = e; cut = k + (win >> 1); }
      }
      out.push([at, cut]);
      at = cut;
    }
    if (n > at) out.push([at, n]);
    return out;
  }

  // Near silence: no 0.1 s stretch (at 16 kHz) louder than about -54 dB. A constant offset is not sound.
  // Whisper invents words when given silence, so such pieces are not sent to it.
  function isQuiet(samples, a, b) {
    for (var s = a; s < b; s += 1600) {
      var e = Math.min(b, s + 1600), sum = 0, sq = 0;
      for (var i = s; i < e; i++) { sum += samples[i]; sq += samples[i] * samples[i]; }
      var mean = sum / (e - s);
      if (sq / (e - s) - mean * mean > 0.002 * 0.002) return false;
    }
    return true;
  }

  // ---------- words to text ----------

  // Scripts written without spaces between words (Thai, Lao, Burmese, Chinese, Japanese) and full-width punctuation.
  // These are the ones the engine splits by character; it splits Khmer at spaces, so Khmer is not here.
  function isUnspaced(c) {
    return (c >= 0x0E00 && c <= 0x0EFF) || (c >= 0x1000 && c <= 0x109F) || (c >= 0x3000 && c <= 0x30FF) || (c >= 0x3400 && c <= 0x4DBF) ||
      (c >= 0x4E00 && c <= 0x9FFF) || (c >= 0xF900 && c <= 0xFAFF) || (c >= 0xFF00 && c <= 0xFFEF) || (c >= 0xD840 && c <= 0xD87F);
  }
  var ATTACH = '-\'’,.?!:;%)]}…';   // a word that begins with one of these, with no space before it, belongs to the word before
  var ENDERS = '.?!…。！？．｡', CLOSERS = ')]"\'”’»」』）】';

  function endsSentence(word) {
    var i = word.length - 1;
    while (i >= 0 && CLOSERS.indexOf(word.charAt(i)) !== -1) i--;
    return i >= 0 && ENDERS.indexOf(word.charAt(i)) !== -1;
  }

  // The word without case or the punctuation around it, to spot a phrase repeated over and over.
  function loopKey(word) {
    var edge = ENDERS + CLOSERS + ',;:-([{“‘«¿¡、，', a = 0, b = word.length;
    while (a < b && edge.indexOf(word.charAt(a)) !== -1) a++;
    while (b > a && edge.indexOf(word.charAt(b - 1)) !== -1) b--;
    return (a < b ? word.slice(a, b) : word).toLowerCase();
  }

  // Whisper sometimes gets stuck. A group of 1 to 8 words said more than 4 times in a row is kept once.
  function dropLoops(list) {
    var out = [], i = 0, n = list.length;
    while (i < n) {
      var skip = 0;
      for (var p = 1; p <= 8 && !skip; p++) {
        var j = i + p;
        while (j < n && list[j].key === list[j - p].key) j++;
        var times = Math.floor((j - i) / p);
        if (times > 4) {
          for (var k = i; k < i + p; k++) out.push(list[k]);
          skip = times * p;
        }
      }
      if (skip) i += skip; else out.push(list[i++]);
    }
    return out;
  }

  // words: [{ text, t0, t1 }], times in seconds from the start of the recording, in order.
  // Returns { text, marks }: lines joined by a blank line, and [charStart, charEnd, ms0, ms1] for every word.
  function build(words) {
    var list = [];
    (words || []).forEach(function (w) {
      var raw = String(w.text == null ? '' : w.text), clean = C.cleanName(raw);
      if (clean) list.push({ word: clean, key: loopKey(clean), spaced: C.isSpace(raw.charCodeAt(0)), t0: w.t0, t1: w.t1 });
    });
    list = dropLoops(list);
    var lines = [], line = '', at = 0, marks = [], last = 0, prev = null;
    function close() { if (line) { lines.push(line); at += line.length + 2; line = ''; } }
    list.forEach(function (w) {
      var ms0 = typeof w.t0 === 'number' && isFinite(w.t0) ? Math.max(last, Math.round(w.t0 * 1000)) : last;
      var ms1 = typeof w.t1 === 'number' && isFinite(w.t1) ? Math.max(ms0, Math.round(w.t1 * 1000)) : ms0;
      var space = '';
      if (prev) {
        var attach = !w.spaced && (ATTACH.indexOf(w.word.charAt(0)) !== -1 ||
          (isUnspaced(line.charCodeAt(line.length - 1)) && isUnspaced(w.word.charCodeAt(0))));
        space = attach ? '' : ' ';
        if ((!attach && line.length >= LINE_MIN && endsSentence(prev.word)) || ms0 - last >= PAUSE_MS ||
            line.length + space.length + w.word.length > LINE_MAX) close();
      }
      if (!line) space = '';
      var s = at + line.length + space.length;
      line += space + w.word;
      marks.push(s, s + w.word.length, ms0, ms1);
      last = ms1;
      prev = w;
    });
    close();
    return { text: lines.join('\n\n'), marks: marks };
  }

  // ---------- reading the marks ----------

  // Index of the last word whose value at `slot` (0 = charStart, 2 = ms0) is <= x, or -1.
  function lastAtOrBefore(marks, slot, x) {
    var lo = 0, hi = marks.length / 4 - 1, found = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (marks[mid * 4 + slot] <= x) { found = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return found;
  }

  // ms at which the word at this offset (or the nearest one before it) starts. null if there are no words.
  function timeAt(marks, offset) {
    if (!marks.length) return null;
    return marks[Math.max(0, lastAtOrBefore(marks, 0, offset)) * 4 + 2];
  }

  // ms at which each paragraph starts, one number per paragraph of the text.
  function lineTimes(text, marks) {
    var w = 0, last = 0;
    return C.paragraphs(text).map(function (p) {
      while (w < marks.length && marks[w] < p.start) w += 4;
      if (w < marks.length && marks[w] < p.end) last = marks[w + 2];
      return last;
    });
  }

  function checkMarks(marks, textLength) {
    if (!Array.isArray(marks) || marks.length % 4) return false;
    var at = 0, ms = 0;
    for (var i = 0; i < marks.length; i += 4) {
      var s = marks[i], e = marks[i + 1], a = marks[i + 2], b = marks[i + 3];
      if (!Number.isSafeInteger(s) || !Number.isSafeInteger(e) || !Number.isSafeInteger(a) || !Number.isSafeInteger(b) ||
          s < at || e <= s || e > textLength || a < ms || b < a) return false;
      at = e;
      ms = b;
    }
    return true;
  }

  // ---------- correcting a line ----------

  function atBoundary(s, i) {
    return i <= 0 || i >= s.length || C.isSpace(s.charCodeAt(i - 1)) || C.isSpace(s.charCodeAt(i)) ||
      isUnspaced(s.charCodeAt(i - 1)) || isUnspaced(s.charCodeAt(i));
  }
  function isHigh(c) { return c >= 0xD800 && c <= 0xDBFF; }
  var MARK = /\p{M}/u;
  var COUNTS = /[\p{L}\p{N}\p{Extended_Pictographic}]/u;      // what makes a word a word: punctuation alone does not
  var CORE = /[\p{L}\p{N}\p{M}\p{Extended_Pictographic}]/u;

  // What changed between two lines: old [a, b) became new [a, a + len). A pure insertion or deletion that could sit in
  // several places ("the theory" without "the ") is placed at a word start, so the word after it is not cut.
  function changedPart(oldLine, newLine) {
    var n = oldLine.length, m = newLine.length, p = 0, s = 0;
    while (p < n && p < m && oldLine.charCodeAt(p) === newLine.charCodeAt(p)) p++;
    if (p && isHigh(oldLine.charCodeAt(p - 1))) p--;
    while (s < n - p && s < m - p && oldLine.charCodeAt(n - 1 - s) === newLine.charCodeAt(m - 1 - s)) s++;
    if (s && isHigh(oldLine.charCodeAt(n - s - 1))) s--;
    var a = p, b = n - s, len = m - s - p;
    if ((b === a) !== (len === 0)) {
      var long = len ? newLine : oldLine, size = len || b - a, x = a;
      while (x > 0 && !(x === 0 || C.isSpace(long.charCodeAt(x - 1))) && long.charCodeAt(x - 1) === long.charCodeAt(x - 1 + size)) x--;
      if (x === 0 || C.isSpace(long.charCodeAt(x - 1))) { b -= a - x; a = x; }
    }
    return { a: a, b: b, len: len };
  }

  // Word-sized pieces of a stretch of new text. Each character of an unspaced script is its own piece.
  function tokens(s, from, to) {
    var out = [], i = from;
    while (i < to) {
      if (C.isSpace(s.charCodeAt(i))) { i++; continue; }
      var j = i + 1;
      if (isUnspaced(s.charCodeAt(i))) {
        if (isHigh(s.charCodeAt(i))) j++;
        while (j < to && MARK.test(s.charAt(j))) j++;   // vowel and tone signs stay with their letter
      } else while (j < to && !C.isSpace(s.charCodeAt(j)) && !isUnspaced(s.charCodeAt(j))) j++;
      out.push([i, j]);
      i = j;
    }
    return out;
  }

  // The words the edit touched get the new words; their time is shared out evenly. All other words keep theirs.
  function editMarks(marks, oldText, newText, a, b, delta) {
    var oa = a, ob = b, count = marks.length / 4;
    while (oa > 0 && !(atBoundary(oldText, oa) && atBoundary(newText, oa))) oa--;
    while (ob < oldText.length && !(atBoundary(oldText, ob) && atBoundary(newText, ob + delta))) ob++;
    // first word that ends after oa
    var i = Math.max(0, lastAtOrBefore(marks, 0, oa));
    while (i < count && marks[i * 4 + 1] <= oa) i++;
    var j = i;
    if (j < count && marks[j * 4] < oa) oa = marks[j * 4];
    while (j < count && marks[j * 4] < ob) { ob = Math.max(ob, marks[j * 4 + 1]); j++; }
    var parts = tokens(newText, oa, ob + delta), out = marks.slice(0, i * 4), k;
    if (j - i === parts.length) {
      for (k = 0; k < parts.length; k++) out.push(parts[k][0], parts[k][1], marks[(i + k) * 4 + 2], marks[(i + k) * 4 + 3]);
    } else {
      var t0, t1;
      if (j > i) { t0 = marks[i * 4 + 2]; t1 = marks[j * 4 - 1]; }
      else {   // words typed between two others: the gap between them
        t0 = i ? marks[i * 4 - 1] : (count ? marks[2] : 0);
        t1 = i < count ? marks[i * 4 + 2] : t0;
      }
      for (k = 0; k < parts.length; k++) {
        out.push(parts[k][0], parts[k][1], t0 + Math.round((t1 - t0) * k / parts.length), t0 + Math.round((t1 - t0) * (k + 1) / parts.length));
      }
    }
    for (k = j * 4; k < marks.length; k += 4) out.push(marks[k] + delta, marks[k + 1] + delta, marks[k + 2], marks[k + 3]);
    return out;
  }

  // The stretches of the line that changed, [oldFrom, oldTo, newFrom, newTo], around the words that did not. So two
  // fixes on one line leave the coded words between them alone. A very long line is treated as one stretch.
  function stretches(oldLine, newLine) {
    var a = tokens(oldLine, 0, oldLine.length), b = tokens(newLine, 0, newLine.length), n = a.length, m = b.length;
    if (n * m > 1e6) return [[0, oldLine.length, 0, newLine.length]];
    var at = function (s, t) { return s.slice(t[0], t[1]); };
    var w = m + 1, len = new Int32Array((n + 1) * w), i, j;   // longest run of shared words from here to the end
    for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--) {
      len[i * w + j] = at(oldLine, a[i]) === at(newLine, b[j]) ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
    }
    var out = [], x = 0, y = 0;
    function gap(x1, y1) { if (oldLine.slice(x, x1) !== newLine.slice(y, y1)) out.push([x, x1, y, y1]); }
    for (i = 0, j = 0; i < n && j < m;) {
      if (at(oldLine, a[i]) === at(newLine, b[j])) {
        gap(a[i][0], b[j][0]);
        x = a[i][1];
        y = b[j][1];
        i++;
        j++;
      } else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i++; else j++;
    }
    gap(oldLine.length, newLine.length);
    return out;
  }

  // ---------- where codes and memos go ----------

  // A line as words: where each starts and ends, with and without the punctuation around it.
  function wordList(line) {
    return tokens(line, 0, line.length).map(function (t) {
      var str = line.slice(t[0], t[1]), first = -1, last = 0, at = 0, counts = COUNTS.test(str);
      for (var ch of str) {
        if (CORE.test(ch)) { if (first < 0) first = at; last = at + ch.length; }
        at += ch.length;
      }
      if (!counts || first < 0) { first = 0; last = str.length; }
      return { s: t[0], e: t[1], cs: t[0] + first, ce: t[0] + last, str: str, counts: counts,
        key: counts ? str.slice(first, last).toLowerCase() : str };
    });
  }

  // Which new word each old word became. kept[i]: word i is still there (same letters, whatever its punctuation).
  // to[i]: its place in the new line, also for a word corrected one for one. instead[i]: { was, now }, the stretch of
  // words it was in, when that was replaced by a different number of words.
  function matchWords(A, B) {
    var n = A.length, m = B.length, to = new Array(n), kept = new Array(n), instead = new Array(n);
    // (was and now hold only words, not loose punctuation)
    function worth(a, b) { return a.counts !== b.counts || a.key !== b.key ? 0 : !a.counts ? 1 : a.str === b.str ? 3 : 2; }
    function keep(i, j) { to[i] = j; kept[i] = true; }
    var lo = 0, hi = 0, i, j;
    while (lo < n && lo < m && A[lo].str === B[lo].str) { keep(lo, lo); lo++; }
    while (hi < n - lo && hi < m - lo && A[n - 1 - hi].str === B[m - 1 - hi].str) { keep(n - 1 - hi, m - 1 - hi); hi++; }
    var x = lo, y = lo;
    function gap(x1, y1) {   // old words [x, x1) became new words [y, y1)
      var was = [], now = [], k;
      for (k = x; k < x1; k++) if (A[k].counts) was.push(k);
      for (k = y; k < y1; k++) if (B[k].counts) now.push(k);
      for (k = 0; k < was.length; k++) {
        if (was.length === now.length) to[was[k]] = now[k]; else instead[was[k]] = { was: was, now: now };
      }
    }
    var rows = n - lo - hi, cols = m - lo - hi;
    if (rows * cols <= 1e6) {   // the heaviest run of shared words; a very long stretch is taken as one change
      var w = cols + 1, best = new Int32Array((rows + 1) * w);
      for (i = rows - 1; i >= 0; i--) for (j = cols - 1; j >= 0; j--) {
        var v = worth(A[lo + i], B[lo + j]);
        best[i * w + j] = Math.max(best[(i + 1) * w + j], best[i * w + j + 1], v ? v + best[(i + 1) * w + j + 1] : 0);
      }
      for (i = 0, j = 0; i < rows && j < cols;) {
        var got = worth(A[lo + i], B[lo + j]);
        if (got && best[i * w + j] === got + best[(i + 1) * w + j + 1]) {
          gap(lo + i, lo + j);
          keep(lo + i, lo + j);
          x = lo + ++i;
          y = lo + ++j;
        } else if (best[(i + 1) * w + j] >= best[i * w + j + 1]) i++; else j++;
      }
    }
    gap(n - hi, m - hi);
    return { to: to, kept: kept, instead: instead };
  }

  // A passage or memo r (offsets in the whole text) after the line text[start, start + oldLength) became newLine.
  // It takes in whatever replaced its words. Returns null if it has no words left to cover, else { start, end, ask }.
  // ask: the person should see what it will cover, because none of its words are still as they were (and it was not
  // simply one word corrected), or because only some of a replaced stretch was inside it.
  function placeAfter(r, start, oldLength, A, newLine, B, match) {
    var end = start + oldLength, delta = newLine.length - oldLength;
    if (r.end <= start) return { start: r.start, end: r.end };
    if (r.start >= end) return { start: r.start + delta, end: r.end + delta };
    var s = r.start - start, e = r.end - start, before = s < 0, after = e > oldLength;   // words on other lines
    var inside = [];
    for (var i = 0; i < A.length; i++) if (A[i].s < e && A[i].e > s) inside.push(i);
    var words = inside.filter(function (k) { return A[k].counts; });
    if (!words.length) words = inside;
    var still = words.some(function (k) { return match.kept[k]; }) || before || after;
    var first = Infinity, last = -1, partly = false;
    function take(j) { first = Math.min(first, j); last = Math.max(last, j); }
    words.forEach(function (k) {
      if (match.to[k] !== undefined) take(match.to[k]);
      else if (match.instead[k] && match.instead[k].now.length) {
        match.instead[k].now.forEach(take);
        if (match.instead[k].was.some(function (j) { return inside.indexOf(j) === -1; })) partly = true;
      }
    });
    if (last >= 0 || still) inside.forEach(function (k) { if (match.kept[k]) take(match.to[k]); });   // its punctuation
    if (last < 0 && !before && !after) return null;
    var a = before ? r.start : start + newLine.length, b = after ? r.end + delta : start;
    if (last >= 0) {
      // An edge stays where it was inside a word nobody touched. Otherwise it is at the edge of a whole word, with
      // that word's punctuation only if the passage had it.
      var i0 = inside[0], i1 = inside[inside.length - 1], f = A[i0], l = A[i1], F = B[first], L = B[last];
      if (!before) a = start + (match.to[i0] === first && f.str === F.str && s > f.s ? F.s + (s - f.s) :
        s > f.s || (s === f.s && f.cs === f.s) ? F.cs : F.s);
      if (!after) b = start + (match.to[i1] === last && l.str === L.str && e < l.e ? L.s + (e - l.s) :
        e < l.e || (e === l.e && l.ce === l.e) ? L.ce : L.e);
    }
    if (b <= a) return null;
    var alone = words.length === 1 && match.to[words[0]] !== undefined;
    return { start: a, end: b, ask: partly || (!still && !alone) };
  }

  // A passage that ran on into another line can be left starting or ending on the blank between lines.
  function trimmed(text, t) {
    var r = C.trimRange(text, t.start, t.end);
    return r ? { start: r.start, end: r.end, ask: t.ask } : null;
  }

  // A passage { start, end } in oldText, carried to newText after corrections to any of its lines. Null if none of
  // its words can be followed (as for the question before saving), or the two texts do not have the same lines.
  function movePassage(oldText, newText, range) {
    var was = C.paragraphs(oldText), now = C.paragraphs(newText), r = { start: range.start, end: range.end };
    if (was.length !== now.length) return null;
    var text = oldText;   // the text with the lines from the end brought up to date, one by one
    for (var i = was.length - 1; i >= 0; i--) {   // last line first, so the places of earlier ones do not move
      var a = oldText.slice(was[i].start, was[i].end), b = newText.slice(now[i].start, now[i].end);
      if (a === b) continue;
      var A = wordList(a), B = wordList(b);
      var moved = placeAfter(r, was[i].start, a.length, A, b, B, matchWords(A, B));
      if (!moved || moved.ask) return null;
      text = text.slice(0, was[i].start) + b + text.slice(was[i].end);
      r = C.trimRange(text, moved.start, moved.end);
      if (!r) return null;
    }
    return r;
  }

  // ---------- where a passage is now, when it has to be certain (T25) ----------

  var TOKEN = /[\p{L}\p{N}\p{M}'’]+|[^\s]/gu;   // words, and each other mark by itself
  var NEAR = 50, MARGIN = 200, CELLS = 4e6, SMALL = 5;

  function tokensAt(line) {
    var out = [], m;
    TOKEN.lastIndex = 0;
    while ((m = TOKEN.exec(line))) out.push({ w: m[0], s: m.index, e: m.index + m[0].length });
    return out;
  }

  // For each word of a, the word of b it certainly is, or -1: it has that partner in every longest match of the two lines.
  // null if the lines are too long and too different to tell.
  function certainPairs(a, b) {
    var N = a.length, M = b.length, P = 0, S = 0, i, j, k;
    while (P < N && P < M && a[P].w === b[P].w) P++;
    while (S < N - P && S < M - P && a[N - 1 - S].w === b[M - 1 - S].w) S++;
    // Equal ends far from any change are sure. Some are kept in, because a repeated word can match across the change.
    var head = Math.max(0, P - MARGIN), tail = Math.max(0, S - MARGIN), n = N - head - tail, m = M - head - tail;
    var left = Math.max(0, n - m) + NEAR, width = left + Math.max(0, m - n) + NEAR + 1;
    if ((n + 1) * width > CELLS) return null;
    var F = new Int32Array((n + 1) * width), B = new Int32Array((n + 1) * width);   // longest match before (i, j), and from (i, j) on
    function inBand(i, j) { var d = j - i + left; return j >= 0 && j <= m && d >= 0 && d < width; }
    function at(T, i, j) { return inBand(i, j) ? T[i * width + j - i + left] : -1e9; }
    function same(i, j) { return a[head + i].w === b[head + j].w; }
    function from(i) { return Math.max(0, i - left); }
    function to(i) { return Math.min(m, i - left + width - 1); }
    for (i = 0; i <= n; i++) for (j = from(i); j <= to(i); j++) {
      F[i * width + j - i + left] = !i || !j ? 0 : Math.max(at(F, i - 1, j), at(F, i, j - 1), same(i - 1, j - 1) ? at(F, i - 1, j - 1) + 1 : 0);
    }
    for (i = n; i >= 0; i--) for (j = to(i); j >= from(i); j--) {
      B[i * width + j - i + left] = i === n || j === m ? 0 : Math.max(at(B, i + 1, j), at(B, i, j + 1), same(i, j) ? at(B, i + 1, j + 1) + 1 : 0);
    }
    var best = at(B, 0, 0), pair = new Int32Array(N).fill(-1);
    for (k = 0; k < head; k++) pair[k] = k;
    for (k = 0; k < tail; k++) pair[N - 1 - k] = M - 1 - k;
    for (i = 0; i < n; i++) {
      var found = -1, many = false, skippable = false;
      for (j = from(i); j <= to(i); j++) {
        if (at(F, i, j) + at(B, i + 1, j) === best) skippable = true;
        if (j < m && same(i, j) && at(F, i, j) + 1 + at(B, i + 1, j + 1) === best) { many = found >= 0; found = j; if (many) break; }
      }
      if (found >= 0 && !many && !skippable) pair[head + i] = head + found;
    }
    return pair;
  }

  // One corrected line, ready to be asked about many passages: place(from, to) gives the same stretch in the new line as [from, to], or null.
  function linePlacer(oldLine, newLine) {
    var a = tokensAt(oldLine), b = tokensAt(newLine), pair = certainPairs(a, b);
    if (!pair) return function () { return null; };
    var before = new Int32Array(a.length), after = new Int32Array(a.length), i, k = -1;
    for (i = 0; i < a.length; i++) { before[i] = k; if (pair[i] >= 0) k = i; }
    for (i = a.length - 1, k = a.length; i >= 0; i--) { after[i] = k; if (pair[i] >= 0) k = i; }
    function letters(list, x, y) { var s = ''; for (var n = x; n <= y; n++) s += list[n].w; return s; }
    // The new word where the passage starts (end false) or ends (end true), given the old words first..last that it has. -1 if not certain.
    function edge(first, last, end) {
      var i = end ? last : first;
      if (pair[i] >= 0) return pair[i];
      var p = before[i], r = after[i], q = p < 0 ? -1 : pair[p], s = r >= a.length ? b.length : pair[r];
      var olds = r - p - 1, news = s - q - 1;
      if (!news) return end ? (p >= first ? q : -1) : (r <= last ? s : -1);   // words taken out: what is left of the passage
      var joined = letters(a, p + 1, r - 1) === letters(b, q + 1, s - 1);
      if (!joined && (olds > SMALL || news > SMALL)) return -1;
      for (var x = 0; x < olds; x++) for (var y = 0; y < news && !joined; y++) if (x !== y && a[p + 1 + x].w === b[q + 1 + y].w) return -1;   // moved about
      if (end ? i === r - 1 : i === p + 1) {   // the passage goes to the edge of what changed
        return olds === news || joined ? (end ? s - 1 : q + 1) : -1;
      }
      return olds === news ? q + i - p : -1;
    }
    // Index of the first word that ends after off.
    function wordAt(off) {
      var lo = 0, hi = a.length;
      while (lo < hi) { var mid = (lo + hi) >> 1; if (a[mid].e > off) hi = mid; else lo = mid + 1; }
      return lo;
    }
    return function (from, to) {
      var first = wordAt(from), last = wordAt(to - 1);
      if (last >= a.length || first > last || a[first].s > from) return null;
      var x = edge(first, last, false), y = edge(first, last, true);
      if (x < 0 || y < x) return null;
      var inX = from - a[first].s, inY = to - a[last].s;
      if (pair[first] < 0 && inX) return null;
      if (pair[last] < 0 && to !== a[last].e) return null;
      return [b[x].s + inX, pair[last] >= 0 ? b[y].s + inY : b[y].e];
    };
  }

  // place({ start, end }) gives where that passage of oldText is in newText, or null if that cannot be told for certain.
  // Each changed line is compared once, however many passages are asked about.
  function placer(oldText, newText) {
    var was = C.paragraphs(oldText), now = C.paragraphs(newText), lines = new Map();
    function spot(off, end) {
      var i = C.paraIndexAt(was, end ? off - 1 : off), a = oldText.slice(was[i].start, was[i].end), b = newText.slice(now[i].start, now[i].end);
      return { i: i, off: off - was[i].start, a: a, b: b };
    }
    function inLine(i, a, b, from, to) {
      if (from < 0 || to > a.length || from >= to) return null;
      if (a === b) return [from, to];
      if (!lines.has(i)) lines.set(i, linePlacer(a, b));
      return lines.get(i)(from, to);
    }
    return function (r) {
      if (was.length !== now.length) return null;
      var s = spot(r.start, false), e = spot(r.end, true);
      if (s.i === e.i) {
        var got = inLine(s.i, s.a, s.b, s.off, e.off);
        return got && { start: now[s.i].start + got[0], end: now[s.i].start + got[1] };
      }
      var head = inLine(s.i, s.a, s.b, s.off, s.a.length), tail = inLine(e.i, e.a, e.b, 0, e.off);   // it runs over lines
      return head && tail && { start: now[s.i].start + head[0], end: now[e.i].start + tail[1] };
    };
  }

  // The user corrected the line text[start, end). codings and memos are records with start, end and text (offsets in
  // the whole transcript). Returns { text, marks, codings, memos } with the records in the order given, with
  // confirm: [{ what: 'code' | 'memo', before, after }] when the person should agree to what will be covered, or
  // { refused: 'range' | 'newline' | 'blank' } or { refused: 'coding', what: 'code' | 'memo' }.
  function editLine(text, marks, codings, start, end, newLine, memos) {
    var lineOk = start >= 0 && end >= start && end <= text.length && (start === 0 || text.slice(start - 2, start) === '\n\n') &&
      (end === text.length || text.slice(end, end + 2) === '\n\n') && text.slice(start, end).indexOf('\n') === -1;
    if (!lineOk) return { refused: 'range' };
    var line = String(newLine == null ? '' : newLine);
    if (/[\r\n\u2028\u2029]/.test(line)) return { refused: 'newline' };
    line = line.trim();
    if (!line) return { refused: 'blank' };
    var old = text.slice(start, end);
    if (line === old) return { text: text, marks: marks.slice(), codings: (codings || []).slice(), memos: (memos || []).slice(), unchanged: true };
    var newText = text, newMarks = marks;
    // Last stretch first, so the places of the earlier ones do not move.
    stretches(old, line).reverse().forEach(function (g) {
      var part = changedPart(old.slice(g[0], g[1]), line.slice(g[2], g[3]));
      var edit = { a: start + g[0] + part.a, b: start + g[0] + part.b, len: part.len };
      var before = newText;
      newText = before.slice(0, edit.a) + line.slice(g[2] + part.a, g[2] + part.a + part.len) + before.slice(edit.b);
      newMarks = editMarks(newMarks, before, newText, edit.a, edit.b, edit.len - (edit.b - edit.a));
    });
    var A = wordList(old), B = wordList(line), match = matchWords(A, B), lost = null, confirm = [], shown = new Set();
    function move(list, what) {
      return list.map(function (r) {
        var t = placeAfter(r, start, old.length, A, line, B, match);
        t = t && trimmed(newText, t);
        if (!t) { lost = lost || what; return r; }
        var moved = Object.assign({}, r, { start: t.start, end: t.end, text: newText.slice(t.start, t.end) });
        if (t.ask) {
          var q = { what: what, before: r.text, after: moved.text }, key = JSON.stringify(q);
          if (!shown.has(key)) { shown.add(key); confirm.push(q); }
        }
        return moved;
      });
    }
    var outCodings = move(codings || [], 'code'), outMemos = move(memos || [], 'memo');
    if (lost) return { refused: 'coding', what: lost };
    var out = { text: newText, marks: newMarks, codings: outCodings, memos: outMemos };
    if (confirm.length) out.confirm = confirm;
    return out;
  }

  // ---------- time and advice ----------

  function fmtLeft(seconds) {
    if (typeof seconds !== 'number' || !isFinite(seconds) || seconds < 0) return '';
    if (seconds < 50) return 'less than a minute left';
    var m = Math.max(1, Math.round(seconds / 60)), h = Math.floor(m / 60), r = m % 60, out = [];
    if (h) out.push(h + (h === 1 ? ' hour' : ' hours'));
    if (r) out.push(r + (r === 1 ? ' minute' : ' minutes'));
    return 'about ' + out.join(' ') + ' left';
  }

  // Seconds of work for this much audio. speed: seconds of audio written out per second.
  function estimate(audioSeconds, speed) {
    return speed > 0 && audioSeconds >= 0 ? audioSeconds / speed : null;
  }

  // env: { gpu, fp16, maxBuffer, memoryGB, freeBytes, installed: ['base:gpu'] } (unknown values may be left out).
  // Returns { id, kind, reason }; id is null when no model fits. Turbo is offered, never recommended.
  function recommend(env) {
    var M = isNode ? require('./models.js') : root.MarginModels;
    env = env || {};
    var kind = env.gpu ? 'gpu' : 'cpu', memory = env.memoryGB || 8;
    var strong = env.gpu && memory >= 8 && !(env.maxBuffer < 1e9);
    var want = strong ? ['small', 'base', 'tiny'] : (env.gpu || memory >= 4 ? ['base', 'tiny'] : ['tiny']);
    var free = typeof env.freeBytes === 'number' ? env.freeBytes : Infinity;
    for (var i = 0; i < want.length; i++) {
      var have = (env.installed || []).indexOf(want[i] + ':' + kind) !== -1;
      if (!have && M.info(want[i], kind).total * 1.05 > free) continue;
      var reason = i ? 'It is the best one that fits in the free space in this browser.' :
        strong ? 'This computer has a graphics chip that can run it, and it makes fewer mistakes than the smaller ones.' :
        env.gpu ? 'It is a good balance of speed and accuracy for the graphics chip in this computer.' :
        'It runs at a reasonable speed on a computer without a usable graphics chip.';
      return { id: want[i], kind: kind, reason: reason };
    }
    return { id: null, kind: kind, reason: 'There is not enough free space in this browser for a speech model.' };
  }

  var api = { chunks: chunks, isQuiet: isQuiet, build: build, lineTimes: lineTimes, timeAt: timeAt,
    checkMarks: checkMarks, tokens: tokens, editLine: editLine, movePassage: movePassage, placer: placer, fmtLeft: fmtLeft, estimate: estimate, recommend: recommend };
  if (isNode) module.exports = api; else root.MarginSpeech = api;
})(typeof window !== 'undefined' ? window : globalThis);
