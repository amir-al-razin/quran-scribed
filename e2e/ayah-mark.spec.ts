import { expect, test, type Locator, type Page } from '@playwright/test';
import { ayahMark } from '../src/ui/utils/format';
import { ayahWords, checkLetters, completeLettersAyah, openHome, seed, startPractice } from './helpers';

test.use({ viewport: { width: 360, height: 740 } });

const NOW = new Date(2027, 2, 9, 9, 0).getTime();
const by = (page: Page, id: string) => page.getByTestId(id);
const text = (surah: number, ayah: number) => ayahWords(surah, ayah).map((w) => w.h ?? w.u);
const marks = (inside: Locator) => inside.locator('.ayah-mark').evaluateAll((all) => all.map((m) => m.getAttribute('data-mark')));

/** The mark is on the line of the word before it, inside the screen, and drawn in one piece by the mushaf font. */
async function besideItsWord(mark: Locator, word: Locator): Promise<void> {
  const [m, w] = [(await mark.boundingBox())!, (await word.boundingBox())!];
  const middle = m.y + m.height / 2;
  expect(middle).toBeGreaterThan(w.y);
  expect(middle).toBeLessThan(w.y + w.height);
  expect(m.x + m.width).toBeLessThanOrEqual(w.x + w.width);
  expect(m.x).toBeGreaterThanOrEqual(0);
  const look = await mark.evaluate((el) => {
    const size = parseFloat(getComputedStyle(el).fontSize);
    return { font: getComputedStyle(el).fontFamily, ratio: el.getBoundingClientRect().width / size };
  });
  expect(look.font).toContain('UthmanicHafs');
  expect(look.ratio).toBeLessThan(1.3); // one circle, also around three digits
}

test('writing together, an ayah gets its mark only when it is finished', async ({ page }) => {
  await page.clock.setSystemTime(NOW);
  await openHome(page);
  await seed(page, [{ surah: 37, from: 104, to: 106 }], NOW - 5 * 86_400_000);
  await page.reload();
  await by(page, 'due-start').click();
  const line = by(page, 'compose-words');
  const first = ayahWords(37, 104);
  const end = first.length - 1;
  await completeLettersAyah(page, first);
  await expect(line.locator('.ayah-mark')).toHaveCount(0);
  const written = await by(page, `compose-word-${end}`).innerText();
  await by(page, 'kb-space').dispatchEvent('pointerdown');
  await expect(line.locator('.ayah-mark')).toHaveCount(1);
  expect(await marks(line)).toEqual([ayahMark(104)]);
  await expect(by(page, `compose-word-${end}`)).toHaveText(written); // never a part of the word
  await expect(by(page, `compose-word-${end}`)).toHaveAccessibleName(/\. End of ayah 104$/);
  await besideItsWord(line.locator('.ayah-mark'), by(page, `compose-word-${end}`));

  await completeLettersAyah(page, [...ayahWords(37, 105), ...ayahWords(37, 106)]);
  await checkLetters(page);
  await expect(by(page, 'check-status')).toHaveText('Every word right');
  const result = page.locator('.check-running-ayah');
  expect(await marks(result)).toEqual([104, 105, 106].map(ayahMark));
  await expect(result.getByRole('img', { name: 'End of ayah 105' })).toBeVisible();
  await expect(result.getByRole('button')).toHaveCount([104, 105, 106].flatMap((a) => ayahWords(37, a)).length);
});

test('reading: the mark ends the ayah, stays while words are hidden, and cannot be tapped', async ({ page }) => {
  await startPractice(page, { surah: 112, from: 3, to: 3, readFirst: true });
  const ayah = by(page, 'read-ayah');
  const mark = ayah.getByRole('img', { name: 'End of ayah 3' });
  await expect(ayah).toHaveText(text(112, 3).join(' '));
  await besideItsWord(mark, ayah.locator('.ayah-end'));
  const box = (await mark.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('.word-bubble')).toHaveCount(0);
  await by(page, 'hide-more-btn').click();
  expect(await mark.boundingBox()).toEqual(box);
  // Writing one ayah shows no mark, as before.
  await by(page, 'hide-and-write-btn').click();
  await completeLettersAyah(page, ayahWords(112, 3));
  await expect(page.locator('.compose-words .ayah-mark')).toHaveCount(0);
  await checkLetters(page);
  expect(await marks(page.locator('.check-running-ayah'))).toEqual([ayahMark(3)]);
});

test('the longest number is readable on a small phone, and only at the end of a long ayah', async ({ page }) => {
  await startPractice(page, { surah: 2, from: 286, to: 286, readFirst: true });
  const mark = by(page, 'read-ayah').locator('.ayah-mark');
  await expect(mark).toHaveAttribute('data-mark', ayahMark(286));
  await besideItsWord(mark, by(page, 'read-ayah').locator('.ayah-end'));
  expect((await mark.boundingBox())!.width).toBeGreaterThan(24);
  await by(page, 'hide-more-btn').click();
  await expect(by(page, 'read-part')).toBeVisible();
  await expect(mark).toHaveCount(0); // the first part does not reach the end
  const next = page.getByRole('button', { name: 'Next part' });
  while (await next.isEnabled()) await next.click();
  await expect(mark).toHaveCount(1);
});

test('putting words in order: the mark comes with the last word', async ({ page }) => {
  await startPractice(page, { surah: 112, from: 2, to: 2, readFirst: true });
  await by(page, 'hide-and-write-btn').click();
  await by(page, 'order-words-btn').click();
  const answer = by(page, 'order-answer');
  await by(page, 'tile-0').click();
  await expect(answer.locator('.ayah-mark')).toHaveCount(0);
  await by(page, 'tile-1').click();
  await expect(by(page, 'order-done')).toBeVisible();
  expect(await marks(answer)).toEqual([ayahMark(2)]);
  await expect(answer).toHaveText(text(112, 2).join(' '));
});

test('practising a missed last word: its blank is as wide as any other, and the mark stays beside it', async ({ page }) => {
  await startPractice(page, { surah: 112, from: 3, to: 3 });
  await completeLettersAyah(page, ayahWords(112, 3).slice(0, -1));
  await checkLetters(page);
  await by(page, 'practise-missed').click();
  const blank = by(page, 'missed-here');
  await expect(by(page, 'missed-place')).toHaveText('Missed word 1 of 1');
  expect((await blank.boundingBox())!.width).toBeGreaterThanOrEqual(88);
  await besideItsWord(by(page, 'missed-ayah').locator('.ayah-mark'), by(page, 'missed-ayah').locator('.ayah-end'));
});
