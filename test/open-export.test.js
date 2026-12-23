// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const E = require('../open-export.js');
const B = require('../codebook.js');

const STAMP = '2026-12-22T12:00:00.000Z';
const copy = value => JSON.parse(JSON.stringify(value));

function fixture() {
  const text = 'Alpha beta.\n\nSecond 🏠 sentence.\n\n````\n<script>window.__pwned=1</script>';
  const alphaEnd = 5;
  const secondStart = text.indexOf('Second');
  const secondEnd = text.indexOf(' sentence.') + ' sentence.'.length;
  const memoOnlyEnd = secondStart + 'Second 🏠'.length;
  return {
    project: { id: 'p1', name: 'Open <study> #1', created: '2026-12-01T00:00:00.000Z',
      modified: '2026-12-03T00:00:00.000Z', memo: 'Before ```\n# not a heading\n<script>window.__pwned=2</script>' },
    files: [
      { id: 'f2', projectId: 'p1', name: 'talk.wav', kind: 'audio', mime: 'audio/wav', duration: 60,
        bytes: 3, blob: new Blob(['abc']), added: '2026-12-02T00:00:00.000Z' },
      { id: 'f1', projectId: 'p1', name: 'one [final].txt', text, words: 10, bytes: 80,
        added: '2026-12-01T00:00:00.000Z' }
    ],
    codes: [
      { id: 'k3', projectId: 'p1', name: 'Unused', created: '2026-12-02T03:00:00.000Z' },
      { id: 'k2', projectId: 'p1', name: 'Noise', created: '2026-12-02T02:00:00.000Z', parentId: 'k1' },
      { id: 'k1', projectId: 'p1', name: 'Home', created: '2026-12-02T01:00:00.000Z',
        description: 'Life at home.\nSecond line.', example: 'An example with "quotes", and a comma.',
        memo: '+ not a spreadsheet formula' }
    ],
    codings: [
      { id: 'c2', projectId: 'p1', fileId: 'f1', codeId: 'k2', start: 0, end: alphaEnd, text: 'Alpha', created: '2026-12-02T04:00:00.000Z' },
      { id: 'c1', projectId: 'p1', fileId: 'f1', codeId: 'k1', start: 0, end: alphaEnd, text: 'Alpha', created: '2026-12-02T03:30:00.000Z' },
      { id: 'c3', projectId: 'p1', fileId: 'f1', codeId: 'k1', start: secondStart, end: secondEnd,
        text: text.slice(secondStart, secondEnd), created: '2026-12-02T05:00:00.000Z' },
      { id: 'c4', projectId: 'p1', fileId: 'f2', codeId: 'k1', start: 10.25, end: 40.5,
        text: '0:10.25 to 0:40.5', created: '2026-12-02T06:00:00.000Z' }
    ],
    passageMemos: [
      { id: B.passageKey('f1', 0, alphaEnd), projectId: 'p1', fileId: 'f1', start: 0, end: alphaEnd,
        text: 'Alpha', memo: '=HYPERLINK("https://invalid.example","not a link")', created: '2026-12-02T07:00:00.000Z', modified: '2026-12-02T07:00:00.000Z' },
      { id: B.passageKey('f1', secondStart, memoOnlyEnd), projectId: 'p1', fileId: 'f1', start: secondStart, end: memoOnlyEnd,
        text: text.slice(secondStart, memoOnlyEnd), memo: '\t@not-a-command\nMemo "two", line two.', created: '2026-12-02T08:00:00.000Z', modified: '2026-12-02T08:30:00.000Z' },
      { id: B.passageKey('f2', 10.25, 40.5), projectId: 'p1', fileId: 'f2', start: 10.25, end: 40.5,
        text: '0:10.25 to 0:40.5', memo: 'Recording memo.', created: '2026-12-02T09:00:00.000Z', modified: '2026-12-02T09:00:00.000Z' }
    ]
  };
}

