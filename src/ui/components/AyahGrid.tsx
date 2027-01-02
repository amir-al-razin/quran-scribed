import { memo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { AyahState } from '../services';
import { recall, remember } from '../utils/viewState';

const SAID: Record<AyahState, string> = {
  new: 'not started',
  started: 'started',
  fresh: 'fresh',
  growing: 'growing',
  steady: 'steady',
  strong: 'strong',
};

export function ayahLabel(ayah: number, state: AyahState, due = false): string {
  return `Ayah ${ayah}, ${SAID[state]}${due ? ', due now' : ''}`;
}

interface AyahGridProps {
  surah: number;
  ayahs: AyahState[];
  due: boolean[];
  /** Ayah numbers whose square fills now. */
  just: ReadonlySet<number>;
  onOpen: (ayah: number) => void;
}

/** Every ayah of a surah as a square to tap. Drawn again only when a square changes: the longest has 286. */
export const AyahGrid = memo(function AyahGrid({ surah, ayahs, due, just, onOpen }: AyahGridProps) {
  const key = `surah.ayah.${surah}`;
  const [focusable, setFocusable] = useState(() => Math.min(recall(key, 1), ayahs.length));
  const gridRef = useRef<HTMLDivElement | null>(null);

  const reach = (ayah: number) => {
    remember(key, ayah);
    setFocusable(ayah);
  };
  const ayahOf = (e: { target: EventTarget }) =>
    Number((e.target as HTMLElement).closest<HTMLElement>('[data-ayah]')?.dataset.ayah) || null;

  // Tab reaches the squares once; the arrow keys move inside them.
  const onKeyDown = (e: KeyboardEvent) => {
    const grid = gridRef.current;
    const from = ayahOf(e);
    if (!grid || !from) return;
    const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const to = {
      ArrowRight: from + 1,
      ArrowLeft: from - 1,
      ArrowDown: from + columns,
      ArrowUp: from - columns,
      Home: 1,
      End: ayahs.length,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    if (to < 1 || to > ayahs.length) return;
    reach(to);
    grid.querySelector<HTMLElement>(`[data-ayah="${to}"]`)?.focus();
  };

  const onClick = (e: MouseEvent) => {
    const ayah = ayahOf(e);
    if (!ayah) return;
    reach(ayah);
    onOpen(ayah);
  };

  return (
    <div
      className="ayah-map"
      role="group"
      aria-label="Ayahs. Press one to open it."
      ref={gridRef}
      onClick={onClick}
      onKeyDown={onKeyDown}
      data-testid="ayah-map"
    >
      {ayahs.map((state, i) => (
        <button
          key={i}
          type="button"
          className="ayah-tap"
          data-ayah={i + 1}
          tabIndex={i + 1 === focusable ? 0 : -1}
          aria-label={ayahLabel(i + 1, state, due[i])}
        >
          <span
            className={`ayah-cell tabular is-${state} ${due[i] ? 'is-due' : ''} ${just.has(i + 1) ? 'is-just' : ''}`}
            data-ayah-cell={i + 1}
          >
            {i + 1}
          </span>
        </button>
      ))}
    </div>
  );
});
