import Dexie, { type Table } from 'dexie';
import type { Attempt, AyahRange, ComposeLevel, Ink, TypedWord, WordResult } from '../types';
import { newCard, parsePlan, portionsWithin, withoutUnwritten, wroteAyah, type LearningCard, type PracticeTime, type StudyPlan } from '../ui/services';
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
  hasSeenSmallAlifTip: boolean;
  /** A word was tapped for its meaning, so the line about it is gone for good. */
  hasSeenWordMeaningTip: boolean;
  /** A blank was tapped. */
  hasSeenBlankTip: boolean;
  /** The results were seen once, with the line about changing a mark. */
  hasSeenMarkTip: boolean;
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
  hasSeenSmallAlifTip: false,
  hasSeenWordMeaningTip: false,
  hasSeenBlankTip: false,
  hasSeenMarkTip: false,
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

/** Letters written straight through several ayahs, as one text. It is kept with the first of them. */
export interface TogetherDraft {
  /** The last ayah of the group. After a check it is the last one that was tried. */
  to: number;
  /** The last ayah when the writing began. */
  whole: number;
  typedWords: TypedWord[];
  activeWord: number;
  activePart: number;
  guidedWrongWords: number[];
}

/** The practice of missed words after a check, as far as it got. */
export interface MissedDraft {
  /** Words still to be written, by ayah and place in it. `again` when it was missed here once already. */
  queue: Array<{ ayah: number; word: number; again: boolean }>;
  total: number;
  right: number;
  keys: string[];
  /** The first word of the queue was missed a moment ago and is shown. */
  shown: boolean;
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
  /** Hinted words of which only the meaning was shown so far. They are in `hintedWords` too, once. */
  meaningHints?: number[];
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
  /** Only in drafts of older versions: the ayah was finished by putting its words in order. */
  onlyOrdered?: boolean;
  /** Set when the ayah was written and checked. It is then saved and counted, whatever else happens. */
  attemptId?: string;
  writtenAt?: number;
  /** Set on the first ayah of a group that is written straight through. */
  together?: TogetherDraft;
  /** Written with others, and left out between them. That is an answer too. */
  skipped?: boolean;
  /** Times it was written once more in the same go. */
  again?: number;
  /** At the first check, its beginning was missed right after the end of the ayah before. */
  weakJoin?: boolean;
  /** Time spent writing it so far, without idle gaps. */
  activeMs?: number;
}

/**
 * The main unfinished practice, and one of a single ayah that was opened while the main one waits,
 * so that practising one square never throws away other work.
 */
export type DraftSlot = 'active' | 'ayah';

export interface PracticeDraft {
  id: DraftSlot;
  updatedAt: number;
  mode: 'practice' | 'joining';
  range: AyahRange;
  currentIndex: number;
  stage: PracticeStage;
  items: DraftAyahItem[];
  /** The card of the ayahs written so far, so the rest can join it. */
  partId?: string | null;
  /** The user chose to write the ayahs of this revision one by one. */
  oneByOne?: boolean;
  missed?: MissedDraft | null;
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

/** Also used after a backup of an older version was restored. */
export async function scheduleOnlyWritten(
  cards: Table<LearningCard, string>,
  attempts: Table<Attempt, string>,
): Promise<void> {
  const { put, remove } = withoutUnwritten(await cards.toArray(), await attempts.toArray());
  if (remove.length > 0) await cards.bulkDelete(remove);
  if (put.length > 0) await cards.bulkPut(put);
}

class QuranScribedDB extends Dexie {
  settings!: Table<AppSettings, 'app'>;
  cards!: Table<LearningCard, string>;
  attempts!: Table<Attempt, string>;
  wordStats!: Table<WordStat, string>;
  drafts!: Table<PracticeDraft, DraftSlot>;
  inkSnapshots!: Table<InkSnapshot, string>;
  plans!: Table<StudyPlan, 'active'>;
  practiceTimes!: Table<PracticeTime, string>;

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

    // Version 5: only writing counts. Ayahs whose words were only put in order leave the revision
    // schedule and wait to be written. Every practice stays on record.
    this.version(5)
      .stores({ plans: 'id' })
      .upgrade((tx) => scheduleOnlyWritten(tx.table('cards'), tx.table('attempts')));

