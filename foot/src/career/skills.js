// Habilités individuelles (V1.2).
//
// Le joueur créé est décrit par des habilités détaillées, regroupées en six
// familles. Chacune est lue par le moteur (voir engine/attrs.js) : aucune n'est
// décorative. Le gardien n'affiche ni les habilités défensives ni les
// habilités offensives (il ne les utilise pas), et son « Placement » est la
// même habilité que le placement défensif (pas de doublon).
//
// Correspondance avec l'ancien jeu d'attributs (V1–V1.1) :
//   passing   → passes courtes + passes longues
//   technique → contrôle (+ part d'agilité)
//   decisions → anticipation (+ part de concentration)
//   diving    → plongeon (« détente » désigne désormais le saut)
//   aggression, workRate → traits de tempérament (profil de jeu, non entraînés)
import { completeAttrs } from '../engine/attrs.js';

export const SKILL_GROUPS = [
  { id: 'physique', label: 'Physique', color: '#ff7a59', skills: ['pace', 'accel', 'stamina', 'strength', 'agility', 'jumping'] },
  { id: 'technique', label: 'Technique', color: '#ffd23f', skills: ['firstTouch', 'dribbling', 'shortPassing', 'longPassing', 'crossing', 'weakFoot'] },
  { id: 'offensive', label: 'Offensive', color: '#ff4f81', skills: ['finishing', 'longShots', 'volleys', 'heading'] },
  { id: 'defensive', label: 'Défensive', color: '#3ec7ff', skills: ['tackling', 'marking', 'interceptions', 'positioning'] },
  { id: 'mentale', label: 'Mentale', color: '#b48cff', skills: ['anticipation', 'vision', 'concentration', 'composure', 'creativity'] },
  { id: 'gardien', label: 'Gardien', color: '#4fe39a', skills: ['reflexes', 'diving', 'gkRushing', 'handling', 'positioning', 'kicking'] },
];

/** Libellé et influence mesurée dans le moteur (affichée au joueur). */
export const SKILLS = {
  pace: { label: 'Vitesse', fx: 'Vitesse de pointe en course.' },
  accel: { label: 'Accélération', fx: 'Temps pour atteindre sa vitesse ; duels de vitesse.' },
  stamina: { label: 'Endurance', fx: 'Baisse de vitesse et de lucidité avec la fatigue.' },
  strength: { label: 'Force', fx: 'Duels, tacles, protection du ballon, jeu aérien.' },
  agility: { label: 'Agilité', fx: 'Changements de direction ; dribbles et duels au sol.' },
  jumping: { label: 'Détente', fx: 'Hauteur atteinte de la tête (ou des mains) ; duels aériens.' },
  firstTouch: { label: 'Contrôle', fx: 'Réussite et rapidité du premier contrôle ; jeu en une touche.' },
  dribbling: { label: 'Dribble', fx: 'Éliminer un adversaire ; conduite de balle.' },
  shortPassing: { label: 'Passes courtes', fx: 'Précision des passes au sol jusqu’à ~25 m.' },
  longPassing: { label: 'Passes longues', fx: 'Précision des passes longues et des renversements.' },
  crossing: { label: 'Centres', fx: 'Précision des centres et des corners.' },
  weakFoot: { label: 'Pied faible', fx: 'Précision quand la frappe part du mauvais pied.' },
  finishing: { label: 'Finition', fx: 'Précision des tirs dans la surface.' },
  longShots: { label: 'Tirs lointains', fx: 'Précision des tirs au-delà de 16 m.' },
  volleys: { label: 'Volées', fx: 'Reprises de volée sur les ballons à mi-hauteur.' },
  heading: { label: 'Jeu de tête', fx: 'Précision et puissance des têtes ; duels aériens.' },
  tackling: { label: 'Tacles', fx: 'Réussite des tacles ; fautes évitées.' },
  marking: { label: 'Marquage', fx: 'Résister au dribble ; coller son adversaire.' },
  interceptions: { label: 'Interceptions', fx: 'Portée et réussite sur les passes adverses.' },
  positioning: { label: 'Placement', fx: 'Justesse de la position sans ballon ; pour un gardien, placement dans le but.' },
  anticipation: { label: 'Anticipation', fx: 'Temps de réaction ; lecture des trajectoires ; appels.' },
  vision: { label: 'Vision du jeu', fx: 'Voir et réussir les passes en profondeur.' },
  concentration: { label: 'Concentration', fx: 'Moins d’erreurs en fin de match et dans la fatigue.' },
  composure: { label: 'Sang-froid', fx: 'Précision sous pression ; face au but.' },
  creativity: { label: 'Créativité', fx: 'Passes inattendues ; options originales balle au pied.' },
  reflexes: { label: 'Réflexes', fx: 'Temps de réaction sur les tirs ; arrêts à bout portant.' },
  diving: { label: 'Plongeon', fx: 'Portée du plongeon sur les tirs.' },
  gkRushing: { label: 'Sorties', fx: 'Sorties dans les pieds et dans la profondeur.' },
  handling: { label: 'Prise de balle', fx: 'Capter plutôt que repousser ; centres captés.' },
  kicking: { label: 'Relance', fx: 'Précision des relances au pied et des dégagements.' },
};

