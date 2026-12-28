import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { answerAyah, ayahWords, completeLettersAyah, hideAndWrite, openHome, startPractice, toWriting, openMore } from './helpers';

test.use({ viewport: { width: 390, height: 844 } });

const DAY = 86_400_000;
const MORNING = new Date(2027, 2, 9, 9, 0).getTime();
const today = (page: Page) => page.getByTestId('today-plan');
const go = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true }).first().click();

async function open(page: Page, at: number): Promise<void> {
  await page.clock.setSystemTime(at);
  await openHome(page);
}

/** Al-Ikhlas, a few ayahs a day. */
async function planIkhlas(page: Page, perDay: 1 | 3): Promise<void> {
  await page.getByTestId('home-make-plan').click();
  await page.getByTestId('plan-kind-surah').click();
  await page.getByRole('button', { name: /Choose surah/ }).click();
  await page.getByTestId('mushaf-surah-search').fill('112');
  await page.getByTestId('mushaf-surah-row-112').click();
  await page.getByTestId(`per-day-${perDay}`).click();
  await page.getByTestId('save-plan').click();
}

/** Put finished practice straight into the saved data, as the app stores it. */
async function seed(page: Page, ranges: Array<{ surah: number; from: number; to: number }>, at: number): Promise<void> {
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

const count = (page: Page, store: string) =>
  page.evaluate(
    (store) =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open('quran-scribed');
        open.onsuccess = () => {
          const req = open.result.transaction(store).objectStore(store).count();
          req.onsuccess = () => {
            open.result.close();
            resolve(req.result);
          };
        };
      }),
    store
  );

test("a new user starts Juz 'Amma in three taps", async ({ page }) => {
  await open(page, MORNING);
  await page.getByTestId('home-make-plan').click();
  await expect(page.getByTestId('plan-summary')).toContainText('About 6 months');
  await expect(page.getByTestId('plan-summary')).toContainText('564 new ayahs, 3 a day');
  await page.getByTestId('per-day-10').click();
  await expect(page.getByTestId('plan-summary')).toContainText('About 8 weeks');
  await page.getByTestId('per-day-own').click();
  await page.getByTestId('per-day-input').fill('16');
  await expect(page.getByTestId('plan-summary')).toContainText('About 5 weeks');
  await page.getByTestId('per-day-3').click();
  await page.getByTestId('save-plan').click();
  await expect(page.getByTestId('today-new')).toContainText('An-Nas, ayahs 1-3');
  await page.getByTestId('today-start').click();
  await expect(page.getByTestId('read-stage')).toBeVisible();
  await expect(page.getByTestId('plan-note')).toHaveText('Today · new ayahs');
});

test('a range over two surahs starts where the user chooses', async ({ page }) => {
  await open(page, MORNING);
  await page.getByTestId('home-make-plan').click();
  await page.getByTestId('plan-kind-range').click();
  await page.getByLabel('Start from: ayah').fill('29');
  await page.getByRole('button', { name: /^Up to:/ }).click();
  await page.getByTestId('mushaf-surah-row-68').click();
  await page.getByLabel('Up to: ayah').fill('3');
  await expect(page.getByTestId('plan-summary')).toContainText('5 new ayahs, 3 a day');
  await expect(page.getByTestId('plan-summary')).toContainText('2 days');
  await page.getByTestId('save-plan').click();
  await expect(page.getByTestId('today-new')).toContainText('Al-Mulk, ayahs 29-30');
  await expect(page.getByTestId('today-new')).toContainText('Al-Qalam, ayah 1');
  await expect(today(page)).toContainText('Al-Mulk, ayah 29 to Al-Qalam, ayah 3');
});

