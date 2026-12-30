import type { Attempt, AyahRange, AyahRef } from '../types';
import { ayahFacts, ayahKey, wroteAyah } from './ayahs';
import { SURAH_AYAH_COUNTS } from './constants';
import type { AyahState } from './quran-map';
import { basisOf, dueUntouched, moreRevision, normalizeMinutes, portionsOf, settleDay, type DaySet } from './day-load';
import { paceOf, rangeMs } from './pace';
import { dueCards, dueNowCards } from './srs';
import type { LearningCard } from './types';
import { addLocalDays, clampRange, isPlainObject, isValidAyah, isValidRange, localDayEndMs, localDayKey, localDayStartMs } from './util';

/**
 * The optional daily plan. Everything about a day is worked out from the saved practice itself. A new
 * ayah is done for the day when it was written, also when it went badly: it then comes back soon as
 * revision. Nothing else finishes it, and a missed day leaves no debt behind.
 */
export type PlanKind = 'juz-amma' | 'surah' | 'range';

export interface StudyPlan {
  id: 'active';
  kind: PlanKind;
  /** What to memorise, in the order it is learned. */
  ranges: AyahRange[];
  perDay: number;
  /** Minutes of revision a day. Null is no limit. Missing while the user has not chosen. */
  minutes?: number | null;
  /** The question about it on Home was put aside. */
  minutesLater?: boolean;
  startedAt: number;
  paused: boolean;
  /** Choices that belong to one day only. */
  today: PlanDayChoice | null;
}

export interface PlanDayChoice {
  /** Local date, YYYY-MM-DD. */
  date: string;
  /** Ayahs added with "Learn more today". */
  extra: number;
  /** Learn new ayahs although a lot of revision is due. */
  newAnyway: boolean;
  /** What the day asks for, once it is settled. Only with a chosen time. */
  set?: DaySet;
}

export interface PlanDay {
  status: 'todo' | 'done' | 'finished';
  /** Portions due that were not practised today yet. */
  revision: LearningCard[];
  /** The same as they are practised: neighbours that are well known come together. */
  portions: AyahRange[];
  /** Due as well, but more than the chosen time holds. They wait for another day, or for "Revise more". */
  waiting: LearningCard[];
  /** About how long the revision left today takes. Null while no time was chosen. */
  minutesLeft: number | null;
  /** Portions practised today that are ready for one more look. Never needed to finish the day. */
  again: LearningCard[];
  /** New portions still to learn today. */
  fresh: AyahRange[];
  next: { kind: 'revision' | 'new'; range: AyahRange } | null;
  /** Ayahs written today for the first time. Those that went badly are in tryAgain, not in learnedToday. */
  learnedToday: AyahRange[];
  tryAgain: AyahRange[];
  /** Today's new ayahs one by one, written or not, in the order they are learned. */
  today: Array<AyahRef & { state: AyahState; written: boolean }>;
  revisedToday: number;
  /** So much revision is due that today is for revision alone. */
  revisionOnly: boolean;
  /** There are new ayahs today, but fewer than usual, because revision takes most of the chosen time. */
  fewerNew: boolean;
  revisionAyahs: number;
  revisionLimit: number;
  learned: number;
  total: number;
  daysLeft: number;
  tomorrow: { revision: number; fresh: AyahRange[]; revisionOnly: boolean };
}

export const MAX_PER_DAY = 50;
/** A longer portion is hard to finish in one go. */
const MAX_PORTION = 5;

const key = ayahKey;

export function juzAmmaRanges(shortFirst: boolean): AyahRange[] {
  const out: AyahRange[] = [];
  for (let surah = 78; surah <= 114; surah += 1) {
    out.push({ surah, from: 1, to: SURAH_AYAH_COUNTS[surah - 1]! });
  }
  return shortFirst ? out.reverse() : out;
}

