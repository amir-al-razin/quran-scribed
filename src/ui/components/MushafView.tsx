import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Eye, EyeOff, Mic, PenLine, Play, X } from 'lucide-react';
import type { AyahRange, AyahRef, SurahMeta } from '../../types';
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
import { juzOfPage } from '../utils/juz';
import { useRemembered } from '../utils/viewState';
import { adjust, play, stop, usePlayer } from '../../audio/player';
import { getReciter } from '../../audio/reciters';
import { ayahTitle, PlayButton, PlayerMessage, ReciterSheet, type AudioSettings } from './AyahPlayer';
import { SurahPickerSheet } from './SurahPickerSheet';

interface MushafViewProps {
  surahs: SurahMeta[];
  onPracticeRange: (range: AyahRange) => void;
  audio: AudioSettings;
  onAudioChange: (patch: Partial<AudioSettings>) => void;
}

const LAST_PAGE_KEY = 'quran-scribe-mushaf-page';

/** The page last read, also after closing the app. */
function lastPage(): number {
  try {
    const n = Math.floor(Number(window.localStorage.getItem(LAST_PAGE_KEY)));
    return n >= 1 && n <= 604 ? n : 1;
  } catch {
    return 1;
  }
}

/** Quran.com code_v1 line width / font size ratio: 67vh / 4.5vh ≈ 14.8889 */
const V1_WIDTH_RATIO = 14.9;
const V1_LINE_HEIGHT_RATIO = 1.52;

const OWNER = 'mushaf';