test('through a day, its end, the next day with revision first, and the end of the plan', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, MORNING);
  await planIkhlas(page, 3);
  await expect(today(page)).toContainText('0 of 4 ayahs learned');
  await page.getByTestId('today-start').click();
  await answerAyah(page, 112, 1);
  await hideAndWrite(page);
  await completeLettersAyah(page, ayahWords(112, 2).slice(0, 1));

  // Opened and half written is not learned. It waits, today and tomorrow, also after a reload.
  await page.getByTestId('practice-home-btn').click();
  await expect(today(page)).toContainText('0 of 4 ayahs learned');
  await open(page, MORNING + DAY);
  await expect(today(page)).toContainText('Unfinished');
  await expect(page.getByTestId('today-start')).toHaveText('Continue Al-Ikhlas, ayahs 1-3');
  await page.getByTestId('today-start').click();
  await expect(page.locator('.practice-progress-meta')).toHaveText('2/3');
  await expect(page.getByTestId('compose-word-0')).toContainText('الله');
  await page.getByTestId('kb-space').dispatchEvent('pointerdown');
  await completeLettersAyah(page, ayahWords(112, 2).slice(1));
  await page.getByTestId('kb-check').click();
  await page.getByTestId('check-next-btn').click();
  await answerAyah(page, 112, 3);

  await expect(page.getByTestId('today-done')).toHaveText('Done for today');
  await expect(today(page)).toContainText('You learned Al-Ikhlas, ayahs 1-3.');
  await expect(today(page)).toContainText('Tomorrow: revise 1 portion, then learn Al-Ikhlas, ayah 4.');
  await expect(today(page)).toContainText('3 of 4 ayahs learned');

  // Later the same day it may come back, but the day stays done.
  await open(page, MORNING + DAY + 9 * 3_600_000);
  await expect(page.getByTestId('today-done')).toBeVisible();
  await expect(page.getByTestId('today-again')).toBeVisible();

  // Next day: revision first, straight on to the new ayah, then the plan is complete.
  await open(page, MORNING + 2 * DAY);
  await expect(page.getByTestId('today-revision')).toContainText('Al-Ikhlas, ayahs 1-3');
  await expect(page.getByTestId('today-new')).toContainText('Al-Ikhlas, ayah 4');
  await page.getByTestId('today-start').click();
  await expect(page.getByTestId('plan-note')).toHaveText('Today · last revision');
  for (const ayah of [1, 2, 3]) await answerAyah(page, 112, ayah);
  await expect(page.getByTestId('plan-note')).toHaveText('Today · new ayahs');
  await expect(page.getByTestId('read-stage')).toBeVisible();
  await page.goBack(); // one step back is Home, also after going on by itself
  await expect(page.getByTestId('today-start')).toHaveText('Continue');
  await page.getByTestId('today-start').click();
  await answerAyah(page, 112, 4);
  await expect(page.getByTestId('today-done')).toHaveText('You have learned all of Al-Ikhlas');
  await page.getByTestId('choose-next').click();
  await expect(page.getByTestId('plan-sheet')).toBeVisible();
});

test('"learn more" adds a set for today, and known ayahs are skipped', async ({ page }) => {
  await open(page, MORNING);
  await seed(page, [{ surah: 112, from: 2, to: 2 }], MORNING - DAY / 10); // comes back tomorrow
  await page.reload();
  await planIkhlas(page, 1);
  await expect(today(page)).toContainText('1 of 4 ayahs learned');
  await expect(page.getByTestId('today-new')).toContainText('Al-Ikhlas, ayah 1');
  await seed(page, [{ surah: 112, from: 1, to: 1 }], MORNING + 60_000);
  await open(page, MORNING + 120_000);
  await expect(page.getByTestId('today-done')).toBeVisible();
  await page.getByTestId('learn-more').click();
  await expect(page.getByTestId('today-new')).toContainText('Al-Ikhlas, ayah 3');
  await page.reload();
  await expect(page.getByTestId('today-new')).toContainText('Al-Ikhlas, ayah 3');
});

test('a lot of revision: revision only is suggested and explained, new ones stay possible', async ({ page }) => {
  await open(page, MORNING);
  await seed(page, Array.from({ length: 6 }, (_, i) => ({ surah: 2, from: i * 5 + 1, to: i * 5 + 5 })), MORNING - 20 * DAY);
  await page.reload();
  await planIkhlas(page, 3);
  await expect(page.getByTestId('today-revision')).toContainText('and 3 more');
  await expect(page.getByTestId('today-new')).toHaveCount(0);
  await expect(page.getByTestId('today-revision-only')).toContainText('30 ayahs to revise. With more than 24');
  await page.getByTestId('learn-anyway').click();
  await expect(page.getByTestId('today-new')).toContainText('Al-Ikhlas, ayahs 1-3');
});

