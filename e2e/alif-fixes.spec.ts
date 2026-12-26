import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { clustersToKeys, solution, textToClusters } from '../src/compose/index';
import type { WordUnit } from '../src/types';
import { openHome, openSurahSheet, startPractice, typeWordKeys } from './helpers';

test.describe('Alif, keyboard, Home button, and range input fixes', () => {
  test('Item 6: range inputs accept exact typed numbers on a phone-size viewport without concatenating', async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 851 });
    await openHome(page);
    await openSurahSheet(page, 2);

    const fromInput = page.getByLabel('From ayah');
    const toInput = page.getByLabel('To ayah');

    // Type 5 into From ayah -> blur clamps To ayah to 5.
    await fromInput.click();
    await page.keyboard.type('5');
    await toInput.click();
    await expect(fromInput).toHaveValue('5');

    // Selecting/focusing To ayah selects the old "5", so typing "5" gives "5", not "55".
    await page.keyboard.type('5');
    await expect(toInput).toHaveValue('5');
    await toInput.blur();
    await expect(page.getByTestId('start-practice-btn')).toContainText('2:5');

    // Clearing To ayah and typing "14" gives "14", not "286".
    await toInput.click();
    await page.keyboard.press('Backspace');
    await expect(toInput).toHaveValue('');
    await page.keyboard.type('14');
    await expect(toInput).toHaveValue('14');
    await toInput.blur();
    await expect(page.getByTestId('start-practice-btn')).toContainText('2:5-14');

    // Typing above surah max clamps only on blur.
    await toInput.click();
    await page.keyboard.type('999');
    await expect(toInput).toHaveValue('999');
    await toInput.blur();
    await expect(toInput).toHaveValue('286');
  });

  test('Item 5: practice topbar shows arrow + "Home" and keeps unfinished draft', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await startPractice(page, { surah: 1, from: 4, to: 4 });

    const homeBtn = page.getByTestId('practice-home-btn');
    await expect(homeBtn).toBeVisible();
    await expect(homeBtn).toHaveText(/Home/);

    // Type one letter so draft is saved.
    await typeWordKeys(page, ['L:م']);
    await homeBtn.click();
    await expect(page.getByTestId('surah-search-input')).toBeVisible();
    await expect(page.getByLabel('Unfinished draft')).toBeVisible();
  });

  test('Items 1, 2, 3, 4: letters mushaf spelling, dagger-alef key, ya dots, key names, close hamza & specific diff message', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });

    // 1:4 at letters level: mushaf spelling م ل ك passes.
    await startPractice(page, { surah: 1, from: 4, to: 4 });
    await typeWordKeys(page, ['L:م', 'L:ل', 'L:ك']);
    await page.getByTestId('kb-space').dispatchEvent('pointerdown');
    await typeWordKeys(page, ['L:ي', 'L:و', 'L:م']);
    await page.getByTestId('kb-space').dispatchEvent('pointerdown');
    await typeWordKeys(page, ['L:ا', 'L:ل', 'L:د', 'L:ي', 'L:ن']);
    await page.getByTestId('kb-check').click();
    await expect(page.getByTestId('check-status')).toContainText('Every word right');

    // Back to write and switch to full level: dagger-alef key is offered, fatha & standing alif have readable names.
    await page.getByRole('button', { name: 'Edit' }).click();
    await page.getByTestId('practice-options-btn').click();
    await page.getByTestId('opt-level-full').click();
    await page.getByRole('button', { name: 'Close' }).click();

    await expect(page.locator('[data-key-id="M:dagger-alef"]')).toBeVisible();
    await expect(page.getByTestId('kb-sub-M:fatha')).toHaveText('fatha');
    await expect(page.getByTestId('kb-sub-M:dagger-alef')).toHaveText('standing alif');
    await expect(page.getByTestId('kb-ya-dots')).toBeVisible();
    await expect(page.getByTestId('kb-sub-L:ي')).toHaveText('ya');

    // Check no horizontal overflow at 360px wide.
    const overflow360 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow360).toBeLessThanOrEqual(1);

    // Clear and test 1:4 full level with meem + dagger-alef (without fatha) -> correct!
    for (let i = 0; i < 16; i += 1) {
      await page.getByTestId('kb-backspace').dispatchEvent('pointerdown');
    }
    await typeWordKeys(page, ['L:م', 'M:dagger-alef', 'L:ل', 'M:kasra', 'L:ك', 'M:kasra']);
    await page.getByTestId('kb-space').dispatchEvent('pointerdown');
    await typeWordKeys(page, ['L:ي', 'M:fatha', 'L:و', 'M:sukun', 'L:م', 'M:kasra']);
    await page.getByTestId('kb-space').dispatchEvent('pointerdown');
    await typeWordKeys(page, ['L:ا', 'L:ل', 'L:د', 'M:shadda', 'M:kasra', 'L:ي', 'L:ن', 'M:kasra']);
    await page.getByTestId('kb-check').click();
    await expect(page.getByTestId('check-status')).toContainText('Every word right');

    // 2:14 letters level: shows both ya and alif maqsura with readable names; wrong hamza stays "close" with exact message & highlight.
    await page.getByTestId('practice-home-btn').click();
    await startPractice(page, { surah: 2, from: 14, to: 14 });
    await page.getByTestId('practice-options-btn').click();
    await page.getByTestId('opt-level-letters').click();
    await page.getByRole('button', { name: 'Close' }).click();

    await expect(page.getByTestId('kb-sub-L:ا')).toHaveText('alif');
    await expect(page.getByTestId('kb-sub-L:إ')).toHaveText('hamza below');
    await expect(page.getByTestId('kb-sub-L:آ')).toHaveText('madd');
    await expect(page.getByTestId('kb-sub-L:ي')).toHaveText('ya');
    await expect(page.getByTestId('kb-sub-L:ى')).toHaveText('alif maqsura');
    await expect(page.getByTestId('kb-ya-dots')).toBeVisible();

    // Type 2:14 word 9 (إلى) using plain alif (ا ل ى) to trigger "close" + exact hint.
    await typeWordKeys(page, ['L:ا', 'L:ل', 'L:ى']);
    await page.getByTestId('kb-check').click();
    await expect(page.getByTestId('check-word-8')).toHaveAttribute('data-mark', 'close');
    await expect(page.getByTestId('check-reason-8')).toContainText('Needs hamza below the alif');
    await expect(page.getByTestId('check-highlight-8')).toBeVisible();
  });

  const setLevel = async (page: Page, level: 'full' | 'letters') => {
    await page.getByTestId('practice-options-btn').click();
    await page.getByTestId(`opt-level-${level}`).click();
    await page.getByRole('button', { name: 'Close' }).click();
  };
  const words = (surah: number, ayah: number): WordUnit[] =>
    JSON.parse(readFileSync(`public/data/ayahs/${String(surah).padStart(3, '0')}.json`, 'utf8'))[ayah - 1];
  const typeText = async (page: Page, text: string) =>
    typeWordKeys(page, clustersToKeys(textToClusters(text, true)));

  test('a close word with tanween is explained, and the shown word stays exactly the mushaf text', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await startPractice(page, { surah: 2, from: 5, to: 5 });
    await setLevel(page, 'full');
    // ulaika, then "alaa" with the standing alif on the lam, then hudan with a missing damma.
    const list = words(2, 5);
    await typeWordKeys(page, solution(list[0]!, 'full'));
    for (const text of ['عَلٰى', 'هدًى']) {
      await page.getByTestId('kb-space').dispatchEvent('pointerdown');
      await typeText(page, text);
    }
    await page.getByTestId('kb-check').click();
    await expect(page.getByTestId('check-word-1')).toHaveAttribute('data-mark', 'correct');
    await expect(page.getByTestId('check-word-2')).toHaveAttribute('data-mark', 'close');
    await expect(page.getByTestId('check-reason-2')).toHaveText('Damma is missing on the ha (soft)');
    const spot = page.getByTestId('check-highlight-2');
    await expect(spot).toHaveText('هُ');
    expect(await spot.evaluate((el) => el.parentElement!.textContent)).toBe(list[2]!.h);
    expect(await page.getByTestId('check-word-2').textContent()).toBe(list[2]!.h);
  });

  test('a word written in two pieces does not shift the explanations after it', async ({ page }) => {
    await startPractice(page, { surah: 2, from: 21, to: 21 });
    const list = words(2, 21);
    await typeText(page, 'يا');
    for (const text of ['أيها', 'النس', 'أعبدوا']) {
      await page.getByTestId('kb-space').dispatchEvent('pointerdown');
      await typeText(page, text);
    }
    await page.getByTestId('kb-check').click();
    await expect(page.getByTestId('check-word-0')).toHaveAttribute('data-mark', 'correct');
    await expect(page.getByTestId('check-reason-1')).toHaveText('Letters differ');
    await expect(page.getByTestId('check-reason-2')).toHaveText('Use plain alif (no hamza)');
    expect(list[2]!.s).toBe('اعبدوا');
  });

  for (const width of [360, 393]) {
    for (const lang of ['en', 'bn'] as const) {
      test(`key names are readable and whole at ${width}px (${lang})`, async ({ page }) => {
        await page.setViewportSize({ width, height: 740 });
        await openHome(page);
        await page.evaluate(async (cueLang) => {
          const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const q = indexedDB.open('quran-scribed');
            q.onsuccess = () => resolve(q.result);
            q.onerror = () => reject(q.error);
          });
          await new Promise<void>((resolve) => {
            const tx = db.transaction('settings', 'readwrite');
            const store = tx.objectStore('settings');
            const get = store.get('app');
            get.onsuccess = () => store.put({ ...(get.result ?? {}), id: 'app', cueLang, composeLevel: 'full' });
            tx.oncomplete = () => resolve();
          });
          db.close();
        }, lang);
        await openHome(page);
        // 3:49 needs the most special keys: four alif / hamza forms, ya, ya hamza, alif maqsura, 7 marks.
        await startPractice(page, { surah: 3, from: 49, to: 49 });
        await page.evaluate(() => document.fonts.ready);
        const problems = await page.evaluate(() => {
          const out: string[] = [];
          for (const key of Array.from(document.querySelectorAll('.kb-key'))) {
            const sub = key.querySelector('.kb-key-sub');
            if (!sub) continue;
            const box = key.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(sub);
            for (const r of Array.from(range.getClientRects())) {
              if (r.left < box.left || r.right > box.right || r.bottom > box.bottom) out.push(`cut: ${sub.textContent}`);
            }
            if (parseFloat(getComputedStyle(sub).fontSize) < 10.5) out.push(`small: ${sub.textContent}`);
            const dots = key.querySelector('.kb-ya-dots');
            if (dots && dots.getBoundingClientRect().bottom > sub.getBoundingClientRect().top) out.push('ya dots touch the name');
          }
          const check = document.querySelector('[data-testid="kb-check"]')!.getBoundingClientRect();
          if (check.bottom > window.innerHeight) out.push('Check is off screen');
          return out;
        });
        expect(problems).toEqual([]);
        await expect(page.locator('.kb-key-sub')).toHaveCount(14);
      });
    }
  }

  test('very fast taps on letters, marks, space and delete lose nothing', async ({ page }) => {
    await startPractice(page, { surah: 1, from: 4, to: 4 });
    await setLevel(page, 'full');
    const list = words(1, 4);
    await page.evaluate((sequence) => {
      for (const sel of sequence) {
        document.querySelector(sel)!.dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true, cancelable: true, isPrimary: true })
        );
      }
    }, [
      ...list.flatMap((w, i) => [
        ...solution(w, 'full').map((id) => `[data-key-id="${id}"]`),
        // a slip and its correction inside every word
        '[data-key-id="L:م"]', '[data-testid="kb-backspace"]',
        ...(i < list.length - 1 ? ['[data-testid="kb-space"]'] : []),
      ]),
    ]);
    await page.getByTestId('kb-check').click();
    await expect(page.getByTestId('check-status')).toContainText('Every word right');
  });

  test('ayah range fields take Bangla and Arabic digits as numbers', async ({ page }) => {
    await openHome(page);
    await openSurahSheet(page, 2);
    await page.getByLabel('From ayah').fill('১৪');
    await expect(page.getByLabel('From ayah')).toHaveValue('14');
    await page.getByLabel('To ayah').fill('٢٠');
    await expect(page.getByLabel('To ayah')).toHaveValue('20');
  });
});
