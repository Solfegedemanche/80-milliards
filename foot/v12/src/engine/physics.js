// Physique du ballon (sol + air) et cinématique des joueurs.
// Le roulement suit dv/dt = -(A + C·v), intégré analytiquement : la même
// formule sert à la planification des passes, donc l'IA « sait » exactement
// comment roule le ballon.
import { PHYS, PITCH } from '../core/constants.js';
import { clamp } from '../core/vec.js';

const A = PHYS.rollA, C = PHYS.rollC, K = A / C;

/** Avance une vitesse au sol de dt. Retourne {v, d} (nouvelle vitesse, distance parcourue). */
export function rollStep(v, dt) {
  if (v <= 0) return { v: 0, d: 0 };
  const tStop = Math.log((v + K) / K) / C;
  const t = Math.min(dt, tStop);
  const e = Math.exp(-C * t);
  const d = ((v + K) * (1 - e)) / C - K * t;
  const nv = t >= tStop ? 0 : (v + K) * e - K;
  return { v: Math.max(0, nv), d };
}

/** Distance parcourue au sol en t secondes avec une vitesse initiale v0. */
export function rollDistance(v0, t) {
  const tStop = Math.log((v0 + K) / K) / C;
  const tt = Math.min(t, tStop);
  return ((v0 + K) * (1 - Math.exp(-C * tt))) / C - K * tt;
}

/** Distance maximale d'un ballon roulant lancé à v0. */
export function rollMaxDistance(v0) {
  return rollDistance(v0, 1e3);
}

