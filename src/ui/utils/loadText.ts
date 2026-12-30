/** Words about the daily revision time. */

/** An estimate is not exact, and does not look it. */
export function roughly(minutes: number): number {
  return minutes < 10 ? Math.max(1, Math.round(minutes)) : Math.round(minutes / 5) * 5;
}

export const loadText = {
  title: 'Minutes of revision a day',
  noLimit: 'No limit',
  other: 'Other',
  own: 'Your minutes',
  about: (min: number) => `about ${roughly(min)} min`,
  ahead: (min: number, over: number | null) =>
    `In a month: about ${min} min ${over === null ? 'of revision a day' : `a day, more than your ${over}`}`,
  ask: 'Daily revision time?',
  choose: 'Choose',
  later: 'Not now',
  wait: 'New ayahs wait today.',
  waitBtn: 'Learn new ones too',
  fewer: 'Fewer new ayahs today.',
  fewerBtn: (all: number) => `Learn all ${all}`,
  more: 'Revise more',
  perDay: (min: number | null) => (min === null ? 'no limit on revision' : `${min} min of revision`),
};
