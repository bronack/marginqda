// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const C = require('../coding.js');

// ---- paragraphs and the offset map ----
test('paragraphs cut at blank lines and keep exact offsets into the text', () => {
  const t = 'one two\nstill one\n\nsecond\n\n\nthird';
  const ps = C.paragraphs(t);
  assert.deepEqual(ps.map(p => t.slice(p.start, p.end)), ['one two\nstill one', 'second', '\nthird']);
  // every paragraph is exactly the text at its offsets, and the pieces between are only the two line breaks
  assert.equal(ps[1].start, ps[0].end + 2);
});
test('an empty text is one empty paragraph; paraIndexAt finds the paragraph for an offset', () => {
  assert.deepEqual(C.paragraphs(''), [{ start: 0, end: 0 }]);
  const t = 'aa\n\nbbb\n\nc';
  const ps = C.paragraphs(t);
  assert.equal(C.paraIndexAt(ps, 0), 0);
  assert.equal(C.paraIndexAt(ps, 1), 0);
  assert.equal(C.paraIndexAt(ps, 4), 1);
  assert.equal(C.paraIndexAt(ps, 7), 1);
  assert.equal(C.paraIndexAt(ps, 9), 2);
  assert.equal(C.paraIndexAt(ps, 99), 2);
});

test('drawing pieces paragraph by paragraph rebuilds the text, and each piece start is its true offset', () => {
  const t = 'Alpha beta gamma.\nDelta.\n\nEpsilon zeta eta theta.\n\niota';
  const items = [{ id: 'a', start: 6, end: 30 }, { id: 'b', start: 11, end: 20 }, { id: 'c', start: 40, end: 52 }];
  let rebuilt = '';
  const ps = C.paragraphs(t);
  ps.forEach((p, i) => {
    if (i) rebuilt += '\n\n';
    C.segmentize(p.start, p.end, items).forEach(seg => {
      assert.equal(t.slice(seg.start, seg.end), t.slice(seg.start, seg.end));
      assert.ok(seg.start >= p.start && seg.end <= p.end && seg.start < seg.end);
      rebuilt += t.slice(seg.start, seg.end);
    });
  });
  assert.equal(rebuilt, t);
});

// ---- trimming a selection ----
test('trimRange cuts spaces and line breaks off both ends', () => {
  const t = '  hello world \n\n';
  const r = C.trimRange(t, 0, t.length);
  assert.equal(t.slice(r.start, r.end), 'hello world');
});
test('trimRange gives null for an empty or all-space selection', () => {
  assert.equal(C.trimRange('a   b', 1, 4), null);
  assert.equal(C.trimRange('abc', 2, 2), null);
});
test('trimRange accepts a backwards range and clamps to the text', () => {
  const r = C.trimRange('hello', 99, -5);
  assert.deepEqual(r, { start: 0, end: 5 });
});
test('trimRange never splits an emoji', () => {
  const t = 'a 😀 b';   // a, space, emoji (two units), space, b
  const mid = C.trimRange(t, 3, 5);   // starts inside the emoji
  assert.equal(t.slice(mid.start, mid.end), '😀');
  const cut = C.trimRange(t, 2, 3);   // ends inside the emoji
  assert.equal(t.slice(cut.start, cut.end), '😀');
});

// ---- sentences ----
test('sentences split after . ! ? and keep quotes with them', () => {
  const t = 'It was fine. Really? Yes! "Maybe," she said. Done...';
  const s = C.sentences(t).map(x => t.slice(x.start, x.end));
  assert.deepEqual(s, ['It was fine.', 'Really?', 'Yes!', '"Maybe," she said.', 'Done...']);
});
test('sentences also end at a line break, and never include the spaces around them', () => {
  const t = 'Interviewer: How are you\nMaria: Fine.   Thanks.\n\n  Last one';
  const s = C.sentences(t).map(x => t.slice(x.start, x.end));
  assert.deepEqual(s, ['Interviewer: How are you', 'Maria: Fine.', 'Thanks.', 'Last one']);
});
test('a dot inside a number or a name does not end a sentence', () => {
  const t = 'It cost 3.5 dollars. Fine.';
  assert.deepEqual(C.sentences(t).map(x => t.slice(x.start, x.end)), ['It cost 3.5 dollars.', 'Fine.']);
});
test('sentences of empty or blank text are none', () => {
  assert.deepEqual(C.sentences(''), []);
  assert.deepEqual(C.sentences(' \n\n '), []);
});
test('sentences cover only text, in order, without overlap', () => {
  const t = 'A b. C d! E f?\n\nG h. i j';
  const s = C.sentences(t);
  for (let i = 0; i < s.length; i++) {
    assert.ok(s[i].start < s[i].end);
    assert.ok(!C.isSpace(t.charCodeAt(s[i].start)) && !C.isSpace(t.charCodeAt(s[i].end - 1)));
    if (i) assert.ok(s[i].start >= s[i - 1].end);
  }
});
test('sentenceAt finds the sentence for an offset, and the next one for a gap', () => {
  const t = 'One. Two. Three.';
  const s = C.sentences(t);
  assert.equal(C.sentenceAt(s, 0), 0);
  assert.equal(C.sentenceAt(s, 3), 0);
  assert.equal(C.sentenceAt(s, 4), 1);   // the space after "One."
  assert.equal(C.sentenceAt(s, 6), 1);
  assert.equal(C.sentenceAt(s, 99), 2);
  assert.equal(C.sentenceAt([], 3), -1);
});
test('sentences of a 50,000-word text take well under a second', () => {
  const t = Array.from({ length: 5000 }, (_, i) => 'Word' + i + ' is here and there, ok. ').join('').repeat(1);
  const big = t + t + t + t + t + t + t + t + t + t;
  const t0 = Date.now();
  const s = C.sentences(big);
  assert.equal(s.length, 50000);
  assert.ok(Date.now() - t0 < 1000, 'took ' + (Date.now() - t0));
});

