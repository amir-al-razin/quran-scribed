import { expect, test, type Page } from '@playwright/test';
import {
  ayahWords,
  checkLetters,
  completeLettersAyah,
  expectChoice,
  fakeMeanings,
  drawStroke,
  hideAndWrite,
  openHome,
  openMore,
  openMushafPage,
  setAnswerMethod,
  startPractice,
} from './helpers';

// Every meaning here is invented.
const by = (page: Page, id: string) => page.getByTestId(id);
const bubble = (page: Page) => by(page, 'word-bubble');
const LONG = 'a very long invented meaning of one word that needs several lines';

/** Open an ayah to read, once its fonts and meanings are there. */
async function read(page: Page, surah: number, from: number, to = from): Promise<void> {
  await openHome(page);
  await startPractice(page, { surah, from, to, readFirst: true });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

const places = (page: Page) =>
  page.locator('.read-word').evaluateAll((all) =>
    all.map((e) => {
      const r = e.getBoundingClientRect();
      return [r.x, r.y + window.scrollY, r.width, r.height].map(Math.round);
    })
  );

/** The bubble is on the screen, and not on its word. */
async function expectWellPlaced(page: Page, word: number): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate((w) => {
        const b = document.querySelector('.word-bubble')!.getBoundingClientRect();
        const at = document.querySelector(`[data-word="${w}"]`)!.getBoundingClientRect();
        const covers = b.left < at.right && b.right > at.left && b.top < at.bottom && b.bottom > at.top;
        const off = b.left < 0 || b.right > window.innerWidth;
        return covers ? 'on the word' : off ? 'off the screen' : 'good';
      }, word)
    )
    .toBe('good');
}

/** Leave the saved meanings as if they came so many days ago. */
async function makeOlder(page: Page, days: number): Promise<void> {
  await page.evaluate(async (days) => {
    const cache = await caches.open('quran-scribe-word-meanings');
    for (const request of await cache.keys()) {
      const res = (await cache.match(request))!;
      await cache.put(request, new Response(await res.text(), { headers: { 'x-stored-at': String(Date.now() - days * 86_400_000) } }));
    }
  }, days);
}
const savedCount = (page: Page) =>
  page.evaluate(async () => (await (await caches.open('quran-scribe-word-meanings')).keys()).length);

