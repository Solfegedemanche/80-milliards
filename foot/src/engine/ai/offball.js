// IA hors ballon : où aller, à quelle allure, et quand tacler.
import { PITCH } from '../../core/constants.js';
import { uOf, vOf, toWorld, ownGoal } from '../../core/frame.js';
import { clamp, dist, norm, segmentDistance } from '../../core/vec.js';
import { pressureAt, interceptOf } from '../analysis.js';
import { shapeTarget } from '../tactics.js';
import { attemptTackle } from '../actions.js';
import { setPieceTarget } from '../setpieces.js';

const clampPitch = (p) => ({ x: clamp(p.x, 0.5, PITCH.L - 0.5), y: clamp(p.y, 0.5, PITCH.W - 0.5) });

function paceFor(d, urgent) {
  if (urgent) return d > 2.5 ? 'sprint' : d > 1 ? 'run' : 'jog';
  return d > 14 ? 'run' : d > 4 ? 'jog' : 'walk';
}

/** Point du ballon libre où le joueur doit aller (interception). */
export function chasePoint(match, p) {
  const traj = match.traj;
  if (!traj) return match.ball.pos;
  const ic = interceptOf(p, traj, p.isGK ? 2.4 + p.attrs.gkRushing * 0.008 : 1.75);
  return { x: ic.x, y: ic.y };
}

/**
 * Calcule la cible et l'allure d'un joueur sans ballon.
 * Retourne {target, pace, mode} ; mode décrit le comportement (debug, évaluation).
 */
export function offBallPlan(match, p) {
  const team = p.team, dir = team.dir;
  const ball = match.ball;
  const now = match.time;

  if (match.phase === 'restart' || match.phase === 'kickoff' || match.phase === 'goal') {
    const t = setPieceTarget(match, p);
    return { target: t, pace: paceFor(dist(p.pos, t), dist(p.pos, t) > 10), mode: 'setpiece' };
  }

  const asg = team.tac.assign?.get(p.id) || { type: 'zone' };
  p.assignment = asg;

  // Gardien : placement ou sortie.
  if (p.isGK) return gkPlan(match, p, asg);

  // Ballon libre.
  if (!ball.owner && asg.type === 'chase') {
    const t = chasePoint(match, p);
    return { target: clampPitch(t), pace: 'sprint', mode: 'chase' };
  }

  const attacking = match.possession === team.index;
  if (attacking) return attackPlan(match, p);
  return defensePlan(match, p, asg);
}

/** Point où la trajectoire du tir franchit le plan (x = gkX) du gardien. */
function shotCrossing(traj, gkX) {
  for (let i = 1; i < traj.length; i++) {
    const a = traj[i - 1], b = traj[i];
    if ((a.x - gkX) * (b.x - gkX) <= 0) {
      const t = Math.abs(b.x - a.x) > 1e-6 ? (gkX - a.x) / (b.x - a.x) : 0;
      return { x: gkX, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, t: a.t + (b.t - a.t) * t };
    }
  }
  return null;
}

function gkPlan(match, p, asg) {
  const ball = match.ball;
  const dir = p.team.dir;
  const flight = ball.flight;
  // Tir adverse : se placer sur la trajectoire et plonger.
  if (!ball.owner && flight?.kind === 'shot' && flight.team !== p.team && match.traj) {
    const cross = shotCrossing(match.traj, p.pos.x);
    if (cross) {
      const d = Math.abs(cross.y - p.pos.y);
      if (d > 0.5 && p.diveUntil < match.time) {
        // Plongeon : allonge la portée (gérée dans la résolution des contacts).
        p.diveUntil = match.time + 0.8;
      }
      return { target: { x: cross.x, y: cross.y }, pace: 'sprint', mode: 'save' };
    }
  }
  if (!ball.owner && asg.type === 'chase') {
    return { target: clampPitch(chasePoint(match, p)), pace: 'sprint', mode: 'claim' };
  }
  // Face-à-face : l'attaquant est seul, central et proche → sortir au pied.
  const carrier = ball.owner && ball.owner.team !== p.team ? ball.owner : null;
  if (carrier) {
    const cu = uOf(dir, carrier.pos.x);
    const cv = vOf(dir, carrier.pos.y);
    const cover = p.team.outfield.some((d) => uOf(dir, d.pos.x) < cu - 0.5 && Math.abs(vOf(dir, d.pos.y) - cv) < 4);
    // Sorties (V1.2) : un gardien qui sort bien attaque plus tôt l'attaquant seul.
    if (cu < 11 + p.attrs.gkRushing * 0.08 && Math.abs(cv - 34) < 11 && !cover) {
      const g = ownGoal(dir);
      const t = { x: g.x + (carrier.pos.x - g.x) * 0.45, y: g.y + (carrier.pos.y - g.y) * 0.45 };
      return { target: t, pace: 'sprint', mode: 'narrow' };
    }
  }
  const t = shapeTarget(match, p);
  return { target: t, pace: paceFor(dist(p.pos, t), false), mode: 'position' };
}

