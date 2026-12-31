import { useSyncExternalStore } from 'react';
import type { AyahRef } from '../types';
import { ayahAudioUrl, getReciter, type ReciterId } from './reciters';
import { getRecitation, OfflineError } from './store';

export type PlayerStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'offline' | 'error';
/** How often one ayah plays. 0 means until stopped. */
export type RepeatCount = 1 | 3 | 5 | 0;
export type PlaySpeed = 0.75 | 1;

export interface PlayerState {
  /** The part of the screen that started the sound. Only one can play at a time. */
  owner: string | null;
  status: PlayerStatus;
  ayah: AyahRef | null;
  /** Which time this ayah is playing, starting at 1. */
  turn: number;
}

export interface PlayOptions {
  owner: string;
  /** Played one after another. */
  ayahs: AyahRef[];
  reciter: ReciterId;
  speed: PlaySpeed;
  repeat: RepeatCount;
  /** For the lock screen. */
  titleOf: (ayah: AyahRef) => string;
}

const IDLE: PlayerState = { owner: null, status: 'idle', ayah: null, turn: 1 };
/** Loaded ahead while an ayah plays, so the next one follows without a gap. */
const LOAD_AHEAD = 2;

let state = IDLE;
let options: PlayOptions | null = null;
let index = 0;
let audio: HTMLAudioElement | null = null;
let blobUrl: string | null = null;
/** Goes up with every new start or stop, so a late download never begins to sound. */
let ticket = 0;
const listeners = new Set<() => void>();

function set(patch: Partial<PlayerState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
  if ('mediaSession' in navigator) {
    navigator.mediaSession.playbackState =
      state.status === 'playing' ? 'playing' : state.status === 'paused' ? 'paused' : 'none';
  }
}

/** A moment of silence. Playing it inside the tap lets iPhones play the recording once it has loaded. */
function silence(): string {
  const bytes = new Uint8Array(44 + 80);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + 80, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 8000, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, 'data');
  view.setUint32(40, 80, true);
  bytes.fill(128, 44);
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
}

function getAudio(): HTMLAudioElement {
  if (audio) return audio;
  const el = new Audio();
  audio = el;
  el.addEventListener('ended', () => {
    if (state.status === 'playing') onEnded();
  });
  // The system may pause the sound itself: a phone call, or headphones pulled out.
  el.addEventListener('pause', () => {
    if (state.status === 'playing' && !el.ended) set({ status: 'paused' });
  });
  el.addEventListener('error', () => {
    if (state.status === 'playing') set({ status: 'error' });
  });
  el.src = silence();
  void el.play().catch(() => {});
  return el;
}

function setSource(url: string | null): void {
  const el = getAudio();
  if (blobUrl) URL.revokeObjectURL(blobUrl);
  blobUrl = url;
  if (url) el.src = url;
  else el.removeAttribute('src');
}

function describe(ayah: AyahRef): void {
  if (!('mediaSession' in navigator) || !options || typeof MediaMetadata === 'undefined') return;
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"][type="image/png"]');
  navigator.mediaSession.metadata = new MediaMetadata({
    title: options.titleOf(ayah),
    artist: getReciter(options.reciter).name,
    album: 'Quran Scribe',
    ...(icon ? { artwork: [{ src: icon.href, sizes: '192x192', type: 'image/png' }] } : {}),
  });
  const several = options.ayahs.length > 1;
  const actions: Array<[MediaSessionAction, (() => void) | null]> = [
    ['play', resume],
    ['pause', pause],
    ['stop', () => stop()],
    ['nexttrack', several ? () => step(1) : null],
    ['previoustrack', several ? () => step(-1) : null],
  ];
  for (const [action, handler] of actions) {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch {
      // Not every browser knows every action.
    }
  }
}

function step(by: number, following = false): void {
  if (!options || !options.ayahs[index + by]) return;
  index += by;
  void start(1, following);
}

