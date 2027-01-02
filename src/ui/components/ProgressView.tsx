import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { ArrowRight, ChevronRight } from 'lucide-react';
import type { Attempt, AyahRef, SurahMeta } from '../../types';
import type { CueLanguage } from '../../db';
import { ENOUGH_AYAHS, quranMap, remembered, STRONG_DAYS, type LearningCard, type SurahMap } from '../services';
import { countOf, surahName } from '../utils/planText';
import { recall, remember } from '../utils/viewState';
import { PracticeTotals } from './PracticeTotals';

interface ProgressViewProps {
  surahs: SurahMeta[];
  attempts: Attempt[];
  cards: LearningCard[];
  /** Ayahs with unfinished work, see ayahKey. */
  begun: ReadonlySet<number>;
  /** Portions that wait for a day with more room, by id. */
  waiting: ReadonlySet<string>;
  longestWait: number;
  startLabel: string;
  onStart: () => void;
  onOpenSurah: (surah: number) => void;
  translation: CueLanguage;
  onOpenMushaf: (ayah: AyahRef, page: number) => void;
}

const SHOWN = 4;

/**
 * Most people begin with the short surahs, so the map starts there and the first ayah learned is seen
 * at once. For someone who began in the first half of the surahs it starts at Al-Fatihah.
 */
function startsAtFatihah(cards: LearningCard[], attempts: Attempt[]): boolean {
  let at = Infinity;
  let surah = 114;
  const see = (s: number, when: number) => {
    // Everybody learns Al-Fatihah, so it says nothing about where someone began.
    if (s !== 1 && when < at) [at, surah] = [when, s];
  };
  for (const a of attempts) see(a.range.surah, a.at);
  for (const c of cards) see(c.range.surah, c.createdAt ?? c.lastReviewAt ?? Infinity);
  return surah <= 57;
}

/** Compact visual progression strip for learned stages, plus optional Started / Due chips when present. */
export function MapKey({
  longestWait,
  learned = true,
  started = false,
  due = false,
  pips = false,
}: {
  longestWait: number;
  learned?: boolean;
  started?: boolean;
  due?: boolean;
  /** Show bottom pips on Growing and Steady swatches (used on Surah ayah squares, omitted on the stacked Quran map). */
  pips?: boolean;
}) {
  const days = Math.min(STRONG_DAYS, longestWait);
  if (!learned && !started && !due) return null;
  const strongNote = days === 14 ? '2 weeks+' : `${days}d+`;
  return (
    <div className={`map-key${pips ? ' has-pips' : ''}`} role="note" aria-label="What the squares mean" data-testid="map-key">
      {learned && (
        <span className="map-key-strip">
          <span className="map-swatch is-fresh" aria-hidden="true" />
          <span className="map-key-end">Fresh</span>
          <span className="map-key-arrow" aria-hidden="true">→</span>
          <span className="map-swatch is-growing" aria-hidden="true" />
          <span className="sr-only">Growing,</span>
          <span className="map-key-arrow" aria-hidden="true">→</span>
          <span className="map-swatch is-steady" aria-hidden="true" />
          <span className="sr-only">Steady,</span>
          <span className="map-key-arrow" aria-hidden="true">→</span>
          <span className="map-swatch is-strong" aria-hidden="true" />
          <span className="map-key-end">Strong ({strongNote})</span>
        </span>
      )}
      {started && (
        <span className="map-key-chip">
          <span className="map-swatch is-started" aria-hidden="true" />
          Started
        </span>
      )}
      {due && (
        <span className="map-key-chip">
          <span className="map-swatch is-due" aria-hidden="true" />
          Due now
        </span>
      )}
    </div>
  );
}

/** How much of the square is filled. One ayah always shows, and a full square means every ayah. */
function filled(count: number, total: number): string {
  if (count === 0) return '0%';
  if (count === total) return '100%';
  return `${Math.min(92, Math.max(10, (count / total) * 100)).toFixed(1)}%`;
}

function describe(s: SurahMap, name: string): string {
  const parts =
    s.learned > 0 ? [`${s.learned} of ${countOf(s.total, 'ayah')} learned`] : s.started > 0 ? [] : ['not started'];
  if (s.started > 0) parts.push(`${s.started} started`);
  if (s.strong > 0) parts.push(`${s.strong} strong`);
  if (s.steady > 0) parts.push(`${s.steady} steady`);
  if (s.growing > 0) parts.push(`${s.growing} growing`);
  if (s.dueCount > 0) parts.push(`${s.dueCount} due now`);
  return `${name}: ${parts.join(', ')}`;
}

