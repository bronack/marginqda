// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const T = require('../transcript.js');
const I = require('../import.js');

const text = (value) => ({ nodeType: 3, nodeValue: value });
const element = (tag, children = []) => ({ nodeType: 1, tagName: tag, childNodes: children });
const item = (str, x, y, options = {}) => ({
  str,
  transform: [1, 0, 0, 1, x, y],
  width: options.width === undefined ? str.length * 6 : options.width,
  height: options.height || 12,
  dir: options.dir || 'ltr',
  hasEOL: options.hasEOL || false
});

test('Word HTML keeps soft line breaks and separates paragraphs', () => {
  const nodes = [
    element('h1', [text('Interview')]),
    element('p', [text('Interviewer: '), element('strong', [text('Good morning.')]), element('br'), text('How are you?')]),
    element('p', [text('Participant: I am well.')])
  ];
  assert.equal(T.clean(I.htmlNodesToText(nodes)),
    'Interview\n\nInterviewer: Good morning.\nHow are you?\n\nParticipant: I am well.');
});

test('Word HTML keeps table cells apart and ignores non-text elements', () => {
  const nodes = [
    element('script', [text('window.__pwned = true')]),
    element('img', [text('not image text')]),
    element('table', [element('tr', [
      element('td', [text('Speaker')]),
      element('th', [text('Words')])
    ])])
  ];
  assert.equal(T.clean(I.htmlNodesToText(nodes)), 'Speaker\tWords');
});

test('PDF pieces on one baseline are joined left to right with a missing space restored', () => {
  const pieces = [
    item('How are you?', 140, 700, { width: 70 }),
    item('Interviewer:', 72, 700, { width: 60, hasEOL: true })
  ];
  assert.equal(I.pdfPageToText(pieces), 'Interviewer: How are you?');
});

test('PDF existing spaces are not doubled', () => {
  const pieces = [
    item('Interviewer: ', 72, 700, { width: 60 }),
    item('Hello.', 140, 700, { width: 36, hasEOL: true })
  ];
  assert.equal(I.pdfPageToText(pieces), 'Interviewer: Hello.');
});

test('PDF lines of one paragraph join and a larger gap makes a paragraph', () => {
  const pieces = [
    item('First line', 72, 700, { width: 60 }),
    item('second line', 72, 686, { width: 60 }),
    item('New paragraph', 72, 656, { width: 70, hasEOL: true })
  ];
  assert.equal(I.pdfPageToText(pieces), 'First line second line\n\nNew paragraph');
});

test('PDF an empty end-of-line item still ends the line', () => {
  const pieces = [
    item('First speaker', 72, 700),
    item('', 0, 0, { hasEOL: true }),
    item('Next speaker', 72, 686, { hasEOL: true })
  ];
  assert.equal(I.pdfPageToText(pieces), 'First speaker Next speaker');
});

test('TXT still uses the existing synchronous preparation', async () => {
  const bytes = new Uint8Array(Buffer.from('One\ntwo'));
  const result = await I.prepare('a.txt', bytes);
  assert.equal(result.text, 'One\ntwo');
  assert.equal(result.encoding, 'utf-8');
});

test('wrong signatures are refused before loading a document library', async () => {
  const word = await I.prepare('word.docx', new Uint8Array(Buffer.from('not a zip')));
  const pdf = await I.prepare('scan.pdf', new Uint8Array(Buffer.from('not a pdf')));
  assert.match(word.error, /not a readable Word \.docx file/);
  assert.match(pdf.error, /not a readable PDF/);
});

// Lines as a PDF page delivers them: one item per printed line, 14 points apart.
const page = (lines, options = {}) => lines.map((l, i) => {
  const entry = typeof l === 'string' ? { str: l } : l;
  const y = entry.y !== undefined ? entry.y : 700 - i * (options.step || 14);
  return item(entry.str, entry.x || 72, y, { width: entry.str.length * 5, height: entry.height || 12, hasEOL: true });
});

