import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../src/engine/match.js';
import { getClub } from '../src/data/teams.js';
import { PITCH } from '../src/core/constants.js';

function play(seed, opp = 'sablecourt', halfLength = 600) {
  const m = new Match({ home: getClub('mirevent'), away: getClub(opp), seed, halfLength });
  let bad = null;
  m.addHook((mm) => {
    if (bad) return;
    const b = mm.ball;
    if (![b.x, b.y, b.z].every(Number.isFinite)) bad = `ballon NaN à t=${mm.time}`;
    for (const t of mm.teams) for (const p of t.players) {
      if (!Number.isFinite(p.pos.x) || !Number.isFinite(p.pos.y)) bad = `${p.name} NaN`;
      else if (p.pos.x < -6 || p.pos.x > PITCH.L + 6 || p.pos.y < -6 || p.pos.y > PITCH.W + 6) bad = `${p.name} hors limites (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)})`;
    }
  });
  m.runToEnd();
  return { m, bad };
}

test('Un match complet se termine, sans NaN ni joueur hors limites', () => {
  const { m, bad } = play(11);
  assert.equal(bad, null);
  assert.equal(m.finished, true);
  assert.equal(m.half, 2);
  assert.ok(m.clock() >= 90);
});

test('Statistiques plausibles (2 × 10 min simulées)', () => {
  const { m } = play(12, 'corvelune');
  const [a, b] = m.stats.team;
  const passes = a.passes + b.passes, ok = a.passesOk + b.passesOk;
  assert.ok(passes > 150, `passes ${passes}`);
  const rate = ok / passes;
  assert.ok(rate > 0.65 && rate < 0.95, `réussite ${rate}`);
  assert.ok(a.shots + b.shots >= 2, 'des tirs');
  assert.ok(a.goals + b.goals <= 12, 'score raisonnable');
  const poss = m.stats.possessionPct(0) + m.stats.possessionPct(1);
  assert.ok(Math.abs(poss - 100) <= 1);
  // Les buts du journal correspondent au score.
  const goals = m.events.log.filter((e) => e.type === 'goal');
  assert.equal(goals.length, a.goals + b.goals);
});

test('Déterminisme : même graine → même match ; autre graine → match différent', () => {
  const sig = (m) => m.events.log.filter((e) => ['pass', 'shot', 'goal', 'tackle'].includes(e.type)).map((e) => `${e.type}:${e.player?.id}:${e.t.toFixed(3)}`).join('|');
  const a = play(21, 'hautepierre', 240).m, b = play(21, 'hautepierre', 240).m, c = play(22, 'hautepierre', 240).m;
  assert.equal(sig(a), sig(b));
  assert.deepEqual(a.score, b.score);
  assert.notEqual(sig(a), sig(c));
});

test('Pas de résultat prédéterminé : le déroulé varie selon la graine', () => {
  const seen = new Set();
  for (let s = 30; s < 35; s++) {
    const { m } = play(s, 'sablecourt', 300);
    const [a, b] = m.stats.team;
    seen.add(`${m.score.join('-')}|${a.shots}-${b.shots}|${m.stats.possessionPct(0)}`);
  }
  assert.equal(seen.size, 5, [...seen].join(' '));
});
