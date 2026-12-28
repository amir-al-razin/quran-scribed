import type { AyahRange, AyahRef } from '../../types';

export function formatRange(range: AyahRange): string {
  if (range.from === range.to) return `${range.surah}:${range.from}`;
  return `${range.surah}:${range.from}-${range.to}`;
}

export function formatRef(ref: AyahRef): string {
  return `${ref.surah}:${ref.ayah}`;
}

/** Only the digits typed. A Bangla or Arabic number pad types its own digits: ৫ and ٥ both mean 5. */
export function onlyDigits(raw: string): string {
  return raw
    .replace(/[\u09E6-\u09EF\u0660-\u0669\u06F0-\u06F9]/g, (d) =>
      String((d.codePointAt(0)! - (d >= '\u09E6' ? 0x09e6 : d >= '\u06F0' ? 0x06f0 : 0x0660)) % 10)
    )
    .replace(/[^\d]/g, '');
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return 'Unavailable';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatInterval(days: number): string {
  if (days <= 0) return 'Today';
  if (days === 1) return '1 day';
  return `${days} days`;
}

export function formatShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatDayLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const date = new Date(y, m - 1, d);
  return String(date.getDate());
}

export function formatRelativeDue(dueMs: number, nowMs: number = Date.now()): string {
  const diffDays = Math.ceil((dueMs - nowMs) / 86_400_000);
  if (diffDays <= 0) return 'Due today';
  if (diffDays === 1) return 'Tomorrow';
  return `In ${diffDays} days`;
}

export function formatNextDate(dueMs: number, nowMs: number = Date.now()): string {
  const dueDate = new Date(dueMs);
  const nowDate = new Date(nowMs);
  const dueKey = `${dueDate.getFullYear()}-${dueDate.getMonth()}-${dueDate.getDate()}`;
  const todayKey = `${nowDate.getFullYear()}-${nowDate.getMonth()}-${nowDate.getDate()}`;
  if (dueKey === todayKey) return 'Today';
  const tom = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + 1);
  const tomKey = `${tom.getFullYear()}-${tom.getMonth()}-${tom.getDate()}`;
  if (dueKey === tomKey) return 'Tomorrow';
  return dueDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** When a portion comes back, in plain words: "Right away", "In 10 min", "In 3 hours", "Tomorrow", "12 Jan". */
export function formatWhen(dueMs: number, nowMs: number = Date.now()): string {
  const minutes = Math.round((dueMs - nowMs) / 60_000);
  const day = formatNextDate(dueMs, nowMs);
  if (minutes < 1) return 'Right away';
  if (minutes < 60) return `In ${minutes} min`;
  if (day !== 'Today') return day;
  const hours = Math.round(minutes / 60);
  return `In ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function uid(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Strip leading ayah numbers like "(1) " and inline footnote markers like "[2]" or "[১]"
 * strictly for display when footnotes are collapsed. Stored translation text stays verbatim.
 */
export function cleanCueDisplayText(raw: string): string {
  return raw
    .replace(/^\s*\([0-9\u0660-\u0669\u09E6-\u09EF]+\)\s*/, '')
    .replace(/\s*\[[0-9\u0660-\u0669\u09E6-\u09EF]+\]/g, '')
    .replace(/\s+([,.;:!?।])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** True when a translation ends mid-sentence so the UI can show a visual ellipsis outside source text. */
export function endsMidSentence(text: string): boolean {
  return /[,;:\-]$/.test(text.trim());
}
