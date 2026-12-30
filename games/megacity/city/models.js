// The game's 3D models (assets/models/*.glb, built by tools/models/build-models.mjs): the bot pawns,
// the food-lane cargo truck, the cybernetics drone, the monorail and its track, the apartments, the
// commercial buildings and the plaza city. Credits: ../models/CREDITS.md, ../credits.html.
//
// Every model is already in board units, standing on y = 0 and facing +Z. Parts in the player's
// colour use the glTF material PLAYER_GLOW (or extras.playerGlow): each copy gets its own
// material with that emissive colour.
//
//   const models = await loadModels(stage);   // null if the files can't be loaded (procedural fallback)
//   models.pawn(color)        → { body, main, accent, walking(on), tick(dt) }
//   models.vehicle(type, color) → Object3D (food: truck, cyber: drone, transit: train) | null
//   models.track(segments, y) → Object3D: the monorail, straight beam pieces and corner pieces on pillars
//   models.aptTower(n, color, seed) → Object3D: the apartment building of level n (1..4), with
//                               userData.height / tint(color); seed (the square) picks its variant
//   models.commercial(type, level, color) → Object3D: the commercial building of a type (food, cyber,
//                               data, transit), level 1 or 2, at board scale
//   models.towerKit          → the building kit for the plaza's towers (city-skyline.js):
//                               { cell, pieces: { role: [[{ geometry, material }], …] } }
//   models.landmark(kind, color) → Object3D: a plaza building (CityTower, CitySlim, CityStation, CitySmall,
//                               CityDystopia, CityCyberpunk, HK1, HK4 … HK6, CityPump), lit windows in
//                               `color`; userData.size
//   models.streets           → Object3D: the street network, in board coordinates
//   models.megastructure     → [[{ geometry, material }, …], …]: the core and its modules in the order they
//                               join (city-megastructure.js), in board coordinates
//   models.life()             → Promise of the street-life library (cars, set pieces, street furniture),
//                               loaded on demand: { make(kind) → { obj, mixer, clips } } (city-life.js)
//   models.warmUp(lifeLib)    → Promise: pre-caches every model on the GPU once (loading screen)
//   prefetchModels()          → starts reading the model files early (main menu); modelProgress()
//   models.setAmbient(on)     → idle animations (pawns breathing, drone rotors) while board animations are on
//
// Kept out of games/megacity/renderer.js (synced from the stream version); the renderer only gets
// optional hooks (createRenderer's `models`).

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeInPlace } from './merge-parts.js';
import { simplified, lodReady, LOD_LEVELS } from './lod.js';

// The board and its networks, and the plaza city.
const FILES = {
  pawn: 'pawn-bot.glb',
  truck: 'cargo-truck.glb',
  drone: 'drone.glb',
  monorail: 'monorail.glb',
  apartments: 'apartments.glb',
  commercial: 'commercial.glb',
  plaza: 'city-plaza.glb', // landmarks and the tower kit
  streets: 'city-streets.glb',
  megastructure: 'city-megastructure.glb',
};
// Street life (traffic, set pieces, street furniture): loaded when the City life look is on (models.life()).
// (Nothing smaller than a car: people, bikes, crates, bins, benches and rooftop clutter were
// dropped, too small to see at the board's zoom. The cars are low-poly, ~70 triangles.)
const LIFE_FILES = {
  CarBubble: 'veh-carbubble.glb', CarHover: 'veh-carhover.glb', CarCountach: 'veh-carcountach.glb',
  CarViper: 'veh-carviper.glb', CarViper2: 'veh-carviper2.glb', Walker: 'veh-walker.glb',
  Turret: 'set-turret.glb', Lift: 'set-lift.glb', HoloBot: 'set-holobot.glb',
  PathLight: 'prop-pathlight.glb', StreetLight: 'prop-streetlight.glb', TrafficLight: 'prop-trafficlight.glb',
};
// Files holding several kinds, one per top node (already at board scale): Billboard1…3, Poster1…3.
const LIFE_SETS = ['prop-billboards.glb'];
// How each is fitted at run time (board units): length along its facing, height, or footprint.
// turn: extra turn so it faces +Z.
const LIFE_FIT = {
  CarBubble: { length: 0.14, width: 0.08 }, CarHover: { length: 0.14, width: 0.08 }, CarCountach: { length: 0.135, width: 0.08 },
  CarViper: { length: 0.135, width: 0.08 }, CarViper2: { length: 0.135, width: 0.08 },
  Walker: { length: 0.24 },
  Turret: { height: 0.3 }, Lift: { foot: 0.36 }, HoloBot: { foot: 0.36 },
};
const BASE = new URL('../models/', import.meta.url);

