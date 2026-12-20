// Présentation du match (V0.2) : lecture différée et mise en scène des décisions.
//
// Problème de la V0.1 : en mode accéléré, le match passait d'un coup de ×90 à
// une image figée au moment d'une décision ; le contexte était difficile à lire.
//
// Principe : le moteur simule légèrement EN AVANCE sur l'affichage (au plus
// ≈ 0,3 s réelle). Chaque pas simulé est enregistré (positions, ballon,
// vitesse souhaitée pour cet instant). L'affichage rejoue ces images ; comme
// il « connaît » les prochaines secondes, il peut ralentir progressivement
// avant un temps fort ou une décision, et arriver sur l'image de la décision
// au ralenti, après avoir montré la construction de l'action.
//
// Garanties :
//  - le moteur n'est jamais modifié : il exécute exactement les mêmes pas
//    (même graine → même match) ; seule la cadence d'affichage change ;
//  - la fréquence des décisions est celle du directeur de situations ;
//  - les images enregistrées servent aussi au « revoir » des secondes
//    précédant une décision, sans toucher à l'état de la simulation ;
//  - le retard d'affichage reste inférieur à ≈ 0,3 s réelle : les commandes
//    du joueur (posture, appel, ordres) restent réactives.
import { DT } from '../core/constants.js';
import { AUTO_SPEEDS, STAGING, involvement, anticipationCap, aftermathCap } from './pacing.js';

const HISTORY = 14;   // s simulées conservées derrière l'affichage (revoir)

export class Presenter {
  /**
   * @param {Match} match
   * @param {Player} human
   * @param {object} o
   *   director : SituationDirector (anticipation et décisions)
   *   staging  : paramètres de mise en scène (pacing.STAGING)
   *   speeds   : vitesses du mode automatique (pacing.AUTO_SPEEDS)
   */
  constructor(match, human, { director = null, staging = STAGING, speeds = AUTO_SPEEDS } = {}) {
    this.m = match;
    this.p = human;
    this.director = director;
    this.S = staging;
    this.speeds = speeds;
    this.base = null;          // vitesse fixe (modes manuels) ; null = automatique
    this.players = match.teams.flatMap((t) => t.players);
    this.frames = [];
    this.t = match.time;       // temps simulé affiché
    this.speed = speeds.calm;
    this.level = 'calm';
    this.reason = '';
    this.holdUntil = -Infinity;
    this.holdWant = Infinity;
    this.decisionAt = -Infinity;
    this.replay = null;
    this.record();
  }

  setBase(v) { this.base = v; }

  // ------------------------------------------------------------ enregistrement

  /** Vitesse souhaitée pour l'état courant du moteur (avant lissage). */
  wantNow() {
    const m = this.m;
    const inv = involvement(m, this.p);
    let want, level = inv.level, reason = inv.reason;
    if (this.base != null) { want = this.base; level = 'manual'; reason = ''; }
    else {
      want = this.speeds[inv.level];
      // Maintien d'une seconde simulée après une action (lisibilité).
      if (inv.level !== 'calm') { this.holdUntil = m.time + 1; this.holdWant = want; }
      else if (m.time < this.holdUntil) want = Math.min(want, this.holdWant);
    }
    let ant = null;
    if (this.director) {
      const a = this.director.anticipate();
      if (a.tension > 0) {
        // L'anticipation géométrique sert à la mise en évidence ; le ralentissement
        // avant une décision vient de la lecture différée (connaissance exacte).
        ant = { tension: a.tension, ids: a.actors.map((q) => q.id), type: a.type };
        if (this.S.anticipationSlows) {
          const cap = anticipationCap(a.tension, this.S);
          if (cap < want) { want = cap; level = 'approach'; reason = 'action en approche'; }
        }
      }
    }
    return { want, level, reason, ant };
  }

  /** Enregistre l'état du moteur (une image par pas simulé). */
  record() {
    const m = this.m, b = m.ball;
    const n = this.players.length;
    const P = new Float32Array(n * 3);
    this.players.forEach((q, i) => { P[i * 3] = q.pos.x; P[i * 3 + 1] = q.pos.y; P[i * 3 + 2] = q.facing; });
    const w = this.wantNow();
    this.frames.push({
      t: m.time, P, ball: [b.x, b.y, b.z || 0],
      dir: m.teams.map((t) => t.dir), lineU: m.teams.map((t) => t.tac.lineU),
      phase: m.phase, ...w,
    });
  }

  get head() { return this.frames[this.frames.length - 1]; }

  /** Le moteur est-il arrêté (décision, mi-temps, fin) ? */
  engineHalted() {
    const m = this.m;
    return m.paused || m.finished || m.phase === 'halftime';
  }

