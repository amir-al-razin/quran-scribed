import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { answerAyah, ayahWords, checkLetters, completeLettersAyah, drawStroke, expectChoice, fakeAudio, hideAndWrite, openHome, sound, startPractice, openMore } from './helpers';
import { hideParts, tileGroups } from '../src/compose/index';
import type { Attempt } from '../src/types';
import type { LearningCard } from '../src/learning/types';

test.use({ viewport: { width: 360, height: 740 } });

const DAY = 86_400_000;
const MORNING = new Date(2027, 2, 9, 9, 0).getTime();
const by = (page: Page, id: string) => page.getByTestId(id);
const hideMore = (page: Page) => by(page, 'hide-more-btn').click();
const blanks = (page: Page) =>
  page.locator('[data-testid^="blank-"]').evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-testid')!.slice(6))));
const resume = (page: Page) =>
  page.getByRole('region', { name: 'Unfinished draft' }).getByRole('button', { name: 'Resume' }).click();

/** The words by their place, always taking the tile of that very word. */
async function putInOrder(page: Page, from: number, to: number): Promise<void> {
  for (let i = from; i < to; i += 1) await by(page, `tile-${i}`).click();
}

async function rows<T>(page: Page, store: string): Promise<T[]> {
  return page.evaluate(
    (store) =>
      new Promise<unknown[]>((resolve, reject) => {
        const open = indexedDB.open('quran-scribed');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const req = open.result.transaction(store).objectStore(store).getAll();
          req.onsuccess = () => {
            open.result.close();
            resolve(req.result);
          };
        };
      }),
    store
  ) as Promise<T[]>;
}
const attempts = (page: Page) => rows<Attempt>(page, 'attempts');
const cards = (page: Page) => rows<LearningCard>(page, 'cards');

