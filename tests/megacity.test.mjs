import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, SQUARES, DISTRICT_SQUARES, TYPE_SQUARES } from '../games/megacity/logic.js';
import { createRng } from '../core/rng.js';

const SEATS = ['red', 'blue', 'green', 'yellow', 'violet', 'orange'];

// rng whose int() returns queued values first (dice), then falls back to a seeded rng.
function scripted(values, seed = 1) {
  const r = createRng(seed);
  const q = [...values];
  return { ...r, int: (a, b) => (q.length ? q.shift() : r.int(a, b)), pick: (arr) => arr[0] };
}
// Single-rule tests walk through the build phase, so they keep it even when it has nothing to offer.
const mk = (o) => createGame({ ...o, rules: { skipEmptyBuild: false, ...(o.rules ?? {}) } });
const opt = (g, alias) => g.decision().options.findIndex((o) => o.alias === alias);

function playOut(seed, n, rules) {
  const g = createGame({ seats: SEATS.slice(0, n), rng: createRng(seed), rules });
  let steps = 0;
  while (g.decision() && steps < 100000) { g.apply(g.botChoice()); steps++; }
  return { g, steps };
}

test('bots finish seeded games in every mode and seat count', () => {
  const modes = [{ maxRounds: 8, trading: 'exchange' }, { maxRounds: 15, trading: 'payday' }, { maxRounds: 0, trading: 'both', rejoin: true }];
  for (const rules of modes) {
    for (let seed = 1; seed <= 60; seed++) {
      const n = 2 + (seed % 5);
      const { g } = playOut(seed, n, { ...rules, botProfiles: ['district', 'type', 'mixed', 'random', 'mixed', 'type'] });
      assert.equal(g.decision(), null, `seed ${seed} did not finish`);
      const r = g.ranking();
      assert.equal(new Set(r).size, n);
      if (rules.maxRounds) assert.ok(g.state.round <= rules.maxRounds + 1);
    }
  }
});

test('same seed and moves give the same game', () => {
  const a = playOut(42, 4, { maxRounds: 8 }).g.state;
  const b = playOut(42, 4, { maxRounds: 8 }).g.state;
  assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
});

test('botChoice and timeoutChoice never change the state', () => {
  const g = createGame({ seats: SEATS.slice(0, 4), rng: createRng(5), rules: { trading: 'both' } });
  for (let k = 0; k < 3000 && g.decision(); k++) {
    const before = JSON.stringify(g.state);
    g.timeoutChoice();
    const pick = g.botChoice();
    if (g.decision().seat !== null) assert.equal(JSON.stringify(g.state), before, `phase ${g.state.phase}`);
    g.apply(pick);
  }
});

test('fee formula: base, full district, apartments, type tiers', () => {
  const g = createGame({ seats: ['red', 'blue'], rng: createRng(1) });
  const s = g.state;
  const sq = 6; // Fish Market, price 90, base 9
  s.owner[sq] = 0;
  assert.equal(g.fee(sq), 9);
  for (const i of DISTRICT_SQUARES[1]) s.owner[i] = 0;
  assert.equal(g.fee(sq), 9, 'no district bonus without a permit');
  s.permits[0][1] = true;
  assert.equal(g.fee(sq), 18);
  s.apts[sq] = 2;
  assert.equal(g.fee(sq), 81);
  // Food tier 1: 2 food properties owned and bought → +2 × base
  s.owner[1] = 0;
  s.bought[0][0] = 1;
  assert.equal(g.tier(0, 'food'), 1);
  assert.equal(g.fee(sq), 81 + 18);
  // Tier drops below the count, and comes back for free.
  s.owner[1] = -1;
  assert.equal(g.tier(0, 'food'), 0);
  s.owner[1] = 0;
  assert.equal(g.tier(0, 'food'), 1);
});

