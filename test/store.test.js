// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const { createStore, memoryBackend } = require('../store.js');

test('create trims and keeps a project', async () => {
  const s = createStore(memoryBackend());
  const r = await s.create('  Teacher   interviews ');
  assert.equal(r.project.name, 'Teacher interviews');
  assert.equal((await s.list()).length, 1);
});
test('empty name is refused with a plain message', async () => {
  const s = createStore(memoryBackend());
  const r = await s.create('   ');
  assert.match(r.error, /type a name/);
  assert.equal((await s.list()).length, 0);
});
test('duplicate names are refused, ignoring case', async () => {
  const s = createStore(memoryBackend());
  await s.create('Study');
  assert.ok((await s.create('study')).error);
});
test('rename changes the name and keeps the id', async () => {
  const s = createStore(memoryBackend());
  const { project } = await s.create('Old');
  const r = await s.rename(project.id, 'New');
  assert.equal(r.project.id, project.id);
  assert.equal((await s.list())[0].name, 'New');
});
test('rename to its own name with different case is allowed; to another project is not', async () => {
  const s = createStore(memoryBackend());
  const a = (await s.create('Alpha')).project;
  await s.create('Beta');
  assert.ok(!(await s.rename(a.id, 'ALPHA')).error);
  assert.ok((await s.rename(a.id, 'beta')).error);
});
test('rename of a missing project gives an error', async () => {
  const s = createStore(memoryBackend());
  assert.ok((await s.rename('nope', 'x')).error);
});

test('two quick creates of the same name make one project', async () => {
  const s = createStore(memoryBackend());
  const [a, b] = await Promise.all([s.create('Race'), s.create('Race')]);
  assert.equal([a, b].filter(r => r.project).length, 1);
  assert.equal((await s.list()).length, 1);
});
test('rename to the same name reports unchanged', async () => {
  const s = createStore(memoryBackend());
  const { project } = await s.create('Same');
  assert.equal((await s.rename(project.id, 'Same')).unchanged, true);
});
test('a failing backend rejects, and the store keeps working afterwards', async () => {
  let fail = true;
  const good = memoryBackend();
  const bad = { getAll: () => fail ? Promise.reject(new Error('blocked')) : good.getAll(), put: p => good.put(p) };
  const s = createStore(bad);
  await assert.rejects(s.create('X'), /blocked/);
  fail = false;
  assert.ok((await s.create('X')).project);
});

// ---- transcripts (T02) ----
const prepared = (name, text) => ({ name, text, words: text.split(/\s+/).length, bytes: text.length });

test('add a transcript, list it without its text, read it back with its text', async () => {
  const s = createStore(memoryBackend());
  const { project } = await s.create('P');
  const r = await s.addFile(project.id, prepared('one.txt', 'hello there world'));
  assert.equal(r.file.name, 'one.txt');
  const list = await s.listFiles(project.id);
  assert.equal(list.length, 1);
  assert.equal(list[0].text, undefined);
  assert.equal(list[0].words, 3);
  assert.equal((await s.getFile(r.file.id)).text, 'hello there world');
});

test('transcripts belong to their own project', async () => {
  const s = createStore(memoryBackend());
  const a = (await s.create('A')).project, b = (await s.create('B')).project;
  await s.addFile(a.id, prepared('one.txt', 'x y'));
  assert.equal((await s.listFiles(a.id)).length, 1);
  assert.equal((await s.listFiles(b.id)).length, 0);
});

test('a same-named transcript in the same project gets (2); in another project it keeps its name', async () => {
  const s = createStore(memoryBackend());
  const a = (await s.create('A')).project, b = (await s.create('B')).project;
  await s.addFile(a.id, prepared('one.txt', 'x'));
  const r = await s.addFile(a.id, prepared('one.txt', 'y'));
  assert.equal(r.file.name, 'one (2).txt');
  assert.equal(r.renamed, true);
  assert.equal(r.originalName, 'one.txt');
  assert.equal((await s.addFile(b.id, prepared('one.txt', 'z'))).file.name, 'one.txt');
});

test('two quick adds of the same name both land, with different names', async () => {
  const s = createStore(memoryBackend());
  const { project } = await s.create('P');
  const rs = await Promise.all([s.addFile(project.id, prepared('t.txt', 'a')), s.addFile(project.id, prepared('t.txt', 'b'))]);
  assert.deepEqual(rs.map(r => r.file.name).sort(), ['t (2).txt', 't.txt']);
  assert.equal((await s.listFiles(project.id)).length, 2);
});

test('adding to a missing project gives an error and saves nothing', async () => {
  const s = createStore(memoryBackend());
  assert.ok((await s.addFile('nope', prepared('a.txt', 'x'))).error);
});

test('remove returns the full record; restore puts the same transcript back', async () => {
  const s = createStore(memoryBackend());
  const { project } = await s.create('P');
  const added = (await s.addFile(project.id, prepared('one.txt', 'keep these words'))).file;
  const removed = await s.removeFile(added.id);
  assert.equal(removed.file.text, 'keep these words');
  assert.equal((await s.listFiles(project.id)).length, 0);
  const back = await s.restoreFile(removed.file);
  assert.equal(back.file.id, added.id);
  assert.equal((await s.getFile(added.id)).text, 'keep these words');
});

test('restore does not clash if the name was taken in the meantime', async () => {
  const s = createStore(memoryBackend());
  const { project } = await s.create('P');
  const first = (await s.addFile(project.id, prepared('one.txt', 'first'))).file;
  const removed = await s.removeFile(first.id);
  await s.addFile(project.id, prepared('one.txt', 'second'));
  const back = await s.restoreFile(removed.file);
  assert.equal(back.file.name, 'one (2).txt');
  assert.equal((await s.listFiles(project.id)).length, 2);
});

test('removing a missing transcript gives an error', async () => {
  const s = createStore(memoryBackend());
  assert.ok((await s.removeFile('nope')).error);
});

test('a failing file save rejects and nothing is kept', async () => {
  const good = memoryBackend();
  const bad = Object.assign({}, good, { putFile: () => Promise.reject(new Error('quota')) });
  const s = createStore(bad);
  const { project } = await s.create('P');
  await assert.rejects(s.addFile(project.id, prepared('a.txt', 'x')), /quota/);
  assert.equal((await s.listFiles(project.id)).length, 0);
  assert.ok((await s.create('Q')).project);   // the store keeps working
});

// ---- codes and codings (T03) ----
async function setup(text) {
  const s = createStore(memoryBackend());
  const project = (await s.create('P')).project;
  const file = (await s.addFile(project.id, prepared('t.txt', text || 'Alpha beta gamma. Delta epsilon zeta. Eta theta iota.'))).file;
  return { s, project, file };
}

