// Overlay entry point. Configure via URL parameters, e.g.
//   index.html?bridge=dev                              → test in a normal browser
//   index.html?bridge=irc&channel=yourname             → read-only chat, zero setup
//   index.html?bridge=lumia&token=XXXX                 → Lumia Stream
//   index.html?bridge=streamerbot&port=8080            → Streamer.bot
//   http://127.0.0.1:8765/?bridge=node                 → companion app (node app/companion.mjs)
//   index.html?bridge=local                            → play on this device with taps (the Android app's default)
// Optional: game=ludo (skip the browser), mode=duel (with game=), turn=30, lobby=45, vote=15, bots=0,
//           predictions=0, prefix=!, after=lobby (rematch instead of game select), bg=dark | bg=transparent | bg=<hex color, e.g. 102030> (background; preview=1 = dark), fps=60,
//           volume=0.8 (0–1), mute=1, stats=0 (no viewer stats), touch=1 (tap to play; on by default with bridge=local)
// Same-WiFi play (bridge=local): the Android app uses its Lan plugin; in a browser lanvia=bc lets
//           tabs of the same site play together for testing. join=<address> = this phone joined a game.
// Table mode (bridge=local): several players on one screen (hot-seat, ui/hotseat.js); a hosting
//           device can be "table only" while everyone plays on their phones.

import { createBridge } from './bridges/index.js';
import { loadRegistry } from './core/registry.js';
import { Session } from './core/session.js';
import { StatsStore } from './core/stats.js';
import { BlockList } from './core/blocklist.js';
import { SaveStore } from './core/saves.js';
import { LookStore } from './core/looks.js';
import { useCompanionStorage } from './core/storage.js';
import { Stage } from './renderer/stage.js';
import { Sfx } from './renderer/audio.js';
import { createView } from './renderer/view.js';
import { Hud, mountDevConsole } from './ui/hud.js';
import { startAppUpdates } from './ui/app-update.js';
import { LanUi, savedPlayerName } from './ui/lan-ui.js';
import { HotSeat } from './ui/hotseat.js';
import { createTransport } from './net/transport.js';
import { startDockLink } from './ui/dock-link.js';
import { startStreamHost } from './ui/stream-host.js';
import { DEFAULT_SESSION_SERVER } from './net/relay.js';
import { savedViewer } from './ui/twitch-viewer.js';
import { createLumiaPluginSink, DEFAULT_LUMIA_PLUGIN_PORT } from './ui/lumia-plugin.js';
import { createStreamerBotSink, DEFAULT_SB_PORT } from './ui/streamerbot-alerts.js';
import { showSplash, startPromo } from './ui/app-extras.js';
import { startWebApp, showInstallHint } from './ui/web-app.js';
import { Setup } from './ui/setup.js';
import { useSecureLogin } from './ui/twitch-viewer.js';

const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) ? Number(q.get(k)) : d);
const bool = (k, d) => (q.has(k) ? !['0', 'false', 'no'].includes(q.get(k)) : d);

// The Android app's copy of index.html carries <meta name="boardgames-bridge" content="local">.
const defaultBridge = document.querySelector('meta[name="boardgames-bridge"]')?.content || 'dev';
const isApp = !!globalThis.Capacitor?.isNativePlatform?.();
// The desktop app (desktop/, Electron): its preload gives the page window.boardgamesDesktop.
const desktop = globalThis.boardgamesDesktop ?? null;
// The itch.io browser demo (tools/build-itch.mjs): play alone or hot-seat only, no streams, no WiFi.
// The meta tag's content is the full version's page.
const demoMeta = document.querySelector('meta[name="boardgames-demo"]');
const isDemo = !!demoMeta;
// The app's files opened in a phone's browser (GitHub Pages /app/, e.g. Safari on an iPhone): the web app.
const isWebApp = !isApp && !desktop && !isDemo && defaultBridge === 'local';

