import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { WordUnit } from '../types.ts';
import {
  checkAyah,
  checkWord,
  clustersToKeys,
  describeWordDifference,
  evaluateLettersAnswer,
  matchWordSlots,
  parseClusters,
  partsFor,
  solution,
  splitDisplayWordClusters,
  textToClusters,
  wordProgress,
  wordSlots,
  wroteSmallAlifInFull,
} from './index.ts';

const DIR = resolve(process.cwd(), 'public/data/ayahs');
const SURAHS = readdirSync(DIR)
  .sort()
  .map((f) => JSON.parse(readFileSync(resolve(DIR, f), 'utf8')) as WordUnit[][]);
const ayah = (surah: number, n: number): WordUnit[] => SURAHS[surah - 1]![n - 1]!;
/** Every different word of the Quran, once. */
const WORDS: WordUnit[] = [
  ...new Map(SURAHS.flat(2).map((w) => [`${w.u}|${w.v}`, w])).values(),
];

const keys = (text: string): string[] => clustersToKeys(textToClusters(text, true));
const letters = (text: string, w: WordUnit) => checkWord(keys(text), w, 'letters').mark;
const full = (text: string, w: WordUnit) => checkWord(keys(text), w, 'full').mark;

const [rahman, dhalika, salah, ulaika, ala, ilah, hadha, samawat, allah, malik] = [
  ayah(1, 1)[2]!, ayah(2, 2)[0]!, ayah(2, 3)[4]!, ayah(2, 5)[0]!, ayah(2, 5)[1]!, ayah(2, 163)[1]!, ayah(2, 25)[19]!,
  ayah(2, 33)[14]!, ayah(1, 1)[1]!, ayah(1, 4)[0]!,
];

