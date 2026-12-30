import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { answerAyah, ayahWords, completeLettersAyah, openHome, openMore } from './helpers';

test.use({ viewport: { width: 360, height: 740 } });

const DAY = 86_400_000;
const NOW = new Date(2027, 2, 9, 9, 0).getTime();
const by = (page: Page, id: string) => page.getByTestId(id);

interface Row {
  id: string;
  range: { surah: number; from: number; to: number };
  [key: string]: unknown;
}

const card = (surah: number, from: number, to: number, ago: number, gap: number, stability = gap): Row => ({
  id: `${surah}:${from}-${to}`, range: { surah, from, to }, createdAt: NOW - 60 * DAY, due: NOW - ago * DAY + gap * DAY, state: 2, stability,
  stabilityFast: stability * 20, difficulty: 5, reps: 4, lapses: 0, scheduledDays: gap, learningStep: 0, lastReviewAt: NOW - ago * DAY, scheduleStatus: 'review',
});
/** Written the way 0.7.1 saved it: one attempt for each ayah, with no time. */
const written = (cards: Row[]): Row[] =>
  cards.flatMap((c) =>
    Array.from({ length: c.range.to - c.range.from + 1 }, (_, i) => ({
      id: `a-${c.id}-${i}`, at: c.lastReviewAt, range: { surah: c.range.surah, from: c.range.from + i, to: c.range.from + i },
      input: 'letters', marks: ['correct'], hintsUsed: 0, rating: 'good',
    }))
  );
const heap = (n: number) => Array.from({ length: n }, (_, i) => card(2, 6 + i * 5, 10 + i * 5, 4 + (i % 4), 3 + (i % 4), 3 + ((i * 7) % 11)));
/** A plan as 0.7.1 saved it. */
const oldPlan = { id: 'active', kind: 'surah', ranges: [{ surah: 67, from: 1, to: 30 }], perDay: 10, startedAt: NOW - 40 * DAY, paused: false, today: null };

const rows = <T = Row,>(page: Page, table: string) =>
  page.evaluate(
    (table) =>
      new Promise<T[]>((resolve) => {
        const open = indexedDB.open('quran-scribed');
        open.onsuccess = () => {
          const req = open.result.transaction(table).objectStore(table).getAll();
          req.onsuccess = () => {
            open.result.close();
            resolve(req.result as T[]);
          };
        };
      }),
    table
  );

