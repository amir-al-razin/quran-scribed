import { expect, test, type Page } from '@playwright/test';
import { fakeAudio, openHome, openMushafPage, sound } from './helpers';

test.use({ viewport: { width: 360, height: 600 }, hasTouch: true, isMobile: true });

const go = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true }).first().click();

/** A real finger, through the given places. */
async function finger(page: Page, path: Array<[number, number]>) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: string, at?: [number, number]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at[0], y: at[1], id: 1 }] : [] } as never);
  await send('touchStart', path[0]);
  for (let i = 1; i < path.length; i += 1) {
    const [a, b] = [path[i - 1]!, path[i]!];
    for (let k = 1; k <= 6; k += 1) await send('touchMove', [a[0] + ((b[0] - a[0]) * k) / 6, a[1] + ((b[1] - a[1]) * k) / 6]);
  }
  await send('touchEnd');
  await cdp.detach();
}
const swipe = (page: Page, dx: number, dy = 0, x = dx > 0 ? 90 : 270, y = 350) => finger(page, [[x, y], [x + dx, y + dy]]);

/** The page with this number is there, at rest, in its own writing. */
async function onPage(page: Page, n: number) {
  await expect(page.getByTestId('mushaf-meta')).toContainText(`Page ${n}`);
  await expect(page.getByTestId('mushaf-sheet')).toHaveAttribute('data-page', String(n));
  await expect(page.getByTestId('mushaf-sheet')).toHaveAttribute('data-font-ready', 'true');
  await expect(page.locator('.mushaf-pager.is-moving')).toHaveCount(0);
}
async function openMushaf(page: Page, n: number) {
  await openHome(page);
  await go(page, 'Mushaf');
  await openMushafPage(page, n);
  await onPage(page, n);
}
const controls = (page: Page) => page.getByTestId('mushaf-controls');
const nav = (page: Page) => page.locator('.bottom-nav');
const words = (page: Page) => page.locator('.is-current .mushaf-word');
const top = (page: Page) => page.evaluate(() => Math.round(window.scrollY));
/** Where every word stands on the page, whatever the scroll. */
const places = (page: Page) =>
  words(page).evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().top + window.scrollY)));

test('a swipe to the right opens the next page, and to the left the one before', async ({ page }) => {
  await openMushaf(page, 3);
  await swipe(page, 180);
  await onPage(page, 4);
  await swipe(page, 180);
  await onPage(page, 5);
  await swipe(page, -180);
  await onPage(page, 4);
});

test('a slanted scroll, a swipe from the edge and a pull taken back do not turn the page', async ({ page }) => {
  await openMushaf(page, 3);
  await swipe(page, 55, -110, 90, 400);
  await expect.poll(() => top(page)).toBeGreaterThan(20);
  await swipe(page, 150, -100, 90, 400); // neither clearly sideways nor up
  await swipe(page, 200, 0, 8); // this one belongs to the phone's Back gesture
  await swipe(page, -200, 0, 354);
  await finger(page, [[90, 350], [230, 350], [110, 350]]);
  // Had any of them turned the page, this good swipe would not end on page 4.
  await expect(page.locator('.mushaf-pager.is-moving')).toHaveCount(0);
  await expect(page.getByTestId('mushaf-meta')).toContainText('Page 3');
  await swipe(page, 180);
  await onPage(page, 4);
});

test('a finger moving up scrolls from any place on the page', async ({ page }) => {
  await openMushaf(page, 3);
  for (const y of [150, 330, 500]) {
    for (const x of [12, 180, 348]) {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await expect.poll(() => top(page)).toBe(0);
      await swipe(page, 0, -110, x, y);
      await expect.poll(() => top(page), `from ${x},${y}`).toBeGreaterThan(20);
    }
  }
  await onPage(page, 3);
});

test('the first and the last page stay when there is nothing beyond them', async ({ page }) => {
  await openMushaf(page, 1);
  await swipe(page, -180);
  await onPage(page, 1);
  await openMushafPage(page, 604);
  await swipe(page, 180);
  await onPage(page, 604);
});

test('the buttons go away while reading and one tap brings them back, and no word moves', async ({ page }) => {
  await openMushaf(page, 3);
  await expect(controls(page)).toBeVisible();
  await expect(nav(page)).toBeVisible();
  await swipe(page, 180);
  await onPage(page, 4);
  await expect(controls(page)).toBeHidden();
  await expect(nav(page)).toBeHidden();
  for (const text of ['Al-Baqarah', 'Juz 1', 'Page 4']) await expect(page.getByTestId('mushaf-meta')).toContainText(text);
  await expect(page.getByTestId('mushaf-meta')).toBeInViewport({ ratio: 1 });

  const before = await places(page);
  await expect(page.getByTestId('mushaf-tip')).toHaveText('Tap an empty place to see the buttons again.');
  await page.touchscreen.tap(5, 300);
  await expect(controls(page)).toBeVisible();
  await expect(nav(page)).toBeVisible();
  expect(await places(page)).toEqual(before);

  await swipe(page, 0, -90, 180, 420);
  await expect(controls(page)).toBeHidden();
  expect(await places(page)).toEqual(before);
});

