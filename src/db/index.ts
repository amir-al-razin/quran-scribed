import Dexie, { type Table } from 'dexie';
import type { Attempt, AyahRange, ComposeLevel, Ink, TypedWord, WordResult } from '../types';
import { newCard, parsePlan, type LearningCard, type StudyPlan } from '../ui/services';
import type { PlaySpeed, RepeatCount } from '../audio/player';
import { DEFAULT_RECITER, normalizeReciter, type ReciterId } from '../audio/reciters';

export type CueLanguage = 'en' | 'bn';
export type ThemeMode = 'system' | 'light' | 'dark';
export type PaletteId = 'ink' | 'lapis' | 'plum';
export type InputMode = 'finger-too' | 'stylus-only';
export type PracticeInputMode = 'letters' | 'canvas' | 'paper';
export type FeedbackStyle = 'memory' | 'guided';
export type HandwritingAutoCheck = 'ask' | 'off' | 'on';

export interface AppSettings {
  id: 'app';
  cueLang: CueLanguage;
  theme: ThemeMode;
  palette: PaletteId;
  inputMode: InputMode;
  practiceMode: PracticeInputMode;
  composeLevel: ComposeLevel;
  feedbackStyle: FeedbackStyle;
  handwritingAutoCheck: HandwritingAutoCheck;
  haptics: boolean;
  hasCompletedOnboarding: boolean;
  hasCompletedOnboardingV2: boolean;
  hasSeenHandwritingTip: boolean;
  hasSeenPaperTip: boolean;
  hasSeenAutoSignsTip: boolean;
  hasSeenFullAutoMarksTip: boolean;
  lineHeight: number;
  maxIntervalDays: number;
  reminderTime: string;
  notificationsEnabled: boolean;
  includeInkInBackup: boolean;
  /** Show an ayah never practised before, to read it, before it has to be written. */
  readFirst: boolean;
  hasSeenPersistencePrompt: boolean;
  reciter: ReciterId;
  /** 0 means until stopped. */
  audioRepeat: RepeatCount;
  audioSpeed: PlaySpeed;
}

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'app',
  cueLang: 'en',
  theme: 'system',
  palette: 'ink',
  inputMode: 'finger-too',
  practiceMode: 'letters',
  composeLevel: 'letters',
  feedbackStyle: 'memory',
  handwritingAutoCheck: 'ask',
  haptics: true,
  hasCompletedOnboarding: false,
  hasCompletedOnboardingV2: false,
  hasSeenHandwritingTip: false,
  hasSeenPaperTip: false,
  hasSeenAutoSignsTip: false,
  hasSeenFullAutoMarksTip: false,
  lineHeight: 84,
  maxIntervalDays: 30,
  reminderTime: '07:00',
  notificationsEnabled: false,
  includeInkInBackup: false,
  readFirst: true,
  hasSeenPersistencePrompt: false,
  reciter: DEFAULT_RECITER,
  audioRepeat: 1,
  audioSpeed: 1,
};

export interface WordStat {
  id: string; // `${surah}:${ayah}:${wordIndex}`
  surah: number;
  ayah: number;
  wordIndex: number;
  correctCount: number;
  closeCount: number;
  wrongCount: number;
  lastSeen: number;
}

/** 'rate' is only found in drafts of older versions. It opens as 'check'. */
export type PracticeStage = 'read' | 'cue' | 'write' | 'check' | 'rate';

export interface DraftExtraWord {
  typedIndex: number;
  text: string;
  afterWord: number;
}

export interface DraftAyahItem {
  ayah: number;
  hintsUsed: number;
  hintedWords?: number[];
  inputType: 'letters' | 'canvas' | 'paper';
  ink: Ink | null;
  paperImageDataUrl?: string | null;
  typedWords?: TypedWord[];
  activeWord?: number;
  activePart?: number;
  guidedWrongWords?: number[];
  results: WordResult[];
  extraWords?: DraftExtraWord[];
  /** Marks from the first Check. The answer is shown after it, so later tries never raise the score. */
  firstResults?: WordResult[];
  firstExtraCount?: number;
  /** Times the ayah was opened to read again after writing had started. */
  looks?: number;
  /** Reading step: how many times words were hidden, and in which part of a very long ayah. */
  hideStep?: number;
  hidePart?: number;
  /** The words are being put in order instead of written with letters. */
  ordering?: boolean;
  /** Word tiles in place, in the order they were tapped. */
  tiles?: number[];
  /** Words for which another one was tapped first, once per wrong tap. */
  tileMisses?: number[];
  /** The mixed words were seen when the ayah should have come from memory. */
  sawWords?: boolean;
  /** Finished by putting the words in order only. */
  onlyOrdered?: boolean;
}

