import { expect, test, type Page } from '@playwright/test';
import { drawStroke, openHome, openMore, openSurahList, openSurahSheet, startPractice, typeWordKeys } from './helpers';

/** Settings, Home, unfinished work, names and the size of the ayah, on the smallest phone. */
test.use({ viewport: { width: 360, height: 740 } });

const by = (page: Page, id: string) => page.getByTestId(id);
const go = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true }).first().click();
const unfinished = (page: Page) => page.getByRole('region', { name: 'Unfinished draft' });
const noSideways = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
const homeShown = (page: Page) => expect(by(page, 'choose-surah')).toBeVisible();

/** A finished practice from an hour ago, due at the given time. */
async function seedCard(page: Page, surah: number, ayah: number, due: number): Promise<void> {
  await page.evaluate(
    ({ surah, ayah, due }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('quran-scribed');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction(['cards', 'attempts'], 'readwrite');
          const id = `${surah}:${ayah}-${ayah}`;
          const range = { surah, from: ayah, to: ayah };
          const at = Date.now() - 3_600_000;
          tx.objectStore('attempts').put({ id, at, range, input: 'letters', marks: ['correct'], hintsUsed: 0, rating: 'good' });
          tx.objectStore('cards').put({
            id, range, createdAt: at, due, state: 2, stability: 1, stabilityFast: 1, difficulty: 5,
            reps: 1, lapses: 0, scheduledDays: 1, learningStep: 0, lastReviewAt: at, scheduleStatus: 'review',
          });
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { surah, ayah, due }
  );
}

test.describe('Settings', () => {
  test('shows the everyday ones first, in plain words, and the rest under More', async ({ page }) => {
    await openHome(page);
    await go(page, 'Settings');
    for (const id of ['settings-plan', 'settings-reminder', 'settings-reciter-btn', 'settings-more']) {
      await expect(by(page, id)).toBeVisible();
    }
    // The way to More shows without scrolling.
    const nav = (await page.locator('.bottom-nav').boundingBox())!;
    expect((await by(page, 'settings-more').boundingBox())!.y).toBeLessThan(nav.y - 20);
    for (const name of ['English', 'Bangla', 'Light', 'Dark', 'Ink', 'Lapis', 'Plum']) {
      await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
    }
    await expect(by(page, 'export-backup-btn')).toHaveCount(0);
    await noSideways(page);
    const words = await page.locator('main').innerText();
    await openMore(page);
    await noSideways(page);
    for (const text of [words, await page.locator('main').innerText()]) {
      expect(text).not.toMatch(/\.ics|open-tab|page fonts|cached|runtime|\bmerge\b|prefetch/i);
    }
    // Backup comes first here; help, privacy and credits are still in the app.
    await expect(page.locator('main h2').first()).toHaveText('Backup');
    await expect(page.getByRole('link', { name: 'Read: Privacy' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Report: Report a problem' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Credits and sources' })).toContainText('Quran.com');
  });

  test('every choice under More is saved', async ({ page }) => {
    await openHome(page);
    await go(page, 'Settings');
    await openMore(page);
    const choice = (label: string, value: string) =>
      page.getByRole('radiogroup', { name: label }).getByRole('button', { name: value, exact: true });
    const picks = [
      ['What you write', 'Letters and marks'],
      ['Feedback style', 'Guided'],
      ['Vibrate on key press', 'Off'],
      ['Automatic check', 'Off'],
      ['Write with', 'Stylus only'],
    ] as const;
    for (const [label, value] of picks) {
      await choice(label, value).click();
      await expect(choice(label, value)).toHaveAttribute('aria-pressed', 'true');
    }
    await openHome(page);
    await go(page, 'Settings');
    await openMore(page);
    for (const [label, value] of picks) await expect(choice(label, value)).toHaveAttribute('aria-pressed', 'true');
  });

  test('Back leaves More for Settings, and a tab press remembers More', async ({ page }) => {
    await openHome(page);
    await go(page, 'Settings');
    await openMore(page);
    await go(page, 'Progress');
    await go(page, 'Settings');
    await expect(page.getByRole('heading', { name: 'More', exact: true })).toBeVisible();
    await page.goBack();
    await expect(by(page, 'settings-more')).toBeVisible();
    await openMore(page);
    await by(page, 'screen-back').click();
    await expect(by(page, 'settings-more')).toBeVisible();
    await go(page, 'Home');
    await homeShown(page);
  });
});

test.describe('Home', () => {
  test('a new user starts in one tap', async ({ page }) => {
    await openHome(page);
    await expect(by(page, 'home-intro')).toBeVisible();
    await expect(by(page, 'surah-search-input')).toHaveCount(0);
    await by(page, 'home-start-112').click();
    await expect(by(page, 'read-stage')).toBeVisible();
    await expect(by(page, 'practice-ref')).toContainText('Al-Ikhlas');
  });

  test('Back closes the sheet, then the list, then nothing is left behind', async ({ page }) => {
    await openHome(page);
    await openSurahSheet(page, 112);
    await page.goBack();
    await expect(by(page, 'surah-range-sheet')).toHaveCount(0);
    await expect(by(page, 'surah-search-input')).toHaveValue('112');
    await page.goBack();
    await homeShown(page);

    // Straight from the open sheet into practice, one Back is Home again.
    await openSurahSheet(page, 112);
    await by(page, 'start-practice-btn').click();
    await expect(page.locator('.practice-topbar')).toBeVisible();
    await page.goBack();
    await homeShown(page);
  });

  test('what is due and what comes next go by the name of the surah', async ({ page }) => {
    await openHome(page);
    await seedCard(page, 112, 1, Date.now() - 60_000);
    await seedCard(page, 113, 2, Date.now() + 3 * 86_400_000);
    await page.reload();
    await expect(page.getByRole('region', { name: 'Revision queue' })).toContainText('Al-Ikhlas, ayah 1');
    await expect(page.getByRole('region', { name: 'Coming up' })).toContainText('Al-Falaq, ayah 2');
    expect(await page.locator('main').innerText()).not.toMatch(/\b11[23]:\d/);
    await noSideways(page);
    await by(page, 'due-start').click();
    await expect(by(page, 'practice-ref')).toContainText('Al-Ikhlas');
  });
});

test.describe('Unfinished', () => {
  test('looking at an ayah leaves nothing, hiding words does', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1, readFirst: true });
    await expect(by(page, 'read-stage')).toBeVisible();
    await page.goBack();
    await homeShown(page);
    await expect(unfinished(page)).toHaveCount(0);
    await page.reload();
    await homeShown(page);
    await expect(unfinished(page)).toHaveCount(0);

    await startPractice(page, { surah: 112, from: 1, to: 1, readFirst: true });
    await by(page, 'hide-more-btn').click();
    await page.goBack();
    await expect(unfinished(page)).toContainText('Al-Ikhlas, ayah 1');
    await page.reload();
    await expect(unfinished(page)).toContainText('Al-Ikhlas, ayah 1');
  });

  test('a stroke counts, the empty board does not', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1, method: 'canvas' });
    await page.goBack();
    await homeShown(page);
    await expect(unfinished(page)).toHaveCount(0);
    await startPractice(page, { surah: 112, from: 1, to: 1, method: 'canvas' });
    await drawStroke(page);
    await page.goBack();
    await expect(unfinished(page)).toBeVisible();
  });

  test('Settings and back shows the ayah that was only opened', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 113, from: 2, to: 3, readFirst: true });
    await page.goBack();
    await go(page, 'Settings');
    await go(page, 'Practise');
    await expect(by(page, 'practice-ref')).toContainText('Al-Falaq');
    await expect(by(page, 'practice-ref')).toContainText('ayahs 2-3');
  });

  test('looking at another ayah does not lose the letters already written', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });
    await typeWordKeys(page, ['L:ق', 'L:ل']);
    await page.goBack();
    await expect(unfinished(page)).toContainText('Al-Ikhlas, ayah 1');
    await startPractice(page, { surah: 113, from: 1, to: 1, readFirst: true });
    await page.goBack();
    await expect(unfinished(page)).toContainText('Al-Ikhlas, ayah 1');
    await page.reload();
    await unfinished(page).getByRole('button', { name: 'Resume' }).click();
    await expect(by(page, 'compose-word-0')).toContainText('قل');
  });
});

