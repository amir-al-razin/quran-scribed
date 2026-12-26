import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const words = (
  JSON.parse(readFileSync(resolve('public/data/ayahs/112.json'), 'utf8')) as { h: string }[][]
)[0]!.map((w) => w.h);
const AYAH = words.join(' ');
const pages = JSON.parse(readFileSync(resolve('public/data/pages-v1/601-604.json'), 'utf8')) as {
  page: number;
  lines: { glyphs?: { c: string }[] }[];
}[];
const glyphsOf = (n: number) =>
  pages.find((p) => p.page === n)!.lines.flatMap((l) => (l.glyphs || []).map((g) => g.c)).join('');

const SCENES = [
  'opening', 'problem', 'choose', 'letters', 'handwriting', 'paper',
  'check', 'memory', 'mushaf', 'yours', 'ending',
].map((s) => `scene-${s}`);

/** Scroll a scene to a point of its own motion, 0 to 1. */
async function at(page: Page, scene: string, p: number): Promise<void> {
  await page.evaluate(
    ([id, v]) => {
      const e = document.getElementById(`scene-${id}`)!;
      const r = e.getBoundingClientRect();
      scrollTo(0, r.top + scrollY + (r.height - innerHeight) * (v as number));
    },
    [scene, p] as const
  );
  await page.waitForTimeout(400);
}

test.describe.configure({ mode: 'parallel' });

