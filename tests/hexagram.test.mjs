// Hexagram: colour rules, Hive Mind and Team Duel rules, whole games through the Session,
// WiFi lockstep, alerts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scoreGuess, letterStates, createGame, DICT } from '../games/hexagram/logic.js';
import { lan, lobbyInfo, adminCommand, alerts } from '../games/hexagram/index.js';
import { createRng } from '../core/rng.js';
import { Session } from '../core/session.js';
import { createRegistry } from '../core/registry.js';
import { DevBridge } from '../bridges/dev.js';
import { LocalBridge } from '../bridges/local.js';
import { StatsStore } from '../core/stats.js';
import { alertText } from '../core/alert-list.js';

const manifest = JSON.parse(readFileSync(new URL('../games/hexagram/manifest.json', import.meta.url)));
const user = (n) => ({ id: `u${n}`, login: `user${n}`, name: `User${n}` });
// A valid word that isn't the answer and shares no letter with it (if possible).
const miss = (answer, i = 0) => DICT.everyday.filter((w) => w !== answer && ![...w].some((c) => answer.includes(c)))[i] ?? DICT.everyday.find((w) => w !== answer);

test('colours: greens first, a letter is only marked as often as the answer has it', () => {
  assert.equal(scoreGuess('letter', 'better'), 'xggggg');
  assert.equal(scoreGuess('barber', 'rabbit'), 'ygygxx');
  assert.equal(scoreGuess('harbor', 'harbor'), 'gggggg');
  assert.equal(scoreGuess('zzzzzz', 'harbor'), 'xxxxxx');
  assert.equal(scoreGuess('rrrrrr', 'harbor'), 'xxgxxg'); // two Rs in HARBOR: only those two
  assert.deepEqual(letterStates([{ word: 'barber', marks: 'ygygxx' }]), { b: 'g', a: 'g', r: 'y', e: 'x' });
});

test('Hive Mind: one word per message, valid words only, first guess fills the row, lock between rows', () => {
  const g = createGame({ seats: ['cyan'], rng: createRng(1), rules: { mode: 'hive' } });
  const answer = g.state.answers[0];
  assert.ok(DICT.isEveryday(answer));
  assert.equal(g.guess('good luck everyone', { user: user(1) }), null, 'a sentence is not a guess');
  assert.equal(g.guess('abcde', { user: user(1) }), null, 'wrong length: ignored');
  assert.equal(g.guess('qqqqqq', { user: user(1) }).wrong, true, 'not a word');
  const w1 = miss(answer);
  const r1 = g.guess(w1.toUpperCase(), { user: user(1), elapsedMs: 1000 });
  assert.equal(r1.events[0].type, 'row');
  assert.equal(r1.events[0].word, w1);
  assert.equal(g.guess(miss(answer, 1), { user: user(2), elapsedMs: 2000 }), null, 'row still locked');
  assert.equal(g.guess(w1, { user: user(2), elapsedMs: 9000 }), null, 'already on the board');
  g.guess(miss(answer, 1), { user: user(2), elapsedMs: 9000 });
  assert.equal(g.state.boards[0].rows.length, 2);
  const solve = g.guess(answer, { user: user(3), elapsedMs: 20000 });
  assert.equal(solve.events[0].solved, true);
  assert.equal(solve.events[0].points, 7 - 3, 'solving scores 7 − rows used');
  const end = solve.events.find((e) => e.type === 'wordEnd');
  assert.deepEqual(end.answers, [answer]);
  assert.equal(end.result.solvedBy, 'User3');
  assert.equal(g.state.round, 2);
  assert.equal(g.state.boards[0].rows.length, 0);
});

