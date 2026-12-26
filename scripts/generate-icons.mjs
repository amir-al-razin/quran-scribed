/**
 * Generates all web, PWA, React header mark, Android adaptive/launcher/monochrome,
 * notification, and splash icons from the two single-source logo SVGs:
 *   - scripts/brand/final-q.svg        (main mark, > 32 px)
 *   - scripts/brand/final-q-small.svg  (wider-gap mark, <= 32 px)
 *
 * Run: node scripts/generate-icons.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const ROOT = path.resolve(import.meta.dirname, '..');
const MAIN_SRC = path.join(ROOT, 'scripts', 'brand', 'final-q.svg');
const SMALL_SRC = path.join(ROOT, 'scripts', 'brand', 'final-q-small.svg');
const ICON_BG = '#111111';
const ICON_FG = '#ffffff';

function extractPathD(svg) {
  const m = svg.match(/\bd="([^"]+)"/);
  if (!m) throw new Error('Could not find path d="..." in source SVG');
  return m[1];
}

function findChromium() {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE && fs.existsSync(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE)) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  }
  const root = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(root)) {
    const dirs = fs.readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse();
    for (const dir of dirs) {
      const candidate = path.join(root, dir, 'chrome-linux64', 'chrome');
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

/**
 * Wraps the 256x256 mark inside a 512x512 tile at ~64% scale, optically centred.
 * scale = (512 * 0.64) / 256 = 1.28 -> tx = (512 - 327.68)/2 = 92.16.
 * Optical nudge (-2, -2) balances the lower-right diamond tail visually.
 */
function buildTileSvg(d, size, { rounded = true, fullBleed = false, markScale = 0.64 } = {}) {
  const scale = ((512 * markScale) / 256).toFixed(4);
  const offset = ((512 - 512 * markScale) / 2).toFixed(2);
  const tx = (Number(offset) - 2).toFixed(2);
  const ty = (Number(offset) - 2).toFixed(2);
  const rx = rounded && !fullBleed ? ' rx="108"' : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}">
  <rect width="512" height="512"${rx} fill="${ICON_BG}"/>
  <g transform="translate(${tx} ${ty}) scale(${scale})">
    <path fill="${ICON_FG}" fill-rule="evenodd" d="${d}"/>
  </g>
</svg>
`;
}

function buildFaviconSvg(dSmall) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="64" height="64">
  <style>
    path { fill: ${ICON_BG}; }
    @media (prefers-color-scheme: dark) {
      path { fill: ${ICON_FG}; }
    }
  </style>
  <path fill-rule="evenodd" d="${dSmall}"/>
</svg>
`;
}

function buildAndroidForegroundXml(dMain, scale = 0.44) {
  // Adaptive icon viewport is 108x108; safe circle is diameter 66dp (61%).
  // At 0.44 of 108dp (~47.5dp), the full Q + diamond sits well inside every round/squircle mask.
  const s = ((108 * scale) / 256).toFixed(5);
  const offset = ((108 - 108 * scale) / 2).toFixed(3);
  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <group
        android:translateX="${offset}"
        android:translateY="${offset}"
        android:scaleX="${s}"
        android:scaleY="${s}">
        <path
            android:fillColor="#FFFFFFFF"
            android:fillType="evenOdd"
            android:pathData="${dMain}" />
    </group>
</vector>
`;
}

function buildAndroidNotificationXml(dSmall) {
  const s = ((24 * 0.84) / 256).toFixed(5);
  const offset = ((24 - 24 * 0.84) / 2).toFixed(3);
  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <group
        android:translateX="${offset}"
        android:translateY="${offset}"
        android:scaleX="${s}"
        android:scaleY="${s}">
        <path
            android:fillColor="#FFFFFFFF"
            android:fillType="evenOdd"
            android:pathData="${dSmall}" />
    </group>
</vector>
`;
}

