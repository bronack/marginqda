// SPDX-License-Identifier: AGPL-3.0-only
// T07: a downloaded web page works by itself, from disk, with the browser offline.
const assert = require('assert');
const fs = require('fs');

async function focused(page, selector) {
  return page.locator(selector).evaluate(e => e === document.activeElement);
}

module.exports = async function t07(browser, url, label, origin, external, isLocal) {
  const sourceCtx = await browser.newContext();
  sourceCtx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  const source = await sourceCtx.newPage();
  await source.goto(url);
  await source.evaluate(async () => {
    const S = window.MarginStore;
    const s = S.createStore(S.idbBackend(), () => '2026-12-22T00:00:00.000Z');
    const project = (await s.create('Web study')).project;
    const text = 'Alpha beta. Memo only here.\n\nGamma <b>delta</b>.' + '\n\nA long talk goes on here.'.repeat(300);
    const file = (await s.addFile(project.id, { name:'one.txt', text, words:7, bytes:text.length })).file;
    await s.addFile(project.id, { name:'second.txt', text:'A second coded transcript.', words:4, bytes:24 });
    const recording = (await s.addFile(project.id, { name:'voice.wav', kind:'audio', mime:'audio/wav', duration:90, bytes:3,
      blob:new Blob(['abc'], { type:'audio/wav' }) })).file;
    const parent = (await s.createCode(project.id, 'Parent')).code;
    const child = (await s.createCode(project.id, 'Child')).code;
    const overlap = (await s.createCode(project.id, 'Overlap')).code;
    await s.updateCode(parent.id, { description:'A description.', example:'An example.', memo:'Code memo.' });
    await s.updateCode(child.id, { parentId:parent.id });
    await s.addCodings(project.id, file.id, [parent.id, child.id], { start:0, end:5 });
    await s.addCodings(project.id, file.id, [overlap.id], { start:0, end:10 });
    const second = (await s.listFiles(project.id)).find(f => f.name === 'second.txt');
    await s.addCodings(project.id, second.id, [child.id], { start:0, end:9 });
    await s.addCodings(project.id, recording.id, [parent.id], { start:10.2, end:40 });
    await s.setPassageMemo(project.id, file.id, 0, 5, 'Passage memo <script>window.__t07Pwned=2<\/script>');
    const memoStart = text.indexOf('Memo only');
    await s.setPassageMemo(project.id, file.id, memoStart, memoStart + 'Memo only here.'.length, 'Memo without a code.');
    await s.setPassageMemo(project.id, recording.id, 10.2, 40, 'Recording memo.');
    await s.setProjectMemo(project.id, 'Project memo <img src=x onerror="window.__t07Pwned=1">');
  });
  await source.reload();
  await source.getByRole('button', { name:'Open project Web study' }).click();
  await source.getByRole('heading', { name:'Web study', exact:true }).waitFor();
  await source.locator('#nav-export').click();
  await source.getByText('It leaves out the recordings, the AI log and memos you have not saved.').waitFor();

  const downloadWait = source.waitForEvent('download');
  await source.getByRole('button', { name:'Export a web page', exact:true }).focus();
  await source.keyboard.press('Enter');
  const download = await downloadWait;
  assert.equal(download.suggestedFilename(), 'Web study.html');
  const exportPath = '/tmp/margin-t07-' + process.pid + '-' + (label === 'file://' ? 'file' : 'http') + '.html';
  await download.saveAs(exportPath);
  await source.getByText('Download started for "Web study"').waitFor();
  assert.ok(!/web page saved|file saved/i.test(await source.locator('#export-web-msg').textContent()));

  // A failure says that nothing was downloaded; it never claims an export was saved.
  await source.evaluate(() => { window.MarginWebExport.createHtml = () => { throw new Error('forced'); }; });
  await source.getByRole('button', { name:'Export a web page', exact:true }).click();
  await source.getByText('marginQDA could not make that web page. Nothing was downloaded.').waitFor();
  await sourceCtx.close();

  const exportCtx = await browser.newContext({ offline:true });
  const requests = [], errors = [];
  exportCtx.on('request', r => {
    requests.push(r.url());
    if (!isLocal(r.url(), null)) external.push(r.url());
  });
  const page = await exportCtx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('file://' + exportPath);
  await page.getByRole('heading', { name:'Web study', exact:true }).waitFor();
  assert.equal(await page.title(), 'marginQDA project');
  assert.equal(await page.locator('script[src], link[href], img, audio, video, iframe').count(), 0);
  assert.equal(await page.evaluate(() => window.__t07Pwned), undefined);
  assert.ok((await page.locator('#view').textContent()).includes('Project memo <img src=x'));
  assert.ok((await page.locator('#view').textContent()).includes('4 coded passages or stretches of time'));
  assert.ok((await page.locator('#view').textContent()).includes('5 memos'));
  await page.getByText('Audio and video recordings are not included. Their names, coded times and memos are included.').waitFor();
  await page.keyboard.press('Tab');
  assert.ok(await focused(page, '.skip'), 'the first Tab reaches the skip link, not content after the navigation');

  const beforeSize = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  await page.getByRole('button', { name:'Larger text', exact:true }).focus();
  await page.keyboard.press('Enter');
  const afterSize = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  assert.ok(afterSize > beforeSize, 'text gets larger');
  assert.equal(await page.evaluate(() => localStorage.length), 0, 'the export writes no browser storage');

  // Codes: keyboard navigation, code tree, details, all passages and a link into context.
  await page.locator('#nav-codes').focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name:'Codes', exact:true }).waitFor();
  assert.ok(await focused(page, '#view-heading'));
  const childRow = page.locator('ul[aria-label="Codes under Parent"] > li');
  assert.equal(await childRow.count(), 1);
  assert.equal(await childRow.locator('.count').textContent(), '2 passages or stretches of time');
  await page.getByRole('button', { name:'View code Child', exact:true }).waitFor();
  await page.getByRole('button', { name:'View code Parent', exact:true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name:'Code: Parent', exact:true }).waitFor();
  await page.getByText('A description.', { exact:true }).waitFor();
  await page.getByText('An example.', { exact:true }).waitFor();
  await page.getByText('Code memo.', { exact:true }).waitFor();
  assert.equal(await page.locator('#view li[data-group]').count(), 2, 'Parent has a text passage and a recording stretch');
  const alphaCard = page.locator('#view li[data-group]', { hasText:'Alpha' });
  await alphaCard.getByText('Passage memo <script>window.__t07Pwned=2</script>').waitFor();
  await alphaCard.getByText('Also coded as: Child.').waitFor();
  await alphaCard.getByRole('button', { name:'Show in transcript', exact:true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name:'one.txt', exact:true }).waitFor();
  await page.locator('#passage-heading').waitFor();
  assert.ok(await focused(page, '#passage-heading'), 'a link into context focuses its passage details');
  assert.ok((await page.locator('article.transcript').textContent()).includes('Gamma <b>delta</b>.'));
  assert.equal(await page.locator('article.transcript b, article.transcript img, article.transcript script').count(), 0);
  assert.equal(await page.evaluate(() => window.__t07Pwned), undefined);
  // In a long transcript the words stay in view, outlined, with their details right under them.
  const chosen = page.locator('button.passage.chosen').first();
  const words = await chosen.boundingBox(), box = await page.locator('.panel').boundingBox(), high = page.viewportSize().height;
  assert.ok(words.y >= 0 && words.y < high, 'the passage is on the screen');
  assert.ok(box.y > words.y && box.y - words.y < 200, 'its details are right under it');
  await page.locator('.panel').getByRole('button', { name:'View code Child', exact:true }).click();
  await page.getByRole('button', { name:'Back to your place in one.txt', exact:true }).click();
  assert.ok(await focused(page, '#passage-heading'), 'one button goes back to the place in the transcript');
  await page.keyboard.press('Tab');   // a non-Escape key must not remove the Escape handler
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#passage-heading').count(), 0);
  assert.ok(await page.evaluate(() => document.activeElement.classList.contains('passage')), 'Escape returns to the marked text');

  // Overlapping passages are separate, and a memo-only passage is also a real keyboard button.
  await page.locator('button.passage').first().focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name:'Passages at this place', exact:true }).waitFor();
  assert.equal(await page.locator('#passage-heading').count(), 1);
  assert.equal(await page.locator('.panel [data-group]').count(), 2, 'both overlapping passages are shown');
  await page.keyboard.press('Escape');
  await page.locator('button.passage.memo-only').focus();
  await page.keyboard.press('Enter');
  await page.getByText('Memo without a code.', { exact:true }).waitFor();
  await page.keyboard.press('Escape');

  // Every memo is readable, including one on a recording whose bytes are not in the file.
  await page.locator('#nav-memos').focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name:'Memos', exact:true }).waitFor();
  const memoText = await page.locator('#view').textContent();
  for (const expected of ['Project memo <img src=x', 'Code memo.', 'Passage memo <script>', 'Memo without a code.', 'Recording memo.']) {
    assert.ok(memoText.includes(expected), expected);
  }
  const recordingCard = page.locator('#view li[data-group]', { hasText:'0:10.2 to 0:40' });
  await recordingCard.getByRole('button', { name:'See coded stretches in this recording', exact:true }).click();
  await page.getByRole('heading', { name:'voice.wav', exact:true }).waitFor();
  await page.getByText('The recording itself is not included in this web page. Its coded times and memos are below.').waitFor();
  await page.getByText('Recording memo.', { exact:true }).waitFor();
  assert.equal(await page.locator('audio, video').count(), 0);

  // The second transcript is coded too; Child collects passages across both transcripts.
  await page.locator('#nav-files').click();
  await page.getByRole('button', { name:'Read transcript second.txt', exact:true }).click();
  await page.getByRole('heading', { name:'second.txt', exact:true }).waitFor();
  await page.locator('button.passage', { hasText:'A second' }).waitFor();
  await page.locator('#nav-codes').click();
  await page.getByRole('button', { name:'View code Child', exact:true }).click();
  const sources = await page.locator('#view li[data-group] .meta').allTextContents();
  assert.deepEqual(sources, ['Transcript: one.txt', 'Transcript: second.txt']);

  // A fresh load still needs no connection and keeps every record in the one file.
  await page.reload();
  await page.getByRole('heading', { name:'Web study', exact:true }).waitFor();
  assert.equal(await page.evaluate(() => window.__t07Pwned), undefined);
  assert.deepEqual(errors, [], 'no JavaScript errors in the exported page');
  assert.ok(requests.every(u => u.startsWith('file://')), 'only the local HTML file is requested: ' + requests);
  assert.equal(await page.evaluate(() => localStorage.length), 0);

  // A transcript with no empty lines is one very tall paragraph. The details still open right under the chosen line.
  const lines = Array.from({ length:80 }, (_, i) => 'Speaker: this is line ' + i + ' of a long talk.'), tall = lines.join('\n'), at = tall.indexOf('this is line 40');
  const long = { project:{ name:'Tall' }, files:[{ id:'t', name:'tall.txt', text:tall, added:'2026-12-22T00:00:00.000Z' }], codes:[{ id:'k', name:'Forty' }],
    codings:[{ fileId:'t', codeId:'k', start:at, end:at + 15, text:'this is line 40' }], passageMemos:[] };
  fs.writeFileSync(exportPath, require('../web-export.js').createHtml(long));
  await page.goto('file://' + exportPath);
  await page.getByRole('button', { name:/^Codes/ }).click();
  await page.getByRole('button', { name:'View code Forty', exact:true }).click();
  await page.getByRole('button', { name:/^Show in transcript/ }).click();
  assert.ok(await focused(page, '#passage-heading'));
  const line = await page.locator('button.passage.chosen').boundingBox(), under = await page.locator('.panel').boundingBox(), screen = page.viewportSize().height;
  assert.ok(line.y >= 0 && under.y > line.y && under.y - line.y < 120 && under.y < screen - 80, 'both are on the screen: ' + [line.y, under.y, screen]);
  await page.locator('.panel blockquote').first().click();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.panel').count(), 0, 'Escape closes the details after a click inside them');
  assert.equal(await page.locator('article.transcript').textContent(), tall, 'the words are whole again');
  await exportCtx.close();
  fs.unlinkSync(exportPath);
  console.log('  T07 standalone web page, offline file open, codes, overlaps, memos and keyboard paths', label);
};
