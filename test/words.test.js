// SPDX-License-Identifier: AGPL-3.0-only
// T11b: finding every place where a word is spelled wrong, changing them all, and putting them back.
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../words.js');
const C = require('../coding.js');
const S = require('../speech.js');
const { createStore, memoryBackend } = require('../store.js');

const found = (text, words, now) => W.finder(words, now)(text).map(m => [m.was, m.now, m.start]);
const marksOf = text => { const out = []; let t = 0; S.tokens(text, 0, text.length).forEach(([a, b]) => { out.push(a, b, t, t + 400); t += 500; }); return out; };

test('whole words are found, whatever their capitals', () => {
  assert.deepEqual(found('Kuiya, the kuiya. KUIYA\'s Kuiyas akuiya "Kuiya" Cahuilla', ['kuiya'], 'Cahuilla').map(x => x[2]), [0, 11, 18, 41]);
  assert.deepEqual(found('Cahuilla and cahuilla', ['Cahuilla'], 'Cahuilla').map(x => x[0]), ['cahuilla'], 'what is right already is left out');
  assert.deepEqual(found('San Manuel or San  Manuel, San', ['San', 'San Manuel'], 'X').map(x => x[0]), ['San Manuel', 'San  Manuel', 'San'], 'the longest one first');
  assert.deepEqual(found('San Manuela', ['San', 'San Manuel'], 'X').map(x => x[0]), ['San']);
  assert.deepEqual(found('There and there.', ['there'], 'their').map(x => x[1]), ['Their', 'their'], 'a capital stays');
  assert.deepEqual(found('a.b axb (a.b)', ['a.b'], 'c').map(x => x[2]), [0, 9], 'signs are plain signs');
  assert.deepEqual(found('Kwi’na and Kwi\'na', ['kwi\'na'], 'x').length, 2);
  assert.deepEqual(found('Mene\u0301ndez Men\u00e9ndez', ['Men\u00e9ndez'], 'X').length, 2, 'both ways to write an accent');
  assert.deepEqual(found('Mene\u0301', ['Mene'], 'X'), [], 'not without its accent');
  assert.deepEqual(found('他是王小明的朋友', ['王小明'], '王晓明').map(x => x[2]), [2]);
  assert.deepEqual(found('😀Kuiya😀', ['Kuiya'], 'x').map(x => x[2]), [2]);
});

test('what is typed is checked', () => {
  assert.deepEqual(W.spellings(' Kuiya \r\n\nkuiya\n San   Manuel').words, ['Kuiya', 'San Manuel']);
  for (const bad of ['', ' \n ', '...', 'x'.repeat(101), Array.from({ length: 31 }, (_, i) => 'w' + i).join('\n')]) assert.ok(W.spellings(bad).error, bad.slice(0, 10));
  assert.deepEqual(W.correct('  A \n B '), { word: 'A B' });
  for (const bad of ['', ' ', '-', 'x'.repeat(101)]) assert.ok(W.correct(bad).error);
});

test('the words around a match come from its own line', () => {
  const t = 'One line.\n\nHe is Kuiya, he said.\n\nLast.', m = W.finder(['Kuiya'], 'x')(t)[0];
  assert.deepEqual(W.around(t, m), { before: 'He is ', after: ', he said.' });
  const long = 'word '.repeat(50) + 'Kuiya' + ' word'.repeat(50), a = W.around(long, W.finder(['Kuiya'], 'x')(long)[0]);
  assert.ok(a.before.startsWith('…word') && a.after.endsWith('word…') && a.before.length < 70);
  assert.deepEqual(W.around('Kuiya', { start: 0, end: 5 }), { before: '', after: '' });
});

test('codes, memos and times stay on their words, and the way back gives the same text', () => {
  const text = 'The Kuiya people, San Manuel.\n\nKuiya!';
  const r = W.apply(text, marksOf(text), [{ start: 4, end: 9 }, { start: 5, end: 7 }, { start: 10, end: 16 }, { start: 0, end: text.length }, { start: 18, end: 21 }], [],
    [{ start: 4, end: 9, now: 'Cahuilla' }, { start: 18, end: 28, now: 'Yuhaaviatam' }, { start: 31, end: 36, now: 'Desert Cahuilla' }]);
  assert.equal(r.text, 'The Cahuilla people, Yuhaaviatam.\n\nDesert Cahuilla!');
  assert.deepEqual(r.codings.map(c => c.text), ['Cahuilla', 'Cahuilla', 'people', r.text, 'Yuhaaviatam']);
  const words = [];
  for (let i = 0; i < r.marks.length; i += 4) words.push([r.text.slice(r.marks[i], r.marks[i + 1]), r.marks[i + 2], r.marks[i + 3]]);
  assert.deepEqual(words, [['The', 0, 400], ['Cahuilla', 500, 900], ['people,', 1000, 1400], ['Yuhaaviatam.', 1500, 2400], ['Desert', 2500, 2700], ['Cahuilla!', 2700, 2900]]);
  assert.ok(S.checkMarks(r.marks, r.text.length));
  assert.equal(W.apply(r.text, null, [], [], r.back).text, text);
});

