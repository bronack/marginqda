// SPDX-License-Identifier: AGPL-3.0-only
// T12: the AI requests, answers, messages and advice, with no browser and no network.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const A = require('../ai.js');

const err = fn => { try { fn(); } catch (e) { return e; } throw new Error('nothing was thrown'); };

test('AI needs https or this computer, and a file page says so plainly', () => {
  assert.match(A.placeProblem({ protocol: 'file:', hostname: '' }), /opened marginQDA as a file.*https:\/\/marginqda\.com/);
  assert.equal(A.placeProblem({ protocol: 'https:', hostname: 'marginqda.com' }), null);
  for (const h of ['localhost', '127.0.0.1', '[::1]']) assert.equal(A.placeProblem({ protocol: 'http:', hostname: h }), null);
  assert.match(A.placeProblem({ protocol: 'http:', hostname: 'example.com' }), /https/);
  assert.match(A.placeProblem({ protocol: 'http:', hostname: 'localhost.example.com' }), /https/);
});

test('the advice prefers this computer, never the built-in AI, and only a very small computer is pointed to a key', () => {
  const env = { gpu: true, fp16: true, memoryGB: 8, chrome: null, ollama: 'absent' };
  const r = more => A.recommend(Object.assign({}, env, more));
  for (const o of ['ready', 'empty', 'blocked']) assert.equal(r({ ollama: o, memoryGB: 4 }).choice, 'ollama');
  assert.equal(r({}).choice, 'ollama');
  assert.match(r({}).why, /small model, which makes more mistakes/);
  assert.equal(r({ memoryGB: 32 }).choice, 'ollama');
  assert.equal(r({ memoryGB: null }).choice, 'ollama');
  assert.equal(r({ gpu: false }).choice, 'ollama');
  assert.equal(r({ gpu: false, memoryGB: 4 }).choice, 'key');
  assert.match(r({ gpu: false, memoryGB: 4 }).why, /leave this computer/);
  assert.equal(r({ gpu: false, memoryGB: 4, chrome: 'downloadable' }).choice, 'key');
  assert.deepEqual([A.canDo('builtin', 'codes'), A.canDo('ollama', 'codes'), A.canDo('claude', 'codes'), A.canDo(null, 'codes')], [false, true, true, false]);
  assert.equal(A.builtinKind({ gpu: true, fp16: false, chrome: 'unavailable' }), null);
  assert.equal(A.builtinKind({ gpu: true, fp16: true, chrome: 'unavailable' }), 'webllm');
});

test('each company gets its own kind of request, and the key is only in a header', () => {
  const r = { model: 'm', system: 'Rules', prompt: 'Words', maxTokens: 100, key: 'KEY-123' };
  for (const p of A.CLOUD) {
    const q = A.cloudRequest(p, r);
    assert.ok(q.url.startsWith(A.PROVIDERS[p].host));
    assert.ok(!(q.url + q.body).includes('KEY-123'), 'no key in the address or the body');
    assert.ok(JSON.stringify(q.headers).includes('KEY-123'));
    assert.ok(!/temperature|top_p|top_k/.test(q.body));
    const l = A.listRequest(p, 'KEY-123');
    assert.equal(l.method, 'GET'); assert.equal(l.body, null); assert.ok(!l.url.includes('KEY'));
  }
  const c = A.cloudRequest('claude', r), cb = JSON.parse(c.body);
  assert.equal(c.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.deepEqual([cb.system, cb.messages], ['Rules', [{ role: 'user', content: 'Words' }]]);
  const o = JSON.parse(A.cloudRequest('openai', r).body);
  assert.equal(o.store, false);
  assert.deepEqual(o.messages, [{ role: 'system', content: 'Rules' }, { role: 'user', content: 'Words' }]);
  const g = JSON.parse(A.cloudRequest('gemini', r).body);
  assert.equal(g.systemInstruction.parts[0].text, 'Rules');
  assert.ok(A.cloudRequest('gemini', Object.assign({}, r, { model: '../../x?y' })).url.includes('/models/..%2F..%2Fx%3Fy:generateContent'));
});

test('answers are read, and refusals, cut-off and empty answers are errors that keep what came', () => {
  const claude = o => JSON.stringify(Object.assign({ model: 'c1', stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: 'x' }, { type: 'text', text: 'Hello' }] }, o));
  assert.deepEqual(A.readAnswer('claude', claude()), { text: 'Hello', model: 'c1' });
  assert.equal(err(() => A.readAnswer('claude', claude({ stop_reason: 'refusal' }))).code, 'refused');
  const cut = err(() => A.readAnswer('claude', claude({ stop_reason: 'max_tokens' })));
  assert.equal(cut.code, 'cut'); assert.equal(cut.response, 'Hello');
  const open = (m, f) => JSON.stringify({ model: 'o1', choices: [{ message: m, finish_reason: f || 'stop' }] });
  assert.equal(A.readAnswer('openai', open({ content: 'Hi' })).text, 'Hi');
  assert.equal(err(() => A.readAnswer('openai', open({ content: null, refusal: 'No' }))).code, 'refused');
  assert.equal(err(() => A.readAnswer('openai', open({ content: ' ' }))).code, 'empty');
  const gem = o => JSON.stringify(Object.assign({ modelVersion: 'g1', candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'secret', thought: true }, { text: 'Yes' }] } }] }, o));
  assert.deepEqual(A.readAnswer('gemini', gem()), { text: 'Yes', model: 'g1' });
  assert.equal(err(() => A.readAnswer('gemini', gem({ candidates: [], promptFeedback: { blockReason: 'SAFETY' } }))).code, 'refused');
  assert.equal(err(() => A.readAnswer('claude', '<html>')).code, 'answer');
  for (const bad of ['null', '[]', '{}', '{"content":5}', '{"choices":[null]}', '{"candidates":[{"content":{"parts":[null]}}]}']) {
    for (const p of A.CLOUD) assert.ok(err(() => A.readAnswer(p, bad)).code, p + ' ' + bad);
  }
});

