import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { normalizePalette, type PaletteId } from '../db/index.ts';
import { validateSettingsObject } from '../learning/validation.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

const BANNED_TEAL_HEX = [
  '2ca4ab',
  '1f7b80',
  '19666a',
  '1b6d72',
  'ebf9fa',
  'b8e3e6',
  '3cb8bf',
  '248a90',
  '2b9da3',
  '62cfd5',
  '203134',
  '2e5b60',
  '258c91',
  'dceef0',
  '26a69a',
];

function collectFiles(target: string, exts?: Set<string>): string[] {
  if (!fs.existsSync(target)) return [];
  const stat = fs.statSync(target);
  if (stat.isFile()) return [target];
  const out: string[] = [];
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFiles(full, exts));
    } else if (!exts || exts.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

function parseHex(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

function extractVars(css: string, selectorHeader: string): Record<string, string> {
  const idx = css.indexOf(selectorHeader);
  if (idx === -1) throw new Error(`Missing CSS selector block: ${selectorHeader}`);
  const openBrace = css.indexOf('{', idx);
  const closeBrace = css.indexOf('}', openBrace);
  const body = css.slice(openBrace + 1, closeBrace);
  const vars: Record<string, string> = {};
  for (const match of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    vars[match[1]] = match[2].trim();
  }
  return vars;
}

describe('colour palettes', () => {
  it('contains no banned old teal colours in source, config, icons, or Android resources', () => {
    const files = [
      ...collectFiles(path.join(ROOT, 'src'), new Set(['.ts', '.tsx', '.css', '.html', '.svg'])),
      path.join(ROOT, 'index.html'),
      path.join(ROOT, 'vite.config.ts'),
      path.join(ROOT, 'public', 'favicon.svg'),
      ...collectFiles(path.join(ROOT, 'public', 'icons'), new Set(['.svg'])),
      ...collectFiles(path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'values'), new Set(['.xml'])),
      ...collectFiles(path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'drawable'), new Set(['.xml'])),
    ].filter((f) => !f.endsWith('palette.test.ts'));

    const violations: string[] = [];
    const tealRegex = new RegExp(`#?(?:${BANNED_TEAL_HEX.join('|')})\\b|rgba\\(\\s*44\\s*,\\s*164\\s*,\\s*171`, 'gi');
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      const hits = content.match(tealRegex);
      if (hits) {
        violations.push(`${path.relative(ROOT, file)}: ${[...new Set(hits)].join(', ')}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('meets WCAG AA contrast across all 6 palette and theme combinations', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'styles.css'), 'utf8');

    const inkLight = extractVars(css, ":root,\n[data-palette='ink'][data-theme='light']");
    const inkDark = extractVars(css, "[data-theme='dark'],\n[data-palette='ink'][data-theme='dark']");

    const combos: Array<{ name: string; vars: Record<string, string> }> = [
      { name: 'ink light', vars: inkLight },
      { name: 'ink dark', vars: inkDark },
      {
        name: 'lapis light',
        vars: { ...inkLight, ...extractVars(css, "[data-palette='lapis'],\n[data-palette='lapis'][data-theme='light']") },
      },
      {
        name: 'lapis dark',
        vars: { ...inkDark, ...extractVars(css, "[data-palette='lapis'][data-theme='dark']") },
      },
      {
        name: 'plum light',
        vars: { ...inkLight, ...extractVars(css, "[data-palette='plum'],\n[data-palette='plum'][data-theme='light']") },
      },
      {
        name: 'plum dark',
        vars: { ...inkDark, ...extractVars(css, "[data-palette='plum'][data-theme='dark']") },
      },
    ];

    for (const { name, vars } of combos) {
      // Primary & secondary text on bg >= 4.5:1
      expect(contrastRatio(vars['--text'], vars['--bg']), `${name} text/bg`).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(vars['--text-secondary'], vars['--bg']),
        `${name} text-secondary/bg`
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(vars['--text-muted'], vars['--bg']),
        `${name} text-muted/bg`
      ).toBeGreaterThanOrEqual(4.5);

      // Button label on accent-fill >= 4.5:1
      expect(
        contrastRatio(vars['--on-accent'], vars['--accent-fill']),
        `${name} on-accent/accent-fill`
      ).toBeGreaterThanOrEqual(4.5);

      // accent-deep text on bg and accent-tint >= 4.5:1
      expect(
        contrastRatio(vars['--accent-deep'], vars['--bg']),
        `${name} accent-deep/bg`
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(vars['--accent-deep'], vars['--accent-tint']),
        `${name} accent-deep/accent-tint`
      ).toBeGreaterThanOrEqual(4.5);

      // Semantic feedback >= 4.5:1
      expect(
        contrastRatio(vars['--correct-fg'], vars['--correct-bg']),
        `${name} correct`
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(vars['--close-fg'], vars['--close-bg']),
        `${name} close`
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(vars['--wrong-fg'], vars['--wrong-bg']),
        `${name} wrong`
      ).toBeGreaterThanOrEqual(4.5);

      // Meaningful selected/accent border vs bg and accent-tint >= 3:1
      expect(
        contrastRatio(vars['--accent'], vars['--bg']),
        `${name} accent border/bg`
      ).toBeGreaterThanOrEqual(3.0);
      expect(
        contrastRatio(vars['--accent'], vars['--accent-tint']),
        `${name} accent border/accent-tint`
      ).toBeGreaterThanOrEqual(3.0);
    }
  });

  it('defaults unknown/missing palettes to ink and accepts ink/lapis/plum', () => {
    expect(normalizePalette(undefined)).toBe('ink');
    expect(normalizePalette('teal')).toBe('ink');
    expect(normalizePalette('ink')).toBe('ink');
    expect(normalizePalette('lapis')).toBe('lapis');
    expect(normalizePalette('plum')).toBe('plum');

    const palettes: PaletteId[] = ['ink', 'lapis', 'plum'];
    for (const p of palettes) {
      expect(validateSettingsObject({ palette: p })).toEqual({ palette: p });
    }
    expect(() => validateSettingsObject({ palette: 'teal' })).toThrow();
    expect(validateSettingsObject({})).toEqual({});
  });
});
