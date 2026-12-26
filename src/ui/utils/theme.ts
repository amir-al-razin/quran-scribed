import { StatusBar, Style } from '@capacitor/status-bar';
import type { PaletteId, ThemeMode } from '../../db';
import { isNativeAndroid } from './platform';
import { applyNativeSystemBars } from './systemBars';

// Storage keys stay "quran-scribed-*" so existing saved themes are preserved.
export const THEME_STORAGE_KEY = 'quran-scribed-theme';
export const PALETTE_STORAGE_KEY = 'quran-scribed-palette';

export function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

function readBgToken(resolved: 'light' | 'dark'): string {
  if (typeof window !== 'undefined' && typeof getComputedStyle === 'function') {
    const val = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    if (/^#[0-9a-fA-F]{6}$/.test(val)) return val;
  }
  return resolved === 'dark' ? '#121212' : '#ffffff';
}

export function applyTheme(mode: ThemeMode, palette?: PaletteId): void {
  const resolved = resolveTheme(mode);
  const currentPalette = palette ?? ((document.documentElement.dataset.palette as PaletteId) || 'ink');
  document.documentElement.dataset.palette = currentPalette;
  document.documentElement.dataset.theme = resolved;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
    window.localStorage.setItem(PALETTE_STORAGE_KEY, currentPalette);
  } catch {
    // Ignore storage failures in restricted contexts.
  }
  const color = readBgToken(resolved);
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  if (metas.length > 0) {
    metas.forEach((meta) => meta.setAttribute('content', color));
  } else {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = color;
    document.head.appendChild(meta);
  }
  if (isNativeAndroid()) {
    const isLight = resolved === 'light';
    void StatusBar.setStyle({ style: isLight ? Style.Light : Style.Dark }).catch(() => {});
    void StatusBar.setBackgroundColor({ color }).catch(() => {});
    applyNativeSystemBars(color, isLight);
  }
}
