// Street traffic for the plaza city: cars that drive the street network (street-net.js)
// on the right-hand lane and never run into each other. No three.js here (testable under node,
// reusable by another engine); city-life.js puts models on the positions.
//
// How nobody crashes:
//   - on a lane, a car keeps at least GAP behind the car ahead of it (also while that car is
//     still crossing the junction it just entered)
//   - a junction holds one car at a time, and a car only enters it when the lane it will leave
//     by has room for it, so it never stops inside a junction (and junctions can't jam each
//     other)
//
//   const t = createTraffic({ count: 6, seed: 1 });
//   t.step(dt);                  // seconds
//   t.cars → [{ id, x, y, z, heading, pitch, hidden }]   y above the board's top face; heading: radians
//            about Y, 0 = facing +Z; pitch: radians, nose up; hidden: inside the megastructure's tunnel
//   t.add() → a new car (on a free lane) or null;  t.remove() → the last car, taken away

import { roadGraph, CAR_LEN } from './street-net.js';

export { roadGraph, CAR_LEN };
export const GAP = CAR_LEN + 0.035;     // centre to centre, nose to tail plus a little
const TUNNEL_LEN = 1.6;                 // from portal to portal, out of sight
const ACCEL = 0.6;                      // units/s²
const TURN_SPEED = 0.55;                // share of top speed inside a junction

// The way through a junction from lane a's end to lane b's start: a cubic Bézier.
function junctionPath(a, b) {
  const A = a.on(a.len), B = b.on(0);
  const p0 = [A.x, A.z], p3 = [B.x, B.z];
  // handles by the distance between the lanes; U-turns swing wider
  const k = Math.max(CAR_LEN / 2, Math.hypot(B.x - A.x, B.z - A.z) * (A.dx * B.dx + A.dz * B.dz < -0.5 ? 1.2 : 0.4));
  const p1 = [p0[0] + A.dx * k, p0[1] + A.dz * k], p2 = [p3[0] - B.dx * k, p3[1] - B.dz * k];
  const at = (t) => {
    const u = 1 - t;
    const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    const d = [-3 * u * u, 3 * u * u - 6 * u * t, 6 * u * t - 3 * t * t, 3 * t * t];
    const P = [p0, p1, p2, p3];
    return {
      x: P.reduce((s, p, i) => s + p[0] * w[i], 0), z: P.reduce((s, p, i) => s + p[1] * w[i], 0),
      hx: P.reduce((s, p, i) => s + p[0] * d[i], 0), hz: P.reduce((s, p, i) => s + p[1] * d[i], 0),
    };
  };
  // arc-length table so cars move at an even speed
  const N = 24, table = [0];
  let prev = at(0), len = 0;
  for (let i = 1; i <= N; i++) { const p = at(i / N); len += Math.hypot(p.x - prev.x, p.z - prev.z); table.push(len); prev = p; }
  const pos = (s) => {
    let i = 1;
    while (i < N && table[i] < s) i++;
    const t = (i - 1 + Math.min(1, Math.max(0, (s - table[i - 1]) / ((table[i] - table[i - 1]) || 1)))) / N;
    return { ...at(t), y: A.y + (B.y - A.y) * t };
  };
  return { len, pos };
}

