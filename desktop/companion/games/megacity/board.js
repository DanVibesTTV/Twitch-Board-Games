// Megacity Tycoon board: octagon geometry and the flat board texture.
//
// World: the board lies in the XZ plane, x to the right, z towards the camera. Vertex k of the
// octagon carries corner square 5k; district k runs along the edge from vertex k to vertex k+1
// (squares 5k+1 … 5k+4). Square 0 (Payday Uplink) sits at the bottom right, squares run clockwise
// on screen, and district 0 lies along the bottom edge, facing the camera.

import { SQUARES, DISTRICTS, TYPES, CORNERS } from './logic.js';

export const R_OUT = 10;            // outer vertex radius of the squares ring
export const DEPTH = 2.7;           // depth of a square (outer edge → inner edge)
export const RIM = 0.95;            // board margin outside the squares (district names)
const C8 = Math.cos(Math.PI / 8);
export const R_IN = R_OUT - DEPTH / C8;
export const R_BOARD = R_OUT + RIM / C8;
export const WORLD = 2 * R_BOARD + 0.4;   // texture covers WORLD × WORLD units
const CORNER_F = 0.15;              // share of an edge taken by each corner square

export const DISTRICT_COLORS = ['#e8743b', '#14b8a6', '#84cc16', '#ec4899', '#8b5cf6', '#0ea5e9', '#eab308', '#f43f5e'];
export const TYPE_COLORS = { food: '#fdba74', cyber: '#7dd3fc', data: '#c4b5fd', transit: '#86efac' };

const vAngle = (k) => Math.PI / 2 - Math.PI / 8 + (((k % 8) + 8) % 8) * Math.PI / 4;
const vert = (r, k) => [r * Math.cos(vAngle(k)), r * Math.sin(vAngle(k))];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const edgePt = (k, t, r) => mix(vert(r, k), vert(r, k + 1), t);
export const octagon = (r) => Array.from({ length: 8 }, (_, k) => vert(r, k));

// Outline of square i as [x, z] points.
export function squarePolygon(i) {
  const k = Math.floor(i / 5);
  if (i % 5 === 0) {
    return [edgePt(k - 1, 1 - CORNER_F, R_OUT), vert(R_OUT, k), edgePt(k, CORNER_F, R_OUT),
      edgePt(k, CORNER_F, R_IN), vert(R_IN, k), edgePt(k - 1, 1 - CORNER_F, R_IN)];
  }
  const j = (i % 5) - 1;
  const w = (1 - 2 * CORNER_F) / 4;
  const t0 = CORNER_F + j * w;
  return [edgePt(k, t0, R_OUT), edgePt(k, t0 + w, R_OUT), edgePt(k, t0 + w, R_IN), edgePt(k, t0, R_IN)];
}

// Frame of square i: centre, outward unit vector, and where drones / towers stand.
export function squareFrame(i) {
  const k = Math.floor(i / 5);
  const corner = i % 5 === 0;
  const a = corner ? vAngle(k) : vAngle(k) + Math.PI / 8;
  const out = [Math.cos(a), Math.sin(a)];
  let center;
  if (corner) {
    const r = (R_OUT + R_IN) / 2 * (corner ? 1.0 : 1);
    center = [Math.cos(a) * r, Math.sin(a) * r];
  } else {
    const p = squarePolygon(i);
    center = [(p[0][0] + p[1][0] + p[2][0] + p[3][0]) / 4, (p[0][1] + p[1][1] + p[2][1] + p[3][1]) / 4];
  }
  const at = (d) => [center[0] + out[0] * d, center[1] + out[1] * d];
  return { center, out, drone: at(DEPTH * 0.12), tower: at(-DEPTH * 0.27), badge: at(DEPTH * 0.05) };
}

// Where district d's name plate sits on the rim (and its permit chips).
export function districtPlate(d) {
  const a = vAngle(d) + Math.PI / 8;
  const r = R_OUT * C8 + RIM * 0.5;
  const half = r * Math.tan(Math.PI / 8); // half the rim edge length here
  return { center: [Math.cos(a) * r, Math.sin(a) * r], along: [-Math.sin(a), Math.cos(a)], out: [Math.cos(a), Math.sin(a)], half };
}

