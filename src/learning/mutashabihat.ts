import type { AyahRef } from '../types';
import type { SimilarAyah, SimilarAyahsOptions } from './types';
import { isValidAyah, isValidSurah } from './util';

interface MutashabihatData {
  version: number;
  ayahs: Record<string, SimilarAyah[]>;
}

const cache = new Map<string, Promise<MutashabihatData>>();

function defaultBaseUrl(): string {
  const meta = { env: import.meta.env as { BASE_URL?: string } | undefined }; // Vite only replaces the literal import.meta.env
  const base = meta?.env?.BASE_URL;
  return typeof base === 'string' && base.length > 0 ? base : '/';
}

function dataUrl(baseUrl: string): string {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${base}data/mutashabihat.json`;
}

function parseData(value: unknown, url: string): MutashabihatData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Invalid mutashabihat data from ${url}: expected an object`);
  }
  const obj = value as Record<string, unknown>;
  if (obj.version !== 1) {
    throw new Error(`Unsupported mutashabihat data version from ${url}`);
  }
  if (!obj.ayahs || typeof obj.ayahs !== 'object' || Array.isArray(obj.ayahs)) {
    throw new Error(`Invalid mutashabihat data from ${url}: missing ayahs map`);
  }
  const ayahs = obj.ayahs as Record<string, unknown>;
  for (const [key, list] of Object.entries(ayahs)) {
    if (!Array.isArray(list)) {
      throw new Error(`Invalid mutashabihat data from ${url}: ${key} is not an array`);
    }
    for (const item of list) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new Error(`Invalid mutashabihat data from ${url}: bad entry in ${key}`);
      }
      const entry = item as Record<string, unknown>;
      if (!isValidSurah(entry.surah) || !isValidAyah(entry.surah, entry.ayah)) {
        throw new Error(`Invalid mutashabihat data from ${url}: bad reference in ${key}`);
      }
      if (entry.ctx !== undefined && typeof entry.ctx !== 'number') {
        throw new Error(`Invalid mutashabihat data from ${url}: bad ctx in ${key}`);
      }
    }
  }
  return value as MutashabihatData;
}

async function loadData(
  url: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<MutashabihatData> {
  const response = await fetchImpl(url, signal ? { signal } : undefined);
  if (!response || !response.ok) {
    throw new Error(
      `Could not load mutashabihat data from ${url} (HTTP ${response ? response.status : 'error'})`,
    );
  }
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new Error(`Could not parse mutashabihat data from ${url} as JSON`);
  }
  return parseData(json, url);
}

/** Look-alike ayahs for a reference, loaded from the app's own bundled data file. */
export async function similarAyahs(
  ref: AyahRef,
  options: SimilarAyahsOptions = {},
): Promise<SimilarAyah[]> {
  if (!ref || typeof ref !== 'object') throw new TypeError('ref must be { surah, ayah }');
  if (!isValidSurah(ref.surah) || !isValidAyah(ref.surah, ref.ayah)) {
    throw new RangeError(`Invalid ayah reference ${String(ref.surah)}:${String(ref.ayah)}`);
  }
  const baseUrl = options.baseUrl ?? defaultBaseUrl();
  const url = dataUrl(baseUrl);
  const fetchImpl = options.fetch ?? globalThis.fetch?.bind(globalThis);
  if (typeof fetchImpl !== 'function') {
    throw new Error('No fetch implementation is available to load mutashabihat data');
  }
  let pending = cache.get(url);
  if (!pending) {
    pending = loadData(url, fetchImpl, options.signal);
    cache.set(url, pending);
    pending.catch(() => {
      if (cache.get(url) === pending) cache.delete(url);
    });
  }
  const data = await pending;
  const list = data.ayahs[`${ref.surah}:${ref.ayah}`];
  if (!list) return [];
  return list
    .map((entry) => {
      const out: SimilarAyah = { surah: entry.surah, ayah: entry.ayah };
      if (entry.ctx !== undefined) out.ctx = entry.ctx;
      return out;
    })
    .sort((a, b) => a.surah - b.surah || a.ayah - b.ayah);
}

