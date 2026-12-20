// Situations communes à plusieurs postes (V1.2).
//
// L'audit V1.2 a montré que certains postes ne rencontraient que quatre ou
// cinq types de situations (milieu offensif : appel entre les lignes, appel
// dans la surface, ballon perdu, ballon dans les pieds). Ces détecteurs
// ajoutent le jeu de réception (contrôle orienté, une touche, protection,
// frappe immédiate), le travail sans ballon (emmener son défenseur, repli,
// pressing qui ferme une ligne, anticipation d'une passe, duel aérien) et,
// pour le gardien, la frappe adverse à distance et la passe en retrait.
//
// Comme les autres situations, elles sont détectées dans le match réel et
// leurs options sont construites à partir du contexte (pression, espaces,
// partenaires démarqués, score, fatigue, consignes, qualités du joueur).
// Le choix devient une intention moteur ; l'issue est simulée.
import { PITCH } from '../core/constants.js';
import { uOf, vOf, toWorld } from '../core/frame.js';
import { clamp, dist, norm } from '../core/vec.js';
import { pressureAt, threat, groundPassSuccess, shotXg } from '../engine/analysis.js';
import { rollSpeedFor } from '../engine/physics.js';

const pct = (x) => `${Math.round(clamp(x, 0, 1) * 100)} %`;
const short = (p) => p.name.split(' ').slice(-1)[0];

export const V12_FAMILY = {
  RECEIVE: 'Ballon', GK_BACKPASS: 'Ballon', DECOY: 'Attaque', TRACK_RUNNER: 'Défense', PRESS_LANE: 'Défense',
  AERIAL_DUEL: 'Défense', READ_PASS: 'Défense', GK_SHOT_READY: 'Défense',
};

/** Familles concernées par chaque détecteur. */
const FOR = {
  RECEIVE: new Set(['CB', 'FB', 'DM', 'CM', 'AM', 'W', 'ST']),
  GK_BACKPASS: new Set(['GK']),
  DECOY: new Set(['AM', 'W', 'ST', 'CM']),
  TRACK_RUNNER: new Set(['AM', 'CM', 'W', 'ST', 'DM']),
  PRESS_LANE: new Set(['AM', 'ST', 'CM', 'W']),
  AERIAL_DUEL: new Set(['CB', 'DM', 'FB']),
  READ_PASS: new Set(['CB', 'DM', 'CM', 'FB']),
  GK_SHOT_READY: new Set(['GK']),
};

function frame(d) {
  const m = d.match, p = d.p, team = p.team, dir = team.dir;
  const U = (q) => uOf(dir, q.x), V = (q) => vOf(dir, q.y);
  return { m, p, team, dir, U, V, pu: U(p.pos), pv: V(p.pos), ball: m.ball, c: m.ball.owner, now: m.time, ctx: d.context() };
}

/** Point de réception estimé d'une passe destinée au joueur. */
function receptionPoint(m, p) {
  const tr = m.traj;
  if (!tr) return { pt: { ...p.pos }, t: 1 };
  let best = tr[tr.length - 1], bt = tr[tr.length - 1].t;
  for (const q of tr) {
    if (q.z > 2.2) continue;
    const dd = dist(p.pos, q);
    if (dd < 1.2 + q.t * 6) { best = q; bt = q.t; break; }
  }
  return { pt: { x: best.x, y: best.y, z: best.z }, t: bt };
}

