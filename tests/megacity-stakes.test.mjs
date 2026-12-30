// Megacity stakes (rule "stakes", on in Classic): 600 cr for 10% of every fee a rival collects.
// Bought at City Levy, or in any build phase from round 10; switchable after stakeMinRounds when
// passing Payday Uplink for half the price; void at bankruptcy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGame, TYPE_SQUARES } from '../games/megacity/logic.js';
import { createRng } from '../core/rng.js';

// Dice are queued after createGame (the game draws from the rng while it sets up).
function game(rules = {}) {
  const r = createRng(1);
  const dice = [];
  const g = createGame({ seats: ['red', 'blue', 'green'], rng: { ...r, int: (a, b) => (dice.length ? dice.shift() : r.int(a, b)) }, rules: { stakes: true, skipEmptyBuild: false, council: false, wheel: false, ...rules } });
  return { g, s: g.state, dice };
}
const pick = (g, pred) => {
  const k = g.decision().options.findIndex(pred);
  assert.ok(k >= 0, `no option in ${g.decision().kind}: ${g.decision().options.map((o) => o.label).join(' | ')}`);
  return g.apply(k);
};
const alias = (a) => (o) => o.alias === a && !o.disabled;
const data = (d) => (o) => o.data === d && !o.disabled;

// Red lands on City Levy (35) and buys a stake in Blue.
function buyStake(rules) {
  const t = game(rules);
  t.s.players[0].pos = 30;
  t.dice.push(2, 3);
  t.g.apply(0); // roll → City Levy
  if (t.g.decision().kind === 'permit') pick(t.g, alias('no'));
  assert.equal(t.g.decision().kind, 'build');
  const cash = t.s.players[0].cash;
  pick(t.g, alias('stake'));
  pick(t.g, data(1)); // Blue
  assert.deepEqual(t.s.stakes[0], { target: 1, type: 'all', since: 1, price: 600 });
  assert.equal(t.s.players[0].cash, cash - 600);
  return t;
}

test('Classic turns stakes on; the other modes leave them off', () => {
  const manifest = JSON.parse(readFileSync(new URL('../games/megacity/manifest.json', import.meta.url)));
  const mode = (id) => manifest.modes.find((m) => m.id === id).rules;
  assert.equal(mode('classic').stakes, true);
  assert.ok(!mode('quick').stakes && !mode('full').stakes);
  assert.equal(createGame({ seats: ['red', 'blue'], rng: createRng(1) }).rules.stakes, false);
});

test('before round 10 the stake is offered only at City Levy, for 600', () => {
  const t = game();
  t.s.players[0].pos = 30;
  t.dice.push(1, 2); // 33: not City Levy
  t.g.apply(0);
  if (t.g.decision().kind === 'buy') pick(t.g, (o) => o.label === 'Pass');
  const opt = t.g.decision().options.find((o) => o.alias === 'stake');
  assert.ok(opt.hidden && opt.disabled);
  buyStake();
});

test('from round 10 a stake can be bought in any build phase', () => {
  const t = game();
  t.s.round = 10;
  t.s.players[0].pos = 30;
  t.dice.push(1, 2); // 33: not City Levy
  t.g.apply(0);
  if (t.g.decision().kind === 'buy') pick(t.g, (o) => o.label === 'Pass');
  const opt = t.g.decision().options.find((o) => o.alias === 'stake');
  assert.ok(!opt.hidden && !opt.disabled);
  assert.match(opt.label, /Buy a stake \(600\)/);
  pick(t.g, alias('stake'));
  pick(t.g, data(2));
  assert.equal(t.s.stakes[0].target, 2);
  // One stake at a time: no new offer while holding one (only the Payday switch).
  assert.ok(t.g.decision().options.find((o) => o.alias === 'stake').hidden);
});

test('a stake offer keeps the build phase open even with nothing else to do', () => {
  const r = createRng(1);
  const dice = [];
  const g = createGame({ seats: ['red', 'blue'], rng: { ...r, int: (a, b) => (dice.length ? dice.shift() : r.int(a, b)) }, rules: { stakes: true, council: false, wheel: false } }); // skipEmptyBuild on
  g.state.round = 10;
  g.state.players[0].pos = 30;
  dice.push(1, 2); // 33: a property
  g.apply(0);
  g.apply(g.decision().options.findIndex((o) => o.label === 'Pass'));
  assert.equal(g.decision().kind, 'build');
  assert.ok(!g.decision().options.find((o) => o.alias === 'stake').disabled);
});

test('every fee the rival collects pays the investor 10%, out of the fee', () => {
  const { g, s, dice } = buyStake();
  pick(g, alias('end'));
  // Blue owns a Food property; Green lands on it.
  const sq = TYPE_SQUARES.food[1]; // Fish Market (6)
  s.owner[sq] = 1;
  const f = g.fee(sq);
  s.current = 2; s.phase = 'roll'; s.players[2].pos = sq - 3;
  const red = s.players[0].cash, blue = s.players[1].cash;
  dice.push(1, 2);
  const { events } = g.apply(0);
  const cut = Math.round(f * 0.1);
  assert.ok(events.some((e) => e.type === 'pay' && e.why === 'stake' && e.to === 0 && e.amount === cut));
  assert.equal(s.players[0].cash, red + cut);
  assert.equal(s.players[1].cash, blue + f - cut);
});

