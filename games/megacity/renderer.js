// Megacity Tycoon renderer: a neon octagon city. The board texture carries the squares; 3D on top
// shows what changes: player pawns, owner rings, apartment towers, type-network arcs, district
// permits, the centre panel (round, city effects) and floating money.
//
// present() animates the events of a move, then sync() reconciles every visual with the state, so
// anything an event doesn't animate (or a resumed game) still ends up right.

import * as THREE from 'three';
import { ease, badgeSprite, blobShadow } from '../../renderer/stage.js';
import { Die } from '../../renderer/dice.js';
import { SQUARES, DISTRICTS, TYPES, TYPE_NAMES, TYPE_SQUARES, DISTRICT_SQUARES, COUNCIL } from './logic.js';
import { createCards } from './card.js';
import { createCommercialView } from './commercial.js';
import { createCity } from './city/index.js';
import { drawBoard, squarePolygon, squareFrame, districtPlate, octagon, R_IN, R_BOARD, WORLD, DISTRICT_COLORS } from './board.js';

const THICK = 0.35;
const BEVEL = 0.05;
const TOP = THICK + BEVEL + 0.002;   // the bevel lifts the top face above THICK
const NEON_A = '#22d3ee', NEON_B = '#e879f9';

const v3 = ([x, z], y = TOP) => new THREE.Vector3(x, y, z);

function emissive(color, intensity = 1.6, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.4, ...extra });
}

function shapeFrom(pts) {
  const s = new THREE.Shape();
  pts.forEach(([x, z], n) => (n ? s.lineTo(x, z) : s.moveTo(x, z)));
  s.closePath();
  return s;
}

// A flat mesh lying on the board from [x, z] points (shape y → world z). The rotation turns the
// face downwards, so these materials are double-sided.
function flatMesh(shape, material, y) {
  material.side = THREE.DoubleSide;
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(geo, material);
  m.position.y = y;
  return m;
}

function buildBoard(tex) {
  const shape = shapeFrom(octagon(R_BOARD));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: THICK, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: 0.08, bevelSegments: 2 });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, THICK, 0);
  tex.repeat.set(1 / WORLD, -1 / WORLD);
  tex.offset.set(0.5, 0.5);
  const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
  const side = new THREE.MeshStandardMaterial({ color: 0x120e1e, roughness: 0.4, metalness: 0.35 });
  const mesh = new THREE.Mesh(geo, [top, side]);
  // neon rails: the outer rim (cyan) and the inner ring around the plaza (magenta)
  const tube = (r, color, radius) => {
    const pts = octagon(r).map((p) => v3(p, TOP + 0.06));
    const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.02);
    return new THREE.Mesh(new THREE.TubeGeometry(curve, 240, radius, 8, true), emissive(color, 2.2));
  };
  mesh.add(tube(R_BOARD - 0.06, NEON_A, 0.06), tube(R_IN - 0.06, NEON_B, 0.04));
  return mesh;
}

// Low skyline in the back of the plaza: dark towers with lit windows.
function windowTexture() {
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = '#120f1f';
  g.fillRect(0, 0, 64, 128);
  for (let y = 6; y < 124; y += 10) {
    for (let x = 6; x < 60; x += 12) {
      const r = (x * 7 + y * 13) % 11;
      g.fillStyle = r < 3 ? '#ffd36b' : r < 5 ? '#7dd3fc' : r < 6 ? '#f0abfc' : '#221b36';
      g.fillRect(x, y, 6, 5);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function buildSkyline() {
  const group = new THREE.Group();
  const tex = windowTexture();
  // [x, z, width, height]: low, and kept away from the top squares so nothing hides them
  const spots = [
    [-2.9, -2.2, 0.8, 0.8], [-1.8, -3.1, 0.9, 1.15], [-0.6, -2.4, 0.8, 1.45], [0.6, -3.2, 1.0, 1.0], [1.8, -2.3, 0.85, 1.3],
    [2.9, -2.9, 0.75, 0.75], [-3.9, -1.2, 0.6, 0.55], [3.9, -1.3, 0.65, 0.6], [-1.2, -1.4, 0.6, 0.7], [1.1, -1.5, 0.6, 0.85],
  ];
  for (const [x, z, w, h] of spots) {
    const t = tex.clone();
    t.needsUpdate = true;
    t.repeat.set(w, h / 1.6);
    const walls = new THREE.MeshStandardMaterial({ color: 0x15111f, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.9, roughness: 0.6, map: t });
    const roof = new THREE.MeshStandardMaterial({ color: 0x1a1528, roughness: 0.7 });
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * 0.9), [walls, walls, roof, roof, walls, walls]);
    b.position.set(x, TOP + h / 2, z);
    b.userData.height = h;
    // a thin neon outline around the roof
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, 0.001, w * 0.9)),
      new THREE.LineBasicMaterial({ color: Math.round(x * 3 + z) % 2 ? NEON_A : NEON_B }));
    edge.position.y = h / 2 + 0.002;
    b.add(edge);
    group.add(b);
  }
  return group;
}

// Player pawn: a dark pedestal with a glowing rim, a cube in the seat colour, a small dome on
// top. The halo (a ring on the board) and a stronger glow mark the player whose turn it is.
// Jackpot or bust: a gold neon coin, HEADS on top, TAILS underneath.
// turn: how far to rotate the drawing so it reads upright on that cylinder cap (the top cap maps
// canvas up to +x; the bottom cap, once the coin has flipped, maps canvas right to -z).
function coinFace(label, sub, turn) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(110, 100, 20, 128, 128, 128);
  grad.addColorStop(0, '#fff3b0');
  grad.addColorStop(0.6, '#f5b82e');
  grad.addColorStop(1, '#a86a12');
  g.fillStyle = grad;
  g.beginPath(); g.arc(128, 128, 126, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(90, 50, 5, 0.75)';
  g.lineWidth = 8;
  g.beginPath(); g.arc(128, 128, 108, 0, Math.PI * 2); g.stroke();
  g.translate(128, 128);
  g.rotate(turn);
  g.fillStyle = '#5a3205';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 120px "Inter", "Segoe UI", system-ui, sans-serif';
  g.fillText(label, 0, -10);
  g.font = '800 30px "Inter", "Segoe UI", system-ui, sans-serif';
  g.fillText(sub, 0, 68);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCoin() {
  const edge = new THREE.MeshStandardMaterial({ color: 0xd99a1f, metalness: 0.8, roughness: 0.3, emissive: 0x7a4a05, emissiveIntensity: 0.4 });
  const face = (tex) => new THREE.MeshStandardMaterial({ map: tex, metalness: 0.35, roughness: 0.35, emissive: 0xffc94a, emissiveMap: tex, emissiveIntensity: 0.35 });
  const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.12, 56), [edge, face(coinFace('H', 'HEADS', -Math.PI / 2)), face(coinFace('T', 'TAILS', Math.PI / 2))]);
  return coin;
}

