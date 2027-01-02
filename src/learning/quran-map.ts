import type { Attempt, AyahRange } from '../types';
import { ayahFacts, ayahKey } from './ayahs';
import { SURAH_AYAH_COUNTS } from './constants';
import { dueNowCards } from './srs';
import type { LearningCard, TimeInput } from './types';
import { clampRange, toMs } from './util';

/** Stage thresholds (in scheduled rest days) for learned ayahs under FSRS at 95% retention. */
export const GROWING_DAYS = 3;
export const STEADY_DAYS = 7;
export const STRONG_DAYS = 14;
const DAY = 86_400_000;
/** Slightly over a 1-hour DST clock shift, narrow enough that same-day repeats never jump a stage. */
const DST_GRACE_DAYS = 0.05;
/** New ayahs offered in one go, as when choosing a portion. */
const NEW_AT_ONCE = 3;

/** Learned stages in ascending order of scheduled rest. */
export type LearnedStage = 'fresh' | 'growing' | 'steady' | 'strong';

/**
 * new: not started. started: a step was done, or it was written with too many mistakes.
 * fresh / growing / steady / strong: written well from memory, grouped by scheduled rest.
 */
export type AyahState = 'new' | 'started' | LearnedStage;

export const STAGE_RANK: Record<LearnedStage, number> = {
  fresh: 1,
  growing: 2,
  steady: 3,
  strong: 4,
};

export const STAGE_LABEL: Record<LearnedStage, string> = {
  fresh: 'Fresh',
  growing: 'Growing',
  steady: 'Steady',
  strong: 'Strong',
};

export function isLearnedState(state: AyahState): state is LearnedStage {
  return state === 'fresh' || state === 'growing' || state === 'steady' || state === 'strong';
}

/**
 * Day cutoffs for Growing, Steady, and Strong. When the user lowers their longest wait below
 * STRONG_DAYS, scale and clamp monotonically so t1 < t2 < t3 <= effectiveMax and all 4 stages stay reachable.
 */
export function stageThresholds(longestWait: number): { growing: number; steady: number; strong: number } {
  const max = Number.isFinite(longestWait) ? Math.max(1, longestWait) : STRONG_DAYS;
  if (max >= STRONG_DAYS) return { growing: GROWING_DAYS, steady: STEADY_DAYS, strong: STRONG_DAYS };
  if (max < 3) return { growing: max / 4, steady: max / 2, strong: max };
  const strong = max;
  const steady = Math.min(STEADY_DAYS, Math.max(2, Math.min(strong - 1, Math.round((strong * STEADY_DAYS) / STRONG_DAYS))));
  const growing = Math.min(GROWING_DAYS, Math.max(1, Math.min(steady - 1, Math.round((strong * GROWING_DAYS) / STRONG_DAYS))));
  return { growing, steady, strong };
}

/** Which learned stage a scheduled wait (in days) maps to under the user's longest wait. */
export function stageForWait(wait: number, longestWait: number): LearnedStage {
  const { growing, steady, strong } = stageThresholds(longestWait);
  const grace = (days: number) => (days >= 1 ? days - DST_GRACE_DAYS : days * 0.95);
  if (wait >= grace(strong)) return 'strong';
  if (wait >= grace(steady)) return 'steady';
  if (wait >= grace(growing)) return 'growing';
  return 'fresh';
}

export interface SurahMap {
  surah: number;
  total: number;
  /** One entry for each ayah, the first ayah first. */
  ayahs: AyahState[];
  /** Written at least once, well or not. */
  written: boolean[];
  due: boolean[];
  /** Total learned ayahs (fresh + growing + steady + strong). */
  learned: number;
  fresh: number;
  growing: number;
  steady: number;
  strong: number;
  /** Started and not learned yet. */
  started: number;
  dueCount: number;
  lastPractised: number;
}

export function cardWaitDays(card: LearningCard): number {
  return card.lastReviewAt === null ? 0 : (card.due - card.lastReviewAt) / DAY;
}

/**
 * The state of every ayah of the Quran, each counted once. This is the only place that decides it.
 * Each learned ayah takes the stage of the weakest portion holding it.
 * `begun` holds the ayahs (see ayahKey) with unfinished work.
 */
