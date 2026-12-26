import type { ComposeLevel, WordUnit } from '../types.ts';
import { classifyChar, MARK_UNICODE_ORDER_INDEX, type MarkId } from './characters.ts';

/** One letter with its attached marks (unordered set, sorted canonically when emitted). */
export interface Cluster {
  letter: string; // e.g. 'ب' (without 'L:' prefix)
  marks: MarkId[]; // unique, sorted in MARK_UNICODE_ORDER
}

/**
 * One alignment slot between modern (`v` = Tanzil Simple v1.1, or `s` fallback)
 * and Uthmani (`u`) spellings. Any choice of option at each slot independently
 * produces a valid mixed spelling without exponential array expansion.
 */
export interface WordSlot {
  /** Primary modern spelling option (0..N clusters). Always used for solution() & key sets. */
  modern: Cluster[];
  /** Alternative Uthmani (or dot/tanween-placement) options (0..N clusters). */
  alts: Cluster[][];
}

/**
 * Marks that are ALWAYS optional at `full` level (never wrong when missing).
 * - `madda` (U+0653): 5,294 words in Uthmani, 0 in Tanzil Simple.
 * - `dagger-alef` (U+0670): recitation elongation sign.
 * - `sukun` (U+0652): frequently omitted in ordinary Arabic vowelling.
 */
export const OPTIONAL_MARKS: ReadonlySet<MarkId> = new Set([
  'madda',
  'dagger-alef',
  'sukun',
]);

function sortMarks(marks: MarkId[]): MarkId[] {
  const unique = [...new Set(marks)];
  unique.sort(
    (a, b) => (MARK_UNICODE_ORDER_INDEX.get(a) ?? 99) - (MARK_UNICODE_ORDER_INDEX.get(b) ?? 99),
  );
  return unique;
}

function cloneCluster(c: Cluster): Cluster {
  return { letter: c.letter, marks: [...c.marks] };
}

function clusterEq(a: Cluster, b: Cluster): boolean {
  if (a.letter !== b.letter || a.marks.length !== b.marks.length) return false;
  for (let i = 0; i < a.marks.length; i++) {
    if (a.marks[i] !== b.marks[i]) return false;
  }
  return true;
}

function clusterListEq(a: readonly Cluster[], b: readonly Cluster[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!clusterEq(a[i]!, b[i]!)) return false;
  }
  return true;
}

function lettersOf(clusters: readonly Cluster[]): string {
  let out = '';
  for (let i = 0; i < clusters.length; i++) out += clusters[i]!.letter;
  return out;
}

/**
 * Check whether `typedMarks` satisfies `targetMarks` on letter `letter` under
 * the full-level rules:
 * - Every required mark in `targetMarks` (not in OPTIONAL_MARKS) must be present.
 * - Every typed mark must either be in `targetMarks`, OR be `sukun` on ANY letter
 *   that carries no vowel/shadda in that target slot (including silent lam of
 *   the article, long vowels ي/و, bare م/ن/د/ذ/ب etc.).
 * - A `sukun` on a letter that carries a vowel/shadda is rejected ('close').
 */
export function marksMatch(
  _letter: string,
  typedMarks: readonly MarkId[],
  targetMarks: readonly MarkId[],
): boolean {
  // 1. Every non-optional target mark must be typed.
  for (let i = 0; i < targetMarks.length; i++) {
    const tm = targetMarks[i]!;
    if (OPTIONAL_MARKS.has(tm)) continue;
    if (!typedMarks.includes(tm)) return false;
  }
  // 2. Every typed mark must be allowed by target (or sukun on any vowelless letter).
  const isVowelless = targetMarks.every((m) => OPTIONAL_MARKS.has(m));
  for (let i = 0; i < typedMarks.length; i++) {
    const m = typedMarks[i]!;
    if (targetMarks.includes(m)) continue;
    if (m === 'sukun' && isVowelless) continue;
    return false;
  }
  return true;
}

/** Prefix check for active (last) typed cluster: every typed mark must be allowed. */
export function marksAreValidPrefix(
  _letter: string,
  typedMarks: readonly MarkId[],
  targetMarks: readonly MarkId[],
): boolean {
  const isVowelless = targetMarks.every((m) => OPTIONAL_MARKS.has(m));
  for (let i = 0; i < typedMarks.length; i++) {
    const m = typedMarks[i]!;
    if (targetMarks.includes(m)) continue;
    if (m === 'sukun' && isVowelless) continue;
    return false;
  }
  return true;
}

