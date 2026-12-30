// Commercial buildings (rule "commercial"): from type tier 2 a player with the type's
// commercial permit builds one building on a square of that type, upgraded once at tier 3. It
// multiplies that square's tier bonus, belongs to the square (stays on sale, trade, takeover; prices
// include it) and only works for an owner with the permit and the tier.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGame, TYPE_SQUARES, SQUARES, DEFAULT_RULES } from '../games/megacity/logic.js';
import { createRng } from '../core/rng.js';

const R = DEFAULT_RULES;
function game() {
  const r = createRng(1);
  const dice = [];
  const g = createGame({ seats: ['red', 'blue'], rng: { ...r, int: (a, b) => (dice.length ? dice.shift() : r.int(a, b)) }, rules: { skipEmptyBuild: false, council: false, wheel: false, permits: true } });
  const s = g.state;
  s.phase = 'build';
  return { g, s, dice };
}
const food = TYPE_SQUARES.food; // 1, 6, 11, … 36
const base = (i) => Math.round(SQUARES[i].price * R.baseFee);
// Give seat g the first n food squares and tier k.
function foodTier(s, g, n, k) {
  food.slice(0, n).forEach((i) => { s.owner[i] = g; });
  s.bought[g][0] = k;
}
const opts = (g) => g.decision().options;
const pick = (g, pred) => {
  const k = opts(g).findIndex((o) => !o.disabled && pred(o));
  assert.ok(k >= 0, `no option: ${opts(g).map((o) => o.label).join(' | ')}`);
  return g.apply(k);
};

test('the permit is offered from tier 2, then one base building, the upgrade only at tier 3', () => {
  const { g, s } = game();
  foodTier(s, 0, 2, 1);
  assert.ok(opts(g).find((o) => o.alias === 'commercial').hidden, 'nothing at tier 1');
  foodTier(s, 0, 4, 2);
  pick(g, (o) => o.alias === 'commercial');
  assert.equal(g.decision().kind, 'pickCom');
  assert.deepEqual(opts(g).filter((o) => o.data).map((o) => o.data.act), ['comPermit']);
  const cash = s.players[0].cash;
  pick(g, (o) => o.data?.act === 'comPermit');
  assert.equal(s.players[0].cash, cash - R.comPermitCost);
  // One base building: a choice of the four food squares, then no more.
  assert.deepEqual(opts(g).filter((o) => o.data?.act === 'com').map((o) => o.data.i), food.slice(0, 4));
  pick(g, (o) => o.data?.act === 'com' && o.data.i === food[3]);
  assert.equal(s.com[food[3]], 1);
  assert.equal(opts(g).filter((o) => o.data?.act === 'com').length, 0, 'no second building, no upgrade at tier 2');
  foodTier(s, 0, 6, 3);
  pick(g, (o) => o.data?.act === 'com' && o.data.i === food[3]);
  assert.equal(s.com[food[3]], 2);
  assert.equal(opts(g).filter((o) => o.data?.act === 'com').length, 0, 'upgraded once');
});

test('the building multiplies only the tier bonus of its own square', () => {
  const { g, s } = game();
  foodTier(s, 0, 6, 3);
  s.comPermits[0][0] = true;
  const sq = food[4];
  const other = food[5];
  const plain = g.fee(sq);
  assert.equal(plain, base(sq) + base(sq) * R.tierBonus[2]);
  s.com[sq] = 1;
  assert.equal(g.fee(sq), base(sq) + base(sq) * R.tierBonus[2] * R.comMult[0]);
  s.com[sq] = 2;
  assert.equal(g.fee(sq), base(sq) + base(sq) * R.tierBonus[2] * R.comMult[1]);
  assert.equal(g.fee(other), base(other) + base(other) * R.tierBonus[2], 'other squares unchanged');
});

test('a building is idle without the permit or below its tier, and works again once they are back', () => {
  const { g, s } = game();
  foodTier(s, 0, 6, 3);
  const sq = food[0];
  s.com[sq] = 2;
  const bonus = (k) => base(sq) * R.tierBonus[k - 1];
  assert.equal(g.fee(sq), base(sq) + bonus(3), 'no permit: idle');
  s.comPermits[0][0] = true;
  assert.equal(g.fee(sq), base(sq) + bonus(3) * R.comMult[1]);
  s.owner[food[5]] = -1; // 5 food: tier 2, the upgrade sleeps
  assert.equal(g.fee(sq), base(sq) + bonus(2) * R.comMult[0]);
  s.owner[food[4]] = -1; s.owner[food[3]] = -1; // 3 food: tier 1, idle
  assert.equal(g.fee(sq), base(sq) + bonus(1));
  s.owner[food[3]] = 0; s.owner[food[4]] = 0; s.owner[food[5]] = 0;
  assert.equal(g.fee(sq), base(sq) + bonus(3) * R.comMult[1], 'tier back: working again');
});

