// 3D playing cards shared by the card games: a thin box with the face on top and the back below.
// Faces are drawn once per card on a canvas and cached. face −1 = the back.

import * as THREE from 'three';
import { RANKS, SUITS, isRed } from '../core/cards.js';

export const CW = 0.9, CH = 1.26, CT = 0.02;    // card size (world units)

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const faceCache = new Map();
export function cardTexture(card) {
  if (faceCache.has(card)) return faceCache.get(card);
  const c = document.createElement('canvas');
  c.width = 256; c.height = 358;
  const x = c.getContext('2d');
  if (card < 0) {
    // back: deep red with a gold border and a diamond lattice
    roundRect(x, 2, 2, 252, 354, 22); x.fillStyle = '#f4efe6'; x.fill();
    roundRect(x, 14, 14, 228, 330, 14); x.fillStyle = '#8c1d2c'; x.fill();
    x.strokeStyle = 'rgba(255, 214, 140, .35)'; x.lineWidth = 3;
    for (let k = -360; k < 360; k += 26) {
      x.beginPath(); x.moveTo(14 + k, 14); x.lineTo(14 + k + 330, 344); x.stroke();
      x.beginPath(); x.moveTo(242 - k, 14); x.lineTo(242 - k - 330, 344); x.stroke();
    }
    x.strokeStyle = '#e9c46a'; x.lineWidth = 6; roundRect(x, 24, 24, 208, 310, 10); x.stroke();
  } else {
    roundRect(x, 2, 2, 252, 354, 22); x.fillStyle = '#fbfaf6'; x.fill();
    x.strokeStyle = '#cfc8b8'; x.lineWidth = 3; x.stroke();
    const color = isRed(card) ? '#d02a32' : '#1d1a26';
    const rank = RANKS[card % 13];
    const suit = SUITS[Math.floor(card / 13)];
    x.fillStyle = color;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = `bold ${rank === '10' ? 84 : 96}px Georgia, serif`;
    x.fillText(rank, 62, 66);
    x.font = '70px serif';
    x.fillText(suit, 62, 146);
    x.font = '170px serif';
    x.fillText(suit, 160, 240);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  faceCache.set(card, tex);
  return tex;
}

const edgeMat = new THREE.MeshStandardMaterial({ color: 0xf2eee4, roughness: 0.6 });
const cardGeo = new THREE.BoxGeometry(CW, CT, CH);

// A card shows `face` on top (−1 = its back). Box faces: +x, −x, +y (top), −y (bottom), +z, −z.
export function makeCard(face) {
  const top = new THREE.MeshStandardMaterial({ map: cardTexture(face), roughness: 0.5 });
  const bottom = new THREE.MeshStandardMaterial({ map: cardTexture(-1), roughness: 0.5 });
  const mesh = new THREE.Mesh(cardGeo, [edgeMat, edgeMat, top, bottom, edgeMat, edgeMat]);
  mesh.userData.face = face;
  return mesh;
}

export function setFace(mesh, face) {
  if (mesh.userData.face === face) return;
  mesh.material[2].map = cardTexture(face);
  mesh.material[2].needsUpdate = true;
  mesh.userData.face = face;
}

export function disposeCard(mesh) {
  mesh.removeFromParent();
  mesh.material[2].dispose();
  mesh.material[3].dispose();
}
