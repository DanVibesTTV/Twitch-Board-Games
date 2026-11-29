// The extension's front end bundle: what Twitch requires of the zip, and nothing that mustn't be in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildExtension, VIEWS } from '../tools/build-extension.mjs';

const { out, bytes } = buildExtension(mkdtempSync(join(tmpdir(), 'bg-ext-')));
const html = (f) => readFileSync(join(out, f), 'utf8');

test('extension bundle: one page per view, plus the config page, under 1 MB', () => {
  for (const [file, view] of Object.entries(VIEWS)) assert.match(html(file), new RegExp(`data-view="${view}"`), file);
  assert.match(html('config.html'), /data-view="config"/);
  assert.ok(bytes < 1024 * 1024, `${bytes} bytes`);
  assert.ok(!readdirSync(out).includes('page.html'), 'templates stay out of the zip');
});

test('extension bundle: the Twitch helper is the first script on every page, all other code is local', () => {
  for (const file of [...Object.keys(VIEWS), 'config.html']) {
    const scripts = [...html(file).matchAll(/<script\b[^>]*src="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(scripts[0], 'https://extension-files.twitch.tv/helper/v1/twitch-ext.min.js', file);
    for (const src of scripts.slice(1)) assert.ok(!/^https?:/.test(src), `${file} loads remote script ${src}`);
    assert.ok(!/<iframe/i.test(html(file)), `${file} has an iframe`);
  }
});

test('extension bundle: talks only to the session server, carries no secret', () => {
  const js = html('controller.js');
  assert.match(js, /wss:\/\/games\.danvibes\.net\/ws\/ext/);
  const urls = [...js.matchAll(/(?:wss?|https?):\/\/[^\s'"`)]+/g)].map((m) => m[0]);
  for (const u of urls) assert.ok(u.startsWith('wss://games.danvibes.net'), `unexpected URL ${u}`);
  for (const f of readdirSync(out).filter((f) => /\.(js|html|css)$/.test(f))) {
    assert.ok(!/BOARDGAMES_EXT_SECRET|extSecret|secret\s*[:=]/i.test(html(f)), `${f} mentions a secret`);
  }
});
