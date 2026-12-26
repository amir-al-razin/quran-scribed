import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Attempt } from '../types';
import { currentStreak, dueCards, last14Days, newCard, surahProgress } from './index';

const originalTz = process.env.TZ;

beforeAll(() => {
  process.env.TZ = 'America/New_York';
});

afterAll(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

function local(y: number, mo: number, d: number, h = 12, mi = 0): number {
  return new Date(y, mo, d, h, mi, 0, 0).getTime();
}

const RANGE = { surah: 1, from: 1, to: 1 };

describe('daylight saving changes (America/New_York)', () => {
  it('spring forward day is 23 hours and still ends at local midnight', () => {
    const start = local(2026, 2, 8, 0, 30);
    const endOfDay = local(2026, 2, 8, 23, 30);
    expect(new Date(start).getTimezoneOffset()).toBe(300); // EST
    expect(new Date(endOfDay).getTimezoneOffset()).toBe(240); // EDT
    const midnightA = new Date(2026, 2, 8, 0, 0).getTime();
    const midnightB = new Date(2026, 2, 9, 0, 0).getTime();
    expect(midnightB - midnightA).toBe(23 * 3_600_000);

    const card = newCard(RANGE, start);
    const dueLater = { ...card, id: 'due', due: endOfDay };
    const dueTomorrow = { ...card, id: 'tomorrow', due: local(2026, 2, 9, 0, 0) };
    expect(dueCards([dueTomorrow, dueLater], start).map((c) => c.id)).toEqual(['due']);
  });

  it('fall back day is 25 hours and still ends at local midnight', () => {
    const start = local(2026, 10, 1, 0, 30);
    const endOfDay = local(2026, 10, 1, 23, 30);
    expect(new Date(start).getTimezoneOffset()).toBe(240); // EDT
    expect(new Date(endOfDay).getTimezoneOffset()).toBe(300); // EST
    const midnightA = new Date(2026, 10, 1, 0, 0).getTime();
    const midnightB = new Date(2026, 10, 2, 0, 0).getTime();
    expect(midnightB - midnightA).toBe(25 * 3_600_000);

    const card = newCard(RANGE, start);
    const dueLater = { ...card, id: 'due', due: endOfDay };
    const dueTomorrow = { ...card, id: 'tomorrow', due: local(2026, 10, 2, 0, 0) };
    expect(dueCards([dueTomorrow, dueLater], start).map((c) => c.id)).toEqual(['due']);
  });

  it('last14Days buckets attempts on the correct local dates across spring forward', () => {
    const now = local(2026, 2, 10, 12);
    const mk = (id: string, at: number): Attempt => ({
      id,
      at,
      range: RANGE,
      input: 'canvas',
      marks: ['correct'],
      hintsUsed: 0,
      rating: 'good',
    });
    const attempts = [
      mk('a', local(2026, 2, 7, 23, 30)),
      mk('b', local(2026, 2, 8, 0, 30)),
      mk('c', local(2026, 2, 8, 23, 30)),
      mk('d', local(2026, 2, 9, 0, 30)),
    ];
    const days = last14Days(attempts, now);
    expect(days[0].date).toBe('2026-02-25');
    expect(days[13].date).toBe('2026-03-10');
    const byDate = new Map(days.map((d) => [d.date, d]));
    expect(byDate.get('2026-03-07')?.sessions).toBe(1);
    expect(byDate.get('2026-03-08')?.sessions).toBe(2);
    expect(byDate.get('2026-03-09')?.sessions).toBe(1);
    // No duplicate or missing day keys across the transition.
    expect(new Set(days.map((d) => d.date)).size).toBe(14);
  });

  it('last14Days buckets correctly across fall back', () => {
    const now = local(2026, 10, 3, 12);
    const attempts: Attempt[] = [
      {
        id: 'a',
        at: local(2026, 10, 1, 23, 30),
        range: RANGE,
        input: 'canvas',
        marks: ['correct'],
        hintsUsed: 0,
        rating: 'good',
      },
      {
        id: 'b',
        at: local(2026, 10, 2, 0, 30),
        range: RANGE,
        input: 'canvas',
        marks: ['correct'],
        hintsUsed: 0,
        rating: 'good',
      },
    ];
    const byDate = new Map(last14Days(attempts, now).map((d) => [d.date, d]));
    expect(byDate.get('2026-11-01')?.sessions).toBe(1);
    expect(byDate.get('2026-11-02')?.sessions).toBe(1);
  });

  it('currentStreak and surahProgress work across the DST transition', () => {
    const mk = (id: string, at: number): Attempt => ({
      id,
      at,
      range: RANGE,
      input: 'canvas',
      marks: ['correct'],
      hintsUsed: 0,
      rating: 'good',
    });
    const attempts = [
      mk('a', local(2026, 2, 7, 23, 30)),
      mk('b', local(2026, 2, 8, 0, 30)),
      mk('c', local(2026, 2, 9, 0, 30)),
    ];
    expect(currentStreak(attempts, local(2026, 2, 9, 12)).days).toBe(3);
    expect(currentStreak(attempts, local(2026, 2, 8, 23, 30)).days).toBe(2);

    const meta = [
      { n: 1, nameAr: '', nameEn: '', meaningEn: '', ayahs: 7, place: 'makkah' as const, startPage: 1 },
    ];
    const card = newCard({ surah: 1, from: 1, to: 1 }, local(2026, 2, 8, 0, 30));
    card.due = local(2026, 2, 8, 23, 30);
    expect(surahProgress([card], attempts, meta, local(2026, 2, 8, 0, 30))[0].due).toBe(1);
  });
});
