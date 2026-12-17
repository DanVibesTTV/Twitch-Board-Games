// Alerts to Streamer.bot from another connection (ui/streamerbot-alerts.js): a fake Streamer.bot
// WebSocket server checks that the sink runs "BoardGames · Bridge" with the same args as
// bridge=streamerbot, pauses while Streamer.bot is away and comes back by itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { acceptWebSocket } from '../app/ws.mjs';
import { createStreamerBotSink } from '../ui/streamerbot-alerts.js';
import { SB_ACTIONS, sbAlertArgs } from '../bridges/streamerbot.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeStreamerBot(port = 0, { auth = false } = {}) {
  const got = [];
  const sockets = new Set();
  const server = createServer();
  server.on('upgrade', (req, socket, head) => {
    const ws = acceptWebSocket(req, socket, head);
    sockets.add(ws);
    ws.send(JSON.stringify({ request: 'Hello', info: { name: 'Streamer.bot' }, ...(auth ? { authentication: { challenge: 'x', salt: 'y' } } : {}) }));
    ws.on('message', (t) => { const m = JSON.parse(t); got.push(m); ws.send(JSON.stringify({ id: m.id, status: 'ok' })); });
    ws.on('close', () => sockets.delete(ws));
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok({
    got, port: server.address().port,
    close: () => new Promise((r) => { for (const s of sockets) s.socket.destroy(); server.close(() => r()); }),
  })));
}

const quiet = { info() {}, warn() {} };

test('streamer.bot alerts: runs BoardGames · Bridge with op=alert, like bridge=streamerbot', async () => {
  const sb = await fakeStreamerBot();
  const sink = createStreamerBotSink({ port: sb.port, log: quiet });
  try {
    assert.equal(await sink('game_ended', { game: 'ludo', gameName: 'Ludo', winnerName: 'Alice', rounds: 12, op: 'nope' }), true);
    assert.equal(await sink('lobby_opened', { game: 'chess', gameName: 'Neon Chess' }), true, 'second alert reuses the connection');
    for (let i = 0; i < 50 && sb.got.length < 2; i++) await wait(10);
    assert.equal(sb.got.length, 2);
    const [m] = sb.got;
    assert.equal(m.request, 'DoAction');
    assert.equal(m.action.name, SB_ACTIONS.bridge);
    assert.ok(m.id);
    const expected = Object.fromEntries(Object.entries(sbAlertArgs('game_ended', { game: 'ludo', gameName: 'Ludo', winnerName: 'Alice', rounds: 12, op: 'nope' })).map(([k, v]) => [k, String(v)]));
    assert.deepEqual(m.args, expected);
    assert.equal(m.args.op, 'alert', 'a variable named op cannot change the op');
    assert.equal(m.args.rounds, '12', 'all strings');
    assert.equal(m.args.alertVars, 'game|gameName|winnerName|rounds');
  } finally { sink.close(); await sb.close(); }
});

test('streamer.bot alerts: Streamer.bot away → paused quietly, then back by itself', async () => {
  let t = 1000;
  const sb0 = await fakeStreamerBot();
  const port = sb0.port;
  await sb0.close(); // nothing listens now
  const sink = createStreamerBotSink({ port, now: () => t, retryMs: 30000, connectMs: 500, log: quiet });
  assert.equal(await sink('game_started', { game: 'four' }), false, 'not running: dropped');
  assert.equal(await sink('game_started', { game: 'four' }), false, 'paused: no new attempt');
  const sb = await fakeStreamerBot(port);
  try {
    assert.equal(await sink('game_started', { game: 'four' }), false, 'still paused');
    t += 31000;
    assert.equal(await sink('game_started', { game: 'four' }), true, 'after the pause it connects again');
    for (let i = 0; i < 50 && !sb.got.length; i++) await wait(10);
    assert.equal(sb.got[0].args.alertKey, 'game_started');
  } finally { sink.close(); await sb.close(); }
});

test('streamer.bot alerts: authentication on → says so and pauses', async () => {
  const sb = await fakeStreamerBot(0, { auth: true });
  const warnings = [];
  const sink = createStreamerBotSink({ port: sb.port, log: { info() {}, warn: (m) => warnings.push(m) } });
  try {
    await sink('game_started', { game: 'four' });
    await wait(100);
    assert.ok(warnings.some((w) => /authentication is on/.test(w)));
    assert.equal(await sink('game_started', { game: 'four' }), false, 'paused');
  } finally { sink.close(); await sb.close(); }
});
