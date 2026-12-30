import type { ReactNode } from 'react';
import { ayahMark } from '../utils/format';

interface AyahMarkProps {
  ayah: number;
  /** Inside a button whose own label already says that the ayah ends here. */
  silent?: boolean;
}

/**
 * The mark of the mushaf at the end of an ayah. Only decoration: the style sheet draws it, so it is
 * never part of the text, and it cannot be tapped or selected.
 */
export function AyahMark({ ayah, silent }: AyahMarkProps) {
  return (
    <span
      className="ayah-mark"
      data-mark={ayahMark(ayah)}
      {...(silent ? { 'aria-hidden': true } : { role: 'img', 'aria-label': `End of ayah ${ayah}` })}
    />
  );
}

/** The last word of an ayah with its mark, which never goes to a new line alone. */
export function AyahEnd({ ayah, children }: { ayah: number; children: ReactNode }) {
  return (
    <span className="ayah-end">
      {children}
      <AyahMark ayah={ayah} />
    </span>
  );
}

/** Words up to the end of an ayah, as plain text with the mark behind the last one. */
export function AyahEndText({ ayah, words }: { ayah: number; words: readonly string[] }) {
  return (
    <>
      {words.slice(0, -1).map((word) => `${word} `)}
      <AyahEnd ayah={ayah}>{words.at(-1)}</AyahEnd>
    </>
  );
}
