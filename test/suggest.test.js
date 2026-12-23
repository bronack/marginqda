// SPDX-License-Identifier: AGPL-3.0-only
// T13: AI suggests codes. What is asked, reading the answer, checking quotes against the transcript, and what is left to decide.
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../suggest.js');
const A = require('../ai.js');
const C = require('../coding.js');
const P = require('../project-file.js');
const { createStore, memoryBackend } = require('../store.js');

const TEXT = 'Interviewer: How did it go?\n\nMaria: I almost cried. I thought, “okay, it’s not just me.”\n\nMaria: Put all the due dates in one place. That is my big dream.\n\nMaria: Maarrênga’twich is the word my grandmother used.';
const at = q => { const r = G.find(TEXT, G.letters(TEXT, 0, TEXT.length), q); return r && TEXT.slice(r.start, r.end); };

test('a quote is found whatever the AI did to capitals, spaces and punctuation', () => {
  assert.equal(at('I ALMOST cried! I thought "okay, it\'s not just me"'), 'I almost cried. I thought, “okay, it’s not just me');
  assert.equal(at('due dates   in\none place'), 'due dates in one place');
  assert.equal(at('Maarrênga\'twich is the word'.normalize('NFD')), 'Maarrênga’twich is the word');
  assert.equal(at('Put all the due dates ... my big dream'), 'Put all the due dates in one place. That is my big dream');
});
test('a quote that is not there, or is too short to mean one place, is thrown away', () => {
  for (const q of ['I cried a lot', 'I almost laughed. I thought, okay', 'Maarrenga\'twich is the word', 'cried', '', '...', 'my big dream ... I almost cried', 'the due dates in two places']) assert.equal(at(q), null, q);
});
test('a quote does not start or end inside a word, and the place it was taken from comes first', () => {
  const t = 'I was unable to finish the work. I do not know. Later I was able to finish the work. I do not know.', m = G.letters(t, 0, t.length);
  assert.equal(G.find(t, m, 'able to finish the work').start, t.indexOf('able to', 20));
  assert.equal(G.find(t, m, 'able to finish the wor'), null);
  assert.equal(G.find(t, m, 'I do not know', 40).start, t.lastIndexOf('I do'));
  assert.equal(G.find(t, m, 'I do not know', 0).start, t.indexOf('I do'));
  const zh = '我觉得在那里工作的第一年非常困难但是很有意思';
  for (const q of ['工作的第一年非常困难', '非常困难。']) assert.ok(G.find(zh, G.letters(zh, 0, zh.length), q), q);
});
test('a made-up file cannot freeze the page', () => {
  const t = 'a'.repeat(1e6), q = 'a'.repeat(1900) + 'b' + 'a'.repeat(1900), from = Date.now();
  const log = Array.from({ length: 200 }, (_, i) => ({ id: 'a' + i, fileId: 'f', scope: 'file', start: i % 2 ? 0 : 5, end: 9, status: 'done', created: '1', prompt: G.prompt('', t.slice(i % 7)), response: `QUOTE: ${q}\nCODE: x\nWHY: y` }));
  assert.equal(G.pending(t, 'f', log, [], []).list.length, 0);
  assert.ok(Date.now() - from < 15000, 'took ' + (Date.now() - from) + ' ms');
});
test('an emoji is never cut in half', () => {
  const t = 'They said yes to me 🎉🎉 and I was happy';
  const r = G.find(t, G.letters(t, 0, t.length), 'yes to me 🎉🎉');
  assert.equal(t.slice(r.start, r.end), 'yes to me 🎉🎉');
});

