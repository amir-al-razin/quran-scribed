import { test, expect } from '@playwright/test';
import { toWriting } from './helpers';

test('rename to Quran Scribe keeps existing data and shows no old spelling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#skip-onboarding', { waitUntil: 'networkidle' });

  // Seed existing palette/theme storage keys and a settings record in the existing 'quran-scribed' DB
  await page.evaluate(async () => {
    localStorage.setItem('quran-scribed-palette', 'lapis');
    localStorage.setItem('quran-scribed-theme', 'dark');
    await new Promise<void>((resolve) => {
      const req = indexedDB.open('quran-scribed');
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('settings')) {
          db.close();
          resolve();
          return;
        }
        const tx = db.transaction('settings', 'readwrite');
        const store = tx.objectStore('settings');
        const g = store.get('app');
        g.onsuccess = () => {
          const existing = g.result || { id: 'app' };
          store.put({
            ...existing,
            palette: 'lapis',
            theme: 'dark',
            hasCompletedOnboardingV2: true,
          });
        };
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
      };
      req.onerror = () => resolve();
    });
  });

  await page.reload({ waitUntil: 'networkidle' });

  // Existing data survived the rename
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'lapis');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  // Title and visible branding use "Quran Scribe"
  await expect(page).toHaveTitle('Quran Scribe');
  const checkNoOldName = async (screen: string) => {
    const text = await page.locator('body').innerText();
    expect(text, `${screen} should not contain old name`).not.toMatch(/quran-scribed/i);
  };

  await checkNoOldName('Home');
  const bottomNav = page.locator('.bottom-nav');

  await bottomNav.getByRole('button', { name: 'Mushaf' }).click();
  await page.waitForTimeout(150);
  await checkNoOldName('Mushaf');

  await bottomNav.getByRole('button', { name: 'Progress' }).click();
  await page.waitForTimeout(150);
  await checkNoOldName('Progress');

  await bottomNav.getByRole('button', { name: 'Settings' }).click();
  await page.waitForTimeout(150);
  await checkNoOldName('Settings');

  await bottomNav.getByRole('button', { name: 'Home' }).click();
  await expect(page.getByTestId('home-start-112')).toBeVisible();
  await page.getByTestId('home-start-112').click();
  await checkNoOldName('Read');
  await toWriting(page);
  await expect(page.getByTestId('letter-keyboard')).toBeVisible();
  await checkNoOldName('Practice');
});
