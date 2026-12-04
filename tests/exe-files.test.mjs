import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INCLUDE, findMissingImports } from '../tools/exe-files.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

test('the Windows download contains every file the shipped code imports', () => {
  const missing = findMissingImports(root, INCLUDE);
  assert.deepEqual(missing.map((m) => `${m.from} → ${m.spec}`), [], 'add the folder to INCLUDE in tools/exe-files.mjs');
});

test('the check notices a left-out folder (the net/ bug from v0.13–v0.23.0)', () => {
  const missing = findMissingImports(root, INCLUDE.filter((e) => e !== 'net'));
  assert.ok(missing.some((m) => m.from === 'main.js' && m.target.replace(/\\/g, '/') === 'net/transport.js'));
});

test('finds static, side-effect, dynamic and <script src> imports; ignores bare and URL specifiers', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bg-exe-files-'));
  try {
    await mkdir(join(dir, 'ui'));
    await writeFile(join(dir, 'index.html'), '<script src="https://cdn.example/x.js"></script><script type="module" src="main.js?v=1"></script><script src="gone.js"></script>');
    await writeFile(join(dir, 'main.js'), [
      "import * as THREE from 'three';",
      "import { a } from './ui/a.js';",
      "export { b } from './ui/b.js';",
      "import './ui/side.js';",
      "const m = await import('./lazy/c.js');",
    ].join('\n'));
    await writeFile(join(dir, 'ui', 'a.js'), "import { x } from '../net/x.js';");
    await writeFile(join(dir, 'ui', 'side.js'), '');
    const found = findMissingImports(dir, ['index.html', 'main.js', 'ui']).map((m) => `${m.from.replace(/\\/g, '/')} → ${m.spec}`).sort();
    assert.deepEqual(found, ['index.html → gone.js', 'main.js → ./lazy/c.js', 'main.js → ./ui/b.js', 'ui/a.js → ../net/x.js']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// The same check for GitHub Pages (the overlay most streamers use) and the Android app bundle,
// which copy their own folder lists. (The Rules presenter's showcase/ folder was missing from both.)
test('GitHub Pages and the Android app bundle contain every file the overlay imports', async () => {
  const { readFileSync } = await import('node:fs');
  const pages = readFileSync(join(root, '.github/workflows/pages.yml'), 'utf8').match(/cp -r (index\.html [^\n]+?) _site\//)[1].split(/\s+/);
  const site = JSON.parse(readFileSync(join(root, 'mobile/build-www.mjs'), 'utf8').match(/const SITE = (\[[^\]]+\])/)[1].replace(/'/g, '"'));
  for (const [name, list] of [['pages.yml', pages], ['mobile/build-www.mjs', site]]) {
    const missing = findMissingImports(root, list);
    assert.deepEqual(missing.map((m) => `${m.from} → ${m.spec}`), [], `add the folder to the file list in ${name}`);
  }
});