/** Everything from one ayah to another, in mushaf order. The two ends may be given either way round. */
export function rangesBetween(a: AyahRef, b: AyahRef): AyahRange[] {
  const [start, end] = key(a.surah, a.ayah) <= key(b.surah, b.ayah) ? [a, b] : [b, a];
  const out: AyahRange[] = [];
  for (let surah = start.surah; surah <= end.surah; surah += 1) {
    const range = clampRange({
      surah,
      from: surah === start.surah ? start.ayah : 1,
      to: surah === end.surah ? end.ayah : SURAH_AYAH_COUNTS[surah - 1]!,
    });
    if (range) out.push(range);
  }
  return out;
}

export function normalizePerDay(value: number): number {
  return Number.isFinite(value) ? Math.max(1, Math.min(MAX_PER_DAY, Math.round(value))) : 1;
}

export function newPlan(kind: PlanKind, ranges: AyahRange[], perDay: number, now: number, minutes?: number | null): StudyPlan {
  return {
    id: 'active',
    kind,
    ranges,
    perDay: normalizePerDay(perDay),
    ...(minutes === undefined ? {} : { minutes: minutes === null ? null : normalizeMinutes(minutes) }),
    startedAt: now,
    paused: false,
    today: null,
  };
}

function parseSet(value: unknown): DaySet | null {
  if (!isPlainObject(value)) return null;
  const { basis, cards, fresh } = value;
  if (typeof basis !== 'string' || typeof fresh !== 'number' || !Number.isFinite(fresh)) return null;
  if (!Array.isArray(cards) || !cards.every((c) => typeof c === 'string')) return null;
  return { basis, cards: [...cards], fresh: Math.max(0, Math.min(MAX_PER_DAY, Math.round(fresh))) };
}

/** Read a plan from a backup or the database. Anything unusable is no plan, never an error. */
export function parsePlan(value: unknown): StudyPlan | null {
  if (!isPlainObject(value)) return null;
  const { kind, ranges, perDay, startedAt, paused, today } = value;
  if (kind !== 'juz-amma' && kind !== 'surah' && kind !== 'range') return null;
  if (!Array.isArray(ranges) || ranges.length === 0 || ranges.length > 114 || !ranges.every(isValidRange)) return null;
  if (typeof perDay !== 'number' || !Number.isFinite(perDay)) return null;
  if (typeof startedAt !== 'number' || !Number.isFinite(startedAt)) return null;
  const plan = newPlan(kind, ranges.map(({ surah, from, to }) => ({ surah, from, to })), perDay, startedAt);
  plan.paused = paused === true;
  const { minutes, minutesLater } = value;
  if (minutes === null) plan.minutes = null;
  else if (typeof minutes === 'number' && Number.isFinite(minutes)) plan.minutes = normalizeMinutes(minutes);
  if (minutesLater === true) plan.minutesLater = true;
  if (isPlainObject(today) && typeof today.date === 'string') {
    const extra = typeof today.extra === 'number' && Number.isFinite(today.extra) ? Math.max(0, Math.round(today.extra)) : 0;
    plan.today = { date: today.date, extra, newAnyway: today.newAnyway === true };
    const set = parseSet(today.set);
    if (set) plan.today.set = set;
  }
  return plan;
}

/** When each ayah was first written. Any practice of it counts, also as part of another portion. */
export function firstPractised(
  cards: ReadonlyArray<Pick<LearningCard, 'range' | 'createdAt'>>,
  attempts: readonly Attempt[],
): Map<number, number> {
  const known = new Map<number, number>();
  for (const [k, f] of ayahFacts(cards, attempts)) if (f.firstWritten !== null) known.set(k, f.firstWritten);
  return known;
}

/** How many ayahs of a choice are learned, as the map counts them. */
export function learnedOf(ranges: readonly AyahRange[], cards: readonly LearningCard[], attempts: readonly Attempt[]): number {
  const facts = ayahFacts(cards, attempts);
  return listAyahs(ranges).filter((a) => facts.get(key(a.surah, a.ayah))?.learned).length;
}

