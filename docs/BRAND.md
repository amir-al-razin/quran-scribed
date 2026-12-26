# Quran Scribe Brand Guide

The Quran Scribe mark is original work created for this app.

## The mark

The logo is **the scribe's Q**: a letter **Q** shaped from calligraphic reed pen (*qalam*) strokes, with its tail formed by the diamond dot left by the nib.

Two optical variants live in `scripts/brand/` as the single source of truth for every icon in the app:

- `scripts/brand/final-q.svg` - main mark, used above 32 px (install icons, splash, adaptive launcher icon).
- `scripts/brand/final-q-small.svg` - small-size mark with a wider gap between the bowl and the diamond tail, used at 32 px and below (header mark, favicon, notification icon).

Run `node scripts/generate-icons.mjs` to regenerate all web, PWA, React header mark, Android launcher, adaptive icon, monochrome, notification, and splash assets from these two files. Do not edit generated icon files directly.

## Wordmark

Next to the header mark, set **Quran Scribe** (two words, title case) in **Figtree 600** (SemiBold). Do not hyphenate it or add trailing punctuation.

## Clear space

Keep a minimum clear space equal to **half the width of the diamond dot** (roughly 12% of the mark width) on every side of the mark. Inside app tiles, the mark occupies **64%** of the tile width (white on `#111111`), optically centred so the diamond dot stays inside round, squircle, and rounded-square launcher masks.

## Smallest size

- UI / header / notification / favicon: **16 px** minimum, using `final-q-small.svg`.
- Marketing / splash / launcher: **48 px** minimum, using `final-q.svg`.

## Colours

- **App icon tile & splash**: `#ffffff` mark on `#111111` background.
- **Header mark**: single colour, always inheriting the theme's primary text colour (`currentColor`).
- **Favicon**: uses `prefers-color-scheme` so light browser bars show `#111111` and dark browser bars show `#ffffff`.
- **Android notification icon**: `#ffffff` mark on transparent background (`final-q-small.svg`).
- **Android monochrome icon**: `#ffffff` mark on transparent background (`final-q.svg`).

## What not to do

- Do not redraw, stretch, skew, rotate, or change the gap between the bowl and the diamond dot.
- Do not add gradients, drop shadows, outlines, boxes, or accent colour fills to the mark.
- Do not place the mark on busy or low-contrast backgrounds.
- Do not substitute the older page-with-lines icon anywhere in the app.