/**
 * Parse a ComposeKey id sequence into letter+marks clusters.
 * Any marks appearing before the first letter are collected in `leadingMarks`
 * so checking can reliably reject malformed sequences.
 */
export function parseClusters(keys: readonly string[]): {
  clusters: Cluster[];
  leadingMarks: MarkId[];
} {
  const clusters: Cluster[] = [];
  const leadingMarks: MarkId[] = [];

  for (const keyId of keys) {
    if (keyId.startsWith('L:')) {
      clusters.push({ letter: keyId.slice(2), marks: [] });
    } else if (keyId.startsWith('M:')) {
      const markId = keyId.slice(2) as MarkId;
      if (!MARK_UNICODE_ORDER_INDEX.has(markId)) {
        throw new Error(`Unknown mark key id: ${keyId}`);
      }
      const last = clusters[clusters.length - 1];
      if (last) {
        if (!last.marks.includes(markId)) {
          last.marks.push(markId);
        }
      } else {
        leadingMarks.push(markId);
      }
    } else {
      throw new Error(`Invalid ComposeKey id: ${keyId}`);
    }
  }

  for (const c of clusters) {
    c.marks.sort(
      (a, b) => (MARK_UNICODE_ORDER_INDEX.get(a) ?? 99) - (MARK_UNICODE_ORDER_INDEX.get(b) ?? 99),
    );
  }
  return { clusters, leadingMarks };
}

/** Flatten clusters back into a canonical ComposeKey id array. */
export function clustersToKeys(clusters: readonly Cluster[]): string[] {
  const out: string[] = [];
  for (const c of clusters) {
    out.push(`L:${c.letter}`);
    for (const m of c.marks) {
      out.push(`M:${m}`);
    }
  }
  return out;
}

/** Decompose raw Quran text (Uthmani, Simple, or Simple-Clean) into canonical clusters. */
export function textToClusters(text: string, includeMarks: boolean): Cluster[] {
  const clusters: Cluster[] = [];
  for (const ch of text) {
    const cls = classifyChar(ch);
    if (cls.kind === 'attach') continue;
    if (cls.kind === 'letter') {
      clusters.push({ letter: cls.char, marks: [] });
    } else if (includeMarks) {
      const last = clusters[clusters.length - 1];
      if (last && !last.marks.includes(cls.markId)) {
        last.marks.push(cls.markId);
      }
    }
  }
  if (includeMarks) {
    for (const c of clusters) {
      c.marks.sort(
        (a, b) => (MARK_UNICODE_ORDER_INDEX.get(a) ?? 99) - (MARK_UNICODE_ORDER_INDEX.get(b) ?? 99),
      );
    }
  }
  return clusters;
}

const HAMZA_COMPAT = new Set(['ء', 'أ', 'إ', 'ؤ', 'ئ']);

/** Are two letters orthographic variants of each other (hamza seats, ya/alef maqsura, sad/seen)? */
function isCompatibleLetter(u: string, s: string): boolean {
  if (u === s) return true;
  if ((u === 'ى' && s === 'ي') || (u === 'ي' && s === 'ى')) return true;
  if ((u === 'ى' && s === 'ا') || (u === 'ا' && s === 'ى')) return true;
  if (u === 'و' && s === 'ا') return true; // ٱلصَّلَوٰةَ -> الصلاة
  if (u === 'ص' && s === 'س') return true; // وَيَبْصُۜطُ -> ويبسط
  if (HAMZA_COMPAT.has(u) && HAMZA_COMPAT.has(s)) return true;
  return false;
}

/**
 * Align modern clusters (`word.v` with marks, or `word.s` fallback) against
 * Uthmani clusters (`word.u` with marks) into positional slots.
 *
 * Rules:
 * - Modern `v` letters & marks come FIRST in every slot (used by solution() & key sets).
 * - At each position, either `v`'s marks or `u`'s marks are accepted.
 * - Optional marks (`madda`, `dagger-alef`, `sukun`) are never wrong when missing.
 * - `sukun` on a long-vowel `ي` / `و` is accepted when added.
 * - Tanween fath (`fathatan`) before `ا` is accepted on the preceding letter OR on the `ا`.
 * - Final `ى` and `ي` are both accepted everywhere.
 * - Any positional mixture of modern and Uthmani options is accepted.
 */
