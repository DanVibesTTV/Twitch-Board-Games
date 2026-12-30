// Megacity Tycoon adapter for the Rules showcase. Everything comes from the game's own modules
// (board geometry, board texture, rules data), so the showcase follows the game when it changes.
//
// Adapter contract (see showcase/README.md):
//   name, manifest            game name and manifest URL (modes come from there)
//   build(rules)              → { texture, regions, legend, rulebook, info(key), focus(f), pick(key, mode) }
// Region polygons are in texture space, 0–1 on both axes.

import { DISTRICTS, TYPES, TYPE_NAMES, SQUARES, DISTRICT_SQUARES, TYPE_SQUARES } from '../../games/megacity/logic.js';
import { drawBoard, squarePolygon, WORLD, R_OUT, R_BOARD, DISTRICT_COLORS, TYPE_COLORS } from '../../games/megacity/board.js';
import { rulebook } from '../../games/megacity/rules.js';

const uv = ([x, z]) => [x / WORLD + 0.5, z / WORLD + 0.5];

export const name = 'Megacity Tycoon';
export const manifest = new URL('../../games/megacity/manifest.json', import.meta.url).href;

// The 3D models' credits (linked in the showcase).
export const credits = new URL('../../games/megacity/credits.html', import.meta.url).href;

// How a click resolves in each pick mode.
export const pickModes = [
  { id: 'square', label: 'Square' },
  { id: 'district', label: 'District' },
  { id: 'type', label: 'Type' },
];

export function build(rules = {}) {
  const book = rulebook(rules);
  const texture = drawBoard({ px: 2560, trading: book.rules.trading });

  const regions = new Map();
  for (const q of SQUARES) {
    regions.set(`sq:${q.i}`, { key: `sq:${q.i}`, kind: 'square', poly: squarePolygon(q.i).map(uv), clickable: true });
  }
  // The rim strip beside each district carries its name plate: clicking it picks the district.
  const rimDepth = (R_BOARD - R_OUT) * Math.cos(Math.PI / 8);
  DISTRICTS.forEach((_, d) => {
    const p1 = squarePolygon(d * 5 + 1)[0], p2 = squarePolygon(d * 5 + 4)[1];
    const m = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
    const len = Math.hypot(m[0], m[1]);
    const o = [m[0] / len * rimDepth, m[1] / len * rimDepth];
    const poly = [p1, p2, [p2[0] + o[0], p2[1] + o[1]], [p1[0] + o[0], p1[1] + o[1]]];
    regions.set(`rim:${d}`, { key: `rim:${d}`, kind: 'rim', poly: poly.map(uv), clickable: true, hidden: true });
  });

  // Groups: what a district or type key expands to, and the colour it glows in.
  const groups = new Map();
  DISTRICTS.forEach((d, n) => groups.set(`district:${n}`, { label: d.name, color: DISTRICT_COLORS[n], keys: [...DISTRICT_SQUARES[n].map((i) => `sq:${i}`), `rim:${n}`] }));
  TYPES.forEach((t) => groups.set(`type:${t}`, { label: TYPE_NAMES[t], color: TYPE_COLORS[t], keys: TYPE_SQUARES[t].map((i) => `sq:${i}`) }));

  const legend = [
    { title: 'Districts', items: DISTRICTS.map((d, n) => ({ group: `district:${n}`, label: `${d.name} · ${d.price}`, color: DISTRICT_COLORS[n] })) },
    { title: 'Types', items: TYPES.map((t) => ({ group: `type:${t}`, label: TYPE_NAMES[t], color: TYPE_COLORS[t] })) },
  ];

  // A click on a region → the highlight it makes in this pick mode.
  function pick(regionKey, mode) {
    if (regionKey.startsWith('rim:')) return { group: `district:${regionKey.slice(4)}` };
    const i = Number(regionKey.slice(3));
    const q = SQUARES[i];
    if (q.kind === 'property' && mode === 'district') return { group: `district:${q.district}` };
    if (q.kind === 'property' && mode === 'type') return { group: `type:${q.type}` };
    return { key: regionKey };
  }

  // Info panel content for a highlight.
  function info(h) {
    if (h.group?.startsWith('district:')) return book.district(Number(h.group.slice(9)));
    if (h.group?.startsWith('type:')) return book.type(h.group.slice(5));
    if (h.key?.startsWith('sq:')) return book.square(Number(h.key.slice(3)));
    return null;
  }

  // A chapter focus → highlights.
  function focus(f = {}) {
    const out = [];
    for (const d of f.districts ?? []) out.push({ group: `district:${d}` });
    for (const t of f.types ?? []) out.push({ group: `type:${t}` });
    for (const i of f.squares ?? []) out.push({ key: `sq:${i}` });
    return out;
  }

  return { texture, regions, groups, legend, rulebook: book, info, focus, pick };
}
