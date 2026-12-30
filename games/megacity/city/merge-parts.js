// Fewer draw calls per model: a model's mesh parts that share a material are merged into one
// mesh. A car made of 40 parts in 6 materials becomes 6 meshes, a bot pawn's 80 glowing panels
// one. Done once on the loaded model (the template), before any copy is made, so every copy
// shares the merged geometry.
//
//   mergeInPlace(gltf.scene, gltf.animations);
//
// - Static parts: merged in the model root's space.
// - Skinned parts on the same skeleton: merged into one SkinnedMesh on that skeleton (each part
//   moved into its bind pose, so it bends exactly as before).
// - Kept as they are: parts that hang below a bone or a node an animation clip moves (rotors,
//   wheels, a prop held in a hand), billboard screens (material SCREEN: each copy gets its own
//   material), parts with morph targets, and any group whose attributes don't line up.
// Only for models whose code doesn't look parts up by name.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function mergeInPlace(root, animations = []) {
  const moved = new Set();
  for (const clip of animations) for (const t of clip.tracks) moved.add(THREE.PropertyBinding.parseTrackName(t.name).nodeName);
  const underAnimated = (o) => {
    for (let p = o; p && p !== root; p = p.parent) if (p.isBone || moved.has(p.name) || moved.has(p.uuid)) return true;
    return false;
  };
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const groups = new Map();
  const rel = new THREE.Matrix4();
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || !o.visible || Array.isArray(o.material)) return;
    if (o.material.name === 'SCREEN' || Object.keys(o.geometry.morphAttributes ?? {}).length) return;
    if (o.isSkinnedMesh ? o.bindMode !== THREE.AttachedBindMode : underAnimated(o)) return;
    const g = o.geometry.clone();
    g.applyMatrix4(o.isSkinnedMesh ? o.bindMatrix : rel.multiplyMatrices(inv, o.matrixWorld));
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
    g.clearGroups();
    const attrs = Object.entries(g.attributes).map(([k, a]) => `${k}:${a.itemSize}:${a.array.constructor.name}:${a.normalized}`).sort().join(',');
    const key = `${o.isSkinnedMesh ? o.skeleton.uuid : 'static'}|${o.material.uuid}|${attrs}`;
    if (!groups.has(key)) groups.set(key, { skeleton: o.isSkinnedMesh ? o.skeleton : null, material: o.material, parts: [], geos: [] });
    const gr = groups.get(key);
    gr.parts.push(o);
    gr.geos.push(g);
  });
  let saved = 0;
  for (const { skeleton, material, parts, geos } of groups.values()) {
    if (parts.length < 2) continue;
    const geometry = mergeGeometries(geos, false);
    if (!geometry) continue;
    geometry.userData.lod = geos.some((g) => g.userData.lod); // may be simplified far away (lod.js)
    let mesh;
    if (skeleton) {
      mesh = new THREE.SkinnedMesh(geometry, material);
      mesh.frustumCulled = false; // its bounds don't follow the animation
      root.add(mesh);
      mesh.bind(skeleton, new THREE.Matrix4());
    } else {
      mesh = new THREE.Mesh(geometry, material);
      root.add(mesh);
    }
    mesh.name = `merged ${material.name || ''}`.trim();
    for (const p of parts) p.removeFromParent();
    saved += parts.length - 1;
  }
  return saved;
}
