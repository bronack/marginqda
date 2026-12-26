// SPDX-License-Identifier: AGPL-3.0-only
// Run: npm run test:e2e   (needs Playwright: npm install, or NODE_PATH pointing at one; no network used)
const { chromium } = require('playwright');
const path = require('path');
const http = require('http'), fs = require('fs');
const root = path.join(__dirname, '..');
const assert = require('assert');
const ProjectFile = require('../project-file.js');
const t07 = require('./e2e-web.js');
const t11 = require('./e2e-transcribe.js');
const t11fixes = require('./e2e-fixes.js');
const t08 = require('./e2e-open.js');
const t12 = require('./e2e-ai.js');
const t13 = require('./e2e-suggest.js');
const t14 = require('./e2e-ask.js');
const t15 = require('./e2e-themes.js');
const t11b = require('./e2e-words.js');
const t27 = require('./e2e-search.js');
const t10b = require('./e2e-light.js');
const t17 = require('./e2e-keys.js');
const t16b = require('./e2e-share.js');
const t18 = require('./e2e-start.js');
const t19 = require('./e2e-layout.js');
const t25 = require('./e2e-delete.js');
const t26 = require('./e2e-merge.js');
const fx = (n) => path.join(root, 'test', 'fixtures', n);
const UTF8_WORDS = 57;  // words in interview-utf8.txt, counted with wc -w
const WORD_WORDS = 20;  // words in interview-word.txt, counted with wc -w


// Only the page's own origin (or file:// and in-page data) counts as local.
function isLocal(u, origin) {
  return u.startsWith('file://') || u.startsWith('data:') || u.startsWith('blob:') || u === 'about:blank' ||
    !!(origin && (u === origin || u.startsWith(origin + '/')));
}
assert.equal(isLocal('http://127.0.0.1:5000/app.js', 'http://127.0.0.1:5000'), true);
assert.equal(isLocal('http://127.0.0.1.example.com/', 'http://127.0.0.1:5000'), false);
assert.equal(isLocal('http://127.0.0.1:50001/', 'http://127.0.0.1:5000'), false);

const px = (page, sel) => page.locator(sel).evaluate(e => parseFloat(getComputedStyle(e).fontSize));
const focused = (page, sel) => page.locator(sel).evaluate(e => e === document.activeElement);
// Focus moves to a heading once the screen has finished loading, a moment after the heading text shows.
// Wait for that real condition (up to 5 s), then check it. It still fails if focus never arrives.
const focusArrives = async (page, sel) => {
  await page.waitForFunction((s) => document.querySelector(s) === document.activeElement, sel, { timeout: 5000 }).catch(() => {});
  return focused(page, sel);
};

async function t02(page, url, label, ctx) {
  const isFile = url.startsWith('file:');
  // plain words near the top
  await page.getByText('Organize and code your interview transcripts and recordings.').waitFor();
  await page.getByText('Your work is kept only in this browser.').waitFor();
  assert.equal(await page.locator('#file-note').isVisible(), isFile, 'file:// note only on file://');

  // open a project by keyboard
  await page.getByRole('button', { name: 'Open project Class study' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Class study' }).waitFor();
  assert.ok(await focusArrives(page, '#project-h'), 'focus moves to project heading');
  await page.getByText('Project "Class study" opened.').waitFor();
  assert.equal(await page.title(), 'Project \u2013 marginQDA');
  assert.ok(!/Class study/.test(await page.title()), 'title never holds a project name');
  assert.ok(page.url().includes('#project='));
  await page.getByRole('button', { name: 'Back to all projects' }).waitFor();
  await page.getByText('This project has no transcripts yet').waitFor();

  // the picker is labeled and accepts text files, several at once
  const picker = page.getByLabel('Add a transcript (.txt, .docx or PDF)');
  assert.equal(await picker.getAttribute('type'), 'file');
  assert.equal(await picker.getAttribute('multiple'), '');
  assert.ok((await picker.getAttribute('accept')).includes('.txt'));

  // add a UTF-8 transcript (CRLF, curly quote, e-acute)
  await picker.setInputFiles(fx('interview-utf8.txt'));
  await page.locator('#files li .name', { hasText: 'interview-utf8.txt' }).waitFor();
  await page.getByText('Added "interview-utf8.txt" (' + UTF8_WORDS + ' words).').waitFor();
  const row = page.locator('#files li', { hasText: 'interview-utf8.txt' });
  await row.getByText(UTF8_WORDS + ' words, added').waitFor();
  assert.equal(await row.getByRole('button', { name: 'Read interview-utf8.txt' }).count(), 1);
  assert.equal(await row.getByRole('button', { name: 'Remove interview-utf8.txt' }).count(), 1);

  // reload: still in the project, still listed
  await page.reload();
  await page.getByRole('heading', { name: 'Class study' }).waitFor();
  await page.locator('#files li .name', { hasText: 'interview-utf8.txt' }).waitFor();

  // read it by keyboard, in large type
  await page.getByRole('button', { name: 'Read interview-utf8.txt' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'interview-utf8.txt' }).waitFor();
  assert.ok(await focusArrives(page, '#reader-h'), 'focus moves to reading heading');
  assert.equal(await page.title(), 'Reading a transcript \u2013 marginQDA');
  assert.ok(!/interview|Class study/.test(await page.title()), 'title never holds a file name');
  // the skip link moves focus to the main area and leaves the screen alone
  const hashBefore = await page.evaluate(() => location.hash);
  await page.locator('.skip').focus();
  await page.keyboard.press('Enter');
  assert.ok(await focused(page, '#main'), 'skip link focuses main');
  assert.equal(await page.evaluate(() => location.hash), hashBefore, 'skip link leaves the address alone');
  assert.equal(await page.locator('#reader').isVisible(), true, 'still in the reading view');
  assert.equal(await page.locator('#reader-h').textContent(), 'interview-utf8.txt');
  // an address the app does not know changes nothing
  await page.evaluate(() => { location.hash = '#something-else'; });
  await page.waitForTimeout(150);
  assert.equal(await page.locator('#reader').isVisible(), true, 'unknown hash ignored');
  await page.goBack();   // drop the stray address from history
  await page.getByRole('heading', { name: 'interview-utf8.txt' }).waitFor();
  assert.equal(await page.evaluate(() => location.hash), hashBefore);
  await page.getByRole('button', { name: 'Back to project' }).waitFor();
  await page.locator('#text p').first().waitFor();
  assert.equal(await page.locator('#text p').count(), 4, 'four paragraphs');
  const txt = await page.locator('#text').innerText();
  assert.ok(txt.includes('At home it’s loud,\nand I can’t think. The staff know me by name now.'), 'single line breaks kept');
  assert.ok(txt.includes('A café would be nice too.'));
  assert.ok(!txt.includes('\r'));
  assert.ok(await px(page, '#text') >= 24, 'large type: ' + await px(page, '#text'));
  const lh = await page.locator('#text p').first().evaluate(e => parseFloat(getComputedStyle(e).lineHeight) / parseFloat(getComputedStyle(e).fontSize));
  assert.ok(lh >= 1.6, 'line height ' + lh);
  const colors = await page.locator('#text').evaluate(e => getComputedStyle(e).color + '|' + getComputedStyle(e).backgroundColor);
  assert.ok(colors === 'rgb(17, 17, 17)|rgb(255, 255, 255)' || colors === 'rgb(255, 255, 255)|rgb(0, 0, 0)', 'strong contrast ' + colors);
  const width = await page.locator('#text').evaluate(e => e.getBoundingClientRect().width / (parseFloat(getComputedStyle(e).fontSize) * 0.55));
  assert.ok(width < 80, 'line length about 65-70 characters, got room for ' + Math.round(width));

  // text size buttons, remembered
  const before = await px(page, '#text');
  await page.getByRole('button', { name: 'Larger text' }).click();
  assert.ok(await px(page, '#text') > before);
  await page.reload();
  await page.locator('#text p').first().waitFor();
  assert.ok(await px(page, '#text') > before, 'size remembered after reload (still reading after reload)');
  await page.getByRole('heading', { name: 'interview-utf8.txt' }).waitFor();
  await page.getByRole('button', { name: 'Smaller text' }).click();
  assert.equal(await px(page, '#text'), before);
  for (let i = 0; i < 12; i++) await page.getByRole('button', { name: 'Smaller text' }).click();
  await page.getByText('This is already the smallest text.').waitFor();
  assert.ok(await px(page, '#text') >= 16, 'range stays readable');
  for (let i = 0; i < 14; i++) await page.getByRole('button', { name: 'Larger text' }).click();
  await page.getByText('This is already the largest text.').waitFor();
  for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Smaller text' }).click();
  assert.equal(await px(page, '#text'), before, 'back to default size');

  // back buttons and the browser's Back
  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.getByRole('heading', { name: 'Class study' }).waitFor();
  assert.ok(await focusArrives(page, '#project-h'));
  await page.goBack();
  await page.getByRole('heading', { name: 'interview-utf8.txt' }).waitFor();
  await page.goBack();
  await page.getByRole('heading', { name: 'Class study' }).waitFor();
  await page.getByRole('button', { name: 'Back to all projects' }).click();
  await page.getByRole('heading', { name: 'Your projects' }).waitFor();
  assert.ok(await focusArrives(page, '#list-h'));
  assert.equal(await page.title(), 'Your projects \u2013 marginQDA');
  await page.getByRole('button', { name: 'Open project Class study' }).click();
  await page.getByRole('heading', { name: 'Class study' }).waitFor();

  // two files at once: a Word-style windows-1252 file and the same name again
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles([fx('interview-word.txt'), fx('interview-utf8.txt')]);
  await page.locator('#files li .name', { hasText: 'interview-word.txt' }).waitFor();
  await page.locator('#files li .name', { hasText: 'interview-utf8 (2).txt' }).waitFor();
  await page.getByText('Added 2 transcripts.').waitFor();
  await page.getByText('"interview-utf8.txt" was already in this project, so this one was added as "interview-utf8 (2).txt".').first().waitFor();
  await page.getByRole('button', { name: 'Read interview-word.txt' }).click();
  await page.locator('#text p').first().waitFor();
  const wtxt = await page.locator('#text').innerText();
  assert.ok(wtxt.includes('It was “fine”, but the résumé workshop was the best part.'), 'windows-1252 decoded: ' + JSON.stringify(wtxt) + await page.locator('#reader').evaluate(e => e.hidden + e.innerHTML.slice(0, 600)));
  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.getByRole('heading', { name: 'Class study' }).waitFor();
  await page.locator('#files li', { hasText: 'interview-word.txt' }).getByText(WORD_WORDS + ' words, added').waitFor();

  // refusals: kind message next to the picker, nothing added
  const names = async () => page.locator('#files li .name').allTextContents();
  const count0 = (await names()).length;
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles(fx('empty.txt'));
  assert.equal(await page.getByLabel('Add a transcript (.txt, .docx or PDF)').getAttribute('aria-invalid'), 'true');
  assert.ok((await page.getByLabel('Add a transcript (.txt, .docx or PDF)').getAttribute('aria-describedby')).includes('file-msgs'));
  assert.ok(await focused(page, '#file-in'));
  await page.locator('#file-msgs').getByText('is empty, so there is nothing to add').waitFor();
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles(fx('fake.txt'));
  await page.locator('#file-msgs').getByText('does not look like plain text').waitFor();
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles({ name: 'huge.txt', mimeType: 'text/plain', buffer: Buffer.alloc(20 * 1024 * 1024 + 1, 97) });
  await page.locator('#file-msgs').getByText('larger than 20 MB').waitFor();
  assert.equal((await names()).length, count0, 'refused files are not added');
  // several refused files: the how-to steps appear once
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles([{ name: 'fake.txt', mimeType: 'text/plain', buffer: Buffer.from([0x89, 0x50, 0, 0x0D]) }, { name: 'a.rtf', mimeType: 'text/rtf', buffer: Buffer.from('x') }]);
  await page.locator('#file-msgs').getByText('How to make a .txt file').waitFor();
  assert.equal(await page.locator('#file-msgs .err').count(), 2);
  assert.equal((await page.locator('#file-msgs').innerText()).split('Save As').length - 1, 1, 'how-to said once');
  // a good file clears the old problems
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles({ name: 'html.txt', mimeType: 'text/plain', buffer: Buffer.from('<img src=x onerror="window.__pwned=1"> <b>not bold</b> & <script>window.__pwned=2</script>\n') });
  await page.locator('#files li .name', { hasText: 'html.txt' }).waitFor();
  assert.equal(await page.locator('#file-msgs .err').count(), 0);
  assert.equal(await page.getByLabel('Add a transcript (.txt, .docx or PDF)').getAttribute('aria-invalid'), null);
  await page.getByRole('button', { name: 'Read html.txt' }).click();
  await page.locator('#text p').first().waitFor();
  assert.ok((await page.locator('#text').innerText()).includes('<b>not bold</b>'), 'tags shown as plain text');
  assert.equal(await page.locator('#text b, #text img, #text script').count(), 0);
  assert.equal(await page.evaluate(() => window.__pwned), undefined);
  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.getByRole('heading', { name: 'Class study' }).waitFor();

  // remove with confirmation, then undo
  await page.getByRole('button', { name: 'Remove html.txt' }).focus();
  await page.keyboard.press('Enter');
  await page.getByText('Remove "html.txt" from this project?').waitFor();
  assert.ok(await focused(page, '#remove-no'), 'focus lands on the safe choice');
  await page.keyboard.press('Enter');   // No, keep it
  await page.getByRole('button', { name: 'Remove html.txt' }).waitFor();
  assert.equal(await page.locator('#files li .name', { hasText: 'html.txt' }).count(), 1);
  await page.getByRole('button', { name: 'Remove html.txt' }).click();
  await page.getByRole('button', { name: 'Yes, remove it' }).click();
  await page.locator('#files li .name', { hasText: 'html.txt' }).waitFor({ state: 'detached' });
  await page.getByText('Removed "html.txt".').waitFor();
  assert.ok(await focused(page, '#undo-btn'), 'focus lands on Undo');
  await page.reload();                  // removal was saved
  await page.getByRole('heading', { name: 'Class study' }).waitFor();
  assert.equal(await page.locator('#files li .name', { hasText: 'html.txt' }).count(), 0);
  assert.equal(await page.locator('#undo').isVisible(), false, 'undo ends with the next action');
  // remove again and undo
  await page.getByRole('button', { name: 'Remove interview-word.txt' }).click();
  await page.getByRole('button', { name: 'Yes, remove it' }).click();
  await page.locator('#files li .name', { hasText: 'interview-word.txt' }).waitFor({ state: 'detached' });
  await page.keyboard.press('Enter');   // Undo has focus
  await page.locator('#files li .name', { hasText: 'interview-word.txt' }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Read interview-word.txt', 'focus returns to the restored transcript');
  assert.equal(await page.locator('#undo').isVisible(), false);
  await page.reload();
  await page.locator('#files li .name', { hasText: 'interview-word.txt' }).waitFor();
  // the next action ends Undo
  await page.getByRole('button', { name: 'Remove interview-word.txt' }).click();
  await page.getByRole('button', { name: 'Yes, remove it' }).click();
  await page.locator('#undo').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Remove interview-utf8 (2).txt' }).click();
  assert.equal(await page.locator('#undo').isVisible(), false);
  await page.getByRole('button', { name: 'No, keep it' }).click();
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles(fx('interview-word.txt'));   // goes back in as a fresh copy
  await page.locator('#files li .name', { hasText: 'interview-word.txt' }).waitFor();

  // a long transcript (50,000 words) is added and read without freezing the page
  const para = Array.from({ length: 20 }, (_, i) => 'word' + i).join(' ');
  const big = Array.from({ length: 2500 }, (_, i) => 'Speaker ' + i + ': ' + para).join('\n\n');
  const bigWords = 2500 * 21 + 2500;
  const t0 = Date.now();
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles({ name: 'long.txt', mimeType: 'text/plain', buffer: Buffer.from(big) });
  await page.locator('#files li', { hasText: 'long.txt' }).getByText(bigWords.toLocaleString('en-US') + ' words').waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: 'Read long.txt' }).click();
  await page.locator('#text p').first().waitFor();
  const t1 = Date.now();
  // the page answers a click while the rest is still being drawn
  await page.getByRole('button', { name: 'Larger text' }).click({ timeout: 5000 });
  await page.waitForFunction(() => document.querySelectorAll('#text p').length === 2500 && !document.getElementById('text').hasAttribute('aria-busy'), null, { timeout: 30000 });
  console.log('  50,000-word transcript: added in ' + (t1 - t0) + ' ms, fully drawn in ' + (Date.now() - t0) + ' ms');
  await page.getByRole('button', { name: 'Smaller text' }).click();
  // controls after the text: Back to top, then Close this transcript
  await page.getByRole('button', { name: 'Back to top' }).click();
  assert.ok(await focused(page, '#reader-h'), 'Back to top focuses the heading');
  assert.ok(await page.evaluate(() => window.scrollY) < 50, 'scrolled to the top');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  assert.ok(await page.getByRole('button', { name: 'Back to top' }).isVisible(), 'visible at the end of the text');
  await page.getByRole('button', { name: 'Close this transcript' }).click();
  await page.getByRole('heading', { name: 'Class study' }).waitFor();
  assert.equal(await page.title(), 'Project \u2013 marginQDA');

  // an older, slower screen must not draw over a newer one: hold the transcripts store
  // so the project screen's list is slow, leave for Home, then let go
  await page.getByRole('button', { name: 'Back to all projects' }).click();
  await page.getByRole('heading', { name: 'Your projects' }).waitFor();
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('margin-qda');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result; window.__db = db; window.__release = false;
      const st = db.transaction('files', 'readwrite').objectStore('files');
      (function spin() { if (!window.__release) st.get('none').onsuccess = spin; })();
      resolve();
    };
  }));
  await page.getByRole('button', { name: 'Open project Class study' }).click();
  await page.waitForFunction(() => !document.getElementById('project').hidden);
  await page.evaluate(() => { location.hash = ''; });
  await page.waitForFunction(() => !document.getElementById('home').hidden);
  await page.evaluate(() => { window.__release = true; });
  await page.waitForTimeout(600);
  assert.equal(await page.locator('#home').isVisible(), true, 'home stays on screen');
  assert.equal(await page.locator('#project').isVisible(), false);
  assert.ok(!/opened/.test(await page.getByRole('status').textContent()), 'no stale "opened" message');
  assert.equal(await page.title(), 'Your projects \u2013 marginQDA');
  await page.evaluate(() => window.__db.close());

  // a bad address does not break the page
  await page.evaluate(() => { location.hash = '#project=nope'; });
  await page.getByText('That project could not be found.').waitFor();
  await page.getByRole('heading', { name: 'Your projects' }).waitFor();
}

// ---------- T09: Word and PDF ----------
const DOCX_TEXT = [
  'Interview with Sam',
  'Interviewer: Thank you for meeting me.\nWhat brought you to the library?',
  'Sam: I needed a quiet place to read & think.',
  'Interviewer: Did you find one?',
  'Sam: Yes - the upstairs room was quiet.'
].join('\n\n');
const PDF_TEXT = [
  'Interviewer: What happens on Tuesdays?', 'Sam: I read beside the window.',
  'Interviewer: Is the room quiet?', 'Sam: Yes, even when it rains.',
  'Interviewer: Will you come back?', 'Sam: Yes, next Tuesday.'
].join('\n\n');

const WRAPPED_PDF_TEXT = [
  'Interview 7',
  'Interviewer: Can you tell me about your research methods?',
  'Participant: Interviews were our primary method for qualitative data collection. We also kept field notes during every visit.',
  'Field notes were typed the same evening and shared with the second coder.'
].join('\n\n');

