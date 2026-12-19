// Tests V1 : postes (gardien, défenseur, milieu, attaquant), création,
// ateliers et lecture contrefactuelle, détection jouée / simulée,
// recrutement, sauvegarde et reprise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createSession } from '../src/game/session.js';
import { getClub } from '../src/data/teams.js';
import { createRng } from '../src/core/rng.js';
import { FAMILY } from '../src/control/situations.js';
import {
  APT_RANGE, aptitudeBalance, buildAttributes, defaultProfile, finalizeProfile, randomProfile, stepAptitude, validateProfile, withPosition,
} from '../src/career/player.js';
import { DrillRun, PROGRAM, evaluateOptions, readingScore } from '../src/career/drills.js';
import {
  createDetection, detectionMatchConfig, findDrillSeed, matchSummary, recordMatch, recordTactic, recordTech, simulateRest, tacticRep,
} from '../src/career/detection.js';
import { computeOffers, scoutReport } from '../src/career/recruitment.js';
import { ACADEMIES } from '../src/career/academies.js';
import { closeDetection, confirmProfile, newCareer, signOffer } from '../src/career/career.js';
import { SAVE_KEY, loadGame, memoryStorage, saveGame } from '../src/career/save.js';
import { STORIES } from '../src/stories/index.js';

const profileFor = (pos, seed = 3) => finalizeProfile(randomProfile(createRng(seed), pos));

// ------------------------------------------------------------------ postes
function roleMatch(slot, seed, formation) {
  const homeClub = formation ? { ...getClub('mirevent'), formation } : getClub('mirevent');
  const s = createSession({ seed, halfLength: 600, level: 'key', headless: true, slot, homeClub });
  s.match.runToEnd();
  return { s, rep: s.evaluator.report(), types: s.director.history.map((h) => h.type) };
}

const ROLE_CASES = [
  { name: 'gardien', slot: 'GK', family: 'GK', types: ['GK_ONE_V_ONE', 'GK_CROSS', 'GK_SWEEP', 'ON_BALL', 'GK_BACKPASS', 'GK_SHOT_READY'], axes: ['arrets', 'surface', 'placement', 'relance'] },
  { name: 'défenseur central', slot: 'LCB', family: 'CB', types: ['CB_DUEL', 'CB_STEP', 'CB_COVER', 'CB_BOX', 'CB_LINE', 'ON_BALL', 'RECOVERY', 'RECEIVE', 'AERIAL_DUEL', 'READ_PASS'], axes: ['duels', 'lecture', 'placement', 'relance'] },
  { name: 'milieu défensif', slot: 'DM', family: 'DM', types: ['MID_SCREEN', 'MID_PRESS', 'MID_DROP', 'MID_SUPPORT', 'ON_BALL', 'RECOVERY', 'RECEIVE', 'TRACK_RUNNER', 'AERIAL_DUEL', 'READ_PASS'], axes: ['recup', 'distribution', 'placement', 'consignes'] },
  { name: 'milieu relayeur', slot: 'LCM', family: 'CM', types: ['MID_SCREEN', 'MID_PRESS', 'MID_SUPPORT', 'MID_LATE_RUN', 'ON_BALL', 'RECOVERY', 'RECEIVE', 'DECOY', 'TRACK_RUNNER', 'PRESS_LANE', 'READ_PASS'], axes: ['recup', 'distribution', 'projection', 'placement'] },
  { name: 'attaquant', slot: 'ST', family: 'ST', types: ['ST_RUN', 'ST_CROSS', 'ST_PRESS', 'ON_BALL', 'RECOVERY', 'RECEIVE', 'DECOY', 'TRACK_RUNNER', 'PRESS_LANE'], axes: ['finition', 'appels', 'appui', 'pressing'] },
];

