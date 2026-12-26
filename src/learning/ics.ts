import type { IcsOptions, TimeInput } from './types';
import { pad2, toMs } from './util';

const encoder = new TextEncoder();

/** RFC 5545 TEXT escaping. */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\r\n|\r/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

/**
 * Fold a content line to at most 75 octets per physical line (RFC 5545
 * section 3.1), never splitting a UTF-8 code point. Continuation lines start
 * with one space, which counts toward their 75-octet limit.
 */
export function foldIcsLine(line: string): string {
  if (encoder.encode(line).length <= 75) return line;
  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const bytes = encoder.encode(ch).length;
    if (currentBytes + bytes > limit && current.length > 0) {
      chunks.push(current);
      current = ch;
      currentBytes = bytes;
      limit = 74;
    } else {
      current += ch;
      currentBytes += bytes;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks.join('\r\n ');
}

function formatLocalDateTime(ms: number): string {
  const d = new Date(ms);
  return (
    `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}` +
    `T${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`
  );
}

function formatUtcDateTime(ms: number): string {
  const d = new Date(ms);
  return (
    `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}` +
    `T${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`
  );
}

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Daily repeating VEVENT in floating local time (no TZID/Z), with a DISPLAY
 * alarm at the event time. Returned with CRLF line endings and RFC 5545
 * byte-folding. `now` is optional for deterministic tests.
 */
export function buildIcs(options: IcsOptions, now: TimeInput = Date.now()): string {
  if (!options || typeof options !== 'object') {
    throw new TypeError('buildIcs expects { hour, minute, title }');
  }
  const { hour, minute, title } = options;
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new RangeError('hour must be an integer from 0 to 23');
  }
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) {
    throw new RangeError('minute must be an integer from 0 to 59');
  }
  if (typeof title !== 'string') throw new TypeError('title must be a string');
  const nowMs = toMs(now, 'now');

  const safeTitle = title.trim() === '' ? 'Quran revision' : title;
  const escapedTitle = escapeIcsText(safeTitle);
  const stamp = new Date(nowMs);
  const startMs = new Date(
    stamp.getFullYear(),
    stamp.getMonth(),
    stamp.getDate(),
    hour,
    minute,
    0,
    0,
  ).getTime();
  // Keep existing UID format so re-importing the calendar file updates rather than duplicates events.
  const uid = `quran-scribed-${pad2(hour)}${pad2(minute)}-${fnv1a(`${hour}:${minute}:${safeTitle}`)}@quran-scribed.local`;

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Quran Scribe//Daily revision reminder//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${formatUtcDateTime(nowMs)}`,
    `DTSTART:${formatLocalDateTime(startMs)}`,
    'DURATION:PT15M',
    'RRULE:FREQ=DAILY',
    `SUMMARY:${escapedTitle}`,
    `DESCRIPTION:${escapedTitle}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapedTitle}`,
    'TRIGGER:PT0S',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}
