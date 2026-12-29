import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { compareText, normalizeStrict } from './index.ts';
import type { WordUnit } from '../types.ts';

const fixture = JSON.parse(
  fs.readFileSync(new URL('./__fixtures__/tanzil_sample.json', import.meta.url), 'utf8')
) as { source: string; ayahs: Record<string, WordUnit[]> };

const ayah = (ref: string): WordUnit[] => {
  const w = fixture.ayahs[ref];
  assert.ok(w, `Missing fixture ayah ${ref}`);
  return w;
};

const marksOf = (res: { results: Array<{ mark: string | null }> }) =>
  res.results.map((r) => r.mark);

test('exact Uthmani and Simple-Clean both pass as all correct', () => {
  for (const ref of Object.keys(fixture.ayahs)) {
    const exp = ayah(ref);
    const uText = exp.map((w) => w.u).join(' ');
    const sText = exp.map((w) => w.s).join(' ');
    const rU = compareText(uText, exp);
    const rS = compareText(sText, exp);
    assert.deepEqual(rU.extra, [], `Uthmani extra for ${ref}`);
    assert.deepEqual(rS.extra, [], `Simple extra for ${ref}`);
    assert.ok(rU.results.every((x) => x.mark === 'correct'), `Uthmani failed for ${ref}`);
    assert.ok(rS.results.every((x) => x.mark === 'correct'), `Simple failed for ${ref}`);
  }
});

test('missing diacritics, alef forms, dagger alef, tatweel, Quranic marks -> correct', () => {
  const exp = ayah('1:1');
  // Strip all marks from simple text, add tatweel and alef forms
  const written = 'بـسم أللـه إرحمن الرحيم'.replace('إرحمن', 'آلرحمن');
  const res = compareText(written, exp);
  assert.deepEqual(marksOf(res), ['correct', 'correct', 'correct', 'correct']);
  assert.deepEqual(res.extra, []);
});

test('alef wasla and dagger alef in 1:2 and 2:2 -> correct', () => {
  const exp = ayah('2:2');
  const written = 'ذلك الكتاب لا ريب فيه هدي للمتقين'; // هدي instead of هدى
  const res = compareText(written, exp);
  assert.ok(res.results.every((x) => x.mark === 'correct'));
});

test('hamza seat differences and Uthmani vs Simple (الصلاة / الصلوة) -> correct', () => {
  const exp = ayah('2:3');
  const uForm = exp.map((w) => normalizeStrict(w.u)).join(' ');
  const sForm = exp.map((w) => normalizeStrict(w.s)).join(' ');
  // Replace يؤمنون -> يومنون (hamza seat removed)
  const written = sForm.replace('يؤمنون', 'يومنون');
  assert.ok(compareText(written, exp).results.every((x) => x.mark === 'correct'));
  assert.ok(compareText(uForm, exp).results.every((x) => x.mark === 'correct'));

  // 3:185 has ذائقة (ya-hamza) -> ذايقة
  const exp3 = ayah('3:185');
  const s3 = exp3.map((w) => w.s).join(' ').replace('ذائقة', 'ذايقة');
  assert.ok(compareText(s3, exp3).results.every((x) => x.mark === 'correct'));
});

test('ta marbuta written as ha -> close (NOT correct)', () => {
  const exp = ayah('3:185');
  const idx = exp.findIndex((w) => w.s.includes('ة'));
  assert.ok(idx >= 0, 'expected ta marbuta word in 3:185');
  const words = exp.map((w) => w.s);
  words[idx] = words[idx].replace(/ة/g, 'ه');
  const res = compareText(words.join(' '), exp);
  assert.equal(res.results[idx].mark, 'close');
  assert.ok(res.results.filter((_, i) => i !== idx).every((r) => r.mark === 'correct'));
});

test('one letter different (3-5 chars) and two letters different (6+ chars) -> close', () => {
  const exp = ayah('1:2'); // الحمد لله رب العالمين
  // الحمد (5 chars) -> الحمز (1 edit -> close); العالمين (8 chars) -> العالمان -> 1 edit, العالمني -> 2 edits
  const res = compareText('الحمز لله رب العالمان', exp);
  assert.equal(res.results[0].mark, 'close');
  assert.equal(res.results[1].mark, 'correct');
  assert.equal(res.results[2].mark, 'correct');
  assert.equal(res.results[3].mark, 'close');
});

test('joined and split words -> correct', () => {
  const exp = ayah('1:1'); // بسم الله الرحمن الرحيم
  const joined = compareText('بسمالله الرحمنالرحيم', exp);
  assert.deepEqual(marksOf(joined), ['correct', 'correct', 'correct', 'correct']);
  assert.deepEqual(joined.extra, []);

  // Split one word into two tokens
  const split = compareText('بسم الله ال رحمن الرحيم', exp);
  assert.deepEqual(marksOf(split), ['correct', 'correct', 'correct', 'correct']);
  assert.deepEqual(split.extra, []);
});

