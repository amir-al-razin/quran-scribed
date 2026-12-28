import { expect, test, type Page } from '@playwright/test';
import { typedToText } from '../src/compose/index';
import { finishHandwritingAyahs, openHome, startPractice, typeWordKeys, checkLetters, openMore } from './helpers';

test.describe.configure({ timeout: 240_000 });

async function goTab(page: Page, label: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 390;
  const root = width >= 1024 ? page.locator('.sidebar') : page.locator('.bottom-nav');
  await root.getByRole('button', { name: label }).click();
}

async function auditLayout(page: Page, label: string): Promise<void> {
  const result = await page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
    const badTouch: Array<{ cls: string; w: number; h: number; text: string }> = [];
    const smallInputs: Array<{ type: string; fs: number }> = [];
    for (const el of Array.from(document.querySelectorAll('button, a, input, select, [role="button"]'))) {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      if (!(r.width > 0 && r.height > 0) || s.visibility === 'hidden' || s.display === 'none') continue;
      if (el.closest('.sr-only') || el.classList.contains('mushaf-word')) continue;
      if (s.clipPath === 'inset(50%)') continue; // on a touch screen only for a screen reader, like .sr-only
      const target = el.closest('.qs-checkbox-hit') ?? el;
      const tr = target.getBoundingClientRect();
      if (tr.width < 43.5 || tr.height < 43.5) {
        badTouch.push({
          cls: (el.className || '').toString().slice(0, 50),
          w: Math.round(r.width),
          h: Math.round(r.height),
          text: (el.textContent || '').trim().slice(0, 24),
        });
      }
    }
    for (const el of Array.from(document.querySelectorAll('input, select'))) {
      const r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) continue;
      const input = el as HTMLInputElement;
      if (['checkbox', 'range', 'file'].includes(input.type)) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 15.9) smallInputs.push({ type: input.type, fs });
    }
    return { overflow, badTouch: badTouch.slice(0, 12), smallInputs };
  });
  expect(result.overflow, `${label}: sideways scroll`).toBe(false);
  expect(result.smallInputs, `${label}: inputs below 16px`).toEqual([]);
  expect(result.badTouch, `${label}: touch targets below 44px`).toEqual([]);
}

test('all phone sizes and landscape have no sideways scroll, safe targets, and 16px inputs across screens', async ({ page }) => {
  const sizes: Array<[number, number]> = [
    [320, 568],
    [360, 640],
    [360, 740],
    [390, 844],
    [430, 932],
    [740, 360],
  ];

  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.goto(`/?phone=${width}x${height}#skip-onboarding`);
    await expect(page.getByTestId('choose-surah')).toBeVisible();
    await auditLayout(page, `home ${width}x${height}`);
    const navBox = await page.locator('.bottom-nav').boundingBox();
    expect(navBox, 'bottom nav').toBeTruthy();
    expect((navBox?.y ?? 0) + (navBox?.height ?? 0)).toBeLessThanOrEqual(height + 1);

    await page.getByTestId('choose-surah').click();
    await page.getByTestId('surah-search-input').fill('112');
    await page.getByTestId('surah-row-112').click();
    const sheet = page.getByTestId('surah-range-sheet');
    await expect(sheet).toBeVisible();
    await auditLayout(page, `surah sheet ${width}x${height}`);
    const sheetBox = await sheet.boundingBox();
    expect(sheetBox?.y ?? 9999).toBeGreaterThanOrEqual(0);
    expect((sheetBox?.y ?? 0) + (sheetBox?.height ?? 0)).toBeLessThanOrEqual(height + 1);
    await page.getByTestId('surah-range-sheet').getByLabel('Close').click();
    await expect(sheet).toBeHidden();

    await startPractice(page, { surah: 112, from: 1, to: 1 });
    await auditLayout(page, `practice ${width}x${height}`);
    const checkBox = await page.getByTestId('kb-check').boundingBox();
    expect(checkBox?.y ?? 9999).toBeLessThan(height);
    expect((checkBox?.y ?? 0) + (checkBox?.height ?? 0)).toBeLessThanOrEqual(height + 1);
    const overflowPractice = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflowPractice).toBe(false);

    await page.getByTestId('practice-options-btn').click();
    await expect(page.getByTestId('practice-options-sheet')).toBeVisible();
    await auditLayout(page, `options sheet ${width}x${height}`);
    // Escape closes through history without leaving the page.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('practice-options-sheet')).toBeHidden();

    await typeWordKeys(page, ['L:ق', 'L:و']);
    await checkLetters(page);
    await expect(page.getByTestId('letters-check-results')).toBeVisible();
    await auditLayout(page, `check ${width}x${height}`);
    const bottomBar = await page.locator('.check-bottom-bar').boundingBox();
    expect((bottomBar?.y ?? 0) + (bottomBar?.height ?? 0)).toBeLessThanOrEqual(height + 1);

    await page.getByRole('button', { name: 'Back to home' }).click();
    await expect(page.getByTestId('choose-surah')).toBeVisible();
    await goTab(page, 'Mushaf');
    await expect(page.locator('.is-current .mushaf-word').first()).toBeVisible();
    await auditLayout(page, `mushaf ${width}x${height}`);
    const mushafOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(mushafOverflow).toBe(false);

    await goTab(page, 'Progress');
    await expect(page.getByTestId('quran-map')).toBeVisible();
    await auditLayout(page, `progress ${width}x${height}`);

    await goTab(page, 'Settings');
    await expect(page.getByText('Theme', { exact: true })).toBeVisible();
    await auditLayout(page, `settings ${width}x${height}`);
  }
});