test('a tap on a word offers Listen and Practise, also while the buttons are away', async ({ page }) => {
  await openMushaf(page, 3);
  await swipe(page, 180);
  await onPage(page, 4);
  await words(page).nth(6).tap();
  const bar = page.getByTestId('mushaf-selected');
  await expect(bar).toContainText('Al-Baqarah');
  await expect(controls(page)).toBeHidden();
  await expect(bar.getByRole('button', { name: 'Listen' })).toBeVisible();
  await bar.getByRole('button', { name: 'Practise' }).tap();
  await expect(page.locator('.practice-topbar')).toBeVisible();
});

test('a covered page keeps its buttons near, and stays covered on the next page', async ({ page }) => {
  await openMushaf(page, 3);
  await page.getByRole('button', { name: 'Cover page for recall' }).tap();
  await swipe(page, 180);
  await onPage(page, 4);
  await expect(page.locator('.is-current .mushaf-sheet')).toHaveClass(/is-covered/);
  await page.getByRole('button', { name: 'Uncover page' }).tap();
  await expect(page.locator('.is-current .mushaf-sheet')).not.toHaveClass(/is-covered/);
});

test('the page and a chosen ayah are still there after another screen', async ({ page }) => {
  await openMushaf(page, 50);
  await words(page).first().tap();
  const name = await page.getByTestId('mushaf-selected').locator('.mushaf-banner-name').innerText();
  await go(page, 'Settings');
  await go(page, 'Mushaf');
  await onPage(page, 50);
  await expect(page.getByTestId('mushaf-selected').locator('.mushaf-banner-name')).toHaveText(name.replace(/\s+/g, ' '), {
    useInnerText: true,
  });
});

test('one place to go to a surah, a page or a juz', async ({ page }) => {
  await openMushaf(page, 3);
  await page.getByTestId('mushaf-goto-btn').tap();
  await page.getByTestId('mushaf-surah-search').fill('30');
  await expect(page.getByTestId('goto-page-30')).toBeVisible();
  await expect(page.getByTestId('mushaf-surah-row-30')).toBeVisible();
  await page.getByTestId('goto-juz-30').tap();
  await onPage(page, 582);
  await expect(page.getByTestId('mushaf-meta')).toContainText('Juz 30');
  await page.getByTestId('mushaf-goto-btn').tap();
  await page.getByTestId('mushaf-surah-search').fill('Mulk');
  await page.getByTestId('mushaf-surah-search').press('Enter');
  await onPage(page, 562);
});

test('the pages beside this one are ready before they are asked for', async ({ page }) => {
  await openMushaf(page, 100);
  for (const n of [99, 101]) {
    await expect(page.locator(`.mushaf-sheet[data-page="${n}"]`)).toHaveAttribute('data-font-ready', 'true');
  }
  // They are only for the eye of the next swipe, not for a screen reader or the Tab key.
  await expect(page.locator('.mushaf-place:not(.is-current)')).toHaveCount(2);
  await expect(page.locator('.mushaf-place:not(.is-current):not([inert])')).toHaveCount(0);
});

test('a page never shows in a wrong font while its own is on the way', async ({ page }) => {
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  await page.context().route(/hafs\/v1\/woff2\/p300\.woff2/, async (route) => {
    await gate;
    await route.continue().catch(() => {});
  });
  await openHome(page);
  await go(page, 'Mushaf');
  await page.getByTestId('mushaf-goto-btn').tap();
  await page.getByTestId('mushaf-surah-search').fill('300');
  await page.getByTestId('goto-page-300').tap();
  await expect(page.getByTestId('mushaf-sheet')).toHaveText('Loading page 300...');
  await expect(words(page)).toHaveCount(0);
  release();
  await onPage(page, 300);
  await expect(page.locator('.is-current .mushaf-line').first()).toHaveCSS('font-family', /300/);
});