test.describe('reading', () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });

  test('a tap shows the meaning beside the word, and nothing moves', async ({ page }) => {
    await fakeMeanings(page);
    await read(page, 112, 1);
    await expect(by(page, 'word-meaning-tip')).toContainText('only part of what the ayah says');
    const before = await places(page);
    await by(page, 'read-word-1').tap();
    await expect(by(page, 'word-meaning')).toHaveText('meaning 2');
    await expect(by(page, 'read-word-1')).toHaveClass(/is-open/);
    await expectWellPlaced(page, 1);
    await expect(page.locator('.read-translation')).toBeVisible();

    await by(page, 'read-word-3').tap();
    await expect(by(page, 'word-meaning')).toHaveText('meaning 4');
    await expect(page.locator('.read-word.is-open')).toHaveCount(1);
    await expectWellPlaced(page, 3);
    expect(await places(page)).toEqual(before);

    await by(page, 'read-word-3').tap(); // the same word
    await expect(bubble(page)).toHaveCount(0);
    await by(page, 'read-word-0').tap();
    await expect(bubble(page)).toBeVisible();
    await page.locator('.read-translation').tap(); // anywhere else
    await expect(bubble(page)).toHaveCount(0);
    await by(page, 'read-word-0').tap();
    await page.keyboard.press('Escape');
    await expect(bubble(page)).toHaveCount(0);
    expect(await places(page)).toEqual(before);
  });

  test('the note about it is shown once', async ({ page }) => {
    await fakeMeanings(page);
    await read(page, 112, 1);
    await by(page, 'word-meaning-tip-dismiss').tap();
    await expect(by(page, 'word-meaning-tip')).toHaveCount(0);
    await read(page, 112, 2);
    await expect(by(page, 'read-ayah')).toBeVisible();
    await expect(by(page, 'word-meaning-tip')).toHaveCount(0);
  });

  test('a long meaning wraps and stays on the screen, at every place of a line', async ({ page }) => {
    const texts = Object.fromEntries(ayahWords(2, 255).map((_, i) => [`2:255:${i + 1}`, LONG]));
    await fakeMeanings(page, { texts });
    await read(page, 2, 255);
    for (const word of [0, 1, 2, 3, 4, 5, 6, 49]) {
      await by(page, `read-word-${word}`).tap();
      await expect(by(page, 'word-meaning')).toHaveText(LONG);
      await expectWellPlaced(page, word);
    }
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(wide).toBe(false);
  });

  test('a swipe that starts on a word scrolls and opens nothing', async ({ page }) => {
    await fakeMeanings(page);
    await read(page, 2, 282);
    const box = (await by(page, 'read-word-12').boundingBox())!;
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const cdp = await page.context().newCDPSession(page);
    const send = (type: string, touchPoints: Array<{ x: number; y: number }>) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints } as never);
    await send('touchStart', [at]);
    for (let i = 1; i <= 10; i += 1) await send('touchMove', [{ x: at.x, y: at.y - i * 12 }]);
    await send('touchEnd', []);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(40);
    await expect(bubble(page)).toHaveCount(0);
  });

  test('a meaning is shown as plain text', async ({ page }) => {
    await fakeMeanings(page, { texts: { '112:1:1': '<img src=x onerror=alert(1)><b>bold</b>' } });
    await read(page, 112, 1);
    await by(page, 'read-word-0').tap();
    await expect(by(page, 'word-meaning')).toHaveText('<img src=x onerror=alert(1)><b>bold</b>');
    await expect(bubble(page).locator('img, b')).toHaveCount(0);
  });

  test('the switch puts a meaning under every word, stays on, and gives nothing away', async ({ page }) => {
    await fakeMeanings(page);
    await read(page, 2, 255);
    const under = page.locator('.read-under');
    await expect(under).toHaveCount(0);
    await by(page, 'meaning-switch').tap();
    await expect(under).toHaveCount(50);
    await expect(under.nth(7)).toHaveText('meaning 8');
    // Under its own word, and from right to left.
    const [first, second] = await under.evaluateAll((all) => all.slice(0, 2).map((e) => e.getBoundingClientRect().x));
    expect(first!).toBeGreaterThan(second!);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

    await by(page, 'hide-more-btn').tap();
    await expect(page.locator('[data-testid^="blank-"]').first()).toBeVisible();
    await expect(under).toHaveCount(0);
    await by(page, 'show-all-btn').tap();
    await expect(under).toHaveCount(50);

    await read(page, 112, 1);
    await expect(under).toHaveCount(4);
    await expect(by(page, 'meaning-switch')).toBeChecked();
  });

  test('Bangla meanings come with the Bangla translation', async ({ page }) => {
    const source = await fakeMeanings(page);
    await openHome(page);
    await page.locator('.bottom-nav').getByRole('button', { name: 'Settings' }).tap();
    await page.getByRole('button', { name: 'Bangla', exact: true }).tap();
    await page.locator('.bottom-nav').getByRole('button', { name: 'Home' }).tap();
    await startPractice(page, { surah: 112, from: 1, to: 1, readFirst: true });
    await by(page, 'read-word-0').tap();
    await expect(by(page, 'word-meaning')).toHaveText('অর্থ 1');
    expect(source.asked).toEqual(['bn 112 1']);
  });

  test('one meaning for two words belongs to both', async ({ page }) => {
    await fakeMeanings(page);
    await read(page, 2, 181);
    for (const [word, text] of [[1, 'meaning 2'], [2, 'meaning 3'], [3, 'meaning 3'], [4, 'meaning 4']] as const) {
      await by(page, `read-word-${word}`).tap();
      await expect(by(page, 'word-meaning')).toHaveText(text);
      await expect(page.locator('.read-word.is-open')).toHaveCount(text === 'meaning 3' ? 2 : 1);
    }
  });

  test('an ayah that does not line up shows no meaning at all', async ({ page }) => {
    await fakeMeanings(page, { broken: ['112:1'] });
    await read(page, 112, 1, 2);
    await by(page, 'read-word-0').tap();
    await expect(by(page, 'word-meaning-missing')).toHaveText('No meaning for this word.');
    await by(page, 'meaning-switch').tap();
    await expect(by(page, 'meaning-switch-note')).toHaveText('There are none for this ayah.');
    await expect(page.locator('.read-under')).toHaveCount(0);
  });
});

