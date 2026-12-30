// Megacity bot personalities (games/megacity/bots.js + the bot section of logic.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../games/megacity/logic.js';
import { createRng } from '../core/rng.js';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const { drawPersonas, prepare, lobbyInfo, adminCommand } = await import('../games/megacity/bots.js'); // after localStorage exists

const QUICK = { maxRounds: 8, trading: 'exchange' };

test('!bg botlevel sets the level new games use; every seat gets its own personality', async () => {
  const said = [];
  let refreshed = 0;
  const api = { say: (t) => said.push(t), prefix: '!', refresh: () => refreshed++ };
  assert.equal(adminCommand('theme', '', api), false);
  assert.equal(adminCommand('botlevel', 'hard', api), true);
  assert.equal(lobbyInfo().chips[0].label, 'Bots: hard');
  const rules = {};
  await prepare({ manifest: { players: { max: 6 } }, rules });
  assert.equal(rules.botPersonas.length, 6);
  assert.ok(rules.botPersonas.every((p) => p.level === 'hard'));
  assert.equal(new Set(rules.botPersonas.map((p) => `${p.focus}-${p.style}`)).size, 6);
  adminCommand('botlevel', 'next', api);
  assert.equal(lobbyInfo().chips[0].label, 'Bots: easy');
  adminCommand('botlevel', 'silly', api);
  assert.match(said.at(-1), /easy \| normal \| hard/);
  adminCommand('botlevel', 'normal', api);
  assert.equal(refreshed, 3);
});

test('a seat without a persona plays exactly like a balanced, steady, normal bot (the classic bot)', () => {
  const classic = { focus: 'balanced', style: 'steady', level: 'normal' };
  for (let seed = 1; seed <= 6; seed++) {
    const g = createGame({ seats: ['a', 'b', 'c', 'd'], rng: createRng(seed), rules: QUICK });
    let n = 0;
    while (g.decision() && n++ < 4000) {
      const a = g.botChoice();
      // (A Glitch coin call is a coin flip from the game's RNG: asking twice gives two flips.)
      if (g.state.phase !== 'glitchCoin') assert.equal(g.botChoice({ personas: [classic, classic, classic, classic] }), a);
      g.apply(a);
    }
  }
});

test('botDecide explains itself without changing the game, and the same seed replays the same game', () => {
  const personas = drawPersonas(4, 'easy', () => 0.3).map((p, k) => ({ ...p, level: ['easy', 'normal', 'hard', 'easy'][k] }));
  const run = () => {
    const g = createGame({ seats: ['a', 'b', 'c', 'd'], rng: createRng(42), rules: QUICK });
    let explained = 0;
    while (g.decision()) {
      const before = JSON.stringify(g.state);
      const r = g.botDecide({ personas });
      if (g.state.phase === 'glitchCoin') { g.apply(r.index); continue; }
      assert.equal(JSON.stringify(g.state), before, 'botDecide never writes state');
      if (g.state.phase !== 'glitchCoin') assert.equal(g.botChoice({ personas }), r.index);
      if (['buy', 'build', 'takeover'].includes(g.state.phase)) { assert.ok(r.intent, `an intent for ${g.state.phase}`); explained++; }
      g.apply(r.index);
    }
    assert.ok(explained > 10);
    return JSON.stringify(g.state);
  };
  assert.equal(run(), run());
});

test('hard bots finish ahead of easy bots on average', () => {
  const place = { easy: 0, normal: 0, hard: 0 };
  const games = 60;
  for (let k = 0; k < games; k++) {
    const levels = ['hard', 'normal', 'easy', 'normal'];
    // Mixed lobbies, as people set them up. (With four identical balanced/steady bots, hard and normal
    // play almost the same and the order comes down to the seats.)
    const personas = levels.map((_, i) => ({ focus: ['district', 'type', 'balanced'][(i * 7 + k * 3) % 3], style: ['aggressive', 'steady', 'passive'][(i * 5 + k) % 3], level: levels[(i + k) % 4] }));
    const g = createGame({ seats: ['a', 'b', 'c', 'd'], rng: createRng(500 + k), rules: { maxRounds: 15, trading: 'payday', botPersonas: personas } });
    while (g.decision()) g.apply(g.botChoice());
    g.ranking().forEach((seat, pos) => { place[personas[seat].level] += pos / (personas[seat].level === 'normal' ? 2 : 1); });
  }
  assert.ok(place.hard < place.normal && place.normal < place.easy, JSON.stringify(place));
});
