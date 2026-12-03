// Glyph Hunt: grid generator, rules, and whole games through the Session (everyone plays /
// seated race, WiFi lockstep with the host's theme list).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeGrid, occurrences, DIFFICULTY_DIRS } from '../games/glyph/grid.js';
import { createGame, defaultThemes } from '../games/glyph/logic.js';
import { lan, lobbyInfo, adminCommand, alerts } from '../games/glyph/index.js';
import { alertText } from '../core/alert-list.js';
import { createRng } from '../core/rng.js';
import { checkWords, findProfanity } from '../core/words/index.js';
import { Session } from '../core/session.js';
import { createRegistry } from '../core/registry.js';
import { DevBridge } from '../bridges/dev.js';
import { LocalBridge } from '../bridges/local.js';
import { StatsStore } from '../core/stats.js';

const manifest = JSON.parse(readFileSync(new URL('../games/glyph/manifest.json', import.meta.url)));
const THEMES = defaultThemes();
const theme = (id) => THEMES.find((t) => t.id === id);

// ───────────── grid ─────────────

test('grid: every word placed once, in allowed directions; no stray theme words; same seed → same grid', () => {
  for (const diff of ['easy', 'normal', 'hard']) {
    for (const t of THEMES.slice(0, 12)) {
      for (const seed of [1, 2, 3]) {
        const g = makeGrid({ words: t.words, pool: t.words, size: 12, dirs: DIFFICULTY_DIRS[diff], count: 12, rng: createRng(seed) });
        assert.equal(g.cells.length, 144);
        assert.ok(g.words.length >= 10, `${t.id}: only ${g.words.length} words`);
        for (const w of g.words) {
          assert.equal(occurrences(g.cells, 12, w.letters).length, 1, `${t.id} ${w.letters}`);
          assert.equal(w.cells.map((i) => g.cells[i]).join(''), w.letters);
          assert.ok(DIFFICULTY_DIRS[diff].includes(w.dir));
        }
        for (const w of t.words) {
          if (!g.words.some((p) => p.letters === w.letters)) assert.equal(occurrences(g.cells, 12, w.letters).length, 0, `stray ${w.letters}`);
        }
      }
    }
  }
  const a = makeGrid({ words: theme('fruits').words, rng: createRng(42) });
  const b = makeGrid({ words: theme('fruits').words, rng: createRng(42) });
  assert.deepEqual(a, b);
});

test('grid: filler letters never spell a blocked word', () => {
  const t = theme('space');
  for (let seed = 1; seed <= 40; seed++) {
    const g = makeGrid({ words: t.words, pool: t.words, size: 12, dirs: DIFFICULTY_DIRS.hard, rng: createRng(seed) });
    const placed = new Set(g.words.flatMap((w) => w.cells));
    const n = 12;
    // every line, both ways
    const lines = [];
    for (let r = 0; r < n; r++) lines.push(Array.from({ length: n }, (_, c) => r * n + c));
    for (let c = 0; c < n; c++) lines.push(Array.from({ length: n }, (_, r) => r * n + c));
    for (let k = -(n - 1); k < n; k++) {
      const d1 = []; const d2 = [];
      for (let r = 0; r < n; r++) { if (r + k >= 0 && r + k < n) d1.push(r * n + r + k); if (n - 1 - r + k >= 0 && n - 1 - r + k < n) d2.push(r * n + n - 1 - r + k); }
      lines.push(d1, d2);
    }
    for (const line of lines) {
      for (const cells of [line, [...line].reverse()]) {
        const s = cells.map((i) => g.cells[i]).join('');
        const w = findProfanity(s);
        if (!w) continue;
        for (let at = s.indexOf(w); at !== -1; at = s.indexOf(w, at + 1)) {
          assert.ok(cells.slice(at, at + w.length).every((i) => placed.has(i)), `seed ${seed}: ${w} in filler`);
        }
      }
    }
  }
});

test('grid: two words where one hides in the other are never used together', () => {
  const words = checkWords(['Cake', 'Cupcake', 'Bus', 'Subway', 'Tram', 'Train', 'Ferry', 'Taxi', 'Plane']).words;
  for (let seed = 1; seed <= 30; seed++) {
    const g = makeGrid({ words, size: 10, count: 9, rng: createRng(seed) });
    const set = new Set(g.words.map((w) => w.letters));
    assert.ok(!(set.has('CAKE') && set.has('CUPCAKE')));
    assert.ok(!(set.has('BUS') && set.has('SUBWAY')));
  }
});

