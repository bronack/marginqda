// SPDX-License-Identifier: AGPL-3.0-only
// T12: AI settings and the AI log, run by e2e.js on file:// and http://. The two sealed connection pages, the storage and the
// engine files are the real ones. The companies, Ollama, huggingface.co and the AI worker are stand-ins. No real key is used.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SHOTS = process.env.SHOTS;   // set to a folder to keep screenshots
const KEY = 'sk-ant-test-' + 'k'.repeat(30);
const SECRET = 'Words that only this project has.';
const fakeFile = name => Buffer.from(('margin test AI file ' + name + ' ').repeat(400));

// Runs before the app: a graphics chip, no AI of the browser's own, and a worker that answers.
function standIns(o) {
  window.__ai = { workers: 0, ended: 0, hold: false };
  Object.defineProperty(navigator, 'gpu', { configurable: true, value: o.noChip ? undefined :
    { requestAdapter: async () => ({ features: new Set(['shader-f16']), limits: { maxBufferSize: 4e9, maxStorageBufferBindingSize: 2e9 }, info: {} }) } });
  Object.defineProperty(navigator, 'deviceMemory', { configurable: true, value: 8 });
  if (o.chrome) {
    window.LanguageModel = { availability: async () => 'available', create: async () => ({ prompt: async () => 'ready', destroy() {} }) };
  } else { try { delete window.LanguageModel; } catch (e) { /* not there */ } }
  window.Worker = class {
    constructor() { window.__ai.workers++; }
    postMessage(m) {
      if (window.__ai.hold) return;
      setTimeout(() => this.onmessage({ data: m.type === 'load' ? { type: 'loaded' } : { type: 'result', text: 'ready' } }), 20);
    }
    terminate() { window.__ai.ended++; }
  };
}
async function useFakeModel(page) {
  const names = await page.evaluate(() => MarginModels.HELPER.gpu.files.map(f => f.name)), facts = {};
  names.forEach(n => { const b = fakeFile(n); facts[n] = [b.length, crypto.createHash('sha256').update(b).digest('hex')]; });
  await page.evaluate(facts => { const g = MarginModels.HELPER.gpu;
    g.files.forEach(f => { f.bytes = facts[f.name][0]; f.sha256 = facts[f.name][1]; });
    g.total = g.files.reduce((n, f) => n + f.bytes, 0); }, facts);
}

