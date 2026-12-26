import { describe, expect, it } from 'vitest';
import { buildIcs, escapeIcsText } from './ics';

const encoder = new TextEncoder();

function unfold(ics: string): string {
  return ics.replace(/\r\n /g, '');
}

function lines(ics: string): string[] {
  expect(ics.endsWith('\r\n')).toBe(true);
  return ics.slice(0, -2).split('\r\n');
}

function utcStamp(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

describe('buildIcs', () => {
  const now = new Date(2026, 11, 26, 15, 4, 5).getTime();

  it('emits a valid CRLF calendar with floating local DTSTART and UTC DTSTAMP', () => {
    const ics = buildIcs({ hour: 7, minute: 5, title: 'Quran revision' }, now);
    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics).not.toMatch(/(?<!\r)\n/);
    expect(ics).not.toMatch(/\r(?!\n)/);

    const physical = lines(ics);
    expect(physical[0]).toBe('BEGIN:VCALENDAR');
    expect(physical[physical.length - 1]).toBe('END:VCALENDAR');
    const text = unfold(ics);
    expect(text).toContain('VERSION:2.0');
    expect(text).toContain('PRODID:-//Quran-scribed//Daily revision reminder//EN');
    expect(text).toContain('CALSCALE:GREGORIAN');
    expect(text).toContain('BEGIN:VEVENT');
    expect(text).toContain('UID:quran-scribed-0705-');
    expect(text).toContain('@quran-scribed.local');
    expect(text).toContain(`DTSTAMP:${utcStamp(now)}`);
    expect(text).toContain('DTSTART:20261226T070500');
    expect(text).toContain('RRULE:FREQ=DAILY');
    expect(text).toContain('DURATION:PT15M');
    expect(text).toContain('SUMMARY:Quran revision');
    expect(text).toContain('BEGIN:VALARM');
    expect(text).toContain('ACTION:DISPLAY');
    expect(text).toContain('TRIGGER:PT0S');
    expect(text).toContain('END:VALARM');
    expect(text).toContain('END:VEVENT');

    // DTSTART must not be UTC (no Z); DTSTAMP must be UTC.
    const dtstart = text.match(/DTSTART:([^\r\n]+)/)?.[1] ?? '';
    expect(dtstart).toMatch(/^\d{8}T\d{6}$/);
    expect(text.match(/DTSTAMP:([^\r\n]+)/)?.[1]).toMatch(/^\d{8}T\d{6}Z$/);
  });

  it('uses the local date of now and handles month/year boundaries', () => {
    const newYearsEve = new Date(2026, 11, 31, 23, 59).getTime();
    const ics = buildIcs({ hour: 0, minute: 0, title: 'New year' }, newYearsEve);
    expect(unfold(ics)).toContain('DTSTART:20261231T000000');
    expect(unfold(ics)).toContain(`DTSTAMP:${utcStamp(newYearsEve)}`);
  });

  it('escapes RFC 5545 TEXT characters', () => {
    expect(escapeIcsText('a,b;c\\d\ne\r\nf\rg')).toBe('a\\,b\\;c\\\\d\\ne\\nf\\ng');
    const title = 'Revise, write; back\\slash\nnew line';
    const ics = buildIcs({ hour: 20, minute: 0, title }, now);
    const text = unfold(ics);
    const expected = `SUMMARY:${escapeIcsText(title)}`;
    expect(text).toContain(expected);
    // No raw newline inside the SUMMARY value.
    const summaryLine = lines(ics).find((l) => l.startsWith('SUMMARY:'));
    expect(summaryLine).toBe(expected);
    expect(summaryLine).not.toContain('\n');
  });

  it('folds long multi-byte lines to at most 75 octets without splitting UTF-8', () => {
    const title = 'مراجعة الحفظ ' + 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ '.repeat(12) + '📖📖📖';
    const ics = buildIcs({ hour: 6, minute: 30, title }, now);
    const physical = lines(ics);
    for (const line of physical) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }
    // The whole file must still be valid UTF-8 and unfold to the full escaped title.
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(encoder.encode(ics));
    expect(decoded).toBe(ics);
    const text = unfold(ics);
    expect(text).toContain(`SUMMARY:${escapeIcsText(title)}`);
    expect(text).toContain(`DESCRIPTION:${escapeIcsText(title)}`);
    // Continuation lines start with one space.
    expect(physical.some((l) => l.startsWith(' '))).toBe(true);
  });

  it('produces a stable UID for the same reminder and a different one when the title changes', () => {
    const a = buildIcs({ hour: 7, minute: 0, title: 'Revision' }, now);
    const b = buildIcs({ hour: 7, minute: 0, title: 'Revision' }, now + 86_400_000);
    const c = buildIcs({ hour: 7, minute: 0, title: 'Revision two' }, now);
    const uid = (s: string) => unfold(s).match(/UID:([^\r\n]+)/)?.[1];
    expect(uid(a)).toBe(uid(b));
    expect(uid(a)).not.toBe(uid(c));
  });

  it('falls back to a readable title when the title is blank', () => {
    const ics = buildIcs({ hour: 7, minute: 0, title: '   ' }, now);
    expect(unfold(ics)).toContain('SUMMARY:Quran revision');
  });

  it('rejects invalid hours, minutes and titles', () => {
    expect(() => buildIcs({ hour: -1, minute: 0, title: 'x' }, now)).toThrow();
    expect(() => buildIcs({ hour: 24, minute: 0, title: 'x' }, now)).toThrow();
    expect(() => buildIcs({ hour: 1.5, minute: 0, title: 'x' }, now)).toThrow();
    expect(() => buildIcs({ hour: 1, minute: 60, title: 'x' }, now)).toThrow();
    expect(() => buildIcs({ hour: 1, minute: -1, title: 'x' }, now)).toThrow();
    expect(() => buildIcs({ hour: 1, minute: 0, title: 5 as unknown as string }, now)).toThrow();
  });
});
