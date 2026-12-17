// Neon Chess — the "Classic glass" look: traditional (Staunton-style) pieces made in code, clear
// glass with a glowing core in the side's colour. Easy to tell apart at a glance: every piece has
// its classic outline (the king's cross and the knight's horse head face the camera side-on).
//
// Same piece object as pieces.js (group, body, type, seat, color, setFlash), with no rig: the
// renderer slides these pieces instead of walking them.

import * as THREE from 'three';
import { PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING } from './engine.js';
import { sideColor } from './plaza.js';

// Height of each glass piece on the board, in squares (pieces.js has the neon models' heights).
export const GLASS_HEIGHT = { [PAWN]: 0.72, [KNIGHT]: 1.0, [BISHOP]: 1.04, [ROOK]: 0.84, [QUEEN]: 1.2, [KING]: 1.4 };

// ───────────────────────────── shapes ─────────────────────────────
// Lathe profiles: [radius, height] from the bottom centre to the top centre.

const arc = (cx, cy, r, from, to, n = 10) => Array.from({ length: n + 1 }, (_, i) => {
  const a = from + (to - from) * (i / n);
  return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
});

// The foot every piece shares: a wide disc with two steps.
const foot = (r = 0.3) => [[0, 0], [r, 0], [r, 0.045], [r * 0.9, 0.07], [r * 0.82, 0.085], [r * 0.8, 0.11], [r * 0.68, 0.13]];

const PROFILES = {
  [PAWN]: () => [...foot(0.28), [0.15, 0.17], [0.09, 0.3], [0.085, 0.36], [0.15, 0.385], [0.15, 0.41], [0.09, 0.43],
    ...arc(0, 0.56, 0.135, -Math.PI / 2 + 0.75, Math.PI / 2, 12)],
  [ROOK]: () => [...foot(0.31), [0.19, 0.17], [0.165, 0.3], [0.17, 0.52], [0.2, 0.6], [0.235, 0.63], [0.235, 0.72], [0.14, 0.72], [0.14, 0.7], [0, 0.7]],
  [BISHOP]: () => [...foot(0.29), [0.17, 0.18], [0.11, 0.38], [0.075, 0.56], [0.075, 0.6], [0.16, 0.625], [0.16, 0.655], [0.085, 0.675],
    ...arc(0, 0.8, 0.13, -Math.PI / 2 + 0.55, Math.PI / 2 - 0.35, 12), [0.035, 0.94], ...arc(0, 0.985, 0.045, -Math.PI / 2 + 0.3, Math.PI / 2, 6)],
  [QUEEN]: () => [...foot(0.31), [0.18, 0.18], [0.12, 0.4], [0.085, 0.66], [0.085, 0.72], [0.18, 0.75], [0.18, 0.78], [0.1, 0.8],
    [0.13, 0.84], [0.13, 0.86], [0.09, 0.88], [0.105, 0.95], [0.185, 1.05], [0.17, 1.065], [0.08, 1.06], ...arc(0, 1.08, 0.075, -0.1, Math.PI / 2, 6)],
  [KING]: () => [...foot(0.32), [0.19, 0.18], [0.125, 0.42], [0.09, 0.7], [0.09, 0.76], [0.19, 0.79], [0.19, 0.82], [0.105, 0.84],
    [0.135, 0.88], [0.135, 0.9], [0.095, 0.92], [0.11, 0.98], [0.165, 1.08], [0.15, 1.1], ...arc(0, 1.1, 0.1, 0, Math.PI / 2, 6)],
};

const WHITE = new THREE.Color('#ffffff');

const lathe = (pts, segments = 40) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)), segments);

// The knight: a lathe foot with a horse head on top (a side outline, extruded and rounded).
// The head looks along +z, the way every piece faces before the renderer turns it.
function knightGeometries() {
  const base = lathe([...foot(0.3), [0.2, 0.17], [0.19, 0.2], [0, 0.2]]);
  const s = new THREE.Shape();
  // (u, v): u = forward, v = up
  s.moveTo(-0.17, 0.17);
  s.bezierCurveTo(-0.22, 0.35, -0.2, 0.6, -0.14, 0.76);      // back of the neck
  s.bezierCurveTo(-0.11, 0.84, -0.08, 0.88, -0.05, 0.9);     // mane
  s.lineTo(-0.03, 1.0);                                      // ear
  s.lineTo(0.03, 0.9);
  s.bezierCurveTo(0.12, 0.86, 0.22, 0.76, 0.29, 0.64);       // forehead
  s.bezierCurveTo(0.33, 0.58, 0.31, 0.53, 0.26, 0.52);       // nose
  s.lineTo(0.21, 0.54);                                      // mouth
  s.lineTo(0.23, 0.5);
  s.bezierCurveTo(0.17, 0.45, 0.11, 0.47, 0.05, 0.52);       // jaw
  s.bezierCurveTo(0.03, 0.45, 0.06, 0.37, 0.12, 0.3);        // throat and chest
  s.bezierCurveTo(0.16, 0.25, 0.17, 0.2, 0.16, 0.17);
  s.lineTo(-0.17, 0.17);
  const head = new THREE.ExtrudeGeometry(s, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.025, bevelSegments: 4, curveSegments: 18 });
  head.translate(0, 0, -0.07);           // centred on its thickness
  head.rotateY(-Math.PI / 2);            // outline drawn along +x → looks along +z
  // the glowing core: the same outline, thin and a little smaller (shrunk towards the head's middle)
  const core = new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: false, curveSegments: 18 });
  core.translate(-0.05, -0.58, -0.035).scale(0.84, 0.86, 1).translate(0.05, 0.58, 0);
  core.rotateY(-Math.PI / 2);
  return { shell: [base, head], core: [shrink(base), core] };
}

