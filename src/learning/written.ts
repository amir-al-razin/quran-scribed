import type { Attempt, AyahRange, Mark, Rating } from '../types';
import { RATINGS } from './constants';
import { goodRun, rateFinished, returnTimes, type ComeBack } from './finish';
import { newCard } from './srs';
import type { LearningCard, SchedulerOptions } from './types';
import { addLocalDays, localDayKey } from './util';

/**
 * When written ayahs come back. A practice is saved ayah by ayah, so a portion may be left half
 * written at any moment. These are the rules:
 *
 * - Only written ayahs are ever scheduled. While a new portion grows, one card holds the ayahs
 *   written so far, and it is worked out again from all of them. Finished on the same day, the
 *   result is exactly that of a portion written in one go.
 * - The rest written on a later day joins the first part when both would come back within
 *   JOIN_DAYS of each other. The joined portion takes the earlier date and the weaker memory, so
 *   nothing moves further away. Otherwise the parts keep their own rhythm.
 * - A known portion gets its rating when all of it is written, as always. It is one rating, also when
 *   its ayahs were written straight through, while each ayah keeps a result of its own.
 * - Neighbouring portions may be practised as one (see portionsOf). Each of them then gets what its
 *   own ayahs earned, as if it had been practised alone.
 * - One ayah (or a few) of a larger portion never gets a second card. Written well, the portion
 *   keeps its date. Written badly, the portion comes back sooner, never later.
 */
const JOIN_DAYS = 2;
const DAY = 86_400_000;
/** After mistakes, as in rateFinished. */
const MISTAKE_DAYS = 3;

export interface WrittenAyah {
  ayah: number;
  at: number;
  /** From its first check. */
  marks: Mark[];
  hints: number;
  looks: number;
  /** Written with letters, from memory, and checked by the app. */
  proven: boolean;
  /** Saved the last time this practice was open. */
  earlier: boolean;
}

export interface PracticeSoFar {
  range: AyahRange;
  /** In mushaf order. */
  written: readonly WrittenAyah[];
  /** As they were when the practice was opened. */
  cards: readonly LearningCard[];
  /** The card that holds the ayahs written the last time. */
  partId: string | null;
  /** Earlier practice, without this one. */
  attempts: readonly Attempt[];
  options?: SchedulerOptions;
}

export interface ReturnChoice {
  rating: Rating;
  due: number;
  /** The cards to save for it. */
  cards: LearningCard[];
}

export interface PracticeReturn {
  /** Every time it could come back, soonest first. */
  times: ReturnChoice[];
  /** Which of these the app chooses. */
  own: number;
  /** How each written ayah went by itself. */
  ratings: Map<number, Rating>;
  /** The card that now holds the ayah written last. */
  partId: string | null;
  /** The larger portion these ayahs belong to, when they come back with it. */
  within: AyahRange | null;
}

const holds = (outer: AyahRange, inner: AyahRange) =>
  outer.surah === inner.surah && outer.from <= inner.from && outer.to >= inner.to;

function rateAll(list: readonly WrittenAyah[], daysSince: number | null, run: number): ComeBack {
  return rateFinished({
    marks: list.flatMap((w) => w.marks),
    ayahs: list.length,
    hints: list.reduce((n, w) => n + w.hints, 0),
    looks: list.reduce((n, w) => n + w.looks, 0),
    proven: list.every((w) => w.proven),
    daysSince,
    goodRun: run,
  });
}

/**
 * One ayah that did not go well never waits for days because the others did, and it does not send the
 * others back to the start either: the portion keeps its memory and is back by the next day. Only
 * when most of its ayahs went badly does it begin again.
 */
function ratePortion(list: readonly WrittenAyah[], daysSince: number | null, run: number): ComeBack {
  const all = rateAll(list, daysSince, run);
  const weak = list.filter((w) => rateAll([w], null, 0).rating === 'again').length;
  if (weak === 0 || (all.rating === 'again' && weak * 2 > list.length)) return all;
  return { rating: 'hard', maxDays: 1 };
}

/** The larger portion after some of its ayahs were practised alone. */
function comeSooner(card: LearningCard, went: ComeBack, now: number): LearningCard {
  const latest =
    went.rating === 'again' ? addLocalDays(now, 1) : went.maxDays !== null ? now + went.maxDays * DAY : Infinity;
  return latest < card.due ? { ...card, due: latest } : card;
}

function join(part: LearningCard, more: LearningCard): LearningCard | null {
  const touching = part.range.to + 1 === more.range.from || more.range.to + 1 === part.range.from;
  if (!touching || Math.abs(part.due - more.due) > JOIN_DAYS * DAY) return null;
  const weaker = more.stability <= part.stability ? more : part;
  return {
    ...weaker,
    id: part.id,
    createdAt: part.createdAt,
    range: {
      surah: part.range.surah,
      from: Math.min(part.range.from, more.range.from),
      to: Math.max(part.range.to, more.range.to),
    },
    due: Math.min(part.due, more.due),
    // Practised today, so the day does not ask for the ayahs written a minute ago once more.
    lastReviewAt: more.lastReviewAt,
  };
}

function runsOf(list: readonly WrittenAyah[]): WrittenAyah[][] {
  const out: WrittenAyah[][] = [];
  for (const w of list) {
    const last = out[out.length - 1];
    if (last && last[last.length - 1]!.ayah === w.ayah - 1) last.push(w);
    else out.push([w]);
  }
  return out;
}

/** What to save for one portion, for each time. */
interface Outcome {
  chosen: ComeBack;
  /** The cards for one time. Null asks for the app's own choice. */
  build: (pick: Rating | null) => LearningCard[];
  within: AyahRange | null;
}

