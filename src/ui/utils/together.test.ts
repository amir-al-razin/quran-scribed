import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { TypedWord, WordUnit } from '../../types';
import { isWritten, type DraftAyahItem } from '../../db';
import { checkTogether, evaluateLettersAnswer, solution } from '../../compose';
import { applyCheck, breakAll, changeRun, joinRun, makeRuns, placeInRun, reopenRun, runLength, stepStarts } from './together';

const SURAH = 112;
const all = JSON.parse(readFileSync(`public/data/ayahs/${SURAH}.json`, 'utf8')) as WordUnit[][];
const words = new Map<number, WordUnit[]>();
for (let a = 1; a <= 4; a += 1) words.set(a, all[a - 1]!);
const wordsOf = (a: number) => words.get(a)!;
const typed = (ayah: number): TypedWord[] => wordsOf(ayah).map((w) => ({ keys: solution(w, 'letters') }));

const item = (ayah: number, patch: Partial<DraftAyahItem> = {}): DraftAyahItem => ({
  ayah,
  hintsUsed: 0,
  inputType: 'letters',
  ink: null,
  typedWords: [{ keys: [] }],
  results: [],
  ...patch,
});
const four = () => [1, 2, 3, 4].map((a) => item(a));
const write = (items: DraftAyahItem[], letters: TypedWord[]) =>
  items.map((i) => (i.together ? { ...i, together: { ...i.together, typedWords: letters, activeWord: letters.length - 1 } } : i));
const check = (items: DraftAyahItem[], index = 0) => {
  const group = items.slice(index, index + runLength(items, index));
  return applyCheck(items, index, checkTogether(items[index]!.together!.typedWords, group.map((i) => wordsOf(i.ayah)), 'letters'), wordsOf);
};

describe('ayahs written in one go', () => {
  it('puts a short surah in one group, with one text', () => {
    const items = makeRuns(four(), wordsOf);
    expect(stepStarts(items)).toEqual([0]);
    expect(runLength(items, 0)).toBe(4);
    expect(items[0]!.together).toMatchObject({ to: 4, whole: 4, typedWords: [{ keys: [] }] });
  });

  it('leaves out ayahs with a result or another kind of work, and takes letters along', () => {
    const items = makeRuns(
      [
        item(1, { attemptId: 'x', results: evaluateLettersAnswer(typed(1), wordsOf(1), 'letters').results }),
        item(2, { typedWords: typed(2) }),
        item(3),
        item(4, { inputType: 'canvas' }),
      ],
      wordsOf
    );
    expect(stepStarts(items)).toEqual([0, 1, 3]);
    expect(items[1]!.together).toMatchObject({ to: 3, activeWord: 2 });
    expect(items[1]!.together!.typedWords).toEqual([...typed(2), { keys: [] }]);
  });

  it('gives the letters back when the user goes one by one, and joins them again', () => {
    const letters = [...typed(1), ...typed(2), { keys: [] }];
    const items = write(makeRuns(four(), wordsOf), letters);
    const alone = breakAll(items, wordsOf, 'letters');
    expect(alone.every((i) => !i.together)).toBe(true);
    expect(alone.map((i) => i.typedWords!.filter((w) => w.keys.length > 0).length)).toEqual([4, 2, 0, 0]);
    expect(makeRuns(alone, wordsOf)[0]!.together!.typedWords).toEqual(letters);
  });

  it('gives every ayah its own results after one check', () => {
    const letters = [1, 2, 3, 4].flatMap(typed);
    letters[4] = { keys: letters[4]!.keys.slice(0, -1) };
    const items = check(write(makeRuns(four(), wordsOf), letters));
    expect(items.every(isWritten)).toBe(true);
    expect(items.map((i) => i.results.filter((r) => r.mark !== 'correct').length)).toEqual([0, 1, 0, 0]);
    expect(items.map((i) => i.firstResults!.length)).toEqual([1, 2, 3, 4].map((a) => wordsOf(a).length));
  });

  it('marks an ayah that was left out as missed, and says nothing about those not reached', () => {
    const items = check(write(makeRuns(four(), wordsOf), [...typed(1), ...typed(3)]));
    expect(items[1]).toMatchObject({ skipped: true });
    expect(items[1]!.results.every((r) => r.mark === 'wrong')).toBe(true);
    expect(isWritten(items[1]!)).toBe(true);
    expect(items[2]!.results.every((r) => r.mark === 'correct')).toBe(true);
    expect(items[3]!.results).toEqual([]);
    expect(isWritten(items[3]!)).toBe(false);
    expect(stepStarts(items)).toEqual([0, 3]);
  });

  it('is a plain single ayah again when only the first one was written', () => {
    const items = makeRuns(check(write(makeRuns(four(), wordsOf), typed(1))), wordsOf);
    expect(items[0]!.together).toBeUndefined();
    expect(stepStarts(items)).toEqual([0, 1]);
    expect(runLength(items, 1)).toBe(3);
  });

  it('keeps the first try when the answer is changed after the check', () => {
    const first = [1, 2, 3].flatMap(typed);
    first.splice(4, 1);
    const checked = makeRuns(check(write(makeRuns(four(), wordsOf), first)), wordsOf);
    const open = reopenRun(checked, 0);
    expect(runLength(open, 0)).toBe(4);
    const again = check(write(open, [1, 2, 3, 4].flatMap(typed)));
    expect(again[1]!.results.every((r) => r.mark === 'correct')).toBe(true);
    expect(again[1]!.firstResults!.filter((r) => r.mark !== 'correct')).toHaveLength(1);
    expect(again[3]!.firstResults!.every((r) => r.mark === 'correct')).toBe(true);
  });

  it('shows the group as one text and gives changes back to the right ayah', () => {
    const sizes = [1, 2, 3, 4].map((a) => wordsOf(a).length);
    let items = makeRuns(four(), wordsOf);
    items = changeRun(items, 0, sizes, { hintedWords: [0, 4], hintsUsed: 2, meaningHints: [4] });
    expect(items.map((i) => i.hintsUsed)).toEqual([1, 1, 0, 0]);
    expect(items[1]).toMatchObject({ hintedWords: [0], meaningHints: [0] });
    expect(joinRun(items, sizes, false)).toMatchObject({ hintedWords: [0, 4], meaningHints: [4], hintsUsed: 2 });
    expect(placeInRun(sizes, 5)).toEqual({ item: 1, word: 1 });

    items = check(write(items, [1, 2, 3, 4].flatMap(typed)));
    const whole = joinRun(items, sizes, true);
    expect(whole.results.map((r) => r.index)).toEqual(whole.results.map((_, i) => i));
    const marked = changeRun(items, 0, sizes, {
      results: whole.results.map((r) => (r.index === 5 ? { ...r, mark: 'wrong' as const } : r)),
    });
    expect(marked[1]!.results.map((r) => [r.index, r.mark])).toEqual([[0, 'correct'], [1, 'wrong']]);
    expect(marked[0]).toEqual(items[0]);
  });

  it('writes damaged groups one by one', () => {
    const items = makeRuns(four(), wordsOf);
    items[0]!.together!.to = 9;
    expect(stepStarts(items)).toEqual([0, 1, 2, 3]);
  });
});
