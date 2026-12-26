import { describe, expect, it } from 'vitest';
import type { Attempt, AyahRange, Mark, SurahMeta } from '../types';
import {
  applyRating,
  currentStreak,
  last14Days,
  newCard,
  splitWeakAyahs,
  surahProgress,
  weakWords,
} from './index';

function local(y: number, mo: number, d: number, h = 12, mi = 0): number {
  return new Date(y, mo, d, h, mi, 0, 0).getTime();
}

function meta(n: number, ayahs: number): SurahMeta {
  return {
    n,
    nameAr: '',
    nameEn: '',
    meaningEn: '',
    ayahs,
    place: 'makkah',
    startPage: 1,
  };
}

function attempt(
  id: string,
  at: number,
  range: AyahRange,
  rating: Attempt['rating'],
  marks: Mark[] = [],
  hintsUsed = 0,
): Attempt {
  return { id, at, range, input: 'canvas', marks, hintsUsed, rating };
}

describe('splitWeakAyahs', () => {
  const card = newCard({ surah: 2, from: 1, to: 5 }, local(2026, 0, 1), { id: 'c1' });

  it('suggests a single-ayah card for each ayah with a wrong mark', () => {
    const suggestions = splitWeakAyahs(card, {
      1: ['correct', 'correct'],
      2: ['correct', 'wrong'],
      3: ['close', 'close'],
      4: ['wrong', 'wrong', 'correct'],
      5: ['correct'],
    });
    expect(suggestions.map((s) => s.ayah)).toEqual([2, 4]);
    expect(suggestions[0]).toMatchObject({
      cardId: 'c1',
      ayah: 2,
      range: { surah: 2, from: 2, to: 2 },
      wrong: 1,
      remaining: [
        { surah: 2, from: 1, to: 1 },
        { surah: 2, from: 3, to: 5 },
      ],
    });
    expect(suggestions[0].score).toBeCloseTo(0.5, 5);
    expect(suggestions[1].remaining).toEqual([
      { surah: 2, from: 1, to: 3 },
      { surah: 2, from: 5, to: 5 },
    ]);
    expect(suggestions[1].wrong).toBe(2);
  });

  it('handles edge ayahs, Map input, missing ayahs and single-ayah cards', () => {
    const map = new Map<number, Mark[]>([
      [1, ['wrong']],
      [5, ['correct', 'wrong']],
    ]);
    const suggestions = splitWeakAyahs(card, map);
    expect(suggestions.map((s) => s.ayah)).toEqual([1, 5]);
    expect(suggestions[0].remaining).toEqual([{ surah: 2, from: 2, to: 5 }]);
    expect(suggestions[1].remaining).toEqual([{ surah: 2, from: 1, to: 4 }]);

    const single = newCard({ surah: 2, from: 2, to: 2 }, local(2026, 0, 1));
    expect(splitWeakAyahs(single, { 2: ['wrong'] })).toEqual([]);
    expect(splitWeakAyahs(card, {})).toEqual([]);
    expect(splitWeakAyahs(card, { 2: [] })).toEqual([]);
  });

  it('does not suggest splitting when only close or hints are present', () => {
    expect(splitWeakAyahs(card, { 1: ['close', 'close'], 2: ['correct'] })).toEqual([]);
  });
});

describe('surahProgress', () => {
  const surahs = [meta(1, 7), meta(112, 4)];
  const now = local(2026, 0, 10, 12);

  it('counts each ayah once across overlapping cards and attempts', () => {
    const dueCard = newCard({ surah: 1, from: 1, to: 4 }, now, { id: 'a' });
    const futureCard = applyRating(
      newCard({ surah: 1, from: 3, to: 7 }, now, { id: 'b' }),
      'good',
      now,
    );
    // Make the future card explicitly due tomorrow, not today.
    futureCard.due = local(2026, 0, 11, 0, 0);
    const otherSurah = newCard({ surah: 112, from: 1, to: 4 }, now, { id: 'c' });

    const attempts: Attempt[] = [
      attempt('1', local(2026, 0, 9), { surah: 1, from: 1, to: 4 }, 'good'),
      attempt('2', local(2026, 0, 9, 13), { surah: 1, from: 5, to: 7 }, 'hard'),
      // Later attempt over 3..5 overrides the earlier good for 3 and 4.
      attempt('3', local(2026, 0, 10), { surah: 1, from: 3, to: 5 }, 'again'),
    ];

    const progress = surahProgress([dueCard, futureCard, otherSurah], attempts, surahs, now);
    expect(progress).toEqual([
      { surah: 1, totalAyahs: 7, started: 7, solid: 2, weak: 5, due: 4 },
      { surah: 112, totalAyahs: 4, started: 4, solid: 0, weak: 0, due: 4 },
    ]);
  });

  it('handles empty data and returns zero rows for every surah', () => {
    expect(surahProgress([], [], surahs, now)).toEqual([
      { surah: 1, totalAyahs: 7, started: 0, solid: 0, weak: 0, due: 0 },
      { surah: 112, totalAyahs: 4, started: 0, solid: 0, weak: 0, due: 0 },
    ]);
    expect(surahProgress([], [], [], now)).toEqual([]);
  });

  it('uses the later attempt on equal timestamps and ignores invalid attempts', () => {
    const at = local(2026, 0, 5);
    const attempts: Attempt[] = [
      attempt('1', at, { surah: 1, from: 1, to: 2 }, 'good'),
      attempt('2', at, { surah: 1, from: 1, to: 1 }, 'again'),
      { ...attempt('bad', at, { surah: 1, from: 3, to: 3 }, 'good'), rating: 'nope' as Attempt['rating'] },
    ];
    const p = surahProgress([], attempts, surahs, now)[0];
    expect(p.started).toBe(2);
    expect(p.solid).toBe(1); // ayah 2
    expect(p.weak).toBe(1); // ayah 1 from later equal-time attempt
  });

  it('counts due on the local day boundary, not only before now', () => {
    const early = local(2026, 0, 10, 0, 30);
    const card = newCard({ surah: 1, from: 1, to: 1 }, early);
    card.due = local(2026, 0, 10, 23, 30);
    expect(surahProgress([card], [], surahs, early)[0].due).toBe(1);
    const tomorrow = { ...card, due: local(2026, 0, 11, 0, 0) };
    expect(surahProgress([tomorrow], [], surahs, early)[0].due).toBe(0);
  });
});