test('buying a property ends in the build phase, then the next player', () => {
  // ints: wheelNext, then dice 1+5 → square 6
  const g = mk({ seats: ['red', 'blue'], rng: scripted([4, 1, 5]), rules: { council: false } });
  const s = g.state;
  g.apply(0);
  assert.equal(s.phase, 'buy');
  g.apply(opt(g, 'buy'));
  assert.equal(s.owner[6], 0);
  assert.equal(s.players[0].cash, 1500 - 90);
  assert.equal(s.phase, 'build');
  g.apply(opt(g, 'end'));
  assert.equal(s.current, 1);
});

test('takeover rules: 2× price, blocked by apartments, protected for a round', () => {
  const g = mk({ seats: ['red', 'blue'], rng: scripted([4, 2, 4]), rules: { council: false } });
  const s = g.state;
  s.owner[6] = 1; // blue owns Fish Market
  g.apply(0); // red rolls 2+4 → 6
  assert.equal(s.players[0].cash, 1500 - 9);
  assert.equal(s.phase, 'takeover');
  g.apply(opt(g, 'takeover'));
  assert.equal(s.owner[6], 0);
  assert.equal(s.players[0].cash, 1500 - 9 - 180);
  assert.equal(s.players[1].cash, 1500 + 9 + 180);
  assert.equal(s.protect[6], s.round + 1);

  // Apartments anywhere in the district block takeovers.
  const h = mk({ seats: ['red', 'blue'], rng: scripted([4, 2, 4]), rules: { council: false } });
  for (const i of DISTRICT_SQUARES[1]) h.state.owner[i] = 1;
  h.state.apts[7] = 1;
  h.apply(0);
  assert.equal(h.state.phase, 'build');
});

test('apartments must be built evenly', () => {
  const g = createGame({ seats: ['red', 'blue'], rng: createRng(1) });
  const s = g.state;
  for (const i of DISTRICT_SQUARES[0]) s.owner[i] = 0;
  s.phase = 'build';
  assert.equal(g.command('build', '1'), -1, 'no apartments without a permit');
  s.permits[0][0] = true;
  const build = (i) => g.apply(g.command('build', String(i)));
  assert.ok(g.command('build', '1') >= 0);
  build(1);
  assert.equal(g.command('build', '1'), -1, 'square 1 may not get 2 ahead');
  build(2); build(3); build(4);
  assert.ok(g.command('build', '1') >= 0);
  assert.equal(s.apts[1], 1);
});

test('third double goes to Detention Grid; leaving it', () => {
  const g = mk({ seats: ['red', 'blue'], rng: scripted([4, 1, 1, 1, 1, 1, 1]), rules: { council: false } });
  const s = g.state;
  g.apply(0); // 1+1 → square 2 (buy)
  g.apply(opt(g, 'pass')); g.apply(opt(g, 'end'));
  g.apply(0); // 1+1 → square 4
  g.apply(opt(g, 'pass')); g.apply(opt(g, 'end'));
  g.apply(0); // third double
  assert.equal(s.players[0].pos, 10);
  assert.ok(s.players[0].jail);
  assert.equal(s.current, 1);
});

test('three missed doubles: one more round in Detention Grid, then out for free', () => {
  const r = createRng(3);
  const queue = [];
  const g = mk({ seats: ['red', 'blue'], rng: { ...r, int: (a, b) => (queue.length ? queue.shift() : r.int(a, b)) }, rules: { council: false } });
  const s = g.state;
  const red = s.players[0];
  red.pos = 10; red.jail = true; red.jailTries = 0;
  s.phase = 'jail';
  const toRed = () => { while (s.current !== 0 || !['jail', 'roll'].includes(s.phase)) g.apply(g.botChoice()); };
  for (let t = 1; t <= 3; t++) {
    toRed();
    assert.equal(g.decision().kind, 'jail', `try ${t}`);
    const cash = red.cash;
    queue.push(1, 2);
    g.apply(opt(g, 'roll'));
    assert.ok(red.jail, `still detained after try ${t}`);
    assert.equal(red.pos, 10);
    assert.equal(red.cash, cash, 'a missed double costs nothing');
  }
  const cash = red.cash;
  toRed();
  assert.equal(g.decision().kind, 'roll', 'free to roll on the turn after the third miss');
  assert.equal(red.jail, false);
  assert.equal(red.jailTries, 0);
  assert.equal(red.cash, cash, 'leaving after the wait is free');
  queue.push(2, 3);
  g.apply(0);
  assert.equal(red.pos, 15);
});

