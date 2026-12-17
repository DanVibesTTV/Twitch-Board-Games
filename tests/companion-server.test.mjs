import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';

// Raw requests so we can set any Host header.
function get(port, path, { host = `127.0.0.1:${port}`, headers = {}, method = 'GET', body } = {}) {
  return new Promise((ok, fail) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers: { Host: host, ...headers } }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; if (res.headers['content-type']?.includes('event-stream') && data.includes('event: twitch')) { res.destroy(); ok({ status: res.statusCode, body: data }); } });
      res.on('end', () => ok({ status: res.statusCode, body: data }));
    });
    req.on('error', fail);
    req.end(body);
  });
}

// Keeps an event stream open; waitFor(text) resolves once the stream contains it.
function events(port) {
  let data = ''; const waiters = [];
  const req = request({ host: '127.0.0.1', port, path: '/api/events', headers: { Host: `127.0.0.1:${port}` } }, (res) => {
    res.on('data', (c) => { data += c; for (const w of [...waiters]) if (data.includes(w.text)) { waiters.splice(waiters.indexOf(w), 1); w.ok(data); } });
  });
  req.on('error', () => {});
  req.end();
  return {
    waitFor: (text) => (data.includes(text) ? Promise.resolve(data) : new Promise((ok) => waiters.push({ text, ok }))),
    close: () => req.destroy(),
  };
}

test('companion server: serves the overlay and panel, guards the API, stores overlay data', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bg-server-'));
  await writeFile(join(dir, 'settings.json'), JSON.stringify({ autoCheck: false, openPanel: false }));
  process.env.BOARDGAMES_DATA = dir;
  const { startServer } = await import('../app/server.mjs');
  const log = console.log; console.log = () => {};
  const port = 20000 + Math.floor(Math.random() * 20000);
  const app = await startServer({ port, openPanel: false }).finally(() => { console.log = log; });
  try {
    const H = { 'X-BoardGames': '1', 'Content-Type': 'application/json' };
    assert.equal((await get(port, '/')).status, 200);
    assert.match((await get(port, '/panel/')).body, /companion/);
    assert.equal((await get(port, '/', { host: 'evil.example:80' })).status, 403, 'foreign Host header refused');
    assert.equal((await get(port, '/api/status')).status, 403, 'API needs the custom header');
    assert.equal((await get(port, '/api/chat', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{"text":"hi"}' })).status, 403);
    const st = JSON.parse((await get(port, '/api/status', { headers: H })).body);
    assert.equal(st.dataDir, dir);
    assert.equal(st.twitch.state, 'logged-out', 'fresh data folder: not logged in yet');
    assert.equal(st.clientIdSource, 'app');

    const stream = events(port);
    await stream.waitFor('event: hello');
    assert.equal((await get(port, '/api/kv/boardgames.stats.v1', { method: 'PUT', headers: { ...H, 'X-BoardGames-Client': 'editor1' }, body: JSON.stringify({ value: '{"a":1}' }) })).status, 200);
    // every open window hears about the change (the word list editor → a running overlay)
    const seen = await stream.waitFor('"client":"editor1"');
    const kv = seen.split('event: kv').pop().split('data: ')[1].split('\n')[0];
    assert.deepEqual(JSON.parse(kv), { key: 'boardgames.stats.v1', value: '{"a":1}', client: 'editor1' });
    stream.close();
    assert.match((await get(port, '/ui/wordlists/')).body, /Word lists/);
    assert.equal((await get(port, '/api/kv/notours', { method: 'PUT', headers: H, body: '{"value":"x"}' })).status, 400);
    assert.deepEqual(JSON.parse((await get(port, '/api/kv', { headers: H })).body), { 'boardgames.stats.v1': '{"a":1}' });

    await get(port, '/api/settings', { method: 'POST', headers: H, body: JSON.stringify({ obsOptions: { turn: 20, bots: false, 'bad key': 1, obj: { x: 1 } } }) });
    assert.deepEqual(JSON.parse((await get(port, '/api/status', { headers: H })).body).settings.obsOptions, { turn: 20, bots: false }, 'OBS options saved, junk dropped');

    const ev = await get(port, '/api/events');
    assert.match(ev.body, /event: hello/);
  } finally {
    app.twitch.close();
    await app.store.flush();
    app.server.closeAllConnections?.();
    app.server.close();
  }
});

test('companion server embedded (desktop app Streamer mode): restarts in place, never exits, updates from the app', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bg-embedded-'));
  await writeFile(join(dir, 'settings.json'), JSON.stringify({ autoCheck: true, openPanel: true }));
  process.env.BOARDGAMES_DATA = dir;
  const { startServer, RESTART_CODE } = await import('../app/server.mjs');
  const log = console.log; console.log = () => {};
  const port = 20000 + Math.floor(Math.random() * 20000);
  const exits = [];
  const embedded = { onExit: (code) => exits.push(code) };
  try {
    const a = await startServer({ port, embedded });
    const H = { 'X-BoardGames': '1', 'Content-Type': 'application/json' };
    const st = JSON.parse((await get(port, '/api/status', { headers: H })).body);
    assert.equal(st.embedded, true);
    assert.deepEqual(st.update, { managedBy: 'app', current: st.version }, 'updates come with the app');
    assert.equal(JSON.parse((await get(port, '/api/update/install', { method: 'POST', headers: H, body: '{}' })).body).managedBy, 'app', 'no self-update inside the app');
    await assert.rejects(startServer({ port, embedded: {} }), /already in use: close StreamBoardGames\.exe/, 'busy port: a readable error, no exit');
    await get(port, '/api/restart', { method: 'POST', headers: H, body: '{}' });
    for (let i = 0; i < 100 && !exits.length; i++) await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(exits, [RESTART_CODE], 'restart goes back to the app');
    const b = await startServer({ port, embedded }); // the port is free again
    assert.equal((await get(port, '/')).status, 200);
    await b.stop();
    assert.deepEqual(exits, [RESTART_CODE, 0]);
    await assert.rejects(get(port, '/'), 'stopped');
    void a;
  } finally { console.log = log; }
});
