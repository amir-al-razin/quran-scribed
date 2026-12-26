import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  evaluateLettersAnswer,
  partsFor,
  solution,
  typedToText,
} from './index.ts';
import type { ComposeLevel, TypedWord, WordUnit } from '../types.ts';

interface SurahJson {
  n: number;
  ayahs: number;
}

interface AyahEntry {
  surah: number;
  ayah: number;
  words: WordUnit[];
}

function loadSampleAyahs(targetCount = 340): AyahEntry[] {
  const dataRoot = resolve(process.cwd(), 'public/data');
  const surahs = JSON.parse(readFileSync(resolve(dataRoot, 'surahs.json'), 'utf8')) as SurahJson[];

  const all: AyahEntry[] = [];
  for (const s of surahs) {
    const file = JSON.parse(
      readFileSync(resolve(dataRoot, `ayahs/${String(s.n).padStart(3, '0')}.json`), 'utf8')
    ) as WordUnit[][];
    for (let idx = 0; idx < file.length; idx++) {
      all.push({ surah: s.n, ayah: idx + 1, words: file[idx]! });
    }
  }

  // Spread evenly across the entire Quran (all lengths, including 112:1, 1:1, 2:255, 2:282).
  const picked = new Map<string, AyahEntry>();
  const addRef = (surah: number, ayah: number) => {
    const found = all.find((x) => x.surah === surah && x.ayah === ayah);
    if (found) picked.set(`${surah}:${ayah}`, found);
  };
  addRef(1, 1);
  addRef(2, 255);
  addRef(2, 282);
  addRef(112, 1);
  addRef(112, 4);
  addRef(103, 3);
  addRef(36, 1);

  const step = Math.max(1, Math.floor(all.length / targetCount));
  for (let i = 0; i < all.length && picked.size < targetCount; i += step) {
    const e = all[i]!;
    picked.set(`${e.surah}:${e.ayah}`, e);
  }
  return Array.from(picked.values());
}

const KNOWN_JOINED_PAIRS = new Set(['بعد\0ما', 'إل\0ياسين']);

function wordTextLetters(keys: readonly string[]): string {
  return keys.filter((k) => k.startsWith('L:')).map((k) => k.slice(2)).join('');
}

