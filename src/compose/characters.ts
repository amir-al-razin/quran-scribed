import type { ComposeKey } from '../types.ts';

/**
 * Canonical classification of every code point appearing in Tanzil Uthmani (v1.1)
 * and Tanzil Simple Clean (v1.1). See src/compose/CHARACTERS.md for exact counts,
 * examples, and rationale across all 6,236 ayahs / 77,433 WordUnits.
 */

export type MarkId =
  | 'fatha'
  | 'damma'
  | 'kasra'
  | 'sukun'
  | 'shadda'
  | 'fathatan'
  | 'dammatan'
  | 'kasratan'
  | 'dagger-alef'
  | 'madda';

export type CharClass =
  | { kind: 'letter'; keyId: string; char: string }
  | { kind: 'mark'; keyId: string; markId: MarkId; char: string }
  | { kind: 'attach' }; // attaches by itself; never needs a key

/**
 * Fixed hijāʾī order for all distinct letter keys.
 * Alef + hamza variants are grouped at the start, ta marbuta after ta,
 * waw+hamza after waw, ya+hamza and alef maqsura after ya.
 */
export const HIJAI_ORDER: readonly string[] = [
  'ا', 'أ', 'إ', 'آ', 'ء',
  'ب', 'ت', 'ة', 'ث', 'ج', 'ح', 'خ',
  'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص',
  'ض', 'ط', 'ظ', 'ع', 'غ', 'ف', 'ق',
  'ك', 'ل', 'م', 'ن', 'ه', 'و', 'ؤ',
  'ي', 'ئ', 'ى',
];

export const LETTER_ORDER_INDEX: ReadonlyMap<string, number> = new Map(
  HIJAI_ORDER.map((ch, i) => [ch, i]),
);

export const LETTER_NAMES: Readonly<Record<string, { en: string; bn: string }>> = {
  'ا': { en: 'alif', bn: 'আলিফ' },
  'أ': { en: 'alif with hamza above', bn: 'আলিফ হামজা উপরে' },
  'إ': { en: 'alif with hamza below', bn: 'আলিফ হামজা নিচে' },
  'آ': { en: 'alif with madda', bn: 'আলিফ মাদ্দা' },
  'ء': { en: 'hamza', bn: 'হামজা' },
  'ب': { en: 'ba', bn: 'বা' },
  'ت': { en: 'ta', bn: 'তা' },
  'ة': { en: 'ta marbuta', bn: 'তা মারবুতা' },
  'ث': { en: 'tha', bn: 'সা' },
  'ج': { en: 'jeem', bn: 'জীম' },
  'ح': { en: 'ha', bn: 'হা' },
  'خ': { en: 'kha', bn: 'খা' },
  'د': { en: 'dal', bn: 'দাল' },
  'ذ': { en: 'dhal', bn: 'যাল' },
  'ر': { en: 'ra', bn: 'রা' },
  'ز': { en: 'zay', bn: 'যা' },
  'س': { en: 'seen', bn: 'সীন' },
  'ش': { en: 'sheen', bn: 'শীন' },
  'ص': { en: 'sad', bn: 'সাদ' },
  'ض': { en: 'dad', bn: 'দাদ' },
  'ط': { en: 'ta (emphatic)', bn: 'ত্বা' },
  'ظ': { en: 'za (emphatic)', bn: 'যোয়া' },
  'ع': { en: 'ayn', bn: 'আইন' },
  'غ': { en: 'ghayn', bn: 'গাইন' },
  'ف': { en: 'fa', bn: 'ফা' },
  'ق': { en: 'qaf', bn: 'ক্বাফ' },
  'ك': { en: 'kaf', bn: 'কাফ' },
  'ل': { en: 'lam', bn: 'লাম' },
  'م': { en: 'meem', bn: 'মীম' },
  'ن': { en: 'noon', bn: 'নূন' },
  'ه': { en: 'ha (soft)', bn: 'হা (গোল)' },
  'و': { en: 'waw', bn: 'ওয়াও' },
  'ؤ': { en: 'waw with hamza', bn: 'ওয়াও হামজা' },
  'ي': { en: 'ya', bn: 'ইয়া' },
  'ئ': { en: 'ya with hamza', bn: 'ইয়া হামজা' },
  'ى': { en: 'alif maqsura', bn: 'আলিফ মাকসুরা' },
};

/** Fixed display order for mark keys (shown in their own row below letters). */
export const MARK_ORDER: readonly MarkId[] = [
  'fatha',
  'damma',
  'kasra',
  'sukun',
  'shadda',
  'fathatan',
  'dammatan',
  'kasratan',
  'dagger-alef',
  'madda',
];

