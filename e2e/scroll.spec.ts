import { expect, test, type Page } from '@playwright/test';
import { checkLetters, hideAndWrite, openHome, startPractice, openSurahList, openMore } from './helpers';

test.use({ viewport: { width: 394, height: 700 }, hasTouch: true, isMobile: true });

type Finger = { x: number; y: number; id: number };

/** A real touch swipe upwards by 110px, with one or more fingers. */
async function swipeUp(page: Page, fingers: Finger[]) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: string, touchPoints: Finger[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints } as never);
  for (let i = 1; i <= fingers.length; i += 1) await send('touchStart', fingers.slice(0, i));
  for (let step = 1; step <= 10; step += 1) {
    await send('touchMove', fingers.map((f) => ({ ...f, y: f.y - step * 11 })));
  }
  await send('touchEnd', []);
  await page.waitForTimeout(80);
  await cdp.detach();
}

const top = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

/** A swipe started anywhere on the screen must move the page. */
async function expectScrollsFromEverywhere(page: Page, label: string) {
  const room = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  expect(room, `${label} is long enough to scroll`).toBeGreaterThan(20);
  const dead: string[] = [];
  for (const y of [90, 230, 370, 510, 650]) {
    for (const x of [30, 197, 360]) {
      await page.evaluate(() => {
        window.scrollTo({ top: 0, behavior: 'instant' });
        document.querySelectorAll('.check-zoom-scroll').forEach((el) => el.scrollTo({ top: 0, behavior: 'instant' }));
      });
      await swipeUp(page, [{ x, y, id: 1 }]);
      // The pinned preview of long writing moves its own content. A slow machine may need a moment.
      const moved = await page
        .waitForFunction(
          () => window.scrollY > 0.5 || (document.querySelector('.check-zoom-scroll')?.scrollTop ?? 0) > 0,
          null,
          { timeout: 1000 },
        )
        .then(() => true, () => false);
      if (!moved) dead.push(`${x},${y}`);
    }
  }
  expect(dead, `${label}: places where a swipe does nothing`).toEqual([]);
}

test('a swipe scrolls reading, results and marking from any place', async ({ page }) => {
  await openHome(page);
  await startPractice(page, { surah: 2, from: 282, to: 282, readFirst: true });
  await expectScrollsFromEverywhere(page, 'reading');
  await expect(page.getByTestId('hide-and-write-btn')).toBeInViewport({ ratio: 1 });
  await hideAndWrite(page);
  await page.locator('.kb-key').first().dispatchEvent('pointerdown');
  await checkLetters(page);
  await expectScrollsFromEverywhere(page, 'results');
  await expect(page.getByTestId('check-next-btn')).toBeInViewport({ ratio: 1 });
});

test('on the writing board one finger writes, two fingers scroll, and finished writing scrolls', async ({ page }) => {
  await openHome(page);
  await startPractice(page, { surah: 2, from: 282, to: 282, method: 'canvas' });
  await expect(page.getByTestId('lawh-write-canvas')).toBeVisible();
  const check = page.getByTestId('check-writing-btn');

  await swipeUp(page, [{ x: 120, y: 480, id: 1 }, { x: 240, y: 480, id: 2 }]);
  expect(await top(page)).toBeGreaterThan(20);
  await expect(check).toBeDisabled(); // scrolling left no mark

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await swipeUp(page, [{ x: 200, y: 480, id: 1 }]);
  expect(await top(page)).toBe(0);
  await expect(check).toBeEnabled();

  // Finished writing is only looked at, so one finger scrolls over it.
  await check.click();
  await page.getByTestId('decline-auto-check').click();
  await expect(page.getByTestId('decline-auto-check')).toHaveCount(0);
  await expectScrollsFromEverywhere(page, 'marking');
});

test('the page behind an open sheet stays still', async ({ page }) => {
  await openHome(page);
  await openSurahList(page);
  await page.getByTestId('surah-row-2').click();
  const sheet = page.getByTestId('surah-range-sheet');
  await expect(sheet).toBeVisible();
  await swipeUp(page, [{ x: 200, y: 160, id: 1 }]);
  const box = (await sheet.boundingBox())!;
  await swipeUp(page, [{ x: 100, y: box.y + 30, id: 1 }]);
  await swipeUp(page, [{ x: 200, y: 620, id: 1 }]);
  expect(await top(page)).toBe(0);
});

test('with stylus only on, one finger on the writing board scrolls', async ({ page }) => {
  await openHome(page);
  await page.locator('.bottom-nav').getByRole('button', { name: 'Settings' }).click();
  await openMore(page);
  await page.getByRole('button', { name: 'Stylus only', exact: true }).click();
  await page.locator('.bottom-nav').getByRole('button', { name: 'Home' }).click();
  await startPractice(page, { surah: 2, from: 282, to: 282, method: 'canvas' });
  await swipeUp(page, [{ x: 200, y: 480, id: 1 }]);
  expect(await top(page)).toBeGreaterThan(20);
  await expect(page.getByTestId('check-writing-btn')).toBeDisabled();
});
