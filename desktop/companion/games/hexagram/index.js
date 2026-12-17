// Hexagram add-on entry. The core imports this lazily (the dictionary comes with logic.js).
// Lobby setting: words per game (Hive Mind) / best of (Team Duel), saved through core/storage.js.
import { storage } from '../../core/storage.js';

export { createGame } from './logic.js';
export { createRenderer } from './renderer.js';
export { alerts } from './alerts.js'; // Lumia Stream / Streamer.bot alerts

const KEY = 'boardgames.hexagram.settings';
const CHOICES = [3, 5];
function settings() {
  try { const s = JSON.parse(storage.getItem(KEY) ?? '{}'); return { words: CHOICES.includes(s?.words) ? s.words : 3 }; } catch { return { words: 3 }; }
}
function save(s) { try { storage.setItem(KEY, JSON.stringify(s)); } catch { /* not saved */ } }

export async function prepare() { return { words: settings().words }; }

// WiFi phones get the same setting; the dictionary they build themselves.
export const lan = { spec: (ctx) => ctx ?? null, clientCtx: (spec) => spec ?? null };

export function lobbyInfo() {
  const n = settings().words;
  return {
    // `cmd`: tappable on phones/tablets and clickable in the streamer dock
    chips: [{ color: '#a970ff', label: `${n} words · best of ${n}`, cmd: '!bg words next' }],
    note: 'Mods: !bg words 3|5 (Hive Mind: words per game, Team Duel: best of).',
  };
}

// !bg words 3|5|next
export function adminCommand(sub, arg, { say, prefix: p, refresh }) {
  if (sub !== 'words') return false;
  const s = settings();
  let n = String(arg ?? '').trim().toLowerCase();
  n = n === 'next' ? CHOICES[(CHOICES.indexOf(s.words) + 1) % CHOICES.length] : Number(n);
  if (!CHOICES.includes(n)) { say(`Hexagram: ${s.words} words per game. Change with ${p}bg words 3 | 5.`); return true; }
  save({ ...s, words: n });
  say(`Hexagram: ${n} words per game (Team Duel: best of ${n}).`);
  refresh();
  return true;
}
