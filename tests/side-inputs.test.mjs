// Side inputs: side votes (a chat vote that runs while play goes on) and backing (!back <seat>).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from '../core/session.js';
import { createRegistry } from '../core/registry.js';
import { DevBridge } from '../bridges/dev.js';
import { LocalBridge } from '../bridges/local.js';
import { parseCommand } from '../core/commands.js';

// Roll and add; from round 2 on, chat votes which bonus the leader gets. First to 70 wins.
const pollManifest = {
  id: 'poll', name: 'Poll', version: '1.0.0', coreVersion: '1.0.0', needs: [], backing: true,
  players: { min: 2, max: 3 },
  seats: [{ id: 'red', name: 'Red', color: '#f00' }, { id: 'blue', name: 'Blue', color: '#00f' }, { id: 'green', name: 'Green', color: '#0f0' }],
};
const poll = {
  createGame({ seats, rng }) {
    const s = { scores: seats.map(() => 0), current: 0, round: 1, vote: null, bonuses: [], backers: seats.map(() => 0), over: false };
    return {
      get state() { return s; },
      decision: () => (s.over ? null : { seat: s.current, kind: 'roll', prompt: 'roll', options: [{ label: 'Roll', alias: 'roll' }] }),
      apply() {
        s.scores[s.current] += rng.int(1, 6);
        if (s.scores[s.current] >= 70) s.over = true;
        s.current = (s.current + 1) % seats.length;
        if (s.current === 0) { s.round++; if (!s.vote) s.vote = { id: s.round, fallback: 2 }; }
        return { events: [], log: [] };
      },
      sideVote: () => (s.vote ? { id: s.vote.id, prompt: 'Bonus?', seconds: 10, fallback: s.vote.fallback, options: [{ label: '+1' }, { label: '+5' }, { label: '+10' }] } : null),
      side(kind, payload) {
        if (kind === 'backers') { s.backers = [...payload.counts]; return { events: [], log: [] }; }
        if (kind !== 'vote' || payload.id !== s.vote?.id) return { events: [], log: [] };
        s.vote = null;
        s.bonuses.push(payload.index);
        s.scores[rng.int(0, seats.length - 1)] += [1, 5, 10][payload.index]; // draws from the RNG, like real games
        return { events: [{ type: 'bonus', index: payload.index }], log: [`Bonus ${payload.index + 1}`] };
      },
      botChoice: () => 0,
      ranking: () => s.scores.map((_, i) => i).sort((a, b) => s.scores[b] - s.scores[a]),
    };
  },
};

function fakeScheduler(settle = () => new Promise((r) => setImmediate(r))) {
  let id = 0; let now = 0;
  const timers = new Map();
  const step = () => {
    const [i, t] = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    timers.delete(i); now = t.at; t.fn();
  };
  return {
    setTimeout: (fn, ms) => { timers.set(++id, { fn, at: now + ms }); return id; },
    clearTimeout: (i) => timers.delete(i),
    async until(cond, limit = 100000) {
      for (let n = 0; n < limit; n++) {
        await settle();
        if (cond()) return;
        if (!timers.size) throw new Error('no timers left');
        step();
      }
      throw new Error('condition never held');
    },
    async runAll(limit = 100000) {
      for (let n = 0; n < limit; n++) { await settle(); if (!timers.size) return; step(); }
      throw new Error('did not settle');
    },
  };
}

function setup() {
  const bridge = new DevBridge();
  const said = [];
  bridge.sendChat = async (t) => said.push(t);
  const registry = createRegistry([pollManifest], async () => poll);
  const sched = fakeScheduler();
  const s = new Session({ bridge, registry, scheduler: sched, config: { afterGame: 'menu', predictions: false, afkLimit: 999, turnSeconds: 2, botDelayMs: 100 } });
  return { s, bridge, sched, said };
}
const tick = () => new Promise((r) => setImmediate(r));

