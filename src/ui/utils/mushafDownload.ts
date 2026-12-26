import { useSyncExternalStore } from 'react';
import { downloadAllMushafFonts } from './mushafFonts';

/** The mushaf download lives outside the Settings screen, so it carries on when you leave it. */
let progress: { done: number; total: number } | null = null;
let controller: AbortController | null = null;
const listeners = new Set<() => void>();

function publish(next: typeof progress): void {
  progress = next;
  listeners.forEach((fn) => fn());
}

export function startMushafDownload(): void {
  if (controller) return;
  const own = new AbortController();
  controller = own;
  publish({ done: 0, total: 604 });
  void downloadAllMushafFonts((done, total) => {
    if (controller === own) publish({ done, total });
  }, own.signal)
    .catch(() => {})
    .finally(() => {
      if (controller !== own) return;
      controller = null;
      publish(null);
    });
}

export function stopMushafDownload(): void {
  controller?.abort();
  controller = null;
  publish(null);
}

/** Current download progress, or null when nothing is downloading. */
export function useMushafDownload(): { done: number; total: number } | null {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => progress
  );
}
