/**
 * Photograph the real app for the drawn phone, in every colour, light and dark.
 *   npm run welcome:screens
 * Run it whenever the practice screens change, then build. It builds the app
 * into a cache folder, serves it on a free port, takes the 84 pictures and
 * replaces welcome/screens. Nothing is replaced unless all of them succeed.
 *   npm run welcome:screens -- <folder>   writes there instead
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { build, preview } from 'vite';
import { solution } from '../../src/compose/index.ts';

const started = Date.now();
const root = resolve(import.meta.dirname, '../..');
process.chdir(root);
const out = resolve(process.argv[2] || 'welcome/screens');
const built = resolve('node_modules/.cache/welcome-app');
const words = JSON.parse(readFileSync('public/data/ayahs/112.json', 'utf8'))[0];
const keys = words.map((w) => solution(w, 'full'));
/** Number of keys pressed at each picture; the last one is the whole ayah. */
const FRAMES = [0, 1, 2, 3, 4, 6, 8, 10, 13, 15, 17, 19, 21];
const total = keys.flat().length;
if (total !== FRAMES.at(-1)) {
  throw new Error(`112:1 now takes ${total} keys, not ${FRAMES.at(-1)}: change FRAMES here and LETTER_SEEN in welcome.ts`);
}

console.log('Building the app...');
await build({ root, logLevel: 'error', build: { outDir: built, emptyOutDir: true } });
const server = await preview({ root, logLevel: 'error', build: { outDir: built }, preview: { host: '127.0.0.1', port: 4190, strictPort: false } });
const app = server.resolvedUrls.local[0];

const cache = join(homedir(), '.cache/ms-playwright');
const chrome = (existsSync(cache) ? readdirSync(cache) : []).filter((d) => d.startsWith('chromium-')).sort().reverse()
  .map((d) => join(cache, d, 'chrome-linux64/chrome')).find(existsSync);
const browser = await chromium.launch(chrome ? { executablePath: chrome } : {});
const pictures = new Map();

/** 600 wide WebP, made by the browser itself. */
async function shrink(page, png) {
  const url = await page.evaluate(async (src) => {
    const im = new Image();
    im.src = src;
    await im.decode();
    const c = document.createElement('canvas');
    c.width = 600;
    c.height = Math.round((im.height * 600) / im.width);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(im, 0, 0, c.width, c.height);
    return c.toDataURL('image/webp', 0.66);
  }, `data:image/png;base64,${png.toString('base64')}`);
  return Buffer.from(url.split(',')[1], 'base64');
}

async function capture(palette, theme) {
  const cx = await browser.newContext({ viewport: { width: 390, height: 848 }, deviceScaleFactor: 2, colorScheme: theme, reducedMotion: 'reduce' });
  const page = await cx.newPage();
  const lab = await cx.newPage();
  await page.bringToFront();
  const shot = async (n) => {
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.waitForTimeout(120);
    pictures.set(`${n}-${palette}-${theme}`, await shrink(lab, await page.screenshot()));
  };
  await page.goto(`${app}?shots=1#skip-onboarding`);
  const tab = (name) => page.locator('.bottom-nav').getByRole('button', { name }).click();
  await tab('Settings');
  await page.getByRole('button', { name: { ink: 'Ink', lapis: 'Lapis', plum: 'Plum' }[palette], exact: true }).click();
  await page.getByRole('button', { name: theme === 'light' ? 'Light' : 'Dark', exact: true }).click();
  await page.waitForTimeout(250);
  await tab('Home');
  await page.getByTestId('choose-surah').click();
  await page.getByTestId('surah-search-input').fill('112');
  await page.getByTestId('surah-row-112').click();
  await page.getByLabel('From ayah').fill('1');
  await page.getByLabel('To ayah').fill('1');
  await page.getByTestId('sheet-from-memory').click();
  await page.getByTestId('start-practice-btn').click();
  await page.getByTestId('practice-options-btn').click();
  await page.getByText('Letters and marks', { exact: true }).click();
  await page.keyboard.press('Escape');
  await page.mouse.move(195, 200);
  await page.waitForTimeout(400);
  const got = await page.evaluate(() => [document.documentElement.dataset.palette, document.documentElement.dataset.theme]);
  if (got[0] !== palette || got[1] !== theme) throw new Error(`app is ${got}, wanted ${palette} ${theme}`);

  let pressed = 0;
  let frame = 0;
  await shot(`letters-${frame++}`);
  for (let i = 0; i < words.length; i++) {
    if (i) await page.getByTestId('kb-space').dispatchEvent('pointerdown');
    for (const id of keys[i]) {
      await page.locator(`[data-key-id="${id}"]`).dispatchEvent('pointerdown');
      pressed++;
      if (FRAMES.includes(pressed)) await shot(`letters-${frame++}`);
    }
  }
  await page.getByTestId('switch-mode-canvas').click();
  await page.getByTestId('decline-auto-check').click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(500);
  await shot('handwriting');
  await cx.close();
}

try {
  console.log('Taking the pictures...');
  await Promise.all(['ink', 'lapis', 'plum'].flatMap((p) => ['light', 'dark'].map((t) => capture(p, t))));
  mkdirSync(out, { recursive: true });
  let bytes = 0;
  for (const [name, data] of pictures) {
    writeFileSync(join(out, `${name}.webp`), data);
    bytes += data.length;
  }
  console.log(`${pictures.size} pictures, ${Math.round(bytes / 1024)} KB, in ${out} (${Math.round((Date.now() - started) / 1000)} s). Now build the page.`);
} finally {
  await browser.close();
  await server.close();
}
process.exit(0);
