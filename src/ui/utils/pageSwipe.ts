/** A finger that starts this close to the side belongs to the phone's own Back gesture. */
const EDGE = 28;
/** Before this many pixels nothing is decided. */
const SLOP = 10;
/** Sideways must be clearly more than up or down, so a slanted scroll never turns the page. */
const SIDEWAYS = 1.8;

export type SwipeKind = 'undecided' | 'page' | 'scroll';

export function mayStart(x: number, screenWidth: number): boolean {
  return x >= EDGE && x <= screenWidth - EDGE;
}

export function kindOf(dx: number, dy: number): SwipeKind {
  if (Math.hypot(dx, dy) < SLOP) return 'undecided';
  return Math.abs(dx) > Math.abs(dy) * SIDEWAYS ? 'page' : 'scroll';
}

/**
 * How many pages to turn when the finger is lifted. A mushaf is read from right to left, so its next
 * page lies on the left and comes in when the finger moves to the right.
 * `speed` is the last speed in pixels per millisecond, with its direction.
 */
export function pagesTurned(dx: number, speed: number, width: number): -1 | 0 | 1 {
  const far = Math.abs(dx) > width * 0.25 && speed * dx >= 0;
  const flick = Math.abs(dx) > 24 && Math.abs(speed) > 0.35 && speed * dx > 0;
  if (!far && !flick) return 0;
  return dx > 0 ? 1 : -1;
}
