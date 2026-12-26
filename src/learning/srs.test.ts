import { describe, expect, it } from 'vitest';
import { DefaultScheduler, Rating as FsrsRating } from 'ts-fsrs';
import type { AyahRange, Rating } from '../types';
import { applyRating, dueCards, newCard, previewRatings } from './index';

const RANGE: AyahRange = { surah: 2, from: 255, to: 257 };
const RATINGS: Rating[] = ['again', 'hard', 'good', 'easy'];

function local(y: number, mo: number, d: number, h = 12, mi = 0, s = 0, ms = 0): number {
  return new Date(y, mo, d, h, mi, s, ms).getTime();
}

describe('newCard and card shape', () => {
  it('creates a plain JSON card with the requested range and id', () => {
    const now = local(2026, 0, 1, 10);
    const card = newCard(RANGE, now);
    expect(card.range).toEqual(RANGE);
    expect(card.createdAt).toBe(now);
    expect(card.due).toBe(now);
    expect(card.reps).toBe(0);
    expect(card.lapses).toBe(0);
    expect(card.lastReviewAt).toBeNull();
    expect(card.state).toBe(0);
    expect(Number.isFinite(card.stability)).toBe(true);
    expect(Number.isFinite(card.stabilityFast)).toBe(true);
    expect(JSON.parse(JSON.stringify(card))).toEqual(card);
    expect(newCard(RANGE, now, { id: 'my-id' }).id).toBe('my-id');
  });

  it('rejects invalid ranges and times', () => {
    expect(() => newCard({ surah: 0, from: 1, to: 1 }, 0)).toThrow();
    expect(() => newCard({ surah: 115, from: 1, to: 1 }, 0)).toThrow();
    expect(() => newCard({ surah: 2, from: 287, to: 287 }, 0)).toThrow();
    expect(() => newCard({ surah: 2, from: 5, to: 4 }, 0)).toThrow();
    expect(() => newCard({ surah: 1, from: 1, to: 7 }, new Date('invalid'))).toThrow();
    expect(() => newCard({ surah: 1, from: 1, to: 7 }, Number.NaN)).toThrow();
  });
});

describe('previewRatings and applyRating', () => {
  it('previews all four ratings without mutating the card', async () => {
    const now = local(2026, 0, 1, 12);
    const card = newCard(RANGE, now);
    const before = JSON.stringify(card);
    const preview = previewRatings(card, now);
    expect(JSON.stringify(card)).toBe(before);
    expect(Object.keys(preview).sort()).toEqual(['again', 'easy', 'good', 'hard']);
    for (const rating of RATINGS) {
      expect(Number.isFinite(preview[rating])).toBe(true);
    }
    // Again returns in the same session.
    expect(preview.again).toBe(now);
    expect(preview.hard).toBeGreaterThan(now);
    expect(preview.good).toBeGreaterThan(now);
    expect(preview.easy).toBeGreaterThan(now);

    // Matches the reference DefaultScheduler for the same config.
    const scheduler = await DefaultScheduler({
      desiredRetention: 0.95,
      maximumInterval: 30,
      enableFuzz: false,
    });
    const ref = scheduler.newCard({ now: new Date(now), cardId: card.id });
    for (const rating of RATINGS) {
      const grade =
        rating === 'again'
          ? FsrsRating.Again
          : rating === 'hard'
            ? FsrsRating.Hard
            : rating === 'good'
              ? FsrsRating.Good
              : FsrsRating.Easy;
      const expected = scheduler.review({ card: ref, grade, now: new Date(now) });
      if (rating !== 'again') expect(preview[rating]).toBe(expected.card.dueAt.getTime());
      const applied = applyRating(card, rating, now);
      expect(applied.state).toBe(expected.card.state);
      expect(applied.stability).toBe(expected.card.stability);
      expect(applied.stabilityFast).toBe(expected.card.stabilityFast);
      expect(applied.difficulty).toBe(expected.card.difficulty);
      expect(applied.reps).toBe(expected.card.reps);
      expect(applied.lapses).toBe(expected.card.lapses);
      expect(applied.scheduledDays).toBe(expected.card.scheduledDays);
      expect(applied.learningStep).toBe(expected.card.learningStep);
    }
  });

  it('an again card returns in the same session and is due immediately', () => {
    const now = local(2026, 0, 1, 12);
    const card = newCard(RANGE, now);
    const again = applyRating(card, 'again', now);
    expect(again.due).toBe(now);
    expect(dueCards([again], now).map((c) => c.id)).toContain(again.id);
    expect(previewRatings(again, now).again).toBe(now);
    // A new card has no lapse yet; a graduated review card that lapses does.
    expect(again.lapses).toBe(0);
    const reviewed = applyRating(card, 'easy', now);
    expect(reviewed.state).toBe(2);
    const lapsed = applyRating(reviewed, 'again', reviewed.due);
    expect(lapsed.lapses).toBe(reviewed.lapses + 1);
  });

  it('never mutates the input card when applying a rating', () => {
    const now = local(2026, 0, 1, 12);
    const card = newCard(RANGE, now);
    const before = JSON.stringify(card);
    const next = applyRating(card, 'good', now);
    expect(JSON.stringify(card)).toBe(before);
    expect(next).not.toBe(card);
    expect(next.range).toEqual(card.range);
    expect(next.range).not.toBe(card.range);
  });

  it('rejects unknown ratings', () => {
    const now = local(2026, 0, 1, 12);
    const card = newCard(RANGE, now);
    expect(() => applyRating(card, 'manual' as Rating, now)).toThrow();
  });
});

