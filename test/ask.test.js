// SPDX-License-Identifier: AGPL-3.0-only
// T14: questions about the data. What is asked, checking the passages and the written answer, the log, clearing, and project files.
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('../ask.js');
const G = require('../suggest.js');
const A = require('../ai.js');
const C = require('../coding.js');
const P = require('../project-file.js');
const { createStore, memoryBackend, wordsFrom } = require('../store.js');

const ANNA = 'Interviewer: What did it cost?\n\nAnna: I paid for the bus myself. It was too much for me.\n\nAnna: The food was good.';
const BEN = 'Ben: My school paid for everything. I never saw a bill.';
const Q = 'Where do people talk about cost?';
const cite = (f, words, why) => { const i = f.text.indexOf(words); assert.ok(i >= 0); return { fileId: f.id, file: f.name, start: i, end: i + words.length, text: words, why: why || 'It cost money.' }; };

test('the question stands before and after the words, and both can be taken apart again', () => {
  const p = K.prompt(Q, ANNA + C.WORDS_END + 'more');
  assert.ok(p.startsWith('QUESTION: ' + Q + '\n') && p.includes('END OF TRANSCRIPT\n\nQUESTION: ' + Q));
  assert.equal(C.wordsSent({ prompt: p, ask: 'q1' }), ANNA + C.WORDS_END + 'more', 'a transcript with those words in it is not cut');
  assert.equal(K.questionOf({ prompt: p }), Q);
  assert.equal(K.questionOf({ prompt: 'CODEBOOK: empty' }), '');
  assert.equal(K.cleanQuestion('  Why\n\nthis?  '), 'Why this?');
});

test('passages come from the transcript, never from the AI', () => {
  const r = K.locate(ANNA, 0, ANNA.length, 'QUOTE: "i PAID for the bus myself"\nWHY: She paid.\n\nQUOTE: I paid for the bus myself. It was too much for me.\nWHY: She paid too much.\n\nQUOTE: The bus was free.\nWHY: made up\n\nQUOTE: The food was good.\nCODE: x\nWHY: Food.');
  assert.deepEqual(r.list.map(x => [x.text, x.why]), [['I paid for the bus myself. It was too much for me', 'She paid too much.'], ['The food was good', 'Food.']]);
  assert.equal(r.missing, 1);
  assert.deepEqual(K.read('NONE'), []);
  assert.equal(K.read(Array.from({ length: 30 }, (_, i) => 'QUOTE: number ' + i + '\nWHY: y').join('\n\n')).length, K.MOST);
});

test('a sentence without a real passage of its own is left out, and so is a made-up quote', () => {
  const cites = [{ text: 'I paid for the bus myself.' }, { text: 'My school paid for everything.' }, { text: 'not sent' }];
  const read = a => { const r = K.readAnswer(a, cites, 2); return [r.lines.map(l => l.map(s => s.bits.map(b => b.words.trim() + JSON.stringify(b.cites)).join('|'))), r.dropped]; };
  assert.deepEqual(read('Here is the answer:\n- One person paid alone [1].\n2. **A school paid** [2, 1]\nEveryone was happy.'), [[['One person paid alone.[1]'], ['A school paid[1,2]']], 1]);
  assert.deepEqual(read('Some paid [1]. Others did not. [2]'), [[['Some paid.[1]', 'Others did not.[2]']], 0]);
  assert.deepEqual(read('Nobody liked it [1] except Ben.\nWas it fair [1]?'), [[['Nobody liked it[1]|except Ben.[]'], ['Was it fair?[1]']], 0]);
  assert.deepEqual(read('Both [passages 1-2] and [laughs] more [1][2]'), [[['Both[1,2]|and [laughs] more[]']], 0]);
  // A line is shown whole or not at all: each sentence needs a number of its own.
  for (const bad of ['Every teacher lied about it. Some paid [1].', 'Some paid [1]. Nobody knows why.', 'It was hard [3].', 'It was free [99]. Some paid [1].', '[1] Anna paid. [2] The school paid.',
    'Sie sagte „I paid for the bus“ [1]. Alle Lehrer haben gelogen.', 'It was 5" long [1]. Everyone lied.', 'She said “I paid for the bus [1].']) assert.deepEqual(read(bad)[0], [], bad);
  // A full stop that only shortens a word ends no sentence.
  for (const good of ['People did not trust Dr. Smith [1].', 'It is not true, said Mr. Jones, that he paid [1].', 'They used apps, e.g. Maps, in the U.S. Army [2].', 'It cost money, food, etc. and time [1].']) {
    assert.equal(read(good)[0][0].length, 1, good);
    assert.equal(read(good)[1], 0, good);
  }
  for (const [a, b] of ['“”', '""', '‘’', "''", '«»', '»«', '„“', '””', '「」', '‚‘']) {
    const q = w => a + w + b;
    assert.equal(read('She said ' + q('I paid for the bus') + ' [1].')[1], 0, a + b);
    assert.deepEqual(read('She said ' + q('I paid for the bus') + ' [2].'), [[], 1], a + b + ' is in another passage');
    assert.deepEqual(read('She said ' + q('I cried for the bus') + ' [1].'), [[], 1], a + b + ' is made up');
  }
  assert.deepEqual(K.readAnswer('她说「我没有付钱」[1]。', [{ text: '学校付了钱。' }], 1).lines, []);
  assert.equal(K.readAnswer('她说「学校付了钱」[1]。', [{ text: '学校付了钱。' }], 1).lines.length, 1);
  assert.deepEqual(read('She said “I left. I was fired.” [1]'), [[], 1], 'a quote over two sentences is one');
  assert.equal(read('It isn’t what the others’ school didn’t do [2].')[1], 0, 'an apostrophe is no quote');
  for (const none of ['NONE', 'NONE.', '']) assert.deepEqual(read(none), [[], 0]);
  assert.deepEqual(read('No numbers at all.'), [[], 1]);
});

