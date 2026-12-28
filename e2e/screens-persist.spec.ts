import { expect, test, type Page } from '@playwright/test';
import { openHome, openMore, openSurahList } from './helpers';

const go = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true }).first().click();
const scrollY = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

test('the mushaf keeps its page and cover when you leave and return, and its page after reopening', async ({ page }) => {
  await openHome(page);
  await go(page, 'Mushaf');
  await page.getByLabel('Page number').fill('255');
  await page.getByRole('button', { name: 'Cover page for recall' }).click();
  await go(page, 'Settings');
  await go(page, 'Mushaf');
  await expect(page.getByLabel('Page number')).toHaveValue('255');
  await expect(page.getByTestId('mushaf-meta')).toContainText('Page 255');
  await expect(page.getByRole('button', { name: 'Uncover page' })).toBeVisible();

  await openHome(page); // a fresh start opens Home, uncovered, on the last page read
  await go(page, 'Mushaf');
  await expect(page.getByLabel('Page number')).toHaveValue('255');
  await expect(page.getByRole('button', { name: 'Cover page for recall' })).toBeVisible();
});

test('the surah list keeps the search and every screen keeps its scroll place', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await openHome(page);
  await openSurahList(page);
  await page.getByTestId('surah-row-60').scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  expect(await scrollY(page)).toBeGreaterThan(1000);
  const rowTop = async () => Math.round((await page.getByTestId('surah-row-60').boundingBox())!.y);
  const row = await rowTop();
  await go(page, 'Settings');
  await expect(page.getByText('Translation language')).toBeVisible();
  expect(await scrollY(page)).toBe(0);
  await openMore(page);
  await page.evaluate(() => window.scrollTo(0, 500));
  await page.waitForTimeout(200);
  await go(page, 'Home');
  await page.waitForTimeout(500);
  expect(Math.abs((await rowTop()) - row)).toBeLessThanOrEqual(2);
  await go(page, 'Settings');
  await expect.poll(() => scrollY(page)).toBe(500);

  await go(page, 'Home');
  await page.getByTestId('surah-search-input').fill('Yusuf');
  await go(page, 'Progress');
  await go(page, 'Home');
  await expect(page.getByTestId('surah-search-input')).toHaveValue('Yusuf');
  await expect(page.getByTestId('surah-row-12')).toBeVisible();
});

test('Back from the About page returns to the same place in Settings', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await openHome(page);
  await go(page, 'Settings');
  await openMore(page);
  const link = page.locator('a[href$="welcome/"]');
  await link.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  const before = await scrollY(page);
  expect(before).toBeGreaterThan(500);
  await link.click();
  await expect(page).toHaveURL(/welcome/);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'More', exact: true })).toBeAttached();
  await expect.poll(() => scrollY(page)).toBeGreaterThan(before - 60);
});

test('the mushaf download carries on after leaving Settings', async ({ page, context }) => {
  // The test hands out the pages, so nothing here depends on how fast the machine is.
  let allowed = 60;
  let served = 0;
  await context.route(/hafs\/v1\/woff2\/p\d+\.woff2/, async (route) => {
    while (served >= allowed) await new Promise((r) => setTimeout(r, 20));
    served += 1;
    await route.fulfill({ status: 200, contentType: 'font/woff2', body: 'x' }).catch(() => {});
  });
  await openHome(page);
  await go(page, 'Settings');
  await openMore(page);
  await page.getByTestId('offline-btn').click();
  const label = page.getByText(/^Saving, \d+%/);
  const percent = async () => Number((await label.textContent())!.match(/(\d+)%/)![1]);
  await expect.poll(percent).toBeGreaterThan(5);
  expect(await percent()).toBeLessThan(15);
  await go(page, 'Mushaf');
  allowed = 300;
  await expect.poll(() => served, { timeout: 30_000 }).toBe(300);
  await go(page, 'Settings');
  await expect.poll(percent).toBeGreaterThan(40);
  await expect(page.getByTestId('offline-btn')).toHaveText('Stop');
  await page.getByTestId('offline-btn').click();
  allowed = Infinity;
  await expect(label).toBeHidden();
  await expect(page.getByTestId('offline-btn')).toHaveText('Save');
});

test('the offline note never moves the screen', async ({ page }) => {
  await openHome(page);
  const note = page.getByTestId('offline-ready');
  await expect(note).toBeVisible({ timeout: 30_000 });
  const top = async () => (await page.getByTestId('choose-surah').boundingBox())!.y;
  const before = await top();
  await expect(note).toBeHidden({ timeout: 8000 });
  expect(await top()).toBe(before);
});
