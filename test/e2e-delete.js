// SPDX-License-Identifier: AGPL-3.0-only
// T25: delete a code, run by e2e.js on file:// and http://. The first part uses the keyboard only.
const assert = require('assert');

async function e2eDelete(browser, url, label, origin, external, isLocal) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  ctx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  const page = await ctx.newPage();
  page.on('pageerror', e => { throw e; });
  page.setDefaultTimeout(10000);
  const press = k => page.keyboard.press(k), at = sel => page.evaluate(s => document.activeElement.matches(s), sel);
  const tab = async sel => { for (let i = 0; i < 160; i++) { if (await at(sel)) return; await press('Tab'); } throw new Error('the keyboard does not reach ' + sel); };
  const arrive = sel => page.waitForFunction(s => document.activeElement.matches(s), sel);
  const said = words => page.locator('#coding-msg', { hasText: words }).waitFor();
  // Everything that is stored for the codes, to compare before and after.
  const stored = () => page.evaluate(async () => {
    const s = MarginStore.createStore(MarginStore.idbBackend()), p = (await s.list())[0].id, by = (a, b) => a.id < b.id ? -1 : 1;
    const files = await s.listFiles(p), memos = [], texts = [];
    for (const f of files) { memos.push(...await s.listPassageMemos(f.id)); texts.push((await s.getFile(f.id)).text || ''); }
    return { codes: (await s.listCodes(p)).sort(by), codings: (await s.listCodings(p)).sort(by), memos, texts };
  });
  const marks = () => page.locator('#text mark.coded').allTextContents();
  const book = () => page.locator('#code-list button.name').allTextContents();

  await page.goto(url);
  await tab('#new-name'); await page.keyboard.type('Delete'); await press('Enter');
  await page.getByText('Project "Delete" created and saved.').waitFor();
  await page.evaluate(async () => {
    const s = MarginStore.createStore(MarginStore.idbBackend()), p = (await s.list())[0].id, text = 'The bus is late. We walk home together. It is quiet.';
    const f = (await s.addFile(p, { name: 'anna.txt', text, words: 11, bytes: text.length })).file;
    const r = (await s.addFile(p, { name: 'tape.wav', kind: 'audio', mime: 'audio/wav', blob: new Blob(['x']), duration: 60, words: 0, bytes: 1 })).file;
    const make = async n => (await s.createCode(p, n)).code.id;
    const top = await make('Travel'), bus = await make('Bus'), kid = await make('Late');
    await s.updateCode(bus, { parentId: top, description: 'About the bus', example: 'The bus is late.', memo: 'Watch for waiting.' });
    await s.updateCode(kid, { parentId: bus });
    await s.addCodings(p, f.id, [bus], { start: 0, end: 16 });
    await s.addCodings(p, f.id, [bus, top], { start: 17, end: 39 });
    await s.addCodings(p, r.id, [bus], { start: 1, end: 5 });
    await s.setPassageMemo(p, f.id, 0, 16, 'On the passage.');
  });
  await tab('[id^=open-btn-]'); await press('Enter');
  await tab('[aria-label="Read anna.txt"]'); await press('Enter');
  await arrive('#reader-h');
  await page.locator('#text mark.coded').first().waitFor();
  const before = await stored(), marksBefore = await marks();

  // ask, and keep it: with the button and with Escape
  await tab('[aria-label="Edit details of Bus"]'); await press('Enter');
  await arrive('#code-edit-h');
  await tab('#ce-del'); await press('Enter');
  await arrive('#ce-del-no');
  assert.equal(await page.locator('#ce-del-h').textContent(), 'Delete the code "Bus"?');
  assert.deepEqual(await page.locator('#ce-del-text p').allTextContents(), ['2 passages and 1 stretch of time will lose this code.', 'The words, recording and passage memos stay.',
    '1 code under it will move up.', 'Its description, example and memo will be deleted.', 'You can Undo right after.']);
  await press('Enter');
  await said('Kept "Bus". Nothing was deleted.');
  await arrive('#ce-del');
  await press('Enter'); await arrive('#ce-del-no'); await press('Escape');
  await arrive('#ce-del');
  assert.ok(await page.locator('#code-edit-panel').isVisible(), 'Escape answers No and leaves the panel open');
  assert.deepEqual(await stored(), before);

  // delete, with a memo typed and not saved
  await tab('#ce-memo-text'); await page.keyboard.type(' More');
  await tab('#ce-del'); await press('Enter');
  await arrive('#ce-del-no');
  await page.locator('#ce-del-text p', { hasText: 'Unsaved memo text will be lost.' }).waitFor();
  await press('Shift+Tab'); await arrive('#ce-del-yes'); await press('Enter');
  await said('Deleted the code "Bus". 2 passages and 1 stretch of time no longer have it. You can choose Undo to put it back.');
  await arrive('#coding-undo-btn');
  assert.equal(await page.locator('#code-edit-panel').isVisible(), false);
  assert.deepEqual(await book(), ['Travel', 'Late']);
  assert.deepEqual(await marks(), ['The bus is late.', 'We walk home together.'], 'the memo keeps its mark, the other code stays');
  assert.equal(await page.locator('#coding-descs', { hasText: 'Bus' }).count(), 0);
  const gone = await stored();
  assert.equal(gone.codings.length, 1);
  assert.deepEqual([gone.memos, gone.texts], [before.memos, before.texts]);
  assert.equal(gone.codes.find(c => c.name === 'Late').parentId, gone.codes.find(c => c.name === 'Travel').id);

  await press('Enter');
  await said('Undone. The code "Bus" is back.');
  await arrive('[aria-label="See passages coded with Bus"]');
  assert.deepEqual(await stored(), before);
  assert.deepEqual(await marks(), marksBefore);
  assert.deepEqual(await book(), ['Travel', 'Bus', 'Late']);
  await page.locator('li[data-code-id] .count', { hasText: '3 passages' }).waitFor();
  await tab('[aria-label="Edit details of Bus"]'); await press('Enter');
  assert.equal(await page.locator('#ce-memo-text').inputValue(), 'Watch for waiting.', 'the unsaved text does not come back');
  assert.equal(await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }), false);
  await press('Escape');

  // another tab takes the name before Undo; the passages panel follows
  const del = async name => {
    await page.getByRole('button', { name: 'Edit details of ' + name, exact: true }).click();
    await page.locator('#ce-del').click();
    await page.locator('#ce-del-yes').click();
    await said('Deleted the code "' + name + '".');
  };
  await del('Bus');
  const other = await ctx.newPage(); await other.goto(url);
  await other.evaluate(async () => { const s = MarginStore.createStore(MarginStore.idbBackend()); await s.createCode((await s.list())[0].id, 'bus'); });
  await page.getByRole('button', { name: 'See passages coded with Travel' }).click();
  await page.locator('#coding-undo-btn').click();
  await said('Undone. The code "Bus (2)" is back. Another code is now called "Bus", so this one has a new name.');
  await page.locator('#code-passages-list li').first().waitFor();
  assert.deepEqual(await book(), ['bus', 'Travel', 'Bus (2)', 'Late']);
  assert.equal((await stored()).codings.length, 4);

  // the question is asked again when another tab changed the numbers
  await page.getByRole('button', { name: 'Edit details of Travel' }).click();
  await page.locator('#ce-del').click();
  await page.locator('#ce-del-text', { hasText: '1 passage will lose this code.' }).waitFor();
  await other.evaluate(async () => { const s = MarginStore.createStore(MarginStore.idbBackend()), p = (await s.list())[0].id, f = (await s.listFiles(p)).find(x => x.name === 'anna.txt');
    await s.addCodings(p, f.id, [(await s.listCodes(p)).find(c => c.name === 'Travel').id], { start: 40, end: 52 }); });
  await page.locator('#ce-del-yes').click();
  await said('This code changed since you were asked, so nothing was deleted.');
  await page.locator('#ce-del-text', { hasText: '2 passages will lose this code.' }).waitFor();
  assert.equal((await stored()).codings.length, 5);
  await page.locator('#ce-del-no').click();

  // another tab fixes a word inside a coded passage before Undo; unsaved details are warned about
  await page.getByRole('button', { name: 'Edit details of Travel' }).click();
  await page.locator('#ce-desc').fill('Typed and not saved');
  await page.locator('#ce-del').click();
  await page.locator('#ce-del-text p', { hasText: 'Unsaved description text will be lost.' }).waitFor();
  await page.locator('#ce-del-yes').click();
  await said('Deleted the code "Travel".');
  await other.evaluate(async () => {
    const s = MarginStore.createStore(MarginStore.idbBackend()), p = (await s.list())[0].id, f = (await s.listFiles(p)).find(x => x.name === 'anna.txt');
    const text = (await s.getFile(f.id)).text, start = text.indexOf('walk');
    const r = await s.fixWords(p, [{ fileId: f.id, length: text.length, edits: [{ start, end: start + 4, was: 'walk', now: 'stroll' }] }]);
    if (r.error) throw new Error(r.error);
    new BroadcastChannel('margin-qda').postMessage({ changed: f.id });
  });
  await page.locator('#text p', { hasText: 'We stroll home together.' }).waitFor();
  await page.locator('#coding-undo-btn').click();
  await said('Undone. The code "Travel" is back.');
  assert.deepEqual((await stored()).codings.map(c => c.text).filter(t => t.includes('home')), ['We stroll home together.', 'We stroll home together.']);
  await page.locator('#text mark', { hasText: 'We stroll home together.' }).first().waitFor();
  assert.ok(!(await page.locator('#coding-msg').textContent()).includes('could not'));

  // a write that fails part way changes nothing, for the delete and for Undo, and both can be tried again
  const failLast = (method, store, nth) => page.evaluate(([method, store, nth]) => {
    const original = IDBObjectStore.prototype[method];
    let n = 0;
    IDBObjectStore.prototype[method] = function (x) {
      if (this.name === store && ++n === nth) { IDBObjectStore.prototype[method] = original; this.transaction.abort(); return undefined; }
      return original.call(this, x);
    };
  }, [method, store, nth]);
  const whole = await stored(), shown = await marks();
  await page.getByRole('button', { name: 'Edit details of Travel' }).click();
  await page.locator('#ce-del').click();
  await failLast('delete', 'codes', 1);   // the last write of the delete
  await page.locator('#ce-del-yes').click();
  await said('Problem: ');
  assert.deepEqual(await stored(), whole, 'a delete that fails leaves everything');
  assert.deepEqual(await marks(), shown);
  await page.locator('#ce-del-yes').click();
  await said('Deleted the code "Travel".');
  const without = await stored();
  await failLast('put', 'codings', whole.codings.length - without.codings.length);   // the last write of Undo
  await page.locator('#coding-undo-btn').click();
  await said('Problem: ');
  assert.deepEqual(await stored(), without, 'an Undo that fails puts nothing half back');
  await page.locator('#coding-undo-btn').click();
  await said('Undone. The code "Travel" is back.');
  assert.deepEqual(await stored(), whole);

  // on a narrow screen the heading and both answers show together, at the longest
  await page.setViewportSize({ width: 390, height: 700 });
  if (!await page.locator('#codebook').evaluate(e => e.open)) await page.locator('#codebook-sum').click();
  await page.getByRole('button', { name: 'Edit details of Bus (2)' }).click();
  await page.locator('#ce-desc').fill('Not saved'); await page.locator('#ce-ex').fill('Not saved'); await page.locator('#ce-memo-text').fill('Not saved');
  await page.locator('#ce-del').click();
  await arrive('#ce-del-no');
  assert.deepEqual(await page.evaluate(() => ['ce-del-h', 'ce-del-yes', 'ce-del-no'].filter(id => {
    const e = document.getElementById(id), r = e.getBoundingClientRect();
    return !(r.top >= 0 && r.bottom <= innerHeight && e.contains(document.elementFromPoint(r.left + 5, r.top + 5)));
  })), [], 'hidden or covered');
  await page.locator('#ce-del-no').click();
  await page.locator('#ce-desc').fill(''); await page.locator('#ce-ex').fill(''); await page.locator('#ce-memo-text').fill('Watch for waiting.');
  await page.locator('#ce-close').click();
  await page.setViewportSize({ width: 1280, height: 800 });

  // on the codebook alone, with no transcript open
  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.locator('#nav-codes').click();
  await page.locator('#reader-h', { hasText: 'Codes' }).waitFor();
  const full = await stored();
  await del('Travel');
  assert.deepEqual(await book(), ['bus', 'Bus (2)', 'Late']);
  await page.locator('#coding-undo-btn').click();
  await said('Undone. The code "Travel" is back.');
  assert.deepEqual(await stored(), full);

  // two transcripts, and two recordings, with the code at the same places: Undo brings back every coding
  await other.evaluate(async () => {
    const s = MarginStore.createStore(MarginStore.idbBackend()), p = (await s.list())[0].id, files = await s.listFiles(p);
    const k = (await s.listCodes(p)).find(c => c.name === 'Travel').id, anna = await s.getFile(files.find(x => x.name === 'anna.txt').id);
    const ben = (await s.addFile(p, { name: 'ben.txt', text: anna.text, words: anna.words, bytes: anna.bytes })).file;
    for (const c of (await s.listFileCodings(anna.id)).filter(c => c.codeId === k)) await s.addCodings(p, ben.id, [k], { start: c.start, end: c.end });
    for (const name of ['one.wav', 'two.wav']) {
      const r = (await s.addFile(p, { name, kind: 'audio', mime: 'audio/wav', blob: new Blob(['x']), duration: 60, words: 0, bytes: 1 })).file;
      await s.addCodings(p, r.id, [k], { start: 1, end: 5 });
    }
  });
  const twice = await stored(), places = twice.codings.map(c => [c.codeId, c.start, c.end].join());
  assert.ok(places.length - new Set(places).size >= 3, 'the same places in two files');
  await del('Travel');
  await page.locator('#coding-undo-btn').click();
  await said('Undone. The code "Travel" is back.');
  assert.deepEqual(await stored(), twice);
  await ctx.close();
  console.log('  T25 delete a code: ask, delete, Undo, another tab', label);
}
module.exports = e2eDelete;
