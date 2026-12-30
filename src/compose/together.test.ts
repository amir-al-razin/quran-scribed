import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { TypedWord, WordUnit } from '../types';
import {
  checkTogether,
  evaluateLettersAnswer,
  placer,
  solution,
  splitWritten,
  TOGETHER_AYAHS,
  TOGETHER_WORDS,
  togetherGroups,
} from './index';

const surah = (n: number) =>
  JSON.parse(readFileSync(`public/data/ayahs/${String(n).padStart(3, '0')}.json`, 'utf8')) as WordUnit[][];
const write = (words: readonly WordUnit[]): TypedWord[] => words.map((w) => ({ keys: solution(w, 'letters') }));
const nonsense: TypedWord = { keys: ['L:ظ', 'L:ظ', 'L:ظ', 'L:ظ'] };

const ikhlas = surah(112);
const falaq = surah(113);
const kafirun = surah(109);
/** Marks as one letter each: c, l(ose), w(rong). */
const marksOf = (typed: TypedWord[], ayahs: WordUnit[][]) =>
  checkTogether(typed, ayahs, 'letters').ayahs.map((a) => a.results.map((r) => r.mark![0]).join(''));
const all = (ayah: WordUnit[], mark = 'c') => mark.repeat(ayah.length);

describe('groups', () => {
  it('keeps to both limits, covers every ayah once, and leaves a long one alone', () => {
    expect(togetherGroups([4, 2, 4, 5])).toEqual([{ from: 0, to: 4 }]);
    expect(togetherGroups([4, 4, 4, 4, 4, 4])).toEqual([{ from: 0, to: 3 }, { from: 3, to: 6 }]);
    expect(togetherGroups([10, 60, 10, 10])).toEqual([{ from: 0, to: 1 }, { from: 1, to: 2 }, { from: 2, to: 4 }]);
    expect(togetherGroups([])).toEqual([]);
    for (let s = 1; s <= 114; s += 1) {
      const counts = surah(s).map((a) => a.length);
      const groups = togetherGroups(counts);
      expect(groups.flatMap((g) => counts.slice(g.from, g.to))).toEqual(counts);
      for (const g of groups) {
        const words = counts.slice(g.from, g.to).reduce((a, b) => a + b, 0);
        expect(g.to - g.from === 1 || (g.to - g.from <= TOGETHER_AYAHS && words <= TOGETHER_WORDS)).toBe(true);
      }
    }
  });
});

