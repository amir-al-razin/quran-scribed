# Bundled recogniser model and runtime notices

These files live in `public/models/` and are not part of any Quran text dataset.

## `arabic-ppocrv5-rec.onnx` + `arabic-ppocrv5-rec.yml`

- Source: [`PaddlePaddle/arabic_PP-OCRv5_mobile_rec_onnx`](https://huggingface.co/PaddlePaddle/arabic_PP-OCRv5_mobile_rec_onnx) (derived from `PaddlePaddle/arabic_PP-OCRv5_mobile_rec`), downloaded 2026-12-26.
- Licence: Apache-2.0 (model card).
- Size: 7,998,947 bytes ONNX + 6.1 KB inference config.
- SHA-256 of `inference.onnx`: `799113ebf267fbe742deb99eb36e8d42c9ddc5291ceacf92add41b4d52a59110`.
- Purpose: single-word Arabic recognition, 48 px input height, 749 CTC classes.
- The dictionary embedded in `src/recognition/ppocrDict.ts` is generated from `inference.yml`.

## `ort/` — ONNX Runtime Web 1.31.1

- Source: [`onnxruntime-web` 1.31.1](https://www.npmjs.com/package/onnxruntime-web), Microsoft ONNX Runtime.
- Licence: MIT.
- Files: `ort.wasm.min.mjs` (53 KB), `ort-wasm-simd-threaded.mjs` (25 KB), `ort-wasm-simd-threaded.wasm.bin` (~15 MB; renamed from `.wasm` so the app PWA precache does not try to bundle the runtime; downloaded on first recogniser use), copied from the npm package `dist/`.
- Purpose: WASM CPU inference inside a web worker.

## Evaluation data (not bundled)

- Calliar online Arabic stroke dataset: https://github.com/ARBML/Calliar (MIT).
- `MuhammadWael/Arabic-words-dataset`: https://github.com/MuhammadWael/Arabic-words-dataset (MIT).
- KHATT (v1 research baseline only, not redistributed): https://khatt.ideas2serve.net/ .
- Google Input Tools endpoint was tested only with public Calliar strokes and is not connected to the app.
