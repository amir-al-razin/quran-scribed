import { useEffect, useSyncExternalStore } from 'react';
import type { AyahRef } from '../types';
import { getAyah, getSurahs } from '../data';
import { alignAyah, type MeaningLanguage, type WordMeaning } from './align';

/**
 * Word meanings from Quran.com (Quran Foundation). This file is the only one that asks for them.
 *
 * Quran Foundation's terms (sections 2.2 and 3.1) do not allow them inside the app or its
 * repository, nor a copy older than one week. So a surah is fetched when it is used, kept in the
 * browser's cache store, asked for again when it is used after five days, and deleted before seven.
 * Requests use `no-store`: the server lets browsers keep its answers for longer than a week.
 */
const CACHE_NAME = 'quran-scribe-word-meanings';
const STORED_AT = 'x-stored-at';
const HOUR = 60 * 60 * 1000;
export const REFRESH_MS = 5 * 24 * HOUR;
/** Old ones are looked for every hour, so this stays under a week. */
export const KEEP_MS = 7 * 24 * HOUR - 2 * HOUR;
/** The most ayahs the server gives in one answer. */
export const PER_REQUEST = 50;
const PATIENCE_MS = 20_000;

type Ayahs = Array<WordMeaning[] | null>;
interface Saved {
  at: number;
  ayahs: Ayahs;
}

export type MeaningStatus = 'loading' | 'ready' | 'offline' | 'failed';

export function meaningsUrl(surah: number, page: number, lang: MeaningLanguage): string {
  return `https://api.quran.com/api/v4/verses/by_chapter/${surah}?words=true&word_fields=text_qpc_hafs&language=${lang}&per_page=${PER_REQUEST}&page=${page}`;
}

/** A time in the future is an impossible one, so it does not count either. */
export function mayKeep(at: number, now: number): boolean {
  return at <= now && now - at < KEEP_MS;
}

const memory = new Map<string, Saved>();
const problems = new Map<string, 'offline' | 'failed'>();
/** Surahs being loaded, with the page that is needed first. */
const running = new Map<string, { first: number }>();
const listeners = new Set<() => void>();
let version = 0;

