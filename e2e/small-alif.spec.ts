import { expect, test, type Page } from '@playwright/test';
import { clustersToKeys, solution, textToClusters } from '../src/compose/index';
import type { ComposeLevel } from '../src/types';
import { ayahWords, checkLetters, openHome, openMore, startPractice, typeWordKeys } from './helpers';

const note = (word: string) => `In the mushaf, the alif in ${word} is written small, above the letter.`;
const space = (page: Page) => page.getByTestId('kb-space').dispatchEvent('pointerdown');

/** 2:2 begins with a word that has a small alif. Write it with a full one, and the rest as usual. */
async function writeAyah(page: Page, first: string, level: ComposeLevel): Promise<void> {
  await typeWordKeys(page, clustersToKeys(textToClusters(first, true)));
  for (const w of ayahWords(2, 2).slice(1)) {
    await space(page);
    await typeWordKeys(page, solution(w, level));
  }
}

async function choose(page: Page, option: string): Promise<void> {
  await page.getByTestId('practice-options-btn').click();
  await page.getByTestId(option).click();
  await page.keyboard.press('Escape');
}

/** Bring in settings the way a user does, from a backup. */
async function restore(page: Page, settings: object): Promise<void> {
  await openHome(page);
  await page.locator('.sidebar').getByRole('button', { name: 'Settings' }).click();
  await openMore(page);
  const file = { app: 'quran-scribe', schemaVersion: 1, exportedAt: 1, cards: [], attempts: [], settings };
  await page.getByTestId('import-backup-input').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file), 'utf8'),
  });
  await page.getByTestId('restore-add').click();
  await expect(page.getByTestId('backup-status')).toContainText('Restored');
}

