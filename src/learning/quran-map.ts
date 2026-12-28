import type { Attempt, AyahRange } from '../types';
import { SURAH_AYAH_COUNTS } from './constants';
import { dueNowCards } from './srs';
import type { LearningCard, TimeInput } from './types';
import { clampRange, toMs } from './util';

/** An ayah is strong once it stays away this long: the next revision is two weeks or more after the last. */
export const STRONG_DAYS = 14;
const DAY = 86_400_000;
/** New ayahs offered in one go, as when choosing a portion. */
const NEW_AT_ONCE = 3;

export type AyahState = 'new' | 'learned' | 'strong';

export interface SurahMap {
  surah: number;
  total: number;
  /** One entry for each ayah, the first ayah first. */
  ayahs: AyahState[];
  due: boolean[];
  /** Strong ayahs are learned as well. */
  learned: number;
  strong: number;
  dueCount: number;
  lastPractised: number;
}

function waitDays(card: LearningCard): number {
  return card.lastReviewAt === null ? 0 : (card.due - card.lastReviewAt) / DAY;
}

/**
 * The state of every ayah of the Quran, each counted once. Learned: a practice with it was finished.
 * Strong: every portion that holds it waits STRONG_DAYS or more, or as long as the user allows.
 */
export function quranMap(
  cards: readonly LearningCard[],
  attempts: readonly Attempt[],
  now: TimeInput,
  longestWait: number,
): SurahMap[] {
  // A little less than whole days, because clocks change by an hour twice a year.
  const enough = Math.min(STRONG_DAYS, longestWait) - 0.1;
  const map = SURAH_AYAH_COUNTS.map((total, i): SurahMap => ({
    surah: i + 1,
    total,
    ayahs: new Array<AyahState>(total).fill('new'),
    due: new Array<boolean>(total).fill(false),
    learned: 0,
    strong: 0,
    dueCount: 0,
    lastPractised: 0,
  }));
  const each = (range: AyahRange, visit: (s: SurahMap, i: number) => void): SurahMap | null => {
    const r = clampRange(range);
    if (!r) return null;
    const s = map[r.surah - 1]!;
    for (let i = r.from - 1; i < r.to; i += 1) visit(s, i);
    return s;
  };

  for (const a of attempts) {
    const s = each(a.range, (x, i) => {
      x.ayahs[i] = 'learned';
    });
    if (s && Number.isFinite(a.at)) s.lastPractised = Math.max(s.lastPractised, a.at);
  }
  const weakest = new Map<string, number>();
  for (const c of cards) {
    const wait = waitDays(c);
    const s = each(c.range, (x, i) => {
      x.ayahs[i] = 'learned';
      const k = `${x.surah}:${i}`;
      weakest.set(k, Math.min(weakest.get(k) ?? Infinity, wait));
    });
    if (s) s.lastPractised = Math.max(s.lastPractised, c.lastReviewAt ?? c.createdAt ?? 0);
  }
  for (const [k, wait] of weakest) {
    if (wait < enough) continue;
    const [surah, i] = k.split(':').map(Number);
    map[surah! - 1]!.ayahs[i!] = 'strong';
  }
  for (const c of dueNowCards([...cards], toMs(now, 'now'))) {
    each(c.range, (x, i) => {
      x.due[i] = true;
    });
  }
  for (const s of map) {
    for (let i = 0; i < s.total; i += 1) {
      if (s.ayahs[i] !== 'new') s.learned += 1;
      if (s.ayahs[i] === 'strong') s.strong += 1;
      if (s.due[i]) s.dueCount += 1;
    }
  }
  return map;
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

/** What to practise next in one surah: what is due, then new ayahs, then what comes back soonest. */
export function nextInSurah(
  s: SurahMap,
  cards: readonly LearningCard[],
  now: TimeInput,
): { kind: 'due' | 'new' | 'again'; range: AyahRange } {
  const here = cards.filter((c) => c.range.surah === s.surah);
  const soonest = (list: LearningCard[]) => list.reduce((a, b) => (b.due < a.due ? b : a)).range;
  const due = dueNowCards(here, now);
  if (due.length > 0) return { kind: 'due', range: { ...soonest(due) } };
  const from = s.ayahs.indexOf('new');
  if (from >= 0) {
    let to = from;
    while (to + 1 < s.total && to + 1 < from + NEW_AT_ONCE && s.ayahs[to + 1] === 'new') to += 1;
    return { kind: 'new', range: { surah: s.surah, from: from + 1, to: to + 1 } };
  }
  if (here.length > 0) return { kind: 'again', range: { ...soonest(here) } };
  return { kind: 'again', range: { surah: s.surah, from: 1, to: Math.min(NEW_AT_ONCE, s.total) } };
}
