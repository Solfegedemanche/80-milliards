// Requêtes géométriques et modèles d'évaluation utilisés par l'IA,
// l'interface (estimation de risque) et l'évaluation du joueur.
import { PITCH, PLAYER, POST_LOW, POST_HIGH } from '../core/constants.js';
import { uOf, vOf, attackGoal, ownGoal } from '../core/frame.js';
import { dist, segmentDistance, clamp } from '../core/vec.js';
import { maxSpeed, rollTimeTo, rollSpeedAt } from './physics.js';
import { strikeSkill } from './attrs.js';

const sigmoid = (x) => 1 / (1 + Math.exp(-x));

/**
 * Valeur (probabilité approximative de marquer dans l'action) d'une possession
 * à la position (u, v) du repère de l'équipe en possession.
 */
export function threat(u, v) {
  const dx = PITCH.L - u, dy = PITCH.W / 2 - v;
  const d = Math.hypot(dx, dy);
  // Angle d'ouverture du but : les positions excentrées près de la ligne valent peu.
  const a1 = Math.atan2(POST_LOW - v, Math.max(0.3, dx));
  const a2 = Math.atan2(POST_HIGH - v, Math.max(0.3, dx));
  const theta = Math.abs(a2 - a1);
  const central = 1 - Math.min(1, Math.abs(dy) / 34);
  return 0.01 + 0.42 * sigmoid(-2.6 + 3.6 * theta - 0.05 * d) + 0.03 * (u / PITCH.L) ** 2 + 0.012 * central * (u / PITCH.L);
}

/** Valeur d'une position monde pour une équipe (dir). */
export function threatAt(dir, p) {
  return threat(uOf(dir, p.x), vOf(dir, p.y));
}

/** Coût d'une perte de balle à la position p (monde) pour l'équipe dir. */
export function lossCost(dir, p) {
  return threatAt(-dir, p) * 0.9 + 0.006;
}

/** Angle d'ouverture du but depuis p (monde), pour le but attaqué par dir. */
export function goalAngle(dir, p) {
  const gx = dir > 0 ? PITCH.L : 0;
  const a1 = Math.atan2(POST_LOW - p.y, gx - p.x);
  const a2 = Math.atan2(POST_HIGH - p.y, gx - p.x);
  let d = Math.abs(a1 - a2);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return d;
}

/** Pression adverse sur un point (0 = libre, ~1 = harcelé). */
export function pressureAt(p, opponents, radius = 4.5) {
  let s = 0;
  for (const o of opponents) {
    if (o.sentOff) continue;
    const d = dist(p, o.pos);
    if (d < radius) s += (1 - d / radius) ** 1.3;
  }
  return Math.min(1.5, s);
}

export function nearest(p, players, exclude = null) {
  let best = null, bd = Infinity;
  for (const q of players) {
    if (q === exclude || q.sentOff) continue;
    const d = dist(p, q.pos);
    if (d < bd) { bd = d; best = q; }
  }
  return { player: best, d: bd };
}

/**
 * Modèle d'expected goals. Prend en compte l'angle d'ouverture,
 * la pression, les joueurs dans le cône de tir, la position du gardien,
 * la surface de contact (tête) et la qualité du tireur.
 */
export function shotXg(shooter, pos, dir, opponents, { header = false, volley = false } = {}) {
  const goal = attackGoal(dir);
  const d = dist(pos, goal);
  if (d > 35) return 0.005;
  const gx = goal.x;
  const a1 = Math.atan2(POST_LOW - pos.y, gx - pos.x);
  const a2 = Math.atan2(POST_HIGH - pos.y, gx - pos.x);
  const lo = Math.min(a1, a2), hi = Math.max(a1, a2);
  const theta = goalAngle(dir, pos);
  // Modèle logistique angle + distance (ordre de grandeur des modèles publics).
  let xg = sigmoid(-0.75 + 1.65 * theta - 0.105 * d);
  // Part du but masquée par le gardien (portée ~1,3 m) et par les défenseurs.
  let covered = 0;
  let blockers = 0;
  for (const o of opponents) {
    if (o.sentOff) continue;
    const od = dist(o.pos, pos);
    if (od < 0.3 || od > d + 1) continue;
    const ang = Math.atan2(o.pos.y - pos.y, o.pos.x - pos.x);
    const half = Math.atan((o.isGK ? 1.3 : 0.45) / od);
    const ilo = Math.max(lo, ang - half), ihi = Math.min(hi, ang + half);
    if (ihi > ilo) {
      const frac = (ihi - ilo) / Math.max(1e-6, hi - lo);
      if (o.isGK) covered = Math.max(covered, frac);
      else blockers += frac;
    }
  }
  xg *= 1 - 0.72 * covered;
  xg *= Math.max(0.25, 1 - 0.8 * Math.min(1, blockers));
  const press = pressureAt(pos, opponents, 3);
  xg *= 1 - Math.min(0.45, press * 0.32);
  if (header) xg *= 0.55;
  // V1.2 : tirs lointains au-delà de 16 m, volées à mi-hauteur.
  const dG = Math.hypot(attackGoal(dir).x - pos.x, attackGoal(dir).y - pos.y);
  const skill = header ? shooter.attrs.heading : strikeSkill(shooter, 'shot', dG, { volley });
  if (volley) xg *= 0.7;
  xg *= 0.75 + (skill / 100) * 0.4;
  return clamp(xg, 0.003, 0.8);
}

