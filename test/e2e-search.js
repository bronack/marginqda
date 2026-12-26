// SPDX-License-Identifier: AGPL-3.0-only
// T27: search the transcripts, run by e2e.js on file:// and http://.
const assert = require('assert');
const path = require('path');
const SHOTS = process.env.SHOTS;

const ONE = 'Mark: The <b>Teacher</b> said it’s the little\nschool.\n\nMark: We teach there.';
const TWO = 'Ana: İİ teaching. ' + 'word '.repeat(300) + '\n\n' + 'Ana: again teach. '.repeat(60);

// A new window with one project, its search screen open.
async function fresh(browser, url, origin, external, isLocal, hold, words) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  ctx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  // hold: once a transcript is read, the answer can be made to wait until the test lets it go, or makes it fail.
  if (hold) await ctx.addInitScript(() => {
    let real;
    Object.defineProperty(window, 'MarginStore', { configurable: true, get: () => real, set: v => {
      const make = v.createStore;
      v.createStore = backend => {
        const s = make(backend), get = s.getFile;
        s.getFile = async id => {
          const file = await get(id);
          if (window.gates) await new Promise((ok, no) => window.gates.push(fail => fail ? no(new Error('test')) : ok()));
          return file;
        };
        return s;
      };
      real = v;
    } });
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => { throw e; });
  page.setDefaultTimeout(10000);
  await page.goto(url);
  await page.getByLabel('Project name').fill('Gone');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Open project Gone' }).click();
  await page.getByText('Project "Gone" opened.').waitFor();
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles([{ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from(words || 'alpha alpha and one beta') }]);
  await page.getByRole('button', { name: 'Read a.txt' }).waitFor();
  await page.locator('#nav-search').click();
  await page.waitForFunction(() => document.activeElement.id === 'sr-h');
  return { ctx, page };
}

// An older search never takes the place of a newer one, shows under other words, or takes the focus.
async function slowly(browser, url, origin, external, isLocal) {
  const { ctx, page } = await fresh(browser, url, origin, external, isLocal, true);
  const q = page.locator('#sr-q'), slow = () => page.evaluate(() => { window.gates = []; }), waiting = n => page.waitForFunction(n => window.gates.length === n, n);
  const release = async i => { await page.evaluate(i => window.gates[i](), i); await page.waitForTimeout(150); };
  const state = () => page.evaluate(() => ({ marks: Array.from(document.querySelectorAll('#sr-list mark'), m => m.textContent), focus: document.activeElement.id }));

  // Typing while a search runs.
  await slow();
  await q.fill('alpha'); await q.press('Enter'); await waiting(1);
  await page.locator('#sr-msg', { hasText: 'Searching.' }).waitFor();
  await q.fill('beta');
  assert.equal(await page.locator('#sr-msg').textContent(), '');
  await release(0);
  assert.deepEqual(await state(), { marks: [], focus: 'sr-q' });

  // Searching again while a search runs: the old one ends last.
  await slow();
  await q.fill('alpha'); await q.press('Enter'); await waiting(1);
  await q.fill('beta'); await q.press('Enter'); await waiting(2);
  await release(1); await release(0);
  assert.deepEqual(await state(), { marks: ['beta'], focus: 'sr-r-h' });

  // Back to your search repeats it: typing, or a new search, during the repeat.
  for (const enter of [false, true]) {
    await page.evaluate(() => { window.gates = null; });
    await q.fill('alpha'); await q.press('Enter');
    await page.locator('#sr-hit-1').click();
    await page.locator('#pick-live', { hasText: 'from your search' }).waitFor();
    await slow();
    await page.locator('#back-ask').click(); await waiting(1);
    await q.fill('beta');
    if (enter) { await q.press('Enter'); await waiting(2); await release(1); }
    await release(0);
    assert.deepEqual(await state(), enter ? { marks: ['beta'], focus: 'sr-r-h' } : { marks: [], focus: 'sr-q' });
    assert.equal(await q.inputValue(), 'beta');
  }

  // An old search that fails says nothing over the newer results.
  await slow();
  await q.fill('alpha'); await q.press('Enter'); await waiting(1);
  await q.fill('beta'); await q.press('Enter'); await waiting(2);
  await release(1);
  await page.evaluate(() => window.gates[0](true)); await page.waitForTimeout(150);
  assert.deepEqual(await state(), { marks: ['beta'], focus: 'sr-r-h' });
  assert.equal(await page.locator('#sr-err').isVisible(), false);

  // A transcript corrected while the search runs: the match says its words changed, and coming back searches again.
  await slow();
  await q.fill('alpha'); await q.press('Enter'); await waiting(1);
  await correct(page, 'alpha', 'gamma');
  await page.evaluate(() => { window.gates[0](); window.gates = null; });
  await page.locator('#sr-r-h', { hasText: '2 matches' }).waitFor();
  await page.locator('#sr-hit-0').click();
  await page.locator('#coding-msg', { hasText: 'Those words were changed in this transcript' }).waitFor();
  assert.equal(await page.locator('#text .picked').count(), 0);
  await page.locator('#back-ask').click();
  await page.locator('#sr-r-h', { hasText: '1 match in' }).waitFor();
  await ctx.close();
}

