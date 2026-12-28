import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openHome, startPractice, typeWordKeys, toWriting, openMore } from './helpers';

const OUT_DIR = resolve(process.cwd(), 'docs/screenshots/v2/firstrun');
mkdirSync(OUT_DIR, { recursive: true });

test.describe.configure({ timeout: 180_000 });

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `${OUT_DIR}/${name}.png`, fullPage: false });
}

async function completeSteps1And2(page: Page): Promise<void> {
  await expect(page.getByTestId('onboarding-step-1')).toBeVisible();
  await expect(page.getByTestId('onboarding-next')).toBeDisabled();
  await page.getByTestId('onboarding-hide-btn').click();
  await expect(page.getByTestId('onboarding-next')).toBeEnabled();
  await page.getByTestId('onboarding-next').click();

  await expect(page.getByTestId('onboarding-step-2')).toBeVisible();
  await expect(page.getByTestId('onboarding-next')).toBeDisabled();
  await typeWordKeys(page, ['L:أ', 'L:ح', 'L:د']);
  await page.getByTestId('kb-check').click();
  await expect(page.getByTestId('onboarding-word-right')).toBeVisible();
  await expect(page.getByTestId('onboarding-next')).toBeEnabled();
  await page.getByTestId('onboarding-next').click();

  await expect(page.getByTestId('onboarding-step-3')).toBeVisible();
}

test('three-step first run works for all three writing modes and does not return after finishing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  for (const method of ['letters', 'canvas', 'paper'] as const) {
    await page.goto(`/?firstrun=${method}`);
    await page.evaluate(() => indexedDB.deleteDatabase('quran-scribed'));
    await page.reload();

    await completeSteps1And2(page);
    await page.getByTestId(`onboarding-method-${method}`).click();
    await expect(page.getByTestId(`onboarding-method-${method}`)).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('onboarding-start').click();

    // Lands straight in real Al-Ikhlas practice in the chosen mode.
    await expect(page.getByTestId('read-stage')).toBeVisible(); // a first-time user reads it first
    await toWriting(page);
    await expect(page.getByTestId('method-switch')).toBeVisible();
    await expect(page.getByTestId(`switch-mode-${method}`)).toHaveAttribute('aria-pressed', 'true');

    // Reloading does not bring back onboarding.
    await page.reload();
    await expect(page.getByTestId('onboarding-flow')).toHaveCount(0);
    await expect(page.getByTestId('choose-surah')).toBeVisible();
  }
});

test('first run Skip works, old users see v2 intro once with data preserved, and Settings can replay it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?skip-v2=1');
  await expect(page.getByTestId('onboarding-flow')).toBeVisible();
  await page.getByTestId('onboarding-skip').click();
  await expect(page.getByTestId('choose-surah')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('onboarding-flow')).toHaveCount(0);

  // Simulate old user who completed v1 onboarding and has a saved card.
  await page.evaluate(async () => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('quran-scribed');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(['settings', 'cards'], 'readwrite');
        tx.objectStore('settings').put({
          id: 'app',
          cueLang: 'en',
          theme: 'light',
          hasCompletedOnboarding: true,
          hasCompletedOnboardingV2: false,
        });
        tx.objectStore('cards').put({
          id: 'card-keep',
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
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });
  });

  await page.reload();
  await expect(page.getByTestId('onboarding-flow')).toBeVisible();
  await page.getByTestId('onboarding-skip').click();
  await expect(page.getByRole('region', { name: 'Revision queue' })).toContainText('1 portion due');

  // Settings replay button brings back the 3-step intro.
  await page.locator('.bottom-nav').getByRole('button', { name: 'Settings' }).click();
  await openMore(page);
  await page.getByTestId('replay-onboarding-btn').click();
  await expect(page.getByTestId('onboarding-step-1')).toBeVisible();
});

