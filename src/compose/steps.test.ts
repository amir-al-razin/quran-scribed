import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { WordUnit } from '../types';
import {
  hiddenAt,
  hideOrder,
  hideParts,
  hideSteps,
  isNextTile,
  mixedTiles,
  orderResults,
  tileGroups,
  TILES_AT_ONCE,
  validTiles,
  wordText,
} from './index';

const surah = (n: number) =>
  JSON.parse(readFileSync(`public/data/ayahs/${String(n).padStart(3, '0')}.json`, 'utf8')) as WordUnit[][];
const ayah = (s: number, a: number) => surah(s)[a - 1]!;
const quran = Array.from({ length: 114 }, (_, i) => surah(i + 1)).flat();

describe('hiding an ayah little by little', () => {
  it('takes more steps for a longer ayah, and none for a very short one', () => {
    expect([1, 3, 4, 15, 16, 40].map((n) => hideSteps(n))).toEqual([0, 0, 2, 2, 3, 3]);
  });

  it('hides each word once, the same way each time, and everything at the last step', () => {
    for (let n = 1; n <= 130; n += 1) {
      expect([...hideOrder(n)].sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i));
      expect(hideOrder(n)).toEqual(hideOrder(n));
      const steps = hideSteps(n);
      let before = hiddenAt(n, 0, steps);
      expect(before.size).toBe(0);
      for (let step = 1; step <= steps; step += 1) {
        const now = hiddenAt(n, step, steps);
        expect(now.size).toBeGreaterThan(before.size);
        for (const i of before) expect(now.has(i)).toBe(true); // nothing comes back by itself
        before = now;
      }
      if (steps > 0) expect(before.size).toBe(n);
    }
  });

  it('spreads the hidden words over the ayah, never from one end', () => {
    for (let n = 4; n <= 130; n += 1) {
      const steps = hideSteps(n);
      for (let step = 1; step < steps; step += 1) {
        const hidden = hiddenAt(n, step, steps);
        const firstHalf = [...hidden].filter((i) => i < n / 2).length;
        expect(Math.abs(hidden.size - 2 * firstHalf), `${n} words, step ${step}`).toBeLessThanOrEqual(3);
        let run = 0;
        for (let i = 0; i < n; i += 1) {
          run = hidden.has(i) ? run + 1 : 0;
          expect(run, `${n} words, step ${step}`).toBeLessThanOrEqual(step === 1 ? 2 : 4);
        }
      }
    }
  });

  it('works through very long ayahs in parts that fit a screen', () => {
    expect(hideParts(ayah(112, 1))).toHaveLength(1);
    for (const words of quran.filter((w) => w.length > 40)) {
      const parts = hideParts(words);
      expect(parts[0]!.from).toBe(0);
      expect(parts.at(-1)!.to).toBe(words.length);
      parts.forEach((p, i) => {
        if (i) expect(p.from).toBe(parts[i - 1]!.to);
        expect(p.to - p.from).toBeLessThanOrEqual(28);
        expect(p.to - p.from).toBeGreaterThanOrEqual(9);
        expect(hideSteps(p.to - p.from, true)).toBeGreaterThan(0);
      });
    }
    expect(hideParts(ayah(2, 282)).length).toBeLessThanOrEqual(8);
  });
});

describe('putting the words in order', () => {
  it('shows a few words at a time, evenly, for every ayah', () => {
    for (let n = 1; n <= 130; n += 1) {
      const groups = tileGroups(n);
      const sizes = groups.map((g) => g.to - g.from);
      expect(sizes.reduce((a, b) => a + b, 0)).toBe(n);
      expect(Math.max(...sizes)).toBeLessThanOrEqual(TILES_AT_ONCE);
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
    }
  });

  it('mixes every group of the Quran the same way each time, and never leaves it in order', () => {
    quran.forEach((words, seed) => {
      for (const group of tileGroups(words.length)) {
        const mixed = mixedTiles(words, group, seed);
        expect(mixedTiles(words, group, seed)).toEqual(mixed);
        const right = Array.from({ length: group.to - group.from }, (_, i) => group.from + i);
        expect([...mixed].sort((a, b) => a - b)).toEqual(right);
        const texts = right.map((i) => wordText(words[i]!));
        if (new Set(texts).size > 1) expect(mixed.map((i) => wordText(words[i]!))).not.toEqual(texts);
      }
    });
  });

  it('takes either copy of a repeated word', () => {
    // 2:255 begins with "la" twice within reach; find any repeated pair in one group.
    const words = ayah(109, 4);
    const word = (h: string): WordUnit => ({ u: h, s: h });
    const abab = [word('a'), word('b'), word('a'), word('c')];
    expect(isNextTile(abab, [], 2)).toBe(true);
    expect(isNextTile(abab, [2], 1)).toBe(true);
    expect(isNextTile(abab, [2, 1], 0)).toBe(true);
    expect(isNextTile(abab, [2, 1], 2)).toBe(false); // already in place
    expect(validTiles(abab, [2, 1, 0, 3])).toEqual([2, 1, 0, 3]);
    expect(isNextTile(words, [], 1)).toBe(wordText(words[0]!) === wordText(words[1]!));
  });

  it('drops tiles of a damaged draft that cannot be in place', () => {
    const words = ayah(112, 1);
    expect(validTiles(words, undefined)).toEqual([]);
    expect(validTiles(words, [0, 1, 3])).toEqual([0, 1]);
    expect(validTiles(words, [0, 0])).toEqual([0]);
    expect(validTiles(words, [99])).toEqual([]);
  });

  it('marks a slip as close and a word missed twice as wrong', () => {
    expect(orderResults(3, [1, 2, 2]).map((r) => r.mark)).toEqual(['correct', 'close', 'wrong']);
  });
});
