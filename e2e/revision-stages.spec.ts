import { expect, test, type Page } from '@playwright/test';
import { ayahWords, checkLetters, completeLettersAyah, openHome, toWriting } from './helpers';

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

const DAY = 86_400_000;
const MORNING = new Date(2027, 2, 9, 9, 0).getTime();
const by = (page: Page, id: string) => page.getByTestId(id);
const go = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true }).first().click();
const cell = (page: Page, ayah: number) => page.locator(`[data-ayah-cell="${ayah}"]`);
const tap = (page: Page, ayah: number) => page.locator(`[data-ayah="${ayah}"]`);

async function open(page: Page, at = MORNING): Promise<void> {
  await page.clock.setSystemTime(at);
  await openHome(page);
}

async function openSurah(page: Page, surah: number): Promise<void> {
  await go(page, 'Progress');
  await by(page, `map-surah-${surah}`).click();
  await expect(by(page, 'ayah-map')).toBeVisible();
}

type Row = Record<string, unknown>;
const cardRow = (
  id: string,
  surah: number,
  from: number,
  to: number,
  last: number,
  wait: number,
  overrides: Row = {}
): Row => ({
  id,
  range: { surah, from, to },
  createdAt: last,
  due: last + wait * DAY,
  state: wait >= 1 ? 2 : 1,
  stability: Math.max(3, wait * 0.9),
  stabilityFast: Math.max(2, wait * 0.5),
  difficulty: 5,
  reps: wait >= 14 ? 4 : wait >= 7 ? 3 : wait >= 3 ? 2 : 1,
  lapses: 0,
  scheduledDays: wait,
  learningStep: 0,
  lastReviewAt: last,
  scheduleStatus: wait >= 1 ? 'review' : 'learning',
  ...overrides,
});

const attemptRow = (id: string, surah: number, from: number, to: number, at: number, more: Row = {}): Row => ({
  id,
  at,
  range: { surah, from, to },
  input: 'letters',
  marks: ['correct'],
  hintsUsed: 0,
  rating: 'good',
  ...more,
});

async function put(page: Page, rows: { cards?: Row[]; attempts?: Row[] }): Promise<void> {
  await page.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('quran-scribed');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const names = Object.keys(rows);
          const tx = req.result.transaction(names, 'readwrite');
          for (const n of names) for (const r of (rows as Record<string, unknown[]>)[n]!) tx.objectStore(n).put(r);
          tx.oncomplete = () => {
            req.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    rows as Record<string, Row[]>
  );
}

test('new user sees no legend, no strength bar, and no stage jargon', async ({ page }) => {
  await open(page);
  await go(page, 'Progress');
  await expect(by(page, 'quran-map')).toBeVisible();
  await expect(by(page, 'map-key')).toHaveCount(0);
  await expect(by(page, 'map-surah-114')).toHaveAttribute('aria-label', 'An-Nas: not started');

  await by(page, 'map-surah-114').click();
  await expect(by(page, 'ayah-map')).toBeVisible();
  await expect(by(page, 'map-key')).toHaveCount(0);
  await expect(by(page, 'surah-strength-bar')).toHaveCount(0);
  const text = await page.locator('main').innerText();
  expect(text).not.toMatch(/Fresh|Growing|Steady|Strong/i);
});

test('first learning on day 1 stays calm without stage jargon', async ({ page }) => {
  await open(page);
  await openSurah(page, 114);
  await tap(page, 1).click();
  await by(page, 'ayah-sheet-go').click();
  await toWriting(page);
  await completeLettersAyah(page, ayahWords(114, 1));
  await checkLetters(page);
  const line = await by(page, 'closing-line').innerText();
  expect(line).toMatch(/^Ayah 1 learned\. Comes back /);
  expect(line).not.toMatch(/Fresh|Growing|Steady|Strong/i);
  await by(page, 'check-next-btn').click();
  await expect(cell(page, 1)).toHaveClass(/is-fresh/);
  await expect(by(page, 'surah-strength-bar')).toBeVisible();
  await expect(by(page, 'map-key')).toContainText('Fresh');
  await expect(by(page, 'map-key')).toContainText('Strong (2 weeks+)');
  await expect(by(page, 'map-key')).not.toContainText('Started');
  await expect(by(page, 'map-key')).not.toContainText('Due now');
});

