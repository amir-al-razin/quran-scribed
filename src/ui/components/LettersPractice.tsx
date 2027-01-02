import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, X } from 'lucide-react';
import type { ComposeKey, ComposeLevel, Mark, TypedWord, WordUnit } from '../../types';
import type { CueLanguage, FeedbackStyle } from '../../db';
import {
  checkWord,
  displayWordUnchecked,
  hasAutoAttachedSigns,
  partsFor,
  wordProgress,
  wroteSmallAlifInFull,
} from '../services';
import { endsMidSentence } from '../utils/format';
import { hapticTick } from '../utils/haptics';
import { computeKeyboardLayout, useLetterKeys, useViewportWidth } from '../utils/letterKeys';
import { AyahMark } from './AyahMark';
import { LetterKeyboard } from './LetterKeyboard';
import { SmallAlifTip } from './SmallAlifTip';

function wordHafs(w: WordUnit): string {
  return (w as { h?: string }).h ?? w.u;
}

/** Guided style: this finished word can no longer count as right the first time. */
function isWrongWord(keys: readonly string[], expected: WordUnit, level: ComposeLevel): boolean {
  if (keys.length === 0) return false;
  const progress = wordProgress(keys, expected, level, true);
  if (progress === 'onTrack' || progress === 'complete') return false;
  return checkWord(keys, expected, level).mark !== 'correct';
}

interface LettersPracticeProps {
  words: WordUnit[];
  enCue?: string;
  bnCue?: string;
  cueLang: CueLanguage;
  level: ComposeLevel;
  feedbackStyle: FeedbackStyle;
  haptics: boolean;
  hintedWords: number[];
  /** Hinted words of which only the meaning is shown so far. */
  meaningHints?: number[];
  meaningOf?: (word: number) => string | undefined;
  hintOpenTick?: number;
  typedWords: TypedWord[];
  activeWord: number;
  activePart: number;
  guidedWrongWords: number[];
  hasSeenAutoSignsTip?: boolean;
  hasSeenFullAutoMarksTip?: boolean;
  hasSeenSmallAlifTip?: boolean;
  onDismissAutoSignsTip?: () => void;
  onEnableFullLevel?: () => void;
  onDismissFullAutoMarksTip?: () => void;
  onDismissSmallAlifTip?: () => void;
  onChange: (
    patch:
      | {
          typedWords?: TypedWord[];
          activeWord?: number;
          activePart?: number;
          guidedWrongWords?: number[];
        }
      | ((prev: {
          typedWords: TypedWord[];
          activeWord: number;
          activePart: number;
          guidedWrongWords: number[];
        }) => {
          typedWords?: TypedWord[];
          activeWord?: number;
          activePart?: number;
          guidedWrongWords?: number[];
        })
  ) => void;
  onCheck: () => void;
  /** Hint shortcut (`/` or `?`) on desktop. Missing when no hints remain. */
  onHint?: () => void;
  /** Put the words in order instead. Missing where that makes no sense. */
  onOrder?: () => void;
  /** Nothing was ever written with letters, so say how it goes. */
  firstTime?: boolean;
  /** The word of the text that is due at a place of the writing, when they do not simply go side by side. */
  expectedAt?: (typed: readonly TypedWord[], index: number) => number;
  /** Several ayahs in one go. `ends` holds the written words that end an ayah, with its number. */
  together?: {
    label: string;
    ends: ReadonlyMap<number, number>;
    cueOpen: boolean;
    onCue: () => void;
    onOneByOne: () => void;
  };
  prevLabel?: string;
  prevTail?: ReactNode;
  joiningNote?: string;
}

