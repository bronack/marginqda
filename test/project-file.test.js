// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const P = require('../project-file.js');
const B = require('../codebook.js');

function snapshot() {
  const text = 'Interviewer: How was home? 🏠\nParticipant: It was loud.\n\nInterviewer: What helped?';
  const start = text.indexOf('It was loud.');
  const end = start + 'It was loud.'.length;
  return {
    project: { id: 'p1', name: 'Teacher interviews', created: '2026-12-01T00:00:00.000Z', modified: '2026-12-02T00:00:00.000Z', memo: 'Whole project memo.\nSecond line.' },
    files: [
      { id: 'f1', projectId: 'p1', name: 'one.txt', text, words: 13, bytes: 71, added: '2026-12-02T00:00:00.000Z' },
      { id: 'f2', projectId: 'p1', name: 'two.txt', text: 'A second transcript.', words: 3, bytes: 20, added: '2026-12-03T00:00:00.000Z' }
    ],
    codes: [
      { id: 'k1', projectId: 'p1', name: 'Home', created: '2026-12-02T01:00:00.000Z', description: 'Life at home.', example: 'A home story.', memo: 'Code memo.' },
      { id: 'k2', projectId: 'p1', name: 'Noise', created: '2026-12-02T02:00:00.000Z', parentId: 'k1' }
    ],
    codings: [
      { id: 'c1', projectId: 'p1', fileId: 'f1', codeId: 'k1', start, end, text: 'It was loud.', created: '2026-12-02T03:00:00.000Z' },
      { id: 'c2', projectId: 'p1', fileId: 'f1', codeId: 'k2', start, end, text: 'It was loud.', created: '2026-12-02T04:00:00.000Z' }
    ],
    passageMemos: [{ id: B.passageKey('f1', start, end), projectId: 'p1', fileId: 'f1', start, end, text: 'It was loud.', memo: 'Passage memo.', created: '2026-12-02T05:00:00.000Z', modified: '2026-12-02T06:00:00.000Z' }]
  };
}
const copy = x => JSON.parse(JSON.stringify(x));
const roundTrip = x => P.decode(P.encode(x, '2026-12-21T00:00:00.000Z').text);

test('a versioned JSON project file holds every record and round-trips exactly', () => {
  const original = snapshot(), before = copy(original);
  const encoded = P.encode(original, '2026-12-21T00:00:00.000Z');
  const doc = JSON.parse(encoded.text);
  assert.equal(doc.format, 'margin-qda-project');
  assert.equal(doc.version, 1);
  assert.equal(doc.exportedAt, '2026-12-21T00:00:00.000Z');
  assert.equal(doc.files[0].text, original.files[0].text);
  assert.deepEqual(P.decode(encoded.text).data, original);
  assert.deepEqual(original, before, 'encoding never changes the stored snapshot');
});

test('an empty project and an over-limit joined passage memo are kept', () => {
  const empty = snapshot();
  empty.files = []; empty.codes = []; empty.codings = []; empty.passageMemos = [];
  assert.deepEqual(roundTrip(empty).data, empty);
  const full = snapshot();
  full.passageMemos[0].memo = 'x'.repeat(12000) + '\n\n' + 'y'.repeat(12000);
  assert.equal(roundTrip(full).data.passageMemos[0].memo.length, 24002);
});

test('bad JSON, the wrong format, and unsupported versions are refused plainly', () => {
  assert.match(P.decode('{no').error, /not a marginQDA project file, or it is damaged/);
  assert.match(P.decode('{"format":"other","version":1}').error, /not a marginQDA project file/);
  const doc = JSON.parse(P.encode(snapshot()).text);
  doc.version = 12;   // 11 is this app's own version since the numbers of the AI log can be shared
  assert.match(P.decode(JSON.stringify(doc)).error, /made by a newer version of marginQDA/);
  delete doc.version;
  assert.match(P.decode(JSON.stringify(doc)).error, /damaged or incomplete/);
  doc.version = '1';
  assert.match(P.decode(JSON.stringify(doc)).error, /damaged or incomplete/);
  for (const msg of [P.decode('{no').error, P.decode(JSON.stringify(doc)).error]) assert.ok(!/JSON/.test(msg), 'no jargon on screen');
});

