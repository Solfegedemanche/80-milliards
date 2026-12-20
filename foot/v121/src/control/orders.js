// Contrôle tactique par sélection sur le terrain (V0.1, prototype).
//
// Le joueur touche un coéquipier, un adversaire ou une zone : on lui propose
// les ordres qui ont un sens à cet instant (passe, conduite, appel,
// déplacement, marquage). Ce ne sont pas des commandes d'arcade :
//  - chaque ordre est une intention exécutée par le joueur avec ses attributs
//    (vitesse, technique, lecture du jeu), à travers le moteur ;
//  - la réussite affichée est l'estimation du moteur, pas une garantie ;
//  - les ordres sont espacés (délai minimal) et limités en distance ;
//  - les décisions contextuelles restent le cœur du jeu : un ordre ne
//    déclenche jamais d'action impossible (hors-jeu, trop loin, pas le ballon).
import { PITCH } from '../core/constants.js';
import { uOf, vOf } from '../core/frame.js';
import { clamp, dist, norm } from '../core/vec.js';
import { listOptions } from '../engine/ai/onball.js';
import { groundPassSuccess, pressureAt } from '../engine/analysis.js';
import { rollSpeedFor } from '../engine/physics.js';
import { isOffsidePosition } from '../engine/rules.js';
import { requestBall } from './call.js';

export const ORDER_COOLDOWN = 2.5;   // s simulées entre deux ordres
export const MOVE_RANGE = 30;        // m : portée d'un ordre de déplacement
const short = (p) => p.name.split(' ').slice(-1)[0];

function nearestOf(list, pt, maxD) {
  let best = null, bd = maxD;
  for (const q of list) { const d = dist(q.pos, pt); if (d < bd) { bd = d; best = q; } }
  return best;
}

/** Option de passe (format onball) vers un coéquipier, ou null avec la raison. */
export function passOptionTo(match, p, mate) {
  if (isOffsidePosition(match, mate)) return { reason: `${short(mate)} est hors-jeu` };
  const opts = listOptions(match, p, {}).filter((o) => o.type === 'pass' && o.target === mate);
  if (!opts.length) return { reason: `${short(mate)} est trop près ou trop loin` };
  const o = opts.reduce((a, b) => (b.pSuccess > a.pSuccess ? b : a));
  return { opt: o };
}

/** Option de passe dans l'espace vers un point. */
export function passIntoSpace(match, p, point) {
  const mates = p.team.active.filter((q) => q !== p && !q.isGK);
  const mate = nearestOf(mates, point, 12);
  const d = dist(p.pos, point);
  if (!mate || d < 8 || d > 40) return null;
  if (uOf(p.team.dir, point.x) > p.team.tac.offsideU && isOffsidePosition(match, mate)) return null;
  const v0 = rollSpeedFor(d, clamp(3.5 + d * 0.1, 4, 8.5));
  if (v0 > 27) return null;
  let pOk = groundPassSuccess(p.pos, point, v0, p.team.opponent.active, mate);
  pOk *= 0.97 + (p.attrs.passing - 70) * 0.001;
  return { type: 'pass', kind: 'ground', target: mate, point: { ...point }, v0, vz: 0, pSuccess: pOk, value: 0, label: `Passe dans l’espace pour ${short(mate)}` };
}

/**
 * Ordres disponibles après une sélection au point `pt` (repère monde).
 * Chaque ordre : { id, label, desc, risk, disabled, run() }.
 */
