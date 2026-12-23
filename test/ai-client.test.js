// SPDX-License-Identifier: AGPL-3.0-only
// T12: asking an AI: permission first, the log before anything is sent, and keys kept out of everything. Stand-ins for every connection.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createStore, memoryBackend } = require('../store.js');
const C = require('../ai-client.js');
const P = require('../project-file.js');

const KEY = 'sk-ant-' + 'k'.repeat(30);
const good = JSON.stringify({ model: 'c-1', stop_reason: 'end_turn', content: [{ type: 'text', text: 'An answer.' }] });

async function setup(more) {
  const store = createStore(memoryBackend()), sent = [];
  const project = (await store.create('Study')).project;
  const deps = Object.assign({ location: { protocol: 'https:', hostname: 'marginqda.com' },
    cloud: async q => { sent.push(q); return { status: 200, text: good }; }, ollama: async () => ({ status: 'absent', text: '' }),
    models: { probe: async () => ({ gpu: true, fp16: true, memoryGB: 8 }), installed: async () => [], read: async () => ({}) }, languageModel: undefined }, more);
  const client = C.create({ store: () => store, deps });
  return { store, client, sent, project, deps, log: () => store.listAiLog(project.id),
    ask: o => client.ask(Object.assign({ projectId: project.id, purpose: 'Suggest codes', system: 'Rules', prompt: 'Private words' }, o)) };
}
async function withClaude(more) {
  const s = await setup(more);
  await s.client.setKey('claude', KEY, false);
  await s.client.change(x => { x.choice = 'claude'; x.models.claude = 'c-1'; });
  return s;
}
const withHelper = { probe: async () => ({ gpu: true, fp16: true, memoryGB: 8 }), installed: async () => [{ id: 'helper' }], read: async () => ({}) };
const code = p => p.then(() => { throw new Error('it worked'); }, e => e);

test('nothing is chosen at first, and nothing is sent or logged until every step is done', async () => {
  const s = await setup();
  assert.equal((await s.client.settings()).choice, null);
  const e = await code(s.ask());
  assert.deepEqual([e.code, e.need], ['setup', 'choose']);
  await s.client.change(x => { x.choice = 'claude'; x.models.claude = 'c-1'; });
  assert.equal((await code(s.ask())).need, 'key');
  await s.client.setKey('claude', KEY, false);
  assert.equal((await code(s.ask())).need, 'permission');
  assert.deepEqual([s.sent.length, (await s.log()).length], [0, 0]);
  const file = await setup({ location: { protocol: 'file:', hostname: '' } });
  assert.equal((await code(file.ask())).need, 'place');
});

test('an allowed request is in the log before it is sent, and its answer is added', async () => {
  let during;
  const s = await withClaude({ cloud: async () => { during = await s.log(); return { status: 200, text: good }; } });
  await s.store.allowAi(s.project.id, 'claude', true);
  const r = await s.ask();
  assert.equal(r.text, 'An answer.');
  assert.deepEqual([during.length, during[0].status, during[0].prompt], [1, 'sent', 'Private words']);
  const [e] = await s.log();
  assert.deepEqual([e.status, e.response, e.provider, e.place, e.sentTo, e.system, e.purpose, e.model],
    ['done', 'An answer.', 'claude', 'cloud', 'Anthropic (api.anthropic.com)', 'Rules', 'Suggest codes', 'c-1']);
  assert.ok(e.created && e.finished);
  assert.ok(!JSON.stringify(e).includes(KEY), 'the key is not in the log');
});

test('permission is for one project and one company, and can be taken back', async () => {
  const s = await withClaude();
  const other = (await s.store.create('Other')).project;
  await s.store.allowAi(other.id, 'claude', true);
  await s.store.allowAi(s.project.id, 'openai', true);
  assert.equal((await code(s.ask())).need, 'permission');
  await s.store.allowAi(s.project.id, 'claude', true);
  await s.ask();
  await s.store.allowAi(s.project.id, 'claude', false);
  assert.equal((await code(s.ask())).need, 'permission');
  assert.equal(s.sent.length, 1);
});

test('permission taken back in another window at the last moment still stops the request', async () => {
  const s = await withClaude();
  await s.store.allowAi(s.project.id, 'claude', true);
  const start = s.store.startAiLog;
  s.store.startAiLog = async (id, e) => { await s.store.allowAi(id, 'claude', false); return start(id, e); };
  assert.match((await code(s.ask())).message, /not been allowed/);
  assert.deepEqual([s.sent.length, (await s.log()).length], [0, 0]);
});

