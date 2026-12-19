// Directeur de situations interactives.
//
// Il observe le match du point de vue du joueur incarné et, lorsqu'une
// situation de jeu réelle se présente (duel, dédoublement possible,
// transition, appel adverse, centre côté opposé, ballon dans les pieds),
// il suspend la simulation et propose des choix. Chaque choix se traduit en
// intention moteur (p.intent) ou en action réelle (passe, tacle…), dont les
// conséquences sont ensuite suivies et racontées.
//
// Rien n'est scripté : les situations ne sont détectées qu'à partir de l'état
// courant de la simulation et l'issue dépend entièrement du moteur.
import { uOf, vOf, toWorld } from '../core/frame.js';
import { clamp, dist } from '../core/vec.js';
import { executeOption } from '../engine/ai/onball.js';
import { directOpponent } from '../engine/tactics.js';
import { pressureAt } from '../engine/analysis.js';
import { intentPlan, instinctOption, INTENTS } from './human-controller.js';

export const LEVELS = {
  off: { label: 'Aucune', gapOff: Infinity, gapOn: Infinity },
  key: { label: 'Clés', gapOff: 24, gapOn: 14 },
  all: { label: 'Fréquentes', gapOff: 9, gapOn: 4 },
};

const pct = (x) => `${Math.round(clamp(x, 0, 1) * 100)} %`;

export class SituationDirector {
  /**
   * @param {Match} match
   * @param {Player} player  joueur incarné
   * @param {object} opts
   *   level   : 'off' | 'key' | 'all'
   *   coach   : consignes du coach (coachBriefing)
   *   headless: résolution automatique (tests) — aucune pause réelle
   *   timeLimit: secondes (temps réel) pour décider, géré par l'interface
   */
  constructor(match, player, { level = 'key', coach = null, headless = false, timeLimit = 8 } = {}) {
    this.match = match;
    this.p = player;
    this.level = level;
    this.coach = coach;
    this.headless = headless;
    this.timeLimit = timeLimit;
    this.pending = null;
    this.history = [];
    this.watch = null;
    this.lastOff = -1e9;
    this.lastOn = -1e9;
    this.seenKeys = new Set();
    this.transitionAt = null;
    this.listeners = { prompt: [], resolve: [], outcome: [] };
    this.seq = 0;
    player.controller.director = this;
    match.addHook(() => this.tick());
    match.events.on('*', (e) => this.onEvent(e));
    if (headless) match.autoResolve = () => this.resolve(this.pending?.defaultId, { auto: true });
  }

  on(kind, fn) { this.listeners[kind].push(fn); }
  emitL(kind, x) { for (const f of this.listeners[kind]) f(x); }

  get interactive() { return this.level !== 'off'; }

  // ------------------------------------------------------------ détection

  tick() {
    const m = this.match, p = this.p;
    if (this.watch && m.time > this.watch.until) this.closeWatch(null);
    if (this.pending || m.phase !== 'play' || p.sentOff || m.paused) return;
    if (p.intent && p.intent.until > m.time) return;
    if (m.ball.owner === p) return;
    const sit = this.detect();
    if (!sit) return;
    this.seenKeys.add(sit.key);
    const gap = LEVELS[this.level].gapOff;
    if (!this.interactive || m.time - this.lastOff < gap) {
      // Pas de pause : le joueur agit à l'instinct.
      this.apply(sit, sit.options.find((o) => o.id === sit.defaultId), { auto: true, silent: true });
      return;
    }
    this.lastOff = m.time;
    this.prompt(sit);
  }