export function LettersPractice({
  words,
  enCue,
  bnCue,
  cueLang,
  level,
  feedbackStyle,
  haptics,
  hintedWords,
  meaningHints = [],
  meaningOf,
  hintOpenTick = 0,
  typedWords,
  activeWord,
  activePart,
  guidedWrongWords,
  hasSeenAutoSignsTip = true,
  hasSeenFullAutoMarksTip = true,
  hasSeenSmallAlifTip = true,
  onDismissAutoSignsTip,
  onEnableFullLevel,
  onDismissFullAutoMarksTip,
  onDismissSmallAlifTip,
  onChange,
  onCheck,
  onHint,
  onOrder,
  firstTime = false,
  expectedAt = (_, index) => index,
  together,
  prevLabel,
  prevTail,
  joiningNote,
}: LettersPracticeProps) {
  const [cueExpanded, setCueExpanded] = useState(false);
  const [dismissedHintWord, setDismissedHintWord] = useState<number | null>(null);
  const [physicalPress, setPhysicalPress] = useState<{ id: string; tick: number } | null>(null);
  const viewportW = useViewportWidth();

  const parts = useMemo(() => partsFor(words, level), [words, level]);
  const safePartIdx = Math.max(0, Math.min(parts.length - 1, activePart));
  const currentPart = parts[safePartIdx] ?? { fromWord: 0, toWord: words.length, keys: [] };
  const { positionalMap } = useMemo(
    () => computeKeyboardLayout(currentPart.keys, viewportW),
    [currentPart.keys, viewportW]
  );

  const safeTyped: TypedWord[] = typedWords.length > 0 ? typedWords : [{ keys: [] }];
  const safeActiveIdx = Math.max(0, Math.min(safeTyped.length - 1, activeWord));
  const dueIdx = expectedAt(safeTyped, safeActiveIdx);

  // Reset per-visit dismissal when moving to another word or when Hint is tapped again.
  const prevActiveRef = useRef(safeActiveIdx);
  useEffect(() => {
    if (prevActiveRef.current !== safeActiveIdx) {
      prevActiveRef.current = safeActiveIdx;
      setDismissedHintWord(null);
    }
  }, [safeActiveIdx]);

  const prevOpenTickRef = useRef(hintOpenTick);
  useEffect(() => {
    if (prevOpenTickRef.current !== hintOpenTick) {
      prevOpenTickRef.current = hintOpenTick;
      setDismissedHintWord(null);
    }
  }, [hintOpenTick]);

  const hasTyped = safeTyped.some((w) => w.keys.length > 0);
  // Hints alone are no writing.
  const canCheck = hasTyped;
  const canBackspace =
    (safeTyped[safeActiveIdx]?.keys.length ?? 0) > 0 || safeActiveIdx > 0;

  const sizeClass =
    words.length > 18 ? 'is-long' : words.length > 8 ? 'is-medium' : '';

  const guidedMarks = useMemo(() => {
    const map = new Map<number, Mark>();
    if (feedbackStyle !== 'guided') return map;
    for (let i = 0; i < safeTyped.length; i += 1) {
      if (i === safeActiveIdx) continue;
      const tw = safeTyped[i];
      if (!tw || tw.keys.length === 0) continue;
      const expected = words[i];
      if (!expected) {
        map.set(i, 'wrong');
        continue;
      }
      const r = checkWord(tw.keys, expected, level);
      map.set(i, r.mark);
    }
    return map;
  }, [feedbackStyle, safeTyped, safeActiveIdx, words, level]);

  const handleKeyPress = useCallback(
    (key: ComposeKey) => {
      onChange((prev) => {
        const curTyped = prev.typedWords.length > 0 ? prev.typedWords : [{ keys: [] }];
        const idx = Math.max(0, Math.min(curTyped.length - 1, prev.activeWord));
        const next = curTyped.map((w) => ({ keys: [...w.keys] }));
        if (!next[idx]) next[idx] = { keys: [] };
        next[idx].keys.push(key.id);
        return { typedWords: next, activeWord: idx };
      });
    },
    [onChange]
  );

  const partForWord = useCallback(
    (wordIdx: number): number => {
      for (let p = 0; p < parts.length; p += 1) {
        if (wordIdx >= parts[p]!.fromWord && wordIdx < parts[p]!.toWord) return p;
      }
      return Math.max(0, parts.length - 1);
    },
    [parts]
  );

  // Space and Delete build on the newest state, like the letter keys, so a tap that
  // lands before the screen has redrawn is never overwritten.
  const handleSpace = useCallback(() => {
    if (feedbackStyle === 'guided') {
      const keys = safeTyped[safeActiveIdx]?.keys ?? [];
      const expected = words[safeActiveIdx];
      if (expected && !guidedWrongWords.includes(safeActiveIdx) && isWrongWord(keys, expected, level)) {
        hapticTick(haptics, 'error');
      }
    }
    onChange((prev) => {
      const typed = prev.typedWords.length > 0 ? prev.typedWords : [{ keys: [] }];
      const idx = Math.max(0, Math.min(typed.length - 1, prev.activeWord));
      const keys = typed[idx]!.keys;
      if (keys.length === 0) return {};

      const next = typed.map((w) => ({ keys: [...w.keys] }));
      const nextIdx = idx + 1;
      if (nextIdx >= next.length) next.push({ keys: [] });

      // Automatically advance to the next part once this part's words are finished
      const part = Math.max(0, Math.min(parts.length - 1, prev.activePart));
      const due = expectedAt(next, nextIdx);
      const nextPart = together
        ? // Keys chosen by hand stay, until the words themselves go on to other ones.
          partForWord(due) === partForWord(expectedAt(next, idx))
          ? part
          : partForWord(due)
        : part < parts.length - 1 && nextIdx >= parts[part]!.toWord
          ? part + 1
          : part;

      const expected = words[idx];
      const newlyWrong =
        feedbackStyle === 'guided' &&
        !!expected &&
        !prev.guidedWrongWords.includes(idx) &&
        isWrongWord(keys, expected, level);
      return {
        typedWords: next,
        activeWord: nextIdx,
        activePart: nextPart,
        guidedWrongWords: newlyWrong ? [...prev.guidedWrongWords, idx] : prev.guidedWrongWords,
      };
    });
  }, [safeTyped, safeActiveIdx, feedbackStyle, words, level, guidedWrongWords, haptics, parts, onChange, together, expectedAt, partForWord]);

  const handleBackspace = useCallback(() => {
    onChange((prev) => {
      const next = (prev.typedWords.length > 0 ? prev.typedWords : [{ keys: [] }]).map((w) => ({
        keys: [...w.keys],
      }));
      const idx = Math.max(0, Math.min(next.length - 1, prev.activeWord));
      const cur = next[idx]!;
      if (cur.keys.length > 0) {
        cur.keys.pop();
        return { typedWords: next, activeWord: idx };
      }
      if (idx === 0) return {};
      if (idx === next.length - 1) next.pop();
      const targetWord = idx - 1;
      return { typedWords: next, activeWord: targetWord, activePart: partForWord(expectedAt(next, targetWord)) };
    });
  }, [onChange, partForWord, expectedAt]);

  // Hold-to-repeat stops at the start of the active word so a long press never
  // races backward across earlier words unexpectedly.
  const typedRef = useRef(safeTyped);
  typedRef.current = safeTyped;
  const activeIdxRef = useRef(safeActiveIdx);
  activeIdxRef.current = safeActiveIdx;

  const handleBackspaceRepeat = useCallback((): boolean => {
    const idx = activeIdxRef.current;
    const len = typedRef.current[idx]?.keys.length ?? 0;
    if (len <= 0) return false;
    onChange((prev) => {
      const next = (prev.typedWords.length > 0 ? prev.typedWords : [{ keys: [] }]).map((w) => ({
        keys: [...w.keys],
      }));
      const curIdx = Math.max(0, Math.min(next.length - 1, prev.activeWord));
      const cur = next[curIdx]!;
      if (cur.keys.length <= 0) return {};
      cur.keys.pop();
      return { typedWords: next, activeWord: curIdx };
    });
    return len - 1 > 0;
  }, [onChange]);

  const showPart = (part: number) =>
    onChange({
      activePart: part,
      // Of several ayahs only the keys change: nobody can say where in the writing that part begins.
      ...(together ? {} : { activeWord: Math.max(0, Math.min(safeTyped.length - 1, parts[part]!.fromWord)) }),
    });

  const handleSelectWord = (idx: number) => {
    onChange({ activeWord: idx, activePart: partForWord(expectedAt(safeTyped, idx)) });
  };

  const handlePhysicalKey = useCallback((key: ComposeKey) => {
    setPhysicalPress((prev) => ({ id: key.id, tick: (prev?.tick ?? 0) + 1 }));
  }, []);

  const handlePrevPart = useCallback(() => {
    if (safePartIdx > 0) showPart(safePartIdx - 1);
  }, [safePartIdx, showPart]);

  const handleNextPart = useCallback(() => {
    if (safePartIdx < parts.length - 1) showPart(safePartIdx + 1);
  }, [safePartIdx, parts.length, showPart]);

  useLetterKeys({
    keys: currentPart.keys,
    positionalMap,
    haptics,
    onKey: handleKeyPress,
    onPhysicalKey: handlePhysicalKey,
    onSpace: handleSpace,
    onBackspace: handleBackspace,
    onEnter: canCheck ? onCheck : undefined,
    onHint,
    onPrevPart: parts.length > 1 ? handlePrevPart : undefined,
    onNextPart: parts.length > 1 ? handleNextPart : undefined,
  });

  const displayCount = safeTyped.length;
  const activeWordExpected = words[dueIdx];
  const isActiveInCurrentPart = dueIdx >= currentPart.fromWord && dueIdx < currentPart.toWord;
  const onlyMeaning = meaningHints.includes(dueIdx);
  const activeMeaning = onlyMeaning ? meaningOf?.(dueIdx) : undefined;
  const isActiveHintVisible =
    !!activeWordExpected &&
    // A meaning that is not on the device any more is not replaced by the word before it is asked for.
    (!onlyMeaning || activeMeaning !== undefined) &&
    isActiveInCurrentPart &&
    hintedWords.includes(dueIdx) &&
    dismissedHintWord !== safeActiveIdx;

  const heroRef = useRef<HTMLDivElement | null>(null);
  const cueRef = useRef<HTMLButtonElement | null>(null);
  const wordsRef = useRef<HTMLDivElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const spacedRef = useRef<HTMLElement | null>(null);

  /**
   * On the first line the hint has its place above the writing. Further down, room opens above the
   * line being written: the lines before it move up, the word and the keys stay where they are.
   */
  const placeHint = useCallback(() => {
    const box = wordsRef.current;
    const word = box?.querySelector<HTMLElement>('.compose-word.is-active');
    const first = box?.firstElementChild as HTMLElement | null | undefined;
    if (!word || !first) return;
    const strip = stripRef.current;
    const before = word.getBoundingClientRect().top;
    const below = word.offsetTop > first.offsetTop + first.offsetHeight / 2;
    if (spacedRef.current !== word) spacedRef.current?.style.removeProperty('margin-top');
    spacedRef.current = word;
    if (strip && below) {
      strip.classList.add('is-beside');
      word.style.marginTop = `${strip.offsetHeight + 4}px`;
      const slot = strip.parentElement!.getBoundingClientRect();
      const at = word.getBoundingClientRect();
      const left = at.left + at.width / 2 - slot.left - strip.offsetWidth / 2;
      strip.style.top = `${at.top - slot.top - strip.offsetHeight - 4}px`;
      strip.style.left = `${Math.max(0, Math.min(slot.width - strip.offsetWidth, left))}px`;
    } else {
      word.style.removeProperty('margin-top');
      strip?.classList.remove('is-beside');
      strip?.removeAttribute('style');
    }
    const moved = word.getBoundingClientRect().top - before;
    if (moved !== 0) window.scrollBy({ top: moved, behavior: 'instant' });
  }, []);

  useLayoutEffect(placeHint, [placeHint, isActiveHintVisible, onlyMeaning, activeMeaning, safeActiveIdx, safeTyped]);

  useEffect(() => {
    const box = wordsRef.current;
    if (!isActiveHintVisible || !box) return;
    const watch = new ResizeObserver(placeHint);
    watch.observe(box);
    return () => watch.disconnect();
  }, [isActiveHintVisible, placeHint]);

  // The word being written, and its hint, never slip behind the keys or the top bar.
  const lengthHere = safeTyped[safeActiveIdx]?.keys.length ?? 0;
  const cueStays = !!together?.cueOpen;
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const hero = heroRef.current;
      const word = hero?.querySelector('.compose-word.is-active')?.getBoundingClientRect();
      const dock = hero?.parentElement?.querySelector('.kb-dock')?.getBoundingClientRect();
      if (!hero || !word || !dock) return;
      const beside = dock.left >= hero.getBoundingClientRect().right - 1;
      const bar = document.querySelector('.practice-topbar')?.getBoundingClientRect().bottom ?? 0;
      const top = bar + (cueStays && !beside ? (cueRef.current?.offsetHeight ?? 0) : 0) + 8;
      // Room for the line with the parts below it.
      const under = word.bottom + 44 - (beside ? window.innerHeight : dock.top);
      const from = Math.min(word.top, stripRef.current?.getBoundingClientRect().top ?? word.top);
      const by = under > 0 ? under : from < top ? Math.max(from - top, under) : 0;
      if (by !== 0) window.scrollBy({ top: by, behavior: 'instant' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [safeActiveIdx, lengthHere, safeTyped.length, hintOpenTick, cueStays]);

  const hasSettledWord = useMemo(() => {
    if (feedbackStyle !== 'guided') return false;
    for (const [idx, mark] of guidedMarks.entries()) {
      if (mark === 'correct' && words[idx]) return true;
    }
    return false;
  }, [feedbackStyle, guidedMarks, words]);

  const hasSettledAutoSignWord = useMemo(() => {
    if (feedbackStyle !== 'guided' || level !== 'full') return false;
    for (const [idx, mark] of guidedMarks.entries()) {
      if (mark === 'correct' && words[idx] && hasAutoAttachedSigns(wordHafs(words[idx]))) {
        return true;
      }
    }
    return false;
  }, [feedbackStyle, level, guidedMarks, words]);

  // One note at a time: the one about what was just typed comes first.
  const smallAlifWord = useMemo(() => {
    if (level !== 'letters' || hasSeenSmallAlifTip) return undefined;
    return words.find(
      (word, idx) => guidedMarks.get(idx) === 'correct' && wroteSmallAlifInFull(safeTyped[idx]!.keys, word)
    );
  }, [level, hasSeenSmallAlifTip, guidedMarks, words, safeTyped]);
  const showAutoSignsTip =
    level === 'letters' && !hasSeenAutoSignsTip && hasSettledWord && !smallAlifWord;
  const showFullAutoMarksTip =
    level === 'full' && !hasSeenFullAutoMarksTip && hasSettledAutoSignWord;

  const cueText = (cueLang === 'bn' ? bnCue : enCue) ?? '';
  const [cueIsLong, setCueIsLong] = useState(false);
  const cueShown = !together || together.cueOpen;
  useLayoutEffect(() => {
    const line = cueRef.current?.querySelector('.cue-line-en, .cue-line-bn');
    if (!line) return;
    const measure = () =>
      setCueIsLong(line.scrollHeight > parseFloat(getComputedStyle(line).lineHeight) * (together ? 4 : 2) + 2);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(line);
    return () => watch.disconnect();
  }, [cueText, cueShown, !together]);
  const partPct = parts.length > 0 ? Math.round(((safePartIdx + 1) / parts.length) * 100) : 100;

  return (
    <div className="letters-stage" data-testid="letters-stage">
      {/* Cue near the top, answer line close to the keys */}
      <div className={`compose-hero ${together ? 'is-together' : ''}`} ref={heroRef}>
        <div className="compose-cue-top">
          {together && (
            <div className="together-head" data-testid="together-head">
              <span className="together-label tabular">{together.label}</span>
              <button type="button" className="text-btn" onClick={together.onCue} aria-expanded={together.cueOpen} data-testid="together-cue">
                {together.cueOpen ? 'Hide translation' : 'Translation'}
              </button>
              <button type="button" className="text-btn" onClick={together.onOneByOne} data-testid="one-by-one">
                One by one
              </button>
            </div>
          )}
          {cueShown && <button
            ref={cueRef}
            type="button"
            className={`cue-group ${cueExpanded ? '' : 'is-collapsed'}`}
            onClick={() => cueIsLong && setCueExpanded((v) => !v)}
            aria-expanded={cueIsLong ? cueExpanded : undefined}
            aria-label="Translation cue"
          >
            {joiningNote && (
              <p className="muted" style={{ margin: 0, fontSize: '0.875rem' }}>
                {joiningNote}
              </p>
            )}
            {cueLang === 'en' && enCue && (
              <p className="cue-line-en">
                {enCue}
                {endsMidSentence(enCue) && <span aria-hidden="true">...</span>}
              </p>
            )}
            {cueLang === 'bn' && bnCue && (
              <p className="cue-line-bn">
                {bnCue}
                {endsMidSentence(bnCue) && <span aria-hidden="true">...</span>}
              </p>
            )}
            {cueIsLong && (
              <span className="cue-expand-hint">
                {cueExpanded ? 'Show less' : 'Read full cue'}
                {cueExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </span>
            )}
          </button>}

          {prevTail && (
            <div className="stack-xs" style={{ alignItems: 'center' }}>
              <span className="muted" style={{ fontSize: '0.75rem' }}>
                {prevLabel ?? 'Previous ayah'}
              </span>
              <div className="ar-text" style={{ fontSize: '1.75rem', opacity: 0.72 }}>
                {prevTail}
              </div>
            </div>
          )}
        </div>

        <div className="compose-answer-bottom">
          {/* Dedicated quiet hint area above the first writing line. Always reserves its height
              so the keyboard and writing line never jump when a hint opens or closes.
              Further down the hint moves to the line being written (placeHint). */}
          <div
            className="compose-hint-slot"
            aria-live="polite"
            aria-atomic="true"
            data-testid="compose-hint-slot"
          >
            {isActiveHintVisible && activeWordExpected && (
              <div className="compose-hint-strip" ref={stripRef} data-testid="compose-hint-strip">
                <span className="compose-hint-label">Hint</span>
                {onlyMeaning ? (
                  <span className="compose-hint-meaning">
                    <span lang={cueLang} dir="auto" translate="no" data-testid="hint-meaning">
                      {activeMeaning}
                    </span>
                    <span className="compose-hint-more">Press again for the word</span>
                  </span>
                ) : (
                  <span className="compose-hint-text" dir="rtl" lang="ar" data-testid="compose-hint-text">
                    {wordHafs(activeWordExpected)}
                  </span>
                )}
                <button
                  type="button"
                  className="compose-hint-close"
                  aria-label="Hide hint"
                  data-testid="hint-close-btn"
                  onClick={() => setDismissedHintWord(safeActiveIdx)}
                >
                  <X size={15} strokeWidth={1.8} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          <div
            ref={wordsRef}
            className={`compose-words ${sizeClass} ${!hasTyped ? 'is-start' : ''}`}
            data-testid="compose-words"
            dir="rtl"
            lang="ar"
          >
            {Array.from({ length: displayCount }, (_, idx) => {
              const tw = safeTyped[idx];
              const isActive = idx === safeActiveIdx;
              const gMark = guidedMarks.get(idx);
              const wasWrongBefore = feedbackStyle === 'guided' && guidedWrongWords.includes(idx);
              const isSettled = feedbackStyle === 'guided' && gMark === 'correct' && !!words[idx];

              // The writing line only ever holds what the person typed, or a finished right
              // word settled gently into its mushaf form in Guided style.
              // Never call displayWord or wordProgress before Check in From memory style.
              let text = '';
              if (isSettled && words[idx]) {
                text = wordHafs(words[idx]);
              } else if (tw) {
                text = displayWordUnchecked(tw.keys);
              }

              const isExtraWord = feedbackStyle === 'guided' && idx >= words.length && !!tw && tw.keys.length > 0;
              const cls = [
                'compose-word',
                !text ? 'is-empty' : '',
                isActive ? 'is-active' : '',
                isSettled ? 'is-settled' : '',
                gMark === 'correct' && !wasWrongBefore ? 'is-correct' : '',
                gMark === 'correct' && wasWrongBefore ? 'is-close' : '',
                gMark === 'close' ? 'is-close' : '',
                gMark === 'wrong' ? 'is-wrong' : '',
                isExtraWord ? 'is-extra' : '',
              ]
                .filter(Boolean)
                .join(' ');

              return (
                <button
                  key={idx}
                  type="button"
                  className={cls}
                  onClick={() => handleSelectWord(idx)}
                  data-testid={`compose-word-${idx}`}
                  data-guided-mark={gMark ?? undefined}
                  data-settled={isSettled ? 'true' : undefined}
                  data-extra={isExtraWord ? 'true' : undefined}
                  aria-current={isActive ? 'true' : undefined}
                  data-ayah-end={together?.ends.get(idx)}
                  aria-label={`${
                    isExtraWord
                      ? `Extra word ${idx + 1}: ${text}`
                      : text
                        ? `Word ${idx + 1}: ${text}`
                        : `Word ${idx + 1}, empty`
                  }${together?.ends.has(idx) ? `. End of ayah ${together.ends.get(idx)}` : ''}`}
                >
                  {text || '\u00a0'}
                  {together?.ends.has(idx) && <AyahMark ayah={together.ends.get(idx)!} silent />}
                </button>
              );
            })}
          </div>

          {parts.length > 1 && (
            <div className="part-progress-wrap" role="group" aria-label="Ayah parts">
              <button
                type="button"
                className="part-nav-btn"
                aria-label="Previous part"
                disabled={safePartIdx <= 0}
                data-testid="part-prev-btn"
                onClick={() => {
                  showPart(Math.max(0, safePartIdx - 1));
                }}
              >
                <ChevronLeft size={13} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <div className="part-progress-track">
                <div className="part-progress-fill" style={{ width: `${partPct}%` }} />
              </div>
              <span
                className="part-progress-count tabular"
                data-testid="part-indicator"
                aria-label={`Part ${safePartIdx + 1} of ${parts.length}`}
              >
                {safePartIdx + 1} / {parts.length}
              </span>
              <button
                type="button"
                className="part-nav-btn"
                aria-label="Next part"
                disabled={safePartIdx >= parts.length - 1}
                data-testid="part-next-btn"
                onClick={() => {
                  showPart(Math.min(parts.length - 1, safePartIdx + 1));
                }}
              >
                <ChevronRight size={13} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>
          )}

          {!hasTyped && (firstTime || onOrder) && (
            <div className="compose-prompt-hint">
              {firstTime && 'Tap the letters for each word, then Space'}
              {onOrder && (
                <button type="button" className="text-btn" onClick={onOrder} data-testid="order-words-btn">
                  Put the words in order
                </button>
              )}
            </div>
          )}

          {smallAlifWord && (
            <SmallAlifTip word={smallAlifWord} lang={cueLang} onDismiss={onDismissSmallAlifTip} />
          )}

          {showAutoSignsTip && (
            <div className="context-tip compose-auto-tip" role="status" data-testid="auto-signs-tip">
              <span>
                The small signs are added for you. To write them yourself, turn on vowel marks.
              </span>
              <div className="compose-auto-tip-actions">
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  data-testid="auto-signs-enable-btn"
                  onClick={() => onEnableFullLevel?.()}
                >
                  Turn on vowel marks
                </button>
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  data-testid="auto-signs-dismiss-btn"
                  onClick={() => onDismissAutoSignsTip?.()}
                >
                  Got it
                </button>
              </div>
            </div>
          )}

          {showFullAutoMarksTip && (
            <div className="context-tip compose-auto-tip" role="status" data-testid="full-auto-marks-tip">
              <span>
                Signs without a key are added for you.
              </span>
              <div className="compose-auto-tip-actions">
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  data-testid="full-auto-marks-dismiss-btn"
                  onClick={() => onDismissFullAutoMarksTip?.()}
                >
                  Got it
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom: Tactile keyboard */}
      <LetterKeyboard
        keys={currentPart.keys}
        cueLang={cueLang}
        haptics={haptics}
        onKey={handleKeyPress}
        onSpace={handleSpace}
        onBackspace={handleBackspace}
        onBackspaceRepeat={handleBackspaceRepeat}
        onCheck={onCheck}
        canBackspace={canBackspace}
        canCheck={canCheck}
        shortcutMap={positionalMap}
        physicalPress={physicalPress}
      />
    </div>
  );
}
