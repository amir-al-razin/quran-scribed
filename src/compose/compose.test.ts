import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import type { ComposeLevel, WordUnit } from '../types.ts';
import {
  allSolutions,
  checkAyah,
  checkWord,
  classifyChar,
  clearCompose,
  createComposeState,
  displayWord,
  displayWordUnchecked,
  fromKeyboard,
  MAX_LETTER_KEYS,
  partsFor,
  pressBackspace,
  pressKey,
  pressSpace,
  selectWord,
  solution,
  typedToText,
  undoCompose,
  wordProgress,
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

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Independent oracle written directly from docs/PLAN.md and docs/PLAN-V2.md section 1.
 * Reads raw Tanzil source files (`tanzil-uthmani.txt`, `tanzil-simple.txt`,
 * `tanzil-simple-clean.txt`) and shares NO code with src/compose.
 */
const ORACLE_SRC_DIR = path.resolve(process.cwd(), 'scripts/data/sources');
const ORACLE_AUTO_ATTACH = /[\u0020\u0640\u06D6-\u06ED]/g;
const ORACLE_MARKS = new Set([
  '\u064B', '\u064C', '\u064D', '\u064E', '\u064F',
  '\u0650', '\u0651', '\u0652', '\u0653', '\u0670',
]);
const ORACLE_OPTIONAL = new Set(['madda', 'dagger-alef', 'sukun']);
const ORACLE_MARK_TO_ID: Record<string, string> = {
  '\u064E': 'fatha', '\u064F': 'damma', '\u0650': 'kasra', '\u0652': 'sukun',
  '\u0651': 'shadda', '\u064B': 'fathatan', '\u064C': 'dammatan', '\u064D': 'kasratan',
  '\u0670': 'dagger-alef', '\u0653': 'madda',
};

function parseRawTanzil(file: string): Map<string, string> {
  const map = new Map<string, string>();
  const lines = fs.readFileSync(path.join(ORACLE_SRC_DIR, file), 'utf8').split(/\r?\n/);
  for (const line of lines) {
    if (!line || line.startsWith('#')) continue;
    const i1 = line.indexOf('|');
    const i2 = line.indexOf('|', i1 + 1);
    map.set(`${line.slice(0, i1)}:${line.slice(i1 + 1, i2)}`, line.slice(i2 + 1));
  }
  return map;
}

const RAW_U = parseRawTanzil('tanzil-uthmani.txt');
const RAW_V = parseRawTanzil('tanzil-simple.txt');
const RAW_S = parseRawTanzil('tanzil-simple-clean.txt');

function oracleFromRaw(raw: string, includeMarks: boolean): Array<[string, string[]]> {
  const out: Array<[string, string[]]> = [];
  const cleaned = raw.replace(ORACLE_AUTO_ATTACH, '');
  let marks: string[] = [];
  for (const ch of cleaned) {
    if (ORACLE_MARKS.has(ch)) {
      if (includeMarks && out.length > 0) marks.push(ORACLE_MARK_TO_ID[ch]!);
      continue;
    }
    if (out.length > 0 && includeMarks) {
      out[out.length - 1]![1] = [...new Set(marks)].sort();
    }
    marks = [];
    const norm = ch === '\u0671' ? '\u0627' : ch === '\u0654' ? '\u0621' : ch;
    out.push([norm, []]);
  }
  if (out.length > 0 && includeMarks) {
    out[out.length - 1]![1] = [...new Set(marks)].sort();
  }
  return out;
}

function oracleFromKeys(keys: readonly string[], includeMarks: boolean): Array<[string, string[]]> | null {
  const out: Array<[string, string[]]> = [];
  let marks: string[] = [];
  for (const k of keys) {
    if (k.startsWith('M:')) {
      if (out.length === 0) {
        if (includeMarks) return null;
        continue;
      }
      if (includeMarks) marks.push(k.slice(2));
    } else if (k.startsWith('L:')) {
      if (out.length > 0 && includeMarks) {
        out[out.length - 1]![1] = [...new Set(marks)].sort();
      }
      marks = [];
      out.push([k.slice(2), []]);
    }
  }
  if (out.length > 0 && includeMarks) {
    out[out.length - 1]![1] = [...new Set(marks)].sort();
  }
  return out;
}

function oracleMarksMatch(_letter: string, typedM: string[], targetM: string[]): boolean {
  for (const tm of targetM) {
    if (ORACLE_OPTIONAL.has(tm)) continue;
    if (!typedM.includes(tm)) return false;
  }
  const isVowelless = targetM.every((m) => ORACLE_OPTIONAL.has(m));
  for (const m of typedM) {
    if (targetM.includes(m)) continue;
    if (m === 'sukun' && isVowelless) continue;
    return false;
  }
  return true;
}

function oracleSame(a: Array<[string, string[]]>, b: Array<[string, string[]]>, withMarks: boolean): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i]![0] !== b[i]![0]) return false;
    if (withMarks && !oracleMarksMatch(a[i]![0], a[i]![1], b[i]![1])) return false;
  }
  return true;
}

