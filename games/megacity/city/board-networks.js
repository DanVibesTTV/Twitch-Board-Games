// Property networks as city infrastructure.
//
// Four lanes ring the plaza, between the squares and the centre panel, one per business type.
// From the squares inward:
//   Transit      elevated monorail on pylons     · trains
//   Food&Supply  two-lane highway                · trucks (keep right)
//   Cybernetics  low conduit with chunky joints  · hovering service drones
//   Data         fiber strand on the ground      · light pulses
// The lanes are always there, dim and neutral. A player holding a tier in a type gets, in their
// colour: a spur from each of their properties of that type to the lane, a station there (bigger
// per tier), 1 / 2 / 3 vehicles shuttling between their stations, and from tier 2 a strip along
// the stretch of lane they cover (tier 3: on both sides). Players sharing a lane each use their own
// stretch, with their strips at different offsets. It replaces the renderer's coloured arcs
// (createRenderer's `networks: false`).
//
// Kept out of games/megacity/renderer.js on purpose: that file is ported from the stream version
// by the daily rule sync (docs/upstream-sync.md). This module only reads board geometry from
// board.js and the rules' tier() from the game.
//
// Moving vehicles keep the stage drawing every frame (within the FPS limit). With board
// animations off they park at their stations and nothing is drawn until something changes.
//
//   const nets = createBoardNetworks(stage, { colors });
//   nets.sync(game)              // after the intro and after every present(): rebuilds on change
//   nets.setAnimated(on)         // the Board animations setting
//   nets.dispose()

import * as THREE from 'three';
import { R_OUT, R_BOARD, TYPE_COLORS } from '../board.js';
import { TOP, C8, AP_IN, LANES, vAngle, wrap, lanePt, squareU } from '../lanes.js';
import { TYPES, TYPE_SQUARES } from '../logic.js';

// With the 3D models, the monorail runs outside the board's edge instead, on a loop with rounded
// corners (radius `round`) and stations reached across the rim.
export const TRANSIT_OUTER = { ap: R_BOARD * C8 + 0.2, y: 0.42, round: 1.3, outer: true };
const AP_OUT = R_OUT * C8;               // apothem of the squares' outer edge
const laneOf = (type, models) => (models && type === 'transit' ? TRANSIT_OUTER : LANES[type]);
const VEHICLE_SCALE = 2.4;
const STATION_SIZE = [0, 0.3, 0.4, 0.52];

// Points along the lane from u0 for len laps, octagon corners included (finely, when rounded).
function lanePath(ap, u0, len, y, round = 0) {
  const us = [u0];
  const per = round > 0 ? 96 : 8;
  for (let k = Math.floor(u0 * per) + 1; k / per < u0 + len; k++) us.push(k / per);
  us.push(u0 + len);
  return us.map((u) => lanePt(ap, u, y, round));
}
// A parallel lane at apothem ap + off keeps the same corner centres: its radius grows by off.
const roundAt = (L, off = 0) => (L.round ? L.round + off : 0);

// The monorail loop as straight runs and corner arcs, for models.track().
function transitSegments(L) {
  const segs = [];
  const E = 2 * L.ap * Math.tan(Math.PI / 8), d = L.round * Math.tan(Math.PI / 8);
  const cr = (L.ap - L.round) / C8;
  for (let k = 0; k < 8; k++) {
    const va = vAngle(k);
    segs.push({ arc: { center: new THREE.Vector3(cr * Math.cos(va), 0, cr * Math.sin(va)), radius: L.round, from: va - Math.PI / 8, to: va + Math.PI / 8 } });
    segs.push({ line: [lanePt(L.ap, (k + d / E) / 8), lanePt(L.ap, (k + 1 - d / E) / 8)] });
  }
  return segs;
}

// The stretch of lane a player's stations cover: from the station after the biggest gap, the
// short way round, to the last one.
export function stretch(us) {
  const s = [...us].map(wrap).sort((a, b) => a - b);
  let gapAt = s.length - 1, gap = s[0] + 1 - s[s.length - 1];
  for (let n = 0; n + 1 < s.length; n++) if (s[n + 1] - s[n] > gap) { gap = s[n + 1] - s[n]; gapAt = n; }
  return { from: s[(gapAt + 1) % s.length], len: s.length > 1 ? 1 - gap : 0 };
}