  detect() {
    const m = this.match, p = this.p, team = p.team, dir = team.dir;
    const ball = m.ball, now = m.time;
    const U = (q) => uOf(dir, q.x), V = (q) => vOf(dir, q.y);
    const pu = U(p.pos), pv = V(p.pos);
    const c = ball.owner;
    if (p.stunUntil > now) return null;

    // Transition : on vient de perdre le ballon alors que je suis haut.
    if (this.transitionAt != null) {
      const t0 = this.transitionAt;
      this.transitionAt = null;
      if (now - t0 < 1.5 && c && c.team !== team && pu > 50) return this.buildTransition(c);
    }
    if (!c || ball.inHands) return null;

    if (c.team !== team) {
      const key = `${c.id}:${c.ballSince?.toFixed(2)}`;
      const cu = U(c.pos), cv = V(c.pos);
      const d = dist(p.pos, c.pos);
      // Duel dans mon couloir.
      if (cu < 55 && cv < 28 && d > 2.2 && d < 9.5 && pu < cu + 1 && !this.seenKeys.has('duel' + key)) {
        return this.buildDuel(c, 'duel' + key);
      }
      // Centre adverse venant du côté opposé.
      if (cu < 32 && cv > 44 && pv < 32 && !this.seenKeys.has('far' + key)) return this.buildFarSide(c, 'far' + key);
      // Appel en profondeur dans mon couloir.
      if (cu > 38 && cu < 78 && p.slot.line === 'D') {
        for (const o of team.opponent.active) {
          if (o === c || !(o.runUntil > now)) continue;
          const ou = U(o.pos), ov = V(o.pos);
          if (ov < 30 && ou > team.tac.lineU - 3 && ou < team.tac.lineU + 14 && dist(p.pos, o.pos) < 15) {
            const k = 'depth' + o.id + ':' + o.runUntil.toFixed(1);
            if (!this.seenKeys.has(k)) return this.buildDepth(c, o, k);
          }
        }
      }
      return null;
    }
    if (c !== p) {
      // Dédoublement possible.
      const cu = U(c.pos), cv = V(c.pos);
      const held = now - (c.ballSince ?? now);
      const key = 'ovl' + c.id + ':' + c.ballSince?.toFixed(2);
      if (cu > 38 && cu < 88 && cv < 24 && pu < cu - 1 && dist(p.pos, c.pos) < 28 && held > 0.6 && !this.seenKeys.has(key)) {
        return this.buildOverlap(c, key);
      }
    }
    return null;
  }

  coachFit(id, table) {
    const f = this.coach?.focus || 'balance';
    return table[f]?.[id] ?? 0;
  }

  /** Aperçu (flèche) de l'intention, calculé avec le vrai plan moteur. */
  previewIntent(kind, target) {
    const p = this.p;
    const plan = intentPlan(this.match, p, { kind, target, until: this.match.time + 1, preview: true });
    if (!plan) return null;
    return { arrows: [{ from: { ...p.pos }, to: plan.target, color: '#7cf0c5', dash: kind === 'track' || kind === 'holdline' ? [5, 5] : null }] };
  }

  mkOption(id, extra, coachTable, target = null) {
    return {
      id,
      kind: 'intent',
      intent: id,
      target,
      label: extra.label || INTENTS[id].label,
      desc: extra.desc,
      risk: extra.risk ?? null,
      tag: INTENTS[id].tag,
      coach: this.coachFit(id, coachTable),
      duration: extra.duration ?? 4,
      preview: extra.preview === false ? null : this.previewIntentSafe(id, target),
    };
  }

  previewIntentSafe(id, target) {
    // Les intentions de tacle déclenchent l'action si on est au contact : pas d'aperçu « actif ».
    if (id === 'lunge') {
      const c = this.match.ball.owner;
      return c ? { arrows: [{ from: { ...this.p.pos }, to: { ...c.pos }, color: '#ff7a6b' }] } : null;
    }
    // Empêche tout tacle pendant le calcul d'aperçu (le plan d'intention peut déclencher l'action).
    const save = this.p.tackleCdUntil;
    this.p.tackleCdUntil = Infinity;
    const r = this.previewIntent(id, target);
    this.p.tackleCdUntil = save;
    return r;
  }

