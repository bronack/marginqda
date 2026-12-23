// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const S = require('../speech.js');
const C = require('../coding.js');

const R = 100;   // a small sample rate keeps the tests quick
function noise(seconds, rate) {
  const a = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < a.length; i++) a[i] = 0.3 * Math.sin(i * 1.7);
  return a;
}
function checkChunks(samples, rate) {
  const list = S.chunks(samples, rate);
  let at = 0;
  for (const [a, b] of list) {
    assert.equal(a, at);
    assert.ok(b > a && b - a <= 28 * rate, 'at most 28 s');
    at = b;
  }
  assert.equal(at, samples.length);
  if (list.length > 1) for (const [a, b] of list) assert.ok(b - a >= 2 * rate, 'at least 2 s');
  return list;
}

test('chunks cover everything, at most 28 s each, with no short tail', () => {
  assert.deepEqual(S.chunks(new Float32Array(0), R), []);
  assert.deepEqual(S.chunks(new Float32Array(50), R), [[0, 50]]);
  assert.equal(checkChunks(noise(28, R), R).length, 1);
  for (const seconds of [28.01, 28.5, 29, 30, 30.01, 48, 56.4, 57, 84.1, 600]) checkChunks(noise(seconds, R), R);
});

test('chunks are cut at the quietest stretch between 20 and 28 s', () => {
  const a = noise(60, R);
  a.fill(0, 23 * R, 24 * R);
  const cut = checkChunks(a, R)[0][1];
  assert.ok(cut >= 23 * R && cut <= 24 * R, String(cut));
});

test('near silence and a constant offset are quiet; a short sound is not', () => {
  const a = new Float32Array(32000);
  assert.ok(S.isQuiet(a, 0, a.length));
  a.fill(0.2);
  assert.ok(S.isQuiet(a, 0, a.length));
  a.set(noise(0.2, 16000), 20000);
  assert.ok(!S.isQuiet(a, 0, a.length));
  assert.ok(S.isQuiet(a, 0, 16000));
});

const words = (s, gap) => s.split(' ').map((w, i) => ({ text: ' ' + w, t0: i * (gap || 0.5), t1: i * (gap || 0.5) + 0.4 }));

function checkBuilt(b) {
  assert.ok(S.checkMarks(b.marks, b.text.length));
  for (const line of b.text ? b.text.split('\n\n') : []) assert.ok(line && line === line.trim() && !line.includes('\n') && line.length <= 400);
}

test('build makes lines at sentence ends, pauses and 400 characters', () => {
  const b = S.build(words('Well this is a fairly long first sentence right here. Short. Then more.'));
  checkBuilt(b);
  assert.deepEqual(b.text.split('\n\n'), ['Well this is a fairly long first sentence right here.', 'Short. Then more.']);
  const paused = S.build([{ text: 'one', t0: 0, t1: 0.5 }, { text: 'two', t0: 1.7, t1: 2 }, { text: 'three', t0: 3.1, t1: 3.3 }]);
  assert.equal(paused.text, 'one\n\ntwo three');
  const long = S.build(words(Array.from({ length: 300 }, (_, i) => 'w' + i).join(' '), 0.1));
  checkBuilt(long);
  assert.ok(long.text.split('\n\n').length > 3);
});

test('build cleans words, handles missing times and unspaced scripts', () => {
  const b = S.build([{ text: '  Hello\n there ', t0: 1, t1: 2 }, { text: '   ', t0: 2, t1: 2 }, { text: ',', t0: 1.5, t1: null },
    { text: ' world', t0: null, t1: undefined }, { text: ' well', t0: 3, t1: 3.2 }, { text: '-known', t0: 3.2, t1: 3.4 }]);
  checkBuilt(b);
  assert.equal(b.text, 'Hello there, world well-known');
  assert.equal(S.build([{ text: '今日', t0: 0, t1: 1 }, { text: 'は', t0: 1, t1: 1.2 }, { text: '。', t0: 1.2, t1: 1.3 }]).text, '今日は。');
  assert.deepEqual(S.build([]), { text: '', marks: [] });
});

