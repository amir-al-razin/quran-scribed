import { expect, test } from '@playwright/test';
import { noMeanings } from './helpers';

test('first load is usable within about 3 seconds on 4x CPU and slow 4G; only first-screen data loads first', async ({ page, context }) => {
  test.setTimeout(60_000);
  await noMeanings(page);
  const requests: string[] = [];
  page.on('request', (req) => requests.push(req.url()));

  const client = await context.newCDPSession(page);
  await client.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await client.send('Network.enable');
  await client.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: Math.round((1.6 * 1024 * 1024) / 8),
    uploadThroughput: Math.round((750 * 1024) / 8),
    connectionType: 'cellular4g',
  });

  const started = Date.now();
  await page.goto('/#skip-onboarding', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('choose-surah')).toBeVisible({ timeout: 15_000 });
  const usableMs = Date.now() - started;
  expect(usableMs, `first screen took ${usableMs}ms`).toBeLessThanOrEqual(3500);

  // The first screen must not wait for all Quran data or model/font downloads.
  // Home shows a real example from 112:1, so that one small file is part of the first screen.
  const beforeReady = requests.filter((url) => {
    const path = new URL(url).pathname;
    return (
      (path.includes('/data/ayahs/') && !path.endsWith('/data/ayahs/112.json')) ||
      path.includes('/data/pages') ||
      path.includes('/data/trans/') ||
      path.includes('/models/') ||
      path.includes('/fonts/quran/hafs/v1/')
    );
  });
  expect(beforeReady).toEqual([]);

  // A key press under the same 4x CPU slowdown still responds promptly.
  await page.getByTestId('choose-surah').click();
  await page.getByTestId('surah-search-input').fill('112');
  await page.getByTestId('surah-row-112').click();
  await page.getByLabel('From ayah').fill('1');
  await page.getByLabel('To ayah').fill('1');
  await page.getByTestId('start-practice-btn').click();
  await page.getByTestId('hide-and-write-btn').click({ timeout: 15_000 });
  await expect(page.getByTestId('letters-stage')).toBeVisible({ timeout: 15_000 });
  const latency = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const btn = document.querySelector('[data-key-id="L:ق"]')!;
        const t0 = performance.now();
        btn.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            cancelable: true,
            pointerId: 1,
            pointerType: 'touch',
          })
        );
        requestAnimationFrame(() => resolve(performance.now() - t0));
      })
  );
  expect(latency, `key press took ${latency}ms`).toBeLessThan(100);
});
