import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';

/** The least room between the bubble and the edge of the screen. */
const EDGE = 8;
/** Room for the small point between the word and the bubble. */
const POINT = 7;

interface Place {
  left: number;
  top: number;
  point: number;
  below: boolean;
}

interface WordBubbleProps {
  id: string;
  /** What the bubble is placed in. It must be `position: relative`. */
  area: RefObject<HTMLElement | null>;
  /** The index of the word, as in its `data-word`. */
  word: number;
  children: ReactNode;
}

/**
 * A small bubble beside a word. It lies over the page, so no line moves, and scrolls with it. Above
 * the word where there is room, since a finger covers what is below.
 */
export function WordBubble({ id, area, word, children }: WordBubbleProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [place, setPlace] = useState<Place | null>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const el = ref.current;
      const box = area.current;
      const at = box?.querySelector(`[data-word="${word}"]`)?.getBoundingClientRect();
      if (!el || !box || !at) return;
      const origin = box.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = el;
      const screen = document.documentElement.clientWidth;
      const middle = at.left + at.width / 2;
      const left = Math.max(EDGE, Math.min(screen - EDGE - width, middle - width / 2));

      // The bars at the top and the bottom of the screen lie over the text, and Show all stays free.
      const top = Math.max(
        0,
        ...[...document.querySelectorAll('.practice-topbar, .read-tip .text-btn')].map((x) => x.getBoundingClientRect().bottom)
      );
      const bottom = document.querySelector('.read-bar')?.getBoundingClientRect().top ?? window.innerHeight;
      const roomAbove = at.top - top;
      const roomBelow = bottom - at.bottom;
      const needed = height + POINT;
      const below = roomAbove < needed && roomBelow > roomAbove;

      const next = {
        left: Math.round(left - origin.left),
        top: Math.round((below ? at.bottom + POINT : at.top - POINT - height) - origin.top),
        point: Math.round(Math.max(14, Math.min(width - 14, middle - left))),
        below,
      };
      setPlace((p) => (p && p.left === next.left && p.top === next.top && p.point === next.point && p.below === next.below ? p : next));
    };
    measure();
    const sizes = new ResizeObserver(measure);
    if (ref.current) sizes.observe(ref.current);
    if (area.current) sizes.observe(area.current);
    window.addEventListener('resize', measure);
    return () => {
      sizes.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [area, word]);

  return (
    <div
      ref={ref}
      id={id}
      className={`word-bubble ${place?.below ? 'is-below' : ''}`}
      style={place ? { left: place.left, top: place.top, '--point': `${place.point}px` } as React.CSSProperties : { visibility: 'hidden', left: 0, top: 0 }}
      data-testid="word-bubble"
    >
      {children}
    </div>
  );
}
