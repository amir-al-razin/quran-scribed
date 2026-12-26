/**
 * Online-stroke word segmentation for the recogniser.
 *
 * Strategy (conservative):
 * 1. Cluster strokes into lines by vertical centre using the ruled line height.
 * 2. On each line, merge horizontally-overlapping/adjacent strokes (dots, diacritics).
 * 3. Reading order is top line to bottom line, and right-to-left within a line.
 * 4. We know how many expected words there are. Line breaks consume some boundaries;
 *    the remaining word boundaries are placed at the largest horizontal gaps among
 *    the x-clusters. If the strokes cannot be partitioned into exactly N non-empty
 *    groups, return null and let the caller leave every word undecided.
 */
import type { Ink, Stroke } from '../types.ts';

export interface SegmentedStroke {
  stroke: Stroke;
  index: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  yCenter: number;
  xCenter: number;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function segmentInkWords(ink: Ink, expectedCount: number): Stroke[][] | null {
  if (expectedCount <= 0) return [];
  const strokes = ink.strokes.filter(
    (s) => s.points.length > 0 && s.points.some((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
  );
  if (strokes.length < expectedCount) return null;

  const meta: SegmentedStroke[] = [];
  for (let index = 0; index < strokes.length; index += 1) {
    const stroke = strokes[index];
    let xMin = Infinity;
    let xMax = -Infinity;
    let yMin = Infinity;
    let yMax = -Infinity;
    for (const p of stroke.points) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      if (p.x < xMin) xMin = p.x;
      if (p.x > xMax) xMax = p.x;
      if (p.y < yMin) yMin = p.y;
      if (p.y > yMax) yMax = p.y;
    }
    if (!Number.isFinite(xMin)) continue;
    meta.push({
      stroke,
      index,
      xMin,
      xMax,
      yMin,
      yMax,
      yCenter: (yMin + yMax) / 2,
      xCenter: (xMin + xMax) / 2,
    });
  }
  if (meta.length < expectedCount) return null;

  let lineHeight = ink.lineHeight;
  if (!Number.isFinite(lineHeight) || lineHeight <= 1) {
    const heights = meta.map((m) => m.yMax - m.yMin).filter((h) => h > 0);
    lineHeight = Math.max(16, median(heights) * 2.2);
  }

  // Cluster by vertical centre, top to bottom.
  const byY = [...meta].sort((a, b) => a.yCenter - b.yCenter);
  const rawLines: SegmentedStroke[][] = [];
  let current: SegmentedStroke[] = [];
  let currentSum = 0;
  for (const m of byY) {
    if (current.length === 0) {
      current = [m];
      currentSum = m.yCenter;
      continue;
    }
    const meanY = currentSum / current.length;
    if (Math.abs(m.yCenter - meanY) > 0.75 * lineHeight) {
      rawLines.push(current);
      current = [m];
      currentSum = m.yCenter;
    } else {
      current.push(m);
      currentSum += m.yCenter;
    }
  }
  if (current.length > 0) rawLines.push(current);

  // A single word can have detached dots/tall letters whose stroke centres spread
  // further than 0.75 line heights when the writer fills the ruled line. There can
  // never be more lines than words: merge the vertically closest lines until the
  // line count is <= expectedCount.
  while (rawLines.length > expectedCount) {
    let bestIdx = 0;
    let bestGap = Infinity;
    for (let i = 1; i < rawLines.length; i += 1) {
      const prevLine = rawLines[i - 1];
      const nextLine = rawLines[i];
      const prevMax = Math.max(...prevLine.map((m) => m.yMax));
      const nextMin = Math.min(...nextLine.map((m) => m.yMin));
      const gap = nextMin - prevMax;
      if (gap < bestGap) {
        bestGap = gap;
        bestIdx = i;
      }
    }
    const merged = [...rawLines[bestIdx - 1], ...rawLines[bestIdx]];
    rawLines.splice(bestIdx - 1, 2, merged);
  }

  interface XCluster {
    items: SegmentedStroke[];
    xMin: number;
    xMax: number;
  }

  const lines: XCluster[][] = [];
  for (const rawLine of rawLines) {
    // Right-to-left order within the line.
    const ordered = [...rawLine].sort((a, b) => b.xCenter - a.xCenter);
    const clusters: XCluster[] = [];
    for (const m of ordered) {
      if (clusters.length > 0) {
        const last = clusters[clusters.length - 1];
        const gap = last.xMin - m.xMax;
        if (gap <= 0.06 * lineHeight) {
          last.items.push(m);
          last.xMin = Math.min(last.xMin, m.xMin);
          last.xMax = Math.max(last.xMax, m.xMax);
          continue;
        }
      }
      clusters.push({ items: [m], xMin: m.xMin, xMax: m.xMax });
    }
    lines.push(clusters);
  }

  const candidates: Array<{ gap: number; line: number; cut: number }> = [];
  for (let li = 0; li < lines.length; li += 1) {
    const clusters = lines[li];
    for (let ci = 1; ci < clusters.length; ci += 1) {
      candidates.push({
        gap: clusters[ci - 1].xMin - clusters[ci].xMax,
        line: li,
        cut: ci,
      });
    }
  }
  const neededCuts = expectedCount - lines.length;
  if (neededCuts < 0 || neededCuts > candidates.length) return null;

  candidates.sort((a, b) => {
    if (b.gap !== a.gap) return b.gap - a.gap;
    if (a.line !== b.line) return a.line - b.line;
    return a.cut - b.cut;
  });
  const cutsByLine = new Map<number, Set<number>>();
  for (let i = 0; i < neededCuts; i += 1) {
    const c = candidates[i];
    let set = cutsByLine.get(c.line);
    if (!set) {
      set = new Set<number>();
      cutsByLine.set(c.line, set);
    }
    set.add(c.cut);
  }

  const words: Stroke[][] = [];
  for (let li = 0; li < lines.length; li += 1) {
    const cuts = cutsByLine.get(li) ?? new Set<number>();
    let group: SegmentedStroke[] = [];
    const clusters = lines[li];
    for (let ci = 0; ci < clusters.length; ci += 1) {
      if (cuts.has(ci) && group.length > 0) {
        words.push(group.map((m) => m.stroke));
        group = [];
      }
      group.push(...clusters[ci].items);
    }
    if (group.length > 0) {
      words.push(group.map((m) => m.stroke));
    }
  }
  if (words.length !== expectedCount) return null;
  return words;
}
