import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Attempt, AyahRange, WordUnit } from '../types';
import {
  applyRating, exportBackup, learnAnyway, learnMoreToday, newBeside, newCard, newPlan, paceOf, parseBackup, parsePlan, planDay,
  portionsOf, recallChance, reviseMoreToday, START_MS_PER_LETTER, weakestFirst, withTodayOpen, withTodaySettled, WritingClock,
  type LearningCard, type StudyPlan,
} from './index';
import { AYAH_LETTERS, AYAH_WORDS } from './ayah-sizes';
import { IDLE_MS, lettersOf, rangeMs, wordsOf } from './pace';

const DAY = 86_400_000;
const at = (day: number, h = 9, mi = 0) => new Date(2027, 0, day, h, mi).getTime();
const label = (r: AyahRange) => `${r.surah}:${r.from}-${r.to}`;
const card = (range: AyahRange, last: number, gap: number, stability = gap): LearningCard => ({
  ...newCard(range, last - 60 * DAY, { id: label(range) }),
  lastReviewAt: last, due: last + gap * DAY, stability, stabilityFast: stability * 20, difficulty: 5, reps: 4, state: 2, scheduledDays: gap, scheduleStatus: 'review',
});
const wrote = (surah: number, ayah: number, when: number, ms?: number, more: Partial<Attempt> = {}): Attempt => ({
  id: `${surah}:${ayah}:${when}`, at: when, range: { surah, from: ayah, to: ayah }, input: 'letters', marks: ['correct', 'correct', 'correct', 'correct'],
  hintsUsed: 0, rating: 'good', ...(ms === undefined ? {} : { ms }), ...more,
});
const plan = (perDay: number, minutes?: number | null, ranges = [{ surah: 67, from: 1, to: 30 }]) => newPlan('surah', ranges, perDay, at(1, 8), minutes);
/** Revision of Al-Baqarah that is due today, five ayahs each, the later the longer ago. */
const heap = (n: number, today = at(20)) =>
  Array.from({ length: n }, (_, i) => card({ surah: 2, from: 6 + i * 5, to: 10 + i * 5 }, today - (3 + (i % 4)) * DAY, 2 + (i % 4), 3 + ((i * 7) % 11)));
const known = (cards: LearningCard[]): Attempt[] =>
  cards.flatMap((c) => Array.from({ length: c.range.to - c.range.from + 1 }, (_, i) => wrote(c.range.surah, c.range.from + i, c.lastReviewAt!)));
const minutesOf = (cards: readonly LearningCard[]) => cards.reduce((n, c) => n + rangeMs(c.range, { msPerLetter: START_MS_PER_LETTER, own: false }), 0) / 60_000;

describe('the size of an ayah', () => {
  it('is that of the data', () => {
    for (const surah of [1, 2, 55, 114]) {
      const ayahs = JSON.parse(readFileSync(`public/data/ayahs/${String(surah).padStart(3, '0')}.json`, 'utf8')) as WordUnit[][];
      expect(AYAH_WORDS[surah - 1]!.split(' ').map(Number)).toEqual(ayahs.map((a) => a.length));
      expect(AYAH_LETTERS[surah - 1]!.split(' ')).toHaveLength(ayahs.length);
      expect(lettersOf(surah, ayahs.length)).toBe([...ayahs[ayahs.length - 1]!.map((w) => w.s).join('')].filter((c) => /\p{L}/u.test(c)).length);
    }
    expect(wordsOf(2, 282)).toBeGreaterThan(100);
    expect(wordsOf(2, 999)).toBe(0);
  });
});

