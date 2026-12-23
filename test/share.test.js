// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test'), assert = require('node:assert/strict');
const R = require('../share.js'), A = require('../ai.js'), S = require('../store.js'), P = require('../project-file.js'), L = require('../ai-log-export.js');
const SECRET = ['Zebulon', 'Quixote', 'marmalade', 'sk-ant-0123456789'];
const has = text => SECRET.filter(w => text.toLowerCase().includes(w.toLowerCase()));

// Every field of the log holds a word that must not leave, also the fields that marginQDA itself fills in.
function log() {
  const w = SECRET.join(' '), base = { projectId: 'p', system: w, prompt: w, response: w, error: w, sentTo: w, file: w, name: w };
  return [
    Object.assign({ id: 'a1', created: '2026-12-22T10:00:00.000Z', finished: '2026-12-22T10:00:07.400Z', status: 'done', place: 'computer', provider: 'ollama', model: 'gemma4:12b' }, base, { purpose: 'Suggest codes for a passage' }),
    Object.assign({ id: 'a2', created: '2026-12-22T10:03:10.000Z', finished: '2026-12-22T10:03:10.000Z', status: 'done', place: 'computer', provider: 'ollama', model: 'gemma4:12b', about: 'a1', order: 1, decision: 'changed', suggested: w, quote: w, why: w, code: w, passage: w }, base, { purpose: w }),
    Object.assign({ id: 'a3', created: '2026-12-22T11:00:00.000Z', finished: null, status: w, place: w, provider: w, model: 'zebulon-interviews:4b' }, base, { purpose: 'Suggest codes for Zebulon' }),
    Object.assign({ id: 'a4', created: 'Quixote', finished: 'Quixote', status: 'done', place: 'cloud', provider: 'claude', model: 'claude-opus-5-6', about: 'marmalade', themes: true, decision: w }, base, { purpose: w }),
    Object.assign({ id: 'a5', created: '2026-12-22T12:00:00.000Z', event: 'cleared', entries: 1 }, base)
  ];
}

