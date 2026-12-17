// Blackjack against the house: every player plays their own hands against the dealer, with play
// chips only — never real money. A player with no chips left is out; the last player with chips
// wins. The minimum bet doubles every few rounds, so the game always comes to an end.
//
// Table rules: 6-deck shoe (reshuffled when a quarter is left), dealer stands on soft 17,
// blackjack pays 3:2, dealer peeks for blackjack with an Ace or ten-value card showing, double
// on any first two cards (also after a split), split up to 4 hands, split Aces get one card each.
// No insurance, no surrender (keeps every turn short for chat).
//
// Hidden information: only the dealer's face-down card and the shoe are secret. Everybody sees
// the same view (manifest "sharedView": true), so chat players need no private screen. `state`
// holds everything; renderers and phones get viewFor(), and events reveal the face-down card only
// when the dealer turns it over.

import { cardText, rankOf, shuffledShoe } from '../../core/cards.js';

export const DEFAULT_RULES = {
  startChips: 1000,
  minBet: 20,        // table minimum in round 1
  betsEvery: 3,      // rounds per level: the minimum bet doubles
  betChoice: true,   // players choose their bet (false: everyone bets the minimum automatically)
  splits: true,
  decks: 6,
  maxRounds: 30,     // safety net: after this round the most chips wins
};

// Option numbers never change: "!1" is always Hit, "!2" Stand…
export const HIT = 0, STAND = 1, DOUBLE = 2, SPLIT = 3;
const BET_PRESETS = [1, 2, 5, 10];   // × minimum bet; option 5 is All-in
export const ALL_IN = BET_PRESETS.length;
const MAX_HANDS = 4;

// Card values: 2–10 as printed, J/Q/K 10, A 11 (or 1).
export const cardValue = (c) => { const r = rankOf(c); return r <= 8 ? r + 2 : r === 12 ? 11 : 10; };

// { total, soft }: soft = an Ace still counts 11.
export function handValue(cards) {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    if (c < 0) continue;
    total += cardValue(c);
    if (rankOf(c) === 12) aces++;
  }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return { total, soft: aces > 0 };
}

export const isBlackjack = (cards) => cards.length === 2 && handValue(cards).total === 21;
export const totalText = (cards) => { const v = handValue(cards); return v.soft && v.total < 21 ? `soft ${v.total}` : String(v.total); };

