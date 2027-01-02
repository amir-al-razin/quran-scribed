import { useEffect, useState } from 'react';
import type { ComposeKey } from '../../types';
import { fromKeyboard } from '../services';
import { hapticTick } from './haptics';

/**
 * Matches desktop screens with a fine pointer and non-phone-landscape height.
 * Kept in sync with src/ui/styles.css so shortcut badges and positional keys
 * share the exact same activation boundary.
 */
export const DESKTOP_SHORTCUTS_QUERY =
  '(min-width: 900px) and (min-height: 501px) and (hover: hover) and (pointer: fine)';

export const ROW_1_KEYS = ['q', 'w', 'e', 'r', 't', 'y', 'u'] as const;
export const ROW_2_KEYS = ['a', 's', 'd', 'f', 'g', 'h', 'j'] as const;
export const MARK_ROW_KEYS = ['z', 'x', 'c', 'v', 'b', 'n', 'm', ',', '.', ';'] as const;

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

export function chooseMarkCols(count: number, containerWidth = 360): number {
  // On desktop (>= 900px), fit up to 9 marks on one row so they match Z..M,. left-to-right.
  const oneRowMarks = containerWidth >= 900 ? 9 : containerWidth >= 352 ? 7 : 6;
  return count <= oneRowMarks ? Math.max(1, count) : chooseCols(count, containerWidth);
}

export interface PositionalKeyMap {
  /** keyId -> lowercase physical key (e.g. 'L:ق' -> 'q') */
  idToShortcut: Map<string, string>;
  /** lowercase physical key -> ComposeKey (e.g. 'q' -> { id: 'L:ق', ... }) */
  shortcutToKey: Map<string, ComposeKey>;
}

/**
 * Maps on-screen keys to physical QWERTY keys in VISUAL left-to-right order,
 * accounting for the RTL CSS grid (`direction: rtl`) where index 0 of each row
 * sits on the right and the last index of each row sits on the left.
 */
export function buildPositionalKeyMap(
  keys: readonly ComposeKey[],
  letterCols: number,
  markCols: number
): PositionalKeyMap {
  const idToShortcut = new Map<string, string>();
  const shortcutToKey = new Map<string, ComposeKey>();

  const letters = keys.filter((k) => k.kind === 'letter');
  const marks = keys.filter((k) => k.kind === 'mark');

  const assign = (key: ComposeKey, physical: string) => {
    const lower = physical.toLowerCase();
    idToShortcut.set(key.id, lower);
    shortcutToKey.set(lower, key);
  };

  // Letter rows: Row 0 -> Q..U, Row 1 -> A..J (each row reversed for RTL visual left-to-right).
  const letterRows = [ROW_1_KEYS, ROW_2_KEYS];
  if (letters.length > 0 && letterCols > 0) {
    const numRows = Math.ceil(letters.length / letterCols);
    for (let r = 0; r < numRows && r < letterRows.length; r += 1) {
      const start = r * letterCols;
      const end = Math.min(letters.length, start + letterCols);
      const rowKeys = letterRows[r]!;
      const rowSlice = letters.slice(start, end).reverse();
      for (let c = 0; c < rowSlice.length && c < rowKeys.length; c += 1) {
        assign(rowSlice[c]!, rowKeys[c]!);
      }
    }
  }

  // Marks grid renders below letters: visually top-to-bottom, left-to-right onto Z..M,.,.
  if (marks.length > 0 && markCols > 0) {
    const numRows = Math.ceil(marks.length / markCols);
    let pIdx = 0;
    for (let r = 0; r < numRows; r += 1) {
      const start = r * markCols;
      const end = Math.min(marks.length, start + markCols);
      const rowSlice = marks.slice(start, end).reverse();
      for (let c = 0; c < rowSlice.length && pIdx < MARK_ROW_KEYS.length; c += 1) {
        assign(rowSlice[c]!, MARK_ROW_KEYS[pIdx]!);
        pIdx += 1;
      }
    }
  }

  return { idToShortcut, shortcutToKey };
}

export function computeKeyboardLayout(keys: readonly ComposeKey[], viewportWidth: number) {
  const letters = keys.filter((k) => k.kind === 'letter');
  const marks = keys.filter((k) => k.kind === 'mark');
  const letterCols = chooseCols(letters.length, viewportWidth);
  const markCols = chooseMarkCols(marks.length, viewportWidth);
  const positionalMap = buildPositionalKeyMap(keys, letterCols, markCols);
  return { letters, marks, letterCols, markCols, positionalMap };
}