test('answers are read in the shapes AIs give, and broken blocks are left out', () => {
  const got = G.read('Here are my suggestions:\n\n**QUOTE:** "I almost cried."\n**CODE:** Relief.\n**WHY:** She feels less alone.\n\n2. QUOTE: Put all the due dates\nin one place.\nCODE: One place for dates\nREASON: She asks for it.\nCODE: Clear deadlines\nWHY: Same words.\n\nQUOTE: no code here\nWHY: nothing\n\nQUOTE: cut off\nCODE: Half', false);
  assert.deepEqual(got.map(x => [x.quote, x.code, x.why]), [
    ['I almost cried.', 'Relief', 'She feels less alone.'],
    ['Put all the due dates\nin one place.', 'One place for dates', 'She asks for it.'],
    ['Put all the due dates\nin one place.', 'Clear deadlines', 'Same words.']]);
  assert.deepEqual(G.read('NONE', false), []);
  assert.deepEqual(G.read('CODE: Relief\nWHY: a\n\nCODE: Hope (new)\nWHY: b', true).map(x => x.code), ['Relief', 'Hope']);
  assert.deepEqual(G.read('CODE: ' + 'x'.repeat(81) + '\nWHY: a', true), []);
  assert.deepEqual(G.read('constructor: x\n__proto__: y\nCODE: A\nWHY: b', true).length, 1);
});

test('the codebook is cut to fit, and says how much was left out', () => {
  const codes = Array.from({ length: 200 }, (_, i) => ({ name: 'Code number ' + i, description: 'What it means '.repeat(10) }));
  const all = G.codebook(codes, 1e6, A.tokens), some = G.codebook(codes, 500, A.tokens);
  assert.ok(all.left === 0 && all.text.includes('What it means'));
  assert.ok(some.left > 0 && some.left < 200 && A.tokens(some.text) <= 500 && !some.text.includes('What it means'));
  assert.match(G.codebook([], 100, A.tokens).text, /empty/);
  const words = 'Words\n\nTRANSCRIPT:\nmore';   // the transcript may hold the mark itself
  assert.equal(G.wordsOf(G.prompt(some.text, words)), words);
});

test('parts cover every word once, fit the room, and end at a paragraph or a sentence', () => {
  const para = 'Speaker: ' + 'This is one sentence about work. '.repeat(20);
  const text = Array(30).fill(para.trim()).join('\n\n') + '\n\n' + 'no end here '.repeat(900) + '\n\n' + '字'.repeat(3000) + '😀'.repeat(800);
  const ps = G.parts(text, 0, text.length, 700, A.tokens);
  ps.forEach((p, i) => { assert.ok(A.tokens(text.slice(p.start, p.end)) <= 700); if (i) assert.equal(text.slice(ps[i - 1].end, p.start).trim(), ''); });
  assert.equal(ps[0].start, 0); assert.equal(ps[ps.length - 1].end, text.length);
  ps.forEach(p => assert.ok(!/[\uDC00-\uDFFF]/.test(text.charAt(p.start)) && !/[\uD800-\uDBFF]/.test(text.charAt(p.end - 1))));
  assert.ok(/[.]$/.test(text.slice(ps[0].start, ps[0].end)));
  const some = G.parts(text, 700, 1300, 700, A.tokens);
  assert.ok(some[0].start >= 700 && some[some.length - 1].end <= 1300);
});
test('long text is worked through quickly', () => {
  const text = 'A plain sentence that goes on for a while. '.repeat(100000), t = Date.now();
  G.parts(text, 0, text.length, 3000, A.tokens);
  G.find(text, G.letters(text, 0, text.length), 'a sentence that is not there at all');
  assert.ok(Date.now() - t < 8000, 'took ' + (Date.now() - t));
});

test('one end of a passage moves by a sentence and stops at the edges', () => {
  const t = 'One is here. Two is here. Three is here.', s = C.sentences(t), show = r => t.slice(r.start, r.end);
  let r = { start: 13, end: 16 };   // "Two"
  assert.equal(show(r = G.moveEdge(s, r, 'end', 1)), 'Two is here.');
  assert.equal(show(r = G.moveEdge(s, r, 'start', -1)), 'One is here. Two is here.');
  assert.equal(show(G.moveEdge(s, r, 'start', -1)), 'One is here. Two is here.');
  assert.equal(show(r = G.moveEdge(s, r, 'end', 1)), t);
  assert.equal(show(r = G.moveEdge(s, r, 'start', 1)), 'Two is here. Three is here.');
  assert.equal(show(r = G.moveEdge(s, r, 'end', -1)), 'Two is here.');
  assert.equal(show(G.moveEdge(s, r, 'end', -1)), 'Two is here.');
});