describe('own speed', () => {
  const now = at(10);
  const ten = (rate: number, when = now - DAY) => Array.from({ length: 10 }, (_, i) => wrote(67, i + 1, when + i, lettersOf(67, i + 1) * rate));

  it('starts from an estimate, and is measured from enough writing on', () => {
    expect(paceOf([], now)).toEqual({ msPerLetter: START_MS_PER_LETTER, own: false });
    expect(paceOf(ten(500).slice(0, 4), now).own).toBe(false);
    expect(paceOf(ten(500), now)).toEqual({ msPerLetter: expect.closeTo(500), own: true });
  });

  it('leaves out what says nothing about speed', () => {
    const strange = [
      wrote(67, 1, now - DAY), // from before the time was measured
      wrote(67, 1, now - DAY, 90_000_000), // the app was left open
      wrote(67, 1, now - DAY, 5),
      wrote(67, 1, now - DAY, 90_000, { input: 'paper' }),
      wrote(67, 1, now - DAY, 90_000, { input: 'words' }),
      wrote(67, 1, now - DAY, 9_000, { marks: ['wrong', 'wrong', 'correct', 'correct'] }), // half of it left out
    ];
    expect(paceOf([...ten(500), ...strange], now).msPerLetter).toBeCloseTo(500);
  });

  it('one very slow writing does not change much, and the latest ones count', () => {
    const slow = wrote(67, 11, now - DAY, lettersOf(67, 11) * 10_000);
    expect(paceOf([...ten(500), slow], now).msPerLetter).toBeLessThan(700);
    const older = Array.from({ length: 5 }, (_, i) => ten(3000, now - (20 + i) * DAY)).flat();
    const newer = Array.from({ length: 4 }, (_, i) => ten(500, now - (1 + i) * DAY)).flat();
    expect(paceOf([...older, ...newer], now).msPerLetter).toBeCloseTo(500);
  });

  it('stands still during the day', () => {
    expect(paceOf([...ten(500), ...ten(3000, now - 60_000)], now).msPerLetter).toBeCloseTo(500);
  });

  it('counts writing and short thinking, not idle time, and goes on from before', () => {
    const clock = new WritingClock([{ ayah: 1, activeMs: 4000 }, { ayah: 2 }]);
    clock.touch(1, 500); // not started yet
    clock.start(1000);
    clock.touch(1, 3000);
    clock.touch(1, 3000 + IDLE_MS); // thinking
    clock.touch(1, 3001 + 2 * IDLE_MS); // left open: counts for nothing
    clock.touch(2, 5001 + 2 * IDLE_MS);
    clock.stop(); // app hidden
    clock.touch(2, 900_000);
    expect([clock.of(1), clock.of(2), clock.of(3)]).toEqual([4000 + 2000 + IDLE_MS, 2000, 0]);
  });
});

describe('new ayahs beside revision', () => {
  const min = 60_000;
  it('get fewer in small steps, and none when the week is full', () => {
    const of = (fill: number) => newBeside({ perDay: 12, minutes: 30 }, fill * 30 * 7 * min, 0);
    expect([0, 0.2, 1 / 3, 0.5, 0.67, 0.83, 0.99, 1, 3].map(of)).toEqual([12, 12, 12, 9, 6, 4, 1, 0, 0]);
    let last = 12;
    for (let fill = 0; fill <= 1.1; fill += 0.01) {
      expect(last - of(fill)).toBeGreaterThanOrEqual(0);
      expect(last - of(fill)).toBeLessThanOrEqual(1);
      last = of(fill);
    }
  });

  it('none while three days of revision wait, and always all without a limit', () => {
    expect(newBeside({ perDay: 12, minutes: 30 }, 90 * min, 90 * min)).toBe(0);
    // A day that is just full, in a week that is not: fewer.
    expect(newBeside({ perDay: 12, minutes: 30 }, 60 * min, 30 * min)).toBe(9);
    expect(newBeside({ perDay: 12, minutes: null }, 9999 * min, 9999 * min)).toBe(12);
  });
});

