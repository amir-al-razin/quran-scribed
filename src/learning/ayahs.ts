import type { AnswerMethod, Attempt, AyahRange } from '../types';
import type { LearningCard } from './types';
import { clampRange } from './util';

/**
 * What is known about single ayahs. Only writing an ayah from memory counts: with letters, by hand
 * or on paper. Reading, hiding words and putting words in order are steps towards it.
 */
export interface AyahFacts {
  /** Times it was written and checked. */
  written: number;
  /** When it was first written. Null when it never was. */
  firstWritten: number | null;
  /** Written well enough at least once. "Again" is not. What was learned once is never taken back. */
  learned: boolean;
}

/** One number for an ayah of the Quran. */
export function ayahKey(surah: number, ayah: number): number {
  return surah * 1000 + ayah;
}

/** Whether this practice holds a writing of this ayah of its range. */
export function wroteAyah(attempt: Pick<Attempt, 'range' | 'input' | 'how'>, ayah: number): boolean {
  const { from, to } = attempt.range;
  if (ayah < from || ayah > to) return false;
  const method: AnswerMethod | Attempt['input'] = attempt.how?.[ayah - from] ?? attempt.input;
  return method !== 'words';
}

function eachAyah(range: AyahRange, visit: (key: number, ayah: number) => void): void {
  const r = clampRange(range);
  if (!r) return;
  for (let ayah = r.from; ayah <= r.to; ayah += 1) visit(ayahKey(r.surah, ayah), ayah);
}

/** Every ayah that was practised in any way. One with no entry was never touched. */
export function ayahFacts(
  cards: ReadonlyArray<Pick<LearningCard, 'range' | 'createdAt'>>,
  attempts: readonly Attempt[],
): Map<number, AyahFacts> {
  const facts = new Map<number, AyahFacts>();
  for (const a of attempts) {
    eachAyah(a.range, (key, ayah) => {
      const f = facts.get(key) ?? { written: 0, firstWritten: null, learned: false };
      facts.set(key, f);
      if (!wroteAyah(a, ayah)) return;
      f.written += 1;
      f.firstWritten = Math.min(f.firstWritten ?? Infinity, a.at);
      if (a.rating !== 'again') f.learned = true;
    });
  }
  // A portion with no practice on record is too old to tell how it was answered. It stays learned.
  const recorded = new Set(facts.keys());
  for (const c of cards) {
    eachAyah(c.range, (key) => {
      if (recorded.has(key)) return;
      const first = Math.min(facts.get(key)?.firstWritten ?? Infinity, c.createdAt);
      facts.set(key, { written: 0, firstWritten: first, learned: true });
    });
  }
  return facts;
}

/**
 * Earlier versions also scheduled ayahs whose words were only put in order. Take these out of their
 * portions: a portion keeps its date and memory for the ayahs that were written, and one with none
 * of them goes. The practice itself is never touched. Doing it twice changes nothing.
 */
export function withoutUnwritten(
  cards: readonly LearningCard[],
  attempts: readonly Attempt[],
): { put: LearningCard[]; remove: string[] } {
  const facts = ayahFacts(cards, attempts);
  const put: LearningCard[] = [];
  const remove: string[] = [];
  for (const card of cards) {
    const runs: AyahRange[] = [];
    let size = 0;
    eachAyah(card.range, (key, ayah) => {
      size += 1;
      if (facts.get(key)?.firstWritten == null) return;
      const last = runs[runs.length - 1];
      if (last && last.to === ayah - 1) last.to = ayah;
      else runs.push({ surah: card.range.surah, from: ayah, to: ayah });
    });
    if (size === 0) continue;
    const kept = runs.reduce((n, r) => n + r.to - r.from + 1, 0);
    if (kept === size) continue;
    if (runs.length === 0) remove.push(card.id);
    runs.forEach((range, i) => put.push({ ...card, range, id: i === 0 ? card.id : `${card.id.slice(0, 190)}:${range.from}` }));
  }
  return { put, remove };
}
