// SPDX-License-Identifier: AGPL-3.0-only
// T18: the practice project, the how-to page and the folder for the website.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), os = require('os');
const { execFileSync, spawnSync } = require('child_process');
const A = require('../ai.js'), P = require('../project-file.js');
const root = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8');
const plain = s => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

test('the practice project is a whole project file, says that it is made up, and leaves the second interview untagged', () => {
  const window = {}; new Function('window', read('sample.js'))(window);
  const r = P.decode(window.MarginSample); assert.equal(r.error, undefined);
  const d = r.data; assert.equal(d.files.length, 2); assert.equal(d.codes.length, 4); assert.equal(d.codings.length, 6); assert.equal(d.passageMemos.length, 1);
  for (const f of d.files) { assert.match(f.name, /made up/); assert.match(f.text.split('\n')[0], /made up/); }
  assert.match(d.project.memo, /made up/);
  const second = d.files.find(f => /Interview 2/.test(f.name)); assert.ok(d.codings.every(c => c.fileId !== second.id));
  assert.ok(d.codes.every(c => c.description)); assert.equal((d.aiLog || []).length, 0);
});
test('the how-to page has the same Ollama steps as marginQDA, for marginqda.com', () => {
  const page = read('howto.html');
  for (const name of ['mac', 'windows', 'linux']) {
    const list = page.match(new RegExp('<ol data-os="' + name + '">([^]*?)</ol>'))[1], items = [...list.matchAll(/<li>([^]*?)<\/li>/g)].map(m => m[1]);
    const steps = A.ollamaSteps(name, 'https://marginqda.com');
    assert.deepEqual(items.map(x => plain(x)), steps.map(s => s.text + (s.copy || '')), name);
  }
  assert.doesNotMatch(page, /<script|style=|OLLAMA_ORIGINS=\*/);
  for (const m of page.matchAll(/href="#([^"]+)"/g)) assert.ok(page.includes('id="' + m[1] + '"'), m[1]);
});
test('the product is called marginQDA everywhere', () => {
  const list = fs.readdirSync(root).filter(f => /\.(html|js|md|webmanifest)$/.test(f));
  assert.ok(list.length > 40);
  for (const f of list) {   // notes for programmers in the four helper pages stay as they are: their scripts are locked by a checksum
    const text = fs.readFileSync(path.join(root, f), 'utf8').split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
    assert.deepEqual(text.match(/.{0,30}\b(?:Margin|MarginQDA|Marginqda|marginQda|Margin-QDA)\b.{0,30}/g), null, f);
  }
  const page = fs.readFileSync(path.join(root, 'index.html'), 'utf8'), app = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
  assert.match(page, /<title>marginQDA<\/title>/); assert.match(page, /<h1>marginQDA<\/h1>/); assert.deepEqual([app.name, app.short_name], ['marginQDA', 'marginQDA']);
});
test('the folder for the website is complete, has its own version, and cannot share before the study text is written', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'margin-site-')), run = (...a) => spawnSync('node', [path.join(root, 'tools/publish.js'), ...a], { encoding: 'utf8' });
  try {
    const one = path.join(tmp, 'one'), out = JSON.parse(execFileSync('node', [path.join(root, 'tools/publish.js'), one], { encoding: 'utf8' }));
    const sw = fs.readFileSync(path.join(one, 'sw.js'), 'utf8'), prints = JSON.parse(sw.match(/FILES = (\{.*?\});/)[1]), files = Object.keys(prints), index = fs.readFileSync(path.join(one, 'index.html'), 'utf8');
    assert.match(out.version, /^[0-9a-f]{16}$/); assert.ok(sw.includes("VERSION = '" + out.version + "'")); assert.equal(files.length, out.files);
    for (const f of files) assert.equal(prints[f], 'sha256-' + require('crypto').createHash('sha256').update(fs.readFileSync(path.join(one, f))).digest('base64'), f);
    for (const m of index.matchAll(/(?:src|href)="([^"#:]+)"/g)) assert.ok(files.includes(m[1]), m[1]);
    for (const f of ['video.html', 'howto.html', 'sample.js', 'share-log.html', 'ai-cloud.html', 'ai-ollama.html', 'get-model.html', 'offline.js', ...fs.readdirSync(path.join(root, 'vendor')).filter(n => n.endsWith('.js')).map(n => 'vendor/' + n)]) assert.ok(files.includes(f), f);
    assert.match(index, /<meta name="margin-share" content="">/);
    assert.equal(fs.existsSync(path.join(one, 'test')), false); assert.equal(fs.existsSync(path.join(one, 'server')), false); assert.equal(fs.existsSync(path.join(one, 'api')), false);
    assert.match(fs.readFileSync(path.join(one, '.htaccess'), 'utf8'), /\^www/);
    const no = run(path.join(tmp, 'two'), 'api/share.php'); assert.equal(no.status, 1); assert.equal(fs.existsSync(path.join(tmp, 'two')), false);
    assert.equal(run(one).status, 1, 'never writes over a folder');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
test('only the page with the tutorial may reach YouTube, and it holds no script', () => {
  const page = read('video.html'), csp = /Content-Security-Policy" content="([^"]+)"/.exec(page)[1], style = /<style>([^]*?)<\/style>/.exec(page)[1];
  assert.equal(csp, "default-src 'none'; style-src 'sha256-" + require('crypto').createHash('sha256').update(style).digest('base64') + "'; frame-src https://www.youtube-nocookie.com; base-uri 'none'; form-action 'none'");
  assert.doesNotMatch(page, /<script/); assert.equal(page.match(/https:\/\/[^"' ;]+\/embed\/[\w-]+\?/g).length, 1);
  assert.doesNotMatch(read('index.html') + read('video.js'), /youtu|ytimg/i);
});
test('the license page is in the app and on the website, and every file it names is there', () => {
  const page = read('license.html');
  assert.match(page, /AGPL-3\.0-only/); assert.match(page, /without any warranty/); assert.match(read('LICENSE.txt'), /GNU AFFERO GENERAL PUBLIC LICENSE\s+Version 3, 19 November 2007/);
  assert.equal(JSON.parse(read('package.json')).license, 'AGPL-3.0-only');
  assert.match(read('index.html'), /href="license\.html"/);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'margin-license-')), out = path.join(tmp, 'site');
  try {
    execFileSync('node', [path.join(root, 'tools/publish.js'), out]);
    const links = [...page.matchAll(/href="([^"#:]+)"/g)].map(m => m[1]); assert.ok(links.length > 10);
    for (const f of links) assert.ok(fs.existsSync(path.join(out, f)), f);
    for (const f of fs.readdirSync(path.join(root, 'vendor')).filter(n => n.endsWith('.txt'))) assert.ok(links.includes('vendor/' + f), f + ' is named on the page');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
test('every code file of marginQDA names its license', () => {
  const own = ['', 'tools', 'test', 'server'].flatMap(d => fs.readdirSync(path.join(root, d)).filter(f => /\.(js|css|php)$/.test(f) && f !== 'sample.js').map(f => path.join(d, f)));
  for (const f of own) assert.ok(read(f).split('\n').slice(0, 2).join().includes('SPDX-License-Identifier: AGPL-3.0-only'), f);
});