// Who holds which network: [{ seat, type, tier, squares }], from the game state.
export function networkOwners(game) {
  const s = game.state;
  const out = [];
  s.players.forEach((p, g) => {
    if (p.out) return;
    for (const t of TYPES) {
      const tier = typeof game.tier === 'function' ? game.tier(g, t) : 0;
      if (!tier) continue;
      const squares = TYPE_SQUARES[t].filter((i) => s.owner[i] === g);
      if (squares.length) out.push({ seat: g, type: t, tier, squares });
    }
  });
  return out;
}

// ── geometry helpers ──

// Several geometries (each placed by a matrix) as one, so a lane is a handful of draw calls.
function merge(parts) {
  let count = 0;
  const flat = parts.map(([geo, m]) => {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(m);
    if (!g.attributes.normal) g.computeVertexNormals();
    count += g.attributes.position.count;
    return g;
  });
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3);
  let o = 0;
  for (const g of flat) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    o += g.attributes.position.count;
    g.dispose();
  }
  for (const [geo] of parts) geo.dispose();
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

// A box from a to b (w wide, h tall), as [geometry, matrix] for merge().
function beamPart(a, b, w, h) {
  const len = Math.max(1e-4, a.distanceTo(b));
  const o = new THREE.Object3D();
  o.position.copy(a).add(b).multiplyScalar(0.5);
  o.lookAt(b);
  o.updateMatrix();
  return [new THREE.BoxGeometry(w, h, len), o.matrix.clone()];
}
function at(geo, pos, rotY = 0) {
  const o = new THREE.Object3D();
  o.position.copy(pos);
  o.rotation.y = rotY;
  o.updateMatrix();
  return [geo, o.matrix.clone()];
}

// A flat strip along a polyline (points in world space), w wide.
function ribbon(points, w) {
  const pos = [];
  for (let n = 0; n + 1 < points.length; n++) {
    const a = points[n], b = points[n + 1];
    const d = new THREE.Vector3().subVectors(b, a).setY(0).normalize();
    const side = new THREE.Vector3(-d.z, 0, d.x).multiplyScalar(w / 2);
    const a1 = a.clone().add(side), a2 = a.clone().sub(side), b1 = b.clone().add(side), b2 = b.clone().sub(side);
    pos.push(...a1.toArray(), ...b1.toArray(), ...a2.toArray(), ...a2.toArray(), ...b1.toArray(), ...b2.toArray());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
  return g;
}

const lit = (color, intensity = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.5, metalness: 0.3, ...extra });
const glow = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1, side: THREE.DoubleSide });

// ── the always-on lanes ──

function buildLanes(models) {
  const group = new THREE.Group();
  const add = (geo, material, renderOrder = 0) => { const m = new THREE.Mesh(geo, material); m.renderOrder = renderOrder; group.add(m); };

  if (models) {
    // transit: the monorail track round the outside of the board, curved at the corners, on
    // pillars, lit in the type colour
    const T = TRANSIT_OUTER;
    group.add(models.track(transitSegments(T), TOP + T.y, { lightColor: TYPE_COLORS.transit }));
  } else {
    const T = LANES.transit;
    // transit: a beam on pylons, a faint green line on top
    const beams = [], pylons = [];
    for (let k = 0; k < 8; k++) {
      beams.push(beamPart(lanePt(T.ap, k / 8, T.y), lanePt(T.ap, (k + 1) / 8, T.y), 0.16, 0.08));
      for (let n = 0; n < 4; n++) pylons.push(at(new THREE.CylinderGeometry(0.03, 0.045, T.y, 6), lanePt(T.ap, (k + n / 4 + 0.125) / 8, T.y / 2)));
    }
    add(merge([...beams, ...pylons]), lit('#2c2544'));
    add(ribbon(lanePath(T.ap, 0, 1, T.y + 0.042), 0.05), glow(TYPE_COLORS.transit, 0.4));
  }

  // food: a dark road, white edge lines and a dashed centre line
  const F = LANES.food;
  add(ribbon(lanePath(F.ap, 0, 1, F.y), F.half * 2), lit('#1a1724'));
  add(merge([F.half - 0.02, -(F.half - 0.02)].map((o) => [ribbon(lanePath(F.ap + o, 0, 1, F.y + 0.003), 0.014), new THREE.Matrix4()])), glow('#8c86a3', 0.7));
  const dashes = [];
  for (let n = 0; n < 200; n += 2) dashes.push([ribbon(lanePath(F.ap, n / 200, 0.9 / 200, F.y + 0.004), 0.02), new THREE.Matrix4()]);
  add(merge(dashes), glow('#e8e4f4', 0.75));

  // cyber: a low pipe with chunky joints in the type colour
  const C = LANES.cyber;
  const pipe = [];
  for (let k = 0; k < 8; k++) pipe.push(beamPart(lanePt(C.ap, k / 8, C.y), lanePt(C.ap, (k + 1) / 8, C.y), 0.06, 0.06));
  add(merge(pipe), lit('#2a2338'));
  const joints = [];
  for (let n = 0; n < 40; n++) joints.push(at(new THREE.CylinderGeometry(0.075, 0.075, 0.1, 6).rotateZ(Math.PI / 2), lanePt(C.ap, (n + 0.5) / 40, C.y), Math.PI / 2 - (vAngle(Math.floor(((n + 0.5) / 40) * 8)) + Math.PI / 8)));
  add(merge(joints), lit(TYPE_COLORS.cyber, 0.35));

  // data: a thin fiber strand on the ground
  const D = LANES.data;
  add(ribbon(lanePath(D.ap, 0, 1, D.y), 0.04), glow(TYPE_COLORS.data, 0.45));
  return group;
}

