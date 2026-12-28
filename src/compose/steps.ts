import type { Mark, WordResult, WordUnit } from '../types.ts';
import { partsFor } from './parts.ts';

/**
 * The easier steps before writing: hiding an ayah little by little, and putting its words in order.
 * Everything here gives the same answer each time for the same ayah, so a step can be left and
 * opened again without saving more than a few numbers.
 */

/** A longer ayah is hidden one part at a time. */
const WHOLE_AYAH_WORDS = 40;
const PART_WORDS = 22;
/** So many word tiles are on the screen at once, at most. */
export const TILES_AT_ONCE = 8;

export interface WordSpan {
  from: number;
  /** One past the last word. */
  to: number;
}

/** The shown spelling, which is also what makes two words of an ayah the same. */
export function wordText(word: WordUnit): string {
  return word.h ?? word.u;
}

/** The parts an ayah is hidden in: one, unless it is very long. */
export function hideParts(words: readonly WordUnit[]): WordSpan[] {
  if (words.length <= WHOLE_AYAH_WORDS) return [{ from: 0, to: words.length }];
  // Even parts, each cut at the nearest border of the letter keyboard's own parts.
  const borders = partsFor(words, 'letters').map((p) => p.toWord);
  const count = Math.ceil(words.length / PART_WORDS);
  const cuts = new Set([0, words.length]);
  for (let i = 1; i < count; i += 1) {
    const ideal = (i * words.length) / count;
    cuts.add(borders.reduce((best, b) => (Math.abs(b - ideal) < Math.abs(best - ideal) ? b : best), words.length));
  }
  const sorted = [...cuts].sort((a, b) => a - b);
  return sorted.slice(1).map((to, i) => ({ from: sorted[i]!, to }));
}

/** How many taps hide this many words completely. */
export function hideSteps(wordCount: number, ofLongAyah = false): number {
  if (wordCount <= 3) return ofLongAyah ? 1 : 0;
  return wordCount <= 15 || ofLongAyah ? 2 : 3;
}

/**
 * Word positions in the order they are hidden. Steps of the golden ratio never bunch up, so any
 * first few of them are spread over the whole length.
 */
export function hideOrder(wordCount: number): number[] {
  const place = (i: number) => ((i + 1) * 0.6180339887498949) % 1;
  return Array.from({ length: wordCount }, (_, i) => i).sort((a, b) => place(a) - place(b));
}

/** Positions hidden after this many steps. */
export function hiddenAt(wordCount: number, step: number, steps: number): Set<number> {
  if (steps <= 0 || step <= 0) return new Set();
  return new Set(hideOrder(wordCount).slice(0, Math.floor((wordCount * Math.min(step, steps)) / steps)));
}

/** The ayah in groups small enough for the screen, as even as they can be. */
export function tileGroups(wordCount: number): WordSpan[] {
  const count = Math.ceil(wordCount / TILES_AT_ONCE);
  return Array.from({ length: count }, (_, g) => ({
    from: Math.round((g * wordCount) / count),
    to: Math.round(((g + 1) * wordCount) / count),
  }));
}

/** The words of one group, mixed. Never in the right order, unless they all look the same. */
export function mixedTiles(words: readonly WordUnit[], group: WordSpan, seed: number): number[] {
  const tiles = Array.from({ length: group.to - group.from }, (_, i) => group.from + i);
  let state = (seed * 7919 + group.from * 104729 + 1) >>> 0;
  const random = () => {
    state = (Math.imul(state ^ (state >>> 15), 2246822519) + 3266489917) >>> 0;
    return (state ^ (state >>> 13)) >>> 0;
  };
  for (let i = tiles.length - 1; i > 0; i -= 1) {
    const j = random() % (i + 1);
    [tiles[i], tiles[j]] = [tiles[j]!, tiles[i]!];
  }
  const text = (i: number) => wordText(words[i]!);
  if (tiles.every((t, i) => text(t) === text(group.from + i))) {
    const other = tiles.findIndex((t) => text(t) !== text(tiles[0]!));
    if (other > 0) [tiles[0], tiles[other]] = [tiles[other]!, tiles[0]!];
  }
  return tiles;
}

/** Keep only tiles that really are in place, whatever an older or damaged draft holds. */
export function validTiles(words: readonly WordUnit[], placed: readonly number[] | undefined): number[] {
  const out: number[] = [];
  const groups = tileGroups(words.length);
  for (const tile of placed ?? []) {
    if (!isNextTile(words, out, tile)) break;
    const group = groups.find((g) => out.length >= g.from && out.length < g.to)!;
    if (tile < group.from || tile >= group.to) break;
    out.push(tile);
  }
  return out;
}

/** Whether this tile holds the word that comes next. Words that look the same stand in for each other. */
export function isNextTile(words: readonly WordUnit[], placed: readonly number[], tile: number): boolean {
  const next = words[placed.length];
  const word = words[tile];
  return !!next && !!word && !placed.includes(tile) && wordText(word) === wordText(next);
}

/** One wrong tap is a slip; more than one means the word was not known. */
export function orderResults(wordCount: number, misses: readonly number[] = []): WordResult[] {
  return Array.from({ length: wordCount }, (_, index) => {
    const wrong = misses.filter((m) => m === index).length;
    const mark: Mark = wrong === 0 ? 'correct' : wrong === 1 ? 'close' : 'wrong';
    return { index, mark, source: 'auto' };
  });
}
