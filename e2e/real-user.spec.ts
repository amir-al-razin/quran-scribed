import { expect, test, type Page } from '@playwright/test';
import { checkLetters, hideAndWrite, openHome, startPractice, typeWordKeys } from './helpers';

const word = (letters: string) => [...letters].map((l) => `L:${l}`);
const space = (page: Page) => page.getByTestId('kb-space').dispatchEvent('pointerdown');

/** 112:1 as typed at the letters level. */
async function writeIkhlas1(page: Page, last = 'أحد') {
  const words = ['قل', 'هو', 'الله', last];
  for (const [i, w] of words.entries()) {
    if (i) await space(page);
    await typeWordKeys(page, word(w));
  }
}

test('a new ayah is read first, then hidden; reading again counts as a hint', async ({ page }) => {
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 2, readFirst: true });
  await expect(page.getByTestId('read-ayah')).toContainText('أَحَدٌ');
  await expect(page.getByTestId('switch-mode-letters')).toHaveCount(0);
  await hideAndWrite(page);
  await expect(page.getByTestId('read-ayah')).toHaveCount(0);

  await typeWordKeys(page, word('قل'));
  await page.getByTestId('look-btn').click();
  await expect(page.getByTestId('read-stage')).toContainText('counts as a hint');
  await page.goBack(); // back returns to the writing, not Home
  await expect(page.getByTestId('letters-check-results')).toHaveCount(0);
  await expect(page.getByTestId('kb-space')).toBeVisible();
  await space(page);
  await typeWordKeys(page, word('هو'));
  await space(page);
  await typeWordKeys(page, word('الله'));
  await space(page);
  await typeWordKeys(page, word('أحد'));
  await checkLetters(page);
  await expect(page.getByTestId('check-status')).toContainText('Every word right');

  await page.getByTestId('continue-to-rate-btn').click();
  await expect(page.getByTestId('read-stage')).toBeVisible(); // the next ayah is new as well
  await hideAndWrite(page);
  await typeWordKeys(page, word('الله'));
  await space(page);
  await typeWordKeys(page, word('الصمد'));
  await checkLetters(page);
  await page.getByTestId('continue-to-rate-btn').click();
  await expect(page.getByTestId('rate-summary')).toContainText('6 of 6 words right on the first try · 1 hint');
  await page.getByTestId('rate-btn-good').click();
  await expect(page.getByTestId('saved-note')).toContainText('112:1-2 comes back');

  // Practised before: straight to writing.
  await startPractice(page, { surah: 112, from: 1, to: 2, readFirst: true });
  await expect(page.getByTestId('kb-space')).toBeVisible();
  await expect(page.getByTestId('read-stage')).toHaveCount(0);
});

test('checking too early asks first, and copying the answer does not raise the score', async ({ page }) => {
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });
  await typeWordKeys(page, word('ق'));
  await page.getByTestId('kb-check').click();
  await expect(page.getByTestId('early-check-sheet')).toContainText('1 of 4 words');
  await page.getByTestId('confirm-no').click();
  await expect(page.getByTestId('kb-space')).toBeVisible();
  await checkLetters(page);
  // The unfinished word belongs to word 1, not to the last word.
  await expect(page.getByTestId('check-reason-0')).not.toContainText('Missing');
  await expect(page.getByTestId('check-reason-3')).toContainText('Missing');

  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByTestId('kb-backspace').dispatchEvent('pointerdown');
  await writeIkhlas1(page);
  await checkLetters(page);
  await expect(page.getByTestId('check-status')).toContainText('Every word right');
  await expect(page.getByTestId('first-try-note')).toContainText('0 of 4');
  await page.getByTestId('continue-to-rate-btn').click();
  await expect(page.getByTestId('rate-summary')).toContainText('0 of 4 words right on the first try');
  await expect(page.getByTestId('rate-btn-again')).toHaveClass(/is-suggested/);
});

test('correcting a mark by hand counts, and discarding asks first', async ({ page }) => {
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });
  await writeIkhlas1(page, 'احد');
  await checkLetters(page);
  await page.getByTestId('check-word-3').click();
  await page.getByTestId('mark-option-correct').click();
  await expect(page.getByTestId('first-try-note')).toHaveCount(0);
  await page.getByTestId('continue-to-rate-btn').click();
  await expect(page.getByTestId('rate-summary')).toContainText('4 of 4');

  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByTestId('discard-sheet')).toBeVisible();
  await page.getByTestId('confirm-no').click();
  await expect(page.getByTestId('rate-summary')).toBeVisible();
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('surah-search-input')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Unfinished draft' })).toHaveCount(0);
});

test('a finished portion rests, then can be removed from revision', async ({ page }) => {
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });
  await writeIkhlas1(page);
  await checkLetters(page);
  await page.getByTestId('continue-to-rate-btn').click();
  await page.getByTestId('rate-btn-good').click();
  await expect(page.getByRole('region', { name: 'Coming up' })).toContainText('112:1');
  await expect(page.getByRole('region', { name: 'Revision queue' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Progress' }).filter({ visible: true }).click();
  await page.getByTestId('remove-portion-112-1-1').click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByRole('region', { name: 'Your portions' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Progress by surah' })).toContainText('1 practised');
});

test('settings show plain credits, privacy and a way to report a problem', async ({ page }) => {
  await openHome(page);
  await page.getByRole('button', { name: 'Settings' }).filter({ visible: true }).click();
  const credits = page.getByRole('region', { name: 'Credits and sources' });
  await expect(credits).toContainText('Quran.com');
  await credits.getByText('All sources and licences').click();
  await expect(credits).toContainText('CC BY');
  expect(await credits.textContent()).not.toMatch(/MD5|owner|LICENSE|evaluation/i);
  await expect(page.getByRole('link', { name: 'Report: Report a problem' })).toHaveAttribute('href', /issues\/new/);
  await page.getByRole('link', { name: 'Read: Privacy' }).click();
  await expect(page.getByRole('heading', { name: 'Privacy', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Quran Scribe' }).click();
  await expect(page.locator('.app-shell, .onboarding').first()).toBeVisible();
});