test.describe('reading on a computer', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('a mouse shows a meaning in passing, and the keyboard reaches every word', async ({ page }) => {
    await fakeMeanings(page);
    await read(page, 112, 1);
    await by(page, 'read-word-0').hover();
    await expect(by(page, 'word-meaning')).toHaveText('meaning 1');
    await page.mouse.move(5, 5);
    await expect(bubble(page)).toHaveCount(0);

    // One stop for the Tab key, however long the ayah is.
    await expect(page.locator('.read-word[tabindex="0"]')).toHaveCount(1);
    await by(page, 'read-word-0').focus();
    await page.keyboard.press('Enter');
    await expect(by(page, 'word-meaning')).toHaveText('meaning 1');
    await page.keyboard.press('ArrowLeft');
    await expect(by(page, 'read-word-1')).toBeFocused();
    await expect(by(page, 'word-meaning')).toHaveText('meaning 2');
    await page.keyboard.press('Escape');
    await expect(bubble(page)).toHaveCount(0);
    await expect(by(page, 'read-word-1')).toBeFocused();
  });
});

test.describe('hidden words', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('the first tap gives the meaning, the second the word, and nothing of it counts', async ({ page }) => {
    await fakeMeanings(page);
    await read(page, 112, 1);
    await by(page, 'word-meaning-tip-dismiss').click();
    await by(page, 'hide-more-btn').click();
    await by(page, 'hide-more-btn').click(); // all of them
    const blank = by(page, 'blank-2');
    const before = await places(page);
    await blank.click();
    await expect(by(page, 'word-meaning')).toHaveText('meaning 3');
    await expect(blank).not.toHaveClass(/is-shown/);
    await expectWellPlaced(page, 2);
    await blank.click();
    await expect(blank).toHaveClass(/is-shown/);
    await expect(by(page, 'show-word-btn')).toHaveCount(0);
    await expect(blank).not.toHaveClass(/is-shown/); // only for a moment
    await expect(bubble(page)).toHaveCount(0);

    await by(page, 'blank-0').click();
    await by(page, 'show-word-btn').click(); // the same with the button in the bubble
    await expect(by(page, 'blank-0')).toHaveClass(/is-shown/);
    expect(await places(page)).toEqual(before);

    await hideAndWrite(page);
    await completeLettersAyah(page, ayahWords(112, 1));
    await checkLetters(page);
    await expectChoice(page, 'good', '4 of 4 words right on the first try');
    await expect(by(page, 'practice-summary')).not.toContainText('hint');
  });

  test('without a meaning the first tap shows the word, and the screen says why there is none', async ({ page, context }) => {
    await fakeMeanings(page);
    await openHome(page);
    await expect(by(page, 'offline-ready')).toBeVisible({ timeout: 30_000 });
    await openHome(page); // from here on the service worker answers
    await context.setOffline(true);
    await startPractice(page, { surah: 112, from: 1, to: 1, readFirst: true });
    await by(page, 'read-word-1').click();
    await expect(by(page, 'word-meaning-missing')).toHaveText('Meanings need internet the first time.');
    await expect(by(page, 'word-meaning-tip')).toHaveCount(0);
    await by(page, 'meaning-switch').click();
    await expect(by(page, 'meaning-switch-note')).toHaveText('Meanings need internet the first time.');
    await by(page, 'hide-more-btn').click();
    const blank = page.locator('[data-testid^="blank-"]').first();
    await blank.click();
    await expect(blank).toHaveClass(/is-shown/);
    await expect(bubble(page)).toHaveCount(0);
    await by(page, 'show-all-btn').click();
    await context.setOffline(false); // they come by themselves
    await expect(page.locator('.read-under')).toHaveCount(4);
  });
});

test('a source that fails is not asked again and again', async ({ page }) => {
  const source = await fakeMeanings(page, { fail: true });
  await read(page, 112, 1);
  await by(page, 'read-word-1').click();
  await expect(by(page, 'word-meaning-missing')).toHaveText('The meaning could not be loaded.');
  await page.waitForTimeout(1500); // room for requests that should not come
  // Once when the ayah opened, once for the tap.
  expect(source.asked).toHaveLength(2);
  source.fail = false;
  await by(page, 'read-word-2').click();
  await expect(by(page, 'word-meaning')).toHaveText('meaning 3');
});