test('PDF wrapped lines become one paragraph, not hard breaks (Steve\'s transcript)', () => {
  const pieces = page([
    'Participant: Interviews were our primary method for',
    'qualitative data',
    'collection. We spoke with twelve teachers.'
  ]);
  assert.equal(I.pdfPageToText(pieces),
    'Participant: Interviews were our primary method for qualitative data collection. We spoke with twelve teachers.');
});

test('PDF a speaker label at line start begins a new paragraph', () => {
  const pieces = page([
    'Interviewer: How long have you taught',
    'at this school?',
    'MARIA LOPEZ: About nine years now, since',
    'the new building opened.',
    'Q: And before that?',
    '[00:12:31] I was in Denver.'
  ]);
  assert.equal(I.pdfPageToText(pieces), [
    'Interviewer: How long have you taught at this school?',
    'MARIA LOPEZ: About nine years now, since the new building opened.',
    'Q: And before that?',
    '[00:12:31] I was in Denver.'
  ].join('\n\n'));
});

test('PDF a colon later in a wrapped line or in a time does not split the paragraph', () => {
  const pieces = page([
    'We met at the library and she said that the',
    'reason was simple: there was no time. Class ends',
    '10:30 most days, and the bell rings again soon.'
  ]);
  assert.equal(I.pdfPageToText(pieces),
    'We met at the library and she said that the reason was simple: there was no time. Class ends 10:30 most days, and the bell rings again soon.');
});

test('PDF bullets and numbered items begin new paragraphs', () => {
  const pieces = page([
    'Three themes came up:',
    '\u2022 time pressure from testing,',
    'which every teacher named',
    '- support from the principal',
    '2. shared planning periods'
  ]);
  assert.equal(I.pdfPageToText(pieces), [
    'Three themes came up:',
    '\u2022 time pressure from testing, which every teacher named',
    '- support from the principal',
    '2. shared planning periods'
  ].join('\n\n'));
});

test('PDF a heading-size font change begins and ends a paragraph', () => {
  const pieces = page([
    { str: 'Interview 3', height: 18, y: 720 },
    { str: 'This interview took place in the', y: 698 },
    { str: 'teachers\u2019 lounge after school.', y: 684 }
  ]);
  assert.equal(I.pdfPageToText(pieces), 'Interview 3\n\nThis interview took place in the teachers\u2019 lounge after school.');
});

test('PDF paragraph gaps are measured against the page\'s own line spacing', () => {
  // Double-spaced page: lines 28 points apart are one paragraph, 50 points starts a new one.
  const pieces = page([
    { str: 'The first paragraph is double', y: 700 },
    { str: 'spaced across two lines.', y: 672 },
    { str: 'A second paragraph starts here', y: 622 },
    { str: 'and wraps once.', y: 594 }
  ]);
  assert.equal(I.pdfPageToText(pieces), 'The first paragraph is double spaced across two lines.\n\nA second paragraph starts here and wraps once.');
});

test('PDF a jump back up the page (a new column) begins a paragraph', () => {
  const pieces = page([
    { str: 'end of the first column', y: 120 },
    { str: 'Top of the second column', x: 320, y: 700 }
  ]);
  assert.equal(I.pdfPageToText(pieces), 'end of the first column\n\nTop of the second column');
});

test('PDF a word broken across lines keeps its hyphen without a space; a soft hyphen is removed', () => {
  assert.equal(I.pdfPageToText(page(['a self-', 'report survey'])), 'a self-report survey');
  assert.equal(I.pdfPageToText(page(['qualita\u00AD', 'tive work'])), 'qualitative work');
});

test('PDF paragraph joining stays fast on a very long page', () => {
  const lines = [];
  for (let i = 0; i < 20000; i++) lines.push({ str: (i % 7 === 0 ? 'Speaker ' + (i % 3) + ': ' : '') + 'word '.repeat(12) + ':::::::::::::::::::::::::::::::', y: 700 - (i % 50) * 14 });
  const start = Date.now();
  const out = I.pdfPageToText(page(lines));
  assert.ok(out.length > 0);
  assert.ok(Date.now() - start < 2000, 'took ' + (Date.now() - start) + ' ms');
});