// ───────────── rules ─────────────

const user = (n) => ({ id: `u${n}`, login: `user${n}`, name: `User${n}` });

test('rules: everyone mode — first finder scores, case/spaces ignored, wrong and repeated guesses', () => {
  const g = createGame({ seats: ['cyan'], rng: createRng(7), rules: { mode: 'everyone' } });
  const w = g.state.words[0];
  assert.equal(g.guess('zzzzz', { user: user(1) }).wrong, true);
  assert.equal(g.guess('ab', { user: user(1) }), null); // too short to be a guess
  const typed = ` ${w.text.toLowerCase().split('').join(' ')} `;
  const res = g.guess(typed, { user: user(1) });
  assert.equal(res.events[0].type, 'found');
  assert.equal(res.events[0].points, w.letters.length);
  assert.equal(g.guess(w.text, { user: user(2) }).wrong, true); // already found
  assert.equal(g.state.players['u:u1'].points, w.letters.length);
  assert.match(g.decision().prompt, /to find/);
  assert.equal(g.decision().freeText.maxLength, 30);
});

test('rules: all words found → next grid; 3 grids → over; viewer winner and results', () => {
  const g = createGame({ seats: ['cyan'], rng: createRng(3), rules: { mode: 'everyone', rounds: 3 } });
  const themes = new Set();
  for (let round = 1; round <= 3; round++) {
    assert.equal(g.state.round, round);
    themes.add(g.state.theme.id);
    const words = [...g.state.words];
    let last;
    words.forEach((w, i) => { last = g.guess(w.text, { user: user(i % 3 === 0 ? 1 : 2) }); });
    assert.ok(last.events.some((e) => e.type === 'roundEnd'));
  }
  assert.equal(themes.size, 3, 'no theme twice in a game');
  assert.equal(g.state.phase, 'over');
  assert.equal(g.decision(), null);
  const top = Object.values(g.state.players).sort((a, b) => b.points - a.points)[0];
  if (!g.isDraw()) {
    assert.equal(g.winnerLabel(), top.name);
    assert.equal(g.viewerResults().winnerId, top.key.slice(2));
  }
  assert.equal(g.viewerResults().players.length, 2);
  assert.match(g.resultLine(0), /User\d \d+/);
});

test('rules: time up reveals the rest; nobody found anything → draw', () => {
  const g = createGame({ seats: ['cyan'], rng: createRng(5), rules: { mode: 'everyone', rounds: 1 } });
  const res = g.timeUp();
  const end = res.events.find((e) => e.type === 'roundEnd');
  assert.ok(end.last);
  assert.equal(end.words.filter((w) => !w.found).length, end.words.length);
  assert.equal(g.isDraw(), true);
  assert.deepEqual(g.viewerResults().players, []);
});

test('rules: seated mode — only seats count, bots find words, ranking by seat points', () => {
  const g = createGame({ seats: ['cyan', 'pink', 'lime'], rng: createRng(9), rules: { mode: 'seated', rounds: 1 } });
  const d = g.decision();
  assert.deepEqual(d.seats, [0, 1, 2]);
  assert.ok(d.botDelayMs > 0);
  assert.equal(g.decisionFor(1).options[0].hidden, true);
  const w = g.state.words[0];
  assert.equal(g.guess(w.text, { seat: null, user: user(9) }), null);
  g.guess(w.text, { seat: 1, user: user(1) });
  assert.equal(g.state.seatPoints[1], w.letters.length);
  const bot = g.apply(0, { seat: 2 });
  assert.equal(bot.events[0].seat, 2);
  assert.match(bot.log[0], /^A bot found/);
  assert.ok(g.state.seatPoints[2] > 0);
  assert.equal(g.winnerLabel(), null);
  assert.equal(g.viewerResults(), null);
  assert.deepEqual(g.ranking()[2], 0);
});

test('rules: a fixed theme from ctx is used for every grid; difficulty from ctx', () => {
  const t = theme('pirates');
  const g = createGame({ seats: ['cyan'], rng: createRng(1), rules: { mode: 'everyone', rounds: 2 }, ctx: { themes: [t, theme('birds')], themeId: 'pirates', difficulty: 'easy' } });
  assert.equal(g.state.theme.id, 'pirates');
  assert.equal(g.state.rules.difficulty, 'easy');
  for (const w of g.state.words) assert.ok(['E', 'S'].includes(w.dir));
  g.timeUp();
  assert.equal(g.state.theme.id, 'pirates');
});