  buildDuel(c, key) {
    const p = this.p;
    const pWin = clamp(0.56 + (p.attrs.tackling - c.attrs.dribbling) * 0.006 + (c.controlUntil > this.match.time ? 0.16 : 0), 0.15, 0.9);
    const table = { cover: { jockey: 1, shepherd: 1, lunge: -1 }, balance: { lunge: 0, jockey: 0.5, shepherd: 0.5 }, support: {} };
    const options = [
      this.mkOption('lunge', { label: 'Tacler', desc: `Aller au contact et jouer le ballon. Réussite estimée ${pct(pWin * 0.92)}, faute possible.`, risk: 1 - pWin * 0.92, duration: 2.5 }, table),
      this.mkOption('jockey', { label: 'Temporiser', desc: 'Rester debout, freiner l’attaquant et attendre l’erreur ou le soutien.', risk: 0.25, duration: 4 }, table),
      this.mkOption('shepherd', { label: 'Orienter vers l’extérieur', desc: 'Fermer l’axe et pousser l’ailier vers la ligne de touche.', risk: 0.3, duration: 4 }, table),
    ];
    const aggr = p.attrs.aggression, pos = p.attrs.positioning;
    const def = c.controlUntil > this.match.time && aggr > 55 ? 'lunge' : pos > 62 ? 'shepherd' : 'jockey';
    return { type: 'DUEL_1V1', key, title: 'Duel dans votre couloir', text: `${c.name} vous fait face balle au pied.`, options, defaultId: def, focus: c };
  }

  buildOverlap(c, key) {
    const p = this.p;
    const table = { support: { overlap: 1, underlap: 1, support: -1 }, cover: { overlap: -1, underlap: -1, support: 1 }, balance: {} };
    const options = [
      this.mkOption('overlap', { label: 'Dédoubler', desc: `Prendre le couloir à pleine vitesse dans le dos de ${c.name}.`, risk: 0.45, duration: 6 }, table),
      this.mkOption('underlap', { label: 'Appel intérieur', desc: 'Attaquer le demi-espace entre le latéral et le central adverses.', risk: 0.5, duration: 5 }, table),
      this.mkOption('support', { label: 'Rester en soutien', desc: 'Solution de passe en retrait, couloir protégé en cas de perte.', risk: 0.1, duration: 5 }, table),
    ];
    const m = p.mentality || 'equilibre';
    const def = m === 'offensif' ? 'overlap' : m === 'prudent' ? 'support' : (p.stamina > 0.55 && this.match.rng.chance(0.5) ? 'overlap' : 'support');
    return { type: 'OVERLAP', key, title: 'L’équipe s’installe à gauche', text: `${c.name} a le ballon dans votre couloir.`, options, defaultId: def, focus: c };
  }

  buildTransition(c) {
    const p = this.p;
    const d = dist(p.pos, c.pos);
    const opp = directOpponent(this.match, p);
    const table = { cover: { recover: 1, counterpress: -1, cutlane: 0 }, balance: { recover: 0.5 }, support: {} };
    const options = [this.mkOption('recover', { label: 'Repli immédiat', desc: 'Sprint pour reprendre votre place dans la ligne.', risk: 0.15, duration: 5 }, table)];
    if (d < 18) options.push(this.mkOption('counterpress', { label: 'Contre-presser', desc: `Harceler ${c.name} tout de suite pour récupérer haut.`, risk: 0.55, duration: 4 }, table));
    if (opp) options.push(this.mkOption('cutlane', { label: `Couper la passe vers ${opp.name}`, desc: 'Se placer entre le ballon et votre vis-à-vis.', risk: 0.35, duration: 4 }, table, opp));
    const def = d < 9 && p.attrs.workRate > 60 ? 'counterpress' : 'recover';
    return { type: 'TRANSITION', key: 'tr' + this.match.time.toFixed(1), title: 'Ballon perdu !', text: 'Vous êtes haut sur le terrain, l’adversaire part en contre.', options, defaultId: options.some((o) => o.id === def) ? def : 'recover', focus: c };
  }

