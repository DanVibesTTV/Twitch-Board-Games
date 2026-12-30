// The megastructure at the top of the plaza: a core that always stands and modules that join it one
// by one as the players buy properties (skyline-plan.js megaPlan), each lit in its owner's colour.
// The models fit together as they are: all in board coordinates (models.megastructure).
//
//   const mega = createMegastructure({ stage, parent, modules, material });
//     modules: [[{ geometry, material }, …], …], the core first
//     material(m, seat): the material to draw m with for that owner
//   mega.sync(seats); mega.setAnimated(on); mega.dispose();      seats: owner of module 1, 2, …
//
// What stands is drawn as one mesh per material, so nine models cost only a few draw calls.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const RISE = 900; // ms

export function createMegastructure({ stage, parent, modules, material }) {
  const root = new THREE.Group();
  root.name = 'cityMegastructure';
  parent.add(root);
  let seats = null;      // owners of the modules that stand
  let animated = true;
  let run = 0;           // a newer sync ends the running animation

  // The given modules ([number, seat], 0 is the core) as a group.
  function build(list) {
    const byMat = new Map();
    for (const [n, seat] of list) for (const p of modules[n]) {
      const mat = material(p.material, seat);
      if (!byMat.has(mat)) byMat.set(mat, []);
      byMat.get(mat).push(p.geometry);
    }
    const group = new THREE.Group();
    for (const [mat, geos] of byMat) {
      const merged = mergeGeometries(geos.map(plain), false);
      if (!merged) continue;
      group.add(new THREE.Mesh(merged, mat));
    }
    return group;
  }
  // mergeGeometries needs the same attributes everywhere: position and normal only.
  function plain(geo) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', geo.attributes.position);
    g.setAttribute('normal', geo.attributes.normal);
    g.setIndex(geo.index);
    return g;
  }
  function clear() {
    for (const g of [...root.children]) { g.traverse((o) => o.geometry?.dispose()); root.remove(g); }
  }
  const numbered = (from = 0) => [-1, ...seats].map((seat, n) => [n, seat]).slice(from);

  return {
    root,
    sync(next) {
      next = next.slice(0, modules.length - 1);
      if (seats && seats.length === next.length && seats.every((s, i) => s === next[i])) return;
      const had = seats ? seats.length : next.length; // the first time everything just stands there
      seats = next;
      const mine = ++run;
      clear();
      if (!animated || next.length <= had) { root.add(build(numbered())); stage.invalidate?.(); return; }
      // what is new grows up from its own foot, then everything is put together
      root.add(build(numbered().slice(0, had + 1)));
      const fresh = numbered(had + 1).map((m) => {
        const g = build([m]);
        g.userData.foot = new THREE.Box3().setFromObject(g).min.y;
        root.add(g);
        return g;
      });
      const grow = (k) => { for (const g of fresh) { g.scale.y = Math.max(0.01, k); g.position.y = g.userData.foot * (1 - g.scale.y); } };
      grow(0);
      stage.animate(RISE, (k) => { if (mine === run) grow(k); }, (k) => 1 - (1 - k) ** 3).then(() => {
        if (mine !== run) return;
        clear();
        root.add(build(numbered()));
        stage.invalidate?.();
      });
    },
    setAnimated(on) { animated = !!on; },
    dispose() { run++; clear(); parent.remove(root); },
  };
}
