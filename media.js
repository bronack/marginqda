// SPDX-License-Identifier: AGPL-3.0-only
// Audio and video rules, time ranges, and conversion to and from project-file data.
(function (root) {
  'use strict';

  var AUDIO = { mp3: true, wav: true, m4a: true, aac: true, flac: true, oga: true };
  var VIDEO = { m4v: true, mov: true, ogv: true };
  var EITHER = { ogg: 'audio', webm: 'video', mp4: 'video' };
  var MIME = {
    mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac',
    ogg: 'audio/ogg', oga: 'audio/ogg', webm: 'video/webm', mp4: 'video/mp4', m4v: 'video/mp4',
    mov: 'video/quicktime', ogv: 'video/ogg'
  };

  // The only types kept or opened. Playlists (HLS, "audio/mpegurl") are not here: they point to files somewhere else.
  var ALLOWED = {
    audio: ['mpeg', 'mp3', 'wav', 'x-wav', 'wave', 'vnd.wave', 'mp4', 'm4a', 'x-m4a', 'aac', 'x-aac', 'flac', 'x-flac', 'ogg', 'webm'],
    video: ['mp4', 'x-m4v', 'webm', 'quicktime', 'ogg']
  };
  var MAX_DURATION = 100 * 3600;   // seconds; longer than any real recording

  function mimeAllowed(mime, mediaKind) {
    var t = String(mime || '').toLowerCase().split(';')[0].trim(), slash = t.indexOf('/');
    return (mediaKind === 'audio' || mediaKind === 'video') && t.slice(0, slash) === mediaKind && ALLOWED[mediaKind].indexOf(t.slice(slash + 1)) !== -1;
  }

  // start: the first characters of a file. A browser plays a playlist by its content, whatever its name says, and would
  // then ask for the files it lists.
  function isPlaylist(start) { return /^[\uFEFF\u00EF\u00BB\u00BF\s]{0,64}#EXTM3U/i.test(String(start).slice(0, 80)); }

  function extension(name) {
    var s = String(name == null ? '' : name), slash = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
    var dot = s.lastIndexOf('.');
    return dot > slash ? s.slice(dot + 1).toLowerCase() : '';
  }

  function kind(name, type) {
    var ext = extension(name), t = String(type || '').toLowerCase();
    if (AUDIO[ext]) return 'audio';
    if (VIDEO[ext]) return 'video';
    if (EITHER[ext]) {
      if (t.indexOf('audio/') === 0) return 'audio';
      if (t.indexOf('video/') === 0) return 'video';
      return EITHER[ext];
    }
    return null;
  }

  function isMedia(file) { return !!file && (file.kind === 'audio' || file.kind === 'video'); }

  function checkFile(name, size, type) {
    if (!kind(name, type)) {
      return '"' + name + '" is not a supported recording. Choose an MP3, WAV, M4A, AAC, FLAC, OGG, WebM, MP4, M4V, MOV or OGV file.';
    }
    if (size === 0) return '"' + name + '" is empty, so there is nothing to add. Check that you picked the right file.';
    if (!Number.isSafeInteger(size) || size < 0) return '"' + name + '" could not be read. Try adding it again.';
    return null;
  }

  function mimeFor(name, type, mediaKind) {
    var t = String(type || '').toLowerCase();
    if (mimeAllowed(t, mediaKind)) return t.split(';')[0].trim();
    var known = MIME[extension(name)] || (mediaKind === 'audio' ? 'audio/ogg' : 'video/webm');
    // OGG, WebM and MP4 files hold either kind. The type kept must match it, or the project could not be saved.
    return mediaKind + known.slice(known.indexOf('/'));
  }

  function roundTime(value) { return Math.round(value * 1000) / 1000; }

  function normalizeRange(start, end, duration) {
    if (typeof start !== 'number' || typeof end !== 'number' || typeof duration !== 'number' ||
        !isFinite(start) || !isFinite(end) || !isFinite(duration) || duration <= 0) return null;
    var s = roundTime(start), e = roundTime(end), d = roundTime(duration);
    // The screen shows the length in whole seconds, rounded up, so an end typed from it means the end of the recording.
    if (s < 0 || e <= s || s >= d || e > lastSecond(duration) + 0.001) return null;
    e = Math.min(e, d);
    return e > s ? { start: s, end: e } : null;
  }

  // A plain number is whole seconds. "1.30" and "1,30" are refused: the person may well mean 1:30.
  function parseTime(value) {
    var s = String(value == null ? '' : value).trim();
    if (!s || s.length > 40) return null;
    var parts = s.split(':');
    if (parts.length > 3) return null;
    if (parts.length === 1 && s.indexOf('.') !== -1) return null;
    var seconds = 0;
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (!p || !/^\d+(?:\.\d+)?$/.test(p)) return null;
      if (i < parts.length - 1 && p.indexOf('.') !== -1) return null;
      var n = Number(p);
      if (!isFinite(n) || (i > 0 && n >= 60)) return null;
      seconds = seconds * 60 + n;
    }
    return isFinite(seconds) ? roundTime(seconds) : null;
  }

  function formatTime(value) {
    var n = typeof value === 'number' && isFinite(value) && value >= 0 ? roundTime(value) : 0;
    var whole = Math.floor(n), fraction = Math.round((n - whole) * 1000);
    if (fraction === 1000) { whole++; fraction = 0; }
    var seconds = whole % 60, minutes = Math.floor(whole / 60) % 60, hours = Math.floor(whole / 3600);
    var out = hours ? hours + ':' + String(minutes).padStart(2, '0') : String(minutes);
    out += ':' + String(seconds).padStart(2, '0');
    if (fraction) out += '.' + String(fraction).padStart(3, '0').replace(/0+$/, '');
    return out;
  }

  // Whole seconds, for reading. A length is rounded up, so it can be typed as an end time.
  function lastSecond(duration) { return Math.ceil(roundTime(duration)); }
  function lengthLabel(duration) { return formatTime(lastSecond(duration)); }

  function rangeLabel(start, end) { return formatTime(start) + ' to ' + formatTime(end); }

  function durationLabel(start, end) {
    var n = Math.max(0.1, Math.round((end - start) * 10) / 10), out = [];
    var h = Math.floor(n / 3600), m = Math.floor(n / 60) % 60, s = Math.round((n % 60) * 10) / 10;
    if (h) out.push(h + (h === 1 ? ' hour' : ' hours'));
    if (m) out.push(m + (m === 1 ? ' minute' : ' minutes'));
    if (s || !out.length) out.push(s + (s === 1 ? ' second' : ' seconds'));
    return out.join(' ');
  }

  function readMetadata(blob, mediaKind) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob), player = document.createElement(mediaKind === 'video' ? 'video' : 'audio');
      var done = false, timer = setTimeout(function () { finish(new Error('Media metadata timed out')); }, 20000);
      function finish(error, duration) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        player.removeAttribute('src');
        player.load();
        URL.revokeObjectURL(url);
        if (error) { error.media = true; reject(error); }   // the recording is the problem, not the storage
        else if (duration > MAX_DURATION) { error = new Error('Unknown media duration'); error.media = true; reject(error); }
        else resolve(duration);
      }
      player.preload = 'metadata';
      player.onerror = function () { finish(new Error('Unsupported media')); };
      player.onloadedmetadata = function () {
        // WebM recordings made in a browser can initially report an unknown duration.
        if (player.duration === Infinity) {
          player.ontimeupdate = function () {
            player.ontimeupdate = null;
            var duration = player.duration;
            player.currentTime = 0;
            if (isFinite(duration) && duration > 0) finish(null, duration);
            else finish(new Error('Unknown media duration'));
          };
          player.currentTime = 1000000;
          return;
        }
        if (!isFinite(player.duration) || player.duration <= 0) { finish(new Error('Unknown media duration')); return; }
        finish(null, player.duration);
      };
      player.src = url;
      player.load();
    });
  }

  function bytesToBase64(bytes) {
    var parts = [];
    for (var i = 0; i < bytes.length; i += 32768) {
      parts.push(String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 32768, bytes.length))));
    }
    return root.btoa(parts.join(''));
  }

  async function blobToData(blob) { return bytesToBase64(new Uint8Array(await blob.arrayBuffer())); }

  function dataToBlob(data, mime) {
    var raw = root.atob(data), bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  // A short mark that says which recording this is, so that the same one can be known again later. It is made from up to 64 pieces
  // spread over the whole file, so a long recording is not read in full. Nothing can be heard or worked out from it.
  var PIECES = 64, PIECE = 65536;
  async function fingerprint(blob) {
    var a = 0xdeadbeef ^ blob.size, b = 0x41c6ce57 ^ blob.size, all = blob.size <= PIECES * PIECE, n = all ? Math.ceil(blob.size / PIECE) : PIECES;
    for (var i = 0; i < n; i++) {
      var at = all ? i * PIECE : Math.floor((blob.size - PIECE) * i / (n - 1)), bytes = new Uint8Array(await blob.slice(at, at + PIECE).arrayBuffer());
      for (var j = 0; j < bytes.length; j++) { a = Math.imul(a ^ bytes[j], 2654435761); b = Math.imul(b ^ bytes[j], 1597334677); a ^= a >>> 15; b ^= b >>> 13; }
    }
    return [a, b].map(function (x) { return (x >>> 0).toString(16).padStart(8, '0'); }).join('');
  }

  async function encodeProject(data) {
    var out = Object.assign({}, data);
    out.files = [];
    for (var i = 0; i < data.files.length; i++) {
      var f = data.files[i];
      if (!isMedia(f) || f.missing) { out.files.push(f); continue; }
      var copy = Object.assign({}, f);
      if (!copy.data) copy.data = await blobToData(copy.blob);
      delete copy.blob;
      out.files.push(copy);
    }
    return out;
  }

  async function decodeProject(data) {
    var out = Object.assign({}, data);
    out.files = [];
    for (var i = 0; i < data.files.length; i++) {
      var f = data.files[i];
      if (!isMedia(f) || f.missing) { out.files.push(f); continue; }
      var copy = Object.assign({}, f), blob = dataToBlob(copy.data, copy.mime);
      if (blob.size !== copy.bytes) throw new Error('Media byte count does not match');
      copy.blob = blob;
      delete copy.data;
      out.files.push(copy);
    }
    return out;
  }

  var api = {
    kind: kind, isMedia: isMedia, checkFile: checkFile, mimeFor: mimeFor, normalizeRange: normalizeRange,
    parseTime: parseTime, formatTime: formatTime, rangeLabel: rangeLabel, lengthLabel: lengthLabel, lastSecond: lastSecond, mimeAllowed: mimeAllowed, isPlaylist: isPlaylist, MAX_DURATION: MAX_DURATION, durationLabel: durationLabel,
    readMetadata: readMetadata, fingerprint: fingerprint, encodeProject: encodeProject, decodeProject: decodeProject
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MarginMedia = api;
})(typeof window !== 'undefined' ? window : globalThis);