test('missing word -> wrong, extra/repeated word -> reported in extra[]', () => {
  const exp = ayah('1:2'); // الحمد لله رب العالمين
  const missing = compareText('الحمد لله العالمين', exp);
  assert.deepEqual(marksOf(missing), ['correct', 'correct', 'wrong', 'correct']);
  assert.deepEqual(missing.extra, []);

  const repeated = compareText('الحمد لله رب رب العالمين', exp);
  assert.deepEqual(marksOf(repeated), ['correct', 'correct', 'correct', 'correct']);
  assert.equal(repeated.extra.length, 1);
  assert.equal(repeated.extra[0], 'رب');

  const extra = compareText('الحمد لله رب العالمين آمين', exp);
  assert.deepEqual(marksOf(extra), ['correct', 'correct', 'correct', 'correct']);
  assert.deepEqual(extra.extra, ['آمين']);
});

test('swapped phrase must NOT pass as all correct', () => {
  const exp = ayah('1:3'); // الرحمن الرحيم
  const swapped = compareText('الرحيم الرحمن', exp);
  const correctCount = swapped.results.filter((r) => r.mark === 'correct').length;
  assert.ok(correctCount < exp.length, `swapped phrase should not be all correct: ${JSON.stringify(swapped)}`);
});

test('short word substitution (2 letters: لا vs لم / من vs عن) -> wrong', () => {
  const exp = ayah('112:3'); // لم يلد ولم يولد
  const words = exp.map((w) => w.s);
  const idx = words.findIndex((w) => normalizeStrict(w) === 'لم');
  assert.ok(idx >= 0);
  words[idx] = 'لا';
  const res = compareText(words.join(' '), exp);
  assert.equal(res.results[idx].mark, 'wrong');
});

test('look-alike ayah (mutashabihat) 2:58 vs 7:161 must NOT pass', () => {
  const a2 = ayah('2:58');
  const a7 = ayah('7:161');
  const textOf7 = a7.map((w) => w.s).join(' ');
  const res = compareText(textOf7, a2);
  const wrongCount = res.results.filter((r) => r.mark === 'wrong').length;
  assert.ok(wrongCount >= 1, `expected differing words between 2:58 and 7:161 to fail, got ${JSON.stringify(res)}`);
});

test('empty written text marks every expected word wrong', () => {
  const exp = ayah('1:1');
  const res = compareText('   ', exp);
  assert.deepEqual(marksOf(res), ['wrong', 'wrong', 'wrong', 'wrong']);
  assert.deepEqual(res.extra, []);
});

test('a full alif for a small one is correct in written text, with the limits of the letter keyboard', () => {
  const loadAyah = (s: number, a: number): WordUnit[] =>
    JSON.parse(fs.readFileSync(new URL(`../../public/data/ayahs/${String(s).padStart(3, '0')}.json`, import.meta.url), 'utf8'))[a - 1];
  const word = (s: number, a: number, i: number) => loadAyah(s, a)[i - 1];
  const mark = (text: string, w: WordUnit) => compareText(text, [w]).results[0].mark;
  for (const [w, text] of [
    [word(2, 25, 20), 'هاذا'], [word(1, 1, 3), 'الرحمان'], [word(2, 5, 1), 'أولائك'], [word(2, 163, 2), 'إلاه'],
    [word(2, 2, 1), 'ذَالِكَ'], [word(2, 33, 15), 'السماوات'], [word(2, 33, 15), 'السموات'],
  ] as Array<[WordUnit, string]>) {
    assert.equal(mark(text, w), 'correct', text);
  }
  for (const [w, text] of [
    [word(2, 5, 2), 'علا'], [word(2, 5, 2), 'علاى'], [word(2, 5, 2), 'علىا'], [word(2, 5, 2), 'عليا'],
    [word(2, 3, 5), 'الصلواة'], [word(2, 3, 5), 'الصلاوة'], [word(7, 30, 2), 'هداى'], [word(1, 1, 2), 'اللاه'], [word(2, 2, 1), 'ذلاك'],
    [word(2, 2, 1), 'ذألك'], [word(2, 2, 1), 'ذاالك'],
  ] as Array<[WordUnit, string]>) {
    assert.notEqual(mark(text, w), 'correct', text);
  }
  const rest = loadAyah(2, 2).slice(1).map((w) => w.s);
  assert.ok(compareText(['ذالك', ...rest].join(' '), loadAyah(2, 2)).results.every((r) => r.mark === 'correct'));
  // Joined and split, as without that alif.
  assert.ok(compareText([`ذالك${rest[0]}`, ...rest.slice(1)].join(' '), loadAyah(2, 2)).results.every((r) => r.mark === 'correct'));
  assert.ok(compareText(['ذا', 'لك', ...rest].join(' '), loadAyah(2, 2)).results.every((r) => r.mark === 'correct'));
});
