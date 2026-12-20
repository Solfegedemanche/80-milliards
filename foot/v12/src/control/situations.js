// Directeur de situations interactives (V0.1).
//
// Il observe le match du point de vue du joueur incarné. Lorsqu'une situation
// de jeu réelle se présente, il construit des options À PARTIR DU CONTEXTE
// (positions, espaces, adversaires, solutions de passe, score, minute,
// fatigue, consignes), suspend la simulation et attend un choix. Chaque choix
// devient une intention moteur (p.intent) ou une action réelle (passe,
// tacle, faute…) dont l'issue est produite par le moteur, puis racontée.
//
// Rythme : les situations sont filtrées par leur IMPACT (danger, moment du
// match, score) et espacées (intervalle global + délai par type, exprimés en
// minutes de match). Une situation non proposée est jouée « à l'instinct »
// par le joueur, sans interrompre le jeu.
//
// Variété : les options proposées doivent être réellement concurrentes. Une
// option nettement dominée n'est pas proposée ; une situation dont la
// réponse est évidente est jouée à l'instinct plutôt que d'interrompre.
import { PITCH } from '../core/constants.js';
import { uOf, vOf } from '../core/frame.js';
import { clamp, dist } from '../core/vec.js';
import { executeOption } from '../engine/ai/onball.js';
import { directOpponent } from '../engine/tactics.js';
import { pressureAt, threat } from '../engine/analysis.js';
import { intentPlan, instinctOption, INTENTS } from './human-controller.js';
import { familyOf, sv, sideWorld, sideWord, otherSideWord } from '../roles/roles.js';
import { PACKS, PACK_FAMILY } from '../roles/packs.js';
import { detectV12, V12_FAMILY } from '../roles/situations-v12.js';
import { hashSeed } from '../core/rng.js';

/**
 * Niveaux de fréquence. Intervalles en minutes de match (indépendants de la durée simulée).
 *  gap     : intervalle minimal entre deux pauses
 *  typeGap : intervalle minimal entre deux situations du même type
 *  impact  : impact minimal pour interrompre le jeu
 */
export const LEVELS = {
  off: { label: 'Aucune', gap: Infinity, typeGap: Infinity, impact: Infinity },
  key: { label: 'Clés', gap: 2.6, typeGap: 9, impact: 0.42 },
  all: { label: 'Fréquentes', gap: 1, typeGap: 4, impact: 0.18 },
};

export const FAMILY = {
  DUEL_1V1: 'Défense', TWO_V_ONE: 'Défense', PRESS_TRIGGER: 'Défense', DEPTH: 'Défense', FAR_SIDE_CROSS: 'Défense', LAST_DEFENDER: 'Défense',
  TRANSITION: 'Transition', COUNTER: 'Transition',
  OVERLAP: 'Attaque', BOX_RUN: 'Attaque', ON_BALL: 'Ballon',
  ...PACK_FAMILY,
  ...V12_FAMILY,
};

const pct = (x) => `${Math.round(clamp(x, 0, 1) * 100)} %`;
const short = (p) => p.name.split(' ').slice(-1)[0];

export class SituationDirector {
  /**
   * @param {Match} match
   * @param {Player} player  joueur incarné
   * @param {object} opts
   *   level    : 'off' | 'key' | 'all'
   *   coach    : consignes du coach (coachBriefing)
   *   headless : résolution automatique (tests)
   *   timeLimit: secondes (temps réel) pour décider (géré par l'interface)
   *   hints    : afficher risques / consignes / instinct (facultatif)
   */
  constructor(match, player, { level = 'key', coach = null, headless = false, timeLimit = 8, hints = true } = {}) {
    this.match = match;
    this.p = player;
    // V1 : situations propres au poste (le latéral garde les siennes, retournées à droite).
    this.family = familyOf(player);
    this.pack = PACKS[this.family] || null;
    this.level = level;
    this.coach = coach;
    this.headless = headless;
    this.timeLimit = timeLimit;
    this.hints = hints;
    this.pending = null;
    this.history = [];
    this.watch = null;
    this.lastPrompt = -1e9;
    this.lastByType = {};
    this.seenKeys = new Set();
    this.transitionAt = null;
    this.recoveryAt = null;
    this.listeners = { prompt: [], resolve: [], outcome: [] };
    this.seq = 0;
    this.stats = { detected: 0, prompted: 0, instinct: 0, lowImpact: 0, obvious: 0, cooldown: 0 };
    // V1.2 : rythme propre à chaque match (certains très animés, d'autres calmes),
    // et préférence pour les situations encore jamais proposées dans le match.
    const ins = [match.teams[0].instructions, match.teams[1].instructions];
    const intensity = ((ins[0].pressing ?? 0.5) + (ins[1].pressing ?? 0.5) + (ins[0].tempo ?? 0.5) + (ins[1].tempo ?? 0.5)) / 4;
    this.tempo = clamp(0.72 + ((hashSeed(`tempo:${match.seed}`) % 1000) / 1000) * 0.5 + (intensity - 0.5) * 0.5, 0.65, 1.35);
    this.promptedByType = {};
    player.controller.director = this;
    match.addHook(() => this.tick());
    match.events.on('*', (e) => this.onEvent(e));
    if (headless) match.autoResolve = () => this.resolve(this.pending?.defaultId, { auto: true });
  }

  on(kind, fn) { this.listeners[kind].push(fn); }
  emitL(kind, x) { for (const f of this.listeners[kind]) f(x); }

  get interactive() { return this.level !== 'off'; }
  /** Secondes simulées par minute de match. */
  get secPerMin() { return this.match.halfLength / 45; }

  // ------------------------------------------------------------ contexte

  context() {
    const m = this.match, p = this.p;
    const sc = m.score;
    const mine = p.team.index;
    const diff = sc[mine] - sc[1 - mine];
    const minute = m.clock();
    const late = minute > 70;
    return {
      minute, diff, late,
      protect: late && diff > 0,           // on mène en fin de match
      chase: late && diff < 0,             // on est mené en fin de match
      tired: p.stamina < 0.45,
      booked: p.yellow > 0,
      focus: this.coach?.focus || 'balance',
      coachM: this.coach?.mentality || 'equilibre',
    };
  }