export const MARK_ORDER_INDEX: ReadonlyMap<MarkId, number> = new Map(
  MARK_ORDER.map((id, i) => [id, i]),
);

/**
 * Canonical Unicode combining order when rendering marks on a single base letter:
 * shadda first, then vowel/tanween/sukun, then dagger alef, then madda.
 */
export const MARK_UNICODE_ORDER: readonly MarkId[] = [
  'shadda',
  'fatha',
  'damma',
  'kasra',
  'fathatan',
  'dammatan',
  'kasratan',
  'sukun',
  'dagger-alef',
  'madda',
];

export const MARK_UNICODE_ORDER_INDEX: ReadonlyMap<MarkId, number> = new Map(
  MARK_UNICODE_ORDER.map((id, i) => [id, i]),
);

export const MARK_CHARS: Readonly<Record<MarkId, string>> = {
  fatha: '\u064E',
  damma: '\u064F',
  kasra: '\u0650',
  sukun: '\u0652',
  shadda: '\u0651',
  fathatan: '\u064B',
  dammatan: '\u064C',
  kasratan: '\u064D',
  'dagger-alef': '\u0670',
  madda: '\u0653',
};

const MARK_CHAR_TO_ID: ReadonlyMap<string, MarkId> = new Map(
  (Object.entries(MARK_CHARS) as [MarkId, string][]).map(([id, ch]) => [ch, id]),
);

export const MARK_NAMES: Readonly<Record<MarkId, { en: string; bn: string }>> = {
  fatha: { en: 'fatha', bn: 'ফাতহা' },
  damma: { en: 'damma', bn: 'দাম্মা' },
  kasra: { en: 'kasra', bn: 'কাসরা' },
  sukun: { en: 'sukun', bn: 'সুকূন' },
  shadda: { en: 'shadda', bn: 'শাদ্দা' },
  fathatan: { en: 'fathatan', bn: 'তানবীন ফাতহা' },
  dammatan: { en: 'dammatan', bn: 'তানবীন দাম্মা' },
  kasratan: { en: 'kasratan', bn: 'তানবীন কাসরা' },
  'dagger-alef': { en: 'standing alif', bn: 'খাড়া আলিফ' },
  madda: { en: 'madd', bn: 'মাদ্দা' },
};

/** Dotted circle (U+25CC) used as the carrier glyph on mark keycaps. */
const DOTTED_CIRCLE = '\u25CC';

/**
 * Code points that attach by themselves in Uthmani/Simple text and never need a key.
 * Every code point here is documented in src/compose/CHARACTERS.md.
 */
export const AUTO_ATTACH_CODE_POINTS: ReadonlySet<number> = new Set([
  0x0020, // SPACE (separates pause/sajdah/rub signs or multi-token splits)
  0x0640, // ARABIC TATWEEL (carrier for inline hamza, small high yeh/noon, small waw)
  0x06D6, // PAUSE MARK (salli)
  0x06D7, // PAUSE MARK (qali)
  0x06D8, // PAUSE MARK (meem)
  0x06D9, // PAUSE MARK (la)
  0x06DA, // PAUSE MARK (jeem)
  0x06DB, // PAUSE MARK (three dots)
  0x06DC, // SMALL HIGH SEEN (saktah / sad-seen)
  0x06DE, // START OF RUB EL HIZB
  0x06DF, // SMALL HIGH ROUNDED ZERO (silent letter)
  0x06E0, // SMALL HIGH UPRIGHT RECTANGULAR ZERO
  0x06E2, // SMALL HIGH MEEM ISOLATED FORM (iqlab)
  0x06E3, // SMALL LOW SEEN
  0x06E5, // SMALL WAW
  0x06E6, // SMALL YEH
  0x06E7, // SMALL HIGH YEH
  0x06E8, // SMALL HIGH NOON
  0x06E9, // PLACE OF SAJDAH
  0x06EA, // EMPTY CENTRE LOW STOP (imalah)
  0x06EB, // EMPTY CENTRE HIGH STOP (ishmam)
  0x06EC, // ROUNDED HIGH STOP WITH FILLED CENTRE (tashil)
  0x06ED, // SMALL LOW MEEM (iqlab)
]);

/** True when a Quran display string contains a sign that has no key and attaches by itself. */
export function hasAutoAttachedSigns(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp === undefined || cp === 0x0020) continue;
    if (AUTO_ATTACH_CODE_POINTS.has(cp) || cp === 0x0671 || cp === 0x0653) {
      return true;
    }
  }
  return false;
}

/**
 * Classify a single Unicode character from Tanzil Uthmani or Simple Clean text.
 * Throws on any unknown code point so nothing can silently fall through.
 */
