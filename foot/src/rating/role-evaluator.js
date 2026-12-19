// Évaluation individuelle propre au poste (V1).
//
// Chaque poste est jugé sur ses propres critères, mesurés pendant la
// simulation (aucune note n'est tirée au hasard) :
//  - Gardien    : Arrêts (buts évités au regard des xG cadrés), Surface
//                 (centres captés ou boxés, sorties), Placement (position sur
//                 la bissectrice ballon-but), Relance.
//  - Central    : Duels, Lecture (interceptions, contres, hors-jeu provoqués,
//                 sorties réussies), Placement (ligne, côté but), Relance.
//  - Milieux    : Récupération, Distribution (passes, passes qui font avancer,
//                 pertes), Projection / Création, Placement.
//  - Ailier     : Percussion, Création, Finition, Repli.
//  - Attaquant  : Finition (buts au regard des xG), Appels (réceptions dans la
//                 surface ou dans le dos, hors-jeu), Jeu en appui (remises,
//                 ballons conservés), Pressing.
// Comme pour le latéral (evaluator.js) : un choix pris à l'instinct ne compte
// pas dans le respect des consignes et ses conséquences négatives sont
// atténuées ; les points sont normalisés par le temps joué (normes mesurées
// sur des matchs IA, voir rating/norms.js).
import { uOf, vOf, ownGoal } from '../core/frame.js';
import { clamp, dist } from '../core/vec.js';
import { pressureAt } from '../engine/analysis.js';
import { shapeTarget } from '../engine/tactics.js';
import { familyOf } from '../roles/roles.js';
import { rivalOf } from '../roles/briefing.js';
import { ROLE_NORMS, RATIO_NORMS } from './norms.js';

const short = (p) => p.name.split(' ').slice(-1)[0];

/** Axes de chaque famille : clé, libellé, type (points normalisés ou ratio échantillonné), poids. */
export const ROLE_AXES = {
  GK: [['arrets', 'Arrêts', 'pts', 0.34], ['surface', 'Surface', 'pts', 0.22], ['placement', 'Placement', 'ratio', 0.24], ['relance', 'Relance', 'pts', 0.2]],
  CB: [['duels', 'Duels', 'pts', 0.3], ['lecture', 'Lecture du jeu', 'pts', 0.25], ['placement', 'Placement', 'ratio', 0.27], ['relance', 'Relance', 'pts', 0.18]],
  DM: [['recup', 'Récupération', 'pts', 0.3], ['distribution', 'Distribution', 'pts', 0.28], ['placement', 'Placement', 'ratio', 0.27], ['consignes', 'Consignes', 'ratio', 0.15]],
  CM: [['recup', 'Récupération', 'pts', 0.24], ['distribution', 'Distribution', 'pts', 0.28], ['projection', 'Projection', 'pts', 0.26], ['placement', 'Placement', 'ratio', 0.22]],
  AM: [['creation', 'Création', 'pts', 0.34], ['finition', 'Finition', 'pts', 0.26], ['mouvement', 'Mouvement', 'ratio', 0.2], ['pressing', 'Pressing', 'pts', 0.2]],
  W: [['percussion', 'Percussion', 'pts', 0.3], ['creation', 'Création', 'pts', 0.26], ['finition', 'Finition', 'pts', 0.22], ['repli', 'Repli', 'pts', 0.22]],
  ST: [['finition', 'Finition', 'pts', 0.36], ['appels', 'Appels', 'pts', 0.24], ['appui', 'Jeu en appui', 'pts', 0.2], ['pressing', 'Pressing', 'pts', 0.2]],
};

const TASK_MODES = new Set(['press', 'contain', 'cover', 'mark', 'chase', 'lunge', 'jockey', 'shepherd', 'counterpress', 'track', 'cutlane',
  'tackle', 'receive', 'save', 'claim', 'rush', 'smother', 'narrow', 'gkline', 'sweep', 'gkedge', 'stepout', 'zone', 'holdline', 'screen',
  'support', 'boxrun', 'edge', 'run', 'pocket', 'width', 'counterReady', 'pin', 'call', 'goto', 'foul', 'giveandgo', 'recover']);

