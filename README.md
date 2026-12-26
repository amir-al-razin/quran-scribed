# Quran-scribed

Write Quran ayahs from memory on a calm digital *lawh* (writing tablet), check your writing honestly word by word, and return to each portion on a spaced schedule. Everything runs on your device and works offline after the first load.

## How to run it

Requires Node.js 24+ (tested with Node 24.22.2).

```bash
npm install
npm run dev
```

To build and test the production version:

```bash
npm run typecheck
npm test
npm run build
npm run preview
```

```bash
npm run check
```

(`npm run check` runs typecheck, all unit and data verification tests, production build, and Playwright end-to-end tests.)

## How to use it

1. **Choose a portion** on Home: search for a surah, tap it, and its ayah range opens in a sheet with **Practise** and **Joining drill** (which shows the end of the previous ayah as a cue). Surahs with due revision appear first.
2. **Practice top bar**: one slim bar holds Back, the ayah reference with range progress, Hint, and Options. Below it, **Letters**, **Handwriting** and **Paper photo** are always visible, and switching keeps your work. Options holds the marks level (**Letters only** or **Letters and marks**) and feedback style (**From memory** or **Guided**), and remembers the choice.
3. **Letters** (default): build each word from the letters that ayah needs, then press Space. Long ayahs are split into parts at word boundaries; a thin progress line near the ayah moves to the next part by itself when a part's words are finished, and Back or the arrow goes back. Check shows the whole ayah as running Arabic coloured by word, then only the words that were not correct with **You wrote**, **Correct** and a plain reason. Tap any word to change its mark.
4. **Handwriting**: write right to left on the ruled lines with a stylus or finger. Use **Pen**, **Erase**, **Undo**, **Line**, or **Clear** (with Undo). Unfinished work saves automatically. The first time you press **Check** in Handwriting it offers on-device automatic checking: one download of about 23 MB, then it works offline and strokes never leave the device. It marks a word **Correct** only when it is confident; every other word stays neutral and says **Please check** for you to tap. Paper photos always stay self-check. The download can be cancelled, retried, turned off, or removed in Settings.
5. **Paper photo**: choose or take a photo; the app detects and straightens the page locally, lets you adjust the four corners or keep the original, and cleans the image. Check compares your photo beside the expected words for self-check (tap a word to cycle Correct, Close, Wrong, Please check; **Rest are correct** fills the rest). Automatic checking is not used on paper photos.
6. **Rate step**: review the suggested rating (**Again**, **Hard**, **Good**, or **Easy** — Easy is never suggested) and pick one. Rating is unavailable while any word still says **Please check**. If a multi-ayah range has only one weak ayah, you can give it its own card.
7. **Mushaf**: browse all 604 pages (15-line Madani layout), with surah, juz and page in a quiet line, the app's own searchable surah picker, a cover-for-recall toggle, and weak words softly marked. Tap any word to practise its ayah.
8. **Progress**: view your last 14 days of revision and per-surah coverage (each ayah counted once even when ranges overlap).
9. **Settings**: switch colour theme (**Ink** default, **Lapis**, or **Plum**), light/dark/system theme, translation language (English by default, or Bangla), stylus-only vs finger + stylus, line height, longest revision gap, reminder time and `.ics` calendar file, device storage protection, JSON backup export/import (merge or replace), automatic handwriting check download/removal, and source credits.

## Offline use and reminders

After the first load, the service worker caches the app shell, fonts, Arabic text, English and Bangla translations, and all 604 mushaf pages so the app works offline with no network calls.

A closed web app cannot send notifications by itself. Download the `.ics` calendar file from **Settings** to get reliable daily offline reminders through your phone or computer calendar, or turn on open-tab alerts while the app stays open.

## Module status

- **Data (`src/data/index.ts`)**: Connected (real Tanzil Uthmani and Simple-Clean text, QuranEnc English and Bangla translations, 604-page Madani V1 layout and page fonts, self-hosted UthmanicHafs, Surah Names, Figtree and Noto Sans Bengali fonts).
- **Compare (`src/compare/index.ts`)**: Connected.
- **Recognition (`src/recognition/index.ts`)**: Connected on the web as a conservative on-device word recogniser (PP-OCRv5 Arabic ONNX + ONNX Runtime Web WASM, about 23 MB downloaded once on request and cached offline; no strokes leave the device). It marks **Correct** only for confidently matched words (3+ letters) and leaves every other word **Please check**; it never marks a word wrong or claims more than that. On the public stroke-calligraphy test set it confirmed only 16.8% of correct words at 0.70% false positives, and on clean finger-written word images 67.6% at 0.34% false positives, so real learner lines may often need tapping. Paper photos stay self-check. Unit tests cover scoring/segmentation and end-to-end browser tests use the real model, including download, cancellation, offline reuse and removal.
- **Learning (`src/learning/index.ts`)**: Connected (real FSRS-7 scheduler, rating suggestions, weak-ayah splitting, streak, 14-day stats, `.ics` calendar builder, validated backup export/import, `mutashabihat` look-alike lookup, and `diffWords`). No dev stubs remain.

## What was not tested

- Real phone hardware (touch latency, mobile browser chrome, soft keyboard, install-to-home-screen prompt).
- Real stylus hardware (active pen pressure curves, hardware tilt, real palm resting).
- Physical camera capture and lighting on handwritten paper photos (tested only with a synthetic canvas image upload).
- Safari on a real iPhone (only WebKit in Playwright) and Firefox.

## Sources and credits

The mushaf fonts, page layout data and parts of the design come from [Quran.com](https://quran.com) and its open repositories. The Quran text is from [Tanzil](https://tanzil.net) and the translations are from [QuranEnc](https://quranenc.com).

Full data, translation, layout, font, and look-alike ayah (`Waqar144/Quran_Mutashabihat_Data`, CC0-1.0) attributions are documented in [docs/SOURCES.md](docs/SOURCES.md) and shown inside **Settings -> Sources and credits**.

The handwriting recogniser uses the `PaddlePaddle/arabic_PP-OCRv5_mobile_rec_onnx` model (Apache-2.0, 7,998,947 bytes ONNX, SHA-256 `799113ebf267fbe742deb99eb36e8d42c9ddc5291ceacf92add41b4d52a59110`) and ONNX Runtime Web 1.31.1 (MIT), documented in `public/models/NOTICE.md`; both are shown in Settings credits. It was evaluated with Calliar online Arabic strokes (MIT) and `MuhammadWael/Arabic-words-dataset` (MIT); neither dataset is bundled.
