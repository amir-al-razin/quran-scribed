import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readWoff2CodePoints } from './woff2-cmap.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const SRC_DIR = path.join(__dirname, 'sources');
const DATA_DIR = path.join(ROOT, 'public/data');
const FONTS_V1_DIR = path.join(ROOT, 'public/fonts/quran/hafs/v1/woff2');

const STANDALONE_MARK_RE = /^[\u06D6-\u06ED\u0610-\u061A\u06DE\u06E9]+$/;
const ARABIC_MARKS_RE = /[\u0610-\u061A\u0640\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF\u200C-\u200F\uFEFF]/g;

function pad3(n) {
  return String(n).padStart(3, '0');
}

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, rel), 'utf8'));
}

function parseTanzil(filename) {
  const text = fs.readFileSync(path.join(SRC_DIR, filename), 'utf8');
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const i1 = line.indexOf('|');
    const i2 = line.indexOf('|', i1 + 1);
    const s = Number(line.slice(0, i1));
    const a = Number(line.slice(i1 + 1, i2));
    map.set(`${s}:${a}`, line.slice(i2 + 1));
  }
  return map;
}

function normMarks(s) {
  return s.replace(ARABIC_MARKS_RE, '').replace(/\u0671/g, '\u0627');
}

function normLettersSoft(s) {
  return s
    .replace(ARABIC_MARKS_RE, '')
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
    .replace(/[\u0624]/g, '\u0648')
    .replace(/[\u0626\u0649]/g, '\u064A')
    .replace(/\u0629/g, '\u0647')
    .replace(/\u0621/g, '')
    .replace(/\s+/g, '');
}

test('source checksums match pinned manifest', () => {
  const lines = fs.readFileSync(path.join(SRC_DIR, 'checksums.sha256'), 'utf8').trim().split('\n');
  assert.ok(lines.length >= 11);
  for (const line of lines) {
    const [, expected, filename] = line.match(/^([0-9a-f]{64})\s+(.+)$/);
    const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(SRC_DIR, filename))).digest('hex');
    assert.equal(actual, expected, `checksum mismatch for ${filename}`);
  }
});

test('all bundled font checksums match pinned scripts/data/fonts.sha256', () => {
  const lines = fs.readFileSync(path.join(__dirname, 'fonts.sha256'), 'utf8').trim().split('\n');
  assert.ok(lines.length >= 607, `expected >= 607 fonts, got ${lines.length}`);
  for (const line of lines) {
    const [, expected, relPath] = line.match(/^([0-9a-f]{64})\s+(.+)$/);
    const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, relPath))).digest('hex');
    assert.equal(actual, expected, `font checksum mismatch for ${relPath}`);
  }
});

test('surahs.json has 114 surahs totaling 6236 ayahs with metadata', () => {
  const surahs = readJson('surahs.json');
  assert.equal(surahs.length, 114);
  const total = surahs.reduce((acc, s) => acc + s.ayahs, 0);
  assert.equal(total, 6236);
  for (let i = 0; i < 114; i++) {
    const s = surahs[i];
    assert.equal(s.n, i + 1);
    assert.ok(s.nameAr.length > 0);
    assert.ok(s.nameEn.length > 0);
    assert.ok(s.meaningEn.length > 0);
    assert.ok(s.nameBn && s.nameBn.length > 0, `missing nameBn for surah ${s.n}`);
    assert.ok(s.place === 'makkah' || s.place === 'madinah');
    assert.ok(s.startPage >= 1 && s.startPage <= 604);
  }
});

