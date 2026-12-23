// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../models.js');

const hash = b => crypto.createHash('sha256').update(b).digest('hex');

test('streaming SHA-256 matches the published vectors and node, however it is fed', () => {
  const of = parts => { const h = M.sha256(); parts.forEach(p => h.update(Buffer.from(p))); return h.hex(); };
  assert.equal(of(['']), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(of(['abc']), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(of(['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq']), '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  assert.equal(of(Array(1000).fill('a'.repeat(1000))), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
  for (const n of [55, 56, 63, 64, 65, 1000, 70001]) {
    const data = crypto.randomBytes(n), h = M.sha256();
    for (let at = 0, step = 1; at < n; at += step, step = (step * 7) % 131 + 1) h.update(data.subarray(at, at + step));
    assert.equal(h.hex(), hash(data));
  }
});

test('the model list is complete and pinned', () => {
  assert.deepEqual(M.LIST.map(m => m.id), ['tiny', 'base', 'small', 'turbo']);
  for (const m of M.LIST) {
    assert.match(m.repo, /^onnx-community\/whisper-/);
    assert.match(m.rev, /^[0-9a-f]{40}$/);
    for (const kind of ['gpu', 'cpu']) {
      if (!m[kind]) continue;
      assert.equal(m[kind].files.length, 7);
      assert.equal(m[kind].total, m[kind].files.reduce((n, f) => n + f.bytes, 0));
      m[kind].files.forEach(f => assert.ok(f.bytes > 0 && /^[0-9a-f]{64}$/.test(f.sha256)));
    }
  }
  assert.deepEqual(M.get('tiny').guess, { gpu: 6.3, cpu: 5.2 });
  assert.deepEqual(M.get('small').guess, { gpu: 2.6, cpu: 0.85 });
  assert.deepEqual(M.get('turbo').guess, { gpu: 2.7 });
  assert.equal(M.get('turbo').cpu, null);
  assert.equal(M.get('turbo').gpu.dtype.encoder_model, 'fp16');
  assert.deepEqual(M.get('tiny').cpu.dtype, { encoder_model: 'q8', decoder_model_merged: 'q8' });
  assert.match(M.unavailable('turbo', { gpu: false }), /needs a graphics chip/);
  assert.match(M.unavailable('turbo', { gpu: true, fp16: false }), /newer kind of graphics chip/);
  assert.equal(M.unavailable('turbo', { gpu: true, fp16: true }), null);
});

// ---- downloads, with small stand-in files ----
const data = { 'a.json': Buffer.from('{}'), 'onnx/b.onnx': crypto.randomBytes(5000) };
const kind = names => ({ files: names.map(n => ({ name: n, bytes: data[n].length, sha256: hash(data[n]) })),
  total: names.reduce((s, n) => s + data[n].length, 0), dtype: {} });
const list = [{ id: 'x', name: 'X', repo: 'onnx-community/x', rev: 'r1', gpu: kind(['a.json', 'onnx/b.onnx']), cpu: kind(['a.json']) }];

function setup(opts) {
  const backend = M.memoryBackend(), asked = [];
  const fetch = async (url, onChunk, signal) => {
    asked.push(url);
    const name = url.split('/resolve/r1/')[1];
    let body = data[name];
    if (opts && opts.body) body = await opts.body(name, body, signal);
    for (let at = 0; at < body.length; at += 700) await onChunk(new Uint8Array(body.subarray(at, at + 700)));
  };
  const models = M.createModels(backend, Object.assign({ list, fetch, pieceBytes: 1024, freeBytes: async () => 1e9 }, opts && opts.more));
  return { backend, models, asked };
}
const nothingKept = async s => { assert.deepEqual(await s.models.installed(), []); assert.equal(s.backend.size(), 0); };

test('a download is kept in pieces, checked, listed, read back and removed', async () => {
  const s = setup(), seen = [];
  await s.models.download('x', 'gpu', { onProgress: p => seen.push(p) });
  assert.deepEqual(s.asked, ['https://huggingface.co/onnx-community/x/resolve/r1/a.json', 'https://huggingface.co/onnx-community/x/resolve/r1/onnx/b.onnx']);
  assert.equal(s.backend.size(), 6);
  assert.deepEqual(seen[seen.length - 1], { loaded: 5002, total: 5002 });
  const files = await s.models.read('x', 'gpu');
  Object.values(files).forEach(f => assert.ok(f instanceof Blob, 'the worker is given Blobs, never copies of the bytes'));
  assert.deepEqual(Buffer.from(await files['onnx/b.onnx'].arrayBuffer()), data['onnx/b.onnx']);
  assert.equal((await s.models.usage()).bytes, 5002);
  await s.models.download('x', 'gpu');
  assert.equal(s.asked.length, 2, 'already here: nothing is asked for');
  await s.models.remove('x', 'gpu');
  await nothingKept(s);
  await assert.rejects(s.models.read('x', 'gpu'), { code: 'model' });
  await s.models.removeAll();
  await s.models.removeAll();
});

test('a wrong hash, a short file and a long file leave nothing behind', async () => {
  for (const [change, code] of [[b => Buffer.from(b).fill(1, 10, 11), 'mismatch'], [b => b.subarray(0, b.length - 1), 'network'],
    [b => Buffer.concat([b, Buffer.from('x')]), 'mismatch']]) {
    const s = setup({ body: (name, body) => name.startsWith('onnx') ? change(Buffer.from(body)) : body });
    await assert.rejects(s.models.download('x', 'gpu'), { code });
    await nothingKept(s);
  }
});

test('cancel during a download removes the pieces, and a second download is refused meanwhile', async () => {
  const control = new AbortController();
  let release;
  const gate = new Promise(r => { release = r; });
  const s = setup({ body: async (name, body) => { if (name.startsWith('onnx')) await gate; return body; } });
  const running = s.models.download('x', 'gpu', { signal: control.signal });
  await assert.rejects(s.models.download('x', 'cpu'), { code: 'busy' });
  while (s.asked.length < 2) await new Promise(r => setTimeout(r, 1));
  control.abort();
  release();
  await assert.rejects(running, { code: 'cancelled', message: 'Stopped. Nothing was added.' });
  await nothingKept(s);
});

test('pieces left by a closed tab are cleared at the next download', async () => {
  const s = setup();
  await s.backend.putPiece('x', 'cpu', 'a.json', 0, new Blob(['half']));
  await s.backend.putPiece('old', 'gpu', 'a.json', 0, new Blob(['half']));
  await s.models.download('x', 'gpu');
  assert.equal(s.backend.size(), 6);
});

test('removing all data during a download stops it and keeps nothing', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  const s = setup({ body: async (name, body) => { if (name.startsWith('onnx')) await gate; return body; } });
  const running = s.models.download('x', 'gpu');
  while (s.asked.length < 2) await new Promise(r => setTimeout(r, 1));
  await s.models.removeAll();
  release();
  await assert.rejects(running, { code: 'wiped' });
  await nothingKept(s);
});

test('not enough room, a full disk, and a model that is not offered give plain errors', async () => {
  const small = setup({ more: { freeBytes: async () => 100 } });
  await assert.rejects(small.models.download('x', 'gpu'), { code: 'storage', message: /needs 1 MB/ });
  assert.equal(small.asked.length, 0);
  const s = setup();
  s.backend.putPiece = async () => { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; };
  await assert.rejects(s.models.download('x', 'gpu'), { code: 'storage', message: /not enough free space/ });
  await assert.rejects(s.models.download('nope', 'gpu'), { code: 'unavailable' });
  const p = await s.models.probe();
  assert.equal(p.gpu, false);
});

test('a new revision of a model is not treated as installed', async () => {
  const s = setup();
  await s.models.download('x', 'cpu');
  const newer = M.createModels(s.backend, { list: [Object.assign({}, list[0], { rev: 'r2' })] });
  assert.deepEqual(await newer.installed(), []);
});

test('the downloader frame allows exactly its own script and only the model site', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'get-model.html'), 'utf8').replace(/\r\n/g, '\n');
  const script = html.slice(html.indexOf('<script>') + 8, html.indexOf('</script>'));
  const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  const sum = crypto.createHash('sha256').update(script, 'utf8').digest('base64');
  assert.equal(csp, "default-src 'none'; script-src 'sha256-" + sum + "'; connect-src https://huggingface.co https://*.hf.co");
  assert.equal(html.split('<script').length, 2);
  assert.match(html, /<meta name="referrer" content="no-referrer">/);
  assert.match(script, /e\.source !== parent/);
  assert.match(script, /indexOf\('https:\/\/huggingface\.co\/onnx-community\/'\) !== 0/);
});

