// Situations interactives propres à chaque poste (V1).
//
// Chaque « pack » détecte, dans le match réel, les moments où un joueur de ce
// poste doit faire un choix qui lui appartient : un gardien face à un centre
// ou à un attaquant seul, un central qui doit sortir ou rester dans sa ligne,
// une sentinelle qui protège ou presse, un attaquant qui choisit son appel…
// Les options sont construites à partir du contexte (distances, vitesses,
// adversaires, ligne de hors-jeu, score) et deviennent des intentions moteur
// (roles/intents.js) : l'issue reste produite par la simulation.
//
// Le latéral garde ses situations historiques (control/situations.js), écrites
// pour le côté gauche et retournées pour le côté droit.
import { PITCH } from '../core/constants.js';
import { uOf, vOf } from '../core/frame.js';
import { clamp, dist } from '../core/vec.js';
import { pressureAt, threat, timeToReach } from '../engine/analysis.js';
import { directOpponent } from '../engine/tactics.js';
import { sv, sideWord, otherSideWord } from './roles.js';
import { oppFullBack, oppLines } from './intents.js';

const pct = (x) => `${Math.round(clamp(x, 0, 1) * 100)} %`;
const short = (p) => p.name.split(' ').slice(-1)[0];
const m1 = (x) => `${Math.round(x)} m`;

/** Familles d'affichage des nouvelles situations. */
export const PACK_FAMILY = {
  GK_ONE_V_ONE: 'Défense', GK_CROSS: 'Défense', GK_SWEEP: 'Défense',
  CB_DUEL: 'Défense', CB_STEP: 'Défense', CB_COVER: 'Défense', CB_BOX: 'Défense', CB_LINE: 'Défense',
  MID_SCREEN: 'Défense', MID_PRESS: 'Défense', MID_DROP: 'Construction', MID_SUPPORT: 'Construction', MID_LATE_RUN: 'Attaque',
  AM_POCKET: 'Attaque', W_RUN: 'Attaque', W_TRACK: 'Défense', W_BOX: 'Attaque',
  ST_RUN: 'Attaque', ST_CROSS: 'Attaque', ST_PRESS: 'Défense', RECOVERY: 'Transition',
};

// ------------------------------------------------------------ outils communs

function frame(d) {
  const m = d.match, p = d.p, team = p.team, dir = team.dir;
  const U = (q) => uOf(dir, q.x), V = (q) => vOf(dir, q.y);
  return { m, p, team, dir, U, V, pu: U(p.pos), pv: V(p.pos), ball: m.ball, c: m.ball.owner, now: m.time, ctx: d.context() };
}

const keyOf = (prefix, c) => `${prefix}${c.id}:${c.ballSince?.toFixed(2)}`;

/** Fin de trajectoire prévue (point de chute) et premier point atteignable sous une hauteur. */
function landing(m, maxZ = 1.2) {
  const tr = m.traj;
  if (!tr || !tr.length) return null;
  for (const q of tr) if (q.z < maxZ && q.t > 0.2) return q;
  return tr[tr.length - 1];
}

/** Attaquant adverse le plus dangereux dans/près de notre surface. */
function dangerMan(F, exclude = null) {
  const { team, U, V } = F;
  return team.opponent.active
    .filter((o) => !o.isGK && o !== exclude)
    .map((o) => ({ o, s: threat(PITCH.L - U(o.pos), V(o.pos)) }))
    .sort((a, b) => b.s - a.s)[0]?.o || null;
}

/** Transition défensive commune (milieux, attaquants) : ballon perdu devant soi. */
function recovery(d, F, c) {
  const { p, ctx } = F;
  const dd = dist(p.pos, c.pos);
  const opp = directOpponent(F.m, p) || dangerMan(F, c);
  const table = { cover: { holdShape: 1, counterpress: -0.5 }, balance: { holdShape: 0.5 }, support: { counterpress: 0.5 } };
  const options = [d.mkOption('holdShape', { label: 'Se replacer', desc: `Reprendre sa place dans le bloc${ctx.tired ? ' — vous êtes émoussé' : ''}.`, risk: 0.15, duration: 4 }, table, ctx)];
  if (dd < 16) options.push(d.mkOption('counterpress', { label: 'Contre-presser', desc: `${short(c)} est à ${m1(dd)} : le harceler pour récupérer tout de suite.`, risk: clamp(0.25 + dd * 0.025, 0.25, 0.75), duration: 3.5 }, table, ctx));
  if (opp) options.push(d.mkOption('cutlane', { label: `Couper la passe vers ${short(opp)}`, desc: 'Se placer entre le ballon et l’adversaire le plus dangereux.', risk: 0.35, duration: 3.5 }, table, ctx, opp));
  const def = dd < 8 && p.attrs.workRate > 60 && !ctx.tired ? 'counterpress' : 'holdShape';
  return { type: 'RECOVERY', key: 'rc' + F.now.toFixed(1), title: 'Ballon perdu !', text: `${c.name} récupère devant vous.`, options, defaultId: options.some((o) => o.id === def) ? def : options[0].id, focus: c, impact: 0.3 + d.defImpact(c) * 0.6, ctx };
}

/** Prise de décision commune aux transitions (perte de balle récente). */
function transitionCheck(d, F, minAhead = 4) {
  if (d.transitionAt == null) return null;
  const t0 = d.transitionAt;
  d.transitionAt = null;
  const { c, U, pu, team, now } = F;
  if (now - t0 < 1.5 && c && c.team !== team && pu > U(c.pos) + minAhead && dist(F.p.pos, c.pos) < 26) return recovery(d, F, c);
  return null;
}

// ------------------------------------------------------------ gardien

const GK = {
  detect(d) {
    const F = frame(d);
    const { m, p, team, U, V, ball, c, now } = F;
    if (p.stunUntil > now) return null;
    const f = ball.flight;
    if (!c && f && f.team !== team && ['cross', 'pass', 'clear', 'header'].includes(f.kind)) {
      const hi = landing(m, 2.9);
      if (hi) {
        const lu = U(hi), lv = V(hi);
        const key = 'gkc' + f.t0.toFixed(2);
        // Ballon aérien qui retombe dans la surface : capter, boxer ou rester.
        if (f.kind === 'cross' || (ball.vz > 2 && lu < 16)) {
          if (lu < 15 && Math.abs(lv - 34) < 15 && !d.seenKeys.has(key)) return buildGkCross(d, F, hi, key);
        }
        // Ballon en profondeur derrière notre ligne : sortir de la surface ?
        const lo = landing(m, 1.2);
        if (lo && f.intended && f.intended.team !== team) {
          const lou = U(lo);
          const ahead = team.outfield.every((q) => U(q.pos) > lou + 1);
          const k2 = 'gks' + f.t0.toFixed(2);
          if (lou > 15 && lou < 36 && Math.abs(V(lo) - 34) < 22 && ahead && !d.seenKeys.has(k2)) return buildGkSweep(d, F, lo, f.intended, k2);
        }
      }
    }
    if (c && c.team !== team && !ball.inHands) {
      const cu = U(c.pos), cv = V(c.pos);
      const cover = team.outfield.some((q) => U(q.pos) < cu - 0.5 && Math.abs(V(q.pos) - cv) < 4 && dist(q.pos, c.pos) < 7);
      const key = keyOf('gk1', c);
      if (cu < 30 && cu > 6 && Math.abs(cv - 34) < 17 && !cover && !d.seenKeys.has(key)) return buildGkOneVOne(d, F, c, key);
    }
    return null;
  },
  anticipate(d, A) {
    const F = frame(d);
    const { team, U, V, c, p } = F;
    if (c && c.team !== team) {
      const cu = U(c.pos), cv = V(c.pos);
      if (cu < 42 && A.ready('GK_ONE_V_ONE', 'GK_CROSS')) {
        const central = clamp((20 - Math.abs(cv - 34)) / 8, 0, 1);
        const wide = clamp((Math.abs(cv - 34) - 14) / 6, 0, 1) * clamp((34 - cu) / 10, 0, 1);
        A.offer(Math.max(central * clamp((42 - cu) / 14, 0, 1), wide) * A.stake(0.6), central > wide ? 'GK_ONE_V_ONE' : 'GK_CROSS', [p, c]);
      }
    }
  },
  onBallPicks(d, opts, inst) {
    const F = frame(d);
    const { U, pu } = F;
    const passes = opts.filter((o) => o.type === 'pass');
    const pick = [];
    const add = (o, label) => { if (o && !pick.some((x) => x.o === o)) pick.push({ o, label }); };
    const shortP = passes.filter((o) => o.target.slot.line === 'D' && o.kind === 'ground').sort((a, b) => b.pSuccess - a.pSuccess)[0];
    if (shortP) add(shortP, `Relance courte vers ${shortP.target.name}`);
    const mid = passes.filter((o) => o.target.slot.line === 'M').sort((a, b) => b.value - a.value)[0];
    if (mid) add(mid, `Relance dans l’axe vers ${mid.target.name}`);
    const long = passes.filter((o) => U(o.point) - pu > 40).sort((a, b) => b.value - a.value)[0];
    if (long) add(long, `Jeu long vers ${long.target.name}`);
    const cl = opts.find((o) => o.type === 'clear');
    if (cl) add(cl, 'Dégagement loin devant');
    if (inst) add(inst);
    return pick;
  },
  onBallTitle: 'Relance du gardien',
};

