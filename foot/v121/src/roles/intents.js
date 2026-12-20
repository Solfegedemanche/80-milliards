// Intentions propres à chaque poste (V1).
//
// Chaque intention est un PLAN DE DÉPLACEMENT calculé par le moteur à partir
// de la situation réelle (positions, trajectoire du ballon, ligne de
// hors-jeu…) : elle ne décide jamais d'une issue. L'issue (arrêt, duel
// aérien, hors-jeu, interception, but…) reste produite par la physique et
// les règles du moteur. Seules deux actions nouvelles sont ajoutées :
//  - la sortie dans les pieds du gardien (smother), résolue par ses attributs
//    contre ceux du porteur ;
//  - la sortie aux poings (actions.js, `punchUntil`).
import { PITCH } from '../core/constants.js';
import { uOf, vOf, toWorld, ownGoal } from '../core/frame.js';
import { clamp, dist, norm, segmentDistance } from '../core/vec.js';
import { attemptTackle, gainPossession } from '../engine/actions.js';
import { interceptOf } from '../engine/analysis.js';
import { chasePoint } from '../engine/ai/offball.js';
import { shapeTarget } from '../engine/tactics.js';
import { familyOf, sideWorld, sv, clampPitch } from './roles.js';

/** Libellés et natures (prudent / offensif / risqué) des intentions de poste. */
export const ROLE_INTENTS = {
  // Gardien
  gkRush: { label: 'Sortir au-devant', tag: 'risky' },
  gkNarrow: { label: 'Fermer l’angle', tag: 'safe' },
  gkHold: { label: 'Rester sur sa ligne', tag: 'safe' },
  gkClaim: { label: 'Sortir capter', tag: 'risky' },
  gkPunch: { label: 'Sortir aux poings', tag: 'safe' },
  gkStay: { label: 'Rester dans son but', tag: 'safe' },
  gkSweep: { label: 'Sortir de sa surface', tag: 'risky' },
  gkEdge: { label: 'Couvrir à l’entrée de la surface', tag: 'safe' },
  // Défenseur central
  stepOut: { label: 'Sortir sur l’attaquant', tag: 'risky' },
  dropOff: { label: 'Garder la profondeur', tag: 'safe' },
  coverFB: { label: 'Couvrir le latéral', tag: 'safe' },
  holdCentre: { label: 'Garder l’axe', tag: 'safe' },
  markTight: { label: 'Prendre l’attaquant', tag: 'safe' },
  zoneNear: { label: 'Défendre le premier poteau', tag: 'safe' },
  zoneSix: { label: 'Protéger les six mètres', tag: 'safe' },
  stepUp: { label: 'Faire monter la ligne', tag: 'risky' },
  dropLine: { label: 'Faire reculer la ligne', tag: 'safe' },
  // Milieux
  screen: { label: 'Protéger devant la défense', tag: 'safe' },
  dropIn: { label: 'Descendre entre les centraux', tag: 'safe' },
  showFor: { label: 'Offrir un angle de passe', tag: 'safe' },
  lateRun: { label: 'Arriver lancé dans la surface', tag: 'offensive' },
  edgeC: { label: 'Se placer à l’entrée de la surface', tag: 'safe' },
  runBeyond: { label: 'Appel dans le dos', tag: 'offensive' },
  holdShape: { label: 'Tenir sa position', tag: 'safe' },
  pocket: { label: 'Se placer entre les lignes', tag: 'offensive' },
  comeShort: { label: 'Venir au ballon', tag: 'safe' },
  // Ailier / attaquant
  runBehind: { label: 'Appel en profondeur', tag: 'offensive' },
  stayWide: { label: 'Rester large', tag: 'safe' },
  trackBack: { label: 'Suivre le latéral adverse', tag: 'safe' },
  stayHigh: { label: 'Rester haut pour le contre', tag: 'offensive' },
  dropDeep: { label: 'Décrocher', tag: 'safe' },
  pin: { label: 'Fixer les centraux', tag: 'safe' },
  nearPost: { label: 'Attaquer le premier poteau', tag: 'offensive' },
  farPostRun: { label: 'Attaquer le second poteau', tag: 'offensive' },
  penSpot: { label: 'Se placer au point de penalty', tag: 'safe' },
  pressCurve: { label: 'Presser en fermant la passe', tag: 'risky' },
  // V1.2
  receive: { label: 'Premier contrôle', tag: 'safe' },
  decoy: { label: 'Emmener son défenseur', tag: 'safe' },
  intercept: { label: 'Anticiper la passe', tag: 'risky' },
};