export function wordSlots(word: WordUnit, level: ComposeLevel): WordSlot[] {
  const vClusters = textToClusters(word.v ?? word.s, level === 'full');

  if (level === 'letters') {
    const slots: WordSlot[] = vClusters.map((c) => ({
      modern: [{ letter: c.letter, marks: [] }],
      alts: [],
    }));
    addFinalYaDotVariant(slots);
    return slots;
  }

  const uClusters = textToClusters(word.u, true);

  let rawSlots: WordSlot[];

  // Fast path: exact same letter count and compatible letters.
  if (uClusters.length === vClusters.length) {
    let allCompat = true;
    for (let i = 0; i < uClusters.length; i++) {
      if (!isCompatibleLetter(uClusters[i]!.letter, vClusters[i]!.letter)) {
        allCompat = false;
        break;
      }
    }
    if (allCompat) {
      rawSlots = vClusters.map((vc, i) => {
        const uc = uClusters[i]!;
        const mod = cloneCluster(vc);
        const alts: Cluster[][] = [];
        if (!clusterEq(mod, uc)) {
          alts.push([cloneCluster(uc)]);
        }
        return { modern: [mod], alts };
      });
      return finalizeSlots(rawSlots, word);
    }
  }

  // General rule-guided DP alignment between uClusters[0..n-1] and vClusters[0..m-1].
  const n = uClusters.length;
  const m = vClusters.length;

  interface Step {
    cost: number;
    du: number;
    ds: number;
    modern: Cluster[];
    uthmani: Cluster[];
  }

  const INF = 1e9;
  const dp = new Array<number>((n + 1) * (m + 1)).fill(INF);
  const back: (Step | null)[] = new Array((n + 1) * (m + 1)).fill(null);
  const idx = (i: number, j: number) => i * (m + 1) + j;
  dp[0] = 0;

  const tryStep = (i: number, j: number, step: Step) => {
    const ni = i + step.du;
    const nj = j + step.ds;
    if (ni > n || nj > m) return;
    const prev = dp[idx(i, j)]!;
    if (prev >= INF) return;
    const nextCost = prev + step.cost;
    const k = idx(ni, nj);
    if (nextCost < dp[k]!) {
      dp[k] = nextCost;
      back[k] = step;
    }
  };

  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      if (dp[idx(i, j)]! >= INF) continue;

      const u = i < n ? uClusters[i]! : null;
      const u2 = i + 1 < n ? uClusters[i + 1]! : null;
      const v = j < m ? vClusters[j]! : null;
      const v2 = j + 1 < m ? vClusters[j + 1]! : null;

      // 1. Exact letter match (cost 0).
      if (u && v && u.letter === v.letter) {
        tryStep(i, j, {
          cost: 0,
          du: 1,
          ds: 1,
          modern: [cloneCluster(v)],
          uthmani: [cloneCluster(u)],
        });
      }

      // 2. Compatible substitution (e.g. ء -> ئ/أ/إ/ؤ, ى -> ي, وٰ -> ا, صۜ -> س).
      if (u && v && u.letter !== v.letter && isCompatibleLetter(u.letter, v.letter)) {
        tryStep(i, j, {
          cost: 0.2,
          du: 1,
          ds: 1,
          modern: [cloneCluster(v)],
          uthmani: [cloneCluster(u)],
        });
      }

      // 3. Dagger alef on u -> v + full 'ا' in v2 (e.g. مَٰلِكِ -> مَالِكِ).
      if (u && v && v2 && u.letter === v.letter && v2.letter === 'ا' && u.marks.includes('dagger-alef')) {
        tryStep(i, j, {
          cost: 0.1,
          du: 1,
          ds: 2,
          modern: [cloneCluster(v), cloneCluster(v2)],
          uthmani: [cloneCluster(u)],
        });
      }

      // 4. Uthmani hamza + alef (e.g. ءَا, ـَٔا, ءَٰ) -> modern آ.
      if (u && u2 && v && HAMZA_COMPAT.has(u.letter) && u2.letter === 'ا' && v.letter === 'آ') {
        tryStep(i, j, {
          cost: 0.05,
          du: 2,
          ds: 1,
          modern: [cloneCluster(v)],
          uthmani: [cloneCluster(u), cloneCluster(u2)],
        });
      }

      // 5. Uthmani hamza with dagger-alef (e.g. ءَٰ) -> modern آ.
      if (u && v && HAMZA_COMPAT.has(u.letter) && u.marks.includes('dagger-alef') && v.letter === 'آ') {
        tryStep(i, j, {
          cost: 0.05,
          du: 1,
          ds: 1,
          modern: [cloneCluster(v)],
          uthmani: [cloneCluster(u)],
        });
      }

      // 6. Silent 'ا' followed by hamza -> آ (وَبِٱلْـَٔاخِرَةِ).
      if (u && v && u.letter === 'ا' && v.letter === 'آ') {
        tryStep(i, j, {
          cost: 0.25,
          du: 1,
          ds: 1,
          modern: [cloneCluster(v)],
          uthmani: [cloneCluster(u)],
        });
      }

      // 7. Doubled letter in modern missing in Uthmani (ٱلَّيْلِ -> الليل, النَّبِيِّـۧنَ -> النبيين, دَاوُۥدُ -> داوود, نُـۨجِى -> ننجي).
      if (u && v && v2 && u.letter === v.letter && v2.letter === 'ي') {
        tryStep(i, j, {
          cost: 0.3,
          du: 1,
          ds: 2,
          modern: [cloneCluster(v), cloneCluster(v2)],
          uthmani: [cloneCluster(u)],
        });
      }
      if (u && v && v2 && u.letter === 'ل' && v.letter === 'ل' && v2.letter === 'ل') {
        tryStep(i, j, {
          cost: 0.15,
          du: 1,
          ds: 2,
          modern: [cloneCluster(v), cloneCluster(v2)],
          uthmani: [cloneCluster(u)],
        });
      }
      if (u && v && v2 && u.letter === v.letter && (v2.letter === 'و' || v2.letter === 'ن' || v2.letter === 'ا')) {
        tryStep(i, j, {
          cost: 0.35,
          du: 1,
          ds: 2,
          modern: [cloneCluster(v), cloneCluster(v2)],
          uthmani: [cloneCluster(u)],
        });
      }

      // 8. Silent Uthmani letter dropped in v (e.g. مُّلَٰقُوا۟ -> ملاقو, أَفَإِي۟ن -> أفإن, يَبْدَؤُا۟ -> يبدأ).
      if (u) {
        tryStep(i, j, {
          cost: 1.0,
          du: 1,
          ds: 0,
          modern: [],
          uthmani: [cloneCluster(u)],
        });
      }

      // 9. Extra modern letter not in u (e.g. يَٰٓـَٔادَمُ -> يَا آدَمُ, يَبْنَؤُمَّ -> يَا ابْنَ أُمَّ, إِسْرَٰٓءِيلَ -> إِسْرَائِيلَ).
      if (v) {
        tryStep(i, j, {
          cost: 1.0,
          du: 0,
          ds: 1,
          modern: [cloneCluster(v)],
          uthmani: [],
        });
      }
    }
  }

  const revSlots: WordSlot[] = [];
  let ci = n;
  let cj = m;
  while (ci > 0 || cj > 0) {
    const step = back[idx(ci, cj)];
    if (!step) {
      throw new Error(`Failed to align Uthmani/modern for ${word.u} / ${word.v ?? word.s}`);
    }
    const alts: Cluster[][] = [];
    if (!clusterListEq(step.modern, step.uthmani)) {
      alts.push(step.uthmani);
    }
    revSlots.push({ modern: step.modern, alts });
    ci -= step.du;
    cj -= step.ds;
  }
  revSlots.reverse();

  // Merge adjacent empty-modern hamza + آ slot into one clean slot.
  rawSlots = [];
  for (let i = 0; i < revSlots.length; i++) {
    const cur = revSlots[i]!;
    const next = revSlots[i + 1];
    if (
      next &&
      cur.modern.length === 0 &&
      cur.alts.length === 1 &&
      cur.alts[0]!.length === 1 &&
      HAMZA_COMPAT.has(cur.alts[0]![0]!.letter) &&
      next.modern.length === 1 &&
      next.modern[0]!.letter === 'آ' &&
      next.alts.length === 1
    ) {
      rawSlots.push({
        modern: next.modern,
        alts: [[...cur.alts[0]!, ...next.alts[0]!]],
      });
      i++;
      continue;
    }
    rawSlots.push(cur);
  }

  return finalizeSlots(rawSlots, word);
}

