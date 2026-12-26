export interface Point2D {
  x: number;
  y: number;
}

export interface CornerPoints {
  topLeft: Point2D;
  topRight: Point2D;
  bottomRight: Point2D;
  bottomLeft: Point2D;
}

export interface LoadedPaperSource {
  dataUrl: string;
  width: number;
  height: number;
  corners: CornerPoints;
  detected: boolean;
}

export interface CleanPhotoResult {
  image: ImageData;
  usedFallback: boolean;
  reason?: 'almost-black' | 'almost-white';
}

const MAX_PROCESSING_SIDE = 1600;

/** Solve 8x8 linear system (Gaussian elimination with partial pivoting). */
function solve8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-10) return null;
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }
    const div = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) M[r][j] -= factor * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

function computeInverseHomography(
  corners: CornerPoints,
  outW: number,
  outH: number
): number[] | null {
  const dst = [
    { x: 0, y: 0 },
    { x: outW - 1, y: 0 },
    { x: outW - 1, y: outH - 1 },
    { x: 0, y: outH - 1 },
  ];
  const src = [corners.topLeft, corners.topRight, corners.bottomRight, corners.bottomLeft];
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = dst[i];
    const { x: u, y: v } = src[i];
    A.push([x, y, 1, 0, 0, 0, -x * u, -y * u]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -x * v, -y * v]);
    b.push(v);
  }
  const h = solve8(A, b);
  return h ? [...h, 1] : null;
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function makeImageData(data: Uint8ClampedArray, width: number, height: number): ImageData {
  if (typeof ImageData !== 'undefined') {
    const copy = new Uint8ClampedArray(data.length);
    copy.set(data);
    return new ImageData(copy, width, height);
  }
  return { data, width, height, colorSpace: 'srgb' } as ImageData;
}

export function fullFrameCorners(width: number, height: number): CornerPoints {
  const padX = Math.round(width * 0.04);
  const padY = Math.round(height * 0.04);
  return {
    topLeft: { x: padX, y: padY },
    topRight: { x: Math.max(padX + 1, width - padX), y: padY },
    bottomRight: { x: Math.max(padX + 1, width - padX), y: Math.max(padY + 1, height - padY) },
    bottomLeft: { x: padX, y: Math.max(padY + 1, height - padY) },
  };
}

/** Clamp corners strictly inside image bounds. */
export function clampCorners(corners: CornerPoints, width: number, height: number): CornerPoints {
  const c = (p: Point2D): Point2D => ({
    x: Math.max(0, Math.min(width - 1, Number.isFinite(p.x) ? p.x : 0)),
    y: Math.max(0, Math.min(height - 1, Number.isFinite(p.y) ? p.y : 0)),
  });
  return {
    topLeft: c(corners.topLeft),
    topRight: c(corners.topRight),
    bottomRight: c(corners.bottomRight),
    bottomLeft: c(corners.bottomLeft),
  };
}

/** Bilinear perspective warp from arbitrary quad into an axis-aligned ImageData. */
export function warpPerspective(src: ImageData, corners: CornerPoints): ImageData {
  const safe = clampCorners(corners, src.width, src.height);
  const topW = dist(safe.topLeft, safe.topRight);
  const botW = dist(safe.bottomLeft, safe.bottomRight);
  const leftH = dist(safe.topLeft, safe.bottomLeft);
  const rightH = dist(safe.topRight, safe.bottomRight);
  const outW = Math.max(16, Math.round(Math.max(topW, botW)));
  const outH = Math.max(16, Math.round(Math.max(leftH, rightH)));

  const H = computeInverseHomography(safe, outW, outH);
  const out = new Uint8ClampedArray(outW * outH * 4);
  if (!H) {
    return makeImageData(new Uint8ClampedArray(src.data), src.width, src.height);
  }

  const sW = src.width;
  const sH = src.height;
  const sD = src.data;
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const denom = H[6] * x + H[7] * y + H[8];
      const sx = (H[0] * x + H[1] * y + H[2]) / denom;
      const sy = (H[3] * x + H[4] * y + H[5]) / denom;
      const di = (y * outW + x) * 4;
      if (sx < 0 || sy < 0 || sx >= sW - 1 || sy >= sH - 1) {
        out[di] = 255;
        out[di + 1] = 255;
        out[di + 2] = 255;
        out[di + 3] = 255;
        continue;
      }
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const wx = sx - x0;
      const wy = sy - y0;
      const i00 = (y0 * sW + x0) * 4;
      const i01 = i00 + 4;
      const i10 = i00 + sW * 4;
      const i11 = i10 + 4;
      for (let c = 0; c < 3; c++) {
        const v0 = sD[i00 + c] * (1 - wx) + sD[i01 + c] * wx;
        const v1 = sD[i10 + c] * (1 - wx) + sD[i11 + c] * wx;
        out[di + c] = Math.round(v0 * (1 - wy) + v1 * wy);
      }
      out[di + 3] = 255;
    }
  }
  return makeImageData(out, outW, outH);
}

