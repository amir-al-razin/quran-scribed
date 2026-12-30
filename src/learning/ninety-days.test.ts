import { describe, expect, it } from 'vitest';
import { daysOfNew, juzAmmaRanges, lookAhead, rangesBetween } from './index';
import { follow } from './ninety-days';

const mean = (list: readonly number[]) => list.reduce((a, b) => a + b, 0) / list.length;
const LONG = rangesBetween({ surah: 2, ayah: 1 }, { surah: 9, ayah: 129 });

describe('ninety days', () => {
  it('stay within the chosen time, with new ayahs slowing down gently', () => {
    const r = follow({ perDay: 15, minutes: 30, days: 90 });
    expect(mean(r.minutes.slice(30))).toBeLessThan(33);
    expect(r.learned).toBeGreaterThan(450);
    const steps = r.fresh.slice(1).map((n, i) => Math.abs(n - r.fresh[i]!));
    expect(mean(steps)).toBeLessThan(2);
    expect(mean(r.recall)).toBeGreaterThan(0.9);
  }, 30_000);

  it('nothing waits for long, also with long ayahs and little time', () => {
    const r = follow({ perDay: 15, minutes: 15, days: 90, ranges: LONG });
    expect(Math.max(...r.waits)).toBeLessThanOrEqual(12);
    expect(r.offered.slice(2).every((n) => n > 0)).toBe(true);
  }, 30_000);

  it('after weeks away everything comes back, and no new ayah until the heap is small', () => {
    const before = follow({ perDay: 15, minutes: null, days: 25 });
    const r = follow({ perDay: 10, minutes: 20, days: 95, start: before, away: (day) => day < 45 });
    expect(r.fresh[45]).toBe(0);
    expect(r.fresh.slice(60).some((n) => n > 0)).toBe(true);
    // Everything that was due then was seen within these weeks.
    expect(r.cards.every((c) => (c.lastReviewAt ?? 0) >= new Date(2027, 0, 1 + 45).getTime())).toBe(true);
  }, 30_000);

  it('one minute a day still gets round to everything', () => {
    const before = follow({ perDay: 5, minutes: null, days: 8, ranges: juzAmmaRanges(true) });
    const r = follow({ perDay: 5, minutes: 1, days: 120, ranges: juzAmmaRanges(true), start: before });
    expect(Math.max(...r.waits)).toBeLessThan(30);
  }, 30_000);
});

describe('looking a month ahead', () => {
  const now = new Date(2027, 0, 1, 9).getTime();
  const ask = (perDay: number, ranges = LONG) => lookAhead(daysOfNew(ranges, new Map(), perDay), [], [], now);

  it('is close to what really comes, for a learner with the starting speed', () => {
    for (const perDay of [5, 15]) {
      const real = mean(follow({ perDay, minutes: null, days: 31, ranges: LONG, msPerLetter: 1200 }).minutes.slice(-7));
      expect(ask(perDay) / real).toBeGreaterThan(0.75);
      expect(ask(perDay) / real).toBeLessThan(1.33);
    }
  }, 30_000);

  it('grows with the ayahs a day and with the ayahs known already, and says the same each time', () => {
    expect(ask(10)).toBe(ask(10));
    expect(ask(5)).toBeLessThan(ask(10));
    expect(ask(10)).toBeLessThan(ask(20));
    const { cards } = follow({ perDay: 10, minutes: null, days: 20, ranges: juzAmmaRanges(true) });
    expect(lookAhead(daysOfNew(LONG, new Map(), 5), cards, [], now + 20 * 86_400_000)).toBeGreaterThan(ask(5));
  });

  it('stays small when the plan ends before the month does', () => {
    expect(ask(10, [{ surah: 112, from: 1, to: 4 }])).toBeLessThan(1);
  });
});
