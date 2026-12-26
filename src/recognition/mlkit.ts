import type { Ink } from '../types.ts';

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
}

/**
 * Convert app Ink strokes into the payload shape expected by
 * @capacitor-mlkit/digital-ink-recognition (Android/iOS Capacitor phase).
 * Preserves relative timestamps (integer ms) and passes single-line height
 * as `writingArea.height` per ML Kit's Digital Ink documentation.
 */
export function toMlKitStrokes(ink: Ink): MlKitStroke[] {
  return ink.strokes
    .filter((s) => s.points.length > 0)
    .map((s) => ({
      points: s.points.map((pt) => ({
        x: pt.x,
        y: pt.y,
        t: Math.round(pt.t),
      })),
    }));
}

export function toMlKitPayload(ink: Ink, languageTag = 'ar'): MlKitRecognizePayload {
  return {
    languageTag,
    strokes: toMlKitStrokes(ink),
    writingArea: {
      width: Math.max(1, Math.round(ink.width)),
      height: Math.max(1, Math.round(ink.lineHeight || ink.height)),
    },
  };
}
