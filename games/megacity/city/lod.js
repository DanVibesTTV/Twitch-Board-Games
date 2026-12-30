// Level of detail: meshes far away (small on screen) are drawn with fewer triangles. Simplified
// versions are made from the model's own mesh with meshoptimizer's simplifier (vendor/meshoptimizer,
// MIT): they share the original's vertices and only get a new, shorter triangle list, so they
// cost little memory. Each is made once per geometry and kept.
//
//   const lod = createLod(stage);       // every big mesh in the scene, picked each frame
//   lod.setQuality('high' | 'medium' | 'low');
//   lod.detailFor(radius, center)       → 0..1, for code that picks its own geometry (instancer.js)
//   fullDetail(obj)                     → puts the full meshes back (before raycasting a roof)
//
// The choice is by how big the mesh's bounding sphere looks on screen, in pixels of radius.
// Meshes under MIN_TRIANGLES are left alone (not worth it). A mesh whose code sets a new
// geometry later is picked up again with that geometry.

import * as THREE from 'three';
import { MeshoptSimplifier } from './meshopt_simplifier.module.js';

export const lodReady = MeshoptSimplifier.ready.catch(() => null);

const MIN_TRIANGLES = 600;
// Per quality: [pixels of radius at least, detail], first match wins; the last is the floor.
export const LOD_LEVELS = {
  high: [[60, 1], [18, 0.5], [0, 0.25]],
  medium: [[120, 1], [40, 0.4], [0, 0.15]],
  low: [[240, 0.6], [80, 0.25], [0, 0.08]],
};

const cache = new WeakMap(); // geometry → Map(detail → geometry)

// The geometry with about `detail` of its triangles (1 = itself).
export function simplified(geo, detail) {
  if (detail >= 1 || !MeshoptSimplifier.supported) return geo;
  let byDetail = cache.get(geo);
  if (!byDetail) {
    cache.set(geo, byDetail = new Map());
    geo.addEventListener('dispose', () => { for (const g of byDetail.values()) if (g !== geo) g.dispose(); byDetail.clear(); });
  }
  let out = byDetail.get(detail);
  if (out) return out;
  out = geo;
  try {
    const pos = geo.attributes.position;
    if (pos && geo.index) {
      const positions = pos.array instanceof Float32Array && pos.itemSize === 3 && !pos.isInterleavedBufferAttribute && !pos.normalized
        ? pos.array
        : Float32Array.from({ length: pos.count * 3 }, (_, i) => pos.getComponent(Math.floor(i / 3), i % 3));
      const index = geo.index.array instanceof Uint32Array ? geo.index.array : new Uint32Array(geo.index.array);
      const target = Math.max(3, Math.floor((index.length * detail) / 3) * 3);
      // Error budget relative to the mesh's size: small for near levels, looser for far ones.
      const error = detail >= 0.5 ? 0.01 : detail >= 0.2 ? 0.03 : 0.08;
      const [res] = MeshoptSimplifier.simplify(index, positions, 3, target, error, []);
      if (res.length && res.length < index.length * 0.9) {
        out = new THREE.BufferGeometry();
        for (const [k, a] of Object.entries(geo.attributes)) out.setAttribute(k, a);
        out.setIndex(new THREE.BufferAttribute(res, 1));
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        out.boundingSphere = geo.boundingSphere.clone();
        if (geo.boundingBox) out.boundingBox = geo.boundingBox.clone();
        out.userData.lodOf = geo;
      }
    }
  } catch (err) {
    console.warn('[lod] could not simplify', err);
  }
  byDetail.set(detail, out);
  return out;
}

const tris = (g) => (g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3;

// Full meshes back below obj (until the next frame picks again): for raycasts that must hit the
// real surface, such as finding the flat parts of a roof.
export function fullDetail(obj) {
  obj.traverse((o) => { if (o.userData.lodBase) o.geometry = o.userData.lodBase; });
}

export function createLod(stage, quality = 'high') {
  let levels = LOD_LEVELS[quality] ?? LOD_LEVELS.high;
  const center = new THREE.Vector3();
  const camPos = new THREE.Vector3();
  let pxPerUnit = 1; // pixels of radius per (radius / distance)

  const detailAt = (px) => {
    for (const [min, d] of levels) if (px >= min) return d;
    return levels[levels.length - 1][1];
  };

  function frame() {
    const { camera, renderer, scene } = stage;
    camera.getWorldPosition(camPos);
    const h = renderer.domElement.height || 1080;
    pxPerUnit = h / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov ?? 30) / 2);
    scene.traverseVisible((o) => {
      if (!o.isMesh || o.isInstancedMesh) return;
      let base = o.userData.lodBase;
      if (base !== undefined && o.geometry !== base && o.geometry?.userData.lodOf !== base) base = undefined; // new geometry
      if (base === undefined) {
        // Only model geometry (geometry.userData.lod, set when models are loaded or merged): the
        // board, its labels and the procedural pieces stay exact.
        const g = o.geometry;
        base = g?.userData.lod && tris(g) >= MIN_TRIANGLES && !g.morphAttributes?.position ? g : null;
        o.userData.lodBase = base;
      }
      if (!base) return;
      if (!base.boundingSphere) base.computeBoundingSphere();
      const r = base.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis();
      center.copy(base.boundingSphere.center).applyMatrix4(o.matrixWorld);
      const dist = Math.max(1e-3, center.distanceTo(camPos));
      o.geometry = simplified(base, detailAt((r / dist) * pxPerUnit));
    });
  }
  hook(stage.scene).add(frame);

  return {
    setQuality(q) { levels = LOD_LEVELS[q] ?? LOD_LEVELS.high; stage.invalidate?.(); },
    // Makes the simplified versions of every big model mesh in `root` for this quality now, so
    // none has to be made mid-game the first time it is far enough away (a hitch on slow CPUs).
    prepare(root = stage.scene) {
      const details = levels.map(([, d]) => d).filter((d) => d < 1);
      const done = new Set();
      root.traverse((o) => {
        if (!o.isMesh || o.isInstancedMesh) return;
        const g = o.userData.lodBase ?? o.geometry;
        if (done.has(g) || !g?.userData.lod || tris(g) < MIN_TRIANGLES || g.morphAttributes?.position) return;
        done.add(g);
        for (const d of details) simplified(g, d);
      });
    },
    // Detail for something `radius` big at world point `at` (instanced props pick per pool).
    detailFor(radius, at) {
      camPos.setFromMatrixPosition(stage.camera.matrixWorld);
      return detailAt((radius / Math.max(1e-3, at.distanceTo(camPos))) * pxPerUnit);
    },
    dispose() { hook(stage.scene).delete(frame); },
  };
}

// Shared with instancer.js: functions run in Scene.onBeforeRender (after the world matrices are
// updated, before anything is culled or uploaded).
export function hook(scene) {
  if (!scene.userData.beforeRender) {
    const fns = new Set();
    const previous = scene.onBeforeRender;
    scene.onBeforeRender = function (...args) {
      previous?.apply(this, args);
      for (const fn of fns) fn(...args); // (renderer, scene, camera, renderTarget)
    };
    scene.userData.beforeRender = fns;
  }
  return scene.userData.beforeRender;
}