export function ProgressView({ surahs, attempts, cards, begun, waiting, longestWait, startLabel, onStart, onOpenSurah, translation, onOpenMushaf }: ProgressViewProps) {
  // Counting again every minute is enough for what becomes due.
  const minute = Math.floor(Date.now() / 60_000);
  const map = useMemo(
    () => quranMap(cards, attempts, Date.now(), longestWait, begun, waiting),
    [cards, attempts, minute, longestWait, begun, waiting]
  );
  const shown = useMemo(() => (startsAtFatihah(cards, attempts) ? map : [...map].reverse()), [map, cards, attempts]);
  const started = map.filter((s) => s.learned > 0 || s.started > 0).sort((a, b) => b.lastPractised - a.lastPractised || a.surah - b.surah);
  const learned = started.reduce((sum, s) => sum + s.learned, 0);
  /** Only what enough ayahs can tell. */
  const kept = useMemo(() => {
    const { week, month } = remembered(attempts);
    return [
      { id: 'week', name: 'Still remembered after a week', ...week },
      { id: 'month', name: 'Still remembered after a month', ...month },
    ].filter((k) => k.ayahs >= ENOUGH_AYAHS);
  }, [attempts]);
  const [showAll, setShowAll] = useState(() => recall('progress.all', false));
  const [focusable, setFocusable] = useState(() => recall('progress.surah', started[0]?.surah ?? shown[0]!.surah));
  const gridRef = useRef<HTMLUListElement | null>(null);

  // Tab reaches the map once; the arrow keys move inside it.
  const onKeyDown = (e: KeyboardEvent) => {
    const grid = gridRef.current;
    if (!grid) return;
    const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[e.key];
    if (!by) return;
    e.preventDefault();
    const next = shown[shown.findIndex((s) => s.surah === focusable) + by]?.surah;
    if (!next) return;
    setFocusable(next);
    grid.querySelector<HTMLElement>(`[data-surah="${next}"]`)?.focus();
  };

  return (
    <div className="progress-screen">
      <h1 className="sr-only">Progress</h1>

      {learned === 0 ? (
        <div className="progress-empty">
          <p className="progress-line" data-testid="progress-line">
            {started.length > 0
              ? 'Nothing learned yet. A square fills when you write its ayahs from memory.'
              : 'This is the whole Quran, one square for each surah. They fill in as you learn.'}
          </p>
          <button type="button" className="btn btn-primary" onClick={onStart} data-testid="progress-start">
            <span>{startLabel}</span>
            <ArrowRight size={16} strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="progress-head">
          <p className="progress-line tabular" data-testid="progress-line">
            {countOf(learned, 'ayah')} learned, {countOf(started.length, 'surah')} started
          </p>
          {kept.length > 0 && (
            <ul className="kept-lines tabular" data-testid="remembered">
              {kept.map((k) => (
                <li key={k.id} data-testid={`remembered-${k.id}`}>
                  {k.name}: <strong>{k.well} of {k.ayahs}</strong> ayahs
                </li>
              ))}
            </ul>
          )}
          <MapKey longestWait={longestWait} started={started.some((s) => s.learned === 0)} />
        </div>
      )}

      <ul className="quran-map" ref={gridRef} aria-label="Map of the Quran" data-testid="quran-map" onKeyDown={onKeyDown}>
        {shown.map((s) => (
          <li key={s.surah}>
            <button
              type="button"
              className={`map-cell ${s.learned === 0 ? (s.started > 0 ? 'is-begun' : 'is-empty') : s.strong === s.total ? 'is-full' : ''}`}
              data-surah={s.surah}
              data-testid={`map-surah-${s.surah}`}
              tabIndex={s.surah === focusable ? 0 : -1}
              aria-label={describe(s, surahName(surahs, s.surah))}
              onClick={() => onOpenSurah(s.surah)}
              onFocus={() => setFocusable(s.surah)}
              style={
                {
                  '--learned': filled(s.learned, s.total),
                  '--growing': filled(s.growing + s.steady + s.strong, s.total),
                  '--steady': filled(s.steady + s.strong, s.total),
                  '--strong': filled(s.strong, s.total),
                } as CSSProperties
              }
            >
              <span className="map-square" aria-hidden="true">
                {s.learned > 0 && <span className="map-fresh" />}
                {s.growing + s.steady + s.strong > 0 && <span className="map-growing" />}
                {s.steady + s.strong > 0 && <span className="map-steady" />}
                {s.strong > 0 && <span className="map-strong" />}
                <span className="map-number tabular">{s.surah}</span>
              </span>
              <span className="map-name" aria-hidden="true">
                {surahName(surahs, s.surah)}
              </span>
            </button>
          </li>
        ))}
      </ul>

      {started.length > 0 && (
        <section className="section-block" aria-label="Surahs you started">
          <h2 className="section-heading">Surahs you started</h2>
          <ul className="list-clean">
            {(showAll ? started : started.slice(0, SHOWN)).map((s) => (
              <li key={s.surah}>
                <button type="button" className="portion-row" onClick={() => onOpenSurah(s.surah)} data-testid={`started-${s.surah}`}>
                  <span className="portion-row-name">{surahName(surahs, s.surah)}</span>
                  <span className="portion-row-when tabular">
                    {s.learned === 0 ? 'Started' : s.learned === s.total ? `All ${s.total} ayahs` : `${s.learned} of ${countOf(s.total, 'ayah')}`}
                  </span>
                  <ChevronRight size={16} strokeWidth={1.6} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          {started.length > SHOWN && !showAll && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => {
                remember('progress.all', true);
                setShowAll(true);
              }}
            >
              Show all {started.length}
            </button>
          )}
        </section>
      )}

      <PracticeTotals attempts={attempts} surahs={surahs} lang={translation} onOpenMushaf={onOpenMushaf} />
    </div>
  );
}