/** Ligne (u) des défenseurs adverses et de leurs milieux, dans notre repère. */
export function oppLines(match, p) {
  const dir = p.team.dir;
  const opp = p.team.opponent.active.filter((o) => !o.isGK);
  const d = opp.filter((o) => o.slot.line === 'D').map((o) => uOf(dir, o.pos.x));
  const m = opp.filter((o) => o.slot.line === 'M').map((o) => uOf(dir, o.pos.x));
  const avg = (a, def) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : def);
  return { def: d.length ? Math.max(...d) : 80, defAvg: avg(d, 80), mid: avg(m, 60) };
}

/** Latéral adverse qui joue de mon côté (pour l'ailier qui défend). */
export function oppFullBack(match, p) {
  const want = p.slot.side === 'R' ? 'L' : 'R';
  return p.team.opponent.active.find((o) => o.slot.role === 'FB' && o.slot.side === want) || null;
}

/** Côté (±1 autour de l'axe v = 34) d'où vient le ballon, dans le repère de p. */
function ballSide(match, p) {
  const f = match.ball.flight;
  const ref = f && match.traj?.length ? match.traj[match.traj.length - 1] : match.ball;
  return vOf(p.team.dir, ref.y) < 34 ? -1 : 1;
}

/** Sortie dans les pieds du gardien : duel résolu par les attributs. */
export function smother(match, gk, c) {
  const rng = match.rng;
  const now = match.time;
  const fresh = c.controlUntil > now ? 0.14 : 0;
  const pWin = clamp(0.44 + ((gk.attrs.gkRushing + gk.attrs.reflexes) / 2 - 70) * 0.007 + (gk.attrs.positioning - 70) * 0.003
    - (c.attrs.composure - 70) * 0.004 - (c.attrs.dribbling - 70) * 0.003 + fresh, 0.12, 0.86);
  const won = rng.chance(pWin);
  match.events.emit({ type: 'smother', t: match.clock(), player: gk, carrier: c, won, pWin });
  if (won) { c.stunUntil = now + 0.5; gainPossession(match, gk, 'catch'); }
  else gk.stunUntil = now + 1.1; // au sol, battu
  return won;
}

/** Point d'appui : l'angle de passe le plus libre autour du porteur. */
function supportAngle(match, p, carrier, it) {
  if (it.spot && match.time < (it.spotAt ?? 0) + 1) return it.spot;
  const dir = p.team.dir;
  const opp = p.team.opponent.active;
  const cu = uOf(dir, carrier.pos.x);
  let best = null, bs = -Infinity;
  for (const r of [9, 13]) {
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const c = clampPitch({ x: carrier.pos.x + Math.cos(a) * r, y: carrier.pos.y + Math.sin(a) * r });
      let lane = 6;
      for (const o of opp) lane = Math.min(lane, segmentDistance(o.pos, carrier.pos, c).d);
      let space = 10;
      for (const o of opp) space = Math.min(space, dist(o.pos, c));
      const fwd = (uOf(dir, c.x) - cu) / r;
      const s = lane / 6 + space / 10 * 0.7 + fwd * 0.25 - dist(p.pos, c) / 25;
      if (s > bs) { bs = s; best = c; }
    }
  }
  it.spot = best; it.spotAt = match.time;
  return best;
}

/**
 * Plan d'une intention de poste. Retourne {target, pace, mode} ou null
 * (l'intention n'a plus de sens et est abandonnée). Pur, sauf les actions
 * explicites (tacle, sortie dans les pieds, ordre de ligne), jamais en aperçu.
 */
