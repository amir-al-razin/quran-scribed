import type { Attempt, AyahRange, Mark, Rating } from '../types';
import { RATINGS } from './constants';
import { suggestRating } from './rating';
import { applyRating } from './srs';
import type { LearningCard, SchedulerOptions, TimeInput } from './types';

/** What happened in one finished practice. Marks come from the first check of each ayah. */
export interface FinishedPractice {
  marks: Mark[];
  ayahs: number;
  /** Words shown as a hint. */
  hints: number;
  /** Times the whole ayah was opened while writing. */
  looks: number;
  /** At least one ayah was only put in order, not written. */
  onlyOrdered: boolean;
  /** Every ayah was written with letters, from memory, and checked by the app. */
  proven: boolean;
  /** Days since the portion was last practised. Null when it is new. */
  daysSince: number | null;
  /** How many of its last practices in a row went well. */
  goodRun: number;
}

export interface ComeBack {
  rating: Rating;
  /** The longest wait allowed after this result. */
  maxDays: number | null;
}

/** "Easy" is for a portion that keeps coming back after a real wait without one mistake. */
const EASY_DAYS = 7;
const EASY_RUN = 2;

/**
 * Work out how a practice went, so nobody has to rate it. Careful rather than generous:
 * a hinted word was not remembered, and mistakes bring the portion back within days.
 */
export function rateFinished(p: FinishedPractice): ComeBack {
  const total = p.marks.length;
  const wrong = p.marks.filter((m) => m !== 'correct' && m !== 'close').length;
  const base = suggestRating({ marks: p.marks, hintsUsed: p.hints + p.looks }).rating;

  // A hinted word may also be marked wrong. It is missed once, not twice.
  const missed = Math.min(total, Math.max(wrong, p.hints));
  const lost = (missed >= 2 && missed * 4 >= total) || missed * 5 > total * 2;
  if (base === 'again' || lost || p.looks > p.ayahs) return { rating: 'again', maxDays: null };

  if (p.onlyOrdered) return { rating: 'hard', maxDays: 1 };
  if (wrong > 0) return { rating: 'hard', maxDays: 3 };
  if (base === 'hard') return { rating: 'hard', maxDays: null };

  const perfect = p.marks.every((m) => m === 'correct');
  const easy = perfect && p.proven && (p.daysSince ?? 0) >= EASY_DAYS && p.goodRun >= EASY_RUN;
  return { rating: easy ? 'easy' : 'good', maxDays: null };
}

function capped(options: SchedulerOptions, maxDays: number | null): SchedulerOptions {
  return maxDays === null ? options : { ...options, maxGapDays: Math.min(maxDays, options.maxGapDays ?? maxDays) };
}

export interface ReturnTime {
  rating: Rating;
  card: LearningCard;
  due: number;
}

/**
 * Every time the portion could come back, soonest first, with the card to save for each.
 * After words were only put in order, nothing later than the app's own choice is offered.
 */
export function returnTimes(
  card: LearningCard,
  chosen: ComeBack,
  onlyOrdered: boolean,
  now: TimeInput,
  options: SchedulerOptions = {},
): ReturnTime[] {
  const upTo = onlyOrdered ? RATINGS.indexOf(chosen.rating) : RATINGS.length - 1;
  return RATINGS.slice(0, upTo + 1).map((rating) => {
    const next = applyRating(card, rating, now, rating === chosen.rating ? capped(options, chosen.maxDays) : options);
    return { rating, card: next, due: next.due };
  });
}

/** How many of the latest practices of exactly this portion, one after the other, went well. */
export function goodRun(attempts: readonly Attempt[], range: AyahRange): number {
  const own = attempts
    .filter((a) => a.range.surah === range.surah && a.range.from === range.from && a.range.to === range.to)
    .sort((a, b) => b.at - a.at);
  const stop = own.findIndex((a) => a.rating !== 'good' && a.rating !== 'easy');
  return stop === -1 ? own.length : stop;
}