// How strongly each kind of part glows in the player's colour.
// (city: the city's models, trucks and trains. Brighter ones clip: one player's colour would look like another's.)
const GLOW = { pawn: 2.2, drone: 0.9, apt: 0.9, city: 1.2 };
// How far tinted parts (the truck's cargo cover) move to the player colour.
const TINT = 0.5;

let loading = null;
let fetched = null;
let fetchedLife = null;
// Files fetched and parsed so far, for the loading screen.
const progress = { done: 0, total: 0 };
export const modelProgress = () => ({ ...progress });

// Starts fetching and parsing every model file (board models and street life) without waiting
// for a match: called while the main menu is up, so a match starts with them ready. Needs no
// stage; the GPU part happens in warmUp() once the match's stage exists.
export function prefetchModels() {
  if (fetched) return fetched;
  const sets = Object.fromEntries(LIFE_SETS.map((f) => [f, f]));
  progress.total = Object.keys(FILES).length;
  fetched = {
    main: loadAll(FILES),
    // Street life is another 6 MB: only fetched when that look is on (life() below).
    life: () => (fetchedLife ??= Promise.all([loadAll(LIFE_FILES), loadAll(sets)])),
  };
  fetched.main.catch(() => {}); // reported by loadModels
  return fetched;
}

export function loadModels(stage) {
  loading ??= load(stage).catch((err) => {
    console.warn('[models] using the built-in shapes:', err);
    loading = fetched = null; // the next game tries again
    return null;
  });
  return loading;
}

async function loadAll(files) {
  const loader = new GLTFLoader();
  const entries = await Promise.all(Object.entries(files).map(async ([k, f]) => {
    const g = await loader.loadAsync(new URL(f, BASE).href);
    progress.done++;
    return [k, g];
  }));
  return Object.fromEntries(entries);
}

let envMap = null;
function useEnv(stage, gltf) {
  // Image-based light for the models only (PBR metal looks flat black without it). The board
  // and the other procedural pieces keep their look.
  if (!envMap) {
    const pmrem = new THREE.PMREMGenerator(stage.renderer);
    envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
  }
  const env = envMap;
  for (const g of Object.values(gltf)) {
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.userData.lod = true; // model geometry: may be simplified far away (lod.js)
      for (const m of [o.material].flat()) {
        m.envMap = env;
        m.envMapIntensity = 0.55;
        if (m.name === 'PLAYER_GLOW' || m.userData.playerGlow) m.userData.playerGlow = true;
      }
    });
  }
}

async function load(stage) {
  const { main, life: lifeFiles } = prefetchModels();
  const gltf = await main;
  useEnv(stage, gltf);
  const lib = createLibrary(gltf);
  let life = null;
  lib.life = () => (life ??= lifeFiles()
    .then(([g, sets]) => {
      useEnv(stage, { ...g, ...sets });
      for (const set of Object.values(sets)) for (const part of set.scene.children) g[part.name] = { scene: part, animations: [] };
      return createLifeLibrary(g);
    })
    .catch((err) => { console.warn('[models] no street life:', err); return null; }));
  let warmed = null;
  lib.warmUp = (lifeLib, quality) => (warmed ??= warmUp(stage, gltf, lib, lifeLib, quality));
  return lib;
}

