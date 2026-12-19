import test from 'node:test';
import assert from 'node:assert/strict';
import { rollStep, rollDistance, rollTimeTo, rollSpeedFor, rollSpeedAt, rollMaxDistance, loftFor, stepBall } from '../src/engine/physics.js';
import { Ball } from '../src/engine/entities.js';
import { PHYS } from '../src/core/constants.js';

const close = (a, b, eps, msg) => assert.ok(Math.abs(a - b) < eps, `${msg ?? ''} ${a} ≠ ${b}`);

test('Roulement : l’intégration pas à pas suit la solution analytique', () => {
  let v = 18, d = 0;
  for (let i = 0; i < 40; i++) { const r = rollStep(v, 0.05); v = r.v; d += r.d; }
  close(d, rollDistance(18, 2), 1e-9, 'distance');
  close(v, rollSpeedAt(18, d), 1e-6, 'vitesse');
});

test('Roulement : fonctions inverses cohérentes', () => {
  const v0 = rollSpeedFor(25, 6);
  close(rollSpeedAt(v0, 25), 6, 1e-4, 'vitesse d’arrivée');
  const t = rollTimeTo(v0, 25);
  close(rollDistance(v0, t), 25, 1e-6, 'temps de parcours');
  assert.equal(rollTimeTo(5, rollMaxDistance(5) + 1), Infinity);
  // Un ballon finit toujours par s'arrêter.
  assert.ok(rollMaxDistance(30) < 120);
});

test('Ballon aérien : retombe à la distance prévue', () => {
  const { vh, vz } = loftFor(30, 2);
  const b = new Ball();
  b.place(10, 34);
  b.vx = vh; b.vy = 0; b.vz = vz; b.z = 0.01;
  let landedX = null;
  for (let i = 0; i < 200 && landedX === null; i++) {
    const wasAir = b.z > 0.02;
    stepBall(b, 0.01);
    if (wasAir && b.z <= 0.02) landedX = b.x;
  }
  assert.ok(landedX !== null, 'le ballon retombe');
  close(landedX - 10, 30, 0.8, 'point de chute');
  assert.ok(PHYS.bounce < 1);
});