// ---------- with the store ----------

const ANSWER = 'QUOTE: I almost cried.\nCODE: Relief\nWHY: She is not alone.\n\nQUOTE: Put all the due dates in one place.\nCODE: Clear dates\nWHY: She asks for it.\n\nQUOTE: I love exams.\nCODE: Exams\nWHY: Made up.';
async function setup(answer = ANSWER, scope = 'file', range = [0, TEXT.length]) {
  let n = 0;
  const store = createStore(memoryBackend(), () => new Date(1e12 + n++).toISOString());
  const project = (await store.create('Study')).project;
  const file = (await store.addFile(project.id, { name: 'maria.txt', text: TEXT, words: 40, bytes: 300 })).file;
  const s = { store, project, file };
  s.request = async (a = answer, sc = scope, r = range) => {
    const e = await store.startAiLog(project.id, { purpose: 'Suggest', place: 'computer', provider: 'ollama', model: 'm', sentTo: '', system: 's',
      prompt: G.prompt('CODEBOOK: empty.', TEXT.slice(r[0], r[1])), from: { fileId: file.id, file: file.name, scope: sc, start: r[0], end: r[1] } });
    return (await store.finishAiLog(e.entry.id, { status: 'done', response: a })).entry;
  };
  s.left = async () => { const f = await store.getFile(file.id); return G.pending(f.text, file.id, await store.listAiLog(project.id), await store.listCodes(project.id), await store.listFileCodings(file.id)); };
  s.as = (x, more) => Object.assign({ name: x.code, start: x.start, end: x.end, text: TEXT.slice(x.start, x.end) }, more);
  s.request0 = await s.request();
  return s;
}

