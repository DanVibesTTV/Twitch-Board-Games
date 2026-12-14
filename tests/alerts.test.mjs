// Game alerts for Lumia Stream / Streamer.bot: what the Session sends, the game hooks, the
// Streamer.bot bridge op + C# triggers, the Lumia plugin and the overlay's sender.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { Session } from '../core/session.js';
import { createRegistry } from '../core/registry.js';
import { DevBridge } from '../bridges/dev.js';
import { StreamerBotBridge } from '../bridges/streamerbot.js';
import { ALERTS, COMMON_VARS, GAME_NAMES, alertText } from '../core/alert-list.js';
import * as holdemLogic from '../games/holdem/logic.js';
import { alerts as holdemAlerts } from '../games/holdem/alerts.js';
import { alerts as triviaAlerts } from '../games/trivia/alerts.js';
import { alerts as chessAlerts } from '../games/chess/alerts.js';
import { alerts as megacityAlerts } from '../games/megacity/alerts.js';
import { createGame as createChess } from '../games/chess/logic.js';
import { createRng } from '../core/rng.js';
import { createLumiaPluginSink } from '../ui/lumia-plugin.js';
import { manifestText } from '../tools/build-lumia-plugin.mjs';

const BY_KEY = new Map(ALERTS.map((a) => [a.key, a]));
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const fast = { setTimeout: (fn, ms) => { const t = setTimeout(fn, Math.min(ms, 1)); t.unref?.(); return t; }, clearTimeout: (t) => clearTimeout(t) };
const api = { name: (g) => ['Alex', 'Sam', 'Bot'][g], seat: (g) => ['Cyan', 'Magenta', 'Red'][g] };

// Every alert uses a listed key and only its listed variables (plus the common ones).
function assertDeclared(alert) {
  const def = BY_KEY.get(alert.key);
  assert.ok(def, `alert ${alert.key} is listed in core/alert-list.js`);
  const allowed = new Set([...COMMON_VARS, ...def.vars]);
  for (const [k, v] of Object.entries(alert.vars)) {
    assert.ok(allowed.has(k), `${alert.key}: variable ${k} is declared`);
    assert.ok(['string', 'number', 'boolean'].includes(typeof v), `${alert.key}.${k} is a plain value`);
  }
}

test('Session: lobby, joins, start and end alerts for a whole Hold\'em game; no hidden card ever', async () => {
  const manifest = JSON.parse(read('../games/holdem/manifest.json'));
  const bridge = new DevBridge();
  bridge.sendChat = async () => {};
  bridge.capabilities.privateView = true;
  const s = new Session({ bridge, registry: createRegistry([manifest], async () => ({ ...holdemLogic, alerts: holdemAlerts })), scheduler: fast,
    config: { predictions: false, botDelayMs: 1, autoSingleMoveMs: 1, overSeconds: 60, minHumans: 0 } });
  const sent = [];
  s.alertSinks.push((key, vars) => { sent.push({ key, vars }); });
  let over = false;
  s.on('gameOver', () => { over = true; });
  await s.openLobby('holdem', 'turbo');
  s.join({ id: 'alex', name: 'Alex', login: 'alex' });
  s.leave?.({ id: 'alex', name: 'Alex' }); // a bot game from here on
  await s.start();
  const until = Date.now() + 60000;
  while (!over && Date.now() < until) await new Promise((r) => setTimeout(r, 10));
  assert.ok(over, 'the tournament ended');

  const keys = sent.map((a) => a.key);
  assert.equal(keys[0], 'lobby_opened');
  assert.equal(keys[1], 'player_joined');
  assert.ok(keys.includes('game_started'));
  assert.equal(keys.at(-1), 'game_ended');
  assert.ok(keys.includes('holdem_hand_won'));
  assert.ok(keys.filter((k) => k === 'holdem_player_out').length >= 1);
  for (const a of sent) {
    assertDeclared(a);
    assert.equal(a.vars.game, 'holdem');
    assert.equal(a.vars.gameName, "Texas Hold 'em");
  }
  const lobby = sent[0].vars;
  assert.equal(lobby.joinCommand, '!join');
  assert.equal(sent[1].vars.playerName, 'Alex');
  const end = sent.at(-1).vars;
  assert.equal(end.result, 'win');
  assert.equal(end.winnerName, 'Bot');
  assert.equal(end.winnerIsBot, true);
  // Card names ("A♠", "10♥") never appear in an alert: hand names ("Two Pair") are fine.
  assert.ok(!JSON.stringify(sent).match(/(10|[2-9JQKA])[♠♥♦♣]/), 'no card in any alert');
  s.stop();
});

