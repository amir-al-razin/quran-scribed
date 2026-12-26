import { StatusBar, Style } from '@capacitor/status-bar';
import type { ThemeMode } from '../../db';
import { isNativeAndroid } from './platform';
import { applyNativeSystemBars } from './systemBars';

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
  return resolved === 'dark' ? '#1f2125' : '#ffffff';
}

export function applyTheme(mode: ThemeMode): void {
  const resolved = resolveTheme(mode);
  document.documentElement.dataset.theme = resolved;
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
