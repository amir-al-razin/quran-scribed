import type { AnswerMethod, Attempt, Mark, Rating } from '../types';
import {
  MARKS,
  MAX_ATTEMPTS,
  MAX_CARDS,
  MAX_JSON_DEPTH,
  MAX_JSON_NODES,
  MAX_MARKS,
  RATINGS,
} from './constants';
import type { JsonObject, JsonValue, LearningCard } from './types';
import { assertValidRange, hasOwn, isPlainObject } from './util';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_STRING_LENGTH = 2_000_000;

const CARD_KEYS = [
  'id',
  'range',
  'createdAt',
  'due',
  'state',
  'stability',
  'stabilityFast',
  'difficulty',
  'reps',
  'lapses',
  'scheduledDays',
  'learningStep',
  'lastReviewAt',
  'scheduleStatus',
] as const;

const ATTEMPT_KEYS = ['id', 'at', 'range', 'input', 'marks', 'hintsUsed', 'rating'] as const;
const ATTEMPT_KEYS_ALLOWED = [...ATTEMPT_KEYS, 'how', 'ms'] as const;
const RANGE_KEYS = ['surah', 'from', 'to'] as const;
const METHODS: readonly AnswerMethod[] = ['letters', 'canvas', 'paper', 'words'];
const INPUTS: readonly Attempt['input'][] = [...METHODS, 'recite-order-drill'];

export function assertAllowedKeys(
  obj: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
  required: readonly string[] = allowed,
): void {
  for (const key of Object.keys(obj)) {
    if (DANGEROUS_KEYS.has(key)) throw new Error(`${path}: forbidden field name "${key}"`);
    if (!allowed.includes(key)) throw new Error(`${path}: unexpected field "${key}"`);
  }
  for (const key of required) {
    if (!hasOwn(obj, key)) throw new Error(`${path}: missing field "${key}"`);
  }
}

function assertRecord(value: unknown, path: string): Record<string, unknown> {
  if (!isPlainObject(value)) throw new Error(`${path}: expected a plain object`);
  return value;
}

