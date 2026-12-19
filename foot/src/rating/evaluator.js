// Évaluation individuelle du joueur incarné (note 1–10).
//
// Quatre composantes, toutes mesurées pendant la simulation :
//  - Consignes : respect de la posture demandée par le coach, du marquage
//    serré, adéquation des décisions avec le plan de match.
//  - Placement : écart à la position de référence (calculée avec la mentalité
//    du coach), côté but par rapport au vis-à-vis, alignement sur la ligne.
//  - Défense : duels, tacles, interceptions, contres, dégagements, joueur
//    éliminé, production offensive du vis-à-vis direct.
//  - Ballon : passes, passes clés, centres, dribbles, pertes.
// S'y ajoutent les faits décisifs (but, passe décisive, erreur menant à un
// but, penalty concédé, expulsion).
//
// V0.1 :
//  - les décisions prises à l'instinct (par l'IA du joueur, sans choix de
//    l'utilisateur) ne comptent pas dans la conformité aux consignes et leurs
//    conséquences négatives sont atténuées de moitié ;
//  - Défense et Ballon sont normalisés par le temps joué (plus de saturation
//    à 10 sur un match complet) ;
//  - le travail défensif sans ballon est mesuré et annoncé (repli, vis-à-vis
//    contenu ou laissé filer, hors-jeu provoqué, second poteau fermé) ;
//  - chaque fait noté est publié (événement `rating_note`) pour être affiché.
import { uOf, vOf } from '../core/frame.js';
import { clamp, dist } from '../core/vec.js';
import { shapeTarget, directOpponent } from '../engine/tactics.js';
import { RATIO_NORMS, FB_NORM, FB_PLACEMENT_BY_STYLE } from './norms.js';

const short = (p) => p.name.split(' ').slice(-1)[0];

const TASK_MODES = new Set(['press', 'contain', 'cover', 'mark', 'chase', 'lunge', 'jockey', 'shepherd', 'counterpress',
  'track', 'cutlane', 'stayWinger', 'farpost', 'tackle', 'receive', 'save', 'claim',
  // Intentions choisies ou ordonnées : jugées sur leurs conséquences, pas sur l'écart à la position de référence.
  'overlap', 'underlap', 'support', 'recover', 'holdline', 'call', 'boxrun', 'edge', 'split', 'harass', 'tacticalFoul',
  'giveandgo', 'goto', 'counterReady', 'foul']);

/**
 * Normalisation des points Défense / Ballon (mesurée sur des matchs IA de 2×45′) :
 * moyenne attendue par match et dispersion. Voir docs/ARCHITECTURE.md.
 */
export const NORM = { defense: { mean: 10.5, sd: 4.4 }, ballon: { mean: 0.36, sd: 0.55 } };

const WEIGHTS = { consignes: 0.25, placement: 0.28, defense: 0.27, ballon: 0.2 };

export class PlayerEvaluator {
  constructor(match, player, { coach = null, sampleEvery = 0.5 } = {}) {
    this.match = match;
    this.p = player;
    this.coach = coach;
    this.sampleEvery = sampleEvery;
    this.nextSample = 0;
    this.playTime = 0;
    // Accumulateurs de placement / consignes (somme pondérée, poids).
    this.acc = { place: [0, 0], posture: [0, 0], tight: [0, 0], fit: [0, 0] };
    this.pts = { defense: 0, ballon: 0, decisive: 0 };
    this.evid = { defense: 0, ballon: 0 }; // V1.2 : occasions réelles de contribuer
    this.lastNeg = {};                     // V1.2 : pas de double pénalité dans une séquence
    this.highlights = [];
    this.recentFaults = [];   // erreurs récentes (pour « erreur menant à un but »)
    this.timeline = [];
    this.recov = null;        // repli en cours d'évaluation
    this.vsOpp = null;        // vis-à-vis en possession dans notre moitié
    this.farPost = null;      // centre adverse avec second poteau fermé
    match.addHook((m, dt) => this.tick(dt));
    match.events.on('*', (e) => this.onEvent(e));
  }

  // ------------------------------------------------------------ échantillonnage

