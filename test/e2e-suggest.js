// SPDX-License-Identifier: AGPL-3.0-only
// T13: AI suggests codes, run by e2e.js on file:// and http://. Ollama is a stand-in; the sealed page, the log and the storage are real.
const assert = require('assert');
const path = require('path');
const SHOTS = process.env.SHOTS;

const PARAS = ['Interviewer: What was the first week like?',
  'Maria: I almost cried. I thought, okay, it is not just me. Then the group chat started.',
  'Maria: Put all the due dates in one place. That is my big dream.',
  'Maria: My sister made me a paper map of the website. I still use it.'];
const TEXT = PARAS.join('\n\n');
const ANSWER = ['QUOTE: "I ALMOST cried."\nCODE: Relief <b>now</b>\nWHY: She learns that <i>others</i> feel the same.',
  'QUOTE: Put all the due dates in one place.\nCODE: clear dates\nWHY: She asks for one list.',
  'QUOTE: My sister made me a paper map of the website.\nCODE: Family help\nWHY: Her sister helps.',
  'QUOTE: I love every exam.\nCODE: Exams\nWHY: Not in the transcript.'].join('\n\n');

async function e2eSuggest(browser, url, label, origin, external, isLocal) {
  const net = { chats: [], answer: ANSWER, hold: false, cloud: 0 };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
  const HOSTS = /^(https:\/\/api\.anthropic\.com|http:\/\/localhost:11434)\//;
  async function start(o = {}) {
    const ctx = await browser.newContext({ viewport: o.viewport || { width: 1280, height: 850 }, colorScheme: o.dark ? 'dark' : 'light' });
    if (o.dark) await ctx.addInitScript(() => { if (window === top) localStorage.setItem('margin-qda-look', 'dark'); });   // dark is a choice now
    ctx.on('request', r => { const u = r.url(); if (!isLocal(u, origin) && !HOSTS.test(u)) external.push(u); });
    await ctx.route(HOSTS, async route => {
      const u = new URL(route.request().url());
      if (u.port !== '11434') { net.cloud++; return route.abort(); }
      if (u.pathname === '/api/show') return route.fulfill({ headers: cors, body: JSON.stringify({ model_info: { 'g.context_length': 131072 }, capabilities: ['completion', 'thinking'] }) });
      net.chats.push(JSON.parse(route.request().postData()));
      if (net.hold) return;
      return route.fulfill({ headers: cors, body: JSON.stringify({ model: 'gemma4:12b', message: { content: net.answer }, done: true, done_reason: 'stop' }) + '\n' });
    });
    const page = await ctx.newPage();
    page.on('pageerror', e => { throw e; });
    page.setDefaultTimeout(10000);
    await page.goto(url);
    await page.getByLabel('Project name').fill('Suggest');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Open project Suggest' }).click();
    await page.getByText('Project "Suggest" opened.').waitFor();
    await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles({ name: 'maria.txt', mimeType: 'text/plain', buffer: Buffer.from(TEXT) });
    await page.getByRole('button', { name: 'Read maria.txt' }).click();
    await page.locator('#text p').nth(3).waitFor();
    return { ctx, page };
  }
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'sg-' + name + '.png'), fullPage: false }); };
  const see = (page, sel, words) => page.locator(sel, { hasText: words }).waitFor();
  const focused = (page, sel) => page.waitForFunction(s => document.activeElement === document.querySelector(s), sel);
  const choose = (page, p) => page.evaluate(p => MarginStore.createStore(MarginStore.idbBackend()).changeSetting('ai', s => Object.assign({ id: 'ai', models: {} }, s, { choice: p, models: { ollama: 'gemma4:12b', claude: 'claude-one' } })), p);
  const data = page => page.evaluate(async () => { const s = MarginStore.createStore(MarginStore.idbBackend()), p = (await s.list())[0]; return { codes: (await s.listCodes(p.id)).map(c => c.name), codings: (await s.listCodings(p.id)).map(c => c.text), log: await s.listAiLog(p.id) }; });

  const { ctx, page } = await start();
  if (label === 'file://') {
    await see(page, '#sg-where', 'AI does not work in this copy');
    assert.equal(await page.locator('#sg-file').isVisible(), false, 'nothing is offered that cannot work');
    await ctx.close();
    console.log('  T13 AI suggestions explain why they are not there', label);
    return;
  }

  // ----- no AI yet: the settings open, and lead back to the transcript -----
  await see(page, '#sg-where', 'No AI is chosen');
  await see(page, '#sg-need', 'a free program that runs AI on this computer');
  assert.equal(await page.locator('#sg-need a').getAttribute('href'), 'https://ollama.com/download');
  assert.equal(await page.locator('#sg-file').isVisible(), false);
  await page.locator('#sg-need').scrollIntoViewIfNeeded(); await shot(page, 'need');
  await choose(page, 'builtin');   // from an older marginQDA: it is not used for codes
  await page.reload();
  await see(page, '#sg-where', 'marginQDA uses the built-in AI. Nothing leaves this computer. It does not suggest codes.');
  await see(page, '#sg-need', 'you need one of these');
  assert.equal(await page.locator('#sg-file').isVisible(), false);
  await page.locator('#sg-setup').click();
  await focused(page, '#ai-h');
  await page.locator('#ai-k-builtin').waitFor();
  await see(page, '#ai-first', 'The built-in AI does not suggest codes. Choose Ollama or your own key below.');
  assert.equal(await page.locator('input[name=ai-kind]:checked').count(), 0, 'it is not picked for the person');
  await page.locator('#ai-k-builtin').check();
  await see(page, '#ai-b-about', 'there is nothing to set up');
  assert.equal(await page.locator('#ai-b-go').isVisible(), false, 'no download for an AI that nothing uses');
  await choose(page, null);
  await page.getByRole('button', { name: 'Back to the transcript' }).click();
  await page.locator('#sg-setup').click();
  await focused(page, '#ai-h');
  await see(page, '#ai-first', 'AI is not ready for this project yet. Start with Check this computer.');
  assert.equal(await page.locator('#ai-now-back').isVisible(), false);
  assert.equal(net.chats.length, 0);
  await page.getByRole('button', { name: 'Back to the transcript' }).click();
  await page.locator('#sg-setup').waitFor();
  await choose(page, 'ollama');   // set up in another window
  await page.locator('#sg-setup').focus();
  await page.keyboard.press('Enter');
  await see(page, '#sg-msg', 'AI is ready. You can ask for suggestions now.');
  await focused(page, '#sg-file');
  await choose(page, 'builtin');   // and changed there again: nothing is asked
  await page.keyboard.press('Enter');
  await focused(page, '#ai-h');
  assert.equal(net.chats.length, 0);
  await choose(page, 'ollama');
  await page.reload();
  await see(page, '#ai-first', 'AI is ready for this project.');
  await page.locator('#ai-now-back').click();
  await see(page, '#sg-where', 'marginQDA uses Ollama, with the model gemma4:12b. Nothing leaves this computer.');

  // ----- stop -----
  net.hold = true;
  await page.locator('#sg-file').focus();
  await page.keyboard.press('Enter');
  await focused(page, '#sg-stop');
  await see(page, '#sg-step', 'Reading.');
  await page.waitForFunction(() => !document.getElementById('sg-work').hidden);
  while (!net.chats.length) await page.waitForTimeout(20);
  await page.keyboard.press('Enter');
  await see(page, '#sg-msg', 'Stopped after 0 of 1 part.');
  await focused(page, '#sg-file');
  net.hold = false;

  // ----- the whole transcript -----
  await page.keyboard.press('Enter');
  await see(page, '#sg-msg', 'The AI made 3 suggestions. Decide about each one. Nothing is tagged until you accept it.');
  await see(page, '#sg-msg', 'marginQDA left out 1 suggestion, because it did not find the quoted words in your transcript.');
  await focused(page, '#sg-h2');
  const sent = net.chats[net.chats.length - 1];
  assert.ok(sent.think === false && sent.messages[1].content.endsWith(TEXT) && sent.messages[1].content.startsWith('CODEBOOK: empty'));
  await see(page, '#sg-h2', 'Suggestion 1 of 3');
  assert.equal(await page.locator('#sg-code').textContent(), 'Relief <b>now</b>');
  assert.equal(await page.locator('#sg-quote').textContent(), '“I almost cried”', 'the words are the transcript\'s own');
  assert.equal(await page.locator('#sg-card b, #sg-card i').count(), 0, 'an answer is shown as plain text');
  assert.equal(await page.locator('#text .hinted').textContent(), 'I almost cried');
  assert.deepEqual((await data(page)).codings, [], 'nothing is tagged before a decision');
  await shot(page, 'card');

  // ----- reject, undo, next and previous -----
  await page.locator('#sg-reject').focus();
  await page.keyboard.press('Enter');
  await see(page, '#coding-msg', 'Rejected Relief <b>now</b> for “I almost cried”. Nothing was tagged.');
  await focused(page, '#sg-h2');
  await see(page, '#sg-h2', 'Suggestion 1 of 2');
  await see(page, '#sg-jump', 'AI suggestions (2 waiting)');
  await page.locator('#sg-again', { hasText: 'Bring back 1 rejected suggestion' }).click();   // later on, when Undo is gone
  await see(page, '#coding-msg', 'Brought back 1 suggestion to decide.');
  await see(page, '#sg-h2', 'Suggestion 1 of 3');
  await page.locator('#sg-reject').click();
  await see(page, '#sg-h2', 'Suggestion 1 of 2');
  await page.locator('#coding-undo-btn').click();
  await see(page, '#coding-msg', 'Undone. The suggestion is back to decide.');
  await see(page, '#sg-h2', 'Suggestion 1 of 3');
  await page.locator('#sg-prev').click();
  await see(page, '#sg-h2', 'Suggestion 3 of 3');
  await focused(page, '#sg-prev');
  await see(page, '#sg-live', 'Code: Family help. “My sister made me a paper map of the website” Why: Her sister helps.');
  await page.locator('#sg-next').click();
  await see(page, '#sg-h2', 'Suggestion 1 of 3');

  // ----- change: the name, the passage; Escape gives up; an empty name is refused -----
  await page.locator('#sg-edit').click();
  await focused(page, '#sg-name');
  await page.keyboard.press('Escape');
  await focused(page, '#sg-edit');
  await page.keyboard.press('Enter');
  await page.locator('#sg-name').fill(' ');
  await page.locator('#sg-save').click();
  await see(page, '#sg-name-err', 'Please type a name for the code.');
  await focused(page, '#sg-name');
  await page.locator('#sg-name').fill('Not alone');
  await page.locator('#sg-e-late').click();
  await page.locator('#sg-e-late').click();
  await see(page, '#sg-now', '“I almost cried. I thought, okay, it is not just me.”');
  await shot(page, 'change');
  await page.locator('#sg-name').press('Enter');
  await see(page, '#coding-msg', 'Tagged “I almost cried. I thought, okay, it is not just me.” with Not alone. Not alone is now in your codebook.');
  await focused(page, '#sg-h2');
  await page.locator('#text mark.coded', { hasText: 'I almost cried. I thought, okay, it is not just me.' }).waitFor();
  assert.deepEqual((await data(page)).codes, ['Not alone']);

  // ----- accept, with a code that is there already; the rest are kept over a reload -----
  await page.locator('#code-name').fill('Clear dates');
  await page.keyboard.press('Enter');
  await see(page, '#sg-kind', 'This code is in your codebook.');
  assert.equal(await page.locator('#sg-code').textContent(), 'Clear dates');
  await page.reload();
  await see(page, '#sg-h2', 'Suggestion 1 of 2');
  await page.locator('#sg-accept').click();
  await see(page, '#coding-msg', 'Tagged “Put all the due dates in one place” with Clear dates.');
  await page.locator('#coding-undo-btn').click();
  await see(page, '#sg-h2', 'Suggestion 1 of 2');
  assert.deepEqual((await data(page)).codes, ['Clear dates', 'Not alone'], 'a code of the person\'s own stays');
  await page.locator('#sg-accept').click();
  await see(page, '#coding-msg', 'Tagged “Put all');
  await page.locator('#sg-accept').click();
  await see(page, '#coding-msg', 'That was the last suggestion.');
  await focused(page, '#sg-h');
  assert.equal(await page.locator('#text .hinted').count(), 0);

  // ----- the AI was changed in another window: the line on screen is put right before anything is sent -----
  const before = net.chats.length;
  await page.evaluate(() => MarginStore.createStore(MarginStore.idbBackend()).changeSetting('ai', s => Object.assign({}, s, { models: Object.assign({}, s.models, { ollama: 'other:1b' }) })));
  await page.locator('#sg-file').click();
  await see(page, '#sg-err', 'The AI was changed in another window, so nothing was sent.');
  await see(page, '#sg-where', 'other:1b');
  assert.equal(net.chats.length, before);
  await choose(page, 'ollama');
  await page.locator('#sg-file').click();
  await see(page, '#sg-where', 'gemma4:12b');

  // ----- one passage -----
  await page.locator('#sg-passage').click();
  await see(page, '#sg-err', 'Pick a passage first.');
  await focused(page, '#text');
  net.answer = 'CODE: Making a guide\nWHY: A map helps.\n\nCODE: Family help\nWHY: Her sister.';
  await page.locator('#text p').nth(3).click();
  await page.keyboard.press('ArrowDown');
  await page.locator('#sg-passage').click();
  await see(page, '#sg-h2', 'Suggestion 1 of ');
  const one = net.chats[net.chats.length - 1].messages[1].content;
  assert.ok(one.includes('- Clear dates') && !one.includes('Interviewer:'), 'only the passage and the codebook are sent');
  await page.locator('#sg-area button:visible', { hasText: 'Reject' }).last().click();
  await see(page, '#coding-msg', 'Nothing was tagged.');
  // the same idea again, after it was rejected: said in words, with no empty promise of a suggestion
  await page.locator('#text p').nth(3).click();
  await page.keyboard.press('ArrowDown');
  await page.locator('#sg-passage').click();
  await see(page, '#sg-msg', 'that you already have or already decided about.');
  // nothing usable, and nothing at all
  net.answer = 'Sorry, here is a poem.';
  await page.locator('#sg-file').click();
  await see(page, '#sg-msg', 'The answer for 1 part could not be used');
  net.answer = 'NONE';
  await page.locator('#sg-file').click();
  await page.waitForFunction(() => document.getElementById('sg-msg').textContent === 'The AI made no new suggestions.');

  // ----- leaving while it works stops it and says so -----
  net.hold = true;
  await page.locator('#sg-file').click();
  await focused(page, '#sg-stop');
  await page.locator('#back-project').click();
  await see(page, '#status', 'The AI stopped, because you left the transcript.');
  net.hold = false;

  // ----- the log has every step -----
  const log = (await data(page)).log;
  assert.deepEqual([...new Set(log.map(e => e.decision).filter(Boolean))].sort(), ['accepted', 'changed', 'rejected', 'undone']);
  await page.locator('#ai-project-log').click();
  await see(page, '#ailog-list', 'You changed a suggested code and accepted it');
  const li = page.locator('#ailog-list li', { hasText: 'You changed a suggested code' });
  for (const w of ['Suggested code: Relief <b>now</b>', 'Code you used: Not alone', 'Passage you tagged: I almost cried. I thought', 'Transcript: maria.txt', 'Ollama, gemma4:12b']) assert.ok((await li.textContent()).includes(w), w);
  await shot(page, 'log');

  // ----- a participant withdraws: the transcript goes, and its words in the log with it (T13b) -----
  const words = ['almost cried', 'due dates', 'paper map', 'Her sister', 'maria.txt', 'big dream'];
  const inStore = () => page.evaluate(async words => { const s = MarginStore.createStore(MarginStore.idbBackend()), all = []; for (const p of await s.list()) all.push((await s.exportProject(p.id)).data); const t = JSON.stringify(all); return words.filter(w => t.includes(w)); }, words);
  await page.locator('#ailog-back').click();
  await page.getByRole('button', { name: 'Remove maria.txt' }).click();
  await see(page, '#remove-log-hint', 'The AI log also has words from it');
  assert.equal(await page.locator('#remove-log').isChecked(), false);
  await shot(page, 'remove');
  await page.locator('#remove-yes').click();   // not ticked: the words stay in the log
  await see(page, '#status', 'You can clear them in the AI log.');
  await page.locator('#undo-btn').click();
  await see(page, '#status', 'Put "maria.txt" back.');
  await page.getByRole('button', { name: 'Remove maria.txt' }).click();
  await page.locator('#remove-yes').click();
  await see(page, '#status', 'You can clear them in the AI log.');
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles({ name: 'ben.txt', mimeType: 'text/plain', buffer: Buffer.from('Ben says nothing of the kind.') });
  await page.getByRole('button', { name: 'Remove ben.txt' }).click();
  await page.locator('#remove-yes').click();
  await see(page, '#status', 'Removed "ben.txt"');
  assert.ok(!(await page.locator('#status').textContent()).includes('AI log'), 'nothing is said about a transcript that no AI saw');
  await page.locator('#ai-project-log').click();
  await see(page, '#ailog-gone', 'Words from removed transcripts');
  await shot(page, 'gone');
  await page.locator('[data-clear]').click();
  await focused(page, '[data-clear-no]');
  await page.keyboard.press('Escape');
  await focused(page, '[data-clear]');
  assert.ok((await inStore()).length > 3);
  await page.keyboard.press('Enter');
  // a write that fails is said, and nothing is claimed
  await page.evaluate(() => { const real = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function () { IDBObjectStore.prototype.put = real; const r = real.apply(this, arguments); r.onsuccess = () => r.transaction.abort(); return r; }; });
  await page.locator('[data-clear-yes]').click();
  await see(page, '#ailog-msg', 'Problem: marginQDA could not clear the words');
  assert.ok((await inStore()).length > 3);
  await page.locator('[data-clear-yes]').dblclick();
  await see(page, '#ailog-msg', 'Cleared from ');
  await page.waitForTimeout(200);
  await see(page, '#ailog-msg', 'Cleared from ');
  await focused(page, '#ailog-h');
  assert.equal(await page.locator('#ailog-gone').isVisible(), false);
  await see(page, '#ailog-list', 'You cleared the words of a removed transcript');
  await see(page, '#ailog-list', 'You changed a suggested code and accepted it');
  assert.deepEqual(await inStore(), [], 'none of its words are left anywhere in the browser');
  const shownWords = await page.evaluate(words => { document.getElementById('undo-text').textContent = '';   // Undo is still offered, and names it
     document.querySelectorAll('#ailog-list details').forEach(d => { d.open = true; }); return new Promise(r => setTimeout(() => r(words.filter(w => document.body.textContent.includes(w))), 200)); }, words);
  assert.deepEqual(shownWords, [], 'nor on the page');
  await shot(page, 'cleared');
  // and in one step, with the box ticked
  await page.locator('#ailog-back').click();
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles({ name: 'maria.txt', mimeType: 'text/plain', buffer: Buffer.from(TEXT) });
  await page.getByRole('button', { name: 'Read maria.txt' }).click();
  net.answer = ANSWER;
  await page.locator('#sg-file').click();
  await see(page, '#sg-h2', 'Suggestion 1 of');
  await page.locator('#back-project').click();
  await page.getByRole('button', { name: 'Remove maria.txt' }).click();
  await page.locator('#remove-log').check();
  await page.locator('#remove-yes').click();
  await see(page, '#status', 'Its words were cleared from 1 entry of the AI log');
  assert.deepEqual(await inStore(), []);
  await page.locator('#nav-export').click();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save project as a file' }).click()]);
  const saved = require('fs').readFileSync(await file.path(), 'utf8');
  assert.deepEqual([JSON.parse(saved).version, words.filter(w => saved.includes(w))], [6, []], 'the saved project file has none of them');
  await page.locator('#nav-files').click();
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles({ name: 'maria.txt', mimeType: 'text/plain', buffer: Buffer.from(TEXT) });
  await page.getByRole('button', { name: 'Read maria.txt' }).waitFor();
  await page.locator('#ai-project-log').click();

  // ----- a company's AI without permission for this project: nothing is sent -----
  await choose(page, 'claude');
  await page.evaluate(() => MarginStore.createStore(MarginStore.idbBackend()).putSetting({ id: 'ai-key:claude', key: 'sk-ant-' + 'k'.repeat(30) }));
  await page.locator('#ailog-back').click();
  await page.getByRole('button', { name: 'Read maria.txt' }).click();
  await see(page, '#sg-where', 'You have not allowed Claude for this project');
  await page.locator('#sg-file').click();
  await see(page, '#ai-allow-h', 'Allow Claude for "Suggest"?');
  await see(page, '#ai-first', 'AI is not ready for this project yet. Finish the steps here.');
  await page.locator('#ai-allow-yes').check();
  await page.locator('#ai-allow-go').click();
  await see(page, '#ai-first', 'AI is ready for this project.');
  // the key is forgotten, here or in another tab: it is not ready any more
  const key = () => page.evaluate(() => MarginStore.createStore(MarginStore.idbBackend()).putSetting({ id: 'ai-key:claude', key: 'sk-ant-' + 'k'.repeat(30) }));
  await page.locator('#ai-c-forget').click();
  await see(page, '#ai-first', 'AI is not ready for this project yet.');
  assert.equal(await page.locator('#ai-now-back').isVisible(), false);
  await key();
  await page.reload();
  await see(page, '#ai-first', 'AI is ready for this project.');
  const tab = await ctx.newPage();
  await tab.goto(page.url());
  await tab.locator('#ai-c-forget').click();
  await see(page, '#ai-first', 'AI is not ready for this project yet.');
  assert.equal(net.cloud, 0, 'no words were sent');
  await ctx.close();

  // ----- narrow, dark, large text -----
  net.answer = ANSWER;
  const { ctx: c2, page: p2 } = await start({ viewport: { width: 320, height: 700 }, dark: true });
  await choose(p2, 'ollama');
  await p2.reload();
  await p2.locator('#sg-file').click();
  await focused(p2, '#sg-h2');
  await p2.locator('#sg-show').click();
  await focused(p2, '#sg-return');
  await p2.locator('#sg-return').click();
  await focused(p2, '#sg-h2');
  await p2.locator('#sg-edit').click();
  for (const size of ['125%', '250%']) {
    await p2.evaluate(s => { document.documentElement.style.fontSize = s; }, size);
    const wide = await p2.evaluate(() => [...document.querySelectorAll('#sg-area *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).map(e => e.id || e.tagName));
    assert.deepEqual(wide, [], 'the suggestions fit at ' + size);
  }
  await p2.evaluate(() => { document.documentElement.style.fontSize = ''; });
  await shot(p2, 'narrow-dark');
  await c2.close();
  console.log('  T13 AI suggests codes: ask, stop, accept, change, reject, undo, log, permission', label);
}
module.exports = e2eSuggest;