function changed(): void {
  version += 1;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function openCache(): Promise<Cache | null> {
  try {
    return typeof caches === 'undefined' ? null : await caches.open(CACHE_NAME);
  } catch {
    return null;
  }
}

const pageOfAyah = (ayah: number) => Math.ceil(ayah / PER_REQUEST);

async function readSaved(url: string): Promise<Saved | null> {
  try {
    const cache = await openCache();
    const res = await cache?.match(url);
    if (!cache || !res) return null;
    const at = Number(res.headers.get(STORED_AT) ?? NaN);
    if (!mayKeep(at, Date.now())) {
      await cache.delete(url);
      return null;
    }
    return { at, ayahs: (await res.json()) as Ayahs };
  } catch {
    return null;
  }
}

async function fetchPage(surah: number, page: number, total: number, lang: MeaningLanguage): Promise<Saved> {
  const url = meaningsUrl(surah, page, lang);
  const from = (page - 1) * PER_REQUEST + 1;
  const count = Math.min(PER_REQUEST, total - from + 1);
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), PATIENCE_MS);
  let verses: unknown;
  try {
    const res = await fetch(url, {
      signal: abort.signal,
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    verses = ((await res.json()) as { verses?: unknown } | null)?.verses;
  } finally {
    clearTimeout(timer);
  }
  // Half an answer would leave ayahs without meanings for days, so it counts as none.
  if (!Array.isArray(verses) || verses.length !== count) throw new Error('Unexpected answer');
  const byKey = new Map(verses.map((v: { verse_key?: unknown; words?: unknown } | null) => [v?.verse_key, v?.words]));

  const ayahs: Ayahs = [];
  for (let ayah = from; ayah < from + count; ayah += 1) {
    ayahs.push(alignAyah(await getAyah({ surah, ayah }), byKey.get(`${surah}:${ayah}`), lang));
  }
  const saved = { at: Date.now(), ayahs };
  const headers = { 'content-type': 'application/json', [STORED_AT]: String(saved.at) };
  const cache = await openCache();
  // Without room on the device they are kept only while the app is open.
  await cache?.put(url, new Response(JSON.stringify(ayahs), { headers })).catch(() => {});
  return saved;
}

const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/**
 * Get the meanings of a surah ready, the part with this ayah first. Nothing waits for it, and
 * asking again while it runs or when everything is here costs nothing.
 */
export async function askForMeanings({ surah, ayah }: AyahRef, lang: MeaningLanguage): Promise<void> {
  const key = `${lang}:${surah}`;
  const first = pageOfAyah(ayah);
  const now = running.get(key);
  if (now) {
    now.first = first;
    return;
  }
  const job = { first };
  running.set(key, job);
  if (problems.delete(key)) changed();
  try {
    const total = (await getSurahs()).find((s) => s.n === surah)?.ayahs ?? 0;
    const left = new Set(Array.from({ length: pageOfAyah(total) }, (_, i) => i + 1));
    while (left.size > 0) {
      const page = left.has(job.first) ? job.first : Math.min(...left);
      left.delete(page);
      const url = meaningsUrl(surah, page, lang);
      let have = memory.get(url) ?? null;
      if (!have || !mayKeep(have.at, Date.now())) {
        have = await readSaved(url);
        if (have) {
          memory.set(url, have);
          changed();
        }
      }
      if (have && (Date.now() - have.at < REFRESH_MS || offline())) continue;
      if (offline()) {
        problems.set(key, 'offline');
        continue; // a later part may be saved
      }
      try {
        memory.set(url, await fetchPage(surah, page, total, lang));
        changed();
      } catch {
        if (have) continue; // The ones that are here are still good.
        problems.set(key, offline() ? 'offline' : 'failed');
        if (!offline()) break;
      }
    }
  } catch {
    problems.set(key, 'failed');
  } finally {
    running.delete(key);
    changed();
  }
}

/** Delete what is too old, also without internet. */
export async function purgeMeanings(now: number = Date.now()): Promise<void> {
  let gone = false;
  for (const [url, saved] of memory) if (!mayKeep(saved.at, now)) gone = memory.delete(url) || gone;
  if (gone) changed();
  try {
    if (typeof caches === 'undefined' || !(await caches.has(CACHE_NAME))) return;
    const cache = await caches.open(CACHE_NAME);
    for (const request of await cache.keys()) {
      const at = Number((await cache.match(request))?.headers.get(STORED_AT) ?? NaN);
      if (!mayKeep(at, now)) await cache.delete(request);
    }
  } catch {
    // Tried again within the hour, and at the next start.
  }
}

/** Delete old meanings now and every hour while the app stays open. */
export function keepMeaningsShort(): () => void {
  void purgeMeanings();
  const timer = window.setInterval(() => void purgeMeanings(), HOUR);
  return () => window.clearInterval(timer);
}

export interface AyahMeanings {
  status: MeaningStatus;
  /** One for each word, in order, or null while there are none or when the ayah does not line up. */
  list: WordMeaning[] | null;
  /** The meaning a word belongs to. Null when none can be shown. */
  of: (word: number) => (WordMeaning & { text: string }) | null;
}

export function meaningsNow(ayah: AyahRef, lang: MeaningLanguage): AyahMeanings {
  const page = pageOfAyah(ayah.ayah);
  const saved = memory.get(meaningsUrl(ayah.surah, page, lang));
  const ready = saved && mayKeep(saved.at, Date.now());
  const list = ready ? (saved.ayahs[ayah.ayah - 1 - (page - 1) * PER_REQUEST] ?? null) : null;
  return {
    status: ready ? 'ready' : (problems.get(`${lang}:${ayah.surah}`) ?? 'loading'),
    list,
    of: (word) => {
      const m = list?.find((x) => word >= x.from && word < x.to);
      return m && m.text !== null ? { ...m, text: m.text } : null;
    },
  };
}

const NOTHING: AyahMeanings = { status: 'loading', list: null, of: () => null };

/** The meanings of one ayah, fetched when the ayah comes on the screen. */
export function useMeanings(surah: number | null, ayah: number | null, lang: MeaningLanguage): AyahMeanings {
  useSyncExternalStore(subscribe, () => version);
  const now = surah && ayah ? meaningsNow({ surah, ayah }, lang) : NOTHING;
  useEffect(() => {
    if (surah && ayah) void askForMeanings({ surah, ayah }, lang);
  }, [surah, ayah, lang]);
  // Also after they were deleted while the screen stayed open. Never after a failure: that would ask
  // the server again and again. A tap, the next ayah or the internet coming back tries again.
  const missing = now.status === 'loading';
  useEffect(() => {
    if (missing && surah && ayah) void askForMeanings({ surah, ayah }, lang);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing]);
  useEffect(() => {
    if (!surah || !ayah) return;
    const again = () => void askForMeanings({ surah, ayah }, lang);
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [surah, ayah, lang]);
  return now;
}

/** What to say in the place of a meaning that cannot be shown. */
export function withoutMeaning(status: MeaningStatus): string {
  if (status === 'loading') return 'Loading the meaning…';
  if (status === 'offline') return 'Meanings need internet the first time.';
  if (status === 'failed') return 'The meaning could not be loaded.';
  return 'No meaning for this word.';
}
