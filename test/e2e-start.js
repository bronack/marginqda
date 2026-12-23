// SPDX-License-Identifier: AGPL-3.0-only
// T18: the practice project and the how-to page, by keyboard; and the folder for the website, opened with the server switched off. Run by e2e.js.
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { execFileSync } = require('child_process');

async function e2eStart(browser, url, label) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }), page = await ctx.newPage(), asked = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => { throw e; });
  ctx.on('request', r => { if (/^https?:/.test(r.url()) && !r.url().startsWith(url)) asked.push(r.url()); });
  await page.goto(url);
  const go = page.getByRole('button', { name: 'Add the practice project' });
  await go.focus(); await page.keyboard.press('Enter');
  await page.locator('#status', { hasText: 'The practice project is in your list, as "Practice project: a community garden".' }).waitFor();
  await page.waitForFunction(() => /^open-btn-/.test(document.activeElement.id));
  await page.keyboard.press('Enter');
  await page.locator('#files li', { hasText: 'Interview 1 (made up).txt' }).waitFor();
  assert.equal(await page.locator('#files li').count(), 2);
  await page.goto(url);
  await go.click();
  await page.locator('#status', { hasText: 'as "Practice project: a community garden (2)"' }).waitFor();
  assert.equal(await page.locator('#list > li').count(), 2, 'a second copy never replaces the first');

  const tab = ctx.waitForEvent('page');
  await page.getByRole('link', { name: /How to use marginQDA/ }).focus(); await page.keyboard.press('Enter');
  const how = await tab;
  await how.getByRole('heading', { level: 1, name: 'How to use marginQDA' }).waitFor();
  await how.setViewportSize({ width: 320, height: 640 });
  assert.ok(await how.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll on a phone');
  // every step names things that are really on marginQDA's screens
  const names = await how.evaluate(() => [...document.querySelectorAll('#first + p + ol strong, #own + ol strong, #safe ~ p strong, #after + ol strong')].map(e => e.textContent));
  const screen = await page.evaluate(() => document.body.textContent), extra = ['Open', 'Read', 'Ollama', 'Allow', 'Set up Ollama'];
  assert.ok(names.length > 15); assert.deepEqual(names.filter(n => !extra.includes(n) && !screen.includes(n)), []);
  await how.getByRole('link', { name: 'Open marginQDA' }).first().click();
  await how.locator('#list > li').first().waitFor();
  assert.deepEqual(asked, [], 'nothing went to another website');

  // a copy without sample.js says so, and works on
  const broken = await ctx.newPage();
  await broken.route(/sample\.js/, r => r.abort());
  await broken.goto(url); await broken.getByRole('button', { name: 'Add the practice project' }).click();
  await broken.locator('#sample-err', { hasText: 'could not open the practice project' }).waitFor();
  await ctx.close();
  console.log('  T18 practice project and how-to page by keyboard ' + label);
}

async function e2eSite(browser) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'margin-site-')), site = path.join(tmp, 'site'), T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
  execFileSync('node', [path.join(__dirname, '../tools/publish.js'), site]);
  const make = () => http.createServer((q, r) => { const u = q.url.split('?')[0], f = path.join(site, path.normalize(u === '/' ? '/index.html' : u)); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': T[path.extname(f)] || 'text/plain' }); r.end(d || ''); }); });
  let srv = make(); await new Promise(r => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port, at = 'http://127.0.0.1:' + port + '/';
  const stop = () => { srv.closeAllConnections(); return new Promise(r => srv.close(r)); };
  const ctx = await browser.newContext(), page = await ctx.newPage(); page.setDefaultTimeout(20000);
  try {
    await page.goto(at); await page.locator('#offline-note', { hasText: 'also opens without internet' }).waitFor();
    await stop();   // the very first visit already works without the server
    await page.getByRole('button', { name: 'Add the practice project' }).click(); await page.locator('#status', { hasText: 'The practice project is in your list' }).waitFor();
    await page.goto('about:blank');
    await page.goto(at); await page.getByRole('button', { name: 'Add the practice project' }).click();
    await page.locator('#status', { hasText: 'The practice project is in your list' }).waitFor();
    await page.goto(at + 'howto.html'); await page.getByRole('heading', { level: 1, name: 'How to use marginQDA' }).waitFor();
    const css = path.join(site, 'style.css'), print = () => 'sha256-' + require('crypto').createHash('sha256').update(fs.readFileSync(css)).digest('base64'), sw = path.join(site, 'sw.js'), old = print();
    // a half-finished upload: the new list is there, the new file is not. The version before stays.
    const good = fs.readFileSync(css); fs.appendFileSync(css, '\n'); const now = print(), next = fs.readFileSync(css);
    fs.writeFileSync(sw, fs.readFileSync(sw, 'utf8').replace(/VERSION = '[0-9a-f]{16}'/, "VERSION = '1111222233334444'").replace(old, () => now)); fs.writeFileSync(css, good);
    srv = make(); await new Promise(r => srv.listen(port, '127.0.0.1', r));
    await page.goto(at);
    const tried = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; await r.update().catch(() => {}); for (let i = 0; i < 100 && r.installing; i++) await new Promise(q => setTimeout(q, 100)); return { waiting: !!r.waiting, said: /new version/.test(document.getElementById('offline-note').textContent) }; });
    assert.deepEqual(tried, { waiting: false, said: false }, 'half an upload is never used');
    fs.writeFileSync(css, next);
    await page.goto(at); await page.locator('#offline-note', { hasText: 'A new version of marginQDA is ready' }).waitFor();
    await page.goto('about:blank'); await page.waitForTimeout(500); await page.goto(at); await page.locator('#offline-note', { hasText: 'also opens without internet' }).waitFor();
    assert.deepEqual(await page.evaluate(() => caches.keys()), ['margin-1111222233334444'], 'the new version is used after closing, and the old one is gone');
    assert.equal(await page.locator('#list > li').count(), 2, 'the projects stay');
  } finally { await ctx.close(); await stop().catch(() => {}); fs.rmSync(tmp, { recursive: true, force: true }); }
  console.log('  T18 the folder for the website: saved, opened with the server off, and a new version announced');
}
module.exports = { e2eStart, e2eSite };