test('Session: the bridge gets alerts too; followers and stopped games', async () => {
  const manifest = JSON.parse(read('../games/holdem/manifest.json'));
  const bridge = new DevBridge();
  bridge.sendChat = async () => {};
  bridge.capabilities.privateView = true;
  const got = [];
  bridge.alert = async (key, vars) => { got.push({ key, vars }); };
  const s = new Session({ bridge, registry: createRegistry([manifest], async () => holdemLogic), scheduler: fast,
    config: { predictions: false, botDelayMs: 1000, overSeconds: 60, minHumans: 0 } });
  await s.openLobby('holdem');
  await s.start();
  for (let i = 0; i < 100 && s.phase !== 'playing'; i++) await new Promise((r) => setImmediate(r));
  s.stop();
  assert.deepEqual(got.map((a) => a.key), ['lobby_opened', 'game_started', 'game_stopped']);
  assert.equal(got[1].vars.botCount, 4);

  const follower = new Session({ bridge, registry: createRegistry([manifest], async () => holdemLogic), scheduler: fast, follower: true });
  got.length = 0;
  await follower.openLobby('holdem');
  assert.deepEqual(got, [], 'a joined phone never sends alerts');
});

test('Trivia alerts: question, answer, right/wrong, wedge', () => {
  const q = triviaAlerts({ decision: { kind: 'question', seat: 0, seconds: 30, question: { category: 'History', text: 'Who?', difficulty: 'easy', final: false, hq: true } } }, api);
  assert.deepEqual(q.map((a) => a.key), ['trivia_question']);
  assert.equal(q[0].vars.playerName, 'Alex');
  assert.equal(q[0].vars.wedgeQuestion, true);
  const right = triviaAlerts({ events: [
    { type: 'answer', seat: 1, correct: true, timeout: false, answer: 'Rome', given: 'Rome', category: 'History', final: false },
    { type: 'wedge', seat: 1, total: 2, category: 'History', needed: 4 },
  ] }, api);
  assert.deepEqual(right.map((a) => a.key), ['trivia_answered', 'trivia_correct', 'trivia_wedge']);
  assert.equal(right[2].vars.wedges, 2);
  const wrong = triviaAlerts({ events: [{ type: 'answer', seat: 0, correct: false, timeout: true, answer: 'Rome', given: '', category: 'History' }] }, api);
  assert.deepEqual(wrong.map((a) => a.key), ['trivia_answered', 'trivia_wrong']);
  for (const a of [...q, ...right, ...wrong]) assertDeclared({ key: a.key, vars: a.vars });
});

