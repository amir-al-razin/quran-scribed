import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { AyahRef, SurahMeta } from '../../types';
import { getWeakWordsForPage } from '../../db';
import {
  BASMALA_HAFS,
  getMushafPage,
  isPageFontReady,
  loadPageFont,
  pageFontFamily,
  pageFontUrl,
  surahNameGlyph,
  type MushafV1Page,
} from '../services';
import { portionName } from '../utils/planText';

/** Quran.com code_v1 line width / font size ratio: 67vh / 4.5vh ≈ 14.8889 */
const V1_WIDTH_RATIO = 14.9;
const V1_LINE_HEIGHT_RATIO = 1.52;
/** After this long without the page's own font, the same words are shown in the plain Hafs font. */
const FONT_PATIENCE = 8000;

/** A word of the page: its place in the ayah, and how the page writes it. */
export interface TappedWord {
  index: number;
  text: string;
}

/** The space a page may use. */
export interface PageRoom {
  width: number;
  height: number;
  desktop: boolean;
}

const pages = new Map<number, MushafV1Page>();

/** A page that was loaded before, without waiting. */
export function loadedPage(n: number): MushafV1Page | null {
  return pages.get(n) ?? null;
}

async function loadPage(n: number): Promise<MushafV1Page> {
  const data = pages.get(n) ?? (await getMushafPage(n));
  pages.set(n, data);
  return data;
}

/** The ayahs on a page, in order. */
export function ayahsOfPage(data: MushafV1Page | null): AyahRef[] {
  const out: AyahRef[] = [];
  for (const line of data?.lines ?? []) {
    if (line.type !== 'text') continue;
    for (const g of line.glyphs) {
      const last = out[out.length - 1];
      if (last?.surah !== g.s || last.ayah !== g.a) out.push({ surah: g.s, ayah: g.a });
    }
  }
  return out;
}

async function weakWordsOf(data: MushafV1Page): Promise<Map<string, 'weak' | 'close'>> {
  const refs: Array<{ surah: number; ayah: number; index: number }> = [];
  for (const line of data.lines) {
    if (line.type !== 'text') continue;
    for (const g of line.glyphs) {
      if (g.t !== 'w') continue;
      for (const index of g.ws && g.ws.length > 0 ? g.ws : [g.w]) refs.push({ surah: g.s, ayah: g.a, index });
    }
  }
  return getWeakWordsForPage(refs);
}

/** Offline, a page font is only asked for when it is saved, so no request fails for nothing. */
async function canTryFont(n: number): Promise<boolean> {
  if (typeof navigator === 'undefined' || navigator.onLine) return true;
  if (typeof caches === 'undefined') return false;
  try {
    const cache = await caches.open('quran-scribed-mushaf-v1-fonts');
    return Boolean(await cache.match(pageFontUrl(n)));
  } catch {
    return false;
  }
}

/** Load the font of a page that may be opened soon. */
export async function preparePage(n: number): Promise<void> {
  if (n < 1 || n > 604) return;
  try {
    await loadPage(n);
    if (await canTryFont(n)) await loadPageFont(n);
  } catch {
    // It is tried again when the page is opened.
  }
}

/** Lines of ordinary height on this page. A surah title is taller. */
function weightOf(data: MushafV1Page | null): number {
  if (!data) return 15;
  const sum = data.lines.reduce(
    (n, l) => n + (l.type === 'surah-header' ? 1.55 : l.type === 'basmala' ? 1.05 : 1.0),
    0
  );
  return Math.max(10, sum);
}

interface MushafPageProps {
  page: number;
  /** The page being read. The ones beside it are ready, but out of sight. */
  current: boolean;
  room: PageRoom;
  surahs: SurahMeta[];
  covered: boolean;
  /** "2:255", the ayah that is chosen or heard. */
  marked: string | null;
  /** "2:255:3", the word that was tapped. */
  markedWord: string | null;
  onWord: (ayah: AyahRef, word: TappedWord | null) => void;
  onLoaded: (page: number) => void;
}

