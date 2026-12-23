// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const T = require('../transcript.js');

const enc = (s) => new Uint8Array(Buffer.from(s, 'utf8'));
const words = (s) => s.match(/\S+/g) || [];

function utf16(s, le) {
  const out = [le ? 0xFF : 0xFE, le ? 0xFE : 0xFF];
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    out.push(...(le ? [c & 255, c >> 8] : [c >> 8, c & 255]));
  }
  return new Uint8Array(out);
}

test('plain UTF-8 reads as is', () => {
  const r = T.prepare('a.txt', enc('Hello there.\n\nSecond part.'));
  assert.equal(r.text, 'Hello there.\n\nSecond part.');
  assert.equal(r.encoding, 'utf-8');
  assert.equal(r.words, 4);
});

test('UTF-8 BOM is stripped', () => {
  const b = new Uint8Array([0xEF, 0xBB, 0xBF, ...enc('Café talk')]);
  const r = T.prepare('a.txt', b);
  assert.equal(r.text, 'Café talk');
  assert.ok(!r.text.includes('﻿'));
});

test('windows-1252 falls back, with curly quotes and e-acute', () => {
  // 0x93 and 0x94 are curly quotes, 0xE9 is e-acute; none of this is valid UTF-8
  const b = new Uint8Array([0x93, 0x72, 0xE9, 0x73, 0x75, 0x6D, 0xE9, 0x94]);
  const r = T.prepare('a.txt', b);
  assert.equal(r.encoding, 'windows-1252');
  assert.equal(r.text, '“résumé”');
});

test('UTF-16 LE with BOM', () => {
  const r = T.prepare('a.txt', utf16('Café “hello”\r\nline two', true));
  assert.equal(r.encoding, 'utf-16le');
  assert.equal(r.text, 'Café “hello”\nline two');
});

test('UTF-16 BE with BOM', () => {
  const r = T.prepare('a.txt', utf16('Café two', false));
  assert.equal(r.encoding, 'utf-16be');
  assert.equal(r.text, 'Café two');
});

test('CRLF and CR become LF', () => {
  assert.equal(T.clean('a\r\nb\rc\nd'), 'a\nb\nc\nd');
});

test('trailing spaces go; leading spaces inside a line stay', () => {
  assert.equal(T.clean('a   \n  b\t\nc  '), 'a\n  b\nc');
});

test('three or more blank lines collapse to one; one blank line stays', () => {
  assert.equal(T.clean('a\n\n\n\n\nb\n\nc'), 'a\n\nb\n\nc');
  assert.equal(T.clean('a\n   \n \t \nb'), 'a\n\nb');   // whitespace-only lines count as blank
});

test('leading and trailing blank lines are trimmed', () => {
  assert.equal(T.clean('\n\n  \nhello\n\n\n'), 'hello');
});

test('control characters are dropped (a space keeps words apart, see below), tab and newline stay', () => {
  assert.equal(T.clean('a\u0000 b\u0007 c\u001B d\te\nf\u007F g'), 'a b c d\te\nf g');   // fix round 1: between words they become a space
});

test('form feed and vertical tab between words never glue the words together', () => {
  assert.deepEqual(words(T.clean('end\fStart\u000Bnext')), ['end', 'Start', 'next']);
});

test('words are unchanged by cleaning (same words, same order)', () => {
  const src = '﻿\r\n\r\nMaria:  “I can’t think.”   \r\n\r\n\r\n\r\nJon:\tIt’s résumé time.\r\n\r\n';
  const out = T.clean(src.replace('﻿', ''));
  assert.deepEqual(words(out), words(src.replace('﻿', '')));
  // a long run: 5000 words stay 5000 words
  const big = Array.from({ length: 5000 }, (_, i) => 'word' + i).join(' \r\n\r\n\r\n');
  const r = T.prepare('big.txt', enc(big));
  assert.equal(r.words, 5000);
  assert.deepEqual(words(r.text), words(big));
});

test('word count', () => {
  assert.equal(T.countWords(''), 0);
  assert.equal(T.countWords('  one   two\nthree\t\tfour '), 4);
});

test('a file with NUL bytes is refused as not plain text', () => {
  const r = T.prepare('a.txt', new Uint8Array([0x68, 0x69, 0, 0x21]));
  assert.match(r.error, /does not look like plain text/);
  assert.match(r.error, /Save As/);
});

test('a PDF or zip renamed to .txt is refused', () => {
  assert.ok(T.prepare('a.txt', enc('%PDF-1.4 blah blah')).error);
  assert.ok(T.prepare('a.txt', new Uint8Array([0x50, 0x4B, 3, 4, 20, 20])).error);
});

test('an empty file is refused with a plain message', () => {
  const r = T.prepare('a.txt', new Uint8Array(0));
  assert.match(r.error, /is empty/);
});

test('a file with only blank space is refused', () => {
  assert.match(T.prepare('a.txt', enc('  \r\n \r\n\t')).error, /no words/);
});

test('files over 20 MB are refused before reading', () => {
  assert.match(T.checkFile('a.txt', T.MAX_BYTES + 1), /larger than 20 MB/);
  assert.equal(T.checkFile('a.txt', T.MAX_BYTES), null);
});