describe('ayahs written straight through', () => {
  it('all right, in every group of Juz Amma', () => {
    for (let s = 78; s <= 114; s += 1) {
      const ayahs = surah(s);
      for (const g of togetherGroups(ayahs.map((a) => a.length))) {
        const group = ayahs.slice(g.from, g.to);
        expect(marksOf(write(group.flat()), group), `${s}:${g.from + 1}`).toEqual(group.map((a) => all(a)));
      }
    }
  });

  it('gives an ayah exactly the result it has alone', () => {
    const [a, b, c] = falaq as [WordUnit[], WordUnit[], WordUnit[]];
    const wrote = [...write(b).slice(0, 1), nonsense, ...write(b).slice(2), nonsense];
    const { ayahs } = checkTogether([...write(a), ...wrote.slice(0, -1), ...write(c)], [a, b, c], 'letters');
    const alone = evaluateLettersAnswer(wrote.slice(0, -1), b, 'letters');
    expect(ayahs[1]!.results).toEqual(alone.results);
    expect(ayahs[0]!.results.concat(ayahs[2]!.results).every((r) => r.mark === 'correct')).toBe(true);
  });

  it('any one word left out is one missing word, everything after it stays right', () => {
    for (const s of [105, 106, 107, 108, 110, 111, 112, 113, 114]) {
      const group = surah(s).slice(0, 5);
      const typed = write(group.flat());
      typed.forEach((_, out) => {
        const marks = marksOf(typed.filter((__, i) => i !== out), group).join('');
        expect(marks.split('w').length - 1, `${s}, word ${out}`).toBe(1);
      });
    }
  });

  it('any one ayah skipped is missed alone', () => {
    let cases = 0;
    for (let s = 78; s <= 114; s += 1) {
      const ayahs = surah(s);
      for (const g of togetherGroups(ayahs.map((a) => a.length))) {
        const group = ayahs.slice(g.from, g.to);
        for (let out = 0; out < group.length - 1; out += 1) {
          // Two equal ayahs cannot be told apart, see below.
          const text = (a: WordUnit[]) => a.map((w) => w.s).join(' ');
          if (group.some((a, i) => i !== out && text(a) === text(group[out]!))) continue;
          const typed = write(group.filter((_, i) => i !== out).flat());
          const marks = marksOf(typed, group);
          const others = marks.filter((_, i) => i !== out);
          expect(others, `${s}:${g.from + out + 1} skipped`).toEqual(group.filter((_, i) => i !== out).map((a) => all(a)));
          expect(marks[out], `${s}:${g.from + out + 1} skipped`).toBe(all(group[out]!, 'w'));
          cases += 1;
        }
      }
    }
    expect(cases).toBeGreaterThan(300);
  });

  it('any one ayah written twice is one mistake of that ayah, and all words are right', () => {
    for (const s of [105, 107, 109, 111, 112, 113, 114]) {
      const group = surah(s).slice(0, 5);
      group.forEach((ayah, twice) => {
        if (ayah.length < 2) return;
        const { ayahs } = checkTogether(write(group.flatMap((a, i) => (i === twice ? [...a, ...a] : a))), group, 'letters');
        expect(ayahs.every((a) => a.results.every((r) => r.mark === 'correct') && a.extraWords.length === 0), `${s}:${twice + 1}`).toBe(true);
        expect(ayahs.reduce((sum, a) => sum + a.again, 0), `${s}:${twice + 1}`).toBe(1);
      });
    }
  });

  it('going back to the beginning and on again', () => {
    const [a, b, c] = ikhlas as [WordUnit[], WordUnit[], WordUnit[]];
    const { ayahs } = checkTogether(write([...a, ...b, ...a, ...b, ...c]), [a, b, c], 'letters');
    expect(ayahs.map((x) => [x.results.every((r) => r.mark === 'correct'), x.again])).toEqual([[true, 1], [true, 1], [true, 0]]);
  });

  it('a second try counts by its better writing', () => {
    const [a, b] = falaq as [WordUnit[], WordUnit[]];
    const poor = [...write(b).slice(0, 2), nonsense, nonsense];
    const { ayahs } = checkTogether([...write(a), ...poor, ...write(b)], [a, b], 'letters');
    expect(ayahs[1]!.results.every((r) => r.mark === 'correct')).toBe(true);
    expect(ayahs[1]!.again).toBe(1);
  });

  it('equal ayahs: the one that comes next is the one that was written', () => {
    // Al-Kafirun 3 and 5 are the same words.
    const group = kafirun.slice(0, 6);
    expect(marksOf(write([0, 1, 2, 3, 5].flatMap((i) => group[i]!)), group)).toEqual(group.map((a, i) => all(a, i === 4 ? 'w' : 'c')));
    expect(marksOf(write([0, 1, 2, 5].flatMap((i) => group[i]!)), group)).toEqual(
      group.map((a, i) => all(a, i === 3 || i === 4 ? 'w' : 'c'))
    );
  });

  it('jumping from the middle of an ayah into a similar one, and on from there', () => {
    // Al-Falaq 3-5 all begin with the same words. The writer starts ayah 3 and ends in ayah 5.
    const [three, four, five] = falaq.slice(2) as [WordUnit[], WordUnit[], WordUnit[]];
    const marks = marksOf(write([...falaq[1]!, ...three.slice(0, 3), ...five.slice(3)]), [falaq[1]!, three, four, five]);
    expect(marks[0]).toBe(all(falaq[1]!));
    // Every written word is right in one place: nothing was lost by the jump but what was left out.
    expect(marks.join('').split('c').length - 1).toBeGreaterThanOrEqual(falaq[1]!.length + five.length - 1);
  });

  it('a piece of an ayah from elsewhere spoils only the ayah where it was written', () => {
    const [a, b, c] = ikhlas as [WordUnit[], WordUnit[], WordUnit[]];
    const marks = marksOf([...write(a), ...write(falaq[2]!.slice(0, 3)), ...write(c)], [a, b, c]);
    expect(marks[0]).toBe(all(a));
    expect(marks[2]).toBe(all(c));
    expect(marks[1]).toBe(all(b, 'w'));
  });

  it('ayahs that nobody tried yet are left out', () => {
    expect(marksOf(write([...ikhlas[0]!, ...ikhlas[1]!]), ikhlas)).toEqual([all(ikhlas[0]!), all(ikhlas[1]!)]);
    expect(checkTogether([{ keys: [] }], ikhlas, 'letters').ayahs).toEqual([]);
    // Stopped in the middle of an ayah: that one was tried.
    const half = marksOf(write([...ikhlas[0]!, ...ikhlas[2]!.slice(0, 2)]), ikhlas);
    expect(half).toHaveLength(3);
    expect(half[0]).toBe(all(ikhlas[0]!));
  });

  it('a word written in two parts at the start of an ayah stays there', () => {
    // يا أيها is one word of the text, often written as two.
    const [first, second] = kafirun as [WordUnit[], WordUnit[]];
    const group = [second, first];
    const ya = first.findIndex((w) => w.u.startsWith('يَـٰٓأَيُّهَا') || w.s.replace(/[^ء-ي]/g, '') === 'ياأيها');
    expect(ya).toBeGreaterThan(-1);
    const rest = first.slice(ya);
    const keys = solution(rest[0]!, 'letters');
    const typed = [...write(second), { keys: keys.slice(0, 2) }, { keys: keys.slice(2) }, ...write(rest.slice(1))];
    const marks = marksOf(typed, [second, rest]);
    expect(marks).toEqual([all(second), all(rest)]);
    expect(group).toHaveLength(2);
  });
});

