import type { ComposeLevel, WordResult, WordUnit } from '../../types';
import type { DraftAyahItem, TogetherDraft } from '../../db';
import { splitWritten, togetherGroups, type TogetherCheck } from '../services';

/**
 * Ayahs of a practice that are written straight through. Each ayah keeps its own item, with its own
 * hints and results. Only the letters are one text, kept with the first item of the group.
 */

type WordsOf = (ayah: number) => readonly WordUnit[];

const EMPTY = { activeWord: 0, activePart: 0, guidedWrongWords: [] as number[] };
const filled = (item: DraftAyahItem) => (item.typedWords ?? []).filter((w) => w.keys.length > 0);
const offsetsOf = (sizes: readonly number[]) => sizes.map((_, i) => sizes.slice(0, i).reduce((a, b) => a + b, 0));

/** Letters may join the ayahs only while none of them holds another kind of work or a result. */
function isFree(item: DraftAyahItem): boolean {
  return (
    !item.attemptId &&
    item.inputType === 'letters' &&
    item.results.length === 0 &&
    !item.firstResults &&
    !item.ordering &&
    !item.ink?.strokes.length &&
    !item.paperImageDataUrl
  );
}

/** How many items, from this one on, are written in one go. */
export function runLength(items: readonly DraftAyahItem[], index: number): number {
  const lead = items[index];
  if (!lead?.together) return 1;
  const last = items.findIndex((i) => i.ayah === lead.together!.to);
  // Damaged or strange data is simply written one by one.
  return last > index && last - index === lead.together.to - lead.ayah ? last - index + 1 : 1;
}

/** The first items of all groups, and the ayahs that are written alone. */
export function stepStarts(items: readonly DraftAyahItem[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < items.length; i += runLength(items, i)) out.push(i);
  return out;
}

/** Put the ayahs that are still to be written in groups. Letters already there go along. */
export function makeRuns(items: readonly DraftAyahItem[], wordsOf: WordsOf): DraftAyahItem[] {
  const out = items.map((i) => (i.together && i.results.length === 0 ? { ...i, together: undefined } : { ...i }));
  for (let from = 0; from < out.length; ) {
    let to = from;
    while (to < out.length && isFree(out[to]!) && (to === from || out[to]!.ayah === out[to - 1]!.ayah + 1)) to += 1;
    if (to === from) {
      from += 1;
      continue;
    }
    for (const g of togetherGroups(out.slice(from, to).map((i) => wordsOf(i.ayah).length))) {
      if (g.to - g.from < 2) continue;
      const group = out.slice(from + g.from, from + g.to);
      const typed = group.flatMap(filled);
      const last = group[group.length - 1]!.ayah;
      group[0]!.together = {
        ...EMPTY,
        to: last,
        whole: last,
        typedWords: [...typed, { keys: [] }],
        activeWord: typed.length,
      };
      for (const i of group) i.typedWords = [{ keys: [] }];
    }
    from = to;
  }
  return out;
}

/** Every ayah is written alone again, with the letters it has already. */
export function breakAll(items: readonly DraftAyahItem[], wordsOf: WordsOf, level: ComposeLevel): DraftAyahItem[] {
  const out = [...items];
  for (let from = 0; from < out.length; from += 1) {
    const lead = out[from]!;
    if (!lead.together || lead.results.length > 0) continue;
    const run = out.slice(from, from + runLength(out, from));
    const parts = splitWritten(lead.together.typedWords, run.map((i) => wordsOf(i.ayah)), level);
    run.forEach((item, i) => {
      const typed = parts[i]!;
      out[from + i] = { ...item, together: undefined, typedWords: [...typed, { keys: [] }], activeWord: typed.length, activePart: 0 };
    });
  }
  return out;
}

/** The group seen as one long ayah. After a check it holds the results of all its ayahs. */
export function joinRun(run: readonly DraftAyahItem[], sizes: readonly number[], checked: boolean): DraftAyahItem {
  const lead = run[0]!;
  const words = offsetsOf(sizes);
  const typed = offsetsOf(run.map((i) => filled(i).length));
  const move = (list: readonly WordResult[] | undefined, i: number) =>
    (list ?? []).map((r) => {
      const c = r as WordResult & { swappedWith?: number; typed?: number[] };
      return {
        ...c,
        index: c.index + words[i]!,
        ...(c.swappedWith === undefined ? {} : { swappedWith: c.swappedWith + words[i]! }),
        ...(c.typed ? { typed: c.typed.map((t) => t + typed[i]!) } : {}),
      };
    });
  const { typedWords, activeWord, activePart, guidedWrongWords } = lead.together!;
  return {
    ...lead,
    typedWords: checked ? run.flatMap(filled) : typedWords,
    activeWord,
    activePart,
    guidedWrongWords,
    hintsUsed: run.reduce((sum, i) => sum + i.hintsUsed, 0),
    hintedWords: run.flatMap((item, i) => (item.hintedWords ?? []).map((w) => w + words[i]!)),
    meaningHints: run.flatMap((item, i) => (item.meaningHints ?? []).map((w) => w + words[i]!)),
    results: run.flatMap((item, i) => move(item.results, i)),
    firstResults: run.every((i) => i.firstResults) ? run.flatMap((item, i) => move(item.firstResults, i)) : undefined,
    extraWords: run.flatMap((item, i) =>
      (item.extraWords ?? []).map((e) => ({ ...e, typedIndex: e.typedIndex + typed[i]!, afterWord: e.afterWord + words[i]! }))
    ),
    looks: run.reduce((sum, i) => sum + (i.looks ?? 0), 0),
  };
}