test('a group repeated more than 4 times in a row is kept once; 4 times is kept', () => {
  assert.equal(S.build(words('no no no no')).text, 'no no no no');
  // A removed loop leaves a gap in time, which may start a new line.
  const said = text => S.build(words(text)).text.split('\n\n').join(' ');
  assert.equal(said('so no no no no no then'), 'so no then');
  const loop = 'thank you for watching. '.repeat(20).trim();
  assert.equal(said('Bye. ' + loop + ' End'), 'Bye. thank you for watching. End');
  const eight = 'a b c d e f g h';
  assert.equal(said(Array(6).fill(eight).join(' ')), eight);
});

test('loop removal stays quick on a long transcript', () => {
  const list = words(Array.from({ length: 30000 }, (_, i) => 'w' + (i % 97)).join(' '));
  const began = Date.now();
  checkBuilt(S.build(list));
  assert.ok(Date.now() - began < 2000);
});

test('reading the marks: line times, time at a place', () => {
  const b = S.build([{ text: 'one', t0: 1, t1: 1.5 }, { text: 'two', t0: 3, t1: 3.5 }]);
  assert.deepEqual(S.lineTimes(b.text, b.marks), [1000, 3000]);
  assert.equal(S.timeAt(b.marks, 0), 1000);
  assert.equal(S.timeAt(b.marks, 4), 1000);
  assert.equal(S.timeAt(b.marks, 99), 3000);
  assert.equal(S.timeAt([], 0), null);
});

test('checkMarks refuses anything out of order or out of range', () => {
  assert.ok(S.checkMarks([0, 3, 0, 5, 4, 7, 5, 9], 7));
  for (const bad of [null, [0, 3, 0], [0, 0, 0, 1], [0, 8, 0, 1], [-1, 3, 0, 1], [0, 3, 0, 1.5], [0, 3, 5, 4],
    [0, 3, 0, 5, 2, 7, 5, 9], [0, 3, 0, 5, 4, 7, 4, 9], ['0', 3, 0, 1]]) assert.ok(!S.checkMarks(bad, 7), JSON.stringify(bad));
});

// ---- editing ----
const sample = () => S.build(words('the cat sat on the theory of a big bad dog.'));
const code = (b, phrase, more) => {
  const start = b.text.indexOf(phrase);
  return Object.assign({ start, end: start + phrase.length, text: phrase }, more);
};
function edit(b, newLine, codings, memos) {
  return S.editLine(b.text, b.marks, codings || [], 0, b.text.indexOf('\n\n') < 0 ? b.text.length : b.text.indexOf('\n\n'), newLine, memos);
}
function checkEdit(r) {
  assert.ok(S.checkMarks(r.marks, r.text.length), JSON.stringify(r));
  for (const c of r.codings.concat(r.memos)) assert.equal(c.text, r.text.slice(c.start, c.end));
}

test('a correction keeps coded words and their times', () => {
  const b = sample();
  const r = edit(b, 'the cats sat on the theory of a big bad dog.', [code(b, 'the cat'), code(b, 'theory'), code(b, 'sat on')], [code(b, 'big bad dog')]);
  checkEdit(r);
  assert.deepEqual(r.codings.map(c => c.text), ['the cats', 'theory', 'sat on']);
  assert.equal(r.memos[0].text, 'big bad dog');
  assert.equal(r.marks.length, b.marks.length);
  assert.deepEqual(r.marks.filter((_, i) => i % 4 > 1), b.marks.filter((_, i) => i % 4 > 1));
});

test('deleting or adding a word does not cut the word after it', () => {
  const b = sample();
  const r = edit(b, 'the cat sat on theory of a big bad dog.', [code(b, 'theory')]);
  checkEdit(r);
  assert.equal(r.codings[0].text, 'theory');
  const added = edit(b, 'the cat sat on the the theory of a very big bad dog.', [code(b, 'theory'), code(b, 'big')]);
  checkEdit(added);
  assert.deepEqual(added.codings.map(c => c.text), ['theory', 'big']);
  assert.equal(added.marks.length / 4, b.marks.length / 4 + 2);
});

