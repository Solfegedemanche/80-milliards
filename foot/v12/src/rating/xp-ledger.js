// Relevé des actions du joueur incarné pendant un match (V1.2).
//
// Chaque action réellement produite par le moteur crédite les habilités
// qu'elle sollicite (points bruts). Le relevé est indépendant de l'interface :
// un match simulé produit exactement le même relevé qu'un match joué dont les
// décisions seraient les mêmes. Les décisions prises par le joueur (et non à
// l'instinct) créditent en plus la lecture du jeu.
import { uOf } from '../core/frame.js';
import { pressureAt } from '../engine/analysis.js';

export class XpLedger {
  constructor(match, player) {
    this.match = match;
    this.p = player;
    this.reset();
    match.events.on('*', (e) => this.onEvent(e));
    match.addHook((m, dt) => this.tick(dt));
  }

  /** Remise à zéro (entrée en jeu d'un remplaçant). */
  reset() {
    this.raw = {};
    this.count = {};
    this.sprintTime = 0;
    this.runTime = 0;
    this.playTime = 0;
  }

  add(k, v, why) {
    this.raw[k] = (this.raw[k] || 0) + v;
    if (why) this.count[why] = (this.count[why] || 0) + 1;
  }

  tick(dt) {
    const m = this.match, p = this.p;
    if (m.phase !== 'play' || p.sentOff) return;
    this.playTime += dt;
    const sp = Math.hypot(p.vel.x, p.vel.y);
    if (sp > 6.8) this.sprintTime += dt;
    if (sp > 4.2) this.runTime += dt;
  }

  /** Courses : secondes de sprint ramenées à 90 minutes de jeu. */
  get sprint() { return this.match.halfLength ? (this.sprintTime / (this.match.halfLength * 2)) * 90 * 0.08 : 0; }
  /** Volume de course relatif (0–1). */
  get effort() { return this.playTime ? Math.min(1, (this.runTime / this.playTime) * 3.2) : 0.6; }

