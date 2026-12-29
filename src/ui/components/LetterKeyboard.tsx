import { useEffect, useRef, useState } from 'react';
import { Check, Delete, Keyboard } from 'lucide-react';
import type { ComposeKey } from '../../types';
import type { CueLanguage } from '../../db';
import { hapticTick } from '../utils/haptics';
import { MARK_SHAPES, YA_DOTS } from './markShapes';

interface LetterKeyboardProps {
  keys: ComposeKey[];
  cueLang: CueLanguage;
  haptics: boolean;
  onKey: (key: ComposeKey) => void;
  onSpace: () => void;
  onBackspace: () => void;
  onBackspaceRepeat?: () => boolean;
  onCheck: () => void;
  canBackspace: boolean;
  canCheck: boolean;
  checkLabel?: string;
  highlightKeyId?: string | null;
  highlightCheck?: boolean;
}

const MARK_SCALE = 56 / 2048;
const CIRCLE_Y = 25;

/** A vowel mark from the mushaf font, above or below a dotted circle that stands for the letter. */
function MarkSign({ id }: { id: string }) {
  const shape = MARK_SHAPES[id];
  if (!shape) return null;
  const [left, bottom, right, top] = shape.box;
  const isBelow = top < 0;
  // The outline is drawn y-up: put its near edge 10 units from the middle of the circle.
  const y = isBelow ? CIRCLE_Y + 10 + top * MARK_SCALE : CIRCLE_Y - 10 + bottom * MARK_SCALE;
  const x = 24 - ((left + right) / 2) * MARK_SCALE;
  return (
    <svg viewBox="0 -4 48 52" className="kb-mark-svg" aria-hidden="true">
      <circle className="kb-mark-circle" cx="24" cy={CIRCLE_Y} r="7.5" />
      <path fill="currentColor" d={shape.d} transform={`translate(${x} ${y}) scale(${MARK_SCALE} ${-MARK_SCALE})`} />
    </svg>
  );
}

/** The font draws a lone ya without dots. These are its own dots from a joined ya, a touch larger,
 * centred under the bowl with the same gap that the font leaves under a ba. */
function YaDots() {
  return (
    <svg viewBox="0 0 2048 1024" className="kb-ya" aria-hidden="true">
      <path
        className="kb-ya-dots"
        data-testid="kb-ya-dots"
        fill="currentColor"
        d={YA_DOTS}
        transform="translate(335 1322) scale(1.12 -1.12)"
      />
    </svg>
  );
}

export function chooseCols(count: number, containerWidth = 360): number {
  if (count <= 6) return Math.max(1, count);
  if (count <= 8) return 4;
  if (count <= 10) return 5;
  if (count <= 12) return 6;
  // 13 or 14 keys: avoid a lone orphan key in a third row.
  // At >= 352px wide, 7 columns with 4px gap keeps every key >= 44px in 2 balanced rows (7+6, 7+7).
  // On very narrow screens (e.g. 320px), 5 columns yields balanced 5+5+3 or 5+5+4 rows >= 52px wide.
  return containerWidth >= 352 ? 7 : 5;
}

