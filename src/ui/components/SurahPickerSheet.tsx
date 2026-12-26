import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { SurahMeta } from '../../types';
import { surahNameGlyph } from '../services';
import { BottomSheet } from './BottomSheet';

interface SurahPickerSheetProps {
  open: boolean;
  surahs: SurahMeta[];
  currentSurah: number | null;
  onClose: () => void;
  onSelect: (surah: SurahMeta) => void;
}

export function SurahPickerSheet({
  open,
  surahs,
  currentSurah,
  onClose,
  onSelect,
}: SurahPickerSheetProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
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

  return (
    <BottomSheet
      open={open}
      title="Choose surah"
      onClose={onClose}
      testId="mushaf-surah-sheet"
    >
      <div className="surah-search-wrap">
        <Search size={16} strokeWidth={1.6} className="surah-search-icon" aria-hidden="true" />
        <input
          type="search"
          className="input surah-search-input"
          placeholder="Search surah"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search surah"
          data-testid="mushaf-surah-search"
        />
      </div>

      <div className="surah-grid mushaf-surah-list" role="list">
        {filtered.map((s) => {
          const selected = s.n === currentSurah;
          return (
            <button
              key={s.n}
              type="button"
              role="listitem"
              className={`surah-row ${selected ? 'is-selected' : ''}`}
              aria-pressed={selected}
              data-testid={`mushaf-surah-row-${s.n}`}
              onClick={() => {
                onSelect(s);
                onClose();
              }}
            >
              <div className="surah-row-left">
                <span className="surah-num tabular">{s.n}</span>
                <div className="surah-names">
                  <span className="surah-name-en">{s.nameEn}</span>
                  <span className="surah-meta tabular">
                    {s.meaningEn} · {s.ayahs} ayahs · p. {s.startPage}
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
        {filtered.length === 0 && (
          <p className="muted" style={{ padding: '16px 0', margin: 0, fontSize: '0.875rem' }}>
            No surah matches &ldquo;{query}&rdquo;.
          </p>
        )}
      </div>
    </BottomSheet>
  );
}