const blankRole = () => ({ xgFaced: 0, onTargetFaced: 0, conceded: 0, claims: 0, punches: 0, smothers: 0, smotherTries: 0, sweeps: 0,
  aerials: 0, progressive: 0, boxTouches: 0, offsides: 0, recoveriesHigh: 0, xg: 0, keyPasses: 0, layoffs: 0 });

export class RoleEvaluator {
  constructor(match, player, { coach = null, sampleEvery = 0.5 } = {}) {
    this.match = match;
    this.p = player;
    this.coach = coach;
    this.family = familyOf(player);
    this.axes = ROLE_AXES[this.family];
    this.sampleEvery = sampleEvery;
    this.nextSample = 0;
    this.playTime = 0;
    this.acc = { placement: [0, 0], mouvement: [0, 0], posture: [0, 0], fit: [0, 0] };
    this.pts = { decisive: 0 };
    this.evid = {};   // V1.2 : nombre d'occasions réelles de contribuer, par axe
    this.lastNeg = {}; // V1.2 : une même séquence n'est pénalisée qu'une fois
    for (const [k, , kind] of this.axes) if (kind === 'pts') { this.pts[k] = 0; this.evid[k] = 0; }
    this.role = blankRole();
    this.highlights = [];
    this.recentFaults = [];
    this.timeline = [];
    this.lastPassU = null;
    this.rival = rivalOf(match, player);
    match.addHook((m, dt) => this.tick(dt));
    match.events.on('*', (e) => this.onEvent(e));
  }

  tick(dt) {
    const m = this.match, p = this.p;
    if (m.phase !== 'play' || p.sentOff) return;
    this.playTime += dt;
    if (m.time < this.nextSample) return;
    this.nextSample = m.time + this.sampleEvery;
    this.sample();
    if (this.timeline.length === 0 || m.clock() - this.timeline[this.timeline.length - 1].t >= 1) this.timeline.push({ t: m.clock(), r: this.rating });
  }

  add(k, v, w = 1) { if (this.acc[k]) { this.acc[k][0] += v * w; this.acc[k][1] += w; } }

  sample() {
    const m = this.match, p = this.p, team = p.team, dir = team.dir;
    const coachM = this.coach?.mentality || 'equilibre';
    this.add('posture', (p.mentality || 'equilibre') === coachM ? 1 : 0);
    const attacking = m.possession === team.index;
    const busy = TASK_MODES.has(p.mode) || !!p.intent;
    const pu = uOf(dir, p.pos.x);
    const bu = uOf(dir, m.ball.x);
    const fam = this.family;
    if (fam === 'GK') {
      if (!attacking && bu < 52 && !busy && !m.ball.inHands) {
        const g = ownGoal(dir);
        const db = dist(g, m.ball);
        const k = clamp(db * 0.12, 1.5, 6) / Math.max(1, db);
        const ideal = { x: g.x + (m.ball.x - g.x) * k, y: g.y + (m.ball.y - g.y) * k };
        this.add('placement', clamp(1 - (dist(p.pos, ideal) - 1.5) / 6, 0, 1));
      }
      if (!attacking && bu > 52) this.add('placement', pu > 6 && pu < 22 ? 1 : 0.6, 0.3); // gardien avancé quand le jeu est loin
      return;
    }
    if (!attacking) {
      if (!busy) {
        const ref = shapeTarget(m, p, { forceDefense: true, mentality: coachM });
        this.add('placement', clamp(1 - (dist(p.pos, ref) - 3) / 12, 0, 1));
        if (fam === 'CB' && bu > 25) this.add('placement', clamp(1 - (Math.abs(pu - team.tac.lineU) - 2) / 8, 0, 1), 0.6);
        if (fam === 'DM') this.add('placement', pu < bu ? 1 : 0.3, 0.5);
      }
      const r = this.rival;
      if (r && !r.sentOff && (fam === 'CB' || fam === 'DM')) {
        const ru = uOf(dir, r.pos.x);
        if (ru < 55) this.add('placement', pu < ru + 0.5 ? 1 : 0, 0.7);
      }
    } else if (m.ball.owner !== p) {
      // Disponibilité : espace autour de soi et position utile.
      let space = 12;
      for (const o of team.opponent.active) space = Math.min(space, dist(o.pos, p.pos));
      const avail = clamp((space - 2) / 6, 0, 1);
      if (fam === 'AM') this.add('mouvement', avail * (pu > bu ? 1 : 0.5));
      else if (!busy) {
        const ref = shapeTarget(m, p, { forceAttack: true, mentality: coachM });
        this.add('placement', clamp(1 - (dist(p.pos, ref) - 6) / 18, 0, 1), 0.5);
      }
      if (fam === 'AM' || fam === 'ST' || fam === 'W') this.add('mouvement', fam === 'ST' ? (team.tac.offsideU - pu < 7 ? 1 : 0.4) * (0.5 + 0.5 * avail) : avail, 0.5);
    }
  }

