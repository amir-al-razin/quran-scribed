#!/usr/bin/env node
// Builds public/data/mutashabihat.json from the pinned CC0 Waqar144 dataset.
// Run: node scripts/mutashabihat/build.mjs
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SOURCE_FILE = resolve(ROOT, 'scripts/mutashabihat/source/mutashabiha_data.json');
const OUTPUT_FILE = resolve(ROOT, 'public/data/mutashabihat.json');
const TANZIL_FILE = resolve(ROOT, 'scripts/data/sources/tanzil-uthmani.txt');

// Pinned Waqar144/Quran_Mutashabihat_Data commit and its file checksum.
const PINNED_COMMIT = '7b259fc73669701695df1e9902215972255a18ee';
const PINNED_COMMITTED_AT = '2026-11-14T21:59:10+05:00';
const EXPECTED_SOURCE_SHA256 = 'cc8b33473db519c007cd26ce1d319b65e414cc6761a449696992be44fca50c97';

// Factual surah ayah counts (sum = 6236). Not Quran text.
const SURAH_AYAH_COUNTS = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98, 135,
  112, 78, 118, 64, 77, 227, 93, 88, 69, 60, 34, 30, 73, 54, 45, 83, 182, 88, 75, 85, 54, 53, 89,
  59, 37, 35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96, 29, 22, 24, 13, 14, 11, 11, 18, 12, 12, 30,
  52, 52, 44, 28, 28, 20, 56, 40, 31, 50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15,
  21, 11, 8, 8, 19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6,
];

const OFFSETS = [];
{
  let total = 0;
  for (let i = 0; i < SURAH_AYAH_COUNTS.length; i++) {
    OFFSETS[i] = total;
    total += SURAH_AYAH_COUNTS[i];
  }
  if (total !== 6236) throw new Error(`surah counts sum to ${total}, expected 6236`);
}

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

/** The dataset stores 0-based absolute ayah indices (0 = 1:1, 7 = 2:1, ...). */
function absoluteToRef(abs, where) {
  if (!Number.isInteger(abs) || abs < 0 || abs >= 6236) {
    throw new Error(`${where}: absolute ayah ${abs} is outside 0..6235`);
  }
  let surahIndex = 0;
  // 114 entries, linear scan is fine for a build script.
  for (let i = 0; i < OFFSETS.length; i++) {
    if (OFFSETS[i] <= abs) surahIndex = i;
    else break;
  }
  const ayah = abs - OFFSETS[surahIndex] + 1;
  if (ayah < 1 || ayah > SURAH_AYAH_COUNTS[surahIndex]) {
    throw new Error(`${where}: absolute ayah ${abs} mapped out of bounds`);
  }
  return { surah: surahIndex + 1, ayah };
}

function refKey(ref) {
  return `${ref.surah}:${ref.ayah}`;
}

function compareRef(a, b) {
  return a.surah - b.surah || a.ayah - b.ayah;
}