test('only numbers and fixed words are in what is shared', () => {
  const rows = R.rows(log(), A.tokens), text = R.body('c0de', rows);
  assert.deepEqual(has(text), []);
  assert.deepEqual(rows.find(r => r.n === 1), { n: 1, type: 'request', job: 'suggest codes for a passage', company: 'Ollama', model: 'gemma4:12b', minute: 0, seconds: 7, tokensSent: 2 * A.tokens(SECRET.join(' ')), tokensBack: A.tokens(SECRET.join(' ')), result: 'answered' });
  assert.deepEqual(rows.find(r => r.n === 2), { n: 2, type: 'decision', request: 1, on: 'code', decision: 'changed', company: 'Ollama', model: 'gemma4:12b', minute: 3 });
  assert.equal(rows.length, 4, 'clearing is not in it');
  assert.ok(!/2026|T10:/.test(text), 'no dates');
  assert.ok(R.isBody(text, 'c0de'));
  assert.ok(!R.isBody(text, 'other'));
});
test('a wrong date in the first entry does not turn minutes into a date', () => {
  const l = log(); l[0].created = '1970-01-01T00:00:00.000Z';
  assert.equal(R.rows(l, A.tokens).find(r => r.type === 'decision' && r.on === 'code').minute, null);
});
test('a request whose words were cleared has no number of tokens', () => {
  const [r] = R.rows([Object.assign(log()[0], { prompt: '[removed]', response: '[removed]' })], A.tokens);
  assert.equal(r.tokensSent, null); assert.equal(r.tokensBack, null);
});
test('models of the companies are named, and names people made up are not', () => {
  for (const m of ['gemma4:12b', 'qwen3.5:4b', 'claude-opus-5-6', 'claude-haiku-4-5-20251001', 'gpt-5.2-mini', 'gemini-3-flash-preview', 'llama3.3:70b-instruct-q4_K_M', 'gpt-oss:20b', 'kimi-k2', 'gpt-4o-2024-08-06', 'o3-mini', 'mistral-small3.2:24b', 'deepseek-r1:8b', 'qwen3:30b-a3b-instruct-q8_0', 'mistral-large-2411', 'Chrome built-in (Gemini Nano)', 'gemma3n:e4b']) assert.equal(R.model(m), m.toLowerCase(), m);
  for (const m of ['maria', 'max', 'claude', 'llama-maria', 'gemma4:maria', 'hf.co/zebulon/gemma', 'gemma 5551234567', 'claude\nmaria', '', null, '12:34', 'gemma'.repeat(20), 'gemma-a-n-n-a', 'gemma r.o.b.e.r.t', 'gemma 555-123-4567', 'gemma-555-123-4567', 'gemma-55-51-23-45-67', 'gemma-20551234', 'gemma-2079-2460-2012', 'gemma-2024-2025']) assert.equal(R.model(m), 'other', String(m));
});
test('nothing else passes as a shared text', () => {
  const rows = R.rows(log(), A.tokens), ok = R.body('left out', rows);
  assert.ok(R.isBody(ok, 'left out'));
  for (const change of [r => { r.job = 'Zebulon'; }, r => { r.model = 'zebulon'; }, r => { r.note = 'Zebulon'; }, r => { r.minute = 'Zebulon'; }, r => { r.seconds = -1; }, r => { r.type = 'constructor'; }]) {
    const list = JSON.parse(JSON.stringify(rows)); change(list[0]);
    assert.ok(!R.isBody(R.body('left out', list), 'left out'), String(change));
  }
  assert.ok(!R.isBody(ok + ' ', 'left out')); assert.ok(!R.isBody('{}', 'left out')); assert.ok(!R.isBody('null', 'left out'));
});
test('a place to share is on the website that serves marginQDA, and safe', () => {
  const at = href => new URL(href);
  assert.equal(R.place('api/share', at('https://marginqda.example/#project=1')), 'https://marginqda.example/api/share');
  assert.equal(R.place('share.php', at('http://127.0.0.1:8795/')), 'http://127.0.0.1:8795/share.php');
  assert.equal(R.place('', at('https://marginqda.example/')), null);
  assert.equal(R.place('api/share', at('http://marginqda.example/')), null, 'not without https');
  assert.equal(R.place('api/share', at('file:///x/index.html')), null);
  assert.equal(R.place('api/share', at('https://uni.example/~sam/my%20margin/?a=1#x')), 'https://uni.example/~sam/my%20margin/api/share');
  assert.equal(R.place('api/share', at('https://uni.example/' + 'long/'.repeat(60))), null);
  for (const href of ['https://uni.example/~sam/my%20margin/', 'https://uni.example/(x)/', 'http://localhost:8795/']) { const to = R.place('api/share', at(href)); assert.ok(to === null || R.isAddress(to), 'what can be sent to can be saved: ' + href); }
  for (const bad of ['https://evil.example/', '//evil.example', '../x', '/api', 'a?b=1', 'javascript:x']) assert.equal(R.place(bad, at('https://marginqda.example/')), null, bad);
});
test('the stand-in server does and refuses all that a share server has to', async () => {
  const server = require('./share-server.js')(__dirname, { keep: new Map(), asked: [] });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try { assert.deepEqual((await require('../tools/check-server.js')('http://127.0.0.1:' + server.address().port + '/api/share')).filter(x => !x[0]), []); } finally { server.close(); }
});
test('the PHP server has the same lists as share.js, keeps no address, and is off until it has a folder', () => {
  const fs = require('fs'), path = require('path'), at = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), php = at('server/share.php'), js = at('share.js');
  const L = R.LISTS, list = a => a.map(x => "'" + x + "'").join(', ');
  assert.ok(php.includes("const WORDS = '" + L.words.join(' ') + "';"));
  assert.ok(php.includes("const CHROME = '" + L.chrome + "';")); assert.ok(php.includes('MOST_MINUTES = ' + L.minutes + ';'));
  for (const k in L.keys) assert.ok(php.includes("'" + k + "' => [" + list(L.keys[k]) + ']'), k);
  for (const k in L.fixed) assert.ok(php.includes("'" + k + "' => [" + list(L.fixed[k]) + ']'), k);
  for (const [k, re] of [['MODEL_PART', L.part], ['DATE', L.date]]) assert.ok(php.includes('const ' + k + " = '/" + re.source + "/D';"), k);
  assert.doesNotMatch(php, /REMOTE_ADDR|FORWARDED|HTTP_|getallheaders|error_log|setcookie|session_/);
  assert.match(php, /const DATA_FOLDER = '';/);
  assert.ok(js.length);
});
test('only the server itself can confirm', () => {
  assert.ok(R.taken({ status: 200, text: '{"ok":true}' }));
  for (const a of [{ status: 200, text: '<html>' }, { status: 200, text: '{"ok":false}' }, { status: 0, text: '' }, { status: 500, text: '{"ok":true}' }]) assert.ok(!R.taken(a));
});
test('sharing is off at first; each share and its end are written in the log, without the code', async () => {
  const s = S.createStore(S.memoryBackend()), p = (await s.create('Study')).project;
  assert.equal(p.share, undefined);
  const text = R.body('ab12', R.rows(log(), A.tokens));
  const a = await s.startShare(p.id, { code: 'ab12', entries: 4, sentTo: 'https://x.example/api/share', text });
  assert.equal((await s.getProject(p.id)).share.state, 'sending');
  assert.match((await s.startShare(p.id, { code: 'ab12', entries: 4, sentTo: '', text })).error, /another window/, 'read before it was shared elsewhere');
  assert.equal((await s.listAiLog(p.id))[0].status, 'sent', 'written before it is sent');
  await s.finishShare(p.id, a.entry.id, 'ab12', true, a.at);
  assert.equal((await s.getProject(p.id)).share.state, 'sent');
  const e = (await s.listAiLog(p.id))[0];
  assert.equal(e.event, 'shared'); assert.equal(e.status, 'done'); assert.ok(!JSON.stringify(e).includes('ab12')); assert.ok(R.isBody(e.prompt, 'left out'));
  assert.match((await s.startShare(p.id, { code: 'other', entries: 4, sentTo: '', text })).error, /another window/);

  const file = P.encode((await s.exportProject(p.id)).data);
  assert.equal(JSON.parse(file.text).version, 11);
  assert.ok(!file.text.includes('ab12'), 'a project file does not have the code');
  assert.equal((await P.decodeAsync(file.text)).data.aiLog.length, 1);
  const bad = JSON.parse(file.text); bad.aiLog[0].prompt = 'Zebulon said';
  assert.ok((await P.decodeAsync(JSON.stringify(bad))).error, 'no other words can hide in a shared entry');
  for (const [k, v] of [['sentTo', 'Zebulon said'], ['purpose', 'Zebulon']]) { const d = JSON.parse(file.text); d.aiLog[0][k] = v; assert.ok((await P.decodeAsync(JSON.stringify(d))).error, k); }
  assert.ok(L.blocks((await s.exportProject(p.id)).data).some(b => /Confirmed by the study/.test(b.text)));

  let b = await s.stopShare(p.id, 'https://x.example/api/share');
  assert.equal(b.code, 'ab12');
  await s.finishStop(p.id, b.entry.id, b.code, false);
  assert.equal((await s.getProject(p.id)).share.state, 'off', 'still known, so that the person can ask again');
  assert.match((await s.startShare(p.id, { code: 'ab12', entries: 4, sentTo: '', text })).error, /another window/, 'off is off');
  b = await s.stopShare(p.id, 'https://x.example/api/share');
  await s.finishStop(p.id, b.entry.id, b.code, true);
  assert.equal((await s.getProject(p.id)).share, undefined);
  assert.deepEqual((await s.listAiLog(p.id)).map(x => x.event).sort(), ['shared', 'unshared', 'unshared']);
  assert.match((await s.startShare(p.id, { code: 'ab12', entries: 4, sentTo: '', text, again: true })).error, /another window/, 'a panel left open cannot send after it was taken back');

  // Taken back in another window while it was on its way, and the study confirms the sending last: still known, so it can be deleted.
  const c = await s.startShare(p.id, { code: 'cd34', entries: 4, sentTo: 'https://x.example/api/share', text }), d = await s.stopShare(p.id, 'https://x.example/api/share');
  await s.finishStop(p.id, d.entry.id, 'cd34', true);
  await s.finishShare(p.id, c.entry.id, 'cd34', true, c.at);
  assert.deepEqual([(await s.getProject(p.id)).share.state, (await s.getProject(p.id)).share.code], ['off', 'cd34']);
});
test('an answer about older numbers does not say that newer ones arrived', async () => {
  const s = S.createStore(S.memoryBackend()), p = (await s.create('Study')).project, text = R.body('ab12', R.rows(log(), A.tokens));
  const share = async () => (await s.getProject(p.id)).share, start = again => s.startShare(p.id, { code: 'ab12', entries: 4, sentTo: 'https://x.example/api/share', text, again });
  const a = await start(false); await new Promise(r => setTimeout(r, 5)); const b = await start(true);   // two windows
  assert.notEqual(a.at, b.at);
  await s.finishShare(p.id, a.entry.id, 'ab12', true, a.at);
  assert.deepEqual([(await share()).state, (await share()).at, (await share()).confirmed], ['sending', b.at, a.at]);
  await s.finishShare(p.id, b.entry.id, 'ab12', false, b.at);
  assert.equal((await share()).state, 'sending', 'the newer numbers are still not confirmed');
});
test('the server check fails when the browser would not get, or not be able to read, the answer', async () => {
  const http = require('http'), check = require('../tools/check-server.js');
  const at = async (server, use) => { await new Promise(r => server.listen(0, '127.0.0.1', r)); try { return await use('http://127.0.0.1:' + server.address().port + '/'); } finally { server.closeAllConnections(); server.close(); } };
  await at(http.createServer((q, r) => { q.resume(); r.writeHead(307, { location: '/there' }); r.end(); }), url => assert.rejects(check(url)));
  const list = await at(http.createServer((q, r) => { q.resume(); q.on('end', () => { r.writeHead(200, { 'content-type': 'application/json' }); r.end('{"ok":true}'); }); }), check);
  assert.ok(!list.find(x => x[1] === 'takes a deletion')[0]);
});