// ── vehicles and stations ──

function vehicle(type, mats, models, color) {
  const model = models?.vehicle(type, color);
  if (model) {                  // truck, drone, train: already in board units
    model.userData.sharedGeometry = true; // the model's geometry belongs to the loaded model: never disposed here
    return model;
  }
  const v = new THREE.Group();
  if (type === 'food') {               // truck: light trailer, cab in the player colour
    const trailer = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, 0.2), mats.trailer);
    trailer.position.set(0, 0.055, -0.03);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.07), mats.body);
    cab.position.set(0, 0.045, 0.11);
    v.add(trailer, cab);
  } else if (type === 'transit') {     // two-car train
    for (let c = 0; c < 2; c++) {
      const car = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.16, 4, 8), mats.body);
      car.rotation.x = Math.PI / 2;
      car.position.set(0, 0.06, c * 0.24 - 0.12);
      v.add(car);
    }
  } else if (type === 'cyber') {       // service drone
    const d = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), mats.body);
    d.position.y = 0.12;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.012, 4, 14), mats.glow);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.12;
    v.add(d, ring);
  } else {                             // data: a light pulse with a tail
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), mats.glow);
    p.position.y = 0.02;
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.22), mats.tail);
    tail.position.set(0, 0.02, -0.12);
    v.add(p, tail);
  }
  v.scale.setScalar(VEHICLE_SCALE);
  return v;
}

function station(type, u, tier, mats, models) {
  const L = laneOf(type, models);
  const g = new THREE.Group();
  const p = lanePt(L.ap, u, L.y, roundAt(L));
  if (L.outer) {                       // spur across the rim, from the square's outer edge
    const spur = new THREE.Mesh(ribbon([lanePt(AP_OUT + 0.02, u, 0.02), lanePt(L.ap - 0.12, u, 0.02)], 0.035 + tier * 0.015), mats.glow);
    spur.renderOrder = 2;
    g.add(spur);
  }
  const size = STATION_SIZE[tier];
  // spur from the square's inner edge to the lane (on the ground, under the monorail)
  if (type !== 'transit') {
    const spur = new THREE.Mesh(ribbon([lanePt(AP_IN - 0.02, u, 0.02), lanePt(L.ap, u, 0.02)], 0.05 + tier * 0.02), mats.glow);
    spur.renderOrder = 2;
    g.add(spur);
  }
  if (type === 'transit') {            // platform on the beam, a lit roof, a thick support
    const plat = new THREE.Mesh(new THREE.BoxGeometry(size * 1.2, 0.035, size * 1.2), mats.dark);
    plat.position.copy(p).setY(p.y - (models ? 0.075 : 0.01)); // with the monorail: under its skirt
    const roof = new THREE.Mesh(new THREE.BoxGeometry(size * 1.2, 0.025, size * 0.55), mats.body);
    roof.position.copy(p).setY(p.y + 0.16 + tier * 0.04);
    // outside the board the support goes down to the floor (y = 0)
    const supH = L.outer ? TOP + L.y : L.y;
    const sup = new THREE.Mesh(new THREE.CylinderGeometry(0.04 + tier * 0.015, 0.06 + tier * 0.015, supH, 6), mats.body);
    sup.position.copy(p).setY(TOP + L.y - supH / 2);
    g.add(plat, roof, sup);
    for (const s of [-1, 1]) {        // roof posts
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.16 + tier * 0.04, 0.02), mats.dark);
      post.position.copy(lanePt(L.ap, u + s * size * 0.06 / (L.ap / C8), L.y + (0.08 + tier * 0.02), roundAt(L)));
      g.add(post);
    }
  } else if (type === 'food') {        // depot: a pad by the road, a warehouse growing per tier
    const pad = new THREE.Mesh(new THREE.BoxGeometry(size * 1.4, 0.014, size * 1.4), mats.dark);
    pad.position.copy(lanePt(L.ap + L.half + size * 0.45, u, 0.007));
    const ware = new THREE.Mesh(new THREE.BoxGeometry(size * 0.9, 0.07 * tier, size * 0.7), mats.body);
    ware.position.copy(lanePt(L.ap + L.half + size * 0.45, u, 0.035 * tier + 0.01));
    ware.lookAt(lanePt(0, u, 0.035 * tier + 0.01));
    g.add(pad, ware);
  } else if (type === 'cyber') {       // node: stacked joints, one per tier
    for (let n = 0; n < tier; n++) {
      const j = new THREE.Mesh(new THREE.BoxGeometry(0.17 - n * 0.025, 0.07, 0.17 - n * 0.025), mats.body);
      j.position.copy(p).setY(p.y + 0.04 + n * 0.09);
      j.rotation.y = n * 0.6;
      g.add(j);
    }
  } else {                             // data: a junction box, one ring per tier
    const box = new THREE.Mesh(new THREE.CylinderGeometry(0.07 + tier * 0.015, 0.08 + tier * 0.015, 0.05, 8), mats.body);
    box.position.copy(p).setY(p.y + 0.025);
    g.add(box);
    for (let n = 0; n < tier; n++) {
      const h = new THREE.Mesh(new THREE.RingGeometry(0.13 + n * 0.06, 0.15 + n * 0.06, 24), mats.glow);
      h.rotation.x = -Math.PI / 2;
      h.position.copy(p).setY(p.y + 0.006);
      g.add(h);
    }
  }
  return g;
}