  onEvent(e) {
    const p = this.p, m = this.match, team = p.team;
    const me = e.player === p;
    const press = () => pressureAt(p.pos, team.opponent.active);
    switch (e.type) {
      case 'pass':
        if (!me) break;
        if (e.kind === 'cross') this.add('crossing', 2.2, 'cross');
        else if (p.isGK) this.add((e.dist ?? 20) > 30 ? 'kicking' : 'shortPassing', 1.2, 'gkpass');
        else if (e.sub === 'lofted' || (e.dist ?? 0) > 26) this.add('longPassing', 2, 'long');
        else this.add('shortPassing', 0.7, 'short');
        if (e.sub === 'through') { this.add('vision', 1.8, 'through'); this.add('creativity', 1, null); }
        if (e.weak) this.add('weakFoot', 1.6, 'weak');
        if (e.oneTouch) { this.add('firstTouch', 1.2, 'onetouch'); this.add('creativity', 0.8, null); }
        if (press() > 0.5) this.add('composure', 0.6, null);
        break;
      case 'pass_complete':
        if (me) {
          const k = e.kind === 'cross' ? 'crossing' : p.isGK ? 'kicking' : (e.sub === 'lofted' ? 'longPassing' : 'shortPassing');
          this.add(k, e.kind === 'cross' ? 2.5 : 0.9, 'passOk');
          if (uOf(team.dir, e.receiver.pos.x) > 80 && !p.isGK) this.add('vision', 0.8, null);
        }
        if (e.receiver === p && e.player !== p) {
          this.add('firstTouch', 0.9 + (press() > 0.45 ? 0.8 : 0), 'receive');
          if (press() > 0.45) this.add('agility', 0.4, null);
        }
        break;
      case 'dribble':
        if (me) {
          this.add('dribbling', e.success ? 3.5 : 1.2, e.success ? 'dribbleOk' : 'dribbleKo');
          this.add('agility', e.success ? 1.8 : 0.6, null);
          if (e.success && uOf(team.dir, p.pos.x) > 70) this.add('creativity', 1, null);
        } else if (e.defender === p && !e.success) {
          this.add('marking', 3, 'duelWon'); this.add('agility', 0.8, null);
        } else if (e.defender === p) this.add('marking', 0.8, 'duelLost');
        break;
      case 'shot':
        if (!me) break;
        if (e.header) { this.add('heading', 3, 'headShot'); this.add('jumping', 1.5, null); }
        else if (e.volley) this.add('volleys', 4.5, 'volley');
        else if ((e.dist ?? 0) > 16) this.add('longShots', 3, 'longShot');
        else this.add('finishing', 2.6, 'shot');
        if (e.onTarget) this.add(e.header ? 'heading' : e.volley ? 'volleys' : (e.dist ?? 0) > 16 ? 'longShots' : 'finishing', 1.2, null);
        if (e.weak) this.add('weakFoot', 1.8, 'weak');
        if (press() > 0.45) this.add('composure', 1, null);
        break;
      case 'goal':
        if (e.scorer === p && !e.ownGoal) { this.add('composure', 2.5, 'goal'); this.add('finishing', 2, null); }
        if (e.assist === p) { this.add('vision', 2.5, 'assist'); this.add('creativity', 1.2, null); }
        break;
      case 'header':
        if (me) { this.add('heading', 2, 'header'); this.add('jumping', 1.6, null); }
        break;
      case 'clearance':
        if (me) {
          if (e.punch) { this.add('gkRushing', 2, 'punch'); this.add('jumping', 1.2, null); }
          else if (e.header) { this.add('heading', 1.8, 'headClear'); this.add('jumping', 1.4, null); this.add('strength', 0.6, null); }
          else if (p.isGK) this.add('kicking', 0.8, null);
          else this.add('positioning', 0.8, 'clear');
        }
        break;
      case 'tackle':
        if (me) {
          if (e.won) { this.add('tackling', 3.6, 'tackleOk'); this.add('strength', 0.8, null); }
          else this.add('tackling', 1.2, 'tackleKo');
        } else if (e.carrier === p && !e.won) this.add('strength', 1, 'shield');
        break;
      case 'interception':
        if (me) { this.add('interceptions', 3.6, 'interception'); this.add('anticipation', 1.4, null); this.add('positioning', 0.8, null); }
        break;
      case 'recovery':
        if (me) { this.add('anticipation', 1.6, 'recovery'); this.add('positioning', 0.6, null); }
        break;
      case 'block':
        if (me) { this.add('positioning', 2, 'block'); this.add('concentration', 1, null); }
        break;
      case 'save':
        if (me) {
          this.add('reflexes', 3, 'save');
          if (e.caught) this.add('handling', 2.2, null); else this.add('diving', 2.4, null);
        }
        break;
      case 'smother':
        if (me) this.add('gkRushing', e.won ? 5 : 1.8, e.won ? 'smotherOk' : 'smotherKo');
        break;
      case 'keeper_beaten':
        if (me) this.add(e.isShot ? 'diving' : 'handling', 0.8, null);
        break;
      case 'touch':
        if (me && p.isGK && e.how === 'catch' && m.ball.flight == null) {
          const cross = m.events.log.slice(-6).find((x) => x.type === 'pass' && x.kind === 'cross' && x.player.team !== team);
          if (cross) { this.add('handling', 3, 'claim'); this.add('jumping', 1.6, null); this.add('gkRushing', 1, null); }
        }
        break;
      case 'offside':
        if (me) this.add('anticipation', 0.4, 'offside');
        break;
      case 'situation_outcome':
        // Décision prise par le joueur lui-même et validée par le jeu : lecture.
        if (me && e.good && !e.auto && !e.neutral) { this.add('anticipation', 2, 'readOk'); this.add(e.defensive ? 'positioning' : 'vision', 1.4, null); }
        break;
      default: break;
    }
  }
}