describe('evaluateLettersAnswer proof across 300+ ayahs at both levels', () => {
  const sample = loadSampleAyahs(340);

  it('loads at least 300 ayahs spread across the Quran', () => {
    expect(sample.length).toBeGreaterThanOrEqual(300);
    const surahSpread = new Set(sample.map((a) => a.surah));
    expect(surahSpread.size).toBeGreaterThanOrEqual(80);
  });

  for (const level of ['letters', 'full'] as ComposeLevel[]) {
    it(`[${level}] untouched answer is always right; every mistake at first/middle/last blocks "Every word right"`, () => {
      const altLetters = ['L:ب', 'L:ت', 'L:ث', 'L:ج', 'L:د', 'L:ر', 'L:س', 'L:ف', 'L:ق', 'L:ك', 'L:م', 'L:ن'];
      const altMarks = ['M:fatha', 'M:damma', 'M:kasra'];
      let checksRun = 0;
      const failures: string[] = [];

      for (const entry of sample) {
        const { surah, ayah, words } = entry;
        const base: TypedWord[] = words.map((w) => ({ keys: solution(w, level) }));

        // 0. Untouched answer must ALWAYS be "Every word right".
        const clean = evaluateLettersAnswer(base, words, level);
        checksRun++;
        if (!clean.isPerfect) {
          failures.push(`${surah}:${ayah} [${level}] untouched was NOT perfect`);
          continue;
        }

        // Gather first, middle, and last positions.
        const positions = Array.from(
          new Set([0, Math.floor(words.length / 2), words.length - 1])
        );
        const ayahKeys = partsFor(words, level).flatMap((p) => p.keys);
        const otherWordKeys = ['L:ز', 'L:ظ', 'L:غ'];

        for (const pos of positions) {
          // 1. Missing word
          if (words.length >= 2) {
            const missing = base.filter((_, i) => i !== pos);
            const ev = evaluateLettersAnswer(missing, words, level);
            checksRun++;
            if (ev.isPerfect) {
              failures.push(`${surah}:${ayah} [${level}] missing word at ${pos} passed as perfect`);
            }
          }

          // 2. Extra copied word (inserted at pos / after pos)
          const extraCopy: TypedWord[] = [
            ...base.slice(0, pos + 1),
            { keys: [...base[pos]!.keys] },
            ...base.slice(pos + 1),
          ];
          const evExtraCopy = evaluateLettersAnswer(extraCopy, words, level);
          checksRun++;
          if (evExtraCopy.isPerfect || evExtraCopy.extraWords.length === 0) {
            failures.push(`${surah}:${ayah} [${level}] extra copied word at ${pos} passed or had 0 extraWords`);
          }

          // 3. Extra other word
          const extraOther: TypedWord[] = [
            ...base.slice(0, pos + 1),
            { keys: [...otherWordKeys] },
            ...base.slice(pos + 1),
          ];
          const evExtraOther = evaluateLettersAnswer(extraOther, words, level);
          checksRun++;
          if (evExtraOther.isPerfect || evExtraOther.extraWords.length === 0) {
            failures.push(`${surah}:${ayah} [${level}] extra other word at ${pos} passed or had 0 extraWords`);
          }

          // 4. Swapped neighbours (identical neighbours are NOT a mistake!)
          if (pos + 1 < words.length) {
            const swapped = base.map((w) => ({ keys: [...w.keys] }));
            const tmp = swapped[pos]!;
            swapped[pos] = swapped[pos + 1]!;
            swapped[pos + 1] = tmp;
            const identical =
              wordTextLetters(base[pos]!.keys) === wordTextLetters(base[pos + 1]!.keys) &&
              (level === 'letters' || typedToText(base[pos]!.keys) === typedToText(base[pos + 1]!.keys));
            const evSwap = evaluateLettersAnswer(swapped, words, level);
            checksRun++;
            if (identical) {
              if (!evSwap.isPerfect) {
                failures.push(`${surah}:${ayah} [${level}] identical swap at ${pos} was penalized`);
              }
            } else if (evSwap.isPerfect) {
              failures.push(`${surah}:${ayah} [${level}] non-identical swap at ${pos} passed as perfect`);
            }
          }

          // 5. Joined neighbours (skip known valid mushaf joined pairs)
          if (pos + 1 < words.length && !KNOWN_JOINED_PAIRS.has(`${words[pos]!.s}\0${words[pos + 1]!.s}`)) {
            const joined: TypedWord[] = [
              ...base.slice(0, pos),
              { keys: [...base[pos]!.keys, ...base[pos + 1]!.keys] },
              ...base.slice(pos + 2),
            ];
            const evJoin = evaluateLettersAnswer(joined, words, level);
            checksRun++;
            if (evJoin.isPerfect) {
              failures.push(`${surah}:${ayah} [${level}] joined words at ${pos}+${pos + 1} passed as perfect`);
            }
          }

          // 6. Split word (only for words with >= 2 letter keys and single-token modern spelling)
          const letterIndices = base[pos]!.keys
            .map((k, idx) => (k.startsWith('L:') ? idx : -1))
            .filter((idx) => idx >= 0);
          if (letterIndices.length >= 2 && !words[pos]!.s.includes(' ')) {
            const splitAt = letterIndices[1]!;
            const split: TypedWord[] = [
              ...base.slice(0, pos),
              { keys: base[pos]!.keys.slice(0, splitAt) },
              { keys: base[pos]!.keys.slice(splitAt) },
              ...base.slice(pos + 1),
            ];
            const evSplit = evaluateLettersAnswer(split, words, level);
            checksRun++;
            if (evSplit.isPerfect) {
              failures.push(`${surah}:${ayah} [${level}] split word at ${pos} passed as perfect`);
            }
          }

          // 7. Changed letter
          if (letterIndices.length >= 1) {
            const li = letterIndices[0]!;
            const origKey = base[pos]!.keys[li]!;
            // Pick a replacement letter that is neither identical nor an alef/ya folding equivalent.
            const replacement = altLetters.find((k) => k !== origKey) ?? 'L:ز';
            const changed = base.map((w) => ({ keys: [...w.keys] }));
            changed[pos]!.keys[li] = replacement;
            const evChanged = evaluateLettersAnswer(changed, words, level);
            checksRun++;
            if (evChanged.isPerfect) {
              failures.push(`${surah}:${ayah} [${level}] changed letter (${origKey}->${replacement}) at ${pos} passed as perfect`);
            }
          }

          // 8. Changed mark at marks level ('full')
          if (level === 'full') {
            const markIndices = base[pos]!.keys
              .map((k, idx) => (k.startsWith('M:') ? idx : -1))
              .filter((idx) => idx >= 0);
            if (markIndices.length >= 1) {
              const mi = markIndices[0]!;
              const origMark = base[pos]!.keys[mi]!;
              const altMark =
                altMarks.find((m) => m !== origMark) ??
                ayahKeys.find((k) => k.kind === 'mark' && k.id !== origMark)?.id ??
                'M:kasra';
              const changedMark = base.map((w) => ({ keys: [...w.keys] }));
              changedMark[pos]!.keys[mi] = altMark;
              const evMark = evaluateLettersAnswer(changedMark, words, level);
              checksRun++;
              if (evMark.isPerfect) {
                failures.push(`${surah}:${ayah} [full] changed mark (${origMark}->${altMark}) at ${pos} passed as perfect`);
              }
            }
          }
        }
      }

      // Log coverage so we can report exact numbers.
      console.log(`[proof:${level}] ayahs=${sample.length} checks=${checksRun} failures=${failures.length}`);
      expect(failures.slice(0, 10)).toEqual([]);
    }, 55_000);
  }
});