test('ids that are built-in object names are refused', () => {
  for (const bad of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    const s = snapshot(); s.codes[0].id = bad;
    s.codings.forEach((c) => { if (c.codeId === snapshot().codes[0].id) c.codeId = bad; });
    s.codes.forEach((c) => { if (c.parentId === snapshot().codes[0].id) c.parentId = bad; });
    assert.ok(roundTrip(s).error, bad);
  }
});

test('a file over the size limit is refused before it is read', () => {
  assert.equal(P.tooLarge(1000), null);
  assert.match(P.tooLarge(P.MAX_BYTES + 1).error, /too large/);
});

test('missing arrays, missing project fields, and invalid field types are refused', () => {
  for (const key of ['files', 'codes', 'codings', 'passageMemos']) {
    const s = snapshot(); delete s[key];
    assert.ok(roundTrip(s).error, key);
  }
  const name = snapshot(); name.project.name = '';
  assert.ok(roundTrip(name).error);
  const words = snapshot(); words.files[0].words = -1;
  assert.ok(roundTrip(words).error);
  const text = snapshot(); text.files[0].text = null;
  assert.ok(roundTrip(text).error);
  const memo = snapshot(); memo.project.memo = 42;
  assert.ok(roundTrip(memo).error);
});

test('duplicate record ids are refused in every store', () => {
  for (const key of ['files', 'codes', 'codings', 'passageMemos']) {
    const s = snapshot();
    s[key].push(copy(s[key][0]));
    assert.ok(roundTrip(s).error, key);
  }
});

test('records cannot point into another project or a missing parent, transcript, or code', () => {
  for (const key of ['files', 'codes', 'codings', 'passageMemos']) {
    const s = snapshot(); s[key][0].projectId = 'other';
    assert.ok(roundTrip(s).error, key);
  }
  let s = snapshot(); s.codings[0].fileId = 'missing';
  assert.ok(roundTrip(s).error);
  s = snapshot(); s.codings[0].codeId = 'missing';
  assert.ok(roundTrip(s).error);
  s = snapshot(); s.passageMemos[0].fileId = 'missing';
  assert.ok(roundTrip(s).error);
  s = snapshot(); s.codes[1].parentId = 'missing';
  assert.ok(roundTrip(s).error);
});

test('bad offsets, false quoted text, and a false passage-memo key are refused', () => {
  let s = snapshot(); s.codings[0].end = 10000;
  assert.ok(roundTrip(s).error);
  s = snapshot(); s.codings[0].text = 'something else';
  assert.ok(roundTrip(s).error);
  s = snapshot(); s.codings[0].start = s.codings[0].end;
  assert.ok(roundTrip(s).error);
  s = snapshot(); s.passageMemos[0].text = 'something else';
  assert.ok(roundTrip(s).error);
  s = snapshot(); s.passageMemos[0].id = 'pm:false';
  assert.ok(roundTrip(s).error);
});

test('duplicate code names, duplicate codings, and parent loops are refused', () => {
  let s = snapshot(); s.codes[1].name = ' home ';
  assert.ok(roundTrip(s).error);
  s = snapshot(); s.codes[0].parentId = 'k2';
  assert.ok(roundTrip(s).error, 'a two-code parent loop');
  s = snapshot(); s.codings[1].id = 'different'; s.codings[1].codeId = 'k1';
  assert.ok(roundTrip(s).error, 'same code and passage twice');
});

test('HTML and prototype-looking keys remain inert data; unknown record fields are not imported', () => {
  const s = snapshot();
  s.project.name = 'Research <img src=x>';
  s.project.memo = '<script>window.__pwned=1</script>';
  const doc = JSON.parse(P.encode(s).text);
  Object.defineProperty(doc.files[0], '__proto__', { value: { polluted: true }, enumerable: true });
  const result = P.decode(JSON.stringify(doc));
  assert.equal(result.data.project.memo, s.project.memo);
  assert.equal(result.data.files[0].polluted, undefined);
  assert.equal(Object.getPrototypeOf(result.data.files[0]), Object.prototype);
  assert.equal({}.polluted, undefined);
});

