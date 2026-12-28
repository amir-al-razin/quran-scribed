import { describe, expect, it } from 'vitest';
import { juzOfPage, pageOfJuz } from './juz';
import { kindOf, mayStart, pagesTurned } from './pageSwipe';

describe('turning a mushaf page with a finger', () => {
  it('leaves both sides of the screen to the phone', () => {
    expect(mayStart(10, 360)).toBe(false);
    expect(mayStart(350, 360)).toBe(false);
    expect(mayStart(40, 360)).toBe(true);
  });

  it('waits for a clear direction, and a slanted move is a scroll', () => {
    expect(kindOf(6, 4)).toBe('undecided');
    expect(kindOf(20, 4)).toBe('page');
    expect(kindOf(-20, 4)).toBe('page');
    expect(kindOf(4, 20)).toBe('scroll');
    expect(kindOf(20, -14)).toBe('scroll');
    expect(kindOf(20, 20)).toBe('scroll');
  });

  it('goes to the next page when the finger moves right, as in a mushaf', () => {
    expect(pagesTurned(120, 0, 360)).toBe(1);
    expect(pagesTurned(-120, 0, 360)).toBe(-1);
  });

  it('turns on a short quick flick, but not on a short slow pull or one taken back', () => {
    expect(pagesTurned(50, 0.8, 360)).toBe(1);
    expect(pagesTurned(-50, -0.8, 360)).toBe(-1);
    expect(pagesTurned(50, 0.1, 360)).toBe(0);
    expect(pagesTurned(120, -0.2, 360)).toBe(0);
    expect(pagesTurned(10, 2, 360)).toBe(0);
  });
});

describe('juz and pages', () => {
  it('opens a juz on the page where it starts', () => {
    expect([1, 2, 30].map(pageOfJuz)).toEqual([1, 22, 582]);
    for (let juz = 1; juz <= 30; juz += 1) expect(juzOfPage(pageOfJuz(juz))).toBe(juz);
  });
});
