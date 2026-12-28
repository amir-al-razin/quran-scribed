import type { AyahRange, SurahMeta } from '../../types';
import type { PlanDay, StudyPlan } from '../services';

export function surahName(surahs: SurahMeta[], n: number): string {
  return surahs.find((s) => s.n === n)?.nameEn ?? `Surah ${n}`;
}

/** "ayah 1" or "ayahs 1-3" */
export function ayahsText(range: Pick<AyahRange, 'from' | 'to'>): string {
  return range.from === range.to ? `ayah ${range.from}` : `ayahs ${range.from}-${range.to}`;
}

/** "Al-Ikhlas, ayahs 1-3". Every place that names a portion says it this way. */
export function portionName(surahs: SurahMeta[], range: AyahRange): string {
  return `${surahName(surahs, range.surah)}, ${ayahsText(range)}`;
}

/** Several portions in one sentence. Their names hold commas, so they are kept apart by more than that. */
export function portionNames(surahs: SurahMeta[], ranges: AyahRange[]): string {
  const names = ranges.map((r) => portionName(surahs, r));
  if (names.length < 3) return names.join(', and ');
  return `${names.slice(0, -1).join('; ')}; and ${names[names.length - 1]}`;
}

export function joinNames(names: string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function countOf(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function planName(plan: StudyPlan, surahs: SurahMeta[]): string {
  if (plan.kind === 'juz-amma') return "Juz 'Amma";
  const first = plan.ranges[0]!;
  const last = plan.ranges[plan.ranges.length - 1]!;
  if (plan.kind === 'surah' || plan.ranges.length === 1) {
    const whole = first.from === 1 && first.to === surahs.find((s) => s.n === first.surah)?.ayahs;
    return whole ? surahName(surahs, first.surah) : portionName(surahs, first);
  }
  return `${surahName(surahs, first.surah)}, ayah ${first.from} to ${surahName(surahs, last.surah)}, ayah ${last.to}`;
}

/** What was done today, in one sentence. */
export function doneText(day: PlanDay, surahs: SurahMeta[]): string {
  const learned = portionNames(surahs, day.learnedToday);
  const revised = day.revisedToday > 0 ? countOf(day.revisedToday, 'portion') : '';
  if (learned && revised) return `You learned ${learned}. You also revised ${revised}.`;
  if (learned) return `You learned ${learned}.`;
  return revised ? `You revised ${revised}.` : '';
}

export function tomorrowText(day: PlanDay, surahs: SurahMeta[]): string {
  const { revision, fresh, revisionOnly } = day.tomorrow;
  const revise = revision > 0 ? `revise ${countOf(revision, 'portion')}` : '';
  if (revisionOnly) return `Tomorrow: ${revise}. New ayahs can wait a day.`;
  const learn = fresh.length > 0 ? `learn ${portionNames(surahs, fresh)}` : '';
  if (!revise && !learn) return 'Nothing is due tomorrow.';
  return `Tomorrow: ${[revise, learn].filter(Boolean).join(', then ')}.`;
}

/** Shown small in practice, so it is clear which part of today this is. */
export function practiceNote(day: PlanDay): string | null {
  if (!day.next) return null;
  if (day.next.kind === 'new') return 'Today · new ayahs';
  return day.revision.length === 1 ? 'Today · last revision' : `Today · revision, ${day.revision.length} left`;
}

/** The first portion by name, and how many more there are. */
function firstAndMore(surahs: SurahMeta[], ranges: AyahRange[]): string {
  const more = ranges.length - 1;
  return `${portionName(surahs, ranges[0]!)}${more > 0 ? ` and ${more} more` : ''}`;
}

/** The reminder shown while the app is open. Null when there is nothing to do. */
export function reminderText(surahs: SurahMeta[], revision: AyahRange[], fresh: AyahRange[]): string | null {
  const parts = [
    revision.length > 0 ? `Revise ${firstAndMore(surahs, revision)}.` : '',
    fresh.length > 0 ? `Learn ${firstAndMore(surahs, fresh)}.` : '',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : null;
}