    // Version 6: active practice time by local day. Only a new table; nothing is worked out for the past.
    this.version(6).stores({ practiceTimes: 'id' });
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

const DEVICE_KEY = 'quran-scribe-time-device';
let device: string | null = null;

/** A random name for this device. It only keeps its practice time apart from that of a restored backup. */
function deviceId(): string {
  if (device) return device;
  const fresh = Math.random().toString(36).slice(2, 12).padEnd(10, '0');
  try {
    device = window.localStorage.getItem(DEVICE_KEY) ?? fresh;
    window.localStorage.setItem(DEVICE_KEY, device);
  } catch {
    device = fresh;
  }
  return device;
}

/** Add practice time to the days it belongs to. */
export async function addPracticeTime(times: ReadonlyMap<string, number>): Promise<void> {
  await db.transaction('rw', db.practiceTimes, async () => {
    for (const [day, ms] of times) {
      const id = `${deviceId()}:${day}`;
      const old = await db.practiceTimes.get(id);
      await db.practiceTimes.put({ id, day, ms: (old?.ms ?? 0) + Math.round(ms) });
    }
  });
}

/** Settings that are gone. They are still found on devices and in backups, and simply left out. */
export function withoutOldSettings<T extends object>(row: T): T {
  const { wordMeanings: _, ...rest } = row as T & { wordMeanings?: unknown };
  return rest as T;
}

export async function getSettings(): Promise<AppSettings> {
  const saved = await db.settings.get('app');
  const row = saved && withoutOldSettings(saved);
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
          ...(current && withoutOldSettings(current)),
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
    !!item.attemptId ||
    !!item.typedWords?.some((w) => w.keys.length > 0) ||
    !!item.together?.typedWords.some((w) => w.keys.length > 0) ||
    !!item.tiles?.length ||
    !!item.ink?.strokes.length ||
    !!item.paperImageDataUrl ||
    !!item.results?.length ||
    !!item.firstResults?.length ||
    !!item.hideStep ||
    !!item.hidePart
  );
}

/** Written, checked, and every word marked. */
export function isWritten(item: DraftAyahItem): boolean {
  if (item.attemptId) return true;
  const answered =
    !!item.typedWords?.some((w) => w.keys.length > 0) ||
    !!item.ink?.strokes.length ||
    !!item.paperImageDataUrl ||
    !!item.skipped;
  return answered && !item.onlyOrdered && item.results.length > 0 && item.results.every((r) => r.mark !== null);
}

/** Something to come back to: work that is not saved yet, or a portion written only in part. */
export function isUnfinished(draft: Pick<PracticeDraft, 'items'> | null | undefined): boolean {
  return !!draft?.items?.some(holdsWork) && !draft.items.every((i) => i.attemptId);
}

/** The ayahs still to be written. All of them, for old work that was checked but never saved. */
export function leftToWrite(draft: Pick<PracticeDraft, 'items'>): number[] {
  const left = draft.items.filter((i) => !isWritten(i));
  return (left.length > 0 ? left : draft.items).map((i) => i.ayah);
}

/** Whether part of the portion is written and saved. */
export function isPartWritten(draft: Pick<PracticeDraft, 'items'>): boolean {
  return draft.items.some(isWritten) && !draft.items.every(isWritten);
}

export async function saveDraft(draft: Omit<PracticeDraft, 'id' | 'updatedAt'>, slot: DraftSlot = 'active'): Promise<void> {
  await db.drafts.put({
    ...draft,
    id: slot,
    updatedAt: Date.now(),
  });
}

/**
 * Bring saved work up to date. Older versions finished an ayah when its words were in order: it is
 * now ready to be written. New ayahs written meanwhile by themselves are not asked for again.
 */
export function settleDraft(
  draft: PracticeDraft,
  cards: readonly LearningCard[],
  attempts: readonly Attempt[],
): PracticeDraft | null {
  const { range } = draft;
  const revision =
    portionsWithin(cards, range) !== null ||
    cards.some((c) => c.range.surah === range.surah && c.range.from === range.from && c.range.to === range.to);
  const elsewhere = (ayah: number) =>
    !revision && attempts.some((a) => a.range.surah === range.surah && a.at > draft.updatedAt && wroteAyah(a, ayah));
  const current = draft.items[draft.currentIndex]?.ayah;
  // Ayahs written straight through are one text, so none is taken out of the middle.
  const inGroup = (ayah: number) => draft.items.some((i) => i.together && i.ayah <= ayah && ayah <= i.together.to);
  const items = draft.items
    .filter((i) => isWritten(i) || inGroup(i.ayah) || !elsewhere(i.ayah))
    .map((i) => (i.onlyOrdered ? { ...i, onlyOrdered: false, ordering: true, results: [], extraWords: [] } : i));
  const at = items.findIndex((i) => i.ayah === current);
  const settled: PracticeDraft = { ...draft, items, currentIndex: Math.max(0, at) };
  // The results of an ayah that was only put in order are gone.
  if (settled.stage !== 'read' && items[settled.currentIndex]?.results.length === 0) settled.stage = 'write';
  return isUnfinished(settled) ? settled : null;
}

/** Open unfinished work at the first thing that is left, not at an ayah that is already written. */
export function atWhatIsLeft(draft: PracticeDraft): PracticeDraft {
  const { items, currentIndex } = draft;
  if (!items[currentIndex]?.attemptId) return draft;
  const after = items.findIndex((i, n) => n > currentIndex && !isWritten(i));
  const next = after === -1 ? items.findIndex((i) => !isWritten(i)) : after;
  return next === -1 ? draft : { ...draft, currentIndex: next, stage: 'read', missed: null };
}

/** The unfinished practices. Older versions also saved ayahs that were only opened; those are none. */
export async function loadDrafts(): Promise<Record<DraftSlot, PracticeDraft | null>> {
  const [rows, cards, attempts] = await Promise.all([db.drafts.toArray(), db.cards.toArray(), db.attempts.toArray()]);
  const of = (slot: DraftSlot) => {
    const row = rows.find((d) => d.id === slot);
    return row ? settleDraft(row, cards, attempts) : null;
  };
  return { active: of('active'), ayah: of('ayah') };
}

export async function clearDraft(slot: DraftSlot = 'active'): Promise<void> {
  await db.drafts.delete(slot);
}

/** One written ayah. */
export interface WrittenRecord {
  /** Its range is this ayah alone. */
  attempt: Attempt;
  results: WordResult[];
  ink: Ink | null;
}

export interface WrittenSave {
  written: WrittenRecord[];
  /** The cards as they should be now. */
  cards: LearningCard[];
  /** What each card this practice ever saved was before it. Null when there was none. */
  originals: ReadonlyMap<string, LearningCard | null>;
  slot: DraftSlot;
  /** What is left of the portion, or null when all of it is written. */
  draft: Omit<PracticeDraft, 'id' | 'updatedAt'> | null;
}

/** Add the marks of a written ayah to the word statistics, or take them out again. */
async function countMarks(attempt: Attempt, words: number, by: 1 | -1): Promise<void> {
  const { surah, from: ayah } = attempt.range;
  for (let index = 0; index < words; index += 1) {
    const mark = attempt.marks[index];
    if (!mark) continue;
    const id = `${surah}:${ayah}:${index}`;
    const old = await db.wordStats.get(id);
    const next: WordStat = {
      id,
      surah,
      ayah,
      wordIndex: index,
      correctCount: Math.max(0, (old?.correctCount ?? 0) + (mark === 'correct' ? by : 0)),
      closeCount: Math.max(0, (old?.closeCount ?? 0) + (mark === 'close' ? by : 0)),
      wrongCount: Math.max(0, (old?.wrongCount ?? 0) + (mark === 'wrong' ? by : 0)),
      lastSeen: by === 1 ? attempt.at : (old?.lastSeen ?? attempt.at),
    };
    if (next.correctCount + next.closeCount + next.wrongCount === 0) await db.wordStats.delete(id);
    else await db.wordStats.put(next);
  }
}

async function putCards(cards: LearningCard[], originals: WrittenSave['originals']): Promise<void> {
  for (const [id, original] of originals) {
    if (cards.some((c) => c.id === id)) continue;
    if (original) await db.cards.put(original);
    else await db.cards.delete(id);
  }
  await db.cards.bulkPut(cards);
}

/**
 * Save the written ayahs of a practice together with their cards and with what is left, in one step,
 * so nothing is ever saved half or counted twice. Saving again replaces what was saved before.
 */
export async function saveWritten(save: WrittenSave): Promise<void> {
  await db.transaction('rw', [db.attempts, db.cards, db.inkSnapshots, db.wordStats, db.drafts], async () => {
    for (const { attempt, results, ink } of save.written) {
      const old = await db.attempts.get(attempt.id);
      if (!old || JSON.stringify([old.marks, old.rating, old.hintsUsed, old.input]) !== JSON.stringify([attempt.marks, attempt.rating, attempt.hintsUsed, attempt.input])) {
        if (old) await countMarks(old, results.length, -1);
        await countMarks(attempt, results.length, 1);
        await db.attempts.put(attempt);
      }
      await db.inkSnapshots.where('attemptId').equals(attempt.id).delete();
      if (ink) {
        const { surah, from: ayah } = attempt.range;
        await db.inkSnapshots.put({ id: `ink_${attempt.id}_${ayah}`, attemptId: attempt.id, surah, ayah, at: attempt.at, ink });
      }
    }
    await putCards(save.cards, save.originals);
    if (save.draft) await saveDraft(save.draft, save.slot);
    else await db.drafts.delete(save.slot);
  });
}

/** Take written ayahs back, as if they had not been written. */
export async function removeWritten(save: Pick<WrittenSave, 'written' | 'originals' | 'slot'>): Promise<void> {
  await db.transaction('rw', [db.attempts, db.cards, db.inkSnapshots, db.wordStats, db.drafts], async () => {
    for (const { attempt, results } of save.written) {
      const saved = await db.attempts.get(attempt.id);
      if (!saved) continue;
      await countMarks(saved, results.length, -1);
      await db.attempts.delete(attempt.id);
      await db.inkSnapshots.where('attemptId').equals(attempt.id).delete();
    }
    await putCards([], save.originals);
    await db.drafts.delete(save.slot);
  });
}

/**
 * Remember that the words of a new ayah were put in order. It is no repetition: the ayah counts as
 * started, stays in the plan, and opens at the writing step.
 */
export async function noteOrdered(attempt: Attempt): Promise<void> {
  await db.attempts.put(attempt);
}

/** How often each of these words was missed so far, by "ayah:word". */
export async function missCounts(surah: number, words: Array<{ ayah: number; word: number }>): Promise<Map<string, number>> {
  const rows = await db.wordStats.bulkGet(words.map((w) => `${surah}:${w.ayah}:${w.word}`));
  return new Map(rows.flatMap((r) => (r ? [[`${r.ayah}:${r.wordIndex}`, r.wrongCount] as const] : [])));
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
