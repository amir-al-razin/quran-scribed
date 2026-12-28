import { useSyncExternalStore } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface InstallInfo {
  installed: boolean;
  canPrompt: boolean;
  ios: boolean;
  platform: 'installed' | 'prompt' | 'ios' | 'unsupported';
  browserHint: string;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedDuringSession = false;
let initialized = false;
let listeners = new Set<() => void>();

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const standalone = window.matchMedia('(display-mode: standalone)').matches;
  const iOSStandalone = (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return standalone || iOSStandalone;
}

function detectIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function browserHint(): string {
  if (typeof navigator === 'undefined') return 'Open this site in Chrome or Edge to install it as an app.';
  const ua = navigator.userAgent;
  if (/Firefox\//i.test(ua)) return 'Firefox cannot install web apps. Open this site in Chrome or Edge to install.';
  if (/Safari/i.test(ua) && !/Chrome|Chromium|Edg/i.test(ua)) {
    return 'This browser cannot install web apps. On Mac use Chrome or Edge; on iPhone or iPad use Share, then Add to Home Screen.';
  }
  if (/Chrome|Chromium|Edg/i.test(ua)) {
    return 'To put the app on your home screen, open the browser menu and choose Install app.';
  }
  return 'Open this site in Chrome or Edge to install it as an app.';
}

function computeSnapshot(): InstallInfo {
  const installed = installedDuringSession || isStandalone();
  const ios = detectIOS();
  if (installed) {
    return { installed: true, canPrompt: false, ios, platform: 'installed', browserHint: '' };
  }
  if (deferredPrompt) {
    return { installed: false, canPrompt: true, ios, platform: 'prompt', browserHint: '' };
  }
  if (ios) {
    return { installed: false, canPrompt: false, ios, platform: 'ios', browserHint: '' };
  }
  return { installed: false, canPrompt: false, ios, platform: 'unsupported', browserHint: browserHint() };
}

let snapshot: InstallInfo = computeSnapshot();

function emit(): void {
  snapshot = computeSnapshot();
  listeners.forEach((listener) => listener());
}

export function initInstallState(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installedDuringSession = true;
    emit();
  });
  const mq = window.matchMedia('(display-mode: standalone)');
  mq.addEventListener?.('change', emit);
}

function subscribe(listener: () => void): () => void {
  initInstallState();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getInstallInfo(): InstallInfo {
  return snapshot;
}

export function useInstallInfo(): InstallInfo {
  return useSyncExternalStore(subscribe, getInstallInfo, getInstallInfo);
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable';
  const promptEvent = deferredPrompt;
  await promptEvent.prompt();
  const choice = await promptEvent.userChoice.catch(() => ({ outcome: 'dismissed' as const }));
  if (choice.outcome === 'accepted') {
    deferredPrompt = null;
    installedDuringSession = true;
    emit();
  }
  return choice.outcome;
}
