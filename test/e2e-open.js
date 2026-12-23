// SPDX-License-Identifier: AGPL-3.0-only
// T08 and T16 browser paths. Called by e2e.js; requires Playwright but performs no network requests beyond the local app.
const assert = require('assert');
const fs = require('fs');

module.exports = async function t08(browser, url, label, origin, external, isLocal) {
  const ctx = await browser.newContext();
  ctx.on('request', request => { if (!isLocal(request.url(), origin)) external.push(request.url()); });
  const page = await ctx.newPage();
  await page.goto(url);
  const projectId = await page.evaluate(async () => {
    const S = window.MarginStore;
    const store = S.createStore(S.idbBackend(), () => '2026-12-22T00:00:00.000Z');
    const project = (await store.create('Open data study')).project;
    const text = 'Alpha beta.\n\nSecond 🏠 sentence.';
    const transcript = (await store.addFile(project.id, { name: 'one.txt', text, words: 5, bytes: 30 })).file;
    const recording = (await store.addFile(project.id, { name: 'talk.wav', kind: 'audio', mime: 'audio/wav', duration: 60,
      bytes: 3, blob: new Blob(['abc'], { type: 'audio/wav' }) })).file;
    const home = (await store.createCode(project.id, 'Home')).code;
    const noise = (await store.createCode(project.id, 'Noise')).code;
    await store.updateCode(home.id, { description: 'Life at home.', example: 'Alpha.', memo: 'A saved code memo.' });
    await store.updateCode(noise.id, { parentId: home.id });
    await store.addCodings(project.id, transcript.id, [home.id, noise.id], { start: 0, end: 5 });
    await store.addCodings(project.id, recording.id, [home.id], { start: 10.25, end: 40.5 });
    await store.setPassageMemo(project.id, transcript.id, 0, 5, '=not a spreadsheet formula');
    const start = text.indexOf('Second'), end = start + 'Second 🏠'.length;
    await store.setPassageMemo(project.id, transcript.id, start, end, 'A memo with no codes.');
    await store.setPassageMemo(project.id, recording.id, 10.25, 40.5, 'A recording memo.');
    await store.setProjectMemo(project.id, 'The saved project memo.\n<script>window.__t08Pwned=1<\/script>');
    const request = await store.startAiLog(project.id, { purpose: 'Suggest codes for a passage', place: 'computer', provider: 'ollama',
      model: 'local-test', sentTo: 'Nowhere. It ran in Ollama on this computer.', system: 'System <&> instructions', prompt: 'CODES:\nnone\n\nTRANSCRIPT:\nAlpha',
      from: { fileId: transcript.id, file: transcript.name, scope: 'passage', start: 0, end: 5 } });
    if (request.error) throw new Error(request.error);
    await store.finishAiLog(request.entry.id, { status: 'done', response: '<Home & care>', model: 'local-test' });
    return project.id;
  });
  await page.reload();
  await page.getByRole('button', { name: 'Open project Open data study' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Open data study' }).waitFor();
  await page.getByText('Project "Open data study" opened.').waitFor();
  assert.equal(await page.locator('#pmemo').inputValue(), 'The saved project memo.\n<script>window.__t08Pwned=1<\/script>');
  await page.locator('#pmemo').fill('This draft is not saved and must not be exported.');
  await page.locator('#nav-export').click();
  await page.locator('#status', { hasText: 'Your memo on this project is not saved yet.' }).waitFor();
  await page.getByRole('heading', { name: 'Download a report or data files' }).waitFor();
  await page.getByText('Markdown, JSON and CSV files also leave out the AI log; the Word report and AI methods appendix include it.').waitFor();
  await page.getByText('If you paste a report into an AI, that company may receive the text.').waitFor();

  const buttons = {
    word: 'Download report (Word)',
    markdown: 'Download report (Markdown)',
    'ai-log': 'Download AI methods appendix (Word)',
    json: 'Download codes, passages and memos (JSON)',
    codes: 'Download codes (CSV)',
    passages: 'Download passages (CSV)',
    memos: 'Download memos (CSV)'
  };
  for (const [kind, name] of Object.entries(buttons)) {
    const button = page.getByRole('button', { name, exact: true });
    assert.equal(await button.count(), 1, kind + ' button');
    const describedBy = await button.getAttribute('aria-describedby');
    for (const id of describedBy.split(' ')) assert.ok(await page.locator('#' + id).textContent(), id + ' explains the button');
  }

  const inView = sel => page.locator(sel).evaluate(e => { const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; });
  async function takeDownload(kind) {
    const button = page.getByRole('button', { name: buttons[kind], exact: true });
    const waiting = page.waitForEvent('download');
    await button.focus();
    await page.keyboard.press('Enter');
    const download = await waiting;
    const bytes = fs.readFileSync(await download.path());
    const text = kind === 'word' || kind === 'ai-log' ? '' : bytes.toString('utf8');
    await page.locator('#export-open-msg').getByText('Download started: "' + download.suggestedFilename() + '"').waitFor();
    assert.ok(await inView('#export-open-msg'), 'the message shows on the screen');
    assert.equal(await button.evaluate(b => document.activeElement === b), true, 'the keyboard stays on the pressed button');
    assert.equal(await button.isEnabled(), true, 'export button is ready again');
    assert.ok(!/file saved|export saved/i.test(await page.locator('#export-open-msg').textContent()), 'a started download is not called saved');
    assert.ok(!/Open data study|one\.txt|talk\.wav/.test(await page.title()), 'download never puts research names in the page title');
    return { name: download.suggestedFilename(), text, bytes };
  }

  const markdown = await takeDownload('markdown');
  assert.equal(markdown.name, 'Open data study.md');
  assert.ok(markdown.text.includes('# Open data study'));
  assert.ok(markdown.text.includes('The saved project memo.\n<script>window.__t08Pwned=1<\/script>'));
  assert.ok(!markdown.text.includes('This draft is not saved'), 'unsaved memo draft is not exported');
  assert.ok(markdown.text.includes('Alpha beta.\n\nSecond 🏠 sentence.'), 'full transcript is included');
  assert.ok(markdown.text.includes('Codes:\n\n- Home\n- Noise\n'));
  assert.ok(markdown.text.includes('A memo with no codes.'));
  assert.ok(markdown.text.includes('0:10.25 to 0:40.5'));
  assert.ok(!markdown.text.includes('This draft is not saved'));
  assert.ok(!markdown.text.includes('System <&> instructions'));
  assert.ok(!markdown.text.includes('<Home & care>'));

  const json = await takeDownload('json');
  assert.equal(json.name, 'Open data study.open-data.json');
  const doc = JSON.parse(json.text);
  assert.equal(doc.format, 'margin-qda-open-data');
  assert.equal(doc.version, 1);
  assert.equal(doc.project.memo, 'The saved project memo.\n<script>window.__t08Pwned=1<\/script>');
  assert.deepEqual(doc.summary, { transcript_count: 1, recording_count: 1, code_count: 2,
    passage_count: 3, tagged_passage_count: 2, memo_count: 5 });
  assert.equal(doc.passages[0].text, 'Alpha');
  assert.deepEqual(doc.passages[0].codes.map(code => code.name), ['Home', 'Noise']);
  assert.equal(doc.passages[1].text, 'Second 🏠');
  assert.equal(doc.passages[2].file_type, 'audio');
  assert.equal(doc.memos.filter(memo => memo.scope === 'project').length, 1);
  assert.equal(doc.memos.filter(memo => memo.scope === 'code').length, 1);
  assert.equal(doc.memos.filter(memo => memo.scope === 'passage').length, 3);
  assert.deepEqual(doc.files.map(f => Object.keys(f).join()), Array(2).fill('id,name,file_type,added,duration'), 'files are named only: no text and no recording');
  assert.equal(json.text.includes('This draft is not saved'), false);

  const codes = await takeDownload('codes');
  assert.equal(codes.name, 'Open data study.codes.csv');
  assert.equal(codes.text.charAt(0), '\uFEFF');
  assert.ok(codes.text.includes('"name","parent_name","passage_count"'));
  assert.ok(codes.text.includes('"Open data study","' + doc.codes[0].id + '",'));
  assert.ok(codes.text.includes('"Home"'));
  assert.ok(codes.text.includes('"Life at home."'));
  assert.ok(codes.text.includes('"parent_id"'));

  const passages = await takeDownload('passages');
  assert.equal(passages.name, 'Open data study.passages.csv');
  assert.ok(passages.text.includes('"file_name","text","code_names"'));
  assert.ok(passages.text.includes('"Open data study","' + doc.passages[0].id + '",'));
  assert.ok(passages.text.includes('"Second 🏠"'));
  assert.ok(passages.text.includes('"0:10.25 to 0:40.5"'));
  assert.ok(passages.text.includes('"Home; Noise"'), 'code names read plainly in one cell');

  const memos = await takeDownload('memos');
  assert.equal(memos.name, 'Open data study.memos.csv');
  assert.ok(memos.text.includes('"\'=not a spreadsheet formula"'), 'formula-like research text is protected');
  assert.ok(memos.text.includes('"A recording memo."'));
  assert.ok(memos.text.includes('"The saved project memo.\n<script>window.__t08Pwned=1<\/script>"'));
  assert.equal(memos.text.includes('This draft is not saved'), false);

  const word = await takeDownload('word');
  const appendix = await takeDownload('ai-log');
  assert.equal(word.name, 'Open data study.docx');
  assert.equal(appendix.name, 'Open data study.methods-appendix.docx');
  for (const file of [word, appendix]) assert.deepEqual(Array.from(file.bytes.slice(0, 4)), [0x50, 0x4B, 3, 4], file.name + ' is a DOCX ZIP package');
  async function readWord(file) {
    return page.evaluate(async bytes => {
      const prepared = await window.MarginImport.prepare('download.docx', new Uint8Array(bytes));
      if (prepared.error) throw new Error(prepared.error);
      return prepared.text;
    }, Array.from(file.bytes));
  }
  const wordText = await readWord(word), appendixText = await readWord(appendix);
  for (const expected of ['The saved project memo.', 'Alpha beta.', 'Second 🏠 sentence.', 'A memo with no codes.',
    'AI methods appendix', 'System <&> instructions', '<Home & care>', 'AI requests recorded: 1']) {
    assert.ok(wordText.includes(expected), 'Word report: ' + expected);
  }
  for (const expected of ['AI methods appendix', 'System <&> instructions', '<Home & care>', 'AI requests recorded: 1',
    'Nowhere. It ran in Ollama on this computer.', 'Log entries']) {
    assert.ok(appendixText.includes(expected), 'AI appendix: ' + expected);
  }
  assert.ok(!appendixText.includes('The saved project memo.'), 'the standalone appendix does not copy the project memo');
  assert.ok(!appendixText.includes('Second 🏠 sentence.'), 'the standalone appendix does not copy the full transcript');
  assert.ok(!appendixText.includes('This draft is not saved'));
  assert.equal(await page.evaluate(() => window.__t08Pwned), undefined, 'reading either Word export never runs research HTML');

  const countsBefore = await page.evaluate(async id => {
    const store = window.MarginStore.createStore(window.MarginStore.idbBackend());
    const data = (await store.exportProject(id)).data;
    return [data.files.length, data.codes.length, data.codings.length, data.passageMemos.length, data.aiLog.length];
  }, projectId);
  assert.deepEqual(countsBefore, [2, 2, 3, 3, 1], 'exports do not add, remove or change stored work');
  assert.equal(await page.evaluate(() => window.__t08Pwned), undefined, 'research HTML never runs in marginQDA');

  // A browser download failure leaves the project intact and says what to do next.
  await page.evaluate(() => {
    const original = URL.createObjectURL;
    URL.createObjectURL = function () { URL.createObjectURL = original; throw new Error('forced download failure'); };
  });
  await page.getByRole('button', { name: buttons.codes, exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.locator('#export-open-msg').getByText('marginQDA could not make that file. Nothing was downloaded.').waitFor();
  assert.ok(await inView('#export-open-msg'), 'the failure shows on the screen');
  assert.equal(await page.getByRole('button', { name: buttons.codes, exact: true }).evaluate(b => document.activeElement === b), true, 'the keyboard stays on the button after a failure');
  await page.getByRole('button', { name: buttons.codes, exact: true }).waitFor();
  const afterFailure = await page.evaluate(async id => {
    const store = window.MarginStore.createStore(window.MarginStore.idbBackend());
    return (await store.exportProject(id)).data.codings.length;
  }, projectId);
  assert.equal(afterFailure, 3);

  await page.evaluate(() => {
    const original = URL.createObjectURL;
    URL.createObjectURL = function () { URL.createObjectURL = original; throw new Error('forced Word download failure'); };
  });
  const wordButton = page.getByRole('button', { name: buttons.word, exact: true });
  await wordButton.focus();
  await page.keyboard.press('Enter');
  await page.locator('#export-open-msg').getByText('marginQDA could not make that file. Nothing was downloaded.').waitFor();
  assert.ok(await inView('#export-open-msg'), 'the Word failure shows on the screen');
  assert.equal(await wordButton.evaluate(b => document.activeElement === b), true, 'the keyboard stays on the Word button after a failure');
  assert.equal(await wordButton.isEnabled(), true);
  const logAfterFailure = await page.evaluate(async id => {
    const store = window.MarginStore.createStore(window.MarginStore.idbBackend());
    return (await store.exportProject(id)).data.aiLog.length;
  }, projectId);
  assert.equal(logAfterFailure, 1);

  // A transcript was removed, but its words are still in the AI log: marginQDA says so before it makes a Word file.
  await page.evaluate(async id => {
    const store = window.MarginStore.createStore(window.MarginStore.idbBackend()), first = (await store.exportProject(id)).data.aiLog[0];
    await store.removeFile(first.fileId, false);
  }, projectId);
  await page.reload();
  const gone = page.locator('#export-gone');
  await page.locator('#export-ai-log').click();
  await gone.getByText('but the AI log still has words from it').waitFor();
  await page.waitForFunction(() => document.activeElement.id === 'export-gone-h');
  await page.keyboard.press('Escape');
  assert.equal(await gone.isVisible(), false);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'export-ai-log');
  await page.locator('#export-ai-log').click();
  const pending = page.waitForEvent('download');
  await page.locator('#export-gone-yes').click();
  await pending;
  assert.equal(await gone.isVisible(), false);
  await page.waitForFunction(() => document.activeElement.id === 'export-ai-log');
  // A yes counts only for the transcripts that the note named.
  await page.locator('#export-word').click();
  await gone.waitFor();
  await page.evaluate(async id => {
    const store = window.MarginStore.createStore(window.MarginStore.idbBackend());
    const f = (await store.addFile(id, { name: 'late.txt', text: 'Later words.', words: 2, bytes: 12 })).file;
    const r = await store.startAiLog(id, { purpose: 'Suggest codes for a passage', place: 'computer', provider: 'ollama', model: 'm', sentTo: 'Nowhere.', system: '', prompt: 'x\n\nTRANSCRIPT:\nLater',
      from: { fileId: f.id, file: f.name, scope: 'passage', start: 0, end: 5 } });
    if (r.error) throw new Error(r.error);
    await store.removeFile(f.id, false);
  }, projectId);
  await page.locator('#export-gone-yes').click();
  await gone.getByText('"late.txt"').waitFor();
  await page.locator('#export-gone-log').click();
  await page.locator('#ailog-h').waitFor();
  for (let left = 2; left; left--) {
    await page.locator('[data-clear]').first().click();
    await page.locator('[data-clear-yes]').click();
    await page.waitForFunction(n => document.querySelectorAll('[data-clear]').length === n, left - 1);
  }
  await page.locator('#ailog-back').click();
  await page.locator('#nav-export').click();
  const clean = page.waitForEvent('download');
  await page.locator('#export-ai-log').click();
  const cleaned = await readWord({ bytes: fs.readFileSync(await (await clean).path()) });
  assert.ok(cleaned.includes('[removed]') && !cleaned.includes('<Home & care>'), 'after clearing there is no question, and the words are gone');

  await ctx.close();
  console.log('  T08 open data and T16 Word report and AI appendix by keyboard, local read-back, failure and no network', label);
};