export function roleIntentPlan(match, p, it) {
  const team = p.team, dir = team.dir;
  const ball = match.ball;
  const now = match.time;
  const goal = ownGoal(dir);
  const carrier = ball.owner;
  const oppCarrier = carrier && carrier.team !== team ? carrier : null;
  const ownCarrier = carrier && carrier.team === team ? carrier : null;
  const TR = (u, v) => clampPitch(toWorld(dir, { x: u, y: v }));
  const T = (u, v) => clampPitch(sideWorld(p, u, v));
  const U = (q) => uOf(dir, q.x), V = (q) => vOf(dir, q.y);
  const pu = U(p.pos), pv = V(p.pos);
  const live = !it.preview;
  const tryTackle = (c, d, reach = 1.8) => {
    if (live && d < reach && p.tackleCdUntil <= now && p.stunUntil <= now && !ball.inHands && !match.restartLock && match.phase === 'play') attemptTackle(match, p, c, 'normal');
  };
  const offU = team.tac.offsideU;
  const fam = familyOf(p);

  switch (it.kind) {
    // ------------------------------------------------------------ gardien
    case 'gkRush': {
      const c = oppCarrier;
      if (!c) return null;
      const d = dist(p.pos, c.pos);
      if (live && d < 1.5 && p.stunUntil <= now && !it.done && match.phase === 'play' && !match.restartLock) {
        it.done = true;
        smother(match, p, c);
        return { target: { ...p.pos }, pace: 'jog', mode: 'smother' };
      }
      const toG = norm({ x: goal.x - c.pos.x, y: goal.y - c.pos.y });
      return { target: clampPitch({ x: c.pos.x + c.vel.x * 0.3 + toG.x * 0.5, y: c.pos.y + c.vel.y * 0.3 + toG.y * 0.5 }), pace: 'sprint', mode: 'rush' };
    }
    case 'gkNarrow': {
      const ref = oppCarrier ? oppCarrier.pos : ball;
      const dc = Math.max(1, dist(goal, ref));
      const k = clamp(5.5 / dc, 0.12, 0.6);
      const t = { x: goal.x + (ref.x - goal.x) * k, y: goal.y + (ref.y - goal.y) * k };
      return { target: clampPitch(t), pace: dist(p.pos, t) > 2 ? 'run' : 'jog', mode: 'narrow' };
    }
    case 'gkHold':
    case 'gkStay': {
      const s = it.kind === 'gkStay' ? ballSide(match, p) * 1.2 : clamp((V(ball) - 34) * 0.18, -2.8, 2.8);
      return { target: TR(1.4, 34 + s), pace: 'run', mode: 'gkline' };
    }
    case 'gkClaim':
    case 'gkPunch': {
      if (ball.owner) return null;
      if (it.kind === 'gkPunch' && live) p.punchUntil = now + 0.6;
      const t = match.traj ? interceptOf(p, match.traj, 2.9) : ball.pos;
      return { target: clampPitch(t), pace: 'sprint', mode: 'claim' };
    }
    case 'gkSweep': {
      if (ball.owner) return null;
      const t = match.traj ? interceptOf(p, match.traj, 1.2) : ball.pos;
      return { target: clampPitch(t), pace: 'sprint', mode: 'sweep' };
    }
    case 'gkEdge':
      return { target: TR(12, 34 + clamp((V(ball) - 34) * 0.3, -6, 6)), pace: 'run', mode: 'gkedge' };

    // ------------------------------------------------------------ défenseur central
    case 'stepOut': {
      const o = it.target && !it.target.sentOff ? it.target : oppCarrier;
      if (!o) return null;
      const d = dist(p.pos, o.pos);
      if (ball.owner === o) {
        tryTackle(o, d, 1.85);
        return { target: clampPitch({ x: o.pos.x + o.vel.x * 0.4, y: o.pos.y + o.vel.y * 0.4 }), pace: 'sprint', mode: 'stepout' };
      }
      if (!ball.owner && match.traj) {
        // Ballon en route : couper devant l'attaquant.
        const ic = interceptOf(p, match.traj, 1.75);
        if (dist(ic, o.pos) < 6) return { target: clampPitch(ic), pace: 'sprint', mode: 'stepout' };
      }
      const toB = norm({ x: ball.x - o.pos.x, y: ball.y - o.pos.y });
      return { target: clampPitch({ x: o.pos.x + toB.x * 1, y: o.pos.y + toB.y * 1 }), pace: 'sprint', mode: 'stepout' };
    }
    case 'dropOff': {
      const o = it.target && !it.target.sentOff ? it.target : oppCarrier;
      if (!o) return null;
      const toG = norm({ x: goal.x - o.pos.x, y: goal.y - o.pos.y });
      const t = { x: o.pos.x + toG.x * 4.5, y: o.pos.y + toG.y * 4.5 };
      return { target: clampPitch(t), pace: dist(p.pos, t) > 3 ? 'sprint' : 'run', mode: 'contain' };
    }
    case 'coverFB': {
      const c = oppCarrier;
      if (!c) return null;
      const t = { x: c.pos.x + (goal.x - c.pos.x) * 0.35, y: c.pos.y + (goal.y - c.pos.y) * 0.35 };
      return { target: clampPitch(t), pace: 'sprint', mode: 'cover' };
    }
    case 'holdCentre':
    case 'markTight': {
      const o = it.target && !it.target.sentOff ? it.target : null;
      if (!o) return null;
      const ou = U(o.pos) + (o.vel.x * dir) * 0.4, ov = V(o.pos) + (o.vel.y * dir) * 0.4;
      if (it.kind === 'holdCentre') return { target: TR(ou - 1.6, ov + (34 - ov) * 0.15), pace: 'run', mode: 'mark' };
      const bv = V(match.traj?.length ? match.traj[match.traj.length - 1] : ball);
      return { target: TR(ou - 0.9, ov + Math.sign(bv - ov) * 0.5), pace: 'sprint', mode: 'mark' };
    }
    case 'zoneNear':
      return { target: TR(4.5, 34 + ballSide(match, p) * 3.2), pace: 'sprint', mode: 'zone' };
    case 'zoneSix':
      return { target: TR(6, 34 + ballSide(match, p) * 0.8), pace: 'sprint', mode: 'zone' };
    case 'stepUp':
    case 'dropLine': {
      if (live && !it.ordered) {
        it.ordered = true;
        team.tac.lineOrder = { du: it.kind === 'stepUp' ? 8 : -8, until: now + 3.5, by: p.id };
      }
      const z = shapeTarget(match, p, { forceDefense: true });
      return { target: TR(team.tac.lineU, V(z)), pace: 'run', mode: 'holdline' };
    }

    // ------------------------------------------------------------ milieux
    case 'screen': {
      const ref = oppCarrier ? oppCarrier.pos : ball;
      const ru = U(ref);
      const wantU = team.tac.lineU + 6;
      let t;
      if (ru <= wantU + 1) {
        const toG = norm({ x: goal.x - ref.x, y: goal.y - ref.y });
        t = { x: ref.x + toG.x * 3, y: ref.y + toG.y * 3 };
      } else {
        const k = (ru - wantU) / Math.max(1, ru);
        t = { x: ref.x + (goal.x - ref.x) * k, y: ref.y + (goal.y - ref.y) * k };
      }
      return { target: clampPitch(t), pace: dist(p.pos, t) > 4 ? 'sprint' : 'run', mode: 'screen' };
    }
    case 'dropIn': {
      if (match.possession !== team.index) return null;
      const cbs = team.active.filter((q) => q.slot.role === 'CB');
      const mu = cbs.length ? cbs.reduce((a, q) => a + U(q.pos), 0) / cbs.length : 12;
      return { target: TR(Math.max(6, mu - 1), 34), pace: 'run', mode: 'support' };
    }
    case 'showFor': {
      const c = ownCarrier;
      if (!c || c === p) return c === p ? null : (match.possession === team.index ? { target: { ...p.pos }, pace: 'jog', mode: 'support' } : null);
      const t = supportAngle(match, p, c, it);
      return { target: t, pace: dist(p.pos, t) > 3 ? 'sprint' : 'run', mode: 'support' };
    }
    case 'lateRun': {
      if (match.possession !== team.index || oppCarrier) return null;
      const bu = U(ball);
      const s = ballSide(match, p);
      const late = bu > 80 || (ball.flight && ball.flight.kind === 'cross');
      const t = late ? TR(Math.min(92, offU + 6), 34 - s * 1.5) : TR(Math.min(84, offU - 1), 34 - s * 3);
      return { target: t, pace: late ? 'sprint' : 'run', mode: 'boxrun' };
    }
    case 'edgeC': {
      if (match.possession !== team.index || oppCarrier) return null;
      return { target: TR(Math.min(86, offU - 1), 34 + ballSide(match, p) * 6), pace: 'run', mode: 'edge' };
    }
    case 'runBeyond': {
      if (match.possession !== team.index || oppCarrier) return null;
      const ref = ownCarrier ? ownCarrier.pos : ball;
      const cu = U(ref);
      const ch = Math.abs(pv - 22) < Math.abs(pv - 46) ? 22 : 46;
      return { target: TR(Math.min(offU - 0.5, Math.max(cu + 16, pu + 4)), ch), pace: 'sprint', mode: 'run' };
    }
    case 'holdShape': {
      const t = shapeTarget(match, p);
      return { target: t, pace: dist(p.pos, t) > 6 ? 'run' : 'jog', mode: 'shape' };
    }
    case 'pocket': {
      if (match.possession !== team.index || oppCarrier) return null;
      const L = oppLines(match, p);
      const u = clamp((L.def + L.mid) / 2, 45, 88);
      const opp = team.opponent.active;
      const bv = V(ball);
      let best = 34, bs = -Infinity;
      for (const v of [24, 34, 44]) {
        const q = toWorld(dir, { x: u, y: v });
        let sp = 12;
        for (const o of opp) sp = Math.min(sp, dist(o.pos, q));
        const s = sp - Math.abs(v - bv) * 0.12;
        if (s > bs) { bs = s; best = v; }
      }
      return { target: TR(u, best), pace: 'run', mode: 'pocket' };
    }
    case 'comeShort': {
      const c = ownCarrier;
      if (!c || c === p) return null;
      const cu = U(c.pos), cv = V(c.pos);
      if (fam === 'W') return { target: T(Math.max(cu + 4, sv(p, c.pos.y) < 20 ? cu + 3 : cu + 6), 6), pace: 'sprint', mode: 'support' };
      return { target: TR(cu + 7, cv + (34 - cv) * 0.3 + (pv - cv) * 0.2), pace: 'sprint', mode: 'support' };
    }

    // ------------------------------------------------------------ ailier / attaquant
    case 'runBehind': {
      if (match.possession !== team.index || oppCarrier) return null;
      // Jouer avec la ligne, puis rompre : le hors-jeu dépend du moment de la passe.
      const burst = now - (it.since ?? now) > 0.8 ? 7 : -0.5;
      if (fam === 'W') return { target: T(Math.min(offU + burst, 99), 13), pace: 'sprint', mode: 'run' };
      const v = clamp(pv + (pv < 34 ? -3 : 3), 22, 46);
      return { target: TR(Math.min(offU + burst, 99), v), pace: 'sprint', mode: 'run' };
    }
    case 'stayWide': {
      if (match.possession !== team.index) return null;
      const ref = ownCarrier ? ownCarrier.pos : ball;
      return { target: T(Math.max(pu, Math.min(U(ref) + 4, offU - 1)), 3), pace: 'run', mode: 'width' };
    }
    case 'trackBack': {
      const o = it.target && !it.target.sentOff ? it.target : oppFullBack(match, p);
      if (!o) return null;
      const ou = U(o.pos) + (o.vel.x * dir) * 0.5, ov = V(o.pos) + (o.vel.y * dir) * 0.5;
      return { target: TR(ou - 2, ov + (34 - ov) * 0.1), pace: 'sprint', mode: 'track' };
    }
    case 'stayHigh':
      return { target: T(Math.max(50, Math.min(pu, 70)), 12), pace: 'jog', mode: 'counterReady' };
    case 'dropDeep': {
      if (match.possession !== team.index || oppCarrier) return null;
      const ref = ownCarrier ? ownCarrier.pos : ball;
      const cu = U(ref);
      return { target: TR(clamp(offU - 13, cu + 6, 85), 34 + (pv - 34) * 0.5), pace: 'sprint', mode: 'support' };
    }
    case 'pin': {
      if (match.possession !== team.index) return null;
      return { target: TR(offU - 1, clamp(pv, 24, 44)), pace: 'jog', mode: 'pin' };
    }
    case 'nearPost':
    case 'farPostRun':
    case 'penSpot': {
      if (match.possession !== team.index || oppCarrier) return null;
      const s = ballSide(match, p);
      const late = U(ball) > 82 || (ball.flight && ball.flight.kind === 'cross');
      if (it.kind === 'nearPost') return { target: TR(late ? 98.5 : 93, 34 + s * 3.5), pace: 'sprint', mode: 'boxrun' };
      if (it.kind === 'farPostRun') return { target: TR(late ? 99 : 92, 34 - s * 4.5), pace: 'sprint', mode: 'boxrun' };
      return { target: TR(92, 34 - s * 1), pace: 'run', mode: 'edge' };
    }
    case 'pressCurve': {
      const c = oppCarrier;
      if (!c) return null;
      // Course courbée : on se présente du côté de la passe la plus simple.
      const r = c.team.active.filter((q) => q !== c).sort((a, b) => dist(a.pos, c.pos) - dist(b.pos, c.pos))[0];
      const d = dist(p.pos, c.pos);
      let t = c.pos;
      if (r && d > 2.2) {
        const n = norm({ x: r.pos.x - c.pos.x, y: r.pos.y - c.pos.y });
        t = { x: c.pos.x + n.x * 1.8, y: c.pos.y + n.y * 1.8 };
      }
      tryTackle(c, d, 1.75);
      return { target: clampPitch(t), pace: 'sprint', mode: 'press' };
    }
    // ------------------------------------------------------------ V1.2
    case 'receive': {
      const f = ball.flight;
      if (ball.owner || !f || f.intended !== p) return null;
      return { target: clampPitch(chasePoint(match, p)), pace: 'sprint', mode: 'receive' };
    }
    case 'decoy': {
      if (match.possession !== team.index || oppCarrier) return null;
      const c = ownCarrier;
      if (!c || c === p) return null;
      // Courir à l'opposé de la ligne de passe du porteur vers le but : le marqueur suit, l'espace s'ouvre.
      const g = { x: dir > 0 ? PITCH.L : 0, y: PITCH.W / 2 };
      const lane = norm({ x: g.x - c.pos.x, y: g.y - c.pos.y });
      const side = (p.pos.x - c.pos.x) * lane.y - (p.pos.y - c.pos.y) * lane.x >= 0 ? 1 : -1;
      const away = { x: lane.y * side, y: -lane.x * side };
      const t = { x: p.pos.x + away.x * 9 + lane.x * 3, y: p.pos.y + away.y * 9 + lane.y * 3 };
      return { target: clampPitch(t), pace: 'sprint', mode: 'decoy' };
    }
    case 'intercept': {
      const f = ball.flight;
      if (!ball.owner && f && f.team !== team && f.kind !== 'shot') return { target: clampPitch(chasePoint(match, p)), pace: 'sprint', mode: 'intercept' };
      const c = oppCarrier;
      const r = it.target;
      if (!c || !r || r.sentOff) return null;
      // Se placer sur la ligne de passe, au plus près du receveur, côté ballon.
      const t = { x: r.pos.x + (c.pos.x - r.pos.x) * 0.25, y: r.pos.y + (c.pos.y - r.pos.y) * 0.25 };
      return { target: clampPitch(t), pace: 'sprint', mode: 'intercept' };
    }
    default:
      return null;
  }
}
