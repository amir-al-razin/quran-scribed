import {
  dateChrono,
  defineScheduler,
  Rating as FsrsRating,
  type DefaultSchedulerCard,
} from 'ts-fsrs';
import {
  defaultLearningSteps,
  defaultRelearningSteps,
  schedulerDesiredRetentionMiddleware,
  schedulerFuzzingMiddleware,
  schedulerLearningStepsMiddleware,
  schedulerMaximumIntervalMiddleware,
  schedulerMonotonicIntervalMiddleware,
  schedulerScheduledDaysMiddleware,
  schedulerStatsMiddleware,
} from 'ts-fsrs/middlewares';
import { FSRS7_DEFAULT_WEIGHTS, FSRS7Model } from 'ts-fsrs/models/fsrs-7';
import type { AyahRange, Rating } from '../types';
import { DEFAULT_MAX_GAP_DAYS, RATINGS, TARGET_RETENTION } from './constants';
import type {
  LearningCard,
  NewCardOptions,
  SchedulerOptions,
  TimeInput,
} from './types';
import {
  assertValidRange,
  cloneRange,
  compareMushafCards,
  isDueCard,
  toMs,
} from './util';
import { validateCardValue } from './validation';

const schedulerDefinition = defineScheduler({ model: FSRS7Model, chrono: dateChrono }).use(
  schedulerDesiredRetentionMiddleware,
  schedulerFuzzingMiddleware,
  schedulerStatsMiddleware,
  schedulerScheduledDaysMiddleware,
  schedulerLearningStepsMiddleware,
  schedulerMaximumIntervalMiddleware,
  schedulerMonotonicIntervalMiddleware,
);

type Scheduler = ReturnType<typeof schedulerDefinition.create>;

const schedulerCache = new Map<number, Scheduler>();

function resolveMaxGapDays(options?: SchedulerOptions): number {
  const raw = options?.maxGapDays ?? DEFAULT_MAX_GAP_DAYS;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 1) {
    throw new RangeError('maxGapDays must be a finite number of at least 1 day');
  }
  if (raw > 36500) throw new RangeError('maxGapDays must be at most 36500 days');
  return raw;
}

function getScheduler(options?: SchedulerOptions): Scheduler {
  const maxGapDays = resolveMaxGapDays(options);
  let scheduler = schedulerCache.get(maxGapDays);
  if (!scheduler) {
    scheduler = schedulerDefinition.create({
      config: {
        fractionalDays: true,
        weights: [...FSRS7_DEFAULT_WEIGHTS],
        enableShortTerm: true,
        desiredRetention: TARGET_RETENTION,
        learningSteps: Array.from(defaultLearningSteps),
        relearningSteps: Array.from(defaultRelearningSteps),
        allowModelOverride: true,
        enableFuzz: false,
        maximumInterval: maxGapDays,
        clearStatsOnForget: true,
      },
    });
    schedulerCache.set(maxGapDays, scheduler);
  }
  return scheduler;
}

function ratingToFsrs(rating: Rating): 1 | 2 | 3 | 4 {
  switch (rating) {
    case 'again':
      return FsrsRating.Again;
    case 'hard':
      return FsrsRating.Hard;
    case 'good':
      return FsrsRating.Good;
    case 'easy':
      return FsrsRating.Easy;
    default:
      throw new TypeError(`Unknown rating "${String(rating)}"`);
  }
}

function fsrsToRating(grade: number): Rating | null {
  switch (grade) {
    case FsrsRating.Again:
      return 'again';
    case FsrsRating.Hard:
      return 'hard';
    case FsrsRating.Good:
      return 'good';
    case FsrsRating.Easy:
      return 'easy';
    default:
      return null;
  }
}

function toFsrsCard(card: LearningCard): DefaultSchedulerCard {
  return {
    cardId: card.id,
    dueAt: new Date(card.due),
    lastReviewAt: card.lastReviewAt === null ? null : new Date(card.lastReviewAt),
    state: card.state as DefaultSchedulerCard['state'],
    stability: card.stability,
    stabilityFast: card.stabilityFast,
    difficulty: card.difficulty,
    reps: card.reps,
    lapses: card.lapses,
    scheduledDays: card.scheduledDays,
    learningStep: card.learningStep,
    scheduleStatus: card.scheduleStatus as DefaultSchedulerCard['scheduleStatus'],
  };
}

function fromFsrsCard(
  fc: DefaultSchedulerCard,
  base: { id: string; range: AyahRange; createdAt: number },
  due: number,
): LearningCard {
  return {
    id: base.id,
    range: cloneRange(base.range),
    createdAt: base.createdAt,
    due,
    state: fc.state,
    stability: fc.stability,
    stabilityFast: fc.stabilityFast,
    difficulty: fc.difficulty,
    reps: fc.reps,
    lapses: fc.lapses,
    scheduledDays: fc.scheduledDays,
    learningStep: fc.learningStep,
    lastReviewAt: fc.lastReviewAt === null ? null : fc.lastReviewAt.getTime(),
    scheduleStatus: fc.scheduleStatus,
  };
}