function buildGkOneVOne(d, F, c, key) {
  const { p, ctx, U, V, now } = F;
  const cu = U(c.pos), cv = V(c.pos);
  const dd = dist(p.pos, c.pos);
  const fresh = c.controlUntil > now;
  const pSm = clamp(0.44 + ((p.attrs.gkRushing + p.attrs.reflexes) / 2 - 70) * 0.007 + (p.attrs.positioning - 70) * 0.003 - (c.attrs.composure - 70) * 0.004 - (c.attrs.dribbling - 70) * 0.003 + (fresh ? 0.14 : 0), 0.12, 0.86);
  // Pour arriver au contact, il faut couvrir la distance avant la frappe.
  const tGk = dd / 7.2, tShot = Math.max(0.3, (cu - 14) / 7);
  const reach = clamp(1 - (tGk - tShot) / 1.2, 0, 1);
  const angleWide = Math.abs(cv - 34) > 8;
  const table = { cover: { gkNarrow: 0.5, gkRush: -0.5 }, balance: {}, support: { gkRush: 0.5 } };
  const options = [
    d.mkOption('gkRush', { label: 'Sortir dans ses pieds', desc: `${short(c)} est à ${m1(dd)}. Duel au sol estimé ${pct(d.read(pSm * (0.5 + 0.5 * reach), 21))}${fresh ? ' : son contrôle n’est pas fait' : ''}. Raté, le but est vide.`, risk: 1 - pSm * (0.5 + 0.5 * reach), duration: 2.5 }, table, ctx),
    d.mkOption('gkNarrow', { label: 'Fermer l’angle', desc: `Avancer à 5–6 m : l’angle se réduit, ${angleWide ? 'surtout sur cet angle fermé' : 'mais une frappe placée reste possible'}.`, risk: angleWide ? 0.3 : 0.45, duration: 3 }, table, ctx),
    d.mkOption('gkHold', { label: 'Rester sur sa ligne', desc: `Plus de temps pour lire la frappe${cu > 20 ? ', il est encore loin' : ''} ; l’angle de tir reste ouvert.`, risk: cu > 20 ? 0.35 : 0.55, duration: 3 }, table, ctx),
  ];
  const def = fresh && dd < 9 ? 'gkRush' : cu < 17 ? 'gkNarrow' : 'gkHold';
  return { type: 'GK_ONE_V_ONE', key, title: 'Face-à-face', text: `${c.name} s’échappe et vient vers vous.`, options, defaultId: def, focus: c, impact: 0.95, ctx };
}

function buildGkCross(d, F, hi, key) {
  const { p, ctx, U, V, team, ball } = F;
  const lu = U(hi), lv = V(hi);
  const tGk = timeToReach(p, hi, 0.25);
  const tBall = hi.t;
  const reachable = tGk < tBall + 0.12;
  const crowd = team.opponent.active.filter((o) => dist(o.pos, hi) < 4).length;
  const mates = team.outfield.filter((q) => dist(q.pos, hi) < 4).length;
  const pCatch = clamp(0.9 - crowd * 0.12 - Math.max(0, hi.z - 2.2) * 0.3 + (p.attrs.handling - 70) * 0.006 - (reachable ? 0 : 0.5), 0.05, 0.95);
  const table = { cover: { gkStay: 0.3 }, balance: {}, support: { gkClaim: 0.3 } };
  const options = [
    d.mkOption('gkClaim', { label: 'Sortir capter', desc: `Point de chute à ${m1(dist(p.pos, hi))}, ${crowd} adversaire(s) au duel${reachable ? '' : ' — vous risquez d’arriver trop tard'}. Captage estimé ${pct(d.read(pCatch, 31))}.`, risk: 1 - pCatch, duration: 2.5 }, table, ctx),
    d.mkOption('gkPunch', { label: 'Sortir aux poings', desc: `Plus sûr dans la foule${crowd >= 2 ? ' (ici, elle est dense)' : ''} : le ballon est repoussé mais reste en jeu.`, risk: clamp(0.3 + (reachable ? 0 : 0.4) - crowd * 0.03, 0.15, 0.8), duration: 2.5 }, table, ctx),
    d.mkOption('gkStay', { label: 'Rester dans son but', desc: `${mates ? `${mates} défenseur(s) au point de chute` : 'Aucun défenseur au point de chute'} : vous restez prêt pour la reprise.`, risk: mates ? 0.3 : 0.55, duration: 2.5 }, table, ctx),
  ];
  const def = !reachable || lu > 12 ? 'gkStay' : crowd >= 2 ? 'gkPunch' : 'gkClaim';
  return { type: 'GK_CROSS', key, title: 'Ballon aérien dans votre surface', text: `Le centre retombe ${lu < 6 ? 'dans les six mètres' : 'au point de penalty'}${Math.abs(lv - 34) > 6 ? ', côté ' + (lv < 34 ? 'gauche' : 'droit') : ''}.`, options, defaultId: def, focus: ball.flight?.intended || null, impact: 0.7, ctx };
}

function buildGkSweep(d, F, lo, runner, key) {
  const { p, ctx, team } = F;
  const tGk = timeToReach(p, lo, 0.25);
  const tAtt = timeToReach(runner, lo, 0.1);
  const def1 = team.outfield.slice().sort((a, b) => timeToReach(a, lo) - timeToReach(b, lo))[0];
  const tDef = def1 ? timeToReach(def1, lo) : 9;
  const table = { cover: { gkEdge: 0.5 }, balance: {}, support: { gkSweep: 0.3 } };
  const options = [
    d.mkOption('gkSweep', { label: 'Sortir de sa surface', desc: `Vous arrivez en ${tGk.toFixed(1)} s, ${short(runner)} en ${tAtt.toFixed(1)} s. Hors de la surface, pas de mains.`, risk: clamp(0.25 + (tGk - tAtt) * 0.4, 0.1, 0.9), duration: 3 }, table, ctx),
    d.mkOption('gkEdge', { label: 'Couvrir à l’entrée de la surface', desc: 'Réduire la distance sans s’engager : prêt pour le face-à-face.', risk: 0.35, duration: 3 }, table, ctx),
    d.mkOption('gkHold', { label: 'Rester dans son but', desc: def1 ? `${short(def1)} peut revenir (${tDef.toFixed(1)} s).` : 'Personne ne revient.', risk: tDef < tAtt + 0.3 ? 0.3 : 0.6, duration: 3 }, table, ctx),
  ];
  const def = tGk < tAtt - 0.25 ? 'gkSweep' : tDef < tAtt ? 'gkHold' : 'gkEdge';
  return { type: 'GK_SWEEP', key, title: 'Ballon dans le dos de la défense', text: `${runner.name} file vers la passe en profondeur.`, options, defaultId: def, focus: runner, impact: 0.75, ctx };
}

