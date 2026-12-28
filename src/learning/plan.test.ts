import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Attempt, AyahRange } from '../types';
import {
  applyRating,
  countAyahs,
  describeDays,
  firstPractised,
  juzAmmaRanges,
  learnMoreToday,
  newCard,
  newPlan,
  parsePlan,
  planDay,
  planSize,
  rangesBetween,
  revisionLimit,
  type LearningCard,
} from './index';

const at = (day: number, h = 9, mi = 0, month = 0) => new Date(2026, month, day, h, mi).getTime();
const label = (r: AyahRange) => `${r.surah}:${r.from}-${r.to}`;

/** A learner whose finished practice is recorded the way the app records it. */
class Learner {
  cards: LearningCard[] = [];
  attempts: Attempt[] = [];
  finish(range: AyahRange, now: number, rating: Attempt['rating'] = 'good') {
    this.attempts.push({ id: `a${this.attempts.length}`, at: now, range, input: 'letters', marks: ['correct'], hintsUsed: 0, rating });
    const old = this.cards.find((c) => label(c.range) === label(range)) ?? newCard(range, now, { id: label(range) });
    this.cards = [...this.cards.filter((c) => c.id !== old.id), applyRating(old, rating, now)];
  }
}

const mulk = (perDay: number, now = at(1, 8)) => newPlan('surah', [{ surah: 67, from: 1, to: 30 }], perDay, now);

describe('choosing what to learn', () => {
  it("lists Juz 'Amma from either end", () => {
    expect(juzAmmaRanges(true)[0]).toEqual({ surah: 114, from: 1, to: 6 });
    expect(juzAmmaRanges(false)[0]).toEqual({ surah: 78, from: 1, to: 40 });
    expect(countAyahs(juzAmmaRanges(true))).toBe(564);
  });

  it('joins a range over several surahs, given either way round', () => {
    const expected = [
      { surah: 67, from: 29, to: 30 },
      { surah: 68, from: 1, to: 52 },
      { surah: 69, from: 1, to: 3 },
    ];
    expect(rangesBetween({ surah: 67, ayah: 29 }, { surah: 69, ayah: 3 })).toEqual(expected);
    expect(rangesBetween({ surah: 69, ayah: 3 }, { surah: 67, ayah: 29 })).toEqual(expected);
  });

  it('says how long it takes from the real number of new ayahs', () => {
    const learner = new Learner();
    learner.finish({ surah: 112, from: 1, to: 4 }, at(1));
    const known = firstPractised(learner.cards, learner.attempts);
    expect(planSize(juzAmmaRanges(true), known)).toEqual({ total: 564, fresh: 560 });
    expect([1, 6, 14, 35, 62, 63, 188, 700, 2079].map(describeDays)).toEqual([
      'One day', '6 days', 'About 2 weeks', 'About 5 weeks', 'About 9 weeks', 'About 2 months',
      'About 6 months', 'About 23 months', 'About 6 years',
    ]);
  });
});

