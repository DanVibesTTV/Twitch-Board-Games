// The plaza city's street network as geometry: streets with smooth centre lines, junctions, the
// ways through them, and the lanes cars drive on. The layout itself is street-map.js, written from
// models-src/streets/street-plan.json (npm run streets:check -- --write). No three.js here:
// testable under node and reusable by another engine.
//
// Heights (y) are above the board's top face. Headings are radians about Y, 0 = facing +Z.

import MAP from './street-map.js';

export const CAR_LEN = 0.14;    // board units, the longest car (models are fitted to it)
export const LANE = 0.06;       // lane centre from the street's centre line
export const TUNNEL = 0.2;      // how far a car drives on past a portal before it is out of sight
const STEP = 0.03;              // between the points a street is sampled at
const SMOOTH = 0.05;            // headings are taken over this much street to each side

const lerp = (a, b, t) => a + (b - a) * t;

// A line of points ([{ x, y, z }]) that can be asked for the place `s` along it. Past its ends it
// goes on straight.
export function polyline(points) {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
  const len = at.at(-1);
  const pos = (s) => {
    let lo = 0, hi = points.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (at[mid] <= s) lo = mid; else hi = mid; }
    const t = (s - at[lo]) / (at[hi] - at[lo] || 1), [a, b] = [points[lo], points[hi]];
    // (heights stay level past the ends: a tunnel's floor)
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, Math.min(1, Math.max(0, t))), z: lerp(a.z, b.z, t) };
  };
  // Place and direction (unit vector dx, dz; slope dy per unit) at s.
  const on = (s) => {
    const p = pos(s), a = pos(s - SMOOTH), b = pos(s + SMOOTH);
    const d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { ...p, dx: (b.x - a.x) / d, dz: (b.z - a.z) / d, dy: (b.y - a.y) / d };
  };
  return { len, on };
}

// → { nodes: [{ id, x, y, z, portal, ends: [{ street, from (at the street's start?), dx, dz, cut }] }],
//     streets: [{ id, from, to (node numbers), width, oneWay, len, on(s), cut: [start, end] }] }
// dx, dz: the way a street leaves the node. cut: how far from the node it is clear of the others.
export function streetNet(map = MAP) {
  const ids = Object.keys(map.nodes);
  const nodes = ids.map((id) => {
    const [x, y, z] = map.nodes[id];
    return { id, x, y, z, portal: (map.portals ?? []).includes(id), ends: [] };
  });
  const streets = map.streets.map((s, id) => {
    const raw = polyline([map.nodes[s.from], ...(s.points ?? []), map.nodes[s.to]].map(([x, y, z]) => ({ x, y, z })));
    return { id, from: ids.indexOf(s.from), to: ids.indexOf(s.to), width: s.width, oneWay: !!s.oneWay, len: raw.len, on: raw.on, cut: [0, 0] };
  });
  for (const s of streets) {
    const a = s.on(0), b = s.on(s.len);
    nodes[s.from].ends.push({ street: s.id, from: true, dx: a.dx, dz: a.dz, cut: 0 });
    nodes[s.to].ends.push({ street: s.id, from: false, dx: -b.dx, dz: -b.dz, cut: 0 });
  }
  for (const n of nodes) for (const e of n.ends) {
    const h = streets[e.street].width / 2;
    for (const o of n.ends) {
      if (o === e) continue;
      const cos = e.dx * o.dx + e.dz * o.dz, sin = Math.abs(e.dx * o.dz - e.dz * o.dx);
      if (sin > 0.2) e.cut = Math.max(e.cut, (streets[o.street].width / 2 + h * cos) / sin);
    }
    streets[e.street].cut[e.from ? 0 : 1] = e.cut;
  }
  return { nodes, streets };
}

let shared = null;
export const theStreets = () => (shared ??= streetNet());

// Places along a street's edge or beside it: `side` 1 = to the right when going from its start,
// `off` from the centre line. rot turns a model's +Z to face the street.
export function beside(street, s, side, off) {
  const p = street.on(s);
  return { x: p.x - p.dz * side * off, y: p.y, z: p.z + p.dx * side * off, rot: Math.atan2(p.dz * side, -p.dx * side) };
}

// The network as directed lanes between junctions (right-hand traffic). All portals together are one
// junction, the tunnel: a car that drives into one comes out of another.
export function roadGraph(net = theStreets()) {
  const tunnel = net.nodes.findIndex((n) => n.portal);
  const nodes = net.nodes.map((n, i) => ({ x: n.x, z: n.z, tunnel: i === tunnel, gone: n.portal && i !== tunnel, out: [], in: [] }));
  const nodeOf = (i) => (net.nodes[i].portal ? tunnel : i);
  const lanes = [];
  for (const st of net.streets) {
    // where a lane stops short of each end: clear of the junction with the whole car
    const stop = [st.from, st.to].map((n, k) => (net.nodes[n].portal ? -TUNNEL : st.cut[k] + CAR_LEN / 2));
    const s0 = stop[0], s1 = st.len - stop[1], n = Math.max(2, Math.ceil((s1 - s0) / STEP));
    const line = (dir) => polyline(Array.from({ length: n + 1 }, (_, i) => beside(st, dir > 0 ? lerp(s0, s1, i / n) : lerp(s1, s0, i / n), dir, LANE)));
    const add = (dir) => {
      const { len, on } = line(dir);
      const lane = { id: lanes.length, street: st.id, from: nodeOf(dir > 0 ? st.from : st.to), to: nodeOf(dir > 0 ? st.to : st.from), len, on };
      lanes.push(lane);
      nodes[lane.from].out.push(lane.id);
      nodes[lane.to].in.push(lane.id);
    };
    add(1);
    if (!st.oneWay) add(-1);
  }
  return { nodes, lanes };
}
