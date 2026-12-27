import { expect, test, type Page } from '@playwright/test';
import { openHome, startPractice, typeWordKeys, checkLetters, toWriting } from './helpers';

test.describe.configure({ timeout: 120_000 });

async function goTab(page: Page, label: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 1280;
  const root = width >= 900 ? page.locator('.sidebar') : page.locator('.bottom-nav');
  await root.getByRole('button', { name: label }).click();
}

test('fresh install onboarding shows only English translation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?fresh-onboarding=1');
  await expect(page.getByTestId('onboarding-flow')).toBeVisible();
  await expect(page.locator('.cue-line-en')).toBeVisible();
  await expect(page.locator('.cue-line-bn')).toHaveCount(0);
  const text = await page.getByTestId('onboarding-flow').textContent();
  expect(text ?? '').not.toMatch(/[\u0980-\u09FF]/);
});

test('fresh Home on 360x740 explains the app, peeks surah list, hides 0 due, and aligns rows with search', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openHome(page);

  await expect(page.getByTestId('home-intro')).toBeVisible();
  await expect(page.getByTestId('home-start-112')).toBeVisible();
  await expect(page.getByText('Choose a surah to memorise')).toBeVisible();
  await expect(page.getByText('0 due')).toHaveCount(0);
  await expect(page.getByText('Local only')).toHaveCount(0);

  // Al-Fatihah must not be preselected
  await expect(page.getByTestId('surah-row-1')).not.toHaveClass(/is-selected/);

  // Real preview rendered with Arabic from 112:1 and letter keys
  await expect(page.locator('.home-preview-word').first()).toBeVisible();
  await expect(page.locator('.home-preview-key').first()).toBeVisible();

  const metrics = await page.evaluate(() => {
    const search = document.querySelector('[data-testid="surah-search-input"]')!.getBoundingClientRect();
    const row1 = document.querySelector('[data-testid="surah-row-1"]')!.getBoundingClientRect();
    const startBtn = document.querySelector('[data-testid="home-start-112"]')!.getBoundingClientRect();
    return {
      searchLeft: Math.round(search.left),
      searchRight: Math.round(search.right),
      rowLeft: Math.round(row1.left),
      rowRight: Math.round(row1.right),
      rowTop: Math.round(row1.top),
      startBottom: Math.round(startBtn.bottom),
      bottomNavTop: Math.round(document.querySelector('.bottom-nav')!.getBoundingClientRect().top),
    };
  });

  // Surah rows share the same left and right margins as the search box.
  expect(Math.abs(metrics.rowLeft - metrics.searchLeft)).toBeLessThanOrEqual(1);
  expect(Math.abs(metrics.rowRight - metrics.searchRight)).toBeLessThanOrEqual(1);
  // CTA and top of surah list are visible above the bottom nav without scrolling.
  expect(metrics.startBottom).toBeLessThan(metrics.bottomNavTop);
  expect(metrics.rowTop).toBeLessThan(metrics.bottomNavTop);
});

test('Settings has only English and Bangla; switching to Bangla shows only Bangla in practice', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page);

  await goTab(page, 'Settings');
  const langGroup = page.getByRole('radiogroup', { name: 'Translation language' });
  await expect(langGroup.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
  await expect(langGroup.getByRole('button', { name: 'Bangla' })).toHaveAttribute('aria-pressed', 'false');
  await expect(langGroup.getByRole('button', { name: 'Both' })).toHaveCount(0);

  await langGroup.getByRole('button', { name: 'Bangla' }).click();
  await expect(langGroup.getByRole('button', { name: 'Bangla' })).toHaveAttribute('aria-pressed', 'true');

  await goTab(page, 'Home');
  await page.getByTestId('home-start-112').click();
  await expect(page.locator('.read-translation')).toHaveAttribute('lang', 'bn');
  await toWriting(page);
  await expect(page.getByTestId('letters-stage')).toBeVisible();
  await expect(page.locator('.cue-line-bn')).toBeVisible();
  await expect(page.locator('.cue-line-en')).toHaveCount(0);
  // Keyboard aria labels follow Bangla when Bangla is selected.
  const firstKeyAria = await page.locator('[data-key-kind="letter"]').first().getAttribute('aria-label');
  expect(firstKeyAria ?? '').toMatch(/[\u0980-\u09FF]/);
});

