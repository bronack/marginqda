// SPDX-License-Identifier: AGPL-3.0-only
// T17: the keyboard and names for voice control, run by e2e.js on file:// and http://. Nothing here uses the mouse.
const assert = require('assert');

async function e2eKeys(browser, url, label, origin, external, isLocal) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  ctx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  const page = await ctx.newPage();
  page.on('pageerror', e => { throw e; });
  page.setDefaultTimeout(10000);
  const press = k => page.keyboard.press(k), at = sel => page.evaluate(s => document.activeElement.matches(s), sel);
  const tab = async sel => { for (let i = 0; i < 120; i++) { if (await at(sel)) return; await press('Tab'); } throw new Error('the keyboard does not reach ' + sel); };
  // A person who speaks to the computer says the words they see, so the name of a button has to have them.
  const names = async where => { const odd = await page.evaluate(() => [...document.querySelectorAll('button[aria-label]')].filter(b => b.getClientRects().length)
    .filter(b => /[a-z]/i.test(b.textContent) && !b.getAttribute('aria-label').toLowerCase().includes(b.textContent.replace(/\(\d+\)/, '').trim().toLowerCase())).map(b => b.textContent + ' / ' + b.getAttribute('aria-label'))); assert.deepEqual(odd, [], where + ': ' + odd.join(' | ')); };

  await page.goto(url);
  await tab('#new-name'); await page.keyboard.type('Keys'); await press('Enter');
  await page.getByText('Project "Keys" created and saved.').waitFor();
  await names('the projects');
  const id = await page.evaluate(async () => {
    const s = MarginStore.createStore(MarginStore.idbBackend()), p = (await s.list())[0].id, text = 'The bus is late. We walk home together. It is quiet.';
    const f = (await s.addFile(p, { name: 'anna.txt', text, words: 11, bytes: text.length })).file, k = (await s.createCode(p, 'Bus')).code.id;
    await s.addCodings(p, f.id, [k], { start: 0, end: 16 });
    await s.addCodings(p, f.id, [(await s.createCode(p, 'Home')).code.id], { start: 17, end: 39 });
    await s.addCodings(p, f.id, [(await s.createCode(p, 'Both')).code.id], { start: 0, end: 38 });
    return p;
  });
  await tab('[id^=open-btn-]'); await press('Enter');
  await page.getByRole('button', { name: 'Read anna.txt' }).waitFor();
  await names('the project');

  // After a download that takes a while, the person is still at the same button.
  await page.evaluate(() => {
    const slow = ms => new Promise(r => setTimeout(r, ms)), file = window.MarginProjectFile, encode = file.encodeAsync;
    file.encodeAsync = async function () { await slow(250); return encode.apply(this, arguments); };
  });
  await tab('#nav-export'); await press('Enter');
  await page.waitForFunction(() => document.activeElement.id === 'export-h');
  await tab('#save-project');
  const d = page.waitForEvent('download'); await press('Enter'); await d;
  await page.locator('#save-msg', { hasText: 'Download started' }).waitFor();
  await page.waitForFunction(() => !document.getElementById('save-project').disabled);
  assert.ok(await at('#save-project'), 'after saving, the focus is at ' + await page.evaluate(() => document.activeElement.outerHTML.slice(0, 80)));

  // In a memo on a passage, Up and Down move between the lines. They do not close the box.
  await tab('#nav-files'); await press('Enter');
  await page.waitForFunction(() => document.activeElement.id === 'project-h');
  await tab('[aria-label="Read anna.txt"]'); await press('Enter');
  await page.waitForFunction(() => document.activeElement.id === 'reader-h');   // the transcript is drawn
  await tab('mark.coded');
  await page.getByRole('button', { name: 'The bus is late.', description: /Coded with Bus\./ }).waitFor();   // what a screen reader says
  assert.deepEqual(await page.locator('mark.coded').evaluateAll(l => l.map(m => [m.textContent, m.tabIndex])), [['The bus is late.', 0], [' ', -1], ['We walk home together', 0], ['.', -1]], 'no stop at the space between two passages');
  await press('Enter');
  await page.locator('#passage-panel').waitFor({ state: 'visible' });
  await names('a passage');
  await tab('#passage-memos summary'); await press('Enter');
  await tab('#passage-memos textarea');
  await page.keyboard.type('One'); await press('Enter'); await page.keyboard.type('Two');
  await press('ArrowUp'); await press('ArrowDown'); await press('ArrowDown');
  assert.ok(await at('#passage-memos textarea'), 'still in the memo');
  await page.keyboard.type('!');
  assert.equal(await page.locator('#passage-memos textarea').first().inputValue(), 'One\nTwo!');
  await tab('#passage-memos button'); await press('Enter');
  await page.locator('#coding-msg', { hasText: 'saved' }).waitFor();
  // Outside the memo, Down still goes on to the next sentence.
  await tab('#passage-close'); await press('ArrowDown');
  assert.ok(await at('#text'));
  await page.locator('#text .picked', { hasText: 'It is quiet.' }).waitFor();   // after the longer of the two passages it showed
  // A code name that is taken: the person is still in the box, so the problem has to be said by itself.
  if (!await page.locator('#codebook').evaluate(e => e.open)) await page.locator('#codebook-sum').press('Enter');
  await page.locator('#code-name').focus(); await page.keyboard.type('Bus'); await press('Enter');
  await page.locator('#code-name-err[role="alert"]', { hasText: 'Problem: ' }).waitFor();
  assert.ok(await at('#code-name'));
  // The leftover full stop can still be clicked. After closing, the focus is at its own passage.
  await page.locator('mark.coded:not([tabindex])', { hasText: '.' }).click(); await page.locator('#passage-panel').waitFor({ state: 'visible' });
  await press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'We walk home together');
  assert.ok(id);
  await ctx.close();
  console.log('  T17 keyboard: names, focus after a download, arrows in a memo', label);
}
module.exports = e2eKeys;
