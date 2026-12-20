// Orchestrateur du match : horloge, phases (engagement, jeu, arrêts de jeu,
// but, mi-temps, fin), boucle de simulation à pas fixe et règles.
import { PITCH, DT } from '../core/constants.js';
import { createRng } from '../core/rng.js';
import { uOf, vOf, toWorld, attackGoal } from '../core/frame.js';
import { clamp, dist, norm } from '../core/vec.js';
import { Team, Ball } from './entities.js';
import { EventBus } from './events.js';
import { Stats } from './stats.js';
import { stepBall, predictBall, movePlayer } from './physics.js';
import { updateTeamTactics, TACTIC_PERIOD, shapeTarget } from './tactics.js';
import { resolveBallContacts, gainPossession, attemptTakeOn } from './actions.js';
import { checkOutOfPlay } from './rules.js';
import { inOwnBox, pressureAt } from './analysis.js';
import { executeOption, listOptions, chooseOption } from './ai/onball.js';
import { sharedAI } from '../control/ai-controller.js';
import { buildSquad } from '../data/teams.js';

export class Match {
  /**
   * @param {object} cfg
   *  home, away : définitions de club (data/teams.js)
   *  seed       : graine aléatoire
   *  halfLength : durée d'une mi-temps simulée (s)
   *  controllers: { [playerId]: controller } contrôleurs spécifiques
   */
  constructor(cfg) {
    this.cfg = { halfLength: 45 * 60, seed: 1, ...cfg };
    this.rng = createRng(this.cfg.seed);
    this.events = new EventBus();
    const home = new Team({ club: cfg.home, squad: buildSquad(cfg.home), side: 'H' });
    const away = new Team({ club: cfg.away, squad: buildSquad(cfg.away), side: 'A' });
    home.opponent = away; away.opponent = home;
    this.teams = [home, away];
    this.ball = new Ball();
    this.time = 0;            // temps simulé total (s)
    this.halfElapsed = 0;
    this.half = 1;
    this.halfLength = this.cfg.halfLength;
    this.stoppage = [0, 0];
    this.phase = 'kickoff';
    this.restart = null;
    this.restartLock = null;
    this.possession = 0;
    this.traj = null;
    this.nextTactics = 0;
    this.lastPass = [null, null];
    this.callForBall = null;
    this.hooks = [];
    this.paused = false;
    this.finished = false;
    this.goalsTimeline = [];
    this.stats = new Stats(this);
    for (const t of this.teams) for (const p of t.players) p.controller = cfg.controllers?.[p.slot.id + ':' + t.side] || sharedAI;
    this.kickoffTeam = this.rng.chance(0.5) ? home : away;
    this.firstKickoff = this.kickoffTeam;
    this.events.on('goal', (e) => this.goalsTimeline.push(e));
    this.setupKickoff(this.kickoffTeam);
  }

  get score() { return [this.stats.team[0].goals, this.stats.team[1].goals]; }

  /** Minute de jeu affichée (format 90'). */
  clock() {
    const base = (this.half - 1) * 45;
    return base + (this.halfElapsed / this.halfLength) * 45;
  }

  addHook(fn) { this.hooks.push(fn); }

  player(id) {
    for (const t of this.teams) for (const p of t.players) if (p.id === id) return p;
    return null;
  }

  // ---------------------------------------------------------------- phases

  placeForKickoff() {
    for (const t of this.teams) {
      for (const p of t.players) {
        const tgt = shapeTarget(this, p, { forceDefense: true });
        let u = Math.min(uOf(t.dir, tgt.x), 48);
        const v = vOf(t.dir, tgt.y);
        const w = toWorld(t.dir, { x: u, y: v });
        p.pos = { ...w }; p.prev = { ...w }; p.vel = { x: 0, y: 0 };
        p.facing = t.dir > 0 ? 0 : Math.PI;
        p.hasBall = false; p.runUntil = -1; p.intent = null;
      }
    }
  }

