// SPDX-License-Identifier: AGPL-3.0-only
// Themes: what is sent, which themes of an answer hold up, and what keeping one does to the codes and the log.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../themes.js');
const A = require('../ai.js');
const C = require('../coding.js');
const P = require('../project-file.js');
const { createStore, memoryBackend, wordsInLog } = require('../store.js');

const ANNA = 'Anna: I paid for the bus myself. The bus was late every day. My mother helped me.';
const BEN = 'Ben: My school paid for everything. My uncle drove me to school.';
const ANSWER = 'THEME: Family fills the gaps\nABOUT: Relatives step in when the money or the bus fails.\nCODES: Cost; Family\nPASSAGES: 1, 3\n\nTHEME: Getting there is hard\nABOUT: Travel is slow.\nCODES: Travel, Cost\nPASSAGES: [2], [5]';

async function setup(answer) {
  const store = createStore(memoryBackend()), project = (await store.create('Themes')).project;
  const add = async (name, text) => (await store.addFile(project.id, { name, text, words: C.wordsIn(text, 0, text.length), bytes: text.length })).file;
  const anna = await add('anna.txt', ANNA), ben = await add('ben.txt', BEN), codes = {};
  const tag = async (file, text, words, name) => {
    if (!codes[name]) codes[name] = (await store.createCode(project.id, name)).code;
    const at = text.indexOf(words);
    await store.addCodings(project.id, file.id, [codes[name].id], { start: at, end: at + words.length });
  };
  await tag(anna, ANNA, 'I paid for the bus myself.', 'Cost');
  await tag(ben, BEN, 'My school paid for everything.', 'Cost');
  await tag(anna, ANNA, 'My mother helped me.', 'Family');
  await tag(ben, BEN, 'My uncle drove me to school.', 'Family');
  await tag(anna, ANNA, 'The bus was late every day.', 'Travel');
  const texts = async () => new Map((await Promise.all((await store.listFiles(project.id)).map(f => store.getFile(f.id)))).map(f => [f.id, f]));
  const sent = H.collect(await texts(), await store.listCodes(project.id), await store.listCodings(project.id), 9000, A.tokens);
  const start = () => store.startAiLog(project.id, { purpose: 'Suggest themes for the project', place: 'computer', provider: 'ollama', model: 'm', sentTo: '', system: H.SYSTEM, prompt: H.prompt(sent.codes, sent.cites), themes: { cites: sent.cites, codes: sent.codes } });
  const entry = (await start()).entry;
  await store.finishAiLog(entry.id, { status: 'done', response: answer === undefined ? ANSWER : answer });
  const show = async (s = store, id = project.id) => {
    const log = await s.listAiLog(id), files = new Map((await Promise.all((await s.listFiles(id)).map(f => s.getFile(f.id)))).map(f => [f.id, f]));
    return H.show(H.newest(log), files, await s.listCodes(id), await s.listCodings(id), log);
  };
  const parents = async () => Object.fromEntries((await store.listCodes(project.id)).map((c, i, all) => [c.name, c.parentId ? all.find(x => x.id === c.parentId).name : null]));
  return { store, project, anna, ben, codes, sent, start, show, parents, tag };
}
const all = t => ({ name: t.code, about: t.about, codeIds: t.codes.map(c => c.id) });

test('the codes are sent with their passages, numbered in order, from every transcript', async () => {
  const s = await setup();
  assert.deepEqual(s.sent.codes.map(c => [c.name, c.n]), [['Cost', 2], ['Family', 2], ['Travel', 1]]);
  assert.deepEqual(s.sent.cites.map(c => c.file), ['anna.txt', 'ben.txt', 'anna.txt', 'ben.txt', 'anna.txt']);
  const mixed = H.collect(new Map([s.anna, s.ben].map(f => [f.id, { name: f.name, text: f.name === 'ben.txt' ? BEN : ANNA }])), await s.store.listCodes(s.project.id), (await s.store.listCodings(s.project.id)).reverse(), 9000, A.tokens);
  assert.deepEqual(mixed, s.sent, 'whatever order the tags are stored in');
  assert.ok(H.prompt(s.sent.codes, s.sent.cites).includes('Code: Family\n[3] anna.txt: My mother helped me.\n[4] ben.txt: My uncle drove me to school.'));
});

