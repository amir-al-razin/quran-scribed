import type { ComposeLevel, WordUnit } from '../types.ts';
import { classifyChar, MARK_UNICODE_ORDER_INDEX, type MarkId } from './characters.ts';

/** One letter with its attached marks (unordered set, sorted canonically when emitted). */
export interface Cluster {
  letter: string; // e.g. 'ب' (without 'L:' prefix)
  marks: MarkId[]; // unique, sorted in MARK_UNICODE_ORDER
  /**
   * Target clusters only: this standing alif is the only thing that writes the long "a"
   * (the modern spelling has a full alif here), so leaving it out is a different word
   * (مَلِكِ for مَٰلِكِ) and it must be typed.
   */
  needsStandingAlif?: boolean;
  /** Target clusters only: a silent ى / و seat of a long "a". A sukun on it would read "ay" / "aw". */
  silentSeat?: boolean;
  /** Only in `WordSlot.fullAlif`: a full alif typed for a small one. */
  forSmallAlif?: boolean;
  /** Only in `WordSlot.fullAlif`: no tolerated slip here (ذألك stays wrong). */
  exact?: boolean;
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
  /**
   * The same options with a full ا typed for one or more of the standing alifs (ذالك for ذَٰلِكَ).
   * In neither text, so never shown or offered as a solution: right at `letters` level, and
   * 'close' at `full` level, where the standing alif has its own key.
   */
  fullAlif?: Cluster[][];
}

/**
 * Marks that may be left out at `full` level.
 * - `madda` (U+0653): 5,294 words in Uthmani, 0 in Tanzil Simple.
 * - `dagger-alef` (U+0670): the standing alif. Exception: where modern spelling
 *   writes a full alif, one of the two is required (`needsStandingAlif`).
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
  return { ...c, marks: [...c.marks] };
}

function clusterEq(a: Cluster, b: Cluster): boolean {
  if (a.letter !== b.letter || a.marks.length !== b.marks.length) return false;
  if (!a.needsStandingAlif !== !b.needsStandingAlif || !a.silentSeat !== !b.silentSeat) return false;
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
  const daggerAlefCarriesFatha =
    targetMarks.includes('dagger-alef') && typedMarks.includes('dagger-alef');
  // 1. Every non-optional target mark must be typed.
  //    A standing alif (dagger-alef) already carries the "a" sound, so typing it
  //    without a separate fatha satisfies the fatha when the target has dagger-alef.
  for (let i = 0; i < targetMarks.length; i++) {
    const tm = targetMarks[i]!;
    if (OPTIONAL_MARKS.has(tm)) continue;
    if (tm === 'fatha' && daggerAlefCarriesFatha) continue;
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

/** `marksMatch` plus the two rules that depend on what the target letter stands for. */
export function clusterMarksMatch(typed: Cluster, target: Cluster): boolean {
  if (target.needsStandingAlif && !typed.marks.includes('dagger-alef')) return false;
  if (target.silentSeat && typed.marks.includes('sukun')) return false;
  return marksMatch(typed.letter, typed.marks, target.marks);
}

