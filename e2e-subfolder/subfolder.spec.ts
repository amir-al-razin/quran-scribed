import { expect, test } from '@playwright/test';

test('subfolder production build: manifest, fonts, data, model, service worker and offline prefetch work with no 404', async ({ page, context }) => {
  const badResponses: string[] = [];
  const requestUrls: string[] = [];
  page.on('response', (res) => {
    if (res.status() >= 400) badResponses.push(`${res.status()} ${res.url()}`);
  });
  page.on('request', (req) => requestUrls.push(req.url()));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await context.route(/api\.quran\.com/, (route) =>
    route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, json: { verses: [] } })
  );
  await page.goto('/quran-scribed/?sub=1#skip-onboarding');
  await expect(page.getByTestId('choose-surah')).toBeVisible();

  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(manifestHref).toBe('/quran-scribed/manifest.webmanifest');
  const manifest = (await (await page.request.get('/quran-scribed/manifest.webmanifest')).json()) as {
    id: string;
    start_url: string;
    scope: string;
    icons: Array<{ src: string }>;
    screenshots: Array<{ src: string }>;
    shortcuts: Array<{ url: string }>;
  };
  expect(manifest.id).toBe('/quran-scribed/');
  expect(manifest.start_url).toBe('/quran-scribed/');
  expect(manifest.scope).toBe('/quran-scribed/');
  expect(manifest.icons.every((i) => i.src.startsWith('/quran-scribed/'))).toBe(true);
  expect(manifest.screenshots.every((s) => s.src.startsWith('/quran-scribed/'))).toBe(true);
  expect(manifest.shortcuts.every((s) => s.url.startsWith('/quran-scribed/'))).toBe(true);
  for (const url of [
    ...manifest.icons.map((i) => i.src),
    ...manifest.screenshots.map((s) => s.src),
    '/quran-scribed/favicon.svg',
    '/quran-scribed/icons/apple-touch-icon.png',
  ]) {
    const res = await page.request.get(url);
    expect(res.status(), url).toBe(200);
  }

  // Background offline prefetch saves all data under the subfolder (no doubled base).
  await expect(page.getByTestId('offline-ready')).toBeVisible({ timeout: 30_000 });
  const cacheInfo = await page.evaluate(async () => {
    const cache = await caches.open('quran-scribed-assets');
    const keys = (await cache.keys()).map((req) => req.url);
    return {
      count: keys.length,
      wrongBase: keys.filter((url) => !url.startsWith(`${window.location.origin}/quran-scribed/data/`)),
      doubled: keys.filter((url) => url.includes('/quran-scribed/quran-scribed/')),
    };
  });
  expect(cacheInfo.count).toBeGreaterThanOrEqual(400);
  expect(cacheInfo.wrongBase).toEqual([]);
  expect(cacheInfo.doubled).toEqual([]);

  // Practice data, fonts, and the optional handwriting model all load from the subfolder.
  await page.getByTestId('choose-surah').click();
  await page.getByTestId('surah-search-input').fill('112');
  await page.getByTestId('surah-row-112').click();
  await page.getByLabel('From ayah').fill('1');
  await page.getByLabel('To ayah').fill('1');
  await page.getByTestId('start-practice-btn').click();
  await page.getByTestId('hide-and-write-btn').click();
  await expect(page.getByTestId('letters-stage')).toBeVisible();
  const wordFont = await page.locator('.compose-word').evaluate((el) => getComputedStyle(el).fontFamily);
  expect(wordFont).toContain('UthmanicHafs');
  expect(requestUrls.some((u) => u.includes('/quran-scribed/data/ayahs/112.json'))).toBe(true);
  expect(requestUrls.some((u) => u.includes('/quran-scribed/fonts/'))).toBe(true);

  await page.getByTestId('switch-mode-canvas').click();
  const canvas = page.getByTestId('lawh-write-canvas');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Canvas bounding box missing');
  await page.mouse.move(box.x + box.width * 0.78, box.y + box.height * 0.25);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.42, box.y + box.height * 0.28);
  await page.mouse.up();
  await page.getByTestId('check-writing-btn').click();
  const sheet = page.getByTestId('handwriting-auto-sheet');
  await expect(sheet).toBeVisible();
  await page.getByTestId('accept-auto-check').click();
  await expect(sheet).toBeHidden({ timeout: 60_000 });
  const origin = new URL(page.url()).origin;
  const recognitionKeys = await page.evaluate(async () => {
    const cache = await caches.open('quran-scribed-recognition-v1');
    return (await cache.keys()).map((req) => req.url);
  });
  expect(recognitionKeys.some((u) => u === `${origin}/quran-scribed/models/arabic-ppocrv5-rec.onnx`)).toBe(true);
  expect(recognitionKeys.every((u) => u.startsWith(`${origin}/quran-scribed/models/`))).toBe(true);
  expect(recognitionKeys.some((u) => u.includes('/quran-scribed/quran-scribed/'))).toBe(false);

  // Service worker scope + offline start + offline mushaf.
  const scope = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return reg.scope;
  });
  expect(scope).toBe(`${origin}/quran-scribed/`);
  await page.reload();
  await expect(page.getByTestId('choose-surah')).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('choose-surah')).toBeVisible();
  await page.locator('.bottom-nav').getByRole('button', { name: 'Mushaf' }).click();
  await expect(page.locator('.mushaf-word').first()).toBeVisible();
  await context.setOffline(false);

  expect(badResponses).toEqual([]);
  expect(errors).toEqual([]);
});
