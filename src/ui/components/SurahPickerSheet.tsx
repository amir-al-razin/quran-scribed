import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { SurahMeta } from '../../types';
import { surahNameGlyph } from '../services';
import { onlyDigits } from '../utils/format';
import { pageOfJuz } from '../utils/juz';
import { BottomSheet } from './BottomSheet';

interface SurahPickerSheetProps {
  open: boolean;
  surahs: SurahMeta[];
  currentSurah: number | null;
  onClose: () => void;
  onSelect: (surah: SurahMeta) => void;
  title?: string;
  /** With this, a typed number also offers that page and juz. */
  onSelectPage?: (page: number) => void;
}

export function SurahPickerSheet({
  open,
  surahs,
  currentSurah,
  onClose,
  onSelect,
  title = 'Choose surah',
  onSelectPage,
}: SurahPickerSheetProps) {
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const places = useMemo(() => {
    const typed = /^\s*(p(?:age)?\.?|j(?:uz)?\.?)?\s*([\d\u09E6-\u09EF\u0660-\u0669\u06F0-\u06F9]+)\s*$/i.exec(query);
    if (!onSelectPage || !typed) return [];
    const n = Number(onlyDigits(typed[2]!));
    const kind = typed[1]?.[0]?.toLowerCase();
    return [
      ...(kind !== 'j' && n >= 1 && n <= 604 ? [{ id: `page-${n}`, name: `Page ${n}`, page: n }] : []),
      ...(kind !== 'p' && n >= 1 && n <= 30 ? [{ id: `juz-${n}`, name: `Juz ${n}`, page: pageOfJuz(n) }] : []),
    ];
  }, [query, onSelectPage]);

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
      title={title}
      onClose={onClose}
      testId="mushaf-surah-sheet"
    >
      <div className="surah-search-wrap">
        <Search size={16} strokeWidth={1.6} className="surah-search-icon" aria-hidden="true" />
        <input
          type="search"
          className="input surah-search-input"
          placeholder={onSelectPage ? 'Surah, page or juz' : 'Search surah'}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={onSelectPage ? 'Surah, page or juz' : 'Search surah'}
          enterKeyHint={onSelectPage ? 'go' : 'search'}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !onSelectPage || !query.trim()) return;
            if (places[0]) onSelectPage(places[0].page);
            else if (filtered[0]) onSelect(filtered[0]);
            else return;
            onClose();
          }}
          data-testid="mushaf-surah-search"
        />
      </div>

      <div className="surah-grid mushaf-surah-list" role="list">
        {places.map((p) => (
          <button
            key={p.id}
            type="button"
            role="listitem"
            className="surah-row goto-row"
            data-testid={`goto-${p.id}`}
            onClick={() => {
              onSelectPage?.(p.page);
              onClose();
            }}
          >
            <span className="surah-name-en tabular">{p.name}</span>
            {p.id.startsWith('juz') && <span className="surah-meta tabular">p. {p.page}</span>}
          </button>
        ))}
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
        {filtered.length === 0 && places.length === 0 && (
          <p className="muted" style={{ padding: '16px 0', margin: 0, fontSize: '0.875rem' }}>
            No surah matches &ldquo;{query}&rdquo;.
          </p>
        )}
      </div>
    </BottomSheet>
  );
}