/** A saved practice of one ayah, as the app stores it. */
async function seedKnown(page: Page, surah: number, ayah: number, at: number): Promise<void> {
  await page.evaluate(
    ({ surah, ayah, at }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('quran-scribed');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const range = { surah, from: ayah, to: ayah };
          const tx = open.result.transaction(['cards', 'attempts'], 'readwrite');
          tx.objectStore('attempts').put({ id: 'old', at, range, input: 'letters', marks: ['correct'], hintsUsed: 0, rating: 'good' });
          tx.objectStore('cards').put({
            id: 'old', range, createdAt: at, due: at + 10 * 86_400_000, state: 2, stability: 30, stabilityFast: 30, difficulty: 5,
            reps: 3, lapses: 0, scheduledDays: 10, learningStep: 0, lastReviewAt: at, scheduleStatus: 'review',
          });
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
    { surah, ayah, at }
  );
}

test.describe('hiding little by little', () => {
  test('some words, then all; no line moves, a tap shows one word for a moment', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1, readFirst: true });
    const places = () =>
      page.locator('.read-word').evaluateAll((els) => els.map((e) => [e.getBoundingClientRect().x, e.getBoundingClientRect().width].map(Math.round)));
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const before = await places();
    expect(await blanks(page)).toEqual([]);

    await hideMore(page);
    const first = await blanks(page);
    expect(first).toHaveLength(2);
    expect(await places()).toEqual(before);

    const blank = by(page, `blank-${first[0]}`);
    await expect(blank).toHaveAccessibleName(/Hidden word/);
    await blank.click();
    await expect(blank).toHaveClass(/is-shown/);
    await expect(blank).not.toHaveClass(/is-shown/);

    await hideMore(page);
    expect(await blanks(page)).toHaveLength(4);
    expect(await places()).toEqual(before);
    await by(page, 'show-all-btn').click();
    expect(await blanks(page)).toEqual([]);
    await hideMore(page);
    expect(await blanks(page)).toEqual(first); // the same words each time

    // Practice, not a test: nothing of it is held against the user.
    await hideAndWrite(page);
    await completeLettersAyah(page, ayahWords(112, 1));
    await checkLetters(page);
    await expectChoice(page, 'good', '4 of 4 words right on the first try');
    await expect(by(page, 'practice-summary')).not.toContainText('hint');
  });

  test('a very short ayah has no such step, and writing is always one tap away', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 112, from: 2, to: 3, readFirst: true });
    await expect(by(page, 'hide-more-btn')).toHaveCount(0);
    await answerAyah(page, 112, 2);
    await expect(by(page, 'hide-more-btn')).toBeVisible();
    await hideAndWrite(page);
    await expect(by(page, 'letters-stage')).toBeVisible();
  });

  test('a very long ayah is hidden part by part, each on one screen', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 2, from: 282, to: 282, readFirst: true });
    const parts = hideParts(ayahWords(2, 282));
    await expect(page.locator('.read-word')).toHaveCount(128);
    for (let i = 0; i < parts.length; i += 1) {
      if (i) await hideMore(page); // to the next part
      await hideMore(page);
      await hideMore(page);
      await expect(by(page, 'read-part')).toHaveText(`${i + 1} / ${parts.length}`);
      expect(await blanks(page)).toHaveLength(parts[i]!.to - parts[i]!.from);
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(740);
    }
    await expect(by(page, 'hide-more-btn')).toHaveText('Put in order');
    await by(page, 'show-all-btn').click();
    await expect(page.locator('.read-word')).toHaveCount(128);
  });

  test('leaving and closing the app keep the hidden words', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 2, from: 255, to: 255, readFirst: true });
    for (let i = 0; i < 4; i += 1) await hideMore(page); // part 2, some words hidden
    await expect(by(page, 'read-part')).toHaveText('2 / 3');
    const hidden = await blanks(page);
    expect(hidden.length).toBeGreaterThan(0);
    await page.goBack();
    await resume(page);
    await expect.poll(() => blanks(page)).toEqual(hidden); // the ayah may still be loading
    await page.waitForTimeout(300); // the draft is saved a moment after a change
    await openHome(page);
    await resume(page);
    await expect(by(page, 'read-part')).toHaveText('2 / 3');
    await expect.poll(() => blanks(page)).toEqual(hidden); // the ayah may still be loading
  });

  test('listening goes on while words are hidden and stops when writing starts', async ({ page }) => {
    await fakeAudio(page);
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1, readFirst: true });
    await by(page, 'listen-btn').click();
    await expect(by(page, 'listen-btn')).toHaveText('Pause');
    await hideMore(page);
    await hideMore(page);
    expect((await sound(page)).playing).toBe(true);
    await hideMore(page); // the words in order
    await expect(by(page, 'order-stage')).toBeVisible();
    expect((await sound(page)).playing).toBe(false);
  });

  test('a known portion still starts with writing from memory', async ({ page }) => {
    await openHome(page);
    await seedKnown(page, 112, 1, Date.now() - DAY);
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1, readFirst: true });
    await expect(by(page, 'letters-stage')).toBeVisible();
    await expect(by(page, 'read-stage')).toHaveCount(0);
  });
});

