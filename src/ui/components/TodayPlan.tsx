import { ArrowRight, Check, SlidersHorizontal } from 'lucide-react';
import type { AyahRange, SurahMeta } from '../../types';
import type { PracticeDraft } from '../../db';
import { describeDays, type PlanDay, type StudyPlan } from '../services';
import { formatRange } from '../utils/format';
import { countOf, doneText, planName, portionName, tomorrowText } from '../utils/planText';

interface TodayPlanProps {
  plan: StudyPlan;
  day: PlanDay;
  surahs: SurahMeta[];
  draft: PracticeDraft | null;
  onContinue: () => void;
  onDiscardDraft: () => void;
  onLearnMore: () => void;
  onRevise: (range: AyahRange) => void;
  onOpenPlan: () => void;
  onChooseNext: () => void;
}

const SHOWN = 3;

/** Everything today asks for, by name, with one button that goes through it. */
export function TodayPlan({
  plan,
  day,
  surahs,
  draft,
  onContinue,
  onDiscardDraft,
  onLearnMore,
  onRevise,
  onOpenPlan,
  onChooseNext,
}: TodayPlanProps) {
  const notDraft = (r: AyahRange) => !draft || formatRange(r) !== formatRange(draft.range);
  const revision = day.revision.map((c) => c.range).filter(notDraft);
  const fresh = day.fresh.filter(notDraft);
  const started = day.learnedToday.length > 0 || day.revisedToday > 0;
  const name = planName(plan, surahs);
  const again = day.again[0]?.range;

  const names = (ranges: AyahRange[]) => (
    <dd>
      {ranges.slice(0, SHOWN).map((r) => (
        <span key={formatRange(r)}>{portionName(surahs, r)}</span>
      ))}
      {ranges.length > SHOWN && <span className="muted">and {ranges.length - SHOWN} more</span>}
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
                <dt>Unfinished</dt>
                <dd className="today-unfinished">
                  <span>{portionName(surahs, draft.range)}</span>
                  <button type="button" className="btn btn-quiet btn-sm" onClick={onDiscardDraft}>
                    Discard
                  </button>
                </dd>
              </div>
            )}
            {revision.length > 0 && (
              <div data-testid="today-revision">
                <dt>Revise</dt>
                {names(revision)}
              </div>
            )}
            {fresh.length > 0 && (
              <div data-testid="today-new">
                <dt>Learn</dt>
                {names(fresh)}
              </div>
            )}
          </dl>

          <button type="button" className="btn btn-primary today-main-btn" onClick={onContinue} data-testid="today-start">
            <span>{draft ? `Continue ${portionName(surahs, draft.range)}` : started ? 'Continue' : 'Start today'}</span>
            <ArrowRight size={16} strokeWidth={1.6} aria-hidden="true" />
          </button>

          {day.revisionOnly && (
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

          {again && !draft && (
            <div className="today-again tabular">
              <span>{portionName(surahs, again)} is ready for another look, if you like.</span>
              <button type="button" className="btn btn-sm" onClick={() => onRevise(again)} data-testid="today-again">
                Revise
              </button>
            </div>
          )}

          {day.status === 'finished' ? (
            <button type="button" className="btn btn-primary today-main-btn" onClick={onChooseNext} data-testid="choose-next">
              Choose what to learn next
            </button>
          ) : (
            <button type="button" className="btn today-main-btn" onClick={onLearnMore} data-testid="learn-more">
              Learn more today
            </button>
          )}
        </>
      )}

      <p className="today-meta tabular">
        {name} · {day.learned} of {countOf(day.total, 'ayah')} learned
        {day.daysLeft > 0 ? ` · ${describeDays(day.daysLeft).toLowerCase()} left` : ''}
      </p>
    </section>
  );
}
