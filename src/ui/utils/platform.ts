import { Capacitor } from '@capacitor/core';

/** True only inside the Capacitor native Android app (never in a browser). */
export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

/** True inside any Capacitor native shell (Android or iOS). */
export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}