test('a double rolled in Detention Grid leaves it and moves', () => {
  const r = createRng(3);
  const queue = [];
  const g = mk({ seats: ['red', 'blue'], rng: { ...r, int: (a, b) => (queue.length ? queue.shift() : r.int(a, b)) }, rules: { council: false } });
  const s = g.state;
  const red = s.players[0];
  red.pos = 10; red.jail = true; red.jailTries = 2;
  s.phase = 'jail';
  const cash = red.cash;
  queue.push(3, 3);
  g.apply(opt(g, 'roll'));
  assert.equal(red.jail, false);
  assert.equal(red.pos, 16);
  assert.equal(red.cash, cash);
});

test('debt forces sales; bankruptcy hands cash to the creditor', () => {
  const g = createGame({ seats: ['red', 'blue', 'green'], rng: scripted([4, 2, 4]), rules: { council: false } });
  const s = g.state;
  for (const i of DISTRICT_SQUARES[1]) s.owner[i] = 1;
  s.apts[6] = 4; s.apts[7] = 4; s.apts[8] = 4; s.apts[9] = 4; // fee 9 × 25 = 225
  s.permits[1][1] = true;
  s.players[0].cash = 100;
  s.owner[1] = 0; // red can sell The Rustline square for 30
  g.apply(0);
  // 100 + 30 < 225 → bankrupt right away
  assert.ok(s.players[0].out);
  assert.equal(s.owner[1], -1);
  assert.equal(s.players[1].cash, 1500 + 130);
  assert.equal(s.current, 1);

  const h = createGame({ seats: ['red', 'blue'], rng: scripted([4, 2, 4]), rules: { council: false } });
  for (const i of DISTRICT_SQUARES[1]) h.state.owner[i] = 1;
  h.state.apts.fill(0); h.state.apts[6] = 1; // fee 36
  h.state.permits[1][1] = true;
  h.state.players[0].cash = 10;
  h.state.owner[36] = 0; // Crown Spire square, sells for 175
  h.apply(0);
  assert.equal(h.state.phase, 'debt');
  assert.equal(h.decision().seat, 0);
  h.apply(0);
  assert.equal(h.state.players[0].cash, 10 + 175 - 36);
  assert.equal(h.state.owner[36], -1);
});

test('trading: marketplace square opens one offer, rival accepts or times out', () => {
  const g = mk({ seats: ['red', 'blue'], rng: scripted([4, 6, 4]), rules: { council: false, trading: 'exchange' } });
  const s = g.state;
  s.players[0].pos = 10;
  s.owner[1] = 0; s.owner[2] = 1;
  g.apply(0); // 6+4 → 20 Rooftop Lounge
  assert.equal(s.players[0].pos, 20);
  assert.ok(s.tradeAvailable);
  g.apply(opt(g, 'trade'));
  g.apply(g.decision().options.findIndex((o) => o.data === 1)); // blue
  g.apply(g.decision().options.findIndex((o) => o.data === 2)); // want Junk Clinic
  g.apply(g.decision().options.findIndex((o) => o.data === 1)); // give Scrap Kitchen
  g.apply(g.decision().options.findIndex((o) => o.data === 50)); // add 50
  const d = g.decision();
  assert.equal(d.seat, 1);
  assert.equal(g.timeoutChoice(), 1, 'timeout declines');
  g.apply(opt(g, 'accept'));
  assert.equal(s.owner[2], 0);
  assert.equal(s.owner[1], 1);
  assert.equal(s.players[0].cash, 1450);
  assert.ok(!s.tradeAvailable);
  assert.ok(g.decision().options[4].disabled, 'only one trade per trigger');
});

