// Glyph Hunt grid generator. Pure and seeded: the same RNG state gives the same grid on every
// phone (WiFi lockstep), so it only ever draws from `rng`.
//
//   makeGrid({ words, pool, size, dirs, count, rng }) → { size, cells: 'ABC…' (row by row), words: [{ text, letters, cells: [i…], dir }] }
//
// - words/pool: [{ text, letters }] — `words` are the candidates for this grid, `pool` the whole
//   theme (words not chosen must not appear by chance either).
// - Longest words go in first; words may cross only on the same letter.
// - Two chosen words never hide inside each other (CAKE / CUPCAKE): one of them is left out.
// - After filling the empty cells with random letters, every line is read in all 8 directions and
//   filler letters are re-rolled while they spell a profanity, a theme word that isn't on the
//   list, or a listed word a second time — otherwise a viewer would find a word that "doesn't count".

import { findProfanity } from '../../core/words/index.js';

export const DIRS = {
  E: [0, 1], S: [1, 0], SE: [1, 1], NE: [-1, 1],
  W: [0, -1], N: [-1, 0], NW: [-1, -1], SW: [1, -1],
};
export const DIFFICULTY_DIRS = {
  easy: ['E', 'S'],
  normal: ['E', 'S', 'SE', 'NE'],
  hard: ['E', 'S', 'SE', 'NE', 'W', 'N', 'NW', 'SW'],
};

// English letter frequencies (per mille), fewer Q/X/Z/J so the filler looks like words.
const FREQ = { A: 82, B: 15, C: 28, D: 43, E: 127, F: 22, G: 20, H: 61, I: 70, J: 2, K: 8, L: 40, M: 24, N: 67, O: 75, P: 19, Q: 1, R: 60, S: 63, T: 91, U: 28, V: 10, W: 24, X: 2, Y: 20, Z: 1 };
const BAG = Object.entries(FREQ).flatMap(([l, n]) => Array(n).fill(l)).join('');

const reverse = (s) => [...s].reverse().join('');

// Every straight line through the grid (rows, columns, both diagonals) as cell indices.
function lines(size) {
  const out = [];
  for (let r = 0; r < size; r++) out.push(Array.from({ length: size }, (_, c) => r * size + c));
  for (let c = 0; c < size; c++) out.push(Array.from({ length: size }, (_, r) => r * size + c));
  for (let k = -(size - 1); k < size; k++) {
    const d1 = []; const d2 = [];
    for (let r = 0; r < size; r++) {
      const c1 = r + k; const c2 = size - 1 - r + k;
      if (c1 >= 0 && c1 < size) d1.push(r * size + c1);
      if (c2 >= 0 && c2 < size) d2.push(r * size + c2);
    }
    if (d1.length >= 3) out.push(d1);
    if (d2.length >= 3) out.push(d2);
  }
  return out;
}
const LINES = new Map();
const linesOf = (size) => (LINES.has(size) ? LINES.get(size) : LINES.set(size, lines(size)).get(size));

// Every place `letters` appears in the grid, forwards or backwards: [[cell…], …].
export function occurrences(grid, size, letters) {
  const found = [];
  for (const line of linesOf(size)) {
    const s = line.map((i) => grid[i]).join('');
    for (const word of letters.length > 1 && reverse(letters) !== letters ? [letters, reverse(letters)] : [letters]) {
      for (let at = s.indexOf(word); at !== -1; at = s.indexOf(word, at + 1)) {
        const cells = line.slice(at, at + word.length);
        found.push(word === letters ? cells : [...cells].reverse());
      }
    }
  }
  return found;
}