test('a code is kept, listed by name, and unique per project ignoring case', async () => {
  const { s, project } = await setup();
  const a = await s.createCode(project.id, '  Hope ');
  assert.equal(a.code.name, 'Hope');
  assert.equal(a.code.projectId, project.id);
  await s.createCode(project.id, 'Fear');
  assert.deepEqual((await s.listCodes(project.id)).map(c => c.name), ['Fear', 'Hope']);
  assert.match((await s.createCode(project.id, 'hope')).error, /already have a code called "Hope"/);
  assert.match((await s.createCode(project.id, '  ')).error, /type a name/);
  assert.equal((await s.listCodes(project.id)).length, 2);
});
test('the same code name is fine in another project', async () => {
  const { s, project } = await setup();
  const other = (await s.create('Other')).project;
  await s.createCode(project.id, 'Hope');
  assert.ok((await s.createCode(other.id, 'hope')).code);
  assert.equal((await s.listCodes(other.id)).length, 1);
});
test('two quick creates of the same code name make one code', async () => {
  const { s, project } = await setup();
  const rs = await Promise.all([s.createCode(project.id, 'Race'), s.createCode(project.id, 'race')]);
  assert.equal(rs.filter(r => r.code).length, 1);
  assert.equal((await s.listCodes(project.id)).length, 1);
});
test('two tabs creating the same code name at once make one code (the name is checked inside the write)', async () => {
  const backend = memoryBackend();
  const a = createStore(backend), b = createStore(backend);   // two tabs: each has its own one-at-a-time guard
  const project = (await a.create('P')).project;
  const rs = await Promise.all([a.createCode(project.id, 'Twin'), b.createCode(project.id, '  twin ')]);
  assert.equal(rs.filter(r => r.code).length, 1, 'one tab wins');
  const lost = rs.find(r => r.error);
  assert.match(lost.error, /already have a code called "/);
  assert.equal(lost.codesChanged, true, 'the losing tab is told to reload its codes');
  assert.equal((await a.listCodes(project.id)).length, 1);
});
test('a name clash says the codes changed, so the screen reloads them', async () => {
  const { s, project } = await setup();
  await s.createCode(project.id, 'Hope');
  const r = await s.createCode(project.id, 'HOPE');
  assert.equal(r.codesChanged, true);
  assert.equal((await s.createCode(project.id, '  ')).codesChanged, undefined);
});
test('a code for a missing project is refused', async () => {
  const { s } = await setup();
  assert.ok((await s.createCode('nope', 'x')).error);
});

test('tagging a passage makes one coding per code, with the quoted text cut from the transcript', async () => {
  const { s, project, file } = await setup();
  const fear = (await s.createCode(project.id, 'Fear')).code, hope = (await s.createCode(project.id, 'Hope')).code;
  const r = await s.addCodings(project.id, file.id, [fear.id, hope.id], { start: 17, end: 38 });   // spaces on both sides are trimmed
  assert.equal(r.codings.length, 2);
  assert.equal(r.codings[0].text, 'Delta epsilon zeta.');
  r.codings.forEach(c => { assert.equal(c.start, 18); assert.equal(c.end, 37); assert.equal(c.fileId, file.id); assert.equal(c.projectId, project.id); });
  const stored = await s.listFileCodings(file.id);
  assert.equal(stored.length, 2);
  assert.deepEqual((await s.codeCounts(project.id)), { [fear.id]: 1, [hope.id]: 1 });
});
test('the same code on the same passage twice is not made twice', async () => {
  const { s, project, file } = await setup();
  const fear = (await s.createCode(project.id, 'Fear')).code;
  await s.addCodings(project.id, file.id, [fear.id], { start: 0, end: 16 });
  const again = await s.addCodings(project.id, file.id, [fear.id, fear.id], { start: 0, end: 16 });
  assert.equal(again.codings.length, 0);
  assert.equal(again.skipped.length, 1);
  assert.equal((await s.listFileCodings(file.id)).length, 1);
});
test('overlapping and nested passages, and the same code on two passages, all count', async () => {
  const { s, project, file } = await setup();
  const fear = (await s.createCode(project.id, 'Fear')).code, hope = (await s.createCode(project.id, 'Hope')).code;
  await s.addCodings(project.id, file.id, [fear.id], { start: 0, end: 36 });
  await s.addCodings(project.id, file.id, [hope.id], { start: 6, end: 16 });     // nested
  await s.addCodings(project.id, file.id, [fear.id], { start: 30, end: 52 });    // overlaps the first
  const list = await s.listFileCodings(file.id);
  assert.deepEqual(list.map(c => [c.start, c.end]), [[0, 36], [6, 16], [30, 52]]);   // in reading order
  assert.deepEqual(await s.codeCounts(project.id), { [fear.id]: 2, [hope.id]: 1 });
});
test('counts add up across the transcripts of one project', async () => {
  const { s, project, file } = await setup();
  const file2 = (await s.addFile(project.id, prepared('u.txt', 'Another transcript here.'))).file;
  const fear = (await s.createCode(project.id, 'Fear')).code;
  await s.addCodings(project.id, file.id, [fear.id], { start: 0, end: 5 });
  await s.addCodings(project.id, file2.id, [fear.id], { start: 0, end: 7 });
  assert.equal((await s.codeCounts(project.id))[fear.id], 2);
  assert.equal((await s.listFileCodings(file2.id)).length, 1);
});
test('tagging refuses an empty passage, no codes, unknown codes and a transcript from another project', async () => {
  const { s, project, file } = await setup();
  const other = (await s.create('Other')).project;
  const fear = (await s.createCode(project.id, 'Fear')).code;
  assert.match((await s.addCodings(project.id, file.id, [fear.id], { start: 3, end: 3 })).error, /Pick a passage/);
  assert.match((await s.addCodings(project.id, file.id, [fear.id], { start: 17, end: 18 })).error, /Pick a passage/);   // only a space
  assert.match((await s.addCodings(project.id, file.id, [], { start: 0, end: 5 })).error, /at least one code/);
  assert.match((await s.addCodings(project.id, file.id, ['nope'], { start: 0, end: 5 })).error, /code could not be found/);
  assert.match((await s.addCodings(other.id, file.id, [fear.id], { start: 0, end: 5 })).error, /transcript could not be found/);
  assert.equal((await s.listFileCodings(file.id)).length, 0);
});
test('a passage is clamped to the transcript text', async () => {
  const { s, project, file } = await setup('short text');
  const fear = (await s.createCode(project.id, 'Fear')).code;
  const r = await s.addCodings(project.id, file.id, [fear.id], { start: 6, end: 9999 });
  assert.equal(r.codings[0].text, 'text');
  assert.equal(r.codings[0].end, 10);
});

test('removing a coding gives it back for Undo, and restoring puts the same record back', async () => {
  const { s, project, file } = await setup();
  const fear = (await s.createCode(project.id, 'Fear')).code;
  const made = (await s.addCodings(project.id, file.id, [fear.id], { start: 0, end: 16 })).codings;
  const gone = await s.removeCodings([made[0].id]);
  assert.deepEqual(gone.codings, made);
  assert.equal((await s.listFileCodings(file.id)).length, 0);
  assert.deepEqual(await s.codeCounts(project.id), {});
  const back = await s.restoreCodings(gone.codings);
  assert.equal(back.codings.length, 1);
  assert.deepEqual(await s.listFileCodings(file.id), made);
  assert.ok((await s.removeCodings(['nope'])).error);
});
test('restoring twice does not make a second copy', async () => {
  const { s, project, file } = await setup();
  const fear = (await s.createCode(project.id, 'Fear')).code;
  const made = (await s.addCodings(project.id, file.id, [fear.id], { start: 0, end: 16 })).codings;
  await s.restoreCodings(made);
  await s.restoreCodings(made);
  assert.equal((await s.listFileCodings(file.id)).length, 1);
});

test('removing a transcript removes its codings too; Undo brings both back, with the same ids', async () => {
  const { s, project, file } = await setup();
  const file2 = (await s.addFile(project.id, prepared('keep.txt', 'This one stays put.'))).file;
  const fear = (await s.createCode(project.id, 'Fear')).code, hope = (await s.createCode(project.id, 'Hope')).code;
  const a = (await s.addCodings(project.id, file.id, [fear.id, hope.id], { start: 0, end: 16 })).codings;
  const b = (await s.addCodings(project.id, file.id, [fear.id], { start: 17, end: 36 })).codings;
  await s.addCodings(project.id, file2.id, [fear.id], { start: 0, end: 4 });
  assert.equal((await s.codeCounts(project.id))[fear.id], 3);
  const removed = await s.removeFile(file.id);
  assert.equal(removed.codings.length, 3);
  assert.deepEqual((await s.listFileCodings(file.id)), []);
  assert.deepEqual(await s.codeCounts(project.id), { [fear.id]: 1 }, 'counts drop with the transcript');
  assert.equal((await s.listFileCodings(file2.id)).length, 1, 'other transcripts keep theirs');
  const back = await s.restoreFile(removed.file, removed.codings);
  assert.equal(back.file.id, file.id);
  const restored = await s.listFileCodings(file.id);
  assert.deepEqual(restored.map(c => c.id).sort(), a.concat(b).map(c => c.id).sort());
  assert.deepEqual(await s.codeCounts(project.id), { [fear.id]: 3, [hope.id]: 1 });
  assert.equal((await s.getFile(file.id)).text, 'Alpha beta gamma. Delta epsilon zeta. Eta theta iota.');
});
test('Undo of a transcript removal still works when the name was taken, and codings follow the file', async () => {
  const { s, project, file } = await setup();
  const fear = (await s.createCode(project.id, 'Fear')).code;
  await s.addCodings(project.id, file.id, [fear.id], { start: 0, end: 5 });
  const removed = await s.removeFile(file.id);
  await s.addFile(project.id, prepared('t.txt', 'new'));
  const back = await s.restoreFile(removed.file, removed.codings);
  assert.equal(back.file.name, 't (2).txt');
  assert.equal((await s.listFileCodings(file.id)).length, 1);
});
test('a transcript without codings still removes and restores as before', async () => {
  const { s, file } = await setup();
  const removed = await s.removeFile(file.id);
  assert.deepEqual(removed.codings, []);
  assert.ok((await s.restoreFile(removed.file, removed.codings)).file);
});
test('codes survive removing every transcript', async () => {
  const { s, project, file } = await setup();
  await s.createCode(project.id, 'Fear');
  await s.removeFile(file.id);
  assert.equal((await s.listCodes(project.id)).length, 1);
});
test('a failing coding save rejects and nothing is kept', async () => {
  const good = memoryBackend();
  const bad = Object.assign({}, good, { putCodingsForFile: () => Promise.reject(new Error('quota')) });
  const s = createStore(bad);
  const project = (await s.create('P')).project;
  const file = (await s.addFile(project.id, prepared('t.txt', 'Alpha beta.'))).file;
  const fear = (await s.createCode(project.id, 'Fear')).code;
  await assert.rejects(s.addCodings(project.id, file.id, [fear.id], { start: 0, end: 5 }), /quota/);
  assert.equal((await s.listFileCodings(file.id)).length, 0);
  assert.ok((await s.createCode(project.id, 'Other')).code);   // still works
});

// ---- audio and video (T10) ----
async function setupMedia(kind) {
  const s = createStore(memoryBackend());
  const project = (await s.create('Recorded interviews')).project;
  const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: kind === 'video' ? 'video/webm' : 'audio/wav' });
  const added = await s.addFile(project.id, { name: kind === 'video' ? 'talk.webm' : 'talk.wav', kind,
    mime: blob.type, blob, duration: 90, bytes: 4 });
  const code = (await s.createCode(project.id, 'Home')).code;
  return { s, project, file: added.file, code };
}