test('any set of changes keeps the times in order and the other words where they are', () => {
  let seed = 7; const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let k = 0; k < 400; k++) {
    const text = Array.from({ length: 12 }, () => ['aa', 'b-aa', 'aa,', 'cc', '中aa', 'aa aa', 'dd\n\nee'][rnd(7)]).join(' '), marks = marksOf(text).filter((_, i) => (Math.floor(i / 4) * 7 + k) % 5);
    const edits = W.finder(['aa'], ['x', 'longer', 'two words'][k % 3])(text).filter(() => rnd(3));
    const cc = [...text.matchAll(/cc/g)].map(m => ({ start: m.index, end: m.index + 2 })), r = W.apply(text, marks, cc, [], edits);
    assert.ok(S.checkMarks(r.marks, r.text.length), JSON.stringify([text, edits, r.marks]));
    assert.ok(r.codings.every(c => c.text === 'cc'));
    assert.equal(W.apply(r.text, null, [], [], r.back).text, text);
  }
});

test('a place that already reads right is left out', () => {
  const at = (w, now, t) => W.finder([w], now)(t).map(m => m.start);
  assert.deepEqual(at('Manuel', 'San Manuel', 'Manuel. San Manuel, SAN MANUEL and Manuel'), [0, 35]);
  assert.deepEqual(at('Kuiya', 'Kuiya people', 'Kuiya people. Kuiya'), [14]);
  assert.deepEqual(at('cahuilla', 'Cahuilla', 'cahuilla'), [0]);
  assert.deepEqual(at('Ana', 'Ana M', 'Ana Martinez, Ana M'), [0]);
  assert.deepEqual(at('Kuiya', 'a Kuiya', 'Maria Kuiya, a Kuiya'), [6]);
});

test('one very long line is quick too', () => {
  const text = 'the Kuiya people said it. '.repeat(80000), t = Date.now(), m = W.finder(['Kuiya'], 'Cahuilla')(text);
  m.forEach(x => W.around(text, x));
  assert.ok(Date.now() - t < 2000, 'took ' + (Date.now() - t));
  assert.deepEqual(W.around('ab\nc Kuiya d\nef', { start: 5, end: 10 }), { before: 'c ', after: ' d' });
});

test('a very long transcript is quick', () => {
  const text = 'the Kuiya people said it. '.repeat(400000), t = Date.now(), m = W.finder(['Kuiya', 'Korea'], 'Cahuilla')(text);
  assert.equal(m.length, 400000);
  W.apply(text, null, [], [], m);
  W.finder(['a b'], 'c')('a' + ' '.repeat(2e6));
  assert.ok(Date.now() - t < 5000, 'took ' + (Date.now() - t));
});

const ONE = 'Mark: I met a Kuiya elder.\n\nMark: The Korea people. A kuiya word.', TWO = 'Ana: Kuiya is a language.';
async function setup() {
  const store = createStore(memoryBackend()), p = (await store.create('Words')).project, rec = { recordingId: null, model: 'tiny', language: 'en' };
  const add = async (name, text, timing) => (await store.addFile(p.id, Object.assign({ name, text, words: C.wordsIn(text, 0, text.length), bytes: text.length }, timing ? { timing } : {}))).file;
  const made = await store.addTranscript(p.id, 'x', { name: 'one', text: ONE, marks: marksOf(ONE), model: 'tiny', language: 'en', unlinked: 'gone.mp3' });
  const one = made.file, two = await add('two.txt', TWO), code = (await store.createCode(p.id, 'People')).code;
  const tag = async (f, text, words, n = 0) => { let at = -1; for (let i = 0; i <= n; i++) at = text.indexOf(words, at + 1); return (await store.addCodings(p.id, f.id, [code.id], { start: at, end: at + words.length })); };
  await tag(one, ONE, 'Kuiya elder'); await tag(one, ONE, 'Korea'); await tag(two, TWO, 'Kuiya');
  await store.setPassageMemo(p.id, one.id, ONE.indexOf('Korea'), ONE.indexOf('Korea') + 5, 'Not Korea!');
  const plan = async (words, now) => Promise.all([one, two].map(async f => { const t = (await store.getFile(f.id)).text; return { fileId: f.id, length: t.length, edits: W.finder(words, now)(t).map(m => ({ start: m.start, end: m.end, was: m.was, now: m.now })) }; }));
  const all = async () => JSON.parse(JSON.stringify({ files: await Promise.all([one, two].map(f => store.getFile(f.id))), codings: (await store.listCodings(p.id)).sort((a, b) => a.id < b.id ? -1 : 1), memos: await store.listPassageMemos(one.id) }));
  return { store, p, one, two, code, tag, plan, all };
}