/**
 * Compute luminance stats to detect degenerate clean-up results (almost all
 * black or almost all white when the input actually contained visible contrast).
 */
export function assessCleanedImage(
  cleaned: ImageData,
  original: ImageData
): 'ok' | 'almost-black' | 'almost-white' {
  const total = cleaned.width * cleaned.height;
  if (total === 0) return 'ok';

  let dark = 0;
  let bright = 0;
  let lumSum = 0;
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    const lum = 0.299 * cleaned.data[p] + 0.587 * cleaned.data[p + 1] + 0.114 * cleaned.data[p + 2];
    lumSum += lum;
    if (lum < 80) dark += 1;
    if (lum > 235) bright += 1;
  }

  const mean = lumSum / total;
  if (dark / total > 0.85 || mean < 35) {
    return 'almost-black';
  }

  // Only treat almost-all-white as a failure if the original had non-trivial dark ink
  if (bright / total > 0.998) {
    let origMin = 255;
    let origMax = 0;
    const step = Math.max(1, Math.floor(total / 20_000));
    for (let i = 0; i < total; i += step) {
      const p = i * 4;
      const lum = 0.299 * original.data[p] + 0.587 * original.data[p + 1] + 0.114 * original.data[p + 2];
      if (lum < origMin) origMin = lum;
      if (lum > origMax) origMax = lum;
    }
    if (origMax - origMin > 45) {
      return 'almost-white';
    }
  }

  return 'ok';
}

/**
 * Remove uneven lighting / shadows from a photo of handwritten paper using
 * integral-image local illumination normalization, preserving dark, blue, and
 * faint pencil strokes while pushing shaded paper backgrounds to crisp white.
 */
export function removeShadowsAndEnhance(src: ImageData): ImageData {
  const W = src.width;
  const H = src.height;
  const d = src.data;
  const gray = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const p = i * 4;
    gray[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
  }

  const stride = W + 1;
  const integral = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let rowSum = 0;
    const gRow = y * W;
    const iRow = (y + 1) * stride;
    const pRow = y * stride;
    for (let x = 0; x < W; x++) {
      rowSum += gray[gRow + x];
      integral[iRow + x + 1] = integral[pRow + x + 1] + rowSum;
    }
  }

  const half = Math.max(10, Math.min(40, Math.round(Math.max(W, H) * 0.03)));
  const out = new Uint8ClampedArray(W * H * 4);

  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - half);
    const y1 = Math.min(H, y + half + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - half);
      const x1 = Math.min(W, x + half + 1);
      const area = (x1 - x0) * (y1 - y0);
      const sum =
        integral[y1 * stride + x1] -
        integral[y0 * stride + x1] -
        integral[y1 * stride + x0] +
        integral[y0 * stride + x0];
      const bg = Math.max(20, sum / area);

      const ratio = gray[y * W + x] / bg;
      let v: number;
      if (ratio >= 0.94) {
        v = 255;
      } else if (ratio <= 0.52) {
        v = Math.max(0, Math.round((ratio / 0.52) * 30));
      } else {
        // Slightly stronger contrast ramp so faint pencil stays crisp against white
        const t = (ratio - 0.52) / 0.42;
        v = Math.round(30 + Math.pow(t, 1.35) * 225);
      }

      const p = (y * W + x) * 4;
      out[p] = v;
      out[p + 1] = v;
      out[p + 2] = v;
      out[p + 3] = 255;
    }
  }

  return makeImageData(out, W, H);
}

/**
 * Clean and optionally straighten a photo, automatically falling back to the
 * straightened original if clean-up produces an almost all-black or all-white image.
 */
export function cleanPhotoWithFallback(
  image: ImageData,
  corners?: CornerPoints
): CleanPhotoResult {
  const straightened = corners ? warpPerspective(image, corners) : image;
  const cleaned = removeShadowsAndEnhance(straightened);
  const status = assessCleanedImage(cleaned, straightened);
  if (status !== 'ok') {
    return { image: straightened, usedFallback: true, reason: status };
  }
  return { image: cleaned, usedFallback: false };
}