async function openWith(page: Page, data: Record<string, object[]>): Promise<void> {
  await page.clock.setSystemTime(NOW);
  await openHome(page);
  await page.evaluate(
    (data) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('quran-scribed');
        open.onsuccess = () => {
          const tx = open.result.transaction(Object.keys(data), 'readwrite');
          for (const [table, list] of Object.entries(data)) for (const row of list) tx.objectStore(table).put(row);
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    data
  );
  await page.reload();
  await expect(by(page, 'today-plan').or(by(page, 'choose-surah')).first()).toBeVisible();
}
const planned = async (page: Page) => (await rows<Record<string, unknown>>(page, 'plans'))[0] as { minutes?: number | null; perDay: number; today: { set?: { cards: string[]; fresh: number } } | null };
const everythingFits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('a new plan takes any number of minutes, and says once what a month brings', async ({ page }) => {
  await page.clock.setSystemTime(NOW);
  await openHome(page);
  await by(page, 'home-make-plan').click();
  // Nothing is chosen for the user.
  for (const id of ['15', '30', '60', 'none', 'own']) await expect(by(page, `minutes-${id}`)).toHaveAttribute('aria-pressed', 'false');
  await by(page, 'per-day-10').click();
  await expect(by(page, 'month-ahead')).toHaveText(/^In a month: about \d+ min of revision a day$/);
  await by(page, 'minutes-own').click();
  await by(page, 'minutes-input').fill('7');
  await expect(by(page, 'month-ahead')).toHaveText(/^In a month: about \d+ min a day, more than your 7$/);
  await by(page, 'minutes-input').fill('200');
  await expect(by(page, 'month-ahead')).toHaveText(/of revision a day$/);
  expect(await everythingFits(page)).toBe(true);
  await by(page, 'minutes-input').fill('23');
  await by(page, 'save-plan').click();
  await expect(by(page, 'today-plan')).toBeVisible();
  await expect(by(page, 'ask-minutes')).toHaveCount(0);
  expect((await planned(page)).minutes).toBe(23);
  await page.reload();
  await by(page, 'open-plan').click();
  await expect(by(page, 'minutes-input')).toHaveValue('23');
  await by(page, 'minutes-none').click();
  await expect.poll(async () => (await planned(page)).minutes).toBeNull();
});

test('a plan may start without a choice, and is not asked again on Home', async ({ page }) => {
  await page.clock.setSystemTime(NOW);
  await openHome(page);
  await by(page, 'home-make-plan').click();
  await by(page, 'save-plan').click();
  await expect(by(page, 'today-start')).toBeVisible();
  await expect(by(page, 'ask-minutes')).toHaveCount(0);
  expect(await planned(page)).not.toHaveProperty('minutes');
});

test('data of 0.7.1 opens as it was, and the question comes once', async ({ page }) => {
  const cards = heap(20);
  await openWith(page, { cards, attempts: written(cards), plans: [oldPlan] });
  // As before: 100 ayahs due are more than 80, so there is nothing new, and all of it is listed.
  await expect(by(page, 'today-revision-only')).toContainText('100 ayahs to revise. With more than 80');
  await expect(by(page, 'today-revision')).toContainText('and 17 more');
  await expect(by(page, 'ask-minutes')).toContainText('Daily revision time?');
  expect(await rows(page, 'cards')).toEqual(expect.arrayContaining(cards));
  expect(await rows(page, 'attempts')).toHaveLength(100);
  expect(await rows(page, 'plans')).toEqual([oldPlan]);

  await by(page, 'ask-minutes-later').click();
  await expect(by(page, 'ask-minutes')).toHaveCount(0);
  await page.reload();
  await expect(by(page, 'today-revision-only')).toBeVisible();
  await expect(by(page, 'ask-minutes')).toHaveCount(0);

  await by(page, 'open-plan').click();
  await by(page, 'minutes-30').click();
  await expect(by(page, 'minutes-30')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(by(page, 'today-minutes')).toHaveText(/^about (25|30) min$/);
  await expect(by(page, 'today-revision')).not.toContainText('17 more');
  await expect(by(page, 'today-revision-only')).toHaveText('New ayahs wait today. Learn new ones too');
  expect(await rows(page, 'cards')).toHaveLength(20);
  await by(page, 'learn-anyway').click();
  await expect(by(page, 'today-new')).toContainText('Al-Mulk, ayahs 1-5');
  await expect(by(page, 'today-revision-only')).toHaveCount(0);
});

test('a heavy day: what waits is not called due, and doing the day moves nothing', async ({ page }) => {
  const short = [card(112, 1, 4, 5, 2), card(113, 1, 5, 5, 2.5), card(114, 1, 6, 5, 3)];
  await openWith(page, { cards: short, attempts: written(short), plans: [{ ...oldPlan, perDay: 3, minutes: 1 }] });
  await expect(by(page, 'today-start')).toBeVisible();
  await expect.poll(async () => (await planned(page)).today?.set?.cards).toHaveLength(1);
  const { set } = (await planned(page)).today!;
  expect(set!.fresh).toBe(0);
  const [surah, from, to] = set!.cards[0]!.split(/[:-]/).map(Number) as [number, number, number];
  await expect(by(page, 'today-revision')).not.toContainText('more');
  await page.locator('.bottom-nav').getByRole('button', { name: 'Progress' }).click();
  await expect(page.locator('.mobile-topbar')).toContainText('1 due');
  await page.locator('.bottom-nav').getByRole('button', { name: 'Home' }).click();

  await by(page, 'today-start').click();
  await completeLettersAyah(page, Array.from({ length: to - from + 1 }, (_, i) => ayahWords(surah, from + i)).flat());
  await by(page, 'kb-check').click();
  await by(page, 'check-next-btn').click();
  await expect(by(page, 'today-done')).toBeVisible();
  expect((await planned(page)).today!.set).toEqual(set);
  // The time of writing is kept with each ayah.
  const mine = (await rows<Row & { at: number; ms?: number }>(page, 'attempts')).filter((a) => a.at >= NOW);
  expect(mine).toHaveLength(to - from + 1);
  for (const a of mine) expect(a.ms).toBeGreaterThan(0);

  await by(page, 'revise-more').click();
  await expect(by(page, 'today-revision')).toBeVisible();
  await expect(by(page, 'today-start')).toBeVisible();
});

test('neighbours that are well known are written as one, and each keeps its own card', async ({ page }) => {
  const cards = [card(112, 1, 2, 12, 12), card(112, 3, 4, 12, 12)];
  await openWith(page, { cards, attempts: written(cards), plans: [{ ...oldPlan, minutes: 30 }] });
  await expect(by(page, 'today-revision')).toContainText('Al-Ikhlas, ayahs 1-4');
  await by(page, 'today-start').click();
  await expect(by(page, 'together-head')).toContainText('Write ayahs 1-4');
  // The last ayah is not known any more.
  await completeLettersAyah(page, [1, 2, 3].flatMap((a) => ayahWords(112, a)));
  await by(page, 'kb-space').dispatchEvent('pointerdown');
  await completeLettersAyah(page, ayahWords(112, 4).slice(0, 1));
  await by(page, 'kb-check').click();
  await page.getByRole('button', { name: 'Check now' }).click();
  await expect(by(page, 'closing-line')).toBeVisible();
  const saved = (await rows<Row & { due: number }>(page, 'cards')).sort((a, b) => a.range.from - b.range.from);
  expect(saved.map((c) => c.id)).toEqual(['112:1-2', '112:3-4']);
  expect(saved[0]!.due).toBeGreaterThan(NOW + 7 * DAY);
  expect(saved[1]!.due).toBeLessThan(NOW + 2 * DAY);
});

test('the choice goes into a backup and comes back, and an old backup still opens', async ({ page }) => {
  const cards = heap(4);
  await openWith(page, { cards, attempts: written(cards), plans: [{ ...oldPlan, minutes: 25 }] });
  await page.locator('.bottom-nav').getByRole('button', { name: 'Settings' }).click();
  await openMore(page);
  const [download] = await Promise.all([page.waitForEvent('download'), by(page, 'export-backup-btn').click()]);
  const file = JSON.parse(readFileSync((await download.path())!, 'utf8'));
  expect(file.extras.plan.minutes).toBe(25);
  const restore = async (json: object) => {
    await by(page, 'import-backup-input').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(json)) });
    await page.getByRole('button', { name: 'Replace what is here' }).click();
    await by(page, 'replace-sheet').getByRole('button', { name: 'Replace', exact: true }).click();
    await expect(page.getByText(/^Restored /)).toBeVisible();
  };
  await restore({ ...file, extras: { ...file.extras, plan: oldPlan } });
  await expect.poll(async () => 'minutes' in (await planned(page))).toBe(false);
  await restore(file);
  await expect.poll(async () => (await planned(page)).minutes).toBe(25);
});

