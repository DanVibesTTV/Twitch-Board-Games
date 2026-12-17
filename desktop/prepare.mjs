// Copies the game into desktop/game/: the same files as the Android app and the web app
// (mobile/build-www.mjs: the overlay, Three.js bundled, local bridge). The app window shows them
// from app://game/ (main.js).
// And the companion into desktop/companion/: the same files as StreamBoardGames.exe
// (tools/exe-files.mjs), for Streamer mode (the server runs inside the app).
//
//   node prepare.mjs        (npm start and the build scripts run it)
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INCLUDE } from '../tools/exe-files.mjs';

const here = dirname(fileURLToPath(import.meta.url));
execFileSync(process.execPath, [join(here, '..', 'mobile', 'build-www.mjs')], {
  stdio: 'inherit',
  env: { ...process.env, WWW_OUT: join(here, 'game'), THREE_DIR: process.env.THREE_DIR ?? join(here, 'node_modules', 'three') },
});

const root = join(here, '..');
const companion = join(here, 'companion');
rmSync(companion, { recursive: true, force: true });
mkdirSync(companion, { recursive: true });
for (const item of INCLUDE) if (existsSync(join(root, item))) cpSync(join(root, item), join(companion, item), { recursive: true });
console.log(`desktop/companion copied (${INCLUDE.length} items)`);

// The Streamer.bot import and C# for the install folder's streamerbot/ (electron-builder
// extraFiles): streamers open it from Setup → Streamer mode → Streamer.bot files.
const sb = join(here, 'extra', 'streamerbot');
rmSync(join(here, 'extra'), { recursive: true, force: true });
mkdirSync(sb, { recursive: true });
for (const f of ['BoardGames.sb', 'BoardGamesBridge.cs', 'README.txt']) cpSync(join(root, 'streamerbot', f), join(sb, f));
