// Megacity Tycoon balance simulation: thousands of seeded bot games, no renderer.
//   node tools/sim-megacity.mjs [--games 2000] [--json] [--set key=value …]
// --set overrides a rule for every run, e.g. --set takeoverPremium=2.5 --set tierCounts=3,5,6
// Targets come from the design doc (Balance plan).
import { createGame } from '../games/megacity/logic.js';
import { createRng } from '../core/rng.js';

const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf(`--${k}`); return i === -1 ? d : args[i + 1]; };
const GAMES = Number(flag('games', 2000));
const JSON_OUT = args.includes('--json');
const ONLY = flag('mode', null); // quick | full | classic
const overrides = {};
args.forEach((a, i) => {
  if (a !== '--set') return;
  const [k, v] = args[i + 1].split('=');
  overrides[k] = v.includes(',') ? v.split(',').map(Number) : v === 'true' ? true : v === 'false' ? false : Number.isNaN(Number(v)) ? v : Number(v);
});

const SEATS = ['red', 'blue', 'green', 'yellow', 'violet', 'orange'];
const MODES = {
  quick: { maxRounds: 8, trading: 'exchange' },
  full: { maxRounds: 15, trading: 'payday' },
  classic: { maxRounds: 0, trading: 'both', rejoin: false },
};

function run(profiles, rules, seed, backers = true) {
  const n = profiles.length;
  const rng = createRng(seed);
  // Rotate the line-up so no profile always moves first.
  const shift = seed % n;
  const order = profiles.map((_, k) => profiles[(k + shift) % n]);
  const g = createGame({ seats: SEATS.slice(0, n), rng, rules: { ...rules, ...overrides, botProfiles: order } });
  if (backers) g.setBackers(order.map((_, k) => (seed * 7 + k * 3) % 5));
  const t3 = {}; // type → { seat, round } of the first player to reach tier 3
  const buyers = new Set();
  const held = {}; // seat → round the stake was bought
  let leader10 = null; // who led (net worth) when round 10 began
  const m = { stakes: 0, switches: 0, stakeCut: 0, stakeOnLeader: 0, takeovers: 0, trades: 0, offers: 0, firstBankrupt: null, decisions: 0, builds: 0, tiers: 0, cashIn: 0 };
  while (g.decision() && m.decisions < 200000) {
    const { events } = g.apply(g.botChoice());
    m.decisions++;
    if (leader10 == null && g.state.round >= 10) leader10 = g.ranking()[0];
    const sv = g.sideVote(); // chat's City Council vote: no voters in the sim → its fallback
    if (sv) events.push(...g.side('vote', { id: sv.id, index: sv.fallback }).events);
    for (const e of events) {
      if (e.type === 'takeover') m.takeovers++;
      if (e.type === 'trade') m.trades++;
      if (e.type === 'trade' || e.type === 'tradeDeclined') m.offers++;
      if (e.type === 'build') m.builds++;
      if (e.type === 'stake') { m[e.switched ? 'switches' : 'stakes']++; buyers.add(e.seat); if (g.ranking()[0] === e.target) m.stakeOnLeader++; if (!e.switched) held[e.seat] = g.state.round; }
      if (e.type === 'pay' && e.why === 'stake') m.stakeCut += e.amount;
      if (e.type === 'tier') { m.tiers++; if (e.tier === 3 && !t3[e.typeId]) t3[e.typeId] = { seat: e.seat, round: g.state.round }; }
      if (e.type === 'pay' && e.to >= 0) m.cashIn += e.amount;
      if (e.type === 'bankrupt' && m.firstBankrupt == null) m.firstBankrupt = g.state.round;
    }
  }
  const top = g.ranking()[0];
  const winner = order[top];
  const perks = Object.fromEntries(Object.entries(t3).map(([t, x]) => [t, { won: x.seat === top, round: x.round, profile: order[x.seat] }]));
  m.buyers = buyers.size;
  m.leader10 = leader10 == null ? null : leader10 === top ? 1 : 0;
  m.stakeRounds = Object.values(held).reduce((a, r) => a + Math.max(1, g.state.round - r), 0);
  m.buyerWon = buyers.has(top) ? 1 : 0;
  return { winner, perks, rounds: g.state.round, finished: !g.decision(), ...m };
}

