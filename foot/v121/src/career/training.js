// Programmes d'entraînement (V1.2).
//
// Le joueur choisit les habilités qu'il veut développer (une à trois) :
//  - programme recommandé par le coach (selon ses manques et le poste) ;
//  - programme personnalisé ;
//  - semaine express : le programme par défaut enregistré, appliqué
//    automatiquement en tenant compte de la fatigue, des pépins et de la
//    récupération nécessaire.
// Chaque séance cible une habilité et prend une forme différente selon la
// semaine (atelier joué dans le moteur, ou travail athlétique simulé), pour
// éviter de répéter le même exercice.
import { createRng, hashSeed } from '../core/rng.js';
import { SKILLS, skillsFor, groupOf } from './skills.js';
import { TEMPLATES } from './drills.js';

/** Ateliers (moteur) qui travaillent chaque habilité, par ordre de pertinence. */
export const SKILL_DRILLS = {
  firstTouch: ['receiveTurn', 'holdUp', 'rondo', 'distribution'],
  dribbling: ['takeOn', 'finishing', 'receiveTurn'],
  shortPassing: ['rondo', 'distribution', 'finalPass'],
  longPassing: ['switchPlay', 'distribution'],
  crossing: ['fbCross', 'takeOn'],
  weakFoot: ['rondo', 'finishing', 'distribution'],
  finishing: ['finishing', 'stCross', 'volleyCross'],
  longShots: ['longShot'],
  volleys: ['volleyCross', 'stCross'],
  heading: ['stCross', 'gkCross'],
  tackling: ['duel', 'stepOut', 'pressHigh'],
  marking: ['stepOut', 'farPost', 'duel', 'trackBack'],
  interceptions: ['readPass', 'screen'],
  positioning: ['farPost', 'screen', 'buildUp', 'gkCross', 'gkShot', 'readPass'],
  anticipation: ['readPass', 'runTiming', 'gkSweep', 'gkShot', 'lateRun'],
  vision: ['finalPass', 'switchPlay', 'runTiming'],
  concentration: ['farPost', 'screen', 'gkShot', 'trackBack'],
  composure: ['finishing', 'receiveTurn', 'gk1v1', 'distribution'],
  creativity: ['finalPass', 'takeOn', 'rondo'],
  reflexes: ['gkShot', 'gk1v1'],
  diving: ['gkShot'],
  gkRushing: ['gk1v1', 'gkSweep'],
  handling: ['gkCross', 'gkShot'],
  kicking: ['distribution'],
};

/**
 * Ateliers adaptés à chaque poste : pertinents pour le poste ET vérifiés dans
 * le moteur (la situation se présente avec au moins deux options, sur les
 * quatre variantes de mise en place ; voir tests/v12.test.js).
 */
export const FAMILY_DRILLS = {
  GK: ['gk1v1', 'gkSweep', 'gkShot', 'gkCross', 'distribution'],
  CB: ['duel', 'gkCross', 'distribution', 'stepOut', 'receiveTurn', 'switchPlay', 'readPass', 'rondo'],
  FB: ['duel', 'fbCross', 'overlap', 'farPost', 'receiveTurn', 'rondo', 'switchPlay', 'readPass', 'takeOn'],
  DM: ['distribution', 'pressHigh', 'screen', 'buildUp', 'receiveTurn', 'rondo', 'switchPlay', 'longShot', 'readPass'],
  CM: ['distribution', 'finishing', 'pressHigh', 'screen', 'lateRun', 'receiveTurn', 'rondo', 'switchPlay', 'longShot', 'volleyCross', 'readPass', 'finalPass'],
  AM: ['finishing', 'finalPass', 'runTiming', 'pressHigh', 'lateRun', 'receiveTurn', 'rondo', 'longShot', 'volleyCross', 'takeOn', 'holdUp'],
  W: ['takeOn', 'finishing', 'fbCross', 'runTiming', 'trackBack', 'receiveTurn', 'rondo', 'longShot', 'finalPass'],
  ST: ['finishing', 'holdUp', 'runTiming', 'stCross', 'pressHigh', 'receiveTurn', 'longShot', 'volleyCross', 'finalPass', 'takeOn'],
};

export function drillsFor(skill, fam) {
  const fit = FAMILY_DRILLS[fam] || [];
  const direct = (SKILL_DRILLS[skill] || []).filter((t) => fit.includes(t) && TEMPLATES[t]);
  if (direct.length) return direct;
  // Sinon : les ateliers du poste qui sollicitent naturellement l'habilité.
  return fit.filter((t) => (NATURAL[t] || []).includes(skill) && TEMPLATES[t]);
}

