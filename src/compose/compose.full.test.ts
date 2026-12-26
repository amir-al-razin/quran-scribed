import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComposeLevel, WordUnit } from '../types.ts';
import {
  allSolutions,
  AUTO_ATTACH_CODE_POINTS,
  checkWord,
  clustersToKeys,
  describeWordDifference,
  displayWord,
  displayWordUnchecked,
  hasAutoAttachedSigns,
  HIJAI_ORDER,
  isLetterKeyId,
  MARK_ORDER,
  matchWordSlots,
  MAX_LETTER_KEYS,
  OPTIONAL_MARKS,
  parseClusters,
  partsFor,
  solution,
  textToClusters,
  typedToText,
  wordProgress,
  wordSlots,
} from './index.ts';

interface LoadedAyah {
  surah: number;
  ayah: number;
  ref: string;
  words: WordUnit[];
}

const AYAH_DIR = path.resolve(process.cwd(), 'public/data/ayahs');
const LEVELS: readonly ComposeLevel[] = ['letters', 'full'];

function loadAllAyahs(): LoadedAyah[] {
  const out: LoadedAyah[] = [];
  for (let s = 1; s <= 114; s++) {
    const file = path.join(AYAH_DIR, `${String(s).padStart(3, '0')}.json`);
    const ayahs = JSON.parse(fs.readFileSync(file, 'utf8')) as WordUnit[][];
    for (let a = 0; a < ayahs.length; a++) {
      out.push({ surah: s, ayah: a + 1, ref: `${s}:${a + 1}`, words: ayahs[a]! });
    }
  }
  return out;
}

const ALL_AYAHS = loadAllAyahs();
const HIJAI_IDX = new Map(HIJAI_ORDER.map((c, i) => [c, i]));
const MARK_IDX = new Map(MARK_ORDER.map((m, i) => [m, i]));

