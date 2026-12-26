import { useCallback, useState } from 'react';

/**
 * What each screen was showing, so moving between screens (or reloading, or coming back from the
 * About page) returns to the same place. Opening the app afresh starts clean.
 */
const STORAGE_KEY = 'quran-scribe-view-state';

function load(): Record<string, unknown> {
  if (typeof window === 'undefined') return {};
  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (nav?.type !== 'reload' && nav?.type !== 'back_forward') return {};
    return (JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>) ?? {};
  } catch {
    return {};
  }
}

const state = load();

export function recall<T>(key: string, fallback: T): T {
  return key in state ? (state[key] as T) : fallback;
}

export function remember(key: string, value: unknown): void {
  if (state[key] === value) return;
  state[key] = value;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Still remembered until the page closes.
  }
}

/** useState that keeps its value after the screen is closed and opened again. */
export function useRemembered<T>(key: string, initial: T): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => recall(key, initial));
  const set = useCallback(
    (next: T) => {
      remember(key, next);
      setValue(next);
    },
    [key]
  );
  return [value, set];
}