test.describe('Names and the size of the ayah', () => {
  test('the longest names fit the practice bar while reading and writing', async ({ page }) => {
    await openHome(page);
    for (const [surah, from, to, name] of [
      [74, 31, 35, 'Al-Muddaththir'],
      [83, 10, 36, 'Al-Mutaffifin'],
      [2, 282, 286, 'Al-Baqarah'],
    ] as const) {
      for (const readFirst of [true, false]) {
        await startPractice(page, { surah, from, to, readFirst });
        const ref = by(page, 'practice-ref');
        await expect(ref).toContainText(name);
        await expect(ref).toContainText(`ayahs ${from}-${to}`);
        const cut = await ref.evaluate((el) =>
          [el, ...el.querySelectorAll('*')].some((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')
        );
        expect(cut, `${name} is cut`).toBe(false);
        await noSideways(page);
        const small = await page.locator('.practice-topbar button:visible').evaluateAll((els) =>
          els.map((e) => e.getBoundingClientRect()).filter((r) => r.width < 43.5 || r.height < 43.5 || r.right > window.innerWidth).length
        );
        expect(small).toBe(0);
        await page.goBack();
        await homeShown(page);
      }
    }
  });

  const size = (page: Page) => page.locator('.read-ayah').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  const scrolls = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);

  test('short ayahs are large, a middle one fits, and a very long one stays readable', async ({ page }) => {
    await openHome(page);
    const sizes: number[] = [];
    for (const [surah, ayah] of [[112, 1], [63, 10], [2, 282]] as const) {
      await startPractice(page, { surah, from: ayah, to: ayah, readFirst: true });
      await expect(by(page, 'read-stage')).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      if (ayah === 282) await expect.poll(() => size(page)).toBe(28);
      else await expect.poll(() => scrolls(page)).toBeLessThanOrEqual(1);
      sizes.push(await size(page));
      await page.goBack();
      await homeShown(page);
    }
    expect(sizes[0]).toBeGreaterThan(48);
    expect(sizes[1]).toBeGreaterThan(28);
    expect(sizes[1]).toBeLessThan(sizes[0]!);
  });

  test('hiding words moves nothing', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 63, from: 10, to: 10, readFirst: true });
    await expect(by(page, 'read-stage')).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await expect.poll(() => scrolls(page)).toBeLessThanOrEqual(1);
    const box = () => page.locator('.read-ayah').evaluate((el) => [el.clientHeight, parseFloat(getComputedStyle(el).fontSize)]);
    const before = await box();
    for (let i = 0; i < 3; i += 1) {
      await by(page, 'hide-more-btn').click();
      expect(await box()).toEqual(before);
    }
  });
});

test('the list keeps its search when you leave and return', async ({ page }) => {
  await openHome(page);
  await openSurahList(page);
  await by(page, 'surah-search-input').fill('Falaq');
  await go(page, 'Mushaf');
  await go(page, 'Home');
  await expect(by(page, 'surah-search-input')).toHaveValue('Falaq');
  await expect(by(page, 'surah-row-113')).toBeVisible();
});
