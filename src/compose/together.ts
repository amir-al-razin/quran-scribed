import type { ComposeCheck, ComposeLevel, TypedWord, WordUnit } from '../types.ts';
import { checkWord, evaluateLettersAnswer, typedToText, type ExtraWordInfo } from './check.ts';
import { solution } from './decompose.ts';
import type { WordSpan } from './steps.ts';

/**
 * Several ayahs written straight through, as one text. Each word is first placed in its ayah, also
 * when an ayah was skipped, written twice or taken for a similar one. Each ayah is then checked by
 * itself, exactly as when it is written alone.
 */

/** So much fits one go on a phone: no more words than the longest ayah that is read in one piece. */
export const TOGETHER_AYAHS = 5;
export const TOGETHER_WORDS = 40;

/**
 * Neighbouring ayahs in as few groups as the limits allow, as even as they can be. An ayah that is
 * long by itself stays alone. Spans hold positions in `wordCounts`.
 */
export function togetherGroups(wordCounts: readonly number[]): WordSpan[] {
  const n = wordCounts.length;
  const fits = (from: number, to: number) =>
    to - from === 1 ||
    (to - from <= TOGETHER_AYAHS && wordCounts.slice(from, to).reduce((a, b) => a + b, 0) <= TOGETHER_WORDS);
  // For each start: the fewest groups to the end, and among these the most even ones.
  const best: Array<{ groups: number; uneven: number; to: number }> = new Array(n + 1);
  best[n] = { groups: 0, uneven: 0, to: n };
  for (let from = n - 1; from >= 0; from -= 1) {
    let words = 0;
    for (let to = from + 1; to <= n && fits(from, to); to += 1) {
      words += wordCounts[to - 1]!;
      const rest = best[to]!;
      const here = { groups: rest.groups + 1, uneven: rest.uneven + words * words, to };
      const now = best[from];
      if (!now || here.groups < now.groups || (here.groups === now.groups && here.uneven < now.uneven)) best[from] = here;
    }
  }
  const out: WordSpan[] = [];
  for (let from = 0; from < n; from = best[from]!.to) out.push({ from, to: best[from]!.to });
  return out;
}

const CLOSE = 0.1;
const MISS = 1;
/** Going to the start of another ayah costs the same however far it is. */
const JUMP = 1.5;
/** Of two places for a wrong word, the one it looks more like. */
const LIKE = 0.4;

