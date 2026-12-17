// Sends Session alerts to the Stream Board Games plugin inside Lumia Stream (lumia-plugin/),
// which listens on 127.0.0.1 (default port 39250) and turns them into Lumia alerts.
//
// When the plugin isn't running, alerts are dropped quietly: after a failed send the sink
// pauses and checks /health again later instead of failing on every alert.

import { alertText } from '../core/alert-list.js';

export const DEFAULT_LUMIA_PLUGIN_PORT = 39250;

export function createLumiaPluginSink({ port = DEFAULT_LUMIA_PLUGIN_PORT, fetchImpl = globalThis.fetch, now = () => Date.now(), retryMs = 30000, log = console } = {}) {
  const base = `http://127.0.0.1:${port}`;
  let downUntil = 0;
  let warned = false;

  const down = (why) => {
    downUntil = now() + retryMs;
    if (!warned) { log.info?.(`[lumia-plugin] not reachable on port ${port} (${why}) — alerts paused, retrying every ${retryMs / 1000}s`); warned = true; }
  };

  const sink = async (key, vars) => {
    if (now() < downUntil) return false;
    try {
      const res = await fetchImpl(`${base}/alert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-BoardGames': '1' },
        // title + text let an older plugin show an alert it doesn't know yet (as game_event)
        body: JSON.stringify({ key, vars, ...alertText(key, vars) }),
      });
      if (!res.ok) { log.warn?.(`[lumia-plugin] ${key}: HTTP ${res.status}`); return false; }
      if (warned) { log.info?.('[lumia-plugin] connected'); warned = false; }
      return true;
    } catch (err) {
      down(err?.message ?? 'error');
      return false;
    }
  };
  sink.port = port;
  return sink;
}