test('a recording keeps its Blob, kind and duration, but lists do not copy the media content', async () => {
  const { s, project, file } = await setupMedia('audio');
  const listed = (await s.listFiles(project.id))[0];
  assert.equal(listed.kind, 'audio');
  assert.equal(listed.duration, 90);
  assert.equal(listed.blob, undefined);
  const stored = await s.getFile(file.id);
  assert.equal(stored.blob.type, 'audio/wav');
  assert.deepEqual(new Uint8Array(await stored.blob.arrayBuffer()), new Uint8Array([1, 2, 3, 4]));
});

test('30 seconds of a recording can be coded and is still stored after the file is read again', async () => {
  const { s, project, file, code } = await setupMedia('audio');
  const r = await s.addCodings(project.id, file.id, [code.id], { start: 10, end: 40 });
  assert.equal(r.codings.length, 1);
  assert.equal(r.codings[0].start, 10);
  assert.equal(r.codings[0].end, 40);
  assert.equal(r.codings[0].text, '0:10 to 0:40');
  const reloaded = await s.getFile(file.id);
  assert.equal(reloaded.duration, 90);
  assert.deepEqual(await s.listFileCodings(file.id), r.codings);
  assert.deepEqual(await s.codeCounts(project.id), { [code.id]: 1 });
});

test('media time ranges reject empty, reversed, non-numeric and out-of-duration stretches', async () => {
  const { s, project, file, code } = await setupMedia('video');
  for (const range of [{ start: 5, end: 5 }, { start: 8, end: 7 }, { start: -1, end: 5 }, { start: 0, end: 91 },
    { start: '0', end: 30 }, { start: 0, end: NaN }, null]) {
    const r = await s.addCodings(project.id, file.id, [code.id], range);
    assert.match(r.error, /Pick a stretch of time/);
  }
  assert.deepEqual(await s.listFileCodings(file.id), []);
});

test('a duplicate media coding is skipped and removal can be undone without changing the recording', async () => {
  const { s, project, file, code } = await setupMedia('audio');
  const made = (await s.addCodings(project.id, file.id, [code.id], { start: 10, end: 40 })).codings;
  const duplicate = await s.addCodings(project.id, file.id, [code.id], { start: 10, end: 40 });
  assert.equal(duplicate.codings.length, 0);
  assert.equal(duplicate.skipped.length, 1);
  const removed = await s.removeCodings([made[0].id]);
  assert.deepEqual(await s.listFileCodings(file.id), []);
  await s.restoreCodings(removed.codings);
  assert.deepEqual(await s.listFileCodings(file.id), made);
  assert.equal((await s.getFile(file.id)).blob.size, 4);
});

test('media stretches share passage memos and Undo with transcript passages', async () => {
  const { s, project, file } = await setupMedia('audio');
  const saved = await s.setPassageMemo(project.id, file.id, 10, 40, 'She laughs here.');
  assert.equal(saved.memo.text, '0:10 to 0:40');
  assert.equal(saved.memo.memo, 'She laughs here.');
  assert.equal((await s.listPassageMemos(file.id))[0].id, saved.memo.id);
  const cleared = await s.setPassageMemo(project.id, file.id, 10, 40, '');
  assert.equal(cleared.memo, null);
  const restored = await s.setPassageMemo(project.id, file.id, 10, 40, '', { record: cleared.beforeRecord });
  assert.equal(restored.memo.memo, 'She laughs here.');
  assert.match((await s.setPassageMemo(project.id, file.id, 10, 91, 'No.')).error, /stretch of time/);
});