  setupKickoff(team, { teleport = true, emit = true } = {}) {
    for (const t of this.teams) t.tac.lineU = 30;
    if (teleport) this.placeForKickoff();
    if (teleport) { this.ball.place(PITCH.L / 2, PITCH.W / 2); this.ball.dead = true; }
    const fw = team.active.filter((p) => p.slot.line === 'F' || p.slot.role === 'AM');
    const taker = fw[0] || team.outfield[team.outfield.length - 1] || team.active[0];
    const partner = team.active.filter((p) => p !== taker && !p.isGK && p.slot.line !== 'D')
      .sort((a, b) => b.slot.att.u - a.slot.att.u)[0];
    this.phase = 'kickoff';
    this.restart = { type: 'kickoff', team, pos: { x: PITCH.L / 2, y: PITCH.W / 2 }, taker, partner, readyAt: this.time + (teleport ? 1.2 : 3) };
    this.possession = team.index;
    if (teleport) {
      taker.pos = { x: PITCH.L / 2 - team.dir * 0.6, y: PITCH.W / 2 };
      taker.prev = { ...taker.pos };
    }
    if (emit) this.events.emit({ type: 'kickoff', t: this.clock(), team, half: this.half });
  }

  startRestart(type, team, pos, extra = {}) {
    const ball = this.ball;
    ball.place(clamp(pos.x, 0, PITCH.L), clamp(pos.y, 0, PITCH.W));
    ball.dead = true;
    for (const t of this.teams) for (const p of t.players) { p.hasBall = false; p.runUntil = -1; }
    this.possession = team.index;
    const delay = { throw: 2.2, corner: 4.5, goalkick: 3.5, freekick: 3.5, penalty: 5 }[type] ?? 3;
    let taker;
    const cands = team.active.filter((p) => !p.isGK);
    if (type === 'goalkick') taker = team.gk || cands[0];
    else if (type === 'penalty') taker = cands.slice().sort((a, b) => b.attrs.finishing - a.attrs.finishing)[0];
    else if (type === 'corner') taker = cands.slice().sort((a, b) => b.attrs.crossing - a.attrs.crossing)[0];
    else {
      taker = cands.slice().sort((a, b) => dist(a.pos, pos) - dist(b.pos, pos))[0] || team.active[0];
      if (type === 'freekick' && inOwnBox(team.dir, pos) && team.gk) taker = team.gk;
    }
    this.restart = { type, team, pos: { x: ball.x, y: ball.y }, taker, readyAt: this.time + delay, ...extra };
    if (type === 'freekick') {
      const u = uOf(team.dir, pos.x), v = vOf(team.dir, pos.y);
      const dGoal = Math.hypot(PITCH.L - u, 34 - v);
      this.restart.crossing = u > 70 && !(dGoal < 28 && Math.abs(v - 34) < 16);
      if (dGoal < 30) {
        const opp = team.opponent.outfield.slice().sort((a, b) => dist(a.pos, pos) - dist(b.pos, pos));
        this.restart.wall = opp.slice(0, dGoal < 22 ? 4 : 3);
      }
    }
    this.phase = 'restart';
    this.events.emit({ type: 'restart', t: this.clock(), kind: type, team, pos: { ...this.restart.pos }, taker });
  }

  /** Remise en jeu prête : le tireur reçoit le ballon et doit le jouer. */
  launchRestart() {
    const r = this.restart;
    const taker = r.taker;
    if (dist(taker.pos, r.pos) > 1.5) { taker.pos = { x: r.pos.x - taker.team.dir * 0.4, y: r.pos.y }; }
    this.ball.dead = false;
    this.phase = 'play';
    this.restartLock = r;
    gainPossession(this, taker, r.type === 'goalkick' ? 'restart' : 'restart');
    this.ball.inHands = false;
    taker.controlUntil = this.time;
    taker.nextOnBall = this.time + (r.type === 'penalty' ? 0.6 : 0.25);
  }

