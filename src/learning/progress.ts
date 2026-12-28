import type { AyahRange, Attempt, Mark, Rating, SurahMeta } from '../types';
import { RATINGS } from './constants';
import type {
  LearningCard,
  SurahProgress,
  TimeInput,
  WeakAyahSuggestion,
  WeakWord,
  WordCounts,
} from './types';
import {
  assertValidRange,
  clampRange,
  hasOwn,
  isDueCard,
  toMs,
} from './util';

function scoreMarks(marks: Mark[]): { score: number; wrong: number } {
  let correct = 0;
  let close = 0;
  let wrong = 0;
  for (const mark of marks) {
    if (mark === 'correct') correct++;
    else if (mark === 'close') close++;
    else wrong++;
  }
  const total = marks.length;
  return { score: total === 0 ? 0 : (10 * correct + 6 * close) / (10 * total), wrong };
}

function marksForAyah(
  marksByAyah: Record<number, Mark[]> | Map<number, Mark[]>,
  ayah: number,
): Mark[] | null {
  if (marksByAyah instanceof Map) {
    const marks = marksByAyah.get(ayah);
    return Array.isArray(marks) ? marks : null;
  }
  if (!marksByAyah || typeof marksByAyah !== 'object') return null;
  const key = String(ayah);
  if (!hasOwn(marksByAyah, key)) return null;
  const marks = (marksByAyah as Record<string, Mark[]>)[key];
  return Array.isArray(marks) ? marks : null;
}

/**
 * For a multi-ayah card, suggest giving each ayah that has a wrong mark its
 * own single-ayah card. Returns one suggestion per weak ayah, in ayah order.
 * A single-ayah card returns [] (nothing to split).
 */
export function splitWeakAyahs(
  card: LearningCard,
  marksByAyah: Record<number, Mark[]> | Map<number, Mark[]>,
): WeakAyahSuggestion[] {
  if (!card || typeof card !== 'object') throw new TypeError('card must be an object');
  if (!(marksByAyah instanceof Map) && (!marksByAyah || typeof marksByAyah !== 'object')) {
    throw new TypeError('marksByAyah must be a record or Map keyed by ayah number');
  }
  const range = assertValidRange(card.range, 'card.range');
  if (range.from === range.to) return [];
  const cardId = typeof card.id === 'string' ? card.id : '';

  const suggestions: WeakAyahSuggestion[] = [];
  for (let ayah = range.from; ayah <= range.to; ayah++) {
    const marks = marksForAyah(marksByAyah, ayah);
    if (!marks || marks.length === 0) continue;
    const { score, wrong } = scoreMarks(marks);
    if (wrong === 0) continue;
    const remaining: AyahRange[] = [];
    if (ayah > range.from) remaining.push({ surah: range.surah, from: range.from, to: ayah - 1 });
    if (ayah < range.to) remaining.push({ surah: range.surah, from: ayah + 1, to: range.to });
    suggestions.push({
      cardId,
      ayah,
      range: { surah: range.surah, from: ayah, to: ayah },
      wrong,
      score,
      remaining,
    });
  }
  return suggestions;
}

/**
 * Per-surah progress, each ayah counted once even when ranges overlap.
 * - started: covered by any card or attempt.
 * - solid: latest attempt covering the ayah was rated good or easy.
 * - weak: latest attempt covering the ayah was rated again or hard.
 * - due: covered by a card due on or before the end of now's local day.
 * `solid` and `weak` are disjoint; `due` can overlap either.
 * Because Attempt.marks cover the whole range, per-ayah status uses the
 * attempt's final rating rather than trying to split marks between ayahs.
 */