/**
 * Never feed ts-fsrs a time before the card's last review/creation: moving the
 * device clock backwards would otherwise produce negative elapsed days.
 */
function effectiveReviewTime(card: LearningCard, nowMs: number): number {
  let floor = -Infinity;
  if (card.lastReviewAt !== null && Number.isFinite(card.lastReviewAt)) {
    floor = Math.max(floor, card.lastReviewAt);
  }
  if (Number.isFinite(card.createdAt)) floor = Math.max(floor, card.createdAt);
  return Number.isFinite(floor) ? Math.max(nowMs, floor) : nowMs;
}

export function newCard(range: AyahRange, now: TimeInput, options: NewCardOptions = {}): LearningCard {
  const validRange = assertValidRange(range, 'range');
  const nowMs = toMs(now, 'now');
  const id = options.id ?? `card:${validRange.surah}:${validRange.from}:${validRange.to}:${nowMs}`;
  if (typeof id !== 'string' || id.length === 0 || id.length > 200) {
    throw new TypeError('id must be a non-empty string of at most 200 characters');
  }
  const scheduler = getScheduler(options);
  const fc = scheduler.newCard({ now: new Date(nowMs), cardId: id });
  return fromFsrsCard(fc, { id, range: validRange, createdAt: nowMs }, fc.dueAt.getTime());
}

/**
 * Next due timestamp (epoch ms) for each of the four ratings, without mutating
 * the card. An "again" card is due immediately so it returns in the same
 * session; dueCards also treats anything later today as due today.
 */
export function previewRatings(
  card: LearningCard,
  now: TimeInput,
  options: SchedulerOptions = {},
): Record<Rating, number> {
  const validCard = validateCardValue(card, 'card');
  const nowMs = toMs(now, 'now');
  const effectiveNow = effectiveReviewTime(validCard, nowMs);
  const scheduler = getScheduler(options);
  const preview = scheduler.preview({
    card: toFsrsCard(validCard),
    now: new Date(effectiveNow),
  });
  const result = {} as Record<Rating, number>;
  for (const item of preview) {
    const rating = fsrsToRating(item.grade);
    if (!rating) continue;
    const due = item.card.dueAt.getTime();
    result[rating] = rating === 'again' ? effectiveNow : due;
  }
  for (const rating of RATINGS) {
    if (typeof result[rating] !== 'number' || !Number.isFinite(result[rating])) {
      throw new Error(`ts-fsrs did not return a preview for rating "${rating}"`);
    }
  }
  return result;
}

/** Apply a rating and return a new card; the input card is never mutated. */
export function applyRating(
  card: LearningCard,
  rating: Rating,
  now: TimeInput,
  options: SchedulerOptions = {},
): LearningCard {
  const validCard = validateCardValue(card, 'card');
  if (!RATINGS.includes(rating)) {
    throw new TypeError(`rating must be one of ${RATINGS.join(', ')}`);
  }
  const nowMs = toMs(now, 'now');
  const effectiveNow = effectiveReviewTime(validCard, nowMs);
  const scheduler = getScheduler(options);
  const result = scheduler.review({
    card: toFsrsCard(validCard),
    grade: ratingToFsrs(rating),
    now: new Date(effectiveNow),
  });
  const due = rating === 'again' ? effectiveNow : result.card.dueAt.getTime();
  return fromFsrsCard(
    result.card,
    { id: validCard.id, range: validCard.range, createdAt: validCard.createdAt },
    due,
  );
}

/** How likely the portion is still remembered, from 0 to 1. One that was never practised counts as forgotten. */
export function recallChance(card: LearningCard, now: TimeInput): number {
  if (card.lastReviewAt === null || card.stability <= 0) return 0;
  const days = Math.max(0, toMs(now, 'now') - card.lastReviewAt) / 86_400_000;
  return getScheduler().model.forgettingCurve(
    { stability: card.stability, stabilityFast: card.stabilityFast, difficulty: card.difficulty },
    days,
  );
}

/** Due cards in mushaf order: surah, then ayah range, then due, then id. */
export function dueCards(cards: LearningCard[], now: TimeInput): LearningCard[] {
  if (!Array.isArray(cards)) throw new TypeError('cards must be an array');
  const nowMs = toMs(now, 'now');
  return cards
    .filter((card) => card && typeof card === 'object' && isDueCard(card, nowMs))
    .slice()
    .sort(compareMushafCards);
}

/**
 * Cards to offer now. A portion already practised today whose next short step is still ahead
 * (for example ten minutes later) rests until then, so finishing it does not ask for it again at once.
 */
export function dueNowCards(cards: LearningCard[], now: TimeInput): LearningCard[] {
  const nowMs = toMs(now, 'now');
  const today = new Date(nowMs).toDateString();
  return dueCards(cards, now).filter(
    (c) => c.due <= nowMs || c.lastReviewAt === null || new Date(c.lastReviewAt).toDateString() !== today,
  );
}
