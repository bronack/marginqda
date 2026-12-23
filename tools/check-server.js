// SPDX-License-Identifier: AGPL-3.0-only
// Asks a share server everything it has to do and to refuse: node tools/check-server.js <address of the server>
// It uses made-up numbers, and deletes what it sent. Run it before sharing is turned on.
const crypto = require('crypto'), R = require('../share.js');

async function check(url) {
  const out = [], code = () => crypto.randomBytes(16).toString('hex');
  const post = async (body, method) => { const r = await fetch(url, { method: method || 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: method === 'GET' ? undefined : body, redirect: 'error' });   // the sealed page refuses to be sent on too
    return { status: r.status, text: await r.text(), headers: r.headers }; };
  const row = { n: 1, type: 'request', job: 'suggest codes for a passage', company: 'Ollama', model: 'gemma4:12b', minute: 0, seconds: 7, tokensSent: 1200, tokensBack: null, result: 'answered' };
  const choice = { n: 2, type: 'decision', request: 1, on: 'code', decision: 'changed', company: 'Ollama', model: 'gemma4:12b', minute: 3 };
  const say = (name, ok) => out.push([!!ok, name]), readable = a => a.headers.get('access-control-allow-origin') === '*';
  const taken = async (name, body) => { const a = await post(body); say('takes ' + name, R.taken(a) && readable(a)); };   // an answer that the page cannot read is no answer
  const refused = async (name, body) => { const a = await post(body); say('refuses ' + name, !R.taken(a) && a.status >= 400 && a.status < 500); };
  const with_ = change => { const r = Object.assign({}, row); change(r); return R.body(c, [r]); };

  const c = code(), first = await post(R.body(c, [row, choice]));
  say('takes a request and a decision', R.taken(first));
  say('lets the sealed page read the answer', readable(first));
  say('sets no cookie', !first.headers.get('set-cookie'));
  say('does not say what it has', first.text === '{"ok":true}');
  await taken('newer numbers with the same code', R.body(c, [row]));
  for (const m of ['claude-opus-5-6', 'gpt-4o-2024-08-06', 'llama3.3:70b-instruct-q4_k_m', 'chrome built-in (gemini nano)', 'other', 'mistral-large-2411']) await taken('the model ' + m, with_(r => { r.model = m; }));
  await taken('words for what marginQDA does not know', with_(r => { r.job = r.company = r.model = r.result = 'other'; }));
  for (const [name, body] of [
    ['a word in the place of the job', with_(r => { r.job = 'Maria said'; })], ['a name as a model', with_(r => { r.model = 'maria'; })], ['a name after a model', with_(r => { r.model = 'gemma4:maria'; })],
    ['a telephone number as a model', with_(r => { r.model = 'gemma-555-123-4567'; })], ['a model with a line end', with_(r => { r.model = 'gemma4:12b\n'; })], ['one more field', with_(r => { r.note = 'Maria'; })], ['a missing field', with_(r => { delete r.result; })],
    ['fields in another order', R.body(c, [Object.assign({ type: 'request' }, row)])], ['a word as a number', with_(r => { r.seconds = 'Maria'; })], ['a number below zero', with_(r => { r.seconds = -1; })], ['half a number', with_(r => { r.seconds = 1.5; })],
    ['minutes that are a date', with_(r => { r.minute = 29000000; })], ['a list in the place of a number', with_(r => { r.seconds = [1]; })], ['true in the place of a number', with_(r => { r.seconds = true; })],
    ['one more field beside the list', R.body(c, [row]).replace('"version":1,', '"version":1,"name":"Maria",')], ['a space too many', R.body(c, [row]) + ' '], ['the same field twice', R.body(c, [row]).replace('"n":1,', '"n":1,"n":1,')],
    ['a number written in another way', R.body(c, [row]).replace('"seconds":7', '"seconds":7.0')], ['another version', R.body(c, [row]).replace('"version":1', '"version":2')], ['a code that is not a code', R.body('../../maria', [row])], ['no code', '{}'], ['no JSON', 'Maria said'], ['nothing', ''],
    ['more than 2 MB', R.body(c, Array.from({ length: 13000 }, () => row))], ['a deletion with something beside it', R.deletion(c).replace('"delete":true', '"delete":true,"why":"Maria"')]]) await refused(name, body);

  await taken('a deletion', R.deletion(c));
  await refused('numbers that arrive after the deletion', R.body(c, [row]));
  await taken('the same deletion again', R.deletion(c));
  const never = code();
  await taken('a deletion of a code it never had', R.deletion(never));
  await refused('numbers that arrive after that', R.body(never, [row]));
  const get = await post(null, 'GET'); say('refuses to be read', !R.taken(get) && get.status >= 400);
  return out;
}
module.exports = check;
if (require.main === module) check(process.argv[2]).then(list => {
  list.forEach(([ok, name]) => console.log(ok ? 'OK  ' : 'FAIL', name));
  const bad = list.filter(x => !x[0]).length; console.log(list.length - bad + ' of ' + list.length); process.exit(bad ? 1 : 0);
}).catch(e => { console.error('The server did not answer: ' + e.message); process.exit(1); });
