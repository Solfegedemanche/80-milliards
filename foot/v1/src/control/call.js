// Demande de ballon (appel) du joueur incarné.
//
// V0 : l'appel ajoutait un bonus fixe à la passe vers le joueur, ce qui
// forçait le porteur à le servir même dans une ligne de passe fermée
// (audit : 24 % de passes réussies vers le latéral au lieu de 83 %).
//
// V0.1 : l'appel est une DEMANDE.
//  1. Le joueur se démarque vers l'espace libre le plus proche (ligne de passe
//     dégagée, pas de hors-jeu), sans sprint aveugle vers la profondeur.
//  2. Le porteur l'évalue à chacune de ses décisions pendant l'appel, avec sa
//     propre lecture du jeu : il ne sert le joueur que si la passe est sûre et
//     quasiment aussi bonne que sa meilleure option. Jamais de passe forcée.
//  3. La réponse est publiée : acceptée, refusée (avec la raison), expirée,
//     puis, si la passe part : reçue ou interceptée.
import { PITCH } from '../core/constants.js';
import { uOf, vOf, toWorld } from '../core/frame.js';
import { clamp, dist, segmentDistance } from '../core/vec.js';
import { pressureAt } from '../engine/analysis.js';
import { isOffsidePosition } from '../engine/rules.js';

export const CALL_DURATION = 3.2;     // s : durée de validité de la demande
export const CALL_COOLDOWN = 4;       // s : délai minimal entre deux demandes
export const CALL_MIN_SUCCESS = 0.8;  // passe jugée sûre par le porteur
export const CALL_TOLERANCE = 0.0035; // écart de valeur toléré par rapport à la meilleure option

/** Meilleur point de démarquage autour du joueur (repère monde). */
export function findOpenSpot(match, p, carrier) {
  const dir = p.team.dir;
  const opp = p.team.opponent.active;
  const pu = uOf(dir, p.pos.x), pv = vOf(dir, p.pos.y);
  const offU = p.team.tac.offsideU - 1;
  let best = null, bs = -Infinity;
  for (const r of [4, 7, 10]) {
    for (let k = -3; k <= 3; k++) {
      const a = (k / 3) * (Math.PI * 0.55);           // de -100° à +100° autour de « vers l'avant »
      const u = clamp(pu + Math.cos(a) * r, 2, Math.min(PITCH.L - 3, offU));
      const v = clamp(pv + Math.sin(a) * r, 5, PITCH.W - 5); // pas collé à la ligne : la passe sortirait
      const w = toWorld(dir, { x: u, y: v });
      let near = 9;
      for (const o of opp) near = Math.min(near, dist(o.pos, w));
      let lane = 6;
      if (carrier) for (const o of opp) {
        const s = segmentDistance(o.pos, carrier.pos, w);
        if (s.t > 0.05 && s.t < 0.98) lane = Math.min(lane, s.d);
      }
      const prog = (u - pu) * 0.08;
      const score = near + lane * 1.2 + prog - r * 0.12;
      if (score > bs) { bs = score; best = w; }
    }
  }
  return best;
}

/**
 * Lance une demande de ballon. Retourne la demande ou null (impossible).
 */
export function requestBall(match, p, point = null) {
  const now = match.time;
  if (match.phase !== 'play' || p.sentOff || match.possession !== p.team.index) return null;
  const carrier = match.ball.owner;
  if (carrier === p) return null;
  if (p.lastCallAt != null && now - p.lastCallAt < CALL_COOLDOWN) return null;
  p.lastCallAt = now;
  // Point choisi par le joueur (sélection tactile) ou meilleur espace libre proche.
  const spot = point || findOpenSpot(match, p, carrier && carrier.team === p.team ? carrier : null);
  const req = { player: p, at: now, until: now + CALL_DURATION, status: 'pending', carrier: null, spot };
  match.callForBall = req;
  p.intent = { kind: 'call', until: now + CALL_DURATION, since: now, point: spot };
  p.nextThink = 0;
  match.events.emit({ type: 'call_for_ball', t: match.clock(), player: p });
  return req;
}

/** Réponse publiée (et mémorisée) par le porteur. */
function answer(match, req, status, carrier, reason, extra = {}) {
  req.status = status;
  req.carrier = carrier;
  req.reason = reason;
  Object.assign(req, extra);
  match.events.emit({ type: 'call_response', t: match.clock(), player: req.player, carrier, status, reason, ...extra });
}

/**
 * Le porteur (IA) évalue une demande en cours, à chacune de ses décisions
 * pendant la durée de l'appel. Retourne l'option de passe à exécuter si la
 * demande est acceptée, sinon null (le porteur joue son propre choix).
 *
 * Tant que le joueur se démarque, une ligne encore fermée ne vaut pas refus :
 * la demande reste en attente (avec la raison du moment). Le refus devient
 * définitif si le porteur joue autre chose (passe, frappe, centre) ou si le
 * délai expire.
 */
