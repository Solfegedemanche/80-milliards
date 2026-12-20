// Assemblage d'une partie : match + joueur incarné + situations + évaluation
// + commentaire. Utilisé par l'interface comme par les tests (mode headless).
//
// V1 : n'importe quel poste peut être incarné (`slot`) ; les situations, les
// consignes et l'évaluation sont alors celles du poste (roles/). Le moteur ne
// connaît que des contrôleurs.
import { Match } from '../engine/match.js';
import { getClub } from '../data/teams.js';
import { HumanController } from '../control/human-controller.js';
import { SituationDirector } from '../control/situations.js';
import { PlayerEvaluator } from '../rating/evaluator.js';
import { RoleEvaluator } from '../rating/role-evaluator.js';
import { familyOf, sideWord } from '../roles/roles.js';
import { rivalOf, roleBriefing } from '../roles/briefing.js';
import { createCommentary } from '../commentary/fr.js';
import { requestBall, trackCallOutcomes } from '../control/call.js';
import { completeAttrs } from '../engine/attrs.js';
import { XpLedger } from '../rating/xp-ledger.js';

export const HUMAN_CLUB = 'mirevent';
export const HUMAN_SLOT = 'LB';

/**
 * @param {object} o
 *  opponent   : id du club adverse
 *  seed       : graine
 *  halfLength : durée d'une mi-temps simulée (s)
 *  level      : 'off' | 'key' | 'all'  (situations interactives)
 *  timeLimit  : secondes pour décider (0 = illimité ; géré par l'interface)
 *  headless   : résolution automatique des décisions (tests)
 *  hints      : afficher les aides à la décision (risque, consignes, instinct)
 *  onLine     : rappel du commentaire
 *  V1 :
 *  homeClub   : définition du club du joueur (par défaut Étoile de Mirevent)
 *  awayClub   : définition du club adverse (sinon `opponent`)
 *  slot       : créneau incarné (par défaut LB)
 *  player     : joueur créé {name, number, attrs} placé sur ce créneau
 */
export function createSession({ opponent = 'sablecourt', seed = 1, halfLength = 900, level = 'key', timeLimit = 8, headless = false, hints = true, onLine,
  homeClub = null, awayClub = null, slot = HUMAN_SLOT, player = null } = {}) {
  const controller = new HumanController();
  let home = homeClub || getClub(HUMAN_CLUB);
  const away = awayClub || getClub(opponent);
  if (player) home = { ...home, overrides: { ...(home.overrides || {}), [slot]: { name: player.name, number: player.number, attrs: { ...player.attrs }, foot: player.foot } } };
  const match = new Match({ home, away, seed, halfLength, controllers: { [`${slot}:H`]: controller } });
  const human = match.teams[0].players.find((p) => p.slot.id === slot);
  if (!human) throw new Error(`Poste absent du système ${home.formation} : ${slot}`);
  const family = familyOf(human);
  const rival = rivalOf(match, human);
  const coach = roleBriefing(family, away, rival ? rival.name : family === 'FB' ? 'leur ailier' : 'leur joueur clé', sideWord(human));
  human.mentality = coach.mentality;
  human.tightMarking = coach.tightMarking;
  const director = new SituationDirector(match, human, { level, coach, headless, timeLimit, hints });
  const evaluator = family === 'FB' ? new PlayerEvaluator(match, human, { coach }) : new RoleEvaluator(match, human, { coach });
  trackCallOutcomes(match);
  const commentary = createCommentary(match, { humanId: human.id, onLine });
  const ledger = new XpLedger(match, human);
  return { match, human, rival, coach, director, evaluator, commentary, controller, family, ledger };
}

/**
 * Consigne de mentalité donnée par l'entraîneur (carrière) : le joueur la reçoit
 * ET l'évaluation la prend pour référence. V1.2 : auparavant seule la mentalité
 * du joueur changeait, et la suivre était compté comme un écart à la consigne.
 */
export function applyCoachMentality(session, mentality) {
  if (!mentality) return session;
  session.coach.mentality = mentality;
  session.human.mentality = mentality;
  return session;
}

/** Demande de ballon du joueur incarné : appel dans le couloir pendant ~3,5 s. */
export function callForBall(session) {
  return !!requestBall(session.match, session.human);
}

/**
 * V1.1 — entrée en jeu du joueur incarné à la mi-temps.
 * La première période est jouée sans interaction (le créneau est tenu par le
 * titulaire, piloté comme un joueur de l'IA), puis le joueur créé remplace le
 * titulaire : identité et attributs, fraîcheur physique, nouvelle évaluation
 * limitée à son temps de jeu. Le moteur n'est pas modifié.
 */
export function enterAtHalftime(session, player) {
  const { match, director } = session;
  const level = director.level;
  director.level = 'off';
  const auto = match.autoResolve;
  let n = 0;
  while (match.phase !== 'halftime' && !match.finished && n++ < 1e6) {
    if (match.paused) { if (auto) auto(match); else break; }
    match.step();
  }
  director.level = level;
  if (match.finished) return session;
  const h = session.human;
  const before = { ...match.stats.player.get(h.id) };
  h.name = player.name; h.number = player.number; h.attrs = completeAttrs(player.attrs); if (player.foot) h.foot = player.foot;
  h.stamina = 1; h.yellow = 0;
  match.startSecondHalf();
  const Ev = session.family === 'FB' ? PlayerEvaluator : RoleEvaluator;
  session.evaluator = new Ev(match, h, { coach: session.coach });
  session.ledger?.reset(); // l'expérience ne compte qu'à partir de l'entrée en jeu
  session.subOn = { minute: 46, statsBefore: before };
  return session;
}
