// Intelligence collective : ligne défensive, ligne de hors-jeu adverse,
// affectations défensives (pressing, couverture, marquage, zone),
// et positions de référence (forme) de chaque joueur.
import { PITCH } from '../core/constants.js';
import { uOf, vOf, toWorld } from '../core/frame.js';
import { clamp, dist } from '../core/vec.js';
import { MENTALITIES } from '../tactics/instructions.js';
import { pressureAt, threat, interceptOf, timeToReach } from './analysis.js';

export const TACTIC_PERIOD = 0.2;

/** Met à jour le cache tactique d'une équipe (appelé ~5 fois/s). */
export function updateTeamTactics(match, team, traj) {
  const opp = team.opponent;
  const ball = match.ball;
  const dir = team.dir;
  const ballU = uOf(dir, ball.x);
  const tac = team.tac;

  // Ligne de hors-jeu adverse (dans notre repère) : avant-dernier adversaire.
  const us = opp.active.map((p) => uOf(dir, p.pos.x)).sort((a, b) => b - a);
  tac.offsideU = Math.max(PITCH.L / 2, us[1] ?? PITCH.L / 2);

  // Ligne défensive souhaitée.
  const ins = team.instructions;
  const gap = 17 - ins.lineHeight * 4;
  const maxLine = 25 + ins.lineHeight * 21;
  let line = clamp(ballU - gap, 11, maxLine);
  const carrier = ball.owner && ball.owner.team === opp ? ball.owner : null;
  if (carrier) {
    const press = pressureAt(carrier.pos, team.active);
    // Porteur libre face au jeu : la ligne recule pour couper la profondeur.
    if (press < 0.3) line = Math.min(line, Math.max(11, ballU - 22));
  }
  // Ordre de ligne donné par un défenseur incarné (V1) : monter ou reculer le bloc.
  if (tac.lineOrder && tac.lineOrder.until > match.time) line = clamp(line + tac.lineOrder.du, 4.5, 62);
  if (ballU < line + 2) line = Math.max(4.5, Math.min(line, ballU - 1));
  // Mouvement progressif (la ligne « coulisse »).
  tac.lineU += (line - tac.lineU) * 0.3;

  // Affectations
  const assign = new Map();
  tac.assign = assign;
  const attacking = match.possession === team.index;

  // Ballon libre : chacun envoie son meilleur poursuivant.
  tac.chaser = null;
  if (!ball.owner && !ball.dead && traj) {
    const intended = ball.flight?.intended;
    let best = null, bt = Infinity;
    for (const p of team.active) {
      if (p.isGK && !gkMayChase(match, p, traj)) continue;
      const ic = interceptOf(p, traj, p.isGK ? 2.9 : 1.75);
      // Le gardien est prioritaire sur les ballons aériens dans sa surface.
      const t = ic.t - (p.isGK && ball.z > 1 ? 0.45 : 0);
      if (t < bt) { bt = t; best = p; }
    }
    // Si le receveur prévu est de notre équipe, c'est lui qui va au ballon.
    if (intended && intended.team === team && !intended.sentOff) best = intended;
    tac.chaser = best;
    tac.chaserTime = bt;
    if (best) assign.set(best.id, { type: 'chase' });
  }

  if (attacking) return;

  // ----- Phase défensive -----
  const field = team.outfield.filter((p) => !assign.has(p.id));
  const target = carrier || (ball.flight?.intended && ball.flight.intended.team === opp ? ball.flight.intended : null);
  if (target) {
    const tU = uOf(dir, target.pos.x);
    // Presseur principal : le plus rapide à atteindre le porteur, pondéré par l'écart à sa zone.
    let presser = null, best = Infinity;
    for (const p of field) {
      const zone = shapeTarget(match, p, { forceDefense: true });
      // Un défenseur placé entre le porteur et le but est bien plus utile qu'un poursuivant.
      const behind = uOf(dir, p.pos.x) > tU + 0.5 && dist(p.pos, target.pos) > 2.5 ? 3 : 0;
      const cost = timeToReach(p, target.pos) + behind + 0.035 * dist(zone, target.pos) + (p.slot.line === 'D' && tU > 45 ? 1.2 : 0);
      if (cost < best) { best = cost; presser = p; }
    }
    const pressLine = 40 + ins.pressing * 48; // le pressing s'enclenche quand le porteur est à moins de X m de notre but
    if (presser) {
      const close = dist(presser.pos, target.pos) < 7;
      const engage = tU < pressLine || close || tU < 35;
      assign.set(presser.id, { type: engage ? 'press' : 'contain', target });
      // Couverture du presseur dans notre moitié de terrain.
      if (tU < 50) {
        let cover = null, cb = Infinity;
        for (const p of field) {
          if (assign.has(p.id)) continue;
          const behind = uOf(dir, p.pos.x) > tU ? 10 : 0;
          const c = dist(p.pos, target.pos) + (p.slot.line === 'F' ? 8 : 0) + behind;
          if (c < cb) { cb = c; cover = p; }
        }
        if (cover && cb < 16) assign.set(cover.id, { type: 'cover', target, partner: presser });
        // Doublement : tout défenseur placé côté but et au contact du porteur l'attaque.
        for (const p of field) {
          if (assign.has(p.id)) continue;
          if (dist(p.pos, target.pos) < 3.2 && uOf(dir, p.pos.x) < tU) assign.set(p.id, { type: 'press', target, double: true });
        }
      }
    }
  }

  // Marquage : les adversaires dangereux sont pris par le joueur dont la zone est la plus proche.
  const threats = opp.outfield
    .filter((o) => o !== target)
    .map((o) => {
      const ou = uOf(-dir, o.pos.x), ov = vOf(-dir, o.pos.y); // repère adverse
      return { o, danger: threat(ou, ov) + (ou > 52 ? 0.02 : 0) };
    })
    .filter((x) => uOf(dir, x.o.pos.x) < 62)
    .sort((a, b) => b.danger - a.danger);
  // Marquage individuel imposé (ex. latéral en marquage serré).
  for (const p of team.outfield) {
    if (!p.tightMarking || assign.has(p.id)) continue;
    const victim = directOpponent(match, p);
    if (victim && !victim.sentOff && victim !== target && uOf(dir, victim.pos.x) < 60) {
      assign.set(p.id, { type: 'mark', target: victim, tight: true });
    }
  }
  const taken = new Set([...assign.values()].filter((a) => a.type === 'mark').map((a) => a.target.id));
  for (const { o } of threats) {
    if (taken.has(o.id)) continue;
    let bestP = null, bd = Infinity;
    for (const p of team.outfield) {
      if (assign.has(p.id)) continue;
      const zone = shapeTarget(match, p, { forceDefense: true });
      const d = dist(zone, o.pos);
      const lineBias = p.slot.line === 'F' ? 6 : 0;
      if (d + lineBias < bd) { bd = d + lineBias; bestP = p; }
    }
    if (bestP && bd < 15) {
      assign.set(bestP.id, { type: 'mark', target: o });
      taken.add(o.id);
    }
  }
  for (const p of team.outfield) if (!assign.has(p.id)) assign.set(p.id, { type: 'zone' });
}

