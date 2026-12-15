// Megacity Tycoon rules — pure logic, no graphics. Implements the Game API (docs/GAME_API.md).
// Design doc: "Megacity Tycoon — game design" (Claude Docs). Numbers are draft values for the
// bot simulations (tools/sim-megacity.mjs).
//
// Board: 40 squares on an octagon. Corners at 0, 5, … 35; district d (0–7) owns squares
// 5d+1 … 5d+4 in the fixed type order Food, Cybernetics, Data, Transit.

export const TYPES = ['food', 'cyber', 'data', 'transit'];
export const TYPE_NAMES = { food: 'Food & Supply', cyber: 'Cybernetics', data: 'Data', transit: 'Transit' };
export const TIER_NAMES = {
  food: ['Food Distribution', 'Franchise', 'Supply Monopoly'],
  cyber: ['Certification', 'Patent', 'Enhancement Standard'],
  data: ['Data Nodes', 'AI Integration', 'Finance Optimization'],
  transit: ['Logistics', 'Automation', 'Transit Grid'],
};

export const DISTRICTS = [
  { name: 'The Rustline', price: 60, props: ['Scrap Kitchen', 'Junk Clinic', 'Copper Relay', 'Rail Yard'] },
  { name: 'Sprawl Docks', price: 90, props: ['Fish Market', 'Dock Ripperdoc', 'Cargo Ledger', 'Ferry Pier'] },
  { name: 'Undergrid', price: 120, props: ['Noodle Stall', 'Back-Alley Implants', 'Pirate Node', 'Metro Tunnel'] },
  { name: 'Neon Bazaar', price: 160, props: ['Street Food Row', 'Chrome Bazaar', 'Ad Billboard', 'Hover Taxi Rank'] },
  { name: 'Pulse District', price: 200, props: ['Club Kitchen', 'Reflex Studio', 'Stream Hub', 'Night Line'] },
  { name: 'Glass Quarter', price: 240, props: ['Synth Deli', 'Optics Lab', 'Cloud Vault', 'Glass Tram'] },
  { name: 'Helix Heights', price: 290, props: ['Vertical Farm', 'Gene Clinic', 'Research Core', 'Sky Lift'] },
  { name: 'Crown Spire', price: 350, props: ['Spire Banquet', 'Cortex Institute', 'Central AI', 'Orbital Port'] },
];

export const CORNERS = {
  0: { id: 'payday', name: 'Payday Uplink' },
  5: { id: 'blackmarket', name: 'Black Market' },
  10: { id: 'detention', name: 'Detention Grid' },
  15: { id: 'glitch', name: 'Glitch' },
  20: { id: 'lounge', name: 'Rooftop Lounge' },
  25: { id: 'directive', name: 'Corp Directive' },
  30: { id: 'sweep', name: 'Security Sweep' },
  35: { id: 'levy', name: 'City Levy' },
};

export const SQUARES = Array.from({ length: 40 }, (_, i) => {
  if (i % 5 === 0) return { i, kind: 'corner', ...CORNERS[i] };
  const district = Math.floor(i / 5);
  const t = (i % 5) - 1;
  const d = DISTRICTS[district];
  return { i, kind: 'property', name: d.props[t], district, type: TYPES[t], price: d.price };
});

export const DETENTION = 10;
export const DISTRICT_SQUARES = DISTRICTS.map((_, d) => [1, 2, 3, 4].map((k) => d * 5 + k));
export const TYPE_SQUARES = Object.fromEntries(TYPES.map((t, k) => [t, DISTRICTS.map((_, d) => d * 5 + k + 1)]));

export const CARDS = {
  bm: {
    crate: 'Smuggled crate: collect 100',
    bail: 'Bail Chip: leave Detention Grid for free',
    insider: 'Insider tip: move to the nearest unowned property, buy it at 80%',
    fence: 'Fence: your next property sale pays 100%',
    permit: 'Forged permit: your next apartment costs half',
    voucher: 'Permit voucher: keep it, and buy a district permit in any build phase',
    shield: 'Shield ware: no takeovers on your properties until your next turn',
    baddeal: 'Bad deal: pay 50',
    collector: 'Debt collector: pay 20 per property you own',
  },
  corp: {
    stimulus: 'Stimulus: every player collects 50',
    audit: 'Audit: every player pays 10% of their cash',
    zoning: 'Zoning freeze: no apartments for 1 round',
    merger: 'Merger season: takeovers cost 1.5× for 1 round',
    boom: 'Type boom: one type charges double for 1 round',
    curfew: 'Curfew: the richest player goes to Detention Grid',
  },
  glitch: {
    teleport: 'Teleport: chat picks where you land',
    swap: 'Swap: swap cash with a player chat picks',
    blackout: 'Blackout: one district charges no fees for 1 round',
    overclock: 'Overclock: your next fee received is doubled',
    reverse: 'Reverse: your next roll moves backwards',
    jackpot: 'Jackpot or bust: win 200 or lose 100',
  },
};
const DECKS = {
  bm: ['crate', 'crate', 'bail', 'insider', 'insider', 'fence', 'permit', 'permit', 'shield', 'baddeal', 'baddeal', 'collector'],
  corp: ['stimulus', 'stimulus', 'audit', 'audit', 'zoning', 'zoning', 'merger', 'merger', 'boom', 'boom', 'curfew', 'curfew'],
  glitch: ['teleport', 'teleport', 'swap', 'swap', 'blackout', 'blackout', 'overclock', 'overclock', 'reverse', 'reverse', 'jackpot', 'jackpot'],
};

export const COUNCIL = {
  rentcap: 'Rent cap: fees in {district} are halved',
  construction: 'Construction boom: apartments cost 25% less',
  taxholiday: 'Tax holiday: City Levy charges nothing',
  transitstrike: 'Transit strike: Transit charges no fees',
  dataleak: 'Data leak: Data owners pay 10 per Data property',
  foodshortage: 'Food shortage: Food fees are doubled',
  crackdown: 'Crackdown: no hostile takeovers',
  goldrush: 'Gold rush: Payday pays 300',
};

export const DEFAULT_RULES = {
  startCash: 1500,
  payday: 200,
  goldRushPayday: 300,
  dataPerk: 'payday',        // Data tier 3: 'payday' = Finance Optimization (Payday ×2) | 'pick' = the old Network Dominance (draw 2 cards, keep 1), kept for comparison sims
  baseFee: 0.1,              // base fee = 10% of the price
  fullDistrictMult: 2,
  aptMult: [4, 9, 16, 25],   // district multiplier with 1–4 apartments
  aptCost: 0.5,              // apartment = 50% of the property price
  tierCounts: [2, 4, 6],     // sim: 3/5/7 left type control at 13–15% in 4-player games
  tierCosts: [150, 300, 500],
  tierBonus: [2, 4, 8],      // × base (sim: +1/+2/+4 lost 75% to district control)
  takeoverPremium: 2,
  mergerPremium: 1.5,
  sellRate: 0.5,
  bail: 50,
  detentionTurns: 3,
  levyRate: 0.1,
  levyMin: 50,
  maxRounds: 0,              // 0 = Classic (last player standing)
  trading: 'exchange',       // 'exchange' | 'payday' | 'both' | 'off'
  council: true,
  councilVote: 'side',       // 'side' = chat votes while play goes on (core side votes); 'turn' = play pauses
  glitch: true,
  wheel: true,
  wheelEvery: [3, 5],
  tradeCompletes: true,      // false = a trade may not give anyone their 4th property of a district
  permits: true,             // district control (2× fee, apartments) needs a district permit
  permitCost: 1,             // × the district's property price
  permitSquares: [35],       // landing here offers a permit (City Levy)
  // Stakes (Classic): buy a cut of a rival's fees. Sold at City Levy (like permits) and, from
  // stakeFromRound on, in any build phase. Simulated with tools/sim-megacity.mjs --stakes.
  stakes: false,
  stakeCost: 600,
  stakeShare: 0.1,           // of every full fee that rival collects (property, district, tiers, apartments)
  stakeMinRounds: 3,         // contract length before it can be switched
  stakeSwitchRate: 0.5,      // switching (when passing Payday Uplink, after stakeMinRounds) costs this × stakeCost
  stakeSquares: [35],
  stakeScope: 'all',         // 'all' = all of the rival's properties | 'type' = one type (simulated: too weak to matter)
  stakeFromRound: 10,        // > 0: from this round on, a stake can be bought in any build phase, not only at City Levy
  stakeNetWorth: 0,          // share of the stake's price that counts toward net worth (simulated: changes nothing)
  stakeBotValue: 1.5,        // bots buy when expected cut × rounds left × this ≥ price (sims raise it to force buying)
  skipEmptyBuild: true,      // no build phase when only "liquidate" and "end turn" are possible (a stake offer counts as something)
  rejoin: false,             // bankrupt seats may be retaken (Full, Classic)
  rejoinCash: 750,
  voteSeconds: 30,
  glitchSeconds: 20,
  tradeSeconds: 20,
  botProfiles: null,         // per seat: 'district' | 'type' | 'mixed' | 'random' (default mixed)
};