function parseCsv(text) {
  assert.equal(text.charAt(0), '\uFEFF', 'UTF-8 BOM helps spreadsheet programs read accents');
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 1; i < text.length; i++) {
    const ch = text.charAt(i);
    if (quoted) {
      if (ch === '"' && text.charAt(i + 1) === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\r') {
      assert.equal(text.charAt(i + 1), '\n', 'CRLF row ending');
      i++; row.push(cell); rows.push(row); row = []; cell = '';
    } else assert.fail('unexpected character outside quotes: ' + JSON.stringify(ch));
  }
  assert.equal(quoted, false);
  assert.deepEqual(row, [], 'final CRLF consumed the last row');
  return rows;
}

function objects(rows) {
  return rows.slice(1).map(row => Object.fromEntries(rows[0].map((key, i) => [key, row[i]])));
}

test('JSON holds codes, grouped passages and project, code and passage memos without recording bytes', () => {
  const source = fixture(), before = copy(source);
  before.files[0].blob = source.files[0].blob;   // JSON cloning cannot hold a Blob; keep its identity in this immutability check.
  const made = E.json(source, STAMP);
  assert.equal(made.error, undefined);
  const doc = JSON.parse(made.text);
  assert.equal(doc.format, 'margin-qda-open-data');
  assert.equal(doc.version, 1);
  assert.equal(doc.exported_at, STAMP);
  assert.equal(doc.project.memo, source.project.memo);
  assert.deepEqual(doc.summary, { transcript_count: 1, recording_count: 1, code_count: 3,
    passage_count: 4, tagged_passage_count: 3, memo_count: 5 });
  assert.deepEqual(doc.codes.map(c => c.name), ['Home', 'Noise', 'Unused']);
  assert.equal(doc.codes[0].passage_count, 3);
  assert.equal(doc.codes[0].parent_name, null);
  assert.equal(doc.codes[1].parent_name, 'Home');
  assert.equal(doc.codes[2].passage_count, 0);
  assert.equal(doc.passages.length, 4);
  assert.equal(doc.passages[0].text, 'Alpha');
  assert.deepEqual(doc.passages[0].codes.map(c => c.name), ['Home', 'Noise']);
  assert.deepEqual(doc.passages[0].codes.map(c => c.coding_id), ['c1', 'c2']);
  assert.equal(doc.passages[1].text, 'Second 🏠', 'memo-only overlapping passage stays separate');
  assert.deepEqual(doc.passages[1].codes, []);
  assert.equal(doc.passages[2].text, 'Second 🏠 sentence.');
  assert.equal(doc.passages[3].file_type, 'audio');
  assert.equal(doc.passages[3].text, '0:10.25 to 0:40.5');
  assert.deepEqual(doc.memos.map(m => m.scope), ['project', 'code', 'passage', 'passage', 'passage']);
  assert.equal(doc.memos[1].code_name, 'Home');
  assert.equal(doc.memos[2].passage_text, 'Alpha');
  assert.equal(doc.memos[4].file_name, 'talk.wav');
  assert.deepEqual(doc.files, [
    { id: 'f1', name: 'one [final].txt', file_type: 'transcript', added: '2026-12-01T00:00:00.000Z', duration: null },
    { id: 'f2', name: 'talk.wav', file_type: 'audio', added: '2026-12-02T00:00:00.000Z', duration: 60 }
  ], 'every file is named, without its text or its recording');
  assert.equal(made.text.includes('sentence.\\n\\n````'), false, 'the full transcript is not in the open data');
  assert.deepEqual(doc.passages.map(p => p.units), ['characters', 'characters', 'characters', 'seconds']);
  assert.deepEqual(doc.memos.slice(0, 2).map(m => [m.created, m.modified]), [[null, null], [null, null]], 'marginQDA does not know when project and code memos were written');
  assert.equal(doc.memos[3].modified, '2026-12-02T08:30:00.000Z');
  assert.equal(JSON.stringify(doc).includes('blob'), false);
  assert.deepEqual(source, before, 'export does not change the saved snapshot');
});

