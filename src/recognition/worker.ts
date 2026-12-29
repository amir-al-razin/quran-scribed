/**
 * Web worker: downloads/caches the PP-OCRv5 Arabic ONNX model once, rasterises
 * pen strokes, runs ONNX Runtime Web (WASM, single thread) and scores each known
 * expected word with exact CTC forward log-likelihood.
 */
import type { Ink, Stroke, WordResult, WordUnit } from '../types.ts';
import { writesSmallAlifInFull } from '../compare/index.ts';
import {
  rasterizeWordStrokes,
  scoreExpectedWord,
  normalizeWordForMatch,
  PPOCR_GAP_THRESHOLD,
  PPOCR_MIN_AUTO_LENGTH,
} from './ppocr.ts';
import { segmentInkWords } from './segmentation.ts';

interface WorkerScope {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  location: { origin: string; href: string };
}

interface PrepareMessage {
  type: 'prepare';
  id: number;
}
interface CheckMessage {
  type: 'check';
  id: number;
  ink: Ink;
  expected: WordUnit[];
}
type Incoming = PrepareMessage | CheckMessage;

interface OrtTensor {
  data: Float32Array;
  dims: number[];
}
interface OrtSession {
  inputNames: string[];
  outputNames: string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensor>>;
}
interface OrtModule {
  Tensor: new (type: string, data: Float32Array, dims: number[]) => unknown;
  InferenceSession: {
    create(
      model: Uint8Array | ArrayBuffer,
      options?: Record<string, unknown>
    ): Promise<OrtSession>;
  };
  env: {
    logLevel?: string;
    wasm: {
      numThreads: number;
      simd: boolean;
      wasmBinary?: Uint8Array;
      wasmPaths:
        | string
        | { mjs?: string; wasm?: string };
    };
  };
}

const meta = { env: import.meta.env as { BASE_URL?: string } | undefined }; // Vite only replaces the literal import.meta.env
const rawBase = meta.env?.BASE_URL ?? '/';
const BASE_URL = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
const MODEL_URL = `${BASE_URL}models/arabic-ppocrv5-rec.onnx`;
// Keep existing cache name so returning users keep the downloaded handwriting model.
const CACHE_NAME = 'quran-scribed-recognition-v1';

const scope = self as unknown as WorkerScope;

let ortPromise: Promise<OrtModule> | null = null;
let session: OrtSession | null = null;
let sessionPromise: Promise<void> | null = null;
let inputName = 'x';
let outputName = 'fetch_name_0';

