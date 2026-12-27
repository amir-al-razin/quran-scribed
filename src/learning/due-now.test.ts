import { describe, expect, it } from 'vitest';
import { applyRating, dueCards, dueNowCards, newCard } from './index';

describe('dueNowCards', () => {
  const now = new Date(2026, 11, 27, 9, 0).getTime();
  const range = { surah: 112, from: 1, to: 4 };

  it('lets a portion practised today rest until its next step', () => {
    const card = applyRating(newCard(range, now), 'good', now);
    expect(dueCards([card], now)).toHaveLength(1);
    expect(dueNowCards([card], now)).toHaveLength(0);
    expect(dueNowCards([card], card.due)).toHaveLength(1);
  });

  it('offers a portion due later today from the morning when it was last practised before today', () => {
    const card = {
      ...applyRating(newCard(range, now - 86_400_000), 'good', now - 86_400_000),
      due: now + 5 * 3_600_000,
    };
    expect(dueNowCards([card], now)).toHaveLength(1);
  });
});
