// Progression individuelle (V1.2) : une jauge d'expérience par habilité.
//
// Chaque habilité a une valeur et une jauge de 0 à 100 %. Quand la jauge
// atteint 100 %, l'habilité gagne un point (dans la limite de l'échelle).
// Les gains viennent des matchs (actions réelles mesurées dans le moteur et
// travail sans ballon) et des entraînements (programme choisi).
//
// Le gain effectif d'une habilité est :
//   brut × multiplicateur (note du match ou qualité de la séance)
//        × âge (les jeunes progressent plus vite)
//        × talent individuel (0,88 – 1,16)
//        × marge (rendements décroissants à l'approche du plafond individuel).
// Calibrage : un jeune de 16 ans régulier gagne de l'ordre de 4 à 6 points de
// niveau général par saison complète, puis de moins en moins (carrière de
// quinze à vingt saisons). Huit semaines : environ un point.
//
// Chaque attribution porte une clé unique (« w3:match », « w3:s1 »…) :
// une même source n'est jamais créditée deux fois.
import { PROFILES } from '../data/teams.js';
import { completeAttrs } from '../engine/attrs.js';
import { hashSeed } from '../core/rng.js';
import { clamp } from '../core/vec.js';
import { SKILL_WEIGHTS, skillsFor } from './skills.js';

export const SKILL_MAX = 99;

/** Facteur d'âge : 1,3 à 16 ans, ~1 à 19–20 ans, très faible après 29 ans. */
export function ageFactor(age) {
  const t = [[15, 1.36], [16, 1.3], [17, 1.22], [18, 1.12], [19, 1.02], [20, 0.92], [21, 0.82], [22, 0.72], [23, 0.62], [24, 0.52], [25, 0.43], [26, 0.34], [27, 0.26], [28, 0.19], [29, 0.13], [30, 0.08]];
  if (age <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (age <= t[i][0]) return t[i][1];
  return 0.05;
}

/**
 * Plafond individuel d'une habilité : référence d'un joueur confirmé du poste,
 * plus haut pour les habilités clés, modulé par le talent et une petite
 * variation propre à chaque joueur (déterministe).
 */
export function ceilingOf(profile, key) {
  const fam = profile.family;
  if (!skillsFor(fam).includes(key)) return 10;
  const adult = completeAttrs(PROFILES[fam])[key] ?? 60;
  const w = SKILL_WEIGHTS[fam][key] || 0;
  const talent = profile.talent ?? 1;
  const noise = ((hashSeed(`ceil:${profile.firstName}:${profile.lastName}:${key}`) % 1000) / 1000 - 0.5) * 8;
  const keyBonus = w >= 2 ? 12 : w >= 1 ? 9 : 5;
  return clamp(Math.round(adult + keyBonus + (talent - 1) * 45 + noise), 35, 96);
}

/** Facteur de marge : rendements décroissants près du plafond, lent au-delà. */
export function marginFactor(value, ceiling) {
  const room = ceiling - value;
  if (room <= 0) return 0.1;
  return clamp(0.18 + room / 16, 0.2, 1.3);
}

/** Multiplicateur lié à la note du match (un mauvais match fait progresser, moins). */
export function ratingMultiplier(rating) { return clamp(0.45 + (rating - 4) * 0.16, 0.4, 1.45); }

/** Multiplicateur lié à la qualité d'une séance (score 0–1). */
export function sessionMultiplier(score) { return clamp(0.5 + score * 0.75, 0.45, 1.25); }

/** Magasin d'expérience d'un joueur : { skills, sxp, log }. */
export function createStore(skills) {
  return { skills: { ...skills }, sxp: Object.fromEntries(Object.keys(skills).map((k) => [k, 0])), log: [] };
}

/**
 * Attribue l'expérience d'une source (match, séance…).
 * raw : { habilité: points bruts } ; ctx : { key, mult, age, talent, profile }.
 * Retourne le détail par habilité et les points gagnés, ou null si la source
 * a déjà été créditée.
 */
export function grantXp(store, raw, { key, mult = 1, age = 16, profile }) {
  if (!key) throw new Error('Source d’expérience sans clé');
  if (store.log.some((x) => x.key === key)) return null;
  const fam = profile.family;
  const allowed = new Set(skillsFor(fam));
  const aF = ageFactor(age), tF = profile.talent ?? 1;
  const detail = [];
  let total = 0;
  for (const [k, pts] of Object.entries(raw)) {
    if (!allowed.has(k) || !(pts > 0)) continue;
    const before = store.skills[k], beforeXp = store.sxp[k] || 0;
    const ceil = ceilingOf(profile, k);
    let gained = 0, ups = 0, xp = beforeXp;
    // Le gain est calculé par tranche : la marge diminue à chaque point gagné.
    let rest = pts * mult * aF * tF;
    let v = before;
    while (rest > 1e-6 && v < SKILL_MAX) {
      const f = marginFactor(v, ceil);
      const need = (100 - xp) / f; // points bruts nécessaires pour finir la jauge
      if (rest >= need) { rest -= need; gained += 100 - xp; xp = 0; v++; ups++; }
      else { xp += rest * f; gained += rest * f; rest = 0; }
    }
    if (v >= SKILL_MAX) xp = 0;
    store.skills[k] = v; store.sxp[k] = Math.round(xp * 10) / 10;
    total += gained;
    detail.push({ k, before, after: v, beforeXp: Math.round(beforeXp), afterXp: Math.round(xp), gained: Math.round(gained * 10) / 10, ups });
  }
  detail.sort((a, b) => b.gained - a.gained);
  const entry = { key, mult: Math.round(mult * 100) / 100, total: Math.round(total), ups: detail.filter((d) => d.ups > 0).map((d) => ({ k: d.k, to: d.after })) };
  store.log.push(entry);
  return { ...entry, detail };
}

/** Points bruts d'expérience d'un match, à partir du relevé d'actions et de l'évaluation. */
export function matchRawXp(ledger, report, fam) {
  const raw = { ...ledger.raw };
  const add = (k, v) => { raw[k] = (raw[k] || 0) + v; };
  const f = clamp((report.minutes || 0) / 90, 0, 1);
  const sub = report.subscores || {};
  // Travail sans ballon : placement, mouvement, volume de course (sur le temps joué).
  const placement = sub.placement != null ? sub.placement / 10 : 0.6;
  if (fam === 'GK') { add('positioning', 9 * f * placement); add('concentration', 6 * f); add('anticipation', 3 * f * placement); }
  else {
    add('positioning', (fam === 'CB' || fam === 'DM' || fam === 'FB' ? 8 : 4) * f * placement);
    if (sub.mouvement != null) add('anticipation', 7 * f * (sub.mouvement / 10));
    add('stamina', 7 * f * (ledger.effort ?? 0.6));
    add('concentration', 4 * f + (report.minutes >= 80 ? 2 : 0));
  }
  if (ledger.sprint > 0) { add('pace', Math.min(6, ledger.sprint * 0.5)); add('accel', Math.min(5, ledger.sprint * 0.4)); }
  return raw;
}
