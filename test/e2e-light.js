// SPDX-License-Identifier: AGPL-3.0-only
// T10b: a project saved without its recordings, run by e2e.js on file:// and http://.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const SHOTS = process.env.SHOTS;

function wav(seconds, first = 128) {   // silence
  const rate = 8000, n = rate * seconds, b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); b[44] = first;
  return b;
}

async function e2eLight(browser, url, label, origin, external, isLocal) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 }, acceptDownloads: true });
  ctx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  const page = await ctx.newPage();
  page.on('pageerror', e => { throw e; });
  page.setDefaultTimeout(10000);
  const shot = async (name, full) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'light-' + name + '.png'), fullPage: !!full }); };
  const see = (sel, words) => page.locator(sel, { hasText: words }).first().waitFor();
  const save = async id => { const d = page.waitForEvent('download'); await page.locator(id).click(); const f = await d; return { name: f.suggestedFilename(), text: fs.readFileSync(await f.path(), 'utf8') }; };

  await page.goto(url);
  await page.getByLabel('Project name').fill('Light');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Open project Light' }).click();
  await page.getByText('Project "Light" opened.').waitFor();
  await page.locator('#nav-export').click();
  await page.waitForFunction(() => document.activeElement.id === 'export-h');   // the screen is drawn
  assert.equal(await page.locator('#save-light').isVisible(), false, 'only with a recording');
  await page.locator('#nav-files').click();
  await page.getByLabel('Add a recording').setInputFiles({ name: 'talk.wav', mimeType: 'audio/wav', buffer: wav(45) });
  await page.getByText('Added the recording "talk.wav".').waitFor();
  await page.evaluate(async () => {
    const s = MarginStore.createStore(MarginStore.idbBackend()), id = (await s.list())[0].id, f = (await s.listFiles(id))[0], k = (await s.createCode(id, 'Hope')).code.id;
    await s.addCodings(id, f.id, [k], { start: 5, end: 12.5 });
    await s.setPassageMemo(id, f.id, 5, 12.5, 'Listen again.');
  });
  await page.locator('#nav-export').click();
  await see('#save-light-names', 'This will leave out: "talk.wav" (1 MB).');
  const whole = await save('#save-project'), light = await save('#save-light-go');
  await see('#save-msg', 'The file has everything except the recording "talk.wav". Keep that recording somewhere safe.');
  assert.ok(whole.text.length > 480000 && light.text.length < 5000, 'small');
  assert.equal(light.name, 'Light (without recordings).margin.json');
  assert.deepEqual([JSON.parse(whole.text).version, JSON.parse(light.text).version], [2, 10]);
  await shot('save', true);

  // ----- open it: the codes and times are there, and what is missing is said -----
  await page.locator('#back-home').click();
  await page.locator('#project-file').setInputFiles({ name: 'light.margin.json', mimeType: 'application/json', buffer: Buffer.from(light.text) });
  await see('#project-open-summary', 'It was saved without the recording "talk.wav". Its codes'.slice(0, 44));
  await page.locator('#project-open-yes').click();
  await page.getByRole('button', { name: 'Open project Light (2)' }).click();
  await see('#files', 'The recording is not in this project. Its codes, times and memos are. To add it,');
  await page.locator('#nav-export').click();
  await see('#save-gone', 'a file you save now will not have it: "talk.wav".');
  assert.equal((await save('#save-project')).name, 'Light (2) (without recordings).margin.json');
  assert.equal(await page.locator('#save-light').isVisible(), false);
  await page.locator('#nav-files').click();
  await page.getByRole('button', { name: 'See codes and times of talk.wav' }).click();
  await see('#media-gone-h', 'This recording is not in the project');
  await see('#media-gone-name', 'The original file is "talk.wav", 0:45 long, 360 KB.');
  await see('.media-coding', '0:05');
  await see('.media-coding', 'Codes: Hope');
  assert.equal(await page.locator('#audio-player').isVisible() || await page.getByRole('button', { name: /^Play/ }).first().isVisible() || await page.locator('#tx-start').isVisible() || await page.locator('#time-start-now').isVisible(), false, 'nothing is offered that cannot work');
  await shot('open', true);
  await page.getByRole('button', { name: /^View codes and memo for/ }).click();
  assert.equal(await page.locator('#passage-memos textarea, #pass textarea').first().inputValue(), 'Listen again.');
  await page.keyboard.press('Escape');
  await page.locator('#time-start').fill('0:20');
  await page.locator('#time-end').fill('0:30');
  await page.locator('#tag-btn').click();
  await page.locator('#tag-form input[type=checkbox], #tag input[type=checkbox]').first().check();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.media-coding').length === 2);

  // ----- another file is refused; the right one makes it whole again -----
  await page.locator('#media-gone-in').setInputFiles({ name: 'other.wav', mimeType: 'audio/wav', buffer: wav(44) });
  await see('#media-gone-in-err', '"other.wav" is not the same recording, so it was not added.');
  await page.locator('#media-gone-in').setInputFiles({ name: 'same-size.wav', mimeType: 'audio/wav', buffer: wav(45, 100) });
  await see('#media-gone-in-err', '"same-size.wav" is not the same recording');
  await see('#status', 'Problem: That recording was not added.');
  const tab = await ctx.newPage();
  tab.on('pageerror', e => { throw e; });
  await tab.goto(page.url());
  await tab.locator('#media-gone-h').waitFor();
  await page.locator('#time-start').fill('0:33');
  // In the other tab, someone is in the middle of a new code name.
  await tab.locator('#time-start').fill('0:35');
  await tab.locator('#time-end').fill('0:40');
  await tab.locator('#tag-btn').click();
  await tab.locator('#tag-new').fill('Half a na');
  await page.locator('#media-gone-in').setInputFiles({ name: 'renamed.wav', mimeType: 'audio/wav', buffer: wav(45) });
  await see('#status', 'The recording is back. Its codes, times and memos are as they were.');
  assert.equal(await page.locator('#media-gone').isVisible(), false);
  assert.equal(await page.locator('#time-start').inputValue(), '0:33', 'typed times stay');
  await tab.locator('#page-msg', { hasText: 'This recording was added in another marginQDA tab' }).waitFor();
  assert.equal(await tab.locator('#audio-player').isVisible() && !(await tab.locator('#media-gone').isVisible()), true, 'the other tab has it too');
  assert.deepEqual([await tab.locator('#tag-new').inputValue(), await tab.evaluate(() => document.activeElement.id)], ['Half a na', 'tag-new'], 'typing there is not disturbed');
  await tab.locator('#tag-cancel').click();
  assert.equal(await tab.locator('#tx-start').isVisible() && await tab.locator('#time-start-now').isVisible(), true);
  await tab.close();
  assert.equal(await page.locator('.media-coding').count(), 2);
  await page.waitForFunction(() => document.getElementById('audio-player').duration > 44);
  await page.locator('#back-project').click();
  await page.locator('#nav-export').click();
  await see('#save-light-names', 'talk.wav');
  const again = JSON.parse((await save('#save-project')).text);
  assert.deepEqual([again.version, again.files[0].data === JSON.parse(whole.text).files[0].data, again.codings.length], [2, true, 2]);

  // ----- the right file, but one this browser cannot play -----
  const junk = Buffer.alloc(5000, 7), doc = JSON.parse(light.text);
  doc.files[0].bytes = junk.length;
  doc.files[0].print = await page.evaluate(n => MarginMedia.fingerprint(new Blob([new Uint8Array(n).fill(7)])), junk.length);
  await page.locator('#back-home').click();
  await page.locator('#project-file').setInputFiles({ name: 'junk.margin.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) });
  await page.locator('#project-open-yes').click();
  await page.getByRole('button', { name: 'Open project Light (3)' }).click();
  await page.getByRole('button', { name: 'See codes and times of talk.wav' }).click();
  await see('#media-gone-name', '5 KB');
  await page.locator('#media-gone-in').setInputFiles({ name: 'talk.wav', mimeType: 'audio/wav', buffer: junk });
  await see('#media-gone-in-err', 'That is the right file, but this browser cannot play it');
  await ctx.close();
  console.log('  T10b saved without recordings: save, open, code by time, wrong file, put back', label);
}
module.exports = e2eLight;
