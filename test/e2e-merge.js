// SPDX-License-Identifier: AGPL-3.0-only
// T26: merge two codes, run by e2e.js on file:// and http://. The first part uses the keyboard only.
const assert = require('assert');

// Which of the heading and the two answers are not wholly on the screen with nothing over them.
const hidden = (page, ids) => page.evaluate(ids => ids.filter(id => {
  const e = document.getElementById(id), r = e.getBoundingClientRect();
  return !(r.height && r.top >= 0 && r.bottom <= innerHeight && [r.top + 4, r.bottom - 4].every(y => e.contains(document.elementFromPoint(r.left + 8, y))));
}), ids);
const question = kind => ['ce-' + kind + '-h', 'ce-' + kind + '-yes', 'ce-' + kind + '-no'];

async function e2eMerge(browser, url, label, origin, external, isLocal) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  ctx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  const page = await ctx.newPage();
  page.on('pageerror', e => { throw e; });
  page.setDefaultTimeout(10000);
  const press = k => page.keyboard.press(k), at = sel => page.evaluate(s => document.activeElement.matches(s), sel);
  const tab = async sel => { for (let i = 0; i < 160; i++) { if (await at(sel)) return; await press('Tab'); } throw new Error('the keyboard does not reach ' + sel); };
  const arrive = sel => page.waitForFunction(s => document.activeElement.matches(s), sel);
  const said = words => page.locator('#coding-msg', { hasText: words }).waitFor();
  const stored = () => page.evaluate(async () => {
    const s = MarginStore.createStore(MarginStore.idbBackend()), p = (await s.list())[0].id, by = (a, b) => a.id < b.id ? -1 : 1;
    const files = await s.listFiles(p), memos = [];
    for (const f of files) memos.push(...await s.listPassageMemos(f.id));
    return { codes: (await s.listCodes(p)).sort(by), codings: (await s.listCodings(p)).sort(by), memos };
  });
  const book = () => page.locator('#code-list button.name').allTextContents();

  await page.goto(url);
  await tab('#new-name'); await page.keyboard.type('Merge'); await press('Enter');
  await page.getByText('Project "Merge" created and saved.').waitFor();
  await page.evaluate(async () => {
    const s = MarginStore.createStore(MarginStore.idbBackend()), p = (await s.list())[0].id, text = 'The bus is late. We walk home together. It is quiet.';
    const f = (await s.addFile(p, { name: 'anna.txt', text, words: 11, bytes: text.length })).file;
    const make = async n => (await s.createCode(p, n)).code.id;
    const bus = await make('Bus'), travel = await make('Travel'), kid = await make('Late');
    await s.updateCode(bus, { description: 'About the bus', memo: 'Watch for waiting.' });
    await s.updateCode(travel, { description: 'Going places' });
    await s.updateCode(kid, { parentId: bus });
    await s.addCodings(p, f.id, [bus, travel], { start: 0, end: 16 });
    await s.addCodings(p, f.id, [bus], { start: 17, end: 39 });
    await s.setPassageMemo(p, f.id, 0, 16, 'On the passage.');
  });
  await tab('[id^=open-btn-]'); await press('Enter');
  await arrive('#project-h');   // the app moves focus here once the project is drawn; tabbing before that races it
  await tab('[aria-label="Read anna.txt"]'); await press('Enter');
  await arrive('#reader-h');
  await page.locator('#text mark.coded').first().waitFor();
  const before = await stored();

  await tab('[aria-label="Edit details of Bus"]'); await press('Enter');
  await arrive('#code-edit-h');
  await tab('#ce-merge'); await press('Enter');
  await arrive('#ce-merge-into');
  await tab('#ce-merge-next'); await press('Enter');
  await page.locator('#ce-merge-into-err', { hasText: 'Please choose the code to keep.' }).waitFor();
  await arrive('#ce-merge-into');
  await press('Escape');
  await said('Nothing was merged.');
  await arrive('#ce-merge');

  const pickTravel = async () => {
    await press('Enter'); await arrive('#ce-merge-into');
    await page.keyboard.type('Tr');
    assert.equal(await page.locator('#ce-merge-into').evaluate(e => e.options[e.selectedIndex].text), 'Travel');
    await tab('#ce-merge-next'); await press('Enter');
  };
  await pickTravel();
  await arrive('#ce-merge-no');
  assert.equal(await page.locator('#ce-merge-h').textContent(), 'Merge "Bus" into "Travel"?');
  const lines = ['2 passages will move.', '1 passage had both codes. It counts once.', '"Bus" will be removed.', 'Its description and memo move too.', '1 code under it moves too.', 'You can Undo right after.'];
  assert.deepEqual(await page.locator('#ce-merge-text p').allTextContents(), lines);
  // on a phone the heading and both buttons are on the screen together, with nothing over them
  await page.setViewportSize({ width: 390, height: 700 });
  await press('Escape'); await arrive('#ce-merge'); await press('Enter'); await arrive('#ce-merge-into');
  await tab('#ce-merge-next'); await press('Enter'); await arrive('#ce-merge-no');
  assert.deepEqual(await hidden(page, question('merge')), [], 'hidden or covered');
  await page.setViewportSize({ width: 1280, height: 800 });
  await press('Enter');
  await said('Nothing was merged.');
  await arrive('#ce-merge');
  assert.deepEqual(await stored(), before);

  // a memo typed and not saved stops the merge, and stays
  await tab('#ce-memo-text'); await page.keyboard.type(' More');
  await tab('#ce-merge');
  await pickTravel();
  await page.locator('#ce-merge-into-err', { hasText: 'The memo on "Bus" has text that is not saved. Save it first.' }).waitFor();
  assert.equal(await page.locator('#ce-memo-text').inputValue(), 'Watch for waiting. More');
  assert.deepEqual(await stored(), before);
  await tab('#ce-memo-text'); await press('End');
  for (let i = 0; i < 5; i++) await press('Backspace');
  await tab('#ce-merge-cancel'); await press('Enter');
  await arrive('#ce-merge');

  // merge, then Undo
  await pickTravel();
  await arrive('#ce-merge-no');
  await press('Shift+Tab'); await arrive('#ce-merge-yes'); await press('Enter');
  await said('Merged "Bus" into "Travel". "Travel" now has 2 passages. You can choose Undo to have both codes again.');
  await arrive('#coding-undo-btn');
  assert.equal(await page.locator('#code-edit-panel').isVisible(), false);
  assert.deepEqual(await book(), ['Travel', 'Late']);
  await page.locator('li[data-code-id] .count', { hasText: '2 passages' }).first().waitFor();
  assert.equal(await page.locator('#coding-descs', { hasText: 'Bus' }).count(), 0);
  const merged = await stored(), travel = merged.codes.find(c => c.name === 'Travel');
  assert.equal(merged.codings.length, 2);
  assert.ok(merged.codings.every(c => c.codeId === travel.id));
  assert.deepEqual([travel.description, travel.memo], ['Going places\nAbout the bus', 'Watch for waiting.']);
  assert.deepEqual(merged.memos, before.memos);

  await press('Enter');
  await said('Undone. The code "Bus" is back.');
  await arrive('[aria-label="See passages coded with Bus"]');
  assert.deepEqual(await stored(), before);
  assert.deepEqual(await book(), ['Bus', 'Late', 'Travel']);

  // the kept code's panel is open at Undo: it shows what is stored again, and keeps what is being typed
  const merge = async () => {
    await page.getByRole('button', { name: 'Edit details of Bus', exact: true }).click();
    await page.locator('#ce-merge').click();
    await page.locator('#ce-merge-into').selectOption({ label: 'Travel' });
    await page.locator('#ce-merge-next').click();
    await page.locator('#ce-merge-yes').click();
    await said('Merged "Bus" into "Travel".');
  };
  await merge();
  await page.getByRole('button', { name: 'Edit details of Travel', exact: true }).click();
  await page.locator('#ce-ex').fill('Typed and not saved');
  await page.locator('#coding-undo-btn').click();
  await said('Undone. The code "Bus" is back.');
  assert.equal(await page.locator('#ce-desc').inputValue(), 'Going places');
  assert.equal(await page.locator('#ce-memo-text').inputValue(), '');
  assert.equal(await page.locator('#ce-ex').inputValue(), 'Typed and not saved');
  await page.locator('#ce-ex').fill('');
  await page.locator('#ce-close').click();

  // another tab edits the kept code before Undo: the edit stays, and it is said
  await merge();
  const other = await ctx.newPage(); await other.goto(url);
  await other.evaluate(async () => { const s = MarginStore.createStore(MarginStore.idbBackend()), p = (await s.list())[0].id;
    await s.updateCode((await s.listCodes(p)).find(c => c.name === 'Travel').id, { description: 'Written in the other tab' }); });
  await page.locator('#coding-undo-btn').click();
  await said('Undone. The code "Bus" is back. The description of "Travel" changed since, so it stays as it is.');
  assert.equal((await stored()).codes.find(c => c.name === 'Travel').description, 'Written in the other tab');

  const full0 = await stored();
  // one tab: remove the transcript, merge a code that was on it, then undo the removal: its passages are on the kept code, once
  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.getByRole('button', { name: 'Remove anna.txt' }).click();
  await page.locator('#remove-yes').click();
  await page.locator('#undo button').waitFor();
  await page.locator('#nav-codes').click();
  await page.getByRole('button', { name: 'Edit details of Bus', exact: true }).click();
  await page.locator('#ce-merge').click();
  await page.locator('#ce-merge-into').selectOption({ label: 'Travel' });
  await page.locator('#ce-merge-next').click();
  await page.locator('#ce-merge-yes').click();
  await said('Merged "Bus" into "Travel".');
  await page.goBack();
  await page.locator('#undo button').waitFor();
  const without0 = await stored();
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (x) {
      if (this.name !== 'settings') return original.call(this, x);
      IDBObjectStore.prototype.put = original; this.transaction.abort(); return undefined;
    };
  });   // the last write of putting the transcript back
  await page.locator('#undo button').click();
  await page.locator('#files-msg.error').waitFor();
  assert.deepEqual(await stored(), without0, 'putting it back fails as a whole');
  await page.locator('#undo button').click();
  await page.getByRole('button', { name: 'Read anna.txt' }).waitFor();
  const back = await stored();
  assert.deepEqual(back.codings.map(c => [back.codes.find(k => k.id === c.codeId).name, c.text]).sort(), [['Travel', 'The bus is late.'], ['Travel', 'We walk home together.']]);
  assert.equal(await page.getByText('could not come back').count(), 0);
  // start again with both codes, as before
  await other.evaluate(async was => {
    const b = MarginStore.idbBackend(), s = MarginStore.createStore(b), p = (await s.list())[0].id;
    for (const c of was.codes) await b.mutate('code', c.id, () => ({ record: c })).then(r => r && r.missing && b.putCodeIfNameFree(c));
    await b.deleteCodings((await s.listCodings(p)).map(c => c.id));
    await b.putCodings(was.codings);
    for (const c of was.codes) await s.deleteSetting('merged:' + p + ':' + c.id);   // the merge that was never undone left its note
  }, full0);
  assert.deepEqual(await stored(), full0);
  await page.getByRole('button', { name: 'Read anna.txt' }).click();
  await page.locator('#text mark.coded').first().waitFor();

  // a write that fails part way changes nothing, for the merge and for its Undo, and both can be tried again
  const failLast = (method, store, nth) => page.evaluate(([method, store, nth]) => {
    const original = IDBObjectStore.prototype[method];
    let n = 0;
    IDBObjectStore.prototype[method] = function (x) {
      if (this.name === store && ++n === nth) { IDBObjectStore.prototype[method] = original; this.transaction.abort(); return undefined; }
      return original.call(this, x);
    };
  }, [method, store, nth]);
  const note = () => page.evaluate(async () => {
    const s = MarginStore.createStore(MarginStore.idbBackend()), p = (await s.list())[0].id, c = (await s.listCodes(p)).find(x => x.name === 'Bus');
    return c ? !!(await s.getSetting('merged:' + p + ':' + c.id)) : null;
  });
  await page.getByRole('button', { name: 'Edit details of Bus', exact: true }).click();
  await page.locator('#ce-merge').click();
  await page.locator('#ce-merge-into').selectOption({ label: 'Travel' });
  await page.locator('#ce-merge-next').click();
  await failLast('put', 'settings', 1);   // the last write of the merge
  await page.locator('#ce-merge-yes').click();
  await said('Problem: ');
  assert.deepEqual(await stored(), full0, 'a merge that fails leaves everything');
  assert.equal(await note(), false, 'and leaves no note of it');
  await page.locator('#ce-merge-yes').click();
  await said('Merged "Bus" into "Travel".');
  const without = await stored();
  await failLast('delete', 'settings', 1);   // the last write of Undo
  await page.locator('#coding-undo-btn').click();
  await said('Problem: ');
  assert.deepEqual(await stored(), without, 'an Undo that fails puts nothing half back');
  await page.locator('#coding-undo-btn').click();
  await said('Undone. The code "Bus" is back.');
  assert.deepEqual(await stored(), full0);

  // on a phone the focus lands on an Undo that can be seen, not one under the bar for coding
  await page.setViewportSize({ width: 390, height: 700 });
  if (!await page.locator('#codebook').evaluate(e => e.open)) await page.locator('#codebook-sum').click();
  await merge();
  await page.waitForFunction(() => /undo/.test(document.activeElement.id));
  assert.deepEqual(await hidden(page, ['coding-undo-btn']), []);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'coding-undo-btn');
  await page.locator('#coding-undo-btn').click();
  await said('Undone. The code "Bus" is back.');
  await page.setViewportSize({ width: 1280, height: 800 });

  // too long: said before anything changes
  await other.evaluate(async () => { const s = MarginStore.createStore(MarginStore.idbBackend()), p = (await s.list())[0].id;
    await s.updateCode((await s.listCodes(p)).find(c => c.name === 'Travel').id, { description: 'x'.repeat(1995) }); });
  const full = await stored();
  await page.getByRole('button', { name: 'Edit details of Bus', exact: true }).click();
  await page.locator('#ce-merge').click();
  await page.locator('#ce-merge-into').selectOption({ label: 'Travel' });
  await page.locator('#ce-merge-next').click();
  await page.locator('#ce-merge-into-err', { hasText: 'Nothing was merged. Together, the description would be over 2,000 characters. Shorten the description of "Bus" or "Travel".' }).waitFor();
  assert.deepEqual(await stored(), full);
  await ctx.close();

  // with one code there is nothing to merge into
  const one = await browser.newContext(), p1 = await one.newPage();
  await p1.goto(url);
  await p1.locator('#new-name').fill('One'); await p1.keyboard.press('Enter');
  await p1.getByRole('button', { name: 'Open project One' }).click();
  await p1.locator('#nav-codes').click();
  await p1.locator('#code-name').fill('Alone'); await p1.keyboard.press('Enter');
  await p1.getByRole('button', { name: 'Edit details of Alone' }).click();
  await p1.locator('#ce-merge-none', { hasText: 'To merge codes, add another code first.' }).waitFor();
  assert.equal(await p1.locator('#ce-merge').isVisible(), false);
  // the longest questions there are, with the long code names of the practice project: the heading and both answers show together
  await p1.evaluate(async () => {
    const s = MarginStore.createStore(MarginStore.idbBackend()), p = (await s.list())[0].id, text = 'The bus is late. We walk home together.';
    const f = (await s.addFile(p, { name: 'anna.txt', text, words: 8, bytes: text.length })).file;
    const r = (await s.addFile(p, { name: 'tape.wav', kind: 'audio', mime: 'audio/wav', blob: new Blob(['x']), duration: 60, words: 0, bytes: 1 })).file;
    const from = (await s.listCodes(p))[0].id, into = (await s.createCode(p, 'Left out of decisions')).code.id, kid = (await s.createCode(p, 'Not sure I belong')).code.id;
    await s.updateCode(from, { name: 'Help between neighbors', description: 'd', example: 'e', memo: 'm' });
    await s.updateCode(into, { parentId: from });
    await s.updateCode(kid, { parentId: from });
    await s.addCodings(p, f.id, [from, into], { start: 0, end: 16 });
    await s.addCodings(p, r.id, [from], { start: 1, end: 5 });
  });
  for (const [width, height] of [[390, 667], [390, 700], [1280, 600]]) {
    const at = width + 'x' + height;
    await p1.setViewportSize({ width, height });
    await p1.goto(url);
    await p1.getByRole('button', { name: 'Open project One' }).click();
    await p1.getByRole('button', { name: 'Read anna.txt' }).click();
    await p1.locator('#text mark.coded').first().waitFor();
    if (!await p1.locator('#codebook').evaluate(e => e.open)) await p1.locator('#codebook-sum').click();
    await p1.getByRole('button', { name: 'Edit details of Help between neighbors' }).click();
    await p1.locator('#ce-merge').click();
    await p1.locator('#ce-merge-into').selectOption({ label: 'Left out of decisions' });
    await p1.locator('#ce-merge-next').click();
    await p1.waitForFunction(() => document.activeElement.id === 'ce-merge-no');
    assert.deepEqual(await p1.locator('#ce-merge-text p').allTextContents(), ['1 passage and 1 stretch of time will move.', '1 passage had both codes. It counts once.',
      '"Help between neighbors" will be removed.', 'Its description, example and memo move too.', '1 code under it moves too.', '"Left out of decisions" moves up.', 'You can Undo right after.']);
    if (process.env.SHOT) await p1.screenshot({ path: process.env.SHOT + at + '-merge.png' });
    assert.deepEqual(await hidden(p1, question('merge')), [], 'merge at ' + at);
    await p1.locator('#ce-merge-no').click();
    await p1.locator('#ce-del').click();
    await p1.waitForFunction(() => document.activeElement.id === 'ce-del-no');
    if (process.env.SHOT) await p1.screenshot({ path: process.env.SHOT + at + '-del.png' });
    assert.deepEqual(await hidden(p1, question('del')), [], 'delete at ' + at);
    await p1.locator('#ce-del-no').click();
  }
  await one.close();
  console.log('  T26 merge two codes: pick, ask, merge, Undo, another tab', label);
}
module.exports = e2eMerge;
