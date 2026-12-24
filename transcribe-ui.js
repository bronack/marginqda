// SPDX-License-Identifier: AGPL-3.0-only
// The screens for writing out a recording: the set-up section on a recording's page, the job bar shown on every
// screen, and the speech models on the home screen. The work itself is in transcribe.js and models.js.
(function (root) {
  'use strict';
  var S = root.MarginSpeech;
  var T = root.MarginTranscribe;
  var Models = root.MarginModels;
  var M = root.MarginMedia;
  var STOPPED = 'Stopped. Nothing was added.', NO_MODEL = 'The download was stopped.';

  function mbNumber(bytes) { return Math.max(1, Math.round(bytes / 1e6)).toLocaleString('en-US'); }
  function mb(bytes) { return mbNumber(bytes) + ' MB'; }

  // c: { el, store(), busy(), go(hash), added(projectId, recordingId) }
  function create(c) {
    function $(id) { return document.getElementById(id); }
    var $actions = $('tx-actions'), $start = $('tx-start'), $open = $('tx-open'), $again = $('tx-again');
    var $setup = $('tx-setup'), $h = $('tx-h'), $models = $('tx-models'), $language = $('tx-language'), $from = $('tx-from');
    var $room = $('tx-room'), $err = $('tx-err'), $go = $('tx-go'), $cancel = $('tx-cancel');
    var $job = $('job'), $jobText = $('job-text'), $bar = $('job-progress'), $jobCancel = $('job-cancel');
    var $jobOpen = $('job-open'), $jobSlow = $('job-slow'), $jobClose = $('job-close'), $live = $('job-live');
    var $words = $('job-words');
    var $list = $('models-list'), $get = $('models-get'), $pick = $('models-pick'), $download = $('models-download'), $listMsg = $('models-msg');

    var shown = null;       // { project, file } of the recording on screen
    var latest = null;      // its newest transcript
    var setup = null;       // { env, installed, opener } while the set-up section is open
    var job = null;         // the one job that is running
    var after = null;       // what the finished bar is about: { projectId, recordingId, fileId, slow, unsaved }
    // unsaved: { o, result, why, asking }, a finished transcript that could not be saved. It is held until it is saved or
    // the person throws it away. why: 'full', 'failed', 'recording' (removed) or 'project' (deleted).
    var language = 'en';
    var noChip = false;     // the graphics chip failed once: do not offer it again until the page is reloaded
    var WAIT = 'Wait for it to finish, or choose Cancel in the bar at the bottom of the screen.';
    var token = 0, listToken = 0, asking = null, listEnv = null;

    T.LANGUAGES.forEach(function (l) { $language.appendChild(c.el('option', { value: l.code }, l.name)); });

    // ---------- the recording's page ----------

    async function showRecording(project, file) {
      var mine = ++token;
      closeSetup(false);
      shown = { project: project, file: file };
      $actions.hidden = true;
      await refreshActions(mine);
    }

    async function refreshActions(mine) {
      if (!shown) return;
      var at = shown;
      var files = await c.store().listFiles(at.project.id);
      if (mine !== token || shown !== at) return;
      var made = files.filter(function (f) { return f.timing && f.timing.recordingId === at.file.id; });
      made.sort(function (a, b) { return a.added < b.added ? -1 : a.added > b.added ? 1 : 0; });
      latest = made.length ? made[made.length - 1] : null;
      $actions.hidden = !$setup.hidden;
      $start.hidden = !!latest;
      $open.hidden = $again.hidden = !latest;
    }

    function hide() {
      token++;
      closeSetup(false);
      shown = null; latest = null;
      $actions.hidden = true;
    }

    $open.addEventListener('click', function () {
      if (c.busy() || !shown || !latest) return;
      c.go('#project=' + shown.project.id + '&file=' + latest.id);
    });

    // ---------- setting up ----------

    function kindFor(id, env) {
      var m = Models.get(id);
      if (env.gpu && !noChip && !Models.unavailable(id, env)) return 'gpu';
      return m.cpu ? 'cpu' : null;
    }
    function have(id, kind) { return setup.installed.some(function (x) { return x.id === id && x.kind === kind; }); }

    // seconds: the length of this recording, or null if the browser could not tell.
    function speedText(id, kind, seconds) {
      var measured = T.savedSpeed(id, kind);
      var speed = measured || Models.get(id).guess[kind];
      var minutes = (seconds || 600) / speed / 60;
      var n = Math.round(minutes);
      var time = minutes < 0.9 ? 'less than a minute' : 'about ' + n + (n === 1 ? ' minute' : ' minutes');
      var guess = measured ? '.' : ' (a guess).';
      return seconds ? 'Your ' + M.formatTime(Math.round(seconds)) + ' recording: ' + time + guess :
        time.charAt(0).toUpperCase() + time.slice(1) + ' of work for each 10 minutes of audio on this computer' + guess;
    }
    function lengthOfShown() {
      var p = $(shown.file.kind === 'video' ? 'video-player' : 'audio-player'), n = p.duration || shown.file.duration;
      return n && isFinite(n) ? n : null;
    }

    async function openSetup(opener) {
      if (c.busy() || !shown) return;
      var at = shown, mine = ++token;
      var env = await Models.probe(), installed = [];
      try { installed = await Models.installed(); } catch (e) { /* no storage: the download will say so */ }
      if (mine !== token || shown !== at) return;
      setup = { env: env, installed: installed, opener: opener };
      var usable = Object.assign({}, env, { gpu: env.gpu && !noChip, installed: installed.map(function (x) { return x.id + ':' + x.kind; }) });
      var rec = S.recommend(usable);
      $models.textContent = '';
      var first = null;
      Models.LIST.forEach(function (m) {
        var kind = kindFor(m.id, env);
        var why = kind ? null : Models.unavailable(m.id, noChip ? { gpu: false } : env);
        var box = c.el('div', { 'class': 'model' });
        var row = c.el('div', { 'class': 'check' });
        var id = 'tx-m-' + m.id;
        var radio = c.el('input', { type: 'radio', name: 'tx-model', id: id, value: m.id, 'aria-describedby': id + '-about' });
        radio.disabled = !kind;
        row.appendChild(radio);
        var label = c.el('label', { 'for': id }, m.name);
        if (m.id === rec.id) label.appendChild(c.el('span', { 'class': 'tag' }, 'Recommended for this computer'));
        row.appendChild(label);
        box.appendChild(row);
        var about = c.el('div', { id: id + '-about' });
        about.appendChild(c.el('p', { 'class': 'hint' }, m.description));
        if (kind) {
          about.appendChild(c.el('p', { 'class': 'hint' }, have(m.id, kind) ? 'Already on this computer.' : mb(m[kind].total) + ' download.'));
          about.appendChild(c.el('p', { 'class': 'hint' }, speedText(m.id, kind, lengthOfShown())));
        } else {
          about.appendChild(c.el('p', { 'class': 'err' }, 'Cannot be used here. ' + why));
        }
        box.appendChild(about);
        $models.appendChild(box);
        if (kind && (m.id === rec.id || !first)) { if (m.id === rec.id || !rec.id) radio.checked = true; first = first || radio; }
      });
      if (!$models.querySelector('input:checked') && first) first.checked = true;
      $language.value = language;
      $('tx-second').hidden = !latest;
      showError('');
      $setup.hidden = false;
      $actions.hidden = true;
      choose();
      $h.focus();
      $setup.scrollIntoView({ block: 'nearest' });
    }

    function chosen() {
      var r = $models.querySelector('input:checked');
      if (!r) return null;
      var kind = kindFor(r.value, setup.env);
      return { id: r.value, kind: kind, model: Models.get(r.value), installed: have(r.value, kind) };
    }

    // The button and the lines around it follow the model that is picked.
    function choose() {
      var x = chosen(), free = setup.env.freeBytes;
      showError('');
      $from.hidden = !x || x.installed;
      var size = x ? x.model[x.kind].total : 0;
      showRoom($room, x && !x.installed ? size : 0, free);
      $go.textContent = !x || x.installed ? 'Start transcribing' : 'Download ' + mb(size) + ' and transcribe';
    }

    // Says so when a download of this size does not fit. free: null if the browser does not tell.
    function showRoom(p, size, free) {
      var short = typeof free === 'number' && free < size * 1.05;
      p.hidden = !short;
      p.textContent = short ? 'There is not enough room in this browser. This model needs ' + mb(size) + ' and there is room for ' +
        Math.floor(free / 1e6).toLocaleString('en-US') + ' MB. Choose a smaller model, or free up space on this computer.' : '';
    }

    function showError(msg) { $err.textContent = msg ? 'Problem: ' + msg : ''; $err.hidden = !msg; }

    function closeSetup(refocus) {
      if ($setup.hidden) return;
      var opener = setup && setup.opener;
      $setup.hidden = true;
      $models.textContent = '';
      setup = null;
      if (shown) $actions.hidden = false;
      if (refocus && opener) opener.focus();
    }

    $models.addEventListener('change', choose);
    $language.addEventListener('change', function () { language = $language.value; });
    $start.addEventListener('click', function () { openSetup($start); });
    $again.addEventListener('click', function () { openSetup($again); });
    $cancel.addEventListener('click', function () { closeSetup(true); });
    $setup.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') { ev.preventDefault(); closeSetup(true); } });
    $setup.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (c.busy() || !setup || !shown) return;
      var x = chosen();
      if (!x) { showError('Choose a speech model.'); return; }
      if (job) { showError(job.o.only ? 'A speech model is still downloading. ' + WAIT : 'marginQDA is already writing out a recording. ' + WAIT); return; }
      if (after && after.unsaved) { showError('The transcript of "' + after.unsaved.o.name + '" has not been saved yet. In the bar at the bottom of the screen, save it or throw it away first.'); return; }
      if (!$room.hidden) { showError($room.textContent); return; }
      var file = shown.file, projectId = shown.project.id;
      closeSetup(false);
      start({ projectId: projectId, recordingId: file.id, name: file.name, modelId: x.id, kind: x.kind, language: language });
      $jobText.focus({ preventScroll: true });
    });

    // ---------- the job bar ----------

    function announce(msg) {
      $live.textContent = '';
      setTimeout(function () { $live.textContent = msg; }, 50);
    }

    // The page keeps clear of the bar, so it never hides what has focus.
    function makeRoom() {
      var h = $job.hidden ? 0 : $job.offsetHeight;
      document.documentElement.style.setProperty('--job', h + 'px');   // see style.css
    }
    window.addEventListener('resize', makeRoom);

    // state: { text, running, open, slow }
    function bar(state) {
      $job.hidden = false;
      if ($jobText.textContent !== state.text) $jobText.textContent = state.text;
      $bar.hidden = !state.running;
      $jobCancel.hidden = !state.running;
      $jobOpen.hidden = !state.open;
      $jobSlow.hidden = !state.slow;
      if (state.slow) $jobSlow.textContent = state.slow;
      $jobClose.hidden = !!state.running;
      var held = after && after.unsaved;
      $jobClose.textContent = !held ? 'Close this message' : held.asking ? 'Yes, throw it away' : 'Throw this transcript away';
      $words.hidden = !(held && held.why === 'project' && !held.asking);
      $words.value = held && held.why === 'project' ? held.result.text : '';
      makeRoom();
    }

    function closeBar() {
      after = null;
      $job.hidden = true;
      $jobText.textContent = '';
      $words.hidden = true;
      $words.value = '';
      $live.textContent = '';
      makeRoom();
    }

    function finish(mine, text, extra, spoken) {
      if (job !== mine) return;
      job = null;
      var focused = $job.contains(document.activeElement);
      after = extra || null;
      bar({ text: text, open: !!(extra && extra.fileId), slow: extra && extra.slow && extra.slow.label });
      announce(spoken || text);
      if (focused) $jobText.focus({ preventScroll: true });
    }

    function progress(mine, phase, done, total, text) {
      if (job !== mine || mine.control.signal.aborted) return;
      var part = total ? Math.min(1, done / total) : 0;
      if (part) $bar.value = Math.round(part * 1000); else $bar.removeAttribute('value');
      bar({ text: text, running: true });
      var quarter = Math.min(3, Math.floor(part * 4));
      if (mine.phase !== phase) { mine.phase = phase; mine.quarter = quarter; }
      else if (quarter > mine.quarter) {
        mine.quarter = quarter;
        announce((phase === 'download' ? 'Downloading: ' : 'Writing out: ') + quarter * 25 + ' percent.');
      }
    }

    async function start(o) {
      var mine = job = { control: new AbortController(), o: o, phase: '', quarter: 0 };
      var signal = mine.control.signal, store = c.store(), model = Models.get(o.modelId);
      after = null;
      $bar.removeAttribute('value');
      bar({ text: 'Getting ready to write out "' + o.name + '".', running: true });
      announce('Started writing out "' + o.name + '".');
      try {
        var installed = await Models.installed();
        if (!installed.some(function (m) { return m.id === o.modelId && m.kind === o.kind; })) {
          await fetchModel(mine, model);
          renderModels();
        }
        var file = await store.getFile(o.recordingId);
        if (signal.aborted) return;
        if (!file) { finish(mine, 'That recording is not there any more, so nothing was added.'); return; }
        var result = await T.job({ blob: file.blob, modelId: o.modelId, kind: o.kind, language: o.language, signal: signal, onProgress: function (p) {
          if (p.phase === 'prepare') progress(mine, 'prepare', 0, 0, 'Getting "' + o.name + '" ready.');
          else if (p.phase === 'load') progress(mine, 'load', 0, 0, 'Starting the speech model. This can take a minute.');
          else {
            var left = p.secondsLeft === null ? '' : ', ' + S.fmtLeft(p.secondsLeft);
            progress(mine, 'work', p.done, p.total, 'Writing out ' + o.name + ': ' + Math.floor(p.done / p.total * 100) + '%' + left +
              (p.kind !== o.kind ? ' (the slower way, without the graphics chip)' : ''));
          }
        } });
        if (signal.aborted) return;
        if (result.kind !== o.kind) noChip = true;
        await save(mine, o, result);
      } catch (e) {
        if (signal.aborted) return;   // whoever stopped it has said why
        var code = e && typeof e.code === 'string' ? e.code : null;   // a browser error has a number here
        if (code === 'gpu') {
          noChip = true;
          var cpu = Models.info(o.modelId, 'cpu');
          finish(mine, e.message + (cpu ? '' : ' ' + model.name + ' cannot be used that way. Try Small or Base instead.'),
            cpu ? { projectId: o.projectId, recordingId: o.recordingId, slow: { label: 'Download ' + mb(cpu.total) + ' and use the slower way',
              o: Object.assign({}, o, { kind: 'cpu' }) } } : null);
        } else if (code) finish(mine, e.message);
        else finish(mine, 'The recording could not be written out, so nothing was added. Try again.');
      } finally {
        renderModels();
      }
    }

    function fetchModel(mine, model) {
      return Models.download(model.id, mine.o.kind, { signal: mine.control.signal, onProgress: function (p) {
        progress(mine, 'download', p.loaded, p.total, 'Downloading ' + model.name + ': ' + mbNumber(p.loaded) + ' of ' + mb(p.total));
      } });
    }

    // A speech model on its own, from the home screen. only: there is no recording in this job.
    async function getModel(id, kind) {
      var model = Models.get(id), mine = job = { control: new AbortController(), o: { only: true, modelId: id, kind: kind }, phase: '', quarter: 0 };
      after = null;
      $bar.removeAttribute('value');
      bar({ text: 'Starting the download of ' + model.name + '.', running: true });
      announce('Started downloading ' + model.name + '.');
      try {
        await fetchModel(mine, model);
        finish(mine, model.name + ' is ready.');
      } catch (e) {
        finish(mine, e && typeof e.code === 'string' ? e.message : 'The speech model could not be downloaded. Try again.');
      } finally {
        renderModels();
      }
    }

    async function save(mine, o, result) {
      bar({ text: 'Saving the transcript of "' + o.name + '".', running: true });
      if ($jobCancel === document.activeElement) $jobText.focus({ preventScroll: true });
      $jobCancel.hidden = true;   // too late to stop: it must never say nothing was added when something was
      var added;
      mine.saving = true;
      try {
        added = await c.store().addTranscript(o.projectId, o.recordingId, { text: result.text, marks: result.marks, model: o.modelId, language: o.language,
          unlinked: o.unlinked ? o.name : '' });
      } catch (e) {
        if (mine.control.signal.aborted) return;
        hold(mine, o, result, e && e.name === 'QuotaExceededError' ? 'full' : 'failed');
        return;
      }
      if (added.missing) { hold(mine, o, result, added.missing); return; }   // removed meanwhile: keep the words
      if (added.error) { finish(mine, added.error); return; }
      var note = result.kind !== o.kind ? ' The graphics chip could not be used, so it took the slower way.' : '';
      var lost = c.temporary() ? ' It will be lost when you close this page.' : '';
      finish(mine, 'The transcript of "' + o.name + '" is ready. Check the words before you use them.' + note + lost,
        { projectId: o.projectId, recordingId: o.recordingId, fileId: added.file.id });
      c.added(o.projectId);
      refreshActions(token);
    }

    // Keep a finished transcript that could not be saved, and say what can be done with it.
    function hold(mine, o, result, why) {
      if (job !== mine) return;
      job = null;
      var focused = $job.contains(document.activeElement);
      after = { projectId: o.projectId, recordingId: o.recordingId, unsaved: { o: o, result: result, why: why, asking: false } };
      showHeld(true);
      if (focused) $jobText.focus({ preventScroll: true });
    }
    function showHeld(speak) {
      var h = after.unsaved, name = '"' + h.o.name + '"', text, label = 'Try saving again';
      var lost = ' It will be lost if you close this page.';
      if (h.asking) {
        text = 'Throw away the transcript of ' + name + '? It is not saved, so you would have to write it out again.';
        label = 'No, keep it';
      } else if (h.why === 'project') {
        text = 'The project was deleted, so the transcript of ' + name + ' cannot be saved. Copy the words below if you want them.' + lost;
        label = '';
      } else if (h.why === 'recording') {
        text = 'The recording ' + name + ' was removed, but its transcript is still here and not saved.' + lost;
        label = 'Save without the recording';
      } else {
        text = 'The transcript of ' + name + ' is written out but not saved yet. ' + (h.why === 'full'
          ? 'There is no room left in this browser. Keep this recording. Delete a different project or recording that you no longer need, then choose Try saving again.'
          : 'The browser could not save it. Keep this recording, and choose Try saving again.') + lost;
      }
      bar({ text: text, slow: label });
      if (speak) announce(text);
    }

    // Stop the job, and say why.
    function stop(why) {
      if (!job) return;
      var mine = job;
      mine.control.abort();
      finish(mine, mine.o.only ? NO_MODEL : why || STOPPED);
    }

    // Recordings or transcripts that are gone: their job stops, and the bar no longer offers them.
    // ids: recordings, transcripts or projects that the person removed here, having been told what goes with them.
    function stopFor(ids, why) {
      var hit = function (x) { return ids.indexOf(x) !== -1; };
      if (job && (hit(job.o.recordingId) || hit(job.o.projectId))) stop(why);
      else if (after && (hit(after.recordingId) || hit(after.projectId) && after.unsaved || hit(after.fileId))) closeBar();
    }

    // Another tab removed them. A transcript already written out is kept. projectId: given if the whole project went.
    function removedElsewhere(ids, why, projectId) {
      if (job && job.saving) return;   // saving finds out, and keeps it
      var h = after && after.unsaved;
      if (h && (projectId ? after.projectId === projectId : ids.indexOf(after.recordingId) !== -1)) {
        h.why = projectId ? 'project' : 'recording';
        h.asking = false;
        showHeld(true);
      } else stopFor(ids, why);
    }

    // Everything is being removed: stop, and leave no name of anything on the screen.
    function clear(why) {
      var was = job;
      after = null;
      hide();
      stop(why);
      if (was) { after = null; bar({ text: was.o.only ? NO_MODEL : why || STOPPED }); }
      else closeBar();
      $list.textContent = '';
      $get.hidden = true;
      $listMsg.textContent = '';
      asking = null;
    }

    $words.addEventListener('focus', function () { $words.select(); });
    $jobCancel.addEventListener('click', function () { stop(); $jobText.focus({ preventScroll: true }); });
    $jobClose.addEventListener('click', function () {
      var h = after && after.unsaved;
      if (h && !h.asking) {
        h.asking = true;
        showHeld(true);
        $jobSlow.focus({ preventScroll: true });
        return;
      }
      closeBar();
      document.getElementById('main').focus({ preventScroll: true });
    });
    $jobOpen.addEventListener('click', function () {
      if (c.busy() || !after || !after.fileId) return;
      var to = after;
      closeBar();
      c.go('#project=' + to.projectId + '&file=' + to.fileId);
    });
    $jobSlow.addEventListener('click', function () {
      var held = after && after.unsaved;
      if (held && held.asking) {
        held.asking = false;
        showHeld(true);
      } else if (held) {
        if (job) return;
        if (held.why === 'recording') held.o.unlinked = true;
        after = null;
        var mine = job = { control: new AbortController(), o: held.o };
        save(mine, held.o, held.result);
      } else if (job || !after || !after.slow) return;
      else start(after.slow.o);
      $jobText.focus({ preventScroll: true });
    });

    // ---------- the models on this computer ----------

    function say(msg, kind) {
      $listMsg.className = 'homemsg' + (kind ? ' ' + kind : '');
      $listMsg.textContent = msg;
    }

    async function renderModels(focus) {
      var mine = ++listToken, installed = [];
      try { installed = await Models.installed(); } catch (e) { /* no storage, no models */ }
      if (mine !== listToken) return;
      $list.textContent = '';
      installed.forEach(function (m) {
        var key = m.id + '-' + m.kind;
        var name = Models.get(m.id).name + (m.kind === 'cpu' ? ' (slower, no graphics chip)' : ' (for the graphics chip)');
        var li = c.el('li', {});
        li.appendChild(c.el('span', { 'class': 'name' }, name));
        li.appendChild(c.el('span', { 'class': 'meta' }, mb(m.bytes)));
        var row = c.el('div', { 'class': 'row' });
        if (asking !== key) {
          var del = c.el('button', { type: 'button', 'class': 'plain', id: 'model-del-' + key, 'aria-label': 'Delete ' + name }, 'Delete');
          del.addEventListener('click', function () {
            if (c.busy()) return;
            asking = key;
            say('');
            renderModels('model-no-' + key);
          });
          row.appendChild(del);
        } else {
          li.appendChild(c.el('p', { id: 'model-q' }, 'Delete ' + name + '? You can download it again later. Your projects and transcripts are not changed.'));
          var yes = c.el('button', { type: 'button', id: 'model-yes-' + key, 'aria-describedby': 'model-q' }, 'Yes, delete it');
          var no = c.el('button', { type: 'button', 'class': 'plain', id: 'model-no-' + key, 'aria-describedby': 'model-q' }, 'No, keep it');
          var keep = function () { asking = null; renderModels('model-del-' + key); say('Kept ' + name + '.'); };
          no.addEventListener('click', keep);
          li.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') { ev.preventDefault(); keep(); } });
          yes.addEventListener('click', async function () {
            if (c.busy()) return;
            asking = null;
            if (job && job.o.modelId === m.id) {
              await renderModels('model-del-' + key);
              say('That model is being used right now. Cancel the transcript first, or wait for it to finish.', 'error');
              return;
            }
            try {
              await Models.remove(m.id, m.kind);
              await renderModels();
              say(name + ' was deleted from this computer.', 'ok');
              $('models-h').focus();
            } catch (e) {
              await renderModels('model-del-' + key);
              say(name + ' could not be deleted. Try again.', 'error');
            }
          });
          row.appendChild(yes);
          row.appendChild(no);
        }
        li.appendChild(row);
        $list.appendChild(li);
      });
      if (focus && $(focus)) $(focus).focus();
      await offerModels(installed, mine);
    }

    // No speech model here yet: offer the ones that this computer can use, with the recommended one chosen.
    async function offerModels(installed, mine) {
      if (installed.some(function (m) { return !Models.get(m.id).ai; })) { $get.hidden = true; return; }
      var env = await Models.probe();
      if (mine !== listToken) return;
      listEnv = env;
      var was = $pick.value, rec = S.recommend(Object.assign({}, env, { gpu: env.gpu && !noChip })).id;
      $pick.textContent = '';
      Models.LIST.forEach(function (m) {
        var kind = kindFor(m.id, env);
        if (kind) $pick.appendChild(c.el('option', { value: m.id }, m.name + ', ' + mb(m[kind].total) + (m.id === rec ? ' (recommended)' : '')));
      });
      $pick.value = was || rec;
      if (!$pick.value) $pick.value = rec || 'tiny';   // the one chosen before cannot be used here any more
      showPick();
      $get.hidden = false;
    }
    function showPick() {
      var m = Models.get($pick.value);
      $download.textContent = 'Download ' + m.name;
      $('models-about').textContent = m.description + ' It will come from huggingface.co.';
      showRoom($('models-room'), m[kindFor(m.id, listEnv)].total, listEnv.freeBytes);
    }
    $pick.addEventListener('change', function () { say(''); showPick(); });
    $download.addEventListener('click', function () {
      if (c.busy() || !$('models-room').hidden) return;
      if (job) { say((job.o.only ? 'A speech model is already downloading. ' : 'marginQDA is writing out a recording. ') + WAIT, 'error'); return; }
      if (after && after.unsaved) { say('The transcript of "' + after.unsaved.o.name + '" has not been saved yet. In the bar at the bottom of the screen, save it or throw it away first.', 'error'); return; }
      say('');
      getModel($pick.value, kindFor($pick.value, listEnv));
      $jobText.focus({ preventScroll: true });
    });

    return {
      showRecording: showRecording, hide: hide, stop: stop, stopFor: stopFor, removedElsewhere: removedElsewhere, clear: clear,
      running: function () { return !!job; },
      writing: function () { return !!job && !job.o.only; },
      // The finished transcript that is not saved yet: { name, projectId, recordingId }, or null.
      unsaved: function () {
        var o = after && after.unsaved ? after.unsaved.o : job && job.saving ? job.o : null;
        return o && { name: o.name, projectId: o.projectId, recordingId: o.recordingId };
      },
      // Also tidies away pieces of a download that never finished, unless one is running somewhere.
      renderModels: function () { asking = null; say(''); if (!job) Models.clean(); return renderModels(); },
      removeModels: function (onBlocked) { return Models.removeAll({ onBlocked: onBlocked }); }
    };
  }

  root.MarginTranscribeUI = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
