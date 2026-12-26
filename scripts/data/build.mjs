#!/usr/bin/env node
/**
 * Repeatable data build script for Quran-scribed (plain Node 24, zero npm dependencies).
 * Verifies pinned source checksums in scripts/data/sources/ and emits split JSON under public/data/.
 */
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const SRC_DIR = path.join(__dirname, 'sources');
const OUT_DIR = path.join(ROOT, 'public/data');
const FONTS_V1_DIR = path.join(ROOT, 'public/fonts/quran/hafs/v1/woff2');
const PAGES_PER_CHUNK = 20;

const ARABIC_MARKS_RE = /[\u0610-\u061A\u0640\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF\u200C-\u200F\uFEFF]/g;
const STANDALONE_MARK_RE = /^[\u06D6-\u06ED\u0610-\u061A\u06DE\u06E9]+$/;

function pad3(n) {
  return String(n).padStart(3, '0');
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function verifyChecksums() {
  const checksumPath = path.join(SRC_DIR, 'checksums.sha256');
  const lines = fs.readFileSync(checksumPath, 'utf8').trim().split('\n');
  for (const line of lines) {
    const match = line.match(/^([0-9a-f]{64})\s+(.+)$/);
    if (!match) throw new Error(`Invalid checksum line: ${line}`);
    const [, expected, filename] = match;
    const actual = sha256File(path.join(SRC_DIR, filename));
    if (actual !== expected) {
      throw new Error(`Checksum mismatch for ${filename}: expected ${expected}, got ${actual}`);
    }
  }
  console.log(`Verified ${lines.length} source checksums.`);
}

function parseTanzilTxt(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const map = new Map();
  for (const rawLine of text.split(/\r?\n/)) {
    if (!rawLine || rawLine.startsWith('#')) continue;
    const idx1 = rawLine.indexOf('|');
    const idx2 = rawLine.indexOf('|', idx1 + 1);
    if (idx1 === -1 || idx2 === -1) continue;
    const surah = Number(rawLine.slice(0, idx1));
    const ayah = Number(rawLine.slice(idx1 + 1, idx2));
    const body = rawLine.slice(idx2 + 1);
    if (!map.has(surah)) map.set(surah, new Map());
    map.get(surah).set(ayah, body);
  }
  return map;
}

function parseTanzilMetaXml(filePath) {
  const xml = fs.readFileSync(filePath, 'utf8');
  const surahs = [];
  const suraRe = /<sura\s+([^>]+?)\/>/g;
  let m;
  while ((m = suraRe.exec(xml)) !== null) {
    const attrs = {};
    for (const am of m[1].matchAll(/(\w+)="([^"]*)"/g)) {
      attrs[am[1]] = am[2];
    }
    surahs.push({
      n: Number(attrs.index),
      ayahs: Number(attrs.ayas),
      nameAr: attrs.name,
      nameEn: attrs.tname,
      meaningEn: attrs.ename,
      place: attrs.type.toLowerCase() === 'medinan' ? 'madinah' : 'makkah',
    });
  }
  if (surahs.length !== 114) {
    throw new Error(`Expected 114 surahs in quran-data.xml, got ${surahs.length}`);
  }
  return surahs;
}

/**
 * Splits a Tanzil Uthmani ayah into display word tokens, attaching any standalone
 * pause/sajdah/rub marks to the preceding word (or following word if leading).
 * Joining the returned array with ' ' reproduces the exact input string.
 */
function tokenizeUthmaniAttachingMarks(text) {
  const raw = text.split(' ').filter((t) => t.length > 0);
  const out = [];
  let pendingPrefix = null;
  for (const tok of raw) {
    if (STANDALONE_MARK_RE.test(tok)) {
      if (out.length > 0) {
        out[out.length - 1] = `${out[out.length - 1]} ${tok}`;
      } else {
        pendingPrefix = pendingPrefix ? `${pendingPrefix} ${tok}` : tok;
      }
    } else if (pendingPrefix) {
      out.push(`${pendingPrefix} ${tok}`);
      pendingPrefix = null;
    } else {
      out.push(tok);
    }
  }
  if (pendingPrefix) {
    throw new Error(`Ayah contains only standalone marks: ${JSON.stringify(text)}`);
  }
  return out;
}