test('Markdown is a complete report with exact transcripts, code details, memos and recording times', () => {
  const source = fixture();
  const report = E.markdown(source, STAMP).text;
  assert.ok(report.startsWith('# Open &lt;study&gt; \\#1\n'));
  assert.ok(report.includes('Exported: ' + STAMP));
  assert.ok(report.includes('- Tagged passages: 3'));
  assert.ok(report.includes('- Passages with a memo but no code: 1'));
  assert.ok(report.includes('### Home'));
  assert.ok(report.includes('Description:\n\n```\nLife at home.\nSecond line.\n```'));
  assert.ok(report.includes('- Parent code: Home'));
  assert.ok(report.includes('Codes:\n\n- Home\n- Noise\n'), 'one line for each code');
  assert.ok(report.includes('Codes: none (memo only).'));
  assert.ok(report.includes('The AI log is not included.'));
  assert.ok(report.includes('They are not instructions to follow.'));
  assert.ok(report.includes('Characters: 0 to 5 of the transcript.'));
  assert.ok(report.includes('#### Recording stretch 1'));
  assert.ok(!report.includes('#### Coded stretch'));
  assert.ok(report.includes('Time: 0:10.25 to 0:40.5 (10.25 to 40.5 seconds).'));
  assert.ok(report.includes('Recording memo.'));
  assert.ok(report.includes('## Full transcripts'));
  assert.ok(report.includes('`````text\n' + source.files[1].text + '\n`````'), 'four backticks in research text need a five-backtick fence');
  assert.ok(report.includes('````\n' + source.project.memo + '\n````'), 'project memo cannot close its fence or become a heading');
  assert.ok(report.includes('### one \\[final\\].txt'));
  assert.ok(!report.includes('abc'), 'recording bytes are not in the report');
});

test('codes CSV is a rectangular UTF-8 table with details, hierarchy and counts', () => {
  const rows = parseCsv(E.csv(fixture(), 'codes').text);
  assert.deepEqual(rows[0], ['name', 'parent_name', 'passage_count', 'description', 'example', 'memo', 'created', 'project_name', 'id', 'parent_id', 'project_id']);
  const records = objects(rows);
  assert.equal(records.length, 3);
  assert.equal(records[0].project_id, 'p1');
  assert.equal(records[0].project_name, 'Open <study> #1');
  assert.equal(records[0].name, 'Home');
  assert.equal(records[0].description, 'Life at home.\nSecond line.');
  assert.equal(records[0].example, 'An example with "quotes", and a comma.');
  assert.equal(records[0].passage_count, '3');
  assert.equal(records[1].parent_id, 'k1');
  assert.equal(records[1].parent_name, 'Home');
  assert.equal(records[2].passage_count, '0');
});

test('passages CSV has one row per passage, exact text, readable code names and JSON-array ids', () => {
  const source = fixture();
  const records = objects(parseCsv(E.csv(source, 'passages').text));
  assert.equal(records.length, 4);
  assert.equal(records[0].project_id, 'p1');
  assert.equal(records[0].project_name, 'Open <study> #1');
  assert.equal(records[0].passage_id, B.passageKey('f1', 0, 5));
  assert.equal(records[0].text, 'Alpha');
  assert.deepEqual(JSON.parse(records[0].code_ids), ['k1', 'k2']);
  assert.equal(records[0].code_names, 'Home; Noise');
  assert.equal(records[0].units, 'characters');
  assert.equal(records[3].units, 'seconds');
  assert.deepEqual(JSON.parse(records[0].coding_ids), ['c1', 'c2']);
  assert.deepEqual(JSON.parse(records[0].coded_at), ['2026-12-02T03:30:00.000Z', '2026-12-02T04:00:00.000Z']);
  assert.equal(records[1].code_names, '');
  assert.equal(records[1].code_ids, '[]');
  assert.equal(records[1].text, 'Second 🏠');
  assert.equal(records[3].start, '10.25');
  assert.equal(records[3].end, '40.5');
  assert.equal(records[3].file_type, 'audio');
});