// Picks up to `count` words that fit, none hiding inside another (forwards or backwards).
function choose(words, count, size, rng) {
  const shuffled = [...words];
  for (let i = shuffled.length - 1; i > 0; i--) { const j = rng.int(0, i); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
  const chosen = [];
  for (const w of shuffled) {
    if (chosen.length >= count) break;
    if (w.letters.length > size) continue;
    const clash = chosen.some((c) => c.letters.includes(w.letters) || w.letters.includes(c.letters)
      || c.letters.includes(reverse(w.letters)) || w.letters.includes(reverse(c.letters)));
    if (!clash) chosen.push(w);
  }
  return chosen;
}

function place(grid, size, word, dirs, rng) {
  const L = word.letters.length;
  for (let attempt = 0; attempt < 250; attempt++) {
    const [dr, dc] = DIRS[rng.pick(dirs)];
    const r0 = rng.int(0, size - 1); const c0 = rng.int(0, size - 1);
    const r1 = r0 + dr * (L - 1); const c1 = c0 + dc * (L - 1);
    if (r1 < 0 || r1 >= size || c1 < 0 || c1 >= size) continue;
    const cells = Array.from({ length: L }, (_, k) => (r0 + dr * k) * size + (c0 + dc * k));
    if (cells.some((i, k) => grid[i] && grid[i] !== word.letters[k])) continue;
    // Don't let a word run fully on top of another one (it would add no new letters).
    if (cells.every((i) => grid[i])) continue;
    cells.forEach((i, k) => { grid[i] = word.letters[k]; });
    return cells;
  }
  return null;
}

export function makeGrid({ words, pool = words, size = 12, dirs = DIFFICULTY_DIRS.normal, count = 12, rng }) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const chosen = choose(words, count, size, rng).sort((a, b) => b.letters.length - a.letters.length);
    const grid = new Array(size * size).fill('');
    const placed = [];
    for (const w of chosen) {
      const cells = place(grid, size, w, dirs, rng);
      if (cells) placed.push({ text: w.text, letters: w.letters, cells });
    }
    if (placed.length < Math.min(count, chosen.length, 6)) continue;
    const fixed = new Set(placed.flatMap((p) => p.cells));
    for (let i = 0; i < grid.length; i++) if (!grid[i]) grid[i] = BAG[Math.floor(rng.next() * BAG.length)];
    if (!clean(grid, size, placed, pool, fixed, rng)) continue;
    // Direction of each word, for the renderer and tests.
    for (const p of placed) {
      const [a, b] = p.cells;
      const dr = Math.sign(Math.floor(b / size) - Math.floor(a / size)); const dc = Math.sign((b % size) - (a % size));
      p.dir = Object.entries(DIRS).find(([, [r, c]]) => r === dr && c === dc)[0];
    }
    return { size, cells: grid.join(''), words: placed };
  }
  throw new Error('Glyph Hunt: could not build a grid from these words');
}

// Re-rolls filler cells until no unwanted word shows up. False if a problem sits only on placed
// letters (two words crossing that spell a third one) — then the whole grid is built again.
function clean(grid, size, placed, pool, fixed, rng) {
  const listed = new Set(placed.map((p) => p.letters));
  const unlisted = pool.filter((w) => !listed.has(w.letters)).map((w) => w.letters);
  const reroll = (cells) => {
    const free = cells.filter((i) => !fixed.has(i));
    if (!free.length) return false;
    const i = free[Math.floor(rng.next() * free.length)];
    grid[i] = BAG[Math.floor(rng.next() * BAG.length)];
    return true;
  };
  for (let pass = 0; pass < 400; pass++) {
    let bad = null;
    // profanity in letters chance made (a placed word alone may contain e.g. ASS in GRASS)
    for (const line of linesOf(size)) {
      for (const cells of [line, [...line].reverse()]) {
        const s = cells.map((i) => grid[i]).join('');
        const w = findProfanity(s);
        if (!w) continue;
        for (let at = s.indexOf(w); at !== -1 && !bad; at = s.indexOf(w, at + 1)) {
          const hit = cells.slice(at, at + w.length);
          if (hit.some((i) => !fixed.has(i))) bad = hit;
        }
        if (bad) break;
      }
      if (bad) break;
    }
    // a theme word that isn't on this grid's list
    if (!bad) for (const letters of unlisted) { const hit = occurrences(grid, size, letters)[0]; if (hit) { bad = hit; break; } }
    // a listed word a second time
    if (!bad) {
      for (const p of placed) {
        const hit = occurrences(grid, size, p.letters).find((cells) => cells.join() !== p.cells.join());
        if (hit) { bad = hit; break; }
      }
    }
    if (!bad) return true;
    if (!reroll(bad)) return false;
  }
  return false;
}