// ---- words ----
test('word moves go by whole words', () => {
  const t = 'one  two three';
  assert.equal(C.nextWordEnd(t, 3), 8);       // after "two"
  assert.equal(C.nextWordEnd(t, 8), 14);
  assert.equal(C.nextWordEnd(t, 14), 14);     // nothing left
  assert.equal(C.prevWordEnd(t, 14, 0), 8);
  assert.equal(C.prevWordEnd(t, 8, 0), 3);
  assert.equal(C.prevWordEnd(t, 3, 0), 0);
  assert.equal(C.prevWordEnd(t, 8, 5), 5);    // never below the minimum
});
test('wordsIn counts words in a range', () => {
  assert.equal(C.wordsIn('a bb  ccc d', 0, 11), 4);
  assert.equal(C.wordsIn('a bb  ccc d', 2, 4), 1);
  assert.equal(C.wordsIn('   ', 0, 3), 0);
});

// ---- splitting into pieces for overlaps ----
test('no items: one piece for the whole range', () => {
  assert.deepEqual(C.segmentize(0, 10, []), [{ start: 0, end: 10, ids: [] }]);
  assert.deepEqual(C.segmentize(5, 5, [{ id: 'a', start: 0, end: 9 }]), []);
});
test('one item splits the range in three', () => {
  assert.deepEqual(C.segmentize(0, 10, [{ id: 'a', start: 3, end: 6 }]), [
    { start: 0, end: 3, ids: [] }, { start: 3, end: 6, ids: ['a'] }, { start: 6, end: 10, ids: [] }]);
});
test('overlapping items split at every edge and list every id that covers a piece', () => {
  const segs = C.segmentize(0, 10, [{ id: 'a', start: 1, end: 7 }, { id: 'b', start: 4, end: 9 }]);
  assert.deepEqual(segs, [
    { start: 0, end: 1, ids: [] }, { start: 1, end: 4, ids: ['a'] }, { start: 4, end: 7, ids: ['a', 'b'] },
    { start: 7, end: 9, ids: ['b'] }, { start: 9, end: 10, ids: [] }]);
});
test('a nested item sits inside the bigger one, and items with the same range both show', () => {
  const segs = C.segmentize(0, 12, [{ id: 'a', start: 0, end: 12 }, { id: 'b', start: 3, end: 5 }, { id: 'c', start: 3, end: 5 }]);
  assert.deepEqual(segs.map(s => s.ids.join('')), ['a', 'abc', 'a']);
});
test('items outside the range are ignored and edges are clipped', () => {
  const segs = C.segmentize(10, 20, [{ id: 'a', start: 0, end: 5 }, { id: 'b', start: 5, end: 12 }, { id: 'c', start: 18, end: 40 }]);
  assert.deepEqual(segs, [
    { start: 10, end: 12, ids: ['b'] }, { start: 12, end: 18, ids: [] }, { start: 18, end: 20, ids: ['c'] }]);
});
test('segmentize agrees with a slow check on random overlaps', () => {
  let seed = 7;
  const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let round = 0; round < 300; round++) {
    const items = [];
    for (let k = rnd(8); k > 0; k--) { const a = rnd(60), b = a + 1 + rnd(30); items.push({ id: 'i' + items.length, start: a, end: b }); }
    const lo = rnd(20), hi = lo + 1 + rnd(60);
    const segs = C.segmentize(lo, hi, items);
    assert.equal(segs[0].start, lo);
    assert.equal(segs[segs.length - 1].end, hi);
    segs.forEach((s, i) => {
      assert.ok(s.start < s.end);
      if (i) assert.equal(s.start, segs[i - 1].end);
      for (let x = s.start; x < s.end; x++) {
        const want = items.filter(it => it.start <= x && x < it.end).map(it => it.id);
        assert.deepEqual(s.ids, want, 'at ' + x);
      }
    });
  }
});
test('segmentize handles 500 items on a long range quickly', () => {
  const items = Array.from({ length: 500 }, (_, i) => ({ id: 'k' + i, start: i * 900, end: i * 900 + 3000 }));
  const t0 = Date.now();
  const segs = C.segmentize(0, 500 * 900 + 3000, items);
  assert.ok(segs.length > 500);
  assert.ok(Date.now() - t0 < 500);
});
test('overlapping() finds codings that touch a range', () => {
  const list = [{ start: 0, end: 5 }, { start: 5, end: 9 }, { start: 8, end: 12 }];
  assert.equal(C.overlapping(list, 5, 8).length, 1);
  assert.equal(C.overlapping(list, 4, 9).length, 3);
});

