import { expect, test, type Page } from '@playwright/test';
import {
  answerAyah, ayahWords, checkLetters, completeLettersAyah, fakeAudio, openHome, openMore, toWriting,
} from './helpers';

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

const DAY = 86_400_000;
const MORNING = new Date(2027, 2, 9, 9, 0).getTime();
const by = (page: Page, id: string) => page.getByTestId(id);
const go = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true }).first().click();
const cell = (page: Page, ayah: number) => page.locator(`[data-ayah-cell="${ayah}"]`);
const tap = (page: Page, ayah: number) => page.locator(`[data-ayah="${ayah}"]`);

async function open(page: Page, at = MORNING): Promise<void> {
  await page.clock.setSystemTime(at);
  await openHome(page);
}

/** An-Nas first, three ayahs a day. */
async function startPlan(page: Page): Promise<void> {
  await open(page);
  await by(page, 'home-make-plan').click();
  await by(page, 'save-plan').click();
  await expect(by(page, 'today-start')).toBeVisible();
}

/** Put the words of the open ayah in their right order, from the reading step. */
async function orderAyah(page: Page, surah: number, ayah: number): Promise<void> {
  await by(page, 'hide-and-write-btn').click();
  await by(page, 'order-words-btn').click();
  for (let i = 0; i < ayahWords(surah, ayah).length; i += 1) await by(page, `tile-${i}`).click();
  await expect(by(page, 'order-done')).toBeVisible();
}

async function openSurah(page: Page, surah: number): Promise<void> {
  await go(page, 'Progress');
  await by(page, `map-surah-${surah}`).click();
  await expect(by(page, 'ayah-map')).toBeVisible();
}

type Row = Record<string, unknown>;
const cardRow = (id: string, surah: number, from: number, to: number, last: number, wait: number): Row => ({
  id, range: { surah, from, to }, createdAt: last, due: last + wait * DAY, state: 2, stability: 5, stabilityFast: 3,
  difficulty: 5, reps: 2, lapses: 0, scheduledDays: wait, learningStep: 0, lastReviewAt: last, scheduleStatus: 'review',
});
const attemptRow = (id: string, surah: number, from: number, to: number, at: number, more: Row = {}): Row => ({
  id, at, range: { surah, from, to }, input: 'letters', marks: ['correct'], hintsUsed: 0, rating: 'good', ...more,
});

async function put(page: Page, rows: { cards?: Row[]; attempts?: Row[]; drafts?: Row[] }): Promise<void> {
  await page.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('quran-scribed');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const names = Object.keys(rows);
          const tx = req.result.transaction(names, 'readwrite');
          for (const n of names) for (const r of (rows as Record<string, unknown[]>)[n]!) tx.objectStore(n).put(r);
          tx.oncomplete = () => {
            req.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    rows as Record<string, Row[]>
  );
}

function all<T = Row>(page: Page, store: string): Promise<T[]> {
  return page.evaluate(
    (store) =>
      new Promise<unknown[]>((resolve, reject) => {
        const req = indexedDB.open('quran-scribed');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const got = req.result.transaction(store).objectStore(store).getAll();
          got.onsuccess = () => {
            req.result.close();
            resolve(got.result);
          };
        };
      }),
    store
  ) as Promise<T[]>;
}
interface SavedCard { id: string; due: number; range: { surah: number; from: number; to: number } }
const cards = async (page: Page) =>
  (await all<SavedCard>(page, 'cards')).sort((a, b) => a.range.from - b.range.from);
const ranges = async (page: Page) => (await cards(page)).map((c) => `${c.range.surah}:${c.range.from}-${c.range.to}`);

