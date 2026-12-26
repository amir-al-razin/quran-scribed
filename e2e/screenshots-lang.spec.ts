import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openHome, startPractice, typeWordKeys } from './helpers';

const OUT_DIR = resolve(process.cwd(), 'docs/screenshots/v2/lang');
mkdirSync(OUT_DIR, { recursive: true });

const VIEWPORTS = [
  { name: '360x740', width: 360, height: 740 },
  { name: '390x844', width: 390, height: 844 },
  { name: '1440x900', width: 1440, height: 900 },
] as const;

const THEMES = ['light', 'dark'] as const;

test.describe.configure({ timeout: 180_000 });

async function goTab(page: Page, label: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 1280;
  const root = width >= 900 ? page.locator('.sidebar') : page.locator('.bottom-nav');
  await root.getByRole('button', { name: label }).click();
}

async function setThemeAndLang(
  page: Page,
  theme: 'light' | 'dark',
  lang: 'English' | 'Bangla' = 'English'
): Promise<void> {
  await goTab(page, 'Settings');
  await page.getByRole('button', { name: theme === 'light' ? 'Light' : 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  const langGroup = page.getByRole('radiogroup', { name: 'Translation language' });
  await langGroup.getByRole('button', { name: lang, exact: true }).click();
  await expect(langGroup.getByRole('button', { name: lang, exact: true })).toHaveAttribute('aria-pressed', 'true');
  await goTab(page, 'Home');
  await expect(page.getByTestId('surah-search-input')).toBeVisible();
}

async function shot(page: Page, name: string, vp: string, theme: string): Promise<void> {
  await page.screenshot({ path: `${OUT_DIR}/${name}-${vp}-${theme}.png`, fullPage: false });
}

for (const vp of VIEWPORTS) {
  for (const theme of THEMES) {
    test(`lang screenshots ${vp.name} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      // First run (onboarding) in light mode or per theme
      if (theme === 'light') {
        await page.goto('/?fresh-onboarding=1');
        await expect(page.getByTestId('onboarding-flow')).toBeVisible();
        await page.waitForTimeout(200);
        await shot(page, 'first-run', vp.name, theme);
        await page.getByTestId('onboarding-skip').click();
        await expect(page.getByTestId('surah-search-input')).toBeVisible();
      } else {
        await openHome(page);
      }

      await setThemeAndLang(page, theme, 'English');
      await page.waitForTimeout(200);
      await shot(page, 'home-new', vp.name, theme);

      // Settings screenshot
      await goTab(page, 'Settings');
      await expect(page.getByRole('radiogroup', { name: 'Translation language' })).toBeVisible();
      await shot(page, 'settings', vp.name, theme);
      await goTab(page, 'Home');

      // Practice 112:1 (English)
      await startPractice(page, { surah: 112, from: 1, to: 1 });
      await expect(page.getByTestId('letters-stage')).toBeVisible();
      await page.waitForTimeout(200);
      await shot(page, 'practice-112-en', vp.name, theme);

      // Result 112:1 (English, 3 right + 1 wrong)
      await typeWordKeys(page, ['L:ق', 'L:ل']);
      await page.getByTestId('kb-space').dispatchEvent('pointerdown');
      await typeWordKeys(page, ['L:ه', 'L:و']);
      await page.getByTestId('kb-space').dispatchEvent('pointerdown');
      await typeWordKeys(page, ['L:ا', 'L:ل', 'L:ل', 'L:ه']);
      await page.getByTestId('kb-space').dispatchEvent('pointerdown');
      await typeWordKeys(page, ['L:أ', 'L:د']);
      await page.getByTestId('kb-check').click();
      await expect(page.getByTestId('letters-check-results')).toBeVisible();
      await shot(page, 'result-112-en', vp.name, theme);

      // Practice 2:255 (balanced keyboard + empty answer line)
      await page.getByRole('button', { name: 'Back to home' }).click();
      await startPractice(page, { surah: 2, from: 255, to: 255 });
      await expect(page.getByTestId('letters-stage')).toBeVisible();
      await page.waitForTimeout(200);
      await shot(page, 'practice-2-255-en', vp.name, theme);

      // Switch to Bangla and capture practice & result
      await page.getByRole('button', { name: 'Back to home' }).click();
      await setThemeAndLang(page, theme, 'Bangla');
      await startPractice(page, { surah: 112, from: 1, to: 1 });
      await expect(page.locator('.cue-line-bn')).toBeVisible();
      await page.waitForTimeout(200);
      await shot(page, 'practice-112-bn', vp.name, theme);

      await typeWordKeys(page, ['L:ق', 'L:ل']);
      await page.getByTestId('kb-space').dispatchEvent('pointerdown');
      await typeWordKeys(page, ['L:ه', 'L:و']);
      await page.getByTestId('kb-space').dispatchEvent('pointerdown');
      await typeWordKeys(page, ['L:ا', 'L:ل', 'L:ل', 'L:ه']);
      await page.getByTestId('kb-space').dispatchEvent('pointerdown');
      await typeWordKeys(page, ['L:أ', 'L:د']);
      await page.getByTestId('kb-check').click();
      await expect(page.getByTestId('letters-check-results')).toBeVisible();
      await shot(page, 'result-112-bn', vp.name, theme);

      // Returning user Home (with due card + progress line)
      await page.getByRole('button', { name: 'Back to home' }).click();
      await page.evaluate(async () => {
        await new Promise<void>((resolve, reject) => {
          const req = indexedDB.open('quran-scribed');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction(['cards', 'attempts', 'drafts'], 'readwrite');
            tx.objectStore('drafts').clear();
            tx.objectStore('cards').put({
              id: 'card-112-1',
              range: { surah: 112, from: 1, to: 4 },
              due: Date.now() - 1000,
              stabilityFast: 1,
              stabilitySlow: 1,
              difficulty: 5,
              reps: 2,
              lapses: 0,
              state: 2,
              learningStep: 0,
              lastReviewAt: Date.now() - 86_400_000,
              scheduleStatus: 'review',
              maxGapDays: 30,
              createdAt: Date.now() - 172_800_000,
            });
            tx.objectStore('attempts').put({
              id: 'att-1',
              at: Date.now() - 86_400_000,
              range: { surah: 112, from: 1, to: 4 },
              input: 'letters',
              marks: ['correct', 'correct', 'correct', 'correct'],
              hintsUsed: 0,
              rating: 'good',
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
      await expect(page.getByTestId('home-progress-line')).toBeVisible();
      await expect(page.getByTestId('home-intro')).toHaveCount(0);
      await page.waitForTimeout(200);
      await shot(page, 'home-returning', vp.name, theme);
    });
  }
}
