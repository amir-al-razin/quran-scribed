import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WordUnit } from '../types';

const DAY = 86_400_000;
const START = 1_800_000_000_000;
const read = (path: string) => JSON.parse(readFileSync(`public/data/${path}`, 'utf8'));

let saved: Map<string, Response>;
let asked: string[];
let online: boolean;
let works: boolean;
let short: boolean;

/** The real app data, and the source with invented meanings. */
async function fakeFetch(input: string): Promise<Response> {
  const own = input.match(/data\/(.+)$/)?.[1];
  if (own) return new Response(JSON.stringify(read(own)));
  asked.push(input);
  if (!works) return new Response('', { status: 503 });
  const url = new URL(input);
  const surah = Number(url.pathname.split('/').pop());
  const page = Number(url.searchParams.get('page'));
  const ayahs = read(`ayahs/${String(surah).padStart(3, '0')}.json`) as WordUnit[][];
  const verses = ayahs.slice((page - 1) * 50, page * 50).map((words, i) => ({
    verse_key: `${surah}:${(page - 1) * 50 + i + 1}`,
    words: words.map((w, k) => ({
      position: k + 1,
      char_type_name: 'word',
      text_qpc_hafs: w.h,
      translation: { text: `meaning ${k + 1} (${asked.length})`, language_name: 'english' },
    })),
  }));
  return new Response(JSON.stringify({ verses: short ? verses.slice(1) : verses }));
}

const cache = {
  match: async (key: string | { url: string }) => saved.get(typeof key === 'string' ? key : key.url)?.clone(),
  put: async (key: string, res: Response) => void saved.set(key, res),
  delete: async (key: string | { url: string }) => saved.delete(typeof key === 'string' ? key : key.url),
  keys: async () => [...saved.keys()].map((url) => ({ url })),
};

/** The module as after opening the app: nothing in memory, the device's cache as it was. */
async function openApp() {
  vi.resetModules();
  return import('./store');
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  saved = new Map();
  asked = [];
  online = works = true;
  short = false;
  vi.stubGlobal('fetch', fakeFetch);
  vi.stubGlobal('caches', { open: async () => cache, has: async () => saved.size > 0 });
  vi.stubGlobal('navigator', { get onLine() { return online; } });
});

const IKHLAS = { surah: 112, ayah: 1 };

describe('word meanings on the device', () => {
  it('are fetched once for a surah, and are there the next time without internet', async () => {
    let app = await openApp();
    expect(app.meaningsNow(IKHLAS, 'en')).toMatchObject({ status: 'loading', list: null });
    await Promise.all([app.askForMeanings(IKHLAS, 'en'), app.askForMeanings(IKHLAS, 'en')]);
    await app.askForMeanings({ surah: 112, ayah: 4 }, 'en');
    expect(asked).toEqual([app.meaningsUrl(112, 1, 'en')]);
    expect(app.meaningsNow(IKHLAS, 'en').of(1)?.text).toBe('meaning 2 (1)');
    online = false;
    app = await openApp();
    await app.askForMeanings(IKHLAS, 'en');
    expect(app.meaningsNow(IKHLAS, 'en').of(0)?.text).toBe('meaning 1 (1)');
    expect(asked).toHaveLength(1);
  });

  it('of a long surah come in parts, the one that is needed first', async () => {
    const app = await openApp();
    await app.askForMeanings({ surah: 2, ayah: 255 }, 'en');
    expect(asked.map((u) => Number(new URL(u).searchParams.get('page')))).toEqual([6, 1, 2, 3, 4, 5]);
    expect(app.meaningsNow({ surah: 2, ayah: 286 }, 'en').list).not.toBeNull();
  });

  it('are asked for again when used after five days, and kept when that fails', async () => {
    await (await openApp()).askForMeanings(IKHLAS, 'en');
    vi.setSystemTime(START + 5 * DAY + 1);
    works = false;
    let app = await openApp();
    await app.askForMeanings(IKHLAS, 'en');
    expect(asked).toHaveLength(2);
    expect(app.meaningsNow(IKHLAS, 'en').of(0)?.text).toBe('meaning 1 (1)');
    works = true;
    app = await openApp();
    await app.askForMeanings(IKHLAS, 'en');
    expect(app.meaningsNow(IKHLAS, 'en').of(0)?.text).toBe('meaning 1 (3)');
    vi.setSystemTime(START + 9 * DAY);
    expect(app.meaningsNow(IKHLAS, 'en').status).toBe('ready'); // four days old
  });

  it('are deleted before a week has passed, also without internet and while the app is open', async () => {
    const app = await openApp();
    expect(app.KEEP_MS).toBeLessThan(7 * DAY);
    await app.askForMeanings(IKHLAS, 'en');
    online = false;
    vi.setSystemTime(START + app.KEEP_MS);
    expect(app.meaningsNow(IKHLAS, 'en').list).toBeNull();
    await app.purgeMeanings();
    expect(saved.size).toBe(0);
    await app.askForMeanings(IKHLAS, 'en');
    expect(app.meaningsNow(IKHLAS, 'en').status).toBe('offline');
  });

  it('with a time in the future or none are deleted too', async () => {
    saved.set('https://a/', new Response('[]', { headers: { 'x-stored-at': String(START + DAY) } }));
    saved.set('https://b/', new Response('[]'));
    saved.set('https://c/', new Response('[]', { headers: { 'x-stored-at': String(START - DAY) } }));
    await (await openApp()).purgeMeanings();
    expect([...saved.keys()]).toEqual(['https://c/']);
  });

  it('are not saved from half an answer, and are tried again', async () => {
    const app = await openApp();
    short = true;
    await app.askForMeanings(IKHLAS, 'en');
    expect(app.meaningsNow(IKHLAS, 'en').status).toBe('failed');
    expect(saved.size).toBe(0);
    short = false;
    await app.askForMeanings(IKHLAS, 'en');
    expect(app.meaningsNow(IKHLAS, 'en').status).toBe('ready');
  });
});