for (const c of ROLE_CASES) {
  test(`Poste ${c.name} : situations propres au poste, évaluation dédiée`, () => {
    let total = 0;
    const seen = new Set();
    for (const seed of [1, 2]) {
      const { s, rep, types } = roleMatch(c.slot, seed);
      assert.equal(s.family, c.family);
      assert.equal(rep.family, c.family);
      assert.deepEqual(rep.axes.map((a) => a.key), c.axes);
      assert.ok(rep.rating >= 1 && rep.rating <= 10, `note ${rep.rating}`);
      for (const a of rep.axes) assert.ok(a.value >= 1 && a.value <= 10, `${a.key} ${a.value}`);
      total += types.length;
      types.forEach((t) => seen.add(t));
      // Aucune situation de latéral (couloir) proposée à un autre poste.
      for (const t of types) assert.ok(c.types.includes(t), `${c.name} : situation inattendue ${t}`);
    }
    assert.ok(total >= 4, `${c.name} : ${total} décisions sur deux matchs`);
    assert.ok([...seen].some((t) => t !== 'ON_BALL' && t !== 'RECOVERY'), 'au moins une situation propre au poste');
  });
}

test('Ailier droit et latéral droit : situations du côté droit (repère miroir)', () => {
  const { s, types } = roleMatch('RB', 2);
  assert.equal(s.family, 'FB');
  assert.ok(types.length > 0);
  const { s: s2, rep } = roleMatch('RW', 1);
  assert.equal(s2.family, 'W');
  assert.equal(rep.family, 'W');
});

test('Milieu offensif dans un 4-2-3-1', () => {
  const { s, types } = roleMatch('AM', 1, '4-2-3-1');
  assert.equal(s.family, 'AM');
  assert.ok(types.length > 0);
});

test('Le gardien a ses propres choix et ses propres libellés', () => {
  for (const t of ['GK_ONE_V_ONE', 'GK_CROSS', 'GK_SWEEP', 'CB_LINE', 'MID_SCREEN', 'ST_RUN', 'W_TRACK']) assert.ok(FAMILY[t], t);
  const ev = evaluateOptions('gk1v1', profileFor('GK'), findDrillSeed('gk1v1', profileFor('GK'), 1));
  const ids = ev.options.map((o) => o.id);
  assert.ok(ids.includes('gkRush') && ids.includes('gkHold'), ids.join(','));
});

// ------------------------------------------------------------------ création
test('Création : validation, aptitudes à somme nulle, attributs déterministes', () => {
  const d = defaultProfile();
  assert.ok(validateProfile(d).some((e) => e.startsWith('Prénom')));
  const p = { ...d, firstName: 'Lenny', lastName: 'Marceau' };
  assert.deepEqual(validateProfile(p), []);
  // On ne peut monter une aptitude sans en baisser une autre.
  assert.equal(stepAptitude(p, 'vitesse', +1), p);
  let q = stepAptitude(p, 'defense', -1);
  q = stepAptitude(q, 'vitesse', +1);
  assert.equal(aptitudeBalance(q), 0);
  assert.equal(q.aptitudes.vitesse, 1);
  // Bornes
  let r = q;
  for (let i = 0; i < 5; i++) r = stepAptitude(r, 'defense', -1);
  assert.equal(r.aptitudes.defense, -APT_RANGE);
  // Le profil change les attributs liés, et de façon reproductible.
  const a0 = buildAttributes(p), a1 = buildAttributes(q);
  assert.ok(a1.pace > a0.pace && a1.tackling < a0.tackling);
  assert.deepEqual(buildAttributes(q), a1);
  // Passer de joueur de champ à gardien remet les aptitudes à zéro (autre jeu d'aptitudes).
  const gk = withPosition(q, 'GK');
  assert.ok('reflexes' in gk.aptitudes && aptitudeBalance(gk) === 0);
  assert.deepEqual(validateProfile(gk), []);
});