/** Aggressive normalization used ONLY to align tokens across script encodings. */
function normForAlign(s) {
  return s
    .replace(ARABIC_MARKS_RE, '')
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627') // alef variants -> alef
    .replace(/[\u0624]/g, '\u0648') // waw hamza -> waw
    .replace(/[\u0626\u0649]/g, '\u064A') // ya hamza, alef maqsura -> ya
    .replace(/\u0629/g, '\u0647') // ta marbuta -> ha
    .replace(/\u0621/g, '') // standalone hamza
    .replace(/\s+/g, '');
}

function editDistance(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev = new Uint16Array(n + 1);
  const curr = new Uint16Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    prev.set(curr);
  }
  return prev[n];
}

/**
 * Aligns Uthmani tokens U and Simple-Clean tokens S into WordUnit[] using DP.
 * Guarantees join(u, ' ') === join(U, ' ') and join(s, ' ') === join(S, ' ').
 */
function alignWordUnits(U, S) {
  if (U.length === S.length) {
    return U.map((u, i) => ({ u, s: S[i] }));
  }
  const m = U.length;
  const n = S.length;
  const Un = U.map(normForAlign);
  const Sn = S.map(normForAlign);

  const MAX_GROUP = 3;
  const INF = 1e9;
  const dp = Array.from({ length: m + 1 }, () => new Float64Array(n + 1).fill(INF));
  const back = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(null));
  dp[0][0] = 0;

  for (let i = 0; i <= m; i++) {
    for (let j = 0; j <= n; j++) {
      const base = dp[i][j];
      if (base >= INF) continue;
      for (let du = 1; du <= MAX_GROUP && i + du <= m; du++) {
        for (let ds = 1; ds <= MAX_GROUP && j + ds <= n; ds++) {
          if (du > 1 && ds > 1) continue; // only 1:1, k:1, or 1:k merges
          const ua = Un.slice(i, i + du).join('');
          const sa = Sn.slice(j, j + ds).join('');
          const dist = editDistance(ua, sa);
          const groupPenalty = (du - 1 + ds - 1) * 0.25;
          const cost = base + dist + groupPenalty;
          if (cost < dp[i + du][j + ds]) {
            dp[i + du][j + ds] = cost;
            back[i + du][j + ds] = [i, j];
          }
        }
      }
    }
  }

  if (dp[m][n] >= INF) {
    return [{ u: U.join(' '), s: S.join(' ') }];
  }

  const groups = [];
  let ci = m;
  let cj = n;
  while (ci > 0 || cj > 0) {
    const [pi, pj] = back[ci][cj];
    groups.push({
      u: U.slice(pi, ci).join(' '),
      s: S.slice(pj, cj).join(' '),
    });
    ci = pi;
    cj = pj;
  }
  groups.reverse();
  return groups;
}

function readQuranEncZip(zipName, tmpDir) {
  const zipPath = path.join(SRC_DIR, zipName);
  const subDir = path.join(tmpDir, path.basename(zipName, '.zip'));
  fs.mkdirSync(subDir, { recursive: true });
  execFileSync('unzip', ['-o', '-q', zipPath, '-d', subDir]);
  const dbFile = fs.readdirSync(subDir).find((f) => f.endsWith('.sqlite') || f.endsWith('.db'));
  if (!dbFile) throw new Error(`No SQLite DB found in ${zipName}`);
  const db = new DatabaseSync(path.join(subDir, dbFile), { readOnly: true });
  const rows = db.prepare('SELECT sura, aya, translation, footnotes FROM translations ORDER BY CAST(sura AS INTEGER), CAST(aya AS INTEGER)').all();
  db.close();
  const bySurah = new Map();
  for (const r of rows) {
    const s = Number(r.sura);
    const a = Number(r.aya);
    if (!bySurah.has(s)) bySurah.set(s, new Map());
    const entry = { text: String(r.translation ?? '') };
    const fn = r.footnotes == null ? '' : String(r.footnotes).trim();
    if (fn.length > 0) entry.footnotes = fn;
    bySurah.get(s).set(a, entry);
  }
  return bySurah;
}

function readQulV1Pages(tmpDir) {
  const zipPath = path.join(SRC_DIR, 'qpc-v1-15-lines.db.zip');
  const subDir = path.join(tmpDir, 'qpc-v1');
  fs.mkdirSync(subDir, { recursive: true });
  execFileSync('unzip', ['-o', '-q', zipPath, '-d', subDir]);
  const dbFile = fs.readdirSync(subDir).find((f) => f.endsWith('.db') || f.endsWith('.sqlite'));
  const db = new DatabaseSync(path.join(subDir, dbFile), { readOnly: true });
  const rows = db.prepare('SELECT page_number, line_number, line_type, is_centered, surah_number FROM pages ORDER BY page_number, line_number').all();
  db.close();
  const byPage = new Map();
  for (const r of rows) {
    const p = Number(r.page_number);
    if (!byPage.has(p)) byPage.set(p, []);
    byPage.get(p).push({
      line: Number(r.line_number),
      lineType: String(r.line_type),
      centered: Boolean(r.is_centered),
      surah: r.surah_number ? Number(r.surah_number) : undefined,
    });
  }
  return byPage;
}

