// Recrutement (V1) : rapport d'observation puis propositions des centres.
//
// L'observation combine ce que le joueur est (attributs, 45 %) et ce qu'il a
// montré pendant la journée de détection (ateliers, lecture, match : 55 %).
// Le résultat collectif du match ne pèse presque rien : un gardien ou un
// défenseur brillant dans une défaite peut intéresser le centre le plus
// prestigieux. Chaque centre lit ce rapport avec sa propre grille ; il n'y a
// pas de note de recrutement unique.
import { completeAttrs } from '../engine/attrs.js';
import { PROFILES } from '../data/teams.js';
import { YOUTH_OFFSET } from './player.js';
import { ACADEMIES, DIMENSIONS } from './academies.js';
import { clamp } from '../core/vec.js';

const ATTR_SHARE = 0.45;

// V1.2 : dimensions observées par les recruteurs, sur les habilités détaillées.
const DIM_ATTRS = {
  GK: {
    technique: ['handling', 'kicking', 'reflexes', 'diving'], tactique: ['positioning', 'anticipation', 'gkRushing'],
    physique: ['jumping', 'strength', 'accel', 'agility'], mental: ['composure', 'concentration', 'aggression'],
  },
  outfield: {
    technique: ['firstTouch', 'shortPassing', 'longPassing', 'dribbling', 'finishing', 'crossing', 'weakFoot'], tactique: ['positioning', 'anticipation', 'vision', 'marking', 'interceptions'],
    physique: ['pace', 'accel', 'strength', 'stamina', 'agility', 'jumping'], mental: ['composure', 'concentration', 'creativity', 'workRate'],
  },
};

/** Axes de l'évaluation de match rattachés à chaque dimension observée. */
const AXIS_DIM = {
  arrets: 'technique', relance: 'technique', distribution: 'technique', projection: 'technique', creation: 'technique',
  finition: 'technique', percussion: 'technique', appui: 'technique', ballon: 'technique',
  placement: 'tactique', lecture: 'tactique', surface: 'tactique', consignes: 'tactique', mouvement: 'tactique', appels: 'tactique',
  duels: 'physique', recup: 'physique', pressing: 'physique', repli: 'physique', defense: 'physique',
};

const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const attrScore = (profile, keys) => {
  // Référence : jeune type du poste (mêmes habilités complétées que le joueur).
  const base = completeAttrs(PROFILES[profile.family]);
  const a = completeAttrs(profile.attrs);
  return clamp(50 + 3.5 * avg(keys.map((k) => a[k] - (base[k] + YOUTH_OFFSET))), 5, 98);
};
/** Note de match (0–10) vers l'échelle 0–100 : 6 → 50, 8 → 74. */
const ratingTo100 = (r) => clamp(12 * r - 22, 5, 98);

/**
 * Rapport d'observation. `detection` : résultat de la journée (detection.js).
 * Retourne { dims: {id: 0–100}, parts: {id: {attr, obs}}, notes }.
 */