test('two fixes on one line leave the coded words between them alone', () => {
  const b = sample();
  const r = edit(b, 'a cat sat on the theory of a big bad hound.', [code(b, 'theory'), code(b, 'sat on')]);
  checkEdit(r);
  assert.deepEqual(r.codings.map(c => c.text), ['theory', 'sat on']);
  assert.deepEqual(r.marks.filter((_, i) => i % 4 > 1), b.marks.filter((_, i) => i % 4 > 1));
});

test('replaced words share the old time; covering codes take the new words', () => {
  const b = sample();
  const r = edit(b, 'the small brown cat sat on the theory of a big bad dog.', [code(b, 'the cat sat')]);
  checkEdit(r);
  assert.equal(r.codings[0].text, 'the small brown cat sat');
  const swap = edit(b, 'the cat sat on the theory of a hound.', [code(b, 'big bad dog.')]);
  checkEdit(swap);
  assert.equal(swap.codings[0].text, 'hound.');
  assert.deepEqual(swap.confirm, [{ what: 'code', before: 'big bad dog.', after: 'hound.' }]);
  assert.equal(swap.marks[swap.marks.length - 2], b.marks[8 * 4 + 2]);
  assert.equal(swap.marks[swap.marks.length - 1], b.marks[b.marks.length - 1]);
});

test('an edit that would leave a code or memo with no words is refused', () => {
  const b = sample();
  assert.deepEqual(edit(b, 'the cat sat on the theory of a big dog.', [code(b, 'bad')]), { refused: 'coding', what: 'code' });
  assert.deepEqual(edit(b, 'the cat sat on the theory of a big dog.', [], [code(b, 'bad')]), { refused: 'coding', what: 'memo' });
  assert.deepEqual(edit(b, '   '), { refused: 'blank' });
  assert.deepEqual(edit(b, 'a\nb'), { refused: 'newline' });
  assert.deepEqual(S.editLine(b.text, b.marks, [], 1, 5, 'x'), { refused: 'range' });
  assert.equal(edit(b, b.text).unchanged, true);
});

test('emoji are never cut in half', () => {
  const b = S.build(words('so 😀 then'));
  const r = edit(b, 'so 😂 then', [code(b, '😀')]);
  checkEdit(r);
  assert.equal(r.codings[0].text, '😂');
});

// Random edits of whole words, compared with a simple model: each old word either survives or not.
test('random edits before, inside and after codes and memos match a simple model', () => {
  let seed = 7;
  const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648, (seed >> 8) % n);
  for (let round = 0; round < 1500; round++) {
    let id = 0;
    const make = () => Array.from({ length: 3 + rnd(8) }, () => 'w' + (id++) + 'x');
    const lines = [make(), make(), make()];
    const text = lines.map(l => l.join(' ')).join('\n\n');
    const marks = [];
    let at = 0;
    lines.forEach(l => { l.forEach(w => { marks.push(at, at + w.length, marks.length * 100, marks.length * 100 + 50); at += w.length + 1; }); at += 1; });
    const all = [].concat(...lines);
    const span = () => { const a = rnd(all.length), b = a + rnd(Math.min(4, all.length - a)); return [all[a], all[b]]; };
    const range = ([first, last]) => { const s = text.indexOf(first), e = text.indexOf(last) + last.length; return { start: s, end: e, text: text.slice(s, e), first, last }; };
    const codings = Array.from({ length: rnd(4) }, () => range(span()));
    const memos = Array.from({ length: rnd(3) }, () => range(span()));
    const which = rnd(3), line = lines[which].slice();
    const from = rnd(line.length), gone = line.splice(from, rnd(3), ...Array.from({ length: rnd(3) }, () => 'n' + (id++) + 'y'));
    if (!line.length) continue;
    const start = text.indexOf(lines[which][0]), end = start + lines[which].join(' ').length;
    const r = S.editLine(text, marks, codings, start, end, line.join(' '), memos);
    const newAll = [].concat(...lines.map((l, i) => i === which ? line : l));
    const lost = c => all.slice(all.indexOf(c.first), all.indexOf(c.last) + 1).every(w => gone.includes(w));
    if (r.refused) {
      assert.ok(codings.concat(memos).some(lost), 'refused only when a passage loses all its words: ' + JSON.stringify([text, line, codings, memos]));
      continue;
    }
    checkEdit(r);
    assert.equal(r.text.split(/\s+/).join(' '), newAll.join(' '));
    assert.equal(r.marks.length / 4, newAll.length);
    newAll.forEach((w, i) => assert.equal(r.text.slice(r.marks[i * 4], r.marks[i * 4 + 1]), w));
    r.codings.concat(r.memos).forEach((c, i) => {
      const was = codings.concat(memos)[i];
      for (const w of all.slice(all.indexOf(was.first), all.indexOf(was.last) + 1)) {
        if (!gone.includes(w)) assert.ok(c.text.includes(w), 'kept word ' + w + ' in ' + c.text);
      }
    });
  }
});

