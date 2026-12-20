// Ateliers de la journée de détection (V1), joués dans le VRAI moteur de match.
//
// Un atelier place un petit nombre de joueurs (les autres sont retirés du
// terrain), donne le ballon, puis laisse la simulation produire la situation.
// La décision proposée est celle du match : elle est détectée par les mêmes
// règles (packs de poste, situations du latéral) et construite à partir du
// contexte réel. Le choix devient une intention ou une action moteur ; l'issue
// (duel, arrêt, hors-jeu, interception, but) est produite par la physique et
// les attributs.
//
// Deux usages :
//  - technique : on juge l'EXÉCUTION, sur l'issue réelle de la répétition ;
//  - lecture tactique : on juge la DÉCISION, en rejouant la même situation
//    avec chaque option sur plusieurs suites aléatoires (contrefactuel). La
//    note dépend des conséquences, du contexte et du placement, pas d'une
//    « bonne réponse » écrite à l'avance.
import { DT } from '../core/constants.js';

/** V1.2 : durée minimale d'action avant une décision détectée (s). */
export const MIN_LEAD = 1.0;
import { createRng, hashSeed } from '../core/rng.js';
import { uOf } from '../core/frame.js';
import { clamp } from '../core/vec.js';
import { Match } from '../engine/match.js';
import { gainPossession } from '../engine/actions.js';
import { listOptions, executeOption } from '../engine/ai/onball.js';
import { timeToReach } from '../engine/analysis.js';
import { HumanController, instinctOption } from '../control/human-controller.js';
import { SituationDirector } from '../control/situations.js';
import { familyOf, POSITIONS, positionSlot } from '../roles/roles.js';
import { roleBriefing } from '../roles/briefing.js';
import { PACKS } from '../roles/packs.js';

/** Équipes de la journée de détection : jeunes de 15–16 ans, niveau homogène. */
export const DETECTION_TEAMS = {
  home: { id: 'horizon', name: 'Sélection Horizon', short: 'HOR', city: 'Centre de détection', colors: { primary: '#7cf0c5', secondary: '#0b1a33', text: '#06141a' }, formation: '4-3-3', level: 60, style: 'balanced', instructions: { pressing: 0.55, lineHeight: 0.5, width: 0.62, tempo: 0.55 } },
  away: { id: 'rempart', name: 'Sélection Rempart', short: 'REM', city: 'Centre de détection', colors: { primary: '#ff8a5c', secondary: '#2a0f0a', text: '#1a0703' }, formation: '4-3-3', level: 60, style: 'balanced', instructions: { pressing: 0.5, lineHeight: 0.5, width: 0.6, tempo: 0.5 } },
};

const mirrorSlot = (id) => (id === 'LST' || id === 'RST' || /^(L|R)(B|CB|W|CM|DM|M)$/.test(id) ? (id[0] === 'L' ? 'R' : 'L') + id.slice(1) : id);

// ------------------------------------------------------------ ateliers
//
// Coordonnées dans le repère de l'équipe du joueur (u : distance à notre but,
// v : distance à notre touche gauche), écrites pour un joueur du côté gauche
// ou de l'axe ; elles sont retournées pour un joueur du côté droit.
// cast : 'ME' = joueur incarné ; 'H:xx' / 'A:xx' = partenaires / adversaires.