test('every part has a say in the written answer, as far as there is room', () => {
  const part = (f, n) => Array.from({ length: n }, (_, i) => ({ file: f, start: 100 - i, text: f + i }));
  const all = K.choose([part('a', 6), part('b', 2), []], 1e6, A.tokens);
  assert.equal(all.used, 8);
  assert.deepEqual(all.list.slice(0, 2).map(x => x.text), ['a5', 'a4'], 'in reading order');
  const few = K.choose([part('a', 6), part('b', 2)], 3 * (A.tokens('[100] a: a0') + 1), A.tokens);
  assert.equal(few.used, 3);
  assert.deepEqual(few.list.slice(0, 3).map(x => x.text), ['a1', 'a0', 'b0']);
  assert.equal(few.list.length, 8, 'the others are still shown');
  assert.equal(K.choose(Array.from({ length: 30 }, () => part('a', 6)), 1e6, A.tokens).used, K.MOST_USED);
  assert.deepEqual(K.choose([[], []], 1e6, A.tokens), { list: [], used: 0 });
});

async function setup() {
  const store = createStore(memoryBackend()), project = (await store.create('Ask')).project;
  const add = async (name, text) => { const f = (await store.addFile(project.id, { name, text, words: 5, bytes: 50 })).file; return Object.assign({}, f, { text }); };
  const anna = await add('anna.txt', ANNA), ben = await add('ben.txt', BEN);
  const base = { purpose: 'Answer a question', place: 'computer', provider: 'ollama', model: 'm', sentTo: 'Nowhere.', system: 's' };
  const readPart = async (f, part, response, question = Q, ask = 'q1') => {
    const r = await store.startAiLog(project.id, Object.assign({}, base, { prompt: K.prompt(question, f.text), from: { fileId: f.id, file: f.name, scope: 'file', start: 0, end: f.text.length, ask, part, parts: 2 } }));
    assert.ok(r.entry, r.error);
    return (await store.finishAiLog(r.entry.id, { status: 'done', response })).entry;
  };
  const write = async (cites, response, ask = 'q1') => {
    const r = await store.startAiLog(project.id, Object.assign({}, base, { prompt: K.answerPrompt(Q, cites), answer: { ask, cites, used: cites.length } }));
    return r.error ? r : (await store.finishAiLog(r.entry.id, { status: 'done', response })).entry;
  };
  const files = async () => new Map(await Promise.all((await store.listFiles(project.id)).map(async f => [f.id, await store.getFile(f.id)])));
  const ask = async () => { const q = K.questions(await store.listAiLog(project.id)); return [q, q.length ? K.show(q[0], await files()) : null]; };
  return { store, project, anna, ben, readPart, write, ask };
}