test('media survives export and import with its Blob and coding intact', async () => {
  const { s, project, file, code } = await setupMedia('audio');
  await s.addCodings(project.id, file.id, [code.id], { start: 10, end: 40 });
  const exported = (await s.exportProject(project.id)).data;
  const target = createStore(memoryBackend());
  const opened = await target.importProject(exported);
  const data = (await target.exportProject(opened.project.id)).data;
  assert.equal(data.files[0].kind, 'audio');
  assert.equal(data.files[0].blob.size, 4);
  assert.equal(data.codings[0].start, 10);
  assert.equal(data.codings[0].end, 40);
  assert.notEqual(data.files[0].id, file.id);
});

// ---- two windows at once (fix round 1) ----
test('removing a transcript is one step: a tag made at the same time never leaves an orphan, in either order', async () => {
  for (let round = 0; round < 40; round++) {
    const backend = memoryBackend();
    const a = createStore(backend), b = createStore(backend);   // two windows on one database
    const project = (await a.create('P')).project;
    const file = (await a.addFile(project.id, prepared('t.txt', 'Alpha beta gamma. Delta.'))).file;
    const code = (await a.createCode(project.id, 'Fear')).code;
    if (round % 2) await a.addCodings(project.id, file.id, [code.id], { start: 0, end: 5 });
    const jobs = round % 4 < 2
      ? [b.addCodings(project.id, file.id, [code.id], { start: 6, end: 10 }), a.removeFile(file.id)]
      : [a.removeFile(file.id), b.addCodings(project.id, file.id, [code.id], { start: 6, end: 10 })];
    await Promise.all(jobs);
    const left = await backend.getCodings(project.id);
    for (const c of left) assert.ok(await backend.getFile(c.fileId), 'no coding without its transcript (round ' + round + ')');
  }
});
test('a tag is refused with a plain message if the transcript was removed after it was checked', async () => {
  const backend = memoryBackend();
  const s = createStore(backend);
  const project = (await s.create('P')).project;
  const file = (await s.addFile(project.id, prepared('t.txt', 'Alpha beta gamma.'))).file;
  const code = (await s.createCode(project.id, 'Fear')).code;
  const real = await backend.getFile(file.id);
  // a window whose read still shows the transcript, while another window has just removed it
  const stale = Object.assign({}, backend, { getFile: async () => real });
  await backend.removeFileCascade(file.id);
  const r = await createStore(stale).addCodings(project.id, file.id, [code.id], { start: 0, end: 5 });
  assert.match(r.error, /removed in another window/);
  assert.deepEqual(await backend.getCodings(project.id), [], 'nothing was written');
});
test('Undo of a coding removal is refused, not half done, if the transcript has gone', async () => {
  const backend = memoryBackend();
  const s = createStore(backend);
  const project = (await s.create('P')).project;
  const file = (await s.addFile(project.id, prepared('t.txt', 'Alpha beta gamma.'))).file;
  const code = (await s.createCode(project.id, 'Fear')).code;
  const made = (await s.addCodings(project.id, file.id, [code.id], { start: 0, end: 5 })).codings;
  await s.removeCodings([made[0].id]);
  await s.removeFile(file.id);
  assert.ok((await s.restoreCodings(made)).error);
  assert.deepEqual(await backend.getCodings(project.id), []);
});
test('removal always reports the codings it removed, even when another window added one first', async () => {
  const backend = memoryBackend();
  const a = createStore(backend), b = createStore(backend);
  const project = (await a.create('P')).project;
  const file = (await a.addFile(project.id, prepared('t.txt', 'Alpha beta gamma.'))).file;
  const code = (await a.createCode(project.id, 'Fear')).code;
  await b.addCodings(project.id, file.id, [code.id], { start: 0, end: 5 });   // the other window, before a's screen knew
  const removed = await a.removeFile(file.id);
  assert.equal(removed.codings.length, 1);
  assert.ok((await a.restoreFile(removed.file, removed.codings)).file);
  assert.equal((await a.listFileCodings(file.id)).length, 1);
});

// ---- fix round 2 ----
test('Undo of a removal reports only what was really put back (a duplicate is not counted twice)', async () => {
  const { s, project, file } = await setup();
  const fear = (await s.createCode(project.id, 'Fear')).code;
  const a = (await s.addCodings(project.id, file.id, [fear.id], { start: 0, end: 16 })).codings;
  const b = (await s.addCodings(project.id, file.id, [fear.id], { start: 18, end: 36 })).codings;
  await s.removeCodings([a[0].id, b[0].id]);
  await s.addCodings(project.id, file.id, [fear.id], { start: 0, end: 16 });   // another window tags the first passage again
  const back = await s.restoreCodings(a.concat(b));
  assert.deepEqual(back.codings.map(c => c.id), [b[0].id], 'only the second came back');
  assert.equal((await s.listFileCodings(file.id)).length, 2);
  assert.equal((await s.codeCounts(project.id))[fear.id], 2, 'storage and the written list agree');
});
test('a new code can be taken back while it has no passages', async () => {
  const { s, project } = await setup();
  const code = (await s.createCode(project.id, 'Fear')).code;
  assert.deepEqual(await s.removeCode(code.id), { removed: true });
  assert.equal((await s.listCodes(project.id)).length, 0);
  assert.ok((await s.createCode(project.id, 'Fear')).code, 'the name is free again');
});
test('a code that has passages cannot be taken back, and nothing changes', async () => {
  const { s, project, file } = await setup();
  const code = (await s.createCode(project.id, 'Fear')).code;
  await s.addCodings(project.id, file.id, [code.id], { start: 0, end: 5 });
  assert.match((await s.removeCode(code.id)).error, /has passages now/);
  assert.equal((await s.listCodes(project.id)).length, 1);
  assert.equal((await s.listFileCodings(file.id)).length, 1);
  assert.match((await s.removeCode('nope')).error, /could not be found/);
});
// ---- fix round 3: the code is checked inside the write ----
// A backend wrapper that runs a hook right after the store has read the codes, which is exactly the window
// between "read the codes" and "write the codings".
function windowBackend(real) {
  const w = Object.assign({}, real);
  w.afterReadingCodes = null;
  w.getCodes = async (projectId) => {
    const r = await real.getCodes(projectId);
    if (w.afterReadingCodes) { const h = w.afterReadingCodes; w.afterReadingCodes = null; await h(); }
    return r;
  };
  return w;
}
async function orphans(backend, projectId) {
  const codes = await backend.getCodes(projectId);
  return (await backend.getCodings(projectId)).filter(c => !codes.some(k => k.id === c.codeId));
}

