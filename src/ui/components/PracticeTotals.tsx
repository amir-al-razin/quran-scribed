import { useEffect, useMemo, useState } from 'react';
import { liveQuery } from 'dexie';
import type { Attempt, AyahRef, SurahMeta, WordUnit } from '../../types';
import { db, type CueLanguage } from '../../db';
import { getAyah, getTranslation, pageOf, practiceTotals, weekStartMs, wordText, type PracticeTime } from '../services';
import { cleanCueDisplayText } from '../utils/format';
import { portionName } from '../utils/planText';
import { countText, firstDayOfWeek, sinceText, timeText } from '../utils/totalsText';
import { useRemembered } from '../utils/viewState';
import { AyahEndText } from './AyahMark';
import { Choice } from './Choice';

/** Time with the Quran is a mercy to be glad about, and nobody's own achievement. */
const MERCY: AyahRef = { surah: 10, ayah: 58 };

const PERIODS = [
  { id: 'all', label: 'All time' },
  { id: 'week', label: 'This week' },
] as const;

/** Ayah 10:58 with its translation, from the app's own data. */
function MercyAyah({
  surahs,
  lang,
  onOpenMushaf,
}: {
  surahs: SurahMeta[];
  lang: CueLanguage;
  onOpenMushaf: (ayah: AyahRef, page: number) => void;
}) {
  const [text, setText] = useState<{ words: WordUnit[]; translation: string; lang: CueLanguage } | null>(null);
  useEffect(() => {
    let active = true;
    Promise.all([getAyah(MERCY), getTranslation(MERCY, lang)])
      .then(([words, { text }]) => active && setText({ words, translation: cleanCueDisplayText(text), lang }))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [lang]);

  if (!text) return null;
  return (
    <div className="mercy" data-testid="mercy-ayah">
      <p dir="rtl" lang="ar" className="mercy-ayah">
        <AyahEndText ayah={MERCY.ayah} words={text.words.map(wordText)} />
      </p>
      <p lang={text.lang} className={`mercy-meaning ${text.lang === 'bn' ? 'bn-text' : ''}`}>
        {text.translation}
      </p>
      <button
        type="button"
        className="text-btn mercy-ref"
        onClick={() => void pageOf(MERCY).then((page) => onOpenMushaf(MERCY, page)).catch(() => {})}
        data-testid="mercy-ref"
      >
        {portionName(surahs, { surah: MERCY.surah, from: MERCY.ayah, to: MERCY.ayah })}
      </button>
    </div>
  );
}

/** How much was practised in total, and whose gift that is. Left out while there is nothing to show. */
export function PracticeTotals({
  attempts,
  surahs,
  lang,
  onOpenMushaf,
}: {
  attempts: Attempt[];
  surahs: SurahMeta[];
  lang: CueLanguage;
  onOpenMushaf: (ayah: AyahRef, page: number) => void;
}) {
  const [period, setPeriod] = useRemembered<'all' | 'week'>('progress.totals', 'all');
  const [times, setTimes] = useState<PracticeTime[] | null>(null);
  useEffect(() => {
    // Practice saves its last minutes while this screen opens already.
    const saved = liveQuery(() => db.practiceTimes.toArray()).subscribe({ next: setTimes, error: () => setTimes([]) });
    return () => saved.unsubscribe();
  }, []);
  const weekStart = weekStartMs(Date.now(), firstDayOfWeek());
  const [all, week] = useMemo(
    () => [practiceTotals(attempts, times ?? []), practiceTotals(attempts, times ?? [], weekStart)],
    [attempts, times, weekStart]
  );

  if (!times || (all.written === 0 && timeText(all.ms) === null)) return null;
  const shown = period === 'week' ? week : all;
  const time = timeText(shown.ms);
  return (
    <section className="section-block practice-totals" aria-label="Your time with the Quran" data-testid="practice-totals">
      <div className="totals-head">
        <h2 className="section-heading">Your time with the Quran</h2>
        <Choice label="Period" value={period} options={PERIODS} onChange={setPeriod} />
      </div>
      {shown.written === 0 && time === null ? (
        <p className="totals-none">Nothing yet this week.</p>
      ) : (
        <dl className="totals tabular">
          {shown.written > 0 && (
            <div>
              <dt>{shown.written === 1 ? 'ayah written' : 'ayahs written'}</dt>
              <dd data-testid="total-written">{countText(shown.written)}</dd>
            </div>
          )}
          {time !== null && (
            <div>
              <dt data-testid="total-time-note">in practice{shown.since && `, ${sinceText(shown.since, Date.now())}`}</dt>
              <dd data-testid="total-time">{time}</dd>
            </div>
          )}
        </dl>
      )}
      <MercyAyah surahs={surahs} lang={lang} onOpenMushaf={onOpenMushaf} />
    </section>
  );
}
