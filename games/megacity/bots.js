// Bot difficulty and personalities for the lobby. The streamer picks the difficulty (!bg botlevel,
// saved through core/storage.js); each game draws a personality per seat, so bots don't all play
// alike. prepare() puts both into the game's rules (botPersonas), which travel to WiFi phones and
// into saved games. The numbers behind them: BOT_FOCUS, BOT_STYLE and BOT_LEVEL in logic.js.
import { storage } from '../../core/storage.js';
import { BOT_FOCUS, BOT_STYLE, BOT_LEVEL } from './logic.js';

const KEY = 'boardgames.megacity.settings';
const LEVELS = Object.keys(BOT_LEVEL); // easy, normal, hard
const COLORS = { easy: '#4ade80', normal: '#ffcf5a', hard: '#f87171' };

function level() {
  try {
    const l = JSON.parse(storage.getItem(KEY) ?? '{}')?.botLevel;
    return LEVELS.includes(l) ? l : 'normal';
  } catch { return 'normal'; }
}

// One personality per game seat (any seat can become a bot when its player leaves), all different.
export function drawPersonas(count, botLevel, random = Math.random) {
  const all = Object.keys(BOT_FOCUS).flatMap((focus) => Object.keys(BOT_STYLE).map((style) => ({ focus, style, level: botLevel })));
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all.slice(0, count);
}

export async function prepare({ manifest, rules }) {
  rules.botPersonas ??= drawPersonas(manifest.players.max, level());
  return null;
}

export function lobbyInfo() {
  const l = level();
  return {
    chips: [{ color: COLORS[l], label: `Bots: ${l}`, cmd: '!bg botlevel next' }],
    note: 'Mods: !bg botlevel easy|normal|hard.',
  };
}

// !bg botlevel easy|normal|hard, or next (the lobby chip on phones and in the dock)
export function adminCommand(sub, arg, { say, prefix: p, refresh }) {
  if (sub !== 'botlevel') return false;
  let l = String(arg ?? '').trim().toLowerCase();
  if (l === 'next') l = LEVELS[(LEVELS.indexOf(level()) + 1) % LEVELS.length];
  if (!LEVELS.includes(l)) { say(`Megacity bots: ${level()}. Change with ${p}bg botlevel easy | normal | hard.`); return true; }
  try { storage.setItem(KEY, JSON.stringify({ botLevel: l })); } catch { /* not saved */ }
  say(`Megacity bots: ${l}.`);
  refresh();
  return true;
}
