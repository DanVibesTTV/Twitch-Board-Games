// The plaza city, in place of the renderer's box towers: streets, kit towers (models.towerKit),
// landmarks (models.landmark: towers, a TV-station slab, city blocks) and the megastructure
// (city-megastructure.js). Lots and streets come from one street plan (skyline-plan.js,
// street-net.js). It grows with the city and reacts to every player:
//   - how many lots are built: one, then more with every property owned on the board
//   - how far the megastructure is: a module for every 4 properties owned
//   - who they belong to: lots are shared out by properties owned (largest remainder); lights,
//     lit windows and the lot's neon kerb take the owner's colour
//   - how tall the kit towers are: each owner's towers share floors from properties +
//     apartments + 2 × type tiers, capped per lot so nothing hides the squares at the top
// New floors and new towers rise in (when board animations are on).
//
//   const sky = createCitySkyline(stage, { kit: models.towerKit, landmark: models.landmark,
//     streets: models.streets, megastructure: models.megastructure, colors });
//   sky.sync(game); sky.setAnimated(on); sky.dispose();
//
// Kept out of games/megacity/renderer.js (synced from the stream version): the renderer gets
// createRenderer({ skyline: false }) and skips its own towers.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PLOTS, skylinePlan, megaPlan } from './skyline-plan.js';
import { createMegastructure } from './city-megastructure.js';

const TOP = 0.402;          // the board's top face (renderer: THICK + BEVEL + 0.002)
const NEUTRAL = '#22d3ee';  // light strips before anybody owns a tower
const GLOW = 1.2;           // as the landmarks' (models.js GLOW.city): brighter lights clip, and lime windows would look yellow
const TINT = 0.45;

// Small deterministic hash, so a tower keeps its look as it grows.
const pick = (list, ...k) => list[Math.abs(k.reduce((h, v) => Math.imul(h ^ (v + 0x9e37), 0x85ebca6b) >>> 0, 0x2545f491)) % list.length];

