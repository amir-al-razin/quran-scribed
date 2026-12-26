import type { ComposeCheck, ComposeLevel, Mark, TypedWord, WordUnit } from '../types.ts';
import { MARK_CHARS } from './characters.ts';
import {
  isPrefixOfWordSlots,
  matchWordSlots,
  parseClusters,
  wordSlots,
  type Cluster,
  type WordSlot,
} from './decompose.ts';
import { encodeForHafs } from './encoding.ts';

/**
 * Guided-style live typing state for one word:
 * - 'empty': nothing typed yet
 * - 'onTrack': valid prefix of an accepted solution (word not finished yet)
 * - 'complete': exact accepted match
 * - 'offTrack': cannot reach any accepted solution by appending more keys
 */
export type WordProgressState = 'empty' | 'onTrack' | 'complete' | 'offTrack';

/**
 * Word pairs written apart in Tanzil WordUnits where a single mushaf glyph spans
 * both tokens (from public/data/pages-v1 `ws` entries) or people naturally join them.
 */
const JOINED_MUSHAF_PAIRS: ReadonlySet<string> = new Set([
  'بعد\0ما',   // 2:181, 8:6, 13:37 (بَعْدَ مَا)
  'إل\0ياسين', // 37:130 (إِلْ يَاسِينَ)
]);

/**
 * Convert a typed ComposeKey id sequence into a single joined Arabic string
 * in correct Unicode combining order (base letter, shadda, vowel/tanween/sukun,
 * dagger alef, madda), encoded for the KFGQPC Hafs font.
 *
 * Always renders the whole word as one text run so Arabic shaping/joining works.
 */
export function typedToText(keys: readonly string[]): string {
  const { clusters, leadingMarks } = parseClusters(keys);
  let out = '';
  for (const m of leadingMarks) {
    out += MARK_CHARS[m];
  }
  for (const c of clusters) {
    out += c.letter;
    for (const m of c.marks) {
      out += MARK_CHARS[m];
    }
  }
  return encodeForHafs(out);
}

/**
 * Safe display helper for "From memory" feedback style BEFORE the user taps Check.
 * Always shows only what the user actually typed (never reveals marks or mushaf
 * spelling early, so it cannot leak whether the word is correct).
 */
export function displayWordUnchecked(typed: readonly string[]): string {
  return typedToText(typed);
}

/**
 * Display string for a word AFTER checking (or in "Guided" feedback style).
 * Returns the exact KFGQPC Hafs word (`expected.h`, falling back to `expected.u`)
 * once it checks as correct; otherwise returns `typedToText(typed)`.
 *
 * WARNING: Do NOT call this from the UI before Check in "From memory" style,
 * because in "letters" level the vowel marks appear only once the word is right,
 * which would reveal the answer immediately. Use `displayWordUnchecked` instead.
 */
export function displayWord(
  typed: readonly string[],
  expected: WordUnit,
  level: ComposeLevel,
): string {
  if (checkWord(typed, expected, level).mark === 'correct') {
    return expected.h ?? expected.u;
  }
  return typedToText(typed);
}

/**
 * Check a single typed word against an expected WordUnit.
 *
 * - Accepts the modern spelling (`s` with marks), the Uthmani spelling (`u`),
 *   and any positional mixture of the two (including final `ي`/`ى`).
 * - `letters` level: letters must match an accepted mixture (marks ignored).
 * - `full` level: letters and mark sets on every letter must match an accepted
 *   mixture (mark order on a letter does not matter). If letters match but any
 *   mark differs or is missing/leading, returns `{ mark: 'close', reason: 'marks' }`.
 * - Otherwise returns `{ mark: 'wrong', reason: 'letters' }`.
 */
