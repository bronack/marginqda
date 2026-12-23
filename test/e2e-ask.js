// SPDX-License-Identifier: AGPL-3.0-only
// T14: ask the data, run by e2e.js on file:// and http://. Ollama is a stand-in; the sealed page, the log and the storage are real.
const assert = require('assert');
const path = require('path');
const SHOTS = process.env.SHOTS;

const ANNA = 'Interviewer: What did it cost?\n\nAnna: I paid for the bus myself. It was too much for me.\n\nAnna: The food was good.';
const BEN = 'Ben: My school paid for everything. I never saw a bill.';
const Q = 'Where do people talk about <b>cost</b>?';
const READS = { anna: 'QUOTE: I paid for the bus MYSELF.\nWHY: She <i>paid</i>.\n\nQUOTE: The bus was free.\nWHY: Not in the transcript.', ben: 'QUOTE: My school paid for everything.\nWHY: He did not pay.' };
const WRITTEN = 'One person paid for the <b>bus</b> alone [1].\nA school paid for another person [2].\nEveryone was happy in the end.';

async function e2eAsk(browser, url, label, origin, external, isLocal) {
  const net = { chats: [], hold: false, none: false, written: WRITTEN };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
  const HOSTS = /^http:\/\/localhost:11434\//;
  async function start(o = {}) {
    const ctx = await browser.newContext({ viewport: o.viewport || { width: 1280, height: 850 }, colorScheme: o.dark ? 'dark' : 'light' });
    if (o.dark) await ctx.addInitScript(() => { if (window === top) localStorage.setItem('margin-qda-look', 'dark'); });   // dark is a choice now
    ctx.on('request', r => { const u = r.url(); if (!isLocal(u, origin) && !HOSTS.test(u)) external.push(u); });
    await ctx.route(HOSTS, async route => {
      const u = new URL(route.request().url());
      if (u.pathname === '/api/show') return route.fulfill({ headers: cors, body: JSON.stringify({ model_info: { 'g.context_length': 131072 }, capabilities: ['completion', 'thinking'] }) });
      const body = JSON.parse(route.request().postData()), said = body.messages[1].content;
      net.chats.push(body);
      if (net.hold) return;
      const content = said.includes('\n\nPASSAGES:\n') ? net.written : net.none ? 'NONE' : said.includes('Anna:') ? READS.anna : READS.ben;
      return route.fulfill({ headers: cors, body: JSON.stringify({ model: 'gemma4:12b', message: { content }, done: true, done_reason: 'stop' }) + '\n' });
    });
    const page = await ctx.newPage();
    page.on('pageerror', e => { throw e; });
    page.setDefaultTimeout(10000);
    await page.goto(url);
    await page.getByLabel('Project name').fill('Ask');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Open project Ask' }).click();
    await page.getByText('Project "Ask" opened.').waitFor();
    return { ctx, page };
  }
  const shot = async (page, name, full) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'ask-' + name + '.png'), fullPage: !!full }); };
  const see = (page, sel, words) => page.locator(sel, { hasText: words }).first().waitFor();
  const focused = (page, sel) => page.waitForFunction(s => document.activeElement === document.querySelector(s), sel);
  const choose = (page, p) => page.evaluate(p => MarginStore.createStore(MarginStore.idbBackend()).changeSetting('ai', s => Object.assign({ id: 'ai', models: {} }, s, { choice: p, models: { ollama: 'gemma4:12b' } })), p);
  const log = page => page.evaluate(async () => { const s = MarginStore.createStore(MarginStore.idbBackend()); return s.listAiLog((await s.list())[0].id); });
  const add = async page => {
    await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles([{ name: 'anna.txt', mimeType: 'text/plain', buffer: Buffer.from(ANNA) }, { name: 'ben.txt', mimeType: 'text/plain', buffer: Buffer.from(BEN) }]);
    await page.getByRole('button', { name: 'Read ben.txt' }).waitFor();
  };

  const { ctx, page } = await start();
  await page.locator('#ai-project-ask').click();
  await focused(page, '#qa-h');
  await see(page, '#qa-empty', 'There is nothing to ask about yet.');
  assert.equal(await page.locator('#qa-form').isVisible(), false);
  await page.locator('#qa-back').click();
  await add(page);
  await page.locator('#ai-project-ask').click();
  if (label === 'file://') {
    await see(page, '#qa-where', 'AI does not work in this copy');
    assert.equal(await page.locator('#qa-form').isVisible() || await page.locator('#qa-need').isVisible(), false, 'nothing is offered that cannot work');
    await ctx.close();
    console.log('  T14 questions explain why they are not there', label);
    return;
  }

  // ----- no AI yet, then ready; the question that was typed is kept -----
  await see(page, '#qa-need', 'To ask questions, you need one of these');
  await page.locator('#qa-setup').click();
  await focused(page, '#ai-h');
  await see(page, '#ai-first', 'AI is not ready for this project yet. Start with Check this computer. Then go back to your question, and choose Ask.');
  await choose(page, 'ollama');
  await page.reload();
  await see(page, '#ai-first', 'AI is ready for this project. Go back to your question');
  await page.locator('#ai-now-back', { hasText: 'Return to your question' }).click();
  await see(page, '#qa-where', 'marginQDA uses Ollama, with the model gemma4:12b. Nothing leaves this computer.');
  await page.locator('#qa-go').click();
  await see(page, '#qa-q-err', 'Type a question first.');
  await focused(page, '#qa-q');

  // ----- stop -----
  net.hold = true;
  await page.keyboard.type(Q);
  await page.keyboard.press('Enter');
  await focused(page, '#qa-stop');
  await see(page, '#qa-step', 'Reading part 1 of 2, in “anna.txt”.');
  await page.waitForTimeout(800);   // a second Enter right after the first does not stop it
  await page.keyboard.press('Enter');
  await see(page, '#qa-msg', 'Stopped after 0 of 2 parts.');
  await see(page, '#qa-note', 'The AI did not read every part, and found nothing in the parts it read.');
  net.hold = false; net.chats = [];

  // ----- a question, answered with passages -----
  assert.equal(await page.locator('#qa-q').inputValue(), Q, 'the question is still there');
  await shot(page, 'form');
  await page.locator('#qa-q').focus();
  await page.keyboard.press('Enter');
  await focused(page, '#qa-r-h');
  await see(page, '#qa-r-h', Q);
  assert.equal(net.chats.length, 3);
  assert.ok(net.chats[0].think === false && net.chats[0].messages[1].content.endsWith('QUESTION: ' + Q + '\nGive the passages now.'));
  assert.ok(net.chats[2].messages[1].content.includes('[2] ben.txt: My school paid for everything'));
  assert.deepEqual(await page.locator('#qa-lines p').evaluateAll(ps => ps.map(p => p.textContent.trim())), ['One person paid for the <b>bus</b> alone. 1', 'A school paid for another person. 2']);
  assert.equal(await page.locator('#qa-result b, #qa-result i').count(), 0, 'an answer is shown as plain text');
  await see(page, '#qa-note', 'marginQDA left out 1 sentence of the answer, because a sentence did not point to a passage');
  await see(page, '#qa-note', 'marginQDA left out 1 passage, because it did not find the quoted words');
  assert.deepEqual(await page.locator('#qa-passages blockquote').allTextContents(), ['I paid for the bus myself', 'My school paid for everything'], 'the words are the transcript\'s own');
  assert.ok(!decodeURIComponent(page.url()).includes('cost') && !(await page.title()).includes('cost'), 'the question is not in the address or the title');
  await shot(page, 'answer', true);

  // ----- to a passage, and back to the same place -----
  await page.locator('#qa-lines button', { hasText: '2' }).click();
  await focused(page, '#qa-passages li:nth-child(2)');
  await page.getByRole('button', { name: 'Go to this passage, number 1, in anna.txt' }).click();
  await see(page, '#pick-live', 'This is the passage from your answer. It is picked');
  assert.equal(await page.locator('#text .picked').first().textContent(), 'I paid for the bus myself');
  await focused(page, '#text');
  await shot(page, 'passage');
  await page.keyboard.press('Enter');   // it can be tagged at once
  await page.locator('#tag-form').first().waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#back-ask').click();
  await focused(page, '#qa-passages li:nth-child(1)');
  await page.reload();
  await see(page, '#qa-r-h', Q);
  await see(page, '#qa-lines', 'One person paid');
  await see(page, '#qa-note', 'marginQDA left out 1 passage');   // still known after a reload
  await page.locator('#qa-back').click();
  await page.getByRole('button', { name: 'Read anna.txt' }).click();
  await page.locator('#text p').first().waitFor();
  assert.equal(await page.locator('#back-ask').isVisible(), false, 'only after coming from an answer');
  await page.locator('#back-project').click();

  // ----- one transcript only; nothing found; no answer without sources -----
  await page.locator('#ai-project-ask').click();
  await see(page, '#qa-list', Q);
  net.none = true; net.chats = [];
  await page.getByRole('checkbox', { name: 'anna.txt' }).uncheck();
  await page.locator('#qa-q').fill('What about the weather?');
  await page.locator('#qa-go').click();
  await see(page, '#qa-note', 'The AI found nothing about this in “ben.txt”.');
  assert.equal(net.chats.length, 1, 'no answer is written from nothing');
  assert.equal(await page.locator('#qa-lines').isVisible(), false);
  await see(page, '#qa-when', 'It read all of “ben.txt”. You did not ask about “anna.txt”.');
  net.none = false; net.written = 'I think it was cheap.';
  await page.locator('#qa-q').fill('Was it cheap?');
  await page.locator('#qa-go').click();
  await see(page, '#qa-note', 'There is no written answer, because the AI did not write one that points to these passages.');
  assert.equal(await page.locator('#qa-passages li').count(), 1);
  await page.getByRole('checkbox', { name: 'ben.txt' }).uncheck();
  await page.locator('#qa-q').fill('Again?');
  await page.locator('#qa-go').click();
  await see(page, '#qa-err', 'Tick at least one transcript to read.');
  await page.getByRole('checkbox', { name: 'anna.txt' }).check();
  await page.getByRole('checkbox', { name: 'ben.txt' }).check();

  // ----- leaving stops it; an earlier question opens again -----
  net.hold = true;
  await page.locator('#qa-go').click();
  await see(page, '#qa-step', 'Reading part 1 of 2');
  await page.goBack();
  await page.getByText('The AI stopped, because you left the question.').waitFor();
  net.hold = false;
  await page.locator('#ai-project-ask').click();
  await page.locator('#qa-list button', { hasText: Q }).first().click();
  await focused(page, '#qa-r-h');
  await see(page, '#qa-lines', 'A school paid for another person');

  // ----- a question leaves the list, stays in the log, and comes back -----
  const first = page.locator('#qa-list > li', { hasText: Q }).first(), count = await page.locator('#qa-list > li').count();
  await page.getByRole('button', { name: 'Remove from this list: ' + Q }).first().click();
  await see(page, '#qa-b-msg', 'Removed from this list. Nothing was deleted: the AI log still has the question.');
  await focused(page, '#qa-b-h');
  assert.notEqual(await page.locator('#qa-b-h').evaluate(e => getComputedStyle(e).outlineStyle), 'none');
  assert.ok(await page.locator('#qa-b-msg').evaluate(e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), 'what happened is on screen');
  assert.equal(await page.locator('#qa-result').isVisible(), false, 'its answer is gone from the screen');
  await page.reload();
  await see(page, '#qa-off-sum', 'Questions you removed from this list (1)');
  assert.equal(await page.locator('#qa-list > li').count(), count - 1);
  assert.equal(await page.locator('#qa-result').isVisible(), false);
  await shot(page, 'removed', true);
  assert.ok((await log(page)).filter(e => e.unlisted).every(e => e.prompt.includes('cost')));
  await page.locator('#qa-back').click();
  await page.locator('#ai-project-log').click();
  await see(page, '#ailog-list li', 'You removed this question from your list of questions.');
  await page.locator('#ailog-back').click();
  await page.locator('#ai-project-ask').click();
  await page.locator('#qa-off-sum').click();
  await page.getByRole('button', { name: 'Put back in the list: ' + Q }).click();
  await see(page, '#qa-b-msg', 'The question is back in your list.');
  assert.equal(await page.locator('#qa-list > li').count(), count);
  assert.equal(await page.locator('#qa-off').isVisible(), false);
  await first.locator('button').first().click();
  await see(page, '#qa-lines', 'A school paid for another person');

  // ----- the log, and a transcript that is removed with its words -----
  await page.locator('#qa-back').click();
  await page.locator('#ai-project-log').click();
  await see(page, '#ailog-list', 'Answer a question: write the answer from the passages');
  await see(page, '#ailog-list', 'Transcripts: anna.txt, ben.txt');
  await see(page, '#ailog-list', 'Question: ' + Q);
  await page.locator('#ailog-back').click();
  await page.getByRole('button', { name: 'Remove anna.txt' }).click();
  await page.locator('#remove-log').check();
  await page.locator('#remove-yes').click();
  await page.getByText('Its words were cleared from').waitFor();
  const left = JSON.stringify(await log(page));
  for (const w of ['the bus', 'too much', 'anna.txt', 'One person paid']) assert.ok(!left.includes(w), w);
  await page.locator('#ai-project-ask').click();
  await page.locator('#qa-list button', { hasText: Q }).first().click();
  await see(page, '#qa-note', 'The words of a removed transcript were cleared from this question, and the written answer with them.');
  assert.deepEqual(await page.locator('#qa-passages blockquote').allTextContents(), ['My school paid for everything']);
  await ctx.close();

  // ----- narrow, dark, large text -----
  net.written = WRITTEN;
  const { ctx: c2, page: p2 } = await start({ viewport: { width: 320, height: 700 }, dark: true });
  await add(p2);
  await choose(p2, 'ollama');
  await p2.locator('#menu-btn').click();   // on a phone the project panel is behind Menu
  await p2.locator('#ai-project-ask').click();
  await p2.locator('#qa-q').fill('Who paid?');
  await p2.keyboard.press('Enter');
  await focused(p2, '#qa-r-h');
  for (const size of ['100%', '250%']) {
    await p2.evaluate(s => { document.documentElement.style.fontSize = s; }, size);
    const wide = await p2.evaluate(() => [...document.querySelectorAll('#ask *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).map(e => e.id || e.tagName));
    assert.deepEqual(wide, [], 'it fits at ' + size);
  }
  await p2.evaluate(() => { document.documentElement.style.fontSize = ''; });
  await shot(p2, 'narrow-dark');
  await c2.close();
  console.log('  T14 ask the data: ask, stop, answer, passages, there and back, nothing found, log, clearing', label);
}
module.exports = e2eAsk;
