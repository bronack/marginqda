// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const D = require('../docx-export.js');
const A = require('../ai-log-export.js');
const E = require('../open-export.js');
const B = require('../codebook.js');
const mammoth = require('../vendor/mammoth.browser.min.js');

const STAMP = '2026-12-22T12:00:00.000Z';
const decoder = new TextDecoder();
const when = iso => new Date(iso).toLocaleString('en-US', { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });
const copy = value => JSON.parse(JSON.stringify(value));
const arrayBuffer = bytes => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

function fixture() {
  const text = 'Alpha & <beta>.\nSecond 🏠 sentence.';
  return {
    project: { id: 'p1', name: 'Study <&> "one" \'two\' 🏠', created: '2026-12-01T00:00:00.000Z',
      modified: '2026-12-03T00:00:00.000Z', memo: 'Project memo <script>&\nSecond line.' },
    files: [
      { id: 'f1', projectId: 'p1', name: 'one.txt', text, words: 5, bytes: text.length, added: '2026-12-01T00:00:00.000Z' },
      { id: 'f2', projectId: 'p1', name: 'talk.wav', kind: 'audio', mime: 'audio/wav', duration: 60,
        bytes: 3, blob: new Blob(['abc']), added: '2026-12-02T00:00:00.000Z' }
    ],
    codes: [{ id: 'k1', projectId: 'p1', name: 'Home & <care>', created: '2026-12-02T01:00:00.000Z',
      description: 'Life at home.', example: 'Alpha.', memo: 'Code memo.' }],
    codings: [
      { id: 'c1', projectId: 'p1', fileId: 'f1', codeId: 'k1', start: 0, end: 5, text: 'Alpha', created: '2026-12-02T02:00:00.000Z' },
      { id: 'c2', projectId: 'p1', fileId: 'f2', codeId: 'k1', start: 10.25, end: 40.5, text: '0:10.25 to 0:40.5', created: '2026-12-02T03:00:00.000Z' }
    ],
    passageMemos: [
      { id: B.passageKey('f1', 0, 5), projectId: 'p1', fileId: 'f1', start: 0, end: 5, text: 'Alpha',
        memo: 'Passage memo.', created: '2026-12-02T04:00:00.000Z', modified: '2026-12-02T04:00:00.000Z' },
      { id: B.passageKey('f2', 10.25, 40.5), projectId: 'p1', fileId: 'f2', start: 10.25, end: 40.5,
        text: '0:10.25 to 0:40.5', memo: 'Recording memo.', created: '2026-12-02T05:00:00.000Z', modified: '2026-12-02T05:00:00.000Z' }
    ],
    aiLog: [
      { id: 'a1', projectId: 'p1', created: '2026-12-03T01:00:00.000Z', finished: '2026-12-03T01:01:00.000Z',
        status: 'done', place: 'cloud', provider: 'claude', model: 'claude-test', sentTo: 'Anthropic (api.anthropic.com)',
        purpose: 'Suggest codes for a passage', system: 'System <&> instructions', prompt: 'Alpha', response: '<Home & care>', error: '',
        fileId: 'f1', file: 'one.txt', scope: 'passage', start: 0, end: 5 },
      { id: 'a2', projectId: 'p1', created: '2026-12-03T01:00:00.000Z', finished: '2026-12-03T01:00:00.000Z',
        status: 'done', place: 'cloud', provider: 'claude', model: 'claude-test', sentTo: 'Anthropic (api.anthropic.com)',
        purpose: 'Decision about a suggested code', about: 'a1', order: 1, decision: 'accepted', suggested: 'Home', quote: 'Alpha',
        why: 'It is about home.', code: 'Home', passage: 'Alpha', fileId: 'f1', file: 'one.txt', prompt: '', response: '', system: '', error: '' },
      { id: 'a3', projectId: 'p1', created: '2026-12-03T02:00:00.000Z', finished: '2026-12-03T02:00:00.000Z',
        status: 'done', place: 'cloud', provider: 'claude', model: 'claude-test', sentTo: 'Anthropic (api.anthropic.com)',
        purpose: 'Decision about a suggested code', about: 'a1', order: 2, decision: 'rejected', suggested: 'Noise', quote: 'Alpha',
        why: 'A reason.', code: '', passage: '', fileId: 'f1', file: 'one.txt' },
      { id: 'a4', projectId: 'p1', created: '2026-12-03T03:00:00.000Z', finished: '2026-12-03T03:00:00.000Z',
        status: 'done', place: 'cloud', provider: 'claude', model: 'claude-test', sentTo: 'Anthropic (api.anthropic.com)',
        purpose: 'Decision about a suggested code', about: 'a1', order: 3, decision: 'undone', suggested: 'Home', quote: 'Alpha',
        why: 'It is about home.', code: 'Home', passage: 'Alpha', fileId: 'f1', file: 'one.txt' },
      { id: 'a5', projectId: 'p1', created: '2026-12-03T04:00:00.000Z', finished: '2026-12-03T04:01:00.000Z',
        status: 'stopped', place: 'computer', provider: 'ollama', model: 'local-test', sentTo: 'Nowhere. It ran in Ollama on this computer.',
        purpose: 'Answer a question: read part 1 of 2', system: 'Read.', prompt: 'Alpha', response: 'Partial answer.', error: '',
        fileId: 'f1', file: 'one.txt', scope: 'file', start: 0, end: 5, ask: 'q1', part: 1, parts: 2 },
      { id: 'a6', projectId: 'p1', created: '2026-12-03T05:00:00.000Z', finished: null, status: 'sent', place: 'computer',
        provider: 'ollama', model: 'local-test', sentTo: 'Nowhere. It ran in Ollama on this computer.',
        purpose: 'Answer a question: write the answer from the passages', system: 'Write.', prompt: 'Question and passages', response: '', error: '',
        ask: 'q1', used: 1, cites: [{ fileId: 'f1', file: 'one.txt', start: 0, end: 5, text: 'Alpha', why: 'Relevant.' }] },
      { id: 'a7', projectId: 'p1', created: '2026-12-03T06:00:00.000Z', finished: '2026-12-03T06:01:00.000Z',
        status: 'done', place: 'computer', provider: 'ollama', model: 'local-test', sentTo: 'Nowhere. It ran in Ollama on this computer.',
        purpose: 'Suggest themes for the project', system: 'Themes.', prompt: 'Codes and passages', response: 'A theme.', error: '', themes: true,
        codes: [{ id: 'k1', name: 'Home & <care>', n: 2 }], cites: [{ fileId: 'f1', file: 'one.txt', start: 0, end: 5, text: 'Alpha', why: '' }] },
      { id: 'a8', projectId: 'p1', created: '2026-12-03T07:00:00.000Z', finished: '2026-12-03T07:00:00.000Z',
        status: 'done', place: 'computer', provider: 'ollama', model: 'local-test', sentTo: 'Nowhere. It ran in Ollama on this computer.',
        purpose: 'Decision about a suggested theme', about: 'a7', order: 4, decision: 'changed', suggested: 'Home life', quote: '', why: 'A theme reason.',
        code: 'Home', passage: 'A description.', themes: true, theme: 'k2', made: true, filled: true,
        codes: [{ id: 'k1', name: 'Home & <care>', n: 0, from: null }] },
      { id: 'a9', projectId: 'p1', created: '2026-12-03T08:00:00.000Z', finished: '2026-12-03T08:01:00.000Z',
        cleared: '2026-12-03T09:00:00.000Z', status: 'failed', place: 'cloud', provider: 'gemini', model: 'gemini-test',
        sentTo: 'Google (generativelanguage.googleapis.com)', purpose: 'Suggest codes for a transcript', system: 'System stays.',
        prompt: '[removed]', response: '[removed]', error: '[removed]', fileId: 'gone', file: '[removed]', scope: 'file', start: 0, end: 20 },
      { id: 'a10', projectId: 'p1', created: '2026-12-03T09:00:00.000Z', finished: '2026-12-03T09:00:00.000Z',
        status: 'done', place: 'computer', provider: '', model: '', sentTo: '', purpose: 'Words of a removed transcript cleared',
        system: '', prompt: '', response: '', error: '', fileId: 'gone', file: '[removed]', event: 'cleared', entries: 2 }
    ]
  };
}

