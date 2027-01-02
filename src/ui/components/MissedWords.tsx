import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { ComposeKey, ComposeLevel, WordUnit } from '../../types';
import type { CueLanguage, MissedDraft } from '../../db';
import { checkWord, displayWordUnchecked, getAyah, hideParts, partsFor, wordText } from '../services';
import { hapticTick } from '../utils/haptics';
import {
  computeKeyboardLayout,
  isDesktopShortcutsActive,
  isModalOpen,
  isTextInputFocused,
  useLetterKeys,
  useViewportWidth,
} from '../utils/letterKeys';
import { AyahEnd, AyahEndText } from './AyahMark';
import { LetterKeyboard } from './LetterKeyboard';

/** So that it stays short. */
export const MOST_WORDS = 10;
/** A word missed this often before is chosen first when there are too many. */
const OFTEN = 2;
/** Words of the ayah before, when the first word of an ayah is to be written. */
const LEAD_IN = 3;

export interface MissedWord {
  ayah: number;
  word: number;
  /** The first word after a step from one ayah to the next that was weak. */
  join?: boolean;
}

/** The practice of these words, in the order of the text. `seen` tells how often each was missed so far. */
export function startMissed(words: readonly MissedWord[], seen: ReadonlyMap<string, number> = new Map()): MissedDraft {
  const weight = (w: MissedWord) => (w.join ? 2 : 0) + ((seen.get(`${w.ayah}:${w.word}`) ?? 0) >= OFTEN ? 1 : 0);
  const queue = [...words]
    .sort((a, b) => weight(b) - weight(a) || a.ayah - b.ayah || a.word - b.word)
    .slice(0, MOST_WORDS)
    .sort((a, b) => a.ayah - b.ayah || a.word - b.word)
    .map(({ ayah, word }) => ({ ayah, word, again: false }));
  return { queue, total: queue.length, right: 0, keys: [], shown: false };
}

/** The word is written: it leaves when it is right, and is shown when it is not. */
export function finishMissed(now: MissedDraft, words: readonly WordUnit[], level: ComposeLevel): MissedDraft {
  const word = words[now.queue[0]?.word ?? -1];
  if (!word || now.shown || now.keys.length === 0) return now;
  return checkWord(now.keys, word, level).mark === 'correct'
    ? { ...now, queue: now.queue.slice(1), right: now.right + 1, keys: [] }
    : { ...now, shown: true };
}

/** On from a word that was shown. It comes back once, at the end. */
export function nextMissed(now: MissedDraft): MissedDraft {
  const [first, ...rest] = now.queue;
  if (!first || !now.shown) return now;
  return { ...now, queue: first.again ? rest : [...rest, { ...first, again: true }], keys: [], shown: false };
}

interface MissedWordsProps {
  surah: number;
  draft: MissedDraft;
  /** The ayah that stays on the screen when all is done. */
  lastAyah: number;
  /** More than one ayah was written, so say which one this is. */
  several: boolean;
  wordsOf: (ayah: number) => readonly WordUnit[];
  level: ComposeLevel;
  cueLang: CueLanguage;
  haptics: boolean;
  onChange: (update: (now: MissedDraft) => MissedDraft) => void;
  onClose: () => void;
}