// ───────────── whole games through the Session ─────────────

function fakeScheduler() {
  let id = 0; let now = 0;
  const timers = new Map();
  return {
    now: () => now,
    setTimeout: (fn, ms) => { timers.set(++id, { fn, at: now + ms }); return id; },
    clearTimeout: (i) => timers.delete(i),
    async step() {
      const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) return false;
      timers.delete(next[0]); now = next[1].at; next[1].fn();
      await tick();
      return true;
    },
  };
}
const tick = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };
const streamer = { id: 's', login: 'streamer', name: 'Streamer', isBroadcaster: true, isMod: true };
const glyphModule = { createGame, lan, lobbyInfo, adminCommand, alerts };
const registry = () => createRegistry([manifest], async () => glyphModule);
function memoryStorage() { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; }

async function session(config = {}) {
  const bridge = new DevBridge();
  const said = [];
  bridge.sendChat = async (t) => said.push(t);
  const sched = fakeScheduler();
  const stats = new StatsStore(memoryStorage());
  const s = new Session({ bridge, registry: registry(), scheduler: sched, stats, config: { afterGame: 'menu', predictions: false, botDelayMs: 100, lobbySeconds: 30, ...config } });
  const say = (u, text) => bridge.emit('chat', { user: u, text, platform: 'twitch' });
  return { s, bridge, sched, said, say, stats };
}

test('session: everyone plays — no !join, countdown starts at once, chat guesses, a viewer wins', async () => {
  const t = await session();
  const overs = [];
  t.s.on('gameOver', (o) => overs.push(o));
  t.say(streamer, '!bg play glyph');
  await tick();
  assert.equal(t.s.mode.id, 'everyone');
  assert.ok(t.s.lobbyEndsAt, 'countdown runs without anyone joining');
  assert.match(t.said.at(-1), /no !join needed/);
  t.say(user(1), '!join');
  await tick();
  assert.equal(t.s.seats.filter((x) => x.occupant?.type === 'human').length, 0, 'nobody gets a seat');
  while (t.s.phase !== 'playing' || !t.s.decision) await t.sched.step();
  assert.equal(t.s.activeSeatIdx.length, 1);
  for (let round = 0; round < 3; round++) {
    while (!t.s.decision?.freeText) await t.sched.step();
    const words = [...t.s.game.state.words];
    for (const [i, w] of words.entries()) t.say(user(i < 4 ? 1 : 2), w.text.toLowerCase());
    for (let k = 0; k < 30 && t.s.phase === 'playing' && t.s.game.state.round === round + 1; k++) await t.sched.step();
  }
  while (t.s.phase === 'playing') await t.sched.step();
  assert.equal(overs.length, 1);
  const players = Object.values(t.s.game.state.players).sort((a, b) => b.points - a.points);
  assert.equal(overs[0].winner.label, players[0].name);
  assert.ok(t.said.some((x) => x.includes(`🏆 ${players[0].name} wins Glyph Hunt`)));
  const st = t.stats.data.players;
  assert.equal(st.u1.played, 1);
  assert.equal(st.u2.played, 1);
  assert.equal(st[players[0].key.slice(2)].wins, 1);
});

test('session: seated race — bots fill to 2 and find words on their own; chat outside seats is ignored', async () => {
  const t = await session();
  t.say(streamer, '!bg play glyph seated');
  await tick();
  assert.equal(t.s.mode.id, 'seated');
  t.say(user(1), '!join');
  await tick();
  while (!t.s.decision?.freeText) await t.sched.step();
  assert.equal(t.s.activeSeatIdx.length, 2);
  const g = t.s.game.state;
  const w = g.words.find((x) => !x.found);
  t.say(user(5), w.text);   // not seated
  await tick();
  assert.equal(w.found, null);
  t.say(user(1), w.text);
  await tick();
  assert.equal(w.found.seat, 0);
  const before = g.seatPoints[1];
  for (let k = 0; k < 10 && g.seatPoints[1] === before; k++) await t.sched.step();
  assert.ok(g.seatPoints[1] > before, 'the bot found a word');
});

test('session: lobby hint and countdown text for everyone mode; mode-level botFillTo', async () => {
  const t = await session({ lobbySeconds: 60 });
  t.say(streamer, '!bg play glyph everyone');
  await tick();
  assert.equal(t.s.botFillTo, 0);
  assert.equal(t.s.seats[0].occupant?.type, 'crowd');
  while (!t.said.some((x) => x.startsWith('⏳'))) await t.sched.step();
  assert.match(t.said.find((x) => x.startsWith('⏳')), /everyone in chat plays/);
  t.say(streamer, '!bg mode seated');
  await tick();
  assert.equal(t.s.botFillTo, 2);
  assert.equal(t.s.seats[0].occupant, null);
});

