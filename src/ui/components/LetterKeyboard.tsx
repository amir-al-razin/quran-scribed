import { useEffect, useRef, useState } from 'react';
import { Check, Delete, Keyboard } from 'lucide-react';
import type { ComposeKey } from '../../types';
import type { CueLanguage } from '../../db';
import { hapticTick } from '../utils/haptics';

interface LetterKeyboardProps {
  keys: ComposeKey[];
  cueLang: CueLanguage;
  haptics: boolean;
  onKey: (key: ComposeKey) => void;
  onSpace: () => void;
  onBackspace: () => void;
  onCheck: () => void;
  canBackspace: boolean;
  canCheck: boolean;
  checkLabel?: string;
  highlightKeyId?: string | null;
  highlightCheck?: boolean;
}

const BELOW_MARKS = new Set(['\u0650', '\u064D', '\u0655', '\u0656']);

function isBelowMark(label: string): boolean {
  for (const ch of label) {
    if (BELOW_MARKS.has(ch)) return true;
  }
  return false;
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
  onCheck,
  canBackspace,
  canCheck,
  checkLabel = 'Check',
  highlightKeyId = null,
  highlightCheck = false,
}: LetterKeyboardProps) {
  const [pressedId, setPressedId] = useState<string | null>(null);
  const lastPointerDownAt = useRef<Record<string, number>>({});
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
  const markCols = Math.min(6, Math.max(1, marks.length));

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
              return (
                <button
                  key={k.id}
                  type="button"
                  className={`kb-key ${isPressed ? 'is-pressed' : ''} ${isGuided ? 'is-guided-next' : ''}`}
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
                  {k.label}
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
                  <span className="kb-mark-stack" aria-hidden="true">
                    <span className="kb-mark-carrier" />
                    <span
                      className={`kb-mark-glyph ${isBelowMark(k.label) ? 'is-below' : 'is-above'}`}
                    >
                      {'\u00A0' + k.label.replace(/^\u25CC/, '')}
                    </span>
                  </span>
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
            }}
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