describe('last14Days', () => {
  it('returns 14 local days oldest first with zero days included', () => {
    const now = local(2026, 0, 10, 12);
    const days = last14Days([], now);
    expect(days).toHaveLength(14);
    expect(days[0].date).toBe('2025-12-28');
    expect(days[13].date).toBe('2026-01-10');
    for (const day of days) {
      expect(day).toEqual({
        date: day.date,
        ayahsWritten: 0,
        wordsCorrect: 0,
        sessions: 0,
      });
    }
  });

  it('aggregates attempts per local day and counts only correct marks', () => {
    const now = local(2026, 0, 10, 12);
    const attempts: Attempt[] = [
      attempt(
        '1',
        local(2026, 0, 10, 8),
        { surah: 1, from: 1, to: 3 },
        'hard',
        ['correct', 'close', 'wrong', 'correct'],
        1,
      ),
      attempt('2', local(2026, 0, 10, 20), { surah: 112, from: 1, to: 4 }, 'good', ['correct', 'correct']),
      attempt('3', local(2026, 0, 9, 23, 59), { surah: 1, from: 1, to: 1 }, 'good', ['correct']),
      // 14 days before now -> outside the window.
      attempt('old', local(2025, 11, 27, 12), { surah: 1, from: 1, to: 7 }, 'good', ['correct']),
      // Future relative to now -> outside the window.
      attempt('future', local(2026, 0, 11, 0, 1), { surah: 1, from: 1, to: 2 }, 'good', ['correct']),
    ];
    const days = last14Days(attempts, now);
    const byDate = new Map(days.map((d) => [d.date, d]));
    expect(byDate.get('2026-01-10')).toEqual({
      date: '2026-01-10',
      ayahsWritten: 7,
      wordsCorrect: 4,
      sessions: 2,
    });
    expect(byDate.get('2026-01-09')).toEqual({
      date: '2026-01-09',
      ayahsWritten: 1,
      wordsCorrect: 1,
      sessions: 1,
    });
    expect(byDate.get('2026-01-08')?.sessions).toBe(0);
    expect(byDate.has('2025-12-27')).toBe(false);
    expect(byDate.has('2026-01-11')).toBe(false);
  });

  it('spans a month and year end correctly', () => {
    const now = local(2027, 0, 2, 0, 30);
    const days = last14Days(
      [
        attempt('dec31', local(2026, 11, 31, 23, 30), { surah: 1, from: 1, to: 2 }, 'good'),
        attempt('jan1', local(2027, 0, 1, 0, 15), { surah: 1, from: 1, to: 1 }, 'good'),
      ],
      now,
    );
    expect(days[0].date).toBe('2026-12-20');
    expect(days[13].date).toBe('2027-01-02');
    expect(days.find((d) => d.date === '2026-12-31')?.ayahsWritten).toBe(2);
    expect(days.find((d) => d.date === '2027-01-01')?.ayahsWritten).toBe(1);
  });

  it('handles the clock moving backwards without counting future days', () => {
    const now = local(2026, 0, 5, 12);
    const days = last14Days(
      [attempt('1', local(2026, 0, 10, 12), { surah: 1, from: 1, to: 1 }, 'good')],
      now,
    );
    expect(days.every((d) => d.sessions === 0)).toBe(true);
  });
});