// ------------------------------------------------------------ défenseur central

const CB = {
  detect(d) {
    const F = frame(d);
    const { m, p, team, U, V, ball, c, now, pu } = F;
    if (p.stunUntil > now) return null;
    const tr = transitionCheck(d, F, 14);
    if (tr) return tr;
    const mySideWide = (v) => (p.slot.side === 'R' ? v > 50 : v < 18);
    if (c && c.team !== team && !ball.inHands) {
      const cu = U(c.pos), cv = V(c.pos);
      const dd = dist(p.pos, c.pos);
      let k = keyOf('cbd', c);
      if (cu < 42 && Math.abs(cv - 34) < 17 && dd > 2 && dd < 9 && pu < cu + 1 && !d.seenKeys.has(k)) return buildCbDuel(d, F, c, k);
      k = keyOf('cbb', c);
      if (cu < 32 && Math.abs(cv - 34) > 16 && pu < 22 && !d.seenKeys.has(k)) return buildCbBox(d, F, c, k);
      k = keyOf('cbc', c);
      if (cu < 50 && cu > 14 && mySideWide(cv) && !d.seenKeys.has(k)) {
        const fb = team.active.find((q) => q.slot.role === 'FB' && q.slot.side === p.slot.side);
        const beaten = !fb || U(fb.pos) > cu + 1 || dist(fb.pos, c.pos) > 9;
        if (beaten) return buildCbCover(d, F, c, fb, k);
      }
      k = keyOf('cbl', c);
      if (cu > 44 && cu < 66 && Math.abs(cv - 34) < 24 && !d.seenKeys.has(k) && now - (c.ballSince ?? now) > 0.4) {
        const press = pressureAt(c.pos, team.active);
        const backward = Math.cos(c.facing) * team.dir > 0.3;
        if (press > 0.45 || backward) return buildCbLine(d, F, c, press, backward, k);
      }
      return null;
    }
    const f = ball.flight;
    if (!c && f && f.team !== team && f.intended && !f.intended.isGK && f.kind === 'pass') {
      const r = f.intended;
      const ru = U(r.pos), rv = V(r.pos);
      const k = 'cbs' + r.id + ':' + f.t0.toFixed(2);
      if (ru > team.tac.lineU + 2 && ru < team.tac.lineU + 18 && Math.abs(rv - 34) < 20 && dist(r.pos, p.pos) < 13 && !d.seenKeys.has(k)) return buildCbStep(d, F, r, k);
    }
    return null;
  },
  anticipate(d, A) {
    const F = frame(d);
    const { team, U, V, c, p } = F;
    if (c && c.team !== team) {
      const cu = U(c.pos), cv = V(c.pos);
      const dd = dist(p.pos, c.pos);
      if (cu < 55 && dd < 22 && A.ready('CB_DUEL', 'CB_BOX', 'CB_COVER')) A.offer(clamp((22 - dd) / 12, 0, 1) * clamp((55 - cu) / 10, 0, 1) * A.stake(d.defImpact(c, 0.3)), 'CB_DUEL', [p, c]);
    }
  },
  onBallPicks(d, opts, inst) {
    const F = frame(d);
    const { U, V, pu, pv, p } = F;
    const passes = opts.filter((o) => o.type === 'pass');
    const pick = [];
    const add = (o, label) => { if (o && !pick.some((x) => x.o === o)) pick.push({ o, label }); };
    const safe = passes.slice().sort((a, b) => b.pSuccess - a.pSuccess || b.value - a.value)[0];
    if (safe) add(safe, `Relance sûre vers ${safe.target.name}`);
    const vert = passes.filter((o) => o.kind === 'ground' && U(o.point) - pu > 14 && o.target.slot.line !== 'D').sort((a, b) => b.value - a.value)[0];
    if (vert) add(vert, `Casser une ligne vers ${vert.target.name}`);
    const sw = passes.filter((o) => o.kind === 'lofted' && Math.abs(V(o.point) - pv) > 26).sort((a, b) => b.value - a.value)[0];
    if (sw) add(sw, `Renverser vers ${sw.target.name}`);
    const carry = opts.filter((o) => o.type === 'dribble' && U(o.point) > pu + 2 && o.pSuccess > 0.65).sort((a, b) => b.value - a.value)[0];
    if (carry) add(carry, 'Conduire et avancer');
    const cl = opts.find((o) => o.type === 'clear');
    if (cl && pressureAt(p.pos, p.team.opponent.active) > 0.4) add(cl, 'Dégager');
    if (inst) add(inst);
    return pick;
  },
};

function buildCbDuel(d, F, c, key) {
  const { p, ctx, team, V } = F;
  const fresh = c.controlUntil > F.now;
  const pWin = clamp(0.56 + (p.attrs.tackling - c.attrs.dribbling) * 0.006 + (fresh ? 0.16 : 0) - (ctx.tired ? 0.05 : 0), 0.15, 0.9);
  const partner = team.active.find((q) => q.slot.role === 'CB' && q !== p);
  const covered = partner && uOf(team.dir, partner.pos.x) < uOf(team.dir, c.pos.x) && dist(partner.pos, c.pos) < 14;
  const table = { cover: { jockey: 1, lunge: -1 }, balance: { jockey: 0.5 }, support: { lunge: 0.3 } };
  const options = [
    d.mkOption('lunge', { label: 'Tacler', desc: `Gagner le ballon tout de suite. Réussite estimée ${pct(d.read(pWin * 0.92, 41))}. Raté, il est seul face au gardien${covered ? ' (sauf couverture de ' + short(partner) + ')' : ''}.`, risk: 1 - pWin * 0.92 + (covered ? -0.1 : 0.1), duration: 2.5 }, table, ctx),
    d.mkOption('jockey', { label: 'Temporiser côté but', desc: `Reculer face à lui, rester entre lui et le but${c.attrs.pace > p.attrs.pace + 6 ? ' : il est plus rapide, ne vous faites pas prendre de vitesse' : ''}.`, risk: 0.35, duration: 3.5 }, table, ctx),
    d.mkOption('shepherd', { label: 'L’orienter vers l’extérieur', desc: 'Fermer l’axe et le pousser vers le côté, loin du but.', risk: Math.abs(V(c.pos) - 34) > 8 ? 0.25 : 0.4, duration: 3.5 }, table, ctx),
  ];
  const def = fresh && p.attrs.tackling > 62 ? 'lunge' : p.attrs.positioning > 64 ? 'shepherd' : 'jockey';
  return { type: 'CB_DUEL', key, title: 'Duel dans l’axe', text: `${c.name} vous défie balle au pied.`, options, defaultId: def, focus: c, impact: d.defImpact(c, 0.38), ctx };
}