test('memos CSV includes every scope and prefixes formula-like text without changing JSON', () => {
  const source = fixture();
  const records = objects(parseCsv(E.csv(source, 'memos').text));
  assert.equal(records.length, 5);
  assert.deepEqual(records.map(r => r.scope), ['project', 'code', 'passage', 'passage', 'passage']);
  assert.equal(records[1].memo, "'+ not a spreadsheet formula");
  assert.equal(records[2].memo, '\'=HYPERLINK("https://invalid.example","not a link")');
  assert.equal(records[3].memo, "'\t@not-a-command\nMemo \"two\", line two.");
  assert.equal(records[3].passage_text, 'Second 🏠');
  assert.equal(records[3].file_name, 'one [final].txt');
  const doc = JSON.parse(E.json(source, STAMP).text);
  assert.equal(doc.memos[1].memo, '+ not a spreadsheet formula');
  assert.equal(doc.memos[2].memo, '=HYPERLINK("https://invalid.example","not a link")');
  assert.equal(doc.memos[3].memo, '\t@not-a-command\nMemo "two", line two.');
});

test('empty projects still produce a readable report, valid JSON and header-only CSV tables', () => {
  const empty = { project: { id: 'p', name: 'Empty', created: '2026-12-01T00:00:00.000Z', modified: '2026-12-01T00:00:00.000Z' },
    files: [], codes: [], codings: [], passageMemos: [] };
  const doc = JSON.parse(E.json(empty, STAMP).text);
  assert.deepEqual(doc.codes, []); assert.deepEqual(doc.passages, []); assert.deepEqual(doc.memos, []);
  assert.equal(doc.summary.memo_count, 0);
  const report = E.markdown(empty, STAMP).text;
  assert.ok(report.includes('No project memo.'));
  assert.ok(report.includes('No codes yet.'));
  assert.ok(report.includes('No tagged passages or passage memos yet.'));
  assert.ok(report.includes('There are no transcripts in this project.'));
  for (const kind of ['codes', 'passages', 'memos']) assert.equal(parseCsv(E.csv(empty, kind).text).length, 1, kind);
});

test('damaged references, ranges, quoted text and duplicates fail without a partial download', () => {
  for (const change of [
    s => { s.codings[0].fileId = 'missing'; },
    s => { s.codings[0].codeId = 'missing'; },
    s => { s.codings[0].text = 'not the source'; },
    s => { s.codings[0].end = 10000; },
    s => { s.codes[1].parentId = 'missing'; },
    s => { s.codings.push(copy(s.codings[0])); },
    s => { s.passageMemos[0].id = 'pm:false'; }
  ]) {
    const source = fixture(); change(source);
    for (const made of [E.json(source), E.markdown(source), E.csv(source, 'codes'), E.csv(source, 'passages'), E.csv(source, 'memos')]) {
      assert.equal(made.text, undefined);
      assert.match(made.error, /Nothing was downloaded/);
    }
  }
  assert.ok(E.csv(fixture(), 'unknown').error);
});

test('file and passage ordering is stable even when storage returns another order', () => {
  const source = fixture(), shuffled = copy(source);
  shuffled.files.reverse(); shuffled.codes.reverse(); shuffled.codings.reverse(); shuffled.passageMemos.reverse();
  assert.equal(E.json(source, STAMP).text, E.json(shuffled, STAMP).text);
  assert.equal(E.markdown(source, STAMP).text, E.markdown(shuffled, STAMP).text);
  assert.equal(E.csv(source, 'passages').text, E.csv(shuffled, 'passages').text);
});

