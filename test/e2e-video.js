// SPDX-License-Identifier: AGPL-3.0-only
// T23: the tutorial on the start screen. A stand-in answers in the place of YouTube, so the test itself never goes there.
const assert = require('assert');

module.exports = async function e2eVideo(browser, url, label, origin, external, isLocal) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }), page = await ctx.newPage(), out = [];
  page.setDefaultTimeout(10000); page.on('pageerror', e => { throw e; });
  await ctx.route(u => !isLocal(u.href, origin), async r => { out.push({ url: r.request().url(), referer: (await r.request().allHeaders()).referer }); r.fulfill({ contentType: 'text/html', body: '<title>stand-in</title><button>stand-in player</button>' }); });
  const play = page.getByRole('button', { name: 'Watch the tutorial' }), frame = page.locator('#video iframe'), top = sel => page.locator(sel).evaluate(e => e.getBoundingClientRect().top);
  await page.goto(url); await play.waitFor(); await page.waitForTimeout(300);
  assert.deepEqual(out, [], 'opening the page contacts no one');
  assert.ok(await page.locator('#video-play img').evaluate(i => i.complete && i.naturalWidth > 0), 'the picture is there');
  assert.ok(await top('#video-play') < await top('.tiles'), 'the video comes first');

  // without internet: the picture stays, and the words say why
  await ctx.setOffline(true); await play.focus(); await page.keyboard.press('Enter');
  await page.locator('#video-msg', { hasText: 'You need the internet to watch this video.' }).waitFor();
  assert.ok(await play.isVisible()); assert.equal(await frame.count(), 0);
  await ctx.setOffline(false);

  // by keyboard: the player takes the place of the picture, and the focus is on it
  await page.keyboard.press('Enter'); await frame.waitFor();
  assert.equal(await play.isVisible(), false); assert.equal(await page.locator('#video-msg').textContent(), '');
  assert.equal(await page.evaluate(() => document.activeElement.tagName + ' ' + document.activeElement.title), 'IFRAME marginQDA tutorial video');
  await page.frameLocator('#video iframe').frameLocator('iframe').getByRole('button', { name: 'stand-in player' }).waitFor();
  assert.equal(out.length, 1); assert.match(out[0].url, /^https:\/\/www\.youtube-nocookie\.com\/embed\/[\w-]+\?/);
  assert.equal(out[0].referer, origin ? origin + '/' : undefined, 'YouTube is told the website, and not the page or a project');

  // the page itself still may not go there
  const refused = await page.evaluate(() => new Promise(done => { document.addEventListener('securitypolicyviolation', e => done(e.effectiveDirective), { once: true }); const f = document.createElement('iframe'); f.src = 'https://www.youtube-nocookie.com/embed/x'; document.body.append(f); setTimeout(() => done('not refused'), 3000); }));
  assert.equal(refused, 'frame-src'); assert.equal(out.length, 1);

  // in a project the video is gone, and on the way back there is the picture again
  await page.getByRole('button', { name: 'Add the practice project' }).click(); await page.locator('[id^=open-btn-]').first().click(); await page.locator('#files li').nth(1).waitFor();
  assert.equal(await frame.count(), 0, 'the video does not play on behind a project');
  await page.locator('#back-home').click(); await play.waitFor(); assert.equal(out.length, 1);

  // a phone: the whole picture is in the first view, the help comes after the start screen, and nothing goes off to the side
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 }); await page.goto(url); await play.waitFor();
    const b = await page.locator('#video-play').boundingBox(); if (origin) assert.ok(b.y + b.height < 500, 'in view at ' + width + ': ' + JSON.stringify(b));   // opened as a file, a warning comes before it
    assert.ok(await top('#left-foot') > await top('#remove-all')); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.setViewportSize({ width: 1280, height: 900 }); await page.locator('#left > #left-foot').waitFor();   // back in the blue panel in a wide window
  await ctx.close();
  console.log('  T23 tutorial on the start screen: picture, offline, player by keyboard, phone ' + label);
};