/** One page: its own 15 lines in its own font. Nothing is shown before both are there. */
export const MushafPage = memo(function MushafPage({
  page,
  current,
  room,
  surahs,
  covered,
  marked,
  markedWord,
  onWord,
  onLoaded,
}: MushafPageProps) {
  const [data, setData] = useState<MushafV1Page | null>(() => loadedPage(page));
  const [fontReady, setFontReady] = useState(() => isPageFontReady(page));
  const [plain, setPlain] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [weakMap, setWeakMap] = useState<Map<string, 'weak' | 'close'>>(new Map());
  const [dims, setDims] = useState({ fontSize: 24, lineWidth: 358 });
  const sheetRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let active = true;
    let patience = 0;
    void (async () => {
      let loaded: MushafV1Page;
      try {
        loaded = await loadPage(page);
      } catch {
        if (active) setFailed(true);
        return;
      }
      if (!active) return;
      setFailed(false);
      setData(loaded);
      onLoaded(page);
      void weakWordsOf(loaded).then((weak) => active && setWeakMap(weak));
      if (isPageFontReady(page)) {
        setFontReady(true);
        return;
      }
      patience = window.setTimeout(() => active && setPlain(true), FONT_PATIENCE);
      try {
        if (!(await canTryFont(page))) throw new Error('not saved');
        await loadPageFont(page);
        if (active) setFontReady(true);
      } catch {
        if (active) setPlain(true);
      } finally {
        window.clearTimeout(patience);
      }
    })();
    return () => {
      active = false;
      window.clearTimeout(patience);
    };
  }, [page, attempt, onLoaded]);

  const missing = failed || (plain && !fontReady);
  useEffect(() => {
    if (!missing) return;
    const again = () => setAttempt((n) => n + 1);
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [missing]);

  const shown = data !== null && (fontReady || plain);

  const maxFontByHeight = room.desktop
    ? Math.max(420, room.height - 165) / (weightOf(data) * V1_LINE_HEIGHT_RATIO)
    : Infinity;

  /**
   * Font size and line width from the available width AND height (on desktop), so a 15-line page
   * fits naturally and stretched lines never float apart.
   * Formula follows Quran.com's code_v1 maps: lineWidth ≈ fontSize * 14.9.
   */
  const computeDimensions = useCallback(() => {
    const fontSize = Math.max(16, Math.min(34, room.width / V1_WIDTH_RATIO, maxFontByHeight));
    setDims({
      fontSize: Math.round(fontSize * 10) / 10,
      lineWidth: Math.min(room.width, Math.round(fontSize * V1_WIDTH_RATIO)),
    });
  }, [room.width, maxFontByHeight]);

  useLayoutEffect(computeDimensions, [computeDimensions, shown, fontReady]);

  // Once the page font is there, no justified line may be wider than its column.
  useLayoutEffect(() => {
    if (!fontReady || !shown) return;
    let maxNatural = 0;
    sheetRef.current?.querySelectorAll<HTMLElement>('.mushaf-line').forEach((line) => {
      let sum = 0;
      for (const word of line.children) sum += word.getBoundingClientRect().width;
      maxNatural = Math.max(maxNatural, sum);
    });
    if (maxNatural === 0) return;
    const fitting = Math.floor(((dims.fontSize * (dims.lineWidth - 2)) / maxNatural) * 10) / 10;
    if (maxNatural > dims.lineWidth + 1) {
      const next = Math.max(14, fitting);
      if (next < dims.fontSize - 0.1) setDims((prev) => ({ ...prev, fontSize: next }));
    } else if (maxNatural < dims.lineWidth * 0.94) {
      if (page <= 2) {
        // Pages 1 and 2 hold short centred lines; their letters grow to use the width.
        const target = Math.min(room.desktop ? 52 : 44, maxFontByHeight, fitting);
        if (target > dims.fontSize + 0.2) setDims((prev) => ({ ...prev, fontSize: target }));
      } else {
        // The column is as narrow as the widest line, so short lines are not stretched.
        const tightened = Math.ceil(maxNatural + 4);
        if (tightened < dims.lineWidth - 6) setDims((prev) => ({ ...prev, lineWidth: tightened }));
      }
    }
  }, [fontReady, shown, page, room.desktop, maxFontByHeight, dims.lineWidth, dims.fontSize]);

  const fontFamily = fontReady ? `'${pageFontFamily(page)}', var(--font-ar-hafs)` : 'var(--font-ar-hafs)';

  return (
    <section
      ref={sheetRef}
      className={`mushaf-sheet ${covered ? 'is-covered' : ''}`}
      style={
        {
          '--mushaf-font-size': `${dims.fontSize}px`,
          '--mushaf-line-width': `${dims.lineWidth}px`,
          minHeight: shown ? undefined : `${dims.fontSize * V1_LINE_HEIGHT_RATIO * 15}px`,
        } as CSSProperties
      }
      aria-label={`Mushaf page ${page}`}
      aria-busy={!shown && !failed}
      data-testid={current ? 'mushaf-sheet' : undefined}
      data-page={page}
      data-font-ready={shown && fontReady ? 'true' : 'false'}
    >
      {failed && !data ? (
        <div className="mushaf-wait">
          <p>This page could not be loaded. Check your internet.</p>
          <button type="button" className="btn btn-sm" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </div>
      ) : !shown || !data ? (
        <p className="mushaf-wait is-loading">Loading page {page}...</p>
      ) : (
        <>
          {data.lines.map((line) => {
            if (line.type === 'surah-header') {
              const s = surahs.find((x) => x.n === line.surah);
              return (
                <div
                  key={line.line}
                  className="mushaf-surah-banner"
                  aria-label={s ? `Surah ${s.nameEn}` : `Surah ${line.surah}`}
                >
                  {surahNameGlyph(line.surah)}
                </div>
              );
            }
            if (line.type === 'basmala') {
              return (
                <div key={line.line} className="mushaf-basmala">
                  {BASMALA_HAFS}
                </div>
              );
            }
            return (
              <div
                key={line.line}
                className={`mushaf-line ${line.centered ? 'is-centered' : ''} ${!fontReady ? 'is-fallback' : ''}`}
                style={{ fontFamily }}
                data-line={line.line}
              >
                {line.glyphs.map((glyph, idx) => {
                  let status: 'weak' | 'close' | undefined;
                  if (glyph.t === 'w') {
                    for (const wi of glyph.ws && glyph.ws.length > 0 ? glyph.ws : [glyph.w]) {
                      const st = weakMap.get(`${glyph.s}:${glyph.a}:${wi}`);
                      if (st === 'weak') {
                        status = 'weak';
                        break;
                      }
                      if (st === 'close') status = 'close';
                    }
                  }
                  const accessibleName = covered
                    ? glyph.t === 'e'
                      ? 'Hidden ayah marker'
                      : 'Hidden word'
                    : glyph.t === 'e'
                      ? `End of ayah ${glyph.a}`
                      : glyph.h;
                  const ref = `${glyph.s}:${glyph.a}`;
                  return (
                    <button
                      key={`${ref}:${idx}`}
                      type="button"
                      className={`mushaf-word ${glyph.t === 'e' ? 'is-ayah-end' : ''} ${status === 'weak' ? 'is-weak' : status === 'close' ? 'is-close' : ''} ${marked === ref ? 'is-marked' : ''} ${glyph.t === 'w' && markedWord === `${ref}:${glyph.w}` ? 'is-tapped' : ''}`}
                      data-ayah={ref}
                      onClick={() =>
                        onWord({ surah: glyph.s, ayah: glyph.a }, glyph.t === 'w' ? { index: glyph.w, text: glyph.h } : null)
                      }
                      aria-label={accessibleName}
                      title={portionName(surahs, { surah: glyph.s, from: glyph.a, to: glyph.a })}
                    >
                      {fontReady ? glyph.c : glyph.h}
                    </button>
                  );
                })}
              </div>
            );
          })}
          {!fontReady && (
            <p className="mushaf-plain-note" role="note" data-testid="mushaf-plain-note">
              This page is not saved yet, so it is shown in a plain font. It changes once you have internet.
            </p>
          )}
        </>
      )}
    </section>
  );
});