test('what does not fit is named, and long passages and many codes stay within the limits', () => {
  const text = 'word '.repeat(40000), files = new Map([['f', { name: 'long.txt', text }]]);
  const codes = Array.from({ length: 400 }, (x, i) => ({ id: 'k' + i, name: 'Code ' + i })), codings = [];
  codes.forEach((c, i) => { for (let k = 0; k < 20; k++) codings.push({ fileId: 'f', codeId: c.id, start: k * 5000, end: k * 5000 + (i ? 9 : 4999), text: text.slice(k * 5000, k * 5000 + (i ? 9 : 4999)) }); });
  codes.push({ id: 'none', name: 'Unused' });
  const r = H.collect(files, codes, codings, 9000, A.tokens);
  assert.ok(r.cites.length <= 120 && r.cites.every(c => c.end - c.start <= 640 && text.slice(c.start, c.end) === c.text));
  assert.equal(r.codes.length + r.left.length, 400);
  assert.deepEqual(r.bare, ['Unused']);
  assert.equal(r.codes.reduce((n, c) => n + c.n, 0), r.cites.length);
  assert.ok(A.tokens(H.prompt(r.codes, r.cites)) < 9500);
  const small = H.collect(files, codes.slice(0, 3), codings, 9000, A.tokens);
  assert.deepEqual(small.codes.map(c => c.n), [8, 8, 8]);
  assert.ok(new Set(small.cites.slice(8, 16).map(c => c.start)).size === 8 && small.cites[15].start > 60000, 'spread over the whole transcript');
});

test('a theme needs two real codes and a passage of one of them', () => {
  const codes = [{ id: 'a', name: 'Cost', n: 2 }, { id: 'b', name: 'Family, near and far', n: 1 }, { id: 'c', name: 'Family', n: 1 }];
  const cites = ['I paid for the bus', 'My school paid for everything', 'My uncle in Ohio helped', 'My mother helped me'].map(text => ({ text }));
  const read = a => { const r = H.themes(a, codes, cites); return [r.list.map(t => [t.name, t.codes.map(c => c.id).join(''), t.cites.join()]), r.dropped]; };
  const block = (c, p, about) => 'THEME: A theme\nABOUT: ' + (about || 'It is so.') + '\nCODES: ' + c + '\nPASSAGES: ' + p;
  assert.deepEqual(read('Here they are:\n\n**1. THEME:** "A theme"\n**ABOUT:** x\n**CODES:** cost, Family, near and far, FAMILY\n**PASSAGES:** [1], 3-4'), [[['A theme', 'abc', '1,3,4']], 0]);
  assert.deepEqual(read(block('\n- Cost\n- Family', '4')), [[['A theme', 'ac', '4']], 0]);
  assert.deepEqual(read(block('Cost; Money', '1')), [[], 1], 'one real code');
  assert.deepEqual(read(block('Cost; Family', '3, 9')), [[], 1], 'no passage of its own');
  assert.deepEqual(read(block('Cost; Family', '')), [[], 1]);
  assert.deepEqual(read(block('Cost; Family', '1') + '\n\n' + block('Cost; Family', '1')), [[['A theme', 'ac', '1']], 1], 'the same name twice');
  assert.deepEqual(read('NONE'), [[], 0]);
  const about = w => H.themes(block('Cost; Family', '1, 4', w), codes, cites).list[0];
  assert.equal(about('One said “I paid for the bus”.').quoted, false);
  assert.equal(about('This is about “Family” and "a theme".').quoted, false, 'the name of a code is no made-up quote');
  assert.deepEqual([about('One said “My school paid for everything”.').about, about('One said “I hated the bus”.').quoted], ['', true]);
});