/** Détecteurs génériques, essayés avant les situations propres au poste. */
export function detectV12(d) {
  const F = frame(d);
  const { p, ball, c, now, team } = F;
  if (p.stunUntil > now) return null;
  const fam = d.family;
  const f = ball.flight;
  // ------------------------------------------------ ballon qui arrive pour moi
  if (!c && f && f.team === team && f.intended === p && f.kind !== 'shot' && f.kind !== 'loose') {
    const key = 'rcv' + f.t0.toFixed(2);
    if (!d.seenKeys.has(key)) {
      const { pt, t } = receptionPoint(F.m, p);
      if (t > 0.45 && t < 2.2) {
        if (FOR.RECEIVE.has(fam)) return buildReceive(d, F, pt, t, key);
        if (FOR.GK_BACKPASS.has(fam) && F.U(pt) < 20) return buildGkBackpass(d, F, pt, t, key);
      }
    }
  }
  // ------------------------------------------------ ballon adverse en l'air vers notre zone
  if (!c && f && f.team !== team && f.kind !== 'shot' && f.kind !== 'loose') {
    const tr = F.m.traj;
    const land = tr && tr.find((q) => q.t > 0.4 && q.z < 2.8 && q.z > 1.3);
    const key = 'air' + f.t0.toFixed(2);
    if (FOR.AERIAL_DUEL.has(fam) && land && ball.vz > 2 && F.U(land) < 40 && dist(land, p.pos) < 11 && !d.seenKeys.has(key)) return buildAerial(d, F, land, f.intended, key);
    const r = f.intended;
    const k2 = 'rdp' + f.t0.toFixed(2);
    if (FOR.READ_PASS.has(fam) && r && !r.isGK && f.kind === 'pass' && F.U(r.pos) < 60 && dist(r.pos, p.pos) < 10 && dist(r.pos, p.pos) > 2.5 && !d.seenKeys.has(k2)) {
      const ahead = F.U(p.pos) < F.U(r.pos) + 2;
      if (ahead) return buildReadPass(d, F, r, k2);
    }
  }
  if (!c || ball.inHands) return null;
  // ------------------------------------------------ l'adversaire a le ballon
  if (c.team !== team) {
    const cu = F.U(c.pos), cv = F.V(c.pos);
    const dd = dist(p.pos, c.pos);
    // Gardien : frappe possible à distance.
    if (FOR.GK_SHOT_READY.has(fam)) {
      const k = 'gsr' + c.id + ':' + c.ballSince?.toFixed(2);
      if (cu > 15 && cu < 30 && Math.abs(cv - 34) < 16 && !d.seenKeys.has(k)) {
        const xg = shotXg(c, c.pos, c.team.dir, team.active);
        if (xg > 0.025) return buildGkShotReady(d, F, c, xg, k);
      }
    }
    // Contre adverse : je suis devant le ballon, il remonte le terrain.
    if (FOR.TRACK_RUNNER.has(fam)) {
      const k = 'trk' + c.id + ':' + c.ballSince?.toFixed(1);
      const goingDown = (c.vel.x * F.dir) < -3;
      if (goingDown && cu < 62 && cu > 22 && F.pu > cu + 3 && dd < 22 && !d.seenKeys.has(k)) {
        const behind = team.outfield.filter((q) => q !== p && F.U(q.pos) < cu - 1).length;
        if (behind <= 4) return buildTrackRunner(d, F, c, behind, k);
      }
    }
    // Relance adverse : presser en fermant une ligne de passe.
    if (FOR.PRESS_LANE.has(fam)) {
      const k = 'prl' + c.id + ':' + c.ballSince?.toFixed(2);
      if (cu > 62 && (c.slot.line === 'D' || c.slot.line === 'M') && dd < 20 && dd > 4 && now - (c.ballSince ?? now) > 0.3 && !d.seenKeys.has(k)) {
        const lane = c.team.active.filter((q) => q !== c && !q.isGK && dist(q.pos, c.pos) < 22 && dist(q.pos, p.pos) < 16).sort((a, b) => dist(a.pos, p.pos) - dist(b.pos, p.pos))[0];
        if (lane) return buildPressLane(d, F, c, lane, k);
      }
    }
    return null;
  }
  // ------------------------------------------------ partenaire porteur : créer de l'espace
  if (c !== p && FOR.DECOY.has(fam)) {
    const cu = F.U(c.pos);
    const k = 'dec' + c.id + ':' + c.ballSince?.toFixed(2);
    const held = now - (c.ballSince ?? now);
    if (cu > 50 && cu < 88 && held > 0.4 && F.pu > cu - 6 && dist(p.pos, c.pos) < 26 && !d.seenKeys.has(k)) {
      const marker = team.opponent.active.filter((o) => !o.isGK).sort((a, b) => dist(a.pos, p.pos) - dist(b.pos, p.pos))[0];
      const mate = team.active.filter((q) => q !== p && q !== c && !q.isGK && F.U(q.pos) > cu - 4).sort((a, b) => dist(a.pos, p.pos) - dist(b.pos, p.pos))[0];
      if (marker && mate && dist(marker.pos, p.pos) < 3.2 && dist(mate.pos, p.pos) < 18) return buildDecoy(d, F, c, marker, mate, k);
    }
  }
  return null;
}

