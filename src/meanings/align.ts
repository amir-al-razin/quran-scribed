import type { WordUnit } from '../types.ts';

/** The meaning of one word. A few times one meaning covers two of the app's words. */
export interface WordMeaning {
  /** Exactly as received, or null when there is none in this language. */
  text: string | null;
  /** The app's words it belongs to: from this one up to, not including, `to`. */
  from: number;
  to: number;
}

export type MeaningLanguage = 'en' | 'bn';

/** What the source calls the language a meaning is really in. */
const NAME: Record<MeaningLanguage, string> = { en: 'english', bn: 'bengali' };

/** Only the letters of a word. Vowels, pause marks and the like are written in several ways. */
function letters(text: string): string {
  return text.normalize('NFD').replace(/[^\p{Lo}]/gu, '');
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/**
 * Give each word of an ayah its meaning, or null when the two do not line up word for word. A wrong
 * meaning under a word is worse than none, so the place and the letters of every word must agree.
 */
export function alignAyah(words: readonly WordUnit[], received: unknown, lang: MeaningLanguage): WordMeaning[] | null {
  if (!Array.isArray(received)) return null;
  const out: WordMeaning[] = [];
  let next = 0;
  let position = 0;
  for (const item of received) {
    if (!isObject(item)) return null;
    position += 1;
    if (item.position !== position) return null;
    if (item.char_type_name === 'end') continue;
    if (item.char_type_name !== 'word' || typeof item.text_qpc_hafs !== 'string') return null;

    const wanted = letters(item.text_qpc_hafs);
    if (!wanted) return null;
    const from = next;
    let have = '';
    while (have !== wanted) {
      const word = words[next];
      if (!word) return null;
      have += letters(word.h ?? word.u);
      next += 1;
      if (!wanted.startsWith(have)) return null;
    }

    const t = isObject(item.translation) ? item.translation : {};
    // Where Bangla is missing the source sends English instead. That is not what was asked for.
    const usable = typeof t.text === 'string' && t.text.trim() !== '' && t.language_name === NAME[lang];
    out.push({ text: usable ? (t.text as string) : null, from, to: next });
  }
  return next === words.length && next > 0 ? out : null;
}