test('Hive Mind: new greens score for the typist; 6 misses end the word; game over after `words` words', () => {
  const g = createGame({ seats: ['cyan'], rng: createRng(5), rules: { mode: 'hive', words: 2 } });
  for (let round = 1; round <= 2; round++) {
    const answer = g.state.answers[0];
    // a guess with exactly the answer's first letter right
    const half = DICT.everyday.find((w) => w[0] === answer[0] && w !== answer && [...w].slice(1).every((c, i) => c !== answer[i + 1]));
    let t = 0;
    const r = g.guess(half, { user: user(1), elapsedMs: (t += 5000) });
    assert.ok(r.events[0].points >= 1);
    for (let i = 0; g.state.round === round && i < 10; i++) g.guess(miss(answer, i), { user: user(2), elapsedMs: (t += 5000) });
  }
  assert.equal(g.state.phase, 'over');
  assert.equal(g.decision(), null);
  assert.equal(g.state.history.length, 2);
  assert.equal(g.winnerLabel(), 'User1');
  assert.equal(g.viewerResults().winnerId, 'u1');
});

test('Team Duel: one vote per viewer per row, most votes (then earliest) wins the row, no votes = lost row', () => {
  const g = createGame({ seats: ['cyan', 'magenta'], rng: createRng(3), rules: { mode: 'teams', words: 3 } });
  assert.notEqual(g.state.answers[0], g.state.answers[1]);
  const [a0, a1] = g.state.answers;
  const x = miss(a0, 0); const y = miss(a0, 1);
  assert.equal(g.guess(x, { seat: null, user: user(1) }), null, 'the core always sends the team');
  g.guess(x, { seat: 0, user: user(1) });
  g.guess(y, { seat: 0, user: user(2) });
  g.guess(y, { seat: 0, user: user(3) });
  g.guess(x, { seat: 0, user: user(3) });          // user 3 changes their vote: x 2, y 1
  assert.equal(g.guess(x, { seat: 0, user: user(3) }), null, 'same vote again changes nothing');
  assert.equal(g.state.votes[0][x].count, 2);
  const res = g.timeUp();
  const rows = res.events.filter((e) => e.type === 'row');
  assert.equal(rows[0].word, x);
  assert.equal(rows[0].votes, 2);
  assert.equal(rows[1].word, null, 'Magenta voted nothing: row lost');
  assert.equal(g.state.row, 1);
  assert.equal(g.decision().id, 'w1-r1');
  // Magenta solves in row 2, Cyan doesn't → Magenta wins the word
  g.guess(a1, { seat: 1, user: user(4) });
  g.guess(miss(a0, 2), { seat: 0, user: user(1) });
  const r2 = g.timeUp();
  const end = r2.events.find((e) => e.type === 'wordEnd');
  assert.deepEqual(end.result.winners, [1]);
  assert.deepEqual(g.state.seatPoints, [0, 1]);
  assert.equal(g.state.round, 2);
});

test('Team Duel: same row = tie; best of 3 ends at 2 won words', () => {
  const g = createGame({ seats: ['cyan', 'magenta'], rng: createRng(8), rules: { mode: 'teams', words: 3 } });
  // word 1: both solve in row 1 → tie
  g.guess(g.state.answers[0], { seat: 0, user: user(1) });
  g.guess(g.state.answers[1], { seat: 1, user: user(2) });
  let r = g.timeUp();
  assert.deepEqual(r.events.find((e) => e.type === 'wordEnd').result.winners, [0, 1]);
  assert.deepEqual(g.state.seatPoints, [0, 0]);
  // words 2 and 3: Cyan solves at once
  for (let i = 0; i < 2; i++) { g.guess(g.state.answers[0], { seat: 0, user: user(1) }); r = g.timeUp(); }
  assert.deepEqual(g.state.seatPoints, [2, 0]);
  assert.equal(g.state.phase, 'over');
  assert.ok(r.events.find((e) => e.type === 'wordEnd').last);
  assert.deepEqual(g.ranking(), [0, 1]);
  assert.equal(g.isDraw(), false);
});

// ───────────── through the Session ─────────────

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
const mod = { createGame, lan, lobbyInfo, adminCommand, alerts };
const registry = () => createRegistry([manifest], async () => mod);
function memoryStorage() { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; }

