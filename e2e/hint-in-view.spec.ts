import { expect, test, type Page } from '@playwright/test';
import { solution } from '../src/compose/index';
import { ayahWords, completeLettersAyah, drawStroke, fakeMeanings, openHome, seed, startPractice, typeWordKeys } from './helpers';

const DAY = 86_400_000;
const by = (page: Page, id: string) => page.getByTestId(id);
const space = (page: Page) => by(page, 'kb-space').dispatchEvent('pointerdown');

/** Two frames: the first one brings the word in sight. */
const settle = (page: Page) =>
  page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** Al-Insan 5-9 in one go, with ayahs 5-8 written: the first word of ayah 9 is next. */
async function longWriting(page: Page, style: 'guided' | 'memory' = 'guided'): Promise<void> {
  await openHome(page);
  await seed(page, [{ surah: 76, from: 5, to: 9 }], Date.now() - 5 * DAY);
  await page.reload();
  await by(page, 'due-start').click();
  await expect(by(page, 'together-head')).toContainText('Write ayahs 5-9');
  await by(page, 'practice-options-btn').click();
  await by(page, `opt-feedback-${style}`).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-backdrop')).toHaveCount(0);
  for (const ayah of [5, 6, 7, 8]) {
    await completeLettersAyah(page, ayahWords(76, ayah));
    await space(page);
  }
  await expect(by(page, 'compose-word-29')).toHaveAttribute('aria-current', 'true');
  // The first-time note about the small signs lies over the top of the page.
  if (style === 'guided') await by(page, 'auto-signs-dismiss-btn').click();
  await expect(by(page, 'auto-signs-tip')).toHaveCount(0);
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  await settle(page);
}

const wordTop = (page: Page) => page.locator('.compose-word.is-active').evaluate((el) => el.getBoundingClientRect().top);

/** The hint and its word are in the free part of the screen, side by side, and the hint covers no writing. */
async function expectHintBesideWord(page: Page): Promise<void> {
  await expect(by(page, 'compose-hint-strip')).toBeVisible();
  await settle(page);
  const seen = await page.evaluate(() => {
    const at = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    const strip = at('.compose-hint-strip');
    const word = at('.compose-word.is-active');
    const dock = at('.kb-dock');
    const cue = document.querySelector('.is-together .cue-group')?.getBoundingClientRect().bottom ?? 0;
    return {
      hintBelowBar: strip.top >= Math.max(at('.practice-topbar').bottom, cue) - 1,
      wordAboveKeys: word.bottom <= (dock.top < 60 ? innerHeight : dock.top) + 1,
      nextToEachOther: strip.bottom <= word.top + 1 && word.top - strip.bottom < 24,
      insideWidth: strip.left >= 0 && strip.right <= innerWidth,
      covered: [...document.querySelectorAll('.compose-word')].filter((w) => {
        const r = w.getBoundingClientRect();
        return r.bottom > strip.top + 1 && r.top < strip.bottom - 1 && r.right > strip.left && r.left < strip.right;
      }).length,
    };
  });
  expect(seen).toEqual({ hintBelowBar: true, wordAboveKeys: true, nextToEachOther: true, insideWidth: true, covered: 0 });
}