test('with Bangla translations the new lines are English, like the rest of the screen', async ({ page }) => {
  const cards = heap(20);
  await openWith(page, {
    cards, attempts: written(cards), plans: [{ ...oldPlan, minutes: 30 }],
    settings: [{ id: 'app', cueLang: 'bn', hasCompletedOnboarding: true, hasCompletedOnboardingV2: true }],
  });
  await expect(by(page, 'today-minutes')).toHaveText(/^about \d+ min$/);
  await expect(by(page, 'today-revision-only')).toContainText('New ayahs wait today. Learn new ones too');
  await by(page, 'open-plan').click();
  await expect(by(page, 'month-ahead')).toContainText('In a month: about');
  await expect(page.getByRole('dialog')).toContainText('Minutes of revision a day');
  expect(await page.locator('body').innerText()).not.toMatch(/[\u0980-\u09ff]/);
  expect(await everythingFits(page)).toBe(true);
});

test('a new ayah is timed while it is written', async ({ page }) => {
  await openWith(page, { plans: [{ ...oldPlan, perDay: 1, minutes: 30, ranges: [{ surah: 112, from: 1, to: 1 }] }] });
  await by(page, 'today-start').click();
  await by(page, 'hide-and-write-btn').click();
  await answerAyah(page, 112, 1);
  await expect(by(page, 'today-done')).toBeVisible();
  const [attempt] = await rows<Row & { ms: number }>(page, 'attempts');
  expect(attempt!.ms).toBeGreaterThan(0);
  expect(attempt!.ms).toBeLessThan(60_000);
});
