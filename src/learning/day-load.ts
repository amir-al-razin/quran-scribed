import type { Attempt, AyahRange } from '../types';
import { TOGETHER_AYAHS, TOGETHER_WORDS } from '../compose/together';
import { ayahFacts, ayahKey, wroteAyah } from './ayahs';
import { paceOf, rangeMs, wordsOf, type Pace } from './pace';
import { dueNowCards, recallChance } from './srs';
import type { LearningCard } from './types';
import { compareMushafCards, localDayEndMs, localDayKey, localDayStartMs } from './util';

/**
 * What one day asks for, when the user chose how long to revise. The rules:
 *
 * - How full the time is comes from the coming week (two parts) and from today (one part), in the user's
 *   own writing time. A light day never hides a full week. Up to a third of the chosen time there is room
 *   for all the new ayahs. From there they get fewer in a straight line, and there are none when the week
 *   is full, or when three days of revision are waiting already. Today alone would not do: new ayahs then
 *   jump between all and none from day to day, and in 90 days fewer are learned (see ninety-days.ts).
 * - The revision most likely to be forgotten comes first, and as much of it as fits. The rest waits
 *   for another day. At least one portion is always offered.
 * - A portion that waited longer than a week goes before the others, one such portion a day and the
 *   longest wait first. So each day the queue of old portions gets shorter, and none waits for ever.
 * - A day is settled once, when it is first opened, and kept with the plan. Doing the revision, or
 *   practising something else, changes neither the list nor the number of new ayahs. Another choice of
 *   minutes or of ayahs a day settles it again.
 */
export interface DaySet {
  /** The choices it was worked out from. */
  basis: string;
  /** Ids of the portions to revise, in this order. */
  cards: string[];
  /** New ayahs for the day. */
  fresh: number;
}

export interface LoadChoice {
  perDay: number;
  /** Null is no limit. */
  minutes: number | null;
}

export const MAX_MINUTES = 1440;
/** Up to this part of the chosen time there is room for all the new ayahs. */
export const ROOM = 1 / 3;
/** How much today counts beside the coming week. So three full days waiting leave no room at all. */
const TODAY = 1 / 3;
const WEEK = 7;
/** A gap grows about this much each time a portion goes well. */
const GAP_GROWTH = 2.5;
const LONG_WAIT_DAYS = 7;
const DAY = 86_400_000;
const MINUTE = 60_000;

/** Coming back after at least this many days is knowing it well. */
const WELL_KNOWN_DAYS = 7;
/** A well known neighbour that would come within so many days comes along. */
const NEAR_DAYS = 2;

export function normalizeMinutes(value: number): number {
  return Number.isFinite(value) ? Math.max(1, Math.min(MAX_MINUTES, Math.round(value))) : 1;
}

export const basisOf = ({ perDay, minutes }: LoadChoice) => `${perDay}/${minutes ?? 'none'}`;

/** How many new ayahs fit beside the revision of the coming week, of which this much is due now. */
export function newBeside(choice: LoadChoice, week: number, due: number): number {
  if (choice.minutes === null) return choice.perDay;
  const time = choice.minutes * MINUTE;
  const perDay = week / WEEK;
  const fill = Math.max(perDay, perDay * (1 - TODAY) + due * TODAY) / time;
  const share = Math.max(0, Math.min(1, (1 - fill) / (1 - ROOM)));
  return Math.ceil(choice.perDay * share);
}

/** The revision of the coming week, also what comes back twice in it. */
function weekMs(cards: readonly LearningCard[], pace: Pace, now: number): number {
  const end = localDayEndMs(now);
  let ms = 0;
  for (const c of cards) {
    let gap = Math.max(1, (c.due - (c.lastReviewAt ?? c.createdAt)) / DAY);
    for (let at = Math.max(0, (c.due - end) / DAY); at < WEEK; at += gap) {
      ms += rangeMs(c.range, pace);
      gap *= GAP_GROWTH;
    }
  }
  return ms;
}

const isWellKnown = (c: LearningCard) =>
  c.lastReviewAt !== null && c.reps >= 2 && c.due - c.lastReviewAt >= WELL_KNOWN_DAYS * DAY;

/** The weakest first. Equal ones in the order of the mushaf. */
export function weakestFirst(cards: readonly LearningCard[], now: number): LearningCard[] {
  const chance = new Map(cards.map((c) => [c, recallChance(c, now)]));
  return [...cards].sort((a, b) => chance.get(a)! - chance.get(b)! || compareMushafCards(a, b));
}

/** As many of these as fit, and at least one. */
export function pickRevision(due: readonly LearningCard[], roomMs: number, pace: Pace, now: number): LearningCard[] {
  const order = weakestFirst(due, now);
  const oldest = order.reduce<LearningCard | null>((a, b) => (a && a.due <= b.due ? a : b), null);
  const first = oldest && localDayEndMs(now) - oldest.due > (LONG_WAIT_DAYS + 1) * DAY ? oldest : order[0];
  if (!first) return [];
  const chosen = new Set([first]);
  let left = roomMs - rangeMs(first.range, pace);
  for (const c of order) {
    const ms = rangeMs(c.range, pace);
    if (chosen.has(c) || ms > left) continue;
    chosen.add(c);
    left -= ms;
  }
  return order.filter((c) => chosen.has(c));
}