test('accepting makes the code, the tag and the log entry together, and Undo takes them back but keeps the log', async () => {
  const s = await setup();
  let p = await s.left();
  assert.deepEqual([p.list.map(x => x.code), p.missing], [['Relief', 'Clear dates'], 1]);
  const r = await s.store.acceptSuggestion(s.project.id, s.file.id, p.list[0], s.as(p.list[0]));
  assert.ok(r.madeCode && r.coding.text === 'I almost cried');
  p = await s.left();
  assert.deepEqual(p.list.map(x => x.code), ['Clear dates']);
  const [d] = await s.store.listAiLog(s.project.id);
  assert.deepEqual([d.decision, d.about, d.suggested, d.code, d.why, d.passage, d.provider, d.file], ['accepted', s.request0.id, 'Relief', 'Relief', 'She is not alone.', 'I almost cried', 'ollama', 'maria.txt']);
  const u = await s.store.undoSuggestion(s.project.id, s.file.id, r.undo);
  assert.equal(u.codeGone, r.code.id);
  assert.deepEqual([(await s.store.listCodes(s.project.id)).length, (await s.store.listCodings(s.project.id)).length], [0, 0]);
  assert.deepEqual((await s.left()).list.map(x => x.code), ['Relief', 'Clear dates']);
  assert.deepEqual((await s.store.listAiLog(s.project.id)).map(e => e.decision), ['undone', 'accepted', undefined]);
});
test('Undo keeps a new code that something else uses by now', async () => {
  const s = await setup(), p = await s.left();
  const r = await s.store.acceptSuggestion(s.project.id, s.file.id, p.list[0], s.as(p.list[0]));
  await s.store.addCodings(s.project.id, s.file.id, [r.code.id], { start: 0, end: 11 });
  assert.equal((await s.store.undoSuggestion(s.project.id, s.file.id, r.undo)).codeGone, null);
  assert.equal((await s.store.listCodes(s.project.id)).length, 1);
});
test('a change is logged as a change, uses a code that exists, and refuses an empty name', async () => {
  const s = await setup(), have = (await s.store.createCode(s.project.id, 'Feeling alone')).code, p = await s.left(), x = p.list[0];
  const bad = await s.store.acceptSuggestion(s.project.id, s.file.id, x, s.as(x, { name: '  ' }));
  assert.equal(bad.field, 'name');
  assert.equal((await s.store.listAiLog(s.project.id)).length, 1, 'nothing was logged or tagged');
  const r = await s.store.acceptSuggestion(s.project.id, s.file.id, x, s.as(x, { name: 'feeling ALONE' }));
  assert.deepEqual([r.code.id, r.madeCode], [have.id, false]);
  assert.equal((await s.store.listAiLog(s.project.id))[0].decision, 'changed');
  assert.deepEqual((await s.left()).list.map(y => y.code), ['Clear dates'], 'a changed one is decided too');
});
test('words that changed meanwhile are not tagged', async () => {
  const s = await setup(), x = (await s.left()).list[0];
  const r = await s.store.acceptSuggestion(s.project.id, s.file.id, x, s.as(x, { text: 'other words' }));
  assert.match(r.error, /were changed/);
  assert.equal((await s.store.listCodes(s.project.id)).length, 0);
});
test('what was rejected, or is tagged already, is not suggested again; the same idea twice is shown once', async () => {
  const s = await setup(), p = await s.left();
  await s.store.rejectSuggestions(s.project.id, s.file.id, [p.list[0]]);
  await s.request('QUOTE: I almost cried.\nCODE: relief\nWHY: Again.\n\nQUOTE: the due dates in one place\nCODE: Clear dates\nWHY: Newer reason.');
  let q = await s.left();
  assert.deepEqual([q.list.map(x => [x.code, x.why]), q.had], [[['Clear dates', 'Newer reason.']], 1]);
  const code = (await s.store.createCode(s.project.id, 'Clear dates')).code, i = TEXT.indexOf('Put all');
  await s.store.addCodings(s.project.id, s.file.id, [code.id], { start: i, end: i + 60 });
  assert.equal((await s.left()).list.length, 0);
});
test('a passage keeps its suggestions, and all follow the words when a line is corrected', async () => {
  const i = TEXT.indexOf('Put all'), s = await setup(ANSWER, 'file');
  await s.request('CODE: Wishes\nWHY: A dream.', 'passage', [i, i + 39]);
  const moved = 'A new first line.\n\n' + TEXT, log = await s.store.listAiLog(s.project.id);
  const p = G.pending(moved, s.file.id, log, [], []);
  assert.deepEqual(p.list.map(x => [x.code, moved.slice(x.start, x.end)]), [['Relief', 'I almost cried'], ['Clear dates', 'Put all the due dates in one place'], ['Wishes', TEXT.slice(i, i + 39)]].sort((a, b) => moved.indexOf(a[1]) - moved.indexOf(b[1])));
  assert.equal(G.pending('Nothing of it is left here.', s.file.id, log, [], []).list.length, 0);
});
test('decisions travel in a project file, linked to the right request, and an older file still opens', async () => {
  const s = await setup(), p = await s.left();
  await s.store.rejectSuggestions(s.project.id, s.file.id, [p.list[0]]);
  const saved = P.encode((await s.store.exportProject(s.project.id)).data);
  assert.equal(JSON.parse(saved.text).version, 5);
  const opened = await P.decodeAsync(saved.text);
  const copy = (await s.store.importProject(opened.data));
  const all = (await s.store.list()).find(x => x.id !== s.project.id), file = (await s.store.listFiles(all.id))[0];
  const left = G.pending(TEXT, file.id, await s.store.listAiLog(all.id), [], []);
  assert.deepEqual(left.list.map(x => x.code), ['Clear dates'], JSON.stringify(copy).slice(0, 100));
  for (const spoil of [e => { e.decision = 'maybe'; }, e => { e.about = '__proto__'; }, e => { e.quote = 5; }, e => { e.order = -1; }]) {
    const d = JSON.parse(saved.text); spoil(d.aiLog.find(e => e.about));
    assert.ok((await P.decodeAsync(JSON.stringify(d))).error);
  }
  const old = JSON.parse(saved.text); old.version = 4; old.aiLog = old.aiLog.filter(e => !e.about).map(({ fileId, file, scope, start, end, ...e }) => e);
  assert.ok((await P.decodeAsync(JSON.stringify(old))).data);
});

