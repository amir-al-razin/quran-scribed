import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Attempt, AyahRange, SurahMeta } from '../../types';
import {
  describeDays,
  firstPractised,
  juzAmmaRanges,
  learnedOf,
  MAX_PER_DAY,
  newPlan,
  normalizePerDay,
  planSize,
  rangesBetween,
  type LearningCard,
  type PlanKind,
  type StudyPlan,
} from '../services';
import { onlyDigits } from '../utils/format';
import { countOf, planName } from '../utils/planText';
import { BottomSheet } from './BottomSheet';
import { ConfirmSheet } from './ConfirmSheet';
import { MonthAhead, RevisionMinutes } from './RevisionMinutes';
import { SurahPickerSheet } from './SurahPickerSheet';

const COMMON = [1, 3, 5, 10];

function PerDay({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const [own, setOwn] = useState(!COMMON.includes(value));
  const [text, setText] = useState(String(value));
  return (
    <div className="sheet-option-group">
      <span className="settings-group-title">New ayahs a day</span>
      <div className="method-switch is-five" role="radiogroup" aria-label="New ayahs a day">
        {COMMON.map((n) => (
          <button
            key={n}
            type="button"
            className={`method-switch-btn tabular ${!own && value === n ? 'is-active' : ''}`}
            aria-pressed={!own && value === n}
            data-testid={`per-day-${n}`}
            onClick={() => {
              setOwn(false);
              onChange(n);
            }}
          >
            {n}
          </button>
        ))}
        <button
          type="button"
          className={`method-switch-btn ${own ? 'is-active' : ''}`}
          aria-pressed={own}
          data-testid="per-day-own"
          onClick={() => {
            setOwn(true);
            setText(String(value));
          }}
        >
          Other
        </button>
      </div>
      {own && (
        <label className="field">
          <span className="field-label">Your number, 1 to {MAX_PER_DAY}</span>
          <input
            type="text"
            inputMode="numeric"
            className="input tabular"
            value={text}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              const digits = onlyDigits(e.target.value).slice(0, 3);
              setText(digits);
              if (digits) onChange(normalizePerDay(Number(digits)));
            }}
            onBlur={() => setText(String(value))}
            data-testid="per-day-input"
          />
        </label>
      )}
    </div>
  );
}

interface AyahPoint {
  surah: number;
  text: string;
}

function PointFields({
  label,
  point,
  surahs,
  onPick,
  onText,
}: {
  label: string;
  point: AyahPoint;
  surahs: SurahMeta[];
  onPick: () => void;
  onText: (text: string) => void;
}) {
  const surah = surahs.find((s) => s.n === point.surah);
  return (
    <div className="plan-point">
      <div className="field">
        <span className="field-label">{label}</span>
        <button type="button" className="btn plan-surah-btn" onClick={onPick} aria-label={`${label}: ${surah?.nameEn}. Choose surah`}>
          <span>
            {point.surah}. {surah?.nameEn}
          </span>
          <ChevronDown size={15} strokeWidth={1.6} aria-hidden="true" />
        </button>
      </div>
      <label className="field">
        <span className="field-label">Ayah</span>
        <input
          type="text"
          inputMode="numeric"
          className="input tabular"
          value={point.text}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => onText(onlyDigits(e.target.value).slice(0, 3))}
          onBlur={() => onText(String(ayahOf(point, surahs)))}
          aria-label={`${label}: ayah`}
        />
      </label>
    </div>
  );
}

function ayahOf(point: AyahPoint, surahs: SurahMeta[]): number {
  const max = surahs.find((s) => s.n === point.surah)?.ayahs ?? 1;
  return Math.max(1, Math.min(max, Number(point.text) || 1));
}

interface PlanSheetProps {
  /** 'choose' sets up a new plan, 'change' adjusts the present one. */
  mode: 'choose' | 'change' | null;
  plan: StudyPlan | null;
  surahs: SurahMeta[];
  cards: LearningCard[];
  attempts: Attempt[];
  /** The longest wait allowed between two revisions, in days. */
  longestWait: number;
  onMode: (mode: 'choose' | 'change' | null) => void;
  onSave: (plan: StudyPlan | null) => void;
}