  /** Faute : coup franc ou penalty, cartons. */
  foul(offender, victim, { fromBehind = false, tactical = false } = {}) {
    if (this.phase !== 'play') return;
    const rng = this.rng;
    const vTeam = victim.team;
    const pos = { ...victim.pos };
    this.events.emit({ type: 'foul', t: this.clock(), player: offender, victim, pos, tactical });
    // Occasion manifeste ?
    const u = uOf(vTeam.dir, pos.x);
    const goalSide = offender.team.outfield.filter((d) => uOf(vTeam.dir, d.pos.x) > u + 1).length;
    const v = vOf(vTeam.dir, pos.y);
    const clearChance = u > 75 && goalSide === 0 && Math.abs(v - 34) < 20;
    let card = null;
    if (clearChance && rng.chance(0.35)) card = 'red';
    // Faute tactique (volontaire, pour casser une attaque) : avertissement quasi systématique.
    else if (tactical ? rng.chance(0.85) : rng.chance(0.04 + (fromBehind ? 0.16 : 0) + (clearChance ? 0.4 : 0) + offender.attrs.aggression * 0.0006)) card = 'yellow';
    if (card === 'yellow' && offender.yellow >= 1) card = 'red2';
    if (card) {
      if (card === 'yellow') offender.yellow++;
      const color = card === 'yellow' ? 'yellow' : 'red';
      this.events.emit({ type: 'card', t: this.clock(), player: offender, color, second: card === 'red2' });
      if (color === 'red') this.sendOff(offender);
    }
    const box = inOwnBox(offender.team.dir, pos);
    if (box) {
      const spot = { x: vTeam.dir > 0 ? PITCH.L - PITCH.penSpot : PITCH.penSpot, y: PITCH.W / 2 };
      this.startRestart('penalty', vTeam, spot);
      this.events.emit({ type: 'penalty_awarded', t: this.clock(), team: vTeam, offender, victim });
    } else {
      this.startRestart('freekick', vTeam, pos);
    }
  }

  sendOff(p) {
    p.sentOff = true;
    if (p.team.active.length < 7) this.abandoned = true;
    p.hasBall = false;
    if (this.ball.owner === p) this.ball.owner = null;
    p.pos = { x: PITCH.L / 2, y: -4 };
    p.vel = { x: 0, y: 0 };
    p.target = { ...p.pos };
  }

  /** Callback des actions quand un joueur prend possession du ballon. */
  onPossession(p, prevFlight, how) {
    const team = p.team;
    const prevPossession = this.possession;
    this.possession = team.index;
    this.events.emit({ type: 'touch', t: this.clock(), player: p, how });
    if (prevFlight && prevFlight.offside?.has(p.id) && prevFlight.team === team && this.phase === 'play') {
      this.events.emit({ type: 'offside', t: this.clock(), player: p, passer: prevFlight.from });
      // Coup franc indirect pour la défense, à l'endroit de la faute.
      this.ball.owner = null; p.hasBall = false;
      this.startRestart('freekick', team.opponent, { ...p.pos }, { indirect: true });
      return;
    }
    if (prevFlight && ['pass', 'cross', 'throw', 'header'].includes(prevFlight.kind) && prevFlight.from && prevFlight.from !== p) {
      if (prevFlight.team === team) {
        this.events.emit({ type: 'pass_complete', t: this.clock(), player: prevFlight.from, receiver: p, kind: prevFlight.kind });
        this.lastPass[team.index] = { from: prevFlight.from, to: p, time: this.time };
      } else {
        this.events.emit({ type: 'interception', t: this.clock(), player: p, from: prevFlight.from });
      }
    } else if (how === 'interception' || (prevPossession !== team.index && how === 'control' && prevFlight?.kind === 'loose')) {
      this.events.emit({ type: 'recovery', t: this.clock(), player: p });
    }
    if (prevPossession !== team.index) {
      this.events.emit({ type: 'possession_change', t: this.clock(), team, player: p, how });
      this.lastPass[team.index] = null;
    }
  }

