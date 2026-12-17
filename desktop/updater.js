// "Check for updates" for the desktop app (Electron main process), using electron-updater against
// this repository's GitHub Releases (publish block in desktop/electron-builder.yml; the release
// workflow uploads the installers and latest.yml / latest-linux.yml). From Megacity Tycoon -
// Standalone (desktop/updater.js).
//
// Nothing happens on its own: no check at start, no download, no install on quit. The player
// presses Check for updates in Setup, reads what's new, and picks Update now or Not now.
//
// Turned off (Setup then says why) when:
//   - the build says so: package.json "distribution" is not "github" (an itch.io or Steam build,
//     where the store updates the app);
//   - running from source (npm start): there's no installed copy to replace;
//   - the copy wasn't made by the installer (no app-update.yml, e.g. npm run dist:dir).
//
// To try the check from source: BOARDGAMES_UPDATE_TEST=1 npm start (reads dev-app-update.yml).

import { app } from 'electron';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// What the settings window shows. One object, sent whole on every change:
//   { status, current, latest?, notes?, size?, transferred?, percent?, error?, reason? }
// size = the installer's download size in bytes (from latest.yml).
// status: idle | checking | latest | available | downloading | ready | error | off
let info = { status: 'idle', current: app.getVersion() };
let send = () => {};
let updater = null; // electron-updater's autoUpdater, loaded on first use
const testing = !app.isPackaged && process.env.BOARDGAMES_UPDATE_TEST === '1';

function set(patch) {
  info = { ...info, ...patch };
  send(info);
  return info;
}

function distribution() {
  try { return JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')).distribution ?? 'github'; } catch { return 'github'; }
}

// Why updates can't run in this copy, or null when they can.
function offReason() {
  const dist = distribution();
  if (dist !== 'github') return ['steam', 'itch'].includes(dist) ? dist : 'build';
  if (!app.isPackaged && !testing) return 'source';
  if (app.isPackaged && !existsSync(join(process.resourcesPath, 'app-update.yml'))) return 'portable';
  return null;
}

async function load() {
  if (updater) return updater;
  const { default: pkg } = await import('electron-updater');
  updater = pkg.autoUpdater;
  updater.autoDownload = false;          // only after "Update now"
  updater.autoInstallOnAppQuit = false;  // "Keep playing" really keeps this version
  updater.allowPrerelease = false;
  updater.fullChangelog = true;          // notes for every version since this one, not just the newest
  updater.logger = null;
  updater.forceDevUpdateConfig = testing;
  updater.on('download-progress', (p) => set({
    status: 'downloading', percent: Math.floor(p.percent ?? 0), transferred: p.transferred,
    // A partial (blockmap) download can be smaller than the whole installer.
    ...(p.total ? { size: p.total } : {}),
  }));
  updater.on('update-downloaded', () => set({ status: 'ready', percent: 100 }));
  return updater;
}

// electron-updater gives a string (newest version only) or [{ version, note }] (fullChangelog).
function notesOf(result) {
  const n = result?.updateInfo?.releaseNotes;
  if (!n) return [];
  if (typeof n === 'string') return [{ version: result.updateInfo.version, note: n }];
  return n.map((r) => ({ version: r.version, note: r.note ?? '' }));
}

function errorInfo(err) {
  const text = String(err?.code ?? '') + ' ' + String(err?.message ?? err ?? '');
  return set({ status: 'error', error: text.trim().slice(0, 400) });
}

export function initUpdater(notify) {
  send = notify;
  const reason = offReason();
  if (reason) info = { status: 'off', current: app.getVersion(), reason };
}

export const updateInfo = () => info;

export async function checkForUpdates() {
  if (info.status === 'off' || info.status === 'checking' || info.status === 'downloading' || info.status === 'ready') return info;
  set({ status: 'checking', error: undefined, latest: undefined, notes: undefined, size: undefined, transferred: undefined, percent: undefined });
  try {
    const u = await load();
    const result = await u.checkForUpdates();
    const latest = result?.updateInfo?.version;
    if (!result?.isUpdateAvailable || !latest) return set({ status: 'latest', latest: latest ?? info.current });
    const size = (result.updateInfo.files ?? []).reduce((n, f) => n + (f.size ?? 0), 0) || undefined;
    return set({ status: 'available', latest, notes: notesOf(result), size });
  } catch (err) {
    return errorInfo(err);
  }
}

export async function downloadUpdate() {
  if (info.status !== 'available') return info;
  set({ status: 'downloading', percent: 0, transferred: 0 });
  try {
    await updater.downloadUpdate();
    return set({ status: 'ready', percent: 100 });
  } catch (err) {
    return errorInfo(err);
  }
}

// Closes the game, runs the new installer silently into the same folder, then starts the game
// again. 
export function installUpdate() {
  if (info.status !== 'ready') return info;
  setImmediate(() => updater.quitAndInstall(true, true));
  return info;
}