export const TRAIT_LABELS = { aggression: 'Engagement', workRate: 'Volume de jeu' };

const GK_ONLY = new Set(['reflexes', 'diving', 'gkRushing', 'handling', 'kicking']);

/** Familles d'habilités affichées (et entraînées) pour un poste. */
export function skillGroupsFor(fam) {
  if (fam === 'GK') {
    return SKILL_GROUPS.filter((g) => ['physique', 'technique', 'gardien', 'mentale'].includes(g.id)).map((g) => (
      g.id === 'technique' ? { ...g, skills: ['firstTouch', 'shortPassing', 'weakFoot'] } : g));
  }
  return SKILL_GROUPS.filter((g) => g.id !== 'gardien');
}

/** Liste plate des habilités d'un poste (sans doublon). */
export function skillsFor(fam) {
  return [...new Set(skillGroupsFor(fam).flatMap((g) => g.skills))];
}

export function groupOf(fam, key) {
  return skillGroupsFor(fam).find((g) => g.skills.includes(key)) || SKILL_GROUPS[0];
}

/** Habilités moteur (toutes les clés) à partir d'un jeu d'attributs ancien ou nouveau. */
export function skillsFromAttrs(attrs, fam) {
  const a = completeAttrs(attrs);
  const out = {};
  for (const g of SKILL_GROUPS) for (const k of g.skills) out[k] = a[k];
  if (fam !== 'GK') for (const k of GK_ONLY) out[k] = Math.min(out[k] ?? 10, 10);
  return out;
}

export function traitsFromAttrs(attrs) {
  return { aggression: attrs.aggression ?? 50, workRate: attrs.workRate ?? 60 };
}

/** Attributs moteur complets du joueur créé (habilités + traits + agrégats internes). */
export function engineAttrs(skills, traits) {
  const a = { ...skills, aggression: traits?.aggression ?? 50, workRate: traits?.workRate ?? 60 };
  delete a.passing; delete a.technique; delete a.decisions;
  return completeAttrs(a);
}

/** Poids des habilités dans le niveau général, par famille de poste. */
export const SKILL_WEIGHTS = {
  GK: { reflexes: 3, handling: 2.5, diving: 2.5, positioning: 2, gkRushing: 1.4, kicking: 1.2, anticipation: 1, composure: 1, concentration: 0.8, jumping: 0.6 },
  CB: { tackling: 2.5, marking: 2.5, heading: 2, positioning: 2, interceptions: 1.6, strength: 1.6, jumping: 1.2, pace: 1.2, anticipation: 1.2, shortPassing: 1, composure: 1, concentration: 0.8 },
  FB: { pace: 2, tackling: 2, marking: 1.8, crossing: 1.8, stamina: 1.5, positioning: 1.5, accel: 1.2, dribbling: 1, interceptions: 1, shortPassing: 0.8, agility: 0.6 },
  DM: { tackling: 2.2, positioning: 2.2, shortPassing: 2, interceptions: 1.8, marking: 1.6, anticipation: 1.6, longPassing: 1.2, vision: 1.2, stamina: 1.2, strength: 1, composure: 1, concentration: 0.8 },
  CM: { shortPassing: 2.4, vision: 2, firstTouch: 1.6, stamina: 1.6, anticipation: 1.4, longPassing: 1.2, tackling: 1.2, dribbling: 1.2, finishing: 0.8, longShots: 0.8, interceptions: 0.8, agility: 0.6 },
  AM: { vision: 2.4, shortPassing: 2, firstTouch: 2, dribbling: 2, creativity: 1.8, finishing: 1.6, agility: 1.2, longShots: 1.2, anticipation: 1.2, composure: 1.2, accel: 1 },
  W: { pace: 2.2, dribbling: 2.2, accel: 2, crossing: 1.8, agility: 1.6, finishing: 1.5, firstTouch: 1.2, creativity: 1, anticipation: 0.8, weakFoot: 0.6 },
  ST: { finishing: 3, anticipation: 2.2, composure: 1.8, heading: 1.6, strength: 1.4, pace: 1.4, firstTouch: 1.2, accel: 1.2, dribbling: 1, volleys: 0.8, jumping: 0.8, longShots: 0.6 },
};

/** Habilités clés d'un poste (les plus pondérées), pour les conseils et l'affichage. */
export function keySkills(fam, n = 6) {
  return Object.entries(SKILL_WEIGHTS[fam]).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
}