/** Recherche d'un espace libre autour d'une position de référence (appui). */
function findSupportSpot(match, p, base, carrier) {
  const opp = p.team.opponent.active;
  const mates = p.team.active;
  const cand = [base];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    cand.push({ x: base.x + Math.cos(a) * 6, y: base.y + Math.sin(a) * 6 });
  }
  let best = base, bs = -Infinity;
  for (const c0 of cand) {
    const c = clampPitch(c0);
    let nearOpp = 12;
    for (const o of opp) nearOpp = Math.min(nearOpp, dist(o.pos, c));
    let lane = 6;
    for (const o of opp) lane = Math.min(lane, segmentDistance(o.pos, carrier.pos, c).d);
    let crowd = 0;
    for (const q of mates) if (q !== p && dist(q.pos, c) < 7) crowd += 1;
    const dc = dist(c, carrier.pos);
    const s = nearOpp / 12 + lane / 6 * 0.9 - dist(c, base) / 14 - crowd * 0.35 - (dc < 8 ? 0.6 : 0) - (dc > 32 ? 0.3 : 0)
      + (p.supportSpot && dist(c, p.supportSpot) < 2 ? 0.08 : 0);
    if (s > bs) { bs = s; best = c; }
  }
  p.supportSpot = best;
  return best;
}

function attackPlan(match, p) {
  const team = p.team, dir = team.dir;
  const ball = match.ball;
  const now = match.time;
  const carrier = ball.owner && ball.owner.team === team ? ball.owner : null;

  // Receveur d'une passe en cours.
  if (!ball.owner && ball.flight?.intended === p) {
    return { target: clampPitch(chasePoint(match, p)), pace: 'sprint', mode: 'receive' };
  }

  let base = shapeTarget(match, p);
  let pace = 'jog';
  let mode = 'shape';
  const u = uOf(dir, p.pos.x);

  if (carrier) {
    const cu = uOf(dir, carrier.pos.x), cv = vOf(dir, carrier.pos.y);
    // Attaque de la surface sur un centre probable.
    if (cu > 74 && Math.abs(cv - 34) > 13 && carrier !== p && ['ST', 'W', 'AM', 'CM'].includes(p.slot.role)) {
      const slots = boxSlots(cv < 34 ? -1 : 1);
      const order = ['ST', 'W', 'AM', 'CM'];
      const attackers = team.active
        .filter((q) => q !== carrier && order.includes(q.slot.role))
        .sort((a, b) => order.indexOf(a.slot.role) - order.indexOf(b.slot.role) || uOf(dir, b.pos.x) - uOf(dir, a.pos.x));
      const k = attackers.indexOf(p);
      if (k >= 0 && k < slots.length) {
        const t = toWorld(dir, slots[k]);
        return { target: t, pace: dist(p.pos, t) > 3 ? 'sprint' : 'run', mode: 'box' };
      }
    }
    // Appels en profondeur.
    const offU = team.tac.offsideU;
    const pressC = pressureAt(carrier.pos, team.opponent.active);
    if (p.runUntil > now) {
      // Jouer avec la ligne : l'appréciation dépend du placement (attribut).
      const err = (1 - p.attrs.positioning / 100) * 1.2 * (1 + (1 - p.attrs.concentration / 100) * (1 - p.stamina) * 1.5);
      const ru = Math.min(offU - 0.4 + match.rng.gauss(0, err * 0.5), PITCH.L - 6);
      const rv = vOf(dir, p.pos.y) + (34 - vOf(dir, p.pos.y)) * 0.15;
      base = toWorld(dir, { x: Math.max(ru, u), y: rv });
      return { target: clampPitch(base), pace: 'run', mode: 'run' };
    }
    if (p.role.runs > 0 && cu > 30 && pressC < 0.7 && u > cu - 5 && offU - u < 14 && p.nextRunCheck <= now) {
      p.nextRunCheck = now + 1.5;
      if (match.rng.chance(p.role.runs * 0.35)) p.runUntil = now + match.rng.float(2.2, 3.8);
    }
    // Appui : chercher l'espace près du porteur.
    if (dist(base, carrier.pos) < 30 && p.role.support > 0.25) {
      base = findSupportSpot(match, p, base, carrier);
      mode = 'support';
    }
  }
  const d = dist(p.pos, base);
  pace = d > 10 ? 'run' : d > 3 ? 'jog' : 'walk';
  return { target: clampPitch(base), pace, mode };
}

function boxSlots(side) {
  // side : -1 centre venant de la gauche (v<34), +1 de la droite.
  return [
    { x: 98, y: 34 + side * 3.5 },  // premier poteau
    { x: 99, y: 34 - side * 4.5 },  // second poteau
    { x: 93, y: 34 - side * 1 },    // point de penalty
    { x: 87, y: 34 + side * 4 },    // retrait
  ];
}

