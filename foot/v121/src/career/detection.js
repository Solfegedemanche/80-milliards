// Journée de détection (V1) : ateliers techniques, lecture du jeu, match.
//
// L'état de la journée est une donnée pure (sérialisable) : il peut être
// sauvegardé et repris entre deux épreuves. Chaque épreuve se joue (interface)
// ou se simule ; la simulation utilise l'instinct du joueur, calculé à partir
// de ses attributs : aucune pénalité artificielle n'est appliquée.
import { DrillRun, PROGRAM, TEMPLATES, DETECTION_TEAMS, detectionHome, enginePlayer, evaluateOptions, profileSlot, readingScore } from './drills.js';
import { createSession } from '../game/session.js';
import { createRng, hashSeed } from '../core/rng.js';
import { clamp } from '../core/vec.js';

export const TECH_REPS = 2;
export const TACTIC_REPS = 2;
export const MATCH_HALF = 600; // 2 × 10 min simulées

/** Cherche une graine où l'atelier aboutit bien à une décision (mise en place robuste). */
export function findDrillSeed(templateId, profile, base, variant = 0) {
  for (let k = 0; k < 16; k++) {
    const seed = base + k * 37;
    const r = new DrillRun({ templateId, profile, seed, variant });
    while (r.state === 'build') r.step();
    if (r.state === 'decision') return seed;
  }
  return base;
}

/** Nouvelle journée de détection pour ce profil. */
export function createDetection(profile, seed = 1) {
  const prog = PROGRAM[profile.family];
  const base = hashSeed(`${profile.firstName}:${profile.lastName}:${seed}`) % 100000;
  const plan = (ids, reps, off) => ids.flatMap((t, i) => Array.from({ length: reps }, (_, j) => ({
    templateId: t, title: TEMPLATES[t].title, skill: TEMPLATES[t].skill,
    seed: findDrillSeed(t, profile, base + off + i * 101 + j * 13),
  })));
  return {
    v: 1, seed, phase: 'tech',
    plan: { tech: plan(prog.tech, TECH_REPS, 0), tactic: plan(prog.tactic, TACTIC_REPS, 5000) },
    tech: { reps: [], score: null },
    tactic: { reps: [], score: null },
    match: null,
  };
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Résultat d'une répétition technique (jouée ou simulée). */
export function recordTech(det, rep) {
  det.tech.reps.push(rep);
  det.tech.score = mean(det.tech.reps.map((r) => r.score));
  if (det.tech.reps.length >= det.plan.tech.length) det.phase = 'tactic';
  return det;
}

export function recordTactic(det, rep) {
  det.tactic.reps.push(rep);
  det.tactic.score = mean(det.tactic.reps.map((r) => r.reading));
  if (det.tactic.reps.length >= det.plan.tactic.length) det.phase = 'match';
  return det;
}

export function recordMatch(det, m) {
  det.match = m;
  det.phase = 'done';
  return det;
}

/** Répétition technique simulée : l'instinct du joueur décide, le moteur résout. */
export function simulateTechRep(det, profile) {
  const step = det.plan.tech[det.tech.reps.length];
  const r = new DrillRun({ templateId: step.templateId, profile, seed: step.seed });
  const res = r.runHeadless(null);
  return recordTech(det, { templateId: step.templateId, title: step.title, score: res.score ?? 0.4, text: res.text || 'Atelier sans conclusion nette.', choice: r.choice, simulated: true });
}

/** Résumé d'une évaluation contrefactuelle, pour l'affichage et la sauvegarde. */
export function summarizeEval(evaln) {
  if (!evaln) return null;
  return {
    type: evaln.type, title: evaln.title, best: evaln.best, worst: evaln.worst,
    options: evaln.options.map((o) => ({ id: o.id, label: o.label, isDefault: o.isDefault, mean: Math.round(o.mean * 100) / 100, text: o.texts[0] || '' })),
  };
}

/** Choix d'instinct en lecture : un joueur lucide trouve plus souvent la meilleure option. */
export function instinctChoice(evaln, profile, seed) {
  const a = profile.attrs;
  const lucid = clamp(((a.decisions + a.positioning) / 2 - 34) / 40, 0.25, 0.85);
  const rng = createRng(hashSeed(`instinct:${seed}`));
  const sorted = [...evaln.options].sort((x, y) => y.mean - x.mean);
  if (rng.chance(lucid)) return sorted[0].id;
  const def = evaln.options.find((o) => o.isDefault);
  return (def || sorted[Math.min(1, sorted.length - 1)]).id;
}

/** Évalue une lecture (jouée : choiceId donné ; simulée : instinct). */
export function tacticRep(det, profile, choiceId = null) {
  const step = det.plan.tactic[det.tactic.reps.length];
  const evaln = evaluateOptions(step.templateId, profile, step.seed);
  if (!evaln) return { templateId: step.templateId, title: step.title, reading: 0.6, choice: null, eval: null, simulated: choiceId == null };
  const simulated = choiceId == null;
  const choice = simulated ? instinctChoice(evaln, profile, step.seed) : choiceId;
  const row = evaln.options.find((o) => o.id === choice) || evaln.options[0];
  const bestRow = [...evaln.options].sort((x, y) => y.mean - x.mean)[0];
  return {
    templateId: step.templateId, title: step.title, choice: row.id, choiceLabel: row.label,
    bestLabel: bestRow.label, reading: readingScore(evaln, row.id), eval: summarizeEval(evaln), simulated,
  };
}

export function simulateTacticRep(det, profile) { return recordTactic(det, tacticRep(det, profile, null)); }

/** Configuration du match de détection (utilisée par l'interface et par la simulation). */
export function detectionMatchConfig(profile, det) {
  return {
    homeClub: detectionHome(profile), awayClub: DETECTION_TEAMS.away,
    slot: profileSlot(profile), player: enginePlayer(profile),
    seed: hashSeed(`match:${det.seed}:${profile.lastName}`) % 100000 + 1,
    halfLength: MATCH_HALF,
  };
}

/** Résumé sérialisable d'un match de détection. */
export function matchSummary(session, simulated) {
  const rep = session.evaluator.report();
  const sc = session.match.score;
  return {
    simulated,
    rating: rep.rating,
    axes: rep.axes,
    highlights: (rep.highlights || []).slice(0, 6).map((h) => ({ t: Math.round(h.t), text: h.text, delta: h.delta })),
    score: { for: sc[0], against: sc[1] },
    minutes: rep.minutes,
    decisions: session.director.history.length,
  };
}

/** Match de détection simulé : l'instinct décide à chaque situation. */
export function simulateMatch(det, profile) {
  const cfg = detectionMatchConfig(profile, det);
  const s = createSession({ ...cfg, level: 'key', headless: true });
  s.match.runToEnd();
  return recordMatch(det, matchSummary(s, true));
}

/** Simule tout ce qui reste de la journée. */
export function simulateRest(det, profile) {
  while (det.phase === 'tech') simulateTechRep(det, profile);
  while (det.phase === 'tactic') simulateTacticRep(det, profile);
  if (det.phase === 'match') simulateMatch(det, profile);
  return det;
}