test('14 letter keys plus marks fit 360x640 with the ayah and Check; landscape puts ayah beside keys', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/?kb=fit#skip-onboarding');
  await expect(page.getByTestId('choose-surah')).toBeVisible();
  // 3:49 and 15:77 have the fullest keyboards; 15:77 needs 14 letters and 7 marks at once.
  await startPractice(page, { surah: 15, from: 77, to: 77 });
  await page.getByTestId('practice-options-btn').click();
  await page.getByTestId('opt-level-full').click();
  await expect(page.getByTestId('opt-level-full')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('practice-options-sheet')).toBeHidden();

  const fit = await page.evaluate(() => {
    const rect = (sel: string) => {
      const el = document.querySelector(sel)!;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
    };
    const keys = Array.from(document.querySelectorAll('.kb-key')) as HTMLElement[];
    return {
      letters: document.querySelectorAll('[data-key-kind="letter"]').length,
      marks: document.querySelectorAll('[data-key-kind="mark"]').length,
      kb: rect('.kb-dock'),
      hero: rect('.compose-hero'),
      check: rect('.kb-check-btn'),
      word: rect('.compose-word'),
      minKeyW: Math.min(...keys.map((k) => k.getBoundingClientRect().width)),
      minKeyH: Math.min(...keys.map((k) => k.getBoundingClientRect().height)),
      vh: window.innerHeight,
      vw: window.innerWidth,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });

  expect(fit.letters).toBe(14);
  expect(fit.marks).toBeGreaterThanOrEqual(6);
  expect(fit.overflow).toBe(false);
  expect(fit.kb.bottom).toBeLessThanOrEqual(fit.vh + 1);
  expect(fit.check.bottom).toBeLessThanOrEqual(fit.vh + 1);
  expect(fit.hero.h).toBeGreaterThanOrEqual(120);
  expect(fit.minKeyW).toBeGreaterThanOrEqual(44);
  expect(fit.minKeyH).toBeGreaterThanOrEqual(44);

  // Landscape: ayah hero on the left and keys on the right, both in the viewport.
  await page.setViewportSize({ width: 740, height: 360 });
  await page.getByRole('button', { name: 'Back to home' }).click();
  await expect(page.getByTestId('choose-surah')).toBeVisible();
  await startPractice(page, { surah: 112, from: 1, to: 1 });
  const landscape = await page.evaluate(() => {
    const rect = (sel: string) => {
      const el = document.querySelector(sel)!;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
    };
    return {
      hero: rect('.compose-hero'),
      kb: rect('.kb-dock'),
      check: rect('.kb-check-btn'),
      vh: window.innerHeight,
      vw: window.innerWidth,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });
  expect(landscape.overflow).toBe(false);
  expect(landscape.hero.right).toBeLessThanOrEqual(landscape.kb.x + 2);
  expect(landscape.kb.bottom).toBeLessThanOrEqual(landscape.vh + 1);
  expect(landscape.check.bottom).toBeLessThanOrEqual(landscape.vh + 1);
  await expect(page.locator('.compose-word').first()).toBeVisible();
});

test('Android back closes sheets and steps back within practice without leaving or losing work', async ({ page }) => {
  await page.goto('/?back=test#skip-onboarding');
  await expect(page.getByTestId('choose-surah')).toBeVisible();

  // Back closes the surah sheet, then the list.
  await page.getByTestId('choose-surah').click();
  await page.getByTestId('surah-search-input').fill('112');
  await page.getByTestId('surah-row-112').click();
  await expect(page.getByTestId('surah-range-sheet')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('surah-range-sheet')).toBeHidden();
  await expect(page.getByTestId('surah-search-input')).toHaveValue('112');
  await page.goBack();
  await expect(page.getByTestId('choose-surah')).toBeVisible();

  // Two ayahs: the result of the last one is the end of the practice, where Back leads Home.
  await startPractice(page, { surah: 112, from: 1, to: 2 });
  await page.getByTestId('practice-options-btn').click();
  await expect(page.getByTestId('practice-options-sheet')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('practice-options-sheet')).toBeHidden();
  await expect(page.getByTestId('letters-stage')).toBeVisible();

  await typeWordKeys(page, ['L:ق']);
  await page.getByTestId('hint-btn').click();
  await checkLetters(page);
  await expect(page.getByTestId('letters-check-results')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('letters-stage')).toBeVisible();
  await expect(page.getByTestId('letters-check-results')).toHaveCount(0);
  await page.goBack();
  await expect(page.getByTestId('choose-surah')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Unfinished draft' })).toContainText('Left to write: Al-Ikhlas, ayah 2');
});

test('work left within the save delay still shows as unfinished on Home', async ({ page }) => {
  // Hold back the 100 ms draft timer so only the save made while leaving can store the work.
  await page.addInitScript(() => {
    const original = window.setTimeout.bind(window);
    window.setTimeout = ((fn: TimerHandler, delay?: number, ...args: unknown[]) =>
      original(fn, delay === 100 ? 3_600_000 : delay, ...args)) as typeof window.setTimeout;
  });
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });
  await typeWordKeys(page, ['L:ق']);
  await page.goBack();
  await expect(page.getByTestId('choose-surah')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Unfinished draft' })).toContainText('Al-Ikhlas, ayah 1');
});

test('key presses are fast, rapid taps lose no keys, and no phone keyboard or double-tap zoom opens', async ({ page }) => {
  await openHome(page);
  await startPractice(page, { surah: 112, from: 1, to: 1 });

  // The middle of five presses: one hiccup of a busy machine says nothing about the app.
  const times: number[] = [];
  for (let i = 0; i < 5; i += 1) {
    if (i > 0) await page.getByTestId('kb-backspace').dispatchEvent('pointerdown');
    times.push(
      await page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const btn = document.querySelector('[data-key-id="L:ق"]')!;
            const t0 = performance.now();
            btn.dispatchEvent(
              new PointerEvent('pointerdown', {
                bubbles: true,
                cancelable: true,
                pointerId: 1,
                pointerType: 'touch',
              })
            );
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - t0)));
          })
      )
    );
  }
  expect(times.sort((a, b) => a - b)[2]).toBeLessThan(100);
  await expect(page.getByTestId('compose-word-0')).not.toBeEmpty();

  await page.getByTestId('kb-backspace').dispatchEvent('pointerdown');

  const rapid = await page.evaluate(() => {
    const ids = ['L:ه', 'L:و', 'L:ا'];
    for (let i = 0; i < ids.length; i += 1) {
      const btn = document.querySelector(`[data-key-id="${ids[i]}"]`)!;
      btn.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          pointerId: 10 + i,
          pointerType: 'touch',
        })
      );
    }
    return true;
  });
  expect(rapid).toBe(true);
  await expect(page.getByTestId('compose-word-0')).toHaveText(typedToText(['L:ه', 'L:و', 'L:ا']));

  await page.locator('[data-key-id="L:ه"]').tap();
  const activeTag = await page.evaluate(() => document.activeElement?.tagName ?? '');
  expect(['INPUT', 'TEXTAREA', 'SELECT']).not.toContain(activeTag);

  const css = await page.evaluate(() => {
    const key = getComputedStyle(document.querySelector('.kb-key')!);
    const canvasMeta = document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '';
    return {
      keyTouchAction: key.touchAction,
      keyUserSelect: key.userSelect || key.webkitUserSelect,
      viewport: canvasMeta,
    };
  });
  expect(css.keyTouchAction).toBe('manipulation');
  expect(['none', 'none']).toContain(css.keyUserSelect);
  expect(css.viewport).toContain('viewport-fit=cover');
  expect(css.viewport).not.toContain('user-scalable=no');

  // Drawing tablet keeps touch gestures, and the app declares no overscroll pull-to-refresh.
  await page.getByRole('button', { name: 'Back to home' }).click();
  await expect(page.getByTestId('choose-surah')).toBeVisible();
  await startPractice(page, { surah: 1, from: 1, to: 1, method: 'canvas' });
  const canvasTouch = await page
    .getByTestId('lawh-write-canvas')
    .evaluate((el) => getComputedStyle(el).touchAction);
  expect(canvasTouch).toBe('none');
  const overscroll = await page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY);
  expect(['none', 'contain']).toContain(overscroll);
  await finishHandwritingAyahs(page, 0);
});

