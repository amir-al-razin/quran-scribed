import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Escape text safely for HTML text content and attribute values.
 */
function escHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Clean QuranEnc footnote markers like "[2011]" and leading "(1) " for display cue.
 */
function cleanTranslation(text) {
  const cleaned = String(text || '')
    .replace(/^\(\d+\)\s*/, '')
    .replace(/\[\d+\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.endsWith(',') ? `${cleaned.slice(0, -1)}...` : cleaned;
}

/**
 * Extract the inner <path ...> markup from an SVG file.
 */
function readSvgPath(filePath) {
  const raw = readFileSync(filePath, 'utf8');
  const match = raw.match(/<path\b[^>]*\/?>/i);
  if (!match) {
    throw new Error(`No <path> found in ${filePath}`);
  }
  return match[0].replace(/\s*fill="[^"]*"/i, '').replace(/\s*\/>$/, ' fill="currentColor" />');
}

/** How the words of the ayah sit on one line, or on two for a phone. Font units. */
const LAYOUTS = {
  line: { x0: -170, y0: -2190, h: 2830, gap: 330, rows: [[0, 1, 2, 3]], pitch: 0 },
  stack: { x0: -60, y0: -1790, h: 4640, gap: 300, rows: [[0, 1], [2, 3]], pitch: 2740 },
};

function layoutAyah(ayah, name) {
  const L = LAYOUTS[name];
  const widths = L.rows.map((r) => r.reduce((n, i) => n + ayah[i].adv, 0) + L.gap * (r.length - 1));
  const full = Math.max(...widths);
  const pos = [];
  L.rows.forEach((row, ri) => {
    let x = (full + widths[ri]) / 2;
    for (const i of row) {
      x -= ayah[i].adv;
      pos[i] = [Math.round(x), ri * L.pitch];
      x -= L.gap;
    }
  });
  return { view: [L.x0, L.y0, full - 2 * L.x0, L.h], pos };
}

/**
 * A stroke from a broad pen held at one angle: thick across the nib, thin along it.
 * `pts` are [x, y] points; the outline is the area the nib edge sweeps over.
 */
export function nibStroke(pts, width, angle = 38, min = 0.16) {
  const E = [
    [2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1]],
    ...pts,
    [2 * pts.at(-1)[0] - pts.at(-2)[0], 2 * pts.at(-1)[1] - pts.at(-2)[1]],
  ];
  const c = [];
  for (let i = 1; i < E.length - 2; i++) {
    const [a, b, d, e] = E.slice(i - 1, i + 3);
    for (let k = 0; k < 14; k++) {
      const t = k / 14;
      c.push([0, 1].map((j) => 0.5 * (2 * b[j] + (d[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * d[j] - e[j]) * t * t + (3 * b[j] - a[j] - 3 * d[j] + e[j]) * t ** 3)));
    }
  }
  c.push(pts.at(-1));
  const rad = (angle * Math.PI) / 180;
  const nib = [Math.cos(rad), -Math.sin(rad)];
  const L = [];
  const R = [];
  c.forEach((p, i) => {
    const q = c[Math.min(i + 1, c.length - 1)];
    const o = c[Math.max(i - 1, 0)];
    const len = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1;
    const n = [-(q[1] - o[1]) / len, (q[0] - o[0]) / len];
    const across = nib[0] * n[0] + nib[1] * n[1];
    const half = (width / 2) * Math.max(min, Math.abs(across)) * (across < 0 ? -1 : 1);
    // keep the two edges on their own sides so the outline never folds over itself
    const w = Math.abs(half);
    L.push([p[0] + n[0] * w, p[1] + n[1] * w]);
    R.push([p[0] - n[0] * w, p[1] - n[1] * w]);
  });
  const f = (p) => `${Math.round(p[0] * 10) / 10} ${Math.round(p[1] * 10) / 10}`;
  return {
    d: `M${L.map(f).join('L')}L${R.reverse().map(f).join('L')}Z`,
    line: `M${c.map(f).join('L')}`,
  };
}

let maskId = 0;
/** A ribbon of ink that can be drawn from its start to its end. */
function ribbon(cls, view, pts, width, angle) {
  const s = nibStroke(pts, width, angle);
  const id = `rb${maskId++}`;
  return `<svg class="ribbon ${cls}" viewBox="${view}" preserveAspectRatio="none" aria-hidden="true"><mask id="${id}" maskUnits="userSpaceOnUse" x="-999" y="-999" width="9999" height="9999"><path class="ribbon-run" pathLength="1" d="${s.line}" fill="none" stroke-linecap="round" stroke="#fff" stroke-width="${width * 1.5}" /></mask><path d="${s.d}" fill="currentColor" mask="url(#${id})" /></svg>`;
}

/** The surface of a pool of ink: slow uneven waves, as points 0..1 across and 0..1 down. */
function surface(seed, n = 72) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const x = i / n;
    const y =
      0.46 + 0.2 * Math.sin(x * 7.1 + seed) + 0.13 * Math.sin(x * 15.7 + seed * 2.3) + 0.08 * Math.sin(x * 31 + seed * 5.1);
    return [x, y];
  });
}

