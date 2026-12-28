import { expect, test, type Page } from '@playwright/test';
import {
  ayahWords,
  checkLetters,
  completeLettersAyah,
  fakeAudio,
  hideAndWrite,
  openHome,
  sound,
  startPractice,
} from './helpers';

test.use({ viewport: { width: 360, height: 740 } });

const listen = (page: Page) => page.getByTestId('listen-btn');
const go = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true }).first().click();
const cached = (page: Page) =>
  page.evaluate(async () => (await (await caches.open('quran-scribe-recitation')).keys()).map((r) => r.url));

test('listening while reading: nothing before Play, pause, and silence when the ayah is hidden', async ({ page }) => {
  const audio = await fakeAudio(page);
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 2, readFirst: true });
  await page.waitForTimeout(400);
  expect(audio.asked).toEqual([]);

  await listen(page).click();
  await expect(listen(page)).toHaveText('Pause');
  expect((await sound(page)).playing).toBe(true);
  expect(audio.asked).toEqual(['112001']);
  // Nothing about the user or the page goes along.
  const headers = await audio.requests[0]!.allHeaders();
  expect(headers.referer).toBeUndefined();
  expect(headers.cookie).toBeUndefined();

  await listen(page).click();
  await expect(listen(page)).toHaveText('Play');
  expect((await sound(page)).playing).toBe(false);
  await listen(page).click();
  await expect(listen(page)).toHaveText('Pause');

  await hideAndWrite(page);
  expect((await sound(page)).playing).toBe(false);
  await expect(page.getByTestId('ayah-player')).toHaveCount(0); // it would give the answer away

  // After a check the ayah is shown, so it can be heard; the saved file needs no second download.
  await completeLettersAyah(page, ayahWords(112, 1));
  await checkLetters(page);
  await listen(page).click();
  await expect(listen(page)).toHaveText('Pause');
  expect(audio.asked).toEqual(['112001']);
  await page.getByTestId('check-next-btn').click(); // the next ayah is another sound
  await expect(listen(page)).toHaveText('Listen');
  expect(await sound(page)).toMatchObject({ playing: false, elements: 1 });

  await listen(page).click();
  await expect(listen(page)).toHaveText('Pause');
  await page.getByTestId('practice-home-btn').click();
  await expect(page.getByTestId('choose-surah')).toBeVisible();
  expect((await sound(page)).playing).toBe(false);
});

test('looking again while writing offers the sound and still counts as a hint', async ({ page }) => {
  await fakeAudio(page);
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });
  await expect(listen(page)).toHaveCount(0);
  await page.locator('.kb-key').first().dispatchEvent('pointerdown');
  await page.getByTestId('look-btn').click();
  await expect(page.getByTestId('read-stage')).toContainText('Looking counts as a hint');
  await expect(listen(page)).toBeVisible();
});

test('repeat, speed and reciter work and are remembered', async ({ page }) => {
  const audio = await fakeAudio(page, 0.7);
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1, readFirst: true });
  const repeat = page.getByTestId('player-repeat');
  await repeat.click();
  await listen(page).click();
  for (const turn of ['1 of 3', '2 of 3', '3 of 3']) await expect(repeat).toHaveText(turn);
  await expect(listen(page)).toHaveText('Listen');
  expect(audio.asked).toEqual(['112001']);

  await repeat.click();
  await repeat.click();
  await expect(repeat).toHaveText('∞');
  await page.getByTestId('player-speed').click();
  await listen(page).click();
  await expect(listen(page)).toHaveText('Pause');
  expect((await sound(page)).rate).toBe(0.75);
  await page.waitForTimeout(2500);
  await expect(listen(page)).toHaveText('Pause'); // until stopped

  await page.getByTestId('player-reciter').click();
  const sheet = page.getByTestId('reciter-sheet');
  await expect(sheet.getByRole('radiogroup', { name: 'Reciter' }).getByRole('button')).toHaveCount(4);
  await expect(sheet).toContainText('Quran Foundation');
  await page.getByTestId('reciter-afasy').click();
  await expect.poll(() => audio.requests.at(-1)!.url()).toBe('https://verses.quran.com/Alafasy/mp3/112001.mp3');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('player-reciter')).toHaveText('Al-Afasy');

  await page.getByTestId('practice-home-btn').click();
  await go(page, 'Settings');
  const row = page.getByRole('region', { name: 'Listening and reading' });
  await expect(row).toContainText('Mishari Rashid Al-Afasy');
  await page.getByTestId('settings-reciter-btn').click();
  await page.getByTestId('reciter-minshawi').click();
  await page.keyboard.press('Escape');
  await expect(row).toContainText('Mohamed Siddiq Al-Minshawi');

  // The player keeps all three choices, also after the app was closed.
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1, readFirst: true });
  await expect(page.getByTestId('player-repeat')).toHaveText('∞');
  await expect(page.getByTestId('player-speed')).toContainText('0.75');
  await expect(page.getByTestId('player-reciter')).toHaveText('Al-Minshawi');
});