async function startPoll(ctx) {
  await ctx.s.openLobby('poll');
  ctx.bridge.inject('alice: !join red');
  ctx.bridge.inject('!bg bots 2');
  ctx.bridge.inject('!bg start');
  await tick();
}

test('commands: !vote n and !back <seat>; plain !back and !vote stay aliases', () => {
  const u = { user: { id: '1' } };
  assert.deepEqual(parseCommand({ ...u, text: '!vote 3' }), { kind: 'sidevote', index: 3 });
  assert.deepEqual(parseCommand({ ...u, text: '!back Pink' }), { kind: 'back', arg: 'pink' });
  assert.equal(parseCommand({ ...u, text: '!back' }).kind, 'alias');
  assert.equal(parseCommand({ ...u, text: '!vote' }).kind, 'alias');
});

test('side vote: play goes on while chat votes; majority wins; seated players are ignored', async () => {
  const ctx = setup();
  const { s, bridge, sched, said } = ctx;
  await startPoll(ctx);
  await sched.until(() => !!s.sideVote);
  assert.ok(said.some((t) => /Bonus\? — vote with !vote 1–3 \(10s\)/.test(t)));
  const movesAtOpen = s.game.state.scores.reduce((a, b) => a + b, 0);
  bridge.inject('viewer1: !vote 2');
  bridge.inject('viewer2: !vote 2');
  bridge.inject('viewer3: !vote 1');
  bridge.inject('alice: !vote 3'); // seated → ignored
  assert.deepEqual(s.sideVote.votes.size, 3);
  bridge.inject('viewer3: !vote 9'); // out of range → ignored
  await sched.until(() => s.game.state.bonuses.length === 1);
  assert.deepEqual(s.game.state.bonuses, [1]);
  assert.ok(s.game.state.scores.reduce((a, b) => a + b, 0) > movesAtOpen + 5, 'moves were played while the vote ran');
  s.stop();
});

test('side vote: ties go to the lowest number; no votes use the fallback', async () => {
  const ctx = setup();
  const { s, bridge, sched } = ctx;
  await startPoll(ctx);
  await sched.until(() => !!s.sideVote);
  bridge.inject('v1: !vote 3');
  bridge.inject('v2: !vote 2');
  await sched.until(() => s.game.state.bonuses.length === 1);
  assert.deepEqual(s.game.state.bonuses, [1]);
  await sched.until(() => s.game.state.bonuses.length === 2);
  assert.deepEqual(s.game.state.bonuses, [1, 2], 'nobody voted → fallback 3rd option');
  s.stop();
});

test('backing: once per game plus one switch, not for seated players; counts reach the game; Top Investors', async () => {
  const ctx = setup();
  const { s, bridge, sched, said } = ctx;
  const toasts = [];
  s.on('toast', (t) => toasts.push(t));
  await startPoll(ctx);
  bridge.inject('fan1: !back red');
  bridge.inject('fan2: !back blue');
  bridge.inject('fan2: !back red');   // switch
  bridge.inject('fan2: !back blue');  // second switch → refused
  bridge.inject('alice: !back blue'); // seated → ignored
  bridge.inject('fan3: !back purple'); // no such seat
  assert.deepEqual(s.dockState().backers, [{ n: 1, count: 2 }, { n: 2, count: 0 }]);
  assert.ok(toasts.some((t) => /already switched/.test(t)));
  const ctl = s.controllerState({ id: 'fan2', name: 'fan2' });
  assert.equal(ctl.backing.mine, 1);
  assert.equal(ctl.backing.canSwitch, false);
  assert.equal(s.controllerState({ id: 'alice', name: 'alice' }).backing, null, 'players get no backing buttons');
  await sched.until(() => s.game.state.backers[0] === 2);
  // Force red to win.
  s.game.state.scores = [69, 0, 0];
  s.game.state.current = 0;
  await sched.until(() => s.phase !== 'playing');
  assert.ok(said.some((t) => t === '💰 Top Investors: fan1, fan2'), said.join('\n'));
});

