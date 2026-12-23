// SPDX-License-Identifier: AGPL-3.0-only
// Writes out a recording on this computer: decode the sound, start the speech engine in a worker, go through it
// piece by piece. Nothing here reaches the internet; the worker has no way to and is told not to try.
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var S = isNode ? require('./speech.js') : root.MarginSpeech;

  var RATE = 16000, MAX_SECONDS = 3 * 3600;
  var SPEED_KEY = 'margin-qda-speed';
  var TOO_LONG = 'This recording is longer than 3 hours, which is more than this computer can hold in memory at once. Cut it into shorter parts and add those.';
  var NO_SOUND = 'This video has no sound, so there is nothing to write out.';
  var CANNOT_DECODE = 'The sound in this recording could not be read. Try saving it as MP3 or M4A and adding it again.';
  var NO_SPEECH = 'No speech was found in this recording, so no transcript was made. Check that you can hear talking when you play it, and that the language is right.';
  var CANCELLED = 'Stopped. Nothing was added.';

  // The languages offered, English first. The engine assumes English if it is not told.
  var LANGUAGES = ('en:English,af:Afrikaans,sq:Albanian,am:Amharic,ar:Arabic,hy:Armenian,az:Azerbaijani,be:Belarusian,bn:Bengali,' +
    'bs:Bosnian,bg:Bulgarian,my:Burmese,ca:Catalan,zh:Chinese,hr:Croatian,cs:Czech,da:Danish,nl:Dutch,et:Estonian,fi:Finnish,' +
    'fr:French,gl:Galician,ka:Georgian,de:German,el:Greek,gu:Gujarati,ha:Hausa,he:Hebrew,hi:Hindi,hu:Hungarian,is:Icelandic,' +
    'id:Indonesian,it:Italian,ja:Japanese,kn:Kannada,kk:Kazakh,km:Khmer,ko:Korean,lo:Lao,lv:Latvian,lt:Lithuanian,mk:Macedonian,' +
    'ms:Malay,ml:Malayalam,mr:Marathi,mn:Mongolian,ne:Nepali,no:Norwegian,fa:Persian,pl:Polish,pt:Portuguese,pa:Punjabi,' +
    'ro:Romanian,ru:Russian,sr:Serbian,si:Sinhala,sk:Slovak,sl:Slovenian,so:Somali,es:Spanish,sw:Swahili,sv:Swedish,tl:Tagalog,' +
    'ta:Tamil,te:Telugu,th:Thai,tr:Turkish,tk:Turkmen,uk:Ukrainian,ur:Urdu,uz:Uzbek,vi:Vietnamese,cy:Welsh,yo:Yoruba')
    .split(',').map(function (x) { var p = x.split(':'); return { code: p[0], name: p[1] }; });

  function fail(code, message) { var e = new Error(message); e.code = code; return e; }

  // ---------- sound ----------

  // Whether a video has a sound track, to explain why it could not be decoded. False only when sure it has none.
  function hasSound(blob) {
    return new Promise(function (resolve) {
      var v = document.createElement('video'), url = URL.createObjectURL(blob), done = false;
      function finish(yes) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        v.removeAttribute('src');
        v.load();
        URL.revokeObjectURL(url);
        resolve(yes);
      }
      var timer = setTimeout(function () { finish(true); }, 10000);
      v.muted = true;
      v.preload = 'auto';
      v.onerror = function () { finish(true); };
      v.onloadeddata = function () {
        try { finish(v.captureStream().getAudioTracks().length > 0); } catch (e) { finish(true); }
      };
      v.src = url;
    });
  }

  // The length from the file's header, so a huge recording is refused before it is read. null if unknown.
  function headerSeconds(blob) {
    var M = root.MarginMedia;
    if (!M || !root.document) return Promise.resolve(null);
    return M.readMetadata(blob, /^video\//.test(blob.type) ? 'video' : 'audio').catch(function () { return null; });
  }

  // The sound of a recording as 16,000 samples a second, one channel.
  async function decode(blob) {
    if ((await headerSeconds(blob)) > MAX_SECONDS) throw fail('toolong', TOO_LONG);
    var video = /^video\//.test(blob.type), audio;
    try {
      var context = new root.OfflineAudioContext(1, 1, RATE);
      audio = await context.decodeAudioData(await blob.arrayBuffer());
    } catch (e) {
      if (video && !(await hasSound(blob))) throw fail('nosound', NO_SOUND);
      throw fail('decode', CANNOT_DECODE);
    }
    if (!audio.length) throw video ? fail('nosound', NO_SOUND) : fail('decode', CANNOT_DECODE);
    if (audio.length > MAX_SECONDS * RATE) throw fail('toolong', TOO_LONG);
    var n = audio.numberOfChannels;
    if (n === 1) return audio.getChannelData(0);
    var out = new Float32Array(audio.length);
    for (var c = 0; c < n; c++) {
      var data = audio.getChannelData(c);
      for (var i = 0; i < out.length; i++) out[i] += data[i] / n;
    }
    return out;
  }

  // ---------- the worker ----------

  // Sent to the worker as text, so it may use nothing from outside itself.
  function workerMain() {
    var asr = null;
    self.onmessage = async function (ev) {
      var m = ev.data;
      try {
        if (m.type === 'load') {
          if (m.device === 'webgpu' && !(self.navigator.gpu && await self.navigator.gpu.requestAdapter())) throw new Error('No graphics chip adapter');
          var url = function (x) { return URL.createObjectURL(new Blob([x], { type: 'text/javascript' })); };
          var lib = await import(url(m.lib));
          var env = lib.env;
          env.allowLocalModels = false;
          env.useBrowserCache = false;
          env.useWasmCache = false;
          env.useCustomCache = true;
          var files = m.files;
          env.customCache = {
            match: async function (key) {
              var address = String(key.url || key);
              var name = Object.keys(files).find(function (n) { return address.endsWith('/' + n); });
              return name ? new Response(files[name], { headers: { 'content-length': String(files[name].size) } }) : undefined;
            },
            put: async function () {}
          };
          // A file that is not in memory does not exist. Nothing is ever asked for over the network.
          env.fetch = async function () { return new Response(null, { status: 404 }); };
          var wasm = env.backends.onnx.wasm;
          wasm.wasmPaths = { mjs: url(m.glue), wasm: 'blob:none' };
          wasm.wasmBinary = m.wasm;
          wasm.numThreads = 1;
          asr = await lib.pipeline('automatic-speech-recognition', 'margin/speech', { device: m.device, dtype: m.dtype });
          files = {};
          m.files = m.wasm = m.lib = m.glue = null;
          if (m.device === 'webgpu') {
            var device = env.backends.onnx.webgpu && await env.backends.onnx.webgpu.device;
            if (device && device.lost) device.lost.then(function () { self.postMessage({ type: 'error', message: 'Graphics chip lost' }); });
          }
          self.postMessage({ type: 'loaded' });
        } else if (m.type === 'run') {
          var r = await asr(m.audio, { return_timestamps: 'word', language: m.language, task: 'transcribe' });
          self.postMessage({ type: 'result', words: (r.chunks || []).map(function (c) {
            return { text: c.text, t0: c.timestamp[0], t1: c.timestamp[1] };
          }) });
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

  // ---------- the engine files (vendor/speech-*.js), loaded only when someone transcribes ----------

  var scripts = {};
  function loadScript(src) {
    if (!scripts[src]) {
      scripts[src] = new Promise(function (resolve, reject) {
        var script = document.createElement('script');
        script.src = src;
        script.onload = function () { resolve(); };
        script.onerror = function () { script.remove(); delete scripts[src]; reject(new Error('missing ' + src)); };
        document.head.appendChild(script);
      });
    }
    return scripts[src];
  }

  async function unzip(text) {
    var raw = root.atob(text), bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return new Response(new Blob([bytes]).stream().pipeThrough(new root.DecompressionStream('gzip'))).arrayBuffer();
  }

  // Loads packed files and unpacks everything they put in the global named `box`.
  async function unpack(files, box) {
    await Promise.all(files.map(loadScript));
    var packed = root[box], out = {};
    for (var name in packed) out[name] = await unzip(packed[name]);
    return out;
  }

  async function engineSources() {
    try {
      return await unpack(['vendor/speech-lib.js', 'vendor/speech-ort-glue.js', 'vendor/speech-ort-wasm.js'], 'MarginSpeechSources');
    } catch (e) {
      throw fail('engine', 'The speech engine could not be opened. Check that all of marginQDA\'s files are there, then reload the page.');
    }
  }

  // ---------- remembered speed (numbers only) ----------

  function speeds(storage) {
    try {
      var all = JSON.parse((storage || root.localStorage).getItem(SPEED_KEY));
      return all && typeof all === 'object' ? all : {};
    } catch (e) { return {}; }
  }
  // Seconds of audio per second measured on this computer, or null.
  function savedSpeed(modelId, kind, storage) {
    var v = speeds(storage)[modelId + ':' + kind];
    return typeof v === 'number' && v > 0 && isFinite(v) ? v : null;
  }
  function saveSpeed(modelId, kind, value, storage) {
    var all = speeds(storage);
    all[modelId + ':' + kind] = Math.round(value * 100) / 100;
    try { (storage || root.localStorage).setItem(SPEED_KEY, JSON.stringify(all)); } catch (e) { /* only a guess is lost */ }
  }

  // ---------- one job ----------

  var running = false;

  // options: { blob, modelId, kind: 'gpu'|'cpu', language, onProgress, signal, deps }.
  // onProgress({ phase: 'prepare'|'load'|'work', done, total (seconds of audio), secondsLeft, speed, kind }).
  // Resolves to { text, marks, words (a count), speed, kind }. Rejects with an Error whose code is 'cancelled', 'busy',
  // 'model', 'toolong', 'nosound', 'decode', 'nospeech', 'engine' or 'gpu'; its message is ready to show.
  async function job(options) {
    if (running) throw fail('busy', 'marginQDA is already writing out a recording. Wait for it to finish, or choose Cancel first.');
    var signal = options.signal, deps = options.deps || {};
    if (signal && signal.aborted) throw fail('cancelled', CANCELLED);
    running = true;
    var models = deps.models || root.MarginModels, now = deps.now || function () { return Date.now(); };
    var worker = null, waiting = null, broken = null, stop;
    var cancelled = new Promise(function (resolve, reject) { stop = function () { end(); reject(fail('cancelled', CANCELLED)); }; });
    cancelled.catch(function () {});
    function end() { if (worker) { worker.terminate(); worker = null; } waiting = null; }
    function step(promise) { return Promise.race([cancelled, promise]); }   // every wait can be cancelled
    function check() { if (signal && signal.aborted) throw fail('cancelled', CANCELLED); }
    if (signal) signal.addEventListener('abort', stop);

    var samples, pieces, total, words = [], next = 0, spoken = 0, spent = 0, left = 0, kind = options.kind;
    function progress(phase) {
      if (!options.onProgress) return;
      var speed = spent > 0 ? spoken / spent : null;
      options.onProgress({ phase: phase, done: pieces && next ? pieces[next - 1][1] / RATE : 0, total: total || 0,
        secondsLeft: speed ? left / RATE / speed : null, speed: speed, kind: kind });
    }

    function hear(error) {
      var w = waiting;
      waiting = null;
      if (w) w.reject(error); else broken = error;
    }
    function ask(message, transfer) {
      return step(new Promise(function (resolve, reject) {
        if (broken) { reject(broken); return; }
        waiting = { resolve: resolve, reject: reject };
        worker.postMessage(message, transfer || []);
      }));
    }

    // Load the engine for this kind and write out the pieces not yet done.
    async function run() {
      var want = models.info(options.modelId, kind);
      broken = null;
      progress('load');
      var sources = await step((deps.sources || engineSources)());
      var files = await step(models.read(options.modelId, kind));
      check();
      try { worker = (deps.createWorker || createWorker)(); }
      catch (e) { throw fail('engine', 'The speech engine could not start in this browser. Try the newest Chrome or Edge.'); }
      worker.onmessage = function (ev) {
        if (ev.data.type === 'error') { hear(new Error(ev.data.message)); return; }
        var w = waiting;
        waiting = null;
        if (w) w.resolve(ev.data);
      };
      worker.onerror = function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); hear(new Error('worker failed')); };
      await ask({ type: 'load', lib: sources.lib, glue: sources.glue, wasm: sources.wasm, files: files,
        device: kind === 'gpu' ? 'webgpu' : 'wasm', dtype: want.dtype }, [sources.lib, sources.glue, sources.wasm]);
      progress('work');
      while (next < pieces.length) {
        var a = pieces[next][0], b = pieces[next][1];
        if (!pieces[next][2]) {
          var began = now(), audio = samples.slice(a, b);
          var reply = await ask({ type: 'run', audio: audio, language: options.language || 'en' }, [audio.buffer]);
          spent += Math.max(1, now() - began) / 1000;
          spoken += (b - a) / RATE;
          left -= b - a;
          var from = a / RATE, to = b / RATE;
          reply.words.forEach(function (w) {
            var t0 = typeof w.t0 === 'number' ? Math.min(to, from + w.t0) : null;
            var t1 = typeof w.t1 === 'number' ? Math.min(to, from + w.t1) : null;
            words.push({ text: w.text, t0: t0, t1: t1 });
          });
        }
        next++;
        progress('work');
      }
    }

    try {
      var have = await step(models.installed());
      function installed(k) { return have.some(function (m) { return m.id === options.modelId && m.kind === k; }); }
      if (!models.info(options.modelId, kind) || !installed(kind)) throw fail('model', 'That speech model is not on this computer. Download it first.');
      progress('prepare');
      samples = await step((deps.decode || decode)(options.blob));
      if (samples.length > MAX_SECONDS * RATE) throw fail('toolong', TOO_LONG);
      total = samples.length / RATE;
      pieces = S.chunks(samples, RATE).map(function (p) {
        var quiet = S.isQuiet(samples, p[0], p[1]);
        if (!quiet) left += p[1] - p[0];
        return [p[0], p[1], quiet];
      });
      if (total < 0.5 || !left) throw fail('nospeech', NO_SPEECH);

      try {
        await run();
      } catch (e) {
        check();
        if (kind !== 'gpu' || e.code === 'model' || e.code === 'engine') throw e;
        if (!installed('cpu')) throw fail('gpu', 'The graphics chip in this computer could not run the speech model. It can be done without the graphics chip, which is slower.');
        end();
        kind = 'cpu';
        spoken = spent = 0;
        await run();
      }

      var built = S.build(words);
      if (!built.text) throw fail('nospeech', NO_SPEECH);
      var speed = spoken / spent;
      saveSpeed(options.modelId, kind, speed, deps.storage);
      return { text: built.text, marks: built.marks, words: built.marks.length / 4, speed: speed, kind: kind };
    } catch (e) {
      check();
      if (e && typeof e.code === 'string') throw e;
      throw fail('engine', 'The speech engine stopped with a problem, so no transcript was made. Try again, or try a smaller speech model.');
    } finally {
      end();
      if (signal) signal.removeEventListener('abort', stop);
      running = false;
    }
  }

  var api = { decode: decode, job: job, savedSpeed: savedSpeed, unpack: unpack, LANGUAGES: LANGUAGES, MAX_SECONDS: MAX_SECONDS };
  if (isNode) module.exports = api; else root.MarginTranscribe = api;
})(typeof window !== 'undefined' ? window : globalThis);