export function useViewportWidth(): number {
  const [viewportW, setViewportW] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 360
  );

  useEffect(() => {
    const onResize = () => setViewportW(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return viewportW;
}

export function isDesktopShortcutsActive(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(DESKTOP_SHORTCUTS_QUERY).matches;
}

export function useDesktopShortcuts(): boolean {
  const [active, setActive] = useState<boolean>(() => isDesktopShortcutsActive());

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(DESKTOP_SHORTCUTS_QUERY);
    const update = () => setActive(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  return active;
}

export function isTextInputFocused(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return true;
  if ((target as HTMLElement).isContentEditable) return true;
  return target.closest('[contenteditable]:not([contenteditable="false"])') !== null;
}

export function isModalOpen(): boolean {
  return (
    typeof document !== 'undefined' &&
    document.querySelector('.sheet-backdrop, [role="dialog"][aria-modal="true"]') !== null
  );
}

export function resolvePhysicalKey(
  eventKey: string,
  keys: readonly ComposeKey[],
  positionalMap: PositionalKeyMap | undefined,
  desktopShortcuts: boolean
): ComposeKey | null {
  if (eventKey.length !== 1) return null;
  // Arabic OS keyboard always takes priority over positional Latin shortcuts.
  const arabicId = fromKeyboard(eventKey);
  if (arabicId) {
    return keys.find((k) => k.id === arabicId) ?? null;
  }
  if (desktopShortcuts && positionalMap) {
    return positionalMap.shortcutToKey.get(eventKey.toLowerCase()) ?? null;
  }
  return null;
}

interface LetterKeys {
  /** The keys on the screen. Others on a real keyboard do nothing. */
  keys: ComposeKey[];
  /** Visual-order positional shortcut map (desktop only). */
  positionalMap?: PositionalKeyMap;
  haptics: boolean;
  onKey: (key: ComposeKey) => void;
  onPhysicalKey?: (key: ComposeKey) => void;
  onSpace: () => void;
  onBackspace: () => void;
  /** Enter. Missing while there is nothing to finish. */
  onEnter?: () => void;
  /** `/` or `?` hint trigger (desktop only). */
  onHint?: () => void;
  /** `[` previous key part (desktop only). */
  onPrevPart?: () => void;
  /** `]` next key part (desktop only). */
  onNextPart?: () => void;
  off?: boolean;
}

/**
 * Writing with a physical keyboard (Arabic OS keys anywhere, plus positional
 * Latin shortcuts on desktop fine-pointer screens) wherever LetterKeyboard is shown.
 */
export function useLetterKeys({
  keys,
  positionalMap,
  haptics,
  onKey,
  onPhysicalKey,
  onSpace,
  onBackspace,
  onEnter,
  onHint,
  onPrevPart,
  onNextPart,
  off = false,
}: LetterKeys): void {
  useEffect(() => {
    if (off) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTextInputFocused(e.target) || isModalOpen()) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target instanceof Element ? e.target : null;
      const onButton = target?.closest('button') !== null;
      const onComposeWord = target?.closest('.compose-word') !== null;
      const desktop = isDesktopShortcutsActive();

      if (e.key === 'Backspace') {
        e.preventDefault();
        onBackspace();
      } else if (e.key === ' ') {
        if (onButton && !onComposeWord) return;
        e.preventDefault();
        onSpace();
      } else if (e.key === 'Enter') {
        if ((onButton && !onComposeWord) || !onEnter) return;
        e.preventDefault();
        onEnter();
      } else if (desktop && (e.key === '/' || e.key === '?') && onHint) {
        e.preventDefault();
        onHint();
      } else if (desktop && e.key === '[' && onPrevPart) {
        e.preventDefault();
        onPrevPart();
      } else if (desktop && e.key === ']' && onNextPart) {
        e.preventDefault();
        onNextPart();
      } else if (e.key.length === 1) {
        const key = resolvePhysicalKey(e.key, keys, positionalMap, desktop);
        if (!key) return;
        e.preventDefault();
        hapticTick(haptics, 'tap');
        onKey(key);
        onPhysicalKey?.(key);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [keys, positionalMap, haptics, onKey, onPhysicalKey, onSpace, onBackspace, onEnter, onHint, onPrevPart, onNextPart, off]);
}