export function isRangeKnown(known: ReadonlyMap<number, number>, range: AyahRange): boolean {
  for (let ayah = range.from; ayah <= range.to; ayah += 1) {
    if (!known.has(key(range.surah, ayah))) return false;
  }
  return true;
}

function listAyahs(ranges: readonly AyahRange[]): AyahRef[] {
  const seen = new Set<number>();
  const out: AyahRef[] = [];
  for (const r of ranges) {
    for (let ayah = r.from; ayah <= r.to; ayah += 1) {
      const k = key(r.surah, ayah);
      if (seen.has(k) || !isValidAyah(r.surah, ayah)) continue;
      seen.add(k);
      out.push({ surah: r.surah, ayah });
    }
  }
  return out;
}

/** Neighbouring ayahs of one surah become one range. */
function toRanges(ayahs: readonly AyahRef[]): AyahRange[] {
  const out: AyahRange[] = [];
  for (const { surah, ayah } of ayahs) {
    const last = out[out.length - 1];
    if (last && last.surah === surah && last.to === ayah - 1) last.to = ayah;
    else out.push({ surah, from: ayah, to: ayah });
  }
  return out;
}

/** Like toRanges, with long ones split evenly so each can be finished in one go. */
function toPortions(ayahs: readonly AyahRef[]): AyahRange[] {
  return toRanges(ayahs).flatMap((r) => {
    const parts = Math.ceil((r.to - r.from + 1) / MAX_PORTION);
    const out: AyahRange[] = [];
    let from = r.from;
    for (let left = parts; left > 0; left -= 1) {
      const size = Math.ceil((r.to - from + 1) / left);
      out.push({ surah: r.surah, from, to: from + size - 1 });
      from += size;
    }
    return out;
  });
}

export function countAyahs(ranges: readonly AyahRange[]): number {
  return ranges.reduce((sum, r) => sum + r.to - r.from + 1, 0);
}

/** How many ayahs of a choice are there, and how many are still new. */
export function planSize(
  ranges: readonly AyahRange[],
  known: ReadonlyMap<number, number>,
): { total: number; fresh: number } {
  const all = listAyahs(ranges);
  return { total: all.length, fresh: all.filter((a) => !known.has(key(a.surah, a.ayah))).length };
}

/** The new portions of each day to come, as if every day were done in full. */
export function daysOfNew(ranges: readonly AyahRange[], known: ReadonlyMap<number, number>, perDay: number): (day: number) => AyahRange[] {
  const unknown = listAyahs(ranges).filter((a) => !known.has(key(a.surah, a.ayah)));
  return (day) => toPortions(unknown.slice(day * perDay, (day + 1) * perDay));
}

/** "About 5 weeks", for this many days of learning. */
export function describeDays(days: number): string {
  if (days <= 1) return 'One day';
  if (days < 14) return `${days} days`;
  if (days < 63) return `About ${Math.round(days / 7)} weeks`;
  const months = Math.round(days / 30.44);
  if (months < 24) return `About ${months} months`;
  return `About ${Math.round(days / 365.25)} years`;
}

/**
 * For plans without a chosen time. Above this many ayahs of revision, new ones wait. It grows with the plan, because learning more
 * each day also brings more back each day.
 */
export function revisionLimit(perDay: number): number {
  return Math.max(20, perDay * 8);
}

function choiceFor(plan: StudyPlan, now: number): PlanDayChoice {
  const date = localDayKey(now);
  return plan.today?.date === date ? plan.today : { date, extra: 0, newAnyway: false };
}

function dueAyahs(cards: readonly LearningCard[]): Set<number> {
  const out = new Set<number>();
  for (const c of cards) {
    for (let ayah = c.range.from; ayah <= c.range.to; ayah += 1) out.add(key(c.range.surah, ayah));
  }
  return out;
}