export function LetterKeyboard({
  keys,
  cueLang,
  haptics,
  onKey,
  onSpace,
  onBackspace,
  onBackspaceRepeat,
  onCheck,
  canBackspace,
  canCheck,
  checkLabel = 'Check',
  highlightKeyId = null,
  highlightCheck = false,
}: LetterKeyboardProps) {
  const [pressedId, setPressedId] = useState<string | null>(null);
  const lastPointerDownAt = useRef<Record<string, number>>({});
  const repeatDelayRef = useRef<number | null>(null);
  const repeatIntervalRef = useRef<number | null>(null);
  const onBackspaceRef = useRef(onBackspace);
  onBackspaceRef.current = onBackspace;
  const onBackspaceRepeatRef = useRef(onBackspaceRepeat);
  onBackspaceRepeatRef.current = onBackspaceRepeat;
  const canBackspaceRef = useRef(canBackspace);
  canBackspaceRef.current = canBackspace;

  const stopBackspaceRepeat = () => {
    if (repeatDelayRef.current !== null) {
      window.clearTimeout(repeatDelayRef.current);
      repeatDelayRef.current = null;
    }
    if (repeatIntervalRef.current !== null) {
      window.clearInterval(repeatIntervalRef.current);
      repeatIntervalRef.current = null;
    }
  };

  useEffect(() => {
    if (!canBackspace) stopBackspaceRepeat();
  }, [canBackspace]);

  useEffect(() => {
    const onStop = () => stopBackspaceRepeat();
    window.addEventListener('pointerup', onStop);
    window.addEventListener('pointercancel', onStop);
    window.addEventListener('blur', onStop);
    document.addEventListener('visibilitychange', onStop);
    return () => {
      stopBackspaceRepeat();
      window.removeEventListener('pointerup', onStop);
      window.removeEventListener('pointercancel', onStop);
      window.removeEventListener('blur', onStop);
      document.removeEventListener('visibilitychange', onStop);
    };
  }, []);
  const markPointerDown = (key: string) => {
    lastPointerDownAt.current[key] = performance.now();
  };
  const consumePointerClick = (key: string): boolean => {
    const t = lastPointerDownAt.current[key] ?? 0;
    if (t > 0 && performance.now() - t < 500) {
      lastPointerDownAt.current[key] = 0;
      return true;
    }
    return false;
  };
  const [viewportW, setViewportW] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 360
  );

  useEffect(() => {
    const onResize = () => setViewportW(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const letters = keys.filter((k) => k.kind === 'letter');
  const marks = keys.filter((k) => k.kind === 'mark');
  const letterCols = chooseCols(letters.length, viewportW);
  const oneRowMarks = viewportW >= 352 ? 7 : 6;
  const markCols =
    marks.length <= oneRowMarks ? Math.max(1, marks.length) : chooseCols(marks.length, viewportW);

  const keyAriaName = (k: ComposeKey): string => {
    if (cueLang === 'bn') return k.name.bn;
    return k.name.en;
  };

  const triggerKey = (k: ComposeKey) => {
    hapticTick(haptics, 'tap');
    setPressedId(k.id);
    window.setTimeout(() => setPressedId((cur) => (cur === k.id ? null : cur)), 80);
    onKey(k);
  };

  return (
    <div className="kb-dock" role="group" aria-label="Letter keyboard" data-testid="letter-keyboard">
      <div className="kb-inner">
        {letters.length > 0 && (
          <div
            className="kb-grid"
            style={{ gridTemplateColumns: `repeat(${letterCols}, minmax(0, 1fr))` }}
          >
            {letters.map((k) => {
              const isPressed = pressedId === k.id;
              const isGuided = highlightKeyId === k.id;
              const isYa = k.id === 'L:ي';
              return (
                <button
                  key={k.id}
                  type="button"
                  className={[
                    'kb-key',
                    isPressed ? 'is-pressed' : '',
                    isGuided ? 'is-guided-next' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  aria-label={keyAriaName(k)}
                  data-key-id={k.id}
                  data-key-kind="letter"
                  data-guided-next={isGuided ? 'true' : undefined}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    markPointerDown(k.id);
                    triggerKey(k);
                  }}
                  onClick={(e) => {
                    if (consumePointerClick(k.id)) return;
                    if (e.detail === 0) triggerKey(k);
                  }}
                >
                  <span className="kb-letter-glyph-wrap" aria-hidden="true">
                    {isYa && <YaDots />}
                    <span className="kb-letter-glyph">{k.label}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {marks.length > 0 && (
          <div
            className="kb-grid"
            style={{ gridTemplateColumns: `repeat(${markCols}, minmax(0, 1fr))` }}
          >
            {marks.map((k) => {
              const isPressed = pressedId === k.id;
              return (
                <button
                  key={k.id}
                  type="button"
                  className={`kb-key is-mark ${isPressed ? 'is-pressed' : ''}`}
                  aria-label={keyAriaName(k)}
                  data-key-id={k.id}
                  data-key-kind="mark"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    markPointerDown(k.id);
                    triggerKey(k);
                  }}
                  onClick={(e) => {
                    if (consumePointerClick(k.id)) return;
                    if (e.detail === 0) triggerKey(k);
                  }}
                >
                  <MarkSign id={k.id} />
                </button>
              );
            })}
          </div>
        )}

        <div className="kb-actions-row">
          <button
            type="button"
            className="kb-action-btn"
            aria-label="Backspace"
            data-testid="kb-backspace"
            disabled={!canBackspace}
            onPointerDown={(e) => {
              e.preventDefault();
              markPointerDown('__backspace');
              hapticTick(haptics, 'tap');
              onBackspace();
              // Only repeat on real user holds so synthetic single pointerdown events
              // never loop indefinitely without a matching pointerup.
              if (e.isTrusted) {
                stopBackspaceRepeat();
                repeatDelayRef.current = window.setTimeout(() => {
                  repeatDelayRef.current = null;
                  repeatIntervalRef.current = window.setInterval(() => {
                    if (!canBackspaceRef.current) {
                      stopBackspaceRepeat();
                      return;
                    }
                    const keepGoing = onBackspaceRepeatRef.current
                      ? onBackspaceRepeatRef.current()
                      : (onBackspaceRef.current(), true);
                    if (!keepGoing) stopBackspaceRepeat();
                  }, 75);
                }, 420);
              }
            }}
            onPointerUp={stopBackspaceRepeat}
            onPointerCancel={stopBackspaceRepeat}
            onPointerLeave={stopBackspaceRepeat}
            onContextMenu={(e) => e.preventDefault()}
            onClick={(e) => {
              if (consumePointerClick('__backspace')) return;
              if (e.detail === 0) {
                hapticTick(haptics, 'tap');
                onBackspace();
              }
            }}
          >
            <Delete size={17} strokeWidth={1.6} aria-hidden="true" />
            <span>Delete</span>
          </button>

          <button
            type="button"
            className="kb-action-btn kb-space-btn"
            aria-label="Space"
            data-testid="kb-space"
            onPointerDown={(e) => {
              e.preventDefault();
              markPointerDown('__space');
              hapticTick(haptics, 'space');
              onSpace();
            }}
            onClick={(e) => {
              if (consumePointerClick('__space')) return;
              if (e.detail === 0) {
                hapticTick(haptics, 'space');
                onSpace();
              }
            }}
          >
            <span>Space</span>
          </button>
        </div>

        <div className="kb-check-row">
          <span className="kb-desktop-hint">
            <Keyboard size={15} strokeWidth={1.6} aria-hidden="true" />
            <span>Type with your Arabic keyboard</span>
          </span>
          <button
            type="button"
            className={`kb-check-btn ${highlightCheck ? 'is-guided-next' : ''}`}
            aria-label={checkLabel}
            data-testid="kb-check"
            data-guided-next={highlightCheck ? 'true' : undefined}
            disabled={!canCheck}
            onClick={() => {
              hapticTick(haptics, 'check');
              onCheck();
            }}
          >
            <Check size={16} strokeWidth={1.8} aria-hidden="true" />
            <span>{checkLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
