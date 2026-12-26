/**
 * Pure PP-OCRv5 Arabic single-word rasterisation and CTC scoring.
 *
 * Model: PaddlePaddle/arabic_PP-OCRv5_mobile_rec_onnx (Apache-2.0, 8.0 MB).
 * Runs in a worker (rasterisation is plain JS, no Canvas DOM) and in Node tests.
 */
import type { Ink, Stroke } from '../types.ts';
import { normalizeStrict } from '../compare/index.ts';
import { PPOCR_DICT } from './ppocrDict.ts';

export const PPOCR_INPUT_HEIGHT = 48;
export const RENDER_HEIGHT = 96;
export const RENDER_MARGIN = 10;
export const RENDER_STROKE_WIDTH = 5;
export const MAX_RENDER_WIDTH = 1000;
export const MIN_TENSOR_WIDTH = 16;

/**
 * Decision threshold on (forced CTC log-prob - greedy-path log-prob) per expected
 * character. Tuned on two tuning splits (finger-written words and online calligraphy
 * strokes) at <= 2% wrong-word false positives per negative type; see
 * docs/research/05-web-handwriting-second-look.md.
 */
export const PPOCR_GAP_THRESHOLD = -0.4;
/**
 * Two-letter expected words are always left undecided: on held-out finger-written
 * words the 2-letter split had 3.57% wrong-word false positives (2/56) at -0.4
 * because lookalike short words can score above the true word.
 */
export const PPOCR_MIN_AUTO_LENGTH = 3;

const BLANK_ID = 0;

/** Normalise an expected word to the simple, unvocalised spelling used by the model. */
export function normalizeWordForMatch(input: string): string {
  return normalizeStrict(input).replace(/\s+/g, '');
}

export function buildCharToId(dict: readonly string[]): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 1; i < dict.length; i += 1) {
    const ch = dict[i];
    if (!map.has(ch)) map.set(ch, i);
  }
  return map;
}

export const PPOCR_CHAR_TO_ID = buildCharToId(PPOCR_DICT);
export const PPOCR_SPACE_ID = PPOCR_DICT.length - 1;

function finitePoint(x: number, y: number): boolean {
  return Number.isFinite(x) && Number.isFinite(y);
}

function stampDisk(gray: Uint8Array, W: number, H: number, cx: number, cy: number, r: number): void {
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(W - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(H - 1, Math.ceil(cy + r));
  const r2 = r * r;
  for (let y = y0; y <= y1; y += 1) {
    const dy = y - cy;
    const row = y * W;
    for (let x = x0; x <= x1; x += 1) {
      const dx = x - cx;
      if (dx * dx + dy * dy <= r2) gray[row + x] = 0;
    }
  }
}

function drawThickSegment(
  gray: Uint8Array,
  W: number,
  H: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  radius: number
): void {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(dist / 0.45));
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    stampDisk(gray, W, H, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, radius);
  }
}

