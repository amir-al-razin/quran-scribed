import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Keyboard,
  PenTool,
  SlidersHorizontal,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  Attempt,
  AyahRange,
  ComposeCheck,
  ComposeLevel,
  Ink,
  Mark,
  Rating,
  SurahMeta,
  WordResult,
  WordUnit,
} from '../../types';
import {
  clearDraft,
  db,
  isUnfinished,
  isWritten,
  noteOrdered,
  removeWritten,
  saveDraft,
  saveWritten,
  type AppSettings,
  type DraftAyahItem,
  type DraftSlot,
  type FeedbackStyle,
  type PracticeDraft,
  type PracticeInputMode,
  type PracticeStage,
  type WrittenRecord,
} from '../../db';
import {
  ayahFacts,
  ayahKey,
  checkWord,
  describeWordDifference,
  diffWords,
  evaluateLettersAnswer,
  wroteSmallAlifInFull,
  getAyah,
  getRecognizer,
  getSurahs,
  getTranslation,
  hasAutoAttachedSigns,
  hideParts,
  hideSteps,
  keptRating,
  newCard,
  orderResults,
  partsFor,
  returnOfWritten,
  similarAyahs,
  splitDisplayWordClusters,
  splitWeakAyahs,
  type LearningCard,
  type ReturnChoice,
  type SimilarAyah,
  type WordDiffHint,
  type WrittenAyah,
} from '../services';
import {
  finalizePaperPhoto,
  loadPaperPhoto,
  type CornerPoints,
  type LoadedPaperSource,
} from '../../recognition';
import {
  cleanCueDisplayText,
  exactWhen,
  uid,
  whenInWords,
} from '../utils/format';
import { achievedText, ayahsText, portionName, surahName } from '../utils/planText';
import { consumeSuppressedPopState, enterPracticeHistory } from '../utils/history';
import {
  cacheRecognitionRuntimeModules,
  cancelRecognition,
  getRecognitionCacheStatus,
} from '../utils/recognition';
import { isNativeAndroid } from '../utils/platform';
import { pickPaperPhotoNative } from '../utils/media';
import { askForMeanings, useMeanings, withoutMeaning } from '../../meanings/store';
import { AyahPlayer } from './AyahPlayer';
import { BottomSheet } from './BottomSheet';
import { ConfirmSheet } from './ConfirmSheet';
import { FittedAyah } from './FittedAyah';
import { LawhCanvas } from './LawhCanvas';
import { LettersPractice } from './LettersPractice';
import { PaperCropEditor } from './PaperCropEditor';
import { ReadingAyah } from './ReadingAyah';
import { SmallAlifTip } from './SmallAlifTip';
import { WordMeaningTip } from './WordMeaningTip';
import { WordOrder } from './WordOrder';

function wordHafs(w: WordUnit): string {
  return (w as { h?: string }).h ?? w.u;
}

interface PracticeViewProps {
  surahs: SurahMeta[];
  /** Where this portion stands in today's plan, when it was started from there. */
  planNote?: string | null;
  /** New ayahs of the plan are read first, whatever was chosen for other practice. */
  planNew?: boolean;
  /** Today's plan has another part after this one. */
  planMore?: boolean;
  range: AyahRange;
  mode: 'practice' | 'joining';
  initialInputMethod?: PracticeInputMode;
  settings: AppSettings;
  initialDraft?: PracticeDraft | null;
  /** Where unfinished work of this practice is kept. */
  slot: DraftSlot;
  /** The screen practice was opened from, which Back leads to. */
  backTo: string;
  onUpdateSettings: (patch: Partial<Omit<AppSettings, 'id'>>) => Promise<void>;
  onExit: () => void;
  onDraftSaved?: () => void;
  /** The state at leaving, to come back to, or null when the practice is finished or discarded. */
  onLeave: (last: PracticeDraft | null) => void;
  /** The practice is saved. `goOn` is false when the user left instead of going on. */
  onComplete: (completedRange: AyahRange, ratedAgain: boolean, nextDue: number, goOn: boolean) => void;
}

interface AyahBundle {
  ayah: number;
  words: WordUnit[];
  en?: { text: string; footnotes?: string };
  bn?: { text: string; footnotes?: string };
  prevLabel?: string;
  prevWords?: WordUnit[];
}

const CYCLE_ORDER: Array<Mark | null> = ['correct', 'close', 'wrong', null];

function nextMark(current: Mark | null): Mark | null {
  const idx = CYCLE_ORDER.indexOf(current);
  return CYCLE_ORDER[(idx + 1) % CYCLE_ORDER.length];
}

function markLabel(mark: Mark | null): string {
  if (mark === 'correct') return 'Correct';
  if (mark === 'close') return 'Close';
  if (mark === 'wrong') return 'Wrong';
  return 'Please check';
}

function markClass(mark: Mark | null): string {
  if (mark === 'correct') return 'mark-correct';
  if (mark === 'close') return 'mark-close';
  if (mark === 'wrong') return 'mark-wrong';
  return 'mark-undecided';
}

function reasonLabel(reason?: string): string {
  if (reason === 'marks') return 'Marks differ';
  if (reason === 'missing') return 'Missing word';
  if (reason === 'extra') return 'Extra word';
  if (reason === 'swapped') return 'Order swapped';
  return 'Letters differ';
}

function effectiveHintedWords(item: DraftAyahItem, wordCount: number): number[] {
  if (Array.isArray(item.hintedWords)) {
    return [...new Set(item.hintedWords.filter((i) => Number.isInteger(i) && i >= 0 && i < wordCount))].sort(
      (a, b) => a - b
    );
  }
  const legacy = Math.max(0, Math.min(Math.floor(item.hintsUsed || 0), wordCount));
  return Array.from({ length: legacy }, (_, i) => i);
}

function isWordRightGuided(
  item: DraftAyahItem,
  idx: number,
  words: WordUnit[],
  level: ComposeLevel
): boolean {
  const keys = item.typedWords?.[idx]?.keys ?? [];
  const expected = words[idx];
  if (!expected || keys.length === 0) return false;
  return checkWord(keys, expected, level).mark === 'correct';
}

function resolveHintTarget(
  item: DraftAyahItem,
  words: WordUnit[],
  level: ComposeLevel,
  feedbackStyle: FeedbackStyle,
  activeInput: PracticeInputMode
): number | null {
  if (words.length === 0) return null;
  if (activeInput !== 'letters') {
    const hinted = effectiveHintedWords(item, words.length);
    for (let i = 0; i < words.length; i += 1) {
      // A word of which only the meaning was shown comes again, for the word itself.
      if (!hinted.includes(i) || item.meaningHints?.includes(i)) return i;
    }
    return null;
  }
  const typedLen = Math.max(1, item.typedWords?.length ?? 1);
  const activeIdx = Math.max(0, Math.min(typedLen - 1, item.activeWord ?? 0));
  if (feedbackStyle === 'guided') {
    if (activeIdx < words.length && !isWordRightGuided(item, activeIdx, words, level)) {
      return activeIdx;
    }
    for (let i = activeIdx + 1; i < words.length; i += 1) {
      if (!isWordRightGuided(item, i, words, level)) return i;
    }
    for (let i = 0; i < Math.min(activeIdx, words.length); i += 1) {
      if (!isWordRightGuided(item, i, words, level)) return i;
    }
    return null;
  }
  // From memory: never skip based on correctness (would leak whether the word is right).
  if (activeIdx < words.length) return activeIdx;
  return null;
}

function buildInitialItems(range: AyahRange, defaultInput: PracticeInputMode): DraftAyahItem[] {
  const items: DraftAyahItem[] = [];
  for (let a = range.from; a <= range.to; a += 1) {
    items.push({
      ayah: a,
      hintsUsed: 0,
      hintedWords: [],
      inputType: defaultInput,
      ink: null,
      paperImageDataUrl: null,
      typedWords: [{ keys: [] }],
      activeWord: 0,
      activePart: 0,
      guidedWrongWords: [],
      results: [],
      extraWords: [],
    });
  }
  return items;
}

function isUntouched(item: DraftAyahItem): boolean {
  return (
    !item.ink?.strokes.length &&
    !item.paperImageDataUrl &&
    item.results.length === 0 &&
    !item.typedWords?.some((w) => w.keys.length > 0)
  );
}

/** Reading once more in the middle of the work, not before it. */
function isReadingAgain(item: DraftAyahItem): boolean {
  return !!item.looks || !isUntouched(item) || !!item.tiles?.length;
}

/** Whether the ayah may be put in order: it needs two words, and an answer that was not shown yet. */
function canOrder(item: DraftAyahItem, words: WordUnit[]): boolean {
  return words.length >= 2 && !item.firstResults;
}

/** The mixed words of an ayah that should come from memory were seen: help, as reading it is. */
function lookCount(item: DraftAyahItem): number {
  return (item.looks ?? 0) + (item.sawWords ? 1 : 0);
}

/** Everything saved before this practice was opened. */
interface Before {
  cards: LearningCard[];
  attempts: Attempt[];
  /** Ayahs written at least once. The others are shown first, to read them. */
  written: Set<number>;
  learned: Set<number>;
  /** Ayahs of this surah whose words were put in order, and that were never written. */
  ordered: Set<number>;
}

/** Leaving the mixed words of an ayah that should come from memory: seeing them was help, as Read is. */
function afterOrdering(item: DraftAyahItem, before: Before | null): Partial<DraftAyahItem> {
  if (!item.ordering) return {};
  return {
    ordering: false,
    sawWords: item.sawWords || !!before?.written.has(item.ayah) || !isUntouched({ ...item, results: [] }),
  };
}

/** The marks that count for the score: the first Check, made before the answer was shown. */
function scoredResults(item: DraftAyahItem): WordResult[] {
  return item.firstResults ?? item.results;
}

function diffWordUnits(
  aUnits: WordUnit[],
  bUnits: WordUnit[]
): { a: Array<{ u: string; changed: boolean }>; b: Array<{ u: string; changed: boolean }> } {
  const aSimplePerUnit = aUnits.map((w) => w.s.replace(/\s+/g, ''));
  const bSimplePerUnit = bUnits.map((w) => w.s.replace(/\s+/g, ''));
  const diff = diffWords(aSimplePerUnit.join(' '), bSimplePerUnit.join(' '));
  return {
    a: aUnits.map((w, i) => ({ u: wordHafs(w), changed: diff.a[i]?.changed ?? true })),
    b: bUnits.map((w, i) => ({ u: wordHafs(w), changed: diff.b[i]?.changed ?? true })),
  };
}