function buildCbBox(d, F, c, key) {
  const { p, ctx, team, U, V } = F;
  const cv = V(c.pos);
  const runners = team.opponent.active.filter((o) => !o.isGK && o !== c && U(o.pos) < 22 && Math.abs(V(o.pos) - 34) < 16);
  const target = runners.sort((a, b) => dist(a.pos, p.pos) - dist(b.pos, p.pos))[0] || dangerMan(F, c);
  const near = runners.filter((o) => Math.sign(V(o.pos) - 34) === Math.sign(cv - 34)).length;
  const table = { cover: { markTight: 0.5, zoneSix: 0.5 }, balance: {}, support: {} };
  const options = [];
  if (target) options.push(d.mkOption('markTight', { label: `Prendre ${short(target)}`, desc: `Le marquer côté but${target.attrs.heading > p.attrs.heading + 5 ? ' : il est meilleur que vous de la tête' : ''}.`, risk: target.attrs.heading > p.attrs.heading ? 0.45 : 0.3, duration: 3 }, table, ctx, target));
  options.push(d.mkOption('zoneNear', { label: 'Défendre le premier poteau', desc: `${near} attaquant(s) côté centreur : couper le centre au premier poteau.`, risk: near ? 0.35 : 0.3, duration: 3 }, table, ctx));
  options.push(d.mkOption('zoneSix', { label: 'Protéger les six mètres', desc: `${runners.length} adversaire(s) dans la surface : tenir la zone devant le but.`, risk: runners.length > 2 ? 0.45 : 0.3, duration: 3 }, table, ctx));
  const def = target && dist(target.pos, p.pos) < 8 ? 'markTight' : near ? 'zoneNear' : 'zoneSix';
  return { type: 'CB_BOX', key, title: 'Centre en préparation', text: `${c.name} va centrer depuis le côté ${cv < 34 ? 'gauche' : 'droit'}.`, options, defaultId: options.some((o) => o.id === def) ? def : options[0].id, focus: c, impact: 0.4 + d.defImpact(c) * 0.7, ctx };
}

function buildCbCover(d, F, c, fb, key) {
  const { p, ctx, team } = F;
  const st = team.opponent.active.filter((o) => o.slot.role === 'ST' || o.slot.role === 'AM').sort((a, b) => dist(a.pos, p.pos) - dist(b.pos, p.pos))[0];
  const table = { cover: { coverFB: 0.5, holdCentre: 0.5 }, balance: {}, support: {} };
  const options = [
    d.mkOption('coverFB', { label: fb ? `Couvrir ${short(fb)}` : 'Sortir sur le côté', desc: `Glisser vers ${short(c)} pour fermer la route du but${st ? ` ; ${short(st)} reste libre dans l’axe` : ''}.`, risk: st && dist(st.pos, p.pos) < 10 ? 0.45 : 0.3, duration: 3.5 }, table, ctx),
  ];
  if (st) options.push(d.mkOption('holdCentre', { label: `Rester avec ${short(st)}`, desc: `Garder l’axe ; ${short(c)} peut entrer dans la surface sans opposition.`, risk: 0.4, duration: 3.5 }, table, ctx, st));
  options.push(d.mkOption('dropOff', { label: 'Reculer côté but', desc: `Freiner ${short(c)} à distance, en attendant le repli.`, risk: 0.35, duration: 3.5 }, table, ctx, c));
  const def = st && dist(st.pos, p.pos) < 7 ? 'holdCentre' : 'coverFB';
  return { type: 'CB_COVER', key, title: 'Votre latéral est passé', text: `${c.name} déborde de votre côté.`, options, defaultId: options.some((o) => o.id === def) ? def : options[0].id, focus: c, impact: d.defImpact(c, 0.3), ctx };
}

function buildCbLine(d, F, c, press, backward, key) {
  const { p, ctx, team, U } = F;
  const others = team.active.filter((q) => q.slot.line === 'D' && q !== p).map((q) => U(q.pos));
  const spread = others.length ? Math.max(...others) - Math.min(...others) : 0;
  const quick = team.opponent.active.filter((o) => (o.slot.line === 'F') && o.attrs.pace > p.attrs.pace + 4).length;
  const table = { cover: { dropLine: 0.5, stepUp: -0.5 }, balance: {}, support: { stepUp: 0.5 } };
  const options = [
    d.mkOption('stepUp', { label: 'Faire monter la ligne', desc: `${backward ? `${short(c)} est orienté vers son but` : `${short(c)} est pressé`} : resserrer le bloc et laisser leurs attaquants hors-jeu${spread > 4 ? ' — la ligne n’est pas alignée' : ''}.`, risk: spread > 4 ? 0.55 : 0.35, duration: 3.5 }, table, ctx),
    d.mkOption('holdline', { label: 'Tenir la hauteur', desc: 'Ne pas bouger : rester aligné avec les autres défenseurs.', risk: 0.3, duration: 3 }, table, ctx),
    d.mkOption('dropLine', { label: 'Faire reculer la ligne', desc: `Protéger la profondeur${quick ? ` : ${quick} attaquant(s) plus rapide(s) que vous` : ''} ; l’espace devant la défense s’agrandit.`, risk: 0.3, duration: 3.5 }, table, ctx),
  ];
  const def = backward && press > 0.4 && spread < 4 ? 'stepUp' : quick ? 'dropLine' : 'holdline';
  return { type: 'CB_LINE', key, title: 'Lire le jeu : la hauteur de la ligne', text: `${c.name} a le ballon au milieu${press > 0.45 ? ', sous pression' : ''}.`, options, defaultId: def, focus: c, impact: 0.3 + (press > 0.6 ? 0.15 : 0) + (ctx.late && Math.abs(ctx.diff) <= 1 ? 0.15 : 0), ctx };
}

function buildCbStep(d, F, r, key) {
  const { p, ctx, team, U, m } = F;
  const tr = m.traj;
  const tArr = tr && tr.length ? tr[tr.length - 1].t : 1;
  const tMe = timeToReach(p, r.pos, 0.2);
  const partner = team.active.find((q) => q.slot.role === 'CB' && q !== p) || team.active.find((q) => q.slot.line === 'M' && q.slot.role === 'DM');
  const table = { cover: { dropOff: 0.5, stepOut: -0.5 }, balance: {}, support: { stepOut: 0.3 } };
  const backToGoal = U(r.pos) > U(p.pos);
  const options = [
    d.mkOption('stepOut', { label: `Sortir sur ${short(r)}`, desc: `Le prendre à la réception (vous : ${tMe.toFixed(1)} s, ballon : ${tArr.toFixed(1)} s)${partner ? `, ${short(partner)} couvre` : ', personne ne couvre derrière'}.`, risk: clamp(0.35 + (tMe - tArr) * 0.3 + (partner ? 0 : 0.15), 0.15, 0.85), duration: 2.5 }, table, ctx, r),
    d.mkOption('dropOff', { label: 'Rester côté but', desc: `Le laisser contrôler${backToGoal ? ' dos au but' : ''} et l’empêcher de se retourner.`, risk: 0.3, duration: 3 }, table, ctx, r),
    d.mkOption('markTight', { label: 'Le marquer à la culotte', desc: 'Coller sans se jeter : gêner le contrôle.', risk: 0.35, duration: 3 }, table, ctx, r),
  ];
  const def = tMe < tArr && p.attrs.aggression > 58 ? 'stepOut' : 'dropOff';
  return { type: 'CB_STEP', key, title: 'Un attaquant décroche', text: `${r.name} vient chercher le ballon entre les lignes.`, options, defaultId: def, focus: r, impact: d.defImpact(r, 0.3) + 0.12, ctx };
}

// ------------------------------------------------------------ milieux

