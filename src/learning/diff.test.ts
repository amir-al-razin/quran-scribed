import { describe, expect, it } from 'vitest';
import { diffWords } from './index';

describe('diffWords', () => {
  it('treats identical strings as identical', () => {
    const diff = diffWords('بسم الله الرحمن الرحيم', 'بسم الله الرحمن الرحيم');
    expect(diff.identical).toBe(true);
    expect(diff.a.every((t) => !t.changed)).toBe(true);
    expect(diff.b.every((t) => !t.changed)).toBe(true);
    expect(diff.a.map((t) => t.word)).toEqual(['بسم', 'الله', 'الرحمن', 'الرحيم']);
  });

  it('ignores diacritics, Quranic marks, alef forms, dagger alef, hamza seats, final ya and tatweel', () => {
    const pairs: Array<[string, string]> = [
      ['بِسْمِ ٱللَّهِ', 'بسم الله'],
      ['ٱلرَّحْمَٰنِ', 'الرحمن'],
      ['إِيَّاكَ نَعْبُدُ', 'اياك نعبد'],
      ['مُوسَىٰ', 'موسي'],
      ['مَسْؤُولٌ', 'مسوول'],
      ['شَيْءٌ', 'شي'],
      ['الرَّحْمَـــٰنِ', 'الرحمن'],
      ['أُو۟لَٰٓئِكَ', 'اولئك'],
    ];
    for (const [a, b] of pairs) {
      const diff = diffWords(a, b);
      expect(diff.identical, `${a} vs ${b}`).toBe(true);
      expect(diff.a.every((t) => !t.changed), `${a} vs ${b}`).toBe(true);
      expect(diff.b.every((t) => !t.changed), `${a} vs ${b}`).toBe(true);
    }
  });

  it('keeps the original words with their diacritics in the output', () => {
    const diff = diffWords('بِسْمِ ٱللَّهِ', 'بِسْمِ الرَّحْمَٰنِ');
    expect(diff.a[0].word).toBe('بِسْمِ');
    expect(diff.a[1].word).toBe('ٱللَّهِ');
    expect(diff.b[1].word).toBe('الرَّحْمَٰنِ');
    expect(diff.a[0].changed).toBe(false);
    expect(diff.a[1].changed).toBe(true);
    expect(diff.b[1].changed).toBe(true);
    expect(diff.identical).toBe(false);
  });

  it('marks a substituted word on both sides without shifting the rest', () => {
    const diff = diffWords('كتب الطالب الدرس', 'كتب الطلاب الدرس');
    expect(diff.a.map((t) => t.changed)).toEqual([false, true, false]);
    expect(diff.b.map((t) => t.changed)).toEqual([false, true, false]);
    expect(diff.identical).toBe(false);
  });

  it('aligns insertions and deletions', () => {
    const added = diffWords('الذين يقيمون الصلاة', 'الذين يقيمون الصلاة ويؤتون الزكاة');
    expect(added.a.map((t) => t.changed)).toEqual([false, false, false]);
    expect(added.b.map((t) => t.changed)).toEqual([false, false, false, true, true]);
    expect(added.identical).toBe(false);

    const removed = diffWords('الذين يقيمون الصلاة ويؤتون الزكاة', 'الذين يقيمون الصلاة');
    expect(removed.a.map((t) => t.changed)).toEqual([false, false, false, true, true]);
    expect(removed.b.map((t) => t.changed)).toEqual([false, false, false]);
    expect(removed.identical).toBe(false);
  });

  it('treats ta marbuta written as ha as a difference (close, not still correct)', () => {
    const diff = diffWords('رحمة', 'رحمه');
    expect(diff.identical).toBe(false);
    expect(diff.a[0].changed).toBe(true);
    expect(diff.b[0].changed).toBe(true);
  });

  it('handles empty strings and extra whitespace', () => {
    expect(diffWords('', '')).toEqual({ a: [], b: [], identical: true });
    expect(diffWords('   ', '')).toEqual({ a: [], b: [], identical: true });
    const spaced = diffWords('  بسم   الله  ', 'بسم الله');
    expect(spaced.identical).toBe(true);
    expect(spaced.a.map((t) => t.word)).toEqual(['بسم', 'الله']);
  });

  it('rejects non-string input', () => {
    expect(() => diffWords(5 as unknown as string, 'x')).toThrow(/two strings/);
  });
});
