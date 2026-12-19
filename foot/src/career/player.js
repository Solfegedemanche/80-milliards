// Création du joueur (Carrière libre).
//
// Un profil est une donnée pure (sérialisable) : identité, apparence, poste,
// profil de jeu (archétype), aptitudes réparties à somme nulle. Les attributs
// moteur en sont dérivés de façon déterministe par buildAttributes(), si bien
// qu'un profil sauvegardé se reconstruit à l'identique.
import { PROFILES } from '../data/teams.js';
import { POSITIONS } from '../roles/roles.js';
import { SKILLS, SKILL_WEIGHTS, skillsFromAttrs, traitsFromAttrs, engineAttrs, skillsFor, TRAIT_LABELS } from './skills.js';
import { completeAttrs } from '../engine/attrs.js';
import { hashSeed } from '../core/rng.js';

/** Niveau d'un jeune de 15–16 ans en détection : profil type du poste − 12. */
export const YOUTH_OFFSET = -12;

/** Libellés : habilités (V1.2), traits, et anciens attributs (sauvegardes V1–V1.1). */
export const ATTR_LABELS = {
  passing: 'Passe', technique: 'Technique', decisions: 'Décisions',
  ...Object.fromEntries(Object.entries(SKILLS).map(([k, v]) => [k, v.label])),
  ...TRAIT_LABELS,
};
/** Âge de départ des nouvelles carrières (V1.2). Les carrières à 15 ans restent valides. */
export const START_AGE = 16;
const GK_ONLY = new Set(['reflexes', 'handling', 'diving', 'gkRushing']);

export const NATIONALITIES = [
  { id: 'FR', label: 'France', colors: ['#2a4fa8', '#f4f4f4', '#d8343e'] },
  { id: 'BE', label: 'Belgique', colors: ['#1d1d1d', '#f2c230', '#d8343e'] },
  { id: 'CH', label: 'Suisse', colors: ['#d8343e', '#f4f4f4', '#d8343e'] },
  { id: 'CA', label: 'Canada', colors: ['#d8343e', '#f4f4f4', '#d8343e'] },
  { id: 'SN', label: 'Sénégal', colors: ['#21a05a', '#f2c230', '#d8343e'] },
  { id: 'CI', label: 'Côte d’Ivoire', colors: ['#f08a24', '#f4f4f4', '#21a05a'] },
  { id: 'CM', label: 'Cameroun', colors: ['#21a05a', '#d8343e', '#f2c230'] },
  { id: 'ML', label: 'Mali', colors: ['#21a05a', '#f2c230', '#d8343e'] },
  { id: 'MA', label: 'Maroc', colors: ['#c1272d', '#1f7a3a', '#c1272d'] },
  { id: 'DZ', label: 'Algérie', colors: ['#1f7a3a', '#f4f4f4', '#d8343e'] },
  { id: 'TN', label: 'Tunisie', colors: ['#d8343e', '#f4f4f4', '#d8343e'] },
  { id: 'PT', label: 'Portugal', colors: ['#1f7a3a', '#d8343e', '#d8343e'] },
  { id: 'ES', label: 'Espagne', colors: ['#c1272d', '#f2c230', '#c1272d'] },
  { id: 'IT', label: 'Italie', colors: ['#1f9a52', '#f4f4f4', '#d8343e'] },
  { id: 'HT', label: 'Haïti', colors: ['#1f3e9a', '#1f3e9a', '#d8343e'] },
  { id: 'CD', label: 'RD Congo', colors: ['#2e7dd6', '#f2c230', '#d8343e'] },
];

export const LOOKS = {
  skin: ['#f3d2b6', '#e2b48f', '#c98e62', '#a56a43', '#7a4a2c', '#53311d'],
  hairStyle: [
    { id: 'ras', label: 'Rasé' }, { id: 'court', label: 'Court' }, { id: 'boucles', label: 'Boucles' },
    { id: 'tresses', label: 'Tresses' }, { id: 'long', label: 'Mi-long' }, { id: 'crete', label: 'Crête' },
  ],
  hairColor: ['#1b1410', '#3b2516', '#6b4424', '#a8743c', '#d9b26a', '#b5482a'],
};

export const HEIGHT_RANGE = { min: 158, max: 196 };

