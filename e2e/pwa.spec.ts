import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { finishHandwritingAyahs, openHome, startPractice, typeWordKeys } from './helpers';

async function goTab(page: Page, label: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 1280;
  const root = width >= 1024 ? page.locator('.sidebar') : page.locator('.bottom-nav');
  await root.getByRole('button', { name: label }).click();
}

test('manifest, icons, screenshots, shortcuts, apple metadata and installability are complete', async ({ page, request }) => {
  await openHome(page);

  const manifestRes = await request.get('/manifest.webmanifest');
  expect(manifestRes.ok()).toBe(true);
  const manifest = (await manifestRes.json()) as {
    id: string;
    name: string;
    short_name: string;
    description: string;
    start_url: string;
    scope: string;
    display: string;
    theme_color: string;
    background_color: string;
    categories: string[];
    icons: Array<{ src: string; sizes: string; purpose?: string }>;
    screenshots: Array<{ src: string; sizes: string; form_factor?: string }>;
    shortcuts: Array<{ name: string; url: string }>;
  };
  expect(manifest.id).toBe('/');
  expect(manifest.name).toBe('Quran Scribe');
  expect(manifest.short_name).toBe('Quran Scribe');
  expect(manifest.description.length).toBeGreaterThan(30);
  expect(manifest.start_url).toBe('/');
  expect(manifest.scope).toBe('/');
  expect(manifest.display).toBe('standalone');
  expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
  expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i);
  expect(manifest.categories).toEqual(expect.arrayContaining(['education', 'books']));

  const icon192 = manifest.icons.find((i) => i.sizes === '192x192');
  const icon512 = manifest.icons.find((i) => i.sizes === '512x512' && i.purpose === 'any');
  const maskable = manifest.icons.find((i) => i.sizes === '512x512' && i.purpose === 'maskable');
  expect(icon192).toBeTruthy();
  expect(icon512).toBeTruthy();
  expect(maskable).toBeTruthy();

  const dimensions = async (url: string) =>
    page.evaluate(async (src) => {
      const res = await fetch(src);
      const blob = await res.blob();
      const bmp = await createImageBitmap(blob);
      return { ok: res.ok, w: bmp.width, h: bmp.height };
    }, url);

  expect(await dimensions(icon192!.src)).toMatchObject({ ok: true, w: 192, h: 192 });
  expect(await dimensions(icon512!.src)).toMatchObject({ ok: true, w: 512, h: 512 });
  expect(await dimensions(maskable!.src)).toMatchObject({ ok: true, w: 512, h: 512 });

  const narrow = manifest.screenshots.find((s) => s.form_factor === 'narrow');
  const wide = manifest.screenshots.find((s) => s.form_factor === 'wide');
  expect(narrow).toBeTruthy();
  expect(wide).toBeTruthy();
  expect(await dimensions(narrow!.src)).toMatchObject({ ok: true, w: 390, h: 844 });
  expect(await dimensions(wide!.src)).toMatchObject({ ok: true, w: 1440, h: 900 });
  expect(manifest.shortcuts.map((s) => s.name)).toEqual(
    expect.arrayContaining(['Revise now', 'Mushaf'])
  );
  expect(manifest.shortcuts.every((s) => s.url.startsWith('/'))).toBe(true);

  // Apple/iOS metadata and per-scheme theme colours.
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('sizes', '180x180');
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');
  await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')).toBeAttached();
  await expect(page.locator('meta[name="theme-color"][media*="light"]')).toBeAttached();
  await expect(page.locator('meta[name="theme-color"][media*="dark"]')).toBeAttached();
  expect(await dimensions('/icons/apple-touch-icon.png')).toMatchObject({ ok: true, w: 180, h: 180 });

  await expect(page.locator('link[rel="manifest"]')).toBeAttached();
  await page.evaluate(async () => {
    if ('serviceWorker' in navigator) await navigator.serviceWorker.ready;
  });

  // Chromium's own manifest/installability reader if available.
  if (test.info().project.name === 'chromium') {
    const client = await page.context().newCDPSession(page);
    const appManifest = (await client.send('Page.getAppManifest')) as {
      errors?: Array<{ message: string }>;
    };
    expect(appManifest.errors ?? [], JSON.stringify(appManifest.errors)).toEqual([]);
    const installability = (await client.send('Page.getInstallabilityErrors')) as {
      installabilityErrors?: Array<{ errorId: string }>;
    };
    const realErrors = (installability.installabilityErrors ?? []).filter(
      (err: { errorId: string }) => err.errorId !== 'in-incognito'
    );
    expect(realErrors, JSON.stringify(realErrors)).toEqual([]);
  }
});