export function MushafView({ surahs, onPracticeRange, audio, onAudioChange }: MushafViewProps) {
  const [pageNum, setPageNum] = useState(lastPage);
  const [pageData, setPageData] = useState<MushafV1Page | null>(null);
  const [weakMap, setWeakMap] = useState<Map<string, 'weak' | 'close'>>(new Map());
  const [fontReady, setFontReady] = useState(false);
  const [covered, setCovered] = useRemembered('mushaf.covered', false);
  const [selectedAyah, setSelectedAyah] = useState<{ surah: number; ayah: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [reciterOpen, setReciterOpen] = useState(false);
  const player = usePlayer(OWNER);
  const listening = player.status !== 'idle';
  const [dims, setDims] = useState<{ fontSize: number; lineWidth: number }>({
    fontSize: 24,
    lineWidth: 358,
  });

  const shellRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(LAST_PAGE_KEY, String(pageNum));
    } catch {
      // Storage may be unavailable; the page is then only kept while reading.
    }
  }, [pageNum]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setSelectedAyah(null);
    setFontReady(isPageFontReady(pageNum));

    (async () => {
      const data = await getMushafPage(pageNum);
      const refs: Array<{ surah: number; ayah: number; index: number }> = [];
      for (const line of data.lines) {
        if (line.type === 'text') {
          for (const g of line.glyphs) {
            if (g.t === 'w') {
              const indices = g.ws && g.ws.length > 0 ? g.ws : [g.w];
              for (const wi of indices) {
                refs.push({ surah: g.s, ayah: g.a, index: wi });
              }
            }
          }
        }
      }
      const weak = await getWeakWordsForPage(refs);
      if (!active) return;
      setPageData(data);
      setWeakMap(weak);
      setLoading(false);

      // Load V1 page font for current page, then preload neighbours.
      // Offline, only attempt a page font when it is already in the offline cache,
      // so the Hafs fallback appears without a failed network request.
      const canTryFont = async (n: number): Promise<boolean> => {
        if (typeof navigator === 'undefined' || navigator.onLine) return true;
        if (typeof caches === 'undefined') return false;
        try {
          const cache = await caches.open('quran-scribed-mushaf-v1-fonts');
          return Boolean(await cache.match(pageFontUrl(n)));
        } catch {
          return false;
        }
      };

      try {
        if (await canTryFont(pageNum)) {
          await loadPageFont(pageNum);
          if (!active) return;
          setFontReady(true);
          const neighbors = [pageNum + 1, pageNum - 1].filter((n) => n >= 1 && n <= 604);
          for (const n of neighbors) {
            if (await canTryFont(n)) {
              void loadPageFont(n).catch(() => {
                // Best-effort neighbor preload.
              });
            }
          }
        }
      } catch {
        // Fallback Hafs text stays visible if font cannot load.
      }
    })();

    return () => {
      active = false;
    };
  }, [pageNum]);

  // Turning the page or leaving the mushaf ends the sound.
  useEffect(() => () => stop(OWNER), [pageNum]);

  // Keep the playing ayah in view, unless the reader has scrolled somewhere else.
  const lastPlayingRef = useRef<string | null>(null);
  const playingKey = player.ayah ? `${player.ayah.surah}:${player.ayah.ayah}` : null;
  useEffect(() => {
    const inView = (k: string | null) => {
      const el = k ? sheetRef.current?.querySelector<HTMLElement>(`[data-ayah="${k}"]`) : null;
      if (!el) return null;
      const box = el.getBoundingClientRect();
      return { el, visible: box.bottom > 60 && box.top < window.innerHeight - 160 };
    };
    const before = inView(lastPlayingRef.current);
    const current = inView(playingKey);
    lastPlayingRef.current = playingKey;
    if (before?.visible && current && !current.visible) {
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      current.el.scrollIntoView({ block: 'center', behavior: calm ? 'instant' : 'smooth' });
    }
  }, [playingKey]);

  /**
   * Compute font size & line width from available width AND height (on desktop)
   * so a 15-line page fits naturally and stretched lines never float apart.
   * Formula follows Quran.com's code_v1 maps: lineWidth ≈ fontSize * 14.9.
   */
  const computeDimensions = useCallback(() => {
    const shell = shellRef.current;
    if (!shell) return;
    const availW = Math.max(260, shell.clientWidth - 4);
    const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
    const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 900;

    // Limit by width using Quran.com's ~14.9 ratio.
    const fontByWidth = availW / V1_WIDTH_RATIO;

    // On desktop, also limit by height so a 15-line page (including taller surah headers on p.604) fits cleanly.
    const weightedLines = pageData
      ? pageData.lines.reduce((sum, l) => sum + (l.type === 'surah-header' ? 1.55 : l.type === 'basmala' ? 1.05 : 1.0), 0)
      : 15;
    const maxSheetHeight = isDesktop ? Math.max(420, vh - 165) : 9999;
    const fontByHeight = maxSheetHeight / (Math.max(10, weightedLines) * V1_LINE_HEIGHT_RATIO);

    const fontSize = Math.max(16, Math.min(34, fontByWidth, fontByHeight));
    const lineWidth = Math.min(availW, Math.round(fontSize * V1_WIDTH_RATIO));

    setDims({
      fontSize: Math.round(fontSize * 10) / 10,
      lineWidth,
    });
  }, [pageData]);

  useLayoutEffect(() => {
    computeDimensions();
  }, [computeDimensions, loading, fontReady]);

  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    const ro = new ResizeObserver(() => computeDimensions());
    ro.observe(shell);
    window.addEventListener('resize', computeDimensions);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', computeDimensions);
    };
  }, [computeDimensions]);

  // After V1 font is ready, ensure no justified line overflows its column width.
  useLayoutEffect(() => {
    if (!fontReady || loading || !pageData) return;
    const sheet = sheetRef.current;
    if (!sheet) return;
    const lines = sheet.querySelectorAll<HTMLElement>('.mushaf-line');
    let maxNatural = 0;
    lines.forEach((line) => {
      // Measure sum of child glyph widths (natural unstretched line width)
      let sum = 0;
      const children = line.children;
      for (let i = 0; i < children.length; i += 1) {
        sum += (children[i] as HTMLElement).getBoundingClientRect().width;
      }
      if (sum > maxNatural) maxNatural = sum;
    });
    if (maxNatural > dims.lineWidth + 1 && dims.lineWidth > 0) {
      const ratio = (dims.lineWidth - 2) / maxNatural;
      const nextFont = Math.max(14, Math.floor(dims.fontSize * ratio * 10) / 10);
      if (nextFont < dims.fontSize - 0.1) {
        setDims((prev) => ({ ...prev, fontSize: nextFont }));
      }
    } else if (maxNatural > 0 && maxNatural < dims.lineWidth * 0.94) {
      if (pageNum <= 2) {
        // Pages 1 and 2 contain centred short lines; scale the font so they use the width.
        const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
        const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 900;
        const weightedLines = pageData
          ? pageData.lines.reduce(
              (sum, l) => sum + (l.type === 'surah-header' ? 1.55 : l.type === 'basmala' ? 1.05 : 1.0),
              0
            )
          : 15;
        const maxSheetHeight = isDesktop ? Math.max(420, vh - 165) : 9999;
        const maxFontByHeight = maxSheetHeight / (Math.max(10, weightedLines) * V1_LINE_HEIGHT_RATIO);
        const cap = isDesktop ? 52 : 44;
        const ratio = (dims.lineWidth - 2) / maxNatural;
        const target = Math.min(
          cap,
          maxFontByHeight,
          Math.floor(dims.fontSize * ratio * 10) / 10
        );
        if (target > dims.fontSize + 0.2) {
          setDims((prev) => ({ ...prev, fontSize: target }));
        }
      } else {
        // Tighten column width to match the page's natural widest line so short lines don't stretch
        const tightened = Math.ceil(maxNatural + 4);
        if (tightened < dims.lineWidth - 6) {
          setDims((prev) => ({ ...prev, lineWidth: tightened }));
        }
      }
    }
  }, [fontReady, loading, pageData, dims.lineWidth, dims.fontSize]);

  const changePage = (next: number) => {
    setPageNum(Math.max(1, Math.min(604, Math.floor(next) || 1)));
  };

  const pageAyahs: AyahRef[] = [];
  for (const line of pageData?.lines ?? []) {
    if (line.type !== 'text') continue;
    for (const g of line.glyphs) {
      const last = pageAyahs[pageAyahs.length - 1];
      if (last?.surah !== g.s || last.ayah !== g.a) pageAyahs.push({ surah: g.s, ayah: g.a });
    }
  }

  const listenFrom = (start: number) => {
    setSelectedAyah(null);
    play({
      owner: OWNER,
      ayahs: pageAyahs.slice(start),
      reciter: audio.reciter,
      speed: audio.audioSpeed,
      repeat: 1,
      titleOf: (a) => ayahTitle(surahs, a),
    });
  };

  const marked = player.ayah ?? selectedAyah;

  const weakCount = Array.from(weakMap.values()).filter((v) => v === 'weak').length;
  const pageSurahNums = (() => {
    if (!pageData) return [] as number[];
    const nums: number[] = [];
    for (const line of pageData.lines) {
      if (line.type === 'surah-header') {
        if (!nums.includes(line.surah)) nums.push(line.surah);
      } else if (line.type === 'text') {
        for (const g of line.glyphs) {
          if (!nums.includes(g.s)) nums.push(g.s);
        }
      }
    }
    return nums;
  })();
  const currentSurahNum = pageSurahNums[0] ?? null;
  const currentSurah = surahs.find((s) => s.n === currentSurahNum) ?? null;
  const pageSurahNames = pageSurahNums
    .map((n) => surahs.find((s) => s.n === n)?.nameEn ?? `Surah ${n}`)
    .join(' · ');
  const juz = juzOfPage(pageNum);

  const fontFamily = fontReady ? `'${pageFontFamily(pageNum)}', var(--font-ar-hafs)` : 'var(--font-ar-hafs)';

  return (
    <div ref={shellRef} className="mushaf-shell">
      <div className="mushaf-controls" role="toolbar" aria-label="Mushaf controls">
        <button
          type="button"
          className="btn btn-sm btn-icon"
          onClick={() => changePage(pageNum - 1)}
          disabled={pageNum <= 1}
          aria-label="Previous page"
        >
          <ChevronLeft size={18} strokeWidth={1.6} aria-hidden="true" />
        </button>
        <input
          type="number"
          className="input tabular mushaf-page-input"
          min={1}
          max={604}
          value={pageNum}
          onChange={(e) => changePage(Number(e.target.value))}
          aria-label="Page number"
        />
        <button
          type="button"
          className="btn btn-sm btn-icon"
          onClick={() => changePage(pageNum + 1)}
          disabled={pageNum >= 604}
          aria-label="Next page"
        >
          <ChevronRight size={18} strokeWidth={1.6} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="btn btn-sm mushaf-surah-btn"
          onClick={() => setPickerOpen(true)}
          aria-label="Choose surah"
          data-testid="mushaf-surah-picker-btn"
        >
          <span>
            {currentSurah && <span className="mushaf-surah-num">{currentSurah.n}. </span>}
            {currentSurah?.nameEn ?? 'Surah'}
          </span>
          <ChevronDown size={15} strokeWidth={1.6} aria-hidden="true" />
        </button>

        <button
          type="button"
          className={`btn btn-sm mushaf-hide-btn ${covered ? 'btn-primary' : ''}`}
          onClick={() => setCovered(!covered)}
          aria-pressed={covered}
          aria-label={covered ? 'Uncover page' : 'Cover page for recall'}
          title={covered ? 'Uncover page' : 'Cover for recall'}
        >
          {covered ? (
            <Eye size={16} strokeWidth={1.6} aria-hidden="true" />
          ) : (
            <EyeOff size={16} strokeWidth={1.6} aria-hidden="true" />
          )}
          <span>{covered ? 'Show' : 'Hide'}</span>
        </button>
      </div>

      <div className="mushaf-meta-line tabular" data-testid="mushaf-meta">
        <span>{pageSurahNames || 'Surah'}</span>
        <span aria-hidden="true">·</span>
        <span>Juz {juz}</span>
        <span aria-hidden="true">·</span>
        <span>Page {pageNum}</span>
        {weakCount > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span>{weakCount} weak {weakCount === 1 ? 'word' : 'words'}</span>
          </>
        )}
      </div>

      <section
        ref={sheetRef}
        className={`mushaf-sheet ${covered ? 'is-covered' : ''}`}
        style={
          {
            '--mushaf-font-size': `${dims.fontSize}px`,
            '--mushaf-line-width': `${dims.lineWidth}px`,
          } as React.CSSProperties
        }
        aria-label={`Mushaf page ${pageNum}`}
        data-testid="mushaf-sheet"
        data-font-ready={fontReady ? 'true' : 'false'}
      >
        {loading || !pageData ? (
          <p className="muted" style={{ margin: 'auto', fontSize: '0.875rem' }}>
            Loading page {pageNum}...
          </p>
        ) : (
          pageData.lines.map((line) => {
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
                    const indices = glyph.ws && glyph.ws.length > 0 ? glyph.ws : [glyph.w];
                    for (const wi of indices) {
                      const st = weakMap.get(`${glyph.s}:${glyph.a}:${wi}`);
                      if (st === 'weak') {
                        status = 'weak';
                        break;
                      }
                      if (st === 'close') status = 'close';
                    }
                  }
                  const text = fontReady ? glyph.c : glyph.h;
                  const accessibleName = covered
                    ? glyph.t === 'e'
                      ? 'Hidden ayah marker'
                      : 'Hidden word'
                    : glyph.t === 'e'
                      ? `End of ayah ${glyph.a}`
                      : glyph.h;
                  return (
                    <button
                      key={`${glyph.s}:${glyph.a}:${idx}`}
                      type="button"
                      className={`mushaf-word ${glyph.t === 'e' ? 'is-ayah-end' : ''} ${status === 'weak' ? 'is-weak' : status === 'close' ? 'is-close' : ''} ${marked?.surah === glyph.s && marked.ayah === glyph.a ? 'is-marked' : ''}`}
                      data-ayah={`${glyph.s}:${glyph.a}`}
                      onClick={() =>
                        setSelectedAyah(
                          listening && selectedAyah?.surah === glyph.s && selectedAyah.ayah === glyph.a
                            ? null
                            : { surah: glyph.s, ayah: glyph.a }
                        )
                      }
                      aria-label={accessibleName}
                      title={`${glyph.s}:${glyph.a}`}
                    >
                      {text}
                    </button>
                  );
                })}
              </div>
            );
          })
        )}
      </section>

      {!listening && !loading && (
        <button
          type="button"
          className="btn btn-quiet btn-sm mushaf-listen-page"
          onClick={() => listenFrom(0)}
          data-testid="mushaf-listen-page"
        >
          <Play size={15} strokeWidth={1.8} aria-hidden="true" />
          <span>Listen to this page</span>
        </button>
      )}

      {selectedAyah ? (
        <div className="mushaf-selected-banner" data-testid="mushaf-selected">
          <span style={{ fontSize: '0.875rem' }}>
            Ayah <strong className="tabular">{selectedAyah.surah}:{selectedAyah.ayah}</strong>
          </span>
          <span className="mushaf-banner-actions">
            <button
              type="button"
              className="btn btn-sm"
              data-testid="mushaf-listen-ayah"
              onClick={() =>
                listenFrom(
                  Math.max(0, pageAyahs.findIndex((a) => a.surah === selectedAyah.surah && a.ayah === selectedAyah.ayah))
                )
              }
            >
              <Play size={15} strokeWidth={1.8} aria-hidden="true" />
              <span>Listen</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() =>
                onPracticeRange({
                  surah: selectedAyah.surah,
                  from: selectedAyah.ayah,
                  to: selectedAyah.ayah,
                })
              }
            >
              <PenLine size={15} strokeWidth={1.6} aria-hidden="true" />
              <span>Practise</span>
            </button>
          </span>
        </div>
      ) : listening && player.ayah ? (
        <div className="mushaf-selected-banner" role="group" aria-label="Listening" data-testid="mushaf-player">
          <span className="mushaf-banner-now">
            <strong className="tabular">{player.ayah.surah}:{player.ayah.ayah}</strong>
            <button
              type="button"
              className="player-option"
              onClick={() => setReciterOpen(true)}
              aria-label={`Reciter: ${getReciter(audio.reciter).name}. Press to change.`}
              data-testid="player-reciter"
            >
              <Mic size={14} strokeWidth={1.8} aria-hidden="true" />
              <span>{getReciter(audio.reciter).short}</span>
            </button>
          </span>
          <span className="mushaf-banner-actions">
            <PlayButton state={player} onPlay={() => {}} className="btn btn-sm" />
            <button
              type="button"
              className="btn btn-quiet btn-icon btn-sm"
              onClick={() => stop(OWNER)}
              aria-label="Stop listening"
              data-testid="mushaf-stop"
            >
              <X size={18} strokeWidth={1.6} aria-hidden="true" />
            </button>
          </span>
          <PlayerMessage state={player} />
        </div>
      ) : null}

      <footer
        className="mushaf-footer"
        style={{ width: `${dims.lineWidth}px`, maxWidth: '100%' }}
      >
        <span className="tabular">{pageNum}</span>
      </footer>

      <ReciterSheet
        open={reciterOpen}
        settings={audio}
        showRepeat={false}
        onChange={(patch) => {
          adjust({
            ...(patch.reciter ? { reciter: patch.reciter } : {}),
            ...(patch.audioSpeed ? { speed: patch.audioSpeed } : {}),
          });
          onAudioChange(patch);
        }}
        onClose={() => setReciterOpen(false)}
      />

      <SurahPickerSheet
        open={pickerOpen}
        surahs={surahs}
        currentSurah={currentSurahNum}
        onClose={() => setPickerOpen(false)}
        onSelect={(s) => changePage(s.startPage)}
      />
    </div>
  );
}
