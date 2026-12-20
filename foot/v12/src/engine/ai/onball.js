// IA du porteur de balle.
// 1) listOptions() énumère des options concrètes (passes, passes en profondeur,
//    centres, tirs, conduites, dribbles, dégagements, conservation) et estime
//    pour chacune sa probabilité de réussite et sa valeur attendue à partir
//    de la situation réelle (positions, vitesses, attributs).
// 2) chooseOption() choisit avec un bruit lié à l'attribut « décisions ».
// 3) executeOption() réalise l'option via les actions physiques.
// Les mêmes options sont proposées au joueur humain quand il a le ballon.
import { PITCH, PHYS } from '../../core/constants.js';
import { uOf, vOf, toWorld, attackGoal } from '../../core/frame.js';
import { clamp, dist, norm } from '../../core/vec.js';
import {
  threat, threatAt, lossCost, pressureAt, shotXg, groundPassSuccess, loftedPassSuccess, timeToReach,
} from '../analysis.js';
import { rollSpeedFor, rollTimeTo } from '../physics.js';
import { kick, shoot, attemptTakeOn } from '../actions.js';
import { isOffsidePosition } from '../rules.js';

const g = PHYS.g;
const sigmoid = (x) => 1 / (1 + Math.exp(-x));

// Intentions du joueur incarné que ses partenaires lisent comme un appel en profondeur.
const RUN_INTENTS = new Set(['overlap', 'underlap', 'giveandgo', 'boxrun', 'runBehind', 'runBeyond', 'lateRun', 'nearPost', 'farPostRun']);

export function takeOnProb(c, d, now) {
  const jockey = d.intent?.kind === 'jockey' || d.assignment?.type === 'contain';
  let p = 0.36 + (c.attrs.dribbling - (d.attrs.tackling * 0.6 + d.attrs.marking * 0.4)) * 0.0065 + (c.attrs.accel - d.attrs.accel) * 0.002
    + (c.attrs.agility - d.attrs.agility) * 0.0025;
  if (jockey) p -= 0.1;
  if (d.intent?.kind === 'shepherd') p -= 0.05;
  return clamp(p, 0.1, 0.75);
}

