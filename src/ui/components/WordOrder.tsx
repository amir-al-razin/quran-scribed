import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Undo2 } from 'lucide-react';
import type { WordUnit } from '../../types';
import { isNextTile, mixedTiles, tileGroups, validTiles, wordText } from '../services';
import { hapticTick } from '../utils/haptics';
import { AyahEnd } from './AyahMark';

/** Words of the group before, kept in sight so the place in a long ayah is clear. */
const LEAD_IN = 3;

interface WordOrderProps {
  ayah: number;
  words: WordUnit[];
  /** Any fixed number of this ayah, so its words are mixed the same way each time. */
  seed: number;
  cue: string;
  cueLang: 'en' | 'bn';
  prevLabel?: string;
  prevTail?: ReactNode;
  haptics: boolean;
  /** Words were never put in order before, so say how it goes. */
  firstTime: boolean;
  tiles: number[] | undefined;
  misses: number[] | undefined;
  onChange: (update: (tiles: number[], misses: number[]) => { tiles: number[]; tileMisses: number[] }) => void;
  onUseLetters: () => void;
}

/** Build the ayah by tapping its mixed words in order, a few at a time. A step towards writing it. */
export function WordOrder({
  ayah,
  words,
  seed,
  cue,
  cueLang,
  prevLabel,
  prevTail,
  haptics,
  firstTime,
  tiles,
  misses = [],
  onChange,
  onUseLetters,
}: WordOrderProps) {
  const [missed, setMissed] = useState<{ tile: number; tick: number } | null>(null);
  const tick = useRef(0);
  const placed = validTiles(words, tiles);
  const groups = tileGroups(words.length);
  const done = placed.length >= words.length;
  const groupIndex = done ? groups.length - 1 : groups.findIndex((g) => placed.length < g.to);
  const group = groups[groupIndex]!;
  const mixed = mixedTiles(words, group, seed);
  // After two wrong taps for one word, point at the right one. Nobody gets stuck.
  const helped = !done && misses.filter((m) => m === placed.length).length >= 2;

  useEffect(() => {
    if (!missed) return;
    const timer = window.setTimeout(() => setMissed(null), 2500);
    return () => window.clearTimeout(timer);
  }, [missed]);

  const tap = (tile: number) => {
    if (isNextTile(words, placed, tile)) {
      hapticTick(haptics, 'tap');
      setMissed(null);
    } else {
      tick.current += 1;
      setMissed({ tile, tick: tick.current });
    }
    // Built on the newest state, so quick taps are never lost.
    onChange((prevTiles, prevMisses) => {
      const now = validTiles(words, prevTiles);
      if (now.includes(tile) || now.length >= words.length) return { tiles: now, tileMisses: prevMisses };
      return isNextTile(words, now, tile)
        ? { tiles: [...now, tile], tileMisses: prevMisses }
        : { tiles: now, tileMisses: [...prevMisses, now.length] };
    });
  };

  const undo = () => {
    setMissed(null);
    onChange((prevTiles, prevMisses) => ({ tiles: validTiles(words, prevTiles).slice(0, -1), tileMisses: prevMisses }));
  };

  const from = done ? 0 : Math.max(0, group.from - LEAD_IN);
  const size = words.length > 18 ? 'is-long' : words.length > 8 ? 'is-medium' : '';

  return (
    <section className="order-stage" aria-label="Put the words in order" data-testid="order-stage">
      <div className="order-scroll">
        {cue && !(done && words.length > 40) && (
          <p className={`order-cue ${done ? '' : 'is-short'}`} lang={cueLang}>
            {cue}
          </p>
        )}
        {prevTail && (
          <div className="stack-xs read-prev">
            <span className="muted" style={{ fontSize: '0.75rem' }}>{prevLabel}</span>
            <div className="ar-text" dir="rtl" lang="ar">{prevTail}</div>
          </div>
        )}
        <div className={`order-answer ${size}`} dir="rtl" lang="ar" data-testid="order-answer">
          {placed.slice(from).map((tile, i) => (
            <span key={from + i}>
              {i > 0 ? ' ' : ''}
              {from + i === words.length - 1 ? (
                <AyahEnd ayah={ayah}>{wordText(words[tile]!)}</AyahEnd>
              ) : (
                <span className={!done && from + i < group.from ? 'is-before' : ''}>{wordText(words[tile]!)}</span>
              )}
            </span>
          ))}
          {!done && <span className="order-next" aria-hidden="true" />}
        </div>
      </div>

      {done ? (
        <div className="read-bar">
          <p className="order-note" role="status" data-testid="order-done">
            Every word in its place
          </p>
          <div className="read-actions">
            <button type="button" className="btn btn-primary" onClick={onUseLetters} data-testid="order-write">
              <span>Write it</span>
              <ArrowRight size={16} strokeWidth={1.6} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        <div className="order-dock">
          <p className="order-note" role="status" data-testid="order-note">
            {missed ? 'Not yet, another word comes first' : firstTime && placed.length === 0 ? 'Tap the words in order' : ''}
          </p>
          <div className="order-tiles" dir="rtl" lang="ar" data-testid="order-tiles">
            {mixed.map((tile) => {
              const used = placed.includes(tile);
              const wrong = missed?.tile === tile;
              return (
                <button
                  // A new key replays the small movement when the same word is tapped again.
                  key={wrong ? `${tile}-${missed.tick}` : tile}
                  type="button"
                  className={[
                    'order-tile',
                    used ? 'is-used' : '',
                    wrong ? 'is-missed' : '',
                    helped && !used && isNextTile(words, placed, tile) ? 'is-pointed' : '',
                  ].join(' ')}
                  disabled={used}
                  aria-hidden={used || undefined}
                  onClick={() => tap(tile)}
                  data-testid={`tile-${tile}`}
                >
                  {wordText(words[tile]!)}
                </button>
              );
            })}
          </div>
          <div className="order-actions">
            <button
              type="button"
              className="btn btn-quiet"
              onClick={undo}
              disabled={placed.length === 0}
              data-testid="order-undo"
            >
              <Undo2 size={16} strokeWidth={1.6} aria-hidden="true" />
              <span>Undo</span>
            </button>
            {groups.length > 1 && (
              <span className="part-progress-count tabular" data-testid="order-progress">
                {placed.length} / {words.length}
              </span>
            )}
            <button type="button" className="btn btn-quiet" onClick={onUseLetters} data-testid="order-use-letters">
              Use letters
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
