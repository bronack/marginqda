// SPDX-License-Identifier: AGPL-3.0-only
// T15: themes across the project, run by e2e.js on file:// and http://. Ollama is a stand-in; the sealed page, the log and the storage are real.
const assert = require('assert');
const path = require('path');
const SHOTS = process.env.SHOTS;

const ANNA = 'Anna: I paid for the bus <b>myself</b>. The bus was late every day.\n\nAnna: My mother helped me.';
const BEN = 'Ben: My school paid for everything. My uncle drove me to school.';
const TAGS = [['anna.txt', 'I paid for the bus <b>myself</b>.', 'Cost'], ['ben.txt', 'My school paid for everything.', 'Cost'], ['anna.txt', 'My mother helped me.', 'Family'], ['ben.txt', 'My uncle drove me to school.', 'Family'], ['anna.txt', 'The bus was late every day.', 'Travel']];
const ANSWER = 'THEME: Family fills the <i>gaps</i>\nABOUT: Relatives step in <b>when</b> the money fails.\nCODES: Cost; Family\nPASSAGES: 1, 4\n\nTHEME: Getting there is hard\nABOUT: Travel takes a lot.\nCODES: Travel; Cost\nPASSAGES: 5, 2\n\nTHEME: Money\nABOUT: Only one code.\nCODES: Cost\nPASSAGES: 1';

