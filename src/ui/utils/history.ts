let suppressNextPop = false;

export function suppressNextPopState(): void {
  suppressNextPop = true;
  window.setTimeout(() => {
    suppressNextPop = false;
  }, 150);
}

export function consumeSuppressedPopState(): boolean {
  if (!suppressNextPop) return false;
  suppressNextPop = false;
  return true;
}

let leaving = false;

/**
 * Give practice one step in the browser history, so Back leads Home. Returns the clean-up.
 * When one practice follows another at once (the daily plan), the new one takes over the same step:
 * going back and pushing again at the same moment can go one step too far, and Back would then
 * leave the app.
 */
export function enterPracticeHistory(): () => void {
  if (leaving) leaving = false;
  else window.history.pushState({ qsPractice: true }, '');
  return () => {
    if (!window.history.state?.qsPractice) return;
    leaving = true;
    queueMicrotask(() => {
      if (!leaving) return;
      leaving = false;
      suppressNextPopState();
      window.history.back();
    });
  };
}