test('first-run onboarding cue has side padding and fits small phones', async ({ page }) => {
  for (const [width, height] of [
    [320, 568],
    [390, 844],
  ] as Array<[number, number]>) {
    await page.setViewportSize({ width, height });
    await page.goto(`/?onboarding=${width}x${height}`);
    await expect(page.getByTestId('onboarding-flow')).toBeVisible();
    await auditLayout(page, `onboarding ${width}x${height}`);
    const cueMetrics = await page.evaluate(() => {
      const card = document.querySelector('.onb-card')!;
      const text = document.querySelector('.onb-cue')!;
      const topbar = document.querySelector('.onb-topbar')!.getBoundingClientRect();
      const style = getComputedStyle(card);
      const rect = text.getBoundingClientRect();
      return {
        paddingLeft: parseFloat(style.paddingLeft),
        paddingRight: parseFloat(style.paddingRight),
        top: rect.top,
        topbarBottom: topbar.bottom,
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    });
    expect(cueMetrics.paddingLeft).toBeGreaterThanOrEqual(12);
    expect(cueMetrics.paddingRight).toBeGreaterThanOrEqual(12);
    expect(cueMetrics.top).toBeGreaterThan(cueMetrics.topbarBottom + 4);
    expect(cueMetrics.overflow).toBe(false);
  }
});

test('iPhone Safari shows the short Share then Add to Home Screen steps', async ({ page }, testInfo) => {
  if (testInfo.project.name !== 'mobile-webkit') return;
  await openHome(page);
  await goTab(page, 'Settings');
  await openMore(page);
  await expect(page.getByTestId('install-ios-steps')).toContainText('Tap Share');
  await expect(page.getByTestId('install-ios-steps')).toContainText('Add to Home Screen');
});