async function t09(page, url, label) {
  await page.goto(url);
  await page.getByLabel('Project name').fill('Document study');
  await page.keyboard.press('Enter');
  await page.getByText('Project "Document study" created and saved.').waitFor();
  await page.getByRole('button', { name: 'Open project Document study' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Document study' }).waitFor();
  await page.getByText('Project "Document study" opened.').waitFor();

  const picker = page.getByLabel('Add a transcript (.txt, .docx or PDF)');
  const accept = await picker.getAttribute('accept');
  assert.ok(accept.includes('.txt') && accept.includes('.docx') && accept.includes('.pdf'));
  await page.getByText('They stay on this computer.').waitFor();

  // A real Word transcript: heading, paragraphs, an ampersand and a Shift+Enter line break.
  // Hold the reader briefly so the progress announcement can be checked before completion.
  await page.evaluate(() => {
    const original = window.MarginImport.prepare;
    window.MarginImport.prepare = (name, bytes) => {
      window.MarginImport.prepare = original;
      return new Promise(resolve => { window.__t09ReleaseRead = () => resolve(original(name, bytes)); });
    };
  });
  await picker.setInputFiles(fx('report.docx'));
  await page.locator('#file-busy').getByText('Reading "report.docx". Please wait.').waitFor();
  assert.equal(await picker.isDisabled(), true, 'other actions wait while a document is read');
  await page.evaluate(() => window.__t09ReleaseRead());
  await page.getByText('Added "report.docx" (38 words).').waitFor();
  assert.equal(await page.locator('#file-msgs .err').count(), 0);
  await page.getByRole('button', { name: 'Read report.docx' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'report.docx' }).waitFor();
  await page.waitForFunction(() => document.querySelectorAll('#text p').length === 5);
  assert.ok(await focusArrives(page, '#reader-h'));
  assert.equal(await page.locator('#text').innerText(), DOCX_TEXT);
  assert.ok(!/report|Document study/.test(await page.title()), 'document names stay out of the title');

  // A real two-page PDF: positioned pieces become lines and paragraphs in the right order.
  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.getByRole('heading', { name: 'Document study' }).waitFor();
  await picker.setInputFiles(fx('slides.pdf'));
  await page.getByText('Added "slides.pdf" (31 words).').waitFor();
  await page.getByRole('button', { name: 'Read slides.pdf' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'slides.pdf' }).waitFor();
  await page.waitForFunction(() => document.querySelectorAll('#text p').length === 6);
  assert.equal(await page.locator('#text').innerText(), PDF_TEXT);
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('#text p').length === 6);
  assert.equal(await page.locator('#text').innerText(), PDF_TEXT, 'PDF text persists after reload');
  const storedPdf = (await idbAll(page, 'files')).find(f => f.name === 'slides.pdf');
  assert.equal(storedPdf.bytes, fs.statSync(fx('slides.pdf')).size, 'PDF.js does not detach the saved file size');
  assert.equal(storedPdf.text, PDF_TEXT);

  // Wrapped PDF lines join into paragraphs; sentences are not split mid-line.
  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.getByRole('heading', { name: 'Document study' }).waitFor();
  await picker.setInputFiles(fx('wrapped.pdf'));
  await page.getByText(/Added "wrapped\.pdf" \(\d+ words\)\./).waitFor();
  await page.getByRole('button', { name: 'Read wrapped.pdf' }).click();
  await page.getByRole('heading', { name: 'wrapped.pdf' }).waitFor();
  await page.waitForFunction(() => document.querySelectorAll('#text p').length === 4);
  assert.equal(await page.locator('#text').innerText(), WRAPPED_PDF_TEXT);

  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.getByRole('heading', { name: 'Document study' }).waitFor();
  const beforeRefusals = await page.locator('#files li').count();

  // A scan without a text layer is not saved, and the message says what to do next.
  await picker.setInputFiles(fx('scanned.pdf'));
  await page.locator('#file-msgs').getByText('has no readable text').waitFor();
  await page.locator('#file-msgs').getByText('OCR (optical character recognition)').waitFor();
  assert.equal(await picker.getAttribute('aria-invalid'), 'true');
  assert.ok(await focused(page, '#file-in'));
  assert.equal(await page.locator('#files li').count(), beforeRefusals);

  // Kind, local errors for an old Word format and damaged documents.
  await picker.setInputFiles({ name: 'old.doc', mimeType: 'application/msword', buffer: Buffer.from('old') });
  await page.locator('#file-msgs').getByText('older Word .doc file').waitFor();
  await picker.setInputFiles({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\nbroken') });
  await page.locator('#file-msgs').getByText('not a readable PDF').waitFor();
  await picker.setInputFiles({ name: 'broken.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from([0x50, 0x4b, 3, 4, 1, 2]) });
  await page.locator('#file-msgs').getByText('not a readable Word .docx file').waitFor();
  assert.equal(await page.locator('#files li').count(), beforeRefusals);

  // Readable pages still come in; the blank page is explained without a false error.
  await picker.setInputFiles(fx('partial-scan.pdf'));
  await page.getByText(/Added "partial-scan\.pdf" \(\d+ words\)\./).waitFor();
  await page.locator('#file-msgs').getByText('1 page in "partial-scan.pdf" had no readable text.').waitFor();
  assert.equal(await picker.getAttribute('aria-invalid'), null);
  await page.getByRole('button', { name: 'Read partial-scan.pdf' }).click();
  await page.waitForFunction(() => document.querySelectorAll('#text p').length === 2);   // each speaker turn is its own paragraph
  assert.equal(await page.locator('#text').innerText(), 'Interviewer: Is this page readable?\n\nSam: Yes, every word is here.');
  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.getByRole('heading', { name: 'Document study' }).waitFor();

  // Cached libraries work again, two formats can be added together, and good files clear old errors.
  await picker.setInputFiles([fx('report.docx'), fx('slides.pdf')]);
  await page.locator('#files li .name', { hasText: 'report (2).docx' }).waitFor();
  await page.locator('#files li .name', { hasText: 'slides (2).pdf' }).waitFor();
  await page.getByText('Added 2 transcripts.').waitFor();
  assert.equal(await page.locator('#file-msgs .err').count(), 0);
  assert.equal(await picker.getAttribute('aria-invalid'), null);
  console.log('  Word and PDF import, errors, keyboard and persistence', label);
}

// A database made by the old version (v1: projects only) must come through the upgrade.
async function upgradeFromV1(browser, url, label, origin, external) {
  const ctx = await browser.newContext();
  ctx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  const seed = await ctx.newPage();
  const seedUrl = url.startsWith('file:') ? 'file://' + fx('seed.html') : origin + '/test/fixtures/seed.html';
  await seed.goto(seedUrl);
  await seed.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('margin-qda', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('projects', { keyPath: 'id' });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('projects', 'readwrite');
      tx.objectStore('projects').put({ id: 'pold1', name: 'Old project', created: '2026-12-01T00:00:00.000Z', modified: '2026-12-01T00:00:00.000Z' });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }));
  await seed.close();
  const page = await ctx.newPage();
  await page.goto(url);
  await page.locator('li .name', { hasText: 'Old project' }).waitFor();
  await page.getByRole('button', { name: 'Open project Old project' }).click();
  await page.getByRole('heading', { name: 'Old project' }).waitFor();
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles(fx('interview-utf8.txt'));
  await page.locator('#files li .name', { hasText: 'interview-utf8.txt' }).waitFor();
  await page.reload();
  await page.locator('#files li .name', { hasText: 'interview-utf8.txt' }).waitFor();
  await dbShape(page);
  await codeOnOldTranscript(page, 'interview-utf8.txt', 'Old project');
  await detailsOnOldData(page, 'Old project');
  await ctx.close();
  console.log('  upgrade from v1 keeps old projects', label);
}

// The database shape after the upgrade to version 6 (version 3's stores, passageMemos, aiLog and settings).
async function dbShape(page) {
  const info = await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('margin-qda');
    req.onsuccess = () => {
      const db = req.result, out = { v: db.version, stores: Array.from(db.objectStoreNames).sort(), idx: {} };
      Array.from(db.objectStoreNames).forEach(n => { out.idx[n] = Array.from(db.transaction(n).objectStore(n).indexNames).sort(); });
      db.close(); resolve(out);
    };
    req.onerror = () => reject(req.error);
  }));
  assert.deepEqual(info, { v: 6, stores: ['aiLog', 'codes', 'codings', 'files', 'passageMemos', 'projects', 'settings'],
    idx: { aiLog: ['projectId'], settings: [], codes: ['projectId'], codings: ['codeId', 'fileId', 'projectId'], files: ['projectId'], passageMemos: ['fileId', 'projectId'], projects: [] } });
}

// On a transcript that came through an upgrade: make a code, code a passage by keyboard, reload, still marked.
async function codeOnOldTranscript(page, fileName, projectName) {
  await page.getByRole('button', { name: 'Read ' + fileName }).click();
  await page.waitForFunction(() => !document.getElementById('text').hasAttribute('aria-busy') && document.querySelectorAll('#text p').length > 0);
  await page.getByLabel('New code name').fill('Carried over');
  await page.getByRole('button', { name: 'Add code' }).first().click();
  await page.locator('#code-list li .name', { hasText: 'Carried over' }).waitFor();
  await page.locator('#text').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.locator('#tag-form').waitFor({ state: 'visible' });
  await page.locator('#tag-form').getByLabel('Carried over', { exact: true }).check();
  await page.locator('#tag-form').getByRole('button', { name: 'Apply codes' }).click();
  await page.locator('#coding-msg').getByText('with Carried over.').waitFor();
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('#text mark').length >= 1);
  assert.deepEqual(await codeRows(page), ['Carried over=1 passage']);
  assert.ok((await page.locator('#text mark').first().textContent()).startsWith('Interviewer: Thanks for making time today.'));
  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.getByRole('heading', { name: projectName }).waitFor();
}

