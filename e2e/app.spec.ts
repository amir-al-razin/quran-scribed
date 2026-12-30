import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { WordUnit } from '../src/types';
import { openMushafPage, drawStroke, finishHandwritingAyahs, openHome, startPractice, typeWordKeys, openSurahList, openMore } from './helpers';

const surah1Words = JSON.parse(
  readFileSync(resolve(process.cwd(), 'public/data/ayahs/001.json'), 'utf8')
) as WordUnit[][];
const ayah1FirstWord = surah1Words[0]![0]!.h ?? surah1Words[0]![0]!.u;
const ayah1SecondWord = surah1Words[0]![1]!.h ?? surah1Words[0]![1]!.u;

function attachErrorGuard(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return errors;
}

async function goTab(page: Page, label: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 1280;
  const root = width >= 1024 ? page.locator('.sidebar') : page.locator('.bottom-nav');
  await root.getByRole('button', { name: label }).click();
}

test('handwriting flow with cue, hint, strokes, manual marks, rating and queue', async ({ page }) => {
  const errors = attachErrorGuard(page);
  await openHome(page);
  await startPractice(page, { surah: 1, from: 1, to: 1, method: 'canvas' });

  // Before Check and before Hint, Quran text must not leak into the DOM.
  const bodyText = await page.locator('main').innerText();
  expect(bodyText).not.toContain(ayah1FirstWord);
  expect(bodyText).not.toContain(ayah1SecondWord);
  expect(bodyText).not.toMatch(/^\(1\)/);
  expect(bodyText).not.toContain('[2]');
  await expect(page.getByTestId('lawh-write-canvas')).toBeVisible();

  // Reveal one opening word hint and verify count increments and cue shows it.
  await page.getByTestId('hint-btn').click();
  await expect(page.getByTestId('hint-btn')).toContainText('1');
  await expect(page.locator('.practice-screen')).toContainText(ayah1FirstWord);
  expect(await page.locator('.practice-screen').innerText()).not.toContain(ayah1SecondWord);

  await drawStroke(page, 0.82, 0.25, 0.56, 0.26);
  await drawStroke(page, 0.52, 0.25, 0.32, 0.29);
  await expect(page.getByText('2 strokes')).toBeVisible();

  await page.getByTestId('check-writing-btn').click();
  const declineFlow = page.getByTestId('decline-auto-check');
  await declineFlow.waitFor({ state: 'visible', timeout: 800 }).catch(() => {});
  if (await declineFlow.isVisible().catch(() => false)) {
    await declineFlow.click();
  }
  const word0 = page.getByTestId('word-chip-0');
  await expect(word0).toHaveAttribute('data-mark', 'undecided');

  await word0.click();
  await expect(word0).toHaveAttribute('data-mark', 'correct');
  await word0.click();
  await expect(word0).toHaveAttribute('data-mark', 'close');
  await word0.click();
  await expect(word0).toHaveAttribute('data-mark', 'wrong');

  await page.getByRole('button', { name: 'Rest are correct' }).click();
  await expect(page.getByTestId('word-chip-1')).toHaveAttribute('data-mark', 'correct');

  await expect(page.getByTestId('closing-line')).toContainText('Ayah 1 learned. Comes back');
  await page.getByTestId('check-next-btn').click();

  await expect(page.getByTestId('choose-surah')).toBeVisible();
  // Practised a moment ago, so it rests until its next step instead of being asked again at once.
  await expect(page.getByRole('region', { name: 'Coming up' })).toContainText('Al-Fatihah, ayah 1');
  expect(errors).toEqual([]);
});