/** The settled day of someone who chose how long to revise. Null when nothing was chosen. */
function daySet(plan: StudyPlan, choice: PlanDayChoice, cards: LearningCard[], attempts: readonly Attempt[], now: number): DaySet | null {
  if (plan.minutes === undefined) return null;
  const chosen = { perDay: plan.perDay, minutes: plan.minutes };
  return choice.set?.basis === basisOf(chosen) ? choice.set : settleDay(chosen, cards, attempts, now);
}

/**
 * The plan with today settled, to be saved. The same plan when there is nothing to settle. Until it is
 * saved, planDay works out the same day by itself.
 */
export function withTodaySettled(plan: StudyPlan, cards: LearningCard[], attempts: readonly Attempt[], now: number): StudyPlan {
  const choice = choiceFor(plan, now);
  const set = daySet(plan, choice, cards, attempts, now);
  return set === null || set === choice.set ? plan : { ...plan, today: { ...choice, set } };
}

export function planDay(
  plan: StudyPlan,
  cards: LearningCard[],
  attempts: Attempt[],
  now: number,
  /** Ayahs with unfinished work, see quranMap. */
  begun: ReadonlySet<number> = new Set(),
): PlanDay {
  const choice = choiceFor(plan, now);
  const facts = ayahFacts(cards, attempts);
  const known = new Map<number, number>();
  for (const [k, f] of facts) if (f.firstWritten !== null) known.set(k, f.firstWritten);
  const [dayStart, dayEnd] = [localDayStartMs(now), localDayEndMs(now)];
  const isToday = (ms: number) => ms >= dayStart && ms <= dayEnd;
  const all = listAyahs(plan.ranges);
  const isLearned = (a: AyahRef) => !!facts.get(key(a.surah, a.ayah))?.learned;
  const unknown = all.filter((a) => !known.has(key(a.surah, a.ayah)));
  const writtenNow = all.filter((a) => {
    const at = known.get(key(a.surah, a.ayah));
    return at !== undefined && at >= plan.startedAt && isToday(at);
  });

  // A portion practised today may be due again within hours. That is a bonus, not today's work.
  const touchedToday = (c: LearningCard) => isToday(c.lastReviewAt ?? c.createdAt);
  const again = dueNowCards(cards, now).filter(touchedToday);
  const allDue = dueUntouched(cards, now);
  const set = daySet(plan, choice, cards, attempts, now);
  const revision = set
    ? set.cards.flatMap((id) => cards.find((c) => c.id === id && !touchedToday(c)) ?? [])
    : allDue;
  const waiting = set ? allDue.filter((c) => !set.cards.includes(c.id)) : [];
  const portions = set ? portionsOf(revision).map((p) => p.range) : revision.map((c) => c.range);
  const pace = set && paceOf(attempts, now);

  // Counted over the whole day, so the advice does not change while the revision gets done.
  const load = dueAyahs(revision);
  const revisedAyahs = new Set<number>();
  for (const a of attempts) {
    if (!isToday(a.at)) continue;
    for (let ayah = a.range.from; ayah <= a.range.to; ayah += 1) {
      const k = key(a.range.surah, ayah);
      const first = known.get(k);
      if (!wroteAyah(a, ayah) || first === undefined || isToday(first)) continue;
      revisedAyahs.add(k);
      load.add(k);
    }
  }
  // A portion is revised when each ayah known before today was written again today.
  const revisedToday = cards.filter((c) => {
    if (!touchedToday(c)) return false;
    const old = [...dueAyahs([c])].filter((k) => known.has(k) && !isToday(known.get(k)!));
    return old.length > 0 && old.every((k) => revisedAyahs.has(k));
  }).length;
  const limit = revisionLimit(plan.perDay);
  const base = choice.newAnyway ? plan.perDay : set ? set.fresh : load.size > limit ? 0 : plan.perDay;
  const revisionOnly = base === 0 && unknown.length > 0;

  const wanted = revisionOnly ? 0 : Math.max(0, base + choice.extra - writtenNow.length);
  const left = unknown.slice(0, wanted);
  const fresh = toPortions(left);
  const learned = all.filter(isLearned).length;
  const next = portions[0]
    ? { kind: 'revision' as const, range: portions[0] }
    : fresh[0]
      ? { kind: 'new' as const, range: fresh[0] }
      : null;

  const nextDay = addLocalDays(now, 1);
  const setTomorrow = plan.minutes === undefined ? null : settleDay({ perDay: plan.perDay, minutes: plan.minutes }, cards, attempts, nextDay);
  const dueTomorrow = setTomorrow
    ? portionsOf(cards.filter((c) => setTomorrow.cards.includes(c.id)))
    : dueCards(cards, nextDay);
  const newTomorrow = setTomorrow ? setTomorrow.fresh : dueAyahs(dueCards(cards, nextDay)).size > limit ? 0 : plan.perDay;

  return {
    status: next ? 'todo' : learned === all.length ? 'finished' : 'done',
    revision,
    portions,
    waiting,
    minutesLeft: pace && Math.max(1, Math.round(portions.reduce((ms, r) => ms + rangeMs(r, pace), 0) / 60_000)),
    again,
    fresh,
    next,
    learnedToday: toRanges(writtenNow.filter(isLearned)),
    tryAgain: toRanges(writtenNow.filter((a) => !isLearned(a))),
    // In the order of the plan, whichever was written first.
    today: all
      .filter((a) => writtenNow.includes(a) || left.includes(a))
      .map((a) => {
        const k = key(a.surah, a.ayah);
        const written = writtenNow.includes(a);
        const begunNow = written || facts.has(k) || begun.has(k);
        return { ...a, state: isLearned(a) ? ('learned' as const) : begunNow ? ('started' as const) : ('new' as const), written };
      }),
    revisedToday,
    revisionOnly,
    fewerNew: base > 0 && base < plan.perDay && unknown.length + writtenNow.length > base,
    revisionAyahs: load.size,
    revisionLimit: limit,
    learned,
    total: all.length,
    daysLeft: Math.ceil(unknown.length / plan.perDay),
    tomorrow: {
      revision: dueTomorrow.length,
      fresh: toRanges(unknown.slice(wanted, wanted + newTomorrow)),
      revisionOnly: newTomorrow === 0 && unknown.length > 0,
    },
  };
}

