// Street life in the plaza city: hover cars driving the streets (traffic.js keeps them apart)
// and set pieces: a cargo lift, a hologram robot, a turret and a parked walker. Cars stand by
// the filling station once it is built. It all grows with the city (skyline-plan.js cityLevel).
// It is only there while board animations are on: switched off, the cars and set pieces aren't
// built at all (decoration that stands still isn't worth its draw calls). Street furniture and
// billboards (city-props.js) stay.
//
// Nothing smaller than a car: people, bikes, crates, bins, benches and rooftop clutter were
// left out, because at the board's zoom they are a few pixels and cost draw calls. The cars
// themselves are low-poly (about 70 triangles, see tools/models/low-poly-car.mjs).
//
//   const life = createCityLife(stage, { lib });   // lib: await models.life()
//   life.sync(game); life.setAnimated(on); life.setSpeed(mul); life.setDensity(d); life.setDetail(fn); life.dispose();
//
// Kept out of games/megacity/renderer.js (synced from the stream version).

import * as THREE from 'three';
import { PLOTS, skylinePlan, cityLevel, cleared } from './skyline-plan.js';
import { createTraffic } from './traffic.js';
import { createCityProps } from './city-props.js';
import { createInstancer } from './instancer.js';
import { fullDetail } from './lod.js';

const TOP = 0.402;          // the board's top face (as in city-skyline.js)
const HOVER = 0.01;         // hover cars float this high above the street
const CARS = ['CarHover', 'CarBubble', 'CarViper', 'CarCountach', 'CarViper2'];