// ------------------------------------------------------------ réception

function buildReceive(d, F, pt, tArr, key) {
  const { p, team, dir, U, V, m, ctx } = F;
  const opp = team.opponent.active;
  const press = pressureAt(pt, opp, 4.5);
  const closest = opp.slice().sort((a, b) => dist(a.pos, pt) - dist(b.pos, pt))[0];
  const dOpp = closest ? dist(closest.pos, pt) : 20;
  const ru = U(pt), rv = V(pt);
  const ft = p.attrs.firstTouch;
  const table = { cover: { rcvShield: 0.6, rcvTurn: -0.3 }, balance: { rcvSafe: 0.3 }, support: { rcvTurn: 0.5, rcvOne: 0.3 } };
  const options = [];
  const mk = (id, plan, extra, target = null, more = {}) => {
    const o = d.mkOption('receive', extra, table, ctx, target);
    return Object.assign(o, { id, plan, coach: d.coachFit(id, table, extra.tag || 'safe', ctx) }, more);
  };
  // Contrôle orienté vers l'avant (vers l'espace le plus libre).
  const fwd = { x: dir, y: 0 };
  let bestDir = null, bestSpace = -1;
  for (const a of [-0.6, -0.3, 0, 0.3, 0.6]) {
    const dv = norm({ x: fwd.x * Math.cos(a) - fwd.y * Math.sin(a), y: fwd.x * Math.sin(a) + fwd.y * Math.cos(a) });
    const probe = { x: pt.x + dv.x * 6, y: pt.y + dv.y * 6 };
    if (probe.y < 1 || probe.y > PITCH.W - 1) continue;
    let sp = 15;
    for (const o of opp) sp = Math.min(sp, dist(o.pos, probe));
    if (sp > bestSpace) { bestSpace = sp; bestDir = dv; }
  }
  const pTurn = clamp(0.92 - press * 0.35 - (1 - ft / 100) * 0.4 - (ctx.tired ? 0.05 : 0), 0.2, 0.95);
  if (bestDir && bestSpace > 3) {
    options.push(mk('rcvTurn', 'turn', {
      label: 'Contrôle orienté vers l’avant',
      desc: `Se retourner dès la prise de balle, ${Math.round(bestSpace)} m d’espace devant. Réussite estimée ${pct(d.read(pTurn, 3))}${press > 0.45 ? ' : vous êtes pressé' : ''}.`,
      risk: 1 - pTurn, tag: 'offensive', duration: 2.5,
    }, null, { dir: bestDir, preview: { arrows: [{ from: { ...pt }, to: { x: pt.x + bestDir.x * 9, y: pt.y + bestDir.y * 9 }, color: '#ffe27a', dash: [4, 4] }], rings: [{ at: { ...pt }, color: '#ffe27a' }] } }));
  }
  // Une touche : vers le partenaire le mieux placé (en avant) et la remise sûre.
  const mates = team.active.filter((q) => q !== p && !q.isGK).map((q) => {
    const dd = dist(pt, q.pos);
    const v0 = clamp(rollSpeedFor(dd, 3.5), 6, 24);
    const ok = dd > 5 && dd < 30 ? groundPassSuccess(pt, q.pos, v0, opp, q) : 0;
    return { q, dd, ok, gain: U(q.pos) - ru };
  }).filter((x) => x.ok > 0.4);
  const fwdMate = mates.filter((x) => x.gain > 6).sort((a, b) => b.ok * (1 + b.gain / 30) - a.ok * (1 + a.gain / 30))[0];
  const safeMate = mates.filter((x) => x !== fwdMate).sort((a, b) => b.ok - a.ok)[0];
  const oneOk = (x) => clamp(x.ok * (0.82 + ft * 0.0022), 0.1, 0.96);
  if (fwdMate) options.push(mk('rcvOne', 'oneTouch', {
    label: `Une touche vers ${short(fwdMate.q)}`,
    desc: `Jouer sans contrôle, avant que ${closest ? short(closest) : 'la défense'} ne ferme. Réussite estimée ${pct(d.read(oneOk(fwdMate), 5))}.`,
    risk: 1 - oneOk(fwdMate), tag: 'offensive', duration: 2.5,
  }, fwdMate.q, { preview: { arrows: [{ from: { ...pt }, to: { ...fwdMate.q.pos }, color: '#7cf0c5' }], rings: [{ at: { ...fwdMate.q.pos }, color: '#7cf0c5' }] } }));
  if (safeMate && (press > 0.35 || !fwdMate)) options.push(mk('rcvSafe', 'oneTouch', {
    label: `Remise en une touche à ${short(safeMate.q)}`,
    desc: `Jeu simple sous pression : ${short(safeMate.q)} est libre à ${Math.round(safeMate.dd)} m. Réussite estimée ${pct(d.read(oneOk(safeMate), 6))}.`,
    risk: 1 - oneOk(safeMate), tag: 'safe', duration: 2.5,
  }, safeMate.q, { preview: { arrows: [{ from: { ...pt }, to: { ...safeMate.q.pos }, color: '#9ad0ff' }], rings: [{ at: { ...safeMate.q.pos }, color: '#9ad0ff' }] } }));
  // Frappe immédiate (près du but).
  if (ru > 80 && Math.abs(rv - 34) < 16) {
    const xg = shotXg(p, pt, dir, opp, { volley: (pt.z || 0) > 0.45 });
    if (xg > 0.03) options.push(mk('rcvShot', 'shot', {
      label: (pt.z || 0) > 0.45 ? 'Reprise de volée' : 'Frappe du premier coup',
      desc: `Surprendre le gardien sans contrôle. Probabilité de but estimée ${pct(d.read(xg * 0.85, 8))}.`,
      risk: 0.6, tag: 'offensive', duration: 2,
    }, null, { preview: { arrows: [{ from: { ...pt }, to: toWorld(dir, { x: PITCH.L, y: 34 }), color: '#ff9b6b' }] } }));
  }
  // Contrôle protégé (toujours possible).
  options.push(mk('rcvShield', 'shield', {
    label: 'Contrôle protégé',
    desc: `Mettre le corps entre ${closest ? short(closest) : 'l’adversaire'} et le ballon, puis décider. Plus sûr, plus lent.`,
    risk: clamp(0.08 + press * 0.25 - (p.attrs.strength - 60) * 0.004, 0.05, 0.5), tag: 'safe', duration: 2.5,
  }, null, { preview: { rings: [{ at: { ...pt }, color: '#9ad0ff' }] } }));
  if (options.length < 2) return null;
  const def = press > 0.55 ? (safeMate ? 'rcvSafe' : 'rcvShield') : bestSpace > 6 && ft > 55 ? 'rcvTurn' : fwdMate ? 'rcvOne' : 'rcvShield';
  const impact = clamp(0.3 + press * 0.25 + threat(ru, rv) * 2.2 + (ctx.late && Math.abs(ctx.diff) <= 1 ? 0.12 : 0), 0, 1);
  return {
    type: 'RECEIVE', key, title: 'Le ballon arrive', text: `Passe pour vous${dOpp < 4 ? `, ${short(closest)} au contact` : dOpp < 8 ? `, ${short(closest)} arrive` : ', vous avez du temps'}. Quel premier contrôle ?`,
    options, defaultId: options.some((o) => o.id === def) ? def : options[0].id, focus: closest, impact, ctx, receivePoint: pt,
  };
}

