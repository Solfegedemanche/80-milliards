// Attributs moteur (V1.2).
//
// Le moteur lit désormais les habilités détaillées (contrôle, passes courtes,
// passes longues, pied faible, agilité, détente, tirs lointains, volées,
// interceptions, anticipation, concentration, créativité, sorties…).
//
// Les équipes de l'IA sont encore décrites avec l'ancien jeu d'attributs
// (data/teams.js) : completeAttrs() complète les clés manquantes dans les
// deux sens, de façon déterministe, sans modifier les valeurs fournies.
//  - clés anciennes → nouvelles : les valeurs par défaut reproduisent le
//    comportement de la V1.1 (calibrage conservé) ;
//  - clés nouvelles → anciennes : « passing », « technique » et « decisions »
//    deviennent des agrégats internes (jamais affichés ni entraînés).
// « aggression » et « workRate » sont des traits de tempérament fixés par le
// profil de jeu : ils orientent les comportements mais ne progressent pas.

export const ENGINE_SKILLS = [
  'pace', 'accel', 'stamina', 'strength', 'agility', 'jumping',
  'firstTouch', 'dribbling', 'shortPassing', 'longPassing', 'crossing', 'weakFoot',
  'finishing', 'longShots', 'volleys', 'heading',
  'tackling', 'marking', 'interceptions', 'positioning',
  'anticipation', 'vision', 'concentration', 'composure', 'creativity',
  'reflexes', 'diving', 'gkRushing', 'handling', 'kicking',
];
export const TRAITS = ['aggression', 'workRate'];
export const LEGACY_DERIVED = ['passing', 'technique', 'decisions'];

const r = Math.round;
const has = (a, k) => typeof a[k] === 'number' && Number.isFinite(a[k]);

/** Complète un jeu d'attributs (copie). */
export function completeAttrs(src) {
  const a = { ...src };
  const isGK = has(a, 'reflexes') && a.reflexes > 40;
  // Anciennes clés (IA) → nouvelles.
  if (!has(a, 'shortPassing') && has(a, 'passing')) a.shortPassing = a.passing;
  if (!has(a, 'longPassing') && has(a, 'passing')) a.longPassing = isGK && has(a, 'kicking') ? a.kicking : a.passing - 2;
  if (!has(a, 'firstTouch') && has(a, 'technique')) a.firstTouch = a.technique;
  if (!has(a, 'agility')) a.agility = r(((a.accel ?? 60) + (a.dribbling ?? 55) + (a.technique ?? a.firstTouch ?? 60)) / 3);
  if (!has(a, 'jumping')) a.jumping = isGK ? r(((a.handling ?? 65) + (a.strength ?? 65)) / 2) : r((a.heading ?? 55) * 0.6 + (a.strength ?? 60) * 0.4);
  if (!has(a, 'weakFoot')) a.weakFoot = 50;
  if (!has(a, 'longShots')) a.longShots = (a.finishing ?? 50) - 4;
  if (!has(a, 'volleys')) a.volleys = (a.finishing ?? 50) - 6;
  if (!has(a, 'interceptions')) a.interceptions = r(((a.positioning ?? 60) + (a.tackling ?? 50) + (a.decisions ?? 60)) / 3);
  if (!has(a, 'anticipation')) a.anticipation = a.decisions ?? 60;
  if (!has(a, 'concentration')) a.concentration = r(((a.decisions ?? 60) + (a.composure ?? 60)) / 2);
  if (!has(a, 'creativity')) a.creativity = r(((a.vision ?? 60) + (a.technique ?? a.firstTouch ?? 60)) / 2);
  if (!has(a, 'gkRushing')) a.gkRushing = isGK ? (a.positioning ?? 60) : 10;
  if (!has(a, 'kicking')) a.kicking = 50;
  // Nouvelles clés (joueur créé) → agrégats internes.
  if (!has(a, 'passing')) a.passing = r((a.shortPassing ?? 60) * 0.7 + (a.longPassing ?? 60) * 0.3);
  if (!has(a, 'technique')) a.technique = r((a.firstTouch ?? 60) * 0.5 + (a.dribbling ?? 60) * 0.2 + (a.shortPassing ?? 60) * 0.15 + (a.agility ?? 60) * 0.15);
  if (!has(a, 'decisions')) a.decisions = r((a.anticipation ?? 60) * 0.5 + (a.vision ?? 60) * 0.25 + (a.concentration ?? 60) * 0.25);
  if (!has(a, 'aggression')) a.aggression = 50;
  if (!has(a, 'workRate')) a.workRate = 60;
  return a;
}

/**
 * Compétence d'exécution d'une frappe selon sa nature et sa distance.
 * kind : 'pass' | 'cross' | 'shot' | 'clear' | 'throw' ; sub : sous-type de passe.
 */
export function strikeSkill(p, kind, d, { sub = null, volley = false } = {}) {
  const A = p.attrs;
  if (kind === 'throw') return 70;
  if (p.isGK && (kind === 'pass' || kind === 'clear')) return A.kicking;
  if (kind === 'clear') return 60;
  if (kind === 'cross') return A.crossing;
  if (kind === 'shot') {
    if (volley) return A.volleys * 0.7 + A.finishing * 0.3;
    const w = Math.max(0, Math.min(1, (d - 16) / 10)); // au-delà de 16 m : tirs lointains
    return A.finishing * (1 - w) + A.longShots * w;
  }
  const long = sub === 'lofted' || sub === 'switch' ? 1 : Math.max(0, Math.min(1, (d - 22) / 18));
  return A.shortPassing * (1 - long) + A.longPassing * long;
}

/**
 * Pied faible : la frappe part-elle du mauvais pied ?
 * Centres : côté du terrain (un droitier qui centre depuis la gauche le fait du gauche).
 * Autres frappes : direction de la frappe par rapport à l'orientation du corps.
 */
export function onWeakFoot(p, kind, kickAng, vAttack) {
  const foot = p.foot || 'droit';
  if (kind === 'cross') return foot === 'droit' ? vAttack < 34 : vAttack > 34;
  const rel = Math.atan2(Math.sin(kickAng - p.facing), Math.cos(kickAng - p.facing));
  // Repère du moteur : y vers le bas ; une frappe vers la gauche du joueur a rel < 0.
  return foot === 'droit' ? rel < -0.7 : rel > 0.7;
}

/** Baisse de lucidité : fatigue et fin de match, atténuées par la concentration. */
export function lapse(p, minute) {
  const c = 1 - p.attrs.concentration / 100;
  return (1 - p.stamina) * c * 0.7 + (minute > 75 ? c * 0.12 : 0);
}