export function checkWord(
  typed: readonly string[],
  expected: WordUnit,
  level: ComposeLevel,
): { mark: Mark; reason?: 'letters' | 'marks' } {
  const { clusters: typedClusters, leadingMarks } = parseClusters(typed);
  if (typedClusters.length === 0) {
    return { mark: 'wrong', reason: 'letters' };
  }
  const withMarks = level === 'full';
  const slots = wordSlots(expected, level);
  const res = matchWordSlots(typedClusters, slots, withMarks);
  if (res === 'exact') {
    if (withMarks && leadingMarks.length > 0) {
      return { mark: 'close', reason: 'marks' };
    }
    return { mark: 'correct' };
  }
  if (res === 'lettersOnly') {
    return { mark: 'close', reason: 'marks' };
  }
  return { mark: 'wrong', reason: 'letters' };
}

/**
 * Live prefix progress check for **Guided style ONLY**.
 *
 * WARNING: NEVER call this from "From memory" style! It reveals whether the
 * user's current keystrokes are on track toward the expected word.
 *
 * Returns:
 * - `'empty'`: no keys typed yet
 * - `'complete'`: matches an accepted solution completely
 * - `'onTrack'`: valid prefix of an accepted solution (e.g. "يا" for "يا أيها")
 * - `'offTrack'`: diverges from every accepted solution
 */
export function wordProgress(
  typed: readonly string[],
  expected: WordUnit,
  level: ComposeLevel,
): WordProgressState {
  if (typed.length === 0) return 'empty';
  const { clusters: tc, leadingMarks } = parseClusters(typed);
  if (leadingMarks.length > 0 || tc.length === 0) return 'offTrack';

  const withMarks = level === 'full';
  const slots = wordSlots(expected, level);
  if (matchWordSlots(tc, slots, withMarks) === 'exact') {
    return 'complete';
  }
  if (isPrefixOfWordSlots(tc, slots, withMarks)) {
    return 'onTrack';
  }
  return 'offTrack';
}

function clusterLettersSig(clusters: readonly Cluster[]): string {
  let out = '';
  for (let i = 0; i < clusters.length; i++) out += clusters[i]!.letter;
  return out;
}

function clusterFullSig(clusters: readonly Cluster[]): string {
  let out = '';
  for (let i = 0; i < clusters.length; i++) {
    const c = clusters[i]!;
    out += c.letter;
    if (c.marks.length > 0) {
      out += '\u0001';
      out += c.marks.join(',');
    }
    out += '\u0002';
  }
  return out;
}

/**
 * Align typed words against expected words using dynamic programming so a single
 * missing, extra, swapped, split, or joined word never cascades errors onto the
 * rest of the ayah.
 *
 * Returns:
 * - `results`: one ComposeCheck per expected word index [0..expected.length-1]
 * - `extra`: 0-based indices into `typedWords` that did not align to any expected word
 */
