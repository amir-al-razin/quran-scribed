import { expect, test, type Page } from '@playwright/test';
import { openHome } from './helpers';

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

test('Home keeps the search and every screen keeps its scroll place', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await openHome(page);
  await page.getByTestId('surah-row-60').scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  expect(await scrollY(page)).toBeGreaterThan(1000);
  const rowTop = async () => Math.round((await page.getByTestId('surah-row-60').boundingBox())!.y);
  const row = await rowTop();
  await go(page, 'Settings');
  await expect(page.getByText('Translation language')).toBeVisible();
  expect(await scrollY(page)).toBe(0);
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
  const link = page.locator('a[href$="welcome/"]');
  await link.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  const before = await scrollY(page);
  expect(before).toBeGreaterThan(500);
  await link.click();
  await expect(page).toHaveURL(/welcome/);
  await page.goBack();
  await expect(page.getByText('Translation language')).toBeAttached();
  await expect.poll(() => scrollY(page)).toBeGreaterThan(before - 60);
});

test('the mushaf download carries on after leaving Settings', async ({ page, context }) => {
  await context.route(/mushaf.*\.woff2/, async (route) => {
    await new Promise((r) => setTimeout(r, 40));
    await route.fulfill({ status: 200, contentType: 'font/woff2', body: 'x' });
  });
  await openHome(page);
  await go(page, 'Settings');
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  const label = page.getByText(/Downloading \d+ \/ 604 pages/);
  await expect(label).toBeVisible();
  const count = async () => Number((await label.textContent())!.match(/(\d+) \/ 604/)![1]);
  await go(page, 'Mushaf');
  await page.waitForTimeout(500);
  await go(page, 'Settings');
  const first = await count();
  expect(first).toBeGreaterThan(5);
  await expect.poll(count).toBeGreaterThan(first);
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(label).toBeHidden();
});

test('the offline note never moves the surah list', async ({ page }) => {
  await openHome(page);
  const note = page.getByTestId('offline-ready');
  await expect(note).toBeVisible({ timeout: 30_000 });
  const top = async () => (await page.getByTestId('surah-row-1').boundingBox())!.y;
  const before = await top();
  await expect(note).toBeHidden({ timeout: 8000 });
  expect(await top()).toBe(before);
});