// Corrects the first `from` in the only transcript, as Fix a word does.
const correct = (page, from, to) => page.evaluate(async ([from, to]) => {
  const s = MarginStore.createStore(MarginStore.idbBackend()), id = (await s.list())[0].id, held = window.gates;
  window.gates = null;
  const f = await s.getFile((await s.listFiles(id))[0].id);
  window.gates = held;
  const edits = [];
  for (let at = f.text.indexOf(from); at >= 0; at = to ? -1 : f.text.indexOf(from, at + 1)) edits.push({ start: at, end: at + from.length, was: from, now: to || 'none' });
  const r = await s.fixWords(id, [{ fileId: f.id, length: f.text.length, edits }]);
  if (r.error) throw new Error(r.error);
}, [from, to]);

// "Show 50 more" after a failure, and after every match is gone.
async function showingMore(browser, url, origin, external, isLocal) {
  const { ctx, page } = await fresh(browser, url, origin, external, isLocal, true, 'alpha '.repeat(60));
  await page.locator('#sr-q').fill('alpha');
  await page.locator('#sr-q').press('Enter');
  await page.locator('#sr-shown', { hasText: 'Showing 50 of 60.' }).waitFor();
  await page.evaluate(() => { window.gates = []; });
  await page.locator('#sr-more').click();
  await page.waitForFunction(() => window.gates.length === 1);
  await page.evaluate(() => { window.gates[0](true); window.gates = null; });
  await page.locator('#sr-err', { hasText: 'That did not work.' }).waitFor();
  await page.locator('#sr-more').click();
  await page.locator('#sr-hit-59').waitFor();
  assert.equal(await page.locator('#sr-err').isVisible(), false);

  await page.locator('#sr-q').press('Enter');
  await page.locator('#sr-shown', { hasText: 'Showing 50 of 60.' }).waitFor();
  await correct(page, 'alpha', '');   // every one
  await page.locator('#sr-more').click();
  await page.locator('#sr-msg', { hasText: 'No matches in your transcripts.' }).waitFor();
  await page.waitForFunction(() => document.activeElement.id === 'sr-q');
  await ctx.close();
}

// What was typed is forgotten when its project is deleted, here or in another window, and when all data is removed. To see that the memory of the
// page lets go, the test puts a project back with the same id and opens its search screen.
async function forgetting(browser, url, origin, external, isLocal) {
  for (const how of ['delete', 'delete elsewhere', 'remove all']) {
    const { ctx, page } = await fresh(browser, url, origin, external, isLocal);
    await page.locator('#sr-q').fill('alpha');
    await page.locator('#sr-q').press('Enter');
    await page.locator('#sr-r-h', { hasText: '2 matches' }).waitFor();
    const address = page.url().split('#')[1], id = new URLSearchParams(address).get('project');
    const project = await page.evaluate(id => MarginStore.createStore(MarginStore.idbBackend()).getProject(id), id);
    let other = page;
    if (how === 'delete elsewhere') { other = await ctx.newPage(); await other.goto(url.split('#')[0]); }
    else await page.locator('#back-home').click();
    if (how === 'remove all') {
      await other.locator('#remove-all').click();
      await other.locator('#remove-all-yes').click();
      await other.locator('#list-msg', { hasText: 'All marginQDA data kept here was removed.' }).waitFor();
    } else {
      await other.getByRole('button', { name: 'Delete project Gone' }).click();
      await other.getByRole('button', { name: /^Yes, delete/ }).click();
      await other.getByText('You have no projects yet.').waitFor();
    }
    await page.locator('#empty').waitFor();
    assert.equal(await page.locator('#sr-q').inputValue(), '', how + ': the box');
    assert.equal(await page.locator('#sr-list').textContent(), '', how + ': the results');
    await page.evaluate(p => MarginStore.idbBackend().putProjectData({ project: p, files: [], codes: [], codings: [], passageMemos: [] }), project);
    await page.evaluate(a => { location.hash = a; }, address);
    await page.locator('#sr-empty').waitFor();
    assert.equal(await page.locator('#sr-q').inputValue(), '', how + ': forgotten');
    assert.ok(!(await page.content()).includes('alpha'), how + ': no words left');
    await ctx.close();
  }
}

