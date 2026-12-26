import type { AyahRange, Attempt, Mark, Rating, SurahMeta } from '../types';

export type TimeInput = number | Date;

export interface SchedulerOptions {
  /** Longest gap between reviews, in days. Default 30. */
  maxGapDays?: number;
}

export interface NewCardOptions extends SchedulerOptions {
  id?: string;
}

export interface LearningCard {
  id: string;
  range: AyahRange;
  createdAt: number;
  /** Epoch ms. A card is due when this is on or before the end of the user's local day. */
  due: number;
  state: number;
  stability: number;
  stabilityFast: number;
  difficulty: number;
  reps: number;
  lapses: number;
  scheduledDays: number;
  learningStep: number;
  lastReviewAt: number | null;
  scheduleStatus: string;
}

export interface RatingSuggestion {
  rating: Rating;
  score: number;
  reason: string;
}

export interface WeakAyahSuggestion {
  cardId: string;
  ayah: number;
  range: AyahRange;
  wrong: number;
  score: number;
  remaining: AyahRange[];
}

export interface SurahProgress {
  surah: number;
  totalAyahs: number;
  started: number;
  solid: number;
  weak: number;
  due: number;
}

export interface DayStat {
  /** Local calendar day, YYYY-MM-DD. */
  date: string;
  ayahsWritten: number;
  wordsCorrect: number;
  sessions: number;
}

export interface StreakInfo {
  days: number;
  practisedToday: boolean;
  label: string;
  message: string;
}

export interface WeakWord {
  surah: number;
  ayah: number;
  /** 0-based index into the ayah's WordUnit[]. */
  wordIndex: number;
  wrong: number;
  close: number;
  attempts: number;
}

export type WordCounts =
  | Record<string, number>
  | Map<string, number>
  | ((surah: number, ayah: number) => number);

export interface IcsOptions {
  hour: number;
  minute: number;
  title: string;
}

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export interface BackupData {
  cards: LearningCard[];
  attempts: Attempt[];
  settings?: JsonObject;
  extras?: JsonObject;
}

export interface BackupFile {
  app: 'quran-scribe' | 'quran-scribed';
  schemaVersion: 1;
  exportedAt: number;
  cards: LearningCard[];
  attempts: Attempt[];
  settings: JsonObject;
  extras?: JsonObject;
}

export interface SimilarAyah {
  surah: number;
  ayah: number;
  ctx?: number;
}

export interface SimilarAyahsOptions {
  /** App base URL, e.g. "/" or "/quran-scribed/". Defaults to import.meta.env.BASE_URL. */
  baseUrl?: string;
  /** Injectable fetch for tests / non-browser hosts. */
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

export interface DiffToken {
  word: string;
  changed: boolean;
}

export interface WordDiff {
  a: DiffToken[];
  b: DiffToken[];
  identical: boolean;
}

export type { AyahRange, Attempt, Mark, Rating, SurahMeta };
