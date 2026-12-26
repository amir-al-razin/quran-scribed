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
