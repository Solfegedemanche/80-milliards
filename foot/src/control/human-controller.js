// Contrôleur humain : le joueur incarné (V0 : latéral gauche).
//
// Le joueur humain ne pilote pas son avatar au joystick : il agit comme un
// footballeur qui prend des décisions. Son comportement de base est celui de
// l'IA (placement, marquage…), modulé par :
//   - sa posture (mentalité individuelle : prudent / équilibré / offensif),
//   - le marquage serré (on/off),
//   - des intentions ponctuelles (p.intent) choisies lors des situations
//     interactives (tacler, temporiser, dédoubler, se replier…),
//   - l'appel de balle.
// Les décisions avec ballon passent par le « directeur de situations »
// (situations.js) qui peut suspendre le match et attendre le choix du joueur.
import { PITCH } from '../core/constants.js';
import { uOf, vOf, toWorld, ownGoal } from '../core/frame.js';
import { clamp, dist, norm } from '../core/vec.js';
import { offBallPlan } from '../engine/ai/offball.js';
import { listOptions, chooseOption } from '../engine/ai/onball.js';
import { attemptTackle } from '../engine/actions.js';
import { shapeTarget, directOpponent } from '../engine/tactics.js';
import { ROLE_INTENTS, roleIntentPlan } from '../roles/intents.js';
import { sv, sideWorld } from '../roles/roles.js';

const clampPitch = (p) => ({ x: clamp(p.x, 0.5, PITCH.L - 0.5), y: clamp(p.y, 0.5, PITCH.W - 0.5) });

/** Libellés des intentions (affichage, commentaires, évaluation). */
export const INTENTS = {
  lunge: { label: 'Tacle engagé', tag: 'risky' },
  jockey: { label: 'Temporiser', tag: 'safe' },
  shepherd: { label: 'Orienter vers l’extérieur', tag: 'safe' },
  overlap: { label: 'Dédoublement', tag: 'offensive' },
  underlap: { label: 'Appel intérieur', tag: 'offensive' },
  support: { label: 'Soutien à l’arrière', tag: 'safe' },
  recover: { label: 'Repli défensif', tag: 'safe' },
  counterpress: { label: 'Contre-pressing', tag: 'risky' },
  cutlane: { label: 'Couper la ligne de passe', tag: 'safe' },
  track: { label: 'Suivre l’appel', tag: 'safe' },
  holdline: { label: 'Tenir la ligne', tag: 'risky' },
  farpost: { label: 'Fermer le second poteau', tag: 'safe' },
  stayWinger: { label: 'Rester sur l’ailier', tag: 'safe' },
  counterReady: { label: 'Rester haut pour le contre', tag: 'offensive' },
  call: { label: 'Appel de balle', tag: 'offensive' },
  boxrun: { label: 'Attaquer le second poteau', tag: 'offensive' },
  edge: { label: 'Se placer en retrait', tag: 'safe' },
  split: { label: 'Se placer entre les deux', tag: 'safe' },
  harass: { label: 'Poursuivre et gêner', tag: 'safe' },
  tacticalFoul: { label: 'Faute tactique', tag: 'risky' },
  giveandgo: { label: 'Une-deux', tag: 'offensive' },
  goto: { label: 'Déplacement ordonné', tag: 'safe' },
  ...ROLE_INTENTS,
};

/**
 * Cible imposée par une intention. Retourne {target, pace, mode} ou null
 * si l'intention n'a plus de sens (elle est alors abandonnée).
 */
