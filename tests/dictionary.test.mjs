// English dictionary for word games (core/words/dictionary.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDictionary, dictionaryLengths } from '../core/words/dictionary.js';
import { EXPLICIT } from '../core/words/explicit.js';
import { VALID, EVERYDAY, LENGTH } from '../core/words/dict/en6.js';

test('6-letter dictionary: sizes, format, everyday ⊂ valid', async () => {
  assert.deepEqual(dictionaryLengths(), [6]);
  assert.equal(LENGTH, 6);
  assert.equal(VALID.length % 6, 0);
  assert.match(VALID, /^[a-z]+$/);
  assert.match(EVERYDAY, /^[a-z]+$/);
  const d = await loadDictionary(6);
  assert.ok(d.validCount > 15000, `valid: ${d.validCount}`);
  assert.ok(d.everyday.length > 2000 && d.everyday.length < 3000, `everyday: ${d.everyday.length}`);
  for (const w of d.everyday) assert.ok(d.isValid(w), w);
  assert.deepEqual([...d.everyday].sort(), d.everyday, 'sorted');
  assert.equal(new Set(d.everyday).size, d.everyday.length, 'no duplicates');
  assert.equal(await loadDictionary(6), d, 'loaded once');
});

test('everyday vs valid words', async () => {
  const d = await loadDictionary(6);
  for (const w of ['harbor', 'lizard', 'summer', 'honest', 'pickle', 'bright', 'garden', 'stream']) {
    assert.ok(d.isEveryday(w), `${w} is everyday`);
  }
  for (const w of ['xystus', 'aahing', 'zymase', 'qindar']) {
    assert.ok(d.isValid(w), `${w} is a valid guess`);
    assert.ok(!d.isEveryday(w), `${w} is not an everyday word`);
  }
  assert.ok(d.isValid(' HARBOR '), 'case and spaces ignored');
  assert.ok(!d.isValid('qwerty1'));
  assert.ok(!d.isValid('abcdef'));
});

test('explicit words are never valid; cheeky ones stay', async () => {
  const d = await loadDictionary(6);
  for (const w of EXPLICIT.filter((x) => x.length === 6)) {
    assert.ok(!d.isValid(w) && !d.isEveryday(w), `${w} is blocked`);
  }
  for (const w of ['orgasm', 'sexpot', 'bitchy', 'pissed', 'harlot']) assert.ok(d.isValid(w), `${w} stays playable`);
});

test('unknown lengths are refused', async () => {
  await assert.rejects(loadDictionary(5), /No 5-letter dictionary/);
});