function makePawn(color) {
  const g = new THREE.Group();
  const body = new THREE.Group();

  // Shared materials: every player-colour detail uses this ONE material instance.
  // The game can recolour the whole pawn by changing accent.emissive.
  const dark = new THREE.MeshStandardMaterial({
    color: 0x171522, roughness: 0.42, metalness: 0.58
  });
  const armor = new THREE.MeshStandardMaterial({
    color: 0x343044, roughness: 0.34, metalness: 0.72,
    emissive: 0x171522, emissiveIntensity: 0.04
  });
  const soft = new THREE.MeshStandardMaterial({
    color: 0x242131, roughness: 0.78, metalness: 0.12
  });
  // Base colour is the player colour too (not white): with a white base the lit accents wash
  // out to white under this board's lights and the players can't be told apart.
  const accent = new THREE.MeshStandardMaterial({
    color,
    emissive: new THREE.Color(color),
    emissiveIntensity: 0.9,
    roughness: 0.28,
    metalness: 0.18
  });

  const addMesh = (name, geometry, material, position, scale = null) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.position.set(...position);
    if (scale) mesh.scale.set(...scale);
    body.add(mesh);
    return mesh;
  };

  const addLimb = (name, a, b, radius, material, radialSegments = 8) => {
    const start = new THREE.Vector3(...a);
    const end = new THREE.Vector3(...b);
    const direction = end.clone().sub(start);
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.88, radius, direction.length(), radialSegments),
      material
    );
    mesh.name = name;
    mesh.position.copy(start.clone().add(end).multiplyScalar(0.5));
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    body.add(mesh);
    return mesh;
  };

  // Display plinth and its player-coloured neon rim.
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.37, 0.13, 24), dark);
  pedestal.name = 'Pawn_Pedestal';
  pedestal.position.y = 0.065;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.325, 0.022, 6, 32), accent);
  rim.name = 'PLAYER_ACCENT_PedestalRim';
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.13;

  // Boots and legs.
  addMesh('Boot_L', new THREE.BoxGeometry(0.15, 0.105, 0.22), dark, [-0.105, 0.205, 0.035]);
  addMesh('Boot_R', new THREE.BoxGeometry(0.15, 0.105, 0.22), dark, [0.105, 0.205, 0.035]);
  addLimb('Leg_L', [-0.105, 0.24, 0], [-0.105, 0.49, 0], 0.065, soft);
  addLimb('Leg_R', [0.105, 0.24, 0], [0.105, 0.49, 0], 0.065, soft);

  // Compact armored jacket / torso.
  addMesh('Torso', new THREE.CylinderGeometry(0.145, 0.205, 0.36, 7), armor, [0, 0.62, 0]);
  addMesh('ChestPlate', new THREE.BoxGeometry(0.23, 0.19, 0.055), dark, [0, 0.67, 0.145]);
  addMesh('Shoulder_L', new THREE.SphereGeometry(0.105, 8, 6), armor, [-0.225, 0.755, 0]);
  addMesh('Shoulder_R', new THREE.SphereGeometry(0.105, 8, 6), armor, [0.225, 0.755, 0]);

  // Arms angle slightly outward to keep a readable miniature silhouette.
  addLimb('Arm_L', [-0.235, 0.75, 0], [-0.30, 0.49, 0.015], 0.061, soft);
  addLimb('Arm_R', [0.235, 0.75, 0], [0.30, 0.49, 0.015], 0.061, soft);
  addMesh('Glove_L', new THREE.SphereGeometry(0.064, 8, 6), dark, [-0.30, 0.465, 0.015]);
  addMesh('Glove_R', new THREE.SphereGeometry(0.064, 8, 6), dark, [0.30, 0.465, 0.015]);

  // Neck and helmet.
  addMesh('Neck', new THREE.CylinderGeometry(0.055, 0.065, 0.09, 8), dark, [0, 0.84, 0]);
  addMesh('Helmet', new THREE.SphereGeometry(0.145, 10, 8), armor, [0, 0.99, 0]);
  addMesh('Helmet_Crown', new THREE.BoxGeometry(0.19, 0.055, 0.19), dark, [0, 1.085, -0.005]);

  // All colour-coded pieces below share `accent`. Their names are stable for inspection
  // or future GLB/procedural asset tooling.
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.174, 0.025, 6, 24), accent);
  belt.name = 'PLAYER_ACCENT_Belt';
  belt.rotation.x = Math.PI / 2;
  belt.position.set(0, 0.485, 0);
  body.add(belt);

  const headband = new THREE.Mesh(new THREE.TorusGeometry(0.132, 0.018, 6, 24), accent);
  headband.name = 'PLAYER_ACCENT_Headband';
  headband.rotation.x = Math.PI / 2;
  headband.position.set(0, 1.025, 0);
  body.add(headband);

  // Small visor strip, facing the board camera-facing side (+Z).
  addMesh('PLAYER_ACCENT_Visor', new THREE.BoxGeometry(0.17, 0.035, 0.025), accent, [0, 1.005, 0.132]);
  // Wrist cuffs use the same material, so they always match the belt and headband.
  const cuffL = new THREE.Mesh(new THREE.TorusGeometry(0.061, 0.012, 5, 12), accent);
  cuffL.name = 'PLAYER_ACCENT_Wrist_L';
  cuffL.position.set(-0.30, 0.49, 0.015);
  cuffL.rotation.x = Math.PI / 2;
  body.add(cuffL);
  const cuffR = cuffL.clone();
  cuffR.name = 'PLAYER_ACCENT_Wrist_R';
  cuffR.position.x = 0.30;
  body.add(cuffR);

  body.add(pedestal, rim);
  body.position.y = TOP;
  body.scale.setScalar(1.2); // big enough to spot across the board

  const shadow = blobShadow(0.72);
  shadow.position.y = TOP + 0.004;
  const halo = new THREE.Mesh(
    new THREE.RingGeometry(0.62, 0.86, 40),
    new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.6,
      depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending
    })
  );
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = TOP + 0.008;
  halo.renderOrder = 2;
  halo.visible = false;

  g.add(shadow, halo, body);
  g.userData = { body, shadow, halo, main: armor, rim: accent, accent };
  return g;
}

