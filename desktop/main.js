// Stream Board Games desktop app (Electron main process): the game window for players and
// viewers — play alone or hot-seat with bots, or join a streamer's table (Join a stream) — and
// Streamer mode: the companion server (app/server.mjs, copied to desktop/companion/) runs inside
// the app, at the same address as StreamBoardGames.exe, with the same data folder.
//
// The window shows the same files as the Android app and the web app (mobile/build-www.mjs, copied
// to desktop/game/ by prepare.mjs) from app://game/, with the local bridge. The page talks to this
// process only through preload.cjs (window.boardgamesDesktop).
//
// Taken from Megacity Tycoon - Standalone (desktop/main.js): window modes, resolution, settings.json.
//
// Run from source: cd desktop && npm install && npm start

import { app, BrowserWindow, ipcMain, Menu, net, protocol, safeStorage, screen, shell } from 'electron';
import { readFileSync, writeFileSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sanitizeSettings, effectiveResolution, resolutionsFor, zoomFor } from './display.js';
import { initUpdater, updateInfo, checkForUpdates, downloadUpdate, installUpdate } from './updater.js';

const here = dirname(fileURLToPath(import.meta.url));
const gameRoot = normalize(join(here, 'game'));
const isMac = process.platform === 'darwin';
const ENTRY = 'app://game/index.html';

// ES modules, the import map and fetch() need a real origin, not file://.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

// One fixed data folder (%APPDATA%\stream-board-games on Windows) for settings.json and the
// viewer's Twitch login, whichever way the app was installed. Updates and reinstalls keep it.
app.setPath('userData', join(app.getPath('appData'), 'stream-board-games'));

if (!app.requestSingleInstanceLock()) app.quit();

// ── files in the data folder ──

const dataFile = (name) => join(app.getPath('userData'), name);

function readJson(name) {
  try { return JSON.parse(readFileSync(dataFile(name), 'utf8')); } catch { return null; }
}

function writeJson(name, value) {
  try {
    mkdirSync(app.getPath('userData'), { recursive: true });
    const tmp = `${dataFile(name)}.tmp`;
    writeFileSync(tmp, JSON.stringify(value, null, 2));
    renameSync(tmp, dataFile(name)); // never a half-written file
  } catch (err) {
    console.error(`Could not save ${name}:`, err.message);
  }
}

// ── viewer's Twitch login (Join a stream), encrypted with the system's key store ──
// Windows DPAPI, macOS Keychain, Linux keyring. Without real encryption (Linux without a keyring)
// the login is kept for this run only, never written in plain text.

const LOGIN_FILE = 'viewer-login.json';
let loginInMemory = null;
const canEncrypt = () => safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend?.() !== 'basic_text');

function getViewerLogin() {
  if (loginInMemory) return loginInMemory;
  const saved = readJson(LOGIN_FILE);
  if (!saved?.data || !canEncrypt()) return null;
  try { return safeStorage.decryptString(Buffer.from(saved.data, 'base64')); } catch { return null; }
}

function setViewerLogin(value) {
  if (value == null) {
    loginInMemory = null;
    rmSync(dataFile(LOGIN_FILE), { force: true });
    return true;
  }
  const text = String(value).slice(0, 8192);
  if (!canEncrypt()) { loginInMemory = text; return false; }
  writeJson(LOGIN_FILE, { data: safeStorage.encryptString(text).toString('base64') });
  return true;
}

// ── settings and the window ──

let settings;
let win = null;
let frameless = false;

const currentDisplay = () => (win ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay());

// Screen size in physical pixels (what players know as "resolution").
function screenInfo(display = currentDisplay()) {
  const sf = display.scaleFactor || 1;
  return { width: Math.round(display.size.width * sf), height: Math.round(display.size.height * sf), scaleFactor: sf };
}

// Only Windows/Linux need a frameless window for borderless (macOS has simple fullscreen), and a
// window's frame can only be chosen when it is created.
const wantsFrameless = (mode) => !isMac && mode === 'borderless';

function createWindow() {
  frameless = wantsFrameless(settings.windowMode);
  const info = screenInfo();
  const res = effectiveResolution(settings, info);
  const w = new BrowserWindow({
    width: Math.round(res.width / info.scaleFactor),
    height: Math.round(res.height / info.scaleFactor),
    useContentSize: true,
    minWidth: 960,
    minHeight: 560,
    frame: !frameless,
    show: false,
    backgroundColor: '#1d1834',
    title: 'Stream Board Games',
    icon: join(here, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false, // a joined stream keeps its connection while the window is behind others
    },
  });
  win = w;
  w.once('ready-to-show', () => { applyWindowMode(); w.show(); w.focus(); });
  w.webContents.on('did-finish-load', applyZoom);
  w.on('leave-full-screen', () => {
    if (win === w && settings.windowMode === 'fullscreen' && !applying) setSettings({ ...settings, windowMode: 'windowed' }, { notify: true });
  });
  w.on('closed', () => { if (win === w) { win = null; panelWin?.close(); } });
  // Links (twitch.tv/activate, DanVibes' channel, rules pages) open in the default browser, never
  // inside the game window; only https.
  w.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  w.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://game/')) { e.preventDefault(); openExternal(url); }
  });
  w.loadURL(ENTRY);
}

