// SPDX-License-Identifier: AGPL-3.0-only
// AI connections: the choices, what each request looks like, what each answer means, and plain words for what went wrong.
// No screens and no network here. The page itself cannot reach the internet: two small pages do the sending (ai-cloud.html
// and ai-ollama.html), each allowed to reach only its own addresses.
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;

  // place: 'computer' (words stay here) or 'cloud' (words leave). sentTo is what the log records.
  var PROVIDERS = {
    builtin: { id: 'builtin', name: 'Built-in AI', place: 'computer', sentTo: 'Nowhere. It ran inside this browser.' },
    ollama: { id: 'ollama', name: 'Ollama', place: 'computer', sentTo: 'Nowhere. It ran in Ollama on this computer.' },
    claude: { id: 'claude', name: 'Claude', company: 'Anthropic', place: 'cloud', sentTo: 'Anthropic (api.anthropic.com)',
      host: 'https://api.anthropic.com/', keys: 'platform.claude.com/settings/keys', starts: 'sk-ant-',
      terms: 'Anthropic says it does not train its AI on words sent with a key, and deletes them within 30 days, with some exceptions.' },
    openai: { id: 'openai', name: 'ChatGPT', company: 'OpenAI', place: 'cloud', sentTo: 'OpenAI (api.openai.com)',
      host: 'https://api.openai.com/', keys: 'platform.openai.com/api-keys', starts: 'sk-',
      terms: 'OpenAI says it does not train its AI on words sent with a key, and may keep them for up to 30 days to look for misuse. marginQDA asks it not to store them longer.' },
    gemini: { id: 'gemini', name: 'Gemini', company: 'Google', place: 'cloud', sentTo: 'Google (generativelanguage.googleapis.com)',
      host: 'https://generativelanguage.googleapis.com/', keys: 'aistudio.google.com/api-keys', starts: '',
      terms: 'With a free key, Google may use your words to improve its products, and people at Google may read them. A free key is not safe for words from people in your study. Use a key from a paid plan.' }
  };
  var CLOUD = ['claude', 'openai', 'gemini'];
  function provider(id) { return Object.prototype.hasOwnProperty.call(PROVIDERS, id) ? PROVIDERS[id] : null; }

  function fail(code, message) { var e = new Error(message); e.code = code; return e; }

  // ---------- where the page was opened ----------

  // null when AI can be used, else why not. A page opened as a file has no address that an AI program can be told to trust.
  function placeProblem(loc) {
    if (loc.protocol === 'file:') {
      return 'AI does not work in this copy, because you opened marginQDA as a file on your computer. ' +
        'To use AI, open marginQDA at https://marginqda.com, or from an address that starts with http://localhost. ' +
        'Everything else in marginQDA works here. To move a project, use Save project as a file here, then open that file there.';
    }
    if (loc.protocol === 'https:' || (loc.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(loc.hostname))) return null;
    return 'AI does not work at this address, because it does not start with https. Open marginQDA at https://marginqda.com to use AI.';
  }

  // ---------- which choice to recommend ----------

  // env: { gpu, fp16, memoryGB (null if the browser will not say), chrome: 'available' | 'downloadable' | 'downloading' | 'unavailable' | null,
  //        ollama: 'ready' | 'empty' | 'blocked' | 'absent' }.
  function builtinKind(env) {
    if (env.chrome === 'available' || env.chrome === 'downloadable' || env.chrome === 'downloading') return 'chrome';
    return env.gpu && env.fp16 ? 'webllm' : null;
  }
  // The jobs that the built-in AI does well enough, each shown by a real test. Suggesting codes is not one: on a real interview,
  // 2 of its 6 suggestions were useful. While this is empty, nobody new is offered the built-in AI.
  var BUILTIN_JOBS = [];
  function canDo(p, work) { return !!p && (p !== 'builtin' || BUILTIN_JOBS.indexOf(work) !== -1); }
  // Never recommends sending words away while something on this computer can do the work, and never the built-in AI.
  function recommend(env) {
    if (env.ollama === 'ready') return { choice: 'ollama', why: 'Ollama is already running on this computer. No words leave this computer.' };
    if (env.ollama === 'empty') return { choice: 'ollama', why: 'Ollama is already on this computer. It only needs a model. No words leave this computer.' };
    if (env.ollama === 'blocked') return { choice: 'ollama', why: 'Ollama is already running on this computer. It needs one setting changed before marginQDA can use it. No words leave this computer.' };
    if (env.memoryGB !== null && env.memoryGB >= 16) return { choice: 'ollama', why: 'This computer has enough memory to run a good AI by itself. You will install one free program. No words leave this computer.' };
    if (env.memoryGB === null || env.memoryGB >= 8) return { choice: 'ollama', why: 'Ollama is a free program that can run AI on this computer. No words leave this computer. With less than 16 GB of memory it has to be a small model, which makes more mistakes.' };
    return { choice: 'key', why: 'This computer looks too small to run an AI by itself. Read the warning before you choose this: your words will leave this computer. You can also code without AI.' };
  }

  // ---------- requests ----------

  function origin(p) { return PROVIDERS[p].host.replace(/\/$/, ''); }
  function headersFor(p, key) {
    var h = { 'content-type': 'application/json' };
    if (p === 'claude') {
      h['x-api-key'] = key;
      h['anthropic-version'] = '2026-10-21';
      h['anthropic-dangerous-direct-browser-access'] = 'true';
    } else if (p === 'openai') h.authorization = 'Bearer ' + key;
    else h['x-goog-api-key'] = key;
    return h;
  }

  // The OpenAI style, used as it is for OpenAI and the built-in model.
  function chat(model, system, prompt) {
    var messages = [];
    if (system) messages.push({ role: 'system', content: system });
    messages.push({ role: 'user', content: prompt });
    return { model: model, messages: messages };
  }

  // Newer models think before they answer, and the thinking counts towards the limit, so the limit sent is roomier than the answer needs.
  var THINKING = 8000;

  // r: { model, system, prompt, maxTokens, key }.
  function cloudRequest(p, r) {
    var max = (r.maxTokens || 4000) + THINKING, body, path;
    if (p === 'claude') {
      path = '/v1/messages';
      body = { model: r.model, max_tokens: max, messages: [{ role: 'user', content: r.prompt }] };
      if (r.system) body.system = r.system;
    } else if (p === 'openai') {
      path = '/v1/chat/completions';
      body = Object.assign(chat(r.model, r.system, r.prompt), { max_completion_tokens: max, store: false });
    } else {
      path = '/v1beta/models/' + encodeURIComponent(r.model) + ':generateContent';
      body = { contents: [{ role: 'user', parts: [{ text: r.prompt }] }], generationConfig: { maxOutputTokens: max } };
      if (r.system) body.systemInstruction = { parts: [{ text: r.system }] };
    }
    return { url: origin(p) + path, method: 'POST', headers: headersFor(p, r.key), body: JSON.stringify(body) };
  }

  // Asking which models a key can use checks the key without sending any words.
  function listRequest(p, key) {
    var path = p === 'claude' ? '/v1/models?limit=100' : p === 'openai' ? '/v1/models' : '/v1beta/models?pageSize=200';
    return { url: origin(p) + path, method: 'GET', headers: headersFor(p, key), body: null };
  }

  function parse(text) { try { return JSON.parse(text); } catch (e) { return null; } }
  function list(x) { return Array.isArray(x) ? x : []; }
  function str(x) { return typeof x === 'string' ? x : ''; }

  // [{ id, name }], the ones that can write text, newest first where the company says how new they are.
  function readModels(p, text) {
    var d = parse(text) || {};
    if (p === 'claude') return list(d.data).filter(function (m) { return m && str(m.id); }).map(function (m) { return { id: m.id, name: str(m.display_name) || m.id }; });
    if (p === 'openai') {   // not the oldest ones: they hold too few words
      return list(d.data).filter(function (m) {
        return m && !/^gpt-(3|4(-|$))/.test(str(m.id)) && /^(gpt-|chatgpt-|o\d)/.test(str(m.id)) && !/(-pro\b|deep-research|audio|realtime|image|tts|transcribe|search|instruct|codex|embedding|moderation)/.test(m.id);
      }).sort(function (a, b) { return (b.created || 0) - (a.created || 0) || (a.id < b.id ? -1 : 1); }).map(function (m) { return { id: m.id, name: m.id }; });
    }
    return list(d.models).filter(function (m) {
      return m && /^models\/(gemini|gemma)/.test(str(m.name)) && list(m.supportedGenerationMethods).indexOf('generateContent') !== -1 &&
        !/(image|tts|audio|live|embedding|robotics|computer-use)/.test(m.name);
    }).map(function (m) { return { id: m.name.slice(7), name: str(m.displayName) || m.name.slice(7) }; });
  }
  // The one to show first. The person can pick another.
  function firstModel(p, models) {
    var like = p === 'claude' ? 'claude-opus-5-6' : null;
    return (models.find(function (m) { return m.id === like; }) || models[0] || { id: '' }).id;
  }

  // What came back: { text, model }. Throws a plain error for a refusal, an empty answer or an answer cut short.
  function readAnswer(p, text) {
    var d = parse(text), out = '', cut = false, refused = false, model = '';
    if (!d) throw fail('answer', 'The answer from ' + PROVIDERS[p].name + ' could not be read. Try again.');
    if (p === 'claude') {
      out = list(d.content).filter(function (b) { return b && b.type === 'text'; }).map(function (b) { return str(b.text); }).join('');
      cut = d.stop_reason === 'max_tokens' || d.stop_reason === 'model_context_window_exceeded';
      refused = d.stop_reason === 'refusal';
      model = str(d.model);
    } else if (p === 'openai') {
      var c = list(d.choices)[0] || {}, m = c.message || {};
      out = str(m.content);
      cut = c.finish_reason === 'length';
      refused = c.finish_reason === 'content_filter' || (!out && !!m.refusal);
      model = str(d.model);
    } else {
      var g = list(d.candidates)[0] || {};
      out = list(g.content && g.content.parts).filter(function (x) { return x && !x.thought; }).map(function (x) { return str(x.text); }).join('');
      cut = g.finishReason === 'MAX_TOKENS';
      refused = !!(d.promptFeedback && d.promptFeedback.blockReason) || (!!g.finishReason && g.finishReason !== 'STOP' && !cut);
      model = str(d.modelVersion);
    }
    return finish(PROVIDERS[p].name, out, model, cut, refused);
  }
  function finish(name, out, model, cut, refused) {
    var e = null;
    if (refused) e = fail('refused', name + ' would not answer this. Its safety rules stopped it. This can happen when an interview is about violence, abuse, drugs or illness. Try a shorter passage, or another AI.');
    else if (cut) e = fail('cut', 'The answer from ' + name + ' was cut off because it was too long. Try a shorter passage.');
    else if (!out.trim()) e = fail('empty', name + ' sent back an empty answer. Try again.');
    if (e) { e.response = out; throw e; }
    return { text: out, model: model };
  }

  // Plain words for a refused request. status 0 means the company could not be reached.
  function cloudError(p, status, text, key, listing) {
    var v = PROVIDERS[p], d = parse(text) || {}, err = d.error || {}, type = str(err.type) + ' ' + str(err.code) + ' ' + str(err.status);
    // The company's own words, for whoever helps with the problem. A key is never shown, even if the company repeats it.
    var said = str(err.message);
    if (key) said = said.split(key).join('(key)');
    said = said.replace(/(sk-|AIza)[A-Za-z0-9_*.-]+/g, '(key)').slice(0, 300);
    function out(code, message) { var e = fail(code, message); e.detail = said; return e; }
    // OpenAI lets a web page read its good answers but not its refusals, so a refusal looks the same as no connection.
    if (!status && p === 'openai' && !listing) return out('network', 'marginQDA got no answer that it can read from OpenAI. The internet connection may be down, or OpenAI may have refused the key or the request. Go to AI settings and choose Test connection to find out.');
    if (!status) return out('network', 'marginQDA could not reach ' + v.company + '. Check your internet connection. If you are on a work or campus network, it may block ' + v.company + '.');
    if (/insufficient_quota|billing/.test(type) || status === 402) return out('money', 'Your ' + v.company + ' account has no credit left, or has reached its spending limit. Add credit on the ' + v.company + ' website, then try again.');
    if (status === 401 || (p === 'gemini' && status === 400 && /api key/i.test(said))) return out('key', v.company + ' did not accept this key. Copy the whole key again and paste it here. If that does not work, make a new key.');
    if (status === 403) return out('permission', v.company + ' knows this key but does not allow it to do this. If your university set up the account, ask them. Otherwise make a new key.');
    if (status === 404) return out('model', 'That ' + v.name + ' model is not available to your account. Choose another model.');
    if (status === 413) return out('long', 'That was too long for ' + v.name + '. Try a shorter passage.');
    if (status === 429) return out('busy', v.company + ' is getting too many requests from this key, or its limit was reached. Wait a minute, then try again.');
    if (status >= 500) return out('busy', v.company + ' is having trouble right now. Nothing is wrong on your computer. Try again in a few minutes.');
    if (status === 400 && /credit balance|billing/i.test(said)) return out('money', 'Your ' + v.company + ' account has no credit left. Add credit on the ' + v.company + ' website, then try again.');
    if (status === 400 && /too long|too large|context|maximum/i.test(said)) return out('long', 'That was too long for this ' + v.name + ' model. Try a shorter passage, or choose another model.');
    return out('request', v.company + ' could not use this request. Choose another model and try again.');
  }

  // ---------- Ollama ----------

  var OLLAMA = 'http://localhost:11434';
  var OLLAMA_NAME = PROVIDERS.ollama.name;

  // A cloud model runs on Ollama's own computers, so its words would leave. Those are never offered, and never used.
  function isRemote(m) { return !!(m && (m.remote_host || m.remote_model)) || /(:|-)cloud$/i.test(str(m && (m.name || m.model))); }
  function isEmbedding(m) {
    var f = str(m && m.details && m.details.family);
    return /bert/i.test(f) || /embed/i.test(str(m && (m.name || m.model)));
  }
  // { models: [{ id, name, bytes }], hidden: number of cloud models left out }.
  function readTags(text) {
    var all = list((parse(text) || {}).models).filter(function (m) { return m && str(m.name || m.model); });
    var models = all.filter(function (m) { return !isRemote(m) && !isEmbedding(m); }).map(function (m) {
      return { id: str(m.model) || m.name, name: str(m.name) || m.model, bytes: typeof m.size === 'number' ? m.size : 0 };
    });
    return { models: models, hidden: all.filter(isRemote).length };
  }
  // The largest Gemma 4 if there is one, else the largest model: bigger models make fewer mistakes.
  function firstOllama(models) {
    var gemma = models.filter(function (m) { return /^gemma4/.test(m.id); });
    return ((gemma.length ? gemma : models).slice().sort(function (a, b) { return b.bytes - a.bytes; })[0] || { id: '' }).id;
  }
  // From /api/show: { context, thinks, remote }.
  function readShow(text) {
    var d = parse(text) || {}, info = d.model_info || {}, key = Object.keys(info).find(function (k) { return /\.context_length$/.test(k); });
    return { context: key && info[key] > 0 ? info[key] : 4096, thinks: list(d.capabilities).indexOf('thinking') !== -1, remote: isRemote(d) };
  }

  // Ollama's own default window is small, and it silently drops what does not fit. So the size is worked out for each request.
  // About 3 letters make one token, counted on the safe side. Scripts like Chinese can use one token or more for each letter.
  function tokens(text) {
    var wide = 0;
    for (var i = 0; i < text.length; i++) if (text.charCodeAt(i) > 0x24f) wide++;
    return Math.ceil((text.length - wide) / 3) + wide * 2;
  }
  var MAX_WINDOW = 65536;
  // Room kept for the answer, and for the thinking before it. Never more than half of a small model's window.
  function roomFor(r, show) { return Math.min((r.maxTokens || 4000) + (show.thinks ? 4000 : 0), Math.floor(Math.min(show.context, MAX_WINDOW) / 2)); }
  // How many tokens of instructions and words fit in one request. The companies' models all hold more than this.
  var CLOUD_ROOM = 100000;
  function ollamaRoom(r, show) { return Math.min(show.context, MAX_WINDOW) - roomFor(r, show) - 200; }
  function windowFor(r, show) {
    var most = Math.min(show.context, MAX_WINDOW), need = tokens(r.system || '') + tokens(r.prompt) + roomFor(r, show) + 200;
    if (need > most) throw fail('long', 'That is too long for this model on this computer. Try a shorter passage.');
    return Math.min(most, Math.max(8192, Math.ceil(need / 4096) * 4096));
  }
  // r: { model, system, prompt, maxTokens, think }.
  function ollamaRequest(r, show) {
    var body = Object.assign(chat(r.model, r.system, r.prompt), { stream: true,
      options: { num_ctx: windowFor(r, show), num_predict: roomFor(r, show) } });
    if (show.thinks) body.think = r.think !== false;
    return { path: '/api/chat', body: JSON.stringify(body) };
  }
  // The answer comes as one JSON object on each line.
  function readOllama(text) {
    var out = '', last = null, error = '', model = '';
    text.split('\n').forEach(function (line) {
      var d = line.trim() ? parse(line) : null;
      if (!d) return;
      if (d.error) error = str(d.error) || 'error';
      if (d.message) out += str(d.message.content);
      if (d.model) model = str(d.model);
      if (d.done) last = d;
    });
    if (error) throw ollamaError(500, JSON.stringify({ error: error }));
    if (!last) throw fail('network', 'Ollama stopped before the answer was finished. Check that Ollama is still running, then try again.');
    return finish(OLLAMA_NAME, out, model, last.done_reason === 'length', false);
  }
  // state: 'absent' (nothing answers), 'blocked' (it answers, but not to this page), or a status number.
  function ollamaError(state, text) {
    var said = str((parse(text) || {}).error).slice(0, 300), e;
    if (state === 'absent') e = fail('absent', 'Ollama did not answer. It may not be installed, or it may not be open. Open Ollama, wait a few seconds, then choose Test connection again. If your browser asked to look for things on this computer, choose Allow.');
    else if (state === 'blocked') e = fail('blocked', 'Ollama is running, but it does not let this page use it yet. Follow the steps under "Let marginQDA use Ollama", then choose Test connection again.');
    else if (state === 404) e = fail('model', 'Ollama does not have that model any more. Choose another model.');
    else if (/memory|resource/i.test(said)) e = fail('memory', 'This computer did not have enough free memory for that model. Close other programs and try again, or choose a smaller model.');
    else e = fail('ollama', 'Ollama could not answer. Quit Ollama, open it again, and try once more.');
    e.detail = said;
    return e;
  }

  // The setting that lets one web address use Ollama. Never '*', which would let every website in.
  function ollamaSteps(os, address) {
    var set = 'OLLAMA_ORIGINS';
    if (os === 'windows') return [
      { text: 'Right-click the Ollama icon near the clock and choose Quit Ollama. If you do not see the icon, choose the small arrow near the clock first.' },
      { text: 'Open the Start menu, type "environment variables", and choose "Edit environment variables for your account".' },
      { text: 'Choose New. For the variable name, enter:', copy: set },
      { text: 'For the variable value, enter:', copy: address },
      { text: 'Choose OK, then OK again. Open Ollama from the Start menu.' }];
    if (os === 'linux') return [
      { text: 'These steps are for Ollama installed with the command on ollama.com. Open a terminal and run:', copy: 'sudo systemctl edit ollama.service' },
      { text: 'A file opens. Near the top, above the line that starts with "### Edits below this comment", add these two lines. Then save and close the file. In the nano editor, press Control+O, Enter, and Control+X.', copy: '[Service]\nEnvironment="' + set + '=' + address + '"' },
      { text: 'Start Ollama again by running:', copy: 'sudo systemctl daemon-reload && sudo systemctl restart ollama' }];
    return [
      { text: 'Open the Terminal app. (Press Command and the space bar, type Terminal, and press Return.)' },
      { text: 'Copy this line, paste it into Terminal, and press Return. Terminal shows nothing back when it works.', copy: 'launchctl setenv ' + set + ' "' + address + '"' },
      { text: 'Choose the Ollama icon at the top of the screen and choose Quit Ollama. Then open Ollama again.' },
      { text: 'Your Mac forgets this setting when it restarts. After each restart, do steps 1 to 3 again.' }];
  }
  function guessOs(ua) { return /Windows/i.test(ua) ? 'windows' : /Mac OS|Macintosh/i.test(ua) ? 'mac' : /Linux|X11|CrOS/i.test(ua) ? 'linux' : 'mac'; }

  // ---------- keys ----------

  // null if it could be a key for p, else what looks wrong. The company has the last word.
  function keyProblem(p, key) {
    var k = String(key || '').trim(), v = PROVIDERS[p];
    if (!k) return 'Paste your ' + v.company + ' key first.';
    if (/[^\x21-\x7e]/.test(k)) return 'A key has no spaces and no accented letters. Copy the whole key again.';
    if (k.length < 20) return 'That is too short to be a key. Copy the whole key again.';
    if (p === 'openai' && k.indexOf('sk-ant-') === 0) return 'That is a key from Anthropic. Choose Claude above, or paste a key from OpenAI.';
    if (v.starts && k.indexOf(v.starts) !== 0) return 'A key from ' + v.company + ' starts with ' + v.starts + '. Check that you copied the right one.';
    if (p === 'gemini' && k.indexOf('sk-') === 0) return 'That does not look like a key from Google. Check that you copied the right one.';
    return null;
  }

  var api = { PROVIDERS: PROVIDERS, CLOUD: CLOUD, OLLAMA: OLLAMA, provider: provider, fail: fail, placeProblem: placeProblem, builtinKind: builtinKind,
    recommend: recommend, BUILTIN_JOBS: BUILTIN_JOBS, canDo: canDo, chat: chat, finish: finish, cloudRequest: cloudRequest, listRequest: listRequest, readModels: readModels, firstModel: firstModel,
    readAnswer: readAnswer, cloudError: cloudError, readTags: readTags, firstOllama: firstOllama, readShow: readShow, tokens: tokens, ollamaRoom: ollamaRoom, CLOUD_ROOM: CLOUD_ROOM,
    windowFor: windowFor, ollamaRequest: ollamaRequest, readOllama: readOllama, ollamaError: ollamaError, ollamaSteps: ollamaSteps,
    guessOs: guessOs, keyProblem: keyProblem };
  if (isNode) module.exports = api; else root.MarginAI = api;
})(typeof window !== 'undefined' ? window : globalThis);
