// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const B = require('../codebook.js');
const { createStore, memoryBackend } = require('../store.js');

const mk = (id, name, parentId) => ({ id, projectId: 'p', name, created: '2026-12-01', parentId: parentId === undefined ? null : parentId });

test('cleanText keeps line breaks, fixes line endings and trims', () => {
  assert.equal(B.cleanText('  one\r\ntwo\rthree \n\n'), 'one\ntwo\nthree');
  assert.equal(B.cleanText(null), '');
});
test('checkText refuses text that is too long and says how long it is', () => {
  const r = B.checkText('description', 'x'.repeat(B.MAX.description + 1));
  assert.match(r.error, /2,000 characters or fewer for the description\. This one has 2,001/);
  assert.equal(B.checkText('memo', 'x'.repeat(B.MAX.memo)).text.length, B.MAX.memo);
});
test('a code cannot be its own parent or sit under its own descendant', () => {
  const codes = [mk('a', 'A'), mk('b', 'B', 'a'), mk('c', 'C', 'b'), mk('d', 'D')];
  assert.equal(B.wouldCycle(codes, 'a', 'a'), true);
  assert.equal(B.wouldCycle(codes, 'a', 'c'), true);
  assert.equal(B.wouldCycle(codes, 'a', 'b'), true);
  assert.equal(B.wouldCycle(codes, 'c', 'a'), false);
  assert.equal(B.wouldCycle(codes, 'a', 'd'), false);
  assert.equal(B.wouldCycle(codes, 'a', null), false);
  assert.deepEqual(B.parentChoices(codes, 'a').map(c => c.id), ['d']);
  assert.deepEqual(B.parentChoices(codes, 'c').map(c => c.id), ['a', 'b', 'd']);
});
test('wouldCycle cannot be trapped by a loop already in the data', () => {
  const codes = [mk('a', 'A', 'b'), mk('b', 'B', 'a'), mk('z', 'Z')];
  assert.equal(B.wouldCycle(codes, 'z', 'a'), false);
});
test('applyChanges: name checks, text, parent, and what Undo needs', () => {
  const codes = [mk('a', 'Cost'), mk('b', 'Time')];
  assert.match(B.applyChanges(codes, 'a', { name: 'time' }).error, /already have a code called "Time"/);
  assert.equal(B.applyChanges(codes, 'a', { name: 'time' }).field, 'name');
  assert.equal(B.applyChanges(codes, 'a', { name: '  ' }).field, 'name');
  const r = B.applyChanges(codes, 'a', { name: 'COST', description: ' Money talk ', example: '', parentId: 'b' });
  assert.deepEqual(r.changed.sort(), ['description', 'name', 'parentId']);
  assert.deepEqual(r.before, { name: 'Cost', description: '', parentId: null });
  assert.equal(r.code.description, 'Money talk');
  assert.equal(r.code.parentId, 'b');
  assert.equal(codes[0].name, 'Cost', 'the input is not changed');
});
test('applyChanges: no change gives the same code back', () => {
  const codes = [mk('a', 'Cost')];
  const r = B.applyChanges(codes, 'a', { name: ' Cost ', description: '', parentId: null });
  assert.deepEqual(r.changed, []);
  assert.equal(r.code, codes[0]);
});
test('applyChanges refuses loops, self, a missing parent and a missing code', () => {
  const codes = [mk('a', 'A'), mk('b', 'B', 'a')];
  assert.match(B.applyChanges(codes, 'a', { parentId: 'b' }).error, /sits under this one already/);
  assert.match(B.applyChanges(codes, 'a', { parentId: 'a' }).error, /cannot sit under itself/);
  assert.match(B.applyChanges(codes, 'a', { parentId: 'zz' }).error, /parent code could not be found/);
  assert.equal(B.applyChanges(codes, 'zz', { name: 'x' }).missing, true);
  assert.equal(B.applyChanges(codes, 'a', { parentId: 'b' }).field, 'parentId');
});
test('buildTree nests children under parents and keeps sibling order', () => {
  const codes = [mk('a', 'A'), mk('b', 'B', 'a'), mk('c', 'C'), mk('d', 'D', 'a'), mk('e', 'E', 'd')];
  const flat = B.flatten(B.buildTree(codes)).map(x => x.depth + x.code.id);
  assert.deepEqual(flat, ['0a', '1b', '1d', '2e', '0c']);
});
test('buildTree never hides a code: missing parents and loops show at top level', () => {
  const codes = [mk('a', 'A', 'gone'), mk('b', 'B', 'c'), mk('c', 'C', 'b'), mk('d', 'D', 'b')];
  const flat = B.flatten(B.buildTree(codes));
  assert.equal(flat.length, 4);
  assert.deepEqual(flat.map(x => x.code.id).sort(), ['a', 'b', 'c', 'd']);
});
test('old records with no new fields read as empty and top level', () => {
  const old = [{ id: 'a', projectId: 'p', name: 'Old', created: '2020' }];
  assert.equal(B.flatten(B.buildTree(old)).length, 1);
  assert.equal(B.hasDetails(old[0]), false);
  const r = B.applyChanges(old, 'a', { description: '', memo: '', parentId: null });
  assert.deepEqual(r.changed, []);
});

