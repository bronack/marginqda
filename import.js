// SPDX-License-Identifier: AGPL-3.0-only
// Local Word and PDF text extraction. The browser libraries are loaded only when needed.
(function (root) {
  'use strict';

  var T = root.MarginTranscript || (typeof require !== 'undefined' ? require('./transcript.js') : null);
  var scriptPromises = {};
  var mammothPromise = null;
  var pdfModulePromise = null;

  function q(name) { return '"' + name + '"'; }

  function loadScript(src) {
    if (!scriptPromises[src]) {
      scriptPromises[src] = new Promise(function (resolve, reject) {
        var script = document.createElement('script');
        script.src = src;
        script.async = true;
        script.onload = function () { resolve(); };
        script.onerror = function () {
          script.remove();
          delete scriptPromises[src];
          var error = new Error('Could not load local document reader');
          error.readerFailed = true;
          reject(error);
        };
        document.head.appendChild(script);
      });
    }
    return scriptPromises[src];
  }

  function loadMammoth() {
    if (root.mammoth) return Promise.resolve(root.mammoth);
    if (!mammothPromise) {
      mammothPromise = loadScript('vendor/mammoth.browser.min.js').then(function () {
        if (!root.mammoth) { var e = new Error('Word reader did not start'); e.readerFailed = true; throw e; }
        return root.mammoth;
      }).catch(function (error) {
        mammothPromise = null;
        throw error;
      });
    }
    return mammothPromise;
  }

  function loadPdfModule() {
    if (!pdfModulePromise) {
      pdfModulePromise = Promise.all([
        loadScript('vendor/pdfjs-main.js'),
        loadScript('vendor/pdfjs-worker.js')
      ]).then(function () {
        if (!root.MarginPdfSources || !root.MarginPdfSources.main || !root.MarginPdfSources.worker) {
          var e = new Error('PDF reader did not start'); e.readerFailed = true; throw e;
        }
        // Chrome will not import a local .mjs file from file://. A Blob module made from
        // the vendored source works in both file:// and http:// without any network request.
        var url = URL.createObjectURL(new Blob([root.MarginPdfSources.main], { type: 'text/javascript' }));
        return import(url).then(function (module) {
          URL.revokeObjectURL(url);
          return module;
        }, function (error) {
          URL.revokeObjectURL(url);
          throw error;
        });
      }).catch(function (error) {
        pdfModulePromise = null;
        throw error;
      });
    }
    return pdfModulePromise;
  }

  function isBlock(tag) {
    return /^(address|article|aside|blockquote|dd|div|dl|dt|figcaption|figure|footer|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|tbody|thead|tfoot|tr|ul)$/.test(tag);
  }

  function ignored(tag) {
    return /^(script|style|template|iframe|object|canvas|svg|img|input)$/.test(tag);
  }

  // Walks either a browser DOM or simple test nodes. No document HTML is attached to the page.
  function htmlNodesToText(nodes) {
    var out = [];
    function visit(node) {
      if (!node) return;
      if (node.nodeType === 3) { out.push(node.nodeValue || ''); return; }
      if (node.nodeType !== 1) return;
      var tag = String(node.tagName || '').toLowerCase();
      if (ignored(tag)) return;
      if (tag === 'br') { out.push('\n'); return; }
      var block = isBlock(tag);
      if (block) out.push('\n\n');
      var children = node.childNodes || [];
      for (var i = 0; i < children.length; i++) visit(children[i]);
      if (tag === 'td' || tag === 'th') out.push('\t');
      if (block) out.push('\n\n');
    }
    for (var i = 0; i < nodes.length; i++) visit(nodes[i]);
    return out.join('');
  }

  function htmlToText(html) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    return htmlNodesToText(doc.body.childNodes);
  }

  function number(value) { return typeof value === 'number' && isFinite(value) ? value : null; }

  function positioned(item) {
    var transform = item.transform || [];
    return {
      str: typeof item.str === 'string' ? item.str : '',
      x: number(transform[4]),
      y: number(transform[5]),
      width: number(item.width),
      height: number(item.height),
      rtl: item.dir === 'rtl',
      eol: item.hasEOL === true
    };
  }

  function differentBaseline(a, b) {
    if (a.y === null || b.y === null) return false;
    var height = Math.min(a.height || 12, b.height || 12);
    return Math.abs(a.y - b.y) > Math.max(1, height * 0.45);
  }

  function joinParts(parts, height) {
    var ordered = parts.slice();
    if (!ordered.some(function (p) { return p.rtl; }) && ordered.every(function (p) { return p.x !== null; })) {
      ordered.sort(function (a, b) { return a.x - b.x; });
    }
    var text = '';
    for (var i = 0; i < ordered.length; i++) {
      var part = ordered[i], previous = ordered[i - 1];
      if (previous && previous.width !== null && part.x !== null && previous.x !== null &&
          !/\s$/.test(previous.str) && !/^\s/.test(part.str)) {
        var gap = part.x - (previous.x + previous.width);
        if (gap > Math.max(1, height * 0.12)) text += ' ';
      }
      text += part.str;
    }
    return text;
  }

  // PDF text arrives as positioned pieces, not paragraphs. Keep the content stream's
  // column order, use positions to join pieces on a line, and use larger vertical gaps
  // to mark paragraph breaks.
  function pdfPageToText(items) {
    var lines = [], line = null;
    function finishLine() {
      if (!line) return;
      line.text = joinParts(line.parts, line.height);
      lines.push(line);
      line = null;
    }
    for (var i = 0; i < items.length; i++) {
      var item = positioned(items[i] || {});
      if (!item.str) {
        if (item.eol) finishLine();
        continue;
      }
      if (line && differentBaseline(line.parts[line.parts.length - 1], item)) finishLine();
      if (!line) line = { parts: [], y: item.y, height: item.height || 12 };
      line.parts.push(item);
      line.height = Math.max(line.height, item.height || 12);
      if (item.eol) finishLine();
    }
    finishLine();

    return linesToParagraphs(lines);
  }

  // Short line prefixes only, so these tests stay linear on any transcript.
  function startsSpeaker(text) {
    var head = text.slice(0, 40);
    return /^[A-Z\u00C0-\u024F][^\s:]{0,20}(?: [^\s:]{1,20}){0,3}:(\s|$)/.test(head) ||
      /^([\[(]\d{1,2}:\d{2}(:\d{2})?[\])]|\d{1,2}:\d{2}:\d{2})(\s|$)/.test(head);
  }

  function startsBullet(text) {
    var head = text.slice(0, 8);
    return /^[\u2022\u25CF\u25AA\u25E6\u2023\u2043\u2013\u2014*-]\s/.test(head) ||
      /^(\d{1,3}|[a-zA-Z])[.)]\s/.test(head);
  }

  function median(values) {
    var sorted = values.slice().sort(function (a, b) { return a - b; });
    return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null;
  }

  // PDF stores each printed line separately. Join the lines of one paragraph with spaces,
  // and start a new paragraph only on a real sign of one: a gap larger than the page's usual
  // line spacing, a speaker label or timestamp, a bullet, or a change in font size.
  function linesToParagraphs(lines) {
    var gaps = [];
    for (var g = 1; g < lines.length; g++) {
      var a = lines[g - 1], b = lines[g];
      if (a.y === null || b.y === null) continue;
      var d = a.y - b.y, h = Math.max(a.height, b.height);
      if (d > 0 && d <= h * 2.5) gaps.push(d);
    }
    var spacing = median(gaps);
    // Build a list of pieces, not one growing string, so checks on the last line stay cheap.
    var out = [], last = '', previous = null;
    for (var j = 0; j < lines.length; j++) {
      var current = lines[j], text = current.text.replace(/^\s+/, '').replace(/\s+$/, '');
      if (!text) continue;
      if (previous) {
        var paragraph = startsSpeaker(text) || startsBullet(text);
        var big = Math.max(previous.height, current.height), small = Math.min(previous.height, current.height);
        if (small > 0 && big / small > 1.2) paragraph = true;
        if (previous.y !== null && current.y !== null) {
          var gap = previous.y - current.y;
          var normal = spacing || big * 1.2;
          if (gap < -big || gap > normal * 1.4) paragraph = true;
        }
        var end = last.slice(-2);
        if (paragraph) out.push('\n\n');
        else if (end.slice(-1) === '\u00AD') out[out.length - 1] = last = last.slice(0, -1);
        else if (/^[A-Za-z\u00C0-\u024F]-$/.test(end) && /^[a-z\u00DF-\u024F]/.test(text)) { /* hyphen at line end: keep it, no space */ }
        else out.push(' ');
      }
      out.push(text);
      last = text;
      previous = current;
    }
    return out.join('');
  }

  async function readDocx(bytes) {
    var mammoth = await loadMammoth();
    var result = await mammoth.convertToHtml({ arrayBuffer: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }, {
      // Images are not transcript text. Do not read or turn them into data URLs.
      convertImage: mammoth.images.imgElement(function () { return {}; })
    });
    return htmlToText(result.value);
  }

  async function readPdf(bytes) {
    var pdfjs = await loadPdfModule();
    var workerUrl = URL.createObjectURL(new Blob([root.MarginPdfSources.worker], { type: 'text/javascript' }));
    var task = null, doc = null;
    try {
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      task = pdfjs.getDocument({
        data: bytes.slice(),
        isEvalSupported: false,
        disableAutoFetch: true,
        disableStream: true,
        verbosity: 0
      });
      doc = await task.promise;
      var pages = [], emptyPages = [], total = 0;
      for (var pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
        var page = await doc.getPage(pageNumber);
        var content = await page.getTextContent();
        var text = pdfPageToText(content.items);
        page.cleanup();
        pages.push(text);
        total += text.length;
        if (total > T.MAX_BYTES) break;   // finish() refuses it; no need to read further pages
        if (!/\S/.test(text)) emptyPages.push(pageNumber);
      }
      return { text: pages.join('\n\n'), emptyPages: emptyPages };
    } finally {
      try {
        if (task) await task.destroy();
      } finally {
        URL.revokeObjectURL(workerUrl);
      }
    }
  }

  function invalidMessage(name, ext) {
    if (ext === 'docx') {
      return q(name) + ' is not a readable Word .docx file. Open it in Word, save a new copy as Word Document (.docx), and add that copy.';
    }
    return q(name) + ' is not a readable PDF. Open it in a PDF reader, save or print a new PDF copy, and add that copy.';
  }

  function hasMagic(bytes, ext) {
    if (ext === 'pdf') return bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2D;
    return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4B &&
      ((bytes[2] === 3 && bytes[3] === 4) || (bytes[2] === 5 && bytes[3] === 6) || (bytes[2] === 7 && bytes[3] === 8));
  }

  function finish(name, bytes, raw, ext, details) {
    var text = T.clean(raw);
    if (!/\S/.test(text)) {
      if (ext === 'pdf') {
        return { error: q(name) + ' has no readable text. It may be a scanned PDF. Make a copy with OCR (optical character recognition), then add that copy.' };
      }
      return { error: q(name) + ' has no readable text. Check that you picked the right Word document.' };
    }
    if (text.length > T.MAX_BYTES) {
      return { error: q(name) + ' holds more than 20 MB of text. Split it into smaller files and add them one at a time.' };
    }
    var notes = [];
    if (details && details.emptyPages.length) {
      var count = details.emptyPages.length;
      notes.push((count === 1 ? '1 page' : count + ' pages') + ' in ' + q(name) +
        ' had no readable text. ' + (count === 1 ? 'It may be a scanned image.' : 'They may be scanned images.') +
        ' Use OCR (optical character recognition) if you need the words on ' +
        (count === 1 ? 'that page.' : 'those pages.'));
    }
    return { text: text, words: T.countWords(text), bytes: bytes.length, format: ext, notes: notes };
  }

  async function prepare(name, bytes) {
    var pre = T.checkFile(name, bytes.length);
    if (pre) return { error: pre };
    var ext = T.extension(name);
    if (ext === 'txt') return T.prepare(name, bytes);
    if (!hasMagic(bytes, ext)) return { error: invalidMessage(name, ext) };
    try {
      if (ext === 'docx') return finish(name, bytes, await readDocx(bytes), ext);
      var result = await readPdf(bytes);
      return finish(name, bytes, result.text, ext, result);
    } catch (error) {
      if (ext === 'pdf' && error && error.name === 'PasswordException') {
        return { error: q(name) + ' is password-protected. Make a copy without a password, then add that copy.' };
      }
      if (error && error.readerFailed) {
        return { error: 'marginQDA could not start its ' + (ext === 'pdf' ? 'PDF' : 'Word') + ' reader, so ' + q(name) +
          ' was not added. Your file is probably fine. Reload this page and add it again.' };
      }
      return { error: invalidMessage(name, ext) };
    }
  }

  var api = {
    prepare: prepare,
    htmlNodesToText: htmlNodesToText,
    pdfPageToText: pdfPageToText,
    linesToParagraphs: linesToParagraphs
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MarginImport = api;
})(typeof window !== 'undefined' ? window : globalThis);
