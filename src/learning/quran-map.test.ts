import { describe, expect, it } from 'vitest';
import type { Attempt, AyahRange } from '../types';
import {
  applyRating,
  ayahRuns,
  cardWaitDays,
  GROWING_DAYS,
  newCard,
  nextInSurah,
  quranMap,
  stageForWait,
  stageThresholds,
  STEADY_DAYS,
  STRONG_DAYS,
  type LearningCard,
} from './index';

const NOW = new Date(2026, 5, 10, 12).getTime();
const DAY = 86_400_000;

function card(range: AyahRange, wait: number, reviewedDaysAgo = 1): LearningCard {
  const lastReviewAt = NOW - reviewedDaysAgo * DAY;
  return {
    id: `${range.surah}:${range.from}-${range.to}`,
    range,
    createdAt: lastReviewAt,
    due: lastReviewAt + wait * DAY,
    state: 2,
    stability: 5,
    stabilityFast: 3,
    difficulty: 5,
    reps: 2,
    lapses: 0,
    scheduledDays: wait,
    learningStep: 0,
    lastReviewAt,
    scheduleStatus: 'review',
  } as unknown as LearningCard;
}
const attempt = (range: AyahRange, at = NOW - DAY): Attempt => ({
  id: `${range.surah}:${range.from}`,
  at,
  range,
  input: 'letters',
  marks: ['correct'],
  hintsUsed: 0,
  rating: 'good',
});
const at = (surah: number, from: number, to = from): AyahRange => ({ surah, from, to });

describe('quranMap', () => {
  it('holds all 6236 ayahs, none started for a new user', () => {
    const map = quranMap([], [], NOW, 90);
    expect(map).toHaveLength(114);
    expect(map.reduce((n, s) => n + s.total, 0)).toBe(6236);
    expect(map.every((s) => s.learned === 0 && s.strong === 0 && s.dueCount === 0)).toBe(true);
  });

  it('counts each ayah once, however many portions and practices hold it', () => {
    const map = quranMap(
      [card(at(112, 1, 3), 3), card(at(112, 2, 4), 3)],
      [attempt(at(112, 1, 3)), attempt(at(112, 2, 4)), attempt(at(112, 1))],
      NOW,
      90
    );
    expect(map[111]).toMatchObject({ total: 4, learned: 4, strong: 0 });
  });

  it('keeps an ayah learned after its portion was removed from revision', () => {
    expect(quranMap([], [attempt(at(113, 2))], NOW, 90)[112]!.ayahs).toEqual(['new', 'fresh', 'new', 'new', 'new']);
  });

  it('maps learned ayahs through fresh, growing, steady, and strong by rest days', () => {
    const map = quranMap(
      [
        card(at(1, 1), 1),
        card(at(1, 2), GROWING_DAYS),
        card(at(1, 3), STEADY_DAYS),
        card(at(1, 4), STRONG_DAYS - 1),
        card(at(1, 5), STRONG_DAYS),
      ],
      [],
      NOW,
      90
    );
    expect(map[0]!.ayahs.slice(0, 6)).toEqual(['fresh', 'growing', 'steady', 'steady', 'strong', 'new']);
    expect(map[0]).toMatchObject({ learned: 5, fresh: 1, growing: 1, steady: 2, strong: 1 });
  });

  it('is as strong as the weakest portion that holds the ayah', () => {
    const map = quranMap([card(at(114, 1, 3), 30), card(at(114, 3, 4), 2), card(at(114, 2, 2), 8)], [], NOW, 90);
    expect(map[113]!.ayahs).toEqual(['strong', 'steady', 'fresh', 'fresh', 'new', 'new']);
  });

  it('asks for no longer rest than the longest wait the user allows', () => {
    expect(quranMap([card(at(114, 1), 7)], [], NOW, 7)[113]!.strong).toBe(1);
    expect(quranMap([card(at(114, 1), 7)], [], NOW, 90)[113]!.strong).toBe(0);
    expect(quranMap([card(at(114, 1), 7)], [], NOW, 90)[113]!.steady).toBe(1);
  });

  it('scales thresholds monotonically for short maxInterval settings', () => {
    for (const max of [1, 2, 3, 5, 7, 10, 14, 30]) {
      const { growing, steady, strong } = stageThresholds(max);
      expect(growing).toBeGreaterThan(0);
      expect(growing).toBeLessThan(steady);
      expect(steady).toBeLessThan(strong);
      expect(strong).toBeLessThanOrEqual(Math.max(1, max));
      expect(stageForWait(0, max)).toBe('fresh');
      expect(stageForWait(growing, max)).toBe('growing');
      expect(stageForWait(steady, max)).toBe('steady');
      expect(stageForWait(strong, max)).toBe('strong');
    }
  });

  it('walks fresh -> growing -> steady -> strong on real spaced FSRS reviews', () => {
    let t = NOW;
    let c = newCard(at(112, 1), t);
    const stages: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      if (i > 0) t = c.due;
      c = applyRating(c, 'good', t);
      stages.push(stageForWait(cardWaitDays(c), 30));
    }
    expect(stages).toEqual(['fresh', 'growing', 'steady', 'strong']);
  });

  it('does not falsely jump stages on rapid same-day repeats', () => {
    let t = NOW;
    let c = newCard(at(112, 1), t);
    const stages: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      if (i > 0) t += 10 * 60_000;
      c = applyRating(c, 'good', t);
      stages.push(stageForWait(cardWaitDays(c), 30));
    }
    expect(stages).toEqual(['fresh', 'fresh', 'fresh', 'fresh']);
  });

  it('steps back down to fresh when forgotten on revision', () => {
    let t = NOW;
    let c = newCard(at(112, 1), t);
    for (let i = 0; i < 4; i += 1) {
      if (i > 0) t = c.due;
      c = applyRating(c, 'good', t);
    }
    expect(stageForWait(cardWaitDays(c), 30)).toBe('strong');
    t = c.due;
    c = applyRating(c, 'again', t);
    expect(stageForWait(cardWaitDays(c), 30)).toBe('fresh');
  });

  it('marks what is due and remembers the last practice', () => {
    const s = quranMap([card(at(67, 1, 2), 3, 5), card(at(67, 3, 4), 3, 1)], [], NOW, 90)[66]!;
    expect(s.due.slice(0, 5)).toEqual([true, true, false, false, false]);
    expect(s.dueCount).toBe(2);
    expect(s.lastPractised).toBe(NOW - DAY);
  });

  it('passes over ranges that are not in the Quran', () => {
    const map = quranMap([], [attempt(at(200, 1)), attempt(at(112, 3, 99))], NOW, 90);
    expect(map[111]!.learned).toBe(2);
    expect(map.reduce((n, s) => n + s.learned, 0)).toBe(2);
  });
});