test('all four stages agree across Quran map, Surah grid, strength bar, Ayah sheet, and Due now', async ({ page }) => {
  await open(page);
  await put(page, {
    cards: [
      cardRow('s1', 1, 1, 1, MORNING - 20 * DAY, 21), // strong, not due
      cardRow('s2', 1, 2, 2, MORNING - 10 * DAY, 9),  // steady, due
      cardRow('s3', 1, 3, 3, MORNING - 5 * DAY, 4),   // growing, due
      cardRow('s4', 1, 4, 4, MORNING - 1 * DAY, 0.3), // fresh, due
    ],
    attempts: [
      attemptRow('a1', 1, 1, 1, MORNING - 20 * DAY),
      attemptRow('a2', 1, 2, 2, MORNING - 10 * DAY),
      attemptRow('a3', 1, 3, 3, MORNING - 5 * DAY),
      attemptRow('a4', 1, 4, 4, MORNING - 1 * DAY),
      attemptRow('a5', 1, 5, 5, MORNING - 1 * DAY, { input: 'words' }), // started only
    ],
  });
  await open(page);
  await go(page, 'Progress');
  await expect(by(page, 'map-key')).toContainText('Fresh');
  await expect(by(page, 'map-key')).toContainText('Strong (2 weeks+)');
  await expect(by(page, 'map-surah-1')).toHaveAttribute(
    'aria-label',
    'Al-Fatihah: 4 of 7 ayahs learned, 1 started, 1 strong, 1 steady, 1 growing, 3 due now'
  );

  await by(page, 'map-surah-1').click();
  await expect(by(page, 'surah-strength-bar')).toHaveAttribute(
    'aria-label',
    '1 strong, 1 steady, 1 growing, 1 fresh out of 7 ayahs'
  );
  await expect(by(page, 'map-key')).toContainText('Started');
  await expect(by(page, 'map-key')).toContainText('Due now');

  await expect(cell(page, 1)).toHaveClass(/is-strong/);
  await expect(cell(page, 2)).toHaveClass(/is-steady/);
  await expect(cell(page, 2)).toHaveClass(/is-due/);
  await expect(cell(page, 3)).toHaveClass(/is-growing/);
  await expect(cell(page, 3)).toHaveClass(/is-due/);
  await expect(cell(page, 4)).toHaveClass(/is-fresh/);
  await expect(cell(page, 4)).toHaveClass(/is-due/);
  await expect(cell(page, 5)).toHaveClass(/is-started/);
  await expect(cell(page, 6)).toHaveClass(/is-new/);

  await expect(tap(page, 1)).toHaveAccessibleName('Ayah 1, strong');
  await expect(tap(page, 2)).toHaveAccessibleName('Ayah 2, steady, due now');
  await expect(tap(page, 3)).toHaveAccessibleName('Ayah 3, growing, due now');
  await expect(tap(page, 4)).toHaveAccessibleName('Ayah 4, fresh, due now');

  for (const [ayah, label, step] of [
    [1, 'Strong', '4'],
    [2, 'Steady', '3'],
    [3, 'Growing', '2'],
    [4, 'Fresh', '1'],
  ] as const) {
    await tap(page, ayah).click();
    await expect(by(page, 'ayah-sheet-state')).toContainText(label);
    await expect(by(page, 'ayah-sheet-steps')).toHaveAttribute('data-step', step);
    await expect(by(page, 'ayah-sheet-steps')).toHaveAttribute('aria-label', `${label}, step ${step} of 4`);
    await page.keyboard.press('Escape');
  }

  // Started & not started keep no 0-of-4 bar.
  await tap(page, 5).click();
  await expect(by(page, 'ayah-sheet-steps')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await tap(page, 6).click();
  await expect(by(page, 'ayah-sheet-steps')).toHaveCount(0);
});

test('spaced revision calmly reports stage-up and upgrades existing 0.9.1 progress with no migration', async ({ page }) => {
  await open(page);
  await put(page, {
    cards: [
      // Real 0.9.1-style card after first good writing (7h rest -> Fresh, due now).
      {
        id: 'rev-1',
        range: { surah: 112, from: 1, to: 1 },
        createdAt: MORNING - DAY,
        due: MORNING - DAY + 7 * 3_600_000,
        state: 1,
        stability: 3.9221,
        stabilityFast: 3.13768,
        difficulty: 3.53072398,
        reps: 1,
        lapses: 0,
        scheduledDays: 0.29227174913398146,
        learningStep: 1,
        lastReviewAt: MORNING - DAY,
        scheduleStatus: 'learning',
      },
    ],
    attempts: [attemptRow('a-rev-1', 112, 1, 1, MORNING - DAY)],
  });
  await open(page);
  await openSurah(page, 112);
  await expect(cell(page, 1)).toHaveClass(/is-fresh/);
  await expect(cell(page, 1)).toHaveClass(/is-due/);
  await tap(page, 1).click();
  await expect(by(page, 'ayah-sheet-state')).toContainText('Fresh');
  await by(page, 'ayah-sheet-go').click();
  await completeLettersAyah(page, ayahWords(112, 1));
  await checkLetters(page);
  await expect(by(page, 'closing-line')).toContainText(/^Now Growing · comes back in \d+ days$/);
  await by(page, 'check-next-btn').click();
  await expect(cell(page, 1)).toHaveClass(/is-growing/);
});