/** The ayah a word of the group belongs to, and its place in it. */
export function placeInRun(sizes: readonly number[], word: number): { item: number; word: number } {
  const offsets = offsetsOf(sizes);
  let item = 0;
  while (item + 1 < sizes.length && offsets[item + 1]! <= word) item += 1;
  return { item, word: word - offsets[item]! };
}

/** A change made to the joined group, given back to the items it belongs to. */
export function changeRun(
  items: readonly DraftAyahItem[],
  index: number,
  sizes: readonly number[],
  patch: Partial<DraftAyahItem>,
): DraftAyahItem[] {
  const words = offsetsOf(sizes);
  const { typedWords, activeWord, activePart, guidedWrongWords, hintedWords, meaningHints, results, firstResults } = patch;
  const typing: Partial<TogetherDraft> = Object.fromEntries(
    Object.entries({ typedWords, activeWord, activePart, guidedWrongWords }).filter(([, v]) => v !== undefined)
  );
  const mine = (list: readonly number[], i: number) =>
    list.filter((w) => w >= words[i]! && w < words[i]! + sizes[i]!).map((w) => w - words[i]!);
  const marks = (list: readonly WordResult[], old: readonly WordResult[] | undefined, i: number) =>
    (old ?? []).map((r) => {
      const now = list.find((x) => x.index === r.index + words[i]!);
      return now ? { ...now, index: r.index, ...local(r) } : r;
    });
  return items.map((item, at) => {
    const i = at - index;
    if (i < 0 || i >= sizes.length) return item;
    const next = { ...item };
    if (i === 0) next.together = { ...item.together!, ...typing };
    if (hintedWords) {
      next.hintedWords = mine(hintedWords, i);
      next.hintsUsed = next.hintedWords.length;
    }
    if (meaningHints) next.meaningHints = mine(meaningHints, i);
    if (results) next.results = marks(results, item.results, i);
    if (firstResults) next.firstResults = marks(firstResults, item.firstResults, i);
    return next;
  });
}

/** Places inside an ayah are kept as they were. */
function local(r: WordResult): object {
  const { swappedWith, typed } = r as WordResult & { swappedWith?: number; typed?: number[] };
  return { ...(swappedWith === undefined ? {} : { swappedWith }), ...(typed ? { typed } : {}) };
}

/**
 * Take in the result of a group. Ayahs after the last one that was tried leave it: they are still to
 * be written, and nothing is said against them.
 */
export function applyCheck(
  items: readonly DraftAyahItem[],
  index: number,
  check: TogetherCheck,
  wordsOf: WordsOf,
): DraftAyahItem[] {
  const length = runLength(items, index);
  const missing = (item: DraftAyahItem): TogetherCheck['ayahs'][number] => ({
    typed: [],
    results: wordsOf(item.ayah).map((_, i) => ({ index: i, mark: 'wrong', reason: 'missing', source: 'auto' })),
    extraWords: [],
    again: 0,
    weakJoin: false,
  });
  let last = index;
  const out = items.map((item, at) => {
    const i = at - index;
    if (i < 0 || i >= length) return item;
    // One that was tried at an earlier check stays part of the group.
    const went = check.ayahs[i] ?? (item.firstResults ? missing(item) : null);
    if (!went) return item;
    last = at;
    return {
      ...item,
      typedWords: went.typed.length > 0 ? went.typed : [{ keys: [] }],
      skipped: went.typed.length === 0,
      results: went.results,
      extraWords: went.extraWords,
      again: went.again,
      ...(item.firstResults
        ? {}
        : {
            firstResults: went.results,
            firstExtraCount: went.extraWords.length + went.again,
            weakJoin: went.weakJoin,
          }),
    };
  });
  if (last === index) {
    // Only one ayah was written: it goes on as a single one.
    const { activeWord, activePart, guidedWrongWords } = out[index]!.together!;
    out[index] = { ...out[index]!, together: undefined, activeWord, activePart, guidedWrongWords };
    return out;
  }
  out[index] = { ...out[index]!, together: { ...out[index]!.together!, to: out[last]!.ayah } };
  return out;
}

/** Back to the writing after a check. Ayahs of the group that were not tried yet belong to it again. */
export function reopenRun(items: readonly DraftAyahItem[], index: number): DraftAyahItem[] {
  const lead = items[index]!;
  if (!lead.together) return [...items];
  const whole = items.findIndex((i) => i.ayah === lead.together!.whole);
  let end = index + runLength(items, index) - 1;
  while (end < whole && isFree(items[end + 1]!) && filled(items[end + 1]!).length === 0 && !items[end + 1]!.together?.typedWords.some((w) => w.keys.length > 0)) end += 1;
  return items.map((item, i) =>
    i === index
      ? { ...item, together: { ...item.together!, to: items[end]!.ayah } }
      : i > index && i <= end && item.together
        ? { ...item, together: undefined }
        : item
  );
}
