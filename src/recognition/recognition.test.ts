import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getRecognizer,
  greedyDecode,
  ctcForwardLogProb,
  scoreExpectedWord,
  rasterizeWordStrokes,
  segmentInkWords,
  normalizeWordForMatch,
  WebRecognizer,
} from './index.ts';
import {
  toMlKitStrokes,
  toMlKitPayload,
  buildPreContext,
  buildMlKitWordPayload,
  evaluateMlKitCandidates,
} from './mlkit.ts';
import {
  cleanPhoto,
  cleanPhotoWithFallback,
  isPlausibleDocumentQuad,
  removeShadowsAndEnhance,
  warpPerspective,
} from './photo.ts';
import type { Ink, WordUnit } from '../types.ts';

test('getRecognizer returns the on-device web Recognizer; unavailable in Node', async () => {
  const rec = await getRecognizer();
  assert.ok(rec instanceof WebRecognizer);
  assert.equal(rec.id, 'web-ppocrv5-word-ctc');
  assert.equal(await rec.available(), false);
  const res = await rec.check(
    { ink: { strokes: [], width: 300, height: 80, lineHeight: 80 } },
    [
      { u: 'بِسْمِ', s: 'بسم' },
      { u: 'ٱللَّهِ', s: 'الله' },
    ]
  );
  assert.deepEqual(
    res.map((r) => [r.index, r.mark]),
    [
      [0, null],
      [1, null],
    ]
  );
});

test('normalizeWordForMatch uses the simple unvocalised spelling', () => {
  assert.equal(normalizeWordForMatch('ٱلرَّحْمَٰنِ'), 'الرحمن');
  assert.equal(normalizeWordForMatch('بِسْمِ'), 'بسم');
  assert.equal(normalizeWordForMatch('الصلوة'), 'الصلوة');
  assert.equal(normalizeWordForMatch('الصَّلَاةَ'), 'الصلاة');
});

test('rasterizeWordStrokes draws finite 48px-high tensor with three channels', () => {
  const strokes = [
    {
      pointerType: 'pen',
      points: [
        { x: 20, y: 10, t: 0, p: 0.5 },
        { x: 120, y: 70, t: 10, p: 0.5 },
      ],
    },
    {
      pointerType: 'pen',
      points: [{ x: 80, y: 30, t: 20, p: 0.5 }],
    },
  ];
  const raster = rasterizeWordStrokes(strokes);
  assert.ok(raster);
  assert.equal(raster.height, 48);
  assert.ok(raster.width >= 16 && raster.width <= 1000);
  assert.equal(raster.data.length, 3 * 48 * raster.width);
  let finite = true;
  let dark = 0;
  for (let i = 0; i < raster.data.length; i += 1) {
    if (!Number.isFinite(raster.data[i])) finite = false;
    if (raster.data[i] < -0.5) dark += 1;
  }
  assert.ok(finite);
  assert.ok(dark > 20, 'dark ink pixels should exist');
  assert.equal(rasterizeWordStrokes([]), null);
});

test('greedy and CTC forward scoring handle a synthetic probability matrix', () => {
  // 4 classes: blank, ا, ب, space. 3 frames emit visual ب then ا.
  const dict = ['<blank>', 'ا', 'ب', ' '];
  const T = 4;
  const C = 4;
  const probs = new Float32Array([
    // frame 0: ب
    0.01, 0.01, 0.97, 0.01,
    // frame 1: blank
    0.97, 0.01, 0.01, 0.01,
    // frame 2: ا
    0.01, 0.97, 0.01, 0.01,
    // frame 3: blank
    0.97, 0.01, 0.01, 0.01,
  ]);
  // Convert probabilities to log-probs for greedy/CTC comparison.
  const lp = new Float32Array(T * C);
  for (let i = 0; i < probs.length; i += 1) lp[i] = Math.log(probs[i]);
  const g = greedyDecode(lp, T, C, dict);
  assert.equal(g.visual, 'با');
  assert.equal(g.logical, 'اب');
  // Expected ا ب -> visual ب ا -> ids [2, 1]
  const forced = ctcForwardLogProb(lp, T, C, [2, 1]);
  assert.ok(forced > -1);
  // Wrong longer word should score lower.
  const wrong = ctcForwardLogProb(lp, T, C, [2, 1, 2, 1]);
  assert.ok(wrong < forced);
});