  /** Conformité d'une option au plan du coach, ajustée par le score et la minute. */
  coachFit(id, table, tag, ctx) {
    let f = table[ctx.focus]?.[id] ?? 0;
    if (ctx.protect) f += tag === 'safe' ? 0.5 : tag === 'offensive' ? -0.5 : tag === 'risky' ? -0.5 : 0;
    if (ctx.chase) f += tag === 'offensive' ? 0.5 : tag === 'safe' ? -0.25 : 0;
    return clamp(f, -1, 1);
  }

  /** Phrase de contexte ajoutée à la situation (score, minute, fatigue, carton). */
  contextNote(ctx) {
    const bits = [];
    if (ctx.protect) bits.push(`On mène à la ${Math.floor(ctx.minute)}e`);
    else if (ctx.chase) bits.push(`On est mené à la ${Math.floor(ctx.minute)}e`);
    if (ctx.tired) bits.push('vous êtes émoussé');
    if (ctx.booked) bits.push('vous êtes averti');
    return bits.length ? bits.join(' · ') + '.' : '';
  }

  // ------------------------------------------------------------ détection

  tick() {
    const m = this.match, p = this.p;
    if (this.watch && m.time > this.watch.until) this.closeWatch(null);
    if (this.pending || m.phase !== 'play' || p.sentOff || m.paused) return;
    if (p.intent && p.intent.until > m.time) return; // une intention (choix ou ordre) est en cours
    if (m.ball.owner === p) return;
    const sit = this.detect();
    if (!sit) return;
    this.seenKeys.add(sit.key);
    this.stats.detected++;
    this.decide(sit);
  }

  /** Interrompre le jeu, ou jouer à l'instinct ? */
  decide(sit) {
    const m = this.match;
    const L = LEVELS[this.level];
    const spm = this.secPerMin;
    let reason = null;
    const n = this.promptedByType[sit.type] || 0;
    // Nouveauté : un type déjà souvent proposé dans ce match doit être plus important pour revenir.
    const impact = sit.impact * (n === 0 ? 1.1 : Math.pow(0.9, n));
    if (!this.interactive) reason = 'off';
    else if (m.time - this.lastPrompt < (L.gap * spm) / this.tempo) reason = 'cooldown';
    else if (m.time - (this.lastByType[sit.type] ?? -1e9) < (L.typeGap * spm) / this.tempo) reason = 'cooldown';
    else if (impact < L.impact) reason = 'lowImpact';
    else if (sit.options.length < 2) reason = 'obvious';
    if (reason) {
      if (reason !== 'off') this.stats[reason]++;
      this.stats.instinct++;
      // Ballon dans les pieds ou à la réception : sans décision, le moteur joue normalement.
      if (sit.type !== 'ON_BALL' && sit.type !== 'RECEIVE' && sit.type !== 'GK_BACKPASS') this.apply(sit, sit.options.find((o) => o.id === sit.defaultId) || sit.options[0], { auto: true, silent: true });
      return false;
    }
    this.promptedByType[sit.type] = n + 1;
    this.lastPrompt = m.time;
    this.lastByType[sit.type] = m.time;
    this.stats.prompted++;
    this.prompt(sit);
    return true;
  }