async function main() {
  const mainSvg = fs.readFileSync(MAIN_SRC, 'utf8');
  const smallSvg = fs.readFileSync(SMALL_SRC, 'utf8');
  const dMain = extractPathD(mainSvg);
  const dSmall = extractPathD(smallSvg);

  // 1. Web SVGs
  fs.writeFileSync(path.join(ROOT, 'public', 'favicon.svg'), buildFaviconSvg(dSmall));
  fs.writeFileSync(path.join(ROOT, 'public', 'icons', 'icon-192.svg'), buildTileSvg(dMain, 192, { rounded: true }));
  fs.writeFileSync(path.join(ROOT, 'public', 'icons', 'icon-512.svg'), buildTileSvg(dMain, 512, { rounded: true }));

  // 2. React Header BrandMark (<=32px -> small Q, inherits text colour via currentColor)
  const brandOut = path.join(ROOT, 'src', 'ui', 'components', 'BrandMark.tsx');
  fs.writeFileSync(
    brandOut,
    `// Generated by scripts/generate-icons.mjs from scripts/brand/final-q-small.svg
export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 256 256" aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d="${dSmall}" />
    </svg>
  );
}
`
  );

  // 3. Android XML vector icons (adaptive background/foreground/monochrome + notification)
  fs.writeFileSync(
    path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'drawable', 'ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="@color/qs_icon_bg"
        android:pathData="M0,0h108v108h-108z" />
</vector>
`
  );
  const adaptiveFg = buildAndroidForegroundXml(dMain, 0.44);
  fs.writeFileSync(
    path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'drawable', 'ic_launcher_foreground.xml'),
    adaptiveFg
  );
  // Remove stale Capacitor v24 override if present so API 24+ uses drawable/ic_launcher_foreground.xml.
  const staleV24 = path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'drawable-v24', 'ic_launcher_foreground.xml');
  if (fs.existsSync(staleV24)) fs.rmSync(staleV24);
  fs.writeFileSync(
    path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'drawable', 'ic_launcher_monochrome.xml'),
    adaptiveFg
  );
  fs.writeFileSync(
    path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'drawable', 'ic_stat_notification.xml'),
    buildAndroidNotificationXml(dSmall)
  );

  // 4. Render PNGs via headless Chromium
  const executablePath = findChromium();
  const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}) });

  const renderPng = async (w, h, html, outRel, omitBackground = false) => {
    const outPath = path.join(ROOT, outRel);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await page.setContent(html);
    await page.screenshot({ path: outPath, omitBackground });
    await page.close();
  };

  // Web/PWA PNGs
  await renderPng(
    180,
    180,
    `<html><body style="margin:0;overflow:hidden">${buildTileSvg(dMain, 180, { fullBleed: true, markScale: 0.64 })}</body></html>`,
    'public/icons/apple-touch-icon.png',
    false
  );
  await renderPng(
    192,
    192,
    `<html><body style="margin:0;overflow:hidden">${buildTileSvg(dMain, 192, { rounded: true, markScale: 0.64 })}</body></html>`,
    'public/icons/icon-192.png',
    true
  );
  await renderPng(
    512,
    512,
    `<html><body style="margin:0;overflow:hidden">${buildTileSvg(dMain, 512, { rounded: true, markScale: 0.64 })}</body></html>`,
    'public/icons/icon-512.png',
    true
  );
  // Maskable: full-bleed #111111 with mark at 56% so diamond stays safely inside all launcher masks
  await renderPng(
    512,
    512,
    `<html><body style="margin:0;overflow:hidden">${buildTileSvg(dMain, 512, { fullBleed: true, markScale: 0.56 })}</body></html>`,
    'public/icons/icon-512-maskable.png',
    false
  );

  // Android legacy launcher PNGs
  const launcherDensities = [
    ['mdpi', 48, 108],
    ['hdpi', 72, 162],
    ['xhdpi', 96, 216],
    ['xxhdpi', 144, 324],
    ['xxxhdpi', 192, 432],
  ];
  for (const [density, size, fgSize] of launcherDensities) {
    await renderPng(
      size,
      size,
      `<html><body style="margin:0;overflow:hidden">${buildTileSvg(dMain, size, { rounded: true, markScale: 0.64 })}</body></html>`,
      `android/app/src/main/res/mipmap-${density}/ic_launcher.png`,
      true
    );
    await renderPng(
      size,
      size,
      `<html><body style="margin:0;width:${size}px;height:${size}px;border-radius:50%;overflow:hidden">${buildTileSvg(dMain, size, { fullBleed: true, markScale: 0.58 })}</body></html>`,
      `android/app/src/main/res/mipmap-${density}/ic_launcher_round.png`,
      true
    );
    await renderPng(
      fgSize,
      fgSize,
      `<html><body style="margin:0;width:${fgSize}px;height:${fgSize}px;display:flex;align-items:center;justify-content:center;overflow:hidden"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="${Math.round(fgSize * 0.44)}" height="${Math.round(fgSize * 0.44)}"><path fill="${ICON_FG}" fill-rule="evenodd" d="${dMain}"/></svg></body></html>`,
      `android/app/src/main/res/mipmap-${density}/ic_launcher_foreground.png`,
      true
    );
  }

  // Android splash PNGs (default + port + land)
  const splashSizes = [
    ['drawable/splash.png', 480, 320, 144],
    ['drawable-port-mdpi/splash.png', 320, 480, 112],
    ['drawable-port-hdpi/splash.png', 480, 800, 168],
    ['drawable-port-xhdpi/splash.png', 720, 1280, 252],
    ['drawable-port-xxhdpi/splash.png', 960, 1600, 336],
    ['drawable-port-xxxhdpi/splash.png', 1280, 1920, 448],
    ['drawable-land-mdpi/splash.png', 480, 320, 112],
    ['drawable-land-hdpi/splash.png', 800, 480, 168],
    ['drawable-land-xhdpi/splash.png', 1280, 720, 252],
    ['drawable-land-xxhdpi/splash.png', 1600, 960, 336],
    ['drawable-land-xxxhdpi/splash.png', 1920, 1280, 448],
  ];
  for (const [rel, w, h, logo] of splashSizes) {
    await renderPng(
      w,
      h,
      `<html><body style="margin:0;width:${w}px;height:${h}px;background:${ICON_BG};display:flex;align-items:center;justify-content:center;overflow:hidden"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="${logo}" height="${logo}"><path fill="${ICON_FG}" fill-rule="evenodd" d="${dMain}"/></svg></body></html>`,
      `android/app/src/main/res/${rel}`,
      false
    );
  }

  // 5. Verification sheet at 16, 32, 48, 192 px + round/squircle masks
  const previewHtml = `<!doctype html><html><body style="margin:0;padding:32px;background:#f4f4f4;font-family:system-ui,sans-serif;color:#161616;">
    <h3 style="margin:0 0 16px">Quran Scribe mark verification (16, 32, 48, 192 px + masks)</h3>
    <div style="display:flex;align-items:flex-end;gap:28px;margin-bottom:28px;">
      <div style="text-align:center"><div style="background:#fff;padding:12px;border-radius:8px;display:inline-flex">${buildTileSvg(dSmall, 16, { rounded: true, markScale: 0.68 })}</div><div style="font-size:12px;margin-top:6px">16px (small)</div></div>
      <div style="text-align:center"><div style="background:#fff;padding:12px;border-radius:8px;display:inline-flex">${buildTileSvg(dSmall, 32, { rounded: true, markScale: 0.68 })}</div><div style="font-size:12px;margin-top:6px">32px (small)</div></div>
      <div style="text-align:center"><div style="background:#fff;padding:12px;border-radius:8px;display:inline-flex">${buildTileSvg(dMain, 48, { rounded: true, markScale: 0.64 })}</div><div style="font-size:12px;margin-top:6px">48px (main)</div></div>
      <div style="text-align:center"><div style="background:#fff;padding:12px;border-radius:8px;display:inline-flex">${buildTileSvg(dMain, 192, { rounded: true, markScale: 0.64 })}</div><div style="font-size:12px;margin-top:6px">192px (main)</div></div>
    </div>
    <div style="display:flex;align-items:center;gap:28px;">
      <div style="text-align:center"><div style="width:128px;height:128px;border-radius:50%;overflow:hidden;display:inline-flex">${buildTileSvg(dMain, 128, { fullBleed: true, markScale: 0.56 })}</div><div style="font-size:12px;margin-top:6px">Round mask</div></div>
      <div style="text-align:center"><div style="width:128px;height:128px;border-radius:30%;overflow:hidden;display:inline-flex">${buildTileSvg(dMain, 128, { fullBleed: true, markScale: 0.56 })}</div><div style="font-size:12px;margin-top:6px">Squircle mask</div></div>
      <div style="text-align:center"><div style="background:#fff;padding:24px;border-radius:8px;display:inline-flex;align-items:center;gap:8px"><svg width="24" height="24" viewBox="0 0 256 256"><path fill="#111" fill-rule="evenodd" d="${dSmall}"/></svg></div><div style="font-size:12px;margin-top:6px">Header (light)</div></div>
      <div style="text-align:center"><div style="background:#121212;padding:24px;border-radius:8px;display:inline-flex;align-items:center;gap:8px"><svg width="24" height="24" viewBox="0 0 256 256"><path fill="#ededed" fill-rule="evenodd" d="${dSmall}"/></svg></div><div style="font-size:12px;margin-top:6px">Header (dark)</div></div>
      <div style="text-align:center"><div style="background:#4a62cf;padding:24px;border-radius:8px;display:inline-flex;align-items:center;gap:8px"><svg width="24" height="24" viewBox="0 0 256 256"><path fill="#fff" fill-rule="evenodd" d="${dSmall}"/></svg></div><div style="font-size:12px;margin-top:6px">Notification</div></div>
    </div>
  </body></html>`;
  await renderPng(720, 460, previewHtml, 'docs/screenshots/android/icon-sizes.png', false);

  await browser.close();
  console.log('Generated all Quran Scribe Q icons, adaptive XMLs, splash PNGs, BrandMark, and icon-sizes.png.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
