import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { WordUnit } from '../types';
import { alignAyah } from './align';

const ayah = (surah: number, n: number): WordUnit[] =>
  (JSON.parse(readFileSync(`public/data/ayahs/${String(surah).padStart(3, '0')}.json`, 'utf8')) as WordUnit[][])[n - 1]!;

/** An answer in the form of the source, with invented meanings. */
const answer = (texts: string[], language = 'english') => [
  ...texts.map((text, i) => ({
    position: i + 1,
    char_type_name: 'word',
    text_qpc_hafs: text,
    translation: { text: `meaning ${i + 1}`, language_name: language },
  })),
  { position: texts.length + 1, char_type_name: 'end', text_qpc_hafs: '١', translation: { text: '(1)', language_name: language } },
];
const spelled = (words: WordUnit[]) => words.map((w) => w.h!);

describe('giving each word its meaning', () => {
  it('goes by place and leaves out the end of the ayah', () => {
    const words = ayah(112, 1);
    expect(alignAyah(words, answer(spelled(words)), 'en')).toEqual(
      words.map((_, i) => ({ text: `meaning ${i + 1}`, from: i, to: i + 1 })),
    );
  });

  it('is not disturbed by pause marks that are attached to a word or missing', () => {
    const words = ayah(2, 255);
    const bare = spelled(words).map((t) => t.replace(/[\u06D6-\u06DC\s]/g, ''));
    expect(bare).not.toEqual(spelled(words));
    expect(alignAyah(words, answer(bare), 'en')).toHaveLength(words.length);
  });

  const { wordUnitSplits } = JSON.parse(readFileSync('public/data/manifest.json', 'utf8')) as {
    wordUnitSplits: Array<{ surah: number; ayah: number; qcomWordIndex: number; qcomHafs: string }>;
  };
  it.each(wordUnitSplits)('$surah:$ayah has one meaning for two words', ({ surah, ayah: n, qcomWordIndex: at, qcomHafs }) => {
    const words = ayah(surah, n);
    const texts = spelled(words);
    texts.splice(at, 2, qcomHafs);
    const out = alignAyah(words, answer(texts), 'en')!;
    expect(out).toHaveLength(words.length - 1);
    expect(out[at]).toEqual({ text: `meaning ${at + 1}`, from: at, to: at + 2 });
    expect(out.at(-1)).toMatchObject({ to: words.length });
  });

  it('gives none at all when a word is missing, added, moved or different', () => {
    const words = ayah(112, 1);
    const t = spelled(words);
    for (const texts of [t.slice(0, -1), t.slice(1), [...t, t[0]!], [t[1]!, t[0]!, t[2]!, t[3]!], ['', ...t], []]) {
      expect(alignAyah(words, answer(texts), 'en')).toBeNull();
    }
    const gap = answer(t);
    gap[1]!.position = 3;
    expect(alignAyah(words, gap, 'en')).toBeNull();
    for (const odd of [null, undefined, {}, 'x', [null], [{}]]) expect(alignAyah(words, odd, 'en')).toBeNull();
  });

  it('shows no English in the place of a missing Bangla meaning, and no empty one', () => {
    const words = ayah(112, 1);
    const mixed = answer(spelled(words), 'bengali');
    mixed[1]!.translation.language_name = 'english';
    mixed[2]!.translation.text = ' ';
    expect(alignAyah(words, mixed, 'bn')!.map((m) => m.text)).toEqual(['meaning 1', null, null, 'meaning 4']);
  });

  it('changes nothing in a meaning', () => {
    const words = ayah(112, 1);
    const odd = answer(spelled(words));
    odd[0]!.translation.text = '"(<b>meaning</b>) ';
    expect(alignAyah(words, odd, 'en')![0]!.text).toBe('"(<b>meaning</b>) ');
  });
});