function buildGkBackpass(d, F, pt, tArr, key) {
  const { p, team, ctx, dir } = F;
  const opp = team.opponent.active;
  const press = pressureAt(pt, opp, 9);
  const chaser = opp.slice().sort((a, b) => dist(a.pos, pt) - dist(b.pos, pt))[0];
  const table = { cover: { gbClear: 0.5 }, balance: {}, support: { gbPlay: 0.5 } };
  const mk = (id, plan, extra, target = null, more = {}) => Object.assign(d.mkOption('receive', extra, table, ctx, target), { id, plan, coach: d.coachFit(id, table, extra.tag || 'safe', ctx) }, more);
  const options = [
    mk('gbClear', 'clear', { label: 'Dégager en une touche', desc: `${chaser ? short(chaser) + ' arrive' : 'Pressing adverse'} : envoyer loin, sans risque de contrôle manqué.`, risk: 0.12, tag: 'safe', duration: 2 }, null,
      { preview: { arrows: [{ from: { ...pt }, to: toWorld(dir, { x: 55, y: 34 }), color: '#9ad0ff' }] } }),
    mk('gbControl', 'shield', { label: 'Contrôler et relancer', desc: `Garder le ballon pour une relance construite. Risqué si ${chaser ? short(chaser) : 'l’attaquant'} est déjà là.`, risk: clamp(0.15 + press * 0.5 - (p.attrs.firstTouch - 50) * 0.004, 0.08, 0.7), tag: 'risky', duration: 2.5 }, null,
      { preview: { rings: [{ at: { ...pt }, color: '#ffe27a' }] } }),
  ];
  const mate = team.active.filter((q) => q !== p && q.slot.line === 'D' && dist(q.pos, pt) > 8).sort((a, b) => pressureAt(a.pos, opp) - pressureAt(b.pos, opp))[0];
  if (mate) options.push(mk('gbPlay', 'oneTouch', { label: `Une touche vers ${short(mate)}`, desc: `Ressortir au sol tout de suite, ${short(mate)} est le moins pressé.`, risk: clamp(0.2 + pressureAt(mate.pos, opp) * 0.5, 0.1, 0.8), tag: 'offensive', duration: 2 }, mate,
    { preview: { arrows: [{ from: { ...pt }, to: { ...mate.pos }, color: '#7cf0c5' }] } }));
  return { type: 'GK_BACKPASS', key, title: 'Passe en retrait', text: `Votre défenseur vous remet le ballon${press > 0.3 ? ', l’attaquant presse' : ''}.`, options, defaultId: press > 0.4 ? 'gbClear' : 'gbControl', focus: chaser, impact: 0.3 + press * 0.5, ctx };
}