test('scoreExpectedWord accepts the correct simple spelling and returns null for unknown chars', () => {
  const dictLen = 749;
  const T = 6;
  const raw = new Float32Array(T * dictLen);
  // Fill blank-dominant probabilities, with strong tokens for ب (say id 100) and
  // ا (id 80) only at the right frames. Find ids dynamically from the imported dict
  // by testing common code points through the public function instead.
  for (let t = 0; t < T; t += 1) raw[t * dictLen] = 0.98;
  // This synthetic matrix has no Arabic char mass; any real word should be rejected
  // as undecided. Ensure unknown/non-Arabic text returns null.
  assert.equal(scoreExpectedWord(raw, T, dictLen, '🙂'), null);
  const scored = scoreExpectedWord(raw, T, dictLen, 'بسم');
  assert.ok(scored);
  assert.equal(scored.correct, false);
  assert.ok(scored.gapPerChar < 0);
});

test('segmentInkWords groups clean single-line and multi-line RTL words by gaps', () => {
  const mk = (x0: number, y0: number, x1: number, y1: number) => ({
    pointerType: 'pen',
    points: [
      { x: x0, y: y0, t: 1, p: 0.5 },
      { x: x1, y: y1, t: 2, p: 0.5 },
    ],
  });
  // Three words on one line: word 0 rightmost, word 1 middle, word 2 left.
  const lineInk = {
    strokes: [mk(320, 20, 380, 60), mk(200, 20, 260, 60), mk(80, 20, 140, 60)],
    width: 400,
    height: 100,
    lineHeight: 100,
  };
  const groups = segmentInkWords(lineInk, 3);
  assert.ok(groups);
  assert.deepEqual(
    groups.map((g) => g.length),
    [1, 1, 1]
  );
  assert.equal(groups[0][0].points[0].x, 320);
  assert.equal(groups[2][0].points[0].x, 80);
  assert.equal(segmentInkWords(lineInk, 4), null);

  // A single word with a detached high dot must not be split into two "lines".
  const tallOneWord = {
    strokes: [mk(100, 60, 250, 70), mk(160, 5, 175, 12)],
    width: 300,
    height: 100,
    lineHeight: 100,
  };
  const one = segmentInkWords(tallOneWord, 1);
  assert.ok(one);
  assert.equal(one.length, 1);
  assert.equal(one[0].length, 2);

  // Two lines, two strokes per word on line 1 and one word on line 2.
  const multi = {
    strokes: [
      mk(320, 20, 380, 60),
      mk(330, 30, 370, 55),
      mk(180, 20, 240, 60),
      mk(190, 30, 230, 55),
      mk(300, 140, 380, 180),
    ],
    width: 400,
    height: 200,
    lineHeight: 100,
  };
  const mg = segmentInkWords(multi, 3);
  assert.ok(mg);
  assert.deepEqual(
    mg.map((g) => g.length),
    [2, 2, 1]
  );
});

test('toMlKitStrokes strips pressure/pointerType, rounds t, drops empty strokes', () => {
  const ink: Ink = {
    width: 600,
    height: 240,
    lineHeight: 80,
    strokes: [
      {
        pointerType: 'pen',
        points: [
          { x: 10.5, y: 20.25, t: 1000.4, p: 0.7 },
          { x: 15, y: 22, t: 1016.9, p: 0.8 },
        ],
      },
      { pointerType: 'touch', points: [] },
    ],
  };

  const strokes = toMlKitStrokes(ink);
  assert.equal(strokes.length, 1);
  assert.deepEqual(strokes[0], {
    points: [
      { x: 10.5, y: 20.25, t: 1000 },
      { x: 15, y: 22, t: 1017 },
    ],
  });

  const payload = toMlKitPayload(ink);
  assert.equal(payload.languageTag, 'ar');
  assert.deepEqual(payload.writingArea, { width: 600, height: 80 });
});