test.describe('only writing counts', () => {
  test('an ayah only put in order stays in Today, and Continue opens it for writing', async ({ page }) => {
    await startPlan(page);
    await by(page, 'today-start').click();
    await answerAyah(page, 114, 1);
    await answerAyah(page, 114, 2);
    await orderAyah(page, 114, 3);
    // Writing is the only way on from here.
    await expect(by(page, 'order-done')).toHaveText('Every word in its place');
    await expect(by(page, 'order-finish')).toHaveCount(0);
    await page.goBack();

    const today = by(page, 'today-plan');
    await expect(today).toHaveAttribute('data-status', 'todo');
    await expect(today).toContainText('2 of 564 ayahs learned');
    await expect(by(page, 'today-left')).toHaveText('Ayah 3 is left to write.');
    await expect(by(page, 'today-marks').locator('[data-mark]')).toHaveCount(3);
    await expect(by(page, 'today-marks').locator('[data-mark="fresh"]')).toHaveCount(2);
    await expect(by(page, 'today-marks').locator('[data-mark="started"]')).toHaveCount(1);
    await expect.poll(() => ranges(page)).toEqual(['114:1-2']);

    // The same after the app was closed.
    await open(page, MORNING + 3_600_000);
    await expect(by(page, 'today-start')).toHaveText('Continue An-Nas, ayah 3');
    await by(page, 'today-start').click();
    await expect(by(page, 'method-switch')).toBeVisible();
    await expect(by(page, 'read-stage')).toBeHidden();
    await completeLettersAyah(page, ayahWords(114, 3));
    await checkLetters(page);
    await expect(by(page, 'closing-line')).toContainText('Ayahs 1-3 learned. Comes back');
    await by(page, 'check-next-btn').click();
    await expect(today).toHaveAttribute('data-status', 'done');
    await expect(today).toContainText('3 of 564 ayahs learned');
    // One portion again, as if it was written in one go.
    expect(await ranges(page)).toEqual(['114:1-3']);
  });

  test('leaving right after an ayah was checked keeps it, also when the app is closed there', async ({ page }) => {
    await startPlan(page);
    await by(page, 'today-start').click();
    await toWriting(page);
    await completeLettersAyah(page, ayahWords(114, 1));
    await checkLetters(page);
    await expect.poll(() => ranges(page)).toEqual(['114:1-1']);
    await open(page);
    await expect(by(page, 'today-left')).toHaveText('Ayahs 2-3 are left to write.');
    await expect(by(page, 'today-plan')).toContainText('1 of 564 ayahs learned');
    expect(await all(page, 'attempts')).toHaveLength(1);
  });

  test('the next day begins with what is left, not with the next three', async ({ page }) => {
    await startPlan(page);
    await by(page, 'today-start').click();
    await answerAyah(page, 114, 1);
    await answerAyah(page, 114, 2);
    await by(page, 'practice-home-btn').click();
    await expect(by(page, 'today-plan')).toBeVisible();
    await open(page, MORNING + DAY);
    await expect(by(page, 'today-new').or(by(page, 'today-start')).first()).toBeVisible();
    await expect(by(page, 'today-marks').locator('[data-mark]')).toHaveText([/3/, /4/, /5/]);
    await expect(by(page, 'today-start')).toHaveText('Continue An-Nas, ayah 3');
    await by(page, 'today-start').click();
    await answerAyah(page, 114, 3);
    // Then straight to the two that make this day whole, not back to what was written a minute ago.
    await expect(by(page, 'read-stage')).toBeVisible();
    await expect(page.locator('.practice-topbar')).toContainText('ayahs 4-5');
    expect(await ranges(page)).toEqual(['114:1-3']);
  });

  test('written badly is done for today, shows as started, and comes back soon', async ({ page }) => {
    await startPlan(page);
    await by(page, 'today-start').click();
    await toWriting(page);
    await completeLettersAyah(page, ayahWords(114, 1).slice(0, 1));
    await checkLetters(page);
    await by(page, 'check-next-btn').click();
    await answerAyah(page, 114, 2);
    await answerAyah(page, 114, 3);
    const today = by(page, 'today-plan');
    await expect(today).toHaveAttribute('data-status', 'done');
    await expect(today).toContainText('2 of 564 ayahs learned');
    await expect(today).toContainText('comes back soon to try again');
    await openSurah(page, 114);
    await expect(cell(page, 1)).toHaveClass(/is-started/);
    await expect(cell(page, 2)).toHaveClass(/is-fresh/);
    expect((await cards(page)).every((c) => c.due <= MORNING + 2 * DAY)).toBe(true);
  });

  test('discarding what is left keeps what is written', async ({ page }) => {
    await startPlan(page);
    await by(page, 'today-start').click();
    await answerAyah(page, 114, 1);
    await toWriting(page);
    await completeLettersAyah(page, ayahWords(114, 2).slice(0, 1));
    await by(page, 'practice-home-btn').click();
    await by(page, 'today-plan').getByRole('button', { name: 'Discard' }).click();
    await expect(page.getByRole('dialog')).toContainText('stay saved');
    await by(page, 'confirm-yes').click();
    await expect(by(page, 'today-start')).toHaveText('Continue');
    await expect(by(page, 'today-new')).toContainText('An-Nas, ayahs 2-3');
    await expect(by(page, 'today-plan')).toContainText('1 of 564 ayahs learned');
  });
});