// ------------------------------------------------------------ sans ballon

function buildDecoy(d, F, c, marker, mate, key) {
  const { p, ctx, U, team } = F;
  const L = U(c.pos);
  const table = { cover: { holdShape: 0.4 }, balance: {}, support: { decoy: 0.5, runBeyond: 0.4 } };
  const options = [
    d.mkOption('decoy', { label: `Emmener ${short(marker)}`, desc: `Courir loin du porteur : ${short(marker)} vous suit et ${short(mate)} se retrouve libre.`, risk: 0.2, duration: 3.5 }, table, ctx, marker),
    d.mkOption('comeShort', { label: `Venir au ballon pour ${short(c)}`, desc: `Offrir une solution courte malgré ${short(marker)} dans votre dos.`, risk: 0.35, duration: 3 }, table, ctx),
  ];
  if (team.tac.offsideU - F.pu < 14 && !ctx.tired) options.push(d.mkOption('runBeyond', { label: 'Appel dans le dos', desc: `Partir dans la profondeur, ${short(marker)} doit choisir.`, risk: 0.45, duration: 3.5 }, table, ctx));
  const def = p.attrs.anticipation > 62 ? 'decoy' : 'comeShort';
  return { type: 'DECOY', key, title: 'Créer de l’espace', text: `${short(c)} a le ballon, ${short(marker)} vous colle ; ${short(mate)} attend une ouverture.`, options, defaultId: def, focus: marker, impact: 0.3 + threat(Math.min(98, L + 10), 34) * 2 + (ctx.chase ? 0.15 : 0), ctx };
}