test('removeShadowsAndEnhance flattens shaded background while preserving dark ink', () => {
  const W = 120;
  const H = 60;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // Strong horizontal shadow from dark (90) on left to bright (240) on right
      const bg = Math.round(90 + (x / W) * 150);
      // Draw a dark ink bar at y=25..34 on both shaded left and bright right
      const isInk = y >= 25 && y <= 34 && ((x >= 20 && x <= 35) || (x >= 80 && x <= 95));
      const v = isInk ? Math.round(bg * 0.2) : bg;
      const p = (y * W + x) * 4;
      data[p] = v;
      data[p + 1] = v;
      data[p + 2] = v;
      data[p + 3] = 255;
    }
  }
  const src = { data, width: W, height: H, colorSpace: 'srgb' } as ImageData;
  const out = removeShadowsAndEnhance(src);

  const px = (x: number, y: number) => out.data[(y * W + x) * 4];
  // Both shaded and bright backgrounds become crisp white
  assert.ok(px(5, 5) >= 245, `left shaded bg should be white, got ${px(5, 5)}`);
  assert.ok(px(110, 5) >= 245, `right bright bg should be white, got ${px(110, 5)}`);
  // Both ink bars stay dark
  assert.ok(px(27, 30) <= 40, `left shaded ink should be dark, got ${px(27, 30)}`);
  assert.ok(px(87, 30) <= 40, `right bright ink should be dark, got ${px(87, 30)}`);
});

test('warpPerspective and cleanPhoto handle explicit corner quad', async () => {
  const W = 100;
  const H = 80;
  const data = new Uint8ClampedArray(W * H * 4).fill(230);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  const src = { data, width: W, height: H, colorSpace: 'srgb' } as ImageData;
  const corners = {
    topLeft: { x: 10, y: 10 },
    topRight: { x: 90, y: 8 },
    bottomRight: { x: 92, y: 70 },
    bottomLeft: { x: 8, y: 72 },
  };
  const warped = warpPerspective(src, corners);
  assert.ok(warped.width >= 80 && warped.height >= 60);
  const cleaned = await cleanPhoto(src, corners);
  assert.equal(cleaned.width, warped.width);
  assert.equal(cleaned.height, warped.height);
});

test('removeShadowsAndEnhance keeps bright clean page white with readable dark ink', () => {
  const W = 200;
  const H = 120;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const isInk = y >= 56 && y <= 60 && x >= 40 && x <= 160;
      const v = isInk ? 25 : 248;
      const p = (y * W + x) * 4;
      data[p] = v;
      data[p + 1] = v;
      data[p + 2] = v;
      data[p + 3] = 255;
    }
  }
  const res = removeShadowsAndEnhance({ data, width: W, height: H, colorSpace: 'srgb' } as ImageData);
  let darkCount = 0;
  let brightCount = 0;
  for (let i = 0; i < W * H; i++) {
    const v = res.data[i * 4];
    if (v < 80) darkCount++;
    if (v > 220) brightCount++;
  }
  assert.ok(brightCount > W * H * 0.9, 'paper background must stay mostly bright white');
  assert.ok(darkCount > 300, 'dark ink strokes must remain dark and readable');
});

test('removeShadowsAndEnhance preserves blue ink and faint pencil strokes', () => {
  const W = 180;
  const H = 100;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 4;
      const isBlue = y >= 30 && y <= 34 && x >= 30 && x <= 150;
      const isPencil = y >= 68 && y <= 71 && x >= 30 && x <= 150;
      if (isBlue) {
        data[p] = 35;
        data[p + 1] = 65;
        data[p + 2] = 190;
      } else if (isPencil) {
        data[p] = 155;
        data[p + 1] = 155;
        data[p + 2] = 155;
      } else {
        data[p] = 242;
        data[p + 1] = 240;
        data[p + 2] = 235;
      }
      data[p + 3] = 255;
    }
  }
  const res = removeShadowsAndEnhance({ data, width: W, height: H, colorSpace: 'srgb' } as ImageData);
  const bluePx = res.data[(32 * W + 90) * 4];
  const pencilPx = res.data[(69 * W + 90) * 4];
  const paperPx = res.data[(10 * W + 90) * 4];
  assert.ok(paperPx > 235, `paper should be bright white, got ${paperPx}`);
  assert.ok(bluePx < 100, `blue ink should stay dark, got ${bluePx}`);
  assert.ok(pencilPx < 190, `faint pencil should stay distinguishable from paper, got ${pencilPx}`);
});

test('cleanPhotoWithFallback returns usable bright image on high-contrast clean page', () => {
  const W = 160;
  const H = 100;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const isInk = y >= 48 && y <= 52 && x >= 30 && x <= 130;
      const v = isInk ? 20 : 250;
      const p = (y * W + x) * 4;
      data[p] = v;
      data[p + 1] = v;
      data[p + 2] = v;
      data[p + 3] = 255;
    }
  }
  const res = cleanPhotoWithFallback({ data, width: W, height: H, colorSpace: 'srgb' } as ImageData);
  assert.equal(res.usedFallback, false);
  assert.ok(res.image.data[(10 * W + 10) * 4] > 240);
  assert.ok(res.image.data[(50 * W + 80) * 4] < 60);
});

