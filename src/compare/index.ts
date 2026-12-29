import type { Mark, WordResult, WordUnit } from '../types.ts';

/**
 * Strip invisible formatting chars, tatweel, tashkeel, Quranic annotations,
 * dagger alef, and punctuation. Unify alef forms, hamza seats, and final ya /
 * alef maqsura. Intentionally keeps ta marbuta (ة) distinct from ha (ه) so
 * that confusing them yields "close", not "correct".
 */
export function normalizeStrict(input: string): string {
  return input
    // Invisible / bidi controls
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    // Tatweel / kashida
    .replace(/\u0640/g, '')
    // Tashkeel, harakat, superscript/dagger alef, combining hamza/maddah
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u0674]/g, '')
    // Quranic pause, rub el hizb, end of ayah, ornate marks, small high/low signs
    .replace(/[\u06D6-\u06ED\u06DD\u06DE\uFD3E\uFD3F]/g, '')
    // Alef forms (أ إ آ ٱ ٲ ٳ ٵ) -> ا
    .replace(/[\u0622\u0623\u0625\u0671\u0672\u0673\u0675]/g, '\u0627')
    // Hamza seats (ؤ -> و, ئ -> ي, lone ء dropped)
    .replace(/\u0624/g, '\u0648')
    .replace(/\u0626/g, '\u064A')
    .replace(/\u0621/g, '')
    // Alef maqsura / Farsi yeh / Bari yeh -> ي
    .replace(/[\u0649\u06CC\u06D2]/g, '\u064A')
    // Persian/Urdu kaf -> ك, Urdu heh -> ه
    .replace(/\u06A9/g, '\u0643')
    .replace(/\u06C1/g, '\u0647')
    // Keep only Arabic letters (including ta marbuta ة U+0629) and whitespace
    .replace(/[^\u0627-\u064A\u066E-\u06D5\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Loose normalization that additionally folds ta marbuta (ة/ۃ) to ha (ه). */
export function normalizeTaMarbuta(input: string): string {
  return normalizeStrict(input).replace(/[\u0629\u06C3]/g, '\u0647');
}

function compact(s: string): string {
  return s.replace(/\s+/g, '');
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

function unitForms(unit: WordUnit): string[] {
  const forms = [compact(normalizeStrict(unit.u)), compact(normalizeStrict(unit.s))];
  const unique: string[] = [];
  for (const f of forms) {
    if (f && !unique.includes(f)) unique.push(f);
  }
  return unique.length ? unique : [''];
}

const ALIF = '\u0627';
const SMALL_ALIF = '\u0670';
const LETTER = '\u0621-\u063A\u0641-\u064A\u0671\u0654';
const LETTER_WITH_SIGNS = new RegExp(`[${LETTER}][^${LETTER}]*`, 'g');
/** A silent ى / و: no short vowel, shadda or sukun of its own, only the small alif it carries. */
const SILENT_SEAT = /^[\u0649\u0648][^\u064B-\u0652]*$/;

/** A normalised word next to the letters it came from, one for one. */
interface Letters {
  norm: string;
  /** In a form: only the letters that must be written exactly so; the others are a space. */
  exact: string;
}

function lettersWritten(word: string): Letters {
  const out: Letters = { norm: '', exact: '' };
  for (const ch of word) {
    const n = compact(normalizeStrict(ch));
    out.norm += n;
    if (n) out.exact += ch === '\u0671' ? ALIF : ch;
  }
  return out;
}

/**
 * The spellings of a text with a full alif written for one or more of its small ones (هاذا), as
 * the letter keyboard accepts them: a plain alif (ذألك is a mistake) right after the letter that
 * carries it, and never beside a silent ى / و, which already stands for the long "a" (علاى).
 */
function withFullAlifs(text: string): Letters[] {
  let out: Letters[] = [{ norm: '', exact: '' }];
  for (const letter of text.match(LETTER_WITH_SIGNS) ?? []) {
    const norm = compact(normalizeStrict(letter[0]!));
    const free = { norm, exact: ' '.repeat(norm.length) };
    const alif = { norm: ALIF, exact: ALIF };
    const ways: Letters[][] = [[free]];
    if (letter.includes(SMALL_ALIF) && !SILENT_SEAT.test(letter)) ways.push([free, alif]);
    out = out.flatMap((head) =>
      ways.map((w) => ({
        norm: head.norm + w.map((x) => x.norm).join(''),
        exact: head.exact + w.map((x) => x.exact).join(''),
      }))
    );
  }
  return out.slice(1);
}

function fullAlifForms(unit: WordUnit): Letters[] {
  const forms = [...withFullAlifs(unit.u), ...withFullAlifs(unit.v ?? '')];
  return [...new Map(forms.map((f) => [f.norm + f.exact, f])).values()];
}

/** Whether `form` is written at this place. */
function isAt(written: Letters, form: Letters, from: number): boolean {
  if (!written.norm.startsWith(form.norm, from)) return false;
  for (let i = 0; i < form.exact.length; i++) {
    if (form.exact[i] !== ' ' && form.exact[i] !== written.exact[from + i]) return false;
  }
  return true;
}

const isWhole = (written: Letters, forms: readonly Letters[]) =>
  forms.some((f) => f.norm.length === written.norm.length && isAt(written, f, 0));

/** Whether this is the word, written with a full alif for a small one (ذالك for ذَٰلِكَ). */
export function writesSmallAlifInFull(written: string, unit: WordUnit): boolean {
  return isWhole(lettersWritten(written), fullAlifForms(unit));
}

function classifyPair(writtenNorm: string, expectedForms: string[]): Mark {
  if (!writtenNorm) return 'wrong';
  for (const exp of expectedForms) {
    if (writtenNorm === exp) return 'correct';
  }
  const wLoose = writtenNorm.replace(/[\u0629\u06C3]/g, '\u0647');
  for (const exp of expectedForms) {
    const eLoose = exp.replace(/[\u0629\u06C3]/g, '\u0647');
    if (wLoose === eLoose) return 'close';
  }
  for (const exp of expectedForms) {
    // Do not mark 1-2 letter words as "close" on a substitution (e.g. من vs عن, لا vs لم)
    if (exp.length < 3) continue;
    const maxEdits = exp.length >= 6 ? 2 : 1;
    if (levenshtein(writtenNorm, exp) <= maxEdits) return 'close';
    if (levenshtein(wLoose, exp.replace(/[\u0629\u06C3]/g, '\u0647')) <= maxEdits) return 'close';
  }
  return 'wrong';
}

function joinExpectedForms(units: WordUnit[], start: number, count: number): string[] {
  const uJoined = compact(
    units
      .slice(start, start + count)
      .map((x) => normalizeStrict(x.u))
      .join('')
  );
  const sJoined = compact(
    units
      .slice(start, start + count)
      .map((x) => normalizeStrict(x.s))
      .join('')
  );
  return uJoined === sJoined ? [uJoined] : [uJoined, sJoined];
}

/** Words written as one, where at least one has a full alif for a small one. */
function joinsWithFullAlif(written: Letters, plain: string[][], full: Letters[][], start: number, count: number): boolean {
  const rest = (from: number, k: number, any: boolean): boolean => {
    if (k === count) return any && from === written.norm.length;
    return (
      plain[start + k].some((f) => written.norm.startsWith(f, from) && rest(from + f.length, k + 1, any)) ||
      full[start + k].some((f) => isAt(written, f, from) && rest(from + f.norm.length, k + 1, true))
    );
  };
  return rest(0, 0, false);
}

type Op =
  | { kind: 'match11'; mark: Mark; read: string }
  | { kind: 'mergeW'; wi: number; k: number; mark: Mark; read: string } // k written tokens -> 1 expected word
  | { kind: 'splitW'; ej: number; k: number; mark: Mark; read: string } // 1 written token -> k expected words
  | { kind: 'missing' } // expected word skipped
  | { kind: 'extra'; read: string }; // extra written word

const MAX_GROUP = 3;

export function compareText(
  written: string,
  expected: WordUnit[]
): { results: WordResult[]; extra: string[] } {
  const rawTokens = written
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const wTokens: Array<{ raw: string; norm: string; letters: Letters }> = [];
  for (const tok of rawTokens) {
    const norm = compact(normalizeStrict(tok));
    if (norm) wTokens.push({ raw: tok, norm, letters: lettersWritten(tok) });
  }

  const m = wTokens.length;
  const n = expected.length;
  const expForms = expected.map(unitForms);
  const expFull = expected.map(fullAlifForms);

  if (n === 0) {
    return { results: [], extra: wTokens.map((t) => t.raw) };
  }
  if (m === 0) {
    return {
      results: expected.map((_, index) => ({ index, mark: 'wrong', source: 'auto' })),
      extra: [],
    };
  }

  // Global Needleman-Wunsch DP with 1->1, k->1 (written split), and 1->k (written joined)
  const NEG_INF = -1e9;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(NEG_INF));
  const bt: (Op | null)[][] = Array.from({ length: m + 1 }, () => new Array<Op | null>(n + 1).fill(null));
  dp[0][0] = 0;

  const setBest = (i: number, j: number, score: number, op: Op) => {
    if (score > dp[i][j]) {
      dp[i][j] = score;
      bt[i][j] = op;
    }
  };

  for (let i = 0; i <= m; i++) {
    for (let j = 0; j <= n; j++) {
      const base = dp[i][j];
      if (base <= NEG_INF / 2) continue;

      // Missing expected word
      if (j < n) {
        setBest(i, j + 1, base - 4, { kind: 'missing' });
      }
      // Extra written word
      if (i < m) {
        setBest(i + 1, j, base - 3, { kind: 'extra', read: wTokens[i].raw });
      }
      // 1 written -> 1 expected
      if (i < m && j < n) {
        const mark = isWhole(wTokens[i].letters, expFull[j]) ? 'correct' : classifyPair(wTokens[i].norm, expForms[j]);
        const delta = mark === 'correct' ? 10 : mark === 'close' ? 5 : -2;
        setBest(i + 1, j + 1, base + delta, {
          kind: 'match11',
          mark,
          read: wTokens[i].raw,
        });
      }
      // k written -> 1 expected (user split a word or Uthmani/simple differ in spacing)
      // Require exact normalized match so a missing/extra short word cannot be swallowed as "close".
      if (j < n) {
        for (let k = 2; k <= MAX_GROUP && i + k <= m; k++) {
          const joined = wTokens
            .slice(i, i + k)
            .map((t) => t.norm)
            .join('');
          const joinedRaw = wTokens
            .slice(i, i + k)
            .map((t) => t.raw)
            .join('');
          const mark = isWhole(lettersWritten(joinedRaw), expFull[j]) ? 'correct' : classifyPair(joined, expForms[j]);
          if (mark === 'correct') {
            const read = wTokens
              .slice(i, i + k)
              .map((t) => t.raw)
              .join(' ');
            setBest(i + k, j + 1, base + 9, { kind: 'mergeW', wi: i, k, mark, read });
          }
        }
      }
      // 1 written -> k expected (user joined multiple words without space)
      // Require exact normalized match so a missing short word (e.g. رب، من، لا) cannot be swallowed as "close".
      if (i < m) {
        for (let k = 2; k <= MAX_GROUP && j + k <= n; k++) {
          const joinedExp = joinExpectedForms(expected, j, k);
          const mark = joinsWithFullAlif(wTokens[i].letters, expForms, expFull, j, k)
            ? 'correct'
            : classifyPair(wTokens[i].norm, joinedExp);
          if (mark === 'correct') {
            const delta = 9 * k - 0.5;
            setBest(i + 1, j + k, base + delta, {
              kind: 'splitW',
              ej: j,
              k,
              mark,
              read: wTokens[i].raw,
            });
          }
        }
      }
    }
  }

  // Backtrack
  const results: WordResult[] = new Array(n);
  const extraRev: string[] = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    const op = bt[i][j];
    if (!op) break;
    if (op.kind === 'match11') {
      results[j - 1] = { index: j - 1, mark: op.mark, read: op.read, source: 'auto' };
      i -= 1;
      j -= 1;
    } else if (op.kind === 'mergeW') {
      results[j - 1] = { index: j - 1, mark: op.mark, read: op.read, source: 'auto' };
      i -= op.k;
      j -= 1;
    } else if (op.kind === 'splitW') {
      for (let t = op.k - 1; t >= 0; t--) {
        results[j - 1 - t] = { index: j - 1 - t, mark: op.mark, read: op.read, source: 'auto' };
      }
      i -= 1;
      j -= op.k;
    } else if (op.kind === 'missing') {
      results[j - 1] = { index: j - 1, mark: 'wrong', source: 'auto' };
      j -= 1;
    } else {
      extraRev.push(op.read);
      i -= 1;
    }
  }

  return { results, extra: extraRev.reverse() };
}
