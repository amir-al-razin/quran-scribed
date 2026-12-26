import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { isNativeAndroid } from './platform';

/**
 * Subtle tactile feedback for letter keyboard taps.
 * Respects user setting and silently no-ops where unsupported.
 */
export function hapticTick(enabled: boolean, kind: 'tap' | 'space' | 'error' | 'check' = 'tap'): void {
  if (!enabled) return;
  if (isNativeAndroid()) {
    if (kind === 'tap') void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
    else if (kind === 'space') void Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
    else if (kind === 'error') void Haptics.notification({ type: NotificationType.Warning }).catch(() => {});
    else if (kind === 'check') void Haptics.notification({ type: NotificationType.Success }).catch(() => {});
    return;
  }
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
