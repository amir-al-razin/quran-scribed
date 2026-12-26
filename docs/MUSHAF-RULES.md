The owner sent a screenshot of the version 1 mushaf and called it unstructured and disorganised: open docs/reference/owner-feedback/mushaf-page5-v1.png. They want it done the way Quran.com does it. Now section 3 of the plan has these added rules.

What is wrong there: a general Unicode font at a small size, stretched with space-between over a line that is far too wide, so the words float apart; pause marks clipped at the top of the line or touching the line above; ayah numbers as small pills stuck to the word before; ruled lines and a card around the page.

How Quran.com does it (files in docs/reference/quran-com: _utility.scss maps for code_v1, ReadingView Line, Page and PageFooter, VerseText, GlyphWord): each page has its own font, whose glyphs already contain the right widths and spaces. Font size and line width are tied together: 4.5vh with 67vh, 4vh with 59.5vh, so a full line is about 14.9 times the font size. space-between then has almost nothing left to stretch. Fallback Hafs text has its own size and width pairs.

Rules:
1. Font size comes from the available width: about width / 14.9, checked against the measured natural width of the widest line on that page. The page column is only as wide as its text and centred on the screen; on desktop limit it by height too, so a whole 15-line page fits where possible. Never widen lines to fill the window.
2. Centred lines (surah starts and ends, pages 1 and 2) keep their natural width and are never stretched.
3. Ayah end markers are the font's own ornament glyph with the number, as part of the line. No HTML pills.
4. Line height leaves room for every mark above and below; nothing is clipped by overflow and nothing touches the next line.
5. No ruled lines, no card, no border: the page background, the text, the surah header, a quiet page number and juz, as on Quran.com.
6. The fallback before the page font is ready uses the Hafs text in the Hafs font with its own size, spaced like normal text and centred, never stretched. The swap must not make the page jump.
7. Weak word marking and cover mode must not change any width.

Measured proof, over all 604 pages at 390, 820 and 1440 wide: on every justified line the gap added by stretching is at most 0.25em per word gap (list any line that needs more and why); no glyph box is outside its line's box into the neighbouring line's ink; no overflow. Then look at pages 1, 2, 3, 5, 50, 106, 187, 282, 502, 596 and 604 side by side with the same pages on Quran.com (Madani V1 font), save the pairs in docs/screenshots/v2/mushaf-compare, and say honestly where they still differ. Page 5 is the owner's own example, so it must look right.
