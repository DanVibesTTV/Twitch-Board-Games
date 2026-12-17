// Sends Session alerts to Streamer.bot while another connection reads chat (the companion app's
// bridge=node, Lumia, IRC), the same way ui/lumia-plugin.js does for Lumia Stream. It connects to
// Streamer.bot's WebSocket server (default ws://127.0.0.1:8080/) only to run the action
// "BoardGames · Bridge" with op=alert, which fires the custom trigger boardgames_<key> — exactly
// what bridge=streamerbot sends (bridges/streamerbot.js sbAlertArgs). Setup: docs/STREAMERBOT.md.
//
// When Streamer.bot isn't running (or its WebSocket server is off), alerts are dropped quietly:
// after a failed connect the sink pauses and tries again later instead of failing on every alert.

import { SB_ACTIONS, sbAlertArgs, sbStrings } from '../bridges/streamerbot.js';

export const DEFAULT_SB_PORT = 8080;

export function createStreamerBotSink({ host = '127.0.0.1', port = DEFAULT_SB_PORT, endpoint = '/', WebSocketImpl = globalThis.WebSocket, now = () => Date.now(), retryMs = 30000, connectMs = 3000, log = console } = {}) {
  const url = `ws://${host}:${port}${endpoint}`;
  let ws = null;          // open socket
  let opening = null;     // promise while connecting
  let downUntil = 0;
  let warned = false;
  let warnedAction = false;
  let n = 0;

  const down = (why) => {
    downUntil = now() + retryMs;
    ws = null;
    if (!warned) { log.info?.(`[streamerbot-alerts] ${url} not reachable (${why}) — alerts paused, retrying every ${retryMs / 1000}s`); warned = true; }
  };

  const open = () => new Promise((resolve, reject) => {
    let s;
    try { s = new WebSocketImpl(url); } catch (err) { reject(err); return; }
    const timer = setTimeout(() => { try { s.close(); } catch { /* ignore */ } reject(new Error('timed out')); }, connectMs);
    s.onopen = () => { clearTimeout(timer); ws = s; if (warned) { log.info?.('[streamerbot-alerts] connected'); warned = false; } resolve(s); };
    s.onerror = () => {};
    s.onclose = () => { clearTimeout(timer); if (ws === s) ws = null; reject(new Error('closed')); };
    s.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.request === 'Hello' && m.authentication) {
        log.warn?.('[streamerbot-alerts] Streamer.bot WebSocket authentication is on — turn it off for the alerts');
        try { s.close(); } catch { /* ignore */ }
        down('authentication is on');
      } else if (m.status === 'error' && !warnedAction) {
        warnedAction = true;
        log.warn?.(`[streamerbot-alerts] Streamer.bot: ${m.error ?? 'error'} — is "${SB_ACTIONS.bridge}" imported (streamerbot/BoardGames.sb)?`);
      }
    };
  });

  const sink = async (key, vars) => {
    if (now() < downUntil) return false;
    try {
      const s = ws?.readyState === 1 ? ws : await (opening ??= open().finally(() => { opening = null; }));
      s.send(JSON.stringify({ request: 'DoAction', id: `bg-alert-${++n}`, action: { name: SB_ACTIONS.bridge }, args: sbStrings(sbAlertArgs(key, vars)) }));
      return true;
    } catch (err) {
      down(err?.message ?? 'error');
      return false;
    }
  };
  sink.url = url;
  sink.close = () => { try { ws?.close(); } catch { /* ignore */ } ws = null; };
  return sink;
}