test.describe('putting the words in order', () => {
  test('a wrong tap is said gently and costs nothing; undo works; then it is written', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1, readFirst: true });
    for (let i = 0; i < 3; i += 1) await hideMore(page);
    await by(page, 'tile-0').click();
    await by(page, 'tile-3').click();
    await expect(by(page, 'order-note')).toHaveText('Not yet, another word comes first');
    await expect(by(page, 'tile-3')).toBeEnabled();
    await expect(by(page, 'order-answer')).toHaveText('قُلۡ');
    await by(page, 'tile-3').click();
    await expect(by(page, 'tile-1')).toHaveClass(/is-pointed/); // nobody gets stuck
    await putInOrder(page, 1, 3);
    await by(page, 'order-undo').click();
    await expect(by(page, 'tile-2')).toBeEnabled();
    await putInOrder(page, 2, 4);
    await expect(by(page, 'order-done')).toBeVisible();
    await expect(by(page, 'order-answer')).toHaveText(ayahWords(112, 1).map((w) => w.h ?? w.u).join(' '));

    // The step before writing a new ayah is practice, so the writing counts in full.
    await by(page, 'order-write').click();
    await completeLettersAyah(page, ayahWords(112, 1));
    await checkLetters(page);
    await expectChoice(page, 'good', '4 of 4 words right on the first try');
    await expect(by(page, 'practice-summary')).not.toContainText('hint');
    expect((await attempts(page))[0]).toMatchObject({ input: 'letters', hintsUsed: 0, rating: 'good' });
  });

  test('putting the words in order is a step: saved, not scheduled, and only writing finishes', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1, readFirst: true });
    for (let i = 0; i < 3; i += 1) await hideMore(page);
    await putInOrder(page, 0, 4);
    await expect(by(page, 'order-done')).toHaveText('Every word in its place');
    await expect(by(page, 'closing-line')).toHaveCount(0);
    await expect.poll(async () => (await attempts(page)).map((a) => a.input)).toEqual(['words']);
    expect(await cards(page)).toEqual([]);
    expect(await rows(page, 'wordStats')).toEqual([]);

    // Writing it is what counts, and the step stays in the history.
    await by(page, 'order-write').click();
    await completeLettersAyah(page, ayahWords(112, 1));
    await checkLetters(page);
    await expectChoice(page, 'good', '4 of 4');
    expect((await attempts(page)).map((a) => [a.input, a.rating]).sort()).toEqual([['letters', 'good'], ['words', 'hard']]);
    expect(await cards(page)).toHaveLength(1);
  });

  test('a known portion only put in order keeps its date and is not revised', async ({ page }) => {
    await page.clock.setSystemTime(MORNING);
    await openHome(page);
    await seedKnown(page, 112, 1, MORNING - 20 * DAY);
    const before = await cards(page);
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });
    await expect(by(page, 'order-words-btn')).toHaveCount(0);
    await by(page, 'practice-options-btn').click(); // in revision only there, not on the screen
    await by(page, 'opt-answer-order').click();
    await page.keyboard.press('Escape');
    await putInOrder(page, 0, 4);
    await expect(by(page, 'order-done')).toBeVisible();
    await by(page, 'practice-home-btn').click();
    await expect(by(page, 'choose-surah')).toBeVisible();
    expect(await cards(page)).toEqual(before);
    expect(await attempts(page)).toHaveLength(1);
  });

  test('in revision, seeing the words before writing counts as help', async ({ page }) => {
    await openHome(page);
    await seedKnown(page, 112, 1, Date.now() - DAY);
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });
    await expect(by(page, 'order-words-btn')).toHaveCount(0);
    await by(page, 'practice-options-btn').click(); // in revision only there, not on the screen
    await by(page, 'opt-answer-order').click();
    await page.keyboard.press('Escape');
    await by(page, 'order-use-letters').click();
    await completeLettersAyah(page, ayahWords(112, 1));
    await checkLetters(page);
    await expectChoice(page, 'hard', '4 of 4 words right on the first try · 1 hint');
  });

  test('a portion of which one ayah was only put in order: one learned, one started, also in a backup', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 2 });
    await answerAyah(page, 112, 1);
    await by(page, 'practice-options-btn').click();
    await by(page, 'opt-answer-order').click();
    await page.keyboard.press('Escape');
    await putInOrder(page, 0, 2);
    await expect(by(page, 'order-done')).toBeVisible();
    await by(page, 'practice-home-btn').click();
    await expect(page.getByRole('region', { name: 'Unfinished draft' })).toContainText('Left to write: Al-Ikhlas, ayah 2');
    const saved = async () => (await attempts(page)).map((a) => a.input).sort();
    expect(await saved()).toEqual(['letters', 'words']);

    const progress = async () => {
      await page.getByRole('button', { name: 'Progress' }).filter({ visible: true }).first().click();
      await expect(by(page, 'started-112')).toContainText('1 of 4 ayahs');
      await expect(by(page, 'map-surah-112')).toHaveAttribute('aria-label', 'Al-Ikhlas: 1 of 4 ayahs learned, 1 started');
    };
    await progress();
    await page.getByRole('button', { name: 'Settings' }).filter({ visible: true }).first().click();
    await openMore(page);
    const [download] = await Promise.all([page.waitForEvent('download'), by(page, 'export-backup-btn').click()]);
    const text = readFileSync(await download.path(), 'utf8');
    await by(page, 'import-backup-input').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    await by(page, 'restore-replace').click();
    await by(page, 'confirm-yes').click();
    await expect(by(page, 'backup-status')).toContainText('Restored');
    expect(await saved()).toEqual(['letters', 'words']);
    await progress();
  });

  test('a long ayah: few big tiles, everything fits, and the place is kept after closing the app', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 2, from: 282, to: 282 });
    await by(page, 'order-words-btn').click();
    const groups = tileGroups(128);
    for (const g of groups.slice(0, 3)) {
      const tiles = page.locator('.order-tile');
      await expect(tiles).toHaveCount(g.to - g.from);
      for (const tile of await tiles.all()) {
        const box = (await tile.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(360);
      }
      await expect(by(page, 'order-undo')).toBeInViewport({ ratio: 1 });
      await putInOrder(page, g.from, g.to);
    }
    const next = groups[3]!.from;
    await by(page, `tile-${next}`).click();
    await expect(by(page, 'order-progress')).toHaveText(`${next + 1} / 128`);
    const built = await by(page, 'order-answer').textContent();
    const order = await page.locator('.order-tile').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    await page.waitForTimeout(300); // the draft is saved a moment after a change
    await openHome(page);
    await resume(page);
    await expect(by(page, 'order-progress')).toHaveText(`${next + 1} / 128`);
    expect(await by(page, 'order-answer').textContent()).toBe(built);
    expect(await page.locator('.order-tile').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))).toEqual(order);
    await by(page, 'order-undo').click();
    await expect(by(page, `tile-${next}`)).toBeEnabled();
  });

  test('either copy of a repeated word is right', async ({ page }) => {
    const { surah, ayah, a, b } = repeated();
    await openHome(page);
    await startPractice(page, { surah, from: ayah, to: ayah });
    await by(page, 'order-words-btn').click();
    await putInOrder(page, 0, a);
    await by(page, `tile-${b}`).click();
    await expect(by(page, 'order-note')).toHaveText('');
    await expect(by(page, `tile-${b}`)).toBeDisabled();
    await expect(by(page, `tile-${a}`)).toBeEnabled();
  });
});