  /** Passeur décisif potentiel pour une frappe de p. */
  lastPasserFor(p) {
    const lp = this.lastPass[p.team.index];
    if (lp && lp.to === p && this.time - lp.time < 8) return lp.from;
    return null;
  }

  // ---------------------------------------------------------------- boucle

  /** Avance la simulation d'un pas fixe. */
  step(dt = DT) {
    if (this.finished || this.paused) return;
    this.time += dt;
    if (this.phase !== 'halftime') this.halfElapsed += dt;
    const owner = this.ball.owner;
    for (const t of this.teams) for (const p of t.players) {
      p.prev.x = p.pos.x; p.prev.y = p.pos.y; p.now = this.time;
      // Garde-fou : l'indicateur de possession suit toujours le ballon.
      if (p.hasBall && owner !== p) p.hasBall = false;
    }
    this.ball.prev = { x: this.ball.x, y: this.ball.y, z: this.ball.z };

    if (this.phase === 'goal') {
      if (this.time >= this.goalResumeAt) {
        this.phase = 'kickoff';
        this.ball.place(PITCH.L / 2, PITCH.W / 2);
        this.ball.dead = true;
        this.restart.readyAt = this.time + 2.5;
        this.events.emit({ type: 'kickoff', t: this.clock(), team: this.kickoffTeam, half: this.half });
      }
      this.thinkAll(true);
      this.moveAll(dt);
      this.followBall();
    } else if (this.phase === 'kickoff' || this.phase === 'restart') {
      this.thinkAll(true);
      this.moveAll(dt);
      const r = this.restart;
      const takerReady = dist(r.taker.pos, r.pos) < 1.3;
      if (this.time >= r.readyAt && (takerReady || this.time >= r.readyAt + 4)) this.launchRestart();
    } else if (this.phase === 'play') {
      this.playTick(dt);
    }

    this.stats.tick(dt);
    for (const h of this.hooks) h(this, dt);
    this.checkPeriodEnd();
  }

  thinkAll(force = false) {
    if (this.time >= this.nextTactics || force) {
      for (const t of this.teams) updateTeamTactics(this, t, this.traj);
      this.nextTactics = this.time + TACTIC_PERIOD;
    }
    for (const t of this.teams) {
      for (const p of t.players) {
        if (p.sentOff) continue;
        if (this.ball.owner === p && this.phase === 'play') continue;
        if (this.time >= p.nextThink || force) {
          p.controller.think(this, p);
          p.lastThink = this.time;
          const fast = p.assignment?.type === 'press' || p.assignment?.type === 'chase' || p.isGK;
          // Anticipation (V1.2) : un joueur qui lit le jeu réagit plus tôt.
          const ant = 1.3 - (p.attrs.anticipation ?? 60) / 200;
          p.nextThink = this.time + (fast ? 0.12 : (0.22 + this.rng.next() * 0.12) * ant);
        }
      }
    }
  }

  playTick(dt) {
    const ball = this.ball;
    this.traj = ball.owner ? null : predictBall(ball, 3.5, 0.1);
    this.thinkAll();
    // Porteur du ballon
    const c = ball.owner;
    if (c && !c.sentOff) this.carrierTick(c);
    this.moveAll(dt);
    this.followBall();
    if (!ball.owner) {
      stepBall(ball, dt);
      resolveBallContacts(this);
      if (this.phase !== 'play') return;
      const out = checkOutOfPlay(this);
      if (out) this.handleOut(out);
    }
  }