function batch(profiles, rules, games = GAMES) {
  const wins = {};
  const res = [];
  for (let seed = 1; seed <= games; seed++) {
    const r = run(profiles, rules, seed * 7919);
    wins[r.winner] = (wins[r.winner] ?? 0) + 1;
    res.push(r);
  }
  const avg = (k) => res.reduce((a, r) => a + (r[k] ?? 0), 0) / res.length;
  const share = Object.fromEntries(Object.entries(wins).map(([k, v]) => [k, v / games]));
  // Win rate per seat of that profile (a profile may sit twice).
  const perSeat = Object.fromEntries([...new Set(profiles)].map((p) => [p, (wins[p] ?? 0) / games / profiles.filter((x) => x === p).length]));
  const rounds = res.map((r) => r.rounds).sort((a, b) => a - b);
  const bank = res.filter((r) => r.firstBankrupt != null);
  return {
    profiles: profiles.join(' v '),
    share, perSeat,
    avgRounds: avg('rounds'),
    p90Rounds: rounds[Math.floor(rounds.length * 0.9)],
    unfinished: res.filter((r) => !r.finished).length,
    takeovers: avg('takeovers'), trades: avg('trades'), offers: avg('offers'),
    builds: avg('builds'), tiers: avg('tiers'),
    stakes: avg('stakes'), switches: avg('switches'), stakeCut: avg('stakeCut'), cutPerRound: res.reduce((a, r) => a + r.stakeCut, 0) / Math.max(1, res.reduce((a, r) => a + (r.stakeRounds ?? 0), 0)), stakeOnLeader: res.reduce((a, r) => a + r.stakeOnLeader, 0) / Math.max(1, res.reduce((a, r) => a + r.stakes + r.switches, 0)),
    buyerWin: (() => { const w = res.filter((r) => r.buyers > 0); return w.length ? { games: w.length / res.length, won: w.reduce((a, r) => a + r.buyerWon, 0) / w.reduce((a, r) => a + r.buyers, 0) } : null; })(),
    feesPerRound: res.reduce((a, r) => a + r.cashIn / Math.max(r.rounds, 1), 0) / res.length,
    bankruptBy5: bank.filter((r) => r.firstBankrupt <= 5).length / games,
    firstBankrupt: bank.length ? bank.reduce((a, r) => a + r.firstBankrupt, 0) / bank.length : null,
    decisions: avg('decisions'),
  };
}

const pct = (x) => `${(x * 100).toFixed(0)}%`;
const report = [];
const line = (s) => { if (!JSON_OUT) console.log(s); };

//   node tools/sim-megacity.mjs --perks [--games-quick 10000 --games-full 3000 --games-classic 1500] [--set dataPerk=payday]
// --stakes: Full and Classic, 4 players: win rates, game length, stakes bought / switched, their cut,
// and how often the leader at round 10 still wins (catch-up).
if (args.includes('--stakes')) {
  const out = [];
  for (const mode of ['full', 'classic']) {
    if (ONLY && mode !== ONLY) continue;
    const games = Number(flag(`games-${mode}`, GAMES));
    for (const lu of [['district', 'type', 'mixed', 'random'], ['mixed', 'mixed', 'mixed', 'mixed']]) {
      const res = [];
      for (let seed = 1; seed <= games; seed++) res.push(run(lu, MODES[mode], seed * 7919));
      const sum = (k) => res.reduce((a, r) => a + (r[k] ?? 0), 0);
      const l10 = res.filter((r) => r.leader10 != null);
      const rounds = res.map((r) => r.rounds).sort((a, b) => a - b);
      const row = {
        mode, lineup: lu.join(' v '), games,
        perSeat: Object.fromEntries([...new Set(lu)].map((p) => [p, res.filter((r) => r.winner === p).length / games / lu.filter((x) => x === p).length])),
        avgRounds: sum('rounds') / games, p90Rounds: rounds[Math.floor(games * 0.9)],
        stakes: sum('stakes') / games, switches: sum('switches') / games, cutPerGame: sum('stakeCut') / games,
        cutPerRound: sum('stakeCut') / Math.max(1, sum('stakeRounds')),
        onLeader: sum('stakeOnLeader') / Math.max(1, sum('stakes') + sum('switches')),
        leader10Wins: l10.length ? l10.reduce((a, r) => a + r.leader10, 0) / l10.length : null,
      };
      out.push(row);
      if (!JSON_OUT) console.log(`${mode.padEnd(8)} ${row.lineup.padEnd(32)} ${Object.entries(row.perSeat).map(([k, v]) => `${k} ${pct(v)}`).join(' ').padEnd(40)} rounds ${row.avgRounds.toFixed(1)} p90 ${row.p90Rounds} | leader@10 wins ${row.leader10Wins == null ? '–' : pct(row.leader10Wins)} | stakes ${row.stakes.toFixed(2)}+${row.switches.toFixed(2)} sw, cut ${row.cutPerGame.toFixed(0)}/game ${row.cutPerRound.toFixed(0)}/stake-round, on leader ${pct(row.onLeader)}`);
    }
  }
  if (JSON_OUT) console.log(JSON.stringify({ games: GAMES, overrides, stakes: out }, null, 1));
  process.exit(0);
}

