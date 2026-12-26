// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test'), assert = require('assert');
const F = require('../search.js');

// The pieces of the text that were found, cut out at the places given.
const found = (typed, text) => { const p = F.finder(typed).find(text), out = []; for (let i = 0; i < p.length; i += 2) out.push(text.slice(p[i], p[i + 1])); return out; };

test('capitals do not matter and parts of words are found', () => {
  assert.deepEqual(found('teach', 'Teacher, we TEACH. Unteachable.'), ['Teach', 'TEACH', 'teach']);
  assert.deepEqual(F.finder('teach').find('A teacher'), [2, 7]);
  assert.deepEqual(found('zebra', 'A teacher'), []);
});
test('straight and curly quotes are the same', () => {
  assert.deepEqual(found("don't", 'don’t DON\'T don‘t'), ['don’t', 'DON\'T', 'don‘t']);
  assert.deepEqual(found('“yes”', 'She said "yes" and “Yes”.'), ['"yes"', '“Yes”']);
  assert.deepEqual(found('"', 'a “b”'), ['“', '”']);
});
test('any run of spaces and line breaks counts as one space', () => {
  const text = 'the   little\r\n\r\nschool, the\u00a0little\tschool, littleschool';
  assert.deepEqual(found('  little \n school ', text), ['little\r\n\r\nschool', 'little\tschool']);
  assert.deepEqual(F.finder('a b').find('xa \n bx'), [1, 6]);
});
test('places are exact after characters that change length when lowercased, and after pairs', () => {
  const text = 'İİİ 😀 Kelvin \u212A: Teacher';
  assert.equal('İ'.toLowerCase().length, 2);
  assert.deepEqual(F.finder('teacher').find(text), [text.indexOf('Teacher'), text.length]);
  assert.deepEqual(found('İ', text), ['İ', 'İ', 'İ']);
  assert.deepEqual(found('😀 kelvin k', text), ['😀 Kelvin \u212A']);
  assert.deepEqual(found('σοφος', 'ΣΟΦΟΣ σοφος'), ['ΣΟΦΟΣ', 'σοφος']);
});
test('accented letters match however they are stored, even mixed within a phrase', () => {
  const nfc = 'résumé naïve', nfd = nfc.normalize('NFD'), mixed = 're\u0301sumé nai\u0308ve', text = [nfc, nfd, mixed, mixed.toUpperCase()].join(' | ');
  for (const typed of [nfc, nfd, mixed, 'RÉSUMÉ NAÏVE']) assert.deepEqual(found(typed, text), [nfc, nfd, mixed, mixed.toUpperCase()], typed);
  assert.deepEqual(F.finder('mé n').find('re\u0301sume\u0301 naïve'), [5, 10]);
  // Two accents on one letter, in either order, and a line under a letter as Serrano has it.
  const two = ['e\u0301\u0331', 'é\u0331', 'e\u0331\u0301'];
  for (const typed of two) assert.deepEqual(found(typed, two.join(' ')), two, typed);
  assert.deepEqual(found('a\u0331am', 'ta\u0331amt'), ['a\u0331am']);
  assert.deepEqual(found('año', 'an\u0303o ano'), ['an\u0303o']);
  for (const [typed, stored] of [['한국', '한국'.normalize('NFD')], ['が', 'か\u3099']]) assert.deepEqual(found(typed, stored), [stored]);
});
test('every letter that can be stored in two ways finds itself, typed as stored or taken apart, at exact places', () => {
  let n = 0;
  const missed = [];
  for (let i = 0; i < 0x30000; i++) {
    const c = String.fromCodePoint(i), nfd = c.normalize('NFD');
    if ((nfd === c && c.normalize('NFC') === c) || /^\s+$/.test(c)) continue;
    n++;
    const text = 'x ' + c + ' y', want = [2, 2 + c.length];
    for (const typed of [c, nfd, c.normalize('NFC')]) {
      const p = F.finder(typed).find(text);
      if (p[0] !== want[0] || p[1] !== want[1] || p.length !== 2) { missed.push(i.toString(16) + ' typed as ' + Array.from(typed, x => x.codePointAt(0).toString(16))); break; }
    }
  }
  assert.ok(n > 12000, String(n));
  assert.deepEqual(missed.slice(0, 10), [], missed.length + ' not found');
});
test('letters that are never put together again are found in words and phrases, however typed', () => {
  for (const letter of ['\u095B', '\u09DF', '\u0A5B', '\uFB2A', '\uFB2C']) {
    const stored = 'क' + letter + '\u093F end', apart = stored.normalize('NFD');
    for (const typed of [stored, apart]) assert.deepEqual(found(typed, '- ' + stored + ' -'), [stored], letter);
    assert.deepEqual(found(apart, apart), [apart]);
  }
  // Mixed within one word, typed exactly; and a long phrase of such letters that fails does not try every mixture.
  const mixed = '\u095B\u091C\u093C\u2126\u03A9';
  assert.deepEqual(found(mixed, mixed), [mixed]);
  const from = Date.now();
  assert.deepEqual(F.finder('\u2126 '.repeat(28) + '\u095B x').find('\u2126 '.repeat(5000) + '\u095B y'), []);
  assert.ok(Date.now() - from < 2000);
});
test('a match never leaves an accent out', () => {
  for (const text of ['café', 'cafe\u0301', 'cafe\u0331']) assert.deepEqual(found('cafe', text), [], text);
  assert.deepEqual(found('é', 'e\u0301\u0331 é\u0331'), []);
  assert.deepEqual(found('a', 'a\u0331 a'), ['a']);
  assert.deepEqual(found('か', 'か\u3099'), []);
  assert.deepEqual(found('क', 'का'), ['क'], 'vowel signs of other writing are not accents: parts of words are still found');
});
test('no letter is taken for an accent, also the Greek iota', () => {
  assert.deepEqual(F.finder('κα').find('και ΚΑΙ'), [0, 2, 4, 6]);
  assert.deepEqual(found('σχολε', 'σχολεια'), ['σχολε']);
  assert.deepEqual(found('γυνα', 'γυναίκα γυναικες'), ['γυνα', 'γυνα']);
  assert.deepEqual(found('α', 'α\u0345 ᾳ'), []);
  assert.deepEqual(found('α', 'α\u0345α'), ['α']);
  assert.deepEqual(F.finder('α').find('α\u0345α'), [2, 3]);
  const find = F.finder('a'), missed = [];
  let n = 0;
  for (let i = 0; i < 0x30000; i++) {
    const c = String.fromCodePoint(i);
    if (!/\p{L}/u.test(c)) continue;
    n++;
    const p = find.find('a' + c);
    if (p[0] !== 0 || p[1] !== 1) missed.push(i.toString(16));
  }
  assert.ok(n > 100000, String(n));
  assert.deepEqual(missed, []);
});
test('signs are only signs', () => {
  assert.deepEqual(found('a.b (c)* [d] \\ ^$|?+{}/-', 'x a.b (c)* [d] \\ ^$|?+{}/- y'), ['a.b (c)* [d] \\ ^$|?+{}/-']);
  assert.deepEqual(found('a.b', 'axb'), []);
});
test('nothing typed, or far too much, is said', () => {
  assert.equal(F.finder(' \n ').error, 'Type a word or phrase to find.');
  assert.equal(F.finder('x'.repeat(201)).error, 'That is too long. Type up to 200 characters.');
  assert.equal(F.finder('x'.repeat(200)).error, undefined);
  assert.equal(F.finder('a '.repeat(31)).error, 'That is too long. Type up to 30 words.');
  assert.equal(F.finder('a '.repeat(30)).error, undefined);
});
test('the words around a match', () => {
  const t = 'first line\nMark: the teacher came\nlast';
  assert.deepEqual(F.around(t, t.indexOf('teach'), t.indexOf('teach') + 5), { before: 'Mark: the ', after: 'er came' });
  const long = 'word '.repeat(40) + 'HIT' + ' word'.repeat(40), at = long.indexOf('HIT'), a = F.around(long, at, at + 3);
  assert.ok(a.before.startsWith('…word') && a.before.length < 70 && a.after.endsWith('word…') && a.after.length < 70);
  const cjk = '学'.repeat(100) + '老师' + '学'.repeat(100), c = F.around(cjk, 100, 102);
  assert.deepEqual([c.before.length, c.after.length], [61, 61]);
  const pairs = 'x' + '😀'.repeat(50) + 'HIT' + '😀'.repeat(50), h = pairs.indexOf('HIT'), p = F.around(pairs, h, h + 3);
  assert.ok(p.before.isWellFormed() && p.after.isWellFormed());
  const across = 'say the\nlittle school now';
  assert.deepEqual(F.around(across, 4, 14), { before: 'say ', after: ' school now' });
});
test('the most repetitive phrase that is allowed does not hold the page long', () => {
  const big = 'a '.repeat(10e6), from = Date.now();
  assert.deepEqual(F.finder('a '.repeat(29) + 'b').find(big), []);
  assert.ok(Date.now() - from < 4000, String(Date.now() - from));
});
test('a large transcript is searched quickly', () => {
  const big = ('The teacher said it’s fine.\n'.repeat(750000)) + ' '.repeat(2e6) + 'little' + ' '.repeat(2e6) + 'x';
  assert.ok(big.length > 20e6);
  const from = Date.now();
  assert.equal(F.finder("it's").find(big).length, 1500000);
  assert.deepEqual(F.finder('little school').find(big), []);
  assert.equal(F.finder('fine. the').find(big).length, 1499998);
  assert.ok(Date.now() - from < 5000);
});