function buildTrackRunner(d, F, c, behind, key) {
  const { p, ctx } = F;
  const dd = dist(p.pos, c.pos);
  const table = { cover: { recover: 1, stayHigh: -0.6 }, balance: { recover: 0.4 }, support: { stayHigh: 0.3 } };
  const options = [
    d.mkOption('recover', { label: 'Repli défensif', desc: `Sprinter vers notre but pour fermer l’axe : ${behind} partenaire(s) seulement derrière le ballon${ctx.tired ? ' — vos jambes sont lourdes' : ''}.`, risk: ctx.tired ? 0.4 : 0.2, duration: 4.5 }, table, ctx),
    d.mkOption('stayHigh', { label: 'Rester haut pour le contre', desc: 'Garder une solution devant pour la récupération. L’équipe défend à dix.', risk: 0.45, duration: 4 }, table, ctx),
  ];
  if (dd < 6) options.push(d.mkOption('tacticalFoul', { label: 'Faute tactique', desc: `Casser le contre de ${short(c)}${ctx.booked ? ' : vous êtes déjà averti' : ' : carton probable'}.`, risk: ctx.booked ? 0.9 : 0.5, duration: 2, tag: 'risky' }, table, ctx));
  for (const o of options) o.coach = d.coachFit(o.id, table, o.tag, ctx);
  const def = ctx.protect || behind <= 2 || p.attrs.workRate > 65 ? 'recover' : 'stayHigh';
  return { type: 'TRACK_RUNNER', key, title: 'Contre adverse', text: `${c.name} remonte le terrain balle au pied.`, options, defaultId: def, focus: c, impact: 0.3 + d.defImpact(c) * 0.6 + (behind <= 2 ? 0.15 : 0), ctx };
}

function buildPressLane(d, F, c, lane, key) {
  const { p, ctx } = F;
  const table = { cover: { holdShape: 0.6, counterpress: -0.6 }, balance: { pressCurve: 0.4 }, support: { pressCurve: 0.5, counterpress: 0.3 } };
  const options = [
    d.mkOption('pressCurve', { label: `Presser en coupant ${short(lane)}`, desc: `Course courbée : ${short(c)} ne peut plus jouer vers ${short(lane)}.`, risk: 0.3, duration: 3.5 }, table, ctx),
    d.mkOption('counterpress', { label: `Sauter sur ${short(c)}`, desc: `Presser droit, au risque de laisser ${short(lane)} libre${ctx.tired ? ' — vous êtes émoussé' : ''}.`, risk: ctx.tired ? 0.6 : 0.45, duration: 3 }, table, ctx),
    d.mkOption('cutlane', { label: `Marquer ${short(lane)}`, desc: 'Fermer la ligne de passe en restant sur le relais.', risk: 0.25, duration: 3.5 }, table, ctx, lane),
    d.mkOption('holdShape', { label: 'Rester en bloc', desc: 'Ne pas sortir : l’équipe garde sa forme.', risk: 0.15, duration: 3 }, table, ctx),
  ];
  const def = ctx.tired ? 'holdShape' : p.attrs.anticipation > 64 ? 'pressCurve' : p.attrs.workRate > 66 ? 'counterpress' : 'cutlane';
  return { type: 'PRESS_LANE', key, title: 'Fermer les lignes', text: `${c.name} relance ; ${lane.name} se propose près de vous.`, options, defaultId: def, focus: c, impact: 0.28 + (ctx.chase ? 0.25 : 0) + (dist(p.pos, c.pos) < 10 ? 0.1 : 0), ctx };
}

