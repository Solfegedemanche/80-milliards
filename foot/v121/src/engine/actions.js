// Résolution des actions : frappes (passe, centre, tir, dégagement),
// duels (tacle, dribble), contacts avec le ballon libre (contrôle,
// interception, déviation, contre, arrêt du gardien, jeu de tête).
// Aucune issue n'est décidée à l'avance : chaque issue dépend des positions,
// des vitesses et des attributs au moment où l'action se produit.
import { PITCH, PHYS, PLAYER, POST_LOW, POST_HIGH } from '../core/constants.js';
import { uOf, vOf, attackGoal, ownGoal } from '../core/frame.js';
import { clamp, dist, norm, rotate, segmentDistance } from '../core/vec.js';
import { pressureAt, shotXg, inOwnBox } from './analysis.js';
import { isOffsidePosition } from './rules.js';
import { strikeSkill, onWeakFoot, lapse } from './attrs.js';
import { rollSpeedFor } from './physics.js';

const g = PHYS.g;

/**
 * Frappe le ballon. spec : {kind, to:{x,y}, v0 (horizontal), vz, intended, xg}
 * L'erreur d'exécution dépend de la technique, de la pression et de la difficulté.
 */
export function kick(match, p, spec) {
  const ball = match.ball;
  const rng = match.rng;
  const opp = p.team.opponent.active;
  const press = pressureAt(p.pos, opp, 3.5);
  const kind = spec.kind;
  const d = dist(p.pos, spec.to);
  // V1.2 : passes courtes / longues, tirs lointains, volées, relance du gardien.
  const skill = strikeSkill(p, kind, d, { sub: spec.subkind, volley: !!spec.volley });
  const s = skill / 100;
  const tech = p.attrs.technique / 100;
  const composure = p.attrs.composure / 100;
  let angSd = (0.012 + (1 - s) * 0.06) * (1 + press * (1.1 - composure * 0.6)) * (1 + Math.max(0, d - 25) / 40);
  if (kind === 'clear') angSd *= 2.5;
  if (kind === 'shot') angSd = (0.092 + (1 - s) * 0.11) * (1 + press * (1.2 - composure * 0.6)) * (1 + Math.max(0, d - 8) / 24);
  if (spec.vz > 0 && kind !== 'shot') angSd *= 1.15 - tech * 0.2;
  if (spec.header) angSd = (0.1 + (1 - p.attrs.heading / 100) * 0.12) * (1 + press * 0.6);
  // Mauvais pied / position du corps : petite pénalité si le joueur frappe à contre-sens de sa course.
  const runAng = Math.atan2(p.vel.y, p.vel.x);
  const kickAng = Math.atan2(spec.to.y - p.pos.y, spec.to.x - p.pos.x);
  const sp = Math.hypot(p.vel.x, p.vel.y);
  if (sp > 3 && Math.abs(Math.atan2(Math.sin(kickAng - runAng), Math.cos(kickAng - runAng))) > 2) angSd *= 1.35;
  // Pied faible (V1.2) : la frappe du mauvais pied est moins précise, selon l'habilité.
  const weak = kind !== 'throw' && !spec.header && onWeakFoot(p, kind, kickAng, vOf(p.team.dir, p.pos.y));
  if (weak) angSd *= 1 + (1 - p.attrs.weakFoot / 100) * 0.55;
  else angSd *= 0.96; // compense en moyenne (calibrage conservé)
  // Lucidité (V1.2) : fatigue et fin de match, atténuées par la concentration.
  angSd *= 1 + lapse(p, match.clock());
  if (spec.oneTouch) angSd *= 1.12 - (p.attrs.firstTouch / 100) * 0.2;

  const ang = kickAng + rng.gauss(0, angSd);
  const spdErr = 1 + rng.gauss(0, 0.025 + (1 - s) * 0.07) * (1 + press * 0.5);
  const v0 = clamp(spec.v0 * spdErr, 1, PHYS.maxKick);
  const vzSd = kind === 'shot' ? 0.1 + (1 - s) * 0.12 + press * 0.05 : 0.05 + (1 - tech) * 0.08;
  const vz = Math.max(0, (spec.vz || 0) * (1 + rng.gauss(0, vzSd)));

  ball.owner = null;
  ball.inHands = false;
  ball.dead = false;
  p.hasBall = false;
  ball.x = p.pos.x + Math.cos(kickAng) * 0.4;
  ball.y = p.pos.y + Math.sin(kickAng) * 0.4;
  ball.z = vz > 0 ? 0.05 : 0;
  ball.vx = Math.cos(ang) * v0;
  ball.vy = Math.sin(ang) * v0;
  ball.vz = vz;
  ball.bounces = 0;
  ball.lastTouch = p;
  ball.contacts = new Set([p.id]);
  // Nouvelle frappe : les délais de recharge liés au ballon précédent sont levés.
  for (const t of match.teams) for (const q of t.players) if (q !== p && q.touchCdUntil > match.time) q.touchCdUntil = match.time;
  p.touchCdUntil = match.time + 0.35;
  p.ballSince = null;

  // Joueurs en position de hors-jeu au moment de la passe.
  const exempt = spec.restart === 'throw' || spec.restart === 'corner' || spec.restart === 'goalkick' || kind === 'shot' || kind === 'clear';
  const offside = new Set();
  if (!exempt) for (const q of p.team.active) if (q !== p && isOffsidePosition(match, q, ball)) offside.add(q.id);

  ball.flight = {
    kind, from: p, team: p.team, intended: spec.intended || null, t0: match.time,
    to: spec.to, offside, start: { x: p.pos.x, y: p.pos.y }, xg: spec.xg || 0,
    restart: spec.restart || null, keyPasser: spec.keyPasser || null, sub: spec.subkind || kind,
  };
  match.lastKick = ball.flight;

  if (kind === 'shot') {
    const onTarget = projectOnTarget(ball, p.team.dir);
    ball.flight.onTarget = onTarget;
    match.events.emit({ type: 'shot', t: match.clock(), player: p, xg: spec.xg || 0, onTarget, header: !!spec.header, keyPasser: spec.keyPasser || null, restart: spec.restart || null, dist: d, volley: !!spec.volley, weak, oneTouch: !!spec.oneTouch });
    if (onTarget) match.events.emit({ type: 'shot_on_target', t: match.clock(), player: p });
  } else if (kind === 'clear') {
    match.events.emit({ type: 'clearance', t: match.clock(), player: p });
  } else {
    match.events.emit({ type: 'pass', t: match.clock(), player: p, kind, sub: spec.subkind || kind, intended: spec.intended || null, risk: spec.risk ?? null, restart: spec.restart || null, dist: d, weak, oneTouch: !!spec.oneTouch });
  }
}

