import { useEffect, useMemo, useState, useLayoutEffect, useRef } from 'react';
import { ArrowRight, CalendarDays, Camera, Keyboard, Link2, PenTool, RotateCcw, Search, X } from 'lucide-react';
import type { Attempt, AyahRange, SurahMeta, WordUnit } from '../../types';
import type { PracticeDraft, PracticeInputMode } from '../../db';
import {
  displayWordUnchecked,
  dueNowCards,
  getAyah,
  partsFor,
  planDay,
  surahNameGlyph,
  surahProgress,
  type LearningCard,
  type StudyPlan,
} from '../services';
import { formatRange, formatWhen, onlyDigits } from '../utils/format';
import { BottomSheet } from './BottomSheet';
import { ConfirmSheet } from './ConfirmSheet';
import { InstallAppActions } from './InstallApp';
import { TodayPlan } from './TodayPlan';
import { planName } from '../utils/planText';
import type { InstallInfo } from '../utils/install';
import { useRemembered } from '../utils/viewState';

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

interface HomeViewProps {
  surahs: SurahMeta[];
  cards: LearningCard[];
  attempts: Attempt[];
  draft: PracticeDraft | null;
  plan: StudyPlan | null;
  onContinuePlan: () => void;
  onLearnMore: () => void;
  onOpenPlan: (mode: 'choose' | 'change') => void;
  onResumePlan: () => void;
  retryQueue: AyahRange[];
  practiceMode: PracticeInputMode;
  readFirst: boolean;
  onReadFirstChange: (value: boolean) => void;
  onStartPractice: (range: AyahRange, mode: 'practice' | 'joining', inputMethod?: PracticeInputMode) => void;
  onResumeDraft: () => void;
  onDiscardDraft: () => void;
  offlineReady: boolean;
  installInfo: InstallInfo;
  showInstallOffer: boolean;
  onDismissInstall: () => void;
}

