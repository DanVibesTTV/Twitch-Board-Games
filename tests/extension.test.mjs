// Twitch extension backend: token checks, the /ws/ext connection, controller snapshots from the
// overlay (own seat, own cards, own buttons — nobody else's), watchers, and load stats.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { Session } from '../core/session.js';
import { createRegistry } from '../core/registry.js';
import { DevBridge } from '../bridges/dev.js';
import { LanHost, CONTROLLER_PROTOCOL } from '../net/lan.js';
import { RelayHost } from '../net/relay.js';
import { startSessionServer, verifyExtensionJwt } from '../app/session-server.mjs';
import * as holdem from '../games/holdem/logic.js';
import * as four from '../games/four/logic.js';

const SECRET = Buffer.from('extension-secret-for-tests-only!').toString('base64');
const load = (id) => JSON.parse(readFileSync(new URL(`../games/${id}/manifest.json`, import.meta.url)));
// extHoldem: Hold'em with its "extension": false flag dropped, to test secret hands through the extension.
const registry = ({ extHoldem = false } = {}) => {
  const h = load('holdem');
  if (extHoldem) delete h.extension;
  return createRegistry([h, load('four')], async (id) => (id === 'holdem' ? holdem : four));
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 4000, what = 'condition') {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await wait(10); }
  throw new Error(`timed out waiting for ${what}`);
}

// A token like Twitch's: HS256 over base64url(header).base64url(payload) with the extension secret.
function jwt(payload, secret = SECRET) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600, role: 'viewer', ...payload })}`;
  return `${body}.${createHmac('sha256', Buffer.from(secret, 'base64')).update(body).digest('base64url')}`;
}

const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
const NAMES = { 201: { display_name: 'Alice', login: 'alice' }, 202: { display_name: 'Bob', login: 'bob' } };
const fakeTwitch = async (url, init = {}) => {
  const auth = init.headers?.Authorization ?? '';
  if (String(url).endsWith('/validate')) return auth === 'OAuth tok-streamer-000' ? reply(200, { client_id: 'c', login: 'danvibes', user_id: '100', expires_in: 9999 }) : reply(401, {});
  if (String(url).includes('/helix/users')) {
    if (auth.startsWith('Extension ')) { const id = /id=(\d+)/.exec(url)[1]; return reply(200, { data: NAMES[id] ? [NAMES[id]] : [] }); }
    return reply(200, { data: [{ display_name: 'DanVibes' }] });
  }
  return reply(404, {});
};

// A raw extension connection (what the extension front end does).
async function extension(url, token) {
  const ws = new WebSocket(`${url.replace('http', 'ws')}/ws/ext`);
  const got = [];
  let closed = null;
  ws.addEventListener('message', (e) => got.push(JSON.parse(e.data)));
  ws.addEventListener('close', (e) => { closed = e.code; });
  await new Promise((ok, fail) => { ws.addEventListener('open', ok); ws.addEventListener('error', fail); });
  ws.send(JSON.stringify({ t: 'auth', jwt: token, helixToken: 'helix-token' }));
  const send = (m) => ws.send(JSON.stringify(m));
  return {
    ws, got, send,
    get closed() { return closed; },
    hello: () => send({ t: 'hello', client: 'controller', protocol: CONTROLLER_PROTOCOL }),
    cmd: (text) => send({ t: 'cmd', text }),
    last: () => [...got].reverse().find((m) => m.t === 'ctrl')?.state,
  };
}

async function setup(opts = {}) {
  const server = await startSessionServer({ port: 0, fetch: fakeTwitch, log: {}, extSecret: SECRET, extClientId: 'ext-client' });
  const url = `http://127.0.0.1:${server.port}`;
  const opened = await fetch(`${url}/api/sessions`, { method: 'POST', headers: { Authorization: 'OAuth tok-streamer-000' } }).then((r) => r.json());
  const bridge = new DevBridge();
  bridge.sendChat = async () => {};
  bridge.phoneUsers = new Set();
  bridge.login = 'danvibes';
  bridge.streamLive = true;
  bridge.capabilities = { ...bridge.capabilities, privateView: true };
  bridge.privateViewFor = (u) => bridge.phoneUsers.has(u.id);
  const overlay = new Session({ bridge, registry: registry(opts), config: { afterGame: 'menu', predictions: false, botDelayMs: 5, autoSingleMoveMs: 5, turnSeconds: 600, lobbySeconds: 600, voteSeconds: 600, overSeconds: 0.05 } });
  const transport = new RelayHost({ server: url, session: opened.session, key: opened.key, retryMs: [50] });
  const lanHost = new LanHost({
    session: overlay, transport, stream: true, hostName: 'DanVibes', appVersion: '0.18.0', graceMs: 400,
    onChange: () => { bridge.phoneUsers = new Set([...lanHost.players.map((u) => u.id), ...lanHost.away.keys()]); },
  });
  await lanHost.start();
  const streamer = (text) => bridge.emit('chat', { platform: 'dock', text, user: { id: '100', login: 'danvibes', name: 'DanVibes', isBroadcaster: true, isMod: true } });
  const conns = [];
  const ext = async (token) => { const c = await extension(url, token); conns.push(c); return c; };
  const close = async () => { if (overlay.phase !== 'menu') overlay.stop(); for (const c of conns) c.ws.close(); await lanHost.stop(); await server.close(); };
  return { server, url, overlay, lanHost, streamer, ext, close };
}

