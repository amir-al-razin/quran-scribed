import { describe, expect, it } from 'vitest';
import { ayahAudioUrl, normalizeReciter, RECITERS } from './reciters';
import { filesToDelete, KEEP_BYTES, KEEP_MS } from './store';

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;

describe('recitation addresses', () => {
  it('writes surah and ayah with three digits each', () => {
    expect(RECITERS.map((r) => ayahAudioUrl(r.id, 2, 7))).toEqual([
      'https://mirrors.quranicaudio.com/everyayah/Husary_64kbps/002007.mp3',
      'https://mirrors.quranicaudio.com/everyayah/Husary_Muallim_128kbps/002007.mp3',
      'https://verses.quran.com/Alafasy/mp3/002007.mp3',
      'https://verses.quran.com/Minshawi/Murattal/mp3/002007.mp3',
    ]);
  });

  it('falls back to the first reciter for an unknown one', () => {
    expect(normalizeReciter('someone')).toBe('husary');
    expect(normalizeReciter('afasy')).toBe('afasy');
  });
});

describe('recordings kept for replay', () => {
  const file = (url: string, ageMs: number, size = 1000) => ({ url, storedAt: NOW - ageMs, size });

  it('are never kept for a week', () => {
    expect(KEEP_MS).toBeLessThan(7 * DAY);
    expect(filesToDelete([file('new', DAY), file('old', KEEP_MS), file('older', 9 * DAY)], NOW)).toEqual(['old', 'older']);
  });

  it('go when their time is missing or lies in the future', () => {
    expect(filesToDelete([file('future', -DAY), { url: 'none', storedAt: NaN, size: 1 }], NOW).sort()).toEqual(['future', 'none']);
  });

  it('go oldest first when they take too much room', () => {
    const half = KEEP_BYTES / 2;
    expect(filesToDelete([file('a', 3000, half), file('b', 2000, half), file('c', 1000, half)], NOW)).toEqual(['a']);
  });
});
