// How the plaza skyline (city-skyline.js) should look for a game state: which plots
// have towers, whose they are and how many floors they have. No three.js here, so it is testable
// under node and reusable by another engine.

import MAP from './street-map.js';

// The plaza's lots, in the order they are built. Where they stand is in the street plan (street-map.js
// lots, by `id`), so that streets and buildings fit together. kind 'snap': a kit tower of w × d cells
// that grows up to `max` floors; any other kind is a landmark (models.landmark), turned by `rot`.
// A lot with `replaces` takes over those lots' ground when it is built (the small buildings make
// way for a city block). The big blocks come last. The megastructure is not a lot: megaPlan() below.
const LOTS = [
  { id: 1, kind: 'snap', w: 2, d: 2, max: 6 },
  { id: 2, kind: 'snap', w: 2, d: 1, max: 6 },
  { id: 3, kind: 'CityTower' },
  { id: 4, kind: 'CitySmall' },
  { id: 5, kind: 'CitySlim' },
  { id: 6, kind: 'snap', w: 1, d: 1, max: 5 },
  { id: 7, kind: 'snap', w: 2, d: 1, max: 3 },
  { id: 8, kind: 'CityStation' },
  { id: 9, kind: 'snap', w: 1, d: 1, max: 2 },
  { id: 10, kind: 'HK1' },          // small blocks fill the gaps
  { id: 11, kind: 'CityPump' },     // the filling station
  { id: 12, kind: 'HK6' },
  { id: 13, kind: 'HK5' },
  { id: 14, kind: 'HK4' },
  { id: 16, kind: 'CityCyberpunk', replaces: [2, 4] },
  { id: 17, kind: 'CityDystopia', replaces: [1, 3] },
].filter((p) => MAP.lots.some((l) => l.id === p.id)); // (a street plan may leave some out)
// (outside this file a lot is its place in this list, also in `replaces`)
export const PLOTS = LOTS.map((p) => ({
  max: 1, clear: [], ...p, ...MAP.lots.find((l) => l.id === p.id),
  replaces: (p.replaces ?? []).map((id) => LOTS.findIndex((q) => q.id === id)).filter((i) => i >= 0),
}));

// Commercial buildings (commercial-view.js) stand in the inner ring, straight in from their squares.
// A set piece (or lot) with `clear: [squares]` reaches into that ring: it makes way (isn't built)
// while one of those squares has a commercial building.
export const cleared = (game, squares = []) => squares.some((i) => (game.state.com?.[i] ?? 0) > 0);

// How many lots are built for a number of owned properties: one to start, then one more every
// ~2.1 properties, so the last block arrives with the board's last property (32).
export const lotsFor = (owned) => Math.min(PLOTS.length, 1 + Math.floor(owned * (PLOTS.length - 1) / 32));

// How built-up the city is (0 … PLOTS.length): what the street life (city-life.js) grows with.
export function cityLevel(game) {
  const owned = propsOf(game.state).reduce((a, b) => a + b, 0);
  return owned ? lotsFor(owned) : 0;
}

// Properties each player still in the game owns.
function propsOf(s) {
  const props = s.players.map(() => 0);
  s.owner.forEach((g) => { if (g >= 0 && !s.players[g]?.out) props[g]++; });
  return props;
}
// `count` things shared out by properties owned (largest remainder), the biggest owner first:
// [{ seat, n }]
function shareOut(props, count) {
  const total = props.reduce((a, b) => a + b, 0);
  if (!total) return [];
  const share = props.map((n) => (n / total) * count);
  const got = share.map(Math.floor);
  const order = share.map((v, g) => [v - Math.floor(v), g]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = got.reduce((a, b) => a + b, 0), n = 0; k < count; k++, n++) got[order[n % order.length][1]]++;
  return props.map((n, seat) => ({ seat, n: got[seat], props: n })).filter((x) => x.n).sort((a, b) => b.props - a.props || a.seat - b.seat);
}

// The megastructure: its core always stands, and one module joins it for every 4 properties owned on
// the board. The modules belong to the players by properties owned: the seat of module 1, 2, …
export const MEGA_MODULES = 8;
export function megaPlan(game) {
  const props = propsOf(game.state);
  const count = Math.min(MEGA_MODULES, Math.floor(props.reduce((a, b) => a + b, 0) / 4));
  return shareOut(props, count).flatMap(({ seat, n }) => Array(n).fill(seat));
}

// What the board says the skyline should look like: [{ plot, seat (-1: nobody), floors }]
// (floors: for kit towers; landmarks have 1).
export function skylinePlan(game) {
  const s = game.state;
  const props = propsOf(s), score = s.players.map(() => 0);
  s.owner.forEach((g, i) => { if (g >= 0 && !s.players[g]?.out) score[g] += 1 + (s.apts?.[i] ?? 0); });
  s.players.forEach((p, g) => {
    if (p.out || typeof game.tier !== 'function') return;
    for (const t of ['food', 'cyber', 'data', 'transit']) score[g] += 2 * (game.tier(g, t) || 0);
  });
  const total = props.reduce((a, b) => a + b, 0);
  if (!total) return []; // only the megastructure's core
  // Towers per player by their share of the properties; the biggest owner takes the first plots.
  const plan = [];
  let plot = 0;
  for (const { seat: g, n } of shareOut(props, lotsFor(total))) {
    const mine = [];
    for (let k = 0; k < n; k++) mine.push({ plot: plot++, seat: g, floors: 1 });
    // Floors: one per 1.5 points of the owner's score, handed out round the owner's towers.
    let budget = Math.floor(score[g] / 1.5) - mine.length;
    for (let grown = true; budget > 0 && grown;) {
      grown = false;
      for (const t of mine) if (budget > 0 && t.floors < PLOTS[t.plot].max) { t.floors++; budget--; grown = true; }
    }
    plan.push(...mine);
  }
  // A built city block takes over the lots it replaces.
  const gone = new Set(plan.flatMap((t) => PLOTS[t.plot].replaces));
  return plan.filter((t) => !gone.has(t.plot) && !cleared(game, PLOTS[t.plot].clear));
}