test('change, pause, resume and end the plan; progress always stays', async ({ page }) => {
  await open(page, MORNING);
  await seed(page, [{ surah: 112, from: 1, to: 1 }], MORNING - 3 * DAY);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Revision queue' })).toBeVisible();
  await planIkhlas(page, 1);
  await expect(page.getByRole('region', { name: 'Revision queue' })).toHaveCount(0);

  await page.getByTestId('open-plan').click();
  await page.getByTestId('per-day-3').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('today-new')).toContainText('Al-Ikhlas, ayahs 2-4');

  await page.getByTestId('open-plan').click();
  await page.getByTestId('plan-pause').click();
  await expect(today(page)).toHaveCount(0);
  await expect(page.getByTestId('plan-offer')).toContainText('Plan paused');
  await expect(page.getByRole('region', { name: 'Revision queue' })).toBeVisible();
  await page.reload();
  await page.getByTestId('resume-plan').click();
  await expect(today(page)).toBeVisible();

  await go(page, 'Settings');
  await expect(page.getByTestId('settings-plan')).toContainText('Al-Ikhlas · 3 new ayahs a day');
  await page.getByTestId('settings-plan-btn').click();
  await page.getByTestId('plan-end').click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('settings-plan')).toContainText('No plan');
  expect(await count(page, 'cards')).toBe(1);
  expect(await count(page, 'attempts')).toBe(1);
  await go(page, 'Home');
  await expect(page.getByTestId('home-progress-line')).toContainText('1 ayah practised');
});

test('the plan travels in a backup, and a backup without one still imports', async ({ page }) => {
  await open(page, MORNING);
  await seed(page, [{ surah: 112, from: 1, to: 1 }], MORNING - 3 * DAY);
  await page.reload();
  const exportFile = async () => {
    await go(page, 'Settings');
    await openMore(page);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-backup-btn').click()]);
    return readFileSync(await download.path(), 'utf8');
  };
  const importFile = async (text: string, mode: 'merge' | 'replace') => {
    await openMore(page);
    await page.getByTestId('import-backup-input').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    await page.getByTestId(mode === 'merge' ? 'restore-add' : 'restore-replace').click();
    if (mode === 'replace') await page.getByTestId('confirm-yes').click();
    await expect(page.getByTestId('backup-status')).toContainText('Restored');
    await page.getByTestId('screen-back').click();
  };
  const without = await exportFile();
  expect(JSON.parse(without).extras.plan).toBeUndefined();
  await go(page, 'Home');
  await planIkhlas(page, 1);
  const withPlan = await exportFile();
  expect(JSON.parse(withPlan).extras.plan).toMatchObject({ kind: 'surah', perDay: 1, ranges: [{ surah: 112, from: 1, to: 4 }] });

  await importFile(without, 'merge');
  await expect(page.getByTestId('settings-plan')).toContainText('Al-Ikhlas'); // merging keeps the plan in use
  await importFile(without, 'replace');
  await expect(page.getByTestId('settings-plan')).toContainText('No plan');
  await importFile(withPlan, 'merge');
  await expect(page.getByTestId('settings-plan')).toContainText('Al-Ikhlas');
  expect(await count(page, 'cards')).toBe(1);
});