describe('a full alif typed for a small one', () => {
  it('letters: is right, exactly as leaving it out is', () => {
    const cases: Array<[WordUnit, string[]]> = [
      [rahman, ['الرحمان', 'الرحمن']],
      [dhalika, ['ذالك', 'ذلك']],
      [ulaika, ['أولائك', 'أولئك']],
      [hadha, ['هاذا', 'هذا']],
      [ilah, ['إلاه', 'إله']],
      [salah, ['الصلاة', 'الصلوة']],
      [malik, ['مالك', 'ملك']],
      // Each small alif by itself.
      [samawat, ['السماوات', 'السموات', 'السماوت', 'السموت']],
      [ala, ['على']],
    ];
    for (const [w, forms] of cases) {
      for (const f of forms) {
        expect(checkWord(keys(f), w, 'letters'), f).toEqual({ mark: 'correct' });
        expect(wordProgress(keys(f), w, 'letters'), f).toBe('complete');
      }
    }
  });

  it('never stands beside a silent ya or waw, which is the long "a" already', () => {
    for (const [w, texts] of [
      [ala, ['علاى', 'علىا', 'علاي', 'علا', 'عليا']],
      [salah, ['الصلواة', 'الصلاوة']],
      [ayah(2, 275)[2]!, ['الربواا', 'الرباوا']],
      // "My guidance" (2:38) is another word.
      [ayah(7, 30)[1]!, ['هداى', 'هدىا']],
    ] as Array<[WordUnit, string[]]>) {
      for (const text of texts) expect(letters(text, w), `${w.u} ${text}`).toBe('wrong');
    }
    for (const [w, text] of [
      [ala, 'عَلَاى'], [ala, 'عَلَىا'], [salah, 'الصَّلَواةَ'], [salah, 'الصَّلَاوةَ'],
    ] as const) {
      expect(full(text, w), text).toBe('wrong');
    }
    expect(full('عَلٰى', ala)).toBe('correct');
    expect(wordProgress(keys('علا'), ala, 'letters')).toBe('offTrack');
  });

  it('letters: everything else stays as strict as it was', () => {
    for (const [w, text] of [
      [allah, 'اللاه'], [dhalika, 'ذلاك'], [dhalika, 'ذالاك'], [dhalika, 'ذاالك'],
      [dhalika, 'ذألك'], [dhalika, 'ذالل'], [hadha, 'هاذ'], [rahman, 'الراحمن'], [ilah, 'إلا'],
      [ayah(2, 53)[2]!, 'موسا'], [ayah(2, 71)[17]!, 'الآان'],
    ] as Array<[WordUnit, string]>) {
      expect(letters(text, w), `${w.u} ${text}`).toBe('wrong');
    }
    // Another slip is judged as it is without the alif.
    expect(letters('اولئك', ulaika)).toBe('close');
    expect(letters('اولائك', ulaika)).toBe('close');
    expect(describeWordDifference(keys('اولائك'), ulaika, 'letters')).toMatchObject({
      message: 'Needs hamza above the alif',
      highlightIndex: 0,
    });
  });

  it('guided style stays on track while it is typed, and a word stopped at that alif is a mistake', () => {
    for (const [w, text] of [[dhalika, 'ذالك'], [hadha, 'هاذا'], [ulaika, 'أولائك']] as const) {
      const all = keys(text);
      for (let n = 1; n < all.length; n++) {
        expect(wordProgress(all.slice(0, n), w, 'letters'), `${text} ${n}`).toBe('onTrack');
      }
    }
    // Unfinished, as "هذ" is.
    expect(wordProgress(keys('هاذ'), hadha, 'letters', true)).toBe('onTrack');
    for (const [w, text] of [[ilah, 'إلا'], [hadha, 'ها']] as const) {
      expect(wordProgress(keys(text), w, 'letters', true), text).toBe('offTrack');
    }
    // Without a small alif nothing changes when a word is ended.
    expect(wordProgress(keys('العا'), ayah(1, 2)[3]!, 'letters', true)).toBe('onTrack');
  });

  it('is only explained where the modern spelling does not write it in full either', () => {
    for (const [w, text] of [[rahman, 'الرحمان'], [hadha, 'هاذا']] as const) {
      expect(wroteSmallAlifInFull(keys(text), w), text).toBe(true);
    }
    for (const [w, text] of [[rahman, 'الرحمن'], [malik, 'مالك'], [salah, 'الصلاة'], [hadha, 'هاذ'], [allah, 'اللاه']] as const) {
      expect(wroteSmallAlifInFull(keys(text), w), text).toBe(false);
    }
  });

  it('vowel marks: is close, with the letter that carries the small alif shown', () => {
    const carrier = (w: WordUnit) =>
      splitDisplayWordClusters(w.h ?? w.u).findIndex((c) => c.includes('\u0670'));
    for (const [w, text] of [
      [dhalika, 'ذَالِكَ'], [rahman, 'الرَّحْمَانِ'], [ulaika, 'أُولَائِكَ'], [hadha, 'هَاذَا'],
    ] as const) {
      expect(checkWord(keys(text), w, 'full'), text).toEqual({ mark: 'close', reason: 'marks' });
      expect(describeWordDifference(keys(text), w, 'full'), text).toMatchObject({
        kind: 'small-alif',
        message: 'This alif is written small, above the letter',
        highlightIndex: carrier(w),
      });
      expect(checkAyah([{ keys: keys(text) }], [w], 'full').results[0], text).toMatchObject({ mark: 'close', reason: 'marks' });
    }
    expect(describeWordDifference(keys('ذَالِكَ'), dhalika, 'full', 'bn')!.message).toMatch(/আলিফ/);
    // Something else wrong as well, or both alifs: wrong as before.
    for (const text of ['ذَالِكِ', 'ذالِكَ', 'ذَٰالِكَ']) expect(full(text, dhalika), text).toBe('wrong');
    // Right as before.
    for (const [w, text] of [
      [malik, 'مَالِكِ'], [malik, 'مَٰلِكِ'], [dhalika, 'ذَٰلِكَ'], [dhalika, 'ذَلِكَ'], [salah, 'الصَّلَاةَ'],
    ] as const) {
      expect(full(text, w), text).toBe('correct');
    }
  });

  it('counts the same in a whole ayah, split and joined words included', () => {
    const words = ayah(2, 2); // ذَٰلِكَ ٱلْكِتَٰبُ ...
    const rest = words.slice(1).map((w) => ({ keys: solution(w, 'letters') }));
    const skipped = evaluateLettersAnswer([{ keys: keys('ذلك') }, ...rest], words, 'letters');
    const typed = evaluateLettersAnswer([{ keys: keys('ذالك') }, ...rest], words, 'letters');
    expect(typed.isPerfect).toBe(true);
    expect({ ...typed, results: typed.results.map((r) => ({ ...r, read: '' })) }).toEqual({
      ...skipped,
      results: skipped.results.map((r) => ({ ...r, read: '' })),
    });

    // Two words written as one stay one mistake for both.
    const joined = checkAyah([{ keys: [...keys('ذالك'), ...rest[0]!.keys] }, ...rest.slice(1)], words, 'letters');
    expect(joined.extra).toEqual([]);
    expect(joined.results.slice(0, 3).map((r) => [r.mark, r.typed])).toEqual([
      ['wrong', [0]], ['wrong', [0]], ['correct', [1]],
    ]);

    // يا إبراهيم, written as two words, with both small alifs in full.
    const ya = ayah(11, 76);
    const split = checkAyah(
      [{ keys: keys('يا') }, { keys: keys('إبراهيم') }, ...ya.slice(1).map((w) => ({ keys: solution(w, 'letters') }))],
      ya,
      'letters',
    );
    expect(split.results.every((r) => r.mark === 'correct')).toBe(true);
  });

  it('gives no key away: a part without the letter alif keeps its keys', () => {
    const part = partsFor(ayah(2, 74), 'letters').find(
      (p) => !p.keys.some((k) => k.id === 'L:ا') && ayah(2, 74).slice(p.fromWord, p.toWord).some((w) => w.u.includes('\u0670')),
    );
    expect(part).toBeDefined();
  });

  it('over the whole Quran: right at every small alif on a consonant, and at no other place', () => {
    // Read from the mushaf text itself: its letters, and which of them carry a small alif.
    const LETTER = /[\u0621-\u063A\u0641-\u064A\u0671\u0654]/;
    const read = (u: string) => {
      const out: Array<{ l: string; small: boolean; seat: boolean }> = [];
      for (const ch of u) {
        const last = out[out.length - 1];
        if (LETTER.test(ch)) out.push({ l: ch === '\u0671' ? 'ا' : ch === '\u0654' ? 'ء' : ch, small: false, seat: 'ىو'.includes(ch) });
        else if (last && ch === '\u0670') last.small = true;
        else if (last && ch >= '\u064B' && ch <= '\u0651') last.seat = false;
      }
      return out;
    };
    const problems: string[] = [];
    let smallAlifs = 0;
    for (const w of WORDS) {
      const text = read(w.u);
      const plain = text.map((x) => x.l);
      const say = (ls: string[]) => ls.map((l) => `L:${l}`);
      const slots = wordSlots(w, 'letters');
      const allowed = new Set<string>();
      const right = new Set<number>();
      text.forEach((x, i) => {
        if (!x.small || x.seat) return;
        smallAlifs++;
        right.add(i + 1);
      });
      for (const at of right) allowed.add([...plain.slice(0, at), 'ا', ...plain.slice(at)].join(''));
      for (let at = 0; at <= plain.length; at++) {
        const typed = [...plain.slice(0, at), 'ا', ...plain.slice(at)];
        const got = checkWord(say(typed), w, 'letters').mark === 'correct';
        const before = matchWordSlots(parseClusters(say(typed)).clusters, slots, false, false) === 'exact';
        if (got !== (before || allowed.has(typed.join('')))) problems.push(`${w.u} ${typed.join('')} ${got}`);
      }
      const every = text.flatMap((x) => (x.small && !x.seat ? [x.l, 'ا'] : [x.l]));
      if (checkWord(say(every), w, 'letters').mark !== 'correct') problems.push(`${w.u} ${every.join('')} all`);
      if (checkWord(say(plain), w, 'letters').mark !== 'correct') problems.push(`${w.u} skipped`);
    }
    expect(problems.slice(0, 10)).toEqual([]);
    expect(smallAlifs).toBeGreaterThan(1000);
  }, 30_000);
});