test('WiFi: the follower gets the host\'s themes and stays identical through guesses and round changes', async () => {
  const hostBridge = new LocalBridge({ playerName: 'Host', playerId: 'host-phone' });
  const sched = fakeScheduler();
  const host = new Session({ bridge: hostBridge, registry: registry(), scheduler: sched, config: { afterGame: 'menu', predictions: false } });
  host.lanHost = true;
  const follower = new Session({ bridge: new LocalBridge({ playerName: 'F', playerId: 'f' }), registry: registry(), scheduler: fakeScheduler(), follower: true, config: { predictions: false } });
  // the host's own theme (as from the word list editor) must reach the follower
  const own = { id: 'custom-stream', theme: 'Our Stream', words: checkWords(['Lurker', 'Raid', 'Emote', 'Clip', 'Hype', 'Mods', 'Chat', 'Vibes']).words };
  glyphModule.prepare = async () => ({ themes: [own], themeId: 'custom-stream', difficulty: 'hard' });
  let chain = Promise.resolve();
  const errors = [];
  const send = (fn, m) => { const copy = JSON.parse(JSON.stringify(m)); chain = chain.then(() => fn(copy)).catch((e) => errors.push(e)); };
  host.on('lanStart', (spec) => send((m) => follower.followStart(m), spec));
  host.on('lanGuess', (m) => send((x) => follower.followGuess(x), m));
  host.on('lanApply', (m) => send((x) => follower.followApply(x), m));
  try {
    hostBridge.emit('chat', { user: hostBridge.user, text: '!bg play glyph', platform: 'local' });
    await tick();
    hostBridge.emit('chat', { user: hostBridge.user, text: '!bg start', platform: 'local' });
    while (!host.decision?.freeText) await sched.step();
    await chain; await tick();
    assert.equal(follower.game.state.theme.name, 'Our Stream');
    assert.equal(follower.game.state.grid.cells, host.game.state.grid.cells);
    const friend = { id: 'f', login: 'friend', name: 'Friend' };
    for (const w of [...host.game.state.words]) host.handleChat({ user: friend, text: w.text, platform: 'lan' });
    for (let k = 0; k < 20 && host.game.state.round === 1; k++) await sched.step();
    await chain; await tick();
    assert.deepEqual(errors, []);
    assert.equal(host.game.state.round, 2);
    assert.equal(follower.game.state.round, 2);
    assert.equal(follower.game.state.grid.cells, host.game.state.grid.cells);
    assert.deepEqual(follower.game.state.players, host.game.state.players);
  } finally {
    delete glyphModule.prepare;
  }
});

test('lobby chips: difficulty and theme cycle with "next" (phone chips and dock buttons send these)', async () => {
  // Node has no localStorage: back the shared storage with a fake companion that keeps nothing.
  const { useCompanionStorage } = await import('../core/storage.js');
  await useCompanionStorage('', { fetch: async () => new Response('{}'), local: null });
  const t = await session();
  t.say(streamer, '!bg play glyph');
  await tick();
  const chips = () => t.s.dockState().lobbyChips;
  const diff = () => chips().find((c) => c.label.startsWith('Difficulty')).label;
  assert.equal(chips().find((c) => c.label.startsWith('Difficulty')).cmd, '!bg difficulty next');
  t.say(streamer, '!bg difficulty normal');
  await tick();
  assert.equal(diff(), 'Difficulty: normal');
  for (const want of ['hard', 'easy', 'normal']) {
    t.say(streamer, '!bg difficulty next');
    await tick();
    assert.equal(diff(), `Difficulty: ${want}`);
  }
  t.say(user(3), '!bg difficulty next'); // not a mod
  await tick();
  assert.equal(diff(), 'Difficulty: normal');
  // no own themes yet → "next" stays on random
  t.say(streamer, '!bg theme next');
  await tick();
  assert.match(chips()[0].label, /Random themes/);
  assert.deepEqual(t.s.dockState().lobbyChips.map((c) => c.cmd), ['!bg theme next', '!bg difficulty next']);
});

