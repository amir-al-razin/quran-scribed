import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openHome, openSurahSheet, startPractice, typeWordKeys, checkLetters, toWriting } from './helpers';

const OUT_DIR = resolve(process.cwd(), 'docs/screenshots/v2/final');
mkdirSync(OUT_DIR, { recursive: true });

const VIEWPORTS = [
  { name: '360x740', width: 360, height: 740 },
  { name: '390x844', width: 390, height: 844 },
  { name: '820x1180', width: 820, height: 1180 },
  { name: '1440x900', width: 1440, height: 900 },
] as const;

const THEMES = ['light', 'dark'] as const;

test.describe.configure({ timeout: 120_000 });

async function goTab(page: Page, label: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 1280;
  const root = width >= 1024 ? page.locator('.sidebar') : page.locator('.bottom-nav');
  await root.getByRole('button', { name: label }).click();
}

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await goTab(page, 'Settings');
  await page.getByRole('button', { name: theme === 'light' ? 'Light' : 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await goTab(page, 'Home');
  await expect(page.getByTestId('surah-search-input')).toBeVisible();
}

async function shot(page: Page, name: string, vp: string, theme: string): Promise<void> {
  await page.screenshot({ path: `${OUT_DIR}/${name}-${vp}-${theme}.png`, fullPage: false });
}

for (const vp of VIEWPORTS) {
  for (const theme of THEMES) {
    test(`final screenshots ${vp.name} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openHome(page);
      await setTheme(page, theme);

      await shot(page, 'home-empty', vp.name, theme);

      // Surah range sheet from a far-down surah.
      await openSurahSheet(page, 112);
      await shot(page, 'home-surah-sheet', vp.name, theme);

      await page.getByLabel('From ayah').fill('1');
      await page.getByLabel('To ayah').fill('1');
      await page.getByTestId('start-practice-btn').click();
      await toWriting(page);
      await expect(page.getByTestId('letters-stage')).toBeVisible();
      await shot(page, 'letters-112-start', vp.name, theme);

      // Options sheet.
      await page.getByTestId('practice-options-btn').click();
      await expect(page.getByTestId('practice-options-sheet')).toBeVisible();
      await shot(page, 'practice-options', vp.name, theme);
      await page.keyboard.press('Escape');

      // Mid-typing: several words, last word in progress.
      await typeWordKeys(page, ['L:ق', 'L:ل']);
      await page.getByTestId('kb-space').dispatchEvent('pointerdown');
      await typeWordKeys(page, ['L:ه', 'L:و']);
      await page.getByTestId('kb-space').dispatchEvent('pointerdown');
      await typeWordKeys(page, ['L:ا', 'L:ل', 'L:ل', 'L:ه']);
      await page.getByTestId('kb-space').dispatchEvent('pointerdown');
      await typeWordKeys(page, ['L:أ', 'L:ح']);
      await shot(page, 'letters-112-midtyping', vp.name, theme);

      // Wrong result: finish last word wrong, check.
      await page.getByTestId('kb-backspace').dispatchEvent('pointerdown');
      await typeWordKeys(page, ['L:د']);
      await checkLetters(page);
      await expect(page.getByTestId('letters-check-results')).toBeVisible();
      await shot(page, 'check-wrong', vp.name, theme);

      // Back to home and into long ayah 2:255.
      await page.getByRole('button', { name: 'Back to home' }).click();
      await expect(page.getByTestId('surah-search-input')).toBeVisible();
      await startPractice(page, { surah: 2, from: 255, to: 255 });
      await expect(page.getByTestId('letters-stage')).toBeVisible();
      await shot(page, 'letters-2-255', vp.name, theme);

      // Mushaf page 5.
      await page.getByRole('button', { name: 'Back to home' }).click();
      await goTab(page, 'Mushaf');
      await page.getByLabel('Page number').fill('5');
      await expect(page.getByTestId('mushaf-sheet')).toHaveAttribute('aria-label', 'Mushaf page 5');
      await expect(page.locator('.mushaf-word').first()).toBeVisible();
      await page.waitForTimeout(500);
      await shot(page, 'mushaf-p5', vp.name, theme);
    });
  }
}
