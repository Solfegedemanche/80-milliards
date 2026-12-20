// Tests V1.2.1 : l'affichage (2D tactique ou 2,5D) ne modifie jamais la
// simulation ; apparence des joueurs déterministe et sans écriture dans la
// sauvegarde ; caméra recommandée par exercice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/core/rng.js';
import { finalizeProfile, randomProfile } from '../src/career/player.js';
import { DrillRun, TEMPLATES } from '../src/career/drills.js';
import { loadCareer, memoryStorage, saveCareer } from '../src/career/save.js';

// --- Environnement de dessin factice (aucun navigateur nécessaire) ---------
globalThis.window = globalThis.window || { devicePixelRatio: 2 };
function fakeCtx() {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const base = {
    createLinearGradient: () => grad, createRadialGradient: () => grad,
    measureText: (s) => ({ width: String(s).length * 7 }),
    getTransform: () => ({ a: 1, d: 1 }),
  };
  return new Proxy(base, {
    get(t, k) { if (k in t) return t[k]; return noop; },
    set(t, k, v) { t[k] = v; return true; },
  });
}
function fakeCanvas(w = 750, h = 338) {
  return { width: 0, height: 0, getContext: () => fakeCtx(), getBoundingClientRect: () => ({ width: w, height: h, left: 0, top: 0 }) };
}

const { PitchView3D, CAMERAS } = await import('../src/ui/view3d.js');
const { PitchRenderer } = await import('../src/ui/renderer.js');
const { resolveLook, lookForPlayer } = await import('../src/ui/look.js');

const profileFor = (pos, seed = 5) => finalizeProfile(randomProfile(createRng(seed), pos));

/** Empreinte complète de l'état du moteur après chaque pas. */
function snap(m) {
  return JSON.stringify([m.time, m.ball.x, m.ball.y, m.ball.z, m.ball.owner?.id ?? null,
    m.teams.map((t) => t.players.map((p) => [p.id, p.pos.x, p.pos.y, p.facing ?? 0, p.vel?.x ?? 0, p.vel?.y ?? 0])), m.events.log.length]);
}

function play(templateId, pos, choiceIndex, renderers) {
  const run = new DrillRun({ templateId, profile: profileFor(pos), seed: 11 });
  const trace = [];
  let views = [];
  if (renderers) {
    const c = fakeCanvas();
    const overlay = { showLines: true, arrows: [], rings: [], zones: [], paths: [], tags: [], lanes: [], markers: [], ghosts: [] };
    const r2 = new PitchRenderer(c, { viewTeam: 0, highlightId: run.human.id });
    const r3 = new PitchView3D(c, { viewTeam: 0, highlightId: run.human.id, humanLook: resolveLook(run.profile) });
    r2.overlay = overlay; r3.overlay = overlay;
    r3.setFocus({ human: { u: run.human.pos.x, v: run.human.pos.y }, toward: { u: 105, v: 34 }, pts: [{ u: run.human.pos.x, v: run.human.pos.y }, { u: run.match.ball.x, v: run.match.ball.y }] });
    views = [r2, ...Object.keys(CAMERAS).map((cam) => { const r = new PitchView3D(c, { viewTeam: 0, highlightId: run.human.id }); r.overlay = overlay; r.setCamera(cam); return r; }), r3];
  }
  let n = 0;
  while (run.state !== 'done' && n++ < 700) {
    for (const r of views) { r.draw(run.match, 0.5); }
    if (run.state === 'decision') {
      const o = run.pending.options;
      // Prévisualisation comme dans l'interface : flèches dessinées, aucun effet moteur attendu.
      for (const r of views) { r.overlay.arrows = (o[choiceIndex % o.length].preview?.arrows || []); r.draw(run.match, 0.5); }
      run.choose(o[choiceIndex % o.length].id);
    } else run.step();
    trace.push(snap(run.match));
  }
  return { result: run.result, trace };
}

const CASES = [['finishing', 'ST'], ['stCross', 'ST'], ['duel', 'CB'], ['readPass', 'CB'], ['gk1v1', 'GK'], ['takeOn', 'LW']];

test('même graine et mêmes choix : résultat identique avec ou sans affichage 2D/2,5D', () => {
  for (const [tid, pos] of CASES) {
    assert.ok(TEMPLATES[tid], tid);
    for (const ci of [0, 1, 2]) {
      const a = play(tid, pos, ci, false);
      const b = play(tid, pos, ci, true);
      assert.ok(a.result && a.result.choice, `${tid} résultat`);
      assert.deepEqual(b.result, a.result, `${tid} option ${ci}`);
      assert.equal(b.trace.length, a.trace.length, `${tid} longueur`);
      assert.ok(a.trace.every((s, i) => s === b.trace[i]), `${tid} option ${ci} : état moteur divergent`);
    }
  }
});

test('apparence : déterministe, sans écriture dans le profil sauvegardé', () => {
  const p = profileFor('CM', 9);
  const before = JSON.stringify(p);
  const a = resolveLook(p), b = resolveLook(p);
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(p), before, 'le profil ne doit pas être modifié');
  for (const k of ['skin', 'hair', 'hairStyle', 'face', 'beard']) assert.ok(a[k] != null, k);
  assert.ok([0, 1, 2, 3].includes(a.ageStage));
  for (let i = 0; i < 200; i++) {
    const l = lookForPlayer({ name: `Joueur ${i} Æ-${i * 7919}` });
    assert.ok(l.skin && l.hair && l.hairStyle, `nom ${i}`);
  }
});

test('sauvegarde : un profil V1.2 se recharge sans perte après affichage', () => {
  const store = memoryStorage();
  const career = { id: 'c1', profile: profileFor('ST', 4), detection: { seed: 4 } };
  assert.ok(saveCareer('c1', career, store));
  const loaded = loadCareer('c1', store);
  assert.ok(loaded && loaded.career, 'chargement');
  const before = JSON.stringify(loaded.career.profile);
  resolveLook(loaded.career.profile);
  assert.equal(JSON.stringify(loaded.career.profile), before);
  assert.equal(loaded.career.profile.name, career.profile.name);
});
