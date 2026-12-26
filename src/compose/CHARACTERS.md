# Character Classification for the Letter Keyboard (`src/compose`)

Generated from all **6,236 ayahs / 77,433 WordUnits** in `public/data/ayahs/*.json`.
- Distinct code points in Uthmani (`u`): **70**
- Distinct code points in Simple Clean (`s`): **37**
- Total union of distinct code points: **71**

Every single code point is explicitly classified below. Any unknown code point throws in `src/compose/characters.ts` and fails the full-Quran test suite.

| Code point | Unicode name | Uthmani count | Simple count | Example (ref) | Decision | Reason |
| --- | --- | ---: | ---: | --- | --- | --- |
| `U+0020` | SPACE | 4578 | 367 | `رَيْبَ ۛ` (2:2:4) | Attaches by itself | Separates pause/sajdah/rub signs in Uthmani `u` and multi-token splits in Simple `s`; handled by space key between words. |
| `U+0621` | ARABIC LETTER HAMZA | 2782 | 1578 | `سَوَآءٌ` (2:6:4) | Letter key (`L:ء`) | Distinct standalone hamza letter. |
| `U+0622` | ARABIC LETTER ALEF WITH MADDA ABOVE | 0 | 1511 | `وبالآخرة` (2:4:10) | Letter key (`L:آ`) | Distinct modern letter used in Simple Clean (`وبالآخرة`, `آمنا`); learners distinguish it from plain alef. |
| `U+0623` | ARABIC LETTER ALEF WITH HAMZA ABOVE | 8900 | 9119 | `أَنْعَمْتَ` (1:7:3) | Letter key (`L:أ`) | Distinct letter with hamza above. |
| `U+0624` | ARABIC LETTER WAW WITH HAMZA ABOVE | 706 | 673 | `يُؤْمِنُونَ` (2:3:2) | Letter key (`L:ؤ`) | Distinct letter with hamza on waw. |
| `U+0625` | ARABIC LETTER ALEF WITH HAMZA BELOW | 5088 | 5108 | `إِيَّاكَ` (1:5:1) | Letter key (`L:إ`) | Distinct letter with hamza below. |
| `U+0626` | ARABIC LETTER YEH WITH HAMZA ABOVE | 921 | 1182 | `أُو۟لَٰٓئِكَ` (2:5:1) | Letter key (`L:ئ`) | Distinct letter with hamza on yeh. |
| `U+0627` | ARABIC LETTER ALEF | 25184 | 43539 | `إِيَّاكَ` (1:5:1) | Letter key (`L:ا`) | Plain alef; also accepts alef wasla (`U+0671`). |
| `U+0628` | ARABIC LETTER BEH | 11491 | 11491 | `بِسْمِ` (1:1:1) | Letter key (`L:ب`) | Standard Arabic letter. |
| `U+0629` | ARABIC LETTER TEH MARBUTA | 2344 | 2344 | `ٱلصَّلَوٰةَ` (2:3:5) | Letter key (`L:ة`) | Distinct feminine ending letter. |
| `U+062A` | ARABIC LETTER TEH | 10520 | 10520 | `نَسْتَعِينُ` (1:5:4) | Letter key (`L:ت`) | Standard Arabic letter. |
| `U+062B` | ARABIC LETTER THEH | 1414 | 1414 | `مَثَلُهُمْ` (2:17:1) | Letter key (`L:ث`) | Standard Arabic letter. |
| `U+062C` | ARABIC LETTER JEEM | 3317 | 3317 | `تِّجَٰرَتُهُمْ` (2:16:8) | Letter key (`L:ج`) | Standard Arabic letter. |
| `U+062D` | ARABIC LETTER HAH | 4140 | 4140 | `ٱلرَّحْمَٰنِ` (1:1:3) | Letter key (`L:ح`) | Standard Arabic letter. |
| `U+062E` | ARABIC LETTER KHAH | 2497 | 2497 | `وَبِٱلْـَٔاخِرَةِ` (2:4:10) | Letter key (`L:خ`) | Standard Arabic letter. |
| `U+062F` | ARABIC LETTER DAL | 5991 | 5991 | `ٱلْحَمْدُ` (1:2:1) | Letter key (`L:د`) | Standard Arabic letter. |
| `U+0630` | ARABIC LETTER THAL | 4932 | 4932 | `ٱلَّذِينَ` (1:7:2) | Letter key (`L:ذ`) | Standard Arabic letter. |
| `U+0631` | ARABIC LETTER REH | 12403 | 12403 | `ٱلرَّحْمَٰنِ` (1:1:3) | Letter key (`L:ر`) | Standard Arabic letter. |
| `U+0632` | ARABIC LETTER ZAIN | 1599 | 1599 | `رَزَقْنَٰهُمْ` (2:3:7) | Letter key (`L:ز`) | Standard Arabic letter. |
| `U+0633` | ARABIC LETTER SEEN | 6010 | 6012 | `بِسْمِ` (1:1:1) | Letter key (`L:س`) | Standard Arabic letter. |
| `U+0634` | ARABIC LETTER SHEEN | 2124 | 2124 | `غِشَٰوَةٌ ۖ` (2:7:9) | Letter key (`L:ش`) | Standard Arabic letter. |
| `U+0635` | ARABIC LETTER SAD | 2074 | 2072 | `ٱلصِّرَٰطَ` (1:6:2) | Letter key (`L:ص`) | Standard Arabic letter. |
| `U+0636` | ARABIC LETTER DAD | 1686 | 1686 | `ٱلْمَغْضُوبِ` (1:7:6) | Letter key (`L:ض`) | Standard Arabic letter. |
| `U+0637` | ARABIC LETTER TAH | 1273 | 1273 | `ٱلصِّرَٰطَ` (1:6:2) | Letter key (`L:ط`) | Standard Arabic letter. |
| `U+0638` | ARABIC LETTER ZAH | 853 | 853 | `عَظِيمٌ` (2:7:12) | Letter key (`L:ظ`) | Standard Arabic letter. |
| `U+0639` | ARABIC LETTER AIN | 9405 | 9405 | `ٱلْعَٰلَمِينَ` (1:2:4) | Letter key (`L:ع`) | Standard Arabic letter. |
| `U+063A` | ARABIC LETTER GHAIN | 1221 | 1221 | `غَيْرِ` (1:7:5) | Letter key (`L:غ`) | Standard Arabic letter. |
| `U+0640` | ARABIC TATWEEL | 812 | 0 | `وَبِٱلْـَٔاخِرَةِ` (2:4:10) | Attaches by itself | Typographic carrier under Uthmani hamza above (`U+0654`), small high yeh (`U+06E7`), small high noon (`U+06E8`), or small waw (`U+06E5`). Never typed. |
| `U+0641` | ARABIC LETTER FEH | 8747 | 8747 | `فِيهِ ۛ` (2:2:5) | Letter key (`L:ف`) | Standard Arabic letter. |
| `U+0642` | ARABIC LETTER QAF | 7034 | 7034 | `ٱلْمُسْتَقِيمَ` (1:6:3) | Letter key (`L:ق`) | Standard Arabic letter. |
| `U+0643` | ARABIC LETTER KAF | 10497 | 10497 | `مَٰلِكِ` (1:4:1) | Letter key (`L:ك`) | Standard Arabic letter. |
| `U+0644` | ARABIC LETTER LAM | 38102 | 38191 | `ٱللَّهِ` (1:1:2) | Letter key (`L:ل`) | Standard Arabic letter. |
| `U+0645` | ARABIC LETTER MEEM | 26735 | 26735 | `بِسْمِ` (1:1:1) | Letter key (`L:م`) | Standard Arabic letter. |
| `U+0646` | ARABIC LETTER NOON | 27268 | 27270 | `ٱلرَّحْمَٰنِ` (1:1:3) | Letter key (`L:ن`) | Standard Arabic letter. |
| `U+0647` | ARABIC LETTER HEH | 14850 | 14850 | `ٱللَّهِ` (1:1:2) | Letter key (`L:ه`) | Standard Arabic letter. |
| `U+0648` | ARABIC LETTER WAW | 24970 | 24813 | `يَوْمِ` (1:4:2) | Letter key (`L:و`) | Standard Arabic letter. |
| `U+0649` | ARABIC LETTER ALEF MAKSURA | 6603 | 2595 | `هُدًى` (2:2:6) | Letter key (`L:ى`) | Distinct letter (`هدى`, `على`, `موسى`); in Uthmani also used for dotless ya (`فِى`). |
| `U+064A` | ARABIC LETTER YEH | 18222 | 21973 | `ٱلرَّحِيمِ` (1:1:4) | Letter key (`L:ي`) | Standard Arabic letter. |
| `U+064B` | ARABIC FATHATAN | 3741 | 0 | `هُدًى` (2:2:6) | Mark key (`M:fathatan`) | Tanween fatha; required at full level, auto-shown at letters level. |
| `U+064C` | ARABIC DAMMATAN | 2519 | 0 | `سَوَآءٌ` (2:6:4) | Mark key (`M:dammatan`) | Tanween damma; required at full level, auto-shown at letters level. |
| `U+064D` | ARABIC KASRATAN | 2633 | 0 | `ظُلُمَٰتٍ` (2:17:15) | Mark key (`M:kasratan`) | Tanween kasra; required at full level, auto-shown at letters level. |
| `U+064E` | ARABIC FATHA | 122948 | 0 | `ٱللَّهِ` (1:1:2) | Mark key (`M:fatha`) | Short vowel fatha; required at full level, auto-shown at letters level. |
| `U+064F` | ARABIC DAMMA | 37320 | 0 | `ٱلْحَمْدُ` (1:2:1) | Mark key (`M:damma`) | Short vowel damma; required at full level, auto-shown at letters level. |
| `U+0650` | ARABIC KASRA | 45970 | 0 | `بِسْمِ` (1:1:1) | Mark key (`M:kasra`) | Short vowel kasra; required at full level, auto-shown at letters level. |
| `U+0651` | ARABIC SHADDA | 22678 | 0 | `ٱللَّهِ` (1:1:2) | Mark key (`M:shadda`) | Gemination mark; required at full level, auto-shown at letters level. May be pressed in any order relative to a vowel on the same letter. |
| `U+0652` | ARABIC SUKUN | 37148 | 0 | `بِسْمِ` (1:1:1) | Mark key (`M:sukun`) | Vowel absence mark; optional at full level, auto-shown at letters level. |
| `U+0653` | ARABIC MADDAH ABOVE | 5376 | 0 | `ٱلضَّآلِّينَ` (1:7:9) | Mark key (`M:madda`) | Elongation madda sign; required at full level, auto-shown at letters level. |
| `U+0654` | ARABIC HAMZA ABOVE | 773 | 0 | `وَبِٱلْـَٔاخِرَةِ` (2:4:10) | Letter key (`L:ء`) | Uthmani inline hamza after tatweel (`وَبِٱلْـَٔاخِرَةِ`) or dagger alef (`2:72 فَٱدَّٰرَْٰٔتُمْ`); typed as standalone hamza `L:ء`. |
| `U+0670` | ARABIC LETTER SUPERSCRIPT ALEF | 9726 | 0 | `ٱلرَّحْمَٰنِ` (1:1:3) | Mark key (`M:dagger-alef`) | Standing alif; at full level it is required, as itself or as a full `ا`, only where modern spelling writes a full alif (`مَٰلِكِ`), otherwise optional; auto-shown at letters level. |
| `U+0671` | ARABIC LETTER ALEF WASLA | 13483 | 0 | `ٱللَّهِ` (1:1:2) | Letter key (`L:ا`) | Merged with plain alef per plan: one plain alef key covers both. |
| `U+06D6` | ARABIC SMALL HIGH LIGATURE SAD WITH LAM WITH ALEF MAKSURA | 1682 | 0 | `رَّبِّهِمْ ۖ` (2:5:5) | Attaches by itself | Pause mark (صلى); never typed. |
| `U+06D7` | ARABIC SMALL HIGH LIGATURE QAF WITH LAM WITH ALEF MAKSURA | 603 | 0 | `ٱلسُّفَهَآءُ ۗ` (2:13:12) | Attaches by itself | Pause mark (قلى); never typed. |
| `U+06D8` | ARABIC SMALL HIGH MEEM INITIAL FORM | 22 | 0 | `مَثَلًا ۘ` (2:26:28) | Attaches by itself | Mandatory pause mark (مـ); never typed. |
| `U+06D9` | ARABIC SMALL HIGH LAM ALEF | 68 | 0 | `رِّزْقًا ۙ` (2:25:18) | Attaches by itself | No-pause mark (لا); never typed. |
| `U+06DA` | ARABIC SMALL HIGH JEEM | 1972 | 0 | `ٱلْمَوْتِ ۚ` (2:19:16) | Attaches by itself | Permissible pause mark (ج); never typed. |
| `U+06DB` | ARABIC SMALL HIGH THREE DOTS | 12 | 0 | `رَيْبَ ۛ` (2:2:4) | Attaches by itself | Interchangeable pause mark (تعانق الوقف); never typed. |
| `U+06DC` | ARABIC SMALL HIGH SEEN | 7 | 0 | `وَيَبْصُۜطُ` (2:245:14) | Attaches by itself | Saktah / small high seen sign (e.g. `مَنْ ۜ`, `وَيَبْصُۜطُ`); never typed. |
| `U+06DE` | ARABIC START OF RUB EL HIZB | 199 | 0 | `۞ إِنَّ` (2:26:1) | Attaches by itself | Section marker (۞); never typed. |
| `U+06DF` | ARABIC SMALL HIGH ROUNDED ZERO | 3988 | 0 | `أُو۟لَٰٓئِكَ` (2:5:1) | Attaches by itself | Silent-letter indicator in Uthmani (e.g. `أُو۟لَٰٓئِكَ`, `قَالُوا۟`); never typed. |
| `U+06E0` | ARABIC SMALL HIGH UPRIGHT RECTANGULAR ZERO | 66 | 0 | `أَنَا۠` (2:258:21) | Attaches by itself | Silent-when-continuing indicator (e.g. `أَنَا۠`); never typed. |
| `U+06E2` | ARABIC SMALL HIGH MEEM ISOLATED FORM | 510 | 0 | `أَلِيمٌۢ` (2:10:9) | Attaches by itself | Tajweed iqlab small high meem (e.g. `أَلِيمٌۢ`); never typed. |
| `U+06E3` | ARABIC SMALL LOW SEEN | 1 | 0 | `ٱلْمُصَۣيْطِرُونَ` (52:37:7) | Attaches by itself | Small low seen (only in `52:37` `ٱلْمُصَۣيْطِرُونَ`); never typed. |
| `U+06E5` | ARABIC SMALL WAW | 1257 | 0 | `حَوْلَهُۥ` (2:17:9) | Attaches by itself | Small waw (silah / elongated waw, e.g. `حَوْلَهُۥ`, `دَاوُۥدُ`); never typed. |
| `U+06E6` | ARABIC SMALL YEH | 957 | 0 | `بِهِۦ` (2:22:13) | Attaches by itself | Small yeh (silah, e.g. `بِهِۦ`); never typed. |
| `U+06E7` | ARABIC SMALL HIGH YEH | 38 | 0 | `ٱلنَّبِيِّـۧنَ` (2:61:52) | Attaches by itself | Uthmani small high yeh (e.g. `ٱلنَّبِيِّـۧنَ`, `إِبْرَٰهِـۧمَ`); never typed. |
| `U+06E8` | ARABIC SMALL HIGH NOON | 1 | 0 | `نُـۨجِى` (21:88:7) | Attaches by itself | Uthmani small high noon (only in `21:88` `نُـۨجِى`); never typed. |
| `U+06E9` | ARABIC PLACE OF SAJDAH | 15 | 0 | `يَسْجُدُونَ ۩` (7:206:11) | Attaches by itself | Sajdah sign (۩); never typed. |
| `U+06EA` | ARABIC EMPTY CENTRE LOW STOP | 1 | 0 | `مَجْر۪ىٰهَا` (11:41:6) | Attaches by itself | Imalah diamond (only in `11:41` `مَجْر۪ىٰهَا`); never typed. |
| `U+06EB` | ARABIC EMPTY CENTRE HIGH STOP | 1 | 0 | `تَأْمَ۫نَّا` (12:11:6) | Attaches by itself | Ishmam diamond (only in `12:11` `تَأْمَ۫نَّا`); never typed. |
| `U+06EC` | ARABIC ROUNDED HIGH STOP WITH FILLED CENTRE | 1 | 0 | `ءَا۬عْجَمِىٌّ` (41:44:9) | Attaches by itself | Tashil dot (only in `41:44` `ءَا۬عْجَمِىٌّ`); never typed. |
| `U+06ED` | ARABIC SMALL LOW MEEM | 99 | 0 | `كَافِرٍۭ` (2:41:10) | Attaches by itself | Tajweed iqlab small low meem (e.g. `كَافِرٍۭ`); never typed. |