// Pre-caching: a copy of every model (and one of each tinted / hue-shifted variant) is put in the
// scene once, its shaders compiled and its textures and meshes sent to the graphics card, then
// taken out again. Without it each building, car or person does this the first time it shows up
// mid-game, which freezes the game for a moment on slower PCs. Run once, behind the loading
// screen, after every light of the match is in the scene (shader programs depend on the lights).
// The copies share geometry and materials with the sources, so nothing is disposed afterwards:
// the uploaded data and compiled programs stay for the whole session.
async function warmUp(stage, gltf, lib, lifeLib, quality = 'high') {
  const group = new THREE.Group();
  group.name = 'warm-up';
  const add = (o) => { if (o) group.add(o); };
  for (const g of Object.values(gltf)) add(cloneSkinned(g.scene));
  const color = '#ffffff';
  try {
    add(lib.pawn(color)?.body);
    for (const t of ['food', 'cyber', 'transit']) add(lib.vehicle(t, color));
    for (let n = 1; n <= 4; n++) add(lib.aptTower(n, color, n));
    add(lib.landmark('CityTower', color));
  } catch (err) { console.warn('[models] warm-up sample failed', err); }
  for (const parts of Object.values(lib.towerKit?.pieces ?? {})) for (const p of parts[0] ?? []) add(new THREE.Mesh(p.geometry, p.material));
  if (lifeLib) for (const kind of lifeLib.kinds) {
    try {
      const m = lifeLib.make(kind);
      add(m?.obj);
      // Street props are drawn instanced (instancer.js): that is a shader variant of its own.
      // (Only parts the instancer takes: no morph targets, which InstancedMesh can't draw here.)
      m?.obj.traverse((o) => {
        if (o.isMesh && !o.isSkinnedMesh && !Array.isArray(o.material) && !Object.keys(o.geometry.morphAttributes).length) add(new THREE.InstancedMesh(o.geometry, o.material, 1));
      });
    } catch { /* skip that one */ }
  }
  group.traverse((o) => { o.frustumCulled = false; });
  // The far-away versions of every model for this quality (lod.js), made now rather than the
  // first time each is needed mid-game. Another quality picked later makes its own as it goes.
  if (await lodReady) {
    const geos = new Set();
    group.traverse((o) => { if (o.isMesh && o.geometry.userData.lod) geos.add(o.geometry); });
    const details = (LOD_LEVELS[quality] ?? LOD_LEVELS.high).map(([, d]) => d).filter((d) => d < 1);
    for (const g of geos) for (const d of details) simplified(g, d);
  }
  const { renderer, scene, camera } = stage;
  try {
    // Compiles in parallel where the driver can (KHR_parallel_shader_compile), without blocking.
    // The copies stay out of the scene meanwhile: the board may be drawn at any time.
    await renderer.compileAsync(group, camera, scene);
    // One real frame uploads the meshes and textures.
    scene.add(group);
    renderer.render(scene, camera);
  } catch (err) {
    console.warn('[models] warm-up failed', err);
  } finally {
    scene.remove(group);
    stage.invalidate();
  }
}

// Street-life models, each fitted to its size and facing +Z: make(kind) → { obj, mixer, clips }
// (obj: a group standing on y = 0; mixer: its AnimationMixer when it has clips; clips by name).
function createLifeLibrary(gltf) {
  // Parts merged per material (merge-parts.js): far fewer draw calls per car, person or prop.
  for (const g of Object.values(gltf)) mergeInPlace(g.scene, g.animations);
  const fits = new Map();
  function fitOf(kind, src) {
    if (fits.has(kind)) return fits.get(kind);
    const f = LIFE_FIT[kind] ?? {};
    const probe = cloneSkinned(src);
    probe.rotation.y = f.turn ?? 0;
    probe.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(probe, true);
    const size = box.getSize(new THREE.Vector3());
    let k = 1;
    if (f.length) k = f.length / size.z;
    if (f.width) k = Math.min(k, f.width / size.x);
    if (f.height) k = f.height / size.y;
    if (f.foot) k = f.foot / Math.max(size.x, size.z);
    const c = box.getCenter(new THREE.Vector3());
    const fit = { k, x: -c.x * k, y: -box.min.y * k, z: -c.z * k, turn: f.turn ?? 0, height: size.y * k };
    fits.set(kind, fit);
    return fit;
  }
  function make(kind) {
    const g = gltf[kind];
    if (!g) return null;
    const fit = fitOf(kind, g.scene);
    const inner = cloneSkinned(g.scene);
    inner.rotation.y = fit.turn;
    inner.scale.setScalar(fit.k);
    inner.position.set(fit.x, fit.y, fit.z);
    const obj = new THREE.Group();
    obj.add(inner);
    obj.userData.height = fit.height;
    inner.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = false; o.frustumCulled = !o.isSkinnedMesh; o.userData.borrowed = true; } });
    let mixer = null;
    const clips = {};
    if (g.animations.length) {
      mixer = new THREE.AnimationMixer(inner);
      for (const a of g.animations) clips[a.name] = mixer.clipAction(a);
    }
    return { obj, mixer, clips };
  }
  return { make, kinds: Object.keys(gltf) };
}