/** An ayah of one group in which a word comes twice. */
function repeated(): { surah: number; ayah: number; a: number; b: number } {
  for (let surah = 78; surah <= 114; surah += 1) {
    const list = JSON.parse(readFileSync(`public/data/ayahs/${String(surah).padStart(3, '0')}.json`, 'utf8')) as Array<Array<{ u: string; h?: string }>>;
    for (const [i, words] of list.entries()) {
      if (words.length > 8) continue;
      const texts = words.map((w) => w.h ?? w.u);
      const a = texts.findIndex((t, k) => texts.indexOf(t, k + 1) !== -1);
      if (a !== -1) return { surah, ayah: i + 1, a, b: texts.indexOf(texts[a]!, a + 1) };
    }
  }
  throw new Error('no such ayah');
}

test.describe('the app chooses when it comes back', () => {
  const writeIkhlas = async (page: Page) => {
    await completeLettersAyah(page, ayahWords(112, 1));
    await checkLetters(page);
  };

  test('closing the app on the result saves it once and leaves nothing unfinished', async ({ page }) => {
    await page.clock.setSystemTime(MORNING);
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });
    await writeIkhlas(page);
    await expect(by(page, 'closing-line')).toHaveText('Ayah 1 learned. Comes back later today');
    await expect.poll(async () => (await attempts(page)).length).toBe(1);
    await openHome(page); // closed without another tap
    await expect(by(page, 'home-progress-line')).toContainText('1 ayah learned');
    await expect(page.getByRole('region', { name: 'Unfinished draft' })).toHaveCount(0);
    expect(await attempts(page)).toHaveLength(1);
    expect(await cards(page)).toHaveLength(1);
    expect(await rows(page, 'drafts')).toHaveLength(0);
  });

  test('two taps, a changed mark and Back still make one practice', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });
    await writeIkhlas(page);
    await by(page, 'check-word-3').click();
    await by(page, 'mark-option-wrong').click();
    await expectChoice(page, 'hard', '3 of 4 words right');
    await page.keyboard.press('Escape');
    await by(page, 'check-next-btn').evaluate((b: HTMLButtonElement) => {
      b.click();
      b.click();
    });
    await expect(by(page, 'choose-surah')).toBeVisible();
    expect((await attempts(page)).map((a) => a.marks)).toEqual([['correct', 'correct', 'correct', 'wrong']]);
    const stats = await rows<{ correctCount: number; wrongCount: number }>(page, 'wordStats');
    expect(stats.map((s) => [s.correctCount, s.wrongCount])).toEqual([[1, 0], [1, 0], [1, 0], [0, 1]]);

    await startPractice(page, { surah: 112, from: 2, to: 2 });
    await completeLettersAyah(page, ayahWords(112, 2));
    await checkLetters(page);
    await page.goBack(); // one step back is Home, with the practice saved
    await expect(by(page, 'choose-surah')).toBeVisible();
    await expect(by(page, 'saved-note')).toContainText('Al-Ikhlas, ayah 2');
    expect(await attempts(page)).toHaveLength(2);
    await expect(page.getByRole('region', { name: 'Unfinished draft' })).toHaveCount(0);
  });

  test('Change offers plain times with real dates, and the choice is what is saved', async ({ page }) => {
    await page.clock.setSystemTime(MORNING);
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });
    await writeIkhlas(page);
    await by(page, 'change-time-btn').click();
    const sheet = by(page, 'change-time-sheet');
    await expect(by(page, 'time-again')).toContainText('Sooner: right away');
    await expect(by(page, 'time-easy')).toContainText(/Later: in \d+ days/);
    await expect(sheet).not.toContainText(/\b(Again|Hard|Good|Easy)\b/);
    const shown = Number((await by(page, 'time-easy').textContent())!.match(/in (\d+) days/)![1]);
    await by(page, 'time-easy').click();
    await expect(sheet).toBeHidden();
    await expect(by(page, 'closing-line')).toHaveText(`Ayah 1 learned. Comes back in ${shown} days`);
    await by(page, 'check-next-btn').click();
    await expect(by(page, 'choose-surah')).toBeVisible();
    expect(await attempts(page)).toMatchObject([{ rating: 'easy' }]);
    const due = new Date((await cards(page))[0]!.due);
    expect(due.toDateString()).toBe(new Date(2027, 2, 9 + shown).toDateString());
  });

  test('discarding takes the whole practice back', async ({ page }) => {
    await openHome(page);
    await seedKnown(page, 112, 1, Date.now() - DAY);
    const before = await cards(page);
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });
    await writeIkhlas(page);
    await expect.poll(async () => (await attempts(page)).length).toBe(2);
    await by(page, 'change-time-btn').click();
    await page.getByRole('button', { name: 'Discard' }).click();
    await by(page, 'confirm-yes').click();
    await expect(by(page, 'choose-surah')).toBeVisible();
    expect(await attempts(page)).toHaveLength(1);
    expect(await cards(page)).toEqual(before);
    expect(await rows(page, 'wordStats')).toEqual([]);
  });

  test('handwriting waits for the last mark of the user', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1, method: 'canvas', autoCheck: 'decline' });
    await drawStroke(page);
    await by(page, 'check-writing-btn').click();
    await by(page, 'decline-auto-check').click();
    for (let i = 0; i < 4; i += 1) {
      await expect(by(page, 'check-next-btn')).toBeDisabled();
      await expect(by(page, 'closing-line')).toHaveCount(0);
      await by(page, `word-chip-${i}`).click();
    }
    await expect(by(page, 'closing-line')).toContainText('Comes back');
    await expect.poll(async () => (await attempts(page)).map((a) => a.input)).toEqual(['canvas']);
    await by(page, 'check-next-btn').click();
    await expect(by(page, 'choose-surah')).toBeVisible();
    expect(await rows(page, 'inkSnapshots')).toHaveLength(1);
  });

  test('unfinished work of the last version, left at its rating question, opens and finishes', async ({ page }) => {
    await openHome(page);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const open = indexedDB.open('quran-scribed');
          open.onsuccess = () => {
            const tx = open.result.transaction('drafts', 'readwrite');
            const item = (ayah: number, words: number) => ({
              ayah, hintsUsed: 0, inputType: 'letters', ink: null, typedWords: [{ keys: ['L:ق'] }],
              results: Array.from({ length: words }, (_, index) => ({ index, mark: 'correct', source: 'auto' })),
            });
            tx.objectStore('drafts').put({
              id: 'active', updatedAt: Date.now(), mode: 'practice', range: { surah: 112, from: 1, to: 2 },
              currentIndex: 1, stage: 'rate', items: [item(1, 4), item(2, 2)],
            });
            tx.oncomplete = () => {
              open.result.close();
              resolve();
            };
          };
        })
    );
    await openHome(page);
    await resume(page);
    await expect(by(page, 'closing-line')).toContainText('Comes back');
    await by(page, 'check-next-btn').click();
    await expect(by(page, 'home-progress-line')).toContainText('2 ayahs learned');
  });
});