/**
 * Find the 0-based letter indices in `word.v ?? word.s` that start a token
 * (always index 0, plus the first letter after any space in multi-word units
 * like "يَا أَيُّهَا" or "يَا ابْنَ أُمَّ").
 */
function tokenStartLetterIndices(word: WordUnit): Set<number> {
  const text = word.v ?? word.s;
  const starts = new Set<number>();
  let atStart = true;
  let letterIdx = 0;
  for (const ch of text) {
    if (ch === ' ') {
      atStart = true;
      continue;
    }
    const cls = classifyChar(ch);
    if (cls.kind === 'letter') {
      if (atStart) {
        starts.add(letterIdx);
        atStart = false;
      }
      letterIdx++;
    }
  }
  return starts;
}

/** Add final ya dot toggle and tanween-fath-on-alef alternatives, then deduplicate. */
function finalizeSlots(slots: WordSlot[], word?: WordUnit): WordSlot[] {
  // 0. Joining/idgham shadda on the first letter of a word (or of each token in a
  //    multi-word unit like "يَا أَيُّهَا") is always optional: leave it OUT of
  //    `modern` (so solution() and key sets omit it) and keep the with-shadda form
  //    in `alts` so typing it is also accepted.
  const tokenStarts = word ? tokenStartLetterIndices(word) : new Set([0]);
  let modLetterIdx = 0;
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i]!;
    for (let k = 0; k < slot.modern.length; k++) {
      const c = slot.modern[k]!;
      if (tokenStarts.has(modLetterIdx) && c.marks.includes('shadda')) {
        slot.alts.push(slot.modern.map(cloneCluster));
        c.marks = c.marks.filter((m) => m !== 'shadda');
      }
      modLetterIdx++;
    }
  }

  // 1. Tanween fath before alef: accept fathatan on preceding letter OR on the alef.
  const paired: WordSlot[] = [];
  for (let i = 0; i < slots.length; i++) {
    const cur = slots[i]!;
    const next = slots[i + 1];
    if (
      next &&
      cur.modern.length >= 1 &&
      next.modern.length === 1 &&
      next.modern[0]!.letter === 'ا' &&
      cur.modern[cur.modern.length - 1]!.marks.includes('fathatan')
    ) {
      const modJoined = [...cur.modern.map(cloneCluster), ...next.modern.map(cloneCluster)];
      const tanweenOnAlef = modJoined.map(cloneCluster);
      const lastIdx = tanweenOnAlef.length - 2;
      tanweenOnAlef[lastIdx]!.marks = tanweenOnAlef[lastIdx]!.marks.filter((m) => m !== 'fathatan');
      tanweenOnAlef[lastIdx + 1]!.marks = sortMarks([...tanweenOnAlef[lastIdx + 1]!.marks, 'fathatan']);

      const alts: Cluster[][] = [tanweenOnAlef];
      const curOpts = cur.alts.length > 0 ? [cur.modern, ...cur.alts] : [cur.modern];
      const nextOpts = next.alts.length > 0 ? [next.modern, ...next.alts] : [next.modern];
      for (const co of curOpts) {
        for (const no of nextOpts) {
          if (co === cur.modern && no === next.modern) continue;
          const combo = [...co.map(cloneCluster), ...no.map(cloneCluster)];
          alts.push(combo);
          if (
            combo.length >= 2 &&
            combo[combo.length - 1]!.letter === 'ا' &&
            combo[combo.length - 2]!.marks.includes('fathatan')
          ) {
            const shifted = combo.map(cloneCluster);
            shifted[shifted.length - 2]!.marks = shifted[shifted.length - 2]!.marks.filter((m) => m !== 'fathatan');
            shifted[shifted.length - 1]!.marks = sortMarks([...shifted[shifted.length - 1]!.marks, 'fathatan']);
            alts.push(shifted);
          }
        }
      }
      paired.push({ modern: modJoined, alts });
      i++;
      continue;
    }
    paired.push(cur);
  }

  addFinalYaDotVariant(paired);

  // Deduplicate alt arrays per slot (no JSON.stringify allocation).
  for (const slot of paired) {
    if (slot.alts.length === 0) continue;
    const unique: Cluster[][] = [];
    for (let ai = 0; ai < slot.alts.length; ai++) {
      const alt = slot.alts[ai]!;
      if (clusterListEq(alt, slot.modern)) continue;
      let dup = false;
      for (let ui = 0; ui < unique.length; ui++) {
        if (clusterListEq(alt, unique[ui]!)) {
          dup = true;
          break;
        }
      }
      if (!dup) unique.push(alt);
    }
    slot.alts = unique;
  }

  return paired;
}