  onEvent(e) {
    const p = this.p, team = p.team, m = this.match, dir = team.dir;
    const me = e.player === p;
    const fam = this.family;
    const pu = uOf(dir, p.pos.x);
    const ballAuto = !!p.lastBallAuto && m.time - (p.lastBallAutoAt ?? -99) < 8;
    const intentAuto = !!p.intent?.auto;
    const R = this.role;
    const has = (k) => k in this.pts;
    const N = (k, d, txt, opts) => { if (has(k)) this.note(k, d, txt, e, opts); };
    const recupAxis = fam === 'CB' ? 'duels' : fam === 'W' ? 'repli' : fam === 'ST' || fam === 'AM' ? 'pressing' : 'recup';
    // V1.2 : la conséquence d'un duel perdu dépend de la zone (près de notre but : grave ;
    // en pressing haut : bien moins coûteux).
    const zw = (q) => { const u = q ? uOf(dir, q.pos.x) : pu; return u < 30 ? 1.15 : u < 55 ? 0.8 : 0.45; };
    switch (e.type) {
      // ---------------- gardien
      case 'shot':
        if (e.player.team !== team && fam === 'GK') R.xgFaced += e.xg || 0;
        if (me) { R.xg += e.xg || 0; N('finition', 0.08 + (e.xg || 0) * 0.6, null); if (pu > 84) R.boxTouches++; }
        if (e.keyPasser === p) { R.keyPasses++; N('creation', 0.35, 'Passe clé'); N('projection', 0.25, 'Passe clé'); N('distribution', 0.2, null); }
        break;
      case 'shot_on_target':
        if (e.player.team !== team && fam === 'GK') R.onTargetFaced++;
        if (me) N('finition', 0.1, null);
        break;
      case 'save':
        if (me) { N('arrets', 0.25 + (e.caught ? 0.05 : 0), e.caught ? 'Arrêt, ballon capté' : 'Arrêt'); }
        break;
      case 'smother':
        if (me) { R.smotherTries++; if (e.won) { R.smothers++; N('surface', 0.45, 'Sortie dans les pieds'); } else { N('surface', -0.35, 'Sortie manquée', { auto: intentAuto }); this.fault('sortie manquée'); } }
        break;
      case 'clearance':
        if (me && e.punch) { R.punches++; N('surface', 0.2, 'Ballon repoussé aux poings'); }
        else if (me) { if (e.header) R.aerials++; N('duels', e.header ? 0.15 : 0.08, e.header && pu < 20 ? 'Duel aérien gagné' : null); N('surface', 0.05, null); N('recup', 0.05, null); N('repli', 0.05, null); }
        break;
      case 'keeper_beaten':
        if (me && !e.isShot) { N('surface', -0.3, e.punch ? 'Sortie aux poings manquée' : 'Sortie aérienne manquée', { auto: intentAuto }); this.fault('sortie aérienne'); }
        break;
      case 'touch':
        if (me && fam === 'GK' && e.how === 'catch' && m.ball.flight == null) {
          const lastPass = m.events.log.slice(-6).find((x) => x.type === 'pass' && x.kind === 'cross' && x.player.team !== team);
          if (lastPass) { R.claims++; N('surface', 0.3, 'Centre capté'); }
        }
        if (me && uOf(dir, p.pos.x) > 88 && Math.abs(vOf(dir, p.pos.y) - 34) < 20) { R.boxTouches++; N('appels', 0.12, null); }
        break;
      case 'goal':
        if (e.team === team) {
          if (e.scorer === p && !e.ownGoal) this.note('decisive', 1.2, 'But !', e);
          if (e.assist === p) this.note('decisive', 0.8, 'Passe décisive', e);
        } else {
          this.concededOnPitch = (this.concededOnPitch || 0) + 1;
          if (fam === 'GK') { R.conceded++; N('arrets', -0.35, null); }
          if (e.ownGoal && e.scorer === p) this.note('decisive', -1, 'But contre son camp', e);
          const recent = this.recentFaults.filter((f) => m.time - f.time < 10);
          if (recent.length) this.note('decisive', -0.9, `Erreur menant au but (${recent[recent.length - 1].text})`, e, { auto: recent[recent.length - 1].auto });
          if (this.rival && (e.scorer === this.rival || e.assist === this.rival) && (fam === 'CB' || fam === 'DM')) this.note(fam === 'CB' ? 'duels' : 'recup', -0.4, `${short(this.rival)} décisif`, e);
          this.recentFaults = [];
        }
        break;
      // ---------------- défense
      case 'tackle':
        if (me) {
          if (e.won) N(recupAxis, 0.35, 'Tacle réussi');
          else if (e.foul) { N(recupAxis, -0.3 * zw(e.carrier), null, { auto: intentAuto }); this.fault('tacle fautif'); }
          else { N(recupAxis, -0.25 * zw(e.carrier), 'Tacle manqué', { auto: intentAuto }); this.fault('tacle manqué'); }
          if (e.won && uOf(dir, e.carrier.pos.x) > 60) R.recoveriesHigh++;
        } else if (e.carrier === p && e.won) {
          const k = fam === 'ST' ? 'appui' : fam === 'W' ? 'percussion' : fam === 'GK' || fam === 'CB' ? 'relance' : fam === 'AM' ? 'creation' : 'distribution';
          N(k, -0.2, 'Ballon perdu sur un tacle', { auto: ballAuto }); this.fault('ballon perdu');
        }
        break;
      case 'interception':
        if (me) { N(fam === 'CB' ? 'lecture' : recupAxis, 0.3, 'Interception'); if (pu > 60) R.recoveriesHigh++; }
        else if (e.from === p) {
          const k = fam === 'ST' ? 'appui' : fam === 'GK' || fam === 'CB' ? 'relance' : fam === 'W' || fam === 'AM' ? 'creation' : 'distribution';
          N(k, -0.12, 'Passe interceptée', { auto: ballAuto }); this.fault('passe interceptée');
        }
        break;
      case 'recovery': if (me) { N(fam === 'CB' ? 'lecture' : recupAxis, 0.12, 'Ballon récupéré'); if (pu > 60) R.recoveriesHigh++; } break;
      case 'block': if (me) N(fam === 'CB' ? 'lecture' : recupAxis, 0.4, 'Tir contré'); break;
      case 'dribble':
        if (e.defender === p) {
          if (e.success) { N(recupAxis, -0.4 * zw(e.player), `Éliminé par ${short(e.player)}`, { auto: intentAuto }); this.fault('éliminé en duel'); }
          else N(recupAxis, 0.3, 'Duel gagné');
        } else if (me) {
          N('percussion', e.success ? 0.25 : -0.12, e.success ? 'Dribble réussi' : 'Dribble raté', { auto: ballAuto });
          N('creation', e.success ? 0.12 : -0.08, null, { auto: ballAuto });
          N('appui', e.success ? 0.1 : -0.1, null, { auto: ballAuto });
          N('distribution', e.success ? 0.06 : -0.08, null, { auto: ballAuto });
        }
        break;
      case 'offside':
        if (me) { R.offsides++; N('appels', -0.15, 'Hors-jeu', { auto: intentAuto }); }
        else if (e.player.team !== team && fam === 'CB' && Math.abs(pu - team.tac.lineU) < 2.5) N('lecture', 0.15, 'Hors-jeu provoqué');
        break;
      case 'header':
        if (me) { R.aerials++; N('finition', 0.05, null); N('duels', 0.08, null); }
        break;
      // ---------------- ballon
      case 'pass':
        if (me) this.lastPassU = pu;
        break;
      case 'pass_complete': {
        if (e.receiver === p && e.player !== p) {
          const ru = uOf(dir, p.pos.x);
          if (ru > 84) N('appels', 0.15, null);
          else if (ru > team.tac.offsideU - 8) N('appels', 0.08, null);
          if (fam === 'AM' || fam === 'ST') this.add('mouvement', 1, 0.5);
        }
        if (!me) break;
        const ru = uOf(dir, e.receiver.pos.x);
        const prog = this.lastPassU != null ? ru - this.lastPassU : 0;
        if (prog > 10) R.progressive++;
        const press = pressureAt(p.pos, team.opponent.active);
        const base = 0.012 + (prog > 10 ? 0.05 : 0) + (press > 0.5 ? 0.02 : 0);
        if (e.kind === 'cross') { N('percussion', 0.2, 'Centre réussi'); N('creation', 0.12, null); }
        N('relance', base + (fam === 'GK' && prog > 35 ? 0.04 : 0), null);
        N('distribution', base, prog > 18 ? 'Passe qui casse une ligne' : null);
        N('creation', ru > 80 ? 0.06 : 0.008, null);
        N('appui', prog < 0 && press > 0.35 ? 0.06 : 0.01, null);
        if (fam === 'ST' && prog < 0) R.layoffs++;
        N('projection', ru > 80 ? 0.04 : 0, null);
        break;
      }
      case 'foul':
        if (me) { this.note(recupAxis in this.pts ? recupAxis : this.axes[0][0], e.tactical ? -0.05 : -0.15, e.tactical ? 'Faute tactique' : 'Faute', e); if (!e.tactical) this.fault('faute'); }
        break;
      case 'penalty_awarded':
        if (e.offender === p) this.note('decisive', -0.8, 'Penalty concédé', e);
        break;
      case 'card':
        if (me) this.note('decisive', e.color === 'red' ? -2 : -0.4, e.color === 'red' ? 'Expulsion' : 'Carton jaune', e);
        break;
      case 'situation_choice':
        if (me && !e.auto && !e.silent) { this.acc.fit[0] += ((e.coach ?? 0) + 1) / 2; this.acc.fit[1] += 1; }
        break;
      case 'situation_outcome':
        if (me && e.good !== null && !e.neutral && !(e.auto && !e.good)) {
          const k = this.axes.find(([, , kind]) => kind === 'pts')[0];
          this.note(k, e.good ? 0.05 : -0.05, null, e);
        }
        break;
      default: break;
    }
  }