async function e2eThemes(browser, url, label, origin, external, isLocal) {
  const net = { chats: [], hold: false, answer: ANSWER };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
  const HOSTS = /^http:\/\/localhost:11434\//;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  ctx.on('request', r => { const u = r.url(); if (!isLocal(u, origin) && !HOSTS.test(u)) external.push(u); });
  await ctx.route(HOSTS, async route => {
    if (new URL(route.request().url()).pathname === '/api/show') return route.fulfill({ headers: cors, body: JSON.stringify({ model_info: { 'g.context_length': 131072 }, capabilities: ['completion'] }) });
    net.chats.push(JSON.parse(route.request().postData()));
    if (net.hold) return;
    return route.fulfill({ headers: cors, body: JSON.stringify({ model: 'gemma4:12b', message: { content: net.answer }, done: true, done_reason: 'stop' }) + '\n' });
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => { throw e; });
  page.setDefaultTimeout(10000);
  const shot = async (name, full) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'themes-' + name + '.png'), fullPage: !!full }); };
  const see = (sel, words) => page.locator(sel, { hasText: words }).first().waitFor();
  const focused = sel => page.waitForFunction(s => document.activeElement === document.querySelector(s), sel);
  const inStore = (fn, arg) => page.evaluate('(async () => { const s = MarginStore.createStore(MarginStore.idbBackend()), id = (await s.list())[0].id; return (' + fn + ')(s, id, ' + JSON.stringify(arg === undefined ? null : arg) + '); })()');
  const tree = () => inStore(async (s, id) => { const c = await s.listCodes(id); return Object.fromEntries(c.map(x => [x.name, x.parentId ? c.find(y => y.id === x.parentId).name : null])); });

  await page.goto(url);
  await page.getByLabel('Project name').fill('Themes');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Open project Themes' }).click();
  await page.getByText('Project "Themes" opened.').waitFor();
  await page.locator('#ai-project-themes').click();
  await focused('#th-h');
  await see('#th-empty', 'You need at least two codes with tagged passages first.');
  await page.locator('#th-back').click();
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles([['anna.txt', ANNA], ['ben.txt', BEN]].map(([name, t]) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(t) })));
  await page.getByRole('button', { name: 'Read ben.txt' }).waitFor();
  await inStore(async (s, id, tags) => {
    const files = await s.listFiles(id), codes = {};
    for (const [file, words, name] of tags) {
      const f = await s.getFile(files.find(x => x.name === file).id), at = f.text.indexOf(words);
      codes[name] = codes[name] || (await s.createCode(id, name)).code.id;
      await s.addCodings(id, f.id, [codes[name]], { start: at, end: at + words.length });
    }
    await s.createCode(id, 'Unused');
  }, TAGS);
  await page.locator('#ai-project-themes').click();
  if (label === 'file://') {
    await see('#th-where', 'AI does not work in this copy');
    assert.equal(await page.locator('#th-ask').isVisible() || await page.locator('#th-need').isVisible(), false, 'nothing is offered that cannot work');
    await ctx.close();
    console.log('  T15 themes explain why they are not there', label);
    return;
  }

  // ----- no AI yet, then ready -----
  await see('#th-need', 'To get themes, you need one of these');
  await page.locator('#th-setup').click();
  await focused('#ai-h');
  await see('#ai-first', 'Then go back to the themes, and choose Suggest themes.');
  await page.evaluate(() => MarginStore.createStore(MarginStore.idbBackend()).changeSetting('ai', s => Object.assign({ id: 'ai' }, s, { choice: 'ollama', models: { ollama: 'gemma4:12b' } })));
  await page.reload();
  await page.locator('#ai-now-back', { hasText: 'Return to the themes' }).click();
  await see('#th-where', 'Nothing leaves this computer.');
  await see('#th-plan', 'The AI will read 3 codes and 5 tagged passages. These codes have no tagged words in a transcript, so they are left out: “Unused”.');

  // ----- stop -----
  net.hold = true;
  await page.locator('#th-go').focus();
  await page.keyboard.press('Enter');
  await focused('#th-stop');
  await see('#th-time', 'Working for');
  await page.locator('#th-back').click();
  await see('#th-msg', 'The AI is still working.');
  await page.locator('#th-stop').click();
  await see('#th-msg', 'Stopped. No new themes were suggested.');
  await focused('#th-go');
  net.hold = false;

  // ----- the themes, with words shown as words -----
  await page.keyboard.press('Enter');
  await focused('#th-r-h');
  await see('#th-note', 'marginQDA left out 1 theme, because the AI did not name two of your codes with a passage that shows it. 2 themes to decide about.');
  const said = net.chats[net.chats.length - 1].messages;
  assert.ok(said[1].content.includes('Code: Cost\n[1] anna.txt: I paid for the bus <b>myself</b>.\n[2] ben.txt: My school paid for everything.'));
  assert.equal(await page.locator('#th-list b, #th-list i').count(), 0, 'no words become markup');
  await see('#th-0-h', 'Family fills the <i>gaps</i>');
  assert.deepEqual(await page.locator('[data-i="0"] blockquote').allTextContents(), ['I paid for the bus <b>myself</b>.', 'My uncle drove me to school.']);
  assert.deepEqual(await tree(), { Cost: null, Family: null, Travel: null, Unused: null }, 'nothing changes before the person says so');
  await shot('list', true);

  // ----- to a passage and back, with what was changed kept -----
  await page.locator('#th-0-more summary').click();
  await page.getByLabel('Name of the theme').first().fill('');
  await page.locator('[data-i="0"]').getByRole('button', { name: /^Keep this theme: / }).click();
  await focused('#th-0-n');
  await see('#th-0-n-err', 'Please type a name for the theme.');
  await page.keyboard.type('Family helps');
  await page.locator('[data-i="0"] [data-go="1"]').click();
  await see('#text .picked', 'My uncle drove me to school.');
  await page.getByText('This is the passage from the theme.').first().waitFor();
  await page.locator('#back-ask', { hasText: 'Back to the themes' }).click();
  await focused('#th-0-h');
  assert.equal(await page.locator('#th-0-n').inputValue(), 'Family helps');

  // ----- keep, undo, keep again -----
  const keep = i => page.locator('[data-i="' + i + '"] [data-do="keep"]');
  await keep(0).click();
  await see('#th-msg', 'Kept “Family helps”, with 2 codes under it.');
  await focused('#th-0-h');
  assert.deepEqual(await tree(), { Cost: 'Family helps', Family: 'Family helps', 'Family helps': null, Travel: null, Unused: null });
  await page.locator('[data-i="0"] [data-do="undo"]').click();
  await see('#th-msg', 'You can decide about “Family fills the <i>gaps</i>” again.');
  assert.deepEqual(await tree(), { Cost: null, Family: null, Travel: null, Unused: null });
  assert.equal(await page.locator('#th-0-n').inputValue(), 'Family helps', 'Undo keeps the name the person typed');
  await keep(0).click();
  await see('#th-0-d', 'It is a code now, with “Cost” and “Family” under it.');

  // ----- a code that sits under a theme stays there unless it is ticked -----
  const cost = page.locator('[data-i="1"]').getByRole('checkbox', { name: /Cost \(now under “Family helps”/ });
  assert.equal(await cost.isChecked(), false);
  await page.locator('[data-i="1"] [data-do="drop"]').click();
  await see('#th-1-d', 'You left this theme out.');
  await see('#th-note', 'You decided about all of them.');
  await page.locator('[data-i="1"] [data-do="back"]').click();
  await cost.check();
  await keep(1).click();
  await see('#th-1-d', 'with “Cost” and “Travel” under it.');
  assert.equal((await tree()).Cost, 'Getting there is hard');
  await shot('decided', true);

  // ----- after a reload it is all still there, and in the log -----
  await page.reload();
  await see('#th-1-d', 'You kept this theme.');
  assert.equal(await page.locator('[data-do="undo"]').count(), 2, 'Undo works after a reload too');
  assert.deepEqual(await page.locator('[data-i="1"] blockquote').allTextContents(), ['My school paid for everything.', 'The bus was late every day.'], 'and the passages can still be read');
  await page.locator('#th-back').click();
  await page.locator('#ai-project-log').click();
  await see('#ailog-list h3', 'You kept a suggested theme');
  await see('#ailog-list h3', 'You left out a suggested theme');
  await see('#ailog-list h3', 'You took back your decision about a suggested theme');
  await see('#ailog-list .words', 'Codes you put under it: Travel; Cost');
  await see('#ailog-list li', 'Transcripts: anna.txt, ben.txt');
  await page.locator('#ailog-back').click();

  // ----- the themes are in the list of codes of a transcript -----
  await page.getByRole('button', { name: 'Read anna.txt' }).click();
  const row = page.locator('#code-list > li', { hasText: 'Getting there is hard' }).first();
  await row.locator('.under', { hasText: '3 passages in the codes under it' }).first().waitFor();
  await page.getByRole('button', { name: 'See passages tagged with Getting there is hard' }).click();
  await see('#code-passages-h', 'Passages tagged with "Getting there is hard" or a code under it');
  assert.equal(await page.locator('#code-passages-list li').count(), 3);
  await page.locator('#back-project').click();

  // ----- nothing found, and nothing usable -----
  await page.locator('#ai-project-themes').click();
  net.answer = 'NONE';
  await page.locator('#th-go', { hasText: 'Suggest themes again' }).click();
  await see('#th-note', 'The AI found no themes in these codes.');
  await see('#th-kept li', 'Codes under it: “Cost” and “Travel”.');
  await page.getByRole('button', { name: 'Undo keeping Getting there is hard' }).click();
  await see('#th-msg', 'Undone. Its codes are back where they were.');
  await focused('#th-b-h');
  assert.deepEqual(await tree(), { Cost: 'Family helps', Family: 'Family helps', 'Family helps': null, Travel: null, Unused: null });
  net.answer = 'I would rather not.';
  await page.locator('#th-go').click();
  await see('#th-note', 'marginQDA could not use what the AI wrote.');

  // ----- clearing a removed transcript clears the themes made from it -----
  net.answer = ANSWER;
  await page.locator('#th-go').click();
  await see('#th-note', '2 themes to decide about.');
  await inStore(async (s, id) => { const f = (await s.listFiles(id)).find(x => x.name === 'ben.txt'); await s.removeFile(f.id, true); });
  await page.reload();
  await see('#th-note', 'The words of a removed transcript were cleared from these suggestions, so they are gone.');
  assert.ok(!JSON.stringify(await inStore((s, id) => s.listAiLog(id))).includes('My uncle'));

  // ----- a narrow window -----
  await page.setViewportSize({ width: 360, height: 740 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 360), 'nothing sticks out');
  await ctx.close();
  console.log('  T15 themes: ask, stop, keep, change, leave out, undo, there and back, log, clearing', label);
}
module.exports = e2eThemes;