export function intentPlan(match, p, it) {
  const team = p.team, dir = team.dir;
  const ball = match.ball;
  const now = match.time;
  const goal = ownGoal(dir);
  const carrier = ball.owner;
  const oppCarrier = carrier && carrier.team !== team ? carrier : null;
  const ownCarrier = carrier && carrier.team === team ? carrier : null;
  // V1 : les cibles « de couloir » sont écrites pour le côté gauche et
  // retournées pour un joueur du côté droit (T) ; TR reste en repère brut.
  const T = (u, v) => clampPitch(sideWorld(p, u, v));
  const TR = (u, v) => clampPitch(toWorld(dir, { x: u, y: v }));
  const SV = (y) => sv(p, y);

  switch (it.kind) {
    case 'lunge': {
      const c = oppCarrier;
      if (!c) return null;
      const d = dist(p.pos, c.pos);
      if (d < 1.95 && p.tackleCdUntil <= now && p.stunUntil <= now && !ball.inHands && !match.restartLock) {
        attemptTackle(match, p, c, 'lunge');
        p.intent = null;
        return { target: { ...p.pos }, pace: 'jog', mode: 'tackle' };
      }
      const lead = clamp(d / 8, 0.15, 0.6);
      return { target: clampPitch({ x: c.pos.x + c.vel.x * lead, y: c.pos.y + c.vel.y * lead }), pace: 'sprint', mode: 'lunge' };
    }
    case 'jockey':
    case 'shepherd': {
      const c = oppCarrier;
      if (!c) return null;
      const toGoal = norm({ x: goal.x - c.pos.x, y: goal.y - c.pos.y });
      let t = { x: c.pos.x + toGoal.x * 2.2, y: c.pos.y + toGoal.y * 2.2 };
      if (it.kind === 'shepherd') {
        // Se décaler côté axe : l'attaquant n'a plus que le couloir extérieur.
        const inward = vOf(dir, c.pos.y) < 34 ? 1 : -1;
        const tv = vOf(dir, t.y) + inward * 1.3;
        t = toWorld(dir, { x: uOf(dir, t.x), y: tv });
      }
      const d = dist(p.pos, c.pos);
      // On ne tacle qu'au bon moment : contrôle imparfait du porteur ou porteur bloqué le long de la touche.
      const cv = vOf(dir, c.pos.y);
      const trapped = it.kind === 'shepherd' && (cv < 5 || cv > PITCH.W - 5);
      if (d < 1.8 && p.tackleCdUntil <= now && p.stunUntil <= now && !ball.inHands && !match.restartLock &&
          (c.controlUntil > now || trapped)) {
        attemptTackle(match, p, c, 'normal');
      }
      return { target: clampPitch(t), pace: dist(p.pos, t) > 2.5 ? 'sprint' : 'run', mode: it.kind };
    }
    case 'overlap':
    case 'underlap':
    case 'call': {
      // L'appel dure tant que l'équipe garde le ballon (y compris pendant les passes).
      if (match.possession !== team.index || oppCarrier) return null;
      const ref = ownCarrier || ball.pos;
      const cu = uOf(dir, (ref.pos || ref).x);
      const offU = team.tac.offsideU - 0.7;
      if (it.kind === 'overlap') return { target: T(Math.min(Math.max(cu + 9, uOf(dir, p.pos.x)), offU), 4), pace: 'sprint', mode: 'overlap' };
      if (it.kind === 'underlap') return { target: T(Math.min(cu + 8, offU), 20), pace: 'sprint', mode: 'underlap' };
      // Appel de balle : se démarquer vers l'espace libre choisi au moment de l'appel.
      if (it.point) return { target: clampPitch(it.point), pace: dist(p.pos, it.point) > 3 ? 'sprint' : 'run', mode: 'call' };
      const pu = uOf(dir, p.pos.x);
      return { target: T(Math.min(Math.max(pu + 6, cu - 4), offU), clamp(SV(p.pos.y), 3, 14)), pace: 'sprint', mode: 'call' };
    }
    case 'support': {
      if (!ownCarrier) return null;
      const cu = uOf(dir, ownCarrier.pos.x), cv = SV(ownCarrier.pos.y);
      return { target: T(Math.max(cu - 10, 8), clamp(cv - 4, 6, 26)), pace: 'run', mode: 'support' };
    }
    case 'recover': {
      if (match.possession === team.index && ownCarrier) return null;
      const t = shapeTarget(match, p, { forceDefense: true });
      return { target: t, pace: dist(p.pos, t) > 2 ? 'sprint' : 'jog', mode: 'recover' };
    }
    case 'counterpress': {
      const c = oppCarrier;
      if (!c) return carrier ? null : { target: clampPitch(ball.pos), pace: 'sprint', mode: 'counterpress' };
      const d = dist(p.pos, c.pos);
      if (d < 1.85 && p.tackleCdUntil <= now && p.stunUntil <= now && !ball.inHands && !match.restartLock) attemptTackle(match, p, c, 'normal');
      return { target: clampPitch({ x: c.pos.x + c.vel.x * 0.4, y: c.pos.y + c.vel.y * 0.4 }), pace: 'sprint', mode: 'counterpress' };
    }
    case 'cutlane':
    case 'stayWinger':
    case 'track': {
      const o = it.target && !it.target.sentOff ? it.target : directOpponent(match, p);
      if (!o) return null;
      const ou = uOf(dir, o.pos.x + o.vel.x * 0.5), ov = vOf(dir, o.pos.y + o.vel.y * 0.5);
      if (it.kind === 'cutlane') {
        // Entre le ballon et l'adversaire, légèrement côté but.
        const bu = uOf(dir, ball.x), bv = vOf(dir, ball.y);
        const k = 0.3;
        return { target: TR(ou + (bu - ou) * k - 1.5, ov + (bv - ov) * k), pace: 'sprint', mode: 'cutlane' };
      }
      // Coller à l'attaquant, côté but.
      return { target: TR(ou - 1.3, ov + (34 - ov) * 0.08), pace: 'sprint', mode: it.kind };
    }
    case 'holdline': {
      const z = shapeTarget(match, p, { forceDefense: true });
      return { target: TR(team.tac.lineU, vOf(dir, z.y)), pace: 'run', mode: 'holdline' };
    }
    case 'boxrun': {
      if (match.possession !== team.index || oppCarrier) return null;
      const offU = team.tac.offsideU - 0.6;
      return { target: T(Math.min(96, offU), 27), pace: 'sprint', mode: 'boxrun' };
    }
    case 'edge':
      if (match.possession !== team.index || oppCarrier) return null;
      return { target: T(Math.min(86, team.tac.offsideU - 1), 23), pace: 'run', mode: 'edge' };
    case 'giveandgo': {
      if (match.possession !== team.index || oppCarrier) return null;
      const offU = team.tac.offsideU - 0.6;
      const from = it.from || p.pos;
      const fu = uOf(dir, from.x), fv = SV(from.y);
      return { target: T(Math.min(fu + 13, offU), clamp(fv + 3, 4, 30)), pace: 'sprint', mode: 'giveandgo' };
    }
    case 'split': {
      // Entre le porteur et le second attaquant, côté but : retarder le 2 contre 1.
      const c = oppCarrier, o = it.target;
      if (!c || !o || o.sentOff) return null;
      const mid = { x: (c.pos.x + o.pos.x) / 2, y: (c.pos.y + o.pos.y) / 2 };
      const t = TR(uOf(dir, mid.x) - 3, vOf(dir, mid.y));
      return { target: t, pace: dist(p.pos, t) > 2 ? 'sprint' : 'run', mode: 'split' };
    }
    case 'harass': {
      // Poursuite : on revient à hauteur, on ne tacle que si l'on est devant ou de côté.
      const c = oppCarrier;
      if (!c) return null;
      const d = dist(p.pos, c.pos);
      const ahead = uOf(dir, p.pos.x) <= uOf(dir, c.pos.x) + 0.3;
      if (d < 1.7 && ahead && p.tackleCdUntil <= now && p.stunUntil <= now && !ball.inHands && !match.restartLock) attemptTackle(match, p, c, 'normal');
      const toGoal = norm({ x: goal.x - c.pos.x, y: goal.y - c.pos.y });
      return { target: clampPitch({ x: c.pos.x + toGoal.x * 1.2 + c.vel.x * 0.3, y: c.pos.y + toGoal.y * 1.2 + c.vel.y * 0.3 }), pace: 'sprint', mode: 'harass' };
    }
    case 'tacticalFoul': {
      const c = oppCarrier;
      if (!c) return null;
      const d = dist(p.pos, c.pos);
      if (d < 1.6 && p.stunUntil <= now && !match.restartLock && match.phase === 'play' && !it.preview) {
        p.intent = null;
        match.foul(p, c, { tactical: true, fromBehind: uOf(dir, p.pos.x) > uOf(dir, c.pos.x) });
        return { target: { ...p.pos }, pace: 'jog', mode: 'foul' };
      }
      return { target: clampPitch({ x: c.pos.x + c.vel.x * 0.35, y: c.pos.y + c.vel.y * 0.35 }), pace: 'sprint', mode: 'tacticalFoul' };
    }
    case 'goto': {
      if (!it.point) return null;
      const d = dist(p.pos, it.point);
      if (d < 1.2 && !it.arrivedAt) it.arrivedAt = now;
      if (it.arrivedAt && now - it.arrivedAt > 1.5) return null;
      return { target: clampPitch(it.point), pace: d > 8 ? 'sprint' : d > 2 ? 'run' : 'jog', mode: 'goto' };
    }
    case 'farpost':
      return { target: T(3.2, 34 - PITCH.goalW / 2 - 1.2), pace: 'sprint', mode: 'farpost' };
    case 'counterReady':
      return { target: T(Math.max(36, uOf(dir, p.pos.x)), 9), pace: 'jog', mode: 'counterReady' };
    default:
      return roleIntentPlan(match, p, it);
  }
}