  /** Avance le moteur pour garder l'avance nécessaire sur l'affichage. */
  feed(lead) {
    let n = 0;
    while (!this.engineHalted() && this.head.t < this.t + lead && n < 800) {
      this.m.step(DT);
      this.record();
      n++;
    }
    // Purge de l'historique (on garde de quoi revoir les dernières secondes).
    const keep = this.t - HISTORY;
    let k = 0;
    while (k < this.frames.length - 2 && this.frames[k + 1].t < keep) k++;
    if (k) this.frames.splice(0, k);
  }

  // ------------------------------------------------------------ lecture

  /** Image affichée (ou interpolée) au temps simulé t. */
  frameAt(t) {
    const F = this.frames;
    let lo = 0, hi = F.length - 1;
    if (t <= F[0].t) return { a: F[0], b: F[0], k: 0 };
    if (t >= F[hi].t) return { a: F[hi], b: F[hi], k: 0 };
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (F[mid].t <= t) lo = mid; else hi = mid; }
    return { a: F[lo], b: F[hi], k: (t - F[lo].t) / Math.max(1e-9, F[hi].t - F[lo].t) };
  }

  /**
   * Vitesse plafond imposée par les images à venir : pour arriver à la vitesse
   * v_f sur une image située Δ secondes simulées plus loin, en ralentissant de
   * façon exponentielle (constante τ, en secondes réelles), il faut rouler au
   * plus à v_f + Δ/τ. On ralentit donc AVANT l'action, jamais après.
   */
  limitAhead() {
    const F = this.frames;
    let lim = Infinity, why = null;
    for (let i = F.length - 1; i >= 0; i--) {
      const f = F[i];
      if (f.t < this.t) break;
      const tau = f.level === 'key' || f.level === 'danger' ? this.S.tauDown * 0.6 : this.S.tauDown;
      const v = f.want + (f.t - this.t) / tau;
      if (v < lim) { lim = v; why = f; }
    }
    // Décision en attente au bout du tampon : on y arrive au ralenti, en
    // laissant voir les dernières secondes de la construction de l'action
    // (vitesse proportionnelle au temps restant : ≈ ×2,5 à 1 s, ×4,5 à 3 s).
    if (this.m.paused && this.director?.pending) {
      const d = this.head.t - this.t;
      const v = Math.min(this.S.nearSpeed * (1 + d / this.S.buildUp), this.S.nearSpeed + d / this.S.tauDown);
      if (v < lim) { lim = v; why = { level: 'approach', reason: 'décision', want: this.S.nearSpeed }; }
    }
    return { lim, why };
  }

  /** Une décision est-elle prête à être montrée (l'affichage l'a rejointe) ? */
  get atDecision() { return !!(this.m.paused && this.director?.pending && this.t >= this.head.t - 1e-6); }
  /** L'affichage a-t-il rejoint le moteur arrêté (mi-temps, fin) ? */
  get caughtUp() { return this.t >= this.head.t - 1e-6; }

  /** À appeler quand une décision vient d'être prise. */
  noteDecision() { this.decisionAt = this.m.time; this.t = Math.max(this.t, this.head.t); }

  /** Rejoint immédiatement le moteur (ex. sélection tactile : on agit sur l'état réel). */
  sync() { this.t = this.head.t; }

  /**
   * Avance l'affichage de realDt secondes réelles. Retourne la vitesse appliquée.
   * Ne fait rien pendant un « revoir ».
   */
  advance(realDt) {
    if (this.replay) return this.stepReplay(realDt);
    const here = this.frameAt(this.t).a;
    // Vitesse visée pour l'image affichée (lissée en accélération).
    let target = here.want, level = here.level, reason = here.reason;
    const after = aftermathCap(this.t - this.decisionAt, this.S);
    if (after < target) { target = after; level = 'after'; reason = 'votre choix au ralenti'; }
    const { lim, why } = this.limitAhead();
    if (lim < target) { target = lim; if (why) { const calm = why.level === 'calm' || why.level === 'manual'; level = calm ? 'approach' : why.level; reason = calm ? 'action en approche' : why.reason || 'action en approche'; } }
    if (target < this.speed) this.speed = target;
    else {
      const k = Math.min(1, realDt / 0.2);
      this.speed = Math.min(target, this.speed * Math.pow(target / Math.max(0.5, this.speed), k));
    }
    this.level = this.speed >= this.speeds.calm * 0.95 ? 'calm' : level;
    this.reason = this.level === 'calm' ? '' : reason;
    // Avance du moteur : assez d'avance pour voir venir un ralentissement.
    const lead = this.S.tauDown * this.speed + this.speed * realDt * 2 + DT * 2;
    this.feed(lead);
    this.t = Math.min(this.t + this.speed * realDt, this.head.t);
    return this.speed;
  }

  // ------------------------------------------------------------ revoir

  /** Revoir les `seconds` secondes simulées précédant l'image affichée (sans toucher au moteur). */
  startReplay(seconds = this.S.replaySeconds + 2, speed = 1) {
    const end = this.t;
    const start = Math.max(this.frames[0].t, end - seconds);
    if (end - start < 0.5) return false;
    this.replay = { start, end, t: start, speed };
    return true;
  }

  stopReplay() { this.replay = null; }

  stepReplay(realDt) {
    const r = this.replay;
    r.t = Math.min(r.end, r.t + realDt * r.speed);
    if (r.t >= r.end) this.replay = null;
    return r.speed;
  }

  /** Temps simulé actuellement dessiné. */
  get shownTime() { return this.replay ? this.replay.t : this.t; }

  // ------------------------------------------------------------ rendu

  /**
   * Objet « vue » compatible avec PitchRenderer.draw : mêmes champs que le
   * match, positions tirées des images enregistrées. Les joueurs de la vue
   * héritent (prototype) des joueurs réels sans jamais les modifier.
   */
  view() {
    if (!this._view) {
      const views = this.players.map((q) => Object.create(q));
      const byTeam = this.m.teams.map((t) => views.filter((v) => v.team === t));
      this._view = {
        teams: this.m.teams.map((t, i) => ({ dir: t.dir, tac: { lineU: 0 }, players: byTeam[i], colors: t.colors })),
        ball: { x: 0, y: 0, z: 0, prev: { x: 0, y: 0, z: 0 } },
        time: 0, views,
      };
    }
    const V = this._view;
    const { a, b, k } = this.frameAt(this.shownTime);
    V.time = this.m.time;
    a.dir.forEach((d, i) => { V.teams[i].dir = d; V.teams[i].tac.lineU = a.lineU[i]; });
    V.views.forEach((v, i) => {
      v.prev = { x: a.P[i * 3], y: a.P[i * 3 + 1] };
      v.pos = { x: b.P[i * 3], y: b.P[i * 3 + 1] };
      v.facing = k < 0.5 ? a.P[i * 3 + 2] : b.P[i * 3 + 2];
    });
    V.ball.prev = { x: a.ball[0], y: a.ball[1], z: a.ball[2] };
    V.ball.x = b.ball[0]; V.ball.y = b.ball[1]; V.ball.z = b.ball[2];
    V.alpha = k;
    V.frame = a;
    return V;
  }

  /** Position affichée d'un joueur (pour les surcouches). */
  shownPos(q) {
    const i = this.players.indexOf(q);
    const { a, b, k } = this.frameAt(this.shownTime);
    if (i < 0) return q.pos;
    return { x: a.P[i * 3] + (b.P[i * 3] - a.P[i * 3]) * k, y: a.P[i * 3 + 1] + (b.P[i * 3 + 1] - a.P[i * 3 + 1]) * k };
  }
}