export function quranMap(
  cards: readonly LearningCard[],
  attempts: readonly Attempt[],
  now: TimeInput,
  longestWait: number,
  begun: ReadonlySet<number> = new Set(),
  /** Ids of portions that wait for a day with more room. They are not called due. */
  waiting: ReadonlySet<string> = new Set(),
): SurahMap[] {
  const facts = ayahFacts(cards, attempts);
  const lastPractised = new Map<number, number>();
  const see = (surah: number, at: number) => {
    if (Number.isFinite(at)) lastPractised.set(surah, Math.max(lastPractised.get(surah) ?? 0, at));
  };
  for (const a of attempts) see(a.range.surah, a.at);

  const weakest = new Map<number, number>();
  for (const c of cards) {
    see(c.range.surah, c.lastReviewAt ?? c.createdAt ?? 0);
    const r = clampRange(c.range);
    if (!r) continue;
    const wait = cardWaitDays(c);
    for (let ayah = r.from; ayah <= r.to; ayah += 1) {
      const k = ayahKey(r.surah, ayah);
      weakest.set(k, Math.min(weakest.get(k) ?? Infinity, wait));
    }
  }
  const due = new Set<number>();
  for (const c of dueNowCards([...cards], toMs(now, 'now'))) {
    if (waiting.has(c.id)) continue;
    const r = clampRange(c.range);
    for (let ayah = r?.from ?? 1; ayah <= (r?.to ?? 0); ayah += 1) due.add(ayahKey(r!.surah, ayah));
  }

  return SURAH_AYAH_COUNTS.map((total, index): SurahMap => {
    const surah = index + 1;
    const keys = Array.from({ length: total }, (_, i) => ayahKey(surah, i + 1));
    const ayahs = keys.map((k): AyahState => {
      const f = facts.get(k);
      if (f?.learned) return stageForWait(weakest.get(k) ?? 0, longestWait);
      return f || begun.has(k) ? 'started' : 'new';
    });
    const count = (...states: AyahState[]) => ayahs.filter((s) => states.includes(s)).length;
    const isDue = keys.map((k) => due.has(k));
    const fresh = count('fresh');
    const growing = count('growing');
    const steady = count('steady');
    const strong = count('strong');
    return {
      surah,
      total,
      ayahs,
      written: keys.map((k) => facts.get(k)?.firstWritten != null),
      due: isDue,
      learned: fresh + growing + steady + strong,
      fresh,
      growing,
      steady,
      strong,
      started: count('started'),
      dueCount: isDue.filter(Boolean).length,
      lastPractised: lastPractised.get(surah) ?? 0,
    };
  });
}

/** Ayah numbers as portions: 1, 2, 3, 7 becomes 1-3 and 7. */
export function ayahRuns(surah: number, holds: (index: number) => boolean, total: number): AyahRange[] {
  const out: AyahRange[] = [];
  for (let i = 0; i < total; i += 1) {
    if (!holds(i)) continue;
    const last = out[out.length - 1];
    if (last && last.to === i) last.to = i + 1;
    else out.push({ surah, from: i + 1, to: i + 1 });
  }
  return out;
}

/** What to practise next in one surah: what is due, then ayahs never written, then what comes back soonest. */
export function nextInSurah(
  s: SurahMap,
  cards: readonly LearningCard[],
  now: TimeInput,
  waiting: ReadonlySet<string> = new Set(),
): { kind: 'due' | 'new' | 'again'; range: AyahRange } {
  const here = cards.filter((c) => c.range.surah === s.surah);
  const soonest = (list: LearningCard[]) => list.reduce((a, b) => (b.due < a.due ? b : a)).range;
  const due = dueNowCards(here, now).filter((c) => !waiting.has(c.id));
  if (due.length > 0) return { kind: 'due', range: { ...soonest(due) } };
  const from = s.written.indexOf(false);
  if (from >= 0) {
    let to = from;
    while (to + 1 < s.total && to + 1 < from + NEW_AT_ONCE && !s.written[to + 1]) to += 1;
    return { kind: 'new', range: { surah: s.surah, from: from + 1, to: to + 1 } };
  }
  if (here.length > 0) return { kind: 'again', range: { ...soonest(here) } };
  return { kind: 'again', range: { surah: s.surah, from: 1, to: Math.min(NEW_AT_ONCE, s.total) } };
}
