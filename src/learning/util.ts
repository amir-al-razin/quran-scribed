import type { AyahRange } from '../types';
import { SURAH_AYAH_COUNTS } from './constants';
import type { LearningCard, TimeInput } from './types';

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function toMs(value: TimeInput, name = 'time'): number {
  const ms = value instanceof Date ? value.getTime() : value;
  if (typeof ms !== 'number' || !Number.isFinite(ms)) {
    throw new TypeError(`${name} must be a valid Date or finite epoch milliseconds`);
  }
  return ms;
}

/** Local calendar day key, YYYY-MM-DD. */
export function localDayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function localDayEndMs(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
}

export function localDayStartMs(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
}

/**
 * Move by local calendar days, using local noon so DST transitions (which
 * normally happen around 02:00-03:00) cannot push us onto another date.
 */
export function addLocalDays(ms: number, deltaDays: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + deltaDays, 12, 0, 0, 0).getTime();
}

export function isValidSurah(surah: unknown): surah is number {
  return typeof surah === 'number' && Number.isInteger(surah) && surah >= 1 && surah <= 114;
}

export function isValidAyah(surah: number, ayah: unknown): ayah is number {
  if (!isValidSurah(surah)) return false;
  return (
    typeof ayah === 'number' &&
    Number.isInteger(ayah) &&
    ayah >= 1 &&
    ayah <= SURAH_AYAH_COUNTS[surah - 1]
  );
}

export function isValidRange(range: unknown): range is AyahRange {
  if (!range || typeof range !== 'object') return false;
  const r = range as Record<string, unknown>;
  if (!isValidSurah(r.surah)) return false;
  if (!isValidAyah(r.surah, r.from) || !isValidAyah(r.surah, r.to)) return false;
  return (r.from as number) <= (r.to as number);
}

export function assertValidRange(range: unknown, label = 'range'): AyahRange {
  if (!range || typeof range !== 'object') {
    throw new TypeError(`${label} must be an object with surah, from and to`);
  }
  const r = range as Record<string, unknown>;
  if (!isValidSurah(r.surah)) {
    throw new RangeError(`${label}.surah must be an integer from 1 to 114`);
  }
  const surah = r.surah;
  const max = SURAH_AYAH_COUNTS[surah - 1];
  if (!isValidAyah(surah, r.from)) {
    throw new RangeError(`${label}.from must be an integer from 1 to ${max} for surah ${surah}`);
  }
  if (!isValidAyah(surah, r.to)) {
    throw new RangeError(`${label}.to must be an integer from 1 to ${max} for surah ${surah}`);
  }
  if ((r.from as number) > (r.to as number)) {
    throw new RangeError(`${label}.from (${r.from}) must not be greater than ${label}.to (${r.to})`);
  }
  return { surah, from: r.from as number, to: r.to as number };
}

export function cloneRange(range: AyahRange): AyahRange {
  return { surah: range.surah, from: range.from, to: range.to };
}

export function compareRanges(a: AyahRange, b: AyahRange): number {
  return a.surah - b.surah || a.from - b.from || a.to - b.to;
}

export function compareMushafCards(a: LearningCard, b: LearningCard): number {
  return compareRanges(a.range, b.range) || a.due - b.due || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function rangeLength(range: AyahRange): number {
  if (!isValidRange(range)) return 0;
  return range.to - range.from + 1;
}

/** Intersect a range with the valid ayah bounds of its surah. */
export function clampRange(range: AyahRange): AyahRange | null {
  if (!range || typeof range !== 'object') return null;
  const { surah } = range;
  if (!isValidSurah(surah)) return null;
  const max = SURAH_AYAH_COUNTS[surah - 1];
  const from = Math.max(1, Math.trunc(Number(range.from)));
  const to = Math.min(max, Math.trunc(Number(range.to)));
  if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) return null;
  return { surah, from, to };
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/** Whether a card's due timestamp falls on or before the end of now's local day. */
export function isDueByLocalDay(due: number, nowMs: number): boolean {
  return Number.isFinite(due) && due <= localDayEndMs(nowMs);
}

export function isDueCard(card: LearningCard, nowMs: number): boolean {
  return isDueByLocalDay(card.due, nowMs);
}