describe('the join of two ayahs', () => {
  it('is weak when the first word is missed after a right end', () => {
    const group = falaq.slice(0, 3);
    const weak = (typed: TypedWord[]) => checkTogether(typed, group, 'letters').ayahs.map((a) => a.weakJoin);
    const typed = write(group.flat());
    expect(weak(typed)).toEqual([false, false, false]);
    const second = group[0]!.length;
    expect(weak(typed.filter((_, i) => i !== second))).toEqual([false, true, false]);
    expect(weak(typed.map((t, i) => (i === second ? nonsense : t)))).toEqual([false, true, false]);
    // The end itself was missing: that is no weak join, the ayah was not known.
    expect(weak(typed.filter((_, i) => i !== second && i !== second - 1))).toEqual([false, false, false]);
    expect(weak(write([...group[0]!, ...group[2]!]))).toEqual([false, true, false]);
  });

  it('a word too much between two ayahs belongs to the second', () => {
    const [a, b] = ikhlas as [WordUnit[], WordUnit[]];
    const { ayahs } = checkTogether([...write(a), nonsense, ...write(b)], [a, b], 'letters');
    expect(ayahs.map((x) => x.extraWords.length)).toEqual([0, 1]);
    expect(ayahs[1]!.extraWords[0]!.afterWord).toBe(0);
  });
});

describe('where the writer is', () => {
  const group = falaq.slice(0, 4);
  const place = placer(group, 'letters');
  it('follows word by word, also over wrong words', () => {
    const typed = write(group.flat());
    expect(place.after(typed)).toEqual(typed.map((_, i) => i + 1));
    expect(place.after(typed.map((t, i) => (i % 3 === 1 ? nonsense : t)))).toEqual(typed.map((_, i) => i + 1));
  });
  it('goes along when an ayah is skipped, and does not go back over earlier words', () => {
    const typed = write([...group[0]!, ...group[2]!, ...group[3]!]);
    const after = place.after(typed);
    expect(after.slice(0, group[0]!.length)).toEqual(group[0]!.map((_, i) => i + 1));
    expect(after.at(-1)).toBe(group.flat().length);
    expect(place.after(typed.slice(0, 7))).toEqual(after.slice(0, 7));
  });
});

it('words given back to their ayahs keep their order and their ayah', () => {
  const group = ikhlas.slice(0, 3);
  const typed = write([...group[0]!, ...group[1]!.slice(0, 1)]);
  expect(splitWritten(typed, group, 'letters')).toEqual([write(group[0]!), write(group[1]!.slice(0, 1)), []]);
});

it('checks the largest group without a wait', () => {
  const group = [surah(2)[1]!, surah(2)[2]!, surah(2)[3]!, surah(2)[4]!];
  const typed = write(group.flat());
  const started = performance.now();
  checkTogether(typed, group, 'letters');
  expect(performance.now() - started).toBeLessThan(2000);
});