/** Le tir, sans obstacle, finirait-il dans le cadre ? */
function projectOnTarget(ball, dir) {
  const gx = dir > 0 ? PITCH.L : 0;
  const dx = gx - ball.x;
  if (Math.sign(dx) !== Math.sign(ball.vx) || Math.abs(ball.vx) < 0.1) return false;
  const t = dx / ball.vx;
  const y = ball.y + ball.vy * t;
  let z = ball.z + ball.vz * t - 0.5 * g * t * t;
  if (z < 0) z = 0.1;
  return y > POST_LOW + 0.1 && y < POST_HIGH - 0.1 && z < PITCH.goalH - 0.05;
}

/** Choisit un point visé dans le but en fonction du gardien. */
export function chooseShotTarget(match, p, { header = false } = {}) {
  const dir = p.team.dir;
  const rng = match.rng;
  const gx = dir > 0 ? PITCH.L + 0.3 : -0.3;
  const gk = p.team.opponent.gk;
  let y;
  if (gk) {
    // Viser le côté le plus éloigné du gardien.
    const room1 = Math.abs(gk.pos.y - POST_LOW), room2 = Math.abs(POST_HIGH - gk.pos.y);
    const inset = rng.float(0.55, 1.6);
    y = room1 > room2 ? POST_LOW + inset : POST_HIGH - inset;
    if (rng.chance(0.2)) y = 34 + rng.gauss(0, 1.2);
  } else y = 34;
  const z = header ? rng.float(0.2, 1.6) : rng.float(0.15, 1.9);
  return { x: gx, y, z };
}