export interface PracticeDraft {
  id: 'active';
  updatedAt: number;
  mode: 'practice' | 'joining';
  range: AyahRange;
  currentIndex: number;
  stage: PracticeStage;
  items: DraftAyahItem[];
}

export interface InkSnapshot {
  id: string;
  attemptId: string;
  surah: number;
  ayah: number;
  at: number;
  ink: Ink;
}

function isLegacyStubCard(card: unknown): boolean {
  if (!card || typeof card !== 'object') return false;
  const c = card as Record<string, unknown>;
  return (
    typeof c.state !== 'number' ||
    typeof c.stabilityFast !== 'number' ||
    typeof c.learningStep !== 'number' ||
    typeof c.scheduleStatus !== 'string'
  );
}

function migrateLegacyCard(raw: Record<string, unknown>): LearningCard | null {
  const range = raw.range as AyahRange | undefined;
  if (
    !range ||
    !Number.isInteger(range.surah) ||
    range.surah < 1 ||
    range.surah > 114 ||
    !Number.isInteger(range.from) ||
    !Number.isInteger(range.to) ||
    range.from < 1 ||
    range.to < range.from
  ) {
    return null;
  }
  const createdAt =
    typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
      ? raw.createdAt
      : Date.now();
  const id = typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : undefined;
  const migrated = newCard(range, createdAt, { id });
  if (typeof raw.due === 'number' && Number.isFinite(raw.due)) {
    migrated.due = raw.due;
  }
  if (typeof raw.reps === 'number' && Number.isInteger(raw.reps) && raw.reps >= 0) {
    migrated.reps = raw.reps;
  }
  if (typeof raw.lapses === 'number' && Number.isInteger(raw.lapses) && raw.lapses >= 0) {
    migrated.lapses = raw.lapses;
  }
  if (typeof raw.lastReview === 'number' && Number.isFinite(raw.lastReview)) {
    migrated.lastReviewAt = raw.lastReview;
  }
  return migrated;
}

class QuranScribedDB extends Dexie {
  settings!: Table<AppSettings, 'app'>;
  cards!: Table<LearningCard, string>;
  attempts!: Table<Attempt, string>;
  wordStats!: Table<WordStat, string>;
  drafts!: Table<PracticeDraft, 'active'>;
  inkSnapshots!: Table<InkSnapshot, string>;
  plans!: Table<StudyPlan, 'active'>;

  constructor() {
    // Keep database name "quran-scribed" so existing users never lose practice history or drafts.
    super('quran-scribed');
    this.version(1).stores({
      settings: 'id',
      cards: 'id, due, [range.surah+range.from]',
      attempts: 'id, at, range.surah',
      wordStats: 'id, [surah+ayah], wrongCount',
      drafts: 'id, updatedAt',
      inkSnapshots: 'id, attemptId, [surah+ayah], at',
    });

    // Version 2: migrate dev-stub card records to LearningCard (FSRS-7 shape).
    this.version(2)
      .stores({
        settings: 'id',
        cards: 'id, due, [range.surah+range.from]',
        attempts: 'id, at, range.surah',
        wordStats: 'id, [surah+ayah], wrongCount',
        drafts: 'id, updatedAt',
        inkSnapshots: 'id, attemptId, [surah+ayah], at',
      })
      .upgrade(async (tx) => {
        const table = tx.table<Record<string, unknown>, string>('cards');
        const all = await table.toArray();
        for (const row of all) {
          if (!isLegacyStubCard(row)) continue;
          const id = typeof row.id === 'string' ? row.id : '';
          const converted = migrateLegacyCard(row);
          if (converted) {
            await table.put(converted as unknown as Record<string, unknown>);
          } else if (id) {
            await table.delete(id);
          }
        }
      });

    // Version 3: remove deprecated 'both' cueLang; migrate saved 'both' to 'en'.
    this.version(3)
      .stores({
        settings: 'id',
        cards: 'id, due, [range.surah+range.from]',
        attempts: 'id, at, range.surah',
        wordStats: 'id, [surah+ayah], wrongCount',
        drafts: 'id, updatedAt',
        inkSnapshots: 'id, attemptId, [surah+ayah], at',
      })
      .upgrade(async (tx) => {
        const table = tx.table<Record<string, unknown>, string>('settings');
        const row = await table.get('app');
        if (row && row.cueLang !== 'en' && row.cueLang !== 'bn') {
          await table.put({ ...row, cueLang: 'en' });
        }
      });

    // Version 4: the optional daily plan. Only a new table; everything saved before stays as it is.
    this.version(4).stores({ plans: 'id' });
  }
}

