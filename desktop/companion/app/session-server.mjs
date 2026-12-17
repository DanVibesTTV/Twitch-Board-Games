// Stream Board Games session server: lets viewers play a streamer's game from the phone app.
//
//   node app/session-server.mjs [--port 8790] [--host 127.0.0.1]
//   StreamBoardGames.exe --session-server [--port 8790]
//
// It runs somewhere the internet can reach (DanVibes: a mini PC behind a Cloudflare Tunnel,
// https://games.danvibes.net — see docs/SESSION_SERVER.md) and only passes messages along:
//
//   streamer's overlay ──host socket──▶  session server  ◀──player sockets── viewers' phones
//
// The game itself runs in the streamer's overlay (the same LanHost code as same-WiFi play,
// net/lan.js). This server checks everybody's Twitch login, so the overlay knows exactly who
// each phone belongs to, and never looks inside the messages.
//
// HTTP (JSON):
//   GET  /health                         { ok, version, sessions, players }
//   POST /api/sessions                   Authorization: OAuth <streamer token> → { session, name, key }
//                                        (one session per streamer, named by their login; a new
//                                        call replaces the key and disconnects the old host)
//   GET  /api/sessions/<login>           { open, live, name, players }   (for the app's join screen)
//   GET  /play/<login>                   → 302 to the web app (GitHub Pages /app/) with that streamer filled in
//   POST /api/login/start                → { user_code, verification_uri, device_code, interval, expires_in }
//   POST /api/login/poll  {device_code}  → { pending } | { access_token, refresh_token, expires_in, user }
//   POST /api/login/refresh {refresh_token} → same as poll
//   (/api/login/* do the Twitch device login for the app — browsers can't call id.twitch.tv directly.)
//
// WebSockets:
//   /ws/host?session=<login>&key=<key>   the overlay. Server → host: ready {session, name},
//       join {peer, user}, msg {peer, data}, leave {peer}. Host → server: send {peer, data}, kick {peer, reason}.
//   /ws/play?session=<login>             a phone. First message { t: 'auth', token }; then
//       server → phone: auth-ok {user, name, live} | auth-fail {reason}, host-gone, host-back,
//       and after that every other message is the host's own text, passed through unchanged.
//       Phone → server: any text, passed to the host as msg. The phone's first message after
//       auth (its "hello") is kept and replayed to a host that reconnects.
//   /ws/ext                              the Twitch extension (docs/TWITCH_EXTENSION.md). First message
//       { t: 'auth', jwt, helixToken }: the token Twitch gives every extension viewer, signed with
//       the extension secret. Its channel_id picks the session; its user_id (only after the viewer
//       shared their identity) makes them a player like a phone. Without a user_id the viewer can
//       only watch (the host sees user.watcher and ignores their commands). Then like /ws/play.
//
// Load tracking: GET /stats → current numbers, peaks and one sample per minute for the last 24 h
// (sessions with a connected overlay, phones, extension viewers, messages, CPU and memory of this
// process). No names, nothing stored on disk.

import { createServer } from 'node:http';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { cpus } from 'node:os';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { acceptWebSocket } from './ws.mjs';
import { createCodeRelay } from './code-relay.mjs';

const ID = 'https://id.twitch.tv/oauth2';
const HELIX = 'https://api.twitch.tv/helix';
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const defaultClientId = JSON.parse(readFileSync(new URL('./twitch-app.json', import.meta.url), 'utf8')).clientId;

