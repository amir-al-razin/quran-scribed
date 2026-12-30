import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Request } from '@playwright/test';
import { partsFor, solution } from '../src/compose/index';
import type { ComposeLevel, WordUnit } from '../src/types';

export interface FakeMeanings {
  /** Requests as "language surah page", such as "en 112 1". */
  asked: string[];
  /** Invented meanings, by "surah:ayah:word" with the word counted from 1. The rest are "meaning 1" and so on. */
  texts: Record<string, string>;
  /** Ayahs, such as "112:1", that come back with a word missing. */
  broken: string[];
  fail: boolean;
}

const answered = new WeakSet<object>();
/** One word of the source covers two of the app's words here (manifest.json, wordUnitSplits). */
const JOINED: Record<string, number> = { '2:181': 2, '8:6': 3, '13:37': 7, '37:130': 2 };

/** Answer the server of the word meanings inside the test, in its own form and with invented meanings. */
export async function fakeMeanings(page: Page, start: Partial<FakeMeanings> = {}): Promise<FakeMeanings> {
  const state: FakeMeanings = { asked: [], texts: {}, broken: [], fail: false, ...start };
  answered.add(page.context());
  await page.context().route(/api\.quran\.com/, async (route) => {
    const url = new URL(route.request().url());
    const surah = Number(url.pathname.split('/').pop());
    const size = Number(url.searchParams.get('per_page'));
    const at = Number(url.searchParams.get('page'));
    const lang = url.searchParams.get('language')!;
    state.asked.push(`${lang} ${surah} ${at}`);
    const file = resolve(process.cwd(), `public/data/ayahs/${String(surah).padStart(3, '0')}.json`);
    const ayahs = state.fail ? [] : (JSON.parse(readFileSync(file, 'utf8')) as WordUnit[][]);
    const verses = ayahs.slice((at - 1) * size, at * size).map((units, i) => {
      const key = `${surah}:${(at - 1) * size + i + 1}`;
      const texts = units.map((u) => u.h ?? u.u);
      if (key in JOINED) texts.splice(JOINED[key]!, 2, texts.slice(JOINED[key]!, JOINED[key]! + 2).join(' '));
      if (state.broken.includes(key)) texts.pop();
      const words = texts.map((text, w) => ({
        position: w + 1,
        char_type_name: 'word',
        text_qpc_hafs: text,
        translation: {
          text: state.texts[`${key}:${w + 1}`] ?? `${lang === 'bn' ? 'অর্থ' : 'meaning'} ${w + 1}`,
          language_name: lang === 'bn' ? 'bengali' : 'english',
        },
      }));
      const end = { position: texts.length + 1, char_type_name: 'end', text_qpc_hafs: '1', translation: { text: '(1)', language_name: 'english' } };
      return { verse_key: key, words: [...words, end] };
    });
    await route
      .fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ verses }) })
      .catch(() => {});
  });
  return state;
}

/** Word meanings that cannot be loaded, as for most tests. Everything must work without them. */
export async function noMeanings(page: Page): Promise<void> {
  if (!answered.has(page.context())) await fakeMeanings(page, { fail: true });
}

export async function openHome(page: Page): Promise<void> {
  await noMeanings(page);
  const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await page.goto(`/?e2e=${nonce}#skip-onboarding`);
  await expect(page.getByTestId('choose-surah')).toBeVisible();
}

/** The list of all surahs has its own screen, opened from Home. */
export async function openSurahList(page: Page): Promise<void> {
  const search = page.getByTestId('surah-search-input');
  const choose = page.getByTestId('choose-surah');
  await expect(search.or(choose)).toBeVisible();
  if (await choose.isVisible()) await choose.click();
  await expect(search).toBeVisible();
}

/** Settings that are not needed every day. */
export async function openMore(page: Page): Promise<void> {
  const more = page.getByTestId('settings-more');
  await expect(more.or(page.getByRole('heading', { name: 'More', exact: true }))).toBeVisible();
  if (await more.isVisible()) await more.click();
  await expect(page.getByRole('heading', { name: 'More', exact: true })).toBeVisible();
}

export async function openSurahSheet(page: Page, surah: number): Promise<void> {
  await openSurahList(page);
  await page.getByTestId('surah-search-input').fill(String(surah));
  await page.getByTestId(`surah-row-${surah}`).click();
  await expect(page.getByTestId('surah-range-sheet')).toBeVisible();
}

/** Open a mushaf page by its number and wait until its own writing is there. */
export async function openMushafPage(page: Page, n: number): Promise<void> {
  await page.getByTestId('mushaf-goto-btn').click();
  await page.getByTestId('mushaf-surah-search').fill(String(n));
  await page.getByTestId(`goto-page-${n}`).click();
  await expect(page.getByTestId('mushaf-sheet')).toHaveAttribute('aria-label', `Mushaf page ${n}`);
  await expect(page.getByTestId('mushaf-sheet')).toHaveAttribute('data-font-ready', 'true');
}

