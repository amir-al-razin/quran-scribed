import { describe, expect, it } from 'vitest';
import { atWhatIsLeft, isUnfinished, leftToWrite, settleDraft, type DraftAyahItem, type PracticeDraft } from '../db';
import type { Attempt, SurahMeta } from '../types';
import { achievedText, ayahList, closingLineText, leftText, portionName, portionNames, reminderText } from './utils/planText';

const surahs = [
  { n: 74, nameEn: 'Al-Muddaththir', ayahs: 56 },
  { n: 111, nameEn: 'Al-Masad', ayahs: 5 },
  { n: 112, nameEn: 'Al-Ikhlas', ayahs: 4 },
] as SurahMeta[];
const at = (surah: number, from: number, to = from) => ({ surah, from, to });

describe('portions are called by their surah name', () => {
  it('says ayah for one and ayahs for more', () => {
    expect(portionName(surahs, at(112, 1))).toBe('Al-Ikhlas, ayah 1');
    expect(portionName(surahs, at(112, 1, 3))).toBe('Al-Ikhlas, ayahs 1-3');
    expect(portionName(surahs, at(5, 1))).toBe('Surah 5, ayah 1');
  });

  it('keeps several names apart, although each has a comma', () => {
    expect(portionNames(surahs, [])).toBe('');
    expect(portionNames(surahs, [at(112, 1), at(111, 2, 3)])).toBe('Al-Ikhlas, ayah 1, and Al-Masad, ayahs 2-3');
    expect(portionNames(surahs, [at(112, 1), at(111, 2), at(74, 3)])).toBe(
      'Al-Ikhlas, ayah 1; Al-Masad, ayah 2; and Al-Muddaththir, ayah 3'
    );
  });

  it('names today in the reminder, and says nothing when nothing is left', () => {
    expect(reminderText(surahs, [at(112, 1, 3), at(111, 1), at(74, 1)], [at(74, 2)])).toBe(
      'Revise Al-Ikhlas, ayahs 1-3 and 2 more. Learn Al-Muddaththir, ayah 2.'
    );
    expect(reminderText(surahs, [], [at(112, 4)])).toBe('Learn Al-Ikhlas, ayah 4.');
    expect(reminderText(surahs, [], [])).toBeNull();
  });
});

describe('what counts as unfinished work', () => {
  const opened: DraftAyahItem = { ayah: 1, hintsUsed: 0, inputType: 'letters', ink: null, typedWords: [{ keys: [] }], results: [] };
  const holds = (patch: Partial<DraftAyahItem>) => isUnfinished({ items: [opened, { ...opened, ...patch }] });

  it('an ayah that was only opened, or only hinted at, is not', () => {
    expect(isUnfinished(null)).toBe(false);
    expect(isUnfinished({ items: [] })).toBe(false);
    expect(holds({})).toBe(false);
    expect(holds({ hintsUsed: 2 })).toBe(false);
    expect(holds({ ink: { strokes: [] } as unknown as DraftAyahItem['ink'], hideStep: 0, tiles: [] })).toBe(false);
  });

  it('letters, placed words, strokes, a photo, a check or a hiding step are', () => {
    expect(holds({ typedWords: [{ keys: [] }, { keys: ['L:ق'] }] })).toBe(true);
    expect(holds({ tiles: [0] })).toBe(true);
    expect(holds({ ink: { strokes: [{}] } as unknown as DraftAyahItem['ink'] })).toBe(true);
    expect(holds({ paperImageDataUrl: 'data:image/png;base64,x' })).toBe(true);
    expect(holds({ results: [{ index: 0, mark: 'correct', source: 'user' }] })).toBe(true);
    expect(holds({ hideStep: 1 })).toBe(true);
  });
});