// --perks: how much each type's tier-3 perk is worth. For every type, how often someone reaches
// tier 3 and how often the first player to get there wins (fair share = 1 / players).
if (args.includes('--perks')) {
  const TYPES = ['food', 'cyber', 'data', 'transit'];
  const out = [];
  for (const [mode, rules] of Object.entries(MODES)) {
    if (ONLY && mode !== ONLY) continue;
    const games = Number(flag(`games-${mode}`, GAMES));
    for (const lu of [['district', 'type', 'mixed', 'random'], ['district', 'type', 'mixed', 'mixed', 'type', 'district']]) {
      const res = [];
      for (let seed = 1; seed <= games; seed++) res.push(run(lu, rules, seed * 7919));
      const row = { mode, lineup: lu.join(' v '), players: lu.length, avgRounds: res.reduce((a, r) => a + r.rounds, 0) / res.length, types: {} };
      for (const t of TYPES) {
        const got = res.filter((r) => r.perks[t]);
        row.types[t] = { reached: got.length / res.length, win: got.length ? got.filter((r) => r.perks[t].won).length / got.length : null, round: got.length ? got.reduce((a, r) => a + r.perks[t].round, 0) / got.length : null };
      }
      row.perSeat = Object.fromEntries([...new Set(lu)].map((p) => [p, res.filter((r) => r.winner === p).length / res.length / lu.filter((x) => x === p).length]));
      out.push(row);
      if (!JSON_OUT) {
        console.log(`${mode.padEnd(8)} ${row.lineup.padEnd(46)} fair ${pct(1 / lu.length)} | ` + TYPES.map((t) => {
          const x = row.types[t];
          return `${t} T3 ${pct(x.reached)} win ${x.win == null ? '–' : pct(x.win)} (r${x.round?.toFixed(1) ?? '–'})`;
        }).join(' · '));
      }
    }
  }
  if (JSON_OUT) console.log(JSON.stringify({ games: GAMES, overrides, perks: out }, null, 1));
  process.exit(0);
}

line(`Megacity Tycoon sim — ${GAMES} games per line${Object.keys(overrides).length ? `, overrides ${JSON.stringify(overrides)}` : ''}\n`);
for (const [mode, rules] of Object.entries(MODES)) {
  if (ONLY && mode !== ONLY) continue;
  line(`== ${mode} (${rules.maxRounds ? `${rules.maxRounds} rounds` : 'last player standing'}, trading ${rules.trading}) ==`);
  const lineups = [
    ['district', 'type'],
    ['district', 'type', 'district', 'type'],
    ['district', 'random'],
    ['type', 'random'],
    ['mixed', 'random'],
    ['district', 'type', 'mixed', 'random'],
    ['district', 'type', 'mixed', 'mixed', 'type', 'district'],
  ];
  for (const lu of lineups) {
    const b = batch(lu, rules);
    report.push({ mode, ...b });
    const wr = Object.entries(b.perSeat).map(([k, v]) => `${k} ${pct(v)}`).join(', ');
    line(`${b.profiles.padEnd(46)} win/seat: ${wr.padEnd(44)} rounds ${b.avgRounds.toFixed(1)} (p90 ${b.p90Rounds}) ` +
      `takeovers ${b.takeovers.toFixed(1)} trades ${b.trades.toFixed(1)}/${b.offers.toFixed(1)} fees/round ${b.feesPerRound.toFixed(0)}` +
      `${b.unfinished ? ` UNFINISHED ${b.unfinished}` : ''}` +
      (overrides.stakes ? ` | stakes ${b.stakes.toFixed(2)} sw ${b.switches.toFixed(2)} cut ${b.stakeCut.toFixed(0)} (${b.cutPerRound.toFixed(0)}/stake-round) on-leader ${pct(b.stakeOnLeader)}${b.buyerWin ? ` buyer-win ${pct(b.buyerWin.won)} (in ${pct(b.buyerWin.games)} of games)` : ''}` : ''));
  }
  line('');
}

// Targets from the design doc.
const find = (mode, p) => report.find((r) => r.mode === mode && r.profiles === p);
const checks = [];
for (const mode of Object.keys(MODES)) {
  if (ONLY && mode !== ONLY) continue;
  const h = find(mode, 'district v type');
  const d = h.perSeat.district;
  checks.push([`${mode}: District vs Type within 40–60%`, d >= 0.4 && d <= 0.6, `district ${pct(d)}`]);
  checks.push([`${mode}: both beat Random clearly (>65%)`, find(mode, 'district v random').perSeat.district > 0.65 && find(mode, 'type v random').perSeat.type > 0.65,
    `district ${pct(find(mode, 'district v random').perSeat.district)}, type ${pct(find(mode, 'type v random').perSeat.type)}`]);
}
const c4 = find('classic', 'district v type v mixed v random');
if (c4) checks.push(['classic: 90% of 4-player games end within 40 rounds', c4.p90Rounds <= 40, `p90 ${c4.p90Rounds} rounds`]);
const q4 = find('quick', 'district v type v mixed v random');
if (q4) checks.push(['quick: no bankruptcy before round 5', q4.bankruptBy5 === 0, `${(q4.bankruptBy5 * 100).toFixed(1)}% of games`]);

line('== Targets ==');
for (const [label, ok, detail] of checks) line(`${ok ? 'PASS' : 'MISS'}  ${label} — ${detail}`);
if (JSON_OUT) console.log(JSON.stringify({ games: GAMES, overrides, report, checks }, null, 1));
