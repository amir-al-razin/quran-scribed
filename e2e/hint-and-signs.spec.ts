import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { solution } from '../src/compose/index';
import type { WordUnit } from '../src/types';
import { openHome, startPractice, typeWordKeys } from './helpers';

function loadAyah(surah: number, ayah: number): WordUnit[] {
  const file = resolve(process.cwd(), `public/data/ayahs/${String(surah).padStart(3, '0')}.json`);
  const all = JSON.parse(readFileSync(file, 'utf8')) as WordUnit[][];
  return all[ayah - 1]!;
}

test.describe('Per-word Hint, Delete, part changes, legacy drafts, and auto-sign notes', () => {
  test('hint sits above writing line, never replaces typed text, never jumps keyboard on 360x640, and announces via aria-live', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await openHome(page);
    await startPractice(page, { surah: 1, from: 1, to: 1 });

    const kb = page.getByTestId('letter-keyboard');
    const words = page.getByTestId('compose-words');
    const hintSlot = page.getByTestId('compose-hint-slot');
    await expect(hintSlot).toHaveAttribute('aria-live', 'polite');

    const kbBefore = await kb.boundingBox();
    const wordsBefore = await words.boundingBox();

    // Tap Hint on word 1
    await page.getByTestId('hint-btn').click();
    const strip = page.getByTestId('compose-hint-strip');
    await expect(strip).toBeVisible();
    await expect(strip).toContainText('Hint');
    await expect(page.getByTestId('hint-btn')).toHaveAccessibleName('Show word 1 (1 used)');
    const hintText = await page.getByTestId('compose-hint-text').textContent();
    expect(hintText?.length).toBeGreaterThan(0);

    // Writing line must NOT hold the hint text
    await expect(page.getByTestId('compose-word-0')).not.toContainText(hintText!);
    await expect(page.getByTestId('hint-btn')).toContainText('1');

    // Zero layout jump on keyboard and writing line
    const kbAfterOpen = await kb.boundingBox();
    const wordsAfterOpen = await words.boundingBox();
    expect(Math.abs(kbAfterOpen!.y - kbBefore!.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(wordsAfterOpen!.y - wordsBefore!.y)).toBeLessThanOrEqual(1);

    // Tapping Hint again on the same word adds no count
    await page.getByTestId('hint-btn').click();
    await expect(page.getByTestId('hint-btn')).toContainText('1');
    await expect(strip).toBeVisible();

    // Typing and deleting keep the hint unchanged
    await typeWordKeys(page, ['L:ب', 'L:س']);
    await expect(page.getByTestId('compose-hint-text')).toHaveText(hintText!);
    await page.getByTestId('kb-backspace').dispatchEvent('pointerdown');
    await page.getByTestId('kb-backspace').dispatchEvent('pointerdown');
    await expect(page.getByTestId('compose-hint-text')).toHaveText(hintText!);
    await expect(page.getByTestId('compose-word-0')).toHaveClass(/is-empty/);

    // Closing hides hint with zero keyboard jump
    await page.getByTestId('hint-close-btn').click();
    await expect(strip).toBeHidden();
    const kbAfterClose = await kb.boundingBox();
    expect(Math.abs(kbAfterClose!.y - kbBefore!.y)).toBeLessThanOrEqual(1);

    // Reopening via Hint button does NOT increment count
    await page.getByTestId('hint-btn').click();
    await expect(strip).toBeVisible();
    await expect(page.getByTestId('hint-btn')).toContainText('1');

    // Moving to word 2 hides word 1 hint; returning to word 1 shows it again
    await typeWordKeys(page, ['L:ب', 'L:س', 'L:م']);
    await page.getByTestId('kb-space').dispatchEvent('pointerdown');
    await expect(strip).toBeHidden();
    await page.getByTestId('compose-word-0').click();
    await expect(strip).toBeVisible();
    await expect(page.getByTestId('compose-hint-text')).toHaveText(hintText!);
  });

  test('delete removes one key at a time and crosses back to previous word without removing a letter', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 393, height: 851 });
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });

    await typeWordKeys(page, ['L:ق', 'L:ل']);
    await page.getByTestId('kb-space').dispatchEvent('pointerdown');
    await typeWordKeys(page, ['L:ه']);
    await expect(page.getByTestId('compose-word-1')).toContainText('ه');

    // Delete removes the single letter from word 2
    await page.getByTestId('kb-backspace').dispatchEvent('pointerdown');
    await expect(page.getByTestId('compose-word-1')).toHaveClass(/is-empty/);

    // Delete on empty word 2 returns to end of word 1 without deleting 'ل'
    await page.getByTestId('kb-backspace').dispatchEvent('pointerdown');
    await expect(page.getByTestId('compose-word-0')).toHaveAttribute('aria-current', 'true');
    await expect(page.getByTestId('compose-word-0')).toContainText('قل');
  });

  test('guided mode: hint skips finished right word and disables when all words are right', async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 851 });
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });
    await page.getByTestId('practice-options-btn').click();
    await page.getByTestId('opt-feedback-guided').click();
    await page.keyboard.press('Escape');

    const words = loadAyah(112, 1);
    // Finish word 1 correctly
    await typeWordKeys(page, solution(words[0]!, 'letters'));
    await page.getByTestId('kb-space').dispatchEvent('pointerdown');
    // Go back to word 1 (finished and right) and tap Hint -> moves to word 2
    await page.getByTestId('compose-word-0').click();
    await page.getByTestId('hint-btn').click();
    await expect(page.getByTestId('compose-hint-text')).toHaveText(words[1]!.h!);
    await expect(page.getByTestId('compose-word-1')).toHaveAttribute('aria-current', 'true');

    // Complete remaining words correctly -> Hint button becomes disabled
    await typeWordKeys(page, solution(words[1]!, 'letters'));
    await page.getByTestId('kb-space').dispatchEvent('pointerdown');
    await typeWordKeys(page, solution(words[2]!, 'letters'));
    await page.getByTestId('kb-space').dispatchEvent('pointerdown');
    await typeWordKeys(page, solution(words[3]!, 'letters'));
    await expect(page.getByTestId('hint-btn')).toBeDisabled();
  });

  test('part change on long ayah (2:282) hides hint for word from previous part', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await openHome(page);
    await startPractice(page, { surah: 2, from: 282, to: 282 });

    await page.getByTestId('hint-btn').click();
    await expect(page.getByTestId('compose-hint-strip')).toBeVisible();
    await page.getByTestId('part-next-btn').click();
    await expect(page.getByTestId('compose-hint-strip')).toBeHidden();
    await page.getByTestId('part-prev-btn').click();
    await expect(page.getByTestId('compose-hint-strip')).toBeVisible();
  });

  test('old saved draft with only a count of hints opens cleanly and preserves count', async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 851 });
    await openHome(page);
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const q = indexedDB.open('quran-scribed');
        q.onsuccess = () => resolve(q.result);
        q.onerror = () => reject(q.error);
      });
      await new Promise<void>((resolve) => {
        const tx = db.transaction('drafts', 'readwrite');
        tx.objectStore('drafts').put({
          id: 'active',
          updatedAt: Date.now(),
          mode: 'practice',
          range: { surah: 1, from: 1, to: 1 },
          currentIndex: 0,
          stage: 'write',
          items: [
            {
              ayah: 1,
              hintsUsed: 2,
              inputType: 'letters',
              ink: null,
              paperImageDataUrl: null,
              typedWords: [{ keys: [] }, { keys: ['L:ا'] }],
              activeWord: 0,
              activePart: 0,
              guidedWrongWords: [],
              results: [],
              extraWords: [],
            },
          ],
        });
        tx.oncomplete = () => resolve();
      });
      db.close();
    });

    await openHome(page);
    await expect(page.getByRole('region', { name: 'Unfinished draft' })).toBeVisible();
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(page.getByTestId('hint-btn')).toContainText('2');
    // Hint for word 1 (migrated from hintsUsed: 2) shows in hint strip, NOT in writing line
    await expect(page.getByTestId('compose-hint-strip')).toBeVisible();
    await expect(page.getByTestId('compose-word-0')).toHaveClass(/is-empty/);
  });

  test('handwriting mode shows hint strip even when cue is collapsed', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await openHome(page);
    await startPractice(page, { surah: 83, from: 14, to: 14 });
    await page.getByTestId('hint-btn').click();
    await page.getByTestId('switch-mode-canvas').click();
    const autoDecline = page.getByTestId('decline-auto-check');
    if (await autoDecline.isVisible().catch(() => false)) await autoDecline.click();
    await expect(page.getByTestId('nonletters-hint-strip')).toBeVisible();
    await expect(page.getByTestId('nonletters-hint-strip')).toContainText('Hint');
  });

  test('first-time auto-signs note appears at letters level, can switch to vowel marks, and dismisses for good', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 393, height: 851 });
    await openHome(page);
    await startPractice(page, { surah: 1, from: 1, to: 1 });
    await page.getByTestId('practice-options-btn').click();
    await page.getByTestId('opt-feedback-guided').click();
    await page.keyboard.press('Escape');

    const words = loadAyah(1, 1);
    await typeWordKeys(page, solution(words[0]!, 'letters'));
    await page.getByTestId('kb-space').dispatchEvent('pointerdown');
    await expect(page.getByTestId('compose-word-0')).toHaveAttribute('data-settled', 'true');
    await expect(page.getByTestId('auto-signs-tip')).toBeVisible();

    // Direct button turns on vowel marks (full level) and dismisses tip permanently
    await page.getByTestId('auto-signs-enable-btn').click();
    await expect(page.getByTestId('auto-signs-tip')).toBeHidden();
    await expect(page.locator('[data-key-kind="mark"]').first()).toBeVisible();

    // Finish word 2 (ٱللَّهِ, which has alif wasla U+0671) at full level -> full auto-marks tip appears
    await typeWordKeys(page, solution(words[1]!, 'full'));
    await page.getByTestId('kb-space').dispatchEvent('pointerdown');
    await expect(page.getByTestId('full-auto-marks-tip')).toBeVisible();
    await page.getByTestId('full-auto-marks-dismiss-btn').click();
    await expect(page.getByTestId('full-auto-marks-tip')).toBeHidden();
  });

  test('the signs note never moves the keyboard or hides Check on a small phone', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await openHome(page);
    await startPractice(page, { surah: 2, from: 2, to: 2 });
    await page.getByTestId('practice-options-btn').click();
    await page.getByTestId('opt-feedback-guided').click();
    await page.keyboard.press('Escape');

    const words = loadAyah(2, 2);
    const keys = solution(words[0]!, 'letters');
    await typeWordKeys(page, keys.slice(0, -1));
    const keyTop = async () => (await page.locator('[data-key-id]').first().boundingBox())!.y;
    const before = await keyTop();
    await typeWordKeys(page, keys.slice(-1));
    await page.getByTestId('kb-space').dispatchEvent('pointerdown');
    await expect(page.getByTestId('auto-signs-tip')).toBeVisible();
    expect(Math.abs((await keyTop()) - before)).toBeLessThan(1);
    await expect(page.getByTestId('kb-check')).toBeInViewport({ ratio: 1 });
  });

  test('reduced motion disables settle animation', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openHome(page);
    await startPractice(page, { surah: 1, from: 1, to: 1 });
    await page.getByTestId('practice-options-btn').click();
    await page.getByTestId('opt-feedback-guided').click();
    await page.keyboard.press('Escape');

    const words = loadAyah(1, 1);
    await typeWordKeys(page, solution(words[0]!, 'letters'));
    await page.getByTestId('kb-space').dispatchEvent('pointerdown');
    const dur = await page
      .getByTestId('compose-word-0')
      .evaluate((el) => getComputedStyle(el).animationDuration);
    expect(parseFloat(dur)).toBeLessThanOrEqual(0.001);
  });
});
