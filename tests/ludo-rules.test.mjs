// The Ludo rulebook (games/ludo/rules.js) must match the game's rules and switches.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SAFE_SQUARES, START_OFFSET, TRACK_LEN } from '../games/ludo/logic.js';
import { rulebook, COLOR_IDS } from '../games/ludo/rules.js';

const manifest = JSON.parse(readFileSync(new URL('../games/ludo/manifest.json', import.meta.url)));
const text = (b, id) => b.chapters.find((c) => c.id === id).text.join(' ');

test('Ludo exports its rulebook, so !bg rules and the phone "?" work', () => {
  // (index.js also loads the Three.js renderer, which Node can't import: check the export line)
  const index = readFileSync(new URL('../games/ludo/index.js', import.meta.url), 'utf8');
  assert.match(index, /export \{ rulebook \} from '\.\/rules\.js'/);
});

test('chapters have text and point at real places', () => {
  for (const b of [rulebook(), rulebook(manifest.defaultRules), rulebook({ safeSquares: false, sixExtraTurn: false, captureBonus: true })]) {
    const ids = new Set();
    for (const c of b.chapters) {
      assert.ok(!ids.has(c.id), `duplicate chapter ${c.id}`);
      ids.add(c.id);
      assert.ok(c.text.length && c.text.every((t) => t.length), `chapter ${c.id} has no text`);
      for (const i of c.focus.track ?? []) assert.ok(i >= 0 && i < TRACK_LEN, `chapter ${c.id}: track square ${i}`);
      for (const k of ['colors', 'yards', 'starts', 'lanes', 'homes']) for (const col of c.focus[k] ?? []) assert.ok(COLOR_IDS.includes(col), `chapter ${c.id}: ${k} ${col}`);
    }
  }
});

test('the text follows the rule switches', () => {
  const std = rulebook(manifest.defaultRules);
  assert.match(text(std, 'six'), /another roll/);
  assert.match(text(std, 'six'), /third 6/);
  assert.match(text(std, 'start'), /3 tries/);
  assert.match(text(std, 'safe'), /cannot be knocked out/);
  assert.doesNotMatch(text(std, 'capture'), /also gives you/);
  const house = rulebook({ safeSquares: false, sixExtraTurn: false, captureBonus: true, threeTriesWhenStuck: false });
  assert.match(text(house, 'safe'), /no square is safe/);
  assert.match(text(house, 'six'), /no extra roll/);
  assert.match(text(house, 'capture'), /another roll/);
  assert.doesNotMatch(text(house, 'start'), /3 tries/);
});

test('square details: starts, safe squares, distances', () => {
  const b = rulebook();
  for (const c of COLOR_IDS) assert.match(b.track(START_OFFSET[c]).title, /start/);
  for (const sq of SAFE_SQUARES) assert.match(b.track(sq).text.join(' '), /Safe/);
  assert.match(b.track(1).text.join(' '), /Not safe/);
  const row = b.track(5).table.find(([k]) => k.startsWith('Red'));
  assert.equal(row[1], '5 squares');
  for (const c of COLOR_IDS) {
    assert.ok(b.yard(c).title && b.home(c).title && b.color(c).title);
    for (let k = 0; k < 5; k++) assert.ok(b.lane(c, k).title);
  }
});
