// What goes into the Windows download, and a check that nothing the shipped code loads is left out.
// Used by tools/build-exe.mjs (fails the build) and tests/exe-files.test.mjs (fails `npm test`).
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, dirname, relative, sep, extname } from 'node:path';

// Top-level files and folders streamers get. Developer-only files (tests, CI, mobile, the Twitch
// extension, the Lumia plugin, the Pages join page) are left out; updates may add them later, which is harmless.
export const INCLUDE = ['index.html', 'main.js', 'package.json', 'README.md', 'app', 'bridges', 'core', 'docs', 'games', 'net', 'renderer', 'showcase', 'sounds', 'streamerbot', 'tools', 'ui'];

const CODE = new Set(['.js', '.mjs', '.cjs', '.html']);
const PATTERNS = [
  /\b(?:import|export)\s[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g, // import x from '…' / export … from '…'
  /\bimport\s*['"]([^'"]+)['"]/g, //                              import '…'
  /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g, //                       import('…')
  /<script\b[^>]*\bsrc=["']([^"']+)["']/g, //                     <script src="…">
];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (CODE.has(extname(name))) out.push(path);
  }
  return out;
}

/**
 * Every local file the shipped code imports must exist in the shipped set.
 * `root` = a folder laid out like the download (the repo, or dist/StreamBoardGames);
 * `include` = the top-level entries that ship. Returns [{ from, spec, target }] for each miss.
 */
export function findMissingImports(root, include = INCLUDE) {
  const shipped = (path) => include.includes(relative(root, path).split(sep)[0]) && existsSync(path);
  const files = include.flatMap((entry) => {
    const path = join(root, entry);
    if (!existsSync(path)) return [];
    return statSync(path).isDirectory() ? walk(path) : CODE.has(extname(path)) ? [path] : [];
  });
  const missing = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const re of PATTERNS) {
      for (const [, spec] of text.matchAll(re)) {
        if (!/^\.{1,2}\//.test(spec) && !(file.endsWith('.html') && !/^[a-z]+:|^\/\//i.test(spec))) continue; // bare / URL
        const clean = spec.split(/[?#]/)[0];
        const target = clean.startsWith('/') ? join(root, clean) : join(dirname(file), clean);
        if (!shipped(target)) missing.push({ from: relative(root, file), spec, target: relative(root, target) });
      }
    }
  }
  return missing;
}