// Set pieces: from city level `at` on. Spots are clear of the streets and lots. `clear`: they make way
// for a commercial building on those squares (skyline-plan.js cleared()).
const PIECES = [
  { kind: 'Walker', at: 4, x: -4.2, z: -2.8, rot: 0.7, clear: [16, 17] },
  { kind: 'HoloBot', at: 6, x: 1.86, z: -4.3, rot: 0 },
  { kind: 'Lift', at: 8, x: -1.86, z: -4.3, rot: Math.PI / 2 },
  { kind: 'Turret', at: 10, x: 4.28, z: -2.8, rot: -2.4, clear: [28, 29] },
];
// Cars waiting at the filling station's pumps (station-relative), once it is built.
const PUMP_CARS = [{ kind: 'CarBubble', x: -0.15, z: 0.0, rot: 0 }, { kind: 'CarCountach', x: 0.15, z: 0.0, rot: Math.PI }];

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createCityLife(stage, { lib, seed = 7 }) {
  const root = new THREE.Group();
  root.name = 'cityLife';
  stage.scene.add(root);
  let animated = true, speedMul = 1, disposed = false, level = -1;
  let density = 1, lastGame = null; // graphics quality: share of the cars (setDensity)
  let lastClear = ''; // which set pieces are making way for commercial buildings
  const mixers = new Set();

  const spawn = (kind, parent = root) => {
    const m = lib.make(kind);
    if (!m) return null;
    parent.add(m.obj);
    if (m.mixer) mixers.add(m.mixer);
    return m;
  };
  // Props that stand still are drawn instanced (one draw call per repeated part).
  const inst = createInstancer(stage.scene);
  const drop = (m) => {
    if (!m) return;
    inst.remove(m.obj);
    m.obj.removeFromParent();
    if (m.mixer) { m.mixer.stopAllAction(); mixers.delete(m.mixer); }
  };

  // ── traffic ──
  const traffic = createTraffic({ count: 0, seed });
  const carModels = new Map(); // car id → model
  function placeCars(t) {
    for (const c of traffic.cars) {
      const m = carModels.get(c.id);
      if (!m) continue;
      const bob = Math.sin(t * 2.3 + c.id * 1.7) * 0.004;
      m.obj.visible = !c.hidden; // in the megastructure's tunnel
      m.obj.position.set(c.x, TOP + c.y + HOVER + bob, c.z);
      m.obj.rotation.set(-c.pitch, c.heading, 0, 'YXZ');
    }
  }
  function setCars(n) {
    while (traffic.cars.length > n) { const c = traffic.remove(); drop(carModels.get(c.id)); carModels.delete(c.id); }
    while (traffic.cars.length < n) {
      const c = traffic.add();
      if (!c) break;
      const kind = CARS[c.id % CARS.length];
      const m = spawn(kind);
      if (m) { m.kind = kind; carModels.set(c.id, m); }
    }
  }

  // ── set pieces, the station's cars ──
  const rand = rng(seed);
  const pieces = new Map(); // index → [models]
  function setPieces(lvl, game = null) {
    PIECES.forEach((p, i) => {
      const want = lvl >= p.at && !(game && cleared(game, p.clear));
      if (want === pieces.has(i)) return;
      if (!want) { pieces.get(i).forEach(drop); pieces.delete(i); return; }
      const list = [];
      const m = spawn(p.kind);
      if (m) {
        m.obj.position.set(p.x, TOP + 0.003, p.z);
        m.obj.rotation.y = p.rot;
        const clip = m.clips.idle;
        if (clip) { clip.play(); clip.time = rand() * clip.getClip().duration; }
        list.push(m);
      }
      pieces.set(i, list);
    });
  }
  // The top of whatever the skyline has built at (x, z): the station's raised forecourt.
  const ray = new THREE.Raycaster();
  function groundAt(x, z) {
    const sky = stage.scene.getObjectByName('citySkyline');
    if (!sky) return TOP;
    sky.updateMatrixWorld(true);
    fullDetail(sky);
    ray.set(new THREE.Vector3(x, TOP + 0.6, z), new THREE.Vector3(0, -1, 0));
    const hit = ray.intersectObject(sky, true)[0];
    return hit && hit.point.y < TOP + 0.3 ? hit.point.y : TOP;
  }
  let pumpCars = null;
  function setPumpCars(built) {
    const plot = PLOTS.findIndex((p) => p.kind === 'CityPump');
    if (built.has(plot) === !!pumpCars) return;
    if (pumpCars) { pumpCars.forEach(drop); pumpCars = null; return; }
    const { x, z } = PLOTS[plot];
    pumpCars = PUMP_CARS.map((c) => {
      const m = spawn(c.kind);
      if (m) { m.obj.position.set(x + c.x, groundAt(x + c.x, z + c.z) + HOVER, z + c.z); m.obj.rotation.y = c.rot; }
      return m;
    }).filter(Boolean);
  }

  const props = createCityProps(stage, { spawn, drop, instance: inst.add, top: TOP, seed: seed + 4,
    busy: PIECES.map((p) => ({ x: p.x, z: p.z, r: 0.3 })) });
  // ── the clock ──
  let last = performance.now(), clock = 0, looping = false;
  function frame() {
    const now = performance.now();
    const dt = animated ? Math.min(now - last, 250) / 1000 * speedMul : 0;
    last = now;
    clock += dt;
    props.work();
    props.tick(clock, animated);
    if (dt > 0) {
      traffic.step(dt);
      for (const m of mixers) m.update(dt);
    }
    placeCars(clock);
  }
  function loop() {
    if (looping || disposed || !animated) return;
    looping = true;
    last = performance.now();
    const run = () => {
      if (disposed || !animated) { looping = false; frame(); stage.invalidate?.(); return; }
      stage.animate(1000, frame, (k) => k).then(run);
    };
    run();
  }

  return {
    root,
    sync(game) {
      if (disposed) return;
      lastGame = game;
      const lvl = cityLevel(game);
      const built = new Set(skylinePlan(game).map((t) => t.plot));
      props.sync(lvl, built); // also catches towers rebuilt taller
      if (!animated) { props.work(true); frame(); stage.invalidate?.(); }
      const clearKey = PIECES.map((p) => +cleared(game, p.clear)).join('');
      if (lvl === level && clearKey === lastClear) return;
      if (lvl === level) { lastClear = clearKey; setPieces(animated ? lvl : 0, game); stage.invalidate?.(); return; }
      level = lvl;
      lastClear = clearKey;
      setCars(lvl && animated ? Math.round(Math.min(12, 1 + Math.floor(lvl * 0.6)) * density) : 0);
      setPieces(animated ? lvl : 0, game);
      setPumpCars(animated ? built : new Set());
      for (const m of mixers) m.update(0);
      frame();
      stage.invalidate?.();
      loop();
    },
    setAnimated(on) {
      on = !!on;
      if (on === animated) return;
      animated = on;
      level = -1; // the cars and set pieces come or go on this sync
      if (lastGame) this.sync(lastGame);
      if (animated) loop(); else { frame(); stage.invalidate?.(); }
    },
    // Moves everything on by `sec` seconds at once (screenshots, tests).
    advance(sec) {
      props.work(true);
      for (let t = 0; t < sec; t += 1 / 30) { traffic.step(1 / 30); for (const m of mixers) m.update(1 / 30); clock += 1 / 30; }
      placeCars(clock);
      props.tick(clock, animated);
      stage.invalidate?.();
    },
    // Graphics quality: 1 = every car, fewer on lower settings.
    setDensity(d) {
      d = Math.max(0.2, Math.min(1, +d || 1));
      if (d === density) return;
      density = d;
      level = -1; // recount on the next sync
      if (lastGame) this.sync(lastGame);
    },
    setDetail(fn) { inst.setDetail(fn); },
    setSpeed(mul) { speedMul = Math.max(0.25, Math.min(4, +mul || 1)); },
    dispose() {
      disposed = true;
      props.dispose();
      inst.dispose();
      for (const o of [...root.children]) root.remove(o);
      for (const m of mixers) m.stopAllAction();
      mixers.clear();
      stage.scene.remove(root);
    },
  };
}