/** The top of a black scene, 1440 x 60. */
function pool(seed) {
  const pts = surface(seed).map(([x, y]) => `${(x * 1440).toFixed(0)} ${(y * 60).toFixed(1)}`);
  return `M0 60L${pts.join('L')}L1440 60Z`;
}

/** The same surface as a clip shape, so the ink also cuts whatever is written in it. */
function poolClip(seed) {
  return `polygon(${surface(seed).map(([x, y]) => `${(x * 100).toFixed(1)}% ${(y * 60).toFixed(1)}px`).join(',')},100% 100%,0 100%)`;
}

/**
 * Ink hanging from the bottom of a black scene over the white one below it.
 * `runs` are [x, length, width] of the drips, in a 1440 x 200 box.
 */
function drips(seed, runs, W = 1440) {
  const base = (x) => 16 + 7 * Math.sin((x / W) * 9 + seed) + 4 * Math.sin((x / W) * 23 + seed * 3);
  let d = `M0 -2V${base(0).toFixed(1)}`;
  let x = 0;
  for (const [cx, len, w] of runs) {
    const h = w / 2;
    const sh = w * 0.95; // how wide the ink gathers before it runs
    while (x + 9 < cx - h - sh) {
      x += 9;
      d += `L${x} ${base(x).toFixed(1)}`;
    }
    const l = cx - h - sh;
    const r = cx + h + sh;
    d += `L${l.toFixed(1)} ${base(l).toFixed(1)}C${(cx - h).toFixed(1)} ${(base(l) + 2).toFixed(1)} ${(cx - h * 0.8).toFixed(1)} ${(base(l) + sh * 0.7).toFixed(1)} ${(cx - h * 0.72).toFixed(1)} ${(base(l) + sh * 1.2).toFixed(1)}`;
    d += `L${(cx - h * 0.8).toFixed(1)} ${(len - h).toFixed(1)}C${(cx - h * 1.15).toFixed(1)} ${(len + h * 0.75).toFixed(1)} ${(cx + h * 1.15).toFixed(1)} ${(len + h * 0.75).toFixed(1)} ${(cx + h * 0.8).toFixed(1)} ${(len - h).toFixed(1)}`;
    d += `L${(cx + h * 0.72).toFixed(1)} ${(base(r) + sh * 1.2).toFixed(1)}C${(cx + h * 0.8).toFixed(1)} ${(base(r) + sh * 0.7).toFixed(1)} ${(cx + h).toFixed(1)} ${(base(r) + 2).toFixed(1)} ${r.toFixed(1)} ${base(r).toFixed(1)}`;
    x = r;
  }
  while (x < W) {
    x = Math.min(W, x + 9);
    d += `L${x} ${base(x).toFixed(1)}`;
  }
  return `${d}V-2Z`;
}

/** Where the site is published. Shared links and previews need the full address. */
export const SITE_URL = 'https://amir-al-razin.github.io/quran-scribed/';

/** The ridge the memory path follows, traced on the two hill pictures (1296 wide each); welcome/tools/hills.py prints it. */
const RIDGE = (() => {
  const a = [[-30, 520], [0, 519], [40, 513], [80, 506], [110, 513], [140, 526], [175, 539], [220, 544], [245, 556], [275, 573], [303, 583], [340, 576], [400, 556], [460, 546], [510, 531], [560, 527], [620, 532], [680, 546], [720, 551], [760, 564], [810, 580], [880, 587], [940, 595], [980, 607], [1010, 603], [1060, 596], [1100, 595], [1150, 594], [1215, 589], [1296, 594]];
  const b = [[1360, 598], [1440, 599], [1560, 599], [1680, 602], [1760, 606], [1840, 611], [1890, 610], [1960, 607], [2040, 608], [2110, 616]];
  return [...a, ...b];
})();