const CASH_STEPS = [0, 50, 100, 200, -50, -100, -200]; // + = proposer pays the rival

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function createGame({ seats, rng, rules = {}, saved = null }) {
  const R = { ...DEFAULT_RULES, ...rules };
  const n = seats.length;
  const s = {
    seats: [...seats],
    players: seats.map(() => ({
      cash: R.startCash, pos: 0, out: false, jail: false, jailTries: 0, bail: 0,
      permit: false, fence: false, shield: false, overclock: false, reverse: false,
      doublePayday: false, rerollRound: 0, voucher: 0,
    })),
    permits: seats.map(() => new Array(8).fill(false)), // district permits per seat
    owner: new Array(40).fill(-1),
    apts: new Array(40).fill(0),
    protect: new Array(40).fill(0),       // protected from takeovers while round <= this
    bought: seats.map(() => [0, 0, 0, 0]), // tier bought per type
    round: 1,
    current: 0,
    phase: 'roll',
    dice: null,
    doubles: 0,
    extraRoll: false,
    takeoverUsed: false,
    tradeAvailable: false,
    effects: [],                // { kind, until, district?, type? }
    decks: { bm: [], corp: [], glitch: [] },
    pending: null,              // data for the current sub-step
    debts: [],                  // { seat, amount, to }
    resume: null,
    councilDue: false,
    sideVote: null,             // open City Council vote { id, events, fallback } (councilVote 'side')
    endDue: false,
    wheelNext: saved ? 0 : 1 + rng.int(R.wheelEvery[0], R.wheelEvery[1]),
    backers: seats.map(() => 0),
    out: [],                    // seats in bankruptcy order
    fallback: 0,                // what a crowd vote picks when nobody votes
  };

  // Save and continue: a saved snapshot replaces the fresh state (no RNG is drawn above for it).
  if (saved) Object.assign(s, JSON.parse(JSON.stringify(saved)));
  s.stakes ??= seats.map(() => null); // per seat: { target, type, since, price } (saves from before stakes)
  s.stakeOffer ??= null;              // { seat, kind: 'buy' | 'switch' } until the end of that turn

  const P = (g) => s.players[g];
  const name = (g) => cap(s.seats[g]);
  const sqName = (i) => SQUARES[i].name;
  const alive = () => s.players.map((_, g) => g).filter((g) => !P(g).out);
  const effect = (kind, pred = () => true) => s.effects.find((e) => e.kind === kind && pred(e));
  const base = (i) => Math.round(SQUARES[i].price * R.baseFee);
  const tradeOn = (k) => R.trading === k || R.trading === 'both';

  // ---------- ownership helpers ----------
  const ownsDistrict = (g, d) => DISTRICT_SQUARES[d].every((i) => s.owner[i] === g);
  const hasPermit = (g, d) => !R.permits || s.permits[g][d];
  const permitCost = (d) => Math.round(DISTRICTS[d].price * R.permitCost);
  const permitOptions = (g) => DISTRICTS.map((_, d) => d).filter((d) => !s.permits[g][d]);
  const districtHasApts = (d) => DISTRICT_SQUARES[d].some((i) => s.apts[i] > 0);
  const typeCount = (g, t) => TYPE_SQUARES[t].filter((i) => s.owner[i] === g).length;
  const owned = (g) => SQUARES.filter((q) => q.kind === 'property' && s.owner[q.i] === g).map((q) => q.i);
  function tier(g, t) {
    let k = s.bought[g][TYPES.indexOf(t)];
    const c = typeCount(g, t);
    while (k > 0 && c < R.tierCounts[k - 1]) k--;
    return k;
  }
  const aptCost = (i) => {
    let c = SQUARES[i].price * R.aptCost;
    if (effect('construction')) c *= 0.75;
    return Math.round(c);
  };

  function fee(i, { consume = false } = {}) {
    const q = SQUARES[i];
    const g = s.owner[i];
    if (g < 0) return 0;
    if (effect('blackout', (e) => e.district === q.district)) return 0;
    if (q.type === 'transit' && effect('transitstrike')) return 0;
    const b = base(i);
    let dm = 1;
    if (ownsDistrict(g, q.district) && hasPermit(g, q.district)) dm = s.apts[i] > 0 ? R.aptMult[s.apts[i] - 1] : R.fullDistrictMult;
    const t = tier(g, q.type);
    let f = b * dm + b * (t ? R.tierBonus[t - 1] : 0);
    if (effect('rentcap', (e) => e.district === q.district)) f /= 2;
    if (q.type === 'food' && effect('foodshortage')) f *= 2;
    if (effect('typeboom', (e) => e.type === q.type)) f *= 2;
    if (P(g).overclock) { f *= 2; if (consume) P(g).overclock = false; }
    return Math.round(f);
  }

  const takeoverCost = (i) => Math.round(SQUARES[i].price * (effect('merger') ? R.mergerPremium : R.takeoverPremium));
  function canTakeover(g, i) {
    const o = s.owner[i];
    return o >= 0 && o !== g && !s.takeoverUsed && !effect('crackdown') && !P(o).shield
      && !districtHasApts(SQUARES[i].district) && s.round > s.protect[i] && P(g).cash >= takeoverCost(i);
  }

  function buildable(g) {
    if (effect('zoning')) return [];
    const out = [];
    for (let d = 0; d < 8; d++) {
      if (!ownsDistrict(g, d) || !hasPermit(g, d)) continue;
      const sq = DISTRICT_SQUARES[d];
      const min = Math.min(...sq.map((i) => s.apts[i]));
      for (const i of sq) if (s.apts[i] === min && s.apts[i] < 4 && P(g).cash >= buildPrice(g, i)) out.push(i);
    }
    return out;
  }
  const buildPrice = (g, i) => (P(g).permit ? Math.round(aptCost(i) / 2) : aptCost(i));

  function upgradable(g) {
    return TYPES.filter((t, k) => {
      const next = s.bought[g][k];
      return next < 3 && typeCount(g, t) >= R.tierCounts[next] && P(g).cash >= R.tierCosts[next];
    });
  }

  // Sellable items: an apartment (the highest in its district first, so builds stay even) or a
  // property whose district has no apartments.
  function sellables(g) {
    const out = [];
    for (let d = 0; d < 8; d++) {
      const sq = DISTRICT_SQUARES[d];
      if (districtHasApts(d)) {
        if (!ownsDistrict(g, d)) continue;
        const max = Math.max(...sq.map((i) => s.apts[i]));
        for (const i of sq) if (s.apts[i] === max) out.push({ kind: 'apt', i, value: Math.round(aptCost(i) * R.sellRate) });
      } else {
        for (const i of sq) if (s.owner[i] === g) out.push({ kind: 'prop', i, value: Math.round(SQUARES[i].price * (P(g).fence ? 1 : R.sellRate)) });
      }
    }
    return out;
  }
  function liquidationValue(g) {
    let v = 0;
    for (const i of owned(g)) {
      v += s.apts[i] * Math.round(aptCost(i) * R.sellRate);
      v += Math.round(SQUARES[i].price * R.sellRate);
    }
    return v;
  }
  const tradable = (g) => owned(g).filter((i) => !districtHasApts(SQUARES[i].district));

  function netWorth(g) {
    if (P(g).out) return 0;
    let v = P(g).cash;
    for (const i of owned(g)) v += SQUARES[i].price + s.apts[i] * Math.round(SQUARES[i].price * R.aptCost);
    s.bought[g].forEach((k) => { for (let j = 0; j < k; j++) v += R.tierCosts[j]; });
    s.permits[g].forEach((has, d) => { if (has) v += permitCost(d); });
    if (s.stakes[g]) v += Math.round(s.stakes[g].price * R.stakeNetWorth);
    return v;
  }

  // ---------- stakes ----------
  const stakeRivals = (g) => alive().filter((o) => o !== g);
  // The stake offer open to g right now: City Levy / Payday this turn, or (late game) any build phase.
  const offerFor = (g) => {
    if (s.stakeOffer?.seat === g) return s.stakeOffer;
    if (R.stakeFromRound && s.round >= R.stakeFromRound && !s.stakes[g] && s.current === g) return { seat: g, kind: 'buy' };
    return null;
  };
  const stakePrice = (g) => (offerFor(g)?.kind === 'switch' ? Math.round((s.stakes[g]?.price ?? R.stakeCost) * R.stakeSwitchRate) : R.stakeCost);
  const stakeOpen = (g) => R.stakes && !!offerFor(g) && P(g).cash >= stakePrice(g) && stakeRivals(g).length > 0;
  // What one visit to each of a rival's properties of a type would pay them right now.
  const typeFees = (o, t) => (t === 'all' ? owned(o) : TYPE_SQUARES[t].filter((i) => s.owner[i] === o)).map((i) => fee(i));

  // A rival collected a fee from one of their properties: every stake in that rival and type takes its cut.
  function payStakes(owner, type, f, events, log) {
    s.stakes.forEach((st, inv) => {
      if (!st || inv === owner || P(inv).out || st.target !== owner || (st.type !== 'all' && st.type !== type)) return;
      const cut = Math.min(P(owner).cash, Math.round(f * R.stakeShare));
      if (cut <= 0) return;
      P(owner).cash -= cut;
      P(inv).cash += cut;
      events.push({ type: 'pay', seat: owner, to: inv, amount: cut, why: 'stake' });
      log.push(`${name(inv)}'s stake: ${cut} of ${name(owner)}'s ${TYPE_NAMES[type]} fee`);
    });
  }

  function buyStake(g, target, type, events, log) {
    const price = stakePrice(g);
    const switched = offerFor(g)?.kind === 'switch';
    P(g).cash -= price;
    s.stakes[g] = { target, type, since: s.round, price: switched ? s.stakes[g].price : price };
    s.stakeOffer = null;
    events.push({ type: 'stake', seat: g, target, typeId: type, cost: price, switched });
    log.push(`${name(g)} ${switched ? 'switches their stake to' : 'buys a stake in'} ${name(target)}'s ${type === 'all' ? 'properties' : TYPE_NAMES[type]} (${price})`);
  }

  // ---------- money ----------
  function pay(g, amount, to, events, log, why) {
    amount = Math.round(amount);
    if (amount <= 0) return;
    if (P(g).cash >= amount) {
      P(g).cash -= amount;
      if (to >= 0) P(to).cash += amount;
      events.push({ type: 'pay', seat: g, to, amount, why });
    } else {
      s.debts.push({ seat: g, amount, to, why });
      log.push(`${name(g)} owes ${amount} and must raise cash`);
    }
  }
  const gain = (g, amount, events, why) => {
    P(g).cash += amount;
    events.push({ type: 'collect', seat: g, amount, why });
  };

  function bankrupt(g, to, events, log) {
    const p = P(g);
    const leftover = p.cash + liquidationValue(g);
    for (const i of owned(g)) { s.owner[i] = -1; s.apts[i] = 0; s.protect[i] = 0; }
    s.bought[g] = [0, 0, 0, 0];
    s.permits[g].fill(false);
    s.stakes[g] = null;
    s.stakes.forEach((st, k) => { if (st?.target === g) { s.stakes[k] = null; log.push(`${name(k)}'s stake in ${name(g)} is void`); } });
    p.voucher = 0;
    p.cash = 0;
    p.out = true;
    p.jail = false;
    s.out.push(g);
    if (to >= 0 && !P(to).out) P(to).cash += leftover;
    events.push({ type: 'bankrupt', seat: g, to, amount: to >= 0 ? leftover : 0 });
    log.push(`${name(g)} is bankrupt!${to >= 0 ? ` ${name(to)} collects ${leftover}.` : ''}`);
  }

  // ---------- rounds ----------
  const countingSeat = () => alive()[0];

  function newRound(events, log) {
    s.round++;
    s.effects = s.effects.filter((e) => e.until >= s.round);
    events.push({ type: 'round', round: s.round });
    if (R.maxRounds && s.round > R.maxRounds) { s.endDue = true; return; }
    log.push(`Round ${s.round}${R.maxRounds ? ` / ${R.maxRounds}` : ''}`);
    if (R.council && R.councilVote === 'side') {
      // A vote still open from last round takes its fallback now, then the new one opens.
      if (s.sideVote) { const old = s.sideVote; s.sideVote = null; applyCouncil(old.events[old.fallback], events, log); }
      s.sideVote = { id: s.round, events: drawCouncil(), fallback: rng.int(0, 2) };
    } else if (R.council) s.councilDue = true;
    if (R.wheel && s.round >= s.wheelNext) spinWheel(events, log);
  }

  function spinWheel(events, log) {
    const tickets = alive().map((g) => ({ seat: g, n: Math.max(0, Math.floor(s.backers[g] ?? 0)) }));
    const total = tickets.reduce((a, t) => a + t.n, 0);
    if (!total) { s.wheelNext = s.round + 1; return; }
    let r = rng.int(1, total);
    let winner = tickets[0].seat;
    for (const t of tickets) { r -= t.n; if (r <= 0) { winner = t.seat; break; } }
    P(winner).doublePayday = true;
    s.wheelNext = s.round + rng.int(R.wheelEvery[0], R.wheelEvery[1]);
    events.push({ type: 'wheel', tickets, winner });
    log.push(`Backer Wheel: ${name(winner)} gets double Payday!`);
  }

  function payday(g, events, log) {
    let amount = effect('goldrush') ? R.goldRushPayday : R.payday;
    if (P(g).doublePayday) { amount *= 2; P(g).doublePayday = false; }
    // Finance Optimization (Data tier 3): twice what Payday pays right now, Gold rush and Backer Wheel included
    const finance = R.dataPerk === 'payday' && tier(g, 'data') === 3;
    if (finance) amount *= 2;
    gain(g, amount, events, 'payday');
    if (tradeOn('payday') && g === s.current) s.tradeAvailable = true;
    if (R.stakes && g === s.current && s.stakes[g] && s.round - s.stakes[g].since >= R.stakeMinRounds) s.stakeOffer = { seat: g, kind: 'switch' };
    for (const o of alive()) {
      if (o !== g && tier(o, 'food') === 3) pay(g, 10 * typeCount(o, 'food'), o, events, log, 'supply');
    }
    if (g === countingSeat()) newRound(events, log);
  }

  // ---------- movement ----------
  function moveTo(g, to, events, log, { forward = true, collect = true } = {}) {
    const from = P(g).pos;
    const path = [];
    let passed = false;
    if (forward) {
      for (let k = from; k !== to;) { k = (k + 1) % 40; path.push(k); if (k === 0) passed = true; }
    } else {
      for (let k = from; k !== to;) { k = (k + 39) % 40; path.push(k); }
    }
    P(g).pos = to;
    events.push({ type: 'move', seat: g, from, to, path, forward });
    if (passed && collect) payday(g, events, log);
  }
  const moveBy = (g, steps, events, log) => {
    const p = P(g);
    if (p.reverse) {
      p.reverse = false;
      log.push(`${name(g)} moves backwards!`);
      moveTo(g, (p.pos - steps + 40) % 40, events, log, { forward: false });
    } else moveTo(g, (p.pos + steps) % 40, events, log);
  };

  function toDetention(g, events, log) {
    const p = P(g);
    p.pos = DETENTION;
    p.jail = true;
    p.jailTries = 0;
    events.push({ type: 'detention', seat: g });
    log.push(`${name(g)} goes to Detention Grid`);
    if (g === s.current) { s.extraRoll = false; s.phase = 'endturn'; }
  }

  // ---------- decks ----------
  function draw(deck) {
    if (!s.decks[deck].length) {
      const cards = DECKS[deck].map((c) => (R.permits && c === 'permit' ? 'voucher' : c));
      for (let k = cards.length - 1; k > 0; k--) { const j = rng.int(0, k); [cards[k], cards[j]] = [cards[j], cards[k]]; }
      s.decks[deck] = cards;
    }
    return s.decks[deck].pop();
  }

  // ---------- landing ----------
  function land(g, events, log, { discount = 1 } = {}) {
    const i = P(g).pos;
    const q = SQUARES[i];
    s.phase = 'build';
    if (q.kind === 'property') {
      const o = s.owner[i];
      if (o === -1) {
        s.pending = { sq: i, price: Math.round(q.price * discount) };
        s.phase = 'buy';
      } else if (o === g) {
        const others = TYPE_SQUARES.transit.filter((t) => t !== i && s.owner[t] === g);
        if (q.type === 'transit' && tier(g, 'transit') === 3 && others.length) {
          s.pending = { targets: others };
          s.phase = 'transit';
        }
      } else {
        const f = fee(i, { consume: true });
        if (f > 0) {
          log.push(`${name(g)} pays ${f} to ${name(o)} at ${q.name}`);
          const owed = s.debts.length;
          pay(g, f, o, events, log, 'fee');
          if (s.debts.length === owed) payStakes(o, q.type, f, events, log);
        }
        if (canTakeover(g, i)) { s.pending = { sq: i }; s.phase = 'takeover'; }
      }
      return;
    }
    switch (q.id) {
      case 'blackmarket':
      case 'directive': {
        const deck = q.id === 'blackmarket' ? 'bm' : 'corp';
        if (R.dataPerk === 'pick' && tier(g, 'data') === 3) {
          s.pending = { deck, cards: [draw(deck), draw(deck)] };
          s.phase = 'pickCard';
        } else applyCard(g, deck, draw(deck), events, log);
        break;
      }
      case 'glitch':
        if (R.glitch) {
          const cards = [];
          while (cards.length < 3) { const c = draw('glitch'); if (!cards.includes(c)) cards.push(c); }
          s.pending = { seat: g, cards };
          s.fallback = rng.int(0, 2);
          s.phase = 'glitch';
        }
        break;
      case 'lounge':
        if (tradeOn('exchange')) s.tradeAvailable = true;
        break;
      case 'sweep':
        toDetention(g, events, log);
        break;
      case 'levy':
        if (!effect('taxholiday')) {
          const amount = Math.max(Math.round(P(g).cash * R.levyRate), R.levyMin);
          log.push(`${name(g)} pays the City Levy: ${amount}`);
          pay(g, amount, -1, events, log, 'levy');
        }
        break;
      default: break;
    }
    if (R.stakes && R.stakeSquares.includes(i) && !s.stakes[g] && stakeRivals(g).length) s.stakeOffer = { seat: g, kind: 'buy' };
    if (R.permits && R.permitSquares.includes(i) && s.phase === 'build' && permitOptions(g).length) {
      s.pending = { source: 'square' };
      s.phase = 'permit';
    }
  }

  function applyCard(g, deck, card, events, log) {
    events.push({ type: 'card', seat: g, deck, card });
    log.push(`${name(g)}: ${CARDS[deck][card]}`);
    const p = P(g);
    s.phase = 'build';
    switch (card) {
      case 'crate': gain(g, 100, events, 'card'); break;
      case 'bail': p.bail++; break;
      case 'insider': {
        let k = p.pos;
        for (let step = 1; step < 40; step++) {
          const j = (p.pos + step) % 40;
          if (SQUARES[j].kind === 'property' && s.owner[j] === -1) { k = j; break; }
        }
        if (k !== p.pos) { moveTo(g, k, events, log); land(g, events, log, { discount: 0.8 }); }
        break;
      }
      case 'fence': p.fence = true; break;
      case 'permit': p.permit = true; break;
      case 'voucher': p.voucher++; break;
      case 'shield': p.shield = true; break;
      case 'baddeal': pay(g, 50, -1, events, log, 'card'); break;
      case 'collector': pay(g, 20 * owned(g).length, -1, events, log, 'card'); break;
      case 'stimulus': for (const o of alive()) gain(o, 50, events, 'card'); break;
      case 'audit': for (const o of alive()) pay(o, Math.floor(P(o).cash * 0.1), -1, events, log, 'audit'); break;
      case 'zoning': s.effects.push({ kind: 'zoning', until: s.round }); break;
      case 'merger': s.effects.push({ kind: 'merger', until: s.round }); break;
      case 'boom': {
        const type = rng.pick(TYPES);
        s.effects.push({ kind: 'typeboom', type, until: s.round });
        log.push(`${TYPE_NAMES[type]} fees are doubled this round`);
        break;
      }
      case 'curfew': {
        const rich = alive().reduce((a, b) => (P(b).cash > P(a).cash ? b : a));
        toDetention(rich, events, log);
        break;
      }
      default: break;
    }
  }

  function applyGlitch(g, card, events, log) {
    events.push({ type: 'glitch', seat: g, card });
    log.push(`Chat picked ${CARDS.glitch[card]}`);
    s.phase = 'build';
    switch (card) {
      case 'teleport': {
        const squares = [];
        while (squares.length < 3) { const j = rng.int(0, 39); if (j !== P(g).pos && j !== 30 && !squares.includes(j)) squares.push(j); }
        s.pending = { seat: g, squares };
        s.fallback = rng.int(0, 2);
        s.phase = 'glitchTeleport';
        break;
      }
      case 'swap': {
        const targets = alive().filter((o) => o !== g);
        if (!targets.length) break;
        s.pending = { seat: g, targets };
        s.fallback = rng.int(0, targets.length - 1);
        s.phase = 'glitchSwap';
        break;
      }
      case 'blackout': {
        const district = rng.int(0, 7);
        s.effects.push({ kind: 'blackout', district, until: s.round });
        log.push(`Blackout in ${DISTRICTS[district].name}`);
        break;
      }
      case 'overclock': P(g).overclock = true; break;
      case 'reverse': P(g).reverse = true; break;
      case 'jackpot':
        s.pending = { seat: g };
        s.fallback = rng.int(0, 1);
        s.phase = 'glitchCoin';
        break;
      default: break;
    }
  }

  function drawCouncil() {
    const pool = Object.keys(COUNCIL);
    const picks = [];
    while (picks.length < 3) {
      const k = rng.pick(pool);
      if (picks.some((p) => p.kind === k)) continue;
      picks.push(k === 'rentcap' ? { kind: k, district: rng.int(0, 7) } : { kind: k });
    }
    return picks;
  }
  const councilText = (e) => COUNCIL[e.kind].replace('{district}', e.district != null ? DISTRICTS[e.district].name : '');

  function applyCouncil(e, events, log) {
    events.push({ type: 'council', event: e });
    log.push(`City Council: ${councilText(e)}`);
    if (e.kind === 'dataleak') {
      for (const o of alive()) { const c = typeCount(o, 'data'); if (c) pay(o, 10 * c, -1, events, log, 'council'); }
    } else s.effects.push({ ...e, until: s.round });
  }

  // ---------- turn flow ----------
  function startTurn(events, log) {
    if (alive().length <= 1 || s.endDue) return finish(events);
    const p = P(s.current);
    p.shield = false;
    s.takeoverUsed = false;
    s.tradeAvailable = false;
    s.doubles = 0;
    s.extraRoll = false;
    s.dice = null;
    s.pending = null;
    if (s.councilDue) {
      s.councilDue = false;
      s.pending = { events: drawCouncil() };
      s.fallback = rng.int(0, 2);
      s.phase = 'council';
      return;
    }
    turnPhase(s.current, events, log);
  }

  // A player who missed every double has sat out one more round: they leave Detention Grid
  // for free and roll as normal.
  function turnPhase(g, events, log) {
    const p = P(g);
    if (p.jail && p.jailTries >= R.detentionTurns) {
      p.jail = false;
      p.jailTries = 0;
      events.push({ type: 'release', seat: g, how: 'served' });
      log.push(`${name(g)} has served their time and leaves Detention Grid for free`);
    }
    s.phase = p.jail ? 'jail' : 'roll';
  }

  function endTurn(events, log) {
    s.pending = null;
    if (s.stakeOffer && !(s.extraRoll && !P(s.current).out && !P(s.current).jail)) s.stakeOffer = null;
    if (alive().length <= 1 || s.endDue) return finish(events);
    const p = P(s.current);
    if (s.extraRoll && !p.out && !p.jail) {
      s.extraRoll = false;
      s.tradeAvailable = false;
      s.phase = 'roll';
      return;
    }
    do { s.current = (s.current + 1) % n; } while (P(s.current).out);
    startTurn(events, log);
  }

  function finish(events) {
    s.phase = 'over';
    s.pending = null;
    events.push({ type: 'gameOver', ranking: ranking(), netWorth: s.players.map((_, g) => netWorth(g)) });
  }

  // After every move: debts first, then whatever the move led to.
  function settle(events, log) {
    if (s.phase === 'over') return;
    if (s.debts.length && s.phase !== 'debt') { s.resume = s.phase; s.phase = 'debt'; }
    while (s.phase === 'debt') {
      const d = s.debts[0];
      if (!d) { s.phase = s.resume; s.resume = null; break; }
      if (P(d.seat).out) { s.debts.shift(); continue; }
      if (P(d.seat).cash >= d.amount) {
        P(d.seat).cash -= d.amount;
        if (d.to >= 0 && !P(d.to).out) P(d.to).cash += d.amount;
        events.push({ type: 'pay', seat: d.seat, to: d.to, amount: d.amount, why: d.why });
        s.debts.shift();
        continue;
      }
      if (P(d.seat).cash + liquidationValue(d.seat) < d.amount) {
        s.debts.shift();
        bankrupt(d.seat, d.to, events, log);
        continue;
      }
      return; // the debtor picks what to sell
    }
    if (P(s.current).out) { s.extraRoll = false; return endTurn(events, log); }
    if (s.phase === 'endturn') return endTurn(events, log);
    if (s.phase === 'takeover' && (!s.pending || !canTakeover(s.current, s.pending.sq))) s.phase = 'build';
    if (alive().length <= 1) return finish(events);
    // Keeps the stream moving: a build phase with nothing to build, upgrade, trade or permit ends itself.
    if (s.phase === 'build' && R.skipEmptyBuild) {
      const menu = buildMenu(s.current);
      if (![0, 1, 4, 5, 6].some((k) => menu[k] && !menu[k].disabled)) return endTurn(events, log); // 6: stake (when on)
    }
  }

  function roll() { return [rng.int(1, 6), rng.int(1, 6)]; }

  function doMove(g, dice, events, log) {
    const [a, b] = dice;
    const dbl = a === b;
    if (dbl) {
      s.doubles++;
      if (s.doubles === 3) { log.push(`${name(g)} rolled a third double`); toDetention(g, events, log); return; }
      s.extraRoll = true;
    } else s.extraRoll = false;
    moveBy(g, a + b, events, log);
    land(g, events, log);
  }

  // ---------- trading ----------
  function tradeRivals(g) {
    if (!tradable(g).length) return [];
    return alive().filter((o) => o !== g && tradable(o).length);
  }
  // Would getting square i give g a full district (only matters when tradeCompletes is off)?
  const completesFor = (g, i) => !R.tradeCompletes && DISTRICT_SQUARES[SQUARES[i].district].every((j) => j === i || s.owner[j] === g);
  const cashLabel = (c, rival) => (c === 0 ? 'Even swap' : c > 0 ? `You add ${c}` : `${name(rival)} adds ${-c}`);

  // ---------- decisions ----------
  const back = { label: 'Back', alias: 'back' };

  function buildMenu(g) {
    const b = buildable(g);
    const u = upgradable(g);
    const sl = sellables(g);
    const canTrade = s.tradeAvailable && tradeRivals(g).length > 0;
    const options = [
      { label: 'Build an apartment', alias: 'build', disabled: !b.length },
      { label: 'Buy a type upgrade', alias: 'upgrade', disabled: !u.length },
      { label: 'Liquidate', alias: 'sell', disabled: !sl.length },
      { label: 'End turn', alias: 'end' },
      { label: 'Offer a trade', alias: 'trade', disabled: !canTrade },
      { label: 'Use permit voucher', alias: 'permit', disabled: !(P(g).voucher && permitOptions(g).some((d) => P(g).cash >= permitCost(d))) },
    ];
    if (R.stakes) {
      const sw = offerFor(g)?.kind === 'switch';
      options.push({ label: sw ? `Switch your stake (${stakePrice(g)})` : `Buy a stake (${R.stakeCost})`, alias: 'stake', disabled: !stakeOpen(g), hidden: !offerFor(g) });
    }
    for (const i of b) options.push({ label: `Build on ${sqName(i)}`, hidden: true, data: { act: 'build', i } });
    for (const t of u) options.push({ label: `Upgrade ${TYPE_NAMES[t]}`, hidden: true, data: { act: 'upgrade', t } });
    for (const it of sl) options.push({ label: `Sell ${sqName(it.i)}`, hidden: true, data: { act: 'sell', item: it } });
    return options;
  }

  function decision() {
    const g = s.current;
    const p = P(g);
    const who = name(g);
    switch (s.phase) {
      case 'over': return null;
      case 'roll':
        return { seat: g, kind: 'roll', prompt: `${who}: roll the dice${s.doubles ? ' again (double!)' : ''}`, options: [{ label: 'Roll the dice', alias: 'roll' }] };
      case 'jail':
        return {
          seat: g, kind: 'jail', prompt: `${who} is in Detention Grid (try ${p.jailTries + 1}/${R.detentionTurns})`,
          options: [
            { label: `Pay ${R.bail}`, alias: 'pay', disabled: p.cash < R.bail },
            { label: 'Use a Bail Chip', alias: 'bail', disabled: !p.bail },
            { label: 'Roll for a double', alias: 'roll' },
          ],
        };
      case 'reroll': {
        const [a, b] = s.dice;
        return { seat: g, kind: 'reroll', prompt: `${who} rolled ${a} + ${b} — keep it or reroll (Enhancement Standard)?`, options: [{ label: 'Keep', alias: 'keep' }, { label: 'Reroll', alias: 'reroll' }] };
      }
      case 'buy': {
        const { sq, price } = s.pending;
        return {
          seat: g, kind: 'buy', prompt: `${who} landed on ${sqName(sq)} (${TYPE_NAMES[SQUARES[sq].type]}, ${DISTRICTS[SQUARES[sq].district].name})`,
          options: [{ label: `Buy for ${price}`, alias: 'buy', disabled: p.cash < price }, { label: 'Pass', alias: 'pass' }],
        };
      }
      case 'takeover': {
        const { sq } = s.pending;
        return {
          seat: g, kind: 'takeover', prompt: `${who}: take over ${sqName(sq)} from ${name(s.owner[sq])}?`,
          options: [{ label: `Hostile takeover for ${takeoverCost(sq)}`, alias: 'takeover' }, { label: 'Continue', alias: 'continue' }],
        };
      }
      case 'transit':
        return {
          seat: g, kind: 'transit', prompt: `${who}: jump along your Transit Grid?`, layout: 'list',
          options: [{ label: 'Stay', alias: 'stay' }, ...s.pending.targets.map((i) => ({ label: `Jump to ${sqName(i)}`, data: i }))],
        };
      case 'pickCard': {
        const { deck, cards } = s.pending;
        return { seat: g, kind: 'pickCard', prompt: `${who}: pick a card`, layout: 'list', options: cards.map((c) => ({ label: CARDS[deck][c], data: c })) };
      }
      case 'glitch':
        return { seat: null, crowd: true, kind: 'glitch', seconds: R.glitchSeconds, prompt: `GLITCH! Chat, pick what happens to ${name(s.pending.seat)}`, layout: 'list', options: s.pending.cards.map((c) => ({ label: CARDS.glitch[c], data: c })) };
      case 'glitchTeleport':
        return { seat: null, crowd: true, kind: 'glitchTeleport', seconds: R.glitchSeconds, prompt: `Chat, where does ${name(s.pending.seat)} land?`, layout: 'list', options: s.pending.squares.map((i) => ({ label: `${i}: ${sqName(i)}`, data: i })) };
      case 'glitchSwap':
        return { seat: null, crowd: true, kind: 'glitchSwap', seconds: R.glitchSeconds, layout: 'list', prompt: `Chat, who swaps cash with ${name(s.pending.seat)}?`, options: s.pending.targets.map((o) => ({ label: `${name(o)} (${P(o).cash})`, data: o })) };
      case 'glitchCoin':
        return { seat: null, crowd: true, kind: 'glitchCoin', seconds: R.glitchSeconds, prompt: `Jackpot or bust for ${name(s.pending.seat)}: heads or tails?`, options: [{ label: 'Heads', alias: 'heads' }, { label: 'Tails', alias: 'tails' }] };
      case 'council':
        return { seat: null, crowd: true, kind: 'council', seconds: R.voteSeconds, prompt: `City Council, round ${s.round}: vote for this round's event`, layout: 'list', options: s.pending.events.map((e) => ({ label: councilText(e), data: e })) };
      case 'build':
        return { seat: g, kind: 'build', prompt: `${who} (${p.cash} cr): pick an action`, layout: 'list', options: buildMenu(g) };
      case 'pickBuild':
        return { seat: g, kind: 'pickBuild', prompt: `${who}: build where?`, layout: 'list', options: [...buildable(g).map((i) => ({ label: `${sqName(i)} (${buildPrice(g, i)}, ${s.apts[i] + 1} apt)`, data: i })), back] };
      case 'pickTier':
        return { seat: g, kind: 'pickTier', prompt: `${who}: which type?`, layout: 'list', options: [...upgradable(g).map((t) => { const k = s.bought[g][TYPES.indexOf(t)]; return { label: `${TIER_NAMES[t][k]} (${R.tierCosts[k]})`, data: t }; }), back] };
      case 'stakeRival':
        return {
          seat: g, kind: 'stakeRival', layout: 'list',
          prompt: `${who} (${p.cash}): ${offerFor(g)?.kind === 'switch' ? 'switch your stake' : 'buy a stake'} for ${stakePrice(g)}? You get ${Math.round(R.stakeShare * 100)}% of every fee they collect`,
          options: [...stakeRivals(g).map((o) => {
            const f = typeFees(o, R.stakeScope === 'all' ? 'all' : TYPES[0]);
            const sum = f.reduce((a, b) => a + b, 0);
            const same = s.stakes[g]?.target === o && offerFor(g)?.kind === 'switch';
            return { label: `${name(o)}: ${owned(o).length} properties${f.length ? `, fees ${sum.toLocaleString('en-US')} in all` : ''}`, data: o, disabled: same && R.stakeScope === 'all' };
          }), back],
        };
      case 'stakeType': {
        const o = s.pending.target;
        return {
          seat: g, kind: 'stakeType', prompt: `${who}: which of ${name(o)}'s types? You get ${Math.round(R.stakeShare * 100)}% of their fees from it`, layout: 'list',
          options: [...(R.stakeScope === 'all' ? ['all'] : TYPES).map((t) => {
            const f = typeFees(o, t);
            return { label: `${t === 'all' ? 'All their properties' : TYPE_NAMES[t]}: ${f.length} owned${f.length ? `, fees ${f.join(' / ')}` : ''}`, data: t, disabled: s.stakes[g]?.target === o && s.stakes[g]?.type === t && offerFor(g)?.kind === 'switch' };
          }), back],
        };
      }
      case 'permit':
        return {
          seat: g, kind: 'permit', prompt: `${who} (${p.cash}): buy a district permit?${s.pending.source === 'voucher' ? ' (voucher)' : ''}`, layout: 'list',
          options: [...permitOptions(g).map((d) => ({
            label: `${DISTRICTS[d].name} (${permitCost(d)}, you own ${DISTRICT_SQUARES[d].filter((i) => s.owner[i] === g).length}/4)`,
            data: d, disabled: p.cash < permitCost(d),
          })), { label: 'No thanks', alias: 'no' }],
        };
      case 'pickSell':
        return { seat: g, kind: 'pickSell', prompt: `${who}: sell what?`, layout: 'list', options: [...sellables(g).map((it) => ({ label: `${it.kind === 'apt' ? 'Apartment on ' : ''}${sqName(it.i)} (+${it.value})`, data: it })), back] };
      case 'tradeRival':
        return { seat: g, kind: 'tradeRival', prompt: `${who}: trade with whom?`, layout: 'list', options: [...tradeRivals(g).map((o) => ({ label: name(o), data: o })), back] };
      case 'tradeWant': {
        const { rival } = s.pending;
        return { seat: g, kind: 'tradeWant', prompt: `${who}: which of ${name(rival)}'s properties do you want?`, layout: 'list', options: [...tradable(rival).map((i) => ({ label: `${sqName(i)} (${SQUARES[i].price})`, data: i, disabled: completesFor(g, i) })), back] };
      }
      case 'tradeGive':
        return { seat: g, kind: 'tradeGive', prompt: `${who}: which property do you give for ${sqName(s.pending.want)}?`, layout: 'list', options: [...tradable(g).map((i) => ({ label: `${sqName(i)} (${SQUARES[i].price})`, data: i, disabled: completesFor(s.pending.rival, i) })), back] };
      case 'tradeCash': {
        const { rival } = s.pending;
        return {
          seat: g, kind: 'tradeCash', prompt: `${who}: any cash on top?`, layout: 'list',
          options: [...CASH_STEPS.map((c) => ({ label: cashLabel(c, rival), data: c, disabled: (c > 0 && p.cash < c) || (c < 0 && P(rival).cash < -c) })), back],
        };
      }
      case 'tradeAnswer': {
        const { rival, want, give, cash } = s.pending;
        const extra = cash > 0 ? ` + ${cash} from ${who}` : cash < 0 ? ` + ${-cash} from you` : '';
        return {
          seat: rival, kind: 'tradeAnswer', seconds: R.tradeSeconds,
          prompt: `${name(rival)}: ${who} offers ${sqName(give)} for your ${sqName(want)}${extra}`,
          options: [{ label: 'Accept', alias: 'accept' }, { label: 'Decline', alias: 'decline' }],
        };
      }
      case 'debt': {
        const d = s.debts[0];
        return { seat: d.seat, kind: 'debt', prompt: `${name(d.seat)} owes ${d.amount} but has ${P(d.seat).cash}: sell something`, layout: 'list', options: sellables(d.seat).map((it) => ({ label: `${it.kind === 'apt' ? 'Apartment on ' : ''}${sqName(it.i)} (+${it.value})`, data: it })) };
      }
      default: throw new Error(`unknown phase ${s.phase}`);
    }
  }

  function sell(g, it, events, log) {
    if (it.kind === 'apt') s.apts[it.i]--;
    else { s.owner[it.i] = -1; s.protect[it.i] = 0; if (P(g).fence) P(g).fence = false; }
    P(g).cash += it.value;
    events.push({ type: 'sell', seat: g, sq: it.i, kind: it.kind, amount: it.value });
    log.push(`${name(g)} sells ${it.kind === 'apt' ? 'an apartment on ' : ''}${sqName(it.i)} for ${it.value}`);
  }

  function apply(index) {
    const events = [];
    const log = [];
    const d = decision();
    if (!d) throw new Error('game is over');
    const opt = d.options[index];
    if (!opt || opt.disabled) throw new Error(`invalid option ${index} in ${s.phase}`);
    const g = s.current;
    const p = P(g);

    switch (s.phase) {
      case 'roll': {
        s.dice = roll();
        events.push({ type: 'roll', seat: g, dice: [...s.dice] });
        log.push(`${name(g)} rolled ${s.dice[0]} + ${s.dice[1]}`);
        if (tier(g, 'cyber') === 3 && p.rerollRound !== s.round) { s.phase = 'reroll'; break; }
        doMove(g, s.dice, events, log);
        break;
      }
      case 'reroll': {
        if (opt.alias === 'reroll') {
          p.rerollRound = s.round;
          s.dice = roll();
          events.push({ type: 'roll', seat: g, dice: [...s.dice], reroll: true });
          log.push(`${name(g)} rerolls: ${s.dice[0]} + ${s.dice[1]}`);
        }
        doMove(g, s.dice, events, log);
        break;
      }
      case 'jail': {
        if (opt.alias === 'pay' || opt.alias === 'bail') {
          if (opt.alias === 'pay') pay(g, R.bail, -1, events, log, 'bail');
          else p.bail--;
          p.jail = false;
          events.push({ type: 'release', seat: g, how: opt.alias });
          log.push(`${name(g)} leaves Detention Grid`);
          s.phase = 'roll';
          break;
        }
        s.dice = roll();
        events.push({ type: 'roll', seat: g, dice: [...s.dice] });
        const [a, b] = s.dice;
        if (a === b) {
          p.jail = false;
          events.push({ type: 'release', seat: g, how: 'double' });
          log.push(`${name(g)} rolls a double and leaves Detention Grid`);
          s.extraRoll = false;
          moveBy(g, a + b, events, log);
          land(g, events, log);
        } else {
          p.jailTries++;
          log.push(p.jailTries >= R.detentionTurns
            ? `${name(g)} stays in Detention Grid one more round, then leaves for free`
            : `${name(g)} stays in Detention Grid`);
          s.phase = 'endturn';
        }
        break;
      }
      case 'buy': {
        const { sq, price } = s.pending;
        s.pending = null;
        if (opt.alias === 'buy') {
          p.cash -= price;
          s.owner[sq] = g;
          events.push({ type: 'buy', seat: g, sq, price });
          log.push(`${name(g)} buys ${sqName(sq)} for ${price}`);
        }
        s.phase = 'build';
        break;
      }
      case 'takeover': {
        const { sq } = s.pending;
        s.pending = null;
        if (opt.alias === 'takeover') {
          const from = s.owner[sq];
          const cost = takeoverCost(sq);
          p.cash -= cost;
          P(from).cash += cost;
          s.owner[sq] = g;
          s.protect[sq] = s.round + 1;
          s.takeoverUsed = true;
          events.push({ type: 'takeover', seat: g, from, sq, cost });
          log.push(`HOSTILE TAKEOVER! ${name(g)} takes ${sqName(sq)} from ${name(from)} for ${cost}`);
        }
        s.phase = 'build';
        break;
      }
      case 'transit': {
        s.pending = null;
        if (opt.data != null) moveTo(g, opt.data, events, log, { collect: false });
        s.phase = 'build';
        break;
      }
      case 'pickCard': {
        const { deck } = s.pending;
        s.pending = null;
        applyCard(g, deck, opt.data, events, log);
        break;
      }
      case 'glitch': {
        const target = s.pending.seat;
        s.pending = null;
        applyGlitch(target, opt.data, events, log);
        break;
      }
      case 'glitchTeleport': {
        const target = s.pending.seat;
        s.pending = null;
        moveTo(target, opt.data, events, log, { collect: false });
        land(target, events, log);
        break;
      }
      case 'glitchSwap': {
        const target = s.pending.seat;
        const other = opt.data;
        s.pending = null;
        [P(target).cash, P(other).cash] = [P(other).cash, P(target).cash];
        events.push({ type: 'swap', seat: target, with: other });
        log.push(`${name(target)} and ${name(other)} swap cash!`);
        s.phase = 'build';
        break;
      }
      case 'glitchCoin': {
        const target = s.pending.seat;
        s.pending = null;
        const flip = rng.int(0, 1);
        const win = flip === index;
        events.push({ type: 'coin', seat: target, call: index, flip, win });
        if (win) { gain(target, 200, events, 'jackpot'); log.push(`${flip ? 'Tails' : 'Heads'}! ${name(target)} wins 200`); }
        else { log.push(`${flip ? 'Tails' : 'Heads'}! ${name(target)} loses 100`); pay(target, 100, -1, events, log, 'jackpot'); }
        s.phase = 'build';
        break;
      }
      case 'council': {
        s.pending = null;
        applyCouncil(opt.data, events, log);
        turnPhase(g, events, log);
        break;
      }
      case 'build': {
        const a = opt.data?.act ?? opt.alias;
        if (a === 'end') { s.phase = 'endturn'; break; }
        if (a === 'build' && !opt.data) { s.phase = 'pickBuild'; break; }
        if (a === 'upgrade' && !opt.data) { s.phase = 'pickTier'; break; }
        if (a === 'sell' && !opt.data) { s.phase = 'pickSell'; break; }
        if (a === 'trade') { s.phase = 'tradeRival'; s.pending = {}; break; }
        if (a === 'permit') { s.phase = 'permit'; s.pending = { source: 'voucher' }; break; }
        if (a === 'stake') { s.phase = 'stakeRival'; s.pending = {}; break; }
        if (a === 'build') doBuild(g, opt.data.i, events, log);
        if (a === 'upgrade') doUpgrade(g, opt.data.t, events, log);
        if (a === 'sell') sell(g, opt.data.item, events, log);
        break;
      }
      case 'stakeRival':
        if (opt.data == null) { s.phase = 'build'; s.pending = null; break; }
        if (R.stakeScope === 'all') { s.phase = 'build'; s.pending = null; if (stakeOpen(g)) buyStake(g, opt.data, 'all', events, log); break; }
        s.pending = { target: opt.data };
        s.phase = 'stakeType';
        break;
      case 'stakeType': {
        const target = s.pending.target;
        s.pending = null;
        s.phase = 'build';
        if (opt.data != null && stakeOpen(g)) buyStake(g, target, opt.data, events, log);
        break;
      }
      case 'permit': {
        const { source } = s.pending;
        s.pending = null;
        s.phase = 'build';
        if (opt.data == null) break;
        const cost = permitCost(opt.data);
        p.cash -= cost;
        s.permits[g][opt.data] = true;
        if (source === 'voucher') p.voucher--;
        events.push({ type: 'permit', seat: g, district: opt.data, cost });
        log.push(`${name(g)} buys the district permit for ${DISTRICTS[opt.data].name} (${cost})`);
        break;
      }
      case 'pickBuild':
        if (opt.data != null) doBuild(g, opt.data, events, log);
        s.phase = 'build';
        break;
      case 'pickTier':
        if (opt.data != null) doUpgrade(g, opt.data, events, log);
        s.phase = 'build';
        break;
      case 'pickSell':
        if (opt.data != null) sell(g, opt.data, events, log);
        s.phase = 'build';
        break;
      case 'tradeRival':
        if (opt.data == null) { s.pending = null; s.phase = 'build'; break; }
        s.pending = { rival: opt.data };
        s.phase = 'tradeWant';
        break;
      case 'tradeWant':
        if (opt.data == null) { s.pending = {}; s.phase = 'tradeRival'; break; }
        s.pending.want = opt.data;
        s.phase = 'tradeGive';
        break;
      case 'tradeGive':
        if (opt.data == null) { s.phase = 'tradeWant'; break; }
        s.pending.give = opt.data;
        s.phase = 'tradeCash';
        break;
      case 'tradeCash':
        if (opt.data == null) { s.phase = 'tradeGive'; break; }
        s.pending.cash = opt.data;
        s.phase = 'tradeAnswer';
        log.push(`${name(g)} offers a trade to ${name(s.pending.rival)}`);
        break;
      case 'tradeAnswer': {
        const { rival, want, give, cash } = s.pending;
        s.pending = null;
        s.tradeAvailable = false;
        s.phase = 'build';
        const ok = opt.alias === 'accept' && s.owner[want] === rival && s.owner[give] === g
          && (cash <= 0 || p.cash >= cash) && (cash >= 0 || P(rival).cash >= -cash);
        if (ok) {
          s.owner[want] = g;
          s.owner[give] = rival;
          p.cash -= cash;
          P(rival).cash += cash;
          events.push({ type: 'trade', seat: g, rival, want, give, cash });
          log.push(`Deal! ${name(g)} gets ${sqName(want)}, ${name(rival)} gets ${sqName(give)}${cash ? ` (+${Math.abs(cash)} to ${cash > 0 ? name(rival) : name(g)})` : ''}`);
        } else {
          events.push({ type: 'tradeDeclined', seat: g, rival });
          log.push(`${name(rival)} declines the trade`);
        }
        break;
      }
      case 'debt':
        sell(s.debts[0].seat, opt.data, events, log);
        break;
      default: throw new Error(`unknown phase ${s.phase}`);
    }
    settle(events, log);
    return { events, log };
  }

  function doBuild(g, i, events, log) {
    const cost = buildPrice(g, i);
    P(g).cash -= cost;
    P(g).permit = false;
    s.apts[i]++;
    events.push({ type: 'build', seat: g, sq: i, apts: s.apts[i], cost });
    log.push(`${name(g)} builds apartment ${s.apts[i]} on ${sqName(i)} (${cost})`);
  }
  function doUpgrade(g, t, events, log) {
    const k = TYPES.indexOf(t);
    const cost = R.tierCosts[s.bought[g][k]];
    P(g).cash -= cost;
    s.bought[g][k]++;
    events.push({ type: 'tier', seat: g, typeId: t, tier: s.bought[g][k], cost });
    log.push(`${name(g)} unlocks ${TIER_NAMES[t][s.bought[g][k] - 1]} (${cost})`);
  }

  // ---------- bots ----------
  const profile = (g) => R.botProfiles?.[g] ?? 'mixed';
  const reserve = () => 150 + 10 * Math.min(s.round, 10);

  function focusTypes(g) {
    const counts = TYPES.map((t, k) => ({ t, c: typeCount(g, t) * 10 + ((k + g) % 4 === 0 ? 2 : (k + g) % 4 === 2 ? 1 : 0) }));
    return counts.sort((a, b) => b.c - a.c).slice(0, 2).map((x) => x.t);
  }

  // Strategic value of an ownership map for seat g (bots only); valueAs judges g through
  // another seat's eyes (a mixed view: bots don't know each other's plan).
  const value = (g, owner) => valueWith(g, owner, profile(g));
  const valueAs = (g, _judge, owner) => valueWith(g, owner, 'mixed');
  function valueWith(g, owner, pr) {
    const dW = pr === 'district' ? 1 : pr === 'type' ? 0.2 : 0.7;
    const tW = pr === 'type' ? 1 : pr === 'district' ? 0.2 : 0.7;
    let v = 0;
    for (let d = 0; d < 8; d++) {
      const sq = DISTRICT_SQUARES[d];
      const mine = sq.filter((i) => owner[i] === g).length;
      const theirs = sq.filter((i) => owner[i] >= 0 && owner[i] !== g).length;
      v += mine * DISTRICTS[d].price;
      if (!theirs) v += dW * (mine === 4 ? 6 : mine * mine * 0.25) * DISTRICTS[d].price;
    }
    for (const t of TYPES) {
      const c = TYPE_SQUARES[t].filter((i) => owner[i] === g).length;
      v += tW * (c * c * 12 + (c >= 3 ? 250 : 0) + (c >= 5 ? 600 : 0) + (c >= 7 ? 1200 : 0));
    }
    return v;
  }
  const withSwap = (changes) => { const o = [...s.owner]; for (const [i, g] of changes) o[i] = g; return o; };

  const bestTrade = (g) => bestTradeWith(g, {});
  // Best offer for g, keeping whatever was already picked (rival, want, give).
  function bestTradeWith(g, fixed) {
    let best = null;
    for (const r of fixed.rival != null ? [fixed.rival] : tradeRivals(g)) {
      for (const want of fixed.want != null ? [fixed.want] : tradable(r)) {
        if (completesFor(g, want)) continue;
        for (const give of fixed.give != null ? [fixed.give] : tradable(g)) {
          if (completesFor(r, give)) continue;
          const after = withSwap([[want, g], [give, r]]);
          const G = value(g, after) - value(g, s.owner);
          const H = value(r, after) - value(r, s.owner);
          const seen = valueAs(g, r, after) - valueAs(g, r, s.owner); // my gain as the rival sees it
          for (const c of CASH_STEPS) {
            if ((c > 0 && P(g).cash - c < reserve()) || (c < 0 && P(r).cash < -c)) continue;
            if (H + c <= 0 || H + c < (seen - c) * 0.5 || G - c < 40) continue;
            if (!best || G - c > best.score) best = { rival: r, want, give, cash: c, score: G - c };
          }
        }
      }
    }
    return best;
  }

  function botBuy(g, sq, price) {
    const pr = profile(g);
    const left = P(g).cash - price;
    if (left < 0) return false;
    if (pr === 'random') return rng.next() < 0.5;
    const completes = DISTRICT_SQUARES[SQUARES[sq].district].every((i) => i === sq || s.owner[i] === g);
    if (pr === 'district') return left >= reserve() || (completes && left >= 50);
    if (pr === 'type') return focusTypes(g).includes(SQUARES[sq].type) ? left >= 60 : left >= reserve() * 3;
    return left >= reserve() || (value(g, withSwap([[sq, g]])) - value(g, s.owner) > price && left >= 60);
  }

  function botTakeover(g, sq) {
    const pr = profile(g);
    const cost = takeoverCost(sq);
    if (P(g).cash - cost < reserve() * 1.5) return false;
    if (pr === 'random') return rng.next() < 0.2;
    const o = s.owner[sq];
    const after = withSwap([[sq, g]]);
    const mine = value(g, after) - value(g, s.owner);
    const hurt = value(o, s.owner) - value(o, after);
    return mine + hurt * 0.5 > cost * 1.2;
  }

  function botBuild(g) {
    const pr = profile(g);
    const b = buildable(g).filter((i) => P(g).cash - buildPrice(g, i) >= reserve());
    const u = upgradable(g).filter((t) => P(g).cash - R.tierCosts[s.bought[g][TYPES.indexOf(t)]] >= reserve());
    const opts = decision().options;
    const idx = (pred) => opts.findIndex((o) => !o.disabled && o.data && pred(o.data));
    if (pr === 'random') {
      const live = opts.map((o, k) => k).filter((k) => !opts[k].disabled && opts[k].hidden && opts[k].data.act !== 'sell');
      return live.length && rng.next() < 0.4 ? rng.pick(live) : 3;
    }
    if (s.tradeAvailable && tradeRivals(g).length && bestTrade(g)) return 4;
    if (!opts[5].disabled && botPermit(g) != null) return 5;
    if (R.stakes && !opts[6]?.disabled && botStake(g)) return 6;
    // Fee gained per credit spent: apartments on the costliest district, tiers on all owned of that type.
    const cands = [];
    for (const i of b) {
      const bse = base(i);
      const now = s.apts[i] ? R.aptMult[s.apts[i] - 1] : R.fullDistrictMult;
      cands.push({ k: idx((x) => x.act === 'build' && x.i === i), gain: (bse * (R.aptMult[s.apts[i]] - now)) / buildPrice(g, i), kind: 'build' });
    }
    for (const t of u) {
      const k = TYPES.indexOf(t);
      const step = R.tierBonus[s.bought[g][k]] - (s.bought[g][k] ? R.tierBonus[s.bought[g][k] - 1] : 0);
      const fees = TYPE_SQUARES[t].filter((i) => s.owner[i] === g).reduce((a, i) => a + base(i) * step, 0);
      cands.push({ k: idx((x) => x.act === 'upgrade' && x.t === t), gain: (fees + (s.bought[g][k] === 2 ? 40 : 0)) / R.tierCosts[s.bought[g][k]], kind: 'tier' });
    }
    if (!cands.length) return 3;
    const weight = (c) => c.gain * (pr === 'district' ? (c.kind === 'build' ? 1.5 : 0.6) : pr === 'type' ? (c.kind === 'tier' ? 1.5 : 0.6) : 1);
    cands.sort((a, b2) => weight(b2) - weight(a));
    return cands[0].k;
  }

  // Which district permit a bot buys (district index or null).
  // Stakes: expected cut per round = share × the rival's current fees for that type × how often the
  // others land on one square (≈ 1 in 40 player-turns, a bit more with doubles).
  const stakeIncome = (o, t) => R.stakeShare * typeFees(o, t).reduce((a, b) => a + b, 0) * 0.03 * (alive().length - 1);
  // The stake to buy or switch to now, or null. Worth it when the cut repays the price before the
  // game ends; what it takes from the rival counts half again (it slows a competitor down).
  function botStake(g) {
    if (!stakeOpen(g) || profile(g) === 'random') return null;
    const price = stakePrice(g);
    if (P(g).cash - price < reserve() * 2) return null;
    const left = R.maxRounds ? Math.max(0, R.maxRounds - s.round + 1) : 15;
    let best = null;
    for (const o of stakeRivals(g)) for (const t of (R.stakeScope === 'all' ? ['all'] : TYPES)) {
      const v = stakeIncome(o, t);
      if (v > 0 && (!best || v > best.v)) best = { target: o, type: t, v };
    }
    if (!best) return null;
    const sw = offerFor(g).kind === 'switch';
    const cur = sw ? stakeIncome(s.stakes[g].target, s.stakes[g].type) : 0;
    if (sw && best.target === s.stakes[g].target && best.type === s.stakes[g].type) return null;
    // In net-worth games the part of the price that counts toward net worth isn't lost.
    const cost = R.maxRounds && !sw ? price * (1 - R.stakeNetWorth) : price;
    return (best.v - cur) * left * R.stakeBotValue >= cost ? best : null;
  }

  function botPermit(g) {
    const pr = profile(g);
    const cands = permitOptions(g).filter((d) => P(g).cash - permitCost(d) >= reserve());
    if (pr === 'random') return cands.length && rng.next() < 0.5 ? rng.pick(cands) : null;
    const ok = cands.filter((d) => {
      const mine = DISTRICT_SQUARES[d].filter((i) => s.owner[i] === g).length;
      const theirs = DISTRICT_SQUARES[d].filter((i) => s.owner[i] >= 0 && s.owner[i] !== g).length;
      if (pr === 'district') return mine >= 2 && theirs <= 1;
      if (pr === 'type') return mine === 4;
      return mine >= 3 && theirs === 0;
    });
    return ok.length ? ok[ok.length - 1] : null; // the costliest district pays most
  }

  function botSell(g, items) {
    let best = 0;
    let bestLoss = Infinity;
    items.forEach((it, k) => {
      let loss;
      if (it.kind === 'apt') loss = base(it.i) * 3;
      else loss = value(g, s.owner) - value(g, withSwap([[it.i, -1]]));
      loss /= Math.max(it.value, 1);
      if (loss < bestLoss) { bestLoss = loss; best = k; }
    });
    return best;
  }

  const CARD_VALUE = { crate: 100, bail: 40, insider: 60, fence: 30, permit: 50, voucher: 60, shield: 30, baddeal: -50, collector: -60, stimulus: 50, audit: -40, zoning: 0, merger: 10, boom: 10, curfew: -10 };

  function botChoice() {
    const d = decision();
    if (!d) return 0;
    const g = d.seat ?? s.current;
    const p = P(g);
    switch (s.phase) {
      case 'jail': return p.bail ? 1 : s.round <= 6 && p.cash >= 250 ? 0 : 2;
      case 'reroll': {
        const to = (p.pos + s.dice[0] + s.dice[1]) % 40;
        const bad = to === 30 || (s.owner[to] >= 0 && s.owner[to] !== g && fee(to) >= 60);
        return bad ? 1 : 0;
      }
      case 'buy': return botBuy(g, s.pending.sq, s.pending.price) ? 0 : 1;
      case 'takeover': return botTakeover(g, s.pending.sq) ? 0 : 1;
      case 'transit': return 0;
      case 'pickCard': {
        const [a, b] = s.pending.cards;
        return (CARD_VALUE[b] ?? 0) > (CARD_VALUE[a] ?? 0) ? 1 : 0;
      }
      case 'glitch': case 'glitchTeleport': case 'glitchSwap': case 'glitchCoin': case 'council': return s.fallback;
      case 'build': return botBuild(g);
      case 'permit': {
        const d0 = botPermit(g);
        const k = d.options.findIndex((o) => o.data === d0 && !o.disabled);
        return k >= 0 ? k : d.options.length - 1;
      }
      case 'pickBuild': case 'pickTier': case 'pickSell': return d.options.length - 1;
      case 'stakeRival': { const b = botStake(g); const k = b ? d.options.findIndex((o) => o.data === b.target && !o.disabled) : -1; return k >= 0 ? k : d.options.length - 1; }
      case 'stakeType': { const b = botStake(g); return b && b.target === s.pending.target ? d.options.findIndex((o) => o.data === b.type && !o.disabled) : d.options.length - 1; }
      // botChoice never writes state (phones replay moves), so the plan is recomputed each step.
      case 'tradeRival': {
        const t = bestTrade(g);
        return t ? d.options.findIndex((o) => o.data === t.rival) : d.options.length - 1;
      }
      case 'tradeWant': case 'tradeGive': case 'tradeCash': {
        const t = bestTradeWith(g, s.pending);
        const key = s.phase === 'tradeWant' ? 'want' : s.phase === 'tradeGive' ? 'give' : 'cash';
        const k = t ? d.options.findIndex((o) => o.data === t[key] && !o.disabled) : -1;
        return k >= 0 ? k : d.options.length - 1;
      }
      case 'tradeAnswer': {
        const { rival, want, give, cash } = s.pending;
        if (profile(rival) === 'random') return rng.next() < 0.5 ? 0 : 1;
        // Accept only fair-ish deals: my gain must be positive and at least half of what the
        // proposer gets (a rival completing a district is a threat, not a favour).
        const after = withSwap([[want, s.current], [give, rival]]);
        const mine = value(rival, after) - value(rival, s.owner) + cash;
        const theirs = valueAs(s.current, rival, after) - valueAs(s.current, rival, s.owner) - cash;
        return mine > 0 && mine >= theirs * 0.5 ? 0 : 1;
      }
      case 'debt': return botSell(g, d.options.map((o) => o.data));
      default: return 0;
    }
  }

  // Timeouts take the safe option (doc: pass on buying, end the turn).
  function timeoutChoice() {
    switch (s.phase) {
      case 'buy': case 'takeover': case 'tradeAnswer': return 1;
      case 'build': return 3;
      case 'permit': return decision().options.length - 1; // No thanks
      case 'reroll': case 'transit': case 'pickCard': return 0;
      case 'glitch': case 'glitchTeleport': case 'glitchSwap': case 'glitchCoin': case 'council': return s.fallback;
      case 'pickBuild': case 'pickTier': case 'pickSell': case 'stakeRival': case 'stakeType': case 'tradeRival': case 'tradeWant': case 'tradeGive': case 'tradeCash':
        return decision().options.length - 1; // Back
      default: return undefined; // roll, jail, debt → the bot moves
    }
  }

  // !build 12, !upgrade data, !sell 12 → hidden build-phase options.
  function command(alias, arg) {
    if (s.phase !== 'build') return -1;
    const opts = decision().options;
    const a = String(alias).toLowerCase();
    const v = String(arg ?? '').trim().toLowerCase();
    if (a === 'build' || a === 'sell') {
      const i = Number.parseInt(v, 10);
      return opts.findIndex((o) => o.hidden && o.data.act === a && (a === 'build' ? o.data.i : o.data.item.i) === i);
    }
    if (a === 'upgrade') {
      const t = TYPES.find((x) => x === v || TYPE_NAMES[x].toLowerCase().startsWith(v));
      return t ? opts.findIndex((o) => o.hidden && o.data.act === 'upgrade' && o.data.t === t) : -1;
    }
    return -1;
  }

  function ranking() {
    const living = alive().sort((a, b) => netWorth(b) - netWorth(a) || P(b).cash - P(a).cash);
    return [...living, ...[...s.out].reverse()];
  }

  // Chat backing: counts per game seat, set by the session (doc: Backing a player).
  // Core side votes (docs/GAME_API.md): the open City Council vote, and its result.
  function sideVote() {
    const v = s.sideVote;
    if (!v) return null;
    // Due once the round could end with this turn (the counting seat within a roll of Payday):
    // the Session then closes the vote with chat's votes so far, before the fallback would apply.
    const g = countingSeat();
    const due = s.current === g && P(g).pos + 12 >= 40;
    return { id: v.id, prompt: `City Council, round ${v.id}: pick this round's event`, seconds: R.voteSeconds, fallback: v.fallback, due, options: v.events.map((e) => ({ label: councilText(e) })) };
  }

  function side(kind, payload) {
    const events = [];
    const log = [];
    if (kind === 'backers') setBackers(payload?.counts);
    if (kind === 'vote' && s.sideVote && payload?.id === s.sideVote.id && s.phase !== 'over') {
      const e = s.sideVote.events[payload.index] ?? s.sideVote.events[s.sideVote.fallback];
      s.sideVote = null;
      applyCouncil(e, events, log);
      settle(events, log); // a data leak can leave someone in debt
    }
    return { events, log };
  }

  function setBackers(counts) { s.backers = s.seats.map((_, g) => Math.max(0, Math.floor(counts?.[g] ?? 0))); }

  // A viewer takes a bankrupt seat (Full and Classic): restarts at Payday Uplink.
  function rejoin(g) {
    if (!R.rejoin || !P(g).out || s.phase === 'over') return false;
    Object.assign(P(g), { cash: R.rejoinCash, pos: 0, out: false, jail: false, jailTries: 0, bail: 0, permit: false, fence: false, shield: false, overclock: false, reverse: false, doublePayday: false, voucher: 0 });
    s.permits[g].fill(false);
    s.out = s.out.filter((x) => x !== g);
    return true;
  }

  return {
    get state() { return s; },
    rules: R,
    decision, apply, botChoice, timeoutChoice, command, ranking,
    isDraw: () => false,
    sideVote, side,
    // Public line per seat for the HUD, dock and extension (core: game.seatStatus).
    // Winning screen (core: game.resultLine): net worth, and how far behind the winner.
    resultLine: (g) => {
      if (P(g).out) return 'bankrupt';
      const fmt = (n) => n.toLocaleString('en-US');
      const best = netWorth(ranking()[0]);
      const net = netWorth(g);
      return net >= best ? `${fmt(net)} cr net worth` : `${fmt(net)} cr · ${fmt(best - net)} behind`;
    },
    seatStatus: (g) => (P(g).out ? 'bankrupt' : `${P(g).cash.toLocaleString('en-US')} cr${P(g).jail ? ' · detained' : ''}${s.stakes[g] ? ` · stake in ${name(s.stakes[g].target)}` : ''}`),
    canBack: (g) => !P(g).out,
    canVote: () => false, // seated players never vote on chat's cards (doc: the city stays neutral)
    netWorth, fee, tier, setBackers, rejoin,
    save: () => JSON.parse(JSON.stringify(s)),
    saveLabel: () => (R.maxRounds ? `Round ${Math.min(s.round, R.maxRounds)} / ${R.maxRounds}` : `Round ${s.round}`),
  };
}