test('trading: payday trigger, and off', () => {
  const g = mk({ seats: ['red', 'blue'], rng: scripted([4, 2, 3]), rules: { council: false, trading: 'payday' } });
  g.state.players[0].pos = 38;
  g.apply(0); // passes Payday → square 3
  g.apply(opt(g, 'pass'));
  assert.ok(g.state.tradeAvailable);
  const h = mk({ seats: ['red', 'blue'], rng: scripted([4, 2, 3]), rules: { council: false, trading: 'off' } });
  h.state.players[0].pos = 38;
  h.apply(0);
  h.apply(opt(h, 'pass'));
  assert.ok(!h.state.tradeAvailable);
});

test('timeouts take the safe option', () => {
  const g = mk({ seats: ['red', 'blue'], rng: scripted([4, 1, 2]), rules: { council: false } });
  g.apply(0); // → 3, buy
  assert.equal(g.decision().options[g.timeoutChoice()].alias, 'pass');
  g.apply(g.timeoutChoice());
  assert.equal(g.decision().options[g.timeoutChoice()].alias, 'end');
});

test('City Council: a side vote while play goes on; Glitch is a chat vote seated players skip', () => {
  const g = createGame({ seats: ['red', 'blue'], rng: createRng(3) });
  let opened = 0;
  let applied = 0;
  let sawGlitch = false;
  let seen = null;
  for (let k = 0; k < 4000 && g.decision(); k++) {
    const d = g.decision();
    assert.notEqual(d.kind, 'council', 'play never pauses for the council');
    if (d.kind === 'glitch') { sawGlitch = true; assert.equal(d.seat, null); assert.ok(d.crowd); assert.equal(g.canVote(0, 0), false); }
    g.apply(g.botChoice());
    const sv = g.sideVote();
    if (sv && sv.id !== seen) {
      opened++;
      seen = sv.id;
      assert.equal(sv.options.length, 3);
      assert.match(sv.prompt, /^City Council, round \d+/);
      if (opened % 2) { // chat votes on every other one; the rest take their fallback at the next round
        const before = g.state.effects.length;
        const { log } = g.side('vote', { id: sv.id, index: 1 });
        applied++;
        assert.ok(log.some((l) => l.startsWith('City Council:')));
        assert.equal(g.sideVote(), null);
        assert.ok(g.state.effects.length >= before);
      }
    }
  }
  assert.ok(opened >= 3 && applied >= 2 && sawGlitch);
  // A stale vote id is ignored.
  assert.deepEqual(g.side('vote', { id: -5, index: 0 }), { events: [], log: [] });

  // councilVote 'turn': the old pausing vote still works.
  const h = createGame({ seats: ['red', 'blue'], rng: createRng(3), rules: { councilVote: 'turn' } });
  let paused = false;
  for (let k = 0; k < 4000 && h.decision() && !paused; k++) {
    if (h.decision().kind === 'council') paused = true;
    else h.apply(h.botChoice());
  }
  assert.ok(paused);
  assert.equal(h.sideVote(), null);
});

test('backers arrive through side(), and bankrupt seats cannot be backed', () => {
  const g = createGame({ seats: ['red', 'blue', 'green'], rng: createRng(4) });
  g.side('backers', { counts: [2, 0, 5] });
  assert.deepEqual(g.state.backers, [2, 0, 5]);
  g.state.players[1].out = true;
  assert.equal(g.canBack(1), false);
  assert.equal(g.canBack(0), true);
});