  buildDepth(c, o, key) {
    const p = this.p;
    const table = { cover: { holdline: 1, track: 0 }, balance: {}, support: {} };
    const options = [
      this.mkOption('track', { label: 'Suivre l’appel', desc: `Coller à ${o.name} dans sa course.`, risk: 0.3, duration: 3.5 }, table, o),
      this.mkOption('holdline', { label: 'Tenir la ligne', desc: 'Rester aligné pour le mettre hors-jeu. Si la ligne casse, il est seul.', risk: 0.5, duration: 3 }, table),
    ];
    const def = p.attrs.positioning > 70 ? 'holdline' : 'track';
    return { type: 'DEPTH', key, title: 'Appel dans votre dos', text: `${o.name} attaque la profondeur.`, options, defaultId: def, focus: o };
  }

  buildFarSide(c, key) {
    const p = this.p;
    const opp = directOpponent(this.match, p);
    const table = { cover: { farpost: 1, counterReady: -1 }, balance: { counterReady: -1 }, support: {} };
    const options = [this.mkOption('farpost', { label: 'Fermer le second poteau', desc: 'Rentrer dans la surface pour couper le centre au second poteau.', risk: 0.2, duration: 4 }, table)];
    if (opp) options.push(this.mkOption('stayWinger', { label: `Rester sur ${opp.name}`, desc: 'Garder votre vis-à-vis, au risque de laisser le second poteau.', risk: 0.3, duration: 4 }, table, opp));
    options.push(this.mkOption('counterReady', { label: 'Rester haut pour le contre', desc: 'Pari offensif : solution immédiate si on récupère.', risk: 0.6, duration: 4 }, table));
    const def = p.attrs.positioning > 55 ? 'farpost' : opp ? 'stayWinger' : 'farpost';
    return { type: 'FAR_SIDE_CROSS', key, title: 'Centre côté opposé', text: `${c.name} déborde sur l’autre aile.`, options, defaultId: def, focus: c };
  }

  // ------------------------------------------------------------ ballon

  /**
   * Décision du joueur incarné balle au pied.
   * Retourne undefined (→ instinct), ou null si une décision est en attente.
   */
  onBallDecision(match, p, opts, restart) {
    if (!this.interactive || restart || match.phase !== 'play') return undefined;
    const gap = LEVELS[this.level].gapOn;
    if (match.time - this.lastOn < gap) return undefined;
    const dir = p.team.dir;
    const u = uOf(dir, p.pos.x);
    const press = pressureAt(p.pos, p.team.opponent.active);
    const interesting = this.level === 'all' || u > 50 || press > 0.45 || opts.some((o) => o.type === 'cross' || (o.type === 'shoot' && o.xg > 0.04));
    if (!interesting) return undefined;
    const sit = this.buildOnBall(match, p, opts);
    if (!sit || sit.options.length < 2) return undefined;
    this.lastOn = match.time;
    this.prompt(sit);
    p.pendingDecision = true;
    return null;
  }