export function classifyChar(ch: string): CharClass {
  const cp = ch.codePointAt(0);
  if (cp === undefined) {
    throw new Error('Empty string passed to classifyChar');
  }
  if (AUTO_ATTACH_CODE_POINTS.has(cp)) {
    return { kind: 'attach' };
  }
  // Alef wasla (U+0671) maps to plain alef key (L:ا).
  if (cp === 0x0671) {
    return { kind: 'letter', keyId: 'L:ا', char: 'ا' };
  }
  // Uthmani inline hamza above (U+0654) maps to standalone hamza key (L:ء).
  if (cp === 0x0654) {
    return { kind: 'letter', keyId: 'L:ء', char: 'ء' };
  }
  const markId = MARK_CHAR_TO_ID.get(ch);
  if (markId !== undefined) {
    return { kind: 'mark', keyId: `M:${markId}`, markId, char: ch };
  }
  if (LETTER_ORDER_INDEX.has(ch)) {
    return { kind: 'letter', keyId: `L:${ch}`, char: ch };
  }
  const hex = 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');
  throw new Error(`Unknown Quran code point ${hex} (${JSON.stringify(ch)})`);
}

export function isLetterKeyId(keyId: string): boolean {
  return keyId.startsWith('L:');
}

export function isMarkKeyId(keyId: string): boolean {
  return keyId.startsWith('M:');
}

export function keyIdToChar(keyId: string): string {
  if (keyId.startsWith('L:')) {
    const ch = keyId.slice(2);
    if (!LETTER_ORDER_INDEX.has(ch)) {
      throw new Error(`Unknown letter key id: ${keyId}`);
    }
    return ch;
  }
  if (keyId.startsWith('M:')) {
    const markId = keyId.slice(2) as MarkId;
    const ch = MARK_CHARS[markId];
    if (!ch) {
      throw new Error(`Unknown mark key id: ${keyId}`);
    }
    return ch;
  }
  throw new Error(`Invalid ComposeKey id: ${keyId}`);
}

export function makeComposeKey(keyId: string): ComposeKey {
  if (keyId.startsWith('L:')) {
    const ch = keyId.slice(2);
    const name = LETTER_NAMES[ch];
    if (!name) throw new Error(`Unknown letter key id: ${keyId}`);
    return { id: keyId, kind: 'letter', label: ch, name };
  }
  if (keyId.startsWith('M:')) {
    const markId = keyId.slice(2) as MarkId;
    const ch = MARK_CHARS[markId];
    const name = MARK_NAMES[markId];
    if (!ch || !name) throw new Error(`Unknown mark key id: ${keyId}`);
    return {
      id: keyId,
      kind: 'mark',
      label: DOTTED_CIRCLE + ch,
      name,
    };
  }
  throw new Error(`Invalid ComposeKey id: ${keyId}`);
}

/**
 * Sort key IDs deterministically: letters first in hijāʾī order,
 * then marks in fixed display order. Never depends on order of use.
 */
export function sortKeyIds(keyIds: Iterable<string>): string[] {
  const unique = [...new Set(keyIds)];
  return unique.sort((a, b) => {
    const aIsLetter = a.startsWith('L:');
    const bIsLetter = b.startsWith('L:');
    if (aIsLetter !== bIsLetter) return aIsLetter ? -1 : 1;
    if (aIsLetter) {
      return (LETTER_ORDER_INDEX.get(a.slice(2)) ?? 999) - (LETTER_ORDER_INDEX.get(b.slice(2)) ?? 999);
    }
    return (
      (MARK_ORDER_INDEX.get(a.slice(2) as MarkId) ?? 999) -
      (MARK_ORDER_INDEX.get(b.slice(2) as MarkId) ?? 999)
    );
  });
}

/** Physical US-QWERTY Arabic-101 layout mapping to ComposeKey ids as fallback. */
const KEYBOARD_SPECIAL: Readonly<Record<string, string>> = {
  '\u0671': 'L:ا', // alef wasla
  '\u0654': 'L:ء', // hamza above
};

/**
 * Map a physical KeyboardEvent.key value (from an Arabic keyboard layout)
 * to a ComposeKey id, or null if the key is not a supported letter/mark.
 */
export function fromKeyboard(key: string): string | null {
  if (key.length === 0) return null;
  const special = KEYBOARD_SPECIAL[key];
  if (special) return special;
  if ([...key].length !== 1) return null;
  const cp = key.codePointAt(0);
  if (cp === undefined || AUTO_ATTACH_CODE_POINTS.has(cp)) return null;
  const markId = MARK_CHAR_TO_ID.get(key);
  if (markId !== undefined) return `M:${markId}`;
  if (LETTER_ORDER_INDEX.has(key)) return `L:${key}`;
  return null;
}