// Rotation so text "up" points at the board centre, turned around if it would read upside down.
function textAngle(out) {
  let th = Math.atan2(-out[0], out[1]);
  const upZ = -out[1];
  if (upZ > 0.3) th += Math.PI;
  return th;
}

// ── texture ──

export function drawBoard({ px = 2560, trading = 'exchange' } = {}) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = px;
  const g = cv.getContext('2d');
  const k = px / WORLD;
  const P = ([x, z]) => [(x / WORLD + 0.5) * px, (z / WORLD + 0.5) * px];
  const poly = (pts) => { g.beginPath(); pts.forEach((p, n) => { const [u, v] = P(p); if (n) g.lineTo(u, v); else g.moveTo(u, v); }); g.closePath(); };

  // board body + rim
  poly(octagon(R_BOARD));
  const bg = g.createRadialGradient(px / 2, px / 2, px * 0.05, px / 2, px / 2, px * 0.5);
  bg.addColorStop(0, '#1d1830');
  bg.addColorStop(1, '#100d1b');
  g.fillStyle = bg;
  g.fill();

  // plaza (centre) with a faint street grid
  g.save();
  poly(octagon(R_IN - 0.08));
  g.clip();
  g.fillStyle = '#0d0b16';
  g.fillRect(0, 0, px, px);
  g.strokeStyle = 'rgba(120, 100, 200, 0.10)';
  g.lineWidth = k * 0.04;
  for (let x = -R_IN; x <= R_IN; x += 1.2) {
    g.beginPath(); g.moveTo(...P([x, -R_IN])); g.lineTo(...P([x, R_IN])); g.stroke();
    g.beginPath(); g.moveTo(...P([-R_IN, x])); g.lineTo(...P([R_IN, x])); g.stroke();
  }
  g.restore();

  // squares
  for (const q of SQUARES) {
    const pts = squarePolygon(q.i);
    poly(pts);
    g.fillStyle = q.kind === 'corner' ? '#1c1730' : '#191427';
    g.fill();
    g.lineWidth = k * 0.035;
    g.strokeStyle = 'rgba(190, 170, 255, 0.28)';
    g.stroke();
    if (q.kind === 'property') drawProperty(g, q, pts, P, k);
    else drawCorner(g, q, P, k, trading);
  }

  // district names on the rim
  DISTRICTS.forEach((d, n) => {
    const pl = districtPlate(n);
    const [u, v] = P(pl.center);
    g.save();
    g.translate(u, v);
    g.rotate(textAngle(pl.out));
    g.font = `800 ${k * 0.36}px "Inter", "Segoe UI", system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = DISTRICT_COLORS[n];
    g.shadowBlur = k * 0.35;
    g.fillStyle = DISTRICT_COLORS[n];
    g.fillText(`${d.name.toUpperCase()} · ${d.price}`, 0, 0);
    g.restore();
  });
  return cv;
}

function drawProperty(g, q, pts, P, k) {
  const color = DISTRICT_COLORS[q.district];
  // district band along the outer edge
  const band = [pts[0], pts[1], mix(pts[1], pts[2], 0.16), mix(pts[0], pts[3], 0.16)];
  g.beginPath();
  band.forEach((p, n) => { const [u, v] = P(p); if (n) g.lineTo(u, v); else g.moveTo(u, v); });
  g.closePath();
  g.save();
  g.shadowColor = color;
  g.shadowBlur = k * 0.4;
  g.fillStyle = color;
  g.fill();
  g.restore();

  const f = squareFrame(q.i);
  const [u, v] = P(f.center);
  const th = textAngle(f.out);
  const flip = -f.out[1] > 0.3; // turned around: the outer edge is at the top
  const s = flip ? -1 : 1;      // local y towards the outer edge
  g.save();
  g.translate(u, v);
  g.rotate(th);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // square number (big, for !build 12) near the band
  g.fillStyle = '#f4f1ea';
  g.font = `800 ${k * 0.5}px "Inter", "Segoe UI", system-ui, sans-serif`;
  g.fillText(String(q.i), 0, s * k * 0.62);
  // type icon
  drawTypeIcon(g, q.type, 0, s * k * -0.12, k * 0.62);
  // price
  g.fillStyle = 'rgba(244, 241, 234, 0.8)';
  g.font = `700 ${k * 0.3}px "Inter", "Segoe UI", system-ui, sans-serif`;
  g.fillText(String(q.price), 0, s * k * -0.78);
  g.restore();
}

export function drawTypeIcon(g, type, x, y, size) {
  const c = TYPE_COLORS[type];
  g.save();
  g.translate(x, y);
  g.strokeStyle = c;
  g.fillStyle = c;
  g.lineWidth = size * 0.09;
  g.lineCap = 'round';
  g.shadowColor = c;
  g.shadowBlur = size * 0.25;
  const h = size / 2;
  if (type === 'food') {          // fork
    for (const dx of [-0.24, 0, 0.24]) { g.beginPath(); g.moveTo(dx * h * 1.2, -h * 0.9); g.lineTo(dx * h * 1.2, -h * 0.25); g.stroke(); }
    g.beginPath(); g.moveTo(-h * 0.3, -h * 0.25); g.quadraticCurveTo(0, h * 0.1, h * 0.3, -h * 0.25); g.stroke();
    g.beginPath(); g.moveTo(0, -h * 0.1); g.lineTo(0, h * 0.9); g.stroke();
  } else if (type === 'cyber') {  // chip
    g.strokeRect(-h * 0.5, -h * 0.5, h, h);
    g.fillRect(-h * 0.2, -h * 0.2, h * 0.4, h * 0.4);
    for (const t of [-0.25, 0.25]) {
      for (const [ax, ay, bx, by] of [[t, -0.5, t, -0.85], [t, 0.5, t, 0.85], [-0.5, t, -0.85, t], [0.5, t, 0.85, t]]) {
        g.beginPath(); g.moveTo(ax * h, ay * h); g.lineTo(bx * h, by * h); g.stroke();
      }
    }
  } else if (type === 'data') {   // node graph
    const n = [[0, -0.6], [-0.6, 0.45], [0.6, 0.45]];
    g.beginPath(); g.moveTo(n[0][0] * h, n[0][1] * h); g.lineTo(n[1][0] * h, n[1][1] * h); g.lineTo(n[2][0] * h, n[2][1] * h); g.closePath(); g.stroke();
    for (const [a, b] of n) { g.beginPath(); g.arc(a * h, b * h, h * 0.22, 0, Math.PI * 2); g.fill(); }
  } else {                         // rail
    for (const dx of [-0.32, 0.32]) { g.beginPath(); g.moveTo(dx * h, -h * 0.9); g.lineTo(dx * h, h * 0.9); g.stroke(); }
    for (const dy of [-0.55, 0, 0.55]) { g.beginPath(); g.moveTo(-h * 0.55, dy * h); g.lineTo(h * 0.55, dy * h); g.stroke(); }
  }
  g.restore();
}

const CORNER_TEXT = {
  payday: ['PAYDAY', 'UPLINK'], blackmarket: ['BLACK', 'MARKET'], detention: ['DETENTION', 'GRID'], glitch: ['GLITCH', 'chat votes'],
  lounge: ['ROOFTOP', 'LOUNGE'], directive: ['CORP', 'DIRECTIVE'], sweep: ['SECURITY', 'SWEEP'], levy: ['CITY LEVY', '+ permits'],
};
const CORNER_COLOR = { payday: '#3ddc84', blackmarket: '#f59e0b', detention: '#94a3b8', glitch: '#e879f9', lounge: '#22d3ee', directive: '#60a5fa', sweep: '#f87171', levy: '#facc15' };

function drawCorner(g, q, P, k, trading) {
  const f = squareFrame(q.i);
  const [u, v] = P(f.center);
  const lines = q.id === 'lounge' && (trading === 'exchange' || trading === 'both') ? ['PROPERTY', 'EXCHANGE'] : CORNER_TEXT[q.id];
  const color = CORNER_COLOR[q.id];
  g.save();
  g.translate(u, v);
  g.rotate(textAngle(f.out));
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = color;
  g.shadowBlur = k * 0.3;
  drawCornerIcon(g, q.id, 0, -k * 0.45, k * 0.95, color);
  g.fillStyle = color;
  g.font = `800 ${k * 0.34}px "Inter", "Segoe UI", system-ui, sans-serif`;
  g.fillText(lines[0], 0, k * 0.42);
  g.font = `700 ${k * 0.27}px "Inter", "Segoe UI", system-ui, sans-serif`;
  g.fillStyle = 'rgba(244, 241, 234, 0.75)';
  g.fillText(lines[1], 0, k * 0.78);
  g.fillStyle = 'rgba(244, 241, 234, 0.45)';
  g.font = `700 ${k * 0.22}px "Inter", "Segoe UI", system-ui, sans-serif`;
  g.fillText(String(q.i), 0, k * 1.08);
  g.restore();
}

export function drawCornerIcon(g, id, x, y, size, color) {
  const h = size / 2;
  g.save();
  g.translate(x, y);
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = size * 0.08;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const text = (t, s = 0.9) => { g.font = `900 ${size * s}px "Inter", "Segoe UI", system-ui, sans-serif`; g.fillText(t, 0, size * 0.04); };
  switch (id) {
    case 'payday': // arrow into an uplink dish
      g.beginPath(); g.arc(0, h * 0.1, h * 0.7, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
      g.beginPath(); g.moveTo(0, h * 0.75); g.lineTo(0, -h * 0.15); g.moveTo(-h * 0.3, h * 0.15); g.lineTo(0, -h * 0.2); g.lineTo(h * 0.3, h * 0.15); g.stroke();
      break;
    case 'blackmarket': text('$?', 0.8); break;
    case 'detention':
      g.strokeRect(-h * 0.7, -h * 0.6, h * 1.4, h * 1.2);
      for (const dx of [-0.35, 0, 0.35]) { g.beginPath(); g.moveTo(dx * h, -h * 0.6); g.lineTo(dx * h, h * 0.6); g.stroke(); }
      break;
    case 'glitch':
      g.beginPath(); g.moveTo(h * 0.2, -h * 0.85); g.lineTo(-h * 0.35, h * 0.05); g.lineTo(h * 0.15, h * 0.05); g.lineTo(-h * 0.2, h * 0.85); g.stroke();
      break;
    case 'lounge':
      g.beginPath(); g.moveTo(-h * 0.6, -h * 0.25); g.lineTo(h * 0.6, -h * 0.25); g.moveTo(h * 0.35, -h * 0.55); g.lineTo(h * 0.6, -h * 0.25); g.lineTo(h * 0.35, h * 0.05); g.stroke();
      g.beginPath(); g.moveTo(h * 0.6, h * 0.35); g.lineTo(-h * 0.6, h * 0.35); g.moveTo(-h * 0.35, h * 0.05); g.lineTo(-h * 0.6, h * 0.35); g.lineTo(-h * 0.35, h * 0.65); g.stroke();
      break;
    case 'directive':
      g.strokeRect(-h * 0.5, -h * 0.75, h, h * 1.5);
      for (const dy of [-0.35, 0, 0.35]) { g.beginPath(); g.moveTo(-h * 0.28, dy * h); g.lineTo(h * 0.28, dy * h); g.stroke(); }
      break;
    case 'sweep':
      g.beginPath(); g.arc(0, h * 0.2, h * 0.55, Math.PI, 0); g.lineTo(h * 0.55, h * 0.55); g.lineTo(-h * 0.55, h * 0.55); g.closePath(); g.stroke();
      g.beginPath(); g.moveTo(0, -h * 0.55); g.lineTo(0, -h * 0.85); g.moveTo(-h * 0.7, -h * 0.25); g.lineTo(-h * 0.9, -h * 0.45); g.moveTo(h * 0.7, -h * 0.25); g.lineTo(h * 0.9, -h * 0.45); g.stroke();
      break;
    case 'levy': text('%', 0.85); break;
    default: break;
  }
  g.restore();
}

export const TYPE_ORDER = TYPES;
export const CORNER_IDS = Object.values(CORNERS).map((c) => c.id);