export function PlanSheet({ mode, plan, surahs, cards, attempts, longestWait, onMode, onSave }: PlanSheetProps) {
  const [kind, setKind] = useState<PlanKind>('juz-amma');
  const [shortFirst, setShortFirst] = useState(true);
  const [from, setFrom] = useState<AyahPoint>({ surah: 67, text: '1' });
  const [to, setTo] = useState<AyahPoint>({ surah: 67, text: '30' });
  const [chosenPerDay, setPerDay] = useState<number | null>(null);
  const perDay = chosenPerDay ?? plan?.perDay ?? 3;
  const [chosenMinutes, setMinutes] = useState<number | null | undefined>(undefined);
  const minutes = chosenMinutes === undefined ? plan?.minutes : chosenMinutes;
  const [picking, setPicking] = useState<'from' | 'to' | null>(null);
  const [ending, setEnding] = useState(false);

  const known = useMemo(() => firstPractised(cards, attempts), [cards, attempts]);
  const ranges = useMemo<AyahRange[]>(() => {
    if (kind === 'juz-amma') return juzAmmaRanges(shortFirst);
    const start = { surah: from.surah, ayah: ayahOf(from, surahs) };
    if (kind === 'surah') {
      return rangesBetween(start, { surah: from.surah, ayah: surahs.find((s) => s.n === from.surah)?.ayahs ?? start.ayah });
    }
    return rangesBetween(start, { surah: to.surah, ayah: ayahOf(to, surahs) });
  }, [kind, shortFirst, from, to, surahs]);

  const size = planSize(mode === 'change' && plan ? plan.ranges : ranges, known);
  const days = (n: number) => Math.ceil(size.fresh / n);
  const skipped = size.total - size.fresh;
  const learned = useMemo(
    () => (mode === 'change' && plan ? learnedOf(plan.ranges, cards, attempts) : 0),
    [mode, plan, cards, attempts]
  );

  const ahead = (of: AyahRange[], n: number, time: number | null | undefined) => (
    <MonthAhead ranges={of} perDay={n} minutes={time} cards={cards} attempts={attempts} longestWait={longestWait} />
  );

  return (
    <>
      <BottomSheet
        open={mode === 'choose' && picking === null}
        title="Daily plan"
        onClose={() => onMode(null)}
        testId="plan-sheet"
      >
        <div className="sheet-option-group">
          <span className="settings-group-title">What to memorise</span>
          <div className="method-switch" role="radiogroup" aria-label="What to memorise">
            {([
              { id: 'juz-amma', label: "Juz 'Amma" },
              { id: 'surah', label: 'A surah' },
              { id: 'range', label: 'A range' },
            ] as Array<{ id: PlanKind; label: string }>).map((o) => (
              <button
                key={o.id}
                type="button"
                className={`method-switch-btn ${kind === o.id ? 'is-active' : ''}`}
                aria-pressed={kind === o.id}
                data-testid={`plan-kind-${o.id}`}
                onClick={() => setKind(o.id)}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>

        {kind === 'juz-amma' ? (
          <div className="sheet-option-group">
            <span className="settings-group-title">Where to start</span>
            <div className="method-switch is-pair" role="radiogroup" aria-label="Where to start">
              {([
                { value: true, label: 'Short surahs first' },
                { value: false, label: 'From An-Naba (78)' },
              ]).map((o) => (
                <button
                  key={o.label}
                  type="button"
                  className={`method-switch-btn ${shortFirst === o.value ? 'is-active' : ''}`}
                  aria-pressed={shortFirst === o.value}
                  onClick={() => setShortFirst(o.value)}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="sheet-option-group">
            <PointFields
              label={kind === 'surah' ? 'Surah' : 'Start from'}
              point={from}
              surahs={surahs}
              onPick={() => setPicking('from')}
              onText={(text) => setFrom({ ...from, text })}
            />
            {kind === 'range' && (
              <PointFields
                label="Up to"
                point={to}
                surahs={surahs}
                onPick={() => setPicking('to')}
                onText={(text) => setTo({ ...to, text })}
              />
            )}
          </div>
        )}

        <PerDay value={perDay} onChange={setPerDay} />
        <RevisionMinutes value={minutes} onChange={setMinutes} />

        <div className="plan-summary tabular" aria-live="polite" data-testid="plan-summary">
          {size.fresh === 0 ? (
            <strong>You have already written all of these</strong>
          ) : (
            <>
              <strong>{describeDays(days(perDay))}</strong>
              <span>
                {countOf(size.fresh, 'new ayah')}, {perDay} a day
                {skipped > 0 ? `. ${countOf(skipped, 'ayah')} you know will be skipped` : ''}
              </span>
              {ahead(ranges, perDay, minutes)}
            </>
          )}
        </div>

        <button
          type="button"
          className="btn btn-primary sheet-primary-btn"
          disabled={size.fresh === 0}
          onClick={() => {
            const next = newPlan(kind, ranges, perDay, Date.now(), minutes);
            // The choice was here to make, so Home does not ask for it again.
            onSave(minutes === undefined ? { ...next, minutesLater: true } : next);
            setPerDay(null);
            setMinutes(undefined);
            onMode(null);
          }}
          data-testid="save-plan"
        >
          Start plan
        </button>
      </BottomSheet>

      <SurahPickerSheet
        open={mode === 'choose' && picking !== null}
        surahs={surahs}
        currentSurah={picking === 'to' ? to.surah : from.surah}
        onClose={() => setPicking(null)}
        onSelect={(s) => {
          if (picking === 'to') setTo({ surah: s.n, text: String(s.ayahs) });
          else {
            setFrom({ surah: s.n, text: '1' });
            if (to.surah < s.n) setTo({ surah: s.n, text: String(s.ayahs) });
          }
        }}
      />

      <BottomSheet
        open={mode === 'change' && plan !== null && !ending}
        title="Daily plan"
        onClose={() => onMode(null)}
        testId="plan-change-sheet"
      >
        {plan && (
          <>
            <div className="plan-summary tabular">
              <strong>{planName(plan, surahs)}</strong>
              <span>
                {learned} of {countOf(size.total, 'ayah')} learned
                {size.fresh > 0 ? ` · ${describeDays(days(plan.perDay)).toLowerCase()} left` : ''}
              </span>
            </div>
            <PerDay value={plan.perDay} onChange={(n) => onSave({ ...plan, perDay: n })} />
            <div className="stack-sm">
              <RevisionMinutes value={plan.minutes} onChange={(minutes) => onSave({ ...plan, minutes })} />
              {size.fresh > 0 && ahead(plan.ranges, plan.perDay, plan.minutes)}
            </div>
            <div className="stack-sm">
              <button type="button" className="btn sheet-secondary-btn" onClick={() => onMode('choose')} data-testid="plan-choose-other">
                Choose other ayahs
              </button>
              <button
                type="button"
                className="btn sheet-secondary-btn"
                onClick={() => {
                  onSave({ ...plan, paused: !plan.paused });
                  onMode(null);
                }}
                data-testid="plan-pause"
              >
                {plan.paused ? 'Resume plan' : 'Pause plan'}
              </button>
              <button type="button" className="btn btn-quiet sheet-secondary-btn" onClick={() => setEnding(true)} data-testid="plan-end">
                End plan
              </button>
            </div>
          </>
        )}
      </BottomSheet>

      <ConfirmSheet
        open={ending}
        title="End this plan?"
        text="Everything you have learned stays, and it keeps coming back for revision. Only the daily plan goes."
        cancelLabel="Keep the plan"
        confirmLabel="End plan"
        onCancel={() => setEnding(false)}
        onConfirm={() => {
          setEnding(false);
          onSave(null);
          onMode(null);
        }}
        testId="end-plan-sheet"
      />
    </>
  );
}