test('a repeated sentence keeps its place when an earlier line is corrected', async () => {
  const s = await setup('NONE'), same = 'I do not know what to do.', t = 'A: ' + same + '\n\nB: Something else entirely here.\n\nA: ' + same;
  const at = t.lastIndexOf(same), log = [{ id: 'a1', fileId: 'f', scope: 'file', start: at - 3, end: t.length, status: 'done', created: '1', prompt: G.prompt('', t.slice(at - 3)), response: 'QUOTE: ' + same + '\nCODE: Lost\nWHY: x' },
    { id: 'a2', fileId: 'f', scope: 'passage', start: at, end: t.length, status: 'done', created: '2', prompt: G.prompt('', same), response: 'CODE: Unsure\nWHY: x' }];
  for (const now of ['New words. ' + t, t.replace('else entirely', 'else')]) {
    assert.deepEqual(G.pending(now, 'f', log, [], []).list.map(x => now.slice(x.start).startsWith(same) && x.start > 40), [true, true], now);
  }
  assert.ok(s);
});
test('two windows cannot decide differently about one suggestion', async () => {
  const s = await setup(), x = (await s.left()).list[0];
  const a = await s.store.acceptSuggestion(s.project.id, s.file.id, x, s.as(x));
  assert.match((await s.store.rejectSuggestions(s.project.id, s.file.id, [x])).error, /another window/);
  assert.match((await s.store.acceptSuggestion(s.project.id, s.file.id, x, s.as(x))).error, /another window/);
  assert.ok(!(await s.store.undoSuggestion(s.project.id, s.file.id, a.undo)).error);
  assert.match((await s.store.undoSuggestion(s.project.id, s.file.id, a.undo)).error, /another window/);
  assert.ok(!(await s.store.rejectSuggestions(s.project.id, s.file.id, [x])).error);
  assert.match((await s.store.undoSuggestion(s.project.id, s.file.id, a.undo)).error, /another window/, 'an old Undo does not touch a newer decision');
  assert.deepEqual((await s.store.listAiLog(s.project.id)).map(e => e.decision).filter(Boolean), ['rejected', 'undone', 'accepted']);
});
test('a rejected idea does not come back as a longer or shorter quote, and can be brought back', async () => {
  const s = await setup();
  await s.request('QUOTE: I almost cried. I thought, okay, it is not just me\nCODE: relief\nWHY: Not there word for word.\n\nQUOTE: I almost cried. I thought\nCODE: relief\nWHY: Longer.');
  const p = await s.left(), x = p.list.find(y => y.name === 'relief');
  await s.store.rejectSuggestions(s.project.id, s.file.id, [x]);
  const q = await s.left();
  assert.ok(!q.list.some(y => y.name === 'relief'));
  assert.equal(q.rejected.length, 1);
  await s.store.undoSuggestion(s.project.id, s.file.id, { list: q.rejected, entries: q.rejected.map(r => r.decision), codingId: null, codeId: null });
  assert.ok((await s.left()).list.some(y => y.name === 'relief'));
});
test('nothing is sent from a transcript that was removed', async () => {
  const s = await setup();
  await s.store.removeFile(s.file.id);
  const r = await s.store.startAiLog(s.project.id, { purpose: 'x', place: 'computer', provider: 'ollama', model: 'm', sentTo: 'x', system: '', prompt: 'p', from: { fileId: s.file.id, file: 'a', scope: 'file', start: 0, end: 1 } });
  assert.match(r.error, /removed/);
});

