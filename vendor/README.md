# Local document readers

Margin QDA ships these readers with the app. They are loaded only when a Word or PDF file is chosen. They make no runtime network requests, and npm is not needed to run the app.

## Mammoth 1.13.1

- Package: https://www.npmjs.com/package/mammoth/v/1.13.1
- Original file: `mammoth.browser.min.js`, copied without changes from the npm package.
- SHA-256: `766d130ab1feed41391ca340ac880f04452688d435d696859b9e2f5c8bbbc10e`
- Mammoth license: `mammoth.LICENSE.txt` (BSD-2-Clause).
- Bundled dependency notices: `mammoth.THIRD-PARTY-LICENSES.txt`.

The third-party notices include the dependencies named by Mammoth's unminified browser distribution and the dependencies nested inside JSZip's browser distribution. JSZip is used under its MIT license option. Pako's MIT and zlib notices are both included.

## PDF.js 6.5.438

- Package: https://www.npmjs.com/package/pdfjs-dist/v/6.5.438
- Upstream build: `0a4153349`.
- License: `pdfjs.LICENSE.txt` (Apache-2.0).
- `pdfjs-main.js` embeds the exact `build/pdf.min.mjs` source. Original source SHA-256: `3a88402882cfa3e7e72c2c9b5149f52f0f88baf1c5b62aa11a41abdbc2072440`.
- `pdfjs-worker.js` embeds the exact `build/pdf.worker.min.mjs` source. Original source SHA-256: `1e64c8240e54735ec5913b37acd5134747799cb8c6bb3777c70adbc01232d2aa`.

The small wrappers put the unmodified module text in `window.MarginPdfSources`. `import.js` turns that text into local Blob module and worker URLs. This works on both `file://` and `http://`; Chrome cannot directly import these local `.mjs` files from `file://`. The wrappers are the only added code.

Only the main and worker modules are shipped. The importer supplies PDF bytes directly and does not configure external CMap, ICC, WASM, image, or other asset URLs. Automatic fetching and streaming are disabled. This PDF.js build has no eval path (the old `isEvalSupported` option is ignored), and the CSP has no `'unsafe-eval'`. The CSP allows local Blob scripts and workers while keeping `connect-src 'none'`.

## Speech engine (loaded only when someone transcribes a recording)

These three files are the program that runs Whisper on the user's own computer. They are gzip-compressed and base64-encoded so they load from `file://`. They hold no speech model; models are downloaded only after the user says yes.

- `speech-lib.js`: `@huggingface/transformers` 4.3.2, `dist/transformers.js` (Apache-2.0, `transformers.LICENSE.txt`). Original SHA-256: `f9e04d8c2f7839e32b0b6cf8f63ae1d0e13b06b453fddffdb9a1f595a4c733b1`.
  **Changed.** `transformers.patch` holds every change. It applies two upstream fixes that no release contained on 2026-12-21: [#1809](https://github.com/huggingface/transformers.js/pull/1809) (word times came out one word late) and [#1968](https://github.com/huggingface/transformers.js/pull/1968) (graphics memory was not freed). Patched SHA-256: `6f3bc25b4525e83778498fa3ad38a31fbbf89b47ee33d10dd41d84061fc3324f`. Drop the patch when a release has both.
- `speech-ort-glue.js`: `onnxruntime-web` 1.31.0-dev.20260914-8d85527a0, `ort-wasm-simd-threaded.asyncify.mjs`, unchanged (MIT, `onnxruntime.LICENSE.txt`, `onnxruntime.THIRD-PARTY-NOTICES.txt`). SHA-256: `0966b6105cd936744498aa60df7a22cbd47af3374dbc64a9ab561c08a71e3611`.
- `speech-ort-wasm.js`: same package, `ort-wasm-simd-threaded.asyncify.wasm`, unchanged. SHA-256: `49871f5a4409519797e127440868a6d1923339d9185907f301a5b2a1d90af082`.

The library's default web address for the WASM files is never used: the app hands it local copies, and the page's CSP (`connect-src 'none'`) blocks it anyway.

## Built-in AI engine (loaded only when someone uses the built-in AI)

These two files run a small language model on the user's own graphics chip. They are gzip-compressed and base64-encoded, like the speech engine. They hold no model; the model is downloaded only after the user chooses it.

- `ai-lib.js`: `@mlc-ai/web-llm` 0.2.89, `lib/index.js`, unchanged (Apache-2.0, `webllm.LICENSE.txt`). Original size 6,822,309 bytes. Original SHA-256: `2655840c7eb90cd8b310a3e3394a91fae30d20012fd8274e9291d688e88325b5`. The build also contains these packages from the same project: web-runtime (Apache TVM), web-tokenizers and web-xgrammar, all Apache-2.0; and loglevel (MIT).
- `ai-wasm.js`: `Qwen3.5-2B-q4f16_1_cs1k-webgpu.wasm`, unchanged, from [mlc-ai/binary-mlc-llm-libs](https://github.com/mlc-ai/binary-mlc-llm-libs), folder v0_2_87. Original size 7,376,211 bytes. Original SHA-256: `f3b3c89c5040e600982320307bf15431d6db3f2b719f1d42240df808a1803fd3`.

The library normally fetches its files from the web. Margin gives it copies that are already in memory, inside a worker where `fetch` and the browser's cache are replaced, and the page's CSP (`connect-src 'none'`) blocks any other address.

The model is Qwen3.5 2B (Alibaba, Apache-2.0), converted by the MLC project. MLC's copy on Hugging Face does not state a license of its own. The files, their sizes and their fingerprints are listed in `models.js`.