/**
 * Durée réelle d'un match présenté (tests, réglage) : simule l'affichage à
 * 60 images/s, décisions comprises (`decisionSeconds` chacune).
 */
export function presentMatch(match, human, director, { decisionSeconds = 4, base = null, staging = STAGING, replay = false } = {}) {
  const pr = new Presenter(match, human, { director, staging });
  if (base != null) pr.setBase(base);
  const dt = 1 / 60;
  let real = 0, decisions = 0;
  const atPrompt = [], hist = {};
  const speedsBefore = [];
  const recent = [];
  while (!match.finished || !pr.caughtUp) {
    if (pr.atDecision) {
      decisions++;
      atPrompt.push(pr.speed);
      speedsBefore.push(Math.max(...recent.filter((x) => x.t > pr.t - 1.5).map((x) => x.v)));
      real += decisionSeconds;
      if (replay) { pr.startReplay(); while (pr.replay) { pr.advance(dt); real += dt; } }
      match.autoResolve(match);
      pr.noteDecision();
      continue;
    }
    if (match.phase === 'halftime' && pr.caughtUp) { match.startSecondHalf(); pr.record(); continue; }
    if (match.finished && pr.caughtUp) break;
    const v = pr.advance(dt);
    recent.push({ t: pr.t, v }); if (recent.length > 400) recent.shift();
    real += dt;
    hist[pr.level] = (hist[pr.level] || 0) + dt;
  }
  return { real, decisions, atPrompt, speedsBefore, hist };
}