test('fees collected by other players pay nothing', () => {
  const { g, s, dice } = buyStake();
  pick(g, alias('end'));
  const cyber = TYPE_SQUARES.cyber[1];
  s.owner[cyber] = 2; // Green's, not Blue's
  s.current = 1; s.phase = 'roll'; s.players[1].pos = cyber - 3;
  const red = s.players[0].cash;
  dice.push(1, 2);
  g.apply(0);
  assert.equal(s.players[0].cash, red);
});

test('stakeScope "type": only fees from that type count', () => {
  const { g, s, dice } = game({ stakeScope: 'type' });
  s.stakes[0] = { target: 1, type: 'food', since: 1, price: 600 };
  const cyber = TYPE_SQUARES.cyber[1];
  s.owner[cyber] = 1;
  s.current = 2; s.players[2].pos = cyber - 3;
  const red = s.players[0].cash;
  dice.push(1, 2);
  g.apply(0);
  assert.equal(s.players[0].cash, red);
});

test('switching: only after stakeMinRounds, when passing Payday, for half the price', () => {
  const { g, s, dice } = buyStake();
  pick(g, alias('end'));
  // Round 2: passing Payday too early offers nothing.
  s.round = 3; s.current = 0; s.phase = 'roll'; s.players[0].pos = 38;
  dice.push(1, 2);
  g.apply(0);
  if (g.decision().kind === 'buy') pick(g, (o) => o.label === 'Pass');
  assert.ok(g.decision().options.find((o) => o.alias === 'stake').disabled);
  pick(g, alias('end'));
  // Round 4 (3 rounds after buying in round 1): Payday offers the switch for 450.
  s.round = 4; s.current = 0; s.phase = 'roll'; s.players[0].pos = 38;
  dice.push(1, 2);
  g.apply(0);
  if (g.decision().kind === 'buy') pick(g, (o) => o.label === 'Pass');
  const opt = g.decision().options.find((o) => o.alias === 'stake');
  assert.match(opt.label, /Switch your stake \(300\)/);
  const cash = s.players[0].cash;
  pick(g, alias('stake'));
  assert.ok(g.decision().options.find((o) => o.data === 1).disabled, 'switching to the same rival makes no sense');
  pick(g, data(2));
  assert.deepEqual(s.stakes[0], { target: 2, type: 'all', since: s.round, price: 600 }); // a new contract
  assert.equal(s.players[0].cash, cash - 300);
});

test('bankruptcy voids stakes held by or in that player', () => {
  const { g, s, dice } = game();
  s.stakes[0] = { target: 1, type: 'all', since: 1, price: 600 }; // Red's stake in Blue
  s.stakes[1] = { target: 2, type: 'all', since: 1, price: 600 }; // Blue's stake in Green
  s.stakes[2] = { target: 0, type: 'all', since: 1, price: 600 }; // Green's stake in Red
  // Blue, broke and owning nothing, lands on Green's Crown Spire property.
  s.owner[39] = 2;
  s.current = 1; s.players[1].cash = 1; s.players[1].pos = 36;
  dice.push(1, 2);
  g.apply(0);
  assert.equal(s.players[1].out, true);
  assert.equal(s.stakes[0], null, "Red's stake in Blue is void");
  assert.equal(s.stakes[1], null, "Blue's own stake ends");
  assert.deepEqual(s.stakes[2], { target: 0, type: 'all', since: 1, price: 600 }, 'other stakes stay');
});

test('saves from before stakes load with no stakes', () => {
  const { g } = game();
  const saved = g.save();
  delete saved.stakes;
  delete saved.stakeOffer;
  const g2 = createGame({ seats: ['red', 'blue', 'green'], rng: createRng(2), rules: { stakes: true }, saved });
  assert.deepEqual(g2.state.stakes, [null, null, null]);
});

// Commercial off: with commercial buildings on, bots put their spare cash there and rarely buy stakes.
test('bots finish seeded games with stakes on, and some buy one when it pays', () => {
  let bought = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const g = createGame({ seats: ['red', 'blue', 'green', 'yellow'], rng: createRng(seed * 31), rules: { maxRounds: 0, trading: 'both', rejoin: true, stakes: true, commercial: false, botProfiles: ['district', 'type', 'mixed', 'mixed'] } });
    let k = 0;
    while (g.decision() && k++ < 100000) {
      const { events } = g.apply(g.botChoice());
      bought += events.filter((e) => e.type === 'stake').length;
      const sv = g.sideVote(); if (sv) g.side('vote', { id: sv.id, index: sv.fallback });
    }
    assert.equal(g.decision(), null, `seed ${seed} did not finish`);
  }
  assert.ok(bought > 0, 'no bot bought a stake');
});