// A copy of `src` whose PLAYER_GLOW materials (fresh copies) glow in `color`. Returns the copy and
// those materials.
// baseTint: how far the glowing parts' base colour moves to the player colour (0..1); without
// it a white base (tape text, light strips) washes the colour out.
// A copy of material m whose colours (base colour and texture) are rotated round the colour
// wheel by `hue` radians. One shader program serves every angle (the angle is a uniform).
function hueShifted(m, hue) {
  const c = m.clone();
  c.onBeforeCompile = (shader) => {
    shader.uniforms.uHue = { value: hue };
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `uniform float uHue;
vec3 hueRotate(vec3 col, float a) {
  const vec3 k = vec3(0.57735);
  float c = cos(a);
  return col * c + cross(k, col) * sin(a) + k * dot(k, col) * (1.0 - c);
}
void main() {`)
      .replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb = max(hueRotate(diffuseColor.rgb, uHue), 0.0);');
  };
  c.customProgramCacheKey = () => 'hueShift';
  return c;
}

function tinted(src, color, strength, { skinned = false, baseTint = 0.7, hue = null } = {}) {
  const obj = skinned ? cloneSkinned(src) : src.clone(true);
  const glow = [];
  const tintOnly = [];
  const copies = new Map();
  obj.traverse((o) => {
    if (!o.isMesh) return;
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
  });
  function swap(m) {
    if (m.userData.playerTint && !m.userData.playerGlow) {
      let c = copies.get(m);
      if (!c) {
        c = m.clone();
        c.userData = { ...m.userData, srcColor: m.color.clone(), tintOnly: true };
        c.color.lerp(new THREE.Color(color), TINT);
        copies.set(m, c);
        tintOnly.push(c);
      }
      return c;
    }
    if (!m.userData.playerGlow) {
      if (hue == null) return m;
      // hue: this copy's own colour scheme: the plain materials' colours (textures included)
      // turned round the colour wheel by `hue` radians
      let c = copies.get(m);
      if (!c) { c = hueShifted(m, hue); copies.set(m, c); }
      return c;
    }
    let c = copies.get(m);
    if (!c) {
      c = m.clone();
      c.userData = { ...m.userData, srcColor: m.color.clone() };
      c.emissive = new THREE.Color(color);
      c.emissiveIntensity = strength;
      if (baseTint) c.color.lerp(new THREE.Color(color), baseTint);
      c.userData.baseTint = baseTint;
      c.userData.baseIntensity = strength;
      copies.set(m, c);
      glow.push(c);
    }
    return c;
  }
  const tint = (col) => {
    for (const m of glow) {
      m.emissive.set(col);
      if (m.userData.baseTint) m.color.copy(m.userData.srcColor).lerp(new THREE.Color(col), m.userData.baseTint);
    }
    for (const m of tintOnly) m.color.copy(m.userData.srcColor).lerp(new THREE.Color(col), TINT);
  };
  return { obj, glow, tint };
}

