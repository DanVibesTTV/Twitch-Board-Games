import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from '../core/session.js';
import { SaveStore } from '../core/saves.js';
import { createRegistry } from '../core/registry.js';
import { DevBridge } from '../bridges/dev.js';

// A tiny saveable game: roll, add to your score, first to 40 wins. A lap of all seats is a round.
const counterManifest = {
  id: 'counter', name: 'Counter', version: '1.0.0', coreVersion: '1.0.0', needs: [],
  players: { min: 2, max: 3 },
  seats: [{ id: 'red', name: 'Red', color: '#f00' }, { id: 'blue', name: 'Blue', color: '#00f' }, { id: 'green', name: 'Green', color: '#0f0' }],
  defaultRules: { target: 40 },
};
const counter = {
  createGame({ seats, rng, rules, saved = null }) {
    const s = saved ? JSON.parse(JSON.stringify(saved)) : { scores: seats.map(() => 0), current: 0, round: 1, over: false };
    return {
      get state() { return s; },
      decision: () => (s.over ? null : { seat: s.current, kind: 'roll', prompt: 'roll', options: [{ label: 'Roll', alias: 'roll' }] }),
      apply() {
        const v = rng.int(1, 6);
        const events = [{ type: 'roll', seat: s.current, v }];
        s.scores[s.current] += v;
        if (s.scores[s.current] >= rules.target) s.over = true;
        s.current = (s.current + 1) % seats.length;
        if (s.current === 0 && !s.over) { s.round++; events.push({ type: 'round', round: s.round }); }
        return { events, log: [] };
      },
      botChoice: () => 0,
      ranking: () => s.scores.map((_, i) => i).sort((a, b) => s.scores[b] - s.scores[a]),
      save: () => JSON.parse(JSON.stringify(s)),
      saveLabel: () => `Round ${s.round}`,
    };
  },
};
const plainManifest = { ...counterManifest, id: 'plain', name: 'Plain' };
const plain = { createGame: (o) => { const g = counter.createGame(o); delete g.save; return g; } };

function fakeScheduler() {
  let id = 0;
  const timers = new Map();
  let now = 0;
  return {
    setTimeout: (fn, ms) => { timers.set(++id, { fn, at: now + ms }); return id; },
    clearTimeout: (i) => timers.delete(i),
    async runAll(limit = 200000) {
      for (let n = 0; n < limit; n++) {
        await new Promise((r) => setImmediate(r));
        if (!timers.size) return n;
        const [i, t] = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        timers.delete(i); now = t.at; t.fn();
      }
      throw new Error('scheduler did not settle');
    },
    // Runs timers until cond() holds.
    async until(cond, limit = 200000) {
      for (let n = 0; n < limit; n++) {
        await new Promise((r) => setImmediate(r));
        if (cond()) return;
        if (!timers.size) throw new Error('no timers left');
        const [i, t] = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        timers.delete(i); now = t.at; t.fn();
      }
      throw new Error('condition never held');
    },
  };
}

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
}

function setup({ config = {}, storage = memoryStorage() } = {}) {
  const bridge = new DevBridge();
  const said = [];
  bridge.sendChat = async (t) => said.push(t);
  const mods = { counter, plain };
  const registry = createRegistry([counterManifest, plainManifest], async (id) => mods[id]);
  const sched = fakeScheduler();
  const saves = new SaveStore({ storage });
  const s = new Session({ bridge, registry, scheduler: sched, saves, config: { afterGame: 'menu', predictions: false, ...config } });
  return { s, bridge, sched, said, saves, storage };
}
const tick = () => new Promise((r) => setImmediate(r));

test('SaveStore: one slot per game, newest first, survives a reload', () => {
  const storage = memoryStorage();
  const a = new SaveStore({ storage });
  a.put({ v: 1, gameId: 'x', savedAt: 1 });
  a.put({ v: 1, gameId: 'y', savedAt: 3 });
  a.put({ v: 1, gameId: 'x', savedAt: 5, label: 'newer' });
  assert.deepEqual(a.list().map((s) => s.gameId), ['x', 'y']);
  const b = new SaveStore({ storage });
  assert.equal(b.get('x').label, 'newer');
  assert.ok(b.remove('y'));
  assert.equal(new SaveStore({ storage }).list().length, 1);
  storage.setItem('boardgames.saves', 'not json');
  assert.deepEqual(new SaveStore({ storage }).list(), []);
});

