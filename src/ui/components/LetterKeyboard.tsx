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
  onBackspaceRepeat?: () => boolean;
  onCheck: () => void;
  canBackspace: boolean;
  canCheck: boolean;
  checkLabel?: string;
  highlightKeyId?: string | null;
  highlightCheck?: boolean;
}

const KEY_SHORT_LABELS: Readonly<Record<string, { en: string; bn: string }>> = {
  'L:ا': { en: 'alif', bn: 'আলিফ' },
  'L:أ': { en: 'hamza above', bn: 'উপরে হামজা' },
  'L:إ': { en: 'hamza below', bn: 'নিচে হামজা' },
  'L:آ': { en: 'madd', bn: 'মাদ্দা' },
  'L:ء': { en: 'hamza', bn: 'হামজা' },
  'L:ؤ': { en: 'waw hamza', bn: 'ওয়াও হামজা' },
  'L:ئ': { en: 'ya hamza', bn: 'ইয়া হামজা' },
  'L:ي': { en: 'ya', bn: 'ইয়া' },
  'L:ى': { en: 'alif maqsura', bn: 'আলিফ মাকসুরা' },
  'M:fatha': { en: 'fatha', bn: 'ফাতহা' },
  'M:damma': { en: 'damma', bn: 'দাম্মা' },
  'M:kasra': { en: 'kasra', bn: 'কাসরা' },
  'M:sukun': { en: 'sukun', bn: 'সুকূন' },
  'M:shadda': { en: 'shadda', bn: 'শাদ্দা' },
  'M:fathatan': { en: 'fathatan', bn: 'তানবীন ফাতহা' },
  'M:dammatan': { en: 'dammatan', bn: 'তানবীন দাম্মা' },
  'M:kasratan': { en: 'kasratan', bn: 'তানবীন কাসরা' },
  'M:dagger-alef': { en: 'standing alif', bn: 'খাড়া আলিফ' },
  'M:madda': { en: 'madd', bn: 'মাদ্দা' },
};

const ALIF_SIGN_KEYS = new Set(['L:أ', 'L:إ', 'L:آ']);

const BELOW_MARK_IDS = new Set(['M:kasra', 'M:kasratan']);

/**
 * Crisp inline SVG vowel/diacritic signs drawn directly above/below the dotted
 * circle carrier so fatha (slanted) and standing alif (upright vertical bar)
 * are instantly distinguishable at a glance across all screens and fonts.
 */
