/**
 * Recitation files kept for a short while, so a replay needs no second download.
 *
 * Quran Foundation's terms (section 3.1) allow a copy for at most one week, and it must then be
 * deleted. Files are deleted after six days, and checked at every app start, every play and once
 * an hour. Requests use `no-store`, so the browser does not keep a second, longer-lived copy.
 */
const CACHE_NAME = 'quran-scribe-recitation';
const STORED_AT = 'x-stored-at';
const SIZE = 'x-size';
export const KEEP_MS = 6 * 24 * 60 * 60 * 1000;
export const KEEP_BYTES = 40 * 1024 * 1024;
const STALL_MS = 20_000;

export interface StoredFile {
  url: string;
  storedAt: number;
  size: number;
}

/** Which files must go: too old, from an impossible time, or the oldest ones over the size limit. */
export function filesToDelete(files: readonly StoredFile[], now: number): string[] {
  const out: string[] = [];
  let total = 0;
  for (const f of [...files].sort((a, b) => b.storedAt - a.storedAt)) {
    const fresh = f.storedAt <= now && now - f.storedAt < KEEP_MS;
    if (fresh) total += f.size;
    if (!fresh || total > KEEP_BYTES) out.push(f.url);
  }
  return out;
}

async function openCache(): Promise<Cache | null> {
  try {
    return typeof caches === 'undefined' ? null : await caches.open(CACHE_NAME);
  } catch {
    return null;
  }
}

export async function purgeRecitations(now: number = Date.now()): Promise<void> {
  try {
    if (typeof caches === 'undefined' || !(await caches.has(CACHE_NAME))) return;
    const cache = await openCache();
    if (!cache) return;
    const files: StoredFile[] = [];
    for (const request of await cache.keys()) {
      const headers = (await cache.match(request))?.headers;
      files.push({
        url: request.url,
        storedAt: Number(headers?.get(STORED_AT) ?? NaN),
        size: Number(headers?.get(SIZE) ?? 0),
      });
    }
    await Promise.all(filesToDelete(files, now).map((url) => cache.delete(url)));
  } catch {
    // Tried again at the next start or play.
  }
}

/** Delete old files now and every hour while the app stays open. */
export function keepRecitationsShort(): () => void {
  void purgeRecitations();
  const timer = window.setInterval(() => void purgeRecitations(), 60 * 60 * 1000);
  return () => window.clearInterval(timer);
}

export class OfflineError extends Error {}

const loading = new Map<string, Promise<Blob>>();

/** The recording, from this device when it was played lately, otherwise from the audio server. */
export function getRecitation(url: string): Promise<Blob> {
  const running = loading.get(url);
  if (running) return running;
  const job = load(url).finally(() => loading.delete(url));
  loading.set(url, job);
  return job;
}

async function load(url: string): Promise<Blob> {
  await purgeRecitations();
  const cache = await openCache();
  const saved = await cache?.match(url).catch(() => undefined);
  if (saved) return saved.blob();
  if (navigator.onLine === false) throw new OfflineError();

  // Give up only when nothing arrives for a while: a long ayah on a slow line may take minutes.
  const abort = new AbortController();
  let timer = window.setTimeout(() => abort.abort(), STALL_MS);
  const chunks: BlobPart[] = [];
  let size = 0;
  let contentType = '';
  try {
    const res = await fetch(url, {
      signal: abort.signal,
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    contentType = res.headers.get('content-type') ?? '';
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => abort.abort(), STALL_MS);
    }
  } finally {
    window.clearTimeout(timer);
  }
  const type = contentType || 'audio/mpeg';
  const blob = new Blob(chunks, { type });
  if (size === 0) throw new Error('Empty recording');
  if (cache && size <= KEEP_BYTES) {
    const headers = { 'content-type': type, [STORED_AT]: String(Date.now()), [SIZE]: String(size) };
    await cache.put(url, new Response(blob, { headers })).catch(() => {});
  }
  return blob;
}
