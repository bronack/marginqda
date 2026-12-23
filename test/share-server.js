// SPDX-License-Identifier: AGPL-3.0-only
// A stand-in for the study's server, for tests and previews on one computer only. It serves marginQDA's files with a place to share filled in, and
// does what the real server has to do: take a text that share.js could have made, keep one text for each share code, and delete it when asked.
//   node test/share-server.js <folder> <port> <file to keep what arrives in>
const http = require('http'), fs = require('fs'), path = require('path'), R = require('../share.js');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };

// keep: Map of share code to text. gone: codes that were deleted. They are refused for good, or a text that was still on its way would come back.
// s.fail: answer with an error, as a server in trouble would.
function shareServer(root, s) {
  s.gone = s.gone || new Set();
  return http.createServer((q, r) => {
    const at = decodeURIComponent(q.url.split('?')[0]);
    if (at === '/api/share') {
      const say = (code, ok) => { r.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' }); r.end(JSON.stringify({ ok })); };
      let text = '', long = false;
      q.setEncoding('utf8');
      q.on('data', d => { if (text.length + d.length > 2e6) long = true; else text += d; });
      q.on('end', () => {
        s.asked.push({ method: q.method, headers: q.headers, text });
        if (s.fail || q.method !== 'POST' || long) return say(s.fail ? 500 : 400, false);
        let m; try { m = JSON.parse(text); } catch (e) { return say(400, false); }
        if (!m || !/^[0-9a-f]{32}$/.test(m.share)) return say(400, false);
        if (text === R.deletion(m.share)) { s.keep.delete(m.share); s.gone.add(m.share); }   // nothing there is fine too: it is gone
        else if (s.gone.has(m.share)) return say(410, false);
        else if (R.isBody(text, m.share)) s.keep.set(m.share, text);
        else return say(400, false);
        if (s.changed) s.changed();
        if (s.slow) setTimeout(() => say(200, true), s.slow); else say(200, true);
      });
      return;
    }
    const f = path.join(root, at === '/' ? 'index.html' : at);
    if (!f.startsWith(root + path.sep)) { r.writeHead(404); r.end(); return; }
    fs.readFile(f, (e, d) => {
      r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
      r.end(e ? '' : path.basename(f) === 'index.html' ? String(d).replace('<meta name="margin-share" content="">', '<meta name="margin-share" content="api/share">').replace(/<div id="share-about">[^]*?<\/div>/, '<div id="share-about"><p>This is a test copy. The numbers go to a stand-in server on this computer, and to nobody else.</p></div>') : d);
    });
  });
}
module.exports = shareServer;
if (require.main === module) {
  const [, , root, port, file] = process.argv, s = { keep: new Map(), asked: [] };
  s.changed = () => fs.writeFileSync(file, JSON.stringify([...s.keep], null, 1));
  shareServer(path.resolve(root), s).listen(Number(port), '127.0.0.1');
}