test('time left, estimate and recommendation', () => {
  assert.equal(S.fmtLeft(10), 'less than a minute left');
  assert.equal(S.fmtLeft(65), 'about 1 minute left');
  assert.equal(S.fmtLeft(120), 'about 2 minutes left');
  assert.equal(S.fmtLeft(4200), 'about 1 hour 10 minutes left');
  assert.equal(S.fmtLeft(7200), 'about 2 hours left');
  assert.equal(S.fmtLeft(null), '');
  assert.equal(S.estimate(600, 10), 60);
  assert.equal(S.estimate(600, 0), null);
  assert.equal(S.recommend({ gpu: true, maxBuffer: 4e9, memoryGB: 8 }).id, 'small');
  assert.equal(S.recommend({ gpu: true, maxBuffer: 256e6, memoryGB: 8 }).id, 'base');
  assert.equal(S.recommend({ gpu: true, maxBuffer: 4e9, memoryGB: 4 }).id, 'base');
  assert.equal(S.recommend({ gpu: false, memoryGB: 8 }).id, 'base');
  assert.equal(S.recommend({ gpu: false, memoryGB: 2 }).id, 'tiny');
  assert.equal(S.recommend({ gpu: false, memoryGB: 8, freeBytes: 6e7 }).id, 'tiny');
  assert.equal(S.recommend({ gpu: false, memoryGB: 8, freeBytes: 1e6 }).id, null);
  assert.equal(S.recommend({ gpu: false, memoryGB: 8, freeBytes: 0, installed: ['base:cpu'] }).id, 'base');
  assert.equal(S.recommend({ gpu: true, fp16: true, maxBuffer: 4e9, memoryGB: 8, freeBytes: 1e12 }).id, 'small');
  assert.equal(C.paragraphs('a\n\nb').length, 2);
});

// ---- where a code lands after a correction (fix round 1) ----

// Correct a one-line transcript, with one code on `phrase` (its first whole-word occurrence).
function fix(line, phrase, newLine) {
  const start = (' ' + line + ' ').search(new RegExp('(?<![\\p{L}\\p{N}])' + phrase.replace(/[.?]/g, '\\$&') + '(?![\\p{L}\\p{N}])', 'u')) - 1;
  assert.ok(start >= 0, phrase);
  const marks = [];
  line.replace(/\S+/g, (w, at) => marks.push(at, at + w.length, marks.length, marks.length));
  const r = S.editLine(line, marks, [{ id: 'c', start, end: start + phrase.length, text: phrase }], 0, line.length, newLine, []);
  return r.refused ? r : { code: r.codings[0].text, confirm: r.confirm };
}
const asks = (before, after) => [{ what: 'code', before, after }];

test('a code follows a corrected word, whole, with no question', () => {
  assert.deepEqual(fix('I study there.', 'study', 'we stay there.'), { code: 'stay', confirm: undefined });
  assert.deepEqual(fix('I felt stuck.', 'stuck', 'I felt uck.'), { code: 'uck', confirm: undefined });
  assert.deepEqual(fix('I felt stuck.', 'stuck', 'I felt stick?'), { code: 'stick', confirm: undefined });
  assert.deepEqual(fix('I felt stuck.', 'stuck.', 'I felt lost!'), { code: 'lost!', confirm: undefined });
  assert.deepEqual(fix('the cat sat', 'cat', 'the cats sat'), { code: 'cats', confirm: undefined });
});