test('keeping a theme makes a code with its codes under it, in one step, and Undo puts everything back', async () => {
  const s = await setup();
  await s.store.updateCode(s.codes.Family.id, { parentId: s.codes.Travel.id });
  let r = await s.show();
  assert.deepEqual(r.list.map(t => [t.code, t.codes.map(c => c.name), t.passages.map(p => p.text), t.decision]), [
    ['Family fills the gaps', ['Cost', 'Family'], ['I paid for the bus myself.', 'My mother helped me.'], null],
    ['Getting there is hard', ['Travel', 'Cost'], ['My school paid for everything.', 'The bus was late every day.'], null]]);
  const kept = await s.store.acceptTheme(s.project.id, r.list[0], all(r.list[0]));
  assert.deepEqual([kept.made, kept.code.name, kept.code.description], [true, 'Family fills the gaps', 'Relatives step in when the money or the bus fails.']);
  assert.deepEqual(await s.parents(), { Cost: 'Family fills the gaps', Family: 'Family fills the gaps', 'Family fills the gaps': null, Travel: null });
  assert.equal((await s.store.acceptTheme(s.project.id, r.list[0], all(r.list[0]))).stale, true, 'only once');
  assert.equal((await s.store.rejectTheme(s.project.id, r.list[0])).stale, true);
  const log = await s.store.listAiLog(s.project.id), d = log.find(e => e.about);
  assert.deepEqual([d.decision, d.suggested, d.code, d.codes.map(c => c.name)], ['accepted', 'Family fills the gaps', 'Family fills the gaps', ['Cost', 'Family']]);
  r = await s.show();
  assert.equal(r.list[0].decision.decision, 'accepted');
  const back = await s.store.undoTheme(s.project.id, r.list[0]);
  assert.equal(back.kept, null);
  assert.deepEqual(await s.parents(), { Cost: null, Family: 'Travel', Travel: null });
  assert.equal((await s.store.undoTheme(s.project.id, r.list[0])).stale, true);
  assert.equal((await s.show()).list[0].decision, null);
  assert.deepEqual((await s.store.listAiLog(s.project.id)).filter(e => e.about).length, 2, 'both steps stay in the log');
});

test('a theme can be changed, can be a code there is, and is refused with a reason', async () => {
  const s = await setup(), [t, two] = (await s.show()).list, keep = f => s.store.acceptTheme(s.project.id, t, Object.assign(all(t), f));
  assert.equal((await keep({ name: ' ' })).field, 'name');
  assert.equal((await keep({ name: 'x'.repeat(81) })).field, 'name');
  assert.equal((await keep({ about: 'x'.repeat(2001) })).field, 'about');
  assert.equal((await keep({ codeIds: [] })).field, 'codes');
  assert.equal((await keep({ codeIds: ['gone'] })).stale, true);
  assert.equal((await keep({ name: 'cost', codeIds: [s.codes.Cost.id] })).field, 'codes', 'not under itself');
  assert.deepEqual(await s.parents(), { Cost: null, Family: null, Travel: null }, 'nothing was changed');
  assert.equal((await s.store.listAiLog(s.project.id)).length, 1, 'and nothing was logged');
  await s.store.updateCode(s.codes.Cost.id, { description: 'My own words' });
  const kept = await keep({ name: 'cost' });
  assert.deepEqual([kept.made, kept.code.description, kept.moved.map(c => c.name)], [false, 'My own words', ['Family']]);
  assert.equal((await s.store.listAiLog(s.project.id)).find(e => e.about).decision, 'changed');
  // Cost cannot go under a theme that sits below it.
  const no = await s.store.acceptTheme(s.project.id, (await s.show()).list[1], Object.assign(all((await s.show()).list[1]), { name: 'Family' }));
  assert.deepEqual([no.field, /already sits under/.test(no.error)], ['codes', true]);
  await s.store.undoTheme(s.project.id, (await s.show()).list[0]);
  assert.deepEqual(await s.parents(), { Cost: null, Family: null, Travel: null });
  assert.equal((await s.store.listCodes(s.project.id)).find(c => c.name === 'Cost').description, 'My own words');
  await s.store.rejectTheme(s.project.id, two);
  assert.equal((await s.show()).list[1].decision.decision, 'rejected');
  await s.store.undoTheme(s.project.id, (await s.show()).list[1]);
  assert.equal((await s.show()).list[1].decision, null);
});