/** Prépare puis exécute un tir. */
export function shoot(match, p, { xg, header = false, power = 1, restart = null, keyPasser = null, volley = false, oneTouch = false } = {}) {
  const t = chooseShotTarget(match, p, { header });
  const d = Math.hypot(t.x - p.pos.x, t.y - p.pos.y);
  const speed = header ? 14 + p.attrs.heading * 0.08 : clamp((19 + p.attrs.finishing * 0.1) * power, 14, 30);
  const tf = d / speed;
  const z0 = header ? 2.0 : 0.05;
  const vz = Math.max(0, (t.z - z0 + 0.5 * g * tf * tf) / tf);
  const xgv = xg ?? shotXg(p, p.pos, p.team.dir, p.team.opponent.active, { header, volley });
  kick(match, p, { kind: 'shot', to: t, v0: speed, vz, xg: xgv, header, restart, keyPasser, volley, oneTouch });
  if (header) match.ball.z = 2.0;
}

/** Effet du gain de possession. */
export function gainPossession(match, p, how = 'control') {
  const ball = match.ball;
  const prevFlight = ball.flight;
  // L'ancien porteur perd le ballon : sans cela, il resterait marqué « porteur »
  // et ne serait plus jamais réévalué par son contrôleur (immobilisation).
  if (ball.owner && ball.owner !== p) ball.owner.hasBall = false;
  ball.owner = p;
  ball.vx = 0; ball.vy = 0; ball.vz = 0; ball.z = 0;
  ball.inHands = p.isGK && how === 'catch';
  p.hasBall = true;
  p.ballSince = match.time;
  ball.lastTouch = p;
  ball.contacts = null;
  ball.flight = null;
  match.onPossession(p, prevFlight, how);
}

/**
 * Tentative de tacle d'un défenseur sur le porteur.
 * mode : 'normal' | 'lunge' (engagé) | 'poke' (prudent)
 */
export function attemptTackle(match, d, c, mode = 'normal') {
  const rng = match.rng;
  const ball = match.ball;
  if (ball.owner !== c || ball.inHands) return null;
  d.tackleCdUntil = match.time + (mode === 'lunge' ? 1.6 : 1.1);
  // Angle : de face, de côté ou par derrière.
  const cf = Math.hypot(c.vel.x, c.vel.y) > 0.5 ? norm(c.vel) : { x: Math.cos(c.facing), y: Math.sin(c.facing) };
  const toD = norm({ x: d.pos.x - c.pos.x, y: d.pos.y - c.pos.y });
  const front = cf.x * toD.x + cf.y * toD.y; // 1 = de face, -1 = par derrière
  const A = (k, q) => q.attrs[k];
  let pWin = 0.56 + (A('tackling', d) - A('dribbling', c)) * 0.006 + (A('strength', d) - A('strength', c)) * 0.002;
  pWin += front > 0.3 ? 0.07 : front < -0.4 ? -0.12 : 0.03;
  if (c.controlUntil > match.time) pWin += 0.16;     // porteur encore en train de contrôler
  if (c.shieldUntil > match.time) pWin -= 0.06 + (A('strength', c) - 60) * 0.002; // contrôle protégé (V1.2)
  if (mode === 'lunge') pWin += 0.08;
  if (mode === 'poke') pWin -= 0.1;
  pWin = clamp(pWin, 0.08, 0.86);
  let pFoul = 0.03 + A('aggression', d) * 0.0005 - A('tackling', d) * 0.0004 + (front < -0.4 ? 0.08 : 0);
  if (d.yellow) pFoul *= 0.6; // un joueur averti s'engage avec prudence
  if (mode === 'lunge') pFoul += 0.06;
  if (mode === 'poke') pFoul *= 0.4;
  pFoul = clamp(pFoul, 0.01, 0.4);
  const r = rng.next();
  if (r < pFoul) {
    match.events.emit({ type: 'tackle', t: match.clock(), player: d, carrier: c, won: false, foul: true });
    match.foul(d, c, { fromBehind: front < -0.4 });
    return 'foul';
  }
  if (r < pFoul + pWin) {
    match.events.emit({ type: 'tackle', t: match.clock(), player: d, carrier: c, won: true });
    c.stunUntil = match.time + 0.35;
    if (rng.chance(0.55)) {
      gainPossession(match, d, 'tackle');
    } else {
      // Ballon poussé, libre.
      ball.owner = null; c.hasBall = false;
      const a = Math.atan2(c.pos.y - d.pos.y, c.pos.x - d.pos.x) + rng.gauss(0, 0.9);
      ball.vx = Math.cos(a) * rng.float(3, 7); ball.vy = Math.sin(a) * rng.float(3, 7); ball.vz = 0;
      ball.lastTouch = d; ball.flight = { kind: 'loose', team: d.team, from: d, t0: match.time };
      ball.contacts = new Set([d.id]);
      d.touchCdUntil = match.time + 0.15;
    }
    return 'won';
  }
  // Raté : le défenseur est éliminé.
  d.stunUntil = match.time + (mode === 'lunge' ? 1.2 : 0.6);
  match.events.emit({ type: 'tackle', t: match.clock(), player: d, carrier: c, won: false });
  return 'lost';
}