test.describe('writing', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('Hint gives the meaning, then the word, and both are one hint', async ({ page }) => {
    await fakeMeanings(page, { texts: { '112:1:2': LONG } });
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });
    await expect(page.getByText(/meaning \d/)).toHaveCount(0);
    const hint = by(page, 'hint-btn');
    const keys = by(page, 'letter-keyboard');
    const top = (await keys.boundingBox())!.y;
    await expect(hint).toHaveAccessibleName('Show the meaning of word 1 (0 used)');
    await hint.click();
    await expect(by(page, 'hint-meaning')).toHaveText('meaning 1');
    await expect(by(page, 'compose-hint-text')).toHaveCount(0);
    await expect(hint).toHaveAccessibleName('Show word 1 (1 used)');
    await hint.click();
    await expect(by(page, 'compose-hint-text')).toHaveText(ayahWords(112, 1)[0]!.h!);
    await expect(by(page, 'hint-meaning')).toHaveCount(0);
    await expect(hint).toContainText('1');

    // A second word, of which only the meaning is asked for, is the second hint.
    const words = ayahWords(112, 1);
    await completeLettersAyah(page, words.slice(0, 1));
    await by(page, 'kb-space').dispatchEvent('pointerdown');
    await hint.click();
    await expect(by(page, 'hint-meaning')).toHaveText(LONG);
    await expect(hint).toContainText('2');
    await expect(by(page, 'compose-hint-strip')).toBeInViewport({ ratio: 1 });
    expect((await keys.boundingBox())!.y).toBeCloseTo(top, 0);

    // The step is still known after leaving.
    await by(page, 'practice-home-btn').click();
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(by(page, 'hint-meaning')).toHaveText(LONG);

    await completeLettersAyah(page, words.slice(1));
    await checkLetters(page);
    // Help with half of the words, by the same rule as ever.
    await expectChoice(page, 'again', '4 of 4 words right on the first try · 2 hints');
  });

  test('handwriting has the same two steps', async ({ page }) => {
    await fakeMeanings(page);
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1, method: 'canvas' });
    const strip = by(page, 'nonletters-hint-strip');
    const hint = by(page, 'hint-btn');
    const words = ayahWords(112, 1);
    await hint.click();
    await expect(strip).toContainText('meaning 1');
    await expect(strip).not.toContainText(words[0]!.h!);
    await hint.click();
    await expect(strip).toContainText(words[0]!.h!);
    await expect(strip).not.toContainText('meaning');
    await expect(hint).toContainText('1');
    await hint.click();
    await expect(strip).toContainText('meaning 2');
    await expect(hint).toContainText('2');
  });

  test('without meanings the first press gives the word', async ({ page }) => {
    await openHome(page); // the source fails here
    await startPractice(page, { surah: 112, from: 1, to: 1 });
    await by(page, 'hint-btn').click();
    await expect(by(page, 'compose-hint-text')).toHaveText(ayahWords(112, 1)[0]!.h!);
  });
});

test.describe('after checking', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('a missed word has its meaning by the right spelling, and a tap still changes the mark', async ({ page }) => {
    await fakeMeanings(page);
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1 });
    await completeLettersAyah(page, ayahWords(112, 1).slice(0, 3));
    await checkLetters(page);
    await expect(by(page, 'check-meaning-3')).toHaveText('meaning 4');
    await expect(page.locator('[data-testid^="check-meaning-"]')).toHaveCount(1);
    await by(page, 'check-word-1').click();
    await expect(by(page, 'mark-sheet-meaning')).toHaveText('meaning 2');
    await by(page, 'mark-option-wrong').click();
    await expect(by(page, 'check-word-1')).toHaveAttribute('data-mark', 'wrong');
    await expect(by(page, 'check-meaning-1')).toHaveText('meaning 2');
  });

  test('marking your own writing: a tap goes on changing the mark, the meanings stand below', async ({ page }) => {
    await fakeMeanings(page);
    await openHome(page);
    await startPractice(page, { surah: 112, from: 1, to: 1, method: 'canvas' });
    await drawStroke(page);
    await by(page, 'check-writing-btn').click();
    await by(page, 'decline-auto-check').click();
    const chip = by(page, 'word-chip-2');
    await expect(by(page, 'missed-words')).toHaveCount(0);
    const at = await chip.boundingBox();
    for (const mark of ['correct', 'close', 'wrong']) {
      await chip.click();
      await expect(chip).toHaveAttribute('data-mark', mark);
      await expect(by(page, 'missed-words')).toHaveCount(mark === 'correct' ? 0 : 1);
    }
    await expect(by(page, 'missed-words')).toContainText('meaning 3');
    expect((await chip.boundingBox())!.y).toBeCloseTo(at!.y, 0);
  });
});