function likeness(a: string, b: string): number {
  const max = Math.max(a.length, b.length);
  if (max === 0) return 0;
  const min = Math.min(a.length, b.length);
  let head = 0;
  while (head < min && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < min - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  return (head + tail) / max;
}

type Step = { from: number; used: number; kind: 'start' | 'word' | 'extra' | 'skip' | 'jump' };

export interface Placer {
  /** How far each word reaches: the number of the word of the text that comes after it. */
  after: (typed: readonly TypedWord[]) => number[];
  /** The ayah of each word, and a number that grows whenever the writer went to another ayah. */
  ayahs: (typed: readonly TypedWord[]) => Array<{ ayah: number; visit: number }>;
}

/** Finds the place of written words in a text of several ayahs. Keep it: it remembers what it compared. */
export function placer(ayahs: ReadonlyArray<readonly WordUnit[]>, level: ComposeLevel): Placer {
  const words = ayahs.flat();
  const n = words.length;
  const starts: number[] = [];
  for (const i of ayahs.keys()) starts.push(i === 0 ? 0 : starts[i - 1]! + ayahs[i - 1]!.length);
  /** The ayah that a word at this position would belong to. */
  const ayahAt = (at: number) => starts.filter((s) => s <= at).length - 1;
  const letters = words.map((w) => typedToText(solution(w, 'letters')));
  const seen = new Map<string, number[]>();

  /** What it costs to take these keys for each word of the text. */
  const costs = (keys: readonly string[]): number[] => {
    const id = keys.join(' ');
    let row = seen.get(id);
    if (!row) {
      const text = typedToText(keys.filter((k) => k.startsWith('L:')));
      row = words.map((w, i) => {
        const { mark } = checkWord(keys, w, level);
        return mark === 'correct' ? 0 : mark === 'close' ? CLOSE : MISS - LIKE * likeness(text, letters[i]!);
      });
      seen.set(id, row);
    }
    return row;
  };

  const run = (typed: readonly TypedWord[]) => {
    const m = typed.length;
    const cost: number[][] = [];
    const steps: Step[][] = [];
    const reach: number[] = [];
    for (let j = 0; j <= m; j += 1) {
      const now = new Array<number>(n + 1).fill(Infinity);
      const how = new Array<Step>(n + 1);
      if (j === 0) {
        now[0] = 0;
        how[0] = { from: 0, used: 0, kind: 'start' };
      } else {
        const keys = typed[j - 1]!.keys;
        const one = costs(keys);
        const before = cost[j - 1]!;
        // One word of the text may be written as two or three, such as يا أيها.
        const merged = [2, 3].filter((k) => k <= j).map((k) => ({ k, row: costs(typed.slice(j - k, j).flatMap((t) => t.keys)) }));
        for (let i = 0; i <= n; i += 1) {
          if (i > 0) {
            now[i] = before[i - 1]! + one[i - 1]!;
            how[i] = { from: i - 1, used: 1, kind: 'word' };
            for (const { k, row } of merged) {
              const c = cost[j - k]![i - 1]! + row[i - 1]!;
              if (row[i - 1]! <= CLOSE && c < now[i]!) {
                now[i] = c;
                how[i] = { from: i - 1, used: k, kind: 'word' };
              }
            }
          }
          if (before[i]! + MISS < now[i]!) {
            now[i] = before[i]! + MISS;
            how[i] = { from: i, used: 1, kind: 'extra' };
          }
        }
      }
      const skip = () => {
        for (let i = 1; i <= n; i += 1) {
          if (now[i - 1]! + MISS < now[i]!) {
            now[i] = now[i - 1]! + MISS;
            how[i] = { from: i - 1, used: 0, kind: 'skip' };
          }
        }
      };
      skip();
      const least = now.indexOf(Math.min(...now));
      // Of two equal ways the one that stays in the text longest, so the ayah that comes next is preferred.
      const jump = now[least]! + JUMP + (m - j) * 1e-6;
      for (const start of starts) {
        if (jump < now[start]!) {
          now[start] = jump;
          how[start] = { from: least, used: 0, kind: 'jump' };
        }
      }
      skip();
      cost.push(now);
      steps.push(how);
      // Where the writer is: the likeliest place, and of equal ones the next word.
      const next = j === 0 ? 0 : reach[j - 1]! + 1;
      reach.push(next <= n && now[next]! <= now[least]! + 1e-9 ? next : least);
    }
    return { cost, steps, reach };
  };

  return {
    after: (typed) => run(typed).reach.slice(1),
    ayahs: (typed) => {
      const m = typed.length;
      const { cost, steps } = run(typed);
      // What is missing at the end counts too, but a whole rest that is missing no more than a jump.
      const total = cost[m]!.map((c, i) => c + Math.min(n - i, JUMP));
      let i = total.indexOf(Math.min(...total));
      let j = m;
      const out = new Array<{ ayah: number; visit: number }>(m);
      let visit = 0;
      while (j > 0 || steps[j]![i]!.kind !== 'start') {
        const step = steps[j]![i]!;
        if (step.kind === 'jump') visit -= 1;
        // A word too much at the join of two ayahs belongs to the start of the second.
        const at = step.kind === 'extra' ? Math.min(i, n - 1) : step.from;
        for (let k = 1; k <= step.used; k += 1) out[j - k] = { ayah: ayahAt(at), visit };
        i = step.from;
        j -= step.used;
      }
      return out;
    },
  };
}

export interface AyahOfMany {
  /** The words written for it, without empty ones. */
  typed: TypedWord[];
  results: ComposeCheck[];
  extraWords: ExtraWordInfo[];
  /** Times it was written once more. Each is one mistake: the place was lost, not every word. */
  again: number;
  /** The end of the ayah before was written, but not the start of this one. */
  weakJoin: boolean;
}

export interface TogetherCheck {
  /** One for each ayah, up to the last that anything was written for. */
  ayahs: AyahOfMany[];
}

/**
 * Check ayahs that were written straight through. Those after the last written one are left out:
 * nobody tried them yet.
 */
export function checkTogether(
  written: readonly TypedWord[],
  ayahs: ReadonlyArray<readonly WordUnit[]>,
  level: ComposeLevel,
  /** Words of the whole text that were wrong first, in Guided style. */
  guidedWrongWords: readonly number[] = [],
): TogetherCheck {
  const typed = written.filter((w) => w.keys.length > 0);
  const places = placer(ayahs, level).ayahs(typed);
  let offset = 0;
  const checked = ayahs.map((words, ayah) => {
    const from = offset;
    offset += words.length;
    const visits = new Map<number, TypedWord[]>();
    places.forEach((p, j) => {
      if (p.ayah === ayah) visits.set(p.visit, [...(visits.get(p.visit) ?? []), typed[j]!]);
    });
    const tries = [...visits.values()].map((mine) => ({
      mine,
      went: evaluateLettersAnswer(mine, words, level, guidedWrongWords.map((w) => w - from)),
    }));
    const right = (t: (typeof tries)[number]) => t.went.correctCount - t.went.extraWords.length / 100;
    const best = tries.reduce<(typeof tries)[number] | null>((a, b) => (a && right(a) >= right(b) ? a : b), null);
    const { results, extraWords } = best?.went ?? evaluateLettersAnswer([], words, level);
    return { typed: best?.mine ?? [], results, extraWords, again: Math.max(0, tries.length - 1), weakJoin: false };
  });
  const out = checked.slice(0, Math.max(0, ...checked.map((a, i) => (a.typed.length > 0 ? i + 1 : 0))));
  out.forEach((a, i) => {
    const end = out[i - 1]?.results.at(-1);
    a.weakJoin = !!end && !!(end as ComposeCheck).typed && end.mark !== 'wrong' && a.results[0]!.mark === 'wrong';
  });
  return { ayahs: out };
}

/** Words written straight through, given back to their ayahs, so they can go on one by one. */
export function splitWritten(
  written: readonly TypedWord[],
  ayahs: ReadonlyArray<readonly WordUnit[]>,
  level: ComposeLevel,
): TypedWord[][] {
  const typed = written.filter((w) => w.keys.length > 0);
  const out: TypedWord[][] = ayahs.map(() => []);
  placer(ayahs, level)
    .ayahs(typed)
    .forEach((p, j) => out[p.ayah]!.push(typed[j]!));
  return out;
}
