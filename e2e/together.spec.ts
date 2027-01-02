import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { solution } from '../src/compose/index';
import type { WordUnit } from '../src/types';
import {
  answerAyah,
  ayahWords,
  checkLetters,
  completeLettersAyah,
  fakeMeanings,
  openHome,
  openMore,
  seed,
  startPractice,
  toWriting,
  typeWordKeys,
} from './helpers';

test.use({ viewport: { width: 360, height: 740 } });

const DAY = 86_400_000;
const NOW = new Date(2027, 2, 9, 9, 0).getTime();
const by = (page: Page, id: string) => page.getByTestId(id);
const words = (...ayahs: number[]): WordUnit[] => ayahs.flatMap((a) => ayahWords(112, a));
const right = (page: Page) => page.locator('[data-testid^="check-word-"][data-mark="correct"]');

/** Everything in one table of the app's data. */
const rows = <T,>(page: Page, table: string) =>
  page.evaluate(
    (table) =>
      new Promise<T[]>((resolve) => {
        const open = indexedDB.open('quran-scribed');
        open.onsuccess = () => {
          const req = open.result.transaction(table).objectStore(table).getAll();
          req.onsuccess = () => {
            open.result.close();
            resolve(req.result as T[]);
          };
        };
      }),
    table
  );
type Row = { id: string; at: number; range: { from: number; to: number }; marks: string[]; rating: string; hintsUsed: number; due: number };
const attempts = async (page: Page) => (await rows<Row>(page, 'attempts')).filter((a) => a.at >= NOW).sort((a, b) => a.range.from - b.range.from);

/** Al-Ikhlas was learned as one portion a few days ago, and is due. Its revision is open. */
async function revise(page: Page, surah = 112, to = 4): Promise<void> {
  await page.clock.setSystemTime(NOW);
  await openHome(page);
  await seed(page, [{ surah, from: 1, to }], NOW - 5 * DAY);
  await page.reload();
  await by(page, 'due-start').click();
  await expect(by(page, 'together-head')).toBeVisible();
}

