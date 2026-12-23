// SPDX-License-Identifier: AGPL-3.0-only
// A readable, chronological methods appendix from the append-only AI log.
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var K = isNode ? require('./ask.js') : root.MarginAsk;
  var C = isNode ? require('./coding.js') : root.MarginCoding;
  var UNSENT = 'Stopped before anything was sent.';   // ai-client.js writes this when a request was stopped before it left
  var REMOVED = '[removed]';
  var PROVIDERS = { builtin: 'Built-in AI', ollama: 'Ollama', claude: 'Claude (Anthropic)', openai: 'ChatGPT (OpenAI)', gemini: 'Gemini (Google)' };
  var STATUSES = { sent: 'No completion recorded', done: 'Completed', failed: 'Failed', stopped: 'Stopped by the researcher' };
  var DECISIONS = { accepted: 'Accepted', changed: 'Accepted with changes', rejected: 'Rejected', undone: 'Decision undone' };

  function compare(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
  function has(record, key) { return Object.prototype.hasOwnProperty.call(record, key); }
  // On one line, so that nothing in the log can look like a line of the appendix.
  function text(value) { return value == null || value === '' ? 'Not recorded' : String(value).replace(/\s+/g, ' '); }
  function named(list, key) { return has(list, key) ? list[key] : text(key); }
  function when(iso) {
    var d = new Date(iso);
    return iso == null || iso === '' || isNaN(d) ? text(iso) : d.toLocaleString('en-US', { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });
  }
  function unsent(entry) { return entry.status === 'stopped' && entry.error === UNSENT; }
  // Clearing a removed transcript's words also takes away the note that nothing was sent. An answer shows that it was.
  function unsure(entry) { return entry.status === 'stopped' && !!entry.cleared && !entry.response; }
  function add(blocks, style, value, pageBreak) {
    var block = { style: style, text: String(value == null ? '' : value) };
    if (pageBreak) block.pageBreak = true;
    blocks.push(block);
  }
  function field(blocks, label, value) { add(blocks, 'Normal', label + ': ' + text(value)); }
  function long(blocks, label, value, empty) {
    add(blocks, 'Label', label);
    add(blocks, 'Quote', value == null || value === '' ? (empty || 'None recorded.') : value);
  }
  function isRequest(entry) { return !entry.about && !entry.event; }
  function provider(entry) { return named(PROVIDERS, entry.provider); }

  function valid(snapshot) {
    if (!snapshot || !object(snapshot.project) || typeof snapshot.project.name !== 'string') return false;
    if (snapshot.aiLog != null && !Array.isArray(snapshot.aiLog)) return false;
    return (snapshot.aiLog || []).every(function (entry) {
      if (!object(entry) || typeof entry.id !== 'string' || typeof entry.created !== 'string' ||
          (entry.projectId != null && snapshot.project.id != null && entry.projectId !== snapshot.project.id) ||
          (entry.cites != null && !Array.isArray(entry.cites)) || (entry.codes != null && !Array.isArray(entry.codes))) return false;
      return (entry.cites || []).every(object) && (entry.codes || []).every(object);
    });
  }

  function byRecordedTime(a, b) {
    return compare(a.created, b.created) || compare(typeof a.order === 'number' ? a.order : 0, typeof b.order === 'number' ? b.order : 0) || compare(a.id, b.id);
  }

  function unique(values) { return Array.from(new Set(values)); }

  function summary(blocks, entries, style) {
    var requests = entries.filter(isRequest), decisions = entries.filter(function (entry) { return !!entry.about; });
    var clearing = entries.filter(function (entry) { return entry.event === 'cleared'; });
    var named = entries.filter(function (entry) { return !entry.event; });
    var models = unique(named.map(function (entry) { return provider(entry) + ' / ' + text(entry.model); }));
    var destinations = unique(requests.filter(function (entry) { return !unsent(entry) && !unsure(entry); }).map(function (entry) { return text(entry.sentTo); }));
    add(blocks, style, 'AI use summary');
    field(blocks, 'AI requests recorded', requests.length);
    [['completed', function (e) { return e.status === 'done'; }], ['failed', function (e) { return e.status === 'failed'; }],
      ['stopped by the researcher', function (e) { return e.status === 'stopped' && !unsent(e) && !unsure(e); }], ['stopped, and it is not known if anything was sent', unsure], ['stopped before anything was sent', unsent],
      ['with no completion recorded', function (e) { return e.status === 'sent'; }]].forEach(function (x) {
      var n = requests.filter(x[1]).length;
      if (n) add(blocks, 'Normal', 'Of these, ' + x[0] + ': ' + n);
    });
    field(blocks, 'Researcher decisions recorded', decisions.length);
    outcomes(blocks, decisions);
    field(blocks, 'Transcript-word clearing events', clearing.length);
    var shares = entries.filter(function (entry) { return entry.event === 'shared'; }), confirmed = shares.filter(function (entry) { return entry.status === 'done'; }).length;
    if (confirmed) field(blocks, 'Times the numbers of this log were sent to the study of AI use', confirmed);
    if (shares.length > confirmed) field(blocks, 'Times this was tried, and the study did not confirm it', shares.length - confirmed);
    if (models.length) {
      add(blocks, 'Label', 'AI providers and models named in the log');
      models.forEach(function (model) { add(blocks, 'Normal', model); });
    }
    if (destinations.length) {
      add(blocks, 'Label', 'Where requests were sent');
      destinations.forEach(function (destination) { add(blocks, 'Normal', destination); });
    }
  }

  // How it ended for each suggestion. Decisions whose words were cleared cannot be told apart, so they are only counted.
  function outcomes(blocks, decisions) {
    var known = decisions.filter(function (e) { return !e.cleared; }), hidden = decisions.length - known.length, last = Array.from(C.lastDecisions(known).values());
    if (!decisions.length) return;
    add(blocks, 'Label', 'The last decision on each suggestion');
    [['Accepted', 'accepted'], ['Accepted with changes', 'changed'], ['Rejected', 'rejected'], ['Undone, with no new decision', 'undone']].forEach(function (x) {
      add(blocks, 'Normal', x[0] + ': ' + last.filter(function (e) { return e.decision === x[1]; }).length);
    });
    if (hidden) add(blocks, 'Normal', 'Not counted here, because their words were cleared: ' + hidden + (hidden === 1 ? ' decision' : ' decisions'));
  }
  // The number of the entry that each 'undone' entry took back, by its id.
  function takenBack(entries) {
    var last = new Map(), out = Object.create(null);
    entries.forEach(function (e, index) {
      if (!e.about || e.cleared) return;
      var key = C.suggestionKey(e.about, e.suggested, e.quote);
      if (e.decision === 'undone' && last.has(key)) out[e.id] = last.get(key);
      last.set(key, index + 1);
    });
    return out;
  }

  // The passages behind a request. For a written answer, only the first `used` of them were sent to the AI.
  function citations(blocks, entry) {
    if (!entry.cites || !entry.cites.length) return;
    add(blocks, 'Label', entry.used != null ? 'Passages found for this question' : 'Passages');
    entry.cites.forEach(function (cite, index) {
      add(blocks, 'Label', 'Passage ' + (index + 1) + (entry.used != null && index >= entry.used ? ' (found, but not sent for the written answer)' : ''));
      field(blocks, 'Transcript', cite.file);
      if (cite.start != null || cite.end != null) field(blocks, 'Characters', text(cite.start) + ' to ' + text(cite.end) + ' of the transcript');
      if (cite.why) long(blocks, 'Reason the AI gave for this passage', cite.why);
      long(blocks, 'Passage text', cite.text);
    });
  }

  // names: the codes that are in the project now, by id.
  function codes(blocks, entry, names) {
    if (!entry.codes || !entry.codes.length) return;
    add(blocks, 'Label', entry.about ? 'Codes in this decision about a theme' : 'Codes sent with this request');
    if (entry.cleared) { add(blocks, 'Normal', REMOVED); return; }
    entry.codes.forEach(function (code) {
      var line = text(code.name);
      if (!entry.about && code.n != null) line += ' (passages sent for this code: ' + text(code.n) + ')';
      if (code.from != null) line += ' (it was under ' + (has(names, code.from) ? '"' + text(names[code.from]) + '"' : 'a code that is no longer in the project') + ' before)';
      add(blocks, 'Normal', line);
    });
  }

  function request(blocks, entry, names) {
    var not = unsent(entry), maybe = unsure(entry), asked = entry.ask != null && K.questionOf(entry);
    field(blocks, 'Status', not ? 'Stopped by the researcher before anything was sent' : maybe ? 'Stopped by the researcher. It is not known if anything was sent, because that note was cleared with the words' : named(STATUSES, entry.status));
    field(blocks, 'Finished', when(entry.finished));
    if (!not && !maybe) field(blocks, 'Where it ran', entry.place === 'computer' ? 'On this computer' : entry.place === 'cloud' ? 'With a cloud AI provider' : entry.place);
    field(blocks, 'AI provider', provider(entry));
    field(blocks, 'Model', entry.model);
    field(blocks, not ? 'It would have been sent to' : maybe ? 'It was, or would have been, sent to' : 'Sent to', entry.sentTo);
    if (asked) long(blocks, 'Question', asked);
    if (entry.unlisted) add(blocks, 'Normal', 'The researcher removed this question from the list of questions. The log keeps it.');
    if (entry.used != null) field(blocks, entry.status === 'done' ? 'Passages used to write the answer' : 'Passages chosen for the answer', entry.cleared ? 'Not known. The count was cleared with the words' : entry.used);
    long(blocks, not ? 'Instructions prepared for the AI, not sent' : maybe ? 'Instructions prepared for the AI' : 'Instructions given to the AI', entry.system);
    long(blocks, not ? 'Material prepared for the AI, not sent' : maybe ? 'Material prepared for the AI' : 'Material sent to the AI', entry.prompt);
    citations(blocks, entry);
    codes(blocks, entry, names);
    if (not) return;
    long(blocks, 'AI response', entry.response, 'No response recorded.');
    if (entry.error || entry.status === 'failed') long(blocks, 'Error', entry.error, 'No error details recorded.');
  }

  function decision(blocks, entry, names, numbers, back) {
    field(blocks, 'About', has(numbers, entry.about) ? 'log entry ' + numbers[entry.about] : 'a request that is not in this log');
    field(blocks, 'Decision', named(DECISIONS, entry.decision) + (has(back, entry.id) ? ' (the decision in log entry ' + back[entry.id] + ')' : ''));
    field(blocks, 'AI provider', provider(entry));
    field(blocks, 'Model', entry.model);
    if (entry.suggested != null) long(blocks, entry.themes ? 'Suggested theme' : 'Suggested code', entry.suggested);
    if (entry.quote) long(blocks, 'Passage quoted by the AI', entry.quote);
    if (entry.why) long(blocks, 'Reason given by the AI', entry.why);
    var undone = entry.decision === 'undone';
    if (entry.code) long(blocks, (entry.themes ? 'Theme' : 'Code') + (undone ? ' in the decision that was undone' : ' kept by the researcher'), entry.code);
    if (entry.passage) long(blocks, (entry.themes ? 'Theme description' : 'Passage') + (undone ? ' in the decision that was undone' : ' kept by the researcher'), entry.passage);
    if (entry.made != null) field(blocks, 'A new code was made for the theme', entry.made ? 'Yes' : 'No');
    if (entry.filled != null) field(blocks, 'An empty description was filled in', entry.filled ? 'Yes' : 'No');
    codes(blocks, entry, names);
  }

  // Transcripts written by the speech model are AI work too, but they are not in the log: the transcript itself says how it was made.
  function speech(blocks, snapshot, style) {
    var list = (snapshot.files || []).filter(function (f) { return object(f) && object(f.timing); }).sort(function (a, b) { return compare(a.name, b.name) || compare(a.id, b.id); });
    add(blocks, style, 'Transcripts written by AI');
    if (!list.length) { add(blocks, 'Normal', 'No transcript in this project is marked as written by marginQDA\'s speech recognition.'); return; }
    add(blocks, 'Normal', 'A Whisper speech model wrote these transcripts from recordings, on the researcher\'s computer. The recordings were not sent anywhere. The log does not record this step, or corrections that the researcher made to the words. Transcripts that were removed are not listed.');
    list.forEach(function (f) { add(blocks, 'Normal', text(f.name) + '. Whisper model: ' + text(f.timing.model) + '. Language: ' + text(f.timing.language) + '. Added: ' + when(f.added) + '.'); });
  }

  function clearing(blocks, entry) {
    field(blocks, 'Log entries changed', entry.entries);
    add(blocks, 'Normal', 'Words from the removed transcript were replaced with [removed]. The entry times, models and decisions remain in the log.');
  }

  function shared(blocks, entry) {
    var sent = entry.event === 'shared';
    field(blocks, sent ? 'Entries that the numbers came from' : 'Entries that the deleted numbers came from', entry.entries);
    field(blocks, 'Status', entry.status === 'done' ? 'Confirmed by the study' : 'Not confirmed by the study');
    field(blocks, 'Sent to', entry.sentTo);
    if (sent) { add(blocks, 'Normal', 'The researcher chose to share these numbers for a study of how people work with AI. No words from transcripts, questions, codes or memos are in them.'); long(blocks, 'The numbers, without the share code', entry.prompt); }
  }

  function blocks(snapshot, exportedAt, embedded) {
    if (!valid(snapshot)) return null;
    var entries = (snapshot.aiLog || []).slice().sort(byRecordedTime);
    var out = [], sectionStyle = embedded ? 'Heading2' : 'Heading1', entryStyle = embedded ? 'Heading3' : 'Heading2';
    add(out, embedded ? 'Heading1' : 'Title', 'AI methods appendix', embedded);
    field(out, 'Project', snapshot.project.name);
    field(out, 'Exported', when(exportedAt || new Date().toISOString()));
    add(out, 'Label', 'Keep this private. It can hold words from your interviews, and names.');
    add(out, 'Normal', 'Before you share or publish it, or attach it to a paper, take out what people said and anything that could identify them. The AI use summary below has the numbers for a methods section.');
    add(out, 'Normal', 'This appendix records AI requests, the material and instructions sent, responses, destinations, and researcher decisions. Entries are listed by their recorded time. Every decision stays listed, including a decision that was later undone. [removed] means that words from a removed transcript were deliberately cleared.');
    var names = Object.create(null), numbers = Object.create(null);
    (snapshot.codes || []).forEach(function (code) { if (object(code)) names[code.id] = code.name; });
    entries.forEach(function (entry, index) { numbers[entry.id] = index + 1; });
    var back = takenBack(entries);
    summary(out, entries, sectionStyle);
    speech(out, snapshot, sectionStyle);
    add(out, sectionStyle, 'Log entries');
    if (!entries.length) add(out, 'Normal', 'No AI requests or decisions were recorded.');
    entries.forEach(function (entry, index) {
      add(out, entryStyle, (index + 1) + '. ' + text(entry.purpose || (entry.about ? 'Researcher decision' : entry.event === 'cleared' ? 'Words of a removed transcript cleared' : 'AI log entry')));
      field(out, 'Recorded', when(entry.created));
      if (entry.cleared) field(out, 'The transcript was removed, and its words were cleared from this entry on', when(entry.cleared));
      if (entry.file != null) field(out, 'Transcript', entry.file);
      if (entry.scope != null) field(out, 'Source', entry.scope === 'file' ? 'Transcript' : entry.scope === 'passage' ? 'Passage' : entry.scope);
      if (entry.start != null || entry.end != null) field(out, 'Characters', text(entry.start) + ' to ' + text(entry.end) + ' of the transcript');
      if (entry.part != null || entry.parts != null) field(out, 'Transcript part', text(entry.part) + ' of ' + text(entry.parts));
      if (entry.event === 'cleared') clearing(out, entry);
      else if (entry.event) shared(out, entry);
      else if (entry.about) decision(out, entry, names, numbers, back);
      else request(out, entry, names);
    });
    return out;
  }

  var api = { blocks: blocks, when: when };
  if (isNode) module.exports = api; else root.MarginAiLogExport = api;
})(typeof window !== 'undefined' ? window : globalThis);
