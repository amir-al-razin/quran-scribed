import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Delete, Keyboard } from 'lucide-react';
import type { ComposeKey } from '../../types';
import type { CueLanguage } from '../../db';
import { hapticTick } from '../utils/haptics';
import {
  chooseCols,
  computeKeyboardLayout,
  useDesktopShortcuts,
  useViewportWidth,
  type PositionalKeyMap,
} from '../utils/letterKeys';
import { MARK_SHAPES, YA_DOTS } from './markShapes';

export { chooseCols };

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
  /** Desktop-only shortcut corner badges (shown via CSS media query). */
  shortcutMap?: PositionalKeyMap;
  /** Brief pressed feedback triggered by a physical key press. */
  physicalPress?: { id: string; tick: number } | null;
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
  shortcutMap,
  physicalPress = null,
}: LetterKeyboardProps) {
  const [pressedId, setPressedId] = useState<string | null>(null);
  const pressTimerRef = useRef<number | null>(null);
  const lastPointerDownAt = useRef<Record<string, number>>({});
  const repeatDelayRef = useRef<number | null>(null);
  const repeatIntervalRef = useRef<number | null>(null);
  const onBackspaceRef = useRef(onBackspace);
  onBackspaceRef.current = onBackspace;
  const onBackspaceRepeatRef = useRef(onBackspaceRepeat);
  onBackspaceRepeatRef.current = onBackspaceRepeat;
  const canBackspaceRef = useRef(canBackspace);
  canBackspaceRef.current = canBackspace;

  const flashPressed = (id: string, ms = 100) => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    setPressedId(id);
    pressTimerRef.current = window.setTimeout(() => {
      pressTimerRef.current = null;
      setPressedId((cur) => (cur === id ? null : cur));
    }, ms);
  };

  useEffect(() => {
    if (!physicalPress) return;
    flashPressed(physicalPress.id, 100);
  }, [physicalPress]);

  useEffect(() => {
    return () => {
      if (pressTimerRef.current !== null) {
        window.clearTimeout(pressTimerRef.current);
        pressTimerRef.current = null;
      }
    };
  }, []);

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
  const viewportW = useViewportWidth();
  const desktopShortcuts = useDesktopShortcuts();
  const { letters, marks, letterCols, markCols } = useMemo(
    () => computeKeyboardLayout(keys, viewportW),
    [keys, viewportW]
  );

  const keyAriaName = (k: ComposeKey): string => {
    if (cueLang === 'bn') return k.name.bn;
    return k.name.en;
  };

  const triggerKey = (k: ComposeKey) => {
    hapticTick(haptics, 'tap');
    flashPressed(k.id, 80);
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
              const shortcut = desktopShortcuts ? shortcutMap?.idToShortcut.get(k.id) : undefined;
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
                  data-shortcut={shortcut}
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
                  {shortcut && (
                    <span className="kb-key-badge" aria-hidden="true">
                      {shortcut.toUpperCase()}
                    </span>
                  )}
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
            className={`kb-grid is-marks${markCols > 7 ? ' is-wide-marks' : ''}`}
            style={{ gridTemplateColumns: `repeat(${markCols}, minmax(0, 1fr))` }}
          >
            {marks.map((k) => {
              const isPressed = pressedId === k.id;
              const shortcut = desktopShortcuts ? shortcutMap?.idToShortcut.get(k.id) : undefined;
              return (
                <button
                  key={k.id}
                  type="button"
                  className={`kb-key is-mark ${isPressed ? 'is-pressed' : ''}`}
                  aria-label={keyAriaName(k)}
                  data-key-id={k.id}
                  data-key-kind="mark"
                  data-shortcut={shortcut}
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
                  {shortcut && (
                    <span className="kb-key-badge" aria-hidden="true">
                      {shortcut.toUpperCase()}
                    </span>
                  )}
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
            <Keyboard size={14} strokeWidth={1.6} aria-hidden="true" />
            <span>Shown keys or Arabic · / hint · Enter check</span>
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
