// Contrôleur IA : délègue aux modules d'IA du moteur.
// Un contrôleur décide pour UN joueur ; le moteur l'interroge
//  - think(match, p)        : déplacement hors ballon
//  - onBall(match, p, r)    : choix d'une option quand p a le ballon
// Un autre contrôleur (humain, réseau, script de test) peut le remplacer
// pour n'importe quel poste sans toucher au moteur.
import { offBallPlan } from '../engine/ai/offball.js';
import { listOptions, chooseOption } from '../engine/ai/onball.js';
import { respondToCall } from './call.js';

export class AIController {
  constructor() { this.kind = 'ai'; }
  think(match, p) {
    const plan = offBallPlan(match, p);
    p.target = plan.target;
    p.pace = plan.pace;
    p.mode = plan.mode;
    return plan;
  }
  onBall(match, p, restart = null) {
    const opts = listOptions(match, p, { restart });
    const pick = chooseOption(match, p, opts);
    // Demande de ballon d'un coéquipier : évaluée, jamais imposée.
    if (match.callForBall && !restart) return respondToCall(match, p, opts, pick) || pick;
    return pick;
  }
  update() {}
}

export const sharedAI = new AIController();
