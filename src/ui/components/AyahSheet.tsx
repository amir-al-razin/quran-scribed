import { useEffect, useState } from 'react';
import { ArrowRight, BookOpen } from 'lucide-react';
import type { AyahRange, AyahRef, SurahMeta, WordUnit } from '../../types';
import { play, stop, usePlayer } from '../../audio/player';
import { getAyah, pageOf } from '../../data';
import { isLearnedState, STAGE_LABEL, STAGE_RANK, wordText, type AyahState, type LearningCard } from '../services';
import { whenInWords } from '../utils/format';
import { ayahsText, countOf, portionName } from '../utils/planText';
import { ayahTitle, PlayButton, PlayerMessage, type AudioSettings } from './AyahPlayer';
import { AyahEndText } from './AyahMark';
import { BottomSheet } from './BottomSheet';

const OWNER = 'ayah-sheet';
/** A longer ayah shows its beginning only: enough to know which one it is. */
const LONGEST = 14;
const BEGINNING = 10;

export interface AyahInfo {
  ayah: AyahRef;
  state: AyahState;
  due: boolean;
  /** Due, but it waits for a day with more room. */
  waits: boolean;
  /** Times it was written and checked. */
  written: number;
  /** The words were put in order, and writing it is what is left. */
  toWrite: boolean;
  /** The portions that bring it back, the soonest first. */
  portions: LearningCard[];
}

function stateText({ state, written, toWrite }: AyahInfo): string {
  if (isLearnedState(state)) return STAGE_LABEL[state];
  if (state === 'new') return 'Not started';
  if (written > 0) return 'Started, needs another try';
  return toWrite ? 'Started, left to write' : 'Started';
}

function comesBack({ portions, due, waits }: AyahInfo, now: number): string | null {
  const first = portions[0];
  if (!first) return null;
  const when = due ? 'now' : waits ? 'soon' : whenInWords(first.due, now);
  const { from, to } = first.range;
  return from === to ? when : `${when}, with ${ayahsText({ from, to })}`;
}

const upperFirst = (text: string) => text[0]!.toUpperCase() + text.slice(1);

/** One ayah of the surah: what it is, how it stands, and one button to practise it. */
export function AyahSheet({
  info,
  surahs,
  audio,
  onPractise,
  onOpenMushaf,
  onClose,
}: {
  info: AyahInfo | null;
  surahs: SurahMeta[];
  audio: AudioSettings;
  onPractise: (range: AyahRange) => void;
  onOpenMushaf: (ayah: AyahRef, page: number) => void;
  onClose: () => void;
}) {
  const [words, setWords] = useState<WordUnit[] | null>(null);
  const player = usePlayer(OWNER);
  const surah = info?.ayah.surah;
  const ayah = info?.ayah.ayah;

  useEffect(() => {
    if (!surah || !ayah) return;
    let active = true;
    setWords(null);
    getAyah({ surah, ayah })
      .then((w) => active && setWords(w))
      .catch(() => {});
    return () => {
      active = false;
      stop(OWNER);
    };
  }, [surah, ayah]);

  if (!info) return null;
  const now = Date.now();
  const back = comesBack(info, now);
  const short = words && words.length > LONGEST ? words.slice(0, BEGINNING) : words;
  const action =
    info.state === 'new' ? 'Learn' : info.state === 'started' ? (info.toWrite || info.written > 0 ? 'Write it' : 'Learn') : 'Practise';
  const range = { surah: info.ayah.surah, from: info.ayah.ayah, to: info.ayah.ayah };

  return (
    <BottomSheet open title={portionName(surahs, range)} onClose={onClose} testId="ayah-sheet">
      <div className="ayah-sheet-text">
        <p dir="rtl" lang="ar" className="ayah-sheet-words" data-testid="ayah-sheet-words">
          {words && short === words ? (
            <AyahEndText ayah={info.ayah.ayah} words={words.map(wordText)} />
          ) : (
            short && `${short.map(wordText).join(' ')} …`
          )}
        </p>
        {words && short !== words && (
          <p className="ayah-sheet-part tabular">
            The first {BEGINNING} of {words.length} words
          </p>
        )}
      </div>

      <dl className="ayah-sheet-facts tabular">
        <div>
          <dt>Now</dt>
          <dd className="ayah-sheet-stage" data-testid="ayah-sheet-state">
            <span>{stateText(info)}</span>
            {isLearnedState(info.state) && (
              <span
                className="stage-steps"
                role="img"
                aria-label={`${STAGE_LABEL[info.state]}, step ${STAGE_RANK[info.state]} of 4`}
                data-testid="ayah-sheet-steps"
                data-step={STAGE_RANK[info.state]}
              >
                {[1, 2, 3, 4].map((step) => (
                  <span
                    key={step}
                    className={`stage-step ${step <= STAGE_RANK[info.state as keyof typeof STAGE_RANK] ? 'is-filled' : ''}`}
                    aria-hidden="true"
                  />
                ))}
              </span>
            )}
          </dd>
        </div>
        {(info.written > 0 || info.state === 'new' || info.state === 'started') && (
          <div>
            <dt>Written</dt>
            <dd data-testid="ayah-sheet-written">{info.written > 0 ? countOf(info.written, 'time') : 'Not yet'}</dd>
          </div>
        )}
        {back && (
          <div>
            <dt>Comes back</dt>
            <dd data-testid="ayah-sheet-due">{upperFirst(back)}</dd>
          </div>
        )}
      </dl>

      <div className="stack-sm">
        <button type="button" className="btn btn-primary sheet-primary-btn" onClick={() => onPractise(range)} data-testid="ayah-sheet-go">
          <span>{action}</span>
          <ArrowRight size={16} strokeWidth={1.6} aria-hidden="true" />
        </button>
        <div className="ayah-sheet-extras">
          <PlayButton
            state={player}
            className="btn btn-quiet"
            onPlay={() =>
              play({
                owner: OWNER,
                ayahs: [info.ayah],
                reciter: audio.reciter,
                speed: audio.audioSpeed,
                repeat: 1,
                titleOf: (a) => ayahTitle(surahs, a),
              })
            }
          />
          <button
            type="button"
            className="btn btn-quiet"
            onClick={() => void pageOf(info.ayah).then((page) => onOpenMushaf(info.ayah, page)).catch(() => {})}
            data-testid="ayah-sheet-mushaf"
          >
            <BookOpen size={16} strokeWidth={1.6} aria-hidden="true" />
            <span>Open in mushaf</span>
          </button>
        </div>
        <PlayerMessage state={player} />
      </div>
    </BottomSheet>
  );
}