// ---- code names ----
test('a code name is trimmed and spaces are tidied', () => {
  assert.deepEqual(C.checkCodeName('  Fear   of \t failure ', []), { name: 'Fear of failure' });
});
test('an empty code name gets a kind message', () => {
  assert.match(C.checkCodeName('   ', []).error, /type a name for the code/);
  assert.match(C.checkCodeName(null, []).error, /type a name/);
});
test('a code name that is already used is refused, ignoring case, and the message shows the existing spelling', () => {
  const r = C.checkCodeName('FEAR', [{ name: 'Fear' }]);
  assert.match(r.error, /already have a code called "Fear"/);
  assert.ok(C.checkCodeName('Fears', [{ name: 'Fear' }]).name);
});
test('code names match across accents written two ways', () => {
  assert.ok(C.checkCodeName('Café', [{ name: 'Café' }]).error);
});
test('a very long code name is refused kindly', () => {
  assert.match(C.checkCodeName('x'.repeat(81), []).error, /80 characters or fewer/);   // reworded from "letters": the limit counts characters
  assert.ok(C.checkCodeName('x'.repeat(80), []).name);
});

// ---- counts and wording ----
test('counts come from the codings', () => {
  const list = [{ codeId: 'a' }, { codeId: 'b' }, { codeId: 'a' }];
  assert.deepEqual(C.countByCode(list), { a: 2, b: 1 });
  assert.deepEqual(C.countByCode([]), {});
});
test('shorten keeps short text and cuts long text at a word with an ellipsis', () => {
  assert.equal(C.shorten('a\n b', 10), 'a b');
  const s = C.shorten('word '.repeat(100), 20);
  assert.ok(s.length <= 21 && s.endsWith('…'));
});
test('joinNames makes a plain list', () => {
  assert.equal(C.joinNames(['A']), 'A');
  assert.equal(C.joinNames(['A', 'B']), 'A and B');
  assert.equal(C.joinNames(['A', 'B', 'C']), 'A, B and C');
});

test('the name limit counts characters as people see them, not UTF-16 units', () => {
  assert.ok(C.checkCodeName('\uD83D\uDE00'.repeat(80), []).name, '80 emoji are 160 units but 80 characters');
  assert.match(C.checkCodeName('\uD83D\uDE00'.repeat(81), []).error, /80 characters/);
});
test('snapToWords widens a cut word to the whole word and stops at spaces', () => {
  const t = 'A cafe would be nice too.';
  const r = C.snapToWords(t, 9, 18);   // starts inside "would", ends inside "nice"
  assert.equal(t.slice(r.start, r.end), 'would be nice');
  assert.deepEqual(C.snapToWords(t, 2, 6), { start: 2, end: 6 });   // already whole words
  assert.deepEqual(C.snapToWords('abc def', 0, 7), { start: 0, end: 7 });
});
test('snapToWords never crosses a paragraph break or the ends of the text', () => {
  const t = 'end of one\n\nstart of two';
  const r = C.snapToWords(t, 7, 14);   // "ne" ... "st" of the next paragraph
  assert.equal(t.slice(r.start, r.end), 'one\n\nstart');
  assert.deepEqual(C.snapToWords('word', 1, 3), { start: 0, end: 4 });
  assert.deepEqual(C.snapToWords('word', -5, 99), { start: 0, end: 4 });
});

