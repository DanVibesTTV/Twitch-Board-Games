// Table mode on one device (hot-seat players sharing a screen, or a "table only" host with phones)
// and joining by QR code (QR encoder, join links).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Emitter } from '../core/emitter.js';
import { Session } from '../core/session.js';
import { createRegistry } from '../core/registry.js';
import { LocalBridge } from '../bridges/local.js';
import { LanHost, LanClient } from '../net/lan.js';
import { qrMatrix, qrSvg } from '../core/qr.js';
import { joinLink, parseJoinLink, siteBase } from '../net/lan-link.js';
import { HotSeat } from '../ui/hotseat.js';
import * as ludo from '../games/ludo/logic.js';
import * as holdem from '../games/holdem/logic.js';

const load = (id) => JSON.parse(readFileSync(new URL(`../games/${id}/manifest.json`, import.meta.url)));
const tick = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const fast = {
  setTimeout: (fn, ms) => { const t = setTimeout(fn, Math.min(ms, 3)); t.unref?.(); return t; },
  clearTimeout: (t) => clearTimeout(t),
};
const config = { afterGame: 'menu', afkLimit: Infinity, predictions: false, botDelayMs: 1, autoSingleMoveMs: 1, turnSeconds: 90 };

// ── QR codes ──

test('QR: size grows with the text, finder and timing patterns are in place', () => {
  const sizes = [1, 20, 60, 100, 150, 213].map((n) => qrMatrix('x'.repeat(n)));
  for (const q of sizes) assert.equal(q.size, q.version * 4 + 17);
  assert.deepEqual(sizes.map((q) => q.version), [1, 2, 4, 6, 8, 10]);
  const q = qrMatrix('https://danvibesttv.github.io/Twitch-Board-Games/join/#a=192.168.1.23&n=Dan');
  for (const [cx, cy] of [[3, 3], [q.size - 4, 3], [3, q.size - 4]]) {
    for (let d = -3; d <= 3; d++) {
      // outer ring dark, next ring light, 3×3 centre dark
      assert.equal(q.dark(cx + d, cy - 3), true);
      assert.equal(q.dark(cx - 3, cy + d), true);
      if (Math.abs(d) <= 2) assert.equal(q.dark(cx + d, cy - 2), false);
      if (Math.abs(d) <= 1) assert.equal(q.dark(cx + d, cy + d), true);
    }
  }
  for (let i = 8; i < q.size - 8; i++) {
    assert.equal(q.dark(i, 6), i % 2 === 0);
    assert.equal(q.dark(6, i), i % 2 === 0);
  }
  assert.equal(q.dark(8, q.size - 8), true, 'the always-dark module');
});

test('QR: both copies of the format information agree and say level M with a valid BCH code', () => {
  for (const text of ['a', 'hello world', '192.168.1.23:47823', 'x'.repeat(120)]) {
    const q = qrMatrix(text);
    const b = (x, y) => (q.dark(x, y) ? 1 : 0);
    const first = [];
    for (let i = 0; i <= 5; i++) first.push(b(8, i));
    first.push(b(8, 7), b(8, 8), b(7, 8));
    for (let i = 9; i < 15; i++) first.push(b(14 - i, 8));
    const second = [];
    for (let i = 0; i < 8; i++) second.push(b(q.size - 1 - i, 8));
    for (let i = 8; i < 15; i++) second.push(b(8, q.size - 15 + i));
    assert.deepEqual(first, second);
    const bits = first.reduce((acc, v, i) => acc | (v << i), 0) ^ 0x5412;
    assert.equal(bits >>> 13, 0, 'level M = 00');
    assert.equal((bits >>> 10) & 7, q.mask);
    let rem = bits >>> 10;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    assert.equal(rem & 0x3ff, bits & 0x3ff, 'BCH check bits');
  }
});

test('QR: too long fails clearly; the SVG is one crisp path', () => {
  assert.throws(() => qrMatrix('x'.repeat(214)), /too long/);
  const svg = qrSvg('hi', { margin: 2 });
  assert.match(svg, /^<svg [^>]*viewBox="0 0 25 25"/);
  assert.equal((svg.match(/<path /g) ?? []).length, 1);
});

// ── join links ──

