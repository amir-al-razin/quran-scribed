import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { WordUnit } from '../../types';
import { hiddenAt, hideSteps, wordText, type WordSpan } from '../services';

const PEEK_MS = 2000;

interface ReadingAyahProps {
  words: WordUnit[];
  parts: WordSpan[];
  /** Zero shows everything. */
  step: number;
  part: number;
  onPart: (part: number) => void;
}

/** The ayah to read. Hidden words leave a blank of their own width, so no line ever moves. */
export function ReadingAyah({ words, parts, step, part, onPart }: ReadingAyahProps) {
  const [peeked, setPeeked] = useState<ReadonlySet<number>>(new Set());
  const timers = useRef<number[]>([]);

  const inParts = parts.length > 1 && (step > 0 || part > 0);
  const span = inParts ? parts[part]! : { from: 0, to: words.length };
  const count = span.to - span.from;
  const hidden = hiddenAt(count, step, hideSteps(count, parts.length > 1));

  useEffect(() => {
    setPeeked(new Set());
    return () => {
      timers.current.forEach((t) => window.clearTimeout(t));
      timers.current = [];
    };
  }, [step, part]);

  const peek = (index: number) => {
    setPeeked((prev) => new Set(prev).add(index));
    timers.current.push(
      window.setTimeout(() => {
        setPeeked((prev) => {
          const next = new Set(prev);
          next.delete(index);
          return next;
        });
      }, PEEK_MS)
    );
  };

  return (
    <>
      <div
        className={`read-ayah ${words.length > 40 ? 'is-long' : ''}`}
        dir="rtl"
        lang="ar"
        data-testid="read-ayah"
      >
        {words.slice(span.from, span.to).map((w, i) => {
          const text = wordText(w);
          // One plain space between words, so lines break where they did before.
          const gap = i > 0 ? ' ' : '';
          if (!hidden.has(i)) return <span key={i}>{gap}<span className="read-word">{text}</span></span>;
          const shown = peeked.has(i);
          return (
            <span key={i}>
              {gap}
              <button
                type="button"
                className={`read-word is-blank ${shown ? 'is-shown' : ''}`}
                onClick={() => peek(i)}
                aria-label={shown ? text : `Hidden word ${span.from + i + 1}. Tap to see it.`}
                data-testid={`blank-${span.from + i}`}
              >
                <span aria-hidden="true">{text}</span>
              </button>
            </span>
          );
        })}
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
