import { describe, expect, it } from 'vitest';
import type { Attempt } from '../types';
import { exportBackup, newCard, newPlan, parseBackup, parsePlan } from './index';

const NOW = new Date(2026, 0, 10, 12).getTime();

function validAttempt(overrides: Partial<Attempt> = {}): Attempt {
  return {
    id: 'a1',
    at: NOW,
    range: { surah: 1, from: 1, to: 3 },
    input: 'canvas',
    marks: ['correct', 'close', 'wrong'],
    hintsUsed: 1,
    rating: 'hard',
    ...overrides,
  };
}

function makeData() {
  return {
    cards: [newCard({ surah: 1, from: 1, to: 3 }, NOW, { id: 'c1' })],
    attempts: [validAttempt()],
    settings: { theme: 'dark', nested: { a: [1, 2, true, null, 'x'] } },
    extras: { wordStats: [{ id: '1:1:0', wrongCount: 2 }] },
  };
}

function backupObject(): Record<string, unknown> {
  return JSON.parse(exportBackup(makeData(), NOW)) as Record<string, unknown>;
}

describe('exportBackup and parseBackup', () => {
  it('round-trips cards, attempts, settings and extras with a schema version', () => {
    const data = makeData();
    const text = exportBackup(data, NOW);
    expect(text.endsWith('\n')).toBe(true);
    const parsed = parseBackup(text);
    expect(parsed.app).toBe('quran-scribe');
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.exportedAt).toBe(NOW);
    expect(parsed.cards).toEqual(data.cards);
    expect(parsed.attempts).toEqual(data.attempts);
    expect(parsed.settings).toEqual(data.settings);
    expect(parsed.extras).toEqual(data.extras);
  });

  it('defaults optional settings and extras and accepts a BOM', () => {
    const minimal = exportBackup({ cards: [], attempts: [] }, NOW);
    const parsed = parseBackup('\uFEFF' + minimal);
    expect(parsed.settings).toEqual({});
    expect(parsed.extras).toBeUndefined();
    expect(parsed.cards).toEqual([]);
    expect(parsed.attempts).toEqual([]);
  });

  it('carries the daily plan, and reads an old backup without one', () => {
    const plan = newPlan('surah', [{ surah: 67, from: 1, to: 30 }], 3, NOW);
    const data = makeData();
    const saved = exportBackup({ ...data, extras: { ...data.extras, plan: JSON.parse(JSON.stringify(plan)) } }, NOW);
    expect(parsePlan(parseBackup(saved).extras?.plan)).toEqual(plan);
    expect(parsePlan(parseBackup(exportBackup(data, NOW)).extras?.plan)).toBeNull();
  });

  it('still reads data that holds a streak from an older version', () => {
    const old = backupObject();
    old.settings = { theme: 'dark', streak: { current: 7, longest: 12, lastDay: '2026-01-09' } };
    old.extras = { streak: 7 };
    const parsed = parseBackup(JSON.stringify(old));
    expect(parsed.cards).toHaveLength(1);
    expect(parsed.attempts).toHaveLength(1);
    expect(parsed.settings).toMatchObject({ theme: 'dark' });
  });

  it('imports legacy backups created before the rename (app: "quran-scribed")', () => {
    const legacy = backupObject();
    legacy.app = 'quran-scribed';
    const parsed = parseBackup(JSON.stringify(legacy));
    expect(parsed.app).toBe('quran-scribed');
    expect(parsed.cards).toHaveLength(1);
    expect(parsed.attempts).toHaveLength(1);
  });

  it('rejects broken JSON and wrong envelopes with clear errors', () => {
    expect(() => parseBackup('')).toThrow(/empty/i);
    expect(() => parseBackup('   ')).toThrow(/empty/i);
    expect(() => parseBackup('{nope')).toThrow(/not valid JSON/i);
    expect(() => parseBackup('[]')).toThrow(/JSON object/i);
    expect(() => parseBackup('"hello"')).toThrow(/JSON object/i);
    expect(() => parseBackup(42 as unknown as string)).toThrow(/string/i);

    const wrongApp = backupObject();
    wrongApp.app = 'other-app';
    expect(() => parseBackup(JSON.stringify(wrongApp))).toThrow(/not a Quran Scribe backup/i);

    const missingVersion = backupObject();
    delete missingVersion.schemaVersion;
    expect(() => parseBackup(JSON.stringify(missingVersion))).toThrow(/missing field "schemaVersion"/i);

    const futureVersion = backupObject();
    futureVersion.schemaVersion = 2;
    expect(() => parseBackup(JSON.stringify(futureVersion))).toThrow(/Unsupported backup schema version 2/);

    const extraTop = backupObject();
    extraTop.surprise = true;
    expect(() => parseBackup(JSON.stringify(extraTop))).toThrow(/unexpected field "surprise"/i);

    const badExportedAt = backupObject();
    badExportedAt.exportedAt = -1;
    expect(() => parseBackup(JSON.stringify(badExportedAt))).toThrow(/exportedAt/i);

    const missingCards = backupObject();
    delete missingCards.cards;
    expect(() => parseBackup(JSON.stringify(missingCards))).toThrow(/missing field "cards"/i);
  });

  it('fully validates cards', () => {
    const badRange = backupObject();
    (badRange.cards as Array<Record<string, unknown>>)[0].range = { surah: 2, from: 1, to: 287 };
    expect(() => parseBackup(JSON.stringify(badRange))).toThrow(/cards\[0\]\.range\.to/);

    const extraField = backupObject();
    (extraField.cards as Array<Record<string, unknown>>)[0].extra = 1;
    expect(() => parseBackup(JSON.stringify(extraField))).toThrow(/unexpected field "extra"/);

    const duplicate = backupObject();
    const card = (duplicate.cards as Array<Record<string, unknown>>)[0];
    (duplicate.cards as Array<Record<string, unknown>>).push({ ...card });
    expect(() => parseBackup(JSON.stringify(duplicate))).toThrow(/duplicate card id/i);

    const badState = backupObject();
    (badState.cards as Array<Record<string, unknown>>)[0].state = 9;
    expect(() => parseBackup(JSON.stringify(badState))).toThrow(/cards\[0\]\.state/);

    const negative = backupObject();
    (negative.cards as Array<Record<string, unknown>>)[0].stability = -1;
    expect(() => parseBackup(JSON.stringify(negative))).toThrow(/stability/);
  });

  it('fully validates attempts', () => {
    const badMark = backupObject();
    (badMark.attempts as Array<Record<string, unknown>>)[0].marks = ['correct', 'maybe'];
    expect(() => parseBackup(JSON.stringify(badMark))).toThrow(/attempts\[0\]\.marks\[1\]/);

    const badRating = backupObject();
    (badRating.attempts as Array<Record<string, unknown>>)[0].rating = 'perfect';
    expect(() => parseBackup(JSON.stringify(badRating))).toThrow(/attempts\[0\]\.rating/);

    const badInput = backupObject();
    (badInput.attempts as Array<Record<string, unknown>>)[0].input = 'microphone';
    expect(() => parseBackup(JSON.stringify(badInput))).toThrow(/attempts\[0\]\.input/);

    const badHints = backupObject();
    (badHints.attempts as Array<Record<string, unknown>>)[0].hintsUsed = 1.5;
    expect(() => parseBackup(JSON.stringify(badHints))).toThrow(/hintsUsed/);

    const extra = backupObject();
    (extra.attempts as Array<Record<string, unknown>>)[0].oops = true;
    expect(() => parseBackup(JSON.stringify(extra))).toThrow(/unexpected field "oops"/);

    const duplicate = backupObject();
    const a = (duplicate.attempts as Array<Record<string, unknown>>)[0];
    (duplicate.attempts as Array<Record<string, unknown>>).push({ ...a });
    expect(() => parseBackup(JSON.stringify(duplicate))).toThrow(/duplicate attempt id/i);
  });

  it('rejects hostile keys, deep nesting, circular data and non-JSON values', () => {
    const protoJson = JSON.stringify({
      ...backupObject(),
      settings: JSON.parse('{"__proto__":{"polluted":true}}'),
    });
    expect(() => parseBackup(protoJson)).toThrow(/forbidden field name "__proto__"/);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const constructorJson = JSON.stringify({
      ...backupObject(),
      extras: JSON.parse('{"constructor":{"prototype":{"x":1}}}'),
    });
    expect(() => parseBackup(constructorJson)).toThrow(/forbidden field name "constructor"/);

    const topProto = `{"__proto__":{"x":1},"app":"quran-scribed","schemaVersion":1,"exportedAt":1,"cards":[],"attempts":[]}`;
    expect(() => parseBackup(topProto)).toThrow(/forbidden field name "__proto__"/);

    let deep: unknown = 1;
    for (let i = 0; i < 40; i++) deep = [deep];
    const deepJson = JSON.stringify({ ...backupObject(), settings: { deep } });
    expect(() => parseBackup(deepJson)).toThrow(/nested too deeply/);

    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() =>
      exportBackup({
        cards: [],
        attempts: [],
        settings: { circular } as never,
      }),
    ).toThrow(/circular/i);

    expect(() =>
      exportBackup({
        cards: [],
        attempts: [],
        settings: { fn: (() => 1) as never },
      }),
    ).toThrow(/not JSON data/i);

    expect(() =>
      exportBackup({
        cards: [],
        attempts: [],
        settings: { n: Number.NaN },
      }),
    ).toThrow(/finite number/i);
  });

  it('validates data on export as well as import', () => {
    expect(() =>
      exportBackup({
        cards: [newCard({ surah: 1, from: 1, to: 1 }, NOW), newCard({ surah: 1, from: 1, to: 1 }, NOW)],
        attempts: [],
      }),
    ).toThrow(/duplicate card id/i);
    expect(() =>
      exportBackup({
        cards: [],
        attempts: [validAttempt({ rating: 'nope' as Attempt['rating'] })],
      }),
    ).toThrow(/rating/);
    expect(() =>
      exportBackup({ cards: [], attempts: [], surprise: true } as never),
    ).toThrow(/unexpected field "surprise"/);
    expect(() =>
      exportBackup({ cards: [] } as never),
    ).toThrow(/missing field "attempts"/);
  });

  it('rejects oversized backup files before parsing them', () => {
    const huge = 'x'.repeat(16 * 1024 * 1024 + 1);
    expect(() => parseBackup(huge)).toThrow(/too large/i);
  });
});

it('rejects hostile ids and invalid settings enums or ranges in backups', () => {
  const card = newCard({ surah: 1, from: 1, to: 1 }, 1700000000000);
  const badCard = { ...card, id: '<img src=x onerror=alert(1)>' };
  const badIdJson = JSON.stringify({
    app: 'quran-scribed',
    schemaVersion: 1,
    exportedAt: 1700000000000,
    cards: [badCard],
    attempts: [],
    settings: {},
  });
  expect(() => parseBackup(badIdJson)).toThrow(/invalid characters/i);

  const badSettingsJson = JSON.stringify({
    app: 'quran-scribed',
    schemaVersion: 1,
    exportedAt: 1700000000000,
    cards: [card],
    attempts: [],
    settings: { cueLang: '<script>alert(1)</script>' },
  });
  expect(() => parseBackup(badSettingsJson)).toThrow(/cueLang/i);

  const badGapJson = JSON.stringify({
    app: 'quran-scribed',
    schemaVersion: 1,
    exportedAt: 1700000000000,
    cards: [card],
    attempts: [],
    settings: { maxIntervalDays: 9999 },
  });
  expect(() => parseBackup(badGapJson)).toThrow(/maxIntervalDays/i);
});