  note(kind, delta, text, e, { auto = false, offBall = false } = {}) {
    if (!(kind in this.pts)) return;
    // V1.2 : une même faute nommée, dans la même séquence (5 s), n'est comptée qu'une fois.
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

  ratio(k, def = 0.75) { const [s, w] = this.acc[k] || [0, 0]; return w > 0 ? s / w : def; }

  /** Temps joué, en fraction d'un match de 90 minutes simulées (les normes sont exprimées par 90′). */
  get played() { return clamp(this.playTime / 5400, 0.02, 1); }

  scale(kind) {
    const f = this.played;
    const n = ROLE_NORMS[this.family]?.[kind] || { mean: 0.5, sd: 0.6 };
    let raw = this.pts[kind];
    // Gardien : buts évités au regard des xG cadrés subis.
    if (this.family === 'GK' && kind === 'arrets') raw += (this.role.xgFaced - this.role.conceded) * 0.8;
    const z = (raw - n.mean * f) / (n.sd * Math.sqrt(f));
    const s = clamp(6 + 3.6 * Math.tanh(z * 0.55), 1, 10);
    // V1.2 : peu sollicité ≠ mauvais. La note d'un axe ne s'écarte de 6 qu'à
    // proportion des occasions réelles de contribuer (actions notées).
    let ev = this.evid[kind] || 0;
    if (this.family === 'GK' && kind === 'arrets') ev += this.role.onTargetFaced + this.role.conceded;
    return 6 + (s - 6) * (ev / (ev + 1.5));
  }

  /**
   * V1.2 : ratio échantillonné (placement, mouvement) rapporté à sa norme
   * mesurée dans les mêmes conditions de jeu (tools/calibrate-v12.mjs).
   */
  scaleRatio(k) {
    const n = RATIO_NORMS[this.family]?.[k];
    const [, w] = this.acc[k] || [0, 0];
    if (!n || w < 4) return n ? 6 : clamp(10 * this.ratio(k, 0.72) - 1.6, 1, 10);
    // Écart-type plancher : la dispersion mesurée entre matchs IA est étroite ;
    // un écart de placement réel doit compter sans faire basculer la note.
    const z = (this.ratio(k) - n.mean) / Math.max(n.sd, 0.05);
    return clamp(6 + 3.2 * Math.tanh(z * 0.5), 1, 10);
  }

  consignesScore() {
    const parts = [[this.ratio('posture', 1), 0.55]];
    if (this.acc.fit[1] > 0) parts.push([this.ratio('fit', 0.6), 0.45]);
    const tw = parts.reduce((a, [, w]) => a + w, 0);
    return clamp(10 * (parts.reduce((a, [x, w]) => a + x * w, 0) / tw) - 1.8, 1, 10);
  }

  get subscores() {
    const s = {};
    for (const [k, , kind] of this.axes) {
      if (kind === 'pts') s[k] = this.scale(k);
      else if (k === 'consignes') s[k] = this.consignesScore();
      else s[k] = this.scaleRatio(k);
    }
    return s;
  }

  get rating() {
    const s = this.subscores;
    let base = 0;
    for (const [k, , , w] of this.axes) base += s[k] * w;
    // Le respect des consignes pèse sur tous les postes (sauf s'il est déjà un axe).
    if (!('consignes' in s)) base = base * 0.88 + this.consignesScore() * 0.12;
    const w = clamp(this.playTime / (this.match.halfLength * 0.66), 0.15, 1);
    return Math.round(clamp(6 + (base - 6) * w + this.pts.decisive + this.cleanSheetBonus(), 1, 10) * 10) / 10;
  }

  /** V1.2 : défendre sans encaisser compte, même sans action spectaculaire. */
  cleanSheetBonus() {
    const B = { GK: 0.45, CB: 0.3, DM: 0.15 }[this.family] || 0;
    if (!B || this.role.conceded > 0 && this.family === 'GK') return 0;
    const conceded = this.concededOnPitch ?? 0;
    if (conceded > 0) return 0;
    return B * clamp((this.playTime / (this.match.halfLength * 2) - 0.5) * 2, 0, 1);
  }

  report() {
    const st = this.match.stats.player.get(this.p.id);
    const s = this.subscores;
    const round = (x) => Math.round(x * 10) / 10;
    const subscores = {};
    for (const k of Object.keys(s)) subscores[k] = round(s[k]);
    return {
      family: this.family,
      rating: this.rating,
      subscores,
      axes: this.axes.map(([k, label]) => ({ key: k, label, value: subscores[k] })),
      compliance: { posture: Math.round(this.ratio('posture', 1) * 100), tight: null, decisions: this.acc.fit[1] ? Math.round(this.ratio('fit', 0.5) * 100) : null },
      stats: st,
      roleStats: { ...this.role, xgFaced: Math.round(this.role.xgFaced * 100) / 100, xg: Math.round(this.role.xg * 100) / 100 },
      highlights: this.highlights.slice(),
      timeline: this.timeline.slice(),
      minutes: Math.round((this.playTime / this.match.halfLength) * 45),
    };
  }
}