/** Render strokes into a 96px-high black-on-white canvas, then resize to 48px high tensor-ready floats. */
export function rasterizeWordStrokes(strokes: Stroke[]): {
  data: Float32Array;
  width: number;
  height: number;
} | null {
  const clean = strokes.filter(
    (s) => s.points.length > 0 && s.points.some((p) => finitePoint(p.x, p.y))
  );
  if (clean.length === 0) return null;

  let xMin = Infinity;
  let xMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const stroke of clean) {
    for (const p of stroke.points) {
      if (!finitePoint(p.x, p.y)) continue;
      if (p.x < xMin) xMin = p.x;
      if (p.x > xMax) xMax = p.x;
      if (p.y < yMin) yMin = p.y;
      if (p.y > yMax) yMax = p.y;
    }
  }
  const w = Math.max(1e-6, xMax - xMin);
  const h = Math.max(1e-6, yMax - yMin);
  const availH = RENDER_HEIGHT - 2 * RENDER_MARGIN;
  const availW = MAX_RENDER_WIDTH - 2 * RENDER_MARGIN;
  let sc = Math.min(availH / h, availW / w);
  if (!Number.isFinite(sc) || sc <= 0) sc = 1;
  const W = Math.min(MAX_RENDER_WIDTH, Math.max(RENDER_HEIGHT, Math.round(w * sc) + 2 * RENDER_MARGIN));
  const H = RENDER_HEIGHT;
  const ox = (W - w * sc) / 2;
  const oy = (H - h * sc) / 2;

  const gray = new Uint8Array(W * H).fill(255);
  const radius = RENDER_STROKE_WIDTH / 2;
  for (const stroke of clean) {
    const pts = stroke.points
      .filter((p) => finitePoint(p.x, p.y))
      .map((p) => [ox + (p.x - xMin) * sc, oy + (p.y - yMin) * sc] as const);
    if (pts.length === 0) continue;
    if (pts.length === 1) {
      stampDisk(gray, W, H, pts[0][0], pts[0][1], radius);
      continue;
    }
    for (let i = 1; i < pts.length; i += 1) {
      drawThickSegment(gray, W, H, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], radius);
    }
  }

  const targetH = PPOCR_INPUT_HEIGHT;
  const targetW = Math.max(MIN_TENSOR_WIDTH, Math.round((W * targetH) / H));
  const resized = new Float32Array(targetW * targetH);
  for (let y = 0; y < targetH; y += 1) {
    const sy = ((y + 0.5) * H) / targetH - 0.5;
    const y0 = Math.max(0, Math.min(H - 1, Math.floor(sy)));
    const y1 = Math.min(H - 1, y0 + 1);
    const wy = Math.max(0, Math.min(1, sy - y0));
    for (let x = 0; x < targetW; x += 1) {
      const sx = ((x + 0.5) * W) / targetW - 0.5;
      const x0 = Math.max(0, Math.min(W - 1, Math.floor(sx)));
      const x1 = Math.min(W - 1, x0 + 1);
      const wx = Math.max(0, Math.min(1, sx - x0));
      const v00 = gray[y0 * W + x0];
      const v01 = gray[y0 * W + x1];
      const v10 = gray[y1 * W + x0];
      const v11 = gray[y1 * W + x1];
      const v = (v00 * (1 - wx) + v01 * wx) * (1 - wy) + (v10 * (1 - wx) + v11 * wx) * wy;
      resized[y * targetW + x] = v;
    }
  }

  const out = new Float32Array(3 * targetH * targetW);
  const plane = targetH * targetW;
  for (let i = 0; i < plane; i += 1) {
    const v = (resized[i] / 255 - 0.5) / 0.5;
    out[i] = v;
    out[plane + i] = v;
    out[2 * plane + i] = v;
  }
  return { data: out, width: targetW, height: targetH };
}

/** Convert raw model output (probabilities or logits) into log-probabilities [T][C]. */
export function toLogProbs(raw: Float32Array, T: number, C: number): Float32Array {
  const out = new Float32Array(T * C);
  const firstBase = 0;
  let firstSum = 0;
  let firstMin = Infinity;
  for (let c = 0; c < C; c += 1) {
    const v = raw[firstBase + c];
    firstSum += v;
    if (v < firstMin) firstMin = v;
  }
  const looksLikeProbs = firstMin >= -1e-6 && firstSum > 0.9 && firstSum < 1.1;
  if (looksLikeProbs) {
    for (let i = 0; i < T * C; i += 1) {
      out[i] = Math.log(Math.max(raw[i], 1e-12));
    }
    return out;
  }
  for (let t = 0; t < T; t += 1) {
    const base = t * C;
    let maxV = -Infinity;
    for (let c = 0; c < C; c += 1) {
      const v = raw[base + c];
      if (v > maxV) maxV = v;
    }
    let sum = 0;
    for (let c = 0; c < C; c += 1) {
      sum += Math.exp(raw[base + c] - maxV);
    }
    const lse = maxV + Math.log(Math.max(sum, 1e-30));
    for (let c = 0; c < C; c += 1) {
      out[base + c] = Math.max(-100, raw[base + c] - lse);
    }
  }
  return out;
}

export interface GreedyDecode {
  visual: string;
  logical: string;
  score: number;
}