function midDefense(d, F, { screenOK = true } = {}) {
  const { p, team, U, V, c, now, pu } = F;
  const cu = U(c.pos), cv = V(c.pos);
  const dd = dist(p.pos, c.pos);
  if (screenOK) {
    const between = team.opponent.active.filter((o) => o !== c && !o.isGK && U(o.pos) > team.tac.lineU - 1 && U(o.pos) < team.tac.lineU + 18 && Math.abs(V(o.pos) - 34) < 18)
      .sort((a, b) => U(a.pos) - U(b.pos))[0];
    const k = keyOf('mds', c);
    if (cu > 34 && cu < 70 && Math.abs(cv - 34) < 22 && dd < 20 && between && pu < cu + 2 && !d.seenKeys.has(k)) return buildMidScreen(d, F, c, between, k);
  }
  const k = keyOf('mdp', c);
  if (cu > 32 && cu < 78 && dd > 3.5 && dd < 15 && now - (c.ballSince ?? now) < 0.8 && !d.seenKeys.has(k)) {
    const facingBack = Math.cos(c.facing) * F.dir > 0.2; // porteur orienté vers son propre but
    if (facingBack || c.controlUntil > now) return buildMidPress(d, F, c, facingBack, k);
  }
  return null;
}

function buildMidScreen(d, F, c, between, key) {
  const { p, ctx } = F;
  const dd = dist(p.pos, c.pos);
  const table = { cover: { screen: 1, counterpress: -0.5 }, balance: { screen: 0.3 }, support: { counterpress: 0.5 } };
  const options = [
    d.mkOption('counterpress', { label: `Sortir sur ${short(c)}`, desc: `Presser à ${m1(dd)} pour l’empêcher de jouer vers l’avant ; l’espace derrière vous s’ouvre.`, risk: clamp(0.3 + dd * 0.02, 0.3, 0.7), duration: 3 }, table, ctx),
    d.mkOption('screen', { label: 'Protéger devant la défense', desc: 'Rester sur l’axe ballon-but : fermer la passe qui casse la ligne.', risk: 0.25, duration: 3.5 }, table, ctx),
    d.mkOption('cutlane', { label: `Couper la passe vers ${short(between)}`, desc: `${short(between)} se faufile entre les lignes : l’intercepter avant qu’il ne se retourne.`, risk: 0.35, duration: 3 }, table, ctx, between),
  ];
  const def = dd < 6 && p.attrs.workRate > 62 ? 'counterpress' : p.attrs.positioning > 66 ? 'cutlane' : 'screen';
  return { type: 'MID_SCREEN', key, title: 'Protéger l’axe', text: `${c.name} cherche ${between.name} entre les lignes.`, options, defaultId: def, focus: c, impact: 0.3 + d.defImpact(c) * 0.7, ctx };
}

function buildMidPress(d, F, c, facingBack, key) {
  const { p, ctx } = F;
  const opp = F.team.opponent.active.filter((o) => o !== c && !o.isGK).sort((a, b) => dist(a.pos, c.pos) - dist(b.pos, c.pos))[0];
  const table = { cover: { counterpress: -0.5, holdShape: 0.5 }, balance: {}, support: { counterpress: 0.5 } };
  const options = [
    d.mkOption('counterpress', { label: 'Presser fort', desc: `${short(c)} ${facingBack ? 'est dos au jeu' : 'contrôle encore'} : sauter sur lui${ctx.tired ? ' (vous êtes émoussé)' : ''}.`, risk: ctx.tired ? 0.6 : 0.42, duration: 3 }, table, ctx),
    d.mkOption('pressCurve', { label: 'Presser en fermant la passe', desc: opp ? `Approcher par le côté de ${short(opp)} : le forcer à jouer ailleurs.` : 'Approcher en fermant la passe la plus simple.', risk: 0.38, duration: 3 }, table, ctx),
    d.mkOption('holdShape', { label: 'Tenir sa position', desc: 'Ne pas se faire attirer : le bloc reste compact.', risk: 0.2, duration: 3 }, table, ctx),
  ];
  const def = p.attrs.workRate > 66 && !ctx.tired ? 'counterpress' : p.attrs.decisions > 66 ? 'pressCurve' : 'holdShape';
  return { type: 'MID_PRESS', key, title: 'Déclencher le pressing ?', text: `${c.name} reçoit ${facingBack ? 'dos au jeu' : 'sous pression'} au milieu.`, options, defaultId: def, focus: c, impact: 0.25 + d.defImpact(c) * 0.5, ctx };
}

function buildMidDrop(d, F, c, key) {
  const { p, ctx, team, U } = F;
  const pressers = team.opponent.active.filter((o) => !o.isGK && dist(o.pos, c.pos) < 18).length;
  const table = { cover: { dropIn: 0.5 }, balance: {}, support: { holdShape: 0.3 } };
  const options = [
    d.mkOption('dropIn', { label: 'Descendre entre les centraux', desc: `${pressers} adversaire(s) pressent la relance : former une ligne à trois pour sortir proprement.`, risk: 0.25, duration: 4 }, table, ctx),
    d.mkOption('showFor', { label: `Se montrer pour ${short(c)}`, desc: 'Chercher l’angle de passe libre le plus proche, face au jeu.', risk: 0.3, duration: 3.5 }, table, ctx),
    d.mkOption('holdShape', { label: 'Rester haut', desc: 'Fixer leurs milieux : la passe longue ou la passe qui casse la ligne s’ouvre derrière eux.', risk: 0.35, duration: 3.5 }, table, ctx),
  ];
  const def = pressers >= 3 ? 'dropIn' : p.attrs.vision > 66 ? 'holdShape' : 'showFor';
  return { type: 'MID_DROP', key, title: 'Sortie de balle sous pression', text: `${c.name} relance, l’adversaire presse haut.`, options, defaultId: def, focus: c, impact: 0.3 + pressers * 0.06 + (U(c.pos) < 12 ? 0.1 : 0), ctx };
}

function buildMidSupport(d, F, c, key) {
  const { p, ctx } = F;
  const press = pressureAt(c.pos, F.team.opponent.active);
  const table = { cover: { showFor: 0.5 }, balance: {}, support: { runBeyond: 0.5 } };
  const options = [
    d.mkOption('showFor', { label: 'Offrir un angle', desc: `${short(c)} est pressé : lui donner une solution courte, ligne de passe dégagée.`, risk: 0.2, duration: 3 }, table, ctx),
    d.mkOption('runBeyond', { label: 'Appel dans le dos', desc: 'Attaquer l’espace derrière le milieu adverse : solution plus difficile, mais qui fait avancer.', risk: 0.5, duration: 3.5 }, table, ctx),
    d.mkOption('holdShape', { label: 'Tenir sa position', desc: 'Garder l’équilibre en cas de perte.', risk: 0.15, duration: 3 }, table, ctx),
  ];
  const def = press > 0.6 ? 'showFor' : p.attrs.workRate > 70 ? 'runBeyond' : 'showFor';
  return { type: 'MID_SUPPORT', key, title: 'Aider le porteur', text: `${c.name} est sous pression.`, options, defaultId: def, focus: c, impact: 0.28 + press * 0.3, ctx };
}

function buildLateRun(d, F, c, key) {
  const { p, ctx, team, U } = F;
  const box = team.active.filter((q) => q !== c && q !== p && U(q.pos) > 88).length;
  const table = { cover: { holdShape: 0.5, lateRun: -0.5 }, balance: {}, support: { lateRun: 0.5 } };
  const options = [
    d.mkOption('lateRun', { label: 'Arriver lancé dans la surface', desc: `${box} partenaire(s) déjà dans la surface : arriver au dernier moment, à pleine vitesse${ctx.tired ? ' (l’effort va coûter)' : ''}.`, risk: 0.45, duration: 4 }, table, ctx),
    d.mkOption('edgeC', { label: 'Se placer en retrait', desc: 'Entrée de surface : centre en retrait ou second ballon.', risk: 0.3, duration: 4 }, table, ctx),
    d.mkOption('holdShape', { label: 'Rester en soutien', desc: 'Protéger le contre si le centre est repoussé.', risk: 0.15, duration: 4 }, table, ctx),
  ];
  const def = ctx.chase || (box < 2 && p.attrs.workRate > 64) ? 'lateRun' : 'edgeC';
  return { type: 'MID_LATE_RUN', key, title: 'Le centre se prépare', text: `${c.name} est en position de centrer.`, options, defaultId: def, focus: c, impact: 0.36 + (ctx.late && ctx.diff <= 0 ? 0.25 : 0) + (box < 2 ? 0.08 : 0), ctx };
}

