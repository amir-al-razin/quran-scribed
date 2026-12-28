import { useEffect, useMemo, useRef, useState } from 'react';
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
  recordWordStats,
  saveDraft,
  type AppSettings,
  type DraftAyahItem,
  type FeedbackStyle,
  type PracticeDraft,
  type PracticeInputMode,
  type PracticeStage,
} from '../../db';
import {
  applyRating,
  checkWord,
  describeWordDifference,
  diffWords,
  evaluateLettersAnswer,
  getAyah,
  getRecognizer,
  getSurahs,
  getTranslation,
  hasAutoAttachedSigns,
  newCard,
  partsFor,
  previewRatings,
  similarAyahs,
  splitDisplayWordClusters,
  splitWeakAyahs,
  suggestRating,
  type LearningCard,
  type SimilarAyah,
  type WordDiffHint,
} from '../services';
import {
  finalizePaperPhoto,
  loadPaperPhoto,
  type CornerPoints,
  type LoadedPaperSource,
} from '../../recognition';
import {
  cleanCueDisplayText,
  formatWhen,
  formatRange,
  formatRef,
  uid,
} from '../utils/format';
import { consumeSuppressedPopState, enterPracticeHistory } from '../utils/history';
import {
  cacheRecognitionRuntimeModules,
  cancelRecognition,
  getRecognitionCacheStatus,
} from '../utils/recognition';
import { isNativeAndroid } from '../utils/platform';
import { pickPaperPhotoNative } from '../utils/media';
import { AyahPlayer } from './AyahPlayer';
import { BottomSheet } from './BottomSheet';
import { ConfirmSheet } from './ConfirmSheet';
import { LawhCanvas } from './LawhCanvas';
import { LettersPractice } from './LettersPractice';
import { PaperCropEditor } from './PaperCropEditor';

function wordHafs(w: WordUnit): string {
  return (w as { h?: string }).h ?? w.u;
}