export async function setAnswerMethod(page: Page, method: 'letters' | 'canvas' | 'paper'): Promise<void> {
  await page.getByTestId(`switch-mode-${method}`).click();
  await expect(page.getByTestId(`switch-mode-${method}`)).toHaveAttribute('aria-pressed', 'true');
}

export async function startPractice(
  page: Page,
  opts: {
    surah: number;
    from: number;
    to: number;
    mode?: 'practice' | 'joining';
    method?: 'letters' | 'canvas' | 'paper';
    autoCheck?: 'decline' | 'accept' | 'leave-open';
    readFirst?: boolean;
  }
): Promise<void> {
  if (!(await page.locator('[data-testid=choose-surah], [data-testid=surah-search-input]').first().isVisible())) {
    await openHome(page);
  }
  await openSurahSheet(page, opts.surah);
  await page.getByLabel('From ayah').fill(String(opts.from));
  await page.getByLabel('To ayah').fill(String(opts.to));
  // Most tests write straight away; opts.readFirst keeps the default step that shows a new ayah first.
  if (!opts.readFirst && (await page.getByTestId('sheet-from-memory').isVisible())) {
    await page.getByTestId('sheet-from-memory').click();
    await expect(page.getByTestId('sheet-from-memory')).toHaveAttribute('aria-pressed', 'true');
  }
  if (opts.mode === 'joining') {
    await page.getByTestId('start-joining-btn').click();
  } else {
    await page.getByTestId('start-practice-btn').click();
  }
  await expect(page.locator('.practice-topbar')).toBeVisible();
  if (opts.method && opts.method !== 'letters') {
    await setAnswerMethod(page, opts.method);
  }
  if (opts.method === 'canvas' && opts.autoCheck !== 'leave-open') {
    const autoSheet = page.getByTestId('handwriting-auto-sheet');
    if (await autoSheet.isVisible().catch(() => false)) {
      if (opts.autoCheck === 'accept') {
        await page.getByTestId('accept-auto-check').click();
        await expect(autoSheet).toBeHidden({ timeout: 60000 });
      } else {
        await page.getByTestId('decline-auto-check').click();
        await expect(autoSheet).toBeHidden();
      }
    }
  }
}

export async function drawStroke(
  page: Page,
  startXRatio = 0.78,
  startYRatio = 0.25,
  endXRatio = 0.42,
  endYRatio = 0.28
): Promise<void> {
  const canvas = page.getByTestId('lawh-write-canvas');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Canvas bounding box missing');
  const x0 = box.x + box.width * startXRatio;
  const y0 = box.y + box.height * startYRatio;
  const x1 = box.x + box.width * endXRatio;
  const y1 = box.y + box.height * endYRatio;

  await page.mouse.move(x0, y0);
  await page.mouse.down();
  for (let i = 1; i <= 8; i += 1) {
    const t = i / 8;
    await page.mouse.move(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * 6);
  }
  await page.mouse.up();
}

export async function typeWordKeys(page: Page, keyIds: string[]): Promise<void> {
  for (const id of keyIds) {
    await page.locator(`[data-key-id="${id}"]`).dispatchEvent('pointerdown');
  }
}

export async function completeLettersAyah(
  page: Page,
  words: WordUnit[],
  level: ComposeLevel = 'letters'
): Promise<void> {
  for (let i = 0; i < words.length; i += 1) {
    const keys = solution(words[i]!, level);
    await typeWordKeys(page, keys);
    if (i < words.length - 1) {
      await page.getByTestId('kb-space').dispatchEvent('pointerdown');
    }
  }
}

export async function typeFirstPartWords(page: Page, words: WordUnit[]): Promise<number> {
  const parts = partsFor(words, 'letters');
  const part = parts[0]!;
  for (let wi = part.fromWord; wi < part.toWord; wi += 1) {
    await typeWordKeys(page, solution(words[wi]!, 'letters'));
    await page.getByTestId('kb-space').dispatchEvent('pointerdown');
  }
  return parts.length;
}

export async function finishHandwritingAyahs(page: Page, ayahCount: number): Promise<void> {
  for (let i = 0; i < ayahCount; i += 1) {
    await drawStroke(page, 0.8, 0.25, 0.4, 0.28);
    await page.getByTestId('check-writing-btn').click();
    const decline = page.getByTestId('decline-auto-check');
    await decline.waitFor({ state: 'visible', timeout: 800 }).catch(() => {});
    if (await decline.isVisible().catch(() => false)) {
      await decline.click();
    }
    await expect(page.getByTestId('check-words-area')).toBeVisible();
    await page.getByRole('button', { name: 'Rest are correct' }).click();
    await page.getByTestId('check-next-btn').click();
  }
}

/** What the app chose for the finished practice, with the summary it is based on. */
export async function expectChoice(page: Page, rating: 'again' | 'hard' | 'good' | 'easy', summary: string): Promise<void> {
  await page.getByTestId('change-time-btn').click();
  await expect(page.getByTestId(`time-${rating}`)).toHaveAttribute('data-own', 'true');
  await expect(page.getByTestId('practice-summary')).toContainText(summary);
}

