import type { Attempt } from '../types';
import { ayahKey, wroteAyah } from './ayahs';
import { clampRange } from './util';

const DAY = 86_400_000;
/** "About a week" and "about a month". A revision may come a day or so before the round number. */
export const WEEK_DAYS = 6;
export const MONTH_DAYS = 26;
/** With fewer ayahs than this the numbers say nothing yet. */
export const ENOUGH_AYAHS = 5;

export interface Kept {
  /** Ayahs written again after such a gap. */
  ayahs: number;
  /** How many of them went well. */
  well: number;
}

export interface Remembered {
  week: Kept;
  month: Kept;
}

/**
 * Whether a writing shows that the ayah was still known: nothing was looked up, and no more than one
 * word in ten was wrong, by the first check. A word that was only close is known. The rating is not
 * asked, because the user may have changed the time.
 */
export function wroteWell(attempt: Pick<Attempt, 'marks' | 'hintsUsed'>): boolean {
  const { marks, hintsUsed } = attempt;
  const wrong = marks.filter((m) => m === 'wrong').length;
  return hintsUsed === 0 && marks.length > 0 && wrong * 10 <= marks.length;
}

/**
 * What was still right after a gap. For each ayah it takes the newest writing before which the ayah
 * was not practised for so long, in any way the app knows of. Each ayah is counted once in each line,
 * so the numbers can never grow by practising one of them often.
 */
export function remembered(attempts: readonly Attempt[]): Remembered {
  const last = new Map<number, number>();
  const week = new Map<number, boolean>();
  const month = new Map<number, boolean>();
  for (const a of [...attempts].sort((x, y) => x.at - y.at)) {
    const range = clampRange(a.range);
    if (!range) continue;
    for (let ayah = range.from; ayah <= range.to; ayah += 1) {
      const key = ayahKey(range.surah, ayah);
      const before = last.get(key);
      last.set(key, a.at);
      if (before === undefined || !wroteAyah(a, ayah)) continue;
      const days = (a.at - before) / DAY;
      if (days >= WEEK_DAYS) week.set(key, wroteWell(a));
      if (days >= MONTH_DAYS) month.set(key, wroteWell(a));
    }
  }
  const count = (m: Map<number, boolean>): Kept => ({ ayahs: m.size, well: [...m.values()].filter(Boolean).length });
  return { week: count(week), month: count(month) };
}