describe('started', () => {
  const words = (range: AyahRange, when?: number): Attempt => ({ ...attempt(range, when), id: `w${range.from}`, input: 'words' });

  it('putting words in order starts an ayah and never makes it learned', () => {
    const s = quranMap([], [words(at(114, 3)), attempt(at(114, 1, 2))], NOW, 90)[113]!;
    expect(s.ayahs.slice(0, 4)).toEqual(['fresh', 'fresh', 'started', 'new']);
    expect(s).toMatchObject({ learned: 2, started: 1 });
    expect(s.written.slice(0, 4)).toEqual([true, true, false, false]);
  });

  it('a writing with too many mistakes is started, and a later bad one takes nothing back', () => {
    const bad = { ...attempt(at(112, 1), NOW - 5), id: 'bad', rating: 'again' as const };
    expect(quranMap([card(at(112, 1), 1)], [bad], NOW, 90)[111]!.ayahs[0]).toBe('started');
    expect(quranMap([], [attempt(at(112, 1), NOW - 9), bad], NOW, 90)[111]!.ayahs[0]).toBe('fresh');
  });

  it('reads how each ayah of an older practice was answered', () => {
    const mixed: Attempt = { ...attempt(at(112, 1, 3)), how: ['letters', 'words', 'paper'] };
    expect(quranMap([], [mixed], NOW, 90)[111]!.ayahs).toEqual(['fresh', 'started', 'fresh', 'new']);
  });

  it('unfinished work is started', () => {
    const s = quranMap([], [], NOW, 90, new Set([112_002]))[111]!;
    expect(s.ayahs).toEqual(['new', 'started', 'new', 'new']);
    expect(nextInSurah(s, [], NOW)).toEqual({ kind: 'new', range: at(112, 1, 3) });
  });
});

describe('ayahRuns', () => {
  it('joins neighbours', () => {
    const learned = [true, true, true, false, false, false, true];
    expect(ayahRuns(1, (i) => learned[i]!, 7)).toEqual([at(1, 1, 3), at(1, 7)]);
    expect(ayahRuns(1, () => false, 7)).toEqual([]);
  });
});

describe('nextInSurah', () => {
  const next = (cards: LearningCard[], surah = 112) => nextInSurah(quranMap(cards, [], NOW, 90)[surah - 1]!, cards, NOW);

  it('offers what is due first, the longest waiting one', () => {
    expect(next([card(at(112, 1), 3, 4), card(at(112, 2), 3, 8)])).toEqual({ kind: 'due', range: at(112, 2) });
  });
  it('then up to three new ayahs in a row', () => {
    expect(next([])).toEqual({ kind: 'new', range: at(112, 1, 3) });
    expect(next([card(at(112, 1), 9)])).toEqual({ kind: 'new', range: at(112, 2, 4) });
    expect(next([card(at(112, 1), 9), card(at(112, 3), 9)])).toEqual({ kind: 'new', range: at(112, 2) });
  });
  it('then the portion that comes back soonest', () => {
    expect(next([card(at(112, 1, 2), 20), card(at(112, 3, 4), 9)])).toEqual({ kind: 'again', range: at(112, 3, 4) });
  });
  it('offers the start of a learned surah that has no portions left', () => {
    const s = quranMap([], [attempt(at(108, 1, 3))], NOW, 90)[107]!;
    expect(nextInSurah(s, [], NOW)).toEqual({ kind: 'again', range: at(108, 1, 3) });
  });
});
