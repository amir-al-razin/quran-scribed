import { useEffect, useMemo, useRef, useState } from 'react';
import type { Attempt, AyahRange } from '../../types';
import { daysOfNew, firstPractised, lookAheadSteps, MAX_MINUTES, normalizeMinutes, type LearningCard } from '../services';
import { onlyDigits } from '../utils/format';
import { loadText, roughly } from '../utils/loadText';

const COMMON = [15, 30, 60];

/** The user's own revision time. Nothing is chosen until the user chooses. */
export function RevisionMinutes({
  value,
  onChange,
}: {
  value: number | null | undefined;
  onChange: (minutes: number | null) => void;
}) {
  const [own, setOwn] = useState(typeof value === 'number' && !COMMON.includes(value));
  const [text, setText] = useState(typeof value === 'number' ? String(value) : '');
  const option = (key: string, label: string, active: boolean, onClick: () => void) => (
    <button
      key={key}
      type="button"
      className={`method-switch-btn tabular ${active ? 'is-active' : ''}`}
      aria-pressed={active}
      data-testid={`minutes-${key}`}
      onClick={onClick}
    >
      {label}
    </button>
  );
  const choose = (minutes: number | null) => {
    setOwn(false);
    onChange(minutes);
  };
  return (
    <div className="sheet-option-group">
      <span className="settings-group-title">{loadText.title}</span>
      <div className="method-switch is-minutes" role="radiogroup" aria-label={loadText.title}>
        {COMMON.map((n) => option(String(n), String(n), !own && value === n, () => choose(n)))}
        {option('none', loadText.noLimit, !own && value === null, () => choose(null))}
        {option('own', loadText.other, own, () => {
          setOwn(true);
          setText(typeof value === 'number' ? String(value) : '');
        })}
      </div>
      {own && (
        <label className="field">
          <span className="field-label">{loadText.own}</span>
          <input
            type="text"
            inputMode="numeric"
            className="input tabular"
            value={text}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              const digits = onlyDigits(e.target.value).slice(0, String(MAX_MINUTES).length);
              setText(digits);
              if (digits) onChange(normalizeMinutes(Number(digits)));
            }}
            onBlur={() => text && setText(String(normalizeMinutes(Number(text))))}
            data-testid="minutes-input"
          />
        </label>
      )}
    </div>
  );
}

/** Work for so long, then let the screen answer. */
const SLICE_MS = 12;

/** One line: what this many new ayahs a day ask for after a month. */
export function MonthAhead({
  ranges,
  perDay,
  minutes,
  cards,
  attempts,
  longestWait,
}: {
  ranges: AyahRange[];
  perDay: number;
  minutes: number | null | undefined;
  cards: LearningCard[];
  attempts: Attempt[];
  longestWait: number;
}) {
  const [found, setFound] = useState<number | null>(null);
  const known = useMemo(() => firstPractised(cards, attempts), [cards, attempts]);
  const seen = useRef(new Map<string, number>());
  const key = JSON.stringify([ranges, perDay, longestWait, cards.length, attempts.length]);
  useEffect(() => {
    const before = seen.current.get(key);
    if (before !== undefined) {
      setFound(before);
      return;
    }
    const steps = lookAheadSteps(daysOfNew(ranges, known, perDay), cards, attempts, Date.now(), { maxGapDays: longestWait });
    let timer = 0;
    const work = () => {
      const start = performance.now();
      while (performance.now() - start < SLICE_MS) {
        const step = steps.next();
        if (!step.done) continue;
        seen.current.set(key, step.value);
        setFound(step.value);
        return;
      }
      timer = window.setTimeout(work);
    };
    // A number that is still being typed is not worked out.
    timer = window.setTimeout(work, 120);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const rough = found === null ? null : roughly(found);
  const over = rough !== null && typeof minutes === 'number' && rough > minutes ? minutes : null;
  return (
    <p className="month-ahead tabular" aria-live="polite" data-testid="month-ahead">
      {rough === null ? '' : loadText.ahead(rough, over)}
    </p>
  );
}