test('Création : forces et faiblesses équilibrées pour chaque poste', () => {
  for (const pos of ['GK', 'CB', 'LB', 'RB', 'DM', 'CM', 'AM', 'LW', 'RW', 'ST']) {
    for (let s = 1; s <= 4; s++) {
      const p = profileFor(pos, s * 7);
      assert.deepEqual(validateProfile(p), [], pos);
      assert.ok(p.overall >= 50 && p.overall <= 72, `${pos} niveau ${p.overall}`);
      assert.ok(p.weaknesses.length + p.strengths.length > 0);
      for (const v of Object.values(p.attrs)) assert.ok(v >= 10 && v <= 92);
    }
  }
  // La taille compte : un grand défenseur gagne en jeu de tête.
  const base = { ...withPosition(defaultProfile(), 'CB'), firstName: 'Aa', lastName: 'Bb' };
  assert.ok(buildAttributes({ ...base, height: 192 }).heading > buildAttributes({ ...base, height: 165 }).heading);
});

// ------------------------------------------------------------------ ateliers
test('Ateliers : chaque programme de poste aboutit à une décision', () => {
  for (const [fam, pos] of Object.entries({ GK: 'GK', CB: 'CB', FB: 'LB', DM: 'DM', CM: 'CM', AM: 'AM', W: 'RW', ST: 'ST' })) {
    const p = profileFor(pos, 11);
    for (const t of PROGRAM[fam].tech.concat(PROGRAM[fam].tactic)) {
      const seed = findDrillSeed(t, p, 5);
      const r = new DrillRun({ templateId: t, profile: p, seed });
      while (r.state === 'build') r.step();
      assert.equal(r.state, 'decision', `${fam} ${t}`);
      assert.ok(r.pending.options.length >= 2, `${fam} ${t} options`);
      const out = r.runHeadless(r.pending.options[0].id);
      assert.ok(out.score >= 0 && out.score <= 1, `${fam} ${t} score`);
      assert.ok(out.text.length > 5);
    }
  }
});

test('Lecture du jeu : les conséquences départagent les options (face-à-face du gardien)', () => {
  const p = profileFor('GK', 4);
  let spread = 0;
  for (const s of [1, 2, 3]) {
    const ev = evaluateOptions('gk1v1', p, findDrillSeed('gk1v1', p, s));
    spread = Math.max(spread, ev.best - ev.worst);
    const best = ev.options.find((o) => o.mean === ev.best);
    const worst = ev.options.find((o) => o.mean === ev.worst);
    assert.ok(readingScore(ev, best.id) >= readingScore(ev, worst.id));
  }
  assert.ok(spread > 0.2, `écart ${spread}`);
});

test('Atelier rejoué à l’identique (même graine, même choix)', () => {
  const p = profileFor('ST', 2);
  const seed = findDrillSeed('finishing', p, 9);
  const a = new DrillRun({ templateId: 'finishing', profile: p, seed }).runHeadless(null);
  const b = new DrillRun({ templateId: 'finishing', profile: p, seed }).runHeadless(null);
  assert.deepEqual(a, b);
});

// ------------------------------------------------------------------ détection
test('Détection entièrement simulée : propositions sans pénalité', () => {
  const p = profileFor('CB', 6);
  const det = simulateRest(createDetection(p, 1), p);
  assert.equal(det.phase, 'done');
  assert.equal(det.tech.reps.length, det.plan.tech.length);
  assert.equal(det.tactic.reps.length, det.plan.tactic.length);
  assert.ok(det.tech.reps.every((r) => r.simulated) && det.match.simulated);
  const { offers, report } = computeOffers(p, det);
  assert.ok(offers.length >= 1);
  for (const d of ['technique', 'tactique', 'physique', 'mental', 'poste', 'potentiel']) assert.ok(report.dims[d] >= 5 && report.dims[d] <= 98, d);
  // JSON : la journée est sérialisable telle quelle.
  assert.deepEqual(JSON.parse(JSON.stringify(det)), det);
});