describe('a day with a chosen time', () => {
  const now = at(20);

  it('a light day has all of it, the weakest portion first', () => {
    const cards = heap(3);
    const day = planDay(plan(5, 60), cards, known(cards), now);
    expect(day.revision.map((c) => c.id)).toEqual(weakestFirst(cards, now).map((c) => c.id));
    const chances = day.revision.map((c) => recallChance(c, now));
    expect(chances).toEqual([...chances].sort((a, b) => a - b));
    expect(day).toMatchObject({ waiting: [], revisionOnly: false, fewerNew: false });
    expect(day.today).toHaveLength(5);
    expect(day.minutesLeft).toBe(Math.round(minutesOf(cards)));
  });

  it('a heavy day has the weakest that fit, and the rest is neither lost nor done', () => {
    const cards = heap(20);
    const day = planDay(plan(5, 30), cards, known(cards), now);
    expect(minutesOf(day.revision)).toBeLessThanOrEqual(30);
    expect(minutesOf(day.revision)).toBeGreaterThan(20);
    expect(day.revision).toContainEqual(weakestFirst(cards, now)[0]);
    expect(day.revision.length + day.waiting.length).toBe(20);
    expect(day).toMatchObject({ revisedToday: 0, revisionOnly: true, fresh: [] });
  });

  it('offers one portion even when it needs more than the chosen time', () => {
    const cards = heap(6);
    const day = planDay(plan(5, 1), cards, known(cards), now);
    expect(day.revision.map((c) => c.id)).toEqual([weakestFirst(cards, now)[0]!.id]);
  });

  it('no limit means everything, and all new ayahs', () => {
    const cards = heap(30);
    const day = planDay(plan(5, null), cards, known(cards), now);
    expect(day.revision).toHaveLength(30);
    expect(day.today).toHaveLength(5);
    expect(day.waiting).toEqual([]);
  });

  it('without a choice the day is as before', () => {
    const cards = heap(30);
    const day = planDay(plan(5), cards, known(cards), now);
    expect(day.revision.map((c) => c.id)).toEqual([...cards].map((c) => c.id));
    expect(day).toMatchObject({ revisionOnly: true, revisionLimit: 40, waiting: [], minutesLeft: null, fewerNew: false });
    expect(withTodaySettled(plan(5), cards, known(cards), now).today).toBeNull();
  });

  /** Do today's revision and new ayahs one after the other, and look at the day after each. */
  const through = (start: StudyPlan, cards: LearningCard[], attempts: Attempt[], look: (left: number, total: number) => void) => {
    let settled = withTodaySettled(start, cards, attempts, now);
    for (let i = 1; i < 99; i += 1) {
      const day = planDay(settled, cards, attempts, now + i * 60_000);
      look(day.portions.length, day.today.length);
      if (!day.next) return { settled, cards, attempts, day };
      const { surah, from, to } = day.next.range;
      for (let ayah = from; ayah <= to; ayah += 1) attempts = [...attempts, wrote(surah, ayah, now + i * 60_000, 9000)];
      const inside = cards.filter((c) => c.range.surah === surah && c.range.from >= from && c.range.to <= to);
      cards = inside.length > 0
        ? cards.map((c) => (inside.includes(c) ? applyRating(c, 'good', now + i * 60_000) : c))
        : [...cards, applyRating(newCard(day.next.range, now + i * 60_000, { id: label(day.next.range) }), 'good', now + i * 60_000)];
      settled = withTodaySettled(settled, cards, attempts, now + i * 60_000);
    }
    throw new Error('the day never ends');
  };

  it('its number of new ayahs and its list stand still while it is done', () => {
    const cards = heap(9);
    const seen: number[][] = [];
    const end = through(plan(8, 45), cards, known(cards), (left, total) => seen.push([left, total]));
    const fresh = seen[0]![1]!;
    expect(fresh).toBeGreaterThan(0);
    expect(fresh).toBeLessThan(8);
    expect(new Set(seen.map(([, total]) => total))).toEqual(new Set([fresh]));
    seen.slice(1).forEach(([left], i) => expect(seen[i]![0]! - left!).toBeLessThanOrEqual(1));
    expect(end.day.status).toBe('done');
  });

  it('goes on with what waits when asked, and only then', () => {
    const cards = heap(20);
    const end = through(plan(5, 20), cards, known(cards), () => {});
    expect(end.day).toMatchObject({ status: 'done', revision: [] });
    const waiting = end.day.waiting.length;
    expect(waiting).toBeGreaterThan(5);
    const more = planDay(reviseMoreToday(end.settled, end.cards, end.attempts, now + DAY / 24), end.cards, end.attempts, now + DAY / 24);
    expect(more.status).toBe('todo');
    expect(more.revision.length).toBeGreaterThan(0);
    expect(more.revision.length + more.waiting.length).toBe(waiting);
  });

  it('still lets the learner take all new ones, or more', () => {
    const cards = heap(20);
    const full = withTodaySettled(plan(5, 15), cards, known(cards), now);
    expect(planDay(full, cards, known(cards), now).today).toHaveLength(0);
    expect(planDay(learnAnyway(full, now), cards, known(cards), now)).toMatchObject({ revisionOnly: false, fewerNew: false });
    expect(planDay(learnAnyway(full, now), cards, known(cards), now).today).toHaveLength(5);
    const end = through(plan(5, 60), heap(2), known(heap(2)), () => {});
    const more = learnMoreToday(end.settled, end.day, now + DAY / 24);
    expect(planDay(more, end.cards, end.attempts, now + DAY / 24).fresh.map(label)).toEqual(['67:6-10']);
  });

  it('another choice counts at once, and a new day starts afresh', () => {
    const cards = heap(20);
    const tight = withTodaySettled(plan(5, 15), cards, known(cards), now);
    const open = { ...tight, minutes: null };
    expect(planDay(open, cards, known(cards), now).revision).toHaveLength(20);
    expect(withTodaySettled(open, cards, known(cards), now).today!.set!.basis).not.toBe(tight.today!.set!.basis);
    expect(withTodaySettled(tight, cards, known(cards), at(20, 23, 59))).toBe(tight);
    const tomorrow = withTodaySettled(tight, cards, known(cards), at(21, 0, 1));
    expect(tomorrow.today!.date).toBe('2027-01-21');
    expect(withTodayOpen(tight).today).not.toHaveProperty('set');
  });

  it('says for tomorrow only what tomorrow will ask', () => {
    const cards = heap(20);
    const attempts = known(cards);
    const { tomorrow } = planDay(withTodaySettled(plan(5, 15), cards, attempts, now), cards, attempts, now);
    const next = planDay(plan(5, 15), cards, attempts, at(21, 12));
    expect(tomorrow.revision).toBe(next.portions.length);
    expect(tomorrow.revisionOnly).toBe(true);
  });
});