function midAttack(d, F, { late = true, support = true, drop = false } = {}) {
  const { p, team, U, V, c, now, pu } = F;
  const cu = U(c.pos), cv = V(c.pos);
  const held = now - (c.ballSince ?? now);
  if (drop) {
    const k = keyOf('mdd', c);
    if ((c.isGK || c.slot.role === 'CB') && cu < 32 && pu < 55 && held > 0.3 && !d.seenKeys.has(k)) {
      const pressers = team.opponent.active.filter((o) => !o.isGK && dist(o.pos, c.pos) < 18).length;
      if (pressers >= 2) return buildMidDrop(d, F, c, k);
    }
  }
  if (late) {
    const k = keyOf('mlr', c);
    if (cu > 66 && Math.abs(cv - 34) > 13 && pu > 45 && pu < cu + 2 && pu < 86 && held > 0.3 && !d.seenKeys.has(k)) return buildLateRun(d, F, c, k);
  }
  if (support) {
    const k = keyOf('msu', c);
    if (cu > 24 && cu < 76 && dist(c.pos, p.pos) < 18 && held > 0.25 && pressureAt(c.pos, team.opponent.active) > 0.45 && !d.seenKeys.has(k)) return buildMidSupport(d, F, c, k);
  }
  return null;
}

function midOnBall(d, opts, inst) {
  const F = frame(d);
  const { U, V, pu, pv, p } = F;
  const passes = opts.filter((o) => o.type === 'pass');
  const pick = [];
  const add = (o, label) => { if (o && !pick.some((x) => x.o === o)) pick.push({ o, label }); };
  const keep = passes.filter((o) => U(o.point) <= pu + 3).sort((a, b) => b.pSuccess - a.pSuccess)[0];
  if (keep) add(keep, `Conserver avec ${keep.target.name}`);
  const thr = passes.filter((o) => o.kind === 'through' || (U(o.point) - pu > 15 && o.target.slot.line === 'F')).sort((a, b) => b.value - a.value)[0];
  if (thr) add(thr, thr.kind === 'through' ? `Passe en profondeur pour ${thr.target.name}` : `Trouver ${thr.target.name} entre les lignes`);
  const sw = passes.filter((o) => Math.abs(V(o.point) - pv) > 24 && o.pSuccess > 0.45).sort((a, b) => b.value - a.value)[0];
  if (sw) add(sw, `Renverser vers ${sw.target.name}`);
  const carry = opts.filter((o) => (o.type === 'dribble' && U(o.point) > pu + 2 && o.pSuccess > 0.6) || o.type === 'takeon').sort((a, b) => b.value - a.value)[0];
  if (carry) add(carry, carry.type === 'takeon' ? carry.label : 'Porter le ballon');
  const sh = opts.find((o) => o.type === 'shoot' && o.xg > 0.03);
  if (sh) add(sh, 'Frapper');
  if (inst) add(inst);
  return pick;
}

function attackOnBall(d, opts, inst) {
  const F = frame(d);
  const { U, V, pu, p } = F;
  const passes = opts.filter((o) => o.type === 'pass');
  const pick = [];
  const add = (o, label) => { if (o && !pick.some((x) => x.o === o)) pick.push({ o, label }); };
  const sh = opts.find((o) => o.type === 'shoot' && o.xg > 0.02);
  if (sh) add(sh, sh.xg > 0.2 ? 'Frapper' : 'Tenter sa chance');
  const tk = opts.filter((o) => o.type === 'takeon').sort((a, b) => b.value - a.value);
  for (const o of tk.slice(0, 2)) {
    const inward = Math.abs(V(o.point) - 34) < Math.abs(V(p.pos) - 34);
    add(o, inward ? `Rentrer dans l’axe face à ${short(o.defender)}` : `Déborder ${short(o.defender)} côté ligne`);
  }
  // Sans défenseur au contact : conduire (déborder ou repiquer) reste une vraie option de percussion.
  if (!tk.length) {
    const dr = opts.filter((o) => o.type === 'dribble' && o.pSuccess > 0.45).sort((a, b) => b.value - a.value)[0];
    if (dr) add(dr, dr.label === 'Déborder' ? 'Déborder balle au pied' : dr.label === 'Repiquer vers l’axe' ? 'Repiquer vers l’axe' : 'Conduire vers le but');
  }
  const cr = opts.filter((o) => o.type === 'cross').sort((a, b) => b.value - a.value)[0];
  if (cr) add(cr);
  const fin = passes.filter((o) => o.kind === 'through' || U(o.point) > 84).sort((a, b) => b.value - a.value)[0];
  if (fin) add(fin, `Dernière passe pour ${fin.target.name}`);
  const lay = passes.filter((o) => U(o.point) < pu && o.pSuccess > 0.7).sort((a, b) => b.value - a.value)[0];
  if (lay) add(lay, `Remiser pour ${lay.target.name}`);
  const hold = opts.find((o) => o.type === 'hold');
  if (hold && pressureAt(p.pos, p.team.opponent.active) > 0.4) add(hold, 'Protéger le ballon et attendre le soutien');
  if (inst) add(inst);
  return pick;
}

const DM = {
  detect(d) {
    const F = frame(d);
    const { team, c, ball, p, now } = F;
    if (p.stunUntil > now) return null;
    const tr = transitionCheck(d, F, 3);
    if (tr) return tr;
    if (!c || ball.inHands) return null;
    if (c.team !== team) return midDefense(d, F);
    if (c !== p) return midAttack(d, F, { late: false, support: true, drop: true });
    return null;
  },
  anticipate(d, A) { midAnticipate(d, A, ['MID_SCREEN', 'MID_PRESS', 'MID_DROP']); },
  onBallPicks: midOnBall,
};

const CM = {
  detect(d) {
    const F = frame(d);
    const { team, c, ball, p, now } = F;
    if (p.stunUntil > now) return null;
    const tr = transitionCheck(d, F, 3);
    if (tr) return tr;
    if (!c || ball.inHands) return null;
    if (c.team !== team) return midDefense(d, F, { screenOK: true });
    if (c !== p) return midAttack(d, F, { late: true, support: true });
    return null;
  },
  anticipate(d, A) { midAnticipate(d, A, ['MID_PRESS', 'MID_LATE_RUN', 'MID_SUPPORT']); },
  onBallPicks: midOnBall,
};

function midAnticipate(d, A, types) {
  const F = frame(d);
  const { team, c, p } = F;
  if (!c || !A.ready(...types)) return;
  const dd = dist(p.pos, c.pos);
  if (dd < 20) A.offer(clamp((20 - dd) / 12, 0, 1) * A.stake(0.45), types[0], [p, c]);
}

// ------------------------------------------------------------ milieu offensif

const AM = {
  detect(d) {
    const F = frame(d);
    const { team, c, ball, p, now, U, pu } = F;
    if (p.stunUntil > now) return null;
    const tr = transitionCheck(d, F, 3);
    if (tr) return tr;
    if (!c || ball.inHands) return null;
    if (c.team !== team) {
      const cu = U(c.pos), dd = dist(p.pos, c.pos);
      const k = keyOf('amp', c);
      if (cu > 55 && dd < 16 && dd > 3 && now - (c.ballSince ?? now) < 0.8 && !d.seenKeys.has(k)) return buildMidPress(d, F, c, Math.cos(c.facing) * F.dir > 0.2, k);
      return null;
    }
    if (c === p) return null;
    const cu = U(c.pos);
    const k = keyOf('amk', c);
    if (cu > 30 && cu < 66 && pu > cu + 4 && now - (c.ballSince ?? now) > 0.3 && pressureAt(c.pos, team.opponent.active) < 0.6 && !d.seenKeys.has(k)) return buildAmPocket(d, F, c, k);
    return midAttack(d, F, { late: true, support: false });
  },
  anticipate(d, A) { midAnticipate(d, A, ['AM_POCKET', 'MID_LATE_RUN', 'MID_PRESS']); },
  onBallPicks: attackOnBall,
};

