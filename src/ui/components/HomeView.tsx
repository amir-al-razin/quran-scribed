import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CalendarDays, Camera, ChevronRight, Keyboard, List, PenTool, RotateCcw, X } from 'lucide-react';
import type { Attempt, AyahRange, SurahMeta, WordUnit } from '../../types';
import { isPartWritten, leftToWrite, type PracticeDraft } from '../../db';
import {
  displayWordUnchecked,
  dueNowCards,
  getAyah,
  partsFor,
  planDay,
  quranMap,
  wroteAyah,
  type LearningCard,
  type StudyPlan,
} from '../services';
import { formatWhen } from '../utils/format';
import { ConfirmSheet } from './ConfirmSheet';
import { InstallAppActions } from './InstallApp';
import { TodayPlan } from './TodayPlan';
import { ayahList, countOf, planName, portionName, surahName } from '../utils/planText';
import type { InstallInfo } from '../utils/install';

/** More rows than this are for Progress. */
const ROWS = 4;

function HomePreview() {
  const [words, setWords] = useState<WordUnit[]>([]);

  useEffect(() => {
    let active = true;
    void getAyah({ surah: 112, ayah: 1 }).then((w) => {
      if (active) setWords(w);
    });
    return () => {
      active = false;
    };
  }, []);

  const keys = useMemo(() => {
    if (words.length === 0) return [];
    const parts = partsFor(words, 'letters');
    return (parts[0]?.keys ?? []).filter((k) => k.kind === 'letter').slice(0, 6);
  }, [words]);

  const partialWord = displayWordUnchecked(['L:ا', 'L:ل']);

  if (words.length < 3) {
    return <div className="home-preview home-preview-placeholder" aria-hidden="true" />;
  }

  return (
    <div className="home-preview" aria-hidden="true">
      <div className="home-preview-words" dir="rtl" lang="ar">
        <span className="compose-word is-correct home-preview-word">{words[0].h ?? words[0].u}</span>
        <span className="compose-word is-correct home-preview-word">{words[1].h ?? words[1].u}</span>
        <span className="compose-word is-active home-preview-word">{partialWord}</span>
      </div>
      <div className="home-preview-keys" dir="rtl">
        {keys.map((k) => (
          <span key={k.id} className="kb-key home-preview-key">
            {k.label}
          </span>
        ))}
      </div>
    </div>
  );
}

const rangeKey = (r: AyahRange) => `${r.surah}:${r.from}-${r.to}`;

/** A saved portion as one quiet row. Tapping it practises it. */
function PortionRow({ name, when, onClick }: { name: string; when: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" className="portion-row tabular" onClick={onClick} aria-label={`Practise ${name}. ${when}`}>
        <span className="portion-row-name">{name}</span>
        <span className="portion-row-when">{when}</span>
        <ChevronRight size={16} strokeWidth={1.6} aria-hidden="true" />
      </button>
    </li>
  );
}

interface HomeViewProps {
  surahs: SurahMeta[];
  cards: LearningCard[];
  attempts: Attempt[];
  draft: PracticeDraft | null;
  begun: ReadonlySet<number>;
  longestWait: number;
  justLearned: ReadonlySet<number>;
  plan: StudyPlan | null;
  onContinuePlan: () => void;
  onLearnMore: () => void;
  onLearnAnyway: () => void;
  onReviseMore: () => void;
  onMinutesLater: () => void;
  onOpenPlan: (mode: 'choose' | 'change') => void;
  onResumePlan: () => void;
  retryQueue: AyahRange[];
  onStartPractice: (range: AyahRange, mode: 'practice' | 'joining') => void;
  onChooseSurah: () => void;
  onResumeDraft: () => void;
  onDiscardDraft: () => void;
  offlineReady: boolean;
  installInfo: InstallInfo;
  showInstallOffer: boolean;
  onDismissInstall: () => void;
}