function createLibrary(gltf) {
  const ambient = new Set();   // { tick(dt), alive() } of pawns and drones on the board
  let ambientOn = false;
  let stageRef = null;
  let looping = false;
  const part = (g, name) => g?.scene.getObjectByName(name);

  // ── ambient loop: idle clips while board animations are on ──
  function loop() {
    if (looping || !ambientOn || !stageRef) return;
    looping = true;
    let last = performance.now();
    const run = () => {
      for (const a of [...ambient]) if (!a.alive()) ambient.delete(a);
      if (!ambientOn || !ambient.size) { looping = false; return; }
      stageRef.animate(1000, () => {
        const now = performance.now();
        const dt = Math.min(now - last, 100) / 1000;
        last = now;
        for (const a of ambient) a.tick(dt);
      }, (k) => k).then(run);
    };
    run();
  }

  // ── pawn ──
  // Its ~80 glowing panels and body parts merged per material (merge-parts.js): a few draw calls.
  mergeInPlace(gltf.pawn.scene, gltf.pawn.animations);
  mergeInPlace(gltf.drone.scene, gltf.drone.animations);
  const pawnSrc = gltf.pawn.scene;
  const idleClip = gltf.pawn.animations.find((a) => a.name === 'idle');
  const walkClip = gltf.pawn.animations.find((a) => a.name === 'walk');

  function pawn(color) {
    const { obj, glow, tint } = tinted(pawnSrc, color, GLOW.pawn, { skinned: true, baseTint: 0 });
    obj.traverse((o) => { if (o.isMesh) o.frustumCulled = false; }); // skinned bounds don't follow the animation
    const mixer = new THREE.AnimationMixer(obj);
    const idle = idleClip ? mixer.clipAction(idleClip) : null;
    const walk = walkClip ? mixer.clipAction(walkClip) : null;
    idle?.play();
    // A random start, so the bots don't breathe in step.
    if (idle) idle.time = Math.random() * idleClip.duration;
    mixer.update(0);
    let walking = false;
    const body = new THREE.Group();
    body.add(obj);
    // A slim player-coloured ring at the feet keeps the dark bots easy to tell apart.
    const ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.36, 40), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.012;
    ring.renderOrder = 2;
    body.add(ring);
    // The renderer's glow() sets these two intensities; they drive all the glowing parts.
    const accent = {
      set emissiveIntensity(v) { for (const m of glow) m.emissiveIntensity = (m.userData.baseIntensity ?? 1) * (v / 0.9); ringMat.opacity = Math.min(1, 0.55 + v * 0.18); },
      get emissiveIntensity() { return glow[0]?.emissiveIntensity ?? 0; },
      emissive: { set: tint },
    };
    const main = { emissiveIntensity: 0 };
    const handle = {
      body, main, accent,
      // Walk cycle on/off; while on, the walking code calls tick() itself.
      walking(on) {
        if (!walk || on === walking) return;
        walking = on;
        if (on) { walk.reset().play(); idle?.crossFadeTo(walk, 0.12, false); } else { idle?.reset().play(); walk.crossFadeTo(idle, 0.2, false); }
      },
      tick(dt) { mixer.update(dt); },
    };
    ambient.add({ tick: (dt) => { if (!walking) mixer.update(dt); }, alive: () => !!body.parent?.parent });
    loop();
    return handle;
  }

  // ── network vehicles ──
  const truckSrc = part(gltf.truck, 'Truck') ?? gltf.truck.scene;
  const droneSrc = gltf.drone.scene;
  const hoverClip = gltf.drone.animations.find((a) => a.name === 'hover') ?? gltf.drone.animations[0];
  const trainSrc = part(gltf.monorail, 'Train');
  const beamSrc = part(gltf.monorail, 'TrackBeam');
  const curveSrc = part(gltf.monorail, 'TrackCurve');
  const pillarSrc = part(gltf.monorail, 'TrackPillar');

  function vehicle(type, color) {
    if (type === 'food') {
      const { obj } = tinted(truckSrc, color, GLOW.city, { baseTint: 0 });
      obj.position.set(0, 0, 0);
      return wrap(obj);
    }
    if (type === 'transit') {
      const { obj } = tinted(trainSrc, color, GLOW.city, { baseTint: 0 });
      obj.position.set(0, 0, 0);
      const g = wrap(obj);
      g.add(highBeams(color));
      return g;
    }
    if (type === 'cyber') {
      const { obj } = tinted(droneSrc, color, GLOW.drone, { skinned: true, baseTint: 0.55 }); // the whole drone takes the colour
      obj.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
      const g = wrap(obj);
      if (hoverClip) {
        const mixer = new THREE.AnimationMixer(obj);
        const a = mixer.clipAction(hoverClip);
        a.play();
        a.time = Math.random() * hoverClip.duration;
        mixer.update(0);
        g.userData.tick = (dt) => mixer.update(dt);
      }
      return g;
    }
    return null;
  }
  const wrap = (obj) => { const g = new THREE.Group(); g.add(obj); return g; };

  // Train high beams in the player's colour: two bright lamps on the nose and a soft cone of light
  // reaching ahead (additive, fading out; no real light source, so no extra lighting cost).
  const beamFade = (() => {
    const cv = document.createElement('canvas');
    cv.width = 1; cv.height = 64;
    const g = cv.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 64); // canvas top = cone apex (at the lamp)
    grad.addColorStop(0, '#fff');
    grad.addColorStop(0.35, '#777');
    grad.addColorStop(1, '#000');
    g.fillStyle = grad;
    g.fillRect(0, 0, 1, 64);
    return new THREE.CanvasTexture(cv);
  })();
  const NOSE = { z: 0.5, y: 0.008, x: 0.033 }; // lamp spots on the train's nose (board units, nose to +Z)
  const BEAM_LEN = 0.75;
  const beamGeo = new THREE.ConeGeometry(0.11, BEAM_LEN, 20, 1, true)
    .translate(0, -BEAM_LEN / 2, 0)     // apex at the origin, opening down −Y …
    .rotateX(-Math.PI / 2);             // … now opening forward along +Z
  const lampGeo = new THREE.SphereGeometry(0.012, 10, 8);
  function highBeams(color) {
    const g = new THREE.Group();
    g.name = 'highBeams';
    const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.45) });
    const cone = new THREE.MeshBasicMaterial({
      color, alphaMap: beamFade, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    });
    for (const sx of [-1, 1]) {
      const l = new THREE.Mesh(lampGeo, lamp);
      l.position.set(sx * NOSE.x, NOSE.y, NOSE.z);
      const b = new THREE.Mesh(beamGeo, cone);
      b.position.copy(l.position);
      b.rotation.y = sx * 0.06; // splayed a little
      b.renderOrder = 2;
      g.add(l, b);
    }
    return g;
  }

  // ── monorail track ──
  // segments: { line: [a, b] } straight runs (world points, y ignored) and
  // { arc: { center, radius, from, to } } curves (angles in the x/z plane, counter-clockwise),
  // all at track-top height y. Straight runs are tiled with the beam piece, stretched a little to
  // fit; each curve is the curve piece (45°, radius 1.3). A pillar stands under every piece.
  const beamLen = beamSrc?.userData.length ?? 1.2;
  // Pillar: its foot is moved to y = 0 by stretching it, its top (under the beam) stays.
  const pillarBox = pillarSrc ? new THREE.Box3().setFromObject(pillarSrc) : null;
  const pillarTop = pillarBox?.max.y ?? -0.07;
  const pillarDepth = pillarBox ? pillarTop - pillarBox.min.y : 0.3;
  const pillarStretch = (y, sz) => new THREE.Matrix4().makeTranslation(0, pillarTop, 0)
    .multiply(new THREE.Matrix4().makeScale(1, (y + pillarTop) / pillarDepth, sz))
    .multiply(new THREE.Matrix4().makeTranslation(0, -pillarTop, 0));
  const UP = new THREE.Vector3(0, 1, 0);
  // Model +Z along `dir` (x/z), at `pos`.
  const facing = (pos, dir) => new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(dir.x, dir.z)), new THREE.Vector3(1, 1, 1));

  // A piece's meshes with their place in it baked in.
  function meshesOf(src) {
    const out = [];
    src?.updateMatrixWorld(true);
    src?.traverse((o) => { if (o.isMesh) out.push({ geo: o.geometry.clone().applyMatrix4(o.matrixWorld), material: o.material }); });
    return out;
  }

  function track(segments, y, { lightColor = '#86efac' } = {}) {
    const group = new THREE.Group();
    const straight = [];   // matrices for straight beam pieces (scaled along z)
    const arcs = [];       // matrices for curve pieces
    const pillars = [];    // matrices
    for (const s of segments) {
      if (s.line) {
        const [a, b] = s.line;
        const d = new THREE.Vector3().subVectors(b, a).setY(0);
        const len = d.length();
        if (len < 1e-3) continue;
        const n = Math.max(1, Math.round(len / beamLen));
        const piece = len / n;
        d.normalize();
        for (let i = 0; i < n; i++) {
          const c = new THREE.Vector3().lerpVectors(a, b, (i + 0.5) / n).setY(y);
          straight.push(facing(c, d).multiply(new THREE.Matrix4().makeScale(1, 1, (piece / beamLen) * 1.004)));
          pillars.push(facing(c, d).multiply(pillarStretch(y, piece / beamLen)));
        }
      } else if (s.arc) {
        const { center, radius, from, to } = s.arc;
        const mid = (from + to) / 2;
        // rotate the +X-centred curve piece to the arc's middle angle (x/z angle → rotation about Y)
        arcs.push(new THREE.Matrix4().makeTranslation(center.x, y, center.z).multiply(new THREE.Matrix4().makeRotationY(-mid)));
        const c = new THREE.Vector3(center.x + radius * Math.cos(mid), y, center.z + radius * Math.sin(mid));
        const dir = new THREE.Vector3(-Math.sin(mid), 0, Math.cos(mid));
        pillars.push(facing(c, dir).multiply(pillarStretch(y, 1)));
      }
    }
    const lit = (mat) => {
      if (!(mat.name === 'TRACK_LIGHT' || mat.userData.trackLight)) return mat;
      const m = mat.clone();
      m.color.set('#1b2a22');
      m.emissive = new THREE.Color(lightColor);
      m.emissiveIntensity = 1.1;
      return m;
    };
    const instanced = (geo, material, mats) => {
      if (!mats.length) return;
      const im = new THREE.InstancedMesh(geo, lit(material), mats.length);
      mats.forEach((m, i) => im.setMatrixAt(i, m));
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      group.add(im);
    };
    for (const [src, mats] of [[beamSrc, straight], [curveSrc, arcs], [pillarSrc, pillars]]) {
      for (const p of meshesOf(src)) instanced(p.geo, p.material, mats);
    }
    return group;
  }

  // ── apartments: Daniel's buildings, one per level, sometimes topped with extra floors ──
  // Level n (1–4) is building AptStage<n>. Every tower gets its own look, fixed by its square
  // (seed): from level 2 on, about half the towers are instead the previous building with one to
  // three floors (AptFloor1–3, picked at random) and the roof (AptRoof) stacked on it, about as tall.
  // The owner's colour is on the PLAYER_GLOW parts; the rest keeps the colours Daniel gave it.
  const aptSrc = (name) => part(gltf.apartments, name);
  const aptH = (name) => aptSrc(name)?.userData.height ?? 0;
  const rand = (seed, k) => {
    let h = Math.imul((seed + 1) * 2654435761, 1) ^ Math.imul(k + 7, 40503);
    h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  // The parts of tower level n for this seed, bottom to top.
  function aptPlan(n, seed = 0) {
    n = Math.max(1, Math.min(4, n));
    if (n === 1 || rand(seed, n) < 0.5) return [`AptStage${n}`];
    const base = `AptStage${n - 1}`;
    const floors = [];
    let h = aptH(base) + aptH('AptRoof');
    while (h + aptH('AptFloor1') / 2 < aptH(`AptStage${n}`) && floors.length < 3) {
      floors.push(`AptFloor${1 + Math.floor(rand(seed, n * 10 + floors.length) * 3)}`);
      h += aptH('AptFloor1');
    }
    if (!floors.length) floors.push('AptFloor1');
    return [base, ...floors, 'AptRoof'];
  }
  // Tower level n (1–4) as one object standing on y = 0, door facing +Z. userData.height, tint(color).
  function aptTower(n, color, seed = 0) {
    const g = new THREE.Group();
    const tints = [];
    let y = 0;
    for (const name of aptPlan(n, seed)) {
      const src = aptSrc(name);
      if (!src) return null;
      const { obj, tint } = tinted(src, color, GLOW.apt);
      obj.position.set(0, y, 0);
      g.add(obj);
      tints.push(tint);
      y += aptH(name);
    }
    g.userData.height = y;
    g.userData.tint = (c) => tints.forEach((t) => t(c));
    return g;
  }

  // ── commercial buildings: one model per type and level (ComFood1 …) ──
  function commercial(type, level, color) {
    const src = part(gltf.commercial, `Com${type[0].toUpperCase()}${type.slice(1)}${level}`);
    return src ? wrap(tinted(src, color, GLOW.city, { baseTint: 0 }).obj) : null;
  }

  // ── tower kit: each piece as its geometries (piece-local, board units) and materials ──
  const towerKit = { cell: 0.24, pieces: {} };
  for (const piece of gltf.plaza.scene.children) {
    const { role, cell } = piece.userData;
    if (!role) continue;
    towerKit.cell = cell ?? towerKit.cell;
    piece.position.set(0, 0, 0);
    piece.updateMatrixWorld(true);
    const parts = [];
    piece.traverse((o) => {
      if (!o.isMesh) return;
      const mats = [o.material].flat();
      const geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
      if (mats.length === 1) parts.push({ geometry: geo, material: mats[0] });
      else for (const gr of geo.groups) {
        const sub = geo.clone();
        sub.setIndex(Array.from(geo.index.array.slice(gr.start, gr.start + gr.count)));
        sub.clearGroups();
        parts.push({ geometry: sub, material: mats[gr.materialIndex] });
      }
    });
    (towerKit.pieces[role] ??= []).push(parts);
  }

  // ── landmarks (plaza) ──
  const landmarks = {};
  for (const n of gltf.plaza.scene.children) if (n.userData.kind) landmarks[n.userData.kind] = n;
  for (const n of Object.values(landmarks)) mergeInPlace(n); // parts per material: fewer draw calls
  function landmark(kind, color) {
    const src = landmarks[kind];
    if (!src) return null;
    const { obj, tint } = tinted(src, color, GLOW.city, { baseTint: 0 });
    obj.position.set(0, 0, 0);
    const g = wrap(obj);
    g.userData.size = src.userData.size;
    g.userData.tint = tint;
    return g;
  }

  // ── streets and megastructure: made for each other, in board coordinates ──
  const streets = part(gltf.streets, 'Streets') ?? null;
  // (few triangles over a wide area: always drawn in full, so kerbs and lines stay straight;
  // no image-based light: it would turn the dark ground grey, and buildings and lights stand out less)
  streets?.traverse((o) => { if (o.isMesh) { o.geometry.userData.lod = false; o.material.envMapIntensity = 0; } });
  const modules = [];
  for (let n = 0; part(gltf.megastructure, `Mega_${n}`); n++) {
    const src = part(gltf.megastructure, `Mega_${n}`), parts = [];
    src.updateMatrixWorld(true);
    src.traverse((o) => { if (o.isMesh) parts.push({ geometry: o.geometry.clone().applyMatrix4(o.matrixWorld), material: o.material }); });
    modules.push(parts);
  }

  return {
    pawn, vehicle, track, aptTower, commercial, towerKit, landmark, streets, megastructure: modules.length ? modules : null,
    beamLength: beamLen,
    setAmbient(on, stage) {
      if (stage) stageRef = stage;
      ambientOn = !!on;
      loop();
    },
    // Drones on the board add their own tick to the ambient loop via the networks' clock.
    ambient,
  };
}
