import { expect, it } from 'vitest';
import { countText, firstDayOfWeek, sinceText, timeText } from './totalsText';

const MIN = 60_000;

it('says time in minutes, then hours, and nothing below a minute', () => {
  expect(timeText(0)).toBeNull();
  expect(timeText(MIN - 1)).toBeNull();
  expect(timeText(4 * MIN + 59_000)).toBe('4 min');
  expect(timeText(60 * MIN)).toBe('1 h');
  expect(timeText(200 * MIN)).toBe('3 h 20 min');
  expect(timeText(310 * 60 * MIN + 40 * MIN)).toBe('310 h');
  expect(countText(12480)).toBe('12,480');
});

it('names the day, and its year when it is another one', () => {
  expect(sinceText('2026-12-31', new Date(2026, 11, 31).getTime())).toBe('since Dec 31');
  expect(sinceText('2026-12-31', new Date(2027, 0, 1).getTime())).toBe('since Dec 31, 2026');
});

it('knows the first day of the week, also for a language it does not know', () => {
  expect(firstDayOfWeek('en-US')).toBe(7);
  expect(firstDayOfWeek('en-GB')).toBe(1);
  expect(firstDayOfWeek('???')).toBe(1);
});
