// Free-text guesses (decision.freeText): chat messages without the "!" prefix go to game.guess()
// while a simultaneous decision with freeText is open — the input path for word games (Glyph Hunt).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from '../core/session.js';
import { createRegistry } from '../core/registry.js';
import { DevBridge } from '../bridges/dev.js';
import { LocalBridge } from '../bridges/local.js';

// Find all hidden words; first finder scores the word's length. Seated mode: only seats count,
// and bots find a word whenever their pace timer fires.
const WORDS = ['CAT', 'DOG', 'ICECREAM', 'OTTER'];
const manifest = {
  id: 'finder', name: 'Finder', version: '1.0.0', coreVersion: '1.0.0', needs: [],
  players: { min: 1, max: 4, botFillTo: 0 },
  seats: [{ id: 'a', name: 'A', color: '#f00' }, { id: 'b', name: 'B', color: '#00f' }],
};
const finder = {
  createGame({ seats, rules = {} }) {
    const seated = !!rules.seated;
    const s = { found: {}, scores: {}, over: false };
    const norm = (t) => t.toUpperCase().replace(/[^A-Z]/g, '');
    const decision = () => (s.over ? null : {
      parallel: true, id: 'round', seats: seated ? seats.map((_, g) => g) : [], waiting: seated ? seats.map((_, g) => g) : [],
      prompt: 'Find the words!', seconds: 60, freeText: { maxLength: 20 }, botDelayMs: 5000, options: [],
    });
    const find = (word, who) => {
      s.found[word] = who;
      s.scores[who] = (s.scores[who] ?? 0) + word.length;
      if (Object.keys(s.found).length === WORDS.length) s.over = true;
      return { events: [{ type: 'found', word, who }], log: [`${who} found ${word}`] };
    };
    return {
      get state() { return s; },
      decision,
      decisionFor: (g) => ({ ...decision(), seat: g, options: [] }),
      guess(text, { seat, user }) {
        if (seated && seat == null) return null;
        const word = norm(text);
        if (!word) return null;
        if (!WORDS.includes(word) || s.found[word]) return { wrong: true };
        return find(word, seated ? `seat${seat}` : user.name);
      },
      apply(_i, { seat }) { // a bot's find
        const word = WORDS.find((w) => !s.found[w]);
        return word ? find(word, `seat${seat}`) : { events: [], log: [] };
      },
      botChoice: () => 0,
      timeUp() { s.over = true; return { events: [], log: [] }; },
      ranking: () => seats.map((_, g) => g),
    };
  },
};