/** Profils de jeu par famille : chacun décale quelques attributs (somme ≈ 0). */
export const ARCHETYPES = {
  GK: [
    { id: 'ligne', label: 'Gardien de ligne', text: 'Réflexes et détente, à l’aise sur sa ligne ; moins décisif dans les airs et au pied.', mods: { reflexes: 6, diving: 5, composure: 2, handling: -2, kicking: -5, pace: -3, strength: -3 } },
    { id: 'libero', label: 'Gardien libéro', text: 'Lit la profondeur et relance proprement ; plus fragile sur les frappes à bout portant.', mods: { kicking: 7, pace: 5, decisions: 3, passing: 3, reflexes: -5, diving: -4, strength: -3, handling: -2 } },
    { id: 'surface', label: 'Gardien de surface', text: 'Domine sa surface et capte les centres ; moins vif sur sa ligne.', mods: { handling: 6, strength: 5, aggression: 3, positioning: 2, diving: -4, pace: -4, kicking: -3, reflexes: -3 } },
  ],
  CB: [
    { id: 'stoppeur', label: 'Stoppeur', text: 'Duels, jeu de tête et agressivité ; relance simple.', mods: { strength: 5, heading: 5, tackling: 3, aggression: 4, passing: -5, vision: -4, technique: -4, pace: -2, composure: -2 } },
    { id: 'relanceur', label: 'Défenseur relanceur', text: 'Première relance et sang-froid ; moins dominant dans les duels.', mods: { passing: 6, vision: 4, technique: 4, composure: 3, strength: -4, heading: -4, aggression: -4, tackling: -3, marking: -2 } },
    { id: 'couvreur', label: 'Couvreur', text: 'Vitesse et lecture pour couvrir la profondeur ; moins puissant.', mods: { pace: 6, accel: 4, positioning: 3, decisions: 2, strength: -5, heading: -4, aggression: -3, passing: -3 } },
  ],
  FB: [
    { id: 'offensif', label: 'Latéral offensif', text: 'Centres et percussion ; moins rigoureux à la récupération.', mods: { crossing: 6, dribbling: 4, accel: 2, workRate: 2, marking: -5, tackling: -4, positioning: -3, heading: -2 } },
    { id: 'defensif', label: 'Latéral défensif', text: 'Duels et placement ; peu d’apport offensif.', mods: { tackling: 5, marking: 5, positioning: 3, strength: 2, crossing: -5, dribbling: -4, vision: -3, finishing: -3 } },
    { id: 'piston', label: 'Piston endurant', text: 'Volume de jeu et répétition des efforts ; technique moyenne.', mods: { stamina: 7, workRate: 5, pace: 2, technique: -4, composure: -3, vision: -3, dribbling: -4 } },
  ],
  DM: [
    { id: 'recuperateur', label: 'Récupérateur', text: 'Tacles, interceptions, agressivité ; distribution courte.', mods: { tackling: 6, aggression: 4, workRate: 3, marking: 2, vision: -5, passing: -4, technique: -3, composure: -3 } },
    { id: 'regulateur', label: 'Régulateur', text: 'Oriente le jeu, voit avant les autres ; moins impactant dans les duels.', mods: { passing: 6, vision: 6, composure: 2, tackling: -4, strength: -4, aggression: -4, marking: -2 } },
    { id: 'sentinelle', label: 'Sentinelle', text: 'Placement et couverture de l’axe ; peu de projection.', mods: { positioning: 6, decisions: 4, marking: 2, dribbling: -5, finishing: -4, accel: -3 } },
  ],
  CM: [
    { id: 'boxtobox', label: 'Box-to-box', text: 'Volume, puissance, présence dans les deux surfaces ; moins fin techniquement.', mods: { stamina: 5, workRate: 4, strength: 3, tackling: 2, vision: -5, technique: -4, composure: -3, crossing: -2 } },
    { id: 'organisateur', label: 'Organisateur', text: 'Passe et vision ; moins présent à la récupération.', mods: { passing: 6, vision: 5, technique: 3, tackling: -5, stamina: -3, strength: -3, aggression: -3 } },
    { id: 'projection', label: 'Relayeur de projection', text: 'Courses vers la surface et frappe ; replacement plus lent.', mods: { finishing: 6, accel: 3, dribbling: 3, positioning: -4, marking: -4, tackling: -4 } },
  ],
  AM: [
    { id: 'meneur', label: 'Meneur de jeu', text: 'Vision et dernière passe ; peu de vitesse et d’impact physique.', mods: { vision: 6, passing: 6, composure: 2, pace: -5, strength: -4, workRate: -3, accel: -2 } },
    { id: 'second', label: 'Second attaquant', text: 'Appels et finition entre les lignes ; moins créatif dans la passe.', mods: { finishing: 6, positioning: 4, accel: 2, vision: -4, passing: -4, crossing: -4 } },
    { id: 'dribbleur', label: 'Dribbleur', text: 'Élimine en un contre un ; choix parfois tardifs.', mods: { dribbling: 7, technique: 4, accel: 2, decisions: -5, passing: -3, workRate: -3, strength: -2 } },
  ],
  W: [
    { id: 'debordement', label: 'Ailier de débordement', text: 'Vitesse et centres depuis la ligne ; frappe moyenne.', mods: { pace: 4, crossing: 6, accel: 2, finishing: -5, composure: -3, strength: -2, vision: -2 } },
    { id: 'interieur', label: 'Ailier intérieur', text: 'Repique dans l’axe pour frapper ; centre moins précis.', mods: { finishing: 6, dribbling: 3, technique: 2, crossing: -5, stamina: -3, workRate: -3 } },
    { id: 'travailleur', label: 'Ailier travailleur', text: 'Repli et pressing ; moins décisif dans le dernier geste.', mods: { workRate: 6, stamina: 4, tackling: 4, finishing: -4, dribbling: -4, technique: -3, composure: -3 } },
  ],
  ST: [
    { id: 'renard', label: 'Renard des surfaces', text: 'Placement et finition ; peu de jeu dos au but.', mods: { finishing: 5, positioning: 5, composure: 3, strength: -4, heading: -3, passing: -3, workRate: -3 } },
    { id: 'pivot', label: 'Attaquant pivot', text: 'Jeu de tête, protection, remises ; peu de profondeur.', mods: { strength: 6, heading: 6, passing: 2, pace: -5, accel: -4, dribbling: -3, finishing: -2 } },
    { id: 'profondeur', label: 'Attaquant de profondeur', text: 'Vitesse et appels dans le dos ; moins à l’aise dans les duels.', mods: { pace: 6, accel: 5, stamina: 2, strength: -5, heading: -4, composure: -2, passing: -2 } },
  ],
};