// Small seeded random numbers (mulberry32).
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createTraffic({ count = 4, seed = 1, speed = 0.42, graph = roadGraph() } = {}) {
  const { nodes, lanes } = graph;
  const rand = rng(seed);
  const paths = new Map(); // "a>b" → junction path
  const pathOf = (a, b) => {
    const k = `${a}>${b}`;
    if (!paths.has(k)) paths.set(k, nodes[lanes[a].to].tunnel ? { len: TUNNEL_LEN, hidden: true } : junctionPath(lanes[a], lanes[b]));
    return paths.get(k);
  };
  const busy = new Map(); // junction node → car inside it
  const cars = [];

  function pickNext(laneId) {
    const L = lanes[laneId];
    const outs = nodes[L.to].out;
    const fwd = outs.filter((o) => lanes[o].street !== L.street); // (two streets may join the same junctions)
    const pool = fwd.length ? fwd : outs; // U-turn only at a dead end
    return pool[Math.floor(rand() * pool.length)];
  }
  // Cars spread over the longest lanes to start, one per lane.
  const starts = lanes.filter((l) => l.len >= GAP).sort((a, b) => b.len - a.len || a.id - b.id);
  for (let i = 0; i < Math.min(count, starts.length); i++) {
    const lane = starts[(i * 7) % starts.length];
    if (cars.some((c) => c.lane === lane.id)) continue;
    cars.push({ id: i, lane: lane.id, s: lane.len * (0.3 + 0.4 * rand()), v: 0, top: speed * (0.85 + 0.3 * rand()), next: pickNext(lane.id), j: null, x: 0, y: 0, z: 0, heading: 0, pitch: 0, hidden: false });
  }

  // How far along its lane the car may go: behind the car ahead, or the stop line.
  function limitOf(car) {
    const L = lanes[car.lane];
    let lim = L.len;
    for (const o of cars) {
      if (o === car) continue;
      // a car still on my lane ahead of me, or one crossing the junction out of my lane
      const os = o.lane === car.lane ? (o.j ? L.len + o.j.s : o.s) : null;
      if (os != null && os > car.s - 1e-9 && o !== car) lim = Math.min(lim, os - GAP);
    }
    return lim;
  }
  // Can the car at its stop line enter the junction now?
  function mayEnter(car) {
    const node = lanes[car.lane].to;
    if (busy.has(node)) return false;
    const room = cars.every((o) => o === car || o.lane !== car.next || o.j || o.s >= GAP);
    // nobody may be crossing out of the lane I'm going to... (they would be busy here anyway)
    return room;
  }

  function stepCar(car, dt) {
    const want = car.j ? car.top * TURN_SPEED : car.top;
    if (car.j) {
      car.v = Math.min(want, car.v + ACCEL * dt);
      car.j.s += car.v * dt;
      if (car.j.s >= car.j.path.len) {
        busy.delete(car.j.node);
        const over = car.j.s - car.j.path.len;
        car.lane = car.next;
        car.s = Math.min(over, Math.max(0, limitOf({ ...car, j: null, s: 0 })));
        car.j = null;
        car.next = pickNext(car.lane);
      }
      return;
    }
    const L = lanes[car.lane];
    let lim = limitOf(car);
    const atStop = car.s >= L.len - 1e-6;
    if (atStop && lim >= L.len - 1e-6 && mayEnter(car)) {
      const node = L.to;
      busy.set(node, car);
      car.j = { node, s: 0, path: pathOf(car.lane, car.next) };
      return;
    }
    // brake so as to stop at the limit
    const room = Math.max(0, lim - car.s);
    const vStop = Math.sqrt(2 * ACCEL * 1.5 * room);
    car.v = Math.min(want, vStop, car.v + ACCEL * dt);
    car.s = Math.min(lim, car.s + car.v * dt, L.len);
    if (car.s < 0) car.s = 0;
    if (lim <= car.s + 1e-9) car.v = Math.min(car.v, 0.02);
  }

  function place(car) {
    const path = car.j?.path;
    car.hidden = !!path?.hidden;
    if (path && !car.hidden) {
      const p = path.pos(car.j.s);
      Object.assign(car, { x: p.x, y: p.y, z: p.z, heading: Math.atan2(p.hx, p.hz), pitch: 0 });
      return;
    }
    // (in the tunnel: where it will come out)
    const p = car.hidden ? lanes[car.next].on(0) : lanes[car.lane].on(car.s);
    Object.assign(car, { x: p.x, y: p.y, z: p.z, heading: Math.atan2(p.dx, p.dz), pitch: Math.atan(p.dy) });
  }

  // A new car on an empty lane (null if none is free), or the last car taken off the street.
  let nextId = cars.length;
  function add() {
    const free = starts.filter((l) => !cars.some((c) => c.lane === l.id || (c.j && c.next === l.id)));
    if (!free.length) return null;
    const lane = free[Math.floor(rand() * free.length)];
    const car = { id: nextId++, lane: lane.id, s: lane.len * 0.5, v: 0, top: speed * (0.85 + 0.3 * rand()), next: pickNext(lane.id), j: null, x: 0, y: 0, z: 0, heading: 0, pitch: 0, hidden: false };
    cars.push(car);
    place(car);
    return car;
  }
  function remove() {
    const car = cars.pop();
    if (car?.j) busy.delete(car.j.node);
    return car ?? null;
  }

  const api = {
    cars,
    graph,
    add,
    remove,
    step(dt) {
      // small fixed steps keep the gaps exact at any frame rate
      for (let left = Math.min(dt, 0.5); left > 1e-6; left -= 1 / 60) {
        const h = Math.min(1 / 60, left);
        // leaders first: furthest along their lane
        const order = [...cars].sort((a, b) => (b.j ? 1e3 + b.j.s : b.s) - (a.j ? 1e3 + a.j.s : a.s));
        for (const c of order) stepCar(c, h);
      }
      cars.forEach(place);
    },
  };
  cars.forEach(place);
  return api;
}