test('all 6236 ayahs reproduce verbatim Tanzil Uthmani and Simple-Clean and match text_qpc_hafs letters', () => {
  const manifest = readJson('manifest.json');
  const surahs = readJson('surahs.json');
  const uth = parseTanzil('tanzil-uthmani.txt');
  const simp = parseTanzil('tanzil-simple-clean.txt');
  const simpV = parseTanzil('tanzil-simple.txt');
  const basmalaU = uth.get('1:1');
  const basmalaS = simp.get('1:1');
  const basmalaV = simpV.get('1:1');
  assert.equal(manifest.basmala, basmalaU);
  assert.equal(uth.size, 6236);
  assert.equal(simp.size, 6236);
  assert.equal(simpV.size, 6236);

  let ayahCount = 0;
  let unitCount = 0;
  let markAttachedCount = 0;
  for (const sMeta of surahs) {
    const arr = readJson(`ayahs/${pad3(sMeta.n)}.json`);
    assert.equal(arr.length, sMeta.ayahs);
    for (let a = 1; a <= sMeta.ayahs; a++) {
      const units = arr[a - 1];
      assert.ok(Array.isArray(units) && units.length > 0, `empty ayah ${sMeta.n}:${a}`);

      let expectedU = uth.get(`${sMeta.n}:${a}`);
      let expectedS = simp.get(`${sMeta.n}:${a}`);
      let expectedV = simpV.get(`${sMeta.n}:${a}`);
      if (a === 1 && sMeta.n !== 1 && sMeta.n !== 9) {
        const uFirst4 = expectedU.split(' ').slice(0, 4).join(' ');
        const vFirst4 = expectedV.split(' ').slice(0, 4).join(' ');
        assert.equal(normMarks(uFirst4), normMarks(basmalaU), `bad basmala at ${sMeta.n}:1`);
        assert.equal(normMarks(vFirst4), normMarks(basmalaV), `bad simple-vowelled basmala at ${sMeta.n}:1`);
        expectedU = expectedU.slice(uFirst4.length + 1);
        expectedS = expectedS.slice(basmalaS.length + 1);
        expectedV = expectedV.slice(vFirst4.length + 1);
      }

      for (const w of units) {
        assert.equal(typeof w.u, 'string');
        assert.equal(typeof w.s, 'string');
        assert.equal(typeof w.v, 'string');
        assert.equal(typeof w.h, 'string');
        assert.ok(w.u.length > 0 && w.u === w.u.trim(), `invalid u at ${sMeta.n}:${a}`);
        assert.ok(w.s.length > 0 && w.s === w.s.trim(), `invalid s at ${sMeta.n}:${a}`);
        assert.ok(w.v.length > 0 && w.v === w.v.trim(), `invalid v at ${sMeta.n}:${a}`);
        assert.ok(w.h.length > 0 && w.h === w.h.trim(), `invalid h at ${sMeta.n}:${a}`);
        assert.equal(STANDALONE_MARK_RE.test(w.u), false, `mark-only word at ${sMeta.n}:${a}: ${w.u}`);
        if (/[\u06D6-\u06DC\u06DE\u06E9]/.test(w.u)) markAttachedCount++;
        unitCount++;
      }

      assert.equal(units.map((w) => w.u).join(' '), expectedU, `Uthmani mismatch at ${sMeta.n}:${a}`);
      assert.equal(units.map((w) => w.s).join(' '), expectedS, `Simple mismatch at ${sMeta.n}:${a}`);
      assert.equal(units.map((w) => w.v).join(' '), expectedV, `Simple-vowelled mismatch at ${sMeta.n}:${a}`);
      assert.equal(
        normLettersSoft(units.map((w) => w.u).join(' ')),
        normLettersSoft(units.map((w) => w.h).join(' ')),
        `text_qpc_hafs letter mismatch at ${sMeta.n}:${a}`,
      );
      ayahCount++;
    }
  }
  assert.equal(ayahCount, 6236);
  assert.equal(unitCount, manifest.wordUnits);
  assert.ok(markAttachedCount > 1000, `expected attached pause/sajdah/rub marks, got ${markAttachedCount}`);
});

test('all 6236 English and Bangla translations exist, are non-empty, and keep footnotes separate', () => {
  const surahs = readJson('surahs.json');
  let enFootnotes = 0;
  let bnFootnotes = 0;
  for (const sMeta of surahs) {
    for (const lang of ['en', 'bn']) {
      const rows = readJson(`trans/${lang}/${pad3(sMeta.n)}.json`);
      assert.equal(rows.length, sMeta.ayahs, `${lang} count mismatch in surah ${sMeta.n}`);
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        assert.ok(typeof r.text === 'string' && r.text.trim().length > 0, `empty ${lang} at ${sMeta.n}:${i + 1}`);
        if (r.footnotes !== undefined) {
          assert.ok(typeof r.footnotes === 'string' && r.footnotes.trim().length > 0);
          if (lang === 'en') enFootnotes++;
          else bnFootnotes++;
        }
      }
    }
  }
  assert.ok(enFootnotes > 0 && bnFootnotes > 0, `expected footnotes: en=${enFootnotes}, bn=${bnFootnotes}`);
});

test('legacy pages/ place all 77433 WordUnits on one line in strict order', () => {
  const surahs = readJson('surahs.json');
  const pageIndex = readJson('page-index.json');
  const allPages = [];
  for (let start = 1; start <= 604; start += 20) {
    const end = Math.min(604, start + 19);
    allPages.push(...readJson(`pages/${pad3(start)}-${pad3(end)}.json`));
  }
  assert.equal(allPages.length, 604);

  let headerCount = 0;
  let basmalaCount = 0;
  let emptyTextLines = 0;
  const placedOrder = [];
  const startPageSeen = new Map();

  for (let i = 0; i < 604; i++) {
    const pg = allPages[i];
    assert.equal(pg.page, i + 1);
    assert.ok(pg.lines.length >= 1 && pg.lines.length <= 15);
    for (const ln of pg.lines) {
      if (ln.type === 'surah-header') headerCount++;
      else if (ln.type === 'basmala') basmalaCount++;
      else if (ln.type === 'text') {
        if (ln.words.length === 0) emptyTextLines++;
        for (const w of ln.words) {
          placedOrder.push(`${w.surah}:${w.ayah}:${w.wordIndex}`);
          const k = `${w.surah}:${w.ayah}`;
          if (!startPageSeen.has(k)) startPageSeen.set(k, pg.page);
        }
      }
    }
  }

  assert.equal(headerCount, 114);
  assert.equal(basmalaCount, 112);
  assert.equal(emptyTextLines, 0);

  const expectedOrder = [];
  for (const sMeta of surahs) {
    const arr = readJson(`ayahs/${pad3(sMeta.n)}.json`);
    for (let a = 1; a <= sMeta.ayahs; a++) {
      assert.equal(pageIndex[sMeta.n - 1][a - 1], startPageSeen.get(`${sMeta.n}:${a}`));
      for (let wi = 0; wi < arr[a - 1].length; wi++) {
        expectedOrder.push(`${sMeta.n}:${a}:${wi}`);
      }
    }
  }
  assert.deepEqual(placedOrder, expectedOrder);
});