test('a failure and a stop are both logged', async () => {
  const s = await withClaude({ cloud: async () => ({ status: 401, text: '{"error":{"message":"bad key"}}' }) });
  await s.store.allowAi(s.project.id, 'claude', true);
  assert.equal((await code(s.ask())).code, 'key');
  assert.equal((await s.log())[0].status, 'failed');
  s.deps.cloud = null;
  const t = await withClaude({ cloud: (q, signal) => new Promise((_, no) => signal.addEventListener('abort', () => no(Object.assign(new Error('Stopped.'), { code: 'stopped' })))) });
  await t.store.allowAi(t.project.id, 'claude', true);
  const going = code(t.ask());
  while (!(await t.log()).length) await new Promise(r => setTimeout(r, 1));
  assert.equal(t.client.running(), true);
  t.client.stop('someone-else');
  assert.equal(t.client.running(), true);
  t.client.stop(t.project.id);
  assert.equal((await going).code, 'stopped');
  assert.equal((await t.log())[0].status, 'stopped');
  assert.equal(t.client.running(), false);
});

test('a key is kept for the session only, unless the person asks', async () => {
  const s = await setup();
  await s.client.setKey('claude', KEY, false);
  assert.deepEqual(await s.client.keyState('claude'), { has: true, remembered: false });
  assert.equal(await s.store.getSetting('ai-key:claude') || null, null);
  await s.client.setKey('claude', KEY, true);
  const later = C.create({ store: () => s.store, deps: s.deps });
  assert.equal(await later.keyFor('claude'), KEY);
  await s.client.setKey('claude', KEY, false);
  assert.equal(await later.keyFor('claude'), '', 'unticking the box forgets the kept one');
  await s.client.forgetKey('claude');
  assert.equal((await s.client.keyState('claude')).has, false);
});

test('a project file has the log, but no key and no permission; opening it asks again', async () => {
  const s = await withClaude();
  await s.client.setKey('claude', KEY, true);
  await s.store.allowAi(s.project.id, 'claude', true);
  await s.ask();
  const words = P.encode((await s.store.exportProject(s.project.id)).data).text;
  assert.ok(words.includes('Private words') && !words.includes(KEY) && !words.includes('aiAllowed'));
  assert.equal(JSON.parse(words).version, 4);
  const back = await P.decodeAsync(words);
  assert.equal(back.data.aiLog.length, 1);
});

test('testing a connection sends no project words and is not logged', async () => {
  const s = await setup({ cloud: async q => { s.sent.push(q); return { status: 200, text: JSON.stringify({ data: [{ id: 'c-9' }, { id: 'claude-opus-5-6' }] }) }; } });
  const r = await s.client.testKey('claude', KEY);
  assert.equal(r.first, 'claude-opus-5-6');
  assert.deepEqual([s.sent[0].method, s.sent[0].body, (await s.log()).length], ['GET', null, 0]);
});

test('an Ollama model that would send words away is refused even if it was chosen before', async () => {
  const paths = [];
  const s = await setup({ ollama: async q => { paths.push(q.path); return { status: 200, text: JSON.stringify({ remote_host: 'https://ollama.com', model_info: {} }) }; } });
  await s.client.change(x => { x.choice = 'ollama'; x.models.ollama = 'big:cloud'; });
  assert.equal((await code(s.ask())).code, 'remote');
  assert.deepEqual(paths, ['/api/show'], 'the words were never sent');
});

test('the built-in helper answers one question at a time, and a stop ends its worker', async () => {
  const seen = [];
  let ended = 0, hold = false;
  const createWorker = () => { const w = { terminate: () => { ended++; }, postMessage: m => { seen.push(m.type);
    if (m.type === 'load') setTimeout(() => w.onmessage({ data: { type: 'loaded' } })); else if (!hold) setTimeout(() => w.onmessage({ data: { type: 'result', text: '<think>\n\n</think>\nready' } })); } }; return w; };
  const s = await setup({ models: withHelper, createWorker, sources: async () => ({ lib: '', wasm: '' }) });
  await s.client.change(x => { x.choice = 'builtin'; x.models.builtin = 'webllm'; });
  const [a, b] = await Promise.all([s.ask(), s.ask()]);
  assert.deepEqual([a.text, b.text], ['ready', 'ready']);
  assert.deepEqual(seen, ['load', 'run', 'run'], 'loaded once');
  assert.equal((await code(s.ask({ prompt: 'x'.repeat(20000) }))).code, 'long');
  hold = true;
  const c = code(s.ask());
  while (seen.length < 4) await new Promise(r => setTimeout(r, 1));
  s.client.stop();
  assert.equal((await c).code, 'stopped');
  assert.equal(ended, 1);
  s.client.forgetAll();
});

test('removing everything forgets the key of this session', async () => {
  const s = await withClaude();
  s.client.forgetAll();
  assert.equal((await s.client.keyState('claude')).has, false);
});

