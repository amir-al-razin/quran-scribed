/** The interface is in English, so numbers are written the English way: 12,480. */
export function countText(n: number): string {
  return n.toLocaleString('en-US');
}

/** "4 min", "3 h 20 min", "310 h". Null for less than a minute, which is not worth a number. */
export function timeText(ms: number): string | null {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return null;
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours < 10 && rest > 0 ? `${hours} h ${rest} min` : `${countText(hours)} h`;
}

/** "since Dec 31", with the year once it is another one. */
export function sinceText(day: string, now: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const other = y !== new Date(now).getFullYear();
  const date = new Date(y, m - 1, d).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(other ? { year: 'numeric' } : {}),
  });
  return `since ${date}`;
}

type WeekInfo = { firstDay?: number };

/** The first day of the week where the user lives: 1 is Monday, 7 is Sunday. */
export function firstDayOfWeek(language = typeof navigator === 'undefined' ? 'en-GB' : navigator.language): number {
  try {
    const locale = new Intl.Locale(language) as Intl.Locale & { getWeekInfo?: () => WeekInfo; weekInfo?: WeekInfo };
    return (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1;
  } catch {
    return 1;
  }
}
