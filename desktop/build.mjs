// Builds the desktop app with electron-builder (config: electron-builder.yml).
//
//   node build.mjs win     → dist/Stream-Board-Games-Setup-<version>.exe (Windows installer)
//   node build.mjs linux   → dist/Stream-Board-Games-<version>.AppImage (Linux, Steam Deck)
//   node build.mjs dir     → dist/<platform>-unpacked/ (the app folder alone, no installer)
//   add --itch             → distribution "itch": in-app updates off (the itch app updates it)
//
// The version comes from the repository's package.json, so the app, the overlay and the phone
// app always carry the same number (Join a stream compares them).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Arch, build, Platform } from 'electron-builder';
import './prepare.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const { version } = JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8'));
const what = process.argv[2] ?? 'dir';
const itch = process.argv.includes('--itch');
const targets = {
  win: Platform.WINDOWS.createTarget(['nsis'], Arch.x64),
  linux: Platform.LINUX.createTarget(['AppImage'], Arch.x64),
  dir: (process.platform === 'win32' ? Platform.WINDOWS : Platform.LINUX).createTarget(['dir'], Arch.x64),
}[what];
if (!targets) { console.error('Usage: node build.mjs win|linux|dir [--itch]'); process.exit(1); }

await build({
  projectDir: here,
  targets,
  publish: 'never',
  config: {
    extends: join(here, 'electron-builder.yml'),
    extraMetadata: { version, ...(itch ? { distribution: 'itch' } : {}) },
    // The Electron that npm install already fetched (same version), when it's for this platform:
    // no second download. Building for another platform downloads that one.
    ...([...targets.keys()][0].nodeName === process.platform && existsSync(join(here, 'node_modules', 'electron', 'dist'))
      ? { electronDist: join(here, 'node_modules', 'electron', 'dist') } : {}),
  },
});