/** Le porteur tente d'éliminer un adversaire. */
export function attemptTakeOn(match, c, d) {
  const rng = match.rng;
  const ball = match.ball;
  const jockey = d.intent?.kind === 'jockey' || d.assignment?.type === 'contain';
  const shepherd = d.intent?.kind === 'shepherd';
  // V1.2 : un défenseur déjà éliminé (encore au sol ou déséquilibré) n'est pas
  // « éliminé » une seconde fois : le porteur le dépasse sans nouveau duel.
  // (Audit V1.2 : la même action produisait jusqu'à quatre éliminations en une seconde.)
  if (d.stunUntil > match.time || (d.beatenBy === c && match.time - (d.beatenAt ?? -9) < 2.5)) {
    c.takeOnCdUntil = match.time + 0.5;
    return true;
  }
  let p = 0.36 + (c.attrs.dribbling - (d.attrs.tackling * 0.6 + d.attrs.marking * 0.4)) * 0.0065
    + (c.attrs.accel - d.attrs.accel) * 0.002 + (c.attrs.agility - d.attrs.agility) * 0.0025;
  if (jockey) p -= 0.1;
  if (shepherd) p -= 0.05;
  p = clamp(p, 0.1, 0.75);
  c.takeOnCdUntil = match.time + 1.2;
  if (rng.chance(p)) {
    d.stunUntil = match.time + 0.7 + rng.float(0, 0.35);
    d.beatenBy = c; d.beatenAt = match.time;
    c.burstUntil = match.time + 0.8;
    match.events.emit({ type: 'dribble', t: match.clock(), player: c, defender: d, success: true });
    return true;
  }
  match.events.emit({ type: 'dribble', t: match.clock(), player: c, defender: d, success: false });
  if (rng.chance(0.07)) { match.foul(d, c, {}); return false; }
  if (rng.chance(0.55)) gainPossession(match, d, 'tackle');
  else {
    ball.owner = null; c.hasBall = false;
    const a = Math.atan2(d.pos.y - c.pos.y, d.pos.x - c.pos.x) + rng.gauss(0, 1.1);
    ball.vx = Math.cos(a) * rng.float(3, 6); ball.vy = Math.sin(a) * rng.float(3, 6);
    ball.lastTouch = d; ball.flight = { kind: 'loose', team: d.team, from: d, t0: match.time };
    ball.contacts = new Set([d.id]);
  }
  c.stunUntil = match.time + 0.4;
  return false;
}

/**
 * Contacts entre le ballon libre et les joueurs à portée.
 * Gère contrôles, interceptions, déviations, contres, têtes et arrêts.
 */
