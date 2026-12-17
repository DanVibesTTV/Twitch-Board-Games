// Builds the Twitch extension's front end into dist/extension/ and zips it for the developer
// console (Files → Upload Version Assets):
//   node tools/build-extension.mjs   → dist/stream-board-games-extension-<version>.zip
// The view pages come from one template (extension/src/page.html); the zip holds the files at its
// root, as Twitch expects. Twitch asks mobile views to stay under 1 MB, so the build checks that.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipFolder } from './zip.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
export const VIEWS = { 'video_component.html': 'component', 'panel.html': 'panel', 'mobile.html': 'mobile' };
const TEMPLATES = new Set(['page.html', 'config-page.html']);

export function buildExtension(out = join(root, 'dist', 'extension')) {
  const src = join(root, 'extension', 'src');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const name of readdirSync(src)) if (!TEMPLATES.has(name)) cpSync(join(src, name), join(out, name), { recursive: true });
  const page = readFileSync(join(src, 'page.html'), 'utf8');
  for (const [file, view] of Object.entries(VIEWS)) writeFileSync(join(out, file), page.replace('{{VIEW}}', view));
  cpSync(join(src, 'config-page.html'), join(out, 'config.html'));
  return { out, bytes: folderSize(out) };
}

function folderSize(dir) {
  let n = 0;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    n += statSync(p).isDirectory() ? folderSize(p) : statSync(p).size;
  }
  return n;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const { out, bytes } = buildExtension();
  if (bytes > 1024 * 1024) { console.error(`Extension is ${(bytes / 1024).toFixed(0)} KB — Twitch asks for under 1 MB.`); process.exit(1); }
  const file = join(root, 'dist', `stream-board-games-extension-${version}.zip`);
  const count = zipFolder(out, file);
  console.log(`${file}\n${count} files, ${(bytes / 1024).toFixed(0)} KB unpacked`);
}