function readQuranComV1Words() {
  const gz = fs.readFileSync(path.join(SRC_DIR, 'quran-com-v1-words.json.gz'));
  const parsed = JSON.parse(zlib.gunzipSync(gz).toString('utf8'));
  const map = new Map();
  for (const v of parsed.verses) {
    map.set(`${v.s}:${v.a}`, v.w.map(([type, code, h, page, line]) => ({
      type,
      code,
      h,
      page,
      line,
    })));
  }
  return map;
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data), 'utf8');
}

function main() {
  verifyChecksums();

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quran-scribed-build-'));
  try {
    const uthmaniMap = parseTanzilTxt(path.join(SRC_DIR, 'tanzil-uthmani.txt'));
    const simpleMap = parseTanzilTxt(path.join(SRC_DIR, 'tanzil-simple-clean.txt'));
    const simpleVowelledMap = parseTanzilTxt(path.join(SRC_DIR, 'tanzil-simple.txt'));
    const surahMetaRaw = parseTanzilMetaXml(path.join(SRC_DIR, 'quran-data.xml'));
    const sowarBn = JSON.parse(fs.readFileSync(path.join(SRC_DIR, 'quranenc-sowar-bn.json'), 'utf8'));
    const metaEn = JSON.parse(fs.readFileSync(path.join(SRC_DIR, 'quranenc-meta-en.json'), 'utf8'));
    const metaBn = JSON.parse(fs.readFileSync(path.join(SRC_DIR, 'quranenc-meta-bn.json'), 'utf8'));
    const enSaheehVer = metaEn.translations.find((t) => t.key === 'english_saheeh')?.version ?? 'unknown';
    const bnRwwadVer = metaBn.translations.find((t) => t.key === 'bengali_rwwad')?.version ?? 'unknown';
    const qcomWordsMap = readQuranComV1Words();
    const qulV1Pages = readQulV1Pages(tmpDir);

    const basmalaU = uthmaniMap.get(1).get(1);
    const basmalaS = simpleMap.get(1).get(1);
    const basmalaV = simpleVowelledMap.get(1).get(1);
    console.log(`BASMALA (from 1:1): ${basmalaU}`);

    // Clean only owned generated dirs (never touch public/data/mutashabihat.json).
    for (const sub of ['ayahs', 'trans', 'pages', 'pages-v1']) {
      fs.rmSync(path.join(OUT_DIR, sub), { recursive: true, force: true });
    }

    // 1. Build WordUnit[] per ayah with `u`, `s`, and `h` (text_qpc_hafs).
    //    Also track V1 mushaf glyph -> WordUnit index mappings explicitly.
    const allAyahUnits = new Map(); // "s:a" -> WordUnit[]
    const wordUnitSplits = []; // Explicit record of mushaf glyphs covering >1 WordUnit
    const v1GlyphsByPageLine = new Map(); // "page:line" -> V1MushafToken[]

    let totalAyahs = 0;
    let totalUnits = 0;
    let alignedDiffAyahs = 0;
    let v1WordTokens = 0;
    let v1EndTokens = 0;

    for (const meta of surahMetaRaw) {
      const s = meta.n;
      const surahAyahs = [];
      for (let a = 1; a <= meta.ayahs; a++) {
        const key = `${s}:${a}`;
        let uText = uthmaniMap.get(s)?.get(a);
        let sText = simpleMap.get(s)?.get(a);
        let vText = simpleVowelledMap.get(s)?.get(a);
        if (!uText || !sText || !vText) throw new Error(`Missing text for ${key}`);

        if (a === 1 && s !== 1 && s !== 9) {
          const uFirst4 = uText.split(' ').slice(0, 4).join(' ');
          if (normForAlign(uFirst4) !== normForAlign(basmalaU)) {
            throw new Error(`Expected prepended Uthmani basmala at ${key}, got: ${uText}`);
          }
          if (!sText.startsWith(`${basmalaS} `)) {
            throw new Error(`Expected prepended Simple basmala at ${key}, got: ${sText}`);
          }
          const vFirst4 = vText.split(' ').slice(0, 4).join(' ');
          if (normForAlign(vFirst4) !== normForAlign(basmalaV)) {
            throw new Error(`Expected prepended Simple-vowelled basmala at ${key}, got: ${vText}`);
          }
          uText = uText.slice(uFirst4.length + 1);
          sText = sText.slice(basmalaS.length + 1);
          vText = vText.slice(vFirst4.length + 1);
        }

        const uTokens = tokenizeUthmaniAttachingMarks(uText);
        const sTokens = sText.split(' ').filter((t) => t.length > 0);
        const vTokens = vText.split(' ').filter((t) => t.length > 0);
        if (sTokens.length !== vTokens.length) {
          throw new Error(`Token mismatch between Simple-Clean and Simple at ${key}: ${sTokens.length} vs ${vTokens.length}`);
        }
        if (uTokens.length !== sTokens.length) alignedDiffAyahs++;

        const units = alignWordUnits(uTokens, sTokens);
        let vCursor = 0;
        for (const unit of units) {
          const sCount = unit.s.split(' ').filter((t) => t.length > 0).length;
          unit.v = vTokens.slice(vCursor, vCursor + sCount).join(' ');
          vCursor += sCount;
        }
        if (vCursor !== vTokens.length) {
          throw new Error(`Incomplete Simple-vowelled token slice at ${key}: ${vCursor} vs ${vTokens.length}`);
        }

        // Hard invariant check during build
        if (units.map((w) => w.u).join(' ') !== uText) {
          throw new Error(`Uthmani roundtrip mismatch at ${key}`);
        }
        if (units.map((w) => w.s).join(' ') !== sText) {
          throw new Error(`Simple roundtrip mismatch at ${key}`);
        }
        if (units.map((w) => w.v).join(' ') !== vText) {
          throw new Error(`Simple-vowelled roundtrip mismatch at ${key}`);
        }

        // Attach text_qpc_hafs (`h`) and map V1 glyphs to WordUnit indices
        const qTokens = qcomWordsMap.get(key);
        if (!qTokens) throw new Error(`Missing Quran.com V1 tokens for ${key}`);
        const qWords = qTokens.filter((t) => t.type === 'word');
        const qEnd = qTokens.filter((t) => t.type === 'end');
        if (qEnd.length !== 1) throw new Error(`Expected 1 end marker at ${key}, got ${qEnd.length}`);

        let wi = 0;
        const wordToTokenMap = []; // per qWord -> array of unit indices
        for (let qi = 0; qi < qWords.length; qi++) {
          const qw = qWords[qi];
          const hParts = qw.h.split(' ').filter((p) => p.length > 0);
          if (qWords.length === units.length || hParts.length === 1) {
            units[wi].h = qw.h;
            wordToTokenMap.push([wi]);
            wi++;
          } else if (hParts.length > 1 && wi + hParts.length <= units.length) {
            const matchedIdx = [];
            for (const part of hParts) {
              units[wi].h = part;
              matchedIdx.push(wi);
              wi++;
            }
            wordUnitSplits.push({
              surah: s,
              ayah: a,
              qcomWordIndex: qi,
              qcomHafs: qw.h,
              codeV1: qw.code,
              page: qw.page,
              line: qw.line,
              wordIndices: matchedIdx,
              tanzilUnits: matchedIdx.map((idx) => units[idx].u),
            });
            wordToTokenMap.push(matchedIdx);
          } else {
            throw new Error(`Cannot cleanly align V1 word ${qi} (${qw.h}) at ${key} (units=${units.length}, qWords=${qWords.length})`);
          }
        }
        if (wi !== units.length) {
          throw new Error(`Incomplete V1 word alignment at ${key}: ${wi} vs ${units.length}`);
        }

        // Verify full-ayah soft equivalence between Tanzil Uthmani and text_qpc_hafs
        const uNorm = normForAlign(units.map((w) => w.u).join(' '));
        const hNorm = normForAlign(units.map((w) => w.h).join(' '));
        if (uNorm !== hNorm) {
          throw new Error(`Normalized letter mismatch between Tanzil and text_qpc_hafs at ${key}: "${uNorm}" vs "${hNorm}"`);
        }

        // Push every V1 glyph (words + end marker) to its exact (page, line)
        let qWordCursor = 0;
        for (const tok of qTokens) {
          const plKey = `${tok.page}:${tok.line}`;
          if (!v1GlyphsByPageLine.has(plKey)) v1GlyphsByPageLine.set(plKey, []);
          const arr = v1GlyphsByPageLine.get(plKey);
          if (tok.type === 'word') {
            const idxs = wordToTokenMap[qWordCursor++];
            const entry = {
              t: 'w',
              c: tok.code,
              h: tok.h,
              s,
              a,
              w: idxs[0],
            };
            if (idxs.length > 1) entry.ws = idxs;
            arr.push(entry);
            v1WordTokens++;
          } else {
            arr.push({
              t: 'e',
              c: tok.code,
              h: tok.h,
              s,
              a,
            });
            v1EndTokens++;
          }
        }

        surahAyahs.push(units);
        allAyahUnits.set(key, units);
        totalAyahs++;
        totalUnits += units.length;
      }
      writeJson(path.join(OUT_DIR, `ayahs/${pad3(s)}.json`), surahAyahs);
    }
    console.log(`Built ${totalAyahs} ayahs (${totalUnits} WordUnits; ${alignedDiffAyahs} Tanzil U/S diffs; ${wordUnitSplits.length} mushaf glyph splits).`);
    console.log(`Mapped V1 glyphs: ${v1WordTokens} word glyphs + ${v1EndTokens} ayah end markers = ${v1WordTokens + v1EndTokens} total.`);

    // 2. Build translations (en & bn).
    const enBySurah = readQuranEncZip('english_saheeh.zip', tmpDir);
    const bnBySurah = readQuranEncZip('bengali_rwwad.zip', tmpDir);
    for (const meta of surahMetaRaw) {
      const s = meta.n;
      const enArr = [];
      const bnArr = [];
      for (let a = 1; a <= meta.ayahs; a++) {
        const en = enBySurah.get(s)?.get(a);
        const bn = bnBySurah.get(s)?.get(a);
        if (!en?.text?.trim()) throw new Error(`Missing/empty English translation at ${s}:${a}`);
        if (!bn?.text?.trim()) throw new Error(`Missing/empty Bangla translation at ${s}:${a}`);
        enArr.push(en);
        bnArr.push(bn);
      }
      writeJson(path.join(OUT_DIR, `trans/en/${pad3(s)}.json`), enArr);
      writeJson(path.join(OUT_DIR, `trans/bn/${pad3(s)}.json`), bnArr);
    }
    console.log(`Built translations: english_saheeh v${enSaheehVer}, bengali_rwwad v${bnRwwadVer}.`);

    // 3. Build 604-page V1 Mushaf layout with real V1 glyph codes & ayah end markers.
    const v1PagesArray = [];
    const pageIndex = []; // [surah-1][ayah-1] = V1 start page
    const ayahStartPage = new Map();

    for (let p = 1; p <= 604; p++) {
      const qulLines = qulV1Pages.get(p);
      if (!qulLines) throw new Error(`Missing QUL V1 layout for page ${p}`);
      const lines = qulLines.map((ql) => {
        if (ql.lineType === 'surah_name') {
          return { line: ql.line, type: 'surah-header', surah: ql.surah, centered: true };
        }
        if (ql.lineType === 'basmallah') {
          return { line: ql.line, type: 'basmala', centered: true };
        }
        const glyphs = v1GlyphsByPageLine.get(`${p}:${ql.line}`) ?? [];
        if (glyphs.length === 0) {
          throw new Error(`Empty V1 text line at page ${p}, line ${ql.line}`);
        }
        for (const g of glyphs) {
          if (g.t === 'w' && g.w === 0) {
            const k = `${g.s}:${g.a}`;
            if (!ayahStartPage.has(k)) ayahStartPage.set(k, p);
          }
        }
        return { line: ql.line, type: 'text', centered: ql.centered, glyphs };
      });
      v1PagesArray.push({ page: p, lines });
    }

    for (let start = 1; start <= 604; start += PAGES_PER_CHUNK) {
      const end = Math.min(604, start + PAGES_PER_CHUNK - 1);
      writeJson(
        path.join(OUT_DIR, `pages-v1/${pad3(start)}-${pad3(end)}.json`),
        v1PagesArray.slice(start - 1, end),
      );
    }

    // 4. Keep legacy public/data/pages/ working (using QUL V1 layout + Tanzil text for consistency).
    const legacyPagesArray = [];
    for (let p = 1; p <= 604; p++) {
      const v1p = v1PagesArray[p - 1];
      const lines = v1p.lines.map((ln) => {
        if (ln.type !== 'text') return ln;
        const words = [];
        for (const g of ln.glyphs) {
          if (g.t !== 'w') continue;
          const units = allAyahUnits.get(`${g.s}:${g.a}`);
          const idxs = g.ws ?? [g.w];
          for (const wi of idxs) {
            const placement = { surah: g.s, ayah: g.a, wordIndex: wi, text: units[wi].u };
            if (wi === units.length - 1) placement.isAyahEnd = true;
            words.push(placement);
          }
        }
        return { line: ln.line, type: 'text', centered: ln.centered, words };
      });
      legacyPagesArray.push({ page: p, lines });
    }
    for (let start = 1; start <= 604; start += PAGES_PER_CHUNK) {
      const end = Math.min(604, start + PAGES_PER_CHUNK - 1);
      writeJson(
        path.join(OUT_DIR, `pages/${pad3(start)}-${pad3(end)}.json`),
        legacyPagesArray.slice(start - 1, end),
      );
    }

    // 5. Build surahs.json and page-index.json
    const surahsOut = [];
    for (const meta of surahMetaRaw) {
      const s = meta.n;
      const ayahPages = [];
      for (let a = 1; a <= meta.ayahs; a++) {
        const pg = ayahStartPage.get(`${s}:${a}`);
        if (!pg) throw new Error(`Missing V1 start page for ${s}:${a}`);
        ayahPages.push(pg);
      }
      pageIndex.push(ayahPages);
      surahsOut.push({
        n: meta.n,
        nameAr: meta.nameAr,
        nameEn: meta.nameEn,
        meaningEn: meta.meaningEn,
        nameBn: sowarBn[String(s)] ?? undefined,
        ayahs: meta.ayahs,
        place: meta.place,
        startPage: ayahPages[0],
      });
    }

    // 6. Build font-manifest.json with exact byte sizes for all 604 V1 page fonts
    const pageFontSizes = [];
    let totalV1FontBytes = 0;
    for (let p = 1; p <= 604; p++) {
      const f = path.join(FONTS_V1_DIR, `p${p}.woff2`);
      const sz = fs.statSync(f).size;
      pageFontSizes.push(sz);
      totalV1FontBytes += sz;
    }
    writeJson(path.join(OUT_DIR, 'font-manifest.json'), {
      commit: '4e2473e7fc659554f493234833f2466146a0c5b4',
      repo: 'https://github.com/quran/quran.com-frontend-next',
      pageCount: 604,
      totalBytes: totalV1FontBytes,
      pageSizes: pageFontSizes,
    });

    writeJson(path.join(OUT_DIR, 'surahs.json'), surahsOut);
    writeJson(path.join(OUT_DIR, 'page-index.json'), pageIndex);
    writeJson(path.join(OUT_DIR, 'manifest.json'), {
      basmala: basmalaU,
      basmalaHafs: 'بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ',
      surahs: 114,
      ayahs: totalAyahs,
      wordUnits: totalUnits,
      v1WordGlyphs: v1WordTokens,
      v1EndMarkers: v1EndTokens,
      pages: 604,
      pagesPerChunk: PAGES_PER_CHUNK,
      v1TotalFontBytes: totalV1FontBytes,
      wordUnitSplits,
      translations: {
        en: { key: 'english_saheeh', version: enSaheehVer, source: 'QuranEnc.com' },
        bn: { key: 'bengali_rwwad', version: bnRwwadVer, source: 'QuranEnc.com' },
      },
      sources: {
        uthmani: 'Tanzil Project Uthmani v1.1 (CC BY 3.0 verbatim)',
        simpleClean: 'Tanzil Project Simple-Clean v1.1 (CC BY 3.0 verbatim)',
        metadata: 'Tanzil Project quran-data.xml v1.0',
        v1Layout: 'QUL KFGQPC V1 layout (1405H print, MD5 08dfa14d1099bcd0591925309234fbdc)',
        v1GlyphsAndHafs: 'Quran.com API v4 (code_v1, text_qpc_hafs, v1_page, line_number)',
        fonts: 'quran/quran.com-frontend-next @ 4e2473e7fc659554f493234833f2466146a0c5b4 (UthmanicHafs1Ver18, sura_names, V1 p1..p604) + @fontsource-variable/figtree@6.0.0',
      },
    });
    console.log(`Total V1 font bytes: ${totalV1FontBytes} (${(totalV1FontBytes / 1048576).toFixed(2)} MiB). Done.`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
