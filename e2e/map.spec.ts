import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { openHome } from './helpers';

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

const COUNTS = (JSON.parse(readFileSync('public/data/surahs.json', 'utf8')) as Array<{ n: number; ayahs: number }>).map((s) => s.ayahs);
const go = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true }).first().click();
const square = (page: Page, surah: number) => page.getByTestId(`map-surah-${surah}`);

interface Portion {
  surah: number;
  from: number;
  to: number;
  /** Days from the last practice to the next one. */
  wait: number;
  /** Days since the last practice. */
  ago?: number;
  /** Only practised, with nothing planned. */
  only?: boolean;
}

/** Put practice from earlier days into the app's own storage. */
async function seed(page: Page, portions: Portion[]) {
  await openHome(page);
  await page.evaluate(
    (list) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('quran-scribed');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction(['cards', 'attempts'], 'readwrite');
          const DAY = 86_400_000;
          const now = Date.now();
          list.forEach((p, i) => {
            const range = { surah: p.surah, from: p.from, to: p.to };
            const last = now - (p.ago ?? 1) * DAY + i;
            const id = `seed-${i}`;
            tx.objectStore('attempts').put({
              id, at: last, range, input: 'letters', marks: ['correct'], hintsUsed: 0, rating: 'good',
            });
            if (p.only) return;
            tx.objectStore('cards').put({
              id, range, createdAt: last, due: last + p.wait * DAY, state: 2, stability: 5, stabilityFast: 3, difficulty: 5,
              reps: 2, lapses: 0, scheduledDays: p.wait, learningStep: 0, lastReviewAt: last, scheduleStatus: 'review',
            });
          });
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    portions
  );
  await openHome(page);
  await go(page, 'Progress');
  await expect(page.getByTestId('quran-map')).toBeVisible();
}

const share = (page: Page, surah: number, part: 'fresh' | 'growing' | 'steady' | 'strong') =>
  square(page, surah).evaluate((el, name) => {
    const fill = el.querySelector(`.map-${name}`);
    const all = el.querySelector<HTMLElement>('.map-square')!;
    return fill ? Math.round((fill.getBoundingClientRect().height / all.clientHeight) * 100) : 0;
  }, part);

test('a new user sees an empty map, one kind line and one button, without zeros', async ({ page }) => {
  await openHome(page);
  await go(page, 'Progress');
  await expect(page.getByTestId('progress-line')).toContainText('one square for each surah');
  const map = page.getByTestId('quran-map');
  await expect(map.getByRole('button')).toHaveCount(114);
  await expect(map.locator('.map-fresh, .map-growing, .map-steady, .map-strong')).toHaveCount(0);
  await expect(page.getByTestId('map-key')).toHaveCount(0);
  await expect(square(page, 112)).toHaveAttribute('aria-label', 'Al-Ikhlas: not started');
  await expect(page.getByRole('region', { name: 'Surahs you started' })).toHaveCount(0);
  const text = await page.locator('main').innerText();
  expect(text).not.toMatch(/(^|\s)0(\s|$)|streak|14 days/i);
  await page.getByTestId('progress-start').click();
  await expect(page.getByTestId('quran-map')).toHaveCount(0);
});

test('the first ayah learned shows on the map, even in the longest surah', async ({ page }) => {
  await seed(page, [{ surah: 2, from: 255, to: 255, wait: 2 }]);
  await expect(page.getByTestId('progress-line')).toHaveText('1 ayah learned, 1 surah started');
  await expect(square(page, 2)).toHaveAttribute('aria-label', 'Al-Baqarah: 1 of 286 ayahs learned');
  expect(await share(page, 2, 'fresh')).toBeGreaterThanOrEqual(9);
  await expect(square(page, 2).locator('.map-fresh')).toBeInViewport({ ratio: 1 });
  await expect(square(page, 3).locator('.map-fresh')).toHaveCount(0);
});

test('squares fill by the real share of ayahs, and stages differ without colour', async ({ page }) => {
  await seed(page, [
    { surah: 114, from: 1, to: 6, wait: 30 },
    { surah: 113, from: 1, to: 5, wait: 4 },
    { surah: 67, from: 1, to: 15, wait: 4 },
    { surah: 67, from: 16, to: 21, wait: 20 },
    { surah: 2, from: 1, to: 285, wait: 4 },
  ]);
  await expect(page.getByTestId('progress-line')).toHaveText('317 ayahs learned, 4 surahs started');
  expect(await share(page, 114, 'strong')).toBe(100);
  expect(await share(page, 113, 'fresh')).toBe(100);
  expect(await share(page, 113, 'growing')).toBe(100);
  expect(await share(page, 113, 'strong')).toBe(0);
  expect(Math.abs((await share(page, 67, 'fresh')) - 70)).toBeLessThanOrEqual(2);
  expect(Math.abs((await share(page, 67, 'strong')) - 20)).toBeLessThanOrEqual(2);
  // One ayah is missing, so the square is not full.
  expect(await share(page, 2, 'fresh')).toBeLessThan(95);
  await expect(square(page, 67)).toHaveAttribute('aria-label', 'Al-Mulk: 21 of 30 ayahs learned, 6 strong, 15 growing');
  const paint = (cls: string) => page.locator(cls).first().evaluate((e) => getComputedStyle(e).backgroundImage);
  expect(await paint('.map-fresh')).toContain('repeating-linear-gradient');
  expect(await paint('.map-strong')).toBe('none');
  await expect(page.getByTestId('map-key')).toContainText('Strong (2 weeks+)');
});

