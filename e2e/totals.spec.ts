import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  answerAyah, ayahWords, checkLetters, completeLettersAyah, fakeAudio, openHome, openMore, startPractice,
} from './helpers';

test.use({ viewport: { width: 360, height: 740 }, locale: 'en-GB' });

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** A Wednesday. */
const NOW = new Date(2027, 2, 10, 9, 0).getTime();
const by = (page: Page, id: string) => page.getByTestId(id);
const go = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true }).first().click();
const translation = (lang: string) =>
  (JSON.parse(readFileSync(resolve(process.cwd(), `public/data/trans/${lang}/010.json`), 'utf8')) as Array<{ text: string }>)[57]!.text;

type Row = Record<string, unknown>;
const written = (id: string, at: number, more: Row = {}): Row => ({
  id, at, range: { surah: 112, from: 1, to: 1 }, input: 'letters', marks: ['correct'], hintsUsed: 0, rating: 'good', ...more,
});
const time = (day: string, ms: number): Row => ({ id: `other:${day}`, day, ms });

async function put(page: Page, rows: Record<string, Row[]>): Promise<void> {
  await page.evaluate(
    (rows) =>
      new Promise<void>((done, fail) => {
        const req = indexedDB.open('quran-scribed');
        req.onerror = () => fail(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction(Object.keys(rows), 'readwrite');
          for (const [name, list] of Object.entries(rows)) for (const r of list) tx.objectStore(name).put(r);
          tx.oncomplete = () => {
            req.result.close();
            done();
          };
          tx.onerror = () => fail(tx.error);
        };
      }),
    rows
  );
}

/** All the practice time that is saved. */
function saved(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((done, fail) => {
        const req = indexedDB.open('quran-scribed');
        req.onerror = () => fail(req.error);
        req.onsuccess = () => {
          const got = req.result.transaction('practiceTimes').objectStore('practiceTimes').getAll();
          got.onsuccess = () => {
            req.result.close();
            done((got.result as Array<{ ms: number }>).reduce((sum, t) => sum + t.ms, 0));
          };
        };
      })
  );
}

async function open(page: Page): Promise<void> {
  await page.clock.setSystemTime(NOW);
  await openHome(page);
}

test('without any practice the section is left out', async ({ page }) => {
  await open(page);
  await go(page, 'Progress');
  await expect(by(page, 'quran-map')).toBeVisible();
  await page.waitForTimeout(400);
  await expect(by(page, 'practice-totals')).toHaveCount(0);
});

test('repeats count, and time from before is not made up', async ({ page }) => {
  await open(page);
  await put(page, {
    attempts: [
      ...[1, 2, 3].map((n) => written(`w${n}`, NOW - n * MIN)),
      written('old', NOW - 9 * DAY, { range: { surah: 113, from: 1, to: 5 }, ms: 500_000 }),
      written('ordered', NOW - MIN, { input: 'words' }),
    ],
  });
  await openHome(page);
  await go(page, 'Progress');
  await expect(by(page, 'total-written')).toHaveText('8');
  await expect(by(page, 'total-time')).toHaveCount(0);

  await put(page, { practiceTimes: [time('2027-03-10', 4 * MIN)] });
  await openHome(page);
  await go(page, 'Progress');
  await expect(by(page, 'total-time')).toHaveText('4 min');
  await expect(by(page, 'total-time-note')).toHaveText('in practice, since Mar 10');
});

test('the period stays chosen, and a new week shows no zeros', async ({ page }) => {
  await open(page);
  await put(page, { attempts: [written('a', NOW - 9 * DAY)], practiceTimes: [time('2027-03-01', 90 * MIN)] });
  await openHome(page);
  await go(page, 'Progress');
  await expect(by(page, 'total-time')).toHaveText('1 h 30 min');
  await expect(by(page, 'total-time-note')).toHaveText('in practice');
  await go(page, 'This week');
  await expect(by(page, 'total-written')).toHaveCount(0);
  await expect(by(page, 'practice-totals')).toContainText('Nothing yet this week.');
  await expect(by(page, 'mercy-ayah')).toBeVisible();
  await go(page, 'Home');
  await go(page, 'Progress');
  await expect(page.getByRole('button', { name: 'This week' })).toHaveAttribute('aria-pressed', 'true');
});

test('the period is still chosen after a reload', async ({ page }) => {
  // With the real clock: a reload is not recognised under a replaced one.
  await openHome(page);
  await put(page, { attempts: [written('a', Date.now())] });
  await openHome(page);
  await go(page, 'Progress');
  await go(page, 'This week');
  await page.reload();
  await expect(page.getByRole('button', { name: 'This week' })).toHaveAttribute('aria-pressed', 'true');
});