/** Accept final ya with (`ي`) and without (`ى`) dots everywhere (both modern and Uthmani forms). */
function addFinalYaDotVariant(slots: WordSlot[]): void {
  for (let i = slots.length - 1; i >= 0; i--) {
    const slot = slots[i]!;
    if (slot.modern.length === 0 && slot.alts.every((a) => a.length === 0)) continue;
    const toggleList = (list: readonly Cluster[]): Cluster[] | null => {
      if (list.length === 0) return null;
      const lastIdx = list.length - 1;
      const last = list[lastIdx]!;
      if (last.letter !== 'ي' && last.letter !== 'ى') return null;
      const toggled = last.letter === 'ي' ? 'ى' : 'ي';
      return list.map((c, idx) =>
        idx === lastIdx ? { letter: toggled, marks: [...c.marks] } : cloneCluster(c),
      );
    };
    const extra: Cluster[][] = [];
    const tm = toggleList(slot.modern);
    if (tm) extra.push(tm);
    for (const alt of slot.alts) {
      const ta = toggleList(alt);
      if (ta) extra.push(ta);
    }
    for (const e of extra) slot.alts.push(e);
    break;
  }
}

function flattenSlots(slots: readonly WordSlot[], pick: 'modern' | 'uthmani'): Cluster[] {
  const out: Cluster[] = [];
  for (const slot of slots) {
    const chosen = pick === 'uthmani' && slot.alts.length > 0 ? slot.alts[0]! : slot.modern;
    for (const c of chosen) out.push(c);
  }
  return out;
}