// A lathe part's glowing core: narrower, a little lower, lifted off the foot.
const shrink = (geo) => geo.clone().scale(0.52, 0.92, 0.52).translate(0, 0.035, 0);

// The king's cross: upright plus a crossbar along z (seen whole from the camera's side view).
function crossGeometries() {
  const up = new THREE.BoxGeometry(0.06, 0.24, 0.06); up.translate(0, 1.27, 0);
  const bar = new THREE.BoxGeometry(0.06, 0.06, 0.18); bar.translate(0, 1.31, 0);
  return [up, bar];
}

// The rook's battlements: four blocks around the top.
function crownGeometries() {
  return [0, 1, 2, 3].map((i) => new THREE.LatheGeometry([[0.14, 0.72], [0.235, 0.72], [0.235, 0.82], [0.14, 0.82], [0.14, 0.72]].map(([r, y]) => new THREE.Vector2(r, y)), 6, i * Math.PI / 2 + 0.2, Math.PI / 2 - 0.4));
}

// The queen's coronet: small balls on the crown's rim.
function coronetGeometries() {
  return Array.from({ length: 8 }, (_, i) => {
    const g = new THREE.SphereGeometry(0.03, 10, 8);
    const a = (i / 8) * Math.PI * 2;
    g.translate(Math.cos(a) * 0.175, 1.08, Math.sin(a) * 0.175);
    return g;
  });
}

// Geometries are made once per piece type and shared by every piece (and both sides).
const shapes = new Map();
function shapeOf(type) {
  if (shapes.has(type)) return shapes.get(type);
  let parts;
  if (type === KNIGHT) parts = knightGeometries();
  else {
    const shell = [lathe(PROFILES[type]())];
    if (type === KING) shell.push(...crossGeometries());
    if (type === ROOK) shell.push(...crownGeometries());
    if (type === QUEEN) shell.push(...coronetGeometries());
    parts = { shell, core: shell.map(shrink) };
  }
  for (const g of [...parts.shell, ...parts.core]) g.computeVertexNormals();
  shapes.set(type, parts);
  return parts;
}

// ───────────────────────────── materials ─────────────────────────────

// Clear glass: mostly see-through, bright edges (a rim that glows a little in the side's colour)
// and sharp highlights from the plaza lights.
function glassMaterial(color) {
  const m = new THREE.MeshPhysicalMaterial({
    color: '#d8e8ff', metalness: 0, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.04,
    transparent: true, opacity: 0.22, depthWrite: false, side: THREE.FrontSide,
  });
  const uniforms = { uRim: { value: color.clone().lerp(new THREE.Color('#ffffff'), 0.3) }, uFlash: { value: new THREE.Color(0, 0, 0) } };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRim; uniform vec3 uFlash;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float rim = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.2);
        totalEmissiveRadiance += uRim * rim * 1.1 + uFlash;
        diffuseColor.a = clamp(diffuseColor.a + rim * 0.55, 0.0, 1.0);`);
  };
  m.customProgramCacheKey = () => 'neon-chess-glass';
  m.userData.glass = uniforms;
  return m;
}

// The glowing core inside the glass: pure light in the side's colour.
const coreMaterial = (color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });

// ───────────────────────────── pieces ─────────────────────────────

// One glass piece: the glass shell with a smaller glowing core of the same shape inside.
export function createGlassPiece(type, seat) {
  const color = sideColor(seat);
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const model = new THREE.Group();
  body.add(model);
  const glass = glassMaterial(color);
  const core = coreMaterial(color);
  const shape = shapeOf(type);
  for (const geo of shape.core) {
    const inner = new THREE.Mesh(geo, core);
    inner.renderOrder = 1;
    inner.userData.sharedGeometry = true;
    model.add(inner);
  }
  for (const geo of shape.shell) {
    const shell = new THREE.Mesh(geo, glass);
    shell.renderOrder = 2;            // after the core: the glow shows through the glass
    shell.userData.sharedGeometry = true;
    model.add(shell);
  }

  // a faint glowing ring on the square, like the neon pieces
  const ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.014, 6, 40), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.012;
  group.add(ring);

  const piece = { type, seat, group, body, model, rig: null, ring, attachments: [], color, glass: true };
  piece.setFlash = (c, k = 1) => {
    glass.userData.glass.uFlash.value.copy(c).multiplyScalar(k * 0.8);
    core.color.copy(color).lerp(WHITE, Math.min(1, k * 0.5));
  };
  return piece;
}