test('all three ways visible on phones and switching preserves work; Options has no Answer method', async ({ page }) => {
  for (const vp of [
    { width: 360, height: 740 },
    { width: 390, height: 844 },
    { width: 740, height: 360 },
  ]) {
    await page.setViewportSize(vp);
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });

    // All three switch buttons visible without opening anything, >= 44px height.
    for (const id of ['letters', 'canvas', 'paper'] as const) {
      const btn = page.getByTestId(`switch-mode-${id}`);
      await expect(btn).toBeVisible();
      const box = await btn.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(43.5);
    }

    // Options button has visible word "Options" and sheet has no "Answer method".
    await expect(page.getByTestId('practice-options-btn')).toContainText('Options');
    await page.getByTestId('practice-options-btn').click();
    await expect(page.getByTestId('practice-options-sheet')).toBeVisible();
    await expect(page.getByTestId('practice-options-sheet')).not.toContainText('Answer method');
    await page.keyboard.press('Escape');
  }

  // Switching preserves typed letters.
  await page.setViewportSize({ width: 390, height: 844 });
  await typeWordKeys(page, ['L:ق', 'L:ل']);
  await expect(page.getByTestId('compose-word-0')).toContainText('قل');
  await page.getByTestId('switch-mode-canvas').click();
  // Decline auto-check offer if it opens.
  const offer = page.getByTestId('decline-auto-check');
  if (await offer.isVisible().catch(() => false)) {
    await offer.click();
  }
  await expect(page.getByTestId('handwriting-tip')).toBeVisible();
  await page.getByTestId('switch-mode-paper').click();
  await expect(page.getByTestId('paper-tip')).toBeVisible();
  await page.getByTestId('switch-mode-letters').click();
  await expect(page.getByTestId('compose-word-0')).toContainText('قل');
});

test('capture firstrun and practice mode screenshots across 360x740, 390x844, light/dark, and landscape', async ({ page }) => {
  const configs = [
    { name: '360x740-light', width: 360, height: 740, theme: 'light' as const },
    { name: '360x740-dark', width: 360, height: 740, theme: 'dark' as const },
    { name: '390x844-light', width: 390, height: 844, theme: 'light' as const },
    { name: '390x844-dark', width: 390, height: 844, theme: 'dark' as const },
    { name: '740x360-light', width: 740, height: 360, theme: 'light' as const },
  ];

  for (const cfg of configs) {
    await page.setViewportSize({ width: cfg.width, height: cfg.height });
    await page.goto(`/?shot=${cfg.name}`);
    await expect(page.getByTestId('onboarding-flow')).toBeVisible().catch(() => {});
    await page.evaluate(
      (t) =>
        new Promise<void>((resolve, reject) => {
          const req = indexedDB.open('quran-scribed');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction(['settings', 'drafts'], 'readwrite');
            tx.objectStore('drafts').clear();
            tx.objectStore('settings').put({
              id: 'app',
              cueLang: 'en',
              theme: t,
              practiceMode: 'letters',
              hasCompletedOnboarding: false,
              hasCompletedOnboardingV2: false,
              hasSeenHandwritingTip: false,
              hasSeenPaperTip: false,
            });
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
        }),
      cfg.theme
    );
    await page.reload();
    await expect(page.getByTestId('onboarding-step-1')).toBeVisible();
    await page.waitForTimeout(150);
    await shot(page, `step1-shown-${cfg.name}`);

    await page.getByTestId('onboarding-hide-btn').click();
    await page.waitForTimeout(120);
    await shot(page, `step1-hidden-${cfg.name}`);

    await page.getByTestId('onboarding-next').click();
    await expect(page.getByTestId('onboarding-step-2')).toBeVisible();
    await page.waitForTimeout(150);
    await shot(page, `step2-guided-${cfg.name}`);

    await typeWordKeys(page, ['L:أ', 'L:ح', 'L:د']);
    await page.getByTestId('kb-check').click();
    await expect(page.getByTestId('onboarding-word-right')).toBeVisible();
    await page.waitForTimeout(220);
    await shot(page, `step2-checked-${cfg.name}`);

    await page.getByTestId('onboarding-next').click();
    await expect(page.getByTestId('onboarding-step-3')).toBeVisible();
    await shot(page, `step3-choose-${cfg.name}`);

    // Jump straight into Letters practice
    await page.getByTestId('onboarding-start').click();
    await toWriting(page);
    await expect(page.getByTestId('letters-stage')).toBeVisible();
    await page.waitForTimeout(150);
    await shot(page, `practice-letters-${cfg.name}`);

    // Handwriting practice (no popup before writing; Check disabled until a stroke is drawn)
    await page.getByTestId('switch-mode-canvas').click();
    await expect(page.getByTestId('handwriting-auto-sheet')).toBeHidden();
    await expect(page.getByTestId('check-writing-btn')).toBeDisabled();
    await page.waitForTimeout(150);
    await shot(page, `practice-handwriting-${cfg.name}`);

    // Paper photo practice (Check disabled until a photo is chosen)
    await page.getByTestId('switch-mode-paper').click();
    await expect(page.getByTestId('check-writing-btn')).toBeDisabled();
    await page.waitForTimeout(150);
    await shot(page, `practice-paper-${cfg.name}`);
  }
});