export function createGame({ seats, rng, rules: r = {} }) {
  const rules = { ...DEFAULT_RULES, ...r };
  const n = seats.length;
  const state = {
    rules,
    round: 0,
    level: 0,
    minBet: rules.minBet,
    phase: 'bet',          // bet | play | over
    shoe: [],
    shoeSize: 52 * rules.decks,
    dealer: [],            // dealer's cards; dealer[1] stays secret until `revealed`
    revealed: false,
    toAct: -1,             // seat to act
    hand: 0,               // which of their hands
    players: seats.map(() => ({ chips: rules.startChips, out: false, hands: [] })),
    lastResult: null,      // public result of the last round (renderer / HUD)
    eliminated: [],        // [{ seat, round, before }], first out first
    over: false,
  };
  const P = state.players;
  const name = (i) => seats[i];
  const alive = () => P.map((_, i) => i).filter((i) => !P[i].out);
  const draw = () => {
    if (!state.shoe.length) state.shoe = shuffledShoe(rng, rules.decks); // never runs dry mid-round
    return state.shoe.pop();
  };
  const newHand = (cards, bet) => ({ cards, bet, done: false, doubled: false, fromSplit: false, splitAces: false, result: null });

  // ── rounds ──

  function startRound(events, log) {
    const live = alive();
    if (live.length <= 1 || state.round >= rules.maxRounds) { finishGame(events, log); return; }
    state.round += 1;
    const level = Math.floor((state.round - 1) / rules.betsEvery);
    const levelUp = level > state.level;
    state.level = level;
    state.minBet = rules.minBet * 2 ** level;
    state.dealer = [];
    state.revealed = false;
    for (const p of P) p.hands = [];
    events.push({ type: 'round', round: state.round, minBet: state.minBet, levelUp, players: live });
    log.push(`Round ${state.round}: minimum bet ${state.minBet}${levelUp ? ' (bets up!)' : ''}`);
    if (rules.betChoice) {
      state.phase = 'bet';
      state.toAct = live[0];
      state.hand = 0;
      return;
    }
    // Quick tables: everyone bets the minimum (or what they have left).
    for (const i of live) placeBet(i, Math.min(state.minBet, P[i].chips), events);
    deal(events, log);
  }

  function placeBet(i, amount, events) {
    const p = P[i];
    const a = Math.max(1, Math.min(amount, p.chips));
    p.chips -= a;
    p.hands = [newHand([], a)];
    events.push({ type: 'bet', seat: i, amount: a, chips: p.chips, allIn: p.chips === 0 });
  }

  function deal(events, log) {
    if (state.shoe.length < state.shoeSize / 4) {
      state.shoe = shuffledShoe(rng, rules.decks);
      events.push({ type: 'shuffle' });
      log.push('The dealer shuffles a fresh shoe');
    }
    const live = alive();
    for (let k = 0; k < 2; k++) {
      for (const i of live) P[i].hands[0].cards.push(draw());
      state.dealer.push(draw());
    }
    events.push({
      type: 'deal',
      hands: live.map((i) => ({ seat: i, cards: [...P[i].hands[0].cards], bet: P[i].hands[0].bet })),
      dealer: [state.dealer[0], -1],           // the second card is dealt face down
    });
    log.push(`Dealer shows ${cardText(state.dealer[0])}`);
    for (const i of live) if (isBlackjack(P[i].hands[0].cards)) { P[i].hands[0].done = true; events.push({ type: 'blackjack', seat: i }); log.push(`${name(i)} has blackjack!`); }
    // Peek: with an Ace or a ten-value card showing, a dealer blackjack ends the round at once.
    if (cardValue(state.dealer[0]) >= 10) {
      const bj = isBlackjack(state.dealer);
      events.push({ type: 'peek', blackjack: bj });
      if (bj) {
        state.revealed = true;
        events.push({ type: 'reveal', card: state.dealer[1], dealer: [...state.dealer], total: 21, blackjack: true });
        log.push('Dealer has blackjack');
        settle(events, log);
        return;
      }
    }
    state.phase = 'play';
    state.toAct = -1;
    nextTurn(events, log);
  }

  // The next hand that still needs a decision, in seat order; then the dealer.
  function nextTurn(events, log) {
    for (const i of alive()) {
      const k = P[i].hands.findIndex((h) => !h.done);
      if (k !== -1) { state.toAct = i; state.hand = k; return; }
    }
    state.toAct = -1;
    dealerPlays(events, log);
  }

  function dealerPlays(events, log) {
    state.revealed = true;
    const v = handValue(state.dealer);
    events.push({ type: 'reveal', card: state.dealer[1], dealer: [...state.dealer], total: v.total, soft: v.soft });
    log.push(`Dealer turns over ${cardText(state.dealer[1])}: ${totalText(state.dealer)}`);
    // Only draw when someone is still in it (not busted, not already paid as a blackjack).
    const contested = alive().some((i) => P[i].hands.some((h) => handValue(h.cards).total <= 21 && !(isBlackjack(h.cards) && !h.fromSplit)));
    if (contested) {
      while (handValue(state.dealer).total < 17) {
        const c = draw();
        state.dealer.push(c);
        const t = handValue(state.dealer);
        events.push({ type: 'dealerHit', card: c, total: t.total, soft: t.soft, bust: t.total > 21 });
        log.push(`Dealer draws ${cardText(c)}: ${totalText(state.dealer)}${t.total > 21 ? ' — bust!' : ''}`);
      }
    }
    settle(events, log);
  }

  function settle(events, log) {
    const d = handValue(state.dealer).total;
    const dealerBJ = isBlackjack(state.dealer);
    const results = [];
    for (const i of alive()) {
      const p = P[i];
      p.before = p.chips + p.hands.reduce((s, h) => s + h.bet, 0);
      for (const [k, h] of p.hands.entries()) {
        const t = handValue(h.cards).total;
        const natural = isBlackjack(h.cards) && !h.fromSplit; // 21 after a split is just 21
        let outcome, back;
        if (t > 21) { outcome = 'bust'; back = 0; }
        else if (natural && !dealerBJ) { outcome = 'blackjack'; back = h.bet + Math.floor(h.bet * 3 / 2); }
        else if (dealerBJ) { outcome = natural ? 'push' : 'lose'; back = natural ? h.bet : 0; }
        else if (d > 21 || t > d) { outcome = 'win'; back = h.bet * 2; }
        else if (t === d) { outcome = 'push'; back = h.bet; }
        else { outcome = 'lose'; back = 0; }
        p.chips += back;
        h.result = outcome;
        results.push({ seat: i, hand: k, outcome, bet: h.bet, net: back - h.bet, total: t, natural });
      }
    }
    events.push({ type: 'settle', round: state.round, minBet: state.minBet, dealerTotal: d, dealerBust: d > 21, dealerBlackjack: dealerBJ, results, chips: P.map((p) => p.chips) });
    for (const res of results) {
      const word = { blackjack: `blackjack! +${res.net}`, win: `wins ${res.net}`, push: 'push', lose: `loses ${-res.net}`, bust: `busts, −${-res.net}` }[res.outcome];
      log.push(`${name(res.seat)}${P[res.seat].hands.length > 1 ? ` (hand ${res.hand + 1})` : ''} ${word}`);
    }
    state.lastResult = { round: state.round, dealer: [...state.dealer], dealerTotal: d, results };
    // Out of chips = out of the game. The one who had less going into the round goes out first.
    const busted = alive().filter((i) => P[i].chips === 0).sort((a, b) => P[a].before - P[b].before);
    for (const i of busted) {
      P[i].out = true;
      state.eliminated.push({ seat: i, round: state.round, before: P[i].before });
      events.push({ type: 'out', seat: i, place: alive().length + 1 });
      log.push(`${name(i)} is out of chips`);
    }
    state.toAct = -1;
    startRound(events, log);
  }

  function finishGame(events, log) {
    state.over = true;
    state.phase = 'over';
    state.toAct = -1;
    const winner = ranking()[0];
    const timeUp = alive().length > 1;
    events.push({ type: 'gameover', winner, timeUp });
    log.push(timeUp ? `Last round played — ${name(winner)} wins with the most chips!` : `${name(winner)} is the last one with chips and wins!`);
  }

  // ── decisions ──

  const hand = () => P[state.toAct]?.hands[state.hand];
  const canDouble = (h, p) => h.cards.length === 2 && !h.splitAces && p.chips >= h.bet;
  const canSplit = (h, p) => rules.splits && h.cards.length === 2 && cardValue(h.cards[0]) === cardValue(h.cards[1])
    && p.hands.length < MAX_HANDS && p.chips >= h.bet && !h.splitAces;
  const betAmounts = (p) => BET_PRESETS.map((m) => m * state.minBet);

  function decision() {
    if (state.over || state.toAct < 0) return null;
    const i = state.toAct;
    const p = P[i];
    if (state.phase === 'bet') {
      const amounts = betAmounts(p);
      const short = p.chips <= state.minBet;
      const hidden = [];
      // !bet 70 → hidden options for every multiple of the minimum (up to 60 of them)
      for (let k = 1; k <= Math.min(60, Math.floor(p.chips / state.minBet)); k++) hidden.push({ label: `Bet ${k * state.minBet}`, alias: `bet${k * state.minBet}`, hidden: true, data: { bet: k * state.minBet } });
      return {
        seat: i,
        kind: 'bet',
        layout: 'list',
        hint: 'Tap your bet below',
        prompt: `Round ${state.round} · place your bet · minimum ${state.minBet} · you have ${p.chips}`,
        options: [
          ...amounts.map((a, k) => ({ label: `Bet ${a}`, alias: k === 0 ? 'min' : undefined, disabled: a >= p.chips && !(k === 0 && short), data: { bet: a } })),
          { label: `All-in (${p.chips})`, alias: 'allin', data: { bet: p.chips } },
          ...hidden,
        ],
      };
    }
    const h = hand();
    const up = state.dealer[0];
    const many = p.hands.length > 1;
    return {
      seat: i,
      kind: 'play',
      layout: 'list',
      hint: 'Tap your move below',
      prompt: `${many ? `Hand ${state.hand + 1} of ${p.hands.length} · ` : ''}${totalText(h.cards)} vs dealer ${cardText(up)} · bet ${h.bet} · you have ${p.chips}`,
      options: [
        { label: 'Hit', alias: 'hit' },
        { label: 'Stand', alias: 'stand' },
        { label: `Double (+${h.bet})`, alias: 'double', disabled: !canDouble(h, p) },
        ...(rules.splits ? [{ label: `Split (+${h.bet})`, alias: 'split', disabled: !canSplit(h, p) }] : []),
      ],
    };
  }

  function apply(index) {
    const d = decision();
    const opt = d?.options[index];
    if (!opt || opt.disabled) throw new Error('not a legal choice');
    const events = [];
    const log = [];
    const i = state.toAct;
    const p = P[i];
    if (state.phase === 'bet') {
      placeBet(i, opt.data.bet, events);
      log.push(`bets ${opt.data.bet}${p.chips === 0 ? ' (all-in)' : ''}`);
      const next = alive().find((j) => j > i && !P[j].hands.length);
      if (next !== undefined) { state.toAct = next; return { events, log }; }
      deal(events, log);
      return { events, log };
    }
    const k = state.hand;
    const h = p.hands[k];
    const total = () => handValue(h.cards);
    if (index === HIT || index === DOUBLE) {
      if (index === DOUBLE) { p.chips -= h.bet; h.bet *= 2; h.doubled = true; }
      const c = draw();
      h.cards.push(c);
      const t = total();
      events.push({ type: index === DOUBLE ? 'double' : 'hit', seat: i, hand: k, card: c, total: t.total, soft: t.soft, bust: t.total > 21, bet: h.bet, chips: p.chips });
      log.push(`${index === DOUBLE ? `doubles to ${h.bet}, ` : 'hits, '}draws ${cardText(c)}: ${totalText(h.cards)}${t.total > 21 ? ' — bust!' : ''}`);
      if (t.total >= 21 || index === DOUBLE) h.done = true;
    } else if (index === STAND) {
      h.done = true;
      events.push({ type: 'stand', seat: i, hand: k, total: total().total });
      log.push(`stands on ${totalText(h.cards)}`);
    } else if (index === SPLIT) {
      p.chips -= h.bet;
      const aces = rankOf(h.cards[0]) === 12;
      const second = newHand([h.cards.pop()], h.bet);
      h.fromSplit = second.fromSplit = true;
      h.splitAces = second.splitAces = aces;
      h.cards.push(draw());
      second.cards.push(draw());
      p.hands.splice(k + 1, 0, second);
      for (const hh of [h, second]) if (aces || handValue(hh.cards).total === 21) hh.done = true;
      events.push({ type: 'split', seat: i, hand: k, hands: p.hands.map((hh) => ({ cards: [...hh.cards], bet: hh.bet })), chips: p.chips, aces });
      log.push(`splits${aces ? ' Aces (one card each)' : ''}: ${totalText(h.cards)} and ${totalText(second.cards)}`);
    }
    nextTurn(events, log);
    return { events, log };
  }

  // !hit / !h, !stand / !s, !double / !dd, !split, !bet 50, !allin, !min
  function command(alias, arg) {
    if (state.phase === 'bet') {
      const d = decision();
      if (!d) return -1;
      if (alias === 'allin' || alias === 'shove') return ALL_IN;
      if (alias === 'min') return 0;
      if (alias === 'bet') {
        const want = parseInt(arg, 10);
        if (!Number.isFinite(want)) return -1;
        if (want >= P[state.toAct].chips) return ALL_IN;
        const k = Math.min(60, Math.max(1, Math.floor(want / state.minBet))) * state.minBet;
        return d.options.findIndex((o) => o.hidden && o.data.bet === k);
      }
      return -1;
    }
    const map = { hit: HIT, h: HIT, stand: STAND, s: STAND, stay: STAND, double: DOUBLE, dd: DOUBLE, split: SPLIT };
    const at = map[alias];
    return at === undefined || (at === SPLIT && !rules.splits) ? -1 : at;
  }

  // Time ran out: bet the minimum; at the table a bot plays the hand (basic strategy).
  function timeoutChoice() {
    if (state.phase === 'bet' && state.toAct >= 0) return 0;
    return undefined;
  }

  // ── bots: basic strategy (dealer stands on soft 17, double after split allowed) ──

  function strategy(h, p) {
    const up = cardValue(state.dealer[0]);          // 2–11
    const v = handValue(h.cards);
    const dbl = canDouble(h, p);
    if (canSplit(h, p)) {
      const pv = cardValue(h.cards[0]);
      const split = pv === 11 || pv === 8
        || (pv === 9 && up !== 7 && up < 10)
        || (pv === 7 && up <= 7)
        || (pv === 6 && up <= 6)
        || (pv === 4 && (up === 5 || up === 6))
        || ((pv === 2 || pv === 3) && up <= 7);
      if (split) return SPLIT;
    }
    if (v.soft && v.total < 21) {
      const t = v.total;
      if (t >= 19) return t === 19 && up === 6 && dbl ? DOUBLE : STAND;
      if (t === 18) { if (up >= 3 && up <= 6 && dbl) return DOUBLE; return up <= 8 ? STAND : HIT; }
      if (t === 17) return up >= 3 && up <= 6 && dbl ? DOUBLE : HIT;
      if (t >= 15) return up >= 4 && up <= 6 && dbl ? DOUBLE : HIT;
      return up >= 5 && up <= 6 && dbl ? DOUBLE : HIT;
    }
    const t = v.total;
    if (t >= 17) return STAND;
    if (t >= 13) return up <= 6 ? STAND : HIT;
    if (t === 12) return up >= 4 && up <= 6 ? STAND : HIT;
    if (t === 11) return up <= 10 && dbl ? DOUBLE : HIT;
    if (t === 10) return up <= 9 && dbl ? DOUBLE : HIT;
    if (t === 9) return up >= 3 && up <= 6 && dbl ? DOUBLE : HIT;
    return HIT;
  }

  function botChoice() {
    const d = decision();
    if (!d) return 0;
    const i = state.toAct;
    const p = P[i];
    if (state.phase === 'bet') {
      if (p.chips <= state.minBet) return ALL_IN;
      // a little personality, the same every time in the same spot
      const mood = ((state.round * 37 + i * 11 + p.chips) % 100) / 100;
      const ok = (k) => !d.options[k].disabled;
      if (mood < 0.12 && ok(2)) return 2;
      if (p.chips >= 20 * state.minBet && mood < 0.6 && ok(1)) return 1;
      return 0;
    }
    const pick = strategy(hand(), p);
    return d.options[pick] && !d.options[pick].disabled ? pick : (handValue(hand().cards).total >= 17 ? STAND : HIT);
  }

  // Winner first: still in by chips, then the ones out, last out first (same round: who had more).
  function ranking() {
    const standing = alive().sort((a, b) => P[b].chips - P[a].chips || a - b);
    const out = [...state.eliminated].sort((a, b) => b.round - a.round || b.before - a.before).map((e) => e.seat);
    return [...standing, ...out];
  }

  // Only possible when the last round ends with the leaders on exactly the same chips.
  function isDraw() {
    const live = alive();
    if (!state.over || live.length < 2) return false;
    const top = Math.max(...live.map((i) => P[i].chips));
    return live.filter((i) => P[i].chips === top).length > 1;
  }

  // Everybody sees the same table: the dealer's second card stays face down (−1) until revealed.
  function viewFor(seat = null) {
    return {
      rules,
      round: state.round,
      level: state.level,
      minBet: state.minBet,
      phase: state.phase,
      toAct: state.toAct,
      hand: state.hand,
      over: state.over,
      you: seat,
      shoeLeft: state.shoe.length,
      shoeSize: state.shoeSize,
      dealer: state.dealer.map((c, k) => (k === 1 && !state.revealed ? -1 : c)),
      dealerTotal: state.dealer.length ? handValue(state.revealed ? state.dealer : state.dealer.slice(0, 1)).total : 0,
      revealed: state.revealed,
      lastResult: state.lastResult,
      players: P.map((p) => ({
        chips: p.chips,
        out: p.out,
        hands: p.hands.map((h) => ({ cards: [...h.cards], bet: h.bet, done: h.done, doubled: h.doubled, result: h.result, total: handValue(h.cards).total, text: h.cards.length ? totalText(h.cards) : '' })),
      })),
    };
  }

  startRound([], []);

  return { state, decision, apply, command, botChoice, timeoutChoice, ranking, isDraw, viewFor };
}