export const db = new QuranScribedDB();

export function normalizeCueLanguage(value: unknown): CueLanguage {
  return value === 'bn' ? 'bn' : 'en';
}

export function normalizePalette(value: unknown): PaletteId {
  if (value === 'lapis' || value === 'plum') return value;
  return 'ink';
}

/** Put values from an older version or a backup right. */
function normalizeAudio(s: AppSettings): Pick<AppSettings, 'reciter' | 'audioRepeat' | 'audioSpeed'> {
  return {
    reciter: normalizeReciter(s.reciter),
    audioRepeat: [1, 3, 5, 0].includes(s.audioRepeat) ? s.audioRepeat : 1,
    audioSpeed: s.audioSpeed === 0.75 ? 0.75 : 1,
  };
}

export async function getPlan(): Promise<StudyPlan | null> {
  return parsePlan(await db.plans.get('active'));
}

/** Save the plan, or end it with null. Progress is kept apart from it and never touched. */
export async function savePlan(plan: StudyPlan | null): Promise<void> {
  if (plan) await db.plans.put(plan);
  else await db.plans.delete('active');
}

export async function getSettings(): Promise<AppSettings> {
  const row = await db.settings.get('app');
  if (!row) return { ...DEFAULT_SETTINGS };
  const merged = { ...DEFAULT_SETTINGS, ...row };
  return {
    ...merged,
    ...normalizeAudio(merged),
    cueLang: normalizeCueLanguage((row as { cueLang?: unknown }).cueLang),
    palette: normalizePalette((row as { palette?: unknown }).palette),
    id: 'app',
  };
}

let settingsWriteQueue: Promise<AppSettings> = Promise.resolve({ ...DEFAULT_SETTINGS });

export function updateSettings(patch: Partial<Omit<AppSettings, 'id'>>): Promise<AppSettings> {
  const run = settingsWriteQueue
    .catch(() => ({ ...DEFAULT_SETTINGS }))
    .then(() =>
      db.transaction('rw', db.settings, async () => {
        const current = await db.settings.get('app');
        const next: AppSettings = {
          ...DEFAULT_SETTINGS,
          ...current,
          ...patch,
          id: 'app',
        };
        next.cueLang = normalizeCueLanguage((next as { cueLang?: unknown }).cueLang);
        next.palette = normalizePalette((next as { palette?: unknown }).palette);
        Object.assign(next, normalizeAudio(next));
        await db.settings.put(next);
        return next;
      })
    );
  settingsWriteQueue = run;
  return run;
}

/**
 * Whether an ayah holds something the user would miss: letters, words in place, strokes, a photo, a
 * check, or a hiding step. Opening, reading or listening leaves nothing.
 */
export function holdsWork(item: DraftAyahItem): boolean {
  return (
    !!item.typedWords?.some((w) => w.keys.length > 0) ||
    !!item.tiles?.length ||
    !!item.ink?.strokes.length ||
    !!item.paperImageDataUrl ||
    !!item.results?.length ||
    !!item.firstResults?.length ||
    !!item.hideStep ||
    !!item.hidePart
  );
}

export function isUnfinished(draft: Pick<PracticeDraft, 'items'> | null | undefined): boolean {
  return !!draft?.items?.some(holdsWork);
}

export async function saveDraft(draft: Omit<PracticeDraft, 'id' | 'updatedAt'>): Promise<void> {
  await db.drafts.put({
    ...draft,
    id: 'active',
    updatedAt: Date.now(),
  });
}

/** The unfinished practice. Older versions also saved ayahs that were only opened; those are none. */
export async function loadDraft(): Promise<PracticeDraft | null> {
  const draft = await db.drafts.get('active');
  return draft && isUnfinished(draft) ? draft : null;
}

export async function clearDraft(): Promise<void> {
  await db.drafts.delete('active');
}

export interface FinishedRecord {
  attempt: Attempt;
  card: LearningCard;
  /** Marks of written ayahs. Words that were only put in order say nothing about writing them. */
  written: Array<{ ayah: number; results: WordResult[] }>;
  inks: Array<{ ayah: number; ink: Ink }>;
}

