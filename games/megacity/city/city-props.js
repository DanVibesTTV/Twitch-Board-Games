// Street furniture and rooftops for the plaza city (part of city-life.js): streetlights along
// the streets, traffic lights at the junctions, posters along
// the kerbs, path lights in front of the built lots, and billboards on the roofs. Billboards and
// posters show the streamer's emotes (billboard-screen.js). (No bins, benches or rooftop
// clutter: too small to see at the board's zoom, see city-life.js.)
//
//   const props = createCityProps(stage, { spawn, drop, instance, top, busy, seed });
//   (instance(obj): draw a placed prop instanced, see instancer.js)
//   props.sync(level, builtPlots); props.tick(t, animated); props.dispose();

import * as THREE from 'three';
import { PLOTS } from './skyline-plan.js';
import { lightSpots, trafficLightSpots, kerbSlots, pathLightSpots } from './street-plan.js';
import { createScreens } from './billboard-screen.js';

const BOARDS = ['Billboard1', 'Billboard2', 'Billboard3'];
const POSTERS = ['Poster1', 'Poster2', 'Poster3'];
const UP = new THREE.Vector3(0, 1, 0);
const LIFT = 0.035; // the traffic lights stand on a post this tall, clear of the cars

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createCityProps(stage, { spawn, drop, instance = () => {}, top, busy = [], seed = 11 }) {
  const screens = createScreens({ onChange: () => stage.invalidate?.() });
  let screenSeed = 0;
  const rand = rng(seed);
  const shuffled = (list, r = rand) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // Gives a billboard or poster its own glitch screen.
  function lightUp(m) {
    m.obj.traverse((o) => {
      if (!o.isMesh || o.material?.name !== 'SCREEN') return;
      o.geometry.computeBoundingBox();
      const s = o.geometry.boundingBox.getSize(new THREE.Vector3());
      o.material = screens.material(screenSeed++, s.x / Math.max(1e-6, s.y));
      o.userData.screen = true;
    });
    return m;
  }
  const put = (kind, x, y, z, rot, parent = undefined) => {
    const m = spawn(kind, parent);
    if (!m) return null;
    m.obj.position.set(x, y, z);
    m.obj.rotation.y = rot;
    if (/^(Billboard|Poster)/.test(kind)) lightUp(m);
    instance(m.obj); // all of these stand still: drawn instanced (screens stay as they are)
    return m;
  };
  const remove = (m) => {
    if (!m) return;
    m.obj.traverse((o) => { if (o.userData.screen) screens.forget(o.material); });
    drop(m);
  };

  // ── always there: streetlights and traffic lights ──
  const fixed = [];
  const streetlights = lightSpots().map((s) => put('StreetLight', s.x, top + s.y, s.z, s.rot)).filter(Boolean);
  fixed.push(...streetlights);
  for (const s of trafficLightSpots()) {
    const m = put('TrafficLight', 0, 0, 0, s.rot);
    if (!m) continue;
    // the model's post stands at its left end: put that on the corner, raised on a post
    m.obj.rotation.y = 0;
    const box = new THREE.Box3().setFromObject(m.obj);
    const foot = new THREE.Vector3(box.min.x + 0.0015, 0, (box.min.z + box.max.z) / 2 - 0.004).applyAxisAngle(UP, s.rot);
    m.obj.rotation.y = s.rot;
    m.obj.position.set(s.x - foot.x, top + s.y + LIFT, s.z - foot.z);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0026, LIFT, 8), POST_MAT);
    post.position.set(s.x, top + s.y + LIFT / 2, s.z);
    post.userData.own = true;
    m.obj.parent.add(post);
    m.post = post;
    fixed.push(m);
  }

  // ── grow with the city: posters, path lights ──
  const lights = [...streetlights.map((m) => ({ x: m.obj.position.x, z: m.obj.position.z, r: 0.06 }))];
  const fronts = PLOTS.map((_, i) => pathLightSpots(i));
  const slots = shuffled(kerbSlots([...busy, ...lights, ...fronts.flat().map((p) => ({ ...p, r: 0.07 }))]));
  // spread out: no two kerb props within 0.25 of each other
  const kerb = [];
  for (const s of slots) if (!kerb.some((k) => Math.hypot(k.x - s.x, k.z - s.z) < 0.25)) kerb.push(s);
  const posterSpots = kerb.filter((_, i) => i % 3 === 2);
  const made = { posters: [], fronts: new Map() };

  function grow(list, n, make) {
    while (list.length > n) [list.pop()].flat().forEach(remove);
    while (list.length < n) { const m = make(list.length); if (!m) break; list.push(m); }
  }
  // ── roofs: billboards on built towers, a spot found by looking down on the roof ──
  // The roof is looked at on a grid of points from above, as a downward ray would: the highest
  // triangle under each point. Rather than a raycast per point (each one tests every triangle of
  // the tower: a long frame on a big tower), the tower's triangles are sorted once onto the grid,
  // a slice at a time, so each point only tests the few triangles above it.
  const roofCache = new Map(); // landmark plot → spots (they never change)
  const queue = [];
  let job = null; // the roof being looked at
  const decorated = new WeakSet();
  let roofProps = []; // { group, m }: they go with their tower
  const SLICE = 400; // triangles sorted between yields
  // A generator: it yields between slices of work, so the work can be spread over frames. Only
  // run while the tower stands at full height (not rising).
  function* roofSpots(group) {
    group.updateMatrixWorld(true);
    const meshes = [];
    group.traverse((o) => { if (o.isMesh && o.material) meshes.push(o); });
    // (a far-away simplified mesh keeps the full one's bounds, and the full one is in lodBase)
    const box = new THREE.Box3().setFromObject(group);
    if (box.isEmpty()) return [];
    const size = box.getSize(new THREE.Vector3());
    const step = Math.max(0.045, Math.max(size.x, size.z) / 16);
    const x0 = box.min.x + step / 2;
    const z0 = box.min.z + step / 2;
    const nx = Math.max(0, Math.ceil((box.max.x - x0) / step));
    const nz = Math.max(0, Math.ceil((box.max.z - z0) / step));
    // best[k] for grid point k = (i, j): the highest triangle hit so far: [y, nx, ny, nz]
    const best = new Float64Array(nx * nz * 4).fill(-Infinity);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const n = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const inv = new THREE.Matrix4();
    const dirLocal = new THREE.Vector3();
    const world = new THREE.Matrix4();
    let done = 0;
    for (const o of meshes) {
      const geo = o.userData.lodBase ?? o.geometry;
      const pos = geo.attributes.position;
      if (!pos) continue;
      const index = geo.index;
      const count = index ? index.count : pos.count;
      const side = Array.isArray(o.material) ? THREE.DoubleSide : o.material.side;
      const instances = o.isInstancedMesh ? o.count : 1;
      for (let inst = 0; inst < instances; inst++) {
        if (o.isInstancedMesh) { o.getMatrixAt(inst, world); world.premultiply(o.matrixWorld); } else world.copy(o.matrixWorld);
        // Which way "down" points in the mesh's own space: a raycast only hits faces turned
        // towards the ray, unless the material draws both sides.
        dirLocal.set(0, -1, 0).transformDirection(inv.copy(world).invert());
        for (let t = 0; t + 2 < count; t += 3) {
          if (++done % SLICE === 0) yield;
          const ia = index ? index.getX(t) : t;
          const ib = index ? index.getX(t + 1) : t + 1;
          const ic = index ? index.getX(t + 2) : t + 2;
          a.fromBufferAttribute(pos, ia);
          b.fromBufferAttribute(pos, ib);
          c.fromBufferAttribute(pos, ic);
          // the face normal in the mesh's own space (as a raycast hit gives it)
          n.crossVectors(e1.subVectors(c, b), e2.subVectors(a, b)).normalize();
          const facing = n.dot(dirLocal);
          if (side === THREE.FrontSide && facing >= 0) continue;
          if (side === THREE.BackSide && facing <= 0) continue;
          a.applyMatrix4(world);
          b.applyMatrix4(world);
          c.applyMatrix4(world);
          // area in the ground plane: walls (seen edge-on from above) are never hit
          const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
          if (Math.abs(d) < 1e-12) continue;
          const minX = Math.min(a.x, b.x, c.x);
          const maxX = Math.max(a.x, b.x, c.x);
          const minZ = Math.min(a.z, b.z, c.z);
          const maxZ = Math.max(a.z, b.z, c.z);
          const i0 = Math.max(0, Math.ceil((minX - x0) / step - 1e-9));
          const i1 = Math.min(nx - 1, Math.floor((maxX - x0) / step + 1e-9));
          const j0 = Math.max(0, Math.ceil((minZ - z0) / step - 1e-9));
          const j1 = Math.min(nz - 1, Math.floor((maxZ - z0) / step + 1e-9));
          if (i0 > i1 || j0 > j1) continue;
          let worldNormal = null;
          for (let i = i0; i <= i1; i++) {
            const x = x0 + i * step;
            for (let j = j0; j <= j1; j++) {
              const z = z0 + j * step;
              const w1 = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / d;
              const w2 = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / d;
              const w3 = 1 - w1 - w2;
              if (w1 < -1e-9 || w2 < -1e-9 || w3 < -1e-9) continue;
              const y = w1 * a.y + w2 * b.y + w3 * c.y;
              const k = (i * nz + j) * 4;
              if (y <= best[k]) continue;
              worldNormal ??= n.clone().transformDirection(world);
              best[k] = y;
              best[k + 1] = worldNormal.x;
              best[k + 2] = worldNormal.y;
              best[k + 3] = worldNormal.z;
            }
          }
        }
      }
    }
    const grid = new Map();
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        const k = (i * nz + j) * 4;
        const y = best[k];
        if (y === -Infinity || y < top + 0.1 || best[k + 2] < 0.9) continue;
        const x = x0 + i * step;
        const z = z0 + j * step;
        grid.set(`${Math.round((x - box.min.x) / step)},${Math.round((z - box.min.z) / step)}`, { x, z, y });
      }
    }
    // a spot is usable where its neighbours (within `r` cells) are roof at the same height
    const spots = [];
    for (const [k, p] of grid) {
      const [i, j] = k.split(',').map(Number);
      let room = 0;
      for (let r = 1; r <= 3; r++) {
        let ok = true;
        for (let di = -r; di <= r && ok; di++) for (let dj = -r; dj <= r && ok; dj++) {
          const q = grid.get(`${i + di},${j + dj}`);
          if (!q || Math.abs(q.y - p.y) > 0.012) ok = false;
        }
        if (!ok) break;
        room = r * step;
      }
      if (room > 0) spots.push({ ...p, room });
    }
    // to the tower's own frame (it may be turned or scaled)
    const back = group.matrixWorld.clone().invert();
    return spots.map((p) => ({ ...new THREE.Vector3(p.x, p.y, p.z).applyMatrix4(back), room: p.room }));
  }
  function* decorate(group) {
    const plot = group.userData.plot;
    const landmark = group.userData.landmark;
    let spots = landmark && roofCache.get(plot);
    if (!spots) { spots = yield* roofSpots(group); if (landmark) roofCache.set(plot, spots); }
    if (!spots.length || !group.parent) return;
    const r = rng(seed * 31 + plot * 7 + (group.userData.height * 1000 | 0));
    const ws = group.getWorldScale(new THREE.Vector3());
    const wq = group.getWorldQuaternion(new THREE.Quaternion());
    const turn = new THREE.Euler().setFromQuaternion(wq, 'YXZ').y;
    // a billboard facing the camera on roomy roofs, every other tower
    const roomy = shuffled(spots.filter((p) => p.room >= 0.07), r);
    if (!roomy.length || r() >= 0.6) return;
    const p = roomy[0];
    const m = put(BOARDS[plot % 3], p.x, p.y, p.z, (r() - 0.5) * 0.5 - turn, group);
    if (!m) return;
    m.obj.scale.set(1 / ws.x, 1 / ws.y, 1 / ws.z);
    roofProps.push({ group, m });
  }
  function towers() {
    const sky = stage.scene.getObjectByName('citySkyline');
    return sky ? sky.children.filter((g) => g.userData.plot != null) : [];
  }

  return {
    sync(level, built) {
      grow(made.posters, Math.min(posterSpots.length, Math.floor(level / 2)), (i) => put(POSTERS[i % 3], posterSpots[i].x, top, posterSpots[i].z, posterSpots[i].rot));
      for (const [plot, list] of made.fronts) if (!built.has(plot)) { list.forEach(remove); made.fronts.delete(plot); }
      for (const plot of built) {
        if (made.fronts.has(plot)) continue;
        made.fronts.set(plot, fronts[plot].map((s) => put('PathLight', s.x, top, s.z, s.rot)).filter(Boolean));
      }
      roofProps = roofProps.filter((p) => p.group.parent || (remove(p.m), false));
      for (const g of towers()) if (!decorated.has(g)) { decorated.add(g); queue.push(g); }
    },
    // Roofs are looked at a few milliseconds per call (call it each frame), or all at once.
    work(all = false) {
      const until = performance.now() + (all ? Infinity : 4);
      while (performance.now() < until) {
        if (!job) {
          const i = queue.findIndex((g) => !g.parent || g.scale.y >= 1);
          if (i < 0) return;
          const g = queue.splice(i, 1)[0];
          if (!g.parent) continue;
          job = decorate(g);
        }
        if (job.next().done) job = null;
      }
    },
    tick(t, animated) { screens.tick(t, animated); },
    dispose() {
      for (const list of [fixed, made.posters, ...made.fronts.values()]) list.flat().forEach(remove);
      for (const m of fixed) m.post?.removeFromParent();
      roofProps.forEach((p) => remove(p.m));
      roofProps = [];
      screens.dispose();
    },
  };
}

const POST_MAT = new THREE.MeshStandardMaterial({ color: 0xff4fb8, emissive: 0x5a0f40, metalness: 0.4, roughness: 0.4 });
