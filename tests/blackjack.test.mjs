// Blackjack: hand values, payouts, splits, doubles, the dealer's rules, elimination and the
// hidden dealer card (never in a view or an event before the dealer turns it over).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, handValue, isBlackjack, cardValue, HIT, STAND, DOUBLE, SPLIT, ALL_IN } from '../games/blackjack/logic.js';

function rng(seed) { let s = seed >>> 0; return { next: () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296, int(a, b) { return a + Math.floor(this.next() * (b - a + 1)); } }; }
// Card numbers: rank = c % 13 (0 = 2 … 8 = 10, 9 J, 10 Q, 11 K, 12 A), suit = c / 13.
const C = { 2: 0, 3: 1, 4: 2, 5: 3, 6: 4, 7: 5, 8: 6, 9: 7, 10: 8, J: 9, Q: 10, K: 11, A: 12 };
const card = (r, suit = 0) => C[r] + 13 * suit;

// A game whose next cards are exactly `cards` (in deal order), with plenty of shoe left.
function rigged(cards, { seats = ['a', 'b'], rules = {} } = {}) {
  const g = createGame({ seats, rng: rng(1), rules: { betChoice: true, ...rules } });
  const filler = Array.from({ length: 200 }, (_, k) => card(2 + (k % 5), k % 4));
  g.state.shoe = [...filler, ...[...cards].reverse()];
  return g;
}
const betAll = (g, amount) => { while (g.state.phase === 'bet') { const d = g.decision(); g.apply(d.options.findIndex((o) => o.data?.bet === amount)); } };

test('hand values: aces count 11 or 1, soft totals, blackjack', () => {
  assert.deepEqual(handValue([card('A'), card(6)]), { total: 17, soft: true });
  assert.deepEqual(handValue([card('A'), card(6), card(10)]), { total: 17, soft: false });
  assert.deepEqual(handValue([card('A'), card('A'), card(9)]), { total: 21, soft: true });
  assert.equal(handValue([card('K'), card('Q'), card(5)]).total, 25);
  assert.equal(isBlackjack([card('A'), card('J')]), true);
  assert.equal(isBlackjack([card(7), card(7), card(7)]), false);
  assert.equal(cardValue(card('Q')), 10);
  assert.equal(handValue([card('A'), -1]).total, 11, 'face-down cards (−1) count nothing');
});

test('blackjack pays 3:2, a win 1:1, a push returns the bet', () => {
  // deal order: a1, b1, dealer up, a2, b2, dealer hole
  const g = rigged([card('A'), card(10), card(9), card('K'), card(9), card(8)]);
  betAll(g, 20);
  // a: blackjack (done), b: 19 vs dealer 9+8 = 17 → b stands
  assert.equal(g.decision().seat, 1);
  const r = g.apply(STAND);
  const settle = r.events.find((e) => e.type === 'settle');
  assert.deepEqual(settle.results.map((x) => [x.seat, x.outcome, x.net]), [[0, 'blackjack', 30], [1, 'win', 20]]);
  assert.deepEqual(settle.chips, [1030, 1020]);
});

test('dealer stands on soft 17, hits 16; busting pays every standing hand', () => {
  const g = rigged([card(10), card(10), card('A'), card(8), card(9), card(6)]);
  betAll(g, 20);
  g.apply(STAND); g.apply(STAND);
  assert.equal(g.state.lastResult.dealerTotal, 17, 'A+6 = soft 17: the dealer stands');

  const h = rigged([card(10), card(10), card(10), card(8), card(9), card(6), card(10)]);
  betAll(h, 20);
  h.apply(STAND);
  const r = h.apply(STAND);
  const hit = r.events.find((e) => e.type === 'dealerHit');
  assert.equal(hit.total, 26);
  assert.equal(hit.bust, true);
  assert.deepEqual(r.events.find((e) => e.type === 'settle').results.map((x) => x.outcome), ['win', 'win']);
});

test('double: one card, twice the bet; disabled without the chips', () => {
  const g = rigged([card(6), card(10), card(9), card(5), card(9), card(8), card(10)]);
  betAll(g, 20);
  // a: 11 vs 9 → double, draws 10 = 21
  const r = g.apply(DOUBLE);
  const dbl = r.events.find((e) => e.type === 'double');
  assert.equal(dbl.total, 21);
  assert.equal(dbl.bet, 40);
  assert.equal(g.decision().seat, 1, 'a doubled: their turn is over');
  const out = g.apply(STAND).events.find((e) => e.type === 'settle').results;
  assert.deepEqual(out[0], { seat: 0, hand: 0, outcome: 'win', bet: 40, net: 40, total: 21, natural: false });

  const poor = rigged([card(6), card(10), card(9), card(5), card(9), card(8)]);
  betAll(poor, 20);
  poor.state.players[0].chips = 10;
  assert.equal(poor.decision().options[DOUBLE].disabled, true);
});