test('words corrected a moment ago are not sent', async () => {
  const s = await setup(), ask = prompt => s.store.startAiLog(s.project.id, { purpose: 'x', place: 'computer', provider: 'ollama', model: 'm', sentTo: 'x', system: '', prompt, from: { fileId: s.file.id, file: 'a', scope: 'file', start: 0, end: 20 } });
  assert.match((await ask(G.prompt('', 'Old name, other words'))).error, /were changed/);
  assert.ok((await ask(G.prompt('', TEXT.slice(0, 20)))).entry);
});
test('the counts can be about one request, while decisions about earlier ones still hold', async () => {
  const s = await setup(), x = (await s.left()).list[0];
  await s.store.rejectSuggestions(s.project.id, s.file.id, [x]);
  await s.request('QUOTE: I almost cried.\nCODE: Relief\nWHY: Again.\n\nQUOTE: never said by anyone\nCODE: Odd\nWHY: x');
  const log = await s.store.listAiLog(s.project.id), id = log.find(e => !e.about && e.id !== x.about).id;
  const p = G.pending(TEXT, s.file.id, log, [], [], null, new Set([id]));
  assert.deepEqual([p.list.filter(y => y.about === id).length, p.had, p.missing], [0, 1, 1]);
});

// ---------- clearing a removed transcript's words from the log (T13b) ----------