test('backer wheel: no backers, no spin; winner gets double payday', () => {
  const g = createGame({ seats: ['red', 'blue'], rng: createRng(9), rules: { council: false, maxRounds: 30 } });
  let spins = 0;
  for (let k = 0; k < 3000 && g.decision(); k++) {
    const { events } = g.apply(g.botChoice());
    spins += events.filter((e) => e.type === 'wheel').length;
  }
  assert.equal(spins, 0);

  const h = createGame({ seats: ['red', 'blue'], rng: createRng(9), rules: { council: false, maxRounds: 30 } });
  h.setBackers([0, 5]);
  let doubled = false;
  for (let k = 0; k < 6000 && h.decision(); k++) {
    const { events } = h.apply(h.botChoice());
    for (const e of events) {
      if (e.type === 'wheel') { spins++; assert.equal(e.winner, 1); }
      if (e.type === 'collect' && e.why === 'payday' && e.amount >= 400) doubled = true;
    }
  }
  assert.ok(spins > 0 && doubled);
});

test('rejoin only when the mode allows it', () => {
  const g = createGame({ seats: ['red', 'blue', 'green'], rng: createRng(1), rules: { rejoin: false } });
  g.state.players[2].out = true;
  assert.equal(g.rejoin(2), false);
  const h = createGame({ seats: ['red', 'blue', 'green'], rng: createRng(1), rules: { rejoin: true } });
  h.state.players[2].out = true; h.state.out.push(2);
  assert.equal(h.rejoin(2), true);
  assert.equal(h.state.players[2].cash, 750);
  assert.equal(h.state.players[2].pos, 0);
});

test('board data matches the design doc', () => {
  assert.equal(SQUARES.length, 40);
  assert.equal(SQUARES.filter((q) => q.kind === 'property').length, 32);
  assert.deepEqual(TYPE_SQUARES.transit, [4, 9, 14, 19, 24, 29, 34, 39]);
  assert.equal(SQUARES[36].price, 350);
});

test('district permits: City Levy offers one, before owning the district', () => {
  const g = mk({ seats: ['red', 'blue'], rng: scripted([4, 2, 3]), rules: { council: false } });
  const s = g.state;
  s.players[0].pos = 30; s.players[0].jail = false;
  g.apply(0); // 2+3 → 35 City Levy
  assert.equal(s.players[0].pos, 35);
  assert.equal(s.phase, 'permit');
  assert.equal(s.players[0].cash, 1500 - 150);
  const k = g.decision().options.findIndex((o) => o.data === 7);
  assert.equal(g.timeoutChoice(), g.decision().options.length - 1, 'timeout = no thanks');
  g.apply(k);
  assert.ok(s.permits[0][7]);
  assert.equal(s.players[0].cash, 1500 - 150 - 350);
  assert.equal(s.phase, 'build');
});

test('district permits: a voucher card is kept and used in a build phase', () => {
  const g = mk({ seats: ['red', 'blue'], rng: createRng(1), rules: { council: false } });
  const s = g.state;
  s.players[0].voucher = 1;
  s.phase = 'build';
  const k = g.decision().options.findIndex((o) => o.alias === 'permit');
  assert.ok(!g.decision().options[k].disabled);
  g.apply(k);
  assert.equal(s.phase, 'permit');
  g.apply(g.decision().options.findIndex((o) => o.data === 0));
  assert.ok(s.permits[0][0]);
  assert.equal(s.players[0].voucher, 0);
  assert.equal(s.players[0].cash, 1500 - 60);
  assert.ok(g.decision().options[k].disabled);
});

test('permits off: district control works without one', () => {
  const g = createGame({ seats: ['red', 'blue'], rng: createRng(1), rules: { permits: false } });
  for (const i of DISTRICT_SQUARES[1]) g.state.owner[i] = 0;
  assert.equal(g.fee(6), 18);
});