/** What was saved before a practice, so the same practice can be saved again or taken back. */
export interface BeforePractice {
  card: LearningCard | null;
  wordStats: Map<string, WordStat | undefined>;
}

/**
 * Save a finished practice and remove its draft in one step, so it is never saved half, and never
 * comes back as unfinished. Saving it again with what this returned replaces it and counts nothing twice.
 */
export async function saveFinished(record: FinishedRecord, before?: BeforePractice): Promise<BeforePractice> {
  const { attempt, card, written, inks } = record;
  const { surah } = attempt.range;
  return db.transaction('rw', [db.attempts, db.cards, db.inkSnapshots, db.wordStats, db.drafts], async () => {
    const was: BeforePractice = before ?? {
      card: (await db.cards.get(card.id)) ?? null,
      wordStats: new Map(),
    };
    for (const { ayah, results } of written) {
      for (const r of results) {
        const id = `${surah}:${ayah}:${r.index}`;
        if (!was.wordStats.has(id)) was.wordStats.set(id, await db.wordStats.get(id));
      }
    }
    await restoreWordStats(was);
    for (const { ayah, results } of written) {
      for (const r of results) {
        if (!r.mark) continue;
        const id = `${surah}:${ayah}:${r.index}`;
        const old = was.wordStats.get(id);
        await db.wordStats.put({
          id,
          surah,
          ayah,
          wordIndex: r.index,
          correctCount: (old?.correctCount ?? 0) + (r.mark === 'correct' ? 1 : 0),
          closeCount: (old?.closeCount ?? 0) + (r.mark === 'close' ? 1 : 0),
          wrongCount: (old?.wrongCount ?? 0) + (r.mark === 'wrong' ? 1 : 0),
          lastSeen: attempt.at,
        });
      }
    }
    await db.attempts.put(attempt);
    await db.cards.put(card);
    await db.inkSnapshots.where('attemptId').equals(attempt.id).delete();
    for (const { ayah, ink } of inks) {
      await db.inkSnapshots.put({ id: `ink_${attempt.id}_${ayah}`, attemptId: attempt.id, surah, ayah, at: attempt.at, ink });
    }
    await db.drafts.delete('active');
    return was;
  });
}

async function restoreWordStats(before: BeforePractice): Promise<void> {
  for (const [id, row] of before.wordStats) {
    if (row) await db.wordStats.put(row);
    else await db.wordStats.delete(id);
  }
}

/** Take a saved practice back, as if it had not been done. */
export async function removeFinished(record: FinishedRecord, before: BeforePractice): Promise<void> {
  await db.transaction('rw', [db.attempts, db.cards, db.inkSnapshots, db.wordStats], async () => {
    await restoreWordStats(before);
    await db.attempts.delete(record.attempt.id);
    if (before.card) await db.cards.put(before.card);
    else await db.cards.delete(record.card.id);
    await db.inkSnapshots.where('attemptId').equals(record.attempt.id).delete();
  });
}

export async function getWeakWordsForPage(
  words: Array<{ surah: number; ayah: number; index: number }>
): Promise<Map<string, 'weak' | 'close'>> {
  const keys = words.map((w) => `${w.surah}:${w.ayah}:${w.index}`);
  const rows = await db.wordStats.bulkGet(keys);
  const map = new Map<string, 'weak' | 'close'>();
  for (const row of rows) {
    if (!row) continue;
    // "Often miss": require at least 2 misses before marking a word as weak on the mushaf page.
    if (row.wrongCount >= 2) {
      map.set(row.id, 'weak');
    } else if (row.closeCount >= 2 && row.closeCount >= row.correctCount) {
      map.set(row.id, 'close');
    }
  }
  return map;
}

export interface StorageStatus {
  persisted: boolean;
  supported: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
}

export async function getStorageStatus(): Promise<StorageStatus> {
  const supported = typeof navigator !== 'undefined' && !!navigator.storage;
  if (!supported) {
    return { persisted: false, supported: false, usageBytes: null, quotaBytes: null };
  }
  let persisted = false;
  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;
  try {
    if (navigator.storage.persisted) persisted = await navigator.storage.persisted();
    if (navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      usageBytes = typeof est.usage === 'number' ? est.usage : null;
      quotaBytes = typeof est.quota === 'number' ? est.quota : null;
    }
  } catch {
    // Ignore storage estimate failures in restricted contexts.
  }
  return { persisted, supported, usageBytes, quotaBytes };
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
