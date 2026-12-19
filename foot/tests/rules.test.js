import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../src/engine/match.js';
import { getClub } from '../src/data/teams.js';
import { isOffsidePosition, checkOutOfPlay } from '../src/engine/rules.js';
import { toWorld } from '../src/core/frame.js';

function freshMatch() {
  return new Match({ home: getClub('mirevent'), away: getClub('sablecourt'), seed: 5, halfLength: 300 });
}
const put = (p, dir, u, v) => { p.pos = toWorld(dir, { x: u, y: v }); };

test('Hors-jeu : position par rapport à l’avant-dernier défenseur et au ballon', () => {
  const m = freshMatch();
  const [H, A] = m.teams;
  const dir = H.dir;
  // Défense adverse : gardien à 1 m, tous les autres à 80 m (repère de l'attaquant).
  A.players.forEach((o, i) => put(o, dir, o.isGK ? 104 : 80, 10 + i * 4));
  const st = H.players.find((p) => p.slot.id === 'ST');
  m.ball.place(...Object.values(toWorld(dir, { x: 60, y: 34 })));
  put(st, dir, 85, 34);
  assert.equal(isOffsidePosition(m, st), true, 'devant l’avant-dernier défenseur');
  put(st, dir, 79, 34);
  assert.equal(isOffsidePosition(m, st), false, 'en retrait de la ligne');
  put(st, dir, 85, 34);
  m.ball.place(...Object.values(toWorld(dir, { x: 90, y: 34 })));
  assert.equal(isOffsidePosition(m, st), false, 'derrière le ballon');
  put(st, dir, 40, 34);
  assert.equal(isOffsidePosition(m, st), false, 'dans son camp');
});

test('Sorties : but, corner, sortie de but, touche', () => {
  const m = freshMatch();
  const [H, A] = m.teams;
  const b = m.ball;
  b.owner = null;
  // But dans la cage défendue par A (située en x = 105 si H attaque vers +x).
  const endX = H.dir > 0 ? 105.2 : -0.2;
  b.x = endX; b.y = 34; b.z = 0.5; b.lastTouch = H.players[9];
  assert.equal(checkOutOfPlay(m).type, 'goal');
  assert.equal(checkOutOfPlay(m).team, H);
  b.y = 20; b.lastTouch = A.players[3];
  assert.equal(checkOutOfPlay(m).type, 'corner');
  b.lastTouch = H.players[9];
  const gk = checkOutOfPlay(m);
  assert.equal(gk.type, 'goalkick');
  assert.equal(gk.team, A);
  b.x = 50; b.y = -0.3; b.lastTouch = A.players[2];
  const th = checkOutOfPlay(m);
  assert.equal(th.type, 'throw');
  assert.equal(th.team, H);
  b.y = 30;
  assert.equal(checkOutOfPlay(m), null);
});