test('extension token: signature, expiry, role and channel are checked', () => {
  const ok = verifyExtensionJwt(jwt({ channel_id: '100', opaque_user_id: 'U201', user_id: '201' }), SECRET);
  assert.equal(ok.user_id, '201');
  assert.equal(verifyExtensionJwt(jwt({ channel_id: '100', opaque_user_id: 'U201' }, Buffer.from('another-secret-another-secret!!').toString('base64')), SECRET), null, 'wrong secret');
  assert.equal(verifyExtensionJwt(jwt({ channel_id: '100', opaque_user_id: 'U201', exp: Math.floor(Date.now() / 1000) - 5 }), SECRET), null, 'expired');
  assert.equal(verifyExtensionJwt(jwt({ channel_id: '100', opaque_user_id: 'U201', role: 'external' }), SECRET), null, 'EBS role not accepted from viewers');
  assert.equal(verifyExtensionJwt(jwt({ opaque_user_id: 'U201' }), SECRET), null, 'no channel');
  const t = jwt({ channel_id: '100', opaque_user_id: 'U201' }).split('.');
  t[1] = Buffer.from(JSON.stringify({ channel_id: '100', opaque_user_id: 'U201', user_id: '100', role: 'broadcaster', exp: 9e9 })).toString('base64url');
  assert.equal(verifyExtensionJwt(t.join('.'), SECRET), null, 'tampered payload');
  assert.equal(verifyExtensionJwt('nonsense', SECRET), null);
});

test('extension: viewers join a secret-card game from the extension, see only their own cards and play with buttons', async () => {
  const env = await setup({ extHoldem: true });
  try {
    const alice = await env.ext(jwt({ channel_id: '100', opaque_user_id: 'U201', user_id: '201' }));
    await until(() => alice.got.find((m) => m.t === 'auth-ok'), 4000, 'auth-ok');
    assert.equal(alice.got.find((m) => m.t === 'auth-ok').user.name, 'Alice', 'name from Helix with the extension token');
    alice.hello();
    await until(() => alice.last(), 4000, 'first snapshot');
    assert.equal(alice.last().phase, 'menu');

    const bob = await env.ext(jwt({ channel_id: '100', opaque_user_id: 'U202', user_id: '202' }));
    await until(() => bob.got.find((m) => m.t === 'auth-ok'));
    bob.hello();
    await until(() => bob.last());

    env.streamer('!bg play holdem turbo');
    await until(() => alice.last()?.phase === 'lobby', 4000, 'lobby snapshot');
    alice.cmd('!join');
    bob.cmd('!join');
    await until(() => alice.last()?.seat && bob.last()?.seat, 4000, 'both seated');
    env.streamer('!bg start');
    await until(() => alice.last()?.phase === 'playing' && alice.last()?.me?.private, 6000, 'private part');

    // Each sees their own two hole cards; none of Alice's appear anywhere in Bob's snapshots
    // (pre-flop, so there is no board card they could share).
    await until(() => bob.last()?.me?.private, 4000, 'bob private');
    const aHole = alice.last().me.private.cards.map((c) => c.text);
    const bHole = bob.last().me.private.cards.map((c) => c.text);
    assert.equal(aHole.length, 2);
    assert.equal(bHole.length, 2);
    assert.equal(alice.last().me.private.board.length, 0);
    const bobSaw = bob.got.filter((m) => m.t === 'ctrl').flatMap((m) => m.state.me?.private?.cards ?? []).map((c) => c.text);
    for (const c of aHole) assert.ok(!bobSaw.includes(c), `Bob never sees Alice's ${c}`);
    assert.ok(!JSON.stringify(bob.got).includes('"cards":[{"text":"' + aHole[0]), 'no copy of Alice\'s hand elsewhere');

    // Whoever's turn it is gets buttons and can play by number.
    const mover = await until(() => [alice, bob].find((c) => c.last()?.me?.options), 6000, 'buttons for the player to act');
    const fold = mover.last().me.options.find((o) => /fold/i.test(o.label));
    const call = mover.last().me.options.find((o) => /call|check/i.test(o.label));
    assert.ok(call && fold);
    const before = env.overlay.decision;
    mover.cmd(`!${call.n}`);
    await until(() => env.overlay.decision !== before, 4000, 'move applied');
  } finally { await env.close(); }
});