export class HumanController {
  constructor() {
    this.kind = 'human';
    this.director = null;   // directeur de situations (facultatif)
  }

  think(match, p) {
    const plan = offBallPlan(match, p);
    const it = p.intent;
    if (it && (it.until <= match.time || match.phase !== 'play')) p.intent = null;
    if (p.intent && match.phase === 'play') {
      const o = intentPlan(match, p, p.intent);
      if (o) Object.assign(plan, o);
      else p.intent = null;
    }
    p.target = plan.target;
    p.pace = plan.pace;
    p.mode = plan.mode;
    return plan;
  }

  onBall(match, p, restart = null) {
    const opts = listOptions(match, p, { restart });
    // Conduite ordonnée vers une zone (sélection tactile) : on continue tant que c'est jouable.
    const ct = p.carryTo;
    if (ct && !restart) {
      const d = dist(p.pos, ct.point);
      const blocked = opts.some((o) => o.type === 'takeon');
      if (d > 2 && match.time < ct.until && !blocked) {
        p.lastBallAuto = false;
        return { type: 'dribble', dir: norm({ x: ct.point.x - p.pos.x, y: ct.point.y - p.pos.y }), point: ct.point, pSuccess: 0.8, value: 0, label: 'Conduite' };
      }
      p.carryTo = null;
    }
    if (this.director) {
      const r = this.director.onBallDecision(match, p, opts, restart);
      if (r !== undefined) return r;
    }
    p.lastBallAuto = true;   // décision prise par l'IA du joueur (instinct)
    p.lastBallAutoAt = match.time;
    return instinctOption(match, p, opts);
  }

  update() {}
}

/**
 * Choix « instinctif » du joueur humain quand il ne décide pas lui-même :
 * même évaluation que l'IA, teintée par sa posture.
 */
export function instinctOption(match, p, opts) {
  const m = p.mentality;
  if (!m || m === 'equilibre') return chooseOption(match, p, opts);
  const adj = opts.map((o) => {
    let v = o.value;
    const risk = 1 - (o.pSuccess ?? 1);
    if (m === 'prudent') v -= risk * 0.006;
    if (m === 'offensif' && (o.type === 'cross' || o.type === 'takeon' || o.kind === 'through')) v += 0.003;
    return { ...o, value: v };
  });
  const pick = chooseOption(match, p, adj);
  return pick ? opts[adj.indexOf(pick)] : null;
}
