// Rules presenter in the lobby (!bg rules): pages, who may turn them, and the paused lobby.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Session } from '../core/session.js';
import { createRegistry } from '../core/registry.js';
import { DevBridge } from '../bridges/dev.js';
import * as megacity from '../games/megacity/logic.js';
import { rulebook } from '../games/megacity/rules.js';

const manifest = JSON.parse(readFileSync(new URL('../games/megacity/manifest.json', import.meta.url)));
const PAGES = rulebook().chapters.length;

function fakeScheduler() {
  let id = 0;
  const timers = new Map();
  return {
    timers,
    setTimeout: (fn, ms) => { timers.set(++id, { fn, ms }); return id; },
    clearTimeout: (i) => timers.delete(i),
  };
}
function setup({ withRules = true } = {}) {
  const bridge = new DevBridge();
  const said = [];
  bridge.sendChat = async (t) => said.push(t);
  const mod = withRules ? { ...megacity, rulebook } : megacity;
  const registry = createRegistry([{ ...manifest, needs: [] }], async () => mod);
  const sched = fakeScheduler();
  const s = new Session({ bridge, registry, scheduler: sched, config: { predictions: false } });
  const events = [];
  s.on('rules', (r) => events.push(r));
  return { s, bridge, said, sched, events };
}

test('!bg rules opens the presenter, the streamer turns pages, !close ends it', async () => {
  const { s, bridge, events } = setup();
  await s.openLobby('megacity', 'quick');
  assert.equal(s.dockState().rules.available, true);
  bridge.inject('!bg rules');
  assert.equal(s.rulesShow.page, 0);
  assert.equal(events.at(-1).open, true);
  assert.equal(events.at(-1).total, PAGES);
  assert.equal(events.at(-1).gameId, 'megacity');
  assert.equal(events.at(-1).rules.maxRounds, 8); // the mode's rules travel along for the presenter
  bridge.inject('!next');
  bridge.inject('!next');
  assert.equal(s.rulesShow.page, 2);
  bridge.inject('!previous');
  assert.equal(s.rulesShow.page, 1);
  bridge.inject('!prev');
  bridge.inject('!prev'); // stays on the first page
  assert.equal(s.rulesShow.page, 0);
  bridge.inject('!bg rules 99'); // jumps to the last
  assert.equal(s.rulesShow.page, PAGES - 1);
  bridge.inject('!next');
  assert.equal(s.rulesShow.page, PAGES - 1);
  assert.equal(s.dockState().rules.open, true);
  bridge.inject('!close');
  assert.equal(s.rulesShow, null);
  assert.equal(events.at(-1).open, false);
});

test('viewers cannot turn the pages or open the rules', async () => {
  const { s, bridge } = setup();
  await s.openLobby('megacity', 'quick');
  bridge.inject('viewer: !bg rules');
  assert.equal(s.rulesShow, null);
  bridge.inject('!bg rules');
  bridge.inject('viewer: !next');
  bridge.inject('viewer: !close');
  assert.equal(s.rulesShow.page, 0);
});

test('joining and the countdown pause while the rules are open, then continue', async () => {
  const { s, bridge, said, sched } = setup();
  await s.openLobby('megacity', 'quick');
  bridge.inject('alice: !join pink');
  assert.ok(s.lobbyEndsAt, 'countdown runs after the first join');
  const lobbyTimers = sched.timers.size;
  assert.ok(lobbyTimers > 0);
  bridge.inject('!bg rules');
  assert.equal(s.lobbyEndsAt, null);
  assert.equal(sched.timers.size, 0, 'countdown and reminders are cancelled');
  assert.ok(said.some((t) => /joining is paused/.test(t)));
  bridge.inject('bob: !join');
  assert.equal(s.seats.filter((x) => x.occupant?.type === 'human').length, 1, 'nobody joins while the rules are on screen');
  bridge.inject('!close');
  assert.ok(s.lobbyEndsAt, 'countdown continues');
  const left = (s.lobbyEndsAt - Date.now()) / 1000;
  assert.ok(left > 30 && left <= 45, `continues with what was left (${left}s)`);
  assert.ok(said.some((t) => /lobby is open again/.test(t)));
  bridge.inject('bob: !join');
  assert.equal(s.seats.filter((x) => x.occupant?.type === 'human').length, 2);
});

test('rules opened before anyone joined: no countdown until the first join', async () => {
  const { s, bridge } = setup();
  await s.openLobby('megacity', 'quick');
  bridge.inject('!bg rules');
  bridge.inject('!close');
  assert.equal(s.lobbyEndsAt, null);
  bridge.inject('alice: !join');
  assert.ok(s.lobbyEndsAt);
});

test('!bg start and leaving the lobby close the rules', async () => {
  const { s, bridge } = setup();
  await s.openLobby('megacity', 'quick');
  bridge.inject('alice: !join');
  bridge.inject('!bg rules');
  bridge.inject('!bg start');
  await new Promise((r) => setImmediate(r));
  assert.equal(s.rulesShow, null);
  assert.equal(s.phase, 'playing');

  const b = setup();
  await b.s.openLobby('megacity', 'quick');
  b.bridge.inject('!bg rules');
  b.bridge.inject('!bg menu');
  assert.equal(b.s.rulesShow, null);
  assert.equal(b.events.at(-1).open, false);
});

test('games without a rulebook say so', async () => {
  const { s, bridge, said } = setup({ withRules: false });
  await s.openLobby('megacity', 'quick');
  assert.equal(s.dockState().rules.available, false);
  bridge.inject('!bg rules');
  assert.equal(s.rulesShow, null);
  assert.ok(said.some((t) => /no rules presentation/.test(t)));
});

test('outside a lobby, !next stays an ordinary command', async () => {
  const { s, bridge } = setup();
  await s.openLobby('megacity', 'quick');
  bridge.inject('!next');
  assert.equal(s.rulesShow, null);
  assert.equal(s.dockState().rules.open, false);
});