export function greedyDecode(
  logProbs: Float32Array,
  T: number,
  C: number,
  dict: readonly string[] = PPOCR_DICT
): GreedyDecode {
  const chars: string[] = [];
  let score = 0;
  let prev = -1;
  for (let t = 0; t < T; t += 1) {
    const base = t * C;
    let best = 0;
    let bestVal = logProbs[base];
    for (let c = 1; c < C; c += 1) {
      const v = logProbs[base + c];
      if (v > bestVal) {
        bestVal = v;
        best = c;
      }
    }
    score += bestVal;
    if (best !== BLANK_ID && best !== prev) {
      chars.push(dict[best] ?? '');
    }
    prev = best;
  }
  const visual = chars.join('');
  const logical = Array.from(visual).reverse().join('');
  return { visual, logical, score };
}

const NEG_INF = -1e30;

function logAdd(a: number, b: number): number {
  if (a <= NEG_INF) return b;
  if (b <= NEG_INF) return a;
  if (a > b) return a + Math.log1p(Math.exp(b - a));
  return b + Math.log1p(Math.exp(a - b));
}

/** Exact CTC forward log-likelihood of a token sequence over the full frame range. */
export function ctcForwardLogProb(
  logProbs: Float32Array,
  T: number,
  C: number,
  tokenIds: number[]
): number {
  const L = tokenIds.length;
  if (L === 0) return 0;
  if (T <= 0) return NEG_INF;
  const S = 2 * L + 1;
  const ext = new Int32Array(S);
  for (let i = 0; i < L; i += 1) ext[2 * i + 1] = tokenIds[i];
  let prev = new Float64Array(S).fill(NEG_INF);
  let curr = new Float64Array(S).fill(NEG_INF);
  prev[0] = logProbs[0];
  if (S > 1) prev[1] = logProbs[ext[1]];
  for (let t = 1; t < T; t += 1) {
    const base = t * C;
    curr.fill(NEG_INF);
    for (let s = 0; s < S; s += 1) {
      let v = prev[s];
      if (s > 0) v = logAdd(v, prev[s - 1]);
      if (s > 1 && ext[s] !== BLANK_ID && ext[s] !== ext[s - 2]) {
        v = logAdd(v, prev[s - 2]);
      }
      if (v > NEG_INF / 2) curr[s] = v + logProbs[base + ext[s]];
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  const endValue = logAdd(prev[S - 1], S > 1 ? prev[S - 2] : NEG_INF);
  return endValue;
}

export interface ExpectedWordScore {
  normalised: string;
  greedyVisual: string;
  greedyLogical: string;
  greedyScore: number;
  forcedLogProb: number;
  forcedPerChar: number;
  gapPerChar: number;
  correct: boolean;
}

/**
 * Score the known expected word against the model's full CTC distribution.
 * Returns null when the expected word contains no model characters or nothing was drawn.
 */
export function scoreExpectedWord(
  rawLogitsOrProbs: Float32Array,
  T: number,
  C: number,
  expectedText: string,
  threshold: number = PPOCR_GAP_THRESHOLD
): ExpectedWordScore | null {
  const normalised = normalizeWordForMatch(expectedText);
  if (!normalised) return null;
  const ids: number[] = [];
  const visualChars = Array.from(normalised).reverse();
  for (const ch of visualChars) {
    if (ch === ' ') continue;
    const id = PPOCR_CHAR_TO_ID.get(ch);
    if (id === undefined) return null;
    ids.push(id);
  }
  if (ids.length === 0) return null;

  const logProbs = toLogProbs(rawLogitsOrProbs, T, C);
  const greedy = greedyDecode(logProbs, T, C);
  const forced = ctcForwardLogProb(logProbs, T, C, ids);
  const greedyScore = greedy.score;
  const forcedPerChar = forced / ids.length;
  const gapPerChar = (forced - greedyScore) / ids.length;
  return {
    normalised,
    greedyVisual: greedy.visual,
    greedyLogical: greedy.logical,
    greedyScore,
    forcedLogProb: forced,
    forcedPerChar,
    gapPerChar,
    correct: gapPerChar >= threshold,
  };
}

/** Convenience for tests: the sliding-window gap metric used in the experiment. */
export function expectedWordMark(
  score: ExpectedWordScore | null
): 'correct' | null {
  return score && score.correct ? 'correct' : null;
}

export function emptyResult(index: number): { index: number; mark: null; source: 'auto' } {
  return { index, mark: null, source: 'auto' };
}

export function inkPointCount(ink: Ink): number {
  let n = 0;
  for (const s of ink.strokes) n += s.points.length;
  return n;
}