// Checks a Twitch extension JWT (HS256, signed with the base64 extension secret) and returns its
// payload, or null. https://dev.twitch.tv/docs/extensions/reference/#jwt-schema
export function verifyExtensionJwt(token, secretBase64, nowMs = Date.now()) {
  if (typeof token !== 'string' || token.length > 4096 || !secretBase64) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let header, payload;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch { return null; }
  if (header?.alg !== 'HS256') return null;
  const want = createHmac('sha256', Buffer.from(secretBase64, 'base64')).update(`${parts[0]}.${parts[1]}`).digest();
  const got = Buffer.from(parts[2], 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  if (typeof payload?.exp !== 'number' || payload.exp * 1000 <= nowMs) return null;
  if (!payload.channel_id || !payload.opaque_user_id) return null;
  if (!['viewer', 'broadcaster', 'moderator'].includes(payload.role)) return null;
  return payload;
}

const LIMITS = {
  playersPerSession: 100,
  messageBytes: 64 * 1024,
  messagesPerSecond: 20,        // per phone
  authMs: 15000,                // a phone must log in this fast
  idleSessionMs: 6 * 3600_000,  // forget sessions whose host is gone this long and nobody waits
};

// The web app viewers open from /play/<login>: the app's files on GitHub Pages.
export const DEFAULT_WEB_APP = 'https://danvibesttv.github.io/Twitch-Board-Games/app/';

export async function startSessionServer({
  port = 8790, host = '127.0.0.1', clientId = defaultClientId,
  extSecret = process.env.BOARDGAMES_EXT_SECRET ?? null,        // Twitch extension secret (base64)
  extClientId = process.env.BOARDGAMES_EXT_CLIENT_ID ?? null,   // the extension's client id
  fetch: fetchFn = globalThis.fetch, log = console, now = () => Date.now(),
  webApp = process.env.BOARDGAMES_WEB_APP ?? DEFAULT_WEB_APP,  // where /play/<login> sends phones
} = {}) {
  const sessions = new Map(); // login → session
  const channels = new Map(); // Twitch channel (user) id → login, for the extension
  const extNames = new Map(); // user id → { name, login, until }
  const tokenCache = new Map(); // sha256(token) → { user, until }
  let viewerScopes = ''; // Twitch may insist on a scope; then we fall back to a read-only one (see loginStart)
  let nextPeer = 1;

  // ---------- Twitch ----------

  async function whoIs(token) {
    if (typeof token !== 'string' || token.length < 10 || token.length > 200) return null;
    const hash = createHash('sha256').update(token).digest('hex');
    const hit = tokenCache.get(hash);
    if (hit && hit.until > now()) return hit.user;
    const res = await fetchFn(`${ID}/validate`, { headers: { Authorization: `OAuth ${token}` } });
    if (!res.ok) return null;
    const v = await res.json();
    if (!v.user_id || !v.login) return null;
    let name = v.login;
    try {
      const r = await fetchFn(`${HELIX}/users?id=${encodeURIComponent(v.user_id)}`, { headers: { Authorization: `Bearer ${token}`, 'Client-Id': v.client_id } });
      if (r.ok) name = (await r.json()).data?.[0]?.display_name || name;
    } catch { /* the login will do */ }
    const user = { id: String(v.user_id), login: String(v.login).toLowerCase(), name: String(name).slice(0, 25) };
    tokenCache.set(hash, { user, until: now() + Math.min(10 * 60_000, (v.expires_in ?? 600) * 1000) });
    if (tokenCache.size > 5000) for (const [k, e] of tokenCache) if (e.until <= now()) tokenCache.delete(k);
    return user;
  }

  // Display name of an extension viewer who shared their identity, using the viewer's own
  // extension Helix token (Authorization: Extension …). Falls back to "Viewer".
  async function extUser(userId, helixToken) {
    const hit = extNames.get(userId);
    if (hit && hit.until > now()) return hit;
    let name = null, login = null;
    if (helixToken && extClientId) {
      try {
        const r = await fetchFn(`${HELIX}/users?id=${encodeURIComponent(userId)}`, { headers: { Authorization: `Extension ${helixToken}`, 'Client-Id': extClientId } });
        if (r.ok) { const u = (await r.json()).data?.[0]; name = u?.display_name ?? null; login = u?.login ?? null; }
      } catch { /* name stays unknown */ }
    }
    const entry = { name: String(name ?? 'Viewer').slice(0, 25), login: String(login ?? `viewer${userId}`).toLowerCase().slice(0, 25), until: now() + (name ? 10 * 60_000 : 30_000) };
    extNames.set(userId, entry);
    if (extNames.size > 5000) for (const [k, e] of extNames) if (e.until <= now()) extNames.delete(k);
    return entry;
  }

  const form = (o) => new URLSearchParams(o);

  async function loginStart() {
    let res = await fetchFn(`${ID}/device`, { method: 'POST', body: form({ client_id: clientId, scopes: viewerScopes }) });
    if (!res.ok && viewerScopes === '') {
      viewerScopes = 'chat:read';
      res = await fetchFn(`${ID}/device`, { method: 'POST', body: form({ client_id: clientId, scopes: viewerScopes }) });
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw httpError(502, body.message || 'Twitch login is unavailable');
    return {
      device_code: body.device_code, user_code: body.user_code,
      verification_uri: body.verification_uri, interval: body.interval ?? 5, expires_in: body.expires_in ?? 1800,
    };
  }

  async function tokenReply(res) {
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (body.message === 'authorization_pending' || body.message === 'slow_down') return { pending: true };
      throw httpError(400, body.message || 'login failed');
    }
    const user = await whoIs(body.access_token);
    if (!user) throw httpError(502, 'Twitch did not accept the new login');
    return { access_token: body.access_token, refresh_token: body.refresh_token, expires_in: body.expires_in, user };
  }

  async function loginPoll(deviceCode) {
    if (typeof deviceCode !== 'string' || !deviceCode) throw httpError(400, 'device_code missing');
    return tokenReply(await fetchFn(`${ID}/token`, {
      method: 'POST',
      body: form({ client_id: clientId, scopes: viewerScopes, device_code: deviceCode, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }),
    }));
  }

  async function loginRefresh(refreshToken) {
    if (typeof refreshToken !== 'string' || !refreshToken) throw httpError(400, 'refresh_token missing');
    return tokenReply(await fetchFn(`${ID}/token`, { method: 'POST', body: form({ client_id: clientId, grant_type: 'refresh_token', refresh_token: refreshToken }) }));
  }

  // ---------- sessions ----------

  function sessionFor(user) {
    let s = sessions.get(user.login);
    if (!s) {
      s = { login: user.login, name: user.name, key: null, host: null, hostGoneAt: now(), players: new Map() };
      sessions.set(user.login, s);
    }
    s.name = user.name;
    return s;
  }

  const toHost = (s, msg) => { if (s.host) { stats.msgsOut++; s.host.send(JSON.stringify(msg)); } };
  const toPlayers = (s, msg) => { const t = JSON.stringify(msg); for (const p of s.players.values()) { stats.msgsOut++; p.ws.send(t); } };

  function attachHost(s, ws) {
    if (s.host) s.host.close(4000, 'another overlay took over');
    s.host = ws;
    toHost(s, { t: 'ready', session: s.login, name: s.name });
    // Phones that were already waiting (or stayed through an overlay reload): introduce them again.
    for (const [peer, p] of s.players) {
      toHost(s, { t: 'join', peer, user: p.user });
      if (p.hello) toHost(s, { t: 'msg', peer, data: p.hello });
    }
    toPlayers(s, { t: 'host-back' });
    ws.on('message', (text) => {
      let m;
      try { m = JSON.parse(text); } catch { return; }
      const p = s.players.get(m.peer);
      if (!p) return;
      stats.msgsIn++;
      if (m.t === 'send' && typeof m.data === 'string') { stats.msgsOut++; p.ws.send(m.data); }
      else if (m.t === 'kick') p.ws.close(4003, String(m.reason ?? 'removed by the streamer').slice(0, 100));
    });
    ws.on('close', () => {
      if (s.host !== ws) return;
      s.host = null;
      s.hostGoneAt = now();
      toPlayers(s, { t: 'host-gone' });
    });
  }

  // A phone (/ws/play) or the extension (/ws/ext). authenticate(firstMessage) → { s, user } or
  // { fail, code }. user.watcher: may receive everything but only its hello reaches the host.
  function attachClient(ws, prefix, authenticate) {
    sockets.add(ws);
    ws.on('close', () => sockets.delete(ws));
    let peer = null;
    let user = null;
    let s = null;
    let rate = { start: now(), count: 0 };
    const authTimer = setTimeout(() => ws.close(4001, 'log in first'), LIMITS.authMs);
    authTimer.unref?.();

    ws.on('message', async (text) => {
      stats.msgsIn++;
      if (!user) {
        if (peer === 'checking') return;
        let m;
        try { m = JSON.parse(text); } catch { return ws.close(4001, 'log in first'); }
        if (m.t !== 'auth') return ws.close(4001, 'log in first');
        peer = 'checking';
        let r = null;
        try { r = await authenticate(m); } catch (err) { log.warn?.(`[session] login check failed: ${err.message}`); }
        clearTimeout(authTimer);
        if (!ws.open) return;
        if (!r || r.fail) { ws.send(JSON.stringify({ t: 'auth-fail', reason: r?.fail ?? 'Login failed — try again.' })); return ws.close(r?.code ?? 4001, 'login failed'); }
        if (r.s.players.size >= LIMITS.playersPerSession) { ws.send(JSON.stringify({ t: 'auth-fail', reason: 'This stream is full.' })); return ws.close(4004, 'full'); }
        // Same account on a second device: the newer connection wins (watchers have no account).
        if (!r.user.watcher) for (const p of r.s.players.values()) if (p.user.id === r.user.id) p.ws.close(4002, 'You joined from another device.');
        s = r.s;
        user = r.user;
        peer = `${prefix}${nextPeer++}`;
        s.players.set(peer, { ws, user, hello: null });
        ws.send(JSON.stringify({ t: 'auth-ok', user, name: s.name, live: !!s.host }));
        toHost(s, { t: 'join', peer, user });
        return;
      }
      // Simple flood guard per connection.
      if (now() - rate.start > 1000) rate = { start: now(), count: 0 };
      if (++rate.count > LIMITS.messagesPerSecond) return ws.close(4005, 'too many messages');
      const p = s.players.get(peer);
      if (!p) return;
      if (p.hello && user.watcher) return; // watchers: hello only
      if (!p.hello) p.hello = text;
      toHost(s, { t: 'msg', peer, data: text });
    });
    ws.on('close', () => {
      clearTimeout(authTimer);
      if (!user || s.players.get(peer)?.ws !== ws) return;
      s.players.delete(peer);
      toHost(s, { t: 'leave', peer });
    });
  }

  const attachPlayer = (s, ws) => attachClient(ws, 'p', async (m) => {
    const who = await whoIs(m.token);
    return who ? { s, user: who } : { fail: 'Your Twitch login expired — log in again.' };
  });

  const attachExt = (ws) => attachClient(ws, 'x', async (m) => {
    const jwt = verifyExtensionJwt(m.jwt, extSecret, now());
    if (!jwt) return { fail: 'The extension could not be verified — reload the page.' };
    const s = sessions.get(channels.get(String(jwt.channel_id)) ?? '');
    if (!s?.key) return { fail: "This channel isn't running Stream Board Games right now.", code: 4404 };
    if (!jwt.user_id) return { s, user: { id: `opaque:${jwt.opaque_user_id}`, login: '', name: 'Viewer', ext: true, watcher: true } };
    const u = await extUser(String(jwt.user_id), typeof m.helixToken === 'string' ? m.helixToken : null);
    return { s, user: { id: String(jwt.user_id), login: u.login, name: u.name, ext: true } };
  });

  // ---------- load tracking (GET /stats) ----------

  const stats = { msgsIn: 0, msgsOut: 0, samples: [], peak: { sessions: 0, phones: 0, ext: 0 } };
  let lastCpu = process.cpuUsage();
  let lastAt = now();
  function snapshot() {
    let live = 0, phones = 0, ext = 0, watchers = 0;
    for (const x of sessions.values()) {
      if (x.host) live++;
      for (const p of x.players.values()) {
        if (p.user.watcher) watchers++;
        else if (p.user.ext) ext++;
        else phones++;
      }
    }
    return { live, phones, ext, watchers };
  }
  function sample() {
    const t = now();
    const cpu = process.cpuUsage(lastCpu);
    const secs = Math.max(1, (t - lastAt) / 1000);
    lastCpu = process.cpuUsage();
    lastAt = t;
    const c = snapshot();
    const row = {
      t: new Date(t).toISOString(), ...c,
      msgsInPerSec: +(stats.msgsIn / secs).toFixed(2), msgsOutPerSec: +(stats.msgsOut / secs).toFixed(2),
      cpuPct: +(((cpu.user + cpu.system) / 1e6 / secs) * 100).toFixed(2), // % of one core
      rssMB: Math.round(process.memoryUsage().rss / 1048576),
    };
    stats.msgsIn = 0;
    stats.msgsOut = 0;
    stats.samples.push(row);
    if (stats.samples.length > 1440) stats.samples.shift();
    stats.peak.sessions = Math.max(stats.peak.sessions, c.live);
    stats.peak.phones = Math.max(stats.peak.phones, c.phones);
    stats.peak.ext = Math.max(stats.peak.ext, c.ext + c.watchers);
    if (c.live && new Date(t).getMinutes() % 5 === 0) {
      log.log?.(`[stats] ${c.live} live session(s), ${c.phones} phone(s), ${c.ext} extension player(s), ${c.watchers} watcher(s), ${row.msgsInPerSec}/${row.msgsOutPerSec} msg/s in/out, CPU ${row.cpuPct}% of a core, ${row.rssMB} MB`);
    }
    return row;
  }
  // Rough capacity hints from the samples with something going on: CPU per live session and per player.
  function summary() {
    const busy = stats.samples.filter((r) => r.live > 0);
    if (!busy.length) return null;
    const avg = (f) => busy.reduce((n, r) => n + f(r), 0) / busy.length;
    const players = (r) => r.phones + r.ext + r.watchers;
    return {
      busyMinutes: busy.length,
      avgCpuPct: +avg((r) => r.cpuPct).toFixed(2),
      cpuPctPerSession: +avg((r) => r.cpuPct / r.live).toFixed(3),
      cpuPctPerConnection: +avg((r) => (players(r) ? r.cpuPct / players(r) : 0)).toFixed(3),
      cores: cpus().length,
    };
  }
  const sockets = new Set(); // every phone/extension socket, seated or not, so close() can end them
  const sampler = setInterval(sample, 60_000);
  sampler.unref?.();

  const sweep = setInterval(() => {
    for (const [login, s] of sessions) {
      if (!s.host && !s.players.size && now() - s.hostGoneAt > LIMITS.idleSessionMs) sessions.delete(login);
    }
  }, 60_000);
  sweep.unref?.();

  // ---------- HTTP ----------

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const path = url.pathname;
    // The phone app runs in a WebView on its own origin, so the public endpoints allow any origin.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    try {
      if (req.method === 'GET' && (path === '/' || path === '/health')) {
        const players = [...sessions.values()].reduce((n, s) => n + s.players.size, 0);
        if (path === '/') return text(res, 200, `Stream Board Games session server v${pkg.version} — ${sessions.size} session(s), ${players} phone(s) connected.\n`);
        return json(res, 200, { ok: true, version: pkg.version, sessions: sessions.size, players, extension: !!extSecret });
      }
      if (req.method === 'GET' && path === '/stats') {
        return json(res, 200, { version: pkg.version, now: { ...snapshot(), cores: cpus().length }, peak: stats.peak, summary: summary(), samples: stats.samples });
      }
      // Short address for the stream (the overlay shows it): opens the web app on the phone with
      // the streamer filled in. Works on iPhones (no app needed) and Android phones alike.
      const play = /^\/play(?:\/([a-z0-9_]{1,25}))?\/?$/i.exec(path);
      if (req.method === 'GET' && play) {
        const to = new URL(webApp);
        if (play[1]) to.searchParams.set('streamer', play[1].toLowerCase());
        res.writeHead(302, { Location: to.href, 'Cache-Control': 'no-store' });
        return res.end();
      }
      const info = /^\/api\/sessions\/([a-z0-9_]{1,25})$/i.exec(path);
      if (req.method === 'GET' && info) {
        const s = sessions.get(info[1].toLowerCase());
        return json(res, 200, { open: !!s?.key, live: !!s?.host, name: s?.name ?? null, players: s?.players.size ?? 0 });
      }
      if (req.method !== 'POST') return json(res, 404, { error: 'not found' });
      const body = await readBody(req);
      if (path === '/api/sessions') {
        const token = /^OAuth (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
        const user = token ? await whoIs(token) : null;
        if (!user) return json(res, 401, { error: 'Twitch login not accepted' });
        const s = sessionFor(user);
        s.channelId = user.id;
        channels.set(user.id, s.login);
        s.key = randomBytes(24).toString('hex');
        if (s.host) s.host.close(4000, 'session restarted');
        log.log?.(`[session] ${user.login} opened their session`);
        return json(res, 200, { session: s.login, name: s.name, key: s.key });
      }
      if (path === '/api/login/start') return json(res, 200, await loginStart());
      if (path === '/api/login/poll') return json(res, 200, await loginPoll(body.device_code));
      if (path === '/api/login/refresh') return json(res, 200, await loginRefresh(body.refresh_token));
      return json(res, 404, { error: 'not found' });
    } catch (err) {
      if (!res.headersSent) json(res, err.status ?? 500, { error: err.status ? err.message : 'server error' });
      if (!err.status) log.error?.('[session] request failed', err);
    }
  });

  // Megacity Tycoon (standalone PC game) online games: invite codes and message passing between
  // a host's PC and the friends who joined it (app/code-relay.mjs). No Twitch login needed.
  const rooms = createCodeRelay();

  server.on('upgrade', (req, socket, head) => {
    if (rooms.handleUpgrade(req, socket, head)) return;
    const url = new URL(req.url, 'http://x');
    const login = String(url.searchParams.get('session') ?? '').toLowerCase();
    const s = sessions.get(login);
    const reject = (status) => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
    if (url.pathname === '/ws/host') {
      if (!s?.key || url.searchParams.get('key') !== s.key) return reject('403 Forbidden');
      const ws = acceptWebSocket(req, socket, head, { maxBytes: 1024 * 1024 });
      if (ws) attachHost(s, ws);
    } else if (url.pathname === '/ws/play') {
      // Only streamers who opened a session (companion app → Phone players). Phones may still
      // connect while the overlay itself is reloading.
      if (!s?.key) return reject('404 Not Found');
      const ws = acceptWebSocket(req, socket, head, { maxBytes: LIMITS.messageBytes });
      if (ws) attachPlayer(s, ws);
    } else if (url.pathname === '/ws/ext') {
      if (!extSecret) return reject('503 Service Unavailable');
      const ws = acceptWebSocket(req, socket, head, { maxBytes: LIMITS.messageBytes });
      if (ws) attachExt(ws);
    } else reject('404 Not Found');
  });

  await new Promise((ok, fail) => { server.once('error', fail); server.listen(port, host, ok); });
  const address = server.address();
  return {
    server, sessions, port: address.port, sample,
    close: () => new Promise((ok) => {
      clearInterval(sweep);
      clearInterval(sampler);
      rooms.close();
      for (const s of sessions.values()) { s.host?.close(1001, 'server stopping'); for (const p of s.players.values()) p.ws.close(1001, 'server stopping'); }
      for (const ws of sockets) ws.close(1001, 'server stopping');
      server.close(() => ok());
      server.closeAllConnections?.();
    }),
  };
}