async function fetchCached(
  url: string,
  report: (fraction: number) => void
): Promise<ArrayBuffer> {
  let cache: Cache | null = null;
  try {
    cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(url);
    if (hit) {
      report(1);
      return await hit.arrayBuffer();
    }
  } catch {
    cache = null;
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Asset download failed (${response.status}): ${url}`);
  }
  const total = Number(response.headers.get('content-length') || 0);
  let buffer: ArrayBuffer;
  if (!response.body) {
    buffer = await response.arrayBuffer();
    report(1);
  } else {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      chunks.push(value);
      received += value.byteLength;
      if (total > 0) report(Math.min(0.98, received / total));
    }
    const combined = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    buffer = combined.buffer;
    report(1);
  }
  if (cache) {
    try {
      await cache.put(
        url,
        new Response(buffer.slice(0), {
          headers: { 'Content-Type': 'application/octet-stream' },
        })
      );
    } catch {
      // Caching is best-effort; recognition still works with the fetched bytes.
    }
  }
  return buffer;
}

async function loadOrt(report: (fraction: number) => void): Promise<OrtModule> {
  if (!ortPromise) {
    ortPromise = (async () => {
      const ortUrl = new URL(`${BASE_URL}models/ort/ort.wasm.min.mjs`, scope.location.origin).href;
      const module = (await import(/* @vite-ignore */ ortUrl)) as unknown as OrtModule;
      module.env.logLevel = 'error';
      module.env.wasm.numThreads = 1;
      module.env.wasm.simd = true;
      module.env.wasm.wasmPaths = {
        mjs: new URL(`${BASE_URL}models/ort/ort-wasm-simd-threaded.mjs`, scope.location.origin).href,
      };
      const wasmUrl = new URL(`${BASE_URL}models/ort/ort-wasm-simd-threaded.wasm.bin`, scope.location.origin).href;
      const wasmBytes = await fetchCached(wasmUrl, (f) => report(f * 0.35));
      module.env.wasm.wasmBinary = new Uint8Array(wasmBytes);
      return module;
    })().catch((err) => {
      ortPromise = null;
      throw err;
    });
  }
  return ortPromise;
}

async function loadModelBytes(
  report: (fraction: number) => void
): Promise<ArrayBuffer> {
  const modelUrl = new URL(MODEL_URL, scope.location.href).href;
  return fetchCached(modelUrl, report);
}

async function ensureSession(report: (fraction: number) => void): Promise<void> {
  if (session) {
    report(1);
    return;
  }
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const ort = await loadOrt((f) => report(f * 0.35));
      const bytes = await loadModelBytes((f) => report(0.35 + f * 0.5));
      report(0.9);
      const created = await ort.InferenceSession.create(new Uint8Array(bytes), {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
        logSeverityLevel: 3,
      });
      session = created;
      inputName = created.inputNames[0] || 'x';
      outputName = created.outputNames[0] || 'fetch_name_0';
      report(1);
    })().catch((err) => {
      sessionPromise = null;
      throw err;
    });
  }
  await sessionPromise;
}

async function runWord(
  strokes: Stroke[],
  expected: WordUnit
): Promise<WordResult | null> {
  if (!session) return null;
  const raster = rasterizeWordStrokes(strokes);
  if (!raster) return null;
  const ort = await loadOrt(() => {});
  const tensor = new ort.Tensor('float32', raster.data, [1, 3, raster.height, raster.width]);
  const outputs = await session.run({ [inputName]: tensor });
  const out = outputs[outputName];
  if (!out || !out.dims || out.dims.length !== 3) return null;
  const [, T, C] = out.dims;
  // Prefer the simple spelling; fall back to Uthmani if simple is empty.
  const expectedText = expected.s || expected.u;
  if (normalizeWordForMatch(expectedText).length < PPOCR_MIN_AUTO_LENGTH) return null;
  const scored = scoreExpectedWord(out.data, T, C, expectedText, PPOCR_GAP_THRESHOLD);
  if (!scored) return null;
  // A full alif for a small one (هاذا) is only taken when the model read exactly that.
  if (!scored.correct && !writesSmallAlifInFull(scored.greedyLogical, expected)) return null;
  return {
    index: 0, // caller fills index
    mark: 'correct',
    read: scored.greedyLogical,
    source: 'auto',
  };
}

function undecided(expected: WordUnit[]): WordResult[] {
  return expected.map((_, index) => ({ index, mark: null, source: 'auto' }));
}

async function handleCheck(ink: Ink, expected: WordUnit[]): Promise<WordResult[]> {
  if (expected.length === 0) return [];
  const groups = segmentInkWords(ink, expected.length);
  if (!groups) return undecided(expected);
  const results = undecided(expected);
  for (let i = 0; i < expected.length; i += 1) {
    try {
      const res = await runWord(groups[i], expected[i]);
      if (res) results[i] = { ...res, index: i };
    } catch {
      // Leave this word undecided rather than risk a false correct mark.
    }
  }
  return results;
}

scope.addEventListener('message', (event: { data: unknown }) => {
  const msg = event.data as Incoming;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'prepare') {
    void (async () => {
      try {
        await ensureSession((fraction) => {
          scope.postMessage({ type: 'progress', id: msg.id, fraction });
        });
        scope.postMessage({ type: 'ready', id: msg.id });
      } catch (err) {
        scope.postMessage({
          type: 'error',
          id: msg.id,
          message: err instanceof Error ? err.message : 'Recogniser failed to prepare',
        });
      }
    })();
  } else if (msg.type === 'check') {
    void (async () => {
      try {
        if (!session) await ensureSession(() => {});
        const results = await handleCheck(msg.ink, msg.expected);
        scope.postMessage({ type: 'result', id: msg.id, results });
      } catch (err) {
        scope.postMessage({
          type: 'error',
          id: msg.id,
          message: err instanceof Error ? err.message : 'Recogniser failed',
        });
      }
    })();
  }
});