test.describe('a due revision', () => {
  test('opens at the writing, and all its ayahs are one text with one check', async ({ page }) => {
    await revise(page);
    await expect(by(page, 'read-stage')).toHaveCount(0);
    await expect(by(page, 'order-words-btn')).toHaveCount(0);
    await expect(by(page, 'together-head')).toContainText('Write ayahs 1-4');
    await expect(by(page, 'look-btn')).toBeVisible();
    await expect(by(page, 'hint-btn')).toBeVisible();

    await completeLettersAyah(page, words(1, 2));
    await expect(by(page, 'compose-word-3')).toHaveAttribute('data-ayah-end', '1');
    await expect(by(page, 'compose-word-5')).not.toHaveAttribute('data-ayah-end'); // still being written
    await by(page, 'kb-space').dispatchEvent('pointerdown');
    await expect(by(page, 'compose-word-5')).toHaveAttribute('data-ayah-end', '2');
    await completeLettersAyah(page, words(3, 4));
    await expect(by(page, 'letter-keyboard')).toBeInViewport({ ratio: 1 });
    await by(page, 'kb-check').click();
    await expect(by(page, 'check-status')).toHaveText('Every word right');
    await expect(by(page, 'closing-line')).toContainText(/Comes back in 2 days \(was 1\)|Ayahs 1-4 revised\. Comes back/);
    await expect(by(page, 'write-together')).toHaveCount(0);

    // One writing for each ayah, and the portion is still one card.
    const saved = await attempts(page);
    expect(saved.map((a) => [a.range.from, a.range.to, a.marks.length])).toEqual([[1, 1, 4], [2, 2, 2], [3, 3, 4], [4, 4, 5]]);
    expect(await rows(page, 'cards')).toHaveLength(1);
    await by(page, 'check-next-btn').click();
    await expect(by(page, 'choose-surah')).toBeVisible();
    expect(await attempts(page)).toHaveLength(4);
  });

  test('one word wrong marks one ayah, and does not send the others back', async ({ page }) => {
    await revise(page);
    await completeLettersAyah(page, words(1));
    await by(page, 'kb-space').dispatchEvent('pointerdown');
    // Ayah 2 without its first word, which makes the step into it weak.
    await completeLettersAyah(page, [...words(2).slice(1), ...words(3, 4)]);
    await by(page, 'kb-check').click();
    await expect(right(page)).toHaveCount(words(1, 2, 3, 4).length - 1);
    await expect(by(page, 'check-word-4')).toHaveAttribute('data-mark', 'wrong');
    await expect(by(page, 'weak-join')).toHaveText('The step from ayah 1 to 2 was weak.');
    await expect(by(page, 'letters-check-results')).toContainText('Ayah 2, word 1');
    const saved = await attempts(page);
    expect(saved.map((a) => a.marks.filter((m) => m !== 'correct').length)).toEqual([0, 1, 0, 0]);
    expect(saved.filter((a) => a.rating === 'again').map((a) => a.range.from)).toEqual([2]);
    const [card] = await rows<Row & { stability: number }>(page, 'cards');
    expect(card!.due - NOW).toBeLessThanOrEqual(1.1 * DAY); // soon, because one ayah was weak
    expect(card!.stability).toBeGreaterThan(0.9); // and what the others had is not lost
  });

  test('an ayah left out is one line, and the ones after it are right', async ({ page }) => {
    await revise(page);
    await completeLettersAyah(page, words(1, 3, 4));
    await expect(by(page, 'compose-word-3')).toHaveAttribute('data-ayah-end', '1');
    await expect(by(page, 'compose-word-7')).toHaveAttribute('data-ayah-end', '3');
    await by(page, 'kb-check').click();
    await expect(by(page, 'skipped-note')).toHaveText('Ayah 2 was left out.');
    await expect(right(page)).toHaveCount(words(1, 3, 4).length);
    await expect(page.locator('.check-error-row')).toHaveCount(0);
    expect((await attempts(page)).map((a) => a.rating === 'again')).toEqual([false, true, false, false]);
  });

  test('an ayah written twice is said once, and nothing after it is wrong', async ({ page }) => {
    await revise(page);
    await completeLettersAyah(page, words(1, 2, 2, 3, 4));
    await by(page, 'kb-check').click();
    await expect(by(page, 'again-note')).toHaveText('Ayah 2 was written twice.');
    await expect(right(page)).toHaveCount(words(1, 2, 3, 4).length);
  });

  test('checking early keeps the ayahs that were not reached for later', async ({ page }) => {
    await revise(page);
    await completeLettersAyah(page, words(1, 2));
    await by(page, 'kb-check').click();
    await expect(by(page, 'early-check-sheet')).toContainText('Ayahs 3-4 come after this check.');
    await expect(by(page, 'early-check-sheet')).not.toContainText('marked wrong');
    await by(page, 'confirm-yes').click();
    await expect(by(page, 'check-status')).toHaveText('Every word right');
    expect(await attempts(page)).toHaveLength(2);

    // Edit goes back to the whole text, and changes nothing that was counted.
    await by(page, 'check-back-btn').click();
    await expect(by(page, 'together-head')).toContainText('Write ayahs 1-4');
    await checkLetters(page);
    await by(page, 'check-next-btn').click();
    await expect(by(page, 'together-head')).toContainText('Write ayahs 3-4');
    await expect(by(page, 'letters-stage')).toContainText('End of ayah 2');
    await completeLettersAyah(page, words(3, 4));
    await by(page, 'kb-check').click();
    await expect(by(page, 'closing-line')).toContainText(/Comes back in 2 days \(was 1\)|Ayahs 1-4 revised/);
    expect(await attempts(page)).toHaveLength(4);
  });

  test('leaving in the middle keeps what was written, also after a reload', async ({ page }) => {
    await revise(page);
    await completeLettersAyah(page, words(1, 2));
    await by(page, 'practice-home-btn').click();
    await expect(by(page, 'choose-surah')).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: /^(Resume|Continue)/ }).first().click();
    await expect(by(page, 'compose-word-5')).toBeVisible();
    await by(page, 'kb-space').dispatchEvent('pointerdown');
    await completeLettersAyah(page, words(3, 4));
    await by(page, 'kb-check').click();
    await expect(by(page, 'check-status')).toHaveText('Every word right');
  });

  test('Hint and Read help at the place of the writing, and count for that ayah alone', async ({ page }) => {
    await fakeMeanings(page);
    await revise(page);
    await completeLettersAyah(page, words(1));
    await by(page, 'kb-space').dispatchEvent('pointerdown');
    await by(page, 'hint-btn').click();
    await expect(by(page, 'hint-meaning')).toHaveText('meaning 1');
    await by(page, 'hint-btn').click();
    await expect(by(page, 'compose-hint-text')).toHaveText(ayahWords(112, 2)[0]!.h!);
    await completeLettersAyah(page, words(2));
    await by(page, 'kb-space').dispatchEvent('pointerdown');
    await by(page, 'look-btn').click();
    await expect(by(page, 'read-ayah')).toHaveText(ayahWords(112, 3).map((w) => w.h).join(' '));
    await expect(by(page, 'read-tip')).toHaveText('Looking counts as a hint.');
    await expect(by(page, 'hide-more-btn')).toHaveCount(0);
    await by(page, 'hide-and-write-btn').click();
    await completeLettersAyah(page, words(3, 4));
    await by(page, 'kb-check').click();
    await expect(by(page, 'check-status')).toHaveText('Every word right');
    expect((await attempts(page)).map((a) => a.hintsUsed)).toEqual([0, 1, 1, 0]);
  });

  test('the translation is one tap away and follows the writing', async ({ page }) => {
    await revise(page);
    const cue = page.locator('.cue-line-en');
    await expect(cue).toHaveCount(0);
    await by(page, 'together-cue').click();
    const first = await cue.textContent();
    await completeLettersAyah(page, words(1));
    await by(page, 'kb-space').dispatchEvent('pointerdown');
    await expect(cue).not.toHaveText(first!);
    await by(page, 'together-cue').click();
    await expect(cue).toHaveCount(0);
  });

  test('one by one is one tap away, keeps the letters, and Options leads back', async ({ page }) => {
    await revise(page);
    await completeLettersAyah(page, words(1));
    await by(page, 'one-by-one').click();
    await expect(by(page, 'together-head')).toHaveCount(0);
    await expect(by(page, 'method-switch')).toBeVisible();
    await expect(by(page, 'practice-ref')).toContainText('1/4'); // ayah 1 is written, but not checked yet
    await expect(by(page, 'compose-word-3')).toHaveText(/\S/);
    await by(page, 'practice-options-btn').click();
    await by(page, 'opt-revision-together').click();
    await page.keyboard.press('Escape');
    await expect(by(page, 'together-head')).toBeVisible();
    await expect(by(page, 'compose-word-3')).toHaveText(/\S/);
  });

  test('handwriting stays one by one', async ({ page }) => {
    await revise(page);
    await by(page, 'one-by-one').click();
    await by(page, 'switch-mode-canvas').click();
    await expect(by(page, 'lawh-write-canvas')).toBeVisible();
    await expect(by(page, 'together-head')).toHaveCount(0);
    await by(page, 'switch-mode-letters').click();
    await expect(by(page, 'together-head')).toHaveCount(0); // one by one was chosen
  });

  test('a longer portion is split in groups that fit', async ({ page }) => {
    await page.clock.setSystemTime(NOW);
    await openHome(page);
    await seed(page, [{ surah: 88, from: 1, to: 12 }], NOW - 5 * DAY);
    await page.reload();
    await by(page, 'due-start').click();
    await expect(by(page, 'practice-ref')).toContainText('1/3');
    await expect(by(page, 'together-head')).toContainText('Write ayahs 1-4');
  });

  test('however long the text gets, the keys stay in place and the word being written in sight', async ({ page }) => {
    await page.clock.setSystemTime(NOW);
    await openHome(page);
    await seed(page, [{ surah: 98, from: 6, to: 8 }], NOW - 5 * DAY);
    await page.reload();
    await by(page, 'due-start').click();
    await expect(by(page, 'together-head')).toBeVisible();
    await completeLettersAyah(page, ayahWords(98, 6));
    await by(page, 'kb-space').dispatchEvent('pointerdown');
    await completeLettersAyah(page, ayahWords(98, 7));
    await expect(by(page, 'kb-check')).toBeInViewport({ ratio: 1 });
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.querySelector('.compose-word.is-active')!.getBoundingClientRect().bottom <=
            document.querySelector('.kb-dock')!.getBoundingClientRect().top
        )
      )
      .toBe(true);
    // The beginning is a swipe away, and does not jump back by itself.
    await page.mouse.wheel(0, -3000);
    await expect(by(page, 'compose-word-0')).toBeInViewport();
    await expect(by(page, 'kb-check')).toBeInViewport({ ratio: 1 });
  });
});