/** Travail athlétique (séances simulées) : plusieurs formes par habilité. */
export const ATHLETIC = {
  pace: ['Sprints de 30 m départ lancé', 'Courses en côte', 'Relais de vitesse en opposition'],
  accel: ['Départs arrêtés sur signal', 'Démarrages en réaction (5–10 m)', 'Traîneau léger'],
  stamina: ['Fractionné 30/30', 'Jeu réduit à haute intensité', 'Footing long en aisance'],
  strength: ['Gainage et renforcement', 'Duels d’épaule', 'Musculation au poids du corps'],
  agility: ['Échelle de rythme et appuis', 'Slaloms courts', 'Changements de direction en réaction'],
  jumping: ['Pliométrie', 'Têtes en extension', 'Sauts sur haies basses'],
};

/** Travail spécifique (séances simulées) pour les habilités sans atelier jouable au poste. */
export const SPECIFIC = {
  crossing: ['Centres en série depuis les deux côtés', 'Centres en retrait après une course'],
  finishing: ['Frappes en série face au gardien', 'Finition en une touche après une remise'],
  longShots: ['Frappes aux 25 mètres', 'Frappes après conduite de balle'],
  volleys: ['Reprises de volée sur ballons lancés', 'Demi-volées après un contrôle de la poitrine'],
  heading: ['Jeu de tête offensif et défensif', 'Duels aériens sur ballons longs'],
  marking: ['Marquage individuel en espace réduit', 'Suivre les appels dans la surface'],
  interceptions: ['Couper les lignes de passe en infériorité', 'Jeu réduit « interdiction de passer entre les plots »'],
  positioning: ['Placement de la ligne avec l’entraîneur', 'Travail vidéo du placement'],
  concentration: ['Exercices de réaction en fin de séance', 'Jeu à consignes changeantes'],
  vision: ['Jeu réduit à deux touches, tête haute', 'Analyse vidéo des solutions de passe'],
  creativity: ['Jeu libre à thème « solution inattendue »', 'Défis techniques en petit espace'],
  longPassing: ['Jeu long vers une cible', 'Renversements en série'],
  tackling: ['Tacles et timing sur mannequins', 'Duels un contre un en couloir'],
};

/** Habilités sollicitées en plus par chaque atelier (le reste de l'expérience). */
export const NATURAL = {
  duel: ['tackling', 'marking', 'agility'], gk1v1: ['gkRushing', 'reflexes', 'composure'], gkCross: ['handling', 'jumping', 'positioning'],
  distribution: ['shortPassing', 'longPassing', 'kicking', 'composure'], finishing: ['finishing', 'composure', 'dribbling'], takeOn: ['dribbling', 'agility', 'crossing'],
  fbCross: ['crossing', 'weakFoot'], holdUp: ['strength', 'firstTouch', 'shortPassing'], finalPass: ['vision', 'creativity', 'shortPassing'],
  runTiming: ['anticipation', 'accel', 'pace'], stCross: ['heading', 'jumping', 'finishing'], pressHigh: ['stamina', 'anticipation', 'tackling'],
  screen: ['interceptions', 'positioning', 'concentration'], buildUp: ['positioning', 'shortPassing', 'vision'], lateRun: ['anticipation', 'finishing', 'stamina'],
  gkSweep: ['gkRushing', 'anticipation', 'pace'], stepOut: ['tackling', 'anticipation', 'marking'], overlap: ['stamina', 'pace', 'crossing'],
  farPost: ['positioning', 'concentration', 'marking'], trackBack: ['stamina', 'marking', 'pace'],
  receiveTurn: ['firstTouch', 'agility', 'composure'], rondo: ['shortPassing', 'firstTouch', 'weakFoot'], switchPlay: ['longPassing', 'vision'],
  longShot: ['longShots', 'composure'], volleyCross: ['volleys', 'finishing'], readPass: ['interceptions', 'anticipation'], gkShot: ['reflexes', 'diving', 'handling'],
};

/** Programme par défaut d'un joueur (avant tout réglage). */
export function defaultProgram(fam, advised) {
  return { mode: 'coach', skills: advised.slice(0, 3), intensity: 'auto' };
}