/** Aptitudes réglables à la création (somme nulle, de −2 à +2). */
export const APTITUDES = {
  outfield: [
    { id: 'vitesse', label: 'Vitesse', attrs: ['pace', 'accel', 'agility'] },
    { id: 'physique', label: 'Physique', attrs: ['strength', 'stamina', 'jumping'] },
    { id: 'technique', label: 'Technique', attrs: ['firstTouch', 'dribbling', 'shortPassing'] },
    { id: 'lecture', label: 'Lecture du jeu', attrs: ['anticipation', 'positioning', 'vision'] },
    { id: 'defense', label: 'Défense', attrs: ['tackling', 'marking', 'interceptions'] },
    { id: 'attaque', label: 'Attaque', attrs: ['finishing', 'crossing', 'composure'] },
  ],
  GK: [
    { id: 'reflexes', label: 'Réflexes', attrs: ['reflexes'] },
    { id: 'prise', label: 'Prise de balle', attrs: ['handling'] },
    { id: 'placement', label: 'Placement', attrs: ['positioning', 'anticipation'] },
    { id: 'pied', label: 'Relance', attrs: ['kicking', 'shortPassing'] },
    { id: 'detente', label: 'Plongeon et sorties', attrs: ['diving', 'gkRushing'] },
    { id: 'mental', label: 'Mental', attrs: ['composure', 'concentration'] },
  ],
};
/** Anciennes clés des profils de jeu (V1) → habilités. */
const MOD_MAP = {
  passing: [['shortPassing', 0.8], ['longPassing', 0.7]],
  technique: [['firstTouch', 0.8], ['agility', 0.35]],
  decisions: [['anticipation', 0.8], ['concentration', 0.5]],
};
/** Touches propres à chaque profil de jeu sur les nouvelles habilités (somme ≈ 0). */
const ARCH_EXTRA = {
  ligne: { jumping: 2, gkRushing: -3 }, libero: { gkRushing: 5, kicking: 1, longPassing: 2 }, surface: { jumping: 4, gkRushing: 2 },
  stoppeur: { jumping: 3, interceptions: -1, creativity: -2 }, relanceur: { longPassing: 3, creativity: 2, jumping: -3 }, couvreur: { anticipation: 3, interceptions: 2, jumping: -3 },
  offensif: { weakFoot: 2, agility: 2, interceptions: -3 }, defensif: { interceptions: 3, concentration: 2, creativity: -3 }, piston: { concentration: 2, agility: -1 },
  recuperateur: { interceptions: 4, creativity: -3 }, regulateur: { longPassing: 4, creativity: 2, interceptions: -3 }, sentinelle: { interceptions: 3, concentration: 3, creativity: -3 },
  boxtobox: { jumping: 2, longShots: 2, creativity: -3 }, organisateur: { longPassing: 4, creativity: 3, jumping: -3 }, projection: { longShots: 3, volleys: 2, concentration: -3 },
  meneur: { creativity: 5, longPassing: 2, jumping: -4 }, second: { volleys: 3, anticipation: 3, longPassing: -3 }, dribbleur: { agility: 5, creativity: 2, concentration: -4 },
  debordement: { weakFoot: 2, agility: 2, longShots: -3 }, interieur: { longShots: 4, agility: 1, weakFoot: -3 }, travailleur: { interceptions: 3, concentration: 2, creativity: -3 },
  renard: { volleys: 4, anticipation: 3, longShots: -3 }, pivot: { jumping: 5, volleys: 1, agility: -4 }, profondeur: { anticipation: 3, agility: 2, jumping: -3 },
};
export const APT_RANGE = 2;
/** Points d'attribut par cran d'aptitude, répartis sur les attributs liés. */
export const APT_POINTS = 3;

