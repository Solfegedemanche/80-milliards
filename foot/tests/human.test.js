import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession, callForBall } from '../src/game/session.js';
import { uOf } from '../src/core/frame.js';

test('Le latéral gauche est piloté par le contrôleur humain et reçoit les consignes', () => {
  const S = createSession({ opponent: 'sablecourt', seed: 3, halfLength: 120, headless: true });
  assert.equal(S.human.slot.id, 'LB');
  assert.equal(S.human.controller.kind, 'human');
  assert.equal(S.human.mentality, S.coach.mentality);
  assert.ok(S.rival, 'vis-à-vis identifié');
  const others = S.match.teams.flatMap((t) => t.players).filter((p) => p !== S.human);
  assert.ok(others.every((p) => p.controller.kind === 'ai'));
});

test('Situations interactives générées par le moteur et résolues (mode automatique)', () => {
  const S = createSession({ opponent: 'sablecourt', seed: 4, halfLength: 600, level: 'all', headless: true });
  S.match.runToEnd();
  assert.equal(S.match.finished, true);
  const h = S.director.history;
  assert.ok(h.length >= 5, `situations : ${h.length}`);
  const types = new Set(h.map((x) => x.type));
  assert.ok(types.size >= 3, [...types].join(','));
  // Chaque choix est tracé dans le journal d'événements…
  const choices = S.match.events.log.filter((e) => e.type === 'situation_choice' && !e.silent);
  assert.equal(choices.length, h.length);
  // … et la plupart reçoivent une issue issue du moteur.
  assert.ok(h.filter((x) => x.outcome).length >= h.length * 0.7);
});

test('Une décision change réellement le comportement (dédoubler vs rester en soutien)', () => {
  // Même match, on force la réponse aux seules situations de dédoublement et on
  // mesure la position du latéral 3 s après chaque choix.
  // V1.2 : plusieurs graines (un seul match donnait trop peu d'échantillons).
  const avgAdvance = (choice) => {
    let sum = 0, n = 0;
    for (const seed of [10, 11, 12]) { const r = advanceOnce(choice, seed); sum += r.sum; n += r.n; }
    return { avg: n ? sum / n : 0, n };
  };
  const advanceOnce = (choice, seed) => {
    const S = createSession({ opponent: 'corvelune', seed, halfLength: 1500, level: 'all', headless: true });
    const { match, director, human } = S;
    const marks = [];
    match.autoResolve = () => {
      const sit = director.pending;
      const forced = sit.type === 'OVERLAP' && sit.options.find((x) => x.id === choice);
      director.resolve(forced ? choice : sit.defaultId);
      if (forced) marks.push({ at: match.time + 3, u0: uOf(human.team.dir, human.pos.x) });
    };
    let sum = 0, n = 0;
    match.addHook((m) => {
      for (const k of marks) if (!k.done && m.time >= k.at) { k.done = true; sum += uOf(human.team.dir, human.pos.x) - k.u0; n++; }
    });
    match.runToEnd();
    return { sum, n };
  };
  const ov = avgAdvance('overlap'), su = avgAdvance('support');
  assert.ok(ov.n >= 2 && su.n >= 2, `échantillons ${ov.n} ${su.n}`);
  assert.ok(ov.avg > su.avg + 4, `progression dédoublement ${ov.avg.toFixed(1)} m vs soutien ${su.avg.toFixed(1)} m`);
});

test('Demander le ballon : appel enregistré quand l’équipe a le ballon', () => {
  const S = createSession({ opponent: 'corvelune', seed: 9, halfLength: 300, level: 'off', headless: true });
  const { match, human } = S;
  let done = false;
  match.addHook((m) => {
    if (!done && m.phase === 'play' && m.ball.owner && m.ball.owner.team === human.team && m.ball.owner !== human) done = callForBall(S);
  });
  for (let i = 0; i < 4000 && !done; i++) match.step();
  assert.ok(done);
  assert.equal(human.intent.kind, 'call');
  assert.equal(match.callForBall.player, human);
});

test('Note individuelle dans [1, 10] et sensible au respect des consignes', () => {
  const run = (mentality) => {
    const S = createSession({ opponent: 'sablecourt', seed: 6, halfLength: 600, level: 'off', headless: true });
    if (mentality) S.human.mentality = mentality;
    S.match.runToEnd();
    return S.evaluator.report();
  };
  const ok = run(null);          // posture du coach (prudent face au jeu sur les ailes)
  const ko = run('offensif');    // contraire aux consignes
  for (const r of [ok, ko]) {
    assert.ok(r.rating >= 1 && r.rating <= 10);
    for (const v of Object.values(r.subscores)) assert.ok(v >= 1 && v <= 10);
  }
  assert.equal(ok.compliance.posture, 100);
  assert.equal(ko.compliance.posture, 0);
  assert.ok(ok.subscores.consignes > ko.subscores.consignes + 2);
});

test('Évaluation : un tacle réussi et une expulsion font bouger la note', () => {
  const S = createSession({ opponent: 'sablecourt', seed: 7, halfLength: 600, level: 'off', headless: true });
  const { match, human, evaluator } = S;
  for (let i = 0; i < 6000; i++) match.step();
  const before = evaluator.rating;
  match.events.emit({ type: 'tackle', t: match.clock(), player: human, carrier: S.rival, won: true });
  const plus = evaluator.pts.defense;
  match.events.emit({ type: 'card', t: match.clock(), player: human, color: 'red' });
  assert.ok(plus > 0 || evaluator.highlights.some((h) => h.text === 'Tacle réussi'));
  assert.ok(evaluator.rating < before - 1, `${evaluator.rating} vs ${before}`);
});