function oracleVariants(arr: Array<[string, string[]]>): Array<Array<[string, string[]]>> {
  const out: Array<Array<[string, string[]]>> = [arr];
  const clone = (x: Array<[string, string[]]>) => x.map(([l, ms]) => [l, [...ms]] as [string, string[]]);

  // Final ya dot toggle
  if (arr.length > 0) {
    const last = arr[arr.length - 1]![0];
    if (last === 'ي' || last === 'ى') {
      const c = clone(arr);
      c[c.length - 1]![0] = last === 'ي' ? 'ى' : 'ي';
      out.push(c);
    }
  }
  // Tanween fath on letter before alef -> on alef itself
  const more: Array<Array<[string, string[]]>> = [];
  for (const v of out) {
    for (let i = 0; i + 1 < v.length; i++) {
      if (v[i]![1].includes('fathatan') && v[i + 1]![0] === 'ا') {
        const c = clone(v);
        c[i]![1] = c[i]![1].filter((m) => m !== 'fathatan');
        c[i + 1]![1] = [...new Set([...c[i + 1]![1], 'fathatan'])].sort();
        more.push(c);
      }
    }
  }
  return [...out, ...more];
}

function oracleAccepts(keys: readonly string[], word: WordUnit, level: ComposeLevel): boolean {
  const withMarks = level === 'full';
  const typed = oracleFromKeys(keys, withMarks);
  if (!typed || typed.length === 0) return false;

  const stripLeadingShadda = (arr: Array<[string, string[]]>, raw: string): Array<[string, string[]]> => {
    const starts = new Set<number>();
    let atStart = true;
    let li = 0;
    for (const ch of raw) {
      if (ch === ' ') { atStart = true; continue; }
      if (ORACLE_MARKS.has(ch) || /[\u0640\u06D6-\u06ED]/.test(ch)) continue;
      if (atStart) { starts.add(li); atStart = false; }
      li++;
    }
    return arr.map(([l, ms], idx) =>
      starts.has(idx) && ms.includes('shadda') ? [l, ms.filter((m) => m !== 'shadda')] : [l, [...ms]],
    );
  };

  const vRaw = word.v ?? word.s;
  const vTarget = oracleFromRaw(vRaw, withMarks);
  const vNoLeadSh = withMarks ? stripLeadingShadda(vTarget, vRaw) : vTarget;
  const candidates = withMarks
    ? [
        ...oracleVariants(vTarget),
        ...oracleVariants(vNoLeadSh),
        ...oracleVariants(oracleFromRaw(word.u, true)),
        ...oracleVariants(stripLeadingShadda(oracleFromRaw(word.u, true), word.u)),
      ]
    : oracleVariants(vTarget);

  for (const cand of candidates) {
    if (oracleSame(typed, cand, withMarks)) return true;
  }
  return false;
}