export function HomeView({
  surahs,
  cards,
  attempts,
  draft,
  plan,
  onContinuePlan,
  onLearnMore,
  onOpenPlan,
  onResumePlan,
  retryQueue,
  practiceMode,
  readFirst,
  onReadFirstChange,
  onStartPractice,
  onResumeDraft,
  onDiscardDraft,
  offlineReady,
  installInfo,
  showInstallOffer,
  onDismissInstall,
}: HomeViewProps) {
  const defaultSurah = surahs[0] ?? {
    n: 1,
    nameAr: 'الفاتحة',
    nameEn: 'Al-Fatihah',
    meaningEn: 'The Opening',
    ayahs: 7,
    place: 'makkah',
    startPage: 1,
  };
  const [selectedSurah, setSelectedSurah] = useState<number | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [fromText, setFromText] = useState<string>('1');
  const [toText, setToText] = useState<string>(String(Math.min(3, defaultSurah.ayahs)));
  const [sheetMethod, setSheetMethod] = useState<PracticeInputMode>(practiceMode);
  const [query, setQuery] = useRemembered('home.query', '');

  useEffect(() => {
    setSheetMethod(practiceMode);
  }, [practiceMode]);

  useEffect(() => {
    if (selectedSurah === null) return;
    const s = surahs.find((x) => x.n === selectedSurah);
    if (s) {
      setFromText((f) => (f === '' ? '' : String(Math.max(1, Math.min(s.ayahs, parseInt(f, 10) || 1)))));
      setToText((t) => (t === '' ? '' : String(Math.max(1, Math.min(s.ayahs, parseInt(t, 10) || 1)))));
    }
  }, [selectedSurah, surahs]);

  const activeSurah = (selectedSurah !== null ? surahs.find((s) => s.n === selectedSurah) : undefined) ?? defaultSurah;
  const now = Date.now();
  const due = dueNowCards(cards, now);
  const dueIds = new Set(due.map((c) => c.id));
  const hasHistory = cards.length > 0 || attempts.length > 0 || !!draft || !!plan;
  const day = plan && !plan.paused ? planDay(plan, cards, attempts, now) : null;

  const progressList = useMemo(
    () => surahProgress(cards, attempts, surahs, now),
    [cards, attempts, surahs, now]
  );

  const progressBySurah = useMemo(
    () => new Map(progressList.map((p) => [p.surah, p])),
    [progressList]
  );

  const startedAyahs = useMemo(
    () => progressList.reduce((sum, p) => sum + p.started, 0),
    [progressList]
  );

  const surahsStarted = useMemo(
    () => progressList.filter((p) => p.started > 0).length,
    [progressList]
  );

  const nextToContinue = useMemo<AyahRange | null>(() => {
    if ((cards.length === 0 && attempts.length === 0) || due.length > 0 || draft) return null;
    const lastAttempt = [...attempts].sort((a, b) => b.at - a.at)[0];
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

  const normalizedRange = (surah: SurahMeta = activeSurah): AyahRange => {
    const parsedFrom = parseInt(fromText, 10);
    const parsedTo = parseInt(toText, 10);
    const a = Math.max(1, Math.min(surah.ayahs, Number.isFinite(parsedFrom) ? parsedFrom : 1));
    const b = Math.max(1, Math.min(surah.ayahs, Number.isFinite(parsedTo) ? parsedTo : a));
    return { surah: surah.n, from: Math.min(a, b), to: Math.max(a, b) };
  };

  const retryKeys = new Set(retryQueue.map((r) => `${r.surah}:${r.from}-${r.to}`));
  const nonRetryDue = due.filter((c) => !retryKeys.has(`${c.range.surah}:${c.range.from}-${c.range.to}`));
  const nextDueRange = nonRetryDue[0]?.range ?? retryQueue[0] ?? due[0]?.range ?? null;

  // Split into due-now (mushaf order, retries last) and coming-up (chronological) so copy matches order.
  const dueNowList = [...cards]
    .filter((c) => dueIds.has(c.id) || retryKeys.has(`${c.range.surah}:${c.range.from}-${c.range.to}`))
    .sort(
      (a, b) =>
        Number(retryKeys.has(`${a.range.surah}:${a.range.from}-${a.range.to}`)) -
          Number(retryKeys.has(`${b.range.surah}:${b.range.from}-${b.range.to}`)) ||
        a.range.surah - b.range.surah ||
        a.range.from - b.range.from ||
        a.range.to - b.range.to
    );

  const comingUpCards = [...cards]
    .filter((c) => !dueIds.has(c.id) && !retryKeys.has(`${c.range.surah}:${c.range.from}-${c.range.to}`))
    .sort(
      (a, b) =>
        a.due - b.due ||
        a.range.surah - b.range.surah ||
        a.range.from - b.range.from ||
        a.range.to - b.range.to
    );

  const filteredSurahs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return surahs;
    return surahs.filter(
      (s) =>
        String(s.n).includes(q) ||
        s.nameEn.toLowerCase().includes(q) ||
        s.meaningEn.toLowerCase().includes(q) ||
        s.nameAr.includes(q) ||
        (s.nameBn ? s.nameBn.includes(q) : false)
    );
  }, [surahs, query]);

  // Leaving one field can change the other one while it already has focus. Select the new
  // number again, or the next digit typed would be added to it (14 then 20 gave 1420).
  const reselectRange = useRef(false);
  useLayoutEffect(() => {
    if (!reselectRange.current) return;
    reselectRange.current = false;
    const el = document.activeElement;
    if (el instanceof HTMLInputElement && el.dataset.rangeField) el.select();
  }, [fromText, toText]);

  const normalizeFromOnBlur = () => {
    const parsedF = parseInt(fromText, 10);
    const f = Math.max(1, Math.min(activeSurah.ayahs, Number.isFinite(parsedF) ? parsedF : 1));
    setFromText(String(f));
    const parsedT = parseInt(toText, 10);
    if (!Number.isFinite(parsedT) || f > parsedT) {
      reselectRange.current = true;
      setToText(String(f));
    }
  };

  const normalizeToOnBlur = () => {
    const parsedF = parseInt(fromText, 10);
    const f = Math.max(1, Math.min(activeSurah.ayahs, Number.isFinite(parsedF) ? parsedF : 1));
    const parsedT = parseInt(toText, 10);
    const t = Math.max(1, Math.min(activeSurah.ayahs, Number.isFinite(parsedT) ? parsedT : f));
    setToText(String(t));
    if (t < f) {
      reselectRange.current = true;
      setFromText(String(t));
    }
  };

  const handleRangeChange = (raw: string, setter: (v: string) => void) => setter(onlyDigits(raw));

  const openSurahSheet = (s: SurahMeta) => {
    setSelectedSurah(s.n);
    setFromText('1');
    setToText(String(s.ayahs <= 7 ? s.ayahs : Math.min(3, s.ayahs)));
    setSheetMethod(practiceMode);
    setSheetOpen(true);
  };

  const startFromSheet = (mode: 'practice' | 'joining') => {
    setSheetOpen(false);
    onStartPractice(normalizedRange(), mode, sheetMethod);
  };

  const range = normalizedRange();
  const hasNewAyahs = useMemo(() => {
    const known = new Set<number>();
    for (const at of attempts) {
      if (at.range.surah !== range.surah) continue;
      for (let a = at.range.from; a <= at.range.to; a += 1) known.add(a);
    }
    for (let a = range.from; a <= range.to; a += 1) if (!known.has(a)) return true;
    return false;
  }, [attempts, range.surah, range.from, range.to]);
  const surah112 = surahs.find((s) => s.n === 112);

  return (
    <div className={`home-stack ${!hasHistory ? 'is-new-visitor' : ''}`}>
      <h1 className="sr-only">Quran Scribe</h1>
      {offlineReady && (
        <p className="offline-ready-line" role="status" data-testid="offline-ready">
          Ready for offline use
        </p>
      )}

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
          onContinue={onContinuePlan}
          onDiscardDraft={() => setDiscardOpen(true)}
          onLearnMore={onLearnMore}
          onRevise={(r) => onStartPractice(r, 'practice')}
          onOpenPlan={() => onOpenPlan('change')}
          onChooseNext={() => onOpenPlan('choose')}
        />
      )}

      {draft && day?.status !== 'todo' && (
        <section className="draft-strip" aria-label="Unfinished draft">
          <span>
            Unfinished <strong className="tabular">{formatRange(draft.range)}</strong>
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
              <span className="due-strip-meta">
                {due.length === 1
                  ? `${formatRange(nextDueRange)}${surahs.find((x) => x.n === nextDueRange.surah) ? ` · ${surahs.find((x) => x.n === nextDueRange.surah)!.nameEn}` : ''}`
                  : 'In mushaf order'}
                {retryQueue.length > 0 ? ` · ${retryQueue.length} later this session` : ''}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onStartPractice(nextDueRange, 'practice')}
            >
              <span>Start {formatRange(nextDueRange)}</span>
              <ArrowRight size={15} strokeWidth={1.6} aria-hidden="true" />
            </button>
          </div>

          {dueNowList.length > 1 && (
            <ul className="list-clean">
              {dueNowList.slice(0, 6).map((card) => {
                const s = surahs.find((x) => x.n === card.range.surah);
                const isRetry = retryKeys.has(`${card.range.surah}:${card.range.from}-${card.range.to}`);
                return (
                  <li key={card.id} className="list-row">
                    <div className="stack-xs">
                      <div style={{ fontSize: '0.875rem', fontWeight: 500 }} className="tabular">
                        {formatRange(card.range)}{' '}
                        {s && <span className="muted" style={{ fontWeight: 400 }}>{s.nameEn}</span>}
                      </div>
                      <div className="muted tabular" style={{ fontSize: '0.75rem' }}>
                        {isRetry ? 'Again later this session' : 'Due today'}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onStartPractice(card.range, 'practice')}
                    >
                      Practise
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {comingUpCards.length > 0 && (
        <section className="section-block" aria-label="Coming up">
          <h2 className="section-heading">Coming up</h2>
          <ul className="list-clean">
            {comingUpCards.slice(0, 6).map((card) => {
              const s = surahs.find((x) => x.n === card.range.surah);
              return (
                <li key={card.id} className="list-row">
                  <div className="stack-xs">
                    <div style={{ fontSize: '0.875rem', fontWeight: 500 }} className="tabular">
                      {formatRange(card.range)}{' '}
                      {s && <span className="muted" style={{ fontWeight: 400 }}>{s.nameEn}</span>}
                    </div>
                    <div className="muted tabular" style={{ fontSize: '0.75rem' }}>
                      {formatWhen(card.due, now)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onStartPractice(card.range, 'practice')}
                  >
                    Practise
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {showInstallOffer && hasHistory && (
        <section className="install-offer" aria-label="Install app" data-testid="install-offer">
          <div className="install-offer-head">
            <div className="stack-xs" style={{ minWidth: 0, flex: 1 }}>
              <span className="install-offer-title">Install Quran Scribe</span>
              <span className="muted" style={{ fontSize: '0.8125rem' }}>
                Keep it on your home screen and open it offline.
              </span>
            </div>
            <button
              type="button"
              className="btn btn-quiet btn-icon install-offer-close"
              onClick={onDismissInstall}
              aria-label="Dismiss install offer"
              data-testid="dismiss-install-btn"
            >
              <X size={17} strokeWidth={1.6} aria-hidden="true" />
            </button>
          </div>
          <div className="install-offer-actions">
            <InstallAppActions info={installInfo} compact />
          </div>
        </section>
      )}

      {/* Returning user: continue next ayahs when nothing is due and no draft */}
      {!day && nextToContinue && (
        <section className="due-strip" aria-label="Continue memorising">
          <div className="stack-xs">
            <span className="due-strip-title tabular">
              Continue {formatRange(nextToContinue)}
            </span>
            <span className="due-strip-meta">
              {surahs.find((x) => x.n === nextToContinue.surah)?.nameEn ?? `Surah ${nextToContinue.surah}`}
            </span>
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

      {startedAyahs > 0 && (
        <p className="home-progress-line tabular" data-testid="home-progress-line">
          {startedAyahs} {startedAyahs === 1 ? 'ayah' : 'ayahs'} practised
          {surahsStarted > 0 ? ` · ${surahsStarted} ${surahsStarted === 1 ? 'surah' : 'surahs'}` : ''}
        </p>
      )}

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

      {/* Searchable Surah picker: choosing a surah opens its range sheet in place */}
      <section className="section-block" aria-label="Choose a surah to memorise">
        <h2 className="section-heading">Choose a surah to memorise</h2>
        <div className="surah-search-wrap">
          <Search size={16} strokeWidth={1.6} className="surah-search-icon" aria-hidden="true" />
          <input
            type="search"
            className="input surah-search-input"
            placeholder="Search surah"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search surah"
            data-testid="surah-search-input"
          />
        </div>

        <div className="surah-grid" role="list">
          {filteredSurahs.map((s) => {
            const p = progressBySurah.get(s.n);
            const isSelected = selectedSurah !== null && s.n === selectedSurah;
            const started = p?.started ?? 0;
            return (
              <button
                key={s.n}
                type="button"
                role="listitem"
                className={`surah-row ${isSelected ? 'is-selected' : ''}`}
                aria-pressed={isSelected}
                data-testid={`surah-row-${s.n}`}
                onClick={() => openSurahSheet(s)}
              >
                <div className="surah-row-left">
                  <span className="surah-num tabular">{s.n}</span>
                  <div className="surah-names">
                    <span className="surah-name-en">{s.nameEn}</span>
                    <span className="surah-meta tabular">
                      {s.meaningEn} · {s.ayahs} ayahs
                      {started > 0 ? ` · ${started} practised` : ''}
                    </span>
                  </div>
                </div>
                <div className="surah-row-right">
                  <span className="surah-name-ar surah-glyph" aria-label={s.nameAr}>
                    {surahNameGlyph(s.n)}
                  </span>
                </div>
              </button>
            );
          })}
          {filteredSurahs.length === 0 && (
            <p className="muted" style={{ padding: '16px 0', margin: 0, fontSize: '0.875rem' }}>
              No surah matches &ldquo;{query}&rdquo;.
            </p>
          )}
        </div>
      </section>

      {/* Quiet saved cards list already handled by Coming up above */}

      <ConfirmSheet
        open={discardOpen && draft !== null}
        title="Discard this practice?"
        text={draft ? `Your writing for ${formatRange(draft.range)} will be deleted and not counted.` : ''}
        cancelLabel="Keep it"
        confirmLabel="Discard"
        onCancel={() => setDiscardOpen(false)}
        onConfirm={() => {
          setDiscardOpen(false);
          onDiscardDraft();
        }}
        testId="discard-sheet"
      />

      <BottomSheet
        open={sheetOpen}
        title={`Surah ${activeSurah.n} · ${activeSurah.nameEn}`}
        onClose={() => setSheetOpen(false)}
        testId="surah-range-sheet"
      >
        <div className="surah-sheet-head">
          <div className="stack-xs">
            <span className="surah-sheet-name">{activeSurah.nameEn}</span>
            <span className="muted" style={{ fontSize: '0.875rem' }}>
              {activeSurah.meaningEn} · {activeSurah.ayahs} ayahs
            </span>
          </div>
          <span className="surah-sheet-ar surah-glyph" aria-label={activeSurah.nameAr}>
            {surahNameGlyph(activeSurah.n)}
          </span>
        </div>

        <div className="sheet-option-group">
          <span className="settings-group-title">Ayah range</span>
          <div className="range-inputs">
            <label className="field">
              <span className="field-label">From ayah</span>
              <input
                type="text"
                inputMode="numeric"
                data-range-field="true"
                pattern="[0-9]*"
                className="input tabular"
                value={fromText}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => handleRangeChange(e.target.value, setFromText)}
                onBlur={normalizeFromOnBlur}
                aria-label="From ayah"
              />
            </label>
            <label className="field">
              <span className="field-label">To ayah</span>
              <input
                type="text"
                inputMode="numeric"
                data-range-field="true"
                pattern="[0-9]*"
                className="input tabular"
                value={toText}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => handleRangeChange(e.target.value, setToText)}
                onBlur={normalizeToOnBlur}
                aria-label="To ayah"
              />
            </label>
          </div>
          <span className="muted tabular" style={{ fontSize: '0.75rem' }}>
            {range.from === range.to
              ? `1 ayah selected (${formatRange(range)})`
              : `${range.to - range.from + 1} ayahs selected (${formatRange(range)})`}
          </span>
        </div>

        <div className="sheet-option-group">
          <span className="settings-group-title">How to write</span>
          <div className="method-switch" role="radiogroup" aria-label="How to write">
            {([
              { id: 'letters', label: 'Letters', Icon: Keyboard },
              { id: 'canvas', label: 'Handwriting', Icon: PenTool },
              { id: 'paper', label: 'Paper photo', Icon: Camera },
            ] as const).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                className={`method-switch-btn ${sheetMethod === id ? 'is-active' : ''}`}
                aria-pressed={sheetMethod === id}
                data-testid={`sheet-method-${id}`}
                onClick={() => setSheetMethod(id)}
              >
                <Icon size={15} strokeWidth={1.6} aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {hasNewAyahs && (
          <div className="sheet-option-group">
            <span className="settings-group-title">New ayahs</span>
            <div className="method-switch is-pair" role="radiogroup" aria-label="New ayahs">
              {([
                { value: true, label: 'Read first' },
                { value: false, label: 'I know them already' },
              ]).map(({ value, label }) => (
                <button
                  key={label}
                  type="button"
                  className={`method-switch-btn ${readFirst === value ? 'is-active' : ''}`}
                  aria-pressed={readFirst === value}
                  data-testid={value ? 'sheet-read-first' : 'sheet-from-memory'}
                  onClick={() => onReadFirstChange(value)}
                >
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="sheet-option-group">
          <button
            type="button"
            className="btn btn-primary sheet-primary-btn"
            onClick={() => startFromSheet('practice')}
            data-testid="start-practice-btn"
          >
            <span>Practise {formatRange(range)}</span>
            <ArrowRight size={16} strokeWidth={1.6} aria-hidden="true" />
          </button>
          {!(range.surah === 1 && range.from === 1) && range.from === range.to && (
            <>
              <button
                type="button"
                className="btn sheet-secondary-btn"
                onClick={() => startFromSheet('joining')}
                data-testid="start-joining-btn"
                aria-label="Joining drill"
              >
                <Link2 size={16} strokeWidth={1.6} aria-hidden="true" />
                <span>Joining drill</span>
              </button>
              <p className="sheet-option-desc" style={{ margin: 0 }}>
                Connects this ayah to the end of the one before it, so you practise the join.
              </p>
            </>
          )}
        </div>
      </BottomSheet>
    </div>
  );
}
