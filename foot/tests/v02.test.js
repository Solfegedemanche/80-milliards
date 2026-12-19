// Non-régression V0.2 : mise en scène des décisions (lecture différée,
// ralentissement progressif, revoir, exécution au ralenti).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createSession } from '../src/game/session.js';
import { Presenter, presentMatch } from '../src/game/presenter.js';
import { STAGING } from '../src/game/pacing.js';

const signature = (S) => ({
  score: S.match.score.join('-'),
  events: S.match.events.log.length,
  decisions: S.director.history.map((h) => `${h.type}@${h.time.toFixed(2)}:${h.choice}`).join('|'),
  pos: S.match.teams.flatMap((t) => t.players).map((p) => `${p.pos.x.toFixed(4)},${p.pos.y.toFixed(4)}`).join(';'),
});

test('La mise en scène ne modifie pas la simulation (mêmes décisions, même match)', () => {
  const mk = () => createSession({ opponent: 'corvelune', seed: 21, halfLength: 600, level: 'key', headless: true });
  const A = mk();
  A.match.runToEnd();
  const B = mk();
  presentMatch(B.match, B.human, B.director, { replay: true });
  assert.ok(B.match.finished);
  assert.deepEqual(signature(B), signature(A));
  assert.ok(A.director.history.length > 0);
});

test('Chaque décision est abordée au ralenti, après une décélération progressive', () => {
  const S = createSession({ opponent: 'sablecourt', seed: 3, halfLength: 900, level: 'key', headless: true });
  const r = presentMatch(S.match, S.human, S.director);
  assert.ok(r.decisions >= 3, `décisions ${r.decisions}`);
  for (const v of r.atPrompt) assert.ok(v <= STAGING.nearSpeed * 1.1, `vitesse à la décision ${v}`);
  // Dans la seconde et demie (réelle) qui précède, on ne dépasse pas ≈ ×4 :
  // la construction de l'action est visible.
  for (const v of r.speedsBefore) assert.ok(v <= 4.5, `vitesse avant la décision ${v}`);
  // Exécution du choix au ralenti puis ré-accélération.
  assert.ok((r.hist.after || 0) > r.decisions * 0.8, 'exécution montrée au ralenti');
  assert.ok((r.hist.calm || 0) > 0, 'le jeu ré-accélère loin du joueur');
});

test('Revoir : rejoue les secondes précédentes sans toucher à l’état du match', () => {
  const S = createSession({ opponent: 'hautepierre', seed: 5, halfLength: 600, level: 'key', headless: true });
  const { match } = S;
  const pr = new Presenter(match, S.human, { director: S.director });
  let guard = 0;
  while (!pr.atDecision && guard++ < 200000) {
    if (match.phase === 'halftime' && pr.caughtUp) { match.startSecondHalf(); pr.record(); }
    pr.advance(1 / 60);
  }
  assert.ok(pr.atDecision, 'une décision est atteinte');
  const snap = () => JSON.stringify({ t: match.time, b: [match.ball.x, match.ball.y], p: match.teams.flatMap((t) => t.players).map((p) => [p.pos.x, p.pos.y, p.facing]), paused: match.paused, frames: pr.frames.length });
  const before = snap();
  const shownBefore = pr.t;
  assert.ok(pr.startReplay(5, 1));
  const seen = [];
  while (pr.replay) { pr.advance(1 / 30); seen.push(pr.shownTime); pr.view(); }
  assert.equal(snap(), before, 'état du moteur inchangé');
  assert.equal(pr.t, shownBefore);
  assert.ok(seen[0] < shownBefore - 3.5 && seen.at(-1) >= shownBefore - 1e-6, 'les secondes précédentes sont rejouées');
  assert.ok(pr.atDecision, 'retour sur la décision');
});

test('Temps forts : durée réelle raisonnable pour 2×45′ (décisions comprises)', () => {
  const S = createSession({ opponent: 'corvelune', seed: 8, halfLength: 2700, level: 'key', headless: true });
  const r = presentMatch(S.match, S.human, S.director, { decisionSeconds: 4 });
  assert.ok(r.real > 200 && r.real < 450, `durée réelle ${(r.real / 60).toFixed(1)} min`);
});

test('Modes manuels : la vitesse choisie est plafonnée seulement autour des décisions', () => {
  const S = createSession({ opponent: 'sablecourt', seed: 4, halfLength: 600, level: 'key', headless: true });
  const r = presentMatch(S.match, S.human, S.director, { base: 8 });
  assert.ok(r.decisions > 0);
  for (const v of r.atPrompt) assert.ok(v <= STAGING.nearSpeed * 1.1);
  assert.ok((r.hist.manual || 0) > (r.hist.approach || 0), 'le reste du match garde la vitesse choisie');
});

test('Sauvegarde V0.1 conservée et jouable (foot/v01/)', () => {
  const base = new URL('../v01/', import.meta.url);
  for (const f of ['index.html', 'styles.css', 'src/ui/app.js', 'src/game/pacing.js', 'src/control/orders.js']) assert.ok(existsSync(new URL(f, base)), f);
});
