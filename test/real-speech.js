// SPDX-License-Identifier: AGPL-3.0-only
// The real thing, not part of the e2e run: a real speech model, the real engine, a real recording.
// Needs the internet: the model is downloaded through the app's own screen, then the browser is taken offline.
//
//   node test/real-speech.js file|http gpu|cpu tiny|base|small|turbo ../../test-data/sample-interview-audio.m4a [words.txt]
//
// Fails when fewer than 90% of the expected words are in the transcript, in order. Without words.txt the expected
// words are those of sample-interview-audio.m4a. The video stops earlier, so give it a words file of its own.
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs'), path = require('path'), http = require('http');
const root = path.join(__dirname, '..');

const SAMPLE = `This is a made up interview for testing marginQDA. No real person is speaking. Question 1. How did you decide to go
back to school? I had been teaching for about 15 years and I felt stuck. My daughter was starting college and I thought, why not
me too? Question 2. What was the hardest part of the first year? Honestly, it was the cost. I kept a second job at the library on
weekends. I would get home at 9 at night and then open my books. Question 3. Who helped you keep going? My sister called me every
Sunday. She never asked about grades. She asked if I was sleeping. That mattered more than anything. Question 4. What would you
tell someone starting now? Ask for help early. I waited until I was behind. The people in the writing center were kind, and I wish
I had met them in the first week. Thank you! That is the end of this made up interview.`;

const NUMBERS = { one: '1', two: '2', three: '3', four: '4', five: '5', nine: '9', fifteen: '15' };
const words = s => s.toLowerCase().replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean).map(w => NUMBERS[w] || w);
// How many of the expected words are there, in order.
function found(want, got) {
  let row = new Array(got.length + 1).fill(0);
  for (const w of want) {
    const next = [0];
    for (let j = 1; j <= got.length; j++) next[j] = w === got[j - 1] ? row[j - 1] + 1 : Math.max(row[j], next[j - 1]);
    row = next;
  }
  return row[got.length];
}

const [mode, device, model, clip, ref] = process.argv.slice(2);
if (!/^(file|http)$/.test(mode) || !/^(gpu|cpu)$/.test(device) || !model || !clip) {
  console.error('Use: node test/real-speech.js file|http gpu|cpu modelId clip [words.txt]');
  process.exit(2);
}
setTimeout(() => { console.error('FAIL it took more than 9 minutes'); process.exit(1); }, 9 * 60000).unref();

(async () => {
  let url = 'file://' + path.join(root, 'index.html'), server;
  if (mode === 'http') {
    server = http.createServer((q, s) => {
      const rel = q.url === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0]);
      const f = path.resolve(root, '.' + path.sep + rel);
      if (!f.startsWith(root + path.sep)) { s.writeHead(403); s.end(); return; }
      fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); s.end(); } else { s.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html' }); s.end(d); } });
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    url = 'http://127.0.0.1:' + server.address().port + '/';
  }
  const browser = await chromium.launch(Object.assign({ args: ['--enable-unsafe-webgpu'] }, process.env.CHROME ? { executablePath: process.env.CHROME } : {}));
  const context = await browser.newContext();
  const hosts = new Set();
  let offline = false;
  context.on('request', r => {
    const u = new URL(r.url());
    if (u.protocol === 'http:' || u.protocol === 'https:') { hosts.add(u.hostname); assert.ok(!offline, 'a request after going offline: ' + r.url()); }
  });
  if (device === 'cpu') await context.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }));
  const page = await context.newPage();
  page.on('pageerror', e => console.error('page error:', e.message));
  await page.goto(url);
  await page.getByLabel('Project name').fill('Real run');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Open project Real run' }).click();
  await page.getByText('Project "Real run" opened.').waitFor();

  async function transcribe(file) {
    await page.getByLabel('Add a recording').setInputFiles(file);
    const name = path.basename(file.name || file);
    await page.getByRole('button', { name: 'Play and code ' + name }).click();
    await page.locator('#tx-start').click();
    await page.locator('#tx-m-' + model).check();
    console.log('button:', await page.locator('#tx-go').textContent());
    const began = Date.now();
    await page.locator('#tx-go').click();
    await page.locator('#job-close').waitFor({ state: 'visible', timeout: 8 * 60000 });
    return { said: await page.locator('#job-text').textContent(), seconds: (Date.now() - began) / 1000 };
  }

  // First a second of tone: it brings the download, and loads the engine files, while there is internet.
  const tone = Buffer.alloc(44 + 8000);
  tone.write('RIFF', 0); tone.writeUInt32LE(36 + 8000, 4); tone.write('WAVEfmt ', 8); tone.writeUInt32LE(16, 16); tone.writeUInt16LE(1, 20);
  tone.writeUInt16LE(1, 22); tone.writeUInt32LE(8000, 24); tone.writeUInt32LE(8000, 28); tone.writeUInt16LE(1, 32); tone.writeUInt16LE(8, 34);
  tone.write('data', 36); tone.writeUInt32LE(8000, 40);
  for (let i = 0; i < 8000; i++) tone[44 + i] = 128 + Math.round(40 * Math.sin(i / 5));
  const first = await transcribe({ name: 'tone.wav', mimeType: 'audio/wav', buffer: tone });
  console.log('download and first run: ' + first.seconds.toFixed(1) + ' s. ' + first.said);
  console.log('hosts asked: ' + [...hosts].filter(h => h !== '127.0.0.1').join(', '));
  [...hosts].forEach(h => assert.ok(h === '127.0.0.1' || h === 'huggingface.co' || h.endsWith('.hf.co'), 'an unexpected host: ' + h));
  await page.locator('#job-close').click();
  await page.locator('#back-project').click();
  await page.getByText('Project "Real run" opened.').waitFor();

  await context.setOffline(true);
  offline = true;
  console.log('now offline');
  const run = await transcribe(path.resolve(clip));
  console.log(run.said);
  await page.locator('#job-open').click();
  await page.locator('#text .line').first().waitFor();
  const lines = await page.evaluate(() => [...document.querySelectorAll('#text .line')].map(l => l.firstChild.getAttribute('data-t') + '  ' + l.querySelector('p').textContent));
  const info = await page.evaluate(() => ({ audio: document.getElementById('audio-player').duration || document.getElementById('video-player').duration,
    speeds: localStorage.getItem('margin-qda-speed') }));
  console.log(lines.join('\n'));
  const want = words(ref ? fs.readFileSync(ref, 'utf8') : SAMPLE);
  const got = words(lines.map(l => l.replace(/^\S+\s+/, '')).join(' '));
  const share = found(want, got) / want.length;
  const speed = JSON.parse(info.speeds)[model + ':' + device];
  console.log(mode + ' ' + device + ' ' + model + ': audio ' + (info.audio || 0).toFixed(0) + ' s, ' + run.seconds.toFixed(1) + ' s from click to transcript, engine speed ' +
    speed + 'x, ' + (100 * share).toFixed(1) + '% of ' + want.length + ' expected words');
  assert.ok(speed, 'it ran the way that was asked for (' + device + ')');
  await browser.close();
  if (server) server.close();
  assert.ok(share >= 0.9, 'fewer than 90% of the expected words');
  console.log('PASS');
  process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
