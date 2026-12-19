// Rythme de lecture du match.
//
// Le moteur simule TOUJOURS l'intégralité du match au même pas fixe : seul le
// nombre de pas exécutés par seconde réelle change. Trois rythmes :
//  - immersif   : vitesse choisie par le joueur (½× à 4×), tout est montré ;
//  - tempsforts : vitesse automatique, très rapide quand le jeu ne concerne pas
//                 le joueur, ralentie dès qu'une action l'implique ou qu'il y a
//                 danger devant un but (≈ 3 à 5 minutes réelles pour 90′) ;
//  - complet    : vitesse choisie par le joueur, jusqu'à 16×.
import { uOf, vOf } from '../core/frame.js';
import { dist } from '../core/vec.js';

export const RHYTHMS = {
  immersif: { label: 'Immersif', speeds: [0, 0.5, 1, 2, 4], default: 1.5, auto: false },
  tempsforts: { label: 'Temps forts', speeds: [0], default: null, auto: true },
  complet: { label: 'Complet', speeds: [0, 1, 2, 4, 8, 16], default: 4, auto: false },
};

/** Vitesses du mode Temps forts selon le niveau d'implication. */
export const AUTO_SPEEDS = { key: 2.5, player: 12, danger: 6, calm: 90 };

/**
 * Niveau d'implication du joueur incarné dans l'action en cours.
 * Retourne { level: 'key' | 'player' | 'danger' | 'calm', reason } :
 *  key    : action décisive du joueur (duel, choix en cours, ballon sous pression ou dans le dernier tiers)
 *  player : le joueur participe (ballon sans pression, passe pour lui, ballon proche)
 *  danger : tir, occasion, penalty, but
 *  calm   : le reste du match (simulé intégralement, en accéléré)
 */
export function involvement(match, p) {
  const ball = match.ball;
  if (match.phase !== 'play') {
    const r = match.restart;
    if (match.phase === 'goal') return { level: 'danger', reason: 'but' };
    if (r && r.type === 'penalty') return { level: 'danger', reason: 'penalty' };
    if (r && r.taker === p) return { level: 'player', reason: 'vous jouez le coup de pied arrêté' };
    return { level: 'calm', reason: 'arrêt de jeu' };
  }
  if (p.sentOff) return { level: 'calm', reason: 'expulsé' };
  const c = ball.owner;
  const dir = p.team.dir;
  if (c === p) {
    const press = p.team.opponent.active.some((o) => dist(o.pos, p.pos) < 4.5);
    return press || uOf(dir, p.pos.x) > 65 ? { level: 'key', reason: 'ballon sous pression' } : { level: 'player', reason: 'ballon' };
  }
  if (!c && ball.flight?.intended === p) return { level: 'player', reason: 'passe pour vous' };
  if (p.intent && p.intent.until > match.time && !p.intent.auto) return { level: 'key', reason: 'votre choix' };
  if (c && c.team !== p.team) {
    const cu = uOf(dir, c.pos.x), cv = vOf(dir, c.pos.y);
    if (dist(c.pos, p.pos) < 7 && cu < 50) return { level: 'key', reason: 'duel' };
    if (cu < 16.5 && Math.abs(cv - 34) < 20) return { level: 'danger', reason: 'danger' };
  }
  if (ball.flight?.kind === 'shot') return { level: 'danger', reason: 'tir' };
  if (c && c.team === p.team) {
    const cu = uOf(dir, c.pos.x), cv = vOf(dir, c.pos.y);
    if (cu > 88.5 && Math.abs(cv - 34) < 20) return { level: 'danger', reason: 'occasion' };
  }
  return { level: 'calm', reason: '' };
}

/**
 * Régulateur de vitesse du mode Temps forts.
 * Ralentit immédiatement, accélère progressivement et maintient le ralenti
 * un court instant (en temps réel) pour que l'action reste lisible.
 */
export class Pacer {
  constructor({ speeds = AUTO_SPEEDS, hold = 0.35, ramp = 0.2 } = {}) {
    this.speeds = speeds;
    this.hold = hold;     // s réelles de maintien après la fin d'une action
    this.ramp = ramp;     // s réelles pour remonter à pleine vitesse
    this.speed = speeds.calm;
    this.slowUntil = 0;
    this.level = 'calm';
    this.reason = '';
    this.clock = 0;       // temps réel cumulé
  }

  /** Avance le régulateur de realDt secondes réelles ; retourne la vitesse à appliquer. */
  update(match, p, realDt) {
    this.clock += realDt;
    const inv = involvement(match, p);
    const target = this.speeds[inv.level];
    if (inv.level !== 'calm') {
      this.slowUntil = this.clock + this.hold;
      this.level = inv.level;
      this.reason = inv.reason;
      if (target < this.speed) this.speed = target;
      else this.speed = Math.min(target, this.speed + (target - this.speed) * Math.min(1, realDt / this.ramp));
    } else if (this.clock < this.slowUntil) {
      // maintien : on garde la vitesse lente un instant
    } else {
      this.level = 'calm';
      this.reason = '';
      // Accélération exponentielle (la vitesse est multipliée, pas incrémentée).
      const k = Math.min(1, realDt / this.ramp);
      this.speed = Math.min(target, this.speed * Math.pow(target / Math.max(0.5, this.speed), k));
    }
    return this.speed;
  }
}

/**
 * Estimation de la durée réelle d'un match en mode Temps forts (tests, réglage).
 * Fait tourner le match pas à pas en tenant le compte du temps réel consommé.
 */
export function estimateRealDuration(match, p, dt, { decisionSeconds = 4 } = {}) {
  const pacer = new Pacer();
  let real = 0, decisions = 0;
  const hist = { key: 0, player: 0, danger: 0, calm: 0 };
  while (!match.finished) {
    if (match.phase === 'halftime') match.startSecondHalf();
    if (match.paused) { decisions++; real += decisionSeconds; match.autoResolve(match); continue; }
    const speed = pacer.update(match, p, real === 0 ? 0.016 : dt / pacer.speed);
    const rd = dt / speed;
    real += rd;
    hist[pacer.level] += rd;
    match.step(dt);
  }
  return { real, decisions, hist };
}
