import { expect, test, type Page } from '@playwright/test';
import { drawStroke, openHome, startPractice, typeWordKeys } from './helpers';

const pressed = (page: Page, id: string) =>
  expect(page.getByTestId(`switch-mode-${id}`)).toHaveAttribute('aria-pressed', 'true');

/** Marks the open practice screen; the mark is lost if the screen restarts. */
const tag = (page: Page) =>
  page.locator('.practice-topbar').evaluate((el) => el.setAttribute('data-kept', '1'));
const kept = async (page: Page) => {
  await page.waitForTimeout(600);
  await expect(page.locator('.practice-topbar')).toHaveAttribute('data-kept', '1');
};
const declineAuto = async (page: Page) => {
  const later = page.getByTestId('decline-auto-check');
  if (await later.isVisible().catch(() => false)) await later.click();
};

test('one tap switches the way of writing in resumed work and keeps what was typed', async ({ page }) => {
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });
  await typeWordKeys(page, ['L:ق']);
  await page.goBack();
  await expect(page.getByRole('region', { name: 'Unfinished draft' })).toBeVisible();
  await page.reload(); // like closing the app and opening it again
  await page.getByRole('region', { name: 'Unfinished draft' }).getByRole('button', { name: 'Resume' }).click();
  await typeWordKeys(page, ['L:ل']);
  await tag(page);

  await page.getByTestId('switch-mode-canvas').click();
  await kept(page);
  await pressed(page, 'canvas');
  await declineAuto(page);
  await page.getByTestId('switch-mode-paper').click();
  await kept(page);
  await pressed(page, 'paper');
  await page.getByTestId('switch-mode-letters').click();
  await kept(page);
  await pressed(page, 'letters');
  await expect(page.getByTestId('compose-word-0')).toContainText('قل');
});

test('the next ayah keeps the chosen way of writing', async ({ page }) => {
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 2, method: 'canvas', autoCheck: 'decline' });
  await drawStroke(page);
  await page.getByTestId('check-writing-btn').click();
  await page.getByTestId('decline-auto-check').click();
  await page.getByRole('button', { name: /^Rest are correct/ }).click();
  await page.getByRole('button', { name: /^Next/ }).click();
  await expect(page.locator('.practice-topbar')).toContainText('2/2');
  await pressed(page, 'canvas');
});

test('the Practise tab opens unfinished work instead of starting it again', async ({ page }) => {
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });
  await typeWordKeys(page, ['L:ق', 'L:ل']);
  await page.goBack();
  await expect(page.getByRole('region', { name: 'Unfinished draft' })).toBeVisible();
  await page.getByRole('button', { name: 'Practise', exact: true }).filter({ visible: true }).first().click();
  await expect(page.getByTestId('compose-word-0')).toContainText('قل');
});
