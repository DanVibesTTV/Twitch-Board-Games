// Geometry of the ring between the squares and the centre of the board, where the type networks
// and the commercial buildings stand. No drawing here.
import * as THREE from 'three';
import { R_IN } from './board.js';

export const TOP = 0.402;                // the board's top face (renderer: THICK + BEVEL + 0.002)
export const C8 = Math.cos(Math.PI / 8);
export const V0 = Math.PI / 2 - Math.PI / 8; // angle of octagon vertex 0 (board.js vAngle(0))
const CORNER_F = 0.15;                   // board.js: share of an edge taken by each corner square
export const AP_IN = R_IN * C8;                 // apothem of the squares' inner edge (≈ 6.54)

// Lane centre lines (apothem) and heights. The centre panel reaches z ≈ 5.26 on the camera side,
// so the innermost lane (data, ≈ 5.36) stays clear of it.
export const LANES = {
  transit: { ap: AP_IN - 0.32, y: 0.42 },
  food: { ap: AP_IN - 0.70, y: 0.012, half: 0.22 },
  cyber: { ap: AP_IN - 1.03, y: 0.1 },
  data: { ap: AP_IN - 1.18, y: 0.014 },
};

export const vAngle = (k) => V0 + (((k % 8) + 8) % 8) * Math.PI / 4;
export const wrap = (u) => ((u % 1) + 1) % 1;

// Point at lap position u (0..1, the way the squares count up) on the octagon with apothem ap.
// round > 0: the octagon's corners are arcs of that radius.
export function lanePt(ap, u, y = 0, round = 0) {
  const r = ap / C8;
  const e = wrap(u) * 8;
  const k = Math.floor(e), t = e - k;
  if (round > 0) {
    const E = 2 * ap * Math.tan(Math.PI / 8);      // edge length
    const d = round * Math.tan(Math.PI / 8);       // where the arc meets the edge, from the corner
    const a0 = t * E;
    const vk = a0 < d ? k : E - a0 < d ? k + 1 : null;
    if (vk != null) {
      const va = vAngle(vk);
      const phi = ((vk === k ? a0 : a0 - E) / d) * (Math.PI / 8);
      const cr = (ap - round) / C8;                // distance of the arc's centre from the middle
      return new THREE.Vector3(cr * Math.cos(va) + round * Math.cos(va + phi), TOP + y, cr * Math.sin(va) + round * Math.sin(va + phi));
    }
  }
  const a = vAngle(k), b = vAngle(k + 1);
  return new THREE.Vector3(r * (Math.cos(a) + (Math.cos(b) - Math.cos(a)) * t), TOP + y, r * (Math.sin(a) + (Math.sin(b) - Math.sin(a)) * t));
}

// Lap position of property square i (the middle of its edge slot).
export function squareU(i) {
  const k = Math.floor(i / 5), j = (i % 5) - 1;
  const w = (1 - 2 * CORNER_F) / 4;
  return (k + CORNER_F + (j + 0.5) * w) / 8;
}