  tick(dt) {
    const m = this.match, p = this.p;
    if (m.phase !== 'play' || p.sentOff) return;
    this.playTime += dt;
    if (m.time < this.nextSample) return;
    this.nextSample = m.time + this.sampleEvery;
    this.sample();
    if (this.timeline.length === 0 || m.clock() - this.timeline[this.timeline.length - 1].t >= 1) {
      this.timeline.push({ t: m.clock(), r: this.rating });
    }
  }

  sample() {
    const m = this.match, p = this.p, team = p.team, dir = team.dir;
    const coachM = this.coach?.mentality || 'equilibre';
    const attacking = m.possession === team.index;
    const pu = uOf(dir, p.pos.x);
    const add = (k, v, w = 1) => { this.acc[k][0] += v * w; this.acc[k][1] += w; };

    // Posture demandée par le coach.
    add('posture', (p.mentality || 'equilibre') === coachM ? 1 : 0);

    const opp = directOpponent(m, p);
    this.offBallChecks(opp);
    if (!attacking) {
      const busy = TASK_MODES.has(p.mode);
      if (!busy) {
        const ref = shapeTarget(m, p, { forceDefense: true, mentality: coachM });
        const d = dist(p.pos, ref);
        add('place', clamp(1 - (d - 3) / 12, 0, 1), 1);
        // Ligne défensive : trop bas = on couvre tout le monde ; trop haut = on se fait prendre dans le dos.
        const bu = uOf(dir, m.ball.x);
        if (p.slot.line === 'D' && bu > 25) {
          const dev = pu - team.tac.lineU;
          add('place', clamp(1 - (Math.abs(dev) - 2) / 8, 0, 1), 0.6);
        }
      }
      if (opp && !opp.sentOff) {
        const ou = uOf(dir, opp.pos.x);
        if (ou < 55) add('place', pu < ou + 0.5 ? 1 : 0, 0.8);
        if (this.coach?.tightMarking && ou < 52) add('tight', dist(p.pos, opp.pos) < 8 ? 1 : 0);
      }
    } else {
      const ref = shapeTarget(m, p, { forceAttack: true, mentality: coachM });
      const d = dist(p.pos, ref);
      if (m.ball.owner !== p && !TASK_MODES.has(p.mode) && !p.intent) add('place', clamp(1 - (d - 6) / 18, 0, 1), 0.5);
    }
  }

  // ------------------------------------------------------------ travail sans ballon

  /** Vérifications périodiques du travail défensif sans ballon. */
  offBallChecks(opp) {
    const m = this.match, p = this.p, dir = p.team.dir, now = m.time;
    const pu = uOf(dir, p.pos.x), bu = uOf(dir, m.ball.x);
    // Repli : revenir côté but du ballon dans les 10 s qui suivent une perte.
    const r = this.recov;
    if (r && !r.done) {
      if (pu < bu - 2) { r.done = true; this.note('defense', 0.15, 'Repli défensif efficace', null, { offBall: true }); }
      else if (now - r.t0 > 10) r.done = true;
    }
    // Vis-à-vis en possession : a-t-il progressé ?
    const vs = this.vsOpp;
    if (vs && !vs.done && opp) {
      const owner = m.ball.owner;
      if (owner !== opp || now - vs.t0 > 7) {
        vs.done = true;
        const ou = uOf(dir, opp.pos.x);
        const progress = vs.u0 - ou; // progression vers notre but
        if (vs.bad) return;
        if (progress < 4 && vs.close) this.note('defense', 0.1, `${short(opp)} contenu`, null, { offBall: true });
        else if (progress > 12) this.note('defense', -0.12, `${short(opp)} a pu filer`, null, { offBall: true });
      }
    }
  }

