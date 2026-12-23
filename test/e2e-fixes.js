// SPDX-License-Identifier: AGPL-3.0-only
// T11 review fixes, run by e2e.js on file:// and http://. Same stand-ins as e2e-transcribe.js.
const assert = require('assert');
const path = require('path');
const { toneWav, fakeFile, standIns, useFakeModels } = require('./e2e-transcribe.js').helpers;

const SHOTS = process.env.SHOTS;
const LINES = ['Good morning and thank you for coming in today.', 'The library is where I study most evenings now.',
  'At home it is too loud for me to think.'];

function world(browser, url, origin, external, isLocal) {
  const net = { asked: [], holdOnnx: false, held: [] };
  const contexts = [];
  async function context(viewport) {
    const ctx = await browser.newContext({ viewport: viewport || { width: 1280, height: 850 } });
    contexts.push(ctx);
    ctx.on('request', r => { const u = r.url(); if (!isLocal(u, origin) && !u.startsWith('https://huggingface.co/onnx-community/')) external.push(u); });
    await ctx.route('https://huggingface.co/**', async route => {
      const name = route.request().url().replace(/^.*\/resolve\/[0-9a-f]+\//, '');
      net.asked.push(name);
      if (net.holdOnnx && name.endsWith('.onnx')) { net.held.push(route); return; }
      await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/octet-stream' }, body: fakeFile(name) });
    });
    await ctx.addInitScript(standIns, false);
    return ctx;
  }
  async function open(ctx, at) {
    const page = await ctx.newPage();
    page.on('pageerror', e => { throw e; });
    page.setDefaultTimeout(8000);
    await page.goto(at || url);
    await page.waitForFunction(() => window.MarginModels);
    await useFakeModels(page);
    return page;
  }
  return { net, context, open, close: async () => { for (const c of contexts.splice(0)) await c.close(); } };
}

async function newRecording(page, name) {
  await page.getByLabel('Project name').fill(name);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Open project ' + name }).click();
  await page.getByText('Project "' + name + '" opened.').waitFor();
  await page.getByLabel('Add a recording').setInputFiles({ name: 'talk.wav', mimeType: 'audio/wav', buffer: toneWav(57) });
  await page.getByText('Added the recording "talk.wav".').waitFor();
}

// A transcript put straight into storage, with a code on each phrase given, then opened.
async function newTranscript(page, coded) {
  await newRecording(page, 'Study');
  const hash = await page.evaluate(async ([lines, coded]) => {
    const store = MarginStore.createStore(MarginStore.idbBackend());
    const project = (await store.list())[0];
    const recording = (await store.listFiles(project.id))[0];
    const words = [];
    lines.forEach((l, i) => l.split(' ').forEach((w, j) => words.push({ text: ' ' + w, t0: i * 6 + j * 0.5 + 1, t1: i * 6 + j * 0.5 + 1.4 })));
    const built = MarginSpeech.build(words);
    const file = (await store.addTranscript(project.id, recording.id, { text: built.text, marks: built.marks, model: 'tiny', language: 'en' })).file;
    for (const phrase of coded || []) {
      const code = (await store.createCode(project.id, 'About ' + phrase)).code;
      const at = built.text.indexOf(phrase);
      await store.addCodings(project.id, file.id, [code.id], { start: at, end: at + phrase.length });
    }
    return '#project=' + project.id + '&file=' + file.id;
  }, [LINES, coded]);
  await page.evaluate(hash => { location.hash = hash; }, hash);
  await page.locator('#text .line').nth(2).waitFor();
}

const word = (page, line, w) => page.evaluate(([line, w]) => {
  const p = document.querySelectorAll('#text p')[line];
  const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walk.nextNode())) {
    const at = n.data.indexOf(w);
    if (at >= 0) { const r = document.createRange(); r.setStart(n, at); r.setEnd(n, at + w.length); const b = r.getBoundingClientRect(); return { x: b.x + 4, x2: b.right - 2, y: b.y + b.height / 2 }; }
  }
}, [line, w]);
const dblWait = 800;   // longer than the app waits for a second click
const lineText = (page, i) => page.locator('#text p').nth(i).textContent();
const warns = page => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
const databases = page => page.evaluate(async () => (await indexedDB.databases()).map(d => d.name));
async function correct(page, line, text) {
  await page.locator('#text button.ltime').nth(line).focus();
  await page.getByRole('button', { name: 'Edit this line' }).click();
  await page.locator('#line-box').fill(text);
  await page.getByRole('button', { name: 'Save line' }).click();
}