/** Énumère les options du porteur p. */
export function listOptions(match, p, { restart = null } = {}) {
  const team = p.team, dir = team.dir;
  const opp = team.opponent.active;
  const mates = team.active.filter((q) => q !== p);
  const pos = p.pos;
  const u = uOf(dir, pos.x), v = vOf(dir, pos.y);
  const press = pressureAt(pos, opp);
  const lossHere = lossCost(dir, pos);
  const tempo = team.instructions.tempo;
  const rType = restart?.type || null;
  const opts = [];
  const now = match.time;

  // ---------- Tir ----------
  const goal = attackGoal(dir);
  const dGoal = dist(pos, goal);
  if ((!rType || rType === 'freekick' || rType === 'penalty') && dGoal < 34 && !p.isGK) {
    let xg = rType === 'penalty' ? 0.76 : shotXg(p, pos, dir, opp);
    if (rType === 'freekick') xg = Math.min(xg, 0.02 + p.attrs.finishing * 0.0009) * (dGoal < 28 ? 1 : 0.3);
    // Un tir a aussi une valeur secondaire (corner, second ballon) : légère appétence.
    const value = xg * (1 + p.role.shootBias * 0.35) + (xg > 0.03 ? 0.004 : 0) + (rType === 'penalty' ? 1 : 0);
    opts.push({ type: 'shoot', xg, pSuccess: xg, value, point: goal, label: 'Tirer' });
  }
  if (rType === 'penalty') return opts;

  // ---------- Passes ----------
  const exemptOffside = rType === 'throw' || rType === 'corner' || rType === 'goalkick';
  for (const r of mates) {
    const d0 = dist(pos, r.pos);
    if (d0 < 3.5 || d0 > 62) continue;
    if (rType === 'throw' && d0 > 28) continue;
    if (rType === 'kickoff' && uOf(dir, r.pos.x) > 52.5) continue;
    if (r.isGK && (u > 40 || rType === 'goalkick')) continue;
    if (!exemptOffside && isOffsidePosition(match, r)) continue;
    const rv = r.vel;
    // Passe dans la course (anticipation du déplacement du receveur).
    const tEst = d0 / 14;
    let lead = { x: clamp(r.pos.x + rv.x * tEst * 0.7, 2, PITCH.L - 2), y: clamp(r.pos.y + rv.y * tEst * 0.7, 2, PITCH.W - 2) };
    // Un joueur qui se démarque vers un point précis (appel) : on vise ce point.
    if (r.intent?.point) {
      const dp = dist(r.pos, r.intent.point), reach = Math.min(dp, 6.5 * tEst);
      if (dp > 0.5) lead = { x: r.pos.x + ((r.intent.point.x - r.pos.x) / dp) * reach, y: r.pos.y + ((r.intent.point.y - r.pos.y) / dp) * reach };
    }
    const d = dist(pos, lead);
    const tu = uOf(dir, lead.x), tv = vOf(dir, lead.y);
    const recvPress = pressureAt(lead, opp, 4);
    const base = threat(tu, tv) * (1 - Math.min(0.6, recvPress * 0.35));
    const prog = (tu - u) * 0.00012 * (0.6 + tempo);
    // La demande de ballon n'ajoute AUCUN bonus ici : le porteur l'évalue à part (control/call.js).
    const bonus = 0;
    if (d <= 40 && rType !== 'throw') {
      const va = clamp(3.5 + d * 0.1, 4, 8.5);
      const v0 = rollSpeedFor(d, va);
      if (v0 <= 27) {
        let pOk = groundPassSuccess(pos, lead, v0, opp, r);
        pOk *= 0.97 + (p.attrs.passing - 70) * 0.001;
        const mid = { x: (pos.x + lead.x) / 2, y: (pos.y + lead.y) / 2 };
        const value = pOk * (base + prog + bonus) - (1 - pOk) * lossCost(dir, mid);
        opts.push({ type: 'pass', kind: 'ground', target: r, point: lead, v0, vz: 0, pSuccess: pOk, value, label: `Passe à ${r.name}` });
      }
    }
    if (d >= 16 || rType === 'throw' || rType === 'goalkick') {
      const T = rType === 'throw' ? clamp(d / 13, 0.5, 1.6) : clamp(0.9 + d * 0.034, 1.1, 2.9);
      const vh = d / T, vz = (g * T) / 2;
      let pOk = loftedPassSuccess(lead, T, opp, r) * (0.78 + (p.attrs.passing - 70) * 0.003 + (r.attrs.technique - 70) * 0.002) * (1 - Math.max(0, vh - 14) * 0.03);
      if (rType === 'throw') pOk = Math.min(0.95, pOk * 1.08);
      const value = pOk * (base + prog + bonus) - (1 - pOk) * lossCost(dir, lead);
      opts.push({ type: 'pass', kind: rType === 'throw' ? 'throw' : 'lofted', target: r, point: lead, v0: vh, vz, pSuccess: pOk, value, label: `${rType === 'throw' ? 'Touche' : 'Passe longue'} vers ${r.name}` });
    }
    // Passe en profondeur pour un appel.
    if (!rType || rType === 'freekick') {
      const ru = uOf(dir, r.pos.x);
      const running = r.runUntil > now || r.slot.line === 'F' || RUN_INTENTS.has(r.intent?.kind);
      if (running && ru > u - 3 && ru > 45 && r.slot.line !== 'G') {
        for (const depth of [9, 15]) {
          const pu = clamp(ru + depth, 0, PITCH.L - 4);
          const rvv = vOf(dir, r.pos.y);
          const pv = rvv + (34 - rvv) * (pu > 85 ? 0.35 : 0.12);
          const pt = toWorld(dir, { x: pu, y: clamp(pv, 2, PITCH.W - 2) });
          const dd = dist(pos, pt);
          if (dd < 8 || dd > 48) continue;
          const v0 = rollSpeedFor(dd, 3.5);
          if (v0 > 26) continue;
          const tb = rollTimeTo(v0, dd);
          const tr = timeToReach(r, pt, 0.05);
          const timing = sigmoid((tb + 0.5 - tr) * 2.5);
          // Vision : voir l'appel ; créativité (V1.2) : masquer la passe, trouver l'angle.
          let pOk = groundPassSuccess(pos, pt, v0, opp, null) * timing * (0.92 + (p.attrs.vision - 70) * 0.003 + (p.attrs.creativity - 60) * 0.0025);
          // Une seule défense : le receveur doit gagner la course contre le défenseur le plus proche du point.
          let tOpp = Infinity;
          for (const o of opp) tOpp = Math.min(tOpp, timeToReach(o, pt, 0.25));
          pOk *= sigmoid((tOpp - Math.max(tr, tb)) * 2 + 0.3);
          const value = pOk * (threat(pu, pv) * 1.05 + 0.01 + bonus) - (1 - pOk) * lossCost(dir, pt) * 0.8;
          opts.push({ type: 'pass', kind: 'through', target: r, point: pt, v0, vz: 0, pSuccess: pOk, value, label: `Passe en profondeur pour ${r.name}` });
        }
      }
    }
  }

  // ---------- Centres ----------
  const wide = Math.abs(v - 34) > 14;
  if ((u > 81 && wide && !rType) || rType === 'corner' || (rType === 'freekick' && u > 68)) {
    const side = v < 34 ? -1 : 1;
    const zones = [
      { u: 98.5, v: 34 + side * 4.5, label: 'premier poteau' },
      { u: 99, v: 34 - side * 4.5, label: 'second poteau' },
      { u: 93.5, v: 34, label: 'point de penalty' },
    ];
    const cross = (p.attrs.crossing - 65) * 0.003;
    for (const zn of zones) {
      const pt = toWorld(dir, { x: zn.u, y: zn.v });
      const d = dist(pos, pt);
      if (d < 6) continue;
      const T = clamp(0.85 + d * 0.022, 1.0, 1.7);
      const vh = d / T;
      const vz = (1.85 + (g * T * T) / 2) / T;
      // Qui arrive en premier sur la zone ?
      let tAtt = Infinity, tDef = Infinity, best = null;
      for (const q of mates) { const t = timeToReach(q, pt, 0.1); if (t < tAtt) { tAtt = t; best = q; } }
      for (const o of opp) { const t = timeToReach(o, pt, 0.15) - (o.isGK ? 0.3 : 0); if (t < tDef) tDef = t; }
      const pWin = sigmoid((tDef - tAtt) * 1.8) * (0.5 + cross) * (tAtt < T + 0.3 ? 1 : 0.15);
      const hxg = best ? 0.07 + best.attrs.heading * 0.0013 : 0.05;
      const value = pWin * hxg - (1 - pWin) * 0.008 + (p.role.crossBias || 0) * 0.002;
      opts.push({ type: 'cross', kind: 'cross', target: best, point: pt, v0: vh, vz, pSuccess: pWin, value, label: `Centre au ${zn.label}` });
    }
    if (!rType || rType === 'corner') {
      // Centre en retrait au sol.
      const pt = toWorld(dir, { x: 88, y: 34 + side * 5 });
      const d = dist(pos, pt);
      if (d < 30 && d > 6) {
        const v0 = rollSpeedFor(d, 6);
        let best = null, tb = Infinity;
        for (const q of mates) { const t = timeToReach(q, pt, 0.1); if (t < tb) { tb = t; best = q; } }
        const pOk = groundPassSuccess(pos, pt, v0, opp, best) * (tb < rollTimeTo(v0, d) + 0.6 ? 1 : 0.4);
        opts.push({ type: 'cross', kind: 'cutback', target: best, point: pt, v0, vz: 0, pSuccess: pOk, value: pOk * threat(88, 34 + side * 5) * 1.1 - (1 - pOk) * 0.01, label: 'Centre en retrait' });
      }
    }
  }

  if (rType || p.isGK) {
    if (p.isGK && !rType) {
      // Dégagement long du gardien
      const pt = toWorld(dir, { x: 62, y: clamp(v, 15, 53) });
      opts.push({ type: 'clear', kind: 'clear', point: pt, v0: 24, vz: 11, pSuccess: 0.45, value: -lossCost(dir, pt) * 0.4 + threatAt(dir, pt) * 0.45, label: 'Dégagement long' });
    }
    if (rType === 'goalkick') {
      const pt = toWorld(dir, { x: 60, y: clamp(v, 15, 53) });
      opts.push({ type: 'clear', kind: 'clear', point: pt, v0: 24, vz: 11, pSuccess: 0.45, value: -lossCost(dir, pt) * 0.4 + threatAt(dir, pt) * 0.45, label: 'Long dégagement' });
    }
    return opts;
  }

  // ---------- Conduite / dribble ----------
  const dirs = [
    { du: 1, dv: 0, label: 'Conduire vers l’avant' },
    { du: 0.8, dv: 34 > v ? 0.6 : -0.6, label: 'Repiquer vers l’axe' },
    { du: 0.8, dv: 34 > v ? -0.6 : 0.6, label: 'Déborder' },
  ];
  for (const dd of dirs) {
    const n = norm({ x: dd.du, y: dd.dv });
    const pu = clamp(u + n.x * 7, 1, PITCH.L - 1), pv = clamp(v + n.y * 7, 1, PITCH.W - 1);
    if (Math.abs(pu - u) + Math.abs(pv - v) < 3) continue;
    const pt = toWorld(dir, { x: pu, y: pv });
    const near = toWorld(dir, { x: clamp(u + n.x * 3, 0, PITCH.L), y: clamp(v + n.y * 3, 0, PITCH.W) });
    const tMe = 3 / 6.5;
    let pKeep = 1;
    let blocker = null, blockD = Infinity;
    for (const o of opp) {
      const to = timeToReach(o, near, 0.2);
      pKeep *= 1 - sigmoid((tMe - to + 0.15) * 4) * 0.5;
      const od = dist(o.pos, pos);
      const toO = norm({ x: o.pos.x - pos.x, y: o.pos.y - pos.y });
      const wdir = norm({ x: pt.x - pos.x, y: pt.y - pos.y });
      if (od < 3.2 && toO.x * wdir.x + toO.y * wdir.y > 0.45 && od < blockD && !(o.stunUntil > now) && !(o.beatenBy === p && now - (o.beatenAt ?? -9) < 2.5)) { blockD = od; blocker = o; }
    }
    if (blocker) {
      const pt2 = toWorld(dir, { x: clamp(u + n.x * 9, 1, PITCH.L - 1), y: clamp(v + n.y * 9, 1, PITCH.W - 1) });
      const pDuel = takeOnProb(p, blocker, now);
      const value = pDuel * threatAt(dir, pt2) - (1 - pDuel) * (lossHere * 1.2 + threat(u, v) * 0.5);
      opts.push({ type: 'takeon', defender: blocker, point: pt2, dir: norm({ x: pt2.x - pos.x, y: pt2.y - pos.y }), pSuccess: pDuel, value, label: `Éliminer ${blocker.name}` });
    } else {
      pKeep = clamp(pKeep * (0.9 + p.attrs.dribbling * 0.001), 0.05, 0.97);
      const value = pKeep * (threat(pu, pv) + (pu - u) * 0.0001 * (0.5 + tempo)) - (1 - pKeep) * lossHere;
      opts.push({ type: 'dribble', point: pt, dir: norm({ x: pt.x - pos.x, y: pt.y - pos.y }), pSuccess: pKeep, value, label: dd.label });
    }
  }

  // ---------- Conserver / protéger ----------
  const held = p.ballSince != null ? now - p.ballSince : 0;
  const holdKeep = clamp(1 - press * 0.45, 0.2, 0.98);
  opts.push({ type: 'hold', pSuccess: holdKeep, value: holdKeep * threat(u, v) * 0.97 - (1 - holdKeep) * lossHere - Math.max(0, held - 1.6) * 0.012, label: 'Temporiser' });

  // ---------- Dégagement ----------
  if (u < 32 && press > 0.35) {
    const pt = toWorld(dir, { x: 58, y: v < 34 ? 10 : 58 });
    opts.push({ type: 'clear', kind: 'clear', point: pt, v0: 24, vz: 10, pSuccess: 0.5, value: -lossCost(dir, pt) * 0.5 + 0.004, label: 'Dégager' });
  }
  return opts;
}

