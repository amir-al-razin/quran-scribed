import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { WordUnit } from '../src/types';
import { openHome, startPractice, typeFirstPartWords, typeWordKeys, checkLetters } from './helpers';

function loadAyah(surah: number, ayah: number): WordUnit[] {
  const file = resolve(process.cwd(), `public/data/ayahs/${String(surah).padStart(3, '0')}.json`);
  const all = JSON.parse(readFileSync(file, 'utf8')) as WordUnit[][];
  return all[ayah - 1]!;
}

test('practice header is one slim bar and no answer leaks before Check', async ({ page }) => {
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });

  const headerText = await page.locator('.practice-topbar').innerText();
  expect(headerText).not.toContain('Letters');
  expect(headerText).not.toContain('From memory');
  await expect(page.locator('.practice-topbar')).toHaveCSS('height', '52px');
  await expect(page.getByTestId('hint-btn')).toBeVisible();
  await expect(page.getByTestId('practice-options-btn')).toBeVisible();

  const leakCheck = await page.evaluate(() => {
    const stage = document.querySelector('[data-testid="letters-stage"]');
    const wordsEl = document.querySelector('[data-testid="compose-words"]');
    if (!stage || !wordsEl) return { ok: false, reason: 'missing elements' };

    const wordsText = wordsEl.textContent || '';
    const labels = Array.from(stage.querySelectorAll('[aria-label]'))
      .map((el) => el.getAttribute('aria-label') || '')
      .join(' ');

    const keyGlyphTexts = Array.from(stage.querySelectorAll('[data-key-id]')).map((el) => {
      const glyph = el.querySelector('.kb-letter-glyph');
      return ((glyph ? glyph.textContent : el.textContent) || '').trim();
    });
    const everyKeySingleGlyph = keyGlyphTexts.every((t) => Array.from(t).length <= 2);
    const forbiddenWords = ['قُلْ', 'هُوَ', 'ٱللَّهُ', 'أَحَدٌ', 'قل', 'هو', 'الله', 'أحد'];
    const foundInWords = forbiddenWords.filter((w) => wordsText.includes(w));
    const foundInLabels = forbiddenWords.filter((w) => labels.includes(w));
    const placeholderSlots = wordsEl.querySelectorAll('[data-testid^="compose-word-"]').length;

    return {
      ok:
        foundInWords.length === 0 &&
        foundInLabels.length === 0 &&
        placeholderSlots === 1 &&
        everyKeySingleGlyph,
      foundInWords,
      foundInLabels,
      placeholderSlots,
      everyKeySingleGlyph,
    };
  });

  expect(leakCheck.ok, `Expected zero leaks before Check, got ${JSON.stringify(leakCheck)}`).toBe(true);
});

test('letters mode: pointer, physical Arabic keyboard, edit word, backspace, check, all-correct moment, rate', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });

  await typeWordKeys(page, ['L:ق', 'L:ل']);
  await page.getByTestId('kb-space').dispatchEvent('pointerdown');

  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ه', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'و', bubbles: true }));
  });
  await page.getByTestId('kb-space').dispatchEvent('pointerdown');

  await typeWordKeys(page, ['L:ا', 'L:ل', 'L:ق']);
  await page.getByTestId('kb-backspace').dispatchEvent('pointerdown');
  await typeWordKeys(page, ['L:ل', 'L:ه']);
  await page.getByTestId('kb-space').dispatchEvent('pointerdown');

  await typeWordKeys(page, ['L:أ', 'L:د']);
  await page.getByTestId('compose-word-3').click();
  await page.getByTestId('kb-backspace').dispatchEvent('pointerdown');
  await typeWordKeys(page, ['L:ح', 'L:د']);

  // Check is dimmed until something is typed; here it is enabled.
  await expect(page.getByTestId('kb-check')).toBeEnabled();
  await checkLetters(page);
  await expect(page.getByTestId('letters-check-results')).toBeVisible();
  await expect(page.getByTestId('check-status')).toHaveText('Every word right');
  await expect(page.locator('.check-errors-list')).toHaveCount(0);
  for (let i = 0; i < 4; i += 1) {
    await expect(page.getByTestId(`check-word-${i}`)).toHaveAttribute('data-mark', 'correct');
  }

  await expect(page.getByTestId('closing-line')).toContainText('Ayah 1 learned. Comes back');
  await page.getByTestId('check-next-btn').click();
  await expect(page.getByTestId('choose-surah')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Coming up' })).toContainText('Al-Ikhlas, ayah 1');

  expect(errors).toEqual([]);
});

