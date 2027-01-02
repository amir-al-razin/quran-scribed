import { useCallback, useMemo, useState } from 'react';
import { ArrowRight, Trash2 } from 'lucide-react';
import type { Attempt, AyahRange, AyahRef, SurahMeta } from '../../types';
import { ayahFacts, ayahKey, ayahRuns, dueNowCards, isLearnedState, nextInSurah, quranMap, type LearningCard } from '../services';
import { formatWhen } from '../utils/format';
import { ayahsText, countOf, portionName, surahName } from '../utils/planText';
import type { AudioSettings } from './AyahPlayer';
import { AyahGrid } from './AyahGrid';
import { AyahSheet, type AyahInfo } from './AyahSheet';
import { ConfirmSheet } from './ConfirmSheet';
import { MapKey } from './ProgressView';
import { ScreenHeader } from './ScreenHeader';

interface SurahProgressViewProps {
  surah: number;
  surahs: SurahMeta[];
  attempts: Attempt[];
  cards: LearningCard[];
  begun: ReadonlySet<number>;
  /** Portions that wait for a day with more room, by id. */
  waiting: ReadonlySet<string>;
  /** Ayahs that became learned a moment ago, see ayahKey. */
  justLearned: ReadonlySet<number>;
  longestWait: number;
  audio: AudioSettings;
  onBack: () => void;
  onPractise: (range: AyahRange) => void;
  onOpenMushaf: (ayah: AyahRef, page: number) => void;
  onRemovePortion: (card: LearningCard) => void;
}

const SHOWN = 5;