export const TEMPLATES = {
  duel: {
    title: 'Duel défensif', skill: 'Tacle, timing, orientation du porteur', judge: 'def', expect: ['DUEL_1V1', 'TWO_V_ONE', 'LAST_DEFENDER', 'CB_DUEL'],
    brief: 'Un attaquant vous défie balle au pied. Choisissez comment l’aborder : le duel est résolu par vos attributs et les siens.',
    cast: (fam) => (fam === 'CB'
      ? { ME: [27, 33], 'H:RCB': [23, 44], 'H:GK': [3, 34], 'A:ST': [39, 34, { ball: true, vel: [-3.5, 0] }], 'A:LW': [40, 52] }
      : { ME: [26, 9], 'H:LCB': [15, 26], 'H:GK': [3, 34], 'A:RW': [37, 9, { ball: true, vel: [-3.5, 0.3] }], 'A:ST': [28, 36] }),
  },
  gk1v1: {
    title: 'Face-à-face', skill: 'Sortie, angle, lecture du tireur', judge: 'gk', expect: ['GK_ONE_V_ONE'],
    brief: 'Un attaquant s’échappe seul vers votre but. Sortir, fermer l’angle ou rester sur votre ligne : la frappe et l’arrêt sont simulés.',
    cast: () => ({ ME: [2, 34], 'A:ST': [33, 37, { ball: true, vel: [-5, -0.4] }], 'H:LCB': [40, 30, { vel: [-5, 0] }] }),
  },
  gkCross: {
    title: 'Centre dans la surface', skill: 'Prise de balle, sortie aérienne, placement', judge: 'gk', expect: ['GK_CROSS', 'CB_BOX'],
    brief: 'Un ailier va centrer, deux attaquants attaquent la surface. Votre décision et le duel aérien sont résolus par le moteur.',
    cast: () => ({ ME: [2, 34], 'H:GK': [2, 34], 'H:LCB': [7, 31], 'H:RCB': [8, 40], 'H:RB': [14, 55], 'A:RW': [12, 61, { ball: true, hold: true }], 'A:ST': [11, 37], 'A:LW': [15, 27] }),
    script: [{ after: 'gate', at: 0.5, act: 'cross', by: 'A:RW' }],
  },
  distribution: {
    title: 'Relance sous pression', skill: 'Choix de passe, qualité de relance', judge: 'poss', onBall: true,
    brief: 'Vous avez le ballon, l’adversaire presse. Choisissez la relance : la passe est jouée et peut être interceptée.',
    cast: (fam) => {
      if (fam === 'GK') return { ME: [5, 34, { ball: true, hands: true }], 'H:LCB': [12, 20], 'H:RCB': [12, 48], 'H:LB': [27, 5], 'H:DM': [27, 34], 'H:ST': [62, 36], 'A:ST': [17, 30], 'A:LW': [22, 46], 'A:RW': [24, 18], 'A:LCM': [33, 37] };
      if (fam === 'CB') return { ME: [16, 26, { ball: true }], 'H:RCB': [15, 44], 'H:GK': [4, 34], 'H:LB': [30, 6], 'H:DM': [30, 34], 'H:LCM': [44, 24], 'H:ST': [70, 36], 'A:ST': [22, 30], 'A:RW': [27, 12], 'A:LCM': [35, 32], 'A:RCM': [40, 22] };
      return { ME: [40, 32, { ball: true }], 'H:LCB': [24, 26], 'H:RCB': [24, 42], 'H:LB': [40, 8], 'H:RCM': [50, 46], 'H:ST': [72, 36], 'H:LW': [68, 12], 'A:RCM': [44, 28], 'A:LCM': [36, 40], 'A:DM': [52, 34], 'A:ST': [33, 33] };
    },
  },
  finishing: {
    title: 'Devant le but', skill: 'Finition, sang-froid, dernier geste', judge: 'att', onBall: true,
    brief: 'Vous entrez dans la surface balle au pied, la défense revient. Frapper, éliminer ou servir un partenaire : le geste est joué par le moteur.',
    cast: (fam) => (fam === 'AM'
      ? { ME: [80, 36, { ball: true, vel: [3, 0] }], 'H:LW': [84, 16], 'H:ST': [90, 44], 'A:LCB': [91, 34], 'A:RCB': [89, 44], 'A:DM': [77, 31, { vel: [2, 0] }], 'A:GK': [102, 34] }
      : { ME: [82, 37, { ball: true, vel: [3, 0] }], 'H:LW': [85, 16], 'A:LCB': [90, 34], 'A:RCB': [88, 44], 'A:DM': [78, 31, { vel: [2, 0] }], 'A:GK': [102, 34] }),
  },
  takeOn: {
    title: 'Un contre un', skill: 'Dribble, vitesse, centre', judge: 'att', onBall: true,
    brief: 'Vous faites face au latéral adverse. Le dribble est un duel d’attributs ; le centre, une trajectoire réelle.',
    cast: () => ({ ME: [82, 8, { ball: true, vel: [2.5, 0] }], 'A:RB': [85, 9.5, { vel: [-0.5, 0] }], 'A:RCB': [93, 33], 'A:LCB': [95, 41], 'A:GK': [102, 34], 'H:ST': [89, 37, { run: true }], 'H:LCM': [74, 22], 'H:RW': [86, 54] }),
  },
  fbCross: {
    title: 'Le centre du latéral', skill: 'Qualité de centre, choix de la zone', judge: 'att', onBall: true,
    brief: 'Vous êtes monté jusqu’à la ligne de but adverse. Choisissez le centre ou la solution : la trajectoire est simulée.',
    cast: () => ({ ME: [86, 7, { ball: true }], 'A:LW': [80, 11], 'A:RB': [93, 12], 'A:LCB': [97, 33], 'A:RCB': [96, 41], 'A:GK': [102, 34], 'H:ST': [94, 35], 'H:RW': [92, 50], 'H:LCM': [80, 26] }),
  },
  holdUp: {
    title: 'Dos au but', skill: 'Jeu en appui, protection, remise', judge: 'att', onBall: true,
    brief: 'Vous venez de contrôler un long ballon, un défenseur dans le dos. Remiser, pivoter ou protéger : le duel est réel.',
    cast: () => ({ ME: [72, 34, { ball: true, vel: [-1.2, 0] }], 'H:LCM': [60, 27], 'H:LW': [72, 12], 'H:RCM': [62, 44], 'A:LCB': [74, 34.5, { vel: [-1, 0] }], 'A:RCB': [77, 43], 'A:DM': [65, 39], 'A:GK': [102, 34] }),
  },
  finalPass: {
    title: 'La dernière passe', skill: 'Vision, dosage, choix entre frappe et passe', judge: 'att', onBall: true,
    brief: 'Vous êtes face au jeu entre les lignes, vos attaquants s’activent. Le dosage et l’interception sont simulés.',
    cast: () => ({ ME: [70, 34, { ball: true }], 'H:ST': [80, 38, { run: true }], 'H:LW': [80, 12, { run: true }], 'H:RW': [80, 56], 'A:LCB': [84, 30], 'A:RCB': [84, 40], 'A:LB': [84, 12], 'A:DM': [75, 37], 'A:GK': [102, 34] }),
  },
  runTiming: {
    title: 'Le bon appel', skill: 'Timing, ligne de hors-jeu, espace', judge: 'move', expect: ['ST_RUN', 'W_RUN', 'AM_POCKET'],
    brief: 'Votre milieu lève la tête. Quel déplacement crée le plus de danger ? Le porteur décide lui-même de vous servir… ou non.',
    cast: (fam) => {
      const base = { 'A:LCB': [73, 30], 'A:RCB': [73, 42], 'A:LB': [72, 57], 'A:RB': [72, 13], 'A:DM': [58, 47], 'A:GK': [102, 34] };
      // Le porteur est pressé : il doit jouer vite, et choisit sa passe selon les appels.
      if (fam === 'W') return { ...base, ME: [70, 9, { vel: [2, 0] }], 'H:LCM': [52, 24, { ball: true }], 'H:ST': [70, 37], 'A:RCM': [55, 23.5, { vel: [-2, 0] }] };
      if (fam === 'AM') return { ...base, ME: [60, 40], 'H:LDM': [46, 30, { ball: true }], 'H:ST': [71, 36], 'H:LW': [70, 10], 'A:RCM': [49, 29.5, { vel: [-2, 0] }] };
      return { ...base, ME: [71, 36, { vel: [2, 0] }], 'H:LCM': [54, 30, { ball: true }], 'H:LW': [70, 10], 'H:RCM': [58, 48], 'A:RCM': [59, 27, { vel: [-1.5, 0] }] };
    },
  },
  stCross: {
    title: 'Attaquer le centre', skill: 'Placement dans la surface, jeu de tête', judge: 'move', expect: ['ST_CROSS', 'MID_LATE_RUN'],
    brief: 'Votre ailier va centrer. Choisissez votre zone : le centre, le duel aérien et la reprise sont simulés.',
    cast: (fam) => ({ ME: fam === 'ST' ? [84, 37] : [70, 30], 'H:LW': [88, 7, { ball: true, hold: true }], 'H:ST': fam === 'ST' ? undefined : [94, 36], 'A:RCB': [96, 33], 'A:LCB': [95, 40], 'A:RB': [90, 11], 'A:DM': [84, 30], 'A:GK': [102, 34] }),
    script: [{ after: 'decision', at: 1.2, act: 'cross', by: 'H:LW' }],
  },
  pressHigh: {
    title: 'Presser la relance', skill: 'Déclenchement et angle du pressing', judge: 'press', expect: ['ST_PRESS', 'MID_PRESS'],
    brief: 'Leur défenseur relance. Comment presser ? La relance adverse est jouée par l’IA, selon les solutions que vous lui laissez.',
    cast: (fam) => (fam === 'ST'
      ? { ME: [70, 37], 'A:LCB': [88, 40, { ball: true }], 'A:RCB': [88, 27], 'A:GK': [101, 34], 'A:DM': [76, 33], 'A:LB': [80, 58], 'H:LW': [72, 14], 'H:LCM': [62, 30] }
      : { ME: fam === 'AM' ? [60, 34] : [45, 34], 'A:RCM': [fam === 'AM' ? 67 : 53, 33, { ball: true, fresh: true, face: 0 }], 'A:DM': [fam === 'AM' ? 78 : 64, 36], 'A:LCM': [fam === 'AM' ? 72 : 58, 46], 'A:ST': [30, 34], 'H:LCB': [22, 28], 'H:RCB': [22, 40], 'H:DM': fam === 'DM' ? undefined : [38, 36] }),
  },
  screen: {
    title: 'Protéger l’axe', skill: 'Couverture, interception, timing de sortie', judge: 'def', expect: ['MID_SCREEN', 'MID_PRESS'],
    brief: 'Le milieu adverse cherche son attaquant entre les lignes. Protéger, couper ou sortir : la passe est jouée par l’IA.',
    cast: () => ({ ME: [36, 33], 'A:RCM': [50, 37, { ball: true }], 'A:ST': [29, 33], 'A:LW': [33, 54], 'H:LCB': [21, 28], 'H:RCB': [21, 41], 'H:GK': [3, 34] }),
  },
  buildUp: {
    title: 'Sortie de balle', skill: 'Placement pour la relance', judge: 'poss', expect: ['MID_DROP', 'MID_SUPPORT'],
    brief: 'Votre central relance sous pression. Où vous placer pour que l’équipe sorte proprement ?',
    cast: () => ({ ME: [30, 34], 'H:LCB': [12, 26, { ball: true }], 'H:RCB': [12, 42], 'H:GK': [3, 34], 'H:LCM': [40, 22], 'H:RCM': [40, 46], 'H:LB': [24, 6], 'A:ST': [19, 31], 'A:LW': [22, 44], 'A:RW': [21, 15], 'A:LCM': [33, 28], 'A:RCM': [34, 40] }),
  },
  lateRun: {
    title: 'Arriver dans la surface', skill: 'Timing de projection', judge: 'move', expect: ['MID_LATE_RUN'],
    brief: 'Le centre se prépare. Arriver lancé, se placer en retrait ou protéger le contre ?',
    cast: () => ({ ME: [72, 30], 'H:LW': [88, 7, { ball: true, hold: true }], 'H:ST': [94, 36], 'A:RCB': [96, 33], 'A:LCB': [95, 41], 'A:RB': [90, 11], 'A:DM': [86, 30], 'A:GK': [102, 34] }),
    script: [{ after: 'decision', at: 1.3, act: 'cross', by: 'H:LW' }],
  },
  gkSweep: {
    title: 'Ballon dans la profondeur', skill: 'Lecture de la profondeur, jeu hors de la surface', judge: 'gk', expect: ['GK_SWEEP', 'GK_ONE_V_ONE'],
    brief: 'Une passe en profondeur file dans le dos de votre défense. Sortir, couvrir ou rester ?',
    cast: () => ({ ME: [3, 34], 'H:LCB': [33, 29], 'H:RCB': [33, 41], 'A:RCM': [50, 37, { ball: true, hold: true }], 'A:ST': [35, 34, { vel: [-5, 0] }] }),
    script: [{ after: 'start', at: 0.3, act: 'through', by: 'A:RCM', to: 'A:ST' }],
  },
  stepOut: {
    title: 'L’attaquant décroche', skill: 'Sortir ou rester, lecture de la passe', judge: 'def', expect: ['CB_STEP', 'CB_DUEL'],
    brief: 'Leur attaquant vient chercher le ballon dos au but devant vous. Sortir, rester côté but ou le coller ?',
    cast: () => ({ ME: [26, 31], 'H:RCB': [26, 42], 'H:GK': [3, 34], 'H:DM': [44, 40], 'A:RCM': [52, 30, { ball: true, hold: true }], 'A:ST': [36, 33], 'A:LW': [34, 55] }),
    script: [{ after: 'start', at: 0.3, act: 'passTo', by: 'A:RCM', to: 'A:ST' }],
  },
  overlap: {
    title: 'Soutenir l’ailier', skill: 'Choix de course offensive', judge: 'move', expect: ['OVERLAP', 'COUNTER'],
    brief: 'Votre ailier a le ballon devant vous. Dédoubler, passer à l’intérieur ou rester en soutien ?',
    cast: () => ({ ME: [47, 8], 'H:LW': [62, 10, { ball: true }], 'H:ST': [82, 35], 'H:LCM': [58, 26], 'A:RB': [70, 12], 'A:RCM': [61, 28], 'A:RCB': [85, 32], 'A:LCB': [84, 42], 'A:GK': [102, 34] }),
  },
  farPost: {
    title: 'Centre côté opposé', skill: 'Fermeture du second poteau, vigilance', judge: 'def', expect: ['FAR_SIDE_CROSS', 'TRANSITION'],
    brief: 'Le ballon est sur l’autre aile. Fermer le second poteau, rester sur votre ailier ou rester haut ?',
    cast: () => ({ ME: [24, 12], 'H:LCB': [12, 30], 'H:RCB': [12, 41], 'H:GK': [3, 34], 'H:RB': [28, 54], 'A:LW': [30, 61, { ball: true, vel: [-4, 0.5] }], 'A:ST': [14, 37], 'A:RW': [18, 20] }),
  },
  trackBack: {
    title: 'Le latéral adverse monte', skill: 'Repli, effort défensif', judge: 'def', expect: ['W_TRACK', 'RECOVERY'],
    brief: 'Leur latéral s’engouffre dans votre couloir. Le suivre ou rester haut pour le contre ?',
    cast: () => ({ ME: [60, 12], 'A:RB': [56, 8, { ball: true, vel: [-4, 0] }], 'A:RW': [38, 16], 'A:RCM': [50, 30], 'H:LB': [34, 11], 'H:LCM': [44, 26], 'H:LCB': [20, 28], 'H:GK': [3, 34] }),
  },

  // ---------------------------------------------------------- V1.2 : ateliers d'entraînement
  receiveTurn: {
    title: 'Contrôle orienté', skill: 'Premier contrôle, orientation, jeu en une touche', judge: 'poss', expect: ['RECEIVE'], v12: true,
    brief: 'Un partenaire vous transmet le ballon, un adversaire dans le dos. Choisissez votre contrôle avant que le ballon n’arrive.',
    cast: (fam) => (fam === 'CB'
      ? { ME: [22, 28], 'H:GK': [5, 34, { ball: true, hands: true, hold: true }], 'H:RCB': [20, 44], 'H:LB': [34, 6], 'H:DM': [34, 34], 'A:ST': [27, 30, { vel: [-2, 0] }], 'A:LW': [34, 46] }
      : { ME: [48, 30], 'H:LCB': [30, 26, { ball: true, hold: true }], 'H:RCB': [30, 44], 'H:LB': [44, 6], 'H:ST': [70, 36], 'H:RCM': [52, 46], 'A:RCM': [51.5, 31, { vel: [-1.5, 0] }], 'A:DM': [58, 36], 'A:LCM': [45, 42] }),
    script: [{ after: 'start', at: 0.25, act: 'passTo', by: (fam) => (fam === 'CB' ? 'H:GK' : 'H:LCB'), to: 'ME' }],
  },
  rondo: {
    title: 'Conservation à une touche', skill: 'Passes courtes, pied faible, jeu rapide', judge: 'poss', onBall: true, v12: true,
    brief: 'Petit espace, deux adversaires pressent. Gardez le ballon : chaque passe est jouée par le moteur et peut être coupée.',
    cast: () => ({ ME: [46, 30, { ball: true, fresh: true }], 'H:LCM': [46, 20], 'H:RCM': [54, 34], 'H:DM': [40, 38], 'H:LB': [52, 14], 'A:RCM': [49.5, 28, { vel: [-2, 0.3] }], 'A:DM': [44, 26, { vel: [1, 0.5] }], 'A:LCM': [51, 38] }),
  },
  switchPlay: {
    title: 'Renverser le jeu', skill: 'Passe longue, vision, côté faible', judge: 'poss', onBall: true, v12: true,
    brief: 'Le bloc adverse a glissé de votre côté. Conserver court ou renverser vers l’aile libre ? La trajectoire est simulée.',
    cast: () => ({ ME: [44, 18, { ball: true }], 'H:LB': [46, 5], 'H:LCM': [52, 24], 'H:RW': [62, 62], 'H:RB': [48, 60], 'H:ST': [70, 30], 'A:RCM': [48, 20, { vel: [-1.5, 0] }], 'A:RW': [44, 9], 'A:DM': [55, 26], 'A:LCM': [52, 34], 'A:RB': [64, 18], 'A:LB': [64, 46] }),
  },
  longShot: {
    title: 'Frappe lointaine', skill: 'Tirs lointains, sang-froid', judge: 'att', onBall: true, v12: true,
    brief: 'Le bloc adverse est bas et laisse de l’espace aux 25 mètres. Frapper, servir un partenaire ou temporiser ?',
    cast: () => ({ ME: [76, 32, { ball: true, vel: [2, 0] }], 'H:ST': [92, 36], 'H:LW': [86, 10], 'A:LCB': [92, 31], 'A:RCB': [92, 40], 'A:DM': [86, 36], 'A:LB': [88, 16], 'A:GK': [102, 34] }),
  },
  volleyCross: {
    title: 'Reprise de volée', skill: 'Volées, placement au point de penalty', judge: 'move', expect: ['ST_CROSS', 'MID_LATE_RUN', 'DECOY', 'AM_POCKET', 'W_RUN', 'ST_RUN', 'RECEIVE'], v12: true,
    brief: 'Le centre va partir en retrait, à mi-hauteur. Où attaquer le ballon ? La reprise et l’arrêt sont simulés.',
    cast: () => ({ ME: [82, 30, { vel: [1.5, 0] }], 'H:LW': [97, 6, { ball: true, hold: true }], 'A:RCB': [97, 34], 'A:LCB': [96, 41], 'A:RB': [96, 12], 'A:DM': [88, 33], 'A:GK': [102, 34] }),
    script: [{ after: 'decision', at: 1, act: 'cross', by: 'H:LW' }, { after: 'start', at: 2.2, act: 'cross', by: 'H:LW' }],
  },
  readPass: {
    title: 'Lire la passe', skill: 'Interceptions, anticipation', judge: 'def', expect: ['READ_PASS', 'MID_SCREEN', 'CB_STEP', 'CB_COVER', 'FAR_SIDE_CROSS', 'TRANSITION'], v12: true,
    brief: 'Le milieu adverse lève la tête vers son attaquant. Couper la ligne, suivre l’homme ou rester en couverture ?',
    cast: (fam) => (fam === 'CB'
      ? { ME: [25, 30], 'H:RCB': [24, 42], 'H:GK': [3, 34], 'H:DM': [40, 40], 'A:RCM': [46, 28, { ball: true, hold: true }], 'A:ST': [31, 32, { vel: [-1, 0] }], 'A:LW': [32, 52] }
      : fam === 'FB'
        ? { ME: [30, 10], 'H:LCB': [20, 26], 'H:GK': [3, 34], 'H:LCM': [40, 22], 'A:RCM': [44, 26, { ball: true, hold: true }], 'A:RW': [34, 9, { vel: [-1, 0] }], 'A:ST': [24, 34] }
        : { ME: [38, 32], 'H:LCB': [22, 28], 'H:RCB': [22, 41], 'H:GK': [3, 34], 'A:RCM': [52, 30, { ball: true, hold: true }], 'A:ST': [33, 36, { vel: [-1, 0] }], 'A:LW': [36, 54] }),
    script: [{ after: 'decision', at: 0.3, act: 'passTo', by: 'A:RCM', to: (fam) => (fam === 'FB' ? 'A:RW' : 'A:ST') }, { after: 'start', at: 1.6, act: 'passTo', by: 'A:RCM', to: (fam) => (fam === 'FB' ? 'A:RW' : 'A:ST') }],
  },
  gkShot: {
    title: 'Frappe à l’entrée de la surface', skill: 'Réflexes, plongeon, placement', judge: 'gk', expect: ['GK_SHOT_READY', 'GK_ONE_V_ONE'], v12: true,
    brief: 'Un milieu adverse arme une frappe aux 20 mètres. Votre placement et votre appui décident de l’arrêt.',
    cast: () => ({ ME: [2, 34], 'H:LCB': [14, 30], 'H:RCB': [14, 40], 'A:RCM': [24, 30, { ball: true, hold: true, vel: [-2, 0] }], 'A:ST': [16, 37] }),
    script: [{ after: 'decision', at: 0.5, act: 'shoot', by: 'A:RCM' }, { after: 'start', at: 1.8, act: 'shoot', by: 'A:RCM' }],
  },
};