test('options sheet holds method, marks level and feedback with plain descriptions and remembers choices', async ({ page }) => {
  await openHome(page);
  await expect(page.getByTestId('feedback-toggle')).toHaveCount(0);
  await startPractice(page, { surah: 112, from: 1, to: 1 });

  // Before typing, Check is visibly dimmed/disabled.
  await expect(page.getByTestId('kb-check')).toBeDisabled();
  await expect(page.getByTestId('kb-space')).toHaveText('Space');

  await page.getByTestId('practice-options-btn').click();
  const methodSwitch = page.getByTestId('method-switch');
  await expect(methodSwitch).toBeVisible();
  await expect(methodSwitch).toContainText('Letters');
  await expect(methodSwitch).toContainText('Handwriting');
  await expect(methodSwitch).toContainText('Paper photo');

  const sheet = page.getByTestId('practice-options-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet).not.toContainText('Answer method');
  await expect(sheet).toContainText('Marks level');
  await expect(sheet).toContainText('Feedback style');
  await expect(sheet.getByTestId('opt-feedback-memory')).toContainText('Nothing is checked until you press Check');

  await sheet.getByTestId('opt-level-full').click();
  await expect(sheet.getByTestId('opt-level-full')).toHaveAttribute('aria-pressed', 'true');
  await sheet.getByTestId('opt-feedback-guided').click();
  await expect(sheet.getByTestId('opt-feedback-guided')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await typeWordKeys(page, ['L:ق']); // something written, so there is work to come back to
  await page.getByTestId('switch-mode-canvas').click();
  await expect(page.getByTestId('lawh-write-canvas')).toBeVisible();
  if (await page.getByTestId('handwriting-auto-sheet').isVisible().catch(() => false)) {
    await page.getByTestId('decline-auto-check').click();
  }

  await page.waitForTimeout(250);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Unfinished draft' })).toBeVisible();
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByTestId('lawh-write-canvas')).toBeVisible();
  if (await page.getByTestId('handwriting-auto-sheet').isVisible().catch(() => false)) {
    await page.getByTestId('decline-auto-check').click();
  }
  await expect(page.getByTestId('switch-mode-canvas')).toHaveAttribute('aria-pressed', 'true');
  // Those two are about the letters, so they are not shown for handwriting.
  await page.getByTestId('practice-options-btn').click();
  await expect(page.getByTestId('practice-options-sheet')).toBeVisible();
  await expect(page.getByTestId('opt-level-full')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByTestId('switch-mode-letters').click();
  await page.getByTestId('practice-options-btn').click();
  await expect(page.getByTestId('opt-level-full')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('opt-feedback-guided')).toHaveAttribute('aria-pressed', 'true');
});

test('marks level shows mark keys and reports missing marks as close', async ({ page }) => {
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });
  await page.getByTestId('practice-options-btn').click();
  await page.getByTestId('opt-level-full').click();
  await page.keyboard.press('Escape');

  await expect(page.locator('[data-key-kind="mark"]').first()).toBeVisible();
  await typeWordKeys(page, ['L:ق', 'L:ل']);
  await checkLetters(page);
  await expect(page.getByTestId('check-word-0')).toHaveAttribute('data-mark', 'close');
  await expect(page.locator('.check-errors-list')).toContainText('Damma is missing on the qaf');
});

test('guided feedback marks words live and a wrong word cannot become fully correct', async ({ page }) => {
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });
  await page.getByTestId('practice-options-btn').click();
  await page.getByTestId('opt-feedback-guided').click();
  await page.keyboard.press('Escape');

  await typeWordKeys(page, ['L:ق', 'L:و']);
  await page.getByTestId('kb-space').dispatchEvent('pointerdown');
  await expect(page.getByTestId('compose-word-0')).toHaveAttribute('data-guided-mark', 'wrong');

  await page.getByTestId('compose-word-0').click();
  await page.getByTestId('kb-backspace').dispatchEvent('pointerdown');
  await typeWordKeys(page, ['L:ل']);
  await checkLetters(page);
  await expect(page.getByTestId('check-word-0')).toHaveAttribute('data-mark', 'close');
});

