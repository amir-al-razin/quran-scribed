import type { Mark } from '../types';
import type { RatingSuggestion } from './types';

/**
 * Suggested rating from word marks (the user can always choose another):
 *   score = (correct + 0.6 * close) / all words
 *   again if score < 0.6
 *   hard  if any word is wrong, any hint was used, or score < 0.85
 *   good  otherwise
 * Easy is offered by the UI but never suggested.
 *
 * Threshold comparisons use integers (10*C + 6*N vs 6*total / 17*total) so
 * exact borders such as 0.85 cannot flip because of floating point error.
 */
export function suggestRating(input: {
  marks: Mark[];
  hintsUsed: number;
}): RatingSuggestion {
  if (!input || !Array.isArray(input.marks)) {
    throw new TypeError('suggestRating expects { marks: Mark[], hintsUsed: number }');
  }
  const { marks } = input;
  const hintsRaw = input.hintsUsed;
  const hints = typeof hintsRaw === 'number' && Number.isFinite(hintsRaw) && hintsRaw > 0 ? hintsRaw : 0;

  const total = marks.length;
  if (total === 0) {
    return {
      rating: 'again',
      score: 0,
      reason: 'No words were marked, so the attempt cannot be counted as recalled.',
    };
  }

  let correct = 0;
  let close = 0;
  let wrong = 0;
  for (const mark of marks) {
    if (mark === 'correct') correct++;
    else if (mark === 'close') close++;
    else wrong++;
  }

  // 10*score = (10*correct + 6*close) / total
  const weighted10 = 10 * correct + 6 * close;
  const score = weighted10 / (10 * total);

  // score < 0.6  <=>  10*C + 6*N < 6*total
  const belowAgain = weighted10 < 6 * total;
  // score < 0.85 <=>  20*C + 12*N < 17*total
  const belowHard = 20 * correct + 12 * close < 17 * total;

  const detail: string[] = [];
  if (wrong > 0) detail.push(`${wrong} wrong word${wrong === 1 ? '' : 's'}`);
  if (close > 0 && wrong === 0 && hints === 0) detail.push(`${close} close word${close === 1 ? '' : 's'}`);
  if (hints > 0) detail.push(`${hints} hint${hints === 1 ? '' : 's'} used`);

  if (belowAgain) {
    return {
      rating: 'again',
      score,
      reason: detail.length > 0 ? `Too many missed words (${detail.join(', ')}).` : 'Too many words were missed.',
    };
  }

  if (wrong > 0 || hints > 0 || belowHard) {
    return {
      rating: 'hard',
      score,
      reason: detail.length > 0 ? `${detail.join(', ')}.` : 'Several words were only close.',
    };
  }

  return {
    rating: 'good',
    score,
    reason: 'No wrong words or hints.',
  };
}