test('!bg save: refused without a game or for games that cannot save', async () => {
  const { s, bridge, said } = setup();
  bridge.inject('!bg save');
  assert.match(said.at(-1), /No game is running/);
  await s.openLobby('plain');
  bridge.inject('alice: !join');
  bridge.inject('!bg start');
  await tick();
  bridge.inject('!bg save');
  assert.match(said.at(-1), /can't be saved/);
  s.stop();
});

test('auto-save at each new round, manual save, save removed when the game ends', async () => {
  const { s, bridge, sched, said, saves } = setup({ config: { afkLimit: 99, turnSeconds: 1 } });
  await s.openLobby('counter');
  bridge.inject('alice: !join red');
  bridge.inject('!bg start');
  await sched.until(() => s.phase === 'playing' && s.game.state.round >= 2);
  const auto = saves.get('counter');
  assert.ok(auto, 'auto-saved at round 2');
  assert.equal(auto.label, 'Round 2');
  assert.equal(auto.seats[0].user.name, 'alice');
  assert.equal(typeof auto.rngState, 'number');
  bridge.inject('!bg save');
  assert.match(said.at(-1), /💾 Saved Counter/);
  await sched.until(() => s.phase !== 'playing');
  assert.equal(saves.get('counter'), null, 'finished games are not kept');
});

test('resume: original players reclaim seats, the rest become bots, state and RNG continue', async () => {
  const storage = memoryStorage();
  const one = setup({ storage, config: { afkLimit: 99 } });
  await one.s.openLobby('counter');
  one.bridge.inject('alice: !join red');
  one.bridge.inject('bob: !join blue');
  one.bridge.inject('!bg bots 2');
  one.bridge.inject('!bg start');
  await tick();
  // Play a few moves by hand.
  for (let k = 0; k < 4; k++) {
    one.bridge.inject(`${k % 2 ? 'bob' : 'alice'}: !roll`);
    await tick(); await tick();
  }
  one.bridge.inject('!bg save');
  const saved = one.saves.get('counter');
  const expectedScores = [...one.s.game.state.scores];
  one.s.stop();

  // A new session (stream restarted) with the same storage.
  const two = setup({ storage, config: { afkLimit: 99 } });
  two.bridge.inject('!bg resume');
  assert.match(two.said.at(-1), /Counter \(Round \d+, just now\) → !bg resume counter/);
  two.bridge.inject('!bg resume counter');
  await tick();
  assert.equal(two.s.phase, 'lobby');
  assert.equal(two.s.seats[0].occupant.type, 'saved');
  assert.equal(two.s.seats[2].occupant.type, 'closed', 'green was not in the saved game');
  two.bridge.inject('mallory: !join red');
  assert.notEqual(two.s.seats[0].occupant.user?.name, 'mallory', 'a saved seat waits for its player');
  two.bridge.inject('alice: !join');
  assert.equal(two.s.seats[0].occupant.type, 'human');
  assert.equal(two.s.seats[0].occupant.user.name, 'alice');
  two.bridge.inject('!bg start');
  await tick();
  assert.equal(two.s.phase, 'playing');
  assert.deepEqual(two.s.activeSeatIdx, [0, 1]);
  assert.equal(two.s.seats[1].occupant.type, 'bot', 'bob did not come back');
  assert.deepEqual(two.s.game.state.scores, expectedScores);
  assert.equal(two.s.rng.getState(), saved.rngState);
  assert.equal(two.s.game.state.current, saved.game.current);
  two.s.stop();
});

test('resume lobby: !bg open gives waiting seats to anyone; it starts on its own after the countdown', async () => {
  const storage = memoryStorage();
  const saves = new SaveStore({ storage });
  saves.put({
    v: 1, gameId: 'counter', gameName: 'Counter', modeId: null, label: 'Round 3', rules: { target: 40 },
    rngSeed: 1, rngState: 12345, game: { scores: [10, 12], current: 0, round: 3, over: false },
    activeSeatIdx: [0, 1], seats: [{ idx: 0, type: 'human', user: { id: 'a1', login: 'alice', name: 'alice' } }, { idx: 1, type: 'human', user: { id: 'b1', login: 'bob', name: 'bob' } }],
    savedAt: Date.now(),
  });
  const { s, bridge, sched } = setup({ storage, config: { afkLimit: 99 } });
  bridge.inject('!bg resume counter');
  await tick();
  bridge.inject('!bg open');
  assert.equal(s.seats[0].occupant, null);
  bridge.inject('mallory: !join red');
  assert.equal(s.seats[0].occupant.user.name, 'mallory');
  await sched.until(() => s.phase === 'playing');
  assert.equal(s.seats[1].occupant.type, 'bot');
  assert.deepEqual(s.game.state.scores, [10, 12]);
  s.stop();
});

test('a save that no longer fits the game is refused', async () => {
  const storage = memoryStorage();
  new SaveStore({ storage }).put({
    v: 1, gameId: 'counter', gameName: 'Counter', rules: {}, rngSeed: 1, rngState: 1, game: {},
    activeSeatIdx: [0, 7], seats: [{ idx: 0, type: 'bot' }, { idx: 7, type: 'bot' }], savedAt: 1,
  });
  const { s, bridge, said } = setup({ storage });
  bridge.inject('!bg resume counter');
  await tick();
  assert.equal(s.phase, 'menu');
  assert.ok(said.some((t) => /doesn't fit/.test(t)));
});