function onEnded(): void {
  if (!options) return;
  if (options.repeat === 0 || state.turn < options.repeat) {
    set({ turn: state.turn + 1 });
    const el = getAudio();
    el.currentTime = 0;
    void el.play().catch(() => set({ status: 'paused' }));
  } else if (options.ayahs[index + 1]) {
    step(1, true);
  } else {
    stop();
  }
}

/** `following` is a move to the next ayah in a list: no "Loading" unless there really is a wait. */
async function start(turn: number, following = false): Promise<void> {
  if (!options) return;
  const mine = ++ticket;
  const { ayahs, reciter } = options;
  const ayah = ayahs[index]!;
  const el = getAudio();
  let sounding = false;
  set({ owner: options.owner, status: following ? 'playing' : 'loading', ayah, turn });
  if (following) {
    window.setTimeout(() => {
      if (mine === ticket && !sounding && state.status === 'playing') set({ status: 'loading' });
    }, 250);
  } else if (blobUrl) {
    el.pause();
  }
  try {
    const blob = await getRecitation(ayahAudioUrl(reciter, ayah.surah, ayah.ayah));
    if (mine !== ticket || !options) return;
    setSource(URL.createObjectURL(blob));
    el.defaultPlaybackRate = options.speed;
    el.playbackRate = options.speed;
    describe(ayah);
    if (state.status === 'paused') return; // paused in the short gap between two ayahs
    await el.play();
    if (mine !== ticket) return;
    sounding = true;
    set({ status: 'playing' });
    for (const next of ayahs.slice(index + 1, index + 1 + LOAD_AHEAD)) {
      await getRecitation(ayahAudioUrl(reciter, next.surah, next.ayah));
      if (mine !== ticket) return;
    }
  } catch (err) {
    if (mine !== ticket || sounding) return;
    if (err instanceof DOMException && err.name === 'NotAllowedError') set({ status: 'paused' });
    else set({ status: err instanceof OfflineError || navigator.onLine === false ? 'offline' : 'error' });
  }
}

export function play(next: PlayOptions): void {
  if (next.ayahs.length === 0) return;
  options = next;
  index = 0;
  void start(1);
}

export function pause(): void {
  if (state.status !== 'playing') return;
  set({ status: 'paused' });
  getAudio().pause();
}

export function resume(): void {
  if (state.status !== 'paused') return;
  const mine = ticket;
  getAudio()
    .play()
    .then(() => {
      if (mine === ticket) set({ status: 'playing' });
    })
    .catch(() => {
      if (mine === ticket) set({ status: 'error' });
    });
}

export function retry(): void {
  if (state.status === 'offline' || state.status === 'error') void start(state.turn);
}

/** Stop the sound. With an owner, only when that owner is the one playing. */
export function stop(owner?: string): void {
  if (state.status === 'idle' || (owner !== undefined && state.owner !== owner)) return;
  ticket += 1;
  options = null;
  audio?.pause();
  if (audio) setSource(null);
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
  state = IDLE;
  set({});
}

/** Change the reciter, speed or repeat of what is playing now. */
export function adjust(patch: Partial<Pick<PlayOptions, 'reciter' | 'speed' | 'repeat'>>): void {
  if (!options) return;
  const newVoice = patch.reciter !== undefined && patch.reciter !== options.reciter;
  options = { ...options, ...patch };
  if (audio) {
    audio.defaultPlaybackRate = options.speed;
    audio.playbackRate = options.speed;
  }
  if (!newVoice) return;
  if (state.status === 'paused') stop();
  else void start(state.turn);
}

/** Tell when a recitation begins and stops to sound, whoever started it. Returns how to stop asking. */
export function onSound(tell: (on: boolean) => void): () => void {
  const listener = () => tell(state.status === 'playing');
  listener();
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function usePlayer(owner: string): PlayerState {
  const current = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state
  );
  return current.owner === owner ? current : IDLE;
}