test('the ayah comes from the data, in the chosen language, and opens the mushaf', async ({ page }) => {
  await open(page);
  await put(page, { attempts: [written('a', NOW)] });
  await openHome(page);
  await go(page, 'Progress');
  const ayah = by(page, 'mercy-ayah');
  await expect(ayah.locator('[lang=ar]')).toHaveText(ayahWords(10, 58).map((w) => w.h ?? w.u).join(' '));
  await expect(ayah.getByRole('img', { name: 'End of ayah 58' })).toBeVisible();
  await expect(ayah.locator('[lang=en]')).toHaveText(translation('en').replace(/^\(58\) /, ''));
  await go(page, 'Settings');
  await page.getByRole('button', { name: 'Bangla' }).click();
  await go(page, 'Progress');
  await expect(ayah.locator('[lang=bn]')).toHaveText(translation('bn').replace(/^\([০-৯]+\) /, ''));
  await by(page, 'mercy-ref').click();
  await expect(by(page, 'mushaf-sheet')).toHaveAttribute('aria-label', 'Mushaf page 215');
});

test('active time is counted, idle and hidden time is not', async ({ page }) => {
  await open(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });
  const wait = async (ms: number) => page.clock.setSystemTime((await page.evaluate(() => Date.now())) + ms);
  const hide = (hidden: boolean) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await wait(60_000);
  await page.keyboard.press('Shift');
  await wait(30 * MIN); // nobody there
  await page.keyboard.press('Shift');
  await wait(60_000);
  await hide(true); // saved at once
  await expect.poll(() => saved(page)).toBeGreaterThanOrEqual(2 * MIN);
  await wait(30 * MIN);
  await hide(false);
  await completeLettersAyah(page, ayahWords(112, 1));
  await checkLetters(page);
  await wait(60_000); // looking at the results
  await by(page, 'practice-home-btn').click();
  await go(page, 'Progress');
  await expect(by(page, 'total-written')).toHaveText('1');
  await expect(by(page, 'total-time')).toHaveText('3 min');
  expect(await saved(page)).toBeLessThan(4 * MIN);
});

test('listening counts while it plays', async ({ page }) => {
  await fakeAudio(page);
  await open(page);
  await startPractice(page, { surah: 112, from: 1, to: 2, readFirst: true });
  await by(page, 'listen-btn').click();
  await expect(by(page, 'listen-btn')).toHaveText('Pause');
  await page.clock.setSystemTime(NOW + 10 * MIN);
  await by(page, 'listen-btn').click();
  await expect(by(page, 'listen-btn')).toHaveText('Play');
  await page.clock.setSystemTime(NOW + 40 * MIN);
  await by(page, 'practice-home-btn').click();
  await go(page, 'Progress');
  await expect(by(page, 'total-time')).toHaveText(/^(9|10) min$/);
  await expect(by(page, 'total-written')).toHaveCount(0);
});

for (const how of ['restore-add', 'restore-replace']) {
  test(`a backup brings the time back once (${how})`, async ({ page }) => {
    await open(page);
    await put(page, { attempts: [written('a', NOW)], practiceTimes: [time('2027-03-09', 5 * MIN), time('2027-03-10', 7 * MIN)] });
    await openHome(page);
    await go(page, 'Settings');
    await openMore(page);
    const download = page.waitForEvent('download');
    await by(page, 'export-backup-btn').click();
    const path = await (await download).path();
    await by(page, 'import-backup-input').setInputFiles(path);
    await by(page, how).click();
    if (how === 'restore-replace') await by(page, 'confirm-yes').click();
    await expect(by(page, 'backup-status')).toContainText('Restored');
    expect(await saved(page)).toBe(12 * MIN);

    // A backup of an older version has no time in it.
    const old = JSON.parse(readFileSync(path, 'utf8')) as { extras: Row };
    delete old.extras.practiceTimes;
    await by(page, 'import-backup-input').setInputFiles({ name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)) });
    await by(page, 'restore-add').click();
    await expect(by(page, 'backup-confirm-dialog')).toBeHidden();
    expect(await saved(page)).toBe(12 * MIN);
  });
}

test('going on from ayah to ayah keeps one count', async ({ page }) => {
  await open(page);
  await startPractice(page, { surah: 112, from: 1, to: 2 });
  await page.clock.setSystemTime(NOW + 61_000);
  await answerAyah(page, 112, 1);
  await page.clock.setSystemTime(NOW + 150_000);
  await answerAyah(page, 112, 2);
  await go(page, 'Progress');
  await expect(by(page, 'total-written')).toHaveText('2');
  await expect(by(page, 'total-time')).toHaveText(/^(2|3) min$/);
  expect(await saved(page)).toBeLessThan((await page.evaluate(() => Date.now())) - NOW + 1000);
});