test('Undo leaves alone what the person did since', async () => {
  const s = await setup(), t = (await s.show()).list[0], kept = await s.store.acceptTheme(s.project.id, t, all(t));
  await s.store.updateCode(s.codes.Cost.id, { parentId: s.codes.Travel.id });
  await s.store.updateCode(kept.code.id, { memo: 'My thoughts' });
  const r = await s.store.undoTheme(s.project.id, (await s.show()).list[0]);
  assert.equal(r.kept.name, 'Family fills the gaps');
  const p = await s.parents();
  assert.deepEqual([p.Cost, p.Family], ['Travel', null]);
});

test('a theme whose words were corrected or removed since is not shown', async () => {
  const s = await setup(), line = (await s.store.getFile(s.anna.id)).text;
  await s.store.removeFile(s.ben.id, false);
  let r = await s.show();
  assert.deepEqual([r.list.map(t => t.code), r.old], [['Family fills the gaps'], 1]);
  const bad = await s.start();
  assert.ok(bad.error && bad.missing, 'and its words are not sent either');
  assert.ok(line);
});

test('clearing a removed transcript clears the themes and the decisions made from it', async () => {
  const s = await setup(), [t, two] = (await s.show()).list;
  await s.store.acceptTheme(s.project.id, t, all(t));
  await s.store.rejectTheme(s.project.id, two);
  assert.deepEqual(await s.store.inAiLog(s.ben.id), { own: 3, quoted: 0 });
  await s.store.removeFile(s.ben.id, true);
  const log = await s.store.listAiLog(s.project.id), json = JSON.stringify(log);
  for (const words of ['My school', 'My uncle', 'Relatives', 'Family fills', 'I paid', 'Travel is slow']) assert.ok(!json.includes(words), words);
  assert.deepEqual([log.filter(e => e.cleared).length, log.find(e => e.event).entries], [3, 3]);
  assert.ok(Array.from(wordsInLog(log).values()).every(w => !w.length));
  const r = await s.show();
  assert.deepEqual([r.list, r.cleared], [[], true]);
  assert.equal((await s.store.rejectTheme(s.project.id, two)).stale, true, 'no decision can write the words back');
  assert.ok((await P.decodeAsync(P.encode((await s.store.exportProject(s.project.id)).data).text)).data);
});

test('themes travel in a project file, version 8, with new ids and links that still fit', async () => {
  const s = await setup(), t = (await s.show()).list[0];
  await s.store.acceptTheme(s.project.id, t, all(t));
  const text = P.encode((await s.store.exportProject(s.project.id)).data).text;
  assert.equal(JSON.parse(text).version, 8);
  const two = createStore(memoryBackend()), p = (await two.importProject((await P.decodeAsync(text)).data)).project, r = await s.show(two, p.id);
  assert.deepEqual(r.list.map(x => [x.code, x.codes.length, x.passages.length, x.decision && x.decision.decision]), [['Family fills the gaps', 2, 2, 'accepted'], ['Getting there is hard', 2, 2, null]]);
  assert.ok(!(await two.acceptTheme(p.id, r.list[1], all(r.list[1]))).error);
  const wrong = async change => { const d = JSON.parse(text); change(d.aiLog.find(e => !e.about), d.aiLog.find(e => e.about), d); return !!(await P.decodeAsync(JSON.stringify(d))).error; };
  for (const change of [e => { delete e.cites; }, e => { e.cites = []; }, e => { e.codes[0].n = 9; }, e => { e.codes = [{ id: 'x' }]; }, e => { e.themes = 'yes'; }, e => { e.ask = 'q1'; }, e => { e.fileId = 'f1'; e.file = 'x'; }, e => { e.cleared = 'now'; },
    (e, d) => { d.decision = 'maybe'; }, (e, d) => { d.about = 'nothing'; }, (e, d) => { d.cites = []; }, (e, d) => { delete d.codes; }, (e, d) => { delete d.theme; }, (e, d) => { d.made = 1; }, (e, d) => { d.codes[0].from = 5; }, (e, d) => { d.codes[0].name = 'x'.repeat(81); }, e => { e.cites[0].text = 'x'.repeat(2001); },
    (e, d) => { delete d.themes; d.fileId = 'f1'; d.file = 'a'; }, (e, d, doc) => { doc.aiLog = [d]; },
    e => { ['prompt', 'response', 'error'].forEach(k => { e[k] = ''; }); e.cites = []; e.cleared = 'now'; }]) assert.ok(await wrong(change), String(change));
});