/** Leave the reading step of a new ayah. */
export async function hideAndWrite(page: Page): Promise<void> {
  await page.getByTestId('hide-and-write-btn').click();
  await expect(page.getByTestId('read-stage')).toBeHidden();
}

/** Check a letters answer that may be only partly written. */
export async function checkLetters(page: Page): Promise<void> {
  await page.getByTestId('kb-check').click();
  const results = page.getByTestId('letters-check-results');
  const early = page.getByTestId('early-check-sheet');
  await expect(results.or(early)).toBeVisible();
  if (await early.isVisible()) await page.getByTestId('confirm-yes').click();
  await expect(results).toBeVisible();
}

/** Get to writing, whether or not the ayah is shown to read first. */
export async function toWriting(page: Page): Promise<void> {
  const reading = page.getByTestId('read-stage');
  await expect(reading.or(page.getByTestId('method-switch')).or(page.getByTestId('together-head'))).toBeVisible();
  if (await reading.isVisible()) await hideAndWrite(page);
}

export function ayahWords(surah: number, ayah: number): WordUnit[] {
  const file = resolve(process.cwd(), `public/data/ayahs/${String(surah).padStart(3, '0')}.json`);
  return (JSON.parse(readFileSync(file, 'utf8')) as WordUnit[][])[ayah - 1]!;
}

/** Write one ayah right and go on from its results. */
export async function answerAyah(page: Page, surah: number, ayah: number): Promise<void> {
  await toWriting(page);
  await completeLettersAyah(page, ayahWords(surah, ayah));
  await checkLetters(page);
  await page.getByTestId('check-next-btn').click();
}

/** A quiet tone as a WAV file, so no test needs the internet. */
export function tone(seconds: number): Buffer {
  const rate = 8000;
  const n = Math.round(rate * seconds);
  const b = Buffer.alloc(44 + n);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write('data', 36);
  b.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i += 1) b[44 + i] = 128 + Math.round(20 * Math.sin((i / rate) * 440 * 2 * Math.PI));
  return b;
}

export interface FakeAudio {
  /** File names asked for, such as "114001". */
  asked: string[];
  requests: Request[];
  seconds: number;
  fail: boolean;
  delayMs: number;
}

/** Answer the audio servers inside the test. */
export async function fakeAudio(page: Page, seconds = 30): Promise<FakeAudio> {
  const state: FakeAudio = { asked: [], requests: [], seconds, fail: false, delayMs: 0 };
  await page.context().route(/quranicaudio\.com|verses\.quran\.com/, async (route) => {
    const request = route.request();
    state.requests.push(request);
    state.asked.push(request.url().match(/(\d{6})\.mp3$/)?.[1] ?? request.url());
    if (state.delayMs) await new Promise((r) => setTimeout(r, state.delayMs));
    await route
      .fulfill(
        state.fail
          ? { status: 500, headers: { 'access-control-allow-origin': '*' }, body: '' }
          : {
              status: 200,
              headers: { 'access-control-allow-origin': '*', 'content-type': 'audio/wav' },
              body: tone(state.seconds),
            }
      )
      .catch(() => {});
  });
  // The sound element is not part of the page, so remember it when it starts.
  await page.addInitScript(() => {
    const w = window as unknown as { __sound?: HTMLMediaElement; __sounds: Set<HTMLMediaElement> };
    w.__sounds = new Set();
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      w.__sound = this;
      w.__sounds.add(this);
      return play.call(this);
    };
  });
  return state;
}

export async function sound(page: Page): Promise<{ playing: boolean; rate: number; elements: number }> {
  return page.evaluate(() => {
    const w = window as unknown as { __sound?: HTMLMediaElement; __sounds: Set<HTMLMediaElement> };
    const el = w.__sound;
    return { playing: !!el && !el.paused && !!el.src, rate: el?.playbackRate ?? 0, elements: w.__sounds.size };
  });
}

/** Put finished practice straight into the saved data, as the app stores it. */
export async function seed(page: Page, ranges: Array<{ surah: number; from: number; to: number }>, at: number): Promise<void> {
  await page.evaluate(
    ({ ranges, at }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('quran-scribed');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction(['cards', 'attempts'], 'readwrite');
          for (const range of ranges) {
            const id = `${range.surah}:${range.from}-${range.to}`;
            tx.objectStore('attempts').put({ id, at, range, input: 'letters', marks: ['correct'], hintsUsed: 0, rating: 'good' });
            tx.objectStore('cards').put({
              id, range, createdAt: at, due: at + 86_400_000, state: 2, stability: 1, stabilityFast: 1, difficulty: 5,
              reps: 1, lapses: 0, scheduledDays: 1, learningStep: 0, lastReviewAt: at, scheduleStatus: 'review',
            });
          }
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { ranges, at }
  );
}
