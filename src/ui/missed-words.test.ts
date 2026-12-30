import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { WordUnit } from '../types';
import { solution } from '../compose';
import { finishMissed, MOST_WORDS, nextMissed, startMissed } from './components/MissedWords';

const words = (JSON.parse(readFileSync('public/data/ayahs/112.json', 'utf8')) as WordUnit[][])[0]!;
const keysOf = (i: number) => solution(words[i]!, 'letters');

describe('practice of missed words', () => {
  it('goes through the words once when all are right', () => {
    let now = startMissed([{ ayah: 1, word: 0 }, { ayah: 1, word: 2 }]);
    for (const i of [0, 2]) now = finishMissed({ ...now, keys: keysOf(i) }, words, 'letters');
    expect(now).toMatchObject({ queue: [], right: 2, total: 2 });
  });

  it('brings a word that was missed again back once, at the end', () => {
    let now = startMissed([{ ayah: 1, word: 0 }, { ayah: 1, word: 2 }]);
    now = finishMissed({ ...now, keys: keysOf(1) }, words, 'letters');
    expect(now.shown).toBe(true);
    now = nextMissed(now);
    expect(now.queue).toEqual([{ ayah: 1, word: 2, again: false }, { ayah: 1, word: 0, again: true }]);
    now = finishMissed({ ...now, keys: keysOf(2) }, words, 'letters');
    now = nextMissed(finishMissed({ ...now, keys: keysOf(1) }, words, 'letters'));
    expect(now).toMatchObject({ queue: [], right: 1, total: 2 });
  });

  it('does nothing without letters', () => {
    const now = startMissed([{ ayah: 1, word: 0 }]);
    expect(finishMissed(now, words, 'letters')).toBe(now);
    expect(nextMissed(now)).toBe(now);
  });

  it('stays short: weak steps and words missed often come first, in the order of the text', () => {
    const many = Array.from({ length: 14 }, (_, i) => ({ ayah: 1 + Math.floor(i / 7), word: i % 7, join: i === 7 }));
    const now = startMissed(many, new Map([['2:6', 3], ['2:5', 1]]));
    expect(now.total).toBe(MOST_WORDS);
    const at = now.queue.map((q) => `${q.ayah}:${q.word}`);
    expect(at).toContain('2:0');
    expect(at).toContain('2:6');
    expect(at).not.toContain('2:5');
    expect(at).toEqual([...at].sort());
  });
});
