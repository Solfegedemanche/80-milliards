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
import { uOf, vOf } from '../core/frame.js';
import { clamp, dist } from '../core/vec.js';
import { shapeTarget, directOpponent } from '../engine/tactics.js';

const TASK_MODES = new Set(['press', 'contain', 'cover', 'mark', 'chase', 'lunge', 'jockey', 'shepherd', 'counterpress',
  'track', 'cutlane', 'stayWinger', 'farpost', 'tackle', 'receive', 'save', 'claim']);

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
    this.highlights = [];
    this.recentFaults = [];   // erreurs récentes (pour « erreur menant à un but »)
    this.timeline = [];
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

  // ------------------------------------------------------------ événements

  note(kind, delta, text, e) {
    this.pts[kind] += delta;
    if (text) this.highlights.push({ t: e?.t ?? this.match.clock(), delta, text, kind });
  }

  fault(text) { this.recentFaults.push({ time: this.match.time, text }); }

  onEvent(e) {
    const p = this.p, team = p.team, m = this.match;
    const me = e.player === p;
    const opp = directOpponent(m, p);
    const byOpp = opp && e.player === opp;
    switch (e.type) {
      case 'tackle':
        if (me) {
          if (e.won) this.note('defense', 0.35, 'Tacle réussi', e);
          else if (e.foul) { this.note('defense', -0.3, null, e); this.fault('tacle fautif'); }
          else { this.note('defense', -0.25, 'Tacle manqué', e); this.fault('tacle manqué'); }
        } else if (e.carrier === p && e.won) { this.note('ballon', -0.2, 'Ballon perdu sur un tacle', e); this.fault('ballon perdu'); }
        break;
      case 'interception':
        if (me) this.note('defense', 0.3, 'Interception', e);
        else if (e.from === p) { this.note('ballon', -0.12, null, e); this.fault('passe interceptée'); }
        break;
      case 'recovery': if (me) this.note('defense', 0.12, null, e); break;
      case 'block': if (me) this.note('defense', 0.4, 'Tir contré', e); break;
      case 'clearance': if (me) this.note('defense', 0.12, null, e); break;
      case 'header': if (me && uOf(team.dir, p.pos.x) < 20) this.note('defense', 0.08, null, e); break;
      case 'dribble':
        if (e.defender === p) {
          if (e.success) { this.note('defense', -0.4, `Éliminé par ${e.player.name}`, e); this.fault('éliminé en duel'); }
          else this.note('defense', 0.3, 'Duel gagné', e);
        } else if (me) this.note('ballon', e.success ? 0.15 : -0.15, e.success ? 'Dribble réussi' : null, e);
        break;
      case 'pass_complete':
        if (me) this.note('ballon', e.kind === 'cross' ? 0.2 : 0.012, e.kind === 'cross' ? 'Centre réussi' : null, e);
        if (byOpp && e.kind === 'cross') this.note('defense', -0.1, null, e);
        break;
      case 'pass':
        if (me && e.kind === 'cross') this.note('ballon', -0.03, null, e);
        break;
      case 'shot':
        if (me) this.note('ballon', 0.05, null, e);
        if (e.keyPasser === p) this.note('ballon', 0.35, 'Passe clé', e);
        if (byOpp) this.note('defense', -0.15, `Frappe de ${opp.name}`, e);
        break;
      case 'foul':
        if (me) { this.note('defense', -0.15, null, e); this.fault('faute'); }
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
          if (recent.length) this.note('decisive', -0.9, `Erreur menant au but (${recent[recent.length - 1].text})`, e);
          if (opp && (e.scorer === opp || e.assist === opp)) this.note('defense', -0.5, `${opp.name} décisif`, e);
          this.recentFaults = [];
        }
        break;
      case 'situation_choice':
        if (me) {
          const w = e.silent ? 0.5 : 1;
          this.acc.fit[0] += ((e.coach ?? 0) + 1) / 2 * w;
          this.acc.fit[1] += w;
        }
        break;
      case 'situation_outcome':
        if (me && e.good !== null && !e.neutral) {
          const kind = e.situation === 'ON_BALL' || e.situation === 'OVERLAP' ? 'ballon' : 'defense';
          this.note(kind, e.good ? 0.05 : -0.05, null, e);
        }
        break;
      default: break;
    }
  }

  // ------------------------------------------------------------ notes

  ratio(k, def = 0.75) {
    const [s, w] = this.acc[k];
    return w > 0 ? s / w : def;
  }

  get subscores() {
    const placement = clamp(10 * this.ratio('place', 0.75) - 1.6, 1, 10);
    const parts = [[this.ratio('posture', 1), 0.45]];
    if (this.coach?.tightMarking) parts.push([this.ratio('tight', 0.7), 0.25]);
    parts.push([this.ratio('fit', 0.6), 0.3]);
    const tw = parts.reduce((a, [, w]) => a + w, 0);
    const cons = parts.reduce((a, [x, w]) => a + x * w, 0) / tw;
    const consignes = clamp(10 * cons - 1.8, 1, 10);
    const defense = clamp(6 + this.pts.defense, 1, 10);
    const ballon = clamp(6.3 + this.pts.ballon, 1, 10);
    return { consignes, placement, defense, ballon };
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
    return {
      rating: this.rating,
      subscores: { consignes: round(s.consignes), placement: round(s.placement), defense: round(s.defense), ballon: round(s.ballon) },
      compliance: {
        posture: Math.round(this.ratio('posture', 1) * 100),
        tight: this.coach?.tightMarking ? Math.round(this.ratio('tight', 0) * 100) : null,
        decisions: Math.round(this.ratio('fit', 0.5) * 100),
      },
      stats: st,
      highlights: this.highlights.slice(),
      timeline: this.timeline.slice(),
      minutes: Math.round((this.playTime / this.match.halfLength) * 45),
    };
  }
}