function httpError(status, message) { return Object.assign(new Error(message), { status }); }

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

function text(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(value);
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > 16 * 1024) throw httpError(413, 'too big');
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw httpError(400, 'bad JSON'); }
}

export async function runSessionServerCli(args = process.argv.slice(2)) {
  const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
  const port = Number(opt('--port', process.env.PORT ?? 8790));
  const host = opt('--host', '127.0.0.1');
  try {
    const app = await startSessionServer({
      port, host, clientId: opt('--client-id', defaultClientId),
      extClientId: opt('--ext-client-id', process.env.BOARDGAMES_EXT_CLIENT_ID ?? null),
      // The secret only from the environment, never on the command line (it would show in task lists).
      extSecret: process.env.BOARDGAMES_EXT_SECRET ?? null,
    });
    console.log(`\n  Stream Board Games session server v${pkg.version}`);
    console.log(`  Listening on http://${host}:${app.port}  (point the Cloudflare Tunnel at this address)`);
    console.log(`  Twitch extension: ${process.env.BOARDGAMES_EXT_SECRET ? 'on' : 'off (set BOARDGAMES_EXT_SECRET and BOARDGAMES_EXT_CLIENT_ID)'} · load stats at /stats\n`);
    const stop = () => app.close().then(() => process.exit(0));
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  } catch (err) {
    console.error(`\n[session] could not start: ${err.code === 'EADDRINUSE' ? `port ${port} is already in use` : err.message}\n`);
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) runSessionServerCli();
