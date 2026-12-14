// Stream Board Games — Lumia Stream plugin
// ----------------------------------------
// Receives game alerts from the Stream Board Games overlay (lobby opened, game started, game
// ended, trivia answers, all-ins, …) and triggers them as Lumia alerts, with variables for
// chat messages, lights, sounds and anything else Lumia can do.
//
// The overlay (an OBS browser source on the same PC) posts each alert to a tiny HTTP server
// this plugin runs on 127.0.0.1 (port from the plugin settings, default 39250):
//   POST /alert   { "key": "game_ended", "vars": { "gameName": "Ludo", "winnerName": "Alex", … }, "title": "Game Ended", "text": "Alex won Ludo!" }
//   GET  /health  → { ok: true, plugin, version, alerts: [keys] }
// Keys listed in manifest.json fire as themselves. A key this version doesn't know yet (sent by a
// newer overlay) fires as "Other Game Event" (game_event) with event = the key, so the plugin
// doesn't need an update for every game release. Nothing leaves the PC.

const http = require('http');
const { Plugin } = require('@lumiastream/plugin');

const DEFAULT_PORT = 39250;
const MAX_BODY = 16 * 1024;

// Which variable picks the alert variation (Lumia compares it against dynamic.value).
const VARIATION_VAR = {
  game_event: 'event',
  trivia_question: 'category',
  trivia_answered: 'category',
  trivia_correct: 'category',
  trivia_wrong: 'category',
  trivia_wedge: 'category',
  chess_capture: 'captured',
};

class StreamBoardGamesPlugin extends Plugin {
  async onload() {
    this.alertKeys = new Set((this.manifest?.config?.alerts ?? []).map((a) => a.key));
    await this.startServer();
  }

  async onunload() {
    await this.stopServer();
  }

  async onsettingsupdate(settings, previous = {}) {
    if (Number(settings?.port) !== Number(previous?.port)) {
      await this.stopServer();
      await this.startServer();
    }
  }

  port() {
    const p = Number(this.settings?.port);
    return Number.isInteger(p) && p > 1023 && p < 65536 ? p : DEFAULT_PORT;
  }

  startServer() {
    return new Promise((resolve) => {
      const server = http.createServer((req, res) => this.handle(req, res));
      server.on('error', async (err) => {
        this.server = null;
        resolve();
        await this.setConnected(false);
        await this.lumia.showToast?.({ type: 'error', message: `Stream Board Games: port ${this.port()} is busy (${err.code}). Pick another port in the plugin settings.` });
      });
      server.listen(this.port(), '127.0.0.1', async () => {
        this.server = server;
        resolve();
        await this.setConnected(true);
      });
    });
  }

  // updateConnection lives on the Lumia API (this.lumia), not on the Plugin base class.
  async setConnected(state) {
    try { await this.lumia.updateConnection?.(state); } catch {}
  }

  stopServer() {
    const server = this.server;
    this.server = null;
    if (!server) return Promise.resolve();
    return new Promise((resolve) => server.close(() => resolve()));
  }

  handle(req, res) {
    // The overlay runs on another origin (GitHub Pages or the companion app), so answer CORS
    // preflights. The custom header can't be sent by a plain form post, so random websites
    // can't fire alerts.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-BoardGames');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    const url = (req.url ?? '').split('?')[0];
    if (req.method === 'OPTIONS') return send(res, 204);
    if (req.method === 'GET' && url === '/health') {
      return send(res, 200, { ok: true, plugin: this.manifest?.id, version: this.manifest?.version, alerts: [...this.alertKeys] });
    }
    if (req.method !== 'POST' || url !== '/alert') return send(res, 404, { error: 'not found' });
    if (req.headers['x-boardgames'] !== '1') return send(res, 403, { error: 'missing X-BoardGames header' });

    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { send(res, 413, { error: 'too large' }); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', async () => {
      if (size > MAX_BODY) return;
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(res, 400, { error: 'bad json' }); }
      const key = typeof body?.key === 'string' ? body.key : '';
      if (!/^[a-z][a-z0-9_]{0,63}$/.test(key)) return send(res, 400, { error: 'bad alert key' });
      let vars = cleanVars(body.vars);
      let fireKey = key;
      if (!this.alertKeys.has(key)) {
        // Newer overlay, older plugin: hand it to the catch-all alert instead of dropping it.
        if (!this.alertKeys.has('game_event')) return send(res, 400, { error: `unknown alert ${key}` });
        fireKey = 'game_event';
        vars = cleanVars({ ...vars, event: key, eventTitle: text(body.title) || key, eventText: text(body.text) });
      }
      try {
        await this.fire(fireKey, vars);
        send(res, 200, { ok: true, as: fireKey });
      } catch (err) {
        send(res, 500, { error: String(err?.message ?? err) });
      }
    });
  }

  async fire(key, vars) {
    const variation = vars[VARIATION_VAR[key] ?? 'game'];
    await this.lumia.triggerAlert({
      alert: key,
      dynamic: { value: variation == null ? '' : String(variation) },
      extraSettings: vars,
    });
    // A few lasting variables for overlays, chat commands and conditions.
    if (key === 'lobby_opened' || key === 'game_started') await this.lumia.setVariable('current_game', vars.gameName ?? '');
    if (key === 'game_started') await this.lumia.setVariable('current_players', vars.players ?? '');
    if (key === 'game_ended') {
      await this.lumia.setVariable('last_winner', vars.winnerName ?? '');
      await this.lumia.setVariable('last_game', vars.gameName ?? '');
      await this.lumia.setVariable('current_game', '');
    }
    if (key === 'game_stopped') await this.lumia.setVariable('current_game', '');
  }
}

// Flat key → string/number/boolean only, short values, sane names.
function cleanVars(vars) {
  const out = {};
  if (!vars || typeof vars !== 'object') return out;
  for (const [k, v] of Object.entries(vars).slice(0, 40)) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(k)) continue;
    if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string') out[k] = v.slice(0, 500);
  }
  return out;
}

const text = (v) => (typeof v === 'string' ? v.slice(0, 500) : '');

function send(res, status, body) {
  if (res.headersSent) return;
  res.statusCode = status;
  if (body === undefined) return res.end();
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

module.exports = StreamBoardGamesPlugin;