test('a question and its answer are read back from the log', async () => {
  const s = await setup();
  await s.readPart(s.anna, 1, 'QUOTE: I paid for the bus myself.\nWHY: She paid.');
  let [q, r] = await s.ask();
  assert.deepEqual([q[0].question, q[0].parts, r.read, r.list.length, r.lines.length, K.hasAnswer(q[0])], [Q, 2, 1, 1, 0, false], 'stopped half way: what was found is there');
  await s.readPart(s.ben, 2, 'QUOTE: My school paid for everything.\nWHY: He did not pay.');
  await s.write([cite(s.anna, 'I paid for the bus myself'), cite(s.ben, 'My school paid for everything')], 'One person paid [1]. A school paid for another [2].');
  [q, r] = await s.ask();
  assert.deepEqual([q.length, r.read, r.used, r.list.map(x => x.file), r.lines[0].length], [1, 2, 2, ['anna.txt', 'ben.txt'], 2]);   // two sentences on one line
  assert.deepEqual(G.pending(ANNA, s.anna.id, await s.store.listAiLog(s.project.id), [], []).list, [], 'they are not code suggestions');
});

test('nothing is sent about words that are not in the project as they stand', async () => {
  const s = await setup(), c = cite(s.anna, 'I paid for the bus myself');
  assert.match((await s.write([Object.assign({}, c, { text: 'I paid for the car myself' })], 'x [1]')).error, /words of this transcript were changed/);
  await s.store.removeFile(s.ben.id);
  assert.match((await s.write([c, cite(s.ben, 'My school paid')], 'x [1]')).error, /was removed/);
  assert.equal((await s.store.listAiLog(s.project.id)).length, 0);
});

test('what the AI did not do well is still known later on', async () => {
  const s = await setup();
  await s.readPart(s.anna, 1, 'QUOTE: The bus was free.\nWHY: Not there.');
  await s.readPart(s.ben, 2, 'I would rather talk about something else.');
  let [, r] = await s.ask();
  assert.deepEqual([r.read, r.list.length, r.missing, r.unusable], [2, 0, 1, 1]);
  await s.readPart(s.ben, 1, 'NONE.', Q, 'q2');
  const q = K.questions(await s.store.listAiLog(s.project.id)).find(x => x.id === 'q2');
  assert.equal(K.show(q, new Map()).unusable, 0, 'NONE is an answer');
  await s.readPart(s.ben, 1, 'None of this is something I can discuss.', Q, 'q3');
  const f = await s.store.startAiLog(s.project.id, { purpose: 'x', place: 'computer', provider: 'ollama', model: 'm', sentTo: '', system: '', prompt: K.prompt(Q, ANNA), from: { fileId: s.anna.id, file: 'a', scope: 'file', start: 0, end: ANNA.length, ask: 'q3', part: 2, parts: 2 } });
  await s.store.finishAiLog(f.entry.id, { status: 'failed', error: 'Ollama is closed.' });
  r = K.show(K.questions(await s.store.listAiLog(s.project.id)).find(x => x.id === 'q3'), new Map());
  assert.deepEqual([r.read, r.unusable], [1, 2], 'a part that failed was not read');
});

test('when words are corrected or a transcript is removed, the old words are not shown', async () => {
  const s = await setup();
  await s.readPart(s.anna, 1, 'QUOTE: I paid for the bus myself.\nWHY: She paid.');
  await s.write([cite(s.anna, 'I paid for the bus myself'), cite(s.ben, 'My school paid for everything')], 'One person paid [1].\nThe school of Ben paid [1, 2].');
  const [q] = await s.ask();
  const moved = 'New first line.\n\n' + ANNA, r = K.show(q[0], new Map([[s.anna.id, { name: 'anna.txt', text: moved }], [s.ben.id, { name: 'ben.txt', text: 'Ben: [name] paid for it.' }]]));
  assert.equal(moved.slice(r.list[0].start, r.list[0].end), 'I paid for the bus myself', 'found again where it is now');
  assert.deepEqual([r.list[1].gone, r.list[1].text, r.list[1].why], ['words', '', '']);
  assert.deepEqual([r.lines.map(l => l.map(x => x.bits[0].words.trim())), r.old], [[['One person paid.']], 1], 'nor what the answer said about them');
  assert.deepEqual([K.show(q[0], new Map()).lines, K.show(q[0], new Map()).old], [[], 2]);
  assert.deepEqual(K.show(q[0], new Map()).list.map(x => [x.gone, x.text]), [['file', ''], ['file', '']]);
});