export function resolveBallContacts(match) {
  const ball = match.ball;
  if (ball.owner || ball.dead) return;
  const t = match.time;
  const cands = [];
  for (const team of match.teams) {
    for (const p of team.active) {
      if (p.touchCdUntil > t) continue;
      if (p.stunUntil > t + 0.3) continue;
      const gkHands = p.isGK && inOwnBox(p.team.dir, ball) && !(ball.flight && ball.flight.team === p.team && ball.flight.kind !== 'loose');
      let reach = gkHands ? PLAYER.gkReach : PLAYER.reach;
      // Interceptions (V1.2) : allonge sur les passes adverses (jambe tendue, timing).
      const oppPass = ball.flight && ball.flight.team !== p.team && ball.flight.kind !== 'loose' && ball.flight.kind !== 'shot';
      if (!gkHands && oppPass) reach *= 0.85 + p.attrs.interceptions * 0.0026;
      if (gkHands) {
        // Plongeon : la portée s'allonge après le temps de réaction du gardien.
        const f = ball.flight;
        const diveMax = 0.6 + p.attrs.diving * 0.012;
        if (f?.kind === 'shot' && f.team !== p.team) {
          const react = 0.13 - (p.attrs.reflexes - 70) * 0.002;
          reach += diveMax * clamp((t - f.t0 - react) / 0.22, 0, 1);
        } else if (p.diveUntil > t) reach += diveMax;
      }
      // Détente (V1.2) : hauteur maximale atteinte de la tête ou des mains.
      const maxZ = (gkHands ? PLAYER.gkHandsMax : PLAYER.headMax) + (p.attrs.jumping - 60) * 0.006;
      // Détection balayée : distance au segment parcouru par le ballon pendant le pas.
      const prev = ball.prev || ball;
      const sd = segmentDistance(p.pos, prev, ball);
      const z = (prev.z ?? ball.z) + (ball.z - (prev.z ?? ball.z)) * sd.t;
      if (z > maxZ) continue;
      // Le receveur d'une passe aérienne laisse descendre le ballon pour l'amortir,
      // sauf s'il est pressé par un adversaire.
      if (!gkHands && ball.flight?.intended === p && z > PLAYER.chestMax && ball.vz < 0) {
        const press = pressureAt(p.pos, p.team.opponent.active, 2.2);
        if (press < 0.2) continue;
      }
      if (sd.d > reach) continue;
      // Ballon rapide encore en approche : attendre le point de passage le plus proche
      // (sauf s'il va sortir du terrain au prochain pas).
      const fast = Math.hypot(ball.vx, ball.vy) > 8;
      const nextX = ball.x + ball.vx * 0.05;
      const leaving = nextX < 0 || nextX > PITCH.L;
      if (fast && sd.t > 0.999 && !leaving) {
        const nx = ball.x + ball.vx * 0.05, ny = ball.y + ball.vy * 0.05;
        if (Math.hypot(nx - p.pos.x, ny - p.pos.y) < sd.d) continue;
      }
      cands.push({ p, d: sd.d, gkHands, at: sd });
    }
  }
  if (!cands.length) return;
  // Duel : le mieux placé / le plus fort l'emporte.
  let winner = cands[0];
  if (cands.length > 1) {
    const aerial = ball.z > PLAYER.headMin;
    let best = -Infinity;
    for (const c of cands) {
      const A = c.p.attrs;
      const k = aerial ? A.heading * 0.45 + A.jumping * 0.35 + A.strength * 0.2 : A.firstTouch * 0.3 + A.agility * 0.2 + A.strength * 0.3 + A.anticipation * 0.2;
      // Dans sa surface, le défenseur fait face au jeu et part avec un temps d'avance.
      const homeBox = aerial && inOwnBox(c.p.team.dir, ball) ? 0.18 : 0;
      const s = k / 100 - c.d * 0.35 + match.rng.float(0, 0.55) + (c.gkHands ? 0.5 : 0) + homeBox;
      if (s > best) { best = s; winner = c; }
    }
    // Les perdants du duel ne peuvent plus toucher ce ballon tout de suite.
    for (const c of cands) if (c !== winner) { c.p.touchCdUntil = t + 0.4; }
  }
  // Ramener le ballon au point de contact.
  if (winner.at) { ball.x = winner.at.x; ball.y = winner.at.y; }
  touchBall(match, winner.p, winner.gkHands, winner.d);
}