function gkMayChase(match, gk, traj) {
  // Le gardien ne sort que pour un ballon qui arrive dans sa surface.
  const dir = gk.team.dir;
  const ic = interceptOf(gk, traj, 2.9);
  const u = uOf(dir, ic.x), v = vOf(dir, ic.y);
  return u < PITCH.boxL + 1 && Math.abs(v - PITCH.W / 2) < PITCH.boxW / 2 + 1;
}

/** Vis-à-vis direct d'un joueur (ex. ailier adverse du côté du latéral). */
export function directOpponent(match, p) {
  const opp = p.team.opponent;
  const mySide = p.slot.side;
  if (mySide === 'C') return null;
  // Notre gauche fait face à leur droite.
  const wanted = mySide === 'L' ? 'R' : 'L';
  const cands = opp.active.filter((o) => o.slot.side === wanted && (o.slot.role === 'W' || o.slot.line === 'F'));
  if (!cands.length) return null;
  // Le plus offensif de ce côté.
  cands.sort((a, b) => (b.slot.role === 'W') - (a.slot.role === 'W') || b.slot.att.u - a.slot.att.u);
  return cands[0];
}

/**
 * Position de référence d'un joueur selon la phase de jeu (repère monde).
 * opts.forceDefense / forceAttack : impose la phase (utile pour l'évaluation).
 * opts.mentality : impose une mentalité (consigne du coach) pour calculer la référence.
 */
export function shapeTarget(match, p, opts = {}) {
  const team = p.team;
  const dir = team.dir;
  const ball = match.ball;
  const ballU = clamp(uOf(dir, ball.x), 0, PITCH.L);
  const ballV = clamp(vOf(dir, ball.y), 0, PITCH.W);
  const slot = p.slot;
  const attacking = opts.forceAttack || (!opts.forceDefense && match.possession === team.index);
  let u, v;

  if (p.isGK) {
    if (attacking) {
      u = clamp(ballU * 0.2, 4, 17);
      v = 34 + (ballV - 34) * 0.15;
    } else {
      // Sur l'axe ballon-centre du but, en restant dans le cadre.
      const dx = ballU, dy = ballV - 34;
      const d = Math.hypot(dx, dy) || 1;
      const r = clamp(0.7 + d * 0.09, 0.7, 5);
      u = Math.max(0.5, (dx / d) * r);
      v = clamp(34 + (dy / d) * r, 34 - 3.3, 34 + 3.3);
    }
    return toWorld(dir, { x: u, y: v });
  }

  const mentalityId = opts.mentality !== undefined ? opts.mentality : p.mentality;
  const M = mentalityId ? MENTALITIES[mentalityId] : null;

  if (attacking) {
    u = slot.att.u + (ballU - 52.5) * 0.62;
    v = 34 + (slot.att.v - 34) * (0.78 + team.instructions.width * 0.35) + (ballV - 34) * 0.16;
    if (M) {
      u += M.attU;
      v += slot.side === 'R' ? -M.attV : slot.side === 'L' ? M.attV : 0;
    }
    if (slot.role === 'CB') u = clamp(u, 16, Math.max(18, ballU - 5));
    else if (slot.role === 'FB') u = Math.min(u, ballU + (M ? 6 + M.attU * 0.5 : 6));
    else if (slot.role === 'DM') u = Math.min(u, ballU + 4);
    u = Math.min(u, team.tac.offsideU - 0.8);
    u = Math.max(u, 4);
  } else {
    const line = team.tac.lineU;
    // Bloc compact : plus le ballon approche de notre but, plus les lignes se resserrent.
    const compact = clamp((ballU - 10) / 40, 0.45, 1);
    u = line + slot.def.du * compact;
    const shift = slot.line === 'D' ? 0.3 : 0.4;
    const narrow = 0.84 - (1 - compact) * 0.25;
    v = 34 + (slot.def.v - 34) * narrow + (ballV - 34) * shift;
    // Les attaquants ne redescendent pas sous la ligne médiane en bloc bas extrême.
    if (slot.line === 'F') u = Math.max(u, Math.min(46, ballU - 4));
  }
  u = clamp(u, 1, PITCH.L - 1);
  v = clamp(v, 1.5, PITCH.W - 1.5);
  return toWorld(dir, { x: u, y: v });
}