function buildAerial(d, F, land, target, key) {
  const { p, ctx } = F;
  const rival = target && !target.isGK ? target : F.team.opponent.active.filter((o) => !o.isGK).sort((a, b) => dist(a.pos, land) - dist(b.pos, land))[0];
  const myAir = p.attrs.heading * 0.45 + p.attrs.jumping * 0.35 + p.attrs.strength * 0.2;
  const hisAir = rival ? rival.attrs.heading * 0.45 + rival.attrs.jumping * 0.35 + rival.attrs.strength * 0.2 : 60;
  const pWin = clamp(0.5 + (myAir - hisAir) * 0.012, 0.15, 0.85);
  const table = { cover: { dropOff: 0.6 }, balance: {}, support: { intercept: 0.3 } };
  const options = [
    d.mkOption('intercept', { label: 'Attaquer le ballon', desc: `Sauter le premier au point de chute. Duel aérien estimé ${pct(d.read(pWin, 4))}${rival ? ` contre ${short(rival)}` : ''}.`, risk: 1 - pWin, duration: 2.5 }, table, ctx, rival),
    d.mkOption('dropOff', { label: 'Couvrir derrière', desc: 'Laisser le duel au partenaire, se placer pour la seconde balle.', risk: 0.3, duration: 3 }, table, ctx),
  ];
  if (rival) options.push(d.mkOption('markTight', { label: `Gêner ${short(rival)}`, desc: 'Coller l’attaquant pour l’empêcher de sauter librement.', risk: 0.3, duration: 3 }, table, ctx, rival));
  const def = pWin > 0.55 ? 'intercept' : rival ? 'markTight' : 'dropOff';
  return { type: 'AERIAL_DUEL', key, title: 'Ballon aérien', text: `Un long ballon retombe dans votre zone${rival ? `, ${short(rival)} attaque le ballon` : ''}.`, options, defaultId: def, focus: rival, impact: 0.3 + clamp((40 - F.U(land)) / 40, 0, 1) * 0.4, ctx };
}

function buildReadPass(d, F, r, key) {
  const { p, ctx } = F;
  const ic = p.attrs.interceptions, an = p.attrs.anticipation;
  const pInt = clamp(0.3 + (ic - 60) * 0.008 + (an - 60) * 0.006 - dist(p.pos, r.pos) * 0.03, 0.08, 0.8);
  const table = { cover: { dropOff: 0.5, intercept: -0.3 }, balance: {}, support: { intercept: 0.4 } };
  const options = [
    d.mkOption('intercept', { label: 'Couper la passe', desc: `Jaillir devant ${short(r)}. Interception estimée ${pct(d.read(pInt, 9))} ; si vous la manquez, il se retourne.`, risk: 1 - pInt, duration: 2 }, table, ctx, r),
    d.mkOption('markTight', { label: `Rester au contact de ${short(r)}`, desc: 'L’empêcher de se retourner sans se jeter.', risk: 0.3, duration: 3 }, table, ctx, r),
    d.mkOption('dropOff', { label: 'Garder la profondeur', desc: 'Reculer pour ne pas être pris dans le dos.', risk: 0.2, duration: 3 }, table, ctx),
  ];
  const def = pInt > 0.45 ? 'intercept' : 'markTight';
  return { type: 'READ_PASS', key, title: 'Lire la passe', text: `La passe part vers ${r.name}, devant vous.`, options, defaultId: def, focus: r, impact: 0.28 + d.defImpact(r) * 0.6, ctx };
}

function buildGkShotReady(d, F, c, xg, key) {
  const { p, ctx } = F;
  const table = { cover: { gkHold: 0.4 }, balance: {}, support: {} };
  const options = [
    d.mkOption('gkNarrow', { label: 'Avancer pour réduire l’angle', desc: `${short(c)} peut frapper (${pct(d.read(xg, 2))} de but estimé) : sortir d’un pas, au risque d’être lobé.`, risk: 0.35, duration: 2.5 }, table, ctx, c),
    d.mkOption('gkHold', { label: 'Rester sur sa ligne', desc: 'Garder du temps de réaction sur une frappe puissante.', risk: 0.3, duration: 2.5 }, table, ctx),
    d.mkOption('gkEdge', { label: 'Couvrir le premier poteau', desc: 'Fermer le côté le plus court, laisser le gardien jouer l’autre.', risk: 0.35, duration: 2.5 }, table, ctx),
  ];
  const def = p.attrs.positioning > 64 ? 'gkNarrow' : 'gkHold';
  return { type: 'GK_SHOT_READY', key, title: 'Frappe possible', text: `${c.name} arme à ${Math.round(dist(c.pos, { x: p.team.dir > 0 ? 0 : PITCH.L, y: 34 }))} m du but.`, options, defaultId: def, focus: c, impact: 0.42 + xg * 3, ctx };
}
