// Neon Blackjack renderer: a half-moon table with glowing rails. The dealer stands at the back
// (straight edge); the player spots run along the curved front edge, left to right in turn order.
// Each spot (from the dealer outwards): the cards, the hand total, the betting circle, the name.
//
// It only sees `game.state` = the shared view (logic.js viewFor): the dealer's second card is −1
// until it's turned over. Events carry every public card, so the table is built up from them
// card by card; after each batch it is checked against the view and rebuilt if anything differs.

import * as THREE from 'three';
import { ease } from '../../renderer/stage.js';
import { CW, CH, CT, roundRect, makeCard, setFace, disposeCard } from '../../renderer/cards.js';

const W = 16, D = 9, PX = 140;              // felt area (world units) and texture resolution
const CX = 0, CZ = -3.7;                     // centre of the half-moon (middle of the dealer edge)
const R = 7.7;                               // table radius
const THICK = 0.3, BEVEL = 0.06;
const TOP = THICK + BEVEL + CT / 2 + 0.004;
const R_CARDS = 4.35, R_TOTAL = 5.3, R_CIRCLE = 5.95; // radial layout of a spot (the name plate sits under the circle)
const DEALER_Z = -2.3;
const CARD_SCALE = 1.15;                     // cards a bit bigger than Hold 'em's, for the stream
const SHOE = new THREE.Vector3(4.9, TOP + 0.35, -2.75);
const DISCARD = new THREE.Vector3(-4.9, TOP, -2.75);
const NEON_A = '#22d3ee', NEON_B = '#e879f9', GOLD = '#ffd36b';

// angle (radians, 0 = +x, π/2 = towards the camera) of seat i of n, spread along the arc
function seatAngle(i, n) {
  if (n === 1) return Math.PI / 2;
  const spread = Math.min(Math.PI * 0.6, 0.38 * (n - 1) + 0.25);
  return Math.PI / 2 + spread / 2 - (i / (n - 1)) * spread;   // seat 0 on the left
}
const polar = (a, r) => [CX + Math.cos(a) * r, CZ + Math.sin(a) * r];

// ── table geometry ──

function buildTable(tex) {
  const shape = new THREE.Shape();
  shape.moveTo(CX - R - 0.3, CZ - 0.25);
  shape.absarc(CX, CZ, R + 0.3, Math.PI, 0, true);   // the curved front edge
  shape.lineTo(CX - R - 0.3, CZ - 0.25);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: THICK, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: 0.08, bevelSegments: 3, curveSegments: 80 });
  geo.rotateX(Math.PI / 2);   // shape y → world z (front edge towards the camera)
  geo.translate(0, THICK, 0);
  tex.repeat.set(1 / W, -1 / D);
  tex.offset.set(0.5, 0.5);
  const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });
  const side = new THREE.MeshStandardMaterial({ color: 0x14101f, roughness: 0.4, metalness: 0.3 });
  return new THREE.Mesh(geo, [top, side]);
}

// Glowing tubes: the curved rail (cyan) and the dealer edge (magenta).
function buildNeon() {
  const group = new THREE.Group();
  const y = THICK + BEVEL + 0.07;
  const arc = new THREE.CurvePath();
  const pts = [];
  for (let k = 0; k <= 80; k++) {
    const a = Math.PI - (k / 80) * Math.PI;
    pts.push(new THREE.Vector3(CX + Math.cos(a) * (R + 0.18), y, CZ + Math.sin(a) * (R + 0.18)));
  }
  arc.add(new THREE.CatmullRomCurve3(pts));
  const tube = (curve, color, r = 0.06) => new THREE.Mesh(new THREE.TubeGeometry(curve, 160, r, 10, false),
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 2.2, roughness: 0.3 }));
  group.add(tube(arc, NEON_A));
  group.add(tube(new THREE.LineCurve3(new THREE.Vector3(CX - R - 0.2, y, CZ - 0.18), new THREE.Vector3(CX + R + 0.2, y, CZ - 0.18)), NEON_B, 0.05));
  // the shoe: a dark box with a glowing lip
  const shoe = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.55, 1.55), new THREE.MeshStandardMaterial({ color: 0x0f0c18, roughness: 0.35, metalness: 0.4 }));
  shoe.position.set(SHOE.x, THICK + BEVEL + 0.28, SHOE.z - 0.15);
  shoe.rotation.y = -0.25;
  const lip = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.05, 0.08), new THREE.MeshStandardMaterial({ color: NEON_A, emissive: NEON_A, emissiveIntensity: 2 }));
  lip.position.set(0, 0.2, 0.78);
  shoe.add(lip);
  group.add(shoe);
  return group;
}