test('version 2 project files carry the original recording, timed codings and memos', async () => {
  const s = snapshot();
  const blob = new Blob([new Uint8Array([0, 1, 2, 253, 254, 255])], { type: 'audio/wav' });
  s.files.push({ id: 'f3', projectId: 'p1', name: 'interview.wav', bytes: 6, added: '2026-12-03T00:00:00.000Z',
    kind: 'audio', mime: 'audio/wav', duration: 90, blob });
  s.codings.push({ id: 'c3', projectId: 'p1', fileId: 'f3', codeId: 'k1', start: 10, end: 40,
    text: '0:10 to 0:40', created: '2026-12-03T01:00:00.000Z' });
  s.passageMemos.push({ id: B.passageKey('f3', 10, 40), projectId: 'p1', fileId: 'f3', start: 10, end: 40,
    text: '0:10 to 0:40', memo: 'Recording memo.', created: '2026-12-03T02:00:00.000Z', modified: '2026-12-03T02:00:00.000Z' });
  const encoded = await P.encodeAsync(s, '2026-12-21T00:00:00.000Z');
  const doc = JSON.parse(encoded.text);
  assert.equal(doc.version, 2);
  assert.equal(doc.files[2].blob, undefined);
  assert.equal(typeof doc.files[2].data, 'string');
  const decoded = await P.decodeAsync(encoded.text);
  assert.equal(decoded.data.files[2].data, undefined);
  assert.deepEqual(new Uint8Array(await decoded.data.files[2].blob.arrayBuffer()), new Uint8Array([0, 1, 2, 253, 254, 255]));
  assert.equal(decoded.data.codings[2].end, 40);
  assert.equal(decoded.data.passageMemos[1].memo, 'Recording memo.');
});

test('version 2 refuses false media labels, ranges, types and base64 data', async () => {
  const s = snapshot();
  s.files = [{ id: 'f3', projectId: 'p1', name: 'interview.wav', bytes: 3, added: '2026-12-03T00:00:00.000Z',
    kind: 'audio', mime: 'audio/wav', duration: 90, blob: new Blob(['abc'], { type: 'audio/wav' }) }];
  s.codings = [{ id: 'c3', projectId: 'p1', fileId: 'f3', codeId: 'k1', start: 10, end: 40,
    text: '0:10 to 0:40', created: '2026-12-03T01:00:00.000Z' }];
  s.passageMemos = [];
  const encoded = await P.encodeAsync(s);
  for (const change of [
    d => { d.files[0].data = 'not base64'; },
    d => { d.files[0].mime = 'text/plain'; },
    d => { d.codings[0].text = 'not the time'; },
    d => { d.codings[0].end = 91; },
    d => { d.codings[0].start = 10.0001; }
  ]) {
    const doc = JSON.parse(encoded.text);
    change(doc);
    assert.ok((await P.decodeAsync(JSON.stringify(doc))).error);
  }
});

test('async text-only save stays on version 1 and opens existing version 1 files', async () => {
  const s = snapshot();
  const encoded = await P.encodeAsync(s);
  assert.equal(JSON.parse(encoded.text).version, 1);
  assert.deepEqual((await P.decodeAsync(encoded.text)).data, s);
});

test('download names are readable, bounded, and safe for common file systems', () => {
  assert.equal(P.downloadName('  My / study: teachers  '), 'My - study - teachers.margin.json');
  assert.equal(P.downloadName('   '), 'marginQDA project.margin.json');
  assert.equal(P.downloadName('name...'), 'name.margin.json');
  assert.ok(Array.from(P.downloadName('😀'.repeat(100))).length <= 80 + '.margin.json'.length);
});

test('validation and JSON encoding handle a large transcript without changing it', () => {
  const s = snapshot();
  s.files[0].text = 'word '.repeat(200000) + 'end.';
  s.files[0].words = 200001;
  s.files[0].bytes = s.files[0].text.length;
  s.codings = []; s.passageMemos = [];
  const result = roundTrip(s);
  assert.equal(result.data.files[0].text, s.files[0].text);
});

