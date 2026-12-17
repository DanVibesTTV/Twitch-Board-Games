// Glyph Hunt add-on entry. The core imports this lazily.
// Settings the streamer picks in the lobby (theme, difficulty) are saved through core/storage.js
// and reach the game through prepare() → ctx, which also travels to WiFi phones (lan hook).
import { storage } from '../../core/storage.js';
import { WordListStore } from '../../core/words/index.js';
import { DIFFICULTY_DIRS } from './grid.js';

export { createGame } from './logic.js';
export { createRenderer } from './renderer.js';
export { alerts } from './alerts.js'; // Lumia Stream / Streamer.bot alerts

const KEY = 'boardgames.glyph.settings';
const DEFAULTS = { theme: 'random', difficulty: 'normal' }; // theme: 'random' | 'custom' | a theme id

let store = null;
const words = () => (store ??= new WordListStore());

function settings() {
  try {
    const s = JSON.parse(storage.getItem(KEY) ?? '{}');
    return { ...DEFAULTS, ...(s && typeof s === 'object' ? s : {}) };
  } catch { return { ...DEFAULTS }; }
}
function saveSettings(s) {
  try { storage.setItem(KEY, JSON.stringify(s)); } catch { /* not saved */ }
}

// Themes a game may use with the current settings (falls back to everything when the choice is gone).
function pool(s = settings()) {
  const all = words().playable();
  if (s.theme === 'custom') {
    const own = all.filter((t) => t.custom);
    return { themes: own.length ? own : all, fallback: !own.length };
  }
  if (s.theme !== 'random') {
    const one = all.find((t) => t.id === s.theme);
    return { themes: one ? [one] : all, fallback: !one };
  }
  return { themes: all, fallback: false };
}

export function preload() {
  store = new WordListStore(); // pick up themes edited since the last game
}

export async function prepare() {
  const s = settings();
  const { themes } = pool(s);
  return {
    difficulty: DIFFICULTY_DIRS[s.difficulty] ? s.difficulty : 'normal',
    themeId: themes.length === 1 ? themes[0].id : null,
    themes: themes.map((t) => ({ id: t.id, theme: t.theme, words: t.words })),
  };
}

// WiFi: the host's theme list (it may hold the streamer's own themes) goes to the other phones.
export const lan = {
  spec: (ctx) => ctx ?? null,
  clientCtx: (spec) => spec ?? null,
};

export function lobbyInfo() {
  const s = settings();
  const { themes, fallback } = pool(s);
  const own = words().list().filter((t) => t.custom).length;
  const themeLabel = s.theme === 'random' ? `🎲 Random themes (${themes.length})`
    : s.theme === 'custom' ? `⭐ Your own themes (${themes.length})` : `🏷️ ${themes[0]?.theme ?? s.theme}`;
  return {
    // `cmd`: tappable on phones/tablets and clickable in the streamer dock (cycles the setting).
    chips: [
      { color: '#22d3ee', label: themeLabel, cmd: '!bg theme next' },
      { color: s.difficulty === 'easy' ? '#4ade80' : s.difficulty === 'hard' ? '#f87171' : '#ffcf5a', label: `Difficulty: ${s.difficulty}`, cmd: '!bg difficulty next' },
    ],
    note: `${fallback ? 'The chosen theme isn\'t available any more — random themes are used. ' : ''}${own ? `${own} theme${own === 1 ? '' : 's'} of your own. ` : ''}Mods: !bg theme <name|random|custom>, !bg difficulty easy|normal|hard.`,
  };
}

// !bg theme                       → current choice + how to change it
// !bg theme random|custom|<name>  → random curated + own themes / only your own / always this one
// !bg themes                      → some theme names
// !bg difficulty easy|normal|hard → directions words may run in (and bot pace)
// !bg difficulty next / !bg theme next → cycle (the lobby chips on phones and in the dock use these)
export function adminCommand(sub, arg, { say, prefix: p, refresh }) {
  const s = settings();
  if (sub === 'difficulty') {
    let d = String(arg ?? '').trim().toLowerCase();
    if (d === 'next') { const order = ['easy', 'normal', 'hard']; d = order[(order.indexOf(s.difficulty) + 1) % order.length]; }
    if (!DIFFICULTY_DIRS[d]) { say(`Glyph Hunt difficulty: ${s.difficulty}. Change with ${p}bg difficulty easy (→ ↓) | normal (+ diagonals) | hard (+ backwards).`); return true; }
    saveSettings({ ...s, difficulty: d });
    say(`Glyph Hunt difficulty: ${d}.`);
    refresh();
    return true;
  }
  if (sub === 'themes') {
    const list = words().playable();
    say(`Glyph Hunt themes (${list.length}): ${list.slice(0, 12).map((t) => t.theme).join(', ')}${list.length > 12 ? ', …' : ''}. Pick with ${p}bg theme <name>.`);
    return true;
  }
  if (sub !== 'theme') return false;
  let want = String(arg ?? '').trim().toLowerCase();
  if (want === 'next') {
    // random → your own themes (if any) → random; a single picked theme goes back to random
    want = s.theme === 'random' && words().playable({ onlyCustom: true }).length ? 'custom' : 'random';
  }
  if (!want) {
    const cur = s.theme === 'random' || s.theme === 'custom' ? s.theme : words().get(s.theme)?.theme ?? s.theme;
    say(`Glyph Hunt theme: ${cur}. Change with ${p}bg theme random | custom | <theme name> (${p}bg themes lists some).`);
    return true;
  }
  if (want === 'random' || want === 'custom') {
    if (want === 'custom' && !words().playable({ onlyCustom: true }).length) { say('No themes of your own with enough words yet (6+) — add some in the word list editor.'); return true; }
    saveSettings({ ...s, theme: want });
    say(want === 'random' ? 'Glyph Hunt picks a random theme for every grid.' : 'Glyph Hunt uses only your own themes.');
    refresh();
    return true;
  }
  const list = words().playable();
  const hit = list.find((t) => t.id === want || t.theme.toLowerCase() === want)
    ?? list.find((t) => t.theme.toLowerCase().includes(want));
  if (!hit) { say(`No theme matches "${arg}". ${p}bg themes lists some.`); return true; }
  saveSettings({ ...s, theme: hit.id });
  say(`Glyph Hunt theme: ${hit.theme} (every grid).`);
  refresh();
  return true;
}
