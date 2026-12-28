export type ReciterId = 'husary' | 'husary-muallim' | 'afasy' | 'minshawi';

export interface Reciter {
  id: ReciterId;
  name: string;
  /** For the small button beside the player. */
  short: string;
  /** Told apart from the same reciter's other recording. */
  note?: string;
  base: string;
}

/**
 * Recordings are streamed from Quran Foundation's audio servers when the user presses Play.
 * They are never part of the app. See docs/SOURCES.md for the terms.
 */
export const RECITERS: readonly Reciter[] = [
  {
    id: 'husary',
    name: 'Mahmoud Khalil Al-Husary',
    short: 'Al-Husary',
    base: 'https://mirrors.quranicaudio.com/everyayah/Husary_64kbps/',
  },
  {
    id: 'husary-muallim',
    name: 'Al-Husary Muallim',
    short: 'Muallim',
    note: 'Slow, for learning',
    base: 'https://mirrors.quranicaudio.com/everyayah/Husary_Muallim_128kbps/',
  },
  {
    id: 'afasy',
    name: 'Mishari Rashid Al-Afasy',
    short: 'Al-Afasy',
    base: 'https://verses.quran.com/Alafasy/mp3/',
  },
  {
    id: 'minshawi',
    name: 'Mohamed Siddiq Al-Minshawi',
    short: 'Al-Minshawi',
    note: 'Murattal',
    base: 'https://verses.quran.com/Minshawi/Murattal/mp3/',
  },
];

export const DEFAULT_RECITER: ReciterId = 'husary';

export function normalizeReciter(value: unknown): ReciterId {
  return RECITERS.some((r) => r.id === value) ? (value as ReciterId) : DEFAULT_RECITER;
}

export function getReciter(id: ReciterId): Reciter {
  return RECITERS.find((r) => r.id === id) ?? RECITERS[0]!;
}

const pad3 = (n: number) => String(n).padStart(3, '0');

export function ayahAudioUrl(reciter: ReciterId, surah: number, ayah: number): string {
  return `${getReciter(reciter).base}${pad3(surah)}${pad3(ayah)}.mp3`;
}