test.describe('A full alif typed for a small one', () => {
  test('letters: right, explained once, and not again after a reload', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openHome(page);
    await startPractice(page, { surah: 2, from: 2, to: 2 });
    await writeAyah(page, 'ذالك', 'letters');
    await checkLetters(page);
    await expect(page.getByTestId('check-status')).toContainText('Every word right');
    // Shown as the mushaf writes it.
    await expect(page.getByTestId('check-word-0')).toHaveText(ayahWords(2, 2)[0]!.h!);
    await expect(page.getByTestId('small-alif-tip')).toContainText(note(ayahWords(2, 2)[0]!.h!));
    await expect(page.locator('.context-tip')).toHaveCount(1);

    // Closing it does not bring up another note at once.
    await page.getByTestId('small-alif-dismiss-btn').click();
    await expect(page.locator('.context-tip')).toHaveCount(0);

    await page.reload();
    await openHome(page);
    await startPractice(page, { surah: 2, from: 2, to: 2 });
    await writeAyah(page, 'ذالك', 'letters');
    await checkLetters(page);
    await expect(page.getByTestId('check-status')).toContainText('Every word right');
    await expect(page.getByTestId('small-alif-tip')).toHaveCount(0);
    await expect(page.getByTestId('auto-signs-tip')).toBeVisible();
  });

  test('letters: leaving the alif out needs no note', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 2, from: 2, to: 2 });
    await writeAyah(page, 'ذلك', 'letters');
    await checkLetters(page);
    await expect(page.getByTestId('check-status')).toContainText('Every word right');
    await expect(page.getByTestId('small-alif-tip')).toHaveCount(0);
  });

  test('guided style: the word settles as right, with the note, and Hint goes on to the next word', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openHome(page);
    await startPractice(page, { surah: 2, from: 2, to: 2 });
    await choose(page, 'opt-feedback-guided');
    await typeWordKeys(page, ['L:ذ', 'L:ا', 'L:ل', 'L:ك']);
    await space(page);
    await expect(page.getByTestId('compose-word-0')).toHaveAttribute('data-guided-mark', 'correct');
    await expect(page.getByTestId('compose-word-0')).toHaveText(ayahWords(2, 2)[0]!.h!);
    await expect(page.getByTestId('small-alif-tip')).toBeVisible();
    await expect(page.locator('.context-tip')).toHaveCount(1);
    await page.getByTestId('small-alif-dismiss-btn').click();
    await expect(page.locator('.context-tip')).toHaveCount(0);
    await page.getByTestId('compose-word-0').click();
    await page.getByTestId('hint-btn').click();
    await expect(page.getByTestId('compose-hint-text')).toHaveText(ayahWords(2, 2)[1]!.h!);
  });

  test('vowel marks: close, with the reason and the letter shown', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openHome(page);
    await startPractice(page, { surah: 2, from: 2, to: 2 });
    await choose(page, 'opt-level-full');
    await writeAyah(page, 'ذَالِكَ', 'full');
    await checkLetters(page);
    await expect(page.getByTestId('check-word-0')).toHaveAttribute('data-mark', 'close');
    await expect(page.getByTestId('check-reason-0')).toHaveText('This alif is written small, above the letter');
    await expect(page.getByTestId('check-highlight-0')).toContainText('\u0670');
    await expect(page.getByTestId('check-status')).toContainText(`${ayahWords(2, 2).length - 1} of`);
    await expect(page.getByTestId('small-alif-tip')).toHaveCount(0);
  });

  test('a restored backup remembers that the note was seen, and an old one does not bring it back', async ({ page }) => {
    const noteAfterWriting = async () => {
      await openHome(page);
      await startPractice(page, { surah: 2, from: 2, to: 2 });
      await typeWordKeys(page, ['L:ذ', 'L:ا', 'L:ل', 'L:ك']);
      await checkLetters(page);
      await expect(page.getByTestId('check-word-0')).toHaveAttribute('data-mark', 'correct');
      return page.getByTestId('small-alif-tip').count();
    };
    // Saved before the note existed: it is still new.
    await restore(page, { cueLang: 'en', composeLevel: 'letters', hasSeenAutoSignsTip: true });
    expect(await noteAfterWriting()).toBe(1);
    await restore(page, { cueLang: 'en', hasSeenSmallAlifTip: true });
    expect(await noteAfterWriting()).toBe(0);
    await restore(page, { cueLang: 'en' });
    expect(await noteAfterWriting()).toBe(0);
  });

  test('the note names the word that was typed so, the first one', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 1, from: 1, to: 1 });
    const words = ayahWords(1, 1);
    const typed = [solution(words[0]!, 'letters'), solution(words[1]!, 'letters'), ['L:ا', 'L:ل', 'L:ر', 'L:ح', 'L:م', 'L:ا', 'L:ن']];
    for (const keys of typed) {
      await typeWordKeys(page, keys);
      await space(page);
    }
    await typeWordKeys(page, solution(words[3]!, 'letters'));
    await checkLetters(page);
    await expect(page.getByTestId('check-status')).toContainText('Every word right');
    await expect(page.getByTestId('small-alif-word')).toHaveText(words[2]!.h!);
  });

  for (const lang of ['en', 'bn'] as const) {
    test(`the longest such word fits in the note at 360 px (${lang})`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 740 });
      await restore(page, { cueLang: lang, composeLevel: 'letters', feedbackStyle: 'guided' });
      await page.setViewportSize({ width: 360, height: 740 });
      await openHome(page);
      await startPractice(page, { surah: 71, from: 25, to: 25 });
      const words = ayahWords(71, 25);
      await typeWordKeys(page, solution(words[0]!, 'letters'));
      await space(page);
      await typeWordKeys(page, clustersToKeys(textToClusters('خطيءاتهم', false)));
      const fits = async () => {
        await expect(page.getByTestId('small-alif-word')).toHaveText(words[1]!.h!);
        await expect(page.getByTestId('small-alif-tip')).toContainText(lang === 'bn' ? 'মুসহাফে' : 'In the mushaf');
        await page.evaluate(() => document.fonts.ready);
        const word = (await page.getByTestId('small-alif-word').boundingBox())!;
        const tip = (await page.getByTestId('small-alif-tip').boundingBox())!;
        expect(word.x).toBeGreaterThanOrEqual(tip.x);
        expect(word.x + word.width).toBeLessThanOrEqual(tip.x + tip.width);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
        const style = await page.getByTestId('small-alif-word').evaluate((el) => {
          const c = getComputedStyle(el);
          return [c.direction, c.unicodeBidi, c.fontFamily];
        });
        expect(style[0]).toBe('rtl');
        expect(style[1]).toBe('isolate');
        expect(style[2]).toMatch(/hafs/i);
      };
      await space(page); // guided style, while writing
      await fits();
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/note-long-guided-360-${lang}.png` });
      await checkLetters(page); // and among the results
      await fits();
      if (process.env.SHOTS) {
        await page.getByTestId('small-alif-tip').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${process.env.SHOTS}/note-long-results-360-${lang}.png` });
      }
    });
  }
});