const wordsIn = (r: AyahRange) => {
  let n = 0;
  for (let ayah = r.from; ayah <= r.to; ayah += 1) n += wordsOf(r.surah, ayah);
  return n;
};
const fitsOneGo = (r: AyahRange) => r.to - r.from < TOGETHER_AYAHS && wordsIn(r) <= TOGETHER_WORDS;
/** Two neighbours as one, when that can be written in one go. */
function joined(a: AyahRange, b: AyahRange): AyahRange | null {
  if (a.surah !== b.surah || (a.to + 1 !== b.from && b.to + 1 !== a.from)) return null;
  const both = { surah: a.surah, from: Math.min(a.from, b.from), to: Math.max(a.to, b.to) };
  return fitsOneGo(both) ? both : null;
}

/** Well known neighbours that would come a day or two later anyway, while there is room for them. */
function neighbours(chosen: readonly LearningCard[], cards: readonly LearningCard[], roomMs: number, pace: Pace, now: number): LearningCard[] {
  const end = localDayEndMs(now);
  const near = cards.filter(
    (c) => isWellKnown(c) && c.due > end && c.due <= end + NEAR_DAYS * DAY && localDayKey(c.lastReviewAt!) !== localDayKey(now),
  );
  const out: LearningCard[] = [];
  let left = roomMs - chosen.reduce((n, c) => n + rangeMs(c.range, pace), 0);
  for (const c of near.sort(compareMushafCards)) {
    const ms = rangeMs(c.range, pace);
    if (ms > left) continue;
    if (portionsOf([...chosen, ...out]).some((p) => p.known && joined(p.range, c.range))) {
      out.push(c);
      left -= ms;
    }
  }
  return out;
}

/**
 * The portions as they are practised: well known neighbours become one, small enough to be written in
 * one go. Only the practice is joined. Every card stays as it is and gets a result of its own.
 */
export function portionsOf(cards: readonly LearningCard[]): Array<{ range: AyahRange; known: boolean }> {
  const place = new Map(cards.map((c, i) => [c, i]));
  const out: Array<{ range: AyahRange; known: boolean; at: number }> = [];
  for (const c of [...cards].sort(compareMushafCards)) {
    const known = isWellKnown(c);
    const last = out[out.length - 1];
    const both = known && last?.known ? joined(last.range, c.range) : null;
    if (both) {
      last!.range = both;
      last!.at = Math.min(last!.at, place.get(c)!);
    } else out.push({ range: { ...c.range }, known, at: place.get(c)! });
  }
  return out.sort((a, b) => a.at - b.at).map(({ range, known }) => ({ range, known }));
}

/** Time spent today on ayahs known before today. Each counts once. */
function revisedMs(cards: readonly LearningCard[], attempts: readonly Attempt[], pace: Pace, now: number): number {
  const [start, end] = [localDayStartMs(now), localDayEndMs(now)];
  const isToday = (at: number) => at >= start && at <= end;
  const done = attempts.filter((a) => isToday(a.at));
  if (done.length === 0) return 0;
  const facts = ayahFacts(cards, attempts);
  const seen = new Set<number>();
  let ms = 0;
  for (const a of done) {
    for (let ayah = a.range.from; ayah <= a.range.to; ayah += 1) {
      const key = ayahKey(a.range.surah, ayah);
      const first = facts.get(key)?.firstWritten;
      if (seen.has(key) || !wroteAyah(a, ayah) || first == null || isToday(first)) continue;
      seen.add(key);
      ms += rangeMs({ surah: a.range.surah, from: ayah, to: ayah }, pace);
    }
  }
  return ms;
}

/** Portions due that were not practised today yet. */
export function dueUntouched(cards: LearningCard[], now: number): LearningCard[] {
  const [start, end] = [localDayStartMs(now), localDayEndMs(now)];
  return dueNowCards(cards, now).filter((c) => {
    const at = c.lastReviewAt ?? c.createdAt;
    return at < start || at > end;
  });
}

export function settleDay(choice: LoadChoice, cards: LearningCard[], attempts: readonly Attempt[], now: number): DaySet {
  const pace = paceOf(attempts, now);
  const due = dueUntouched(cards, now);
  const done = revisedMs(cards, attempts, pace, now);
  const room = choice.minutes === null ? Infinity : choice.minutes * MINUTE - done;
  const chosen = room <= 0 ? [] : pickRevision(due, room, pace, now);
  const list = [...chosen, ...neighbours(chosen, cards, room, pace, now)];
  return {
    basis: basisOf(choice),
    cards: list.map((c) => c.id),
    fresh: newBeside(choice, weekMs(cards, pace, now) + done, due.reduce((n, c) => n + rangeMs(c.range, pace), done)),
  };
}

/** The next part of what waits, for someone who wants to go on. */
export function moreRevision(set: DaySet, minutes: number | null, waiting: readonly LearningCard[], attempts: readonly Attempt[], now: number): DaySet {
  const room = minutes === null ? Infinity : minutes * MINUTE;
  return { ...set, cards: [...set.cards, ...pickRevision(waiting, room, paceOf(attempts, now), now).map((c) => c.id)] };
}