export function createCitySkyline(stage, { kit, landmark = null, streets = null, megastructure = null, colors }) {
  const root = new THREE.Group();
  root.name = 'citySkyline';
  stage.scene.add(root);
  const c = kit.cell;
  const towers = new Map(); // plot → { group, seat, floors }
  const glowMats = new Map(); // colour → material
  const tintMats = new Map();
  let animated = true;
  let disposed = false;

  const colorOf = (seat) => (seat >= 0 ? colors[seat] : NEUTRAL);
  // The kit's materials, with player-coloured copies of the glow and tint ones.
  function material(m, color) {
    if (m.userData.playerGlow || m.name === 'PLAYER_GLOW') {
      if (!glowMats.has(color)) {
        const g = m.clone();
        g.emissive = new THREE.Color(color);
        g.emissiveIntensity = GLOW;
        glowMats.set(color, g);
      }
      return glowMats.get(color);
    }
    if (m.userData.playerTint) {
      if (!tintMats.has(color)) {
        const t = m.clone();
        t.color.lerp(new THREE.Color(color), TINT);
        tintMats.set(color, t);
      }
      return tintMats.get(color);
    }
    return m;
  }

  // One tower as a few merged meshes (one per material).
  function buildTower(plot, seat, floors) {
    const { x, z, w, d } = PLOTS[plot];
    const color = colorOf(seat);
    const byMat = new Map();
    const add = (parts, px, py, pz, rot) => {
      if (!parts) return;
      const m = new THREE.Matrix4().makeTranslation(px, py, pz).multiply(new THREE.Matrix4().makeRotationY(rot));
      for (const p of parts) {
        const mat = material(p.material, color);
        if (!byMat.has(mat)) byMat.set(mat, []);
        byMat.get(mat).push(p.geometry.clone().applyMatrix4(m));
      }
    };
    const P = kit.pieces;
    const cx = (i) => (i - (w - 1) / 2) * c, cz = (j) => (j - (d - 1) / 2) * c;
    for (let f = 0; f < floors; f++) {
      const y = c / 2 + f * c;
      // Ground floor: doors and shop fronts facing the camera, plain windows elsewhere.
      const front = f === 0 ? P.ground : P.wall;
      const side = P.wall;
      for (let i = 0; i < w; i++) {
        add(pick(front, plot, f, i, 1), cx(i), y, cz(d - 1), 0);
        add(pick(side, plot, f, i, 2), cx(i), y, cz(0), Math.PI);
      }
      for (let j = 0; j < d; j++) {
        add(pick(side, plot, f, j, 3), cx(w - 1), y, cz(j), Math.PI / 2);
        add(pick(side, plot, f, j, 4), cx(0), y, cz(j), -Math.PI / 2);
      }
      const corner = P.corner?.[0];
      add(corner, cx(0), y, cz(d - 1), 0);
      add(corner, cx(w - 1), y, cz(d - 1), Math.PI / 2);
      add(corner, cx(w - 1), y, cz(0), Math.PI);
      add(corner, cx(0), y, cz(0), -Math.PI / 2);
    }
    // Roof: tiles, a trim round the edge, a rooftop unit.
    const y = c / 2 + (floors - 1) * c;
    for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) add(P.roof?.[0], cx(i), y, cz(j), 0);
    for (let i = 0; i < w; i++) { add(P.trim?.[0], cx(i), y, cz(d - 1), 0); add(P.trim?.[0], cx(i), y, cz(0), Math.PI); }
    for (let j = 0; j < d; j++) { add(P.trim?.[0], cx(w - 1), y, cz(j), Math.PI / 2); add(P.trim?.[0], cx(0), y, cz(j), -Math.PI / 2); }
    if (P.top?.length) add(pick(P.top, plot, floors), w > 1 ? -c * 0.3 : 0, y, 0, pick([0, Math.PI / 2, Math.PI], plot));

    const group = new THREE.Group();
    group.position.set(x, TOP, z);
    for (const [mat, geos] of byMat) {
      const merged = mergeGeometries(geos.map(keepBasic), false);
      geos.forEach((g) => g.dispose());
      if (!merged) continue;
      merged.userData.lod = true; // simplified far away (lod.js)
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = mesh.receiveShadow = false;
      group.add(mesh);
    }
    group.userData.height = floors * c;
    return group;
  }

  // mergeGeometries needs the same attributes everywhere: position and normal only (no textures).
  function keepBasic(g) {
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    return g;
  }

  // A landmark on its lot, with a neon kerb round the lot in the owner's colour.
  function buildLandmark(plot, seat) {
    const { x, z, kind, rot } = PLOTS[plot];
    const color = colorOf(seat);
    const group = new THREE.Group();
    group.position.set(x, TOP, z);
    const b = landmark?.(kind, color);
    if (b) { b.rotation.y = rot ?? 0; group.add(b); }
    const [sx, sy, sz] = b?.userData.size ?? [0.5, 0.5, 0.5];
    const turned = Math.abs(Math.sin(rot ?? 0)) > 0.5;
    group.add(kerb(turned ? sz : sx, turned ? sx : sz, color));
    group.userData.height = sy;
    group.userData.landmark = true;
    return group;
  }
  function kerb(w, d, color) {
    const pad = 0.05;
    const shape = new THREE.Shape().moveTo(-w / 2 - pad, -d / 2 - pad).lineTo(w / 2 + pad, -d / 2 - pad)
      .lineTo(w / 2 + pad, d / 2 + pad).lineTo(-w / 2 - pad, d / 2 + pad).closePath();
    const inner = 0.022;
    shape.holes.push(new THREE.Path().moveTo(-w / 2 - pad + inner, -d / 2 - pad + inner).lineTo(-w / 2 - pad + inner, d / 2 + pad - inner)
      .lineTo(w / 2 + pad - inner, d / 2 + pad - inner).lineTo(w / 2 + pad - inner, -d / 2 - pad + inner).closePath());
    const geo = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).translate(0, 0.006, 0);
    const mesh = new THREE.Mesh(geo, kerbMat(color));
    mesh.userData.own = true;
    return mesh;
  }
  const kerbMats = new Map();
  const kerbMat = (color) => {
    if (!kerbMats.has(color)) kerbMats.set(color, new THREE.MeshBasicMaterial({ color, toneMapped: false }));
    return kerbMats.get(color);
  };

  // Streets, always there (the model is shared with the library).
  const roads = streets?.clone();
  if (roads) {
    roads.name = 'cityStreets';
    roads.position.y = TOP;
    root.add(roads);
  }

  const base = new THREE.Group();
  base.position.y = TOP;
  root.add(base);
  const mega = megastructure && createMegastructure({ stage, parent: base, modules: megastructure, material: (m, seat) => material(m, colorOf(seat)) });

  function drop(t) {
    root.remove(t.group);
    // A landmark shares its model's geometry with the library: only its kerb is its own.
    // Street life's rooftop clutter (userData.borrowed) shares its geometry with the life library.
    t.group.traverse((o) => { if (!o.userData.borrowed && (!t.group.userData.landmark || o.userData.own)) o.geometry?.dispose(); });
  }

  // Rises a tower from `fromH` to its full height (or in from nothing).
  function rise(group, fromH) {
    const h = group.userData.height;
    const k0 = Math.max(0.01, Math.min(1, fromH / h));
    if (!animated || k0 >= 1) { group.scale.y = 1; stage.invalidate?.(); return; }
    group.scale.y = k0;
    stage.animate(650, (k) => { group.scale.y = k0 + (1 - k0) * k; }, (k) => 1 - (1 - k) ** 3);
  }

  return {
    root,
    sync(game) {
      if (disposed) return;
      mega?.sync(megaPlan(game));
      const plan = skylinePlan(game);
      const want = new Map(plan.map((t) => [t.plot, t]));
      for (const [plot, t] of towers) if (!want.has(plot)) { drop(t); towers.delete(plot); }
      for (const t of plan) {
        const had = towers.get(t.plot);
        if (had && had.seat === t.seat && had.floors === t.floors) continue;
        const fromH = had ? (had.seat === t.seat ? had.group.userData.height * had.group.scale.y : had.group.userData.height) : 0;
        if (had) drop(had);
        const group = PLOTS[t.plot].kind === 'snap' ? buildTower(t.plot, t.seat, t.floors) : buildLandmark(t.plot, t.seat);
        group.userData.plot = t.plot;
        root.add(group);
        towers.set(t.plot, { group, seat: t.seat, floors: t.floors });
        rise(group, Math.min(fromH, group.userData.height));
      }
      stage.invalidate?.();
    },
    setAnimated(on) { animated = !!on; mega?.setAnimated(on); },
    dispose() {
      disposed = true;
      for (const t of towers.values()) drop(t);
      towers.clear();
      for (const m of [...glowMats.values(), ...tintMats.values(), ...kerbMats.values()]) m.dispose();
      mega?.dispose();
      stage.scene.remove(root);
    },
  };
}
