import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, normalizeCueLanguage } from '../db';
import { validateSettingsObject } from '../learning/validation';
import { exportBackup, parseBackup } from '../learning/backup';
import type { JsonObject } from '../learning/types';
import { chooseCols } from './components/LetterKeyboard';

describe('cue language defaults and migration', () => {
  it('defaults to English only', () => {
    expect(DEFAULT_SETTINGS.cueLang).toBe('en');
  });

  it('maps saved both and unknown values to en while preserving en and bn', () => {
    expect(normalizeCueLanguage('both')).toBe('en');
    expect(normalizeCueLanguage(undefined)).toBe('en');
    expect(normalizeCueLanguage(null)).toBe('en');
    expect(normalizeCueLanguage('fr')).toBe('en');
    expect(normalizeCueLanguage('en')).toBe('en');
    expect(normalizeCueLanguage('bn')).toBe('bn');
  });

  it('validates only en and bn in backup settings', () => {
    expect(validateSettingsObject({ cueLang: 'en' })).toEqual({ cueLang: 'en' });
    expect(validateSettingsObject({ cueLang: 'bn' })).toEqual({ cueLang: 'bn' });
    expect(() => validateSettingsObject({ cueLang: 'both' })).toThrow(/en or bn/i);
  });
});

describe('LetterKeyboard row balance', () => {
  it('never leaves a single orphan key in the last row for 1..14 keys', () => {
    for (const width of [320, 360, 390, 768, 1440]) {
      for (let count = 2; count <= 14; count += 1) {
        const cols = chooseCols(count, width);
        const remainder = count % cols;
        expect(
          remainder === 0 || remainder >= 2,
          `count=${count} width=${width} cols=${cols} leaves ${remainder} orphan key`
        ).toBe(true);
      }
    }
  });

  it('uses 2 balanced rows for 11, 12, 13, 14 keys at >= 352px', () => {
    expect(chooseCols(11, 360)).toBe(6); // 6 + 5
    expect(chooseCols(12, 360)).toBe(6); // 6 + 6
    expect(chooseCols(13, 360)).toBe(7); // 7 + 6
    expect(chooseCols(14, 360)).toBe(7); // 7 + 7
  });

  it('uses 5 columns for 13 and 14 keys on 320px narrow screens', () => {
    expect(chooseCols(13, 320)).toBe(5); // 5 + 5 + 3
    expect(chooseCols(14, 320)).toBe(5); // 5 + 5 + 4
  });
});

describe('the note about the small alif', () => {
  it('is new for old saved data, and stays seen through a backup', () => {
    expect(DEFAULT_SETTINGS.hasSeenSmallAlifTip).toBe(false);
    const { hasSeenSmallAlifTip: _, ...old } = DEFAULT_SETTINGS;
    const restore = (settings: object) =>
      parseBackup(exportBackup({ cards: [], attempts: [], settings: settings as JsonObject })).settings;
    expect({ ...DEFAULT_SETTINGS, ...restore(old) }.hasSeenSmallAlifTip).toBe(false);
    expect(restore({ ...DEFAULT_SETTINGS, hasSeenSmallAlifTip: true }).hasSeenSmallAlifTip).toBe(true);
  });
});

describe('the word meaning settings', () => {
  it('start off for old saved data, and stay as chosen through a backup', () => {
    const { hasSeenWordMeaningTip: _, wordMeanings: __, ...old } = DEFAULT_SETTINGS;
    const restore = (settings: object) =>
      parseBackup(exportBackup({ cards: [], attempts: [], settings: settings as JsonObject })).settings;
    expect({ ...DEFAULT_SETTINGS, ...restore(old) }).toMatchObject({ wordMeanings: false, hasSeenWordMeaningTip: false });
    expect(restore({ ...DEFAULT_SETTINGS, wordMeanings: true, hasSeenWordMeaningTip: true })).toMatchObject({
      wordMeanings: true,
      hasSeenWordMeaningTip: true,
    });
  });
});
