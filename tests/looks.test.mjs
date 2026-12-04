// Game looks (manifest "looks"): LookStore remembers one look per game; the Session switches it
// (!bg look, dock), tells the view, and shows the choice in the dock state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LookStore } from '../core/looks.js';
import { Session } from '../core/session.js';

const chess = JSON.parse(readFileSync(new URL('../games/chess/manifest.json', import.meta.url), 'utf8'));
const ludo = JSON.parse(readFileSync(new URL('../games/ludo/manifest.json', import.meta.url), 'utf8'));

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

test('LookStore: default is the first look, choices are remembered per game', () => {
  const storage = memory();
  const a = new LookStore({ storage });
  assert.equal(a.get(chess), 'neon');
  assert.equal(a.get(ludo), null, 'a game with one look has no look to pick');
  assert.equal(a.set(chess, 'Classic').id, 'classic');
  assert.equal(a.set(chess, 'plastic'), null, 'unknown looks are refused');
  assert.equal(new LookStore({ storage }).get(chess), 'classic', 'saved for next time');
  storage.setItem('boardgames.looks', '{"chess":"gone"}');
  assert.equal(new LookStore({ storage }).get(chess), 'neon', 'a look that no longer exists falls back to the default');
});

test('Session: !bg look switches the view and the dock state', async () => {
  const sent = [];
  const bridge = { capabilities: {}, on() {}, send: async (t) => sent.push(t), connect: async () => {} };
  const registry = { list: [chess], get: (id) => (id === 'chess' ? chess : null), load: async () => ({ createGame: () => ({ state: {}, decision: () => null }) }), isPlayable: () => true, missing: () => [] };
  const looksSeen = [];
  const view = { setLook: (l) => looksSeen.push(l) };
  const s = new Session({ bridge, registry, view, looks: new LookStore({ storage: memory() }) });
  const events = [];
  s.on('look', (l) => events.push(l));
  assert.equal(s.setLook('classic'), null, 'no game picked yet');
  s.manifest = chess; // as if the chess lobby were open
  assert.equal(s.dockState().look, 'neon');
  assert.deepEqual(s.dockState().looks.map((l) => l.id), ['neon', 'classic']);
  assert.equal(s.setLook('classic'), 'classic');
  assert.equal(s.setLook(), 'neon', 'no id: the next look');
  assert.equal(s.setLook('nope'), null);
  assert.deepEqual(looksSeen, ['classic', 'neon']);
  assert.deepEqual(events, ['classic', 'neon']);
  s.manifest = ludo;
  assert.deepEqual(s.dockState().looks, [], 'games with one look show no switch');
});