test('a passage backs a theme only while it has its tag', async () => {
  const s = await setup(), [t] = (await s.show()).list, codings = await s.store.listCodings(s.project.id);
  const of = (name, file) => codings.filter(c => c.codeId === s.codes[name].id && c.fileId === file.id).map(c => c.id);
  await s.store.removeCodings(of('Cost', s.anna));
  let r = await s.show();
  assert.deepEqual(r.list[0].passages.map(p => p.text), ['My mother helped me.']);
  await s.store.removeCodings(of('Family', s.anna));
  r = await s.show();
  assert.deepEqual([r.list.map(x => x.code), r.old], [['Getting there is hard'], 1]);
  assert.equal((await s.store.acceptTheme(s.project.id, t, all(t))).stale, true, 'nor in another window');
  assert.deepEqual(await s.parents(), { Cost: null, Family: null, Travel: null });
});

test('a code that was moved in another window is not moved again without asking', async () => {
  const s = await setup(), [t] = (await s.show()).list;
  await s.store.updateCode(s.codes.Cost.id, { parentId: s.codes.Travel.id });
  assert.equal((await s.store.acceptTheme(s.project.id, t, all(t))).stale, true);
  assert.equal((await s.parents()).Cost, 'Travel');
});

test('a theme that was renamed or moved is not deleted by Undo', async () => {
  for (const change of [{ name: 'My own name' }, { parent: 'Travel' }]) {
    const s = await setup(), [t] = (await s.show()).list, kept = await s.store.acceptTheme(s.project.id, t, all(t));
    await s.store.updateCode(kept.code.id, change.name ? change : { parentId: s.codes.Travel.id });
    assert.ok((await s.store.undoTheme(s.project.id, (await s.show()).list[0])).kept);
    assert.ok((await s.store.listCodes(s.project.id)).some(c => c.id === kept.code.id));
  }
});

test('two themes with one code: undone in any order, it is back where it was first', async () => {
  for (const order of [[0, 1], [1, 0]]) {
    const s = await setup();
    const top = (await s.store.createCode(s.project.id, 'Top')).code;
    await s.store.updateCode(s.codes.Cost.id, { parentId: top.id });
    for (const i of [0, 1]) { const t = (await s.show()).list[i]; assert.ok(!(await s.store.acceptTheme(s.project.id, t, all(t))).error); }
    for (const i of order) assert.ok(!(await s.store.undoTheme(s.project.id, (await s.show()).list[i])).error);
    assert.deepEqual(await s.parents(), { Cost: 'Top', Family: null, Top: null, Travel: null });
  }
});

test('nor does it matter if the first theme stays, because it was a code before or was renamed', async () => {
  for (const [how, order] of [['mine', [0, 1]], ['mine', [1, 0]], ['renamed', [0, 1]], ['renamed', [1, 0]]]) {
    const s = await setup(), top = (await s.store.createCode(s.project.id, 'Top')).code;
    if (how === 'mine') await s.store.createCode(s.project.id, 'Mine');
    await s.store.updateCode(s.codes.Cost.id, { parentId: top.id });
    let t = (await s.show()).list[0];
    const kept = await s.store.acceptTheme(s.project.id, t, Object.assign(all(t), how === 'mine' ? { name: 'Mine' } : {}));
    if (how === 'renamed') await s.store.updateCode(kept.code.id, { name: 'Renamed' });
    t = (await s.show()).list[1];
    await s.store.acceptTheme(s.project.id, t, all(t));
    for (const i of order) assert.ok(!(await s.store.undoTheme(s.project.id, (await s.show()).list[i])).error);
    assert.equal((await s.parents()).Cost, 'Top', how + ' ' + order);
  }
  // A code that the person put under a kept theme's code, and that another theme took, goes back there.
  const s = await setup(), [t] = (await s.show()).list;
  await s.store.acceptTheme(s.project.id, t, all(t));
  const two = (await s.show()).list[1];
  await s.store.acceptTheme(s.project.id, two, all(two));
  await s.store.undoTheme(s.project.id, (await s.show()).list[1]);
  assert.equal((await s.parents()).Cost, 'Family fills the gaps');
});