async function session(config = {}) {
  const bridge = new DevBridge();
  const said = [];
  bridge.sendChat = async (t) => said.push(t);
  const sched = fakeScheduler();
  const stats = new StatsStore(memoryStorage());
  const s = new Session({ bridge, registry: registry(), scheduler: sched, stats, config: { afterGame: 'menu', predictions: false, lobbySeconds: 30, ...config } });
  const say = (u, text) => bridge.emit('chat', { user: u, text, platform: 'twitch' });
  const got = [];
  s.on('alert', (a) => got.push(a));
  return { s, bridge, sched, said, say, stats, got };
}

test('session: Hive Mind with chat — rows fill from chat, a viewer wins, alerts', async () => {
  // Hive Mind's row lock uses real elapsed time; with a fake clock all guesses land at ~0 ms,
  // so one guess per row: wait out the lock with a tiny rowLockMs.
  const t = await session();
  mod.prepare = async () => ({ words: 1 }); // a one-word game
  t.say(streamer, '!bg play hexagram');
  await tick();
  assert.equal(t.s.mode.id, 'hive');
  while (!t.s.decision?.freeText) await t.sched.step();
  delete mod.prepare;
  assert.equal(t.s.game.state.rules.words, 1);
  const answer = t.s.game.state.answers[0];
  t.say(user(1), 'this is just chat');
  t.say(user(1), miss(answer));
  await tick();
  assert.equal(t.s.game.state.boards[0].rows.length, 1);
  await new Promise((r) => setTimeout(r, 2600)); // the row lock (2.5 s)
  t.say(user(2), answer);
  for (let k = 0; k < 40 && t.s.phase === 'playing'; k++) await t.sched.step();
  assert.notEqual(t.s.phase, 'playing');
  const started = t.got.filter((a) => a.key === 'hexagram_word_started');
  assert.equal(started.length, 1);
  assert.equal(alertText('hexagram_word_started', started[0].vars).text, 'Hexagram word 1 of 1 — find the 6-letter word!');
  const done = t.got.find((a) => a.key === 'hexagram_word_done').vars;
  assert.equal(done.answer, answer.toUpperCase());
  assert.equal(done.solved, true);
  assert.equal(done.winnerName, 'User2');
  assert.equal(done.rows, 2);
  assert.equal(t.got.find((a) => a.key === 'game_ended').vars.winnerName, 'User2', 'solving (5) beats a miss (0)');
  assert.equal(t.stats.data.players.u2.wins, 1);
});

test('session: Team Duel — row windows close on the timer, the most typed word is played', async () => {
  const t = await session();
  t.say(streamer, '!bg play hexagram teams');
  await tick();
  assert.equal(t.s.mode.id, 'teams');
  t.say(user(1), '!join cyan');
  t.say(user(2), '!join magenta');
  t.say(user(3), '!join cyan');
  await tick();
  while (!t.s.decision?.freeText) await t.sched.step();
  const g = t.s.game.state;
  const [a0, a1] = g.answers;
  const w = miss(a0);
  t.say(user(1), w);
  t.say(user(3), w);
  t.say(user(2), a1);              // Magenta cracks it in row 1
  await tick();
  assert.equal(Object.keys(g.voters[0]).length, 2);
  assert.equal(g.boards[0].rows.length, 0, 'nothing is played before the window closes');
  for (let k = 0; k < 20 && g.round === 1; k++) await t.sched.step(); // window timer → rows, word ends
  assert.deepEqual(g.seatPoints, [0, 1]);
  assert.equal(g.round, 2);
  const done = t.got.find((a) => a.key === 'hexagram_word_done').vars;
  assert.equal(done.winnerName, 'Team Magenta');
  assert.equal(done.answer, `${a0.toUpperCase()} / ${a1.toUpperCase()}`);
});

test('lobby chip: !bg words next cycles 3 ↔ 5 (phones tap it, the dock clicks it)', async () => {
  const { useCompanionStorage } = await import('../core/storage.js');
  await useCompanionStorage('', { fetch: async () => new Response('{}'), local: null });
  const t = await session();
  t.say(streamer, '!bg play hexagram');
  await tick();
  const chip = () => t.s.dockState().lobbyChips[0];
  assert.equal(chip().cmd, '!bg words next');
  assert.match(chip().label, /^3 words/);
  t.say(streamer, '!bg words next');
  await tick();
  assert.match(chip().label, /^5 words/);
  const { prepare } = await import('../games/hexagram/index.js');
  assert.equal((await prepare()).words, 5);
  t.say(streamer, '!bg words next');
  await tick();
  assert.match(chip().label, /^3 words/);
});

