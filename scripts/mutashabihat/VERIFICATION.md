# Mutashabihat data provenance and verification

Source: [Waqar144/Quran_Mutashabihat_Data](https://github.com/Waqar144/Quran_Mutashabihat_Data)
at commit `7b259fc73669701695df1e9902215972255a18ee` (2026-11-14T21:59:10+05:00),
file `mutashabiha_data.json`.

- Source file SHA-256: `cc8b33473db519c007cd26ce1d319b65e414cc6761a449696992be44fca50c97`
- Licence: CC0 1.0 Universal (`scripts/mutashabihat/source/LICENSE`; `LICENSE` in the source repo).
- Vendored verbatim copy: `scripts/mutashabihat/source/mutashabiha_data.json`.
- Build command: `node scripts/mutashabihat/build.mjs` (no dependencies).
- Output: `public/data/mutashabihat.json` (95,889 bytes), SHA-256
  `b2d2b9878c02d4dd49d0fbf68fe06949935169b9baeb8010690460a2678388a0`.
- Output shape: `{ version, source, ayahCount: 6236, sourceEntries: 1348, pairCount: 3282, ayahs: { "surah:ayah": [{surah, ayah, ctx?}] } }`.
  Pairs are made symmetric and deduplicated; 1,555 ayahs have at least one look-alike.
  `ctx` is the source dataset's context hint (1 or 2), omitted when 0.

## Numbering

The source JSON stores **0-based absolute ayah indices**: 0 = 1:1, 7 = 2:1, 9 = 2:3,
6235 = 114:6. This was confirmed from the source repo's `common.dart` (`surahAyahOffsets`,
`absoluteAyah = offset + ayah - 1`) and by checking rows against the Tanzil Uthmani 1.1
source in `scripts/data/sources/tanzil-uthmani.txt` (6,236 rows). The build script maps
every index to 1-based `surah:ayah`, rejects any index outside 0..6235, and checks every
converted reference exists in the Tanzil file. Result: 0 invalid references, 0 self-pairs.

Example: source entry `{"src":{"ayah":9},"muts":[{"ayah":1162},{"ayah":3161},{"ayah":3472}]}`
maps to `2:3` with look-alikes `8:3`, `27:3`, `31:4`.

## Hand-checked pairs against the Tanzil text

I opened both ayahs for each pair below and confirmed the wording overlap (and the
difference where noted). The Arabic text was read from the Tanzil Uthmani source file.

| Pair | Source indices | What is shared / differs |
|---|---|---|
| 2:3 ↔ 8:3 | 9 ↔ 1162 | Same opening `الذين يقيمون الصلاة ومما رزقناهم ينفقون`; 2:3 adds `يؤمنون بالغيب` and uses `ينفقون` vs 8:3's shorter form |
| 2:3 ↔ 27:3 | 9 ↔ 3161 | Same `الذين يقيمون الصلاة`; then `مما رزقناهم ينفقون` vs `يؤتون الزكاة وهم بالآخرة هم يوقنون` |
| 2:3 ↔ 31:4 | 9 ↔ 3472 | Same opening as 27:3; ends `وأولئك هم المفلحون` in 31:4 |
| 2:5 ↔ 31:5 | 11 ↔ 3473 | Identical ayah wording |
| 2:6 ↔ 36:10 | 12 ↔ 3714 | Shared `سواء عليهم أأنذرتهم أم لم تنذرهم لا يؤمنون`; 2:6 opens `إن الذين كفروا` |
| 2:16 ↔ 2:175 | 22 ↔ 181 | Shared `أولئك الذين اشتروا الضلالة بالهدى`; different continuation |
| 2:24 ↔ 2:279 | 30 ↔ 285 | Both open `فإن لم تفعلوا`; 2:24 `ولن تفعلوا فاتقوا النار` vs 2:279 `فأذنوا بحرب من الله` |
| 2:27 ↔ 13:25 | 33 ↔ 1731 | Shared `الذين ينقضون عهد الله من بعد ميثاقه ويقطعون ما أمر الله به أن يوصل ويفسدون في الأرض`; different ending |
| 2:34 ↔ 7:11 | 40 ↔ 964 | Shared prostration command `اسجدوا لآدم فسجدوا إلا إبليس`; different ending |
| 2:34 ↔ 20:116 | 40 ↔ 2463 | Shared `قلنا للملائكة اسجدوا لآدم فسجدوا إلا إبليس أبى`; 2:34 adds `واستكبر وكان من الكافرين` |
| 2:35 ↔ 7:19 | 41 ↔ 972 | Shared `اسكن أنت وزوجك الجنة ... ولا تقربا هذه الشجرة فتكونا من الظالمين`; word order differs |
| 2:38 ↔ 20:123 | 44 ↔ 2470 | Shared `فإما يأتينكم مني هدى فمن تبع هداي فلا خوف عليهم ولا هم يحزنون` vs `فمن اتبع هداي فلا يضل ولا يشقى` |
| 2:47 ↔ 2:122 | 53 ↔ 128 | Identical ayah wording |
| 2:48 ↔ 2:123 | 54 ↔ 129 | Shared `واتقوا يوما لا تجزي نفس عن نفس شيئا ... ولا هم ينصرون`; 2:48 adds `ولا يقبل منها شفاعة`; order differs |
| 2:49 ↔ 7:141 | 55 ↔ 1094 | Shared `وإذ نجيناكم من آل فرعون يسومونكم سوء العذاب ... ويستحيون نساءكم`; `نجيناكم` vs `أنجيناكم`, `يذبحون` vs `يقتلون` |
| 2:58 ↔ 7:161 | 62 ↔ 976 | Shared `ادخلوا هذه القرية ... وقولوا حطة ... نغفر لكم خطاياكم`; different order and wording |

The JSON conversion was also checked for these entries by hand: e.g. `2:3` has the three
targets above, and `2:48` has `2:123` (and `2:122` via the block entry), all within the
source dataset's intended pairs.

## Limits

- The source README says it is not exhaustive; it collects common confusions.
- The source data is ayah-level and does not include differing-word annotations. `diffWords`
  computes a simple word diff at runtime.
- The source is CC0; the generated JSON embeds no Quran text, only reference coordinates.
