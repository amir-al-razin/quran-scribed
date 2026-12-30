import type { Attempt, AyahRange } from '../types';
import { ayahFacts, ayahKey } from './ayahs';
import { SURAH_AYAH_COUNTS } from './constants';
import { dueNowCards } from './srs';
import type { LearningCard, TimeInput } from './types';
import { clampRange, toMs } from './util';

/** An ayah is strong once it stays away this long: the next revision is two weeks or more after the last. */
export const STRONG_DAYS = 14;
const DAY = 86_400_000;
/** New ayahs offered in one go, as when choosing a portion. */
const NEW_AT_ONCE = 3;

/**
 * new: not started. started: a step was done, or it was written with too many mistakes.
 * learned: written from memory well enough. strong: learned, and it rests for weeks.
 */
export type AyahState = 'new' | 'started' | 'learned' | 'strong';

export interface SurahMap {
  surah: number;
  total: number;
  /** One entry for each ayah, the first ayah first. */
  ayahs: AyahState[];
  /** Written at least once, well or not. */
  written: boolean[];
  due: boolean[];
  /** Strong ayahs are learned as well. */
  learned: number;
  strong: number;
  /** Started and not learned yet. */
  started: number;
  dueCount: number;
  lastPractised: number;
}

function waitDays(card: LearningCard): number {
  return card.lastReviewAt === null ? 0 : (card.due - card.lastReviewAt) / DAY;
}

/**
 * The state of every ayah of the Quran, each counted once. This is the only place that decides it.
 * Strong: every portion that holds it waits STRONG_DAYS or more, or as long as the user allows.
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
  // A little less than whole days, because clocks change by an hour twice a year.
  const enough = Math.min(STRONG_DAYS, longestWait) - 0.1;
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
    const wait = waitDays(c);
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
      if (f?.learned) return (weakest.get(k) ?? 0) >= enough ? 'strong' : 'learned';
      return f || begun.has(k) ? 'started' : 'new';
    });
    const count = (...states: AyahState[]) => ayahs.filter((s) => states.includes(s)).length;
    const isDue = keys.map((k) => due.has(k));
    return {
      surah,
      total,
      ayahs,
      written: keys.map((k) => facts.get(k)?.firstWritten != null),
      due: isDue,
      learned: count('learned', 'strong'),
      strong: count('strong'),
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
