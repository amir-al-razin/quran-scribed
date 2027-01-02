/**
 * Single seam importing the real Data, Compare, Recognition, Learning and Compose modules.
 */
import * as realData from '../data/index';
import * as realCompare from '../compare/index';
import * as realRecognition from '../recognition/index';
import * as realLearning from '../learning/index';
import * as realCompose from '../compose/index';

export const moduleStatus = {
  data: 'real' as const,
  compare: 'real' as const,
  recognition: 'real' as const,
  learning: 'real' as const,
  compose: 'real' as const,
};

export const {
  getSurahs,
  getAyah,
  getTranslation,
  getPage,
  getMushafPage,
  pageFontFamily,
  pageFontUrl,
  isPageFontReady,
  loadPageFont,
  pageFontUrls,
  surahNameGlyph,
  pageOf,
  BASMALA,
  BASMALA_HAFS,
  SOURCES,
} = realData;

export type {
  MushafPage,
  MushafLine,
  MushafWordPlacement,
  MushafV1Page,
  MushafV1Line,
  MushafV1Glyph,
  PageFontEntry,
  TranslationEntry,
  DataSourceInfo,
} from '../data/index';

export const { compareText } = realCompare;
export const { getRecognizer } = realRecognition;

export const {
  partsFor,
  checkAyah,
  checkTogether,
  checkWord,
  describeWordDifference,
  displayWord,
  displayWordUnchecked,
  evaluateLettersAnswer,
  splitDisplayWordClusters,
  wordProgress,
  wroteSmallAlifInFull,
  typedToText,
  fromKeyboard,
  hasAutoAttachedSigns,
  MAX_LETTER_KEYS,
  hideParts,
  hideSteps,
  hiddenAt,
  tileGroups,
  mixedTiles,
  validTiles,
  isNextTile,
  orderResults,
  wordText,
  placer,
  splitWritten,
  togetherGroups,
} = realCompose;

export type { ExtraWordInfo, LettersEvaluation, Placer, TogetherCheck, WordDiffHint, WordSpan } from '../compose/index';

export const {
  ayahFacts,
  ayahKey,
  ENOUGH_AYAHS,
  remembered,
  keptRating,
  returnOfWritten,
  withoutUnwritten,
  wroteAyah,
  newCard,
  dueCards,
  dueNowCards,
  splitWeakAyahs,
  GROWING_DAYS,
  STAGE_LABEL,
  STAGE_RANK,
  STEADY_DAYS,
  STRONG_DAYS,
  cardWaitDays,
  isLearnedState,
  stageForWait,
  stageThresholds,
  ayahRuns,
  nextInSurah,
  quranMap,
  buildIcs,
  similarAyahs,
  diffWords,
  exportBackup,
  parseBackup,
  MAX_PER_DAY,
  countAyahs,
  describeDays,
  firstPractised,
  isRangeKnown,
  juzAmmaRanges,
  learnAnyway,
  learnMoreToday,
  learnedOf,
  newPlan,
  normalizePerDay,
  parsePlan,
  planDay,
  planSize,
  rangesBetween,
  portionsWithin,
  reviseMoreToday,
  withTodayOpen,
  withTodaySettled,
  daysOfNew,
  lookAheadSteps,
  MAX_MINUTES,
  normalizeMinutes,
  WritingClock,
  PracticeClock,
  mergePracticeTimes,
  parsePracticeTimes,
  practiceTotals,
  weekStartMs,
} = realLearning;

export type { PracticeTime, Totals } from '../learning/practice-time';
export type { PlanDay, PlanKind, StudyPlan } from '../learning/plan';
export type { AyahState, LearnedStage, SurahMap } from '../learning/quran-map';
export type { AyahFacts } from '../learning/ayahs';
export type { PracticeReturn, ReturnChoice, WrittenAyah } from '../learning/written';

export type {
  LearningCard,
  WeakAyahSuggestion,
  BackupFile,
  BackupData,
  SimilarAyah,
  WordDiff,
  DiffToken,
  JsonObject,
} from '../learning/types';