function MarkSign({ id }: { id: string }) {
  const stroke = {
    fill: 'none',
    stroke: 'currentColor',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };

  switch (id) {
    case 'M:fatha':
      return (
        <svg viewBox="0 0 36 22" className="kb-mark-svg is-above" aria-hidden="true">
          <line x1="7" y1="16" x2="29" y2="7" strokeWidth="4.2" {...stroke} />
        </svg>
      );
    case 'M:dagger-alef':
      return (
        <svg viewBox="0 0 36 24" className="kb-mark-svg is-above is-tall" aria-hidden="true">
          <line x1="18" y1="2" x2="18" y2="21" strokeWidth="4.2" {...stroke} />
        </svg>
      );
    case 'M:kasra':
      return (
        <svg viewBox="0 0 36 22" className="kb-mark-svg is-below" aria-hidden="true">
          <line x1="7" y1="15" x2="29" y2="6" strokeWidth="4.2" {...stroke} />
        </svg>
      );
    case 'M:fathatan':
      return (
        <svg viewBox="0 0 36 24" className="kb-mark-svg is-above" aria-hidden="true">
          <line x1="7" y1="12" x2="29" y2="4" strokeWidth="3.2" {...stroke} />
          <line x1="7" y1="20" x2="29" y2="12" strokeWidth="3.2" {...stroke} />
        </svg>
      );
    case 'M:kasratan':
      return (
        <svg viewBox="0 0 36 24" className="kb-mark-svg is-below" aria-hidden="true">
          <line x1="7" y1="11" x2="29" y2="3" strokeWidth="3.2" {...stroke} />
          <line x1="7" y1="19" x2="29" y2="11" strokeWidth="3.2" {...stroke} />
        </svg>
      );
    case 'M:damma':
      return (
        <svg viewBox="0 0 36 24" className="kb-mark-svg is-above" aria-hidden="true">
          <circle cx="20" cy="8.5" r="4.5" strokeWidth="3.1" {...stroke} />
          <path d="M24.2 9.5 C24 16 18 20 11 19" strokeWidth="3.2" {...stroke} />
        </svg>
      );
    case 'M:dammatan':
      return (
        <svg viewBox="0 0 40 24" className="kb-mark-svg is-above" aria-hidden="true">
          <circle cx="15" cy="8.5" r="3.8" strokeWidth="2.8" {...stroke} />
          <path d="M18.6 9.4 C18.4 15 13 18.5 8 18" strokeWidth="2.8" {...stroke} />
          <circle cx="28" cy="8.5" r="3.8" strokeWidth="2.8" {...stroke} />
          <path d="M31.6 9.4 C31.4 15 26 18.5 21 18" strokeWidth="2.8" {...stroke} />
        </svg>
      );
    case 'M:sukun':
      return (
        <svg viewBox="0 0 36 22" className="kb-mark-svg is-above" aria-hidden="true">
          <circle cx="18" cy="11" r="6.2" strokeWidth="3.2" {...stroke} />
        </svg>
      );
    case 'M:shadda':
      return (
        <svg viewBox="0 0 36 22" className="kb-mark-svg is-above" aria-hidden="true">
          <path d="M7 7 C7 17, 15.5 17, 18 8 C20.5 17, 29 17, 29 7" strokeWidth="3.4" {...stroke} />
        </svg>
      );
    case 'M:madda':
      return (
        <svg viewBox="0 0 38 22" className="kb-mark-svg is-above" aria-hidden="true">
          <path d="M5 13 C11 5, 16 5, 19 11 C22 17, 27 17, 33 9" strokeWidth="3.4" {...stroke} />
        </svg>
      );
    default:
      return null;
  }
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
  const hasLetterSubLabels = letters.some((k) => !!KEY_SHORT_LABELS[k.id]);

  const keyAriaName = (k: ComposeKey): string => {
    if (cueLang === 'bn') return k.name.bn;
    return k.name.en;
  };

  const shortSubLabel = (k: ComposeKey): string | null => {
    const entry = KEY_SHORT_LABELS[k.id];
    if (!entry) return null;
    return cueLang === 'bn' ? entry.bn : entry.en;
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
              const sub = shortSubLabel(k);
              const isYa = k.id === 'L:ي';
              const isAlifSign = ALIF_SIGN_KEYS.has(k.id);
              return (
                <button
                  key={k.id}
                  type="button"
                  className={[
                    'kb-key',
                    hasLetterSubLabels ? 'has-sub-row' : '',
                    sub ? 'has-sub' : '',
                    isAlifSign ? 'is-alif-sign' : '',
                    isYa ? 'is-ya' : '',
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
                    <span className="kb-letter-glyph">{k.label}</span>
                    {isYa && (
                      <span className="kb-ya-dots" data-testid="kb-ya-dots" aria-hidden="true">
                        <span className="kb-ya-dot" />
                        <span className="kb-ya-dot" />
                      </span>
                    )}
                  </span>
                  {sub && (
                    <span
                      className={`kb-key-sub ${cueLang === 'bn' ? 'bn-text' : ''}`}
                      dir="ltr"
                      data-testid={`kb-sub-${k.id}`}
                    >
                      {sub}
                    </span>
                  )}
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
              const sub = shortSubLabel(k);
              const isBelow = BELOW_MARK_IDS.has(k.id);
              return (
                <button
                  key={k.id}
                  type="button"
                  className={`kb-key is-mark ${sub ? 'has-sub' : ''} ${isPressed ? 'is-pressed' : ''}`}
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
                  <span className={`kb-mark-stack ${isBelow ? 'is-below-mark' : 'is-above-mark'}`} aria-hidden="true">
                    <span className="kb-mark-carrier" />
                    <MarkSign id={k.id} />
                  </span>
                  {sub && (
                    <span
                      className={`kb-key-sub ${cueLang === 'bn' ? 'bn-text' : ''}`}
                      dir="ltr"
                      data-testid={`kb-sub-${k.id}`}
                    >
                      {sub}
                    </span>
                  )}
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
