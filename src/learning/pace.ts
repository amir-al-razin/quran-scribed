import type { Attempt, AyahRange } from '../types';
import { AYAH_LETTERS, AYAH_WORDS } from './ayah-sizes';
import { localDayStartMs } from './util';

/**
 * How long revision takes, from the user's own writing. The time of a writing is counted while it
 * goes on (see WritingClock) and is saved with it on this device. Longer ayahs take longer, so time is
 * counted per letter.
 */

/**
 * Used until there is enough of the user's own writing: 1.2 seconds a letter, recalling included.
 * That is about a third of ordinary typing speed on a phone. An ayah of 12 words is about a minute.
 */
export const START_MS_PER_LETTER = 1200;
/** Own speed counts from this much writing on. */
export const ENOUGH_WRITINGS = 5;
export const ENOUGH_LETTERS = 120;
/** Only the latest writings, because people get faster. */
const LATEST = 40;
/** Quicker or slower than this for each letter is no plain writing from memory. */
const FASTEST = 120;
const SLOWEST = 12_000;
/** One strange writing may pull the speed only so far. */
const SPREAD = 2.5;

const rows = (table: readonly string[]) => {
  const cache: number[][] = [];
  return (surah: number, ayah: number): number =>
    (cache[surah] ??= (table[surah - 1] ?? '').split(' ').map(Number))[ayah - 1] ?? 0;
};
export const wordsOf = rows(AYAH_WORDS);
export const lettersOf = rows(AYAH_LETTERS);

export interface Pace {
  msPerLetter: number;
  /** Measured, not the starting estimate. */
  own: boolean;
}

/** Milliseconds for each letter of one writing, or null when it says nothing about speed. */
function rateOf(a: Attempt): number | null {
  if (!a.ms || a.range.from !== a.range.to || (a.input !== 'letters' && a.input !== 'canvas')) return null;
  // Left out for the most part: the time belongs to fewer letters than the ayah has.
  if (a.marks.length === 0 || a.marks.filter((m) => m === 'wrong').length * 3 > a.marks.length) return null;
  const rate = a.ms / Math.max(1, lettersOf(a.range.surah, a.range.from));
  return rate >= FASTEST && rate <= SLOWEST ? rate : null;
}

/** The speed for a day comes from the days before it, so it stands still while the day goes on. */
export function paceOf(attempts: readonly Attempt[], now: number): Pace {
  const today = localDayStartMs(now);
  const timed: Array<{ at: number; rate: number; letters: number }> = [];
  for (const a of attempts) {
    if (a.at >= today) continue;
    const rate = rateOf(a);
    if (rate !== null) timed.push({ at: a.at, rate, letters: lettersOf(a.range.surah, a.range.from) });
  }
  const latest = timed.sort((a, b) => b.at - a.at).slice(0, LATEST);
  const letters = latest.reduce((n, w) => n + w.letters, 0);
  if (latest.length < ENOUGH_WRITINGS || letters < ENOUGH_LETTERS) return { msPerLetter: START_MS_PER_LETTER, own: false };
  const middle = [...latest].sort((a, b) => a.rate - b.rate)[Math.floor(latest.length / 2)]!.rate;
  const held = (rate: number) => Math.min(middle * SPREAD, Math.max(middle / SPREAD, rate));
  return { msPerLetter: latest.reduce((sum, w) => sum + held(w.rate) * w.letters, 0) / letters, own: true };
}

export function rangeMs(range: AyahRange, pace: Pace): number {
  let letters = 0;
  for (let ayah = range.from; ayah <= range.to; ayah += 1) letters += lettersOf(range.surah, ayah);
  return letters * pace.msPerLetter;
}

/** Without a letter, a stroke or any other touch for this long, nobody is writing. */
export const IDLE_MS = 30_000;

/**
 * Counts the time of writing by ayah. A pause to think counts. A longer one counts for nothing, and
 * neither does the time while the app is hidden or something else is on the screen.
 */
export class WritingClock {
  private last: number | null = null;
  private readonly spent = new Map<number, number>();

  constructor(start: ReadonlyArray<{ ayah: number; activeMs?: number }> = []) {
    for (const { ayah, activeMs } of start) if (activeMs) this.spent.set(ayah, activeMs);
  }

  start(now: number): void {
    this.last = now;
  }

  stop(): void {
    this.last = null;
  }

  /** Something was written. The time since the last time belongs to this ayah. */
  touch(ayah: number, now: number): void {
    const gap = this.last === null ? 0 : now - this.last;
    if (gap > 0 && gap <= IDLE_MS) this.spent.set(ayah, this.of(ayah) + gap);
    this.last = now;
  }

  of(ayah: number): number {
    return this.spent.get(ayah) ?? 0;
  }
}
