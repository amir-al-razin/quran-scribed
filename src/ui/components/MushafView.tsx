import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { ChevronLeft, ChevronRight, Eye, EyeOff, Mic, PenLine, Play, Search, X } from 'lucide-react';
import type { AyahRange, AyahRef, SurahMeta } from '../../types';
import { pageOf, rangesBetween } from '../services';
import { juzOfPage } from '../utils/juz';
import { kindOf, mayStart, pagesTurned } from '../utils/pageSwipe';
import { ayahsText, surahName } from '../utils/planText';
import { remember, useRemembered } from '../utils/viewState';
import { adjust, play, stop, usePlayer } from '../../audio/player';
import { getReciter } from '../../audio/reciters';
import { ayahTitle, PlayButton, PlayerMessage, ReciterSheet, type AudioSettings } from './AyahPlayer';
import { askForMeanings, useMeanings, withoutMeaning } from '../../meanings/store';
import { ayahsOfPage, loadedPage, MushafPage, preparePage, type PageRoom, type TappedWord } from './MushafPage';
import { SurahPickerSheet } from './SurahPickerSheet';

interface MushafViewProps {
  surahs: SurahMeta[];
  onPracticeRange: (range: AyahRange) => void;
  audio: AudioSettings;
  onAudioChange: (patch: Partial<AudioSettings>) => void;
  meaningLang: 'en' | 'bn';
}

const LAST_PAGE_KEY = 'quran-scribe-mushaf-page';
const TIPS_KEY = 'quran-scribe-mushaf-tips';
const OWNER = 'mushaf';
const SLIDE_MS = 220;

/** The page last read, also after closing the app. */
function lastPage(): number {
  try {
    const n = Math.floor(Number(window.localStorage.getItem(LAST_PAGE_KEY)));
    return n >= 1 && n <= 604 ? n : 1;
  } catch {
    return 1;
  }
}

/** Open the mushaf at this ayah the next time it is shown. */
export function showInMushaf(ayah: AyahRef, page: number): void {
  try {
    window.localStorage.setItem(LAST_PAGE_KEY, String(page));
  } catch {
    // Without storage it opens where it was.
  }
  remember('mushaf.selected', ayah);
  remember('mushaf.word', null);
  remember('mushaf.covered', false);
}

/** What the reader has found out already: s = swiping, t = tapping for the buttons. */
function knownTips(): string {
  try {
    return window.localStorage.getItem(TIPS_KEY) ?? '';
  } catch {
    return '';
  }
}