/**
 * Return the primary canonical key sequence for a word.
 * Always uses the modern form (`word.v` at `full` level, `word.s` at `letters` level)
 * for hints and to decide keyboard keys (so `madda` is never shown and `dagger-alef`
 * is shown only when `word.v` uses it).
 */
export function solution(word: WordUnit, level: ComposeLevel): string[] {
  return clustersToKeys(flattenSlots(wordSlots(word, level), 'modern'));
}

/**
 * Return representative accepted canonical key sequences for a word.
 * The first entry is ALWAYS `solution(word, level)` (the modern form).
 */
export function allSolutions(word: WordUnit, level: ComposeLevel): string[][] {
  const slots = wordSlots(word, level);
  const modern = clustersToKeys(flattenSlots(slots, 'modern'));
  const results: string[][] = [modern];
  const seen = new Set<string>([modern.join('\0')]);

  const uthmani = clustersToKeys(flattenSlots(slots, 'uthmani'));
  const uKey = uthmani.join('\0');
  if (!seen.has(uKey)) {
    seen.add(uKey);
    results.push(uthmani);
  }

  if (level === 'full') {
    const rawU = clustersToKeys(textToClusters(word.u, true));
    const rKey = rawU.join('\0');
    if (!seen.has(rKey)) {
      seen.add(rKey);
      results.push(rawU);
    }
  }
  return results;
}

/**
 * Check whether `typedClusters` matches ANY positional mixture of slots.
 * Returns:
 * - `'exact'`: matches letters AND (when `withMarks`) satisfies mark rules
 * - `'lettersOnly'`: matches letters with a contradicting or missing required mark
 * - `'none'`: no positional mixture matches the letters
 */