test('the building stays with the square: selling, buying back and taking over all pay for it', () => {
  const { g, s, dice } = game();
  foodTier(s, 0, 4, 2);
  const sq = food[0];
  s.com[sq] = 1;
  const worth = SQUARES[sq].price + R.comCosts[0];
  // Liquidating to the bank pays the building too, and leaves it standing.
  pick(g, (o) => o.alias === 'sell');
  const cash = s.players[0].cash;
  pick(g, (o) => o.data?.i === sq);
  assert.equal(s.players[0].cash, cash + Math.round(worth * R.sellRate));
  assert.equal(s.owner[sq], -1);
  assert.equal(s.com[sq], 1);
  // Blue lands on it: the price includes the building. Blue has no permit, so it stands idle.
  s.current = 1; s.phase = 'roll';
  s.players[1].pos = 0;
  dice.push(0, 1); // 0 + 1: from Payday Uplink to square 1
  g.apply(0);
  assert.equal(g.decision().kind, 'buy');
  assert.equal(g.state.pending.price, worth);
  g.apply(0);
  assert.equal(s.owner[sq], 1);
  assert.equal(g.fee(sq), base(sq), 'idle for blue');
  // Takeover: twice the price, building included.
  s.owner[sq] = 1;
  s.current = 0; s.phase = 'takeover'; s.pending = { sq }; s.takeoverUsed = false; s.round = 5;
  const red = s.players[0].cash;
  pick(g, (o) => o.alias === 'takeover');
  assert.equal(s.players[0].cash, red - worth * R.takeoverPremium);
  assert.equal(s.owner[sq], 0);
  assert.equal(s.com[sq], 1, 'the building changes hands with the square');
});

test('net worth counts buildings and permits', () => {
  const { g, s } = game();
  foodTier(s, 0, 4, 2);
  const before = g.netWorth(0);
  s.com[food[0]] = 1;
  s.comPermits[0][0] = true;
  assert.equal(g.netWorth(0), before + R.comCosts[0] + R.comPermitCost);
});

test('!commercial: the permit by type, then the building by square', () => {
  const { g, s } = game();
  foodTier(s, 0, 4, 2);
  const run = (arg) => { const k = g.command('commercial', arg); return k < 0 ? null : opts(g)[k].data; };
  assert.equal(run('data'), null, 'nothing to do for a type without tier 2');
  assert.equal(run(''), null, 'no argument: the menu option opens the list');
  assert.equal(run('food').act, 'comPermit');
  assert.equal(run(String(food[1])).act, 'comPermit', 'a square of the type leads to its permit first');
  assert.equal(run(String(food[6])), null, 'not on a square someone else could own');
  g.apply(g.command('commercial', 'food'));
  assert.equal(run('food'), null, 'four squares to choose from: say which');
  assert.deepEqual(run(String(food[2])), { act: 'com', t: 'food', i: food[2] });
  g.apply(g.command('commercial', String(food[2])));
  assert.equal(s.com[food[2]], 1);
  assert.equal(g.command('sell', '99'), -1);
  foodTier(s, 0, 6, 3);
  assert.deepEqual(run('food'), { act: 'com', t: 'food', i: food[2] }, 'the upgrade is the only choice');
});

test('commercial buildings are on in every mode', () => {
  const m = JSON.parse(readFileSync(new URL('../games/megacity/manifest.json', import.meta.url)));
  for (const mode of m.modes) assert.equal(createGame({ seats: ['red', 'blue'], rng: createRng(1), rules: { ...m.defaultRules, ...mode.rules } }).rules.commercial, true, mode.id);
});

test('a game saved before commercial buildings loads', () => {
  const { g } = game();
  const old = g.save();
  delete old.com; delete old.comPermits;
  const h = createGame({ seats: ['red', 'blue'], rng: createRng(2), saved: old });
  assert.equal(h.state.com.length, 40);
  assert.equal(h.state.comPermits.length, 2);
});

test('bots build commercial buildings and finish their games', () => {
  let built = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const g = createGame({ seats: ['a', 'b', 'c', 'd'], rng: createRng(seed * 13), rules: { maxRounds: 15, trading: 'payday', botProfiles: ['district', 'type', 'mixed', 'mixed'] } });
    let k = 0;
    while (g.decision() && k++ < 100000) {
      built += g.apply(g.botChoice()).events.filter((e) => e.type === 'commercial').length;
      const sv = g.sideVote(); if (sv) g.side('vote', { id: sv.id, index: sv.fallback });
    }
    assert.equal(g.decision(), null, `seed ${seed} did not finish`);
  }
  assert.ok(built > 0);
});