test.describe('saved data of older versions', () => {
  const old = {
    cards: [
      cardRow('mixed', 114, 1, 3, MORNING - DAY, 3),
      cardRow('ordered', 112, 1, 4, MORNING - DAY, 3),
      cardRow('ancient', 108, 1, 3, MORNING - 90 * DAY, 100),
    ],
    attempts: [
      attemptRow('m', 114, 1, 3, MORNING - DAY, { how: ['letters', 'letters', 'words'], rating: 'hard' }),
      attemptRow('o', 112, 1, 4, MORNING - DAY, { input: 'words', rating: 'hard' }),
    ],
  };
  const expectHonest = async (page: Page) => {
    await openSurah(page, 114);
    await expect(cell(page, 2)).toHaveClass(/is-growing/);
    await expect(cell(page, 3)).toHaveClass(/is-started/);
    await go(page, 'Progress');
    await expect(by(page, 'progress-line')).toHaveText('5 ayahs learned, 3 surahs started');
    await expect(by(page, 'map-surah-112')).toHaveAttribute('aria-label', 'Al-Ikhlas: 4 started');
    await expect(by(page, 'map-surah-108')).toHaveAttribute('aria-label', /^Al-Kawthar: 3 of 3 ayahs learned/);
    expect((await ranges(page)).sort()).toEqual(['108:1-3', '114:1-2']);
  };

  test('the upgrade takes never written ayahs out of revision and keeps the history', async ({ page }) => {
    await open(page);
    // The database as the version before had it: number 4, which the browser counts as 40.
    await page.goto('about:blank');
    await page.goto('/data/surahs.json');
    await page.evaluate(
      (rows) =>
        new Promise<void>((resolve, reject) => {
          const seen = indexedDB.open('quran-scribed');
          seen.onsuccess = () => {
            const from = seen.result;
            const shape = [...from.objectStoreNames].map((name) => {
              const s = from.transaction(name).objectStore(name);
              return {
                name,
                keyPath: s.keyPath,
                auto: s.autoIncrement,
                indexes: [...s.indexNames].map((i) => s.index(i)).map((i) => ({ name: i.name, keyPath: i.keyPath, unique: i.unique, multiEntry: i.multiEntry })),
              };
            });
            from.close();
            indexedDB.deleteDatabase('quran-scribed').onsuccess = () => {
              const req = indexedDB.open('quran-scribed', 40);
              req.onupgradeneeded = () => {
                for (const s of shape) {
                  const store = req.result.createObjectStore(s.name, { keyPath: s.keyPath, autoIncrement: s.auto });
                  for (const i of s.indexes) store.createIndex(i.name, i.keyPath, { unique: i.unique, multiEntry: i.multiEntry });
                }
              };
              req.onerror = () => reject(req.error);
              req.onsuccess = () => {
                const tx = req.result.transaction(['cards', 'attempts'], 'readwrite');
                for (const c of rows.cards) tx.objectStore('cards').put(c);
                for (const a of rows.attempts) tx.objectStore('attempts').put(a);
                tx.oncomplete = () => {
                  req.result.close();
                  resolve();
                };
              };
            };
          };
        }),
      old
    );
    await open(page);
    await expectHonest(page);
    expect(await all(page, 'attempts')).toHaveLength(2);
    const kept = (await cards(page)).find((c) => c.id === 'mixed')!;
    expect(kept.due).toBe(MORNING + 2 * DAY);
  });

  for (const how of ['restore-add', 'restore-replace'] as const) {
    test(`an old backup is read honestly (${how})`, async ({ page }) => {
      await open(page);
      await go(page, 'Settings');
      await openMore(page);
      await put(page, old);
      const download = page.waitForEvent('download');
      await by(page, 'export-backup-btn').click();
      const path = await (await download).path();
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            const req = indexedDB.open('quran-scribed');
            req.onsuccess = () => {
              const tx = req.result.transaction(['cards', 'attempts'], 'readwrite');
              tx.objectStore('cards').clear();
              for (const id of ['m', 'o']) tx.objectStore('attempts').delete(id);
              tx.oncomplete = () => {
                req.result.close();
                resolve();
              };
            };
          })
      );
      await put(page, { attempts: [attemptRow('mine', 113, 1, 1, MORNING - DAY)] });
      await by(page, 'import-backup-input').setInputFiles(path);
      await expect(by(page, 'backup-confirm-dialog')).toBeVisible();
      await by(page, how).click();
      if (how === 'restore-replace') await by(page, 'confirm-yes').click();
      await expect(by(page, 'backup-status')).toBeVisible();
      if (how === 'restore-add') {
        await openSurah(page, 113);
        await expect(cell(page, 1)).toHaveClass(/is-fresh/);
        await openSurah(page, 114);
        await expect(cell(page, 3)).toHaveClass(/is-started/);
        expect((await ranges(page)).sort()).toEqual(['108:1-3', '114:1-2']);
      } else {
        await expectHonest(page);
        await expect(by(page, 'map-surah-113')).toHaveAttribute('aria-label', 'Al-Falaq: not started');
      }
    });
  }
});