function touchBall(match, p, gkHands, contactD = 0) {
  const ball = match.ball;
  const rng = match.rng;
  const t = match.time;
  const flight = ball.flight;
  const sameTeam = flight && flight.team === p.team;
  const rel = Math.hypot(ball.vx - p.vel.x, ball.vy - p.vel.y);
  const z = ball.z;
  if (!ball.contacts) ball.contacts = new Set();
  ball.contacts.add(p.id);

  // --- Gardien dans sa surface ---
  if (gkHands) {
    const isShot = flight?.kind === 'shot' && flight.team !== p.team;
    const sp = Math.hypot(ball.vx, ball.vy, ball.vz);
    const dBody = contactD;
    // Temps de lecture : un gardien qui voit partir le tir de loin est « posé ».
    const tRead = flight ? t - flight.t0 : 0.5;
    let pSave = 0.93 - Math.max(0, sp - 14) * 0.013 - Math.max(0, dBody - 0.8) * 0.17 - (z > 1.9 ? 0.08 : 0)
      + clamp((tRead - 0.4) * 0.3, 0, 0.12) + (p.attrs.reflexes - 70) * 0.006;
    if (!isShot) pSave = 0.96 - Math.max(0, z - 2.2 - (p.attrs.jumping - 65) * 0.008) * 0.3 + (p.attrs.handling - 70) * 0.004;
    pSave = clamp(pSave, 0.08, 0.98);
    // Sortie aux poings (choix du gardien incarné, V1) : plus sûre qu'un captage
    // dans la foule, mais le ballon reste en jeu.
    if (!isShot && p.punchUntil > t) {
      if (rng.chance(clamp(pSave + 0.03, 0.1, 0.99))) {
        const out = p.team.dir;
        const a = Math.atan2((ball.y < 34 ? -1 : 1) * rng.float(0.2, 0.9), out * rng.float(0.6, 1));
        const s = rng.float(14, 19);
        ball.vx = Math.cos(a) * s; ball.vy = Math.sin(a) * s; ball.vz = rng.float(4, 7);
        ball.lastTouch = p;
        ball.flight = { kind: 'loose', team: p.team, from: p, t0: t };
        ball.contacts = new Set([p.id]);
        p.touchCdUntil = t + 0.6;
        p.punchUntil = -1;
        match.events.emit({ type: 'clearance', t: match.clock(), player: p, punch: true });
        return;
      }
      p.touchCdUntil = t + 0.6;
      match.events.emit({ type: 'keeper_beaten', t: match.clock(), player: p, pSave, speed: sp, dBody, isShot, punch: true });
      return;
    }
    if (rng.chance(pSave)) {
      const pCatch = clamp(0.92 - Math.max(0, sp - 12) * 0.035 - Math.max(0, dBody - 0.8) * 0.3 + (p.attrs.handling - 70) * 0.006, 0.12, 0.97);
      if (isShot) match.events.emit({ type: 'save', t: match.clock(), player: p, shooter: flight.from, caught: false });
      if (rng.chance(pCatch)) {
        if (isShot) match.events.log[match.events.log.length - 1].caught = true;
        gainPossession(match, p, 'catch');
      } else {
        // Parade : le gardien repousse sur le côté, souvent en corner.
        const out = p.team.dir; // vers le terrain
        const side = ball.y < 34 ? -1 : 1;
        const a = Math.atan2(side * rng.float(0.8, 1.6), out * rng.float(-0.25, 0.8));
        const s = sp * rng.float(0.35, 0.65);
        ball.vx = Math.cos(a) * s; ball.vy = Math.sin(a) * s; ball.vz = rng.float(0, 3);
        ball.lastTouch = p;
        ball.flight = { kind: 'loose', team: p.team, from: p, t0: t };
        ball.contacts = new Set([p.id]);
        p.touchCdUntil = t + 0.5;
      }
      return;
    }
    p.touchCdUntil = t + 0.6; // manqué
    match.events.emit({ type: 'keeper_beaten', t: match.clock(), player: p, pSave, speed: sp, dBody, isShot });
    return;
  }

  // --- Volée (V1.2) : ballon à mi-hauteur pour un attaquant dans la surface ---
  if (sameTeam && !gkHands && z > 0.45 && z <= PLAYER.headMin && flight && (flight.kind === 'cross' || flight.kind === 'pass' || flight.kind === 'header')) {
    const u = uOf(p.team.dir, p.pos.x), v = vOf(p.team.dir, p.pos.y);
    if (u > 84 && Math.abs(v - 34) < 14 && rng.chance(0.05 + p.attrs.volleys * 0.0016)) {
      p.touchCdUntil = 0;
      shoot(match, p, { volley: true, keyPasser: flight.from });
      return;
    }
  }
  // --- Jeu de tête ---
  if (z > PLAYER.headMin) {
    headBall(match, p);
    return;
  }

  // --- Contrôle / interception au sol ou à mi-hauteur ---
  const pressure = pressureAt(p.pos, p.team.opponent.active, 3);
  const touch = p.attrs.firstTouch;
  let pCtrl;
  const isShot = flight?.kind === 'shot' && !sameTeam;
  if (isShot) {
    // Contre d'un tir.
    const pBlock = 0.62;
    if (rng.chance(pBlock)) {
      deflect(match, p, 0.45);
      match.events.emit({ type: 'block', t: match.clock(), player: p, shooter: flight.from });
    } else p.touchCdUntil = t + 1;
    return;
  }
  // V1.2 : premier contrôle choisi par le joueur incarné (une touche, orienté, protégé).
  const plan = sameTeam && flight?.intended === p && p.intent?.kind === 'receive' && !p.intent.preview ? p.intent : null;
  if (plan) {
    p.intent = null;
    if (plan.plan === 'oneTouch' && plan.target && !plan.target.sentOff) { oneTouchPass(match, p, plan.target); return; }
    if (plan.plan === 'shot') { p.touchCdUntil = 0; shoot(match, p, { oneTouch: true, volley: z > 0.45, keyPasser: flight.from }); return; }
    if (plan.plan === 'clear') { kick(match, p, { kind: 'clear', to: { x: p.pos.x + p.team.dir * 45, y: p.pos.y + (p.pos.y < 34 ? -8 : 8) }, v0: 24, vz: 9, oneTouch: true }); return; }
  }
  if (sameTeam || !flight || flight.kind === 'loose') {
    pCtrl = 0.985 - Math.max(0, rel - 12) * 0.025 - pressure * 0.07 + (touch - 65) * 0.003 - (z > 0.6 ? 0.1 : 0);
    if (plan?.plan === 'turn') pCtrl -= 0.05 + (1 - touch / 100) * 0.12 + pressure * 0.08; // contrôle orienté : plus exigeant
    if (plan?.plan === 'shield') pCtrl += 0.03 + (p.attrs.strength - 60) * 0.001;
  } else {
    // Interception d'une passe adverse.
    pCtrl = 0.86 - Math.max(0, rel - 6) * 0.045 + (p.attrs.interceptions - 65) * 0.004 - (z > 0.6 ? 0.2 : 0);
  }
  pCtrl = clamp(pCtrl, 0.05, 0.985);
  const r = rng.next();
  if (r < pCtrl) {
    // Premier contrôle : délai selon la vitesse du ballon et la technique.
    p.controlUntil = t + clamp(0.12 + rel * 0.018 - touch * 0.0012, 0.05, 0.45) * (plan?.plan === 'turn' ? 0.55 : 1);
    gainPossession(match, p, sameTeam ? 'control' : 'interception');
    if (plan?.plan === 'turn' && plan.dir) { p.dribbleDir = plan.dir; p.dribbleUntil = t + 0.9; p.burstUntil = t + 0.6; }
    if (plan?.plan === 'shield') p.shieldUntil = t + 1.2;
    if (plan) match.events.emit({ type: 'first_touch', t: match.clock(), player: p, plan: plan.plan, ok: true });
    return;
  }
  // Contrôle raté ou interception partielle : le ballon est dévié.
  if (!sameTeam && flight && flight.kind !== 'loose' && rng.chance(0.65)) {
    deflect(match, p, 0.5);
    match.events.emit({ type: 'deflection', t: match.clock(), player: p });
    return;
  }
  if (sameTeam || !flight || flight.kind === 'loose') {
    deflect(match, p, 0.35, true);
    match.events.emit({ type: 'miscontrol', t: match.clock(), player: p });
    if (plan) match.events.emit({ type: 'first_touch', t: match.clock(), player: p, plan: plan.plan, ok: false });
    return;
  }
  p.touchCdUntil = t + 0.5;
}