  onEvent(e) {
    const p = this.p, team = p.team, m = this.match;
    const me = e.player === p;
    const opp = directOpponent(m, p);
    const byOpp = opp && e.player === opp;
    const dir = team.dir;
    const pu = uOf(dir, p.pos.x), pv = vOf(dir, p.pos.y);
    // Décision balle au pied prise à l'instinct récemment ?
    const ballAuto = !!p.lastBallAuto && m.time - (p.lastBallAutoAt ?? -99) < 8;
    const intentAuto = !!p.intent?.auto;
    switch (e.type) {
      case 'possession_change':
        if (e.team !== team && pu > 50 && !p.sentOff) this.recov = { t0: m.time, done: false };
        break;
      case 'tackle':
        if (me) {
          if (e.won) this.note('defense', 0.35, 'Tacle réussi', e);
          else if (e.foul) { this.note('defense', -0.3, null, e, { auto: intentAuto }); this.fault('tacle fautif'); }
          else { this.note('defense', -0.25, 'Tacle manqué', e, { auto: intentAuto }); this.fault('tacle manqué'); }
        } else if (e.carrier === p && e.won) { this.note('ballon', -0.2, 'Ballon perdu sur un tacle', e, { auto: ballAuto }); this.fault('ballon perdu'); }
        if (e.won && e.player.team === team && this.vsOpp && !this.vsOpp.done && e.carrier === opp) this.vsOpp.done = true;
        break;
      case 'interception':
        if (me) this.note('defense', 0.3, 'Interception', e);
        else if (e.from === p) { this.note('ballon', -0.12, 'Passe interceptée', e, { auto: ballAuto }); this.fault('passe interceptée'); }
        if (this.farPost && !this.farPost.done && e.player.team === team) { this.farPost.done = true; this.note('defense', 0.1, 'Second poteau fermé', e, { offBall: true }); }
        break;
      case 'recovery': if (me) this.note('defense', 0.12, 'Ballon récupéré', e); break;
      case 'block': if (me) this.note('defense', 0.4, 'Tir contré', e); break;
      case 'clearance':
        if (me) this.note('defense', 0.12, 'Dégagement', e);
        if (this.farPost && !this.farPost.done && e.player.team === team) { this.farPost.done = true; if (!me) this.note('defense', 0.1, 'Second poteau fermé', e, { offBall: true }); }
        break;
      case 'header': if (me && pu < 20) this.note('defense', 0.08, null, e); break;
      case 'dribble':
        if (e.defender === p) {
          const u = uOf(p.team.dir, e.player.pos.x);
          if (e.success) { this.note('defense', -0.4 * (u < 30 ? 1.15 : u < 55 ? 0.8 : 0.45), `Éliminé par ${short(e.player)}`, e, { auto: intentAuto }); this.fault('éliminé en duel'); }
          else this.note('defense', 0.3, 'Duel gagné', e);
        } else if (me) this.note('ballon', e.success ? 0.15 : -0.15, e.success ? 'Dribble réussi' : 'Dribble raté', e, { auto: ballAuto });
        break;
      case 'pass_complete':
        if (me) this.note('ballon', e.kind === 'cross' ? 0.2 : 0.012, e.kind === 'cross' ? 'Centre réussi' : null, e);
        if (byOpp && e.kind === 'cross') { this.note('defense', -0.1, `Centre réussi de ${short(opp)}`, e); if (this.vsOpp) this.vsOpp.bad = true; }
        // Le vis-à-vis reçoit dans notre moitié : on mesure ce qu'il en fait.
        if (opp && e.receiver === opp && uOf(dir, opp.pos.x) < 55) {
          this.vsOpp = { t0: m.time, u0: uOf(dir, opp.pos.x), close: dist(p.pos, opp.pos) < 8, done: false, bad: false };
          if (dist(p.pos, opp.pos) > 20 && !p.intent && m.possession !== team.index) this.note('defense', -0.08, `${short(opp)} servi seul`, e, { offBall: true });
        }
        if (e.receiver?.team !== team && this.farPost && !this.farPost.done && e.kind === 'cross') this.farPost.done = true;
        break;
      case 'pass':
        if (me && e.kind === 'cross') this.note('ballon', -0.03, null, e);
        // Centre adverse depuis l'autre côté : suis-je au second poteau ?
        if (e.player.team !== team && e.kind === 'cross' && vOf(dir, e.player.pos.y) > 40) {
          this.farPost = pu < 14 && pv > 16 && pv < 36 ? { t0: m.time, done: false } : null;
        }
        break;
      case 'offside':
        if (e.player.team !== team && p.slot.line === 'D' && Math.abs(pu - team.tac.lineU) < 2.5) this.note('defense', 0.12, 'Hors-jeu provoqué : ligne tenue', e, { offBall: true });
        break;
      case 'shot':
        if (me) this.note('ballon', 0.05, null, e);
        if (e.keyPasser === p) this.note('ballon', 0.35, 'Passe clé', e);
        if (byOpp) { this.note('defense', -0.15, `Frappe de ${short(opp)}`, e); if (this.vsOpp) this.vsOpp.bad = true; }
        if (e.player.team !== team && this.recov && !this.recov.done && m.time - this.recov.t0 < 12 && pu > uOf(dir, e.player.pos.x)) {
          this.recov.done = true;
          this.note('defense', -0.2, 'Repli trop lent', e, { offBall: true, auto: intentAuto });
        }
        break;
      case 'foul':
        if (me) { this.note('defense', e.tactical ? -0.05 : -0.15, e.tactical ? 'Faute tactique' : 'Faute', e); if (!e.tactical) this.fault('faute'); }
        break;
      case 'penalty_awarded':
        if (e.offender === p) this.note('decisive', -0.8, 'Penalty concédé', e);
        break;
      case 'card':
        if (me) this.note('decisive', e.color === 'red' ? -2 : -0.4, e.color === 'red' ? 'Expulsion' : 'Carton jaune', e);
        break;
      case 'goal':
        if (e.team === team) {
          if (e.scorer === p && !e.ownGoal) this.note('decisive', 1.2, 'But !', e);
          if (e.assist === p) this.note('decisive', 0.8, 'Passe décisive', e);
        } else {
          if (e.ownGoal && e.scorer === p) this.note('decisive', -1, 'But contre son camp', e);
          const recent = this.recentFaults.filter((f) => m.time - f.time < 10);
          if (recent.length) this.note('decisive', -0.9, `Erreur menant au but (${recent[recent.length - 1].text})`, e, { auto: recent[recent.length - 1].auto });
          if (opp && (e.scorer === opp || e.assist === opp)) this.note('defense', -0.5, `${short(opp)} décisif`, e);
          this.recentFaults = [];
        }
        break;
      case 'situation_choice':
        // Seuls les choix de l'utilisateur comptent pour le respect des consignes.
        if (me && !e.auto && !e.silent) { this.acc.fit[0] += ((e.coach ?? 0) + 1) / 2; this.acc.fit[1] += 1; }
        break;
      case 'situation_outcome':
        if (me && e.good !== null && !e.neutral && !(e.auto && !e.good)) {
          const kind = e.situation === 'ON_BALL' || e.situation === 'OVERLAP' || e.situation === 'BOX_RUN' || e.situation === 'COUNTER' ? 'ballon' : 'defense';
          this.note(kind, e.good ? 0.05 : -0.05, null, e);
        }
        break;
      default: break;
    }
  }

