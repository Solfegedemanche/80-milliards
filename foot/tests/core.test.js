import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng, hashSeed } from '../src/core/rng.js';
import { segmentDistance, angleDiff, norm } from '../src/core/vec.js';
import { toTeam, toWorld, uOf, vOf } from '../src/core/frame.js';

test('RNG : même graine → même suite, graines différentes → suites différentes', () => {
  const a = createRng(42), b = createRng(42), c = createRng(43);
  const sa = Array.from({ length: 50 }, () => a.next());
  const sb = Array.from({ length: 50 }, () => b.next());
  const sc = Array.from({ length: 50 }, () => c.next());
  assert.deepEqual(sa, sb);
  assert.notDeepEqual(sa, sc);
  assert.ok(sa.every((x) => x >= 0 && x < 1));
  assert.equal(hashSeed('abc'), hashSeed('abc'));
});

test('RNG : gauss centrée réduite (ordre de grandeur)', () => {
  const r = createRng(7);
  let s = 0, s2 = 0;
  const n = 20000;
  for (let i = 0; i < n; i++) { const g = r.gauss(0, 1); s += g; s2 += g * g; }
  assert.ok(Math.abs(s / n) < 0.03);
  assert.ok(Math.abs(s2 / n - 1) < 0.05);
});

test('Vecteurs : distance à un segment et angles', () => {
  const r = segmentDistance({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 });
  assert.equal(r.d, 3);
  assert.equal(r.t, 0.5);
  const r2 = segmentDistance({ x: -4, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 });
  assert.equal(r2.d, 5);
  assert.ok(Math.abs(angleDiff(Math.PI - 0.1, -Math.PI + 0.1) + 0.2) < 1e-9 || Math.abs(angleDiff(Math.PI - 0.1, -Math.PI + 0.1) - 0.2) < 1e-9);
  const n = norm({ x: 3, y: 4 });
  assert.ok(Math.abs(Math.hypot(n.x, n.y) - 1) < 1e-12);
});

test('Repère d’équipe : symétrie centrale involutive', () => {
  const p = { x: 12.5, y: 7 };
  for (const dir of [1, -1]) {
    const t = toTeam(dir, p);
    assert.deepEqual(toWorld(dir, t), p);
    assert.equal(uOf(dir, p.x), t.x);
    assert.equal(vOf(dir, p.y), t.y);
  }
  assert.deepEqual(toTeam(-1, { x: 0, y: 0 }), { x: 105, y: 68 });
});