// ---- through the store ----
async function setup() {
  const s = createStore(memoryBackend());
  const p = (await s.create('P')).project;
  const a = (await s.createCode(p.id, 'Alpha')).code, b = (await s.createCode(p.id, 'Beta')).code;
  return { s, p, a, b };
}
test('store.updateCode saves details and gives back what Undo needs', async () => {
  const { s, p, a } = await setup();
  const r = await s.updateCode(a.id, { description: 'The first one', example: 'e.g. this' });
  assert.equal(r.code.description, 'The first one');
  assert.deepEqual(r.before, { description: '', example: '' });
  const back = await s.updateCode(a.id, r.before);
  assert.equal(back.code.description, '');
  assert.equal((await s.listCodes(p.id)).find(c => c.id === a.id).description, '');
});
test('store.updateCode: name clash and loops are refused and nothing is written', async () => {
  const { s, p, a, b } = await setup();
  assert.match((await s.updateCode(b.id, { name: 'alpha' })).error, /already have a code called "Alpha"/);
  assert.equal((await s.updateCode(b.id, { parentId: a.id })).code.parentId, a.id);
  const loop = await s.updateCode(a.id, { parentId: b.id, description: 'must not stick' });
  assert.equal(loop.field, 'parentId');
  const now = await s.listCodes(p.id);
  assert.equal(now.find(c => c.id === a.id).description, undefined);
  assert.equal(now.find(c => c.id === a.id).parentId, undefined);
});
test('store.updateCode: two quick changes cannot make a loop (checked inside the write)', async () => {
  const { s, p, a, b } = await setup();
  const results = await Promise.all([s.updateCode(a.id, { parentId: b.id }), s.updateCode(b.id, { parentId: a.id })]);
  assert.equal(results.filter(r => r.error).length, 1);
  const codes = await s.listCodes(p.id);
  assert.equal(codes.filter(c => c.parentId).length, 1);
});
test('store.updateCode on a removed code is refused', async () => {
  const { s, a } = await setup();
  await s.removeCode(a.id);
  const r = await s.updateCode(a.id, { description: 'x' });
  assert.ok(r.error); assert.equal(r.codesChanged, true);
});
test('a parent removed in another window is refused', async () => {
  const { s, a, b } = await setup();
  await s.removeCode(a.id);
  assert.match((await s.updateCode(b.id, { parentId: a.id })).error, /parent code could not be found/);
});
test('Undo of Add code will not remove a code that has details or children', async () => {
  const { s, a, b } = await setup();
  await s.updateCode(a.id, { memo: 'note' });
  assert.match((await s.removeCode(a.id)).error, /details or other codes/);
  await s.updateCode(b.id, { parentId: a.id });
  await s.updateCode(a.id, { memo: '' });
  assert.match((await s.removeCode(a.id)).error, /details or other codes/);
  assert.ok((await s.removeCode(b.id)).removed);
});
test('project memo: save, same text is unchanged, Undo value, too long, rename keeps it', async () => {
  const { s, p } = await setup();
  const r = await s.setProjectMemo(p.id, ' My plan\r\nis this ');
  assert.equal(r.project.memo, 'My plan\nis this');
  assert.equal(r.before, '');
  assert.equal((await s.setProjectMemo(p.id, 'My plan\nis this')).unchanged, true);
  assert.ok((await s.setProjectMemo(p.id, 'x'.repeat(20001))).error);
  await s.rename(p.id, 'Renamed');
  assert.equal((await s.getProject(p.id)).memo, 'My plan\nis this');
  const back = await s.setProjectMemo(p.id, r.before);
  assert.equal(back.project.memo, '');
});
const TEXT = 'Hello there friend. The cost of parking is a worry.';
async function withFile() {
  const s = createStore(memoryBackend());
  const p = (await s.create('P')).project;
  const f = (await s.addFile(p.id, { name: 't.txt', text: TEXT, words: 10, bytes: TEXT.length })).file;
  const k1 = (await s.createCode(p.id, 'K1')).code, k2 = (await s.createCode(p.id, 'K2')).code;
  return { s, p, f, k1, k2 };
}
test('one memo per passage, with no code at all', async () => {
  const { s, p, f } = await withFile();
  const r = await s.setPassageMemo(p.id, f.id, 0, 5, ' Why this matters ');
  assert.equal(r.memo.memo, 'Why this matters');
  assert.equal(r.memo.text, 'Hello');
  assert.equal(r.before, '');
  assert.equal((await s.listPassageMemos(f.id)).length, 1);
  assert.equal((await s.setPassageMemo(p.id, f.id, 0, 5, 'Why this matters')).unchanged, true);
  const again = await s.setPassageMemo(p.id, f.id, 0, 5, 'Changed');
  assert.equal(again.before, 'Why this matters');
  assert.equal((await s.listPassageMemos(f.id)).length, 1, 'the same passage keeps one memo');
  const back = await s.setPassageMemo(p.id, f.id, 0, 5, again.before);
  assert.equal(back.memo.memo, 'Why this matters');
});
test('an empty memo removes the record; Undo value puts it back', async () => {
  const { s, p, f } = await withFile();
  await s.setPassageMemo(p.id, f.id, 0, 5, 'keep');
  const gone = await s.setPassageMemo(p.id, f.id, 0, 5, '  ');
  assert.equal(gone.memo, null);
  assert.equal(gone.before, 'keep');
  assert.equal((await s.listPassageMemos(f.id)).length, 0);
  assert.equal((await s.setPassageMemo(p.id, f.id, 0, 5, '')).unchanged, true);
});
test('passage memo refuses a bad passage, a wrong project, a missing transcript and long text', async () => {
  const { s, p, f } = await withFile();
  assert.ok((await s.setPassageMemo(p.id, f.id, 3, 3, 'x')).error);
  assert.ok((await s.setPassageMemo(p.id, f.id, 0, 9999, 'x')).error);
  assert.ok((await s.setPassageMemo(p.id, f.id, 5, 10, 'x')).error, 'a passage starting with a space is not a trimmed passage');
  assert.ok((await s.setPassageMemo('other', f.id, 0, 5, 'x')).error);
  assert.ok((await s.setPassageMemo(p.id, 'nope', 0, 5, 'x')).gone);
  assert.ok((await s.setPassageMemo(p.id, f.id, 0, 5, 'x'.repeat(20001))).error);
  assert.equal((await s.listPassageMemos(f.id)).length, 0);
});
test('removing a code from a passage keeps the passage memo', async () => {
  const { s, p, f, k1, k2 } = await withFile();
  const made = (await s.addCodings(p.id, f.id, [k1.id, k2.id], { start: 0, end: 5 })).codings;
  await s.setPassageMemo(p.id, f.id, 0, 5, 'one memo');
  await s.removeCodings([made[0].id]);
  await s.removeCodings([made[1].id]);
  assert.equal((await s.listFileCodings(f.id)).length, 0);
  assert.equal((await s.listPassageMemos(f.id))[0].memo, 'one memo');
});
test('removing a transcript removes its passage memos; restoring brings them back', async () => {
  const { s, p, f, k1 } = await withFile();
  await s.addCodings(p.id, f.id, [k1.id], { start: 0, end: 5 });
  await s.setPassageMemo(p.id, f.id, 0, 5, 'on a coded passage');
  await s.setPassageMemo(p.id, f.id, 20, 35, 'on an uncoded passage');
  const r = await s.removeFile(f.id);
  assert.equal(r.memos.length, 2);
  assert.equal((await s.listPassageMemos(f.id)).length, 0);
  const back = await s.restoreFile(r.file, r.codings, r.memos);
  assert.ok(!back.error);
  assert.deepEqual((await s.listPassageMemos(f.id)).map(m => m.memo), ['on a coded passage', 'on an uncoded passage']);
});
test('a transcript with memos but no codings comes back with its memos', async () => {
  const { s, p, f } = await withFile();
  await s.setPassageMemo(p.id, f.id, 0, 5, 'only a memo');
  const r = await s.removeFile(f.id);
  await s.restoreFile(r.file, r.codings, r.memos);
  assert.equal((await s.listPassageMemos(f.id)).length, 1);
});
test('migration: memos on one passage are joined, oldest first; the memo field leaves the codings', () => {
  const c = (id, start, end, created, memo) => Object.assign({ id, projectId: 'p', fileId: 'f', codeId: 'k' + id, start, end, text: 'T' + start, created }, memo === undefined ? {} : { memo });
  const r = B.migrateCodingMemos([c('a', 0, 5, '2', 'second'), c('b', 0, 5, '1', ' first '), c('c', 0, 5, '3', ''), c('d', 8, 9, '1', 'alone'), c('e', 8, 9, '2'), c('f', 20, 30, '1', '')], 'NOW');
  assert.deepEqual(r.memos.map(m => [m.id, m.memo]), [['pm:f:0:5', 'first\n\nsecond'], ['pm:f:8:9', 'alone']]);
  assert.equal(r.memos[0].created, '1'); assert.equal(r.memos[0].modified, 'NOW'); assert.equal(r.memos[0].text, 'T0');
  assert.equal(r.codings.length, 5, 'only codings that carried a memo field are rewritten');
  assert.ok(r.codings.every(x => !('memo' in x)));
});
test('Undo of a clear puts back the exact old memo, even over the limit', async () => {
  const { s, p, f } = await withFile();
  const long = 'x'.repeat(24002);   // what joining two long memos can make
  const rec = { id: 'pm:' + f.id + ':0:5', projectId: p.id, fileId: f.id, start: 0, end: 5, text: 'Hello', memo: long, created: 'OLD-CREATED', modified: 'OLD-MODIFIED' };
  const put = await s.setPassageMemo(p.id, f.id, 0, 5, null, { record: rec });
  assert.equal(put.memo.memo.length, 24002);
  assert.ok((await s.setPassageMemo(p.id, f.id, 0, 5, long)).error, 'a new edit of that size is still refused');
  const cleared = await s.setPassageMemo(p.id, f.id, 0, 5, '');
  assert.equal(cleared.before.length, 24002);
  const back = await s.setPassageMemo(p.id, f.id, 0, 5, null, { record: cleared.beforeRecord });
  assert.deepEqual(back.memo, rec, 'the exact record, dates included');
  const none = await s.setPassageMemo(p.id, f.id, 0, 5, null, { record: null });
  assert.equal(none.memo, null);
  assert.equal((await s.listPassageMemos(f.id)).length, 0, 'Undo of a first save removes the record');
  await s.setPassageMemo(p.id, f.id, 0, 5, null, { record: rec });
  assert.equal((await s.listPassageMemos(f.id))[0].memo, long);
});
test('migration: nothing to move gives nothing', () => {
  assert.deepEqual(B.migrateCodingMemos([{ id: 'a', fileId: 'f', start: 0, end: 1 }]), { memos: [], codings: [] });
});