function recordingProject(bytes, more) {
  const s = snapshot();
  s.files = [Object.assign({ id: 'f3', projectId: 'p1', name: 'interview.wav', bytes: 3, added: '2026-12-03T00:00:00.000Z',
    kind: 'audio', mime: 'audio/wav', duration: 90, blob: new Blob([bytes || 'abc'], { type: 'audio/wav' }) }, more)];
  s.codings = []; s.passageMemos = [];
  return s;
}

test('a memo on a stretch with part of a second saves and opens again', async () => {
  const s = recordingProject(), at = '2026-12-03T01:00:00.000Z';
  s.codings = [{ id: 'c3', projectId: 'p1', fileId: 'f3', codeId: 'k1', start: 10.2, end: 40, text: '0:10.2 to 0:40', created: at }];
  s.passageMemos = [{ id: 'pm:f3:10.2:40', projectId: 'p1', fileId: 'f3', start: 10.2, end: 40, text: '0:10.2 to 0:40', memo: 'Kept.', created: at, modified: at }];
  const encoded = await P.encodeAsync(s);
  assert.equal(encoded.error, undefined);
  const back = await P.decodeAsync(encoded.text);
  assert.equal(back.data.passageMemos[0].memo, 'Kept.');
  assert.equal(back.data.codings[0].start, 10.2);
});

test('recordings that cannot fit are refused before any of them is read', async () => {
  const s = recordingProject(null, { bytes: 160 * 1024 * 1024, blob: { arrayBuffer() { throw new Error('read'); } } });
  const r = await P.encodeAsync(s);
  assert.match(r.error, /too large to save as one file/);
  assert.match(r.error, /interview\.wav/);
  assert.equal(P.recordingsTooLarge([{ kind: 'audio', bytes: 150 * 1000 * 1000 }]), false);
});

test('a project saved without its recordings keeps everything else, and takes the recording back', async () => {
  const M = require('../media.js'), size = 160 * 1024 * 1024; let read = 0;
  const big = fill => ({ size, arrayBuffer() { throw new Error('read'); }, slice(a, z) { read += z - a; return { arrayBuffer: async () => new Uint8Array(z - a).fill(fill).buffer }; } });
  const s = recordingProject(null, { bytes: size, blob: big(1) });
  const light = await P.withoutRecordings(s), text = (await P.encodeAsync(light)).text, doc = JSON.parse(text), f = doc.files.find(x => x.missing);
  assert.equal(doc.version, 10);
  assert.ok(read < 5e6, 'a large recording is not read in full');
  assert.deepEqual([f.name, f.bytes, 'data' in f, 'blob' in f], ['interview.wav', 160 * 1024 * 1024, false, false]);
  assert.ok(s.files.find(x => x.id === f.id).blob, 'the project itself is not changed');
  const back = (await P.decodeAsync(text)).data;
  assert.deepEqual([back.codings.length, back.passageMemos.length, P.missing(back.files).length], [s.codings.length, s.passageMemos.length, 1]);
  for (const change of [x => { x.data = 'AAAA'; }, x => { x.missing = 'yes'; }, x => { delete x.missing; }, x => { delete x.print; }, x => { x.print = 'x'; }]) {
    const d = JSON.parse(text); change(d.files.find(x => x.missing));
    assert.ok((await P.decodeAsync(JSON.stringify(d))).error, String(change));
  }
  const old = JSON.parse(text); old.version = 8;
  assert.ok((await P.decodeAsync(JSON.stringify(old))).error, 'an older version has no such recordings');
  const { createStore, memoryBackend } = require('../store.js'), st = createStore(memoryBackend()), p = (await st.importProject(back)).project, rec = (await st.listFiles(p.id)).find(x => x.missing);
  assert.equal((await st.putRecordingBack(rec.id, { size: 5 }, rec.print)).refused, 'other');
  assert.equal((await st.putRecordingBack(rec.id, big(2), await M.fingerprint(big(2)))).refused, 'other');
  const blob = big(1), print = await M.fingerprint(blob), before = await st.listFileCodings(rec.id);
  assert.equal((await st.putRecordingBack(rec.id, blob, print)).file.missing, undefined);
  assert.equal('print' in await st.getFile(rec.id), false);
  assert.deepEqual(await st.listFileCodings(rec.id), before);
  assert.equal((await st.putRecordingBack(rec.id, blob, print)).refused, 'here');
  assert.equal((await st.putRecordingBack('nope', blob, print)).refused, 'gone');
});