// A pawn from a 3D model (city/models.js) in place of makePawn's figure. Same
// userData as makePawn, plus `model` (walk cycle and facing, see walkPath()).
function modelPawn(model, color) {
  const g = new THREE.Group();
  const body = model.body;
  body.position.y = TOP;
  const shadow = blobShadow(0.72);
  shadow.position.y = TOP + 0.004;
  const halo = new THREE.Mesh(
    new THREE.RingGeometry(0.62, 0.86, 40),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
  );
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = TOP + 0.008;
  halo.renderOrder = 2;
  halo.visible = false;
  g.add(shadow, halo, body);
  g.userData = { body, shadow, halo, main: model.main, rim: model.accent, accent: model.accent, model };
  return g;
}

// Canvas sprite with text (floating money, labels).
function textSprite(text, color, { size = 0.9, font = 800 } = {}) {
  const cv = document.createElement('canvas');
  const g = cv.getContext('2d');
  const fontCss = `${font} 64px "Inter", "Segoe UI", system-ui, sans-serif`;
  g.font = fontCss;
  const w = Math.ceil(g.measureText(text).width) + 40;
  cv.width = w; cv.height = 96;
  g.font = fontCss;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 10;
  g.strokeStyle = 'rgba(10, 8, 18, 0.85)';
  g.strokeText(text, w / 2, 50);
  g.shadowColor = color;
  g.shadowBlur = 16;
  g.fillStyle = color;
  g.fillText(text, w / 2, 50);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(size * w / 96, size, 1);
  s.renderOrder = 12;
  return s;
}

// The centre panel: round counter and the city effects running now.
const EFFECT_TEXT = {
  zoning: 'Zoning freeze — no apartments', merger: 'Merger season — takeovers 1.5×', typeboom: '{type} fees ×2', blackout: 'Blackout in {district}',
  rentcap: 'Rent cap in {district}', construction: 'Construction boom — apartments −25%', taxholiday: 'Tax holiday — no City Levy',
  transitstrike: 'Transit strike — no Transit fees', foodshortage: 'Food shortage — Food fees ×2', crackdown: 'Crackdown — no takeovers', goldrush: 'Gold rush — Payday 300',
};
const fmt = (n) => Math.round(n).toLocaleString('en-US');
// active: { name, color, net, cash } for the player whose turn it is, or null.
function drawPanel(cv, state, rules, active) {
  const g = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  g.clearRect(0, 0, W, H);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const max = rules?.maxRounds;
  g.font = '900 120px "Inter", "Segoe UI", system-ui, sans-serif';
  g.shadowColor = NEON_A;
  g.shadowBlur = 30;
  g.fillStyle = '#e0faff';
  g.fillText(max ? `ROUND ${Math.min(state.round, max)} / ${max}` : `ROUND ${state.round}`, W / 2, 90);
  // the active player's net worth: cash plus what they own, at cost
  if (active) {
    g.font = '900 70px "Inter", "Segoe UI", system-ui, sans-serif';
    g.shadowColor = active.color;
    g.shadowBlur = 22;
    g.fillStyle = active.color;
    g.fillText(`${active.name.toUpperCase()} · NET WORTH ${fmt(active.net)} cr`, W / 2, 200);
    g.shadowBlur = 0;
    g.font = '600 44px "Inter", "Segoe UI", system-ui, sans-serif';
    g.fillStyle = 'rgba(244, 241, 234, 0.6)';
    g.fillText(`cash ${fmt(active.cash)} + property, towers and upgrades ${fmt(active.net - active.cash)}`, W / 2, 262);
  }
  g.shadowBlur = 0;
  const top = active ? 336 : 210;
  const lines = (state.effects ?? []).map((e) => (EFFECT_TEXT[e.kind] ?? e.kind)
    .replace('{type}', TYPE_NAMES[e.type] ?? '').replace('{district}', DISTRICTS[e.district]?.name ?? ''));
  if (state.sideVote) lines.push('City Council vote open — !vote');
  g.font = '700 50px "Inter", "Segoe UI", system-ui, sans-serif';
  g.font = '700 46px "Inter", "Segoe UI", system-ui, sans-serif';
  lines.slice(0, active ? 4 : 5).forEach((t, n) => {
    g.fillStyle = n < (state.effects?.length ?? 0) ? '#ffd36b' : '#f0abfc';
    g.fillText(t, W / 2, top + n * 60);
  });
  if (!lines.length) {
    g.fillStyle = 'rgba(244, 241, 234, 0.45)';
    g.fillText('No city events this round', W / 2, top);
  }
}