// ── the module ──

// models (optional): models.js; the monorail track and the truck, drone and train
// models replace the built-in shapes.
export function createBoardNetworks(stage, { colors, models = null }) {
  const root = new THREE.Group();
  root.add(buildLanes(models));
  stage.scene.add(root);
  let dyn = new THREE.Group();
  root.add(dyn);
  let movers = [];
  let key = '';
  let lastGame = null;
  let animated = true;
  let looping = false;
  let disposed = false;
  // Traffic clock: advances by real time × the speed setting, so changing the speed mid-game
  // carries on from where every vehicle is instead of jumping.
  let speedMul = 1;
  let clock = 0;
  let last = performance.now();

  // One part per network owner (its stations, strips and vehicles). A change of owners only
  // rebuilds the parts that changed: rebuilding everything on every purchase re-uploaded every
  // vehicle model to the graphics card and showed as a stutter. Materials are kept per colour.
  let parts = new Map(); // owner key → { group, movers }
  let vehiclesOn = true;  // network traffic setting: off = no vehicles built at all
  const matsByColor = new Map();
  const matsFor = (color) => {
    let m = matsByColor.get(color);
    if (!m) matsByColor.set(color, m = { body: lit(color, 0.9), glow: glow(color), tail: glow(color, 0.5), dark: lit('#2c2544'), trailer: lit('#d8d4e4', 0.12) });
    return m;
  };

  // Frees what a part made (not the shared vehicle models' geometry, nor the kept materials).
  function dropPart(part) {
    part.group.removeFromParent();
    const free = (o) => {
      if (o.userData.sharedGeometry) return;
      o.geometry?.dispose?.();
      o.children.forEach(free);
    };
    free(part.group);
  }

  function clear() {
    for (const part of parts.values()) dropPart(part);
    parts = new Map();
    movers = [];
  }

  function makePart(o, lane) {
    const group = new THREE.Group();
    const partMovers = [];
    const L = laneOf(o.type, models);
    const mats = matsFor(colors[o.seat]);
    const us = o.squares.map(squareU);
    for (const u of us) group.add(station(o.type, u, o.tier, mats, models));
    const { from, len } = stretch(us);
    if (o.tier >= 2 && len > 0) {
      const base = o.type === 'food' ? L.half + 0.03 : o.type === 'transit' ? 0.11 : 0.1;
      const off = base + lane * 0.055;
      const y = o.type === 'transit' ? L.y + 0.045 : L.y + 0.008;
      for (const side of o.tier === 3 ? [1, -1] : [1]) {
        if (side < 0 && o.type === 'food') continue; // the road's own inner side stays clear; tier 3 doubles the outer strip
        const strip = new THREE.Mesh(ribbon(lanePath(L.ap + side * off, from, len, y, roundAt(L, side * off)), 0.045), mats.glow);
        strip.renderOrder = 2;
        group.add(strip);
        if (o.tier === 3 && o.type === 'food') {
          const s2 = new THREE.Mesh(ribbon(lanePath(L.ap + off + 0.06, from, len, y), 0.03), mats.glow);
          group.add(s2);
        }
      }
    }
    for (let n = 0; n < (vehiclesOn ? o.tier : 0); n++) {
      const v = vehicle(o.type, mats, models, colors[o.seat]);
      group.add(v);
      // laps per second: about two board units per second at speed 1, whatever the stretch length
      const speed = 0.18 / Math.max(len * 44, 1.2);
      partMovers.push({ v, type: o.type, from, len, phase: (n / o.tier) * 2 + lane * 0.37, speed });
    }
    dyn.add(group);
    return { group, movers: partMovers };
  }

  function build(owners) {
    const next = new Map();
    const perType = {};
    for (const o of owners) {
      const lane = (perType[o.type] = (perType[o.type] ?? 0) + 1) - 1; // slot among owners sharing the lane
      const k = JSON.stringify([o, lane]);
      let part = parts.get(k);
      if (part) parts.delete(k);
      else part = makePart(o, lane);
      next.set(k, part);
    }
    for (const part of parts.values()) dropPart(part);
    parts = next;
    movers = [...parts.values()].flatMap((p) => p.movers);
    place();
  }

  // Vehicles shuttle back and forth along their stretch, easing at the ends; parked when still.
  function place() {
    const now = performance.now();
    // Capped step: after a stall (hidden window, long frame) traffic resumes rather than leaps.
    const dt = animated ? Math.min(now - last, 250) / 1000 : 0;
    if (animated) clock += dt * speedMul;
    last = now;
    const t = animated ? clock : 0;
    for (const m of movers) {
      const L = laneOf(m.type, models);
      const x = (((t * m.speed * 2 + m.phase) % 2) + 2) % 2;
      const fwd = x < 1;
      const q = fwd ? x : 2 - x;
      const s = m.len ? q * q * (3 - 2 * q) : 0;
      const u = m.from + m.len * s;
      let ap = L.ap, y = L.y;
      if (m.type === 'food') ap += fwd ? -0.1 : 0.1;
      if (m.type === 'transit' && !models) y += 0.04; // the monorail model sits on the beam top itself
      if (m.type === 'cyber' && models) y += 0.08;
      if (dt && m.v.userData.tick) m.v.userData.tick(dt);
      if (m.type === 'cyber' && animated) y += Math.sin(t * 3 + m.phase * 9) * 0.02;
      const dir = fwd ? 0.002 : -0.002;
      m.v.position.copy(lanePt(ap, u, y, roundAt(L, ap - L.ap)));
      m.v.lookAt(lanePt(ap, u + dir, y, roundAt(L, ap - L.ap)));
    }
  }

  function loop() {
    if (looping || disposed || !animated || !movers.length) return;
    looping = true;
    const run = () => {
      if (disposed || !animated || !movers.length) { looping = false; place(); stage.invalidate(); return; }
      stage.animate(1000, () => place(), (k) => k).then(run);
    };
    run();
  }

  return {
    sync(game) {
      if (disposed) return;
      lastGame = game;
      const owners = networkOwners(game);
      const next = JSON.stringify(owners);
      if (next !== key) {
        key = next;
        build(owners);
        stage.invalidate();
      }
      loop();
    },
    // Traffic speed multiplier from the settings (1 = default); applies at once, mid-game too.
    setSpeed(mul) {
      if (Number.isFinite(mul) && mul > 0) speedMul = mul;
    },
    // Network traffic on/off: the vehicles are built (and move) or not there at all.
    setVehicles(on) {
      on = !!on;
      if (on === vehiclesOn) return;
      vehiclesOn = on;
      clear();
      key = ''; // rebuild every owner on the next sync
      if (lastGame) this.sync(lastGame);
      else stage.invalidate();
    },
    setAnimated(on) {
      if (on && !animated) last = performance.now();
      animated = !!on;
      if (animated) loop();
      else { place(); stage.invalidate(); }
    },
    dispose() {
      disposed = true;
      clear();
      root.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
      for (const m of matsByColor.values()) Object.values(m).forEach((x) => x.dispose());
      matsByColor.clear();
      root.removeFromParent();
      stage.invalidate();
    },
  };
}