test.describe('one ayah from the surah screen', () => {
  const portion = { cards: [cardRow('p', 112, 1, 3, MORNING - DAY, 6)], attempts: [attemptRow('p', 112, 1, 3, MORNING - DAY)] };

  test('the sheet says how the ayah stands, and practising it counts without a second date', async ({ page }) => {
    await open(page);
    await put(page, portion);
    await open(page);
    await openSurah(page, 112);
    await tap(page, 2).click();
    const sheet = by(page, 'ayah-sheet');
    await expect(sheet.getByRole('heading')).toHaveText('Al-Ikhlas, ayah 2');
    await expect(by(page, 'ayah-sheet-state')).toHaveText('Growing');
    await expect(by(page, 'ayah-sheet-steps')).toHaveAttribute('aria-label', 'Growing, step 2 of 4');
    await expect(by(page, 'ayah-sheet-written')).toHaveText('1 time');
    await expect(by(page, 'ayah-sheet-due')).toHaveText('In 5 days, with ayahs 1-3');
    await expect(by(page, 'ayah-sheet-words')).not.toBeEmpty();
    await expect(by(page, 'ayah-sheet-go')).toHaveText('Practise');
    await by(page, 'ayah-sheet-go').click();
    await answerAyah(page, 112, 2);
    // Back on the same screen.
    await expect(by(page, 'ayah-map')).toBeVisible();
    expect(await cards(page)).toMatchObject([{ id: 'p', due: MORNING + 5 * DAY, range: { from: 1, to: 3 } }]);
    await tap(page, 2).click();
    await expect(by(page, 'ayah-sheet-written')).toHaveText('2 times');
    // Back closes the sheet, then leads to the map.
    await page.goBack();
    await expect(sheet).toHaveCount(0);
    await expect(by(page, 'ayah-map')).toBeVisible();
    await page.goBack();
    await expect(by(page, 'quran-map')).toBeVisible();
  });

  test('written badly, its portion comes back by tomorrow', async ({ page }) => {
    await open(page);
    await put(page, portion);
    await open(page);
    await openSurah(page, 112);
    await tap(page, 1).click();
    await by(page, 'ayah-sheet-go').click();
    await toWriting(page);
    await completeLettersAyah(page, ayahWords(112, 1).slice(0, 1));
    await checkLetters(page);
    await expect(by(page, 'closing-line')).toContainText('with ayahs 1-3');
    await by(page, 'check-next-btn').click();
    await expect(by(page, 'ayah-map')).toBeVisible();
    const saved = await cards(page);
    expect(saved).toHaveLength(1);
    expect(new Date(saved[0]!.due).toDateString()).toBe(new Date(MORNING + DAY).toDateString());
    // Learned once stays learned.
    await expect(cell(page, 1)).toHaveClass(/is-fresh/);
  });

  test('a new ayah and an ordered one: Learn, then Write it, and Back returns to the square', async ({ page }) => {
    await open(page);
    await openSurah(page, 2);
    await tap(page, 200).scrollIntoViewIfNeeded();
    await tap(page, 200).click();
    await expect(by(page, 'ayah-sheet-state')).toHaveText('Not started');
    await expect(by(page, 'ayah-sheet')).toContainText(/The first 10 of \d+ words/);
    await page.keyboard.press('Escape');
    await expect(by(page, 'ayah-sheet')).toHaveCount(0);
    await tap(page, 1).click();
    await page.keyboard.press('Escape');

    await go(page, 'Progress');
    await openSurah(page, 114);
    await tap(page, 6).click();
    await expect(by(page, 'ayah-sheet-go')).toHaveText('Learn');
    await by(page, 'ayah-sheet-go').click();
    await expect(by(page, 'read-stage')).toBeVisible();
    await orderAyah(page, 114, 6);
    await by(page, 'practice-home-btn').click();
    await expect(cell(page, 6)).toHaveClass(/is-started/);
    await expect(by(page, 'surah-progress-line')).toHaveText('1 ayah started, none learned yet');
    await tap(page, 6).click();
    await expect(by(page, 'ayah-sheet-state')).toHaveText('Started, left to write');
    await expect(by(page, 'ayah-sheet-written')).toHaveText('Not yet');
    await expect(by(page, 'ayah-sheet-go')).toHaveText('Write it');
    await by(page, 'ayah-sheet-go').click();
    await expect(by(page, 'method-switch')).toBeVisible();
    await completeLettersAyah(page, ayahWords(114, 6));
    await checkLetters(page);
    await by(page, 'check-next-btn').click();
    await expect(cell(page, 6)).toHaveClass(/is-fresh/);
    expect(await ranges(page)).toEqual(['114:6-6']);
  });

  test('practising a square never throws away the portion that waits on Home', async ({ page }) => {
    await startPlan(page);
    await by(page, 'today-start').click();
    await answerAyah(page, 114, 1);
    await toWriting(page);
    await completeLettersAyah(page, ayahWords(114, 2).slice(0, 1));
    await by(page, 'practice-home-btn').click();
    await openSurah(page, 112);
    await tap(page, 4).click();
    await by(page, 'ayah-sheet-go').click();
    await answerAyah(page, 112, 4);
    await expect(cell(page, 4)).toHaveClass(/is-fresh/);
    await go(page, 'Home');
    await expect(by(page, 'today-start')).toHaveText('Continue An-Nas, ayahs 2-3');
    await by(page, 'today-start').click();
    await expect(page.locator('[data-typed-word="0"], .compose-word').first()).toBeVisible();
    expect(((await all<{ items: Array<{ typedWords?: Array<{ keys: string[] }> }> }>(page, 'drafts'))[0]!).items[1]!.typedWords![0]!.keys.length).toBeGreaterThan(0);
  });

  test('arrow keys move, Enter opens, and closing gives the square back', async ({ page }) => {
    await open(page);
    await openSurah(page, 36);
    await tap(page, 1).focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    // Seven in a row on this screen.
    await expect(tap(page, 9)).toBeFocused();
    await expect(tap(page, 9)).toHaveAccessibleName('Ayah 9, not started');
    await page.keyboard.press('Enter');
    await expect(by(page, 'ayah-sheet')).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(by(page, 'ayah-sheet').getByRole('button', { name: 'Close' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(tap(page, 9)).toBeFocused();
  });

  test('286 squares are all there, 44 px to touch, drawn once and quick to use', async ({ page }) => {
    await open(page);
    await openSurah(page, 2);
    await expect(page.locator('[data-ayah]')).toHaveCount(286);
    const small = await page.locator('[data-ayah]').evaluateAll(
      (els) => els.filter((e) => e.getBoundingClientRect().width < 43.99 || e.getBoundingClientRect().height < 43.99).length
    );
    expect(small).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // Opening the sheet changes no square: not one of them is drawn again. No clock, so no slow machine fails it.
    const changed = await page.evaluate(async () => {
      let n = 0;
      const seen = new MutationObserver((list) => {
        for (const m of list) if (m.attributeName !== 'tabindex') n += 1;
      });
      seen.observe(document.querySelector('.ayah-map')!, { subtree: true, childList: true, attributes: true, characterData: true });
      document.querySelector<HTMLElement>('[data-ayah="150"]')!.click();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      seen.disconnect();
      return n;
    });
    expect(changed).toBe(0);
    await expect(by(page, 'ayah-sheet')).toBeVisible();
  });

  test('listening and the mushaf are at hand in the sheet', async ({ page }) => {
    const audio = await fakeAudio(page);
    await open(page);
    await openSurah(page, 114);
    await tap(page, 2).click();
    await by(page, 'ayah-sheet').getByTestId('listen-btn').click();
    await expect(by(page, 'ayah-sheet').getByTestId('listen-btn')).toHaveAttribute('data-status', 'playing');
    expect(audio.asked).toContain('114002');
    await by(page, 'ayah-sheet-mushaf').click();
    await expect(by(page, 'mushaf-sheet')).toHaveAttribute('aria-label', 'Mushaf page 604');
  });
});

test.describe('the way through', () => {
  test('a square fills once, and the last ayah of a surah gets one line of joy', async ({ page }) => {
    await open(page);
    await put(page, {
      cards: [cardRow('p', 108, 1, 2, MORNING - DAY, 6)],
      attempts: [attemptRow('p', 108, 1, 2, MORNING - DAY)],
    });
    await open(page);
    await openSurah(page, 108);
    await page.evaluate(() => {
      const w = window as unknown as { __fills: string[] };
      w.__fills = [];
      document.addEventListener('animationstart', (e) => {
        const at = (e.target as HTMLElement).dataset.ayahCell;
        if (e.animationName === 'fill-in') w.__fills.push(at ?? '?');
      });
    });
    await tap(page, 3).click();
    await by(page, 'ayah-sheet-go').click();
    await toWriting(page);
    await completeLettersAyah(page, ayahWords(108, 3));
    await checkLetters(page);
    await expect(by(page, 'surah-learned')).toHaveText('You have learned all of Al-Kawthar. Alhamdulillah.');
    await by(page, 'check-next-btn').click();
    await expect(by(page, 'surah-progress-line')).toHaveText('All 3 ayahs learned');
    const fills = () => page.evaluate(() => (window as unknown as { __fills: string[] }).__fills);
    await expect.poll(fills).toEqual(['3']);
    // Not again on coming back.
    await expect(cell(page, 3)).not.toHaveClass(/is-just/);
    await go(page, 'Home');
    await expect(by(page, 'choose-surah')).toBeVisible();
    await go(page, 'Progress');
    await expect(cell(page, 3)).toHaveClass(/is-fresh/);
    expect(await fills()).toEqual(['3']);
  });

  test('with reduced motion nothing moves', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page);
    await openSurah(page, 108);
    const ms = await page.evaluate(() => {
      const el = document.querySelector('.ayah-cell')!;
      el.classList.add('is-just');
      return parseFloat(getComputedStyle(el, '::before').animationDuration) * 1000;
    });
    expect(ms).toBeLessThan(1);
  });
});