/** One more day's worth of new ayahs, today only. */
export function learnMoreToday(plan: StudyPlan, day: PlanDay, now: number): StudyPlan {
  return { ...plan, today: { ...choiceFor(plan, now), extra: day.today.filter((a) => a.written).length, newAnyway: true } };
}

/** All the usual new ayahs today, although revision takes most of the time. */
export function learnAnyway(plan: StudyPlan, now: number): StudyPlan {
  return { ...plan, today: { ...choiceFor(plan, now), newAnyway: true } };
}

/** Go on with revision that would have waited, today only. */
export function reviseMoreToday(plan: StudyPlan, cards: LearningCard[], attempts: readonly Attempt[], now: number): StudyPlan {
  const settled = withTodaySettled(plan, cards, attempts, now);
  const set = settled.today?.set;
  if (!set || plan.minutes === undefined) return plan;
  const waiting = dueUntouched(cards, now).filter((c) => !set.cards.includes(c.id));
  return { ...settled, today: { ...settled.today!, set: moreRevision(set, plan.minutes, waiting, attempts, now) } };
}

/** The day is worked out afresh, after saved work was put back or taken away. */
export function withTodayOpen(plan: StudyPlan): StudyPlan {
  if (!plan.today?.set) return plan;
  const { set: _, ...today } = plan.today;
  return { ...plan, today };
}
