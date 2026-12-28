import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Camera, Keyboard, Link2, PenTool, Search } from 'lucide-react';
import type { Attempt, AyahRange, SurahMeta } from '../../types';
import type { PracticeInputMode } from '../../db';
import { surahNameGlyph, surahProgress, type LearningCard } from '../services';
import { onlyDigits } from '../utils/format';
import { portionName } from '../utils/planText';
import { useRemembered } from '../utils/viewState';
import { BottomSheet } from './BottomSheet';
import { ScreenHeader } from './ScreenHeader';

interface SurahListViewProps {
  surahs: SurahMeta[];
  cards: LearningCard[];
  attempts: Attempt[];
  practiceMode: PracticeInputMode;
  readFirst: boolean;
  onReadFirstChange: (value: boolean) => void;
  onStartPractice: (range: AyahRange, mode: 'practice' | 'joining', inputMethod?: PracticeInputMode) => void;
  onBack: () => void;
}

/** All surahs to choose from. It is a page of its own, so it scrolls like one and Back leads out. */
export function SurahListView({
  surahs,
  cards,
  attempts,
  practiceMode,
  readFirst,
  onReadFirstChange,
  onStartPractice,
  onBack,
}: SurahListViewProps) {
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

  const startedBySurah = useMemo(
    () => new Map(surahProgress(cards, attempts, surahs, Date.now()).map((p) => [p.surah, p.started])),
    [cards, attempts, surahs]
  );

  const normalizedRange = (surah: SurahMeta = activeSurah): AyahRange => {
    const parsedFrom = parseInt(fromText, 10);
    const parsedTo = parseInt(toText, 10);
    const a = Math.max(1, Math.min(surah.ayahs, Number.isFinite(parsedFrom) ? parsedFrom : 1));
    const b = Math.max(1, Math.min(surah.ayahs, Number.isFinite(parsedTo) ? parsedTo : a));
    return { surah: surah.n, from: Math.min(a, b), to: Math.max(a, b) };
  };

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

  return (
    <div className="surah-list-view">
      <ScreenHeader title="Choose a surah" backLabel="Back to Home" onBack={onBack} />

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
          const isSelected = selectedSurah !== null && s.n === selectedSurah;
          const started = startedBySurah.get(s.n) ?? 0;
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
            <span>Practise {portionName(surahs, range)}</span>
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