test('Détection jouée : ateliers choisis, lecture choisie, match joué', () => {
  const p = profileFor('ST', 8);
  const det = createDetection(p, 2);
  for (const step of det.plan.tech) {
    const r = new DrillRun({ templateId: step.templateId, profile: p, seed: step.seed });
    while (r.state === 'build') r.step();
    assert.equal(r.state, 'decision');
    r.choose(r.pending.options[r.pending.options.length - 1].id);
    while (r.state !== 'done') r.step();
    recordTech(det, { templateId: step.templateId, title: step.title, score: r.result.score ?? 0.4, text: r.result.text, simulated: false });
  }
  assert.equal(det.phase, 'tactic');
  while (det.phase === 'tactic') {
    const step = det.plan.tactic[det.tactic.reps.length];
    const probe = new DrillRun({ templateId: step.templateId, profile: p, seed: step.seed });
    while (probe.state === 'build') probe.step();
    const rep = tacticRep(det, p, probe.pending.options[0].id);
    assert.equal(rep.simulated, false);
    assert.ok(rep.eval && rep.eval.options.length >= 2);
    recordTactic(det, rep);
  }
  // Le match « joué » : même configuration que l'interface, décisions prises par le joueur (ici : premier choix).
  const cfg = detectionMatchConfig(p, det);
  const s = createSession({ ...cfg, level: 'key', headless: false });
  let n = 0;
  while (!s.match.finished && n++ < 1e6) {
    if (s.match.phase === 'halftime') s.match.startSecondHalf();
    if (s.director.pending) s.director.resolve(s.director.pending.options[0].id);
    s.match.step(0.05);
  }
  assert.equal(s.human.name, `${p.firstName} ${p.lastName}`);
  assert.equal(s.family, 'ST');
  recordMatch(det, matchSummary(s, false));
  assert.equal(det.phase, 'done');
  assert.equal(det.match.simulated, false);
  assert.ok(det.match.decisions > 0);
  assert.ok(computeOffers(p, det).offers.length >= 1);
});

test('Recrutement : un gardien brillant dans une défaite intéresse le centre le plus prestigieux', () => {
  const p = profileFor('GK', 21);
  const axes = ['arrets', 'surface', 'placement', 'relance'];
  const strong = { tech: { score: 0.72 }, tactic: { score: 0.9 }, match: { rating: 8.2, score: { for: 0, against: 2 }, axes: axes.map((key) => ({ key, value: 8 })) } };
  const weak = { tech: { score: 0.25 }, tactic: { score: 0.4 }, match: { rating: 4.6, score: { for: 4, against: 0 }, axes: axes.map((key) => ({ key, value: 4.5 })) } };
  const top = ACADEMIES.reduce((a, b) => (b.prestige > a.prestige ? b : a));
  const so = computeOffers(p, strong), wo = computeOffers(p, weak);
  assert.ok(so.offers.some((o) => o.academyId === top.id), 'offre du centre le plus prestigieux malgré la défaite');
  assert.ok(!wo.offers.some((o) => o.academyId === top.id), 'pas d’offre de prestige après une mauvaise journée, même avec une victoire');
  assert.ok(wo.offers.length >= 1, 'toujours au moins une porte ouverte');
  // Le résultat collectif pèse très peu.
  const flip = { ...strong, match: { ...strong.match, score: { for: 2, against: 0 } } };
  const d0 = computeOffers(p, strong).offers.find((o) => o.academyId === top.id).fit;
  const d1 = computeOffers(p, flip).offers.find((o) => o.academyId === top.id).fit;
  assert.ok(Math.abs(d1 - d0) <= 2);
  // Pas de note universelle : les centres ne classent pas le joueur pareil.
  const fits = so.offers.map((o) => o.fit - o.bar);
  assert.ok(new Set(fits).size > 1);
  assert.ok(scoutReport(p, strong).dims.tactique > scoutReport(p, weak).dims.tactique);
});

test('Recrutement : les besoins et la philosophie différencient les centres', () => {
  const det = { tech: { score: 0.55 }, tactic: { score: 0.7 }, match: { rating: 6.6, score: { for: 1, against: 1 }, axes: [] } };
  const gk = profileFor('GK', 5), am = profileFor('AM', 5);
  const marginOf = (p, id) => {
    const r = computeOffers(p, det);
    const o = r.offers.find((x) => x.academyId === id);
    return o ? o.margin : -99;
  };
  // Hautepierre (bloc bas) cherche des gardiens bien plus que des meneurs.
  assert.ok(marginOf(gk, 'hautepierre') - marginOf(gk, 'portaurore') > marginOf(am, 'hautepierre') - marginOf(am, 'portaurore'));
});