test.describe('new ayahs', () => {
  test('are learned one at a time, and writing them together is offered once', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 3 });
    await answerAyah(page, 112, 1);
    await expect(by(page, 'together-head')).toHaveCount(0);
    await answerAyah(page, 112, 2);
    await toWriting(page);
    await completeLettersAyah(page, words(3));
    await by(page, 'kb-check').click();
    await expect(by(page, 'closing-line')).toContainText('Ayahs 1-3 learned');
    await by(page, 'write-together').click();
    await expect(by(page, 'together-head')).toContainText('Write ayahs 1-3');
    await completeLettersAyah(page, words(1, 2, 3));
    await by(page, 'kb-check').click();
    await expect(by(page, 'closing-line')).toContainText('Ayahs 1-3 revised');
    await expect(by(page, 'write-together')).toHaveCount(0);
    expect(await rows(page, 'cards')).toHaveLength(1);
    expect(await rows(page, 'attempts')).toHaveLength(6);
  });

  test('one ayah alone is still one ayah', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 112, from: 2, to: 2 });
    await completeLettersAyah(page, words(2));
    await by(page, 'kb-check').click();
    await expect(by(page, 'write-together')).toHaveCount(0);
  });
});

test.describe('only the missed words', () => {
  const missOne = async (page: Page) => {
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });
    await completeLettersAyah(page, [words(1)[0]!, words(1)[0]!, words(1)[2]!, words(1)[0]!]);
    await by(page, 'kb-check').click();
  };

  test('are written once more, a word missed again comes back once, and nothing of it counts', async ({ page }) => {
    await missOne(page);
    const saved = async () => JSON.stringify([await rows(page, 'attempts'), await rows(page, 'cards'), await rows(page, 'wordStats')]);
    await expect(by(page, 'closing-line')).toBeVisible();
    await expect.poll(async () => (await rows(page, 'attempts')).length).toBe(1);
    const before = await saved();
    const [, second, , fourth] = words(1);

    await expect(by(page, 'practise-missed')).toHaveText('Practise 2 missed words');
    await by(page, 'practise-missed').click();
    await expect(by(page, 'missed-place')).toHaveText('Missed word 1 of 2');
    await expect(by(page, 'missed-ayah')).toContainText(words(1)[0]!.h!);
    await expect(by(page, 'missed-ayah')).not.toContainText(second!.h!);
    await typeWordKeys(page, solution(words(1)[0]!, 'letters'));
    await by(page, 'kb-space').dispatchEvent('pointerdown');
    await expect(by(page, 'missed-here')).toHaveText(second!.h!);
    await expect(by(page, 'missed-wrote')).toBeVisible();
    await by(page, 'missed-next').click();

    await expect(by(page, 'missed-place')).toHaveText('Missed word 2 of 2');
    await typeWordKeys(page, solution(fourth!, 'letters'));
    await by(page, 'kb-check').click();
    await expect(by(page, 'missed-place')).toHaveText('Once more');
    await typeWordKeys(page, solution(second!, 'letters'));
    await by(page, 'kb-check').click();
    await expect(by(page, 'missed-place')).toHaveText('All 2 right');
    await by(page, 'missed-done').click();

    // The result is what it was, and the button does not ask again.
    await expect(by(page, 'check-status')).toContainText('2 of 4 right');
    await expect(by(page, 'missed-practised')).toBeVisible();
    await expect(by(page, 'practise-missed')).toHaveCount(0);
    expect(await saved()).toBe(before);
  });

  test('are easy to leave, with Skip or Back, and a word can be shown', async ({ page }) => {
    await missOne(page);
    await by(page, 'practise-missed').click();
    await by(page, 'missed-show').click();
    await expect(by(page, 'missed-here')).toHaveText(words(1)[1]!.h!);
    await expect(by(page, 'missed-wrote')).toHaveCount(0);
    await by(page, 'missed-skip').click();
    await expect(by(page, 'check-status')).toBeVisible();
    await by(page, 'practise-missed').click();
    // It opens once the earlier misses are read. Back before that leaves the finished practice.
    await expect(by(page, 'missed-stage')).toBeVisible();
    await page.goBack();
    await expect(by(page, 'check-status')).toBeVisible();
    await by(page, 'check-next-btn').click();
    await expect(by(page, 'choose-surah')).toBeVisible();
  });

  test('of several ayahs, with the end of the ayah before a weak step', async ({ page }) => {
    await revise(page);
    await completeLettersAyah(page, [...words(1), ...words(2).slice(1), ...words(3, 4)]);
    await by(page, 'kb-check').click();
    await expect(by(page, 'practise-missed')).toHaveText('Practise 1 missed word');
    await by(page, 'practise-missed').click();
    await expect(by(page, 'missed-place')).toHaveText('Ayah 2 · Missed word 1 of 1');
    await expect(by(page, 'missed-before')).toHaveText(words(1).slice(-3).map((w) => w.h).join(' '));
  });

  test('are not offered when every word is right', async ({ page }) => {
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });
    await completeLettersAyah(page, words(1));
    await by(page, 'kb-check').click();
    await expect(by(page, 'check-status')).toHaveText('Every word right');
    await expect(by(page, 'practise-missed')).toHaveCount(0);
  });
});

