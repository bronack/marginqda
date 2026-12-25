// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const W = require('../web-export.js');
const B = require('../codebook.js');

const AT = '2026-12-22T00:00:00.000Z';
const DATA_OPEN = '<script id="margin-export-data" type="application/json">';

function snapshot() {
  const text = 'Alpha beta. Memo only here.\n\nGamma <b>delta</b>.';
  const memoStart = text.indexOf('Memo only');
  const memoEnd = text.indexOf('.', memoStart) + 1;
  return {
    project: { id:'p1', name:'Web study', created:AT, modified:AT, memo:'Project memo\nSecond line.' },
    files: [
      { id:'f1', projectId:'p1', name:'one.txt', text, words:7, bytes:text.length, added:AT },
      { id:'f2', projectId:'p1', name:'voice.wav', kind:'audio', mime:'audio/wav', duration:90, bytes:3,
        blob:new Blob(['abc'], { type:'audio/wav' }), added:AT },
      { id:'f3', projectId:'p1', name:'voice transcript.txt', text:'hello there', words:2, bytes:11, added:AT,
        timing:{ recordingId:'f2', model:'tiny', language:'en', marks:[0, 5, 0, 400, 6, 11, 400, 900] } }
    ],
    codes: [
      { id:'k1', projectId:'p1', name:'Parent', created:AT, description:'A description.', example:'An example.', memo:'Code memo.' },
      { id:'k2', projectId:'p1', name:'Child', created:AT, parentId:'k1' }
    ],
    codings: [
      { id:'c1', projectId:'p1', fileId:'f1', codeId:'k1', start:0, end:5, text:'Alpha', created:AT },
      { id:'c2', projectId:'p1', fileId:'f1', codeId:'k2', start:0, end:5, text:'Alpha', created:AT },
      { id:'c3', projectId:'p1', fileId:'f2', codeId:'k1', start:10.2, end:40, text:'0:10.2 to 0:40', created:AT }
    ],
    passageMemos: [
      { id:B.passageKey('f1', 0, 5), projectId:'p1', fileId:'f1', start:0, end:5, text:'Alpha', memo:'Passage memo.', created:AT, modified:AT },
      { id:B.passageKey('f1', memoStart, memoEnd), projectId:'p1', fileId:'f1', start:memoStart, end:memoEnd,
        text:'Memo only here.', memo:'Memo without a code.', created:AT, modified:AT },
      { id:B.passageKey('f2', 10.2, 40), projectId:'p1', fileId:'f2', start:10.2, end:40,
        text:'0:10.2 to 0:40', memo:'Recording memo.', created:AT, modified:AT }
    ]
  };
}

function embedded(html) {
  const open = html.indexOf(DATA_OPEN);
  assert.ok(open >= 0, 'embedded project data exists');
  const start = open + DATA_OPEN.length;
  const end = html.indexOf('</script>', start);
  assert.ok(end > start, 'data script closes');
  return { data:JSON.parse(html.slice(start, end)), end };
}

function runtime(html) {
  const data = embedded(html);
  const open = html.indexOf('<script>', data.end);
  assert.ok(open >= 0, 'inline page runtime exists');
  const start = open + '<script>'.length;
  return html.slice(start, html.indexOf('</script>', start));
}

