// Megacity Tycoon inside a real Session: City Council side votes, backing, auto-save and resume.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Session } from '../core/session.js';
import { SaveStore } from '../core/saves.js';
import { createRegistry } from '../core/registry.js';
import { DevBridge } from '../bridges/dev.js';
import * as megacity from '../games/megacity/logic.js';

const manifest = JSON.parse(readFileSync(new URL('../games/megacity/manifest.json', import.meta.url)));

function fakeScheduler() {
  let id = 0; let now = 0;
  const timers = new Map();
  return {
    setTimeout: (fn, ms) => { timers.set(++id, { fn, at: now + ms }); return id; },
    clearTimeout: (i) => timers.delete(i),
    async until(cond, limit = 300000) {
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
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
function setup(storage = memoryStorage()) {
  const bridge = new DevBridge();
  const said = [];
  bridge.sendChat = async (t) => said.push(t);
  const registry = createRegistry([{ ...manifest, needs: [] }], async () => megacity);
  const sched = fakeScheduler();
  const saves = new SaveStore({ storage });
  const s = new Session({ bridge, registry, scheduler: sched, saves, config: { afterGame: 'menu', predictions: false, afkLimit: 1 } });
  return { s, bridge, sched, said, saves, storage };
}
const tick = () => new Promise((r) => setImmediate(r));

test('council votes run alongside play and chat decides them; backers reach the wheel', async () => {
  const { s, bridge, sched, said } = setup();
  await s.openLobby('megacity', 'quick');
  bridge.inject('alice: !join pink');
  bridge.inject('!bg start');
  await tick();
  bridge.inject('fan1: !back cyan');
  bridge.inject('fan2: !back cyan');
  await sched.until(() => !!s.sideVote);
  assert.ok(said.some((t) => /City Council, round 2: pick this round's event — vote with !vote 1–3/.test(t)));
  const label = s.sideVote.options[1].label;
  bridge.inject('fan1: !vote 2');
  bridge.inject('fan2: !vote 2');
  const logs = [];
  s.on('log', (l) => logs.push(l.text));
  await sched.until(() => logs.some((l) => l.startsWith('City Council:')));
  assert.ok(logs.includes(`City Council: ${label}`));
  assert.deepEqual(s.game.state.backers.slice(0, 2), [0, 2]);
  s.stop();
});

test('a Quick game saves each round, resumes, and finishes', async () => {
  const storage = memoryStorage();
  const one = setup(storage);
  await one.s.openLobby('megacity', 'quick');
  one.bridge.inject('alice: !join pink');
  one.bridge.inject('!bg start');
  await one.sched.until(() => one.s.phase === 'playing' && one.s.game.state.round >= 3);
  const saved = one.saves.get('megacity');
  assert.match(saved.label, /^Round \d \/ 8$/);
  assert.equal(saved.modeId, 'quick');
  one.s.stop();

  const two = setup(storage);
  two.bridge.inject('!bg resume megacity');
  await tick();
  two.bridge.inject('alice: !join');
  two.bridge.inject('!bg start');
  await tick();
  assert.equal(two.s.phase, 'playing');
  assert.deepEqual(JSON.parse(JSON.stringify(two.s.game.state.owner)), saved.game.owner);
  await two.sched.until(() => two.s.phase !== 'playing');
  assert.equal(two.saves.get('megacity'), null);
});

test('a whole bot game sends only declared alerts, Megacity ones included', async () => {
  const { ALERTS, COMMON_VARS } = await import('../core/alert-list.js');
  const { alerts } = await import('../games/megacity/alerts.js');
  const bridge = new DevBridge();
  bridge.sendChat = async () => {};
  const registry = createRegistry([{ ...manifest, needs: [] }], async () => ({ ...megacity, alerts }));
  const sched = fakeScheduler();
  const s = new Session({ bridge, registry, scheduler: sched, config: { afterGame: 'menu', predictions: false, minHumans: 0 } });
  const sent = [];
  s.alertSinks.push((key, vars) => { sent.push({ key, vars }); });
  let over = false;
  s.on('gameOver', () => { over = true; });
  await s.openLobby('megacity', 'quick');
  await s.start();
  await sched.until(() => over);
  const byKey = new Map(ALERTS.map((a) => [a.key, a]));
  for (const a of sent) {
    const def = byKey.get(a.key);
    assert.ok(def, `${a.key} is listed`);
    for (const k of Object.keys(a.vars)) assert.ok([...COMMON_VARS, ...def.vars].includes(k), `${a.key}.${k} is declared`);
  }
  const keys = new Set(sent.map((a) => a.key));
  assert.ok(keys.has('game_ended'));
  assert.ok([...keys].some((k) => k.startsWith('megacity_')), `a Megacity alert fired (${[...keys].join(', ')})`);
});
