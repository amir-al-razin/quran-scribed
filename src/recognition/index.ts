import type { Recognizer } from '../types.ts';
import { getWebRecognizer } from './web.ts';

export { toMlKitStrokes, toMlKitPayload } from './mlkit.ts';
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
 * Return the on-device web Recognizer.
 *
 * It runs PP-OCRv5 Arabic single-word recognition (Apache-2.0, 8 MB ONNX) inside a
 * web worker, using ONNX Runtime Web (WASM). Stroke groups are segmented into words
 * by line/right-to-left gap clustering, then each expected word (simple spelling) is
 * scored with exact CTC forward likelihood against the model. Only confidently
 * matching words are marked `correct`; every other word stays `null` (undecided) so
 * the learner decides. The model is fetched on request and cached in Cache Storage.
 *
 * The Android Capacitor phase can still plug in @capacitor-mlkit/digital-ink-recognition
 * through the same Recognizer interface using `toMlKitStrokes(ink)`.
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