test('the export is one standalone HTML document with a fixed title and no network access', () => {
  const html = W.createHtml(snapshot(), AT);
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(html.includes('<title>marginQDA project</title>'));
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(html.includes("connect-src 'none'"));
  assert.ok(html.includes("frame-src 'none'"));
  const hash = require('node:crypto').createHash('sha256').update(runtime(html), 'utf8').digest('base64');
  assert.ok(html.includes("script-src 'sha256-" + hash + "';"), 'only the page\'s own script may run: set SCRIPT_HASH to ' + hash);
  assert.ok(!/script-src[^;]*unsafe/.test(html));
  assert.ok(!html.includes('<link '));
  assert.ok(!html.includes('<script src='));
  assert.equal((html.match(/<script/g) || []).length, 2, 'one data block and one inline runtime');
  assert.equal(embedded(html).data.exportedAt, AT);
  assert.doesNotMatch(runtime(html), /\bfetch\s*\(|XMLHttpRequest|sendBeacon|localStorage|innerHTML/);
});

test('all research text, codes, passages and memos survive without binary or word-time bulk', () => {
  const original = snapshot();
  const before = JSON.stringify(Object.assign({}, original, { files:original.files.map(f => Object.assign({}, f, { blob:undefined })) }));
  const data = embedded(W.createHtml(original, AT)).data;
  assert.equal(data.project.memo, original.project.memo);
  assert.equal(data.files[0].text, original.files[0].text);
  assert.equal(data.files[1].name, 'voice.wav');
  assert.equal(data.files[1].blob, undefined);
  assert.equal(data.files[1].data, undefined);
  assert.equal(data.files[2].recordingId, 'f2');
  assert.equal(data.files[2].timing, undefined);
  const only = (x, names) => Object.fromEntries(names.filter(n => n in x).map(n => [n, x[n]]));
  assert.deepEqual(data.codes, original.codes.map(c => only(c, ['id', 'name', 'description', 'example', 'memo', 'parentId'])));
  assert.deepEqual(data.codings, original.codings.map(c => only(c, ['fileId', 'codeId', 'start', 'end', 'text'])));
  assert.deepEqual(data.passageMemos, original.passageMemos.map(m => only(m, ['fileId', 'start', 'end', 'text', 'memo'])));
  assert.deepEqual(data.files[2].times, [0], 'each line of a linked transcript keeps its time');
  // nothing the page does not show: when things were coded, sizes, lengths, other ids
  assert.doesNotMatch(JSON.stringify(data), /"(created|modified|bytes|words|mime|duration|projectId)"/);
  const after = JSON.stringify(Object.assign({}, original, { files:original.files.map(f => Object.assign({}, f, { blob:undefined })) }));
  assert.equal(after, before, 'the stored snapshot is not changed');
  assert.ok(original.files[1].blob instanceof Blob, 'the original recording is still present');
});

test('HTML-like and script-closing research text stays inert escaped data and parses back exactly', () => {
  const s = snapshot();
  const evil = '</script><script>window.__t07Pwned=1</script><img src=x onerror="window.__t07Pwned=2"> & \u2028 \u2029';
  s.project.memo = evil;
  s.files[0].text = evil + '\n\n' + s.files[0].text;
  s.codes[0].name = 'Code </script><img src=x>';
  const html = W.createHtml(s, AT);
  assert.ok(!html.includes(evil));
  assert.ok(!html.includes('<img src=x onerror='));
  assert.equal((html.match(/<script/g) || []).length, 2, 'research text cannot add a script element');
  const data = embedded(html).data;
  assert.equal(data.project.memo, evil);
  assert.equal(data.files[0].text, s.files[0].text);
  assert.equal(data.codes[0].name, s.codes[0].name);
  assert.doesNotMatch(runtime(html), /__t07Pwned/);
});

test('the inline runtime is valid JavaScript and an empty project has a complete page', () => {
  const empty = snapshot();
  empty.files = []; empty.codes = []; empty.codings = []; empty.passageMemos = [];
  empty.project.memo = '';
  const html = W.createHtml(empty, AT);
  assert.equal(embedded(html).data.files.length, 0);
  assert.doesNotThrow(() => new vm.Script(runtime(html), { filename:'margin-web-export-runtime.js' }));
});

test('web-page names use the existing safe-name rules and an html extension', () => {
  assert.equal(W.downloadName('  My / study: teachers  '), 'My - study - teachers.html');
  assert.equal(W.downloadName('   '), 'marginQDA project.html');
  assert.equal(W.downloadName('name...'), 'name.html');
  assert.ok(Array.from(W.downloadName('😀'.repeat(100))).length <= 80 + '.html'.length);
});

test('large transcript text is copied exactly without changing offsets', () => {
  const s = snapshot();
  s.files = [s.files[0]];
  s.files[0].text = 'word '.repeat(200000) + 'end.';
  s.files[0].words = 200001;
  s.codings[0].start = 1000;
  s.codings[0].end = 1005;
  s.codings[0].text = s.files[0].text.slice(1000, 1005);
  s.codings = [s.codings[0]];
  s.passageMemos = [];
  const data = embedded(W.createHtml(s, AT)).data;
  assert.equal(data.files[0].text.length, s.files[0].text.length);
  assert.equal(data.files[0].text, s.files[0].text);
  assert.equal(data.codings[0].text, 'word ');
});

test('a code or memo that points at something gone is left out and counted, not a blank page', () => {
  const s = snapshot();
  s.codings.push({ id:'x1', projectId:'p1', fileId:'gone', codeId:'k1', start:0, end:3, text:'abc', created:AT });
  s.codings.push({ id:'x2', projectId:'p1', fileId:'f1', codeId:'gone', start:0, end:5, text:'Alpha', created:AT });
  s.passageMemos.push({ id:'x3', projectId:'p1', fileId:'gone', start:0, end:3, text:'abc', memo:'Lost.', created:AT, modified:AT });
  const data = embedded(W.createHtml(s, AT)).data;
  assert.equal(data.lost, 3);
  assert.equal(data.codings.length, 3);
  assert.equal(data.passageMemos.length, 3);
});

test('every line of a linked transcript has the time of its first word, and an empty line has none', () => {
  const s = snapshot();
  s.files[2].text = 'one two\n\nthree\n\n\n\nfour';
  s.files[2].timing.marks = [0, 3, 1000, 1200, 4, 7, 1300, 1500, 9, 14, 65000, 65500, 18, 22, 3661000, 3662000];
  assert.deepEqual(embedded(W.createHtml(s, AT)).data.files[2].times, [1000, 65000, null, 3661000]);
});