/**
 * V1.2 : variantes de mise en place d'un même atelier (aucune répétition à
 * l'identique d'une semaine à l'autre). 0 : base ; 1 : côté opposé ;
 * 2 : plus de pression (adversaires plus proches) ; 3 : espace réduit.
 */
export const VARIANTS = ['base', 'mirror', 'pressure', 'tight'];

/** Programme de la journée par famille : ateliers techniques, situations de lecture. */
export const PROGRAM = {
  GK: { tech: ['gkCross', 'distribution'], tactic: ['gk1v1', 'gkSweep'] },
  CB: { tech: ['duel', 'distribution'], tactic: ['gkCross', 'stepOut'] },
  FB: { tech: ['duel', 'fbCross'], tactic: ['overlap', 'farPost'] },
  DM: { tech: ['distribution', 'pressHigh'], tactic: ['screen', 'buildUp'] },
  CM: { tech: ['distribution', 'finishing'], tactic: ['lateRun', 'pressHigh'] },
  AM: { tech: ['finishing', 'finalPass'], tactic: ['runTiming', 'pressHigh'] },
  W: { tech: ['takeOn', 'finishing'], tactic: ['runTiming', 'trackBack'] },
  ST: { tech: ['finishing', 'holdUp'], tactic: ['stCross', 'pressHigh'] },
};

