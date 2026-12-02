// Word library shared by the word games (Glyph Hunt, later Hexagram): curated theme packs, the
// streamer's own themes, word checks and the profanity safety net. English only for now — other
// languages would come app-wide, not per game.
//
//   normalizeWord("Ice cream")  → "ICECREAM"   (grid letters: A–Z only, accents dropped)
//   checkWords(list)            → { words: [{ text, letters }], problems: [...] }
//   findInside(words)           → pairs where one word hides in another (forwards or backwards)
//   findProfanity(letters)      → first blocked word inside a letter string, or null
//   new WordListStore()         → curated + custom themes, saved through core/storage.js

import { storage as defaultStorage } from '../storage.js';
import { THEMES } from './themes.js';
import { PROFANITY, PROFANITY_SET } from './profanity.js';

export { THEMES, PROFANITY, PROFANITY_SET };

export const WORD_MIN = 3;
export const WORD_MAX = 12; // fits a 12×12 grid; bigger grids could allow more later

export function normalizeWord(text) {
  return String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');
}

const reverse = (s) => [...s].reverse().join('');

// Words a theme can't use, and why. Problems: 'empty' (no letters), 'short', 'long', 'duplicate'
// (same letters as an earlier word — dropped). Valid words keep their display text.
export function checkWords(list, { min = WORD_MIN, max = WORD_MAX } = {}) {
  const words = [];
  const problems = [];
  const seen = new Map();
  for (const raw of list ?? []) {
    const text = String(raw ?? '').trim().replace(/\s+/g, ' ');
    if (!text) continue;
    const letters = normalizeWord(text);
    if (!letters) { problems.push({ text, problem: 'empty' }); continue; }
    if (letters.length < min) { problems.push({ text, problem: 'short' }); continue; }
    if (letters.length > max) { problems.push({ text, problem: 'long' }); continue; }
    if (seen.has(letters)) { problems.push({ text, problem: 'duplicate', other: seen.get(letters) }); continue; }
    seen.set(letters, text);
    words.push({ text, letters });
  }
  return { words, problems };
}

// [{ inner, outer, backwards }] for every word hidden inside another one (CAKE in CUPCAKE, BUS
// backwards in SUBWAY). A grid that holds the outer word always holds the inner one too, so a game
// must not use both in one grid; the editor warns about them.
export function findInside(words) {
  const list = words.map((w) => (typeof w === 'string' ? { text: w, letters: normalizeWord(w) } : w));
  const pairs = [];
  for (const a of list) {
    for (const b of list) {
      if (a === b || a.letters === b.letters || a.letters.length > b.letters.length) continue;
      if (b.letters.includes(a.letters)) pairs.push({ inner: a.text, outer: b.text, backwards: false });
      else if (b.letters.includes(reverse(a.letters))) pairs.push({ inner: a.text, outer: b.text, backwards: true });
    }
  }
  return pairs;
}

// First blocked word found in `letters` (already normalized, e.g. one grid line), or null.
export function findProfanity(letters) {
  const s = String(letters ?? '');
  for (const w of PROFANITY) if (s.includes(w)) return w;
  return null;
}

export const isProfane = (word) => PROFANITY_SET.has(normalizeWord(word));

// ─────────────────────────── the streamer's own themes ───────────────────────────
// Custom themes and which themes are switched off, saved under boardgames.words.v1:
//   { v: 1, custom: [{ id, theme, words: [text…], createdAt, updatedAt }], off: [themeId…] }
// No profanity check on custom words: what a streamer adds is the streamer's responsibility.

const KEY = 'boardgames.words.v1';
const slug = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'theme';

export class WordListStore {
  // storage: anything with getItem/setItem; null keeps everything in memory only (tests).
  constructor({ storage = defaultStorage, curated = THEMES } = {}) {
    this.storage = storage;
    this.curated = curated;
    const data = this.#load();
    this.custom = data.custom;
    this.off = new Set(data.off);
  }

