import { expect, test, type Page } from '@playwright/test';
import { solution } from '../src/compose/index';
import { ayahWords, openHome, startPractice } from './helpers';

const by = (page: Page, id: string) => page.getByTestId(id);

/** Type a word using the on-screen desktop shortcut badges (`data-shortcut`). */
async function typeWordByShortcuts(page: Page, keyIds: string[], uppercase = false): Promise<void> {
  for (const id of keyIds) {
    const shortcut = await page.locator(`[data-key-id="${id}"]`).getAttribute('data-shortcut');
    expect(shortcut, `Expected desktop shortcut on ${id}`).toBeTruthy();
    const ch = uppercase ? shortcut!.toUpperCase() : shortcut!;
    await page.keyboard.press(ch);
  }
}

test.describe('desktop positional keyboard shortcuts', () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false });

  test('RTL spatial order: visually leftmost key is Q, typing q inserts that exact letter, compact width', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });

    // Compact desktop keyboard width (<= 600px) with no horizontal overflow.
    const kbMetrics = await page.evaluate(() => {
      const dock = document.querySelector('.kb-dock')!.getBoundingClientRect();
      return {
        width: Math.round(dock.width),
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    });
    expect(kbMetrics.width).toBeLessThanOrEqual(600);
    expect(kbMetrics.width).toBeGreaterThanOrEqual(480);
    expect(kbMetrics.overflow).toBe(false);

    // Every visible badge is inside a letter key and aria-hidden.
    const badges = page.locator('.kb-key-badge');
    const badgeCount = await badges.count();
    expect(badgeCount).toBeGreaterThan(0);
    for (let i = 0; i < badgeCount; i += 1) {
      await expect(badges.nth(i)).toBeVisible();
      await expect(badges.nth(i)).toHaveAttribute('aria-hidden', 'true');
    }

    // Group letter keys by visual row (y), sort each row left-to-right by x.
    const visualRows = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll<HTMLElement>('[data-key-kind="letter"]'));
      const rows: Array<Array<{ x: number; y: number; id: string; shortcut: string; badge: string }>> = [];
      for (const el of els) {
        const r = el.getBoundingClientRect();
        const item = {
          x: r.x,
          y: Math.round(r.y / 10) * 10,
          id: el.getAttribute('data-key-id') ?? '',
          shortcut: el.getAttribute('data-shortcut') ?? '',
          badge: (el.querySelector('.kb-key-badge')?.textContent ?? '').trim(),
        };
        const row = rows.find((g) => Math.abs(g[0]!.y - item.y) <= 12);
        if (row) row.push(item);
        else rows.push([item]);
      }
      rows.sort((a, b) => a[0]!.y - b[0]!.y);
      for (const row of rows) row.sort((a, b) => a.x - b.x);
      return rows;
    });

    expect(visualRows.length).toBeGreaterThanOrEqual(1);
    const row1Expected = ['q', 'w', 'e', 'r', 't', 'y', 'u'];
    const row2Expected = ['a', 's', 'd', 'f', 'g', 'h', 'j'];
    expect(visualRows[0]!.map((k) => k.shortcut)).toEqual(row1Expected.slice(0, visualRows[0]!.length));
    expect(visualRows[0]!.map((k) => k.badge)).toEqual(row1Expected.slice(0, visualRows[0]!.length).map((c) => c.toUpperCase()));
    if (visualRows[1]) {
      expect(visualRows[1]!.map((k) => k.shortcut)).toEqual(row2Expected.slice(0, visualRows[1]!.length));
    }

    // Pressing physical 'q' types the visually leftmost key (not the rightmost RTL index 0 key).
    const leftmost = visualRows[0]![0]!;
    // Observe the brief (~100ms) is-pressed flash deterministically so slow CI never misses it.
    await page.evaluate((id) => {
      const btn = document.querySelector(`[data-key-id="${id}"]`)!;
      (window as unknown as { __sawPressed?: boolean }).__sawPressed = false;
      const obs = new MutationObserver(() => {
        if (btn.classList.contains('is-pressed')) {
          (window as unknown as { __sawPressed?: boolean }).__sawPressed = true;
          obs.disconnect();
        }
      });
      obs.observe(btn, { attributes: true, attributeFilter: ['class'] });
    }, leftmost.id);
    await page.keyboard.press('q');
    await expect.poll(() => page.evaluate(() => (window as unknown as { __sawPressed?: boolean }).__sawPressed)).toBe(true);
    await expect(by(page, 'compose-word-0')).toHaveText(leftmost.id.slice(2));
    await page.keyboard.press('Backspace');

    // Uppercase (CapsLock) works the same.
    await page.keyboard.press('Q');
    await expect(by(page, 'compose-word-0')).toHaveText(leftmost.id.slice(2));
    await page.keyboard.press('Backspace');

    // Footer cue is concise and visible on desktop.
    await expect(page.locator('.kb-desktop-hint')).toBeVisible();
    await expect(page.locator('.kb-desktop-hint')).toContainText('Shown keys or Arabic');
  });

  test('full ayah and missed-words practice without mouse, plus / for hint and Enter to check/advance', async ({ page }) => {
    const words = ayahWords(112, 1);
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });

    // '/' triggers Hint without stealing focus.
    await page.keyboard.press('/');
    await expect(by(page, 'hint-btn')).toContainText('1');
    await expect(by(page, 'compose-hint-text')).toBeVisible();

    // Type words using positional shortcuts, intentionally missing word 2.
    await typeWordByShortcuts(page, solution(words[0]!, 'letters'));
    await page.keyboard.press('Space');
    await typeWordByShortcuts(page, solution(words[0]!, 'letters')); // wrong for word 2
    await page.keyboard.press('Space');
    await typeWordByShortcuts(page, solution(words[2]!, 'letters'));
    await page.keyboard.press('Space');
    await typeWordByShortcuts(page, solution(words[3]!, 'letters'));

    // Enter triggers Check.
    await page.keyboard.press('Enter');
    await expect(by(page, 'letters-check-results')).toBeVisible();
    await expect(by(page, 'check-status')).toContainText('3 of 4 right');

    // Enter on result screen advances back home for single-ayah practice.
    await page.keyboard.press('Enter');
    await expect(by(page, 'choose-surah')).toBeVisible();
  });

  test('full vowel marks show Z..M badges below letter rows', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });
    await page.getByTestId('practice-options-btn').click();
    await by(page, 'opt-level-full').click();
    await page.keyboard.press('Escape');
    await expect(by(page, 'practice-options-sheet')).toBeHidden();

    const markRow = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll<HTMLElement>('[data-key-kind="mark"]'));
      return els
        .map((el) => ({
          x: el.getBoundingClientRect().x,
          shortcut: el.getAttribute('data-shortcut') ?? '',
          badge: (el.querySelector('.kb-key-badge')?.textContent ?? '').trim(),
          visible: getComputedStyle(el.querySelector('.kb-key-badge')!).display !== 'none',
        }))
        .sort((a, b) => a.x - b.x);
    });

    expect(markRow.length).toBeGreaterThan(0);
    expect(markRow.every((m) => m.visible)).toBe(true);
    expect(markRow[0]!.shortcut).toBe('z');
    expect(markRow[0]!.badge).toBe('Z');
  });

  test('Arabic OS keyboard input takes priority over positional shortcuts and modals/inputs are never hijacked', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });

    // Dispatch an Arabic key directly.
    await page.evaluate(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ق', bubbles: true }));
    });
    await expect(by(page, 'compose-word-0')).toHaveText('ق');

    // Open Options modal: pressing shortcuts must not type behind it.
    await by(page, 'practice-options-btn').click();
    await expect(by(page, 'practice-options-sheet')).toBeVisible();
    await page.keyboard.press('q');
    await page.keyboard.press('w');
    await page.keyboard.press('Escape');
    await expect(by(page, 'practice-options-sheet')).toBeHidden();
    await expect(by(page, 'compose-word-0')).toHaveText('ق');

    // Modifier combos must not type.
    await page.keyboard.press('Control+q');
    await page.keyboard.press('Alt+w');
    await expect(by(page, 'compose-word-0')).toHaveText('ق');
  });

  test('part navigation with [ and ] on long ayah 2:282', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 2, from: 282, to: 282 });
    await expect(by(page, 'part-indicator')).toHaveAttribute('aria-label', /Part 1 of \d+/);
    await page.keyboard.press(']');
    await expect(by(page, 'part-indicator')).toHaveAttribute('aria-label', /Part 2 of \d+/);
    await page.keyboard.press('[');
    await expect(by(page, 'part-indicator')).toHaveAttribute('aria-label', /Part 1 of \d+/);
  });

  test('Enter on Reading step advances to writing', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1, readFirst: true });
    await expect(by(page, 'read-stage')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(by(page, 'letters-stage')).toBeVisible();
  });

  test('missed words drill accepts positional shortcuts and Enter', async ({ page }) => {
    const words = ayahWords(112, 1);
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });
    await typeWordByShortcuts(page, solution(words[0]!, 'letters'));
    await page.keyboard.press('Space');
    await typeWordByShortcuts(page, solution(words[0]!, 'letters')); // wrong
    await page.keyboard.press('Space');
    await typeWordByShortcuts(page, solution(words[2]!, 'letters'));
    await page.keyboard.press('Space');
    await typeWordByShortcuts(page, solution(words[3]!, 'letters'));
    await page.keyboard.press('Enter');
    await expect(by(page, 'practise-missed')).toBeVisible();
    await by(page, 'practise-missed').click();
    await expect(by(page, 'missed-stage')).toBeVisible();

    await typeWordByShortcuts(page, solution(words[1]!, 'letters'));
    await page.keyboard.press('Enter');
    await expect(by(page, 'missed-place')).toHaveText('All right');
    await page.keyboard.press('Enter');
    await expect(by(page, 'letters-check-results')).toBeVisible();
  });
});

test.describe('mobile exclusion of shortcut badges', () => {
  for (const [label, width, height] of [
    ['portrait 390x844', 390, 844],
    ['portrait 360x740', 360, 740],
    ['landscape 844x390', 844, 390],
    ['landscape 740x360', 740, 360],
  ] as const) {
    test(`${label}: zero visible shortcut badges and touch typing works`, async ({ browser }) => {
      const ctx = await browser.newContext({
        viewport: { width, height },
        hasTouch: true,
        isMobile: true,
      });
      const page = await ctx.newPage();
      await openHome(page);
      await startPractice(page, { surah: 112, from: 1, to: 1 });

      const badgeCount = await page.locator('.kb-key-badge').count();
      expect(badgeCount).toBe(0);
      await expect(page.locator('.kb-desktop-hint')).toBeHidden();

      // Touch typing works identically.
      await page.locator('[data-key-id="L:ق"]').dispatchEvent('pointerdown');
      await expect(by(page, 'compose-word-0')).toHaveText('ق');
      await ctx.close();
    });
  }
});