// A database made by version 2 (projects and transcripts, no codes) must come through the upgrade with everything in it.
async function upgradeFromV2(browser, url, label, origin, external) {
  const ctx = await browser.newContext();
  ctx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  const seed = await ctx.newPage();
  const seedUrl = url.startsWith('file:') ? 'file://' + fx('seed.html') : origin + '/test/fixtures/seed.html';
  await seed.goto(seedUrl);
  const text = fs.readFileSync(fx('interview-utf8.txt'), 'utf8').replace(/\r\n/g, '\n');
  await seed.evaluate((text) => new Promise((resolve, reject) => {
    const req = indexedDB.open('margin-qda', 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('projects', { keyPath: 'id' });
      db.createObjectStore('files', { keyPath: 'id' }).createIndex('projectId', 'projectId', { unique: false });
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(['projects', 'files'], 'readwrite');
      tx.objectStore('projects').put({ id: 'pv2', name: 'Version two project', created: '2026-12-02T00:00:00.000Z', modified: '2026-12-02T00:00:00.000Z' });
      tx.objectStore('files').put({ id: 'fv2', projectId: 'pv2', name: 'steve-interview.txt', text, words: 57, bytes: text.length, added: '2026-12-03T00:00:00.000Z' });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }), text);
  await seed.close();
  const page = await ctx.newPage();
  await page.goto(url);
  await page.locator('li .name', { hasText: 'Version two project' }).waitFor();
  await page.getByRole('button', { name: 'Open project Version two project' }).click();
  await page.locator('#files li .name', { hasText: 'steve-interview.txt' }).waitFor();
  await page.locator('#files li').getByText('57 words, added').waitFor();
  await page.getByRole('button', { name: 'Read steve-interview.txt' }).click();
  await page.waitForFunction(() => document.querySelectorAll('#text p').length >= 4 && !document.getElementById('text').hasAttribute('aria-busy'));
  assert.ok((await page.locator('#text').innerText()).includes('A caf\u00E9 would be nice too.'), 'the old transcript text is unchanged');
  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.getByRole('heading', { name: 'Version two project' }).waitFor();
  await dbShape(page);
  await codeOnOldTranscript(page, 'steve-interview.txt', 'Version two project');
  await detailsOnOldData(page, 'Version two project');
  // the old data is still all there
  assert.equal(await idbCount(page, 'projects'), 1);
  assert.equal(await idbCount(page, 'files'), 1);
  assert.equal(await idbCount(page, 'codings'), 1);
  await ctx.close();
  console.log('  upgrade from v2 keeps old projects and transcripts', label);
}


// ---------- T03: coding ----------

const CODING_TEXT = [
  'Interviewer: Thanks for making time today. How do you use the library?',
  'Maria: I go there most Tuesdays, mostly for the quiet. At home it is loud, and I cannot think. The staff know me by name now.',
  'Interviewer: What would make it better?',
  'Maria: Longer hours, honestly. A cafe would be nice too. The cost of parking is a worry.'
].join('\n\n');
const SECOND_TEXT = 'Ana: Parking downtown costs too much for students.\n';
const off = (str, text) => { const i = (text || CODING_TEXT).indexOf(str); assert.ok(i >= 0, 'test text has: ' + str); return [i, i + str.length]; };

// Select str the way a drag leaves it: a real browser selection over the drawn text, then mouseup.
async function selectInText(page, str, expectInReadout) {
  const [a, b] = off(str);
  await page.evaluate(([a, b]) => {
    const els = Array.from(document.querySelectorAll('#text [data-s]'));
    const at = (pos, isEnd) => els.find(e => { const s = Number(e.dataset.s), n = e.textContent.length; return isEnd ? (pos > s && pos <= s + n) : (pos >= s && pos < s + n); });
    const s = at(a, false), e = at(b, true);
    const r = document.createRange();
    r.setStart(s.firstChild, a - Number(s.dataset.s));
    r.setEnd(e.firstChild, b - Number(e.dataset.s));
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    document.getElementById('text').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  }, [a, b]);
  await page.locator('#pick-live').getByText((expectInReadout || str).slice(0, 25), { exact: false }).waitFor();
}

// A real mouse drag from the first letter of str to its last letter (it may wrap over lines).
async function dragOver(page, str, text) {
  const [a, b] = off(str, text);
  const pts = await page.evaluate(([a, b]) => {
    const els = Array.from(document.querySelectorAll('#text [data-s]'));
    const at = (pos) => els.find(e => { const s = Number(e.dataset.s); return pos >= s && pos < s + e.textContent.length; });
    const rect = (pos) => { const e = at(pos), r = document.createRange(); const k = pos - Number(e.dataset.s); r.setStart(e.firstChild, k); r.setEnd(e.firstChild, k + 1); e.scrollIntoView({ block: 'center' }); return r.getBoundingClientRect(); };
    rect(a); rect(b - 1);
    const f2 = rect(a), l2 = rect(b - 1);   // measure again after the scroll settled
    return { x1: f2.left + 1, y1: f2.top + f2.height / 2, x2: l2.right - 1, y2: l2.top + l2.height / 2, lines: Math.round((l2.top - f2.top) / f2.height) + 1 };
  }, [a, b]);
  await page.mouse.move(pts.x1, pts.y1);
  await page.mouse.down();
  await page.mouse.move((pts.x1 + pts.x2) / 2, pts.y2, { steps: 4 });
  await page.mouse.move(pts.x2, pts.y2, { steps: 4 });
  await page.mouse.up();
  await page.locator('#pick-live').getByText(str.slice(0, 25), { exact: false }).waitFor();
}

const live = (page) => page.locator('#pick-live').textContent();
const codeRows = async (page) => page.locator('#code-list li').evaluateAll(l => l.map(li => li.querySelector('.name').textContent + '=' + li.querySelector('.count').textContent));
const markTexts = async (page, sel) => (await page.locator('#text ' + sel).allTextContents()).map(t => t.trim());
const idbCount = (page, store) => page.evaluate((store) => new Promise((resolve, reject) => {
  const req = indexedDB.open('margin-qda');
  req.onerror = () => reject(req.error);
  req.onsuccess = () => { const db = req.result; const c = db.transaction(store).objectStore(store).count(); c.onsuccess = () => { db.close(); resolve(c.result); }; };
}), store);

async function makeCode(page, name) {
  await page.getByLabel('New code name').fill(name);
  await page.getByRole('button', { name: 'Add code' }).first().click();
  await page.locator('#code-list li .name', { hasText: new RegExp('^' + name + '$') }).waitFor();
}

async function applyInPanel(page, boxes, newName) {
  const panel = page.locator('#tag-form');
  await panel.waitFor({ state: 'visible' });
  assert.ok(await focused(page, '#tag-h'), 'focus moves into the tagging panel');
  for (const b of boxes) await panel.getByLabel(b, { exact: true }).check();
  if (newName) await panel.getByLabel('Or make a new code').fill(newName);
  await panel.getByRole('button', { name: 'Apply codes' }).click();
  await panel.waitFor({ state: 'hidden' });
}

async function t03(page, url, label, origin) {
  await page.goto(url);
  await page.getByRole('heading', { name: 'Your projects' }).waitFor();
  await page.getByLabel('Project name').fill('Coding study');
  await page.keyboard.press('Enter');
  await page.getByText('Project "Coding study" created and saved.').waitFor();
  await page.getByRole('button', { name: 'Open project Coding study' }).click();
  await page.getByRole('heading', { name: 'Coding study' }).waitFor();
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles({ name: 'coding.txt', mimeType: 'text/plain', buffer: Buffer.from(CODING_TEXT) });
  await page.locator('#files li .name', { hasText: 'coding.txt' }).waitFor();
  await page.getByRole('button', { name: 'Read coding.txt' }).click();
  await page.getByRole('heading', { name: 'coding.txt' }).waitFor();
  await page.waitForFunction(() => !document.getElementById('text').hasAttribute('aria-busy') && document.querySelectorAll('#text p').length === 4);
  assert.equal(await page.title(), 'Reading a transcript – marginQDA');

  // the reading view starts near the top: the first words are on screen without scrolling
  const topY = await page.locator('#text').evaluate(e => e.getBoundingClientRect().top);
  assert.ok(topY < 260, 'transcript starts high on the page, at ' + topY);

  // empty codebook says what to do
  await page.getByText('Your codebook is empty. Type a name above and choose Add code.').waitFor();
  assert.equal(await page.locator('#codebook-sum').textContent(), 'Codebook (0 codes)');
  // tagging with nothing picked is kind, and says it beside the controls
  await page.getByRole('button', { name: 'Code this passage' }).click();
  await page.locator('#coding-msg').getByText('Pick a passage first.').waitFor();
  assert.equal(await page.locator('#tag-form').isVisible(), false);
  assert.ok(await focused(page, '#text'), 'focus goes to the text so the person can pick');

  // make codes; kind errors beside the field
  await page.getByLabel('New code name').fill('   ');
  await page.getByRole('button', { name: 'Add code' }).first().click();
  await page.getByText('Problem: Please type a name for the code.').waitFor();
  assert.equal(await page.getByLabel('New code name').getAttribute('aria-invalid'), 'true');
  assert.ok((await page.getByLabel('New code name').getAttribute('aria-describedby')).includes('code-name-err'));
  assert.ok(await focused(page, '#code-name'));
  await makeCode(page, 'Quiet');
  assert.equal(await page.getByLabel('New code name').getAttribute('aria-invalid'), null, 'error clears after a good name');
  await page.getByLabel('New code name').fill('QUIET');
  await page.keyboard.press('Enter');   // keyboard only
  await page.getByText('You already have a code called "Quiet". Please pick a different name.').waitFor();
  assert.equal(await page.getByLabel('New code name').getAttribute('aria-invalid'), 'true');
  await makeCode(page, 'Cost');
  assert.deepEqual(await codeRows(page), ['Cost=0 passages', 'Quiet=0 passages']);
  assert.equal(await page.locator('#codebook-sum').textContent(), 'Codebook (2 codes)');

  // ----- way 1: the mouse. Three passages. -----
  // 1. a selection with a trailing space: it is trimmed
  await selectInText(page, 'mostly for the quiet. ');
  assert.ok((await live(page)).includes('“mostly for the quiet.”'), 'readout shows the trimmed passage: ' + await live(page));
  assert.ok(!/Pick a passage first/.test(await page.locator('#coding-msg').textContent()), 'the old "Pick a passage first" goes once a passage is picked');
  assert.ok(await page.locator('#mark-key').isVisible() && /wavy/.test(await page.locator('#mark-key').textContent()), 'a legend says what the underlines mean');
  await page.getByRole('button', { name: 'Code this passage' }).click();
  assert.equal((await page.locator('#tag-quote').textContent()), '“mostly for the quiet.”');
  // Escape cancels and focus goes back to the button
  await page.keyboard.press('Escape');
  await page.locator('#tag-form').waitFor({ state: 'hidden' });
  assert.ok(await focused(page, '#tag-btn'), 'focus returns to the Tag button');
  assert.equal(await page.locator('#text mark').count(), 0, 'cancel changes nothing');
  assert.equal(await idbCount(page, 'codings'), 0);
  // apply with nothing ticked: kind error, panel stays
  await page.getByRole('button', { name: 'Code this passage' }).click();
  await page.locator('#tag-form').getByRole('button', { name: 'Apply codes' }).click();
  await page.getByText('Please choose at least one code, or type a new code name.').waitFor();
  assert.equal(await page.locator('#tag-form').isVisible(), true);
  await page.locator('#tag-form').getByLabel('Quiet', { exact: true }).check();
  await page.locator('#tag-form').getByRole('button', { name: 'Apply codes' }).click();
  await page.locator('#tag-form').waitFor({ state: 'hidden' });
  await page.locator('#coding-msg').getByText('with Quiet.').waitFor();
  assert.ok(await focused(page, '#tag-btn'), 'focus returns after applying');
  assert.deepEqual(await markTexts(page, 'mark.coded'), ['mostly for the quiet.']);
  assert.equal(await page.locator('#coding-msg').getAttribute('role'), 'status');
  assert.ok(!/saved/i.test(await page.locator('#coding-msg').textContent()));
  // 2. a real drag
  await dragOver(page, 'The cost of parking is a worry.');
  await page.getByRole('button', { name: 'Code this passage' }).click();
  await applyInPanel(page, ['Cost']);
  await page.locator('#code-list li', { hasText: 'Cost' }).getByText('1 passage', { exact: true }).waitFor();
  // 3. a passage that crosses nothing special, and a brand new code made inside the panel with its own button
  await selectInText(page, 'The staff know me by name now.');
  await page.getByRole('button', { name: 'Code this passage' }).click();
  await page.locator('#tag-form').getByLabel('Or make a new code').fill('quiet');
  await page.locator('#tag-form').getByRole('button', { name: 'Add code' }).click();
  // in the tagging panel, a typed name that is already a code ticks that code (changed from a refusal, on request)
  await page.locator('#tag-form').getByText('You already have the code "Quiet", so it is selected.').waitFor();
  assert.equal(await page.locator('#tag-form').getByLabel('Quiet', { exact: true }).isChecked(), true);
  assert.equal(await page.getByLabel('Or make a new code').getAttribute('aria-invalid'), null);
  await page.locator('#tag-form').getByLabel('Quiet', { exact: true }).uncheck();
  await page.locator('#tag-form').getByLabel('Or make a new code').fill('Support');
  await page.keyboard.press('Enter');   // Enter in the new-code field adds the code, it does not apply
  await page.locator('#tag-form').getByText('Code "Support" added and selected.').waitFor();
  assert.equal(await page.locator('#tag-form').isVisible(), true);
  assert.equal(await page.locator('#tag-form').getByLabel('Support', { exact: true }).isChecked(), true);
  await page.locator('#tag-form').getByRole('button', { name: 'Apply codes' }).click();
  await page.locator('#tag-form').waitFor({ state: 'hidden' });
  assert.deepEqual(await codeRows(page), ['Cost=1 passage', 'Quiet=1 passage', 'Support=1 passage']);
  assert.equal(await idbCount(page, 'codings'), 3);

  // ----- way 2: the keyboard alone. Three more passages. -----
  const help = await page.locator('#pick-help').textContent();
  assert.ok(/Up and Down/.test(help) && /Shift/.test(help) && /Enter/.test(help), 'help line says how');
  assert.equal(await page.locator('#text').getAttribute('tabindex'), '0');
  assert.ok((await page.locator('#text').getAttribute('aria-describedby')).includes('pick-help'));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('#text').focus();
  // K1: the second sentence. Then up and down at the edges.
  await page.keyboard.press('ArrowDown');   // the last passage tagged was sentence 5, so this carries on at 6
  await page.locator('#pick-live').getByText('Sentence 6 of 9').waitFor();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowUp');
  await page.locator('#pick-live').getByText('Sentence 1 of 9').waitFor();
  await page.keyboard.press('ArrowUp');
  await page.locator('#pick-live').getByText('This is the first sentence.').waitFor();
  await page.keyboard.press('ArrowDown');
  await page.locator('#pick-live').getByText('Sentence 2 of 9, 6 words: “How do you use the library?”').waitFor();
  assert.deepEqual(await markTexts(page, '.picked'), ['How do you use the library?'], 'the picked passage is marked on the page');
  assert.equal(await page.locator('#pick-live').getAttribute('aria-live'), 'polite');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#tag-quote').textContent(), '“How do you use the library?”');
  await page.keyboard.press('Escape');
  await page.locator('#tag-form').waitFor({ state: 'hidden' });
  assert.ok(await focused(page, '#text'), 'focus returns to the text after Escape');
  assert.deepEqual(await markTexts(page, '.picked'), ['How do you use the library?'], 'the marker stays after cancel');
  await page.keyboard.press('Enter');
  await applyInPanel(page, ['Support']);
  assert.ok(await focused(page, '#text'));
  assert.equal(await page.locator('#text .picked').count(), 0, 'the marker goes after tagging');
  await page.locator('#pick-live').getByText('Nothing picked yet.').waitFor();
  // K2: sentences 4 and 5, using J (down) and Shift+Down. It overlaps the Support passage from the mouse.
  await page.keyboard.press('ArrowDown');   // carries on after the passage just tagged (sentence 2), not back at sentence 1
  await page.locator('#pick-live').getByText('Sentence 3 of 9').waitFor();
  await page.keyboard.press('j');
  await page.locator('#pick-live').getByText('Sentence 4 of 9').waitFor();
  await page.keyboard.press('Shift+ArrowDown');
  await page.locator('#pick-live').getByText('Sentences 4 to 5 of 9, 16 words').waitFor();
  assert.ok((await live(page)).includes('Already coded: Support.'), 'says what is already on it: ' + await live(page));
  await page.keyboard.press('Shift+ArrowUp');
  await page.locator('#pick-live').getByText('Sentence 4 of 9').waitFor();
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Enter');
  await applyInPanel(page, ['Quiet', 'Cost']);
  await page.locator('#coding-msg').getByText('with Cost and Quiet.').waitFor();   // codebook order
  // overlapping and nested passages are split into pieces; more codes means a stronger mark
  assert.deepEqual(await markTexts(page, 'mark.d3'), ['The staff know me by name now.']);
  assert.deepEqual(await markTexts(page, 'mark.d2'), ['At home it is loud, and I cannot think.']);
  // K3: sentence 8, one word longer, then one word shorter; the new code is typed and applied in one go
  await page.keyboard.press('ArrowDown');   // after the tagged sentences 4 and 5 comes 6
  await page.locator('#pick-live').getByText('Sentence 6 of 9').waitFor();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.locator('#pick-live').getByText('Sentence 8 of 9, 6 words: “A cafe would be nice too.”').waitFor();
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await page.locator('#pick-live').getByText('Passage, 7 words: “A cafe would be nice too. The”').waitFor();
  await page.keyboard.press('Alt+Shift+ArrowLeft');
  await page.locator('#pick-live').getByText('Passage, 6 words: “A cafe would be nice too.”').waitFor();
  await page.keyboard.press('Enter');
  await applyInPanel(page, [], 'Worry');
  await page.locator('#coding-msg').getByText('with Worry.').waitFor();
  await page.keyboard.press('Escape');   // nothing picked: harmless
  assert.deepEqual(await codeRows(page), ['Cost=2 passages', 'Quiet=2 passages', 'Support=2 passages', 'Worry=1 passage']);
  assert.equal(await page.locator('#codebook-sum').textContent(), 'Codebook (4 codes)');
  assert.equal(await idbCount(page, 'codings'), 7);

  // ----- T04: click a code to see every passage carrying it, then jump back to one -----
  for (const [name, count] of [['Cost', 2], ['Quiet', 2], ['Support', 2], ['Worry', 1]]) {
    await page.locator('#code-list li .name', { hasText: new RegExp('^' + name + '$') }).click();
    await page.locator('#code-passages-panel').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#code-passages-h').textContent(), 'Passages coded with "' + name + '"');
    assert.equal(await page.locator('#code-passages-list li').count(), count, name + ' passage count');
    assert.match(await page.locator('#code-passages-summary').textContent(), new RegExp('Showing ' + count + ' passage'));
    assert.ok(await focused(page, '#code-passages-h'), 'focus moves into the code passages panel');
    if (name === 'Cost') {
      const row = page.locator('#code-passages-list li', { hasText: 'The cost of parking is a worry.' });
      await row.getByRole('button', { name: /^Go to passage in coding\.txt: / }).click();
      await page.locator('#code-passages-panel').waitFor({ state: 'hidden' });
      await page.waitForFunction(() => document.activeElement.matches('mark.coded') && document.activeElement.textContent.includes('The cost of parking is a worry.'));
      await page.locator('#coding-msg').getByText('Moved to the passage coded with "Cost".').waitFor();
    } else {
      await page.locator('#code-passages-close').click();
      await page.locator('#code-passages-panel').waitFor({ state: 'hidden' });
    }
  }

  // the buttons do the same job as the keys (for screen readers that keep the arrow keys)
  await page.getByText('All keys, and buttons for picking').click();
  await page.getByRole('button', { name: 'Clear the passage' }).click();
  await page.locator('#pick-live').getByText('Passage cleared.').waitFor();
  await page.getByRole('button', { name: 'Move up a sentence' }).click();   // carries on from the last coded passage (sentence 8)
  await page.locator('#pick-live').getByText('Sentence 7 of 9').waitFor();
  await page.getByRole('button', { name: 'Extend down a sentence' }).click();
  await page.locator('#pick-live').getByText('Sentences 7 to 8 of 9').waitFor();
  await page.getByRole('button', { name: 'Longer by one word' }).click();
  await page.locator('#pick-live').getByText('Passage, 11 words').waitFor();
  await page.getByRole('button', { name: 'Shorter by one word' }).click();
  await page.getByRole('button', { name: 'Clear the passage' }).click();
  await page.locator('#pick-live').getByText('Passage cleared.').waitFor();
  assert.equal(await page.locator('#text .picked').count(), 0);

  // screen reader labels
  const marks = page.locator('#text mark.coded');
  assert.ok(await marks.count() >= 6, 'coded pieces on the page: ' + await marks.count());
  const dby = await marks.evaluateAll(ms => ms.map(m => m.getAttribute('aria-describedby').split(' ').map(id => document.getElementById(id) && document.getElementById(id).textContent).join(' ')));
  assert.ok(dby.every(t => /Coded with /.test(t)), 'every coded passage has a spoken description: ' + dby);
  assert.ok(dby.some(t => t === 'Coded with Quiet. Coded with Cost. Coded with Support.' || /Support/.test(t) && /Quiet/.test(t) && /Cost/.test(t)), 'the three-code piece names all three codes: ' + dby);
  assert.equal(await marks.first().getAttribute('tabindex'), '0');
  assert.equal(await page.getByRole('button', { name: 'Code this passage' }).count(), 1);
  assert.equal(await page.locator('#text').getAttribute('aria-label'), 'Transcript text');
  // each coded passage is also marked by style, not just color: underline
  const deco = await marks.first().evaluate(m => getComputedStyle(m).textDecorationLine);
  assert.ok(deco.includes('underline'), 'coded text is underlined: ' + deco);
  // hover shows the codes
  await page.locator('#text mark.d3').first().hover();
  await page.locator('#tip').getByText('Codes: ').waitFor();
  const tipText = await page.locator('#tip').textContent();
  assert.ok(/Cost/.test(tipText) && /Quiet/.test(tipText) && /Support/.test(tipText), 'hover shows all three codes: ' + tipText);
  await page.mouse.move(5, 5);
  await page.locator('#tip').waitFor({ state: 'hidden' });
  assert.equal(await page.title(), 'Reading a transcript – marginQDA');
  assert.ok(!/Coding study|coding\.txt/.test(await page.title()));
  assert.ok(!/Coding study|coding\.txt|Quiet|Cost/.test(page.url()), 'no names in the address');

  // reload: the marks and counts are still there
  await page.reload();
  await page.waitForFunction(() => !document.getElementById('text').hasAttribute('aria-busy') && document.querySelectorAll('#text mark').length > 0);
  assert.deepEqual(await codeRows(page), ['Cost=2 passages', 'Quiet=2 passages', 'Support=2 passages', 'Worry=1 passage']);
  assert.deepEqual(await markTexts(page, 'mark.d3'), ['The staff know me by name now.']);
  assert.deepEqual(await markTexts(page, 'mark.d1').then(a => a.filter(t => /quiet|cost|cafe|library/.test(t))), ['How do you use the library?', 'mostly for the quiet.', 'A cafe would be nice too.', 'The cost of parking is a worry.']);

  // ----- open a coded passage; remove one code; Undo stays near and stays until the next change -----
  await page.locator('#text mark.d1', { hasText: 'The cost of parking is a worry.' }).click();
  await page.locator('#passage-panel').waitFor({ state: 'visible' });
  assert.ok(await focused(page, '#passage-h'), 'focus moves into the passage panel');
  await page.locator('#passage-list li', { hasText: 'Cost' }).waitFor();
  const rm = page.getByRole('button', { name: 'Remove code Cost from this passage' });
  assert.equal(await rm.count(), 1);
  assert.equal((await rm.textContent()), 'Remove code Cost from this passage');
  await rm.click();
  await page.locator('#coding-msg').getByText('Removed "Cost" from the passage. You can choose Undo to put it back.').waitFor();
  assert.ok(await focused(page, '#coding-undo-btn'), 'focus lands on Undo');
  assert.equal(await page.locator('#passage-panel').isVisible(), false, 'panel closes when the passage has no codes left');
  assert.equal(await page.locator('#text mark', { hasText: 'The cost of parking is a worry.' }).count(), 0);
  assert.deepEqual(await codeRows(page), ['Cost=1 passage', 'Quiet=2 passages', 'Support=2 passages', 'Worry=1 passage']);
  assert.equal(await idbCount(page, 'codings'), 6);
  // reading and looking around do not end Undo
  await page.getByRole('button', { name: 'Larger text' }).click();
  await page.getByRole('button', { name: 'Smaller text' }).click();
  await page.locator('#text mark').first().hover();
  await page.getByText('Pick a passage', { exact: true }).first().waitFor();
  assert.equal(await page.locator('#coding-undo').isVisible(), true, 'Undo stays through reading');
  // the Undo bar is next to the coding tools: its box is inside the tools column
  const near = await page.evaluate(() => { const u = document.getElementById('coding-undo').getBoundingClientRect(), s = document.getElementById('side').getBoundingClientRect(); return u.top >= s.top - 1 && u.bottom <= s.bottom + 1; });
  assert.ok(near, 'Undo sits inside the coding tools');
  await page.getByRole('button', { name: /^Undo/ }).click();
  await page.locator('#text mark', { hasText: 'The cost of parking is a worry.' }).waitFor();
  assert.deepEqual(await codeRows(page), ['Cost=2 passages', 'Quiet=2 passages', 'Support=2 passages', 'Worry=1 passage']);
  assert.equal(await idbCount(page, 'codings'), 7);
  assert.equal(await page.locator('#coding-undo').isVisible(), false);
  assert.ok(await page.evaluate(() => document.activeElement.matches('mark.coded') && document.activeElement.textContent.includes('The cost of parking')), 'focus returns to the passage');
  // a passage with three codes: three remove buttons; keyboard only; Escape closes and focus goes back
  await page.locator('#text mark.d3').focus();
  await page.keyboard.press('Enter');
  await page.locator('#passage-panel').waitFor({ state: 'visible' });
  assert.equal(await page.getByRole('button', { name: /^Remove code / }).count(), 3);
  const quotes = await page.locator('#passage-quote, #passage-list blockquote').allTextContents();
  assert.equal(new Set(quotes).size, quotes.length, 'no passage text is shown twice: ' + quotes);
  await page.getByRole('button', { name: 'Remove code Support from this passage' }).click();
  await page.locator('#coding-msg').getByText('Removed "Support" from the passage.').waitFor();
  assert.equal(await page.getByRole('button', { name: /^Remove code / }).count(), 2, 'panel stays with the other two');
  assert.equal(await page.locator('#coding-undo').isVisible(), true);
  // another change replaces the Undo: remove Quiet too, and Undo now brings back only Quiet
  await page.getByRole('button', { name: 'Remove code Quiet from this passage' }).click();
  await page.locator('#coding-msg').getByText('Removed "Quiet" from the passage.').waitFor();
  assert.equal(await page.locator('#coding-undo-btn').getAttribute('aria-label'), 'Undo: Removed Quiet from the passage.');   // the box no longer repeats the message; the button still says what it undoes
  assert.equal(await page.locator('#coding-undo-text').textContent(), 'You can undo your last change.');
  await page.getByRole('button', { name: /^Undo/ }).click();
  await page.locator('#coding-msg').getByText('is back on the passage').waitFor();
  assert.deepEqual(await codeRows(page), ['Cost=2 passages', 'Quiet=2 passages', 'Support=1 passage', 'Worry=1 passage']);
  // close with Escape; focus goes back to a passage
  await page.locator('#passage-panel').getByRole('button', { name: 'Close' }).waitFor();
  await page.locator('#passage-h').focus();
  await page.keyboard.press('Escape');
  await page.locator('#passage-panel').waitFor({ state: 'hidden' });
  assert.ok(await page.evaluate(() => document.activeElement.matches('mark.coded')), 'focus returns to a coded passage');
  // put Support back with Tag again (the undo for a tag)
  await selectInText(page, 'The staff know me by name now.');
  await page.getByRole('button', { name: 'Code this passage' }).click();
  await applyInPanel(page, ['Support']);
  assert.equal(await page.locator('#coding-undo').isVisible(), true);
  await page.getByRole('button', { name: /^Undo/ }).click();
  await page.locator('#coding-msg').getByText('The codes are removed from the passage.').waitFor();
  assert.deepEqual(await codeRows(page), ['Cost=2 passages', 'Quiet=2 passages', 'Support=1 passage', 'Worry=1 passage']);
  assert.equal(await idbCount(page, 'codings'), 6);

  // ----- T04 across transcripts: a second transcript, the list spans both, a jump opens the other one -----
  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.getByRole('heading', { name: 'Coding study' }).waitFor();
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles({ name: 'second.txt', mimeType: 'text/plain', buffer: Buffer.from(SECOND_TEXT) });
  await page.getByRole('button', { name: 'Read second.txt' }).click();
  await page.waitForFunction(() => !document.getElementById('text').hasAttribute('aria-busy') && document.querySelectorAll('#text p').length === 1);
  await dragOver(page, 'Parking downtown costs too much for students.', SECOND_TEXT);
  await page.getByRole('button', { name: 'Code this passage' }).click();
  await applyInPanel(page, ['Cost']);
  await page.locator('#code-list li', { hasText: 'Cost' }).getByText('3 passages', { exact: true }).waitFor();
  // keyboard only: Enter opens, Escape closes, focus goes back to the code
  await page.getByRole('button', { name: 'See passages coded with Cost' }).focus();
  await page.keyboard.press('Enter');
  await page.locator('#code-passages-panel').waitFor({ state: 'visible' });
  assert.ok(await focused(page, '#code-passages-h'));
  // only one panel at a time: opening a coded passage's panel closes this one
  await page.locator('#text mark.coded').first().click();
  await page.locator('#passage-panel').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#code-passages-panel').isVisible(), false, 'the code passages panel closed');
  await page.keyboard.press('Escape');
  await page.locator('#passage-panel').waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'See passages coded with Cost' }).focus();
  await page.keyboard.press('Enter');
  await page.locator('#code-passages-panel').waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await page.locator('#code-passages-panel').waitFor({ state: 'hidden' });
  assert.ok(await page.evaluate(() => document.activeElement.getAttribute('aria-label') === 'See passages coded with Cost'), 'Escape returns focus to the code');
  // the list spans both transcripts, grouped by transcript
  await page.getByRole('button', { name: 'See passages coded with Cost' }).click();
  assert.deepEqual(await page.locator('#code-passages-list li .meta').allTextContents(), ['Transcript: coding.txt', 'Transcript: coding.txt', 'Transcript: second.txt']);
  // jump into the other transcript: focus lands on the passage, not the heading
  await page.locator('#code-passages-list li', { hasText: 'The cost of parking is a worry.' }).getByRole('button', { name: /^Go to passage in coding\.txt: / }).click();
  await page.getByRole('heading', { name: 'coding.txt' }).waitFor();
  await page.waitForFunction(() => document.activeElement.matches('mark.coded') && document.activeElement.textContent.includes('The cost of parking is a worry.'));
  await page.locator('#coding-msg').getByText('Moved to the passage coded with "Cost".').waitFor();
  await page.waitForTimeout(300);   // nothing pulls focus away after the drawing ends
  assert.ok(await page.evaluate(() => document.activeElement.matches('mark.coded')), 'focus stays on the passage');
  assert.ok(!/coding=|at=/.test(page.url()), 'the jump leaves nothing in the address: ' + page.url());
  // a reload does not jump again or show an error
  await page.reload();
  await page.waitForFunction(() => !document.getElementById('text').hasAttribute('aria-busy') && document.querySelectorAll('#text mark').length > 0);
  assert.ok(!/could not be found/.test(await page.locator('#coding-msg').textContent()));
  // a coding id in the address that is not a real coding: a kind message, focus on the heading
  await page.evaluate(() => { location.hash = location.hash + '&coding=__proto__'; });
  await page.locator('#coding-msg').getByText('That coded passage could not be found in this transcript. It may have been removed.').waitFor();
  assert.ok(await focused(page, '#reader-h'), 'a failed jump starts at the heading');
  assert.ok(!/coding=/.test(page.url()));
  // put things back: remove second.txt, open coding.txt again
  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.getByRole('button', { name: 'Remove second.txt' }).click();
  await page.getByRole('button', { name: 'Yes, remove it' }).click();
  await page.locator('#undo').waitFor({ state: 'visible' });
  assert.equal(await idbCount(page, 'codings'), 6);
  await page.getByRole('button', { name: 'Read coding.txt' }).click();
  await page.getByRole('heading', { name: 'coding.txt' }).waitFor();

  // ----- removing the transcript removes its codings; Undo brings them back -----
  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.getByRole('heading', { name: 'Coding study' }).waitFor();
  await page.getByRole('button', { name: 'Remove coding.txt' }).click();
  await page.getByText('Its 5 coded passages will be removed with it.').waitFor();   // 6 codings on 5 passages: one passage has two codes
  await page.getByRole('button', { name: 'Yes, remove it' }).click();
  await page.getByText('Removed "coding.txt" and its 5 coded passages.').waitFor();
  assert.equal(await idbCount(page, 'codings'), 0, 'codings are gone with the transcript');
  assert.ok(await idbCount(page, 'codes') >= 4, 'codes are kept');
  // two tabs adding the same code name at the same moment make one code: two separate database connections race
  const race = await page.evaluate(async () => {
    const S = window.MarginStore;
    const a = S.createStore(S.idbBackend()), b = S.createStore(S.idbBackend());
    const p = (await a.list()).find(x => x.name === 'Coding study');
    const rs = await Promise.all([a.createCode(p.id, 'Twin'), b.createCode(p.id, ' twin ')]);
    const twins = (await a.listCodes(p.id)).filter(c => c.name.toLowerCase() === 'twin');
    const won = rs.find(r => r.code);
    if (won) await a.removeCode(won.code.id);   // tidy up so later counts are unchanged
    return { made: rs.filter(r => r.code).length, refused: rs.filter(r => r.error && r.codesChanged).length, twins: twins.length };
  });
  assert.deepEqual(race, { made: 1, refused: 1, twins: 1 }, 'one code from two tabs at once');
  await page.reload();   // after a reload the removal is final: Undo is gone; so put it back before reload instead
  await page.getByRole('heading', { name: 'Coding study' }).waitFor();
  assert.equal(await page.locator('#undo').isVisible(), false);
  // add it again fresh: no codings, codes still counted at zero for this new transcript only
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles({ name: 'coding.txt', mimeType: 'text/plain', buffer: Buffer.from(CODING_TEXT) });
  await page.locator('#files li .name', { hasText: 'coding.txt' }).waitFor();
  await page.getByRole('button', { name: 'Read coding.txt' }).click();
  await page.waitForFunction(() => !document.getElementById('text').hasAttribute('aria-busy') && document.querySelectorAll('#text p').length === 4);
  assert.equal(await page.locator('#text mark').count(), 0);
  assert.deepEqual(await codeRows(page), ['Cost=0 passages', 'Quiet=0 passages', 'Support=0 passages', 'Worry=0 passages']);
  // code one passage, then remove the transcript and undo in the same visit
  await selectInText(page, 'mostly for the quiet.');
  await page.getByRole('button', { name: 'Code this passage' }).click();
  await applyInPanel(page, ['Quiet', 'Worry']);
  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.getByRole('button', { name: 'Remove coding.txt' }).click();
  await page.getByText('Its 1 coded passage will be removed with it.').waitFor();   // one passage with two codes counts once
  await page.getByRole('button', { name: 'Yes, remove it' }).click();
  await page.locator('#undo').waitFor({ state: 'visible' });
  assert.equal(await idbCount(page, 'codings'), 0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.locator('#files li .name', { hasText: 'coding.txt' }).waitFor();
  assert.equal(await idbCount(page, 'codings'), 2, 'Undo brings the codings back with the transcript');
  // and Undo stays while the person only looks around: open the transcript, come back
  await page.getByRole('button', { name: 'Remove coding.txt' }).click();
  await page.getByRole('button', { name: 'Yes, remove it' }).click();
  await page.locator('#undo').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Back to all projects' }).click();
  await page.getByRole('heading', { name: 'Your projects' }).waitFor();
  await page.getByRole('button', { name: 'Open project Coding study' }).click();
  await page.getByRole('heading', { name: 'Coding study' }).waitFor();
  assert.equal(await page.locator('#undo').isVisible(), true, 'Undo of a removed transcript survives going Home and back');
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.locator('#files li .name', { hasText: 'coding.txt' }).waitFor();
  assert.equal(await idbCount(page, 'codings'), 2);
  await page.getByRole('button', { name: 'Read coding.txt' }).click();
  await page.waitForFunction(() => document.querySelectorAll('#text mark').length === 1);
  assert.deepEqual(await codeRows(page), ['Cost=0 passages', 'Quiet=1 passage', 'Support=0 passages', 'Worry=1 passage']);

  // ----- fix round 1 -----
  // 1. The tagging panel tags the passage it shows, even if the selection changes while it is open.
  await selectInText(page, 'The staff know me by name now.');
  await page.getByRole('button', { name: 'Code this passage' }).click();
  assert.equal(await page.locator('#tag-quote').textContent(), '“The staff know me by name now.”');
  await selectInText(page, 'Interviewer: What would make it better?');   // a drag elsewhere while the panel is open
  assert.equal(await page.locator('#tag-quote').textContent(), '“The staff know me by name now.”', 'the panel still shows its own passage');
  await page.locator('#tag-form').getByLabel('Support', { exact: true }).check();
  await page.locator('#tag-form').getByRole('button', { name: 'Apply codes' }).click();
  await page.locator('#tag-form').waitFor({ state: 'hidden' });
  await page.locator('#coding-msg').getByText('“The staff know me by name now.” with Support.').waitFor();
  const coded1 = await markTexts(page, 'mark.coded');
  assert.ok(coded1.includes('The staff know me by name now.') && !coded1.some(t => /What would make/.test(t)), 'only the shown passage was tagged: ' + coded1);
  assert.equal(await page.locator('#pick-live').textContent().then(t => t.includes('What would make it better?')), true, 'the newer selection is still picked');
  await page.locator('#pick-tools').evaluate(d => { d.open = true; });
  await page.getByRole('button', { name: 'Clear the passage' }).click();
  // a click in the text while the panel is open: the passage still gets tagged
  await selectInText(page, 'A cafe would be nice too.');
  await page.getByRole('button', { name: 'Code this passage' }).click();
  await page.locator('#text p').nth(2).click({ position: { x: 3, y: 3 } });   // collapses the selection
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#tag-quote').textContent(), '“A cafe would be nice too.”');
  await page.locator('#tag-form').getByLabel('Cost', { exact: true }).check();
  await page.locator('#tag-form').getByRole('button', { name: 'Apply codes' }).click();
  await page.locator('#tag-form').waitFor({ state: 'hidden' });
  await page.locator('#coding-msg').getByText('“A cafe would be nice too.” with Cost.').waitFor();
  assert.ok((await markTexts(page, 'mark.coded')).includes('A cafe would be nice too.'));

  // 2. After a keyboard pick, a real mouse drag always selects what was dragged (it used to fail most times).
  for (let i = 0; i < 6; i++) {
    await page.locator('#text p').first().click({ position: { x: 2, y: 2 } });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.keyboard.press('ArrowDown');
    await page.locator('#pick-live').getByText('Sentence 1 of 9').waitFor();
    await dragOver(page, 'Interviewer: Thanks for making time today.');
    assert.equal((await page.evaluate(() => getSelection().toString())).trim(), 'Interviewer: Thanks for making time today.', 'drag ' + i + ' after a keyboard pick');
    assert.equal(await page.locator('#text .picked').count(), 0, 'the keyboard marking is gone');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => getSelection().isCollapsed), true, 'Escape clears the browser selection too');
  }

  // 3. A drag that cuts a word takes the whole word.
  await selectInText(page, 'ould be nic', 'would be nice');
  assert.ok((await live(page)).includes('“would be nice”'), await live(page));
  await page.getByRole('button', { name: 'Clear the passage' }).click();

  // 4. Enter on a coded passage shows its codes; moving with Up or Down hands Enter back to the text.
  await page.locator('#text mark').first().focus();
  await page.keyboard.press('ArrowDown');
  assert.ok(await focused(page, '#text'), 'after moving, focus is on the text, so Enter tags');
  await page.locator('#pick-live').getByText('Sentence 4 of 9').waitFor();   // from the coded sentence 3, Down goes to 4, not back to 3
  await page.keyboard.press('Escape');
  // Enter on a mark shows its codes; Down inside the codes box picks the next sentence and puts focus in the text
  await page.locator('#text mark', { hasText: 'mostly for the quiet.' }).focus();
  await page.keyboard.press('Enter');
  await page.locator('#passage-panel').waitFor({ state: 'visible' });
  assert.ok(await focused(page, '#passage-h'));
  await page.keyboard.press('ArrowDown');
  await page.locator('#passage-panel').waitFor({ state: 'hidden' });
  await page.locator('#pick-live').getByText('Sentence 4 of 9').waitFor();
  assert.ok(await focused(page, '#text'), 'focus is back in the transcript');
  await page.keyboard.press('Escape');
  await page.locator('#text mark', { hasText: 'mostly for the quiet.' }).focus();
  await page.keyboard.press('Enter');
  await page.locator('#passage-panel').waitFor({ state: 'visible' });
  await page.keyboard.press('ArrowUp');
  await page.locator('#pick-live').getByText('Sentence 2 of 9').waitFor();
  assert.ok(await focused(page, '#text'));
  await page.keyboard.press('Escape');

  // 5. Typing a typed name that already exists in the tagging panel is covered above. Markup in a code name is only text.
  const evil = '<img src=x onerror="window.__pwned=3">';
  await page.getByLabel('New code name').fill(evil);
  await page.getByRole('button', { name: 'Add code' }).first().click();
  await page.locator('#code-list li .name').filter({ hasText: evil }).waitFor();
  await page.getByText('Code "' + evil + '" added to the codebook.').waitFor();
  await selectInText(page, 'The staff know me by name now.');
  await page.getByRole('button', { name: 'Code this passage' }).click();
  await page.locator('#tag-form').getByLabel(evil, { exact: true }).check();
  await page.locator('#tag-form').getByRole('button', { name: 'Apply codes' }).click();
  await page.locator('#tag-form').waitFor({ state: 'hidden' });
  await page.locator('#coding-msg').getByText(evil).waitFor();
  await page.locator('#text mark').filter({ hasText: 'The staff know me by name now.' }).first().hover();
  assert.ok((await page.locator('#tip').textContent()).includes(evil), 'the tooltip shows the name as text');
  await page.locator('#text mark').filter({ hasText: 'The staff know me by name now.' }).first().click();
  await page.locator('#passage-panel').getByText(evil).first().waitFor();
  await page.getByRole('button', { name: 'Remove code ' + evil + ' from this passage' }).waitFor();
  const descs = await page.locator('#coding-descs').textContent();
  assert.ok(descs.includes('Coded with ' + evil + '.'), 'the spoken description holds it as text');
  assert.equal(await page.locator('#reader img, #reader script').count(), 0, 'no element was made from the code name');
  assert.equal(await page.evaluate(() => window.__pwned), undefined);
  await page.keyboard.press('Escape');

  // 6a. Two codes on the same words: the words are shown once.
  await page.locator('#text mark', { hasText: 'mostly for the quiet.' }).click();
  await page.locator('#passage-panel').waitFor({ state: 'visible' });
  assert.equal(await page.getByRole('button', { name: /^Remove code / }).count(), 2);
  assert.equal(await page.locator('#passage-quote').count(), 1, 'the passage words are shown once');
  assert.equal(await page.locator('#passage-list blockquote').count(), 0);
  await page.keyboard.press('Escape');
  // 6. Making a code can be undone, until it has passages.
  await makeCode(page, 'Temp');
  await page.getByText('Code "Temp" added to the codebook.').waitFor();
  assert.equal(await page.locator('#coding-undo').isVisible(), true);
  await page.getByRole('button', { name: /^Undo/ }).click();
  await page.locator('#coding-msg').getByText('The code "Temp" is removed from the codebook.').waitFor();
  assert.equal(await page.locator('#code-list li .name', { hasText: /^Temp$/ }).count(), 0);
  assert.equal(await page.getByText('Code "Temp" added to the codebook.').count(), 0, 'the "Code added" line goes with the next action');
  await makeCode(page, 'Temp');   // the name is free again
  // the same in the tagging panel: Add code there is undoable too
  await selectInText(page, 'Interviewer: What would make it better?');
  assert.equal(await page.locator('#code-msg').textContent(), '', 'picking a passage clears the "Code added" line');
  await page.getByRole('button', { name: 'Code this passage' }).click();
  await page.locator('#tag-form').getByLabel('Or make a new code').fill('Panel code');
  await page.locator('#tag-form').getByRole('button', { name: 'Add code' }).click();
  await page.locator('#tag-form').getByText('Code "Panel code" added and selected.').waitFor();
  await page.getByRole('button', { name: /^Undo/ }).click();
  await page.locator('#coding-msg').getByText('The code "Panel code" is removed from the codebook.').waitFor();
  assert.equal(await page.locator('#tag-form').getByLabel('Panel code', { exact: true }).count(), 0, 'it leaves the panel too');
  await page.locator('#tag-form').getByRole('button', { name: 'Cancel' }).click();
  // if another window has used the code meanwhile, Undo refuses and keeps it
  await makeCode(page, 'Used elsewhere');
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('margin-qda');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result, tx = db.transaction(['codes', 'codings'], 'readwrite');
      tx.objectStore('codes').getAll().onsuccess = (e) => {
        const code = e.target.result.find(c => c.name === 'Used elsewhere');
        tx.objectStore('codings').getAll().onsuccess = (e2) => {
          const base = e2.target.result[0];
          tx.objectStore('codings').put(Object.assign({}, base, { id: 'celsewhere', codeId: code.id }));
        };
      };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }));
  await page.getByRole('button', { name: /^Undo/ }).click();
  await page.locator('#coding-msg').getByText('This code has passages now, so it cannot be taken back.').waitFor();
  assert.equal(await page.locator('#code-list li .name', { hasText: /^Used elsewhere$/ }).count(), 1, 'the code stays');

  // 7. Text without spaces: a drag over two Chinese characters stores exactly those two characters; sentences end at 。
  const ZH = '我今天去了图书馆。因为那里很安静，所以我喜欢那里。我想每天都去！';
  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.getByRole('heading', { name: 'Coding study' }).waitFor();
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles({ name: 'zh.txt', mimeType: 'text/plain', buffer: Buffer.from(ZH) });
  await page.locator('#files li .name', { hasText: 'zh.txt' }).waitFor();
  await page.getByRole('button', { name: 'Read zh.txt' }).click();
  await page.waitForFunction(() => !document.getElementById('text').hasAttribute('aria-busy') && document.querySelectorAll('#text p').length === 1);
  await dragOver(page, '安静', ZH);
  assert.equal((await page.evaluate(() => getSelection().toString())).trim(), '安静');
  await page.getByRole('button', { name: 'Code this passage' }).click();
  assert.equal(await page.locator('#tag-quote').textContent(), '“安静”', 'the two characters, not the line');
  await page.locator('#tag-form').getByLabel('Cost', { exact: true }).check();
  await page.locator('#tag-form').getByRole('button', { name: 'Apply codes' }).click();
  await page.locator('#tag-form').waitFor({ state: 'hidden' });
  const stored = await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('margin-qda');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => { const db = req.result; db.transaction('codings').objectStore('codings').getAll().onsuccess = (e) => { resolve(e.target.result.map(c => c.text)); db.close(); }; };
  }));
  assert.ok(stored.includes('安静'), 'exactly the dragged characters are stored');
  assert.ok(!stored.some(t => t.length > 20 && t.includes('安静')), 'not the whole line');
  // keyboard: Down walks by sentence in Chinese
  await page.locator('#text').focus();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.keyboard.press('ArrowDown');   // carries on after the sentence just tagged (the second)
  await page.locator('#pick-live').getByText('Sentence 3 of 3').waitFor();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.locator('#pick-live').getByText('Sentence 1 of 3').waitFor();
  assert.ok((await live(page)).includes('“我今天去了图书馆。”'), await live(page));
  await page.keyboard.press('ArrowDown');
  await page.locator('#pick-live').getByText('Sentence 2 of 3').waitFor();

  // 8. In real IndexedDB, the write itself refuses a coding whose code is gone, and writes nothing.
  const before = await idbCount(page, 'codings');
  const refusal = await page.evaluate(async () => {
    const b = window.MarginStore.idbBackend();
    const files = await new Promise((res, rej) => { const r = indexedDB.open('margin-qda'); r.onsuccess = () => { const q = r.result.transaction('files').objectStore('files').getAll(); q.onsuccess = () => { r.result.close(); res(q.result); }; }; r.onerror = () => rej(r.error); });
    const f = files.find(x => x.name === 'zh.txt');
    const mk = (id, codeId) => ({ id, projectId: f.projectId, fileId: f.id, codeId, start: 0, end: 3, text: f.text.slice(0, 3), created: 'x' });
    const codes = await b.getCodes(f.projectId);
    const gone = await b.putCodingsForFile(f.id, [mk('cx1', codes[0].id), mk('cx2', 'k-not-there')]);
    const noFile = await b.putCodingsForFile('f-not-there', [mk('cx3', codes[0].id)]);
    return { gone, noFile };
  });
  assert.deepEqual(refusal, { gone: { missing: 'code' }, noFile: { missing: 'file' } });
  assert.equal(await idbCount(page, 'codings'), before, 'nothing was written');
  // and putting a transcript back writes only the codings whose code still exists (then tidy up)
  const restored = await page.evaluate(async () => {
    const b = window.MarginStore.idbBackend();
    const files = await new Promise((res, rej) => { const r = indexedDB.open('margin-qda'); r.onsuccess = () => { const q = r.result.transaction('files').objectStore('files').getAll(); q.onsuccess = () => { r.result.close(); res(q.result); }; }; r.onerror = () => rej(r.error); });
    const f = Object.assign({}, files.find(x => x.name === 'zh.txt'), { id: 'ftmp' });
    const codes = await b.getCodes(f.projectId);
    const mk = (id, codeId) => ({ id, projectId: f.projectId, fileId: 'ftmp', codeId, start: 0, end: 3, text: f.text.slice(0, 3), created: 'x' });
    const put = await b.putFileWithCodings(f, [mk('cy1', codes[0].id), mk('cy2', 'k-not-there')]);
    const stored = (await b.getFileCodings('ftmp')).map(c => c.id);
    await b.removeFileCascade('ftmp');
    return { written: put.written.map(c => c.id), stored, after: (await b.getFileCodings('ftmp')).length };
  });
  assert.deepEqual(restored, { written: ['cy1'], stored: ['cy1'], after: 0 });
  assert.equal(await idbCount(page, 'codings'), before, 'tidied up');

  await perfCheck(page, url, label);
}

