// SPDX-License-Identifier: AGPL-3.0-only
// Transcript logic with no browser parts, so it can be tested in node.
// Rule for this whole file: never change, reorder or drop a word. Only whitespace and
// invisible control characters may change.
(function (root) {
  'use strict';

  var MAX_BYTES = 20 * 1024 * 1024;

  function extension(name) {
    var m = /\.([^.\\\/]+)$/.exec(String(name == null ? '' : name));
    return m ? m[1].toLowerCase() : '';
  }

  function q(name) { return '"' + name + '"'; }

  var HOW = 'If it is a document, open it in a word processor, choose Save As, pick Plain Text (.txt), and add that file.';

  // Checks that need only the name and size. Returns a plain message, or null if the file may be read.
  function checkFile(name, size) {
    var ext = extension(name);
    if (ext === 'doc') {
      return q(name) + ' is an older Word .doc file. Open it in Word, choose Save As, pick Word Document (.docx), and add that new file.';
    }
    if (ext !== 'txt' && ext !== 'docx' && ext !== 'pdf') {
      return q(name) + ' is not a supported transcript. Choose a plain text (.txt), Word (.docx), or PDF file. ' + HOW;
    }
    if (size === 0) {
      return q(name) + ' is empty, so there is nothing to add. Check that you picked the right file.';
    }
    if (size > MAX_BYTES) {
      return q(name) + ' is larger than 20 MB. Split it into smaller files and add them one at a time.';
    }
    return null;
  }

  // UTF-16 text with no BOM: ASCII-range letters leave a zero byte in every other position.
  function guessUtf16(b) {
    if (b.length < 16 || b.length % 2 !== 0 || isMagic(b)) return null;
    var pairs = Math.min(b.length >> 1, 4096), even = 0, odd = 0;
    for (var i = 0; i < pairs; i++) { if (b[2 * i] === 0) even++; if (b[2 * i + 1] === 0) odd++; }
    if (odd >= pairs * 0.4 && even <= pairs * 0.02) return 'utf-16le';
    if (even >= pairs * 0.4 && odd <= pairs * 0.02) return 'utf-16be';
    return null;
  }

  // True if more than half a percent of the characters are ones real text does not use:
  // control characters (not tab or line breaks), U+FFFD, private-use characters, or unpaired surrogates.
  function suspicious(text) {
    var bad = 0, n = text.length;
    for (var i = 0; i < n; i++) {
      var c = text.charCodeAt(i);
      if (c < 32 ? (c !== 9 && c !== 10 && c !== 13 && c !== 12 && c !== 11) :
          (c >= 0x7F && c <= 0x9F) || c === 0xFFFD || (c >= 0xE000 && c <= 0xF8FF)) bad++;
      else if (c >= 0xD800 && c <= 0xDBFF) {
        var d = text.charCodeAt(i + 1);
        if (d >= 0xDC00 && d <= 0xDFFF) i++; else bad++;
      } else if (c >= 0xDC00 && c <= 0xDFFF) bad++;
    }
    return bad > n * 0.005;
  }

  function isMagic(b) {
    return (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2D) ||  // %PDF-
      (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4B && b[2] === 3 && b[3] === 4);                                  // zip (.docx)
  }

  function looksBinary(b) {
    if (b.indexOf(0) !== -1) return true;                                      // NUL byte
    return isMagic(b);   // PDF or zip (.docx)
  }

  // bytes: Uint8Array. Returns { text, encoding } or { binary: true }.
  function decode(bytes) {
    var b = bytes;
    if (b.length >= 2 && b[0] === 0xFF && b[1] === 0xFE) {
      return finish(new TextDecoder('utf-16le').decode(b.subarray(2)), 'utf-16le');
    }
    if (b.length >= 2 && b[0] === 0xFE && b[1] === 0xFF) {
      return finish(new TextDecoder('utf-16be').decode(b.subarray(2)), 'utf-16be');
    }
    var guess = guessUtf16(b);
    if (guess) {
      var g = new TextDecoder(guess).decode(b);
      if (g.indexOf('\u0000') !== -1 || suspicious(g)) return { binary: true };   // only a guess: be strict
      return { text: g, encoding: guess + ' (no BOM)' };
    }
    if (looksBinary(b)) return { binary: true };
    var start = (b.length >= 3 && b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) ? 3 : 0;
    var body = b.subarray(start);
    try {
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(body), encoding: 'utf-8' };
    } catch (e) {
      // Not valid UTF-8. Word's "Save as plain text" often writes windows-1252.
      return { text: new TextDecoder('windows-1252').decode(body), encoding: 'windows-1252' };
    }
    function finish(text, encoding) {
      if (text.indexOf('\u0000') !== -1) return { binary: true };
      return { text: text, encoding: encoding };
    }
  }

  // Whitespace and control characters only. Words are never touched.
  // Every step is linear in the size of the text (no regex that can backtrack on long runs of spaces).
  function clean(text) {
    var t = String(text)
      .replace(/\r\n?/g, '\n')                                  // CRLF and CR to LF
      .replace(/[\u000B\u000C\u2028\u2029]/g, '\n');            // vertical tab, form feed, line/paragraph separators
    // Other control characters (tab and newline stay) are dropped. If one sits between two
    // non-space characters it becomes a space, so two words are never joined.
    t = t.replace(/[\u0000-\u0008\u000E-\u001F\u007F]+/g, function (m, offset, whole) {
      var before = whole.charAt(offset - 1), after = whole.charAt(offset + m.length);
      return (before && after && !/\s/.test(before) && !/\s/.test(after)) ? ' ' : '';
    });
    var lines = t.split('\n'), out = [], blank = 0;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i], end = line.length;
      while (end > 0 && (line.charCodeAt(end - 1) === 32 || line.charCodeAt(end - 1) === 9)) end--;   // trailing spaces and tabs
      line = line.slice(0, end);
      if (line === '') {
        blank++;
        if (out.length === 0 || blank > 1) continue;            // leading blank lines; 2+ blank lines become one
      } else {
        blank = 0;
      }
      out.push(line);
    }
    while (out.length && out[out.length - 1] === '') out.pop(); // trailing blank lines
    return out.join('\n');
  }

  function countWords(text) {
    var re = /\S+/g, n = 0;
    while (re.exec(text)) n++;
    return n;
  }

  // Add " (2)", " (3)" ... before the extension if the name is taken (ignoring case).
  function uniqueName(name, existing) {
    var taken = {};
    existing.forEach(function (n) { taken[String(n).toLowerCase()] = true; });
    if (!taken[name.toLowerCase()]) return name;
    var dot = name.lastIndexOf('.');
    var base = dot > 0 ? name.slice(0, dot) : name;
    var ext = dot > 0 ? name.slice(dot) : '';
    for (var i = 2; ; i++) {
      var candidate = base + ' (' + i + ')' + ext;
      if (!taken[candidate.toLowerCase()]) return candidate;
    }
  }

  // Full check of file contents. Returns { error } or { text, words, bytes, encoding }.
  function prepare(name, bytes) {
    var pre = checkFile(name, bytes.length);
    if (pre) return { error: pre };
    var d = decode(bytes);
    if (d.binary) {
      return { error: q(name) + ' does not look like plain text, so marginQDA cannot read it. ' + HOW };
    }
    var text = clean(d.text);
    if (!/\S/.test(text)) {
      return { error: q(name) + ' has no words in it, so there is nothing to add. Check that you picked the right file.' };
    }
    return { text: text, words: countWords(text), bytes: bytes.length, encoding: d.encoding };
  }

  var api = {
    MAX_BYTES: MAX_BYTES, extension: extension, checkFile: checkFile, decode: decode, clean: clean,
    countWords: countWords, HOW: HOW, uniqueName: uniqueName, prepare: prepare
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MarginTranscript = api;
})(typeof window !== 'undefined' ? window : globalThis);
