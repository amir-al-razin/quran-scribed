import type { Attempt, AyahRange } from '../types';
import { chanceNow, dice } from './look-ahead';
import { lettersOf } from './pace';
import { countAyahs, newPlan, planDay, rangesBetween, withTodaySettled } from './plan';
import { recallChance } from './srs';
import type { LearningCard } from './types';
import { localDayKey } from './util';
import { returnOfWritten, type WrittenAyah } from './written';

/**
 * A learner who does all that the plan asks for, day after day. Used by tests only. Plan, rating and
 * scheduler are those of the app. An ayah is forgotten as often as the scheduler expects.
 */
export interface Course {
  perDay: number;
  /** Undefined is the plan as it was before anyone could choose. */
  minutes: number | null | undefined;
  days: number;
  ranges?: AyahRange[];
  /** What the learner really needs for a letter. */
  msPerLetter?: number;
  seed?: number;
  start?: { cards: LearningCard[]; attempts: Attempt[] };
  /** Days on which nothing is done. */
  away?: (day: number) => boolean;
}

export interface CourseResult {
  /** Minutes of revision really spent, for each day. */
  minutes: number[];
  fresh: number[];
  learned: number;
  /** Days between the day a portion was due and the day it was revised, or the last day. */
  waits: number[];
  /** Chance of remembering, for each ayah at the moment it was revised. */
  recall: number[];
  /** Of all learned ayahs on the last day. */
  recallAtEnd: number;
  offered: number[];
  cards: LearningCard[];
  attempts: Attempt[];
}

const DAY = 86_400_000;

export function follow(course: Course): CourseResult {
  const { perDay, minutes, days, ranges = rangesBetween({ surah: 36, ayah: 1 }, { surah: 114, ayah: 6 }), msPerLetter = 1000, seed = 1, away } = course;
  const roll = dice(seed);
  const at = (day: number, minute = 0) => new Date(2027, 0, 1 + day, 9, minute).getTime();
  let plan = newPlan('range', ranges, perDay, at(0, -60), minutes);
  let cards = course.start?.cards ?? [];
  const attempts = [...(course.start?.attempts ?? [])];
  const out: CourseResult = { minutes: [], fresh: [], learned: 0, waits: [], recall: [], recallAtEnd: 0, offered: [], cards, attempts };
  let id = 0;

  const write = (range: AyahRange, now: number, isNew: boolean): number => {
    let spent = 0;
    const written: WrittenAyah[] = [];
    const mine: Attempt[] = [];
    for (let ayah = range.from; ayah <= range.to; ayah += 1) {
      const card = cards.find((c) => c.range.surah === range.surah && c.range.from <= ayah && ayah <= c.range.to);
      const chance = isNew || !card ? 0.9 : chanceNow(card, now);
      if (!isNew) out.recall.push(chance);
      const good = roll() <= chance;
      const ms = lettersOf(range.surah, ayah) * msPerLetter * (0.7 + 0.6 * roll());
      spent += ms;
      const marks: Attempt['marks'] = good ? ['correct', 'correct', 'correct', 'correct'] : ['wrong', 'correct', 'wrong', 'correct'];
      written.push({ ayah, at: now + written.length, marks, hints: 0, looks: 0, proven: true, earlier: false });
      mine.push({ id: `a${(id += 1)}`, at: now + mine.length, range: { surah: range.surah, from: ayah, to: ayah }, input: 'letters', marks, hintsUsed: 0, rating: good ? 'good' : 'again', ms: Math.round(ms) });
    }
    const back = returnOfWritten({ range, written, cards, partId: null, attempts, options: { maxGapDays: 30 } })!;
    const saved = back.times[back.own]!.cards;
    cards = [...cards.filter((c) => !saved.some((s) => s.id === c.id)), ...saved];
    attempts.push(...mine);
    return spent;
  };

  for (let day = 0; day < days; day += 1) {
    let spent = 0;
    let fresh = 0;
    let offered = 0;
    if (!away?.(day)) {
      plan = withTodaySettled(plan, cards, attempts, at(day));
      for (let minute = 0; ; minute += 1) {
        const now = at(day, minute);
        const { next, revision } = planDay(plan, cards, attempts, now);
        if (!next) break;
        if (next.kind === 'revision') {
          offered += 1;
          for (const c of revision) {
            if (c.range.surah !== next.range.surah || c.range.from < next.range.from || c.range.to > next.range.to) continue;
            out.waits.push(Math.max(0, Math.round((new Date(localDayKey(now)).getTime() - new Date(localDayKey(c.due)).getTime()) / DAY)));
          }
          spent += write(next.range, now, false);
        } else {
          fresh += countAyahs([next.range]);
          write(next.range, now, true);
        }
      }
    }
    out.minutes.push(spent / 60_000);
    out.fresh.push(fresh);
    out.offered.push(offered);
  }
  const end = at(days);
  for (const c of cards) out.waits.push(Math.max(0, Math.round((new Date(localDayKey(end)).getTime() - new Date(localDayKey(c.due)).getTime()) / DAY)));
  const known = cards.flatMap((c) => Array<number>(c.range.to - c.range.from + 1).fill(recallChance(c, end)));
  out.recallAtEnd = known.reduce((a, b) => a + b, 0) / known.length;
  out.learned = known.length;
  out.cards = cards;
  return out;
}
