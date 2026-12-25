// SPDX-License-Identifier: AGPL-3.0-only
// T16b: sharing the numbers of an AI log, run by e2e.js. The server is a stand-in on this computer. On file:// marginQDA says nothing about sharing.
const assert = require('assert'), path = require('path');
const shareServer = require('./share-server.js');

async function e2eShare(browser, url, label, origin, external, isLocal) {
  const NAMES = ['Zebulon', 'Quixote', 'marmalade'];
  // A project whose AI log has names in every field, made through marginQDA's own storage.
  const fill = page => page.evaluate(async w => {
    const s = MarginStore.createStore(MarginStore.idbBackend()), p = (await s.create('Quixote study')).project.id, text = 'Zebulon likes marmalade. The bus is late.';
    const f = (await s.addFile(p, { name: 'Zebulon.txt', text, words: 7, bytes: text.length })).file;
    const r = await s.startAiLog(p, { purpose: 'Answer a question: write the answer from the passages', place: 'computer', provider: 'ollama', model: 'zebulon-model:4b', sentTo: 'http://localhost:11434', system: 'Marmalade', prompt: w.join(' '),
      answer: { ask: 'q1', used: 1, cites: [{ fileId: f.id, file: f.name, start: 0, end: 24, text: text.slice(0, 24), why: 'Zebulon' }] } });
    if (r.error) throw new Error(r.error);
    await s.finishAiLog(r.entry.id, { status: 'done', response: 'Zebulon said marmalade' });
    return p;
  }, NAMES);
  const start = async at => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }), page = await ctx.newPage(), asked = [];
    ctx.on('request', r => { if (!/^(data|blob|about):/.test(r.url())) asked.push(r.url()); });
    page.on('pageerror', e => { throw e; });
    page.setDefaultTimeout(10000);
    await page.goto(at);
    const p = await fill(page);
    await page.goto(at.split('#')[0] + '#project=' + p + '&ai=log');
    await page.locator('#ailog-list li').first().waitFor();
    return { ctx, page, asked, p };
  };

  // A copy with no place to share: nothing about it on the screen.
  const plain = await start(url);
  assert.equal(await plain.page.locator('#share').isVisible(), false);
  plain.asked.forEach(u => { if (!isLocal(u, origin)) external.push(u); });
  await plain.ctx.close();
  if (!origin) { console.log('  T16b sharing: not offered in a copy opened as a file', label); return; }

  const s = { keep: new Map(), asked: [] }, server = shareServer(path.join(__dirname, '..'), s);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const home = 'http://127.0.0.1:' + server.address().port;
  try {
    const { ctx, page, asked, p } = await start(home + '/');
    const press = k => page.keyboard.press(k), focus = () => page.evaluate(() => document.activeElement.id);
    const says = words => page.locator('#share-msg', { hasText: words }).waitFor();
    await page.getByText('Sharing is off. Nothing from this log has been sent to the study.').waitFor();
    assert.equal(s.asked.length, 0, 'nothing is sent by itself');

    // Read it, and say no. Then send without the tick. Nothing leaves.
    await page.locator('#share-open').focus(); await press('Enter');
    assert.equal(await focus(), 'share-h2');
    const text = await page.locator('#share-text').textContent();
    for (const w of NAMES) assert.ok(!text.toLowerCase().includes(w.toLowerCase()), w + ' is in it');
    assert.match(text, /"job":"write an answer","company":"Ollama","model":"other"/);
    await press('Escape');
    await says('Nothing was sent.');
    assert.equal(await focus(), 'share-open');
    await press('Enter');
    const shown = await page.locator('#share-text').textContent();
    await page.locator('#share-go').focus(); await press('Enter');
    await page.locator('#share-err', { hasText: 'check the box' }).waitFor();
    assert.equal(await focus(), 'share-yes');
    assert.equal(s.asked.length, 0);

    // The server is in trouble: marginQDA does not say that it was sent.
    s.fail = true;
    await press('Space'); await page.locator('#share-go').focus(); await press('Enter');
    await says('did not confirm that it got the numbers');
    await page.locator('#share-state', { hasText: 'They may have arrived' }).waitFor();
    await page.locator('#ailog-list h3', { hasText: 'marginQDA tried to send' }).waitFor();
    // A copy of the project does not say that the numbers were sent, for nobody confirmed it.
    const copy = await page.evaluate(async p => { const t = MarginStore.createStore(MarginStore.idbBackend()), f = MarginProjectFile.encode((await t.exportProject(p)).data); return (await t.importProject((await MarginProjectFile.decodeAsync(f.text)).data)).project.id; }, p);
    await page.goto(home + '/#project=' + copy + '&ai=log');
    await page.locator('#share-state', { hasText: 'marginQDA tried to send its numbers to the study from another browser' }).waitFor();
    await page.evaluate(id => MarginStore.createStore(MarginStore.idbBackend()).deleteProject(id), copy);
    await page.goto(home + '/#project=' + p + '&ai=log');
    await page.locator('#share-state', { hasText: 'did not confirm it. They may have arrived' }).waitFor();
    s.fail = false;

    // Send. What arrives is what was shown, and nothing else goes with it.
    await page.locator('#share-open').click();
    const again = await page.locator('#share-text').textContent();
    assert.equal(again, shown, 'the same share code and the same text');
    await page.locator('#share-yes').check(); await page.locator('#share-go').click();
    await says('Sent. Thank you.');
    assert.equal(await focus(), 'share-h');
    const code = await page.locator('#share-code').textContent();
    assert.equal(s.keep.get(code), shown);
    const last = s.asked[s.asked.length - 1];
    assert.equal(last.text, shown); assert.equal(last.headers.cookie, undefined); assert.equal(last.headers.referer, undefined);
    assert.deepEqual([...new Set(asked.map(u => new URL(u).origin))], [home], 'only the website that marginQDA came from');
    const item = page.locator('#ailog-list > li', { hasText: 'You sent the numbers from this log to the study' }).first();
    await item.getByText('The study confirmed it.').waitFor();
    await item.locator('summary').click();
    assert.equal(await item.locator('.words').textContent(), shown.replace(code, 'left out'));

    // The log changes in another window while the person reads: nothing is sent.
    await page.locator('#share-open').click();
    await page.evaluate(async p => { const t = MarginStore.createStore(MarginStore.idbBackend()); await t.startAiLog(p, { purpose: 'x', place: 'computer', provider: 'ollama', model: 'gemma4:12b', sentTo: '', system: '', prompt: 'Zebulon' }); }, p);
    const before = s.asked.length;
    await page.locator('#share-yes').check(); await page.locator('#share-go').click();
    await says('was changed in another window');
    assert.equal(s.asked.length, before);

    // The person goes on with something else while waiting: the answer does not take them away from it.
    s.slow = 700;
    await page.locator('#share-open').click(); await page.locator('#share-yes').check(); await page.locator('#share-go').click();
    await page.evaluate(() => { const h = document.querySelector('#ailog-h'); h.tabIndex = -1; h.focus(); });
    await says('Sent. Thank you.');
    assert.equal(await focus(), 'ailog-h');
    s.slow = 0;

    // Deleting the project says that the study still has it.
    await page.goto(home + '/#'); await page.getByRole('button', { name: 'Delete project Quixote study' }).click();
    await page.locator('#delete-project-shared').waitFor(); await page.locator('#delete-project-no').click();
    await page.locator('#remove-all').click(); await page.locator('#remove-all-shared', { hasText: '"Quixote study"' }).waitFor(); await page.locator('#remove-all-no').click();

    // Take it back: first while the server is in trouble, then for real. It stays off after a reload.
    await page.goto(home + '/#project=' + p + '&ai=log');
    s.fail = true;
    await page.locator('#share-stop').click();
    await says('did not confirm that it deleted');
    await page.reload();
    await page.locator('#share-state', { hasText: 'nothing more will be sent' }).waitFor();
    assert.equal(await page.locator('#share-open').isVisible(), false);
    assert.equal(s.keep.size, 1);
    s.fail = false;
    await page.locator('#share-stop', { hasText: 'Ask again' }).click();
    await says('The study confirmed that it deleted');
    assert.equal(s.keep.size, 0);
    await page.locator('#share-state', { hasText: 'the study confirmed that it deleted what you sent' }).waitFor();
    const end = s.asked.length;
    await page.reload(); await page.locator('#share').waitFor(); await page.waitForTimeout(300);
    assert.equal(s.asked.length, end, 'nothing more is sent');
    // Two windows: one is still sending while the other takes it back. In the end the server has nothing, and marginQDA does not say otherwise.
    const send = async (text, wait) => { if (wait) await page.waitForTimeout(wait); return page.evaluate(t => MarginAIClient.viaFrame('share-log.html', 'allow-scripts', '*', { type: 'send', url: MarginShare.place('api/share', location), body: t }, null, 5000), text); };
    assert.equal((await send(shown)).status, 410, 'a code that was deleted is refused');
    assert.equal(s.keep.size, 0);
    for (const a of s.asked) for (const w of NAMES) assert.ok(!a.text.toLowerCase().includes(w.toLowerCase()));

    // The page that sends cannot be used to reach another website.
    const other = await page.evaluate(() => MarginAIClient.viaFrame('share-log.html', 'allow-scripts', '*', { type: 'send', url: 'http://localhost:1/x', body: 'x' }, null, 5000));
    assert.equal(other.status, 0);
    await ctx.close();
  } finally { server.close(); }
  console.log('  T16b sharing: read, refuse, send, server in trouble, changed log, take back', label);
}
module.exports = e2eShare;
