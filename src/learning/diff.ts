import type { DiffToken, WordDiff } from './types';

// Diacritics, Quranic marks, tatweel, variation selectors and joiners.
const IGNORED_MARKS =
  /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u08D3-\u08FF\uFE00-\uFE0F\u200C\u200D]/gu;

/**
 * Normalise a word for "still correct" simple-spelling comparison:
 * drop diacritics/Quranic marks/tatweel, unify alef forms, hamza seats and
 * final ya / alef maqsura. Ta marbuta stays distinct (it is a "close" case).
 */
function normalizeWord(word: string): string {
  return word
    .replace(IGNORED_MARKS, '')
    .replace(/[\u0622\u0623\u0625\u0671\u0672\u0673\u0675]/g, '\u0627')
    .replace(/\u0624/g, '\u0648')
    .replace(/\u0626/g, '\u064A')
    .replace(/\u0621/g, '')
    .replace(/[\u0649\u06CC]/g, '\u064A')
    .normalize('NFC');
}

function splitWords(text: string): string[] {
  const trimmed = text.trim();
  if (trimmed === '') return [];
  return trimmed.split(/\s+/u);
}

/**
 * Align two simple-spelling strings word by word and flag which words differ.
 * Uses a Levenshtein alignment so inserted or missing words do not shift every
 * following mark. Words that are equal after the normalisation above are not
 * flagged (e.g. diacritic-only or alef-form differences).
 */
export function diffWords(a: string, b: string): WordDiff {
  if (typeof a !== 'string' || typeof b !== 'string') {
    throw new TypeError('diffWords expects two strings');
  }
  const wordsA = splitWords(a);
  const wordsB = splitWords(b);
  const normA = wordsA.map(normalizeWord);
  const normB = wordsB.map(normalizeWord);

  const m = wordsA.length;
  const n = wordsB.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const sub = dp[i - 1][j - 1] + (normA[i - 1] === normB[j - 1] ? 0 : 1);
      const del = dp[i - 1][j] + 1;
      const ins = dp[i][j - 1] + 1;
      dp[i][j] = Math.min(sub, del, ins);
    }
  }

  const changedA = new Array<boolean>(m).fill(false);
  const changedB = new Array<boolean>(n).fill(false);
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const same = normA[i - 1] === normB[j - 1];
      if (dp[i][j] === dp[i - 1][j - 1] + (same ? 0 : 1)) {
        changedA[i - 1] = !same;
        changedB[j - 1] = !same;
        i--;
        j--;
        continue;
      }
    }
    if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      changedA[i - 1] = true;
      i--;
      continue;
    }
    changedB[j - 1] = true;
    j--;
  }

  const tokensA: DiffToken[] = wordsA.map((word, index) => ({
    word,
    changed: changedA[index],
  }));
  const tokensB: DiffToken[] = wordsB.map((word, index) => ({
    word,
    changed: changedB[index],
  }));
  const identical = changedA.every((c) => !c) && changedB.every((c) => !c);
  return { a: tokensA, b: tokensB, identical };
}