test('alerts: grid started, every word found, grid done; the winner comes with game_ended', async () => {
  const t = await session();
  const got = [];
  t.s.on('alert', (a) => got.push(a));
  t.say(streamer, '!bg play glyph');
  await tick();
  const lobby = got.find((a) => a.key === 'lobby_opened');
  assert.equal(lobby.vars.entry, 'everyone');
  assert.equal(alertText('lobby_opened', lobby.vars).text, 'Glyph Hunt lobby is open — type any word you spot to play!');
  let words = 0;
  for (let round = 0; round < 3; round++) {
    while (!t.s.decision?.freeText) await t.sched.step();
    const list = [...t.s.game.state.words];
    words += list.length;
    const keep = round === 2 ? list.slice(0, -2) : list; // last grid: leave two words for the timer
    for (const [i, w] of keep.entries()) t.say(user(i % 2 ? 1 : 2), w.text);
    for (let k = 0; k < 60 && t.s.phase === 'playing' && t.s.game.state.round === round + 1 && !(round === 2 && t.s.game.state.phase === 'over'); k++) await t.sched.step();
  }
  while (t.s.phase === 'playing') await t.sched.step();
  const by = (k) => got.filter((a) => a.key === k);
  assert.equal(by('glyph_grid_started').length, 3, 'one per grid (not one per guess)');
  const g1 = by('glyph_grid_started')[0].vars;
  assert.equal(g1.round, 1); assert.equal(g1.rounds, 3); assert.equal(g1.wordCount, 12); assert.ok(g1.theme);
  assert.match(alertText('glyph_grid_started', g1).text, /^Glyph Hunt grid 1: .+ — 12 words hidden!$/);
  const found = by('glyph_word_found');
  assert.equal(found.length, words - 2);
  assert.match(found[0].vars.playerName, /^User\d$/);
  assert.equal(found[0].vars.word, found[0].vars.word.toUpperCase());
  assert.equal(found[0].vars.points, found[0].vars.word.replace(/[^A-Z]/g, '').length);
  assert.equal(found[0].vars.wordsLeft, 11);
  assert.ok(found.at(-1).vars.score >= found.at(-1).vars.points);
  const done = by('glyph_grid_done');
  assert.equal(done.length, 3);
  assert.equal(done[0].vars.missed, '');
  assert.equal(done[2].vars.last, true);
  assert.equal(done[2].vars.found, done[2].vars.total - 2);
  assert.equal(done[2].vars.missed.split(', ').length, 2);
  assert.match(done[2].vars.leaderName, /^User\d$/);
  const end = by('game_ended')[0].vars;
  assert.equal(end.winnerName, done[2].vars.leaderName);
});

test('team battle: !join picks a team, a first guess joins the smaller one, finds score for the team; stats, prediction, dock', async () => {
  const t = await session({ predictions: true });
  const preds = [];
  t.bridge.capabilities.predictions = true;
  t.bridge.prediction = { create: async (...a) => preds.push(['create', ...a]), resolve: async (i) => preds.push(['resolve', i]), cancel: async () => preds.push(['cancel']) };
  const got = [];
  t.s.on('alert', (a) => got.push(a));
  t.say(streamer, '!bg play glyph teams');
  await tick();
  assert.equal(t.s.mode.id, 'teams');
  assert.deepEqual(t.s.seats.filter((x) => x.occupant).map((x) => x.id), ['cyan', 'magenta']);
  assert.equal(t.s.botFillTo, 0);
  t.say(user(1), '!join cyan');
  t.say(user(2), '!join magenta');
  t.say(user(4), '!join');          // smaller team (tie → first): Cyan
  t.say(user(2), '!join cyan');     // switching is fine in the lobby
  t.say(user(2), '!join magenta');
  await tick();
  assert.deepEqual(t.s.teamSizes(), { 0: 2, 1: 1 });
  assert.ok(t.said.includes('User1 joined Team Cyan (1).'));
  const joins = got.filter((a) => a.key === 'player_joined');
  assert.equal(joins.length, 3, 'one join alert per viewer, not per switch');
  assert.equal(joins[0].vars.seatName, 'Team Cyan');
  const dock = t.s.dockState();
  assert.equal(dock.mode.teams, true);
  assert.deepEqual(dock.seats.filter((x) => x.type === 'crowd').map((x) => x.members), [2, 1]);

  while (!t.s.decision?.freeText) await t.sched.step();
  assert.equal(preds[0][0], 'create');
  assert.deepEqual(preds[0][2], ['Team Cyan', 'Team Magenta']);
  const g = t.s.game.state;
  const [w1, w2, w3] = g.words;
  t.say(user(3), w1.text);          // never joined → smaller team: Magenta (2 vs 1)
  t.say(user(1), '!join magenta');  // no switching once the game runs
  await tick();
  t.say(user(1), w2.text);
  t.say(user(2), w3.text);
  await tick();
  assert.equal(w1.found.seat, 1); assert.equal(w1.found.name, 'User3');
  assert.equal(w2.found.seat, 0, 'User1 stayed on Cyan');
  assert.equal(g.seatPoints[1], w1.letters.length + w3.letters.length);
  assert.equal(g.seatPoints[0], w2.letters.length);
  const found = got.filter((a) => a.key === 'glyph_word_found');
  assert.equal(found[0].vars.playerName, 'User3');
  assert.equal(found[0].vars.team, 'Team Magenta');
  assert.equal(found[0].vars.score, w1.letters.length, 'team total');
  assert.deepEqual(t.s.teamSizes(), { 0: 2, 1: 2 });

  // let the rest of the game run out on the timer
  while (t.s.phase === 'playing') await t.sched.step();
  const end = got.find((a) => a.key === 'game_ended').vars;
  const winner = g.seatPoints[1] > g.seatPoints[0] ? 'Magenta' : 'Cyan';
  assert.equal(end.winnerName, `Team ${winner}`);
  assert.ok(t.said.some((x) => x.includes(`🏆 Team ${winner} wins Glyph Hunt`)));
  assert.equal(preds.at(-1)[0], 'resolve');
  const st = t.stats.data.players;
  const team = winner === 'Magenta' ? ['u2', 'u3'] : ['u1', 'u4'];
  const other = winner === 'Magenta' ? ['u1', 'u4'] : ['u2', 'u3'];
  for (const id of team) assert.equal(st[id].wins, 1, `${id} won with the team`);
  for (const id of other) { assert.equal(st[id].wins, 0); assert.equal(st[id].played, 1); }
});