  note(kind, delta, text, e, { auto = false, offBall = false } = {}) {
    if (delta < 0 && text) {
      const last = this.lastNeg[text];
      if (last != null && this.match.time - last < 5) return;
      this.lastNeg[text] = this.match.time;
    }
    // Petits gains répétés dans la même séquence (récupération, repli) : comptés une fois.
    if (delta > 0 && delta <= 0.2 && text) {
      const lp = (this.lastPos ||= {});
      if (lp[text] != null && this.match.time - lp[text] < 3) return;
      lp[text] = this.match.time;
    }
    // Conséquence négative d'une décision prise par l'IA (instinct) : atténuée.
    if (delta < 0 && auto) delta *= 0.5;
    this.pts[kind] += delta;
    if (kind in this.evid) this.evid[kind] += Math.abs(delta) >= 0.05 ? 1 : 0.25;
    if (text) {
      const h = { t: e?.t ?? this.match.clock(), delta: Math.round(delta * 100) / 100, text: auto && delta < 0 ? `${text} (instinct)` : text, kind, offBall };
      this.highlights.push(h);
      this.match.events.emit({ type: 'rating_note', t: h.t, player: this.p, delta: h.delta, text: h.text, kind, offBall });
    }
  }

  fault(text) { this.recentFaults.push({ time: this.match.time, text, auto: !!this.p.lastBallAuto || !!this.p.intent?.auto }); }

