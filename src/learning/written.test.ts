import { describe, expect, it } from 'vitest';
import type { AyahRange, Mark } from '../types';
import { applyRating, dueNowCards, keptRating, newCard, returnOfWritten, type LearningCard, type WrittenAyah } from './index';

const NOW = new Date(2026, 5, 10, 12).getTime();
const DAY = 86_400_000;
const at = (from: number, to = from): AyahRange => ({ surah: 114, from, to });
const words = (right: number, wrong = 0): Mark[] => [...Array<Mark>(right).fill('correct'), ...Array<Mark>(wrong).fill('wrong')];
const wrote = (ayah: number, when = NOW, more: Partial<WrittenAyah> = {}): WrittenAyah => ({
  ayah, at: when, marks: words(5), hints: 0, looks: 0, proven: true, earlier: false, ...more,
});
const badly = { marks: words(1, 4) };
/** The cards after the app's own choice was saved. */
const run = (range: AyahRange, written: WrittenAyah[], cards: LearningCard[] = [], partId: string | null = null) => {
  const back = returnOfWritten({ range, written, cards, partId, attempts: [] })!;
  const now = back.times[back.own]!.cards;
  return { back, own: back.times[back.own]!, all: [...cards.filter((c) => !now.some((n) => n.id === c.id)), ...now] };
};
const rested = (range: AyahRange, dueIn: number): LearningCard => ({
  ...applyRating(newCard(range, NOW - 10 * DAY, { id: `r${range.from}` }), 'good', NOW - 10 * DAY),
  due: NOW + dueIn * DAY,
});

describe('a new portion written ayah by ayah', () => {
  it('schedules only what is written', () => {
    const { all } = run(at(1, 3), [wrote(1), wrote(2)]);
    expect(all.map((c) => c.range)).toEqual([at(1, 2)]);
  });

  it('nothing written, nothing scheduled', () => {
    expect(returnOfWritten({ range: at(1, 3), written: [], cards: [], partId: null, attempts: [] })).toBeNull();
  });

  it('finished later the same day it is exactly one portion written in one go', () => {
    const last = NOW + 3 * 3_600_000;
    const first = run(at(1, 3), [wrote(1), wrote(2)]);
    const then = run(
      at(1, 3),
      [wrote(1, NOW, { earlier: true }), wrote(2, NOW, { earlier: true }), wrote(3, last)],
      first.all,
      first.back.partId,
    );
    const atOnce = run(at(1, 3), [wrote(1, last), wrote(2, last), wrote(3, last)]);
    expect(then.all).toHaveLength(1);
    expect(then.all[0]!.range).toEqual(at(1, 3));
    expect(then.own.due).toBe(atOnce.own.due);
    expect(then.all[0]!.stability).toBe(atOnce.all[0]!.stability);
  });

  it('the rest written on the next day joins the first part and moves nothing further away', () => {
    const first = run(at(1, 3), [wrote(1), wrote(2)]);
    const then = run(
      at(1, 3),
      [wrote(1, NOW, { earlier: true }), wrote(2, NOW, { earlier: true }), wrote(3, NOW + DAY)],
      first.all,
      first.back.partId,
    );
    expect(then.all.map((c) => c.range)).toEqual([at(1, 3)]);
    expect(then.all[0]!.due).toBeLessThanOrEqual(first.all[0]!.due);
    // The day is done: what was just written is not asked for again before tomorrow.
    expect(dueNowCards(then.all, NOW + DAY + 1).every((c) => new Date(c.lastReviewAt!).toDateString() === new Date(NOW + DAY).toDateString())).toBe(true);
  });

  it('keeps two rhythms apart when the first part already rests much longer', () => {
    const part = rested(at(1, 2), 20);
    const then = run(
      at(1, 3),
      [wrote(1, NOW - 10 * DAY, { earlier: true }), wrote(2, NOW - 10 * DAY, { earlier: true }), wrote(3)],
      [part],
      part.id,
    );
    expect(then.all.map((c) => c.range)).toEqual([at(1, 2), at(3)]);
    expect(then.all[0]).toEqual(part);
  });

  it('a gap makes two portions, never one with an unwritten ayah inside', () => {
    expect(run(at(1, 3), [wrote(1), wrote(3)]).all.map((c) => c.range)).toEqual([at(1), at(3)]);
  });

  it('one ayah that went badly brings the portion back within a day', () => {
    const { own, back } = run(at(1, 3), [wrote(1, NOW, { marks: words(20) }), wrote(2, NOW, badly), wrote(3, NOW, { marks: words(20) })]);
    expect(own.due - NOW).toBeLessThanOrEqual(DAY);
    expect(back.ratings.get(2)).toBe('again');
    expect(back.ratings.get(1)).toBe('good');
  });
});

