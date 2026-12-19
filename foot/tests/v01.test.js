// Non-régression V0.1 : immobilisation, demande de ballon, rythme, situations,
// notation, ordres tactiles, sauvegarde V0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createSession, callForBall } from '../src/game/session.js';
import { StillnessMonitor } from '../src/diagnostics/stillness.js';
import { estimateRealDuration } from '../src/game/pacing.js';
import { LEVELS } from '../src/control/situations.js';
import { ordersAt } from '../src/control/orders.js';
import { CALL_MIN_SUCCESS } from '../src/control/call.js';

test('Immobilisation : aucun état incohérent (porteur fantôme, joueur jamais réévalué)', () => {
  for (const seed of [2, 11]) {
    const S = createSession({ opponent: 'hautepierre', seed, halfLength: 900, level: 'all', headless: true });
    const mon = new StillnessMonitor(S.match);
    S.match.runToEnd();
    const c = mon.summary();
    assert.equal(c.stale_ball || 0, 0, `graine ${seed} : ${JSON.stringify(c)}`);
    assert.equal(c.no_think || 0, 0, `graine ${seed} : ${JSON.stringify(c)}`);
    assert.equal(c.stale_wait || 0, 0, `graine ${seed} : ${JSON.stringify(c)}`);
    assert.ok((c.blocked || 0) <= 2, `graine ${seed} : ${JSON.stringify(c)}`);
  }
});

test('Demande de ballon : toujours évaluée par le porteur, jamais de passe dangereuse imposée', () => {
  const S = createSession({ opponent: 'sablecourt', seed: 5, halfLength: 900, level: 'off', headless: true });
  const { match } = S;
  let last = -1e9;
  match.addHook((m) => {
    if (m.phase === 'play' && m.time - last > 8 && m.possession === S.human.team.index && m.ball.owner && m.ball.owner !== S.human) {
      if (callForBall(S)) last = m.time;
    }
  });
  match.runToEnd();
  const log = match.events.log;
  const calls = log.filter((e) => e.type === 'call_for_ball' && e.player === S.human);
  const resp = log.filter((e) => e.type === 'call_response' && e.player === S.human);
  assert.ok(calls.length >= 10, `appels ${calls.length}`);
  assert.equal(resp.length, calls.length, 'chaque demande reçoit une réponse (acceptée, refusée ou sans suite)');
  for (const r of resp) {
    assert.ok(['accepted', 'refused', 'expired'].includes(r.status));
    if (r.status === 'accepted' && !r.ownChoice && r.pSuccess != null) assert.ok(r.pSuccess >= CALL_MIN_SUCCESS - 1e-9, `acceptée à ${r.pSuccess}`);
  }
  assert.ok(resp.some((r) => r.status === 'refused'), 'certaines demandes sont refusées');
  const results = log.filter((e) => e.type === 'call_result' && e.player === S.human);
  const acc = resp.filter((r) => r.status === 'accepted').length;
  assert.ok(results.length <= acc);
  const inter = results.filter((r) => r.result === 'intercepted').length;
  assert.ok(inter <= Math.max(1, acc * 0.35), `interceptions ${inter}/${acc}`);
});

test('Temps forts : un match de 2×45′ dure environ 3 à 6 minutes réelles', () => {
  const S = createSession({ opponent: 'corvelune', seed: 8, halfLength: 2700, level: 'key', headless: true });
  const r = estimateRealDuration(S.match, S.human, 0.05, { decisionSeconds: 4 });
  assert.ok(S.match.finished);
  assert.ok(r.real > 150 && r.real < 400, `durée réelle ${(r.real / 60).toFixed(1)} min`);
  assert.ok(r.hist.key + r.hist.player > 30, 'les actions du joueur sont ralenties');
});

test('Situations : pas de répétition rapprochée d’un même type, variété suffisante', () => {
  const S = createSession({ opponent: 'sablecourt', seed: 12, halfLength: 2700, level: 'key', headless: true });
  S.match.runToEnd();
  const h = S.director.history;
  const spm = S.match.halfLength / 45;
  const last = {};
  for (const x of h) {
    if (last[x.type] != null) assert.ok(x.time - last[x.type] >= LEVELS.key.typeGap * spm - 1e-6, `${x.type} répété trop tôt`);
    last[x.type] = x.time;
  }
  assert.ok(h.length >= 6 && h.length <= 40, `situations ${h.length}`);
  assert.ok(new Set(h.map((x) => x.type)).size >= 4);
  for (const x of h) assert.ok(x.label, 'chaque choix est nommé');
});

test('Notation : les choix instinctifs ne comptent pas dans le respect des décisions', () => {
  const S = createSession({ opponent: 'sablecourt', seed: 4, halfLength: 600, level: 'key', headless: true });
  const { match, director } = S;
  match.autoResolve = () => director.resolve(director.pending.defaultId, { auto: true });
  match.runToEnd();
  assert.ok(director.history.length > 0);
  assert.ok(director.history.every((x) => x.auto));
  assert.equal(S.evaluator.report().compliance.decisions, null);
  const r = S.evaluator.report().rating;
  assert.ok(r >= 3.5 && r <= 9, `note ${r}`);
});

test('Ordres tactiles : passe proposée au porteur, ordres limités hors ballon', () => {
  const S = createSession({ opponent: 'corvelune', seed: 9, halfLength: 600, level: 'off', headless: true });
  const { match, human } = S;
  let checked = 0, offChecked = 0;
  match.addHook((m) => {
    if (m.phase !== 'play') return;
    if (m.ball.owner === human && checked < 5) {
      const mate = human.team.active.find((q) => q !== human && !q.isGK && Math.hypot(q.pos.x - human.pos.x, q.pos.y - human.pos.y) < 25);
      if (!mate) return;
      const os = ordersAt(m, human, mate.pos);
      assert.ok(os.length >= 1 && os[0].id === 'pass');
      if (!os[0].disabled) assert.ok(os[0].option.pSuccess > 0 && os[0].option.pSuccess <= 1);
      checked++;
    } else if (m.ball.owner && m.ball.owner.team !== human.team && offChecked < 5) {
      const far = { x: human.pos.x + (human.team.dir > 0 ? 45 : -45), y: human.pos.y };
      if (Math.abs(Math.max(1, Math.min(104, far.x)) - human.pos.x) <= 30) return; // point ramené dans le terrain : pas « lointain »
      const os = ordersAt(m, human, far);
      assert.ok(os.every((o) => o.disabled), 'déplacement trop lointain refusé');
      offChecked++;
    }
  });
  match.runToEnd();
  assert.ok(checked > 0 && offChecked > 0);
});

test('Sauvegarde V0 conservée et jouable (foot/v0/)', () => {
  const base = new URL('../v0/', import.meta.url);
  for (const f of ['index.html', 'styles.css', 'src/ui/app.js', 'src/engine/match.js']) assert.ok(existsSync(new URL(f, base)), f);
});
