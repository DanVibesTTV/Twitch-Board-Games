// Where the plaza city's street furniture stands: streetlights along the streets, traffic lights
// at the junctions, posters along the kerbs, path lights in front of the lots. Pure layout (no
// three.js), shared by city-props.js and the tests. The streets are in street-net.js.
//
// Rotations turn a model that faces +Z (light arms, poster fronts) to face the street. y is the
// street's height above the board's top face.

import { PLOTS } from './skyline-plan.js';
import { theStreets, beside } from './street-net.js';

export const KERB = 0.02;       // just off the pavement: posters
const CORNER = 0.03;            // clear of a junction

// The dice roll in along these lines and must not run into anything tall (renderer.js: they rest at
// x ±0.75, z 0.6 and start 2.5 further out, 2 towards the camera).
const ROLL = [-1, 1].map((s) => [s * 3.25, 2.6, s * 0.75, 0.6]);
const ROLL_CLEAR = 0.6;
function inRoll({ x, z }) {
  return ROLL.some(([x1, z1, x2, z2]) => {
    const dx = x2 - x1, dz = z2 - z1;
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - x1 - dx * t, z - z1 - dz * t) < ROLL_CLEAR;
  });
}

// The streets furniture may stand on, each with the stretch between its junctions. Not the ramps:
// the megastructure grows over them.
const open = () => {
  const { nodes, streets } = theStreets();
  return streets.filter((s) => !nodes[s.from].portal && !nodes[s.to].portal)
    .map((s) => ({ s, a: s.cut[0] + CORNER, b: s.len - s.cut[1] - CORNER, h: s.width / 2 }));
};

// Streetlights: about one every 0.9 along each street, alternating sides, arms over the street.
export function lightSpots() {
  const out = [];
  let n = 0;
  for (const { s, a, b, h } of open()) {
    if (b - a < 0.6) continue;
    const count = Math.max(1, Math.round((b - a) / 0.9));
    for (let k = 0; k < count; k++) out.push({ ...beside(s, a + (k + 0.5) / count * (b - a), n++ % 2 ? 1 : -1, h - 0.004), street: s.id });
  }
  return out.filter((p) => !inRoll(p));
}

// Traffic lights at junctions of three or more streets, for the streets that run along Z (seen
// broadside by the camera): on the corner to the right of a car that leaves by it, hanging over it (the
// model's pole is at its left end).
export function trafficLightSpots() {
  const { nodes, streets } = theStreets();
  const out = [];
  nodes.forEach((n, node) => {
    if (n.ends.length < 3) return;
    for (const e of n.ends) {
      if (Math.abs(e.dz) < 0.7) continue;
      const s = streets[e.street], along = e.cut + 0.012, at = e.from ? along : s.len - along, dir = e.from ? 1 : -1;
      const p = beside(s, at, dir, s.width / 2 + 0.012), d = s.on(at);
      out.push({ x: p.x, y: p.y, z: p.z, rot: Math.atan2(d.dx * dir, d.dz * dir), node });
    }
  });
  return out.filter((p) => !inRoll(p));
}

// Half the ground a lot takes, for keeping things clear of it.
const lotRadius = (p) => (p.kind === 'snap' ? 0.42 : 0.62);

// Kerb slots along the streets (both sides, every 0.14), clear of the lots, the other streets, the
// given busy spots ({ x, z, r }) and the junctions. Each: { x, y, z, rot (faces the street), street }.
export function kerbSlots(busy = []) {
  const avoid = [...PLOTS.map((p) => ({ x: p.x, z: p.z, r: lotRadius(p) })), ...busy];
  const out = [];
  for (const { s, a, b, h } of open()) {
    const len = b - a - 0.14;
    if (len < 0.3) continue;
    const count = Math.floor(len / 0.14);
    for (const side of [-1, 1]) for (let k = 0; k < count; k++) {
      const p = beside(s, a + 0.07 + (k + 0.5) / count * len, side, h + KERB);
      if (avoid.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < q.r) || inRoll(p)) continue;
      out.push({ ...p, street: s.id });
    }
  }
  return out;
}

// Path lights in front of a lot: a pair on each side of its frontage on the nearest street.
export function pathLightSpots(plot) {
  const p = PLOTS[plot];
  let best = null;
  for (const { s, a, b, h } of open()) for (let at = a; at <= b; at += 0.04) {
    const q = s.on(at), d = Math.hypot(p.x - q.x, p.z - q.z);
    if (!best || d < best.d) best = { s, a, b, h, at, d, side: Math.sign((p.x - q.x) * -q.dz + (p.z - q.z) * q.dx) };
  }
  if (!best || best.d > 0.95) return [];
  const { s, a, b, h, at, side } = best;
  return [-0.24, -0.12, 0.12, 0.24].map((d) => at + d).filter((v) => v > a && v < b)
    .map((v) => beside(s, v, side, h + 0.008)).filter((q) => !inRoll(q));
}
