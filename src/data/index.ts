import type { AyahRef, SurahMeta, WordUnit } from '../types.ts';

export interface MushafWordPlacement {
  surah: number;
  ayah: number;
  /** 0-based index into WordUnit[] returned by getAyah({ surah, ayah }). */
  wordIndex: number;
  /** Exact Uthmani text of this WordUnit. */
  text: string;
  /** True on the last WordUnit of an ayah so the UI can draw the ayah medallion. */
  isAyahEnd?: boolean;
}

export type MushafLine =
  | { line: number; type: 'surah-header'; surah: number; centered: true }
  | { line: number; type: 'basmala'; centered: true }
  | { line: number; type: 'text'; centered: boolean; words: MushafWordPlacement[] };

export interface MushafPage {
  page: number;
  lines: MushafLine[];
}

export type MushafV1Glyph =
  | {
      /** 'w' = word glyph, 'e' = ayah end marker glyph. */
      t: 'w';
      /** V1 font PUA glyph code (`code_v1`) for font-family `p{page}-v1`. */
      c: string;
      /** KFGQPC Hafs fallback display text (`text_qpc_hafs`) for `UthmanicHafs1Ver18.woff2`. */
      h: string;
      /** Surah number (1..114). */
      s: number;
      /** Ayah number (1..N). */
      a: number;
      /** 0-based index into WordUnit[] returned by getAyah({ surah: s, ayah: a }). */
      w: number;
      /** Present on the 4 ayahs where one mushaf glyph spans two Tanzil WordUnits. */
      ws?: number[];
    }
  | {
      t: 'e';
      c: string;
      h: string;
      s: number;
      a: number;
    };

export type MushafV1Line =
  | { line: number; type: 'surah-header'; surah: number; centered: true }
  | { line: number; type: 'basmala'; centered: true }
  | { line: number; type: 'text'; centered: boolean; glyphs: MushafV1Glyph[] };

export interface MushafV1Page {
  page: number;
  lines: MushafV1Line[];
}

export interface PageFontEntry {
  page: number;
  url: string;
  bytes: number;
  fontFamily: string;
}

interface FontManifest {
  commit: string;
  repo: string;
  pageCount: number;
  totalBytes: number;
  pageSizes: number[];
}

export interface TranslationEntry {
  text: string;
  footnotes?: string;
}

export interface DataSourceInfo {
  id: string;
  name: string;
  version: string;
  licence: string;
  url: string;
  attribution: string;
  note?: string;
}

/** Verbatim Basmala taken from Tanzil Uthmani 1:1 (without trailing space). */
export const BASMALA = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ';

/** KFGQPC Hafs encoding of the Basmala matching UthmanicHafs1Ver18.woff2. */
export const BASMALA_HAFS = 'بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ';

export const QURAN_COM_COMMIT = '4e2473e7fc659554f493234833f2466146a0c5b4';