/** The ayah with only its missed words left out, to write those once more. Nothing here is counted. */
export function MissedWords({ surah, draft, lastAyah, several, wordsOf, level, cueLang, haptics, onChange, onClose }: MissedWordsProps) {
  const at = draft.queue[0];
  const ayah = at?.ayah ?? lastAyah;
  const words = wordsOf(ayah) as WordUnit[];
  const [before, setBefore] = useState<{ ayah: number; words: string[] } | null>(null);
  const [physicalPress, setPhysicalPress] = useState<{ id: string; tick: number } | null>(null);
  const viewportW = useViewportWidth();

  useEffect(() => {
    if (ayah < 2) return;
    let active = true;
    void getAyah({ surah, ayah: ayah - 1 }).then(
      (prev) => active && setBefore({ ayah, words: prev.slice(-LEAD_IN).map(wordText) }),
      () => {}
    );
    return () => {
      active = false;
    };
  }, [surah, ayah]);

  const keys = useMemo(
    () => partsFor(words, level).find((p) => at && at.word >= p.fromWord && at.word < p.toWord)?.keys ?? [],
    [words, level, at?.word]
  );
  const { positionalMap } = useMemo(
    () => computeKeyboardLayout(keys, viewportW),
    [keys, viewportW]
  );
  // Of a very long ayah only the part around the word.
  const span = useMemo(
    () => hideParts(words).find((p) => at && at.word >= p.from && at.word < p.to) ?? { from: 0, to: words.length },
    [words, at?.word]
  );

  const onKey = (key: ComposeKey) => onChange((now) => (now.shown ? now : { ...now, keys: [...now.keys, key.id] }));
  const onPhysicalKey = useCallback((key: ComposeKey) => {
    setPhysicalPress((prev) => ({ id: key.id, tick: (prev?.tick ?? 0) + 1 }));
  }, []);
  const onBackspace = () => onChange((now) => (now.shown ? now : { ...now, keys: now.keys.slice(0, -1) }));
  const finish = () => {
    if (at && draft.keys.length > 0 && finishMissed(draft, words, level).shown) hapticTick(haptics, 'error');
    onChange((now) => finishMissed(now, wordsOf(now.queue[0]?.ayah ?? ayah), level));
  };
  const writing = !!at && !draft.shown;
  useLetterKeys({
    keys,
    positionalMap,
    haptics,
    onKey,
    onPhysicalKey,
    onSpace: finish,
    onBackspace,
    onEnter: draft.keys.length > 0 ? finish : undefined,
    off: !writing,
  });

  // Enter continues past the revealed word or finishes the drill on desktop.
  useEffect(() => {
    if (writing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter') return;
      if (!isDesktopShortcutsActive() || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTextInputFocused(e.target) || isModalOpen()) return;
      if (e.target instanceof Element && e.target.closest('button, a, [role="button"]')) return;
      e.preventDefault();
      if (at) onChange(nextMissed);
      else onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [writing, at, onChange, onClose]);

  const blanks = new Set(draft.queue.filter((q) => q.ayah === ayah).map((q) => q.word));
  const wrote = draft.keys.length > 0 ? displayWordUnchecked(draft.keys) : '';
  const place = !at
    ? draft.right === draft.total
      ? `All ${draft.total === 1 ? 'right' : `${draft.total} right`}`
      : `${draft.right} of ${draft.total} right`
    : at.again
      ? 'Once more'
      : `Missed word ${draft.total - draft.queue.filter((q) => !q.again).length + 1} of ${draft.total}`;

  return (
    <section className="letters-stage missed-stage" aria-label="Practise the missed words" data-testid="missed-stage">
      <div className="compose-hero">
        <p className="missed-head tabular">
          <span role="status" data-testid="missed-place">
            {several && at ? `Ayah ${ayah} · ${place}` : place}
          </span>
          {at && (
            <button type="button" className="text-btn" onClick={onClose} data-testid="missed-skip">
              Skip
            </button>
          )}
        </p>

        <div className="missed-text">
          {at?.word === 0 && before?.ayah === ayah && (
            <div className="missed-before" dir="rtl" lang="ar" data-testid="missed-before">
              <AyahEndText ayah={ayah - 1} words={before.words} />
            </div>
          )}
          <div className={`missed-ayah ${span.to - span.from > 18 ? 'is-long' : ''}`} dir="rtl" lang="ar" data-testid="missed-ayah">
            {words.slice(span.from, span.to).map((word, i) => {
              const index = span.from + i;
              const here = at?.word === index;
              const shown = !blanks.has(index) ? (
                <span key={index}>{wordText(word)}</span>
              ) : (
                <span
                  key={index}
                  className={`missed-blank ${here ? 'is-here' : ''} ${here && draft.shown ? 'is-shown' : ''}`}
                  data-testid={here ? 'missed-here' : `missed-blank-${index}`}
                  aria-label={here && !draft.shown ? `Your word: ${wrote || 'empty'}` : here ? undefined : 'Missing word'}
                >
                  {here ? (draft.shown ? wordText(word) : wrote || '\u00a0') : '\u00a0'}
                </span>
              );
              return index === words.length - 1 ? <AyahEnd key={index} ayah={ayah}>{shown}</AyahEnd> : shown;
            })}
          </div>
        </div>

        {writing ? (
          <button
            type="button"
            className="text-btn missed-show"
            onClick={() => onChange((now) => ({ ...now, shown: true, keys: [] }))}
            data-testid="missed-show"
          >
            Show the word
          </button>
        ) : (
          <span />
        )}
      </div>

      {writing ? (
        <LetterKeyboard
          keys={keys}
          cueLang={cueLang}
          haptics={haptics}
          onKey={onKey}
          onSpace={finish}
          onBackspace={onBackspace}
          onBackspaceRepeat={() => {
            onBackspace();
            return draft.keys.length > 1;
          }}
          onCheck={finish}
          canBackspace={draft.keys.length > 0}
          canCheck={draft.keys.length > 0}
          shortcutMap={positionalMap}
          physicalPress={physicalPress}
        />
      ) : (
        <div className="read-bar">
          {wrote && at && (
            <p className="missed-wrote" role="status" data-testid="missed-wrote">
              You wrote{' '}
              <bdi className="check-error-ar" dir="rtl" lang="ar">
                {wrote}
              </bdi>
            </p>
          )}
          <div className="read-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={at ? () => onChange(nextMissed) : onClose}
              data-testid={at ? 'missed-next' : 'missed-done'}
            >
              <span>{at ? 'Next' : 'Back to the results'}</span>
              {at && <ArrowRight size={16} strokeWidth={1.6} aria-hidden="true" />}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