export function checkAyah(
  typedWords: readonly TypedWord[],
  expected: readonly WordUnit[],
  level: ComposeLevel,
): { results: ComposeCheck[]; extra: number[] } {
  const n = expected.length;
  const m = typedWords.length;
  const isFull = level === 'full';

  // Precompute slots, fast O(1) signature sets, length bounds, and letter arrays once per expected word.
  const expSlots: WordSlot[][] = new Array(n);
  const expLetterSets: Set<string>[] = new Array(n);
  const expFullSets: Set<string>[] = new Array(n);
  const expLetterArr: string[][] = new Array(n);
  const expMinLen: number[] = new Array(n);
  const expMaxLen: number[] = new Array(n);
  const expMaxSplits: number[] = new Array(n);

  for (let i = 0; i < n; i++) {
    const w = expected[i]!;
    const slots = wordSlots(w, level);
    expSlots[i] = slots;
    let mn = 0;
    let mx = 0;
    const modClusters: Cluster[] = [];
    const altClusters: Cluster[] = [];
    let hasAlt = false;
    for (let si = 0; si < slots.length; si++) {
      const slot = slots[si]!;
      let lo = slot.modern.length;
      let hi = slot.modern.length;
      for (let c = 0; c < slot.modern.length; c++) modClusters.push(slot.modern[c]!);
      if (slot.alts.length > 0) {
        hasAlt = true;
        const a0 = slot.alts[0]!;
        for (let c = 0; c < a0.length; c++) altClusters.push(a0[c]!);
        for (let ai = 0; ai < slot.alts.length; ai++) {
          const len = slot.alts[ai]!.length;
          if (len < lo) lo = len;
          if (len > hi) hi = len;
        }
      } else {
        for (let c = 0; c < slot.modern.length; c++) altClusters.push(slot.modern[c]!);
      }
      mn += lo;
      mx += hi;
    }
    expMinLen[i] = mn;
    expMaxLen[i] = mx;

    const lSet = new Set<string>();
    const fSet = new Set<string>();
    const modL = clusterLettersSig(modClusters);
    lSet.add(modL);
    fSet.add(isFull ? clusterFullSig(modClusters) : modL);
    if (hasAlt) {
      const altL = clusterLettersSig(altClusters);
      lSet.add(altL);
      fSet.add(isFull ? clusterFullSig(altClusters) : altL);
    }
    expLetterSets[i] = lSet;
    expFullSets[i] = fSet;
    expLetterArr[i] = [...lSet];
    expMaxSplits[i] = w.s.includes(' ') ? w.s.split(' ').length : 1;
  }

  const typedClustersArr: Cluster[][] = new Array(m);
  const typedLetters: string[] = new Array(m);
  const typedFulls: string[] = new Array(m);
  const typedHasLeading: boolean[] = new Array(m);
  const typedEmpty: boolean[] = new Array(m);
  for (let j = 0; j < m; j++) {
    const { clusters, leadingMarks } = parseClusters(typedWords[j]!.keys);
    typedClustersArr[j] = clusters;
    typedEmpty[j] = clusters.length === 0;
    typedHasLeading[j] = leadingMarks.length > 0;
    const tl = clusterLettersSig(clusters);
    typedLetters[j] = tl;
    typedFulls[j] = isFull ? clusterFullSig(clusters) : tl;
  }

  // Memoized cell check: O(1) fast path for exact match & length mismatch, DP fallback for mixed spellings.
  const checkCache = new Int8Array(n * m).fill(-1);
  const fastCheck = (expIdx: number, typIdx: number): 0 | 1 | 2 => {
    const key = expIdx * m + typIdx;
    const cached = checkCache[key]!;
    if (cached !== -1) return cached as 0 | 1 | 2;
    let res: 0 | 1 | 2;
    const tLen = typedClustersArr[typIdx]!.length;
    if (tLen === 0 || tLen < expMinLen[expIdx]! || tLen > expMaxLen[expIdx]!) {
      res = 2;
    } else if (expFullSets[expIdx]!.has(typedFulls[typIdx]!)) {
      res = isFull && typedHasLeading[typIdx] ? 1 : 0;
    } else if (!isFull && expLetterSets[expIdx]!.has(typedLetters[typIdx]!)) {
      res = 0;
    } else {
      const mRes = matchWordSlots(typedClustersArr[typIdx]!, expSlots[expIdx]!, isFull);
      if (mRes === 'exact') res = isFull && typedHasLeading[typIdx] ? 1 : 0;
      else if (mRes === 'lettersOnly') res = 1;
      else res = 2;
    }
    checkCache[key] = res;
    return res;
  };

  // Precompute known joined mushaf pair combined slots.
  const pairSlots: (WordSlot[] | null)[] = new Array(n).fill(null);
  for (let i = 1; i < n; i++) {
    if (JOINED_MUSHAF_PAIRS.has(`${expected[i - 1]!.s}\0${expected[i]!.s}`)) {
      pairSlots[i] = [...expSlots[i - 1]!, ...expSlots[i]!];
    }
  }

  const COST_MATCH = 0;
  const COST_CLOSE = 0.25;
  const COST_SUB = 1.0;
  const COST_GAP = 1.0;
  const COST_SWAP = 0.5;
  const COST_JOIN_WRONG = 0.6;

  const INF = 1e9;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(INF));
  const op: Int8Array[] = Array.from({ length: n + 1 }, () => new Int8Array(m + 1));
  const span: Int8Array[] = Array.from({ length: n + 1 }, () => new Int8Array(m + 1));

  dp[0]![0] = 0;
  for (let i = 1; i <= n; i++) {
    dp[i]![0] = i * COST_GAP;
    op[i]![0] = 2;
  }
  for (let j = 1; j <= m; j++) {
    dp[0]![j] = j * COST_GAP;
    op[0]![j] = 3;
  }

  // Precompute joined-pair length bounds so the inner DP loop skips non-matching lengths in O(1).
  const expPairMinLen = new Int16Array(n);
  const expPairMaxLen = new Int16Array(n);
  for (let i = 1; i < n; i++) {
    expPairMinLen[i] = expMinLen[i - 1]! + expMinLen[i]!;
    expPairMaxLen[i] = expMaxLen[i - 1]! + expMaxLen[i]!;
  }

  for (let i = 1; i <= n; i++) {
    const ei = i - 1;
    const maxK = expMaxSplits[ei]!;
    const dpRow = dp[i]!;
    const dpPrev = dp[i - 1]!;
    const opRow = op[i]!;
    const spanRow = span[i]!;
    const knownPairSlots = i >= 2 ? pairSlots[ei]! : null;
    const pairMin = i >= 2 ? expPairMinLen[ei]! : 0;
    const pairMax = i >= 2 ? expPairMaxLen[ei]! : -1;

    for (let j = 1; j <= m; j++) {
      const tj = j - 1;
      const tLen = typedLetters[tj]!.length;
      const fc = fastCheck(ei, tj);
      const subCost = fc === 0 ? COST_MATCH : fc === 1 ? COST_CLOSE : COST_SUB;

      let best = dpPrev[j - 1]! + subCost;
      let bestOp = 1;
      let bestSpan = 1;

      const delCost = dpPrev[j]! + COST_GAP;
      if (delCost < best) {
        best = delCost;
        bestOp = 2;
        bestSpan = 1;
      }

      const insCost = dpRow[j - 1]! + COST_GAP;
      if (insCost < best) {
        best = insCost;
        bestOp = 3;
        bestSpan = 1;
      }

      // Split-typed words matching one multi-token WordUnit (e.g. "يا" + "أيها" -> يَٰٓأَيُّهَا).
      if (maxK >= 2) {
        const upper = maxK < j ? maxK : j;
        for (let k = 2; k <= upper; k++) {
          let totalL = 0;
          for (let t = j - k; t < j; t++) totalL += typedClustersArr[t]!.length;
          if (totalL < expMinLen[ei]! || totalL > expMaxLen[ei]!) continue;
          const merged: Cluster[] = [];
          let hasLead = false;
          for (let t = j - k; t < j; t++) {
            const cs = typedClustersArr[t]!;
            for (let c = 0; c < cs.length; c++) merged.push(cs[c]!);
            if (typedHasLeading[t]) hasLead = true;
          }
          if (merged.length > 0) {
            const mr = matchWordSlots(merged, expSlots[ei]!, isFull);
            if (mr !== 'none') {
              const isCorrect = mr === 'exact' && (!isFull || !hasLead);
              const mCost = dpPrev[j - k]! + (isCorrect ? COST_MATCH : COST_CLOSE);
              if (mCost < best) {
                best = mCost;
                bestOp = 6;
                bestSpan = k;
              }
            }
          }
        }
      }

      // Adjacent swap: expected[i-2] matches typed[j-1] AND expected[i-1] matches typed[j-2].
      if (i >= 2 && j >= 2) {
        if (fastCheck(i - 2, tj) !== 2 && fastCheck(ei, j - 2) !== 2) {
          const swapCost = dp[i - 2]![j - 2]! + COST_SWAP;
          if (swapCost < best) {
            best = swapCost;
            bestOp = 4;
            bestSpan = 1;
          }
        }
      }

      // Joined 2 expected words into 1 typed word (O(1) length check skips 99%+ of cells).
      if (tLen >= pairMin && tLen <= pairMax) {
        if (knownPairSlots) {
          const mr = matchWordSlots(typedClustersArr[tj]!, knownPairSlots, isFull);
          if (mr !== 'none') {
            const isCorrect = mr === 'exact' && (!isFull || !typedHasLeading[tj]);
            const pCost = dp[i - 2]![j - 1]! + (isCorrect ? COST_MATCH : COST_CLOSE);
            if (pCost < best) {
              best = pCost;
              bestOp = 7;
              bestSpan = 1;
            }
          }
        } else {
          const tl = typedLetters[tj]!;
          let joinedMatch = false;
          const aArr = expLetterArr[i - 2]!;
          const bArr = expLetterArr[ei]!;
          for (let a = 0; a < aArr.length; a++) {
            const pa = aArr[a]!;
            if (!tl.startsWith(pa)) continue;
            const rem = tl.slice(pa.length);
            for (let b = 0; b < bArr.length; b++) {
              if (rem === bArr[b]!) {
                joinedMatch = true;
                break;
              }
            }
            if (joinedMatch) break;
          }
          if (joinedMatch) {
            const joinCost = dp[i - 2]![j - 1]! + COST_JOIN_WRONG;
            if (joinCost < best) {
              best = joinCost;
              bestOp = 5;
              bestSpan = 1;
            }
          }
        }
      }

      dpRow[j] = best;
      opRow[j] = bestOp;
      spanRow[j] = bestSpan;
    }
  }

  const results: (ComposeCheck | undefined)[] = new Array(n);
  const extra: number[] = [];

  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const code = op[i]![j]!;
    if (code === 1) {
      const tw = typedWords[j - 1]!;
      const fc = fastCheck(i - 1, j - 1);
      results[i - 1] = {
        index: i - 1,
        mark: fc === 0 ? 'correct' : fc === 1 ? 'close' : 'wrong',
        reason: fc === 0 ? undefined : fc === 1 ? 'marks' : 'letters',
        read: typedToText(tw.keys),
        source: 'auto',
      };
      i--;
      j--;
    } else if (code === 2) {
      results[i - 1] = {
        index: i - 1,
        mark: 'wrong',
        reason: 'missing',
        source: 'auto',
      };
      i--;
    } else if (code === 3) {
      extra.push(j - 1);
      j--;
    } else if (code === 4) {
      results[i - 2] = {
        index: i - 2,
        mark: 'wrong',
        reason: 'swapped',
        swappedWith: i - 1,
        read: typedToText(typedWords[j - 2]!.keys),
        source: 'auto',
      };
      results[i - 1] = {
        index: i - 1,
        mark: 'wrong',
        reason: 'swapped',
        swappedWith: i - 2,
        read: typedToText(typedWords[j - 1]!.keys),
        source: 'auto',
      };
      i -= 2;
      j -= 2;
    } else if (code === 5) {
      const read = typedToText(typedWords[j - 1]!.keys);
      results[i - 1] = {
        index: i - 1,
        mark: 'wrong',
        reason: 'letters',
        read,
        source: 'auto',
      };
      results[i - 2] = {
        index: i - 2,
        mark: 'wrong',
        reason: 'letters',
        read,
        source: 'auto',
      };
      i -= 2;
      j -= 1;
    } else if (code === 6) {
      const k = span[i]![j]!;
      const mergedKeys: string[] = [];
      const readParts: string[] = [];
      for (let t = j - k; t < j; t++) {
        for (const key of typedWords[t]!.keys) mergedKeys.push(key);
        readParts.push(typedToText(typedWords[t]!.keys));
      }
      const c = checkWord(mergedKeys, expected[i - 1]!, level);
      results[i - 1] = {
        index: i - 1,
        mark: c.mark,
        reason: c.reason,
        read: readParts.join(' '),
        source: 'auto',
      };
      i--;
      j -= k;
    } else if (code === 7) {
      const tw = typedWords[j - 1]!;
      const ei = i - 1;
      const mr = matchWordSlots(typedClustersArr[j - 1]!, pairSlots[ei]!, isFull);
      const isCorrect = mr === 'exact' && (!isFull || !typedHasLeading[j - 1]);
      const read = typedToText(tw.keys);
      results[i - 1] = {
        index: i - 1,
        mark: isCorrect ? 'correct' : 'close',
        reason: isCorrect ? undefined : 'marks',
        read,
        source: 'auto',
      };
      results[i - 2] = {
        index: i - 2,
        mark: isCorrect ? 'correct' : 'close',
        reason: isCorrect ? undefined : 'marks',
        read,
        source: 'auto',
      };
      i -= 2;
      j -= 1;
    } else {
      throw new Error(`Unexpected DP op code ${code} at (${i}, ${j})`);
    }
  }

  extra.sort((a, b) => a - b);
  return {
    results: results as ComposeCheck[],
    extra,
  };
}