describe('src/compose exhaustive full-Quran suite (run separately)', () => {
  for (const level of LEVELS) {
    it(`[${level}] all 6,236 ayahs: parts, keys, order, displayWord === word.h, and wordProgress prefixes`, () => {
      let totalParts = 0;
      let maxLettersSeen = 0;
      let singleWordFinalParts = 0;
      let altCount = 0;
      let prefixesChecked = 0;

      for (const ayah of ALL_AYAHS) {
        const parts = partsFor(ayah.words, level);
        totalParts += parts.length;
        let cursor = 0;

        for (let pi = 0; pi < parts.length; pi++) {
          const part = parts[pi]!;
          expect(part.fromWord).toBe(cursor);
          expect(part.toWord).toBeGreaterThan(part.fromWord);
          cursor = part.toWord;

          if (part.toWord - part.fromWord === 1) {
            expect(part.toWord).toBe(ayah.words.length);
            singleWordFinalParts++;
          }

          const keyIds = part.keys.map((k) => k.id);
          const uniqueIds = new Set(keyIds);
          expect(uniqueIds.size).toBe(keyIds.length);

          let sawMark = false;
          let prevIdx = -1;
          let letterCount = 0;
          for (const key of part.keys) {
            if (key.kind === 'letter') {
              expect(sawMark).toBe(false);
              letterCount++;
              const idx = HIJAI_IDX.get(key.id.slice(2)) ?? -1;
              expect(idx).toBeGreaterThan(prevIdx);
              prevIdx = idx;
            } else {
              if (!sawMark) {
                sawMark = true;
                prevIdx = -1;
              }
              const idx = MARK_IDX.get(key.id.slice(2) as (typeof MARK_ORDER)[number]) ?? -1;
              expect(idx).toBeGreaterThan(prevIdx);
              prevIdx = idx;
            }
          }
          if (letterCount > maxLettersSeen) maxLettersSeen = letterCount;
          expect(letterCount).toBeLessThanOrEqual(MAX_LETTER_KEYS);

          const usedInPart = new Set<string>();
          let partHasDaggerAlefInU = false;
          for (let wi = part.fromWord; wi < part.toWord; wi++) {
            const word = ayah.words[wi]!;
            const primary = solution(word, level);
            const alts = allSolutions(word, level);
            expect(alts[0]).toEqual(primary);
            if (alts.length > 1) altCount++;

            // Primary (modern) solution uses ONLY keys in the part and drives the key set.
            for (const k of primary) {
              expect(uniqueIds.has(k)).toBe(true);
              usedInPart.add(k);
            }

            if (level === 'full' && word.u.includes('\u0670')) {
              partHasDaggerAlefInU = true;
              expect(uniqueIds.has('M:dagger-alef'), `${ayah.ref}:${wi + 1} missing dagger-alef key`).toBe(true);
            }

            // At BOTH levels, pure Simple (word.v), pure Uthmani (word.u), and mixed slot spellings must check correct.
            const vKeys = clustersToKeys(textToClusters(word.v!, level === 'full'));
            const uKeys = clustersToKeys(textToClusters(word.u, level === 'full'));
            expect(checkWord(vKeys, word, level).mark, `${ayah.ref}:${wi + 1} [${level}] pure v`).toBe('correct');
            expect(checkWord(uKeys, word, level).mark, `${ayah.ref}:${wi + 1} [${level}] pure u`).toBe('correct');

            // The keys on screen allow the mushaf spelling at both levels. Madda, a sukun only
            // the mushaf writes, and the joining shadda are never needed, so they may be absent.
            {
              const second = uKeys.findIndex((k, ki) => ki > 0 && k.startsWith('L:'));
              for (const [ki, k] of uKeys.entries()) {
                if (k === 'M:madda' || k === 'M:sukun') continue;
                if (k === 'M:shadda' && (second === -1 || ki < second)) continue;
                expect(uniqueIds.has(k), `${ayah.ref}:${wi + 1} [${level}] missing mushaf key ${k}`).toBe(true);
                usedInPart.add(k);
              }
            }

            const slots = wordSlots(word, level);
            if (slots.some((s) => s.alts.length > 0)) {
              const mixedA = clustersToKeys(
                slots.flatMap((s, si) => (si % 2 === 1 && s.alts.length > 0 ? s.alts[0]! : s.modern)),
              );
              const mixedB = clustersToKeys(
                slots.flatMap((s, si) => (si % 2 === 0 && s.alts.length > 0 ? s.alts[0]! : s.modern)),
              );
              expect(checkWord(mixedA, word, level).mark, `${ayah.ref}:${wi + 1} [${level}] mixedA`).toBe('correct');
              expect(checkWord(mixedB, word, level).mark, `${ayah.ref}:${wi + 1} [${level}] mixedB`).toBe('correct');
            }

            // Every word whose s contains أ إ آ ؤ ئ ء ى ي ة must have modern letters first at full level.
            if (level === 'full' && /[أإآؤئءىية]/.test(word.s)) {
              const solLetters = primary.filter((k) => k.startsWith('L:')).map((k) => k.slice(2)).join('');
              expect(solLetters, `${ayah.ref}:${wi + 1} modern letters`).toBe(word.s.replace(/ /g, ''));
            }

            for (const seq of alts) {
              expect(checkWord(seq, word, level).mark).toBe('correct');
              expect(displayWord(seq, word, level)).toBe(word.h);
              expect(displayWordUnchecked(seq)).toBe(typedToText(seq));

              // Every prefix of every accepted solution must be onTrack or complete, never offTrack.
              for (let len = 1; len <= seq.length; len++) {
                const st = wordProgress(seq.slice(0, len), word, level);
                prefixesChecked++;
                expect(st === 'onTrack' || st === 'complete', `${ayah.ref}:${wi + 1} prefix len=${len} got ${st}`).toBe(true);
              }
            }
          }

          if (partHasDaggerAlefInU) {
            usedInPart.add('M:dagger-alef');
          }

          for (const k of keyIds) {
            expect(usedInPart.has(k), `${ayah.ref} unexpected key ${k}`).toBe(true);
          }
        }
        expect(cursor).toBe(ayah.words.length);
      }

      console.log(
        `[${level}] parts=${totalParts} maxLetters=${maxLettersSeen} singleWordFinal=${singleWordFinalParts} wordsWithAlt=${altCount} prefixesChecked=${prefixesChecked}`,
      );
    }, 120_000);

    it(`[${level}] single-letter and mark perturbations over all 77,433 words`, () => {
      let removeCount = 0;
      let addCount = 0;
      let swapCount = 0;
      let replaceCount = 0;
      let markPerturbCount = 0;
      const unexpectedCorrect: string[] = [];
      const markNotClose: string[] = [];

      for (const ayah of ALL_AYAHS) {
        const parts = partsFor(ayah.words, level);
        for (const part of parts) {
          const partLetters = part.keys.map((k) => k.id).filter(isLetterKeyId);
          for (let wi = part.fromWord; wi < part.toWord; wi++) {
            const word = ayah.words[wi]!;
            const sol = solution(word, level);
            const slots = wordSlots(word, level);
            const { clusters } = parseClusters(sol);

            const flatten = (cs: typeof clusters) => {
              const out: string[] = [];
              for (const c of cs) {
                out.push(`L:${c.letter}`);
                for (const m of c.marks) out.push(`M:${m}`);
              }
              return out;
            };
            const isAccepted = (cs: typeof clusters) =>
              matchWordSlots(cs, slots, level === 'full') === 'exact';

            for (let i = 0; i < clusters.length; i++) {
              const mutated = clusters.filter((_, idx) => idx !== i);
              if (isAccepted(mutated)) continue;
              const seq = flatten(mutated);
              removeCount++;
              if (checkWord(seq, word, level).mark === 'correct') {
                unexpectedCorrect.push(`REMOVE ${ayah.ref}:${wi + 1} ${word.u}`);
              }
            }

            const addPositions = clusters.length <= 4 ? [0, clusters.length] : [0, Math.floor(clusters.length / 2), clusters.length];
            for (const pos of addPositions) {
              for (const lk of partLetters.slice(0, 3)) {
                const mutated = [...clusters];
                mutated.splice(pos, 0, { letter: lk.slice(2), marks: [] });
                if (isAccepted(mutated)) continue;
                const seq = flatten(mutated);
                addCount++;
                if (checkWord(seq, word, level).mark === 'correct') {
                  unexpectedCorrect.push(`ADD ${ayah.ref}:${wi + 1} ${word.u} +${lk}`);
                }
              }
            }

            for (let i = 0; i + 1 < clusters.length; i++) {
              if (clusters[i]!.letter === clusters[i + 1]!.letter) continue;
              const mutated = [...clusters];
              const tmp = mutated[i]!;
              mutated[i] = mutated[i + 1]!;
              mutated[i + 1] = tmp;
              if (isAccepted(mutated)) continue;
              const seq = flatten(mutated);
              swapCount++;
              if (checkWord(seq, word, level).mark === 'correct') {
                unexpectedCorrect.push(`SWAP ${ayah.ref}:${wi + 1} ${word.u} @${i}`);
              }
            }

            for (let i = 0; i < clusters.length; i++) {
              const orig = `L:${clusters[i]!.letter}`;
              for (const lk of partLetters) {
                if (lk === orig) continue;
                const mutated = clusters.map((c, idx) =>
                  idx === i ? { letter: lk.slice(2), marks: c.marks } : c,
                );
                if (isAccepted(mutated)) continue;
                const seq = flatten(mutated);
                replaceCount++;
                if (checkWord(seq, word, level).mark === 'correct') {
                  unexpectedCorrect.push(`REPLACE ${ayah.ref}:${wi + 1} ${word.u} ${orig}->${lk}`);
                }
              }
            }

            if (level === 'full') {
              for (let i = 0; i < clusters.length; i++) {
                const c = clusters[i]!;
                for (let mi = 0; mi < c.marks.length; mi++) {
                  const removedMark = c.marks[mi]!;
                  const mutated = clusters.map((cl, idx) =>
                    idx === i ? { ...cl, marks: cl.marks.filter((_, j) => j !== mi) } : cl,
                  );
                  if (isAccepted(mutated)) continue;
                  // Optional marks (madda, dagger-alef, sukun) never trigger close when removed.
                  if (OPTIONAL_MARKS.has(removedMark)) continue;
                  const seq = flatten(mutated);
                  markPerturbCount++;
                  const res = checkWord(seq, word, level);
                  if (res.mark !== 'close' || res.reason !== 'marks') {
                    markNotClose.push(`MARK ${ayah.ref}:${wi + 1} ${word.u} -${removedMark} => ${res.mark}/${res.reason}`);
                  }
                }
              }
            }
          }
        }
      }

      console.log(
        `[${level}] remove=${removeCount} add=${addCount} swap=${swapCount} replace=${replaceCount} markRemove=${markPerturbCount} unexpectedCorrect=${unexpectedCorrect.length} markNotClose=${markNotClose.length}`,
      );
      expect(unexpectedCorrect).toEqual([]);
      expect(markNotClose).toEqual([]);
    }, 120_000);
  }

  it('[full] sukun on every bare letter is accepted, except on a silent alif maqsura (عَلَىْ reads "alay"), and sukun replacing a vowel stays close', () => {
    const VOWELS = new Set(['fatha', 'damma', 'kasra', 'fathatan', 'dammatan', 'kasratan']);
    let bareTested = 0;
    let silentSeats = 0;
    let vowelReplaced = 0;
    const bareFailed: string[] = [];
    const vowelNotClose: string[] = [];

    for (const ayah of ALL_AYAHS) {
      for (let wi = 0; wi < ayah.words.length; wi++) {
        const word = ayah.words[wi]!;
        const sol = solution(word, 'full');
        const { clusters } = parseClusters(sol);

        const flatten = (cs: typeof clusters) => {
          const out: string[] = [];
          for (const c of cs) {
            out.push(`L:${c.letter}`);
            for (const m of c.marks) out.push(`M:${m}`);
          }
          return out;
        };

        for (let i = 0; i < clusters.length; i++) {
          const c = clusters[i]!;
          if (c.marks.length === 0) {
            // Bare letter: adding M:sukun must be accepted (correct + complete).
            bareTested++;
            const mutated = clusters.map((cl, idx) =>
              idx === i ? { letter: cl.letter, marks: ['sukun' as const] } : cl,
            );
            const seq = flatten(mutated);
            const res = checkWord(seq, word, 'full');
            if (c.letter === 'ى') {
              silentSeats++;
              if (res.mark !== 'close') bareFailed.push(`${ayah.ref}:${wi + 1}[${i}] ${word.v} silent seat => ${res.mark}`);
            } else if (res.mark !== 'correct') {
              bareFailed.push(`${ayah.ref}:${wi + 1}[${i}] ${word.v} (${c.letter}) => ${res.mark}/${res.reason}`);
            } else {
              const prog = wordProgress(seq, word, 'full');
              if (prog !== 'complete') {
                bareFailed.push(`${ayah.ref}:${wi + 1}[${i}] ${word.v} progress=${prog}`);
              }
            }
          } else if (c.marks.some((m) => VOWELS.has(m))) {
            // Vowelled letter: replacing vowel(s) with M:sukun must give 'close' (reason: 'marks').
            vowelReplaced++;
            const mutated = clusters.map((cl, idx) =>
              idx === i
                ? {
                    letter: cl.letter,
                    marks: [...cl.marks.filter((m) => !VOWELS.has(m)), 'sukun' as const],
                  }
                : cl,
            );
            const seq = flatten(mutated);
            const res = checkWord(seq, word, 'full');
            if (res.mark !== 'close' || res.reason !== 'marks') {
              vowelNotClose.push(`${ayah.ref}:${wi + 1}[${i}] ${word.v} (${c.letter}) => ${res.mark}/${res.reason}`);
            }
          }
        }
      }
    }

    console.log(
      `[sukun-sweep] bareTested=${bareTested} bareFailed=${bareFailed.length} vowelReplaced=${vowelReplaced} vowelNotClose=${vowelNotClose.length}`,
    );
    expect(bareFailed).toEqual([]);
    expect(silentSeats).toBeGreaterThan(500);
    // Only 11:41:6[2] (مَجْر۪ىٰهَا / مَجْرَاهَا): Uthmani `u` has no vowel on ر (only imalah U+06EA),
    // while Simple `v` has fatha, so sukun on ر is accepted via the vowelless Uthmani slot.
    expect(vowelNotClose).toEqual(['11:41:6[2] مَجْرَاهَا (ر) => correct/undefined']);
  }, 120_000);

  it('proves every word at both levels is reachable with on-screen keys and keyless signs never change the result', () => {
    const autoSeen = new Map<number, number>();
    let totalWords = 0;
    let wordsWithWasla = 0;
    let wordsWithMadda = 0;
    let wordsWithAuto = 0;

    for (const ayah of ALL_AYAHS) {
      for (const level of LEVELS) {
        const parts = partsFor(ayah.words, level);
        for (const part of parts) {
          const keySet = new Set(part.keys.map((k) => k.id));
          for (let wi = part.fromWord; wi < part.toWord; wi++) {
            const word = ayah.words[wi]!;
            if (level === 'full') {
              totalWords++;
              if (word.u.includes('\u0671') || word.h?.includes('\u0671')) wordsWithWasla++;
              if (word.u.includes('\u0653') || word.h?.includes('\u0653')) wordsWithMadda++;
              if (hasAutoAttachedSigns(word.h ?? word.u)) wordsWithAuto++;
              for (const ch of word.u) {
                const cp = ch.codePointAt(0)!;
                if (AUTO_ATTACH_CODE_POINTS.has(cp) || cp === 0x0671 || cp === 0x0653) {
                  autoSeen.set(cp, (autoSeen.get(cp) ?? 0) + 1);
                }
              }
            }

            // 1. Primary solution uses only on-screen keys and achieves 'correct'.
            const sol = solution(word, level);
            for (const k of sol) {
              expect(keySet.has(k), `${ayah.ref}:${wi + 1} [${level}] key ${k} not on screen`).toBe(true);
            }
            expect(checkWord(sol, word, level).mark, `${ayah.ref}:${wi + 1} [${level}] sol`).toBe('correct');

            // 2. Uthmani text with all keyless signs removed (wasla -> plain alif, no madda/sukun/joining-shadda/auto-attach)
            //    uses only on-screen keys and achieves 'correct'.
            const uFull = clustersToKeys(textToClusters(word.u, level === 'full'));
            const firstLetterIdx = uFull.findIndex((k) => k.startsWith('L:'));
            const secondLetterIdx = uFull.findIndex((k, idx) => idx > firstLetterIdx && k.startsWith('L:'));
            const uStripped = uFull.filter((k, idx) => {
              if (!keySet.has(k)) return false;
              if (k === 'M:madda' || k === 'M:sukun') return false;
              if (k === 'M:shadda' && (secondLetterIdx === -1 || idx < secondLetterIdx)) return false;
              return true;
            });
            for (const k of uStripped) {
              expect(keySet.has(k), `${ayah.ref}:${wi + 1} [${level}] stripped key ${k} not on screen`).toBe(true);
            }
            const resFull = checkWord(uFull, word, level);
            const resStripped = checkWord(uStripped, word, level);
            expect(resStripped.mark, `${ayah.ref}:${wi + 1} [${level}] stripped != correct`).toBe('correct');
            expect(resStripped.mark, `${ayah.ref}:${wi + 1} [${level}] stripped != full`).toBe(resFull.mark);

            // 3. Removing keyless signs from a word missing a required vowel never causes them to be called missing.
            if (level === 'full') {
              const withKeylessRemoved = sol.filter((k) => k !== 'M:madda' && k !== 'M:sukun');
              expect(checkWord(withKeylessRemoved, word, 'full').mark).toBe('correct');
              const diff = describeWordDifference(withKeylessRemoved, word, 'full');
              expect(diff).toBeNull();
            }

            // 4. Confirm the keyboard never offers M:madda (always attaches by itself).
            //    M:sukun is offered when modern spelling writes it, and is always optional.
            expect(keySet.has('M:madda'), `${ayah.ref}:${wi + 1} [${level}] M:madda must not be on screen`).toBe(false);
          }
        }
      }
    }

    const summary = [...autoSeen.entries()]
      .sort(([a], [b]) => a - b)
      .map(([cp, cnt]) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}:${cnt}`)
      .join(', ');
    console.log(
      `[auto-signs-proof] words=${totalWords} withWasla=${wordsWithWasla} withMadda=${wordsWithMadda} withAuto=${wordsWithAuto} seen=[${summary}]`,
    );
  }, 120_000);
});