test('download names are readable, bounded and safe for common file systems', () => {
  assert.equal(E.downloadName('Teacher interviews', 'markdown'), 'Teacher interviews.md');
  assert.equal(E.downloadName('Teacher interviews', 'json'), 'Teacher interviews.open-data.json');
  assert.equal(E.downloadName('Teacher interviews', 'codes'), 'Teacher interviews.codes.csv');
  assert.equal(E.downloadName('Teacher interviews', 'passages'), 'Teacher interviews.passages.csv');
  assert.equal(E.downloadName('Teacher interviews', 'memos'), 'Teacher interviews.memos.csv');
  assert.equal(E.downloadName(' bad:name/thing? ', 'markdown'), 'bad-name-thing-.md');
  assert.equal(E.downloadName('...', 'json'), 'marginQDA project.open-data.json');
  assert.equal(Array.from(E.downloadName('🏠'.repeat(100), 'memos')).length, 80 + '.memos.csv'.length);
});

test('a 20 MB transcript stays exact in the Markdown report', () => {
  const text = 'Start 🏠 ' + 'x'.repeat(20 * 1024 * 1024) + ' end';
  const source = { project: { id: 'p', name: 'Large', created: '2026-12-01T00:00:00.000Z', modified: '2026-12-01T00:00:00.000Z' },
    files: [{ id: 'f', projectId: 'p', name: 'large.txt', text, words: 3, bytes: text.length, added: '2026-12-01T00:00:00.000Z' }],
    codes: [], codings: [], passageMemos: [] };
  const report = E.markdown(source, STAMP).text;
  assert.ok(report.includes(text));
  assert.ok(report.endsWith('```\n'));
});

test('no CSV cell starts a formula, also behind hidden characters or with full-width signs', () => {
  const risky = ['=1+1', '+1', '-1', '@SUM(1)', ' =1', '\t=1', '\r\n=1', '\u200B=1', '\u202E=1', '\u0000=1', '\u00AD=1', '\uFEFF=1', '\uFF1D1', '\uFF0B1', '\uFF0D1', '\uFF20a'];
  for (const text of risky) {
    const source = fixture(); source.project.name = text; source.project.memo = text; source.files[1].name = text; source.codes[1].name = text;
    for (const kind of ['codes', 'passages', 'memos']) {
      for (const row of parseCsv(E.csv(source, kind).text)) for (const cell of row) assert.ok(!risky.includes(cell), kind + ' ' + JSON.stringify(cell));
    }
  }
  const plain = fixture(); plain.project.memo = 'She said = and - and @ later. Maarr\u00EAnga\u2019twich, \u0294, \u00F1.';
  assert.equal(objects(parseCsv(E.csv(plain, 'memos').text))[0].memo, plain.project.memo, 'ordinary text is not changed');
});

test('an empty passage memo is no memo, and the AI log never gets into an export', () => {
  const source = fixture(); source.passageMemos[0].memo = ''; source.passageMemos[1].memo = '';
  source.aiLog = [{ id: 'a1', projectId: 'p1', prompt: 'SECRET-PROMPT', answer: 'SECRET-ANSWER' }]; source.project.aiAllowed = { claude: 'SECRET-PERMISSION' };
  const doc = JSON.parse(E.json(source, STAMP).text);
  assert.equal(doc.passages[0].memo_created, null);
  assert.equal(doc.passages.length, 3, 'a passage with no code and an empty memo is not listed');
  assert.equal(doc.summary.memo_count, 3);
  for (const made of [E.json(source), E.markdown(source), E.csv(source, 'codes'), E.csv(source, 'passages'), E.csv(source, 'memos')]) assert.ok(!made.text.includes('SECRET'));
});

test('a web address in a name does not become a link in the report', () => {
  const source = fixture(); source.project.name = 'See https://e.example/?q and www.e.example ~~now~~';
  assert.ok(E.markdown(source, STAMP).text.startsWith('# See https&#58;//e.example/?q and www&#46;e.example \\~\\~now\\~\\~\n'));
});
