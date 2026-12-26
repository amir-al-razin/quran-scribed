import type { Recognizer } from '../../types';
import { getRecognizer } from '../services';
import { absoluteAppUrl } from './base';
import { isNativeAndroid } from './platform';

// Keep existing cache name so returning users keep the downloaded handwriting model.
export const RECOGNITION_CACHE_NAME = 'quran-scribed-recognition-v1';
export const RECOGNITION_MODEL_URL = '/models/arabic-ppocrv5-rec.onnx';

export interface RecognitionCacheStatus {
  cached: boolean;
  bytes: number | null;
}

type CancellableRecognizer = Recognizer & { cancel?: () => void };

function absoluteUrl(path: string): string {
  return absoluteAppUrl(path);
}

/** True once the on-device recognition model is available (always true on Android: bundled in APK). */
export async function getRecognitionCacheStatus(): Promise<RecognitionCacheStatus> {
  if (isNativeAndroid()) {
    return { cached: true, bytes: null };
  }
  if (typeof caches === 'undefined') return { cached: false, bytes: null };
  try {
    if (!(await caches.has(RECOGNITION_CACHE_NAME))) return { cached: false, bytes: null };
    const cache = await caches.open(RECOGNITION_CACHE_NAME);
    const [model, wasm] = await Promise.all([
      cache.match(absoluteUrl(RECOGNITION_MODEL_URL)),
      cache.match(absoluteUrl('/models/ort/ort-wasm-simd-threaded.wasm.bin')),
    ]);
    if (!model || !wasm) return { cached: false, bytes: null };
    const keys = await cache.keys();
    let bytes = 0;
    let known = true;
    for (const req of keys) {
      const res = await cache.match(req);
      if (!res) continue;
      const len = res.headers.get('content-length');
      if (len && Number.isFinite(Number(len))) bytes += Number(len);
      else {
        const buf = await res.clone().arrayBuffer().catch(() => null);
        if (buf) bytes += buf.byteLength;
        else known = false;
      }
    }
    return { cached: true, bytes: known || bytes > 0 ? bytes : null };
  } catch {
    return { cached: false, bytes: null };
  }
}

const RUNTIME_MODULES = [
  '/models/ort/ort.wasm.min.mjs',
  '/models/ort/ort-wasm-simd-threaded.mjs',
];

/** Keep the tiny ORT ES-module wrappers in the same offline cache as model bytes (web only). */
export async function cacheRecognitionRuntimeModules(): Promise<void> {
  if (isNativeAndroid()) return;
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(RECOGNITION_CACHE_NAME);
    for (const path of RUNTIME_MODULES) {
      const url = absoluteUrl(path);
      if (await cache.match(url)) continue;
      const res = await fetch(url);
      if (res.ok) await cache.put(url, res.clone());
    }
  } catch {
    // Best-effort; offline fallback to self-check still works.
  }
}

export function cancelRecognition(): void {
  void getRecognizer().then((rec) => {
    (rec as CancellableRecognizer | null)?.cancel?.();
  }).catch(() => {});
}

export async function removeRecognitionDownload(): Promise<void> {
  const rec = await getRecognizer().catch(() => null);
  (rec as CancellableRecognizer | null)?.cancel?.();
  if (isNativeAndroid()) return;
  if (typeof caches !== 'undefined') {
    await caches.delete(RECOGNITION_CACHE_NAME).catch(() => {});
  }
}