test('a project with some recordings and some missing ones keeps both', async () => {
  const s = recordingProject(), gone = (await P.withoutRecordings(recordingProject('xyz', { id: 'f4', name: 'other.wav' }))).files[0];
  s.files.push(gone);
  const r = await P.encodeAsync(s), back = (await P.decodeAsync(r.text)).data;
  assert.deepEqual(back.files.map(f => [f.name, !!f.missing, !!f.blob]), [['interview.wav', false, true], ['other.wav', true, false]]);
  assert.equal((await P.withoutRecordings(back)).files.find(f => f.id === 'f4').print, gone.print);
});

test('a project file cannot bring in a playlist, an unknown type or an impossible length', async () => {
  const list = '#EXTM3U\nhttp://example.com/a.ts\n';
  assert.ok((await P.encodeAsync(recordingProject(list, { bytes: list.length }))).error);
  const doc = JSON.parse((await P.encodeAsync(recordingProject())).text);
  for (const change of [f => { f.mime = 'audio/mpegurl'; }, f => { f.duration = 1e308; },
    f => { f.data = Buffer.from(list).toString('base64'); f.bytes = list.length; }]) {
    const copy = JSON.parse(JSON.stringify(doc));
    change(copy.files[0]);
    assert.ok((await P.decodeAsync(JSON.stringify(copy))).error);
  }
});

// ---- transcripts made from recordings (T11) ----
function timedProject() {
  const s = recordingProject();
  const text = 'hello there';
  s.files.push({ id: 'f4', projectId: 'p1', name: 'interview.wav (transcript)', text, words: 2, bytes: 11, added: '2026-12-03T00:00:00.000Z',
    timing: { recordingId: 'f3', model: 'tiny', language: 'en', marks: [0, 5, 0, 400, 6, 11, 400, 900] } });
  return s;
}

test('a transcript with word times is saved as version 3 and opens again', async () => {
  const encoded = await P.encodeAsync(timedProject());
  assert.equal(JSON.parse(encoded.text).version, 3);
  const back = await P.decodeAsync(encoded.text);
  assert.deepEqual(back.data.files[1].timing, timedProject().files[1].timing);
});

test('a transcript whose recording is gone is saved without the link, even as the only file', async () => {
  const s = timedProject();
  s.files.shift();
  const encoded = await P.encodeAsync(s);
  assert.equal(JSON.parse(encoded.text).version, 3);
  assert.equal(JSON.parse(encoded.text).files[0].timing.recordingId, null);
  assert.equal((await P.decodeAsync(encoded.text)).data.files[0].timing.recordingId, null);
  assert.equal(s.files[0].timing.recordingId, 'f3', 'the project in the browser is not changed');
  assert.equal(JSON.parse(P.encode(s).text).version, 3);
});

test('damaged or tampered word times are refused', async () => {
  const doc = JSON.parse((await P.encodeAsync(timedProject())).text);
  for (const change of [t => { t.recordingId = 'f9'; }, t => { t.recordingId = 'f4'; }, t => { t.extra = 1; }, t => { delete t.language; },
    t => { t.model = 'x'.repeat(41); }, t => { t.language = ''; }, t => { t.marks[1] = 99; }, t => { t.marks.pop(); },
    t => { t.marks[3] = -1; }, t => { t.marks = 'none'; }]) {
    const copy = JSON.parse(JSON.stringify(doc));
    change(copy.files[1].timing);
    assert.ok((await P.decodeAsync(JSON.stringify(copy))).error, change.toString());
  }
  const none = JSON.parse(JSON.stringify(doc));
  none.files[1].timing = null;
  assert.ok((await P.decodeAsync(JSON.stringify(none))).error);
  doc.version = 2;
  assert.equal((await P.decodeAsync(JSON.stringify(doc))).data.files[1].timing, undefined, 'older versions have no word times');
});