// What the dock / phone / Twitch extension shows its player: their hands, the dealer, the numbers.
export function privateSummary(view) {
  const me = view.players?.[view.you];
  if (!me) return null;
  const card = (c) => ({ text: cardText(c), red: Math.floor(c / 13) === 1 || Math.floor(c / 13) === 2 });
  const active = view.toAct === view.you ? view.hand : -1;
  const hands = me.hands.filter((h) => h.cards.length);
  const title = me.out ? 'You are out' : !hands.length ? (me.hands.length ? `Bet ${me.hands[0].bet}` : 'Place your bet')
    : hands.map((h, k) => `${hands.length > 1 ? `${k === active ? '▶ ' : ''}` : ''}${h.text}${h.result ? ` (${h.result})` : ''}`).join(' · ');
  return {
    title,
    cards: hands[active >= 0 ? active : 0]?.cards.filter((c) => c >= 0).map(card) ?? [],
    board: view.dealer.map((c) => (c >= 0 ? card(c) : { text: '?', red: false })),
    facts: [
      ['Chips', me.chips],
      ['Bet', me.hands.reduce((s, h) => s + h.bet, 0)],
      ['Dealer', view.dealer.length ? (view.revealed ? view.dealerTotal : `${view.dealerTotal} + ?`) : '–'],
      ['Min bet', view.minBet],
      ['Round', view.round],
    ],
  };
}
