import { expect, type Page } from '@playwright/test';
import { partsFor, solution } from '../src/compose/index';
import type { ComposeLevel, WordUnit } from '../src/types';

export async function openHome(page: Page): Promise<void> {
  const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await page.goto(`/?e2e=${nonce}#skip-onboarding`);
  await expect(page.getByTestId('surah-search-input')).toBeVisible();
}

export async function openSurahSheet(page: Page, surah: number): Promise<void> {
  await page.getByTestId('surah-search-input').fill(String(surah));
  await page.getByTestId(`surah-row-${surah}`).click();
  await expect(page.getByTestId('surah-range-sheet')).toBeVisible();
}

export async function setAnswerMethod(page: Page, method: 'letters' | 'canvas' | 'paper'): Promise<void> {
  await page.getByTestId(`switch-mode-${method}`).click();
  await expect(page.getByTestId(`switch-mode-${method}`)).toHaveAttribute('aria-pressed', 'true');
}

export async function startPractice(
  page: Page,
  opts: {
    surah: number;
    from: number;
    to: number;
    mode?: 'practice' | 'joining';
    method?: 'letters' | 'canvas' | 'paper';
    autoCheck?: 'decline' | 'accept' | 'leave-open';
    readFirst?: boolean;
  }
): Promise<void> {
  if (!(await page.getByTestId('surah-search-input').isVisible().catch(() => false))) {
    await openHome(page);
  }
  await openSurahSheet(page, opts.surah);
  await page.getByLabel('From ayah').fill(String(opts.from));
  await page.getByLabel('To ayah').fill(String(opts.to));
  // Most tests write straight away; opts.readFirst keeps the default step that shows a new ayah first.
  if (!opts.readFirst && (await page.getByTestId('sheet-from-memory').isVisible())) {
    await page.getByTestId('sheet-from-memory').click();
    await expect(page.getByTestId('sheet-from-memory')).toHaveAttribute('aria-pressed', 'true');
  }
  if (opts.mode === 'joining') {
    await page.getByTestId('start-joining-btn').click();
  } else {
    await page.getByTestId('start-practice-btn').click();
  }
  await expect(page.locator('.practice-topbar')).toBeVisible();
  if (opts.method && opts.method !== 'letters') {
    await setAnswerMethod(page, opts.method);
  }
  if (opts.method === 'canvas' && opts.autoCheck !== 'leave-open') {
    const autoSheet = page.getByTestId('handwriting-auto-sheet');
    if (await autoSheet.isVisible().catch(() => false)) {
      if (opts.autoCheck === 'accept') {
        await page.getByTestId('accept-auto-check').click();
        await expect(autoSheet).toBeHidden({ timeout: 60000 });
      } else {
        await page.getByTestId('decline-auto-check').click();
        await expect(autoSheet).toBeHidden();
      }
    }
  }
}

export async function drawStroke(
  page: Page,
  startXRatio = 0.78,
  startYRatio = 0.25,
  endXRatio = 0.42,
  endYRatio = 0.28
): Promise<void> {
  const canvas = page.getByTestId('lawh-write-canvas');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Canvas bounding box missing');
  const x0 = box.x + box.width * startXRatio;
  const y0 = box.y + box.height * startYRatio;
  const x1 = box.x + box.width * endXRatio;
  const y1 = box.y + box.height * endYRatio;

  await page.mouse.move(x0, y0);
  await page.mouse.down();
  for (let i = 1; i <= 8; i += 1) {
    const t = i / 8;
    await page.mouse.move(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * 6);
  }
  await page.mouse.up();
}

export async function typeWordKeys(page: Page, keyIds: string[]): Promise<void> {
  for (const id of keyIds) {
    await page.locator(`[data-key-id="${id}"]`).dispatchEvent('pointerdown');
  }
}

export async function completeLettersAyah(
  page: Page,
  words: WordUnit[],
  level: ComposeLevel = 'letters'
): Promise<void> {
  for (let i = 0; i < words.length; i += 1) {
    const keys = solution(words[i]!, level);
    await typeWordKeys(page, keys);
    if (i < words.length - 1) {
      await page.getByTestId('kb-space').dispatchEvent('pointerdown');
    }
  }
}

export async function typeFirstPartWords(page: Page, words: WordUnit[]): Promise<number> {
  const parts = partsFor(words, 'letters');
  const part = parts[0]!;
  for (let wi = part.fromWord; wi < part.toWord; wi += 1) {
    await typeWordKeys(page, solution(words[wi]!, 'letters'));
    await page.getByTestId('kb-space').dispatchEvent('pointerdown');
  }
  return parts.length;
}

export async function finishHandwritingAyahs(page: Page, ayahCount: number): Promise<void> {
  for (let i = 0; i < ayahCount; i += 1) {
    await drawStroke(page, 0.8, 0.25, 0.4, 0.28);
    await page.getByTestId('check-writing-btn').click();
    const decline = page.getByTestId('decline-auto-check');
    await decline.waitFor({ state: 'visible', timeout: 800 }).catch(() => {});
    if (await decline.isVisible().catch(() => false)) {
      await decline.click();
    }
    await expect(page.getByTestId('check-words-area')).toBeVisible();
    await page.getByRole('button', { name: 'Rest are correct' }).click();
    await page.getByTestId('continue-to-rate-btn').click();
  }
}

/** Leave the reading step of a new ayah. */
export async function hideAndWrite(page: Page): Promise<void> {
  await page.getByTestId('hide-and-write-btn').click();
  await expect(page.getByTestId('read-stage')).toBeHidden();
}

/** Check a letters answer that may be only partly written. */
export async function checkLetters(page: Page): Promise<void> {
  await page.getByTestId('kb-check').click();
  const results = page.getByTestId('letters-check-results');
  const early = page.getByTestId('early-check-sheet');
  await expect(results.or(early)).toBeVisible();
  if (await early.isVisible()) await page.getByTestId('confirm-yes').click();
  await expect(results).toBeVisible();
}

/** Get to writing, whether or not the ayah is shown to read first. */
export async function toWriting(page: Page): Promise<void> {
  const reading = page.getByTestId('read-stage');
  await expect(reading.or(page.getByTestId('method-switch'))).toBeVisible();
  if (await reading.isVisible()) await hideAndWrite(page);
}
