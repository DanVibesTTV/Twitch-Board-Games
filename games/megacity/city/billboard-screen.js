// Billboard displays for the plaza city: the streamer's emotes (assets/emotes/) and the jumping
// logo, shown with a glitchy neon-screen shader: scanlines, a flicker, colour fringes, and now
// and then a burst of torn rows and noise blocks, always at a change of picture.
//
//   const screens = createScreens();
//   mesh.material = screens.material(seed, aspect);   // the billboard's SCREEN faces
//   screens.tick(seconds, animated);  screens.dispose();
//
// The billboard models (prop-billboards.glb) carry no pictures of their own: their display faces
// are a plain material named SCREEN with texture coordinates 0…1 across the display (top-left 0,0).

import * as THREE from 'three';

const BASE = new URL('../emotes/', import.meta.url);
const PICTURES = ['emote1.webp', 'emote2.webp', 'emote3.webp', 'emote4.webp'];
const LOGO = 'logo.webm';
const HOLD = [5, 9];       // seconds a picture stays up
const BURST = 0.7;         // seconds of heavy glitch around a change

const vertexShader = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const fragmentShader = /* glsl */`
uniform sampler2D uTex;
uniform float uAspect, uScreen, uTime, uSeed, uBurst, uOn, uReady;
uniform vec3 uTint;
varying vec2 vUv;
float h(float n) { return fract(sin(n * 91.345 + uSeed * 17.13) * 43758.5453); }
void main() {
  float slot = floor(uTime * 12.0);
  // a small glitch every few seconds, a big one at each change of picture
  float g = max(uBurst, step(0.9, h(floor(uTime * 2.5))) * 0.45) * uOn;
  vec2 uv = vUv;
  float row = floor(uv.y * 22.0);
  uv.x += (h(row + slot * 7.0) - 0.5) * 0.3 * g * step(0.55, h(row * 3.1 + slot));
  // the picture fitted inside the display, with a margin
  vec2 p = uv - 0.5;
  if (uAspect > uScreen) p.y *= uAspect / uScreen; else p.x *= uScreen / uAspect;
  p = p * 1.12 + 0.5;
  float split = 0.004 + 0.035 * g;
  vec4 cr = texture2D(uTex, p + vec2(split, 0.0));
  vec4 cg = texture2D(uTex, p);
  vec4 cb = texture2D(uTex, p - vec2(split, 0.0));
  float inside = step(0.0, p.x) * step(p.x, 1.0) * step(0.0, p.y) * step(p.y, 1.0) * uReady;
  // backdrop: a dark neon gradient with a faint grid
  vec3 col = mix(uTint * 0.5, vec3(0.03, 0.01, 0.08), vUv.y);
  vec2 grid = abs(fract(vUv * vec2(uScreen * 10.0, 10.0)) - 0.5);
  col += uTint * 0.12 * step(0.46, max(grid.x, grid.y));
  col = mix(col, vec3(cr.r, cg.g, cb.b), max(max(cr.a, cg.a), cb.a) * inside);
  col *= 0.86 + 0.14 * sin(vUv.y * 380.0 + uTime * 24.0 * uOn);   // scanlines
  col *= 0.93 + 0.07 * h(slot) * uOn;                               // flicker
  float blk = step(0.985 - 0.12 * g, h(floor(vUv.x * 16.0) + floor(vUv.y * 12.0) * 17.0 + slot));
  col = mix(col, vec3(h(slot + 1.0), h(slot + 2.0) * 0.4, 1.0), blk * g);
  gl_FragColor = vec4(col * 1.3, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const TINTS = ['#ff2bd6', '#22d3ee', '#a855f7', '#f59e0b'];

export function createScreens({ onChange = () => {} } = {}) {
  const loader = new THREE.TextureLoader();
  const pictures = PICTURES.map((f) => {
    const t = loader.load(new URL(f, BASE).href, () => { t.userData.ready = true; t.userData.aspect = t.image.width / t.image.height; refresh(); });
    t.flipY = false; // glTF texture coordinates: 0,0 at the top left
    t.colorSpace = THREE.SRGBColorSpace;
    t.userData.aspect = 1;
    return t;
  });
  // The logo plays as a looping video (muted, so it may autoplay).
  const video = document.createElement('video');
  Object.assign(video, { src: new URL(LOGO, BASE).href, muted: true, loop: true, playsInline: true, crossOrigin: 'anonymous' });
  const logo = new THREE.VideoTexture(video);
  logo.flipY = false;
  logo.colorSpace = THREE.SRGBColorSpace;
  logo.userData.aspect = 16 / 9;
  video.addEventListener('loadeddata', () => { logo.userData.ready = true; refresh(); });
  video.play().catch(() => {});
  const shows = [...pictures, logo];

  const screens = []; // { mat, show, until, burst }
  let rnd = 1;
  const random = () => ((rnd = (rnd * 16807) % 2147483647) - 1) / 2147483646;

  function material(seed, aspect = 1) {
    const mat = new THREE.ShaderMaterial({
      vertexShader, fragmentShader,
      uniforms: {
        uTex: { value: null }, uAspect: { value: 1 }, uScreen: { value: aspect }, uTime: { value: 0 },
        uSeed: { value: seed }, uBurst: { value: 0 }, uOn: { value: 1 }, uReady: { value: 0 },
        uTint: { value: new THREE.Color(TINTS[seed % TINTS.length]) },
      },
    });
    const s = { mat, show: 0, last: -10, next: HOLD[0] + (seed % 5) };
    show(s, seed % shows.length);
    screens.push(s);
    return mat;
  }
  function show(s, k) {
    s.show = k;
    const t = shows[k];
    s.mat.uniforms.uTex.value = t;
    s.mat.uniforms.uAspect.value = t.userData.aspect;
    s.mat.uniforms.uReady.value = t.userData.ready ? 1 : 0;
  }
  // A picture has arrived: show it where it is up.
  function refresh() {
    for (const s of screens) show(s, s.show);
    onChange();
  }

  return {
    material,
    // Moves the displays to time `t` (seconds). Still (no glitches, no changes) when not animated.
    tick(t, animated = true) {
      for (const s of screens) {
        const u = s.mat.uniforms;
        u.uTime.value = t;
        u.uOn.value = animated ? 1 : 0;
        if (!animated) { u.uBurst.value = 0; continue; }
        // a change of picture in the middle of a burst
        if (t >= s.next) {
          let k = Math.floor(random() * shows.length);
          if (k === s.show) k = (k + 1) % shows.length;
          show(s, k);
          s.last = s.next;
          s.next = t + HOLD[0] + random() * (HOLD[1] - HOLD[0]);
        }
        const near = Math.min(Math.abs(t - s.last), Math.abs(s.next - t));
        u.uBurst.value = Math.max(0, 1 - near / (BURST / 2));
      }
    },
    forget(mat) { const i = screens.findIndex((s) => s.mat === mat); if (i >= 0) screens.splice(i, 1); mat.dispose(); },
    dispose() {
      video.pause();
      video.removeAttribute('src');
      for (const t of shows) t.dispose();
      for (const s of screens) s.mat.dispose();
      screens.length = 0;
    },
  };
}
