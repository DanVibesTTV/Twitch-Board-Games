// Blocking viewers: !bg block removes them and keeps them out of joining, voting and moving
// until !bg unblock; the list survives a restart (storage).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Session } from '../core/session.js';
import { BlockList } from '../core/blocklist.js';
import { createRegistry } from '../core/registry.js';
import { DevBridge } from '../bridges/dev.js';
import * as four from '../games/four/logic.js';

const manifest = JSON.parse(readFileSync(new URL('../games/four/manifest.json', import.meta.url)));
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function setup(blocks = new BlockList({ storage: memory() })) {
  const bridge = new DevBridge();
  const said = [];
  bridge.sendChat = async (t) => { said.push(t); };
  const s = new Session({ bridge, registry: createRegistry([manifest], async () => four), blocks,
    config: { afterGame: 'menu', predictions: false, botDelayMs: 1, turnSeconds: 600, lobbySeconds: 600, voteSeconds: 600 } });
  const toasts = [];
  s.on('toast', (t) => toasts.push(t));
  const chat = (id, name, text, extra = {}) => bridge.emit('chat', { platform: 'twitch', text, user: { id, login: name.toLowerCase(), name, ...extra } });
  const streamer = (text) => chat('100', 'DanVibes', text, { isBroadcaster: true, isMod: true });
  return { s, chat, streamer, toasts, blocks };
}
const humans = (s) => s.seats.filter((x) => x.occupant?.type === 'human').map((x) => x.occupant.user.name);

test('block removes a viewer from the draw or a seat, and they cannot get back in until unblocked', async () => {
  const { s, chat, streamer, toasts } = setup();
  streamer('!bg play four duel');            // entry by random draw
  await wait(10);
  chat('1', 'Troll', '!join');
  chat('2', 'Nice', '!join');
  assert.deepEqual(s.dockState().entrants, ['Troll', 'Nice']);
  streamer('!bg block troll');
  assert.deepEqual(s.dockState().entrants, ['Nice']);
  assert.ok(toasts.some((t) => /Troll is blocked/.test(t)));
  chat('1', 'Troll', '!join');
  assert.deepEqual(s.dockState().entrants, ['Nice'], 'blocked viewers cannot enter again');
  assert.deepEqual(s.dockState().blocked, [{ name: 'Troll', login: 'troll' }]);
  streamer('!bg unblock troll');
  chat('1', 'Troll', '!join');
  assert.deepEqual(s.dockState().entrants, ['Nice', 'Troll'], 'unblocked: can play again');

  // Seated (by name, then claimed by chatting): block by seat number frees the seat
  streamer('!bg seat 1 Troll');
  chat('1', 'Troll', 'hi');
  assert.deepEqual(humans(s), ['Troll']);
  streamer('!bg block 1');
  assert.deepEqual(humans(s), []);
  chat('1', 'Troll', '!join');
  assert.deepEqual(humans(s), []);
  assert.ok(!s.dockState().entrants.includes('Troll'));
  s.toMenu();
});

test('block by username works before they ever chatted, and blocks seating by name', async () => {
  const { s, chat, streamer, toasts } = setup();
  streamer('!bg block @SomeTroll');
  streamer('!bg play four duel');
  await wait(10);
  chat('7', 'SomeTroll', '!join');
  assert.deepEqual(humans(s), []);
  streamer('!bg seat 1 SomeTroll');
  assert.deepEqual(humans(s), []);
  assert.ok(toasts.some((t) => /sometroll is blocked/i.test(t)));
  streamer('!bg blocked');
  assert.ok(toasts.some((t) => /Blocked \(1\): SomeTroll/.test(t)));
  s.toMenu();
});

test('votes from a blocked viewer are ignored', async () => {
  const { s, chat, streamer } = setup();
  streamer('!bg play four chat');
  await wait(10);
  streamer('!join');
  streamer('!bg start');
  await wait(20);
  // Chat's turn after the streamer moves
  if (s.seats[s.activeSeatIdx[s.decision.seat]].occupant.type !== 'crowd') streamer('!4');
  await wait(20);
  streamer('!bg block Voter');
  chat('9', 'Voter', '!3');
  assert.equal(s.votes.has('9'), false, 'votes from a blocked viewer are ignored');
  chat('8', 'Other', '!3');
  assert.equal(s.votes.has('8'), true);
  s.stop();
});

test('the streamer cannot be blocked; the list is saved and loaded again', () => {
  const storage = memory();
  const { streamer, toasts, blocks } = setup(new BlockList({ storage }));
  streamer('!bg block DanVibes');
  assert.ok(toasts.some((t) => /streamer can't be blocked/.test(t)));
  streamer('!bg block Pest');
  assert.equal(blocks.list().length, 1);
  const again = new BlockList({ storage });
  assert.equal(again.has({ login: 'pest' }), true);
  assert.equal(again.has({ id: '55', login: 'someoneelse' }), false);
  // A later sighting with a user id keeps matching by login, and by id once known
  again.add({ id: '55', login: 'pest', name: 'Pest' });
  assert.equal(again.has({ id: '55', login: 'renamed' }), true);
  assert.equal(again.remove('PEST')?.name, 'Pest');
  assert.equal(again.has({ login: 'pest' }), false);
});

test('blocking a player mid-game: a bot takes over their seat', async () => {
  const { s, chat, streamer } = setup();
  streamer('!bg play four duel');
  await wait(10);
  streamer('!bg seat 1 Ann'); chat('11', 'Ann', 'hi');
  streamer('!bg seat 2 Bob'); chat('12', 'Bob', 'hi');
  streamer('!bg start');
  await wait(20);
  assert.equal(s.phase, 'playing');
  streamer('!bg block Bob');
  assert.equal(s.seats[1].occupant.type, 'bot');
  assert.equal(s.seats[1].occupant.replaced, 'Bob');
  s.stop();
});
