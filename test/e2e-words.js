// SPDX-License-Identifier: AGPL-3.0-only
// T11b: fix a word everywhere, run by e2e.js on file:// and http://. No AI in it, so all of it runs on both.
const assert = require('assert');
const path = require('path');
const SHOTS = process.env.SHOTS;

const ONE = 'Mark: I met a <b>Kuiya</b> elder.\n\nMark: The Korea people. A kuiya word.';
const TWO = 'Ana: Kuiya is a language.';

async function e2eWords(browser, url, label, origin, external, isLocal) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  ctx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  const page = await ctx.newPage();
  page.on('pageerror', e => { throw e; });
  page.setDefaultTimeout(10000);
  const shot = async (name, full) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'words-' + name + '.png'), fullPage: !!full }); };
  const see = (sel, words) => page.locator(sel, { hasText: words }).first().waitFor();
  const focused = sel => page.waitForFunction(s => document.activeElement === document.querySelector(s), sel);
  const inStore = (fn, arg) => page.evaluate('(async () => { const s = MarginStore.createStore(MarginStore.idbBackend()), id = (await s.list())[0].id; return (' + fn + ')(s, id, ' + JSON.stringify(arg === undefined ? null : arg) + '); })()');
  const all = () => inStore(async (s, id) => { const fs = await Promise.all((await s.listFiles(id)).map(f => s.getFile(f.id))); return { texts: Object.fromEntries(fs.map(f => [f.name, f.text])), tags: (await s.listCodings(id)).map(c => c.text).sort() }; });

  await page.goto(url);
  await page.getByLabel('Project name').fill('Words');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Open project Words' }).click();
  await page.getByText('Project "Words" opened.').waitFor();
  assert.equal(await page.locator('#fix-open').isVisible(), false, 'not without a transcript');
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles([['one.txt', ONE], ['two.txt', TWO]].map(([name, t]) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(t) })));
  await page.getByRole('button', { name: 'Read two.txt' }).waitFor();
  await inStore(async s => {
    const id = (await s.list())[0].id, code = (await s.createCode(id, 'People')).code.id;
    for (const [name, words] of [['one.txt', '<b>Kuiya</b> elder'], ['one.txt', 'Korea'], ['two.txt', 'Kuiya']]) {
      const f = await s.getFile((await s.listFiles(id)).find(x => x.name === name).id), at = f.text.indexOf(words);
      await s.addCodings(id, f.id, [code], { start: at, end: at + words.length });
    }
  });
  const before = await all();
  await page.locator('#fix-open').click();
  await focused('#fw-h');

  // ----- what is typed is checked; nothing found -----
  await page.locator('#fw-find-go').click();
  await see('#fw-find-err', 'Type at least one word to find.');
  await see('#fw-now-err', 'Type the correct spelling.');
  await focused('#fw-find');
  await page.keyboard.type('Zuni');
  await page.locator('#fw-now').fill('Cahuilla');
  await page.keyboard.press('Enter');
  await see('#fw-msg', 'No matches. Nothing needs changing in your transcripts.');

  // ----- one name, three ways: every match is shown, nothing is changed yet -----
  await page.locator('#fw-find').fill('Kuiya\nKorea\nFuya');
  await page.locator('#fw-find-go').click();
  await focused('#fw-r-h');
  await see('#fw-r-h', '4 matches');
  await see('#fw-note', '“Kuiya” 3 and “Korea” 1. Not found: “Fuya”. Nothing has changed yet.');
  assert.deepEqual(await page.locator('#fw-list li > p:not(.hint)').allTextContents(), ['Mark: I met a <b>Kuiya</b> elder.', 'Mark: The Korea people. A kuiya word.', 'Ana: Kuiya is a language.', 'Mark: The Korea people. A kuiya word.']);
  assert.equal(await page.locator('#fw-list b').count(), 0, 'the words are shown as plain text');
  assert.deepEqual(await all(), before);
  await shot('matches', true);
  await page.locator('#fw-find').press('End');
  await page.keyboard.type('x');
  assert.equal(await page.locator('#fw-result').isVisible(), false, 'old matches go when the words change');
  await page.keyboard.press('Backspace');
  await page.locator('#fw-find-go').click();
  await see('#fw-r-h', '4 matches');
  await page.locator('#fw-none').click();
  assert.equal(await page.locator('#fw-go').isDisabled(), true);
  await page.locator('#fw-all').click();
  await page.getByRole('checkbox', { name: 'Change “kuiya” to “Cahuilla”', exact: true }).uncheck();
  await see('#fw-go', 'Change 3 matches');
  await page.locator('#fw-go').click();
  await see('#fw-msg', 'Changed 3 matches to “Cahuilla” in 2 transcripts. Codes and memos are on the same words as before.');
  await focused('#fw-undo-go');
  await shot('changed', true);
  const now = await all();
  assert.deepEqual(now, { texts: { 'one.txt': ONE.replace(/Kuiya|Korea/g, 'Cahuilla'), 'two.txt': TWO.replace('Kuiya', 'Cahuilla') }, tags: ['<b>Cahuilla</b> elder', 'Cahuilla', 'Cahuilla'] });
  assert.ok(!/Cahuilla|Kuiya/i.test(decodeURIComponent(page.url()) + await page.title()));

  // ----- look at a transcript, tag, come back, undo -----
  await page.locator('#fw-back').click();
  await page.getByRole('button', { name: 'Read one.txt' }).click();
  await see('#text mark.coded', '<b>Cahuilla</b> elder');
  await page.locator('#back-project').click();
  await page.locator('#fix-open').click();
  await see('#fw-undo-text', 'You changed 3 matches to “Cahuilla” in 2 transcripts.');
  // A second change does not take the first Undo away.
  await page.locator('#fw-find').fill('elder');
  await page.locator('#fw-now').fill('leader');
  await page.locator('#fw-find-go').click();
  await page.locator('#fw-go').click();
  await see('#fw-undo-text', 'After that, you can undo the change before it.');
  await page.locator('#fw-undo-go').click();
  await see('#fw-msg', 'Undone. 1 match is back as before.');
  assert.deepEqual(await all(), now);
  assert.equal(await page.locator('#fw-find').inputValue(), 'elder', 'what was typed is there to try again');
  await page.locator('#fw-undo-go').click();
  await see('#fw-msg', 'Undone. 3 matches are back as before.');
  assert.deepEqual(await all(), before);
  assert.equal(await page.locator('#fw-undo').isVisible(), false);

  // ----- one transcript only; changed in another window -----
  await page.locator('#fw-find').fill('Kuiya');
  await page.locator('#fw-now').fill('Cahuilla');
  await page.getByRole('checkbox', { name: 'one.txt' }).uncheck();
  await page.locator('#fw-find-go').click();
  await see('#fw-r-h', '1 match');
  await inStore(async (s, id) => { const f = (await s.listFiles(id)).find(x => x.name === 'two.txt'); await s.removeFile(f.id); });
  await page.locator('#fw-go').click();
  await see('#fw-err', 'A transcript was changed or removed in another window, so nothing was changed.');

  // ----- many matches; narrow and large text -----
  await page.locator('#fw-back').click();
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles({ name: 'long.txt', mimeType: 'text/plain', buffer: Buffer.from('A Kuiya word.\n\n'.repeat(120)) });
  await page.getByRole('button', { name: 'Read long.txt' }).waitFor();
  await page.locator('#fix-open').click();
  await page.locator('#fw-find').fill('Kuiya');
  await page.locator('#fw-now').fill('Cahuilla');
  await page.getByRole('checkbox', { name: 'one.txt' }).check();
  await page.locator('#fw-find-go').click();
  await see('#fw-r-h', '122 matches');
  await see('#fw-shown', 'Showing 50 of 122.');
  await see('#fw-note', 'Only the first 50 are shown. All 122 are ticked.');
  await page.locator('#fw-more').click();
  await focused('#fw-m-50');
  await page.setViewportSize({ width: 320, height: 700 });
  for (const size of ['100%', '250%']) {
    await page.evaluate(s => { document.documentElement.style.fontSize = s; }, size);
    const wide = await page.evaluate(() => [...document.querySelectorAll('#words *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).map(e => e.id || e.tagName));
    assert.deepEqual(wide, [], 'it fits at ' + size);
  }
  await page.locator('#fw-go').click();
  await see('#fw-msg', 'Changed 122 matches');
  assert.ok(!(await all()).texts['long.txt'].includes('Kuiya'));

  // ----- a memo typed and not saved stays on its words; nothing stays in the page once the project is deleted -----
  await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.locator('#fw-back').click();
  await page.getByRole('button', { name: 'Read one.txt' }).click();
  await page.locator('#text mark.coded', { hasText: 'elder' }).first().click();
  await page.locator('#passage-memos summary').first().click();
  await page.locator('#passage-memos textarea').first().fill('Who is this?');
  await page.locator('#back-project').click();
  await page.locator('#fix-open').click();
  await page.locator('#fw-find').fill('elder');
  await page.locator('#fw-now').fill('very old leader');
  await page.locator('#fw-find-go').click();
  await page.locator('#fw-go').click();
  await see('#fw-msg', 'Changed 1 match');
  await page.locator('#fw-back').click();
  await page.getByRole('button', { name: 'Read one.txt' }).click();
  await page.locator('#text mark.coded', { hasText: 'very old leader' }).first().click();
  assert.equal(await page.locator('#passage-memos textarea').first().inputValue(), 'Who is this?');

  // Two memos that become one: the one being typed takes in the saved one, so that saving it loses nothing.
  await inStore(async (s, id) => {
    const f = await s.getFile((await s.listFiles(id)).find(x => x.name === 'one.txt').id), k = (await s.listCodes(id))[0].id;
    for (const w of ['The', 'Korea']) { const at = f.text.indexOf(w); await s.addCodings(id, f.id, [k], { start: at, end: at + w.length }); await s.setPassageMemo(id, f.id, at, at + w.length, 'about ' + w); }
  });
  await page.locator('#back-project').click();
  await page.getByRole('button', { name: 'Read one.txt' }).click();
  await page.locator('#text mark.coded', { hasText: /^The$/ }).click();
  await page.locator('#passage-memos textarea').first().fill('about The, more');
  await page.locator('#back-project').click();
  await page.locator('#fix-open').click();
  await page.locator('#fw-find').fill('The Korea');
  await page.locator('#fw-now').fill('Yuhaaviatam');
  await page.locator('#fw-find-go').click();
  await page.locator('#fw-go').click();
  await see('#fw-msg', 'Changed 1 match');
  await page.locator('#fw-back').click();
  await page.getByRole('button', { name: 'Read one.txt' }).click();
  await page.locator('#text mark.coded', { hasText: 'Yuhaaviatam' }).first().click();
  assert.equal(await page.locator('#passage-memos textarea').first().inputValue(), 'about The, more\n\nabout Korea');
  await ctx.close();
  console.log('  T11b fix a word: check, matches, change, Undo, other window, many matches', label);
}
module.exports = e2eWords;