test('clearing a removed transcript clears its parts, the whole answer made from it, and a question that quotes it', async () => {
  const s = await setup();
  await s.readPart(s.anna, 1, 'QUOTE: I paid for the bus myself.\nWHY: She paid.');
  await s.readPart(s.ben, 2, 'QUOTE: My school paid for everything.\nWHY: He did not pay.');
  const a = await s.write([cite(s.anna, 'I paid for the bus myself'), cite(s.ben, 'My school paid for everything')], 'One person paid [1]. A school paid [2].');
  await s.readPart(s.ben, 1, 'NONE', 'Who else says I paid for the bus myself?', 'q2');
  assert.deepEqual(wordsFrom(a).map(f => f.name), ['anna.txt', 'ben.txt']);
  assert.deepEqual(await s.store.inAiLog(s.anna.id), { own: 2, quoted: 1 });
  assert.equal((await s.store.removeFile(s.anna.id, true)).cleared, 3);
  const log = await s.store.listAiLog(s.project.id), all = JSON.stringify(log);
  for (const w of ['bus', 'too much', 'She paid', 'One person paid', 'anna.txt']) assert.ok(!all.includes(w), w);
  assert.ok(all.includes('My school paid for everything'), 'the other transcript keeps its own entries');
  const q = log.find(e => e.ask === 'q2');
  assert.equal(q.prompt.split('QUESTION: [removed]').length, 3, 'before and after the words');
  assert.equal(C.wordsSent(q), BEN);
  assert.equal(K.questionOf(log.find(e => e.ask === 'q1' && e.fileId === s.ben.id)), Q, 'an ordinary question stays');
  const shown = K.show(K.questions(log).find(x => x.id === 'q1'), new Map([[s.ben.id, s.ben]]));
  assert.deepEqual([shown.cleared, shown.lines.length, shown.list.map(x => x.text)], [true, 0, ['My school paid for everything']]);
  // Later on, from the log, the same.
  await s.store.removeFile(s.ben.id);
  assert.equal((await s.store.clearLogWords(s.project.id, s.ben.id)).cleared, 2);
  assert.ok(!JSON.stringify(await s.store.listAiLog(s.project.id)).includes('school'));
});

test('questions travel in a project file, version 7, with new ids and links that still fit', async () => {
  const s = await setup();
  await s.readPart(s.anna, 1, 'QUOTE: I paid for the bus myself.\nWHY: She paid.');
  await s.write([cite(s.anna, 'I paid for the bus myself')], 'One person paid [1].');
  const text = P.encode((await s.store.exportProject(s.project.id)).data, '2026-12-22T00:00:00.000Z').text;
  assert.equal(JSON.parse(text).version, 7);
  const two = createStore(memoryBackend()), p = (await two.importProject((await P.decodeAsync(text)).data)).project;
  const log = await two.listAiLog(p.id), file = (await two.listFiles(p.id)).find(f => f.name === 'anna.txt'), a = log.find(e => e.cites);
  assert.equal(a.cites[0].fileId, file.id);
  assert.ok(log.every(e => e.ask === a.ask && e.ask !== 'q1'));
  const r = K.show(K.questions(log)[0], new Map([[file.id, await two.getFile(file.id)]]));
  assert.deepEqual([r.lines.length, r.list[0].text], [1, 'I paid for the bus myself']);
  for (const bad of [e => { e.used = 9; }, e => { e.cites[0].text = ''; }, e => { e.cites[0].end = 0; }, e => { delete e.cites; }, e => { e.cites = []; e.used = 0; }, e => { e.ask = '<b>'; }, e => { e.cleared = '2026'; }]) {
    const d = JSON.parse(text); bad(d.aiLog.find(e => e.cites));
    assert.ok((await P.decodeAsync(JSON.stringify(d))).error, String(bad));
  }
  const d = JSON.parse(text); d.aiLog.find(e => e.part).part = 3;
  assert.ok((await P.decodeAsync(JSON.stringify(d))).error);
  // Cleared, it still opens.
  await s.store.removeFile(s.anna.id, true);
  assert.ok((await P.decodeAsync(P.encode((await s.store.exportProject(s.project.id)).data, '2026-12-22T00:00:00.000Z').text)).data);
});

