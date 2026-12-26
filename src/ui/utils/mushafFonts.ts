/**
 * Mushaf V1 page font loader & offline cache helper.
 * Loads a page's QPC V1 woff2 font on demand, preloads neighbors,
 * and allows downloading all 604 page fonts to Cache Storage from Settings.
 */

// Keep existing cache name so returning users keep offline mushaf fonts.
const CACHE_NAME = 'quran-scribed-mushaf-v1-fonts';
const TOTAL_PAGES = 604;
const loadedPages = new Set<number>();
const loadingPromises = new Map<number, Promise<boolean>>();

function baseUrl(): string {
  const meta = { env: import.meta.env as { BASE_URL?: string } | undefined }; // Vite only replaces the literal import.meta.env
  const raw = meta.env?.BASE_URL ?? '/';
  return raw.endsWith('/') ? raw : `${raw}/`;
}

export function mushafFontFamily(page: number): string {
  return `p${page}-v1`;
}

export function mushafFontUrl(page: number): string {
  return `${baseUrl()}fonts/quran/hafs/v1/woff2/p${page}.woff2`;
}

export function isPageFontLoaded(page: number): boolean {
  return loadedPages.has(page);
}

/**
 * Load a single page's V1 font into document.fonts if available.
 * Returns true if loaded cleanly, false if missing/failed (UI falls back to UthmanicHafs).
 */
export async function ensurePageFont(page: number): Promise<boolean> {
  if (page < 1 || page > TOTAL_PAGES) return false;
  if (loadedPages.has(page)) return true;
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return false;

  const existing = loadingPromises.get(page);
  if (existing) return existing;

  const p = (async () => {
    try {
      const url = mushafFontUrl(page);
      const res = await fetch(url);
      if (!res.ok) return false;
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('text/html')) return false;
      const buf = await res.arrayBuffer();
      if (buf.byteLength < 500) return false;
      const face = new FontFace(mushafFontFamily(page), buf, { display: 'swap' });
      await face.load();
      document.fonts.add(face);
      loadedPages.add(page);
      return true;
    } catch {
      return false;
    } finally {
      loadingPromises.delete(page);
    }
  })();

  loadingPromises.set(page, p);
  return p;
}

export function preloadNeighborFonts(page: number): void {
  const neighbors = [page + 1, page - 1, page + 2];
  for (const n of neighbors) {
    if (n >= 1 && n <= TOTAL_PAGES && !loadedPages.has(n)) {
      void ensurePageFont(n);
    }
  }
}

export interface OfflineMushafStatus {
  cached: number;
  total: number;
  supported: boolean;
}

export async function getOfflineMushafStatus(): Promise<OfflineMushafStatus> {
  if (typeof caches === 'undefined') {
    return { cached: 0, total: TOTAL_PAGES, supported: false };
  }
  try {
    const cache = await caches.open(CACHE_NAME);
    const keys = await cache.keys();
    return { cached: Math.min(TOTAL_PAGES, keys.length), total: TOTAL_PAGES, supported: true };
  } catch {
    return { cached: 0, total: TOTAL_PAGES, supported: false };
  }
}

export async function downloadAllMushafFonts(
  onProgress: (done: number, total: number) => void,
  signal?: AbortSignal
): Promise<{ cached: number; total: number; failed: number }> {
  if (typeof caches === 'undefined') {
    return { cached: 0, total: TOTAL_PAGES, failed: TOTAL_PAGES };
  }
  const cache = await caches.open(CACHE_NAME);
  let done = 0;
  let failed = 0;
  const concurrency = 6;
  let nextPage = 1;

  async function worker() {
    while (nextPage <= TOTAL_PAGES) {
      if (signal?.aborted) return;
      const page = nextPage++;
      const url = mushafFontUrl(page);
      try {
        const hit = await cache.match(url);
        if (!hit) {
          const res = await fetch(url, { signal });
          if (res.ok && !(res.headers.get('content-type') || '').includes('text/html')) {
            await cache.put(url, res);
          } else {
            failed += 1;
          }
        }
      } catch {
        if (signal?.aborted) return;
        failed += 1;
      }
      done += 1;
      onProgress(done, TOTAL_PAGES);
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const status = await getOfflineMushafStatus();
  return { cached: status.cached, total: TOTAL_PAGES, failed };
}

export async function clearOfflineMushafFonts(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    await caches.delete(CACHE_NAME);
  } catch {
    // Ignore errors.
  }
}