test('one name spelled three ways is corrected in two transcripts, and Undo puts every one back', async () => {
  const s = await setup(), before = await s.all(), r = await s.store.fixWords(s.p.id, await s.plan(['Kuiya', 'Korea'], 'Cahuilla'));
  assert.ok(r.undo);
  const now = await s.all();
  assert.deepEqual(now.files.map(f => f.text), [ONE.replace(/Kuiya|Korea|kuiya/g, 'Cahuilla'), TWO.replace('Kuiya', 'Cahuilla')]);
  assert.deepEqual(now.codings.map(c => c.text).sort(), ['Cahuilla', 'Cahuilla', 'Cahuilla elder']);
  assert.deepEqual(now.memos.map(m => [m.text, m.memo]), [['Cahuilla', 'Not Korea!']]);
  assert.equal(now.files[0].bytes, Buffer.byteLength(now.files[0].text));
  assert.ok(!(await s.store.exportProject(s.p.id)).error);
  assert.equal((await s.store.undoFixWords(r.undo)).error, undefined);
  assert.deepEqual(await s.all(), before);
  assert.equal((await s.store.undoFixWords(r.undo)).over, true, 'once only');
});

test('Undo keeps the codes and memos that were added, changed or removed since', async () => {
  const s = await setup(), r = await s.store.fixWords(s.p.id, await s.plan(['Kuiya', 'Korea'], 'Cahuilla'));
  const text = (await s.store.getFile(s.two.id)).text;
  await s.tag(s.two, text, 'Cahuilla is a language');
  const gone = (await s.store.listCodings(s.p.id)).find(c => c.text === 'Cahuilla elder');
  await s.store.removeCodings([gone.id]);
  const m = (await s.store.listPassageMemos(s.one.id))[0];
  await s.store.setPassageMemo(s.p.id, s.one.id, m.start, m.end, 'Changed.');
  assert.equal((await s.store.undoFixWords(r.undo)).error, undefined);
  const now = await s.all();
  assert.deepEqual(now.files.map(f => f.text), [ONE, TWO]);
  assert.deepEqual(now.codings.map(c => c.text).sort(), ['Korea', 'Kuiya', 'Kuiya is a language']);
  assert.deepEqual(now.memos.map(x => [x.text, x.memo]), [['Korea', 'Changed.']]);
});

test('Undo gives every word its own time again, also after two changes', async () => {
  const s = await setup(), before = await s.all();
  const a = await s.store.fixWords(s.p.id, (await s.plan(['Kuiya elder', 'Korea people'], 'Yuhaaviatam')).filter(x => x.edits.length));
  const between = await s.all();
  const b = await s.store.fixWords(s.p.id, await s.plan(['Yuhaaviatam', 'Kuiya', 'language'], 'San Manuel people'));
  assert.ok(a.undo && b.undo);
  assert.equal((await s.store.undoFixWords(b.undo)).error, undefined);
  assert.deepEqual(await s.all(), between);
  assert.equal((await s.store.undoFixWords(a.undo)).error, undefined);
  assert.deepEqual(await s.all(), before);
});

test('two codes that become one are two again after Undo', async () => {
  const s = await setup();
  await s.tag(s.two, TWO, 'uiya');   // part of the word: it becomes the same passage as the whole word
  const before = await s.all(), r = await s.store.fixWords(s.p.id, await s.plan(['Kuiya'], 'Cahuilla'));
  assert.equal((await s.all()).codings.filter(c => c.fileId === s.two.id).length, 1);
  await s.store.undoFixWords(r.undo);
  assert.deepEqual(await s.all(), before);
});

test('if one transcript changed meanwhile, none is changed, and none is put back', async () => {
  const s = await setup(), plan = await s.plan(['Kuiya', 'Korea'], 'Cahuilla');
  await s.store.editLine(s.one.id, 0, 'Mark: I met a Kuiya elder.', 'Mark: I met one Kuiya elder.');
  const before = await s.all();
  assert.ok((await s.store.fixWords(s.p.id, plan)).error);
  assert.deepEqual(await s.all(), before);
  const r = await s.store.fixWords(s.p.id, await s.plan(['Kuiya'], 'Cahuilla'));
  await s.store.editLine(s.one.id, 0, 'Mark: I met one Cahuilla elder.', 'Mark: I met two Cahuilla elders.');
  const later = await s.all();
  assert.equal((await s.store.undoFixWords(r.undo)).over, true);
  assert.deepEqual(await s.all(), later);
  assert.ok((await s.store.fixWords('nope', await s.plan(['Mark'], 'Marc'))).error, 'only in its own project');
});