let checksumTable;
function crc32(bytes) {
  if (!checksumTable) {
    checksumTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let bit = 0; bit < 8; bit++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      checksumTable[n] = c >>> 0;
    }
  }
  let crc = 0xFFFFFFFF;
  for (const byte of bytes) crc = checksumTable[(crc ^ byte) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function unzip(bytes) {
  const view = new DataView(arrayBuffer(bytes));
  const files = {};
  let at = 0;
  while (view.getUint32(at, true) === 0x04034B50) {
    assert.equal(view.getUint16(at + 8, true), 0, 'stored, not compressed');
    const crc = view.getUint32(at + 14, true), size = view.getUint32(at + 18, true);
    assert.equal(view.getUint32(at + 22, true), size);
    const nameLength = view.getUint16(at + 26, true), extraLength = view.getUint16(at + 28, true);
    const name = decoder.decode(bytes.slice(at + 30, at + 30 + nameLength));
    const start = at + 30 + nameLength + extraLength, data = bytes.slice(start, start + size);
    assert.equal(crc32(data), crc, name + ' checksum');
    files[name] = data;
    at = start + size;
  }
  assert.equal(view.getUint32(at, true), 0x02014B50, 'central directory follows local entries');
  const end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054B50);
  assert.equal(view.getUint16(end + 8, true), Object.keys(files).length);
  assert.equal(view.getUint16(end + 10, true), Object.keys(files).length);
  assert.equal(view.getUint32(end + 16, true), at);
  return files;
}