test('writing canvas is at least 55% of viewport height at 390x844 without scrolling', async ({ page }) => {
  const errors = attachErrorGuard(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page);
  await startPractice(page, { surah: 1, from: 1, to: 1, method: 'canvas' });

  const canvas = page.getByTestId('lawh-write-canvas');
  await expect(canvas).toBeVisible();

  const metrics = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="lawh-write-canvas"]') as HTMLElement | null;
    const rect = el?.getBoundingClientRect();
    const checkBtn = document.querySelector('[data-testid="check-writing-btn"]') as HTMLElement | null;
    const checkRect = checkBtn?.getBoundingClientRect();
    return {
      vh: window.innerHeight,
      scrollY: window.scrollY,
      canvasTop: rect?.top ?? 9999,
      canvasHeight: rect?.height ?? 0,
      checkBottom: checkRect?.bottom ?? 9999,
    };
  });

  expect(metrics.scrollY).toBe(0);
  expect(metrics.canvasHeight).toBeGreaterThanOrEqual(metrics.vh * 0.55);
  expect(metrics.canvasTop).toBeLessThan(metrics.vh * 0.3);
  expect(metrics.checkBottom).toBeLessThanOrEqual(metrics.vh);

  await drawStroke(page, 0.8, 0.3, 0.35, 0.35);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(errors).toEqual([]);
});

test('wash clears strokes and resets height, and undo restores them', async ({ page }) => {
  const errors = attachErrorGuard(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page);
  await startPractice(page, { surah: 1, from: 1, to: 1, method: 'canvas' });

  await drawStroke(page, 0.8, 0.2, 0.4, 0.22);
  await expect(page.getByText('1 stroke')).toBeVisible();
  const baseHeight = await page
    .getByTestId('lawh-write-canvas')
    .evaluate((el) => el.getBoundingClientRect().height);

  await page.getByRole('button', { name: 'Add another line' }).click();
  const grownHeight = await page
    .getByTestId('lawh-write-canvas')
    .evaluate((el) => el.getBoundingClientRect().height);
  expect(grownHeight).toBeGreaterThan(baseHeight);

  await page.getByRole('button', { name: 'Clear the tablet' }).click();
  await expect(page.getByText(/Tablet washed/i)).toBeVisible();
  const washedHeight = await page
    .getByTestId('lawh-write-canvas')
    .evaluate((el) => el.getBoundingClientRect().height);
  expect(washedHeight).toBeLessThanOrEqual(baseHeight + 2);

  await page.getByRole('button', { name: 'Undo clear' }).click();
  await expect(page.getByText('1 stroke')).toBeVisible();
  expect(errors).toEqual([]);
});

test('pointercancel discards an in-progress stroke instead of saving it', async ({ page }) => {
  await openHome(page);
  await startPractice(page, { surah: 1, from: 1, to: 1, method: 'canvas' });
  const canvas = page.getByTestId('lawh-write-canvas');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('canvas missing');
  const x = box.x + box.width * 0.5;
  const y = box.y + 120;

  await canvas.dispatchEvent('pointerdown', {
    pointerId: 7,
    pointerType: 'pen',
    isPrimary: true,
    button: 0,
    clientX: x,
    clientY: y,
  });
  await canvas.dispatchEvent('pointermove', {
    pointerId: 7,
    pointerType: 'pen',
    isPrimary: true,
    clientX: x + 40,
    clientY: y + 6,
  });
  await canvas.dispatchEvent('pointercancel', {
    pointerId: 7,
    pointerType: 'pen',
    isPrimary: true,
    clientX: x + 40,
    clientY: y + 6,
  });
  await expect(page.getByText('Write right to left')).toBeVisible();
  await expect(page.getByText(/1 stroke/)).toHaveCount(0);
});