// 50,000 words and about 500 codings must draw fast, and one new coding must redraw only its own paragraphs.
async function perfCheck(page, url, label) {
  await page.goto(url);
  await page.getByRole('heading', { name: 'Your projects' }).waitFor();
  await page.getByLabel('Project name').fill('Big study');
  await page.keyboard.press('Enter');
  await page.getByText('Project "Big study" created and saved.').waitFor();
  const para = Array.from({ length: 18 }, (_, i) => 'word' + i).join(' ') + '.';
  const paras = Array.from({ length: 2500 }, (_, i) => 'Speaker ' + i + ': ' + para + ' ' + para);
  const text = paras.join('\n\n');
  const starts = []; { let o = 0; paras.forEach(p => { starts.push(o); o += p.length + 2; }); }
  const ids = await page.evaluate(([text, starts]) => new Promise((resolve, reject) => {
    const req = indexedDB.open('margin-qda');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(['projects', 'files', 'codes', 'codings'], 'readwrite');
      tx.objectStore('projects').getAll().onsuccess = (e) => {
        const project = e.target.result.find(p => p.name === 'Big study');
        const file = { id: 'fbig', projectId: project.id, name: 'big.txt', text, words: text.split(/\s+/).length, bytes: text.length, added: new Date().toISOString() };
        tx.objectStore('files').put(file);
        tx.objectStore('codes').put({ id: 'kbig', projectId: project.id, name: 'Busy', created: new Date().toISOString() });
        for (let i = 0; i < 500; i++) {
          const s = starts[i * 5] + (i % 3), e2 = s + 40 + (i % 7) * 10;
          tx.objectStore('codings').put({ id: 'cbig' + i, projectId: project.id, fileId: 'fbig', codeId: 'kbig', start: s, end: e2, text: text.slice(s, e2), created: new Date(1e12 + i).toISOString() });
          if (i % 10 === 0) tx.objectStore('codings').put({ id: 'cbigb' + i, projectId: project.id, fileId: 'fbig', codeId: 'kbig', start: s + 5, end: s + 30, text: text.slice(s + 5, s + 30), created: new Date(1e12 + 1000 + i).toISOString() });
        }
        tx.oncomplete = () => { db.close(); resolve(project.id); };
      };
      tx.onerror = () => reject(tx.error);
    };
  }), [text, starts]);
  const t0 = Date.now();
  await page.goto(url + '#project=' + ids + '&file=fbig');
  await page.waitForFunction(() => document.querySelectorAll('#text p').length === 2500 && !document.getElementById('text').hasAttribute('aria-busy'), null, { timeout: 30000 });
  const drawn = Date.now() - t0;
  assert.equal(await page.locator('#text mark.coded').count() > 500, true);
  assert.deepEqual(await codeRows(page), ['Busy=550 passages']);
  // the page answers while it is busy drawing, and picking the first sentence is quick
  await page.evaluate(() => { window.scrollTo(0, 0); document.getElementById('text').focus(); document.querySelectorAll('#text p').forEach(p => { p.__kept = true; }); });
  const t1 = Date.now();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await page.locator('#pick-live').getByText('Sentences 1 to 2').waitFor();
  const moved = Date.now() - t1;
  await page.keyboard.press('Enter');
  await page.locator('#tag-form').getByLabel('Busy', { exact: true }).check();
  const t2 = Date.now();
  await page.locator('#tag-form').getByRole('button', { name: 'Apply codes' }).click();
  await page.locator('#coding-msg').getByText('with Busy.').waitFor();
  const applied = Date.now() - t2;
  const redrawn = await page.evaluate(() => Array.from(document.querySelectorAll('#text p')).filter(p => !p.__kept).length);
  assert.ok(redrawn === 0, 'one new coding redraws no whole paragraph elements anew (their contents are redone in place): ' + redrawn);
  const same = await page.evaluate(() => document.querySelectorAll('#text p').length);
  assert.equal(same, 2500);
  assert.deepEqual(await codeRows(page), ['Busy=551 passages']);
  console.log('  ' + label + ' 50,000 words + 550 codings: drawn in ' + drawn + ' ms; sentence picked in ' + moved + ' ms; coding applied in ' + applied + ' ms');
  assert.ok(drawn < 5000, 'drawn in under 5 s: ' + drawn);
  assert.ok(applied < 1500, 'one coding applied in under 1.5 s: ' + applied);
  assert.ok(moved < 1500, 'picking is quick: ' + moved);
}

// ---------- T05: codebook details and memos ----------

const idbAll = (page, store) => page.evaluate((store) => new Promise((resolve, reject) => {
  const req = indexedDB.open('margin-qda');
  req.onerror = () => reject(req.error);
  req.onsuccess = () => { const db = req.result; const q = db.transaction(store).objectStore(store).getAll(); q.onsuccess = () => { db.close(); resolve(q.result); }; };
}), store);
const projRec = async (page) => (await idbAll(page, 'projects')).find(p => p.name.startsWith('Memo study'));
const codeRec = async (page, name) => { const p = await projRec(page); return (await idbAll(page, 'codes')).find(c => c.name === name && c.projectId === p.id); };
const pMemos = async (page) => { const p = await projRec(page); return (await idbAll(page, 'passageMemos')).filter(m => m.projectId === p.id); };
const memoCodings = async (page) => { const p = await projRec(page); return (await idbAll(page, 'codings')).filter(c => c.projectId === p.id); };
// Would the browser ask before a reload or close? It does while any unsaved memo text is kept.
const asksBeforeLeaving = (page) => page.evaluate(() => { const ev = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(ev); return ev.defaultPrevented; });
const waitDrawn = (page) => page.waitForFunction(() => !document.getElementById('text').hasAttribute('aria-busy') && document.querySelectorAll('#text p').length > 0);

