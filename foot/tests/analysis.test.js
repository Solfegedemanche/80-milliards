import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../src/engine/match.js';
import { getClub } from '../src/data/teams.js';
import { shotXg, groundPassSuccess } from '../src/engine/analysis.js';
import { rollSpeedFor } from '../src/engine/physics.js';
import { toWorld } from '../src/core/frame.js';

const m = new Match({ home: getClub('mirevent'), away: getClub('corvelune'), seed: 2, halfLength: 300 });
const [H, A] = m.teams;
const dir = H.dir;
const shooter = H.players.find((p) => p.slot.id === 'ST');
const gk = A.gk;

test('xG : plus élevé près du but et dans l’axe', () => {
  const others = A.active.filter((o) => !o.isGK);
  others.forEach((o, i) => { o.pos = toWorld(dir, { x: 20, y: 5 + i }); }); // défenseurs hors du jeu
  gk.pos = toWorld(dir, { x: 104.3, y: 34 });
  const xg = (u, v) => shotXg(shooter, toWorld(dir, { x: u, y: v }), dir, A.active);
  assert.ok(xg(96, 34) > xg(88, 34), 'plus près → plus dangereux');
  assert.ok(xg(88, 34) > xg(78, 34));
  assert.ok(xg(94, 34) > xg(100, 10), 'angle fermé → moins dangereux');
  assert.ok(xg(94, 34) > 0.15 && xg(94, 34) < 0.6);
  assert.ok(xg(70, 34) < 0.06);
});

test('xG : un défenseur dans l’axe de tir réduit la probabilité', () => {
  const from = toWorld(dir, { x: 88, y: 34 });
  const free = shotXg(shooter, from, dir, [gk]);
  const blocker = A.active.find((o) => !o.isGK);
  blocker.pos = toWorld(dir, { x: 91, y: 34 });
  const blocked = shotXg(shooter, from, dir, [gk, blocker]);
  assert.ok(blocked < free * 0.8);
});

test('Passe au sol : un adversaire sur la trajectoire la rend risquée', () => {
  const from = toWorld(dir, { x: 40, y: 20 }), to = toWorld(dir, { x: 60, y: 20 });
  const v0 = rollSpeedFor(20, 6);
  const opp = A.active.find((o) => !o.isGK);
  opp.pos = toWorld(dir, { x: 80, y: 60 });
  const clear = groundPassSuccess(from, to, v0, [opp]);
  opp.pos = toWorld(dir, { x: 50, y: 21 });
  const cut = groundPassSuccess(from, to, v0, [opp]);
  assert.ok(clear > 0.9, `passe libre ${clear}`);
  assert.ok(cut < 0.4, `passe coupée ${cut}`);
});
