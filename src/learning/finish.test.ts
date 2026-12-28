import { describe, expect, it } from 'vitest';
import type { Attempt, Mark, Rating } from '../types';
import { applyRating, exportBackup, goodRun, last14Days, newCard, parseBackup, rateFinished, returnTimes, surahProgress } from './index';
import type { FinishedPractice } from './index';

const NOW = new Date(2027, 2, 9, 9, 0).getTime();
const DAY = 86_400_000;
const range = { surah: 112, from: 1, to: 2 };
const words = (correct: number, close = 0, wrong = 0): Mark[] => [
  ...Array<Mark>(correct).fill('correct'),
  ...Array<Mark>(close).fill('close'),
  ...Array<Mark>(wrong).fill('wrong'),
];
const rate = (p: Partial<FinishedPractice>) =>
  rateFinished({
    marks: words(10), ayahs: 1, hints: 0, looks: 0, onlyOrdered: false, proven: true, daysSince: null, goodRun: 0, ...p,
  });
const attempt = (id: string, at: number, rating: Rating, more: Partial<Attempt> = {}): Attempt => ({
  id, at, range, input: 'letters', marks: words(6), hintsUsed: 0, rating, ...more,
});

describe('rateFinished', () => {
  it('a clean first writing is good, never easy', () => {
    expect(rate({})).toEqual({ rating: 'good', maxDays: null });
  });

  it('one wrong word brings it back within three days', () => {
    expect(rate({ marks: words(9, 0, 1) })).toEqual({ rating: 'hard', maxDays: 3 });
  });

  it('a quarter of the words wrong or hinted means it was not known', () => {
    expect(rate({ marks: words(9, 0, 3) }).rating).toBe('again');
    expect(rate({ marks: words(10), hints: 3 }).rating).toBe('again');
    expect(rate({ marks: words(10), hints: 2 }).rating).toBe('hard');
    expect(rate({ marks: words(0, 0, 4) }).rating).toBe('again');
    expect(rate({ marks: words(3), hints: 1 }).rating).toBe('hard'); // one hint in a short ayah is not a failure
  });

  it('a hinted word that is also wrong is missed once', () => {
    expect(rate({ marks: words(8, 0, 2), hints: 2 }).rating).toBe('hard');
  });

  it('looking at the ayah is hard, looking more often than there are ayahs is again', () => {
    expect(rate({ looks: 1 })).toEqual({ rating: 'hard', maxDays: null });
    expect(rate({ looks: 2 }).rating).toBe('again');
    expect(rate({ looks: 2, ayahs: 3 }).rating).toBe('hard');
  });

  it('several words only close are hard', () => {
    expect(rate({ marks: words(4, 6) }).rating).toBe('hard');
    expect(rate({ marks: words(9, 1) }).rating).toBe('good');
  });

  it('words only put in order are never better than hard, and come back by tomorrow', () => {
    expect(rate({ onlyOrdered: true })).toEqual({ rating: 'hard', maxDays: 1 });
    expect(rate({ onlyOrdered: true, daysSince: 30, goodRun: 9 })).toEqual({ rating: 'hard', maxDays: 1 });
    expect(rate({ onlyOrdered: true, marks: words(4, 0, 4) }).rating).toBe('again');
  });

  it('easy needs a perfect, checked writing after a week or more and a good run before it', () => {
    const best = { daysSince: 7, goodRun: 2 };
    expect(rate(best).rating).toBe('easy');
    for (const worse of [
      { daysSince: 6.9 }, { goodRun: 1 }, { proven: false }, { hints: 1 }, { looks: 1 }, { marks: words(9, 1) }, { marks: words(9, 0, 1) },
    ]) expect(rate({ ...best, ...worse }).rating).not.toBe('easy');
  });

  it('nothing written is again', () => {
    expect(rate({ marks: [] }).rating).toBe('again');
  });
});

describe('returnTimes', () => {
  /** A portion remembered for a long time. */
  const old = () => {
    let card = newCard(range, NOW - 60 * DAY);
    let at = NOW - 60 * DAY;
    for (let i = 0; i < 4; i += 1) {
      card = applyRating(card, 'good', at);
      at = Math.max(card.due, at + DAY);
    }
    return { card, at };
  };

  it('offers every time, soonest first, exactly as the schedule works them out', () => {
    const card = newCard(range, NOW);
    const times = returnTimes(card, { rating: 'good', maxDays: null }, false, NOW);
    expect(times.map((t) => t.rating)).toEqual(['again', 'hard', 'good', 'easy']);
    for (const t of times) expect(t.card).toEqual(applyRating(card, t.rating, NOW));
    expect([...times].sort((a, b) => a.due - b.due)).toEqual(times);
  });

  it('caps the wait after mistakes and leaves what the schedule has learned alone', () => {
    const { card, at } = old();
    const plain = applyRating(card, 'hard', at);
    expect(plain.due - at).toBeGreaterThan(7 * DAY);
    const [, wrong] = returnTimes(card, { rating: 'hard', maxDays: 3 }, false, at);
    expect(wrong!.due - at).toBeLessThanOrEqual(3 * DAY);
    expect(wrong!.card.stability).toBe(plain.stability);
    const ordered = returnTimes(card, { rating: 'hard', maxDays: 1 }, true, at);
    expect(ordered.map((t) => t.rating)).toEqual(['again', 'hard']); // nothing later on offer
    expect(ordered[1]!.due - at).toBeLessThanOrEqual(DAY);
  });

  it('never waits longer than the limit chosen in Settings', () => {
    const { card, at } = old();
    const [, hard] = returnTimes(card, { rating: 'hard', maxDays: 3 }, false, at, { maxGapDays: 2 });
    expect(hard!.due - at).toBeLessThanOrEqual(2 * DAY);
  });
});

it('goodRun counts back from the latest practice of the same portion', () => {
  const list = [
    attempt('a', 1, 'good'), attempt('b', 2, 'hard'), attempt('c', 4, 'good'), attempt('d', 3, 'easy'),
    attempt('e', 5, 'again', { range: { surah: 112, from: 1, to: 4 } }),
  ];
  expect(goodRun(list, range)).toBe(2);
  expect(goodRun([], range)).toBe(0);
});

describe('how an answer was given', () => {
  const ordered = attempt('o', NOW, 'hard', { input: 'words' });
  const mixed = attempt('m', NOW, 'hard', { how: ['letters', 'words'] });

  it('travels in a backup, and older backups still load', () => {
    const text = exportBackup({ cards: [], attempts: [attempt('l', NOW, 'good'), ordered, mixed] });
    const back = parseBackup(text).attempts;
    expect(back).toEqual([attempt('l', NOW, 'good'), ordered, mixed]);
    expect('how' in back[0]!).toBe(false);
  });

  it('is refused when it does not fit the portion', () => {
    for (const how of [['letters'], ['letters', 'guess'], 'words']) {
      const bad = JSON.parse(exportBackup({ cards: [], attempts: [mixed] }));
      bad.attempts[0].how = how;
      expect(() => parseBackup(JSON.stringify(bad))).toThrow(/how/);
    }
  });

  it('counts as practised but not as remembered or written right', () => {
    const surahs = [{ n: 112, nameAr: '', nameEn: '', meaningEn: '', ayahs: 4, place: 'makkah' as const, startPage: 604 }];
    expect(surahProgress([], [ordered], surahs, NOW)[0]).toMatchObject({ started: 2, solid: 0, weak: 2 });
    expect(last14Days([ordered], NOW).at(-1)).toMatchObject({ ayahsWritten: 2, sessions: 1, wordsCorrect: 0 });
  });
});