// look: 'calm' (default: nothing moves by itself, so the board is only drawn when something
// happens) or 'life' (traffic). The 3D city and its models (city/) are loaded during the intro;
// if that fails, the pawns, towers, networks and skyline fall back to the shapes built here.
export function createRenderer(stage, { seats, look = null }) {
  let city = null;
  let models = null;
  let commercial = null;
  let disposed = false;
  const colors = seats.map((s) => s.color);
  const root = new THREE.Group();
  const drones = [];
  const rings = new Map();       // square → ring mesh
  const towers = new Map();      // square → { group, levels }
  const permitChips = new Map(); // `${g}:${d}` → mesh
  let network = new THREE.Group();
  const decor = [];
  let board, skyline, panel, panelCv, panelTex, dice = [];
  let rules = {};

  // ── state → visuals ──

  function spot(g, state) {
    const pos = state.players[g].pos;
    const here = state.players.map((p, i) => [p, i]).filter(([p]) => !p.out && p.pos === pos).map(([, i]) => i);
    const f = squareFrame(pos);
    const k = here.indexOf(g);
    if (here.length < 2) return v3(f.drone, 0);
    // Five or six model pawns stand on six places, so no shoulders go through one another.
    const a = models?.pawn && here.length >= 5 ? Math.PI / 6 + k * Math.PI / 3 : (k / here.length) * Math.PI * 2 + Math.PI / 4;
    return v3([f.drone[0] + Math.cos(a) * 0.7, f.drone[1] + Math.sin(a) * 0.7], 0);
  }

  function ringFor(i, color) {
    let r = rings.get(i);
    if (!r) {
      const pts = squarePolygon(i);
      const c = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
      const inner = pts.map((p) => [c[0] + (p[0] - c[0]) * 0.86, c[1] + (p[1] - c[1]) * 0.9]);
      const shape = shapeFrom(pts);
      shape.holes.push(new THREE.Path(inner.map(([x, z]) => new THREE.Vector2(x, z)).reverse()));
      r = flatMesh(shape, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false }), TOP + 0.01);
      r.renderOrder = 2;
      root.add(r);
      rings.set(i, r);
    }
    r.material.color.set(color);
    r.visible = true;
    return r;
  }

  function towerFor(i) {
    let t = towers.get(i);
    if (!t) {
      const group = new THREE.Group();
      const f = squareFrame(i);
      group.position.copy(v3(f.tower));
      root.add(group);
      t = { group, levels: [] };
      towers.set(i, t);
    }
    return t;
  }

  const LEVEL_H = 0.3;
  // Model apartments stand square to their side of the board.
  const towerTurn = (i) => { const o = squareFrame(i).out; return Math.atan2(o[0], o[1]); };
  function setTower(i, n, color, animate = false) {
    const t = towerFor(i);
    // With the models: one whole apartment building per level (models.aptTower), swapped as it grows.
    if (models?.aptTower && t.n !== n) {
      const old = t.levels.pop();
      old?.removeFromParent();
      t.n = n;
      const custom = n > 0 ? models.aptTower(n, color, i) : null; // i: the tower's own look
      if (custom) {
        custom.rotation.y = towerTurn(i);
        t.group.add(custom);
        t.levels.push(custom);
        if (animate) {
          const from = old ? Math.min(1, (old.userData.height ?? 0) / custom.userData.height) : 0.01;
          custom.scale.y = from;
          return stage.animate(420, (q) => { custom.scale.y = Math.max(0.01, from + (1 - from) * q); }, ease.outBack);
        }
      }
    }
    if (models?.aptTower) {
      for (const l of t.levels) l.userData.tint?.(color);
      return Promise.resolve();
    }
    while (t.levels.length > n) t.levels.pop().removeFromParent();
    const grows = [];
    while (t.levels.length < n) {
      const k = t.levels.length;
      const level = new THREE.Group();
      const w = 0.62 - k * 0.07;
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, LEVEL_H * 0.82, w), new THREE.MeshStandardMaterial({ color: 0x17122a, roughness: 0.5, metalness: 0.3 }));
      body.position.y = LEVEL_H * 0.41;
      const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.03, LEVEL_H * 0.16, w + 0.03), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: 1.25, roughness: 0.4 }));
      band.position.y = LEVEL_H * 0.9;
      level.add(body, band);
      level.position.y = k * LEVEL_H;
      t.group.add(level);
      t.levels.push(level);
      if (animate) {
        level.scale.y = 0.01;
        grows.push(stage.animate(420, (q) => { level.scale.y = Math.max(0.01, q); }, ease.outBack));
      }
    }
    for (const l of t.levels) { if (l.userData.tint) l.userData.tint(color); else l.children[1].material.emissive.set(color); }
    return Promise.all(grows);
  }

  function tierOf(game, g, t, state) {
    if (typeof game?.tier === 'function') return game.tier(g, t);
    const counts = rules.tierCounts ?? [2, 4, 6];
    const c = TYPE_SQUARES[t].filter((i) => state.owner[i] === g).length;
    let k = state.bought?.[g]?.[TYPES.indexOf(t)] ?? 0;
    while (k > 0 && c < counts[k - 1]) k--;
    return k;
  }

  // Arcs linking a player's properties of one type once they hold a tier (brighter per tier).
  function buildNetwork(game, state) {
    network.removeFromParent();
    network.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
    network = new THREE.Group();
    if (city) return; // city/board-networks.js draws them instead
    state.players.forEach((p, g) => {
      if (p.out) return;
      for (const t of TYPES) {
        const tier = tierOf(game, g, t, state);
        if (!tier) continue;
        const sq = TYPE_SQUARES[t].filter((i) => state.owner[i] === g);
        for (let n = 0; n + 1 < sq.length; n++) {
          const a = v3(squareFrame(sq[n]).center, TOP + 0.15);
          const b = v3(squareFrame(sq[n + 1]).center, TOP + 0.15);
          const mid = a.clone().add(b).multiplyScalar(0.5);
          mid.y += 1.1 + a.distanceTo(b) * 0.25;
          const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
          const mat = new THREE.MeshBasicMaterial({ color: colors[g], transparent: true, opacity: [0, 0.55, 0.75, 1][tier], depthWrite: false });
          const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, [0, 0.04, 0.06, 0.085][tier], 6, false), mat);
          tube.renderOrder = 3;
          network.add(tube);
        }
      }
    });
    root.add(network);
  }

  function syncPermits(state) {
    for (const m of permitChips.values()) m.visible = false;
    (state.permits ?? []).forEach((list, g) => list.forEach((has, d) => {
      if (!has || state.players[g].out) return;
      const key = `${g}:${d}`;
      let m = permitChips.get(key);
      if (!m) {
        // two rows of three in the free rim space before the district name
        const pl = districtPlate(d);
        const along = -(pl.half - 0.45 - (g % 3) * 0.36);
        const outward = g < 3 ? 0.2 : -0.2;
        m = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.06, 18), emissive(colors[g], 1.2));
        m.position.copy(v3([pl.center[0] + pl.along[0] * along + pl.out[0] * outward, pl.center[1] + pl.along[1] * along + pl.out[1] * outward], TOP + 0.04));
        root.add(m);
        permitChips.set(key, m);
      }
      m.visible = true;
    }));
  }

  let lastGame = null;
  const cards = createCards(stage, { colors, names: seats.map((s) => s.name) });
  function activeInfo() {
    const st = lastGame?.state;
    if (active == null || !st || st.players[active]?.out || st.phase === 'over') return null;
    const net = typeof lastGame.netWorth === 'function' ? lastGame.netWorth(active) : st.players[active].cash;
    return { name: seats[active]?.name ?? '', color: colors[active], net, cash: st.players[active].cash };
  }
  function syncPanel(state) {
    drawPanel(panelCv, state, rules, activeInfo());
    panelTex.needsUpdate = true;
  }

  // Effects running now, shown where they apply: tinted districts or types with a label, a tag
  // on City Levy / Payday Uplink, and tags above pawns for effects on one player. Rebuilt on
  // every sync, so a marker disappears the moment its effect ends.
  let effectsGroup = new THREE.Group();
  const EFFECT_STYLE = {
    rentcap: { color: '#ffd36b', label: 'RENT CAP · fees ½' },
    blackout: { color: '#000000', opacity: 0.6, label: 'BLACKOUT · no fees' },
    typeboom: { color: '#ffd36b', tag: '×2' },
    foodshortage: { color: '#fb923c', tag: '×2' },
    transitstrike: { color: '#64748b', opacity: 0.55, tag: 'STRIKE' },
  };
  const PLAYER_TAGS = [['overclock', '2× next fee'], ['reverse', 'reverse next roll'], ['shield', 'shielded'], ['doublePayday', '2× payday']];
  function syncEffects(state) {
    effectsGroup.removeFromParent();
    effectsGroup.traverse((o) => { if (o.material) { o.material.map?.dispose(); o.material.dispose(); } o.geometry?.dispose?.(); });
    effectsGroup = new THREE.Group();
    const tint = (i, color, opacity = 0.32) => {
      const m = flatMesh(shapeFrom(squarePolygon(i)), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }), TOP + 0.012);
      m.renderOrder = 3;
      effectsGroup.add(m);
    };
    const label = (text, color, at, size = 0.5, y = 1.3) => {
      const s = textSprite(text, color, { size });
      s.position.copy(v3(at, TOP + y));
      effectsGroup.add(s);
    };
    for (const e of state.effects ?? []) {
      const st = EFFECT_STYLE[e.kind];
      if (!st) continue;
      if (e.district != null && (e.kind === 'rentcap' || e.kind === 'blackout')) {
        for (const i of DISTRICT_SQUARES[e.district]) tint(i, st.color, st.opacity);
        const mid = DISTRICT_SQUARES[e.district].map((i) => squareFrame(i).center).reduce((a, c) => [a[0] + c[0] / 4, a[1] + c[1] / 4], [0, 0]);
        label(st.label, e.kind === 'blackout' ? '#cbd5e1' : st.color, mid, 0.64, 1.5);
      } else {
        const type = e.kind === 'typeboom' ? e.type : e.kind === 'foodshortage' ? 'food' : 'transit';
        for (const i of TYPE_SQUARES[type] ?? []) {
          tint(i, st.color, st.opacity);
          label(st.tag, st.color === '#64748b' ? '#cbd5e1' : st.color, squareFrame(i).badge, 0.56, 0.95);
        }
      }
    }
    if ((state.effects ?? []).some((e) => e.kind === 'taxholiday')) label('TAX HOLIDAY', '#7CFFB2', squareFrame(35).center, 0.58, 1.0);
    if ((state.effects ?? []).some((e) => e.kind === 'goldrush')) label('PAYDAY 300', '#ffd36b', squareFrame(0).center, 0.58, 1.0);
    // tags above pawns, for effects on one player
    state.players.forEach((p, g) => {
      const d = drones[g];
      if (!d) return;
      const old = d.userData.tag;
      if (old) { old.removeFromParent(); old.material.map?.dispose(); old.material.dispose(); }
      d.userData.tag = null;
      const tags = PLAYER_TAGS.filter(([k]) => p[k]).map(([, text]) => text);
      if (p.out || !tags.length) return;
      const s = textSprite(tags.join(' · '), colors[g], { size: 0.52 });
      s.position.y = TOP + 1.75; // clears the pawn's helmet
      d.add(s);
      d.userData.tag = s;
    });
    root.add(effectsGroup);
  }

  function sync(game) {
    lastGame = game;
    const state = game.state;
    for (const r of rings.values()) r.visible = false;
    for (const q of SQUARES) {
      if (q.kind !== 'property') continue;
      const o = state.owner[q.i];
      if (o >= 0) ringFor(q.i, colors[o]);
      setTower(q.i, o >= 0 ? state.apts[q.i] : 0, o >= 0 ? colors[o] : '#ffffff');
    }
    state.players.forEach((p, g) => {
      const d = drones[g];
      if (!d) return;
      d.visible = !p.out;
      if (!p.out) d.position.copy(spot(g, state));
      d.userData.jail.visible = !!p.jail;
    });
    buildNetwork(game, state);
    commercial?.sync(game);
    city?.sync(game);
    syncPermits(state);
    syncEffects(state);
    syncPanel(state);
    stage.invalidate();
  }

  // ── animations ──

  function hop(drone, to, ms, height = 0.35) {
    const from = drone.position.clone();
    const body = drone.userData.body;
    return stage.animate(ms, (k) => {
      drone.position.lerpVectors(from, to, k);
      body.position.y = TOP + Math.sin(k * Math.PI) * height;
      drone.userData.shadow.scale.setScalar(1 - Math.sin(k * Math.PI) * 0.25);
    }, ease.inOut);
  }

  // Model pawns walk from square to square instead of hopping (walk cycle, turning to
  // face the way they go), then turn back towards the camera.
  async function walkPath(d, squares, msPerSquare = 300) {
    const m = d.userData.model;
    const body = d.userData.body;
    m.walking(true);
    let last = performance.now();
    const tick = () => { const now = performance.now(); m.tick(Math.min(now - last, 100) / 1000 * 2.2); last = now; };
    const turnTo = (yaw, k) => { let dy = yaw - body.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); body.rotation.y += dy * k; };
    for (const [n, sq] of squares.entries()) {
      const from = d.position.clone();
      const to = v3(squareFrame(sq).drone, 0);
      const yaw = Math.atan2(to.x - from.x, to.z - from.z);
      await stage.animate(msPerSquare, (k) => {
        tick();
        d.position.lerpVectors(from, to, k);
        turnTo(yaw, 0.35);
      }, ease.linear);
      stage.sfx?.play('step', { pitch: 1 + n * 0.03 });
    }
    m.walking(false);
    const yaw0 = body.rotation.y;
    await stage.animate(260, (k) => { tick(); body.rotation.y = yaw0 + Math.atan2(Math.sin(-yaw0), Math.cos(-yaw0)) * k; }, ease.out);
  }

  // Chat called heads or tails; the coin flies up spinning and lands on what the game rolled.
  async function flipCoin(e) {
    const call = e.call === 1 ? 'TAILS' : 'HEADS';
    const result = e.flip === 1 ? 'TAILS' : 'HEADS';
    const coin = makeCoin();
    const base = new THREE.Vector3(0, TOP + 0.07, -0.85);
    coin.position.copy(base);
    root.add(coin);
    const callTag = textSprite(`Chat calls ${call}`, NEON_B, { size: 0.6 });
    callTag.position.copy(base).add(new THREE.Vector3(0, 2.1, 0));
    stage.scene.add(callTag);
    stage.invalidate();
    await stage.wait(700);
    stage.sfx?.play('whoosh');
    const turns = Math.PI * 2 * 5 + (e.flip === 1 ? Math.PI : 0);
    await stage.animate(1500, (k) => {
      coin.position.y = base.y + Math.sin(k * Math.PI) * 4.2;
      coin.rotation.x = turns * ease.out(k);
      coin.rotation.z = Math.sin(k * Math.PI * 3) * 0.25 * (1 - k);
    }, ease.linear);
    stage.sfx?.play('clack');
    await stage.animate(260, (k) => { coin.position.y = base.y + Math.sin(k * Math.PI) * 0.25; }, ease.out);
    callTag.removeFromParent();
    const who = seats[e.seat]?.name ?? '';
    const tag = textSprite(e.win ? `${result} · ${who} wins 200` : `${result} · ${who} loses 100`, e.win ? colors[e.seat] : '#ff6b81', { size: 0.7 });
    tag.position.copy(base).add(new THREE.Vector3(0, 2.1, 0));
    stage.scene.add(tag);
    stage.invalidate(); // the board only redraws on request: show the result now
    stage.sfx?.play(e.win ? 'coin' : 'thud');
    await stage.wait(1500);
    await stage.animate(300, (k) => { coin.scale.setScalar(Math.max(0.01, 1 - k)); tag.material.opacity = 1 - k; }, ease.inOut);
    tag.removeFromParent();
    tag.material.map.dispose();
    tag.material.dispose();
    callTag.material.map.dispose();
    callTag.material.dispose();
    coin.removeFromParent();
    coin.geometry.dispose();
    for (const m of coin.material) { m.map?.dispose(); m.dispose(); }
    stage.invalidate();
  }

  function floatText(text, color, at) {
    const s = textSprite(text, color, { size: 0.7 });
    s.position.copy(at).add(new THREE.Vector3(0, 1.2, 0));
    stage.scene.add(s);
    const y0 = s.position.y;
    return stage.animate(1100, (k) => {
      s.position.y = y0 + k * 0.9;
      s.material.opacity = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
    }, ease.out).then(() => { s.removeFromParent(); s.material.map.dispose(); s.material.dispose(); stage.invalidate(); });
  }

  function flashSquare(i, color, ms = 700) {
    const m = flatMesh(shapeFrom(squarePolygon(i)), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false }), TOP + 0.02);
    m.renderOrder = 4;
    root.add(m);
    return stage.animate(ms, (k) => { m.material.opacity = Math.sin(k * Math.PI * 2) ** 2 * 0.7; }, ease.linear)
      .then(() => { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); stage.invalidate(); });
  }

  const droneAt = (g) => drones[g]?.position ?? new THREE.Vector3();

  // The active pawn glows in its colour; when the turn passes to it, it pulses a few times.
  // (A pulse that never stops would keep the GPU busy all stream, see docs/GAME_API.md.)
  let active = null;
  let pulseToken = 0;
  function glow(d, on, k = 1) {
    const u = d.userData;
    u.main.emissiveIntensity = on ? 0.12 + 0.12 * k : 0.04;
    u.accent.emissiveIntensity = on ? 1.4 + 1.2 * k : 0.9;
    u.halo.visible = on;
    u.halo.material.opacity = 0.55 + 0.45 * k;
    u.halo.scale.setScalar(1 + 0.22 * k);
  }
  function setActive(g) {
    if (g === active) return;
    active = g;
    if (panelCv && lastGame) syncPanel(lastGame.state);
    drones.forEach((d, i) => d && glow(d, i === g, 0.4));
    const d = drones[g];
    if (!d) { stage.invalidate(); return; }
    const token = ++pulseToken;
    stage.animate(2400, (k) => {
      if (token !== pulseToken) return;
      glow(d, true, 0.4 + 0.6 * Math.abs(Math.sin(k * Math.PI * 4)) * (1 - k * 0.6));
    }, ease.linear).then(() => { if (token === pulseToken) glow(d, true, 0.4); stage.invalidate(); });
  }

  function clearDecor() {
    for (const d of decor) d.removeFromParent();
    decor.length = 0;
    stage.invalidate();
  }

  // A square in a trade offer: tinted in its owner's colour, labelled "<Owner> gives".
  function markTrade(sq, owner) {
    const tint = flatMesh(shapeFrom(squarePolygon(sq)), new THREE.MeshBasicMaterial({ color: colors[owner], transparent: true, opacity: 0.45, depthWrite: false }), TOP + 0.018);
    tint.renderOrder = 4;
    const label = textSprite(`${seats[owner]?.name ?? ''} gives`, colors[owner], { size: 0.62 });
    label.position.copy(v3(squareFrame(sq).badge, TOP + 1.9));
    root.add(tint);
    stage.scene.add(label);
    decor.push(tint, label);
  }

  function badgeAt(pos, n, color, objects, targets) {
    const b = badgeSprite(String(n), '#ffffff', color);
    b.scale.setScalar(0.75);
    b.position.copy(pos);
    stage.scene.add(b);
    decor.push(b);
    targets.push({ option: n - 1, objects: [b, ...objects] });
  }

  return {
    async intro(game) {
      rules = game.rules ?? {};
      const ready = createCity(stage, { colors, look }).catch((err) => { console.warn('[megacity] no 3D city', err); return null; });
      stage.frame(R_BOARD * 2, { tilt: 34, fill: 0.98, center: [4.4, 0, 0.9], besides: 0 });
      const tex = new THREE.CanvasTexture(drawBoard({ trading: rules.trading }));
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      board = buildBoard(tex);
      root.add(board);

      panelCv = document.createElement('canvas');
      panelCv.width = 1400; panelCv.height = 600;
      panelTex = new THREE.CanvasTexture(panelCv);
      panelTex.colorSpace = THREE.SRGBColorSpace;
      panel = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 8.2 * 600 / 1400), new THREE.MeshBasicMaterial({ map: panelTex, transparent: true, depthWrite: false }));
      panel.rotation.x = -Math.PI / 2;
      panel.position.set(0, TOP + 0.01, 3.5);
      root.add(panel);

      city = await ready;
      if (disposed) { city?.dispose(); city = null; return; }
      models = city?.models ?? null;
      commercial = createCommercialView(stage, { colors, models, parent: root });
      stage.scene.add(root);
      // The city builds the plaza itself (city/city-skyline.js) once the board is up.
      skyline = city ? new THREE.Group() : buildSkyline();
      root.add(skyline);

      dice = [0, 1].map(() => new Die(stage, { size: 0.8, faceColor: '#3a3150', pipColor: NEON_A, onePipColor: NEON_B, glow: true }));
      dice[0].place(-0.75, TOP, 0.6);
      dice[1].place(0.75, TOP, 0.6);

      // board rises in, the skyline grows, drones drop onto Payday Uplink
      root.position.y = -2;
      root.scale.setScalar(0.92);
      for (const b of skyline.children) b.scale.y = 0.01;
      await stage.animate(700, (k) => { root.position.y = -2 * (1 - k); root.scale.setScalar(0.92 + 0.08 * k); }, ease.out);
      await stage.animate(600, (k) => {
        for (const [n, b] of skyline.children.entries()) {
          const q = Math.min(1, Math.max(0.01, k * 1.6 - n * 0.06));
          b.scale.y = q;
          b.position.y = TOP + (b.userData.height * q) / 2;
        }
      }, ease.out);

      game.state.players.forEach((_, g) => {
        const d = models?.pawn ? modelPawn(models.pawn(colors[g]), colors[g]) : makePawn(colors[g]);
        const jail = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.04, 6, 24), emissive('#f87171', 2));
        jail.rotation.x = Math.PI / 2;
        jail.position.y = TOP + 0.05;
        jail.visible = false;
        d.add(jail);
        d.userData.jail = jail;
        stage.scene.add(d);
        drones[g] = d;
      });
      if (disposed) return;
      city?.start(game);
      sync(game);
      await Promise.all(drones.map((d, g) => {
        const to = d.position.clone();
        d.position.y = 4;
        return stage.wait(g * 110).then(() => stage.animate(420, (k) => { d.position.y = 4 * (1 - k); }, ease.outBack));
      }));
      for (const d of dice) d.show(true);
    },

    async present(events, game) {
      clearDecor();
      // A buy/takeover card left without a purchase in these events fades right away.
      if (!events.some((e) => e.type === 'buy' || e.type === 'takeover')) cards.decision(null, game);
      // Cards and stamps appear when the animation reaches their event (after the pawn has
      // arrived, say); the game waits for them at the end of present().
      const CARD_EVENTS = new Set(['buy', 'takeover', 'build', 'tier', 'permit', 'stake', 'commercial', 'comPermit', 'card', 'glitch', 'council']);
      const stamped = [];
      const state = game.state;
      for (const e of events) {
        if (CARD_EVENTS.has(e.type)) stamped.push(cards.event(e, game));
        switch (e.type) {
          case 'roll':
            stage.sfx?.play('dice', { dice: 2 });
            await Promise.all([dice[0].roll(e.dice[0], { sound: false, from: new THREE.Vector3(-2.5, 0, 2) }), dice[1].roll(e.dice[1], { sound: false, from: new THREE.Vector3(2.5, 0, 2) })]);
            await stage.wait(200);
            break;
          case 'move': {
            const d = drones[e.seat];
            if (!d) break;
            const long = e.path.length > 12; // teleport / transit jump: one long hop
            const steps = long ? [e.to] : e.path;
            if (d.userData.model && !long) { await walkPath(d, steps); break; }
            for (const [n, sq] of steps.entries()) {
              await hop(d, v3(squareFrame(sq).drone, 0), long ? 650 : 140, long ? 2 : 0.3);
              stage.sfx?.play('step', { pitch: 1 + n * 0.03 });
            }
            break;
          }
          case 'detention': {
            const d = drones[e.seat];
            stage.sfx?.play('zap');
            if (d) await hop(d, v3(squareFrame(10).drone, 0), 700, 2.4);
            break;
          }
          case 'buy':
            stage.sfx?.play('coin');
            ringFor(e.sq, colors[e.seat]);
            await flashSquare(e.sq, colors[e.seat], 450);
            break;
          case 'takeover':
            stage.sfx?.play('punch');
            await flashSquare(e.sq, '#ff2d55', 800);
            ringFor(e.sq, colors[e.seat]);
            break;
          case 'trade':
            ringFor(e.want, colors[e.seat]);
            ringFor(e.give, colors[e.rival]);
            await Promise.all([flashSquare(e.want, colors[e.seat], 500), flashSquare(e.give, colors[e.rival], 500)]);
            break;
          case 'build':
            stage.sfx?.play('clack');
            await setTower(e.sq, e.apts, colors[e.seat], true);
            break;
          case 'sell':
            await flashSquare(e.sq, '#94a3b8', 400);
            break;
          case 'stake': case 'comPermit':
            stage.sfx?.play('coin');
            break;
          case 'commercial':
            stage.sfx?.play('clack');
            commercial.sync(game);
            await flashSquare(e.sq, colors[e.seat], 450);
            break;
          case 'tier':
            stage.sfx?.play('wedge');
            buildNetwork(game, state);
            city?.sync(game);
            break;
          case 'pay':
            if (e.amount > 0 && e.why !== 'audit') {
              floatText(`−${e.amount}`, '#ff6b81', droneAt(e.seat));
              if (e.to >= 0) floatText(e.why === 'stake' ? `+${e.amount} stake` : `+${e.amount}`, e.why === 'stake' ? '#ffd166' : '#7CFFB2', droneAt(e.to));
              if (e.why === 'fee') await stage.wait(350);
            }
            break;
          case 'collect':
            if (e.amount > 0) floatText(`+${e.amount}`, '#7CFFB2', droneAt(e.seat));
            if (e.why === 'payday') stage.sfx?.play('coin');
            break;
          case 'bankrupt': {
            const d = drones[e.seat];
            stage.sfx?.play('thud');
            if (d) await stage.animate(600, (k) => { d.scale.setScalar(Math.max(0.01, 1 - k)); }, ease.inOut);
            break;
          }
          case 'coin':
            await flipCoin(e);
            break;
          case 'card': case 'glitch': case 'council': case 'wheel': case 'swap':
            stage.sfx?.play(e.type === 'glitch' ? 'teleport' : 'whoosh');
            await stage.wait(350);
            break;
          default: break;
        }
      }
      sync(game);
      await Promise.all(stamped);
    },

    showDecision(d, game) {
      clearDecor();
      if (d) city?.turn(game);
      // The rival answers a trade offer, but it's still the proposer's turn.
      if (d) setActive(d.kind === 'tradeAnswer' ? game.state.current : d.seat ?? game.state.current);
      cards.decision(d, game);
      if (!d || d.seat == null && !d.crowd) return;
      const state = game.state;
      const color = d.seat != null ? colors[d.seat] : NEON_B;
      const targets = [];
      const squareOf = (o) => {
        switch (d.kind) {
          case 'pickBuild': case 'tradeWant': case 'tradeGive': case 'transit': case 'glitchTeleport': return typeof o.data === 'number' ? o.data : null;
          case 'pickSell': case 'debt': case 'pickCom': return o.data?.i ?? null;
          default: return null;
        }
      };
      d.options.forEach((o, n) => {
        if (o.hidden || o.disabled) return;
        let sq = squareOf(o);
        if ((d.kind === 'buy' || d.kind === 'takeover') && n === 0) sq = state.pending?.sq ?? null;
        if (sq != null) {
          const f = squareFrame(sq);
          const ring = flatMesh(shapeFrom(squarePolygon(sq)), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.32, depthWrite: false }), TOP + 0.015);
          ring.renderOrder = 4;
          root.add(ring);
          decor.push(ring);
          badgeAt(v3(f.badge, TOP + 1.25), n + 1, color, [ring], targets);
        } else if (d.kind === 'permit' && typeof o.data === 'number') {
          const pl = districtPlate(o.data);
          badgeAt(v3(pl.center, TOP + 0.9), n + 1, color, [], targets);
        }
      });
      // Trade offer: both properties stay marked (owner colour + "X gives"), linked by an arc,
      // from the moment they're picked until the rival answers.
      const p = state.pending;
      if (['tradeGive', 'tradeCash', 'tradeAnswer'].includes(d.kind) && p?.want != null) {
        const me = state.current;
        markTrade(p.want, p.rival);
        if (p.give != null) {
          markTrade(p.give, me);
          const a = v3(squareFrame(p.want).center, TOP + 0.3);
          const b = v3(squareFrame(p.give).center, TOP + 0.3);
          const mid = a.clone().add(b).multiplyScalar(0.5);
          mid.y += 1.6 + a.distanceTo(b) * 0.3;
          const arc = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 48, 0.045, 8, false),
            new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
          arc.renderOrder = 5;
          root.add(arc);
          decor.push(arc);
          // the cash part of the offer, at the top of the arc (once it has been picked)
          if (p.cash != null) {
            const payer = p.cash > 0 ? me : p.rival;
            const text = p.cash === 0 ? 'even swap' : `+${Math.abs(p.cash)} cr from ${seats[payer]?.name ?? ''}`;
            const tag = textSprite(text, p.cash === 0 ? '#f4f1ea' : colors[payer], { size: 0.55 });
            tag.position.copy(new THREE.Vector3().addVectors(a, b).add(mid.clone().multiplyScalar(2)).multiplyScalar(0.25));
            tag.position.y += 0.35;
            stage.scene.add(tag);
            decor.push(tag);
          }
        }
      }
      stage.setTapTargets?.(targets);
      stage.invalidate();
    },

    clearDecision: clearDecor,

    // The look changed mid-game (!bg look, the dock, or this phone's button).
    setLook(next) { look = next; city?.setLook(next); },

    dispose() {
      disposed = true;
      cards.dispose();
      commercial?.dispose();
      city?.dispose();
      clearDecor();
      for (const d of drones) d.removeFromParent();
      for (const d of dice) d.group.removeFromParent();
      root.removeFromParent();
      root.traverse((o) => { o.geometry?.dispose?.(); if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose()); else o.material?.dispose?.(); });
      panelTex?.dispose();
      stage.invalidate();
    },
  };
}

export { DISTRICT_COLORS, COUNCIL, DISTRICT_SQUARES };
