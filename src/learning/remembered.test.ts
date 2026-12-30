import { describe, expect, it } from 'vitest';
import type { Attempt, Mark } from '../types';
import { remembered, wroteWell } from './index';

const DAY = 86_400_000;
const START = new Date(2026, 5, 1, 9).getTime();
let id = 0;
const wrote = (ayah: number, day: number, more: Partial<Attempt> = {}): Attempt => ({
  id: `a${(id += 1)}`, at: START + day * DAY, range: { surah: 67, from: ayah, to: ayah }, input: 'letters',
  marks: Array<Mark>(10).fill('correct'), hintsUsed: 0, rating: 'good', ...more,
});
const wrong = (n: number, of = 10): { marks: Mark[] } => ({
  marks: [...Array<Mark>(n).fill('wrong'), ...Array<Mark>(of - n).fill('correct')],
});

describe('what is still remembered', () => {
  it('says nothing about ayahs that were never written again, or too soon', () => {
    expect(remembered([])).toEqual({ week: { ayahs: 0, well: 0 }, month: { ayahs: 0, well: 0 } });
    expect(remembered([wrote(1, 0), wrote(1, 3), wrote(2, 0)]).week.ayahs).toBe(0);
  });

  it('counts a gap from the last practice, not from the first', () => {
    expect(remembered([wrote(1, 0), wrote(1, 5), wrote(1, 10)]).week.ayahs).toBe(0);
    expect(remembered([wrote(1, 0), wrote(1, 7)]).week).toEqual({ ayahs: 1, well: 1 });
    expect(remembered([wrote(1, 0), wrote(1, 30)])).toEqual({ week: { ayahs: 1, well: 1 }, month: { ayahs: 1, well: 1 } });
  });

  it('a second writing on the same day changes nothing', () => {
    expect(remembered([wrote(1, 0), wrote(1, 8, wrong(5)), wrote(1, 8.01)]).week).toEqual({ ayahs: 1, well: 0 });
  });

  it('counts each ayah once, by its newest writing after a gap', () => {
    const list = [wrote(1, 0), wrote(1, 8, wrong(5)), wrote(1, 20), wrote(2, 0), wrote(2, 8, wrong(5))];
    expect(remembered(list).week).toEqual({ ayahs: 2, well: 1 });
    expect(remembered([...list].reverse())).toEqual(remembered(list));
  });

  it('putting words in order is a warm-up, and no writing', () => {
    expect(remembered([wrote(1, 0), wrote(1, 8, { input: 'words' }), wrote(1, 8.01)]).week.ayahs).toBe(0);
  });

  it('each ayah of a practice from an older version is counted', () => {
    const whole = (day: number) => ({ ...wrote(1, day), range: { surah: 67, from: 1, to: 3 } });
    expect(remembered([whole(0), whole(9)]).week).toEqual({ ayahs: 3, well: 3 });
  });

  it('written well: no help, and at most one wrong word in ten', () => {
    expect(wroteWell(wrote(1, 0, wrong(1)))).toBe(true);
    expect(wroteWell(wrote(1, 0, wrong(2)))).toBe(false);
    expect(wroteWell(wrote(1, 0, wrong(1, 4)))).toBe(false);
    expect(wroteWell(wrote(1, 0, { hintsUsed: 1 }))).toBe(false);
    expect(wroteWell(wrote(1, 0, { marks: ['close', 'close'] }))).toBe(true);
    expect(wroteWell(wrote(1, 0, { marks: [] }))).toBe(false);
    // Asking to see it sooner does not make it badly written.
    expect(wroteWell(wrote(1, 0, { rating: 'hard' }))).toBe(true);
  });
});