test('all 604 V1 mushaf pages have every glyph present in its page font cmap, one line per word, in order', () => {
  const manifest = readJson('manifest.json');
  const fontManifest = readJson('font-manifest.json');
  const surahs = readJson('surahs.json');

  assert.equal(fontManifest.pageCount, 604);
  assert.equal(fontManifest.pageSizes.length, 604);
  let sumBytes = 0;
  for (let p = 1; p <= 604; p++) {
    const sz = fs.statSync(path.join(FONTS_V1_DIR, `p${p}.woff2`)).size;
    assert.equal(fontManifest.pageSizes[p - 1], sz, `font-manifest size mismatch on page ${p}`);
    sumBytes += sz;
  }
  assert.equal(fontManifest.totalBytes, sumBytes);

  const allPages = [];
  for (let start = 1; start <= 604; start += 20) {
    const end = Math.min(604, start + 19);
    allPages.push(...readJson(`pages-v1/${pad3(start)}-${pad3(end)}.json`));
  }
  assert.equal(allPages.length, 604);

  let headerCount = 0;
  let basmalaCount = 0;
  let emptyTextLines = 0;
  let wordGlyphs = 0;
  let endMarkers = 0;
  let splitCount = 0;
  const placedOrder = [];
  const missingGlyphs = [];

  for (let i = 0; i < 604; i++) {
    const pg = allPages[i];
    const pageNum = i + 1;
    assert.equal(pg.page, pageNum);
    assert.ok(pg.lines.length >= 1 && pg.lines.length <= 15);

    const fontBuf = fs.readFileSync(path.join(FONTS_V1_DIR, `p${pageNum}.woff2`));
    const cmap = readWoff2CodePoints(fontBuf);

    for (const ln of pg.lines) {
      if (ln.type === 'surah-header') headerCount++;
      else if (ln.type === 'basmala') basmalaCount++;
      else if (ln.type === 'text') {
        if (ln.glyphs.length === 0) emptyTextLines++;
        for (const g of ln.glyphs) {
          assert.ok(typeof g.c === 'string' && g.c.length > 0, `empty glyph code on p${pageNum}:l${ln.line}`);
          for (const ch of g.c) {
            const cp = ch.codePointAt(0);
            if (!cmap.has(cp)) {
              missingGlyphs.push({ page: pageNum, line: ln.line, s: g.s, a: g.a, cp: `U+${cp.toString(16).toUpperCase()}`, h: g.h });
            }
          }
          if (g.t === 'w') {
            wordGlyphs++;
            const idxs = g.ws ?? [g.w];
            if (idxs.length > 1) splitCount++;
            for (const wi of idxs) {
              placedOrder.push(`${g.s}:${g.a}:${wi}`);
            }
          } else if (g.t === 'e') {
            endMarkers++;
          } else {
            assert.fail(`Unknown glyph type: ${g.t}`);
          }
        }
      }
    }
  }

  assert.equal(missingGlyphs.length, 0, `Missing glyphs in page fonts: ${JSON.stringify(missingGlyphs.slice(0, 10))}`);
  assert.equal(headerCount, 114);
  assert.equal(basmalaCount, 112);
  assert.equal(emptyTextLines, 0);
  assert.equal(wordGlyphs, 77429);
  assert.equal(endMarkers, 6236);
  assert.equal(splitCount, 4);
  assert.equal(manifest.wordUnitSplits.length, 4);

  const expectedOrder = [];
  for (const sMeta of surahs) {
    const arr = readJson(`ayahs/${pad3(sMeta.n)}.json`);
    for (let a = 1; a <= sMeta.ayahs; a++) {
      for (let wi = 0; wi < arr[a - 1].length; wi++) {
        expectedOrder.push(`${sMeta.n}:${a}:${wi}`);
      }
    }
  }
  assert.equal(placedOrder.length, 77433);
  assert.deepEqual(placedOrder, expectedOrder);
});