test('saved cueLang both migrates to en without losing practice history or draft', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page);

  // Seed a legacy settings row with cueLang: 'both', a card, and a draft.
  await page.evaluate(async () => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('quran-scribed');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(['settings', 'cards', 'drafts'], 'readwrite');
        tx.objectStore('settings').put({
          id: 'app',
          cueLang: 'both',
          theme: 'light',
          hasCompletedOnboarding: true,
        });
        tx.objectStore('cards').put({
          id: 'card-112-1',
          range: { surah: 112, from: 1, to: 1 },
          due: Date.now() - 1000,
          stabilityFast: 1,
          stabilitySlow: 1,
          difficulty: 5,
          reps: 1,
          lapses: 0,
          state: 2,
          learningStep: 0,
          lastReviewAt: Date.now() - 86_400_000,
          scheduleStatus: 'review',
          maxGapDays: 30,
          createdAt: Date.now() - 86_400_000,
        });
        tx.objectStore('drafts').put({
          id: 'active',
          updatedAt: Date.now(),
          mode: 'practice',
          range: { surah: 112, from: 2, to: 2 },
          currentIndex: 0,
          stage: 'write',
          items: [
            {
              ayah: 2,
              hintsUsed: 0,
              inputType: 'letters',
              ink: null,
              typedWords: [{ keys: ['L:ا'] }],
              activeWord: 0,
              activePart: 0,
              guidedWrongWords: [],
              results: [],
            },
          ],
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });
  });

  await page.reload();
  // Returning user: no intro, draft and due card preserved.
  await expect(page.getByTestId('home-intro')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Unfinished draft' })).toContainText('112:2');
  await expect(page.getByRole('region', { name: 'Revision queue' })).toContainText('1 portion due');
  await expect(page.getByTestId('home-progress-line')).toBeVisible();

  await goTab(page, 'Settings');
  const langGroup = page.getByRole('radiogroup', { name: 'Translation language' });
  await expect(langGroup.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
  await expect(langGroup.getByRole('button', { name: 'Bangla' })).toHaveAttribute('aria-pressed', 'false');
});

test('practice labels, no em dashes, and balanced 2:255 keyboard on 360x740', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openHome(page);
  await startPractice(page, { surah: 2, from: 255, to: 255 });

  // Hint button is labelled in words.
  await expect(page.getByTestId('hint-btn')).toContainText('Hint');

  // Keyboard rows are balanced with no lone orphan key and keys >= 44px.
  const kbStats = await page.evaluate(() => {
    const keys = Array.from(document.querySelectorAll('[data-key-kind="letter"]'));
    const rects = keys.map((k) => k.getBoundingClientRect());
    const rows = new Map<number, number>();
    for (const r of rects) {
      const y = Math.round(r.top / 10) * 10;
      rows.set(y, (rows.get(y) ?? 0) + 1);
    }
    return {
      total: keys.length,
      rowCounts: Array.from(rows.values()),
      minW: Math.min(...rects.map((r) => r.width)),
      minH: Math.min(...rects.map((r) => r.height)),
    };
  });
  expect(kbStats.minW).toBeGreaterThanOrEqual(43.5);
  expect(kbStats.minH).toBeGreaterThanOrEqual(44);
  for (const rc of kbStats.rowCounts) {
    expect(rc, `2:255 row count ${JSON.stringify(kbStats.rowCounts)}`).toBeGreaterThanOrEqual(2);
  }

  // Practice options contain no em dash.
  await page.getByTestId('practice-options-btn').click();
  const sheetText = await page.getByTestId('practice-options-sheet').textContent();
  expect(sheetText ?? '').not.toContain('\u2014');
  await page.keyboard.press('Escape');

  // Check result button explains what happens next (on a single ayah 112:1).
  await page.getByRole('button', { name: 'Back to home' }).click();
  await startPractice(page, { surah: 112, from: 1, to: 1 });
  await typeWordKeys(page, ['L:ق', 'L:ل']);
  await checkLetters(page);
  await expect(page.getByTestId('continue-to-rate-btn')).toContainText('Finish');
});