test('Install app entry in Settings and one dismissible Home offer only after finishing an ayah', async ({ page }) => {
  await openHome(page);
  await expect(page.getByTestId('install-offer')).toHaveCount(0);

  await goTab(page, 'Settings');
  await expect(page.getByText('Install app', { exact: true }).first()).toBeVisible();

  // Simulate Android's beforeinstallprompt and verify the install entry uses it.
  await page.evaluate(() => {
    const event = new Event('beforeinstallprompt') as Event & {
      prompt?: () => Promise<void>;
      userChoice?: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
    };
    (window as unknown as { __installPromptCalled?: boolean }).__installPromptCalled = false;
    event.prompt = async () => {
      (window as unknown as { __installPromptCalled?: boolean }).__installPromptCalled = true;
    };
    event.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });
    window.dispatchEvent(event);
  });
  await expect(page.getByTestId('install-app-btn')).toBeVisible();
  await page.getByTestId('install-app-btn').click();
  expect(
    await page.evaluate(() => (window as unknown as { __installPromptCalled?: boolean }).__installPromptCalled)
  ).toBe(true);
  // After accepting, install UI is hidden and persistent storage is requested.
  await expect(page.getByText('Install Quran Scribe')).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem('quran-scribed-persist-requested')))
    .toBe('1');

  // Fresh context: finish one ayah, then the quiet Home offer appears once and can be dismissed.
  await page.context().clearCookies();
  await page.goto('/?fresh=1#skip-onboarding');
  await page.evaluate(() => {
    window.localStorage.removeItem('quran-scribed-install-offer-dismissed');
  });
  await page.reload();
  await expect(page.getByTestId('surah-search-input')).toBeVisible();
  await expect(page.getByTestId('install-offer')).toHaveCount(0);

  await startPractice(page, { surah: 112, from: 1, to: 1, method: 'canvas' });
  await finishHandwritingAyahs(page, 1);
  await page.getByTestId('rate-btn-good').click();
  await expect(page.getByTestId('surah-search-input')).toBeVisible();
  await expect(page.getByTestId('install-offer')).toBeVisible();
  await page.getByTestId('dismiss-install-btn').click();
  await expect(page.getByTestId('install-offer')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('surah-search-input')).toBeVisible();
  await expect(page.getByTestId('install-offer')).toHaveCount(0);
});

test('app reports offline readiness and starts offline with cached data and mushaf', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await openHome(page);
  await expect(page.getByTestId('offline-ready')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('offline-ready')).toBeHidden({ timeout: 8000 });
  await goTab(page, 'Settings');
  await expect(page.getByTestId('offline-data-status')).toContainText('Ready for offline use');
  await page.evaluate(async () => {
    if ('serviceWorker' in navigator) await navigator.serviceWorker.ready;
  });
  await page.reload(); // a reload stays on the same screen
  await expect(page.getByTestId('offline-data-status')).toBeVisible();
  await context.setOffline(true);
  await page.reload(); // a reload stays on the same screen
  await expect(page.getByTestId('offline-data-status')).toBeVisible();
  await goTab(page, 'Home');
  await expect(page.getByTestId('surah-search-input')).toBeVisible();
  await goTab(page, 'Mushaf');
  await expect(page.locator('.mushaf-word').first()).toBeVisible();
  await context.setOffline(false);
  expect(errors).toEqual([]);
});

test('new version banner appears, never reloads in practice, and reloads only on button press', async ({ page }) => {
  test.setTimeout(90_000);
  await openHome(page);
  await page.evaluate(async () => {
    if ('serviceWorker' in navigator) await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(page.getByTestId('surah-search-input')).toBeVisible();

  const swFile = resolve(process.cwd(), process.env.PWA_SW_FILE || 'dist/sw.js');
  const originalSw = readFileSync(swFile, 'utf8');
  try {
    writeFileSync(swFile, `${originalSw}\n// quran-scribed test update ${Date.now()}\n`);
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration?.update();
    });
    await expect(page.getByTestId('update-banner')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('update-banner')).toContainText('New version ready');

    // The banner is suppressed inside practice and practice state survives.
    await startPractice(page, { surah: 112, from: 1, to: 1 });
    await typeWordKeys(page, ['L:ق']);
    await expect(page.getByTestId('update-banner')).toHaveCount(0);
    await expect(page.getByTestId('letters-stage')).toBeVisible();
    await expect(page.getByTestId('compose-word-0')).not.toBeEmpty();

    await page.getByRole('button', { name: 'Back to home' }).click();
    await expect(page.getByTestId('surah-search-input')).toBeVisible();
    await expect(page.getByTestId('update-banner')).toBeVisible();
    await page.getByTestId('update-reload-btn').click();
    await expect(page.getByTestId('surah-search-input')).toBeVisible();
    await expect(page.getByTestId('update-banner')).toHaveCount(0);
    // The offline note was already shown once, so the new version does not repeat it.
    await page.waitForTimeout(1500);
    await expect(page.getByTestId('offline-ready')).toHaveCount(0);
  } finally {
    writeFileSync(swFile, originalSw);
  }
});
