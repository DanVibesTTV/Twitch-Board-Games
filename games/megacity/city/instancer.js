// Instancing for props that repeat and stand still (streetlights, bins, benches, rooftop clutter,
// crates…): every copy of the same mesh part (same geometry and material) is drawn by one
// THREE.InstancedMesh, so 48 streetlights of 5 parts cost 5 draw calls instead of 240.
//
// The props stay in the scene graph as usual, so placing, parenting (rooftop props ride on their
// tower), raycasts and removing them work as before; their meshes are only hidden. Just before
// each render the instancer copies each hidden part's world matrix into its InstancedMesh, so a
// prop that moves, or a tower that sinks with its roof props, still looks right.
//
//   const inst = createInstancer(stage.scene);
//   inst.add(obj);     // after the prop is in the scene (its static, non-skinned mesh parts)
//   inst.remove(obj);  // before or after it leaves the scene
//   inst.setDetail(lod.detailFor); // far-away pools drawn simplified (lod.js)
//   inst.dispose();
//
// Skinned (animated) meshes, multi-material meshes and parts marked userData.screen (billboard
// screens, one material each) or userData.own are left as they are.

import * as THREE from 'three';
import { hook, simplified } from './lod.js';

export function createInstancer(scene) {
  const root = new THREE.Group();
  root.name = 'instancedProps';
  scene.add(root);
  const pools = new Map(); // `${geometry.uuid}|${material.uuid}` → { geometry, material, mesh, parts: Set<Mesh> }

  const usable = (o) => o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && !Array.isArray(o.material)
    && !Object.keys(o.geometry.morphAttributes).length
    && !o.userData.screen && !o.userData.own && !o.userData.instancedBy;

  function add(obj) {
    obj?.traverse((o) => {
      if (!usable(o)) return;
      const key = `${o.geometry.uuid}|${o.material.uuid}`;
      let pool = pools.get(key);
      if (!pool) pools.set(key, pool = { geometry: o.geometry, material: o.material, mesh: null, parts: new Set() });
      pool.parts.add(o);
      o.userData.instancedBy = pool;
      o.visible = false;
    });
  }

  function remove(obj) {
    obj?.traverse((o) => {
      const pool = o.userData.instancedBy;
      if (!pool) return;
      pool.parts.delete(o);
      delete o.userData.instancedBy;
      o.visible = true;
    });
  }

  // Shown when every ancestor is visible and the chain reaches the scene (still placed).
  function shown(o) {
    for (let p = o.parent; p; p = p.parent) {
      if (!p.visible) return false;
      if (p === scene) return true;
    }
    return false;
  }

  let detailFor = null; // (radius, worldPoint) → 0..1, from lod.js; null = full detail
  const _p = new THREE.Vector3();
  const _cam = new THREE.Vector3();
  function update(renderer, sc, camera) {
    if (camera) _cam.setFromMatrixPosition(camera.matrixWorld);
    for (const pool of pools.values()) {
      const need = pool.parts.size;
      if (!pool.mesh || pool.mesh.instanceMatrix.count < need) {
        if (pool.mesh) { root.remove(pool.mesh); pool.mesh.dispose(); }
        if (!need) { pool.mesh = null; continue; }
        pool.mesh = new THREE.InstancedMesh(pool.geometry, pool.material, Math.max(8, need * 2));
        pool.mesh.frustumCulled = false; // copies all over the board: one bounding sphere won't do
        pool.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        root.add(pool.mesh);
      }
      const mesh = pool.mesh;
      let n = 0;
      let near = null, nearD = Infinity;
      for (const o of pool.parts) {
        if (!shown(o)) continue;
        mesh.setMatrixAt(n++, o.matrixWorld);
        if (detailFor) { _p.setFromMatrixPosition(o.matrixWorld); const d = _p.distanceToSquared(_cam); if (d < nearD) { nearD = d; near = o; } }
      }
      // Level of detail for the whole pool, from its copy nearest the camera (lod.js).
      if (detailFor && near && pool.geometry.userData.lod) {
        if (!pool.geometry.boundingSphere) pool.geometry.computeBoundingSphere();
        _p.copy(pool.geometry.boundingSphere.center).applyMatrix4(near.matrixWorld);
        const r = pool.geometry.boundingSphere.radius * near.matrixWorld.getMaxScaleOnAxis();
        mesh.geometry = simplified(pool.geometry, detailFor(r, _p));
      }
      if (n !== mesh.count || n) mesh.instanceMatrix.needsUpdate = true;
      mesh.count = n;
    }
  }

  hook(scene).add(update);

  return {
    add,
    remove,
    setDetail(fn) { detailFor = fn; },
    // For tests and the FPS read-outs: how many parts each draw call stands for.
    stats: () => [...pools.values()].map((p) => ({ parts: p.parts.size, drawn: p.mesh?.count ?? 0 })),
    dispose() {
      hook(scene).delete(update);
      for (const pool of pools.values()) {
        for (const o of pool.parts) { delete o.userData.instancedBy; o.visible = true; }
        pool.mesh?.dispose();
      }
      pools.clear();
      root.removeFromParent();
    },
  };
}