test('offline and failed loading say so, and Retry works', async ({ page, context }) => {
  const audio = await fakeAudio(page);
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 2, readFirst: true });
  await context.setOffline(true);
  await listen(page).click();
  const message = page.getByTestId('player-message');
  await expect(message).toContainText('You need internet to listen.');
  await page.getByTestId('player-retry').click();
  await expect(message).toContainText('You need internet to listen.');
  await context.setOffline(false);
  await page.getByTestId('player-retry').click();
  await expect(listen(page)).toHaveText('Pause');
  await expect(message).toHaveCount(0);

  // Played a moment ago: it replays with no connection.
  await listen(page).click();
  await context.setOffline(true);
  await hideAndWrite(page);
  await page.getByTestId('look-btn').click();
  await listen(page).click();
  await expect(listen(page)).toHaveText('Pause');
  await context.setOffline(false);

  audio.fail = true;
  await page.getByTestId('player-reciter').click();
  await page.getByTestId('reciter-afasy').click();
  await page.keyboard.press('Escape');
  await expect(message).toContainText('could not be loaded');
  audio.fail = false;
  audio.delayMs = 600;
  await page.getByTestId('player-retry').click();
  await expect(listen(page)).toHaveText('Loading');
  await expect(listen(page)).toHaveText('Pause');
});

test('leaving while it loads never starts the sound later', async ({ page }) => {
  const audio = await fakeAudio(page);
  audio.delayMs = 700;
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1, readFirst: true });
  await listen(page).click();
  await expect(listen(page)).toHaveText('Loading');
  await hideAndWrite(page);
  await page.waitForTimeout(1200);
  expect((await sound(page)).playing).toBe(false);
});

test('a played recording is deleted within a week, when the app opens', async ({ page }) => {
  await fakeAudio(page);
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1, readFirst: true });
  await listen(page).click();
  await expect(listen(page)).toHaveText('Pause');
  await expect.poll(async () => (await cached(page)).length).toBe(1);
  await page.clock.setSystemTime(Date.now() + 5 * 86_400_000);
  await openHome(page);
  await page.waitForTimeout(500);
  expect(await cached(page)).toHaveLength(1);
  await page.clock.setSystemTime(Date.now() + 6.5 * 86_400_000);
  await openHome(page);
  await expect.poll(async () => (await cached(page)).length).toBe(0);
});

test('mushaf: listen from a chosen ayah to the end of the page, with the playing ayah marked', async ({ page }) => {
  const audio = await fakeAudio(page, 0.8);
  await openHome(page);
  await go(page, 'Mushaf');
  await page.getByLabel('Page number').fill('604');
  await expect(page.getByTestId('mushaf-sheet')).toHaveAttribute('data-font-ready', 'true');
  const word = (ayah: string) => page.locator(`[data-ayah="${ayah}"]`).first();
  const marked = () =>
    page.evaluate(() => [...new Set([...document.querySelectorAll<HTMLElement>('.is-marked')].map((e) => e.dataset.ayah))]);
  const widths = () => page.evaluate(() => [...document.querySelectorAll('.mushaf-word')].map((e) => Math.round(e.getBoundingClientRect().width * 10)));
  const before = await widths();
  expect(audio.asked).toEqual([]);

  await word('114:4').click();
  await expect(page.getByTestId('mushaf-selected')).toContainText('114:4');
  await expect(page.getByTestId('mushaf-selected').getByRole('button', { name: 'Practise' })).toBeVisible();
  await page.getByTestId('mushaf-listen-ayah').click();
  for (const ayah of ['114:4', '114:5', '114:6']) await expect.poll(marked, { intervals: [50] }).toEqual([ayah]);
  expect(await widths()).toEqual(before);
  await expect(page.getByTestId('mushaf-player')).toHaveCount(0, { timeout: 5000 });
  expect(await marked()).toEqual([]);
  expect(audio.asked).toEqual(['114004', '114005', '114006']);

  // The whole page, loading no more than two ahead; tapping a word meanwhile only offers a choice.
  audio.seconds = 30;
  await page.getByTestId('mushaf-listen-page').click();
  await expect(listen(page)).toHaveText('Pause');
  await expect.poll(() => audio.asked.slice(3)).toEqual(['112001', '112002', '112003']);
  await word('113:2').click();
  await expect(page.getByTestId('mushaf-selected')).toContainText('113:2');
  expect(await marked()).toEqual(['112:1']);
  expect((await sound(page)).playing).toBe(true);
  await word('113:2').click();
  await expect(page.getByTestId('mushaf-player')).toBeVisible();

  await page.getByRole('button', { name: 'Previous page' }).click();
  await expect(page.getByTestId('mushaf-player')).toHaveCount(0);
  expect((await sound(page)).playing).toBe(false);

  await page.getByTestId('mushaf-listen-page').click();
  await expect(listen(page)).toHaveText('Pause');
  await go(page, 'Home');
  expect((await sound(page)).playing).toBe(false);

  await go(page, 'Mushaf');
  await page.locator('.mushaf-word').first().click();
  await page.getByTestId('mushaf-selected').getByRole('button', { name: 'Practise' }).click();
  await expect(page.locator('.practice-topbar')).toBeVisible();
});

test('controls are big enough for a finger and fit a small phone', async ({ page }) => {
  await fakeAudio(page);
  await openHome(page);
  await startPractice(page, { surah: 2, from: 255, to: 255, readFirst: true });
  for (const el of await page.locator('.ayah-player button').all()) {
    const box = (await el.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
  }
});

test('the privacy page says plainly what Play does', async ({ page }) => {
  await page.goto('/privacy/index.html');
  await expect(page.locator('main')).toContainText('When you press Play, your device fetches the recitation from Quran.com');
  await expect(page.locator('main')).toContainText('see your IP address');
});