// ------------------------------------------------------------ joueur

/** Joueur moteur {name, number, attrs} à partir du profil créé. */
export function enginePlayer(profile) {
  return { name: `${profile.firstName} ${profile.lastName}`, number: profile.number, attrs: { ...profile.attrs }, foot: profile.foot === 'gauche' ? 'gauche' : 'droit' };
}

/** Club de détection du joueur, avec le système qui contient son poste. */
export function detectionHome(profile) {
  const pos = POSITIONS[profile.position];
  return { ...DETECTION_TEAMS.home, formation: pos.formation };
}

export function profileSlot(profile) { return positionSlot(profile.position, profile.foot); }

// ------------------------------------------------------------ répétition

/**
 * Une répétition d'atelier dans le moteur.
 * Étapes : 'build' (l'action se construit) → 'decision' (choix attendu) →
 * 'after' (exécution et conséquences) → 'done' (result: {score, text}).
 */
export class DrillRun {
  constructor({ templateId, profile, seed = 1, continuation = 0, maxBuild = 7, window = 6, variant = 0 }) {
    this.templateId = templateId;
    this.variant = VARIANTS[variant] ? variant : 0;
    this.tpl = TEMPLATES[templateId];
    this.profile = profile;
    this.seed = seed;
    this.continuation = continuation;
    this.maxBuild = maxBuild;
    this.window = window;
    this.state = 'build';
    this.pending = null;
    this.result = null;
    this.choice = null;
    this.decisionAt = null;
    this.logFrom = 0;
    this.buildMatch();
  }

  buildMatch() {
    const profile = this.profile;
    const slot = profileSlot(profile);
    const home = { ...detectionHome(profile), overrides: { [slot]: enginePlayer(profile) } };
    const controller = new HumanController();
    const m = new Match({ home, away: DETECTION_TEAMS.away, seed: hashSeed(`${this.templateId}:${this.seed}`), halfLength: 3600, controllers: { [`${slot}:H`]: controller } });
    m.drill = true;
    this.match = m;
    const human = m.teams[0].players.find((p) => p.slot.id === slot);
    this.human = human;
    this.family = familyOf(human);
    const coach = roleBriefing(this.family, DETECTION_TEAMS.away, 'leur joueur', human.slot.side === 'R' ? 'droite' : 'gauche');
    human.mentality = 'equilibre';
    this.director = makeDrillDirector(m, human, coach, this);
    this.stage();
  }