test('a code taken back between the read and the write: the tag is refused and nothing is written', async () => {
  const real = memoryBackend(), w = windowBackend(real);
  const other = createStore(real), s = createStore(w);
  const project = (await s.create('P')).project;
  const file = (await s.addFile(project.id, prepared('t.txt', 'Alpha beta gamma.'))).file;
  const code = (await s.createCode(project.id, 'Fear')).code;
  w.afterReadingCodes = async () => { assert.deepEqual(await other.removeCode(code.id), { removed: true }); };
  const r = await s.addCodings(project.id, file.id, [code.id], { start: 0, end: 5 });
  assert.match(r.error, /code was removed in another window, so nothing was tagged/);
  assert.deepEqual(await real.getCodings(project.id), []);
  assert.deepEqual(await orphans(real, project.id), []);
});
test('a code taken back between the read and the write: Undo of a removed tag is refused and nothing is written', async () => {
  const real = memoryBackend(), w = windowBackend(real);
  const other = createStore(real), s = createStore(w);
  const project = (await s.create('P')).project;
  const file = (await s.addFile(project.id, prepared('t.txt', 'Alpha beta gamma.'))).file;
  const code = (await s.createCode(project.id, 'Fear')).code;
  const made = (await s.addCodings(project.id, file.id, [code.id], { start: 0, end: 5 })).codings;
  await s.removeCodings([made[0].id]);   // now the code has no passages, so another window may take it back
  w.afterReadingCodes = async () => { assert.deepEqual(await other.removeCode(code.id), { removed: true }); };
  const r = await s.restoreCodings(made);
  assert.match(r.error, /code was removed in another window, so nothing was put back/);
  assert.deepEqual(await real.getCodings(project.id), []);
  assert.deepEqual(await orphans(real, project.id), []);
});
test('with two codes, one gone: none of the codings are written', async () => {
  const real = memoryBackend(), w = windowBackend(real);
  const other = createStore(real), s = createStore(w);
  const project = (await s.create('P')).project;
  const file = (await s.addFile(project.id, prepared('t.txt', 'Alpha beta gamma.'))).file;
  const a = (await s.createCode(project.id, 'A')).code, b = (await s.createCode(project.id, 'B')).code;
  w.afterReadingCodes = async () => { await other.removeCode(b.id); };
  assert.ok((await s.addCodings(project.id, file.id, [a.id, b.id], { start: 0, end: 5 })).error);
  assert.deepEqual(await real.getCodings(project.id), [], 'not even the one for the code that is still there');
});
test('when the code is still there, the same window changes nothing', async () => {
  const real = memoryBackend(), w = windowBackend(real);
  const s = createStore(w);
  const project = (await s.create('P')).project;
  const file = (await s.addFile(project.id, prepared('t.txt', 'Alpha beta gamma.'))).file;
  const code = (await s.createCode(project.id, 'Fear')).code;
  w.afterReadingCodes = async () => {};
  assert.equal((await s.addCodings(project.id, file.id, [code.id], { start: 0, end: 5 })).codings.length, 1);
});

// ---- fix round 3b: undoing a transcript removal checks the codes too ----
test('Undo of a transcript removal leaves out tags whose code was taken back, and says how many', async () => {
  const backend = memoryBackend();
  const a = createStore(backend), b = createStore(backend);
  const project = (await a.create('P')).project;
  const file = (await a.addFile(project.id, prepared('t.txt', 'Alpha beta gamma. Delta epsilon.'))).file;
  const keep = (await a.createCode(project.id, 'Keep')).code, gone = (await a.createCode(project.id, 'Gone')).code;
  await a.addCodings(project.id, file.id, [keep.id, gone.id], { start: 0, end: 5 });
  await a.addCodings(project.id, file.id, [gone.id], { start: 6, end: 10 });
  const removed = await a.removeFile(file.id);
  assert.equal(removed.codings.length, 3);
  assert.deepEqual(await b.removeCode(gone.id), { removed: true }, 'with the transcript gone, the code has no passages');
  const back = await a.restoreFile(removed.file, removed.codings);
  assert.equal(back.file.id, file.id, 'the transcript comes back');
  assert.equal(back.lostTags, 2);
  const left = await backend.getCodings(project.id);
  assert.deepEqual(left.map(c => c.codeId), [keep.id], 'only the tag whose code still exists');
  const codes = await backend.getCodes(project.id);
  left.forEach(c => assert.ok(codes.some(k => k.id === c.codeId)));
});
test('Undo of a transcript removal with every code still there loses nothing', async () => {
  const { s, project, file } = await setup();
  const code = (await s.createCode(project.id, 'Fear')).code;
  await s.addCodings(project.id, file.id, [code.id], { start: 0, end: 5 });
  const removed = await s.removeFile(file.id);
  const back = await s.restoreFile(removed.file, removed.codings);
  assert.equal(back.lostTags, 0);
  assert.equal((await s.listFileCodings(file.id)).length, 1);
});
test('a refusal because a code is gone says the codes changed, so the screen can read them again', async () => {
  const real = memoryBackend(), w = windowBackend(real);
  const other = createStore(real), s = createStore(w);
  const project = (await s.create('P')).project;
  const file = (await s.addFile(project.id, prepared('t.txt', 'Alpha beta gamma.'))).file;
  const code = (await s.createCode(project.id, 'Fear')).code;
  w.afterReadingCodes = async () => { await other.removeCode(code.id); };
  assert.equal((await s.addCodings(project.id, file.id, [code.id], { start: 0, end: 5 })).codesChanged, true);
});

// ---- last fixes: every missing-code refusal tells the screen to reload the codes ----
test('tagging with a code that is already gone says the codes changed', async () => {
  const { s, project, file } = await setup();
  const code = (await s.createCode(project.id, 'Fear')).code;
  await s.removeCode(code.id);
  const r = await s.addCodings(project.id, file.id, [code.id], { start: 0, end: 5 });
  assert.match(r.error, /could not be found/);
  assert.equal(r.codesChanged, true);
});
test('putting a tag back for a code that is already gone says the codes changed', async () => {
  const { s, project, file } = await setup();
  const code = (await s.createCode(project.id, 'Fear')).code;
  const made = (await s.addCodings(project.id, file.id, [code.id], { start: 0, end: 5 })).codings;
  await s.removeCodings([made[0].id]);
  await s.removeCode(code.id);
  const r = await s.restoreCodings(made);
  assert.match(r.error, /could not be found/);
  assert.equal(r.codesChanged, true);
});

// ---- project files (T06) ----
async function completeProject() {
  const s = createStore(memoryBackend(), () => '2026-12-21T00:00:00.000Z');
  const project = (await s.create('Portable study')).project;
  const file = (await s.addFile(project.id, prepared('one.txt', 'Alpha beta gamma. Delta epsilon.'))).file;
  const parent = (await s.createCode(project.id, 'Parent')).code;
  const child = (await s.createCode(project.id, 'Child')).code;
  await s.updateCode(parent.id, { description: 'A description.', example: 'An example.', memo: 'A code memo.' });
  await s.updateCode(child.id, { parentId: parent.id });
  await s.addCodings(project.id, file.id, [parent.id, child.id], { start: 0, end: 5 });
  await s.setPassageMemo(project.id, file.id, 0, 5, 'A passage memo.');
  await s.setProjectMemo(project.id, 'A project memo.');
  return await s.exportProject(project.id);
}

// A project's content with ids replaced by what they point to, so two copies with different ids compare equal.
function content(d) {
  const fileName = new Map(d.files.map(f => [f.id, f.name])), codeName = new Map(d.codes.map(c => [c.id, c.name]));
  const strip = (r) => { const o = Object.assign({}, r); delete o.id; delete o.projectId; return o; };
  const byKey = (a, b) => a.k < b.k ? -1 : a.k > b.k ? 1 : 0;
  return {
    project: strip(d.project),
    files: d.files.map(f => Object.assign(strip(f), { k: f.name })).sort(byKey),
    codes: d.codes.map(c => Object.assign(strip(c), { k: c.name, parentId: c.parentId == null ? c.parentId : codeName.get(c.parentId) })).sort(byKey),
    codings: d.codings.map(c => Object.assign(strip(c), { fileId: fileName.get(c.fileId), codeId: codeName.get(c.codeId),
      k: [fileName.get(c.fileId), codeName.get(c.codeId), c.start, c.end].join('|') })).sort(byKey),
    passageMemos: d.passageMemos.map(m => Object.assign(strip(m), { fileId: fileName.get(m.fileId),
      k: [fileName.get(m.fileId), m.start, m.end].join('|') })).sort(byKey),
  };
}