function defensePlan(match, p, asg) {
  const team = p.team, dir = team.dir;
  const now = match.time;
  const zone = shapeTarget(match, p);
  const goal = ownGoal(dir);
  // Tout défenseur au contact du porteur peut tenter de lui prendre le ballon.
  const carrier = match.ball.owner && match.ball.owner.team !== team ? match.ball.owner : null;
  if (carrier && asg.type !== 'press') {
    const dc = dist(p.pos, carrier.pos);
    if (dc < 1.85) maybeTackle(match, p, carrier, dc);
  }
  switch (asg.type) {
    case 'press': {
      const c = asg.target;
      const toGoal = norm({ x: goal.x - c.pos.x, y: goal.y - c.pos.y });
      const d = dist(p.pos, c.pos);
      // Viser là où sera le porteur, côté but, en dépassant légèrement la cible
      // pour ne pas « freiner » avant le contact.
      const lead = clamp(d / 7, 0.2, 0.8);
      const t = { x: c.pos.x + c.vel.x * lead + toGoal.x * 0.6, y: c.pos.y + c.vel.y * lead + toGoal.y * 0.6 };
      const n = norm({ x: t.x - p.pos.x, y: t.y - p.pos.y });
      const over = { x: t.x + n.x * 1.2, y: t.y + n.y * 1.2 };
      maybeTackle(match, p, c, d);
      return { target: clampPitch(over), pace: d > 1.2 ? 'sprint' : 'run', mode: 'press' };
    }
    case 'contain': {
      const c = asg.target;
      const toGoal = norm({ x: goal.x - c.pos.x, y: goal.y - c.pos.y });
      const t = { x: c.pos.x + toGoal.x * 6, y: c.pos.y + toGoal.y * 6 };
      return { target: clampPitch(t), pace: paceFor(dist(p.pos, t), false), mode: 'contain' };
    }
    case 'cover': {
      // Couverture : se placer sur l'axe porteur-but ; plus le porteur approche, plus on ferme.
      const c = asg.target;
      const cU = uOf(dir, c.pos.x);
      const gap = clamp((cU - 4) * 0.22, 1.8, 6.5);
      const toGoal = norm({ x: goal.x - c.pos.x, y: goal.y - c.pos.y });
      const t = { x: c.pos.x + toGoal.x * gap, y: c.pos.y + toGoal.y * gap };
      const d = dist(p.pos, c.pos);
      if (gap < 2.6) maybeTackle(match, p, c, d);
      return { target: clampPitch(t), pace: paceFor(dist(p.pos, t), true), mode: 'cover' };
    }
    case 'mark': {
      const o = asg.target;
      // Anticiper la course de l'attaquant (~0,5 s).
      const ant = { x: o.pos.x + o.vel.x * 0.55, y: o.pos.y + o.vel.y * 0.55 };
      const ou = uOf(dir, ant.x), ov = vOf(dir, ant.y);
      const ball = match.ball;
      const bu = uOf(dir, ball.x);
      const tight = asg.tight || dist(o.pos, ball.pos) < 18 || ou < 30;
      const gap = tight ? 1.6 : 3;
      let mu = ou - gap;
      let mv = ov + (vOf(dir, ball.y) - ov) * 0.12 + (34 - ov) * 0.06;
      if (p.slot.line === 'D' && !asg.tight) {
        // Un défenseur tient la ligne : il ne suit pas un attaquant qui décroche.
        mu = Math.min(team.tac.lineU, ou - 1.2);
        if (ou > team.tac.lineU + 8) mv = (mv + vOf(dir, zone.y)) / 2;
      }
      if (asg.tight) mu = Math.min(mu, Math.max(bu - 1, 2));
      const t = toWorld(dir, { x: clamp(mu, 1, PITCH.L - 1), y: clamp(mv, 1, PITCH.W - 1) });
      const d = dist(p.pos, t);
      const beaten = uOf(dir, p.pos.x) > ou;
      return { target: t, pace: beaten ? 'sprint' : paceFor(d, d > 4 || ou < 35), mode: 'mark' };
    }
    default: {
      const d = dist(p.pos, zone);
      const pu = uOf(dir, p.pos.x);
      // Repli : le ballon est plus près de notre but que nous → sprint.
      const beaten = uOf(dir, match.ball.x) < pu - 2 && d > 3;
      const deep = pu > uOf(dir, zone.x) + 6;
      return { target: zone, pace: beaten ? 'sprint' : paceFor(d, deep && d > 8), mode: 'zone' };
    }
  }
}

/** Décision de tacle d'un presseur (IA). */
export function maybeTackle(match, p, c, d) {
  const now = match.time;
  if (d > 1.85 || p.tackleCdUntil > now || p.stunUntil > now) return;
  if (match.ball.owner !== c || match.ball.inHands || match.phase !== 'play' || match.restartLock) return;
  if (p.intent) return; // le contrôleur humain décide
  const aggr = p.attrs.aggression / 100;
  const fresh = c.controlUntil > now ? 0.25 : 0;
  const ownThird = uOf(p.team.dir, c.pos.x) < 30;
  let pTry = 0.1 + aggr * 0.14 + fresh - (ownThird ? 0.03 : 0);
  if (p.yellow) pTry *= 0.6;
  if (match.rng.chance(pTry)) attemptTackle(match, p, c, 'normal');
  else p.tackleCdUntil = now + 0.7; // patience : on ne reconsidère pas à chaque instant
}
