// SPDX-License-Identifier: AGPL-3.0-only
// Speech models, and the built-in AI model: what can be downloaded, the download itself, and where the files are kept.
// The page cannot reach the internet. A sandboxed frame (get-model.html) does the fetching and hands the bytes back.
// The files live in their own database, apart from research data, and count as installed only once every one of them
// has the expected size and SHA-256.
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var PIECE = 16 * 1024 * 1024;
  var SITE = 'https://huggingface.co/';
  var DB = 'margin-qda-models';

  // [name, bytes, sha256], at a fixed revision of each model.
  var FILES = {
    tiny: {
      repo: 'onnx-community/whisper-tiny_timestamped', rev: '517244293732ee2d58139af5814231b7e6830a0d',
      json: [
        ['config.json', 2243, '46aeea0a406afbeb563fc8e59ca10609203df4299af6a83f73752fef369efd2d'],
        ['generation_config.json', 3772, 'f5c67e5a4f7102f8cb4d058bc95da276bbc19eeec997267c3bb0f25ef68facd1'],
        ['preprocessor_config.json', 339, 'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d'],
        ['tokenizer.json', 2480466, '27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566'],
        ['tokenizer_config.json', 282683, '2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce']
      ],
      gpu: [
        ['onnx/encoder_model.onnx', 32894434, '8944ec04111e040305cdb07ac97f50363024255bf0bdc67ab93ecb76645f31ae'],
        ['onnx/decoder_model_merged_q4.onnx', 86804581, 'a3308674834b99123b32c33e3577b09b6547df8c3cea16b5f1d0c36ebbd02b1f']
      ],
      cpu: [
        ['onnx/encoder_model_quantized.onnx', 10097109, 'd4397fbfed1975bb5dd1bedb748808367331c85293f54cbc927774728daec2b2'],
        ['onnx/decoder_model_merged_quantized.onnx', 30730264, 'ced2053c1aa8ff7048927197416a5c169f50010e7b280e5d564b46a991fca011']
      ]
    },
    base: {
      repo: 'onnx-community/whisper-base_timestamped', rev: '608c49e61301901684bc36cac8f74b95ff6b5a8e',
      json: [
        ['config.json', 2243, 'f4d0608f7d918166da7edb3e188de5ef1bfe70d9802e785d271fd88111e9cf4b'],
        ['generation_config.json', 3832, '61070cf8de25b1e9256e8e102ded49d8d24a8369ed36ef84fdf21549e68125a0'],
        ['preprocessor_config.json', 339, 'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d'],
        ['tokenizer.json', 2480466, '27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566'],
        ['tokenizer_config.json', 282682, '2e036e4dbacfdeb7242c7d4ec4149f4a16e86026048f94d1637e3a8ee9c6a573']
      ],
      gpu: [
        ['onnx/encoder_model.onnx', 82451730, '7fcea817bb2be4d86729b521e5a7fcbec28fa743edfed67e882b33ff15852540'],
        ['onnx/decoder_model_merged_q4.onnx', 123738327, 'fc1902ce2e42c69b2346d8e2a98898c60c01da1e6a64ae90f41d22350ac7db13']
      ],
      cpu: [
        ['onnx/encoder_model_quantized.onnx', 23159167, '2714484ebe1bae7c1646e8eadb768bb9d415cf11763466d21f23039a29c62e6f'],
        ['onnx/decoder_model_merged_quantized.onnx', 53712708, 'cf9a8d5bcddc0917a0078135b484cedcaf44f28909cd91910abd29dced9171db']
      ]
    },
    small: {
      repo: 'onnx-community/whisper-small_timestamped', rev: '65caa70f294b46e1c33ff820aae6b16d048ab818',
      json: [
        ['config.json', 2227, '457854d452f17661e197d74aee12b8e74fb75ba30ebfaa7426d0d61ea1e08a18'],
        ['generation_config.json', 3893, 'f538b28220c6a6d6f1af1458d4141cacb4ef4963df3de98a19490440c412ddf0'],
        ['preprocessor_config.json', 339, 'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d'],
        ['tokenizer.json', 2480466, '27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566'],
        ['tokenizer_config.json', 282683, '2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce']
      ],
      gpu: [
        ['onnx/encoder_model.onnx', 352791798, 'c0908c1ef2326f5487d1f77e56c6925f910ae56c87fa269ed885682ac851e588'],
        ['onnx/decoder_model_merged_q4.onnx', 233421212, '333bf5560a548e89b03abab5c4d33a7057129b08782707cebcbdf25b63588915']
      ],
      cpu: [
        ['onnx/encoder_model_quantized.onnx', 92240498, '9f5635b596e6084045c7426ca6f6f99db8ce606ea895397c3b4a3c0aa3f9b070'],
        ['onnx/decoder_model_merged_quantized.onnx', 156795750, 'c831996a6d5a535cf17447b0d7ecc36da6b72696e6fb906852ba6136b9199abb']
      ]
    },
    turbo: {
      repo: 'onnx-community/whisper-large-v3-turbo_timestamped', rev: 'b3f77bf9a8c4d5ea3415827033d1ffea7955fd9a',
      json: [
        ['config.json', 1330, '32c02d1dfb9a93ff236cdcf0f741f8f3a4cedb437c407a361a022451ac009131'],
        ['generation_config.json', 3797, '8568ddf83476167b4607014956b87142763fa6923e71259a606734beb39bdfc8'],
        ['preprocessor_config.json', 340, '7ccc62c6f2765af1f3b46c00c9b5894426835a05021c8b9c01eecb6dfb542711'],
        ['tokenizer.json', 2480645, 'b3c8202bbf06d8ee4232c5984baa563784ac4737e2e7fdc42fa180200d3cfcdb'],
        ['tokenizer_config.json', 282843, '844b642c73a91359722f47b35705f7174686df33d252695d8572cf9ac03a6389']
      ],
      gpu: [
        ['onnx/encoder_model_fp16.onnx', 1274403767, '45ff31e8776048fe802d293375060f3b801763c33393066a7e997c77604b5d10'],
        ['onnx/decoder_model_merged_q4.onnx', 334207912, '6bf129462f6bc8722726291e3fdbd8bc07000f66336b4ef1387d5d8d636f4186']
      ],
      cpu: null
    },
    // Runs in WebLLM (T12). Built by MLC from Qwen/Qwen3.5-2B (Apache-2.0).
    helper: {
      repo: 'mlc-ai/Qwen3.5-2B-q4f16_1-MLC', rev: 'dd74e9c8a20c4546df85c844103bff87b6dcacad',
      json: [
        ['mlc-chat-config.json', 2358, '43577b6de9a4c62cf0fe9c5ee57bc52ebb2fc487c64a21bf78d62431186b4b01'],
        ['tensor-cache.json', 172344, 'b05572b784de47b9d0ad2b7ed3a829c99cd7120b67cac2ec22ffc9cbd1175ee8'],
        ['tokenizer.json', 12807982, '5f9e4d4901a92b997e463c1f46055088b6cca5ca61a6522d1b9f64c4bb81cb42']
      ],
      gpu: [
        ['params_shard_0.bin', 254279680, '6d49d1f6adb3bf08d0a2fa6d18c8d1202938a5004bd4738e6466e886f29ddd0e'],
        ['params_shard_1.bin', 31784960, '4868da5e2aec2300ac1701681762b6cc3ce24a4e92137bbdba2792ca35121246'],
        ['params_shard_2.bin', 28311552, '58aab7f433f1443ee0558c6d397e1ab3edbaa8566e313330e8ac953ea6f963ea'],
        ['params_shard_3.bin', 21233664, '8f1284556a6661a3cbd9a749fc7b4b8803807c6a74581b87b1c97474f8c51b89'],
        ['params_shard_4.bin', 21233664, 'a8e0d3a2fb61673e2f018f4b47e8250d29865308d8b9b9e214eef1b206415a6d'],
        ['params_shard_5.bin', 21233664, 'f6a014e0998759e63e941a77f8cb2592bf603339693a00330177bc77caae361f'],
        ['params_shard_6.bin', 21233664, 'a5c2c9450694db61fb017fded9d7b37eb0a944c68bb3698eb4584a00fee05086'],
        ['params_shard_7.bin', 28311552, '1f21438805cd752e4e20b78bb29ae80beb95314a0325e97ca85916488aa8125f'],
        ['params_shard_8.bin', 28311552, '7112c5c0c829a7f7412fbd71014836d396ca07f449f26cd14de3f2d0c3235375'],
        ['params_shard_9.bin', 28311552, 'dd3ec7f32f0d1c78d937e5a52493eeca4d5ca2eaf23f98701cffcc73be8bfdcf'],
        ['params_shard_10.bin', 28311552, '728a26009496ecbe1a669866dca82efb8e006ea1ec26a50871ceed18669f9b21'],
        ['params_shard_11.bin', 21233664, 'b00c6cc47d8ad4f2404ce0c74aa369736a164d5b39cefd94cfc5b07bd8b1722e'],
        ['params_shard_12.bin', 28311552, '600bcb7cf9b69e616ff1e4af5742e1d4562bfbebbb9923db6a5eaabffd3f0a6e'],
        ['params_shard_13.bin', 21233664, 'dc4b69d9cac6ec17a44688ceb4879a0ccc130e9c679710fd49a55c6b648950f4'],
        ['params_shard_14.bin', 28311552, 'f91237128c5eb9c3a412c299f500ce3c921f3c65242898f4416ced1dc582a049'],
        ['params_shard_15.bin', 21233664, '4bf68d5cdbe2c1b8d90b52990dbe20ba49e1dda1cf58f5385e6d92af789685b9'],
        ['params_shard_16.bin', 28311552, '32470b2c2a2ae7610da7644881b22aa90a46cc339e98d146815c79cd4e94010e'],
        ['params_shard_17.bin', 21233664, 'b538e7ba5db4e0bc73a05ba713c866bb048bc7e2f9d0c83bf105af656dd348c4'],
        ['params_shard_18.bin', 28311552, 'fea968b71ae57591a46de4e3a785ae1082b5c865c567855f180ad2516264360b'],
        ['params_shard_19.bin', 28311552, '6eefa978c6995ee167dfb600e90a5a392d22845c205d1a70d072283da6a9980d'],
        ['params_shard_20.bin', 28311552, '60a66630595add3cc69681b0343d60df655055c2d2fbcdbe4d7062e1cf55e63a'],
        ['params_shard_21.bin', 28311552, '2baf1449f8c621b2b8bd18162d9dafe8bd232987d99b044a423db78d9455bd84'],
        ['params_shard_22.bin', 28311552, 'f3392be081c6948472d6a91b754fc03c709f0719c21ee7efdabd2e1cefc462fe'],
        ['params_shard_23.bin', 28311552, 'c8832b7e68ebd11531124ee5db7541ed77b5e86c3ee15e10ccc6b5c9de1e8e3d'],
        ['params_shard_24.bin', 21233664, 'a36831cc33672fbe26a552ed0503893daec1fa6b8888a3e0b44ca7315a407189'],
        ['params_shard_25.bin', 28311552, 'd5001542b6a1bdd49f58a98d7354c03ceebdf8f9f3e7cbabbd8223951669104e'],
        ['params_shard_26.bin', 33030144, '98960e96099edb4e7d4efbef5331c92ab353f76d012dc1f4335866b8c0ab67af'],
        ['params_shard_27.bin', 33030144, '6d2d3153c07a921cf86f747a7ec5f6b72664a396cd9ae6585658a9d1918d9b5f'],
        ['params_shard_28.bin', 33030144, 'bd46612d0ac8827c11382a1a413d50d154d182a916e21b3727bd9841776c28a0'],
        ['params_shard_29.bin', 33030144, 'e85886054986031ca200efbf7a19d7cd8bae968a0ab244441e5f4aa0228cf93a'],
        ['params_shard_30.bin', 25353856, '6e810ed242b2d2bc580e7d1c3045cd937a71fcf79d2a0e86fa9b3a120ae4b4c6']
      ],
      cpu: null
    }
  };

  // Seconds of audio written out per second of work, measured on an Apple M2 (329 s clip, other work running).
  var REFERENCE = { gpu: { tiny: 12.6, base: 9.5, small: 5.2, turbo: 5.4 }, cpu: { tiny: 10.4, base: 5.3, small: 1.7 } };
  var UNKNOWN = 0.5;          // an unmeasured computer is assumed to be half as fast as the reference one

  // guess: the speed to show before this computer has been measured.
  var ABOUT = [
    ['tiny', 'Tiny', 'The smallest and fastest. It makes the most mistakes.'],
    ['base', 'Base', 'Fairly quick, with fewer mistakes than Tiny.'],
    ['small', 'Small', 'Slower and larger, with noticeably fewer mistakes.'],
    ['turbo', 'Turbo', 'The most accurate and the largest. It needs a good graphics chip.']
  ];
  function guess(id) {
    var out = { gpu: REFERENCE.gpu[id] * UNKNOWN };
    if (REFERENCE.cpu[id]) out.cpu = REFERENCE.cpu[id] * UNKNOWN;   // Turbo needs a graphics chip
    return out;
  }

  function kindInfo(f, kind) {
    if (!f[kind]) return null;
    var files = f.json.concat(f[kind]).map(function (x) { return { name: x[0], bytes: x[1], sha256: x[2] }; });
    return { files: files, total: files.reduce(function (n, x) { return n + x.bytes; }, 0),
      dtype: kind === 'cpu' ? { encoder_model: 'q8', decoder_model_merged: 'q8' } :
        { encoder_model: f[kind][0][0].indexOf('_fp16') === -1 ? 'fp32' : 'fp16', decoder_model_merged: 'q4' } };
  }

  var LIST = ABOUT.map(function (a) {
    var f = FILES[a[0]];
    var m = { id: a[0], name: a[1], description: a[2], guess: guess(a[0]), repo: f.repo, rev: f.rev,
      gpu: kindInfo(f, 'gpu'), cpu: kindInfo(f, 'cpu'), needsF16: a[0] === 'turbo' };
    return m;
  });
  // The built-in AI model is kept and downloaded the same way, but it is not a speech model, so it is not in LIST.
  var HELPER = { id: 'helper', name: 'Built-in AI', ai: true, repo: FILES.helper.repo, rev: FILES.helper.rev,
    gpu: kindInfo(FILES.helper, 'gpu'), cpu: null, needsF16: true };
  function noun(m) { return m && m.ai ? 'AI model' : 'speech model'; }
  // Why a model cannot be chosen, in the words shown beside it.
  var NEEDS_CHIP = 'It needs a graphics chip.';
  var NEEDS_F16 = 'It needs a newer kind of graphics chip than this computer offers.';

  // ---------- SHA-256, fed a piece at a time (crypto.subtle needs the whole file at once) ----------

  var K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);

  function sha256() {
    var h = new Int32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    var w = new Int32Array(64), block = new Uint8Array(64), used = 0, length = 0;
    function compress(d, at) {
      var i;
      for (i = 0; i < 16; i++, at += 4) w[i] = (d[at] << 24) | (d[at + 1] << 16) | (d[at + 2] << 8) | d[at + 3];
      for (i = 16; i < 64; i++) {
        var x = w[i - 15], y = w[i - 2];
        w[i] = (w[i - 16] + (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) +
          w[i - 7] + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10))) | 0;
      }
      var a = h[0], b = h[1], c = h[2], e = h[4], dd = h[3], f = h[5], g = h[6], hh = h[7];
      for (i = 0; i < 64; i++) {
        var t1 = (hh + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        var t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        hh = g; g = f; f = e; e = (dd + t1) | 0; dd = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + dd) | 0;
      h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
    }
    function update(data) {
      var i = 0, n = data.length;
      length += n;
      if (used) {
        while (used < 64 && i < n) block[used++] = data[i++];
        if (used < 64) return;
        compress(block, 0);
        used = 0;
      }
      for (; i + 64 <= n; i += 64) compress(data, i);
      while (i < n) block[used++] = data[i++];
    }
    function hex() {
      var bits = length * 8, pad = new Uint8Array((used < 56 ? 64 : 128) - used);
      pad[0] = 0x80;
      var view = new DataView(pad.buffer);
      view.setUint32(pad.length - 8, Math.floor(bits / 0x100000000));
      view.setUint32(pad.length - 4, bits >>> 0);
      update(pad);
      return Array.from(h).map(function (v) { return ('0000000' + (v >>> 0).toString(16)).slice(-8); }).join('');
    }
    return { update: update, hex: hex };
  }

  // ---------- storage backends ----------

  // backend: records(), record(key), putRecord(record, pieceCount) -> false if pieces are missing,
  //          putPiece(id, kind, name, n, blob), pieces(id, kind, name), drop(id, kind) (record and pieces),
  //          dropPartial() (pieces with no record), destroy(onBlocked)
  function memoryBackend() {
    var records = new Map(), pieces = new Map();
    function keysOf(prefix) { return Array.from(pieces.keys()).filter(function (k) { return k.indexOf(prefix) === 0; }); }
    return {
      records: async function () { return Array.from(records.values()); },
      record: async function (key) { return records.get(key) || null; },
      putRecord: async function (r, count) {
        if (keysOf(r.key + '|').length !== count) return false;
        records.set(r.key, r);
        return true;
      },
      putPiece: async function (id, kind, name, n, blob) { pieces.set(id + ':' + kind + '|' + name + '|' + n, blob); },
      pieces: async function (id, kind, name) {
        var out = [], p;
        for (var n = 0; (p = pieces.get(id + ':' + kind + '|' + name + '|' + n)); n++) out.push(p);
        return out;
      },
      drop: async function (id, kind) {
        records.delete(id + ':' + kind);
        keysOf(id + ':' + kind + '|').forEach(function (k) { pieces.delete(k); });
      },
      dropPartial: async function () {
        Array.from(pieces.keys()).forEach(function (k) { if (!records.has(k.split('|')[0])) pieces.delete(k); });
      },
      destroy: async function () { records.clear(); pieces.clear(); },
      size: function () { return pieces.size; }
    };
  }

  // IndexedDB "margin-qda-models" v1. Piece keys are [id, kind, file, number]. Only storing something creates the
  // database, so a late read or tidy-up never brings it back after "Remove all marginQDA data".
  // onWiped: another tab is deleting it.
  function idbBackend(hooks) {
    var held = null;
    // Resolves to the database, or to null when it is not there and create is false.
    function open(create) {
      if (held) return Promise.resolve(held);
      return new Promise(function (resolve, reject) {
        var req = root.indexedDB.open(DB, 1), absent = false;
        req.onupgradeneeded = function () {
          if (!create) { absent = true; req.transaction.abort(); return; }   // aborting the first version leaves nothing
          req.result.createObjectStore('models', { keyPath: 'key' });
          req.result.createObjectStore('pieces');
        };
        req.onsuccess = function () {
          var db = req.result;
          db.onversionchange = function (ev) {
            db.close();
            if (held === db) held = null;
            if (ev.newVersion === null && hooks.onWiped) hooks.onWiped();
          };
          if (held) db.close(); else held = db;
          resolve(held);
        };
        req.onerror = function (ev) {
          if (absent) { ev.preventDefault(); resolve(null); } else reject(req.error);
        };
      });
    }
    function within(db, names, mode, fn) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(names, mode), out = fn(tx);
        tx.oncomplete = function () { resolve(out && out.result); };
        tx.onerror = tx.onabort = function () { reject(tx.error); };
      });
    }
    function run(names, mode, fn) { return open(true).then(function (db) { return within(db, names, mode, fn); }); }
    // As run, but does nothing and gives `empty` when there is no database.
    function ifThere(names, mode, empty, fn) { return open(false).then(function (db) { return db ? within(db, names, mode, fn) : empty; }); }
    function read(names, empty, fn) { return ifThere(names, 'readonly', empty, fn); }
    function range(id, kind, name) {
      var head = name === undefined ? [id, kind] : [id, kind, name];
      return root.IDBKeyRange.bound(head, head.concat([[]]));
    }
    return {
      // Made before the first byte is fetched, so this tab hears it if another one removes everything meanwhile.
      touch: function () { return open(true).then(function () {}); },
      records: function () { return read('models', [], function (tx) { return tx.objectStore('models').getAll(); }); },
      record: function (key) {
        return read('models', null, function (tx) { return tx.objectStore('models').get(key); }).then(function (r) { return r || null; });
      },
      putRecord: function (r, count) {
        return run(['models', 'pieces'], 'readwrite', function (tx) {
          var out = { result: false }, c = tx.objectStore('pieces').count(range(r.id, r.kind));
          c.onsuccess = function () { if (c.result === count) { tx.objectStore('models').put(r); out.result = true; } };
          return out;
        });
      },
      putPiece: function (id, kind, name, n, blob) {
        return run('pieces', 'readwrite', function (tx) { tx.objectStore('pieces').put(blob, [id, kind, name, n]); });
      },
      pieces: function (id, kind, name) {
        return read('pieces', [], function (tx) { return tx.objectStore('pieces').getAll(range(id, kind, name)); });
      },
      drop: function (id, kind) {
        return ifThere(['models', 'pieces'], 'readwrite', undefined, function (tx) {
          tx.objectStore('models').delete(id + ':' + kind);
          tx.objectStore('pieces').delete(range(id, kind));
        });
      },
      dropPartial: function () {
        return ifThere(['models', 'pieces'], 'readwrite', undefined, function (tx) {
          var keys = tx.objectStore('models').getAllKeys();
          keys.onsuccess = function () {
            var have = new Set(keys.result), pieces = tx.objectStore('pieces'), cur = pieces.openKeyCursor();
            cur.onsuccess = function () {
              var c = cur.result;
              if (!c) return;
              if (!have.has(c.key[0] + ':' + c.key[1])) pieces.delete(c.key);
              c.continue();
            };
          };
        });
      },
      destroy: function (onBlocked) {
        if (held) { held.close(); held = null; }
        return new Promise(function (resolve, reject) {
          var req = root.indexedDB.deleteDatabase(DB);
          req.onblocked = function () { if (onBlocked) onBlocked(); };
          req.onsuccess = function () { resolve(); };
          req.onerror = function () { reject(req.error); };
        });
      }
    };
  }

  // ---------- the frame that fetches ----------

  function fail(code, message) { var e = new Error(message); e.code = code; return e; }
  var CANCELLED = 'Stopped. Nothing was added.';
  var NETWORK = 'The download did not finish. Check your internet connection and try again.';

  // Fetches one address through a new sandboxed frame. onChunk(Uint8Array) may return a promise; the frame stops
  // after 4 pieces that have not been taken in, so memory stays flat.
  function frameFetch(url, onChunk, signal) {
    return new Promise(function (resolve, reject) {
      var frame = document.createElement('iframe'), queue = Promise.resolve(), done = false, timer = null;
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.hidden = true;
      frame.src = 'get-model.html';
      function finish(error) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        root.removeEventListener('message', hear);
        if (signal) signal.removeEventListener('abort', stop);
        frame.remove();
        if (error) reject(error); else resolve();
      }
      function stop() { finish(fail('cancelled', CANCELLED)); }
      function watch() { clearTimeout(timer); timer = setTimeout(function () { finish(fail('network', NETWORK)); }, 60000); }
      function hear(ev) {
        if (ev.source !== frame.contentWindow || !ev.data) return;
        var m = ev.data;
        watch();
        if (m.type === 'ready') frame.contentWindow.postMessage({ type: 'get', url: url }, '*');
        else if (m.type === 'chunk') {
          queue = queue.then(function () {
            if (done) return;
            return Promise.resolve(onChunk(new Uint8Array(m.data))).then(function () {
              if (!done) frame.contentWindow.postMessage({ type: 'ack' }, '*');
            });
          }).catch(finish);
        } else if (m.type === 'done') queue.then(function () { finish(); });
        else if (m.type === 'error') finish(fail('network', NETWORK));
      }
      if (signal && signal.aborted) return stop();
      if (signal) signal.addEventListener('abort', stop);
      root.addEventListener('message', hear);
      watch();
      document.body.appendChild(frame);
    });
  }

  // ---------- the store of models ----------

  function mb(bytes) { return Math.max(1, Math.round(bytes / 1e6)).toLocaleString('en-US') + ' MB'; }

  // opts (all for tests): list, fetch(url, onChunk, signal), pieceBytes, freeBytes().
  function createModels(backend, opts) {
    opts = opts || {};
    var list = opts.list || LIST, all = opts.list ? list : list.concat(HELPER), fetchFile = opts.fetch || frameFetch, pieceBytes = opts.pieceBytes || PIECE;
    var downloads = new Set(), busy = false, cleaning = null;
    var LOCK = 'margin-qda-model-download';

    function get(id) { return all.find(function (m) { return m.id === id; }) || null; }
    function info(id, kind) { var m = get(id); return m && (kind === 'gpu' || kind === 'cpu') ? m[kind] : null; }
    // Stop every download: its database is going away.
    function wiped() { downloads.forEach(function (d) { d.wiped = true; d.control.abort(); }); }
    function current(r) { var m = r && get(r.id); return !!m && !!m[r.kind] && r.rev === m.rev; }

    async function installed() {
      var records = await backend.records();
      return records.filter(current).map(function (r) { return { id: r.id, kind: r.kind, bytes: r.bytes, added: r.added }; });
    }

    async function read(id, kind) {
      var r = await backend.record(id + ':' + kind);
      if (!current(r)) throw fail('model', 'That ' + noun(get(id)) + ' is not on this computer. Download it first.');
      var out = {}, files = info(id, kind).files;
      for (var i = 0; i < files.length; i++) {
        var f = files[i], blob = new Blob(await backend.pieces(id, kind, f.name));
        if (blob.size !== f.bytes) throw fail('model', 'Part of that ' + noun(get(id)) + ' is missing. Delete it and download it again.');
        out[f.name] = blob;
      }
      return out;
    }

    function remove(id, kind) { return backend.drop(id, kind); }
    // Waits for stopped downloads to finish tidying up, so that nothing is written after the database is gone.
    function removeAll(o) {
      wiped();
      var ending = Array.from(downloads, function (d) { return d.done; });
      return Promise.all(ending).then(function () { return backend.destroy(o && o.onBlocked); });
    }
    // Pieces left by a download that never finished (a closed tab). Only when no tab is downloading; if the browser
    // cannot say (no locks), they stay until the next download.
    function clean() {
      var locks = root.navigator && root.navigator.locks;
      if (!locks || busy) return Promise.resolve();
      if (!cleaning) {
        cleaning = locks.request(LOCK, { ifAvailable: true }, function (lock) { return lock ? backend.dropPartial() : null; })
          .catch(function () {}).then(function () { cleaning = null; });
      }
      return cleaning;
    }
    async function usage() {
      var models = await installed();
      return { bytes: models.reduce(function (n, m) { return n + m.bytes; }, 0), models: models };
    }

    async function freeBytes() {
      if (opts.freeBytes) return opts.freeBytes();
      try {
        var e = await root.navigator.storage.estimate();
        return Math.max(0, e.quota - e.usage);
      } catch (x) { return null; }
    }

    async function fetchModel(model, kind, o, job) {
      var id = model.id, want = model[kind], have = 0, count = 0;
      var signal = job.control.signal;
      function alive() {
        if (job.wiped) throw fail('wiped', 'marginQDA data was removed, so the download stopped.');
        if (signal.aborted) throw fail('cancelled', CANCELLED);
      }
      // A stopped download ends at once, even if the fetch is slow to notice.
      var stopped = new Promise(function (resolve, reject) { signal.addEventListener('abort', function () { reject(new Error('stopped')); }); });
      stopped.catch(function () {});
      try {
        if (current(await backend.record(id + ':' + kind))) return { id: id, kind: kind, bytes: want.total };
        alive();
        if (backend.touch) await backend.touch();
        await backend.dropPartial();   // what a closed tab left behind
        await backend.drop(id, kind);  // an older revision
        var free = await freeBytes();
        if (free !== null && free < want.total * 1.05) {
          throw fail('storage', 'There is not enough free space in this browser. This model needs ' + mb(want.total) + '.');
        }
        for (var i = 0; i < want.files.length; i++) {
          var f = want.files[i], hash = sha256(), got = 0, held = [], heldBytes = 0, n = 0;
          var flush = async function () {
            alive();
            await backend.putPiece(id, kind, f.name, n++, new Blob(held));
            count++;
            held = [];
            heldBytes = 0;
          };
          alive();
          await Promise.race([stopped, fetchFile(SITE + model.repo + '/resolve/' + model.rev + '/' + f.name, async function (chunk) {
            for (var at = 0; at < chunk.length;) {
              alive();
              var part = chunk.subarray(at, at + Math.min(1 << 20, pieceBytes - heldBytes));
              at += part.length;
              got += part.length;
              if (got > f.bytes) throw fail('mismatch', 'The downloaded file was not the expected one, so it was thrown away. Try again later.');
              hash.update(part);
              held.push(part.slice());
              heldBytes += part.length;
              have += part.length;
              if (heldBytes >= pieceBytes) await flush();
              else if (at < chunk.length) await new Promise(function (r) { setTimeout(r, 0); });   // let the page breathe
            }
            if (o.onProgress) o.onProgress({ loaded: have, total: want.total });
          }, signal)]);
          alive();
          if (heldBytes) await flush();
          if (got !== f.bytes) throw fail('network', NETWORK);
          if (hash.hex() !== f.sha256) throw fail('mismatch', 'The downloaded file was not the expected one, so it was thrown away. Try again later.');
        }
        alive();
        var ok = await backend.putRecord({ key: id + ':' + kind, id: id, kind: kind, rev: model.rev, bytes: want.total,
          added: new Date().toISOString() }, count);
        if (!ok) throw fail('wiped', 'The ' + noun(model) + ' was removed while it was downloading.');
        return { id: id, kind: kind, bytes: want.total };
      } catch (e) {
        // Deleting after a wipe would make the database again.
        if (!job.wiped) { try { await backend.drop(id, kind); } catch (x) { /* cleaned at the next download */ } }
        if (job.wiped) throw fail('wiped', 'marginQDA data was removed, so the download stopped.');
        if (signal.aborted) throw fail('cancelled', CANCELLED);
        if (e && e.name === 'QuotaExceededError') throw fail('storage', 'There is not enough free space in this browser. This model needs ' + mb(want.total) + '.');
        if (e && e.code && typeof e.code === 'string') throw e;
        throw fail('storage', 'The ' + noun(model) + ' could not be kept in this browser. Nothing was added.');
      }
    }

    // Resolves to { id, kind, bytes }. Rejects with an Error whose code is 'cancelled', 'network', 'mismatch',
    // 'storage', 'busy', 'wiped' or 'unavailable'; its message is ready to show.
    async function download(id, kind, o) {
      o = o || {};
      var model = get(id);
      if (!model || !info(id, kind)) throw fail('unavailable', kind === 'cpu' ? NEEDS_CHIP : 'That speech model is not available.');
      var BUSY = 'Another model is already downloading. Wait for it to finish, then try again.';
      if (busy) throw fail('busy', BUSY);
      if (o.signal && o.signal.aborted) throw fail('cancelled', CANCELLED);
      busy = true;
      var job = { control: new AbortController(), wiped: false }, ended;
      job.done = new Promise(function (resolve) { ended = resolve; });
      var stop = function () { job.control.abort(); };
      if (o.signal) o.signal.addEventListener('abort', stop);
      downloads.add(job);
      try {
        if (cleaning) await cleaning;
        // One download across all tabs, so cleaning up half-done ones never touches one that is still running.
        var locks = root.navigator && root.navigator.locks;
        if (!locks) return await fetchModel(model, kind, o, job);
        return await locks.request(LOCK, { ifAvailable: true }, function (lock) {
          if (!lock) throw fail('busy', BUSY);
          return fetchModel(model, kind, o, job);
        });
      } finally {
        busy = false;
        downloads.delete(job);
        ended();
        if (o.signal) o.signal.removeEventListener('abort', stop);
      }
    }

    // What this computer can do. Never throws; unknown values are null or false.
    async function probe() {
      var out = { gpu: false, fp16: false, maxBuffer: null, memoryGB: null, freeBytes: null, features: [], limits: {} };
      try {
        var adapter = root.navigator.gpu && await root.navigator.gpu.requestAdapter();
        if (adapter && !(adapter.info && adapter.info.isFallbackAdapter)) {
          out.gpu = true;
          out.features = Array.from(adapter.features);
          out.fp16 = adapter.features.has('shader-f16');
          out.maxBuffer = adapter.limits.maxBufferSize;
          out.limits = { maxBufferSize: adapter.limits.maxBufferSize, maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize };
        }
      } catch (e) { /* no usable graphics chip */ }
      try { out.memoryGB = root.navigator.deviceMemory || null; } catch (e) { /* unknown */ }
      out.freeBytes = await freeBytes();
      return out;
    }

    // null if the model can run with this probe() result, else the reason to show beside it.
    function unavailable(id, env) {
      var m = get(id);
      if (!m) return 'That speech model is not available.';
      if (env.gpu) return m.needsF16 && !env.fp16 ? NEEDS_F16 : null;
      return m.cpu ? null : NEEDS_CHIP;
    }

    return { LIST: list, HELPER: HELPER, get: get, info: info, installed: installed, read: read, remove: remove, removeAll: removeAll, clean: clean,
      usage: usage, download: download, probe: probe, unavailable: unavailable, wiped: wiped };
  }

  // A browser that blocks site storage can throw on the mere mention of indexedDB.
  function hasIdb() { try { return !!root.indexedDB; } catch (e) { return false; } }

  var hooks = {};
  var api = createModels(isNode || !hasIdb() ? memoryBackend() : idbBackend(hooks));
  hooks.onWiped = api.wiped;
  api.createModels = createModels;
  api.memoryBackend = memoryBackend;
  api.sha256 = sha256;
  if (isNode) module.exports = api; else root.MarginModels = api;
})(typeof window !== 'undefined' ? window : globalThis);