test('join links: round trip, app links, bare addresses; anything else is refused', () => {
  const base = siteBase('https://example.github.io/Fork/app/');
  assert.equal(base, 'https://example.github.io/Fork/');
  assert.equal(siteBase(null), 'https://danvibesttv.github.io/Twitch-Board-Games/');
  const link = joinLink('192.168.1.23:47900', 'Dan & Co', base);
  assert.equal(link, 'https://example.github.io/Fork/join/#a=192.168.1.23%3A47900&n=Dan+%26+Co');
  assert.deepEqual(parseJoinLink(link), { address: '192.168.1.23:47900', name: 'Dan & Co' });
  assert.deepEqual(parseJoinLink('streamboardgames://join?a=10.0.0.5&n=Alex'), { address: '10.0.0.5', name: 'Alex' });
  assert.deepEqual(parseJoinLink(' 10.0.0.5 '), { address: '10.0.0.5', name: null });
  assert.deepEqual(parseJoinLink('[fe80::1%wlan0]:47823'), { address: '[fe80::1%wlan0]:47823', name: null });
  for (const bad of ['', 'https://evil.example/', 'https://x/join/#a=javascript:alert(1)', 'streamboardgames://join?a=http://x', 'hello', 'WIFI:S:home;;']) {
    assert.equal(parseJoinLink(bad), null, bad);
  }
});

// ── hot-seat ──

test('local bridge: players on this screen, guests, and who may see secret cards', () => {
  const b = new LocalBridge({ playerName: 'Dan', playerId: 'tab' });
  assert.deepEqual(b.players.map((u) => u.name), ['Dan']);
  b.setSeatsHere(3, ['Mia']);
  assert.deepEqual(b.players.map((u) => [u.id, u.name, u.isBroadcaster]), [['tab', 'Dan', true], ['tab#2', 'Mia', false], ['tab#3', 'Player 3', false]]);
  assert.ok(b.isLocal(b.guests[1]) && !b.isLocal({ id: 'phone-alex' }));
  assert.equal(b.privateViewFor(b.user), false, 'several players here: no secret cards on this screen');
  assert.equal(b.privateViewFor({ id: 'phone-alex' }), true, 'a joined phone has its own screen');
  b.setSeatsHere(1);
  assert.equal(b.privateViewFor(b.user), true);
  b.setSeatsHere(0);
  assert.deepEqual(b.players, []);
  b.setSeatsHere(9);
  assert.equal(b.seatsHere, 4);
  const heard = [];
  b.on('chat', (m) => heard.push(m.user.id));
  b.send('!1', b.guests[0]);
  b.send('!1', { id: 'someone-else' }); // not on this screen: sent as player 1
  assert.deepEqual(heard, ['tab#2', 'tab']);
});

test('hot-seat Ludo: three players share the screen, each moves on their own turn, the game finishes', async () => {
  const bridge = new LocalBridge({ playerName: 'Dan', playerId: 'tab' });
  const s = new Session({ bridge, registry: createRegistry([{ ...load('ludo'), needs: [] }], async () => ludo), scheduler: fast, config });
  const hot = new HotSeat({ bridge, session: s });
  hot.set(3);
  bridge.send('!bg play ludo');
  await tick();
  bridge.send('!bg bots 4');
  hot.play();
  await tick(20);
  assert.equal(s.phase, 'playing');
  const humans = s.activeSeatIdx.map((i) => s.seats[i].occupant).filter((o) => o.type === 'human');
  assert.deepEqual(humans.map((o) => o.user.name), ['Dan', 'Player 2', 'Player 3']);

  // The turn holder (main.js sends taps as them); player 1 tapping on a guest's turn does nothing.
  let guestTurns = 0, refused = 0;
  const over = new Promise((r) => s.on('gameOver', r));
  s.on('decision', (p) => {
    if (!p || p.occupant.type !== 'human') return;
    const enabled = p.decision.options.findIndex((o) => !o.disabled && !o.hidden);
    setImmediate(() => {
      if (s.decision !== p.decision) return;
      if (p.occupant.user.guest) {
        guestTurns++;
        bridge.send(`!${enabled + 1}`); // player 1 can't move for a guest
        if (s.decision === p.decision) refused++;
      }
      bridge.send(`!${enabled + 1}`, p.occupant.user);
    });
  });
  await Promise.race([over, new Promise((_, rej) => setTimeout(() => rej(new Error('game did not finish')), 60000))]);
  assert.ok(guestTurns > 0 && refused === guestTurns);
});