  /** Mise en place : retire les joueurs absents de l'atelier, place les autres. */
  stage() {
    const m = this.match, human = this.human;
    const vName = VARIANTS[this.variant || 0];
    // Variante « côté opposé » : l'atelier est joué dans l'autre couloir (sauf
    // pour un joueur de couloir, dont le côté est fixé par le poste).
    const sideBound = this.family === 'FB' || this.family === 'W';
    const mirror = (human.slot.side === 'R') !== (vName === 'mirror' && !sideBound);
    const jitter = createRng(hashSeed(this.variant ? `${this.templateId}:j:${this.seed}:${this.variant}` : `${this.templateId}:j:${this.seed}`));
    const cast = this.tpl.cast(this.family);
    const meSpec = cast.ME;
    const used = new Set();
    let owner = null;
    this.roles = {};
    for (const [key, spec] of Object.entries(cast)) {
      if (!spec) continue;
      let p;
      if (key === 'ME') p = human;
      else {
        const [side, id0] = key.split(':');
        const team = side === 'H' ? m.teams[0] : m.teams[1];
        const id = mirror ? mirrorSlot(id0) : id0;
        p = team.bySlot(id) || team.bySlot(id0);
        if (!p || p === human) continue;
      }
      if (used.has(p)) continue;
      used.add(p);
      this.roles[key] = p;
      let [u, v0, opt = {}] = spec;
      // Variantes « pression » et « espace réduit » : les adversaires se
      // rapprochent du joueur, ou tout le monde resserre autour de lui.
      if (meSpec && key !== 'ME' && !opt.ball && !key.endsWith(':GK')) {
        const k = vName === 'tight' ? 0.82 : vName === 'pressure' && key.startsWith('A:') ? 0.86 : 1;
        if (k !== 1) { u = meSpec[0] + (u - meSpec[0]) * k; v0 = meSpec[1] + (v0 - meSpec[1]) * k; }
      }
      const j = key === 'ME' || opt.ball ? 0 : 1.2;
      const v = mirror ? 68 - v0 : v0;
      p.pos = { x: u + jitter.float(-j, j), y: v + jitter.float(-j, j) };
      p.prev = { ...p.pos };
      const vel = opt.vel ? { x: opt.vel[0], y: (mirror ? -1 : 1) * opt.vel[1] } : { x: 0, y: 0 };
      p.vel = vel;
      p.facing = opt.face != null ? opt.face : Math.hypot(vel.x, vel.y) > 0.1 ? Math.atan2(vel.y, vel.x) : (p.team.dir > 0 ? 0 : Math.PI);
      p.target = { ...p.pos };
      if (opt.run) p.runUntil = m.time + 3;
      if (opt.ball) owner = { p, opt };
    }
    if (vName === 'pressure' && !this.tpl.v12NoExtra) {
      // Un adversaire supplémentaire vient fermer une solution.
      const extra = m.teams[1].players.find((p) => !used.has(p) && p.slot.id !== 'GK');
      const ref = this.roles.ME || human;
      if (extra && meSpec) {
        used.add(extra); this.roles['A:extra'] = extra;
        const dx = human.team.dir;
        extra.pos = { x: ref.pos.x + dx * (5 + jitter.float(0, 3)), y: ref.pos.y + jitter.float(-6, 6) };
        extra.prev = { ...extra.pos }; extra.vel = { x: 0, y: 0 }; extra.target = { ...extra.pos };
      }
    }
    for (const t of m.teams) for (const p of t.players) {
      if (used.has(p)) continue;
      p.sentOff = true;
      p.pos = { x: -20, y: -20 }; p.prev = { ...p.pos }; p.vel = { x: 0, y: 0 };
    }
    m.phase = 'play';
    m.restart = null;
    m.restartLock = null;
    m.ball.dead = false;
    m.nextTactics = 0;
    if (owner) {
      const { p, opt } = owner;
      gainPossession(m, p, opt.hands ? 'catch' : 'control');
      p.controlUntil = m.time + (opt.fresh ? 0.5 : 0);
      p.ballSince = m.time - (opt.fresh ? 0 : 0.6);
      if (opt.hold) p.nextOnBall = Infinity;    // l'action est déclenchée par le scénario
      // V1.2 : ballon au pied, un court temps de jeu avant la décision pour
      // que la situation se lise (et puisse être revue) avant de choisir.
      else if (this.tpl.onBall && p === human) p.nextOnBall = m.time + (this.tpl.preRoll ?? 0.7);
      m.followBall();
    }
    this.t0 = m.time;
    this.scripts = (this.tpl.script || []).map((s) => ({ ...s, done: false }));
  }

  /** Temps simulé écoulé depuis le début de la répétition. */
  get elapsed() { return this.match.time - this.t0; }

  /** Événements depuis la décision. */
  after() { return this.match.events.log.slice(this.logFrom); }

  role(key) {
    const k = typeof key === 'function' ? key(this.family) : key;
    return k === 'ME' ? this.human : this.roles[k] || null;
  }

  runScripts() {
    const m = this.match;
    for (const s of this.scripts) {
      if (s.done) continue;
      const ref = s.after === 'decision' ? this.decisionAt : s.after === 'gate' ? (this.decisionAt ?? (this.tpl.expect?.includes('GK_CROSS') && this.family === 'GK' ? this.t0 : null)) : this.t0;
      if (ref == null || m.time - ref < s.at) continue;
      s.done = true;
      const by = this.role(s.by);
      if (!by || m.ball.owner !== by) continue;
      const opts = listOptions(m, by, {});
      const to = s.to ? this.role(s.to) : null;
      let o = null;
      if (s.act === 'cross') o = opts.filter((x) => x.type === 'cross').sort((a, b) => b.value - a.value)[0] || opts.filter((x) => x.type === 'pass' && x.point && uOf(by.team.dir, x.point.x) > 80).sort((a, b) => b.value - a.value)[0];
      else if (s.act === 'shoot') o = opts.filter((x) => x.type === 'shoot').sort((a, b) => b.xg - a.xg)[0];
      else if (s.act === 'through') o = opts.filter((x) => x.type === 'pass' && x.target === to && (x.kind === 'through' || x.kind === 'lofted')).sort((a, b) => b.pSuccess - a.pSuccess)[0] || opts.filter((x) => x.type === 'pass' && x.target === to)[0];
      else if (s.act === 'passTo') o = opts.filter((x) => x.type === 'pass' && x.target === to && (s.lofted ? x.kind === 'lofted' : x.kind === 'ground')).sort((a, b) => b.pSuccess - a.pSuccess)[0] || opts.filter((x) => x.type === 'pass' && x.target === to)[0];
      if (o) { executeOption(m, by, o, null); by.nextOnBall = m.time + 0.4; }
      else by.nextOnBall = m.time;
    }
    // Un porteur « retenu » par le scénario reprend la main quand plus aucun script ne le concerne.
    for (const p of Object.values(this.roles)) {
      if (p.nextOnBall === Infinity && !this.scripts.some((s) => !s.done && this.role(s.by) === p)) p.nextOnBall = m.time;
    }
  }

  /** Avance d'un pas de simulation. Retourne l'état. */
  step() {
    const m = this.match;
    if (this.state === 'decision' || this.state === 'done') return this.state;
    this.runScripts();
    m.step(DT);
    if (this.state === 'build') {
      // V1.2 : au moins ~1 s d'action avant le choix, pour lire la situation (et pouvoir la revoir).
      if (!this.pending && !this.tpl.onBall && m.phase === 'play' && !m.paused && this.elapsed >= (this.tpl.minLead ?? MIN_LEAD)) {
        const sit = this.director.detect();
        if (sit) {
          this.director.seenKeys.add(sit.key);
          if (this.tpl.expect.includes(sit.type) && sit.options.length >= 2) this.openDecision(sit);
        }
      }
      if (this.state === 'build' && (this.elapsed > this.maxBuild || m.phase !== 'play')) this.finish(null, 'La situation ne s’est pas présentée.');
    } else if (this.state === 'after') {
      if (this.tpl.judge === 'move') this.trackAvailability();
      const r = JUDGES[this.tpl.judge](this, false);
      if (r) this.finish(r.score, r.text);
      else if (m.time - this.decisionAt > this.window || m.phase !== 'play') {
        const t = JUDGES[this.tpl.judge](this, true);
        this.finish(t.score, t.text);
      }
    }
    return this.state;
  }