test('a question leaves the list and comes back, and the log keeps every word', async () => {
  const s = await setup();
  await s.readPart(s.anna, 1, 'QUOTE: I paid for the bus myself.\nWHY: She paid.');
  await s.write([cite(s.anna, 'I paid for the bus myself')], 'One person paid [1].');
  await s.readPart(s.ben, 1, 'NONE', 'Another?', 'q2');
  const before = await s.store.listAiLog(s.project.id), off = async st => K.questions(await st.store.listAiLog(st.project.id)).filter(q => q.unlisted).map(q => q.question);
  assert.deepEqual(await s.store.listQuestion(s.project.id, 'q1', false), {});
  assert.deepEqual(await off(s), [Q]);
  const now = await s.store.listAiLog(s.project.id);
  assert.deepEqual(now.map(e => { const n = Object.assign({}, e); delete n.unlisted; return n; }), before, 'nothing else changed');
  // It travels in a project file, version 9.
  const text = P.encode((await s.store.exportProject(s.project.id)).data, '2026-12-22T00:00:00.000Z').text;
  assert.equal(JSON.parse(text).version, 9);
  const two = createStore(memoryBackend()), p = (await two.importProject((await P.decodeAsync(text)).data)).project;
  assert.deepEqual(await off({ store: two, project: p }), [Q]);
  for (const bad of [e => { e.unlisted = 'yes'; }, e => { delete e.ask; delete e.part; delete e.parts; }]) {
    const d = JSON.parse(text); bad(d.aiLog.find(e => e.part && e.unlisted));
    assert.ok((await P.decodeAsync(JSON.stringify(d))).error, String(bad));
  }
  // With a recording that was left out as well, it is version 10, and both come back.
  const both = JSON.parse(text);
  both.version = 10;
  both.files.push({ id: 'rec', projectId: both.project.id, name: 'talk.wav', kind: 'audio', mime: 'audio/wav', duration: 60, bytes: 9, added: '2026-12-22T00:00:00.000Z', missing: true, print: '0123456789abcdef' });
  const opened = await P.decodeAsync(JSON.stringify(both));
  assert.equal(opened.error, undefined);
  const three = createStore(memoryBackend()), p3 = (await three.importProject(opened.data)).project, again = (await P.encodeAsync((await three.exportProject(p3.id)).data)).text;
  assert.deepEqual([await off({ store: three, project: p3 }), (await three.listFiles(p3.id)).filter(f => f.missing).map(f => f.name), JSON.parse(again).version], [[Q], ['talk.wav'], 10]);
  assert.equal((await P.decodeAsync(again)).error, undefined);
  for (const v of [0, -1, 1.5, '9', null]) assert.ok((await P.decodeAsync(JSON.stringify(Object.assign({}, both, { version: v })))).error, 'version ' + v);
  // Clearing a removed transcript still reaches it.
  await two.removeFile((await two.listFiles(p.id)).find(f => f.name === 'anna.txt').id, true);
  assert.ok(!JSON.stringify(await two.listAiLog(p.id)).includes('bus'));
  assert.deepEqual(await s.store.listQuestion(s.project.id, 'q1', true), {});
  assert.deepEqual(await s.store.listAiLog(s.project.id), before);
  assert.equal(JSON.parse(P.encode((await s.store.exportProject(s.project.id)).data).text).version, 7);
  assert.ok((await s.store.listQuestion(s.project.id, 'nope', false)).error);
  assert.ok((await s.store.listQuestion('nope', 'q1', false)).error);
});

test('a made-up log cannot freeze the page', () => {
  const t = 'a b '.repeat(3e5), from = Date.now(), quote = 'QUOTE: ' + 'a b '.repeat(900) + 'c\nWHY: x\n\n';
  const reads = Array.from({ length: 300 }, (_, i) => ({ id: 'a' + i, ask: 'q', part: i + 1, parts: 300, fileId: 'f', file: 'f', start: 0, end: t.length, status: 'done', created: '1', provider: 'x', model: 'm', prompt: K.prompt('Q', t), response: quote.repeat(6) }));
  K.show(K.questions(reads)[0], new Map([['f', { name: 'f', text: t }]]));
  K.readAnswer('['.repeat(1e5) + '"'.repeat(1e5), [{ text: 'x' }], 1);
  for (const a of ['[1]'.repeat(2e5), 'a [1]. '.repeat(1e5), '‘a'.repeat(1e5), '"a [1]. '.repeat(1e5)]) K.readAnswer(a, [{ text: 'x' }], 1);
  assert.ok(Date.now() - from < 15000, 'took ' + (Date.now() - from) + ' ms');
});