  buildOnBall(match, p, opts) {
    const dir = p.team.dir;
    const u0 = uOf(dir, p.pos.x);
    const inst = instinctOption(match, p, opts);
    const passes = opts.filter((o) => o.type === 'pass');
    const pick = [];
    const add = (o, why) => { if (o && !pick.some((x) => x.o === o)) pick.push({ o, why }); };
    // La plus sûre, la plus progressive, puis centre / tir / dribble.
    add(passes.slice().sort((a, b) => b.pSuccess - a.pSuccess || b.value - a.value)[0], 'safe');
    const prog = passes.filter((o) => uOf(dir, o.point.x) - u0 > 8 && o.pSuccess > 0.3).sort((a, b) => b.value - a.value)[0];
    add(prog, 'prog');
    add(opts.filter((o) => o.type === 'cross').sort((a, b) => b.value - a.value)[0], 'cross');
    add(opts.filter((o) => o.type === 'shoot' && o.xg > 0.02)[0], 'shot');
    add(opts.filter((o) => o.type === 'takeon' || (o.type === 'dribble' && o.pSuccess > 0.6)).sort((a, b) => b.value - a.value)[0], 'carry');
    add(opts.find((o) => o.type === 'clear'), 'clear');
    if (inst) add(inst, 'inst');
    const focus = this.coach?.focus || 'balance';
    const options = pick.slice(0, 5).map(({ o }, i) => {
      const risk = 1 - (o.pSuccess ?? 1);
      const forward = o.point ? uOf(dir, o.point.x) - u0 : 0;
      const offensive = o.type === 'cross' || o.type === 'shoot' || o.type === 'takeon' || o.kind === 'through' || forward > 15;
      const tag = risk > 0.45 ? 'risky' : offensive ? 'offensive' : 'safe';
      let coach = 0;
      if (focus === 'cover') coach = tag === 'risky' && u0 < 60 ? -1 : 0;
      if (focus === 'support') coach = offensive && risk < 0.6 ? 0.5 : 0;
      const arrows = o.point ? [{ from: { ...p.pos }, to: { ...o.point }, color: tag === 'risky' ? '#ff9b6b' : '#ffe27a', dash: o.type === 'dribble' || o.type === 'takeon' ? [4, 4] : null }] : [];
      const rings = o.target ? [{ at: { ...o.target.pos }, color: '#ffe27a' }] : [];
      const desc = o.type === 'shoot' ? `Probabilité de but estimée ${pct(o.xg)}.` : `Réussite estimée ${pct(o.pSuccess ?? 1)}.`;
      return { id: 'o' + i, kind: 'onball', opt: o, label: o.label || o.type, desc, risk, tag, coach, preview: { arrows, rings } };
    });
    const defIdx = pick.findIndex((x) => x.o === inst);
    return {
      type: 'ON_BALL', key: 'ob' + match.time.toFixed(1), title: 'Ballon dans les pieds',
      text: pressureAt(p.pos, p.team.opponent.active) > 0.45 ? 'Vous êtes pressé : décidez vite.' : 'Vous avez un peu de temps.',
      options, defaultId: defIdx >= 0 && defIdx < options.length ? options[defIdx].id : options[0].id, focus: p,
    };
  }

  // ------------------------------------------------------------ cycle

  prompt(sit) {
    const m = this.match;
    sit.id = ++this.seq;
    sit.createdAt = m.time;
    sit.clock = m.clock();
    sit.timeLimit = this.timeLimit;
    this.pending = sit;
    m.paused = true;
    m.events.emit({ type: 'situation', t: m.clock(), player: this.p, situation: sit.type, title: sit.title });
    this.emitL('prompt', sit);
  }

  /** Applique le choix du joueur (id d'option). auto = choix instinctif (temps écoulé). */
  resolve(optionId, { auto = false } = {}) {
    const sit = this.pending;
    if (!sit) return;
    const opt = sit.options.find((o) => o.id === optionId) || sit.options.find((o) => o.id === sit.defaultId) || sit.options[0];
    this.pending = null;
    this.match.paused = false;
    this.apply(sit, opt, { auto });
  }

  apply(sit, opt, { auto = false, silent = false } = {}) {
    const m = this.match, p = this.p;
    if (!opt) return;
    if (opt.kind === 'onball') {
      p.pendingDecision = false;
      if (m.ball.owner === p) {
        const released = executeOption(m, p, opt.opt, null);
        if (released) { m.restartLock = null; p.dribbleDir = null; }
        else p.nextOnBall = m.time + 0.55;
        m.events.emit({ type: 'decision', t: m.clock(), player: p, option: opt.opt.type, value: opt.opt.value });
      }
    } else {
      p.intent = { kind: opt.intent, until: m.time + (opt.duration || 4), target: opt.target || null, since: m.time };
      p.nextThink = 0;
    }
    const rec = { id: sit.id ?? null, type: sit.type, title: sit.title, choice: opt.id, label: opt.label, tag: opt.tag, coach: opt.coach, auto, silent, t: m.clock(), time: m.time, outcome: null };
    if (!silent) this.history.push(rec);
    m.events.emit({ type: 'situation_choice', t: m.clock(), player: p, situation: sit.type, choice: opt.id, label: opt.label, tag: opt.tag, coach: opt.coach, auto, silent });
    if (!silent) {
      this.emitL('resolve', { sit, opt, rec });
      if (this.watch) this.closeWatch(null);
      this.watch = { sit, opt, rec, start: m.time, until: m.time + (sit.type === 'ON_BALL' ? 6 : 9), focus: sit.focus };
    }
  }

