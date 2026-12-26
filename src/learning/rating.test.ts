import { describe, expect, it } from 'vitest';
import type { Mark } from '../types';
import { suggestRating } from './index';

const marks = (...m: Mark[]): Mark[] => m;

describe('suggestRating', () => {
  it('uses the exact 0.6 border for again', () => {
    // All close = 0.6 exactly: not again, and below 0.85 -> hard.
    const allClose = suggestRating({ marks: marks('close', 'close', 'close'), hintsUsed: 0 });
    expect(allClose.score).toBe(0.6);
    expect(allClose.rating).toBe('hard');

    // 3 correct + 2 wrong = 0.6 exactly, but any wrong is hard (not again).
    const threeOfFive = suggestRating({
      marks: marks('correct', 'correct', 'correct', 'wrong', 'wrong'),
      hintsUsed: 0,
    });
    expect(threeOfFive.score).toBe(0.6);
    expect(threeOfFive.rating).toBe('hard');

    // 1 correct + 1 wrong = 0.5 -> again.
    const half = suggestRating({ marks: marks('correct', 'wrong'), hintsUsed: 0 });
    expect(half.score).toBe(0.5);
    expect(half.rating).toBe('again');

    // 2 correct + 2 wrong = 0.5 -> again.
    expect(
      suggestRating({ marks: marks('correct', 'correct', 'wrong', 'wrong'), hintsUsed: 0 }).rating,
    ).toBe('again');
  });

  it('uses the exact 0.85 border for good', () => {
    // (5 + 0.6*3) / 8 = 0.85 exactly -> good.
    const exact = suggestRating({
      marks: marks('correct', 'correct', 'correct', 'correct', 'correct', 'close', 'close', 'close'),
      hintsUsed: 0,
    });
    expect(exact.score).toBe(0.85);
    expect(exact.rating).toBe('good');

    // (10 + 0.6*6) / 16 = 0.85 exactly -> good.
    const exact2 = suggestRating({
      marks: marks(
        ...Array<Mark>(10).fill('correct'),
        ...Array<Mark>(6).fill('close'),
      ),
      hintsUsed: 0,
    });
    expect(exact2.score).toBe(0.85);
    expect(exact2.rating).toBe('good');

    // (4 + 0.6*3) / 7 = 0.828... -> hard.
    const below = suggestRating({
      marks: marks('correct', 'correct', 'correct', 'correct', 'close', 'close', 'close'),
      hintsUsed: 0,
    });
    expect(below.score).toBeLessThan(0.85);
    expect(below.rating).toBe('hard');

    // (8 + 0.6*5) / 13 = 0.846... -> hard (3*C < 5*N).
    const below2 = suggestRating({
      marks: marks(
        ...Array<Mark>(8).fill('correct'),
        ...Array<Mark>(5).fill('close'),
      ),
      hintsUsed: 0,
    });
    expect(below2.score).toBeCloseTo(0.846, 3);
    expect(below2.rating).toBe('hard');
  });

  it('any wrong word makes it hard even with a high score', () => {
    const result = suggestRating({
      marks: marks(
        ...Array<Mark>(9).fill('correct'),
        'wrong',
      ),
      hintsUsed: 0,
    });
    expect(result.score).toBe(0.9);
    expect(result.rating).toBe('hard');
    expect(result.reason).toContain('wrong');
  });

  it('any hint makes it hard even when every word is correct', () => {
    const result = suggestRating({ marks: marks('correct', 'correct', 'correct'), hintsUsed: 1 });
    expect(result.score).toBe(1);
    expect(result.rating).toBe('hard');
    expect(result.reason).toContain('hint');
    expect(suggestRating({ marks: marks('correct'), hintsUsed: 0 }).rating).toBe('good');
  });

  it('all correct with no hints is good, and easy is never suggested', () => {
    const result = suggestRating({ marks: marks('correct', 'correct'), hintsUsed: 0 });
    expect(result.rating).toBe('good');
    expect(result.score).toBe(1);
    expect(result.reason).toMatch(/no wrong words/i);
    expect(result.reason).not.toMatch(/0\.\d+/);

    const alphabet: Mark[] = ['correct', 'close', 'wrong'];
    for (const a of alphabet) {
      for (const b of alphabet) {
        for (const c of alphabet) {
          for (const hints of [0, 1]) {
            const r = suggestRating({ marks: [a, b, c], hintsUsed: hints });
            expect(r.rating).not.toBe('easy');
            expect(r.score).toBeGreaterThanOrEqual(0);
            expect(r.score).toBeLessThanOrEqual(1);
            expect(r.reason.length).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it('handles empty marks and invalid marks safely', () => {
    const empty = suggestRating({ marks: [], hintsUsed: 0 });
    expect(empty.rating).toBe('again');
    expect(empty.score).toBe(0);
    expect(empty.reason.length).toBeGreaterThan(0);

    const invalid = suggestRating({
      marks: ['correct', 'bogus' as Mark],
      hintsUsed: 0,
    });
    expect(invalid.score).toBe(0.5);
    expect(invalid.rating).toBe('again');
  });

  it('treats negative hints as no hint', () => {
    const result = suggestRating({ marks: marks('correct', 'correct'), hintsUsed: -2 });
    expect(result.rating).toBe('good');
  });
});
