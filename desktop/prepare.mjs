// Copies the game into desktop/game/: the same files as the Android app and the web app
// (mobile/build-www.mjs: the overlay, Three.js bundled, local bridge). The app window shows them
// from app://game/ (main.js).
//
//   node prepare.mjs        (npm start and the build scripts run it)
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
execFileSync(process.execPath, [join(here, '..', 'mobile', 'build-www.mjs')], {
  stdio: 'inherit',
  env: { ...process.env, WWW_OUT: join(here, 'game'), THREE_DIR: process.env.THREE_DIR ?? join(here, 'node_modules', 'three') },
});
