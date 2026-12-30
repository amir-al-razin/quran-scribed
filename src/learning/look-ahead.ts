import type { Attempt, AyahRange } from '../types';
import { applyRating, newCard, recallChance } from './srs';
import { paceOf, rangeMs } from './pace';
import type { LearningCard, SchedulerOptions } from './types';
import { addLocalDays, localDayEndMs } from './util';

/**
 * Plays the next month with the real scheduler and gives the revision of one day at its end. The cards
 * the user has go along, every new ayah is learned, and all that is due is revised, so it is what these
 * new ayahs a day ask for, not what a limit would make of it. An ayah is forgotten as often as the
 * scheduler expects. The same question always gets the same answer.
 */
const DAYS = 30;
/** The last days, because single days differ. */
const LAST = 7;
/** Whoever missed an ayah has seen it right after, so at worst it goes well every other time. */
const WORST = 0.5;
/** New ayahs that need another try, as seen in simple use. */
const FIRST_MISS = 0.1;

/** Small and always the same: mulberry32. */
export function dice(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const chanceNow = (card: LearningCard, now: number) => Math.max(WORST, recallChance(card, now));

/** One weak ayah brings the portion back by the next day, and most of them weak starts it again. */
function practised(card: LearningCard, chance: number, now: number, roll: () => number, options: SchedulerOptions): LearningCard {
  const ayahs = card.range.to - card.range.from + 1;
  let weak = 0;
  for (let i = 0; i < ayahs; i += 1) if (roll() > chance) weak += 1;
  if (weak === 0) return applyRating(card, 'good', now, options);
  if (weak * 2 > ayahs) return applyRating(card, 'again', now, options);
  return applyRating(card, 'hard', now, { maxGapDays: 1 });
}

/**
 * About how many minutes of revision a day there are after a month. `fresh` holds the new ayahs in
 * the portions they are learned in, a day after the other.
 */
export function* lookAheadSteps(
  fresh: (day: number) => AyahRange[],
  cards: readonly LearningCard[],
  attempts: readonly Attempt[],
  now: number,
  options: SchedulerOptions = {},
): Generator<undefined, number> {
  const pace = paceOf(attempts, now);
  const roll = dice(7);
  const all = [...cards];
  let ms = 0;
  for (let day = 0; day <= DAYS; day += 1) {
    const at = day === 0 ? now : addLocalDays(now, day);
    const end = localDayEndMs(at);
    for (let i = 0; i < all.length; i += 1) {
      const card = all[i]!;
      if (card.due > end) continue;
      if (day > DAYS - LAST) ms += rangeMs(card.range, pace);
      all[i] = practised(card, chanceNow(card, at), at, roll, options);
    }
    if (day === DAYS) break;
    yield; // so a slow phone can answer a touch in between
    for (const range of fresh(day)) {
      all.push(practised(newCard(range, at, { id: `ahead:${all.length}` }), 1 - FIRST_MISS, at, roll, options));
    }
  }
  return ms / LAST / 60_000;
}

/** The same in one go. */
export function lookAhead(...question: Parameters<typeof lookAheadSteps>): number {
  const steps = lookAheadSteps(...question);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}