export function matchWordSlots(
  typedClusters: readonly Cluster[],
  slots: readonly WordSlot[],
  withMarks: boolean,
): 'exact' | 'lettersOnly' | 'none' {
  const n = slots.length;
  const m = typedClusters.length;

  const reach = new Uint8Array((n + 1) * (m + 1));
  const at = (i: number, j: number) => i * (m + 1) + j;
  reach[0] = 2;

  for (let i = 0; i < n; i++) {
    const slot = slots[i]!;
    const options = slot.alts.length > 0 ? [slot.modern, ...slot.alts] : [slot.modern];
    for (let j = 0; j <= m; j++) {
      const state = reach[at(i, j)]!;
      if (state === 0) continue;
      for (let oi = 0; oi < options.length; oi++) {
        const opt = options[oi]!;
        const len = opt.length;
        if (j + len > m) continue;
        let lettersOk = true;
        let marksOk = state === 2;
        for (let k = 0; k < len; k++) {
          const tc = typedClusters[j + k]!;
          const oc = opt[k]!;
          if (tc.letter !== oc.letter) {
            lettersOk = false;
            break;
          }
          if (withMarks && marksOk && !marksMatch(tc.letter, tc.marks, oc.marks)) {
            marksOk = false;
          }
        }
        if (lettersOk) {
          const nextState = marksOk ? 2 : 1;
          const pos = at(i + 1, j + len);
          if (nextState > reach[pos]!) reach[pos] = nextState;
        }
      }
    }
  }

  const finalState = reach[at(n, m)]!;
  if (finalState === 2) return 'exact';
  if (finalState === 1) return 'lettersOnly';
  return 'none';
}

/**
 * Check whether `typedClusters` is a valid prefix of ANY positional mixture of slots
 * (for Guided-style `wordProgress`).
 */
export function isPrefixOfWordSlots(
  typedClusters: readonly Cluster[],
  slots: readonly WordSlot[],
  withMarks: boolean,
): boolean {
  const n = slots.length;
  const m = typedClusters.length;
  const reach = new Uint8Array((n + 1) * (m + 1));
  const at = (i: number, j: number) => i * (m + 1) + j;
  reach[0] = 1;

  for (let i = 0; i < n; i++) {
    const slot = slots[i]!;
    const options = slot.alts.length > 0 ? [slot.modern, ...slot.alts] : [slot.modern];
    for (let j = 0; j <= m; j++) {
      if (reach[at(i, j)]! === 0) continue;
      for (let oi = 0; oi < options.length; oi++) {
        const opt = options[oi]!;
        const len = opt.length;

        if (j + len <= m) {
          let ok = true;
          for (let k = 0; k < len; k++) {
            const tc = typedClusters[j + k]!;
            const oc = opt[k]!;
            if (tc.letter !== oc.letter) {
              ok = false;
              break;
            }
            if (withMarks) {
              if (j + k === m - 1) {
                if (!marksAreValidPrefix(tc.letter, tc.marks, oc.marks)) {
                  ok = false;
                  break;
                }
              } else if (!marksMatch(tc.letter, tc.marks, oc.marks)) {
                ok = false;
                break;
              }
            }
          }
          if (ok) {
            if (j + len === m) return true;
            reach[at(i + 1, j + len)] = 1;
          }
        } else {
          const rem = m - j;
          let ok = true;
          for (let k = 0; k < rem; k++) {
            const tc = typedClusters[j + k]!;
            const oc = opt[k]!;
            if (tc.letter !== oc.letter) {
              ok = false;
              break;
            }
            if (withMarks) {
              if (k === rem - 1) {
                if (!marksAreValidPrefix(tc.letter, tc.marks, oc.marks)) {
                  ok = false;
                  break;
                }
              } else if (!marksMatch(tc.letter, tc.marks, oc.marks)) {
                ok = false;
                break;
              }
            }
          }
          if (ok) return true;
        }
      }
    }
  }

  return reach[at(n, m)]! === 1;
}

/**
 * Distinct ComposeKey ids used by the word's modern (`word.v` / `word.s`) solution.
 * Ensures `madda` is never shown and `dagger-alef` / bare `ء` appear only when
 * a modern spelling in the part actually uses them.
 */
export function wordKeyIds(word: WordUnit, level: ComposeLevel): Set<string> {
  return new Set(solution(word, level));
}

export { lettersOf, sortMarks };