test('what went wrong is said in plain words, and a key is never repeated', () => {
  const say = (p, status, error) => A.cloudError(p, status, JSON.stringify({ error }));
  assert.equal(say('claude', 0).code, 'network');
  assert.equal(say('claude', 401, { message: 'bad' }).code, 'key');
  assert.equal(say('gemini', 400, { message: 'API key not valid' }).code, 'key');
  assert.equal(say('openai', 429, { code: 'insufficient_quota' }).code, 'money');
  assert.equal(say('openai', 429, {}).code, 'busy');
  assert.equal(say('claude', 400, { message: 'Your credit balance is too low' }).code, 'money');
  assert.equal(say('claude', 529, {}).code, 'busy');
  assert.equal(say('gemini', 404, {}).code, 'model');
  assert.equal(A.cloudError('claude', 500, '<html>').code, 'busy');
  assert.ok(!A.cloudError('gemini', 400, JSON.stringify({ error: { message: 'Bad key AQ.odd-one here' } }), 'AQ.odd-one').detail.includes('AQ.odd'));
  assert.ok(!/sk-secret|AIzaSecret/.test(say('openai', 401, { message: 'Incorrect key sk-secret-9 or AIzaSecret' }).detail));
});

test('model lists show only models that write text', () => {
  assert.deepEqual(A.readModels('openai', JSON.stringify({ data: [{ id: 'gpt-1', created: 1 }, { id: 'gpt-2', created: 5 }, { id: 'gpt-9-pro', created: 9 }, { id: 'gpt-4' }, { id: 'gpt-4-0613' }, { id: 'gpt-3.5-turbo' }, { id: 'gpt-image-1' }, { id: 'whisper-1' }, null] })).map(m => m.id), ['gpt-2', 'gpt-1']);
  assert.deepEqual(A.readModels('gemini', JSON.stringify({ models: [{ name: 'models/gemini-3-pro', displayName: 'Gemini 3 Pro', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-embedding', supportedGenerationMethods: ['embedContent'] }] })), [{ id: 'gemini-3-pro', name: 'Gemini 3 Pro' }]);
  assert.deepEqual(A.readModels('claude', 'junk'), []);
  assert.equal(A.firstModel('openai', []), '');
});

test('Ollama models that run on other computers are counted but never offered', () => {
  const t = A.readTags(JSON.stringify({ models: [{ name: 'gemma4:12b', model: 'gemma4:12b', size: 8e9 }, { name: 'big:120b-cloud' }, { name: 'x:cloud' },
    { name: 'plain', remote_host: 'https://ollama.com' }, { name: 'nomic-embed-text', size: 3e8 }, { name: 'qwen:4b', size: 4e9 }] }));
  assert.deepEqual(t.models.map(m => m.id), ['gemma4:12b', 'qwen:4b']);
  assert.equal(t.hidden, 3);
  assert.equal(A.firstOllama(t.models), 'gemma4:12b');
  assert.equal(A.readShow(JSON.stringify({ remote_model: 'x' })).remote, true);
  assert.deepEqual(A.readTags('junk'), { models: [], hidden: 0 });
});

test('the Ollama window always holds the whole request, or the request is refused', () => {
  const show = { context: 131072, thinks: false };
  const n = words => JSON.parse(A.ollamaRequest({ model: 'm', prompt: 'x'.repeat(words), maxTokens: 500 }, show).body).options.num_ctx;
  assert.equal(n(10), 8192);
  assert.ok(n(60000) >= 20000 + 500);
  assert.equal(err(() => n(300000)).code, 'long');
  assert.equal(err(() => A.ollamaRequest({ model: 'm', prompt: 'x'.repeat(20000) }, { context: 4096 })).code, 'long');
  const thinks = JSON.parse(A.ollamaRequest({ model: 'm', prompt: 'x', think: false }, { context: 8192, thinks: true }).body);
  assert.equal(thinks.think, false);
  assert.ok(A.tokens('漢字漢字') >= 4, 'a script with one token or more for each letter');
});

test('an Ollama answer is put together from its lines; a broken or failed one is an error', () => {
  const l = o => JSON.stringify(o);
  assert.deepEqual(A.readOllama([l({ model: 'm', message: { content: 'He' } }), l({ message: { content: 'llo' } }), l({ done: true, done_reason: 'stop' }), ''].join('\n')), { text: 'Hello', model: 'm' });
  assert.equal(err(() => A.readOllama(l({ message: { content: 'He' } }))).code, 'network');
  assert.equal(err(() => A.readOllama(l({ message: { content: 'He' } }) + '\n' + l({ done: true, done_reason: 'length' }))).code, 'cut');
  assert.equal(err(() => A.readOllama(l({ error: 'model requires more system memory' }))).code, 'memory');
  assert.equal(A.ollamaError('blocked').code, 'blocked');
});

test('the steps allow this one address and never every website', () => {
  for (const os of ['mac', 'windows', 'linux']) {
    const all = A.ollamaSteps(os, 'https://marginqda.com').map(s => s.copy || '').join('\n');
    assert.ok(all.includes('OLLAMA_ORIGINS') && all.includes('https://marginqda.com') && !all.includes('*'), os);
  }
  assert.equal(A.guessOs('Mozilla/5.0 (Windows NT 10.0)'), 'windows');
  assert.equal(A.guessOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)'), 'mac');
  assert.equal(A.guessOs('Mozilla/5.0 (X11; Linux x86_64)'), 'linux');
});

test('a key that cannot be right is caught before it is sent', () => {
  const k = 'x'.repeat(30);
  assert.equal(A.keyProblem('claude', 'sk-ant-' + k), null);
  assert.equal(A.keyProblem('openai', ' sk-' + k + ' '), null);
  assert.equal(A.keyProblem('gemini', 'AIza' + k), null);
  assert.match(A.keyProblem('claude', ''), /Paste/);
  assert.match(A.keyProblem('claude', 'sk-' + k), /starts with sk-ant-/);
  assert.match(A.keyProblem('openai', 'sk-ant-' + k), /Anthropic/);
  assert.match(A.keyProblem('gemini', 'sk-' + k), /Google/);
  assert.match(A.keyProblem('openai', 'sk- ' + k), /no spaces/);
});

for (const [name, csp] of [['ai-cloud.html', 'connect-src https://api.anthropic.com https://api.openai.com https://generativelanguage.googleapis.com'], ['ai-ollama.html', 'connect-src http://localhost:11434'], ['share-log.html', "connect-src 'self'"]]) {
  test(name + ' runs only its own script and reaches only its own addresses', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', name), 'utf8').replace(/\r\n/g, '\n');
    const script = html.slice(html.indexOf('<script>') + 8, html.indexOf('</script>'));
    assert.equal(/Content-Security-Policy" content="([^"]+)"/.exec(html)[1],
      "default-src 'none'; script-src 'sha256-" + crypto.createHash('sha256').update(script, 'utf8').digest('base64') + "'; " + csp);
    assert.equal(html.split('<script').length, 2);
    assert.match(html, /<meta name="referrer" content="no-referrer">/);
    assert.match(script, /e\.source !== parent/);
  });
}