test('WiFi: the follower replays Hive Mind guesses (incl. the row lock timing) and stays identical', async () => {
  const hostBridge = new LocalBridge({ playerName: 'Host', playerId: 'host-phone' });
  const sched = fakeScheduler();
  const host = new Session({ bridge: hostBridge, registry: registry(), scheduler: sched, config: { afterGame: 'menu', predictions: false } });
  host.lanHost = true;
  const follower = new Session({ bridge: new LocalBridge({ playerName: 'F', playerId: 'f' }), registry: registry(), scheduler: fakeScheduler(), follower: true, config: { predictions: false } });
  let chain = Promise.resolve();
  const errors = [];
  const send = (fn, m) => { const copy = JSON.parse(JSON.stringify(m)); chain = chain.then(() => fn(copy)).catch((e) => errors.push(e)); };
  host.on('lanStart', (spec) => send((m) => follower.followStart(m), spec));
  host.on('lanGuess', (m) => send((x) => follower.followGuess(x), m));
  hostBridge.emit('chat', { user: hostBridge.user, text: '!bg play hexagram', platform: 'local' });
  await tick();
  hostBridge.emit('chat', { user: hostBridge.user, text: '!bg start', platform: 'local' });
  while (!host.decision?.freeText) await sched.step();
  await chain; await tick();
  assert.deepEqual(follower.game.state.answers, host.game.state.answers);
  const friend = { id: 'f', login: 'friend', name: 'Friend' };
  host.handleChat({ user: friend, text: miss(host.game.state.answers[0]), platform: 'lan' });
  host.handleChat({ user: hostBridge.user, text: miss(host.game.state.answers[0], 1), platform: 'local' }); // inside the lock: ignored on both
  await tick(); await chain; await tick();
  assert.deepEqual(errors, []);
  assert.equal(host.game.state.boards[0].rows.length, 1);
  assert.deepEqual(follower.game.state.boards, host.game.state.boards);
  assert.deepEqual(follower.game.state.players, host.game.state.players);
});

test('lobby timing: Team Duel on stream gets the full countdown (crowd seats never count as "full"); on a phone it waits for Play', async () => {
  const t = await session({ lobbySeconds: 30, fullStartSeconds: 4 });
  const timers = [];
  t.s.on('lobbyTimer', (x) => timers.push(x.total));
  t.say(streamer, '!bg play hexagram teams');
  await tick();
  assert.equal(t.s.mode.id, 'teams');
  assert.deepEqual(timers, [30]);

  const bridge = new LocalBridge({ playerName: 'Dan', playerId: 'dan' });
  const sched = fakeScheduler();
  const s = new Session({ bridge, registry: registry(), scheduler: sched, config: { afterGame: 'menu', predictions: false } });
  const local = [];
  s.on('lobbyTimer', (x) => local.push(x.total));
  for (const m of ['hive', 'teams']) {
    bridge.emit('chat', { user: bridge.user, text: `!bg play hexagram ${m}`, platform: 'local' });
    await tick();
    bridge.emit('chat', { user: bridge.user, text: '!join magenta', platform: 'local' });
    await tick();
    assert.equal(s.phase, 'lobby');
    assert.equal(s.lobbyEndsAt, null, `${m}: no countdown on a phone`);
    assert.equal(await sched.step(), false, `${m}: nothing scheduled to start it`);
    if (m === 'teams') assert.equal(s.teamOf('dan').seat, 1);
    bridge.emit('chat', { user: bridge.user, text: '!bg stop', platform: 'local' });
    await tick();
  }
  assert.deepEqual(local, []);
  bridge.emit('chat', { user: bridge.user, text: '!bg play hexagram teams', platform: 'local' });
  await tick();
  bridge.emit('chat', { user: bridge.user, text: '!bg start', platform: 'local' });
  while (s.phase !== 'playing') assert.ok(await sched.step());
});
