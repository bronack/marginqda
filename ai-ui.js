// SPDX-License-Identifier: AGPL-3.0-only
// The AI screens: the settings (which AI, its set-up and its test, permission for one project), the AI log of a project,
// and the short lines about AI on the home and project screens. The work is in ai.js and ai-client.js.
(function (root) {
  'use strict';
  var A = root.MarginAI;
  var Models = root.MarginModels;
  // What to install: a strong model for 16 GB of memory or more, and a small one below that.
  var PULL = { id: 'gemma4:12b', words: 'Gemma 4, a free model made by Google (about 8 GB). It needs a computer with 16 GB of memory.' };
  var PULL_SMALL = { id: 'qwen3.5:4b', words: 'Qwen3.5 4B, a free model made by Alibaba (about 3.5 GB). It is small enough for most computers, but it makes more mistakes than a larger one.' };
  var NONE = 'No AI is chosen.';
  var PAGE = 25;   // log entries drawn at a time

  function mb(bytes) { return Math.max(1, Math.round(bytes / 1e6)).toLocaleString('en-US') + ' MB'; }
  function gb(bytes) { return (bytes / 1e9).toFixed(1) + ' GB'; }

  // c: { el, store(), busy(), temporary(), go(hash), fieldError, say, fmtDate }
  function create(c) {
    function $(id) { return document.getElementById(id); }
    function channel() { try { return new root.BroadcastChannel('margin-qda-ai'); } catch (e) { return null; } }   // only used to forget a key everywhere
    var client = root.MarginAIClient.create({ store: c.store, tabs: channel(),
      onForget: function (p) {
        if (job || $('ai').hidden) return;
        drawNow().catch(function () {});
        if (picked(CLOUDS) === p) drawCloud().catch(function () {});
      } });
    var project = null;     // the project these settings were opened from, or null
    var env = null;         // what the last check found
    var job = null;         // { kind: 'check' | 'builtin' | 'ollama' | 'key', control, loading } while something runs
    var ollama = [];        // the models Ollama has
    var cloudModels = {};   // provider -> models its key can use
    var visit = 0;          // a newer screen wins
    var reading = null;     // the transcript to go back to, or null
    var asking = null;      // did the person come from a question ('ask') or from the themes ('themes')?
    var BACK = { ask: ['your question', '&ask=new', 'o back to your question, and choose Ask.', 'answer questions'], themes: ['the themes', '&themes=1', 'o back to the themes, and choose Suggest themes.', 'suggest themes'] };
    var RADIOS = document.querySelectorAll('input[name=ai-kind]'), CLOUDS = document.querySelectorAll('input[name=ai-cloud]');

    function text(id, words) { $(id).textContent = words; }
    function hide(id, yes) { $(id).hidden = yes; }
    function message(id, words, kind) {
      var e = $(id);
      if (e.classList.contains('homemsg')) e.className = 'homemsg' + (kind ? ' ' + kind : '');
      e.textContent = words;
    }
    function problem(id, words) {
      var more = $(id).nextElementSibling;
      if (more && more.classList.contains('said')) more.remove();   // the details of the problem before this one
      hide(id, !words);
      text(id, words ? 'Problem: ' + words : '');
    }
    function picked(list) { var r = Array.prototype.find.call(list, function (x) { return x.checked; }); return r ? r.value : null; }
    function pick(list, value) { list.forEach(function (x) { x.checked = x.value === value; }); }
    function describe(p, model) {
      var v = A.PROVIDERS[p];
      if (p === 'builtin') return 'the built-in AI';
      return v.name + (model ? ', with the model ' + model : '');
    }

    // ---------- short lines on the home and project screens ----------

    async function renderHome() {
      var words = client.placeProblem();
      if (!words) {
        var s = await client.settings().catch(function () { return { choice: null }; });
        words = !s.choice ? NONE :
          'marginQDA uses ' + describe(s.choice, s.models[s.choice]) + '. ' + (A.PROVIDERS[s.choice].place === 'cloud'
            ? 'It sends words to ' + A.PROVIDERS[s.choice].company + ', but only for projects where you allow it.' : 'Nothing leaves this computer.');
      }
      text('ai-home-now', words);
    }
    // Which AI this project uses now, and where its words go.
    async function where(p) {
      var words = client.placeProblem();
      if (!words) {
        var s = await client.settings(), v = A.provider(s.choice);
        if (!v) words = NONE;
        else if (v.place === 'computer') words = 'marginQDA uses ' + describe(v.id, s.models[v.id]) + '. Nothing leaves this computer.' + (A.canDo(v.id, 'codes') ? '' : ' It does not suggest codes.') + (A.canDo(v.id, 'ask') ? '' : ' It does not answer questions.') + (A.canDo(v.id, 'themes') ? '' : ' It does not suggest themes.');
        else words = p.aiAllowed && p.aiAllowed[v.id]
          ? 'You allowed ' + v.name + ' for this project. When you use AI here, words from this project go to ' + v.company + '.'
          : 'You have not allowed ' + v.name + ' for this project, so none of its words are sent. You can allow it in AI settings.';
      }
      return words;
    }
    async function renderProject(p) {
      var s = client.placeProblem() ? {} : await client.settings();
      text('ai-project-now', s.choice ? await where(p) : '');
      hide('ai-project-box', !s.choice);   // nothing chosen, nothing to say: the panel leads to AI settings
    }

    // ---------- the settings screen ----------

    // fileId: the transcript the person came from, wanting suggestions. from: 'ask' or 'themes' if they came from there instead.
    async function showSettings(p, fileId, from) {
      var mine = ++visit;
      project = p; reading = fileId || null; asking = p && !fileId && BACK[from] ? from : null;
      text('ai-now-back', asking ? 'Return to ' + BACK[asking][0] : 'Return to the transcript');
      text('ai-back', reading ? 'Back to the transcript' : asking ? 'Back to ' + BACK[asking][0] : p ? 'Back to project' : 'Back to all projects');
      hide('ai-first', true); hide('ai-now-back', true);
      text('ai-for', p ? 'This choice is for all your projects. marginQDA will ask you for each project before it sends words off this computer.' : 'This choice is for all your projects.');
      var bad = client.placeProblem();
      hide('ai-place', !bad);
      text('ai-place', bad || '');
      hide('ai-body', !!bad);
      ['ai-now-msg', 'ai-check-msg', 'ai-b-msg', 'ai-o-msg', 'ai-c-msg'].forEach(function (id) { message(id, ''); });
      ['ai-b-err', 'ai-o-err', 'ai-c-err', 'ai-allow-err'].forEach(function (id) { problem(id, ''); });
      hide('ai-choices', true);
      hide('ai-why', true);
      document.querySelectorAll('#ai .tag').forEach(function (t) { t.hidden = true; });
      env = null; ollama = []; cloudModels = {};
      pick(RADIOS, null); pick(CLOUDS, null);
      clearKeyBox();
      panels();
      if (bad) return;
      var s = await drawNow(), idle = s.choice === 'builtin' && !A.BUILTIN_JOBS.length;
      if (mine !== visit) return;
      // The built-in AI is shown only if something uses it, or to someone who uses it now.
      hide('ai-m-builtin', !A.BUILTIN_JOBS.length && !idle);
      if (!s.choice) return;
      // A choice made before shows its own set-up, so that it can be tested or changed.
      hide('ai-choices', false);
      if (idle && (reading || asking)) return;   // it cannot do what the person came for, so another one is to be chosen
      var cloud = A.PROVIDERS[s.choice].place === 'cloud';
      pick(RADIOS, cloud ? 'key' : s.choice);
      if (cloud) pick(CLOUDS, s.choice);
      panels();
      if (cloud) await drawCloud(); else if (s.choice === 'ollama') drawOllamaModels(s.models.ollama); else await drawBuiltin();
    }

    // What is used now, and whether this project may send words away. Gives the settings back.
    async function drawNow() {
      var mine = visit, s = await client.settings(), v = A.provider(s.choice), p = project && await c.store().getProject(project.id);
      if (project && p) project = p;
      text('ai-now', !v ? 'No AI is chosen.' :
        'marginQDA uses ' + describe(v.id, s.models[v.id]) + '. ' + (v.place === 'cloud' ? 'Words you use it on leave this computer and go to ' + v.company + '.' : 'Nothing leaves this computer.'));
      hide('ai-off', !v);
      var asks = !!(v && v.place === 'cloud' && project), yes = asks && project.aiAllowed && project.aiAllowed[v.id];
      hide('ai-allow', !asks || !!yes);
      drawAllowed();
      if (asks && !yes) {
        text('ai-allow-h', 'Allow ' + v.name + ' for "' + project.name + '"?');
        text('ai-allow-warn', 'Transcripts from this project will leave your computer. When you use AI here, marginQDA sends the words you choose, and sometimes a whole transcript, to ' + v.company + ', with the names and descriptions of your codes. You cannot take them back.');
        text('ai-allow-terms', v.terms + ' If your university has its own agreement with ' + v.company + ', use a key from that account.');
        text('ai-allow-go', 'Allow ' + v.name + ' for this project');
        $('ai-allow-go').dataset.company = v.id;
        $('ai-allow-yes').checked = false;
        $('ai-allow-yes').removeAttribute('aria-invalid');
        problem('ai-allow-err', '');
      }
      if (reading || asking) {   // the person came from a transcript for suggestions, or from a question: say what is left to do, or that nothing is
        var work = asking || 'codes', then = asking ? BACK[asking][2] : 'o back to the transcript, and ask for suggestions.';
        var ready = A.canDo(s.choice, work) && !(await client.missing(project));
        if (mine !== visit) return s;   // another screen is open now
        text('ai-first', ready ? 'AI is ready for this project. G' + then :
          s.choice === 'builtin' && !A.canDo('builtin', work) ? 'The built-in AI does not ' + (asking ? BACK[asking][3] : 'suggest codes') + '. Choose Ollama or your own key below.' :
          'AI is not ready for this project yet. ' + (s.choice ? 'Finish the steps here.' : 'Start with Check this computer.') + ' Then g' + then);
        hide('ai-first', false);
        hide('ai-now-back', !ready);
      }
      return s;
    }

    // Every company this project may send words to, chosen now or not, each with its own way to take it back.
    function drawAllowed() {
      var box = $('ai-allowed-list'), allowed = project && project.aiAllowed || {};
      var ids = A.CLOUD.filter(function (p) { return allowed[p]; });
      box.textContent = '';
      hide('ai-allowed', !ids.length);
      ids.forEach(function (p) {
        var v = A.PROVIDERS[p], stop = c.el('button', { type: 'button', 'class': 'plain', 'data-disallow': p }, 'Stop sending words to ' + v.company);
        box.appendChild(c.el('p', {}, 'On ' + c.fmtDate(allowed[p]) + ' you allowed words from "' + project.name + '" to go to ' + v.company + '.'));
        box.appendChild(stop);
      });
    }

    function panels() {
      var k = picked(RADIOS);
      hide('ai-p-builtin', k !== 'builtin');
      hide('ai-p-ollama', k !== 'ollama');
      hide('ai-p-key', k !== 'key');
      hide('ai-c-rest', !picked(CLOUDS));
    }

    // While something runs, only Cancel works. Leaving the screen stops it too.
    function begin(kind, stopId, goId) {
      var j = job = { kind: kind, control: new AbortController(), stopId: stopId, goId: goId };
      setWorking(true);
      if (stopId) { hide(stopId, false); $(stopId).disabled = false; $(stopId).focus(); }
      return j;
    }
    function end(j) {
      if (job !== j) return false;   // the screen was left meanwhile
      job = null;
      setWorking(false);
      if (j.stopId) hide(j.stopId, true);
      return true;
    }
    function setWorking(b) { document.querySelectorAll('#ai-body button, #ai-body input, #ai-body select').forEach(function (x) { x.disabled = b; }); }

    // Makes p the AI that marginQDA uses, after its test worked.
    async function use(p, model, more) {
      await client.change(function (s) { s.choice = p; if (model) s.models[p] = model; if (more) more(s); });
      await drawNow();
    }
    // With a project open, a new cloud choice still needs its permission: take the person there.
    function next(words) {
      message('ai-now-msg', words, 'ok');
      if (!$('ai-allow').hidden) { $('ai-allow-h').focus(); $('ai-allow').scrollIntoView({ block: 'nearest' }); }
      else { $('ai-now-h').focus(); $('ai-now-h').scrollIntoView({ block: 'nearest' }); }
    }
    function kept() { return c.temporary() ? ' This browser will not keep the choice after you close this page.' : ''; }

    // ----- checking the computer -----

    async function check() {
      if (job || c.busy()) return;
      var j = begin('check', null, 'ai-check'), chosen = picked(RADIOS);
      message('ai-check-msg', 'Checking. This takes a few seconds.');
      var found = await client.check().catch(function () { return null; });
      if (!end(j)) return;
      if (!found) { message('ai-check-msg', 'Problem: the check did not finish. Try again.', 'error'); $('ai-check').focus(); return; }
      env = found;
      ollama = env.ollamaModels;
      var r = A.recommend(env), facts = [];
      facts.push(env.gpu ? 'This computer has a graphics chip that can run AI.' : 'This browser did not offer a graphics chip that can run AI.');
      if (env.memoryGB) facts.push('It has about ' + env.memoryGB + ' GB of memory' + (env.memoryGB === 8 || env.memoryGB === 32 ? ', or more.' : '.'));
      facts.push(env.ollama === 'absent' ? 'Ollama is not open or not installed.' : env.ollama === 'blocked' ? 'Ollama is open, but does not let this page use it yet.' :
        env.ollama === 'empty' ? 'Ollama is open, but has no model yet.' : 'Ollama is open and ready.');
      message('ai-check-msg', 'Check finished. ' + facts.join(' '));
      hide('ai-choices', false);
      hide('ai-why', false);
      text('ai-why', 'marginQDA recommends ' + { ollama: 'Ollama', key: 'your own key' }[r.choice] + '. ' + r.why + ' You can choose another.');
      RADIOS.forEach(function (x) { x.closest('.check').querySelector('.tag').hidden = x.value !== r.choice; });
      if (chosen) await openPanel(chosen);
      $('ai-choices-h').focus();
    }

    async function openPanel(kind) {
      panels();
      if (kind === 'builtin') await drawBuiltin();
      if (kind === 'ollama') { var s = await client.settings(); drawOllamaModels(s.models.ollama); }
      if (kind === 'key' && picked(CLOUDS)) await drawCloud();
    }
    // What the check found, or a check made now without looking for Ollama.
    async function computer() {
      if (env && 'gpu' in env) return env;   // a test of Ollama alone says nothing about the chip
      var probe = await Models.probe(), chrome = null, L = root.LanguageModel;
      try { chrome = L && await L.availability({ expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] }); } catch (e) { /* not there */ }
      var models = await Models.installed().catch(function () { return []; });
      return { gpu: probe.gpu, fp16: probe.fp16, chrome: chrome || null, helper: models.some(function (m) { return m.id === 'helper'; }) };
    }

    // ----- the built-in AI -----

    async function drawBuiltin() {
      var e = await computer(), kind = A.builtinKind(e), size = Models.info('helper', 'gpu').total;
      hide('ai-b-go', !kind || !A.BUILTIN_JOBS.length);
      hide('ai-b-from', true);
      if (!A.BUILTIN_JOBS.length) {
        text('ai-b-about', 'Nothing in marginQDA uses the built-in AI now, so there is nothing to set up. Choose Ollama or your own key. If its model is on this computer, you can remove it on the home screen.');
      } else if (!kind) {
        text('ai-b-about', 'The built-in AI cannot run in this browser on this computer. It needs a newer graphics chip, or a newer version of Chrome or Edge. Choose Ollama instead.');
      } else if (kind === 'chrome') {
        text('ai-b-about', e.chrome === 'available' ? 'Your browser already has its own AI. marginQDA will test it with one short made-up sentence, not your project.' :
          'Your browser has its own AI, but it has to download it first. The browser does the download and decides how large it is. It can be several gigabytes.');
      } else {
        text('ai-b-about', e.helper ? 'The AI model is already on this computer. marginQDA will test it with one short made-up sentence, not your project.' :
          'marginQDA will download an AI model once (' + mb(size) + ') and keep it in this browser. Then it will test it with one short made-up sentence, not your project. Keep this screen open until it is done.');
        hide('ai-b-from', !!e.helper);
        text('ai-b-from', 'The model is Qwen3.5 2B, a free model made by Alibaba. The download comes from huggingface.co. Nothing about your project is sent.');
      }
      return kind;
    }
    async function setUpBuiltin() {
      if (job || c.busy()) return;
      problem('ai-b-err', '');
      var j = begin('builtin', 'ai-b-stop', 'ai-b-go'), bar = $('ai-b-bar'), last = -1, done = false, error = null, kind;
      function progress(part) {
        if (job !== j) return;
        hide('ai-b-bar', false);
        bar.value = Math.round(part * 1000);
        var tenth = Math.floor(part * 10);
        if (tenth !== last) { last = tenth; message('ai-b-msg', part >= 1 ? 'Downloaded. Starting the AI.' : 'Downloading: ' + tenth * 10 + '% done.'); }   // read out every tenth, not every moment
      }
      message('ai-b-msg', 'Starting.');
      try {
        var e = await computer();
        kind = A.builtinKind(e);
        if (kind === 'webllm' && !e.helper) {
          j.loading = true;
          await Models.download('helper', 'gpu', { signal: j.control.signal, onProgress: function (p) { progress(p.loaded / p.total); } });
          j.loading = false;
        }
        if (job === j) message('ai-b-msg', 'Testing. The first time can take a minute.');
        await client.testBuiltin(kind, j.control.signal, progress);
        done = !j.control.signal.aborted;
      } catch (x) { error = x; }
      if (job !== j) return;
      if (done) await use('builtin', kind);
      hide('ai-b-bar', true);
      env = null;
      end(j);
      if (done) {
        message('ai-b-msg', 'The test worked.');
        await drawBuiltin();
        next('The built-in AI is ready. marginQDA will use it, and nothing leaves this computer.' + kept());
      } else failed(j, 'ai-b-err', 'ai-b-msg', error);
    }
    function failed(j, errId, msgId, error) {
      var stopped = j.control.signal.aborted || (error && (error.code === 'stopped' || error.code === 'cancelled'));
      message(msgId, stopped ? 'Stopped. Nothing was changed.' : '');
      if (!stopped) problem(errId, (error && error.code ? error.message : 'Something went wrong. Try again.'));
      if (!stopped && error && error.detail) {
        var more = c.el('details', { 'class': 'said' });
        more.appendChild(c.el('summary', {}, 'Details for someone helping you'));
        more.appendChild(c.el('p', {}, error.detail));
        $(errId).after(more);
      }
      $(j.goId).focus();
    }

    // ----- Ollama -----

    function drawOllamaModels(want) {
      var select = $('ai-o-model'), state = env ? env.ollama : null;
      select.textContent = '';
      ollama.forEach(function (m) { select.appendChild(c.el('option', { value: m.id }, m.name + (m.bytes ? ' (' + gb(m.bytes) + ')' : ''))); });
      if (ollama.length) select.value = ollama.some(function (m) { return m.id === want; }) ? want : A.firstOllama(ollama);
      hide('ai-o-pick', !ollama.length);
      text('ai-o-model-hint', 'Larger models are slower and make fewer mistakes. A model needs about its own size in free memory.' +
        (env && env.ollamaHidden ? ' marginQDA does not show ' + (env.ollamaHidden === 1 ? '1 model' : env.ollamaHidden + ' models') + ' that would send your words to Ollama\'s own computers.' : ''));
      text('ai-o-found', state === 'ready' ? 'Ollama is open on this computer. Choose a model, then choose Test connection.' :
        state === 'empty' ? 'Ollama is open, but it has no model yet. Do step 2 under "Install Ollama".' :
        state === 'blocked' ? 'Ollama is open, but it does not let this page use it yet. Follow "Let marginQDA use Ollama" below.' :
        state === 'absent' ? 'Ollama did not answer. If you have it, open it and choose Test connection. If you do not, follow "Install Ollama" below.' :
        want ? 'You use Ollama with ' + want + '. Choose Test connection to see its other models.' : 'If Ollama is open, choose Test connection. If you do not have it, follow "Install Ollama" below.');
      $('ai-o-install').open = state === 'absent' || state === 'empty';
      $('ai-o-let').open = state === 'blocked';
      // A browser that says 8 may mean "8 or more", so the larger model is named too.
      var small = !!(env && env.memoryGB && env.memoryGB < 16), get = small ? PULL_SMALL : PULL, other = small ? PULL : PULL_SMALL;
      text('ai-o-pull', 'ollama pull ' + get.id);
      text('ai-o-pull-say', 'Copy this line, paste it, and press Return. It downloads ' + get.words);
      hide('ai-o-small', !(env && env.memoryGB && env.memoryGB < 8));
      text('ai-o-pull-other', (small ? 'If this computer has 16 GB of memory or more, use ' : 'If this computer has less than 16 GB of memory, use ') + other.id + ' in place of ' + get.id + '.');
      drawSteps();
    }
    function drawSteps() {
      var list = $('ai-o-steps'), address = root.location.origin;
      text('ai-o-address', address);
      list.textContent = '';
      A.ollamaSteps($('ai-o-os').value, address).forEach(function (s, i) {
        var li = c.el('li', {}, s.text);
        if (s.copy) {
          var row = c.el('div', { 'class': 'copy' }), id = 'ai-o-step-' + i;
          row.appendChild(c.el('code', { id: id }, s.copy));
          row.appendChild(c.el('button', { type: 'button', 'class': 'plain', 'data-copy': id, 'aria-label': 'Copy the text of step ' + (i + 1) }, 'Copy'));
          li.appendChild(row);
        }
        list.appendChild(li);
      });
    }
    async function copy(button) {
      var from = $(button.getAttribute('data-copy'));
      try {
        await root.navigator.clipboard.writeText(from.textContent);
        message('ai-o-msg', 'Copied.');
        button.textContent = 'Copied';
        setTimeout(function () { button.textContent = 'Copy'; }, 2000);
      } catch (e) {
        var range = document.createRange();
        range.selectNodeContents(from);
        root.getSelection().removeAllRanges();
        root.getSelection().addRange(range);
        message('ai-o-msg', 'The text is selected. Press Command and C on a Mac, or Control and C on Windows, to copy it.');
      }
    }
    async function testOllama() {
      if (job || c.busy()) return;
      problem('ai-o-err', '');
      var j = begin('ollama', 'ai-o-stop', 'ai-o-go'), want = $('ai-o-model').value, error = null, model = '';
      message('ai-o-msg', 'Looking for Ollama.');
      try {
        var found = await client.lookForOllama(j.control.signal);
        if (job !== j) return;
        env = Object.assign({}, env, { ollama: found.state, ollamaHidden: found.hidden });
        ollama = found.models;
        drawOllamaModels(want || (await client.settings()).models.ollama);
        setWorking(true); $('ai-o-stop').disabled = false;
        if (found.state === 'blocked' || found.state === 'absent') throw A.ollamaError(found.state, '');
        if (found.state === 'empty') throw A.fail('model', 'Ollama is open, but it has no model that marginQDA can use. Do step 2 under "Install Ollama".');
        model = $('ai-o-model').value;
        message('ai-o-msg', 'Found Ollama. Testing ' + model + '. The first answer can take a minute or two while the model loads.');
        await client.testOllama(model, j.control.signal);
      } catch (x) { error = x; }
      if (job !== j) return;
      if (error || j.control.signal.aborted) { end(j); failed(j, 'ai-o-err', 'ai-o-msg', error); return; }
      await use('ollama', model);
      end(j);
      message('ai-o-msg', 'The test worked.');
      next('Connected. marginQDA will use Ollama with ' + model + ', and nothing leaves this computer.' + kept());
    }

    // ----- a key -----

    function clearKeyBox() { $('ai-c-key').value = ''; $('ai-c-key').removeAttribute('aria-invalid'); $('ai-c-keep').checked = false; $('ai-c-paid').checked = false; }
    async function drawCloud() {
      var p = picked(CLOUDS), v = A.PROVIDERS[p];
      panels();
      if (!p) return;
      var state = await client.keyState(p), s = await client.settings();
      if (picked(CLOUDS) !== p) return;
      text('ai-c-terms', v.terms);
      hide('ai-c-paidrow', p !== 'gemini');
      if (p === 'gemini') $('ai-c-paid').checked = s.paidGemini && state.has;
      var link = $('ai-c-link');
      link.href = 'https://' + v.keys;
      link.textContent = v.keys;
      hide('ai-c-has', !state.has);
      hide('ai-c-forget', !state.has);
      text('ai-c-has', state.remembered ? 'marginQDA remembers your ' + v.company + ' key in this browser.' : 'marginQDA has your ' + v.company + ' key until you close or reload this page.');
      text('ai-c-keylabel', state.has ? 'A different ' + v.company + ' key (leave this empty to keep the one you gave)' : 'Your ' + v.company + ' key');
      $('ai-c-keep').checked = state.remembered;
      drawCloudModels(p, s.models[p]);
    }
    function drawCloudModels(p, want) {
      var models = cloudModels[p] || (want ? [{ id: want, name: want }] : []), select = $('ai-c-model');
      select.textContent = '';
      models.forEach(function (m) { select.appendChild(c.el('option', { value: m.id }, m.name)); });
      if (models.length) select.value = models.some(function (m) { return m.id === want; }) ? want : A.firstModel(p, models);
      hide('ai-c-pick', !models.length);
    }
    async function testKey() {
      if (job || c.busy()) return;
      var p = picked(CLOUDS), input = $('ai-c-key'), v = A.PROVIDERS[p], typed = input.value.trim(), wrong = null;
      problem('ai-c-err', '');
      input.removeAttribute('aria-invalid');
      $('ai-c-paid').removeAttribute('aria-invalid');
      if (typed || !(await client.keyState(p)).has) wrong = A.keyProblem(p, typed);
      if (wrong) { problem('ai-c-err', wrong); input.setAttribute('aria-invalid', 'true'); input.focus(); return; }
      if (p === 'gemini' && !$('ai-c-paid').checked) {
        problem('ai-c-err', 'Check the box to say that your key is from a paid plan. With a free key, people at Google may read your participants\' words.');
        $('ai-c-paid').setAttribute('aria-invalid', 'true');
        $('ai-c-paid').focus();
        return;
      }
      if (job) return;
      var j = begin('key', 'ai-c-stop', 'ai-c-go'), keep = $('ai-c-keep').checked, error = null, r = null, had = null;
      message('ai-c-msg', 'Asking ' + v.company + ' whether it accepts the key.');
      try {
        had = typed || await client.keyFor(p);
        r = await client.testKey(p, had, j.control.signal);
      } catch (x) { error = x; }
      if (job !== j) return;
      if (error || j.control.signal.aborted) {
        end(j);
        failed(j, 'ai-c-err', 'ai-c-msg', error);
        if (error && error.code === 'key') { input.setAttribute('aria-invalid', 'true'); input.focus(); }
        return;
      }
      var s = await client.settings(), want = r.models.some(function (m) { return m.id === s.models[p]; }) ? s.models[p] : r.first;
      await client.setKey(p, had, keep);
      cloudModels[p] = r.models;
      await use(p, want, function (n) { if (p === 'gemini') n.paidGemini = true; });
      input.value = '';
      end(j);
      await drawCloud();
      message('ai-c-msg', 'The key works.');
      next(v.company + ' accepted the key. marginQDA will use ' + v.name + ' with the model ' + want + '. ' +
        (project ? $('ai-allow').hidden ? 'This project already has your permission.' : 'One step is left: decide about this project below.' : 'Each project asks for your permission before any of its words are sent.') + kept());
    }

    // ---------- events ----------

    // Runs a click's work, and says so plainly if the browser cannot save.
    function act(id, fn, event) {
      $(id).addEventListener(event || 'click', function (ev) {
        Promise.resolve(fn(ev)).catch(function () {
          if (job) { var j = job; end(j); }
          message('ai-now-msg', 'Problem: marginQDA could not save this. Reload the page and try again.', 'error');
        });
      });
    }
    $('ai-o-os').value = A.guessOs(root.navigator.userAgent);
    act('ai-home-open', function () { if (!c.busy()) c.go('#ai=settings'); });
    act('ai-now-back', function () { $('ai-back').click(); });
    act('ai-back', function () { c.go(project ? '#project=' + encodeURIComponent(project.id) + (reading ? '&file=' + encodeURIComponent(reading) : asking ? BACK[asking][1] : '') : ''); });
    act('ailog-back', function () { c.go(project ? '#project=' + encodeURIComponent(project.id) : ''); });
    act('ai-check', check);
    act('ai-b-go', setUpBuiltin);
    act('ai-o-go', testOllama);
    act('ai-c-go', testKey);
    ['ai-b-stop', 'ai-o-stop', 'ai-c-stop'].forEach(function (id) { act(id, function () { if (job) job.control.abort(); }); });
    act('ai-o-os', drawSteps, 'change');
    act('ai-c-key', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); return testKey(); } }, 'keydown');
    act('ai-body', function (ev) { var b = ev.target.closest('button[data-copy]'); if (b) return copy(b); });
    RADIOS.forEach(function (x) { act(x.id, function () { return openPanel(x.value); }, 'change'); });
    CLOUDS.forEach(function (x) { act(x.id, function () { clearKeyBox(); problem('ai-c-err', ''); message('ai-c-msg', ''); return drawCloud(); }, 'change'); });
    act('ai-c-key', function () { $('ai-c-paid').checked = false; }, 'input');   // a new key may be a free one
    act('ai-c-model', async function () {
      var p = picked(CLOUDS), model = $('ai-c-model').value;
      await client.change(function (s) { s.models[p] = model; });
      await drawNow();
      message('ai-c-msg', 'Changed. ' + A.PROVIDERS[p].name + ' will use the model ' + model + '.');
    }, 'change');
    act('ai-c-forget', async function () {
      var p = picked(CLOUDS);
      await client.forgetKey(p);
      if (p === 'gemini') await client.change(function (s) { s.paidGemini = false; });
      await drawCloud();
      await drawNow();
      message('ai-c-msg', 'marginQDA forgot the key. If you will not use it again, delete it on the ' + A.PROVIDERS[p].company + ' website too.');
      $('ai-c-key').focus();
    });
    act('ai-off', async function () {
      await client.change(function (s) { s.choice = null; });
      await drawNow();
      message('ai-now-msg', 'marginQDA will not use any AI. Keys and models you added are still here if you change your mind.', 'ok');
      $('ai-now-h').focus();
    });
    act('ai-allow-go', async function () {
      if (!$('ai-allow-yes').checked) {
        problem('ai-allow-err', 'Check the box first, if it is true for this project. If you are not sure, choose Do not allow it.');
        $('ai-allow-yes').setAttribute('aria-invalid', 'true');
        $('ai-allow-yes').focus();
        return;
      }
      // The company named on the screen, and no other: another window may have changed the choice meanwhile.
      var asked = $('ai-allow-go').dataset.company, s = await client.settings();
      if (s.choice !== asked) {
        await drawNow();
        message('ai-now-msg', 'Nothing was allowed. The AI was changed in another window. Read what marginQDA uses now, then decide.', 'warn');
        $('ai-now-h').focus();
        return;
      }
      var r = await c.store().allowAi(project.id, asked, true);
      if (r.error) { problem('ai-allow-err', r.error); return; }
      await drawNow();
      message('ai-now-msg', 'Allowed. You can take this back at any time.', 'ok');
      $('ai-allowed-h').focus();
    });
    act('ai-allow-no', function () {
      message('ai-now-msg', 'Not allowed. None of this project\'s words will be sent. You can choose an AI that runs on this computer instead. To stop using ' + A.PROVIDERS[$('ai-allow-go').dataset.company].name + ', choose Stop using AI.', 'ok');
      $('ai-now-h').focus();
    });
    act('ai-allowed-list', async function (ev) {
      var b = ev.target.closest('button[data-disallow]');
      if (!b) return;
      client.stop(project.id);
      var r = await c.store().allowAi(project.id, b.getAttribute('data-disallow'), false);
      if (r.error) { message('ai-now-msg', 'Problem: ' + r.error, 'error'); return; }
      await drawNow();
      message('ai-now-msg', 'Stopped. No more words from this project will be sent there. What was sent before cannot be taken back.', 'ok');
      $('ai-now-h').focus();
    });

    // ---------- the log ----------

    var log = [], drawn = 0;
    function when(iso) {
      var d = new Date(iso);
      return isNaN(d) ? 'Date not known' : c.fmtDate(iso) + ', ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    }
    function outcome(e) {
      return e.status === 'done' ? 'Answered' : e.status === 'failed' ? 'Did not work' : e.status === 'stopped' ? 'Stopped' : client.running() ? 'Waiting for an answer' : 'No answer was recorded';
    }
    var DECIDED = { accepted: 'You accepted a suggested code', changed: 'You changed a suggested code and accepted it', rejected: 'You rejected a suggested code', undone: 'You took back your decision about a suggested code' };
    var THEME = { accepted: 'You kept a suggested theme', changed: 'You changed a suggested theme and kept it', rejected: 'You left out a suggested theme', undone: 'You took back your decision about a suggested theme' };
    function decision(li, e) {
      li.appendChild(c.el('h3', {}, (e.themes ? THEME : DECIDED)[e.decision] + ', ' + when(e.created)));
      clearedNote(li, e);
      (e.themes ? [['Suggested theme', e.suggested], ['What the AI said about it', e.why], ['Name you used', e.code], ['Description', e.passage], ['Codes you put under it', e.codes.map(function (x) { return x.name; }).join('; ')]] :
      [['Suggested code', e.suggested], ['Reason the AI gave', e.why], ['Passage the AI quoted', e.quote], ['Code you used', e.code], ['Passage you coded', e.passage], ['Transcript', e.file]]).concat([
        ['AI', (A.provider(e.provider) || { name: e.provider }).name + ', ' + e.model]]).forEach(function (x) { if (x[1]) li.appendChild(c.el('p', { 'class': 'words' }, x[0] + ': ' + x[1])); });
      return li;
    }
    function clearedNote(li, e) { if (e.cleared) li.appendChild(c.el('p', {}, 'The transcript was removed, and you cleared its words from this entry on ' + when(e.cleared) + '.')); }
    function clearing(li, e) {
      li.appendChild(c.el('h3', {}, 'You cleared the words of a removed transcript, ' + when(e.created)));
      li.appendChild(c.el('p', {}, 'They were cleared from ' + entries(e.entries) + ' in this log.'));
      return li;
    }
    function sharing(li, e) {
      var sent = e.event === 'shared';
      li.appendChild(c.el('h3', {}, (sent ? (e.status === 'done' ? 'You sent the numbers from this log to the study, ' : 'marginQDA tried to send the numbers from this log to the study, ') : 'You stopped sharing and asked the study to delete what you sent, ') + when(e.created)));
      li.appendChild(c.el('p', {}, (sent ? 'They came from ' + entries(e.entries) + '. ' : '') + (e.status === 'done' ? 'The study confirmed it.' : 'The study did not confirm it.')));
      li.appendChild(c.el('p', {}, 'Sent to: ' + e.sentTo));
      if (sent) {
        var d = c.el('details');
        d.appendChild(c.el('summary', {}, 'The numbers, without your share code'));
        d.appendChild(c.el('p', { 'class': 'words', tabindex: '0', role: 'region', 'aria-label': 'The numbers, without your share code' }, e.prompt));
        li.appendChild(d);
      }
      return li;
    }
    function entries(n) { return n.toLocaleString() + (n === 1 ? ' entry' : ' entries'); }
    function drawEntries(n) {
      var list = $('ailog-list'), words = c.wordsInLog(log);
      log.slice(drawn, drawn + n).forEach(function (e) {
        var li = c.el('li'), v = A.provider(e.provider);
        if (e.event) { list.appendChild(e.event === 'cleared' ? clearing(li, e) : sharing(li, e)); return; }
        if (e.about) { list.appendChild(decision(li, e)); return; }
        li.appendChild(c.el('h3', {}, (e.purpose || 'AI request') + ', ' + when(e.created)));
        var from = words.get(e), asked = root.MarginAsk.questionOf(e);
        if (e.ask && asked) li.appendChild(c.el('p', { 'class': 'words' }, 'Question: ' + asked));
        if (e.file || from.length) li.appendChild(c.el('p', {}, (from.length > 1 ? 'Transcripts: ' : 'Transcript: ') + (e.file || from.map(function (f) { return f.name; }).join(', '))));
        clearedNote(li, e);
        if (e.unlisted) li.appendChild(c.el('p', {}, 'You removed this question from your list of questions.'));
        li.appendChild(c.el('p', {}, outcome(e) + '.'));
        li.appendChild(c.el('p', {}, 'AI: ' + (v ? v.name : e.provider) + '. Model: ' + e.model + '.'));
        li.appendChild(c.el('p', {}, e.place === 'cloud' ? 'Sent to: ' + e.sentTo : 'Sent to: ' + (e.sentTo || 'Nowhere.')));
        if (e.error) li.appendChild(c.el('p', { 'class': 'err' }, e.error));
        var d = c.el('details'), sum = c.el('summary', {}, 'What was sent and what came back');
        d.appendChild(sum);
        // Drawn only when opened: a log can hold whole transcripts many times over.
        d.addEventListener('toggle', function () {
          if (!d.open || d.childNodes.length > 1) return;
          [['Instructions to the AI', e.system], ['Words sent', e.prompt], ['Answer', e.response]].forEach(function (x) {
            d.appendChild(c.el('h4', {}, x[0]));
            d.appendChild(c.el('p', { 'class': 'words', tabindex: '0', role: 'region', 'aria-label': x[0] }, x[1] || 'None.'));
          });
        });
        li.appendChild(d);
        list.appendChild(li);
      });
      drawn = Math.min(log.length, drawn + n);
      hide('ailog-more', drawn >= log.length);
      text('ailog-count', log.length ? 'Showing ' + drawn.toLocaleString() + ' of ' + log.length.toLocaleString() + (log.length === 1 ? ' entry' : ' entries') + ', newest first.' : '');
    }

    // Transcripts that were removed while the log still has their words: [{ id, name, n: number of entries }].
    var gone = [], asking = null, clearingNow = false;   // asking: the id of the one the person is asked about
    function findGone(files) { gone = c.goneFromLog(log, files); }
    function drawGone(focus) {
      var list = $('ailog-gone-list');
      list.textContent = '';
      hide('ailog-gone', !gone.length);
      gone.forEach(function (g) {
        var li = c.el('li'), n = list.children.length, row = c.el('div', { 'class': 'row' });
        if (asking === g.id) {
          var box = c.el('div', { role: 'group', 'aria-label': 'Confirm clearing the words of ' + g.name, 'aria-describedby': 'ailog-ask-' + n });
          box.appendChild(c.el('p', { 'class': 'name' }, 'Clear the words of "' + g.name + '" from ' + entries(g.n) + '?'));
          box.appendChild(c.el('p', { 'class': 'hint', id: 'ailog-ask-' + n }, 'The words sent, the answers, the quotes and the transcript\'s name will be gone from this log. This cannot be undone. Copies outside this log are not changed.'));
          row.appendChild(c.el('button', { type: 'button', 'data-clear-yes': g.id }, 'Yes, clear them'));
          row.appendChild(c.el('button', { type: 'button', 'class': 'plain', 'data-clear-no': g.id }, 'No, keep them'));
          box.appendChild(row); li.appendChild(box);
        } else {
          li.appendChild(c.el('p', {}, '"' + g.name + '": ' + entries(g.n)));
          row.appendChild(c.el('button', { type: 'button', 'class': 'plain', 'data-clear': g.id, 'aria-label': 'Clear its words: ' + g.name }, 'Clear its words'));
          li.appendChild(row);
        }
        list.appendChild(li);
      });
      if (focus) { var b = list.querySelector(focus); if (b) b.focus(); }
    }
    function keepWords() { var id = asking; asking = null; drawGone('[data-clear="' + id + '"]'); }
    $('ailog-gone-list').addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && asking) keepWords(); });
    act('ailog-gone-list', async function (ev) {
      var b = ev.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-clear')) { asking = b.getAttribute('data-clear'); text('ailog-msg', ''); drawGone('[data-clear-no]'); return; }
      if (b.hasAttribute('data-clear-no')) { keepWords(); return; }
      if (clearingNow) return;   // a double click
      clearingNow = true;
      try {
        var p = project, r = await c.store().clearLogWords(p.id, b.getAttribute('data-clear-yes'));
        if (project !== p) return;
        await showLog(p);
      } catch (e) {
        message('ailog-msg', 'Problem: marginQDA could not clear the words, so they are still in the log. Reload the page and try again.', 'error');
        return;
      } finally { clearingNow = false; }
      message('ailog-msg', r.error ? 'Problem: ' + r.error : 'Cleared from ' + entries(r.cleared) + '. ' + c.copies, r.error ? 'error' : 'ok');
      $('ailog-h').focus();
    });

    async function showLog(p) {
      var mine = ++visit;
      project = p;
      var got = await Promise.all([c.store().listAiLog(p.id), c.store().listFiles(p.id)]);
      if (mine !== visit) return;
      log = got[0]; drawn = 0; asking = null;
      text('ailog-msg', '');
      findGone(got[1]);
      drawGone();
      $('ailog-list').textContent = '';
      hide('ailog-empty', log.length > 0);
      drawEntries(PAGE);
      c.share().show(p, log);
    }
    act('ailog-more', function () {
      var at = drawn;
      drawEntries(PAGE);
      var first = $('ailog-list').children[at];
      var to = first && (first.querySelector('summary') || first.querySelector('h3'));   // a decision has nothing to open
      if (to) { if (to.tagName === 'H3') to.tabIndex = -1; to.focus(); }
    });

    // ---------- leaving ----------

    // The screen is left: stop a test or a download, and keep no typed key and no log text in the page.
    function leave() {
      visit++;
      if (job) { var j = job; j.control.abort(); end(j); hide('ai-b-bar', true); }
      clearKeyBox();
      log = []; drawn = 0; gone = []; asking = null;
      $('ailog-list').textContent = ''; $('ailog-gone-list').textContent = '';
      c.share().hide();
      hide('ailog-gone', true); text('ailog-msg', '');
      $('ai-allowed-list').textContent = '';
      text('ailog-count', '');
      ['ai-allow-h', 'ai-project-now'].forEach(function (id) { text(id, ''); });
      project = null;
    }

    return {
      client: client, where: where, renderHome: renderHome, renderProject: renderProject, showSettings: showSettings, showLog: showLog, hide: leave,
      working: function () { return client.running() || !!(job && job.loading); },
      stopAll: function () { client.forgetAll(); },   // at the start of removing everything
      stopFor: function (projectId) { client.stop(projectId); },
      // Everything was removed. Nothing is read here: reading would make a new, empty database.
      clear: function () { leave(); client.forgetAll(); if (!client.placeProblem()) text('ai-home-now', NONE); },
      // For every AI feature: call this first. True when AI can be used in this project now. Otherwise it opens the settings,
      // where the person chooses an AI (the first time) or allows this project, and gives false. fileId: the transcript to come back to. work: what the AI is for (see MarginAI.canDo).
      ready: async function (projectId, fileId, work) {
        var p = await c.store().getProject(projectId), s = await client.settings();
        if (p && A.canDo(s.choice, work) && !(await client.missing(p))) return true;
        c.go('#project=' + encodeURIComponent(projectId) + '&ai=settings' + (fileId ? '&file=' + encodeURIComponent(fileId) : BACK[work] ? BACK[work][1] : ''));
        return false;
      }
    };
  }

  root.MarginAIUI = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
