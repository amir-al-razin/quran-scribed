import { registerSW } from 'virtual:pwa-register';

let initialized = false;
let updateSW: ((reloadPage?: boolean) => Promise<void>) | null = null;

export interface PwaCallbacks {
  onNeedRefresh: () => void;
  onOfflineReady: () => void;
  onError?: (error: Error) => void;
}

export function initPwa(callbacks: PwaCallbacks): void {
  if (initialized || !import.meta.env.PROD || typeof window === 'undefined') return;
  initialized = true;
  updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      callbacks.onNeedRefresh();
    },
    onOfflineReady() {
      callbacks.onOfflineReady();
    },
    onRegisterError(error) {
      callbacks.onError?.(error);
    },
  });
}

export function applyPwaUpdate(): void {
  if (!updateSW) {
    window.location.reload();
    return;
  }
  void updateSW(true);
}

export function checkForPwaUpdate(): void {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistration()
      .then((registration) => registration?.update())
      .catch(() => {});
  }
}