  /**
   * Déplacement sans ballon : meilleure solution de passe que le joueur offre
   * au porteur (probabilité de réussite × valeur de la zone), mesurée avec
   * l'évaluation de passe du moteur. Le porteur IA reste libre de son choix.
   */
  trackAvailability() {
    const m = this.match, me = this.human, c = m.ball.owner;
    const f = m.ball.flight;
    // Centre en l'air : qui arrive le premier au point de chute ?
    if (!c && f && f.kind === 'cross' && f.team === me.team && m.traj && !this.crossSeen) {
      this.crossSeen = true;
      const land = m.traj.find((q) => q.t > 0.3 && q.z < 2.4) || m.traj[m.traj.length - 1];
      const tMe = timeToReach(me, land, 0.15);
      let tOpp = Infinity;
      for (const o of me.team.opponent.active) tOpp = Math.min(tOpp, timeToReach(o, land, 0.25));
      const a = 1 / (1 + Math.exp(-(tOpp - tMe) * 2.2));
      if (a > (this.avail?.a ?? 0)) this.avail = { a, p: a, u: uOf(me.team.dir, land.x), kind: 'cross' };
      return;
    }
    if (!c || c === me || c.team !== me.team || m.time < (this.nextAvail ?? 0)) return;
    this.nextAvail = m.time + 0.2;
    const dir = me.team.dir;
    for (const o of listOptions(m, c, {})) {
      if (o.type !== 'pass' || o.target !== me) continue;
      const u = uOf(dir, o.point.x);
      const zone = clamp(0.55 + (u - 60) / 60, 0.4, 1);
      const a = o.pSuccess * zone;
      if (a > (this.avail?.a ?? 0)) this.avail = { a, p: o.pSuccess, u, kind: o.kind };
    }
  }

  openDecision(sit) {
    const d = this.director;
    // Références pour le jugement : progression du ballon, ligne de hors-jeu.
    const team = this.human.team, o = this.match.ball.owner;
    this.startU = o && o.team === team ? uOf(team.dir, o.pos.x) : uOf(team.dir, this.match.ball.x);
    this.lineU = team.tac.offsideU;
    sit.id = ++d.seq;
    sit.createdAt = this.match.time;
    sit.clock = this.match.clock();
    sit.note = '';
    sit.actors = d.actorsOf(sit);
    this.pending = sit;
    this.state = 'decision';
    this.match.paused = true;
  }

  /** Choix de l'option (id). Les suites aléatoires sont indexées par `continuation`. */
  choose(id) {
    if (this.state !== 'decision') return;
    const sit = this.pending;
    const opt = sit.options.find((o) => o.id === id) || sit.options.find((o) => o.id === sit.defaultId) || sit.options[0];
    this.choice = { id: opt.id, label: opt.label, auto: id == null, isDefault: opt.id === sit.defaultId };
    this.pending = null;
    this.state = 'after';
    this.decisionAt = this.match.time;
    this.match.paused = false;
    // Suite aléatoire propre à cette continuation : la situation est identique, la suite varie.
    this.match.rng = createRng(hashSeed(`${this.templateId}:${this.seed}:c${this.continuation}`));
    this.logFrom = this.match.events.log.length;
    this.director.apply(sit, opt, { auto: false });
  }

  finish(score, text) {
    this.state = 'done';
    this.result = { score: score == null ? null : clamp(score, 0, 1), text, choice: this.choice };
  }

  /** Simulation complète sans affichage. choice : id, ou null = choix instinctif. */
  runHeadless(choice = null, maxSteps = 600) {
    let n = 0;
    while (this.state !== 'done' && n++ < maxSteps) {
      if (this.state === 'decision') this.choose(choice === null ? this.pending.defaultId : choice);
      else this.step();
    }
    if (this.state !== 'done') this.finish(0.4, 'Action sans conclusion.');
    return this.result;
  }
}

/** Directeur de situations sans boucle de match : détection à la demande, décisions toujours proposées. */
function makeDrillDirector(match, p, coach, run) {
  const d = Object.create(SituationDirector.prototype);
  Object.assign(d, {
    match, p, coach, level: 'all', headless: false, timeLimit: 0, hints: true, pending: null, history: [], watch: null,
    lastPrompt: -1e9, lastByType: {}, seenKeys: new Set(), transitionAt: null, recoveryAt: null,
    listeners: { prompt: [], resolve: [], outcome: [] }, seq: 0, stats: { detected: 0, prompted: 0, instinct: 0, lowImpact: 0, obvious: 0, cooldown: 0 },
  });
  d.family = familyOf(p);
  d.pack = PACKS[d.family] || null;
  p.controller.director = {
    onBallDecision(m, pl, opts, restart) {
      if (run.state !== 'build' || !run.tpl.onBall || restart) return undefined;
      let sit = d.buildOnBall(m, pl, opts);
      if (!sit) sit = forcedOnBall(d, m, pl, opts);
      if (!sit) return undefined;
      pl.pendingDecision = true;
      run.openDecision(sit);
      return null;
    },
  };
  return d;
}

/** Quand une option domine nettement, l'atelier propose quand même les deux meilleures solutions. */
function forcedOnBall(d, m, p, opts) {
  const inst = instinctOption(m, p, opts);
  const others = opts.filter((o) => o !== inst && o.type !== 'hold').sort((a, b) => b.value - a.value);
  const pick = [inst, others[0], others.find((o) => o.type !== others[0]?.type)].filter(Boolean);
  if (pick.length < 2) return null;
  const options = pick.map((o, i) => ({ id: 'o' + i, kind: 'onball', opt: o, label: o.label || o.type, desc: `Réussite estimée ${Math.round(d.read(o.type === 'shoot' ? o.xg : o.pSuccess ?? 1, i + 7) * 100)} %.`, risk: 1 - (o.pSuccess ?? 1), tag: 'safe', coach: 0, preview: o.point ? { arrows: [{ from: { ...p.pos }, to: { ...o.point }, color: '#ffe27a' }], rings: [] } : null }));
  return { type: 'ON_BALL', key: 'ob' + m.time.toFixed(1), title: d.pack?.onBallTitle || 'Ballon dans les pieds', text: 'À vous de jouer.', options, defaultId: 'o0', focus: p, impact: 1, ctx: d.context() };
}

// ------------------------------------------------------------ jugement des issues

const xgOf = (e) => Math.round((e.xg || 0) * 100) / 100;
const availText = (run) => {
  const a = run.avail;
  if (a?.kind === 'cross') return a.p > 0.5 ? ' ; vous étiez le premier sur le point de chute du centre' : a.p > 0.3 ? ' ; vous étiez à la lutte au point de chute' : ' ; vous étiez loin du point de chute du centre';
  if (!a || a.p < 0.15) return ' ; votre appel n’offrait pas de vraie solution';
  return ` ; votre appel offrait une passe à ${Math.round(a.p * 100)} %${a.u > 84 ? ' dans la surface' : a.kind === 'through' ? ' dans la profondeur' : ''}`;
};

