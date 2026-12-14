// Code relay for Megacity Tycoon online games: hands out 6-digit invite codes and passes
// messages between a host's PC and the players who typed its code in. It runs no game and keeps
// nothing: the host's PC holds the whole game and decides every move (Megacity-Tycoon---Standalone src/net/host.js).
//
// Wire format: see src/net/relay-transport.js in Megacity-Tycoon---Standalone. Mount it on any Node HTTP server:
//
//   const relay = createCodeRelay();
//   server.on('upgrade', (req, socket, head) => { if (!relay.handleUpgrade(req, socket, head)) socket.destroy(); });
//
// The session server (app/session-server.mjs) serves it at /ws/room/*. A copy of the code relay in
// Megacity-Tycoon---Standalone (tools/relay/code-relay.mjs); keep the two the same.
//
// Protection, since anybody can reach it:
//   - codes are random and only live while the host is connected;
//   - an address that types too many wrong codes is told to wait (guessing codes is slow);
//   - a player the host kicked can't come back into that game from the same address;
//   - rooms, players per room, message size and message rate are limited.

import { randomInt } from 'node:crypto';
import { acceptWebSocket } from './ws.mjs';

const DEFAULTS = {
  maxRooms: 500,          // games open at the same time
  maxRoomsPerAddress: 3,  // games one address can host at the same time
  maxPeers: 5,            // players who can join one game (6 seats, one is the host)
  maxBytes: 256 * 1024,   // largest message (a full game state is ~10 KB)
  wrongCodes: 10,         // wrong codes an address may type per window…
  wrongWindowMs: 10 * 60 * 1000,
  msgsPerSecond: 40,      // a player sending more than this, averaged over 5 s, is closed
  hostMsgsPerSecond: 400, // the host sends every move to every player
  trustProxy: true,       // take the player's address from CF-Connecting-IP / X-Forwarded-For
};

export function createCodeRelay(options = {}) {
  const o = { ...DEFAULTS, ...options };
  const now = o.now ?? (() => Date.now());
  const rooms = new Map();   // code → { host, peers: Map<peerId, { ws, addr }>, banned: Set<addr>, addr }
  const wrong = new Map();   // addr → { count, since }
  let nextPeer = 1;

  const addrOf = (req) => {
    if (o.trustProxy) {
      const cf = req.headers['cf-connecting-ip'];
      if (cf) return String(cf).trim();
      const xf = req.headers['x-forwarded-for'];
      if (xf) return String(xf).split(',')[0].trim();
    }
    return req.socket?.remoteAddress ?? '?';
  };

  const send = (ws, m) => { try { ws.send(JSON.stringify(m)); } catch { /* gone */ } };

  // Closes sockets that flood the relay.
  function rateLimit(ws, perSecond) {
    let budget = perSecond * 5;
    let last = now();
    return () => {
      const t = now();
      budget = Math.min(perSecond * 5, budget + ((t - last) / 1000) * perSecond);
      last = t;
      if (--budget < 0) { ws.close(4008, 'too many messages'); return false; }
      return true;
    };
  }

  function tooManyWrong(addr) {
    const w = wrong.get(addr);
    if (!w) return false;
    if (now() - w.since > o.wrongWindowMs) { wrong.delete(addr); return false; }
    return w.count >= o.wrongCodes;
  }
  function noteWrong(addr) {
    const w = wrong.get(addr);
    if (!w || now() - w.since > o.wrongWindowMs) wrong.set(addr, { count: 1, since: now() });
    else w.count++;
  }

  function newCode() {
    for (let k = 0; k < 50; k++) {
      const c = String(randomInt(100000, 1000000));
      if (!rooms.has(c)) return c;
    }
    return null;
  }

  function host(req, socket, head) {
    const addr = addrOf(req);
    const mine = [...rooms.values()].filter((r) => r.addr === addr).length;
    const ws = acceptWebSocket(req, socket, head, { maxBytes: o.maxBytes });
    if (!ws) return;
    const code = rooms.size < o.maxRooms && mine < o.maxRoomsPerAddress ? newCode() : null;
    if (!code) { ws.close(4503, 'the server is busy, try again later'); return; }
    const room = { host: ws, peers: new Map(), banned: new Set(), addr };
    rooms.set(code, room);
    const ok = rateLimit(ws, o.hostMsgsPerSecond);
    send(ws, { t: 'room', code });
    ws.on('message', (text) => {
      if (!ok()) return;
      let m;
      try { m = JSON.parse(text); } catch { return; }
      const p = room.peers.get(m?.peer);
      if (!p) return;
      if (m.t === 'to') send(p.ws, { t: 'msg', data: m.data });
      else if (m.t === 'kick') {
        room.banned.add(p.addr);
        room.peers.delete(m.peer);
        p.ws.close(4001, 'kicked');
        send(ws, { t: 'leave', peer: m.peer });
      }
    });
    ws.on('close', () => {
      rooms.delete(code);
      for (const p of room.peers.values()) p.ws.close(4002, 'host left');
      room.peers.clear();
    });
  }

  function join(req, socket, head, url) {
    const addr = addrOf(req);
    const ws = acceptWebSocket(req, socket, head, { maxBytes: o.maxBytes });
    if (!ws) return;
    if (tooManyWrong(addr)) { ws.close(4429, 'too many wrong codes, wait a few minutes'); return; }
    const code = String(url.searchParams.get('code') ?? '');
    const room = rooms.get(code);
    if (!room) { noteWrong(addr); ws.close(4404, 'no game with that code'); return; }
    if (room.banned.has(addr)) { ws.close(4403, 'kicked'); return; }
    if (room.peers.size >= o.maxPeers) { ws.close(4409, 'that game is full'); return; }
    const peer = `p${nextPeer++}`;
    room.peers.set(peer, { ws, addr });
    const ok = rateLimit(ws, o.msgsPerSecond);
    send(ws, { t: 'ok' });
    send(room.host, { t: 'join', peer });
    ws.on('message', (text) => {
      if (!ok()) return;
      let m;
      try { m = JSON.parse(text); } catch { return; }
      if (m?.t === 'msg' && room.peers.get(peer)?.ws === ws) send(room.host, { t: 'msg', peer, data: m.data });
    });
    ws.on('close', () => {
      if (room.peers.get(peer)?.ws !== ws) return; // kicked: the host was told already
      room.peers.delete(peer);
      send(room.host, { t: 'leave', peer });
    });
  }

  return {
    // Takes /ws/room/host and /ws/room/join upgrades; returns false for any other path.
    handleUpgrade(req, socket, head) {
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/ws/room/host') { host(req, socket, head); return true; }
      if (url.pathname === '/ws/room/join') { join(req, socket, head, url); return true; }
      return false;
    },
    stats: () => ({ rooms: rooms.size, players: [...rooms.values()].reduce((n, r) => n + r.peers.size, 0) }),
    close() {
      for (const r of rooms.values()) r.host.close(1001, 'server stopping');
      rooms.clear();
    },
  };
}
