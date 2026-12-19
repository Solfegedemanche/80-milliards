// Assemblage d'une partie : match + joueur incarné + situations + évaluation
// + commentaire. Utilisé par l'interface comme par les tests (mode headless).
//
// Pour incarner un autre poste plus tard, il suffit de changer `slot`
// (et de fournir les situations adaptées) : le moteur ne connaît que des
// contrôleurs.
import { Match } from '../engine/match.js';
import { getClub } from '../data/teams.js';
import { coachBriefing } from '../tactics/instructions.js';
import { directOpponent } from '../engine/tactics.js';
import { HumanController } from '../control/human-controller.js';
import { SituationDirector } from '../control/situations.js';
import { PlayerEvaluator } from '../rating/evaluator.js';
import { createCommentary } from '../commentary/fr.js';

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
 *  onLine     : rappel du commentaire
 */
export function createSession({ opponent = 'sablecourt', seed = 1, halfLength = 900, level = 'key', timeLimit = 8, headless = false, onLine } = {}) {
  const controller = new HumanController();
  const home = getClub(HUMAN_CLUB), away = getClub(opponent);
  const match = new Match({ home, away, seed, halfLength, controllers: { [`${HUMAN_SLOT}:H`]: controller } });
  const human = match.teams[0].players.find((p) => p.slot.id === HUMAN_SLOT);
  const rival = directOpponent(match, human);
  const coach = coachBriefing(away, rival ? rival.name : 'leur ailier');
  human.mentality = coach.mentality;
  human.tightMarking = coach.tightMarking;
  const director = new SituationDirector(match, human, { level, coach, headless, timeLimit });
  const evaluator = new PlayerEvaluator(match, human, { coach });
  const commentary = createCommentary(match, { humanId: human.id, onLine });
  return { match, human, rival, coach, director, evaluator, commentary, controller };
}

/** Demande de ballon du joueur incarné : appel dans le couloir pendant ~3,5 s. */
export function callForBall(session) {
  const { match, human } = session;
  if (match.possession !== human.team.index || match.phase !== 'play' || human.sentOff) return false;
  if (match.ball.owner === human) return false;
  match.callForBall = { player: human, until: match.time + 3.5 };
  human.intent = { kind: 'call', until: match.time + 3.5, since: match.time };
  human.nextThink = 0;
  match.events.emit({ type: 'call_for_ball', t: match.clock(), player: human });
  return true;
}
