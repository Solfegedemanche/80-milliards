// Placement sur coups de pied arrêtés et engagements.
import { PITCH } from '../core/constants.js';
import { uOf, vOf, toWorld } from '../core/frame.js';
import { clamp, dist, norm } from '../core/vec.js';
import { shapeTarget } from './tactics.js';

const CORNER_ATT = [
  { u: 98.5, v: -3.5 }, { u: 99.5, v: 4.5 }, { u: 94, v: 0 }, { u: 96, v: 6.5 }, { u: 87, v: -2 },
];
const CORNER_DEF = [
  { u: 103.8, v: -3 }, { u: 100, v: -5 }, { u: 100, v: 0 }, { u: 100, v: 5 }, { u: 96, v: -2 }, { u: 96, v: 3 }, { u: 91, v: 0 },
];

/** Cible d'un joueur pendant la mise en place d'un arrêt de jeu. */
export function setPieceTarget(match, p) {
  const r = match.restart;
  const team = p.team, dir = team.dir;
  if (!r) return shapeTarget(match, p);
  if (r.taker === p) {
    // Le tireur se place derrière le ballon.
    const g = { x: dir > 0 ? PITCH.L : 0, y: PITCH.W / 2 };
    const back = norm({ x: r.pos.x - g.x, y: r.pos.y - g.y });
    return { x: r.pos.x + back.x * 0.5, y: r.pos.y + back.y * 0.5 };
  }
  const attackingTeam = r.team === team;

  if (r.type === 'kickoff') {
    const t = shapeTarget(match, p, { forceDefense: true });
    let u = Math.min(uOf(dir, t.x), 50);
    let v = vOf(dir, t.y);
    if (!attackingTeam && Math.hypot(u - 52.5, v - 34) < 9.5) u = 52.5 - 10;
    if (attackingTeam && p === r.partner) { u = 51; v = 37; }
    return toWorld(dir, { x: u, y: v });
  }

  if (r.type === 'corner' || (r.type === 'freekick' && r.crossing)) {
    // Repère de l'équipe qui attaque.
    const att = r.team;
    const side = vOf(att.dir, r.pos.y) < 34 ? -1 : 1;
    if (attackingTeam) {
      const order = team.active.filter((q) => q !== r.taker && !q.isGK)
        .sort((a, b) => b.attrs.heading - a.attrs.heading);
      const k = order.indexOf(p);
      if (k >= 0 && k < CORNER_ATT.length && !['FB'].includes(p.slot.role)) {
        const s = CORNER_ATT[k];
        const base = r.type === 'corner' ? s : { u: Math.min(s.u, 92), v: s.v };
        return toWorld(dir, { x: base.u, y: 34 + side * base.v });
      }
      if (p.isGK) return toWorld(dir, { x: 30, y: 34 });
      // Les autres restent en couverture.
      const t = shapeTarget(match, p, { forceAttack: true });
      return toWorld(dir, { x: Math.min(uOf(dir, t.x), 60), y: vOf(dir, t.y) });
    }
    // Défense : zone + marquage dans la surface.
    if (p.isGK) return toWorld(dir, { x: 1, y: 34 + (r.type === 'corner' ? -side * 0.6 : 0) });
    const order = team.outfield.slice().sort((a, b) => b.attrs.heading - a.attrs.heading);
    const k = order.indexOf(p);
    if (k < CORNER_DEF.length) {
      const s = CORNER_DEF[k];
      // Repère de l'équipe qui défend : son but en u=0. Les zones sont définies côté attaquant.
      const u = PITCH.L - s.u;
      const v = 34 - side * s.v; // côté vu par l'attaquant inversé
      const tt = toWorld(dir, { x: u, y: v });
      return tt;
    }
    return toWorld(dir, { x: 24, y: 34 + (k % 2 ? 8 : -8) });
  }

  if (r.type === 'penalty') {
    const t = shapeTarget(match, p);
    if (p.isGK && !attackingTeam) return toWorld(dir, { x: 0.3, y: 34 });
    // Tout le monde hors de la surface.
    const att = r.team;
    let x = t.x;
    const boxEdgeX = att.dir > 0 ? PITCH.L - PITCH.boxL - 1.5 : PITCH.boxL + 1.5;
    if (att.dir > 0) x = Math.min(x, boxEdgeX); else x = Math.max(x, boxEdgeX);
    return { x, y: clamp(t.y, 16, 52) };
  }

  // Touche, coup franc, six mètres : forme de jeu + distance réglementaire.
  let t = shapeTarget(match, p);
  if (r.type === 'freekick' && !attackingTeam && r.wall?.includes(p)) {
    const g = { x: dir > 0 ? 0 : PITCH.L, y: PITCH.W / 2 };
    const toG = norm({ x: g.x - r.pos.x, y: g.y - r.pos.y });
    const k = r.wall.indexOf(p) - (r.wall.length - 1) / 2;
    return { x: r.pos.x + toG.x * 9.2 - toG.y * k * 0.7, y: r.pos.y + toG.y * 9.2 + toG.x * k * 0.7 };
  }
  if (!attackingTeam) {
    const minD = r.type === 'throw' ? 3 : 9.2;
    const d = dist(t, r.pos);
    if (d < minD) {
      const n = norm({ x: t.x - r.pos.x, y: t.y - r.pos.y });
      t = { x: r.pos.x + n.x * minD, y: r.pos.y + n.y * minD };
    }
    if (r.type === 'goalkick') {
      // Hors de la surface adverse.
      const ux = uOf(dir, t.x);
      if (ux > PITCH.L - PITCH.boxL - 1) t = toWorld(dir, { x: PITCH.L - PITCH.boxL - 1.5, y: vOf(dir, t.y) });
    }
  }
  return { x: clamp(t.x, 0.5, PITCH.L - 0.5), y: clamp(t.y, 0.5, PITCH.W - 0.5) };
}