test('rotation keeps strokes aligned with ruled lines', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page);
  await startPractice(page, { surah: 1, from: 1, to: 1, method: 'canvas' });
  const canvas = page.getByTestId('lawh-write-canvas');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('canvas missing');

  const initial = await canvas.evaluate((el) => ({
    sourceWidth: Number(el.getAttribute('data-source-width')),
    sourceLineHeight: Number(el.getAttribute('data-source-line-height')),
    scale: Number(el.getAttribute('data-scale')),
  }));
  expect(initial.scale).toBeGreaterThan(0.5);
  const drawY = box.y + initial.sourceLineHeight;
  await page.mouse.move(box.x + box.width * 0.2, drawY);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.45, drawY);
  await page.mouse.move(box.x + box.width * 0.7, drawY);
  await page.mouse.up();
  await expect(page.getByText('1 stroke')).toBeVisible();

  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(200);
  const rotated = await canvas.evaluate((el) => ({
    sourceWidth: Number(el.getAttribute('data-source-width')),
    sourceLineHeight: Number(el.getAttribute('data-source-line-height')),
    scale: Number(el.getAttribute('data-scale')),
    step: Number(el.getAttribute('data-ruled-step')),
  }));
  expect(rotated.sourceWidth).toBe(initial.sourceWidth);
  expect(rotated.sourceLineHeight).toBe(initial.sourceLineHeight);
  expect(rotated.scale).toBeGreaterThan(initial.scale * 1.5);
  expect(Math.abs(rotated.step - rotated.sourceLineHeight * rotated.scale)).toBeLessThan(1.5);

  // The ink stroke moved with the ruled line: sample the scaled line's pixels.
  const hasDarkInkNearScaledLine = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="lawh-write-canvas"]') as HTMLCanvasElement;
    const ctx = el.getContext('2d')!;
    const scale = Number(el.getAttribute('data-scale'));
    const sourceLineHeight = Number(el.getAttribute('data-source-line-height'));
    const expectedY = Math.round(sourceLineHeight * scale);
    const cx = Math.round(el.width * 0.5);
    for (let dy = -4; dy <= 4; dy += 1) {
      const row = expectedY + dy;
      if (row < 0 || row >= el.height) continue;
      const data = ctx.getImageData(cx - 20, row, 40, 1).data;
      for (let i = 0; i < data.length; i += 4) {
        const lum = data[i]! + data[i + 1]! + data[i + 2]!;
        if (lum < 300) return true;
      }
    }
    return false;
  });
  expect(hasDarkInkNearScaledLine).toBe(true);
});

test('sticky check pane stays pinned while scrolling long ayah 2:282', async ({ page }) => {
  const errors = attachErrorGuard(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page);
  await startPractice(page, { surah: 2, from: 282, to: 282, method: 'canvas' });
  await drawStroke(page, 0.8, 0.25, 0.4, 0.28);
  await page.getByTestId('check-writing-btn').click();
  const decline282 = page.getByTestId('decline-auto-check');
  await decline282.waitFor({ state: 'visible', timeout: 800 }).catch(() => {});
  if (await decline282.isVisible().catch(() => false)) {
    await decline282.click();
  }
  await expect(page.getByTestId('check-words-area')).toBeVisible();

  await page.evaluate(() => window.scrollTo(0, 800));
  const top = await page.locator('.check-writing-pane').evaluate((el) => el.getBoundingClientRect().top);
  expect(top).toBeGreaterThanOrEqual(0);
  expect(top).toBeLessThan(120);
  expect(errors).toEqual([]);
});

test('paper photo upload works locally through crop editor and check preview', async ({ page }) => {
  const errors = attachErrorGuard(page);
  await openHome(page);
  await startPractice(page, { surah: 1, from: 1, to: 1, method: 'paper' });

  const pngBase64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 400;
    c.height = 180;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#f5f2ea';
    ctx.fillRect(0, 0, 400, 180);
    ctx.strokeStyle = '#1f1b16';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(320, 90);
    ctx.lineTo(100, 90);
    ctx.stroke();
    return c.toDataURL('image/png').split(',')[1];
  });

  await page.getByTestId('paper-file-input').setInputFiles({
    name: 'paper-sample.png',
    mimeType: 'image/png',
    buffer: Buffer.from(pngBase64, 'base64'),
  });

  await expect(page.getByTestId('paper-crop-editor')).toBeVisible();
  await page.getByTestId('paper-apply-crop-btn').click();
  await expect(page.getByAltText('Cleaned photo of your handwritten ayah')).toBeVisible();
  await page.getByTestId('check-writing-btn').click();
  await expect(page.getByTestId('check-words-area')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zoom in photo' })).toBeVisible();
  await expect(page.getByAltText('Your handwritten paper photo')).toBeVisible();
  expect(errors).toEqual([]);
});