/** The portions that this range is made of, when it is more than one and they cover it exactly. */
export function portionsWithin(cards: readonly LearningCard[], range: AyahRange): LearningCard[] | null {
  const inside = cards.filter((c) => holds(range, c.range)).sort((a, b) => a.range.from - b.range.from || a.range.to - b.range.to);
  let next = range.from;
  for (const c of inside) {
    if (c.range.from !== next) return null;
    next = c.range.to + 1;
  }
  return inside.length > 1 && next === range.to + 1 ? inside : null;
}

function outcomeOf(p: PracticeSoFar): Outcome | null {
  const { range, written, cards, attempts, options = {} } = p;
  if (written.length === 0) return null;
  const { surah } = range;
  const now = Math.max(...written.map((w) => w.at));

  const whole = written.length === range.to - range.from + 1;
  const known = cards.find((c) => c.range.surah === surah && c.range.from === range.from && c.range.to === range.to);
  if (known && whole) {
    const daysSince = known.lastReviewAt === null ? null : (now - known.lastReviewAt) / DAY;
    const chosen = ratePortion(written, daysSince, goodRun(attempts, range));
    const times = returnTimes(known, chosen, now, options);
    return { chosen, build: (pick) => [times.find((t) => t.rating === (pick ?? chosen.rating))!.card], within: null };
  }

  const inside = known ? null : portionsWithin(cards, range);
  if (inside) {
    const each = inside.flatMap((c) => {
      const own = written.filter((w) => w.ayah >= c.range.from && w.ayah <= c.range.to);
      // Written the last time this practice was open: its result is in the card already.
      if (own.every((w) => w.earlier)) return [];
      const outcome = outcomeOf({ ...p, range: c.range, written: own, partId: null });
      return outcome ? [outcome] : [];
    });
    if (each.length === 0) return null;
    const dueOf = (o: Outcome) => Math.min(...o.build(null).map((c) => c.due));
    const soonest = each.reduce((a, b) => (dueOf(b) < dueOf(a) ? b : a));
    return { chosen: soonest.chosen, build: (pick) => each.flatMap((o) => o.build(pick)), within: null };
  }

  const part = cards.find((c) => c.id === p.partId && c.range.surah === surah) ?? null;
  const inPart = (w: WrittenAyah) => !!part && w.ayah >= part.range.from && w.ayah <= part.range.to;
  const partWritten = written.filter(inPart);
  // Nothing else happened to the first part, and it is still the same day: one practice.
  const sameDay =
    !!part &&
    part.reps <= 1 &&
    partWritten.length === part.range.to - part.range.from + 1 &&
    partWritten.every((w) => localDayKey(w.at) === localDayKey(now));
  const mine = written.filter((w) => (inPart(w) ? sameDay : !w.earlier));
  if (mine.length === 0) return null;

  const pieces = runsOf(mine).map((list) => {
    const own: AyahRange = { surah, from: list[0]!.ayah, to: list[list.length - 1]!.ayah };
    const larger = cards.filter((c) => c !== part && holds(c.range, own));
    const went = ratePortion(list, null, 0);
    const reuse = sameDay && part && holds(own, part.range);
    const fresh = newCard(own, now, {
      ...options,
      id: reuse ? part.id : `card:${surah}:${own.from}:${Math.min(...list.map((w) => w.at))}`,
    });
    return { larger, went, times: returnTimes(fresh, went, now, options) };
  });

  const build = (pick: Rating | null) => {
    const out: LearningCard[] = [];
    let joined = sameDay ? null : part;
    for (const { larger, went, times } of pieces) {
      if (larger.length > 0) {
        const how: ComeBack =
          pick === null || pick === went.rating ? went : { rating: pick, maxDays: pick === 'hard' ? MISTAKE_DAYS : null };
        out.push(...larger.map((c) => comeSooner(c, how, now)));
        continue;
      }
      const card = times.find((t) => t.rating === (pick ?? went.rating))!.card;
      const both = joined && join(joined, card);
      if (both) joined = both;
      else out.push(card);
    }
    if (joined && joined !== part) out.unshift(joined);
    return out;
  };
  return {
    chosen: ratePortion(mine, null, 0),
    build,
    within: pieces.length === 1 ? (pieces[0]!.larger[0]?.range ?? null) : null,
  };
}

/** Work out what to save for the ayahs written so far. Null while none is. */
export function returnOfWritten(p: PracticeSoFar): PracticeReturn | null {
  const { written } = p;
  const outcome = outcomeOf(p);
  if (!outcome) return null;
  const { chosen, build, within } = outcome;
  const ratings = new Map(written.map((w) => [w.ayah, rateAll([w], null, 0).rating]));
  const newest = written.reduce((a, b) => (b.at >= a.at ? b : a)).ayah;

  const times: ReturnChoice[] = [];
  let own = 0;
  for (const rating of RATINGS) {
    const isOwn = rating === chosen.rating;
    const list = build(isOwn ? null : rating);
    const choice = { rating, due: Math.min(...list.map((c) => c.due)), cards: list };
    const last = times[times.length - 1];
    // Two ways to the same time are one choice. Several portions may also come out of order.
    if (last && choice.due - last.due < 60_000) {
      if (isOwn) times[times.length - 1] = choice;
    } else times.push(choice);
    if (isOwn) own = times.length - 1;
  }
  return {
    times,
    own,
    ratings,
    partId: times[own]!.cards.find((c) => c.range.from <= newest && c.range.to >= newest)?.id ?? null,
    within,
  };
}

/**
 * What is kept as the result of an ayah after the user picked another time. Asking to see it sooner
 * does not make a good writing bad, and asking for later does not make a bad one good.
 */
export function keptRating(own: Rating, picked: Rating | null): Rating {
  if (picked === null || own === 'again') return own;
  return picked === 'again' ? 'hard' : picked;
}