export function surahProgress(
  cards: LearningCard[],
  attempts: Attempt[],
  surahs: SurahMeta[],
  now: TimeInput = Date.now(),
): SurahProgress[] {
  if (!Array.isArray(cards)) throw new TypeError('cards must be an array');
  if (!Array.isArray(attempts)) throw new TypeError('attempts must be an array');
  if (!Array.isArray(surahs)) throw new TypeError('surahs must be an array');
  const nowMs = toMs(now, 'now');

  const metas = new Map<number, SurahMeta>();
  for (const meta of surahs) {
    if (
      meta &&
      typeof meta === 'object' &&
      Number.isInteger(meta.n) &&
      meta.n >= 1 &&
      meta.n <= 114 &&
      Number.isInteger(meta.ayahs) &&
      meta.ayahs >= 1 &&
      meta.ayahs <= 6236
    ) {
      if (!metas.has(meta.n)) metas.set(meta.n, meta);
    }
  }
  if (metas.size === 0) return [];

  const started = new Map<number, Set<number>>();
  const solid = new Map<number, Set<number>>();
  const weak = new Map<number, Set<number>>();
  const due = new Map<number, Set<number>>();
  for (const surah of metas.keys()) {
    started.set(surah, new Set());
    solid.set(surah, new Set());
    weak.set(surah, new Set());
    due.set(surah, new Set());
  }

  const addRangeTo = (map: Map<number, Set<number>>, range: AyahRange): void => {
    const meta = metas.get(range.surah);
    if (!meta) return;
    const set = map.get(range.surah)!;
    const from = Math.max(1, range.from);
    const to = Math.min(meta.ayahs, range.to);
    for (let ayah = from; ayah <= to; ayah++) set.add(ayah);
  };

  for (const card of cards) {
    if (!card || typeof card !== 'object') continue;
    const range = clampRange(card.range);
    if (!range) continue;
    addRangeTo(started, range);
    if (isDueCard(card, nowMs)) addRangeTo(due, range);
  }

  const latest = new Map<string, { at: number; index: number; rating: Rating }>();
  for (let index = 0; index < attempts.length; index++) {
    const attempt = attempts[index];
    if (!attempt || typeof attempt !== 'object') continue;
    const range = clampRange(attempt.range);
    if (!range) continue;
    if (!Number.isFinite(attempt.at)) continue;
    if (typeof attempt.rating !== 'string' || !RATINGS.includes(attempt.rating)) continue;
    addRangeTo(started, range);
    for (let ayah = range.from; ayah <= range.to; ayah++) {
      const key = `${range.surah}:${ayah}`;
      const prev = latest.get(key);
      if (
        !prev ||
        attempt.at > prev.at ||
        (attempt.at === prev.at && index > prev.index)
      ) {
        latest.set(key, { at: attempt.at, index, rating: attempt.rating });
      }
    }
  }

  for (const [key, entry] of latest) {
    const [surahStr, ayahStr] = key.split(':');
    const surah = Number(surahStr);
    const ayah = Number(ayahStr);
    if (!metas.has(surah)) continue;
    if (entry.rating === 'good' || entry.rating === 'easy') {
      solid.get(surah)!.add(ayah);
    } else {
      weak.get(surah)!.add(ayah);
    }
  }

  return [...metas.keys()]
    .sort((a, b) => a - b)
    .map((surah) => ({
      surah,
      totalAyahs: metas.get(surah)!.ayahs,
      started: started.get(surah)!.size,
      solid: solid.get(surah)!.size,
      weak: weak.get(surah)!.size,
      due: due.get(surah)!.size,
    }));
}

function wordCountReader(wordCounts: WordCounts): (surah: number, ayah: number) => number {
  if (typeof wordCounts === 'function') {
    return (surah, ayah) => {
      const n = wordCounts(surah, ayah);
      return Number.isInteger(n) && n > 0 ? n : 0;
    };
  }
  if (wordCounts instanceof Map) {
    return (surah, ayah) => {
      const n = wordCounts.get(`${surah}:${ayah}`);
      return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 0;
    };
  }
  if (wordCounts && typeof wordCounts === 'object') {
    return (surah, ayah) => {
      const key = `${surah}:${ayah}`;
      if (!hasOwn(wordCounts, key)) return 0;
      const n = (wordCounts as Record<string, number>)[key];
      return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 0;
    };
  }
  throw new TypeError(
    'wordCounts must be a record/Map keyed by "surah:ayah" or a (surah, ayah) => number function',
  );
}

/**
 * Words marked wrong across attempts, mapped from the flat marks array using
 * word counts per ayah (marks are stored in order over the whole range).
 * If any ayah in an attempt's range has no positive word count, the attempt is
 * skipped because mark positions cannot be attributed safely. Extra marks
 * beyond the known word counts are ignored.
 */
export function weakWords(attempts: Attempt[], wordCounts: WordCounts): WeakWord[] {
  if (!Array.isArray(attempts)) throw new TypeError('attempts must be an array');
  const countFor = wordCountReader(wordCounts);
  const agg = new Map<string, WeakWord>();

  for (const attempt of attempts) {
    if (!attempt || typeof attempt !== 'object') continue;
    const range = clampRange(attempt.range);
    if (!range) continue;
    const counts: number[] = [];
    let totalWords = 0;
    let usable = true;
    for (let ayah = range.from; ayah <= range.to; ayah++) {
      const count = countFor(range.surah, ayah);
      if (count <= 0) {
        usable = false;
        break;
      }
      counts.push(count);
      totalWords += count;
    }
    if (!usable || totalWords <= 0) continue;
    const marks = Array.isArray(attempt.marks) ? attempt.marks : [];
    let offset = 0;
    let ayah = range.from;
    let exhausted = false;
    for (const count of counts) {
      for (let wordIndex = 0; wordIndex < count; wordIndex++) {
        if (offset >= marks.length) {
          exhausted = true;
          break;
        }
        const mark = marks[offset++];
        const key = `${range.surah}:${ayah}:${wordIndex}`;
        let entry = agg.get(key);
        if (!entry) {
          entry = {
            surah: range.surah,
            ayah,
            wordIndex,
            wrong: 0,
            close: 0,
            attempts: 0,
          };
          agg.set(key, entry);
        }
        entry.attempts += 1;
        if (mark === 'wrong') entry.wrong += 1;
        else if (mark === 'close') entry.close += 1;
      }
      if (exhausted) break;
      ayah++;
    }
  }
  return finish(agg);
}

function finish(agg: Map<string, WeakWord>): WeakWord[] {
  return [...agg.values()]
    .filter((entry) => entry.wrong > 0)
    .sort(
      (a, b) =>
        b.wrong - a.wrong ||
        b.close - a.close ||
        a.surah - b.surah ||
        a.ayah - b.ayah ||
        a.wordIndex - b.wordIndex,
    );
}