export interface ExtraWordInfo {
  /** 0-based index in the non-empty typed word list. */
  typedIndex: number;
  /** Rendered Arabic text of the extra word the user wrote. */
  text: string;
  /** Expected word count before this extra word (0 = before word 1, N = after word N). */
  afterWord: number;
}

export interface LettersEvaluation {
  results: ComposeCheck[];
  extra: number[];
  extraWords: ExtraWordInfo[];
  /** True ONLY when every expected word is correct AND there are zero extra words. */
  isPerfect: boolean;
  /** Word marks for scoring, rating suggestion, saved attempts, and progress (includes 'wrong' for each extra word). */
  marksForRating: Mark[];
  correctCount: number;
}

/**
 * Single authoritative evaluator used by both the practice UI and the proof test
 * to decide whether an answer is "Every word right", find extra words at their
 * exact positions, and compute marks including extra-word mistakes.
 */
export function evaluateLettersAnswer(
  typedWords: readonly TypedWord[],
  expected: readonly WordUnit[],
  level: ComposeLevel,
  guidedWrongWords?: readonly number[],
): LettersEvaluation {
  const nonEmpty = typedWords.filter((w) => w.keys.length > 0);
  const { results: rawChecks, extra } = checkAyah(nonEmpty, expected, level);
  const wrongSet = guidedWrongWords ? new Set(guidedWrongWords) : null;

  const results = rawChecks.map((r) => {
    if (wrongSet && wrongSet.has(r.index) && r.mark === 'correct') {
      return { ...r, mark: 'close' as const, reason: 'letters' as const };
    }
    return r;
  });

  const extraSet = new Set(extra);
  const extraWords: ExtraWordInfo[] = [];
  let alignedSeen = 0;
  for (let ti = 0; ti < nonEmpty.length; ti++) {
    if (extraSet.has(ti)) {
      extraWords.push({
        typedIndex: ti,
        text: typedToText(nonEmpty[ti]!.keys),
        afterWord: Math.min(expected.length, alignedSeen),
      });
    } else {
      alignedSeen += 1;
    }
  }

  const correctCount = results.filter((r) => r.mark === 'correct').length;
  const isPerfect =
    results.length === expected.length &&
    extraWords.length === 0 &&
    correctCount === expected.length;

  const marksForRating: Mark[] = [
    ...results.map((r) => r.mark ?? 'wrong'),
    ...extraWords.map(() => 'wrong' as const),
  ];

  return {
    results,
    extra,
    extraWords,
    isPerfect,
    marksForRating,
    correctCount,
  };
}
