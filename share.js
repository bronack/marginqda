// SPDX-License-Identifier: AGPL-3.0-only
// What a researcher may choose to send from the AI log to the study of how people work with AI (T16b): numbers and fixed words only.
// Nothing is copied from the log unless it is on a list here, so no word that a person or an AI wrote can be sent.
(function (root) {
  'use strict';

  var FORMAT = 'margin-qda-ai-log', VERSION = 1;
  var COMPANIES = { builtin: 'Built-in AI', ollama: 'Ollama', claude: 'Claude', openai: 'ChatGPT', gemini: 'Gemini' };
  var JOBS = [[/^Suggest codes for a passage$/, 'suggest codes for a passage'], [/^Suggest codes for a transcript(, part \d+ of \d+)?$/, 'suggest codes for a transcript'],
    [/^Answer a question: read part \d+ of \d+$/, 'read for a question'], [/^Answer a question: write the answer from the passages$/, 'write an answer'], [/^Suggest themes for the project$/, 'suggest themes']];
  var JOB_NAMES = JOBS.map(function (x) { return x[1]; }).concat('other');
  var RESULTS = { done: 'answered', failed: 'did not work', stopped: 'stopped', sent: 'no answer recorded' };
  var DECISIONS = ['accepted', 'changed', 'rejected', 'undone'];
  var OTHER = 'other', REMOVED = '[removed]', MOST_MINUTES = 5 * 366 * 24 * 60;

  // A person can give an Ollama model any name, a name of someone in the study too. So a model is only named when every part of its name is a
  // word, a version or a size as AI companies write them, and there is a number in it: Max and Claude are names of people too.
  var WORDS = ('claude opus sonnet haiku fable mythos gpt chatgpt oss codex gemini gemma flash pro lite ultra nano mini max turbo preview exp experimental latest qwen qwq llama ' +
    'mistral mixtral ministral magistral nemo phi deepseek granite command olmo smollm falcon solar glm kimi minimax small medium large tiny it instruct chat text think thinking ' +
    'reasoning distill moe dense vision vl coder code qat gguf mlx').split(' ');
  var CHROME = 'chrome built-in (gemini nano)', MODEL_PART = /^(e?\d{1,3}b|\d{1,4}[mk]|\d[no]|[kovra]\d{1,2}|a\d{1,2}b|fp16|bf16|int[48]|[48]bit|00\d)$/, DATE = /^(20[23]\d((0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01]))?|2[3-9](0[1-9]|1[0-2]))$/;   // 2024, 20251001 or 2411
  function model(name) {
    var s = String(name || '').toLowerCase();
    if (s === CHROME) return s;
    if (s.length > 60 || !/^[a-z][a-z0-9]*([-:_.][a-z0-9]+)*$/.test(s) || !/\d/.test(s)) return OTHER;
    var dates = 0, short = 0;   // numbers of one or two digits: enough for a version and a date, too few for a telephone number
    return s.replace(/[-_:]q\d(_[k01])?(_[sml])?(?=$|-)/, '').split(/[-:_.]/).every(function (x) {
      if (/^\d{1,2}$/.test(x)) return ++short <= 4;
      if (DATE.test(x)) return ++dates <= 1;
      var family = /^([a-z]+)\d{1,2}[no]?$/.exec(x);   // gemma4, qwen3, gemma3n
      return WORDS.indexOf(x) !== -1 || MODEL_PART.test(x) || !!(family && WORDS.indexOf(family[1]) !== -1);
    }) ? s : OTHER;
  }

  function compare(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  function inOrder(log) {
    return log.filter(function (e) { return !e.event; }).sort(function (a, b) { return compare(a.created, b.created) || (a.order || 0) - (b.order || 0) || compare(a.id, b.id); });
  }
  function count(text, tokens) { return text === REMOVED ? null : tokens(String(text || '')); }   // null: not known, because the words were cleared
  function whole(n) { return isFinite(n) && n >= 0 ? Math.round(n) : null; }

  // The rows to send, oldest first. tokens(text): about how many tokens it is.
  function rows(log, tokens) {
    var list = inOrder(log), at = new Map(), start = list.length ? Date.parse(list[0].created) : 0;
    list.forEach(function (e, i) { at.set(e.id, i + 1); });
    return list.map(function (e, i) {
      var row = { n: i + 1, type: e.about ? 'decision' : 'request' };
      if (e.about) {
        row.request = at.get(e.about) || null;
        row.on = e.themes ? 'theme' : 'code';
        row.decision = DECISIONS.indexOf(e.decision) !== -1 ? e.decision : OTHER;
      } else {
        row.job = (JOBS.find(function (x) { return x[0].test(e.purpose); }) || [null, OTHER])[1];
      }
      row.company = Object.prototype.hasOwnProperty.call(COMPANIES, e.provider) ? COMPANIES[e.provider] : OTHER;
      row.model = model(e.model);
      row.minute = whole((Date.parse(e.created) - start) / 60000);
      if (row.minute > MOST_MINUTES) row.minute = null;   // a first entry with a wrong date would make this a date
      if (!e.about) {
        row.seconds = e.finished ? whole((Date.parse(e.finished) - Date.parse(e.created)) / 1000) : null;
        row.tokensSent = count(e.prompt, tokens) === null ? null : tokens(String(e.system || '')) + count(e.prompt, tokens);
        row.tokensBack = count(e.response, tokens);
        row.result = Object.prototype.hasOwnProperty.call(RESULTS, e.status) ? RESULTS[e.status] : OTHER;
      }
      return row;
    });
  }

  // The exact text that is sent. One row on each line, so that a person can read it.
  function body(code, list) {
    return '{"format":"' + FORMAT + '","version":' + VERSION + ',"share":' + JSON.stringify(code) + ',"entries":[\n' + list.map(function (r) { return JSON.stringify(r); }).join(',\n') + '\n]}';
  }
  function deletion(code) { return JSON.stringify({ format: FORMAT, version: VERSION, share: code, delete: true }); }

  // Is this a text that body() could have made? Used for project files, so that nothing else can hide in the log as something shared.
  var KEYS = { request: ['n', 'type', 'job', 'company', 'model', 'minute', 'seconds', 'tokensSent', 'tokensBack', 'result'], decision: ['n', 'type', 'request', 'on', 'decision', 'company', 'model', 'minute'] };
  function values(o) { return Object.keys(o).map(function (k) { return o[k]; }); }
  var FIXED = { job: JOB_NAMES, on: ['code', 'theme'], decision: DECISIONS.concat(OTHER), company: values(COMPANIES).concat(OTHER), result: values(RESULTS).concat(OTHER) };
  function isRow(r) {
    var keys = r && typeof r === 'object' && Object.prototype.hasOwnProperty.call(KEYS, r.type) && KEYS[r.type];
    return !!keys && Object.keys(r).join() === keys.join() && keys.every(function (k) {
      if (k === 'type') return true;
      if (k === 'model') return typeof r.model === 'string' && model(r.model) === r.model;
      if (k === 'minute' && r.minute > MOST_MINUTES) return false;
      if (FIXED[k]) return FIXED[k].indexOf(r[k]) !== -1;
      return r[k] === null || (typeof r[k] === 'number' && isFinite(r[k]) && r[k] >= 0 && Math.floor(r[k]) === r[k]);
    });
  }
  function isBody(text, code) {
    var d;
    try { d = JSON.parse(text); } catch (e) { return false; }
    return !!d && Array.isArray(d.entries) && d.entries.every(isRow) && text === body(code, d.entries);
  }

  // The place on marginQDA's own website that takes what is shared, such as "api/share". Empty: this copy cannot share. Never a full address:
  // the page that sends can only reach the website that marginQDA came from.
  function place(setting, location) {
    var s = String(setting || '').trim(), host = location.hostname;
    if (!/^[a-z0-9_-]+(\/[a-z0-9_-]+)*(\.[a-z]+)?\/?$/i.test(s)) return null;
    if (location.protocol !== 'https:' && !(location.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1'))) return null;
    var href = new URL(s, location.href.split('#')[0].split('?')[0]).href;
    return isAddress(href) ? href : null;   // the log keeps the address, and a project file only takes one of this form
  }
  // The server has to say so itself: a website without the server may answer any address with an ordinary page.
  function taken(answer) {
    if (answer.status !== 200) return false;
    try { return JSON.parse(answer.text).ok === true; } catch (e) { return false; }
  }

  // What an entry about sharing says in the log. Fixed, so that a project file cannot bring other words along in them.
  var PURPOSE = { shared: 'Numbers from this log sent to the study', unshared: 'The study was asked to delete what was sent' };
  function isAddress(s) { return s.length <= 200 && /^https?:\/\/[a-z0-9.\-]+(:\d{1,5})?\/([a-z0-9_\-/.~]|%[0-9a-f]{2})*$/i.test(s); }

  var api = { LISTS: { words: WORDS, chrome: CHROME, part: MODEL_PART, date: DATE, minutes: MOST_MINUTES, keys: KEYS, fixed: FIXED }, PURPOSE: PURPOSE, isAddress: isAddress, rows: rows, body: body, deletion: deletion, isBody: isBody, model: model, place: place, taken: taken, HIDDEN: 'left out' };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MarginShare = api;
})(typeof window !== 'undefined' ? window : globalThis);