const sameAyah = (a: AyahRef | null, b: AyahRef | null) => a?.surah === b?.surah && a?.ayah === b?.ayah;
const onPage = (page: number, ayah: AyahRef) => ayahsOfPage(loadedPage(page)).some((a) => sameAyah(a, ayah));
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function MushafView({ surahs, onPracticeRange, audio, onAudioChange, meaningLang }: MushafViewProps) {
  const [pageNum, setPageNum] = useState(lastPage);
  const around = useDeferredValue(pageNum);
  /** Goes up when a page has loaded, because its surah names and ayahs are then known. */
  const [, setLoaded] = useState(0);
  const [covered, setCovered] = useRemembered('mushaf.covered', false);
  const [selected, setSelected] = useRemembered<AyahRef | null>('mushaf.selected', null);
  /** The word of the selected ayah that was tapped. */
  const [word, setWord] = useRemembered<TappedWord | null>('mushaf.word', null);
  const [hidden, setHidden] = useState(false);
  const [tips, setTips] = useState(knownTips);
  const [goToOpen, setGoToOpen] = useState(false);
  const [reciterOpen, setReciterOpen] = useState(false);
  const [room, setRoom] = useState<PageRoom | null>(null);
  const player = usePlayer(OWNER);
  const listening = player.status !== 'idle';

  const shellRef = useRef<HTMLDivElement | null>(null);
  const pagerRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef(pageNum);
  const drag = useRef<{ id: number; x: number; y: number; page: boolean; lastX: number; lastT: number; speed: number } | null>(null);
  const sliding = useRef<(() => void) | null>(null);
  const noClickBefore = useRef(0);
  const swipedAt = useRef(0);

  const learnTip = (tip: 's' | 't') => {
    if (tips.includes(tip)) return;
    const next = tips + tip;
    setTips(next);
    try {
      window.localStorage.setItem(TIPS_KEY, next);
    } catch {
      // It is then said again next time.
    }
  };

  useEffect(() => {
    try {
      window.localStorage.setItem(LAST_PAGE_KEY, String(pageNum));
    } catch {
      // Storage may be unavailable; the page is then only kept while reading.
    }
  }, [pageNum]);

  const onLoaded = useCallback((page: number) => {
    setLoaded((n) => n + 1);
    // One page further than the neighbours, for a reader who turns quickly.
    if (page === pageRef.current) void preparePage(page + 2);
  }, []);

  useLayoutEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    const measure = () => {
      const next = {
        width: Math.max(260, shell.clientWidth - 4),
        height: window.innerHeight,
        desktop: window.innerWidth >= 900,
      };
      // On a phone the height does not count, so a moving address bar changes nothing.
      setRoom((r) =>
        r && r.width === next.width && r.desktop === next.desktop && (!next.desktop || r.height === next.height) ? r : next
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(shell);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  /* ---------------- Turning pages ---------------- */

  const shift = (x: number, animate: boolean) => {
    const track = trackRef.current;
    if (!track) return;
    track.style.transition = animate ? `transform ${SLIDE_MS}ms cubic-bezier(0.2, 0.7, 0.3, 1)` : 'none';
    track.style.transform = x === 0 && !animate ? '' : `translate3d(${x}px, 0, 0)`;
  };

  /** Show the pages at the sides. They begin at the top of the screen, also when this one is scrolled. */
  const showBeside = (on: boolean) => {
    const pager = pagerRef.current;
    if (!pager) return;
    pager.classList.toggle('is-moving', on);
    pager.style.setProperty('--lift', on ? `${window.scrollY}px` : '0px');
  };

  // The new page takes the place where it already is, in the same frame.
  useLayoutEffect(() => {
    if (pageRef.current === pageNum) return;
    pageRef.current = pageNum;
    shift(0, false);
    showBeside(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pageNum]);

  const goTo = (page: number) => {
    const next = Math.max(1, Math.min(604, page));
    sliding.current = null;
    if (next === pageRef.current) return;
    setSelected(null);
    setPageNum(next);
  };

  /** Let the page glide to its place: the next one, the one before, or back where it was. */
  const slide = (target: number) => {
    const from = pageRef.current;
    const finish = () => {
      if (sliding.current !== finish) return;
      sliding.current = null;
      if (target === from) {
        shift(0, false);
        showBeside(false);
      } else goTo(target);
    };
    sliding.current = finish;
    if (calm()) {
      finish();
      return;
    }
    showBeside(true);
    // Read once, so the browser glides from here even when nothing was dragged.
    void trackRef.current?.getBoundingClientRect();
    shift(Math.sign(target - from) * (pagerRef.current?.clientWidth ?? 0), true);
    window.setTimeout(finish, SLIDE_MS + 20);
  };

  const readingStarted = () => {
    // Covered pages are uncovered again and again, so then the buttons stay.
    if (!covered && window.innerWidth < 900) setHidden(true);
  };

  const onPointerDown = (e: PointerEvent) => {
    // A new touch is a real one, however soon it comes after a swipe.
    noClickBefore.current = 0;
    if (e.pointerType === 'mouse') return;
    if (!e.isPrimary) {
      if (drag.current?.page) slide(pageRef.current);
      drag.current = null;
      return;
    }
    sliding.current?.();
    if (!mayStart(e.clientX, window.innerWidth)) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, page: false, lastX: e.clientX, lastT: e.timeStamp, speed: 0 };
  };

  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    if (!d.page) {
      const kind = kindOf(dx, e.clientY - d.y);
      if (kind === 'undecided') return;
      if (kind === 'scroll') {
        drag.current = null;
        return;
      }
      d.page = true;
      pagerRef.current?.setPointerCapture?.(e.pointerId);
      showBeside(true);
    }
    const dt = e.timeStamp - d.lastT;
    if (dt > 0) d.speed = (e.clientX - d.lastX) / dt;
    d.lastX = e.clientX;
    d.lastT = e.timeStamp;
    const last = dx > 0 ? pageRef.current === 604 : pageRef.current === 1;
    shift(last ? dx * 0.2 : dx, false);
  };

  const onPointerEnd = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.page) return;
    swipedAt.current = Date.now();
    noClickBefore.current = Date.now() + 400;
    // A finger that rested before it was lifted did not flick.
    const speed = e.timeStamp - d.lastT > 100 ? 0 : d.speed;
    const by = e.type === 'pointerup' ? pagesTurned(d.lastX - d.x, speed, pagerRef.current?.clientWidth ?? 360) : 0;
    const target = pageRef.current + by;
    if (by === 0 || target < 1 || target > 604) {
      slide(pageRef.current);
      return;
    }
    learnTip('s');
    readingStarted();
    slide(target);
  };

  // For about half a second after a flick, Chrome gives no click for a tap anywhere on the screen.
  // Such a tap is passed on here.
  useEffect(() => {
    let touch: { target: Element; x: number; y: number } | null = null;
    const down = (e: globalThis.PointerEvent) => {
      const soon = Date.now() - swipedAt.current < 1200;
      touch = soon && e.isPrimary && e.pointerType === 'touch' && e.target instanceof Element ? { target: e.target, x: e.clientX, y: e.clientY } : null;
    };
    const up = (e: globalThis.PointerEvent) => {
      const t = touch;
      if (!t || Math.hypot(e.clientX - t.x, e.clientY - t.y) > 10) return;
      window.setTimeout(() => {
        // Still set: no click came by itself. A word of the page that has just left is not meant.
        if (touch !== t || !t.target.isConnected || t.target.closest('[inert]')) return;
        t.target.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
      }, 60);
    };
    const click = () => {
      touch = null;
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('click', click, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('click', click, true);
    };
  }, []);

  // Scrolling by hand is reading as well. A page moved by the app is not.
  const readingRef = useRef(readingStarted);
  readingRef.current = readingStarted;
  useEffect(() => {
    let byHand = 0;
    let from = window.scrollY;
    const hand = () => {
      if (Date.now() - byHand > 1500) from = window.scrollY;
      byHand = Date.now();
    };
    const onScroll = () => {
      if (Date.now() - byHand < 1500 && Math.abs(window.scrollY - from) > 24) readingRef.current();
    };
    window.addEventListener('touchmove', hand, { passive: true });
    window.addEventListener('wheel', hand, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('touchmove', hand);
      window.removeEventListener('wheel', hand);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  const goToRef = useRef(goTo);
  goToRef.current = goTo;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') setHidden(false);
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || document.querySelector('.sheet-backdrop')) return;
      if (e.target instanceof Element && e.target.closest('input, select, textarea')) return;
      // As in a mushaf, the next page is on the left.
      if (e.key === 'ArrowLeft') goToRef.current(pageRef.current + 1);
      else if (e.key === 'ArrowRight') goToRef.current(pageRef.current - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onEmptyPlace = (e: MouseEvent) => {
    if ((e.target as Element).closest('button, a')) return;
    if (hidden) {
      learnTip('t');
      setHidden(false);
      setSelected(null);
    } else if (selected) setSelected(null);
    else if (window.innerWidth < 900) setHidden(true);
  };

  /* ---------------- Listening ---------------- */

  // Leaving the mushaf ends the sound.
  useEffect(() => () => stop(OWNER), []);

  const listenFrom = (ayah: AyahRef | undefined) => {
    if (!ayah) return;
    setSelected(null);
    play({
      owner: OWNER,
      ayahs: rangesBetween(ayah, { surah: 114, ayah: 6 }).flatMap((r) =>
        Array.from({ length: r.to - r.from + 1 }, (_, i) => ({ surah: r.surah, ayah: r.from + i }))
      ),
      reciter: audio.reciter,
      speed: audio.audioSpeed,
      repeat: 1,
      titleOf: (a) => ayahTitle(surahs, a),
    });
  };

  // The page follows the sound, unless the reader has turned or scrolled somewhere else.
  const heardRef = useRef<AyahRef | null>(null);
  const heardKey = player.ayah ? `${player.ayah.surah}:${player.ayah.ayah}` : null;
  useEffect(() => {
    const now = player.ayah;
    const before = heardRef.current;
    heardRef.current = now;
    if (!now) return;
    const page = pageRef.current;
    if (!onPage(page, now)) {
      if (!before || !onPage(page, before)) return;
      void pageOf(now).then((next) => {
        if (!sameAyah(heardRef.current, now) || pageRef.current !== page || drag.current || sliding.current) return;
        if (Math.abs(next - page) === 1) slide(next);
        else goTo(next);
      });
      return;
    }
    const bar = shellRef.current?.querySelector('.mushaf-selected-banner')?.getBoundingClientRect().top ?? window.innerHeight;
    const top = 88;
    const place = (a: AyahRef) => {
      const words = trackRef.current?.querySelectorAll<HTMLElement>(`.is-current [data-ayah="${a.surah}:${a.ayah}"]`);
      if (!words?.length) return null;
      const from = words[0]!.getBoundingClientRect().top;
      const to = words[words.length - 1]!.getBoundingClientRect().bottom;
      return { from, to };
    };
    const old = place(before ?? now);
    const here = place(now);
    if (!old || !here || old.to < top || old.from > window.innerHeight) return;
    if (here.from >= top && here.to <= bar - 8) return;
    // The whole ayah above the bar if it fits there, otherwise from its first line.
    const by = here.to - here.from > bar - 8 - top ? here.from - top : Math.min(here.to - bar + 8, here.from - top);
    window.scrollBy({ top: by, behavior: calm() ? 'instant' : 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heardKey]);

  /* ---------------- What is on the page ---------------- */

  const data = loadedPage(pageNum);
  const pageAyahs = ayahsOfPage(data);
  const pageSurahs: number[] = [];
  for (const line of data?.lines ?? []) {
    for (const n of line.type === 'text' ? line.glyphs.map((g) => g.s) : line.type === 'surah-header' ? [line.surah] : []) {
      if (!pageSurahs.includes(n)) pageSurahs.push(n);
    }
  }
  const markedAyah = player.ayah ?? selected;
  const marked = markedAyah ? `${markedAyah.surah}:${markedAyah.ayah}` : null;
  const heardHere = player.ayah !== null && onPage(pageNum, player.ayah);
  // The page being read comes first. The others wait until it is there.
  const mounted = room
    ? [...new Set(data ? [pageNum, around, around + 1, around - 1] : [pageNum])].filter((n) => n >= 1 && n <= 604)
    : [];

  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const wordRef = useRef(word);
  wordRef.current = word;
  // The same word again closes the bar. Another word of the same ayah shows its own meaning.
  const onWord = useCallback(
    (ayah: AyahRef, tapped: TappedWord | null) => {
      const same = sameAyah(selectedRef.current, ayah);
      const close = same && (!tapped || wordRef.current?.index === tapped.index);
      setSelected(close ? null : ayah);
      setWord(close ? null : tapped);
    },
    [setSelected, setWord]
  );
  const tapped = selected ? word : null;
  const meanings = useMeanings(tapped ? selected!.surah : null, tapped ? selected!.ayah : null, meaningLang);
  const meaning = tapped ? meanings.of(tapped.index) : null;
  const markedWord = selected && tapped ? `${selected.surah}:${selected.ayah}:${tapped.index}` : null;

  // A tap also tries again what could not be loaded before.
  useEffect(() => {
    if (markedWord && selectedRef.current) void askForMeanings(selectedRef.current, meaningLang);
  }, [markedWord, meaningLang]);

  // The bar never lies on the word it speaks of.
  useEffect(() => {
    if (!markedWord) return;
    const at = trackRef.current?.querySelector('.is-current .is-tapped')?.getBoundingClientRect();
    const bar = shellRef.current?.querySelector('.mushaf-selected-banner')?.getBoundingClientRect();
    if (at && bar && at.bottom > bar.top - 8 && at.top < bar.bottom) {
      window.scrollBy({ top: at.bottom - bar.top + 8, behavior: calm() ? 'instant' : 'smooth' });
    }
  }, [markedWord, meaning?.text]);

  const tip = hidden
    ? tips.includes('t')
      ? null
      : 'Tap an empty place to see the buttons again.'
    : tips.includes('s')
      ? null
      : 'Swipe right for the next page.';

  const nameOf = (a: AyahRef) => (
    <span className="mushaf-banner-name">
      <strong>{surahName(surahs, a.surah)}</strong>
      <span className="tabular">{ayahsText({ from: a.ayah, to: a.ayah })}</span>
    </span>
  );

  return (
    <div ref={shellRef} className={`mushaf-shell ${hidden ? 'is-reading' : ''}`}>
      <h1 className="sr-only">Mushaf</h1>
      <div className="mushaf-top">
        <p className="mushaf-meta-line tabular" data-testid="mushaf-meta" role="status">
          <span className="mushaf-meta-names">{pageSurahs.map((n) => surahName(surahs, n)).join(' · ')}</span>
          <span>Juz {juzOfPage(pageNum)}</span>
          <span aria-hidden="true">·</span>
          <span>Page {pageNum}</span>
        </p>

        <div className="mushaf-controls" role="toolbar" aria-label="Mushaf controls" data-testid="mushaf-controls">
          <button
            type="button"
            className="btn btn-icon mushaf-arrow"
            onClick={() => goTo(pageNum + 1)}
            disabled={pageNum >= 604}
            aria-label="Next page"
            title="Next page"
          >
            <ChevronLeft size={18} strokeWidth={1.6} aria-hidden="true" />
          </button>
          <button type="button" className="btn" onClick={() => setGoToOpen(true)} data-testid="mushaf-goto-btn" aria-label="Go to a surah, page or juz">
            <Search size={16} strokeWidth={1.6} aria-hidden="true" />
            <span>Go to</span>
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => listenFrom(pageAyahs[0])}
            disabled={!data || heardHere}
            aria-label="Listen from this page"
            data-testid="mushaf-listen-page"
          >
            <Play size={16} strokeWidth={1.8} aria-hidden="true" />
            <span>Listen</span>
          </button>
          <button
            type="button"
            className={`btn ${covered ? 'btn-primary' : ''}`}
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
          <button
            type="button"
            className="btn btn-icon mushaf-arrow"
            onClick={() => goTo(pageNum - 1)}
            disabled={pageNum <= 1}
            aria-label="Previous page"
            title="Previous page"
          >
            <ChevronRight size={18} strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>
        {hidden && (
          <button type="button" className="sr-only" onClick={() => setHidden(false)}>
            Show the buttons
          </button>
        )}
      </div>

      <div
        className="mushaf-area"
        data-testid="mushaf-area"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={(e) => {
          if (Date.now() >= noClickBefore.current) return;
          e.stopPropagation();
          e.preventDefault();
        }}
        onClick={onEmptyPlace}
      >
        <div ref={pagerRef} className="mushaf-pager">
          <div ref={trackRef} className="mushaf-track">
            {mounted.map((n) => {
              const side = n === pageNum ? 'is-current' : n > pageNum ? 'is-next' : 'is-previous';
              return (
                <div
                  key={n}
                  className={`mushaf-place ${side} ${Math.abs(n - pageNum) > 1 ? 'is-far' : ''}`}
                  inert={n !== pageNum}
                >
                  <MushafPage
                    page={n}
                    current={n === pageNum}
                    room={room!}
                    surahs={surahs}
                    covered={covered}
                    marked={marked}
                    markedWord={markedWord}
                    onWord={onWord}
                    onLoaded={onLoaded}
                  />
                </div>
              );
            })}
          </div>
        </div>
        {tip && (
          <p className="mushaf-tip" data-testid="mushaf-tip">
            {tip}
          </p>
        )}
      </div>

      {selected ? (
        <div className="mushaf-selected-banner" data-testid="mushaf-selected">
          {tapped && (
            <p className="mushaf-banner-word" role="status" data-testid="mushaf-word">
              {/* On a covered page the word itself stays hidden; its meaning is the clue. */}
              {!covered && (
                <bdi className="mushaf-banner-arabic" dir="rtl" lang="ar">
                  {tapped.text}
                </bdi>
              )}
              {meaning ? (
                <span className="mushaf-banner-meaning" lang={meaningLang} dir="auto" translate="no" data-testid="mushaf-meaning">
                  {meaning.text}
                </span>
              ) : (
                <span className="word-bubble-note" data-testid="mushaf-meaning-missing">
                  {withoutMeaning(meanings.status)}
                </span>
              )}
            </p>
          )}
          {nameOf(selected)}
          <span className="mushaf-banner-actions">
            <button type="button" className="btn btn-sm" data-testid="mushaf-listen-ayah" onClick={() => listenFrom(selected)}>
              <Play size={15} strokeWidth={1.8} aria-hidden="true" />
              <span>Listen</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => {
                setSelected(null);
                onPracticeRange({ surah: selected.surah, from: selected.ayah, to: selected.ayah });
              }}
            >
              <PenLine size={15} strokeWidth={1.6} aria-hidden="true" />
              <span>Practise</span>
            </button>
          </span>
        </div>
      ) : listening && player.ayah ? (
        <div className="mushaf-selected-banner" role="group" aria-label="Listening" data-testid="mushaf-player">
          {heardHere ? (
            nameOf(player.ayah)
          ) : (
            <button
              type="button"
              className="mushaf-banner-back"
              onClick={() => player.ayah && void pageOf(player.ayah).then(goTo)}
              data-testid="mushaf-back-to-sound"
              aria-label={`Go to the page being read: ${ayahTitle(surahs, player.ayah)}`}
            >
              {nameOf(player.ayah)}
            </button>
          )}
          <span className="mushaf-banner-actions">
            <button
              type="button"
              className="btn btn-quiet btn-icon btn-sm"
              onClick={() => setReciterOpen(true)}
              aria-label={`Reciter: ${getReciter(audio.reciter).name}. Press to change.`}
              data-testid="player-reciter"
            >
              <Mic size={17} strokeWidth={1.6} aria-hidden="true" />
            </button>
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
        open={goToOpen}
        title="Go to"
        surahs={surahs}
        currentSurah={pageSurahs[0] ?? null}
        onClose={() => setGoToOpen(false)}
        onSelect={(s) => goTo(s.startPage)}
        onSelectPage={goTo}
      />
    </div>
  );
}
