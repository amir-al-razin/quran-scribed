// Shared contracts between modules. Change only with the app owner's agreement (see docs/PLAN.md).

/** One markable word. `u`, `s`, and `v` may each contain a space where the spellings split differently.
 *  Joining all `u` of an ayah with a space reproduces the verbatim Tanzil Uthmani ayah.
 *  `v` is the optional Tanzil Simple v1.1 (fully vowelled modern spelling) text.
 *  `h` is the optional KFGQPC Hafs display encoding (`text_qpc_hafs`) matching UthmanicHafs1Ver18.woff2. */
export interface WordUnit { u: string; s: string; v?: string; h?: string }

export interface AyahRef { surah: number; ayah: number }
export interface AyahRange { surah: number; from: number; to: number }

export interface SurahMeta {
  n: number; nameAr: string; nameEn: string; meaningEn: string; nameBn?: string;
  ayahs: number; place: 'makkah' | 'madinah'; startPage: number
}

export interface Point { x: number; y: number; t: number; p: number }
export interface Stroke { points: Point[]; pointerType: string }
export interface Ink { strokes: Stroke[]; width: number; height: number; lineHeight: number }

export type Mark = 'correct' | 'close' | 'wrong'
export interface WordResult {
  index: number            // index into the expected WordUnit[]
  mark: Mark | null        // null = the app is unsure; the user must decide
  read?: string            // what was recognised, if anything
  source: 'auto' | 'user'
}

/** Implementations: web verifier (if good enough), later ML Kit in the Android app. */
export interface Recognizer {
  id: string
  available(): Promise<boolean>
  prepare(onProgress?: (fraction: number) => void): Promise<void>
  check(input: { ink?: Ink; image?: ImageData }, expected: WordUnit[]): Promise<WordResult[]>
}

/** How an ayah was answered. 'words' = its words were only put in order, which is easier than writing. */
export type AnswerMethod = 'letters' | 'canvas' | 'paper' | 'words'
export type Rating = 'again' | 'hard' | 'good' | 'easy'
export interface Attempt {
  id: string; at: number; range: AyahRange; input: AnswerMethod | 'recite-order-drill'
  /** One per ayah, only when they were not all answered the same way. */
  how?: AnswerMethod[]
  marks: Mark[]; hintsUsed: number; rating: Rating
  /** Time spent writing it, without idle gaps. Missing when it was not measured, as for paper. */
  ms?: number
}

// ---- Letter keyboard (src/compose) ----
/** One key press. Marks attach to the letter before them. */
export interface ComposeKey {
  id: string               // stable, e.g. "L:ب" or "M:fatha"
  kind: 'letter' | 'mark'
  label: string            // what to show; marks sit on a dotted circle or tatweel
  name: { en: string; bn: string }  // spoken/accessible name
}
/** letters: marks fill in by themselves. full: the user also places every vowel mark. */
export type ComposeLevel = 'letters' | 'full'
export interface ComposePart { fromWord: number; toWord: number; keys: ComposeKey[] }
export interface TypedWord { keys: string[] }          // ComposeKey ids, in the order pressed
export interface ComposeCheck extends WordResult {
  /** 'marks' = every letter right, a vowel mark wrong or missing. */
  reason?: 'letters' | 'marks' | 'missing' | 'extra' | 'swapped'
  /** For adjacent swapped words, the 0-based index of the other word in the pair. */
  swappedWith?: number
  /** 0-based indices of the non-empty typed words this result was read from. */
  typed?: number[]
}
