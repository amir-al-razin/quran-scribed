import { describe, expect, it } from 'vitest';
import { cleanCueDisplayText, formatBytes, formatInterval, formatRange, formatRef, exactWhen, whenInWords } from './format';

describe('format helpers', () => {
  it('says when a portion comes back by calendar day, also around midnight', () => {
    const late = new Date(2027, 2, 9, 23, 50).getTime();
    const at = (day: number, hour: number, minute = 0) => new Date(2027, 2, day, hour, minute).getTime();
    expect(whenInWords(late, late)).toBe('today');
    expect(whenInWords(at(10, 0, 1), late)).toBe('in a little while');
    expect(whenInWords(at(10, 7), late)).toBe('tomorrow');
    expect(whenInWords(at(12, 1), late)).toBe('in 3 days');
    expect(whenInWords(at(9, 16), at(9, 9))).toBe('later today');
    expect(exactWhen(at(10, 0, 1), late)).toMatch(/:01/);
    expect(exactWhen(at(12, 1), late)).toContain('12');
  });

  it('formats single and multi-ayah ranges', () => {
    expect(formatRange({ surah: 1, from: 1, to: 1 })).toBe('1:1');
    expect(formatRange({ surah: 2, from: 1, to: 5 })).toBe('2:1-5');
    expect(formatRef({ surah: 112, ayah: 4 })).toBe('112:4');
  });

  it('formats intervals and byte sizes', () => {
    expect(formatInterval(0)).toBe('Today');
    expect(formatInterval(1)).toBe('1 day');
    expect(formatInterval(12)).toBe('12 days');
    expect(formatBytes(null)).toBe('Unavailable');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
  });

  it('cleans leading ayah numbers and footnote markers for display only', () => {
    expect(cleanCueDisplayText('(1) In the name of Allah,[2] the Merciful.[3]')).toBe(
      'In the name of Allah, the Merciful.'
    );
    expect(cleanCueDisplayText('পরম করুণাময় [১] অতি দয়ালু।')).toBe('পরম করুণাময় অতি দয়ালু।');
  });
});