test('secret cards: at most one player on this screen; extra local players are refused', async () => {
  const bridge = new LocalBridge({ playerName: 'Dan', playerId: 'tab' });
  const games = { holdem, ludo };
  const s = new Session({ bridge, registry: createRegistry([load('holdem'), { ...load('ludo'), needs: [] }], async (id) => games[id]), scheduler: fast, config });
  const hot = new HotSeat({ bridge, session: s });
  hot.set(3);
  bridge.send('!bg play holdem');
  await tick();
  assert.equal(bridge.seatsHere, 1, 'the lobby limits this screen to one player');
  // Forced past the limit (e.g. an old setting): everyone on this screen is refused.
  bridge.setSeatsHere(2);
  bridge.send('!join');
  bridge.send('!join', bridge.guests[0]);
  assert.equal(s.seats.filter((x) => x.occupant?.type === 'human').length, 0);
  s.toMenu();
  bridge.send('!bg play ludo');
  await tick();
  assert.equal(bridge.seatsHere, 3, 'open games get the full count back');
});

function network() {
  const host = new Emitter();
  const clients = new Map();
  let n = 0;
  Object.assign(host, {
    host: async () => ({ port: 47823, addresses: ['10.0.0.2'] }),
    stopHost: async () => {},
    sendTo: async (peerId, data) => { const c = clients.get(peerId); if (c) setImmediate(() => c.emit('message', { data })); },
  });
  const client = () => {
    const c = new Emitter();
    const peerId = `p${++n}`;
    Object.assign(c, {
      connect: async () => { clients.set(peerId, c); setImmediate(() => host.emit('peer', { peerId })); },
      send: async (data) => setImmediate(() => host.emit('peerMessage', { peerId, data })),
      disconnect: async () => { clients.delete(peerId); setImmediate(() => host.emit('peerLeft', { peerId })); },
    });
    return c;
  };
  return { host, client };
}

test('table only: the tablet shows the public table, two phones hold the cards', async () => {
  const reg = () => createRegistry([load('holdem')], async () => holdem);
  const net = network();
  const bridge = new LocalBridge({ playerName: 'Table', playerId: 'tab' });
  const shown = [];
  const view = { mount: async (_m, g) => shown.push(g), present: async (_e, g) => shown.push(g), decision: (_d, _s, g) => shown.push(g) };
  const s = new Session({ bridge, registry: reg(), view, scheduler: fast, config });
  const hot = new HotSeat({ bridge, session: s });
  const host = new LanHost({ session: s, transport: net.host, hostName: 'Table' });
  await host.start();
  hot.set(0);
  const phones = [];
  for (const name of ['Alex', 'Sam']) {
    const pb = new LocalBridge({ playerName: name, playerId: `phone-${name}` });
    const ps = new Session({ bridge: pb, registry: reg(), scheduler: fast, config, follower: true });
    const c = new LanClient({ session: ps, transport: net.client(), user: pb.user });
    await c.join('10.0.0.2');
    phones.push({ pb, ps, c });
  }
  await tick(20);
  bridge.send('!bg play holdem');
  await tick(20);
  assert.equal(bridge.seatsHere, 0);
  bridge.send('!bg bots 2');
  hot.play(); // nobody here to seat: just starts
  await tick(30);
  assert.equal(s.phase, 'playing');
  const humans = s.activeSeatIdx.map((i) => s.seats[i].occupant).filter((o) => o.type === 'human').map((o) => o.user.name).sort();
  assert.deepEqual(humans, ['Alex', 'Sam']);
  assert.equal(s.perspective, null, 'the tablet plays no seat');
  assert.ok(shown.length > 0);
  for (const g of shown) {
    g.state.players.forEach((p, i) => {
      if (!s.game.state.players[i].shown) assert.ok(p.cards.every((c) => c === -1), 'no hole cards on the shared screen');
    });
  }
  for (const { ps, pb } of phones) {
    const me = ps.activeSeatIdx.findIndex((i) => ps.seats[i].occupant?.user?.id === pb.user.id);
    assert.ok(me >= 0);
    assert.ok(ps.game.state.players[me].cards.every((c) => c >= 0), `${pb.user.name} sees their own cards`);
  }
  s.toMenu();
  await host.stop();
});