test('the daily plan goes on by itself, and words put in order are a step to writing', async ({ page }) => {
  await page.clock.setSystemTime(MORNING);
  await openHome(page);
  await seedKnown(page, 113, 1, MORNING - 20 * DAY);
  await openHome(page);
  await by(page, 'home-make-plan').click();
  await by(page, 'plan-kind-surah').click();
  await page.getByRole('button', { name: /Choose surah/ }).click();
  await by(page, 'mushaf-surah-search').fill('112');
  await by(page, 'mushaf-surah-row-112').click();
  await by(page, 'per-day-1').click();
  await by(page, 'save-plan').click();
  await by(page, 'today-start').click();
  await expect(by(page, 'practice-ref')).toContainText('Al-Falaq');
  await expect(by(page, 'plan-note')).toHaveCount(0);
  await completeLettersAyah(page, ayahWords(113, 1));
  await checkLetters(page);
  await expect(by(page, 'check-next-btn')).toHaveText('Continue');
  await by(page, 'check-next-btn').click();
  await expect(by(page, 'practice-ref')).toContainText('Al-Ikhlas');
  for (let i = 0; i < 3; i += 1) await hideMore(page);
  await putInOrder(page, 0, 4);
  await by(page, 'order-write').click();
  await completeLettersAyah(page, ayahWords(112, 1));
  await checkLetters(page);
  await expect(by(page, 'check-next-btn')).toHaveText('Done');
  await by(page, 'check-next-btn').click();
  await expect(by(page, 'today-done')).toHaveText('Done for today');
  await expect(by(page, 'today-plan')).toContainText('1 of 4 ayahs learned');
});

test('all new controls are big enough for a finger and fit 360px', async ({ page }) => {
  const check = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const small = await page
      .locator('.read-bar button, .order-stage button, .check-bottom-bar button, .sheet-panel button, .read-tip button')
      .evaluateAll((els) =>
        els
          .map((e) => ({ name: e.textContent, box: e.getBoundingClientRect() }))
          .filter(({ box }) => box.width > 0 && (box.height < 44 || box.width < 44 || box.right > 360))
          .map(({ name, box }) => `${name} ${Math.round(box.width)}x${Math.round(box.height)}`)
      );
    expect(small).toEqual([]);
  };
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1, readFirst: true });
  await check();
  await hideMore(page);
  await check();
  await hideMore(page);
  await hideMore(page);
  await check();
  await putInOrder(page, 0, 4);
  await check();
  await by(page, 'order-write').click();
  await completeLettersAyah(page, ayahWords(112, 1));
  await checkLetters(page);
  await check();
  await by(page, 'change-time-btn').click();
  await check();
});