test('extension: casino games (manifest "extension": false) are played in chat only', async () => {
  const env = await setup();
  try {
    const alice = await env.ext(jwt({ channel_id: '100', opaque_user_id: 'U201', user_id: '201' }));
    await until(() => alice.got.find((m) => m.t === 'auth-ok'));
    alice.hello();
    await until(() => alice.last());
    env.streamer('!bg play holdem turbo');
    await until(() => env.overlay.phase === 'lobby', 4000, 'lobby');
    await until(() => alice.last()?.unavailable, 4000, 'unavailable snapshot');
    const snap = alice.last();
    assert.equal(snap.game, null, 'no game name');
    assert.deepEqual(snap.seats, []);
    assert.ok(!/hold|poker|chip|bet/i.test(JSON.stringify(snap)), 'nothing casino-like in the snapshot');
    alice.cmd('!join');
    await wait(150);
    assert.ok(!env.overlay.seats.some((x) => x.occupant?.user?.id === '201'), 'taps are ignored');
    // Chat still plays it.
    env.lanHost.session.handleChat({ platform: 'twitch', text: '!join', user: { id: '201', login: 'alice', name: 'Alice' } });
    assert.ok(env.overlay.seats.some((x) => x.occupant?.user?.id === '201'), 'chat can join');
    // The next game is back in the extension.
    env.streamer('!bg menu');
    env.streamer('!bg play four');
    await until(() => alice.last()?.phase === 'lobby' && !alice.last().unavailable && alice.last().game?.id === 'four', 4000, 'four in the extension');
  } finally { await env.close(); }
});

test('extension: viewers without a shared identity only watch; crowd votes; unknown channel; stats', async () => {
  const env = await setup();
  try {
    const watcher = await env.ext(jwt({ channel_id: '100', opaque_user_id: 'U999' }));
    await until(() => watcher.got.find((m) => m.t === 'auth-ok'));
    assert.equal(watcher.got.find((m) => m.t === 'auth-ok').user.watcher, true);
    watcher.hello();
    await until(() => watcher.last());
    env.streamer('!bg play four chat');
    await until(() => watcher.last()?.phase === 'lobby');
    watcher.cmd('!join');
    await wait(150);
    assert.equal(watcher.last().seat, null, 'a watcher cannot take a seat');
    assert.ok(!env.overlay.seats.some((s) => String(s.occupant?.user?.id ?? '').startsWith('opaque:')), 'no seat for the watcher');

    // Chat vs Streamer: Alice (identity shared, not seated) gets vote buttons when chat moves.
    const alice = await env.ext(jwt({ channel_id: '100', opaque_user_id: 'U201', user_id: '201' }));
    await until(() => alice.got.find((m) => m.t === 'auth-ok'));
    alice.hello();
    env.streamer('!join');
    env.streamer('!bg start');
    await until(() => env.overlay.phase === 'playing', 4000, 'game running');
    // Streamer moves first (Red); then it's chat's turn.
    await until(() => env.overlay.decision, 4000);
    if (env.overlay.seats[env.overlay.activeSeatIdx[env.overlay.decision.seat]].occupant.type !== 'crowd') env.streamer('!4');
    const vote = await until(() => alice.last()?.vote, 4000, 'vote buttons');
    assert.equal(vote.options.length, 7);
    alice.cmd('!4');
    await until(() => alice.last()?.vote?.mine === 4, 4000, 'vote counted');
    assert.equal(alice.last().vote.options[3].votes, 1);

    // A channel that hasn't opened a session.
    const stranger = await env.ext(jwt({ channel_id: '555', opaque_user_id: 'U201', user_id: '201' }));
    await until(() => stranger.got.find((m) => m.t === 'auth-fail'));
    // A forged token.
    const forged = await env.ext(jwt({ channel_id: '100', opaque_user_id: 'U201', user_id: '201' }, Buffer.from('not-the-real-secret-at-all!!!!!!').toString('base64')));
    await until(() => forged.got.find((m) => m.t === 'auth-fail'));

    // Load stats.
    const row = env.server.sample();
    assert.equal(row.live, 1);
    assert.equal(row.ext, 1);
    assert.equal(row.watchers, 1);
    const stats = await fetch(`${env.url}/stats`).then((r) => r.json());
    assert.equal(stats.now.live, 1);
    assert.ok(stats.samples.length >= 1);
    assert.ok(stats.summary.cpuPctPerSession >= 0);
    assert.equal((await fetch(`${env.url}/health`).then((r) => r.json())).extension, true);
  } finally { await env.close(); }
});

