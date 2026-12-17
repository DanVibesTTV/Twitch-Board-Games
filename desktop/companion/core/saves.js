// Saved games for "save and continue" (!bg save, !bg resume). One slot per game type: a new
// save of a game replaces its old one. Saved through core/storage.js (the browser's localStorage,
// or the companion app's file), like the viewer stats.
//
// A save holds state, not the move list: the game's own snapshot (game.save()), the RNG state,
// the rules and who sat where. Games opt in by offering game.save() and accepting
// createGame({ saved }) (see docs/GAME_API.md).

import { storage as defaultStorage } from './storage.js';

const KEY = 'boardgames.saves';
export const SAVE_VERSION = 1;

export class SaveStore {
  // storage: anything with getItem/setItem; null keeps saves in memory only (tests).
  constructor({ storage = defaultStorage } = {}) {
    this.storage = storage;
    this.slots = this.#load();
  }

  #load() {
    try {
      const data = JSON.parse(this.storage?.getItem(KEY) ?? '{}');
      if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
      return Object.fromEntries(Object.entries(data).filter(([, v]) => v?.v === SAVE_VERSION && v.gameId));
    } catch { return {}; }
  }

  #persist() {
    try { this.storage?.setItem(KEY, JSON.stringify(this.slots)); } catch (err) { console.warn('[saves] could not save', err); }
  }

  // Newest first.
  list() { return Object.values(this.slots).sort((a, b) => b.savedAt - a.savedAt); }
  get(gameId) { return this.slots[gameId] ?? null; }

  put(save) {
    this.slots[save.gameId] = save;
    this.#persist();
    return save;
  }

  remove(gameId) {
    if (!this.slots[gameId]) return false;
    delete this.slots[gameId];
    this.#persist();
    return true;
  }
}

// "5 min ago", "2 h ago", "3 days ago"
export function ago(ms, now = Date.now()) {
  const m = Math.max(0, Math.round((now - ms) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}