test('export includes every record; import into a fresh store brings back the same project with new ids', async () => {
  const exported = await completeProject();
  assert.equal(exported.data.files[0].text, 'Alpha beta gamma. Delta epsilon.');
  assert.equal(exported.data.codes.length, 2);
  assert.equal(exported.data.codings.length, 2);
  assert.equal(exported.data.passageMemos[0].memo, 'A passage memo.');
  assert.equal(exported.data.project.memo, 'A project memo.');
  const target = createStore(memoryBackend());
  const opened = await target.importProject(exported.data);
  assert.notEqual(opened.project.id, exported.data.project.id);
  assert.equal(opened.renamedFrom, undefined);
  const back = (await target.exportProject(opened.project.id)).data;
  assert.deepEqual(content(back), content(exported.data));
  const child = back.codes.find(c => c.name === 'Child'), parent = back.codes.find(c => c.name === 'Parent');
  assert.equal(child.parentId, parent.id, 'the code tree link points at the new parent id');
  assert.equal(back.passageMemos[0].id, 'pm:' + back.files[0].id + ':0:5', 'the passage memo key uses the new file id');
});

test('exporting a missing project gives a plain error', async () => {
  const s = createStore(memoryBackend());
  assert.match((await s.exportProject('missing')).error, /could not be found/);
});

test('opening the same file twice adds a second project with a new name and changes nothing else', async () => {
  const exported = await completeProject(), target = createStore(memoryBackend());
  const first = await target.importProject(exported.data);
  const before = await target.exportProject(first.project.id);
  const second = await target.importProject(exported.data);
  assert.equal(second.project.name, 'Portable study (2)');
  assert.equal(second.renamedFrom, 'Portable study');
  assert.notEqual(second.project.id, first.project.id);
  assert.deepEqual((await target.exportProject(first.project.id)).data, before.data, 'the first copy is untouched');
  assert.equal((await target.importProject(exported.data)).project.name, 'Portable study (3)');
  assert.equal((await target.list()).length, 3);
});

test('a file whose ids match records already here still opens, and nothing already here changes', async () => {
  const exported = await completeProject(), target = createStore(memoryBackend());
  const first = await target.importProject(exported.data);
  const here = (await target.exportProject(first.project.id)).data;
  const clash = JSON.parse(JSON.stringify(here));   // a hostile file that reuses every id already in this browser
  clash.project.name = 'Another project';
  const opened = await target.importProject(clash);
  assert.equal(opened.project.name, 'Another project');
  assert.deepEqual((await target.exportProject(first.project.id)).data, here);
  assert.deepEqual(content((await target.exportProject(opened.project.id)).data), content(Object.assign({}, here, { project: clash.project })));
});

test('two quick opens of one file make two separate projects with different names, even from two store instances', async () => {
  const exported = await completeProject(), backend = memoryBackend();
  const a = createStore(backend), b = createStore(backend);
  const results = await Promise.all([a.importProject(exported.data), b.importProject(exported.data)]);
  assert.deepEqual(results.map(r => r.project.name).sort(), ['Portable study', 'Portable study (2)']);
  assert.equal((await a.list()).length, 2);
});

test('a large file opens with every record kept: new ids never collide with each other', async () => {
  const s = createStore(memoryBackend());
  const project = (await s.create('Big study')).project;
  const text = 'word '.repeat(5000);
  const file = (await s.addFile(project.id, prepared('big.txt', text))).file;
  const code = (await s.createCode(project.id, 'Tag')).code;
  for (let i = 0; i < 4000; i++) await s.addCodings(project.id, file.id, [code.id], { start: i, end: i + 1 });
  const exported = (await s.exportProject(project.id)).data;
  assert.ok(exported.codings.length >= 3000);
  const target = createStore(memoryBackend());
  const opened = await target.importProject(exported);
  const back = (await target.exportProject(opened.project.id)).data;
  assert.equal(back.codings.length, exported.codings.length);
  assert.equal(new Set(back.codings.map(c => c.id)).size, back.codings.length);
});

// ---- delete projects and wipe all data (T06b) ----
test('deleting a project removes every one of its records and leaves another project exactly unchanged', async () => {
  const exported = (await completeProject()).data, backend = memoryBackend(), s = createStore(backend);
  const gone = (await s.importProject(exported)).project;
  const keep = (await s.importProject(exported)).project;
  const goneData = (await s.exportProject(gone.id)).data;
  const keepBefore = (await s.exportProject(keep.id)).data;
  const removed = await s.deleteProject(gone.id);
  assert.equal(removed.project.id, gone.id);
  assert.deepEqual(removed.fileIds.slice().sort(), goneData.files.map(f => f.id).sort(), 'says which transcripts went');
  assert.deepEqual(removed.codeIds.slice().sort(), goneData.codes.map(c => c.id).sort(), 'says which codes went');
  assert.deepEqual((await s.list()).map(p => p.id), [keep.id]);
  assert.ok((await s.exportProject(gone.id)).error);
  assert.deepEqual((await s.exportProject(keep.id)).data, keepBefore);
  assert.deepEqual(await backend.getFiles(gone.id), []);
  assert.deepEqual(await backend.getCodes(gone.id), []);
  assert.deepEqual(await backend.getCodings(gone.id), []);
  for (const f of goneData.files) {
    assert.equal(await backend.getFile(f.id), undefined);
    assert.deepEqual(await backend.getPassageMemos(f.id), []);
  }
  for (const c of goneData.codings) assert.equal(await backend.getCoding(c.id), undefined);
});

test('deleting a missing project gives a plain error; two quick deletes only succeed once', async () => {
  const s = createStore(memoryBackend());
  assert.match((await s.deleteProject('missing')).error, /could not be found/);
  const project = (await s.create('Once')).project;
  const results = await Promise.all([s.deleteProject(project.id), s.deleteProject(project.id)]);
  assert.equal(results.filter(r => r.project).length, 1);
  assert.equal(results.filter(r => r.error).length, 1);
  assert.deepEqual(await s.list(), []);
});

test('a failed project deletion rejects, keeps the project, and the store works afterwards', async () => {
  const good = memoryBackend();
  let fail = true;
  const bad = Object.assign({}, good, { removeProjectCascade: id => fail ? Promise.reject(new Error('aborted')) : good.removeProjectCascade(id) });
  const s = createStore(bad), project = (await s.create('Still here')).project;
  await assert.rejects(s.deleteProject(project.id), /aborted/);
  assert.equal((await s.list()).length, 1);
  fail = false;
  assert.equal((await s.deleteProject(project.id)).project.id, project.id);
  assert.deepEqual(await s.list(), []);
});