test('invalid paper file is rejected without crashing', async ({ page }) => {
  await openHome(page);
  await startPractice(page, { surah: 1, from: 1, to: 1, method: 'paper' });
  await page.getByTestId('paper-file-input').setInputFiles({
    name: 'not-an-image.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hello', 'utf8'),
  });
  await expect(page.getByRole('alert')).toContainText(/Could not read|image/i);
});

test('joining drill hides on 1:1 and uses previous surah last ayah for 112:1', async ({ page }) => {
  const errors = attachErrorGuard(page);
  await openHome(page);
  await openSurahList(page);
  await page.getByTestId('surah-row-1').click();
  await expect(page.getByTestId('surah-range-sheet')).toBeVisible();
  await page.getByLabel('From ayah').fill('1');
  await page.getByLabel('To ayah').fill('1');
  await expect(page.getByTestId('start-joining-btn')).toHaveCount(0);
  await page.getByTestId('surah-range-sheet').getByLabel('Close').click();

  await startPractice(page, { surah: 112, from: 1, to: 1, mode: 'joining' });
  await expect(page.locator('.practice-screen')).toContainText('Al-Masad, ayah 5');
  expect(errors).toEqual([]);
});

test('rapid settings taps persist, 200% text scales, credits and Amiri removal are right', async ({ page }) => {
  const errors = attachErrorGuard(page);
  await openHome(page);
  await goTab(page, 'Settings');

  await page.getByRole('button', { name: 'Bangla', exact: true }).click();
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await openMore(page);
  await page.getByRole('button', { name: 'Stylus only', exact: true }).click();

  await page.getByText('All sources and licences').click();
  const settingsText = await page.locator('main').innerText();
  expect(settingsText).toContain('Waqar144');
  expect(settingsText).not.toContain('vv2');
  expect(settingsText).not.toContain('Amiri Quran');

  await page.waitForTimeout(250);
  await page.reload();
  await goTab(page, 'Settings');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Bangla', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await openMore(page);
  await expect(page.getByRole('button', { name: 'Stylus only', exact: true })).toHaveAttribute('aria-pressed', 'true');

  const h1Normal = await page.locator('h1').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  const h1Scaled = await page.locator('h1').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(h1Scaled).toBeGreaterThan(h1Normal * 1.6);
  expect(errors).toEqual([]);
});