test.describe('Hint far down a long writing', () => {
  test.use({ viewport: { width: 412, height: 780 }, hasTouch: true, isMobile: true });

  for (const style of ['guided', 'memory'] as const) {
    test(`the meaning, then the word, appear beside the word being written (${style})`, async ({ page }) => {
      await fakeMeanings(page);
      await longWriting(page, style);
      const top = await wordTop(page);
      await by(page, 'hint-btn').tap();
      await expect(by(page, 'hint-meaning')).toHaveText('meaning 1');
      await expectHintBesideWord(page);
      expect(Math.abs((await wordTop(page)) - top)).toBeLessThanOrEqual(1); // the word did not move
      await by(page, 'hint-btn').tap();
      await expect(by(page, 'compose-hint-text')).toHaveText(ayahWords(76, 9)[0]!.h!);
      await expectHintBesideWord(page);
      expect(Math.abs((await wordTop(page)) - top)).toBeLessThanOrEqual(1);
      await expect(by(page, 'hint-btn')).toContainText('1');

      // Typing goes on at the same word, with the hint still there. The next word closes the room again.
      await completeLettersAyah(page, ayahWords(76, 9).slice(0, 1));
      await expect(by(page, 'compose-word-29')).toHaveText(/\S/);
      await expectHintBesideWord(page);
      await space(page);
      await expect(by(page, 'compose-hint-strip')).toHaveCount(0);
      expect(await page.locator('.compose-word[style*="margin"]').count()).toBe(0);

      // A word with letters already, then the last word of all.
      await typeWordKeys(page, solution(ayahWords(76, 9)[1]!, 'letters').slice(0, 2));
      await by(page, 'hint-btn').tap();
      await expectHintBesideWord(page);
      await expect(by(page, 'compose-word-30')).toHaveText(/\S/);
      await typeWordKeys(page, solution(ayahWords(76, 9)[1]!, 'letters').slice(2));
      await space(page);
      await completeLettersAyah(page, ayahWords(76, 9).slice(2, -1));
      await space(page);
      await by(page, 'hint-btn').tap();
      await by(page, 'hint-btn').tap();
      await expect(by(page, 'compose-hint-text')).toHaveText(ayahWords(76, 9).at(-1)!.h!);
      await expectHintBesideWord(page);
    });
  }

  test('also when the keys were turned to another part, or the page was scrolled away', async ({ page }) => {
    await longWriting(page);
    await by(page, 'part-next-btn').click();
    await expect(by(page, 'part-indicator')).toHaveText('7 / 7');
    await by(page, 'hint-btn').tap();
    await expect(by(page, 'part-indicator')).toHaveText('6 / 7'); // the keys for this word
    await expectHintBesideWord(page);
    await by(page, 'hint-close-btn').click();
    await expect(by(page, 'compose-hint-strip')).toHaveCount(0);

    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await by(page, 'hint-btn').tap();
    await expectHintBesideWord(page);
    await expect(by(page, 'hint-btn')).toContainText('1');
    // The writing can still be scrolled freely.
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await settle(page);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('for a word in the middle, chosen again', async ({ page }) => {
    await longWriting(page, 'memory');
    await by(page, 'compose-word-12').click();
    await settle(page);
    const top = await wordTop(page);
    await by(page, 'hint-btn').tap();
    await expectHintBesideWord(page);
    expect(Math.abs((await wordTop(page)) - top)).toBeLessThanOrEqual(1);
  });

  test('with the translation open: it is read in full, and the word stays in sight', async ({ page }) => {
    await longWriting(page);
    await by(page, 'together-cue').click();
    const cue = page.locator('.cue-group');
    await settle(page);
    await expect(page.locator('.cue-line-en')).toBeInViewport({ ratio: 1 });
    const cut = () => page.locator('.cue-line-en').evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(await cut()).toBeLessThanOrEqual(1);
    await by(page, 'hint-btn').tap();
    await expectHintBesideWord(page);

    // On a small phone a longer one may be cut, but then a tap opens it.
    await page.setViewportSize({ width: 360, height: 640 });
    await settle(page);
    if ((await cut()) > 1) {
      await cue.click();
      await expect.poll(cut).toBeLessThanOrEqual(1);
    }
  });
});

test('one long ayah on a small phone: the hint is beside the word', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openHome(page);
  await startPractice(page, { surah: 2, from: 282, to: 282 });
  const words = ayahWords(2, 282);
  // Keys of a part where nothing is written yet: Hint brings back those of the word.
  await by(page, 'part-next-btn').click();
  await by(page, 'hint-btn').click();
  await expect(by(page, 'compose-hint-text')).toHaveText(words[0]!.h!);

  await completeLettersAyah(page, words.slice(0, 30));
  await space(page);
  await by(page, 'hint-btn').click();
  await expect(by(page, 'compose-hint-text')).toHaveText(words[30]!.h!);
  await expectHintBesideWord(page);
});

for (const [name, width, height, scale] of [
  ['computer', 1280, 800, 100],
  ['small phone', 360, 640, 100],
  ['larger text', 412, 780, 130],
  ['phone on its side', 780, 360, 100],
] as const) {
  test(`${name}: the hint is beside the word`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript((scale) => {
      document.addEventListener('DOMContentLoaded', () => (document.documentElement.style.fontSize = `${scale}%`));
    }, scale);
    await longWriting(page);
    await by(page, 'hint-btn').click();
    await expectHintBesideWord(page);
    await expect(by(page, 'kb-check')).toBeInViewport({ ratio: 1 });
  });
}

test('handwriting: the hint stays in sight above the tablet, also far down and after many hints', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openHome(page);
  await startPractice(page, { surah: 2, from: 282, to: 282, method: 'canvas' });
  await drawStroke(page);
  const strip = by(page, 'nonletters-hint-strip');
  const words = ayahWords(2, 282);
  for (let i = 0; i < 8; i += 1) {
    await by(page, 'hint-btn').click();
    await expect(strip).toContainText(words[i]!.h!);
  }
  const inside = () =>
    strip.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const text = el.querySelector('.compose-hint-text')!;
      const t = document.createRange();
      t.selectNodeContents(text);
      const words = t.getBoundingClientRect();
      return r.top >= document.querySelector('.practice-topbar')!.getBoundingClientRect().bottom && r.bottom < innerHeight / 2 && words.left >= 0 && words.right <= innerWidth;
    });
  expect(await inside()).toBe(true);
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  expect(await inside()).toBe(true);
});