async function openExternal(url) {
  let u;
  try { u = new URL(String(url)); } catch { return false; }
  if (u.protocol !== 'https:') return false;
  await shell.openExternal(u.href);
  return true;
}

let applying = false;

function applyWindowMode() {
  if (!win) return;
  applying = true;
  try {
    const display = currentDisplay();
    const info = screenInfo(display);
    const res = effectiveResolution(settings, info);
    if (settings.windowMode === 'fullscreen') {
      if (isMac) win.setSimpleFullScreen(false);
      win.setFullScreen(true);
    } else if (settings.windowMode === 'borderless') {
      win.setFullScreen(false);
      if (isMac) win.setSimpleFullScreen(true);
      else { win.setResizable(false); win.setBounds(display.bounds); }
    } else {
      win.setFullScreen(false);
      if (isMac) win.setSimpleFullScreen(false);
      win.setResizable(true);
      // Resolution is in physical pixels; Electron sizes windows in DIPs.
      win.setContentSize(Math.min(Math.round(res.width / info.scaleFactor), display.workArea.width), Math.min(Math.round(res.height / info.scaleFactor), display.workArea.height));
      win.center();
    }
  } finally {
    setTimeout(() => { applying = false; }, 500);
    applyZoom();
  }
}

function applyZoom() {
  if (win) win.webContents.setZoomFactor(zoomFor(settings, screenInfo()));
}

// Moves the page to a new window when the frame has to change (windowed ↔ borderless).
function rebuildWindow() {
  const old = win;
  createWindow();
  old?.destroy();
}

function state() {
  const info = screenInfo();
  return {
    settings,
    screen: info,
    resolution: effectiveResolution(settings, info),
    resolutions: Object.fromEntries(['windowed', 'borderless', 'fullscreen'].map((m) => [m, resolutionsFor(info, m)])),
    zoom: zoomFor(settings, info),
    platform: process.platform,
  };
}

function setSettings(raw, { notify = false } = {}) {
  const next = sanitizeSettings(raw);
  const modeChanged = next.windowMode !== settings.windowMode || JSON.stringify(next.resolution) !== JSON.stringify(settings.resolution);
  const zoomChanged = next.uiScale !== settings.uiScale;
  settings = next;
  writeJson('settings.json', settings);
  if (wantsFrameless(settings.windowMode) !== frameless) rebuildWindow();
  else if (modeChanged) applyWindowMode();
  else if (zoomChanged) applyZoom();
  if (notify) win?.webContents.send('settings:changed', state());
  return state();
}

// ── Streamer mode: the companion server inside the app ──
// Same port (8765 or the companion's own setting) and data folder as StreamBoardGames.exe, so
// OBS browser sources, the Dock and the Twitch login keep working unchanged. The companion's own
// updater stays off (the app updates itself). A restart it asks for (a settings change) starts
// it again here, without closing the app.

let companion = null;   // what startServer() returned
let streamer = { status: 'off', port: null, error: null, version: null };
let panelWin = null;
let streamerBusy = Promise.resolve();

function setStreamer(patch) {
  streamer = { ...streamer, ...patch };
  win?.webContents.send('streamer:changed', streamerState());
}

function streamerState() {
  const base = streamer.port ? `http://127.0.0.1:${streamer.port}` : null;
  return {
    ...streamer,
    on: !!settings?.streamerMode,
    urls: base ? { overlay: `${base}/?bridge=node`, dock: `${base}/dock/`, panel: `${base}/panel/` } : null,
  };
}

const serialize = (fn) => (streamerBusy = streamerBusy.then(fn, fn));

function startCompanion() {
  return serialize(async () => {
    if (companion) return;
    setStreamer({ status: 'starting', error: null });
    try {
      const { startServer } = await import(pathToFileURL(join(here, 'companion', 'app', 'server.mjs')).href);
      companion = await startServer({
        openPanel: false,
        embedded: {
          onExit: (code) => {
            companion = null;
            if (code === 75 && settings.streamerMode) { setStreamer({ status: 'restarting' }); startCompanion(); }
            else setStreamer({ status: 'off', port: null });
          },
        },
      });
      setStreamer({ status: 'running', port: companion.port, version: JSON.parse(readFileSync(join(here, 'companion', 'package.json'), 'utf8')).version });
    } catch (err) {
      companion = null;
      console.error('[streamer] could not start:', err.message);
      setStreamer({ status: 'error', port: null, error: err.code === 'EADDRINUSE' ? err.message : `The companion could not start: ${err.message}` });
    }
  });
}