function clusterMarksAreValidPrefix(typed: Cluster, target: Cluster): boolean {
  if (target.silentSeat && typed.marks.includes('sukun')) return false;
  return marksAreValidPrefix(typed.letter, typed.marks, target.marks);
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
const ALIF_FAMILY = new Set(['ا', 'أ', 'إ', 'آ']);
const HAMZA_FAMILY = new Set(['ء', 'أ', 'إ', 'آ', 'ؤ', 'ئ']);

/** True when two distinct letters are interchangeable alif or hamza variants (counted as 'close', not 'wrong'). */
export function isAlifOrHamzaVariant(a: string, b: string): boolean {
  if (a === b) return false;
  return (ALIF_FAMILY.has(a) && ALIF_FAMILY.has(b)) || (HAMZA_FAMILY.has(a) && HAMZA_FAMILY.has(b));
}

/**
 * True when `typed` is a tolerated slip for `target` ('close', never 'correct'):
 * another alif / hamza form, or a dotted ي where an alif maqsura ى belongs (إلي for إلى).
 */
export function isCloseLetterSlip(typed: string, target: string): boolean {
  return isAlifOrHamzaVariant(typed, target) || (typed === 'ي' && target === 'ى');
}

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
 * - Tanween fath (`fathatan`) before `ا` / `ى` is accepted on the preceding letter OR on that alif.
 * - A standing alif over a silent `ى` / `و` seat is accepted on the letter before it too.
 * - A standing alif that the modern spelling writes as a full alif must be written one way or the other.
 * - A final ya may be typed `ي` or `ى`; an alif maqsura only as `ى`.
 * - Any positional mixture of modern and Uthmani options is accepted.
 */
export function wordSlots(word: WordUnit, level: ComposeLevel): WordSlot[] {
  const cache = SLOT_CACHE[level];
  let slots = cache.get(word);
  if (!slots) {
    slots = buildWordSlots(word, level);
    cache.set(word, slots);
  }
  return slots;
}

/** Words never change, and guided style checks every finished word on every key press. */
const SLOT_CACHE: Readonly<Record<ComposeLevel, WeakMap<WordUnit, WordSlot[]>>> = {
  letters: new WeakMap(),
  full: new WeakMap(),
};

function buildWordSlots(word: WordUnit, level: ComposeLevel): WordSlot[] {
  // Always align using marks so Uthmani dagger-alef / waw / ya / hamza rules apply identically
  // at both 'letters' and 'full' levels.
  const vClusters = textToClusters(word.v ?? word.s, true);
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
      return finalizeSlots(rawSlots, word, level);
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

  return finalizeSlots(rawSlots, word, level);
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

const VOWEL_OR_SHADDA: ReadonlySet<MarkId> = new Set([
  'fatha', 'damma', 'kasra', 'fathatan', 'dammatan', 'kasratan', 'shadda',
]);

/** Set `needsStandingAlif` / `silentSeat` on the target clusters of every option. */
function flagLongA(slots: WordSlot[]): void {
  for (const slot of slots) {
    const modernStanding = slot.modern.some((c) => c.marks.includes('dagger-alef'));
    const modernFullAlif = slot.modern.some((c) => c.letter === 'ا' || c.letter === 'آ');
    for (const alt of slot.alts) {
      for (const c of alt) {
        if (!c.marks.includes('dagger-alef')) continue;
        if (!modernStanding && (modernFullAlif || slot.modern.length === 0)) c.needsStandingAlif = true;
        if (c.letter === 'ى' || c.letter === 'و') {
          if (!c.marks.some((m) => VOWEL_OR_SHADDA.has(m))) c.silentSeat = true;
        }
      }
    }
    for (const c of slot.modern) {
      // The modern text writes ى only for alif maqsura.
      if (c.letter === 'ى' && !c.marks.some((m) => VOWEL_OR_SHADDA.has(m) || m === 'sukun')) c.silentSeat = true;
    }
  }
  for (const slot of slots) {
    if (!slot.modern.some((c) => c.silentSeat)) continue;
    for (const alt of slot.alts) {
      for (const c of alt) if (c.letter === 'ى' && !c.marks.some((m) => VOWEL_OR_SHADDA.has(m))) c.silentSeat = true;
    }
  }
}

const HAMZA_ON_ALIF_OR_ALONE = new Set(['أ', 'ء', 'ئ']);

/**
 * Join neighbouring slots whose choices depend on each other, so a mix can never
 * produce a spelling that is in neither text:
 * - hamza seat with its silent letter: يَبْدَؤُا۟ or يَبْدَأُ, never يبدأا; مَلَإِي۟هِ or مَلَئِهِ, never ملئيه.
 * - خَطِيٓـَٰٔتِكُمْ / خَطِيئَاتِكُمْ: the alif belongs to the hamza's standing alif.
 * - ءَا۬عْجَمِىٌّ / أَأَعْجَمِيٌّ: both alifs, or the word loses its question.
 * - يُحْىِ / يُحْيِي: with one ya, that ya needs the kasra.
 * - وَأَلَّوِ / وَأَن لَّوِ: without the noon the lam's shadda is needed.
 */
function joinDependentSlots(slots: WordSlot[]): WordSlot[] {
  const out: WordSlot[] = [];
  for (let i = 0; i < slots.length; i++) {
    const cur = slots[i]!;
    const next = slots[i + 1];
    const third = slots[i + 2];
    const cm = cur.modern;
    const ca = cur.alts[0];
    const na = next?.alts[0];
    if (next && ca && na) {
      if (
        cm.length === 1 && ca.length === 1 && next.modern.length === 0 && na.length === 1 &&
        cm[0]!.letter !== ca[0]!.letter && HAMZA_COMPAT.has(cm[0]!.letter) && HAMZA_COMPAT.has(ca[0]!.letter)
      ) {
        out.push({ modern: cm, alts: [[...ca, ...na]] });
        i++;
        continue;
      }
      if (
        cm.length === 1 && ca.length === 1 && ca[0]!.marks.includes('dagger-alef') &&
        !cm[0]!.marks.includes('dagger-alef') &&
        next.modern.length === 1 && next.modern[0]!.letter === 'ا' && na.length === 0
      ) {
        out.push({ modern: [...cm, ...next.modern], alts: [ca] });
        i++;
        continue;
      }
      if (
        cm.length === ca.length + 1 && cm[cm.length - 1]!.letter === 'ي' &&
        next.modern.length === 1 && next.modern[0]!.letter === 'ي' &&
        na.length === 1 && na[0]!.letter === 'ى' && na[0]!.marks.length > next.modern[0]!.marks.length
      ) {
        out.push({ modern: [...cm, ...next.modern], alts: [[...ca, ...na]] });
        i++;
        continue;
      }
      if (
        third && third.modern.length === 0 && third.alts[0]?.length === 1 &&
        cm.length === 1 && cm[0]!.letter === 'أ' && ca.length === 0 &&
        next.modern.length === 1 && HAMZA_ON_ALIF_OR_ALONE.has(next.modern[0]!.letter)
      ) {
        out.push({
          modern: [...cm, ...next.modern],
          alts: [[...na, ...third.alts[0]!], [...na.map(cloneCluster), ...next.modern.map(cloneCluster)]],
        });
        i += 2;
        continue;
      }
    }
    if (
      next && ca && cm.length === 2 && cm[1]!.letter === 'ن' && ca.length === 1 &&
      next.alts.length === 0 && next.modern[0]?.marks.includes('shadda')
    ) {
      out.push({ modern: [...cm, ...next.modern], alts: [[...ca, ...next.modern.map(cloneCluster)]] });
      i++;
      continue;
    }
    out.push(cur);
  }
  return out;
}

const isStandingSeat = (c: Cluster | undefined): boolean =>
  !!c && !!c.silentSeat && c.marks.includes('dagger-alef');

/** عَلَىٰ → عَلَٰى : move the standing alif from the silent seat to the letter carrying its fatha. */
function standingAlifOnLetterBefore(opt: readonly Cluster[]): Cluster[] | null {
  for (let k = 1; k < opt.length; k++) {
    const seat = opt[k]!;
    const before = opt[k - 1]!;
    if (!isStandingSeat(seat) || !before.marks.includes('fatha') || before.marks.includes('dagger-alef')) continue;
    const moved = opt.map(cloneCluster);
    const { needsStandingAlif, ...plainSeat } = moved[k]!;
    moved[k] = { ...plainSeat, marks: seat.marks.filter((m) => m !== 'dagger-alef') };
    moved[k - 1]!.marks = sortMarks([
      ...before.marks,
      ...seat.marks.filter((m) => m === 'dagger-alef' || m === 'madda'),
    ]);
    if (needsStandingAlif) moved[k - 1]!.needsStandingAlif = true;
    return moved;
  }
  return null;
}

/** هُدًى → هُدىً , كِتَابًا → كِتَاباً : tanween written on the alif instead of the letter before it. */
function tanweenOnAlif(opt: readonly Cluster[]): Cluster[] | null {
  const a = opt[opt.length - 1];
  const before = opt[opt.length - 2];
  if (!a || !before || (a.letter !== 'ا' && a.letter !== 'ى') || !before.marks.includes('fathatan')) return null;
  const moved = opt.map(cloneCluster);
  moved[moved.length - 2]!.marks = before.marks.filter((m) => m !== 'fathatan');
  moved[moved.length - 1]!.marks = sortMarks([...a.marks, 'fathatan']);
  return moved;
}

/** Add final ya dot toggle and tanween-fath-on-alef alternatives, strip marks for 'letters', then deduplicate. */
function finalizeSlots(slots: WordSlot[], word?: WordUnit, level: ComposeLevel = 'full'): WordSlot[] {
  // 0. Joining/idgham shadda on the first letter of a word (or of each token in a
  //    multi-word unit like "يَا أَيُّهَا") is always optional: leave it OUT of
  //    `modern` (so solution() and key sets omit it) and keep the with-shadda form
  //    in `alts` so typing it is also accepted.
  slots = joinDependentSlots(slots);
  const tokenStarts = word ? tokenStartLetterIndices(word) : new Set([0]);
  let modLetterIdx = 0;
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i]!;
    for (let k = 0; k < slot.modern.length; k++) {
      const c = slot.modern[k]!;
      if (tokenStarts.has(modLetterIdx) && c.marks.includes('shadda')) {
        slot.alts.push(slot.modern.map(cloneCluster));
        c.marks = c.marks.filter((m) => m !== 'shadda');
        if (k === 0) {
          for (const alt of [...slot.alts]) {
            if (!alt[0]?.marks.includes('shadda')) continue;
            const plain = alt.map(cloneCluster);
            plain[0]!.marks = plain[0]!.marks.filter((m) => m !== 'shadda');
            slot.alts.push(plain);
          }
        }
      }
      modLetterIdx++;
    }
  }

  flagLongA(slots);

  // 1. Tanween fath before an alif, and a standing alif over a silent seat: both may
  //    also sit on the neighbouring letter, so those two slots are combined.
  const paired: WordSlot[] = [];
  for (let i = 0; i < slots.length; i++) {
    const cur = slots[i]!;
    const next = slots[i + 1];
    if (level === 'full' && next) {
      const lastOfCur = cur.modern[cur.modern.length - 1];
      const nextAlif = next.modern.length === 1 && (next.modern[0]!.letter === 'ا' || next.modern[0]!.letter === 'ى');
      const tanween = nextAlif && !!lastOfCur && lastOfCur.marks.includes('fathatan');
      const seat = isStandingSeat(next.modern[0]) || next.alts.some((a) => isStandingSeat(a[0]));
      if (tanween || seat) {
        const curOpts = [cur.modern, ...cur.alts];
        const nextOpts = [next.modern, ...next.alts];
        const modern = [...cur.modern.map(cloneCluster), ...next.modern.map(cloneCluster)];
        const alts: Cluster[][] = [];
        // The full mushaf form stays first (`alts[0]`), then the other mixes.
        const mushaf = [...(cur.alts[0] ?? cur.modern), ...(next.alts[0] ?? next.modern)].map(cloneCluster);
        if (cur.alts.length > 0 || next.alts.length > 0) alts.push(mushaf);
        for (const co of curOpts) {
          for (const no of nextOpts) {
            const combo = [...co, ...no].map(cloneCluster);
            alts.push(combo);
            const t = tanweenOnAlif(combo);
            if (t) alts.push(t);
            const d = standingAlifOnLetterBefore(combo);
            if (d) alts.push(d);
          }
        }
        paired.push({ modern, alts });
        i++;
        continue;
      }
    }
    if (level === 'full') {
      for (const opt of [cur.modern, ...cur.alts]) {
        const t = tanweenOnAlif(opt);
        if (t) cur.alts.push(t);
      }
    }
    paired.push(cur);
  }

  addFullAlifOptions(paired);

  if (level === 'letters') {
    for (const slot of paired) {
      const bare = (c: Cluster) => {
        c.marks = [];
        delete c.needsStandingAlif;
      };
      slot.modern.forEach(bare);
      for (const alt of slot.alts) alt.forEach(bare);
      slot.fullAlif?.forEach((opt) => opt.forEach(bare));
    }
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

  // Where the modern spelling writes the alif in full, that is an ordinary option already.
  if (level === 'letters') {
    for (const slot of paired) {
      if (!slot.fullAlif) continue;
      const seen = new Set([slot.modern, ...slot.alts].map(lettersOf));
      const added = slot.fullAlif.filter((opt) => !seen.has(lettersOf(opt)) && !!seen.add(lettersOf(opt)));
      if (added.length > 0) slot.fullAlif = added;
      else delete slot.fullAlif;
    }
  }

  return paired;
}

/**
 * Every way to type a full ا for the standing alifs of one option, each alif by itself, right after
 * the letter that carries it. Not for one over a silent ى / و: that letter already stands for the
 * long "a", so an alif beside it is a spelling mistake (علاى), also when the standing alif is
 * written on the letter before the seat (عَلٰى).
 */
function withFullAlifs(opt: readonly Cluster[]): Cluster[][] {
  let out: Cluster[][] = [[]];
  let any = false;
  opt.forEach((c, i) => {
    const ways: Cluster[][] = [[c]];
    if (c.marks.includes('dagger-alef') && !c.silentSeat && !opt[i + 1]?.silentSeat) {
      any = true;
      const { needsStandingAlif: _, ...rest } = c;
      const carrier: Cluster = { ...rest, marks: c.marks.filter((m) => m !== 'dagger-alef' && m !== 'madda') };
      // آ already has its alif, so a hamza before the alif is typed as it is.
      if (HAMZA_FAMILY.has(c.letter)) carrier.exact = true;
      ways.push([carrier, { letter: 'ا', marks: c.marks.filter((m) => m === 'madda'), exact: true, forSmallAlif: true }]);
    }
    out = out.flatMap((head) => ways.map((w) => [...head, ...w]));
  });
  return any ? out.slice(1).map((o) => o.map(cloneCluster)) : [];
}

function addFullAlifOptions(slots: WordSlot[]): void {
  for (const slot of slots) {
    const added = [slot.modern, ...slot.alts].flatMap(withFullAlifs);
    if (added.length > 0) slot.fullAlif = added;
  }
}

/**
 * A final ya may be typed with dots (`ي`, modern) or without (`ى`, as the mushaf writes it).
 * An alif maqsura is never dotted in either text, so `ي` is not accepted for it:
 * علي and إلي are other words than على and إلى.
 */
function addFinalYaDotVariant(slots: WordSlot[]): void {
  for (let i = slots.length - 1; i >= 0; i--) {
    const slot = slots[i]!;
    if (slot.modern.length === 0 && slot.alts.every((a) => a.length === 0)) continue;
    const modernIsMaqsura = slot.modern[slot.modern.length - 1]?.letter === 'ى';
    const extra: Cluster[][] = [];
    for (const list of [slot.modern, ...slot.alts]) {
      const last = list[list.length - 1];
      if (!last) continue;
      const toggled =
        last.letter === 'ي' ? 'ى' : last.letter === 'ى' && !last.silentSeat && !modernIsMaqsura ? 'ي' : null;
      if (!toggled) continue;
      const copy = list.map(cloneCluster);
      copy[copy.length - 1]!.letter = toggled;
      extra.push(copy);
    }
    slot.alts.push(...extra);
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

/** How many options a slot has: with `fullAlif`, those that write a standing alif in full too. */
function optionCount(slot: WordSlot, fullAlif: boolean): number {
  return 1 + slot.alts.length + (fullAlif && slot.fullAlif ? slot.fullAlif.length : 0);
}

/** One option by number: the modern one, then the others. No list is built, as this runs very often. */
function optionAt(slot: WordSlot, i: number): Cluster[] {
  if (i === 0) return slot.modern;
  return i <= slot.alts.length ? slot.alts[i - 1]! : slot.fullAlif![i - 1 - slot.alts.length]!;
}

/** Quick no for most pairs of words: no spelling of the first slot begins with the first typed letter. */
function cannotBegin(typed: readonly Cluster[], slots: readonly WordSlot[], fullAlif: boolean, slips: boolean): boolean {
  const slot = slots[0];
  const first = typed[0];
  if (!slot || !first) return false;
  const options = optionCount(slot, fullAlif);
  for (let i = 0; i < options; i++) {
    const c = optionAt(slot, i)[0];
    if (!c || c.letter === first.letter || (slips && isCloseLetterSlip(first.letter, c.letter))) return false;
  }
  return true;
}

/**
 * Check whether `typedClusters` matches ANY positional mixture of slots.
 * `fullAlif` also accepts a full ا for a standing alif (right with letters only).
 * Returns:
 * - `'exact'`: matches letters AND (when `withMarks`) satisfies mark rules
 * - `'lettersOnly'`: matches letters with a contradicting or missing required mark
 * - `'none'`: no positional mixture matches the letters
 */
export function matchWordSlots(
  typedClusters: readonly Cluster[],
  slots: readonly WordSlot[],
  withMarks: boolean,
  fullAlif = !withMarks,
): 'exact' | 'lettersOnly' | 'none' {
  if (cannotBegin(typedClusters, slots, fullAlif, false)) return 'none';
  const n = slots.length;
  const m = typedClusters.length;

  const reach = new Uint8Array((n + 1) * (m + 1));
  const at = (i: number, j: number) => i * (m + 1) + j;
  reach[0] = 2;

  for (let i = 0; i < n; i++) {
    const slot = slots[i]!;
    const options = optionCount(slot, fullAlif);
    let alive = false;
    for (let j = 0; j <= m; j++) {
      const state = reach[at(i, j)]!;
      if (state === 0) continue;
      for (let oi = 0; oi < options; oi++) {
        const opt = optionAt(slot, oi);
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
          if (withMarks && marksOk && !clusterMarksMatch(tc, oc)) {
            marksOk = false;
          }
        }
        if (lettersOk) {
          const nextState = marksOk ? 2 : 1;
          const pos = at(i + 1, j + len);
          if (nextState > reach[pos]!) reach[pos] = nextState;
          alive = true;
        }
      }
    }
    if (!alive) return 'none';
  }

  const finalState = reach[at(n, m)]!;
  if (finalState === 2) return 'exact';
  if (finalState === 1) return 'lettersOnly';
  return 'none';
}

/**
 * Check whether `typedClusters` matches any positional mixture of slots when
 * alif variants (ا/أ/إ/آ), hamza forms (ء/أ/إ/آ/ؤ/ئ) and a dotted alif maqsura are close slips.
 * Used after `matchWordSlots` returns 'none' so a wrong hamza form stays 'close'.
 */
export function matchesUpToAlifOrHamza(
  typedClusters: readonly Cluster[],
  slots: readonly WordSlot[],
  fullAlif = false,
): boolean {
  if (cannotBegin(typedClusters, slots, fullAlif, true)) return false;
  const n = slots.length;
  const m = typedClusters.length;
  const reach = new Uint8Array((n + 1) * (m + 1));
  const at = (i: number, j: number) => i * (m + 1) + j;
  reach[0] = 1;

  for (let i = 0; i < n; i++) {
    const slot = slots[i]!;
    const options = optionCount(slot, fullAlif);
    let alive = false;
    for (let j = 0; j <= m; j++) {
      if (reach[at(i, j)]! === 0) continue;
      for (let oi = 0; oi < options; oi++) {
        const opt = optionAt(slot, oi);
        const len = opt.length;
        if (j + len > m) continue;
        let ok = true;
        for (let k = 0; k < len; k++) {
          const tl = typedClusters[j + k]!.letter;
          const ol = opt[k]!.letter;
          if (tl !== ol && (opt[k]!.exact || !isCloseLetterSlip(tl, ol))) {
            ok = false;
            break;
          }
        }
        if (ok) {
          reach[at(i + 1, j + len)] = 1;
          alive = true;
        }
      }
    }
    if (!alive) return false;
  }

  return reach[at(n, m)]! === 1;
}

/**
 * Check whether `typedClusters` is a valid prefix of ANY positional mixture of slots
 * (for Guided-style `wordProgress`). With `finished`, nothing more is coming, and a word
 * that stops at a full alif for a small one is a mistake, not a beginning (إلا for إله).
 */
export function isPrefixOfWordSlots(
  typedClusters: readonly Cluster[],
  slots: readonly WordSlot[],
  withMarks: boolean,
  finished = false,
): boolean {
  const fullAlif = !withMarks;
  const n = slots.length;
  const m = typedClusters.length;
  const reach = new Uint8Array((n + 1) * (m + 1));
  const at = (i: number, j: number) => i * (m + 1) + j;
  reach[0] = 1;

  for (let i = 0; i < n; i++) {
    const slot = slots[i]!;
    const options = optionCount(slot, fullAlif);
    for (let j = 0; j <= m; j++) {
      if (reach[at(i, j)]! === 0) continue;
      for (let oi = 0; oi < options; oi++) {
        const opt = optionAt(slot, oi);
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
                if (!clusterMarksAreValidPrefix(tc, oc)) {
                  ok = false;
                  break;
                }
              } else if (!clusterMarksMatch(tc, oc)) {
                ok = false;
                break;
              }
            }
          }
          if (ok) {
            if (j + len < m) reach[at(i + 1, j + len)] = 1;
            else if (!(finished && opt[len - 1]?.forSmallAlif)) return true;
          }
        } else {
          const rem = m - j;
          let ok = !(finished && opt[rem - 1]?.forSmallAlif);
          for (let k = 0; ok && k < rem; k++) {
            const tc = typedClusters[j + k]!;
            const oc = opt[k]!;
            if (tc.letter !== oc.letter) {
              ok = false;
              break;
            }
            if (withMarks) {
              if (k === rem - 1) {
                if (!clusterMarksAreValidPrefix(tc, oc)) {
                  ok = false;
                  break;
                }
              } else if (!clusterMarksMatch(tc, oc)) {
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

  return false;
}

/**
 * Distinct ComposeKey ids for a word: everything needed to type the modern spelling
 * (`word.v`/`word.s`), the mushaf spelling (`word.u`), or a mix of the two.
 * Signs that are never needed are not offered: madda, a sukun only the mushaf writes,
 * and the joining shadda on a first letter.
 */
export function wordKeyIds(word: WordUnit, level: ComposeLevel): Set<string> {
  const keys = new Set(solution(word, level));
  textToClusters(word.u, level === 'full').forEach((c, i) => {
    keys.add(`L:${c.letter}`);
    for (const m of c.marks) {
      if (m === 'madda' || m === 'sukun' || (m === 'shadda' && i === 0)) continue;
      keys.add(`M:${m}`);
    }
  });
  return keys;
}

export { lettersOf, sortMarks };
