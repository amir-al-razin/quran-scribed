// Writes src/learning/ayah-sizes.ts from public/data/ayahs: how many words and letters each ayah has.
// Run again when that data changes: node scripts/data/ayah-sizes.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
const words = [];
const letters = [];
for (let surah = 1; surah <= 114; surah += 1) {
  const ayahs = JSON.parse(readFileSync(new URL(`public/data/ayahs/${String(surah).padStart(3, '0')}.json`, root), 'utf8'));
  words.push(ayahs.map((a) => a.length).join(' '));
  letters.push(ayahs.map((a) => a.reduce((n, w) => n + (w.s.match(/\p{L}/gu)?.length ?? 0), 0)).join(' '));
}
const list = (name, doc, rows) => `/** ${doc} */\nexport const ${name}: readonly string[] = [\n${rows.map((r) => `  '${r}',`).join('\n')}\n];\n`;
writeFileSync(
  fileURLToPath(new URL('src/learning/ayah-sizes.ts', root)),
  `// Made by scripts/data/ayah-sizes.mjs. Do not edit. Numbers only, one row for each surah.\n\n` +
    list('AYAH_WORDS', 'Words of each ayah, as the app counts them.', words) +
    '\n' +
    list('AYAH_LETTERS', 'Letters of each ayah, without vowel marks.', letters),
);