describe('a portion written in part', () => {
  const item = (ayah: number, patch: Partial<DraftAyahItem> = {}): DraftAyahItem => ({
    ayah, hintsUsed: 0, inputType: 'letters', ink: null, typedWords: [{ keys: [] }], results: [], ...patch,
  });
  const written = (ayah: number) => item(ayah, { attemptId: `a${ayah}`, writtenAt: 5 });
  const draft = (items: DraftAyahItem[], currentIndex = 0): PracticeDraft => ({
    id: 'active', mode: 'practice', range: at(114, 1, items.length), currentIndex, stage: 'check', items, updatedAt: 10,
  });

  it('knows what is left, and opens there', () => {
    const d = draft([written(1), written(2), item(3)], 1);
    expect(leftToWrite(d)).toEqual([3]);
    expect(isUnfinished(d)).toBe(true);
    expect(atWhatIsLeft(d)).toMatchObject({ currentIndex: 2, stage: 'read' });
    expect(isUnfinished(draft([written(1), written(2)]))).toBe(false);
  });

  it('an ayah an older version finished by ordering is to be written', () => {
    const old = item(2, { onlyOrdered: true, tiles: [0, 1], results: [{ index: 0, mark: 'correct', source: 'user' }] });
    const d = settleDraft(draft([item(1), old], 1), [], [])!;
    expect(leftToWrite(d)).toEqual([1, 2]);
    expect(d.stage).toBe('write');
    expect(d.items[1]!.results).toEqual([]);
  });

  it('does not ask again for an ayah that was written by itself meanwhile', () => {
    const alone = { id: 'x', at: 20, range: at(114, 3), input: 'letters', marks: [], hintsUsed: 0, rating: 'good' } as Attempt;
    expect(settleDraft(draft([written(1), written(2), item(3)]), [], [alone])).toBeNull();
    expect(settleDraft(draft([written(1), written(2), item(3)]), [], [{ ...alone, input: 'words' }])).not.toBeNull();
  });

  it('says it in plain words', () => {
    expect(leftText([3])).toBe('Ayah 3 is left to write');
    expect(leftText([2, 3])).toBe('Ayahs 2-3 are left to write');
    expect(ayahList([1, 2, 3, 7])).toBe('ayahs 1-3 and 7');
    expect(achievedText([{ ayah: 1, went: 'new' }, { ayah: 2, went: 'new' }, { ayah: 3, went: 'again' }])).toBe(
      'Ayahs 1-2 learned, ayah 3 needs another try'
    );
  });

  it('keeps first learning calm and notes stage-ups or wait growth on revision', () => {
    expect(
      closingLineText(
        [{ ayah: 1, went: 'new', prevStage: null, nextStage: null, prevDays: null, nextDays: null }],
        'later today'
      )
    ).toBe('Ayah 1 learned. Comes back later today');

    expect(
      closingLineText(
        [{ ayah: 1, went: 'kept', prevStage: 'fresh', nextStage: 'growing', prevDays: 0.3, nextDays: 3.3 }],
        'in 3 days'
      )
    ).toBe('Now Growing · comes back in 3 days');

    expect(
      closingLineText(
        [
          { ayah: 1, went: 'kept', prevStage: 'fresh', nextStage: 'growing', prevDays: 0.3, nextDays: 4 },
          { ayah: 2, went: 'kept', prevStage: 'fresh', nextStage: 'growing', prevDays: 0.3, nextDays: 4 },
          { ayah: 3, went: 'kept', prevStage: 'fresh', nextStage: 'growing', prevDays: 0.3, nextDays: 4 },
        ],
        'in 4 days'
      )
    ).toBe('Ayahs 1-3 now Growing · come back in 4 days');

    expect(
      closingLineText(
        [{ ayah: 1, went: 'kept', prevStage: 'steady', nextStage: 'steady', prevDays: 7.2, nextDays: 11.4 }],
        'in 11 days'
      )
    ).toBe('Comes back in 11 days (was 7)');

    expect(
      closingLineText(
        [{ ayah: 1, went: 'again', prevStage: 'steady', nextStage: 'fresh', prevDays: 9, nextDays: 0 }],
        'right away'
      )
    ).toBe('Ayah 1 needs another try. Comes back right away');

    expect(
      closingLineText(
        [{ ayah: 1, went: 'kept', prevStage: 'strong', nextStage: 'strong', prevDays: 30, nextDays: 30 }],
        'in 30 days'
      )
    ).toBe('Ayah 1 revised. Comes back in 30 days');

    // Sub-day previous waits must never print "(was 0)" or "(was 1)".
    expect(
      closingLineText(
        [{ ayah: 1, went: 'kept', prevStage: 'fresh', nextStage: 'fresh', prevDays: 0.29, nextDays: 1.71 }],
        'in 2 days'
      )
    ).toBe('Ayah 1 revised. Comes back in 2 days');

    expect(
      closingLineText(
        [{ ayah: 1, went: 'kept', prevStage: 'fresh', nextStage: 'fresh', prevDays: 0.29, nextDays: 2.19 }],
        'in 2 days'
      )
    ).toBe('Ayah 1 revised. Comes back in 2 days');

    expect(
      closingLineText(
        [{ ayah: 1, went: 'kept', prevStage: 'fresh', nextStage: 'fresh', prevDays: 0.6, nextDays: 2.19 }],
        'in 2 days'
      )
    ).toBe('Ayah 1 revised. Comes back in 2 days');

    expect(
      closingLineText(
        [{ ayah: 1, went: 'kept', prevStage: 'fresh', nextStage: 'growing', prevDays: 0.29, nextDays: 3.29 }],
        'in 3 days'
      )
    ).toBe('Now Growing · comes back in 3 days');
  });
});