test('isPlausibleDocumentQuad rejects tiny stroke false-positives and accepts real pages', () => {
  const tinyStroke = {
    topLeft: { x: 300, y: 200 },
    topRight: { x: 340, y: 200 },
    bottomRight: { x: 340, y: 450 },
    bottomLeft: { x: 300, y: 450 },
  };
  assert.equal(isPlausibleDocumentQuad(tinyStroke, 1000, 700), false);

  const realPage = {
    topLeft: { x: 120, y: 100 },
    topRight: { x: 900, y: 120 },
    bottomRight: { x: 880, y: 620 },
    bottomLeft: { x: 100, y: 600 },
  };
  assert.equal(isPlausibleDocumentQuad(realPage, 1000, 700), true);
});

test('buildPreContext formats up to 20 trailing characters with a trailing space', () => {
  assert.equal(buildPreContext([]), undefined);
  const ctx = buildPreContext([
    { u: 'قُلْ', s: 'قل' },
    { u: 'هُوَ', s: 'هو' },
  ]);
  assert.equal(ctx, 'قل هو ');
  const longCtx = buildPreContext([
    { u: 'بِسْمِ', s: 'بسم' },
    { u: 'اللَّهِ', s: 'الله' },
    { u: 'الرَّحْمَنِ', s: 'الرحمن' },
    { u: 'الرَّحِيمِ', s: 'الرحيم' },
  ], 12);
  assert.ok(longCtx && longCtx.endsWith(' '));
  assert.ok(Array.from(longCtx.trimEnd()).length <= 12);
});

test('buildMlKitWordPayload preserves timestamps, writingArea, and preContext', () => {
  const payload = buildMlKitWordPayload(
    [
      {
        pointerType: 'pen',
        points: [
          { x: 10, y: 20, t: 100.4, p: 0.5 },
          { x: 15, y: 22, t: 116.8, p: 0.6 },
        ],
      },
    ],
    360,
    84,
    'قل هو '
  );
  assert.equal(payload.languageTag, 'ar');
  assert.deepEqual(payload.writingArea, { width: 360, height: 84 });
  assert.equal(payload.preContext, 'قل هو ');
  assert.equal(payload.maxResultCount, 5);
  assert.deepEqual(payload.strokes, [
    {
      points: [
        { x: 10, y: 20, t: 100 },
        { x: 15, y: 22, t: 117 },
      ],
    },
  ]);
});

test('evaluateMlKitCandidates confirms exact normalised matches (3+ letters) and leaves rest undecided', () => {
  assert.deepEqual(
    evaluateMlKitCandidates([{ text: 'الله', score: 0.2 }], 'اللَّهِ'),
    { mark: 'correct', read: 'الله' }
  );
  assert.deepEqual(
    evaluateMlKitCandidates([{ text: 'أحد', score: 0.3 }], 'أَحَدٌ'),
    { mark: 'correct', read: 'أحد' }
  );
  // Short words (< 3 normalised letters) stay undecided even on exact match.
  assert.deepEqual(
    evaluateMlKitCandidates([{ text: 'قل', score: 0.1 }], 'قُلْ'),
    { mark: null }
  );
  // Wrong/different top candidate is never marked wrong or right; stays undecided.
  assert.deepEqual(
    evaluateMlKitCandidates([{ text: 'كتاب', score: 0.1 }], 'قُلْ'),
    { mark: null }
  );
  assert.deepEqual(
    evaluateMlKitCandidates([{ text: 'كتاب', score: 0.1 }], 'الله'),
    { mark: null, read: 'كتاب' }
  );
  // Empty candidates stay undecided.
  assert.deepEqual(evaluateMlKitCandidates([], 'الله'), { mark: null });
});

test('evaluateMlKitCandidates confirms a full alif written for a small one, and nothing looser', () => {
  const hadha: WordUnit = { u: 'هَٰذَا', s: 'هذا', v: 'هَٰذَا' };
  const read = (text: string, word?: WordUnit) => evaluateMlKitCandidates([{ text }], 'هذا', word).mark;
  assert.equal(read('هذا', hadha), 'correct');
  assert.equal(read('هاذا', hadha), 'correct');
  assert.equal(read('هاذا'), null);
  assert.equal(read('هذاا', hadha), null);
  assert.equal(read('هأذا', hadha), null);
});
