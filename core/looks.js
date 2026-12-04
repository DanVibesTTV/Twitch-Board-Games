// A game's looks: alternative ways to draw the same game on this screen (manifest "looks",
// e.g. Neon Chess: the neon models or classic glass pieces). Only the picture changes — rules,
// moves and chat stay the same. The choice is remembered per game on this screen: the overlay
// keeps it in the companion app's file (or the browser), a phone keeps its own.
//
// Manifest: "looks": [{ "id": "neon", "name": "Neon models" }, { "id": "classic", "name": "Classic glass" }]
// The first look is the default.

import { storage as defaultStorage } from './storage.js';

const KEY = 'boardgames.looks';

export class LookStore {
  // storage: anything with getItem/setItem; null keeps the choices in memory only (tests).
  constructor({ storage = defaultStorage } = {}) {
    this.storage = storage;
    this.chosen = this.#load();
  }

  #load() {
    try {
      const v = JSON.parse(this.storage?.getItem(KEY) ?? '{}');
      return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch { return {}; }
  }

  // The look this screen uses for `manifest`'s game, or null when the game has only one look.
  get(manifest) {
    const looks = manifest?.looks;
    if (!Array.isArray(looks) || looks.length < 2) return null;
    const id = this.chosen[manifest.id];
    return looks.some((l) => l.id === id) ? id : looks[0].id;
  }

  // Remembers `id` for this game. Returns the look, or null if the game has no such look.
  set(manifest, id) {
    const look = manifest?.looks?.find((l) => l.id === String(id ?? '').toLowerCase());
    if (!look) return null;
    this.chosen = { ...this.#load(), [manifest.id]: look.id };
    try { this.storage?.setItem(KEY, JSON.stringify(this.chosen)); } catch (err) { console.warn('[looks] could not save', err); }
    return look;
  }
}