describe('a day of the plan', () => {
  it('offers new ayahs in order and is done only when they are finished', () => {
    const learner = new Learner();
    const plan = mulk(3);
    let day = planDay(plan, [], [], at(1));
    expect(day.next).toEqual({ kind: 'new', range: { surah: 67, from: 1, to: 3 } });
    expect(day.daysLeft).toBe(10);
    // Opening it changes nothing: only a finished practice is ever saved.
    expect(planDay(plan, [], [], at(1, 20)).fresh.map(label)).toEqual(['67:1-3']);

    learner.finish({ surah: 67, from: 1, to: 3 }, at(1, 10));
    day = planDay(plan, learner.cards, learner.attempts, at(1, 11));
    expect(day.status).toBe('done');
    expect(day.learnedToday.map(label)).toEqual(['67:1-3']);
    expect(day.tomorrow).toMatchObject({ revision: 1, revisionOnly: false });
    expect(day.tomorrow.fresh.map(label)).toEqual(['67:4-6']);
  });

  it('stays open while an ayah is only put in order, and offers exactly what is left', () => {
    const learner = new Learner();
    const plan = mulk(3);
    learner.finish({ surah: 67, from: 1, to: 2 }, at(1, 10));
    learner.attempts.push({ ...learner.attempts[0]!, id: 'w', range: { surah: 67, from: 3, to: 3 }, input: 'words' });
    let day = planDay(plan, learner.cards, learner.attempts, at(1, 11));
    expect(day.status).toBe('todo');
    expect(day.fresh.map(label)).toEqual(['67:3-3']);
    expect(day.learned).toBe(2);
    expect(day.today.map((a) => [a.ayah, a.state, a.written])).toEqual([
      [1, 'learned', true], [2, 'learned', true], [3, 'started', false],
    ]);
    // The next three never come before it, also on another day.
    day = planDay(plan, learner.cards, learner.attempts, at(2, 11));
    expect(day.fresh.map(label)).toEqual(['67:3-5']);
  });

  it("lists today's ayahs in the order of the plan, whichever was written first", () => {
    const learner = new Learner();
    learner.finish({ surah: 67, from: 2, to: 2 }, at(1, 10));
    const day = planDay(mulk(3), learner.cards, learner.attempts, at(1, 11));
    expect(day.today.map((a) => [a.ayah, a.written])).toEqual([[1, false], [2, true], [3, false]]);
  });

  it('an ayah written badly is done for the day, and comes back instead of being learned', () => {
    const learner = new Learner();
    const plan = mulk(1);
    learner.finish({ surah: 67, from: 1, to: 1 }, at(1, 10), 'again');
    const day = planDay(plan, learner.cards, learner.attempts, at(1, 10, 1));
    expect(day.status).toBe('done');
    expect(day.learnedToday).toEqual([]);
    expect(day.tryAgain.map(label)).toEqual(['67:1-1']);
    expect(day.learned).toBe(0);
    expect(planDay(plan, learner.cards, learner.attempts, at(2, 23)).next).toEqual({ kind: 'revision', range: { surah: 67, from: 1, to: 1 } });
  });

  it('skips ayahs that any earlier portion covers', () => {
    const learner = new Learner();
    learner.finish({ surah: 67, from: 2, to: 4 }, at(-20), 'easy');
    expect(planDay(mulk(3), learner.cards, learner.attempts, at(1)).fresh.map(label)).toEqual(['67:1-1', '67:5-6']);
    // Taken out of revision, but still learned once.
    expect(planDay(mulk(3), [], learner.attempts, at(1)).fresh.map(label)).toEqual(['67:1-1', '67:5-6']);
    expect(planDay(mulk(3), learner.cards, [], at(1)).learned).toBe(3);
  });

  it('crosses from one surah into the next as separate portions', () => {
    const plan = newPlan('juz-amma', juzAmmaRanges(true), 10, at(1));
    expect(planDay(plan, [], [], at(1)).fresh.map(label)).toEqual(['114:1-3', '114:4-6', '113:1-4']);
  });

  it('puts due revision first', () => {
    const learner = new Learner();
    learner.finish({ surah: 67, from: 1, to: 3 }, at(1));
    const day = planDay(mulk(3), learner.cards, learner.attempts, at(2));
    expect(day.next).toEqual({ kind: 'revision', range: { surah: 67, from: 1, to: 3 } });
    expect(day.fresh.map(label)).toEqual(['67:4-6']);
  });

  it('stays done when a portion learned today comes back the same day', () => {
    const learner = new Learner();
    learner.finish({ surah: 67, from: 1, to: 3 }, at(1, 7, 0), 'again');
    const day = planDay(mulk(3, at(1, 6)), learner.cards, learner.attempts, at(1, 20));
    expect(day.status).toBe('done');
    expect(day.again.map((c) => label(c.range))).toEqual(['67:1-3']);
    expect(planDay(mulk(3, at(1, 6)), learner.cards, learner.attempts, at(2)).revision).toHaveLength(1);
  });

  it('does not count what was learned before the plan started today', () => {
    const learner = new Learner();
    learner.finish({ surah: 67, from: 1, to: 3 }, at(1, 7));
    expect(planDay(mulk(3, at(1, 8)), learner.cards, learner.attempts, at(1, 9)).fresh.map(label)).toEqual(['67:4-6']);
  });

  it('gives another set with "learn more", for today only', () => {
    const learner = new Learner();
    let plan = mulk(3);
    learner.finish({ surah: 67, from: 1, to: 3 }, at(1, 10));
    plan = learnMoreToday(plan, planDay(plan, learner.cards, learner.attempts, at(1, 11)), at(1, 11));
    expect(planDay(plan, learner.cards, learner.attempts, at(1, 11)).fresh.map(label)).toEqual(['67:4-6']);
    learner.finish({ surah: 67, from: 4, to: 6 }, at(1, 12));
    expect(planDay(plan, learner.cards, learner.attempts, at(1, 13)).status).toBe('done');
    plan = learnMoreToday(plan, planDay(plan, learner.cards, learner.attempts, at(1, 13)), at(1, 13));
    expect(planDay(plan, learner.cards, learner.attempts, at(1, 13)).fresh.map(label)).toEqual(['67:7-9']);
    expect(countAyahs(planDay(plan, learner.cards, learner.attempts, at(2)).fresh)).toBe(3);
  });

  it('never piles up missed days', () => {
    const learner = new Learner();
    learner.finish({ surah: 67, from: 1, to: 3 }, at(1));
    expect(planDay(mulk(3), learner.cards, learner.attempts, at(25)).fresh.map(label)).toEqual(['67:4-6']);
  });

  it('turns over at local midnight', () => {
    const learner = new Learner();
    learner.finish({ surah: 67, from: 1, to: 3 }, at(1, 23, 50));
    expect(planDay(mulk(3), learner.cards, learner.attempts, at(1, 23, 59)).status).toBe('done');
    const after = planDay(mulk(3), learner.cards, learner.attempts, at(2, 0, 1));
    expect(after.status).toBe('todo');
    expect(after.learnedToday).toEqual([]);
    expect(after.fresh.map(label)).toEqual(['67:4-6']);
  });

  it('ends when every ayah is learned, with revision still coming', () => {
    const learner = new Learner();
    const plan = newPlan('surah', [{ surah: 112, from: 1, to: 4 }], 3, at(1, 8));
    learner.finish({ surah: 112, from: 1, to: 3 }, at(1));
    const second = planDay(plan, learner.cards, learner.attempts, at(2));
    expect(second.fresh.map(label)).toEqual(['112:4-4']);
    learner.finish({ surah: 112, from: 1, to: 3 }, at(2));
    learner.finish({ surah: 112, from: 4, to: 4 }, at(2));
    const end = planDay(plan, learner.cards, learner.attempts, at(2, 10));
    expect(end).toMatchObject({ status: 'finished', learned: 4, total: 4, daysLeft: 0 });
    expect(end.tomorrow.fresh).toEqual([]);
    expect(planDay(plan, learner.cards, learner.attempts, at(28)).next?.kind).toBe('revision');
  });
});