/**
 * Straighten and clean a photo of handwritten paper so ink is crisp and
 * shadows are removed. Uses `scanic.scanDocument` for auto corner detection
 * when `corners` are omitted in the browser.
 */
export async function cleanPhoto(
  image: ImageData,
  corners?: CornerPoints
): Promise<ImageData> {
  let targetCorners = corners;
  if (!targetCorners && typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.putImageData(image, 0, 0);
      const det = await detectDocumentCorners(canvas);
      if (det.detected) targetCorners = det.corners;
    }
  }
  return cleanPhotoWithFallback(image, targetCorners).image;
}

function quadArea(c: CornerPoints): number {
  const pts = [c.topLeft, c.topRight, c.bottomRight, c.bottomLeft];
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

export function isPlausibleDocumentQuad(
  corners: CornerPoints,
  width: number,
  height: number
): boolean {
  const imgArea = width * height;
  if (imgArea <= 0) return false;
  const area = quadArea(corners);
  if (area < imgArea * 0.22 || area > imgArea * 0.99) return false;
  const minW = Math.min(dist(corners.topLeft, corners.topRight), dist(corners.bottomLeft, corners.bottomRight));
  const minH = Math.min(dist(corners.topLeft, corners.bottomLeft), dist(corners.topRight, corners.bottomRight));
  if (minW < width * 0.18 || minH < height * 0.18) return false;
  return true;
}

/** Detect document corners using scanic@2.0.0's real `scanDocument` API. */
export async function detectDocumentCorners(
  canvas: HTMLCanvasElement
): Promise<{ corners: CornerPoints; detected: boolean }> {
  try {
    const scanic = await import('scanic');
    if (typeof scanic.scanDocument === 'function') {
      const result = await scanic.scanDocument(canvas, {
        mode: 'detect',
        maxProcessingDimension: 800,
      });
      if (result?.success && result.corners) {
        const clamped = clampCorners(result.corners, canvas.width, canvas.height);
        if (isPlausibleDocumentQuad(clamped, canvas.width, canvas.height)) {
          return {
            corners: clamped,
            detected: true,
          };
        }
      }
    }
  } catch {
    // Graceful fallback to full-frame manual corners
  }
  return {
    corners: fullFrameCorners(canvas.width, canvas.height),
    detected: false,
  };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read the selected image.'));
    };
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read the selected image.'));
    img.src = src;
  });
}

/**
 * Load a paper photo file respecting EXIF orientation, downscale large images
 * (max 1600px side), and auto-detect document corners for interactive adjustment.
 */
export async function loadPaperPhoto(
  file: File,
  maxSide: number = MAX_PROCESSING_SIDE
): Promise<LoadedPaperSource> {
  const canvas = document.createElement('canvas');
  let usedBitmap = false;

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const scale = Math.min(1, maxSide / Math.max(bitmap.width || 1, bitmap.height || 1));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, w, h);
        usedBitmap = true;
      }
      bitmap.close();
    } catch {
      usedBitmap = false;
    }
  }

  if (!usedBitmap) {
    const rawUrl = await readFileAsDataUrl(file);
    const img = await loadHtmlImage(rawUrl);
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || 600) * scale));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not read the selected image.');
    ctx.drawImage(img, 0, 0, w, h);
  }

  const { corners, detected } = await detectDocumentCorners(canvas);
  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.9),
    width: canvas.width,
    height: canvas.height,
    corners,
    detected,
  };
}

/**
 * Apply corner crop + adaptive shadow clean-up to a loaded paper photo dataUrl.
 * If `useOriginal` is true, returns the resized EXIF-corrected photo unchanged.
 */
export async function finalizePaperPhoto(
  dataUrl: string,
  corners: CornerPoints | null,
  useOriginal: boolean
): Promise<{ dataUrl: string; usedFallback: boolean; reason?: 'almost-black' | 'almost-white' }> {
  if (useOriginal) {
    return { dataUrl, usedFallback: false };
  }
  const img = await loadHtmlImage(dataUrl);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { dataUrl, usedFallback: true };
  ctx.drawImage(img, 0, 0, w, h);
  const srcData = ctx.getImageData(0, 0, w, h);
  const res = cleanPhotoWithFallback(srcData, corners ?? undefined);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = res.image.width;
  outCanvas.height = res.image.height;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return { dataUrl, usedFallback: true };
  outCtx.putImageData(res.image, 0, 0);
  return {
    dataUrl: outCanvas.toDataURL('image/jpeg', 0.88),
    usedFallback: res.usedFallback,
    reason: res.reason,
  };
}