/** Temps pour parcourir d mètres au sol avec v0 (Infinity si inatteignable). */
export function rollTimeTo(v0, d) {
  if (d <= 0) return 0;
  if (rollMaxDistance(v0) < d) return Infinity;
  let lo = 0, hi = Math.log((v0 + K) / K) / C;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (rollDistance(v0, mid) < d) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Vitesse au sol après avoir parcouru d mètres depuis v0. */
export function rollSpeedAt(v0, d) {
  const t = rollTimeTo(v0, d);
  if (!isFinite(t)) return 0;
  return Math.max(0, (v0 + K) * Math.exp(-C * t) - K);
}

/** Vitesse initiale pour parcourir d mètres et arriver à la vitesse va. */
export function rollSpeedFor(d, va) {
  // f(v0) = (v0 - va)/C - (K/C)·ln((v0+K)/(va+K)) est croissante.
  const f = (v0) => (v0 - va) / C - (K / C) * Math.log((v0 + K) / (va + K));
  let lo = va, hi = 80;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < d) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Paramètres d'un ballon aérien qui retombe à distance d après un vol de durée T. */
export function loftFor(d, T) {
  return { vh: d / T, vz: (PHYS.g * T) / 2, apex: (PHYS.g * T * T) / 8 };
}

/** Avance le ballon libre de dt (modifie ball). */
export function stepBall(ball, dt) {
  const vh = Math.hypot(ball.vx, ball.vy);
  if (ball.z > 0 || ball.vz > 0) {
    // Vol : trajectoire balistique sans traînée.
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    ball.vz -= PHYS.g * dt;
    ball.z += ball.vz * dt;
    if (ball.z <= 0) {
      ball.z = 0;
      if (ball.vz < -2.2) {
        ball.vz = -ball.vz * PHYS.bounce;
        ball.vx *= PHYS.bounceFriction;
        ball.vy *= PHYS.bounceFriction;
        ball.bounces = (ball.bounces || 0) + 1;
      } else {
        ball.vz = 0;
      }
    }
    return;
  }
  if (vh <= 0.02) { ball.vx = 0; ball.vy = 0; return; }
  const { v, d } = rollStep(vh, dt);
  const ux = ball.vx / vh, uy = ball.vy / vh;
  ball.x += ux * d;
  ball.y += uy * d;
  ball.vx = ux * v;
  ball.vy = uy * v;
}

/**
 * Prédit la trajectoire du ballon libre.
 * Retourne un tableau de points {t, x, y, z} échantillonnés tous les `step`.
 */
export function predictBall(ball, horizon = 4, step = 0.1) {
  const b = { x: ball.x, y: ball.y, z: ball.z, vx: ball.vx, vy: ball.vy, vz: ball.vz };
  const out = [{ t: 0, x: b.x, y: b.y, z: b.z }];
  const sub = step / 2;
  for (let t = step; t <= horizon + 1e-6; t += step) {
    stepBall(b, sub);
    stepBall(b, sub);
    out.push({ t, x: b.x, y: b.y, z: b.z });
  }
  return out;
}

/** Vitesse maximale d'un joueur (m/s), fonction de la vitesse et de la fatigue. */
export function maxSpeed(p) {
  const base = 6.1 + p.attrs.pace * 0.032; // 6.1 → 9.3 m/s
  const fatigue = 0.84 + 0.16 * p.stamina;
  return base * fatigue * (p.speedMul || 1);
}

export function accelOf(p) {
  return 3.2 + p.attrs.accel * 0.035; // 3.2 → 6.7 m/s²
}

const SPEED_FRACTION = { walk: 0.28, jog: 0.55, run: 0.8, sprint: 1 };

/**
 * Déplace un joueur vers sa cible avec accélération bornée et arrivée douce.
 * Gère la fatigue. Modifie p.pos, p.vel, p.stamina.
 */
export function movePlayer(p, dt) {
  const target = p.target || p.pos;
  const dx = target.x - p.pos.x, dy = target.y - p.pos.y;
  const d = Math.hypot(dx, dy);
  let vmax = maxSpeed(p) * (SPEED_FRACTION[p.pace] ?? 0.55);
  if (p.hasBall) vmax *= (0.86 + p.attrs.dribbling * 0.0012) * (p.harassed ? 0.8 : 1);
  if (p.stunUntil > p.now) vmax *= 0.25;
  // Arrivée : ralentir dans les derniers mètres.
  const arrive = Math.min(vmax, Math.sqrt(2 * accelOf(p) * 0.8 * d));
  const dvx = d > 0.05 ? (dx / d) * arrive : 0;
  const dvy = d > 0.05 ? (dy / d) * arrive : 0;
  let ax = (dvx - p.vel.x) / dt, ay = (dvy - p.vel.y) / dt;
  let amax = accelOf(p) * (p.stunUntil > p.now ? 0.4 : 1);
  // Agilité (V1.2) : changements de direction plus ou moins vifs.
  const v2 = p.vel.x * p.vel.x + p.vel.y * p.vel.y;
  if (v2 > 4 && (dvx * p.vel.x + dvy * p.vel.y) < 0.5 * Math.sqrt(v2) * Math.hypot(dvx, dvy)) amax *= 0.82 + (p.attrs.agility ?? 60) * 0.003;
  const am = Math.hypot(ax, ay);
  if (am > amax) { ax *= amax / am; ay *= amax / am; }
  p.vel.x += ax * dt;
  p.vel.y += ay * dt;
  p.pos.x = clamp(p.pos.x + p.vel.x * dt, -2, PITCH.L + 2);
  p.pos.y = clamp(p.pos.y + p.vel.y * dt, -2, PITCH.W + 2);
  const sp = Math.hypot(p.vel.x, p.vel.y);
  if (sp > 0.3) p.facing = Math.atan2(p.vel.y, p.vel.x);
  // Fatigue : les efforts au-delà du trot coûtent, le repos récupère.
  const effort = sp / (6.1 + p.attrs.pace * 0.032);
  const drainRate = 0.0036 * (1.25 - p.attrs.stamina / 160);
  if (effort > 0.62) p.stamina -= drainRate * (effort - 0.62) * dt;
  else p.stamina += 0.00006 * dt;
  p.stamina = clamp(p.stamina, 0.2, 1);
}
