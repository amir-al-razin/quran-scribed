import { DigitalInkRecognition } from '@capacitor-mlkit/digital-ink-recognition';
import { Capacitor } from '@capacitor/core';
import type { Ink, Recognizer, Stroke, WordResult, WordUnit } from '../types.ts';
import { writesSmallAlifInFull } from '../compare/index.ts';
import { normalizeWordForMatch } from './ppocr.ts';
import { segmentInkWords } from './segmentation.ts';

/** Shape expected by @capacitor-mlkit/digital-ink-recognition `recognize()`. */
export interface MlKitStrokePoint {
  x: number;
  y: number;
  t: number;
}

export interface MlKitStroke {
  points: MlKitStrokePoint[];
}

export interface MlKitRecognizePayload {
  languageTag: string;
  strokes: MlKitStroke[];
  writingArea: { width: number; height: number };
  preContext?: string;
  maxResultCount?: number;
}

export const MLKIT_LANGUAGE_TAG = 'ar';
/** Same conservative floor as the web recogniser: short words are left to the learner. */
export const MLKIT_MIN_AUTO_LENGTH = 3;
/** Approximate ML Kit Arabic base model download size (reported as plain guidance in UI). */
export const MLKIT_MODEL_APPROX_MB = 20;

/**
 * Convert app Ink strokes into the payload shape expected by
 * @capacitor-mlkit/digital-ink-recognition (Android/iOS Capacitor phase).
 * Preserves relative timestamps (integer ms) and passes single-line height
 * as `writingArea.height` per ML Kit's Digital Ink documentation.
 */
export function toMlKitStrokes(ink: Ink): MlKitStroke[] {
  return strokesToMlKit(ink.strokes);
}

export function strokesToMlKit(strokes: Stroke[]): MlKitStroke[] {
  return strokes
    .filter((s) => s.points.length > 0)
    .map((s) => ({
      points: s.points
        .filter((pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y))
        .map((pt) => ({
          x: pt.x,
          y: pt.y,
          t: Math.round(Number.isFinite(pt.t) ? pt.t : 0),
        })),
    }))
    .filter((s) => s.points.length > 0);
}

/**
 * Format up to the last ~20 characters of preceding expected words as ML Kit
 * `preContext` to improve Arabic cursive context recognition.
 */
export function buildPreContext(previousWords: WordUnit[], maxChars = 20): string | undefined {
  if (previousWords.length === 0) return undefined;
  const joined = previousWords
    .map((w) => (w.s || w.u || '').trim())
    .filter(Boolean)
    .join(' ');
  if (!joined) return undefined;
  const chars = Array.from(joined);
  const sliced = chars.length > maxChars ? chars.slice(chars.length - maxChars).join('') : joined;
  return `${sliced} `;
}

export function toMlKitPayload(ink: Ink, languageTag = MLKIT_LANGUAGE_TAG): MlKitRecognizePayload {
  return {
    languageTag,
    strokes: toMlKitStrokes(ink),
    writingArea: {
      width: Math.max(1, Math.round(ink.width)),
      height: Math.max(1, Math.round(ink.lineHeight || ink.height)),
    },
  };
}

export function buildMlKitWordPayload(
  strokes: Stroke[],
  width: number,
  lineHeight: number,
  preContext?: string,
  languageTag = MLKIT_LANGUAGE_TAG
): MlKitRecognizePayload {
  const payload: MlKitRecognizePayload = {
    languageTag,
    strokes: strokesToMlKit(strokes),
    writingArea: {
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(lineHeight)),
    },
    maxResultCount: 5,
  };
  if (preContext) payload.preContext = preContext;
  return payload;
}

/**
 * Conservative verification rule matching the web recogniser:
 * mark `'correct'` ONLY when the expected word has >= 3 normalised letters and
 * the top ML Kit candidate matches it exactly after strict normalisation.
 * With `word`, a full alif for a small one counts the same (هاذا), as on the letter keyboard.
 * Every other word stays `null` (undecided) for the learner to mark. Never marks wrong.
 */