function buildAmPocket(d, F, c, key) {
  const { p, ctx } = F;
  const L = oppLines(F.m, p);
  const gap = L.def - L.mid;
  const table = { cover: { comeShort: 0.5 }, balance: {}, support: { runBeyond: 0.5, pocket: 0.3 } };
  const options = [
    d.mkOption('pocket', { label: 'Se placer entre les lignes', desc: `${Math.round(gap)} m entre leurs milieux et leurs défenseurs : recevoir dans le dos du milieu, face au but.`, risk: gap > 12 ? 0.3 : 0.5, duration: 4 }, table, ctx),
    d.mkOption('comeShort', { label: `Venir au ballon pour ${short(c)}`, desc: 'Solution sûre, mais vous recevez loin du but et dos au jeu.', risk: 0.2, duration: 3 }, table, ctx),
    d.mkOption('runBeyond', { label: 'Attaquer la profondeur', desc: `Leur ligne est à ${Math.round(L.def)} m de notre but : partir dans le dos des centraux.`, risk: 0.5, duration: 3.5 }, table, ctx),
  ];
  const def = gap > 12 ? 'pocket' : p.attrs.pace > 74 ? 'runBeyond' : 'comeShort';
  return { type: 'AM_POCKET', key, title: 'Trouver l’espace', text: `${c.name} lève la tête au milieu.`, options, defaultId: def, focus: c, impact: 0.33 + threat(L.def - 4, 34) * 2 + (ctx.chase ? 0.2 : 0), ctx };
}

// ------------------------------------------------------------ ailier

const W = {
  detect(d) {
    const F = frame(d);
    const { team, c, ball, p, now, U, pu } = F;
    if (p.stunUntil > now) return null;
    const tr = transitionCheck(d, F, 6);
    if (tr) return tr;
    if (!c || ball.inHands) return null;
    const S = (q) => sv(p, q.y);
    if (c.team !== team) {
      const fb = oppFullBack(F.m, p);
      const cu = U(c.pos);
      if (fb && (c === fb || fb.runUntil > now || S(fb.pos) < 20) && cu < 75 && U(fb.pos) < pu + 4) {
        const k = 'wtr' + fb.id + ':' + (c.ballSince?.toFixed(1) ?? '');
        if (dist(fb.pos, p.pos) < 26 && (c === fb || dist(c.pos, fb.pos) < 24) && !d.seenKeys.has(k)) return buildWTrack(d, F, c, fb, k);
      }
      return null;
    }
    if (c === p) return null;
    const cu = U(c.pos);
    const held = now - (c.ballSince ?? now);
    let k = keyOf('wbx', c);
    if (cu > 70 && S(c.pos) > 46 && pu > 58 && held > 0.3 && !d.seenKeys.has(k)) return buildWBox(d, F, c, k);
    k = keyOf('wrn', c);
    if (cu > 28 && cu < 74 && S(p.pos) < 22 && pu > cu - 3 && held > 0.35 && !d.seenKeys.has(k)) return buildWRun(d, F, c, k);
    return null;
  },
  anticipate(d, A) {
    const F = frame(d);
    const { team, c, p } = F;
    if (!c) return;
    const dd = dist(p.pos, c.pos);
    if (c.team === team && dd < 30 && A.ready('W_RUN', 'W_BOX')) A.offer(clamp((30 - dd) / 14, 0, 1) * A.stake(0.42), 'W_RUN', [p, c]);
  },
  onBallPicks: attackOnBall,
};

function buildWRun(d, F, c, key) {
  const { p, ctx, team, U } = F;
  const fb = oppFullBack(F.m, p);
  const faster = fb ? p.attrs.pace - fb.attrs.pace : 0;
  const table = { cover: { comeShort: 0.5 }, balance: {}, support: { runBehind: 0.5 } };
  const options = [
    d.mkOption('runBehind', { label: fb ? `Appel dans le dos de ${short(fb)}` : 'Appel en profondeur', desc: `${faster > 4 ? 'Vous êtes plus rapide que lui' : faster < -4 ? 'Il est plus rapide que vous' : 'Duel de vitesse équilibré'} ; partez au bon moment, sinon hors-jeu.`, risk: clamp(0.45 - faster * 0.01, 0.25, 0.7), duration: 3.5 }, table, ctx),
    d.mkOption('comeShort', { label: 'Décrocher dans les pieds', desc: `Recevoir face à ${fb ? short(fb) : 'votre adversaire'} pour le provoquer en un contre un.`, risk: 0.25, duration: 3 }, table, ctx),
    d.mkOption('stayWide', { label: 'Rester collé à la ligne', desc: `Fixer ${fb ? short(fb) : 'le latéral'} : l’espace intérieur s’ouvre pour vos partenaires.`, risk: 0.2, duration: 3.5 }, table, ctx),
  ];
  const def = faster > 4 ? 'runBehind' : p.attrs.dribbling > 72 ? 'comeShort' : 'stayWide';
  return { type: 'W_RUN', key, title: 'Choisir son appel', text: `${c.name} a le ballon, ${fb ? fb.name + ' vous surveille' : 'votre couloir est libre'}.`, options, defaultId: def, focus: c, impact: 0.34 + (ctx.chase ? 0.2 : 0) + (faster > 6 ? 0.1 : 0), ctx };
}

function buildWTrack(d, F, c, fb, key) {
  const { p, ctx } = F;
  const table = { cover: { trackBack: 1, stayHigh: -1 }, balance: { trackBack: 0.3 }, support: { stayHigh: 0.5 } };
  const options = [
    d.mkOption('trackBack', { label: `Suivre ${short(fb)}`, desc: `Revenir défendre avec votre latéral${ctx.tired ? ' — vous êtes émoussé' : ''}.`, risk: 0.2, duration: 4.5 }, table, ctx, fb),
    d.mkOption('stayHigh', { label: 'Rester haut pour le contre', desc: `Pari offensif : ${short(fb)} sera libre, mais vous serez lancé si l’on récupère.`, risk: 0.55, duration: 4 }, table, ctx),
  ];
  if (c === fb) options.push(d.mkOption('pressCurve', { label: `Presser ${short(fb)}`, desc: 'Le presser en fermant la passe vers l’intérieur.', risk: 0.4, duration: 3 }, table, ctx));
  const def = ctx.protect || p.attrs.workRate > 66 ? 'trackBack' : 'stayHigh';
  return { type: 'W_TRACK', key, title: 'Défendre ou rester haut ?', text: `${fb.name} monte dans votre couloir.`, options, defaultId: def, focus: fb, impact: 0.28 + d.defImpact(fb) * 0.6 + (ctx.protect ? 0.15 : 0), ctx };
}