/** Normalise une liste d'habilités choisies (1 à 3, valides pour le poste, sans doublon). */
export function cleanSkills(list, fam) {
  const ok = new Set(skillsFor(fam));
  return [...new Set((list || []).filter((k) => ok.has(k)))].slice(0, 3);
}

/**
 * Séances de la semaine selon le programme. Trois créneaux : deux ateliers
 * ciblés et une opposition. La forme de chaque séance tourne d'une semaine à
 * l'autre (atelier, variante, travail athlétique).
 */
export function buildSessions(seed, week, fam, program, days) {
  const rng = createRng(hashSeed(`sessions:${seed}:${week}`));
  const skills = program.skills.length ? program.skills : skillsFor(fam).slice(0, 1);
  const out = [];
  for (let i = 0; i < 3; i++) {
    const skill = skills[(i + week - 1) % skills.length];
    if (i === 2) {
      out.push({ day: days[i], kind: 'opposition', skill, templateId: null, variant: 0, title: 'Opposition à thème', form: `Match à thème : ${SKILLS[skill].label.toLowerCase()}`, intensity: 'normale', done: false });
      continue;
    }
    const drills = drillsFor(skill, fam);
    if (!drills.length) {
      const ath = !!ATHLETIC[skill];
      const forms = ATHLETIC[skill] || SPECIFIC[skill] || ['Travail spécifique avec un adjoint'];
      out.push({ day: days[i], kind: ath ? 'athletic' : 'specific', skill, templateId: null, variant: 0, title: ath ? 'Préparation athlétique' : 'Travail spécifique', form: forms[(week + i) % forms.length], intensity: 'normale', done: false });
      continue;
    }
    const templateId = drills[(week + i + rng.int(0, 1)) % drills.length];
    const variant = (week * 3 + i + rng.int(0, 2)) % 4;
    out.push({ day: days[i], kind: groupOf(fam, skill).id === 'mentale' || groupOf(fam, skill).id === 'defensive' ? 'tactic' : 'tech', skill, templateId, variant, title: TEMPLATES[templateId].title, form: VARIANT_LABEL[variant], intensity: 'normale', done: false });
  }
  return out;
}

export const VARIANT_LABEL = ['Mise en place de base', 'Variante : côté opposé', 'Variante : plus de pression', 'Variante : espace réduit'];

/**
 * Points bruts d'une séance : l'habilité ciblée d'abord, puis les autres
 * habilités du programme et celles que l'atelier sollicite naturellement.
 */
export function sessionRawXp(session, program, fam, base) {
  const allowed = new Set(skillsFor(fam));
  const raw = {};
  const add = (k, v) => { if (allowed.has(k)) raw[k] = (raw[k] || 0) + v; };
  add(session.skill, base * 0.55);
  const others = program.skills.filter((k) => k !== session.skill);
  for (const k of others) add(k, (base * 0.15) / others.length);
  const nat = session.templateId ? (NATURAL[session.templateId] || []) : session.kind === 'opposition' ? oppositionSkills(fam) : [];
  const natOk = nat.filter((k) => allowed.has(k) && k !== session.skill);
  const share = others.length ? 0.3 : 0.45;
  for (const k of natOk) add(k, (base * share) / natOk.length);
  if (!natOk.length) add(session.skill, base * share);
  return raw;
}

function oppositionSkills(fam) {
  return { GK: ['reflexes', 'positioning', 'handling'], CB: ['tackling', 'heading', 'positioning'], FB: ['stamina', 'crossing', 'marking'], DM: ['interceptions', 'shortPassing', 'positioning'],
    CM: ['shortPassing', 'stamina', 'vision'], AM: ['vision', 'firstTouch', 'creativity'], W: ['dribbling', 'pace', 'crossing'], ST: ['finishing', 'anticipation', 'strength'] }[fam] || ['stamina'];
}

/**
 * Semaine express : intensité de chaque séance selon l'état du joueur, et
 * récupération imposée si nécessaire (aucune séance intense sur un joueur usé
 * ou touché).
 */
export function expressIntensity(me, idx, pref = 'auto') {
  if (me.injured) return 'recup';
  if (me.fatigue >= 66) return 'recup';
  if (pref !== 'auto') return pref === 'intense' && me.fatigue > 45 ? 'normale' : pref;
  if (me.fatigue >= 52) return idx === 2 ? 'recup' : 'normale';
  if (me.fatigue <= 25) return 'intense';
  return 'normale';
}