export const NUMBERS = { GK: 16, CB: 5, LB: 3, RB: 2, DM: 6, CM: 8, AM: 10, LW: 11, RW: 7, ST: 9 };

export const familyOfPosition = (posId) => POSITIONS[posId].family;
export const aptitudeSet = (posId) => (familyOfPosition(posId) === 'GK' ? APTITUDES.GK : APTITUDES.outfield);

const clampAttr = (v) => Math.max(20, Math.min(92, Math.round(v)));

/** Profil vide, prêt à être rempli par l'assistant de création. */
export function defaultProfile() {
  return {
    v: 2,
    firstName: '', lastName: '', nationality: 'FR', age: START_AGE,
    look: { skin: 2, hairStyle: 'court', hairColor: 0 },
    height: 176, foot: 'droit',
    position: 'CM', archetype: 'boxtobox',
    aptitudes: Object.fromEntries(APTITUDES.outfield.map((a) => [a.id, 0])),
  };
}

/** Change le poste : archétype et aptitudes sont remis à des valeurs valides. */
export function withPosition(profile, posId) {
  const fam = familyOfPosition(posId);
  const sameSet = (familyOfPosition(profile.position) === 'GK') === (fam === 'GK');
  const archetype = ARCHETYPES[fam].some((a) => a.id === profile.archetype) ? profile.archetype : ARCHETYPES[fam][0].id;
  const aptitudes = sameSet ? { ...profile.aptitudes } : Object.fromEntries(aptitudeSet(posId).map((a) => [a.id, 0]));
  return { ...profile, position: posId, archetype, aptitudes };
}

export const aptitudeBalance = (profile) => Object.values(profile.aptitudes).reduce((a, b) => a + b, 0);

/**
 * Ajuste une aptitude d'un cran (+1 / −1). Le budget est à somme nulle :
 * monter une aptitude n'est possible que si une autre a été baissée.
 */
export function stepAptitude(profile, id, delta) {
  const cur = profile.aptitudes[id] ?? 0;
  const next = cur + delta;
  if (next > APT_RANGE || next < -APT_RANGE) return profile;
  const bal = aptitudeBalance(profile);
  if (delta > 0 && bal >= 0) return profile;
  return { ...profile, aptitudes: { ...profile.aptitudes, [id]: next } };
}

/** Effets de la taille (référence 176 cm à 15–16 ans). */
function heightMods(height, fam) {
  const d = (height - 176) / 10; // ≈ −1.8 … +2
  const m = { heading: 4 * d, strength: 3 * d, jumping: 2 * d, pace: -1.5 * d, accel: -2.5 * d, agility: -2.5 * d, dribbling: -1.5 * d };
  if (fam === 'GK') Object.assign(m, { handling: 3 * d, diving: 2 * d, reflexes: -1 * d, agility: -1.5 * d });
  return m;
}

/** Habilités de référence d'un jeune du poste (avant profil, taille et aptitudes). */
export function youthBase(fam) {
  const base = completeAttrs(PROFILES[fam]);
  const out = {};
  for (const [k, v] of Object.entries(base)) out[k] = GK_ONLY.has(k) && fam !== 'GK' ? Math.min(v, 10) : v + YOUTH_OFFSET;
  return out;
}