describe('neighbours that are well known', () => {
  const now = at(20);
  const one = (surah: number, from: number, to: number, gap: number) => card({ surah, from, to }, now - gap * DAY, gap);

  it('come together, up to 5 ayahs and 40 words', () => {
    const short = Array.from({ length: 11 }, (_, i) => one(112 + (i > 3 ? 1 : 0) + (i > 8 ? 1 : 0), i > 8 ? i - 8 : i > 3 ? i - 3 : i + 1, i > 8 ? i - 8 : i > 3 ? i - 3 : i + 1, 12));
    expect(portionsOf(short).map((p) => label(p.range)).sort()).toEqual(['112:1-4', '113:1-5', '114:1-2']);
    const long = [one(2, 6, 6, 12), one(2, 7, 7, 12), one(2, 8, 8, 12), one(2, 9, 9, 12), one(2, 10, 10, 12)];
    for (const { range } of portionsOf(long)) {
      let words = 0;
      for (let ayah = range.from; ayah <= range.to; ayah += 1) words += wordsOf(2, ayah);
      expect(words).toBeLessThanOrEqual(40);
    }
  });

  it('not when one of them is still weak', () => {
    expect(portionsOf([one(112, 1, 2, 12), one(112, 3, 4, 3)]).map((p) => label(p.range))).toEqual(['112:1-2', '112:3-4']);
  });

  it('one that comes a day later comes along, and leaves its card as it is', () => {
    const later = card({ surah: 112, from: 3, to: 4 }, now - 11 * DAY, 12);
    const cards = [one(112, 1, 2, 12), later, card({ surah: 113, from: 1, to: 2 }, now - 11 * DAY, 12)];
    const day = planDay(plan(5, 30), cards, known(cards), now);
    expect(day.portions.map(label)).toEqual(['112:1-4']);
    expect(day.revision).toContain(later);
    expect(planDay(plan(5), cards, known(cards), now).portions.map(label)).toEqual(['112:1-2']);
  });
});

describe('saved plans with a revision time', () => {
  it('reads old plans, new ones and damaged ones', () => {
    const old = JSON.parse(JSON.stringify(plan(3))) as Record<string, unknown>;
    expect(old).not.toHaveProperty('minutes');
    expect(parsePlan(old)).toEqual(plan(3));
    const cards = heap(4);
    for (const minutes of [1, 17, 45, null]) {
      const settled = { ...withTodaySettled(plan(3, minutes), cards, known(cards), at(20)), minutesLater: true };
      expect(parsePlan(JSON.parse(JSON.stringify(settled)))).toEqual(settled);
    }
    expect(parsePlan({ ...old, minutes: 'x' })).toEqual(plan(3));
    expect(parsePlan({ ...old, minutes: 0 })!.minutes).toBe(1);
    expect(parsePlan({ ...old, today: { date: '2027-01-20', extra: 0, newAnyway: false, set: { cards: [3] } } })!.today).not.toHaveProperty('set');
  });

  it('a backup keeps the time of a writing, and one without it still opens', () => {
    const attempts = [wrote(112, 1, at(2), 8123), wrote(112, 2, at(2))];
    const back = parseBackup(exportBackup({ cards: [], attempts, extras: { plan: plan(3, 25) as never } }, at(3)));
    expect(back.attempts).toEqual(attempts);
    expect(parsePlan(back.extras!.plan)!.minutes).toBe(25);
    expect(() => parseBackup(JSON.stringify({ ...back, attempts: [{ ...attempts[0], ms: -1 }] }))).toThrow(/ms/);
  });
});
