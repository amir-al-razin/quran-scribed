import type { ComposeLevel, ComposePart, WordUnit } from '../types.ts';
import { isLetterKeyId, makeComposeKey, sortKeyIds } from './characters.ts';
import { wordKeyIds } from './decompose.ts';

/** Maximum number of distinct letter keys shown at once in a single part. */
export const MAX_LETTER_KEYS = 14;

/**
 * Partition an ayah's words into the longest possible contiguous parts such that
 * each part requires at most MAX_LETTER_KEYS (14) distinct letter keys.
 *
 * Rules (docs/PLAN-V2.md section 1):
 * - Parts are as long as possible and never a single word unless the ayah ends there
 *   (or a single word itself exceeds the cap, which does not occur in the Quran).
 * - When greedy packing leaves a lone final word, try stealing the last word of
 *   the previous part so the final part has 2 words, if that keeps both parts <= 14 letters.
 * - Distinct letters appear first in hijāʾī order, then marks in fixed order.
 * - No needless key: every key in a part is used by at least one accepted solution in it.
 * - Parts cover all words [0, words.length) exactly once, in order.
 */
export function partsFor(words: readonly WordUnit[], level: ComposeLevel): ComposePart[] {
  if (words.length === 0) return [];

  const perWord = words.map((w) => wordKeyIds(w, level));
  const perWordLetters = perWord.map((ids) => {
    const s = new Set<string>();
    for (const k of ids) {
      if (isLetterKeyId(k)) s.add(k);
    }
    return s;
  });

  // First pass: greedy longest parts from left to right.
  const ranges: { fromWord: number; toWord: number }[] = [];
  let start = 0;
  while (start < words.length) {
    const usedLetters = new Set<string>();
    let end = start;
    while (end < words.length) {
      const wl = perWordLetters[end]!;
      let newCount = 0;
      for (const k of wl) {
        if (!usedLetters.has(k)) newCount++;
      }
      if (end > start && usedLetters.size + newCount > MAX_LETTER_KEYS) {
        break;
      }
      for (const k of wl) usedLetters.add(k);
      end++;
    }
    ranges.push({ fromWord: start, toWord: end });
    start = end;
  }

  // Second pass: avoid leaving a single-word final part if borrowing one word
  // from the previous part still respects MAX_LETTER_KEYS.
  if (ranges.length >= 2) {
    const last = ranges[ranges.length - 1]!;
    const prev = ranges[ranges.length - 2]!;
    if (last.toWord - last.fromWord === 1 && prev.toWord - prev.fromWord >= 3) {
      const candidateFrom = prev.toWord - 1;
      const tailLetters = new Set<string>();
      for (let i = candidateFrom; i < last.toWord; i++) {
        for (const k of perWordLetters[i]!) tailLetters.add(k);
      }
      if (tailLetters.size <= MAX_LETTER_KEYS) {
        prev.toWord = candidateFrom;
        last.fromWord = candidateFrom;
      }
    }
  }

  return ranges.map(({ fromWord, toWord }) => {
    const allIds = new Set<string>();
    for (let i = fromWord; i < toWord; i++) {
      for (const k of perWord[i]!) allIds.add(k);
    }
    const sorted = sortKeyIds(allIds);
    return {
      fromWord,
      toWord,
      keys: sorted.map(makeComposeKey),
    };
  });
}
