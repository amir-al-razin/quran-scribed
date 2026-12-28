import { test, expect, type Page } from '@playwright/test';
import { checkLetters, toWriting } from './helpers';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve(process.cwd(), 'docs', 'screenshots', 'v2', 'colours');
const INSTALL_DIR = path.resolve(process.cwd(), 'public', 'screenshots');

const PALETTES = ['ink', 'lapis', 'plum'] as const;
const THEMES = ['light', 'dark'] as const;

type Palette = (typeof PALETTES)[number];
type Theme = (typeof THEMES)[number];

async function openNav(page: Page, name: 'Home' | 'Mushaf' | 'Progress' | 'Settings') {
  const bottomNav = page.locator('.bottom-nav');
  if (await bottomNav.isVisible().catch(() => false)) {
    await bottomNav.getByRole('button', { name }).click();
  } else {
    await page.locator('.sidebar').getByRole('button', { name }).click();
  }
}

async function setSettingsAndReload(
  page: Page,
  patch: { palette: Palette; theme: Theme; hasCompletedOnboardingV2: boolean; composeLevel?: 'letters' | 'full' }
) {
  await page.evaluate(async (p) => {
    localStorage.setItem('quran-scribed-palette', p.palette);
    localStorage.setItem('quran-scribed-theme', p.theme);
    document.documentElement.dataset.palette = p.palette;
    document.documentElement.dataset.theme = p.theme;
    await new Promise<void>((resolve) => {
      const req = indexedDB.open('quran-scribed');
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('settings')) {
          db.close();
          resolve();
          return;
        }
        // Every round begins as a new user. An ayah that was checked stays saved, so the drafts alone are not enough.
        const saved = ['drafts', 'cards', 'attempts'].filter((name) => db.objectStoreNames.contains(name));
        const tx = db.transaction(['settings', ...saved], 'readwrite');
        for (const name of saved) tx.objectStore(name).clear();
        const store = tx.objectStore('settings');
        const g = store.get('app');
        g.onsuccess = () => {
          const existing = g.result || { id: 'app' };
          store.put({
            ...existing,
            palette: p.palette,
            theme: p.theme,
            hasCompletedOnboardingV2: p.hasCompletedOnboardingV2,
            ...(p.composeLevel ? { composeLevel: p.composeLevel } : {}),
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
  }, patch);
  await page.goto(patch.hasCompletedOnboardingV2 ? '/#skip-onboarding' : '/', { waitUntil: 'networkidle' });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('data-palette', patch.palette);
  await expect(page.locator('html')).toHaveAttribute('data-theme', patch.theme);
}

test.describe('Colour themes (Ink, Lapis, Plum)', () => {
  test('switches palette in Settings, persists across reload, and defaults missing palette to ink', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#skip-onboarding', { waitUntil: 'networkidle' });
    await openNav(page, 'Settings');

    // Default is Ink
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'ink');
    await expect(page.getByTestId('palette-btn-ink')).toHaveAttribute('aria-pressed', 'true');

    // Switch to Lapis
    await page.getByTestId('palette-btn-lapis').click();
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'lapis');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'lapis');

    // Switch to Plum dark and verify theme-color updates to Plum dark bg (#1f1a20)
    await openNav(page, 'Settings');
    await page.getByTestId('palette-btn-plum').click();
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'plum');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const themeColor = await page.locator('meta[name="theme-color"]').first().getAttribute('content');
    expect(themeColor?.toLowerCase()).toBe('#1f1a20');

    // Clear saved palette key in localStorage/IDB to mimic older install -> defaults to ink
    await page.evaluate(async () => {
      localStorage.removeItem('quran-scribed-palette');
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
            if (g.result) {
              const copy = { ...g.result };
              delete copy.palette;
              store.put(copy);
            }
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
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'ink');
  });

  test('captures screenshots for all 6 combos at 390x844 and Ink at 360x740 & 1440x900', async ({ page }) => {
    test.setTimeout(240000);
    mkdirSync(OUT_DIR, { recursive: true });
    mkdirSync(INSTALL_DIR, { recursive: true });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/', { waitUntil: 'networkidle' });

    for (const palette of PALETTES) {
      for (const theme of THEMES) {
        const tag = `${palette}-${theme}`;

        // 1. Introduction (onboarding)
        await setSettingsAndReload(page, {
          palette,
          theme,
          hasCompletedOnboardingV2: false,
          composeLevel: 'full',
        });
        await expect(page.getByTestId('onboarding-flow')).toBeVisible();
        await page.waitForTimeout(150);
        await page.screenshot({ path: path.join(OUT_DIR, `${tag}-intro-390x844.png`) });

        // Skip onboarding
        await page.getByTestId('onboarding-skip').click();
        await expect(page.getByTestId('choose-surah')).toBeVisible();
        await page.waitForTimeout(150);

        // 2. Home
        await page.screenshot({ path: path.join(OUT_DIR, `${tag}-home-390x844.png`) });

        // 3. Settings
        await openNav(page, 'Settings');
        await expect(page.getByTestId('palette-btn-ink')).toBeVisible();
        await page.waitForTimeout(150);
        await page.screenshot({ path: path.join(OUT_DIR, `${tag}-settings-390x844.png`) });

        // 4. Progress
        await openNav(page, 'Progress');
        await page.waitForTimeout(150);
        await page.screenshot({ path: path.join(OUT_DIR, `${tag}-progress-390x844.png`) });

        // 5. Mushaf
        await openNav(page, 'Mushaf');
        await page.waitForTimeout(250);
        await page.screenshot({ path: path.join(OUT_DIR, `${tag}-mushaf-390x844.png`) });

        // 6. Practice: letters with marks (112:1)
        await openNav(page, 'Home');
        const start112 = page.getByTestId('home-start-112');
        if (await start112.isVisible().catch(() => false)) {
          await start112.click();
        } else {
          const discard = page.getByRole('button', { name: 'Discard' });
          if (await discard.isVisible().catch(() => false)) {
            await discard.click();
            await page.getByTestId('confirm-yes').click();
            await expect(start112).toBeVisible();
            await start112.click();
          } else {
            await page.getByTestId('choose-surah').click();
            await page.getByTestId('surah-search-input').fill('112');
            await page.getByTestId('surah-row-112').click();
            await page.getByTestId('start-practice-btn').click();
          }
        }
        await toWriting(page);
        await expect(page.getByTestId('letter-keyboard')).toBeVisible();
        await page.waitForTimeout(150);
        await page.screenshot({ path: path.join(OUT_DIR, `${tag}-practice-letters-390x844.png`) });

        // 7. Practice: handwriting
        await page.getByTestId('switch-mode-canvas').click();
        await page.waitForTimeout(150);
        await page.screenshot({ path: path.join(OUT_DIR, `${tag}-practice-handwriting-390x844.png`) });

        // 8. Practice: paper
        await page.getByTestId('switch-mode-paper').click();
        await page.waitForTimeout(150);
        await page.screenshot({ path: path.join(OUT_DIR, `${tag}-practice-paper-390x844.png`) });

        // 9. Result screen (letters mode: tap first key, check)
        await page.getByTestId('switch-mode-letters').click();
        await page.waitForTimeout(100);
        await page.locator('.kb-key').first().dispatchEvent('pointerdown');
        await checkLetters(page);
        await expect(page.getByTestId('letters-check-results')).toBeVisible();
        await page.waitForTimeout(150);
        await page.screenshot({ path: path.join(OUT_DIR, `${tag}-result-390x844.png`) });
      }
    }

    // Ink extra viewports: 360x740 & 1440x900
    for (const vp of [
      { width: 360, height: 740 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp);
      const vpTag = `${vp.width}x${vp.height}`;
      for (const theme of THEMES) {
        const tag = `ink-${theme}`;
        await setSettingsAndReload(page, {
          palette: 'ink',
          theme,
          hasCompletedOnboardingV2: true,
          composeLevel: 'full',
        });
        await page.waitForTimeout(150);
        await page.screenshot({ path: path.join(OUT_DIR, `${tag}-home-${vpTag}.png`) });

        await openNav(page, 'Settings');
        await expect(page.getByTestId('palette-btn-ink')).toBeVisible();
        await page.waitForTimeout(150);
        await page.screenshot({ path: path.join(OUT_DIR, `${tag}-settings-${vpTag}.png`) });

        await openNav(page, 'Home');
        const start112 = page.getByTestId('home-start-112');
        if (await start112.isVisible().catch(() => false)) {
          await start112.click();
        } else {
          const discard = page.getByRole('button', { name: 'Discard' });
          if (await discard.isVisible().catch(() => false)) {
            await discard.click();
            await page.getByTestId('confirm-yes').click();
            await expect(start112).toBeVisible();
            await start112.click();
          } else {
            await page.getByTestId('choose-surah').click();
            await page.getByTestId('surah-search-input').fill('112');
            await page.getByTestId('surah-row-112').click();
            await page.getByTestId('start-practice-btn').click();
          }
        }
        await toWriting(page);
        await expect(page.getByTestId('letter-keyboard')).toBeVisible();
        await page.waitForTimeout(150);
        await page.screenshot({ path: path.join(OUT_DIR, `${tag}-practice-letters-${vpTag}.png`) });
      }
    }

    // Regenerate PWA install screenshots (Ink light, clean first-time Home without draft)
    await page.setViewportSize({ width: 390, height: 844 });
    await setSettingsAndReload(page, {
      palette: 'ink',
      theme: 'light',
      hasCompletedOnboardingV2: true,
      composeLevel: 'full',
    });
    const discardBtn = page.getByRole('button', { name: 'Discard' });
    if (await discardBtn.isVisible().catch(() => false)) {
      await discardBtn.click();
      await page.getByTestId('confirm-yes').click();
    }
    await expect(page.getByTestId('home-intro')).toBeVisible();
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(INSTALL_DIR, 'install-narrow.png') });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(INSTALL_DIR, 'install-wide.png') });
  });
});
