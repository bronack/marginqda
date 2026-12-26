// SPDX-License-Identifier: AGPL-3.0-only
// T11: transcribing, run by e2e.js on file:// and http://. The download frame, the storage, the sound decoding and the
// engine files are the real ones. Only huggingface.co (small fake files) and the speech worker are stand-ins.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SHOTS = process.env.SHOTS;   // set to a folder to keep screenshots

// A recording that is not silent, so it is not skipped: a soft tone.
function toneWav(seconds) {
  const rate = 8000, n = seconds * rate, b = Buffer.alloc(44 + n);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34);
  b.write('data', 36); b.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i++) b[44 + i] = 128 + Math.round(40 * Math.sin(i / 5));
  return b;
}

const fakeFile = name => Buffer.from(('margin test model file ' + name + ' ').repeat(400));

// Runs in the page before the app. The graphics chip and the speech worker are stand-ins the test can steer.
function standIns(noChip) {
  const fake = window.__fake = { loadMs: 30, runMs: 30, gpuBroken: false, devices: [], languages: [], workers: 0, ended: 0 };
  Object.defineProperty(navigator, 'gpu', { configurable: true, value: noChip ? undefined :
    { requestAdapter: async () => ({ features: new Set(['shader-f16']), limits: { maxBufferSize: 4e9, maxStorageBufferBindingSize: 2e9 }, info: {} }) } });
  window.Worker = class {
    constructor() { fake.workers++; this.run = 0; }
    postMessage(m) {
      const reply = (data, ms) => { this.timer = setTimeout(() => this.onmessage({ data }), ms); };
      if (m.type === 'load') {
        fake.devices.push(m.device);
        if (fake.gpuBroken && m.device === 'webgpu') reply({ type: 'error', message: 'no adapter' }, fake.loadMs);
        else reply({ type: 'loaded' }, fake.loadMs);
      } else {
        fake.languages.push(m.language);
        const n = ++this.run;
        const lines = [['Good', 'morning', 'and', 'thank', 'you', 'for', 'coming', 'in', 'today.'],
          ['The', 'library', 'is', 'where', 'I', 'study', 'most', 'evenings', 'now.'],
          ['At', 'home', 'it', 'is', 'too', 'loud', 'for', 'me', 'to', 'think.']];
        const words = [];
        lines.forEach((l, i) => l.forEach((w, j) => words.push({ text: ' ' + w, t0: i * 6 + j * 0.5 + 1, t1: i * 6 + j * 0.5 + 1.4 })));
        reply({ type: 'result', words: n === 1 ? words : [{ text: ' Part', t0: 1, t1: 1.5 }, { text: ' ' + n + '.', t0: 2, t1: 2.5 }] }, fake.runMs);
      }
    }
    terminate() { fake.ended++; clearTimeout(this.timer); }
  };
}

// After the app has loaded: the model list expects the small fake files instead of the real ones.
async function useFakeModels(page) {
  const names = await page.evaluate(() => [...new Set(MarginModels.LIST.flatMap(m => ['gpu', 'cpu'].flatMap(k => m[k] ? m[k].files.map(f => f.name) : [])))]);
  const facts = {};
  names.forEach(n => { const b = fakeFile(n); facts[n] = [b.length, crypto.createHash('sha256').update(b).digest('hex')]; });
  await page.evaluate(facts => MarginModels.LIST.forEach(m => ['gpu', 'cpu'].forEach(k => {
    if (!m[k]) return;
    m[k].files.forEach(f => { f.bytes = facts[f.name][0]; f.sha256 = facts[f.name][1]; });
    m[k].total = m[k].files.reduce((n, f) => n + f.bytes, 0);
  })), facts);
}

