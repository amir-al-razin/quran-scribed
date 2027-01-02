import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, normalizeCueLanguage, withoutOldSettings } from '../db';
import { validateSettingsObject } from '../learning/validation';
import { exportBackup, parseBackup } from '../learning/backup';
import type { JsonObject } from '../learning/types';
import { chooseCols } from './components/LetterKeyboard';
import {
  buildPositionalKeyMap,
  chooseMarkCols,
  computeKeyboardLayout,
  MARK_ROW_KEYS,
  resolvePhysicalKey,
  ROW_1_KEYS,
  ROW_2_KEYS,
} from './utils/letterKeys';
import { makeComposeKey } from '../compose';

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

describe('positional desktop keyboard mapping (RTL visual left-to-right)', () => {
  const SAMPLE_LETTERS = ['ا', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص'].map(
    (ch) => makeComposeKey(`L:${ch}`)
  );
  const SAMPLE_MARKS = [
    'fatha',
    'damma',
    'kasra',
    'sukun',
    'shadda',
    'fathatan',
    'dammatan',
    'kasratan',
    'dagger-alef',
    'madda',
  ].map((id) => makeComposeKey(`M:${id}`));

  it('reverses each RTL row so Q..U and A..J match visual left-to-right order', () => {
    const keys = SAMPLE_LETTERS.slice(0, 14); // 2 rows of 7 on desktop
    const { idToShortcut, shortcutToKey } = buildPositionalKeyMap(keys, 7, 1);

    // Row 0 in RTL: index 6 is visually leftmost (Q), index 0 is visually rightmost (U).
    expect(keys.slice(0, 7).reverse().map((k) => idToShortcut.get(k.id))).toEqual([...ROW_1_KEYS]);
    expect(shortcutToKey.get('q')?.id).toBe(keys[6]!.id);
    expect(shortcutToKey.get('u')?.id).toBe(keys[0]!.id);

    // Row 1 in RTL: index 13 is visually leftmost (A), index 7 is visually rightmost (J).
    expect(keys.slice(7, 14).reverse().map((k) => idToShortcut.get(k.id))).toEqual([...ROW_2_KEYS]);
    expect(shortcutToKey.get('a')?.id).toBe(keys[13]!.id);
    expect(shortcutToKey.get('j')?.id).toBe(keys[7]!.id);
  });

  it('handles 1..14 letter keys cleanly with partial rows', () => {
    // 5 keys in a single row -> Q W E R T from visual left to right
    const five = SAMPLE_LETTERS.slice(0, 5);
    const map5 = buildPositionalKeyMap(five, 5, 1);
    expect(five.slice().reverse().map((k) => map5.idToShortcut.get(k.id))).toEqual(['q', 'w', 'e', 'r', 't']);

    // 13 keys (7 + 6) -> Row 1 gets Q..U, Row 2 gets A..H (no orphan J)
    const thirteen = SAMPLE_LETTERS.slice(0, 13);
    const map13 = buildPositionalKeyMap(thirteen, 7, 1);
    expect(thirteen.slice(0, 7).reverse().map((k) => map13.idToShortcut.get(k.id))).toEqual([...ROW_1_KEYS]);
    expect(thirteen.slice(7, 13).reverse().map((k) => map13.idToShortcut.get(k.id))).toEqual(['a', 's', 'd', 'f', 'g', 'h']);
    expect(map13.shortcutToKey.get('j')).toBeUndefined();

    // Every count 1..14 gets unique shortcuts equal to the key count
    for (let count = 1; count <= 14; count += 1) {
      const subset = SAMPLE_LETTERS.slice(0, count);
      const { positionalMap } = computeKeyboardLayout(subset, 1280);
      expect(positionalMap.idToShortcut.size).toBe(count);
      expect(positionalMap.shortcutToKey.size).toBe(count);
    }
  });

  it('maps marks row below letters visually left-to-right onto Z..M,.,;', () => {
    // On desktop (>= 900px), up to 9 marks sit in one row.
    expect(chooseMarkCols(6, 1280)).toBe(6);
    expect(chooseMarkCols(9, 1280)).toBe(9);
    // On mobile (360px), 7 remains the one-row limit.
    expect(chooseMarkCols(7, 360)).toBe(7);
    expect(chooseMarkCols(8, 360)).toBe(4);

    const marks9 = SAMPLE_MARKS.slice(0, 9);
    const { positionalMap } = computeKeyboardLayout([...SAMPLE_LETTERS.slice(0, 7), ...marks9], 1280);
    expect(marks9.slice().reverse().map((k) => positionalMap.idToShortcut.get(k.id))).toEqual(
      MARK_ROW_KEYS.slice(0, 9)
    );
    expect(positionalMap.shortcutToKey.get('z')?.id).toBe(marks9[8]!.id);
    expect(positionalMap.shortcutToKey.get('.')?.id).toBe(marks9[0]!.id);
  });

  it('prioritizes Arabic OS keyboard input and handles CapsLock case-insensitively', () => {
    const keys = SAMPLE_LETTERS.slice(0, 7); // ا ب ت ث ج ح خ
    const { positionalMap } = computeKeyboardLayout(keys, 1280);

    // CapsLock / uppercase Q still resolves to the leftmost key.
    expect(resolvePhysicalKey('Q', keys, positionalMap, true)?.id).toBe(keys[3]!.id); // 4 cols -> [3,2,1,0]
    // Positional shortcuts are disabled when desktop mode is off.
    expect(resolvePhysicalKey('q', keys, positionalMap, false)).toBeNull();
    // Arabic letter present on screen types that exact Arabic letter even when desktop mode is off.
    expect(resolvePhysicalKey('ب', keys, positionalMap, false)?.id).toBe('L:ب');
    expect(resolvePhysicalKey('ب', keys, positionalMap, true)?.id).toBe('L:ب');
    // Arabic letter NOT present on screen returns null (does not fall through).
    expect(resolvePhysicalKey('ق', keys, positionalMap, true)).toBeNull();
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

describe('settings of older versions', () => {
  const restore = (settings: object) =>
    parseBackup(exportBackup({ cards: [], attempts: [], settings: settings as JsonObject })).settings;

  it('a backup with the switch for meanings under every word still opens, and the switch is left out', () => {
    for (const wordMeanings of [true, false, 'yes']) {
      const old = restore({ ...DEFAULT_SETTINGS, wordMeanings, cueLang: 'bn' });
      expect(withoutOldSettings(old)).toEqual({ ...DEFAULT_SETTINGS, cueLang: 'bn' });
    }
    expect('wordMeanings' in DEFAULT_SETTINGS).toBe(false);
  });

  it('short notes start as new for old data, and stay seen through a backup', () => {
    const { hasSeenWordMeaningTip: _, hasSeenBlankTip: __, hasSeenMarkTip: ___, ...old } = DEFAULT_SETTINGS;
    const seen = { hasSeenWordMeaningTip: true, hasSeenBlankTip: true, hasSeenMarkTip: true };
    expect({ ...DEFAULT_SETTINGS, ...restore(old) }).toMatchObject({ hasSeenWordMeaningTip: false, hasSeenBlankTip: false });
    expect(restore({ ...DEFAULT_SETTINGS, ...seen })).toMatchObject(seen);
  });
});