test('save and continue: a restored game plays on exactly like the original', () => {
  const a = createGame({ seats: SEATS.slice(0, 4), rng: createRng(77), rules: { maxRounds: 15, trading: 'both' } });
  for (let k = 0; k < 300; k++) a.apply(a.botChoice());
  const snapshot = a.save();
  assert.match(a.saveLabel(), /^Round \d+ \/ 15$/);
  // A twin of the original game, and a restored copy whose RNG state the session would restore.
  const rngA = createRng(77);
  const rngB = createRng(77);
  const a2 = createGame({ seats: SEATS.slice(0, 4), rng: rngA, rules: { maxRounds: 15, trading: 'both' } });
  for (let k = 0; k < 300; k++) a2.apply(a2.botChoice());
  rngB.setState(rngA.getState());
  const b = createGame({ seats: SEATS.slice(0, 4), rng: rngB, rules: { maxRounds: 15, trading: 'both' }, saved: snapshot });
  assert.deepEqual(JSON.parse(JSON.stringify(b.state)), JSON.parse(JSON.stringify(snapshot)));
  for (let k = 0; k < 400 && a2.decision(); k++) {
    const pick = a2.botChoice();
    assert.equal(b.botChoice(), pick);
    a2.apply(pick); b.apply(pick);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(b.state)), JSON.parse(JSON.stringify(a2.state)));
});

test('an empty build phase ends the turn by itself', () => {
  const g = createGame({ seats: ['red', 'blue'], rng: scripted([4, 1, 2]), rules: { council: false } });
  g.apply(0); // → square 3, buy decision
  g.apply(g.decision().options.findIndex((o) => o.alias === 'pass'));
  assert.equal(g.state.current, 1, 'nothing to build, upgrade or trade → next player');
  const h = createGame({ seats: ['red', 'blue'], rng: scripted([4, 1, 2]), rules: { council: false } });
  h.state.players[0].voucher = 1;
  h.apply(0);
  h.apply(h.decision().options.findIndex((o) => o.alias === 'pass'));
  assert.equal(h.state.phase, 'build', 'a permit voucher keeps the build phase');
});

test('seat status shows cash, detention and bankruptcy', () => {
  const g = createGame({ seats: ['red', 'blue'], rng: createRng(1) });
  assert.equal(g.seatStatus(0), '1,500 cr');
  g.state.players[1].jail = true;
  assert.equal(g.seatStatus(1), '1,500 cr · detained');
  g.state.players[1].out = true;
  assert.equal(g.seatStatus(1), 'bankrupt');
});

test('result lines: net worth for the winner, the gap for everyone else, bankrupt players', () => {
  const g = createGame({ seats: ['red', 'blue', 'green'], rng: createRng(1) });
  const s = g.state;
  s.owner[36] = 0; // red: 1500 + 350
  s.players[1].cash = 1200;
  s.players[2].out = true;
  assert.equal(g.resultLine(0), '1,850 cr net worth');
  assert.equal(g.resultLine(1), '1,200 cr · 650 behind');
  assert.equal(g.resultLine(2), 'bankrupt');
});

test('Data tier 3 as Finance Optimization: Payday ×2, Gold rush included', () => {
  const payday = (rules, goldrush = false) => {
    const g = mk({ seats: ['red', 'blue'], rng: createRng(3), rules });
    const s = g.state;
    for (const i of TYPE_SQUARES.data.slice(0, 6)) s.owner[i] = 0;
    s.bought[0][2] = 3; // Data is TYPES[2]
    assert.equal(g.tier(0, 'data'), 3);
    if (goldrush) s.effects.push({ kind: 'goldrush', until: 99 });
    s.players[0].pos = 38; // any roll passes Payday Uplink
    const { events } = g.apply(g.decision().options.findIndex((o) => o.alias === 'roll'));
    return events.find((e) => e.type === 'collect' && e.why === 'payday')?.amount;
  };
  assert.equal(payday({ dataPerk: 'pick' }), 200);
  assert.equal(payday({ dataPerk: 'payday' }), 400);
  assert.equal(payday({}), 400, 'Finance Optimization is the default');
  assert.equal(payday({ dataPerk: 'payday' }, true), 600);
  assert.equal(payday({ dataPerk: 'pick' }, true), 300);
});
