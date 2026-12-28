import { useMemo, useState } from 'react';
import { ArrowRight, Trash2 } from 'lucide-react';
import type { Attempt, AyahRange, SurahMeta } from '../../types';
import { ayahRuns, dueNowCards, nextInSurah, quranMap, type LearningCard } from '../services';
import { formatWhen } from '../utils/format';
import { ayahsText, countOf, portionName, surahName } from '../utils/planText';
import { ConfirmSheet } from './ConfirmSheet';
import { MapKey } from './ProgressView';
import { ScreenHeader } from './ScreenHeader';

interface SurahProgressViewProps {
  surah: number;
  surahs: SurahMeta[];
  attempts: Attempt[];
  cards: LearningCard[];
  longestWait: number;
  onBack: () => void;
  onPractise: (range: AyahRange) => void;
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
  longestWait,
  onBack,
  onPractise,
  onRemovePortion,
}: SurahProgressViewProps) {
  const [removing, setRemoving] = useState<LearningCard | null>(null);
  const [showAll, setShowAll] = useState(false);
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
    () => quranMap(portions, attempts.filter((a) => a.range.surah === surah), Date.now(), longestWait)[surah - 1]!,
    [portions, attempts, surah, minute, longestWait]
  );
  const next = nextInSurah(s, portions, now);
  const dueIds = new Set(dueNowCards(portions, now).map((c) => c.id));
  const dueRuns = ayahRuns(surah, (i) => s.due[i]!, s.total);
  const learnedRuns = ayahRuns(surah, (i) => s.ayahs[i] !== 'new', s.total);
  const strongRuns = ayahRuns(surah, (i) => s.ayahs[i] === 'strong', s.total);
  const verb = { due: 'Revise', new: 'Learn', again: 'Practise' }[next.kind];

  return (
    <div className="progress-screen">
      <ScreenHeader title={surahName(surahs, surah)} backLabel="Back to Progress" onBack={onBack} />

      <p className="progress-line tabular" data-testid="surah-progress-line">
        {s.learned === 0
          ? `Not started yet · ${countOf(s.total, 'ayah')}`
          : s.learned === s.total
            ? `All ${s.total} ayahs learned`
            : `${s.learned} of ${countOf(s.total, 'ayah')} learned`}
        {s.dueCount > 0 && ` · ${s.dueCount} due now`}
      </p>

      <button type="button" className="btn btn-primary surah-go" onClick={() => onPractise(next.range)} data-testid="surah-practise">
        <span>
          {verb} {ayahsText(next.range)}
        </span>
        <ArrowRight size={16} strokeWidth={1.6} aria-hidden="true" />
      </button>

      {/* The squares are for the eye. The same is said in words for a screen reader. */}
      <div className="sr-only" data-testid="surah-ayahs-text">
        {learnedRuns.length > 0 && <p>Learned: {runsText(learnedRuns)}.</p>}
        {strongRuns.length > 0 && <p>Strong: {runsText(strongRuns)}.</p>}
        {dueRuns.length > 0 && <p>Due now: {runsText(dueRuns)}.</p>}
      </div>
      <div className="ayah-map" aria-hidden="true" data-testid="ayah-map">
        {s.ayahs.map((state, i) => (
          <span key={i} className={`ayah-cell tabular is-${state} ${s.due[i] ? 'is-due' : ''}`} data-ayah-cell={i + 1}>
            {i + 1}
          </span>
        ))}
      </div>
      {s.learned > 0 && <MapKey longestWait={longestWait} due={s.dueCount > 0} />}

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
                    {dueIds.has(card.id) ? 'Due now' : `Comes back: ${formatWhen(card.due, now).replace(/^(In|Tomorrow|Right)/, (w) => w.toLowerCase())}`}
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
