// Word library (core/words): curated packs follow the rules, word checks, the streamer's own themes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  THEMES, PROFANITY, normalizeWord, checkWords, findInside, findProfanity, isProfane, WordListStore, WORD_MIN, WORD_MAX,
} from '../core/words/index.js';

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), raw: m };
}

test('normalizeWord keeps A–Z only', () => {
  assert.equal(normalizeWord('Ice cream'), 'ICECREAM');
  assert.equal(normalizeWord('X-ray vision'), 'XRAYVISION');
  assert.equal(normalizeWord("S'mores!"), 'SMORES');
  assert.equal(normalizeWord('Crème brûlée'), 'CREMEBRULEE');
  assert.equal(normalizeWord('  '), '');
});

test('curated packs: ids unique, 20–40 words each, all usable', () => {
  const ids = THEMES.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate theme id');
  assert.ok(THEMES.length >= 30);
  for (const t of THEMES) {
    assert.ok(t.theme && t.words.length >= 20 && t.words.length <= 40, `${t.id}: ${t.words.length} words`);
    const { words, problems } = checkWords(t.words);
    assert.deepEqual(problems, [], `${t.id}: ${JSON.stringify(problems)}`);
    assert.equal(words.length, t.words.length);
    for (const w of words) assert.ok(w.letters.length >= WORD_MIN && w.letters.length <= WORD_MAX);
  }
});

test('curated packs: no word hides inside another word of the same theme', () => {
  for (const t of THEMES) assert.deepEqual(findInside(t.words), [], t.id);
});

test('curated packs: no word is on the profanity list', () => {
  for (const t of THEMES) for (const w of t.words) assert.equal(isProfane(w), false, `${t.id}: ${w}`);
});

test('profanity list is normalized letters', () => {
  for (const w of PROFANITY) assert.equal(normalizeWord(w), w);
  assert.equal(findProfanity('QZSHITXV'), 'SHIT');
  assert.equal(findProfanity('ABCDEFG'), null);
});

test('checkWords drops empty, short, long and duplicate words', () => {
  const { words, problems } = checkWords(['Cat', 'cat', 'Ox', 'Supercalifragilistic', '!!!', 'Ice  cream', '']);
  assert.deepEqual(words, [{ text: 'Cat', letters: 'CAT' }, { text: 'Ice cream', letters: 'ICECREAM' }]);
  assert.deepEqual(problems.map((p) => p.problem), ['duplicate', 'short', 'long', 'empty']);
  assert.equal(problems[0].other, 'Cat');
});

test('findInside finds words forwards and backwards', () => {
  const pairs = findInside(['Bus', 'Subway', 'Cake', 'Cupcake', 'Tram']);
  assert.deepEqual(pairs, [
    { inner: 'Bus', outer: 'Subway', backwards: true },
    { inner: 'Cake', outer: 'Cupcake', backwards: false },
  ]);
});

test('WordListStore: add, edit, switch off and remove custom themes; saved between loads', () => {
  const storage = memoryStorage();
  const store = new WordListStore({ storage });
  const { theme, problems } = store.add('Mods of the Channel', ['Nightbot', 'Fossabot', 'xx', 'nightbot']);
  assert.equal(theme.id, 'custom-mods-of-the-channel');
  assert.deepEqual(theme.words, ['Nightbot', 'Fossabot']);
  assert.deepEqual(problems.map((p) => p.problem), ['short', 'duplicate']);
  assert.equal(store.add('Mods of the channel').theme.id, 'custom-mods-of-the-channel-2');
  assert.equal(store.list()[0].custom, true);

  store.update(theme.id, { words: ['Nightbot', 'Fossabot', 'Wizebot', 'Moobot'] });
  store.setEnabled('space', false);
  const again = new WordListStore({ storage });
  assert.deepEqual(again.get(theme.id).words, ['Nightbot', 'Fossabot', 'Wizebot', 'Moobot']);
  assert.equal(again.get('space').enabled, false);
  assert.ok(!again.playable().some((t) => t.id === 'space'));
  assert.throws(() => again.update('space', { words: [] }), /own themes/);
  assert.equal(again.remove(theme.id), true);
  assert.equal(new WordListStore({ storage }).get(theme.id), null);
});

test('WordListStore.playable: enough usable words, optionally only custom themes', () => {
  const store = new WordListStore({ storage: null });
  store.add('Tiny', ['One', 'Two', 'Six']);
  store.add('Emotes', ['Kappa', 'PogChamp', 'LUL', 'Kreygasm', 'ResidentSleeper', 'BibleThump', 'SeemsGood']);
  assert.ok(!store.playable().some((t) => t.theme === 'Tiny'));
  const own = store.playable({ onlyCustom: true });
  assert.deepEqual(own.map((t) => t.theme), ['Emotes']);
  assert.equal(own[0].words.length, 6); // ResidentSleeper is too long for the grid
  assert.ok(store.playable().length > 30);
});

test('WordListStore: export / import round trip and plain text lists', () => {
  const a = new WordListStore({ storage: null });
  a.add('Snacks', ['Chips', 'Pretzel', 'Popcorn']);
  const file = JSON.stringify(a.export());
  const b = new WordListStore({ storage: null });
  const [res] = b.import(file);
  assert.deepEqual(res.theme.words, ['Chips', 'Pretzel', 'Popcorn']);
  const [txt] = b.import('# Stream Gear\nWebcam, Ring light\nStream deck;Capture card\n\n');
  assert.equal(txt.theme.theme, 'Stream Gear');
  assert.deepEqual(txt.theme.words, ['Webcam', 'Ring light', 'Stream deck', 'Capture card']);
  assert.throws(() => b.import('{nope'), /valid JSON/);
  assert.throws(() => b.import('{"x":1}'), /No themes/);
});

test('a broken save starts empty instead of crashing', () => {
  const storage = memoryStorage();
  storage.setItem('boardgames.words.v1', '{"v":1,"custom":[{"id":"x"},null,{"id":"ok","theme":"Ok","words":["Cat","Dog"]}],"off":"nope"}');
  const store = new WordListStore({ storage });
  assert.deepEqual(store.list().filter((t) => t.custom).map((t) => t.id), ['ok']);
  storage.setItem('boardgames.words.v1', 'garbage');
  assert.equal(new WordListStore({ storage }).list().filter((t) => t.custom).length, 0);
});
