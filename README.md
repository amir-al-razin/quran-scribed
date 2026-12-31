# Quran Scribe

Write Quran ayahs from memory on a calm digital *lawh* (writing tablet), check your writing honestly word by word, and return to each portion on a spaced schedule. Everything runs on your device and works offline after the first load, except listening to a recitation and the meanings of single words, which need internet.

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

1. **Home** is about today: what is due, then what comes next. **Choose another surah** opens the searchable list of all surahs. Tap one and its ayah range opens in a sheet with **Practise** and **Joining drill** (which shows the end of the previous ayah as a cue). Work is called **Unfinished** only when you did something, such as writing a letter or hiding words. Looking at an ayah leaves nothing behind.
2. **Daily plan** (optional): choose what to memorise (Juz 'Amma, a surah or a range) and how many new ayahs a day. Home then shows **Today**: revision first, then the next new ayahs, with one button that goes through them. Small marks show how far the new ayahs of the day are. An ayah counts when you have written it, not when you have only read it or put its words in order. You can leave at any moment: what is written is saved, Home says what is left ("Ayah 3 is left to write"), and it comes before anything newer. An ayah written with too many mistakes is done for the day and comes back soon. Missed days never pile up, and when a lot of revision is due the app suggests revision only. **Minutes of revision a day** is your own choice, any number or no limit: the revision most likely to be forgotten comes first and as much as fits your time, the rest waits for another day, and new ayahs slow down gently as revision fills the time. How long an ayah takes comes from your own writing, measured only on this device. One line says about how much revision your choice brings after a month. Well known neighbouring ayahs that come back around the same time are revised together. Change, pause or end the plan from Home or Settings; your progress stays.
3. **Read first**: an ayah you have not practised before is shown so you can read it. **Hide words** hides some of its words, then more, then all; tap a blank for the meaning of that word, and once more to see the word for a moment. Tap any other word for its meaning. Very long ayahs are hidden part by part. **Write** goes straight to writing at any time. None of this is scored, and none of it makes an ayah learned: only writing it from memory does. Choose **I know them already** when picking a portion to skip the reading. A revision starts at the writing, with no reading, hiding or ordering first. **Read** in the top bar shows the ayah again and counts as a hint. **Hint** gives the meaning of the next word first and the word itself with the next press; both together count as one hint.
4. **Practice top bar**: one slim bar holds Back, the name of the surah and its ayahs with range progress, Hint, and Options. Below it, **Letters**, **Handwriting** and **Paper photo** are visible while you write one ayah, and switching keeps your work. Options holds the marks level (**Letters only** or **Letters and marks**) and feedback style (**From memory** or **Guided**), and remembers the choice.
5. **Letters** (default): build each word from the letters that ayah needs, then press Space. Long ayahs are split into parts at word boundaries; a thin progress line near the ayah moves to the next part by itself when a part's words are finished, and Back or the arrow goes back. Check shows the whole ayah as running Arabic coloured by word, then only the words that were not correct with **You wrote**, **Correct** and a plain reason. Tap any word to change its mark. If letters are slow for you, tap **Put the words in order** at a new ayah (also in Options, and offered after hiding): the ayah's words come mixed, a few at a time, and you tap them in order. This is a step towards writing. The ayah shows as **started**, and stays in Today until you have written it.
   - **Several ayahs together**: new ayahs are learned one at a time. Once every ayah of a portion is learned, its revision is written straight through with one Check at the end, so the step from one ayah to the next is practised too. A longer portion is split into groups of at most 5 ayahs and 40 words. Checking finds which ayah each word belongs to, so an ayah left out or written twice does not make the rest wrong, and every ayah gets its own result. After the last new ayah of a portion, **Write them together** offers this once. **One by one** (also in Options) checks after each ayah instead. Handwriting and paper photos are always one by one.
   - **Practise missed words**: after a Check, the ayah shows with only its missed words blank, and you write those with the letters. One missed again comes back once more at the end. At most 10 words. Nothing here is counted, and the result stays as it was.
6. **Handwriting**: write right to left on the ruled lines with a stylus or finger. Use **Pen**, **Erase**, **Undo**, **Line**, or **Clear** (with Undo). Unfinished work saves automatically. The first time you press **Check** in Handwriting it offers on-device automatic checking: one download of about 23 MB, then it works offline and strokes never leave the device. It marks a word **Correct** only when it is confident; every other word stays neutral for you to tap. Paper photos always stay self-check. The download can be cancelled, retried, turned off, or removed in Settings.
7. **Paper photo**: choose or take a photo; the app detects and straightens the page locally, lets you adjust the four corners or keep the original, and cleans the image. Check compares your photo beside the expected words for self-check (tap a word to cycle Correct, Close, Wrong, Please check; **Rest are correct** fills the rest). Automatic checking is not used on paper photos.
8. **When it comes back**: the last result says it in one line, for example "Ayahs 1-3 learned. Comes back in 3 days". The app works this out from the first Check of each ayah, because the answer is shown after it, and from hints, looks at the ayah and how you answered. Mistakes bring a portion back within three days. **Change** lets you pick another time, or discard the practice. Each ayah is saved as soon as it is written and checked, so nothing is lost if you stop halfway; only written ayahs come back for revision, and when you finish the portion the parts come back as one where that makes nothing wait longer. One weak ayah in a portion brings the portion back the next day but does not send the others back to the start; that happens only when more than half of its ayahs need another try. If one or two ayahs were clearly harder than the rest, you can add them to revision on their own.
9. **Mushaf**: read all 604 pages (15-line Madani layout). Swipe right for the next page, as in a printed mushaf; on a computer use the arrow keys or buttons. The buttons go away while you read and come back with a tap on an empty place, while surah, juz and page stay in one quiet line. **Go to** finds a surah, a page or a juz, **Hide** covers the page for recall, and weak words are softly marked. Tap any word for its meaning, to listen from its ayah or to practise it.
10. **Progress**: a map of the whole Quran, one square for each surah, filled by the share of its ayahs you have learned (each ayah counted once even when ranges overlap). A dashed edge is started: a step was done, or it was written with too many mistakes. Striped is learned: written from memory well enough. Solid is strong, which means the ayah now rests two weeks or more between revisions. Tap a surah to see its ayahs, practise the next ones, or remove a portion from revision. Tap any ayah there to see its text, how often you wrote it and when it comes back, and to practise just that one. Above the map, one line says how many ayahs were still remembered after about a week or longer, and one after about a month or longer: written again after such a gap, at the first try, without a hint or a look, and with at most one word in ten wrong. Each line needs five such ayahs first. Written well by itself, its portion keeps its date; written badly, the portion comes back by tomorrow. At the end, **Your time with the Quran** shows how many times ayahs were written, repeats included, and the active time in practice, for all time or this week, with ayah 10:58 below it. Time is counted only while practice is open and you are there (pauses over two minutes and the background are left out, a recitation counts while it plays), by day and only on this device, and never made up for the days before it was counted.
11. **Settings** first shows what people change often: the daily plan, daily reminder, reciter and listening, translation language (English by default, or Bangla), light or dark, and colour (**Ink** by default, **Lapis** or **Plum**). **More** holds the backup, use without internet, installing the app, writing and handwriting choices, the longest wait before a revision, help, privacy, reporting a problem, and credits.

## Listening

**Listen** plays the ayah while you read it and after a check, with repeat (1, 3, 5 or until stopped), normal or slower speed, and four reciters. In the mushaf, tap a word and choose **Listen** to play from that ayah onwards. The page follows the sound until you stop it, and you can turn pages by hand meanwhile. While you write from memory there is no play button; **Read** shows and plays the ayah again and counts as a hint.

The recordings are not part of the app. Pressing Play fetches them from Quran.com's audio servers (Quran Foundation), which see your internet address as any website does. Nothing about you is sent, and nothing is fetched before you press Play. A played recording is kept for up to six days for replay and then deleted.

## Word meanings

The meaning of a single word comes from Quran.com (Quran Foundation), in English or Bangla, and is shown as received. It is only part of what the ayah says, so the full translation stays beside it. Meanings are not part of the app or this repository: opening an ayah to practise, or tapping a word in the mushaf, fetches those of its surah. They stay on the device for less than a week. Without them everything else works as before. See [docs/SOURCES.md](docs/SOURCES.md).

## Offline use and reminders

After the first load, the service worker caches the app shell, fonts, Arabic text, English and Bangla translations, and all 604 mushaf pages so the app works offline with no network calls. Only listening needs internet, and word meanings the first time.

The Android app sends a daily reminder by itself. A closed web app cannot, so on the web **Settings** offers a reminder for your phone or computer calendar (an `.ics` file). Under **More** you can also be notified while the app is open.

## How handwriting is checked

On-device word recognition (PP-OCRv5 Arabic ONNX with ONNX Runtime Web, about 23 MB downloaded once on request). It marks a word **Correct** only when it is confident and leaves every other word for you to mark; it never marks a word wrong. On a public calligraphic stroke test set it confirmed 16.8% of correct words at 0.70% false positives, and on clean finger-written words 67.6% at 0.34%. Those sets (ARBML/Calliar and MuhammadWael/Arabic-words-dataset, both MIT) were used for measuring only and are not included. Paper photos are always marked by you.

## Not yet tested on real hardware

Stylus pressure and palm rejection, photographing real handwritten pages in poor light, and Safari on a real iPhone (tested with WebKit in Playwright only).

## Sources and credits

The King Fahd Complex fonts are taken unmodified from `quran/quran.com-frontend-next`, whose `package.json` states MIT but which has no root licence file.

The mushaf fonts, page layout data and parts of the design come from [Quran.com](https://quran.com) and its open repositories. Word meanings and recitations are fetched from [Quran Foundation](https://quran.foundation) (Mahmoud Khalil Al-Husary, Mishari Rashid Al-Afasy, Mohamed Siddiq Al-Minshawi). The Quran text is from [Tanzil](https://tanzil.net) and the translations are from [QuranEnc](https://quranenc.com).

Full data, translation, layout, font, and look-alike ayah (`Waqar144/Quran_Mutashabihat_Data`, CC0-1.0) attributions are documented in [docs/SOURCES.md](docs/SOURCES.md) and shown inside **Settings -> More -> Credits**.

The handwriting recogniser uses the `PaddlePaddle/arabic_PP-OCRv5_mobile_rec_onnx` model (Apache-2.0, 7,998,947 bytes ONNX, SHA-256 `799113ebf267fbe742deb99eb36e8d42c9ddc5291ceacf92add41b4d52a59110`) and ONNX Runtime Web 1.31.1 (MIT), documented in `public/models/NOTICE.md`; both are shown in Settings credits. It was evaluated with Calliar online Arabic strokes (MIT) and `MuhammadWael/Arabic-words-dataset` (MIT); neither dataset is bundled.