test('team battle rules: team scores, MVP in the result line, ties are a draw', () => {
  const g = createGame({ seats: ['cyan', 'magenta'], rng: createRng(4), rules: { mode: 'teams', rounds: 1 } });
  assert.deepEqual(g.decision().seats, []);
  const [a, b] = g.state.words;
  assert.equal(g.guess(a.text, { seat: null, user: user(1) }), null, 'the core always sends the team');
  g.guess(a.text, { seat: 0, user: user(1) });
  g.guess(b.text, { seat: 1, user: user(2) });
  assert.equal(g.state.players['u:u1'].seat, 0);
  assert.match(g.resultLine(0), new RegExp(`^${a.letters.length} pts · 1 words · MVP User1$`));
  assert.equal(g.winnerLabel(), null);
  assert.equal(g.viewerResults(), null);
  assert.equal(g.isDraw(), a.letters.length === b.letters.length);
});

test('team picks reach WiFi followers: teamMembers on the host, followLobby({teams}) → teamSizes/teamOf on the follower', async () => {
  const host = await session();
  host.say(streamer, '!bg play glyph teams');
  await tick();
  host.say(user(1), '!join cyan');
  host.say(user(2), '!join magenta');
  host.say(user(3), '!join magenta');
  await tick();
  assert.deepEqual(host.s.teamMembers(), { u1: 0, u2: 1, u3: 1 });
  assert.deepEqual(host.s.teamOf('u2'), { seat: 1, g: null }, 'no active seats before the start');
  assert.equal(host.s.teamOf('u9'), null);
  assert.equal(host.s.teamOf(null), null);

  const f = await session();
  await f.s.followLobby({ gameId: 'glyph', modeId: 'teams', seats: host.s.seats, botFillTo: 0, teams: host.s.teamMembers() });
  assert.equal(f.s.phase, 'lobby');
  assert.deepEqual(f.s.teamSizes(), { 0: 1, 1: 2 });
  assert.equal(f.s.teamOf('u1').seat, 0);
  // a later snapshot replaces the old one (u3 switched)
  await f.s.followLobby({ gameId: 'glyph', modeId: 'teams', seats: host.s.seats, botFillTo: 0, teams: { u1: 0, u2: 1, u3: 0 } });
  assert.deepEqual(f.s.teamSizes(), { 0: 2, 1: 1 });
  // no teams sent (older host) → empty, not a crash
  await f.s.followLobby({ gameId: 'glyph', modeId: 'teams', seats: host.s.seats, botFillTo: 0 });
  assert.deepEqual(f.s.teamMembers(), {});
});