export function respondToCall(match, carrier, opts, pick) {
  const req = match.callForBall;
  const now = match.time;
  if (!req || req.status !== 'pending') return null;
  const p = req.player;
  if (carrier.team !== p.team || carrier === p) return null;
  const who = carrier.name.split(' ').slice(-1)[0];
  req.carrier = carrier;
  if (pick && pick.type === 'pass' && pick.target === p) {
    // Le porteur avait déjà choisi de vous servir : la demande n'a rien imposé.
    answer(match, req, 'accepted', carrier, `${who} vous sert.`, { pSuccess: pick.pSuccess, ownChoice: true });
    return pick;
  }
  const releases = pick && !['hold', 'dribble', 'takeon'].includes(pick.type);
  const alt = !pick ? 'il garde le ballon' : pick.type === 'shoot' ? 'il préfère frapper' : pick.type === 'cross' ? 'il préfère centrer'
    : pick.type === 'clear' ? 'il préfère dégager' : pick.target ? `il préfère servir ${pick.target.name.split(' ').slice(-1)[0]}` : 'il préfère garder le ballon';
  const toMe = opts.filter((o) => o.type === 'pass' && o.target === p);
  let reason = null, extra = {};
  if (!toMe.length) {
    if (isOffsidePosition(match, p)) { answer(match, req, 'refused', carrier, `${who} ne peut pas vous servir : vous êtes hors-jeu.`); return null; }
    reason = 'vous êtes hors de portée';
  } else {
    const best = toMe.reduce((a, b) => (b.pSuccess * 2 + b.value * 40 > a.pSuccess * 2 + a.value * 40 ? b : a));
    extra = { pSuccess: best.pSuccess };
    // Un porteur lucide tolère moins de compromis.
    const tol = CALL_TOLERANCE * (1.3 - carrier.attrs.decisions / 100);
    if (best.pSuccess < CALL_MIN_SUCCESS) {
      const press = pressureAt(p.pos, p.team.opponent.active, 4);
      reason = press > 0.5 ? `vous êtes marqué de trop près (${Math.round(best.pSuccess * 100)} %)` : `ligne de passe fermée (${Math.round(best.pSuccess * 100)} %)`;
    } else if (pick && releases && best.value < pick.value - tol) {
      reason = alt;
    } else {
      answer(match, req, 'accepted', carrier, `${who} vous sert.`, extra);
      return best;
    }
  }
  req.lastReason = `${who} refuse : ${reason}.`;
  req.lastExtra = extra;
  // Le porteur joue autre chose : refus définitif. Sinon, la demande reste ouverte.
  if (releases || req.until < now) {
    answer(match, req, 'refused', carrier, releases && reason !== alt ? `${who} refuse : ${reason} — ${alt.replace(/^il /, '')}.` : req.lastReason, extra);
  }
  return null;
}

/**
 * Suit l'issue d'une passe acceptée : reçue, interceptée ou perdue.
 * À appeler une fois par match (abonnement aux événements).
 */
export function trackCallOutcomes(match) {
  // Expiration : délai dépassé ou possession perdue avant toute réponse.
  match.addHook((m) => {
    const req = m.callForBall;
    if (!req || req.status !== 'pending') return;
    if (m.possession !== req.player.team.index) answer(m, req, 'expired', null, 'L’équipe a perdu le ballon avant de pouvoir vous servir.');
    else if (m.time > req.until) {
      if (req.lastReason) answer(m, req, 'refused', req.carrier, req.lastReason, req.lastExtra || {});
      else answer(m, req, 'expired', null, 'Personne n’a pu vous servir à temps.');
    }
  });
  match.events.on('*', (e) => {
    const req = match.callForBall;
    if (!req || req.status !== 'accepted' || req.resolved) return;
    const p = req.player;
    let result = null;
    if (e.type === 'pass_complete' && e.receiver === p) result = ['received', 'Ballon reçu après votre appel.'];
    else if (e.type === 'interception' && e.from === req.carrier) result = ['intercepted', `Passe interceptée par ${e.player.name.split(' ').slice(-1)[0]}.`];
    else if (e.type === 'out' && match.ball.lastTouch === req.carrier) result = ['lost', 'La passe sort du terrain.'];
    else if (e.type === 'pass_complete' && e.player === req.carrier && e.receiver !== p) result = ['lost', 'La passe ne vous parvient pas.'];
    if (result) {
      req.resolved = true;
      match.events.emit({ type: 'call_result', t: match.clock(), player: p, carrier: req.carrier, result: result[0], text: result[1] });
    }
  });
}