/** "ayahs 1-3, 7 and 9" */
function runsText(runs: AyahRange[]): string {
  const names = runs.map((r) => (r.from === r.to ? `${r.from}` : `${r.from}-${r.to}`));
  const list = names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${runs.length === 1 && runs[0]!.from === runs[0]!.to ? 'ayah' : 'ayahs'} ${list}`;
}

/** One surah of the map: which ayahs are learned, which are due, and one button to go on. */
export function SurahProgressView({
  surah,
  surahs,
  attempts,
  cards,
  begun,
  waiting,
  justLearned,
  longestWait,
  audio,
  onBack,
  onPractise,
  onOpenMushaf,
  onRemovePortion,
}: SurahProgressViewProps) {
  const [removing, setRemoving] = useState<LearningCard | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [openAyah, setOpenAyah] = useState<number | null>(null);
  const openOne = useCallback((ayah: number) => setOpenAyah(ayah), []);
  const now = Date.now();
  const minute = Math.floor(now / 60_000);
  const portions = useMemo(
    () =>
      cards
        .filter((c) => c.range.surah === surah)
        .sort((a, b) => a.range.from - b.range.from || a.range.to - b.range.to),
    [cards, surah]
  );
  const s = useMemo(
    () => quranMap(portions, attempts.filter((a) => a.range.surah === surah), Date.now(), longestWait, begun, waiting)[surah - 1]!,
    [portions, attempts, surah, minute, longestWait, begun, waiting]
  );
  const facts = useMemo(() => ayahFacts(portions, attempts), [portions, attempts]);
  const just = useMemo(
    () => new Set([...justLearned].filter((key) => Math.floor(key / 1000) === surah).map((key) => key % 1000)),
    [justLearned, surah]
  );
  const info = ((): AyahInfo | null => {
    if (openAyah === null) return null;
    const f = facts.get(ayahKey(surah, openAyah));
    return {
      ayah: { surah, ayah: openAyah },
      state: s.ayahs[openAyah - 1]!,
      due: s.due[openAyah - 1]!,
      waits: portions.some((c) => waiting.has(c.id) && c.range.from <= openAyah && openAyah <= c.range.to),
      written: f?.written ?? 0,
      toWrite: !!f && f.firstWritten === null,
      portions: portions.filter((c) => c.range.from <= openAyah && openAyah <= c.range.to).sort((a, b) => a.due - b.due),
    };
  })();
  const next = nextInSurah(s, portions, now, waiting);
  const dueIds = new Set(dueNowCards(portions, now).map((c) => c.id).filter((id) => !waiting.has(id)));
  const dueRuns = ayahRuns(surah, (i) => s.due[i]!, s.total);
  const learnedRuns = ayahRuns(surah, (i) => isLearnedState(s.ayahs[i]!), s.total);
  const startedRuns = ayahRuns(surah, (i) => s.ayahs[i] === 'started', s.total);
  const freshRuns = ayahRuns(surah, (i) => s.ayahs[i] === 'fresh', s.total);
  const growingRuns = ayahRuns(surah, (i) => s.ayahs[i] === 'growing', s.total);
  const steadyRuns = ayahRuns(surah, (i) => s.ayahs[i] === 'steady', s.total);
  const strongRuns = ayahRuns(surah, (i) => s.ayahs[i] === 'strong', s.total);
  const strengthParts = [
    s.strong > 0 ? `${s.strong} strong` : '',
    s.steady > 0 ? `${s.steady} steady` : '',
    s.growing > 0 ? `${s.growing} growing` : '',
    s.fresh > 0 ? `${s.fresh} fresh` : '',
  ].filter(Boolean);
  const verb = { due: 'Revise', new: 'Learn', again: 'Practise' }[next.kind];

  return (
    <div className="progress-screen">
      <ScreenHeader title={surahName(surahs, surah)} backLabel="Back to Progress" onBack={onBack} />

      <div className="surah-summary">
        <p className="progress-line tabular" data-testid="surah-progress-line">
          {s.learned === 0
            ? s.started > 0
              ? `${countOf(s.started, 'ayah')} started, none learned yet`
              : `Not started yet · ${countOf(s.total, 'ayah')}`
            : s.learned === s.total
              ? `All ${s.total} ayahs learned`
              : `${s.learned} of ${countOf(s.total, 'ayah')} learned`}
          {s.dueCount > 0 && ` · ${s.dueCount} due now`}
        </p>

        {s.learned > 0 && (
          <div
            className="surah-strength-bar"
            role="img"
            aria-label={`${strengthParts.join(', ')} out of ${countOf(s.total, 'ayah')}`}
            data-testid="surah-strength-bar"
          >
            {s.strong > 0 && (
              <span className="strength-seg is-strong" style={{ width: `${(s.strong / s.total) * 100}%` }} />
            )}
            {s.steady > 0 && (
              <span className="strength-seg is-steady" style={{ width: `${(s.steady / s.total) * 100}%` }} />
            )}
            {s.growing > 0 && (
              <span className="strength-seg is-growing" style={{ width: `${(s.growing / s.total) * 100}%` }} />
            )}
            {s.fresh > 0 && (
              <span className="strength-seg is-fresh" style={{ width: `${(s.fresh / s.total) * 100}%` }} />
            )}
          </div>
        )}
      </div>

      <button type="button" className="btn btn-primary surah-go" onClick={() => onPractise(next.range)} data-testid="surah-practise">
        <span>
          {verb} {ayahsText(next.range)}
        </span>
        <ArrowRight size={16} strokeWidth={1.6} aria-hidden="true" />
      </button>

      {/* Heard once before the squares, so nobody has to go through all of them. */}
      <div className="sr-only" data-testid="surah-ayahs-text">
        {learnedRuns.length > 0 && <p>Learned: {runsText(learnedRuns)}.</p>}
        {startedRuns.length > 0 && <p>Started: {runsText(startedRuns)}.</p>}
        {freshRuns.length > 0 && <p>Fresh: {runsText(freshRuns)}.</p>}
        {growingRuns.length > 0 && <p>Growing: {runsText(growingRuns)}.</p>}
        {steadyRuns.length > 0 && <p>Steady: {runsText(steadyRuns)}.</p>}
        {strongRuns.length > 0 && <p>Strong: {runsText(strongRuns)}.</p>}
        {dueRuns.length > 0 && <p>Due now: {runsText(dueRuns)}.</p>}
      </div>
      <MapKey longestWait={longestWait} learned={s.learned > 0} started={s.started > 0} due={s.dueCount > 0} pips />
      <AyahGrid key={surah} surah={surah} ayahs={s.ayahs} due={s.due} just={just} onOpen={openOne} />

      {portions.length > 0 && (
        <section className="section-block" aria-label="Your portions">
          <h2 className="section-heading">Your portions</h2>
          <ul className="list-clean">
            {(showAll ? portions : portions.slice(0, SHOWN)).map((card) => (
              <li key={card.id} className="list-row">
                <div className="stack-xs">
                  <div className="tabular" style={{ fontSize: '0.875rem', fontWeight: 500 }}>
                    {ayahsText(card.range).replace(/^a/, 'A')}
                  </div>
                  <div className="muted tabular" style={{ fontSize: '0.75rem' }}>
                    {dueIds.has(card.id) ? 'Due now' : waiting.has(card.id) ? 'Comes back: soon' : `Comes back: ${formatWhen(card.due, now).replace(/^(In|Tomorrow|Right)/, (w) => w.toLowerCase())}`}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-quiet btn-icon btn-sm"
                  onClick={() => setRemoving(card)}
                  aria-label={`Remove ${portionName(surahs, card.range)} from revision`}
                  data-testid={`remove-portion-${card.range.surah}-${card.range.from}-${card.range.to}`}
                >
                  <Trash2 size={16} strokeWidth={1.6} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          {portions.length > SHOWN && !showAll && (
            <button type="button" className="btn btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setShowAll(true)}>
              Show all {portions.length}
            </button>
          )}
        </section>
      )}

      <AyahSheet
        info={info}
        surahs={surahs}
        audio={audio}
        onPractise={onPractise}
        onOpenMushaf={onOpenMushaf}
        onClose={() => setOpenAyah(null)}
      />
      <ConfirmSheet
        open={removing !== null}
        title="Stop revising this portion?"
        text={
          removing
            ? `${portionName(surahs, removing.range)} will no longer come back for revision. It stays learned on your map.`
            : ''
        }
        cancelLabel="Keep it"
        confirmLabel="Remove"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) onRemovePortion(removing);
          setRemoving(null);
        }}
        testId="remove-portion-sheet"
      />
    </div>
  );
}