test('home due list renders in mushaf order; mushaf shows meta and app surah picker tracks active surah', async ({ page }) => {
  const errors = attachErrorGuard(page);
  await openHome(page);

  await startPractice(page, { surah: 114, from: 6, to: 6, method: 'canvas' });
  await finishHandwritingAyahs(page, 1);
  await expect(page.getByTestId('choose-surah')).toBeVisible();

  await startPractice(page, { surah: 114, from: 4, to: 6, method: 'canvas' });
  await finishHandwritingAyahs(page, 3);
  await expect(page.getByTestId('choose-surah')).toBeVisible();

  await expect(page.getByRole('region', { name: 'Coming up' })).toContainText('An-Nas, ayahs 4-6');
  await expect(page.getByRole('region', { name: 'Coming up' })).toContainText('An-Nas, ayah 6');

  // The next day both are due, and the list follows the mushaf.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('quran-scribed');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('cards', 'readwrite');
          const store = tx.objectStore('cards');
          const all = store.getAll();
          all.onsuccess = () => {
            for (const c of all.result) {
              store.put({ ...c, due: Date.now() - 3_600_000, lastReviewAt: Date.now() - 86_400_000 });
            }
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      })
  );
  await page.reload();
  const queue = page.getByRole('region', { name: 'Revision queue' });
  await expect(queue).toContainText('2 portions due');
  await expect(queue.getByRole('listitem').nth(0)).toContainText('An-Nas, ayahs 4-6');
  await expect(queue.getByRole('listitem').nth(1)).toContainText('An-Nas, ayah 6');

  await goTab(page, 'Mushaf');
  await openMushafPage(page, 187);
  await expect(page.getByTestId('mushaf-meta')).toContainText('At-Tawba');
  await expect(page.getByTestId('mushaf-meta')).toContainText('Juz');
  await expect(page.getByTestId('mushaf-meta')).toContainText('Page 187');
  await expect(page.locator('select[aria-label="Jump to surah"]')).toHaveCount(0);

  await page.getByTestId('mushaf-goto-btn').click();
  await expect(page.getByTestId('mushaf-surah-sheet')).toBeVisible();
  await page.getByTestId('mushaf-surah-search').fill('112');
  await page.getByTestId('mushaf-surah-row-112').click();
  await expect(page.getByTestId('mushaf-sheet')).toHaveAttribute('aria-label', 'Mushaf page 604');
  await expect(page.getByTestId('mushaf-meta')).toContainText('Al-Ikhlas');
  expect(errors).toEqual([]);
});

test('mushaf lines never wrap or overflow on dense pages across 390, 820 and 1440 widths', async ({ page }) => {
  const errors = attachErrorGuard(page);
  const pagesToTest = [2, 3, 50, 282, 440, 604];
  const widths = [390, 820, 1440];

  await openHome(page);
  await goTab(page, 'Mushaf');

  for (const w of widths) {
    await page.setViewportSize({ width: w, height: 900 });
    for (const p of pagesToTest) {
      await openMushafPage(page, p);
      await page.waitForTimeout(100);

      const issues = await page.evaluate(() => {
        const problems: string[] = [];
        if (document.documentElement.scrollWidth > window.innerWidth) problems.push('the screen is wider than the window');
        const lines = Array.from(document.querySelectorAll('.is-current .mushaf-line')) as HTMLElement[];
        for (const line of lines) {
          const lineNum = line.dataset.line ?? '?';
          if (line.scrollWidth > line.clientWidth + 2) {
            problems.push(`line ${lineNum} overflows (${line.scrollWidth} > ${line.clientWidth})`);
          }
          const words = Array.from(line.querySelectorAll('.mushaf-word')) as HTMLElement[];
          if (words.length >= 2) {
            const firstTop = words[0]!.getBoundingClientRect().top;
            for (const word of words) {
              if (Math.abs(word.getBoundingClientRect().top - firstTop) > 12) {
                problems.push(`line ${lineNum} wrapped`);
                break;
              }
            }
          }
        }
        return problems;
      });
      expect(issues, `Page ${p} at width ${w}px`).toEqual([]);
    }
  }
  expect(errors).toEqual([]);
});

test('backup export and import round trip with broken file guard', async ({ page }) => {
  const errors = attachErrorGuard(page);
  await openHome(page);
  await startPractice(page, { surah: 1, from: 1, to: 1, method: 'canvas' });
  await finishHandwritingAyahs(page, 1);
  await expect(page.getByTestId('choose-surah')).toBeVisible();

  await goTab(page, 'Settings');
  await openMore(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-backup-btn').click(),
  ]);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const backupJson = Buffer.concat(chunks).toString('utf8');
  const parsed = JSON.parse(backupJson) as {
    app: string;
    schemaVersion: number;
    cards: unknown[];
    attempts: unknown[];
  };
  expect(parsed.app).toBe('quran-scribe');
  expect(parsed.schemaVersion).toBe(1);
  expect(parsed.cards.length).toBeGreaterThanOrEqual(1);
  expect(parsed.attempts.length).toBeGreaterThanOrEqual(1);

  await page.getByTestId('import-backup-input').setInputFiles({
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"app":"wrong","bad":true}', 'utf8'),
  });
  await expect(page.getByTestId('backup-error')).toBeVisible();

  await page.getByTestId('import-backup-input').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(backupJson, 'utf8'),
  });
  await expect(page.getByTestId('backup-confirm-dialog')).toBeVisible();
  await expect(page.getByTestId('backup-confirm-dialog')).toContainText('This backup has');
  await page.getByTestId('restore-replace').click();
  await expect(page.getByTestId('replace-sheet')).toBeVisible(); // replacing asks once more
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('backup-status')).toContainText('Restored');
  expect(errors).toEqual([]);
});