function stopCompanion() {
  return serialize(async () => {
    const c = companion;
    companion = null;
    panelWin?.close();
    if (c) await c.stop().catch((err) => console.error('[streamer] stop failed:', err.message));
    setStreamer({ status: 'off', port: null, error: null });
  });
}

// The control panel (Twitch login, Phone players, OBS options) in its own window.
function openPanel() {
  if (!companion) return false;
  if (panelWin) { panelWin.focus(); return true; }
  const p = new BrowserWindow({
    width: 1100, height: 860, minWidth: 720, minHeight: 500,
    title: 'Stream Board Games · Control panel', backgroundColor: '#15131c', autoHideMenuBar: true,
    icon: join(here, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  panelWin = p;
  p.on('closed', () => { if (panelWin === p) panelWin = null; });
  // Links (the overlay, docs, release pages) open in the browser; the panel itself stays put.
  p.webContents.setWindowOpenHandler(({ url }) => { openLink(url); return { action: 'deny' }; });
  p.webContents.on('will-navigate', (e, url) => {
    const home = streamerState().urls?.panel;
    if (!home || !url.startsWith(home)) { e.preventDefault(); openLink(url); }
  });
  p.loadURL(streamerState().urls.panel);
  return true;
}

// https anywhere, and the companion's own pages (the overlay preview) on this PC.
function openLink(url) {
  let u;
  try { u = new URL(String(url)); } catch { return false; }
  const local = u.protocol === 'http:' && u.hostname === '127.0.0.1' && Number(u.port) === streamer.port;
  if (u.protocol !== 'https:' && !local) return false;
  shell.openExternal(u.href);
  return true;
}

async function setStreamerMode(on) {
  setSettings({ ...settings, streamerMode: !!on });
  if (on) await startCompanion(); else await stopCompanion();
  return streamerState();
}

// ── IPC (see preload.cjs) ──

ipcMain.handle('streamer:get', () => streamerState());
ipcMain.handle('streamer:set', (_e, on) => setStreamerMode(on));
ipcMain.handle('streamer:retry', async () => { await stopCompanion(); if (settings.streamerMode) await startCompanion(); return streamerState(); });
ipcMain.handle('streamer:open-panel', () => openPanel());
// The install folder's streamerbot/ (BoardGames.sb, BoardGamesBridge.cs, README.txt); from source the repo's.
ipcMain.handle('streamer:open-sb-folder', async () => {
  const dir = app.isPackaged ? join(dirname(process.execPath), 'streamerbot') : join(here, '..', 'streamerbot');
  return (await shell.openPath(dir)) === '';
});

ipcMain.handle('settings:get', () => state());
// (Streamer mode only changes through streamer:set, which also starts or stops the companion.)
ipcMain.handle('settings:set', (_e, raw) => setSettings({ ...raw, streamerMode: settings.streamerMode }));
ipcMain.handle('app:quit', () => app.quit());
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:open-external', (_e, url) => openExternal(url));
ipcMain.handle('login:get', () => getViewerLogin());
ipcMain.handle('login:set', (_e, value) => setViewerLogin(value));
ipcMain.handle('update:get', () => updateInfo());
ipcMain.handle('update:check', () => checkForUpdates());
ipcMain.handle('update:download', () => downloadUpdate());
ipcMain.handle('update:install', () => installUpdate());

// ── app ──

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  // From source the app's package.json says 0.0.0; builds get the real version (build.mjs).
  if (!app.isPackaged) {
    try { app.setVersion(JSON.parse(readFileSync(join(gameRoot, 'version.json'), 'utf8')).version); } catch { /* not prepared */ }
  }
  // Serves desktop/game/ for app://game/… (read-only, never outside that folder).
  protocol.handle('app', (req) => {
    const path = decodeURIComponent(new URL(req.url).pathname);
    const file = normalize(join(gameRoot, path));
    if (file !== gameRoot && !file.startsWith(gameRoot + sep)) return new Response('forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  settings = sanitizeSettings(readJson('settings.json'));
  initUpdater((info) => win?.webContents.send('update:changed', info));
  createWindow();
  if (settings.streamerMode) startCompanion();
  screen.on('display-metrics-changed', () => { if (settings.windowMode !== 'windowed') applyWindowMode(); else applyZoom(); });
  app.on('activate', () => { if (!win) createWindow(); });
});

// Closing the game window ends the app (the control panel alone doesn't keep it open).
app.on('window-all-closed', () => app.quit());

// Streamer mode: save the companion's data (stats, logins) before the app ends.
let quitting = false;
app.on('before-quit', (e) => {
  if (!companion || quitting) return;
  e.preventDefault();
  quitting = true;
  stopCompanion().finally(() => app.quit());
});
