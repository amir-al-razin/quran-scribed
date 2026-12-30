import { useEffect } from 'react';
import type { ComposeKey } from '../../types';
import { fromKeyboard } from '../services';
import { hapticTick } from './haptics';

interface LetterKeys {
  /** The keys on the screen. Others on a real keyboard do nothing. */
  keys: ComposeKey[];
  haptics: boolean;
  onKey: (key: ComposeKey) => void;
  onSpace: () => void;
  onBackspace: () => void;
  /** Enter. Missing while there is nothing to finish. */
  onEnter?: () => void;
  off?: boolean;
}

/** Writing with a real Arabic keyboard, wherever the letter keyboard is on the screen. */
export function useLetterKeys({ keys, haptics, onKey, onSpace, onBackspace, onEnter, off = false }: LetterKeys): void {
  useEffect(() => {
    if (off) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const onButton = target?.tagName === 'BUTTON';

      if (e.key === 'Backspace') {
        e.preventDefault();
        onBackspace();
      } else if (e.key === ' ') {
        if (onButton) return;
        e.preventDefault();
        onSpace();
      } else if (e.key === 'Enter') {
        if (onButton || !onEnter) return;
        e.preventDefault();
        onEnter();
      } else if (e.key.length === 1) {
        const id = fromKeyboard(e.key);
        const key = id ? keys.find((k) => k.id === id) : undefined;
        if (!key) return;
        e.preventDefault();
        hapticTick(haptics, 'tap');
        onKey(key);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [keys, haptics, onKey, onSpace, onBackspace, onEnter, off]);
}