function shotOutcome(run, evs, i) {
  // Issue d'une frappe : but, arrêt, contre ou à côté.
  for (let k = i + 1; k < evs.length; k++) {
    const e = evs[k];
    if (e.type === 'goal') return 'goal';
    if (e.type === 'save') return e.caught ? 'caught' : 'saved';
    if (e.type === 'block') return 'blocked';
    if (e.type === 'out') return 'wide';
    if (e.type === 'touch' || e.type === 'possession_change') return 'other';
  }
  return run.match.time - run.decisionAt > run.window ? 'other' : null;
}

export const JUDGES = {
  /** Défense : récupérer, contenir, ne pas concéder. */
  def(run, timeout) {
    const evs = run.after(), me = run.human, team = me.team;
    let beaten = false;
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i];
      const mine = e.player === me, ours = e.player && e.player.team === team;
      if (e.type === 'goal') return e.team === team ? { score: 1, text: 'But ! Le geste était juste.' } : { score: 0, text: 'But encaissé.' };
      if (e.type === 'penalty_awarded' && e.team !== team) return { score: 0.05, text: 'Penalty concédé.' };
      if (e.type === 'foul' && mine) return { score: 0.25, text: e.tactical ? 'Faute tactique : l’action est cassée, carton probable.' : 'Faute commise.' };
      if (e.type === 'shot' && !ours) {
        const o = shotOutcome(run, evs, i);
        if (!o) return null;
        if (o === 'goal') return { score: 0, text: 'But encaissé.' };
        return { score: clamp(0.42 - (e.xg || 0) * 0.8, 0.08, 0.42), text: `Frappe adverse (xG ${xgOf(e)}) ${o === 'wide' ? 'à côté' : o === 'blocked' ? 'contrée' : 'arrêtée'}.` };
      }
      if (e.type === 'dribble' && e.defender === me && e.success) beaten = true;
      if (e.type === 'offside' && !ours) return { score: 0.9, text: 'Hors-jeu : la ligne a tenu.' };
      const regain = (e.type === 'tackle' && e.won && ours) || (e.type === 'interception' && ours) || (e.type === 'recovery' && ours)
        || (e.type === 'clearance' && ours) || (e.type === 'smother' && e.won && ours) || (e.type === 'possession_change' && e.team === team);
      if (regain) {
        const byMe = mine || (e.type === 'possession_change' && e.player === me);
        return { score: byMe ? (beaten ? 0.75 : 1) : (beaten ? 0.6 : 0.8), text: byMe ? 'Ballon récupéré par vous.' : `Ballon récupéré par ${e.player.name}.` };
      }
      if (e.type === 'out') return e.team === team ? { score: 0.75, text: 'Ballon sorti : remise en jeu pour nous.' } : { score: e.kind === 'corner' ? 0.45 : 0.6, text: e.kind === 'corner' ? 'Corner concédé.' : 'Touche adverse.' };
    }
    if (!timeout) return null;
    return beaten ? { score: 0.4, text: 'Débordé, mais l’action n’a pas abouti.' } : { score: 0.65, text: 'Action contenue.' };
  },

  /** Gardien : arrêts, prises de balle, sorties. */
  gk(run, timeout) {
    const evs = run.after(), me = run.human, team = me.team;
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i];
      const mine = e.player === me;
      if (e.type === 'goal') return e.team === team ? { score: 1, text: 'But ! Le geste était juste.' } : { score: 0, text: 'But encaissé.' };
      if (e.type === 'smother' && mine) { if (e.won) return { score: 1, text: 'Sortie dans les pieds réussie.' }; continue; }
      if (e.type === 'save' && mine) {
        if (e.caught) return { score: 1, text: 'Arrêt, ballon capté.' };
        const rest = evs.slice(i + 1);
        if (rest.some((x) => x.type === 'goal')) return { score: 0.1, text: 'Arrêt, mais but sur le rebond.' };
        if (run.match.time - run.decisionAt < run.window && !rest.some((x) => x.type === 'possession_change' || x.type === 'out')) continue;
        return { score: 0.85, text: 'Arrêt !' };
      }
      if (e.type === 'clearance' && mine && e.punch) return { score: 0.85, text: 'Ballon repoussé aux poings.' };
      if (e.type === 'touch' && mine && e.how === 'catch') return { score: 1, text: 'Ballon capté.' };
      if (e.type === 'shot' && e.player.team !== team) {
        const o = shotOutcome(run, evs, i);
        if (!o) return null;
        if (o === 'wide') return { score: 0.7, text: `Frappe à côté (xG ${xgOf(e)}).` };
        if (o === 'blocked') return { score: 0.75, text: 'Frappe contrée par un défenseur.' };
        continue;
      }
      const ours = e.player && e.player.team === team;
      if ((e.type === 'clearance' || e.type === 'interception' || e.type === 'tackle' && e.won) && ours && !mine) return { score: 0.75, text: `Danger écarté par ${e.player.name}.` };
      if (e.type === 'possession_change' && e.team === team) return { score: mine ? 1 : 0.75, text: mine ? 'Ballon récupéré.' : 'Danger écarté.' };
      if (e.type === 'out') return e.team === team ? { score: 0.8, text: 'Ballon sorti.' } : { score: 0.5, text: e.kind === 'corner' ? 'Corner concédé.' : 'Remise en jeu adverse.' };
    }
    if (!timeout) return null;
    return { score: 0.6, text: 'Pas de frappe.' };
  },

  /** Attaque : but, frappe, passe décisive, ballon conservé. */
  att(run, timeout) {
    const evs = run.after(), me = run.human, team = me.team;
    let progress = false;
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i];
      const mine = e.player === me, ours = e.player && e.player.team === team;
      if (e.type === 'goal') {
        if (e.team !== team) return { score: 0, text: 'But encaissé en contre.' };
        if (e.scorer === me) return { score: 1, text: 'But ! Le geste était juste.' };
        return { score: e.assist === me ? 0.95 : 0.8, text: e.assist === me ? `But de ${e.scorer.name} sur votre passe !` : `But de ${e.scorer?.name || 'l’équipe'}.` };
      }
      if (e.type === 'shot' && ours) {
        const o = shotOutcome(run, evs, i);
        if (!o) return null;
        if (o === 'goal') continue;
        const by = mine ? 'Votre frappe' : `Frappe de ${e.player.name}${e.keyPasser === me ? ' sur votre passe' : ''}`;
        const base = mine ? (o === 'saved' || o === 'caught' ? 0.5 : o === 'blocked' ? 0.35 : 0.3) : (e.keyPasser === me ? 0.65 : 0.45);
        return { score: clamp(base + (e.xg || 0) * 0.8, 0, 0.92), text: `${by} (xG ${xgOf(e)}) ${o === 'wide' ? 'à côté' : o === 'blocked' ? 'contrée' : 'arrêtée'}.` };
      }
      if (e.type === 'offside' && mine) return { score: 0.1, text: 'Hors-jeu.' };
      if (e.type === 'dribble' && mine) { if (e.success) progress = true; else return { score: 0.15, text: `Dribble raté face à ${e.defender?.name || 'son adversaire'}.` }; }
      if (e.type === 'pass_complete' && mine && uOf(team.dir, e.receiver.pos.x) > uOf(team.dir, me.pos.x) + 6) progress = true;
      if (e.type === 'possession_change' && e.team !== team) {
        const lostByMe = evs.slice(Math.max(0, i - 3), i).some((x) => (x.type === 'interception' && x.from === me) || (x.type === 'tackle' && x.carrier === me) || (x.type === 'dribble' && x.player === me));
        return lostByMe ? { score: 0.1, text: 'Ballon perdu.' } : { score: progress ? 0.45 : 0.3, text: 'L’équipe perd le ballon.' };
      }
      if (e.type === 'out') return e.team === team ? { score: e.kind === 'corner' ? 0.55 : 0.45, text: e.kind === 'corner' ? 'Corner obtenu.' : 'Remise en jeu pour nous.' } : { score: 0.3, text: 'Ballon sorti.' };
    }
    if (!timeout) return null;
    return progress ? { score: 0.6, text: 'Action qui avance, sans frappe.' } : { score: 0.4, text: 'Ballon conservé, sans danger.' };
  },

  /** Conservation et progression (relances). */
  poss(run, timeout) {
    const evs = run.after(), me = run.human, team = me.team, dir = team.dir;
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i];
      if (e.type === 'possession_change' && e.team !== team) {
        const byMe = evs.slice(Math.max(0, i - 3), i).some((x) => (x.type === 'interception' && x.from === me) || (x.type === 'tackle' && x.carrier === me));
        return { score: byMe ? 0.05 : 0.25, text: byMe ? 'Relance interceptée.' : 'Le ballon est perdu un peu plus loin.' };
      }
      if (e.type === 'out' && e.team !== team) return { score: 0.25, text: 'Ballon sorti : remise en jeu adverse.' };
      if (e.type === 'out' && e.team === team) return { score: 0.55, text: 'Remise en jeu pour nous.' };
    }
    const owner = run.match.ball.owner;
    const u = owner && owner.team === team ? uOf(dir, owner.pos.x) : null;
    if (u != null && u > 55) return { score: 0.95, text: 'Sortie de balle réussie : le ballon a franchi le milieu.' };
    if (!timeout) return null;
    const gain = u != null ? u - run.startU : 0;
    return u != null ? { score: clamp(0.55 + gain / 80, 0.45, 0.9), text: `Ballon conservé${gain > 5 ? `, +${Math.round(gain)} m` : ''}.` } : { score: 0.4, text: 'Ballon en jeu, sans maîtrise.' };
  },

  /** Pressing : récupération, relance longue forcée ou pressing éliminé. */
  press(run, timeout) {
    const evs = run.after(), me = run.human, team = me.team, dir = team.dir;
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i];
      const ours = e.player && e.player.team === team;
      if ((e.type === 'possession_change' && e.team === team) || (e.type === 'tackle' && e.won && ours) || (e.type === 'interception' && ours)) {
        const byMe = e.player === me;
        return { score: byMe ? 1 : 0.85, text: byMe ? 'Ballon récupéré haut par vous !' : `Ballon récupéré par ${e.player.name}.` };
      }
      if (e.type === 'foul' && e.player === me) return { score: 0.3, text: 'Faute : leur relance est libérée.' };
      if (e.type === 'pass' && !ours && (e.kind === 'clear' || e.kind === 'lofted')) return { score: 0.65, text: 'Relance longue forcée.' };
      if (e.type === 'pass_complete' && !ours && uOf(dir, e.receiver.pos.x) < uOf(dir, me.pos.x) - 6) return { score: 0.2, text: 'Pressing éliminé : la relance passe derrière vous.' };
      if (e.type === 'out') return e.team === team ? { score: 0.8, text: 'Ballon sorti, à nous.' } : { score: 0.5, text: 'Remise en jeu adverse.' };
    }
    if (!timeout) return null;
    return { score: 0.45, text: 'Ils gardent le ballon, sans avancer.' };
  },

  /** Déplacement offensif : être servi au bon endroit, créer le danger (ou la solution). */
  move(run, timeout) {
    const evs = run.after(), me = run.human, team = me.team, dir = team.dir;
    const av = run.avail?.a ?? 0;
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i];
      const ours = e.player && e.player.team === team;
      if (e.type === 'goal') return e.team === team ? { score: e.scorer === me ? 1 : 0.8, text: e.scorer === me ? 'But ! Le geste était juste.' : `But de ${e.scorer?.name}.` } : { score: 0, text: 'But encaissé en contre.' };
      if (e.type === 'offside' && e.player === me) return { score: 0.1, text: 'Hors-jeu : départ trop tôt.' };
      if (e.type === 'shot' && ours) {
        const o = shotOutcome(run, evs, i);
        if (!o) return null;
        if (o === 'goal') continue;
        const mine = e.player === me;
        return { score: clamp((mine ? 0.65 : 0.55) + (e.xg || 0) * 0.6, 0, 0.95), text: `${mine ? 'Vous frappez' : `Frappe de ${e.player.name}`} (xG ${xgOf(e)}).` };
      }
      if (e.type === 'pass_complete' && e.receiver === me && !run.tpl.onBall) {
        const u = uOf(dir, me.pos.x);
        if (u > 85) return { score: 0.8, text: 'Servi dans la surface.' };
        if (u > run.lineU - 1) return { score: 0.8, text: 'Servi dans le dos de la défense.' };
        return { score: 0.55, text: 'Servi dans les pieds.' };
      }
      if (e.type === 'possession_change' && e.team !== team) return { score: 0.2 + 0.4 * av, text: `Le ballon est perdu${availText(run)}.` };
      if (e.type === 'out') return e.team === team ? { score: 0.5, text: e.kind === 'corner' ? 'Corner obtenu.' : 'Remise en jeu pour nous.' } : { score: 0.3, text: 'Ballon sorti.' };
    }
    if (!timeout) return null;
    return { score: 0.3 + 0.55 * av, text: `Le ballon ne vous est pas parvenu${availText(run)}.` };
  },
};