export function ordersAt(match, p, pt) {
  const now = match.time;
  const out = [];
  if (match.phase !== 'play' || p.sentOff) return out;
  const cooling = p.lastOrderAt != null && now - p.lastOrderAt < ORDER_COOLDOWN;
  const point = { x: clamp(pt.x, 1, PITCH.L - 1), y: clamp(pt.y, 1, PITCH.W - 1) };
  const mates = p.team.active.filter((q) => q !== p);
  const opps = p.team.opponent.active;
  const mate = nearestOf(mates, point, 3.5);
  const foe = nearestOf(opps, point, 3);
  const d = dist(p.pos, point);
  const stamp = (fn) => () => { p.lastOrderAt = match.time; fn(); match.events.emit({ type: 'order', t: match.clock(), player: p }); };

  if (match.ball.owner === p) {
    if (mate) {
      const r = passOptionTo(match, p, mate);
      out.push(r.opt && r.opt.pSuccess < 0.12 ? { id: 'pass', label: `Passe à ${short(mate)}`, desc: `Ligne de passe fermée (${Math.round(r.opt.pSuccess * 100)} %)`, disabled: true }
        : r.opt
        ? { id: 'pass', label: `Passe à ${short(mate)}`, desc: `Réussite estimée ${Math.round(r.opt.pSuccess * 100)} %`, risk: 1 - r.opt.pSuccess, option: r.opt }
        : { id: 'pass', label: `Passe à ${short(mate)}`, desc: r.reason, disabled: true });
    } else {
      const sp = passIntoSpace(match, p, point);
      if (sp && sp.pSuccess >= 0.12) out.push({ id: 'space', label: sp.label, desc: `Réussite estimée ${Math.round(sp.pSuccess * 100)} %`, risk: 1 - sp.pSuccess, option: sp });
      else if (sp) out.push({ id: 'space', label: sp.label, desc: `Ligne de passe fermée (${Math.round(sp.pSuccess * 100)} %)`, disabled: true });
      if (d <= 15 && d > 2) {
        const press = pressureAt(p.pos, opps);
        out.push({ id: 'carry', label: 'Conduire ici', desc: press > 0.4 ? 'Vous êtes pressé : risque de perte.' : 'Espace devant vous.', risk: clamp(0.15 + press * 0.5, 0, 0.9),
          run: stamp(() => { p.carryTo = { point, until: now + 3 }; p.nextOnBall = now; }) });
      }
    }
    return out;
  }
  if (cooling) return [{ id: 'wait', label: 'Ordre trop rapproché', desc: 'Laissez au joueur le temps d’exécuter le précédent.', disabled: true }];
  if (d > MOVE_RANGE) return [{ id: 'far', label: 'Trop loin', desc: `Les ordres de déplacement sont limités à ${MOVE_RANGE} m.`, disabled: true }];

  const ours = match.possession === p.team.index;
  if (ours) {
    const onside = uOf(p.team.dir, point.x) < p.team.tac.offsideU - 0.5;
    out.push(onside
      ? { id: 'callhere', label: 'Appel ici', desc: 'Se démarquer à cet endroit et demander le ballon (le porteur décide).', risk: 0.3,
        run: stamp(() => requestBall(match, p, point)) }
      : { id: 'callhere', label: 'Appel ici', desc: 'Vous seriez hors-jeu à cet endroit.', disabled: true });
    out.push({ id: 'goto', label: 'Se placer ici', desc: 'Offrir une solution sans réclamer le ballon.', risk: 0.15,
      run: stamp(() => { p.intent = { kind: 'goto', point, until: now + 6, since: now, auto: false }; p.nextThink = 0; }) });
  } else {
    if (foe && !foe.isGK) {
      out.push({ id: 'mark', label: `Marquer ${short(foe)}`, desc: 'Coller à cet adversaire pendant quelques secondes.', risk: 0.25,
        run: stamp(() => { p.intent = { kind: 'track', target: foe, until: now + 5, since: now, auto: false }; p.nextThink = 0; }) });
    }
    out.push({ id: 'goto', label: 'Se placer ici', desc: 'Couvrir cette zone. Attention à ne pas ouvrir votre couloir.', risk: 0.3,
      run: stamp(() => { p.intent = { kind: 'goto', point, until: now + 5, since: now, auto: false }; p.nextThink = 0; }) });
  }
  return out;
}

/** Exécute une option balle au pied issue d'une sélection (hors décision en cours). */
export function executeBallOrder(match, p, option, executeOption) {
  if (match.ball.owner !== p || match.phase !== 'play') return false;
  p.lastOrderAt = match.time;
  p.lastBallAuto = false;
  p.lastBallAutoAt = match.time;
  const released = executeOption(match, p, option, null);
  if (released) { match.restartLock = null; p.dribbleDir = null; }
  match.events.emit({ type: 'decision', t: match.clock(), player: p, option: option.type, value: option.value, manual: true });
  return released;
}