const blocks = {
  // 1: asked before a code would cover other words
  async confirm(w, shot) {
    const page = await w.open(await w.context());
    await newTranscript(page, ['The library']);
    await correct(page, 1, 'A café is where I study most evenings now.');
    const ask = page.getByRole('group', { name: /This line has coded words/ });
    await ask.getByText('After saving, the code will cover: “A café”').waitFor();
    await ask.getByText('Save anyway?').waitFor();
    assert.equal(await page.locator('#text mark.coded').textContent(), 'The library', 'nothing saved yet');
    await shot(page, 'confirm-1280');
    await page.setViewportSize({ width: 360, height: 740 });
    await ask.scrollIntoViewIfNeeded();
    await shot(page, 'confirm-360');
    await page.setViewportSize({ width: 1280, height: 850 });
    await ask.getByRole('button', { name: 'Go back' }).click();
    assert.equal(await ask.count(), 0);
    assert.ok(await page.locator('#line-box').evaluate(e => e === document.activeElement));
    await page.getByRole('button', { name: 'Save line' }).click();
    await ask.getByRole('button', { name: 'Save anyway' }).focus();
    await page.keyboard.press('Enter');
    await page.locator('.saved').waitFor();
    assert.equal(await page.locator('#text mark.coded').textContent(), 'A café');
  },

  // 6: saved, and Undo, right under the line
  async saved(w, shot) {
    const page = await w.open(await w.context());
    await newTranscript(page);
    await page.locator('#text').scrollIntoViewIfNeeded();
    await correct(page, 1, 'The big library is where I study most evenings now.');
    const note = page.locator('#text .line').nth(1).locator('.saved');
    await note.getByText('Line saved.').waitFor();
    await note.getByText('Undo is available until you leave this transcript.').waitFor();
    assert.ok(await note.evaluate(e => e === document.activeElement), 'focus is on the message, not on Undo');
    await page.locator('#coding-msg').getByText('Line saved.').waitFor();
    const p = await page.locator('#text p').nth(1).boundingBox(), n = await note.boundingBox();
    assert.ok(n.y >= p.y + p.height - 2 && n.y - (p.y + p.height) < 40 && n.y + n.height <= 850, 'directly under the line, on screen');
    await shot(page, 'saved-1280');
    await page.setViewportSize({ width: 360, height: 740 });
    await note.scrollIntoViewIfNeeded();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await shot(page, 'saved-360');
    await page.setViewportSize({ width: 1280, height: 850 });
    await note.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.locator('#coding-msg').getByText('Undone. The line is back as it was.').waitFor();
    assert.equal(await lineText(page, 1), LINES[1]);
    assert.equal(await page.locator('.saved').count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Play from 0:07');
  },

  // 5: a click plays only when asked for, and never when the person is selecting or opening coded text
  async click(w) {
    const page = await w.open(await w.context());
    await newTranscript(page, ['library is']);
    const hear = page.getByLabel('Click a word to hear it');
    const paused = () => page.locator('#audio-player').evaluate(p => p.paused);
    const time = () => page.locator('#audio-player').evaluate(p => p.currentTime);
    await page.waitForFunction(() => document.getElementById('audio-player').readyState >= 1);
    assert.equal(await hear.isChecked(), false, 'off to begin with');
    await page.locator('#text').scrollIntoViewIfNeeded();
    let at = await word(page, 0, 'thank');
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(dblWait);
    assert.equal(await time(), 0);
    await hear.check();
    for (const clicks of [2, 3]) {
      await page.waitForTimeout(dblWait);
      at = await word(page, 0, 'morning');
      await page.mouse.click(at.x, at.y, { clickCount: clicks, delay: 60 });
      await page.waitForTimeout(dblWait);
      assert.equal(await time(), 0, clicks + ' clicks do not play');
    }
    await page.evaluate(() => getSelection().removeAllRanges());
    at = await word(page, 1, 'library');
    await page.mouse.click(at.x, at.y);
    await page.locator('#passage-panel').waitFor();
    await page.waitForTimeout(dblWait);
    assert.equal(await time(), 0, 'coded text opens its codes and does not play');
    await page.locator('#passage-close').click();
    at = await word(page, 0, 'thank');
    await page.mouse.click(at.x, at.y);
    await page.waitForFunction(() => !document.getElementById('audio-player').paused);
    assert.ok(await time() >= 2.5);
    assert.equal(await paused(), false);
  },

  // 3: an unsaved memo stays with its words when another tab corrects the line
  async memo(w, shot) {
    const ctx = await w.context();
    const page = await w.open(ctx);
    await newTranscript(page, ['I study']);
    const other = await w.open(ctx, page.url());
    await other.locator('#text .line').nth(2).waitFor();
    const box = () => page.getByRole('textbox', { name: 'Memo on this passage' });
    await page.locator('#text mark.coded').focus();
    await page.keyboard.press('Enter');
    await page.locator('#passage-memos summary').click();
    await box().fill('Typed, not saved.');
    await correct(other, 1, 'Well, the big library is where I study most evenings now.');
    await page.locator('#status').getByText('was changed in another marginQDA tab').waitFor();
    await box().waitFor();
    assert.equal(await box().inputValue(), 'Typed, not saved.');
    assert.equal(await page.locator('#passage-quote').textContent(), '“I study”');
    await page.locator('#status').getByText('still here').waitFor();
    // closed, and changed while this tab is on another screen
    await page.locator('#passage-close').click();
    await page.locator('#back-project').click();
    await page.locator('#project-h').waitFor();
    await correct(other, 1, 'Now the big library is surely where I study most evenings now.');
    await other.locator('.saved').waitFor();
    await page.getByRole('button', { name: 'Read talk.wav (transcript)' }).click();
    await page.locator('#text mark.coded').focus();
    await page.keyboard.press('Enter');
    assert.equal(await box().inputValue(), 'Typed, not saved.');
    // its words are taken away altogether (the code is removed first): the memo is kept on the line
    await other.locator('#text mark.coded').focus();
    await other.keyboard.press('Enter');
    await other.getByRole('button', { name: /^Remove code/ }).click();
    await other.locator('#text mark.coded').waitFor({ state: 'detached' });
    await correct(other, 1, 'Gone entirely.');
    await page.locator('#status').getByText('on the whole line').waitFor();
    await box().waitFor();
    assert.equal(await box().inputValue(), 'Typed, not saved.');
    assert.equal(await page.locator('#passage-quote').textContent(), '“Gone entirely.”');
    await page.getByRole('button', { name: 'Save memo on this passage' }).click();
    await page.locator('#coding-msg').getByText('Memo on the passage saved.').waitFor();
  },

  // 4: no room when the transcript is ready: nothing is lost, and it can be saved again
  async quota(w, shot) {
    const page = await w.open(await w.context());
    await page.evaluate(() => {
      const open = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (names, mode) {
        if (window.__full && mode === 'readwrite' && this.name === 'margin-qda' && [].concat(names).includes('files')) throw new DOMException('full', 'QuotaExceededError');
        return open.apply(this, arguments);
      };
    });
    await newRecording(page, 'Full');
    await page.getByRole('button', { name: 'Play and code talk.wav' }).click();
    await page.locator('#tx-start').click();
    await page.locator('#tx-m-tiny').check();
    await page.evaluate(() => { window.__full = true; });
    await page.locator('#tx-go').click();
    await page.locator('#job-text').getByText('There is no room left').waitFor();
    assert.equal(await warns(page), true, 'leaving would lose the finished transcript');
    await page.getByRole('button', { name: 'Throw this transcript away' }).waitFor();
    await shot(page, 'not-saved-1280');
    await page.locator('#tx-start').click();
    await page.locator('#tx-go').click();
    await page.locator('#tx-err').getByText('has not been saved yet').waitFor();
    await page.locator('#tx-cancel').click();
    await page.getByRole('button', { name: 'Try saving again' }).click();
    await page.locator('#job-text').getByText('There is no room left').waitFor();
    await page.evaluate(() => { window.__full = false; });
    await page.getByRole('button', { name: 'Try saving again' }).click();
    await page.locator('#job-text').getByText('is ready').waitFor();
    assert.equal(await page.evaluate(() => window.__fake.workers), 1, 'the recording was not written out again');
    assert.equal(await warns(page), false);
    await page.locator('#tx-open').waitFor();
  },

  // a finished transcript that could not be saved is never thrown away without being asked about
  async held(w, shot) {
    const fullDisk = () => {
      const open = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (names, mode) {
        if (window.__full && mode === 'readwrite' && this.name === 'margin-qda' && [].concat(names).join() === 'files,projects') throw new DOMException('full', 'QuotaExceededError');
        return open.apply(this, arguments);
      };
    };
    const notSaved = 'The transcript of "talk.wav" is written out but not saved yet';
    async function held(ctx) {
      const page = await w.open(ctx);
      await page.evaluate(fullDisk);
      await newRecording(page, 'Full');
      await page.getByRole('button', { name: 'Play and code talk.wav' }).click();
      await page.locator('#tx-start').click();
      await page.locator('#tx-m-tiny').check();
      await page.evaluate(() => { window.__full = true; });
      await page.locator('#tx-go').click();
      await page.locator('#job-text').getByText(notSaved).waitFor();
      return page;
    }
    const bar = page => page.locator('#job');

    // this tab: every way of removing the recording names the transcript first
    let page = await held(await w.context());
    await page.locator('#job-text').getByText('Keep this recording').waitFor();
    const warned = 'The transcript of "talk.wav" is not saved yet';
    await page.locator('#back-project').click();
    await page.getByRole('button', { name: 'Remove talk.wav' }).click();
    await page.getByRole('group', { name: 'Confirm removing talk.wav' }).getByText(warned).waitFor();
    await shot(page, 'held-remove-1280');
    await page.locator('#remove-no').click();
    await page.locator('#back-home').click();
    await page.getByRole('button', { name: 'Delete project Full' }).click();
    await page.getByRole('group', { name: 'Delete "Full"?' }).getByText(warned).waitFor();
    await page.locator('#delete-project-no').click();
    await page.locator('#remove-all').click();
    await page.locator('#remove-all-confirm').getByText(warned).waitFor();
    await page.locator('#remove-all-no').click();
    // "Throw this transcript away" asks
    await bar(page).getByRole('button', { name: 'Throw this transcript away' }).click();
    await page.locator('#job-text').getByText('Throw away the transcript of "talk.wav"?').waitFor();
    assert.ok(await bar(page).getByRole('button', { name: 'No, keep it' }).evaluate(e => e === document.activeElement));
    await page.keyboard.press('Enter');
    await page.locator('#job-text').getByText(notSaved).waitFor();
    await bar(page).getByRole('button', { name: 'Throw this transcript away' }).click();
    await bar(page).getByRole('button', { name: 'Yes, throw it away' }).click();
    await bar(page).waitFor({ state: 'hidden' });
    assert.equal(await warns(page), false);

    // another tab removes the recording: the transcript is kept, and can be saved without it
    let ctx = await w.context();
    page = await held(ctx);
    let other = await w.open(ctx);
    await other.getByRole('button', { name: 'Open project Full' }).click();
    await other.getByRole('button', { name: 'Remove talk.wav' }).click();
    await other.locator('#remove-yes').click();
    await page.locator('#job-text').getByText('The recording "talk.wav" was removed').waitFor();
    assert.equal(await warns(page), true);
    await page.evaluate(() => { window.__full = false; });
    await bar(page).getByRole('button', { name: 'Save without the recording' }).click();
    await page.locator('#job-text').getByText('is ready').waitFor();
    await page.locator('#job-open').click();
    await page.locator('#tx-missing').getByText('The recording for this transcript is not in this project').waitFor();
    assert.ok((await page.locator('#text').textContent()).includes('library'));

    // another tab deletes the project: the words stay on screen to copy
    ctx = await w.context();
    page = await held(ctx);
    other = await w.open(ctx);
    await other.getByRole('button', { name: 'Delete project Full' }).click();
    await other.locator('#delete-project-yes').click();
    await page.locator('#job-text').getByText('The project was deleted').waitFor();
    const words = page.getByRole('textbox', { name: 'The words of the transcript' });
    assert.ok((await words.inputValue()).includes('library'));
    assert.equal(await warns(page), true);
    await shot(page, 'held-copy-1280');
    await page.setViewportSize({ width: 360, height: 740 });
    await shot(page, 'held-copy-360');
    await page.waitForTimeout(500);
    await shot(page, 'held-copy-360');
    await bar(page).getByRole('button', { name: 'Throw this transcript away' }).click();
    await bar(page).getByRole('button', { name: 'Yes, throw it away' }).click();
    assert.equal(await page.locator('#job-words').inputValue(), '');
  },

  // 7: removing everything in the middle of a download leaves no database behind, in this tab or from another
  async wipe(w) {
    for (const from of ['this tab', 'another tab']) {
      const ctx = await w.context();
      const page = await w.open(ctx);
      await newRecording(page, 'Wipe');
      await page.getByRole('button', { name: 'Play and code talk.wav' }).click();
      await page.locator('#tx-start').click();
      await page.locator('#tx-m-tiny').check();
      w.net.holdOnnx = true;
      await page.locator('#tx-go').click();
      while (!w.net.held.length) await page.waitForTimeout(30);
      assert.ok((await databases(page)).includes('margin-qda-models'), 'part of the model is stored');
      let wiper = page;
      if (from === 'this tab') {
        await page.locator('#back-project').click();
        await page.locator('#back-home').click();
      } else wiper = await w.open(ctx);
      await wiper.locator('#remove-all').click();
      await wiper.locator('#remove-all-yes').click();
      await wiper.locator('#list-msg').getByText('All marginQDA data kept here was removed.').waitFor();
      w.net.holdOnnx = false;
      w.net.held.splice(0).forEach(r => r.abort().catch(() => {}));
      await wiper.waitForTimeout(600);
      assert.ok(!(await databases(wiper)).includes('margin-qda-models'), 'wiped from ' + from + ': no models database is left');
    }
  },

  // real test, 2026-12-22: click a sentence, then Down or Up picks that sentence, not the first one on the screen
  async clicked(w) {
    const page = await w.open(await w.context());
    await newTranscript(page);
    const press = async (line, w1, key) => {
      await page.locator('#text p').nth(line).scrollIntoViewIfNeeded();
      const at = await word(page, line, w1);
      await page.mouse.click(at.x, at.y);
      await page.keyboard.press(key);
      return page.locator('#pick-live').textContent();
    };
    assert.ok((await press(1, 'study', 'ArrowDown')).includes(LINES[1]), 'Down picks the clicked sentence');
    await page.keyboard.press('ArrowDown');
    assert.ok((await page.locator('#pick-live').textContent()).includes(LINES[2]), 'then the next one');
    assert.ok((await press(2, 'loud', 'ArrowUp')).includes(LINES[2]), 'Up picks the clicked sentence too');
    assert.ok((await press(1, 'library', 'Shift+ArrowDown')).includes(LINES[1]), 'and so does Shift with Down');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#tag-quote').textContent(), '\u201c' + LINES[1] + '\u201d', 'the clicked sentence is the one that gets the code');
    await page.keyboard.press('Escape');
    // scrolled away from the click: what is on the screen counts again
    await page.setViewportSize({ width: 1280, height: 200 });
    await page.locator('#text p').nth(0).scrollIntoViewIfNeeded();
    const first = await word(page, 0, 'morning');
    await page.mouse.click(first.x, first.y);
    await page.evaluate(() => window.scrollTo(0, document.querySelectorAll('#text .line')[2].getBoundingClientRect().top + scrollY - 5));
    await page.keyboard.press('ArrowDown');
    assert.ok(!(await page.locator('#pick-live').textContent()).includes(LINES[0]), 'a click that is off the screen is forgotten');
  },

  // small things
  async extras(w, shot) {
    const page = await w.open(await w.context({ width: 360, height: 740 }));
    await newTranscript(page);
    await page.locator('#text button.ltime').nth(2).focus();
    await page.keyboard.press('e');
    assert.equal(await page.locator('#line-box').inputValue(), LINES[2]);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.locator('#line-hint').getByText('press E').waitFor({ state: 'attached' });
    const at = await word(page, 0, 'thank');
    await page.locator('#text').scrollIntoViewIfNeeded();
    const t = await word(page, 0, 'thank');
    await page.mouse.click(t.x, t.y);
    const inline = page.getByRole('button', { name: 'Edit the line at 0:01' });
    await inline.waitFor();
    assert.equal(await page.locator('#text .ledit:visible').count(), 1, 'only on the picked line');
    assert.equal(await lineText(page, 0), LINES[0]);
    await shot(page, 'picked-line-360');
    await inline.click();
    assert.equal(await page.locator('#line-box').inputValue(), LINES[0]);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();

    await page.locator('#back-project').click();
    await page.getByRole('button', { name: 'Play and code talk.wav' }).click();
    await page.locator('#tx-again').click();
    const setup = page.locator('#tx-setup');
    await setup.getByText('This makes a second transcript. Your first one, with its corrections and codes, is kept.').waitFor();
    await setup.getByText('Not sure? Keep the recommended one.').waitFor();
    await setup.getByText('Fairly quick, with fewer mistakes than Tiny.').waitFor();
    await setup.getByText('Hugging Face will see your internet address, as any website does.').waitFor();
    assert.ok((await page.locator('#tx-m-tiny-about').textContent()).includes('Your 0:57 recording: less than a minute'));
    await page.locator('#tx-h').scrollIntoViewIfNeeded();
    await shot(page, 'setup-again-360');
    await page.locator('#tx-go').scrollIntoViewIfNeeded();
    await shot(page, 'setup-bottom-360');
    await page.setViewportSize({ width: 1280, height: 850 });
    await page.locator('#tx-h').scrollIntoViewIfNeeded();
    await shot(page, 'setup-again-1280');
    await page.locator('#tx-go').scrollIntoViewIfNeeded();
    await shot(page, 'setup-bottom-1280');
  }
};

module.exports = async function fixes(browser, url, label, origin, external, isLocal, only) {
  const shot = async (page, name) => { if (SHOTS && label === 'file://') await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  for (const name of only ? [only] : Object.keys(blocks)) {
    const w = world(browser, url, origin, external, isLocal);
    try { await blocks[name](w, shot); }
    catch (e) { e.message = 'fix "' + name + '": ' + e.message; throw e; }
    finally { await w.close(); }
  }
  console.log('  T11 review fixes: ' + (only || Object.keys(blocks).join(', ')), label);
};
