// Copies the vowel mark outlines from the mushaf font into src/ui/components/markShapes.ts,
// so the keys show the real signs at an exact place in every browser.
// Run after changing the font: npm i --no-save fontkit && node scripts/generate-mark-shapes.mjs
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const fontkit = await import(process.env.FONTKIT ? pathToFileURL(process.env.FONTKIT).href : 'fontkit');
const font = (fontkit.openSync ?? fontkit.default.openSync)(
  'public/fonts/quran/hafs/uthmanic_hafs/UthmanicHafs1Ver18.woff2'
);
const marks = {
  fatha: 0x64e, damma: 0x64f, kasra: 0x650, sukun: 0x652, shadda: 0x651,
  fathatan: 0x64b, dammatan: 0x64c, kasratan: 0x64d, 'dagger-alef': 0x670, madda: 0x653,
};
const rows = Object.entries(marks).map(([id, cp]) => {
  const g = font.glyphForCodePoint(cp);
  const b = g.bbox;
  const box = [b.minX, b.minY, b.maxX, b.maxY].map(Math.round).join(', ');
  return `  'M:${id}': { box: [${box}], d: '${g.path.toSVG()}' },`;
});
// A lone ya has no dots in this font, a joined one does: the pair below the line is copied from there.
const { d: yaDots } = font.layout('\u064a\u0628').glyphs
  .flatMap((g) => g.path.toSVG().split(/(?<=Z)/).map((d) => ({ d, isYa: g.codePoints.includes(0x64a) })))
  .filter(({ d, isYa }) => isYa && [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)(?=[A-Z]|$)/g)].every((m) => Number(m[2]) < 0))[0];
writeFileSync(
  'src/ui/components/markShapes.ts',
  `// Made by scripts/generate-mark-shapes.mjs from the UthmanicHafs font. Do not edit by hand.
/** Outline in font units (y up) and its [left, bottom, right, top]. */
export const MARK_SHAPES: Readonly<Record<string, { box: readonly [number, number, number, number]; d: string }>> = {
${rows.join('\n')}
};
/** The two dots of a joined ya, in font units (y up). */
export const YA_DOTS = '${yaDots}';
`
);