test.describe('what is still remembered', () => {
  const again = (ayahs: number, days: number, prefix: string, marks = ['correct']) =>
    Array.from({ length: ayahs }, (_, i) => [
      { id: `${prefix}a${i}`, at: NOW - (days + 1) * DAY, ayah: i + 1, marks: ['correct'] },
      { id: `${prefix}b${i}`, at: NOW - DAY, ayah: i + 1, marks: i === 0 ? ['wrong', 'wrong'] : marks },
    ]).flat();
  const put = (page: Page, surah: number, list: ReturnType<typeof again>) =>
    page.evaluate(
      ({ surah, list }) =>
        new Promise<void>((resolve) => {
          const open = indexedDB.open('quran-scribed');
          open.onsuccess = () => {
            const tx = open.result.transaction('attempts', 'readwrite');
            for (const { id, at, ayah, marks } of list)
              tx.objectStore('attempts').put({ id, at, range: { surah, from: ayah, to: ayah }, input: 'letters', marks, hintsUsed: 0, rating: 'good' });
            tx.oncomplete = () => {
              open.result.close();
              resolve();
            };
          };
        }),
      { surah, list }
    );

  test('is said in Progress as soon as there is enough of it', async ({ page }) => {
    await page.clock.setSystemTime(NOW);
    await openHome(page);
    const progress = () => page.getByRole('button', { name: 'Progress', exact: true }).filter({ visible: true }).first().click();
    await put(page, 78, again(4, 8, 'w'));
    await page.reload();
    await progress();
    await expect(by(page, 'progress-line')).toBeVisible();
    await expect(by(page, 'remembered')).toHaveCount(0);

    await put(page, 79, again(6, 30, 'm'));
    await page.reload();
    await progress();
    await expect(by(page, 'remembered-week')).toHaveText('Still remembered after a week: 8 of 10 ayahs');
    await expect(by(page, 'remembered-month')).toHaveText('Still remembered after a month: 5 of 6 ayahs');
  });
});