const SECRETS = ['almost cried', 'due dates', 'She is not alone', 'She asks for it', 'Relief', 'love exams', 'Made up', 'big dream'];
const holds = (x, words = SECRETS) => words.filter(w => JSON.stringify(x).includes(w));
async function used() {   // a project whose log has requests and decisions about two transcripts
  const s = await setup(), [x, y] = (await s.left()).list;
  await s.store.acceptSuggestion(s.project.id, s.file.id, y, s.as(y));
  const r = await s.store.rejectSuggestions(s.project.id, s.file.id, [x]);
  await s.store.undoSuggestion(s.project.id, s.file.id, r.undo);
  const other = (await s.store.addFile(s.project.id, { name: 'other.txt', text: 'Other person speaks here.', words: 4, bytes: 25 })).file;
  const o = (await s.store.startAiLog(s.project.id, { purpose: 'x', place: 'computer', provider: 'ollama', model: 'm', sentTo: 'x', system: 'sys', prompt: G.prompt('', 'Other person speaks here.'), from: { fileId: other.id, file: 'other.txt', scope: 'file', start: 0, end: 25 } })).entry;
  await s.store.finishAiLog(o.id, { status: 'done', response: 'QUOTE: Other person speaks here.\nCODE: Other\nWHY: x' });
  return Object.assign(s, { other });
}
test('removing a transcript can clear its words from the log; what happened stays, and other transcripts are not touched', async () => {
  const s = await used(), before = await s.store.listAiLog(s.project.id);
  assert.ok(holds(before).length > 5);
  const r = await s.store.removeFile(s.file.id, true);
  assert.equal(r.cleared, 4);
  const all = (await s.store.exportProject(s.project.id)).data, log = await s.store.listAiLog(s.project.id);
  assert.deepEqual(holds(all), []);
  assert.ok(!JSON.stringify(log).includes(s.file.name));
  assert.equal(log.length, before.length + 1);
  const facts = e => [e.id, e.created, e.finished, e.status, e.provider, e.model, e.place, e.sentTo, e.purpose, e.system, e.decision, e.about, e.order];
  before.forEach(e => assert.deepEqual(facts(log.find(x => x.id === e.id)), facts(e)));
  const event = log.find(e => e.event);
  assert.deepEqual([event.event, event.entries], ['cleared', 4]);
  assert.equal(log.find(e => e.decision === 'accepted').code, '[removed]');
  assert.deepEqual(log.filter(e => e.fileId === s.other.id), before.filter(e => e.fileId === s.other.id));
});
test('not asked, the words stay and can be cleared later, once, and not while the transcript is there', async () => {
  const s = await used();
  assert.match((await s.store.clearLogWords(s.project.id, s.file.id)).error, /in the project again/);
  const r = await s.store.removeFile(s.file.id);
  assert.equal(r.cleared, 0);
  assert.ok(holds(await s.store.listAiLog(s.project.id)).length > 5);
  assert.equal((await s.store.clearLogWords(s.project.id, s.file.id)).cleared, 4);
  assert.deepEqual(holds(await s.store.listAiLog(s.project.id)), []);
  assert.match((await s.store.clearLogWords(s.project.id, s.file.id)).error, /already cleared/);
  assert.equal((await s.store.listAiLog(s.project.id)).filter(e => e.event).length, 1);
});
test('an answer or a decision that comes after the clearing brings no words back', async () => {
  const s = await used(), x = (await s.left()).list[0];
  const late = (await s.store.startAiLog(s.project.id, { purpose: 'x', place: 'computer', provider: 'ollama', model: 'm', sentTo: 'x', system: '', prompt: G.prompt('', TEXT), from: { fileId: s.file.id, file: 'a', scope: 'file', start: 0, end: TEXT.length } })).entry;
  await s.store.removeFile(s.file.id, true);
  assert.equal((await s.store.finishAiLog(late.id, { status: 'done', response: ANSWER })).entry.response, '[removed]');
  assert.match((await s.store.rejectSuggestions(s.project.id, s.file.id, [x])).error, /removed/);
  assert.match((await s.store.acceptSuggestion(s.project.id, s.file.id, x, s.as(x))).error, /./);
  assert.match((await s.store.undoSuggestion(s.project.id, s.file.id, { list: [x], entries: ['a'], codingId: null, codeId: null })).error, /removed/);
  assert.deepEqual(holds(await s.store.listAiLog(s.project.id)), []);
});
test('Undo brings the transcript back, with no suggestions from the cleared log', async () => {
  const s = await used(), r = await s.store.removeFile(s.file.id, true);
  assert.ok((await s.store.restoreFile(r.file, r.codings, r.memos)).file);
  const p = await s.left();
  assert.deepEqual([p.list.length, p.missing, p.rejected.length], [0, 0, 0]);
});
test('a cleared log travels in a project file, version 6; a removed transcript stays one transcript', async () => {
  const s = await used();
  await s.store.removeFile(s.file.id);
  const open = async () => { const d = await P.decodeAsync(P.encode((await s.store.exportProject(s.project.id)).data).text); assert.ok(d.data, d.error); return (await s.store.importProject(d.data)).project; };
  const copy = await open(), mine = (await s.store.listAiLog(copy.id)).filter(e => e.file === s.file.name);
  assert.equal(new Set(mine.map(e => e.fileId)).size, 1);
  assert.equal((await s.store.clearLogWords(copy.id, mine[0].fileId)).cleared, 4);
  await s.store.clearLogWords(s.project.id, s.file.id);
  const text = P.encode((await s.store.exportProject(s.project.id)).data).text;
  assert.equal(JSON.parse(text).version, 6);
  assert.deepEqual(holds(text), []);
  const again = await open(), log = await s.store.listAiLog(again.id);
  assert.deepEqual([log.filter(e => e.cleared).length, log.find(e => e.event).entries], [4, 4]);
  for (const spoil of [e => { e.event = 'x'; }, e => { e.entries = 'many'; }, e => { e.prompt = 'hidden words'; }, (e, d) => { d.aiLog.find(x => x.cleared).error = 'hidden words'; }]) {
    const d = JSON.parse(text); spoil(d.aiLog.find(e => e.event), d);
    assert.ok((await P.decodeAsync(JSON.stringify(d))).error);
  }
});