module.exports = async function t11(browser, url, label, origin, external, isLocal) {
  const net = { asked: [], hold: false, held: [] };
  async function newContext(opts) {
    const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 850 } }, opts.viewport ? { viewport: opts.viewport } : {}));
    ctx.on('request', r => { const u = r.url(); if (!isLocal(u, origin) && !u.startsWith('https://huggingface.co/onnx-community/')) external.push(u); });
    await ctx.addCookies([{ name: 'seen', value: '1', domain: 'huggingface.co', path: '/', secure: true, sameSite: 'None' }]);
    await ctx.route('https://huggingface.co/**', async route => {
      const req = route.request();
      net.asked.push({ url: req.url(), method: req.method(), headers: await req.allHeaders(), body: req.postData() });
      if (net.hold) { net.held.push(route); return; }
      const name = req.url().replace(/^.*\/resolve\/[0-9a-f]+\//, '');
      await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/octet-stream' }, body: fakeFile(name) });
    });
    await ctx.addInitScript(standIns, !!opts.noChip);
    return ctx;
  }
  async function openPage(ctx, at) {
    const page = await ctx.newPage();
    page.on('pageerror', e => { throw e; });
    await page.goto(at || url);
    await page.waitForFunction(() => window.MarginModels);
    await useFakeModels(page);
    return page;
  }
  const shot = async (page, name) => { if (SHOTS && label === 'file://') await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const bar = page => page.locator('#job-text');
  const ready = (page, name) => page.locator('#job-text', { hasText: 'The transcript of "' + name + '" is ready.' }).waitFor();
  const time = page => page.locator('#audio-player').evaluate(p => p.currentTime);
  const paused = page => page.locator('#audio-player').evaluate(p => p.paused);
  const isFocused = (page, sel) => page.locator(sel).evaluate(e => e === document.activeElement);
  // Looking must never create a database: the app would then find one with nothing in it.
  const stored = (page, what) => page.evaluate(async what => {
    const name = what === 'pieces' || what === 'models' ? 'margin-qda-models' : 'margin-qda';
    if (!(await indexedDB.databases()).some(d => d.name === name)) return [];
    return new Promise((res, rej) => {
    const open = indexedDB.open(name);
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const store = open.result.transaction(what).objectStore(what), get = what === 'pieces' ? store.getAllKeys() : store.getAll();
      get.onsuccess = () => { open.result.close(); res(JSON.parse(JSON.stringify(get.result))); };
      get.onerror = () => { open.result.close(); rej(get.error); };
    };
    });
  }, what);
  const databases = page => page.evaluate(async () => (await indexedDB.databases()).map(d => d.name).sort());

  async function newProject(page, name, seconds, recording) {
    await page.getByLabel('Project name').fill(name);
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Open project ' + name }).click();
    await page.getByText('Project "' + name + '" opened.').waitFor();
    await page.getByLabel('Add a recording').setInputFiles({ name: recording, mimeType: 'audio/wav', buffer: toneWav(seconds) });
    await page.getByText('Added the recording "' + recording + '".').waitFor();
    await page.getByRole('button', { name: 'Play and code ' + recording }).click();
    await page.locator('#tx-actions').waitFor({ state: 'visible' });
  }
  async function openSetup(page) {
    await page.locator('#tx-start:visible, #tx-again:visible').click();
    await page.locator('#tx-setup').waitFor({ state: 'visible' });
  }
  async function start(page, model) {
    await openSetup(page);
    await page.locator('#tx-m-' + model).check();
    await page.locator('#tx-go').click();
  }

  // ---------- a speech model on its own, from the start screen ----------
  {
    const c0 = await newContext({}), h = await openPage(c0), asked = net.asked.length;
    const pick = h.getByLabel('Speech model', { exact: true }), get = h.locator('#models-download'), said = h.locator('#models-msg');
    await h.locator('#models-get').waitFor();
    const offered = await pick.locator('option').allTextContents();
    assert.equal(offered.length, 4);
    assert.deepEqual(offered.map(x => x.replace(/[\d,]+ MB/, 'n MB')), ['Tiny, n MB', 'Base, n MB', 'Small, n MB (recommended)', 'Turbo, n MB']);
    assert.deepEqual([await pick.inputValue(), await get.textContent()], ['small', 'Download Small'], 'the recommended one is chosen');
    assert.equal(net.asked.length, asked, 'nothing is downloaded until the button is chosen');
    await shot(h, 'models-get');
    await pick.selectOption('tiny');
    assert.equal(await get.textContent(), 'Download Tiny');
    // Cancel: nothing is kept, and the choice stays.
    net.hold = true;
    await get.focus(); await h.keyboard.press('Enter');
    await bar(h).getByText(/ownload.* Tiny/).waitFor();
    assert.ok(await isFocused(h, '#job-text'));
    await get.click(); await said.getByText('A speech model is already downloading.').waitFor();
    await h.locator('#job-cancel').click();
    await bar(h).getByText('The download was stopped.').waitFor();
    net.hold = false; net.held.splice(0).forEach(r => r.abort().catch(() => {}));
    await h.locator('#job-close').click();
    assert.equal((await stored(h, 'models')).length, 0);
    assert.equal(await pick.inputValue(), 'tiny');
    // Removing all data stops a download.
    net.hold = true;
    await get.click(); await bar(h).getByText(/ownload.* Tiny/).waitFor();
    await h.locator('#remove-all').click(); await h.locator('#remove-all-yes').click();
    await h.locator('#list-msg').getByText('All marginQDA data kept here was removed. Original files').waitFor();
    await h.locator('#job').waitFor({ state: 'hidden' });
    net.hold = false; net.held.splice(0).forEach(r => r.abort().catch(() => {}));
    await h.locator('#models-get').waitFor();
    // To the end: the model is in the list, and a recording uses it without another download.
    await pick.selectOption('tiny'); await get.click();
    await bar(h).getByText('Tiny is ready.').waitFor();
    await h.locator('#models-list').getByText('Tiny').waitFor();
    assert.equal(await h.locator('#models-get').isVisible(), false);
    await h.locator('#job-close').click();
    const after = net.asked.length;
    await newProject(h, 'Ready', 20, 'ready.wav'); await openSetup(h);
    await h.locator('#tx-m-tiny').check();
    assert.equal(await h.locator('#tx-go').textContent(), 'Start transcribing');
    await h.locator('#tx-go').click(); await ready(h, 'ready.wav');
    assert.equal(net.asked.length, after, 'no second download');
    await c0.close();
    // Without a graphics chip, Turbo is not offered. Without room, the reason is there and nothing starts.
    const c1 = await newContext({ noChip: true }); await c1.addInitScript(() => { navigator.storage.estimate = async () => ({ quota: 5e6, usage: 0 }); });
    const n = await c1.newPage(); await n.goto(url); await n.locator('#models-get').waitFor();
    assert.equal(await n.locator('#models-pick option').count(), 3);
    await n.locator('#models-room').getByText('There is not enough room in this browser.').waitFor();
    await n.locator('#models-download').click();
    assert.equal(await n.locator('#job').isVisible(), false);
    await c1.close();
    net.asked.length = asked;
  }

  // ---------- the set-up section, the download, the job ----------
  const ctx = await newContext({});
  const page = await openPage(ctx);
  assert.equal(await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content'),
    "default-src 'self'; connect-src 'none'; script-src 'self' blob: 'wasm-unsafe-eval'; worker-src 'self' blob:; img-src 'self' data: blob:; media-src blob:; object-src 'none'; base-uri 'none'; form-action 'none'");
  await page.locator('#models-get').waitFor();
  await newProject(page, 'Voices', 60, 'talk.wav');
  assert.equal(await page.evaluate(() => !!window.MarginSpeechSources), false, 'the engine is not loaded until someone transcribes');
  const button = page.getByRole('button', { name: 'Transcribe on this computer' });
  await button.focus();
  await page.keyboard.press('Enter');
  await page.locator('#tx-setup').waitFor({ state: 'visible' });
  assert.ok(await isFocused(page, '#tx-h'), 'focus on the set-up heading');
  await page.getByText('The recording stays on this computer.').waitFor();
  await page.getByText('it will not say who is speaking.').waitFor();
  await page.getByText('The download comes from huggingface.co. Nothing about your project is sent.').waitFor();
  for (const n of ['Tiny', 'Base', 'Small', 'Turbo']) assert.equal(await page.getByRole('radio', { name: n }).count(), 1, n);
  assert.equal(await page.getByRole('radio', { name: 'Small Recommended for this computer' }).isChecked(), true);
  assert.ok((await page.locator('#tx-m-small-about').textContent()).includes('(a guess)'));
  assert.equal(await page.getByLabel('Language spoken in the recording').inputValue(), 'en');
  assert.match(await page.locator('#tx-go').textContent(), /^Download \d+ MB and transcribe$/);
  assert.ok(!/inference|webgpu|quantiz|token|\bGPU\b/i.test(await page.locator('#tx-setup').textContent()), 'plain words');
  await shot(page, 'setup-desktop');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#tx-setup').isVisible(), false);
  assert.ok(await isFocused(page, '#tx-start'), 'Escape returns to the button');
  await openSetup(page);
  await page.locator('#tx-cancel').click();
  assert.equal(net.asked.length, 0, 'nothing is asked for before the download button, or after declining');

  // by keyboard: pick Tiny with the arrow keys, choose a language, start
  await page.locator('#tx-start').focus();
  await page.keyboard.press('Enter');
  await page.locator('#tx-setup').waitFor({ state: 'visible' });
  await page.keyboard.press('Tab');
  assert.ok(await isFocused(page, '#tx-m-small'));
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  assert.ok(await isFocused(page, '#tx-m-tiny'));
  await page.keyboard.press('Tab');
  await page.getByLabel('Language spoken in the recording').selectOption('es');
  await page.evaluate(() => { window.__fake.runMs = 700; });
  await page.locator('#tx-go').focus();
  await page.keyboard.press('Enter');
  await bar(page).getByText(/^Writing out talk.wav: \d+%/).waitFor();
  await page.locator('#job-live').getByText(/Writing out: \d+ percent|Started/).waitFor();
  assert.equal(await page.locator('#job-cancel').isEnabled(), true);
  assert.equal(await page.locator('#job-progress').isVisible(), true);
  assert.equal(await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }), true, 'leaving warns while a job runs');
  // a second job is refused, and the app can be used meanwhile
  await openSetup(page);
  await page.locator('#tx-go').click();
  await page.locator('#tx-err').getByText('already writing out a recording').waitFor();
  await page.locator('#tx-cancel').click();
  await page.locator('#back-project').click();
  await page.locator('#project-h').waitFor();
  await bar(page).getByText(/Writing out talk.wav/).waitFor();
  await shot(page, 'job-bar-desktop');
  await ready(page, 'talk.wav');
  assert.equal(await page.evaluate(() => location.hash.includes('file=')), false, 'the person is not moved');
  await page.locator('#files li', { hasText: 'talk.wav (transcript)' }).getByText('Transcript of talk.wav').waitFor();
  await page.locator('#files li', { has: page.getByRole('button', { name: 'Play and code talk.wav' }) }).getByText('Has a transcript').waitFor();
  // T27: Search looks in the transcript made from the recording, and in nothing for the recording itself.
  await page.locator('#nav-search').click();
  await page.locator('#sr-q').fill('library');
  await page.locator('#sr-q').press('Enter');
  await page.locator('#sr-r-h', { hasText: '1 match in 1 transcript' }).waitFor();
  assert.deepEqual(await page.locator('#sr-list h4').allTextContents(), ['talk.wav (transcript): 1 match']);
  await page.locator('#sr-back').click();
  assert.deepEqual(await page.evaluate(() => [window.__fake.devices, window.__fake.languages[0], window.__fake.workers === window.__fake.ended]), [['webgpu'], 'es', true]);
  assert.equal(net.asked.length, 7, 'the seven files of one model');
  net.asked.forEach(r => {
    assert.match(r.url, /^https:\/\/huggingface\.co\/onnx-community\/whisper-tiny_timestamped\/resolve\/[0-9a-f]{40}\/[a-z_0-9/]+\.(json|onnx)$/);
    assert.equal(r.method, 'GET');
    assert.equal(r.body, null);
    assert.equal(r.headers.referer, undefined, 'no referrer');
    assert.equal(r.headers.cookie, undefined, 'no cookies');
    assert.ok(!/Voices|talk/i.test(JSON.stringify(r.headers) + r.url), 'no user text');
  });
  assert.equal(await page.locator('iframe').count(), 0, 'the download frame is gone');

  // ---------- the linked transcript ----------
  await page.locator('#job-open').focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'talk.wav (transcript)' }).waitFor();
  await page.locator('#text .line').first().waitFor();
  await page.waitForFunction(() => document.getElementById('audio-player').readyState >= 1);
  assert.equal(await page.locator('#job').isVisible(), false);
  const lines = await page.locator('#text p').allTextContents();
  assert.deepEqual(lines.slice(0, 3), ['Good morning and thank you for coming in today.', 'The library is where I study most evenings now.', 'At home it is too loud for me to think.']);
  assert.equal(await page.locator('#text button.ltime[tabindex="0"]').count(), 1, 'one time button in the Tab order');
  await page.getByRole('button', { name: 'Play from 0:07' }).click();
  await page.waitForFunction(() => { const p = document.getElementById('audio-player'); return !p.paused && p.currentTime >= 7; });
  await page.locator('#text .line.now').getByText('The library').waitFor();
  assert.ok(parseFloat(await page.locator('#text .line.now').evaluate(e => getComputedStyle(e).borderLeftWidth)) >= 4);
  await shot(page, 'transcript-desktop');
  await page.getByRole('button', { name: /^Pause, / }).click();
  assert.equal(await paused(page), true);
  // the keyboard moves among the times with the arrows
  await page.getByRole('button', { name: 'Play from 0:07' }).focus();
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Play from 0:13');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.getElementById('audio-player').currentTime >= 13);
  await page.locator('#play-pause').click();
  assert.equal(await paused(page), true);
  // a click on a word plays from that word, once the person has turned that on
  assert.equal(await page.getByLabel('Click a word to hear it').isChecked(), false);
  await page.getByLabel('Click a word to hear it').check();
  const word = (line, w) => page.evaluate(([line, w]) => {
    const p = document.querySelectorAll('#text p')[line];
    const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walk.nextNode())) {
      const at = n.data.indexOf(w);
      if (at >= 0) { const r = document.createRange(); r.setStart(n, at); r.setEnd(n, at + w.length); const b = r.getBoundingClientRect(); return { x: b.x + 4, x2: b.right - 2, y: b.y + b.height / 2 }; }
    }
  }, [line, w]);
  await page.locator('#text').scrollIntoViewIfNeeded();
  let at = await word(0, 'thank');
  await page.mouse.click(at.x, at.y);
  await page.waitForFunction(() => !document.getElementById('audio-player').paused);
  let t = await time(page);
  assert.ok(t >= 2.5 && t < 4, 'the fourth word starts at 2.5 s: ' + t);
  await page.locator('#play-pause').click();
  // dragging to select never starts playback
  await page.locator('#audio-player').evaluate(p => { p.currentTime = 0; });
  const a = await word(1, 'library'), b = await word(1, 'study');
  await page.mouse.move(a.x - 3, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x2, b.y, { steps: 8 });
  await page.mouse.up();
  await page.locator('#pick-live').getByText('library is where I study').waitFor();
  await page.waitForTimeout(800);
  assert.equal(await paused(page), true);
  assert.equal(await time(page), 0);
  // "Play from here" for the passage picked
  await page.locator('#play-here').click();
  await page.waitForFunction(() => document.getElementById('audio-player').currentTime >= 7.5);
  await page.locator('#play-pause').click();
  // with the box unticked, a click only picks the line
  await page.getByLabel('Click a word to hear it').uncheck();
  await page.locator('#audio-player').evaluate(p => { p.currentTime = 0; });
  at = await word(2, 'loud');
  await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(800);
  assert.equal(await paused(page), true);
  assert.equal(await time(page), 0);
  await page.getByLabel('Click a word to hear it').check();

  // ---------- codes, memos, and correcting the words ----------
  const c0 = await word(1, 'library'), c1 = await word(1, 'study');
  await page.mouse.move(c0.x - 3, c0.y);
  await page.mouse.down();
  await page.mouse.move(c1.x2, c1.y, { steps: 8 });
  await page.mouse.up();
  await page.locator('#pick-live').getByText('library is where I study').waitFor();
  await page.locator('#tag-btn').click();
  await page.locator('#tag-new').fill('Study space');
  await page.locator('#tag-new-btn').click();
  await page.locator('#tag-form').getByText('Code "Study space" added and selected.').waitFor();
  await page.locator('#tag-apply').click();
  await page.locator('#text mark.coded').waitFor();
  await page.locator('#text mark.coded').focus();
  await page.keyboard.press('Enter');
  await page.locator('#passage-memos summary').click();
  await page.getByRole('textbox', { name: 'Memo on this passage' }).fill('Quiet matters.');
  await page.getByRole('button', { name: 'Save memo on this passage' }).click();
  await page.locator('#coding-msg').getByText('Memo on the passage saved.').waitFor();
  await page.locator('#passage-close').click();

  await page.locator('#text button.ltime').nth(1).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');   // play, then pause
  await page.getByRole('button', { name: 'Edit this line' }).focus();
  await page.keyboard.press('Enter');
  const box = page.getByLabel('Correct the words at 0:07');
  assert.ok(await box.evaluate(e => e === document.activeElement));
  assert.equal(await box.inputValue(), lines[1]);
  // taking away coded words is refused, beside the box
  await box.fill('Most evenings now.');   // every coded word taken out: nothing left to cover
  await page.keyboard.press('Enter');
  await page.locator('#line-box-err').getByText('This change would remove words you have coded. Remove the code first, or keep some of those words.').waitFor();
  assert.equal(await box.getAttribute('aria-invalid'), 'true');
  await shot(page, 'edit-refused-desktop');
  // Escape keeps what was typed
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#line-box').count(), 0);
  await page.locator('#coding-msg').getByText('Your correction is not saved yet.').waitFor();
  assert.equal(await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }), true);
  await page.locator('#back-project').click();
  await page.getByRole('button', { name: 'Read talk.wav (transcript)' }).click();
  await box.waitFor();
  assert.equal(await box.inputValue(), 'Most evenings now.', 'the unsaved correction is still there');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(await page.locator('#text p:visible').nth(1).textContent(), lines[1]);
  // a good correction, then Undo, then again
  const fixed = 'The big library is where I study most evenings now.';
  async function correct(text) {
    await page.locator('#text button.ltime').nth(1).focus();
    await page.getByRole('button', { name: 'Edit this line' }).click();
    await box.fill(text);
    await page.getByRole('button', { name: 'Save line' }).click();
  }
  await correct(fixed);
  await page.locator('#coding-msg').getByText('Line saved. You can choose Undo to take it back.').waitFor();
  assert.equal(await page.locator('#text p').nth(1).textContent(), fixed);
  assert.equal(await page.locator('#text mark.coded').textContent(), 'library is where I study', 'the code stays on its words');
  await page.getByRole('button', { name: 'Undo: Corrected a line.' }).focus();
  await page.keyboard.press('Enter');
  await page.locator('#coding-msg').getByText('Undone. The line is back as it was.').waitFor();
  assert.equal(await page.locator('#text p').nth(1).textContent(), lines[1]);
  assert.equal(await page.locator('#text mark.coded').textContent(), 'library is where I study');

  // a passage memo typed and not saved would be left behind if the words moved, so the line waits
  await page.locator('#text mark.coded').focus();
  await page.keyboard.press('Enter');
  await page.getByRole('textbox', { name: 'Memo on this passage' }).fill('Quiet matters a lot.');
  await page.locator('#passage-close').click();
  await correct(fixed);
  await page.locator('#line-box-err').getByText('Save that memo first').waitFor();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.locator('#text mark.coded').focus();
  await page.keyboard.press('Enter');
  await page.getByRole('textbox', { name: 'Memo on this passage' }).fill('Quiet matters.');
  await page.locator('#passage-close').click();

  // another tab with the same transcript open reads it again when the words change
  const other = await openPage(ctx, page.url());
  await other.locator('#text p').nth(1).waitFor();
  await correct(fixed);
  await other.locator('#page-msg').getByText('was changed in another marginQDA tab').waitFor();
  assert.equal(await other.locator('#text p').nth(1).textContent(), fixed);
  assert.equal(await other.locator('#text mark.coded').textContent(), 'library is where I study');
  await other.close();

  // reload keeps everything
  await page.reload();
  await page.locator('#text p').nth(1).waitFor();
  await useFakeModels(page);
  assert.equal(await page.locator('#text p').nth(1).textContent(), fixed);
  assert.equal(await page.locator('#text mark.coded.has-memo').textContent(), 'library is where I study');
  assert.equal(await page.getByRole('button', { name: 'Play from 0:07' }).count(), 1);

  // ---------- save, remove everything, open again ----------
  await page.locator('#back-project').click();
  const downloading = page.waitForEvent('download');
  await page.locator('#nav-export').click();
  await page.locator('#save-project').click();
  const saved = fs.readFileSync(await (await downloading).path());
  assert.equal(JSON.parse(saved).version, 3);
  await page.locator('#back-home').click();
  await page.getByRole('button', { name: /^Delete Tiny/ }).waitFor();
  await page.locator('#models-list').getByText(/^\d+ MB$/).waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('#remove-all').click();
  await page.locator('#remove-all-warning').getByText('speech models').waitFor();
  await page.locator('#remove-all-yes').click();
  await page.locator('#list-msg').getByText('All marginQDA data kept here was removed.').waitFor();
  assert.ok(!(await databases(page)).includes('margin-qda-models'), 'the models database is deleted');
  assert.equal((await stored(page, 'files')).length, 0);
  await page.locator('#models-get').waitFor();
  await page.getByLabel('Open a saved project file').setInputFiles({ name: 'voices.margin.json', mimeType: 'application/json', buffer: saved });
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await page.getByRole('button', { name: 'Open project Voices' }).click();
  await page.getByRole('button', { name: 'Read talk.wav (transcript)' }).click();
  await page.locator('#text p').nth(1).waitFor();
  await page.waitForFunction(() => document.getElementById('audio-player').readyState >= 1);
  await page.getByRole('button', { name: 'Play from 0:13' }).click();
  await page.waitForFunction(() => document.getElementById('audio-player').currentTime >= 13);
  assert.equal(await page.locator('#text mark.coded').textContent(), 'library is where I study');
  // the recording is removed: the transcript stays, with nothing to play; Undo links them again
  await page.locator('#back-project').click();
  await page.getByRole('button', { name: 'Remove talk.wav', exact: true }).click();
  await page.locator('#remove-yes').click();
  await page.locator('#undo-btn').waitFor();
  await page.getByRole('button', { name: 'Read talk.wav (transcript)' }).click();
  await page.locator('#tx-missing').getByText('The recording for this transcript is not in this project, so there is nothing to play.').waitFor();
  await page.locator('#text p').first().waitFor();
  assert.equal(await page.locator('#text button.ltime').count(), 0);
  assert.equal(await page.locator('#text .ltime').count() > 2, true, 'the times are still shown');
  assert.equal(await page.locator('#audio-player').isVisible(), false);
  assert.equal(await page.locator('#play-here').isVisible(), false);
  assert.equal(await page.locator('#edit-line').isVisible(), true, 'the words can still be corrected');
  await shot(page, 'recording-gone-desktop');
  await page.locator('#back-project').click();
  await page.locator('#undo-btn').click();
  await page.getByRole('button', { name: 'Play and code talk.wav' }).waitFor();
  await page.getByRole('button', { name: 'Read talk.wav (transcript)' }).click();
  await page.getByRole('button', { name: 'Play from 0:07' }).waitFor();
  await ctx.close();

  // ---------- cancel in each phase, and things going away under a job ----------
  const ctx2 = await newContext({});
  const p = await openPage(ctx2);
  await newProject(p, 'Stops', 40, 'long.wav');
  const nothingAdded = async () => assert.equal((await stored(p, 'files')).length, 1, 'no transcript was added');
  const stoppedByPerson = async () => {
    await p.locator('#job-cancel').click();
    await bar(p).getByText('Stopped. Nothing was added.').waitFor();
    assert.equal(await p.locator('#job-progress').isVisible(), false);
    await p.waitForTimeout(150);
    await nothingAdded();
  };
  net.hold = true;
  await start(p, 'tiny');
  await bar(p).getByText(/Getting ready|Downloading/).waitFor();
  await p.waitForFunction(() => document.querySelector('iframe'));
  while (!net.held.length) await p.waitForTimeout(50);
  await stoppedByPerson();
  assert.equal(await p.locator('iframe').count(), 0);
  assert.equal((await stored(p, 'models')).length, 0);
  assert.equal((await stored(p, 'pieces')).length, 0, 'a stopped download leaves no pieces');
  net.hold = false;
  net.held.splice(0).forEach(r => r.abort().catch(() => {}));
  await p.evaluate(() => { window.__fake.loadMs = 60000; });
  await start(p, 'tiny');
  await bar(p).getByText('Starting the speech model.').waitFor();
  await stoppedByPerson();
  assert.equal((await stored(p, 'models')).length, 1, 'a finished download is kept');
  await p.evaluate(() => { window.__fake.loadMs = 10; window.__fake.runMs = 60000; });
  await start(p, 'tiny');
  await bar(p).getByText(/^Writing out long.wav: 0%/).waitFor();
  await p.locator('#back-project').click();
  await p.locator('#back-home').click();
  await p.locator('#models-list').getByRole('button', { name: /^Delete Tiny/ }).click();
  await p.getByRole('button', { name: 'Yes, delete it' }).click();
  await p.locator('#models-msg').getByText('being used right now').waitFor();
  await stoppedByPerson();
  assert.ok(await p.evaluate(() => window.__fake.workers === window.__fake.ended), 'every worker was ended');
  // delete a model, with a question first
  await p.locator('#models-list').getByRole('button', { name: /^Delete Tiny/ }).click();
  await p.getByText('You can download it again later.').waitFor();
  assert.ok(await isFocused(p, '#model-no-tiny-gpu'));
  await shot(p, 'models-desktop');
  await p.keyboard.press('Enter');
  await p.locator('#models-msg').getByText('Kept Tiny').waitFor();
  await p.locator('#models-list').getByRole('button', { name: /^Delete Tiny/ }).click();
  await p.getByRole('button', { name: 'Yes, delete it' }).click();
  await p.locator('#models-get').waitFor();   // with no model left, one can be downloaded again
  assert.equal((await stored(p, 'pieces')).length, 0);
  // the recording is removed while it is being written out
  await p.getByRole('button', { name: 'Open project Stops' }).click();
  await p.getByRole('button', { name: 'Play and code long.wav' }).click();
  await start(p, 'tiny');
  await bar(p).getByText(/^Writing out long.wav/).waitFor();
  await p.locator('#back-project').click();
  await p.getByRole('button', { name: 'Remove long.wav' }).click();
  await p.locator('#remove-yes').click();
  await bar(p).getByText('The recording was removed, so writing it out stopped.').waitFor();
  await p.locator('#undo-btn').click();
  // everything is removed in another tab while it is being written out
  await p.getByRole('button', { name: 'Play and code long.wav' }).click();
  await start(p, 'tiny');
  await bar(p).getByText(/^Writing out long.wav/).waitFor();
  const wiper = await openPage(ctx2);
  await wiper.locator('#remove-all').click();
  await wiper.locator('#remove-all-yes').click();
  await wiper.locator('#list-msg').getByText('All marginQDA data kept here was removed.').waitFor();
  await bar(p).getByText('All marginQDA data was removed, so writing out the recording stopped. Nothing was added.').waitFor();
  assert.ok(!/long\.wav|Stops/.test(await p.locator('body').textContent()), 'no names left on the screen');
  await ctx2.close();

  // ---------- the graphics chip fails; a computer without one ----------
  const ctx3 = await newContext({});
  const g = await openPage(ctx3);
  await newProject(g, 'Chip', 35, 'chip.wav');
  // not enough room: it says how much is needed, and nothing is downloaded
  await g.evaluate(() => { window.__estimate = navigator.storage.estimate; navigator.storage.estimate = async () => ({ quota: 1000, usage: 0 }); });
  const askedBefore = net.asked.length;
  await openSetup(g);
  await g.locator('#tx-m-base').check();
  await g.locator('#tx-room').getByText(/This model needs \d+ MB and there is room for 0 MB/).waitFor();
  await g.locator('#tx-go').click();
  await g.locator('#tx-err').getByText('not enough room').waitFor();
  await g.locator('#tx-cancel').click();
  assert.equal(net.asked.length, askedBefore);
  await g.evaluate(() => { navigator.storage.estimate = window.__estimate; });
  await g.evaluate(() => { window.__fake.gpuBroken = true; });
  await start(g, 'base');
  await bar(g).getByText('The graphics chip in this computer could not run the speech model.').waitFor();
  await g.getByRole('button', { name: /^Download \d+ MB and use the slower way$/ }).click();
  await ready(g, 'chip.wav');
  assert.deepEqual(await g.evaluate(() => window.__fake.devices), ['webgpu', 'wasm']);
  await ctx3.close();

  const ctx4 = await newContext({ noChip: true, viewport: { width: 360, height: 740 } });
  const n = await openPage(ctx4);
  const narrow = async () => assert.ok(await n.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'fits 360 px');
  await newProject(n, 'Narrow', 35, 'narrow.wav');
  await openSetup(n);
  assert.equal(await n.locator('#tx-m-turbo').isDisabled(), true);
  await n.locator('#tx-m-turbo-about').getByText('It needs a graphics chip.').waitFor();
  assert.equal(await n.getByRole('radio', { name: 'Base Recommended for this computer' }).isChecked(), true);
  await narrow();
  await shot(n, 'setup-360');
  await n.evaluate(() => { window.__fake.runMs = 1500; });
  await n.locator('#tx-go').click();
  await bar(n).getByText(/^Writing out narrow.wav/).waitFor();
  await narrow();
  await shot(n, 'job-bar-360');
  await ready(n, 'narrow.wav');
  await shot(n, 'job-done-360');
  await n.locator('#job-open').click();
  await n.locator('#text .line').first().waitFor();
  await narrow();
  await shot(n, 'transcript-360');
  await n.locator('#text').scrollIntoViewIfNeeded();
  await shot(n, 'transcript-360-lines');
  await n.locator('#text button.ltime').first().focus();
  await n.locator('#edit-line').click();
  await narrow();
  await shot(n, 'edit-360');
  await n.locator('#back-project').click();
  assert.equal(await n.locator('#back-home').isVisible(), false, 'on a phone the project panel is behind Menu');
  await n.locator('#menu-btn').click();
  await n.locator('#back-home').click();
  await n.locator('#models-list').scrollIntoViewIfNeeded();
  await narrow();
  await shot(n, 'models-360');

  // a three-hour transcript opens quickly, with no element for each word
  const long = await n.evaluate(async () => {
    const store = MarginStore.createStore(MarginStore.idbBackend());
    const words = [];
    for (let i = 0; i < 30000; i++) words.push({ text: ' w' + i + (i % 12 === 11 ? '.' : ''), t0: i * 0.36, t1: i * 0.36 + 0.3 });
    const built = MarginSpeech.build(words);
    const project = (await store.list())[0];
    const recording = (await store.listFiles(project.id)).find(f => f.kind === 'audio');
    const r = await store.addTranscript(project.id, recording.id, { name: 'very long', text: built.text, marks: built.marks, model: 'tiny', language: 'en' });
    return { hash: '#project=' + project.id + '&file=' + r.file.id, lines: built.text.split('\n\n').length };
  });
  const took = await n.evaluate(async long => {
    const began = performance.now();
    location.hash = long.hash;
    while (document.querySelectorAll('#text .line').length < long.lines) await new Promise(r => setTimeout(r, 20));
    return performance.now() - began;
  }, long);
  assert.ok(long.lines >= 2400 && took < 2500, long.lines + ' lines opened in ' + Math.round(took) + ' ms');
  assert.ok(await n.locator('#text *').count() <= long.lines * 4, 'no element for each word');
  await ctx4.close();
  console.log('  T11 long transcript: ' + long.lines + ' lines in ' + Math.round(took) + ' ms', label);
  console.log('  T11 transcribe: set-up, download rules, job, linked reader, corrections, cancel, models, project file, 360 px', label);
};

module.exports.helpers = { toneWav, fakeFile, standIns, useFakeModels };