test('without its font a page shows the same words in the plain font and says so', async ({ page }) => {
  await page.context().route(/hafs\/v1\/woff2\/p300\.woff2/, (route) => route.abort());
  await openHome(page);
  await go(page, 'Mushaf');
  await page.getByTestId('mushaf-goto-btn').tap();
  await page.getByTestId('mushaf-surah-search').fill('300');
  await page.getByTestId('goto-page-300').tap();
  await expect(page.getByTestId('mushaf-plain-note')).toBeVisible();
  // Real letters, not the codes that only the page's own font can draw.
  const first = words(page).first();
  expect(await first.innerText()).toBe(await first.getAttribute('aria-label'));
  await page.context().unroute(/hafs\/v1\/woff2\/p300\.woff2/);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await onPage(page, 300);
  await expect(page.getByTestId('mushaf-plain-note')).toHaveCount(0);
});

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`pages ${reducedMotion === 'reduce' ? 'change at once' : 'glide'} with motion set to ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await openMushaf(page, 3);
    await page.evaluate(() => {
      const w = window as unknown as { glides: number };
      w.glides = 0;
      document.addEventListener('transitionrun', (e) => {
        if ((e.target as Element).classList.contains('mushaf-track')) w.glides += 1;
      });
    });
    await swipe(page, 150);
    await onPage(page, 4);
    const glides = await page.evaluate(() => (window as unknown as { glides: number }).glides);
    if (reducedMotion === 'reduce') expect(glides).toBe(0);
    else expect(glides).toBeGreaterThan(0);
  });
}

test('the page follows the sound to the next page', async ({ page }) => {
  await fakeAudio(page, 4);
  await openMushaf(page, 603);
  await words(page).last().tap();
  await page.getByTestId('mushaf-listen-ayah').tap();
  await onPage(page, 604);
  await expect(page.locator('.is-current .is-marked').first()).toHaveAttribute('data-ayah', '112:1');
  await expect(page.getByTestId('mushaf-player')).toContainText('Al-Ikhlas');
});

test('the bar with the sound does not cover the ayah being read', async ({ page }) => {
  await fakeAudio(page, 3);
  await openMushaf(page, 3);
  const refs = await words(page).evaluateAll((all) => [...new Set(all.map((e) => (e as HTMLElement).dataset.ayah!))]);
  const [before, last] = refs.slice(-2) as [string, string];
  const place = (ref: string) =>
    page.evaluate((r) => {
      const marked = [...document.querySelectorAll<HTMLElement>('.is-current .is-marked')];
      const bar = document.querySelector('[data-testid="mushaf-player"]');
      if (!bar || marked.length === 0 || marked[0]!.dataset.ayah !== r) return 'waiting';
      const end = Math.max(...marked.map((e) => e.getBoundingClientRect().bottom));
      return end <= bar.getBoundingClientRect().top ? 'clear' : 'covered';
    }, ref);
  // Both stand at the bottom, where the bar comes: the ayah that was tapped, and the one after it.
  await page.locator(`.is-current [data-ayah="${before}"]`).first().tap();
  await page.getByTestId('mushaf-listen-ayah').tap();
  for (const ref of [before, last]) await expect.poll(() => place(ref), { intervals: [50] }).toBe('clear');
});

test('a page turned by hand stays while the sound goes on, and one tap returns to the sound', async ({ page }) => {
  await fakeAudio(page, 4);
  await openMushaf(page, 604);
  await page.locator('.is-current [data-ayah="114:1"]').first().tap();
  await page.getByTestId('mushaf-listen-ayah').tap();
  await expect(page.getByTestId('mushaf-player')).toContainText('ayah 1');
  await swipe(page, -180);
  await onPage(page, 603);
  await expect(page.getByTestId('mushaf-back-to-sound')).toContainText(/ayah [2-6]/);
  expect((await sound(page)).playing).toBe(true);
  await expect(page.getByTestId('mushaf-meta')).toContainText('Page 603');
  await page.getByTestId('mushaf-back-to-sound').tap();
  await onPage(page, 604);
  await expect(page.getByTestId('mushaf-player')).toBeVisible();
  await page.getByTestId('mushaf-stop').tap();
  await expect(page.getByTestId('mushaf-player')).toHaveCount(0);
});

test.describe('on a computer', () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false });

  test('arrow keys and arrow buttons turn the page as in a mushaf, and the buttons stay', async ({ page }) => {
    await openMushaf(page, 3);
    await page.keyboard.press('ArrowLeft');
    await onPage(page, 4);
    await page.keyboard.press('ArrowRight');
    await onPage(page, 3);
    await page.getByRole('button', { name: 'Next page' }).click();
    await onPage(page, 4);
    await page.getByRole('button', { name: 'Previous page' }).click();
    await onPage(page, 3);
    await page.mouse.wheel(0, 200);
    await page.mouse.click(1100, 500);
    await expect(controls(page)).toBeVisible();
    // The next page lies on the left, so its button does as well.
    const x = async (name: string) => (await page.getByRole('button', { name }).boundingBox())!.x;
    expect(await x('Next page')).toBeLessThan(await x('Previous page'));
  });
});

test('a tap at any edge, also where the bottom bar was, brings the buttons back', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); // tall enough to leave room under the page
  await openMushaf(page, 3);
  const before = await places(page);
  for (const [x, y] of [[195, 834], [40, 800], [6, 400], [384, 400]] as const) {
    await swipe(page, 180);
    await onPage(page, 4);
    await swipe(page, -180);
    await onPage(page, 3);
    await expect(nav(page)).toBeHidden();
    await finger(page, [[x, y]]);
    await expect(nav(page)).toBeVisible();
    await expect(controls(page)).toBeVisible();
  }
  expect(await places(page)).toEqual(before);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