/** Choisit une option avec un bruit d'appréciation dépendant de l'attribut « décisions ». */
export function chooseOption(match, p, opts) {
  if (!opts.length) return null;
  const sd = 0.0028 * (1.35 - p.attrs.decisions / 100);
  let best = null, bv = -Infinity;
  for (const o of opts) {
    const v = o.value + match.rng.gauss(0, sd);
    if (v > bv) { bv = v; best = o; }
  }
  return best;
}

/** Exécute une option. */
export function executeOption(match, p, opt, restart = null) {
  const rType = restart?.type || null;
  switch (opt.type) {
    case 'shoot':
      shoot(match, p, { xg: opt.xg, restart: rType, power: rType === 'penalty' ? 0.95 : 1, keyPasser: match.lastPasserFor(p) });
      return true;
    case 'pass':
    case 'cross':
      kick(match, p, { kind: opt.kind === 'cutback' ? 'cross' : opt.kind === 'throw' ? 'throw' : opt.type === 'cross' ? 'cross' : 'pass', to: opt.point, v0: opt.v0, vz: opt.vz, intended: opt.target, restart: rType, risk: 1 - opt.pSuccess, subkind: opt.kind });
      if (opt.kind === 'through' && opt.target) opt.target.runUntil = match.time + 3;
      return true;
    case 'clear':
      kick(match, p, { kind: 'clear', to: opt.point, v0: opt.v0, vz: opt.vz, restart: rType });
      return true;
    case 'takeon': {
      const ok = attemptTakeOn(match, p, opt.defender);
      if (ok) { p.dribbleDir = opt.dir; p.dribbleUntil = match.time + 0.9; }
      return true;
    }
    case 'dribble':
      p.dribbleDir = opt.dir; p.dribbleUntil = match.time + 0.6;
      return false;
    case 'hold':
    default:
      p.dribbleDir = null;
      return false;
  }
}
