// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const T = require('../transcribe.js');

const RATE = 16000;
function sound(seconds) {
  const a = new Float32Array(seconds * RATE);
  for (let i = 0; i < a.length; i++) a[i] = 0.3 * Math.sin(i / 5);
  return a;
}
// A stand-in worker: each chunk says one word. fail(message) may return a reason to answer with an error.
function setup(opts) {
  opts = opts || {};
  const log = { workers: [], loads: [], runs: 0 };
  const store = {};
  let clock = 0;
  const installed = (opts.installed || ['gpu', 'cpu']).map(kind => ({ id: 'tiny', kind }));
  const deps = {
    decode: async () => opts.samples || sound(60),
    sources: async () => ({ lib: new ArrayBuffer(1), glue: new ArrayBuffer(1), wasm: new ArrayBuffer(1) }),
    models: { info: (id, kind) => (id === 'tiny' ? { dtype: { kind } } : null), installed: async () => installed, read: async () => ({}) },
    now: () => (clock += 1000),
    storage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } },
    createWorker: () => {
      const w = { terminated: false, terminate() { this.terminated = true; }, postMessage(m, transfer) {
        // Buffers are handed over, never cloned: cloning a large model ran out of memory.
        for (const v of Object.values(m)) {
          const buffer = v instanceof ArrayBuffer ? v : ArrayBuffer.isView(v) ? v.buffer : null;
          if (buffer) assert.ok(transfer.includes(buffer));
        }
        setTimeout(() => {
          if (w.terminated) return;
          if (m.type === 'load') log.loads.push(m.device);
          else log.runs++;
          const why = opts.fail && opts.fail(m, log, w.device || (w.device = m.device));
          if (why) w.onmessage({ data: { type: 'error', message: why } });
          else if (m.type === 'load') w.onmessage({ data: { type: 'loaded' } });
          else if (!opts.hang) w.onmessage({ data: { type: 'result', words: opts.words || [{ text: ' word' + log.runs, t0: 1, t1: 2 }] } });
        }, 0);
      } };
      log.workers.push(w);
      return w;
    }
  };
  const run = more => T.job(Object.assign({ blob: {}, modelId: 'tiny', kind: 'gpu', language: 'en', deps }, more));
  return { run, log, store, deps };
}
const allStopped = s => assert.ok(s.log.workers.every(w => w.terminated));

test('a job writes out every chunk with times from the start of the recording', async () => {
  const s = setup(), seen = [];
  const r = await s.run({ onProgress: p => seen.push(p) });
  assert.equal(r.kind, 'gpu');
  assert.equal(r.words, s.log.runs);
  assert.equal(r.marks.length, r.words * 4);
  assert.ok(r.words >= 3 && r.marks[r.marks.length - 2] > 40000);
  assert.ok(r.speed > 0);
  assert.equal(seen[0].phase, 'prepare');
  assert.equal(seen[1].phase, 'load');
  assert.equal(seen[seen.length - 1].done, 60);
  assert.equal(seen[seen.length - 1].total, 60);
  assert.equal(seen[seen.length - 1].secondsLeft, 0);
  assert.equal(T.savedSpeed('tiny', 'gpu', s.deps.storage), Math.round(r.speed * 100) / 100);
  assert.match(s.store['margin-qda-speed'], /^\{"tiny:gpu":[0-9.]+\}$/);
  allStopped(s);
});

test('quiet chunks are skipped, and silence alone is no transcript', async () => {
  const samples = sound(70);
  samples.fill(0, 0, 28 * RATE);
  const s = setup({ samples });
  const r = await s.run();
  assert.equal(r.words, 2);
  await assert.rejects(setup({ samples: new Float32Array(10 * RATE) }).run(), { code: 'nospeech' });
  await assert.rejects(setup({ words: [] }).run(), { code: 'nospeech' });
});

test('a graphics chip failure goes on with the processor from the same chunk', async () => {
  const s = setup({ fail: (m, log, device) => device === 'webgpu' && m.type === 'run' && log.runs === 2 ? 'device lost' : null });
  const r = await s.run();
  assert.equal(r.kind, 'cpu');
  assert.deepEqual(s.log.loads, ['webgpu', 'wasm']);
  assert.ok(r.text.startsWith('word1'));
  allStopped(s);
});

test('without the processor files a graphics chip failure asks for them', async () => {
  const s = setup({ installed: ['gpu'], fail: () => 'no adapter' });
  await assert.rejects(s.run(), { code: 'gpu' });
  allStopped(s);
  await assert.rejects(setup({ fail: () => 'broken' }).run({ kind: 'cpu' }), { code: 'engine' });
});

test('a model that is not installed is refused before the sound is read', async () => {
  const s = setup({ installed: [] });
  s.deps.decode = () => { throw new Error('should not decode'); };
  await assert.rejects(s.run(), { code: 'model' });
});

test('cancel stops the worker at once; only one job at a time', async () => {
  const s = setup({ hang: true }), control = new AbortController();
  const running = s.run({ signal: control.signal });
  await assert.rejects(s.run(), { code: 'busy' });
  while (!s.log.runs) await new Promise(r => setTimeout(r, 1));
  control.abort();
  await assert.rejects(running, { code: 'cancelled', message: 'Stopped. Nothing was added.' });
  allStopped(s);
  await setup().run();
});

test('cancel while the sound is being read starts no worker', async () => {
  const s = setup(), control = new AbortController();
  s.deps.decode = () => new Promise(() => {});
  const running = s.run({ signal: control.signal });
  setTimeout(() => control.abort(), 5);
  await assert.rejects(running, { code: 'cancelled' });
  assert.equal(s.log.workers.length, 0);
});

test('a recording over 3 hours is refused', async () => {
  const s = setup();
  s.deps.decode = async () => ({ length: 3 * 3600 * RATE + 1 });
  await assert.rejects(s.run(), { code: 'toolong', message: /longer than 3 hours/ });
});

test('English is the first language', () => {
  assert.equal(T.LANGUAGES[0].code, 'en');
  assert.equal(new Set(T.LANGUAGES.map(l => l.code)).size, T.LANGUAGES.length);
  assert.ok(T.LANGUAGES.every(l => l.code && l.name));
});