test('removeAll wipes every store and the same store can start a new project afterwards', async () => {
  const exported = (await completeProject()).data, backend = memoryBackend(), s = createStore(backend);
  const first = (await s.importProject(exported)).project;
  const second = (await s.importProject(exported)).project;
  const old = (await s.exportProject(first.id)).data;
  await s.removeAll();
  assert.deepEqual(await s.list(), []);
  for (const id of [first.id, second.id]) {
    assert.deepEqual(await backend.getFiles(id), []);
    assert.deepEqual(await backend.getCodes(id), []);
    assert.deepEqual(await backend.getCodings(id), []);
  }
  for (const f of old.files) {
    assert.equal(await backend.getFile(f.id), undefined);
    assert.deepEqual(await backend.getPassageMemos(f.id), []);
  }
  const fresh = await s.create('After the study');
  assert.equal(fresh.project.name, 'After the study');
  assert.ok((await s.addFile(fresh.project.id, prepared('new.txt', 'New text.'))).file);
  assert.equal((await s.list()).length, 1);
});

test('deleting a project while another window adds a transcript or code never leaves an orphan', async () => {
  for (let round = 0; round < 30; round++) {
    const backend = memoryBackend(), a = createStore(backend), b = createStore(backend);
    const project = (await a.create('Race to delete')).project;
    const addFile = () => b.addFile(project.id, prepared('new.txt', 'New transcript.'));
    const addCode = () => b.createCode(project.id, 'New code');
    const del = () => a.deleteProject(project.id);
    const jobs = round % 2 ? [addFile(), del(), addCode()] : [addCode(), addFile(), del()];
    await Promise.all(jobs);
    assert.equal(await backend.getProjectData(project.id), null, 'project is gone (round ' + round + ')');
    assert.deepEqual(await backend.getFiles(project.id), [], 'no transcript without its project (round ' + round + ')');
    assert.deepEqual(await backend.getCodes(project.id), [], 'no code without its project (round ' + round + ')');
  }
});

test('deleting a project while another window restores a transcript leaves no records behind', async () => {
  for (let round = 0; round < 20; round++) {
    const backend = memoryBackend(), a = createStore(backend), b = createStore(backend);
    const project = (await a.create('Restore race')).project;
    const file = (await a.addFile(project.id, prepared('old.txt', 'Alpha beta gamma.'))).file;
    const code = (await a.createCode(project.id, 'Code')).code;
    await a.addCodings(project.id, file.id, [code.id], { start: 0, end: 5 });
    await a.setPassageMemo(project.id, file.id, 0, 5, 'Memo.');
    const removed = await a.removeFile(file.id);
    const restore = () => b.restoreFile(removed.file, removed.codings, removed.memos);
    const del = () => a.deleteProject(project.id);
    await Promise.all(round % 2 ? [restore(), del()] : [del(), restore()]);
    assert.equal(await backend.getProjectData(project.id), null);
    assert.deepEqual(await backend.getFiles(project.id), []);
    assert.deepEqual(await backend.getCodings(project.id), []);
    assert.deepEqual(await backend.getPassageMemos(file.id), []);
  }
});

test('a stale screen cannot add or restore work after its project was deleted', async () => {
  const backend = memoryBackend(), s = createStore(backend);
  const project = (await s.create('Deleted elsewhere')).project;
  const file = (await s.addFile(project.id, prepared('old.txt', 'Alpha beta.'))).file;
  const code = (await s.createCode(project.id, 'Code')).code;
  await s.addCodings(project.id, file.id, [code.id], { start: 0, end: 5 });
  const removed = await s.removeFile(file.id);
  const stale = Object.assign({}, backend, { getAll: async () => [project] });
  await backend.removeProjectCascade(project.id);
  const oldScreen = createStore(stale);
  assert.match((await oldScreen.addFile(project.id, prepared('new.txt', 'New.'))).error, /deleted in another window/);
  assert.match((await oldScreen.createCode(project.id, 'New code')).error, /deleted in another window/);
  assert.match((await oldScreen.restoreFile(removed.file, removed.codings, removed.memos)).error, /deleted in another window/);
  assert.deepEqual(await backend.getFiles(project.id), []);
  assert.deepEqual(await backend.getCodes(project.id), []);
  assert.deepEqual(await backend.getCodings(project.id), []);
});

// ---- transcripts made from recordings (T11) ----
const Speech = require('../speech.js');
const recording = () => ({ name: 'talk.m4a', kind: 'audio', mime: 'audio/mp4', blob: new Blob(['abc']), bytes: 3, duration: 90 });
const spoken = () => Speech.build('the cat sat on a mat'.split(' ').map((w, i) => ({ text: ' ' + w, t0: i, t1: i + 0.5 })));
async function withTranscript() {
  const s = createStore(memoryBackend());
  const project = (await s.create('P')).project;
  const rec = (await s.addFile(project.id, recording())).file;
  const made = Object.assign({ model: 'tiny', language: 'en' }, spoken());
  const file = (await s.addTranscript(project.id, rec.id, made)).file;
  const code = (await s.createCode(project.id, 'Pets')).code;
  return { s, project, rec, made, file, code };
}
const tag = (w, phrase, codeId) => {
  const start = 'the cat sat on a mat'.indexOf(phrase);
  return w.s.addCodings(w.project.id, w.file.id, [codeId || w.code.id], { start, end: start + phrase.length });
};

test('a transcript is added beside its recording, named after it, without word times in lists', async () => {
  const w = await withTranscript();
  assert.equal(w.file.name, 'talk.m4a (transcript)');
  const second = (await w.s.addTranscript(w.project.id, w.rec.id, w.made)).file;
  assert.equal(second.name, 'talk.m4a (transcript) (2)');
  const listed = (await w.s.listFiles(w.project.id)).find(f => f.id === w.file.id);
  assert.deepEqual(listed.timing, { recordingId: w.rec.id, model: 'tiny', language: 'en' });
  const full = await w.s.getFile(w.file.id);
  assert.deepEqual(full.timing.marks, w.made.marks);
  assert.equal(full.words, 6);
  assert.ok((await w.s.addTranscript(w.project.id, w.rec.id, Object.assign({}, w.made, { marks: [0, 999, 0, 1] }))).error);
  assert.ok((await w.s.addTranscript(w.project.id, w.file.id, w.made)).error, 'a transcript is not a recording');
});

test('no transcript is added once the recording or project has been deleted', async () => {
  const w = await withTranscript();
  await w.s.removeFile(w.rec.id);
  assert.match((await w.s.addTranscript(w.project.id, w.rec.id, w.made)).error, /recording was deleted/);
  await w.s.deleteProject(w.project.id);
  assert.match((await w.s.addTranscript(w.project.id, w.rec.id, w.made)).error, /project was deleted/);
});

test('deleting the recording keeps the transcript, and undo links them again', async () => {
  const w = await withTranscript();
  const gone = await w.s.removeFile(w.rec.id);
  assert.equal((await w.s.getFile(w.file.id)).timing.recordingId, w.rec.id);
  await w.s.restoreFile(gone.file, gone.codings, gone.memos);
  assert.equal((await w.s.getFile(w.rec.id)).id, w.rec.id);
});