/** What to do today comes first, then what is coming up, then the way to everything else. */
export function HomeView({
  surahs,
  cards,
  attempts,
  draft,
  begun,
  longestWait,
  justLearned,
  plan,
  onContinuePlan,
  onLearnMore,
  onLearnAnyway,
  onReviseMore,
  onMinutesLater,
  onOpenPlan,
  onResumePlan,
  retryQueue,
  onStartPractice,
  onChooseSurah,
  onResumeDraft,
  onDiscardDraft,
  offlineReady,
  installInfo,
  showInstallOffer,
  onDismissInstall,
}: HomeViewProps) {
  const [discardOpen, setDiscardOpen] = useState(false);
  const now = Date.now();
  const due = dueNowCards(cards, now);
  const dueIds = new Set(due.map((c) => c.id));
  const hasHistory = cards.length > 0 || attempts.length > 0 || !!draft || !!plan;
  const day = plan && !plan.paused ? planDay(plan, cards, attempts, now, begun) : null;

  const minute = Math.floor(now / 60_000);
  const [learnedAyahs, surahsLearned] = useMemo(() => {
    const started = quranMap(cards, attempts, Date.now(), longestWait, begun).filter((s) => s.learned > 0);
    return [started.reduce((sum, s) => sum + s.learned, 0), started.length];
  }, [cards, attempts, longestWait, begun, minute]);

  const nextToContinue = useMemo<AyahRange | null>(() => {
    if ((cards.length === 0 && attempts.length === 0) || due.length > 0 || draft) return null;
    const newest = [...attempts].sort((a, b) => b.at - a.at);
    const lastAttempt = newest.find((a) => wroteAyah(a, a.range.to));
    // Only put in order so far: that ayah is next, to be written.
    if (!lastAttempt && cards.length === 0) return newest[0]!.range;
    const targetSurahNum = lastAttempt?.range.surah ?? cards[0]?.range.surah;
    const targetSurah = surahs.find((s) => s.n === targetSurahNum);
    if (!targetSurah) return null;
    const lastTo = lastAttempt ? lastAttempt.range.to : cards[0].range.to;
    if (lastTo < targetSurah.ayahs) {
      const from = lastTo + 1;
      const to = Math.min(targetSurah.ayahs, from + 2);
      return { surah: targetSurah.n, from, to };
    }
    const nextSurah = surahs.find((s) => s.n === targetSurah.n + 1);
    if (nextSurah) {
      return { surah: nextSurah.n, from: 1, to: Math.min(3, nextSurah.ayahs) };
    }
    return { surah: targetSurah.n, from: 1, to: Math.min(3, targetSurah.ayahs) };
  }, [due.length, draft, attempts, cards, surahs]);

  const retryKeys = new Set(retryQueue.map((r) => rangeKey(r)));
  const nonRetryDue = due.filter((c) => !retryKeys.has(rangeKey(c.range)));
  const nextDueRange = nonRetryDue[0]?.range ?? retryQueue[0] ?? due[0]?.range ?? null;

  // Split into due-now (mushaf order, retries last) and coming-up (chronological) so copy matches order.
  const dueNowList = [...cards]
    .filter((c) => dueIds.has(c.id) || retryKeys.has(rangeKey(c.range)))
    .sort(
      (a, b) =>
        Number(retryKeys.has(rangeKey(a.range))) -
          Number(retryKeys.has(rangeKey(b.range))) ||
        a.range.surah - b.range.surah ||
        a.range.from - b.range.from ||
        a.range.to - b.range.to
    );

  const comingUpCards = [...cards]
    .filter((c) => !dueIds.has(c.id) && !retryKeys.has(rangeKey(c.range)))
    .sort(
      (a, b) =>
        a.due - b.due ||
        a.range.surah - b.range.surah ||
        a.range.from - b.range.from ||
        a.range.to - b.range.to
    );

  const surah112 = surahs.find((s) => s.n === 112);

  return (
    <div className={`home-stack ${!hasHistory ? 'is-new-visitor' : comingUpCards.length > 0 ? 'has-side' : ''}`}>
      <h1 className="sr-only">Quran Scribe</h1>
      {offlineReady && (
        <p className="offline-ready-line" role="status" data-testid="offline-ready">
          Ready to use without internet
        </p>
      )}

      <div className="home-main">
        {!hasHistory && (
          <section className="home-intro" aria-label="Introduction" data-testid="home-intro">
            <div className="home-intro-copy">
              <h2 className="home-intro-title">Memorise the Quran by writing it from memory</h2>
              <p className="home-intro-desc">
                Read an ayah, hide it, then write it. The app checks every word.
              </p>
            </div>
            <HomePreview />
            <div className="home-ways-line" aria-label="Three ways to practise">
              <span className="home-way-chip">
                <Keyboard size={14} strokeWidth={1.6} aria-hidden="true" />
                <span>Letters</span>
              </span>
              <span aria-hidden="true" className="muted">·</span>
              <span className="home-way-chip">
                <PenTool size={14} strokeWidth={1.6} aria-hidden="true" />
                <span>Handwriting</span>
              </span>
              <span aria-hidden="true" className="muted">·</span>
              <span className="home-way-chip">
                <Camera size={14} strokeWidth={1.6} aria-hidden="true" />
                <span>Paper photo</span>
              </span>
            </div>
            <div className="home-intro-cta">
              <button
                type="button"
                className="btn btn-primary home-intro-btn"
                data-testid="home-start-112"
                onClick={() =>
                  onStartPractice({ surah: 112, from: 1, to: surah112?.ayahs ?? 4 }, 'practice')
                }
              >
                <span>Start with {surah112?.nameEn ?? 'Al-Ikhlas'}</span>
                <ArrowRight size={16} strokeWidth={1.6} aria-hidden="true" />
              </button>
              <button type="button" className="btn" onClick={() => onOpenPlan('choose')} data-testid="home-make-plan">
                Daily plan
              </button>
            </div>
          </section>
        )}

        {plan && day && (
          <TodayPlan
            plan={plan}
            day={day}
            surahs={surahs}
            draft={draft}
            justLearned={justLearned}
            onContinue={onContinuePlan}
            onDiscardDraft={() => setDiscardOpen(true)}
            onLearnMore={onLearnMore}
            onLearnAnyway={onLearnAnyway}
            onReviseMore={onReviseMore}
            onMinutesLater={onMinutesLater}
            onRevise={(r) => onStartPractice(r, 'practice')}
            onOpenPlan={() => onOpenPlan('change')}
            onChooseNext={() => onOpenPlan('choose')}
          />
        )}

        {draft && day?.status !== 'todo' && (
          <section className="draft-strip" aria-label="Unfinished draft">
            <span>
              {isPartWritten(draft) ? 'Left to write' : 'Unfinished'}:{' '}
              <strong className="tabular">
                {surahName(surahs, draft.range.surah)}, {ayahList(leftToWrite(draft))}
              </strong>
            </span>
            <div className="row">
              <button type="button" className="btn btn-sm btn-quiet" onClick={() => setDiscardOpen(true)}>
                Discard
              </button>
              <button type="button" className="btn btn-sm btn-primary" onClick={onResumeDraft}>
                <RotateCcw size={15} strokeWidth={1.6} aria-hidden="true" />
                <span>Resume</span>
              </button>
            </div>
          </section>
        )}

        {/* Revision comes first when portions are due */}
        {!day && due.length > 0 && nextDueRange && (
          <section className="section-block" aria-label="Revision queue">
            <div className="due-strip">
              <div className="stack-xs">
                <span className="due-strip-title tabular">
                  {due.length} {due.length === 1 ? 'portion due' : 'portions due'}
                </span>
                <span className="due-strip-meta tabular">
                  {due.length === 1 ? '' : 'First: '}
                  {portionName(surahs, nextDueRange)}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onStartPractice(nextDueRange, 'practice')}
                data-testid="due-start"
              >
                <span>Start</span>
                <ArrowRight size={15} strokeWidth={1.6} aria-hidden="true" />
              </button>
            </div>

            {dueNowList.length > 1 && (
              <ul className="list-clean">
                {dueNowList.slice(0, 6).map((card) => (
                  <PortionRow
                    key={card.id}
                    name={portionName(surahs, card.range)}
                    when={retryKeys.has(rangeKey(card.range)) ? 'Once more' : 'Due'}
                    onClick={() => onStartPractice(card.range, 'practice')}
                  />
                ))}
              </ul>
            )}
          </section>
        )}

        {/* Returning user: continue next ayahs when nothing is due and no draft */}
        {!day && nextToContinue && (
          <section className="due-strip" aria-label="Continue memorising">
            <div className="stack-xs">
              <span className="due-strip-title">Continue</span>
              <span className="due-strip-meta tabular">{portionName(surahs, nextToContinue)}</span>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onStartPractice(nextToContinue, 'practice')}
            >
              <span>Practise</span>
              <ArrowRight size={15} strokeWidth={1.6} aria-hidden="true" />
            </button>
          </section>
        )}
      </div>

      <div className="home-side">
        {comingUpCards.length > 0 && (
          <section className="home-coming" aria-label="Coming up">
            <h2 className="section-heading">Coming up</h2>
            <ul className="list-clean">
              {comingUpCards.slice(0, ROWS).map((card) => (
                <PortionRow
                  key={card.id}
                  name={portionName(surahs, card.range)}
                  when={formatWhen(card.due, now)}
                  onClick={() => onStartPractice(card.range, 'practice')}
                />
              ))}
            </ul>
          </section>
        )}

        <button type="button" className="btn home-choose-btn" onClick={onChooseSurah} data-testid="choose-surah">
          <List size={17} strokeWidth={1.6} aria-hidden="true" />
          <span>Choose another surah</span>
        </button>

        {hasHistory && !day && (
          <section className="plan-offer" aria-label="Daily plan" data-testid="plan-offer">
            <CalendarDays size={18} strokeWidth={1.6} aria-hidden="true" />
            <div className="stack-xs">
              <span className="setting-name">{plan ? 'Plan paused' : 'Daily plan'}</span>
              <span className="setting-desc">
                {plan ? planName(plan, surahs) : 'A few new ayahs each day, with revision first'}
              </span>
            </div>
            {plan && (
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => onOpenPlan('change')}>
                Change
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => (plan ? onResumePlan() : onOpenPlan('choose'))}
              data-testid={plan ? 'resume-plan' : 'home-make-plan'}
            >
              {plan ? 'Resume' : 'Set up'}
            </button>
          </section>
        )}

        {learnedAyahs > 0 && !day && (
          <p className="home-progress-line tabular" data-testid="home-progress-line">
            {countOf(learnedAyahs, 'ayah')} learned · {countOf(surahsLearned, 'surah')}
          </p>
        )}

        {showInstallOffer && hasHistory && (
          <section className="install-offer" aria-label="Install app" data-testid="install-offer">
            {installInfo.canPrompt && <span>Keep it on your home screen</span>}
            <InstallAppActions info={installInfo} compact />
            <button
              type="button"
              className="btn btn-quiet btn-icon"
              onClick={onDismissInstall}
              aria-label="Dismiss install offer"
              data-testid="dismiss-install-btn"
            >
              <X size={17} strokeWidth={1.6} aria-hidden="true" />
            </button>
          </section>
        )}
      </div>

      <ConfirmSheet
        open={discardOpen && draft !== null}
        title="Discard this practice?"
        text={
          !draft
            ? ''
            : isPartWritten(draft)
              ? `What you started on ${ayahList(leftToWrite(draft))} will be deleted. The ayahs you have written stay saved.`
              : `Your writing for ${portionName(surahs, draft.range)} will be deleted and not counted.`
        }
        cancelLabel="Keep it"
        confirmLabel="Discard"
        onCancel={() => setDiscardOpen(false)}
        onConfirm={() => {
          setDiscardOpen(false);
          onDiscardDraft();
        }}
        testId="discard-sheet"
      />

    </div>
  );
}