  carrierTick(c) {
    const now = this.time;
    const ball = this.ball;
    const r = this.restartLock;
    // Le gardien garde le ballon en main un court instant.
    const gkWait = ball.inHands && now - (c.ballSince ?? now) < 1.6;
    if (now >= c.controlUntil && now >= c.nextOnBall && !gkWait && !c.pendingDecision) {
      const opt = c.controller.onBall(this, c, r);
      if (c.pendingDecision) return; // décision humaine en attente (match suspendu)
      c.nextOnBall = now + 0.28 + this.rng.next() * 0.12;
      if (opt) {
        const released = executeOption(this, c, opt, r);
        if (released) { this.restartLock = null; c.dribbleDir = null; }
        this.events.emit({ type: 'decision', t: this.clock(), player: c, option: opt.type, value: opt.value });
        if (released) return;
      } else if (r) {
        // Aucune option sur arrêt de jeu : jouer long vers l'avant.
        const opts = listOptions(this, c, {});
        const o = chooseOption(this, c, opts.filter((x) => x.type === 'pass' || x.type === 'clear'));
        if (o) { executeOption(this, c, o, r); this.restartLock = null; return; }
      }
    }
    if (!ball.owner || ball.owner !== c) return;
    if (r) { c.target = { ...c.pos }; c.pace = 'walk'; return; }
    // Porteur gêné par un adversaire au contact : il ne peut pas courir librement.
    c.harassed = c.team.opponent.active.some((o) => dist(o.pos, c.pos) < 1.6 && o.stunUntil <= now);
    // Un défenseur se dresse sur le chemin : on ne passe pas « à travers », il faut le duel.
    if (c.dribbleDir && (c.takeOnCdUntil ?? 0) < now) {
      for (const o of c.team.opponent.active) {
        if (o.stunUntil > now || o.isGK) continue;
        const dx = o.pos.x - c.pos.x, dy = o.pos.y - c.pos.y;
        const d = Math.hypot(dx, dy);
        if (d < 1.4 && (dx * c.dribbleDir.x + dy * c.dribbleDir.y) / (d || 1) > 0.35) {
          attemptTakeOn(this, c, o);
          if (this.ball.owner !== c) return;
          break;
        }
      }
    }
    // Déplacement du porteur.
    if (c.dribbleDir && (c.dribbleUntil ?? 0) > now - 0.5) {
      c.target = { x: clamp(c.pos.x + c.dribbleDir.x * 4, 0.8, PITCH.L - 0.8), y: clamp(c.pos.y + c.dribbleDir.y * 4, 0.8, PITCH.W - 0.8) };
      c.pace = (c.burstUntil ?? 0) > now ? 'sprint' : 'run';
    } else {
      // Protéger le ballon : s'écarter légèrement de la pression.
      let ax = 0, ay = 0;
      for (const o of c.team.opponent.active) {
        const d = dist(o.pos, c.pos);
        if (d < 5 && d > 0.01) { ax += (c.pos.x - o.pos.x) / d / d; ay += (c.pos.y - o.pos.y) / d / d; }
      }
      const n = norm({ x: ax, y: ay });
      c.target = { x: clamp(c.pos.x + n.x * 1.5, 0.8, PITCH.L - 0.8), y: clamp(c.pos.y + n.y * 1.5, 0.8, PITCH.W - 0.8) };
      c.pace = ball.inHands ? 'walk' : 'jog';
    }
  }