export function scoutReport(profile, detection) {
  const set = profile.family === 'GK' ? DIM_ATTRS.GK : DIM_ATTRS.outfield;
  const m = detection.match;
  const byDim = { technique: [], tactique: [], physique: [], mental: [] };
  for (const a of m?.axes || []) {
    const d = AXIS_DIM[a.key];
    if (d && a.value != null) byDim[d].push(a.value * 10);
  }
  // Échelles : un atelier « neutre » (0,4) ≈ 58 ; une lecture parfaite ≈ 90, la pire ≈ 37.
  const techDrills = detection.tech?.score != null ? 30 + 70 * detection.tech.score : null;
  const reading = detection.tactic?.score != null ? 20 + 70 * detection.tactic.score : null;
  const matchR = m?.rating != null ? ratingTo100(m.rating) : null;
  const mix = (pairs) => {
    const ok = pairs.filter(([v]) => v != null);
    if (!ok.length) return null;
    const t = ok.reduce((s, [, w]) => s + w, 0);
    return ok.reduce((s, [v, w]) => s + v * w, 0) / t;
  };
  const obs = {
    technique: mix([[techDrills, 0.65], [avg(byDim.technique), 0.35]]),
    tactique: mix([[reading, 0.6], [avg(byDim.tactique), 0.4]]),
    physique: mix([[avg(byDim.physique), 0.7], [matchR, 0.3]]),
    mental: mix([[matchR, 0.6], [techDrills, 0.2], [reading, 0.2]]),
    poste: mix([[matchR, 0.7], [techDrills, 0.15], [reading, 0.15]]),
  };
  const attr = {
    technique: attrScore(profile, set.technique), tactique: attrScore(profile, set.tactique),
    physique: attrScore(profile, set.physique), mental: attrScore(profile, set.mental),
    poste: clamp(50 + 3.5 * (profile.overall - 60), 5, 98),
  };
  const dims = {}, parts = {};
  for (const id of Object.keys(attr)) {
    const o = obs[id];
    dims[id] = Math.round(o == null ? attr[id] : ATTR_SHARE * attr[id] + (1 - ATTR_SHARE) * o);
    parts[id] = { attr: Math.round(attr[id]), obs: o == null ? null : Math.round(o) };
  }
  // Potentiel : surtout l'âge et le profil ; une bonne journée laisse entrevoir une marge.
  const shown = avg(['technique', 'tactique', 'poste'].map((k) => obs[k]).filter((v) => v != null));
  // V1.2 : tous les joueurs arrivent à 16 ans ; les recruteurs devinent le
  // talent individuel (vitesse de progression) à travers la facilité du geste.
  // Les carrières V1–V1.1 créées à 15 ans gardent leur bonus d'âge.
  const potAttr = clamp(50 + (profile.age === 15 ? 7 : 0) + ((profile.talent ?? 1) - 1) * 55 + 3 * (profile.overall - 60), 5, 98);
  dims.potentiel = Math.round(shown == null ? potAttr : 0.6 * potAttr + 0.4 * shown);
  parts.potentiel = { attr: Math.round(potAttr), obs: shown == null ? null : Math.round(shown) };
  return { dims, parts };
}

const DIM_REASON = {
  technique: (v) => `Qualité technique observée (${v}/100) au niveau de nos exigences.`,
  tactique: (v) => `Lecture du jeu au-dessus de la moyenne des candidats (${v}/100).`,
  physique: (v) => `Impact physique et intensité dans les duels (${v}/100).`,
  mental: (v) => `Constance et sang-froid sur l’ensemble de la journée (${v}/100).`,
  poste: (v) => `Maîtrise du poste convaincante en situation de match (${v}/100).`,
  potentiel: (v) => `Marge de progression jugée importante (${v}/100).`,
};
const DIM_CONCERN = {
  technique: (v) => `Le geste technique doit progresser (${v}/100).`,
  tactique: (v) => `Des prises de décision encore hésitantes (${v}/100).`,
  physique: (v) => `Gabarit et intensité encore justes pour notre championnat (${v}/100).`,
  mental: (v) => `Des passages à vide pendant la journée (${v}/100).`,
  poste: (v) => `Le match n’a pas totalement convaincu au poste (${v}/100).`,
  potentiel: (v) => `Marge de progression jugée limitée (${v}/100).`,
};

const ptLabel = (pt) => (pt >= 0.7 ? 'Titulaire probable' : pt >= 0.45 ? 'Rotation régulière' : pt >= 0.25 ? 'Doit gagner sa place' : 'Temps de jeu limité au départ');

/**
 * Propositions des centres. Retourne { report, offers, declined }.
 * offers : [{ academyId, status: 'offre'|'essai', interest, fit, bar, playingTime, playingLabel, contract, reasons, concerns }]
 */