/** Variation individuelle déterministe (pied faible, talent) tirée de l'identité. */
export function individuality(profile) {
  const h = hashSeed(`indiv:${profile.firstName}:${profile.lastName}:${profile.nationality}:${profile.position}`);
  const u1 = (h % 1000) / 1000, u2 = (Math.floor(h / 1000) % 1000) / 1000;
  return { weakFoot: Math.round((u1 - 0.5) * 16), talent: Math.round((0.88 + u2 * 0.28) * 100) / 100 };
}

/**
 * Habilités et traits du profil (déterministe). V1.2 : toutes les nouvelles
 * carrières démarrent à 16 ans ; une carrière créée à 15 ans garde son âge.
 */
export function buildSkills(profile) {
  const fam = familyOfPosition(profile.position);
  const arch = ARCHETYPES[fam].find((a) => a.id === profile.archetype) || ARCHETYPES[fam][0];
  const a = youthBase(fam);
  const ageMod = profile.age === 15 ? -1.5 : 1.5;
  for (const k of Object.keys(a)) if (!(GK_ONLY.has(k) && fam !== 'GK') && k !== 'weakFoot') a[k] += ageMod;
  const addMod = (k, v) => {
    if (MOD_MAP[k]) for (const [kk, f] of MOD_MAP[k]) a[kk] += v * f;
    else if (k in a) a[k] += v;
  };
  for (const [k, v] of Object.entries(arch.mods)) addMod(k, v);
  for (const [k, v] of Object.entries(ARCH_EXTRA[arch.id] || {})) a[k] += v;
  for (const [k, v] of Object.entries(heightMods(profile.height, fam))) a[k] += v;
  for (const apt of aptitudeSet(profile.position)) {
    const steps = profile.aptitudes[apt.id] || 0;
    if (!steps) continue;
    // Les 3 points par cran sont répartis sur les habilités liées (la première compte double).
    const w = apt.attrs.map((_, i) => (i === 0 ? 2 : 1));
    const tot = w.reduce((x, y) => x + y, 0);
    apt.attrs.forEach((k, i) => { a[k] += (steps * APT_POINTS * apt.attrs.length * w[i]) / tot; });
  }
  a.weakFoot = 45 + individuality(profile).weakFoot + (profile.aptitudes.technique || 0) * 2;
  const skills = {};
  for (const k of Object.keys(skillsFromAttrs({}, fam))) skills[k] = GK_ONLY.has(k) && fam !== 'GK' ? 10 : clampAttr(a[k]);
  const traits = { aggression: clampAttr(a.aggression), workRate: clampAttr(a.workRate) };
  return { skills, traits };
}

/** Attributs moteur dérivés du profil (déterministe). */
export function buildAttributes(profile) {
  const { skills, traits } = buildSkills(profile);
  return engineAttrs(skills, traits);
}

/**
 * Niveau général pondéré par les habilités clés du poste, exprimé autour de
 * 60 (jeune type du poste) pour rester comparable d'un poste à l'autre.
 * Accepte les anciens jeux d'attributs (sauvegardes V1–V1.1).
 */
export function overall(attrs, fam) {
  const a = completeAttrs(attrs);
  const w = SKILL_WEIGHTS[fam], base = youthBase(fam);
  let s = 0, t = 0;
  for (const [k, x] of Object.entries(w)) { s += (a[k] - base[k]) * x; t += x; }
  return Math.round(60 + s / t);
}

/** Potentiel (indicatif) : plus jeune = plus de marge. Ce n'est pas un score de recrutement. */
export function potentialBand(profile, ovr) {
  const extra = profile.age === 15 ? 3 : 0;
  // Les écarts de talent individuels élargissent ou resserrent la fourchette.
  return { low: ovr + 10 + extra, high: ovr + 22 + extra };
}

/** Forces et faiblesses, relatives au profil type d'un jeune du même poste. */
export function strengthsWeaknesses(attrs, fam, n = 3) {
  const a = completeAttrs(attrs);
  const base = youthBase(fam);
  const keys = [...new Set(Object.keys(SKILL_WEIGHTS[fam]).concat(['stamina', 'shortPassing', 'anticipation', 'strength', 'pace']))].filter((k) => skillsFor(fam).includes(k));
  const rel = keys.map((k) => ({ k, label: ATTR_LABELS[k], d: a[k] - base[k] }));
  rel.sort((x, y) => y.d - x.d);
  return {
    strengths: rel.filter((r) => r.d > 1.5).slice(0, n),
    weaknesses: rel.filter((r) => r.d < -1.5).slice(-n).reverse(),
  };
}