/** Remise en une touche vers un partenaire (V1.2) : rapide, plus exigeante techniquement. */
function oneTouchPass(match, p, mate) {
  const lead = { x: mate.pos.x + mate.vel.x * 0.55, y: mate.pos.y + mate.vel.y * 0.55 };
  const d = dist(p.pos, lead);
  const lofted = d > 28;
  const v0 = lofted ? clamp(Math.sqrt(d * 9.81) * 0.72, 12, 26) : clamp(rollSpeedFor(d, 3.5), 6, 24);
  const vz = lofted ? 5 : 0;
  kick(match, p, { kind: 'pass', to: lead, v0, vz, intended: mate, oneTouch: true, subkind: lofted ? 'lofted' : 'ground' });
  match.events.emit({ type: 'first_touch', t: match.clock(), player: p, plan: 'oneTouch', ok: true });
}

/** Ballon dévié par un joueur (perte de vitesse, direction perturbée). */
function deflect(match, p, keep, heavyTouch = false) {
  const ball = match.ball;
  const rng = match.rng;
  const sp = Math.hypot(ball.vx, ball.vy);
  const a = Math.atan2(ball.vy, ball.vx) + rng.gauss(0, heavyTouch ? 0.7 : 0.6);
  const s = Math.max(1.5, sp * keep * rng.float(0.5, 1.1));
  ball.vx = Math.cos(a) * s; ball.vy = Math.sin(a) * s;
  ball.vz = Math.max(0, ball.vz * 0.3);
  ball.lastTouch = p;
  ball.flight = { kind: 'loose', team: p.team, from: p, t0: match.time };
  ball.contacts = new Set([p.id]);
  p.touchCdUntil = match.time + 0.35;
}