test('all scenes, exact Quran text, both mushaf pages on their right sides, working links', async ({ page, request }) => {
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('requestfailed', (r) => problems.push(r.url()));
  page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
  await page.goto('/welcome/', { waitUntil: 'networkidle' });
  await expect(page).toHaveTitle(/Quran Scribe/);
  for (const id of SCENES) await expect(page.locator(`#${id}`)).toBeVisible();

  expect((await page.locator('#opening-ayah').textContent())!.trim()).toBe(AYAH);
  expect((await page.locator('#ending-ayah').textContent())!.trim()).toBe(AYAH);
  for (const n of [603, 604]) {
    expect((await page.locator(`.mp-${n} .mp-line`).allTextContents()).join('')).toBe(glyphsOf(n));
  }
  await page.locator('#scene-mushaf').scrollIntoViewIfNeeded();
  const right = (await page.locator('.mp-603').boundingBox())!;
  const left = (await page.locator('.mp-604').boundingBox())!;
  expect(right.x).toBeGreaterThan(left.x + left.width * 0.9);

  const start = page.getByRole('link', { name: 'Start writing' });
  expect(await start.count()).toBe(2);
  for (const l of await start.all()) await expect(l).toHaveAttribute('href', '../');
  await expect(page.getByRole('link', { name: 'Source code' })).toHaveAttribute(
    'href', 'https://github.com/amir-al-razin/quran-scribed'
  );

  // visit every scene so every lazy file is asked for
  for (const s of SCENES) await at(page, s.slice(6), 0.5);
  await page.waitForLoadState('networkidle');
  const outside = await page.evaluate(() =>
    performance.getEntriesByType('resource').map((r) => r.name).filter((u) => !u.startsWith(location.origin) && !u.startsWith('data:'))
  );
  expect(outside).toEqual([]);
  expect(problems).toEqual([]);

  const site = 'https://amir-al-razin.github.io/quran-scribed/';
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${site}welcome/`);
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', `${site}welcome/`);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', `${site}welcome-og.png`);
  const og = await request.get('/welcome-og.png');
  expect(og.ok()).toBe(true);
  const png = await og.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);

  await page.evaluate(() => scrollTo(0, 0));
  await start.first().click();
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
});

test('the drawn ayah is the font\'s own rendering of the text', async ({ browser, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit puts vowel marks at the wrong height when it draws text on a canvas');
  const cx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const page = await cx.newPage();
  await page.goto('/welcome/', { waitUntil: 'networkidle' });
  const scores = await page.evaluate(async (list) => {
    const face = new FontFace('CheckHafs', 'url(/fonts/quran/hafs/uthmanic_hafs/UthmanicHafs1Ver18.woff2)');
    await face.load();
    document.fonts.add(face);
    const size = 400;
    const k = size / 2048;
    const draw = (paint: (c: CanvasRenderingContext2D) => void) => {
      const cv = document.createElement('canvas');
      cv.width = 720;
      cv.height = 840;
      const c = cv.getContext('2d', { willReadFrequently: true })!;
      c.translate(80, 520);
      paint(c);
      // compare shapes, wherever this browser puts the origin of right-to-left text
      const all = c.getImageData(0, 0, 720, 840).data;
      let x0 = 720, y0 = 840;
      for (let j = 3; j < all.length; j += 4)
        if (all[j]! > 127) {
          x0 = Math.min(x0, ((j - 3) / 4) % 720);
          y0 = Math.min(y0, Math.floor((j - 3) / 4 / 720));
        }
      return c.getImageData(x0, y0, 720, 840).data;
    };
    return list.map((text, i) => {
      const d = [`w${i}b`, `w${i}m`, ...(i === 3 ? ['w3x'] : [])].map((id) => document.getElementById(id)!.getAttribute('d')!);
      const ours = draw((c) => { c.scale(k, k); d.forEach((p) => c.fill(new Path2D(p))); });
      const real = draw((c) => { c.font = `${size}px CheckHafs`; c.direction = 'rtl'; c.textAlign = 'left'; c.fillText(text, 0, 0); });
      let both = 0;
      let any = 0;
      for (let j = 3; j < ours.length; j += 4) {
        const a = ours[j]! > 127;
        const b = real[j]! > 127;
        if (a && b) both++;
        if (a || b) any++;
      }
      return both / any;
    });
  }, words);
  for (const s of scores) expect(s, JSON.stringify(scores)).toBeGreaterThan(0.95);
  await cx.close();
});

test('the hand writes once, uncovers whole letters only, then leaves the full ayah', async ({ page }) => {
  await page.goto('/welcome/');
  await expect(page.locator('html')).toHaveClass(/writing/);
  await page.waitForTimeout(2500);
  // ink so far never falls outside the finished ayah
  const stray = await page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('#op-canvas')!;
    const px = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < px.length; i += 4) if (px[i]! > 127) n++;
    return n;
  });
  expect(stray).toBeGreaterThan(500);
  await expect(page.locator('html')).not.toHaveClass(/writing/, { timeout: 12000 });
  await expect(page.locator('.op-stage .ayah').filter({ visible: true })).toHaveCount(1);
  await expect(page.locator('#op-canvas')).toBeHidden();
});

for (const [w, h] of [[360, 740], [393, 851], [820, 1180], [1440, 900], [1920, 1080]] as const) {
  test(`no sideways scroll and nothing drawn over words at ${w}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/welcome/', { waitUntil: 'networkidle' });
    expect(await page.evaluate(() => { scrollTo(500, 0); return scrollX; })).toBe(0);

    const meets = (a: string, b: string) =>
      page.evaluate(([x, y]) => {
        const vis = (q: string) => [...document.querySelectorAll(q)].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height);
        return vis(x!).some((r) => vis(y!).some((s) => r.left < s.right - 1 && s.left < r.right - 1 && r.top < s.bottom - 1 && s.top < r.bottom - 1));
      }, [a, b]);
    await at(page, 'letters', 0.5);
    expect(await meets('.lt-copy > *', '#lt-phone .screen'), 'phone over text').toBe(false);
    expect(await meets('.lts', '#lt-phone .screen'), 'phone over letters').toBe(false);
    expect(await meets('.lts', '.lt-copy > *'), 'letters over text').toBe(false);
    await at(page, 'paper', 0.9);
    expect(await meets('.pa-copy > *', '#pa-sheet'), 'sheet over text').toBe(false);
    await at(page, 'handwriting', 0.5);
    expect(await meets('.hw-copy > *', '#hw-phone .screen'), 'phone over text').toBe(false);
    await at(page, 'memory', 0.5);
    expect(await meets('.mm-steps li.on, .mm-copy h2', '.mm-sky .ayah'), 'words over the ayah').toBe(false);
    await at(page, 'mushaf', 0.5);
    expect(await meets('.mu-copy > *', '.mp'), 'pages over text').toBe(false);
  });
}

test('colour controls recolour the page, are remembered, and swap the app screens', async ({ page }) => {
  await page.goto('/welcome/', { waitUntil: 'networkidle' });
  await page.locator('.pick').scrollIntoViewIfNeeded();
  const bg = () => page.locator('#scene-ending').evaluate((e) => getComputedStyle(e).backgroundColor);
  const ink = await bg();
  await page.getByRole('button', { name: 'Lapis' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'lapis');
  await expect(page.getByRole('button', { name: 'Lapis' })).toHaveAttribute('aria-pressed', 'true');
  expect(await bg()).not.toBe(ink);
  await page.waitForTimeout(750);
  await page.getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(
    await page.evaluate(() => [localStorage.getItem('quran-scribed-palette'), localStorage.getItem('quran-scribed-theme')])
  ).toEqual(['lapis', 'dark']);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'lapis');
  await at(page, 'letters', 1);
  await expect(page.locator('#lt-phone img')).toHaveAttribute('src', /letters-12-lapis-dark/);
});

