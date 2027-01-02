import type { AyahRange, SurahMeta } from '../../types';
import { STAGE_LABEL, STAGE_RANK, type LearnedStage, type PlanDay, type StudyPlan } from '../services';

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

/** 1, 2, 3, 7 becomes "ayahs 1-3 and 7". */
export function ayahList(ayahs: readonly number[]): string {
  const runs: Array<{ from: number; to: number }> = [];
  for (const n of ayahs) {
    const last = runs[runs.length - 1];
    if (last && last.to === n - 1) last.to = n;
    else runs.push({ from: n, to: n });
  }
  const names = runs.map((r) => (r.from === r.to ? `${r.from}` : `${r.from}-${r.to}`));
  return `${ayahs.length === 1 ? 'ayah' : 'ayahs'} ${joinNames(names)}`;
}

export const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "Ayah 3 is left to write" */
export function leftText(ayahs: readonly number[]): string {
  return `${upperFirst(ayahList(ayahs))} ${ayahs.length === 1 ? 'is' : 'are'} left to write`;
}

/** What a finished practice achieved: "Ayahs 1-2 learned, ayah 3 needs another try". */
export function achievedText(ayahs: ReadonlyArray<{ ayah: number; went: 'new' | 'kept' | 'again' }>): string {
  const of = (went: string) => ayahs.filter((a) => a.went === went).map((a) => a.ayah);
  const [learned, kept, again] = [of('new'), of('kept'), of('again')];
  return upperFirst(
    [
      learned.length > 0 ? `${ayahList(learned)} learned` : '',
      kept.length > 0 ? `${ayahList(kept)} revised` : '',
      again.length > 0 ? `${ayahList(again)} ${again.length === 1 ? 'needs' : 'need'} another try` : '',
    ]
      .filter(Boolean)
      .join(', ')
  );
}

export interface RevisionAyahChange {
  ayah: number;
  went: 'new' | 'kept' | 'again';
  prevStage: LearnedStage | null;
  nextStage: LearnedStage | null;
  prevDays: number | null;
  nextDays: number | null;
}

/**
 * Calm single-line closing text after writing.
 * Brand-new learning keeps the plain wording with no stage names.
 * Revision calmly notes a stage step-up or noticeable wait growth.
 */
export function closingLineText(
  ayahs: readonly RevisionAyahChange[],
  whenWords: string,
  within?: AyahRange | null,
): string {
  const suffix = within ? `, with ${ayahsText(within)}` : '';
  const fallback = `${achievedText(ayahs)}. Comes back ${whenWords}${suffix}`;

  // Only announce stages / wait growth for pure revision with no new ayahs and no missed ayah.
  if (ayahs.length === 0 || ayahs.some((a) => a.went !== 'kept' || a.prevStage === null || a.nextStage === null)) {
    return fallback;
  }

  const movedUp = ayahs.filter((a) => STAGE_RANK[a.nextStage!] > STAGE_RANK[a.prevStage!]);
  if (movedUp.length > 0) {
    const stages = new Set(movedUp.map((a) => a.nextStage!));
    if (ayahs.length === 1) {
      return `Now ${STAGE_LABEL[movedUp[0]!.nextStage!]} · comes back ${whenWords}${suffix}`;
    }
    if (stages.size === 1) {
      const stageName = STAGE_LABEL[[...stages][0]!];
      const who = upperFirst(ayahList(movedUp.map((a) => a.ayah)));
      const verb = movedUp.length === 1 ? 'comes' : 'come';
      return `${who} now ${stageName} · ${verb} back ${whenWords}${suffix}`;
    }
    const who = upperFirst(ayahList(movedUp.map((a) => a.ayah)));
    return `${who} moved up · come back ${whenWords}${suffix}`;
  }

  // Same stage: quietly note noticeable rest growth (only when previous wait was at least a full day).
  const prevValues = ayahs.map((a) => a.prevDays).filter((d): d is number => d !== null && Number.isFinite(d));
  const nextValues = ayahs.map((a) => a.nextDays).filter((d): d is number => d !== null && Number.isFinite(d));
  if (prevValues.length === ayahs.length && nextValues.length === ayahs.length) {
    const prevMin = Math.min(...prevValues);
    const prevRound = Math.round(prevMin);
    const nextRound = Math.round(Math.min(...nextValues));
    if (prevMin >= 1 && nextRound >= 2 && nextRound > prevRound) {
      return `Comes back in ${countOf(nextRound, 'day')} (was ${prevRound})${suffix}`;
    }
  }

  return fallback;
}

/** What was done today, in one or two sentences. */
export function doneText(day: PlanDay, surahs: SurahMeta[]): string {
  const learned = portionNames(surahs, day.learnedToday);
  if (day.tryAgain.length > 0) {
    const again = `You wrote ${portionNames(surahs, day.tryAgain)}, and it comes back soon to try again.`;
    return `${doneText({ ...day, tryAgain: [] }, surahs)} ${again}`.trim();
  }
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

/** How much revision is left today, shown small in practice. Null when this is the last or a new portion. */
export function practiceNote(day: PlanDay): string | null {
  return day.next?.kind === 'revision' && day.portions.length > 1 ? `Revision · ${day.portions.length} left` : null;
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
