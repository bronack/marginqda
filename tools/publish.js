// SPDX-License-Identifier: AGPL-3.0-only
// Makes the folder to put on a website: node tools/publish.js <new folder> [place to share, such as api/share.php]
// It copies the files marginQDA needs, turns on opening without internet, and publishes nothing by itself.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const [, , to, share = ''] = process.argv, root = path.join(__dirname, '..'), out = to && path.resolve(to);
if (!out || fs.existsSync(out)) { console.error('Give the name of a new folder. This one is missing or already there.'); process.exit(1); }
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const put = (name, data) => { fs.mkdirSync(path.dirname(path.join(out, name)), { recursive: true }); fs.writeFileSync(path.join(out, name), data); };
const one = (text, a, b) => { if (text.split(a).length !== 2) throw new Error('index.html or sw.js does not have exactly one: ' + a); return text.replace(a, () => b); };

const scripts = [...index.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
const names = ['style.css', ...scripts, 'offline.js', 'sample.js', 'howto.html', 'license.html', 'ai-cloud.html', 'ai-ollama.html', 'get-model.html', 'share-log.html', 'video.html', 'video-still.jpg', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png',
  ...fs.readdirSync(path.join(root, 'vendor')).filter(f => f.endsWith('.js')).map(f => 'vendor/' + f)];
const licences = fs.readdirSync(path.join(root, 'vendor')).filter(f => f.endsWith('.txt')).map(f => 'vendor/' + f).concat('LICENSE.txt', 'LICENSE-EXCEPTION.txt');
if (share && !index.match(/<div id="share-about">(?:<!--[^]*?-->)?\s*[^<\s]/) && !/<div id="share-about">(?:<!--[^]*?-->)?\s*<p>/.test(index)) { console.error('First write in index.html (share-about) who runs the study. Nothing was made.'); process.exit(1); }
let page = one(index, '<!-- offline -->', '<link rel="manifest" href="manifest.webmanifest">\n<script src="offline.js" defer></script>');
page = one(page, '<meta name="margin-share" content="">', '<meta name="margin-share" content="' + share + '">');

const files = new Map([['index.html', Buffer.from(page)], ...names.map(n => [n, fs.readFileSync(path.join(root, n))])]);
const hash = crypto.createHash('sha256');
for (const [n, d] of [...files].sort((a, b) => a[0] < b[0] ? -1 : 1)) hash.update(n + '\0' + d.length + '\0').update(d);
const version = hash.digest('hex').slice(0, 16);
for (const [n, d] of files) put(n, d);
put('sw.js', one(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), "const VERSION = '', FILES = {};", "const VERSION = '" + version + "', FILES = " + JSON.stringify(Object.fromEntries([...files].map(([n, d]) => [n, 'sha256-' + crypto.createHash('sha256').update(d).digest('base64')]))) + ';'));
for (const n of licences) put(n, fs.readFileSync(path.join(root, n)));
put('.htaccess', fs.readFileSync(path.join(root, 'tools', 'htaccess.txt')));
console.log(JSON.stringify({ version, tutorial: /embed\/([^?]+)/.exec(files.get('video.html'))[1], files: files.size, megabytes: Math.round([...files.values()].reduce((n, d) => n + d.length, 0) / 1e5) / 10 }));
