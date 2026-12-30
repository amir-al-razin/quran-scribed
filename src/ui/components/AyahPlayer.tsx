import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, LoaderCircle, Mic, Pause, Play, Repeat } from 'lucide-react';
import type { AyahRef, SurahMeta } from '../../types';
import type { AppSettings } from '../../db';
import {
  adjust,
  pause,
  play,
  resume,
  retry,
  stop,
  usePlayer,
  type PlayerState,
  type PlaySpeed,
  type RepeatCount,
} from '../../audio/player';
import { getReciter, RECITERS } from '../../audio/reciters';
import { portionName } from '../utils/planText';
import { BottomSheet } from './BottomSheet';

export type AudioSettings = Pick<AppSettings, 'reciter' | 'audioRepeat' | 'audioSpeed'>;

const REPEATS: RepeatCount[] = [1, 3, 5, 0];
const SPEEDS: PlaySpeed[] = [0.75, 1];

export function repeatLabel(count: RepeatCount): string {
  return count === 0 ? 'Until stopped' : count === 1 ? 'Once' : `${count} times`;
}

export function ayahTitle(surahs: SurahMeta[], ayah: AyahRef): string {
  return portionName(surahs, { surah: ayah.surah, from: ayah.ayah, to: ayah.ayah });
}

/** Play, Pause, or say that it is loading. Pressing it while loading cancels. */
export function PlayButton({
  state,
  onPlay,
  idleLabel = 'Listen',
  className = 'btn',
}: {
  state: PlayerState;
  onPlay: () => void;
  idleLabel?: string;
  className?: string;
}) {
  const { status } = state;
  const label = { idle: idleLabel, loading: 'Loading', playing: 'Pause', paused: 'Play', offline: idleLabel, error: idleLabel }[status];
  const onClick = () => {
    if (status === 'playing') pause();
    else if (status === 'paused') resume();
    else if (status === 'loading') stop();
    else if (status === 'idle') onPlay();
    else retry();
  };
  const Icon = status === 'loading' ? LoaderCircle : status === 'playing' ? Pause : Play;
  return (
    <button
      type="button"
      className={`${className} listen-btn ${status === 'loading' ? 'is-loading' : ''}`}
      onClick={onClick}
      aria-label={status === 'loading' ? 'Loading, press to cancel' : undefined}
      data-testid="listen-btn"
      data-status={status}
    >
      <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

/** Why there is no sound, with a way to try again. */
export function PlayerMessage({ state }: { state: PlayerState }) {
  if (state.status !== 'offline' && state.status !== 'error') return null;
  return (
    <p className="player-message" role="status" data-testid="player-message">
      <span>
        {state.status === 'offline' ? 'You need internet to listen.' : 'It could not be loaded. Check your internet.'}
      </span>
      <button type="button" className="btn btn-quiet btn-sm" onClick={retry} data-testid="player-retry">
        Retry
      </button>
    </p>
  );
}

export function ReciterSheet({
  open,
  settings,
  showRepeat = true,
  onChange,
  onClose,
}: {
  open: boolean;
  settings: AudioSettings;
  showRepeat?: boolean;
  onChange: (patch: Partial<AudioSettings>) => void;
  onClose: () => void;
}) {
  // Outside the pinned bars, which would otherwise draw over the sheet.
  return createPortal(
    <BottomSheet open={open} title="Listening" onClose={onClose} testId="reciter-sheet">
      <div className="sheet-option-group">
        <span className="settings-group-title">Reciter</span>
        <div className="sheet-option-list" role="radiogroup" aria-label="Reciter">
          {RECITERS.map((r) => (
            <button
              key={r.id}
              type="button"
              className={`sheet-option-btn ${settings.reciter === r.id ? 'is-active' : ''}`}
              aria-pressed={settings.reciter === r.id}
              data-testid={`reciter-${r.id}`}
              onClick={() => onChange({ reciter: r.id })}
            >
              <span className="stack-xs">
                <span className="sheet-option-title">{r.name}</span>
                {r.note && <span className="sheet-option-desc">{r.note}</span>}
              </span>
              {settings.reciter === r.id && <Check size={16} strokeWidth={2} color="var(--accent-deep)" />}
            </button>
          ))}
        </div>
      </div>

      {showRepeat && (
        <div className="sheet-option-group">
          <span className="settings-group-title">Repeat each ayah</span>
          <div className="method-switch is-four" role="radiogroup" aria-label="Repeat each ayah">
            {REPEATS.map((n) => (
              <button
                key={n}
                type="button"
                className={`method-switch-btn ${settings.audioRepeat === n ? 'is-active' : ''}`}
                aria-pressed={settings.audioRepeat === n}
                onClick={() => onChange({ audioRepeat: n })}
              >
                {repeatLabel(n)}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="sheet-option-group">
        <span className="settings-group-title">Speed</span>
        <div className="method-switch is-pair" role="radiogroup" aria-label="Speed">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              className={`method-switch-btn ${settings.audioSpeed === s ? 'is-active' : ''}`}
              aria-pressed={settings.audioSpeed === s}
              onClick={() => onChange({ audioSpeed: s })}
            >
              {s === 1 ? 'Normal' : 'Slower (0.75)'}
            </button>
          ))}
        </div>
      </div>

      <p className="sheet-option-desc" style={{ margin: 0, lineHeight: 1.5 }}>
        Recordings by {getReciter(settings.reciter).name}, from Quran Foundation (Quran.com). They are fetched from
        its audio servers when you press Play, and need internet.
      </p>
    </BottomSheet>,
    document.body
  );
}

/** Listen to one ayah, or to all that were written together: one plain button, with repeat, speed and reciter kept small beside it. */
export function AyahPlayer({
  owner,
  ayah,
  to = ayah.ayah,
  surahs,
  settings,
  onChange,
}: {
  owner: string;
  ayah: AyahRef;
  /** The last ayah to play. */
  to?: number;
  surahs: SurahMeta[];
  settings: AudioSettings;
  onChange: (patch: Partial<AudioSettings>) => void;
}) {
  const state = usePlayer(owner);
  const [sheetOpen, setSheetOpen] = useState(false);
  const surahsRef = useRef(surahs);
  surahsRef.current = surahs;

  // Hiding the ayah, moving to another one or leaving the screen ends the sound.
  useEffect(() => () => stop(owner), [owner, ayah.surah, ayah.ayah, to]);

  const change = (patch: Partial<AudioSettings>) => {
    adjust({
      ...(patch.reciter ? { reciter: patch.reciter } : {}),
      ...(patch.audioSpeed ? { speed: patch.audioSpeed } : {}),
      ...(patch.audioRepeat !== undefined ? { repeat: patch.audioRepeat } : {}),
    });
    onChange(patch);
  };
  const nextRepeat = REPEATS[(REPEATS.indexOf(settings.audioRepeat) + 1) % REPEATS.length]!;
  const nextSpeed = settings.audioSpeed === 1 ? 0.75 : 1;
  const active = state.status === 'playing' || state.status === 'paused';

  return (
    <div className="ayah-player" role="group" aria-label="Listen to the ayah" data-testid="ayah-player">
      <div className="ayah-player-row">
        <PlayButton
          state={state}
          onPlay={() =>
            play({
              owner,
              ayahs: Array.from({ length: to - ayah.ayah + 1 }, (_, i) => ({ surah: ayah.surah, ayah: ayah.ayah + i })),
              reciter: settings.reciter,
              speed: settings.audioSpeed,
              repeat: settings.audioRepeat,
              titleOf: (a) => ayahTitle(surahsRef.current, a),
            })
          }
        />
        <span className="ayah-player-options">
          <button
            type="button"
            className="player-option tabular"
            onClick={() => change({ audioRepeat: nextRepeat })}
            aria-label={`Repeat: ${repeatLabel(settings.audioRepeat)}. Press to change.`}
            data-testid="player-repeat"
          >
            <Repeat size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>
              {active && settings.audioRepeat > 1
                ? `${Math.min(state.turn, settings.audioRepeat)} of ${settings.audioRepeat}`
                : settings.audioRepeat === 0
                  ? '∞'
                  : settings.audioRepeat}
            </span>
          </button>
          <button
            type="button"
            className="player-option tabular"
            onClick={() => change({ audioSpeed: nextSpeed })}
            aria-label={`Speed: ${settings.audioSpeed}. Press to change.`}
            data-testid="player-speed"
          >
            {settings.audioSpeed}×
          </button>
          <button
            type="button"
            className="player-option"
            onClick={() => setSheetOpen(true)}
            aria-label={`Reciter: ${getReciter(settings.reciter).name}. Press to change.`}
            data-testid="player-reciter"
          >
            <Mic size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>{getReciter(settings.reciter).short}</span>
          </button>
        </span>
      </div>
      <PlayerMessage state={state} />
      <ReciterSheet open={sheetOpen} settings={settings} onChange={change} onClose={() => setSheetOpen(false)} />
    </div>
  );
}