  // ------------------------------------------------------------ conséquences

  onEvent(e) {
    const p = this.p, team = p.team;
    if (e.type === 'possession_change' && e.team !== team) this.transitionAt = this.match.time;
    const w = this.watch;
    if (!w) return;
    const type = w.sit.type;
    const mine = e.player === p;
    const opp = e.player && e.player.team !== team;
    let verdict = null;
    switch (e.type) {
      case 'goal':
        verdict = e.team === team ? [true, 'But ! L’action a payé.'] : [false, 'But encaissé dans la foulée.'];
        break;
      case 'shot':
        if (opp) verdict = [false, `Frappe adverse de ${e.player.name}.`];
        else if (mine) verdict = [true, 'Vous avez frappé au but.'];
        break;
      case 'tackle':
        if (mine) verdict = e.won ? [true, 'Tacle réussi, ballon récupéré.'] : [false, e.foul ? 'Tacle manqué : faute sifflée.' : 'Tacle manqué : vous êtes battu.'];
        else if (!opp && e.won && type !== 'ON_BALL') verdict = [true, 'Ballon récupéré par l’équipe.'];
        else if (opp && e.won && e.carrier === p) verdict = [false, 'Ballon perdu sur un tacle.'];
        break;
      case 'dribble':
        if (e.defender === p) verdict = e.success ? [false, `${e.player.name} vous élimine.`] : [true, 'Duel gagné.'];
        else if (mine) verdict = e.success ? [true, 'Adversaire éliminé.'] : [false, 'Dribble raté.'];
        break;
      case 'interception':
        if (mine) verdict = [true, 'Interception.'];
        else if (e.from === p) verdict = [false, 'Passe interceptée.'];
        else if (!opp && type !== 'ON_BALL') verdict = [true, 'L’équipe récupère le ballon.'];
        break;
      case 'pass_complete':
        if (e.player === p) verdict = [true, `Passe réussie vers ${e.receiver.name}.`];
        else if (e.receiver === p && (type === 'OVERLAP' || type === 'TRANSITION')) verdict = [true, 'Servi dans la course !'];
        else if (opp && type === 'DEPTH' && e.receiver === w.focus) verdict = [w.opt.id === 'track', w.opt.id === 'track' ? 'Il est servi mais vous êtes au contact.' : 'Il est servi dans votre dos.'];
        break;
      case 'offside':
        if (opp) verdict = [true, 'Hors-jeu signalé : la ligne a tenu.'];
        break;
      case 'clearance':
      case 'header':
        if (mine && type !== 'ON_BALL') verdict = [true, 'Ballon dégagé.'];
        break;
      case 'foul':
        if (mine) verdict = [false, 'Faute commise.'];
        break;
      case 'possession_change':
        if (e.team !== team && (type === 'OVERLAP' || type === 'ON_BALL')) verdict = [false, 'Ballon perdu par l’équipe.'];
        break;
      default:
        break;
    }
    if (verdict) this.closeWatch(verdict);
  }

  closeWatch(verdict) {
    const w = this.watch;
    if (!w) return;
    this.watch = null;
    let good, text, neutral = false;
    if (verdict) [good, text] = verdict;
    else {
      // Rien de marquant : pour un choix défensif, c'est une réussite (pas de danger).
      const defensive = w.sit.type !== 'OVERLAP' && w.sit.type !== 'ON_BALL';
      good = defensive ? true : null;
      neutral = true;
      text = defensive ? 'Danger écarté.' : 'Action sans suite.';
    }
    w.rec.outcome = { good, text };
    const m = this.match;
    m.events.emit({ type: 'situation_outcome', t: m.clock(), player: this.p, situation: w.sit.type, choice: w.opt.id, good, text, neutral });
    this.emitL('outcome', { rec: w.rec, good, text });
  }
}