test('the map begins where the person began', async ({ page }) => {
  const first = () => page.getByTestId('quran-map').getByRole('button').first().getAttribute('data-surah');
  await seed(page, [{ surah: 1, from: 1, to: 7, wait: 9, ago: 5 }, { surah: 114, from: 1, to: 6, wait: 9, ago: 3 }]);
  expect(await first()).toBe('114');
  await seed(page, [{ surah: 2, from: 1, to: 5, wait: 9, ago: 8 }]);
  expect(await first()).toBe('1');
});

test('a surah shows its learned and due ayahs, one button to practise, and its portions', async ({ page }) => {
  await seed(page, [
    { surah: 67, from: 1, to: 3, wait: 20 },
    { surah: 67, from: 4, to: 6, wait: 3, ago: 5 },
    { surah: 67, from: 8, to: 8, wait: 3, only: true },
  ]);
  await square(page, 67).tap();
  await expect(page.getByRole('heading', { name: 'Al-Mulk' })).toBeVisible();
  await expect(page.getByTestId('surah-progress-line')).toHaveText('7 of 30 ayahs learned · 3 due now');
  await expect(page.getByTestId('surah-ayahs-text')).toHaveText(/Learned: ayahs 1-6 and 8\.\s*Fresh: ayah 8\.\s*Growing: ayahs 4-6\.\s*Strong: ayahs 1-3\.\s*Due now: ayahs 4-6\./);
  const cells = page.locator('[data-ayah-cell]');
  await expect(cells).toHaveCount(30);
  await expect(page.locator('.ayah-cell.is-strong')).toHaveText(['1', '2', '3']);
  await expect(page.locator('.ayah-cell.is-growing')).toHaveText(['4', '5', '6']);
  await expect(page.locator('.ayah-cell.is-fresh')).toHaveText(['8']);
  await expect(page.locator('.ayah-cell.is-due')).toHaveText(['4', '5', '6']);
  await expect(page.getByRole('region', { name: 'Your portions' }).getByRole('listitem')).toHaveCount(2);

  // Another screen and back: the same surah is still open. Back leads to the map.
  await go(page, 'Settings');
  await go(page, 'Progress');
  await expect(page.getByRole('heading', { name: 'Al-Mulk' })).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('quran-map')).toBeVisible();

  await page.getByTestId('started-67').tap();
  await expect(page.getByTestId('surah-practise')).toHaveText('Revise ayahs 4-6');
  await page.getByTestId('surah-practise').tap();
  await expect(page.locator('.practice-topbar')).toBeVisible();
});

test('removing a portion asks first and leaves the ayahs learned', async ({ page }) => {
  await seed(page, [{ surah: 112, from: 1, to: 2, wait: 6 }]);
  await square(page, 112).tap();
  await page.getByTestId('remove-portion-112-1-2').tap();
  await expect(page.getByTestId('remove-portion-sheet')).toContainText('Al-Ikhlas, ayahs 1-2');
  await page.getByTestId('confirm-no').tap();
  await expect(page.getByTestId('remove-portion-112-1-2')).toBeVisible();
  await page.getByTestId('remove-portion-112-1-2').tap();
  await page.getByTestId('confirm-yes').tap();
  await expect(page.getByRole('region', { name: 'Your portions' })).toHaveCount(0);
  await expect(page.getByTestId('surah-progress-line')).toHaveText('2 of 4 ayahs learned');
});

test('the whole Quran learned, one portion for each ayah, is counted right', async ({ page }) => {
  await seed(
    page,
    COUNTS.flatMap((total, i) => Array.from({ length: total }, (_, a) => ({ surah: i + 1, from: a + 1, to: a + 1, wait: 30 })))
  );
  await expect(page.getByTestId('progress-line')).toHaveText('6236 ayahs learned, 114 surahs started');
  expect(await share(page, 2, 'strong')).toBe(100);
  await expect(page.locator('.map-cell.is-full')).toHaveCount(114);
  await square(page, 2).tap();
  await expect(page.getByTestId('surah-progress-line')).toHaveText('All 286 ayahs learned');
  await expect(page.getByRole('region', { name: 'Your portions' }).getByRole('listitem')).toHaveCount(5);
  await page.getByRole('button', { name: 'Show all 286' }).tap();
  await expect(page.getByRole('region', { name: 'Your portions' }).getByRole('listitem')).toHaveCount(286);
});

test('every square is big enough for a finger and nothing is wider than the phone', async ({ page }) => {
  await seed(page, [{ surah: 114, from: 1, to: 6, wait: 3 }]);
  const small = await page.locator('.map-cell').evaluateAll((all) =>
    all.map((e) => e.getBoundingClientRect()).filter((r) => r.width < 44 || r.height < 44 || r.left < 0 || r.right > window.innerWidth).length
  );
  expect(small).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test.describe('on a computer', () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false });

  test('names stand under the squares, and the arrow keys move through the map as it is shown', async ({ page }) => {
    await openHome(page);
    await go(page, 'Progress');
    await expect(square(page, 114).locator('.map-name')).toHaveText('An-Nas');
    await expect(square(page, 114).locator('.map-name')).toBeVisible();
    await expect(page.locator('.map-cell[tabindex="0"]')).toHaveCount(1);
    await square(page, 114).focus();
    await page.keyboard.press('ArrowRight');
    await expect(square(page, 113)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(square(page, 104)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Al-Humazah' })).toBeVisible();
    await expect(page.getByTestId('surah-practise')).toHaveText('Learn ayahs 1-3');
  });
});
