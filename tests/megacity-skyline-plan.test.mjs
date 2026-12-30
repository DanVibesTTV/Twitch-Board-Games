import test from 'node:test';
import assert from 'node:assert/strict';
import { skylinePlan, megaPlan, MEGA_MODULES, PLOTS, lotsFor } from '../games/megacity/city/skyline-plan.js';

const fakeGame = ({ owner = [], apts = [], tiers = {}, out = [] }) => ({
  state: {
    players: [0, 1, 2].map((g) => ({ out: out.includes(g) })),
    owner: Array.from({ length: 40 }, (_, i) => owner[i] ?? -1),
    apts: Array.from({ length: 40 }, (_, i) => apts[i] ?? 0),
  },
  tier: (g, t) => tiers[`${g}:${t}`] ?? 0,
});

test('an empty city has no towers, only the megastructure\'s core', () => {
  assert.deepEqual(skylinePlan(fakeGame({})), []);
  assert.deepEqual(megaPlan(fakeGame({})), []);
});

test('towers follow properties owned and are shared out by owner', () => {
  const owner = []; for (let i = 1; i <= 9; i++) owner[i] = i <= 6 ? 0 : 1; // 6 + 3 properties
  const plan = skylinePlan(fakeGame({ owner }));
  assert.equal(plan.length, 5); // 1 + 9 × 15 / 32
  assert.deepEqual(plan.map((t) => t.seat), [0, 0, 0, 1, 1]);
  assert.deepEqual(plan.map((t) => t.plot), [0, 1, 2, 3, 4]);
});

test('apartments and tiers make towers taller, within each plot\'s cap', () => {
  const owner = [, 0, 0, 0];
  const low = skylinePlan(fakeGame({ owner }));
  const high = skylinePlan(fakeGame({ owner, apts: [, 4, 4, 4], tiers: { '0:food': 3, '0:data': 3 } }));
  const floors = (p) => p.reduce((a, t) => a + t.floors, 0);
  assert.ok(floors(high) > floors(low));
  for (const t of high) assert.ok(t.floors <= PLOTS[t.plot].max);
});

test('bankrupt players own no towers', () => {
  const owner = [, 0, 0, 0, 1, 1, 1];
  const plan = skylinePlan(fakeGame({ owner, out: [1] }));
  assert.ok(plan.every((t) => t.seat === 0));
});

test('a full board builds the big blocks, which take over the lots they replace', () => {
  const owner = []; for (let i = 0; i < 40; i++) owner[i] = i % 3;
  const plan = skylinePlan(fakeGame({ owner }));
  const built = new Set(plan.map((t) => t.plot));
  assert.equal(lotsFor(32), PLOTS.length);
  for (const [n, p] of PLOTS.entries()) for (const r of p.replaces) if (built.has(n)) assert.ok(!built.has(r));
  assert.ok(built.has(PLOTS.findIndex((p) => p.kind === 'CityDystopia')));
});

test('the megastructure gets a module for every 4 properties, shared out by owner', () => {
  const seats = (n, g) => { const owner = []; for (let i = 0; i < n; i++) owner[i] = g(i); return megaPlan(fakeGame({ owner })); };
  assert.equal(seats(3, () => 0).length, 0);
  assert.deepEqual(seats(4, () => 1), [1]);
  assert.deepEqual(seats(16, (i) => (i < 12 ? 2 : 0)), [2, 2, 2, 0]);
  assert.equal(seats(32, (i) => i % 3).length, MEGA_MODULES);
  assert.equal(seats(40, (i) => i % 3).length, MEGA_MODULES);
});

test('no lot reaches the row of commercial buildings: none has to make way', () => {
  const owner = []; for (let i = 1; i < 40; i++) if (i % 5) owner[i] = i % 3; // the whole board: every lot
  const game = fakeGame({ owner });
  const before = skylinePlan(game);
  game.state.com = new Array(40).fill(1);
  assert.deepEqual(skylinePlan(game), before);
});
