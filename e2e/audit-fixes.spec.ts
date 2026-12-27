import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { drawStroke, openHome, openSurahSheet, startPractice, typeWordKeys, checkLetters } from './helpers';

const OUT_DIR = resolve(process.cwd(), 'docs/screenshots/v2/audit');
mkdirSync(OUT_DIR, { recursive: true });

test.describe.configure({ timeout: 120_000 });

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `${OUT_DIR}/${name}.png`, fullPage: false });
}

test('S1: extra word is flagged at its place, blocks Every word right, and lowers rating score', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });

  // Type 112:1 + an extra copied word 'أحد' at the end.
  await typeWordKeys(page, ['L:ق', 'L:ل']);
  await page.getByTestId('kb-space').dispatchEvent('pointerdown');
  await typeWordKeys(page, ['L:ه', 'L:و']);
  await page.getByTestId('kb-space').dispatchEvent('pointerdown');
  await typeWordKeys(page, ['L:ا', 'L:ل', 'L:ل', 'L:ه']);
  await page.getByTestId('kb-space').dispatchEvent('pointerdown');
  await typeWordKeys(page, ['L:أ', 'L:ح', 'L:د']);
  await page.getByTestId('kb-space').dispatchEvent('pointerdown');
  await typeWordKeys(page, ['L:أ', 'L:ح', 'L:د']);
  await checkLetters(page);

  await expect(page.getByTestId('check-status')).not.toContainText('Every word right');
  await expect(page.getByTestId('check-status')).toContainText('1 extra');
  await expect(page.locator('[data-testid^="check-extra-row-"]').first()).toContainText('Extra word');
  await expect(page.locator('[data-testid^="check-extra-"]').first()).toBeVisible();
  await shot(page, 's1-extra-word-390x844-light');

  // Must lower score on rating screen and suggest Hard (not Good).
  await page.getByTestId('continue-to-rate-btn').click();
  await expect(page.getByTestId('rate-btn-hard')).toHaveClass(/is-suggested/);
  await expect(page.getByTestId('rate-summary')).toContainText('4 of 5 words right');
  await expect(page.getByText(/0\.85|0\.60|1\.00/)).toHaveCount(0);
  await shot(page, 'm6-rating-hard-390x844-light');
});

test('S2: swapped words report order mistake with accurate You wrote text in each place', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });

  // Swap words 1 and 2: write ['هو', 'قل', 'الله', 'أحد']
  await typeWordKeys(page, ['L:ه', 'L:و']);
  await page.getByTestId('kb-space').dispatchEvent('pointerdown');
  await typeWordKeys(page, ['L:ق', 'L:ل']);
  await page.getByTestId('kb-space').dispatchEvent('pointerdown');
  await typeWordKeys(page, ['L:ا', 'L:ل', 'L:ل', 'L:ه']);
  await page.getByTestId('kb-space').dispatchEvent('pointerdown');
  await typeWordKeys(page, ['L:أ', 'L:ح', 'L:د']);
  await checkLetters(page);

  await expect(page.getByTestId('check-status')).toContainText('2 of 4 right');
  const swapCard = page.getByTestId('check-swap-0-1');
  await expect(swapCard).toContainText('Words 1 and 2 are swapped');
  await expect(swapCard).toContainText('Word 1: you wrote');
  await expect(swapCard).toContainText('Word 2: you wrote');
  const text = await swapCard.textContent();
  // Word 1's "you wrote" must contain هو (not قل).
  const w1Chunk = (text ?? '').split('Word 2:')[0] ?? '';
  expect(w1Chunk).toContain('هو');
  await shot(page, 's2-swapped-words-390x844-light');
});