export const SOURCES: DataSourceInfo[] = [
  {
    id: 'tanzil-uthmani',
    name: 'Tanzil Quran Text (Uthmani)',
    version: '1.1',
    licence: 'CC BY 3.0 (verbatim, no modification allowed)',
    url: 'https://tanzil.net',
    attribution: 'Quran text (Uthmani v1.1): Tanzil Project - tanzil.net',
    note: 'Includes pause marks, sajdah signs, and rub-el-hizb signs. Kept verbatim with copyright header.',
  },
  {
    id: 'tanzil-simple-clean',
    name: 'Tanzil Quran Text (Simple Clean)',
    version: '1.1',
    licence: 'CC BY 3.0 (verbatim, no modification allowed)',
    url: 'https://tanzil.net',
    attribution: 'Quran text (Simple Clean v1.1): Tanzil Project - tanzil.net',
  },
  {
    id: 'tanzil-meta',
    name: 'Tanzil Quran Metadata',
    version: '1.0',
    licence: 'CC BY 3.0',
    url: 'https://tanzil.net/res/text/metadata/quran-data.xml',
    attribution: 'Surah metadata: Tanzil Project - tanzil.net',
  },
  {
    id: 'quranenc-en-saheeh',
    name: 'English Translation - Saheeh International (Noor International Center)',
    version: '1.1.2',
    licence: 'QuranEnc Terms of Use (unchanged, attribution + version required)',
    url: 'https://quranenc.com/en/home/about/terms-of-use',
    attribution: 'English translation (english_saheeh v1.1.2): QuranEnc.com',
  },
  {
    id: 'quranenc-bn-rwwad',
    name: 'Bangla Translation - Rowwad Translation Center',
    version: '1.1.4',
    licence: 'QuranEnc Terms of Use (unchanged, attribution + version required)',
    url: 'https://quranenc.com/en/home/about/terms-of-use',
    attribution: 'Bangla translation (bengali_rwwad v1.1.4): QuranEnc.com',
  },
  {
    id: 'qul-v1-layout',
    name: 'KFGQPC V1 15-line Madani Mushaf Layout (1405H print)',
    version: 'MD5 08dfa14d1099bcd0591925309234fbdc',
    licence: 'CC BY 4.0 (per QUL resource page)',
    url: 'https://qul.tarteel.ai/resources/mushaf-layout/kfgqpc-v1-layout-1405h-print',
    attribution: '15-line Madani V1 page/line layout from Quranic Universal Library (QUL).',
  },
  {
    id: 'quran-com-api-v4',
    name: 'Quran.com API v4 (V1 glyph codes & QPC Hafs display text)',
    version: 'v4 (code_v1, text_qpc_hafs, v1_page, line_number)',
    licence: 'Quran.com / King Fahd Complex terms (see note)',
    url: 'https://github.com/quran/quran.com-frontend-next',
    attribution: 'V1 glyph codes (code_v1) and Hafs display encoding (text_qpc_hafs) from Quran.com API v4.',
    note: 'Used as an extra display encoding beside verbatim Tanzil words; proven identical after letter normalization across all 6,236 ayahs.',
  },
  {
    id: 'kfgqpc-fonts-via-quran-com',
    name: 'King Fahd Complex (KFGQPC) Mushaf V1 Page Fonts, UthmanicHafs1Ver18 & Surah Names',
    version: `quran/quran.com-frontend-next @ ${QURAN_COM_COMMIT.slice(0, 7)} (unmodified bytes)`,
    licence: 'No LICENSE file in repo; package.json states MIT. Used by owner decision. Fonts originate from KFGQPC (King Fahd Glorious Quran Printing Complex).',
    url: 'https://github.com/quran/quran.com-frontend-next',
    attribution: 'Mushaf page fonts (p1-p604 woff2), UthmanicHafs1Ver18, and surah-names font by King Fahd Complex (KFGQPC), sourced unmodified from Quran.com (github.com/quran/quran.com-frontend-next).',
    note: 'The repository package.json states MIT, but no root LICENSE file exists in the repository; bundling these unmodified files was the owner\'s explicit decision.',
  },
  {
    id: 'font-figtree',
    name: 'Figtree (variable)',
    version: '6.0.0 (@fontsource-variable/figtree)',
    licence: 'OFL 1.1',
    url: 'https://fonts.google.com/specimen/Figtree',
    attribution: 'Figtree font (OFL 1.1) via Fontsource.',
  },
  {
    id: 'font-amiri-quran',
    name: 'Amiri Quran',
    version: '6.0.0 (@fontsource/amiri-quran)',
    licence: 'OFL 1.1',
    url: 'https://github.com/aliftype/amiri',
    attribution: 'Amiri Quran font (OFL 1.1) by The Amiri Project Authors.',
  },
  {
    id: 'font-noto-sans-bengali',
    name: 'Noto Sans Bengali',
    version: '6.0.0 (@fontsource/noto-sans-bengali)',
    licence: 'OFL 1.1',
    url: 'https://fonts.google.com/noto/specimen/Noto+Sans+Bengali',
    attribution: 'Noto Sans Bengali font (OFL 1.1).',
  },
  {
    id: 'mutashabihat-waqar144',
    name: 'Quran Mutashabihat Data (look-alike ayahs)',
    version: '1',
    licence: 'CC0-1.0 (public domain dedication)',
    url: 'https://github.com/Waqar144/Quran_Mutashabihat_Data',
    attribution: 'Look-alike ayah pairs derived from Waqar144/Quran_Mutashabihat_Data (CC0-1.0).',
  },
];