test('controller snapshot: game over carries the result for everyone', async () => {
  const bridge = new DevBridge();
  bridge.sendChat = async () => {};
  const s = new Session({ bridge, registry: registry(), config: { afterGame: 'menu', predictions: false, botDelayMs: 1, autoSingleMoveMs: 1, turnSeconds: 600, lobbySeconds: 600, overSeconds: 600 } });
  const streamer = (text) => bridge.emit('chat', { platform: 'dock', text, user: { id: '100', login: 'danvibes', name: 'DanVibes', isBroadcaster: true, isMod: true } });
  streamer('!bg play four');
  await until(() => s.phase === 'lobby');
  streamer('!bg bot 2');
  streamer('!bg start');
  // The streamer (Red) plays the first open column each turn; the bot answers.
  const end = Date.now() + 10000;
  while (s.phase !== 'over' && Date.now() < end) {
    const d = s.decision;
    if (d && s.seats[s.activeSeatIdx[d.seat]].occupant?.type === 'human') {
      const i = d.options.findIndex((o) => !o.disabled && !o.hidden);
      streamer(`!${i + 1}`);
    }
    await wait(5);
  }
  assert.equal(s.phase, 'over');
  const r = s.controllerState({ id: '999', name: 'Viewer' }).result;
  assert.ok(r);
  assert.equal(r.ranking.length, 2);
  assert.ok(r.ranking.every((x) => x.n >= 1 && typeof x.label === 'string'));
  assert.equal(typeof r.draw, 'boolean');
  s.stop?.();
});

test('extension: a blocked viewer is turned away, now and when they reconnect', async () => {
  const env = await setup();
  try {
    const alice = await env.ext(jwt({ channel_id: '100', opaque_user_id: 'U201', user_id: '201' }));
    await until(() => alice.got.find((m) => m.t === 'auth-ok'));
    alice.hello();
    await until(() => alice.last());
    env.streamer('!bg play four chat');
    await until(() => alice.last()?.phase === 'lobby');
    env.streamer('!bg block alice');
    await until(() => alice.got.find((m) => m.t === 'refuse' && m.blocked), 4000, 'refuse on block');
    await until(() => alice.closed === 4003, 4000, 'connection closed');
    assert.ok(env.overlay.blocks.has({ id: '201', login: 'alice' }));

    const again = await env.ext(jwt({ channel_id: '100', opaque_user_id: 'U201', user_id: '201' }));
    await until(() => again.got.find((m) => m.t === 'auth-ok'));
    again.hello();
    await until(() => again.got.find((m) => m.t === 'refuse' && m.blocked), 4000, 'refused on reconnect');
    assert.equal(again.last(), undefined, 'no table for a blocked viewer');

    env.streamer('!bg unblock alice');
    const back = await env.ext(jwt({ channel_id: '100', opaque_user_id: 'U201', user_id: '201' }));
    await until(() => back.got.find((m) => m.t === 'auth-ok'));
    back.hello();
    await until(() => back.last()?.phase === 'lobby', 4000, 'unblocked: back in');
  } finally { await env.close(); }
});
