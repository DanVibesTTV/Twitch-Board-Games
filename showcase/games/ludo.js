// Ludo adapter for the Rules showcase and the rules presenter (contract: showcase/README.md).
// Board and rules come from the game's own modules, so the showcase follows the game.

import { START_OFFSET, SAFE_SQUARES } from '../../games/ludo/logic.js';
import { drawBoard, TRACK, HOME_LANE, YARD, COLORS, GRID } from '../../games/ludo/board.js';
import { rulebook, COLOR_IDS, COLOR_NAMES } from '../../games/ludo/rules.js';

const uv = ([c, r]) => [c / GRID, r / GRID];
const cell = ([c, r]) => [[c, r], [c + 1, r], [c + 1, r + 1], [c, r + 1]].map(uv);
const TRACK_ACCENT = '#a21caf'; // plain track squares: a magenta that reads on the light board
const HOME_TRI = {
  red: [[6, 6], [6, 9], [7.5, 7.5]],
  green: [[6, 6], [9, 6], [7.5, 7.5]],
  yellow: [[9, 6], [9, 9], [7.5, 7.5]],
  blue: [[6, 9], [9, 9], [7.5, 7.5]],
};
const startOf = Object.fromEntries(Object.entries(START_OFFSET).map(([c, i]) => [i, c]));

export const name = 'Ludo';
export const manifest = new URL('../../games/ludo/manifest.json', import.meta.url).href;
// The square board already fills the view: pages only spotlight, they don't zoom.
export const view = { maxZoom: 1 };

export const pickModes = [
  { id: 'square', label: 'Square' },
  { id: 'color', label: 'Colour' },
];

export function build(rules = {}) {
  const book = rulebook(rules);
  const texture = drawBoard(2048);

  const regions = new Map();
  const add = (key, poly, extra = {}) => regions.set(key, { key, poly, clickable: true, ...extra });
  TRACK.forEach((sq, i) => add(`t:${i}`, cell(sq)));
  for (const c of COLOR_IDS) {
    HOME_LANE[c].forEach((sq, k) => add(`l:${c}:${k}`, cell(sq)));
    const [x, y] = YARD[c];
    add(`y:${c}`, [[x + 0.15, y + 0.15], [x + 5.85, y + 0.15], [x + 5.85, y + 5.85], [x + 0.15, y + 5.85]].map(uv));
    add(`h:${c}`, HOME_TRI[c].map(uv));
  }

  const groups = new Map();
  for (const c of COLOR_IDS) {
    const lane = HOME_LANE[c].map((_, k) => `l:${c}:${k}`);
    groups.set(`color:${c}`, { label: COLOR_NAMES[c], color: COLORS[c], keys: [`y:${c}`, `t:${START_OFFSET[c]}`, ...lane, `h:${c}`] });
    groups.set(`lane:${c}`, { label: `${COLOR_NAMES[c]} home lane`, color: COLORS[c], keys: lane });
  }
  groups.set('safe', { label: 'Safe squares', color: '#0ea5e9', keys: [...SAFE_SQUARES].map((i) => `t:${i}`) });
  groups.set('track', { label: 'Track', color: TRACK_ACCENT, keys: TRACK.map((_, i) => `t:${i}`) });

  const legend = [
    { title: 'Colours', items: COLOR_IDS.map((c) => ({ group: `color:${c}`, label: COLOR_NAMES[c], color: COLORS[c] })) },
    { title: 'Board', items: [
      { group: 'track', label: 'Track (52 squares)', color: TRACK_ACCENT },
      ...(book.rules.safeSquares ? [{ group: 'safe', label: 'Safe squares', color: '#0ea5e9' }] : []),
    ] },
  ];

  // The colour a single region belongs to (yard, start, lane, home), if any.
  function colorOfKey(key) {
    const [kind, a] = key.split(':');
    if (kind === 't') return startOf[a] ?? null;
    return kind === 'y' || kind === 'h' || kind === 'l' ? a : null;
  }
  const keyColor = (key) => COLORS[colorOfKey(key)] ?? TRACK_ACCENT;

  function pick(key, mode) {
    const c = colorOfKey(key);
    if (mode === 'color' && c) return { group: `color:${c}` };
    return { key }; // the colour comes from the swatch the streamer picked
  }

  function info(h) {
    if (h.group?.startsWith('color:')) return book.color(h.group.slice(6));
    if (h.group?.startsWith('lane:')) return { ...book.lane(h.group.slice(5), 0), subtitle: '5 squares to the centre' };
    if (h.group === 'safe') return book.chapters.find((c) => c.id === 'safe') && { title: 'Safe squares', subtitle: 'Stars and start squares', text: book.chapters.find((c) => c.id === 'safe').text, table: null };
    if (h.group === 'track') return { title: 'Track', subtitle: '52 squares, clockwise', text: book.chapters.find((c) => c.id === 'board').text, table: null };
    const [kind, a, b] = (h.key ?? '').split(':');
    if (kind === 't') return book.track(Number(a));
    if (kind === 'l') return book.lane(a, Number(b));
    if (kind === 'y') return book.yard(a);
    if (kind === 'h') return book.home(a);
    return null;
  }

  // A chapter focus → highlights (each with the colour it glows in).
  function focus(f = {}) {
    const out = [];
    for (const c of f.colors ?? []) out.push({ group: `color:${c}` });
    for (const c of f.yards ?? []) out.push({ key: `y:${c}`, color: COLORS[c] });
    for (const c of f.starts ?? []) out.push({ key: `t:${START_OFFSET[c]}`, color: COLORS[c] });
    for (const c of f.lanes ?? []) out.push({ group: `lane:${c}` });
    for (const c of f.homes ?? []) out.push({ key: `h:${c}`, color: COLORS[c] });
    const starts = new Set(out.filter((h) => h.key?.startsWith('t:')).map((h) => h.key));
    for (const i of f.track ?? []) if (!starts.has(`t:${i}`)) out.push({ key: `t:${i}`, color: SAFE_SQUARES.has(i) && book.rules.safeSquares && (f.track?.length ?? 0) < 52 ? '#0ea5e9' : keyColor(`t:${i}`) });
    return out;
  }

  return { texture, regions, groups, legend, rulebook: book, info, focus, pick };
}