test('correcting a line moves codes and memos with it, and undo puts everything back', async () => {
  const w = await withTranscript();
  await tag(w, 'mat');
  await w.s.setPassageMemo(w.project.id, w.file.id, 15, 20, 'About the mat.');
  const before = { file: await w.s.getFile(w.file.id), codings: await w.s.listFileCodings(w.file.id), memos: await w.s.listPassageMemos(w.file.id) };
  const r = await w.s.editLine(w.file.id, 0, 'the cat sat on a mat', 'the black cat sat on a mat');
  assert.equal(r.text, 'the black cat sat on a mat');
  const coding = (await w.s.listFileCodings(w.file.id))[0];
  assert.equal(r.text.slice(coding.start, coding.end), 'mat');
  const memo = (await w.s.listPassageMemos(w.file.id))[0];
  assert.equal(memo.id, 'pm:' + w.file.id + ':' + memo.start + ':' + memo.end);
  assert.equal(memo.text, 'a mat');
  assert.equal((await w.s.getFile(w.file.id)).words, 7);
  assert.equal((await w.s.undoEditLine(r.undo)).text, 'the cat sat on a mat');
  assert.deepEqual(await w.s.getFile(w.file.id), before.file);
  assert.deepEqual(await w.s.listFileCodings(w.file.id), before.codings);
  assert.deepEqual(await w.s.listPassageMemos(w.file.id), before.memos);
});

test('passages that become the same words are merged, and undo separates them', async () => {
  const w = await withTranscript();
  await tag(w, 'sat on a mat');
  await tag(w, 'sat on a');
  await w.s.setPassageMemo(w.project.id, w.file.id, 8, 20, 'long');
  await w.s.setPassageMemo(w.project.id, w.file.id, 8, 16, 'short');
  const r = await w.s.editLine(w.file.id, 0, 'the cat sat on a mat', 'the cat sat on a');
  assert.equal((await w.s.listFileCodings(w.file.id)).length, 1);
  assert.equal((await w.s.listPassageMemos(w.file.id))[0].memo.split('\n\n').length, 2);
  await w.s.undoEditLine(r.undo);
  assert.equal((await w.s.listFileCodings(w.file.id)).length, 2);
  assert.equal((await w.s.listPassageMemos(w.file.id)).length, 2);
});

test('refusals change nothing', async () => {
  const w = await withTranscript();
  await tag(w, 'cat');
  const before = await w.s.getFile(w.file.id);
  const r = await w.s.editLine(w.file.id, 0, 'the cat sat on a mat', 'the sat on a mat');
  assert.equal(r.refused, 'coding');
  assert.equal(r.error, 'This change would remove words you have coded. Remove the code first, or keep some of those words.');
  assert.equal((await w.s.editLine(w.file.id, 0, 'something else', 'x')).refused, 'changed');
  assert.equal((await w.s.editLine(w.file.id, 0, 'the cat sat on a mat', '  ')).refused, 'blank');
  assert.deepEqual(await w.s.getFile(w.file.id), before);
});

test('two tabs: a stale edit, undo or tag is refused', async () => {
  const backend = memoryBackend(), a = createStore(backend), b = createStore(backend);
  const project = (await a.create('P')).project;
  const rec = (await a.addFile(project.id, recording())).file;
  const file = (await a.addTranscript(project.id, rec.id, Object.assign({ model: 'tiny', language: 'en' }, spoken()))).file;
  const code = (await a.createCode(project.id, 'Pets')).code;
  const line = 'the cat sat on a mat';
  const [one, two] = await Promise.all([a.editLine(file.id, 0, line, 'the dog sat on a mat'), b.editLine(file.id, 0, line, 'the fox sat on a mat')]);
  assert.ok(one.undo);
  assert.equal(two.refused, 'changed');
  await b.addCodings(project.id, file.id, [code.id], { start: 4, end: 7 });
  assert.equal((await a.undoEditLine(one.undo)).refused, 'changed', 'a code was added since');
  // A code picked before a correction must not land on different words.
  const made = [{ id: 'c-old', projectId: project.id, fileId: file.id, codeId: code.id, start: 4, end: 7, text: 'cat', created: 'x' }];
  assert.ok((await a.restoreCodings(made)).error);
  await assert.doesNotReject(backend.putCodingsForFile(file.id, made));
  assert.deepEqual(await backend.putCodingsForFile(file.id, made), { missing: 'changed' });
});

test('an opened copy of a transcript points at the copied recording', async () => {
  const w = await withTranscript();
  const data = (await w.s.exportProject(w.project.id)).data;
  data.files.sort((x, y) => (x.kind ? 1 : 0) - (y.kind ? 1 : 0));   // transcript first
  const copy = (await w.s.importProject(data)).project;
  const files = await w.s.listFiles(copy.id);
  const rec = files.find(f => f.kind), tr = files.find(f => f.timing);
  assert.equal(tr.timing.recordingId, rec.id);
  assert.notEqual(rec.id, w.rec.id);
  data.files = data.files.filter(f => !f.kind);
  const alone = (await w.s.importProject(data)).project;
  assert.equal((await w.s.listFiles(alone.id))[0].timing.recordingId, null);
});

test('a correction that changes every coded word is saved only once the person has seen what will be covered', async () => {
  const w = await withTranscript();
  await tag(w, 'sat on');
  await w.s.setPassageMemo(w.project.id, w.file.id, 8, 14, 'Where.');
  const line = 'the cat sat on a mat', next = 'the cat lay upon the rug';
  const before = await w.s.getFile(w.file.id);
  const asked = await w.s.editLine(w.file.id, 0, line, next);
  assert.equal(asked.confirm, true);
  assert.deepEqual(asked.passages, [{ what: 'code', before: 'sat on', after: 'lay upon' }, { what: 'memo', before: 'sat on', after: 'lay upon' }]);
  assert.deepEqual(await w.s.getFile(w.file.id), before, 'nothing is changed yet');
  // A code added elsewhere since the question: the question is asked again, with it.
  const other = (await w.s.createCode(w.project.id, 'Other')).code;
  await w.s.addCodings(w.project.id, w.file.id, [other.id], { start: 15, end: 20 });
  assert.equal((await w.s.editLine(w.file.id, 0, line, next, asked.passages)).confirm, true);
  const again = await w.s.editLine(w.file.id, 0, line, next);
  const saved = await w.s.editLine(w.file.id, 0, line, next, again.passages);
  assert.equal(saved.text, next);
  assert.ok(saved.undo);
});

test('a passage memo is not saved onto words that changed since the person saw them', async () => {
  const w = await withTranscript();
  await w.s.editLine(w.file.id, 0, 'the cat sat on a mat', 'the dog sat on a mat');
  const r = await w.s.setPassageMemo(w.project.id, w.file.id, 4, 7, 'About the cat.', { expect: 'cat' });
  assert.equal(r.refused, 'changed');
  assert.match(r.error, /changed/);
  assert.deepEqual(await w.s.listPassageMemos(w.file.id), []);
  assert.ok((await w.s.setPassageMemo(w.project.id, w.file.id, 4, 7, 'About the dog.', { expect: 'dog' })).memo);
});

test('a finished transcript can be saved after its recording is gone, linked to none', async () => {
  const w = await withTranscript();
  await w.s.removeFile(w.rec.id);
  assert.equal((await w.s.addTranscript(w.project.id, w.rec.id, w.made)).missing, 'recording');
  const r = await w.s.addTranscript(w.project.id, w.rec.id, Object.assign({}, w.made, { unlinked: 'talk.wav' }));
  assert.equal(r.file.name, 'talk.wav (transcript)');
  assert.equal((await w.s.getFile(r.file.id)).timing.recordingId, null);
  await w.s.deleteProject(w.project.id);
  assert.equal((await w.s.addTranscript(w.project.id, w.rec.id, Object.assign({}, w.made, { unlinked: 'talk.wav' }))).missing, 'project');
});