export function evaluateMlKitCandidates(
  candidates: ReadonlyArray<{ text: string; score?: number }>,
  expectedText: string,
  word?: WordUnit
): { mark: 'correct' | null; read?: string } {
  const expectedNorm = normalizeWordForMatch(expectedText);
  if (expectedNorm.length < MLKIT_MIN_AUTO_LENGTH) return { mark: null };
  const top = candidates[0];
  if (!top || typeof top.text !== 'string') return { mark: null };
  const readTrimmed = top.text.trim();
  const topNorm = normalizeWordForMatch(readTrimmed);
  if (!topNorm) return { mark: null };
  if (topNorm === expectedNorm || (word && writesSmallAlifInFull(readTrimmed, word))) {
    return { mark: 'correct', read: readTrimmed };
  }
  return { mark: null, read: readTrimmed };
}

function isAndroidNative(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export class MlKitRecognizer implements Recognizer {
  readonly id = 'android-mlkit-digital-ink-ar';

  private cancelled = false;

  async available(): Promise<boolean> {
    return isAndroidNative();
  }

  async isModelDownloaded(): Promise<boolean> {
    if (!isAndroidNative()) return false;
    try {
      const { languageTags } = await DigitalInkRecognition.getDownloadedModels();
      return languageTags.some(
        (tag) => tag === MLKIT_LANGUAGE_TAG || tag.startsWith(`${MLKIT_LANGUAGE_TAG}-`)
      );
    } catch {
      return false;
    }
  }

  async deleteModel(): Promise<void> {
    if (!isAndroidNative()) return;
    await DigitalInkRecognition.deleteDownloadedModel({ languageTag: MLKIT_LANGUAGE_TAG });
  }

  cancel(): void {
    this.cancelled = true;
  }

  async prepare(onProgress?: (fraction: number) => void): Promise<void> {
    this.cancelled = false;
    onProgress?.(0.1);
    if (await this.isModelDownloaded()) {
      onProgress?.(1);
      return;
    }
    onProgress?.(0.25);
    await DigitalInkRecognition.downloadModel({ languageTag: MLKIT_LANGUAGE_TAG });
    if (this.cancelled) {
      throw new Error('cancelled');
    }
    onProgress?.(1);
  }

  async check(
    input: { ink?: Ink; image?: ImageData },
    expected: WordUnit[]
  ): Promise<WordResult[]> {
    if (expected.length === 0) return [];
    const undecided: WordResult[] = expected.map((_, index) => ({
      index,
      mark: null,
      source: 'auto',
    }));
    if (!input.ink || input.ink.strokes.length === 0) return undecided;
    if (!(await this.isModelDownloaded())) return undecided;

    const groups = segmentInkWords(input.ink, expected.length);
    if (!groups) return undecided;

    const results: WordResult[] = [...undecided];
    for (let i = 0; i < expected.length; i += 1) {
      if (this.cancelled) break;
      const expectedText = expected[i].s || expected[i].u;
      if (normalizeWordForMatch(expectedText).length < MLKIT_MIN_AUTO_LENGTH) continue;
      try {
        const preContext = buildPreContext(expected.slice(0, i));
        const payload = buildMlKitWordPayload(
          groups[i],
          input.ink.width,
          input.ink.lineHeight || input.ink.height,
          preContext
        );
        if (payload.strokes.length === 0) continue;
        const { candidates } = await DigitalInkRecognition.recognize(payload);
        const evaluated = evaluateMlKitCandidates(candidates ?? [], expectedText, expected[i]);
        results[i] = {
          index: i,
          mark: evaluated.mark,
          read: evaluated.read,
          source: 'auto',
        };
      } catch {
        // Leave undecided on any recognition error rather than falsely confirming.
      }
    }
    return results;
  }
}

let singleton: MlKitRecognizer | null = null;

export function getMlKitRecognizer(): MlKitRecognizer {
  if (!singleton) singleton = new MlKitRecognizer();
  return singleton;
}
