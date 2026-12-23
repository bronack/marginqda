// SPDX-License-Identifier: AGPL-3.0-only
// Keeps the files of the published marginQDA on this computer, so that it opens without internet. tools/publish.js fills in the version and the
// list of files. It never sees or keeps anything a person puts in marginQDA, and it lets every other request pass untouched.
const VERSION = '', FILES = {};   // name: the fingerprint of its content
const CACHE = 'margin-' + VERSION;
const HOME = new URL('./', self.location).href;
const KEPT = new Set(Object.keys(FILES).map(f => new URL(f, HOME).href));

// All files or none, and only with the right content: a mix of two versions, as during a half-finished upload, could break marginQDA.
// If a file is not the right one, the version before stays, and the browser tries again later.
// The sealed pages without an address of their own (ai-cloud.html, get-model.html, share-log.html) do not come through here: Chrome gets them from
// the website. So an older open marginQDA can meet a newer one of them: keep what they say to each other working across versions. (ai-ollama.html
// has marginQDA's address, so it is kept like the rest, and Ollama works without internet.) A new version waits until every marginQDA window is closed.
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(Object.keys(FILES).map(f => new Request(new URL(f, HOME).href, { cache: 'no-cache', credentials: 'omit', integrity: FILES[f] })))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(all => Promise.all(all.filter(k => /^margin-[0-9a-f]{16}$/.test(k) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));   // claim: the first visit is covered too, without a reload
});
self.addEventListener('fetch', e => {
  const url = e.request.url.split('#')[0].split('?')[0], at = url === HOME ? HOME + 'index.html' : url;
  if (e.request.method !== 'GET' || !KEPT.has(at)) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(at)).then(r => r || fetch(e.request)));
});