test('opening the new version keeps everything saved by the old one', async ({ page }) => {
  // The database as the last version made it (Dexie version 3), before the plan existed.
  await page.goto('/privacy/index.html');
  await page.evaluate(
    (now) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('quran-scribed', 30);
        req.onupgradeneeded = () => {
          const make = (name: string, indexes: Array<[string, string | string[]]>) => {
            const store = req.result.createObjectStore(name, { keyPath: 'id' });
            for (const [index, path] of indexes) store.createIndex(index, path);
          };
          make('settings', []);
          make('cards', [['due', 'due'], ['[range.surah+range.from]', ['range.surah', 'range.from']]]);
          make('attempts', [['at', 'at'], ['range.surah', 'range.surah']]);
          make('wordStats', [['[surah+ayah]', ['surah', 'ayah']], ['wrongCount', 'wrongCount']]);
          make('drafts', [['updatedAt', 'updatedAt']]);
          make('inkSnapshots', [['attemptId', 'attemptId'], ['[surah+ayah]', ['surah', 'ayah']], ['at', 'at']]);
        };
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const names = ['settings', 'cards', 'attempts', 'wordStats', 'drafts', 'inkSnapshots'];
          const tx = req.result.transaction(names, 'readwrite');
          const range = { surah: 112, from: 1, to: 4 };
          tx.objectStore('settings').put({ id: 'app', cueLang: 'bn', palette: 'plum', theme: 'dark', hasCompletedOnboardingV2: true });
          tx.objectStore('cards').put({
            id: 'c', range, createdAt: now, due: now, state: 2, stability: 1, stabilityFast: 1, difficulty: 5,
            reps: 1, lapses: 0, scheduledDays: 1, learningStep: 0, lastReviewAt: now, scheduleStatus: 'review',
          });
          tx.objectStore('attempts').put({ id: 'a', at: now, range, input: 'letters', marks: ['correct'], hintsUsed: 0, rating: 'good' });
          tx.objectStore('wordStats').put({ id: '112:1:0', surah: 112, ayah: 1, wordIndex: 0, correctCount: 0, closeCount: 0, wrongCount: 3, lastSeen: now });
          tx.objectStore('inkSnapshots').put({ id: 'i', attemptId: 'a', surah: 112, ayah: 1, at: now, ink: { strokes: [] } });
          tx.objectStore('drafts').put({
            id: 'active', updatedAt: now, mode: 'practice', range: { surah: 113, from: 1, to: 1 }, currentIndex: 0, stage: 'write',
            items: [{ ayah: 1, hintsUsed: 0, inputType: 'letters', ink: null, typedWords: [{ keys: ['L:ق'] }], results: [] }],
          });
          tx.oncomplete = () => {
            req.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    Date.now() - 2 * DAY
  );

  await page.goto('/');
  await expect(page.getByTestId('choose-surah')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'plum');
  await expect(page.getByRole('region', { name: 'Revision queue' })).toContainText('Al-Ikhlas, ayahs 1-4');
  await expect(page.getByTestId('home-progress-line')).toContainText('4 ayahs practised');
  for (const store of ['settings', 'cards', 'attempts', 'wordStats', 'inkSnapshots', 'drafts']) expect(await count(page, store)).toBe(1);
  expect(await count(page, 'plans')).toBe(0);
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByTestId('compose-word-0')).toContainText('ق');
});

test('the daily plan does not get in the way of picking any surah', async ({ page }) => {
  await open(page, MORNING);
  await planIkhlas(page, 1);
  await startPractice(page, { surah: 113, from: 1, to: 1 });
  await answerAyah(page, 113, 1);
  await expect(page.getByTestId('today-start')).toHaveText('Start today');
  await expect(page.getByTestId('today-new')).toContainText('Al-Ikhlas, ayah 1');
});

for (const width of [360, 430]) {
  test(`plan screens fit ${width}px with finger-sized controls`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await open(page, MORNING);
    const check = async (selector: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      for (const el of await page.locator(`${selector} button, ${selector} input`).filter({ visible: true }).all()) {
        const box = (await el.boundingBox())!;
        expect(box.height, await el.innerText()).toBeGreaterThanOrEqual(42);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
    };
    await page.getByTestId('home-make-plan').click();
    await page.getByTestId('plan-kind-range').click();
    await check('[data-testid=plan-sheet]');
    await page.getByTestId('save-plan').click();
    await check('[data-testid=today-plan]');
    await page.getByTestId('open-plan').click();
    await check('[data-testid=plan-change-sheet]');
  });
}

test('a late save never brings finished practice back as unfinished', async ({ page }) => {
  // Finish at once, and hold the page while the draft is deleted, so the delayed save is overdue right then.
  await page.addInitScript(() => {
    const remove = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (key) {
      const request = remove.call(this, key);
      if (this.name === 'drafts') for (const until = performance.now() + 200; performance.now() < until; );
      return request;
    };
    new MutationObserver((_, watcher) => {
      const done = document.querySelector<HTMLButtonElement>('[data-testid="check-next-btn"]');
      if (!done) return;
      watcher.disconnect();
      done.click();
    }).observe(document, { subtree: true, childList: true });
  });
  await openHome(page);
  await startPractice(page, { surah: 113, from: 1, to: 1 });
  // The result closes by itself, so nothing here may wait for it.
  await toWriting(page);
  await completeLettersAyah(page, ayahWords(113, 1));
  await page.getByTestId('kb-check').click();
  await expect(page.getByTestId('home-progress-line')).toContainText('1 ayah practised');
  await page.waitForTimeout(300);
  expect(await count(page, 'drafts')).toBe(0);
  await expect(page.getByRole('region', { name: 'Unfinished draft' })).toHaveCount(0);
});