const PAGES_PER_CHUNK = 20;

let surahsPromise: Promise<SurahMeta[]> | null = null;
let pageIndexPromise: Promise<number[][]> | null = null;
let fontManifestPromise: Promise<FontManifest> | null = null;
const ayahCache = new Map<number, Promise<WordUnit[][]>>();
const transCache = new Map<string, Promise<TranslationEntry[]>>();
const pageChunkCache = new Map<number, Promise<MushafPage[]>>();
const pageV1ChunkCache = new Map<number, Promise<MushafV1Page[]>>();
const loadedPageFonts = new Set<number>();
const loadingPageFonts = new Map<number, Promise<string>>();

function baseUrl(): string {
  // Vite sets import.meta.env.BASE_URL (default '/'). Safe in non-Vite contexts too.
  const meta = { env: import.meta.env as { BASE_URL?: string } | undefined }; // Vite only replaces the literal import.meta.env
  const raw = meta.env?.BASE_URL ?? '/';
  return raw.endsWith('/') ? raw : `${raw}/`;
}

async function fetchJson<T>(relativePath: string): Promise<T> {
  const url = `${baseUrl()}data/${relativePath}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

function pad3(n: number): string {
  return String(n).padStart(3, '0');
}

function assertSurah(surah: number): void {
  if (!Number.isInteger(surah) || surah < 1 || surah > 114) {
    throw new RangeError(`Invalid surah number: ${surah}`);
  }
}

function assertPage(page: number): void {
  if (!Number.isInteger(page) || page < 1 || page > 604) {
    throw new RangeError(`Invalid mushaf page number: ${page}`);
  }
}

export function getSurahs(): Promise<SurahMeta[]> {
  if (!surahsPromise) {
    surahsPromise = fetchJson<SurahMeta[]>('surahs.json');
  }
  return surahsPromise;
}

function loadSurahAyahs(surah: number): Promise<WordUnit[][]> {
  assertSurah(surah);
  let p = ayahCache.get(surah);
  if (!p) {
    p = fetchJson<WordUnit[][]>(`ayahs/${pad3(surah)}.json`);
    ayahCache.set(surah, p);
  }
  return p;
}

export async function getAyah(ref: AyahRef): Promise<WordUnit[]> {
  const ayahs = await loadSurahAyahs(ref.surah);
  const words = ayahs[ref.ayah - 1];
  if (!words) {
    throw new RangeError(`Invalid ayah ref: ${ref.surah}:${ref.ayah}`);
  }
  return words;
}

function loadSurahTranslation(surah: number, lang: 'en' | 'bn'): Promise<TranslationEntry[]> {
  assertSurah(surah);
  const key = `${lang}:${surah}`;
  let p = transCache.get(key);
  if (!p) {
    p = fetchJson<TranslationEntry[]>(`trans/${lang}/${pad3(surah)}.json`);
    transCache.set(key, p);
  }
  return p;
}

export async function getTranslation(ref: AyahRef, lang: 'en' | 'bn'): Promise<TranslationEntry> {
  const rows = await loadSurahTranslation(ref.surah, lang);
  const entry = rows[ref.ayah - 1];
  if (!entry) {
    throw new RangeError(`Invalid translation ref: ${lang} ${ref.surah}:${ref.ayah}`);
  }
  return entry;
}

function loadPageIndex(): Promise<number[][]> {
  if (!pageIndexPromise) {
    pageIndexPromise = fetchJson<number[][]>('page-index.json');
  }
  return pageIndexPromise;
}

export async function pageOf(ref: AyahRef): Promise<number> {
  assertSurah(ref.surah);
  const index = await loadPageIndex();
  const page = index[ref.surah - 1]?.[ref.ayah - 1];
  if (!page) {
    throw new RangeError(`Invalid ayah ref for pageOf: ${ref.surah}:${ref.ayah}`);
  }
  return page;
}

function chunkStart(page: number): number {
  return Math.floor((page - 1) / PAGES_PER_CHUNK) * PAGES_PER_CHUNK + 1;
}

function chunkFile(dir: string, start: number): string {
  const end = Math.min(604, start + PAGES_PER_CHUNK - 1);
  return `${dir}/${pad3(start)}-${pad3(end)}.json`;
}

export async function getPage(n: number): Promise<MushafPage> {
  assertPage(n);
  const start = chunkStart(n);
  let p = pageChunkCache.get(start);
  if (!p) {
    p = fetchJson<MushafPage[]>(chunkFile('pages', start));
    pageChunkCache.set(start, p);
  }
  const chunk = await p;
  const page = chunk[n - start];
  if (!page) {
    throw new Error(`Page ${n} missing from chunk starting at ${start}`);
  }
  return page;
}

/** Loads a V1 Mushaf page with `code_v1` glyph codes (incl. ayah end markers), fallback Hafs text, and WordUnit refs. */
export async function getMushafPage(n: number): Promise<MushafV1Page> {
  assertPage(n);
  const start = chunkStart(n);
  let p = pageV1ChunkCache.get(start);
  if (!p) {
    p = fetchJson<MushafV1Page[]>(chunkFile('pages-v1', start));
    pageV1ChunkCache.set(start, p);
  }
  const chunk = await p;
  const page = chunk[n - start];
  if (!page) {
    throw new Error(`V1 page ${n} missing from chunk starting at ${start}`);
  }
  return page;
}

/** CSS font-family name registered for V1 mushaf page `n`. */
export function pageFontFamily(n: number): string {
  assertPage(n);
  return `p${n}-v1`;
}

/** Relative URL for V1 mushaf page `n`'s unmodified WOFF2 font. */
export function pageFontUrl(n: number): string {
  assertPage(n);
  return `${baseUrl()}fonts/quran/hafs/v1/woff2/p${n}.woff2`;
}

/** Returns true once V1 page font `n` has finished loading into `document.fonts`. */
export function isPageFontReady(n: number): boolean {
  assertPage(n);
  return loadedPageFonts.has(n);
}

/** Lazily loads and registers V1 mushaf page font `n` in `document.fonts`. */
export function loadPageFont(n: number): Promise<string> {
  assertPage(n);
  const family = pageFontFamily(n);
  if (loadedPageFonts.has(n)) {
    return Promise.resolve(family);
  }
  const existing = loadingPageFonts.get(n);
  if (existing) {
    return existing;
  }
  const promise = (async () => {
    if (typeof FontFace === 'undefined' || typeof document === 'undefined') {
      throw new Error('FontFace API is unavailable in this environment');
    }
    const face = new FontFace(family, `url("${pageFontUrl(n)}") format("woff2")`, {
      display: 'block',
    });
    const loaded = await face.load();
    document.fonts.add(loaded);
    loadedPageFonts.add(n);
    return family;
  })().finally(() => {
    loadingPageFonts.delete(n);
  });
  loadingPageFonts.set(n, promise);
  return promise;
}

/** Returns URLs, font-family names, and exact byte sizes for all 604 V1 page fonts (for offline download UI). */
export async function pageFontUrls(): Promise<PageFontEntry[]> {
  if (!fontManifestPromise) {
    fontManifestPromise = fetchJson<FontManifest>('font-manifest.json');
  }
  const manifest = await fontManifestPromise;
  return manifest.pageSizes.map((bytes, idx) => {
    const page = idx + 1;
    return {
      page,
      url: pageFontUrl(page),
      bytes,
      fontFamily: pageFontFamily(page),
    };
  });
}

/**
 * Returns the ligature input string for `sura_names.woff2` (`font-family: 'surahnames'`).
 * Matches Quran.com's `ChapterIcon` component (`id.padStart(3, '0')`).
 */
export function surahNameGlyph(n: number): string {
  assertSurah(n);
  return pad3(n);
}