test('themes kept before can still be undone after asking again, also in a copy of the project', async () => {
  const s = await setup(), [t] = (await s.show()).list;
  await s.store.acceptTheme(s.project.id, t, all(t));
  await new Promise(r => setTimeout(r, 5));
  const e = (await s.start()).entry;
  await s.store.finishAiLog(e.id, { status: 'done', response: 'NONE' });
  const two = createStore(memoryBackend()), p = (await two.importProject((await P.decodeAsync(P.encode((await s.store.exportProject(s.project.id)).data).text)).data)).project;
  for (const [store, id] of [[s.store, s.project.id], [two, p.id]]) {
    const log = await store.listAiLog(id), kept = H.kept(log, await store.listCodes(id), H.newest(log));
    assert.deepEqual(kept.map(k => k.code), ['Family fills the gaps']);
    assert.equal((await store.undoTheme(id, kept[0])).kept, null);
    assert.deepEqual((await store.listCodes(id)).map(c => [c.name, c.parentId || null]), [['Cost', null], ['Family', null], ['Travel', null]]);
  }
});

test('clearing later on also finds the quotes that only a request for themes had', async () => {
  const s = await setup();
  await s.store.updateCode(s.codes.Family.id, { description: 'As in: My uncle drove me to school' });
  const f = await s.store.getFile(s.anna.id);
  const e = (await s.store.startAiLog(s.project.id, { purpose: 'x', place: 'computer', provider: 'ollama', model: 'm', sentTo: '', system: '', prompt: 'CODEBOOK:\n- Family: As in: My uncle drove me to school' + C.WORDS_MARK + f.text, from: { fileId: f.id, file: f.name, scope: 'file', start: 0, end: f.text.length } })).entry;
  await s.store.finishAiLog(e.id, { status: 'done', response: 'NONE' });
  await s.store.removeFile(s.ben.id, false);
  await s.store.clearLogWords(s.project.id, s.ben.id);
  assert.ok(!JSON.stringify(await s.store.listAiLog(s.project.id)).includes('My uncle drove'));
});

test('a later request that failed or was cleared does not hide the themes before it', async () => {
  const s = await setup();
  await new Promise(r => setTimeout(r, 5));
  const e = (await s.start()).entry;
  await s.store.finishAiLog(e.id, { status: 'failed', error: 'Ollama is closed.' });
  assert.equal((await s.show()).list.length, 2);
});

test('code names in quotation marks are found, and closing words add no passages', () => {
  const codes = [{ id: 'a', name: '“We just left”', n: 2 }, { id: 'b', name: '[Pause]', n: 2 }], cites = ['a', 'b', 'c', 'd'].map(text => ({ text }));
  const r = H.themes('THEME: Going\nABOUT: They go.\nCODES: “We just left”; [Pause]\nPASSAGES: 1, 4\n\nThese 2 codes and 3 others overlap.', codes, cites);
  assert.deepEqual([r.list[0].codes.length, r.list[0].cites], [2, [1, 4]]);
});

test('a made-up log cannot freeze the page', () => {
  const codes = Array.from({ length: 500 }, (x, i) => ({ id: 'k' + i, name: 'Code, ' + i, n: 0 })), cites = [{ text: 'x' }];
  codes[0].n = 1;
  for (const a of ['THEME: a\nCODES: ' + 'x,'.repeat(20000) + '\nPASSAGES: 1', 'THEME: a\n'.repeat(5000), 'THEME: a\nCODES: Code, 1; Code, 0\nPASSAGES: ' + '1-9 '.repeat(9000), 'THEME: a\nABOUT: ' + '‘a'.repeat(19000) + '\nCODES: Code, 1; Code, 0\nPASSAGES: 1']) {
    const t = Date.now(); H.themes(a, codes, cites); assert.ok(Date.now() - t < 1500, a.slice(0, 20) + ' took ' + (Date.now() - t));
  }
});