test('.docx and .pdf are accepted; older .doc has a plain next step', () => {
  assert.equal(T.checkFile('x.docx', 100), null);
  assert.equal(T.checkFile('x.PDF', 100), null);
  assert.match(T.checkFile('x.doc', 100), /older Word \.doc file/);
  assert.match(T.checkFile('x.doc', 100), /Word Document \(\.docx\)/);
});

test('other extensions are refused; supported extensions ignore case', () => {
  assert.match(T.checkFile('x.rtf', 100), /not a supported transcript/);
  assert.match(T.checkFile('noext', 100), /not a supported transcript/);
  assert.equal(T.checkFile('X.TXT', 100), null);
  assert.equal(T.checkFile('X.DOCX', 100), null);
});

test('same name gets (2), (3), ignoring case, before the extension', () => {
  assert.equal(T.uniqueName('a.txt', []), 'a.txt');
  assert.equal(T.uniqueName('a.txt', ['A.TXT']), 'a (2).txt');
  assert.equal(T.uniqueName('a.txt', ['a.txt', 'a (2).txt']), 'a (3).txt');
  assert.equal(T.uniqueName('notes', ['notes']), 'notes (2)');
});

// ---- T02 fix round 1 ----
test('200,000 spaces in the middle of a line clean in well under a second', () => {
  const src = 'before' + ' '.repeat(200000) + 'after\n' + '\t'.repeat(200000) + 'x   \n';
  const t0 = Date.now();
  const out = T.clean(src);
  assert.ok(Date.now() - t0 < 1000, 'took ' + (Date.now() - t0) + ' ms');
  assert.equal(out.length, 'before'.length + 200000 + 'after'.length + 1 + 200000 + 1);
  assert.deepEqual(words(out), ['before', 'after', 'x']);
});

test('a long run of control characters also cleans fast', () => {
  const t0 = Date.now();
  const out = T.clean('a' + '\u0001'.repeat(500000) + 'b');
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(out, 'a b');
});

test('a control character between two words becomes a space, so the words stay apart', () => {
  assert.equal(T.clean('cost\u001fwas'), 'cost was');
  assert.equal(T.clean('word\u0001word'), 'word word');
  assert.equal(T.clean('a\u0001\u0002\u0003b'), 'a b');
  assert.deepEqual(words(T.clean('one\u0000two\u007Fthree')), ['one', 'two', 'three']);
});

test('a control character next to a space or a line end leaves no extra space', () => {
  assert.equal(T.clean('a \u0001b'), 'a b');
  assert.equal(T.clean('a\u0001\nb'), 'a\nb');
  assert.equal(T.clean('\u0001a'), 'a');
  assert.equal(T.clean('a\u0001'), 'a');
});

test('UTF-16 without a BOM is read, LE and BE', () => {
  const text = 'Interviewer: How are you today? Café time.';
  const le = new Uint8Array(text.length * 2), be = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    le[2 * i] = c & 255; le[2 * i + 1] = c >> 8;
    be[2 * i] = c >> 8; be[2 * i + 1] = c & 255;
  }
  const a = T.prepare('a.txt', le), b = T.prepare('a.txt', be);
  assert.equal(a.text, text); assert.equal(b.text, text);
  assert.match(a.encoding, /utf-16le/); assert.match(b.encoding, /utf-16be/);
});

test('a file with a few NUL bytes in other places is still refused, not read as UTF-16', () => {
  const b = new Uint8Array(40).fill(0x41); b[7] = 0; b[20] = 0;
  assert.ok(T.prepare('a.txt', b).error);
});

test('windows-1252 fallback is reported so the app can ask the person to check accents', () => {
  const r = T.prepare('a.txt', new Uint8Array([0x61, 0x20, 0x63, 0x61, 0x66, 0xE9]));
  assert.equal(r.encoding, 'windows-1252');
});

// ---- T02 fix round 2 ----
test('binary made of small 16-bit numbers is refused, not read as UTF-16', () => {
  const b = new Uint8Array(2000);
  let x = 12345;
  for (let i = 0; i < b.length; i += 2) { x = (x * 1103515245 + 12345) & 0x7fffffff; b[i] = (x >> 8) & 255; b[i + 1] = 0; }
  assert.ok(T.prepare('a.txt', b).error, 'LE small numbers');
  const c = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i += 2) { c[i] = b[i + 1]; c[i + 1] = b[i]; }
  assert.ok(T.prepare('a.txt', c).error, 'BE small numbers');
});

test('a readable UTF-16 start followed by random bytes is refused', () => {
  const text = 'Interviewer: tell me about your week. '.repeat(30);
  const n = text.length;
  const b = new Uint8Array(n * 2 + 800);
  for (let i = 0; i < n; i++) { b[2 * i] = text.charCodeAt(i); b[2 * i + 1] = 0; }
  let x = 99;
  for (let i = n * 2; i < b.length; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; b[i] = (x >> 16) & 255 || 1; }
  assert.ok(T.prepare('a.txt', b).error);
});

test('real BOM-less UTF-16 text with accents is still accepted', () => {
  const text = 'Caf\u00e9 talk. '.repeat(20);
  const b = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i++) { b[2 * i] = text.charCodeAt(i) & 255; b[2 * i + 1] = text.charCodeAt(i) >> 8; }
  assert.equal(T.prepare('a.txt', b).text, text.trim());
});