test('split: two hands with their own bets, each played in turn; split aces get one card', () => {
  // a: 8 8 vs dealer 6 → split; new cards 3 and 10
  const g = rigged([card(8), card(10), card(6), card(8, 1), card(10), card(10), card(3), card(10, 2), card(9)]);
  betAll(g, 20);
  const d = g.decision();
  assert.equal(d.options[SPLIT].disabled, false);
  const r = g.apply(SPLIT);
  const sp = r.events.find((e) => e.type === 'split');
  assert.deepEqual(sp.hands.map((h) => h.cards.length), [2, 2]);
  assert.equal(sp.chips, 1000 - 40);
  assert.equal(g.decision().prompt.startsWith('Hand 1 of 2'), true);
  g.apply(HIT);                    // 8+3 → draws 9 = 20
  assert.equal(g.state.hand, 0, '20: still their decision');
  g.apply(STAND);
  assert.equal(g.state.hand, 1, 'now the second hand');
  g.apply(STAND);                  // 8+10 = 18
  assert.equal(g.decision().seat, 1);

  const aces = rigged([card('A'), card(10), card(6), card('A', 1), card(10), card(10), card(9), card('K')]);
  betAll(aces, 20);
  const ra = aces.apply(SPLIT);
  assert.equal(ra.events.find((e) => e.type === 'split').aces, true);
  assert.equal(aces.decision().seat, 1, 'split aces: one card each, no more decisions');
  const res = aces.apply(STAND).events.find((e) => e.type === 'settle').results.filter((x) => x.seat === 0);
  assert.deepEqual(res.map((x) => x.outcome), ['win', 'win'], 'A+K after a split is 21, not a blackjack (pays 1:1)');
  assert.deepEqual(res.map((x) => x.net), [20, 20]);
});

test('dealer blackjack (peek): the round ends at once, only a player blackjack pushes', () => {
  const g = rigged([card('A'), card(10), card('A', 1), card('K'), card(9), card('Q')]);
  g.apply(0); g.apply(0);          // both bet 20; the deal follows the last bet
  const last = g.state; // round already settled during the bets → next round's bets
  assert.equal(last.round, 2);
  assert.deepEqual(last.lastResult.results.map((x) => x.outcome), ['push', 'lose']);
  assert.equal(last.players[0].chips, 1000);
  assert.equal(last.players[1].chips, 980);
});

test('the face-down dealer card never shows up in a view or an event before it is turned over', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const g = createGame({ seats: ['a', 'b', 'c'], rng: rng(seed), rules: {} });
    let guard = 0;
    while (g.decision() && guard++ < 4000) {
      const hole = g.state.dealer[1];
      const hidden = g.state.dealer.length >= 2 && !g.state.revealed;
      if (hidden) {
        for (const seat of [null, 0, 1, 2]) {
          const v = g.viewFor(seat);
          assert.equal(v.dealer[1], -1);
          assert.equal('shoe' in v, false, 'the shoe never leaves the host');
        }
      }
      const r = g.apply(g.botChoice());
      for (const e of r.events) {
        if (e.type === 'deal') assert.equal(e.dealer[1], -1);
        if (hidden && e.type !== 'reveal' && e.type !== 'settle' && e.type !== 'dealerHit' && e.type !== 'round' && e.type !== 'out' && e.type !== 'gameover' && e.type !== 'bet' && e.type !== 'deal' && e.type !== 'shuffle') {
          assert.equal(JSON.stringify(e).includes(`"card":${hole}`) && e.type !== 'hit' && e.type !== 'double', false, `${e.type} leaks the hole card`);
        }
      }
    }
  }
});

test('bets: presets, !bet 70, all-in; out of chips means out; last one standing wins', () => {
  const g = createGame({ seats: ['a', 'b', 'c'], rng: rng(5), rules: {} });
  const d = g.decision();
  assert.deepEqual(d.options.filter((o) => !o.hidden).map((o) => o.label), ['Bet 20', 'Bet 40', 'Bet 100', 'Bet 200', 'All-in (1000)']);
  assert.equal(g.command('bet', '70'), d.options.findIndex((o) => o.hidden && o.data.bet === 60), '!bet 70 → 60 (multiples of the minimum)');
  assert.equal(g.command('bet', '5000'), ALL_IN);
  assert.equal(g.command('allin'), ALL_IN);
  // play many seeded games to the end: always a single winner, ranking covers everyone once
  for (let seed = 1; seed <= 120; seed++) {
    const h = createGame({ seats: ['a', 'b', 'c', 'd'], rng: rng(seed), rules: {} });
    let guard = 0;
    while (h.decision() && guard++ < 20000) h.apply(h.botChoice());
    assert.equal(h.state.over, true, `seed ${seed} finished`);
    const rank = h.ranking();
    assert.deepEqual([...rank].sort(), [0, 1, 2, 3]);
    const alive = h.state.players.filter((p) => !p.out).length;
    assert.ok(alive === 1 || h.state.round === h.state.rules.maxRounds || alive === 0);
    assert.ok(h.state.round <= 30);
  }
});

test('quick tables: no betting step, no split option, everyone bets the minimum', () => {
  const g = createGame({ seats: ['a', 'b'], rng: rng(3), rules: { betChoice: false, splits: false, startChips: 500, minBet: 25 } });
  const d = g.decision();
  assert.equal(d.kind, 'play');
  assert.deepEqual(d.options.map((o) => o.label.split(' ')[0]), ['Hit', 'Stand', 'Double']);
  assert.equal(g.state.players[0].hands[0].bet, 25);
  assert.equal(g.command('split'), -1);
});