async function read(made) {
  assert.equal(made.error, undefined);
  assert.ok(made.bytes instanceof Uint8Array);
  const result = await mammoth.extractRawText({ arrayBuffer: arrayBuffer(made.bytes) });
  assert.deepEqual(result.messages, []);
  return result.value;
}

test('the standalone methods appendix is a readable Word file covering every current log variant', async () => {
  const source = fixture(), made = D.appendix(source, STAMP), files = unzip(made.bytes);
  assert.deepEqual(Object.keys(files), ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels', 'word/styles.xml']);
  const report = await read(made);
  for (const expected of [
    'AI methods appendix', 'Project: Study <&> "one" \'two\' 🏠', 'Exported: ' + when(STAMP), 'Recorded: ' + when('2026-12-03T01:00:00.000Z'),
    'AI requests recorded: 5', 'Researcher decisions recorded: 4', 'Transcript-word clearing events: 1',
    'Claude (Anthropic) / claude-test', 'Ollama / local-test', 'Gemini (Google) / gemini-test',
    'Anthropic (api.anthropic.com)', 'Nowhere. It ran in Ollama on this computer.', 'Google (generativelanguage.googleapis.com)',
    'Suggest codes for a passage', 'Instructions given to the AI\n\nSystem <&> instructions', 'Material sent to the AI\n\nAlpha',
    'AI response\n\n<Home & care>', 'Decision: Accepted', 'Decision: Rejected', 'Decision: Decision undone',
    'Reason given by the AI\n\nIt is about home.', 'About: log entry 1', 'Decision: Decision undone (the decision in log entry 2)', 'The last decision on each suggestion\n\nAccepted: 0\n\nAccepted with changes: 1\n\nRejected: 1\n\nUndone, with no new decision: 1', 'Keep this private.', 'attach it to a paper', 'About: log entry 7', 'Of these, completed: 2', 'Of these, failed: 1', 'Of these, with no completion recorded: 1', 'Transcript part: 1 of 2', 'Status: Stopped by the researcher',
    'Status: No completion recorded', 'Finished: Not recorded', 'Passages chosen for the answer: 1',
    'Reason the AI gave for this passage\n\nRelevant.', 'Codes sent with this request', 'Home & <care> (passages sent for this code: 2)',
    'Decision: Accepted with changes', 'Theme kept by the researcher\n\nHome', 'Theme description kept by the researcher\n\nA description.',
    'A new code was made for the theme: Yes', 'An empty description was filled in: Yes', 'Code in the decision that was undone\n\nHome',
    'its words were cleared from this entry on: ' + when('2026-12-03T09:00:00.000Z'), 'Error\n\n[removed]',
    'Log entries changed: 2', 'Words from the removed transcript were replaced with [removed].'
  ]) assert.ok(report.includes(expected), expected);
  assert.ok(report.indexOf('1. Suggest codes for a passage') < report.indexOf('2. Decision about a suggested code'), 'same-time request comes before its ordered decision');
  assert.ok(!report.includes('Project memo <script>'), 'the appendix is the log, not the project report');
  assert.ok(!report.includes('Second 🏠 sentence.'), 'full transcripts are not copied into the appendix');
});

test('the appendix says exactly what was sent, what was cleared and what the speech model wrote', async () => {
  const source = fixture(), log = source.aiLog, at = i => log[i - 1];
  source.files[0].timing = { recordingId: 'f2', model: 'small', language: 'en', marks: [] };
  Object.assign(at(5), { error: 'Stopped before anything was sent.', response: '', place: 'cloud', sentTo: 'Never reached', prompt: 'QUESTION: Is it home?\nwords' });
  Object.assign(at(6), { status: 'done', used: 1, prompt: 'QUESTION: Is it home?\nwords', cites: [...at(6).cites, { fileId: 'f1', file: 'one.txt', start: 6, end: 7, text: '&', why: '' }] });
  Object.assign(at(7), { cleared: '2026-12-03T09:00:00.000Z', prompt: '[removed]', response: '[removed]', cites: [], codes: [{ id: 'k1', name: 'Uncle Bob', n: 2 }] });
  log.push(Object.assign(copy(at(5)), { id: 'a12', created: '2026-12-03T12:00:00.000Z', cleared: '2026-12-03T13:00:00.000Z', prompt: '[removed]', error: '[removed]', sentTo: 'Perhaps reached' }));
  log.push(Object.assign(copy(at(6)), { id: 'a11', created: '2026-12-03T10:00:00.000Z', cleared: '2026-12-03T11:00:00.000Z', used: 0, cites: [], prompt: '[removed]', response: '[removed]' }));
  Object.assign(at(3), { cleared: '2026-12-03T09:00:00.000Z', suggested: '[removed]', quote: '[removed]', why: '[removed]' });
  at(1).model = 'm\nDecision: Rejected';
  at(2).provider = 'constructor';
  const report = await read(D.appendix(source, STAMP));
  for (const expected of ['Status: Stopped by the researcher before anything was sent', 'It would have been sent to: Never reached', 'Material prepared for the AI, not sent',
    'Of these, stopped before anything was sent: 1', 'Passage 2 (found, but not sent for the written answer)', 'Passages used to write the answer: 1', 'Passages used to write the answer: Not known. The count was cleared with the words',
    'Codes sent with this request\n\n[removed]', 'It is not known if anything was sent', 'It was, or would have been, sent to: Perhaps reached', 'Material prepared for the AI\n\n[removed]', 'Of these, stopped, and it is not known if anything was sent: 1', 'Model: m Decision: Rejected', 'Rejected: 0\n\nUndone, with no new decision: 1\n\nNot counted here, because their words were cleared: 1 decision', 'AI provider: constructor', 'Transcripts written by AI', 'one.txt. Whisper model: small. Language: en.'
  ]) assert.ok(report.includes(expected), expected);
  assert.ok(!report.includes('Uncle Bob'), 'a cleared entry names no codes');
  assert.ok(!/Passages used to write the answer: 0/.test(report));
  assert.ok(!report.slice(report.indexOf('Where requests were sent'), report.indexOf('Transcripts written by AI')).match(/Never reached|Perhaps reached/), 'only where something surely was sent');
  const asked = require('../ask.js').questionOf(at(6));
  if (asked) assert.ok(report.includes('Question\n\n' + asked));
});

test('text that reads from the right is marked so, and too much text for Word is refused kindly', () => {
  const source = fixture();
  source.project.memo = 'שלום Home\nHome שלום';
  const xml = decoder.decode(unzip(D.report(source, STAMP).bytes)['word/document.xml']);
  assert.ok(xml.includes('<w:bidi/></w:pPr><w:r><w:rPr><w:rtl/></w:rPr><w:t xml:space="preserve">שלום Home'));
  assert.equal(xml.split('<w:bidi/>').length, 2, 'only that line');
  const lines = fixture();
  lines.files[0].text += '\nab'.repeat(1.1e6);
  assert.match(D.report(lines, STAMP).error, /appendix can be downloaded separately/);
  assert.equal(D.appendix(lines, STAMP).error, undefined);
  for (let i = 0; i < 4; i++) source.aiLog.push(Object.assign(copy(source.aiLog[0]), { id: 'big' + i, prompt: 'x'.repeat(8e6) }));
  assert.match(D.appendix(source, STAMP).error, /more text than Word can open/);
  assert.match(D.report(source, STAMP).error, /Markdown report instead. The whole AI log/);
});

test('the full Word report has the saved report data and the same AI methods appendix', async () => {
  const report = await read(D.report(fixture(), STAMP));
  assert.equal(report.split('Exported: ' + when(STAMP)).length, 3, 'the report and its appendix give the same date');
  for (const expected of [
    'Study <&> "one" \'two\' 🏠', 'Project memo <script>&\n\nSecond line.', 'Home & <care>', 'Life at home.',
    'Code memo.', 'Passage memo.', 'Recording memo.', '0:10.25 to 0:40.5 (10.25 to 40.5 seconds)',
    'Alpha & <beta>.\n\nSecond 🏠 sentence.', 'AI methods appendix', 'System <&> instructions', '<Home & care>',
    'The AI methods appendix at the end includes the exact AI requests and responses'
  ]) assert.ok(report.includes(expected), expected);
  assert.ok(!report.includes('abc'), 'recording bytes are not in the Word report');
});

test('a removed question is marked, and a missing recording does not stop the Word files', async () => {
  const source = fixture();
  source.aiLog[4].unlisted = source.aiLog[5].unlisted = true;
  const talk = source.files[1];
  delete talk.blob; talk.missing = true; talk.print = '0123456789abcdef';
  const appendix = await read(D.appendix(source, STAMP)), report = await read(D.report(source, STAMP));
  assert.equal(appendix.split('The researcher removed this question from the list of questions.').length, 3);
  for (const expected of ['talk.wav', 'Recording memo.', '0:10.25 to 0:40.5']) assert.ok(report.includes(expected), expected);
});

test('empty logs and projects make readable Word files', async () => {
  const empty = { project: { id: 'p', name: 'Empty', created: '2026-12-01', modified: '2026-12-01' },
    files: [], codes: [], codings: [], passageMemos: [], aiLog: [] };
  const appendix = await read(D.appendix(empty, STAMP)), report = await read(D.report(empty, STAMP));
  assert.ok(appendix.includes('No AI requests or decisions were recorded.'));
  assert.ok(appendix.includes('AI requests recorded: 0'));
  assert.ok(report.includes('No codes yet.'));
  assert.ok(report.includes('There are no transcripts in this project.'));
  assert.ok(report.includes('No AI requests or decisions were recorded.'));
  const legacy = copy(empty); delete legacy.aiLog;
  assert.ok((await read(D.appendix(legacy, STAMP))).includes('No AI requests or decisions were recorded.'));
});

test('XML escapes research text, preserves Unicode and line breaks, and replaces XML-invalid characters', async () => {
  const source = fixture();
  source.project.name = '<&"\'> 🏠\u0000\u000B\uD800';
  source.aiLog[0].prompt = 'first\r\nsecond\rthird\nfour\tfifth';
  source.aiLog[0].start = 0; source.aiLog[0].end = source.files[0].text.length;
  const made = D.appendix(source, STAMP), xml = decoder.decode(unzip(made.bytes)['word/document.xml']);
  assert.ok(xml.includes('&lt;&amp;&quot;&apos;&gt; 🏠'));
  assert.ok(!xml.includes('\u0000'));
  assert.ok(!xml.includes('\u000B'));
  assert.ok(!xml.includes('\uD800'));
  for (const line of ['first', 'second', 'third', 'four']) assert.ok(xml.includes('<w:t xml:space="preserve">' + line + '</w:t>'), line + ' stays in its own Word paragraph');
  assert.ok(xml.includes('<w:tab/>'));
  assert.ok(!xml.includes('<w:br/>'));
  const report = await read(made);
  assert.ok(report.includes('first\n\nsecond\n\nthird\n\nfour\tfifth'));
  assert.ok(report.includes(' 🏠'));
});

test('export order and bytes are deterministic even if storage returns another order', () => {
  const source = fixture(), shuffled = copy(source);
  shuffled.aiLog.reverse(); shuffled.files.reverse(); shuffled.codes.reverse(); shuffled.codings.reverse(); shuffled.passageMemos.reverse();
  assert.deepEqual(D.appendix(source, STAMP).bytes, D.appendix(shuffled, STAMP).bytes);
  assert.deepEqual(D.report(source, STAMP).bytes, D.report(shuffled, STAMP).bytes);
  assert.deepEqual(source.aiLog.map(entry => entry.id), ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a10'], 'the saved log is not sorted in place');
});

test('damaged project or log data fails without a partial Word file', () => {
  for (const change of [
    source => { source.aiLog = {}; },
    source => { source.aiLog.push(null); },
    source => { source.aiLog[0].projectId = 'another-project'; },
    source => { source.aiLog[0].cites = {}; },
    source => { source.aiLog[0].codes = [null]; },
    source => { source.project = null; }
  ]) {
    const source = fixture(); change(source);
    assert.ok(D.appendix(source).error);
    assert.ok(D.report(source).error);
  }
  const damagedCoding = fixture(); damagedCoding.codings[0].text = 'not the source';
  assert.ok(D.report(damagedCoding).error);
  assert.equal(D.appendix(damagedCoding).error, undefined, 'an unrelated damaged coding does not withhold the AI log');
  assert.equal(A.blocks(null), null);
});

test('Word download names use the existing safe filename rules', () => {
  assert.equal(E.downloadName('Teacher interviews', 'word'), 'Teacher interviews.docx');
  assert.equal(E.downloadName('Teacher interviews', 'ai-log'), 'Teacher interviews.methods-appendix.docx');
  assert.equal(E.downloadName(' bad:name/thing? ', 'word'), 'bad-name-thing-.docx');
  assert.equal(E.downloadName('...', 'ai-log'), 'marginQDA project.methods-appendix.docx');
});

test('a 20 MB transcript stays exact in the Word package', () => {
  const text = 'Start 🏠 ' + 'x'.repeat(20 * 1024 * 1024) + ' end';
  const source = { project: { id: 'p', name: 'Large', created: '2026-12-01', modified: '2026-12-01' },
    files: [{ id: 'f', projectId: 'p', name: 'large.txt', text, words: 3, bytes: text.length, added: '2026-12-01' }],
    codes: [], codings: [], passageMemos: [], aiLog: [] };
  const made = D.report(source, STAMP), files = unzip(made.bytes), xml = decoder.decode(files['word/document.xml']);
  assert.ok(xml.includes(text));
});