function build() {
  const raw = readFileSync(SOURCE_FILE);
  const sourceSha = sha256(raw);
  if (sourceSha !== EXPECTED_SOURCE_SHA256) {
    throw new Error(
      `Source checksum mismatch: expected ${EXPECTED_SOURCE_SHA256}, got ${sourceSha}. ` +
        'Refusing to build from an unpinned source.',
    );
  }
  const dataset = JSON.parse(raw.toString('utf8'));
  if (!dataset || typeof dataset !== 'object' || Array.isArray(dataset)) {
    throw new Error('Source dataset is not an object keyed by juz');
  }

  const adjacency = new Map(); // "surah:ayah" -> Map("surah:ayah" -> {surah,ayah,ctx})
  let entries = 0;
  let expandedRefs = 0;

  const add = (from, to, ctx, where) => {
    const key = refKey(from);
    const targetKey = refKey(to);
    if (key === targetKey) throw new Error(`${where}: self-pair ${key}`);
    let targets = adjacency.get(key);
    if (!targets) {
      targets = new Map();
      adjacency.set(key, targets);
    }
    const existing = targets.get(targetKey);
    if (existing) {
      if (ctx > existing.ctx) existing.ctx = ctx;
    } else {
      targets.set(targetKey, { surah: to.surah, ayah: to.ayah, ctx });
    }
    expandedRefs++;
  };

  for (const [juz, list] of Object.entries(dataset)) {
    if (!Array.isArray(list)) throw new Error(`Juz ${juz} is not an array`);
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      const where = `juz ${juz} entry ${i}`;
      if (!entry || typeof entry !== 'object') throw new Error(`${where}: not an object`);
      const ctx = entry.ctx === undefined ? 0 : entry.ctx;
      if (!Number.isInteger(ctx) || ctx < 0 || ctx > 2) {
        throw new Error(`${where}: invalid ctx ${ctx}`);
      }
      if (!entry.src || !Array.isArray(entry.muts)) throw new Error(`${where}: missing src/muts`);
      const srcList = Array.isArray(entry.src.ayah) ? entry.src.ayah : [entry.src.ayah];
      if (srcList.length === 0) throw new Error(`${where}: empty src`);
      const srcRefs = srcList.map((abs) => absoluteToRef(abs, `${where} src`));
      for (const mut of entry.muts) {
        if (!mut || typeof mut !== 'object') throw new Error(`${where}: bad mut`);
        const mutList = Array.isArray(mut.ayah) ? mut.ayah : [mut.ayah];
        if (mutList.length === 0) throw new Error(`${where}: empty mut`);
        const mutRefs = mutList.map((abs) => absoluteToRef(abs, `${where} mut`));
        for (const from of srcRefs) {
          for (const to of mutRefs) {
            add(from, to, ctx, where);
            add(to, from, ctx, where);
          }
        }
      }
      entries++;
    }
  }

  // Every converted reference must exist in the Tanzil source file if present.
  let tanzilRefs = null;
  if (existsSync(TANZIL_FILE)) {
    const rows = readFileSync(TANZIL_FILE, 'utf8')
      .split(/\r?\n/)
      .filter((line) => line && !line.startsWith('#'));
    tanzilRefs = new Set();
    for (const line of rows) {
      const [s, a] = line.split('|');
      tanzilRefs.add(`${Number(s)}:${Number(a)}`);
    }
    if (rows.length !== 6236 || tanzilRefs.size !== 6236) {
      throw new Error(`Tanzil source has ${rows.length} rows / ${tanzilRefs.size} refs, expected 6236`);
    }
    for (const [key, targets] of adjacency) {
      if (!tanzilRefs.has(key)) throw new Error(`Reference ${key} is not in the Tanzil source`);
      for (const targetKey of targets.keys()) {
        if (!tanzilRefs.has(targetKey)) {
          throw new Error(`Reference ${targetKey} (from ${key}) is not in the Tanzil source`);
        }
      }
    }
  }

  // Deterministic ordering: keys in mushaf order, targets in mushaf order.
  const keys = [...adjacency.keys()]
    .map((key) => {
      const [s, a] = key.split(':').map(Number);
      return { surah: s, ayah: a };
    })
    .sort(compareRef)
    .map(refKey);

  const ayahs = {};
  let pairCount = 0;
  for (const key of keys) {
    const targets = [...adjacency.get(key).values()].sort(compareRef);
    ayahs[key] = targets.map((target) => {
      const item = { surah: target.surah, ayah: target.ayah };
      if (target.ctx) item.ctx = target.ctx;
      return item;
    });
    pairCount += targets.length;
  }

  const output = {
    version: 1,
    source: {
      name: 'Waqar144/Quran_Mutashabihat_Data',
      url: 'https://github.com/Waqar144/Quran_Mutashabihat_Data',
      commit: PINNED_COMMIT,
      committedAt: PINNED_COMMITTED_AT,
      file: 'mutashabiha_data.json',
      sha256: EXPECTED_SOURCE_SHA256,
      license: 'CC0-1.0',
      licenseUrl: `https://github.com/Waqar144/Quran_Mutashabihat_Data/blob/${PINNED_COMMIT}/LICENSE`,
      numbering: '0-based absolute ayah index in source; converted to 1-based surah:ayah here',
    },
    ayahCount: 6236,
    sourceEntries: entries,
    pairCount,
    ayahs,
  };

  const text = JSON.stringify(output) + '\n';
  mkdirSync(dirname(OUTPUT_FILE), { recursive: true });
  writeFileSync(OUTPUT_FILE, text);
  const outputSha = sha256(Buffer.from(text));

  console.log(`source entries: ${entries}`);
  console.log(`expanded directed references: ${expandedRefs}`);
  console.log(`ayahs with look-alikes: ${keys.length}`);
  console.log(`directed pairs: ${pairCount}`);
  console.log(`output: ${OUTPUT_FILE}`);
  console.log(`output bytes: ${Buffer.byteLength(text)}`);
  console.log(`source sha256: ${EXPECTED_SOURCE_SHA256}`);
  console.log(`output sha256: ${outputSha}`);
}

build();
