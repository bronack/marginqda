// SPDX-License-Identifier: AGPL-3.0-only
// T19: the frame around the screens. The project panel, the menus and tools, the codebook without a transcript, the bar for coding, narrow windows.
const assert = require('assert'), path = require('path'), fs = require('fs');
const SHOTS = process.env.SHOTS;

module.exports = async function e2eLayout(browser, url, label, origin, external, isLocal) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }), page = await ctx.newPage();
  page.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  page.on('pageerror', e => { throw e; });
  page.setDefaultTimeout(10000);
  const see = (sel, words) => page.locator(sel, { hasText: words }).first().waitFor();
  const at = id => page.waitForFunction(x => document.activeElement.id === x, id).catch(async () => { throw new Error('the focus should be on ' + id + ', and is on ' + await page.evaluate(() => document.activeElement.outerHTML.slice(0, 120))); });
  const shown = sel => page.locator(sel).isVisible();
  const box = sel => page.locator(sel).evaluate(e => { const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; });
  const current = () => page.locator('#nav [aria-current]').evaluateAll(l => l.map(e => e.id));

  // ----- the start screen: logo, three ways to begin, no project panel -----
  await page.goto(url);
  assert.equal(await shown('#nav') || await shown('#bar') || await shown('#menu-btn'), false, 'nothing about a project before one is open');
  assert.deepEqual(await page.locator('.tiles h2').allTextContents(), ['New project', 'Open a project file', 'Practice project']);
  assert.ok((await box('header')).r <= (await box('#main')).l + 1, 'the blue panel is on the left');
  assert.ok(await page.evaluate(() => fetch === undefined || !!document.querySelector('link[rel=icon][href="icon.svg"]')));
  await page.locator('#sample-open').click();
  await see('#list .meta', '2 files, 4 codes.');
  const pid = await page.locator('#list li').first().getAttribute('data-id');

  // ----- the project: panel, counts, files beside what goes with them -----
  await page.locator('#open-btn-' + pid).click();
  await at('project-h');
  await see('#n-files', '2'); await see('#n-codes', '4');
  assert.deepEqual(await current(), ['nav-files']);
  assert.ok((await box('#left')).r <= (await box('#project .list')).l && (await box('#project .list')).r <= (await box('#project .detail')).l + 1, 'panel, list and detail, from left to right');
  assert.equal(await shown('.v-export'), false);

  // ----- every tool leads somewhere real, and the focus goes there -----
  const tools = { home: { 't-codes': 'reader-h', 't-memo': 'pmemo-h', 't-save': 'save-project-h' }, code: { 't-book': 'reader-h', 't-fix': 'fw-h' },
    explore: { 't-ask': 'qa-h', 't-themes': 'th-h', 't-log': 'ailog-h' }, export: { 't-project': 'save-project-h', 't-word': 'export-open-h', 't-data': 'export-data-h', 't-web': 'export-web-h' } };
  const all = await page.locator('.tool').evaluateAll(l => l.map(e => e.id));
  assert.deepEqual(all.sort(), Object.values(tools).flatMap(Object.keys).concat('t-files', 't-text', 't-media').sort(), 'no tool is left out of this test');
  for (const menu in tools) for (const id in tools[menu]) {
    await page.locator('#menus [data-menu=' + menu + ']').click();
    assert.deepEqual(await page.locator('.tools').evaluateAll(l => l.filter(e => !e.hidden).map(e => e.id)), ['m-' + menu]);
    await page.locator('#' + id).click();
    await at(tools[menu][id]);
    const b = await box('#' + tools[menu][id]), bar = await box('#bar'), foot = await box('#foot');
    assert.ok(b.t >= bar.b - 1 && b.b <= foot.t + 1, id + ': what it leads to is not behind a bar');
  }
  for (const [id, menu, words] of [['t-text', 'import', 'T19 added words.'], ['t-media', 'import', null], ['t-files', 'home', null]]) {   // these open the browser's own window for choosing a file, from another screen too
    await page.locator('#nav-export').click(); await at('export-h');
    await page.locator('#menus [data-menu=' + menu + ']').click();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#' + id).click()]);
    if (words) { await chooser.setFiles({ name: 'extra.txt', mimeType: 'text/plain', buffer: Buffer.from(words) }); await see('#files', 'extra.txt'); await see('#n-files', '3'); }
  }

  // A tool whose screen the person did not wait for does nothing later on.
  await page.locator('#nav-codes').click(); await at('reader-h');
  let opened = 0; page.on('filechooser', () => { opened++; });
  await page.evaluate(() => { document.getElementById('t-text').click(); document.getElementById('nav-codes').click(); document.getElementById('nav-memo').click(); });
  await at('pmemo-h');
  await page.locator('#nav-files').click(); await at('project-h');
  assert.equal(opened, 0, 'no window for choosing a file opens unasked');

  // ----- the project panel -----
  for (const [id, head] of [['nav-codes', 'reader-h'], ['nav-memo', 'pmemo-h'], ['ai-project-ask', 'qa-h'], ['ai-project-themes', 'th-h'], ['ai-project-log', 'ailog-h'], ['ai-project-open', 'ai-h'], ['nav-export', 'export-h'], ['nav-files', 'project-h']]) {
    await page.locator('#' + id).click();
    await at(head);
    assert.deepEqual(await current(), [id]);
  }

  // ----- the codebook opens without a transcript -----
  await page.locator('#nav-codes').click();
  await see('#codebook-sum', 'Codebook (4 codes)');
  assert.equal(await shown('#text') || await shown('#quick') || await shown('#pick-area') || await shown('#sg-area') || await shown('#mark-key'), false, 'nothing that needs a transcript');
  assert.ok(await shown('#book-none'));
  await page.locator('#code-name').fill('Weather'); await page.keyboard.press('Enter');
  await see('#n-codes', '5'); await see('#code-list', 'Weather');
  await page.locator('#coding-undo-btn').click();
  await see('#n-codes', '4');
  await at('code-name');
  await page.getByRole('button', { name: 'See passages tagged with Help between neighbors' }).click();
  await at('code-passages-h');
  assert.equal(await shown('#book-none'), false);
  assert.ok((await box('#codebook')).r <= (await box('#code-passages-panel')).l, 'the passages open beside the codes');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'layout-codes.png') });
  await page.keyboard.press('Escape');
  assert.ok(await page.evaluate(() => document.activeElement.textContent === 'Help between neighbors'));
  await page.getByRole('button', { name: 'Edit details of Feeling welcome' }).click();
  await at('code-edit-h');
  await page.locator('#ce-name').fill('Feeling at home'); await page.locator('#ce-save').click();
  await see('#code-list', 'Feeling at home');
  await page.locator('#ce-memo textarea').fill('Not saved yet.');
  await page.locator('#nav-files').click();
  await see('#status', 'Your memo on a code is not saved yet. It is kept for now.');
  await page.locator('#nav-codes').click();
  await page.getByRole('button', { name: 'Edit details of Feeling at home' }).click();
  assert.equal(await page.locator('#ce-memo textarea').inputValue(), 'Not saved yet.', 'the memo was really kept');
  await page.locator('#ce-memo textarea').fill(''); await page.keyboard.press('Escape');
  await page.reload();   // the address of the codebook works on its own
  await see('#code-list', 'Feeling at home');
  await page.getByRole('button', { name: 'See passages tagged with Help between neighbors' }).click();
  await page.locator('#code-passages-list button').first().click();
  await page.waitForFunction(() => document.activeElement.matches('mark.coded'));
  assert.deepEqual(await current(), ['nav-files']);

  // No name of a project, a transcript or a code is ever in the address or the title.
  const unnamed = async () => assert.ok(!/garden|interview|help|feeling|early|\.txt/i.test(decodeURIComponent(page.url()).split('#')[1] + ' ' + await page.title()), page.url() + ' ' + await page.title());
  await unnamed();

  // ----- the bar under the text: pick, name, done -----
  const pick = async n => { await page.evaluate(() => window.scrollTo(0, 0)); const b = await page.locator('#text p').nth(n).boundingBox(); await page.mouse.click(b.x + 5, b.y + 12, { clickCount: 3 }); await page.waitForFunction(() => /^Passage/.test(document.getElementById('pick-live').textContent)); };
  await page.evaluate(() => window.scrollTo(0, 0));
  const tagged = () => page.evaluate(async id => { const s = MarginStore.createStore(MarginStore.idbBackend()), k = {}; (await s.listCodes(id)).forEach(c => { k[c.id] = c.name; }); return (await s.listCodings(id)).map(c => k[c.codeId] + ': ' + c.text.slice(0, 20)); }, pid);
  const before = (await tagged()).length, inBook = () => page.evaluate(async id => (await MarginStore.createStore(MarginStore.idbBackend()).listCodes(id)).map(c => c.name), pid);
  const seen = async (sel, words) => { await see(sel, words); const b = await box(sel); assert.ok(b.t >= 0 && b.b <= page.viewportSize().height, words + ' can be seen without scrolling'); };
  await page.locator('#quick-name').fill('Early days'); await page.keyboard.press('Enter');
  await seen('#quick-name-err', 'Pick some words in the text first.');
  assert.equal(await page.locator('#quick-name').inputValue(), 'Early days', 'the name stays');
  assert.equal((await tagged()).length, before);
  await pick(0);
  await page.locator('#quick-name').fill('');
  assert.ok(await page.locator('#text .picked').count(), 'the picked words stay marked while the person types');
  await page.keyboard.press('Enter');
  await see('#quick-name-err', 'Type the name of a code.');
  // A save that fails keeps the name and says so, whichever part of it fails. No code is left behind.
  for (const part of ['createCode', 'addCodings']) {
    await page.evaluate(part => { const B = IDBObjectStore.prototype, put = window.__put || (window.__put = B.put), add = window.__add || (window.__add = B.add), store = part === 'createCode' ? 'codes' : 'codings';
      const stop = f => function () { const r = f.apply(this, arguments); if (this.name === store) this.transaction.abort(); return r; };
      B.put = stop(put); B.add = stop(add); }, part);
    await page.locator('#quick-name').fill('Early days'); await page.keyboard.press('Enter');
    await seen('#quick-name-err', 'could not save this');
    await at('quick-name');
    assert.equal(await page.locator('#quick-name').inputValue(), 'Early days', part);
    await page.evaluate(() => { IDBObjectStore.prototype.put = window.__put; IDBObjectStore.prototype.add = window.__add; });
    assert.equal((await inBook()).includes('Early days'), false, part + ': no code without its passage');
  }
  // Typing in the bar does not move the page.
  await page.evaluate(() => window.scrollTo(0, 200));
  const y = await page.evaluate(() => scrollY);
  await page.locator('#quick-name').click(); await page.keyboard.press('Meta+a'); await page.keyboard.type('Early days');
  assert.equal(await page.evaluate(() => scrollY), y, 'the page stays where it is');
  await page.keyboard.press('Enter');
  await seen('#foot-say', 'with Early days. This is a new code.');
  await see('#coding-msg', 'with Early days. This is a new code.');
  await at('quick-name');
  assert.equal(await page.locator('#quick-name').inputValue(), '');
  assert.equal(await shown('#tag-form'), false);
  assert.ok((await tagged()).includes('Early days: This interview is ma'));
  assert.ok((await page.locator('#quick-codes option').evaluateAll(l => l.map(o => o.value))).includes('Early days'));
  await see('#n-codes', '5');
  await page.locator('#quick-undo').click();   // a mistyped name leaves no code behind
  await seen('#foot-say', 'The tag and the new code "Early days" are removed.');
  assert.deepEqual([(await inBook()).includes('Early days'), (await tagged()).length, await shown('#quick-undo')], [false, before, false]);
  await see('#n-codes', '4');
  await pick(0);
  await page.locator('#quick-name').fill('help between NEIGHBORS'); await page.keyboard.press('Enter');   // a code that is there, not a second one
  await see('#foot-say', 'with Help between neighbors. You can');
  await page.evaluate(() => getSelection().selectAllChildren(document.querySelector('#text p')));   // a click on tagged words opens their codes
  await see('#pick-live', 'Already tagged: Help between neighbors');
  await page.locator('#quick-name').fill('Help between neighbors'); await page.keyboard.press('Enter');
  await see('#foot-say', 'already has Help between neighbors. Nothing was changed.');
  // The transcript is gone in another tab: nothing is tagged, and the new code is not left behind.
  await page.locator('#quick-name').fill('');
  await page.evaluate(() => getSelection().selectAllChildren(document.querySelectorAll('#text p')[1]));
  await see('#pick-live', 'Interviewer');
  await page.evaluate(() => { const B = IDBObjectStore.prototype; window.__get = B.get; B.get = function (k) { return window.__get.call(this, this.name === 'files' ? 'nothing' : k); }; });
  await page.locator('#quick-name').fill('Orphan'); await page.keyboard.press('Enter');
  await seen('#quick-name-err', 'Problem:');
  await page.evaluate(() => { IDBObjectStore.prototype.get = window.__get; });
  assert.equal((await inBook()).includes('Orphan'), false);
  await page.locator('#quick-name').fill('x'.repeat(300)); await page.locator('#quick-go').click();
  await see('#quick-name-err', 'Problem:');
  assert.equal((await page.locator('#quick-name').inputValue()).length, 300);
  await page.locator('#quick-name').fill('');
  if (SHOTS) { await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: path.join(SHOTS, 'layout-text.png') }); }

  // A sentence that the keyboard moves to is never behind the bars.
  await page.locator('#text').focus();
  for (const [width, height, n] of [[1440, 900, 31], [1280, 720, 31], [390, 800, 31]]) {
   await page.setViewportSize({ width, height });
   await page.keyboard.press('Escape');
   await page.evaluate(() => { document.getElementById('text').blur(); window.scrollTo(0, 0); });
   await page.locator('#text p').first().click(); await page.locator('#text').focus();
   for (let i = 0; i < n; i++) {
    await page.keyboard.press('ArrowDown');
    const p = await page.locator('#text .picked').first().evaluate(e => { const b = e.getBoundingClientRect(); return { t: b.top, b: b.bottom }; }), bar = await box('#bar'), quick = await box('#quick');
    assert.ok(p.b > bar.b && p.t < quick.t && (p.b <= quick.t + 1 || p.t <= bar.b + 60), 'sentence ' + i + ' can be seen at ' + width + ' by ' + height + ': ' + JSON.stringify([p, bar.b, quick.t]));
   }
  }

  // ----- a narrow window: the panel is behind Menu, and closes when it was used -----
  await page.setViewportSize({ width: 320, height: 700 });
  assert.ok((await box('#foot')).b <= 701 && await shown('#foot'), 'the line at the bottom is on the screen');
  assert.equal(await shown('#nav') || await shown('#bar'), false);
  await page.locator('#menu-btn').click();
  assert.equal(await page.locator('#menu-btn').getAttribute('aria-expanded'), 'true');
  await page.locator('#nav-codes').focus(); await page.keyboard.press('Escape');
  await at('menu-btn'); assert.equal(await shown('#nav'), false);
  for (const id of ['nav-codes', 'nav-export', 'nav-memo', 'nav-files']) {
    if (!await shown('#nav')) await page.locator('#menu-btn').click();
    await page.locator('#' + id).click();
    await page.waitForFunction(() => document.getElementById('menu-btn').getAttribute('aria-expanded') === 'false');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), id + ' fits 320 px');
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // ----- Back and Forward follow the screens, and nothing of the project is left on the start screen -----
  await page.locator('#nav-memo').click(); await at('pmemo-h');
  await page.locator('#nav-export').click(); await at('export-h');
  await page.goBack(); await at('pmemo-h');
  await page.goForward(); await at('export-h');
  await unnamed();
  await page.locator('#back-home').click(); await at('list-h');
  assert.deepEqual(await page.locator('#nav-project, #n-files, #n-codes').allTextContents(), ['', '', '']);
  assert.equal(await page.locator('#quick-codes option').count(), 0);

  // ----- another tab removes everything while an answer is on the screen here: none of its words stay in the page -----
  await page.evaluate(async id => { const s = MarginStore.createStore(MarginStore.idbBackend()), f = (await s.listFiles(id))[0]; await s.addCodings(id, f.id, [(await s.listCodes(id))[0].id], { start: 0, end: 9 }); }, pid);
  await page.locator('#open-btn-' + pid).click(); await at('project-h');
  await page.locator('#ai-project-ask').click(); await at('qa-h');
  await page.evaluate(() => { document.getElementById('qa-lines').textContent = 'words of a participant'; });
  const other = await ctx.newPage(); await other.goto(url);
  await other.locator('#remove-all').click(); await other.locator('#remove-all-yes').click();
  await see('#list-msg', 'All marginQDA data is being removed in another marginQDA tab');
  assert.deepEqual(await page.locator('#qa-lines, #qa-files, #qa-list, #nav-project, #n-files, #n-codes').allTextContents(), ['', '', '', '', '', '']);
  assert.equal(await page.locator('#ai-project-log').textContent(), 'AI log');
  await other.close();

  // ----- light for everyone, also when the computer is set to dark. Dark, or what the computer does, is a choice that is remembered -----
  const dark = await browser.newContext({ viewport: { width: 1280, height: 850 }, colorScheme: 'dark' }), d = await dark.newPage();
  const paper = p => p.evaluate(() => getComputedStyle(document.body).backgroundColor), WHITE = 'rgb(255, 255, 255)', BLACK = 'rgb(0, 0, 0)';
  const paperIs = (p, c) => p.waitForFunction(c => getComputedStyle(document.body).backgroundColor === c, c);
  await d.goto(url);
  const look = d.getByLabel('Appearance');
  assert.deepEqual([await paper(d), await look.inputValue()], [WHITE, 'light']);
  await look.selectOption({ label: 'Dark' }); assert.equal(await paper(d), BLACK);
  await d.reload(); assert.deepEqual([await paper(d), await look.inputValue()], [BLACK, 'dark'], 'remembered');
  const d2 = await dark.newPage(); await d2.goto(new URL('howto.html', url).href); assert.equal(await paper(d2), BLACK, 'the how-to page looks the same');
  await look.selectOption({ label: 'Match my computer' }); assert.equal(await paper(d), BLACK);
  await d.emulateMedia({ colorScheme: 'light' }); await paperIs(d, WHITE);
  await d.emulateMedia({ colorScheme: 'dark' }); await paperIs(d, BLACK);
  await look.selectOption({ label: 'Light' }); assert.equal(await paper(d), WHITE); await paperIs(d2, WHITE);
  await d.getByRole('button', { name: 'Add the practice project' }).click(); await d.locator('[id^=open-btn-]').first().click();
  await d.waitForFunction(() => document.activeElement.id === 'project-h');
  await look.selectOption({ label: 'Dark' }); assert.equal(await paper(d), BLACK, 'also from inside a project');
  await d.locator('#back-home').click(); await d.locator('#remove-all').click(); await d.locator('#remove-all-yes').click();
  await d.locator('#list-msg', { hasText: 'All marginQDA data kept here was removed.' }).waitFor();
  assert.deepEqual([await paper(d), await d.evaluate(() => localStorage.length)], [WHITE, 0], 'the choice is removed with everything else');
  await dark.close();

  // ----- a browser that keeps nothing: the line at the bottom does not say that it does -----
  const p3 = await ctx.newPage();
  await p3.addInitScript(() => { Object.defineProperty(window, 'indexedDB', { get() { throw new Error('blocked'); } }); });
  await p3.goto(url);
  await p3.locator('#status', { hasText: 'Projects will not be kept.' }).waitFor();
  assert.equal(await p3.locator('#foot-kept').isVisible(), false);
  await ctx.close();
  console.log('  T19 layout: start, panel, tools, codes without a transcript, bar for coding, narrow window', label);
};
