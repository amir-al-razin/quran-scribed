import { ArrowRight, Check, SlidersHorizontal } from 'lucide-react';
import type { AyahRange, SurahMeta } from '../../types';
import { holdsWork, isPartWritten, isWritten, leftToWrite, type PracticeDraft } from '../../db';
import { ayahKey, ayahRuns, describeDays, type PlanDay, type StudyPlan } from '../services';
import { formatRange } from '../utils/format';
import { loadText } from '../utils/loadText';
import { ayahLabel } from './AyahGrid';
import { ayahList, countOf, doneText, leftText, planName, portionName, surahName, tomorrowText } from '../utils/planText';

interface TodayPlanProps {
  plan: StudyPlan;
  day: PlanDay;
  surahs: SurahMeta[];
  draft: PracticeDraft | null;
  /** Ayahs that became learned a moment ago, see ayahKey. */
  justLearned: ReadonlySet<number>;
  onContinue: () => void;
  onDiscardDraft: () => void;
  onLearnMore: () => void;
  /** All the usual new ayahs today, although revision fills the time. */
  onLearnAnyway: () => void;
  onReviseMore: () => void;
  /** The question about the revision time was put aside. */
  onMinutesLater: () => void;
  onRevise: (range: AyahRange) => void;
  onOpenPlan: () => void;
  onChooseNext: () => void;
}

const SHOWN = 3;
/** More marks than this say less than a number does. */
const MOST_MARKS = 10;