test.describe('mushaf', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const word = (page: Page, ayah: string, n: number) => page.locator(`.is-current [data-ayah="${ayah}"]`).nth(n);

  test('the bar has the tapped word and its meaning beside Listen and Practise', async ({ page }) => {
    const source = await fakeMeanings(page);
    await openHome(page);
    await page.locator('.bottom-nav').getByRole('button', { name: 'Mushaf' }).tap();
    await openMushafPage(page, 604);
    expect(source.asked).toEqual([]); // nothing before a word is tapped
    const bar = by(page, 'mushaf-selected');
    await word(page, '112:1', 1).tap();
    await expect(by(page, 'mushaf-meaning')).toHaveText('meaning 2');
    await expect(by(page, 'mushaf-word')).toContainText(ayahWords(112, 1)[1]!.h!);
    await expect(bar.getByRole('button', { name: 'Listen' })).toBeVisible();
    await expect(bar.getByRole('button', { name: 'Practise' })).toBeVisible();
    await expect(page.locator('.is-current .is-marked')).toHaveCount(5);
    await expect(page.locator('.is-current .is-tapped')).toHaveCount(1);

    await word(page, '112:1', 2).tap(); // another word of the same ayah
    await expect(by(page, 'mushaf-meaning')).toHaveText('meaning 3');
    await page.locator('.bottom-nav').getByRole('button', { name: 'Home' }).tap();
    await page.locator('.bottom-nav').getByRole('button', { name: 'Mushaf' }).tap();
    await expect(by(page, 'mushaf-meaning')).toHaveText('meaning 3'); // still there
    await word(page, '112:1', 2).tap();
    await expect(bar).toHaveCount(0);
    expect(source.asked).toEqual(['en 112 1']);

    // The sign at the end of an ayah is no word.
    await word(page, '112:1', 4).tap();
    await expect(bar).toContainText('ayah 1');
    await expect(by(page, 'mushaf-word')).toHaveCount(0);

    // The lowest word is not under the bar.
    await word(page, '114:6', 2).tap();
    await expect(by(page, 'mushaf-meaning')).toHaveText('meaning 3');
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.querySelector('.is-tapped')!.getBoundingClientRect().bottom <=
            document.querySelector('.mushaf-selected-banner')!.getBoundingClientRect().top
        )
      )
      .toBe(true);
  });

  test('on a covered page the meaning is a clue, without the word', async ({ page }) => {
    await fakeMeanings(page);
    await openHome(page);
    await page.locator('.bottom-nav').getByRole('button', { name: 'Mushaf' }).tap();
    await openMushafPage(page, 604);
    await page.getByRole('button', { name: 'Cover page for recall' }).tap();
    await word(page, '112:1', 0).tap();
    await expect(by(page, 'mushaf-meaning')).toHaveText('meaning 1');
    await expect(by(page, 'mushaf-word').locator('bdi')).toHaveCount(0);
  });
});

test.describe('on the device', () => {
  test('meanings are asked for once, are renewed after five days and gone before seven, and no backup has them', async ({ page, context }) => {
    const source = await fakeMeanings(page);
    await openHome(page);
    await expect(by(page, 'offline-ready')).toBeVisible({ timeout: 30_000 });
    const open = async () => {
      await read(page, 112, 1);
      await by(page, 'read-word-0').click();
      await expect(by(page, 'word-meaning').or(by(page, 'word-meaning-missing'))).toBeVisible();
    };
    await open();
    await expect(by(page, 'word-meaning')).toHaveText('meaning 1');
    await open();
    await expect(by(page, 'word-meaning')).toHaveText('meaning 1');
    expect(source.asked).toHaveLength(1);

    source.texts['112:1:1'] = 'newer meaning';
    await makeOlder(page, 5.5);
    await open();
    await expect(by(page, 'word-meaning')).toHaveText('newer meaning');
    expect(source.asked).toHaveLength(2);

    await by(page, 'practice-home-btn').click();
    await page.locator('.sidebar').getByRole('button', { name: 'Settings' }).click();
    await openMore(page);
    const file = page.waitForEvent('download');
    await by(page, 'export-backup-btn').click();
    const stream = await (await file).createReadStream();
    let text = '';
    for await (const part of stream) text += part;
    expect(text).toContain('"cards"');
    expect(text).not.toContain('newer meaning');

    await makeOlder(page, 7);
    expect(await savedCount(page)).toBe(1);
    await context.setOffline(true);
    await page.reload();
    await expect.poll(() => savedCount(page)).toBe(0);
  });
});