async function e2eAi(browser, url, label, origin, external, isLocal) {
  const net = { asked: [], ollama: 'ready', key: 200, answer: 200, hold: false };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
  const HOSTS = /^(https:\/\/(api\.anthropic\.com|api\.openai\.com|generativelanguage\.googleapis\.com|huggingface\.co)|http:\/\/localhost:11434)\//;
  async function newContext(o = {}) {
    const ctx = await browser.newContext({ viewport: o.viewport || { width: 1280, height: 850 }, colorScheme: o.dark ? 'dark' : 'light' });
    if (o.dark) await ctx.addInitScript(() => { if (window === top) localStorage.setItem('margin-qda-look', 'dark'); });   // dark is a choice now
    ctx.on('request', r => { const u = r.url(); if (!isLocal(u, origin) && !HOSTS.test(u)) external.push(u); });
    await ctx.route(HOSTS, async route => {
      const q = route.request(), u = new URL(q.url());
      if (u.port === '11434') {
        net.asked.push({ url: q.url(), body: q.postData() });
        if (net.ollama === 'absent') return route.abort('connectionrefused');
        if (net.ollama === 'blocked') return route.fulfill({ status: 403, body: '' });   // no permission header, as Ollama does it
        if (u.pathname === '/api/tags') return route.fulfill({ headers: cors, body: JSON.stringify({ models: net.ollama === 'empty' ? [] :
          [{ name: 'gemma4:12b', model: 'gemma4:12b', size: 8.1e9 }, { name: 'small:4b', model: 'small:4b', size: 3.4e9 }, { name: 'huge:cloud', model: 'huge:cloud', size: 1 }] }) });
        if (u.pathname === '/api/show') return route.fulfill({ headers: cors, body: JSON.stringify({ model_info: { 'g.context_length': 131072 }, capabilities: ['completion'] }) });
        if (net.hold) return;   // never answers
        return route.fulfill({ headers: cors, body: JSON.stringify({ model: 'gemma4:12b', message: { content: 'rea' } }) + '\n' + JSON.stringify({ message: { content: 'dy' }, done: true, done_reason: 'stop' }) + '\n' });
      }
      net.asked.push({ url: q.url(), method: q.method(), headers: await q.allHeaders(), body: q.postData() });
      if (u.hostname === 'huggingface.co') return route.fulfill({ headers: Object.assign({}, cors, { 'content-type': 'application/octet-stream' }), body: fakeFile(q.url().replace(/^.*\/resolve\/[0-9a-f]+\//, '')) });
      if (q.method() === 'GET') {
        if (net.key !== 200) return route.fulfill({ status: net.key, headers: cors, body: JSON.stringify({ error: { message: 'invalid ' + KEY } }) });
        return route.fulfill({ headers: cors, body: JSON.stringify(u.hostname.includes('google')
          ? { models: [{ name: 'models/gemini-x', displayName: 'Gemini X', supportedGenerationMethods: ['generateContent'] }] }
          : { data: [{ id: 'claude-one', display_name: 'Claude One' }, { id: 'claude-two', display_name: 'Claude Two' }, { id: 'gpt-x', created: 1 }] }) });
      }
      return route.fulfill({ status: net.answer, headers: cors, body: JSON.stringify({ model: 'claude-one', stop_reason: 'end_turn', content: [{ type: 'text', text: 'An answer <b>with marks</b>.' }] }) });
    });
    await ctx.addInitScript(standIns, { noChip: !!o.noChip, chrome: !!o.chrome });
    return ctx;
  }
  async function open(ctx, at) {
    const page = await ctx.newPage();
    page.on('pageerror', e => { throw e; });
    await page.goto(at || url);
    await page.waitForFunction(() => window.MarginModels && window.MarginAIUI);
    await useFakeModel(page);
    return page;
  }
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'ai-' + name + '.png'), fullPage: true }); };
  const see = (page, sel, words) => page.locator(sel, { hasText: words }).waitFor();
  const focused = (page, sel) => page.waitForFunction(s => document.activeElement === document.querySelector(s), sel);
  async function newProject(page, name) {
    await page.getByLabel('Project name').fill(name);
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Open project ' + name }).click();
    await page.getByText('Project "' + name + '" opened.').waitFor();
  }
  const settings = async page => { await page.locator('#ai-project-open').click(); await focused(page, '#ai-h'); };
  // Asks through the same code that every AI feature uses, with the page's own stored settings.
  const ask = (page, key) => page.evaluate(async ([prompt, key]) => {
    const store = MarginStore.createStore(MarginStore.idbBackend()), p = (await store.list()).find(x => x.name === 'Clinic');
    const client = window.__client = MarginAIClient.create({ store: () => store });
    if (key) await client.setKey('claude', key, false);
    try { return { text: (await client.ask({ projectId: p.id, purpose: 'Suggest passages', system: 'Rules', prompt })).text }; }
    catch (e) { return { code: e.code, need: e.need, message: e.message }; }
  }, [SECRET, key]);

  const ctx = await newContext(), page = await open(ctx);
  await newProject(page, 'Clinic');
  await see(page, '#ai-project-log', 'AI log (0)');
  await page.locator('#ai-project-log').click();
  await focused(page, '#ailog-h');
  await see(page, '#ailog-empty', 'The log is empty. No AI has been used in this project.');
  await shot(page, label[0] + '-log-empty');
  await page.reload();   // the address leads back to the same screen
  await useFakeModel(page);
  await page.locator('#ailog-empty').waitFor();
  await page.locator('#ailog-back').click();
  await page.locator('#ai-project-open').waitFor();

  if (label === 'file://') {   // a file has no address an AI can trust: say so, and offer nothing that cannot work
    await see(page, '#ai-project-now', 'AI does not work in this copy');
    await settings(page);
    await see(page, '#ai-place', 'you opened marginQDA as a file on your computer');
    assert.equal(await page.locator('#ai-body').isVisible(), false);
    assert.equal(net.asked.length, 0, 'nothing was asked for');
    await ctx.close();
    console.log('  T12 AI settings explain themselves, and the empty log', label);
    return;
  }

  // ----- nothing is chosen, and nothing is looked for until asked -----
  await see(page, '#ai-project-now', 'No AI is chosen');
  await settings(page);
  await see(page, '#ai-now', 'No AI is chosen. marginQDA does not use any.');
  assert.equal(await page.locator('#ai-choices').isVisible(), false);
  assert.equal(net.asked.length, 0, 'opening the settings looks for nothing');

  // ----- the check, and the recommendation -----
  await page.locator('#ai-check').focus();
  await page.keyboard.press('Enter');
  await focused(page, '#ai-choices-h');
  await see(page, '#ai-why', 'marginQDA recommends Ollama.');
  assert.equal(await page.locator('input[name=ai-kind]:checked').count(), 0, 'nothing is chosen for the person');
  assert.equal(await page.locator('#ai .tag:visible').count(), 1);
  assert.deepEqual([...new Set(net.asked.map(a => a.url))], ['http://localhost:11434/api/tags']);
  await shot(page, 'choices');
  assert.equal(await page.locator('#ai-k-builtin').isVisible(), false, 'the built-in AI is not offered');

  // ----- Ollama: works, blocked, absent, empty, stopped -----
  await page.locator('#ai-k-ollama').check();
  await page.locator('#ai-o-model').waitFor();
  assert.equal(await page.locator('#ai-o-model').inputValue(), 'gemma4:12b');
  assert.equal(await page.locator('#ai-o-model option').count(), 2, 'the cloud model is not offered');
  await see(page, '#ai-o-model-hint', 'marginQDA does not show 1 model');
  for (const [state, words] of [['blocked', 'does not let this page use it yet'], ['absent', 'Ollama did not answer'], ['empty', 'no model that marginQDA can use']]) {
    net.ollama = state;
    await page.locator('#ai-o-go').click();
    await see(page, '#ai-o-err', words);
    await focused(page, '#ai-o-go');
    assert.equal(await page.locator('#ai-o-let').evaluate(d => d.open), state === 'blocked');
    if (state === 'blocked') {
      await page.locator('#ai-o-os').selectOption('windows');
      await see(page, '#ai-o-steps', 'OLLAMA_ORIGINS');
      await see(page, '#ai-o-steps', origin);
      assert.ok(!(await page.locator('#ai-o-steps').textContent()).includes('*'));
      await shot(page, 'ollama-blocked');
    }
  }
  await see(page, '#ai-now', 'No AI is chosen');
  net.ollama = 'ready'; net.hold = true;
  await page.locator('#ai-o-go').click();
  await see(page, '#ai-o-msg', 'Found Ollama. Testing gemma4:12b');
  await page.locator('#ai-o-stop').click();
  await see(page, '#ai-o-msg', 'Stopped. Nothing was changed.');
  net.hold = false;
  await page.locator('#ai-o-go').click();
  await see(page, '#ai-now-msg', 'Connected. marginQDA will use Ollama with gemma4:12b');
  const chat = JSON.parse(net.asked.filter(a => a.url.endsWith('/api/chat')).pop().body);
  assert.ok(chat.options.num_ctx >= 8192 && chat.stream === true);
  assert.equal(await page.locator('#ai-allow').isVisible(), false, 'no warning when nothing leaves the computer');

  // ----- the built-in AI: download, test, listed, removed -----
  await page.evaluate(() => { MarginAI.BUILTIN_JOBS.push('test'); document.getElementById('ai-m-builtin').hidden = false; });   // as if a job used it
  await page.locator('#ai-k-builtin').check();
  await see(page, '#ai-b-about', 'marginQDA will download an AI model once');
  await page.locator('#ai-b-go').click();
  await see(page, '#ai-now-msg', 'The built-in AI is ready.');
  assert.ok(net.asked.filter(a => a.url.startsWith('https://huggingface.co/')).every(a => !a.body && !('referer' in a.headers)));
  await page.locator('#ai-back').click();
  await see(page, '#ai-project-now', 'marginQDA uses the built-in AI. Nothing leaves this computer. It does not suggest codes.');

  // ----- a key: wrong ones, a refused one, a good one -----
  await settings(page);
  await page.locator('#ai-k-builtin').waitFor();   // someone who set it up before still sees it
  await page.locator('#ai-k-key').check();
  assert.equal(await page.locator('#ai-c-rest').isVisible(), false);
  await page.locator('#ai-c-claude').check();
  await see(page, '#ai-c-terms', 'Anthropic');
  const before = net.asked.length;
  await page.locator('#ai-c-go').click();
  await see(page, '#ai-c-err', 'Paste your Anthropic key first.');
  await focused(page, '#ai-c-key');
  await page.locator('#ai-c-key').fill('sk-' + 'z'.repeat(30));
  await page.keyboard.press('Enter');
  await see(page, '#ai-c-err', 'starts with sk-ant-');
  assert.equal(net.asked.length, before, 'a key that cannot be right is not sent');
  net.key = 401;
  await page.locator('#ai-c-key').fill(KEY);
  await page.locator('#ai-c-go').click();
  await see(page, '#ai-c-err', 'did not accept this key');
  assert.ok(!(await page.locator('body').textContent()).includes(KEY), 'the key is never shown');
  net.key = 200;
  await page.locator('#ai-c-go').click();
  await see(page, '#ai-now-msg', 'One step is left: decide about this project below.');
  await focused(page, '#ai-allow-h');
  const listed = net.asked[net.asked.length - 1];
  assert.deepEqual([listed.method, listed.body, listed.url], ['GET', null, 'https://api.anthropic.com/v1/models?limit=100']);
  assert.equal(await page.locator('#ai-c-key').inputValue(), '', 'the box is emptied');
  const stored = await page.evaluate(async () => { const s = MarginStore.createStore(MarginStore.idbBackend()); return JSON.stringify([await s.getSetting('ai'), await s.getSetting('ai-key:claude'), Object.entries(localStorage)]); });
  assert.ok(!stored.includes(KEY), 'the key is not kept unless asked');

  // ----- the warning for this project -----
  await see(page, '#ai-allow-warn', 'Transcripts from this project will leave your computer.');
  await see(page, '#ai-allow', 'check your consent form and your IRB approval');
  await shot(page, 'warning');
  assert.deepEqual(await ask(page, KEY), { code: 'setup', need: 'permission', message: 'AI is not set up for this project yet, so nothing was sent.' });
  await page.locator('#ai-allow-go').click();
  await see(page, '#ai-allow-err', 'Tick the box first');
  // Another window changes the AI: the button must not allow a company that is not the one on the screen.
  const choose = p => page.evaluate(p => MarginStore.createStore(MarginStore.idbBackend()).changeSetting('ai', s => Object.assign(s, { choice: p })), p);
  const allowed = () => page.evaluate(async () => (await MarginStore.createStore(MarginStore.idbBackend()).list())[0].aiAllowed || {});
  await page.locator('#ai-allow-yes').check();
  await choose('gemini');
  await page.locator('#ai-allow-go').click();
  await see(page, '#ai-now-msg', 'Nothing was allowed. The AI was changed in another window.');
  assert.deepEqual(await allowed(), {});
  await choose('claude');
  await page.reload();
  await see(page, '#ai-allow-h', 'Allow Claude for "Clinic"?');
  await page.locator('#ai-allow-yes').check();
  await page.locator('#ai-allow-go').click();
  await see(page, '#ai-now-msg', 'Allowed.');
  await focused(page, '#ai-allowed-h');
  assert.equal(net.asked.some(a => (a.body || '').includes(SECRET)), false);

  // ----- a request, through the real sealed page, and the log -----
  assert.deepEqual(await ask(page, KEY), { text: 'An answer <b>with marks</b>.' });
  const sent = net.asked[net.asked.length - 1];
  assert.equal(sent.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(sent.headers['x-api-key'], KEY);
  assert.ok(sent.body.includes(SECRET) && !('referer' in sent.headers));
  net.answer = 529;
  assert.equal((await ask(page, KEY)).code, 'busy');
  net.answer = 200;
  await page.locator('#ai-back').click();
  await see(page, '#ai-project-log', 'AI log (2)');
  await page.locator('#ai-project-log').click();
  await see(page, '#ailog-count', 'Showing 2 of 2 entries, newest first.');
  await see(page, '#ailog-list li:first-child', 'Did not work');
  const li = page.locator('#ailog-list li').nth(1);
  await li.locator('summary').click();
  await li.locator('.words').nth(2).waitFor();
  for (const w of ['Suggest passages', 'Answered', 'AI: Claude. Model: claude-one.', 'Sent to: Anthropic (api.anthropic.com)', 'Rules', SECRET, 'An answer <b>with marks</b>.']) assert.ok((await li.textContent()).includes(w), w);
  assert.equal(await li.locator('b').count(), 0, 'an answer is shown as plain text');
  assert.ok(!(await page.locator('#ailog').textContent()).includes(KEY));
  await shot(page, 'log');

  // ----- save, open: the log travels, the key and the permission do not -----
  await page.locator('#ailog-back').click();
  await page.locator('#nav-export').click();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save project as a file' }).click()]);
  const saved = fs.readFileSync(await file.path(), 'utf8');
  assert.ok(saved.includes(SECRET) && !saved.includes(KEY) && !saved.includes('aiAllowed'));
  const other = await newContext(), second = await open(other);
  await second.locator('input[type=file]').first().setInputFiles({ name: 'clinic.margin.json', mimeType: 'application/json', buffer: Buffer.from(saved) });
  await second.getByText('Its AI log has 2 entries.').waitFor();
  await other.close();

  // ----- permission taken back; a remembered key; forgetting it -----
  await settings(page);
  await choose('ollama');   // taking it back works for the company named on the button, whatever is chosen now
  await page.getByRole('button', { name: 'Stop sending words to Anthropic' }).click();
  await see(page, '#ai-now-msg', 'Stopped. No more words from this project will be sent there.');
  assert.deepEqual(await allowed(), {});
  await choose('claude');
  assert.equal((await ask(page, KEY)).need, 'permission');
  await page.reload();
  await see(page, '#ai-now', 'marginQDA uses Claude');
  await useFakeModel(page);
  assert.equal(await page.locator('#ai-c-forget').isVisible(), false, 'the key of the session is gone after a reload');
  await page.locator('#ai-c-key').fill(KEY);
  await page.locator('#ai-c-keep').check();
  await page.locator('#ai-c-go').click();
  await see(page, '#ai-c-has', 'marginQDA remembers your Anthropic key in this browser.');
  await page.reload();
  await see(page, '#ai-c-has', 'marginQDA remembers your Anthropic key in this browser.');
  await page.locator('#ai-c-forget').click();
  await see(page, '#ai-c-msg', 'marginQDA forgot the key.');
  // another tab forgets a key: this screen says so at once
  await page.locator('#ai-c-key').fill(KEY);
  await page.locator('#ai-c-keep').check();
  await page.locator('#ai-c-go').click();
  await see(page, '#ai-c-has', 'marginQDA remembers your Anthropic key');
  const tab = await ctx.newPage();
  await tab.goto(page.url());
  await tab.locator('#ai-c-forget').click();
  await see(tab, '#ai-c-msg', 'marginQDA forgot the key.');
  await page.waitForFunction(() => document.getElementById('ai-c-has').hidden);
  await tab.close();
  // the box about a paid plan comes after the key, so filling in from top to bottom works
  assert.ok(await page.evaluate(() => !!(document.getElementById('ai-c-key').compareDocumentPosition(document.getElementById('ai-c-paid')) & Node.DOCUMENT_POSITION_FOLLOWING)));
  // Gemini: a free key is stopped before it is sent
  await page.locator('#ai-c-gemini').check();
  await page.locator('#ai-c-key').fill('AIza' + 'g'.repeat(35));
  const n = net.asked.length;
  await page.locator('#ai-c-go').click();
  await see(page, '#ai-c-err', 'people at Google may read');
  assert.equal(net.asked.length, n);
  await page.locator('#ai-c-paid').check();
  await page.locator('#ai-c-go').click();
  await see(page, '#ai-now-msg', 'Google accepted the key.');
  assert.ok(!net.asked[net.asked.length - 1].url.includes('AIza'), 'the key is not in the address');
  await page.locator('#ai-off').click();
  await see(page, '#ai-now', 'No AI is chosen');

  // ----- leaving with a typed key keeps nothing; deleting and removing -----
  await page.locator('#ai-c-key').fill(KEY);
  await page.locator('#ai-back').click();
  await page.locator('#project').waitFor();   // the button for the AI settings is on every screen now
  await page.locator('#ai-project-open').waitFor();
  assert.equal(await page.locator('#ai-c-key').inputValue(), '');
  await page.goto(url);
  await see(page, '#ai-home-now', 'No AI is chosen');
  await see(page, '#models-list', 'Built-in AI');
  await page.getByRole('button', { name: 'Remove all marginQDA data from this browser', exact: true }).click();
  await see(page, '#remove-all-warning', 'AI log of every project');
  await page.getByRole('button', { name: 'Yes, remove all marginQDA data', exact: true }).click();
  await page.getByText('All marginQDA data kept here was removed.').waitFor();
  await see(page, '#ai-home-now', 'No AI is chosen');
  await page.waitForTimeout(300);
  const left = await page.evaluate(async () => (await indexedDB.databases()).map(d => d.name));
  assert.deepEqual(left, [], 'no database is left, and none is made again');
  await ctx.close();

  // ----- a browser with its own AI; a computer with no chip; narrow, large text, dark -----
  const c2 = await newContext({ chrome: true }), p2 = await open(c2);
  net.ollama = 'absent';
  await p2.locator('#ai-home-open').click();
  await p2.locator('#ai-check').click();
  await see(p2, '#ai-why', 'marginQDA recommends Ollama.');
  await p2.evaluate(() => { MarginAI.BUILTIN_JOBS.push('test'); document.getElementById('ai-m-builtin').hidden = false; });   // as if a job used it
  await p2.locator('#ai-k-builtin').check();
  await see(p2, '#ai-b-about', 'Your browser already has its own AI.');
  await p2.locator('#ai-b-go').click();
  await see(p2, '#ai-now-msg', 'The built-in AI is ready.');
  await c2.close();
  const c3 = await newContext({ noChip: true, viewport: { width: 320, height: 700 }, dark: true }), p3 = await open(c3);
  await p3.locator('#ai-home-open').click();
  await p3.locator('#ai-check').click();
  await see(p3, '#ai-check-msg', 'did not offer a graphics chip');
  await p3.evaluate(() => { MarginAI.BUILTIN_JOBS.push('test'); document.getElementById('ai-m-builtin').hidden = false; });   // as if a job used it
  await p3.locator('#ai-k-builtin').check();
  await see(p3, '#ai-b-about', 'cannot run in this browser');
  assert.equal(await p3.locator('#ai-b-go').isVisible(), false);
  await p3.locator('#ai-k-ollama').check();
  assert.ok(await p3.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling at 320');
  await p3.locator('#ai-o-install').evaluate(d => { d.open = true; });
  await see(p3, '#ai-o-pull', 'ollama pull qwen3.5:4b');   // a small model for a computer with 8 GB
  await p3.locator('#ai-k-key').check();
  await p3.locator('#ai-c-claude').check();
  for (const size of ['100%', '250%']) {
    await p3.evaluate(s => { document.documentElement.style.fontSize = s; }, size);
    assert.ok(await p3.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling with a key at ' + size);
  }
  await shot(p3, 'narrow-dark');
  await c3.close();
  console.log('  T12 AI settings: three choices, warning, permission, request, log, keys, wipe', label);
}
module.exports = e2eAi;