test('loading where the browser refuses any mention of storage does not fail', function () {
  var vm = require('node:vm'), fs = require('node:fs'), path = require('node:path');
  var window = {};
  Object.defineProperty(window, 'indexedDB', { get: function () { throw new Error('blocked'); } });
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'models.js'), 'utf8'), { window: window, Uint32Array: Uint32Array });
  require('node:assert').ok(window.MarginModels.LIST.length);
});

test('left-over pieces are cleared on request, but never while a download runs in any tab', async () => {
  const s = setup();
  await s.backend.putPiece('old', 'gpu', 'a.json', 0, new Blob(['half']));
  await navigator.locks.request('margin-qda-model-download', async () => {   // another tab is downloading
    await s.models.clean();
    assert.equal(s.backend.size(), 1);
  });
  await s.models.clean();
  assert.equal(s.backend.size(), 0);
});

test('removing everything waits for a stopped download to finish tidying before it deletes', async () => {
  const s = setup(), order = [], control = new AbortController();
  let release;
  const gate = new Promise(r => { release = r; });
  s.backend.drop = async () => { await new Promise(r => setTimeout(r, 20)); order.push('drop'); };
  const destroy = s.backend.destroy;
  s.backend.destroy = async () => { order.push('destroy'); await destroy(); };
  const fetching = setup({ body: async (name, body) => { if (name.startsWith('onnx')) await gate; return body; } });
  fetching.backend.drop = s.backend.drop;
  fetching.backend.destroy = s.backend.destroy;
  const running = fetching.models.download('x', 'gpu', { signal: control.signal });
  while (fetching.asked.length < 2) await new Promise(r => setTimeout(r, 1));
  order.length = 0;
  control.abort();
  release();
  const ended = assert.rejects(running);
  await new Promise(r => setTimeout(r, 5));   // the stopped download is now tidying up
  await fetching.models.removeAll();
  await ended;
  assert.equal(order[order.length - 1], 'destroy', order.join(' '));
});
