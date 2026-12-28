import { useLayoutEffect, useRef, type HTMLAttributes } from 'react';

/** As large as a short ayah gets: a share of the screen width, and never more than this many rem. */
const WIDEST = 0.15;
const LARGEST_REM = 4.5;

interface FittedAyahProps extends HTMLAttributes<HTMLDivElement> {
  /** The size is worked out again only when this changes, so hiding a word never moves a line. */
  fitKey: unknown;
}

/**
 * An ayah as large as fits on the screen with everything around it. One that does not fit even at
 * the size from the style sheet keeps that size, and the page scrolls.
 */
export function FittedAyah({ fitKey, children, ...rest }: FittedAyahProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const el = ref.current!;
    const root = document.documentElement;
    const seen = { width: 0, height: 0 };

    const fit = () => {
      seen.width = window.innerWidth;
      seen.height = window.innerHeight;
      el.style.fontSize = '';
      const fits = () => root.scrollHeight <= root.clientHeight && el.scrollWidth <= el.clientWidth;
      if (!fits()) return;
      let good = parseFloat(getComputedStyle(el).fontSize);
      const rem = parseFloat(getComputedStyle(root).fontSize);
      let tooLarge = Math.min(window.innerWidth * WIDEST, LARGEST_REM * rem) + 1;
      while (tooLarge - good > 1) {
        const size = (good + tooLarge) / 2;
        el.style.fontSize = `${size}px`;
        if (fits()) good = size;
        else tooLarge = size;
      }
      el.style.fontSize = `${Math.floor(good)}px`;
    };

    // A browser bar that slides in or out while scrolling changes the height a little. That is no reason.
    const onResize = () => {
      if (window.innerWidth !== seen.width || Math.abs(window.innerHeight - seen.height) > 150) fit();
    };

    fit();
    let active = true;
    if (document.fonts?.status === 'loading') void document.fonts.ready.then(() => active && fit());
    window.addEventListener('resize', onResize);
    return () => {
      active = false;
      window.removeEventListener('resize', onResize);
    };
  }, [fitKey]);

  return (
    <div ref={ref} dir="rtl" lang="ar" {...rest}>
      {children}
    </div>
  );
}