test('a coded passage keeps the words that survived; punctuation does not count', () => {
  assert.deepEqual(fix('I had been teaching there.', 'been teaching', 'I had been a teacher there.'), { code: 'been a teacher', confirm: undefined });
  assert.deepEqual(fix('so — it was loud', '— it was', 'so — we left loud'), { code: '— we left', confirm: asks('— it was', '— we left') });
});

test('a coded passage with none of its words left as they were is asked about first', () => {
  assert.deepEqual(fix('I study there.', 'I study', 'we stay there.'), { code: 'we stay', confirm: asks('I study', 'we stay') });
  assert.deepEqual(fix('had been working.', 'had been working.', 'We laughed.'), { code: 'We laughed.', confirm: asks('had been working.', 'We laughed.') });
  assert.deepEqual(fix('I had been working.', 'working', 'I had been at it.'), { code: 'at it', confirm: asks('working', 'at it') });
  assert.deepEqual(fix('I cannot go', 'cannot', 'I can not go'), { code: 'can not', confirm: asks('cannot', 'can not') });
  assert.equal(fix('one two three', 'one two three', 'four five six').confirm.length, 1, 'a wholly rewritten sentence');
  assert.deepEqual(fix('the big bad dog', 'bad', 'the big dog'), { refused: 'coding', what: 'code' }, 'nothing left to cover');
});

test('passages in scripts written without spaces can start inside a run of letters', () => {
  for (const [name, text] of [['Lao', 'ສະບາຍດີ'], ['Burmese', 'မင်္ဂလာပါ'], ['Thai', 'สวัสดี'], ['Chinese', '你好世界']]) {
    const built = S.build([{ text: ' ' + text.slice(0, 3), t0: 0, t1: 1 }, { text: text.slice(3), t0: 1, t1: 2 }]);
    assert.equal(built.text, text, name + ' words are joined with no space');
    const r = S.editLine(text + 'x', [0, text.length + 1, 0, 1], [{ id: 'c', start: 0, end: 1, text: text[0] }], 0, text.length + 1, text + 'y', []);
    assert.equal(r.codings[0].start, 0, name);
    assert.ok(r.codings[0].end < 4, name + ' the code stays on its own letters: ' + r.codings[0].text);
  }
});

test('a passage follows the words when another window has changed several lines', () => {
  const was = 'the cat sat\n\na big dog ran\n\nthe end', now = 'the little cat sat\n\na big hound ran\n\nthe end';
  const at = (text, p) => ({ start: text.indexOf(p), end: text.indexOf(p) + p.length });
  assert.deepEqual(S.movePassage(was, now, at(was, 'dog ran')), at(now, 'hound ran'));
  assert.deepEqual(S.movePassage(was, now, at(was, 'the end')), at(now, 'the end'));
  assert.equal(S.movePassage(was, 'the cat sat\n\na ran\n\nthe end', at(was, 'big dog')), null);
});

