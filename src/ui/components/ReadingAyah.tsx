import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { WordUnit } from '../../types';
import { withoutMeaning, type AyahMeanings } from '../../meanings/store';
import { FittedAyah } from './FittedAyah';
import { WordBubble } from './WordBubble';
import { hiddenAt, hideSteps, wordText, type WordSpan } from '../services';

const PEEK_MS = 2000;
/** A mouse that only crosses the ayah opens nothing. */
const HOVER_MS = 150;

interface ReadingAyahProps {
  words: WordUnit[];
  parts: WordSpan[];
  /** Zero shows everything. */
  step: number;
  part: number;
  onPart: (part: number) => void;
  meanings: AyahMeanings;
  lang: 'en' | 'bn';
  /** A small meaning under every word, as long as no word is hidden. */
  showMeanings: boolean;
  onWordTap: () => void;
  onRetryMeanings: () => void;
}

/**
 * The ayah to read. Hidden words leave a blank of their own width, so no line ever moves. A tap on a
 * word shows its meaning; on a hidden one the meaning comes first and the word with the next tap.
 */
export function ReadingAyah({
  words,
  parts,
  step,
  part,
  onPart,
  meanings,
  lang,
  showMeanings,
  onWordTap,
  onRetryMeanings,
}: ReadingAyahProps) {
  const [peeked, setPeeked] = useState<ReadonlySet<number>>(new Set());
  const [open, setOpen] = useState<{ word: number; byHover: boolean } | null>(null);
  /** The word the Tab key goes to. The arrow keys move on from it. */
  const [tabWord, setTabWord] = useState(0);
  const timers = useRef<number[]>([]);
  const hover = useRef(0);
  const area = useRef<HTMLDivElement | null>(null);
  const bubbleId = useId();

  const inParts = parts.length > 1 && (step > 0 || part > 0);
  const span = inParts ? parts[part]! : { from: 0, to: words.length };
  const count = span.to - span.from;
  const hidden = hiddenAt(count, step, hideSteps(count, parts.length > 1));
  /** Words by their place in the whole ayah from here on. */
  const isHidden = (word: number) => hidden.has(word - span.from);
  const underWords = showMeanings && step === 0 && meanings.list !== null;

  useEffect(() => {
    setPeeked(new Set());
    setOpen(null);
    return () => {
      timers.current.forEach((t) => window.clearTimeout(t));
      timers.current = [];
      window.clearTimeout(hover.current);
    };
  }, [step, part, words]);

  // Escape, or a tap anywhere else, closes the bubble. Scrolling does not.
  const isOpen = open !== null;
  useEffect(() => {
    if (!isOpen) return;
    let from: { x: number; y: number } | null = null;
    const down = (e: globalThis.PointerEvent) => {
      const ours = e.target instanceof Element && e.target.closest('.read-word, .word-bubble');
      from = ours ? null : { x: e.clientX, y: e.clientY };
    };
    const up = (e: globalThis.PointerEvent) => {
      if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 10) setOpen(null);
      from = null;
    };
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null);
    };
    document.addEventListener('pointerdown', down);
    document.addEventListener('pointerup', up);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('keydown', key);
    };
  }, [isOpen]);

  const peek = (word: number) => {
    setPeeked((prev) => new Set(prev).add(word));
    timers.current.push(
      window.setTimeout(() => {
        setPeeked((prev) => {
          const next = new Set(prev);
          next.delete(word);
          return next;
        });
        setOpen((now) => (now?.word === word ? null : now));
      }, PEEK_MS)
    );
  };

  const tap = (word: number) => {
    window.clearTimeout(hover.current);
    setTabWord(word);
    const here = open?.word === word && !open.byHover;
    if (isHidden(word) && !peeked.has(word) && (here || !meanings.of(word))) {
      // Seen the meaning already, or there is none to show first.
      if (!here) setOpen(null);
      peek(word);
      return;
    }
    if (isHidden(word) && !meanings.of(word)) return; // it is in sight already
    if (here) {
      setOpen(null);
      return;
    }
    onWordTap();
    if (meanings.status === 'offline' || meanings.status === 'failed') onRetryMeanings();
    setOpen({ word, byHover: false });
  };

  const onHover = (e: PointerEvent, word: number, on: boolean) => {
    if (e.pointerType !== 'mouse' || underWords) return;
    window.clearTimeout(hover.current);
    hover.current = window.setTimeout(
      () =>
        setOpen((now) => {
          if (now && !now.byHover) return now;
          return on && !isHidden(word) && meanings.of(word) ? { word, byHover: true } : null;
        }),
      HOVER_MS
    );
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const at = (e.target as Element).closest('[data-word]')?.getAttribute('data-word');
    if (at === undefined || at === null) return;
    // Arabic runs to the left.
    const to = { ArrowLeft: Number(at) + 1, ArrowRight: Number(at) - 1, Home: span.from, End: span.to - 1 }[e.key];
    if (to === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    if (to < span.from || to >= span.to) return;
    setTabWord(to);
    area.current?.querySelector<HTMLElement>(`[data-word="${to}"]`)?.focus();
    // An open bubble goes along, but never shows a clue that was not asked for.
    if (open) setOpen(isHidden(to) ? null : { word: to, byHover: false });
  };

  const openMeaning = open ? meanings.of(open.word) : null;
  const inBubble = (word: number) =>
    open !== null && (open.word === word || (!!openMeaning && word >= openMeaning.from && word < openMeaning.to));
  const tabStop = tabWord >= span.from && tabWord < span.to ? tabWord : span.from;

  const wordButton = (word: number) => {
    const text = wordText(words[word]!);
    const blank = isHidden(word);
    const shown = peeked.has(word);
    return (
      <button
        type="button"
        className={`read-word ${blank ? 'is-blank' : ''} ${shown ? 'is-shown' : ''} ${inBubble(word) ? 'is-open' : ''}`}
        onClick={() => tap(word)}
        onPointerEnter={(e) => onHover(e, word, true)}
        onPointerLeave={(e) => onHover(e, word, false)}
        onFocus={() => setTabWord(word)}
        tabIndex={word === tabStop ? 0 : -1}
        aria-label={
          blank && !shown ? `Hidden word ${word + 1}. Tap to see ${meanings.of(word) ? 'its meaning' : 'it'}.` : text
        }
        aria-describedby={open?.word === word ? bubbleId : undefined}
        data-word={word}
        data-testid={blank ? `blank-${word}` : `read-word-${word}`}
      >
        {blank ? <span aria-hidden="true">{text}</span> : text}
      </button>
    );
  };

  /** One plain space between words, so lines break where they always did. */
  const line: ReactNode[] = [];
  for (let i = span.from; i < span.to; ) {
    const under = underWords ? meanings.list!.find((m) => m.from === i) : undefined;
    const to = under ? Math.min(under.to, span.to) : i + 1;
    const inside: ReactNode[] = [];
    for (let w = i; w < to; w += 1) inside.push(<Fragment key={w}>{w > i ? ' ' : ''}{wordButton(w)}</Fragment>);
    line.push(
      <Fragment key={i}>
        {i > span.from ? ' ' : ''}
        {under ? (
          <span className="read-unit">
            <span>{inside}</span>
            <span className="read-under" lang={lang} dir="auto" translate="no">
              {under.text ?? '\u00a0'}
            </span>
          </span>
        ) : (
          inside
        )}
      </Fragment>
    );
    i = to;
  }

  return (
    <>
      <div
        ref={area}
        className="read-area"
        onKeyDown={onKeyDown}
        onBlur={(e) => {
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(null);
        }}
      >
        <FittedAyah
          fitKey={underWords ? meanings.list : words}
          className={`read-ayah ${underWords ? 'has-meanings' : ''}`}
          data-testid="read-ayah"
        >
          {line}
        </FittedAyah>
        <div role="status">
          {open && (
            <WordBubble id={bubbleId} area={area} word={open.word}>
              {openMeaning ? (
                <span lang={lang} dir="auto" translate="no" data-testid="word-meaning">
                  {openMeaning.text}
                </span>
              ) : (
                <span className="word-bubble-note" data-testid="word-meaning-missing">
                  {withoutMeaning(meanings.status)}
                </span>
              )}
              {isHidden(open.word) && !peeked.has(open.word) && (
                <button type="button" className="text-btn" onClick={() => peek(open.word)} data-testid="show-word-btn">
                  Show the word
                </button>
              )}
            </WordBubble>
          )}
        </div>
      </div>

      {inParts && (
        <div className="part-progress-wrap" role="group" aria-label="Ayah parts">
          <button
            type="button"
            className="part-nav-btn"
            aria-label="Previous part"
            disabled={part <= 0}
            onClick={() => onPart(part - 1)}
          >
            <ChevronLeft size={13} strokeWidth={1.8} aria-hidden="true" />
          </button>
          <div className="part-progress-track">
            <div className="part-progress-fill" style={{ width: `${((part + 1) / parts.length) * 100}%` }} />
          </div>
          <span
            className="part-progress-count tabular"
            data-testid="read-part"
            aria-label={`Part ${part + 1} of ${parts.length}`}
          >
            {part + 1} / {parts.length}
          </span>
          <button
            type="button"
            className="part-nav-btn"
            aria-label="Next part"
            disabled={part >= parts.length - 1}
            onClick={() => onPart(part + 1)}
          >
            <ChevronRight size={13} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}