test('a full disk: nothing is sent without a record, and an answer that cannot be recorded is not lost silently', async () => {
  const s = await withClaude();
  await s.store.allowAi(s.project.id, 'claude', true);
  const { startAiLog, finishAiLog } = s.store, full = async () => { throw new Error('QuotaExceededError'); };
  s.store.startAiLog = full;
  assert.match((await code(s.ask())).message, /nothing was sent/);
  assert.equal(s.sent.length, 0);
  s.store.startAiLog = startAiLog; s.store.finishAiLog = full;
  const e = await code(s.ask());
  assert.deepEqual([e.code, e.response], ['log', 'An answer.']);
  assert.match(e.message, /disk space/);
  s.store.finishAiLog = finishAiLog;
  assert.equal((await s.log())[0].status, 'sent', 'the log shows that no answer was recorded');
});

test('waiting too long is said as it is, for a company, Ollama and the built-in AI', async () => {
  const slow = async () => ({ status: 0, text: '', slow: true });
  const s = await withClaude({ cloud: slow, ollama: slow });
  await s.store.allowAi(s.project.id, 'claude', true);
  assert.equal((await code(s.ask())).code, 'slow');
  await s.client.change(x => { x.choice = 'ollama'; x.models.ollama = 'm'; });
  assert.equal((await code(s.ask())).code, 'slow');
  let ended = 0;
  const b = await setup({ models: withHelper, workerMs: 20, sources: async () => ({}), createWorker: () => ({ postMessage() {}, terminate() { ended++; } }) });
  await b.client.change(x => { x.choice = 'builtin'; x.models.builtin = 'webllm'; });
  assert.equal((await code(b.ask())).code, 'slow');
  assert.equal(ended, 1);
});

test('the check of the computer ends even when Ollama never answers', async () => {
  const s = await setup({ checkMs: 20, ollama: (q, signal) => new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('stopped')))) });
  assert.equal((await s.client.check()).ollama, 'absent');
});

test('a built-in model that was deleted has to be set up again', async () => {
  const s = await setup();
  await s.client.change(x => { x.choice = 'builtin'; x.models.builtin = 'webllm'; });
  assert.equal((await code(s.ask())).need, 'model');
});

test('a plan says how much fits, and holds a long piece of work to one AI', async () => {
  const s = await setup({ models: withHelper, ollama: async q => ({ status: 200, text: q.path === '/api/show' ? JSON.stringify({ model_info: { 'g.context_length': 32768 } }) : JSON.stringify({ message: { content: 'ok' }, done: true }) }) });
  await s.client.change(x => { x.choice = 'builtin'; x.models.builtin = 'webllm'; x.models.ollama = 'm'; });
  assert.equal((await s.client.plan(s.project.id, 1000)).room, 4096 - 1000 - 100);
  await s.client.change(x => { x.choice = 'ollama'; });
  const plan = await s.client.plan(s.project.id, 1000);
  assert.deepEqual([plan.provider, plan.model, plan.room], ['ollama', 'm', 32768 - 1000 - 200]);
  assert.equal((await s.ask({ plan })).text, 'ok');
  assert.equal((await s.ask({ plan, maxTokens: 1000, prompt: 'x'.repeat(plan.room * 3 - 30) })).text, 'ok', 'what the plan allows does fit');
  assert.equal((await s.ask({ plan, system: '', prompt: 'x'.repeat(plan.room * 3 - 30) })).text, 'ok', 'the plan brings its own answer size');
  await s.client.change(x => { x.models.ollama = 'other'; });
  assert.equal((await code(s.ask({ plan }))).code, 'changed');
});

test('a key forgotten in one tab is forgotten in the others', async () => {
  const s = await setup(), tabs = [], channel = () => { const t = { postMessage: d => tabs.filter(x => x !== t).forEach(x => x.onmessage({ data: d })) }; tabs.push(t); return t; };
  const a = C.create({ store: () => s.store, deps: s.deps, tabs: channel() }), b = C.create({ store: () => s.store, deps: s.deps, tabs: channel() });
  await a.setKey('claude', KEY, false); await b.setKey('claude', KEY, false);
  await a.forgetKey('claude');
  assert.equal((await b.keyState('claude')).has, false);
});

test('a browser that cannot read its own settings gives a plain message', async () => {
  const s = await setup();
  s.store.getSetting = async () => { throw new DOMException('The database connection is closing.', 'InvalidStateError'); };
  const e = await code(s.ask());
  assert.equal(e.code, 'failed'); assert.match(e.message, /Reload the page/);
});

test('a key test that gets no answer says what to do, not to test again', async () => {
  const s = await setup({ cloud: async () => ({ status: 0, text: '' }) });
  assert.match((await code(s.client.testKey('openai', KEY))).message, /could not reach OpenAI/);
  const t = await setup({ cloud: async () => ({ status: 0, text: '', slow: true }) });
  assert.equal((await code(t.client.testKey('openai', KEY))).code, 'slow');
});