// Passages that start and end on word edges, one stretch of words replaced, compared with a model made word by word.
test('random corrections put codes and memos where a simple model says', () => {
  let seed = 11;
  const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648, (seed >> 8) % n);
  for (let round = 0; round < 3000; round++) {
    let id = 0;
    const make = () => Array.from({ length: 3 + rnd(8) }, () => 'w' + (id++) + 'x' + ['', '', '.', ','][rnd(4)]);
    const lines = [make(), make(), make()];
    const text = lines.map(l => l.join(' ')).join('\n\n');
    const marks = [];
    text.replace(/\S+/g, (w, at) => marks.push(at, at + w.length, marks.length, marks.length));
    const all = [].concat(...lines);
    const which = rnd(3), line = lines[which];
    const from = rnd(line.length), gone = line.slice(from, from + rnd(4));
    const ins = Array.from({ length: rnd(2) ? gone.length : rnd(4) }, () => 'n' + (id++) + 'y');
    const newLine = line.slice(0, from).concat(ins, line.slice(from + gone.length));
    if (!newLine.length || !(gone.length || ins.length)) continue;
    const newAll = [].concat(...lines.map((l, i) => i === which ? newLine : l));
    const codings = Array.from({ length: 1 + rnd(3) }, (_, i) => {
      const a = rnd(all.length), b = a + rnd(Math.min(4, all.length - a));
      const s = text.indexOf(all[a]), e = text.indexOf(all[b]) + all[b].length;
      return { id: 'c' + i, start: s, end: e, text: text.slice(s, e), words: all.slice(a, b + 1) };
    });
    // The model: a word that stays is itself; with as many new words as old, the nth takes the nth's place.
    let lost = false;
    const asked = [];
    const want = codings.map(c => {
      const kept = c.words.filter(w => !gone.includes(w));
      const hit = c.words.filter(w => gone.includes(w));
      const images = kept.concat(gone.length === ins.length ? hit.map(w => ins[gone.indexOf(w)]) : hit.length ? ins : []);
      const single = c.words.length === 1 && gone.length === ins.length;
      const partly = gone.length !== ins.length && ins.length > 0 && hit.length > 0 && hit.length < gone.length;
      if (!images.length) { lost = true; return null; }
      const places = images.map(w => newAll.indexOf(w));
      const covered = newAll.slice(Math.min(...places), Math.max(...places) + 1);
      if (partly || (!kept.length && !single)) asked.push(covered);
      // No replaced word is ever dropped from a passage.
      if (hit.length && ins.length) (gone.length === ins.length ? hit.map(w => ins[gone.indexOf(w)]) : ins).forEach(w => assert.ok(covered.includes(w)));
      return covered;
    });
    const start = text.indexOf(line[0]), end = start + line.join(' ').length;
    const r = S.editLine(text, marks, codings, start, end, newLine.join(' '), []);
    const say = JSON.stringify([text, newLine, codings.map(c => c.text)]);
    assert.equal(!!r.refused, lost, say);
    if (lost) continue;
    checkEdit(r);
    r.codings.forEach((c, i) => {
      assert.deepEqual(c.text.split(/\s+/).map(w => w.replace(/[.,]$/, '')), want[i].map(w => w.replace(/[.,]$/, '')), say);
      assert.ok(c.start === 0 || /\s/.test(r.text[c.start - 1]), 'starts on a word: ' + say);
      assert.ok(c.end === r.text.length || !/[\p{L}\p{N}]/u.test(r.text[c.end]), 'ends on a word: ' + say);
    });
    assert.equal((r.confirm || []).length, new Set(asked.map((a, i) => (r.confirm || [])[i] && r.confirm[i].before + '|' + r.confirm[i].after)).size, say);
    assert.equal(!!r.confirm, asked.length > 0, say);
  }
});

test('a word corrected into more or fewer words stays in the passage it was in', () => {
  for (const [line, phrase, next, want] of [
    ['We ate alot', 'We ate alot', 'We ate a lot', 'We ate a lot'],
    ['We ate alot and left', 'ate alot', 'We ate a lot and left', 'ate a lot'],
    ['Everyday I woke up tired', 'Everyday I woke up tired', 'Every day I woke up tired', 'Every day I woke up tired'],
    ['I never wanted to quitit', 'I never wanted to quitit', 'I never wanted to quit it', 'I never wanted to quit it'],
    ['The end was a cross road', 'was a cross road', 'The end was a crossroad', 'was a crossroad']]) {
    assert.deepEqual(fix(line, phrase, next), { code: want, confirm: undefined }, line);
    const s = line.indexOf(phrase), moved = S.movePassage(line, next, { start: s, end: s + phrase.length });
    assert.equal(next.slice(moved.start, moved.end), want, 'a memo not saved yet: ' + line);
  }
});

test('a replaced stretch only partly inside a passage is asked about; words added beside it stay outside', () => {
  assert.deepEqual(fix('it was a cross road then', 'was a cross', 'it was a crossroad then'), { code: 'was a crossroad', confirm: asks('was a cross', 'was a crossroad') });
  assert.equal(S.movePassage('a cross road', 'a crossroad', { start: 0, end: 7 }), null, 'its memo draft goes to the whole line, with a note');
  assert.deepEqual(fix('I felt sad today', 'felt sad', 'I felt sad and lost today'), { code: 'felt sad', confirm: undefined });
  assert.deepEqual(fix('I felt sad today', 'felt sad', 'I really felt sad today'), { code: 'felt sad', confirm: undefined });
});