async function t05(page, url, label) {
  await page.goto(url);
  await page.getByRole('heading', { name: 'Your projects' }).waitFor();
  await page.getByLabel('Project name').fill('Memo study');
  await page.keyboard.press('Enter');
  await page.getByText('Project "Memo study" created and saved.').waitFor();
  await page.getByRole('button', { name: 'Open project Memo study' }).click();
  await page.getByRole('heading', { name: 'Memo study' }).waitFor();

  // ----- the project memo: keyboard only, honest messages, Undo -----
  const pm = page.locator('#pmemo');
  assert.equal(await page.locator('label[for="pmemo"]').textContent(), 'Memo for this project');
  assert.equal(await page.locator('#memo-undo').isVisible(), false);
  await pm.focus();
  await page.keyboard.type('Plan: ask about the library.\nSecond line.');
  assert.equal((await projRec(page)).memo, undefined, 'nothing is kept until Save is chosen');
  await page.keyboard.press('Tab');
  assert.ok(await focused(page, '#pmemo-save'), 'Tab goes from the box to the Save button');
  await page.keyboard.press('Enter');
  await page.locator('#status').getByText('Project memo saved. You can choose Undo to take it back.').waitFor();
  assert.ok(await focused(page, '#pmemo-save'), 'focus stays at the Save button');
  assert.equal((await projRec(page)).memo, 'Plan: ask about the library.\nSecond line.');
  assert.equal(await page.locator('#memo-undo').isVisible(), true);
  // the same text again saves nothing, and says so
  await page.locator('#pmemo-save').click();
  await page.locator('#status').getByText('The memo has not changed, so nothing was saved.').waitFor();
  // too long: the error is beside the box, linked, and nothing changes
  await pm.evaluate(t => { t.value = 'x'.repeat(20001); t.dispatchEvent(new Event('input')); });   // a box with a limit stops typing, so set it directly
  await page.locator('#pmemo-save').click();
  await page.locator('#pmemo-err').getByText('Problem: Please use 20,000 characters or fewer for the memo. This one has 20,001.').waitFor();
  assert.equal(await pm.getAttribute('aria-invalid'), 'true');
  assert.ok((await pm.getAttribute('aria-describedby')).includes('pmemo-err'));
  assert.ok(await focused(page, '#pmemo'), 'focus goes to the box with the problem');
  assert.equal((await projRec(page)).memo, 'Plan: ask about the library.\nSecond line.');
  // a box with a limit says so when it is full or a paste was cut
  await pm.evaluate(t => { t.value = 'x'.repeat(19990); t.dispatchEvent(new Event('input')); });
  await pm.evaluate(t => { t.focus(); t.setSelectionRange(19990, 19990); const dt = new DataTransfer(); dt.setData('text', 'y'.repeat(30)); t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
  await page.locator('#pmemo-limit').getByText('The pasted text was too long for the memo, so part of it was cut off.').waitFor();
  await pm.evaluate(t => { t.value = 'x'.repeat(100); t.dispatchEvent(new Event('input')); });
  await pm.evaluate(t => { t.value = 'x'.repeat(20000); t.dispatchEvent(new Event('input')); });
  await page.locator('#pmemo-limit').getByText('The memo is at its limit of 20,000 characters.').waitFor();
  assert.equal(await page.locator('#pmemo-draft').isVisible(), true, 'the box says its text is not saved');
  await pm.fill('Plan: ask about the library.\nSecond line.');
  assert.equal(await page.locator('#pmemo-draft').isVisible(), false);
  assert.equal(await page.locator('#pmemo-limit').isVisible(), false, 'the limit message goes when the text is shorter');
  assert.equal(await asksBeforeLeaving(page), false, 'a draft equal to the saved memo is no draft');
  // the label and the button: the accessible name starts with the words on the button
  assert.equal(await page.locator('#pmemo-save').textContent(), 'Save memo');
  assert.equal(await page.locator('#pmemo-save').getAttribute('aria-label'), 'Save memo for this project');
  // reload: kept. Undo goes with the reload (it is only for the change just made).
  await page.reload();
  await page.getByRole('heading', { name: 'Memo study' }).waitFor();
  assert.equal(await page.locator('#pmemo').inputValue(), 'Plan: ask about the library.\nSecond line.');
  assert.equal(await page.locator('#memo-undo').isVisible(), false);
  // change it, then Undo
  await page.locator('#pmemo').fill('A different plan.');
  await page.locator('#pmemo-save').click();
  await page.locator('#memo-undo').waitFor({ state: 'visible' });
  await page.locator('#memo-undo-btn').click();
  await page.locator('#status').getByText('Undone. The project memo is back as it was.').waitFor();
  assert.equal(await page.locator('#pmemo').inputValue(), 'Plan: ask about the library.\nSecond line.');
  assert.equal((await projRec(page)).memo, 'Plan: ask about the library.\nSecond line.');
  assert.equal(await page.locator('#memo-undo').isVisible(), false);
  // clearing is a save, and Undo brings it back
  await page.locator('#pmemo').fill('');
  await page.locator('#pmemo-save').click();
  await page.locator('#status').getByText('Project memo cleared. You can choose Undo to take it back.').waitFor();
  assert.equal((await projRec(page)).memo, '');
  await page.locator('#memo-undo-btn').click();
  await page.locator('#status').getByText('Undone. The project memo is back as it was.').waitFor();
  assert.equal((await projRec(page)).memo, 'Plan: ask about the library.\nSecond line.');
  // typed but not saved: leaving the project and coming back shows it again, marked as not saved
  await page.locator('#pmemo').fill('Unsaved thought');
  await page.getByRole('button', { name: 'Back to all projects' }).click();
  await page.getByRole('button', { name: 'Open project Memo study' }).click();
  await page.getByRole('heading', { name: 'Memo study' }).waitFor();
  assert.equal(await page.locator('#pmemo').inputValue(), 'Unsaved thought');
  assert.equal(await page.locator('#pmemo-draft').isVisible(), true);
  assert.ok((await page.locator('#pmemo').getAttribute('aria-describedby')).includes('pmemo-draft'));
  assert.equal((await projRec(page)).memo, 'Plan: ask about the library.\nSecond line.', 'nothing was saved by leaving');
  await page.locator('#pmemo').fill('Plan: ask about the library.\nSecond line.');
  assert.equal(await page.locator('#pmemo-draft').isVisible(), false);
  assert.equal(await page.locator('#pmemo').getAttribute('maxlength'), '20000');
  // a rename keeps the memo
  await page.getByRole('button', { name: 'Back to all projects' }).click();
  await page.getByRole('button', { name: 'Rename project Memo study' }).click();
  await page.getByLabel('New name for "Memo study"').fill('Memo study two');
  await page.keyboard.press('Enter');
  await page.getByText('Project renamed to "Memo study two".').waitFor();
  assert.equal((await idbAll(page, 'projects')).find(p => p.name === 'Memo study two').memo, 'Plan: ask about the library.\nSecond line.');
  await page.getByRole('button', { name: 'Open project Memo study two' }).click();
  await page.getByRole('heading', { name: 'Memo study two' }).waitFor();

  // ----- the reading view -----
  await page.getByLabel('Add a transcript (.txt, .docx or PDF)').setInputFiles({ name: 'coding.txt', mimeType: 'text/plain', buffer: Buffer.from(CODING_TEXT) });
  await page.getByRole('button', { name: 'Read coding.txt' }).click();
  await waitDrawn(page);
  await makeCode(page, 'Money');
  await makeCode(page, 'Cost');
  await makeCode(page, 'Parking');
  await selectInText(page, 'The cost of parking is a worry.');
  await page.getByRole('button', { name: 'Code this passage' }).click();
  await applyInPanel(page, ['Cost', 'Parking']);
  await page.locator('#coding-msg').getByText('with Cost and Parking.').waitFor();

  // open the details form by keyboard
  await page.getByRole('button', { name: 'Edit details of Cost' }).focus();
  await page.keyboard.press('Enter');
  await page.locator('#code-edit-panel').waitFor({ state: 'visible' });
  assert.ok(await focused(page, '#code-edit-h'), 'focus moves into the details panel');
  assert.equal(await page.locator('#ce-name').inputValue(), 'Cost');
  for (const f of [['ce-name', 'Code name'], ['ce-desc', 'Description'], ['ce-ex', 'Example'], ['ce-parent', 'Parent code']]) {
    assert.equal(await page.locator('label[for="' + f[0] + '"]').textContent(), f[1]);
  }
  const parentOpts = await page.locator('#ce-parent option').allTextContents();
  assert.deepEqual(parentOpts, ['No parent (top level)', 'Money', 'Parking']);
  // a name that is taken: the error sits beside the name box and nothing changes
  await page.locator('#ce-name').fill('parking');
  await page.locator('#ce-save').click();
  await page.locator('#ce-name-err').getByText('Problem: You already have a code called "Parking". Please pick a different name.').waitFor();
  assert.equal(await page.locator('#ce-name').getAttribute('aria-invalid'), 'true');
  assert.ok((await page.locator('#ce-name').getAttribute('aria-describedby')).includes('ce-name-err'));
  assert.ok(await focused(page, '#ce-name'), 'focus goes to the name box');
  assert.equal((await codeRec(page, 'Cost')).name, 'Cost');
  // a description that is too long
  await page.locator('#ce-name').fill('Cost');
  await page.locator('#ce-desc').evaluate(t => { t.value = 'd'.repeat(2001); t.dispatchEvent(new Event('input')); });
  await page.locator('#ce-save').click();
  await page.locator('#ce-desc-err').getByText('2,000 characters or fewer for the description').waitFor();
  assert.equal(await page.locator('#ce-desc').getAttribute('aria-invalid'), 'true');
  assert.equal(await page.locator('#ce-name').getAttribute('aria-invalid'), null, 'the name error is gone');
  assert.equal((await codeRec(page, 'Cost')).description, undefined);
  // a cut-paste message belongs to that text only: opening another code does not carry it over
  await page.locator('#ce-desc').evaluate(t => { t.value = 'd'.repeat(1990); t.dispatchEvent(new Event('input')); t.focus(); t.setSelectionRange(1990, 1990); const dt = new DataTransfer(); dt.setData('text', 'y'.repeat(30)); t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
  await page.locator('#ce-desc-limit').getByText('The pasted text was too long for the description').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#code-edit-panel').waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Edit details of Parking' }).click();
  await page.locator('#code-edit-panel').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#ce-desc-limit').isVisible(), false, 'no old limit message on another code');
  await page.keyboard.press('Escape');
  await page.locator('#code-edit-panel').waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Edit details of Cost' }).click();
  await page.locator('#code-edit-panel').waitFor({ state: 'visible' });
  await page.locator('#ce-name').fill('Cost');
  // good details: description, example, parent
  await page.locator('#ce-desc').fill('Talk about what things cost.');
  await page.locator('#ce-ex').fill('"The cost of parking is a worry."');
  await page.locator('#ce-parent').selectOption({ label: 'Money' });
  await page.locator('#ce-name').focus();
  await page.keyboard.press('Enter');   // Enter in the name box saves the form
  await page.locator('#coding-msg').getByText('Details of "Cost" saved. You can choose Undo to take it back.').waitFor();
  assert.equal(await page.locator('#ce-desc-err').count(), 0, 'old errors are gone');
  let cost = await codeRec(page, 'Cost'), money = await codeRec(page, 'Money');
  assert.equal(cost.description, 'Talk about what things cost.');
  assert.equal(cost.example, '"The cost of parking is a worry."');
  assert.equal(cost.parentId, money.id);
  assert.equal(await page.locator('#coding-undo').isVisible(), true);
  // the codebook is a nested list: Cost sits inside Money, with its own count
  const nested = page.locator('#code-list > li[data-code-id="' + money.id + '"] > ul[aria-label="Codes under Money"] > li');
  assert.equal(await nested.count(), 1);
  assert.equal(await nested.locator('.name').first().textContent(), 'Cost');
  assert.equal(await nested.locator('.count').first().textContent(), '1 passage');
  assert.equal(await page.locator('#code-list > li').count(), 2, 'Money and Parking are at the top');
  assert.equal(await page.locator('#code-list > li[data-code-id="' + money.id + '"] > .codeline .count').textContent(), '0 passages');
  assert.equal(await nested.locator('.codedesc').textContent(), 'Talk about what things cost.');
  // Money cannot go under Cost (that would be a loop)
  await page.getByRole('button', { name: 'Edit details of Money' }).click();
  assert.deepEqual(await page.locator('#ce-parent option').allTextContents(), ['No parent (top level)', 'Parking']);
  // Escape closes the panel and focus returns to the button that opened it
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#code-edit-panel').isVisible(), false);
  assert.ok(await page.getByRole('button', { name: 'Edit details of Money' }).evaluate(e => e === document.activeElement), 'focus returns to Edit details');
  // the other codes' lists show the right counts
  assert.deepEqual(await page.locator('#code-list .codeline').evaluateAll(l => l.map(li => li.querySelector('.name').textContent + '=' + li.querySelector('.count').textContent)),
    ['Money=0 passages', 'Cost=1 passage', 'Parking=1 passage']);
  // the code's passages still open from a code inside a parent
  await nested.locator('.name').first().click();
  await page.locator('#code-passages-list li', { hasText: 'The cost of parking is a worry.' }).waitFor();
  await page.keyboard.press('Escape');
  // Undo puts the details back, and the code goes back to the top
  await page.locator('#coding-undo-btn').click();
  await page.locator('#coding-msg').getByText('Undone. The details of "Cost" are back as they were.').waitFor();
  cost = await codeRec(page, 'Cost');
  assert.equal(cost.description, '');
  assert.equal(cost.example, '');
  assert.equal(cost.parentId, null);
  assert.equal(await page.locator('#code-list ul.codes').count(), 0, 'no nesting is left');
  // do it again, and reload: it is kept and the tree comes back
  await page.getByRole('button', { name: 'Edit details of Cost' }).click();
  await page.locator('#ce-parent').selectOption({ label: 'Money' });
  await page.locator('#ce-desc').fill('Talk about what things cost.');
  await page.locator('#ce-save').click();
  await page.locator('#coding-msg').getByText('Details of "Cost" saved.').waitFor();
  await page.reload();
  await waitDrawn(page);
  await page.waitForFunction(() => document.querySelectorAll('#text mark').length >= 1);
  assert.equal(await page.locator('#code-list ul[aria-label="Codes under Money"] > li .name').first().textContent(), 'Cost');

  // ----- a memo on a code -----
  await page.getByRole('button', { name: 'Edit details of Cost' }).click();
  // typed but not saved: Escape keeps it and says so; opening another panel and coming back shows it again
  const cm = page.locator('#ce-memo-text');
  await cm.fill('half typed memo');
  await page.keyboard.press('Escape');
  await page.locator('#coding-msg').getByText('Your memo on "Cost" is not saved yet. It is kept for now.').waitFor();
  assert.equal((await codeRec(page, 'Cost')).memo, undefined, 'nothing was saved by closing');
  await page.locator('#code-list ul[aria-label="Codes under Money"] .name').first().click();
  await page.locator('#code-passages-panel').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Edit details of Cost' }).click();
  assert.equal(await page.locator('#ce-memo-text').inputValue(), 'half typed memo');
  assert.equal(await page.locator('#ce-memo-text-draft').isVisible(), true);
  // opening another panel with a kept draft says so once
  await page.locator('#coding-msg').evaluate(e => { e.textContent = ''; });
  await page.locator('#code-list ul[aria-label="Codes under Money"] .name').first().click();
  await page.locator('#coding-msg').getByText('Your memo on "Cost" is not saved yet. It is kept for now.').waitFor();
  assert.equal(await page.locator('#coding-msg').evaluate(e => e.className.includes('error')), false, 'the notice is not an error');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Edit details of Cost' }).click();
  assert.equal(await page.locator('#ce-memo-text').inputValue(), 'half typed memo');
  // a change made in another window to another box is not undone by saving this form
  const costId = (await codeRec(page, 'Cost')).id;
  await page.evaluate((id) => new Promise((resolve, reject) => {
    const req = indexedDB.open('margin-qda');
    req.onsuccess = () => { const db = req.result, tx = db.transaction('codes', 'readwrite'), s = tx.objectStore('codes'), g = s.get(id);
      g.onsuccess = () => { s.put(Object.assign({}, g.result, { description: 'Changed elsewhere' })); };
      tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => reject(tx.error); };
  }), costId);
  await page.locator('#ce-ex').fill('New example');
  await page.locator('#ce-save').click();
  await page.locator('#coding-msg').getByText('Details of "Cost" saved.').waitFor();
  assert.equal((await codeRec(page, 'Cost')).description, 'Changed elsewhere', 'only the changed box was sent');
  assert.equal((await codeRec(page, 'Cost')).example, 'New example');
  assert.equal(await page.locator('#ce-desc').inputValue(), 'Changed elsewhere', 'the form shows what is stored');
  await page.locator('#coding-undo-btn').click();
  await page.locator('#coding-msg').getByText('Undone.').waitFor();
  assert.equal((await codeRec(page, 'Cost')).example, '');
  assert.equal((await codeRec(page, 'Cost')).description, 'Changed elsewhere');
  await page.locator('#ce-desc').fill('Talk about what things cost.');
  await page.locator('#ce-save').click();
  await page.locator('#coding-msg').getByText('Details of "Cost" saved.').waitFor();
  assert.equal((await codeRec(page, 'Cost')).description, 'Talk about what things cost.');
  assert.equal(await page.locator('#ce-memo-text').inputValue(), 'half typed memo', 'a redraw keeps the typed memo');
  await page.locator('#ce-memo-text').fill('Use this for money worries only.');
  await page.getByRole('button', { name: 'Save memo on Cost' }).click();
  await page.locator('#coding-msg').getByText('Memo on "Cost" saved. You can choose Undo to take it back.').waitFor();
  assert.equal((await codeRec(page, 'Cost')).memo, 'Use this for money worries only.');
  assert.equal((await codeRec(page, 'Cost')).description, 'Talk about what things cost.', 'the details are not touched');
  await page.reload();
  await waitDrawn(page);
  await page.getByRole('button', { name: 'Edit details of Cost' }).click();
  assert.equal(await page.locator('#ce-memo-text').inputValue(), 'Use this for money worries only.');
  await page.locator('#ce-memo-text').fill('');
  await page.getByRole('button', { name: 'Save memo on Cost' }).click();
  await page.locator('#coding-msg').getByText('Memo on "Cost" cleared.').waitFor();
  assert.equal((await codeRec(page, 'Cost')).memo, '');
  await page.locator('#coding-undo-btn').click();
  await page.locator('#coding-msg').getByText('Undone. The memo on "Cost" is back as it was.').waitFor();
  assert.equal((await codeRec(page, 'Cost')).memo, 'Use this for money worries only.');
  assert.equal(await page.locator('#ce-memo-text').inputValue(), 'Use this for money worries only.');
  assert.ok(await focused(page, '#ce-memo-text'), 'focus goes to the memo after Undo');
  // renaming a code: Undo brings the old name back
  await page.locator('#ce-name').fill('Expense');
  await page.locator('#ce-save').click();
  await page.locator('#coding-msg').getByText('Details of "Expense" saved.').waitFor();
  assert.equal(await page.locator('#code-edit-h').textContent(), 'Details for "Expense"');
  await page.locator('#coding-undo-btn').click();
  await page.locator('#coding-msg').getByText('Undone.').waitFor();
  assert.ok(await codeRec(page, 'Cost'));
  assert.equal(await codeRec(page, 'Expense'), undefined);
  await page.locator('#ce-close').click();

  // ----- a memo on a passage: one memo, whatever codes it has -----
  const PASSAGE = 'The cost of parking is a worry.';
  await page.locator('#text mark', { hasText: PASSAGE }).first().click();
  await page.locator('#passage-panel').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#passage-memos textarea').count(), 1, 'one memo box, though the passage has two codes');
  assert.equal(await page.locator('#passage-list li').count(), 2, 'both codes are listed');
  assert.equal(await page.locator('#pm-hint').count(), 1, 'one shared hint for the panel');
  const area = page.locator('#passage-memos textarea');
  assert.equal(await area.evaluate(e => e.labels[0].textContent), 'Memo on this passage');
  await page.locator('#passage-memos summary').click();
  await area.fill('half typed passage memo');
  await page.keyboard.press('Escape');
  await page.locator('#coding-msg').getByText('A memo on this passage is not saved yet. It is kept for now.').waitFor();
  assert.equal((await pMemos(page)).length, 0, 'nothing was saved by closing');
  await page.locator('#text mark', { hasText: PASSAGE }).first().click();
  await page.locator('#passage-panel').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#passage-memos details').evaluate(e => e.open), true, 'a box with unsaved text opens by itself');
  assert.equal(await area.inputValue(), 'half typed passage memo');
  // a redraw of the panel (removing one code) keeps the typed memo
  await page.getByRole('button', { name: 'Remove code Parking from this passage' }).click();
  await page.locator('#coding-msg').getByText('Removed "Parking" from the passage.').waitFor();
  assert.equal(await area.inputValue(), 'half typed passage memo', 'a redraw keeps the typed memo');
  await page.locator('#coding-undo-btn').click();
  await page.locator('#coding-msg').getByText('Undone. "Parking" is back on the passage.').waitFor();
  assert.equal(await area.inputValue(), 'half typed passage memo');
  assert.equal(await page.locator('#passage-list li').count(), 2);
  await area.fill('This is the sharpest quote.');
  await page.getByRole('button', { name: 'Save memo on this passage' }).click();
  await page.locator('#coding-msg').getByText('Memo on the passage saved. You can choose Undo to take it back.').waitFor();
  let pms = await pMemos(page);
  assert.equal(pms.length, 1);
  assert.equal(pms[0].memo, 'This is the sharpest quote.');
  assert.equal(pms[0].text, PASSAGE);
  assert.equal((await memoCodings(page)).filter(c => 'memo' in c).length, 0, 'codings carry no memo');
  await page.locator('#coding-undo-btn').click();
  await page.locator('#coding-msg').getByText('Undone. The memo on the passage is back as it was.').waitFor();
  assert.equal((await pMemos(page)).length, 0);
  await page.waitForFunction(() => { const a = document.activeElement; return a && a.tagName === 'TEXTAREA' && a.id.startsWith('pm-') && a.value === ''; }, null, { timeout: 5000 });
  // save again, reload, still there, still one box
  await area.fill('This is the sharpest quote.');
  await page.getByRole('button', { name: 'Save memo on this passage' }).click();
  await page.locator('#coding-msg').getByText('Memo on the passage saved.').waitFor();
  await page.reload();
  await waitDrawn(page);
  await page.waitForFunction(() => document.querySelectorAll('#text mark').length >= 1);
  await page.locator('#text mark', { hasText: PASSAGE }).first().click();
  assert.equal(await page.locator('#passage-memos details').evaluate(e => e.open), true, 'a passage with a memo shows it open');
  assert.equal(await page.locator('#passage-memos textarea').count(), 1);
  assert.equal(await area.inputValue(), 'This is the sharpest quote.');
  // removing a code keeps the memo; removing both leaves a memo-only passage that can still be found
  await page.getByRole('button', { name: 'Remove code Cost from this passage' }).click();
  await page.locator('#coding-msg').getByText('Removed "Cost" from the passage. The memo stays with the passage. You can choose Undo to put it back.').waitFor();
  assert.equal((await pMemos(page)).length, 1);
  assert.equal(await area.inputValue(), 'This is the sharpest quote.');
  await page.getByRole('button', { name: 'Remove code Parking from this passage' }).click();
  await page.locator('#coding-msg').getByText('Removed "Parking" from the passage.').waitFor();
  assert.equal((await pMemos(page)).length, 1, 'the memo is still there with no codes left');
  assert.equal(await page.locator('#passage-panel').isVisible(), true, 'the panel stays: the passage still has a memo');
  assert.equal(await page.locator('#passage-nocodes').isVisible(), true);
  await page.keyboard.press('Escape');
  const only = page.locator('#text mark.memo-only');
  assert.equal(await only.count(), 1);
  assert.equal(await only.textContent(), PASSAGE);
  assert.equal(await only.getAttribute('tabindex'), '0');
  await only.focus();
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');   // keyboard focus, so :focus-visible applies
  assert.equal(await only.evaluate(e => getComputedStyle(e).outlineWidth + ' ' + getComputedStyle(e).outlineStyle), '4px solid', 'a focused memo-only mark has the focus ring');
  assert.ok(await page.locator('#tip').isVisible() && /A memo, and no codes/.test(await page.locator('#tip').textContent()));
  assert.ok(/Dotted box/.test(await page.locator('#mark-key').textContent()) && /pencil/i.test(await page.locator('#mark-key').textContent()), 'the legend explains the memo marks');
  assert.ok((await only.getAttribute('aria-describedby')).startsWith('cm-'));
  assert.equal(await page.locator('#coding-descs [id^="cm-"]').textContent(), 'This passage has a memo and no codes.');
  // code it again: the same memo is shown once, with two codes
  assert.equal(await page.locator('#passage-h').textContent(), 'This passage');
  await selectInText(page, PASSAGE);
  await page.getByRole('button', { name: 'Code this passage' }).click();
  await applyInPanel(page, ['Cost', 'Parking']);
  assert.equal(await page.locator('#text mark.memo-only').count(), 0, 'a coded passage is a coded mark');
  const withMemo = page.locator('#text mark.memo-end', { hasText: PASSAGE });
  assert.equal(await withMemo.count() >= 1, true, 'a coded passage with a memo carries the memo cue');
  assert.ok((await withMemo.first().evaluate(e => getComputedStyle(e, '::after').content)).includes('\u270E'), 'the cue is a pencil sign, not colour');
  assert.equal(await page.locator('#text mark.memo-end').count(), 1, 'one pencil for one memo');
  assert.ok(!(await page.locator('#text').ariaSnapshot()).includes('\u270E'), 'a screen reader does not read the pencil');
  assert.ok((await withMemo.first().evaluate(e => getComputedStyle(e, '::after').content)).includes('/'), 'the pencil has empty alternative text');
  await withMemo.first().focus();
  assert.ok(/and a memo/.test(await page.locator('#tip').textContent()), 'the hover tip says there is a memo');
  await page.locator('#text mark', { hasText: PASSAGE }).first().click();
  assert.equal(await page.locator('#passage-memos textarea').count(), 1);
  assert.equal(await page.locator('#passage-list li').count(), 2);
  assert.equal(await area.inputValue(), 'This is the sharpest quote.');
  await page.keyboard.press('Escape');

  // ----- a memo on a passage that has no code: Write a memo, by keyboard and mouse -----
  const UNCODED = 'The staff know me by name now.';
  await selectInText(page, UNCODED);
  await page.getByRole('button', { name: 'Write a memo for this passage' }).click();
  await page.locator('#passage-panel').waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => document.activeElement.tagName + ':' + document.activeElement.closest('#passage-memos')?.nodeName), 'TEXTAREA:DIV', 'focus goes into the memo box');
  assert.equal(await page.locator('#passage-nocodes').isVisible(), true);
  assert.equal(await page.locator('#passage-list li').count(), 0);
  assert.equal(await page.locator('#passage-quote').textContent(), '“' + UNCODED + '”');
  await page.keyboard.type('Staff remember her.');
  await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(() => document.activeElement.textContent === 'Save memo'), 'Tab reaches Save memo');
  await page.keyboard.press('Enter');
  await page.locator('#coding-msg').getByText('Memo on the passage saved.').waitFor();
  assert.equal((await pMemos(page)).filter(m => m.text === UNCODED).map(m => m.memo).join(), 'Staff remember her.');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#text mark.memo-only').textContent(), UNCODED);
  // reload: the memo-only passage is marked, focusable, and opens by Enter
  await page.reload();
  await waitDrawn(page);
  await page.waitForFunction(() => document.querySelectorAll('#text mark.memo-only').length === 1);
  // with nothing picked, Write a memo asks kindly
  await page.getByRole('button', { name: 'Write a memo for this passage' }).click();
  await page.locator('#coding-msg').getByText('Pick a passage first.').waitFor();
  assert.equal(await page.locator('#passage-panel').isVisible(), false);
  await page.locator('#text mark.memo-only').focus();
  await page.keyboard.press('Enter');
  await page.locator('#passage-panel').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#passage-memos textarea').inputValue(), 'Staff remember her.');
  // clear it: the record goes, Undo brings it back
  await page.locator('#passage-memos textarea').fill('');
  await page.getByRole('button', { name: 'Save memo on this passage' }).click();
  await page.locator('#coding-msg').getByText('Memo on the passage cleared.').waitFor();
  assert.equal((await pMemos(page)).filter(m => m.text === UNCODED).length, 0);
  assert.equal(await page.locator('#text mark.memo-only').count(), 0, 'no memo, no code, no mark');
  await page.locator('#coding-undo-btn').click();
  await page.locator('#coding-msg').getByText('Undone. The memo on the passage is back as it was.').waitFor();
  assert.equal((await pMemos(page)).filter(m => m.text === UNCODED).map(m => m.memo).join(), 'Staff remember her.');
  assert.equal(await page.locator('#text mark.memo-only').count(), 1);
  await page.keyboard.press('Escape');

  // a draft with no memo and no code has no mark: the message says how to get back to it
  await selectInText(page, 'A cafe would be nice too.');
  await page.getByRole('button', { name: 'Write a memo for this passage' }).click();
  await page.locator('#passage-memos textarea').fill('only a draft');
  await page.keyboard.press('Escape');
  await page.locator('#coding-msg').getByText('To get back to it, pick the same words and choose Write a memo for this passage.').waitFor();
  await selectInText(page, 'A cafe would be nice too.');
  await page.getByRole('button', { name: 'Write a memo for this passage' }).click();
  assert.equal(await page.locator('#passage-memos textarea').inputValue(), 'only a draft', 'picking the same words brings the draft back');
  await page.locator('#passage-memos textarea').fill('');
  await page.keyboard.press('Escape');
  // ----- a memo draft never outlives its passage or transcript -----
  assert.equal(await asksBeforeLeaving(page), false, 'nothing unsaved is kept at this point');
  await page.locator('#text mark.memo-only').click();
  await page.locator('#passage-memos textarea').fill('draft to be lost');
  assert.equal(await asksBeforeLeaving(page), true, 'typed text is kept');
  // leaving the transcript with the panel open says the memo is kept
  await page.getByRole('button', { name: 'Close this transcript' }).click();
  await page.locator('#page-msg').getByText('Your memo on a passage is not saved yet. It is kept for now.').waitFor();
  assert.equal(await asksBeforeLeaving(page), true);
  // removing the transcript takes its passage memos and its drafts; the question says so
  await page.getByRole('button', { name: 'Remove coding.txt' }).click();
  await page.getByText('Your 2 memos on its passages will go too.').waitFor();
  await page.getByRole('button', { name: 'Yes, remove it' }).click();
  await page.locator('#undo').waitFor({ state: 'visible' });
  await page.locator('#status').getByText('and 2 memos').waitFor();
  assert.equal(await asksBeforeLeaving(page), false, 'removing the transcript drops its drafts');
  assert.equal((await pMemos(page)).length, 0, 'its passage memos are gone');
  assert.equal((await memoCodings(page)).length, 0);
  await page.locator('#undo-btn').click();
  await page.locator('#files li .name', { hasText: 'coding.txt' }).waitFor();
  assert.equal(await asksBeforeLeaving(page), false);
  assert.deepEqual((await pMemos(page)).map(m => m.memo).sort(), ['Staff remember her.', 'This is the sharpest quote.'], 'Undo brings the memos back');
  console.log('  T05 codebook details and memos', label);
}

// An older database must come through the upgrade to version 4 with everything in it, and take new details and memos.
async function detailsOnOldData(page, projectName) {
  await page.getByRole('button', { name: 'Read ' + (await page.locator('#files li .name').first().textContent()) }).click();
  await waitDrawn(page);
  await page.getByRole('button', { name: 'Edit details of Carried over' }).click();
  await page.locator('#ce-desc').fill('Carried from an older version.');
  await page.locator('#ce-save').click();
  await page.locator('#coding-msg').getByText('Details of "Carried over" saved.').waitFor();
  await page.reload();
  await waitDrawn(page);
  assert.equal(await page.locator('#code-list .codedesc').textContent(), 'Carried from an older version.');
  assert.equal((await idbAll(page, 'codes')).find(c => c.name === 'Carried over').parentId, undefined, 'an old code has no parent field until one is set');
  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.getByRole('heading', { name: projectName }).waitFor();
  await page.locator('#pmemo').fill('Memo on an upgraded project.');
  await page.locator('#pmemo-save').click();
  await page.locator('#status').getByText('Project memo saved.').waitFor();
  await page.reload();
  await page.getByRole('heading', { name: projectName }).waitFor();
  assert.equal(await page.locator('#pmemo').inputValue(), 'Memo on an upgraded project.');
}

// A database made by version 4: a memo on each coding. Memos on one passage become one joined memo; the codings lose the field.
// Version 5 had everything but the AI log and the settings. All of it stays, and AI starts with nothing chosen.
async function upgradeFromV5(browser, url, label, origin, external) {
  const ctx = await browser.newContext();
  ctx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  const seed = await ctx.newPage();
  await seed.goto(url.startsWith('file:') ? 'file://' + fx('seed.html') : origin + '/test/fixtures/seed.html');
  await seed.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('margin-qda', 5), at = '2026-12-20T00:00:00.000Z', text = 'A line from version five.';
    req.onupgradeneeded = () => {
      const db = req.result, idx = { files: ['projectId'], codes: ['projectId'], codings: ['projectId', 'fileId', 'codeId'], passageMemos: ['projectId', 'fileId'] };
      db.createObjectStore('projects', { keyPath: 'id' });
      Object.keys(idx).forEach(n => { const s = db.createObjectStore(n, { keyPath: 'id' }); idx[n].forEach(k => s.createIndex(k, k, { unique: false })); });
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result, tx = db.transaction(['projects', 'files', 'codes', 'codings', 'passageMemos'], 'readwrite');
      tx.objectStore('projects').put({ id: 'p5', name: 'Version five', created: at, modified: at, memo: 'Memo five.' });
      tx.objectStore('files').put({ id: 'f5', projectId: 'p5', name: 'five.txt', text, words: 5, bytes: text.length, added: at });
      tx.objectStore('codes').put({ id: 'k5', projectId: 'p5', name: 'Five', created: at });
      tx.objectStore('codings').put({ id: 'c5', projectId: 'p5', fileId: 'f5', codeId: 'k5', start: 0, end: 6, text: 'A line', created: at });
      tx.objectStore('passageMemos').put({ id: 'f5:0:6', projectId: 'p5', fileId: 'f5', start: 0, end: 6, text: 'A line', memo: 'Passage five.', created: at, modified: at });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }));
  await seed.close();
  const page = await ctx.newPage();
  await page.goto(url);
  await page.getByRole('button', { name: 'Open project Version five' }).click();
  await page.locator('#ai-project-log', { hasText: 'AI log (0)' }).waitFor();
  assert.equal(await page.locator('#pmemo').inputValue(), 'Memo five.');
  await dbShape(page);
  for (const store of ['projects', 'files', 'codes', 'codings', 'passageMemos']) assert.equal((await idbAll(page, store)).length, 1, store + ' kept');
  assert.equal((await idbAll(page, 'passageMemos'))[0].memo, 'Passage five.');
  await page.getByRole('button', { name: 'Read five.txt' }).click();
  await page.locator('#text mark', { hasText: 'A line' }).waitFor();
  await ctx.close();
  console.log('  upgrade from v5 keeps everything', label);
}

