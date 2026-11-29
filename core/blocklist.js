// Viewers the streamer blocked from playing ("!bg block <seat|username>"). A blocked viewer can't
// join, vote or move — from chat, the phone app or the Twitch extension — until "!bg unblock".
//
// Entries are matched by Twitch user id when known, otherwise by login, so blocking someone by
// name before they ever chatted works too. Saved through core/storage.js (the browser's
// localStorage, or the companion app's file), like the viewer stats.

import { storage as defaultStorage } from './storage.js';

const KEY = 'boardgames.blocked';
const norm = (s) => String(s ?? '').trim().replace(/^@/, '').toLowerCase() || null;
const realId = (user) => (user?.id && !String(user.id).startsWith('pending:') && !String(user.id).startsWith('opaque:') ? String(user.id) : null);

export class BlockList {
  // storage: anything with getItem/setItem; null keeps the list in memory only (tests).
  constructor({ storage = defaultStorage } = {}) {
    this.storage = storage;
    this.entries = this.#load();
  }

  #load() {
    try {
      const list = JSON.parse(this.storage?.getItem(KEY) ?? '[]');
      return Array.isArray(list) ? list.filter((e) => e && (e.id || e.login)) : [];
    } catch { return []; }
  }

  #save() {
    try { this.storage?.setItem(KEY, JSON.stringify(this.entries)); } catch (err) { console.warn('[blocklist] could not save', err); }
  }

  find(user) {
    const id = realId(user);
    const login = norm(user?.login);
    return this.entries.find((e) => (id && e.id === id) || (login && e.login === login)) ?? null;
  }

  has(user) { return !!this.find(user); }

  // Adds (or updates) an entry; returns it.
  add(user) {
    const id = realId(user);
    const login = norm(user?.login);
    let e = this.find(user);
    if (!e) {
      e = { id: id ?? null, login: login ?? null, name: user?.name || login || 'Viewer', at: Date.now() };
      this.entries.push(e);
    } else {
      e.id ??= id; e.login ??= login;
      if (user?.name) e.name = user.name;
    }
    this.#save();
    return e;
  }

  // Removes by login, display name or id; returns the removed entry or null.
  remove(key) {
    const k = norm(key);
    if (!k) return null;
    const i = this.entries.findIndex((e) => e.login === k || e.name?.toLowerCase() === k || e.id === k);
    if (i === -1) return null;
    const [e] = this.entries.splice(i, 1);
    this.#save();
    return e;
  }

  list() { return this.entries.map((e) => ({ ...e })); }
}
