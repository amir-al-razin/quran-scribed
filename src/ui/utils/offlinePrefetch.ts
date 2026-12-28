import { absoluteAppUrl } from './base';
import { isNativeApp } from './platform';

// Keep existing cache name so returning users keep cached Quran data and fonts.
export const ASSET_CACHE_NAME = 'quran-scribed-assets';

export interface OfflineDataStatus {
  state: 'idle' | 'caching' | 'ready' | 'partial';
  done: number;
  total: number;
}

let status: OfflineDataStatus = { state: 'idle', done: 0, total: 0 };
let listeners = new Set<(s: OfflineDataStatus) => void>();
let runPromise: Promise<void> | null = null;

function setStatus(next: OfflineDataStatus): void {
  status = next;
  listeners.forEach((listener) => listener(status));
}

export function getOfflineDataStatus(): OfflineDataStatus {
  return status;
}

export function subscribeOfflineDataStatus(listener: (s: OfflineDataStatus) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function pad3(n: number): string {
  return String(n).padStart(3, '0');
}

function chunkName(start: number, end: number): string {
  return `${pad3(start)}-${pad3(end)}.json`;
}

function dataFiles(): string[] {
  const files: string[] = [
    'manifest.json',
    'page-index.json',
    'font-manifest.json',
    'mutashabihat.json',
    'surahs.json',
  ];
  for (let s = 1; s <= 114; s += 1) {
    files.push(`ayahs/${pad3(s)}.json`);
    files.push(`trans/en/${pad3(s)}.json`);
    files.push(`trans/bn/${pad3(s)}.json`);
  }
  for (let start = 1; start <= 601; start += 20) {
    const end = Math.min(604, start + 19);
    files.push(`pages/${chunkName(start, end)}`);
    files.push(`pages-v1/${chunkName(start, end)}`);
  }
  return files;
}

/** If every data file is already in Cache Storage (or bundled in the native app), mark ready. */
export async function detectCachedOfflineData(): Promise<boolean> {
  if (isNativeApp()) {
    setStatus({ state: 'ready', done: 0, total: 0 });
    return true;
  }
  if (typeof caches === 'undefined') return false;
  try {
    if (!(await caches.has(ASSET_CACHE_NAME))) return false;
    const cache = await caches.open(ASSET_CACHE_NAME);
    const files = dataFiles();
    let present = 0;
    for (const rel of files) {
      const url = absoluteAppUrl(`data/${rel}`);
      if (await cache.match(url)) present += 1;
      else return false;
    }
    setStatus({ state: 'ready', done: present, total: files.length });
    return true;
  } catch {
    return false;
  }
}

/** Cache the rest of the Quran data quietly after the first screen is usable. */
export function prefetchQuranData(): Promise<void> {
  if (runPromise) return runPromise;
  if (typeof caches === 'undefined' || typeof fetch === 'undefined') {
    setStatus({ state: 'ready', done: 0, total: 0 });
    return Promise.resolve();
  }
  runPromise = (async () => {
    const files = dataFiles();
    const total = files.length;
    setStatus({ state: 'caching', done: 0, total });
    let cache: Cache;
    try {
      cache = await caches.open(ASSET_CACHE_NAME);
    } catch {
      setStatus({ state: 'partial', done: 0, total });
      runPromise = null;
      return;
    }
    const queue = files.map((rel) => `data/${rel}`);
    let done = 0;
    let failed = 0;
    let nextIndex = 0;
    let lastEmit = 0;

    const worker = async () => {
      while (nextIndex < queue.length) {
        const rel = queue[nextIndex];
        nextIndex += 1;
        const url = absoluteAppUrl(rel);
        try {
          const hit = await cache.match(url);
          if (!hit) {
            const res = await fetch(url);
            if (res.ok) await cache.put(url, res);
            else failed += 1;
          }
        } catch {
          failed += 1;
        }
        done += 1;
        const now = Date.now();
        if (now - lastEmit > 120 || done === total) {
          lastEmit = now;
          setStatus({ state: 'caching', done, total });
        }
      }
    };
    const concurrency = 4;
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    setStatus({ state: failed === 0 ? 'ready' : 'partial', done, total });
    if (failed > 0) runPromise = null; // may be tried again
  })();
  return runPromise;
}