// ---- fix round 2: text without spaces, and long tokens ----
test('Chinese, Japanese and Thai are never widened: two characters stay two characters', () => {
  const zh = '我今天去了图书馆因为那里很安静所以我喜欢那里';
  const a = zh.indexOf('安静');
  assert.deepEqual(C.snapToWords(zh, a, a + 2), { start: a, end: a + 2 });
  assert.deepEqual(C.snapToWords(zh, 3, 9), { start: 3, end: 9 });
  const ja = 'これは静かな図書館ですとても好きです';
  const b = ja.indexOf('静か');
  assert.deepEqual(C.snapToWords(ja, b, b + 2), { start: b, end: b + 2 });
  const kana = ja.indexOf('とても');
  assert.deepEqual(C.snapToWords(ja, kana + 1, kana + 2), { start: kana + 1, end: kana + 2 });
  const th = 'ฉันชอบห้องสมุดเพราะที่นั่นเงียบสงบมาก';
  assert.deepEqual(C.snapToWords(th, 5, 9), { start: 5, end: 9 });
});
test('a Latin word next to Chinese is not widened into the Chinese either', () => {
  const t = 'hello安静world';
  assert.deepEqual(C.snapToWords(t, 6, 8), { start: 6, end: 12 });   // the cut is in "world": it widens to the right, not left into the Chinese
});
test('a cut word inside a URL widens to its own piece, not the whole address', () => {
  const t = 'see https://example.com/path/page?x=1 now';
  const a = t.indexOf('xample');
  const r = C.snapToWords(t, a, a + 6);
  assert.equal(t.slice(r.start, r.end), 'example');
});
test('a cut word before a dash widens to the word, not "more\u2014and"', () => {
  const t = 'we want more\u2014and better things';
  const a = t.indexOf('or');
  const r = C.snapToWords(t, a, a + 2);
  assert.equal(t.slice(r.start, r.end), 'more');
  const u = 'a well-known thing';
  const b = u.indexOf('ell-kn');
  const r2 = C.snapToWords(u, b, b + 6);
  assert.equal(u.slice(r2.start, r2.end), 'well-known');   // each end widens to its own word
});
test('a run longer than 30 characters is not a word: the selection stays exact', () => {
  const t = 'x ' + 'a'.repeat(100) + ' y';
  assert.deepEqual(C.snapToWords(t, 40, 60), { start: 40, end: 60 });
  const ok = 'x ' + 'a'.repeat(30) + ' y';
  assert.deepEqual(C.snapToWords(ok, 10, 20), { start: 2, end: 32 });
  const over = 'x ' + 'a'.repeat(40) + ' y';   // the word runs 2..42; from 34 it is 32 back (too far) and 2 forward (fine)
  assert.deepEqual(C.snapToWords(over, 34, 40), { start: 34, end: 42 });
});
test('snapping a huge text without spaces is quick', () => {
  const t = 'a'.repeat(5000000);
  const t0 = Date.now();
  assert.deepEqual(C.snapToWords(t, 2500000, 2500100), { start: 2500000, end: 2500100 });
  assert.ok(Date.now() - t0 < 100);
});
test('snapping never takes in a space and never splits an emoji', () => {
  const t = 'it\u2019s \uD83D\uDE00fine\uD83D\uDE00 ok';
  const r = C.snapToWords(t, 1, 3);
  assert.equal(t.slice(r.start, r.end), 'it\u2019s');
  const f = t.indexOf('in');
  const r2 = C.snapToWords(t, f, f + 2);
  assert.equal(t.slice(r2.start, r2.end), 'fine');
});
test('sentences end at full-width stops with no space after them', () => {
  const t = '今天很安静。我喜欢\uFF01真的吗\uFF1F好';
  assert.deepEqual(C.sentences(t).map(x => t.slice(x.start, x.end)), ['今天很安静。', '我喜欢\uFF01', '真的吗\uFF1F', '好']);
  const q = '他说「好。」然后走了。';
  assert.deepEqual(C.sentences(q).map(x => q.slice(x.start, x.end)), ['他说「好。」', '然后走了。']);
});

test('passages are counted once each, however many codes they have', () => {
  assert.equal(C.countPassages([]), 0);
  assert.equal(C.countPassages([
    { fileId: 'f', codeId: 'a', start: 0, end: 5 },
    { fileId: 'f', codeId: 'b', start: 0, end: 5 },
    { fileId: 'f', codeId: 'a', start: 0, end: 6 },
    { fileId: 'f', codeId: 'a', start: 10, end: 20 },
    { fileId: 'g', codeId: 'a', start: 10, end: 20 }
  ]), 4);
});
