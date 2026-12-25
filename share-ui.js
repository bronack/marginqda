// SPDX-License-Identifier: AGPL-3.0-only
// "Share this log for study" on the AI log screen (T16b). Nothing is sent by itself: a person opens it, reads the exact text, ticks the box and
// chooses Send. The share is written in the log before anything leaves. What was sent can be taken back.
(function (root) {
  'use strict';
  var R = root.MarginShare, A = root.MarginAI;

  // c: { el, store(), fmtDate, address(): where to send, or null, changed(project): draw the log again, busy() }. deps.send: for tests.
  function create(c, deps) {
    var $ = function (id) { return document.getElementById(id); };
    var send = deps && deps.send || function (message) { return root.MarginAIClient.viaFrame('share-log.html', 'allow-scripts', '*', Object.assign({ type: 'send' }, message), null, 60000); };
    var project = null, log = [], shown = null, working = null, visit = 0;   // working: the id of the project that is being sent or taken back
      // shown: { code, text, n } is what the person is reading

    function hide(id, yes) { $(id).hidden = yes; }
    function message(words, kind) { var m = $('share-msg'); m.className = 'codemsg' + (kind ? ' ' + kind : ''); m.textContent = words; }
    function problem(words) { $('share-err').textContent = words ? 'Problem: ' + words : ''; hide('share-err', !words); if (words) $('share-yes').setAttribute('aria-invalid', 'true'); else $('share-yes').removeAttribute('aria-invalid'); }
    function entries(n) { return n.toLocaleString() + (n === 1 ? ' entry' : ' entries'); }
    function newCode() { return Array.from(root.crypto.getRandomValues(new Uint8Array(16))).map(function (b) { return b.toString(16).padStart(2, '0'); }).join(''); }
    function lock(id) { var yes = !!id; working = id; ['share-open', 'share-go', 'share-no', 'share-stop', 'share-yes'].forEach(function (b) { $(b).disabled = yes; }); if (!yes && project && document.activeElement === document.body) $('share-h').focus(); }
    function close() { shown = null; hide('share-panel', true); $('share-text').textContent = ''; $('share-yes').checked = false; problem(''); }

    function draw() {
      var s = project.share, can = !!c.address(), any = log.some(function (e) { return !e.event; }), last = log.find(function (e) { return e.event === 'shared' || e.event === 'unshared'; });   // newest first
      close();
      hide('share', !s && !last && !(can && any));   // a copy that cannot share says nothing about it
      $('share-state').textContent = !s && !last ? 'Sharing is off. Nothing from this log has been sent to the study.'
        : !s && last.event === 'unshared' && last.status === 'done' ? 'Sharing is off. On ' + c.fmtDate(last.finished) + ', the study confirmed that it deleted what you sent.'
        : !s ? 'Sharing is off here. This log shows that ' + (last.event === 'shared' && last.status !== 'done' ? 'marginQDA tried to send its numbers to the study from another browser or another copy of this project. They may have arrived.' : 'its numbers were sent to the study from another browser or another copy of this project.') + ' To have them deleted, open the project there, or give your share code to the study.'
        : s.state === 'sent' ? 'You sent the numbers from ' + entries(s.entries) + ' on ' + c.fmtDate(s.at) + '. Entries that came later have not been sent. They are only sent if you choose to send again, and then the new numbers take the place of the old ones.'
          : s.state === 'off' ? 'Sharing is off, and nothing more will be sent. But the study has not confirmed that it deleted what you sent before.'
            : (s.confirmed ? 'The study has the numbers you sent on ' + c.fmtDate(s.confirmed) + '. ' : '') + 'marginQDA tried to send the numbers from this log on ' + c.fmtDate(s.at) + ', but the study did not confirm it. They may have arrived. You can send them again, or stop sharing.';
      hide('share-open', !can || !any || !!(s && s.state === 'off'));
      $('share-open').textContent = s ? 'See what would be sent now' : 'See what would be sent';
      hide('share-stop', !s || !can);
      $('share-stop').textContent = s && s.state === 'off' ? 'Ask again to delete what I sent' : 'Stop sharing and delete what I sent';
      hide('share-cannot', !s || can);
      hide('share-code-line', !s);
      $('share-code').textContent = s ? s.code : '';
    }

    function open() {
      var rows = R.rows(log, A.tokens), code = project.share ? project.share.code : newCode();
      shown = { code: code, text: R.body(code, rows), n: rows.length, again: !!project.share };
      message('');
      problem('');
      $('share-yes').checked = false;
      $('share-text').textContent = shown.text;
      hide('share-panel', false);
      $('share-h2').focus();
    }

    // The newest project and log. False when the person has gone to another screen.
    async function fresh() {
      var v = visit, p = await c.store().getProject(project.id), l = await c.store().listAiLog(project.id);
      if (v !== visit) return false;
      if (!p) throw new Error('gone');
      project = p; log = l;
      return true;
    }
    // Sends, and gives true when the study confirmed it.
    async function deliver(text) {
      try { return R.taken(await send({ url: c.address(), body: text })); } catch (e) { return false; }
    }
    async function finish(v, p, words, kind) {
      if (!project || project.id !== p.id) return;   // the person is on another screen. When they come back, the log and this section say how it ended
      var here = v === visit;
      await c.changed(p.id);
      var at = document.activeElement, elsewhere = at && at !== document.body && !$('share').contains(at);   // the person went on with something else while waiting
      if (project && project.id === p.id) { message(words, kind); if (here && !elsewhere) $('share-h').focus(); }
    }

    async function go() {
      if (working || c.busy() || !shown) return;
      if (!$('share-yes').checked) { problem('Read what would be sent. Then check the box, if you choose to send it.'); $('share-yes').focus(); return; }
      problem('');
      lock(project.id);
      var v = visit;
      try {
        var was = shown;
        if (!await fresh()) return;
        // Another window may have changed the log, or sharing. Only what the person has read is sent.
        if (!!project.share !== was.again || (project.share && (project.share.code !== was.code || project.share.state === 'off')) || R.body(was.code, R.rows(log, A.tokens)) !== was.text) {
          await finish(v, project, 'Nothing was sent. The log or sharing was changed in another window. Read what would be sent again, then decide.', 'warn');
          return;
        }
        var p = project, r = await c.store().startShare(p.id, { code: was.code, entries: was.n, sentTo: c.address(), text: was.text, again: was.again });
        if (r.error) { message('Problem: ' + r.error, 'error'); return; }
        message('Sending. Please wait.');
        var ok = await deliver(was.text);
        await c.store().finishShare(p.id, r.entry.id, was.code, ok, r.at);
        await finish(v, p, ok ? 'Sent. Thank you. Nothing more is sent unless you choose it again.' : 'The study did not confirm that it got the numbers. Check your internet connection, then try again.', ok ? 'ok' : 'error');
      } catch (e) { if (v === visit) message('Problem: marginQDA could not do this. Reload the page to see what was sent, then try again.', 'error'); }
      finally { lock(null); }
    }

    async function stop() {
      if (working || c.busy() || !project || !project.share) return;
      lock(project.id);
      var v = visit;
      try {
        close();
        message('Asking the study to delete what you sent. Please wait.');
        var p = project, r = await c.store().stopShare(p.id, c.address());   // off first: from here on, nothing more is sent
        if (r.error) { message('Problem: ' + r.error, 'error'); return; }
        var ok = await deliver(R.deletion(r.code));
        await c.store().finishStop(p.id, r.entry.id, r.code, ok);
        await finish(v, p, ok ? 'Sharing is off. The study confirmed that it deleted what you sent.' : 'Sharing is off, and nothing more will be sent. The study did not confirm that it deleted what you sent before. Check your internet connection, then ask again.', ok ? 'ok' : 'error');
      } catch (e) { if (v === visit) message('Problem: marginQDA could not do this. Reload the page to see if sharing is off, then try again.', 'error'); }
      finally { lock(null); }
    }

    $('share-open').addEventListener('click', function () { if (!working && !c.busy() && project) open(); });
    $('share-go').addEventListener('click', go);
    $('share-stop').addEventListener('click', stop);
    function no() { close(); message('Nothing was sent.'); $('share-open').focus(); }
    $('share-no').addEventListener('click', function () { if (!working) no(); });
    $('share-panel').addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && !working) { ev.preventDefault(); no(); } });
    $('share-yes').addEventListener('change', function () { problem(''); });

    return {
      show: function (p, entriesNow) { if (working === p.id) message('Please wait for an answer from the study.'); else if (!project || project.id !== p.id) message(''); project = p; log = entriesNow; visit++; draw(); },
      hide: function () { visit++; project = null; log = []; close(); message(''); hide('share', true); $('share-code').textContent = ''; }
    };
  }
  root.MarginShareUI = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
