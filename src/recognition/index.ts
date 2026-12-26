import type { Recognizer } from '../types.ts';
import { getWebRecognizer } from './web.ts';

export {
  toMlKitStrokes,
  toMlKitPayload,
  strokesToMlKit,
  buildPreContext,
  buildMlKitWordPayload,
  evaluateMlKitCandidates,
  MlKitRecognizer,
  getMlKitRecognizer,
  MLKIT_LANGUAGE_TAG,
  MLKIT_MIN_AUTO_LENGTH,
  MLKIT_MODEL_APPROX_MB,
} from './mlkit.ts';
export type { MlKitStroke, MlKitStrokePoint, MlKitRecognizePayload } from './mlkit.ts';

export {
  assessCleanedImage,
  clampCorners,
  cleanPhoto,
  cleanPhotoWithFallback,
  detectDocumentCorners,
  finalizePaperPhoto,
  fullFrameCorners,
  loadPaperPhoto,
  removeShadowsAndEnhance,
  warpPerspective,
} from './photo.ts';
export type {
  CleanPhotoResult,
  CornerPoints,
  LoadedPaperSource,
  Point2D,
} from './photo.ts';

/**
 * Return the default on-device Recognizer.
 *
 * Both the browser and the Android Capacitor app default to PP-OCRv5 Arabic
 * single-word recognition (Apache-2.0, 8 MB ONNX) inside a web worker using
 * ONNX Runtime Web (WASM). On Android, the model and WASM runtime ship inside
 * the APK so checking works offline from first launch with no download.
 *
 * ML Kit Digital Ink Recognition remains available behind `getMlKitRecognizer()`
 * for testing, and is not enabled by default unless proven better on held-out
 * Arabic stroke samples.
 */
export async function getRecognizer(): Promise<Recognizer | null> {
  return getWebRecognizer();
}

export { PPOCR_DICT } from './ppocrDict.ts';
export {
  PPOCR_CHAR_TO_ID,
  PPOCR_GAP_THRESHOLD,
  PPOCR_MIN_AUTO_LENGTH,
  PPOCR_INPUT_HEIGHT,
  MAX_RENDER_WIDTH,
  normalizeWordForMatch,
  buildCharToId,
  rasterizeWordStrokes,
  toLogProbs,
  greedyDecode,
  ctcForwardLogProb,
  scoreExpectedWord,
  expectedWordMark,
  emptyResult,
  inkPointCount,
} from './ppocr.ts';
export type { GreedyDecode, ExpectedWordScore } from './ppocr.ts';
export { segmentInkWords } from './segmentation.ts';
export type { SegmentedStroke } from './segmentation.ts';
export { WebRecognizer, getWebRecognizer } from './web.ts';
