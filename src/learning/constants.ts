import type { Mark, Rating } from '../types';

/** Factual surah ayah counts (sum = 6236). Not Quran text. */
export const SURAH_AYAH_COUNTS: readonly number[] = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98, 135,
  112, 78, 118, 64, 77, 227, 93, 88, 69, 60, 34, 30, 73, 54, 45, 83, 182, 88, 75, 85, 54, 53, 89,
  59, 37, 35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96, 29, 22, 24, 13, 14, 11, 11, 18, 12, 12, 30,
  52, 52, 44, 28, 28, 20, 56, 40, 31, 50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15,
  21, 11, 8, 8, 19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6,
];

export const TOTAL_AYAHS = 6236;
export const DEFAULT_MAX_GAP_DAYS = 30;
export const TARGET_RETENTION = 0.95;
export const BACKUP_SCHEMA_VERSION = 1;
export const APP_ID = 'quran-scribe';
/** Accepted in parseBackup so backups exported before the rename still import. */
export const LEGACY_APP_IDS: readonly string[] = ['quran-scribed'];

export const RATINGS: readonly Rating[] = ['again', 'hard', 'good', 'easy'];
export const MARKS: readonly Mark[] = ['correct', 'close', 'wrong'];

export const MAX_BACKUP_BYTES = 16 * 1024 * 1024;
export const MAX_CARDS = 10000;
export const MAX_ATTEMPTS = 100000;
export const MAX_MARKS = 10000;
export const MAX_JSON_DEPTH = 32;
export const MAX_JSON_NODES = 200000;