/**
 * Build-time plugin that fills welcome/index.html with verified Quran text, the
 * outlines of that text in the app's own font, translation, two mushaf pages and
 * the official brand mark. No Quran text is typed in the page source, and the
 * build stops if the outlines no longer belong to the text in public/data.
 */
export function welcomeDataPlugin(rootDir) {
  const read = (p) => readFileSync(resolve(rootDir, p), 'utf8');
  return {
    name: 'quran-scribe-welcome-data',
    async transformIndexHtml(html, ctx) {
      const normalized = (ctx.filename || ctx.path || '').replaceAll('\\', '/');
      if (!normalized.includes('welcome/index.html') && !normalized.endsWith('/welcome/')) {
        return html;
      }
      maskId = 0;

      const words = JSON.parse(read('public/data/ayahs/112.json'))[0]; // Al-Ikhlas 112:1
      const trans112 = JSON.parse(read('public/data/trans/en/112.json'));
      const pages = JSON.parse(read('public/data/pages-v1/601-604.json'));
      const surahs = JSON.parse(read('public/data/surahs.json'));
      const ayah = JSON.parse(read('welcome/ayah.json'));
      const shapes = JSON.parse(read('welcome/shapes.json'));
      const ayahText = words.map((w) => w.h).join(' ');
      if (ayah.map((w) => w.text).join(' ') !== ayahText) {
        throw new Error('welcome/ayah.json is not the ayah in public/data; run welcome/tools/ayah.py');
      }
      const appData = await import(pathToFileURL(resolve(rootDir, 'src/data/index.ts')).href);
      if (shapes.basmala.text !== appData.BASMALA_HAFS) {
        throw new Error('welcome/shapes.json is not the basmala in src/data; run welcome/tools/ayah.py');
      }
      const list = Array.isArray(surahs) ? surahs : surahs.surahs;
      const surah = list.find((s) => s.n === 112);

      const qMark = readSvgPath(resolve(rootDir, 'scripts/brand/final-q.svg'));
      const [qDot, qBowl] = qMark.match(/ d="([^"]+)"/)[1].split(/(?<=Z)(?=M)/);
      if (!qBowl) throw new Error('The logo no longer has a separate diamond.');

      // the vowel mark the checking scene finds missing: the last one of the last word
      const marksOf = (i) => (i === 3 ? ayah[i].marks.slice(0, -1) : ayah[i].marks);
      const defs = ayah
        .map((w, i) => {
          const bl = nibStroke([[60, 60], [w.adv * 0.35, 38], [w.adv * 0.7, 74], [w.adv - 40, 44]], 130, 62).d;
          return `<path id="w${i}b" d="${w.base}"/><path id="w${i}m" d="${marksOf(i).map((m) => m.d).join('')}"/>${i === 3 ? `<path id="w3x" d="${w.marks.at(-1).d}"/>` : ''}<path id="w${i}l" d="${bl}"/>`;
        })
        .join('');

      const layouts = { line: layoutAyah(ayah, 'line'), stack: layoutAyah(ayah, 'stack') };
      const ayahSvg = (name, cls = '', extra = '') => {
        const { view, pos } = layouts[name];
        const g = ayah
          .map(
            (_, i) =>
              `<g transform="translate(${pos[i].join(' ')})">${extra === 'lines' ? `<use class="bl bl${i}" href="#w${i}l"/>` : ''}<g class="w w${i}"><use href="#w${i}b"/><use class="m" href="#w${i}m"/>${i === 3 ? '<use class="m miss" href="#w3x"/>' : ''}</g>${extra === 'ring' && i === 3 ? '<circle class="ring" cx="489" cy="-1255" r="455"/>' : ''}</g>`
          )
          .join('');
        return `<svg class="ayah ayah-${name} ${cls}" viewBox="${view.join(' ')}" aria-hidden="true">${g}</svg>`;
      };
      const both = (cls, extra) => ayahSvg('line', cls, extra) + ayahSvg('stack', cls, extra);

      const shapeSvg = (s, cls, pad = 0) =>
        `<svg class="${cls}" viewBox="${s.box[0] - pad} ${s.box[1] - pad} ${s.box[2] + 2 * pad} ${s.box[3] + 2 * pad}" aria-hidden="true"><path d="${s.d}"/></svg>`;

      const mushafPage = (n) => {
        const page = pages.find((p) => p.page === n);
        const lines = page.lines
          .map((l) => {
            if (l.type === 'surah-header') return `<div class="mp-head">${shapeSvg(shapes.names[l.surah], 'mp-name')}</div>`;
            if (l.type === 'basmala') return `<div class="mp-bas">${shapeSvg(shapes.basmala, 'mp-basmala')}</div>`;
            const spans = [];
            for (const g of l.glyphs) {
              const ours = g.s === 112 && g.a === 1;
              const last = spans.at(-1);
              if (last && last.ours === ours) last.c.push(g.c);
              else spans.push({ ours, c: [g.c] });
            }
            return `<div class="mp-line${l.centered ? ' is-centered' : ''}">${spans
              .map((s) => s.c.map((c) => `<span${s.ours ? ' class="ours"' : ''}>${escHtml(c)}</span>`).join(''))
              .join('')}</div>`;
          })
          .join('');
        const names = page.lines.filter((l) => l.type === 'surah-header').map((l) => list.find((s) => s.n === l.surah).nameEn);
        return `<div class="mp mp-${n}" dir="rtl" role="img" aria-label="Page ${n} of the mushaf: ${escHtml(names.join(', '))}">${lines}</div>`;
      };

      const ridge = nibStroke(RIDGE, 27, 17, 0.17);
      const letters = shapes.letters
        .map((s, i) => `<span class="lt lt${i}">${shapeSvg(s, 'lt-svg')}</span>`)
        .join('');

      const data = { layouts, pen: ayah.map((w) => w.pen), marks: ayah.map((w) => w.marks) };

      const replacements = {
        __SITE_URL__: SITE_URL,
        __PAGE_URL__: `${SITE_URL}welcome/`,
        __DEFS__: defs,
        __AYAH_TEXT__: escHtml(ayahText),
        __AYAH_BOTH__: both(''),
        __AYAH_LINE__: ayahSvg('line'),
        __AYAH_STACK__: ayahSvg('stack'),
        __AYAH_BLANKS__: both('', 'lines'),
        __AYAH_RING__: both('', 'ring'),
        __TRANSLATION__: escHtml(cleanTranslation(trans112[0].text)),
        __SURAH_EN__: escHtml(surah.nameEn),
        __SURAH_MEANING__: escHtml(surah.meaningEn),
        __SURAH_NAME_SVG__: shapeSvg(shapes.names[112], 'surah-name'),
        __LETTERS__: letters,
        __PAGE_603__: mushafPage(603),
        __PAGE_604__: mushafPage(604),
        __RIDGE_D__: ridge.d,
        __RIDGE_LINE__: ridge.line,
        __POOL_A__: pool(1.3),
        __POOL_B__: pool(4.4),
        __POOL_C__: pool(2.6),
        __FLOOD_CLIP__: poolClip(0.7),
        __Q_BOWL__: `<path fill="currentColor" fill-rule="evenodd" d="${qBowl}"/>`,
        __Q_DOT__: `<path d="${qDot}"/>`,
        __BRAND_Q_SMALL_PATH__: readSvgPath(resolve(rootDir, 'scripts/brand/final-q-small.svg')),
        __WELCOME_DATA_JSON__: JSON.stringify(data).replace(/</g, '\\u003c'),
      };
      let out = html;
      for (const [token, value] of Object.entries(replacements)) out = out.replaceAll(token, () => value);
      // <ribbon class view width angle points> becomes a real nib stroke
      out = out.replace(
        /<x-ribbon class="([^"]*)" view="([^"]*)" width="([^"]*)" angle="([^"]*)" points="([^"]*)"><\/x-ribbon>/g,
        (_, cls, view, w, a, pts) => ribbon(cls, view, pts.trim().split(/\s+/).map((p) => p.split(',').map(Number)), +w, +a)
      );
      out = out.replace(
        /<x-drips seed="([^"]*)" wide="([^"]*)" phone="([^"]*)"><\/x-drips>/g,
        (_, seed, wideRuns, phoneRuns) => {
          const runs = (t) => t.split(/\s+/).map((r) => r.split(',').map(Number));
          const svg = (cls, W, r) =>
            `<svg class="drips ${cls}" viewBox="0 0 ${W} 200" preserveAspectRatio="none" aria-hidden="true"><path d="${drips(+seed, runs(r), W)}"/></svg>`;
          return svg('only-wide', 1440, wideRuns) + svg('only-phone', 393, phoneRuns);
        }
      );
      return out;
    },
  };
}