  detect() {
    // V1.2 : situations communes (réception, repli, espace, pressing, duel aérien…).
    const g = detectV12(this);
    if (g) return g;
    if (this.pack) return this.pack.detect(this);
    const m = this.match, p = this.p, team = p.team, dir = team.dir;
    const ball = m.ball, now = m.time;
    const U = (q) => uOf(dir, q.x), V = (q) => sv(p, q.y);
    const pu = U(p.pos), pv = V(p.pos);
    const c = ball.owner;
    if (p.stunUntil > now) return null;

    // Transition défensive : on vient de perdre le ballon alors que je suis haut.
    if (this.transitionAt != null) {
      const t0 = this.transitionAt;
      this.transitionAt = null;
      if (now - t0 < 1.5 && c && c.team !== team && pu > 50) return this.buildTransition(c);
    }
    // Transition offensive : on vient de récupérer, je suis dans mon camp avec de l'espace devant.
    if (this.recoveryAt != null) {
      const t0 = this.recoveryAt;
      this.recoveryAt = null;
      if (now - t0 < 1.5 && c && c.team === team && c !== p && pu < 50 && U(c.pos) > 25) return this.buildCounter(c);
    }
    if (!c || ball.inHands) return null;

    if (c.team !== team) {
      const key = `${c.id}:${c.ballSince?.toFixed(2)}`;
      const cu = U(c.pos), cv = V(c.pos);
      const d = dist(p.pos, c.pos);
      // Dernier défenseur : l'attaquant m'a dépassé et file au but.
      if (cu < 38 && pu > cu - 0.5 && d < 5 && !this.seenKeys.has('last' + key)) {
        const goalSide = team.outfield.filter((q) => q !== p && U(q.pos) < cu - 1 && Math.abs(V(q.pos) - cv) < 18).length;
        if (goalSide === 0) return this.buildLastDefender(c, 'last' + key);
      }
      // Surnombre dans mon couloir : porteur + soutien extérieur.
      if (cu < 60 && cv < 30 && d < 14 && !this.seenKeys.has('2v1' + key)) {
        const mate = team.opponent.active.find((o) => o !== c && !o.isGK && V(o.pos) < cv + 2 && Math.abs(U(o.pos) - cu) < 12 && dist(o.pos, c.pos) < 16 && dist(o.pos, c.pos) > 5);
        const help = team.outfield.some((q) => q !== p && dist(q.pos, c.pos) < 9);
        if (mate && !help && pu < cu + 2) return this.buildTwoVOne(c, mate, '2v1' + key);
      }
      // Duel dans mon couloir.
      if (cu < 55 && cv < 28 && d > 2.2 && d < 9.5 && pu < cu + 1 && !this.seenKeys.has('duel' + key)) return this.buildDuel(c, 'duel' + key);
      // Déclencheur de pressing : réception dos au jeu / contrôle imparfait dans ma zone.
      if (cu > 30 && cu < 70 && cv < 26 && d > 4 && d < 15 && now - (c.ballSince ?? now) < 0.8 && !this.seenKeys.has('press' + key)) {
        const facingBack = Math.cos(c.facing) * dir > 0.2; // orienté vers son propre but
        if (facingBack || c.controlUntil > now) return this.buildPressTrigger(c, 'press' + key);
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
      const cu = U(c.pos), cv = V(c.pos);
      const held = now - (c.ballSince ?? now);
      // Centre de notre côté droit : attaquer le second poteau ?
      const kb = 'box' + c.id + ':' + c.ballSince?.toFixed(2);
      if (cu > 74 && cv > 46 && pu > 55 && pv < 30 && held > 0.3 && !this.seenKeys.has(kb)) return this.buildBoxRun(c, kb);
      // Dédoublement possible.
      const key = 'ovl' + c.id + ':' + c.ballSince?.toFixed(2);
      if (cu > 38 && cu < 88 && cv < 24 && pu < cu - 1 && dist(p.pos, c.pos) < 28 && held > 0.6 && !this.seenKeys.has(key)) return this.buildOverlap(c, key);
    }
    return null;
  }

  // ------------------------------------------------------------ anticipation (V0.2)

  /**
   * Imminence d'une situation interactive, SANS effet de bord : aucune
   * mémoire du directeur n'est modifiée, aucun tirage aléatoire n'est fait.
   * Sert uniquement à la mise en scène (ralentissement progressif, mise en
   * évidence) : la détection et la fréquence des décisions sont inchangées.
   * Retourne { tension: 0..1, type, actors: [joueurs], ball }.
   */
  anticipate() {
    const NONE = { tension: 0, type: null, actors: [], ball: false };
    const m = this.match, p = this.p, team = p.team, dir = team.dir;
    if (!this.interactive || this.pending || m.phase !== 'play' || m.paused || p.sentOff) return NONE;
    if (p.intent && p.intent.until - m.time > 1.2) return NONE; // pas de détection pendant une intention
    const L = LEVELS[this.level];
    const spm = this.secPerMin;
    const now = m.time;
    const margin = 2.5; // s : la fenêtre peut se rouvrir pendant l'approche
    if (now - this.lastPrompt < L.gap * spm - margin) return NONE;
    const ready = (...types) => types.some((t) => now - (this.lastByType[t] ?? -1e9) >= L.typeGap * spm - margin);
    // Facteur d'enjeu : 0 si l'impact estimé reste loin du seuil d'interruption.
    const stake = (impact) => clamp((impact - L.impact * 0.75) / (L.impact * 0.25 + 1e-9), 0, 1);
    const U = (q) => uOf(dir, q.x), V = (q) => sv(p, q.y);
    const ball = m.ball, c = ball.owner;
    const pu = U(p.pos), pv = V(p.pos);
    let best = NONE;
    const offer = (tension, type, actors) => { if (tension > best.tension) best = { tension: clamp(tension, 0, 1), type, actors: actors.filter(Boolean), ball: true }; };
    if (this.pack) {
      const f = ball.flight;
      if (!c && f && f.intended === p && ready('ON_BALL', 'RECEIVE')) offer(0.55, 'RECEIVE', [p, ball.lastTouch]);
      if (this.pack.anticipate && !ball.inHands) this.pack.anticipate(this, { ready, stake, offer });
      return best;
    }

    if (!c) {
      // Ballon en l'air ou en mouvement vers moi (passe pour moi) ou vers un adversaire de mon couloir.
      const f = ball.flight;
      if (f && f.intended === p && ready('ON_BALL')) offer(0.55, 'ON_BALL', [p, ball.lastTouch]);
      else if (f && f.intended && f.intended.team !== team) {
        const r = f.intended, ru = U(r.pos), rv = V(r.pos);
        if (ru < 60 && rv < 32 && dist(r.pos, p.pos) < 20 && ready('DUEL_1V1', 'TWO_V_ONE', 'PRESS_TRIGGER')) offer(0.45 * stake(this.defImpact(r, 0.33)), 'DUEL_1V1', [p, r]);
      }
      return best;
    }
    if (ball.inHands) return NONE;
    const d = dist(p.pos, c.pos);
    if (c.team !== team) {
      const cu = U(c.pos), cv = V(c.pos);
      // Porteur qui approche de mon couloir : duel, 2 contre 1, dernier défenseur.
      if (cu < 64 && cv < 34 && d < 24 && ready('DUEL_1V1', 'TWO_V_ONE', 'LAST_DEFENDER')) {
        const near = clamp((24 - d) / 14, 0, 1) * clamp((64 - cu) / 9, 0, 1) * clamp((34 - cv) / 6, 0, 1);
        const mate = team.opponent.active.find((o) => o !== c && !o.isGK && dist(o.pos, c.pos) < 16 && V(o.pos) < cv + 2);
        offer(near * stake(this.defImpact(c, 0.33)), 'DUEL_1V1', [p, c, mate]);
      }
      // Débordement sur l'autre aile : centre à venir.
      if (cu < 46 && cv > 38 && pv < 34 && ready('FAR_SIDE_CROSS')) {
        offer(clamp((46 - cu) / 14, 0, 1) * clamp((cv - 38) / 6, 0, 1) * stake(0.3 + this.defImpact(c) * 0.6), 'FAR_SIDE_CROSS', [p, c]);
      }
      return best;
    }
    if (c !== p) {
      const cu = U(c.pos), cv = V(c.pos);
      // Partenaire qui s'installe dans mon couloir : dédoublement possible.
      if (cu > 32 && cu < 88 && cv < 30 && pu < cu && d < 32 && ready('OVERLAP')) {
        const held = clamp((now - (c.ballSince ?? now)) / 0.6, 0, 1);
        const impact = clamp(threat(cu + 9, 10) * 3 + 0.3, 0, 1);
        offer(clamp((30 - cv) / 6, 0, 1) * clamp((cu - 32) / 6, 0, 1) * (0.5 + 0.5 * held) * stake(impact), 'OVERLAP', [p, c]);
      }
      // Partenaire qui monte sur l'aile droite : centre à venir.
      if (cv > 40 && cu > 62 && pu > 50 && pv < 32 && ready('BOX_RUN')) {
        offer(clamp((cu - 62) / 12, 0, 1) * clamp((cv - 40) / 6, 0, 1) * stake(0.36), 'BOX_RUN', [p, c]);
      }
    }
    return best;
  }

  /** Joueurs concernés par une situation (mise en évidence). */
  actorsOf(sit) {
    const set = new Set([this.p]);
    if (sit.focus) set.add(sit.focus);
    for (const o of sit.options || []) {
      const t = o.target || o.opt?.target;
      if (t && t.pos) set.add(t);
    }
    if (this.match.ball.owner) set.add(this.match.ball.owner);
    return [...set];
  }

  // ------------------------------------------------------------ options

  /** Aperçu (flèche) calculé avec le vrai plan moteur, sans effet de bord. */
  previewIntent(kind, target) {
    const p = this.p;
    const save = p.tackleCdUntil;
    p.tackleCdUntil = Infinity;
    const plan = intentPlan(this.match, p, { kind, target, until: this.match.time + 1, preview: true });
    p.tackleCdUntil = save;
    if (!plan) return null;
    return { arrows: [{ from: { ...p.pos }, to: plan.target, color: '#7cf0c5', dash: ['track', 'holdline', 'split'].includes(kind) ? [5, 5] : null }] };
  }

  mkOption(id, extra, table, ctx, target = null) {
    const tag = extra.tag || INTENTS[id].tag;
    return {
      id, kind: 'intent', intent: id, target,
      label: extra.label || INTENTS[id].label,
      desc: extra.desc,
      risk: extra.risk ?? null,
      tag,
      coach: this.coachFit(id, table, tag, ctx),
      duration: extra.duration ?? 4,
      preview: id === 'lunge' || id === 'tacticalFoul'
        ? (this.match.ball.owner ? { arrows: [{ from: { ...this.p.pos }, to: { ...this.match.ball.owner.pos }, color: '#ff7a6b' }] } : null)
        : this.previewIntent(id, target),
    };
  }

  /**
   * Estimation imparfaite : un joueur bien placé lit mieux le jeu.
   * Le bruit dépend de l'attribut « placement » et reste stable pour une situation donnée.
   */
  read(x, salt) {
    const p = this.p;
    const sd = 0.03 + (1 - p.attrs.anticipation / 100) * 0.1; // V1.2 : la lecture dépend de l'anticipation
    const h = Math.sin((this.match.time * 13.37 + salt) * 12.9898) * 43758.5453;
    const n = (h - Math.floor(h)) * 2 - 1; // pseudo-aléa déterministe, hors RNG du match
    return clamp(x + n * sd, 0.03, 0.97);
  }

  /** Impact d'une situation défensive selon la position du ballon adverse. */
  defImpact(c, base = 0) {
    const oppDir = c.team.dir;
    const th = threat(uOf(oppDir, c.pos.x), vOf(oppDir, c.pos.y));
    const ctx = this.context();
    return clamp(base + th * 3.2 + (ctx.late && Math.abs(ctx.diff) <= 1 ? 0.2 : 0), 0, 1);
  }

  buildDuel(c, key) {
    const p = this.p, m = this.match, ctx = this.context();
    const dir = p.team.dir;
    const fresh = c.controlUntil > m.time;
    const pWin = clamp(0.56 + (p.attrs.tackling - c.attrs.dribbling) * 0.006 + (fresh ? 0.16 : 0) - (ctx.tired ? 0.05 : 0), 0.15, 0.9);
    const helper = p.team.outfield.filter((q) => q !== p).sort((a, b) => dist(a.pos, c.pos) - dist(b.pos, c.pos))[0];
    const helpNear = helper && dist(helper.pos, c.pos) < 12 && uOf(dir, helper.pos.x) < uOf(dir, c.pos.x);
    const cv = sv(p, c.pos.y);
    const fast = c.attrs.pace - p.attrs.pace;
    const table = { cover: { jockey: 1, shepherd: 1, lunge: -1 }, balance: { jockey: 0.5, shepherd: 0.5 }, support: { lunge: 0.5 } };
    const options = [
      this.mkOption('lunge', { label: 'Tacler', desc: `Aller au contact. Réussite estimée ${pct(this.read(pWin * 0.92, 1))}${ctx.booked ? ' — vous êtes déjà averti' : ''}${fresh ? ' ; son contrôle n’est pas encore fait' : ''}.`, risk: 1 - pWin * 0.92 + (ctx.booked ? 0.15 : 0), duration: 2.5 }, table, ctx),
      this.mkOption('jockey', { label: helpNear ? `Temporiser (aide de ${short(helper)})` : 'Temporiser', desc: helpNear ? `${short(helper)} arrive en soutien : freiner et attendre le surnombre.` : `Personne en couverture${fast > 5 ? ` et ${short(c)} est plus rapide que vous` : ''} : il aura le temps de centrer.`, risk: helpNear ? 0.2 : 0.45, duration: 4 }, table, ctx),
    ];
    if (cv > 6) options.push(this.mkOption('shepherd', { label: 'Orienter vers l’extérieur', desc: cv < 14 ? 'Fermer l’axe : la ligne de touche devient votre alliée.' : 'Fermer l’axe, mais il reste de l’espace côté touche pour centrer.', risk: cv < 14 ? 0.25 : 0.4, duration: 4 }, table, ctx));
    const def = fresh && p.attrs.aggression > 55 ? 'lunge' : helpNear ? 'jockey' : p.attrs.positioning > 62 && cv > 6 ? 'shepherd' : 'jockey';
    return { type: 'DUEL_1V1', key, title: 'Duel dans votre couloir', text: `${c.name} vous fait face balle au pied.`, options, defaultId: def, focus: c, impact: this.defImpact(c, 0.33), ctx };
  }

  buildTwoVOne(c, mate, key) {
    const ctx = this.context();
    const table = { cover: { split: 1, lunge: -1 }, balance: { split: 0.5 }, support: {} };
    const options = [
      this.mkOption('lunge', { label: `Attaquer ${short(c)}`, desc: `Sortir sur le porteur avant qu’il ne lance ${short(mate)}.`, risk: 0.5, duration: 2.5 }, table, ctx),
      this.mkOption('track', { label: `Suivre ${short(mate)}`, desc: 'Fermer la course extérieure ; le porteur garde de l’espace pour rentrer.', risk: 0.35, duration: 4 }, table, ctx, mate),
      this.mkOption('split', { label: 'Se placer entre les deux', desc: 'Retarder sans choisir, en attendant le repli des milieux.', risk: 0.3, duration: 4 }, table, ctx, mate),
    ];
    const def = this.p.attrs.positioning > 65 ? 'split' : 'lunge';
    return { type: 'TWO_V_ONE', key, title: 'Deux contre un dans votre couloir', text: `${c.name} et ${mate.name} combinent sur votre côté.`, options, defaultId: def, focus: c, impact: this.defImpact(c, 0.36), ctx };
  }

  buildPressTrigger(c, key) {
    const ctx = this.context();
    const opp = directOpponent(this.match, this.p);
    const table = { cover: { counterpress: -1, shepherd: 0.5 }, balance: {}, support: { counterpress: 0.5 } };
    const options = [
      this.mkOption('counterpress', { label: 'Presser fort', desc: `${short(c)} est dos au jeu : sauter sur lui pour récupérer haut${ctx.tired ? ' (vous êtes émoussé)' : ''}.`, risk: ctx.tired ? 0.6 : 0.45, duration: 3.5 }, table, ctx),
      this.mkOption('shepherd', { label: 'Fermer l’intérieur', desc: 'Le pousser vers la touche sans se jeter.', risk: 0.25, duration: 3.5 }, table, ctx),
    ];
    if (opp && opp !== c) options.push(this.mkOption('cutlane', { label: `Surveiller ${short(opp)}`, desc: 'Rester sur votre vis-à-vis pour couper la remise.', risk: 0.3, duration: 3.5 }, table, ctx, opp));
    const def = this.p.attrs.workRate > 65 && !ctx.tired ? 'counterpress' : 'shepherd';
    return { type: 'PRESS_TRIGGER', key, title: 'Déclencher le pressing ?', text: `${c.name} reçoit dos au jeu dans votre zone.`, options, defaultId: def, focus: c, impact: 0.25 + this.defImpact(c) * 0.5, ctx };
  }

  buildLastDefender(c, key) {
    const p = this.p, ctx = this.context();
    const table = { cover: {}, balance: {}, support: {} };
    const options = [
      this.mkOption('lunge', { label: 'Tacle par derrière', desc: `Tenter le ballon. Faute très probable${ctx.booked ? ' : expulsion si carton' : ''} ; penalty si c’est dans la surface.`, risk: 0.75, duration: 2 }, table, ctx),
      this.mkOption('tacticalFoul', { label: 'Faute tactique', desc: `Le stopper net : carton jaune quasi certain, rouge possible s’il file seul au but${ctx.booked ? ' — vous êtes déjà averti' : ''}.`, risk: ctx.booked ? 0.9 : 0.55, duration: 2, tag: 'risky' }, table, ctx),
      this.mkOption('harass', { label: 'Le poursuivre', desc: 'Le gêner jusqu’au bout et laisser une chance au gardien.', risk: 0.5, duration: 3.5 }, table, ctx),
    ];
    for (const o of options) {
      if (o.id === 'tacticalFoul') o.coach = ctx.protect ? 0.5 : 0;
      if (o.id === 'harass') o.coach = ctx.booked ? 0.5 : 0;
    }
    return { type: 'LAST_DEFENDER', key, title: 'Vous êtes le dernier rempart', text: `${c.name} vous a pris de vitesse et file vers le but.`, options, defaultId: ctx.booked ? 'harass' : p.attrs.aggression > 60 ? 'tacticalFoul' : 'harass', focus: c, impact: 1, ctx };
  }

  buildOverlap(c, key) {
    const p = this.p, ctx = this.context();
    const table = { support: { overlap: 1, underlap: 1, support: -1 }, cover: { overlap: -1, underlap: -1, support: 1 }, balance: {} };
    const opp = p.team.opponent.active;
    const dir = p.team.dir;
    // Espace réel dans le couloir et dans le demi-espace devant le porteur.
    const free = (u, v) => Math.min(...opp.map((o) => dist(o.pos, sideWorld(p, u, v))));
    const cu = uOf(dir, c.pos.x);
    const wide = free(cu + 9, 4), inside = free(cu + 8, 20);
    const options = [
      this.mkOption('overlap', { label: 'Dédoubler', desc: `${wide > 7 ? 'Le couloir est libre' : 'Le couloir est occupé'} dans le dos de ${short(c)}${ctx.tired ? ' ; vous êtes émoussé, le retour sera long' : ''}.`, risk: clamp(0.65 - wide * 0.04 + (ctx.tired ? 0.15 : 0), 0.15, 0.85), duration: 6 }, table, ctx),
      this.mkOption('underlap', { label: 'Appel intérieur', desc: `${inside > 6 ? 'Un espace s’ouvre' : 'Peu d’espace'} entre le latéral et le central adverses.`, risk: clamp(0.7 - inside * 0.04, 0.2, 0.85), duration: 5 }, table, ctx),
      this.mkOption('support', { label: 'Rester en soutien', desc: 'Solution de passe en retrait, couloir protégé en cas de perte.', risk: 0.1, duration: 5 }, table, ctx),
    ];
    const m = p.mentality || 'equilibre';
    const def = ctx.tired ? 'support' : m === 'offensif' ? (inside > wide + 3 ? 'underlap' : 'overlap') : m === 'prudent' ? 'support' : wide > 8 ? 'overlap' : 'support';
    const impact = clamp(threat(cu + 9, 10) * 3 + 0.3 + (ctx.chase ? 0.25 : 0), 0, 1);
    return { type: 'OVERLAP', key, title: `L’équipe s’installe à ${sideWord(p)}`, text: `${c.name} a le ballon dans votre couloir.`, options, defaultId: def, focus: c, impact, ctx };
  }

  buildBoxRun(c, key) {
    const ctx = this.context();
    const table = { support: { boxrun: 1, support: -0.5 }, cover: { boxrun: -1, support: 1 }, balance: {} };
    const options = [
      this.mkOption('boxrun', { label: 'Attaquer le second poteau', desc: 'Le centre arrive : venir couper au second poteau.', risk: 0.55, duration: 4 }, table, ctx),
      this.mkOption('edge', { label: 'Se placer en retrait', desc: 'Entrée de surface : renvoi de la défense ou centre en retrait.', risk: 0.3, duration: 4 }, table, ctx),
      this.mkOption('support', { label: 'Rester en couverture', desc: 'Garder l’équilibre en cas de contre.', risk: 0.1, duration: 4 }, table, ctx),
    ];
    const def = ctx.chase ? 'boxrun' : this.p.mentality === 'offensif' ? 'boxrun' : 'edge';
    return { type: 'BOX_RUN', key, title: 'Centre de l’autre côté', text: `${c.name} va centrer depuis la ${otherSideWord(this.p)}.`, options, defaultId: def, focus: c, impact: 0.36 + (ctx.late && ctx.diff <= 0 ? 0.25 : 0), ctx };
  }

  buildCounter(c) {
    const p = this.p, ctx = this.context();
    const table = { support: { overlap: 1, support: -0.5 }, cover: { overlap: -1, support: 1 }, balance: {} };
    const options = [
      this.mkOption('overlap', { label: 'Se projeter', desc: `Accompagner le contre à pleine vitesse${ctx.tired ? ' — l’effort va coûter' : ''}.`, risk: ctx.tired ? 0.55 : 0.35, duration: 6 }, table, ctx),
      this.mkOption('underlap', { label: 'Appel intérieur', desc: 'Offrir une solution dans l’axe.', risk: 0.45, duration: 5 }, table, ctx),
      this.mkOption('support', { label: 'Rester derrière', desc: 'Sécuriser en cas de perte rapide.', risk: 0.1, duration: 5 }, table, ctx),
    ];
    const def = ctx.tired || p.mentality === 'prudent' ? 'support' : 'overlap';
    return { type: 'COUNTER', key: 'ctr' + this.match.time.toFixed(1), title: 'Récupération !', text: `${c.name} lance le contre.`, options, defaultId: def, focus: c, impact: 0.38 + (ctx.chase ? 0.3 : 0) - (ctx.protect ? 0.15 : 0), ctx };
  }

  buildTransition(c) {
    const p = this.p, ctx = this.context();
    const d = dist(p.pos, c.pos);
    const opp = directOpponent(this.match, p);
    const table = { cover: { recover: 1, counterpress: -1 }, balance: { recover: 0.5 }, support: { counterpress: 0.5 } };
    const options = [this.mkOption('recover', { label: 'Repli immédiat', desc: `Sprint pour reprendre votre place${ctx.tired ? ' — vous êtes émoussé' : ''}.`, risk: 0.15, duration: 5 }, table, ctx)];
    if (d < 18) options.push(this.mkOption('counterpress', { label: 'Contre-presser', desc: `${short(c)} est à ${Math.round(d)} m : le harceler tout de suite pour récupérer haut.`, risk: clamp(0.25 + d * 0.025, 0.25, 0.75), duration: 4 }, table, ctx));
    if (opp) options.push(this.mkOption('cutlane', { label: `Couper la passe vers ${short(opp)}`, desc: 'Se placer entre le ballon et votre vis-à-vis.', risk: 0.35, duration: 4 }, table, ctx, opp));
    const def = d < 9 && p.attrs.workRate > 60 && !ctx.tired ? 'counterpress' : 'recover';
    return { type: 'TRANSITION', key: 'tr' + this.match.time.toFixed(1), title: 'Ballon perdu !', text: 'Vous êtes haut sur le terrain, l’adversaire part en contre.', options, defaultId: options.some((o) => o.id === def) ? def : 'recover', focus: c, impact: 0.35 + this.defImpact(c) * 0.6, ctx };
  }

  buildDepth(c, o, key) {
    const p = this.p, ctx = this.context();
    const table = { cover: { holdline: 1 }, balance: {}, support: {} };
    // Ligne réellement alignée ? (les autres défenseurs tiennent-ils la même hauteur ?)
    const dir = p.team.dir;
    const others = p.team.active.filter((q) => q.slot.line === 'D' && q !== p).map((q) => uOf(dir, q.pos.x));
    const spread = others.length ? Math.max(...others) - Math.min(...others) : 0;
    const aligned = spread < 4;
    const options = [
      this.mkOption('track', { label: 'Suivre l’appel', desc: `Coller à ${short(o)} dans sa course${o.attrs.pace > p.attrs.pace + 5 ? ' : il est plus rapide que vous' : ''}.`, risk: o.attrs.pace > p.attrs.pace + 5 ? 0.45 : 0.3, duration: 3.5 }, table, ctx, o),
      this.mkOption('holdline', { label: 'Tenir la ligne', desc: aligned ? 'La ligne est alignée : le hors-jeu est jouable.' : 'La ligne n’est pas alignée : le piège est risqué.', risk: aligned ? 0.35 : 0.65, duration: 3 }, table, ctx),
    ];
    const def = p.attrs.positioning > 70 && aligned ? 'holdline' : 'track';
    return { type: 'DEPTH', key, title: 'Appel dans votre dos', text: `${o.name} attaque la profondeur.`, options, defaultId: def, focus: o, impact: this.defImpact(c, 0.25), ctx };
  }

  buildFarSide(c, key) {
    const p = this.p, ctx = this.context();
    const opp = directOpponent(this.match, p);
    const table = { cover: { farpost: 1, counterReady: -1 }, balance: { counterReady: -1 }, support: {} };
    const dir = p.team.dir;
    const farPostThreat = p.team.opponent.active.filter((o) => uOf(dir, o.pos.x) < 14 && sv(p, o.pos.y) < 34 && sv(p, o.pos.y) > 18).length;
    const options = [this.mkOption('farpost', { label: 'Fermer le second poteau', desc: farPostThreat ? `${farPostThreat} attaquant(s) au second poteau.` : 'Personne au second poteau pour l’instant.', risk: 0.2, duration: 4 }, table, ctx)];
    if (opp) options.push(this.mkOption('stayWinger', { label: `Rester sur ${short(opp)}`, desc: 'Garder votre vis-à-vis, au risque de laisser le second poteau.', risk: farPostThreat ? 0.45 : 0.25, duration: 4 }, table, ctx, opp));
    if (!ctx.protect) options.push(this.mkOption('counterReady', { label: 'Rester haut pour le contre', desc: 'Pari offensif : solution immédiate si on récupère.', risk: 0.6, duration: 4 }, table, ctx));
    const def = farPostThreat ? 'farpost' : opp ? 'stayWinger' : 'farpost';
    return { type: 'FAR_SIDE_CROSS', key, title: 'Centre côté opposé', text: `${c.name} déborde sur l’autre aile.`, options, defaultId: def, focus: c, impact: 0.3 + this.defImpact(c) * 0.6, ctx };
  }

  // ------------------------------------------------------------ ballon

  /**
   * Décision du joueur incarné balle au pied.
   * Retourne undefined (→ instinct), ou null si une décision est en attente.
   */
  onBallDecision(match, p, opts, restart) {
    if (!this.interactive || restart || match.phase !== 'play') return undefined;
    const sit = this.buildOnBall(match, p, opts);
    if (!sit) return undefined;
    this.stats.detected++;
    if (!this.decide(sit)) return undefined;
    p.pendingDecision = true;
    return null;
  }

  buildOnBall(match, p, opts) {
    const dir = p.team.dir;
    const u0 = uOf(dir, p.pos.x), v0 = sv(p, p.pos.y);
    const ctx = this.context();
    const press = pressureAt(p.pos, p.team.opponent.active);
    const inst = instinctOption(match, p, opts);
    const passes = opts.filter((o) => o.type === 'pass');
    let pick = [];
    const add = (o, label) => { if (o && !pick.some((x) => x.o === o)) pick.push({ o, label }); };
    if (this.pack?.onBallPicks) pick = this.pack.onBallPicks(this, opts, inst);
    else {
    add(passes.slice().sort((a, b) => b.pSuccess - a.pSuccess || b.value - a.value)[0]);
    add(passes.filter((o) => uOf(dir, o.point.x) - u0 > 8 && o.pSuccess > 0.3).sort((a, b) => b.value - a.value)[0]);
    // Renversement vers l'autre côté.
    add(passes.filter((o) => sv(p, o.point.y) > 44 && o.kind === 'lofted' && o.pSuccess > 0.45).sort((a, b) => b.value - a.value)[0], 'Renverser le jeu');
    // Une-deux : passe courte à un partenaire proche quand un adversaire barre la route.
    const blocker = p.team.opponent.active.some((o) => dist(o.pos, p.pos) < 6 && uOf(dir, o.pos.x) > u0);
    const g2 = blocker && passes.filter((o) => o.kind === 'ground' && dist(o.target.pos, p.pos) < 14 && o.pSuccess > 0.7 && uOf(dir, o.target.pos.x) > u0 - 4).sort((a, b) => b.pSuccess - a.pSuccess)[0];
    if (g2) pick.push({ o: { ...g2, giveAndGo: true, label: `Une-deux avec ${g2.target.name}` }, label: null });
    add(opts.filter((o) => o.type === 'cross').sort((a, b) => b.value - a.value)[0]);
    add(opts.filter((o) => o.type === 'shoot' && o.xg > 0.02)[0]);
    add(opts.filter((o) => o.type === 'takeon' || (o.type === 'dribble' && o.pSuccess > 0.6)).sort((a, b) => b.value - a.value)[0]);
    add(opts.find((o) => o.type === 'clear'));
    if (inst) add(inst);
    }
    // Pas de choix évident : on écarte les options nettement dominées.
    if (!pick.length) return null;
    const best = Math.max(...pick.map(({ o }) => o.value));
    const window = Math.max(0.012, Math.abs(best) * 0.45);
    let kept = pick.filter(({ o }) => o.value >= best - window || o === inst);
    // Si une seule option domine, la décision n'a pas d'enjeu : instinct.
    if (kept.length < 2) { this.stats.obvious++; return null; }
    kept = kept.slice(0, 5);
    const options = kept.map(({ o, label }, i) => {
      const risk = 1 - (o.pSuccess ?? 1);
      const forward = o.point ? uOf(dir, o.point.x) - u0 : 0;
      const offensive = o.type === 'cross' || o.type === 'shoot' || o.type === 'takeon' || o.kind === 'through' || forward > 15 || o.giveAndGo;
      const tag = risk > 0.45 ? 'risky' : offensive ? 'offensive' : 'safe';
      let coach = 0;
      if (ctx.focus === 'cover') coach = tag === 'risky' && u0 < 60 ? -1 : 0;
      if (ctx.focus === 'support') coach = offensive && risk < 0.6 ? 0.5 : 0;
      if (ctx.protect) coach += tag === 'safe' ? 0.5 : -0.5;
      if (ctx.chase) coach += offensive ? 0.5 : -0.25;
      const arrows = o.point ? [{ from: { ...p.pos }, to: { ...o.point }, color: tag === 'risky' ? '#ff9b6b' : '#ffe27a', dash: o.type === 'dribble' || o.type === 'takeon' ? [4, 4] : null }] : [];
      if (o.giveAndGo) arrows.push({ from: { ...p.pos }, to: sideWorld(p, Math.min(u0 + 13, p.team.tac.offsideU - 0.6), clamp(v0 + 3, 4, 30)), color: '#7cf0c5', dash: [5, 5] });
      const rings = o.target ? [{ at: { ...o.target.pos }, color: '#ffe27a' }] : [];
      const est = o.type === 'shoot' ? this.read(o.xg, i + 7) : this.read(o.pSuccess ?? 1, i + 7);
      const desc = o.type === 'shoot' ? `Probabilité de but estimée ${pct(est)}.` : `Réussite estimée ${pct(est)}.${o.giveAndGo ? ' Puis appel dans le dos.' : ''}`;
      return { id: 'o' + i, kind: 'onball', opt: o, label: label || o.label || o.type, desc, risk, tag, coach: clamp(coach, -1, 1), preview: { arrows, rings } };
    });
    const defIdx = kept.findIndex((x) => x.o === inst);
    const impact = clamp(Math.max(...kept.map(({ o }) => Math.abs(o.value))) * 8 + (u0 > 60 ? 0.2 : 0) + (press > 0.5 ? 0.15 : 0) + (ctx.late && Math.abs(ctx.diff) <= 1 ? 0.15 : 0), 0, 1);
    return {
      type: 'ON_BALL', key: 'ob' + match.time.toFixed(1), title: this.pack?.onBallTitle || 'Ballon dans les pieds',
      text: press > 0.45 ? 'Vous êtes pressé : décidez vite.' : 'Vous avez un peu de temps.',
      options, defaultId: defIdx >= 0 ? options[defIdx].id : options[0].id, focus: p, impact, ctx,
    };
  }

  // ------------------------------------------------------------ cycle

  prompt(sit) {
    const m = this.match;
    sit.id = ++this.seq;
    sit.createdAt = m.time;
    sit.clock = m.clock();
    sit.timeLimit = this.timeLimit;
    sit.note = this.contextNote(sit.ctx || this.context());
    sit.actors = this.actorsOf(sit);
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

  /** Ajoute une option issue d'une sélection sur le terrain et la choisit (ballon dans les pieds). */
  resolveCustom(customOpt) {
    const sit = this.pending;
    if (!sit) return;
    const o = { id: 'tap', kind: 'onball', opt: customOpt, label: customOpt.label, risk: 1 - (customOpt.pSuccess ?? 1), tag: (customOpt.pSuccess ?? 1) < 0.55 ? 'risky' : 'safe', coach: 0 };
    sit.options.push(o);
    this.resolve('tap');
  }

  apply(sit, opt, { auto = false, silent = false } = {}) {
    const m = this.match, p = this.p;
    if (!opt) return;
    if (opt.kind === 'onball') {
      p.pendingDecision = false;
      p.lastBallAuto = auto;
      p.lastBallAutoAt = m.time;
      if (m.ball.owner === p) {
        const released = executeOption(m, p, opt.opt, null);
        if (released) { m.restartLock = null; p.dribbleDir = null; }
        else p.nextOnBall = m.time + 0.55;
        if (opt.opt.giveAndGo && released) {
          p.intent = { kind: 'giveandgo', until: m.time + 4, since: m.time, from: { ...p.pos }, auto };
          p.nextThink = 0;
        }
        m.events.emit({ type: 'decision', t: m.clock(), player: p, option: opt.opt.type, value: opt.opt.value });
      }
    } else {
      p.intent = { kind: opt.intent, until: m.time + (opt.duration || 4), target: opt.target || null, since: m.time, auto: auto || silent, plan: opt.plan || null, dir: opt.dir || null };
      p.nextThink = 0;
    }
    const rec = { id: sit.id ?? null, type: sit.type, title: sit.title, choice: opt.id, label: opt.label, tag: opt.tag, coach: opt.coach, auto, silent, t: m.clock(), time: m.time, outcome: null };
    if (!silent) this.history.push(rec);
    m.events.emit({ type: 'situation_choice', t: m.clock(), player: p, situation: sit.type, choice: opt.id, label: opt.label, tag: opt.tag, coach: opt.coach, auto, silent });
    if (!silent) {
      this.emitL('resolve', { sit, opt, rec });
      if (this.watch) this.closeWatch(null);
      this.watch = { sit, opt, rec, start: m.time, until: m.time + (sit.type === 'ON_BALL' ? 6 : 9), focus: sit.focus, auto };
    }
  }

  // ------------------------------------------------------------ conséquences

  onEvent(e) {
    const p = this.p, team = p.team;
    if (e.type === 'possession_change') {
      if (e.team !== team) this.transitionAt = this.match.time;
      else this.recoveryAt = this.match.time;
    }
    const w = this.watch;
    if (!w) return;
    const type = w.sit.type;
    const mine = e.player === p;
    const opp = e.player && e.player.team !== team;
    const defensive = FAMILY[type] === 'Défense' || type === 'TRANSITION';
    let verdict = null;
    switch (e.type) {
      case 'goal':
        verdict = e.team === team ? [true, 'But ! L’action a payé.'] : [false, 'But encaissé dans la foulée.'];
        break;
      case 'shot':
        if (opp) verdict = [false, `Frappe adverse de ${e.player.name}.`];
        else if (mine) verdict = [true, 'Vous avez frappé au but.'];
        else if (!defensive) verdict = [true, `Frappe de ${short(e.player)} au bout de l’action.`];
        break;
      case 'tackle':
        if (mine) verdict = e.won ? [true, 'Tacle réussi, ballon récupéré.'] : [false, e.foul ? 'Tacle manqué : faute sifflée.' : 'Tacle manqué : vous êtes battu.'];
        else if (!opp && e.won && defensive) verdict = [true, 'Ballon récupéré par l’équipe.'];
        else if (opp && e.won && e.carrier === p) verdict = [false, 'Ballon perdu sur un tacle.'];
        break;
      case 'dribble':
        if (e.defender === p) verdict = e.success ? [false, `${e.player.name} vous élimine.`] : [true, 'Duel gagné.'];
        else if (mine) verdict = e.success ? [true, 'Adversaire éliminé.'] : [false, 'Dribble raté.'];
        break;
      case 'interception':
        if (mine) verdict = [true, 'Interception.'];
        else if (e.from === p) verdict = [false, 'Passe interceptée.'];
        else if (!opp && defensive) verdict = [true, 'L’équipe récupère le ballon.'];
        break;
      case 'pass_complete':
        if (e.player === p) verdict = [true, `Passe réussie vers ${e.receiver.name}.`];
        else if (e.receiver === p && !defensive) verdict = [true, 'Servi dans la course !'];
        else if (opp && type === 'DEPTH' && e.receiver === w.focus) verdict = [w.opt.id === 'track', w.opt.id === 'track' ? 'Il est servi mais vous êtes au contact.' : 'Il est servi dans votre dos.'];
        break;
      case 'offside':
        if (opp) verdict = [true, 'Hors-jeu signalé : la ligne a tenu.'];
        else if (mine) verdict = [false, 'Hors-jeu : appel trop tôt.'];
        break;
      case 'save':
        if (mine) verdict = [true, e.caught ? 'Arrêt, ballon capté.' : 'Arrêt !'];
        break;
      case 'smother':
        if (mine) verdict = e.won ? [true, 'Sortie dans les pieds réussie.'] : [false, 'Sortie manquée : le but est ouvert.'];
        break;
      case 'clearance':
      case 'header':
        if (mine && defensive) verdict = [true, e.punch ? 'Ballon repoussé aux poings.' : 'Ballon dégagé.'];
        break;
      case 'touch':
        if (mine && e.how === 'catch' && defensive && type !== 'GK_ONE_V_ONE') verdict = [true, 'Ballon capté.'];
        break;
      case 'foul':
        if (mine) verdict = e.tactical ? [null, 'Faute tactique : l’attaque est cassée.'] : [false, 'Faute commise.'];
        break;
      case 'card':
        if (mine) verdict = [false, e.color === 'red' ? 'Carton rouge !' : 'Carton jaune.'];
        break;
      case 'possession_change':
        if (e.team !== team && !defensive) verdict = [false, 'Ballon perdu par l’équipe.'];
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
      const defensive = FAMILY[w.sit.type] === 'Défense' || w.sit.type === 'TRANSITION';
      good = defensive ? true : null;
      text = defensive ? 'Danger écarté.' : 'Action sans suite.';
      neutral = true;
    }
    w.rec.outcome = { good, text };
    const m = this.match;
    m.events.emit({ type: 'situation_outcome', t: m.clock(), player: this.p, situation: w.sit.type, choice: w.opt.id, good, text, neutral, auto: w.auto, defensive: FAMILY[w.sit.type] === 'Défense' || w.sit.type === 'TRANSITION' });
    this.emitL('outcome', { rec: w.rec, good, text });
  }
}