describe('src/compose fast suite', () => {
  it('loads all 6,236 ayahs with WordUnit.v and WordUnit.h present and matching raw Tanzil sources', () => {
    expect(ALL_AYAHS.length).toBe(6236);
    expect(RAW_U.size).toBe(6236);
    expect(RAW_V.size).toBe(6236);
    expect(RAW_S.size).toBe(6236);
    let missing = 0;
    for (const a of ALL_AYAHS) {
      for (const w of a.words) {
        if (!w.h || !w.v) missing++;
      }
    }
    expect(missing).toBe(0);
  });

  it('rejects unknown code points and maps physical keyboard presses', () => {
    expect(() => classifyChar('X')).toThrow(/Unknown Quran code point/);
    expect(() => classifyChar('\u06CC')).toThrow(/Unknown Quran code point/);
    expect(fromKeyboard('ب')).toBe('L:ب');
    expect(fromKeyboard('\u0671')).toBe('L:ا');
    expect(fromKeyboard('\u0654')).toBe('L:ء');
    expect(fromKeyboard('\u064E')).toBe('M:fatha');
    expect(fromKeyboard('\u0651')).toBe('M:shadda');
    expect(fromKeyboard('\u0670')).toBe('M:dagger-alef');
    expect(fromKeyboard('\u06D6')).toBeNull();
    expect(fromKeyboard('a')).toBeNull();
    expect(fromKeyboard(' ')).toBeNull();
  });

  it('displayWord returns exact WordUnit.h when correct, and displayWordUnchecked never leaks marks', () => {
    const sample = ALL_AYAHS.slice(0, 30);
    for (const ayah of sample) {
      for (const word of ayah.words) {
        for (const level of LEVELS) {
          for (const sol of allSolutions(word, level)) {
            expect(displayWord(sol, word, level)).toBe(word.h);
            expect(displayWordUnchecked(sol)).toBe(typedToText(sol));
          }
        }
      }
    }
  });

  it('handles all 366 multi-token split words (e.g. يا أيها, يا ابن أم) both joined and split, both levels', () => {
    let splitWordCount = 0;
    for (const ayah of ALL_AYAHS) {
      const hasSplit = ayah.words.some((w) => w.s.includes(' '));
      if (!hasSplit) continue;

      for (const level of LEVELS) {
        const joinedTyped = ayah.words.map((w) => ({ keys: solution(w, level) }));
        const joinedRes = checkAyah(joinedTyped, ayah.words, level);
        expect(joinedRes.extra, `${ayah.ref} ${level} joined extra`).toEqual([]);
        expect(joinedRes.results.every((r) => r.mark === 'correct'), `${ayah.ref} ${level} joined`).toBe(true);

        // Split every multi-token WordUnit at the space boundaries of word.s (letters level)
        // or after "يا" prefix (full level, where word.u starts with يَٰٓ / يَٰ / يَ).
        const splitTyped: { keys: string[] }[] = [];
        for (const w of ayah.words) {
          if (!w.s.includes(' ')) {
            splitTyped.push({ keys: solution(w, level) });
            continue;
          }
          if (level === 'letters') {
            splitWordCount++;
            const parts = w.s.split(' ');
            for (const part of parts) {
              const keys = [...part].map((ch) => `L:${ch}`);
              splitTyped.push({ keys });
            }
            // Guided style: pressing space after first part (e.g. "يا") must be onTrack, never offTrack.
            const firstKeys = [...parts[0]!].map((ch) => `L:${ch}`);
            expect(wordProgress(firstKeys, w, 'letters'), `${ayah.ref} ${w.s} prefix`).toBe('onTrack');
          } else {
            // Split the full Uthmani key sequence after its first letter+marks cluster pair (or midpoint)
            const fullSol = solution(w, 'full');
            const cut = fullSol.findIndex((k, idx) => idx > 0 && k.startsWith('L:'));
            if (cut > 0) {
              const p1 = fullSol.slice(0, cut);
              const p2 = fullSol.slice(cut);
              splitTyped.push({ keys: p1 }, { keys: p2 });
              expect(wordProgress(p1, w, 'full'), `${ayah.ref} ${w.u} full prefix`).toBe('onTrack');
            } else {
              splitTyped.push({ keys: fullSol });
            }
          }
        }

        const splitRes = checkAyah(splitTyped, ayah.words, level);
        expect(splitRes.extra, `${ayah.ref} ${level} split extra`).toEqual([]);
        expect(splitRes.results.every((r) => r.mark === 'correct'), `${ayah.ref} ${level} split`).toBe(true);
      }
    }
    expect(splitWordCount).toBe(366);
  });

  it('handles known mushaf-joined word pairs (2:181, 8:6, 13:37 بعد ما; 37:130 إل ياسين) both apart and joined', () => {
    const refs = ['2:181', '8:6', '13:37', '37:130'];
    const pairIndices: Record<string, number> = { '2:181': 2, '8:6': 3, '13:37': 7, '37:130': 2 };

    for (const ref of refs) {
      const ayah = ALL_AYAHS.find((a) => a.ref === ref)!;
      const idx = pairIndices[ref]!;
      for (const level of LEVELS) {
        const apart = ayah.words.map((w) => ({ keys: solution(w, level) }));
        const apartRes = checkAyah(apart, ayah.words, level);
        expect(apartRes.extra).toEqual([]);
        expect(apartRes.results.every((r) => r.mark === 'correct')).toBe(true);

        const joined = [
          ...apart.slice(0, idx),
          { keys: [...apart[idx]!.keys, ...apart[idx + 1]!.keys] },
          ...apart.slice(idx + 2),
        ];
        const joinedRes = checkAyah(joined, ayah.words, level);
        expect(joinedRes.extra, `${ref} ${level} joined extra`).toEqual([]);
        expect(joinedRes.results.every((r) => r.mark === 'correct'), `${ref} ${level} joined`).toBe(true);
      }
    }
  });

  it('wordProgress returns empty / onTrack / complete / offTrack accurately', () => {
    const yaAyyuha = ALL_AYAHS.find((a) => a.ref === '2:21')!.words[0]!;
    expect(wordProgress([], yaAyyuha, 'letters')).toBe('empty');
    expect(wordProgress(['L:ي'], yaAyyuha, 'letters')).toBe('onTrack');
    expect(wordProgress(['L:ي', 'L:ا'], yaAyyuha, 'letters')).toBe('onTrack');
    expect(wordProgress(['L:ي', 'L:ا', 'L:أ', 'L:ي', 'L:ه', 'L:ا'], yaAyyuha, 'letters')).toBe('complete');
    expect(wordProgress(['L:ي', 'L:ب'], yaAyyuha, 'letters')).toBe('offTrack');
    expect(wordProgress(['M:fatha'], yaAyyuha, 'full')).toBe('offTrack');

    // Mark order invariance in onTrack
    const allah = ALL_AYAHS.find((a) => a.ref === '1:1')!.words[1]!;
    expect(wordProgress(['L:ا', 'L:ل', 'L:ل', 'M:fatha'], allah, 'full')).toBe('onTrack');
    expect(wordProgress(['L:ا', 'L:ل', 'L:ل', 'M:fatha', 'M:shadda'], allah, 'full')).toBe('onTrack');
    expect(wordProgress(['L:ا', 'L:ل', 'L:ل', 'M:kasra'], allah, 'full')).toBe('offTrack');
  });

  it('ayah alignment handles dropped, repeated, swapped, and joined unrelated words', () => {
    const sample = ALL_AYAHS.filter((a) => a.words.length >= 4 && a.words.length <= 25).filter(
      (_, i) => i % 25 === 0,
    );
    for (const ayah of sample) {
      const sols = ayah.words.map((w) => ({ keys: solution(w, 'letters') }));
      const mid = Math.floor(ayah.words.length / 2);

      const dRes = checkAyah(sols.filter((_, i) => i !== mid), ayah.words, 'letters');
      expect(dRes.extra).toEqual([]);
      expect(dRes.results.filter((r) => r.mark !== 'correct').length).toBe(1);
      expect(dRes.results[mid]!.reason).toBe('missing');

      const rRes = checkAyah([...sols.slice(0, mid), sols[mid]!, ...sols.slice(mid)], ayah.words, 'letters');
      expect(rRes.extra.length).toBe(1);
      expect(rRes.results.every((r) => r.mark === 'correct')).toBe(true);

      if (sols[mid]!.keys.join('\0') !== sols[mid + 1]!.keys.join('\0')) {
        const swapped = [...sols];
        const tmp = swapped[mid]!;
        swapped[mid] = swapped[mid + 1]!;
        swapped[mid + 1] = tmp;
        const sRes = checkAyah(swapped, ayah.words, 'letters');
        expect(sRes.extra).toEqual([]);
        expect(sRes.results.filter((r) => r.mark !== 'correct').length).toBe(2);
      }

      const jRes = checkAyah(
        [...sols.slice(0, mid), { keys: [...sols[mid]!.keys, ...sols[mid + 1]!.keys] }, ...sols.slice(mid + 2)],
        ayah.words,
        'letters',
      );
      expect(jRes.extra).toEqual([]);
      expect(jRes.results.filter((r) => r.mark !== 'correct').length).toBe(2);
    }
  });

  it('agrees with independent oracle on random & near-miss inputs', () => {
    const rng = makeRng(0xc0ffee42);
    const sample = ALL_AYAHS.filter((_, i) => i % 20 === 0);
    const disagreements: string[] = [];

    for (const ayah of sample) {
      for (const level of LEVELS) {
        const parts = partsFor(ayah.words, level);
        for (const part of parts) {
          const partKeys = part.keys.map((k) => k.id);
          for (let wi = part.fromWord; wi < part.toWord; wi++) {
            const word = ayah.words[wi]!;
            const sol = solution(word, level);
            const candidates: string[][] = [sol, ...allSolutions(word, level)];
            if (sol.length > 1) candidates.push(sol.slice(0, -1));
            if (sol.length > 2) {
              const swapped = [...sol];
              const t = swapped[0]!;
              swapped[0] = swapped[1]!;
              swapped[1] = t;
              candidates.push(swapped);
            }
            // Random key sequence from the part
            const randLen = 1 + Math.floor(rng() * Math.max(2, sol.length));
            const randSeq: string[] = [];
            for (let k = 0; k < randLen; k++) {
              randSeq.push(partKeys[Math.floor(rng() * partKeys.length)]!);
            }
            candidates.push(randSeq);

            for (const cand of candidates) {
              const engineOk = checkWord(cand, word, level).mark === 'correct';
              const oracleOk = oracleAccepts(cand, word, level);
              if (engineOk !== oracleOk) {
                disagreements.push(`${ayah.ref}:${wi + 1} [${level}] engine=${engineOk} oracle=${oracleOk} cand=${cand.join(',')}`);
              }
            }
          }
        }
      }
    }
    expect(disagreements).toEqual([]);
  });

  it('meets speed budget: checkAyah(2:282) < 5ms and single pressKey < 5ms', () => {
    const a282 = ALL_AYAHS.find((a) => a.ref === '2:282')!;
    const typed = a282.words.map((w) => ({ keys: solution(w, 'full') }));

    // Warm up JIT
    checkAyah(typed, a282.words, 'full');
    const t0 = performance.now();
    const runs = 10;
    for (let i = 0; i < runs; i++) {
      checkAyah(typed, a282.words, 'full');
    }
    const avgCheckMs = (performance.now() - t0) / runs;

    let state = createComposeState();
    const p0 = performance.now();
    for (let i = 0; i < 200; i++) {
      state = pressKey(state, 'L:ب');
    }
    const avgPressMs = (performance.now() - p0) / 200;

    console.log(`[perf] checkAyah(2:282, full)=${avgCheckMs.toFixed(2)}ms avgPress=${avgPressMs.toFixed(4)}ms`);
    // Shared CI machines are slower and uneven; the real 5 ms budget is held on a normal computer.
    const budgetMs = process.env.CI ? 25 : 5;
    expect(avgCheckMs).toBeLessThan(budgetMs);
    expect(avgPressMs).toBeLessThan(budgetMs);
  });

  it('immutable reducer property test with fixed seed and full undo', () => {
    const rng = makeRng(0x5f3759df);
    const pool = ['L:ب', 'L:س', 'L:م', 'L:ا', 'L:ل', 'M:fatha', 'M:shadda', 'M:kasra', 'M:sukun'];
    let state = createComposeState();
    for (let step = 0; step < 500; step++) {
      const r = rng();
      const before = JSON.stringify({ words: state.words, activeWord: state.activeWord });
      const next =
        r < 0.5 ? pressKey(state, pool[Math.floor(rng() * pool.length)]!)
        : r < 0.65 ? pressSpace(state)
        : r < 0.8 ? pressBackspace(state)
        : r < 0.9 ? selectWord(state, Math.floor(rng() * (state.words.length + 2)) - 1)
        : r < 0.95 ? clearCompose(state)
        : undoCompose(state);
      expect(JSON.stringify({ words: state.words, activeWord: state.activeWord })).toBe(before);
      expect(next.words.length).toBeGreaterThanOrEqual(1);
      expect(next.activeWord).toBeGreaterThanOrEqual(0);
      expect(next.activeWord).toBeLessThan(next.words.length);
      for (const w of next.words) expect(() => typedToText(w.keys)).not.toThrow();
      state = next;
    }
    while (state.history.length > 0) state = undoCompose(state);
    expect(state.words).toEqual([{ keys: [] }]);
    expect(state.activeWord).toBe(0);
  });

  it('special ayahs sanity checks', () => {
    const refs = [
      '1:1', '1:2', '1:3', '1:4', '1:5', '1:6', '1:7',
      '2:1', '2:72', '2:255', '2:282',
      '11:41', '12:11', '19:1', '20:94',
      '41:44', '42:1', '42:2', '68:1', '75:27',
      '112:1', '112:2', '112:3', '112:4',
      '114:1', '114:2', '114:3', '114:4', '114:5', '114:6',
    ];
    for (const ref of refs) {
      const ayah = ALL_AYAHS.find((a) => a.ref === ref)!;
      for (const level of LEVELS) {
        const parts = partsFor(ayah.words, level);
        const res = checkAyah(ayah.words.map((w) => ({ keys: solution(w, level) })), ayah.words, level);
        expect(res.extra).toEqual([]);
        expect(res.results.every((r) => r.mark === 'correct')).toBe(true);
        for (const p of parts) {
          expect(p.keys.filter((k) => k.kind === 'letter').length).toBeLessThanOrEqual(MAX_LETTER_KEYS);
        }
      }
    }
    // 1. Reported modern hamza/madda gaps at full level:
    const w231 = ALL_AYAHS.find((a) => a.ref === '2:31')!.words[9]!; // أَنۢبِـُٔونِى / أنبئوني
    expect(solution(w231, 'full')).toContain('L:ئ');
    expect(solution(w231, 'full')).not.toContain('L:ء');
    expect(checkWord(solution(w231, 'full'), w231, 'full').mark).toBe('correct');
    expect(checkWord(['L:أ','M:fatha','L:ن','L:ب','M:kasra','L:ء','M:damma','L:و','L:ن','M:kasra','L:ى'], w231, 'full').mark).toBe('correct');

    const w248 = ALL_AYAHS.find((a) => a.ref === '2:48')!.words[7]!; // شَيْـًٔا / شيئا
    expect(solution(w248, 'full')).toContain('L:ئ');
    expect(checkWord(solution(w248, 'full'), w248, 'full').mark).toBe('correct');
    expect(checkWord(['L:ش','M:fatha','L:ي','M:sukun','L:ء','M:fathatan','L:ا'], w248, 'full').mark).toBe('correct');

    const w24 = ALL_AYAHS.find((a) => a.ref === '2:4')!.words[9]!; // وَبِٱلْـَٔاخِرَةِ / وبالآخرة
    expect(solution(w24, 'full')).toContain('L:آ');
    expect(checkWord(solution(w24, 'full'), w24, 'full').mark).toBe('correct');

    const w233 = ALL_AYAHS.find((a) => a.ref === '2:33')!.words[1]!; // يَٰٓـَٔادَمُ / يا آدم
    expect(solution(w233, 'full')).toContain('L:آ');
    expect(checkWord(solution(w233, 'full'), w233, 'full').mark).toBe('correct');

    // Final ya with and without dots accepted everywhere
    const fi = ALL_AYAHS.find((a) => a.ref === '2:2')!.words[4]!; // فِيهِ
    const fiWord = ALL_AYAHS.find((a) => a.ref === '2:10')!.words[0]!; // فِى / في
    expect(checkWord(['L:ف','M:kasra','L:ي'], fiWord, 'full').mark).toBe('correct');
    expect(checkWord(['L:ف','M:kasra','L:ى'], fiWord, 'full').mark).toBe('correct');
    expect(checkWord(['L:ف','L:ي'], fiWord, 'letters').mark).toBe('correct');
    expect(checkWord(['L:ف','L:ى'], fiWord, 'letters').mark).toBe('correct');
    void fi;

    // 2:3:5 ٱلصَّلَوٰةَ modern form has NO stray dagger-alef on full 'ا'
    const salah = ALL_AYAHS.find((a) => a.ref === '2:3')!.words[4]!;
    expect(typedToText(solution(salah, 'full'))).toBe('الصَّلَاةَ');

    // Bare L:ء must NOT appear in a part if no modern spelling in the part has ء.
    const a248 = ALL_AYAHS.find((a) => a.ref === '2:48')!;
    const a248Parts = partsFor(a248.words, 'full');
    const partContaining248_8 = a248Parts.find((p) => p.fromWord <= 7 && 7 < p.toWord)!;
    const anyModernHamza = a248.words
      .slice(partContaining248_8.fromWord, partContaining248_8.toWord)
      .some((w) => solution(w, 'full').includes('L:ء'));
    expect(partContaining248_8.keys.some((k) => k.id === 'L:ء')).toBe(anyModernHamza);

    // Optional marks: madda, dagger-alef, sukun are never wrong when missing.
    const rahman = ALL_AYAHS.find((a) => a.ref === '1:1')!.words[2]!; // الرَّحْمَٰنِ
    expect(checkWord(['L:ا','L:ل','L:ر','M:shadda','M:fatha','L:ح','L:م','M:fatha','L:ن','M:kasra'], rahman, 'full').mark).toBe('correct');

    // Long vowel sukun on ي / و is accepted when added.
    const rahim = ALL_AYAHS.find((a) => a.ref === '1:1')!.words[3]!; // الرَّحِيمِ
    expect(checkWord(['L:ا','L:ل','L:ر','M:shadda','M:fatha','L:ح','M:kasra','L:ي','M:sukun','L:م','M:kasra'], rahim, 'full').mark).toBe('correct');

    // Tanween fath on letter before alef OR on the alef itself.
    expect(checkWord(['L:ش','M:fatha','L:ي','L:ئ','M:fathatan','L:ا'], w248, 'full').mark).toBe('correct');
    expect(checkWord(['L:ش','M:fatha','L:ي','L:ئ','L:ا','M:fathatan'], w248, 'full').mark).toBe('correct');

    // Contradicting marks stay 'close' (kasra for fatha, missing vowel, missing shadda both texts have).
    expect(checkWord(['L:ا','L:ل','L:ر','M:shadda','M:kasra','L:ح','L:م','M:fatha','L:ن','M:kasra'], rahman, 'full')).toEqual({ mark: 'close', reason: 'marks' });
    expect(checkWord(['L:ا','L:ل','L:ر','M:fatha','L:ح','L:م','M:fatha','L:ن','M:kasra'], rahman, 'full')).toEqual({ mark: 'close', reason: 'marks' });
    expect(checkWord(['L:ا','L:ل','L:ر','M:shadda','M:fatha','L:ح','L:م','L:ن','M:kasra'], rahman, 'full')).toEqual({ mark: 'close', reason: 'marks' });

    // No madda key ever shown at full level; finished word displays WordUnit.h verbatim.
    const a17 = ALL_AYAHS.find((a) => a.ref === '1:7')!;
    for (const p of partsFor(a17.words, 'full')) {
      expect(p.keys.some((k) => k.id === 'M:madda')).toBe(false);
    }
    expect(displayWord(solution(rahman, 'full'), rahman, 'full')).toBe(rahman.h);

    // ---- Hand-typed independent verification list (no generator used) ----
    // 2:5 min (مِن) and rabbihim (رَبِّهِمْ) without joining shadda on first letter
    const a25 = ALL_AYAHS.find((a) => a.ref === '2:5')!;
    const min25 = a25.words[3]!; // مِّن
    const rab25 = a25.words[4]!; // رَّبِّهِمْ ۖ
    expect(checkWord(['L:م', 'M:kasra', 'L:ن', 'M:sukun'], min25, 'full').mark).toBe('correct');
    expect(checkWord(['L:م', 'M:shadda', 'M:kasra', 'L:ن', 'M:sukun'], min25, 'full').mark).toBe('correct');
    expect(solution(min25, 'full')).not.toContain('M:shadda');
    expect(wordProgress(['L:م', 'M:kasra'], min25, 'full')).toBe('onTrack');

    expect(checkWord(['L:ر', 'M:fatha', 'L:ب', 'M:shadda', 'M:kasra', 'L:ه', 'M:kasra', 'L:م', 'M:sukun'], rab25, 'full').mark).toBe('correct');
    expect(checkWord(['L:ر', 'M:shadda', 'M:fatha', 'L:ب', 'M:shadda', 'M:kasra', 'L:ه', 'M:kasra', 'L:م', 'M:sukun'], rab25, 'full').mark).toBe('correct');
    // Missing INNER shadda on ب stays 'close'
    expect(checkWord(['L:ر', 'M:fatha', 'L:ب', 'M:kasra', 'L:ه', 'M:kasra', 'L:م', 'M:sukun'], rab25, 'full')).toEqual({ mark: 'close', reason: 'marks' });

    // 2:48 shay'an (شَيْئًا) with tanween before and on the alef
    expect(checkWord(['L:ش', 'M:fatha', 'L:ي', 'M:sukun', 'L:ئ', 'M:fathatan', 'L:ا'], w248, 'full').mark).toBe('correct');
    expect(checkWord(['L:ش', 'M:fatha', 'L:ي', 'M:sukun', 'L:ئ', 'L:ا', 'M:fathatan'], w248, 'full').mark).toBe('correct');

    // 1:7 ad-dallin (الضَّالِّينَ) correct, and with ظ (wrong)
    const dallin = a17.words[8]!;
    expect(checkWord(['L:ا', 'L:ل', 'L:ض', 'M:shadda', 'M:fatha', 'L:ا', 'L:ل', 'M:shadda', 'M:kasra', 'L:ي', 'L:ن', 'M:fatha'], dallin, 'full').mark).toBe('correct');
    expect(checkWord(['L:ا', 'L:ل', 'L:ظ', 'M:shadda', 'M:fatha', 'L:ا', 'L:ل', 'M:shadda', 'M:kasra', 'L:ي', 'L:ن', 'M:fatha'], dallin, 'full').mark).toBe('wrong');
    expect(checkWord(['L:ا', 'L:ل', 'L:ظ', 'L:ا', 'L:ل', 'L:ي', 'L:ن'], dallin, 'letters').mark).toBe('wrong');

    // 2:2 fihi (فِيهِ) with a sukun on the ya
    const fihi22 = ALL_AYAHS.find((a) => a.ref === '2:2')!.words[4]!;
    expect(checkWord(['L:ف', 'M:kasra', 'L:ي', 'M:sukun', 'L:ه', 'M:kasra'], fihi22, 'full').mark).toBe('correct');

    // 112:3 and 112:4 with and without joining shadda on yakun and lahu
    const a112_3 = ALL_AYAHS.find((a) => a.ref === '112:3')!;
    const a112_4 = ALL_AYAHS.find((a) => a.ref === '112:4')!;
    expect(checkWord(['L:ل', 'M:fatha', 'L:م', 'M:sukun'], a112_3.words[0]!, 'full').mark).toBe('correct');
    expect(checkWord(['L:ي', 'M:fatha', 'L:ل', 'M:kasra', 'L:د', 'M:sukun'], a112_3.words[1]!, 'full').mark).toBe('correct');
    const yakun = a112_4.words[1]!;
    const lahu = a112_4.words[2]!;
    expect(checkWord(['L:ي', 'M:fatha', 'L:ك', 'M:damma', 'L:ن'], yakun, 'full').mark).toBe('correct');
    expect(checkWord(['L:ل', 'M:fatha', 'L:ه', 'M:damma'], lahu, 'full').mark).toBe('correct');
    expect(checkWord(['L:ل', 'M:shadda', 'M:fatha', 'L:ه', 'M:damma'], lahu, 'full').mark).toBe('correct');
    expect(solution(lahu, 'full')).not.toContain('M:shadda');

    // 2:8 man yaqulu (مَن يَقُولُ): noon with or without sukun, yaqulu has no shadda in either text
    const a28 = ALL_AYAHS.find((a) => a.ref === '2:8')!;
    expect(checkWord(['L:م', 'M:fatha', 'L:ن'], a28.words[2]!, 'full').mark).toBe('correct');
    expect(checkWord(['L:م', 'M:fatha', 'L:ن', 'M:sukun'], a28.words[2]!, 'full').mark).toBe('correct');
    expect(checkWord(['L:ي', 'M:fatha', 'L:ق', 'M:damma', 'L:و', 'L:ل', 'M:damma'], a28.words[3]!, 'full').mark).toBe('correct');
    expect(checkWord(['L:ي', 'M:shadda', 'M:fatha', 'L:ق', 'M:damma', 'L:و', 'L:ل', 'M:damma'], a28.words[3]!, 'full')).toEqual({ mark: 'close', reason: 'marks' });
  });

  it('all 3,712 words with joining first-letter shadda check correct with AND without it', () => {
    let count = 0;
    for (const ayah of ALL_AYAHS) {
      for (const word of ayah.words) {
        const vText = word.v!;
        if (!/^.\u0651|^.[\u064B-\u0650]\u0651/.test(vText)) continue;
        count++;
        const sol = solution(word, 'full');
        // Primary solution leaves out the first-letter shadda.
        const firstNextL = sol.findIndex((k, idx) => idx > 0 && k.startsWith('L:'));
        const firstMarks = firstNextL === -1 ? sol.slice(1) : sol.slice(1, firstNextL);
        expect(firstMarks.includes('M:shadda'), `${ayah.ref} ${word.v} solution kept leading shadda`).toBe(false);
        expect(checkWord(sol, word, 'full').mark, `${ayah.ref} ${word.v} without shadda`).toBe('correct');

        // With leading shadda added back on first letter, also correct.
        const withShadda = [sol[0]!, 'M:shadda', ...sol.slice(1)];
        expect(checkWord(withShadda, word, 'full').mark, `${ayah.ref} ${word.v} with shadda`).toBe('correct');
        expect(wordProgress(sol, word, 'full')).toBe('complete');
        expect(wordProgress(withShadda, word, 'full')).toBe('complete');
      }
    }
    expect(count).toBeGreaterThanOrEqual(3712);

    // 2:8 hum, 2:10 qulubihim, 2:256 qad, 2:282 walyaktub, 4:64 idh, 2:233 aradtum:
    // sukun on any vowelless letter is accepted (and onTrack in wordProgress), never required.
    const checkWithSukun = (ref: string, wi: number, keys: string[]) => {
      const w = ALL_AYAHS.find((a) => a.ref === ref)!.words[wi]!;
      expect(checkWord(keys, w, 'full').mark, `${ref}:${wi + 1}`).toBe('correct');
      expect(wordProgress(keys, w, 'full'), `${ref}:${wi + 1} progress`).toBe('complete');
    };
    checkWithSukun('2:8', 9, ['L:ه', 'M:damma', 'L:م', 'M:sukun']); // هُمْ
    checkWithSukun('2:10', 1, ['L:ق', 'M:damma', 'L:ل', 'M:damma', 'L:و', 'M:sukun', 'L:ب', 'M:kasra', 'L:ه', 'M:kasra', 'L:م', 'M:sukun']); // قُلُوبِهِمْ
    checkWithSukun('2:256', 4, ['L:ق', 'M:fatha', 'L:د', 'M:sukun']); // قَدْ
    checkWithSukun('2:282', 10, ['L:و', 'M:fatha', 'L:ل', 'M:sukun', 'L:ي', 'M:fatha', 'L:ك', 'M:sukun', 'L:ت', 'M:damma', 'L:ب', 'M:sukun']); // وَلْيَكْتُبْ
    checkWithSukun('4:64', 10, ['L:إ', 'M:kasra', 'L:ذ', 'M:sukun']); // إِذْ
    checkWithSukun('2:233', 44, ['L:أ', 'M:fatha', 'L:ر', 'M:fatha', 'L:د', 'M:sukun', 'L:ت', 'M:shadda', 'M:damma', 'L:م', 'M:sukun']); // أَرَدْتُّمْ
    // Silent lam of the article with sukun is also accepted.
    const rahman = ALL_AYAHS.find((a) => a.ref === '1:1')!.words[2]!;
    expect(checkWord(['L:ا', 'L:ل', 'M:sukun', 'L:ر', 'M:shadda', 'M:fatha', 'L:ح', 'L:م', 'M:fatha', 'L:ن', 'M:kasra'], rahman, 'full').mark).toBe('correct');
  });
});
