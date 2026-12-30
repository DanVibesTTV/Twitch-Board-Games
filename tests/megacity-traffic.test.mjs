import test from 'node:test';
import assert from 'node:assert/strict';
import { createTraffic, roadGraph, CAR_LEN } from '../games/megacity/city/traffic.js';

test('every junction can be left (no lane leads nowhere)', () => {
  const { nodes, lanes } = roadGraph();
  assert.ok(lanes.length > 10);
  for (const n of nodes) if (!n.gone) assert.ok(n.out.length > 0 && n.in.length > 0);
});

test('cars go round on both streets that join the same two junctions, and through the tunnel', () => {
  const t = createTraffic({ count: 8, seed: 3 });
  const seen = new Set();
  let hidden = 0;
  for (let i = 0; i < 600 * 20; i++) { t.step(1 / 20); for (const c of t.cars) { seen.add(c.lane); hidden += c.hidden; } }
  assert.equal(seen.size, t.graph.lanes.length, 'every lane is driven');
  assert.ok(hidden > 0);
});

// The distance between two cars as they stand (oriented boxes); below 0 they touch.
const gap = (a, b) => {
  const axes = [a, b].map((c) => [[Math.sin(c.heading), Math.cos(c.heading)], [Math.cos(c.heading), -Math.sin(c.heading)]]);
  const reach = ([l, w], x, z) => Math.abs(l[0] * x + l[1] * z) * CAR_LEN / 2 + Math.abs(w[0] * x + w[1] * z) * 0.04;
  return Math.max(...axes.flat().map(([x, z]) => Math.abs((a.x - b.x) * x + (a.z - b.z) * z) - reach(axes[0], x, z) - reach(axes[1], x, z)));
};

for (const count of [3, 6, 12]) {
  test(`${count} cars drive ten minutes without touching or jamming`, () => {
    const t = createTraffic({ count, seed: count * 13 });
    assert.equal(t.cars.length, count);
    const moved = t.cars.map(() => 0);
    let closest = Infinity;
    const last = t.cars.map((c) => [c.x, c.z]);
    let stuckFor = t.cars.map(() => 0), worstStuck = 0;
    for (let i = 0; i < 600 * 20; i++) {
      t.step(1 / 20);
      t.cars.forEach((c, k) => {
        const d = Math.hypot(c.x - last[k][0], c.z - last[k][1]);
        if (!c.hidden) moved[k] += d;
        stuckFor[k] = d < 1e-5 && !c.hidden ? stuckFor[k] + 1 / 20 : 0;
        worstStuck = Math.max(worstStuck, stuckFor[k]);
        last[k] = [c.x, c.z];
      });
      for (let a = 0; a < t.cars.length; a++) for (let b = a + 1; b < t.cars.length; b++) {
        if (!t.cars[a].hidden && !t.cars[b].hidden) closest = Math.min(closest, gap(t.cars[a], t.cars[b]));
      }
    }
    assert.ok(closest > 0, `closest ${closest.toFixed(3)}`);
    assert.ok(worstStuck < 30, `a car waited ${worstStuck.toFixed(1)} s`);
    for (const m of moved) assert.ok(m > 20, `a car only drove ${m.toFixed(1)}`);
  });
}
