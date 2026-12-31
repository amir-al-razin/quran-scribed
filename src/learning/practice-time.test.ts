import { describe, expect, it } from 'vitest';
import type { Attempt } from '../types';
import {
  exportBackup, mergePracticeTimes, paceOf, parseBackup, parsePracticeTimes, PracticeClock, practiceTotals,
  weekStartMs, type PracticeTime,
} from './index';
import { AWAY_MS, LISTEN_MS } from './practice-time';

const MIN = 60_000;
const at = (day: number, hour = 12, minute = 0) => new Date(2027, 2, day, hour, minute).getTime(); // 1 March 2027 is a Monday
let n = 0;
const attempt = (more: Partial<Attempt> = {}): Attempt => ({
  id: `a${(n += 1)}`, at: at(9), range: { surah: 112, from: 1, to: 1 }, input: 'letters', marks: ['correct'], hintsUsed: 0, rating: 'good', ...more,
});
const time = (day: string, ms: number, device = 'one'): PracticeTime => ({ id: `${device}:${day}`, day, ms });
const total = (times: ReadonlyMap<string, number>) => [...times.values()].reduce((a, b) => a + b, 0);

describe('ayahs written', () => {
  it('counts every time an ayah was written', () => {
    expect(practiceTotals(Array.from({ length: 5 }, () => attempt()), []).written).toBe(5);
  });

  it('counts each of several ayahs written together, and those that went badly', () => {
    const list = [attempt({ range: { surah: 112, from: 1, to: 4 } }), attempt({ range: { surah: 113, from: 2, to: 2 }, rating: 'again' })];
    expect(practiceTotals(list, []).written).toBe(5);
  });

  it('leaves out an ayah of which no word was written', () => {
    const list = [attempt({ marks: ['wrong', 'wrong'], rating: 'again' }), attempt({ marks: ['wrong', 'close'], rating: 'again' })];
    expect(practiceTotals(list, []).written).toBe(1);
  });

  it('leaves out ayahs whose words were only put in order', () => {
    const list = [
      attempt({ input: 'words' }),
      attempt({ range: { surah: 112, from: 1, to: 3 }, how: ['letters', 'words', 'paper'] }),
    ];
    expect(practiceTotals(list, []).written).toBe(2);
  });

  it('begins the week at local midnight of its first day', () => {
    const now = at(10); // Wednesday
    expect(weekStartMs(now, 1)).toBe(at(8, 0));
    expect(weekStartMs(now, 7)).toBe(at(7, 0));
    expect(weekStartMs(now, 6)).toBe(at(6, 0));
    expect(weekStartMs(at(8, 0), 1)).toBe(at(8, 0));
    expect(weekStartMs(at(8, 0) - 1, 1)).toBe(at(1, 0));
    const list = [attempt({ at: at(8, 0) - 1 }), attempt({ at: at(8, 0) })];
    const times = [time('2027-03-07', 5 * MIN), time('2027-03-08', 7 * MIN)];
    expect(practiceTotals(list, times, weekStartMs(now, 1))).toEqual({ written: 1, ms: 7 * MIN, since: null });
    expect(practiceTotals(list, times)).toMatchObject({ written: 2, ms: 12 * MIN });
  });
});

describe('since when time is counted', () => {
  it('is said only while there is older practice in the same period', () => {
    const times = [time('2027-03-10', MIN), time('2027-03-12', MIN)];
    const old = attempt({ at: at(9) });
    expect(practiceTotals([old], times).since).toBe('2027-03-10');
    expect(practiceTotals([attempt({ at: at(10) })], times).since).toBeNull();
    expect(practiceTotals([old], times, at(8, 0)).since).toBe('2027-03-10');
    expect(practiceTotals([old], times, at(10, 0)).since).toBeNull();
    expect(practiceTotals([old], []).since).toBeNull();
  });

  it('never takes time from the past, or adds the writing time of a practice', () => {
    const list = [attempt({ ms: 90_000 }), attempt({ ms: 90_000, at: at(1) })];
    expect(practiceTotals(list, []).ms).toBe(0);
    expect(practiceTotals(list, [time('2027-03-09', 2 * MIN)]).ms).toBe(2 * MIN);
  });

  it('leaves the writing speed as it is', () => {
    const list = [1, 2, 3, 4].flatMap((ayah) =>
      [1, 2, 3, 4, 5].map((day) => attempt({ at: at(day), range: { surah: 113, from: ayah, to: ayah }, ms: 20_000 })));
    expect(paceOf(list, at(9)).own).toBe(true);
    const before = paceOf(list, at(9));
    practiceTotals(list, [time('2027-03-09', 100 * MIN)]);
    expect(paceOf(list, at(9))).toEqual(before);
  });
});