/** Temps nécessaire à un joueur pour atteindre un point (réaction comprise). */
export function timeToReach(p, pt, reaction = 0.22) {
  const d = Math.max(0, dist(p.pos, pt) - PLAYER.reach);
  const v = maxSpeed(p);
  // Tenir compte de la vitesse actuelle projetée sur la direction.
  const dx = pt.x - p.pos.x, dy = pt.y - p.pos.y;
  const dd = Math.hypot(dx, dy) || 1;
  const along = (p.vel.x * dx + p.vel.y * dy) / dd;
  const startBonus = clamp(along / v, -0.5, 1) * 0.25;
  const stun = p.stunUntil > p.now ? p.stunUntil - p.now : 0;
  return d / v + reaction - startBonus + 0.12 + stun;
}

/**
 * Probabilité qu'une passe au sol de `from` vers `to` (monde) avec la vitesse v0
 * arrive au receveur sans être interceptée.
 */
export function groundPassSuccess(from, to, v0, opponents, receiver = null) {
  const D = dist(from, to);
  if (D < 0.5) return 0.98;
  let pOk = 1;
  const step = 2.2;
  for (const o of opponents) {
    if (o.sentOff) continue;
    // Rapide élimination : trop loin de la ligne de passe.
    const s = segmentDistance(o.pos, from, to);
    if (s.d > 14) continue;
    let worst = 0;
    for (let k = Math.min(step, D); k <= D + 0.01; k += step) {
      const t = k / D;
      const pt = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
      const tb = rollTimeTo(v0, k);
      if (!isFinite(tb)) { worst = Math.max(worst, 0.9); break; }
      const to_ = timeToReach(o, pt, o.isGK ? 0.15 : 0.22);
      const margin = tb - to_;
      // Balle rapide = interception plus difficile.
      const speed = rollSpeedAt(v0, k);
      const hardness = clamp((speed - 9) * 0.035, 0, 0.35);
      const r = sigmoid((margin + 0.05) * 6) * (0.92 - hardness);
      if (r > worst) worst = r;
    }
    pOk *= 1 - worst;
  }
  if (receiver) {
    const tb = rollTimeTo(v0, D);
    const tr = timeToReach(receiver, to, 0.1);
    if (tr > tb + 0.6) pOk *= 0.55;
  }
  return clamp(pOk, 0.01, 0.99);
}

/** Probabilité de réussite d'une passe aérienne (contesté à la réception). */
export function loftedPassSuccess(to, flightT, opponents, receiver) {
  const tr = receiver ? timeToReach(receiver, to, 0.1) : flightT;
  let best = Infinity;
  for (const o of opponents) {
    if (o.sentOff) continue;
    const t = timeToReach(o, to, 0.2);
    if (t < best) best = t;
  }
  const recMargin = flightT + 0.4 - tr;     // receveur à l'heure ?
  const oppMargin = best - Math.max(tr, flightT); // avance du receveur sur l'adversaire
  let p = sigmoid(recMargin * 3) * sigmoid(oppMargin * 2.5 + 0.2);
  return clamp(p * 0.88, 0.02, 0.92);
}

/**
 * Temps au bout duquel un joueur peut intercepter un ballon libre,
 * à partir de la trajectoire prédite. Retourne {t, x, y} ou null.
 */
export function interceptOf(p, traj, maxZ = PLAYER.chestMax) {
  const reach = p.isGK ? PLAYER.gkReach : PLAYER.reach;
  const v = maxSpeed(p);
  const stun = p.stunUntil > p.now ? p.stunUntil - p.now : 0;
  for (const pt of traj) {
    if (pt.x < -1 || pt.x > PITCH.L + 1 || pt.y < -1 || pt.y > PITCH.W + 1) break;
    if (pt.z > maxZ) continue;
    const d = Math.max(0, Math.hypot(pt.x - p.pos.x, pt.y - p.pos.y) - reach);
    const t = d / v + 0.15 + stun;
    if (t <= pt.t) return { t: pt.t, x: pt.x, y: pt.y };
  }
  const last = traj[traj.length - 1];
  const d = Math.max(0, Math.hypot(last.x - p.pos.x, last.y - p.pos.y) - reach);
  return { t: Math.max(last.t, d / v + 0.15 + stun), x: last.x, y: last.y };
}

/** Le point est-il dans la surface de réparation défendue par l'équipe dir ? */
export function inOwnBox(dir, p) {
  const u = uOf(dir, p.x), v = vOf(dir, p.y);
  return u <= PITCH.boxL && Math.abs(v - PITCH.W / 2) <= PITCH.boxW / 2;
}

export function inAttackBox(dir, p) {
  return inOwnBox(-dir, p);
}

export { ownGoal, attackGoal };