describe('currentStreak', () => {
  const mk = (day: number) =>
    attempt(`d${day}`, local(2026, 0, day, 9), { surah: 1, from: 1, to: 1 }, 'good');

  it('is zero for empty data and uses supportive wording', () => {
    const info = currentStreak([], local(2026, 0, 10));
    expect(info.days).toBe(0);
    expect(info.practisedToday).toBe(false);
    expect(info.message.toLowerCase()).not.toMatch(/lost|broken|missed|fail|don't lose|shame/);
    expect(info.label.length).toBeGreaterThan(0);
  });

  it('counts consecutive days ending today', () => {
    const now = local(2026, 0, 10, 12);
    expect(currentStreak([mk(10), mk(9), mk(8)], now)).toMatchObject({
      days: 3,
      practisedToday: true,
    });
    expect(currentStreak([mk(10)], now)).toMatchObject({ days: 1, practisedToday: true });
  });

  it('keeps a streak alive through yesterday while today is still open', () => {
    const now = local(2026, 0, 10, 12);
    const info = currentStreak([mk(9), mk(8)], now);
    expect(info.days).toBe(2);
    expect(info.practisedToday).toBe(false);
    expect(info.message.toLowerCase()).toContain('yesterday');
    expect(info.message.toLowerCase()).not.toMatch(/lost|broken|missed|fail|don't lose/);
  });

  it('returns zero when both today and yesterday are empty', () => {
    const now = local(2026, 0, 10, 12);
    expect(currentStreak([mk(8), mk(7)], now).days).toBe(0);
  });

  it('handles month/year ends and a backwards clock', () => {
    const now = local(2027, 0, 1, 8);
    const attempts = [
      attempt('a', local(2026, 11, 30, 9), { surah: 1, from: 1, to: 1 }, 'good'),
      attempt('b', local(2026, 11, 31, 9), { surah: 1, from: 1, to: 1 }, 'good'),
      attempt('c', local(2027, 0, 1, 7), { surah: 1, from: 1, to: 1 }, 'good'),
    ];
    expect(currentStreak(attempts, now).days).toBe(3);
    // Clock moved back to before those attempts: future days are not counted.
    expect(currentStreak(attempts, local(2026, 11, 29, 12)).days).toBe(0);
  });
});

describe('weakWords', () => {
  const range: AyahRange = { surah: 1, from: 1, to: 2 };
  const counts = { '1:1': 2, '1:2': 3 };

  it('maps flat marks to ayah words using the passed word counts', () => {
    const attempts: Attempt[] = [
      attempt(
        'a',
        local(2026, 0, 1),
        range,
        'hard',
        ['correct', 'wrong', 'correct', 'close', 'wrong'],
      ),
      attempt(
        'b',
        local(2026, 0, 2),
        range,
        'hard',
        ['correct', 'wrong', 'wrong', 'correct', 'correct'],
      ),
    ];
    const weak = weakWords(attempts, counts);
    expect(weak).toEqual([
      { surah: 1, ayah: 1, wordIndex: 1, wrong: 2, close: 0, attempts: 2 },
      { surah: 1, ayah: 2, wordIndex: 0, wrong: 1, close: 0, attempts: 2 },
      { surah: 1, ayah: 2, wordIndex: 2, wrong: 1, close: 0, attempts: 2 },
    ]);
  });

  it('accepts a Map and a function for word counts', () => {
    const a = attempt('a', 1, range, 'hard', ['wrong', 'correct', 'correct', 'correct', 'wrong']);
    const map = new Map<string, number>([
      ['1:1', 2],
      ['1:2', 3],
    ]);
    const fnCounts: Record<string, number> = { '1:1': 2, '1:2': 3 };
    const fn = (surah: number, ayah: number) => fnCounts[`${surah}:${ayah}`] ?? 0;
    expect(weakWords([a], map)).toEqual(weakWords([a], counts));
    expect(weakWords([a], fn)).toEqual(weakWords([a], counts));
    expect(weakWords([a], counts).map((w) => `${w.ayah}:${w.wordIndex}`)).toEqual(['1:0', '2:2']);
  });

  it('handles short marks, missing counts, and empty attempts safely', () => {
    const short = attempt('short', 1, range, 'hard', ['wrong']);
    expect(weakWords([short], counts)).toEqual([
      { surah: 1, ayah: 1, wordIndex: 0, wrong: 1, close: 0, attempts: 1 },
    ]);

    // Missing count for ayah 2 means the attempt cannot be attributed safely.
    const missing = attempt('m', 1, range, 'hard', ['wrong', 'correct', 'wrong', 'wrong', 'wrong']);
    expect(weakWords([missing], { '1:1': 2 })).toEqual([]);
    expect(weakWords([], counts)).toEqual([]);
    expect(weakWords([], {})).toEqual([]);
  });

  it('rejects an invalid wordCounts argument', () => {
    expect(() => weakWords([], null as unknown as Record<string, number>)).toThrow();
  });
});