describe('PracticeClock', () => {
  const start = at(9);

  it('counts pauses in which the user is still there, and nothing of longer ones', () => {
    const c = new PracticeClock();
    c.open(start);
    c.touch(start + 20_000);
    c.touch(start + 20_000 + AWAY_MS);
    expect(total(c.take(start + 20_000 + AWAY_MS))).toBe(20_000 + AWAY_MS);
    c.touch(start + 20_000 + 2 * AWAY_MS + 1);
    expect(total(c.take(start + 60 * MIN))).toBe(0);
  });

  it('counts nothing after the last touch until the user is back, however often it is saved', () => {
    const c = new PracticeClock();
    c.open(start);
    let sum = 0;
    for (let s = 15; s <= 100; s += 15) sum += total(c.take(start + s * 1000));
    expect(sum).toBe(0);
    c.touch(start + 100_000);
    expect(total(c.take(start + 100_000))).toBe(100_000);
    for (let s = 115; s <= 900; s += 15) sum += total(c.take(start + s * 1000));
    c.close(start + 900_000);
    expect(sum + total(c.take(start + 900_000))).toBe(0);
  });

  it('does not count the background', () => {
    const c = new PracticeClock();
    c.open(start);
    c.show(false, start + 30_000);
    c.show(true, start + 60_000);
    c.show(false, start + 70_000);
    c.close(start + 100_000);
    expect(total(c.take(start + 100_000))).toBe(40_000);
  });

  it('counts a recitation while it sounds, also with the screen off, and never twice', () => {
    const c = new PracticeClock();
    c.open(start);
    c.touch(start + 10_000);
    c.sound(true, start + 10_000);
    c.touch(start + 40_000);
    c.show(false, start + 60_000);
    expect(total(c.take(start + 5 * MIN))).toBe(5 * MIN);
    c.sound(false, start + 6 * MIN);
    c.show(true, start + 20 * MIN);
    c.touch(start + 20 * MIN + 5_000);
    expect(total(c.take(start + 21 * MIN))).toBe(MIN + 5_000);
  });

  it('stops counting a recitation that was left on', () => {
    const c = new PracticeClock();
    c.open(start);
    c.sound(true, start);
    expect(total(c.take(start + 8 * LISTEN_MS))).toBe(LISTEN_MS);
    expect(total(c.take(start + 9 * LISTEN_MS))).toBe(0);
  });

  it('gives each side of midnight its own day', () => {
    const midnight = at(10, 0);
    const c = new PracticeClock();
    c.open(midnight - 30_000);
    c.touch(midnight + 20_000);
    expect([...c.take(midnight + 20_000)]).toEqual([['2027-03-09', 30_000], ['2027-03-10', 20_000]]);
  });

  it('keeps what could not be saved, and survives a clock that is set back', () => {
    const c = new PracticeClock();
    c.open(start);
    c.touch(start + 10_000);
    c.giveBack(c.take(start + 10_000));
    c.touch(start - 60 * MIN);
    c.touch(start - 60 * MIN + 5_000);
    expect(total(c.take(start))).toBe(15_000);
  });
});

describe('practice time in backups', () => {
  const here = [time('2027-03-08', 5 * MIN), time('2027-03-09', 9 * MIN)];

  it('comes back without being doubled', () => {
    const text = exportBackup({ cards: [], attempts: [], extras: { practiceTimes: JSON.parse(JSON.stringify(here)) } }, at(9));
    const saved = parsePracticeTimes(parseBackup(text).extras?.practiceTimes);
    expect(saved).toEqual(here);
    expect(mergePracticeTimes([], saved)).toEqual(here);
    expect(mergePracticeTimes(mergePracticeTimes(here, saved), saved)).toEqual(here);
    // More was practised since the backup was made.
    expect(mergePracticeTimes([time('2027-03-09', 12 * MIN)], saved)).toHaveLength(2);
    expect(practiceTotals([], mergePracticeTimes([time('2027-03-09', 12 * MIN)], saved)).ms).toBe(17 * MIN);
  });

  it('adds the same day of another device', () => {
    expect(practiceTotals([], mergePracticeTimes(here, [time('2027-03-09', 3 * MIN, 'two')])).ms).toBe(17 * MIN);
  });

  it('reads a backup without it, and leaves out what cannot be true', () => {
    const old = parseBackup(exportBackup({ cards: [], attempts: [attempt({ ms: 5000 })] }, at(9)));
    expect(parsePracticeTimes(old.extras?.practiceTimes)).toEqual([]);
    const bad = [null, 7, { day: '2027-03-09', ms: 5 }, { ...here[0], ms: -1 }, { ...here[0], ms: 1e12 }, { ...here[0], day: 'today' }];
    expect(parsePracticeTimes([...bad, here[1]])).toEqual([here[1]]);
  });
});