/** Jeu de tête : tir si attaquant dans la surface, dégagement si défenseur, remise sinon. */
function headBall(match, p) {
  const ball = match.ball;
  const rng = match.rng;
  const dir = p.team.dir;
  const flight = ball.flight;
  const u = uOf(dir, p.pos.x), v = vOf(dir, p.pos.y);
  const pressure = pressureAt(p.pos, p.team.opponent.active, 2);
  const quality = p.attrs.heading / 100 - pressure * 0.15;
  ball.z = Math.max(ball.z, 1.8);
  // Tête offensive
  if (u > 88 && Math.abs(v - 34) < 13) {
    const xg = shotXg(p, p.pos, dir, p.team.opponent.active, { header: true });
    if (rng.chance(clamp(0.45 + quality * 0.5, 0.2, 0.95))) {
      p.touchCdUntil = 0;
      shoot(match, p, { xg, header: true, keyPasser: flight?.team === p.team ? flight.from : null });
      return;
    }
  }
  // Tête défensive sous pression près de son but : on met le ballon en sécurité, souvent en corner.
  if (u < 18 && pressure > 0.25 && rng.chance(0.35)) {
    const side = v < 34 ? -1 : 1;
    const a = Math.atan2(side * rng.float(0.3, 1), -dir * rng.float(0.5, 1));
    const s = 9 + quality * 6;
    ball.vx = Math.cos(a) * s; ball.vy = Math.sin(a) * s; ball.vz = 4 + rng.float(0, 2);
    ball.lastTouch = p;
    ball.flight = { kind: 'clear', team: p.team, from: p, t0: match.time };
    p.touchCdUntil = match.time + 0.4;
    match.events.emit({ type: 'clearance', t: match.clock(), player: p, header: true });
    return;
  }
  // Tête défensive
  if (u < 30) {
    const a = Math.atan2(rng.gauss(0, 0.6), 1);
    const dirV = rotate({ x: dir, y: 0 }, a * dir);
    const s = 12 + quality * 8;
    ball.vx = dirV.x * s; ball.vy = dirV.y * s + (v < 34 ? -2 : 2) * dir; ball.vz = 5 + rng.float(0, 3);
    ball.lastTouch = p;
    ball.flight = { kind: 'clear', team: p.team, from: p, t0: match.time };
    ball.contacts = new Set([p.id]);
    p.touchCdUntil = match.time + 0.4;
    match.events.emit({ type: 'clearance', t: match.clock(), player: p, header: true });
    return;
  }
  // Remise de la tête vers un partenaire proche, sinon vers l'avant.
  const mates = p.team.active.filter((q) => q !== p);
  let best = null, bd = Infinity;
  for (const q of mates) {
    const d = dist(q.pos, p.pos);
    const ahead = (uOf(dir, q.pos.x) - u);
    if (d > 6 && d < 22 && ahead > -8 && d < bd) { bd = d; best = q; }
  }
  const target = best ? best.pos : { x: p.pos.x + dir * 15, y: p.pos.y };
  const ang = Math.atan2(target.y - p.pos.y, target.x - p.pos.x) + rng.gauss(0, 0.35 * (1.2 - quality));
  const s = 8 + quality * 6;
  ball.vx = Math.cos(ang) * s; ball.vy = Math.sin(ang) * s; ball.vz = 3;
  ball.lastTouch = p;
  ball.flight = { kind: 'header', team: p.team, from: p, t0: match.time, intended: best, offside: new Set() };
  ball.contacts = new Set([p.id]);
  p.touchCdUntil = match.time + 0.4;
  match.events.emit({ type: 'header', t: match.clock(), player: p });
}

export { ownGoal, attackGoal, vOf };