test('M1-M8 UI checks and screenshots at 390x844 and 360x740 light and dark', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page);

  // M6: keyboard backspace labelled "Delete"
  await startPractice(page, { surah: 112, from: 1, to: 1 });
  await expect(page.getByTestId('kb-backspace')).toContainText('Delete');
  // M8: mid-sentence ellipsis shown on 112:1 cue
  await expect(page.locator('.cue-line-en')).toContainText('...');
  await page.getByRole('button', { name: 'Back to home' }).click();

  // M6: Surah 1 multi-ayah sheet hides Joining drill
  await openSurahSheet(page, 1);
  await expect(page.getByTestId('start-joining-btn')).toHaveCount(0);
  await page.getByTestId('surah-range-sheet').getByLabel('Close').click();

  // M3: Self-check preview capped so word chips & Next: rate recall visible on 390x844
  await startPractice(page, { surah: 112, from: 1, to: 1, method: 'canvas' });
  await drawStroke(page, 0.8, 0.25, 0.4, 0.28);
  await page.getByTestId('check-writing-btn').click();
  const decline = page.getByTestId('decline-auto-check');
  await decline.waitFor({ state: 'visible', timeout: 800 }).catch(() => {});
  if (await decline.isVisible().catch(() => false)) await decline.click();
  await expect(page.getByTestId('check-words-area')).toBeVisible();
  const nextBtnBox = await page.getByTestId('continue-to-rate-btn').boundingBox();
  expect((nextBtnBox?.y ?? 9999) + (nextBtnBox?.height ?? 0)).toBeLessThanOrEqual(844);
  await shot(page, 'm3-selfcheck-390x844-light');
  await page.getByRole('button', { name: 'Back to home' }).click();

  // M7: Mushaf words expose readable Arabic aria-label when uncovered, "Hidden word" when hidden
  await page.locator('.bottom-nav').getByRole('button', { name: 'Mushaf' }).click();
  await expect(page.locator('.mushaf-word').first()).toBeVisible();
  const firstLabel = await page.locator('.mushaf-word').first().getAttribute('aria-label');
  expect(firstLabel ?? '').toMatch(/[\u0600-\u06FF]/);
  await page.getByRole('button', { name: 'Cover page for recall' }).click();
  const hiddenLabel = await page.locator('.mushaf-word').first().getAttribute('aria-label');
  expect(hiddenLabel).toBe('Hidden word');

  // M4 & M5: Settings backup layout + consistent download sizes + no stray 'v'
  await page.locator('.bottom-nav').getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByText('23 MB download (8 MB model + 15 MB runtime)')).toBeVisible();
  const creditsText = await page.getByRole('region', { name: 'Credits and sources' }).textContent();
  expect(creditsText ?? '').not.toContain('vv4');
  expect(creditsText ?? '').not.toContain('vMD5');
  expect(creditsText ?? '').not.toContain('vtest split');
  const cbBox = await page.locator('input.qs-checkbox').boundingBox();
  expect(cbBox?.width ?? 99).toBeLessThanOrEqual(24);
  await shot(page, 'm4-settings-390x844-light');

  // Dark mode check on 360x740 for M3 + S1
  await page.setViewportSize({ width: 360, height: 740 });
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await page.locator('.bottom-nav').getByRole('button', { name: 'Home' }).click();
  await startPractice(page, { surah: 112, from: 1, to: 1, method: 'canvas' });
  await drawStroke(page, 0.8, 0.25, 0.4, 0.28);
  await page.getByTestId('check-writing-btn').click();
  await expect(page.getByTestId('check-words-area')).toBeVisible();
  await shot(page, 'm3-selfcheck-360x740-dark');

  // M1: Progress labels Portions due vs ayahs due
  await page.getByRole('button', { name: 'Rest are correct' }).click();
  await page.getByTestId('continue-to-rate-btn').click();
  await page.getByTestId('rate-btn-good').click();
  await page.locator('.bottom-nav').getByRole('button', { name: 'Progress' }).click();
  await expect(page.getByText('Portions due')).toBeVisible();
  await expect(page.getByText(/\d+ of \d+ remembered/)).toBeVisible();
  await shot(page, 'm1-progress-360x740-dark');
});

test('loading a paper photo while on Handwriting activates Paper photo tab and scopes crop editor', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1, method: 'canvas' });
  await expect(page.getByTestId('switch-mode-canvas')).toHaveAttribute('aria-pressed', 'true');

  const pngBase64 = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 400;
    c.height = 260;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#f8f5ef';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#111111';
    ctx.fillRect(80, 120, 240, 10);
    const dataUrl = c.toDataURL('image/png');
    return dataUrl.split(',')[1];
  });

  await page.getByTestId('paper-file-input').setInputFiles({
    name: 'page.png',
    mimeType: 'image/png',
    buffer: Buffer.from(pngBase64, 'base64'),
  });

  await expect(page.getByText('Adjust corners if needed')).toBeVisible();
  await expect(page.getByTestId('switch-mode-paper')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('switch-mode-canvas')).toHaveAttribute('aria-pressed', 'false');

  // Switching back to Handwriting hides the crop editor and shows the canvas.
  await page.getByTestId('switch-mode-canvas').click();
  await expect(page.getByText('Adjust corners if needed')).toBeHidden();
  await expect(page.locator('canvas').first()).toBeVisible();

  // Switching back to Paper photo restores the pending crop editor.
  await page.getByTestId('switch-mode-paper').click();
  await expect(page.getByText('Adjust corners if needed')).toBeVisible();
});