test.describe('data of older versions', () => {
  /** What the version before kept: a setting that is gone now, for meanings under every word. */
  const oldSettings = (page: Page) =>
    page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const open = indexedDB.open('quran-scribed');
          open.onsuccess = () => {
            const tx = open.result.transaction('settings', 'readwrite');
            const store = tx.objectStore('settings');
            const all = store.getAll();
            all.onsuccess = () => store.put({ id: 'app', ...all.result[0], wordMeanings: true, hasSeenWordMeaningTip: true, theme: 'dark' });
            tx.oncomplete = () => {
              open.result.close();
              resolve();
            };
          };
        })
    );

  test('opens with the old setting for meanings under the words, and forgets it', async ({ page }) => {
    await openHome(page);
    await oldSettings(page);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await startPractice(page, { surah: 112, from: 1, to: 1, readFirst: true });
    await expect(by(page, 'read-ayah')).toBeVisible();
    await expect(by(page, 'read-tip')).toHaveText('');
  });

  for (const how of ['restore-add', 'restore-replace'] as const) {
    test(`a backup with the old setting is restored (${how})`, async ({ page }) => {
      await openHome(page);
      await seed(page, [{ surah: 112, from: 1, to: 4 }], Date.now() - 5 * DAY);
      await page.reload();
      await page.getByRole('button', { name: 'Settings', exact: true }).filter({ visible: true }).first().click();
      await openMore(page);
      const file = page.waitForEvent('download');
      await by(page, 'export-backup-btn').click();
      const backup = JSON.parse(readFileSync(await (await file).path(), 'utf8'));
      const settings = Array.isArray(backup.settings) ? backup.settings[0] : backup.settings;
      Object.assign(settings, { wordMeanings: true });
      delete settings.hasSeenBlankTip;
      delete settings.hasSeenMarkTip;
      await by(page, 'import-backup-input').setInputFiles({
        name: 'old.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(backup)),
      });
      await by(page, how).click();
      if (how === 'restore-replace') await by(page, 'confirm-yes').click();
      await expect(by(page, 'backup-status')).toContainText('Restored');
      expect(await rows(page, 'cards')).toHaveLength(1);
      expect(JSON.stringify(await rows(page, 'settings'))).not.toContain('wordMeanings');
    });
  }
});
