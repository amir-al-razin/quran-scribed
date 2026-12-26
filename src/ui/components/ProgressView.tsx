import { useMemo } from 'react';
import type { Attempt, SurahMeta } from '../../types';
import {
  currentStreak,
  dueCards,
  last14Days,
  surahProgress,
  type LearningCard,
} from '../services';
import { formatDayLabel, formatShortDate } from '../utils/format';

interface ProgressViewProps {
  surahs: SurahMeta[];
  attempts: Attempt[];
  cards: LearningCard[];
}

export function ProgressView({ surahs, attempts, cards }: ProgressViewProps) {
  const now = Date.now();
  const days = useMemo(() => last14Days(attempts, now), [attempts, now]);
  const maxDayCount = Math.max(1, ...days.map((d) => d.ayahsWritten || d.sessions));
  const due = dueCards(cards, now);
  const streak = useMemo(() => currentStreak(attempts, now), [attempts, now]);

  const progressRows = useMemo(() => {
    const all = surahProgress(cards, attempts, surahs, now);
    const metaByNum = new Map(surahs.map((s) => [s.n, s]));
    return all
      .filter((p) => p.started > 0 || p.surah === 1 || p.surah >= 112)
      .map((p) => ({
        progress: p,
        surah: metaByNum.get(p.surah),
        percent: p.totalAyahs > 0 ? Math.min(100, Math.round((p.started / p.totalAyahs) * 100)) : 0,
      }));
  }, [cards, attempts, surahs, now]);

  const totalStartedAyahs = useMemo(() => {
    return surahProgress(cards, attempts, surahs, now).reduce((sum, p) => sum + p.started, 0);
  }, [cards, attempts, surahs, now]);

  return (
    <div className="stack-lg">
      <h1 className="sr-only">Progress</h1>
      <div className="stats-row" role="region" aria-label="Summary figures">
        <div className="stat-cell">
          <span className="stat-label">Streak</span>
          <span className="stat-value">{streak.days}</span>
        </div>
        <div className="stat-cell">
          <span className="stat-label">Ayahs</span>
          <span className="stat-value">{totalStartedAyahs}</span>
        </div>
        <div className="stat-cell">
          <span className="stat-label">Portions due</span>
          <span className="stat-value">{due.length}</span>
        </div>
      </div>

      <section className="section-block" aria-label="Last 14 days">
        <div className="row-between">
          <h2 className="section-heading">Last 14 days</h2>
          <span className="muted tabular" style={{ fontSize: '0.75rem' }}>
            {days.length > 0 ? `${formatShortDate(days[0].date)} - ${formatShortDate(days[days.length - 1].date)}` : ''}
          </span>
        </div>

        <div className="chart-14" role="img" aria-label="Revision activity over the last 14 days">
          {days.map((d) => {
            const val = d.ayahsWritten || d.sessions;
            const pct = val > 0 ? Math.max(8, Math.round((val / maxDayCount) * 100)) : 4;
            return (
              <div
                key={d.date}
                className="chart-col"
                title={`${d.date}: ${d.sessions} sessions, ${d.ayahsWritten} ayahs, ${d.wordsCorrect} correct words`}
              >
                <div className="chart-bar-wrap">
                  <div
                    className={`chart-bar ${val > 0 ? 'has-value' : ''}`}
                    style={{ height: `${pct}%` }}
                  />
                </div>
                <span className="chart-bar-label">{formatDayLabel(d.date)}</span>
              </div>
            );
          })}
        </div>

        {attempts.length === 0 && (
          <p className="muted" style={{ margin: 0, fontSize: '0.8125rem' }}>
            {streak.message}
          </p>
        )}
      </section>

      <section className="section-block" aria-label="Progress by surah">
        <h2 className="section-heading">By surah</h2>
        <ul className="list-clean">
          {progressRows.map(({ progress, surah, percent }) => (
            <li
              key={progress.surah}
              className="list-row"
              style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}
            >
              <div className="row-between">
                <div style={{ fontSize: '0.875rem', fontWeight: 500 }}>
                  <span className="tabular muted" style={{ marginInlineEnd: 8 }}>{progress.surah}.</span>
                  {surah?.nameEn ?? `Surah ${progress.surah}`}
                </div>
                <div className="muted tabular" style={{ fontSize: '0.8125rem' }}>
                  {progress.started} / {progress.totalAyahs} ({percent}%)
                </div>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${percent}%` }} />
              </div>
              {progress.started > 0 && (
                <div className="muted tabular" style={{ fontSize: '0.75rem' }}>
                  {progress.solid} solid · {progress.weak} weak · {progress.due} {progress.due === 1 ? 'ayah' : 'ayahs'} due
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