test('WiFi play: a side vote result reaches joined phones and both copies stay identical', async () => {
  let chain = Promise.resolve();
  const settle = async () => { for (let i = 0; i < 3; i++) { await chain; await new Promise((r) => setImmediate(r)); } };
  const sched = fakeScheduler(settle);
  const hostBridge = new LocalBridge({ playerName: 'Host', playerId: 'host-phone' });
  const registry = () => createRegistry([pollManifest], async () => poll);
  const host = new Session({ bridge: hostBridge, registry: registry(), scheduler: sched, config: { afterGame: 'menu', afkLimit: Infinity, predictions: false, botDelayMs: 100 } });
  host.lanHost = true;
  const follower = new Session({ bridge: new LocalBridge({ playerName: 'Guest', playerId: 'guest-phone' }), registry: registry(), follower: true });
  const send = (fn, msg) => { const copy = JSON.parse(JSON.stringify(msg)); chain = chain.then(() => fn(copy)); };
  host.on('lanStart', (spec) => send((m) => follower.followStart(m), spec));
  host.on('lanApply', (m) => send((x) => follower.followApply(x), m));
  host.on('lanSide', (m) => send((x) => follower.followSide(x), m));

  hostBridge.send('!bg play poll');
  await settle();
  hostBridge.send('!join');
  hostBridge.send('!bg bots 2');
  hostBridge.send('!bg start');
  await settle();
  let hostFinal = null;
  host.on('gameOver', () => { hostFinal = JSON.stringify(host.game.state); });
  await sched.runAll();
  await settle();
  assert.ok(hostFinal, 'host finished');
  assert.ok(JSON.parse(hostFinal).bonuses.length >= 1, 'at least one side vote was applied');
  assert.equal(JSON.stringify(follower.game.state), hostFinal);
});

test('a side vote marked due closes before the next decision, with the votes so far', async () => {
  const { Session } = await import('../core/session.js');
  const { createRegistry } = await import('../core/registry.js');
  const { DevBridge } = await import('../bridges/dev.js');
  // Tiny game: 3 decisions; the vote opens at once and becomes due at the second decision.
  const manifest = { id: 'duevote', name: 'Due', players: { min: 1, max: 1, botFillTo: 1 }, seats: [{ id: 'a', name: 'A', color: '#fff' }], modes: [{ id: 'm', name: 'M' }], needs: [] };
  let applied = null;
  const createGame = () => {
    let step = 0; let open = true;
    return {
      get state() { return { step }; },
      decision: () => (step < 3 ? { seat: 0, prompt: 'go', options: [{ label: 'next' }] } : null),
      apply: () => { step++; return { events: [], log: [] }; },
      botChoice: () => 0,
      ranking: () => [[0]],
      sideVote: () => (open ? { id: 1, prompt: 'pick', options: [{ label: 'x' }, { label: 'y' }], seconds: 999, due: step >= 1 } : null),
      side: (kind, p) => { if (kind === 'vote') { applied = { p, step }; open = false; } return { events: [], log: [] }; },
    };
  };
  const bridge = new DevBridge();
  bridge.sendChat = async () => {};
  const s = new Session({ bridge, registry: createRegistry([manifest], async () => ({ createGame })), config: { predictions: false, botDelayMs: 1, minHumans: 0, autoSingleMoveMs: 1 } });
  await s.openLobby('duevote', 'm');
  await s.start();
  for (let n = 0; n < 50 && !s.sideVote; n++) await new Promise((r) => setTimeout(r, 2));
  bridge.inject('fan: !vote 2');
  for (let n = 0; n < 200 && !applied; n++) await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(applied, { p: { id: 1, index: 1 }, step: 1 }, "chat's vote applied before step 2, not after the timer");
  s.stop();
});