// A random id per phone/browser, so players stay apart in same-WiFi games.
function playerId() {
  try {
    let id = localStorage.getItem('boardgames.player.id');
    if (!id) {
      id = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);
      localStorage.setItem('boardgames.player.id', id);
    }
    return id;
  } catch { return 'local-player'; }
}

// Once per app start (not again when the app reloads itself to join or leave a WiFi game).
function firstTimeThisRun(key) {
  try {
    if (sessionStorage.getItem(key)) return false;
    sessionStorage.setItem(key, '1');
  } catch { /* no storage: show it */ }
  return true;
}

async function main() {
  // Phone app: splash screen while everything loads (?splash=1 shows it in a browser).
  if (isWebApp) startWebApp();
  if (desktop) {
    document.body.classList.add('desktop');
    await useSecureLogin(desktop.login); // the viewer's Twitch login, encrypted by the app
  }
  const splash = ((isApp || isWebApp || desktop || isDemo) && firstTimeThisRun('boardgames.splash')) || bool('splash', false) ? showSplash() : null;
  const bridgeKind = q.get('bridge') ?? defaultBridge;
  const local = bridgeKind === 'local';
  const touch = bool('touch', local);
  if (touch) document.body.classList.add('touch');
  applyBackground(q.get('bg') ?? (bridgeKind === 'dev' || local || bool('preview', false) ? 'dark' : 'transparent'));

  // Phone app and web app: streams to join go through the session server (net/relay.js).
  // ?sessionserver= for testing; the overlay with ?bridge=local only gets it when given.
  const sessionServer = local && !isDemo
    ? (q.get('sessionserver') ?? document.querySelector('meta[name="boardgames-session-server"]')?.content ?? (isApp || isWebApp || desktop ? DEFAULT_SESSION_SERVER : null))
    : null;
  // Joined to a stream: this phone plays as the viewer's Twitch account.
  const streamName = sessionServer ? q.get('stream') : null;
  const viewer = streamName ? savedViewer() : null;

  const bridge = createBridge(bridgeKind, {
    channel: q.get('channel'),
    token: q.get('token'),
    host: q.get('host') ?? undefined,
    port: q.has('port') ? Number(q.get('port')) : undefined,
    secure: bool('secure', false),
    playerName: viewer?.user.name ?? q.get('name') ?? (local ? savedPlayerName() : null),
    playerId: viewer?.user.id ?? (local ? (q.get('player') ?? playerId()) : undefined), // ?player= for testing several tabs
  });

  // With the companion app, stats and trivia settings live in a file on the PC.
  if (bridgeKind === 'node') {
    try { await useCompanionStorage(); } catch (err) { console.warn('[storage] companion storage unavailable, using the browser', err); }
  }

  const registry = await loadRegistry();
  // Touch layout: the stage ends where the side panel starts (see hud.css), so no sideways board shift.
  const stage = new Stage(document.getElementById('stage'), { fpsCap: num('fps', 60), panelOffsets: !touch });
  stage.sfx = new Sfx({ volume: num('volume', 0.8), muted: bool('mute', false) });
  stage.sfx.loadOverrides();
  // ⚙️ Setup on the game select screen: display (desktop app), sound, updates. Not in OBS.
  const setup = touch && (isApp || isWebApp || desktop || isDemo)
    ? new Setup({ sfx: stage.sfx, desktop, note: isDemo ? demoNote(demoMeta.content) : '' })
    : null;
  await setup?.init();
  const config = {
    prefix: q.get('prefix') ?? '!',
    // Playing alone on a phone: more time per move, and no bot taking over the seat.
    turnSeconds: num('turn', local ? 90 : 30),
    ...(local ? { afkLimit: Infinity } : {}),
    lobbySeconds: num('lobby', 45),
    voteSeconds: num('vote', 15),
    fillBots: bool('bots', true),
    predictions: bool('predictions', !local),
    afterGame: q.get('after') ?? 'menu',
    // Mature cards (S.H.I.T.): only with ?adult=1 (companion panel: "Allow adult content"), else family-friendly.
    content: bool('adult', false) ? 'adult' : 'sfw',
  };
  const stats = bool('stats', true) ? new StatsStore() : null;
  const blocks = new BlockList(); // saved like the stats (browser, or the companion app's file)
  const saves = new SaveStore();  // saved games (!bg save / !bg resume), stored the same way
  const looks = new LookStore();  // each game's look on this screen (!bg look, dock, phone button)
  // Same-WiFi play: the app's Lan plugin, or BroadcastChannel between browser tabs (?lanvia=bc).
  const transport = local && !isDemo ? createTransport(q.get('lanvia') ?? (isApp ? 'native' : 'none')) : null;
  const joinAddress = transport ? q.get('join') : null;
  const appVersion = await fetch('./version.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((v) => v?.version ?? null).catch(() => null);
  const session = new Session({ bridge, registry, view: createView(stage), config, stats, blocks, saves, looks, follower: !!joinAddress || !!streamName });

  // Game alerts for the Lumia Stream plugin (lumia-plugin/): on by default with the Lumia bridge,
  // ?lumiaalerts=1 adds it to any other connection (companion app, Streamer.bot).
  if (!local && bool('lumiaalerts', bridgeKind === 'lumia')) {
    session.alertSinks.push(createLumiaPluginSink({ port: num('lumiaport', DEFAULT_LUMIA_PLUGIN_PORT) }));
  }
  // ?sbalerts=1: the same alerts to Streamer.bot (its custom triggers) while another connection
  // reads chat, e.g. the companion app (?sbport= if its WebSocket server isn't on 8080).
  // With bridge=streamerbot they already go over that connection.
  if (!local && bridgeKind !== 'streamerbot' && bool('sbalerts', false)) {
    session.alertSinks.push(createStreamerBotSink({ host: q.get('sbhost') ?? '127.0.0.1', port: num('sbport', DEFAULT_SB_PORT) }));
  }

  // Table mode: how many play on this screen (not on a phone that joined someone else's table).
  // (Not in the itch.io demo: one player against bots.)
  const hotSeat = local && !isDemo && bridge.setSeatsHere && !joinAddress && !streamName ? new HotSeat({ bridge, session }) : null;

  // Header line: "on this device · v0.13.0 · hosting · 2 joined"
  const status = { version: null, lan: null };
  const showStatus = () => local && bridge.status('connected', [status.lan ?? 'on this device', status.version && `v${status.version}`].filter(Boolean).join(' · '));
  const lanUi = transport || sessionServer
    ? new LanUi({ session, bridge, transport, appVersion, joinAddress, streamName, sessionServer,
      updateUrl: document.querySelector('meta[name="boardgames-update-url"]')?.content,
      setStatus: (t) => { status.lan = t; showStatus(); } })
    : null;

  // A joined phone's taps go to the host; otherwise straight into this phone's Session — as
  // whoever's turn it is when several people share this screen.
  const turnHolder = () => {
    const d = session.phase === 'playing' ? session.decision : null;
    // Simultaneous decisions: the player on this screen who is answering right now.
    const g = d?.parallel ? session.ownSeat : d?.seat;
    const occ = d && g != null ? session.seats[session.activeSeatIdx?.[g]]?.occupant : null;
    return occ?.type === 'human' && bridge.isLocal?.(occ.user) ? occ.user : null;
  };
  const send = (text) => (lanUi?.joined ? lanUi.send(text) : bridge.send ? bridge.send(text, turnHolder()) : bridge.inject?.(text));
  const hud = new Hud(document.getElementById('hud'), {
    session, bridge, registry, prefix: config.prefix,
    touch: touch ? {
      send,
      ...(hotSeat ? {
        play: () => hotSeat.play(config.prefix),
        setSeatsHere: (n) => hotSeat.set(n),
        editNames: () => hotSeat.editNames(() => hud.refresh()),
      } : {}),
    } : null,
    lan: lanUi,
    setup,
  });
  lanUi?.attach(hud);
  // Tapping a piece on the board = the same "!n" as tapping the option in the side panel.
  // The Session ignores it when it isn't this player's turn.
  if (touch) stage.enableTap((option) => send(`${config.prefix}${option + 1}`));
  // Games with typed answers (Glyph Hunt: a word swiped on the grid) send text like chat would.
  if (touch) stage.sendText = (text) => send(String(text));
  // Team modes: the team of this screen's player (Hexagram shows that team's board and keyboard).
  stage.myTeam = () => session.teamOf?.(bridge.user?.id)?.g ?? null;
  if (bridgeKind === 'dev') mountDevConsole(document.body, bridge);
  // Companion app: the streamer dock (OBS custom browser dock) gets its own private snapshot.
  if (bridge.pushDock) startDockLink({ session, bridge });
  // Companion app: viewers' phones join through the session server ("Phone players" in the panel).
  if (bridge.setPhones) startStreamHost({ session, bridge, hud, appVersion: () => bridge.version });

  // After the companion app installed an update, reload into the new version once
  // nothing is being played (right away on the game select screen).
  bridge.on('appUpdated', () => {
    const reload = () => location.reload();
    if (session.phase === 'menu') reload();
    else session.on('phase', (p) => p === 'menu' && reload());
  });

  await bridge.connect();
  showStatus();
  if (q.get('game') && !joinAddress && !streamName) session.openLobby(q.get('game'), q.get('mode') || null);

  // Android app only: over-the-air updates of the game files (does nothing in a browser).
  if (local) {
    startAppUpdates({
      session,
      updateUrl: document.querySelector('meta[name="boardgames-update-url"]')?.content,
      say: (text) => session.emit('toast', text),
      onVersion: (v) => { status.version = v; showStatus(); },
    });
  }

  // handy for debugging from the browser console
  Object.assign(window, { session, bridge, stage });

  // Phone app and web app: a small self-promo pop-up on the game select screen, once per app start
  // (?promo=1 shows it in a browser). Not on a phone that joined someone else's game. The web app
  // in Safari shows how to add it to the home screen instead.
  splash?.done();
  // (Not when the stream's short link opened the Join a stream dialog: nothing on top of it.)
  const fresh = (isApp || isWebApp || desktop || isDemo) && !joinAddress && !streamName && !q.has('streamer') && firstTimeThisRun('boardgames.promo');
  const hinted = fresh && isWebApp && await (splash?.closed ?? Promise.resolve()).then(() => showInstallHint());
  const promo = (fresh && !hinted) || bool('promo', false);
  if (promo) (splash?.closed ?? Promise.resolve()).then(() => startPromo(session));
}

// The demo's line next to ⚙️ Setup: what the full version adds, with a link to it.
function demoNote(url) {
  const safe = /^https:\/\//.test(url ?? '') ? url.replace(/"/g, '&quot;') : null;
  return `<span class="demo-note">Demo: play against bots. The full version adds <b>playing on a streamer's table</b>, friends on the same screen and WiFi games${safe ? ` · <a href="${safe}" target="_blank" rel="noopener">get it here</a>` : ''}.</span>`;
}

// Transparent for OBS by default; "dark" is the soft dark gradient, a hex colour gives a solid background.
function applyBackground(bg) {
  const value = String(bg).trim().replace(/^#/, '');
  if (value === 'dark' || value === '1') document.body.classList.add('preview');
  else if (/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(value)) document.body.style.background = `#${value}`;
}

main().catch((err) => {
  console.error(err);
  document.querySelector('.app-splash')?.remove();
  document.body.insertAdjacentHTML('beforeend',
    `<div class="fatal card">Board games overlay failed to start:<br><code>${String(err.message ?? err)}</code></div>`);
});
