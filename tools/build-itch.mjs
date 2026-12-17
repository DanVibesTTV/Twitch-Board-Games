// Builds the itch.io browser demo: the web app (mobile/build-www.mjs) cut down to playing alone
// against bots. No Join a stream, no WiFi games, no hot-seat, no install hint (main.js: isDemo).
//
//   node tools/build-itch.mjs [full version page]
//   e.g. node tools/build-itch.mjs https://danvibes.itch.io/stream-board-games
//
// → dist/itch/ and dist/stream-board-games-demo-<version>.zip. On itch.io: Edit game → Upload
// files → the zip → "This file will be played in the browser"; viewport 1280 × 720 with the
// fullscreen button on (the board games are made for 16:9). itch.io's limits for HTML5 zips:
// 1000 files, 500 MB unzipped; the build checks the file count.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipFolder } from './zip.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const out = join(root, 'dist', 'itch');
const fullVersion = process.argv[2] ?? '';
if (fullVersion && !/^https:\/\//.test(fullVersion)) { console.error('The full version page must be an https:// address.'); process.exit(1); }
const three = [process.env.THREE_DIR, join(root, 'mobile', 'node_modules', 'three'), join(root, 'desktop', 'node_modules', 'three')].find((d) => d && existsSync(d));
if (!three) { console.error('Three.js not found: run "npm install" in mobile/ (or desktop/) first.'); process.exit(1); }

rmSync(out, { recursive: true, force: true });
execFileSync(process.execPath, [join(root, 'mobile', 'build-www.mjs')], { stdio: 'inherit', env: { ...process.env, WWW_OUT: out, THREE_DIR: three } });

// Demo mode on; the Android app's update address, the home screen manifest and its file list go.
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
let html = readFileSync(join(out, 'index.html'), 'utf8');
html = html
  .replace(/\s*<meta name="boardgames-update-url"[^>]*>/, '')
  .replace(/\s*<link rel="manifest"[^>]*>/, '')
  .replace(/\s*<link rel="apple-touch-icon"[^>]*>/, '')
  .replace(/\s*<meta name="(apple-)?mobile-web-app-[^"]*"[^>]*>/g, '')
  .replace('<title>', `<meta name="boardgames-demo" content="${esc(fullVersion)}">\n  <title>`);
if (!html.includes('boardgames-demo')) throw new Error('index.html changed — update build-itch.mjs');
writeFileSync(join(out, 'index.html'), html);
for (const f of ['manifest.webmanifest', 'files.json']) rmSync(join(out, f), { force: true });

let files = 0;
let bytes = 0;
const walk = (dir) => { for (const e of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, e.name); if (e.isDirectory()) walk(p); else { files++; bytes += statSync(p).size; } } };
walk(out);
if (files > 1000) { console.error(`${files} files — itch.io allows at most 1000 in an HTML5 zip.`); process.exit(1); }
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const zip = join(root, 'dist', `stream-board-games-demo-${version}.zip`);
zipFolder(out, zip);
console.log(`itch.io demo: ${files} files, ${(bytes / 1048576).toFixed(1)} MB → ${zip}`);