  // ------------------------------------------------------------ notes

  ratio(k, def = 0.75) {
    const [s, w] = this.acc[k];
    return w > 0 ? s / w : def;
  }

  /**
   * Temps joué, en fraction de 90 minutes simulées (0–1). V1 : les normes sont
   * exprimées par 90′ ; rapporter les points à la durée configurée pénalisait
   * les matchs courts (2×15′ : un tiers des actions pour la même norme).
   */
  get played() { return clamp(this.playTime / 5400, 0.02, 1); }

  /** Points normalisés → note 1–10 (6 = performance attendue, ±4 au maximum). */
  scale(kind) {
    const f = this.played;
    const { mean, sd } = FB_NORM?.[kind] || NORM[kind];
    const z = (this.pts[kind] - mean * f) / (sd * Math.sqrt(f));
    const s = clamp(6 + 3.6 * Math.tanh(z * 0.55), 1, 10);
    const ev = this.evid[kind] || 0;
    return 6 + (s - 6) * (ev / (ev + 1.5));
  }

  get subscores() {
    const style = this.p.team.opponent?.club?.style;
    const pn = FB_PLACEMENT_BY_STYLE[style] || RATIO_NORMS.FB?.placement;
    const placement = pn && this.acc.place[1] >= 4
      ? clamp(6 + 3.2 * Math.tanh(((this.ratio('place') - pn.mean) / Math.max(pn.sd, 0.05)) * 0.5), 1, 10)
      : clamp(10 * this.ratio('place', 0.75) - 1.6, 1, 10);
    const parts = [[this.ratio('posture', 1), 0.45]];
    if (this.coach?.tightMarking) parts.push([this.ratio('tight', 0.7), 0.25]);
    if (this.acc.fit[1] > 0) parts.push([this.ratio('fit', 0.6), 0.3]);
    const tw = parts.reduce((a, [, w]) => a + w, 0);
    const cons = parts.reduce((a, [x, w]) => a + x * w, 0) / tw;
    const consignes = clamp(10 * cons - 1.8, 1, 10);
    return { consignes, placement, defense: this.scale('defense'), ballon: this.scale('ballon') };
  }

  get rating() {
    const s = this.subscores;
    let base = 0;
    for (const k of Object.keys(WEIGHTS)) base += s[k] * WEIGHTS[k];
    // Tant que peu de temps a été joué, la note reste proche de 6.
    const w = clamp(this.playTime / (this.match.halfLength * 0.66), 0.15, 1);
    const r = 6 + (base - 6) * w + this.pts.decisive;
    return Math.round(clamp(r, 1, 10) * 10) / 10;
  }

  report() {
    const st = this.match.stats.player.get(this.p.id);
    const s = this.subscores;
    const round = (x) => Math.round(x * 10) / 10;
    const subscores = { consignes: round(s.consignes), placement: round(s.placement), defense: round(s.defense), ballon: round(s.ballon) };
    return {
      family: 'FB',
      rating: this.rating,
      subscores,
      axes: [['consignes', 'Consignes'], ['placement', 'Placement'], ['defense', 'Défense'], ['ballon', 'Ballon']].map(([key, label]) => ({ key, label, value: subscores[key] })),
      compliance: {
        posture: Math.round(this.ratio('posture', 1) * 100),
        tight: this.coach?.tightMarking ? Math.round(this.ratio('tight', 0) * 100) : null,
        decisions: this.acc.fit[1] ? Math.round(this.ratio('fit', 0.5) * 100) : null,
      },
      stats: st,
      highlights: this.highlights.slice(),
      timeline: this.timeline.slice(),
      minutes: Math.round((this.playTime / this.match.halfLength) * 45),
    };
  }
}