export function computeOffers(profile, detection) {
  const report = scoutReport(profile, detection);
  const fam = profile.family;
  const m = detection.match;
  const res = m?.score ? Math.sign(m.score.for - m.score.against) : 0;
  const offers = [], declined = [];
  for (const ac of ACADEMIES) {
    let t = 0, s = 0;
    for (const d of DIMENSIONS) { const w = ac.weights[d.id]; s += w * report.dims[d.id]; t += w; }
    let fit = s / t;
    const liked = ac.likes.includes(profile.archetype);
    if (liked) fit += 3;
    fit += 1 * res; // le résultat collectif ne compte presque pas
    const need = ac.needs[fam] ?? 0.5;
    const bar = ac.bar - 8 * (need - 0.5);
    const margin = fit - bar;
    const contrib = DIMENSIONS.map((d) => ({ id: d.id, v: report.dims[d.id], c: ac.weights[d.id] * (report.dims[d.id] - 50) })).sort((a, b) => b.c - a.c);
    if (margin < -4) {
      declined.push({ academyId: ac.id, fit: Math.round(fit), bar: Math.round(bar), reason: DIM_CONCERN[contrib[contrib.length - 1].id](contrib[contrib.length - 1].v) });
      continue;
    }
    const status = margin >= 0 ? 'offre' : 'essai';
    const reasons = contrib.filter((c) => c.c > 0).slice(0, 2).map((c) => DIM_REASON[c.id](c.v));
    if (liked) reasons.push('Votre profil de jeu correspond à notre philosophie.');
    if (need >= 0.7) reasons.push('Nous cherchons un joueur à votre poste.');
    if (res < 0 && m?.rating >= 6.8) reasons.push(`Malgré la défaite, votre match (${m.rating.toFixed(1)}) nous a marqués.`);
    if (!reasons.length) reasons.push('Un profil intéressant, à faire progresser.');
    const concerns = contrib.filter((c) => c.c < -4).slice(-1).map((c) => DIM_CONCERN[c.id](c.v));
    if (need < 0.45) concerns.push('Forte concurrence à votre poste cette saison.');
    const pt = clamp(ac.playingTime + 0.02 * margin + 0.3 * (need - 0.5), 0.05, 0.95);
    offers.push({
      academyId: ac.id, status,
      interest: status === 'essai' ? 'À confirmer lors d’un stage' : margin >= 8 ? 'Très intéressé' : margin >= 3 ? 'Intéressé' : 'Intéressé, avec réserves',
      fit: Math.round(fit), bar: Math.round(bar), margin: Math.round(margin * 10) / 10,
      playingTime: Math.round(pt * 100), playingLabel: ptLabel(pt),
      contract: status === 'offre'
        ? `Convention de formation, 3 saisons${ac.prestige >= 3 ? ' · internat et scolarité pris en charge' : ' · hébergement en famille'}`
        : 'Stage d’essai de deux semaines, puis décision du staff',
      reasons, concerns,
    });
  }
  // Toujours au moins une porte ouverte : le centre régional propose un essai.
  if (!offers.length) {
    const ac = ACADEMIES[ACADEMIES.length - 1];
    const i = declined.findIndex((d) => d.academyId === ac.id);
    if (i >= 0) declined.splice(i, 1);
    offers.push({
      academyId: ac.id, status: 'essai', interest: 'À confirmer lors d’un stage', fit: 0, bar: ac.bar, margin: 0,
      playingTime: 60, playingLabel: 'Rotation régulière', contract: 'Stage d’essai de deux semaines, puis décision du staff',
      reasons: ['Le club régional veut vous voir à l’entraînement avant de s’engager.'], concerns: [],
    });
  }
  const prestige = (id) => ACADEMIES.find((a) => a.id === id).prestige;
  offers.sort((a, b) => prestige(b.academyId) - prestige(a.academyId) || b.margin - a.margin);
  return { report, offers, declined };
}