async function upgradeFromV4(browser, url, label, origin, external) {
  const ctx = await browser.newContext();
  ctx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  const seed = await ctx.newPage();
  const seedUrl = url.startsWith('file:') ? 'file://' + fx('seed.html') : origin + '/test/fixtures/seed.html';
  await seed.goto(seedUrl);
  const text = CODING_TEXT;
  const [a, b] = off('The cost of parking is a worry.');
  const [c, d] = off('The staff know me by name now.');
  const [g, h] = off('Longer hours, honestly.');
  await seed.evaluate(([text, a, b, c, d, g, h]) => new Promise((resolve, reject) => {
    const req = indexedDB.open('margin-qda', 4);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('projects', { keyPath: 'id' });
      db.createObjectStore('files', { keyPath: 'id' }).createIndex('projectId', 'projectId', { unique: false });
      db.createObjectStore('codes', { keyPath: 'id' }).createIndex('projectId', 'projectId', { unique: false });
      const cs = db.createObjectStore('codings', { keyPath: 'id' });
      cs.createIndex('projectId', 'projectId', { unique: false });
      cs.createIndex('fileId', 'fileId', { unique: false });
      cs.createIndex('codeId', 'codeId', { unique: false });
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(['projects', 'files', 'codes', 'codings'], 'readwrite');
      tx.objectStore('projects').put({ id: 'pv4', name: 'Version four project', created: '2026-12-10T00:00:00.000Z', modified: '2026-12-10T00:00:00.000Z', memo: 'A project memo from v4.' });
      tx.objectStore('files').put({ id: 'fv4', projectId: 'pv4', name: 'v4-interview.txt', text, words: 60, bytes: text.length, added: '2026-12-11T00:00:00.000Z' });
      ['Alpha', 'Beta'].forEach((n, i) => tx.objectStore('codes').put({ id: 'kv4' + i, projectId: 'pv4', name: n, created: '2026-12-11T00:00:0' + i + '.000Z', description: 'Described in v4.' }));
      const mk = (id, code, s, e2, created, memo) => Object.assign({ id, projectId: 'pv4', fileId: 'fv4', codeId: code, start: s, end: e2, text: text.slice(s, e2), created }, memo === undefined ? {} : { memo });
      tx.objectStore('codings').put(mk('c1', 'kv40', a, b, '2026-12-11T00:00:01.000Z', 'Second memo, from Alpha.'));
      tx.objectStore('codings').put(mk('c2', 'kv41', a, b, '2026-12-11T00:00:00.000Z', 'First memo, from Beta.'));
      tx.objectStore('codings').put(mk('c3', 'kv40', c, d, '2026-12-11T00:00:02.000Z', 'Alone.'));
      tx.objectStore('codings').put(mk('c4', 'kv41', g, h, '2026-12-11T00:00:03.000Z', 'x'.repeat(12000)));
      tx.objectStore('codings').put(mk('c5', 'kv40', g, h, '2026-12-11T00:00:04.000Z', 'y'.repeat(12000)));
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }), [text, a, b, c, d, g, h]);
  await seed.close();
  const page = await ctx.newPage();
  await page.goto(url);
  await page.getByRole('button', { name: 'Open project Version four project' }).click();
  assert.equal(await page.locator('#pmemo').inputValue(), 'A project memo from v4.');
  await page.getByRole('button', { name: 'Read v4-interview.txt' }).click();
  await waitDrawn(page);
  await page.waitForFunction(() => document.querySelectorAll('#text mark').length >= 2);
  await dbShape(page);
  const memos = await idbAll(page, 'passageMemos');
  assert.deepEqual(memos.map(m => m.memo).sort(), ['Alone.', 'First memo, from Beta.\n\nSecond memo, from Alpha.', 'x'.repeat(12000) + '\n\n' + 'y'.repeat(12000)]);
  assert.ok((await idbAll(page, 'codings')).every(x => !('memo' in x)), 'the codings lost the memo field');
  assert.equal((await idbAll(page, 'codings')).length, 5, 'no coding was lost');
  assert.equal((await idbAll(page, 'codes'))[0].description, 'Described in v4.');
  // the two codes on one passage show the one joined memo, once
  await page.locator('#text mark', { hasText: 'The cost of parking is a worry.' }).first().click();
  await page.locator('#passage-panel').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#passage-memos textarea').count(), 1);
  assert.equal(await page.locator('#passage-list li').count(), 2);
  assert.equal(await page.locator('#passage-memos textarea').inputValue(), 'First memo, from Beta.\n\nSecond memo, from Alpha.');
  // a joined memo over the limit says so, and Undo of a clear brings back every character
  await page.keyboard.press('Escape');
  await page.locator('#text mark', { hasText: 'Longer hours, honestly.' }).first().click();
  assert.equal(await page.locator('#passage-memos textarea').inputValue(), 'x'.repeat(12000) + '\n\n' + 'y'.repeat(12000));
  await page.locator('#passage-memos').getByText('This memo is longer than the limit of 20,000 characters').waitFor();
  assert.ok((await page.locator('#passage-memos textarea').getAttribute('aria-describedby')).includes('-over'));
  const longRec = (await idbAll(page, 'passageMemos')).find(m => m.memo.length === 24002);
  await page.locator('#passage-memos textarea').fill('');
  await page.getByRole('button', { name: 'Save memo on this passage' }).click();
  await page.locator('#coding-msg').getByText('Memo on the passage cleared.').waitFor();
  await page.locator('#coding-undo-btn').click();
  await page.locator('#coding-msg').getByText('Undone. The memo on the passage is back as it was.').waitFor();
  assert.deepEqual((await idbAll(page, 'passageMemos')).find(m => m.memo.length === 24002), longRec, 'Undo puts back the exact record, dates too');
  // shortening and saving makes the over-limit message go; Undo brings the long memo and the message back
  await page.locator('#passage-memos textarea').fill('A short memo now.');
  await page.getByRole('button', { name: 'Save memo on this passage' }).click();
  await page.locator('#coding-msg').getByText('Memo on the passage saved.').waitFor();
  assert.equal(await page.locator('#passage-memos [id$="-over"]').isVisible(), false, 'the limit message goes once the memo is short');
  assert.ok(!(await page.locator('#passage-memos textarea').getAttribute('aria-describedby')).includes('-over'));
  await page.locator('#coding-undo-btn').click();
  await page.locator('#coding-msg').getByText('Undone. The memo on the passage is back as it was.').waitFor();
  assert.deepEqual((await idbAll(page, 'passageMemos')).find(m => m.memo.length === 24002), longRec);
  await page.locator('#passage-memos [id$="-over"]').waitFor({ state: 'visible' });
  assert.equal((await idbAll(page, 'passageMemos')).filter(m => m.memo.length === 24002).length, 1, 'the exact old memo is back');
  // still works after a reload
  await page.reload();
  await waitDrawn(page);
  await page.waitForFunction(() => document.querySelectorAll('#text mark').length >= 2);
  assert.equal((await idbAll(page, 'passageMemos')).length, 3);
  await ctx.close();
  console.log('  upgrade from v4 turns per-code memos into one memo per passage', label);
}

// A database made by version 3 (projects, transcripts, codes and codings, none of the new fields).
async function upgradeFromV3(browser, url, label, origin, external) {
  const ctx = await browser.newContext();
  ctx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  const seed = await ctx.newPage();
  const seedUrl = url.startsWith('file:') ? 'file://' + fx('seed.html') : origin + '/test/fixtures/seed.html';
  await seed.goto(seedUrl);
  const text = CODING_TEXT;
  const [a, b] = off('The cost of parking is a worry.');
  await seed.evaluate(([text, a, b]) => new Promise((resolve, reject) => {
    const req = indexedDB.open('margin-qda', 3);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('projects', { keyPath: 'id' });
      db.createObjectStore('files', { keyPath: 'id' }).createIndex('projectId', 'projectId', { unique: false });
      db.createObjectStore('codes', { keyPath: 'id' }).createIndex('projectId', 'projectId', { unique: false });
      const cs = db.createObjectStore('codings', { keyPath: 'id' });
      cs.createIndex('projectId', 'projectId', { unique: false });
      cs.createIndex('fileId', 'fileId', { unique: false });
      cs.createIndex('codeId', 'codeId', { unique: false });
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(['projects', 'files', 'codes', 'codings'], 'readwrite');
      tx.objectStore('projects').put({ id: 'pv3', name: 'Version three project', created: '2026-12-10T00:00:00.000Z', modified: '2026-12-10T00:00:00.000Z' });
      tx.objectStore('files').put({ id: 'fv3', projectId: 'pv3', name: 'v3-interview.txt', text, words: 60, bytes: text.length, added: '2026-12-11T00:00:00.000Z' });
      tx.objectStore('codes').put({ id: 'kv3', projectId: 'pv3', name: 'Old code', created: '2026-12-11T00:00:00.000Z' });
      tx.objectStore('codings').put({ id: 'cv3', projectId: 'pv3', fileId: 'fv3', codeId: 'kv3', start: a, end: b, text: text.slice(a, b), created: '2026-12-11T00:00:00.000Z' });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }), [text, a, b]);
  await seed.close();
  const page = await ctx.newPage();
  await page.goto(url);
  await page.getByRole('button', { name: 'Open project Version three project' }).click();
  await page.locator('#files li .name', { hasText: 'v3-interview.txt' }).waitFor();
  await page.getByRole('button', { name: 'Read v3-interview.txt' }).click();
  await waitDrawn(page);
  await page.waitForFunction(() => document.querySelectorAll('#text mark').length === 1);
  assert.deepEqual(await codeRows(page), ['Old code=1 passage']);
  assert.equal(await page.locator('#text mark').textContent(), 'The cost of parking is a worry.');
  // an old code takes a parent and details; an old passage takes a memo
  await makeCode(page, 'Carried over');
  await page.getByRole('button', { name: 'Edit details of Old code' }).click();
  await page.locator('#ce-parent').selectOption({ label: 'Carried over' });
  await page.locator('#ce-desc').fill('Made before details existed.');
  await page.locator('#ce-save').click();
  await page.locator('#coding-msg').getByText('Details of "Old code" saved.').waitFor();
  await page.locator('#text mark').click();
  await page.locator('#passage-memos summary').click();
  await page.locator('#passage-memos textarea').fill('A memo on an old passage.');
  await page.getByRole('button', { name: 'Save memo on this passage' }).click();
  await page.locator('#coding-msg').getByText('Memo on the passage saved.').waitFor();
  await page.reload();
  await waitDrawn(page);
  await page.waitForFunction(() => document.querySelectorAll('#text mark').length === 1);
  assert.equal(await page.locator('#code-list ul[aria-label="Codes under Carried over"] > li .name').first().textContent(), 'Old code');
  assert.equal((await idbAll(page, 'passageMemos'))[0].memo, 'A memo on an old passage.');
  assert.equal((await idbAll(page, 'codings'))[0].memo, undefined);
  assert.equal((await idbAll(page, 'files'))[0].text, CODING_TEXT);
  await dbShape(page);
  await ctx.close();
  console.log('  upgrade from v3 keeps codes, passages and text, and takes new details', label);
}