// ------------------------------------------------------------------ carrière et sauvegarde
test('Carrière : création → détection → propositions → signature, avec sauvegarde et reprise', () => {
  const storage = memoryStorage();
  let c = newCareer('libre');
  const draft = { ...randomProfile(createRng(77), 'DM'), firstName: 'Soan', lastName: 'Perrin' };
  c = confirmProfile(c, draft, 5);
  assert.equal(c.stage, 'detection');
  saveGame({ career: c }, storage);
  // Une épreuve, puis on « ferme le jeu ».
  const det0 = c.detection;
  simulateOne(det0, c.profile);
  saveGame({ career: c }, storage);
  const loaded = loadGame(storage).career;
  assert.equal(loaded.detection.tech.reps.length, 1);
  assert.deepEqual(loaded.profile, c.profile);
  // Reprise : le reste de la journée donne le même résultat qu'une journée ininterrompue.
  const resumed = simulateRest(loaded.detection, loaded.profile);
  const straight = simulateRest(JSON.parse(JSON.stringify(c.detection)), c.profile);
  assert.deepEqual(resumed, straight);
  c = closeDetection({ ...loaded, detection: resumed });
  assert.equal(c.stage, 'offers');
  saveGame({ career: c }, storage);
  const pick = loadGame(storage).career.recruitment.offers.at(-1);
  c = signOffer(c, pick.academyId);
  assert.equal(c.stage, 'signed');
  saveGame({ career: c }, storage);
  const back = loadGame(storage).career;
  assert.equal(back.signed.academyId, pick.academyId);
  assert.ok(back.log.length >= 3);
  assert.throws(() => signOffer(c, 'inconnu'));
});

function simulateOne(det, p) {
  const step = det.plan.tech[det.tech.reps.length];
  const r = new DrillRun({ templateId: step.templateId, profile: p, seed: step.seed });
  const res = r.runHeadless(null);
  recordTech(det, { templateId: step.templateId, title: step.title, score: res.score ?? 0.4, text: res.text, simulated: true });
}

test('Sauvegarde : données corrompues ou d’une autre version ignorées', () => {
  const st = memoryStorage();
  assert.equal(loadGame(st), null);
  st.setItem(SAVE_KEY, '{pas du json');
  assert.equal(loadGame(st), null);
  st.setItem(SAVE_KEY, JSON.stringify({ version: 99, state: { career: {} } }));
  assert.equal(loadGame(st), null);
  const broken = { getItem() { throw new Error('quota'); }, setItem() { throw new Error('quota'); }, removeItem() {} };
  assert.equal(saveGame({ a: 1 }, broken), false);
  assert.equal(loadGame(broken), null);
});

test('Création refusée si le profil est invalide', () => {
  const c = newCareer();
  assert.throws(() => confirmProfile(c, { ...defaultProfile(), firstName: '', lastName: 'X' }));
});

// ------------------------------------------------------------------ histoires, sauvegarde V0.2, isolation
test('Histoires : architecture prête, prologue jouable', () => {
  const st = STORIES.find((s) => s.id === 'varenne');
  assert.ok(st && st.chapters.some((c) => c.available) && st.chapters.some((c) => !c.available));
  const pro = st.chapters.find((c) => c.available);
  const s = createSession({ opponent: pro.config.opponent, slot: pro.config.slot, seed: 2, halfLength: 300, headless: true });
  s.match.runToEnd();
  assert.equal(s.family, 'FB');
});

test('Sauvegarde V0.2 conservée (foot/v02/)', () => {
  const base = new URL('../v02/', import.meta.url);
  for (const f of ['index.html', 'styles.css', 'src/ui/app.js', 'src/game/presenter.js', 'src/game/pacing.js']) assert.ok(existsSync(new URL(f, base)), f);
  const html = readFileSync(new URL('index.html', base), 'utf8');
  assert.ok(html.includes('src/ui/app.js') && !html.includes('career-ui'));
});
