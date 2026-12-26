// SPDX-License-Identifier: AGPL-3.0-only
// Search: finding a word or a phrase in the transcripts. No browser parts here.
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var MAX_LENGTH = 200, MAX_WORDS = 30, AROUND = 60;
  // Accents and the like that are stored after their letter. A match may not stop before one: the accent would be left out.
  var MARKS = '[\\u0300-\\u036F\\u1AB0-\\u1AFF\\u1DC0-\\u1DFF\\u20D0-\\u20FF\\u3099\\u309A\\uFE20-\\uFE2F]';
  // One letter with its accents (a Korean syllable counts as one, and so do the Kirat Rai vowel signs that join).
  var LETTER = /[\u1100-\u115F][\u1160-\u11A7]+[\u11A8-\u11FF]*|[\u{16D63}\u{16D67}]{1,3}|.\p{M}*/gsu;

  function plain(s) { return s.replace(/[\\^$.*+?()[\]{}|\/]/g, '\\$&').replace(/['‘’‚‛ʼ]/g, "['‘’‚‛ʼ]").replace(/["“”„‟]/g, '["“”„‟]'); }
  // Every character that stands for others (é for e and its accent; some Hindi, Bengali and Hebrew letters that are never put together again
  // once taken apart), by the first of those others: [the character, all of them]. Made when first needed. Korean syllables are left to NFC.
  var table = null;
  function composites() {
    if (table) return table;
    table = new Map();
    for (var i = 0; i < 0x30000; i++) {
      if (i === 0xAC00) i = 0xF900;   // past the Korean syllables and the surrogates
      var c = String.fromCodePoint(i), parts = c.normalize('NFD');
      if (parts === c) continue;
      var all = Array.from(parts);
      if (!table.has(all[0])) table.set(all[0], []);
      table.get(all[0]).push([c, all]);
    }
    return table;
  }
  // The list without the characters of `these`, or null if it does not have them all.
  function without(list, these) {
    var rest = list.slice();
    for (var i = 0; i < these.length; i++) {
      var at = rest.indexOf(these[i]);
      if (at < 0) return null;
      rest.splice(at, 1);
    }
    return rest;
  }
  // Every way one letter and its accents (given taken apart) can be stored. No two of the ways match the same text, or the pattern would
  // try them over and over.
  function spelled(letter) {
    var all = Array.from(letter), forms = [letter, letter.normalize('NFC')];
    function build(made, rest, first) {
      if (!rest.length) { if (made.normalize('NFD') === letter) forms.push(made); return; }
      rest.forEach(function (x, i) {
        if (first && i) return;
        build(made + x, rest.slice(0, i).concat(rest.slice(i + 1)));
        (composites().get(x) || []).forEach(function (c) {
          var left = without(rest, c[1]);
          if (left) build(made + c[0], left);
        });
      });
    }
    if (/[^\x00-\x7F]|[;`]/.test(letter) && all.length <= 5) build('', all, true);   // ; and ` can each be stored as a Greek sign too
    var kept = [];
    forms.forEach(function (f) {
      if (!kept.some(function (k) { return new RegExp('^(?:' + plain(k) + ')$', 'iu').test(f); })) kept.push(f);
    });
    return kept;
  }
  function pattern(word) {
    return (word.match(LETTER) || []).map(function (letter) {
      var forms = spelled(letter).map(plain);
      return forms.length > 1 ? '(?:' + forms.join('|') + ')' : forms[0];
    }).join('');
  }

  // What was typed: { error }, or { find(text) }, which gives [start, end, start, end, ...] in the text as it is, in reading order.
  // Capitals do not matter (the text is never lowercased, so no place moves), and any run of spaces and line breaks counts as one space.
  // The pattern is only fixed letters with runs of space between them, and it has a longest length and number of words, so the work grows evenly
  // with the text.
  function finder(typed) {
    var q = String(typed == null ? '' : typed).split(/\s+/).filter(Boolean).join(' ');
    if (!q) return { error: 'Type a word or phrase to find.' };
    if (q.length > MAX_LENGTH) return { error: 'That is too long. Type up to ' + MAX_LENGTH + ' characters.' };
    var words = q.split(' ');
    if (words.length > MAX_WORDS) return { error: 'That is too long. Type up to ' + MAX_WORDS + ' words.' };
    // Any way of storing the letters, or else just as typed: what stands in a transcript is always found by typing it. Two choices for the whole
    // phrase, not for each word, so that a long phrase is not tried over and over.
    var ways = new Set([words.map(function (w) { return pattern(w.normalize('NFD')); }).join('\\s+'), words.map(plain).join('\\s+')]);
    var source = Array.from(ways).join('|');
    return {
      find: function (text) {
        // Whether an accent follows is asked without ignoring capitals: ignoring them, the Greek ι counts as one of the accents (U+0345).
        var re = new RegExp(source, 'giu'), accent = new RegExp(MARKS, 'uy'), out = [], m;
        while ((m = re.exec(text))) {
          accent.lastIndex = re.lastIndex;
          if (accent.test(text)) re.lastIndex = m.index + (text.codePointAt(m.index) > 0xFFFF ? 2 : 1);   // look again from the next character
          else out.push(m.index, re.lastIndex);
        }
        return out;
      }
    };
  }

  // The words around a match, from the lines it is on: { before, after }. Looks no further than AROUND: a transcript can be one very long line.
  function around(text, start, end) {
    var a = Math.max(0, start - AROUND), b = Math.min(text.length, end + AROUND);
    var before = text.slice(a, start), after = text.slice(end, b), n = before.lastIndexOf('\n'), z = after.indexOf('\n'), i;
    if (n >= 0) before = before.slice(n + 1);
    else if (a > 0 && text.charAt(a - 1) !== '\n') {   // cut at a space; writing without spaces is cut between letters
      i = before.indexOf(' ');
      before = '…' + before.slice(i >= 0 ? i + 1 : /^[\uDC00-\uDFFF]/.test(before) ? 1 : 0);
    }
    if (z >= 0) after = after.slice(0, z);
    else if (b < text.length && text.charAt(b) !== '\n') {
      i = after.lastIndexOf(' ');
      after = after.slice(0, i >= 0 ? i : /[\uD800-\uDBFF]$/.test(after) ? -1 : after.length) + '…';
    }
    return { before: before, after: after.replace(/\r$/, '') };
  }

  var api = { finder: finder, around: around };
  if (isNode) module.exports = api; else root.MarginSearch = api;
})(typeof window !== 'undefined' ? window : globalThis);