function assertFiniteNumber(value: unknown, path: string, opts: { min?: number; integer?: boolean } = {}): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${path}: expected a finite number`);
  }
  if (opts.min !== undefined && value < opts.min) {
    throw new Error(`${path}: must be at least ${opts.min}`);
  }
  if (opts.integer && !Number.isInteger(value)) {
    throw new Error(`${path}: expected an integer`);
  }
  return value;
}

function assertString(value: unknown, path: string, maxLength: number): string {
  if (typeof value !== 'string') throw new Error(`${path}: expected a string`);
  if (value.length === 0) throw new Error(`${path}: must not be empty`);
  if (value.length > maxLength) throw new Error(`${path}: must be at most ${maxLength} characters`);
  return value;
}

export function validateRangeValue(value: unknown, path: string): { surah: number; from: number; to: number } {
  const obj = assertRecord(value, path);
  assertAllowedKeys(obj, RANGE_KEYS, path);
  try {
    return assertValidRange(obj, path);
  } catch (err) {
    throw new Error(err instanceof Error ? err.message : `${path}: invalid range`);
  }
}

const SAFE_ID_PATTERN = /^[a-zA-Z0-9:_.,-]+$/;
const VALID_CUE_LANGS = new Set(['en', 'bn']);
const VALID_THEMES = new Set(['system', 'light', 'dark']);
const VALID_PALETTES = new Set(['ink', 'lapis', 'plum']);
const VALID_INPUT_MODES = new Set(['finger-too', 'stylus-only']);
const VALID_PRACTICE_MODES = new Set(['letters', 'canvas', 'paper']);
const VALID_COMPOSE_LEVELS = new Set(['letters', 'full']);
const VALID_FEEDBACK_STYLES = new Set(['memory', 'guided']);
const VALID_HANDWRITING_AUTO = new Set(['ask', 'off', 'on']);
const REMINDER_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function assertSafeId(value: unknown, path: string, maxLength: number): string {
  const id = assertString(value, path, maxLength);
  if (!SAFE_ID_PATTERN.test(id)) {
    throw new Error(`${path}: contains invalid characters`);
  }
  return id;
}

export function validateCardValue(value: unknown, path = 'card'): LearningCard {
  const obj = assertRecord(value, path);
  assertAllowedKeys(obj, CARD_KEYS, path);
  const range = validateRangeValue(obj.range, `${path}.range`);
  const id = assertSafeId(obj.id, `${path}.id`, 200);
  const createdAt = assertFiniteNumber(obj.createdAt, `${path}.createdAt`, { min: 0 });
  const due = assertFiniteNumber(obj.due, `${path}.due`, { min: 0 });
  const state = assertFiniteNumber(obj.state, `${path}.state`, { min: 0, integer: true });
  if (state > 3) throw new Error(`${path}.state: must be 0, 1, 2 or 3`);
  const stability = assertFiniteNumber(obj.stability, `${path}.stability`, { min: 0 });
  const stabilityFast = assertFiniteNumber(obj.stabilityFast, `${path}.stabilityFast`, { min: 0 });
  const difficulty = assertFiniteNumber(obj.difficulty, `${path}.difficulty`, { min: 0 });
  const reps = assertFiniteNumber(obj.reps, `${path}.reps`, { min: 0, integer: true });
  const lapses = assertFiniteNumber(obj.lapses, `${path}.lapses`, { min: 0, integer: true });
  const scheduledDays = assertFiniteNumber(obj.scheduledDays, `${path}.scheduledDays`, { min: 0 });
  const learningStep = assertFiniteNumber(obj.learningStep, `${path}.learningStep`, {
    min: 0,
    integer: true,
  });
  let lastReviewAt: number | null;
  if (obj.lastReviewAt === null) {
    lastReviewAt = null;
  } else {
    lastReviewAt = assertFiniteNumber(obj.lastReviewAt, `${path}.lastReviewAt`, { min: 0 });
  }
  const scheduleStatus = assertString(obj.scheduleStatus, `${path}.scheduleStatus`, 32);
  return {
    id,
    range,
    createdAt,
    due,
    state,
    stability,
    stabilityFast,
    difficulty,
    reps,
    lapses,
    scheduledDays,
    learningStep,
    lastReviewAt,
    scheduleStatus,
  };
}

export function validateAttemptValue(value: unknown, path = 'attempt'): Attempt {
  const obj = assertRecord(value, path);
  assertAllowedKeys(obj, ATTEMPT_KEYS_ALLOWED, path, ATTEMPT_KEYS);
  const id = assertSafeId(obj.id, `${path}.id`, 200);
  const at = assertFiniteNumber(obj.at, `${path}.at`, { min: 0 });
  const range = validateRangeValue(obj.range, `${path}.range`);
  if (typeof obj.input !== 'string' || !INPUTS.includes(obj.input as Attempt['input'])) {
    throw new Error(`${path}.input: expected one of ${INPUTS.join(', ')}`);
  }
  if (!Array.isArray(obj.marks)) throw new Error(`${path}.marks: expected an array`);
  if (obj.marks.length > MAX_MARKS) {
    throw new Error(`${path}.marks: at most ${MAX_MARKS} marks are allowed`);
  }
  const marks: Mark[] = obj.marks.map((mark, i) => {
    if (typeof mark !== 'string' || !MARKS.includes(mark as Mark)) {
      throw new Error(`${path}.marks[${i}]: expected correct, close or wrong`);
    }
    return mark as Mark;
  });
  const hintsUsed = assertFiniteNumber(obj.hintsUsed, `${path}.hintsUsed`, {
    min: 0,
    integer: true,
  });
  if (hintsUsed > 100000) throw new Error(`${path}.hintsUsed: value is unreasonably large`);
  if (typeof obj.rating !== 'string' || !RATINGS.includes(obj.rating as Rating)) {
    throw new Error(`${path}.rating: expected again, hard, good or easy`);
  }
  let how: AnswerMethod[] | undefined;
  if (obj.how !== undefined) {
    if (
      !Array.isArray(obj.how) ||
      obj.how.length !== range.to - range.from + 1 ||
      !obj.how.every((m) => METHODS.includes(m as AnswerMethod))
    ) {
      throw new Error(`${path}.how: expected one way of answering for each ayah`);
    }
    how = [...(obj.how as AnswerMethod[])];
  }
  const ms = obj.ms === undefined ? undefined : assertFiniteNumber(obj.ms, `${path}.ms`, { min: 0 });
  return {
    id,
    at,
    range,
    input: obj.input as Attempt['input'],
    ...(how ? { how } : {}),
    marks,
    hintsUsed,
    rating: obj.rating as Rating,
    ...(ms === undefined ? {} : { ms }),
  };
}

export function validateCardsArray(value: unknown, path = 'cards'): LearningCard[] {
  if (!Array.isArray(value)) throw new Error(`${path}: expected an array`);
  if (value.length > MAX_CARDS) throw new Error(`${path}: at most ${MAX_CARDS} cards are allowed`);
  const cards: LearningCard[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < value.length; i++) {
    const card = validateCardValue(value[i], `${path}[${i}]`);
    if (seen.has(card.id)) throw new Error(`${path}[${i}].id: duplicate card id "${card.id}"`);
    seen.add(card.id);
    cards.push(card);
  }
  return cards;
}

export function validateAttemptsArray(value: unknown, path = 'attempts'): Attempt[] {
  if (!Array.isArray(value)) throw new Error(`${path}: expected an array`);
  if (value.length > MAX_ATTEMPTS) {
    throw new Error(`${path}: at most ${MAX_ATTEMPTS} attempts are allowed`);
  }
  const attempts: Attempt[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < value.length; i++) {
    const attempt = validateAttemptValue(value[i], `${path}[${i}]`);
    if (seen.has(attempt.id)) {
      throw new Error(`${path}[${i}].id: duplicate attempt id "${attempt.id}"`);
    }
    seen.add(attempt.id);
    attempts.push(attempt);
  }
  return attempts;
}

interface JsonState {
  nodes: number;
  seen: WeakSet<object>;
}

function validateJsonInner(value: unknown, path: string, state: JsonState, depth: number): JsonValue {
  if (depth > MAX_JSON_DEPTH) throw new Error(`${path}: JSON is nested too deeply`);
  state.nodes++;
  if (state.nodes > MAX_JSON_NODES) throw new Error(`${path}: JSON has too many values`);
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`${path}: expected a finite number`);
    return value;
  }
  if (typeof value === 'string') {
    if (value.length > MAX_STRING_LENGTH) throw new Error(`${path}: string is too long`);
    return value;
  }
  if (Array.isArray(value)) {
    if (state.seen.has(value)) throw new Error(`${path}: circular reference`);
    state.seen.add(value);
    const out: JsonValue[] = [];
    for (let i = 0; i < value.length; i++) {
      out.push(validateJsonInner(value[i], `${path}[${i}]`, state, depth + 1));
    }
    state.seen.delete(value);
    return out;
  }
  if (isPlainObject(value)) {
    if (state.seen.has(value)) throw new Error(`${path}: circular reference`);
    state.seen.add(value);
    const out: JsonObject = {};
    for (const key of Object.keys(value)) {
      if (DANGEROUS_KEYS.has(key)) throw new Error(`${path}: forbidden field name "${key}"`);
      out[key] = validateJsonInner(value[key], `${path}.${key}`, state, depth + 1);
    }
    state.seen.delete(value);
    return out;
  }
  throw new Error(`${path}: value is not JSON data`);
}

export function validateJsonValue(value: unknown, path = 'value'): JsonValue {
  return validateJsonInner(value, path, { nodes: 0, seen: new WeakSet() }, 0);
}

export function validateJsonObject(value: unknown, path: string): JsonObject {
  if (!isPlainObject(value)) throw new Error(`${path}: expected a plain object`);
  return validateJsonInner(value, path, { nodes: 0, seen: new WeakSet() }, 0) as JsonObject;
}

/** Validate known app settings enums and numeric ranges inside backups. */
export function validateSettingsObject(value: unknown, path = 'settings'): JsonObject {
  const obj = validateJsonObject(value, path);
  if (hasOwn(obj, 'cueLang') && (typeof obj.cueLang !== 'string' || !VALID_CUE_LANGS.has(obj.cueLang))) {
    throw new Error(`${path}.cueLang: expected en or bn`);
  }
  if (hasOwn(obj, 'theme') && (typeof obj.theme !== 'string' || !VALID_THEMES.has(obj.theme))) {
    throw new Error(`${path}.theme: expected system, light or dark`);
  }
  if (hasOwn(obj, 'palette') && (typeof obj.palette !== 'string' || !VALID_PALETTES.has(obj.palette))) {
    throw new Error(`${path}.palette: expected ink, lapis or plum`);
  }
  if (
    hasOwn(obj, 'inputMode') &&
    (typeof obj.inputMode !== 'string' || !VALID_INPUT_MODES.has(obj.inputMode))
  ) {
    throw new Error(`${path}.inputMode: expected finger-too or stylus-only`);
  }
  if (
    hasOwn(obj, 'practiceMode') &&
    (typeof obj.practiceMode !== 'string' || !VALID_PRACTICE_MODES.has(obj.practiceMode))
  ) {
    throw new Error(`${path}.practiceMode: expected letters, canvas or paper`);
  }
  if (
    hasOwn(obj, 'composeLevel') &&
    (typeof obj.composeLevel !== 'string' || !VALID_COMPOSE_LEVELS.has(obj.composeLevel))
  ) {
    throw new Error(`${path}.composeLevel: expected letters or full`);
  }
  if (
    hasOwn(obj, 'feedbackStyle') &&
    (typeof obj.feedbackStyle !== 'string' || !VALID_FEEDBACK_STYLES.has(obj.feedbackStyle))
  ) {
    throw new Error(`${path}.feedbackStyle: expected memory or guided`);
  }
  if (
    hasOwn(obj, 'handwritingAutoCheck') &&
    (typeof obj.handwritingAutoCheck !== 'string' || !VALID_HANDWRITING_AUTO.has(obj.handwritingAutoCheck))
  ) {
    throw new Error(`${path}.handwritingAutoCheck: expected ask, off or on`);
  }
  if (hasOwn(obj, 'lineHeight')) {
    const lh = obj.lineHeight;
    if (typeof lh !== 'number' || !Number.isFinite(lh) || lh < 48 || lh > 160) {
      throw new Error(`${path}.lineHeight: expected a number from 48 to 160`);
    }
  }
  if (hasOwn(obj, 'maxIntervalDays')) {
    const gap = obj.maxIntervalDays;
    if (typeof gap !== 'number' || !Number.isFinite(gap) || gap < 1 || gap > 365) {
      throw new Error(`${path}.maxIntervalDays: expected a number from 1 to 365`);
    }
  }
  if (
    hasOwn(obj, 'reminderTime') &&
    (typeof obj.reminderTime !== 'string' || !REMINDER_TIME_PATTERN.test(obj.reminderTime))
  ) {
    throw new Error(`${path}.reminderTime: expected HH:MM (24-hour)`);
  }
  for (const boolKey of ['notificationsEnabled', 'includeInkInBackup', 'hasSeenPersistencePrompt', 'haptics', 'hasCompletedOnboarding', 'hasSeenSmallAlifTip', 'hasSeenWordMeaningTip', 'hasSeenBlankTip', 'hasSeenMarkTip']) {
    if (hasOwn(obj, boolKey) && typeof obj[boolKey] !== 'boolean') {
      throw new Error(`${path}.${boolKey}: expected a boolean`);
    }
  }
  return obj;
}
