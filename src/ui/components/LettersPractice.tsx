import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import type { ComposeKey, ComposeLevel, Mark, TypedWord, WordUnit } from '../../types';
import type { CueLanguage, FeedbackStyle } from '../../db';
import {
  checkWord,
  displayWordUnchecked,
  fromKeyboard,
  partsFor,
  wordProgress,
} from '../services';
import { endsMidSentence } from '../utils/format';
import { hapticTick } from '../utils/haptics';
import { LetterKeyboard } from './LetterKeyboard';

function wordHafs(w: WordUnit): string {
  return (w as { h?: string }).h ?? w.u;
}

/** Guided style: this finished word can no longer count as right the first time. */
function isWrongWord(keys: readonly string[], expected: WordUnit, level: ComposeLevel): boolean {
  if (keys.length === 0) return false;
  const progress = wordProgress(keys, expected, level);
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
  hintsUsed: number;
  typedWords: TypedWord[];
  activeWord: number;
  activePart: number;
  guidedWrongWords: number[];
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
  prevLabel?: string;
  prevTailText?: string;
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
  hintsUsed,
  typedWords,
  activeWord,
  activePart,
  guidedWrongWords,
  onChange,
  onCheck,
  prevLabel,
  prevTailText,
  joiningNote,
}: LettersPracticeProps) {
  const [cueExpanded, setCueExpanded] = useState(false);

  const parts = useMemo(() => partsFor(words, level), [words, level]);
  const safePartIdx = Math.max(0, Math.min(parts.length - 1, activePart));
  const currentPart = parts[safePartIdx] ?? { fromWord: 0, toWord: words.length, keys: [] };

  const safeTyped: TypedWord[] = typedWords.length > 0 ? typedWords : [{ keys: [] }];
  const safeActiveIdx = Math.max(0, Math.min(safeTyped.length - 1, activeWord));

  const hasTyped = safeTyped.some((w) => w.keys.length > 0);
  const canCheck = hasTyped || hintsUsed > 0;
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
      const partDone = part < parts.length - 1 && nextIdx >= parts[part]!.toWord;

      const expected = words[idx];
      const newlyWrong =
        feedbackStyle === 'guided' &&
        !!expected &&
        !prev.guidedWrongWords.includes(idx) &&
        isWrongWord(keys, expected, level);
      return {
        typedWords: next,
        activeWord: nextIdx,
        activePart: partDone ? part + 1 : part,
        guidedWrongWords: newlyWrong ? [...prev.guidedWrongWords, idx] : prev.guidedWrongWords,
      };
    });
  }, [safeTyped, safeActiveIdx, feedbackStyle, words, level, guidedWrongWords, haptics, parts, onChange]);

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
      const part = Math.max(0, Math.min(parts.length - 1, prev.activePart));
      const goesBack = part > 0 && idx - 1 < parts[part]!.fromWord;
      return { typedWords: next, activeWord: idx - 1, activePart: goesBack ? part - 1 : part };
    });
  }, [onChange, parts]);

  const handleSelectWord = (idx: number) => {
    let targetPart = safePartIdx;
    for (let p = 0; p < parts.length; p += 1) {
      if (idx >= parts[p].fromWord && idx < parts[p].toWord) {
        targetPart = p;
        break;
      }
    }
    onChange({ activeWord: idx, activePart: targetPart });
  };

  useEffect(() => {
    const partIds = new Set(currentPart.keys.map((k) => k.id));
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
        return;
      }
      if (e.key === ' ') {
        if (target?.tagName === 'BUTTON') return;
        e.preventDefault();
        handleSpace();
        return;
      }
      if (e.key === 'Enter' && target?.tagName !== 'BUTTON') {
        if (canCheck) {
          e.preventDefault();
          onCheck();
        }
        return;
      }
      if (e.key.length === 1) {
        const keyId = fromKeyboard(e.key);
        if (keyId && partIds.has(keyId)) {
          const matched = currentPart.keys.find((k) => k.id === keyId);
          if (matched) {
            e.preventDefault();
            hapticTick(haptics, 'tap');
            handleKeyPress(matched);
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentPart.keys, handleBackspace, handleKeyPress, handleSpace, haptics, canCheck, onCheck]);

  const displayCount = Math.max(safeTyped.length, hintsUsed);
  const cueIsLong = ((enCue?.length ?? 0) + (bnCue?.length ?? 0)) > 160;
  const partPct = parts.length > 0 ? Math.round(((safePartIdx + 1) / parts.length) * 100) : 100;

  return (
    <div className="letters-stage" data-testid="letters-stage">
      {/* Cue near the top, answer line close to the keys */}
      <div className="compose-hero">
        <div className="compose-cue-top">
          <button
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
          </button>

          {prevTailText && (
            <div className="stack-xs" style={{ alignItems: 'center' }}>
              <span className="muted" style={{ fontSize: '0.75rem' }}>
                {prevLabel ?? 'Previous ayah'}
              </span>
              <div className="ar-text" style={{ fontSize: '1.75rem', opacity: 0.72 }}>
                {prevTailText}
              </div>
            </div>
          )}
        </div>

        <div className="compose-answer-bottom">
          <div
            className={`compose-words ${sizeClass} ${!hasTyped && hintsUsed === 0 ? 'is-start' : ''}`}
            data-testid="compose-words"
            dir="rtl"
            lang="ar"
          >
            {Array.from({ length: displayCount }, (_, idx) => {
              const tw = safeTyped[idx];
              const isHinted = idx < hintsUsed;
              const isActive = idx === safeActiveIdx;
              const gMark = guidedMarks.get(idx);
              const wasWrongBefore = feedbackStyle === 'guided' && guidedWrongWords.includes(idx);

              // Never call displayWord or wordProgress before Check in From memory style.
              let text = '';
              if (isHinted && words[idx] && (!tw || tw.keys.length === 0)) {
                text = wordHafs(words[idx]);
              } else if (feedbackStyle === 'guided' && gMark === 'correct' && words[idx]) {
                text = wordHafs(words[idx]);
              } else if (tw) {
                text = displayWordUnchecked(tw.keys);
              }

              const isExtraWord = feedbackStyle === 'guided' && idx >= words.length && !!tw && tw.keys.length > 0;
              const cls = [
                'compose-word',
                !text ? 'is-empty' : '',
                isActive ? 'is-active' : '',
                isHinted && !gMark ? 'is-hint' : '',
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
                  data-extra={isExtraWord ? 'true' : undefined}
                  aria-current={isActive ? 'true' : undefined}
                  aria-label={
                    isExtraWord
                      ? `Extra word ${idx + 1}: ${text}`
                      : text
                        ? `Word ${idx + 1}: ${text}`
                        : `Word ${idx + 1}, empty`
                  }
                >
                  {text || (isActive && !hasTyped && hintsUsed === 0 ? (
                    <span className="compose-empty-label" dir="ltr">Word 1 appears here</span>
                  ) : '\u00a0')}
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
                  const idx = Math.max(0, safePartIdx - 1);
                  onChange({
                    activePart: idx,
                    activeWord: Math.max(0, Math.min(safeTyped.length - 1, parts[idx].fromWord)),
                  });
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
                  const idx = Math.min(parts.length - 1, safePartIdx + 1);
                  onChange({
                    activePart: idx,
                    activeWord: Math.max(0, Math.min(safeTyped.length - 1, parts[idx].fromWord)),
                  });
                }}
              >
                <ChevronRight size={13} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>
          )}

          {!hasTyped && hintsUsed === 0 && (
            <div className="compose-prompt-hint">
              Tap the letters for each word, then Space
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
        onCheck={onCheck}
        canBackspace={canBackspace}
        canCheck={canCheck}
      />
    </div>
  );
}