test('Hold\'em and chess alerts from real moves', () => {
  // Hold'em: an all-in bet
  const h = holdemAlerts({ events: [{ type: 'bet', seat: 1, action: 'allin', to: 500, chips: 0, allIn: true }, { type: 'bet', seat: 0, action: 'call', to: 20, chips: 980, allIn: false }] }, api);
  assert.deepEqual(h, [{ key: 'holdem_all_in', vars: { playerName: 'Sam', amount: 500 } }]);

  // Chess: Scholar's-mate style position, Qxf7 is a capture with check
  const g = createChess({ seats: ['cyan', 'magenta'], rng: createRng(1), rules: { fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 4', clockMinutes: 0, moveSeconds: 0 } });
  const idx = g.command('move', 'qxf7');
  const { events } = g.apply(idx);
  const c = chessAlerts({ events }, api);
  // Qxf7 is checkmate here: the capture alert fires, the check alert doesn't (game_ended covers mate).
  assert.deepEqual(c.map((a) => a.key), ['chess_capture']);
  assert.equal(c[0].vars.piece, 'Queen');
  assert.equal(c[0].vars.captured, 'Pawn');
  assert.equal(c[0].vars.side, 'Cyan');
  for (const a of [...h, ...c]) assertDeclared(a);

  const g2 = createChess({ seats: ['cyan', 'magenta'], rng: createRng(1), rules: { fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', clockMinutes: 0, moveSeconds: 0 } });
  const c2 = chessAlerts({ events: g2.apply(g2.command('move', 'ra8')).events }, api);
  assert.deepEqual(c2.map((a) => a.key), ['chess_check']);
  assert.equal(c2[0].vars.defender, 'Sam');
});

test('Streamer.bot: the bridge sends op=alert with the variables; the C# registers every trigger', async () => {
  const b = new StreamerBotBridge({ url: 'ws://127.0.0.1:1' });
  const calls = [];
  b.request = async (body) => { calls.push(body); return {}; };
  await b.alert('game_ended', { game: 'ludo', gameName: 'Ludo', winnerName: 'Alex', winnerIsBot: false, playerCount: 4 });
  assert.equal(calls[0].request, 'DoAction');
  assert.equal(calls[0].action.name, 'BoardGames · Bridge');
  assert.deepEqual(calls[0].args, { op: 'alert', alertKey: 'game_ended', alertTitle: 'Game Ended', alertText: 'Alex won Ludo!', alertVars: 'game|gameName|winnerName|winnerIsBot|playerCount', game: 'ludo', gameName: 'Ludo', winnerName: 'Alex', winnerIsBot: 'false', playerCount: '4' });

  const cs = read('../streamerbot/BoardGamesBridge.cs');
  const rows = [...cs.matchAll(/\{ "((?:[^"\\]|\\.)*)", "(\w+)", "([^"]*)" \},/g)].map((m) => ({ title: m[1], key: m[2], cats: m[3] }));
  assert.deepEqual(rows.map((r) => r.key), ALERTS.map((a) => a.key), 'C# trigger table lists every alert, in order');
  for (const a of ALERTS) {
    const r = rows.find((x) => x.key === a.key);
    assert.equal(r.title, a.title);
    assert.equal(r.cats, a.game ? `Stream Board Games|${GAME_NAMES[a.game]}` : 'Stream Board Games');
  }
  assert.ok(cs.includes('CPH.TriggerCodeEvent("boardgames_" + key, vars)'));
  assert.ok(cs.includes('key = "game_event";'), 'unknown keys fall back to Other Game Event');
});

test('Lumia plugin: manifest in sync; HTTP receiver triggers alerts with variations, refuses the rest', async () => {
  // Line endings aside (Windows checkouts turn \n into \r\n), the committed manifest is what the build writes.
  assert.equal(read('../lumia-plugin/manifest.json').replace(/\r\n/g, '\n'), manifestText, 'run node tools/build-lumia-plugin.mjs --manifest');
  const manifest = JSON.parse(manifestText);
  assert.equal(manifest.config.alerts.length, ALERTS.length);
  assert.equal(manifest.id, 'stream_board_games');

  // Run main.js against a stand-in for @lumiastream/plugin (Lumia supplies the real one).
  const dir = mkdtempSync(join(tmpdir(), 'lumia-'));
  mkdirSync(join(dir, 'node_modules', '@lumiastream', 'plugin'), { recursive: true });
  writeFileSync(join(dir, 'node_modules', '@lumiastream', 'plugin', 'index.js'), `
    // Same shape as the real SDK: manifest, lumia and settings come from the context, and
    // updateConnection exists only on the Lumia API, not on the Plugin class.
    class Plugin { constructor(manifest, context) { this.context = context; }
      get manifest() { return this.context.plugin; }
      get lumia() { return this.context.lumia; }
      get settings() { return this.context.lumia.getSettings?.() ?? {}; } }
    module.exports = { Plugin };`);
  copyFileSync(new URL('../lumia-plugin/main.js', import.meta.url), join(dir, 'main.js'));
  const PluginClass = createRequire(join(dir, 'x.js'))('./main.js');
  const fired = [];
  const vars = {};
  let connected = null;
  const lumia = { triggerAlert: async (o) => { fired.push(o); return true; }, setVariable: async (k, v) => { vars[k] = v; }, showToast: async () => true,
    getSettings: () => ({ port: 39371 }), updateConnection: async (v) => { connected = v; } };
  const plugin = new PluginClass(manifest, { lumia, plugin: manifest });
  await plugin.onload();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(connected, true, 'reports the connection through this.lumia.updateConnection');
  try {
    const base = 'http://127.0.0.1:39371';
    const post = (body, headers = { 'X-BoardGames': '1' }) => fetch(`${base}/alert`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    assert.equal((await (await fetch(`${base}/health`)).json()).ok, true);
    assert.equal((await post({ key: 'game_ended', vars: { game: 'ludo', gameName: 'Ludo', winnerName: 'Alex', nested: { x: 1 }, 'bad key': 1 } })).status, 200);
    assert.equal(fired[0].alert, 'game_ended');
    assert.deepEqual(fired[0].dynamic, { value: 'ludo' });
    assert.deepEqual(fired[0].extraSettings, { game: 'ludo', gameName: 'Ludo', winnerName: 'Alex' });
    assert.equal(vars.last_winner, 'Alex');
    assert.equal((await post({ key: 'trivia_correct', vars: { category: 'History', playerName: 'Sam' } })).status, 200);
    assert.deepEqual(fired[1].dynamic, { value: 'History' }, 'trivia varies by category');
    // A key this plugin version doesn't know (newer overlay): fires as Other Game Event.
    const res = await post({ key: 'future_game_boom', vars: { playerName: 'Sam', boomSize: 3 }, title: 'Future Game: Boom', text: 'Sam goes boom' });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).as, 'game_event');
    assert.equal(fired[2].alert, 'game_event');
    assert.deepEqual(fired[2].dynamic, { value: 'future_game_boom' }, 'varies by the original key');
    assert.deepEqual(fired[2].extraSettings, { playerName: 'Sam', boomSize: 3, event: 'future_game_boom', eventTitle: 'Future Game: Boom', eventText: 'Sam goes boom' });
    assert.equal((await post({ key: 'Bad Key!', vars: {} })).status, 400);
    assert.ok((await (await fetch(`${base}/health`)).json()).alerts.includes('game_event'));
    assert.equal((await post({ key: 'game_ended', vars: {} }, {})).status, 403, 'needs the X-BoardGames header');
    const pre = await fetch(`${base}/alert`, { method: 'OPTIONS' });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-private-network'), 'true');
    assert.equal(fired.length, 3);
  } finally {
    await plugin.onunload();
  }
});

test('overlay sender: posts to the plugin, pauses quietly while it is not running', async () => {
  let t = 0;
  const calls = [];
  let up = false;
  const fetchImpl = async (url, opts) => {
    calls.push({ url, opts });
    if (!up) throw new TypeError('fetch failed');
    return { ok: true, status: 200 };
  };
  const sink = createLumiaPluginSink({ port: 40000, fetchImpl, now: () => t, retryMs: 30000, log: {} });
  assert.equal(await sink('game_started', { game: 'ludo' }), false);
  assert.equal(await sink('game_ended', { game: 'ludo' }), false);
  assert.equal(calls.length, 1, 'paused after the first failure');
  t += 31000;
  up = true;
  assert.equal(await sink('game_ended', { game: 'ludo' }), true);
  assert.equal(calls[1].url, 'http://127.0.0.1:40000/alert');
  assert.equal(calls[1].opts.headers['X-BoardGames'], '1');
  assert.deepEqual(JSON.parse(calls[1].opts.body), { key: 'game_ended', vars: { game: 'ludo' }, title: 'Game Ended', text: ' won !' });
});

test('alert keys are never removed or renamed (older plugins and imports know them by name)', () => {
  const lock = JSON.parse(read('../core/alert-keys.json'));
  const keys = new Set(ALERTS.map((a) => a.key));
  for (const k of lock.keys) assert.ok(keys.has(k), `${k} was shipped — keep it in core/alert-list.js`);
  for (const k of keys) assert.ok(lock.keys.includes(k), `${k} is new — run node tools/build-lumia-plugin.mjs --manifest`);
  assert.ok(keys.has('game_event'), 'the catch-all alert exists');
  const manifest = JSON.parse(manifestText);
  assert.equal(manifest.version, JSON.parse(read('../lumia-plugin/package.json')).version, 'plugin has its own version');
});

test('alertText fills in the default message', () => {
  assert.deepEqual(alertText('megacity_takeover', { playerName: 'Alex', property: 'Noodle Stall', fromName: 'Sam', cost: 240 }),
    { title: 'Megacity Tycoon: Hostile Takeover', text: 'Alex takes Noodle Stall from Sam for 240 cr!' });
  assert.deepEqual(alertText('nope'), { title: 'nope', text: '' });
});

test('Megacity: takeover, bankruptcy, wheel, council, jackpot and trade alerts', () => {
  const names = ['Alex', 'Sam', 'Kim'];
  const mApi = { name: (g) => names[g], seat: () => '', game: { state: { players: [{ out: false }, { out: true }, { out: false }] } } };
  const list = megacityAlerts({ events: [
    { type: 'takeover', seat: 0, from: 1, sq: 1, cost: 120 },
    { type: 'bankrupt', seat: 1, to: 0, amount: 85 },
    { type: 'bankrupt', seat: 2, to: -1, amount: 0 },
    { type: 'wheel', tickets: [{ seat: 0, n: 3 }, { seat: 2, n: 1 }], winner: 2 },
    { type: 'council', event: { kind: 'rentcap', district: 0 } },
    { type: 'coin', seat: 0, call: 0, flip: 1, win: false },
    { type: 'trade', seat: 0, rival: 2, want: 6, give: 2, cash: -50 },
    { type: 'roll', seat: 0 },
  ] }, mApi);
  for (const a of list) assertDeclared(a);
  assert.deepEqual(list.map((a) => a.key), ['megacity_takeover', 'megacity_bankrupt', 'megacity_bankrupt', 'megacity_wheel', 'megacity_council', 'megacity_jackpot', 'megacity_trade']);
  assert.equal(list[0].vars.fromName, 'Sam');
  assert.ok(list[0].vars.property && list[0].vars.district);
  assert.deepEqual(list[1].vars, { playerName: 'Sam', creditorName: 'Alex', amount: 85, playersLeft: 2 });
  assert.equal(list[2].vars.creditorName, '');
  assert.deepEqual(list[3].vars, { playerName: 'Kim', tickets: 1, totalTickets: 4 });
  assert.equal(list[4].vars.event, 'rentcap');
  assert.ok(!list[4].vars.eventText.includes('{district}'));
  assert.deepEqual(list[5].vars, { playerName: 'Alex', call: 'Heads', result: 'Tails', win: false, amount: -100 });
  assert.equal(list[6].vars.cash, -50);
});