export function PracticeView({
  surahs,
  planNote,
  planNew = false,
  planMore = false,
  range,
  mode,
  initialInputMethod,
  settings,
  initialDraft,
  slot,
  backTo,
  onUpdateSettings,
  onExit,
  onDraftSaved,
  onLeave,
  onComplete,
}: PracticeViewProps) {
  const [bundles, setBundles] = useState<Map<number, AyahBundle>>(new Map());
  const [loading, setLoading] = useState(true);
  const [stage, setStage] = useState<PracticeStage>(() =>
    initialDraft?.stage === 'rate' ? 'check' : (initialDraft?.stage ?? 'write')
  );
  const [currentIndex, setCurrentIndex] = useState<number>(initialDraft?.currentIndex ?? 0);
  const [items, setItems] = useState<DraftAyahItem[]>(() => {
    if (initialDraft?.items?.length) {
      return initialDraft.items.map((it) => ({
        ...it,
        typedWords: it.typedWords ?? [{ keys: [] }],
        activeWord: it.activeWord ?? 0,
        activePart: it.activePart ?? 0,
        guidedWrongWords: it.guidedWrongWords ?? [],
      }));
    }
    return buildInitialItems(range, initialInputMethod ?? settings.practiceMode ?? 'letters');
  });
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [planReads, setPlanReads] = useState(planNew);
  const readFirst = settings.readFirst || planReads;
  const [earlyCheckOpen, setEarlyCheckOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  /** Read once. What this practice saves is always worked out from it, so nothing counts twice. */
  const [before, setBefore] = useState<Before | null>(null);
  const beforeRef = useRef<Before | null>(null);
  const [markTarget, setMarkTarget] = useState<number | null>(null);
  const [cueExpanded, setCueExpanded] = useState(false);
  const [hintOpenTick, setHintOpenTick] = useState(0);
  // One note at a time: turning on vowel marks from the results does not open the next note there.
  const [marksJustEnabled, setMarksJustEnabled] = useState(false);
  /** The ayah where the note about the small alif was closed. Another note waits for the next ayah. */
  const [smallAlifTipClosedAt, setSmallAlifTipClosedAt] = useState<number | null>(null);
  /** The ayah where the note about word meanings stays, although a word was tapped, so nothing moves. */
  const [wordTipKeptAt, setWordTipKeptAt] = useState<number | null>(null);
  const [checking, setChecking] = useState(false);
  const [autoSheetOpen, setAutoSheetOpen] = useState(false);
  const [autoPhase, setAutoPhase] = useState<'offer' | 'downloading' | 'ready' | 'cancelled' | 'error'>('offer');
  const [autoProgress, setAutoProgress] = useState(0);
  const [autoMessage, setAutoMessage] = useState<string | null>(null);
  const [autoShowWorking, setAutoShowWorking] = useState(false);
  const [handwritingNotice, setHandwritingNotice] = useState<string | null>(null);
  const [paperBusy, setPaperBusy] = useState(false);
  const [paperError, setPaperError] = useState<string | null>(null);
  const [paperNotice, setPaperNotice] = useState<string | null>(null);
  const [pendingCrop, setPendingCrop] = useState<LoadedPaperSource | null>(null);
  const [paperZoom, setPaperZoom] = useState(1);
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [similars, setSimilars] = useState<Array<{ pair: SimilarAyah; otherWords: WordUnit[] }>>([]);
  const [splitDone, setSplitDone] = useState<Set<number>>(new Set());
  /** A time the user picked instead of the app's own. */
  const [pickedTime, setPickedTime] = useState<Rating | null>(null);
  const [changeOpen, setChangeOpen] = useState(false);
  const [saveTry, setSaveTry] = useState(0);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  /** Marks as last saved, for an ayah whose marks are being changed right now. */
  const savedMarksRef = useRef(new Map<string, Mark[]>());
  const originalsRef = useRef(new Map<string, LearningCard | null>());
  const orderedRef = useRef(new Set<number>());
  const allSavedRef = useRef<{ rating: Rating; due: number } | null>(null);
  const leavingRef = useRef(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const draftTimerRef = useRef<number | null>(null);
  const autoTokenRef = useRef(0);
  const autoReadyRef = useRef(false);
  const stageRef = useRef(stage);
  stageRef.current = stage;
  const onDraftSavedRef = useRef(onDraftSaved);
  onDraftSavedRef.current = onDraftSaved;
  const onLeaveRef = useRef(onLeave);
  onLeaveRef.current = onLeave;
  const forceExitRef = useRef(false);
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  const skipDraftSaveRef = useRef(false);
  const pendingCheckRef = useRef(false);
  const [partId, setPartId] = useState<string | null>(initialDraft?.partId ?? null);
  const draftRef = useRef({ mode, range, currentIndex, stage, items, partId });
  draftRef.current = { mode, range, currentIndex, stage, items, partId };
  /** The saved unfinished work is this practice, not an older one that waits on Home. */
  const ownsDraftRef = useRef(isUnfinished(initialDraft));
  /** Practices that are safely in the database. */
  const savedIdsRef = useRef(new Set<string>());
  /** The work as it stands. An ayah that could not be saved is kept as work, not as written. */
  const snapshotRef = useRef(() => ({
    ...draftRef.current,
    items: draftRef.current.items.map((i) =>
      i.attemptId && !savedIdsRef.current.has(i.attemptId) ? { ...i, attemptId: undefined, writtenAt: undefined } : i
    ),
  }));
  const persistRef = useRef(async () => {
    // After any running save, so it is known what is saved.
    await saveQueueRef.current;
    if (skipDraftSaveRef.current) return;
    if (isUnfinished(snapshotRef.current())) {
      ownsDraftRef.current = true;
      await saveDraft(snapshotRef.current(), slot);
    } else if (ownsDraftRef.current) {
      // Everything was taken away again.
      ownsDraftRef.current = false;
      await clearDraft(slot);
    }
  });

  const currentItem = items[currentIndex] ?? items[0];
  const currentAyahNum = currentItem.ayah;
  const currentBundle = bundles.get(currentAyahNum);
  const activeInput: PracticeInputMode = currentItem.inputType ?? 'letters';
  const meanings = useMeanings(range.surah, currentAyahNum, settings.cueLang);

  useEffect(() => {
    let active = true;
    setLoading(true);

    (async () => {
      const nextMap = new Map<number, AyahBundle>();
      const [allCards, allSurahs, allAttempts] = await Promise.all([
        db.cards.toArray(),
        getSurahs(),
        db.attempts.toArray(),
      ]);
      for (let a = range.from; a <= range.to; a += 1) {
        const ref = { surah: range.surah, ayah: a };
        let prevWords: WordUnit[] | undefined;
        let prevLabel: string | undefined;

        if (mode === 'joining') {
          if (a > 1) {
            prevWords = await getAyah({ surah: range.surah, ayah: a - 1 });
            prevLabel = `End of ayah ${a - 1}`;
          } else if (range.surah > 1) {
            const prevSurah = allSurahs.find((s) => s.n === range.surah - 1);
            if (prevSurah) {
              prevWords = await getAyah({ surah: prevSurah.n, ayah: prevSurah.ayahs });
              prevLabel = `End of ${prevSurah.nameEn}, ayah ${prevSurah.ayahs}`;
            }
          }
        }

        const [words, en, bn] = await Promise.all([
          getAyah(ref),
          settings.cueLang === 'bn' ? Promise.resolve(undefined) : getTranslation(ref, 'en'),
          settings.cueLang === 'en' ? Promise.resolve(undefined) : getTranslation(ref, 'bn'),
        ]);
        nextMap.set(a, { ayah: a, words, en, bn, prevWords, prevLabel });
      }
      if (!active) return;
      if (!beforeRef.current) {
        const facts = ayahFacts(allCards, allAttempts);
        const those = (test: (f: NonNullable<ReturnType<typeof facts.get>>) => boolean) => {
          const total = allSurahs.find((x) => x.n === range.surah)?.ayahs ?? range.to;
          const out = new Set<number>();
          for (let a = 1; a <= total; a += 1) {
            const f = facts.get(ayahKey(range.surah, a));
            if (f && test(f)) out.add(a);
          }
          return out;
        };
        // Ayahs this very practice saved the last time it was open are its own, not earlier ones.
        const own = new Set(draftRef.current.items.map((i) => i.attemptId).filter(Boolean));
        const earlier = ayahFacts(
          own.size > 0 ? allCards.filter((c) => c.id !== partId) : allCards,
          allAttempts.filter((a) => !own.has(a.id))
        );
        const now: Before = {
          cards: allCards,
          attempts: allAttempts,
          written: those((f) => f.firstWritten !== null),
          learned: new Set([...those((f) => f.learned)].filter((a) => earlier.get(ayahKey(range.surah, a))?.learned)),
          ordered: those((f) => f.firstWritten === null),
        };
        beforeRef.current = now;
        for (const i of draftRef.current.items) {
          if (i.attemptId && allAttempts.some((a) => a.id === i.attemptId)) savedIdsRef.current.add(i.attemptId);
        }
        setBefore(now);
        // An ayah whose words are all in order goes on with the writing.
        const opened = draftRef.current.items.map((item) =>
          item.ordering && !item.attemptId && (item.tiles?.length ?? 0) >= (nextMap.get(item.ayah)?.words.length ?? Infinity)
            ? { ...item, ...afterOrdering(item, now) }
            : item
        );
        setItems(opened);
        const open = opened[draftRef.current.currentIndex];
        if (open && !isReadingAgain(open)) {
          if (!initialDraft && startsWithReading(open, now)) setStage('read');
          else if (stageRef.current === 'read' && !open.hideStep && !open.hidePart && !startsWithReading(open, now)) setStage('write');
        }
      }
      setBundles(nextMap);
      setLoading(false);
    })();

    return () => {
      active = false;
    };
  }, [range.surah, range.from, range.to, settings.cueLang, mode]);

  useEffect(() => {
    if (loading) return;
    if (draftTimerRef.current !== null) window.clearTimeout(draftTimerRef.current);
    draftTimerRef.current = window.setTimeout(() => {
      // Finished or discarded meanwhile: saving now would bring it back as unfinished.
      if (skipDraftSaveRef.current) return;
      void persistRef.current().catch(() => {});
    }, 100);
    return () => {
      if (draftTimerRef.current !== null) window.clearTimeout(draftTimerRef.current);
    };
  }, [loading, mode, range, currentIndex, stage, items, partId]);

  useEffect(() => {
    return () => {
      if (loadingRef.current) return;
      if (skipDraftSaveRef.current) {
        onLeaveRef.current(null);
        return;
      }
      onLeaveRef.current({ ...snapshotRef.current(), id: slot, updatedAt: Date.now() });
      // Home may read the draft before this last save lands, so tell it when the save is done.
      void persistRef
        .current()
        .then(() => onDraftSavedRef.current?.())
        .catch(() => {});
    };
  }, []);

  // Every step starts at its top, not where the one before was scrolled to.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [stage, currentIndex]);

  useEffect(() => {
    const leaveHistory = enterPracticeHistory();
    const onPop = () => {
      if (consumeSuppressedPopState()) return;
      if (forceExitRef.current) {
        forceExitRef.current = false;
        void leaveRef.current(false);
        return;
      }
      if (document.querySelector('.sheet-backdrop')) return;
      const st = stageRef.current;
      const { items: its, currentIndex: ci } = draftRef.current;
      const openItem = its[ci];
      const again = st === 'read' && !!openItem && isReadingAgain(openItem);
      // On the finished practice there is nothing to go back to: it is saved.
      if ((st === 'check' && !allSavedRef.current) || again) {
        setStage('write');
        window.history.pushState({ qsPractice: true }, '');
        return;
      }
      void leaveRef.current(false);
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      leaveHistory();
    };
  }, []);

  useEffect(() => {
    if (stage !== 'check') {
      setSimilars([]);
      return;
    }
    let active = true;
    (async () => {
      try {
        const pairs = await similarAyahs({ surah: range.surah, ayah: currentAyahNum });
        const loaded: Array<{ pair: SimilarAyah; otherWords: WordUnit[] }> = [];
        for (const pair of pairs) {
          const otherWords = await getAyah({ surah: pair.surah, ayah: pair.ayah });
          loaded.push({ pair, otherWords });
        }
        if (active) setSimilars(loaded);
      } catch {
        if (active) setSimilars([]);
      }
    })();
    return () => {
      active = false;
    };
  }, [stage, range.surah, currentAyahNum]);

  const updateCurrentItem = (patch: Partial<DraftAyahItem>) => {
    setItems((prev) => prev.map((item, idx) => (idx === currentIndex ? { ...item, ...patch } : item)));
  };

  const handleSwitchInputMode = (nextMode: PracticeInputMode) => {
    if (nextMode === activeInput) return;
    // Later ayahs with nothing written yet follow the choice, so Next keeps the same way of writing.
    setItems((prev) =>
      prev.map((item, idx) =>
        idx === currentIndex || (idx > currentIndex && isUntouched(item))
          ? { ...item, ...afterOrdering(item, before), inputType: nextMode }
          : item
      )
    );
    void onUpdateSettings({ practiceMode: nextMode });
  };

  const handleRevealHint = () => {
    if (!currentBundle) return;
    const words = currentBundle.words;
    const target = resolveHintTarget(
      currentItem,
      words,
      settings.composeLevel,
      settings.feedbackStyle,
      activeInput
    );
    if (target === null) return;
    const existing = effectiveHintedWords(currentItem, words.length);
    const alreadyHinted = existing.includes(target);
    const nextHinted = alreadyHinted
      ? existing
      : [...existing, target].sort((a, b) => a - b);

    const patch: Partial<DraftAyahItem> = {
      hintedWords: nextHinted,
      hintsUsed: nextHinted.length,
    };
    // The meaning first, the word itself with the next press. Both are one hinted word.
    const meaningOnly = currentItem.meaningHints ?? [];
    patch.meaningHints =
      !alreadyHinted && meanings.of(target)
        ? [...meaningOnly, target]
        : meaningOnly.filter((i) => i !== target);

    if (activeInput === 'letters') {
      const curTyped = currentItem.typedWords && currentItem.typedWords.length > 0
        ? currentItem.typedWords
        : [{ keys: [] }];
      const activeIdx = Math.max(0, Math.min(curTyped.length - 1, currentItem.activeWord ?? 0));
      if (target !== activeIdx) {
        const nextTyped = curTyped.map((w) => ({ keys: [...w.keys] }));
        while (nextTyped.length <= target) {
          nextTyped.push({ keys: [] });
        }
        const parts = partsFor(words, settings.composeLevel);
        let nextPart = currentItem.activePart ?? 0;
        for (let p = 0; p < parts.length; p += 1) {
          if (target >= parts[p]!.fromWord && target < parts[p]!.toWord) {
            nextPart = p;
            break;
          }
        }
        patch.typedWords = nextTyped;
        patch.activeWord = target;
        patch.activePart = nextPart;
      }
      setHintOpenTick((n) => n + 1);
    } else {
      setCueExpanded(true);
    }

    updateCurrentItem(patch);
  };

  const handleOrdering = (ordering: boolean) => {
    const words = currentBundle?.words.length ?? 0;
    updateCurrentItem(
      ordering
        ? // Once all words are in place, doing it again starts afresh.
          { ordering, inputType: 'letters', ...((currentItem.tiles?.length ?? 0) >= words ? { tiles: [], tileMisses: [] } : {}) }
        : afterOrdering(currentItem, before)
    );
    setStage('write');
  };

  const startsWithReading = (item: DraftAyahItem | undefined, known: Before | null = before): boolean =>
    !!item && readFirst && !known?.written.has(item.ayah) && !known?.ordered.has(item.ayah) && !isReadingAgain(item);

  /** Open the ayah to read it again. It counts as help unless the answer was already shown. */
  const handleLook = () => {
    const free = (!before?.written.has(currentItem.ayah) && isUntouched(currentItem)) || !!currentItem.firstResults;
    if (!free) updateCurrentItem({ looks: (currentItem.looks ?? 0) + 1, hideStep: 0, hidePart: 0 });
    else updateCurrentItem({ hideStep: 0, hidePart: 0 });
    setStage('read');
  };

  const handleInkChange = (ink: Ink) => {
    updateCurrentItem({ ink, inputType: 'canvas', results: [] });
  };

  const loadPaperFileObject = async (file: File) => {
    setPaperBusy(true);
    setPaperError(null);
    setPaperNotice(null);
    try {
      const loaded = await loadPaperPhoto(file);
      updateCurrentItem({ inputType: 'paper' });
      setPendingCrop(loaded);
      setStage('write');
    } catch (err) {
      setPaperError(err instanceof Error ? err.message : 'Could not read the selected image.');
    } finally {
      setPaperBusy(false);
    }
  };

  const handlePaperFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await loadPaperFileObject(file);
  };

  const handlePickPaperPhoto = async () => {
    if (isNativeAndroid()) {
      setPaperError(null);
      try {
        const file = await pickPaperPhotoNative();
        if (file) await loadPaperFileObject(file);
      } catch (err) {
        setPaperError(err instanceof Error ? err.message : 'Could not open camera or photo picker.');
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleConfirmCrop = async (corners: CornerPoints, useOriginal: boolean) => {
    if (!pendingCrop) return;
    setPaperBusy(true);
    setPaperError(null);
    setPaperNotice(null);
    try {
      const result = await finalizePaperPhoto(pendingCrop.dataUrl, corners, useOriginal);
      updateCurrentItem({
        inputType: 'paper',
        paperImageDataUrl: result.dataUrl,
      });
      setPendingCrop(null);
      setPaperZoom(1);
      if (result.usedFallback) {
        setPaperNotice('Clean-up looked too dark or blank, so the original photo was kept.');
      } else if (useOriginal) {
        setPaperNotice('Using the original photo.');
      }
    } catch (err) {
      setPaperError(err instanceof Error ? err.message : 'Could not process the photo.');
    } finally {
      setPaperBusy(false);
    }
  };

  const beginAutoDownload = async (): Promise<boolean> => {
    const token = autoTokenRef.current + 1;
    autoTokenRef.current = token;
    setAutoPhase('downloading');
    setAutoProgress(0);
    setAutoMessage(null);
    setAutoSheetOpen(true);
    try {
      const rec = await getRecognizer();
      if (!rec || !(await rec.available())) {
        throw new Error('Automatic check is not available in this browser.');
      }
      await rec.prepare((fraction) => {
        if (autoTokenRef.current === token) setAutoProgress(fraction);
      });
      if (autoTokenRef.current !== token) return false;
      await cacheRecognitionRuntimeModules();
      if (autoTokenRef.current !== token) return false;
      autoReadyRef.current = true;
      setAutoProgress(1);
      setAutoPhase('ready');
      setAutoSheetOpen(false);
      return true;
    } catch (err) {
      if (autoTokenRef.current !== token) return false;
      const msg = err instanceof Error ? err.message : '';
      if (/cancel/i.test(msg)) {
        setAutoPhase('cancelled');
        setAutoMessage('Download cancelled. You can try again or use self-check.');
      } else {
        setAutoPhase('error');
        setAutoMessage(
          'Automatic check could not be set up. Check your connection or storage, or use self-check.'
        );
      }
      setAutoSheetOpen(true);
      return false;
    }
  };

  const handleAcceptAuto = async () => {
    await onUpdateSettings({ handwritingAutoCheck: 'on' });
    const ok = await beginAutoDownload();
    if (ok && pendingCheckRef.current) {
      pendingCheckRef.current = false;
      void performCheck('on');
    }
  };

  const handleCancelAuto = () => {
    autoTokenRef.current += 1;
    autoReadyRef.current = false;
    cancelRecognition();
    setAutoProgress(0);
    setAutoPhase('cancelled');
    setAutoMessage('Download cancelled. You can try again or use self-check.');
  };

  const handleUseSelfCheck = async () => {
    autoTokenRef.current += 1;
    autoReadyRef.current = false;
    cancelRecognition();
    await onUpdateSettings({ handwritingAutoCheck: 'off' });
    setAutoSheetOpen(false);
    if (pendingCheckRef.current) {
      pendingCheckRef.current = false;
      void performCheck('off');
    }
  };

  const handleDeclineAuto = async () => {
    autoTokenRef.current += 1;
    await onUpdateSettings({ handwritingAutoCheck: 'off' });
    setAutoSheetOpen(false);
    if (pendingCheckRef.current) {
      pendingCheckRef.current = false;
      void performCheck('off');
    }
  };

  const handleAutoSheetClose = () => {
    if (autoPhase === 'downloading') {
      handleCancelAuto();
    } else if (autoPhase === 'offer') {
      void handleDeclineAuto();
    } else {
      pendingCheckRef.current = false;
      setAutoSheetOpen(false);
    }
  };

  const writtenWords = (currentItem.typedWords ?? []).filter((w) => w.keys.length > 0).length;

  const handleCheckLetters = () => {
    // Checking after a few words would mark the whole rest wrong, so ask once first.
    const total = currentBundle?.words.length ?? 0;
    if (!currentItem.firstResults && writtenWords < total * 0.75) {
      setEarlyCheckOpen(true);
      return;
    }
    void handleCheck();
  };

  const handleCheck = async () => {
    if (!currentBundle) return;
    const hasInk = !!(currentItem.ink && currentItem.ink.strokes.length > 0);
    if (activeInput === 'canvas' && hasInk && settings.handwritingAutoCheck !== 'off') {
      const status = await getRecognitionCacheStatus();
      if (!status.cached) {
        pendingCheckRef.current = true;
        setAutoPhase('offer');
        setAutoMessage(null);
        setAutoSheetOpen(true);
        return;
      }
      if (settings.handwritingAutoCheck === 'ask') void onUpdateSettings({ handwritingAutoCheck: 'on' });
      void performCheck('on');
      return;
    }
    void performCheck();
  };

  const performCheck = async (overrideAutoMode?: 'on' | 'off') => {
    if (!currentBundle) return;
    const effectiveAutoMode = overrideAutoMode ?? settings.handwritingAutoCheck;
    setChecking(true);
    setHandwritingNotice(null);

    let results: WordResult[] = currentItem.results;

    if (activeInput === 'letters') {
      const evaluation = evaluateLettersAnswer(
        currentItem.typedWords ?? [],
        currentBundle.words,
        settings.composeLevel,
        settings.feedbackStyle === 'guided' ? currentItem.guidedWrongWords : undefined
      );
      results = evaluation.results;
      updateCurrentItem({
        results,
        extraWords: evaluation.extraWords,
        ordering: false,
        ...(currentItem.firstResults
          ? {}
          : { firstResults: results, firstExtraCount: evaluation.extraWords.length }),
      });
    } else if (results.length !== currentBundle.words.length) {
      let autoResults: WordResult[] | null = null;
      let autoFailure = false;
      const hasInk = !!(currentItem.ink && currentItem.ink.strokes.length > 0);
      if (
        activeInput === 'canvas' &&
        hasInk &&
        effectiveAutoMode === 'on'
      ) {
        const cacheStatus = autoReadyRef.current
          ? { cached: true, bytes: null }
          : await getRecognitionCacheStatus();
        if (!cacheStatus.cached) {
          setHandwritingNotice(
            'Automatic check is not downloaded yet. Tap each word to mark it yourself for now.'
          );
        } else {
          autoFailure = true;
          const showTimer = window.setTimeout(() => setAutoShowWorking(true), 300);
          let recognizer: Awaited<ReturnType<typeof getRecognizer>> = null;
          const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T> =>
            new Promise<T>((resolve, reject) => {
              const timer = window.setTimeout(() => reject(new Error('recognition-timeout')), ms);
              promise.then(
                (value) => {
                  window.clearTimeout(timer);
                  resolve(value);
                },
                (err) => {
                  window.clearTimeout(timer);
                  reject(err);
                }
              );
            });
          try {
            recognizer = await getRecognizer();
            if (recognizer && (await recognizer.available())) {
              await cacheRecognitionRuntimeModules();
              await withTimeout(recognizer.prepare(), 20000);
              autoResults = await withTimeout(
                recognizer.check({ ink: currentItem.ink! }, currentBundle.words),
                20000
              );
            }
          } catch {
            autoResults = null;
            try {
              (recognizer as unknown as { cancel?: () => void } | null)?.cancel?.();
            } catch {
              // ignore cancellation errors
            }
          } finally {
            window.clearTimeout(showTimer);
            setAutoShowWorking(false);
          }
        }
      }

      if (autoResults && autoResults.length === currentBundle.words.length) {
        const confirmed = autoResults.filter((r) => r.mark === 'correct').length;
        results = autoResults.map((r) => ({
          ...r,
          mark: r.mark === 'correct' ? ('correct' as const) : null,
          source: 'auto' as const,
        }));
        if (confirmed === 0) {
          setHandwritingNotice(
            'Automatic check could not confirm any word this time. Tap each word to mark it yourself.'
          );
        } else if (confirmed < currentBundle.words.length) {
          setHandwritingNotice(
            `${confirmed} ${confirmed === 1 ? 'word' : 'words'} confirmed automatically. Please check the rest and tap to mark them.`
          );
        }
      } else {
        results = currentBundle.words.map((_, index) => ({
          index,
          mark: null,
          source: 'user',
        }));
        if (autoFailure) {
          setHandwritingNotice(
            'Automatic check could not read this writing. Tap each word to mark it yourself.'
          );
        }
      }
      updateCurrentItem({ results });
    }

    setChecking(false);
    setStage('check');
  };

  const handleToggleWord = (index: number) => {
    const nextResults = currentItem.results.map((r) =>
      r.index === index ? { ...r, mark: nextMark(r.mark), source: 'user' as const } : r
    );
    updateCurrentItem({ results: nextResults });
  };

  const handleSetCheckedMark = (index: number, mark: Mark) => {
    const nextResults = currentItem.results.map((r) => {
      if (r.index !== index) return r;
      const reason =
        mark === 'correct'
          ? undefined
          : mark === 'close'
            ? ('marks' as const)
            : (r as ComposeCheck).reason === 'missing'
              ? ('missing' as const)
              : ('letters' as const);
      return { ...r, mark, reason, source: 'user' as const };
    });
    const firstResults = currentItem.firstResults?.map((r) =>
      r.index === index ? { ...r, mark, source: 'user' as const } : r
    );
    updateCurrentItem({ results: nextResults, ...(firstResults ? { firstResults } : {}) });
    setMarkTarget(null);
  };

  const handleRestAreCorrect = () => {
    const nextResults = currentItem.results.map((r) =>
      r.mark === null ? { ...r, mark: 'correct' as const, source: 'user' as const } : r
    );
    updateCurrentItem({ results: nextResults });
  };

  const undecidedCount = currentItem.results.filter((r) => r.mark === null).length;

  const uncheckedAyahs = useMemo(() => {
    const missing: number[] = [];
    for (const item of items) {
      const b = bundles.get(item.ayah);
      if (
        !b ||
        item.results.length !== b.words.length ||
        item.results.some((r) => r.mark === null)
      ) {
        missing.push(item.ayah);
      }
    }
    return missing;
  }, [items, bundles]);

  const marksByAyah = useMemo<Record<number, Mark[]>>(() => {
    const rec: Record<number, Mark[]> = {};
    for (const item of items) {
      const b = bundles.get(item.ayah);
      const len = b ? b.words.length : item.results.length;
      if (len === 0) continue;
      rec[item.ayah] = Array.from({ length: len }, (_, i) => {
        const res = scoredResults(item).find((r) => r.index === i);
        return res?.mark ?? 'wrong';
      });
      const extraCount = item.firstExtraCount ?? item.extraWords?.length ?? 0;
      for (let e = 0; e < extraCount; e += 1) {
        rec[item.ayah].push('wrong');
      }
    }
    return rec;
  }, [items, bundles]);

  const allMarks = useMemo<Mark[]>(() => {
    const out: Mark[] = [];
    for (let a = range.from; a <= range.to; a += 1) {
      const list = marksByAyah[a];
      if (list) out.push(...list);
    }
    return out;
  }, [range.from, range.to, marksByAyah]);

  const totalHints = useMemo(() => items.reduce((sum, item) => sum + item.hintsUsed + lookCount(item), 0), [items]);

  // An ayah counts from the moment it is written and every word is marked, whatever comes after it.
  useLayoutEffect(() => {
    if (loading || !items.some((i) => isWritten(i) && !i.attemptId)) return;
    const at = Date.now();
    setItems((prev) =>
      prev.map((i, n) => (isWritten(i) && !i.attemptId ? { ...i, attemptId: uid('att'), writtenAt: at + n } : i))
    );
  }, [loading, items]);

  const allWritten = items.every((i) => i.attemptId);
  // The last check of the portion, with every word marked.
  const finished = stage === 'check' && !loading && allWritten && uncheckedAyahs.length === 0;

  /** The written ayahs so far, and when they could come back, soonest first. */
  const comeBack = useMemo(() => {
    if (!before) return null;
    const own = new Set(items.map((i) => i.attemptId));
    const written = items
      .filter((i) => i.attemptId)
      .map((item): WrittenAyah & { item: DraftAyahItem } => {
        const saved = before.attempts.find((a) => a.id === item.attemptId);
        const marked = item.results.length > 0 && item.results.every((r) => r.mark !== null);
        return {
          item,
          ayah: item.ayah,
          at: item.writtenAt ?? saved?.at ?? 0,
          marks: marked
            ? (marksByAyah[item.ayah] ?? [])
            : (savedMarksRef.current.get(item.attemptId!) ?? saved?.marks ?? marksByAyah[item.ayah] ?? []),
          hints: item.hintsUsed,
          looks: lookCount(item),
          proven:
            settings.feedbackStyle === 'memory' &&
            item.inputType === 'letters' &&
            scoredResults(item).every((r) => r.source === 'auto'),
          earlier: !!saved,
        };
      });
    const result = returnOfWritten({
      range,
      written,
      cards: before.cards,
      partId: initialDraft?.partId ?? null,
      attempts: before.attempts.filter((a) => !own.has(a.id)),
      options: { maxGapDays: settings.maxIntervalDays },
    });
    if (!result) return null;
    const picked = finished ? result.times.findIndex((t) => t.rating === pickedTime) : -1;
    const use = result.times[picked === -1 ? result.own : picked]!;
    const at = Math.max(...written.map((w) => w.at));
    return { ...result, written, at, use, picked: picked === -1 ? null : use.rating };
  }, [before, items, marksByAyah, range, initialDraft, pickedTime, finished, settings.feedbackStyle, settings.maxIntervalDays]);

  // Saved as soon as an ayah's result is on the screen, before any tap can come between, so closing
  // the app here loses nothing. A mark or a time changed afterwards replaces what was saved.
  const saveKey = comeBack
    ? JSON.stringify([
        comeBack.written.map((w) => [w.item.attemptId, w.marks, w.hints, w.looks]),
        comeBack.use.cards,
        comeBack.picked,
        allWritten,
      ])
    : null;
  const recordsRef = useRef<WrittenRecord[]>([]);
  useLayoutEffect(() => {
    if (!saveKey || !comeBack || !before || leavingRef.current) return;
    const records = comeBack.written.map(({ item, ayah, at, marks }): WrittenRecord => {
      const own = comeBack.ratings.get(ayah)!;
      return {
        attempt: {
          id: item.attemptId!,
          at,
          range: { surah: range.surah, from: ayah, to: ayah },
          input: item.inputType,
          marks,
          hintsUsed: item.hintsUsed + lookCount(item),
          rating: items.length === 1 ? keptRating(own, comeBack.picked) : own,
        },
        results: scoredResults(item),
        ink: item.ink && item.ink.strokes.length > 0 ? item.ink : null,
      };
    });
    recordsRef.current = records;
    for (const { attempt } of records) savedMarksRef.current.set(attempt.id, attempt.marks);
    for (const { id } of comeBack.use.cards) {
      if (!originalsRef.current.has(id)) {
        originalsRef.current.set(id, before.cards.find((c) => c.id === id) ?? null);
      }
    }
    setPartId(comeBack.partId);
    // From here on a finished practice is no draft. Saving one now would bring it back.
    if (allWritten) skipDraftSaveRef.current = true;
    ownsDraftRef.current = !allWritten;
    const save = {
      written: records,
      cards: comeBack.use.cards,
      originals: new Map(originalsRef.current),
      slot,
      draft: allWritten ? null : { ...draftRef.current, partId: comeBack.partId },
    };
    const result = allWritten ? { rating: comeBack.use.rating, due: comeBack.use.due } : null;
    saveQueueRef.current = saveQueueRef.current.then(async () => {
      try {
        await saveWritten(save);
        for (const { attempt } of records) savedIdsRef.current.add(attempt.id);
        allSavedRef.current = result;
        setSaveError(null);
      } catch (err) {
        if (!allSavedRef.current) skipDraftSaveRef.current = false;
        setSaveError(err instanceof Error ? err.message : 'Check the free space on this device.');
      }
    });
  }, [saveKey, saveTry]);

  // All words of a new ayah in their place: it is started, and the next step is writing it.
  useEffect(() => {
    if (!before || !currentBundle || !currentItem.ordering) return;
    const { ayah, tiles, tileMisses } = currentItem;
    const words = currentBundle.words.length;
    if ((tiles?.length ?? 0) < words || before.written.has(ayah) || before.ordered.has(ayah) || orderedRef.current.has(ayah)) return;
    orderedRef.current.add(ayah);
    void noteOrdered({
      id: uid('order'),
      at: Date.now(),
      range: { surah: range.surah, from: ayah, to: ayah },
      input: 'words',
      marks: orderResults(words, tileMisses).map((r) => r.mark ?? 'wrong'),
      hintsUsed: 0,
      rating: 'hard',
    }).catch(() => orderedRef.current.delete(ayah));
  }, [before, currentBundle, currentItem, range.surah]);

  /** Leave the practice once, after any running save. A finished one is reported as finished. */
  const leave = async (goOn: boolean) => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    await saveQueueRef.current;
    const saved = allSavedRef.current;
    if (saved) {
      onComplete(range, saved.rating === 'again', saved.due, goOn);
    } else if (goOn) {
      leavingRef.current = false; // not saved: stay, with the message
    } else {
      onExit();
    }
  };
  const leaveRef = useRef(leave);
  leaveRef.current = leave;

  const weakSuggestions = useMemo(() => {
    const portion = comeBack?.use.cards[0];
    if (!finished || !portion) return [];
    // Only worth saying when one or two ayahs stand out from the rest.
    const weak = splitWeakAyahs({ ...portion, range }, marksByAyah).filter((s) => s.score < 0.85);
    return weak.length <= 2 && weak.length * 2 <= items.length ? weak : [];
  }, [finished, comeBack, range, marksByAyah, items.length]);

  // Explain each wrong word from the very letters the check compared it with.
  const diffHintsByIndex = useMemo(() => {
    const map = new Map<number, WordDiffHint>();
    if (stage !== 'check' || activeInput !== 'letters' || !currentBundle) return map;
    const nonEmpty = (currentItem.typedWords ?? []).filter((w) => w.keys.length > 0);
    for (const res of currentItem.results as ComposeCheck[]) {
      const word = currentBundle.words[res.index];
      if (!word || !res.typed || res.mark === 'correct' || res.reason === 'swapped') continue;
      const keys = res.typed.flatMap((t) => nonEmpty[t]?.keys ?? []);
      const hint = describeWordDifference(
        keys,
        word,
        settings.composeLevel,
        settings.cueLang === 'bn' ? 'bn' : 'en'
      );
      if (hint) map.set(res.index, hint);
    }
    return map;
  }, [
    stage,
    activeInput,
    currentBundle,
    currentItem.typedWords,
    currentItem.results,
    settings.composeLevel,
    settings.cueLang,
  ]);

  /** The first word that was typed with a full alif for a small one, while the note about it is still new. */
  const smallAlifWord = useMemo(() => {
    if (settings.composeLevel !== 'letters' || settings.hasSeenSmallAlifTip) return undefined;
    if (stage !== 'check' || activeInput !== 'letters' || !currentBundle) return undefined;
    const nonEmpty = (currentItem.typedWords ?? []).filter((w) => w.keys.length > 0);
    return currentBundle.words.find((word, index) => {
      const res = (currentItem.results as ComposeCheck[]).find((r) => r.index === index);
      if (!res?.typed || res.mark !== 'correct') return false;
      return wroteSmallAlifInFull(res.typed.flatMap((t) => nonEmpty[t]?.keys ?? []), word);
    });
  }, [
    stage,
    activeInput,
    currentBundle,
    currentItem.typedWords,
    currentItem.results,
    settings.composeLevel,
    settings.hasSeenSmallAlifTip,
  ]);

  const closeSmallAlifTip = () => {
    setSmallAlifTipClosedAt(currentIndex);
    void onUpdateSettings({ hasSeenSmallAlifTip: true });
  };

  const handleSplitWeakAyah = async (ayahNum: number) => {
    try {
      const existing = await db.cards
        .filter((c) => c.range.surah === range.surah && c.range.from === ayahNum && c.range.to === ayahNum)
        .first();
      if (!existing) {
        const alone = { surah: range.surah, from: ayahNum, to: ayahNum };
        await db.cards.put(newCard(alone, Date.now(), { maxGapDays: settings.maxIntervalDays }));
      }
      setSplitDone((prev) => new Set(prev).add(ayahNum));
    } catch {
      // The offer stays, to be tapped again.
    }
  };

  /** The next ayah that is not written yet: after this one, or an earlier one that was left out. */
  const nextIndex = useMemo(() => {
    const after = items.findIndex((it, i) => i > currentIndex && !it.attemptId);
    return after !== -1 ? after : items.findIndex((it, i) => i !== currentIndex && !it.attemptId);
  }, [items, currentIndex]);

  const handleAdvanceFromCheck = () => {
    const next = items[nextIndex];
    if (!next) {
      void leave(true);
      return;
    }
    setCurrentIndex(nextIndex);
    // Older unfinished work may hold an ayah whose words were not all marked.
    setStage(next.results.length > 0 ? 'check' : startsWithReading(next) ? 'read' : 'write');
    setCueExpanded(false);
  };

  const handleDiscard = async () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    skipDraftSaveRef.current = true;
    await saveQueueRef.current;
    try {
      // Ayahs written when this practice was open before stay.
      const written = recordsRef.current.filter((w) => !before?.attempts.some((a) => a.id === w.attempt.id));
      if (written.length > 0) await removeWritten({ written, originals: originalsRef.current, slot });
      else await clearDraft(slot);
    } catch {}
    onExit();
  };

  if (loading || !currentBundle) {
    return (
      <div className="practice-screen" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <p className="muted" style={{ margin: 0, fontSize: '0.875rem' }}>
          Loading {portionName(surahs, range)}...
        </p>
      </div>
    );
  }

  const ayahName = (surah: number, ayah: number) => portionName(surahs, { surah, from: ayah, to: ayah });
  const prevTailWords =
    mode === 'joining' && currentBundle.prevWords ? currentBundle.prevWords.slice(-3) : [];
  const prevTailText = prevTailWords.length > 0 ? prevTailWords.map((w) => wordHafs(w)).join(' ') : undefined;
  const joiningNote =
    mode === 'joining' && range.surah === 1 && currentItem.ayah === 1
      ? 'No ayah comes before this one. Practise it from memory.'
      : undefined;

  const currentHintedIndices = effectiveHintedWords(currentItem, currentBundle.words.length);
  const currentHintCount = currentHintedIndices.length;
  const currentHintTarget = resolveHintTarget(
    currentItem,
    currentBundle.words,
    settings.composeLevel,
    settings.feedbackStyle,
    activeInput
  );
  /** Of these only the meaning was shown so far. */
  const meaningHints = currentItem.meaningHints ?? [];
  const nextHintIsWord =
    currentHintTarget !== null &&
    (currentHintedIndices.includes(currentHintTarget) || !meanings.of(currentHintTarget));
  const hintedMeaning = meaningHints.map((i) => meanings.of(i)?.text).find((text) => text !== undefined);
  const hintedWords = currentHintedIndices
    .filter((idx) => !meaningHints.includes(idx))
    .map((idx) => currentBundle.words[idx])
    .filter((w): w is WordUnit => !!w);
  const ayahHasAutoSigns = currentBundle.words.some((w) => hasAutoAttachedSigns(wordHafs(w)));
  const enDisplay = currentBundle.en ? cleanCueDisplayText(currentBundle.en.text) : '';
  const bnDisplay = currentBundle.bn ? cleanCueDisplayText(currentBundle.bn.text) : '';

  const renderSimilarPair = (entry: { pair: SimilarAyah; otherWords: WordUnit[] }, idx: number) => {
    const diff = diffWordUnits(currentBundle.words, entry.otherWords);
    return (
      <div key={`${entry.pair.surah}:${entry.pair.ayah}-${idx}`} className="mutashabihat-grid">
        <div className="stack-xs">
          <div className="muted tabular" style={{ fontSize: '0.75rem' }}>
            {ayahName(range.surah, currentItem.ayah)} (this one)
          </div>
          <div className="ar-text mutashabihat-text">
            {diff.a.map((tok, wi) => (
              <span key={wi} className={tok.changed ? 'diff-word' : ''}>
                {tok.u}{' '}
              </span>
            ))}
          </div>
        </div>
        <div className="stack-xs">
          <div className="muted tabular" style={{ fontSize: '0.75rem' }}>
            {ayahName(entry.pair.surah, entry.pair.ayah)}
          </div>
          <div className="ar-text mutashabihat-text">
            {diff.b.map((tok, wi) => (
              <span key={wi} className={tok.changed ? 'diff-word' : ''}>
                {tok.u}{' '}
              </span>
            ))}
          </div>
        </div>
      </div>
    );
  };

  // Only where the ayah is on the screen anyway. While writing, it would give the answer away.
  const player = (owner: string) => (
    <AyahPlayer
      owner={owner}
      ayah={{ surah: range.surah, ayah: currentItem.ayah }}
      surahs={surahs}
      settings={settings}
      onChange={(patch) => void onUpdateSettings(patch)}
    />
  );

  const ordering = !!currentItem.ordering && activeInput === 'letters' && canOrder(currentItem, currentBundle.words);

  // The reading step: one button that makes it a little harder each time.
  const parts = hideParts(currentBundle.words);
  const hidePart = Math.min(currentItem.hidePart ?? 0, parts.length - 1);
  const partSize = parts[hidePart]!.to - parts[hidePart]!.from;
  const steps = hideSteps(partSize, parts.length > 1);
  const hideStep = Math.min(currentItem.hideStep ?? 0, steps);
  const showPart = (part: number, step: number) => {
    updateCurrentItem({ hidePart: part, hideStep: step });
    if (part !== hidePart || (parts.length > 1 && hideStep === 0)) window.scrollTo({ top: 0, behavior: 'instant' });
  };
  const easier =
    steps === 0 || isReadingAgain(currentItem)
      ? null
      : hideStep < steps
        ? { label: hideStep === 0 ? 'Hide words' : 'Hide more', act: () => showPart(hidePart, hideStep + 1) }
        : hidePart < parts.length - 1
          ? { label: 'Next part', act: () => showPart(hidePart + 1, 0) }
          : ordering || !canOrder(currentItem, currentBundle.words)
            ? null
            : { label: 'Put in order', act: () => handleOrdering(true) };

  const correctCount = currentItem.results.filter((r) => r.mark === 'correct').length;
  const extraWords = currentItem.extraWords ?? [];
  const allCorrect =
    currentItem.results.length === currentBundle.words.length &&
    extraWords.length === 0 &&
    correctCount === currentBundle.words.length;
  const nonCorrectResults = currentItem.results.filter((r) => r.mark !== 'correct');
  const renderedSwapPairs = new Set<string>();

  const meaningLine = (index: number) => {
    const meaning = meanings.of(index);
    return meaning ? (
      <span className="check-meaning" lang={settings.cueLang} dir="auto" translate="no" data-testid={`check-meaning-${index}`}>
        {meaning.text}
      </span>
    ) : null;
  };
  // Handwriting and photos: a tap on a word changes its mark, so the meanings have a place of their own.
  const missedWithMeaning = currentItem.results.filter(
    (r) => (r.mark === 'wrong' || r.mark === 'close') && meanings.of(r.index)
  );
  const showWordTip =
    !currentItem.looks &&
    (!settings.hasSeenWordMeaningTip || wordTipKeptAt === currentIndex) &&
    (meanings.list !== null || meanings.status === 'loading');

  const nextItem = items[nextIndex];
  const nextButton = (
    <button
      type="button"
      className="btn btn-primary"
      onClick={handleAdvanceFromCheck}
      disabled={currentItem.results.length === 0 || undecidedCount > 0}
      data-testid="check-next-btn"
    >
      <span>
        {nextItem
          ? nextIndex > currentIndex
            ? 'Next ayah'
            : `${nextItem.results.length > 0 ? 'Mark' : 'Write'} ayah ${nextItem.ayah}`
          : planMore
            ? 'Continue'
            : 'Done'}
      </span>
      <ArrowRight size={16} strokeWidth={1.6} aria-hidden="true" />
    </button>
  );

  const closingText = () => {
    if (!before || !comeBack) return '';
    const went = items.map((i) => ({
      ayah: i.ayah,
      went: comeBack.ratings.get(i.ayah) === 'again' ? ('again' as const) : before.learned.has(i.ayah) ? ('kept' as const) : ('new' as const),
    }));
    const when = `Comes back ${whenInWords(comeBack.use.due, comeBack.at)}`;
    return `${achievedText(went)}. ${when}${comeBack.within ? `, with ${ayahsText(comeBack.within)}` : ''}`;
  };
  const surahTotal = surahs.find((x) => x.n === range.surah)?.ayahs ?? 0;
  /** This practice made the last ayah of the surah learned. */
  const surahLearned =
    !!before &&
    !!comeBack &&
    before.learned.size < surahTotal &&
    new Set([...before.learned, ...[...comeBack.ratings].filter(([, went]) => went !== 'again').map(([ayah]) => ayah)]).size === surahTotal;
  const closing = finished && comeBack && (
    <div className="closing" data-testid="closing">
      {surahLearned && (
        <p className="closing-joy" data-testid="surah-learned">
          You have learned all of {surahName(surahs, range.surah)}. Alhamdulillah.
        </p>
      )}
      {weakSuggestions.map((s) => (
        <div key={s.ayah} className="closing-line" data-testid={`weak-ayah-${s.ayah}`}>
          <span>Ayah {s.ayah} was harder than the rest.</span>
          {splitDone.has(s.ayah) ? (
            <span className="muted">Added</span>
          ) : (
            <button type="button" className="text-btn" onClick={() => handleSplitWeakAyah(s.ayah)}>
              Revise it alone too
            </button>
          )}
        </div>
      ))}
      {saveError ? (
        <div className="closing-line" role="alert" data-testid="save-error">
          <span>Not saved yet. {saveError}</span>
          <button type="button" className="text-btn" onClick={() => setSaveTry((n) => n + 1)}>
            Try again
          </button>
        </div>
      ) : (
        <div className="closing-line is-main">
          <span role="status" data-testid="closing-line">
            {closingText()}
          </span>
          <button type="button" className="text-btn" onClick={() => setChangeOpen(true)} data-testid="change-time-btn">
            Change
          </button>
        </div>
      )}
    </div>
  );

  const timeLabel = (t: ReturnChoice, i: number, own: number, at: number) => {
    const when = t.due - at < 60_000 ? 'right away' : whenInWords(t.due, at);
    return i === own ? when[0]!.toUpperCase() + when.slice(1) : `${i < own ? 'Sooner' : 'Later'}: ${when}`;
  };

  return (
    <div className="practice-screen">
      {/* ONE slim top bar */}
      <header className="practice-topbar">
        <div className="practice-topbar-left">
          <button
            type="button"
            className="btn btn-quiet btn-sm practice-home-btn"
            data-testid="practice-home-btn"
            onClick={() => {
              if (window.history.state?.qsPractice) {
                forceExitRef.current = true;
                window.history.back();
              } else {
                void leave(false);
              }
            }}
            aria-label={`Back to ${backTo === 'Home' ? 'home' : backTo}`}
          >
            <ArrowLeft size={17} strokeWidth={1.6} aria-hidden="true" />
            <span>{backTo === 'Home' ? 'Home' : 'Back'}</span>
          </button>
          {/* One line where there is room, two on a phone. */}
          <div className="practice-ref tabular" data-testid="practice-ref">
            <span className="practice-ref-surah">
              {surahName(surahs, range.surah)}
              <span className="practice-ref-comma">, </span>
            </span>
            <span className="practice-ref-ayahs">
              {ayahsText(range)}
              {items.length > 1 && (
                <span className="practice-progress-meta" aria-label={`${currentIndex + 1} of ${items.length}`}>
                  {currentIndex + 1}/{items.length}
                </span>
              )}
            </span>
          </div>
        </div>

        <div className="practice-topbar-right">
          {(stage === 'write' || stage === 'cue') && (
            <button
              type="button"
              className="tool-btn tool-btn-labelled"
              onClick={handleLook}
              aria-label="Read the ayah again"
              data-testid="look-btn"
            >
              <BookOpen size={16} strokeWidth={1.6} aria-hidden="true" />
              <span>Read</span>
            </button>
          )}
          {(stage === 'write' || stage === 'cue') && !ordering && (
            <button
              type="button"
              className="tool-btn tool-btn-labelled"
              onClick={handleRevealHint}
              disabled={currentHintTarget === null}
              aria-label={
                currentHintTarget === null
                  ? `No hint words left (${currentHintCount} used)`
                  : `${nextHintIsWord ? 'Show' : 'Show the meaning of'} word ${currentHintTarget + 1} (${currentHintCount} used)`
              }
              data-testid="hint-btn"
            >
              <HelpCircle size={16} strokeWidth={1.6} aria-hidden="true" />
              <span>Hint</span>
              {currentHintCount > 0 && (
                <span className="tabular" style={{ fontSize: '0.75rem' }}>
                  {currentHintCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            className="tool-btn tool-btn-labelled practice-options-btn"
            onClick={() => setOptionsOpen(true)}
            aria-label="Practice options"
            data-testid="practice-options-btn"
          >
            <SlidersHorizontal size={16} strokeWidth={1.6} aria-hidden="true" />
            <span>Options</span>
          </button>
        </div>
      </header>

      {planNote && (
        <p className="practice-plan-note" data-testid="plan-note">
          {planNote}
        </p>
      )}

      {(stage === 'write' || stage === 'cue') && (
        <div className="practice-method-bar" role="radiogroup" aria-label="How to write" data-testid="method-switch">
          {([
            { id: 'letters', label: 'Letters', Icon: Keyboard },
            { id: 'canvas', label: 'Handwriting', Icon: PenTool },
            { id: 'paper', label: 'Paper photo', Icon: Camera },
          ] as const).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className={`method-switch-btn ${activeInput === id ? 'is-active' : ''}`}
              aria-pressed={activeInput === id}
              data-testid={`switch-mode-${id}`}
              onClick={() => handleSwitchInputMode(id)}
            >
              <Icon size={15} strokeWidth={1.6} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handlePaperFile}
        hidden
        data-testid="paper-file-input"
      />

      {/* Practice Options Sheet */}
      <BottomSheet
        open={optionsOpen}
        title="Practice options"
        onClose={() => setOptionsOpen(false)}
        testId="practice-options-sheet"
      >
        {activeInput !== 'letters' && (
          <p className="sheet-option-desc" style={{ margin: 0 }}>
            Marks level and feedback style apply to Letters.
          </p>
        )}

        {stage === 'write' && activeInput === 'letters' && canOrder(currentItem, currentBundle.words) && (
          <div className="sheet-option-group">
            <span className="settings-group-title">This ayah</span>
            <div className="sheet-option-list" role="radiogroup" aria-label="How to answer this ayah">
              {([
                { id: false, label: 'Write it with letters', desc: 'Only writing makes an ayah learned' },
                { id: true, label: 'Put the words in order', desc: 'A step before you write it' },
              ]).map((opt) => (
                <button
                  key={String(opt.id)}
                  type="button"
                  className={`sheet-option-btn ${ordering === opt.id ? 'is-active' : ''}`}
                  aria-pressed={ordering === opt.id}
                  data-testid={`opt-answer-${opt.id ? 'order' : 'letters'}`}
                  onClick={() => ordering !== opt.id && handleOrdering(opt.id)}
                >
                  <div className="stack-xs">
                    <span className="sheet-option-title">{opt.label}</span>
                    <span className="sheet-option-desc">{opt.desc}</span>
                  </div>
                  {ordering === opt.id && <Check size={16} strokeWidth={2} color="var(--accent-deep)" />}
                </button>
              ))}
            </div>
          </div>
        )}

          <div className="sheet-option-group">
            <span className="settings-group-title">Marks level</span>
            <div className="sheet-option-list" role="radiogroup" aria-label="Keyboard level">
              {([
                { id: 'letters', label: 'Letters only', desc: 'You type the letters; marks fill in when right' },
                { id: 'full', label: 'Letters and marks', desc: 'You place the vowel marks too' },
              ] as Array<{ id: ComposeLevel; label: string; desc: string }>).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`sheet-option-btn ${settings.composeLevel === opt.id ? 'is-active' : ''}`}
                  aria-pressed={settings.composeLevel === opt.id}
                  data-testid={`opt-level-${opt.id}`}
                  onClick={() => void onUpdateSettings({ composeLevel: opt.id })}
                >
                  <div className="stack-xs">
                    <span className="sheet-option-title">{opt.label}</span>
                    <span className="sheet-option-desc">{opt.desc}</span>
                  </div>
                  {settings.composeLevel === opt.id && <Check size={16} strokeWidth={2} color="var(--accent-deep)" />}
                </button>
              ))}
            </div>
          </div>

          <div className="sheet-option-group">
            <span className="settings-group-title">New ayahs</span>
            <div className="sheet-option-list" role="radiogroup" aria-label="New ayahs">
              {([
                { id: true, label: 'Read first', desc: 'See a new ayah before you write it' },
                { id: false, label: 'I know them already', desc: 'Start writing from memory at once' },
              ]).map((opt) => (
                <button
                  key={String(opt.id)}
                  type="button"
                  className={`sheet-option-btn ${readFirst === opt.id ? 'is-active' : ''}`}
                  aria-pressed={readFirst === opt.id}
                  data-testid={`opt-read-${opt.id ? 'first' : 'memory'}`}
                  onClick={() => {
                    setPlanReads(false);
                    void onUpdateSettings({ readFirst: opt.id });
                  }}
                >
                  <div className="stack-xs">
                    <span className="sheet-option-title">{opt.label}</span>
                    <span className="sheet-option-desc">{opt.desc}</span>
                  </div>
                  {readFirst === opt.id && <Check size={16} strokeWidth={2} color="var(--accent-deep)" />}
                </button>
              ))}
            </div>
          </div>

          <div className="sheet-option-group">
            <span className="settings-group-title">Feedback style</span>
            <div className="sheet-option-list" role="radiogroup" aria-label="Feedback style">
              {([
                { id: 'memory', label: 'From memory', desc: 'Nothing is checked until you press Check' },
                { id: 'guided', label: 'Guided', desc: 'Each finished word is checked right away' },
              ] as Array<{ id: FeedbackStyle; label: string; desc: string }>).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`sheet-option-btn ${settings.feedbackStyle === opt.id ? 'is-active' : ''}`}
                  aria-pressed={settings.feedbackStyle === opt.id}
                  data-testid={`opt-feedback-${opt.id}`}
                  onClick={() => void onUpdateSettings({ feedbackStyle: opt.id })}
                >
                  <div className="stack-xs">
                    <span className="sheet-option-title">{opt.label}</span>
                    <span className="sheet-option-desc">{opt.desc}</span>
                  </div>
                  {settings.feedbackStyle === opt.id && <Check size={16} strokeWidth={2} color="var(--accent-deep)" />}
                </button>
              ))}
            </div>
          </div>
      </BottomSheet>

      {/* Read stage: a new ayah is read first, then hidden and written */}
      {stage === 'read' && (
        <section className="read-stage" aria-label="Read the ayah" data-testid="read-stage">
          <div className="read-scroll">
            {(hideStep === 0 || parts.length === 1) && (
              <div className={`meaning-switch ${hideStep > 0 ? 'is-away' : ''}`} data-testid="meaning-switch-row">
                <label>
                  <input
                    type="checkbox"
                    role="switch"
                    className="qs-switch"
                    checked={settings.wordMeanings}
                    onChange={(e) => void onUpdateSettings({ wordMeanings: e.target.checked })}
                    data-testid="meaning-switch"
                  />
                  <span>Word meanings</span>
                </label>
                {settings.wordMeanings && !meanings.list && (
                  <span className="meaning-switch-note" role="status" data-testid="meaning-switch-note">
                    {meanings.status === 'ready' ? 'There are none for this ayah.' : withoutMeaning(meanings.status)}
                  </span>
                )}
              </div>
            )}
            {hideStep > 0 || hidePart > 0 ? (
              <p className="read-tip">
                {meanings.list ? 'Tap a blank for a clue.' : 'Tap a blank to see it.'}
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => updateCurrentItem({ hideStep: 0, hidePart: 0 })}
                  data-testid="show-all-btn"
                >
                  Show all
                </button>
              </p>
            ) : showWordTip ? (
              <WordMeaningTip
                onDismiss={() => {
                  setWordTipKeptAt(null);
                  void onUpdateSettings({ hasSeenWordMeaningTip: true });
                }}
              />
            ) : (
              <p className="read-tip">
                {currentItem.looks ? 'Looking counts as a hint.' : 'Read it until you can say it without looking.'}
              </p>
            )}
            {prevTailText && (
              <div className="stack-xs read-prev">
                <span className="muted" style={{ fontSize: '0.75rem' }}>{currentBundle.prevLabel}</span>
                <div className="ar-text" dir="rtl" lang="ar">{prevTailText}</div>
              </div>
            )}
            <ReadingAyah
              words={currentBundle.words}
              parts={parts}
              step={hideStep}
              part={hidePart}
              onPart={(part) => showPart(part, 0)}
              meanings={meanings}
              lang={settings.cueLang}
              showMeanings={settings.wordMeanings}
              onWordTap={() => {
                if (settings.hasSeenWordMeaningTip) return;
                setWordTipKeptAt(currentIndex);
                void onUpdateSettings({ hasSeenWordMeaningTip: true });
              }}
              onRetryMeanings={() => void askForMeanings({ surah: range.surah, ayah: currentItem.ayah }, settings.cueLang)}
            />
            {(parts.length === 1 || hideStep + hidePart === 0) && (settings.cueLang === 'bn' ? bnDisplay : enDisplay) && (
              <p className="read-translation" lang={settings.cueLang}>
                {settings.cueLang === 'bn' ? bnDisplay : enDisplay}
              </p>
            )}
          </div>
          <div className="read-bar">
            {player('read')}
            <div className="read-actions">
              {easier && (
                <button type="button" className="btn" onClick={easier.act} data-testid="hide-more-btn">
                  {easier.label}
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setStage('write')}
                data-testid="hide-and-write-btn"
              >
                {isReadingAgain(currentItem) ? 'Continue' : ordering ? 'Put in order' : 'Write'}
              </button>
            </div>
          </div>
        </section>
      )}

      {(stage === 'write' || stage === 'cue') && ordering && (
        <WordOrder
          key={currentItem.ayah}
          words={currentBundle.words}
          seed={range.surah * 1000 + currentItem.ayah}
          cue={settings.cueLang === 'bn' ? bnDisplay : enDisplay}
          cueLang={settings.cueLang}
          prevLabel={currentBundle.prevLabel}
          prevTailText={prevTailText}
          haptics={settings.haptics}
          tiles={currentItem.tiles}
          misses={currentItem.tileMisses}
          onChange={(update) =>
            setItems((prev) =>
              prev.map((item, idx) =>
                idx === currentIndex ? { ...item, ...update(item.tiles ?? [], item.tileMisses ?? []) } : item
              )
            )
          }
          onUseLetters={() => handleOrdering(false)}
        />
      )}

      {/* Write stage: Letters (default) */}
      {(stage === 'write' || stage === 'cue') && activeInput === 'letters' && !ordering && (
        <LettersPractice
          words={currentBundle.words}
          enCue={enDisplay}
          bnCue={bnDisplay}
          cueLang={settings.cueLang}
          level={settings.composeLevel}
          feedbackStyle={settings.feedbackStyle}
          haptics={settings.haptics}
          hintedWords={currentHintedIndices}
          meaningHints={meaningHints}
          meaningOf={(index) => meanings.of(index)?.text}
          hintOpenTick={hintOpenTick}
          typedWords={currentItem.typedWords ?? [{ keys: [] }]}
          activeWord={currentItem.activeWord ?? 0}
          activePart={currentItem.activePart ?? 0}
          guidedWrongWords={currentItem.guidedWrongWords ?? []}
          hasSeenAutoSignsTip={settings.hasSeenAutoSignsTip || smallAlifTipClosedAt === currentIndex}
          hasSeenFullAutoMarksTip={settings.hasSeenFullAutoMarksTip}
          hasSeenSmallAlifTip={settings.hasSeenSmallAlifTip}
          onDismissSmallAlifTip={closeSmallAlifTip}
          onDismissAutoSignsTip={() => void onUpdateSettings({ hasSeenAutoSignsTip: true })}
          onEnableFullLevel={() =>
            void onUpdateSettings({ composeLevel: 'full', hasSeenAutoSignsTip: true })
          }
          onDismissFullAutoMarksTip={() => void onUpdateSettings({ hasSeenFullAutoMarksTip: true })}
          onChange={(patch) => {
            if (typeof patch === 'function') {
              setItems((prev) =>
                prev.map((item, idx) => {
                  if (idx !== currentIndex) return item;
                  const next = patch({
                    typedWords: item.typedWords ?? [{ keys: [] }],
                    activeWord: item.activeWord ?? 0,
                    activePart: item.activePart ?? 0,
                    guidedWrongWords: item.guidedWrongWords ?? [],
                  });
                  return { ...item, ...next };
                })
              );
            } else {
              updateCurrentItem(patch);
            }
          }}
          onCheck={handleCheckLetters}
          onOrder={canOrder(currentItem, currentBundle.words) ? () => handleOrdering(true) : undefined}
          prevLabel={currentBundle.prevLabel}
          prevTailText={prevTailText}
          joiningNote={joiningNote}
        />
      )}

      {/* Write stage: Handwriting / Paper photo */}
      {(stage === 'write' || stage === 'cue') && activeInput !== 'letters' && (
        <div className="write-nonletters-layout">
          <div className="write-side-col">
            <button
              type="button"
              className={`cue-group write-cue-compact ${cueExpanded ? '' : 'is-collapsed'}`}
              onClick={() => setCueExpanded((v) => !v)}
              aria-expanded={cueExpanded}
            >
              <span className="write-cue-text">
                {settings.cueLang === 'en' && enDisplay ? enDisplay : ''}
                {settings.cueLang === 'bn' && bnDisplay ? bnDisplay : ''}
              </span>
              <span className="cue-expand-hint" style={{ flexShrink: 0 }}>
                {cueExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                {cueExpanded ? 'Less' : 'Full cue'}
              </span>
            </button>

            {cueExpanded && joiningNote && (
              <p className="muted" style={{ margin: 0, fontSize: '0.8125rem' }}>{joiningNote}</p>
            )}

            {(hintedWords.length > 0 || hintedMeaning !== undefined) && (
              <div
                className="compose-hint-strip is-inline"
                role="status"
                aria-live="polite"
                data-testid="nonletters-hint-strip"
              >
                <span className="compose-hint-label">Hint</span>
                {hintedWords.length > 0 && (
                  <span className="compose-hint-text" dir="rtl" lang="ar">
                    {hintedWords.map((w) => wordHafs(w)).join(' ')}
                  </span>
                )}
                {hintedMeaning !== undefined && (
                  <span className="compose-hint-meaning">
                    <span lang={settings.cueLang} dir="auto" translate="no" data-testid="hint-meaning">
                      {hintedMeaning}
                    </span>
                    <span className="compose-hint-more">Press Hint again for the word</span>
                  </span>
                )}
              </div>
            )}

            {prevTailText && (
              <div className="stack-xs" style={{ alignItems: 'center' }}>
                <span className="muted" style={{ fontSize: '0.75rem' }}>{currentBundle.prevLabel}</span>
                <div className="ar-text" style={{ fontSize: '1.5rem', opacity: 0.72 }}>{prevTailText}</div>
              </div>
            )}

            {activeInput === 'canvas' && (
              <p className="write-inline-tip" data-testid="handwriting-tip">
                {settings.inputMode === 'stylus-only'
                  ? 'Write with your stylus. Your finger scrolls.'
                  : 'Write with your finger or a stylus. Two fingers scroll.'}
              </p>
            )}

            {activeInput === 'paper' && !settings.hasSeenPaperTip && (
              <div className="context-tip" role="status" data-testid="paper-tip">
                <span>
                  Photo your page. You mark each word yourself after Check.
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-quiet"
                  onClick={() => void onUpdateSettings({ hasSeenPaperTip: true })}
                >
                  Got it
                </button>
              </div>
            )}

            {activeInput === 'paper' && settings.hasSeenPaperTip && (
              <p className="write-inline-tip">
                Paper photos are marked by you after Check.
              </p>
            )}

            {paperError && <div className="notice notice-warn" role="alert">{paperError}</div>}
            {paperNotice && <div className="notice" role="status">{paperNotice}</div>}
          </div>

          <div className="write-main-col">
            {activeInput === 'paper' && pendingCrop ? (
              <PaperCropEditor
                source={pendingCrop}
                busy={paperBusy}
                onConfirm={handleConfirmCrop}
                onCancel={() => setPendingCrop(null)}
              />
            ) : activeInput === 'paper' && currentItem.paperImageDataUrl ? (
              <div className="stack-sm">
                <div className="row-between">
                  <div className="row">
                    <Camera size={16} strokeWidth={1.6} aria-hidden="true" />
                    <span style={{ fontSize: '0.875rem', fontWeight: 500 }}>Paper photo ready</span>
                  </div>
                  <button type="button" className="btn btn-sm" onClick={() => void handlePickPaperPhoto()}>
                    Replace
                  </button>
                </div>
                <img
                  src={currentItem.paperImageDataUrl}
                  alt="Cleaned photo of your handwritten ayah"
                  className="paper-preview-img"
                />
              </div>
            ) : activeInput === 'paper' ? (
              <div className="notice paper-empty-card">
                <Camera size={24} strokeWidth={1.5} aria-hidden="true" />
                <span>Choose or take a photo of your handwritten page.</span>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handlePickPaperPhoto()}
                  disabled={paperBusy}
                >
                  <Upload size={15} strokeWidth={1.6} aria-hidden="true" />
                  <span>{paperBusy ? 'Loading...' : 'Choose photo'}</span>
                </button>
              </div>
            ) : (
              <LawhCanvas
                ink={currentItem.ink}
                onChange={handleInkChange}
                lineHeight={settings.lineHeight}
                inputMode={settings.inputMode}
                hero
                label={`Writing tablet for ${ayahName(range.surah, currentItem.ayah)}`}
              />
            )}

            {!(activeInput === 'paper' && pendingCrop) && (
              <div className="write-check-bar">
                <button
                  type="button"
                  className="btn btn-primary write-check-btn"
                  onClick={handleCheck}
                  disabled={
                    checking ||
                    autoPhase === 'downloading' ||
                    (activeInput === 'canvas' && !(currentItem.ink && currentItem.ink.strokes.length > 0)) ||
                    (activeInput === 'paper' && !currentItem.paperImageDataUrl)
                  }
                  data-testid="check-writing-btn"
                >
                  <Check size={16} strokeWidth={1.8} aria-hidden="true" />
                  <span>
                    {checking && (activeInput !== 'canvas' || autoShowWorking)
                      ? 'Checking…'
                      : 'Check'}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Check stage: Letters automatic checking (running Arabic ayah + non-correct breakdown) */}
      {stage === 'check' && activeInput === 'letters' && (
        <div className="check-stage" data-testid="letters-check-results">
          <div className="check-scroll">
            <div className={`check-status-line ${allCorrect ? 'is-perfect' : ''}`} data-testid="check-status">
              {allCorrect ? (
                <>
                  <span className="check-perfect-icon" aria-hidden="true">
                    <Check size={20} strokeWidth={2} />
                  </span>
                  <span>Every word right</span>
                </>
              ) : (
                <span className="tabular">
                  {correctCount} of {currentBundle.words.length} right
                  {extraWords.length > 0 ? ` · ${extraWords.length} extra` : ''}
                  {' · tap any word to change its mark'}
                </span>
              )}
            </div>

            {currentItem.firstResults?.some((r, i) => r.mark !== currentItem.results[i]?.mark) && (
              <p className="check-first-note" data-testid="first-try-note">
                Your first try counts: {currentItem.firstResults.filter((r) => r.mark === 'correct').length} of{' '}
                {currentBundle.words.length} right
              </p>
            )}

            {/* Whole ayah as normal running Arabic, including any extra words at their place */}
            <FittedAyah fitKey={currentBundle.words} className="check-running-ayah">
              {extraWords
                .filter((ew) => ew.afterWord === 0)
                .map((ew) => (
                  <span
                    key={`extra-${ew.typedIndex}`}
                    className="check-run-word is-extra"
                    data-testid={`check-extra-${ew.typedIndex}`}
                    aria-label={`Extra word: ${ew.text}`}
                  >
                    {ew.text}
                  </span>
                ))}
              {currentBundle.words.map((word, index) => {
                const res = currentItem.results.find((r) => r.index === index);
                const mark = res?.mark ?? 'wrong';
                const trailingExtras = extraWords.filter((ew) => ew.afterWord === index + 1);
                return (
                  <span key={index} className="check-run-group">
                    <button
                      type="button"
                      className={`check-run-word is-${mark}`}
                      onClick={() => setMarkTarget(index)}
                      data-testid={`check-word-${index}`}
                      data-mark={mark}
                      aria-label={`Word ${index + 1}: ${markLabel(mark)}. Tap to change.`}
                    >
                      {wordHafs(word)}
                    </button>
                    {trailingExtras.map((ew) => (
                      <span
                        key={`extra-${ew.typedIndex}`}
                        className="check-run-word is-extra"
                        data-testid={`check-extra-${ew.typedIndex}`}
                        aria-label={`Extra word: ${ew.text}`}
                      >
                        {ew.text}
                      </span>
                    ))}
                  </span>
                );
              })}
            </FittedAyah>

            {player('result')}

            {smallAlifWord && (
              <SmallAlifTip word={smallAlifWord} lang={settings.cueLang} onDismiss={closeSmallAlifTip} />
            )}

            {settings.composeLevel === 'letters' &&
              !settings.hasSeenAutoSignsTip &&
              !smallAlifWord &&
              smallAlifTipClosedAt !== currentIndex &&
              correctCount > 0 && (
              <div className="context-tip compose-auto-tip" role="status" data-testid="auto-signs-tip">
                <span>
                  The small signs are added for you. To write them yourself, turn on vowel marks.
                </span>
                <div className="compose-auto-tip-actions">
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    data-testid="auto-signs-enable-btn"
                    onClick={() => {
                      setMarksJustEnabled(true);
                      void onUpdateSettings({ composeLevel: 'full', hasSeenAutoSignsTip: true });
                    }}
                  >
                    Turn on vowel marks
                  </button>
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    data-testid="auto-signs-dismiss-btn"
                    onClick={() => void onUpdateSettings({ hasSeenAutoSignsTip: true })}
                  >
                    Got it
                  </button>
                </div>
              </div>
            )}

            {settings.composeLevel === 'full' && !settings.hasSeenFullAutoMarksTip && !marksJustEnabled && ayahHasAutoSigns && (
              <div className="context-tip compose-auto-tip" role="status" data-testid="full-auto-marks-tip">
                <span>
                  Marks without a key (like alif wasla, madd, and pause signs) attach by themselves. You never need to type them.
                </span>
                <div className="compose-auto-tip-actions">
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    data-testid="full-auto-marks-dismiss-btn"
                    onClick={() => void onUpdateSettings({ hasSeenFullAutoMarksTip: true })}
                  >
                    Got it
                  </button>
                </div>
              </div>
            )}

            {/* Below: words that were not correct, swapped pairs, and extra words */}
            {(nonCorrectResults.length > 0 || extraWords.length > 0) && (
              <div className="check-errors-list" aria-label="Words to review">
                {nonCorrectResults.map((res) => {
                  const word = currentBundle.words[res.index];
                  if (!word) return null;
                  const mark = res.mark ?? 'wrong';
                  const composeRes = res as ComposeCheck;

                  if (composeRes.reason === 'swapped' && typeof composeRes.swappedWith === 'number') {
                    const a = Math.min(res.index, composeRes.swappedWith);
                    const b = Math.max(res.index, composeRes.swappedWith);
                    const pairKey = `${a}-${b}`;
                    if (renderedSwapPairs.has(pairKey)) return null;
                    renderedSwapPairs.add(pairKey);
                    const resA = currentItem.results.find((r) => r.index === a) as ComposeCheck | undefined;
                    const resB = currentItem.results.find((r) => r.index === b) as ComposeCheck | undefined;
                    const wordA = currentBundle.words[a];
                    const wordB = currentBundle.words[b];
                    return (
                      <div key={`swap-${pairKey}`} className="check-error-row" data-testid={`check-swap-${pairKey}`}>
                        <div className="check-error-meta">
                          <span className="row" style={{ gap: 4, fontSize: '0.8125rem', fontWeight: 500, color: 'var(--wrong-fg)' }}>
                            <X size={14} />
                            <span>Words {a + 1} and {b + 1} are swapped</span>
                          </span>
                          <span className="muted tabular" style={{ fontSize: '0.75rem' }}>
                            Order mistake
                          </span>
                        </div>
                        <div className="check-error-pair">
                          <div className="check-error-col">
                            <span className="check-error-label">Word {a + 1}: you wrote</span>
                            <span className="check-error-ar" style={{ color: 'var(--wrong-fg)' }}>
                              {resA?.read ?? '-'}
                            </span>
                            <span className="check-error-label">
                              Correct: <span className="check-error-ar-inline">{wordA ? wordHafs(wordA) : '-'}</span>
                            </span>
                            {meaningLine(a)}
                          </div>
                          <div className="check-error-col">
                            <span className="check-error-label">Word {b + 1}: you wrote</span>
                            <span className="check-error-ar" style={{ color: 'var(--wrong-fg)' }}>
                              {resB?.read ?? '-'}
                            </span>
                            <span className="check-error-label">
                              Correct: <span className="check-error-ar-inline">{wordB ? wordHafs(wordB) : '-'}</span>
                            </span>
                            {meaningLine(b)}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  const typedStr = composeRes.read ?? '';
                  const joined = (currentItem.results as ComposeCheck[]).some(
                    (r) => r.index !== res.index && r.typed?.some((t) => composeRes.typed?.includes(t))
                  );
                  // Guided style: right in the end, but only after a wrong try.
                  const rightAfterRetry =
                    composeRes.source === 'auto' && mark === 'close' && composeRes.reason === 'letters';
                  const reasonText = joined
                    ? 'Two words written as one'
                    : rightAfterRetry
                      ? 'Right after a wrong try'
                      : reasonLabel(composeRes.reason);
                  const diffHint = diffHintsByIndex.get(res.index) ?? null;
                  const correctDisplay = wordHafs(word);
                  const correctClusters = diffHint ? splitDisplayWordClusters(correctDisplay) : null;
                  return (
                    <div key={res.index} className="check-error-row">
                      <div className="check-error-meta">
                        <span
                          className="row"
                          data-testid={`check-reason-${res.index}`}
                          style={{
                            gap: 4,
                            fontSize: '0.8125rem',
                            fontWeight: 500,
                            color: mark === 'close' ? 'var(--close-fg)' : 'var(--wrong-fg)',
                          }}
                        >
                          {mark === 'close' ? <AlertTriangle size={14} /> : <X size={14} />}
                          <span>{diffHint ? diffHint.message : reasonText}</span>
                        </span>
                        <span className="muted tabular" style={{ fontSize: '0.75rem' }}>
                          Word {res.index + 1}
                        </span>
                      </div>

                      <div className="check-error-pair">
                        <div className="check-error-col">
                          <span className="check-error-label">You wrote</span>
                          {typedStr.length > 0 ? (
                            <span
                              className="check-error-ar"
                              style={{ color: mark === 'close' ? 'var(--close-fg)' : 'var(--wrong-fg)' }}
                            >
                              {typedStr}
                            </span>
                          ) : (
                            <span className="check-error-ar check-error-missing" aria-label="Nothing written">
                              -
                            </span>
                          )}
                        </div>
                        <div className="check-error-col">
                          <span className="check-error-label">Correct</span>
                          <span className="check-error-ar" style={{ color: 'var(--correct-fg)' }}>
                            {correctClusters && diffHint
                              ? correctClusters.map((cl, ci) =>
                                  ci === diffHint.highlightIndex ? (
                                    <span
                                      key={ci}
                                      className="check-spot-highlight"
                                      data-testid={`check-highlight-${res.index}`}
                                    >
                                      {cl}
                                    </span>
                                  ) : (
                                    cl
                                  )
                                )
                              : correctDisplay}
                          </span>
                          {meaningLine(res.index)}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {extraWords.map((ew) => (
                  <div key={`extra-row-${ew.typedIndex}`} className="check-error-row" data-testid={`check-extra-row-${ew.typedIndex}`}>
                    <div className="check-error-meta">
                      <span className="row" style={{ gap: 4, fontSize: '0.8125rem', fontWeight: 500, color: 'var(--wrong-fg)' }}>
                        <X size={14} />
                        <span>Extra word</span>
                      </span>
                      <span className="muted tabular" style={{ fontSize: '0.75rem' }}>
                        {ew.afterWord === 0 ? 'Before word 1' : `After word ${ew.afterWord}`}
                      </span>
                    </div>
                    <div className="check-error-pair">
                      <div className="check-error-col">
                        <span className="check-error-label">You wrote</span>
                        <span className="check-error-ar" style={{ color: 'var(--wrong-fg)' }}>
                          {ew.text}
                        </span>
                      </div>
                      <div className="check-error-col">
                        <span className="check-error-label">Expected</span>
                        <span className="muted" style={{ fontSize: '0.8125rem', paddingTop: 10 }}>
                          Remove extra word
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {similars.length === 1 && (
              <div>
                <div className="section-heading" style={{ marginBottom: 'var(--s-2)' }}>Look-alike ayah</div>
                {renderSimilarPair(similars[0], 0)}
              </div>
            )}

            {similars.length > 1 && (
              <details>
                <summary className="section-heading" style={{ cursor: 'pointer' }}>
                  Look-alike ayahs ({similars.length})
                </summary>
                <div className="stack-md" style={{ marginTop: 'var(--s-3)' }}>
                  {similars.map((entry, idx) => renderSimilarPair(entry, idx))}
                </div>
              </details>
            )}
          </div>

          <div className="check-bottom-bar">
            {closing}
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => setStage('write')}
              data-testid="check-back-btn"
            >
              Edit
            </button>
            {nextButton}
          </div>
        </div>
      )}

      {/* Check stage: Handwriting / Paper photo manual check */}
      {stage === 'check' && activeInput !== 'letters' && (
        <div className="stack-sm">
          <div className="check-grid">
            <section className={`check-writing-pane ${previewExpanded ? 'is-expanded' : 'is-compact'}`} aria-label="Your writing">
              {activeInput === 'paper' && currentItem.paperImageDataUrl ? (
                <div className="lawh-frame">
                  <div className="lawh-toolbar">
                    <span className="secondary" style={{ fontSize: '0.8125rem', paddingInlineStart: 6 }}>
                      Your paper photo
                    </span>
                    <div className="lawh-tool-group">
                      <button
                        type="button"
                        className="tool-btn"
                        aria-label="Zoom out photo"
                        disabled={paperZoom <= 1}
                        onClick={() => setPaperZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                      >
                        <ZoomOut size={16} strokeWidth={1.5} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="tool-btn tabular"
                        aria-label="Reset photo zoom"
                        onClick={() => setPaperZoom(1)}
                        style={{ fontSize: '0.75rem' }}
                      >
                        {Math.round(paperZoom * 100)}%
                      </button>
                      <button
                        type="button"
                        className="tool-btn"
                        aria-label="Zoom in photo"
                        disabled={paperZoom >= 3}
                        onClick={() => setPaperZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
                      >
                        <ZoomIn size={16} strokeWidth={1.5} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="tool-btn"
                        aria-label={previewExpanded ? 'Shrink preview' : 'Enlarge preview'}
                        onClick={() => setPreviewExpanded((v) => !v)}
                        style={{ fontSize: '0.75rem' }}
                      >
                        <span>{previewExpanded ? 'Shrink' : 'Enlarge'}</span>
                      </button>
                    </div>
                  </div>
                  <div
                    className="check-zoom-scroll check-preview-tap"
                    onClick={() => setPreviewExpanded((v) => !v)}
                    title={previewExpanded ? 'Tap to shrink' : 'Tap to enlarge'}
                  >
                    <img
                      src={currentItem.paperImageDataUrl}
                      alt="Your handwritten paper photo"
                      className="paper-preview-img"
                      style={{
                        width: `${paperZoom * 100}%`,
                        maxHeight: 'none',
                        border: 'none',
                        borderRadius: 0,
                      }}
                    />
                  </div>
                </div>
              ) : (
                <div
                  className="check-preview-tap"
                  onClick={() => setPreviewExpanded((v) => !v)}
                  title={previewExpanded ? 'Tap to shrink' : 'Tap to enlarge'}
                >
                  <LawhCanvas
                    ink={currentItem.ink}
                    lineHeight={settings.lineHeight}
                    inputMode={settings.inputMode}
                    readOnly
                    label="Your saved writing for comparison"
                  />
                </div>
              )}
            </section>

            <section className="check-words-pane stack-sm" aria-label="Expected words to mark">
              <div className="row-between" style={{ alignItems: 'flex-start' }}>
                <div className="stack-xs" style={{ flex: 1, minWidth: 0 }}>
                  <span className="muted" style={{ fontSize: '0.8125rem' }}>
                    {undecidedCount > 0
                      ? `Tap a word to mark it. ${undecidedCount} ${undecidedCount === 1 ? 'word' : 'words'} left.`
                      : 'Every word has a final mark.'}
                  </span>
                  {handwritingNotice && (
                    <span
                      className="muted"
                      role="status"
                      data-testid="handwriting-auto-note"
                      style={{ fontSize: '0.8125rem' }}
                    >
                      {handwritingNotice}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={handleRestAreCorrect}
                  disabled={undecidedCount === 0}
                >
                  Rest are correct
                </button>
              </div>

              <div className="words-mark-area" data-testid="check-words-area">
                {currentBundle.words.map((word, index) => {
                  const res = currentItem.results.find((r) => r.index === index);
                  const mark = res?.mark ?? null;
                  return (
                    <button
                      key={index}
                      type="button"
                      className={`word-chip ${markClass(mark)}`}
                      onClick={() => handleToggleWord(index)}
                      aria-label={`Word ${index + 1}: ${markLabel(mark)}. Tap to change.`}
                      data-testid={`word-chip-${index}`}
                      data-mark={mark ?? 'undecided'}
                    >
                      <span>{wordHafs(word)}</span>
                      {mark === null && <span className="word-chip-status">Please check</span>}
                    </button>
                  );
                })}
              </div>

              {missedWithMeaning.length > 0 && (
                <ul className="missed-words" aria-label="Missed words and their meanings" data-testid="missed-words">
                  {missedWithMeaning.map(({ index }) => (
                    <li key={index}>
                      <span className="check-error-ar" dir="rtl" lang="ar">{wordHafs(currentBundle.words[index]!)}</span>
                      {meaningLine(index)}
                    </li>
                  ))}
                </ul>
              )}

              {player('result')}

              {closing}
              <div className="row-between" style={{ paddingTop: 6 }}>
                <button type="button" className="btn btn-quiet" onClick={() => setStage('write')}>
                  Back
                </button>
                {nextButton}
              </div>
            </section>
          </div>
        </div>
      )}

      <BottomSheet
        open={markTarget !== null}
        title={markTarget !== null ? `Word ${markTarget + 1}` : 'Word'}
        onClose={() => setMarkTarget(null)}
        testId="mark-word-sheet"
      >
        {markTarget !== null && currentBundle.words[markTarget] && (
          <>
            <div className="mark-sheet-word" dir="rtl" lang="ar">
              {wordHafs(currentBundle.words[markTarget])}
            </div>
            <p className="mark-sheet-meaning" data-testid="mark-sheet-meaning">
              {meaningLine(markTarget) ?? <span className="word-bubble-note">{withoutMeaning(meanings.status)}</span>}
            </p>
            <div className="sheet-option-list" role="radiogroup" aria-label="Word mark">
              {([
                { id: 'correct', label: 'Correct', desc: 'Letters and marks are right' },
                { id: 'close', label: 'Close', desc: 'Almost right, a mark or spelling slip' },
                { id: 'wrong', label: 'Wrong', desc: 'Letters are different' },
              ] as Array<{ id: Mark; label: string; desc: string }>).map((opt) => {
                const res = currentItem.results.find((r) => r.index === markTarget);
                const current = res?.mark ?? null;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`sheet-option-btn ${current === opt.id ? 'is-active' : ''}`}
                    aria-pressed={current === opt.id}
                    data-testid={`mark-option-${opt.id}`}
                    onClick={() => handleSetCheckedMark(markTarget, opt.id)}
                  >
                    <div className="stack-xs">
                      <span className="sheet-option-title">{opt.label}</span>
                      <span className="sheet-option-desc">{opt.desc}</span>
                    </div>
                    {current === opt.id && <Check size={16} strokeWidth={2} color="var(--accent-deep)" />}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </BottomSheet>

      <BottomSheet
        open={autoSheetOpen}
        title="Automatic handwriting check"
        onClose={handleAutoSheetClose}
        testId="handwriting-auto-sheet"
      >
        {autoPhase === 'offer' && (
          <>
            <p style={{ margin: 0, fontSize: '0.9375rem', lineHeight: 1.55 }}>
              {isNativeAndroid()
                ? 'Automatic handwriting check is built into this app. It works without internet, and your writing stays on this device.'
                : 'Automatic handwriting check needs a one-time download of about 23 MB, then it works without internet. Your writing stays on this device. You can also mark your writing yourself.'}
            </p>
            <p className="sheet-option-desc" style={{ margin: 0 }}>
              It confirms words it is sure about and asks you to check the rest. Paper photos are
              always marked by you.
            </p>
            <div className="stack-sm">
              <button
                type="button"
                className="btn btn-primary sheet-primary-btn"
                data-testid="accept-auto-check"
                onClick={() => void handleAcceptAuto()}
              >
                Turn on automatic check
              </button>
              <button
                type="button"
                className="btn sheet-secondary-btn"
                data-testid="decline-auto-check"
                onClick={() => void handleDeclineAuto()}
              >
                Not now - use self-check
              </button>
            </div>
          </>
        )}

        {autoPhase === 'downloading' && (
          <>
            <p style={{ margin: 0, fontSize: '0.9375rem' }} role="status" data-testid="auto-progress-label">
              Downloading… {Math.round(autoProgress * 100)}%
            </p>
            <div className="progress-track" aria-hidden="true">
              <div className="progress-fill" style={{ width: `${Math.round(autoProgress * 100)}%` }} />
            </div>
            <p className="sheet-option-desc" style={{ margin: 0 }}>
              {isNativeAndroid()
                ? 'Built into this app. Your writing stays on this device.'
                : 'About 23 MB, only once. Your writing stays on this device.'}
            </p>
            <button
              type="button"
              className="btn sheet-secondary-btn"
              data-testid="cancel-auto-download"
              onClick={handleCancelAuto}
            >
              Cancel download
            </button>
          </>
        )}

        {(autoPhase === 'cancelled' || autoPhase === 'error') && (
          <>
            <p style={{ margin: 0, fontSize: '0.9375rem' }} role="status" data-testid="auto-message">
              {autoMessage}
            </p>
            <div className="stack-sm">
              <button
                type="button"
                className="btn btn-primary sheet-primary-btn"
                data-testid="retry-auto-download"
                onClick={async () => {
                  const ok = await beginAutoDownload();
                  if (ok && pendingCheckRef.current) {
                    pendingCheckRef.current = false;
                    void performCheck('on');
                  }
                }}
              >
                Try again
              </button>
              <button
                type="button"
                className="btn sheet-secondary-btn"
                data-testid="use-self-check"
                onClick={() => void handleUseSelfCheck()}
              >
                Use self-check
              </button>
            </div>
          </>
        )}
      </BottomSheet>

      <BottomSheet
        open={changeOpen}
        title={`When to see ${portionName(surahs, range)} again`}
        onClose={() => setChangeOpen(false)}
        testId="change-time-sheet"
      >
        {comeBack && (
          <>
            <div className="sheet-option-list" role="radiogroup" aria-label="When to see it again">
              {comeBack.times.map((t, i) => {
                const active = t === comeBack.use;
                return (
                  <button
                    key={t.rating}
                    type="button"
                    className={`sheet-option-btn ${active ? 'is-active' : ''}`}
                    aria-pressed={active}
                    data-testid={`time-${t.rating}`}
                    data-own={i === comeBack.own || undefined}
                    onClick={() => {
                      setPickedTime(t.rating);
                      setChangeOpen(false);
                    }}
                  >
                    <span className="sheet-option-title">{timeLabel(t, i, comeBack.own, comeBack.at)}</span>
                    <span className="sheet-option-desc tabular">{t.due - comeBack.at < 60_000 ? '' : exactWhen(t.due, comeBack.at)}</span>
                  </button>
                );
              })}
            </div>
            <div className="closing-line">
              <span className="muted tabular" data-testid="practice-summary">
                {`${allMarks.filter((m) => m === 'correct').length} of ${allMarks.length} words right${
                    items.some((i) => i.firstResults) ? ' on the first try' : ''
                  }`}
                {totalHints > 0
                  ? ` · ${totalHints} ${totalHints === 1 ? 'hint' : 'hints'}`
                  : ''}
              </span>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() => {
                  setChangeOpen(false);
                  setDiscardOpen(true);
                }}
              >
                Discard
              </button>
            </div>
          </>
        )}
      </BottomSheet>

      <ConfirmSheet
        open={earlyCheckOpen}
        title="Check now?"
        text={`You have written ${writtenWords} of ${currentBundle.words.length} words. The rest will be marked wrong.`}
        cancelLabel="Keep writing"
        confirmLabel="Check now"
        onCancel={() => setEarlyCheckOpen(false)}
        onConfirm={() => {
          setEarlyCheckOpen(false);
          void handleCheck();
        }}
        testId="early-check-sheet"
      />

      <ConfirmSheet
        open={discardOpen}
        title="Discard this practice?"
        text={`This practice of ${portionName(surahs, range)} will be deleted and not counted.`}
        cancelLabel="Keep it"
        confirmLabel="Discard"
        onCancel={() => setDiscardOpen(false)}
        onConfirm={() => void handleDiscard()}
        testId="discard-sheet"
      />
    </div>
  );
}
