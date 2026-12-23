// SPDX-License-Identifier: AGPL-3.0-only
// The one way any part of marginQDA asks an AI something. It writes the request in the AI log first, sends it, and writes the answer.
// Also: what this computer can do, and the tests of each connection. Tests send none of a project's words.
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var A = isNode ? require('./ai.js') : root.MarginAI;
  var STOPPED = 'Stopped. The answer was not kept.';
  var SETTINGS = 'ai', KEY = 'ai-key:';
  var BUILTIN_WINDOW = 4096;

  // ---------- the two sealed pages ----------

  // Sends one message through a new hidden frame and gives back { status, text }. quiet: how long to wait with no sign of life.
  function viaFrame(page, sandbox, target, message, signal, quiet) {
    return new Promise(function (resolve, reject) {
      var frame = document.createElement('iframe'), timer = null, done = false;
      frame.setAttribute('sandbox', sandbox);
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.hidden = true;
      frame.src = page;
      function end(error, answer) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        root.removeEventListener('message', hear);
        if (signal) signal.removeEventListener('abort', stop);
        frame.remove();   // this also stops a request that is still running
        if (error) reject(error); else resolve(answer);
      }
      function stop() { end(A.fail('stopped', STOPPED)); }
      function watch(ms) { clearTimeout(timer); timer = setTimeout(function () { end(null, { status: 0, text: '', slow: true }); }, ms); }
      function hear(ev) {
        if (ev.source !== frame.contentWindow || !ev.data) return;
        if (ev.data.type === 'ready') { watch(quiet); frame.contentWindow.postMessage(message, target); }
        else if (ev.data.type === 'more') watch(quiet);
        else if (ev.data.type === 'answer') end(null, { status: ev.data.status, text: String(ev.data.text) });
      }
      if (signal && signal.aborted) { stop(); return; }
      if (signal) signal.addEventListener('abort', stop);
      root.addEventListener('message', hear);
      watch(20000);
      document.body.appendChild(frame);
    });
  }
  function cloudFrame(request, signal) {
    return viaFrame('ai-cloud.html', 'allow-scripts', '*', Object.assign({ type: 'send' }, request), signal, 15 * 60000);
  }
  function ollamaFrame(request, signal) {
    return viaFrame('ai-ollama.html', 'allow-scripts allow-same-origin', root.location.origin, Object.assign({ type: 'send' }, request), signal, 15 * 60000);
  }

  // ---------- the built-in AI: Chrome's own, or a small open model in WebLLM ----------

  // Sent to the worker as text, so it may use nothing from outside itself.
  function workerMain() {
    var engine = null;
    self.onmessage = async function (ev) {
      var m = ev.data;
      try {
        if (m.type === 'load') {
          if (!(self.navigator.gpu && await self.navigator.gpu.requestAdapter())) throw new Error('No graphics chip adapter');
          var files = m.files;
          files['margin.wasm'] = new Blob([m.wasm]);
          var find = function (key) {
            var address = String(key && key.url || key), name = Object.keys(files).find(function (n) { return address.endsWith('/' + n); });
            return name ? new Response(files[name]) : undefined;
          };
          // The library looks for its files in the browser's cache and then on the web. Both are replaced by the files in memory.
          var cache = { match: async function (k) { return find(k); }, keys: async function () { return []; }, put: async function () {},
            add: async function () { throw new Error('not in memory'); }, delete: async function () { return true; } };
          Object.defineProperty(self, 'caches', { configurable: true, value: { open: async function () { return cache; }, has: async function () { return true; }, delete: async function () { return true; } } });
          ['indexedDB', 'BroadcastChannel'].forEach(function (n) {
            for (var at = self; at; at = Object.getPrototypeOf(at)) delete at[n];
            Object.defineProperty(self, n, { value: undefined });
          });   // the library has no use for what marginQDA keeps
          self.fetch = async function (k) { return find(k) || new Response(null, { status: 404 }); };
          var url = URL.createObjectURL(new Blob([m.lib], { type: 'text/javascript' }));
          var lib = await import(url);
          URL.revokeObjectURL(url);
          engine = new lib.MLCEngine({ logLevel: 'SILENT', appConfig: { cacheBackend: 'cache', model_list: [{ model: 'https://margin.invalid/model/resolve/main/',
            model_id: 'margin', model_lib: 'https://margin.invalid/margin.wasm',
            overrides: { context_window_size: m.window, max_history_size: 1, conv_config: { stop_token_ids: [248046, 248044] } } }] } });
          await engine.reload('margin');
          files = {};
          m.files = m.wasm = m.lib = null;
          self.postMessage({ type: 'loaded' });
        } else if (m.type === 'run') {
          var r = await engine.chat.completions.create({ messages: m.messages, max_tokens: m.maxTokens, temperature: 0, extra_body: { enable_thinking: false } });
          var c = r.choices[0];
          self.postMessage({ type: 'result', text: c.message.content || '', cut: c.finish_reason === 'length' });
        }
      } catch (e) {
        self.postMessage({ type: 'error', message: String(e && e.message || e) });
      }
    };
  }
  function createWorker() {
    var url = URL.createObjectURL(new Blob(['(' + workerMain.toString() + ')();'], { type: 'text/javascript' }));
    var worker = new root.Worker(url), end = worker.terminate.bind(worker);
    worker.terminate = function () { end(); URL.revokeObjectURL(url); };
    return worker;
  }

  // tabs: a channel to marginQDA's other tabs, or nothing.
  // deps (for tests): cloud, ollama, models, sources, createWorker, languageModel, location.
  // store(): the project store. The key of a session is kept in this function only.
  function create(o) {
    var deps = o.deps || {};
    var sendCloud = deps.cloud || cloudFrame, sendOllama = deps.ollama || ollamaFrame;
    var Models = deps.models || root.MarginModels;
    var sessionKeys = {}, running = new Set(), worker = null, idle = null, line = Promise.resolve();

    function where() { return deps.location || root.location; }
    function chromeAi() { return 'languageModel' in deps ? deps.languageModel : root.LanguageModel; }
    var LANGUAGE = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };

    // ----- settings: { choice: 'builtin' | 'ollama' | 'claude' | 'openai' | 'gemini' | null, models: { [provider]: id } } -----

    function tidy(s) {
      var p = s && A.provider(s.choice);
      return { id: SETTINGS, choice: p ? p.id : null, models: Object.assign({}, s && s.models), paidGemini: !!(s && s.paidGemini) };
    }
    async function settings() { return tidy(await o.store().getSetting(SETTINGS)); }
    function change(fn) { return o.store().changeSetting(SETTINGS, function (s) { var n = tidy(s); fn(n); return n; }); }

    async function keyFor(p) {
      if (sessionKeys[p]) return sessionKeys[p];
      var kept = await o.store().getSetting(KEY + p);
      return kept && kept.key || '';
    }
    async function setKey(p, key, remember) {
      if (remember) await o.store().putSetting({ id: KEY + p, key: key }); else await o.store().deleteSetting(KEY + p);
      sessionKeys[p] = key;
    }
    // Is there a key, and is it kept after this page closes?
    async function keyState(p) {
      var kept = await o.store().getSetting(KEY + p);
      return { has: !!(sessionKeys[p] || kept), remembered: !!kept };
    }
    async function forgetKey(p) {
      delete sessionKeys[p];
      try { await o.store().deleteSetting(KEY + p); }
      finally { if (o.tabs) o.tabs.postMessage({ forget: p }); }   // after it is gone, so that another tab does not find it again
    }
    if (o.tabs) o.tabs.onmessage = function (ev) { if (ev.data && A.provider(ev.data.forget)) { delete sessionKeys[ev.data.forget]; if (o.onForget) o.onForget(ev.data.forget); } };   // forgotten in another tab

    // ----- what this computer can do -----

    async function chromeState() {
      var L = chromeAi();
      if (!L || !L.availability) return null;
      try { return await L.availability(LANGUAGE); } catch (e) { return null; }
    }
    async function lookForOllama(signal) {
      var r = await sendOllama({ path: '/api/tags' }, signal);
      if (r.status !== 200) return { state: r.status === 'blocked' || r.status === 403 ? 'blocked' : 'absent', models: [], hidden: 0 };
      var t = A.readTags(r.text);
      return { state: t.models.length ? 'ready' : 'empty', models: t.models, hidden: t.hidden };
    }
    // Looks at the graphics chip, the memory and the browser, and asks whether Ollama answers. Sends nothing anywhere else.
    async function check() {
      // Half a minute leaves time to answer the browser's question about looking for programs on this computer.
      var wait = new AbortController(), timer = setTimeout(function () { wait.abort(); }, deps.checkMs || 30000);
      var r = await Promise.all([Models.probe(), chromeState(), lookForOllama(wait.signal).catch(function () { return { state: 'absent', models: [], hidden: 0 }; }), Models.installed().catch(function () { return []; })]);
      clearTimeout(timer);
      return { gpu: r[0].gpu, fp16: r[0].fp16, memoryGB: r[0].memoryGB, chrome: r[1], ollama: r[2].state, ollamaModels: r[2].models, ollamaHidden: r[2].hidden,
        helper: r[3].some(function (m) { return m.id === 'helper'; }) };
    }

    // ----- sending -----

    async function askCloud(p, r, signal) {
      var a = await sendCloud(A.cloudRequest(p, r), signal);
      if (a.slow) throw tooSlow(A.PROVIDERS[p].name);
      if (a.status !== 200) throw A.cloudError(p, a.status, a.text, r.key);
      return A.readAnswer(p, a.text);
    }
    function tooSlow(name) { return A.fail('slow', name + ' took too long to answer, so marginQDA stopped waiting. Try again, or try a shorter passage.'); }
    function ollamaFailed(a) { return a.slow ? tooSlow('Ollama') : A.ollamaError(a.status === 0 ? 'absent' : a.status === 403 ? 'blocked' : a.status, a.text); }
    async function askOllama(r, signal) {
      var s = await sendOllama({ path: '/api/show', body: JSON.stringify({ model: r.model }) }, signal);
      if (s.status !== 200) throw ollamaFailed(s);
      var show = A.readShow(s.text);
      if (show.remote || A.readTags(JSON.stringify({ models: [{ name: r.model }] })).hidden) {
        throw A.fail('remote', 'That Ollama model runs on Ollama\'s own computers, not on this one, so marginQDA will not use it. Choose another model.');
      }
      var a = await sendOllama(A.ollamaRequest(r, show), signal);
      if (a.status !== 200) throw ollamaFailed(a);
      return A.readOllama(a.text);
    }

    var CHROME_FAILED = 'The built-in AI could not answer. Close other programs to free some memory, then try again.';
    async function askChrome(r, signal, onProgress) {
      var session, out;
      try {
        session = await chromeAi().create(Object.assign({ signal: signal,
          monitor: function (m) { m.addEventListener('downloadprogress', function (e) { if (onProgress) onProgress(e.loaded); }); }
        }, LANGUAGE, r.system ? { initialPrompts: [{ role: 'system', content: r.system }] } : {}));
        out = await session.prompt(r.prompt, { signal: signal });
      } catch (e) {
        if (signal && signal.aborted) throw A.fail('stopped', STOPPED);
        if (e && e.name === 'QuotaExceededError') throw A.fail('long', 'That is too long for the built-in AI. Try a shorter passage.');
        if (e && e.name === 'NotAllowedError') throw A.fail('refused', 'The built-in AI would not answer this. Try a shorter passage, or another AI.');
        var f = A.fail('builtin', CHROME_FAILED);
        f.detail = String(e && e.message || e).slice(0, 300);
        throw f;
      } finally { if (session) session.destroy(); }
      return A.finish('The built-in AI', String(out), 'Chrome built-in (Gemini Nano)', false, false);
    }

    function dropWorker() { clearTimeout(idle); if (worker) worker.terminate(); worker = null; }
    // One message to the worker and its answer. A stop ends the worker: the model cannot be interrupted any other way.
    function tell(w, message, signal) {
      return new Promise(function (resolve, reject) {
        function drop() { clearTimeout(timer); if (worker === w) dropWorker(); else w.terminate(); }
        function stop() { drop(); reject(A.fail('stopped', STOPPED)); }
        var timer = setTimeout(function () { drop(); if (signal) signal.removeEventListener('abort', stop); reject(tooSlow('The built-in AI')); }, deps.workerMs || 5 * 60000);
        if (signal && signal.aborted) { stop(); return; }
        if (signal) signal.addEventListener('abort', stop);
        w.onmessage = function (ev) {
          clearTimeout(timer);
          if (signal) signal.removeEventListener('abort', stop);
          if (ev.data.type !== 'error') { resolve(ev.data); return; }
          if (worker === w) dropWorker();
          var e = A.fail('builtin', 'The built-in AI could not run on this computer\'s graphics chip. Close other tabs and programs, then try again.');
          e.detail = ev.data.message.slice(0, 300);
          reject(e);
        };
        w.onerror = function (ev) { w.onmessage({ data: { type: 'error', message: String(ev && ev.message || 'worker stopped') } }); };
        w.postMessage(message);
      });
    }
    async function sources() {
      if (deps.sources) return deps.sources();
      try { return await root.MarginTranscribe.unpack(['vendor/ai-lib.js', 'vendor/ai-wasm.js'], 'MarginAISources'); }
      catch (e) { throw A.fail('engine', 'The built-in AI could not be opened. Check that all of marginQDA\'s files are there, then reload the page.'); }
    }
    // Thinking is turned off, but the model may still write an empty or a short block of it first. That is not the answer.
    function afterThinking(text) {
      var end = /^\s*<think>/.test(text) ? text.indexOf('</think>') : -1;
      return (end < 0 ? text : text.slice(end + 8)).trim();
    }
    // The model stays loaded for two minutes, so that the next question starts at once, and then gives its memory back.
    function askHelper(r, signal) {
      var mine = line.then(async function () {
        var max = r.maxTokens || 800;
        if (A.tokens((r.system || '') + r.prompt) + max + 100 > BUILTIN_WINDOW) throw A.fail('long', 'That is too long for the built-in AI. Try a shorter passage.');
        if (signal && signal.aborted) throw A.fail('stopped', STOPPED);
        clearTimeout(idle);
        if (!worker) {
          var files = await Models.read('helper', 'gpu'), s = await sources();
          if (signal && signal.aborted) throw A.fail('stopped', STOPPED);
          var w = worker = (deps.createWorker || createWorker)();
          await tell(w, { type: 'load', files: files, lib: s.lib, wasm: s.wasm, window: BUILTIN_WINDOW }, signal);
        }
        var a = await tell(worker, { type: 'run', messages: A.chat('', r.system, r.prompt).messages, maxTokens: max }, signal);
        idle = setTimeout(dropWorker, 120000);
        return A.finish('The built-in AI', afterThinking(a.text), 'Qwen3.5 2B in WebLLM', a.cut, false);
      });
      line = mine.catch(function () {});
      return mine;
    }

    function connect(p, r, signal, onProgress) {
      if (p === 'ollama') return askOllama(r, signal);
      if (p !== 'builtin') return askCloud(p, r, signal);
      return r.kind === 'chrome' ? askChrome(r, signal, onProgress) : askHelper(r, signal);
    }

    // ----- tests of a connection: a fixed sentence, or only a list of models. Never a project's words. -----

    var TEST = { system: 'You are checking a connection.', prompt: 'Reply with the single word: ready', maxTokens: 50, think: false };

    // Checks a key by asking for the list of models. Resolves to { models, first }.
    async function testKey(p, key, signal) {
      var a = await sendCloud(A.listRequest(p, key), signal);
      if (a.slow) throw tooSlow(A.PROVIDERS[p].company);
      if (a.status !== 200) throw A.cloudError(p, a.status, a.text, key, true);
      var models = A.readModels(p, a.text);
      if (!models.length) throw A.fail('model', A.PROVIDERS[p].company + ' accepted this key, but it cannot use any ' + A.PROVIDERS[p].name + ' model that writes text.');
      return { models: models, first: A.firstModel(p, models) };
    }
    async function testOllama(model, signal) { return askOllama(Object.assign({ model: model }, TEST), signal); }
    async function testBuiltin(kind, signal, onProgress) { return connect('builtin', Object.assign({ kind: kind }, TEST), signal, onProgress); }

    // ----- what the rest of marginQDA uses -----

    // What still has to be done before this project can use AI: null (nothing), 'place', 'choose', 'model', 'key' or 'permission'.
    async function missing(project, now) {
      if (A.placeProblem(where())) return 'place';
      var s = now || await settings();
      if (!s.choice) return 'choose';
      if (s.choice !== 'builtin' && !s.models[s.choice]) return 'model';
      if (s.choice === 'builtin' && s.models.builtin !== 'chrome' && !(await Models.installed()).some(function (m) { return m.id === 'helper'; })) return 'model';   // it was deleted
      if (A.PROVIDERS[s.choice].place !== 'cloud') return null;
      if (!(await keyFor(s.choice))) return 'key';
      return project && project.aiAllowed && project.aiAllowed[s.choice] ? null : 'permission';
    }

    // The AI this project would use now, once everything is set up. Throws code 'setup' otherwise; need says what to do first.
    async function using(projectId) {
      var project = await o.store().getProject(projectId), s = await settings();
      if (!project) throw A.fail('gone', 'That project could not be found, so nothing was sent.');
      var need = await missing(project, s), kind = s.models.builtin === 'chrome' ? 'chrome' : 'webllm';
      if (need) { var x = A.fail('setup', 'AI is not set up for this project yet, so nothing was sent.'); x.need = need; throw x; }
      return { provider: s.choice, kind: s.choice === 'builtin' ? kind : null,
        model: s.choice !== 'builtin' ? s.models[s.choice] : kind === 'chrome' ? 'Chrome built-in (Gemini Nano)' : 'Qwen3.5 2B in WebLLM' };
    }
    // For work that takes several requests: which AI, and how many tokens of instructions and words fit in each (count them
    // with MarginAI.tokens). Give the plan back to ask(), so that the work cannot move to another AI half way.
    async function plan(projectId, maxTokens, signal) {
      var u = await using(projectId), room = A.CLOUD_ROOM;
      if (u.provider === 'builtin') room = BUILTIN_WINDOW - (maxTokens || 800) - 100;
      if (u.provider === 'ollama') {
        var s = await sendOllama({ path: '/api/show', body: JSON.stringify({ model: u.model }) }, signal);
        if (s.status !== 200) throw ollamaFailed(s);
        room = A.ollamaRoom({ maxTokens: maxTokens }, A.readShow(s.text));
      }
      return Object.assign(u, { room: Math.max(0, room), maxTokens: maxTokens });
    }

    // r: { projectId, purpose (plain words for the log), system, prompt, maxTokens, signal, plan (from plan(), if used), think (false: no thinking first, in Ollama),
    //      from (for the log: { fileId, file, scope, start, end } of the words in the transcript, and ask, part, parts if they are read for a question),
    //      answer (for the log: { ask, cites, used } of the written answer to a question),
    //      themes (for the log: { cites, codes } of a request for themes) }.
    // Resolves to { text, model, entry }. Rejects with an Error whose message is ready to show.
    async function ask(r) {
      try { return await askOnce(r); }
      catch (e) { throw e && e.code && typeof e.code === 'string' ? e : A.fail('failed', 'marginQDA could not read or save what it needs in this browser, so the AI was not used. Reload the page and try again.'); }
    }
    async function askOnce(r) {
      var store = o.store(), u = await using(r.projectId), p = u.provider, v = A.PROVIDERS[p], kind = u.kind, model = u.model;
      if (r.plan && (r.plan.provider !== p || r.plan.model !== model)) throw A.fail('changed', 'The AI was changed while this was running, so marginQDA stopped. Start again to use the new one.');
      var key = v.place === 'cloud' ? await keyFor(p) : null;
      var job = { projectId: r.projectId, control: new AbortController() }, signal = job.control.signal;
      var stop = function () { job.control.abort(); };
      if (r.signal) { if (r.signal.aborted) throw A.fail('stopped', STOPPED); r.signal.addEventListener('abort', stop); }
      running.add(job);
      try {
        var log = await startLog(store, r.projectId, { purpose: r.purpose, place: v.place, provider: p, model: model, sentTo: v.sentTo, system: r.system || '', prompt: r.prompt, from: r.from, answer: r.answer, themes: r.themes });
        if (log.error) throw A.fail(log.missing ? 'gone' : 'log', log.error);
        if (signal.aborted) { await finishLog(store, log.entry.id, { status: 'stopped', error: 'Stopped before anything was sent.' }); throw A.fail('stopped', STOPPED); }
        var answer, error = null;
        try { answer = await connect(p, { model: model, kind: kind, system: r.system || '', prompt: r.prompt, maxTokens: r.maxTokens || (r.plan && r.plan.maxTokens), think: r.think, key: key }, signal); }
        catch (e) { error = e && e.code ? e : A.fail('failed', 'The AI could not answer. Try again.'); }
        if (signal.aborted && !error) error = A.fail('stopped', STOPPED);
        var end = await finishLog(store, log.entry.id, error
          ? { status: error.code === 'stopped' ? 'stopped' : 'failed', error: error.message + (error.detail ? ' (' + error.detail + ')' : ''), response: error.response || '' }
          : { status: 'done', response: answer.text, model: answer.model });
        if (error) { error.entry = log.entry; throw error; }
        if (end.error) throw A.fail('gone', end.error);
        return { text: answer.text, model: answer.model || model, entry: end.entry };
      } finally {
        running.delete(job);
        if (r.signal) r.signal.removeEventListener('abort', stop);
      }
    }

    // A full disk must not look like an AI problem, and nothing is sent that cannot be written down.
    async function startLog(store, id, entry) {
      try { return await store.startAiLog(id, entry); }
      catch (e) { throw A.fail('log', 'marginQDA could not write this in the AI log, so nothing was sent. This computer may be out of disk space.'); }
    }
    async function finishLog(store, id, done) {
      try { return await store.finishAiLog(id, done); }
      catch (e) {
        if (done.status !== 'done') return {};   // the first problem is the one to show; the log says that no answer was recorded
        var x = A.fail('log', 'The AI answered, but marginQDA could not write the answer in the AI log. This computer may be out of disk space. Make some room, then try again.');
        x.response = done.response;
        throw x;
      }
    }

    // Stops every request, or only those of one project.
    function stop(projectId) { running.forEach(function (j) { if (!projectId || j.projectId === projectId) j.control.abort(); }); }
    function forgetAll() { stop(); dropWorker(); sessionKeys = {}; }   // all marginQDA data is being removed

    return { settings: settings, change: change, setKey: setKey, keyFor: keyFor, keyState: keyState, forgetKey: forgetKey, check: check, lookForOllama: lookForOllama,
      testKey: testKey, testOllama: testOllama, testBuiltin: testBuiltin, missing: missing, plan: plan, ask: ask, stop: stop, forgetAll: forgetAll,
      running: function () { return running.size > 0; }, placeProblem: function () { return A.placeProblem(where()); } };
  }

  var api = { create: create, viaFrame: viaFrame };
  if (isNode) module.exports = api; else root.MarginAIClient = api;
})(typeof window !== 'undefined' ? window : globalThis);