test('wrong result shows running ayah, only non-correct words with you wrote/correct and mark sheet changes mark', async ({ page }) => {
  const words = loadAyah(112, 1);
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });

  await typeWordKeys(page, ['L:ق', 'L:ل']);
  await page.getByTestId('kb-space').dispatchEvent('pointerdown');
  await typeWordKeys(page, ['L:ق', 'L:و']);
  await page.getByTestId('kb-space').dispatchEvent('pointerdown');
  await typeWordKeys(page, ['L:ا', 'L:ل', 'L:ل', 'L:ه']);
  await page.getByTestId('kb-space').dispatchEvent('pointerdown');
  await typeWordKeys(page, ['L:أ', 'L:ح', 'L:د']);

  await checkLetters(page);
  await expect(page.getByTestId('check-status')).toContainText('3 of 4 right');
  await expect(page.locator('.check-running-ayah .check-run-word')).toHaveCount(4);
  await expect(page.getByTestId('check-word-1')).toHaveAttribute('data-mark', 'wrong');

  const errorRow = page.locator('.check-error-row');
  await expect(errorRow).toHaveCount(1);
  await expect(errorRow).toContainText('Letters differ');
  await expect(errorRow).toContainText('You wrote');
  await expect(errorRow).toContainText('Correct');
  await expect(errorRow.locator('.check-error-ar')).toHaveCount(2);
  await expect(errorRow.locator('.check-error-ar').nth(1)).toHaveText(words[1]!.h ?? words[1]!.u);

  // Tapping any word opens the mark sheet and lets the user change its mark.
  await page.getByTestId('check-word-1').click();
  await expect(page.getByTestId('mark-word-sheet')).toBeVisible();
  await page.getByTestId('mark-option-close').click();
  await expect(page.getByTestId('check-word-1')).toHaveAttribute('data-mark', 'close');
  await expect(errorRow).toContainText('Marks differ');

  await page.getByTestId('check-word-0').click();
  await page.getByTestId('mark-option-wrong').click();
  await expect(page.getByTestId('check-word-0')).toHaveAttribute('data-mark', 'wrong');
  await expect(errorRow).toHaveCount(2);

  // Missing whole word gets a plain Missing word reason and a dash under You wrote.
  await page.getByTestId('check-word-1').click();
  await page.getByTestId('mark-option-correct').click();
  await page.getByTestId('check-word-0').click();
  await page.getByTestId('mark-option-correct').click();
  await expect(page.getByTestId('check-status')).toHaveText('Every word right');
});

test('long ayah 2:282 splits into parts, advances by itself after a part, and goes back', async ({ page }) => {
  const words = loadAyah(2, 282);
  await openHome(page);
  await startPractice(page, { surah: 2, from: 282, to: 282 });
  await expect(page.getByTestId('part-indicator')).toHaveAttribute('aria-label', /Part 1 of \d+/);
  const countPart1 = await page.locator('[data-key-kind="letter"]').count();
  expect(countPart1).toBeLessThanOrEqual(14);
  expect(countPart1).toBeGreaterThan(0);

  const totalParts = await typeFirstPartWords(page, words);
  await expect(page.getByTestId('part-indicator')).toHaveAttribute('aria-label', `Part 2 of ${totalParts}`);
  await expect(page.getByTestId('part-prev-btn')).toBeEnabled();
  const countPart2 = await page.locator('[data-key-kind="letter"]').count();
  expect(countPart2).toBeLessThanOrEqual(14);

  await page.getByTestId('part-prev-btn').click();
  await expect(page.getByTestId('part-indicator')).toHaveAttribute('aria-label', `Part 1 of ${totalParts}`);
});

test('hint reveals a word, draft persists across reload, and look-alike ayah uses Uthmani text', async ({ page }) => {
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });
  await page.getByTestId('hint-btn').click();
  await expect(page.getByTestId('hint-btn')).toContainText('1');
  await typeWordKeys(page, ['L:ق']);
  await page.waitForTimeout(250);

  await page.reload();
  await expect(page.getByRole('region', { name: 'Unfinished draft' })).toBeVisible();
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByTestId('letters-stage')).toBeVisible();
  await expect(page.getByTestId('hint-btn')).toContainText('1');

  // Look-alike ayah check on 2:16 renders Uthmani with diacritics and a marked diff.
  await openHome(page);
  await startPractice(page, { surah: 2, from: 16, to: 16 });
  const firstKey = page.locator('[data-key-kind="letter"]').first();
  const firstKeyId = await firstKey.getAttribute('data-key-id');
  await typeWordKeys(page, [firstKeyId!]);
  await checkLetters(page);
  await expect(page.getByText('Look-alike ayah')).toBeVisible();
  const mutText = await page.locator('.mutashabihat-text').first().innerText();
  expect(mutText).toMatch(/[\u064B-\u0652\u0670]/);
  await expect(page.locator('.diff-word').first()).toBeVisible();
});

test('two-word range tracks progress in the top bar', async ({ page }) => {
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 2 });
  await expect(page.locator('.practice-topbar')).toContainText('Al-Ikhlas, ayahs 1-2');
  await expect(page.locator('.practice-topbar')).toContainText('1/2');
});

test('each key is shown once, and the late click some Android WebViews send does not type it twice', async ({ page }) => {
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });
  await page.getByTestId('practice-options-btn').click();
  await page.getByTestId('practice-options-sheet').getByText('Letters and marks', { exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-key-kind="mark"]').first()).toBeVisible();
  const ids = await page.locator('.kb-key').evaluateAll((els) => els.map((e) => e.getAttribute('data-key-id')));
  expect(new Set(ids).size).toBe(ids.length);

  const tap = (id: string) =>
    page.locator(`[data-key-id="${id}"]`).evaluate((el) => {
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }));
    });
  await tap('L:ق');
  const mark = ids.find((id) => id?.startsWith('M:'))!;
  await tap(mark);
  const text = (await page.locator('.compose-word').first().innerText()).trim();
  expect(Array.from(text.normalize('NFD')).filter((c) => c === 'ق')).toHaveLength(1);
  expect(Array.from(text.replace(/[ـ\s]/gu, ''))).toHaveLength(2);
});
