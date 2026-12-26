/**
 * Single encoding table for rendering composed words in the KFGQPC Hafs font
 * (public/fonts/quran/hafs/uthmanic_hafs/UthmanicHafs1Ver18.woff2).
 *
 * Verified against all 77,433 WordUnit.h (text_qpc_hafs) entries:
 * - Tanzil Uthmani sukun U+0652 (37,148 occurrences) maps 1:1 to
 *   KFGQPC dotless-head-of-khah sukun U+06E1 (37,148 occurrences).
 * - Standard aligned tanween (U+064B, U+064C, U+064D), short vowels
 *   (U+064E, U+064F, U+0650), shadda (U+0651), madda (U+0653), and
 *   dagger alef (U+0670) all render directly in UthmanicHafs1Ver18.woff2.
 * - Finished correct words display WordUnit.h verbatim via displayWord().
 *   Unfinished words pass through encodeForHafs().
 */
export const HAFS_ENCODING_MAP: Readonly<Record<string, string>> = {
  '\u0652': '\u06E1', // Arabic sukun -> KFGQPC Hafs sukun glyph (dotless head of khah)
};

/**
 * Convert a standard-Unicode Arabic string (already in canonical combining order:
 * base letter, shadda, vowel/tanween/sukun, dagger alef, madda) into the
 * encoding expected by the KFGQPC Hafs display font.
 */
export function encodeForHafs(text: string): string {
  let out = '';
  for (const ch of text) {
    out += HAFS_ENCODING_MAP[ch] ?? ch;
  }
  return out;
}