  moveAll(dt) {
    const all = [];
    for (const t of this.teams) for (const p of t.players) if (!p.sentOff) { movePlayer(p, dt); all.push(p); }
    // Séparation simple : les joueurs ne se superposent pas.
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i], b = all[j];
        const dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 0.64 && d2 > 1e-6) {
          const d = Math.sqrt(d2), push = 0.8 - d;
          // Le porteur du ballon cède le terrain face à un adversaire qui tient sa position.
          let ka = 0.5;
          if (a.team !== b.team) {
            if (a.hasBall) ka = 0.85; else if (b.hasBall) ka = 0.15;
          }
          a.pos.x -= (dx / d) * push * ka; a.pos.y -= (dy / d) * push * ka;
          b.pos.x += (dx / d) * push * (1 - ka); b.pos.y += (dy / d) * push * (1 - ka);
        }
      }
    }
  }

  followBall() {
    const ball = this.ball;
    const o = ball.owner;
    if (!o) return;
    const off = o.isGK && ball.inHands ? 0.3 : 0.55;
    ball.x = clamp(o.pos.x + Math.cos(o.facing) * off, 0.05, PITCH.L - 0.05);
    ball.y = clamp(o.pos.y + Math.sin(o.facing) * off, 0.05, PITCH.W - 0.05);
    ball.z = ball.inHands ? 1 : 0;
    ball.vx = o.vel.x; ball.vy = o.vel.y; ball.vz = 0;
  }

  handleOut(out) {
    const ball = this.ball;
    if (out.type === 'goal') {
      const team = out.team;
      const lastTouch = ball.lastTouch;
      const ownGoal = lastTouch && lastTouch.team !== team;
      const scorer = ownGoal ? lastTouch : (ball.flight?.kind === 'shot' ? ball.flight.from : lastTouch);
      const assistCand = !ownGoal && scorer ? this.lastPasserFor(scorer) : null;
      this.events.emit({ type: 'goal', t: this.clock(), team, scorer, ownGoal, assist: assistCand && assistCand !== scorer ? assistCand : null, score: null });
      const last = this.events.log[this.events.log.length - 1];
      last.score = [...this.score];
      ball.dead = true;
      ball.owner = null;
      ball.vx *= 0.2; ball.vy *= 0.2; ball.vz = 0;
      ball.x = clamp(ball.x, -1.5, PITCH.L + 1.5);
      this.kickoffTeam = team.opponent;
      this.setupKickoff(this.kickoffTeam, { teleport: false, emit: false });
      this.phase = 'goal';
      this.goalResumeAt = this.time + 4;
      this.stoppage[this.half - 1] += 30;
      return;
    }
    if (out.type === 'throw') this.startRestart('throw', out.team, out.pos);
    else if (out.type === 'corner') this.startRestart('corner', out.team, out.pos);
    else if (out.type === 'goalkick') this.startRestart('goalkick', out.team, out.pos);
    this.events.emit({ type: 'out', t: this.clock(), kind: out.type, team: out.team });
  }

  checkPeriodEnd() {
    if (this.abandoned && !this.finished) {
      this.phase = 'fulltime'; this.finished = true;
      this.events.emit({ type: 'fulltime', t: this.clock(), score: [...this.score], abandoned: true });
      return;
    }
    if (this.phase === 'halftime') return;
    const limit = this.halfLength + this.stoppage[this.half - 1] * (this.halfLength / 2700);
    if (this.halfElapsed < limit) return;
    // Attendre que le ballon soit dans une zone neutre (ou 15 s max).
    const bu = this.ball.x;
    const neutral = this.phase !== 'play' || (bu > 30 && bu < 75) || this.halfElapsed > limit + 15;
    if (!neutral) return;
    if (this.half === 1) {
      this.phase = 'halftime';
      this.events.emit({ type: 'halftime', t: this.clock(), score: [...this.score] });
      this.halftimeResume = true;
    } else {
      this.phase = 'fulltime';
      this.finished = true;
      this.events.emit({ type: 'fulltime', t: this.clock(), score: [...this.score] });
    }
  }

  /** Reprise de la seconde mi-temps (appelée par l'interface ou automatiquement). */
  startSecondHalf() {
    if (this.phase !== 'halftime') return;
    this.half = 2;
    this.halfElapsed = 0;
    for (const t of this.teams) {
      t.dir *= -1;
      for (const p of t.players) p.stamina = Math.min(1, p.stamina + 0.12);
    }
    this.kickoffTeam = this.firstKickoff.opponent;
    this.setupKickoff(this.kickoffTeam);
  }

  /** Simulation complète sans interface (tests, calibrage). */
  runToEnd(maxSteps = 1e7) {
    let n = 0;
    while (!this.finished && n++ < maxSteps) {
      if (this.phase === 'halftime') this.startSecondHalf();
      if (this.paused) { if (this.autoResolve) this.autoResolve(this); else break; }
      this.step(DT);
    }
    return this;
  }
}