describe('one ayah of a larger portion', () => {
  it('written well: no second card and the same date', () => {
    const big = rested(at(1, 3), 6);
    const { all, back } = run(at(2), [wrote(2)], [big]);
    expect(all).toEqual([big]);
    expect(back.within).toEqual(at(1, 3));
  });

  it('written badly: the portion comes back by tomorrow, with its memory untouched', () => {
    const big = rested(at(1, 3), 6);
    const { all } = run(at(2), [wrote(2, NOW, badly)], [big]);
    expect(all).toHaveLength(1);
    expect(all[0]!.due - NOW).toBeLessThanOrEqual(DAY);
    expect({ ...all[0], due: big.due }).toEqual(big);
  });

  it('never moves a date further away', () => {
    const due = rested(at(1, 3), -1);
    for (const more of [{}, badly, { marks: words(9, 1) }]) {
      const back = returnOfWritten({ range: at(2), written: [wrote(2, NOW, more)], cards: [due], partId: null, attempts: [] })!;
      for (const t of back.times) expect(t.cards.every((c) => c.due <= due.due)).toBe(true);
    }
  });
});

describe('a known portion', () => {
  it('one weak ayah does not send the others back to the start', () => {
    const big = { ...rested(at(1, 3), 0), stability: 20, due: NOW };
    const some = run(at(1, 3), [wrote(1), wrote(2, NOW, { marks: words(0, 12) }), wrote(3)], [big]);
    expect(some.all).toHaveLength(1);
    expect(some.own.due - NOW).toBeLessThanOrEqual(DAY);
    expect(some.own.due).toBeGreaterThan(NOW);
    expect(some.all[0]!.stability).toBeGreaterThanOrEqual(20);
    expect(some.all[0]!.lapses).toBe(big.lapses);
    expect([...some.back.ratings.values()]).toEqual(['good', 'again', 'good']);
    // Most of it was gone: then it does begin again.
    const most = run(at(1, 3), [wrote(1), wrote(2, NOW, badly), wrote(3, NOW, badly)], [big]);
    expect(most.own.rating).toBe('again');
    expect(most.all[0]!.stability).toBeLessThan(20);
  });

  it('is rated once, when all of it is written', () => {
    const big = rested(at(1, 3), 0);
    const half = run(at(1, 3), [wrote(1), wrote(2)], [big]);
    expect(half.all).toEqual([big]);
    const whole = run(at(1, 3), [wrote(1), wrote(2), wrote(3)], [big]);
    expect(whole.all).toEqual([applyRating(big, 'good', NOW)]);
  });
});

it('picking another time does not turn a good writing bad, nor a bad one good', () => {
  expect(keptRating('good', 'again')).toBe('hard');
  expect(keptRating('again', 'easy')).toBe('again');
  expect(keptRating('good', null)).toBe('good');
});

describe('neighbouring portions practised as one', () => {
  const T = new Date(2027, 0, 20, 9).getTime();
  const known = (from: number, to: number): LearningCard => {
    const card = applyRating(newCard({ surah: 112, from, to }, T - 40 * 86_400_000, { id: `p${from}` }), 'easy', T - 40 * 86_400_000);
    return applyRating(card, 'good', T - 12 * 86_400_000);
  };
  const ayah = (n: number, good = true, earlier = false): WrittenAyah => ({
    ayah: n, at: T + n, marks: good ? ['correct', 'correct'] : ['wrong', 'wrong'], hints: 0, looks: 0, proven: true, earlier,
  });
  const cards = [known(1, 2), known(3, 4)];
  const whole = { surah: 112, from: 1, to: 4 };

  it('each keeps its card and gets what its own ayahs earned', () => {
    const back = returnOfWritten({ range: whole, written: [ayah(1), ayah(2), ayah(3, false), ayah(4, false)], cards, partId: null, attempts: [] })!;
    const saved = back.times[back.own]!.cards;
    expect(saved.map((c) => c.id)).toEqual(['p1', 'p3']);
    const alone = [
      returnOfWritten({ range: cards[0]!.range, written: [ayah(1), ayah(2)], cards, partId: null, attempts: [] })!,
      returnOfWritten({ range: cards[1]!.range, written: [ayah(3, false), ayah(4, false)], cards, partId: null, attempts: [] })!,
    ];
    expect(saved).toEqual(alone.flatMap((r) => r.times[r.own]!.cards));
    expect(saved[0]!.due).toBeGreaterThan(T + 7 * 86_400_000);
    expect(saved[1]!.due).toBeLessThan(T + 86_400_000);
    expect(back.times.map((t) => t.due)).toEqual(back.times.map((t) => t.due).sort((a, b) => a - b));
  });

  it('left after the first of them, the other one is untouched, and nothing counts twice later', () => {
    const half = returnOfWritten({ range: whole, written: [ayah(1), ayah(2)], cards, partId: null, attempts: [] })!;
    const saved = half.times[half.own]!.cards;
    expect(saved.map((c) => c.id)).toEqual(['p1']);
    const rest = returnOfWritten({
      range: whole, written: [ayah(1, true, true), ayah(2, true, true), ayah(3), ayah(4)], cards: [saved[0]!, cards[1]!], partId: 'p1', attempts: [],
    })!;
    expect(rest.times[rest.own]!.cards.map((c) => c.id)).toEqual(['p3']);
  });
});
