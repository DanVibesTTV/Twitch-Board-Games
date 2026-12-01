import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from '../core/session.js';
import { createRegistry } from '../core/registry.js';
import { DevBridge } from '../bridges/dev.js';

const manifest = {
  id: 'purse', name: 'Purse', version: '1.0.0', coreVersion: '1.0.0', needs: [],
  players: { min: 2, max: 3 },
  seats: [{ id: 'red', name: 'Red', color: '#f00' }, { id: 'blue', name: 'Blue', color: '#00f' }, { id: 'green', name: 'Green', color: '#0f0' }],
};
const purse = {
  createGame({ seats }) {
    const s = { cash: seats.map(() => 100), current: 0 };
    return {
      get state() { return s; },
      decision: () => ({ seat: s.current, kind: 'pay', prompt: 'pay', options: [{ label: 'Pay 10' }] }),
      apply() { s.cash[s.current] -= 10; s.current = (s.current + 1) % seats.length; return { events: [], log: [] }; },
      botChoice: () => 0,
      ranking: () => [0, 1],
      seatStatus: (g) => (g === 1 ? null : `${s.cash[g]} cr`),
    };
  },
};

test('seat statuses: per seat in dockState and controllerState, null for seats out of the game', async () => {
  const bridge = new DevBridge();
  const registry = createRegistry([manifest], async () => purse);
  const s = new Session({ bridge, registry, config: { predictions: false } });
  assert.deepEqual(s.seatStatuses(), []);
  await s.openLobby('purse');
  bridge.inject('alice: !join red');
  bridge.inject('bob: !join green');
  bridge.inject('!bg bots 2');
  bridge.inject('!bg start');
  await new Promise((r) => setImmediate(r));
  assert.equal(s.phase, 'playing');
  // red and green play (seats 1 and 3); blue isn't in the game
  assert.deepEqual(s.seatStatuses(), ['100 cr', null, null]);
  bridge.inject('alice: !1');
  await new Promise((r) => setImmediate(r));
  assert.equal(s.dockState().seats[0].status, '90 cr');
  assert.equal(s.controllerState({ id: 'viewer', name: 'viewer' }).seats[0].status, '90 cr');
  assert.equal(s.dockState().seats[1].status, null);
  s.stop();
  assert.deepEqual(s.seatStatuses(), [null, null, null]);
});

test('result lines: the winning screen gets one line per ranked player', async () => {
  const bridge = new DevBridge();
  const game = {
    createGame(o) {
      const g = purse.createGame(o);
      let moves = 0;
      g.decision = () => (moves >= 2 ? null : { seat: moves % 2, kind: 'pay', prompt: 'pay', options: [{ label: 'Pay 10' }] });
      const apply = g.apply;
      g.apply = (i) => { moves++; return apply(i); };
      g.ranking = () => [1, 0];
      g.resultLine = (p) => `worth ${100 + p}`;
      return g;
    },
  };
  const registry = createRegistry([manifest], async () => game);
  const s = new Session({ bridge, registry, config: { predictions: false, afterGame: 'menu' } });
  let over = null;
  s.on('gameOver', (o) => { over = o; });
  await s.openLobby('purse');
  bridge.inject('alice: !join red');
  bridge.inject('bob: !join blue');
  bridge.inject('!bg bots 2');
  bridge.inject('!bg start');
  await new Promise((r) => setImmediate(r));
  bridge.inject('alice: !1');
  await new Promise((r) => setImmediate(r));
  bridge.inject('bob: !1');
  await new Promise((r) => setImmediate(r));
  assert.ok(over, 'game over');
  assert.deepEqual(over.results, ['worth 101', 'worth 100']);
  assert.equal(over.ranking[0].id, 'blue');
  s.stop();
});