// Curved text along an arc on the felt canvas.
function arcText(x, text, cx, cy, radius, centerAngle, font, color, spacing = 1) {
  x.save();
  x.font = font;
  x.fillStyle = color;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  const widths = [...text].map((ch) => x.measureText(ch).width * spacing);
  const total = widths.reduce((a, b) => a + b, 0);
  let ang = centerAngle + total / 2 / radius;   // canvas y grows downwards = towards the camera
  for (const [k, ch] of [...text].entries()) {
    const w = widths[k];
    ang -= w / 2 / radius;
    x.save();
    x.translate(cx + Math.cos(ang) * radius, cy + Math.sin(ang) * radius);
    x.rotate(ang - Math.PI / 2);
    x.fillText(ch, 0, 0);
    x.restore();
    ang -= w / 2 / radius;
  }
  x.restore();
}

const OUTCOME = {
  blackjack: { text: 'BLACKJACK', color: GOLD },
  win: { text: 'WIN', color: '#4ade80' },
  push: { text: 'PUSH', color: '#cbd5e1' },
  lose: { text: 'LOSE', color: '#f87171' },
  bust: { text: 'BUST', color: '#f87171' },
};

export function createRenderer(stage, { seats }) {
  const n = seats.length;
  const canvas = document.createElement('canvas');
  canvas.width = W * PX;
  canvas.height = D * PX;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  let table = null, neon = null, lamp = null;

  // What's on the table (built from events), with the card meshes alongside.
  const model = {
    round: 0, minBet: 0,
    dealer: [], dealerMeshes: [], revealed: false,
    players: seats.map(() => ({ chips: 0, out: false, hands: [] })), // hands: [{ cards, meshes, bet, doubled, result, net }]
    toAct: -1, hand: 0, phase: 'bet',
  };

  const label = (i) => {
    const o = seats[i]?.occupant;
    return o?.type === 'human' ? o.user.name : `${seats[i]?.name ?? `Seat ${i + 1}`}${o?.type === 'bot' ? ' 🤖' : ''}`;
  };

  // ── positions ──

  function handBase(seat, h, count) {
    const a = seatAngle(seat, n);
    const [x, z] = polar(a, R_CARDS);
    const scale = (count >= 3 ? 0.64 : count === 2 ? 0.84 : 1) * CARD_SCALE;
    const tangent = [Math.sin(a), -Math.cos(a)];  // along the arc, left → right on screen
    const off = (h - (count - 1) / 2) * (count >= 3 ? 1.3 : 1.42) * scale;
    return { x: x + tangent[0] * off, z: z + tangent[1] * off, scale, rot: -(a - Math.PI / 2) * 0.6 };
  }
  // card k of `cards`: a cascade to the right (every corner shows), centred on the spot and
  // squeezed as the hand grows, so long hands don't run into the next seat
  function cardTarget(seat, h, k, count, cards = 2, doubled = false) {
    const b = handBase(seat, h, count);
    const step = Math.min(0.3, 0.95 / Math.max(1, cards - 1)) * b.scale;
    const off = (k - (cards - 1) / 2) * step;
    return {
      pos: new THREE.Vector3(b.x + off, TOP + k * 0.005, b.z - off * 0.2),
      scale: b.scale,
      rot: b.rot + (doubled ? Math.PI / 2 : 0),
    };
  }
  const targetsOf = (seat, k, h, count) => h.meshes.map((_, c) => cardTarget(seat, k, c, count, h.meshes.length, h.doubled && c === 2));
  // slides a hand's cards to where they belong now (after a card was added, or a split)
  const settleHand = (seat, k, h, count, ms = 180) => Promise.all(h.meshes.map((m, c) => fly(m, targetsOf(seat, k, h, count)[c], { ms })));
  const dealerTarget = (k, count) => ({ pos: new THREE.Vector3((k - (Math.max(count, 2) - 1) / 2) * 1.02 * CARD_SCALE, TOP + k * 0.004, DEALER_Z), scale: CARD_SCALE, rot: 0 });

  async function fly(mesh, t, { ms = 240, flip = false } = {}) {
    const from = mesh.position.clone();
    const s0 = mesh.scale.x, r0 = mesh.rotation.y, z0 = mesh.rotation.z;
    await stage.animate(ms, (k) => {
      mesh.position.lerpVectors(from, t.pos, k);
      mesh.position.y += Math.sin(k * Math.PI) * 0.55;
      mesh.scale.setScalar(s0 + (t.scale - s0) * k);
      mesh.rotation.y = r0 + (t.rot - r0) * k;
      if (flip) mesh.rotation.z = z0 * (1 - k);
    }, ease.out);
  }

  // A card from the shoe; face-up cards fly face down and turn over on the way.
  async function dealTo(face, target, ms = 230) {
    const m = makeCard(face);
    m.position.copy(SHOE);
    m.rotation.z = face >= 0 ? Math.PI : 0;
    m.scale.setScalar(0.9);
    stage.scene.add(m);
    stage.sfx?.play('clack', { pitch: 1.45 + Math.random() * 0.2, gain: 0.5 });
    await fly(m, target, { ms, flip: face >= 0 });
    return m;
  }

  function place(m, t) {
    m.position.copy(t.pos);
    m.scale.setScalar(t.scale);
    m.rotation.set(0, t.rot, 0);
  }

  function clearCards() {
    for (const m of model.dealerMeshes) disposeCard(m);
    model.dealerMeshes = [];
    model.dealer = [];
    model.revealed = false;
    for (const p of model.players) { for (const h of p.hands) for (const m of h.meshes) disposeCard(m); p.hands = []; }
  }

  async function sweep() {
    const all = [...model.dealerMeshes, ...model.players.flatMap((p) => p.hands.flatMap((h) => h.meshes))];
    if (all.length) {
      stage.sfx?.play('whoosh', { duration: 280, gain: 0.35 });
      await Promise.all(all.map((m, k) => stage.wait(k * 12).then(() => fly(m, { pos: DISCARD.clone(), scale: 0.7, rot: 0.4 }, { ms: 260 }))));
    }
    clearCards();
  }

  // Rebuilds the cards from a view without animation (start, or when events and view disagree).
  function rebuild(view) {
    clearCards();
    model.round = view.round;
    model.minBet = view.minBet;
    model.revealed = view.revealed;
    model.dealer = [...view.dealer];
    model.dealerMeshes = view.dealer.map((c, k) => { const m = makeCard(c); place(m, dealerTarget(k, view.dealer.length)); stage.scene.add(m); return m; });
    view.players.forEach((p, i) => {
      const mp = model.players[i];
      mp.chips = p.chips;
      mp.out = p.out;
      mp.hands = p.hands.map((h, k) => ({
        cards: [...h.cards], bet: h.bet, doubled: h.doubled, result: h.result, net: null,
        meshes: h.cards.map((c, j) => { const m = makeCard(c); place(m, cardTarget(i, k, j, p.hands.length, h.cards.length, h.doubled && j === 2)); stage.scene.add(m); return m; }),
      }));
    });
    model.toAct = view.toAct;
    model.hand = view.hand;
    model.phase = view.phase;
  }

  const sameAsView = (view) => JSON.stringify(model.dealer) === JSON.stringify(view.dealer)
    && view.players.every((p, i) => JSON.stringify(model.players[i].hands.map((h) => h.cards)) === JSON.stringify(p.hands.map((h) => h.cards)));

  // ── the felt: print, spots, names, chips, bets, totals, results ──

  function drawFelt(view = null) {
    const x = canvas.getContext('2d');
    const P = (wx, wz) => [(wx + W / 2) * PX, (wz + D / 2) * PX];
    x.clearRect(0, 0, canvas.width, canvas.height);
    const [cx, cy] = P(CX, CZ);
    const g = x.createRadialGradient(cx, cy, 30, cx, cy, R * PX);
    g.addColorStop(0, '#1b1036');
    g.addColorStop(0.65, '#120c26');
    g.addColorStop(1, '#0a0816');
    x.fillStyle = g;
    x.fillRect(0, 0, canvas.width, canvas.height);
    // printed arcs and rules
    x.strokeStyle = 'rgba(34, 211, 238, .45)'; x.lineWidth = 4;
    x.beginPath(); x.arc(cx, cy, 3.3 * PX, 0.05, Math.PI - 0.05); x.stroke();
    x.strokeStyle = 'rgba(232, 121, 249, .35)'; x.lineWidth = 3;
    x.beginPath(); x.arc(cx, cy, 2.62 * PX, 0.08, Math.PI - 0.08); x.stroke();
    arcText(x, 'BLACKJACK PAYS 3 TO 2', cx, cy, 2.95 * PX, Math.PI / 2, `bold ${0.34 * PX}px system-ui, sans-serif`, 'rgba(255, 211, 107, .85)', 1.12);
    arcText(x, 'DEALER STANDS ON SOFT 17 · PLAY CHIPS ONLY', cx, cy, 2.38 * PX, Math.PI / 2, `${0.18 * PX}px system-ui, sans-serif`, 'rgba(232, 121, 249, .8)', 1.1);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    // round + minimum bet, dealer total
    const [ix, iy] = P(-4.9, -3.3);
    x.fillStyle = 'rgba(255,255,255,.7)'; x.font = `600 ${0.24 * PX}px system-ui, sans-serif`;
    x.fillText(`Round ${model.round || 1}`, ix, iy - 0.18 * PX);
    x.fillStyle = GOLD; x.font = `bold ${0.26 * PX}px system-ui, sans-serif`;
    x.fillText(`Min bet ${model.minBet || view?.minBet || ''}`, ix, iy + 0.16 * PX);
    if (model.dealer.length) {
      const known = model.dealer.filter((c) => c >= 0);
      const t = handTotal(known);
      const [dx, dy] = P(0, DEALER_Z - 1.05);
      const up = known.length === 1 && known[0] % 13 === 12 ? 'an Ace' : t.total;
      pill(x, dx, dy, model.revealed ? `Dealer ${t.text}` : `Dealer shows ${up}`, model.revealed && t.total > 21 ? '#f87171' : 'rgba(255,255,255,.9)', NEON_B);
    }
    // spots
    model.players.forEach((p, i) => {
      const a = seatAngle(i, n);
      const color = seats[i]?.color ?? '#fff';
      const active = model.toAct === i;
      x.globalAlpha = p.out ? 0.3 : 1;
      // betting circle
      const [bx, by] = P(...polar(a, R_CIRCLE));
      if (active) { x.shadowColor = color; x.shadowBlur = 0.4 * PX; }
      x.strokeStyle = color; x.lineWidth = active ? 9 : 5;
      x.beginPath(); x.arc(bx, by, 0.5 * PX, 0, Math.PI * 2); x.stroke();
      x.shadowBlur = 0;
      const bet = p.hands.reduce((s, h) => s + h.bet, 0);
      if (bet > 0) chips(x, bx, by, bet);
      // name + chips
      const [cxw, czw] = polar(a, R_CIRCLE);
      const [nx, ny] = P(cxw, czw + 0.98);   // under the circle, towards the camera
      const w = 2.05 * PX, h = 0.8 * PX;
      roundRect(x, nx - w / 2, ny - h / 2, w, h, 0.16 * PX);
      x.fillStyle = 'rgba(10, 8, 20, .88)'; x.fill();
      if (active) { x.shadowColor = color; x.shadowBlur = 0.3 * PX; }
      x.lineWidth = active ? 7 : 4; x.strokeStyle = color; x.stroke();
      x.shadowBlur = 0;
      x.fillStyle = '#fff'; x.font = `bold ${0.28 * PX}px system-ui, sans-serif`;
      x.fillText(label(i).slice(0, 13), nx, ny - 0.15 * PX);
      x.fillStyle = p.out ? '#94a3b8' : GOLD; x.font = `bold ${0.25 * PX}px system-ui, sans-serif`;
      x.fillText(p.out ? 'out' : `${p.chips} chips`, nx, ny + 0.19 * PX);
      // a total (or result) per hand
      p.hands.forEach((hd, k) => {
        if (!hd.cards.length) return;
        const b = handBase(i, k, p.hands.length);
        // just in front of the cards (towards the camera), clear of the betting circle at the sides
        const [tx, ty] = P(b.x, b.z + (R_TOTAL - R_CARDS) * (0.55 + 0.45 * Math.sin(a)) + 0.12);
        const t = handTotal(hd.cards);
        const res = hd.result ? OUTCOME[hd.result] : null;
        const turn = active && model.phase === 'play' && model.hand === k;
        const text = res ? `${res.text}${hd.net ? ` ${hd.net > 0 ? '+' : '−'}${Math.abs(hd.net)}` : ''}` : t.text;
        pill(x, tx, ty, text, res ? res.color : t.total > 21 ? '#f87171' : '#fff', turn ? color : 'rgba(255,255,255,.25)', p.hands.length > 2 ? 0.8 : 1);
      });
      x.globalAlpha = 1;
    });
    tex.needsUpdate = true;
    stage.invalidate();
  }

  function pill(x, px, py, text, color, border, s = 1) {
    x.font = `bold ${0.25 * PX * s}px system-ui, sans-serif`;
    const w = x.measureText(text).width + 0.32 * PX * s, h = 0.42 * PX * s;
    roundRect(x, px - w / 2, py - h / 2, w, h, h / 2);
    x.fillStyle = 'rgba(10, 8, 20, .9)'; x.fill();
    x.lineWidth = 3; x.strokeStyle = border; x.stroke();
    x.fillStyle = color;
    x.fillText(text, px, py + 1);
  }

  // A small stack of chips with the amount on top.
  function chips(x, px, py, amount) {
    const colors = ['#e5484d', '#3a8ee8', '#2fbf74', '#111827', '#a35be0'];
    const count = Math.min(5, 1 + Math.floor(Math.log10(Math.max(1, amount))));
    for (let k = 0; k < count; k++) {
      const yy = py - 0.02 * PX - k * 0.07 * PX;
      x.fillStyle = colors[k % colors.length];
      x.beginPath(); x.ellipse(px, yy, 0.3 * PX, 0.13 * PX, 0, 0, Math.PI * 2); x.fill();
      x.strokeStyle = 'rgba(255,255,255,.85)'; x.lineWidth = 3; x.setLineDash([6, 6]); x.stroke(); x.setLineDash([]);
    }
    x.fillStyle = '#fff'; x.font = `bold ${0.24 * PX}px system-ui, sans-serif`;
    x.fillText(String(amount), px, py + 0.3 * PX);
  }

  // ── events ──

  async function present(events, view) {
    for (const e of events) {
      if (e.type === 'round') {
        await sweep();
        model.round = e.round;
        model.minBet = e.minBet;
        model.players.forEach((p) => { p.hands = []; });
        model.phase = 'bet';
        if (e.levelUp) stage.sfx?.play('zap', { gain: 0.4 });
        drawFelt(view);
      } else if (e.type === 'bet') {
        const p = model.players[e.seat];
        p.chips = e.chips;
        p.hands = [{ cards: [], meshes: [], bet: e.amount, doubled: false, result: null, net: null }];
        stage.sfx?.play('coin', { pitch: e.allIn ? 0.8 : 1.05 });
        drawFelt(view);
      } else if (e.type === 'shuffle') {
        stage.sfx?.play('slide', { gain: 0.5 });
        await stage.wait(300);
      } else if (e.type === 'deal') {
        model.phase = 'play';
        for (const hd of e.hands) {
          const p = model.players[hd.seat];
          if (!p.hands.length) p.hands = [{ cards: [], meshes: [], bet: hd.bet, doubled: false, result: null, net: null }];
        }
        for (let k = 0; k < 2; k++) {
          for (const hd of e.hands) {
            const h = model.players[hd.seat].hands[0];
            h.cards.push(hd.cards[k]);
            h.meshes.push(await dealTo(hd.cards[k], cardTarget(hd.seat, 0, k, 1, 2), 170));
            drawFelt(view);
          }
          model.dealer.push(e.dealer[k]);
          model.dealerMeshes.push(await dealTo(e.dealer[k], dealerTarget(k, 2), 170));
          drawFelt(view);
        }
      } else if (e.type === 'blackjack') {
        stage.sfx?.play('jazz', { big: false, pitch: 1.2 });
        await stage.wait(250);
      } else if (e.type === 'peek') {
        // the dealer checks the face-down card: a little lift and back
        const m = model.dealerMeshes[1];
        if (m) await stage.animate(380, (k) => { m.rotation.x = -Math.sin(k * Math.PI) * 0.35; m.position.y = TOP + Math.sin(k * Math.PI) * 0.12; });
      } else if (e.type === 'hit' || e.type === 'double') {
        const p = model.players[e.seat];
        const h = p.hands[e.hand];
        if (!h) continue;
        if (e.type === 'double') { h.bet = e.bet; h.doubled = true; p.chips = e.chips; stage.sfx?.play('coin', { pitch: 0.95 }); }
        h.cards.push(e.card);
        const cards = h.cards.length;
        const landing = dealTo(e.card, cardTarget(e.seat, e.hand, cards - 1, p.hands.length, cards, e.type === 'double'));
        const slide = Promise.all(h.meshes.map((m, c) => fly(m, cardTarget(e.seat, e.hand, c, p.hands.length, cards, h.doubled && c === 2), { ms: 200 })));
        const [m] = await Promise.all([landing, slide]);
        h.meshes.push(m);
        if (e.bust) stage.sfx?.play('wrong', { gain: 0.45 });
        drawFelt(view);
        if (e.bust) await stage.wait(350);
      } else if (e.type === 'stand') {
        stage.sfx?.play('clack', { pitch: 0.8, gain: 0.4 });
      } else if (e.type === 'split') {
        const p = model.players[e.seat];
        const h = p.hands[e.hand];
        if (!h) continue;
        stage.sfx?.play('coin', { pitch: 1.15 });
        p.chips = e.chips;
        // the second card moves over to its own hand, then both hands get a new card
        const moved = h.meshes.pop();
        h.cards.pop();
        const second = { cards: [e.hands[e.hand + 1].cards[0]], meshes: [moved], bet: e.hands[e.hand + 1].bet, doubled: false, result: null, net: null };
        h.bet = e.hands[e.hand].bet;
        p.hands.splice(e.hand + 1, 0, second);
        const count = p.hands.length;
        await Promise.all(p.hands.map((hd, k) => settleHand(e.seat, k, hd, count, 260)));
        drawFelt(view);
        for (const k of [e.hand, e.hand + 1]) {
          const hd = p.hands[k];
          const c = e.hands[k].cards[1];
          hd.cards.push(c);
          const [m] = await Promise.all([dealTo(c, cardTarget(e.seat, k, 1, count, 2)), fly(hd.meshes[0], cardTarget(e.seat, k, 0, count, 2), { ms: 180 })]);
          hd.meshes.push(m);
          drawFelt(view);
        }
      } else if (e.type === 'reveal') {
        model.revealed = true;
        const m = model.dealerMeshes[1];
        model.dealer[1] = e.card;
        if (m) {
          setFace(m, e.card);
          m.rotation.z = Math.PI;
          stage.sfx?.play('clack', { pitch: 0.9 });
          await stage.animate(320, (k) => { m.rotation.z = Math.PI * (1 - k); m.position.y = TOP + Math.sin(k * Math.PI) * 0.4; }, ease.out);
        }
        drawFelt(view);
        await stage.wait(250);
      } else if (e.type === 'dealerHit') {
        model.dealer.push(e.card);
        const count = model.dealer.length;
        model.dealerMeshes.forEach((m, k) => place(m, dealerTarget(k, count)));
        model.dealerMeshes.push(await dealTo(e.card, dealerTarget(count - 1, count)));
        drawFelt(view);
        if (e.bust) { stage.sfx?.play('correct', { gain: 0.5 }); await stage.wait(300); } else await stage.wait(160);
      } else if (e.type === 'settle') {
        model.toAct = -1;
        for (const r of e.results) {
          const h = model.players[r.seat]?.hands[r.hand];
          if (h) { h.result = r.outcome; h.net = r.net; }
        }
        e.chips.forEach((c, i) => { model.players[i].chips = c; });
        drawFelt(view);
        const best = e.results.some((r) => r.outcome === 'blackjack') ? 'win' : e.results.some((r) => r.outcome === 'win') ? 'coin' : 'clack';
        stage.sfx?.play(best, best === 'coin' ? { pitch: 1.3 } : {});
        await stage.wait(2300);
      } else if (e.type === 'out') {
        model.players[e.seat].out = true;
        stage.sfx?.play('wrong', { gain: 0.5 });
        drawFelt(view);
        await stage.wait(400);
      } else if (e.type === 'gameover') {
        stage.sfx?.play('win');
      }
    }
    if (!sameAsView(view)) rebuild(view);
    model.toAct = view.toAct;
    model.hand = view.hand;
    model.phase = view.phase;
    view.players.forEach((p, i) => { model.players[i].chips = p.chips; model.players[i].out = p.out; });
    drawFelt(view);
  }

  return {
    async intro(game) {
      const view = game.state;
      stage.frame(13.8, { tilt: 50, fill: 1.0, center: [2.6, 0, 0.45] });
      lamp = new THREE.PointLight(0xe9d5ff, 16, 26, 1.4);
      lamp.position.set(0, 7, 0.5);
      stage.scene.add(lamp);
      rebuild({ ...view, dealer: [], players: view.players.map((p) => ({ ...p, hands: p.hands.map((h) => ({ ...h, cards: [] })) })) });
      drawFelt(view);
      table = buildTable(tex);
      neon = buildNeon();
      stage.scene.add(table, neon);
      await stage.animate(500, (k) => { const y = (1 - k) * -1.5; table.position.y = y; neon.position.y = y; table.scale.setScalar(0.85 + 0.15 * k); neon.scale.setScalar(0.85 + 0.15 * k); }, ease.outBack);
      const dealt = view.dealer.length > 0;
      if (dealt && view.round === 1 && view.phase === 'play' && !view.revealed && view.players.every((p) => p.hands.length <= 1 && (p.hands[0]?.cards.length ?? 2) === 2)) {
        // a quick table deals right away: show the first deal animated
        view.players.forEach((p, i) => { model.players[i].hands = p.hands.map((h) => ({ cards: [], meshes: [], bet: h.bet, doubled: false, result: null, net: null })); });
        drawFelt(view);
        await present([{ type: 'deal', hands: view.players.map((p, i) => ({ seat: i, cards: p.hands[0]?.cards ?? [], bet: p.hands[0]?.bet ?? 0 })).filter((h) => h.cards.length), dealer: view.dealer }], view);
      } else if (dealt || view.players.some((p) => p.hands.some((h) => h.cards.length))) {
        rebuild(view);   // a game that's already under way (joined late): show it as it is
      } else {
        view.players.forEach((p, i) => { model.players[i].hands = p.hands.map((h) => ({ ...h, cards: [], meshes: [], net: null })); });
      }
      model.toAct = view.toAct;
      drawFelt(view);
    },

    async present(events, game) { await present(events, game.state); },

    showDecision(d, game) {
      model.toAct = d.seat;
      model.hand = game.state.hand;
      model.phase = game.state.phase;
      drawFelt(game.state);
    },

    dispose() {
      clearCards();
      for (const o of [table, neon, lamp]) o?.removeFromParent();
      table?.geometry.dispose();
      neon?.traverse((m) => m.geometry?.dispose());
      tex.dispose();
      stage.invalidate();
    },
  };
}

// Total of the cards that are face up: { total, text } ("soft 17", "21", "BJ").
function handTotal(cards) {
  let total = 0, aces = 0;
  for (const c of cards) {
    if (c < 0) continue;
    const r = c % 13;
    total += r <= 8 ? r + 2 : r === 12 ? 11 : 10;
    if (r === 12) aces++;
  }
  while (total > 21 && aces) { total -= 10; aces--; }
  const text = cards.length === 2 && total === 21 && cards.every((c) => c >= 0) ? 'Blackjack' : aces && total < 21 ? `soft ${total}` : String(total);
  return { total, text };
}