/** Vérifie un profil : retourne la liste des problèmes (vide si valide). */
export function validateProfile(p) {
  const errs = [];
  const nameOk = (s) => typeof s === 'string' && s.trim().length >= 2 && s.trim().length <= 20;
  if (!nameOk(p.firstName)) errs.push('Prénom : 2 à 20 caractères.');
  if (!nameOk(p.lastName)) errs.push('Nom : 2 à 20 caractères.');
  if (!NATIONALITIES.some((n) => n.id === p.nationality)) errs.push('Nationalité inconnue.');
  if (p.age !== 15 && p.age !== 16) errs.push('Âge : 15 ou 16 ans.');
  if (!(p.height >= HEIGHT_RANGE.min && p.height <= HEIGHT_RANGE.max)) errs.push('Taille hors limites.');
  if (p.foot !== 'droit' && p.foot !== 'gauche') errs.push('Pied fort : droit ou gauche.');
  if (!POSITIONS[p.position]) errs.push('Poste inconnu.');
  else {
    const fam = familyOfPosition(p.position);
    if (!ARCHETYPES[fam].some((a) => a.id === p.archetype)) errs.push('Profil de jeu incompatible avec le poste.');
    const set = aptitudeSet(p.position);
    for (const a of set) if (Math.abs(p.aptitudes?.[a.id] ?? 0) > APT_RANGE) errs.push(`Aptitude ${a.label} hors limites.`);
    if (aptitudeBalance(p) !== 0) errs.push('Les aptitudes doivent s’équilibrer (somme nulle).');
  }
  return errs;
}

/** Profil complet : ajoute attributs, niveau, forces/faiblesses, numéro. */
export function finalizeProfile(p) {
  const fam = familyOfPosition(p.position);
  const { skills, traits } = buildSkills(p);
  const attrs = engineAttrs(skills, traits);
  const ovr = overall(attrs, fam);
  return {
    ...p,
    v: 2,
    skills, traits, talent: individuality(p).talent,
    firstName: p.firstName.trim(), lastName: p.lastName.trim(),
    family: fam,
    number: NUMBERS[p.position],
    attrs, overall: ovr,
    potential: potentialBand(p, ovr),
    ...strengthsWeaknesses(attrs, fam),
  };
}

/** Profil aléatoire valide (pour « Surprends-moi » et les tests). */
export function randomProfile(rng, position) {
  const FIRST = ['Lenny', 'Soan', 'Ilan', 'Maël', 'Eliott', 'Nahel', 'Aaron', 'Tiago', 'Amine', 'Isaac', 'Nolan', 'Kaïs', 'Owen', 'Yacine', 'Raphaël', 'Bilal'];
  const LAST = ['Marceau', 'Diallo', 'Rivière', 'Kessler', 'Benali', 'Corbin', 'Mendy', 'Lacombe', 'Ferreira', 'Aubert', 'Haddad', 'Perrin', 'Keita', 'Rousset', 'Lambert', 'Serrano'];
  const pos = position || rng.pick(Object.keys(POSITIONS));
  let p = withPosition(defaultProfile(), pos);
  const fam = familyOfPosition(pos);
  p = {
    ...p,
    firstName: rng.pick(FIRST), lastName: rng.pick(LAST),
    nationality: rng.pick(NATIONALITIES).id, age: START_AGE,
    look: { skin: rng.int(0, LOOKS.skin.length - 1), hairStyle: rng.pick(LOOKS.hairStyle).id, hairColor: rng.int(0, LOOKS.hairColor.length - 1) },
    height: rng.int(fam === 'GK' || fam === 'CB' ? 178 : 164, fam === 'GK' || fam === 'CB' ? 194 : 186),
    foot: pos === 'LB' || pos === 'LW' ? 'gauche' : rng.chance(0.25) ? 'gauche' : 'droit',
    archetype: rng.pick(ARCHETYPES[fam]).id,
  };
  const ids = aptitudeSet(pos).map((a) => a.id);
  for (let i = 0; i < 3; i++) {
    const dn = rng.pick(ids);
    const tmp = stepAptitude(p, dn, -1);
    if (tmp === p) continue;
    const up = rng.pick(ids.filter((x) => x !== dn));
    const tmp2 = stepAptitude(tmp, up, +1);
    if (tmp2 !== tmp) p = tmp2;
  }
  return p;
}
