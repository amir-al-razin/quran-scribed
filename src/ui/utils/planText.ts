import type { AyahRange, SurahMeta } from '../../types';
import type { PlanDay, StudyPlan } from '../services';
import { formatRange } from './format';

export function surahName(surahs: SurahMeta[], n: number): string {
  return surahs.find((s) => s.n === n)?.nameEn ?? `Surah ${n}`;
}

/** "Al-Ikhlas 112:1-3" */
export function portionName(surahs: SurahMeta[], range: AyahRange): string {
  return `${surahName(surahs, range.surah)} ${formatRange(range)}`;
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
  return `${surahName(surahs, first.surah)} ${first.surah}:${first.from} to ${surahName(surahs, last.surah)} ${last.surah}:${last.to}`;
}

/** What was done today, in one sentence. */
export function doneText(day: PlanDay, surahs: SurahMeta[]): string {
  const learned = joinNames(day.learnedToday.map((r) => portionName(surahs, r)));
  const revised = day.revisedToday > 0 ? countOf(day.revisedToday, 'portion') : '';
  if (learned && revised) return `You learned ${learned} and revised ${revised}.`;
  if (learned) return `You learned ${learned}.`;
  return revised ? `You revised ${revised}.` : '';
}

export function tomorrowText(day: PlanDay, surahs: SurahMeta[]): string {
  const { revision, fresh, revisionOnly } = day.tomorrow;
  const revise = revision > 0 ? `revise ${countOf(revision, 'portion')}` : '';
  if (revisionOnly) return `Tomorrow: ${revise}. New ayahs can wait a day.`;
  const learn = fresh.length > 0 ? `learn ${joinNames(fresh.map((r) => portionName(surahs, r)))}` : '';
  if (!revise && !learn) return 'Nothing is due tomorrow.';
  return `Tomorrow: ${[revise, learn].filter(Boolean).join(', then ')}.`;
}

/** Shown small in practice, so it is clear which part of today this is. */
export function practiceNote(day: PlanDay): string | null {
  if (!day.next) return null;
  if (day.next.kind === 'new') return 'Today · new ayahs';
  return day.revision.length === 1 ? 'Today · last revision' : `Today · revision, ${day.revision.length} left`;
}