  #load() {
    try {
      const d = JSON.parse(this.storage?.getItem(KEY) ?? 'null');
      if (d?.v !== 1) return { custom: [], off: [] };
      const custom = (Array.isArray(d.custom) ? d.custom : [])
        .filter((t) => t?.id && typeof t.theme === 'string' && Array.isArray(t.words))
        .map((t) => ({ ...t, words: t.words.map(String) }));
      return { custom, off: (Array.isArray(d.off) ? d.off : []).map(String) };
    } catch { return { custom: [], off: [] }; }
  }

  #save() {
    try { this.storage?.setItem(KEY, JSON.stringify({ v: 1, custom: this.custom, off: [...this.off] })); } catch (err) { console.warn('[words] could not save', err); }
  }

  // Every theme: { id, theme, words, custom, enabled }. Custom themes first (newest first).
  list() {
    const custom = [...this.custom].sort((a, b) => b.updatedAt - a.updatedAt).map((t) => ({ id: t.id, theme: t.theme, words: [...t.words], custom: true, enabled: !this.off.has(t.id) }));
    const curated = this.curated.map((t) => ({ id: t.id, theme: t.theme, words: [...t.words], custom: false, enabled: !this.off.has(t.id) }));
    return [...custom, ...curated];
  }

  get(id) { return this.list().find((t) => t.id === id) ?? null; }

  // Themes a game may draw from: switched on and with at least `minWords` usable words.
  // onlyCustom: just the streamer's own (e.g. a stream with community in-jokes).
  playable({ minWords = 6, onlyCustom = false } = {}) {
    return this.list()
      .filter((t) => t.enabled && (!onlyCustom || t.custom))
      .map((t) => ({ ...t, words: checkWords(t.words).words }))
      .filter((t) => t.words.length >= minWords);
  }

  // Adds a custom theme; returns it with the problems of words that were left out.
  add(theme, words = []) {
    const name = String(theme ?? '').trim().slice(0, 60);
    if (!name) throw new Error('A theme needs a name.');
    const taken = new Set(this.list().map((t) => t.id));
    let id = `custom-${slug(name)}`;
    for (let n = 2; taken.has(id); n++) id = `custom-${slug(name)}-${n}`;
    const { words: ok, problems } = checkWords(words);
    const now = Date.now();
    const t = { id, theme: name, words: ok.map((w) => w.text), createdAt: now, updatedAt: now };
    this.custom.push(t);
    this.#save();
    return { theme: this.get(id), problems };
  }

  // Changes a custom theme's name and/or words (curated themes can only be switched off).
  update(id, { theme, words } = {}) {
    const t = this.custom.find((x) => x.id === id);
    if (!t) throw new Error('Only your own themes can be changed.');
    let problems = [];
    if (theme != null) {
      const name = String(theme).trim().slice(0, 60);
      if (!name) throw new Error('A theme needs a name.');
      t.theme = name;
    }
    if (words != null) {
      const res = checkWords(words);
      t.words = res.words.map((w) => w.text);
      problems = res.problems;
    }
    t.updatedAt = Date.now();
    this.#save();
    return { theme: this.get(id), problems };
  }

  remove(id) {
    const i = this.custom.findIndex((x) => x.id === id);
    if (i === -1) return false;
    this.custom.splice(i, 1);
    this.off.delete(id);
    this.#save();
    return true;
  }

  setEnabled(id, enabled) {
    if (!this.get(id)) return false;
    if (enabled) this.off.delete(id); else this.off.add(id);
    this.#save();
    return true;
  }

  // A shareable pack: { format, themes: [{ theme, words }] } (one theme, or all custom ones).
  export(id = null) {
    const themes = (id ? [this.get(id)].filter(Boolean) : this.list().filter((t) => t.custom)).map((t) => ({ theme: t.theme, words: t.words }));
    return { format: 'stream-board-games-words', v: 1, themes };
  }

  // Imports a shared pack (JSON from export(), or a single { theme, words }) or plain text:
  // first line = theme name (a leading "#" is fine), then words separated by new lines or commas.
  // Returns [{ theme, problems }] for every theme added.
  import(text, { theme: nameForText = null } = {}) {
    const src = String(text ?? '').trim();
    if (!src) throw new Error('Nothing to import.');
    let packs = null;
    if (src.startsWith('{') || src.startsWith('[')) {
      let data;
      try { data = JSON.parse(src); } catch { throw new Error('That file isn\'t valid JSON.'); }
      const list = Array.isArray(data) ? data : Array.isArray(data?.themes) ? data.themes : [data];
      packs = list.filter((p) => p && typeof p.theme === 'string' && Array.isArray(p.words));
      if (!packs.length) throw new Error('No themes found in that file.');
    } else {
      const lines = src.split(/\r?\n/);
      const name = nameForText ?? lines.shift().replace(/^#\s*/, '').trim();
      packs = [{ theme: name, words: lines.join('\n').split(/[\n,;]+/) }];
    }
    return packs.map((p) => this.add(p.theme, p.words));
  }
}