// ---------- T06: save and open a complete project file ----------
// A project's content with ids replaced by what they point to, so two copies with different ids compare equal.
function projectContent(d) {
  const fileName = new Map(d.files.map(f => [f.id, f.name])), codeName = new Map(d.codes.map(c => [c.id, c.name]));
  const strip = (r) => { const o = Object.assign({}, r); delete o.id; delete o.projectId; return o; };
  const byKey = (a, b) => a.k < b.k ? -1 : a.k > b.k ? 1 : 0;
  return {
    project: strip(d.project),
    files: d.files.map(f => Object.assign(strip(f), { k: f.name })).sort(byKey),
    codes: d.codes.map(c => Object.assign(strip(c), { k: c.name, parentId: c.parentId == null ? c.parentId : codeName.get(c.parentId) })).sort(byKey),
    codings: d.codings.map(c => Object.assign(strip(c), { fileId: fileName.get(c.fileId), codeId: codeName.get(c.codeId),
      k: [fileName.get(c.fileId), codeName.get(c.codeId), c.start, c.end].join('|') })).sort(byKey),
    passageMemos: d.passageMemos.map(m => Object.assign(strip(m), { fileId: fileName.get(m.fileId),
      k: [fileName.get(m.fileId), m.start, m.end].join('|') })).sort(byKey),
  };
}
async function t06(browser, url, label, origin, external) {
  const sourceCtx = await browser.newContext();
  sourceCtx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  const source = await sourceCtx.newPage();
  await source.goto(url);
  const snapshot = await source.evaluate(async () => {
    const S = window.MarginStore;
    const s = S.createStore(S.idbBackend(), () => '2026-12-21T00:00:00.000Z');
    const project = (await s.create('Portable study')).project;
    const file = (await s.addFile(project.id, { name: 'one.txt', text: 'Alpha beta gamma. Delta epsilon.', words: 5, bytes: 30 })).file;
    await s.addFile(project.id, { name: 'two.txt', text: 'A second transcript. 🏠', words: 4, bytes: 25 });
    const parent = (await s.createCode(project.id, 'Parent')).code;
    const child = (await s.createCode(project.id, 'Child')).code;
    await s.updateCode(parent.id, { description: 'A description.', example: 'An example.', memo: 'A code memo.' });
    await s.updateCode(child.id, { parentId: parent.id });
    await s.addCodings(project.id, file.id, [parent.id, child.id], { start: 0, end: 5 });
    await s.setPassageMemo(project.id, file.id, 0, 5, 'Passage memo <script>window.__t06Pwned=2<\/script>');
    await s.setProjectMemo(project.id, 'Project memo <img src=x onerror="window.__t06Pwned=1">');
    return (await s.exportProject(project.id)).data;
  });
  await source.reload();
  await source.getByRole('button', { name: 'Open project Portable study' }).focus();
  await source.keyboard.press('Enter');
  await source.getByRole('heading', { name: 'Portable study' }).waitFor();
  await source.getByText('Project "Portable study" opened.').waitFor();   // focus moves to the heading just before this
  const downloadWait = source.waitForEvent('download');
  await source.locator('#nav-export').click();
  await source.getByRole('button', { name: 'Save project as a file' }).focus();
  await source.keyboard.press('Enter');
  const download = await downloadWait;
  assert.equal(download.suggestedFilename(), 'Portable study.margin.json');
  const portablePath = '/tmp/margin-t06-' + process.pid + '-' + (label === 'file://' ? 'file' : 'http') + '.json';
  await download.saveAs(portablePath);
  await source.getByText('Download started for "Portable study"').waitFor();
  assert.ok(!/file saved|project file saved/i.test(await source.locator('#save-msg').textContent()), 'a started download is not called saved');
  const json = fs.readFileSync(portablePath, 'utf8');
  const doc = JSON.parse(json);
  assert.equal(doc.format, 'margin-qda-project');
  assert.equal(doc.version, 1);
  const { aiLog, ...records } = snapshot;
  assert.deepEqual(aiLog, [], 'no AI was used in this project');   // so the file has no log and stays version 1, which older copies can open
  assert.ok(!('aiLog' in doc));
  assert.deepEqual(ProjectFile.decode(json).data, records, 'the downloaded file holds every source record');
  await sourceCtx.close();   // closing this browser profile clears its storage

  const restoredCtx = await browser.newContext();
  restoredCtx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  const restored = await restoredCtx.newPage();
  await restored.goto(url);
  await restored.getByText('You have no projects yet').waitFor();
  const openInput = restored.getByLabel('Open a saved project file');
  assert.equal(await openInput.getAttribute('type'), 'file');
  assert.ok((await openInput.getAttribute('accept')).includes('.json'));
  await openInput.setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{broken') });
  await restored.getByText('This file is not a marginQDA project file, or it is damaged. Nothing was opened. Choose a file made by Save project as a file.').waitFor();
  assert.equal(await openInput.getAttribute('aria-invalid'), 'true');
  assert.ok((await openInput.getAttribute('aria-describedby')).includes('project-file-err'));
  assert.ok(await focused(restored, '#project-file'));

  // The native file control opens with Enter; the operating-system chooser is intercepted by Playwright.
  const chooserWait = restored.waitForEvent('filechooser');
  await openInput.focus();
  await restored.keyboard.press('Enter');
  const chooser = await chooserWait;
  await chooser.setFiles(portablePath);
  await restored.locator('#project-open-confirm').waitFor({ state: 'visible' });
  assert.ok(await focusArrives(restored, '#project-open-h'));
  assert.equal(await restored.locator('#project-open-summary').textContent(),
    '"Portable study" has 2 transcripts, 2 codes, 1 coded passage, and 1 passage memo.');   // one passage with two codes counts once, as everywhere else
  assert.equal((await idbAll(restored, 'projects')).length, 0, 'reviewing the file saves nothing');
  await restored.keyboard.press('Escape');
  await restored.getByText('Cancelled. No project was opened.').waitFor();
  assert.equal(await restored.locator('#project-open-confirm').isVisible(), false);
  assert.equal((await idbAll(restored, 'projects')).length, 0);

  await openInput.setInputFiles(portablePath);
  await restored.locator('#project-open-confirm').waitFor({ state: 'visible' });
  await restored.getByRole('button', { name: 'Open project', exact: true }).focus();
  await restored.keyboard.press('Enter');
  await restored.getByText('Project "Portable study" opened from its file and saved in this browser.').waitFor();
  const newId = (await idbAll(restored, 'projects'))[0].id;
  assert.notEqual(newId, snapshot.project.id, 'an opened file becomes a new project with new ids');
  assert.ok(await focused(restored, '#open-btn-' + newId));
  const exportOf = (id) => restored.evaluate(async (id) => {
    const s = window.MarginStore.createStore(window.MarginStore.idbBackend());
    return (await s.exportProject(id)).data;
  }, id);
  const restoredData = await exportOf(newId);
  assert.deepEqual(projectContent(restoredData), projectContent(snapshot), 'every IndexedDB record is restored, links kept');

  await restored.getByRole('button', { name: 'Open project Portable study' }).focus();
  await restored.keyboard.press('Enter');
  await restored.getByRole('heading', { name: 'Portable study' }).waitFor();
  assert.equal(await restored.locator('#pmemo').inputValue(), snapshot.project.memo);
  await restored.locator('#files li').nth(1).waitFor();   // the list is drawn just after the heading
  assert.equal(await restored.locator('#files li').count(), 2);
  assert.equal(await restored.evaluate(() => window.__t06Pwned), undefined);
  await restored.getByRole('button', { name: 'Read one.txt' }).focus();
  await restored.keyboard.press('Enter');
  await waitDrawn(restored);
  assert.deepEqual(await codeRows(restored), ['Parent=1 passage', 'Child=1 passage']);
  assert.equal(await restored.locator('#code-list ul[aria-label="Codes under Parent"] > li .name').textContent(), 'Child');
  assert.equal(await restored.locator('#text mark').first().textContent(), 'Alpha');
  await restored.locator('#text mark').first().click();
  await restored.locator('#passage-panel').waitFor({ state: 'visible' });
  assert.equal(await restored.locator('#passage-list li').count(), 2);
  assert.equal(await restored.locator('#passage-memos textarea').inputValue(), snapshot.passageMemos[0].memo);
  assert.equal(await restored.evaluate(() => window.__t06Pwned), undefined, 'imported memo HTML never runs');
  await restored.keyboard.press('Escape');
  await restored.getByRole('button', { name: 'Edit details of Parent' }).click();
  assert.equal(await restored.locator('#ce-desc').inputValue(), 'A description.');
  assert.equal(await restored.locator('#ce-ex').inputValue(), 'An example.');
  assert.equal(await restored.locator('#ce-memo textarea').inputValue(), 'A code memo.');
  await restored.keyboard.press('Escape');
  await restored.reload();
  await waitDrawn(restored);
  assert.equal(await restored.locator('#text mark').first().textContent(), 'Alpha');
  assert.ok(!/Portable study|one\.txt/.test(await restored.title()), 'titles still contain no user text');

  await restored.getByRole('button', { name: 'Back to project' }).click();
  await restored.getByRole('button', { name: 'Back to all projects' }).click();
  await openInput.setInputFiles(portablePath);
  await restored.locator('#project-open-confirm').waitFor({ state: 'visible' });
  await restored.getByRole('button', { name: 'Open project', exact: true }).click();
  await restored.getByText('Project "Portable study (2)" opened from its file and saved in this browser. You already have a project called "Portable study", so this copy has a new name.').waitFor();
  assert.equal((await idbAll(restored, 'projects')).length, 2);
  assert.deepEqual(await exportOf(newId), restoredData, 'opening the file again changes nothing already here');
  await restoredCtx.close();

  // Force an abort after some puts. The one transaction must roll back every record.
  const atomicCtx = await browser.newContext();
  atomicCtx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  const atomic = await atomicCtx.newPage();
  await atomic.addInitScript(() => {
    const original = IDBObjectStore.prototype.put;
    let codingPuts = 0;
    IDBObjectStore.prototype.put = function (value) {
      if (value && value.codeId && value.fileId && ++codingPuts === 2) {   // the second coded passage
        IDBObjectStore.prototype.put = original;
        this.transaction.abort();
        return undefined;
      }
      return original.call(this, value);
    };
  });
  await atomic.goto(url);
  await atomic.getByLabel('Open a saved project file').setInputFiles(portablePath);
  await atomic.locator('#project-open-confirm').waitFor({ state: 'visible' });
  await atomic.getByRole('button', { name: 'Open project', exact: true }).click();
  await atomic.getByText('marginQDA could not open this project. Nothing was opened, and your other projects were not changed. Try a normal (not private) browser window.').first().waitFor();
  assert.ok(await focusArrives(atomic, '#project-file'), 'a failed open puts focus back on the file picker');
  for (const store of ['projects', 'files', 'codes', 'codings', 'passageMemos']) {
    assert.equal((await idbAll(atomic, store)).length, 0, store + ' rolled back completely');
  }
  await atomicCtx.close();
  fs.unlinkSync(portablePath);
  console.log('  T06 complete project file round trip, fresh profile, second copy and atomic rollback', label);
}

// ---------- T06b: delete one project and wipe all marginQDA data ----------
async function t06b(browser, url, label, origin, external) {
  // A clean profile: the counts below need to know exactly which projects exist.
  const wipeCtx = await browser.newContext();
  wipeCtx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  const page = await wipeCtx.newPage();
  await page.goto(url);

  async function makeComplete(p, name) {
    return p.evaluate(async (name) => {
      const S = window.MarginStore;
      const s = S.createStore(S.idbBackend(), () => '2026-12-21T00:00:00.000Z');
      const project = (await s.create(name)).project;
      const file = (await s.addFile(project.id, { name: 'evidence.txt', text: 'Alpha beta gamma. Delta epsilon.', words: 5, bytes: 30 })).file;
      const code = (await s.createCode(project.id, 'Theme')).code;
      await s.updateCode(code.id, { description: 'A description.', example: 'An example.', memo: 'A code memo.' });
      await s.addCodings(project.id, file.id, [code.id], { start: 0, end: 5 });
      await s.setPassageMemo(project.id, file.id, 0, 5, 'A passage memo.');
      await s.setProjectMemo(project.id, 'A project memo.');
      return (await s.exportProject(project.id)).data;
    }, name);
  }
  async function exported(p, id) {
    return p.evaluate(async (id) => {
      const s = window.MarginStore.createStore(window.MarginStore.idbBackend());
      return (await s.exportProject(id)).data;
    }, id);
  }

  const gone = await makeComplete(page, 'Delete me');
  const keep = await makeComplete(page, 'Keep me');
  await page.reload();
  await page.getByRole('button', { name: 'Open project Keep me' }).waitFor();

  // True if the page holds a memo typed but not saved (the same check that warns before the tab closes).
  const holdsDraft = p => p.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
  // Ask for the list of databases: opening one by name to look inside would create it again.
  const dbExists = p => p.evaluate(async () => (await indexedDB.databases()).some(d => d.name === 'margin-qda'));
  const inView = (p, sel) => p.locator(sel).evaluate(e => { const b = e.getBoundingClientRect(); return b.height > 0 && b.top >= 0 && b.bottom <= innerHeight; });
  const openFile = (p, d) => p.goto(url + '#project=' + d.project.id + '&file=' + d.files[0].id);
  // Leave an unsaved code memo behind in this tab, and an unsaved project memo in a second tab on the same project.
  await openFile(page, gone);
  await page.locator('#text').getByText('Alpha beta').first().waitFor();
  await page.getByRole('button', { name: /^Edit/ }).first().click();
  await page.locator('#ce-memo-text').fill('Unsaved code memo');
  assert.equal(await holdsDraft(page), true);
  await page.goto(url + '#');
  await page.getByRole('button', { name: 'Open project Keep me' }).waitFor();
  const side = await page.context().newPage();
  await openFile(side, gone);
  await side.locator('#text').getByText('Alpha beta').first().waitFor();
  await side.goto(url + '#project=' + gone.project.id);
  await side.locator('#pmemo').fill('Unsaved project memo');
  assert.equal(await holdsDraft(side), true);
  await page.bringToFront();

  // Escape backs out, the safe choice has focus, and review alone changes nothing.
  await page.getByRole('button', { name: 'Delete project Delete me' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Delete "Delete me"?' }).waitFor();
  assert.ok(await focused(page, '#delete-project-no'), 'project deletion focuses the safe choice');
  await page.keyboard.press('Escape');
  await page.locator('#list-msg').getByText('Kept "Delete me". Nothing was deleted.').waitFor();
  assert.deepEqual(await exported(page, gone.project.id), gone, 'cancelling changes no project record');

  // Confirm by keyboard. Every record goes, the other project is byte-for-byte unchanged, and reload stays deleted.
  await page.getByRole('button', { name: 'Delete project Delete me' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Yes, delete this project' }).focus();
  await page.keyboard.press('Enter');
  await page.locator('#list-msg').getByText('Project "Delete me" and all its work were deleted from marginQDA.').waitFor();
  assert.ok(await inView(page, '#list-msg'), 'the result shows on screen');
  assert.equal(await holdsDraft(page), false, 'unsaved memos of the deleted project are forgotten');
  assert.equal(await page.locator('#text').textContent(), '', 'no transcript text stays behind Home');
  await side.locator('#list-msg').getByText('was deleted in another marginQDA tab, so it was closed here').waitFor();
  assert.ok(await side.locator('#home').isVisible(), 'the other tab leaves the deleted project');
  assert.ok(!(await side.locator('body').textContent()).includes('Alpha beta'), 'the other tab keeps no research text');
  assert.equal(await holdsDraft(side), false, 'the other tab forgets its unsaved memo');
  assert.equal(await side.getByRole('button', { name: 'Open project Delete me' }).count(), 0);
  assert.equal(await side.getByRole('button', { name: 'Open project Keep me' }).count(), 1);
  await side.close();
  assert.ok(await focused(page, '#list-h'), 'focus goes to the project-list heading after deletion');
  assert.equal((await idbAll(page, 'projects')).some(p => p.id === gone.project.id), false);
  for (const store of ['files', 'codes', 'codings', 'passageMemos']) {
    const rows = await idbAll(page, store);
    assert.equal(rows.some(r => r.projectId === gone.project.id), false, store + ' has no record from the deleted project');
  }
  assert.deepEqual(await exported(page, keep.project.id), keep, 'the other project is exactly unchanged');
  await page.reload();
  await page.getByRole('button', { name: 'Open project Keep me' }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Open project Delete me' }).count(), 0, 'deleted project stays gone after reload');

  // The full wipe removes marginQDA's preference, not an unrelated key on the same origin.
  await page.evaluate(() => {
    localStorage.setItem('margin-qda-text-size', '5');
    localStorage.setItem('margin-e2e-unrelated', 'keep');
  });
  // A third tab is busy reading a project file when the wipe comes. It must not offer that research afterwards.
  const reading = await page.context().newPage();
  await reading.goto(url);
  await reading.evaluate(() => { const t = File.prototype.text; File.prototype.text = async function () { await new Promise(r => { window.letGo = r; }); return t.call(this); }; });
  await reading.locator('#project-file').setInputFiles({ name: 'copy.margin.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await reading.waitForFunction(() => window.letGo);
  const other = await page.context().newPage();
  await other.goto(url);
  await openFile(other, keep);
  await other.locator('#text').getByText('Alpha beta').first().waitFor();
  await page.bringToFront();
  await page.getByRole('button', { name: 'Remove all marginQDA data from this browser', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.locator('#remove-all-confirm').waitFor({ state: 'visible' });
  assert.ok(await focused(page, '#remove-all-no'), 'full wipe focuses the safe choice');
  assert.ok(await inView(page, '#remove-all-confirm-h'), 'the whole question shows');
  await page.locator('#remove-all-limits').getByText('Traces may stay on this computer or in its backups.').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#remove-all-msg').getByText('Cancelled. No marginQDA data was removed.').waitFor();
  assert.equal((await idbAll(page, 'projects')).length, 1, 'cancel leaves the project');
  assert.equal(await page.evaluate(() => localStorage.getItem('margin-qda-text-size')), '5', 'cancel leaves the preference');

  // Another marginQDA tab is open. Its versionchange handler must close its connection so deletion can finish.
  await page.getByRole('button', { name: 'Remove all marginQDA data from this browser', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Yes, remove all marginQDA data' }).focus();
  await page.keyboard.press('Enter');
  await page.locator('#list-msg').getByText('All marginQDA data kept here was removed.').waitFor();
  assert.ok(await inView(page, '#list-msg'), 'the result shows on screen');
  await other.locator('#list-msg').getByText('is being removed in another marginQDA tab').waitFor();
  await reading.waitForFunction(() => !window.letGo);   // the busy tab reloaded, which stops its work and empties its memory
  await reading.getByText('You have no projects yet').waitFor();
  assert.equal(await reading.locator('#project-open-confirm').isVisible(), false);
  await reading.close();
  assert.ok(!(await other.locator('body').textContent()).includes('Alpha beta'), 'the other tab keeps no transcript text');
  assert.ok(await focused(page, '#list-h'), 'focus goes to the empty project list after a wipe');
  // The reloaded tab has made a new, empty database by now. No old record may be in it.
  for (const store of ['projects', 'files', 'codes', 'codings', 'passageMemos']) {
    assert.equal((await idbAll(page, store)).length, 0, store + ' is empty after the wipe');
  }
  assert.equal(await page.evaluate(() => localStorage.getItem('margin-qda-text-size')), null, 'marginQDA preference is removed');
  assert.equal(await page.evaluate(() => localStorage.getItem('margin-e2e-unrelated')), 'keep', 'unrelated origin data is not cleared');
  for (const id of ['text', 'tag-quote', 'code-passages-h', 'code-edit-h', 'tip']) {
    assert.equal(await page.locator('#' + id).textContent(), '', id + ' keeps no research text after the wipe');
  }
  await page.reload();
  await page.getByText('You have no projects yet').waitFor();
  assert.equal((await idbAll(page, 'projects')).length, 0, 'nothing returns after reload');
  // The cleared tab still works without a reload, on the emptied screens.
  const fresh = await makeComplete(other, 'Fresh start');
  await openFile(other, fresh);
  await other.locator('#text').getByText('Alpha beta').first().waitFor();
  await other.locator('#code-list').getByText('Theme').first().waitFor();
  await other.getByRole('button', { name: /^Edit/ }).first().click();
  assert.equal(await other.locator('#ce-memo-text').inputValue(), 'A code memo.');
  await other.goto(url + '#');

  // A tab that will not let go holds the wipe up. The page says so where the person is looking, then finishes by itself.
  const holder = await page.context().newPage();
  await holder.goto(url);
  await holder.evaluate(() => new Promise((ok, no) => { const q = indexedDB.open('margin-qda'); q.onsuccess = () => { window.held = q.result; ok(); }; q.onerror = no; }));
  await page.bringToFront();
  await page.reload();
  await page.getByRole('button', { name: 'Open project Fresh start' }).waitFor();
  await page.locator('#remove-all').click();
  await page.locator('#remove-all-yes').click();
  await page.locator('#remove-all-msg').getByText('Waiting. Nothing has been removed yet.').waitFor();
  assert.ok(await inView(page, '#remove-all-msg'), 'the waiting message shows on screen');
  assert.ok(await focused(page, '#remove-all-msg'), 'focus stays with the waiting message');
  assert.equal(await holdsDraft(page), true, 'closing the page while it waits asks first');
  await holder.evaluate(() => window.held.close());
  await page.locator('#list-msg').getByText('All marginQDA data kept here was removed.').waitFor();
  assert.equal(await holdsDraft(page), false);
  assert.equal(await dbExists(page), false, 'the held-up wipe finished');

  // If the list cannot be redrawn after a delete went through, the page must not say that nothing was deleted.
  await makeComplete(page, 'Half told');
  await page.reload();
  await page.getByRole('button', { name: 'Delete project Half told' }).click();
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll = function (...a) { if (this.name === 'projects') { IDBObjectStore.prototype.getAll = original; throw new Error('list failed'); } return original.apply(this, a); };
  });
  await page.locator('#delete-project-yes').click();
  await page.locator('#list-msg').getByText('was deleted, but this page could not show the new list').waitFor();
  assert.equal((await idbAll(page, 'projects')).length, 0);
  await wipeCtx.close();

  // A browser that blocks site storage may also refuse the channel between tabs. The app still starts, in temporary mode.
  const blockedCtx = await browser.newContext();
  const blocked = await blockedCtx.newPage();
  await blocked.addInitScript(() => {
    window.BroadcastChannel = function () { throw new DOMException('blocked', 'SecurityError'); };
    Object.defineProperty(window, 'indexedDB', { get() { throw new Error('blocked'); } });
  });
  await blocked.goto(url);
  await blocked.getByText('will not let marginQDA keep projects').waitFor();
  await blockedCtx.close();

  // Force an abort after one cascade delete. The transaction must roll every record back.
  const atomicCtx = await browser.newContext();
  atomicCtx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  const atomic = await atomicCtx.newPage();
  await atomic.addInitScript(() => {
    const original = IDBObjectStore.prototype.delete;
    let deletes = 0;
    IDBObjectStore.prototype.delete = function (key) {
      if (window.__armDeleteAbort && ['files', 'codes', 'codings', 'passageMemos'].includes(this.name) && ++deletes === 2) {
        IDBObjectStore.prototype.delete = original;
        window.__armDeleteAbort = false;
        this.transaction.abort();
        return undefined;
      }
      return original.call(this, key);
    };
  });
  await atomic.goto(url);
  const atomicData = await makeComplete(atomic, 'Atomic delete');
  await atomic.reload();
  await atomic.getByRole('button', { name: 'Delete project Atomic delete' }).click();
  await atomic.evaluate(() => { window.__armDeleteAbort = true; });
  await atomic.getByRole('button', { name: 'Yes, delete this project' }).click();
  await atomic.locator('#delete-project-msg').getByText('Nothing was deleted. Try again.').waitFor();
  assert.deepEqual(await exported(atomic, atomicData.project.id), atomicData, 'an aborted cascade rolls back every store');
  await atomicCtx.close();
  console.log('  T06b project deletion, full wipe, reload, second tab and atomic rollback', label);
}

function wavSeconds(seconds) {
  const rate = 8000, samples = seconds * rate, b = Buffer.alloc(44 + samples);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34);
  b.write('data', 36); b.writeUInt32LE(samples, 40); b.fill(128, 44);
  return b;
}

// A Blob cannot be passed out of the page, so read the first stored recording's size inside it.
const storedBlobSize = page => page.evaluate(() => new Promise((res, rej) => {
  const open = indexedDB.open('margin-qda');
  open.onerror = () => rej(open.error);
  open.onsuccess = () => {
    const get = open.result.transaction('files').objectStore('files').getAll();
    get.onsuccess = async () => { open.result.close(); res((await get.result[0].blob.arrayBuffer()).byteLength); };
    get.onerror = () => { open.result.close(); rej(get.error); };
  };
}));

async function t10(browser, url, label, origin, external) {
  const ctx = await browser.newContext();
  ctx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  const page = await ctx.newPage();
  await page.goto(url);
  await page.getByLabel('Project name').fill('Recorded study');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Open project Recorded study' }).click();
  await page.getByText('Project "Recorded study" opened.').waitFor();   // the picker does nothing until the project is open
  await page.getByLabel('Add a recording').setInputFiles({ name: 'interview.wav', mimeType: 'audio/wav', buffer: wavSeconds(45) });
  await page.getByText('Added the recording "interview.wav".').waitFor();
  await page.getByRole('button', { name: 'Play and code interview.wav' }).focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.getElementById('audio-player').readyState >= 1);
  assert.equal(await page.title(), 'Playing a recording \u2013 marginQDA');
  assert.ok(!/interview|Recorded study/.test(await page.title()));
  assert.equal(await page.locator('#audio-player').getAttribute('controls'), '');
  assert.equal(await page.locator('#video-player').isVisible(), false);
  // Nothing is filled in ahead of time. A start past an old end is not an error while the person is still working.
  assert.equal(await page.getByLabel('Start time').inputValue() + await page.getByLabel('End time').inputValue(), '');
  await page.getByLabel('End time').fill('0:05');
  await page.locator('#audio-player').evaluate(p => { p.currentTime = 7.26; });
  await page.getByRole('button', { name: 'Use current time as start' }).click();
  assert.equal(await page.getByLabel('Start time').inputValue(), '0:07.3');
  assert.equal(await page.getByLabel('End time').getAttribute('aria-invalid'), null);
  await page.locator('#pick-live').getByText('The end time must be after the start time.').waitFor();
  // "1.30" could mean 1:30. The error is beside its box and tied to it.
  await page.getByLabel('Start time').fill('1.30');
  await page.getByLabel('Start time').press('Tab');
  assert.ok((await page.getByLabel('Start time').getAttribute('aria-describedby')).includes('time-start-err'));
  await page.locator('#time-start-err').getByText('with a colon').waitFor();
  // Enter with the other time missing: the problem is beside the empty box, and it stays there after focus moves to it.
  await page.getByLabel('End time').fill('');
  await page.getByLabel('Start time').fill('0:10');
  await page.getByLabel('Start time').press('Enter');
  assert.ok(await page.getByLabel('End time').evaluate(e => e === document.activeElement));
  await page.waitForTimeout(100);
  assert.equal(await page.getByLabel('End time').getAttribute('aria-invalid'), 'true');
  assert.ok((await page.locator('#time-end-err').textContent()).includes('Type the end time'));
  // The same for an end before the start.
  await page.getByLabel('End time').fill('0:05');
  await page.getByLabel('Start time').fill('0:12');
  await page.getByLabel('Start time').press('Enter');
  await page.waitForTimeout(100);
  assert.equal(await page.getByLabel('End time').getAttribute('aria-invalid'), 'true');
  assert.ok((await page.locator('#time-end-err').textContent()).includes('must be after the start time'));
  await page.getByLabel('Start time').fill('10');
  await page.getByLabel('End time').fill('0:40');
  await page.getByLabel('End time').press('Enter');
  await page.locator('#tag-form').waitFor({ state: 'visible' });
  await page.getByLabel('Or make a new code').fill('Home');
  await page.locator('#tag-form').getByRole('button', { name: 'Add code', exact: true }).click();
  await page.locator('#tag-form').getByText('Code "Home" added and selected.').waitFor();   // focus goes back to the name box first
  await page.getByRole('button', { name: 'Apply codes' }).focus();
  await page.keyboard.press('Enter');
  await page.locator('#coding-msg').getByText('Coded 0:10 to 0:40 with Home.').waitFor();
  await page.locator('#media-codings').getByText('0:10 to 0:40 (30 seconds)').waitFor();
  await page.getByRole('button', { name: 'View codes and memo for 0:10 to 0:40 (30 seconds)' }).focus();
  await page.keyboard.press('Enter');
  await page.locator('#passage-memos summary').click();
  await page.getByRole('textbox', { name: 'Memo on this stretch of time' }).fill('A memo on these 30 seconds.');
  await page.getByRole('button', { name: 'Save memo on this stretch of time' }).focus();
  await page.keyboard.press('Enter');
  await page.locator('#coding-msg').getByText('Memo on this stretch of time saved.').waitFor();
  await page.getByRole('button', { name: 'Undo: Saved the memo on this stretch of time.' }).focus();
  await page.keyboard.press('Enter');
  await page.locator('#coding-msg').getByText('Undone. The memo on this stretch of time is back as it was.').waitFor();
  assert.equal(await page.getByRole('textbox', { name: 'Memo on this stretch of time' }).inputValue(), '');
  await page.getByRole('textbox', { name: 'Memo on this stretch of time' }).fill('A memo on these 30 seconds.');   // Undo emptied the box: type it again
  await page.getByRole('button', { name: 'Save memo on this stretch of time' }).focus();
  await page.keyboard.press('Enter');
  await page.locator('#coding-msg').getByText('Memo on this stretch of time saved.').waitFor();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Play this stretch, 0:10 to 0:40 (30 seconds)' }).focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.getElementById('audio-player').currentTime > 10.1);
  await page.locator('#audio-player').evaluate(p => p.pause());
  await page.getByRole('button', { name: 'Use current time as end' }).focus();
  await page.keyboard.press('Enter');
  assert.ok(Number((await page.getByLabel('End time').inputValue()).split(':').pop()) > 10);

  // Steve's acceptance check: 30 seconds coded, then reload, and it is still there.
  await page.reload();
  await page.locator('#media-codings').getByText('0:10 to 0:40 (30 seconds)').waitFor();
  const files = await idbAll(page, 'files');
  const codings = await idbAll(page, 'codings');
  assert.equal(files[0].kind, 'audio');
  assert.equal(await storedBlobSize(page), wavSeconds(45).length);
  assert.equal(codings[0].start, 10);
  assert.equal(codings[0].end, 40);
  await page.getByRole('button', { name: 'View codes and memo for 0:10 to 0:40 (30 seconds)' }).focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.getByRole('textbox', { name: 'Memo on this stretch of time' }).inputValue(), 'A memo on these 30 seconds.');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByLabel('Start time').fill('40');
  await page.getByLabel('End time').fill('10');
  await page.getByRole('button', { name: 'Code this stretch of time' }).click();
  await page.locator('#time-end-err').getByText('The end time must be after the start time').waitFor();
  assert.equal(await page.getByLabel('End time').getAttribute('aria-invalid'), 'true');
  assert.ok(await page.getByLabel('End time').evaluate(e => e === document.activeElement));
  await page.getByLabel('Start time').fill('50');
  await page.getByLabel('End time').fill('55');
  await page.getByRole('button', { name: 'Code this stretch of time' }).click();
  assert.equal(await page.getByLabel('Start time').getAttribute('aria-invalid'), 'true');
  assert.ok(await page.getByLabel('Start time').evaluate(e => e === document.activeElement));

  // A saved media project includes the original bytes, not only its coding records.
  await page.getByRole('button', { name: 'Back to project' }).click();
  const downloading = page.waitForEvent('download');
  await page.locator('#nav-export').click();
  await page.getByRole('button', { name: 'Save project as a file' }).click();
  const download = await downloading;
  const saved = fs.readFileSync(await download.path());
  const doc = JSON.parse(saved.toString('utf8'));
  assert.equal(doc.version, 2);
  assert.equal(Buffer.from(doc.files[0].data, 'base64').length, wavSeconds(45).length);
  await page.getByRole('button', { name: 'Back to all projects' }).click();
  await page.getByLabel('Open a saved project file').setInputFiles({ name: 'recorded.margin.json', mimeType: 'application/json', buffer: saved });
  await page.locator('#project-open-summary').getByText('0 transcripts and 1 recording').waitFor();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await page.getByRole('button', { name: 'Open project Recorded study (2)' }).click();
  await page.getByRole('button', { name: 'Play and code interview.wav' }).click();
  await page.locator('#media-codings').getByText('0:10 to 0:40 (30 seconds)').waitFor();
  await page.waitForFunction(() => document.getElementById('audio-player').readyState >= 1);
  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.getByText('Project "Recorded study (2)" opened.').waitFor();

  // A real video, recorded in this browser. A playlist with a recording's name is refused.
  const clip = Buffer.from(await page.evaluate(async () => {
    const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = 160; c.height = 90;
    const draw = setInterval(() => { x.fillStyle = '#' + Math.floor(Math.random() * 4095).toString(16).padStart(3, '0'); x.fillRect(0, 0, 160, 90); }, 50);
    const rec = new MediaRecorder(c.captureStream(20), { mimeType: 'video/webm;codecs=vp8' }), parts = [];
    rec.ondataavailable = ev => parts.push(ev.data);
    rec.start(200);
    await new Promise(r => setTimeout(r, 2500));
    await new Promise(r => { rec.onstop = r; rec.stop(); });
    clearInterval(draw);
    return Array.from(new Uint8Array(await new Blob(parts).arrayBuffer()));
  }));
  await page.getByLabel('Add a recording').setInputFiles([
    { name: 'clip.webm', mimeType: 'video/webm', buffer: clip },
    { name: 'list.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('#EXTM3U\n#EXTINF:5,\n/secret.ts\n') }]);
  await page.locator('#media-msgs').getByText('"list.mp3" is a playlist, not a recording').waitFor();
  await page.getByRole('button', { name: 'Play and code clip.webm' }).click();
  await page.waitForFunction(() => document.getElementById('video-player').readyState >= 1);
  await page.getByLabel('Start time').fill('0:00.5');
  await page.getByLabel('End time').click();
  await page.keyboard.type('0:01.5');
  // One real mouse press on Tag, straight from the End box, must open the panel even though the lines above it change.
  await page.locator('#tag-btn').scrollIntoViewIfNeeded();   // a mouse cannot press what is below the edge of the screen
  const tagBox = await page.locator('#tag-btn').boundingBox();
  await page.mouse.move(tagBox.x + tagBox.width / 2, tagBox.y + 6);
  await page.mouse.down(); await page.waitForTimeout(120); await page.mouse.up();
  await page.locator('#tag-form').waitFor({ state: 'visible' });
  await page.locator('#tag-list label', { hasText: 'Home' }).click();
  await page.getByRole('button', { name: 'Apply codes' }).click();
  await page.getByRole('button', { name: 'Play this stretch, 0:00.5 to 0:01.5 (1 second)' }).click();
  await page.locator('#coding-msg').getByText('Paused at 0:01.5, the end of the stretch.').waitFor();
  const stopped = await page.locator('#video-player').evaluate(v => [v.paused, v.currentTime]);
  assert.ok(stopped[0] && stopped[1] >= 1.4 && stopped[1] < 1.75, 'stops at the end of the stretch: ' + stopped);

  // Deleting the project, and then everything, takes the recordings too. A second tab lets go of the video it had open.
  const side = await ctx.newPage();
  await side.goto(page.url());
  await side.waitForFunction(() => document.getElementById('video-player').readyState >= 1);
  await page.getByRole('button', { name: 'Back to project' }).click();
  await page.getByRole('button', { name: 'Back to all projects' }).click();
  await page.getByRole('button', { name: 'Delete project Recorded study (2)' }).click();
  await page.getByRole('button', { name: 'Yes, delete this project' }).click();
  await page.locator('#list-msg').getByText('Project "Recorded study (2)" and all its work were deleted').waitFor();
  await side.locator('#list-msg').getByText('was deleted in another marginQDA tab').waitFor();
  assert.equal(await side.locator('#video-player').evaluate(v => v.hasAttribute('src') || v.readyState > 0), false, 'the other tab holds no video');
  assert.deepEqual((await page.evaluate(() => window.MarginStore.createStore(window.MarginStore.idbBackend()).list())).map(p => p.name), ['Recorded study']);
  await page.locator('#remove-all').click();
  await page.locator('#remove-all-yes').click();
  await page.locator('#list-msg').getByText('All marginQDA data kept here was removed.').waitFor();
  await side.close();
  await page.reload();
  await page.getByText('You have no projects yet').waitFor();
  assert.equal((await idbAll(page, 'files')).length, 0);
  await ctx.close();
  console.log('  T10 audio playback, 30-second coding, memo, reload, project-file round trip, video, delete and wipe', label);
}

async function run(url, label, origin) {
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const external = [];
  ctx.on('request', r => { if (!isLocal(r.url(), origin)) external.push(r.url()); });
  await page.goto(url);
  await page.getByLabel('Project name').fill('Teacher interviews');
  await page.keyboard.press('Enter');                       // keyboard only
  await page.getByText('Project "Teacher interviews" created and saved.').waitFor();
  assert.equal(await page.getByRole('status').textContent(), 'Project "Teacher interviews" created and saved.');
  await page.reload();
  await page.locator('li .name', { hasText: 'Teacher interviews' }).waitFor();
  // empty-name error is next to the field and linked
  await page.getByLabel('Project name').fill(''); await page.keyboard.press('Enter');
  await page.locator('#new-name-err', { hasText: 'Problem: Please type a name for the project.' }).waitFor();   // the message line says it too, a moment later
  await page.locator('#status', { hasText: 'Problem: Please type a name for the project.' }).waitFor();
  assert.equal(await page.getByLabel('Project name').getAttribute('aria-invalid'), 'true');
  assert.ok((await page.getByLabel('Project name').getAttribute('aria-describedby')).includes('new-name-err'));
  // Escape cancels a rename
  await page.getByRole('button', { name: 'Rename project Teacher interviews' }).click();
  await page.getByLabel('New name for "Teacher interviews"').waitFor();
  await page.keyboard.press('Escape'); await page.getByText('Rename canceled.').waitFor();
  await page.getByRole('button', { name: 'Rename project Teacher interviews' }).waitFor();
  // same-name rename says unchanged
  await page.getByRole('button', { name: 'Rename project Teacher interviews' }).click();
  await page.getByLabel('New name for "Teacher interviews"').waitFor();
  await page.keyboard.press('Enter');
  await page.getByText('Name unchanged.').waitFor();
  // rename by keyboard
  await page.getByRole('button', { name: 'Rename project Teacher interviews' }).focus();
  await page.keyboard.press('Enter');
  assert.ok(await page.getByLabel('New name for "Teacher interviews"').evaluate(e => e === document.activeElement), 'rename input focused');
  await page.keyboard.type('Class study'); await page.keyboard.press('Enter');
  await page.getByText('Project renamed to "Class study".').waitFor();
  // empty name error
  await page.getByLabel('Project name').fill(' '); await page.keyboard.press('Enter');
  await page.getByText('Please type a name for the project.').waitFor();
  await page.reload();
  await page.locator('li .name', { hasText: 'Class study' }).waitFor();
  
  // double submit makes one project
  await page.getByLabel('Project name').fill('Race');
  await page.evaluate(() => { const f = document.getElementById('new-form'); f.requestSubmit(); f.requestSubmit(); });
  await page.getByText('Project "Race" created and saved.').waitFor();
  assert.equal(await page.locator('li .name', { hasText: /^Race$/ }).count(), 1);
  await page.reload(); await page.locator('li .name', { hasText: 'Race' }).waitFor();
  assert.equal(await page.locator('li .name', { hasText: /^Race$/ }).count(), 1);
  // new page in same context (as if tab closed and reopened)
  await page.close();
  const p2 = await ctx.newPage(); await p2.goto(url);
  await p2.locator('li .name', { hasText: 'Class study' }).waitFor();
  await t02(p2, url, label, ctx);
  await t09(p2, url, label);
  await t03(p2, url, label, origin);
  await t05(p2, url, label);
  await t06(browser, url, label, origin, external);
  await t08(browser, url, label, origin, external, isLocal);
  await t06b(browser, url, label, origin, external);
  await t07(browser, url, label, origin, external, isLocal);
  await t10(browser, url, label, origin, external);
  await t11(browser, url, label, origin, external, isLocal);
  await t11fixes(browser, url, label, origin, external, isLocal);
  await t12(browser, url, label, origin, external, isLocal);
  await t13(browser, url, label, origin, external, isLocal);
  await t14(browser, url, label, origin, external, isLocal);
  await t15(browser, url, label, origin, external, isLocal);
  await t11b(browser, url, label, origin, external, isLocal);
  await t27(browser, url, label, origin, external, isLocal);
  await t10b(browser, url, label, origin, external, isLocal);
  await t17(browser, url, label, origin, external, isLocal);
  await t25(browser, url, label, origin, external, isLocal);
  await t26(browser, url, label, origin, external, isLocal);
  await t16b(browser, url, label, origin, external, isLocal);
  await t18.e2eStart(browser, url, label);
  await t19(browser, url, label, origin, external, isLocal);
  await require('./e2e-video.js')(browser, url, label, origin, external, isLocal);
  if (origin) await t18.e2eSite(browser);
  assert.equal(external.length, 0, 'network requests: ' + external);
  // storage blocked: warns, never says "saved"
  const p3 = await ctx.newPage();
  await p3.addInitScript(() => { Object.defineProperty(window, 'indexedDB', { get() { throw new Error('blocked'); } }); });
  await p3.goto(url);
  await p3.getByText('will not let marginQDA keep projects').waitFor();
  await p3.getByLabel('Project name').fill('Temp'); await p3.keyboard.press('Enter');
  await p3.getByText('created, but it will be lost when you close this page').waitFor();
  assert.ok(!/created and saved/.test(await p3.getByRole('status').textContent()));
  assert.ok(!/saved/i.test(await p3.getByRole('status').textContent()), 'memory-only mode never says saved');
  await p3.getByLabel('Project name').fill('Temp two'); await p3.keyboard.press('Enter');
  await p3.getByText('Project "Temp two" created, but').waitFor();
  assert.ok(!/saved|Problem/i.test(await p3.getByRole('status').textContent()));
  await p3.getByRole('button', { name: 'Remove all marginQDA data from this browser', exact: true }).click();
  await p3.getByRole('button', { name: 'Yes, remove all marginQDA data', exact: true }).click();
  await p3.getByText('marginQDA could not remove browser storage.').waitFor();
  await p3.getByRole('button', { name: 'Open project Temp two' }).waitFor();
  assert.ok(!/All marginQDA data was removed/.test(await p3.locator('#remove-all-msg').textContent()), 'a failed persistent wipe never claims success');
  await upgradeFromV1(browser, url, label, origin, external);
  await upgradeFromV2(browser, url, label, origin, external);
  await upgradeFromV3(browser, url, label, origin, external);
  await upgradeFromV4(browser, url, label, origin, external);
  await upgradeFromV5(browser, url, label, origin, external);
  assert.equal(external.length, 0, 'network requests: ' + external);
  await browser.close();
  console.log('PASS', label);
}

setTimeout(() => { console.error('FAIL the browser test took more than 9 minutes'); process.exit(1); }, 9 * 60000).unref();
(async () => {
  const only = process.argv[2];   // "file" or "http" runs one origin, so the two can run side by side
  if (only !== 'http') await run('file://' + path.join(root, 'index.html'), 'file://', null);
  if (only === 'file') return;
  const srv = http.createServer((q, s) => {
    const rel = q.url === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0]);
    const f = path.resolve(root, '.' + path.sep + rel);
    if (rel.split(/[\\/]/).includes('..') || !f.startsWith(root + path.sep)) { s.writeHead(403); s.end(); return; }
    fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); s.end(); } else { s.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html' }); s.end(d); } });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + srv.address().port;
  // the test server must refuse paths that climb out of the app folder
  const code = await new Promise(r => http.get({ host: '127.0.0.1', port: srv.address().port, path: '/../package.json' }, res => { res.resume(); r(res.statusCode); }));
  assert.equal(code, 403, 'server refuses ..');
  await run(origin + '/', 'http://', origin);
  srv.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
