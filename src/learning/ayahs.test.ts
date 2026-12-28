import { describe, expect, it } from 'vitest';
import type { Attempt, AyahRange } from '../types';
import { applyRating, ayahFacts, ayahKey, newCard, withoutUnwritten, type LearningCard } from './index';

const NOW = new Date(2026, 5, 10, 12).getTime();
const at = (from: number, to = from): AyahRange => ({ surah: 114, from, to });
const attempt = (range: AyahRange, more: Partial<Attempt> = {}): Attempt => ({
  id: `a${range.from}-${range.to}`, at: NOW, range, input: 'letters', marks: ['correct'], hintsUsed: 0, rating: 'good', ...more,
});
const card = (range: AyahRange): LearningCard => applyRating(newCard(range, NOW, { id: `c${range.from}` }), 'good', NOW);

describe('ayahFacts', () => {
  it('keeps a portion too old to tell as learned, without a number of writings', () => {
    const facts = ayahFacts([card(at(1, 3))], []);
    expect(facts.get(ayahKey(114, 2))).toEqual({ written: 0, firstWritten: NOW, learned: true });
  });

  it('does not call an ayah learned because of its card when the practice says it was ordered', () => {
    const facts = ayahFacts([card(at(1, 3))], [attempt(at(1, 3), { input: 'words', rating: 'hard' })]);
    expect(facts.get(ayahKey(114, 1))).toEqual({ written: 0, firstWritten: null, learned: false });
  });

  it('counts every writing, by letters, by hand and on paper', () => {
    const facts = ayahFacts([], [
      attempt(at(1)), attempt(at(1), { input: 'canvas' }), attempt(at(1), { input: 'paper' }), attempt(at(1), { input: 'words' }),
    ]);
    expect(facts.get(ayahKey(114, 1))!.written).toBe(3);
  });
});

describe('withoutUnwritten', () => {
  const mixed = attempt(at(1, 3), { how: ['letters', 'letters', 'words'], rating: 'hard' });

  it('takes a never written ayah out of its portion and keeps date and memory for the rest', () => {
    const c = card(at(1, 3));
    const { put, remove } = withoutUnwritten([c], [mixed]);
    expect(remove).toEqual([]);
    expect(put).toEqual([{ ...c, range: at(1, 2) }]);
    expect(withoutUnwritten(put, [mixed])).toEqual({ put: [], remove: [] });
  });

  it('splits around it when it was in the middle', () => {
    const c = card(at(1, 3));
    const { put } = withoutUnwritten([c], [attempt(at(1, 3), { how: ['letters', 'words', 'letters'] })]);
    expect(put.map((x) => x.range)).toEqual([at(1), at(3)]);
    expect(new Set(put.map((x) => x.id)).size).toBe(2);
    expect(put.every((x) => x.due === c.due)).toBe(true);
  });

  it('removes a portion that was only ordered, and leaves old and written ones alone', () => {
    const only = card(at(1, 3));
    expect(withoutUnwritten([only], [attempt(at(1, 3), { input: 'words' })])).toEqual({ put: [], remove: [only.id] });
    expect(withoutUnwritten([only], [])).toEqual({ put: [], remove: [] });
    const later = attempt(at(3), { at: NOW + 1 });
    expect(withoutUnwritten([only], [mixed, later])).toEqual({ put: [], remove: [] });
  });
});