function buildWBox(d, F, c, key) {
  const { p, ctx } = F;
  const table = { cover: { edgeC: 0.5 }, balance: {}, support: { farPostRun: 0.5 } };
  const options = [
    d.mkOption('farPostRun', { label: 'Attaquer le second poteau', desc: `Le centre vient de la ${otherSideWord(p)} : couper au second poteau, dans le dos du latéral.`, risk: 0.45, duration: 4 }, table, ctx),
    d.mkOption('penSpot', { label: 'Se placer au point de penalty', desc: 'Au cœur de la surface, au milieu des centraux.', risk: 0.5, duration: 4 }, table, ctx),
    d.mkOption('edgeC', { label: 'Se placer en retrait', desc: 'Entrée de surface : centre en retrait ou second ballon.', risk: 0.3, duration: 4 }, table, ctx),
  ];
  const def = p.attrs.heading > 62 ? 'penSpot' : 'farPostRun';
  return { type: 'W_BOX', key, title: 'Centre de l’autre côté', text: `${c.name} va centrer depuis la ${otherSideWord(p)}.`, options, defaultId: def, focus: c, impact: 0.4 + (ctx.late && ctx.diff <= 0 ? 0.25 : 0), ctx };
}

// ------------------------------------------------------------ attaquant

const ST = {
  detect(d) {
    const F = frame(d);
    const { team, c, ball, p, now, U, V, pu } = F;
    if (p.stunUntil > now) return null;
    const tr = transitionCheck(d, F, 10);
    if (tr) return tr;
    if (!c || ball.inHands) return null;
    if (c.team !== team) {
      const cu = U(c.pos), dd = dist(p.pos, c.pos);
      const k = keyOf('stp', c);
      if (cu > 68 && dd < 24 && (c.isGK || c.slot.line === 'D') && now - (c.ballSince ?? now) > 0.2 && !d.seenKeys.has(k)) return buildStPress(d, F, c, k);
      return null;
    }
    if (c === p) return null;
    const cu = U(c.pos), cv = V(c.pos);
    const held = now - (c.ballSince ?? now);
    let k = keyOf('stc', c);
    if (cu > 68 && Math.abs(cv - 34) > 14 && pu > 74 && held > 0.3 && !d.seenKeys.has(k)) return buildStCross(d, F, c, k);
    k = keyOf('str', c);
    if (cu > 30 && cu < 76 && team.tac.offsideU - pu < 9 && held > 0.35 && pressureAt(c.pos, team.opponent.active) < 0.65 && !d.seenKeys.has(k)) return buildStRun(d, F, c, k);
    return null;
  },
  anticipate(d, A) {
    const F = frame(d);
    const { team, c, p } = F;
    if (!c) return;
    const dd = dist(p.pos, c.pos);
    if (dd < 32 && A.ready('ST_RUN', 'ST_CROSS', 'ST_PRESS')) A.offer(clamp((32 - dd) / 16, 0, 1) * A.stake(0.42), c.team === team ? 'ST_RUN' : 'ST_PRESS', [p, c]);
  },
  onBallPicks: attackOnBall,
};

function buildStRun(d, F, c, key) {
  const { p, ctx, team, U } = F;
  const cbs = team.opponent.active.filter((o) => o.slot.role === 'CB');
  const fastest = cbs.slice().sort((a, b) => b.attrs.pace - a.attrs.pace)[0];
  const edge = fastest ? p.attrs.pace - fastest.attrs.pace : 0;
  const L = oppLines(F.m, p);
  const room = PITCH.L - L.def;
  const table = { cover: { dropDeep: 0.5 }, balance: {}, support: { runBehind: 0.5 } };
  const options = [
    d.mkOption('runBehind', { label: 'Appel en profondeur', desc: `${Math.round(room)} m dans le dos de la défense${fastest ? `, ${short(fastest)} ${edge >= 0 ? 'moins rapide que vous' : 'plus rapide que vous'}` : ''}. Partir trop tôt = hors-jeu.`, risk: clamp(0.5 - edge * 0.01 - (room > 30 ? 0.08 : -0.08), 0.25, 0.75), duration: 3.5 }, table, ctx),
    d.mkOption('dropDeep', { label: 'Décrocher entre les lignes', desc: 'Venir offrir une solution : remiser, ou se retourner si le défenseur ne suit pas.', risk: 0.25, duration: 3 }, table, ctx),
    d.mkOption('pin', { label: 'Fixer les centraux', desc: 'Rester sur la dernière ligne : ils ne peuvent pas monter, l’espace devant eux est pour vos milieux.', risk: 0.2, duration: 3.5 }, table, ctx),
  ];
  const def = edge > 3 && room > 22 ? 'runBehind' : p.attrs.strength > 72 ? 'pin' : 'dropDeep';
  return { type: 'ST_RUN', key, title: 'Quel appel ?', text: `${c.name} lève la tête.`, options, defaultId: def, focus: c, impact: 0.34 + threat(Math.min(98, U(p.pos) + 8), 34) * 1.5 + (ctx.chase ? 0.2 : 0), ctx };
}

function buildStCross(d, F, c, key) {
  const { p, ctx, team, V } = F;
  const s = V(c.pos) < 34 ? -1 : 1;
  const nearCB = team.opponent.active.filter((o) => o.slot.role === 'CB' || o.isGK).filter((o) => Math.sign(V(o.pos) - 34) === s).length;
  const table = { cover: {}, balance: {}, support: {} };
  const options = [
    d.mkOption('nearPost', { label: 'Attaquer le premier poteau', desc: `Devancer le défenseur sur un centre tendu${nearCB ? ` (${nearCB} défenseur(s) de ce côté)` : ''}.`, risk: 0.45, duration: 3.5 }, table, ctx),
    d.mkOption('farPostRun', { label: 'Attaquer le second poteau', desc: 'Partir dans le dos du latéral opposé, sur un centre enveloppé.', risk: 0.45, duration: 3.5 }, table, ctx),
    d.mkOption('penSpot', { label: 'Se placer au point de penalty', desc: 'Attendre le centre en retrait ou le ballon repoussé.', risk: 0.35, duration: 3.5 }, table, ctx),
  ];
  const def = p.attrs.heading > 72 ? 'nearPost' : p.attrs.finishing > 74 ? 'penSpot' : 'farPostRun';
  return { type: 'ST_CROSS', key, title: 'Le centre arrive', text: `${c.name} est en position de centrer depuis la ${V(c.pos) < 34 ? 'gauche' : 'droite'}.`, options, defaultId: def, focus: c, impact: 0.45 + (ctx.late && ctx.diff <= 0 ? 0.25 : 0), ctx };
}

function buildStPress(d, F, c, key) {
  const { p, ctx } = F;
  const dd = dist(p.pos, c.pos);
  const table = { cover: { holdShape: 0.5 }, balance: {}, support: { counterpress: 0.3, pressCurve: 0.5 } };
  const options = [
    d.mkOption('pressCurve', { label: 'Presser en fermant la passe', desc: `Courir en courbe vers ${short(c)} : couper la relance courte et le pousser vers le jeu long.`, risk: 0.35, duration: 3 }, table, ctx),
    d.mkOption('counterpress', { label: `Fondre sur ${short(c)}`, desc: `Pression directe à ${m1(dd)}${c.isGK ? ' : le gardien a les mains' : ''} ; une passe simple vous élimine.`, risk: 0.5, duration: 3 }, table, ctx),
    d.mkOption('holdShape', { label: 'Rester dans le bloc', desc: 'Économiser vos forces, attendre leur relance au milieu.', risk: 0.2, duration: 3 }, table, ctx),
  ];
  const def = ctx.tired ? 'holdShape' : p.attrs.workRate > 66 ? 'pressCurve' : 'holdShape';
  return { type: 'ST_PRESS', key, title: 'Presser la relance ?', text: `${c.name} relance ${c.isGK ? 'au pied' : 'depuis sa surface'}.`, options, defaultId: def, focus: c, impact: 0.3 + (ctx.chase ? 0.25 : 0) + (dd < 12 ? 0.1 : 0), ctx };
}

/** Packs par famille (le latéral, FB, garde ses situations historiques). */
export const PACKS = { GK, CB, DM, CM, AM, W, ST };
