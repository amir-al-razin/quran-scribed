/**
 * Subtle tactile feedback for letter keyboard taps.
 * Respects user setting and silently no-ops where unsupported.
 */
export function hapticTick(enabled: boolean, kind: 'tap' | 'space' | 'error' | 'check' = 'tap'): void {
  if (!enabled) return;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    if (kind === 'tap') navigator.vibrate(8);
    else if (kind === 'space') navigator.vibrate(14);
    else if (kind === 'error') navigator.vibrate([18, 30, 18]);
    else if (kind === 'check') navigator.vibrate(20);
  } catch {
    // Ignore vibration errors in restricted browser contexts.
  }
}