// ------------------------------------------------------------ contrefactuel

/**
 * Évalue chaque option d'une situation de lecture : la même situation est
 * rejouée avec chaque option, sur K suites aléatoires. Retourne
 * { options: [{id, label, mean, scores, texts}], best, worst }.
 */
export function evaluateOptions(templateId, profile, seed, K = 4, variant = 0) {
  const probe = new DrillRun({ templateId, profile, seed, variant });
  while (probe.state === 'build') probe.step();
  if (probe.state !== 'decision') return null;
  const sit = probe.pending;
  const out = sit.options.map((o) => ({ id: o.id, label: o.label, isDefault: o.id === sit.defaultId, scores: [], texts: [] }));
  for (const row of out) {
    for (let j = 0; j < K; j++) {
      const r = new DrillRun({ templateId, profile, seed, continuation: j, variant });
      while (r.state === 'build') r.step();
      if (r.state !== 'decision') continue;
      r.choose(row.id);
      const res = r.runHeadless(row.id);
      row.scores.push(res.score ?? 0.4);
      row.texts.push(res.text);
    }
    row.mean = row.scores.length ? row.scores.reduce((a, b) => a + b, 0) / row.scores.length : 0;
  }
  const means = out.map((r) => r.mean);
  return { type: sit.type, title: sit.title, options: out, best: Math.max(...means), worst: Math.min(...means) };
}

/** Note de lecture (0–1) d'un choix, à partir de l'évaluation contrefactuelle. */
export function readingScore(evaln, choiceId) {
  if (!evaln) return null;
  const row = evaln.options.find((o) => o.id === choiceId) || evaln.options[0];
  const spread = evaln.best - evaln.worst;
  // Options presque équivalentes : la lecture n'était pas décisive, tout choix raisonnable est correct.
  const rel = spread < 0.08 ? 0.8 : (row.mean - evaln.worst) / spread;
  return clamp(0.25 + 0.75 * rel, 0, 1);
}