for (const [width, height] of [[360, 640], [360, 740], [393, 851], [820, 1180], [844, 390], [1280, 720], [1440, 900], [1920, 1080]] as const) {
  test(`at rest no ayah is cut, and the drawn keyboard shows, at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/welcome/', { waitUntil: 'networkidle' });
    const cut = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.op-stage .ayah, .en-ayah .ayah, .ck-ayah .ayah, .mm-sky .ayah')]
          .map((e) => ({ r: e.getBoundingClientRect(), id: e.closest('.scene')!.id }))
          .filter(({ r }) => r.height > 0 && r.bottom > 2 && r.top < innerHeight - 2)
          .filter(({ r }) => r.top < 0 || r.bottom > innerHeight + 1)
          .map(({ id }) => id)
      );
    // a phone held sideways is lower than the opening itself
    if (height > 500) {
      expect(await cut()).toEqual([]);
      for (const scene of ['check', 'memory'])
        for (const p of [0, 0.5, 1]) {
          await at(page, scene, p);
          expect(await cut(), `${scene} ${p}`).toEqual([]);
        }
      await at(page, 'letters', 0.6);
      expect(await page.locator('#lt-phone .screen').evaluate((e) => e.getBoundingClientRect().bottom - innerHeight)).toBeLessThan(12);
    }
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(300);
    expect(await cut(), 'the end of the page').toEqual([]);
  });
}

test('scrolling before the hand has finished completes the ayah', async ({ page }) => {
  await page.goto('/welcome/', { waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveClass(/writing/);
  await page.evaluate(() => scrollTo(0, innerHeight * 0.3));
  await expect(page.locator('html')).not.toHaveClass(/writing/, { timeout: 1000 });
  await expect(page.locator('#op-stage .ayah').filter({ visible: true })).toHaveCount(1);
  await expect(page.locator('#op-canvas')).toBeHidden();
});

test('scrolling back rewinds, and a fast jump lands in a finished state', async ({ page }) => {
  await page.goto('/welcome/', { waitUntil: 'networkidle' });
  const first = () => page.locator('.pb-ayah .ayah-line .w0').evaluate((e) => +getComputedStyle(e).opacity);
  await at(page, 'problem', 1);
  expect(await first()).toBe(0);
  await at(page, 'problem', 0.45);
  expect(await first()).toBe(1);
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(300);
  expect(await page.locator('.q-dot').evaluate((e) => getComputedStyle(e).opacity)).toBe('1');
  expect(await first()).toBe(0);
});

for (const [width, height] of [[393, 851], [1440, 900]] as const) {
  test(`the rising ink never cuts through words at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/welcome/', { waitUntil: 'networkidle' });
    for (let p = 0.12; p < 0.6; p += 0.04) {
      await at(page, 'problem', p);
      const cut = await page.evaluate(() => {
        const top = document.getElementById('flood')!.getBoundingClientRect().top;
        // the drawn surface lies within the first 60px of the flood
        return [...document.querySelectorAll<HTMLElement>('#h-problem, .flood-in > *')]
          .filter((e) => +getComputedStyle(e).opacity > 0)
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return r.top < top + 60 && r.bottom > top;
          })
          .map((e) => e.className);
      });
      expect(cut, `at ${p.toFixed(2)}`).toEqual([]);
    }
    await at(page, 'problem', 0.6);
    for (const o of await page.locator('.flood-in > *').evaluateAll((l) => l.map((e) => +getComputedStyle(e).opacity)))
      expect(o).toBe(1);
  });
}

for (const mode of ['reduced motion', 'no JavaScript'] as const) {
  test(`complete and still with ${mode}`, async ({ browser }) => {
    const cx = await browser.newContext({
      viewport: { width: 393, height: 851 },
      ...(mode === 'no JavaScript' ? { javaScriptEnabled: false } : { reducedMotion: 'reduce' as const }),
    });
    const page = await cx.newPage();
    await page.goto('/welcome/', { waitUntil: 'load' });
    for (const id of SCENES) await expect(page.locator(`#${id}`)).toBeVisible();
    expect((await page.locator('#opening-ayah').textContent())!.trim()).toBe(AYAH);
    await expect(page.locator('.op-stage .ayah-stack')).toBeVisible();
    expect(await page.locator('.s-memory .pin').evaluate((e) => getComputedStyle(e).position)).toBe('relative');
    for (const li of await page.locator('.mm-steps li').all()) await expect(li).toBeVisible();
    await page.locator('#lt-phone img').scrollIntoViewIfNeeded();
    await expect(page.locator('#lt-phone img')).toHaveAttribute('src', /letters-12/);
    await cx.close();
  });
}

test('the app\'s service worker leaves the page alone and does not store its files', async ({ page, request }) => {
  const sw = await (await request.get('/sw.js')).text();
  expect(sw).toContain('denylist');
  expect(sw).not.toMatch(/url:"[^"]*(welcome|hand-pen|letters-\d)/);
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload({ waitUntil: 'networkidle' });
  await page.goto('/welcome/', { waitUntil: 'networkidle' });
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect(page.locator('#h-opening')).toContainText('Write the Quran');
});