async function e2eSearch(browser, url, label, origin, external, isLocal) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  ctx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  const page = await ctx.newPage();
  page.on('pageerror', e => { throw e; });
  page.setDefaultTimeout(10000);
  const shot = async name => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'search-' + name + '.png') }); };
  const see = (sel, words) => page.locator(sel, { hasText: words }).first().waitFor();
  const focused = sel => page.waitForFunction(s => document.activeElement === document.querySelector(s), sel);
  const hits = () => page.locator('#sr-list button').count();
  const open = async () => { await page.locator('#menus [data-menu="explore"]').focus(); await page.keyboard.press('Enter'); await page.locator('#t-search').focus(); await page.keyboard.press('Enter'); await focused('#sr-h'); };
  const find = async words => { await page.locator('#sr-q').fill(words); await page.keyboard.press('Enter'); };
  const hidden = async words => assert.ok(!decodeURIComponent(page.url() + ' ' + await page.title() + ' ' + await page.evaluate(() => JSON.stringify(Object.assign({}, localStorage)))).includes(words), 'what was typed stays in the page');

  await page.goto(url);
  await page.getByLabel('Project name').fill('Search');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Open project Search' }).click();
  await page.getByText('Project "Search" opened.').waitFor();

  // ----- no transcripts -----
  await open();
  await see('#sr-empty', 'Add a transcript to this project first.');
  assert.equal(await page.locator('#sr-form').isVisible(), false);
  assert.equal(await page.title(), 'Search – marginQDA');
  await page.locator('#sr-back').click();
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles([['one.txt', ONE], ['two.txt', TWO]].map(([name, t]) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(t) })));
  await page.getByRole('button', { name: 'Read two.txt' }).waitFor();

  // ----- by keyboard only: an empty box, no matches, a phrase across a line -----
  await open();
  await page.keyboard.press('Tab');
  await focused('#sr-q');
  await page.keyboard.press('Enter');
  await see('#sr-q-err', 'Type a word or phrase to find.');
  await focused('#sr-q');
  await page.keyboard.type('zebra');
  await page.keyboard.press('Enter');
  await see('#sr-msg', 'No matches in your transcripts.');
  await find("IT'S THE LITTLE SCHOOL");
  await focused('#sr-r-h');
  await see('#sr-r-h', '1 match in 1 transcript');
  assert.equal(await page.locator('#sr-list mark').textContent(), 'it’s the little\nschool');
  await hidden('LITTLE');
  // In the first transcript too: the phrase is picked whole, over its line break.
  await page.locator('#sr-hit-0').focus();
  await page.keyboard.press('Enter');
  await see('#pick-live', 'This is the passage from your search.');
  assert.equal(await page.locator('#reader-h').textContent(), 'one.txt');
  assert.equal((await page.locator('#text .picked').allTextContents()).join(''), 'it’s the little\nschool');
  await page.getByRole('button', { name: 'Back to your search' }).click();
  await focused('#sr-hit-0');

  // ----- grouped, 50 at a time -----
  await find('teach');
  await see('#sr-r-h', '63 matches in 2 transcripts');
  assert.deepEqual(await page.locator('#sr-list h4').allTextContents(), ['one.txt: 2 matches', 'two.txt: 61 matches']);
  assert.equal(await hits(), 50);
  await see('#sr-shown', 'Showing 50 of 63.');
  assert.equal(await page.locator('#sr-list b').count(), 0, 'the words are shown as plain text');
  assert.equal(await page.locator('#sr-hit-0').textContent(), 'Mark: The <b>Teacher</b> said it’s the little');
  await shot('results');
  await page.locator('#sr-more').focus();
  await page.keyboard.press('Enter');
  await focused('#sr-hit-50');
  assert.equal(await hits(), 63);
  assert.equal(await page.locator('#sr-more').isVisible(), false);

  // ----- open a match, and come back to the same results -----
  await page.locator('#sr-hit-55').focus();
  await page.keyboard.press('Enter');
  await see('#pick-live', 'This is the passage from your search. It is picked');
  await focused('#text');
  assert.equal((await page.locator('#text .picked').allTextContents()).join(''), 'teach');
  assert.ok(await page.locator('#text .picked').evaluate(e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), 'the match is on screen');
  await hidden('teach');
  await shot('opened');
  await page.getByRole('button', { name: 'Back to your search' }).focus();
  await page.keyboard.press('Enter');
  await focused('#sr-hit-55');
  assert.equal(await hits(), 63);
  assert.equal(await page.locator('#sr-q').inputValue(), 'teach');
  // The first match, after characters that are longer in small letters.
  await page.locator('#sr-hit-2').click();
  await see('#pick-live', 'This is the passage from your search.');
  assert.equal((await page.locator('#text .picked').allTextContents()).join(''), 'teach');
  assert.ok(await page.locator('#text p').first().evaluate(e => e.textContent.startsWith('Ana: İİ teaching.') && e.querySelector('.picked').previousSibling.textContent === 'Ana: İİ '));
  await page.goBack();
  await focused('#sr-hit-2');

  // The match that was opened is marked.
  assert.deepEqual(await page.locator('#sr-list [aria-current]').evaluateAll(l => l.map(e => e.id)), ['sr-hit-2']);

  // ----- typing something else takes the old results away -----
  await page.locator('#sr-q').focus();
  await page.keyboard.type('x');
  assert.equal(await page.locator('#sr-result').isVisible(), false);

  // ----- Search is in the panel on the left -----
  await page.locator('#nav-files').click();
  await focused('#project-h');
  await page.locator('#nav-search').click();
  await focused('#sr-h');
  assert.equal(await page.locator('#nav-search').getAttribute('aria-current'), 'page');

  // ----- the way back stays in view, wide and on a phone -----
  for (const size of [{ width: 1280, height: 850 }, { width: 390, height: 780 }]) {
    await page.setViewportSize(size);
    await find('again teach');
    await focused('#sr-r-h');
    await page.locator('#sr-hit-49').click();
    await see('#pick-live', 'This is the passage from your search.');
    const where = () => page.evaluate(() => {
      const box = s => document.querySelector(s).getBoundingClientRect(), b = box('#back-ask'), p = box('#text .picked'), q = box('#quick'), bar = box('#backbar');
      return { seen: b.top >= 0 && b.bottom <= innerHeight && document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2).id === 'back-ask',
        clear: p.top >= bar.bottom - 1, apart: b.bottom <= q.top || b.top >= q.bottom };
    });
    await page.waitForTimeout(200);
    assert.deepEqual(await where(), { seen: true, clear: true, apart: true }, size.width + ' wide, on arriving');
    for (const y of [0, 100000]) {
      await page.evaluate(to => window.scrollTo(0, to), y);
      await page.waitForTimeout(100);
      const w = await where();
      assert.ok(w.seen && w.apart, size.width + ' wide, scrolled to ' + y);
    }
    await shot('back-' + size.width);
    await page.locator('#back-ask').click();
    await focused('#sr-hit-49');
    assert.equal(await page.locator('#backbar').isVisible(), false);
  }
  await page.setViewportSize({ width: 1280, height: 850 });

  // ----- a transcript changed after the search -----
  const change = (name, from, to) => page.evaluate(async ([name, from, to]) => {
    const s = MarginStore.createStore(MarginStore.idbBackend()), id = (await s.list())[0].id, f = await s.getFile((await s.listFiles(id)).find(x => x.name === name).id);
    const at = f.text.indexOf(from), r = await s.fixWords(id, [{ fileId: f.id, length: f.text.length, edits: [{ start: at, end: at + from.length, was: from, now: to }] }]);
    if (r.error) throw new Error(r.error);
  }, [name, from, to]);
  await find('teach');
  await see('#sr-r-h', '63 matches in 2 transcripts');
  await change('two.txt', 'again teach', 'again learn');
  await page.locator('#sr-more').click();
  await see('#sr-r-h', '62 matches in 2 transcripts');   // searched again
  assert.equal(await hits(), 62);
  await change('one.txt', 'Teacher', 'Tutor');
  await page.locator('#sr-hit-0').click();
  await see('#coding-msg', 'Those words were changed in this transcript, so the passage could not be found.');
  assert.equal(await page.locator('#text .picked').count(), 0);
  await page.locator('#back-ask').click();
  await see('#sr-r-h', '61 matches in 2 transcripts');
  await ctx.close();
  await slowly(browser, url, origin, external, isLocal);
  await showingMore(browser, url, origin, external, isLocal);
  await forgetting(browser, url, origin, external, isLocal);
  console.log(label + ': search passed');
}
module.exports = e2eSearch;