function fakeScheduler() {
  let id = 0; let now = 0;
  const timers = new Map();
  return {
    now: () => now,
    advance(ms) { now += ms; },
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
const user = (n, extra = {}) => ({ id: `u${n}`, login: `user${n}`, name: `User${n}`, ...extra });
const streamer = { id: 's', login: 'streamer', name: 'Streamer', isBroadcaster: true, isMod: true };

async function setup({ seated = false, botFill = 0 } = {}) {
  const bridge = new DevBridge();
  bridge.sendChat = async () => {};
  const registry = createRegistry([{ ...manifest, players: { ...manifest.players, botFillTo: botFill }, modes: [{ id: 'm', name: 'M', rules: { seated } }] }], async () => finder);
  const sched = fakeScheduler();
  const s = new Session({ bridge, registry, scheduler: sched, config: { afterGame: 'menu', predictions: false, afkLimit: 999, botDelayMs: 100, minHumans: 0 } });
  const say = (u, text) => bridge.emit('chat', { user: u, text, platform: 'twitch' });
  say(streamer, '!bg play finder');
  await tick();
  return { s, bridge, sched, say };
}
async function start(t) {
  t.say(streamer, '!bg start');
  for (let i = 0; i < 50 && t.s.phase !== 'playing'; i++) await t.sched.step();
  for (let i = 0; i < 50 && !t.s.decision; i++) await tick();
  assert.equal(t.s.phase, 'playing');
  assert.ok(t.s.decision?.freeText);
}

test('plain chat messages are guesses; commands and long sentences are not', async () => {
  const t = await setup();
  await start(t);
  const g = t.s.game.state;
  t.say(user(1), 'cat');
  t.say(user(2), '!dog');                      // a command, not a guess
  t.say(user(3), 'my dog likes ice cream a lot'); // too long for a guess
  t.say(user(4), 'Ice Cream');
  await tick();
  assert.deepEqual(g.found, { CAT: 'User1', ICECREAM: 'User4' });
  t.say(user(2), 'cat');                       // already found → wrong, no change
  await tick();
  assert.equal(g.found.CAT, 'User1');
});

test('guesses outside a free-text decision are ignored', async () => {
  const t = await setup();
  t.say(user(1), 'cat');                       // still in the lobby
  await tick();
  await start(t);
  assert.deepEqual(t.s.game.state.found, {});
});

test('too many wrong guesses mute a viewer for a while, silently', async () => {
  const t = await setup();
  await start(t);
  const said = [];
  t.bridge.sendChat = async (x) => said.push(x);
  for (const w of ['cow', 'pig', 'hen', 'emu']) t.say(user(1), w);
  t.say(user(1), 'cat');                       // muted: ignored
  await tick();
  assert.deepEqual(t.s.game.state.found, {});
  assert.equal(said.length, 0);
  t.say(user(2), 'dog');                       // other viewers aren't affected
  t.sched.advance(10_001);
  t.say(user(1), 'cat');                       // mute is over
  await tick();
  assert.deepEqual(t.s.game.state.found, { DOG: 'User2', CAT: 'User1' });
});

test('wrong guesses spread out over time never mute', async () => {
  const t = await setup();
  await start(t);
  for (const w of ['cow', 'pig', 'hen', 'emu', 'yak', 'elk']) { t.say(user(1), w); t.sched.advance(4000); }
  t.say(user(1), 'otter');
  await tick();
  assert.equal(t.s.game.state.found.OTTER, 'User1');
});

test('blocked viewers cannot guess', async () => {
  const t = await setup();
  t.say(streamer, '!bg block user1');
  await start(t);
  t.say(user(1, { login: 'user1' }), 'cat');
  await tick();
  assert.deepEqual(t.s.game.state.found, {});
});

test('finding the last word ends the game', async () => {
  const t = await setup();
  await start(t);
  for (const w of WORDS) t.say(user(1), w.toLowerCase());
  for (let i = 0; i < 20 && t.s.phase === 'playing'; i++) await tick();
  assert.notEqual(t.s.phase, 'playing');
});

test('seated mode: the game gets the seat; bots keep the game\'s own pace', async () => {
  const t = await setup({ seated: true, botFill: 2 });
  t.say(user(1), '!join');
  await tick();
  await start(t);
  const g = t.s.game.state;
  t.say(user(2), 'cat');                       // not seated → game ignores it
  t.say(user(1), 'dog');
  await tick();
  assert.deepEqual(g.found, { DOG: 'seat0' });
  const before = t.sched.now();
  while (Object.keys(g.found).length < 2) await t.sched.step();
  assert.ok(t.sched.now() - before >= 5000, 'bot waited for decision.botDelayMs');
});

test('WiFi: the follower replays accepted guesses and ends identical', async () => {
  const hostBridge = new LocalBridge({ playerName: 'Host', playerId: 'host-phone' });
  const registry = () => createRegistry([{ ...manifest, modes: [{ id: 'm', name: 'M', rules: {} }] }], async () => finder);
  const sched = fakeScheduler();
  const host = new Session({ bridge: hostBridge, registry: registry(), scheduler: sched, config: { afterGame: 'menu', predictions: false, minHumans: 0 } });
  host.lanHost = true;
  const follower = new Session({ bridge: new LocalBridge({ playerName: 'F', playerId: 'f-phone' }), registry: registry(), scheduler: fakeScheduler(), follower: true, config: { predictions: false } });
  let chain = Promise.resolve();
  const errors = [];
  const send = (fn, m) => { const copy = JSON.parse(JSON.stringify(m)); chain = chain.then(() => fn(copy)).catch((e) => errors.push(e)); };
  host.on('lanStart', (spec) => send((m) => follower.followStart(m), spec));
  host.on('lanGuess', (m) => send((x) => follower.followGuess(x), m));
  let guesses = 0;
  host.on('lanGuess', () => guesses++);

  hostBridge.emit('chat', { user: hostBridge.user, text: '!bg play finder', platform: 'local' });
  await tick();
  hostBridge.emit('chat', { user: hostBridge.user, text: '!bg start', platform: 'local' });
  for (let i = 0; i < 50 && !host.decision; i++) await sched.step();
  const friend = { id: 'f', login: 'friend', name: 'Friend' };
  host.handleChat({ user: friend, text: 'otter', platform: 'lan' });   // from a joined phone (cmd text)
  host.handleChat({ user: friend, text: 'zebra', platform: 'lan' });   // wrong → never sent
  host.handleChat({ user: hostBridge.user, text: 'cat', platform: 'local' });
  await tick(); await chain; await tick();
  assert.deepEqual(errors, []);
  assert.equal(guesses, 2);
  assert.deepEqual(follower.game.state.found, host.game.state.found);
  assert.deepEqual(follower.game.state.scores, host.game.state.scores);
});