test('asks no foreign origin for anything but word meanings, across all screens', async ({ page }) => {
  const errors = attachErrorGuard(page);
  const foreignRequests: string[] = [];
  const allowedOrigin = new URL(
    process.env.PLAYWRIGHT_TEST_BASE_URL || 'http://127.0.0.1:4173'
  ).origin;

  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('data:') || url.startsWith('blob:')) return;
    // The only one: the word meanings of the surah being practised, and nothing about the user.
    if (url === 'https://api.quran.com/api/v4/verses/by_chapter/1?words=true&word_fields=text_qpc_hafs&language=en&per_page=50&page=1') return;
    if (!url.startsWith(allowedOrigin)) foreignRequests.push(url);
  });

  await openHome(page);
  await startPractice(page, { surah: 1, from: 1, to: 1, method: 'canvas' });
  await finishHandwritingAyahs(page, 1);
  await expect(page.getByTestId('choose-surah')).toBeVisible();

  await goTab(page, 'Mushaf');
  await expect(page.locator('.mushaf-word').first()).toBeVisible();
  await goTab(page, 'Progress');
  await expect(page.getByTestId('quran-map')).toBeVisible();
  await goTab(page, 'Settings');
  await expect(page.getByText('Theme', { exact: true })).toBeVisible();

  expect(foreignRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('offline mode works after first load including mushaf and translations', async ({ page, context }) => {
  const errors = attachErrorGuard(page);
  await openHome(page);
  await expect(page.getByTestId('offline-ready')).toBeVisible({ timeout: 30_000 });

  await page.evaluate(async () => {
    if ('serviceWorker' in navigator) {
      await navigator.serviceWorker.ready;
    }
  });
  await page.reload();
  await expect(page.getByTestId('choose-surah')).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('choose-surah')).toBeVisible();

  await goTab(page, 'Mushaf');
  await expect(page.locator('.mushaf-word').first()).toBeVisible();

  await goTab(page, 'Progress');
  await expect(page.getByTestId('quran-map')).toBeVisible();

  await goTab(page, 'Settings');
  await expect(page.getByText('Theme', { exact: true })).toBeVisible();

  await context.setOffline(false);
  expect(errors).toEqual([]);
});

