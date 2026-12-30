// Commercial buildings on the board (rule "commercial").
//
// Each square's commercial building stands in the plaza's inner ring, straight in from its square,
// just inside the innermost network lane (behind the type-tier stations). Each type has its own
// model per level (models.commercial); without the models it is a plain stack of blocks.
// A working building has its owner's colour; an idle one (no permit, tier too low, or no owner)
// is grey and dark.
//
//   const com = createCommercialView(stage, { colors, models, parent });
//   com.sync(game)   // after every present(): rebuilds the buildings that changed
//   com.dispose()

import * as THREE from 'three';
import { SQUARES } from './logic.js';
import { LANES, V0, squareU, lanePt } from './lanes.js';

export const COM_AP = LANES.data.ap - 0.42;  // apothem of the building row (data lane ≈ 5.36); city lots
                                             // that reach this ring make way
const SCALE = 0.7;                           // of the plot and the plain blocks
const IDLE = '#6d6a7c';
const PLOT = new THREE.BoxGeometry(0.78, 0.02, 0.78);

// Where square i's building stands and which way it faces (its square): { pos, rotY }.
export function comSpot(i) {
  const u = squareU(i);
  const pos = lanePt(COM_AP, u, 0);
  // Outward normal of the octagon edge the square sits on.
  const edge = Math.floor(i / 5);
  const a = V0 + edge * Math.PI / 4 + Math.PI / 8;
  return { pos, rotY: Math.atan2(Math.cos(a), Math.sin(a)) };
}

// What should stand where, from the game state: [{ sq, level, seat, on }].
export function comBuildings(game) {
  const s = game.state;
  const out = [];
  (s.com ?? []).forEach((level, sq) => {
    if (!level || SQUARES[sq].kind !== 'property') return;
    const seat = s.owner[sq];
    out.push({ sq, level, seat, on: seat >= 0 && !s.players[seat]?.out && (game.comActive?.(sq) ?? 0) > 0 });
  });
  return out;
}

export function createCommercialView(stage, { colors, models = null, parent = stage.scene }) {
  const root = new THREE.Group();
  root.name = 'commercial';
  parent.add(root); // the board, so the buildings rise and go with it
  const built = new Map(); // sq → { key, group }
  const plotMats = new Map();
  const plotMat = (color, on) => {
    const k = `${color}|${on}`;
    if (!plotMats.has(k)) plotMats.set(k, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: on ? 0.85 : 0.35, depthWrite: false }));
    return plotMats.get(k);
  };
  let disposed = false;

  function make(b) {
    const g = new THREE.Group();
    const color = b.on ? colors[b.seat] ?? '#ffffff' : IDLE;
    const floors = b.level >= 2 ? [0, 1, 3] : [0, 3];
    const m = models?.commercial?.(SQUARES[b.sq].type, Math.min(b.level, 2), color);
    m?.scale.setScalar(1 / SCALE); // it is at board scale already
    if (m) {
      if (!b.on) dim(m);
      g.add(m);
    }
    let y = 0;
    for (const k of m ? [] : floors) {
      // Without the models: a dark block with a band in the colour.
      const w = 0.62 - floors.indexOf(k) * 0.08;
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, 0.25, w), new THREE.MeshStandardMaterial({ color: 0x17122a, roughness: 0.5, metalness: 0.3 }));
      body.position.y = y + 0.125;
      const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.03, 0.05, w + 0.03), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: b.on ? 1.25 : 0.2, roughness: 0.4 }));
      band.position.y = y + 0.27;
      g.add(body, band);
      y += 0.3;
    }
    // A lit plot in the owner's colour marks it as a commercial building (grey and faint when idle).
    const plot = new THREE.Mesh(PLOT, plotMat(color, b.on));
    plot.position.y = 0.012;
    plot.renderOrder = 2;
    g.add(plot);
    const { pos, rotY } = comSpot(b.sq);
    g.position.copy(pos);
    g.rotation.y = rotY;
    g.scale.setScalar(SCALE);
    return g;
  }
  // Idle: the glow goes out (the windows stay as they are, so it still reads as the same building).
  function dim(obj) {
    obj.traverse((o) => {
      if (!o.isMesh) return;
      const swap = (m) => {
        if (!m.emissive || m.emissiveIntensity === 0) return m;
        const c = m.clone();
        c.emissiveIntensity *= 0.15;
        c.userData = { ...c.userData, comIdle: true };
        return c;
      };
      o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
    });
  }
  function drop(entry) {
    entry.group.removeFromParent();
    entry.group.traverse((o) => {
      if (!o.isMesh || o.geometry === PLOT) return;
      for (const m of [o.material].flat()) if (m.userData?.comIdle) m.dispose();
      if (!models) { o.geometry.dispose(); [o.material].flat().forEach((m) => m.dispose()); }
    });
  }

  return {
    root,
    sync(game) {
      if (disposed) return;
      const want = comBuildings(game);
      const seen = new Set();
      let changed = false;
      for (const b of want) {
        seen.add(b.sq);
        const key = `${b.level}|${b.seat}|${b.on}`;
        const cur = built.get(b.sq);
        if (cur?.key === key) continue;
        if (cur) drop(cur);
        const group = make(b);
        root.add(group);
        built.set(b.sq, { key, group });
        changed = true;
      }
      for (const [sq, entry] of built) if (!seen.has(sq)) { drop(entry); built.delete(sq); changed = true; }
      if (changed) stage.invalidate();
    },
    dispose() {
      disposed = true;
      for (const entry of built.values()) drop(entry);
      built.clear();
      for (const m of plotMats.values()) m.dispose();
      root.removeFromParent();
    },
  };
}
