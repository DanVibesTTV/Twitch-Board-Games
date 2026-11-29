// Neon Blackjack in the Session: chat viewers can play without a private screen ("sharedView"),
// and phones over WiFi get views only — never the shoe or the dealer's face-down card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Emitter } from '../core/emitter.js';
import { Session } from '../core/session.js';
import { createRegistry } from '../core/registry.js';
import { DevBridge } from '../bridges/dev.js';
import { LocalBridge } from '../bridges/local.js';
import { LanHost, LanClient } from '../net/lan.js';
import * as blackjack from '../games/blackjack/logic.js';


const manifest = JSON.parse(readFileSync(new URL('../games/blackjack/manifest.json', import.meta.url)));
const registry = () => createRegistry([manifest], async () => blackjack);
const tick = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const fastScheduler = {
  setTimeout: (fn, ms) => { const t = setTimeout(fn, Math.min(ms, 5)); t.unref?.(); return t; },
  clearTimeout: (t) => clearTimeout(t),
};

test('Blackjack needs no private screen: chat viewers take seats even where only the streamer has one', async () => {
  const reg = registry();
  assert.equal(reg.isPlayable(manifest, { chat: true, sendChat: true }), true);
  const bridge = new DevBridge();
  bridge.sendChat = async () => {};
  bridge.privateViewFor = (u) => u.isBroadcaster; // like the companion app: only the dock is private
  const s = new Session({ bridge, registry: reg, config: { afterGame: 'menu', predictions: false, botDelayMs: 1, turnSeconds: 600, lobbySeconds: 600 } });
  bridge.emit('chat', { platform: 'dock', text: '!bg play blackjack', user: { id: '100', login: 'dan', name: 'Dan', isBroadcaster: true, isMod: true } });
  await tick();
  bridge.emit('chat', { platform: 'twitch', text: '!join', user: { id: '1', login: 'alice', name: 'Alice' } });
  bridge.emit('chat', { platform: 'twitch', text: '!join', user: { id: '2', login: 'bob', name: 'Bob' } });
  assert.deepEqual(s.seats.filter((x) => x.occupant?.type === 'human').map((x) => x.occupant.user.name), ['Alice', 'Bob']);
  bridge.emit('chat', { platform: 'dock', text: '!bg start', user: { id: '100', login: 'dan', name: 'Dan', isBroadcaster: true, isMod: true } });
  await tick(10);
  assert.equal(s.phase, 'playing');
  assert.equal(s.hidden, true);
  assert.equal(s.privateHands, false);
  // Alice bets from chat: !bet 60
  assert.equal(s.decision.seat, 0);
  bridge.emit('chat', { platform: 'twitch', text: '!bet 60', user: { id: '1', login: 'alice', name: 'Alice' } });
  await tick(10);
  assert.equal(s.game.state.players[0].hands[0].bet, 60);
  // the summary the dock / phone / extension shows
  const sum = blackjack.privateSummary(s.game.viewFor(0));
  assert.equal(sum.facts.find(([k]) => k === 'Bet')[1], 60);
  s.toMenu();
});

function network(onClientMessage) {
  const host = new Emitter();
  const clients = new Map();
  let nextId = 0;
  Object.assign(host, {
    host: async () => ({ port: 47823, addresses: ['10.0.0.2'] }),
    stopHost: async () => {},
    sendTo: async (peerId, data) => { const c = clients.get(peerId); if (c) { onClientMessage(data); setImmediate(() => c.emit('message', { data })); } },
  });
  const client = () => {
    const c = new Emitter();
    const peerId = `p${++nextId}`;
    Object.assign(c, {
      connect: async () => { clients.set(peerId, c); setImmediate(() => host.emit('peer', { peerId })); },
      send: async (data) => setImmediate(() => host.emit('peerMessage', { peerId, data })),
      disconnect: async () => { clients.delete(peerId); setImmediate(() => host.emit('peerLeft', { peerId })); },
    });
    return c;
  };
  return { host, client };
}

test('Blackjack over WiFi: phones get views only — no shoe, the face-down card stays hidden until revealed', async () => {
  const received = [];
  const net = network((data) => received.push(JSON.parse(data)));
  const hostBridge = new LocalBridge({ playerName: 'Dan', playerId: 'phone-dan' });
  const host = new Session({ bridge: hostBridge, registry: registry(), scheduler: fastScheduler, config: { afterGame: 'menu', afkLimit: Infinity, predictions: false, botDelayMs: 1, autoSingleMoveMs: 1, overSeconds: 0.01, turnSeconds: 0.01 } });
  const lanHost = new LanHost({ session: host, transport: net.host, hostName: 'Dan', appVersion: '1' });
  const guestBridge = new LocalBridge({ playerName: 'Alex', playerId: 'phone-alex' });
  const guest = new Session({ bridge: guestBridge, registry: registry(), follower: true });
  const lanClient = new LanClient({ session: guest, transport: net.client(), user: guestBridge.user, appVersion: '1' });
  await lanHost.start();
  await lanClient.join('10.0.0.2');
  await tick();
  let over = false;
  host.on('gameOver', () => { over = true; });
  hostBridge.send('!bg play blackjack quick');
  await tick();
  hostBridge.send('!bg bots 3');
  hostBridge.send('!join');
  hostBridge.send('!bg start');
  for (let i = 0; i < 6000 && !over; i++) await new Promise((r) => setTimeout(r, 2));
  await tick(20);
  assert.ok(over, 'the game finished');
  assert.ok(received.some((m) => m.t === 'hstart'));
  assert.ok(received.some((m) => m.t === 'hupdate'));
  assert.ok(!received.some((m) => m.t === 'start' || m.t === 'apply'), 'no replay messages (they would reveal the shoe)');
  let views = 0;
  for (const m of received) {
    const view = m.t === 'hstart' ? m.spec.view : m.t === 'hupdate' ? m.view : null;
    if (!view) continue;
    views++;
    assert.equal('shoe' in view, false);
    if (view.dealer.length >= 2 && !view.revealed) assert.equal(view.dealer[1], -1, `face-down card hidden in round ${view.round}`);
    for (const e of m.events ?? []) if (e.type === 'deal') assert.equal(e.dealer[1], -1);
  }
  assert.ok(views > 10);
  await lanClient.leave?.();
  await lanHost.stop();
  host.toMenu();
});