interface PracticeViewProps {
  surahs: SurahMeta[];
  /** Where this portion stands in today's plan, when it was started from there. */
  planNote?: string | null;
  /** New ayahs of the plan are read first, whatever was chosen for other practice. */
  planNew?: boolean;
  range: AyahRange;
  mode: 'practice' | 'joining';
  initialInputMethod?: PracticeInputMode;
  settings: AppSettings;
  initialDraft?: PracticeDraft | null;
  onUpdateSettings: (patch: Partial<Omit<AppSettings, 'id'>>) => Promise<void>;
  onExit: () => void;
  onDraftSaved?: () => void;
  onComplete: (completedRange: AyahRange, ratedAgain: boolean, nextDue: number) => void;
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
      if (!hinted.includes(i)) return i;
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
  range,
  mode,
  initialInputMethod,
  settings,
  initialDraft,
  onUpdateSettings,
  onExit,
  onDraftSaved,
  onComplete,
}: PracticeViewProps) {
  const [bundles, setBundles] = useState<Map<number, AyahBundle>>(new Map());
  const [loading, setLoading] = useState(true);
  const [stage, setStage] = useState<PracticeStage>(() => initialDraft?.stage ?? 'write');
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
  // Ayahs written in an earlier practice. The others are shown first, to read them.
  const [practised, setPractised] = useState<Set<number>>(new Set());
  const firstLoadRef = useRef(true);
  const [markTarget, setMarkTarget] = useState<number | null>(null);
  const [cueExpanded, setCueExpanded] = useState(false);
  const [hintOpenTick, setHintOpenTick] = useState(0);
  // One note at a time: turning on vowel marks from the results does not open the next note there.
  const [marksJustEnabled, setMarksJustEnabled] = useState(false);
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
  const [existingCard, setExistingCard] = useState<LearningCard | null>(null);
  const [splitDone, setSplitDone] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const draftTimerRef = useRef<number | null>(null);
  const autoTokenRef = useRef(0);
  const autoReadyRef = useRef(false);
  const stageRef = useRef(stage);
  stageRef.current = stage;
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const onDraftSavedRef = useRef(onDraftSaved);
  onDraftSavedRef.current = onDraftSaved;
  const forceExitRef = useRef(false);
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  const skipDraftSaveRef = useRef(false);
  const pendingCheckRef = useRef(false);
  const draftRef = useRef({ mode, range, currentIndex, stage, items });
  draftRef.current = { mode, range, currentIndex, stage, items };

  const currentItem = items[currentIndex] ?? items[0];
  const currentAyahNum = currentItem.ayah;
  const currentBundle = bundles.get(currentAyahNum);
  const activeInput: PracticeInputMode = currentItem.inputType ?? 'letters';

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
      const matchedCard =
        allCards.find(
          (c) =>
            c.range.surah === range.surah &&
            c.range.from === range.from &&
            c.range.to === range.to
        ) ?? null;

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
              prevLabel = `End of ${prevSurah.nameEn} (${prevSurah.n}:${prevSurah.ayahs})`;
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
      const known = new Set<number>();
      for (const at of allAttempts) {
        if (at.range.surah !== range.surah) continue;
        for (let a = at.range.from; a <= at.range.to; a += 1) known.add(a);
      }
      setPractised(known);
      if (firstLoadRef.current) {
        firstLoadRef.current = false;
        if (!initialDraft && readFirst && !known.has(range.from)) setStage('read');
      }
      setBundles(nextMap);
      setExistingCard(matchedCard);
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
      void saveDraft({
        mode,
        range,
        currentIndex,
        stage,
        items,
      }).catch(() => {});
    }, 100);
    return () => {
      if (draftTimerRef.current !== null) window.clearTimeout(draftTimerRef.current);
    };
  }, [loading, mode, range, currentIndex, stage, items]);

  useEffect(() => {
    return () => {
      if (loadingRef.current || skipDraftSaveRef.current) return;
      // Home may read the draft before this last save lands, so tell it when the save is done.
      void saveDraft(draftRef.current)
        .then(() => onDraftSavedRef.current?.())
        .catch(() => {});
    };
  }, []);

  useEffect(() => {
    const leaveHistory = enterPracticeHistory();
    const onPop = () => {
      if (consumeSuppressedPopState()) return;
      if (forceExitRef.current) {
        forceExitRef.current = false;
        onExitRef.current();
        return;
      }
      if (document.querySelector('.sheet-backdrop')) return;
      const st = stageRef.current;
      const { items: its, currentIndex: ci } = draftRef.current;
      const openItem = its[ci];
      const readingAgain = st === 'read' && !!openItem && (!!openItem.looks || !isUntouched(openItem));
      if (st === 'check' || readingAgain) {
        setStage('write');
        window.history.pushState({ qsPractice: true }, '');
        return;
      }
      if (st === 'rate') {
        setStage('check');
        window.history.pushState({ qsPractice: true }, '');
        return;
      }
      onExitRef.current();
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
          ? { ...item, inputType: nextMode }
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

  const startsWithReading = (item: DraftAyahItem | undefined): boolean =>
    !!item && readFirst && !practised.has(item.ayah) && isUntouched(item) && !item.looks;

  /** Open the ayah to read it again. It counts as help unless the answer was already shown. */
  const handleLook = () => {
    const free = (!practised.has(currentItem.ayah) && isUntouched(currentItem)) || !!currentItem.firstResults;
    if (!free) updateCurrentItem({ looks: (currentItem.looks ?? 0) + 1 });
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
    if (activeInput === 'canvas' && hasInk && settings.handwritingAutoCheck === 'ask') {
      const status = await getRecognitionCacheStatus();
      if (!status.cached) {
        pendingCheckRef.current = true;
        setAutoPhase('offer');
        setAutoMessage(null);
        setAutoSheetOpen(true);
        return;
      }
      void onUpdateSettings({ handwritingAutoCheck: 'on' });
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

  const totalHints = useMemo(
    () => items.reduce((sum, item) => sum + item.hintsUsed + (item.looks ?? 0), 0),
    [items]
  );

  const suggested = useMemo(
    () => suggestRating({ marks: allMarks, hintsUsed: totalHints }),
    [allMarks, totalHints]
  );

  const now = useMemo(() => Date.now(), [stage]);
  const activeCard = useMemo(
    () => existingCard ?? newCard(range, now, { maxGapDays: settings.maxIntervalDays }),
    [existingCard, range, now, settings.maxIntervalDays]
  );

  const previews = useMemo(
    () => previewRatings(activeCard, now, { maxGapDays: settings.maxIntervalDays }),
    [activeCard, now, settings.maxIntervalDays]
  );

  const weakSuggestions = useMemo(() => {
    if (uncheckedAyahs.length > 0) return [];
    // Only worth saying when one or two ayahs stand out from the rest.
    const weak = splitWeakAyahs(activeCard, marksByAyah).filter((s) => s.score < 0.85);
    return weak.length <= 2 && weak.length * 2 <= items.length ? weak : [];
  }, [activeCard, marksByAyah, uncheckedAyahs.length, items.length]);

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

  const handleSplitWeakAyah = async (ayahNum: number) => {
    setSaveError(null);
    try {
      const single = newCard(
        { surah: range.surah, from: ayahNum, to: ayahNum },
        Date.now(),
        { maxGapDays: settings.maxIntervalDays }
      );
      const existing = await db.cards
        .filter((c) => c.range.surah === range.surah && c.range.from === ayahNum && c.range.to === ayahNum)
        .first();
      if (!existing) await db.cards.put(single);
      setSplitDone((prev) => new Set(prev).add(ayahNum));
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save split card.');
    }
  };

  const handleAdvanceFromCheck = () => {
    if (currentIndex < items.length - 1) {
      setCurrentIndex(currentIndex + 1);
      setStage(startsWithReading(items[currentIndex + 1]) ? 'read' : 'write');
      setCueExpanded(false);
    } else {
      setStage('rate');
    }
  };

  const handleRate = async (rating: Rating) => {
    if (uncheckedAyahs.length > 0) return;
    setSaving(true);
    setSaveError(null);
    try {
      const rateNow = Date.now();
      const attemptId = uid('att');
      const primaryInput: Attempt['input'] = items.some((i) => i.inputType === 'paper')
        ? 'paper'
        : items.some((i) => i.inputType === 'canvas')
          ? 'canvas'
          : 'letters';
      const attempt: Attempt = {
        id: attemptId,
        at: rateNow,
        range,
        input: primaryInput,
        marks: allMarks,
        hintsUsed: totalHints,
        rating,
      };

      const nextCard = applyRating(activeCard, rating, rateNow, {
        maxGapDays: settings.maxIntervalDays,
      });

      await db.transaction('rw', [db.attempts, db.cards, db.inkSnapshots], async () => {
        await db.attempts.put(attempt);
        await db.cards.put(nextCard);
        for (const item of items) {
          if (item.ink && item.ink.strokes.length > 0) {
            await db.inkSnapshots.put({
              id: uid('ink'),
              attemptId,
              surah: range.surah,
              ayah: item.ayah,
              at: rateNow,
              ink: item.ink,
            });
          }
        }
      });

      for (const item of items) {
        await recordWordStats(range.surah, item.ayah, scoredResults(item), rateNow);
      }

      skipDraftSaveRef.current = true;
      await clearDraft();
      onComplete(range, rating === 'again', nextCard.due);
    } catch (err) {
      skipDraftSaveRef.current = false;
      setSaveError(
        err instanceof Error
          ? `Could not save review: ${err.message}`
          : 'Could not save review. Check device storage space.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = async () => {
    skipDraftSaveRef.current = true;
    try {
      await clearDraft();
    } catch {}
    onExit();
  };

  if (loading || !currentBundle) {
    return (
      <div className="practice-screen" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <p className="muted" style={{ margin: 0, fontSize: '0.875rem' }}>
          Loading {formatRange(range)}...
        </p>
      </div>
    );
  }

  const prevTailWords =
    mode === 'joining' && currentBundle.prevWords ? currentBundle.prevWords.slice(-3) : [];
  const prevTailText = prevTailWords.length > 0 ? prevTailWords.map((w) => wordHafs(w)).join(' ') : undefined;
  const joiningNote =
    mode === 'joining' && range.surah === 1 && currentItem.ayah === 1
      ? 'No ayah before 1:1. Practise the opening ayah from memory.'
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
  const hintedWords = currentHintedIndices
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
            This ayah ({formatRef({ surah: range.surah, ayah: currentItem.ayah })})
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
            Near twin ({formatRef({ surah: entry.pair.surah, ayah: entry.pair.ayah })})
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

  const correctCount = currentItem.results.filter((r) => r.mark === 'correct').length;
  const extraWords = currentItem.extraWords ?? [];
  const allCorrect =
    currentItem.results.length === currentBundle.words.length &&
    extraWords.length === 0 &&
    correctCount === currentBundle.words.length;
  const nonCorrectResults = currentItem.results.filter((r) => r.mark !== 'correct');
  const renderedSwapPairs = new Set<string>();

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
                onExit();
              }
            }}
            aria-label="Back to home"
          >
            <ArrowLeft size={17} strokeWidth={1.6} aria-hidden="true" />
            <span>Home</span>
          </button>
          <span className="practice-ref tabular">{formatRange(range)}</span>
          {items.length > 1 && (
            <span className="practice-progress-meta tabular">
              {currentIndex + 1}/{items.length}
            </span>
          )}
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
          {(stage === 'write' || stage === 'cue') && (
            <button
              type="button"
              className="tool-btn tool-btn-labelled"
              onClick={handleRevealHint}
              disabled={currentHintTarget === null}
              aria-label={
                currentHintTarget === null
                  ? `No hint words left (${currentHintCount} used)`
                  : activeInput === 'letters' && currentHintedIndices.includes(currentHintTarget)
                    ? `Show hint for word ${currentHintTarget + 1} (${currentHintCount} used)`
                    : `Reveal hint for word ${currentHintTarget + 1} (${currentHintCount} used)`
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
            className="tool-btn tool-btn-labelled"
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
            <p className="read-tip">
              {currentItem.looks
                ? 'Looking counts as a hint.'
                : 'Read it until you can say it without looking.'}
            </p>
            {prevTailText && (
              <div className="stack-xs read-prev">
                <span className="muted" style={{ fontSize: '0.75rem' }}>{currentBundle.prevLabel}</span>
                <div className="ar-text" dir="rtl" lang="ar">{prevTailText}</div>
              </div>
            )}
            <div
              className={`read-ayah ${currentBundle.words.length > 40 ? 'is-long' : ''}`}
              dir="rtl"
              lang="ar"
              data-testid="read-ayah"
            >
              {currentBundle.words.map((w) => wordHafs(w)).join(' ')}
            </div>
            {(settings.cueLang === 'bn' ? bnDisplay : enDisplay) && (
              <p className="read-translation" lang={settings.cueLang}>
                {settings.cueLang === 'bn' ? bnDisplay : enDisplay}
              </p>
            )}
          </div>
          <div className="read-bar">
            {player('read')}
            <button
              type="button"
              className="btn btn-primary read-hide-btn"
              onClick={() => setStage('write')}
              data-testid="hide-and-write-btn"
            >
              Hide and write
            </button>
          </div>
        </section>
      )}

      {/* Write stage: Letters (default) */}
      {(stage === 'write' || stage === 'cue') && activeInput === 'letters' && (
        <LettersPractice
          words={currentBundle.words}
          enCue={enDisplay}
          bnCue={bnDisplay}
          cueLang={settings.cueLang}
          level={settings.composeLevel}
          feedbackStyle={settings.feedbackStyle}
          haptics={settings.haptics}
          hintsUsed={currentHintCount}
          hintedWords={currentHintedIndices}
          hintOpenTick={hintOpenTick}
          typedWords={currentItem.typedWords ?? [{ keys: [] }]}
          activeWord={currentItem.activeWord ?? 0}
          activePart={currentItem.activePart ?? 0}
          guidedWrongWords={currentItem.guidedWrongWords ?? []}
          hasSeenAutoSignsTip={settings.hasSeenAutoSignsTip}
          hasSeenFullAutoMarksTip={settings.hasSeenFullAutoMarksTip}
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

            {hintedWords.length > 0 && (
              <div
                className="compose-hint-strip is-inline"
                role="status"
                aria-live="polite"
                data-testid="nonletters-hint-strip"
              >
                <span className="compose-hint-label">Hint</span>
                <span className="compose-hint-text" dir="rtl" lang="ar">
                  {hintedWords.map((w) => wordHafs(w)).join(' ')}
                </span>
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
                label={`Writing tablet for ${formatRef({ surah: range.surah, ayah: currentItem.ayah })}`}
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
            <div className="check-running-ayah" dir="rtl" lang="ar">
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
            </div>

            {player('result')}

            {settings.composeLevel === 'letters' && !settings.hasSeenAutoSignsTip && correctCount > 0 && (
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
                          </div>
                          <div className="check-error-col">
                            <span className="check-error-label">Word {b + 1}: you wrote</span>
                            <span className="check-error-ar" style={{ color: 'var(--wrong-fg)' }}>
                              {resB?.read ?? '-'}
                            </span>
                            <span className="check-error-label">
                              Correct: <span className="check-error-ar-inline">{wordB ? wordHafs(wordB) : '-'}</span>
                            </span>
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
            <button type="button" className="btn btn-quiet" onClick={() => setStage('write')}>
              Edit
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleAdvanceFromCheck}
              data-testid="continue-to-rate-btn"
            >
              <span>{currentIndex < items.length - 1 ? 'Next ayah' : 'Finish'}</span>
              <ArrowRight size={16} strokeWidth={1.6} aria-hidden="true" />
            </button>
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

              {player('result')}

              <div className="row-between" style={{ paddingTop: 6 }}>
                <button type="button" className="btn btn-quiet" onClick={() => setStage('write')}>
                  Back
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleAdvanceFromCheck}
                  data-testid="continue-to-rate-btn"
                >
                  <span>{currentIndex < items.length - 1 ? 'Next ayah' : 'Finish'}</span>
                  <ArrowRight size={15} strokeWidth={1.6} aria-hidden="true" />
                </button>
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
                ? 'Automatic handwriting check is built into this app. Nothing needs downloading, it works offline, and your writing stays on this device.'
                : 'Automatic handwriting check needs a one-time download of about 23 MB (8 MB model + 15 MB runtime), then it works offline. Writing works without it. Your writing stays on this device.'}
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
              Downloading handwriting model… {Math.round(autoProgress * 100)}%
            </p>
            <div className="progress-track" aria-hidden="true">
              <div className="progress-fill" style={{ width: `${Math.round(autoProgress * 100)}%` }} />
            </div>
            <p className="sheet-option-desc" style={{ margin: 0 }}>
              {isNativeAndroid()
                ? 'Built into this app - nothing to download. Works offline and stays on this device.'
                : 'One download of about 23 MB, then it works offline. Your writing stays on this device.'}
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

      {/* Rate stage */}
      {stage === 'rate' && (
        <section className="rating-panel" aria-label="Rate this range">
          <div className="stack-xs">
            <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 500 }}>
              How well did you know {formatRange(range)}?
            </h2>
            <p className="secondary tabular" style={{ margin: 0, fontSize: '0.875rem' }} data-testid="rate-summary">
              {allMarks.filter((m) => m === 'correct').length} of {allMarks.length} words right
              {items.some((i) => i.firstResults) ? ' on the first try' : ''}
              {totalHints > 0 ? ` · ${totalHints} ${totalHints === 1 ? 'hint' : 'hints'}` : ''}
            </p>
            <p className="muted" style={{ margin: 0, fontSize: '0.8125rem' }}>
              Your answer decides when it comes back. We suggest{' '}
              <strong style={{ fontWeight: 500, color: 'var(--text)' }}>
                {suggested.rating[0].toUpperCase() + suggested.rating.slice(1)}
              </strong>
              .
            </p>
          </div>

          {uncheckedAyahs.length > 0 && (
            <div className="notice notice-warn" role="alert">
              Ayah{uncheckedAyahs.length > 1 ? 's' : ''} {uncheckedAyahs.join(', ')} not checked yet.
            </div>
          )}

          {saveError && (
            <div className="notice notice-error" role="alert">
              {saveError}
            </div>
          )}

          {weakSuggestions.length > 0 && (
            <div className="stack-sm" aria-label="Weak ayah suggestions">
              {weakSuggestions.map((s) => (
                <div key={s.ayah} className="draft-strip" data-testid={`weak-ayah-${s.ayah}`}>
                  <span className="tabular" style={{ flex: '1 1 180px' }}>
                    Ayah {s.ayah} was harder than the rest. Practise it on its own too?
                  </span>
                  {splitDone.has(s.ayah) ? (
                    <span className="muted" style={{ fontSize: '0.8125rem' }}>Added</span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => handleSplitWeakAyah(s.ayah)}
                    >
                      Add ayah {s.ayah}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="rating-grid">
            {(['again', 'hard', 'good', 'easy'] as Rating[]).map((r) => {
              const isSuggested = suggested.rating === r;
              const labelText = r[0].toUpperCase() + r.slice(1);
              return (
                <button
                  key={r}
                  type="button"
                  className={`rating-btn ${isSuggested ? 'is-suggested' : ''}`}
                  onClick={() => handleRate(r)}
                  disabled={saving || uncheckedAyahs.length > 0}
                  data-testid={`rate-btn-${r}`}
                >
                  <span className="rating-title">{labelText}</span>
                  <span className="rating-meta tabular">
                    {formatWhen(previews[r], now)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="row-between">
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => setStage('check')}>
              Back to check
            </button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => setDiscardOpen(true)}>
              Discard
            </button>
          </div>
        </section>
      )}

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
        text={`Your writing for ${formatRange(range)} will be deleted and not counted.`}
        cancelLabel="Keep it"
        confirmLabel="Discard"
        onCancel={() => setDiscardOpen(false)}
        onConfirm={() => void handleDiscard()}
        testId="discard-sheet"
      />
    </div>
  );
}