describe('a lot of revision', () => {
  const heavy = () => {
    const learner = new Learner();
    for (let from = 1; from <= 41; from += 5) learner.finish({ surah: 2, from, to: from + 4 }, at(-20));
    return learner;
  };

  it('suggests revision alone, and keeps saying so while it gets done', () => {
    const learner = heavy();
    const plan = mulk(3);
    const first = planDay(plan, learner.cards, learner.attempts, at(1));
    expect(first).toMatchObject({ revisionOnly: true, revisionAyahs: 45, revisionLimit: 24, fresh: [] });
    for (let from = 1; from <= 41; from += 5) learner.finish({ surah: 2, from, to: from + 4 }, at(1));
    const later = planDay(plan, learner.cards, learner.attempts, at(1, 12));
    expect(later).toMatchObject({ status: 'done', revisionOnly: true, revisedToday: 9 });
    expect(planDay(plan, learner.cards, learner.attempts, at(1, 12)).fresh).toEqual([]);
  });

  it('still lets the learner take new ones', () => {
    const learner = heavy();
    let plan = mulk(3);
    plan = learnMoreToday(plan, planDay(plan, learner.cards, learner.attempts, at(1)), at(1));
    const day = planDay(plan, learner.cards, learner.attempts, at(1));
    expect(day.fresh.map(label)).toEqual(['67:1-3']);
    expect(day.next?.kind).toBe('revision');
  });

  it('allows more for a faster plan', () => {
    expect([1, 3, 5, 10].map(revisionLimit)).toEqual([20, 24, 40, 80]);
  });
});

describe('saved plans', () => {
  it('reads back what was saved, paused too, and refuses rubbish', () => {
    const plan = { ...mulk(3), paused: true, today: { date: '2026-01-01', extra: 3, newAnyway: true } };
    expect(parsePlan(JSON.parse(JSON.stringify(plan)))).toEqual(plan);
    for (const bad of [undefined, null, {}, { ...plan, ranges: [] }, { ...plan, ranges: [{ surah: 115, from: 1, to: 2 }] }, { ...plan, perDay: 'x' }]) {
      expect(parsePlan(bad)).toBeNull();
    }
    expect(parsePlan({ ...plan, perDay: 9999 })?.perDay).toBe(50);
  });

  it('a pause leaves everything where it was', () => {
    const learner = new Learner();
    learner.finish({ surah: 67, from: 1, to: 3 }, at(1));
    const resumed = { ...{ ...mulk(3), paused: true }, paused: false };
    expect(planDay(resumed, learner.cards, learner.attempts, at(20)).fresh.map(label)).toEqual(['67:4-6']);
  });
});

describe('clock changes (America/New_York)', () => {
  const originalTz = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = 'America/New_York';
  });
  afterAll(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it.each([
    ['the short day', 8, 2],
    ['the long day', 1, 10],
  ])('%s is one day', (_name, day, month) => {
    const learner = new Learner();
    const plan = mulk(3, at(day - 1, 8, 0, month));
    learner.finish({ surah: 67, from: 1, to: 3 }, at(day, 0, 15, month));
    expect(planDay(plan, learner.cards, learner.attempts, at(day, 23, 45, month)).learnedToday.map(label)).toEqual(['67:1-3']);
    const next = planDay(plan, learner.cards, learner.attempts, at(day + 1, 0, 15, month));
    expect(next.learnedToday).toEqual([]);
    expect(next.fresh.map(label)).toEqual(['67:4-6']);
  });
});