/** Today's new ayahs, one mark each. They mean the same as the squares of the map. */
function TodayMarks({ day, justLearned }: { day: PlanDay; justLearned: ReadonlySet<number> }) {
  const written = day.today.filter((a) => a.written).length;
  if (day.today.length === 0) return null;
  if (day.today.length > MOST_MARKS) {
    return (
      <p className="today-text tabular" data-testid="today-marks">
        {written} of {countOf(day.today.length, 'new ayah')} written
      </p>
    );
  }
  return (
    <ul className="today-marks" aria-label="New ayahs today" data-testid="today-marks">
      {day.today.map((a) => (
        <li key={ayahKey(a.surah, a.ayah)}>
          <span
            className={`ayah-cell tabular is-${a.state} ${justLearned.has(ayahKey(a.surah, a.ayah)) ? 'is-just' : ''}`}
            data-mark={a.state}
          >
            <span aria-hidden="true">{a.ayah}</span>
            <span className="sr-only">{ayahLabel(a.ayah, a.state)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** What is left of the new ayahs, once some are written. */
function leftToday(day: PlanDay, surahs: SurahMeta[]): string | null {
  const left = day.today.filter((a) => !a.written);
  if (left.length === 0 || left.length === day.today.length) return null;
  const surah = left[0]!.surah;
  if (left.some((a) => a.surah !== surah)) return `${left.length} new ayahs are left to write.`;
  const mixed = day.today.some((a) => a.surah !== surah);
  return `${mixed ? `${surahName(surahs, surah)}: ` : ''}${leftText(left.map((a) => a.ayah))}.`;
}

/** Everything today asks for, by name, with one button that goes through it. */
export function TodayPlan({
  plan,
  day,
  surahs,
  draft,
  justLearned,
  onContinue,
  onDiscardDraft,
  onLearnMore,
  onLearnAnyway,
  onReviseMore,
  onMinutesLater,
  onRevise,
  onOpenPlan,
  onChooseNext,
}: TodayPlanProps) {
  const notDraft = (r: AyahRange) =>
    !draft || r.surah !== draft.range.surah || r.from < draft.range.from || r.to > draft.range.to;
  const revision = day.portions.filter(notDraft);
  const left = draft ? leftToWrite(draft) : [];
  const inDraft = (surah: number, ayah: number) => surah === draft?.range.surah && left.includes(ayah);
  // What the unfinished work covers is not named a second time.
  const fresh = day.fresh.flatMap((r) =>
    ayahRuns(r.surah, (i) => i + 1 >= r.from && !inDraft(r.surah, i + 1), r.to)
  );
  const part = !!draft && isPartWritten(draft);
  const canDiscard = !!draft?.items.some((i) => holdsWork(i) && !isWritten(i));
  const draftName = draft ? `${surahName(surahs, draft.range.surah)}, ${ayahList(left)}` : '';
  const leftLine = leftToday(day, surahs);
  const started = day.today.some((a) => a.written) || day.revisedToday > 0;
  const name = planName(plan, surahs);
  const again = day.again[0]?.range;

  const names = (ranges: AyahRange[], time: string | null = null) => (
    <dd>
      {ranges.slice(0, SHOWN).map((r) => (
        <span key={formatRange(r)}>{portionName(surahs, r)}</span>
      ))}
      {ranges.length > SHOWN && <span className="muted">and {ranges.length - SHOWN} more</span>}
      {time && (
        <span className="muted" data-testid="today-minutes">
          {time}
        </span>
      )}
    </dd>
  );

  return (
    <section className="today" aria-label="Today" data-testid="today-plan" data-status={day.status}>
      <div className="row-between">
        <h2 className="today-title">Today</h2>
        <button type="button" className="btn btn-quiet btn-sm today-plan-btn" onClick={onOpenPlan} data-testid="open-plan">
          <SlidersHorizontal size={16} strokeWidth={1.6} aria-hidden="true" />
          <span>Plan</span>
        </button>
      </div>

      {day.status === 'todo' ? (
        <>
          <dl className="today-list tabular">
            {draft && (
              <div>
                <dt>{part ? 'To write' : 'Unfinished'}</dt>
                <dd className={canDiscard ? 'today-unfinished' : undefined}>
                  <span>{draftName}</span>
                  {canDiscard && (
                    <button type="button" className="btn btn-quiet btn-sm" onClick={onDiscardDraft}>
                      Discard
                    </button>
                  )}
                </dd>
              </div>
            )}
            {revision.length > 0 && (
              <div data-testid="today-revision">
                <dt>Revise</dt>
                {names(revision, day.minutesLeft === null ? null : loadText.about(day.minutesLeft))}
              </div>
            )}
            {fresh.length > 0 && (
              <div data-testid="today-new">
                <dt>Learn</dt>
                {names(fresh)}
              </div>
            )}
          </dl>

          {day.today.length > 0 && (
            <div className="today-far">
              <TodayMarks day={day} justLearned={justLearned} />
              {leftLine && (
                <p className="today-text tabular" data-testid="today-left">
                  {leftLine}
                </p>
              )}
            </div>
          )}

          <button type="button" className="btn btn-primary today-main-btn" onClick={onContinue} data-testid="today-start">
            <span>{draft ? `Continue ${draftName}` : started ? 'Continue' : 'Start today'}</span>
            <ArrowRight size={16} strokeWidth={1.6} aria-hidden="true" />
          </button>

          {plan.minutes !== undefined && (day.revisionOnly || day.fewerNew) && (
            <p className="today-text" data-testid={day.revisionOnly ? 'today-revision-only' : 'today-fewer'}>
              {day.revisionOnly ? loadText.wait : loadText.fewer}{' '}
              <button type="button" className="text-btn" onClick={onLearnAnyway} data-testid="learn-anyway">
                {day.revisionOnly ? loadText.waitBtn : loadText.fewerBtn(plan.perDay)}
              </button>
            </p>
          )}
          {plan.minutes === undefined && day.revisionOnly && (
            <p className="today-text" data-testid="today-revision-only">
              {countOf(day.revisionAyahs, 'ayah')} to revise. With more than {day.revisionLimit}, new ayahs wait, so
              nothing slips away.{' '}
              <button type="button" className="text-btn" onClick={onLearnMore} data-testid="learn-anyway">
                Learn new ones too
              </button>
            </p>
          )}
        </>
      ) : (
        <>
          <div className="stack-sm">
            <p className="today-done" role="status" data-testid="today-done">
              <span className="check-perfect-icon" aria-hidden="true">
                <Check size={18} strokeWidth={2} />
              </span>
              <span>{day.status === 'finished' ? `You have learned all of ${name}` : 'Done for today'}</span>
            </p>
            <p className="today-text tabular">
              {doneText(day, surahs)} {tomorrowText(day, surahs)}
            </p>
          </div>

          <TodayMarks day={day} justLearned={justLearned} />

          {again && !draft && (
            <div className="today-again tabular">
              <span>{portionName(surahs, again)} is ready for another look, if you like.</span>
              <button type="button" className="btn btn-sm" onClick={() => onRevise(again)} data-testid="today-again">
                Revise
              </button>
            </div>
          )}

          {day.waiting.length > 0 && (
            <button type="button" className="btn today-main-btn" onClick={onReviseMore} data-testid="revise-more">
              {loadText.more}
            </button>
          )}

          {day.status === 'finished' ? (
            <button type="button" className="btn btn-primary today-main-btn" onClick={onChooseNext} data-testid="choose-next">
              Choose what to learn next
            </button>
          ) : day.daysLeft === 0 ? null : (
            <button type="button" className="btn today-main-btn" onClick={onLearnMore} data-testid="learn-more">
              Learn more today
            </button>
          )}
        </>
      )}

      {plan.minutes === undefined && !plan.minutesLater && (
        <div className="today-ask" data-testid="ask-minutes">
          <span>{loadText.ask}</span>
          <div className="row">
            <button type="button" className="btn btn-sm" onClick={onOpenPlan} data-testid="ask-minutes-choose">
              {loadText.choose}
            </button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={onMinutesLater} data-testid="ask-minutes-later">
              {loadText.later}
            </button>
          </div>
        </div>
      )}

      <p className="today-meta tabular">
        {name} · {day.learned} of {countOf(day.total, 'ayah')} learned
        {day.daysLeft > 0 && (plan.minutes === undefined || !(day.revisionOnly || day.fewerNew)) ? ` · ${describeDays(day.daysLeft).toLowerCase()} left` : ''}
      </p>
    </section>
  );
}
