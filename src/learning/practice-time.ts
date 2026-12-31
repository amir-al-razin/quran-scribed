import type { Attempt } from '../types';
import { wroteAyah } from './ayahs';
import { isPlainObject, localDayKey, localDayStartMs } from './util';

/**
 * How much was practised in total: ayahs written, from the saved practices, and active time, from a
 * clock that runs only while practice is open. The time a single writing took (Attempt.ms, see pace.ts)
 * is something else: it is never added here, because this clock has counted those minutes already.
 */

/** Active time of one local day, counted on one device. */
export interface PracticeTime {
  /** Device and day, so a backup of this device replaces its own days and adds those of another. */
  id: string;
  /** Local day, YYYY-MM-DD. */
  day: string;
  ms: number;
}

/** Without any touch for longer than this, nobody is there. Thinking, or reciting a page, takes less. */
export const AWAY_MS = 2 * 60_000;
/** A recitation may be set to repeat until stopped, and be left on by mistake. */
export const LISTEN_MS = 60 * 60_000;

/**
 * Counts active time by local day. A pause counts once there is a sign that the user is still there, so
 * the time after the last touch is never made up. While a recitation plays the time counts by itself,
 * also with the screen off.
 */
export class PracticeClock {
  /** Everything up to here is counted or waits in `pause`. Null while practice is not open. */
  private last: number | null = null;
  private pause = 0;
  private touched = 0;
  private visible = true;
  private sounding = false;
  private counted = new Map<string, number>();

  /** Practice opens. */
  open(now: number, visible = true, sounding = false): void {
    this.last = now;
    this.touched = now;
    this.pause = 0;
    this.visible = visible;
    this.sounding = sounding;
  }

  close(now: number): void {
    if (this.visible) this.touch(now);
    else this.pass(now);
    this.last = null;
  }

  /** A sign of the user: a tap, a key, a stroke, scrolling. */
  touch(now: number): void {
    this.pass(now);
    this.settle(now);
    this.touched = now;
  }

  show(visible: boolean, now: number): void {
    if (visible === this.visible) return;
    // Leaving and coming back are both done by the user.
    this.touch(now);
    this.visible = visible;
  }

  sound(on: boolean, now: number): void {
    if (on === this.sounding) return;
    this.pass(now);
    if (on) this.settle(now);
    this.sounding = on;
  }

  /** What was counted since the last time this was asked, by local day. */
  take(now: number): Map<string, number> {
    this.pass(now);
    const out = this.counted;
    this.counted = new Map();
    return out;
  }

  /** It could not be saved, so it waits for the next time. */
  giveBack(times: ReadonlyMap<string, number>): void {
    for (const [day, ms] of times) this.counted.set(day, (this.counted.get(day) ?? 0) + ms);
  }

  private pass(now: number): void {
    if (this.last === null) return;
    const from = this.last;
    this.last = now;
    // The clock of the device was set back.
    if (now <= from) return;
    if (this.sounding) this.count(from, Math.min(now, this.touched + LISTEN_MS));
    else if (this.visible) this.pause += now - from;
  }

  private settle(now: number): void {
    if (this.pause > 0 && this.pause <= AWAY_MS) this.count(now - this.pause, now);
    this.pause = 0;
  }

  private count(from: number, to: number): void {
    while (from < to) {
      const d = new Date(from);
      const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
      const end = Math.min(to, midnight);
      const day = localDayKey(from);
      this.counted.set(day, (this.counted.get(day) ?? 0) + end - from);
      from = end;
    }
  }
}

/** No day is longer, also when the clocks go back. */
const LONGEST_DAY = 25 * 3_600_000;

/** Read the times of a backup. What cannot be true is left out. A backup of an older version has none. */
export function parsePracticeTimes(value: unknown): PracticeTime[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row): PracticeTime[] => {
    if (!isPlainObject(row)) return [];
    const { id, day, ms } = row;
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return [];
    if (typeof id !== 'string' || id.length > 100 || !id.endsWith(`:${day}`)) return [];
    if (typeof ms !== 'number' || !(ms > 0) || ms > LONGEST_DAY) return [];
    return [{ id, day, ms }];
  });
}

/** Bring back saved times. The same day of the same device is never added twice: the longer one stays. */
export function mergePracticeTimes(here: readonly PracticeTime[], incoming: readonly PracticeTime[]): PracticeTime[] {
  const all = new Map(here.map((t) => [t.id, t]));
  for (const t of incoming) if (t.ms > (all.get(t.id)?.ms ?? 0)) all.set(t.id, t);
  return [...all.values()];
}

/** When the week began. `firstDay` is 1 for Monday to 7 for Sunday. */
export function weekStartMs(now: number, firstDay: number): number {
  const d = new Date(now);
  const back = (d.getDay() - firstDay + 7) % 7;
  return localDayStartMs(new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime());
}

export interface Totals {
  /** Every time an ayah was written from memory, repeats as well. */
  written: number;
  ms: number;
  /** The first day time was counted, when there is practice before it in the same period. */
  since: string | null;
}

/** All that was practised from a moment on. */
export function practiceTotals(attempts: readonly Attempt[], times: readonly PracticeTime[], from = 0): Totals {
  const fromDay = from > 0 ? localDayKey(from) : '';
  const first = times.reduce<string | null>((day, t) => (day === null || t.day < day ? t.day : day), null);
  let written = 0;
  let before = false;
  for (const a of attempts) {
    if (a.at < from) continue;
    if (first !== null && localDayKey(a.at) < first) before = true;
    // Not one word of it was there: left out while writing several together.
    if (a.marks.length > 0 && a.marks.every((m) => m === 'wrong')) continue;
    for (let ayah = a.range.from; ayah <= a.range.to; ayah += 1) if (wroteAyah(a, ayah)) written += 1;
  }
  const ms = times.reduce((sum, t) => (t.day >= fromDay ? sum + t.ms : sum), 0);
  return { written, ms, since: before && ms > 0 ? first : null };
}