test('first handwriting use offers automatic check plainly; declining leaves neutral self-check and keeps rating blocked until marked', async ({ page }) => {
  const errors = attachErrorGuard(page);
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1, method: 'canvas', autoCheck: 'leave-open' });

  // Sheet does not open before writing; Check is disabled until a stroke is drawn.
  const sheet = page.getByTestId('handwriting-auto-sheet');
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId('check-writing-btn')).toBeDisabled();
  await expect(page.getByTestId('handwriting-tip')).toContainText('Write with your finger or a stylus');

  await drawStroke(page, 0.8, 0.25, 0.4, 0.28);
  await expect(page.getByTestId('check-writing-btn')).toBeEnabled();
  await page.getByTestId('check-writing-btn').click();

  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('one-time download of about 23 MB');
  await expect(sheet).toContainText('You can also mark your writing yourself');
  const cachesBefore = await page.evaluate(() => caches.keys());
  expect(cachesBefore).not.toContain('quran-scribed-recognition-v1');

  await page.getByTestId('decline-auto-check').click();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId('check-words-area')).toBeVisible();
  for (let i = 0; i < 4; i += 1) {
    const chip = page.getByTestId(`word-chip-${i}`);
    await expect(chip).toHaveAttribute('data-mark', 'undecided');
    await expect(chip).toHaveAccessibleName(`Word ${i + 1}: Please check. Tap to change.`);
  }
  await expect(page.getByTestId('handwriting-auto-note')).toHaveCount(0);
  // The user's own marks come first: nothing is finished or saved before them.
  await expect(page.getByTestId('check-next-btn')).toBeDisabled();
  await expect(page.getByTestId('closing-line')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('cancelled model download can retry; real model checks a drawn page conservatively and can be removed in Settings', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = attachErrorGuard(page);
  const foreignRequests: string[] = [];
  const allowedOrigin = new URL(
    process.env.PLAYWRIGHT_TEST_BASE_URL || 'http://127.0.0.1:4173'
  ).origin;
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('data:') || url.startsWith('blob:')) return;
    // The word meanings of the surah being practised, and nothing about the user.
    if (url === 'https://api.quran.com/api/v4/verses/by_chapter/112?words=true&word_fields=text_qpc_hafs&language=en&per_page=50&page=1') return;
    if (!url.startsWith(allowedOrigin)) foreignRequests.push(url);
  });

  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1, method: 'canvas', autoCheck: 'leave-open' });
  await drawStroke(page, 0.8, 0.25, 0.4, 0.28);
  await page.getByTestId('check-writing-btn').click();
  await page.getByTestId('accept-auto-check').click();
  await expect(page.getByTestId('auto-progress-label')).toBeVisible();
  await page.getByTestId('cancel-auto-download').click();
  await expect(page.getByTestId('auto-message')).toContainText(/cancelled/i);

  const cacheAfterCancel = await page.evaluate(async () => {
    if (!('caches' in window)) return [];
    const cache = await caches.open('quran-scribed-recognition-v1');
    return (await cache.keys()).map((req) => req.url);
  });
  expect(cacheAfterCancel.some((url) => url.includes('arabic-ppocrv5-rec.onnx'))).toBe(false);

  await page.getByTestId('retry-auto-download').click();
  await expect(page.getByTestId('handwriting-auto-sheet')).toBeHidden({ timeout: 60_000 });
  // Auto-check ran on the single stroke that triggered the offer; return to write stage for the multi-line check.
  await expect(page.getByTestId('check-words-area')).toBeVisible({ timeout: 25_000 });
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByTestId('lawh-write-canvas')).toBeVisible();

  const cacheAfterDownload = await page.evaluate(async () => {
    const cache = await caches.open('quran-scribed-recognition-v1');
    return (await cache.keys()).map((req) => req.url);
  });
  expect(cacheAfterDownload.some((url) => url.includes('arabic-ppocrv5-rec.onnx'))).toBe(true);
  expect(cacheAfterDownload.some((url) => url.includes('wasm.bin'))).toBe(true);

  // Model files are fetched on request, not embedded in the install precache.
  const swText = await page.evaluate(async () => {
    const res = await fetch('/sw.js');
    return res.text();
  });
  expect(swText).not.toContain('arabic-ppocrv5-rec.onnx');
  expect(swText).not.toContain('wasm.bin');

  // The worker runs without cross-origin isolation headers (GitHub Pages cannot set them).
  expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(false);

  // Draw a page of several strokes across two lines and check with the real model.
  await drawStroke(page, 0.82, 0.16, 0.56, 0.18);
  await drawStroke(page, 0.52, 0.16, 0.3, 0.2);
  await drawStroke(page, 0.8, 0.38, 0.55, 0.4);
  await drawStroke(page, 0.5, 0.38, 0.28, 0.42);
  await page.getByTestId('check-writing-btn').click();
  await expect(page.getByTestId('check-words-area')).toBeVisible({ timeout: 25_000 });
  const marks = await page
    .locator('[data-testid^="word-chip-"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-mark')));
  expect(marks).toHaveLength(4);
  expect(marks.every((m) => m === 'correct' || m === 'undecided')).toBe(true);
  expect(marks).not.toContain('wrong');
  const undecidedChips = page.locator('[data-testid^="word-chip-"][data-mark="undecided"]');
  const undecidedCount = await undecidedChips.count();
  if (undecidedCount > 0) {
    for (let i = 0; i < undecidedCount; i += 1) {
      await expect(undecidedChips.nth(i)).toHaveAccessibleName(/Please check/);
    }
    await expect(page.getByTestId('handwriting-auto-note')).toBeVisible();
  }

  await page.getByRole('button', { name: 'Rest are correct' }).click();
  await expect(page.getByTestId('check-next-btn')).toBeEnabled();
  await page.getByTestId('check-next-btn').click();
  await expect(page.getByTestId('choose-surah')).toBeVisible();

  await goTab(page, 'Settings');
  await openMore(page);
  await expect(page.getByText('Automatic check', { exact: true })).toBeVisible();
  await expect(page.getByTestId('remove-handwriting-model')).toBeVisible();
  await page.getByTestId('remove-handwriting-model').click();
  await expect(page.getByTestId('recognition-status')).toContainText(/removed/i);
  const cachesAfterRemove = await page.evaluate(() => caches.keys());
  expect(cachesAfterRemove).not.toContain('quran-scribed-recognition-v1');

  expect(foreignRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('downloaded handwriting model keeps working offline after reload without network requests', async ({ page, context }) => {
  test.setTimeout(90_000);
  const errors = attachErrorGuard(page);
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1, method: 'canvas', autoCheck: 'leave-open' });
  await drawStroke(page, 0.8, 0.25, 0.4, 0.28);
  await page.getByTestId('check-writing-btn').click();
  await page.getByTestId('accept-auto-check').click();
  await expect(page.getByTestId('handwriting-auto-sheet')).toBeHidden({ timeout: 60_000 });

  await page.evaluate(async () => {
    if ('serviceWorker' in navigator) await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(page.getByTestId('choose-surah')).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('choose-surah')).toBeVisible();
  await startPractice(page, { surah: 112, from: 1, to: 1, method: 'canvas' });
  // Model was cached, so no first-use offer appears.
  await expect(page.getByTestId('handwriting-auto-sheet')).toHaveCount(0);
  await drawStroke(page, 0.8, 0.25, 0.45, 0.28);
  await page.getByTestId('check-writing-btn').click();
  await expect(page.getByTestId('check-words-area')).toBeVisible({ timeout: 25_000 });
  const marks = await page
    .locator('[data-testid^="word-chip-"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-mark')));
  expect(marks.every((m) => m === 'correct' || m === 'undecided')).toBe(true);

  await context.setOffline(false);
  expect(errors).toEqual([]);
});

test('token design page is not reachable in the product build', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('onboarding-flow')).toBeVisible();
  await page.getByTestId('onboarding-skip').click();
  await expect(page.getByTestId('choose-surah')).toBeVisible();

  await page.evaluate(() => {
    window.location.hash = '#design';
  });
  await expect(page.getByTestId('choose-surah')).toBeVisible();
  await expect(page.locator('.ds-preview')).toHaveCount(0);
  expect(await page.locator('body').innerText()).not.toContain('Design System Preview');
  expect(await page.locator('main').innerText()).not.toContain('Token');
});

test('onboarding teaches 112:1 with no type error and can be skipped', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('onboarding-flow')).toBeVisible();
  await expect(page.getByTestId('onboarding-skip')).toBeVisible();
  await page.getByTestId('onboarding-skip').click();
  await expect(page.getByTestId('choose-surah')).toBeVisible();
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });
  await typeWordKeys(page, ['L:ق']);
  await expect(page.getByTestId('compose-word-0')).not.toBeEmpty();
});
