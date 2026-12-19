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
export const AUTO_SPEEDS = { key: 2.5, player: 14, danger: 6, calm: 110 };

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
  // Intention choisie en cours : l'exécution est déjà montrée au ralenti par la
  // mise en scène (V0.2) ; ensuite le jeu suit à vitesse « participation ».
  if (p.intent && p.intent.until > match.time && !p.intent.auto) return { level: 'player', reason: 'votre choix' };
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

/** Mise en scène des décisions (V0.2), en secondes SIMULÉES sauf mention. */
export const STAGING = {
  anticipateFrom: 0.12,  // tension à partir de laquelle on ralentit
  farSpeed: 24,          // vitesse plafond au début de l'approche
  nearSpeed: 1.3,        // vitesse plafond quand la situation est imminente
  buildUp: 1.0,          // s simulées : profil d'arrivée sur une décision (×2,5 à 1 s, ×4,5 à 3 s)
  anticipationSlows: false, // l'anticipation géométrique ne sert qu'à la mise en évidence
  afterSpeed: 1.6,       // exécution du choix au ralenti…
  afterHold: 1.7,        // … pendant ce temps simulé…
  afterRamp: 2.0,        // … puis ré-accélération progressive
  tauDown: 0.3,          // s RÉELLES : constante de temps du ralentissement progressif
  replayAbove: 6,        // revoir automatiquement si la décision arrive au-delà de cette vitesse
  replaySeconds: 3,      // durée simulée revue (ralenti automatique)
  replaySpeed: 1.25,
};

/** Vitesse plafond liée à l'imminence d'une situation (Infinity = aucune). */
export function anticipationCap(tension, S = STAGING) {
  if (!(tension > S.anticipateFrom)) return Infinity;
  const k = Math.min(1, (tension - S.anticipateFrom) / (1 - S.anticipateFrom));
  return Math.exp(Math.log(S.farSpeed) + (Math.log(S.nearSpeed) - Math.log(S.farSpeed)) * k);
}

/** Vitesse plafond après une décision (exécution et conséquences au ralenti). */
export function aftermathCap(elapsed, S = STAGING) {
  if (!(elapsed >= 0)) return Infinity;
  if (elapsed < S.afterHold) return S.afterSpeed;
  const k = (elapsed - S.afterHold) / S.afterRamp;
  if (k >= 1) return Infinity;
  return S.afterSpeed * Math.pow(S.farSpeed / S.afterSpeed, k);
}

/**
 * Régulateur de vitesse.
 *  - Temps forts : vitesse automatique selon l'implication du joueur.
 *  - Immersif / Complet : vitesse choisie (`base`).
 * Dans les deux cas (V0.2), la vitesse est plafonnée à l'approche d'une
 * situation interactive (ralentissement progressif) et juste après une
 * décision (exécution au ralenti), puis ré-accélère progressivement.
 * Le moteur n'est jamais modifié : seul le nombre de pas par seconde réelle change.
 */
export class Pacer {
  constructor({ speeds = AUTO_SPEEDS, hold = 0.35, ramp = 0.2, staging = STAGING } = {}) {
    this.speeds = speeds;
    this.hold = hold;     // s réelles de maintien après la fin d'une action
    this.ramp = ramp;     // s réelles pour remonter à pleine vitesse
    this.S = staging;
    this.speed = speeds.calm;
    this.slowUntil = 0;
    this.level = 'calm';
    this.reason = '';
    this.clock = 0;       // temps réel cumulé
    this.afterStart = -Infinity;
    this.tension = 0;
  }

  /** À appeler quand le joueur vient de décider (temps simulé courant). */
  noteDecision(match) { this.afterStart = match.time; }

  /**
   * Avance le régulateur de realDt secondes réelles ; retourne la vitesse à appliquer.
   * opts.tension : imminence d'une situation (SituationDirector.anticipate) ;
   * opts.base    : vitesse choisie par le joueur (modes manuels) ; absent = automatique.
   */
  update(match, p, realDt, { tension = 0, base = null } = {}) {
    this.clock += realDt;
    this.tension = tension;
    const inv = involvement(match, p);
    let target, instant = false;
    if (base != null) {
      target = base;
      this.level = 'manual'; this.reason = '';
    } else {
      target = this.speeds[inv.level];
      if (inv.level !== 'calm') {
        this.slowUntil = this.clock + this.hold;
        this.level = inv.level; this.reason = inv.reason;
        instant = inv.level === 'key' || inv.level === 'danger';
      } else if (this.clock < this.slowUntil) {
        target = Math.min(target, this.speed); // maintien : on garde la vitesse lente un instant
      } else { this.level = 'calm'; this.reason = ''; }
    }
    const ca = anticipationCap(tension, this.S);
    const cb = aftermathCap(match.time - this.afterStart, this.S);
    if (Math.min(ca, cb) < target) {
      target = Math.min(ca, cb);
      if (cb <= ca) { this.level = 'after'; this.reason = 'votre choix au ralenti'; }
      else { this.level = 'approach'; this.reason = 'action en approche'; }
    }
    if (target < this.speed) {
      // Ralentissement : immédiat pour une action décisive, progressif sinon.
      this.speed = instant ? target : Math.max(target, this.speed * Math.pow(target / this.speed, Math.min(1, realDt / this.S.tauDown)));
    } else {
      // Accélération exponentielle (la vitesse est multipliée, pas incrémentée).
      const k = Math.min(1, realDt / this.ramp);
      this.speed = Math.min(target, this.speed * Math.pow(target / Math.max(0.5, this.speed), k));
    }
    return this.speed;
  }
}

/**
 * Estimation de la durée réelle d'un match (tests, réglage).
 * Fait tourner le match pas à pas en tenant le compte du temps réel consommé,
 * décisions, ralentis d'approche et d'exécution compris.
 *  director : SituationDirector (anticipation) — facultatif
 *  base     : vitesse fixe (modes manuels) — absent = Temps forts
 */
export function estimateRealDuration(match, p, dt, { decisionSeconds = 4, director = null, base = null, staging = STAGING, autoReplay = false } = {}) {
  const pacer = new Pacer({ staging });
  if (base != null) pacer.speed = base;
  let real = 0, decisions = 0, replays = 0;
  const hist = { key: 0, player: 0, danger: 0, calm: 0, approach: 0, after: 0, manual: 0 };
  const atPrompt = [];
  while (!match.finished) {
    if (match.phase === 'halftime') match.startSecondHalf();
    if (match.paused) {
      decisions++;
      atPrompt.push(pacer.speed);
      real += decisionSeconds;
      if (autoReplay && pacer.speed > staging.replayAbove) { replays++; real += staging.replaySeconds / staging.replaySpeed; }
      match.autoResolve(match);
      pacer.noteDecision(match);
      continue;
    }
    const tension = director ? director.anticipate().tension : 0;
    const speed = pacer.update(match, p, real === 0 ? 0.016 : dt / pacer.speed, { tension, base });
    const rd = dt / speed;
    real += rd;
    hist[pacer.level] = (hist[pacer.level] || 0) + rd;
    match.step(dt);
  }
  return { real, decisions, replays, hist, atPrompt };
}