test('an error that repeats the words is cleared too, also one that comes late', async () => {
  const s = await used(), start = () => s.store.startAiLog(s.project.id, { purpose: 'x', place: 'computer', provider: 'ollama', model: 'm', sentTo: 'x', system: '', prompt: G.prompt('', TEXT), from: { fileId: s.file.id, file: 'a', scope: 'file', start: 0, end: TEXT.length } });
  const a = (await start()).entry, b = (await start()).entry;
  await s.store.finishAiLog(a.id, { status: 'failed', error: 'Bad input: I almost cried' });
  await s.store.removeFile(s.file.id, true);
  await s.store.finishAiLog(b.id, { status: 'failed', error: 'Bad input: I almost cried' });
  assert.deepEqual(holds(await s.store.listAiLog(s.project.id)), []);
});
test('a code description that quotes the transcript goes from what was sent about other transcripts, and nothing else does', async () => {
  for (const later of [false, true]) {
    const s = await used(), codes = [{ name: 'Tears', description: 'As in: “I ALMOST cried, I thought”' }, { name: 'Plans', description: 'Talk about the future, in general' }];
    const words = 'Other person speaks here.', prompt = G.prompt(G.codebook(codes, 1e6, A.tokens).text, words);
    const o = (await s.store.startAiLog(s.project.id, { purpose: 'x', place: 'computer', provider: 'ollama', model: 'm', sentTo: 'x', system: '', prompt, from: { fileId: s.other.id, file: 'other.txt', scope: 'file', start: 0, end: 25 } })).entry;
    await s.store.removeFile(s.file.id, !later);
    if (later) assert.equal((await s.store.clearLogWords(s.project.id, s.file.id)).cleared, 5);
    const e = (await s.store.listAiLog(s.project.id)).find(x => x.id === o.id);
    assert.equal(e.prompt, 'CODEBOOK:\n- Tears: [removed]\n- Plans: Talk about the future, in general' + '\n\nTRANSCRIPT:\n' + words);
    assert.equal(e.cleared, undefined);
  }
});
test('looking for quotes is quick on a very long transcript', () => {
  const t = 'some words that people say often here '.repeat(2.5e5), from = Date.now();
  assert.equal(C.withoutQuotes([{ prompt: '- A: nothing of this kind is in there\n\nTRANSCRIPT:\nx' }], [t], '[removed]').size, 0);
  assert.ok(Date.now() - from < 8000, 'took ' + (Date.now() - from));
});

test('a quote in writing without spaces is found, and one of a transcript that was never sent', async () => {
  for (const [text, about] of [['那天晚上我几乎哭了一整夜，然后睡着了。', '例如：我几乎哭了一整夜'], ['その夜はほとんど泣いていました。', '例：ほとんど泣いていました'], ['คืนนั้นฉันเกือบร้องไห้ทั้งคืน', 'เช่น ฉันเกือบร้องไห้'], ['She said I almost cried that night.', 'As in "I almost cried that night"']]) {
    const s = await setup('NONE'), f = (await s.store.addFile(s.project.id, { name: 'b.txt', text, words: 4, bytes: 25 })).file;
    const prompt = G.prompt(G.codebook([{ name: 'Tears', description: about }], 1e6, A.tokens).text, TEXT);
    const o = (await s.store.startAiLog(s.project.id, { purpose: 'x', place: 'computer', provider: 'ollama', model: 'm', sentTo: 'x', system: '', prompt, from: { fileId: s.file.id, file: 'a', scope: 'file', start: 0, end: TEXT.length } })).entry;
    assert.deepEqual(await s.store.inAiLog(f.id), { own: 0, quoted: 1 }, about);
    assert.equal((await s.store.removeFile(f.id, true)).cleared, 1);
    assert.ok((await s.store.listAiLog(s.project.id)).find(e => e.id === o.id).prompt.startsWith('CODEBOOK:\n- Tears: [removed]\n\nTRANSCRIPT:'));
  }
});
