// The viewer's Twitch login in the phone app (for joining streams). Uses the device login through
// the session server (app/session-server.mjs → /api/login/*): the app shows a code, the viewer
// confirms it on twitch.tv/activate, and the app receives a token. Saved on the phone; refreshed
// through the session server when it runs out.

const KEY = 'boardgames.twitch.viewer';
// The desktop app keeps the login encrypted (desktop/main.js, login:get / login:set) instead of
// in the page's storage: useSecureLogin() loads it once at start, then reads come from memory.
let secure = null;
let cached = null;
const store = {
  get: () => {
    if (secure) return cached;
    try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; }
  },
  set: (v) => {
    if (secure) { cached = v ?? null; secure.set(v ? JSON.stringify(v) : null).catch?.(() => {}); return; }
    try { v ? localStorage.setItem(KEY, JSON.stringify(v)) : localStorage.removeItem(KEY); } catch { /* ignore */ }
  },
};

export async function useSecureLogin(api) {
  secure = api;
  try { const v = await api.get(); cached = v ? JSON.parse(v) : null; } catch { cached = null; }
}

// { user: { id, login, name }, access_token, refresh_token, expires_at } or null
export function savedViewer() {
  const v = store.get();
  return v?.user?.id && v.access_token ? v : null;
}

export function logOutViewer() { store.set(null); }

async function post(server, path, body) {
  const res = await fetch(`${String(server).replace(/\/+$/, '')}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status });
  return data;
}

function save(reply) {
  const v = { user: reply.user, access_token: reply.access_token, refresh_token: reply.refresh_token, expires_at: Date.now() + (reply.expires_in ?? 3600) * 1000 };
  store.set(v);
  return v;
}

// Device login. onCode({ user_code, verification_uri }) shows the code; resolves with the viewer.
// cancel() (returned via the signal object) stops polling.
export async function logInViewer(server, onCode, signal = {}) {
  const start = await post(server, '/api/login/start');
  onCode(start);
  let wait = Math.max(2, start.interval ?? 5) * 1000;
  const until = Date.now() + (start.expires_in ?? 1800) * 1000;
  while (Date.now() < until) {
    await waitOrReturn(wait);
    if (signal.cancelled) throw new Error('cancelled');
    const reply = await post(server, '/api/login/poll', { device_code: start.device_code });
    if (reply.pending) continue;
    return save(reply);
  }
  throw new Error('The code expired — try again.');
}

// Waits ms, or less when the app comes back to the screen (the viewer switched back after
// authorizing on Twitch) — then the next check happens right away.
function waitOrReturn(ms) {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); document.removeEventListener('visibilitychange', back); resolve(); };
    const back = () => { if (document.visibilityState === 'visible') setTimeout(done, 300); };
    const timer = setTimeout(done, ms);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', back);
  });
}

// The current access token, refreshed first when it is about to run out.
export async function viewerToken(server) {
  const v = savedViewer();
  if (!v) throw new Error('Log in with Twitch first.');
  if (v.expires_at - Date.now() > 5 * 60_000) return v.access_token;
  try {
    return save(await post(server, '/api/login/refresh', { refresh_token: v.refresh_token })).access_token;
  } catch (err) {
    if (err.status === 400) { logOutViewer(); throw new Error('Your Twitch login expired — log in again.'); }
    return v.access_token; // server unreachable: try the old token
  }
}