describe('dueCards, local day and clock changes', () => {
  it('treats something due later today as due today, but not tomorrow', () => {
    const now = local(2026, 0, 15, 8, 0);
    const card = newCard(RANGE, now);
    const dueLaterToday = { ...card, id: 'later-today', due: local(2026, 0, 15, 23, 30) };
    const dueTomorrow = { ...card, id: 'tomorrow', due: local(2026, 0, 16, 0, 0) };
    const dueNow = { ...card, id: 'now', due: now };
    const due = dueCards([dueTomorrow, dueLaterToday, dueNow], now);
    expect(due.map((c) => c.id)).toEqual(['now', 'later-today']);
  });

  it('handles month and year ends', () => {
    const now = local(2026, 11, 31, 23, 30);
    const card = newCard(RANGE, now);
    const laterToday = { ...card, id: 'dec31', due: local(2026, 11, 31, 23, 59) };
    const newYear = { ...card, id: 'jan1', due: local(2027, 0, 1, 0, 0) };
    expect(dueCards([newYear, laterToday], now).map((c) => c.id)).toEqual(['dec31']);

    // A card due on the last day of a 31-day month is due all day.
    const midMonth = local(2026, 0, 31, 6, 0);
    expect(dueCards([{ ...card, id: 'jan31', due: local(2026, 0, 31, 22, 0) }], midMonth)).toHaveLength(1);
    // A card due on Feb 1 is not due on Jan 31.
    expect(dueCards([{ ...card, id: 'feb1', due: local(2026, 1, 1, 0, 0) }], midMonth)).toHaveLength(0);
  });

  it('sorts due cards in mushaf order even when they were added out of order', () => {
    const now = local(2026, 0, 1, 12);
    const mk = (id: string, range: AyahRange) => ({ ...newCard(range, now), id });
    const cards = [
      mk('s112', { surah: 112, from: 1, to: 4 }),
      mk('s2-255', { surah: 2, from: 255, to: 257 }),
      mk('s1', { surah: 1, from: 1, to: 7 }),
      mk('s2-1', { surah: 2, from: 1, to: 5 }),
      mk('s2-255-b', { surah: 2, from: 255, to: 260 }),
    ];
    expect(dueCards(cards, now).map((c) => c.id)).toEqual([
      's1',
      's2-1',
      's2-255',
      's2-255-b',
      's112',
    ]);
  });

  it('respects the 30 day limit by default and a configurable limit', () => {
    const start = local(2026, 0, 1, 12);
    let card = newCard(RANGE, start);
    let now = start;
    for (let i = 0; i < 15; i++) {
      card = applyRating(card, 'easy', now);
      expect(card.scheduledDays).toBeLessThanOrEqual(30);
      expect(card.due - now).toBeLessThanOrEqual(30 * 86_400_000 + 1);
      now = card.due;
    }
    // It actually reaches the cap.
    expect(card.scheduledDays).toBe(30);

    let limited = newCard(RANGE, start);
    let t = start;
    for (let i = 0; i < 8; i++) {
      limited = applyRating(limited, 'good', t, { maxGapDays: 7 });
      expect(limited.scheduledDays).toBeLessThanOrEqual(7);
      expect(limited.due - t).toBeLessThanOrEqual(7 * 86_400_000 + 1);
      t = limited.due;
    }
    expect(previewRatings(limited, t, { maxGapDays: 7 }).easy - t).toBeLessThanOrEqual(
      7 * 86_400_000 + 1,
    );
    expect(() => previewRatings(limited, t, { maxGapDays: 0 })).toThrow();
    expect(() => applyRating(limited, 'good', t, { maxGapDays: -5 })).toThrow();
  });

  it('survives the clock moving backwards', () => {
    const now = local(2026, 2, 10, 12);
    let card = newCard(RANGE, now);
    card = applyRating(card, 'good', now);
    const dueBefore = card.due;

    const earlier = local(2026, 2, 9, 12);
    expect(dueCards([card], earlier)).toHaveLength(0);
    expect(() => previewRatings(card, earlier)).not.toThrow();
    const preview = previewRatings(card, earlier);
    for (const r of RATINGS) expect(preview[r]).toBeGreaterThanOrEqual(now);

    const reviewedBack = applyRating(card, 'good', earlier);
    expect(reviewedBack.due).toBeGreaterThanOrEqual(now);
    expect(reviewedBack.lastReviewAt).toBeGreaterThanOrEqual(now);
    expect(reviewedBack.due).toBeGreaterThanOrEqual(reviewedBack.lastReviewAt!);

    // A card whose due is in the future relative to the moved-back clock is not due.
    expect(dueCards([{ ...card, due: dueBefore }], earlier)).toHaveLength(0);
  });

  it('handles empty card lists', () => {
    expect(dueCards([], local(2026, 0, 1))).toEqual([]);
  });
});
