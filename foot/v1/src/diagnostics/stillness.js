// Diagnostic des immobilisations anormales.
//
// Un joueur arrêté n'est pas forcément un problème : tenir la ligne, attendre
// sur un coup de pied arrêté ou rester dans sa zone sont des arrêts justifiés.
// Ce moniteur ne signale que les cas où l'état interne est incohérent :
//  - blocked    : le joueur veut aller quelque part (cible lointaine) mais ne bouge pas ;
//  - no_think   : le joueur n'est plus réévalué par son contrôleur ;
//  - stale_ball : il croit avoir le ballon alors qu'il ne l'a plus ;
//  - stale_wait : une décision en attente alors que le match n'est pas suspendu ;
//  - frozen_intent : une intention le maintient immobile loin de l'action.
// Chaque épisode est enregistré avec l'état complet pour l'analyse.
import { dist } from '../core/vec.js';

export class StillnessMonitor {
  constructor(match, players = null, { threshold = 2.5 } = {}) {
    this.match = match;
    this.players = players || match.teams.flatMap((t) => t.players);
    this.threshold = threshold;
    this.state = new Map();
    this.episodes = [];
    match.addHook(() => this.tick());
  }

  tick() {
    const m = this.match;
    if (m.phase !== 'play' || m.paused) { this.state.clear(); return; }
    const now = m.time;
    for (const p of this.players) {
      if (p.sentOff) continue;
      const st = this.state.get(p.id) || { still: 0, flags: {} };
      const speed = Math.hypot(p.pos.x - p.prev.x, p.pos.y - p.prev.y) / 0.05;
      const tgtD = p.target ? dist(p.pos, p.target) : 0;
      st.still = speed < 0.3 ? st.still + 0.05 : 0;
      const flags = {
        blocked: st.still >= this.threshold && tgtD > 2.5 && p.stunUntil <= now && m.ball.owner !== p,
        no_think: m.ball.owner !== p && p.lastThink != null && now - p.lastThink > 1.5,
        stale_ball: p.hasBall && m.ball.owner !== p,
        stale_wait: !!p.pendingDecision && !m.paused,
        frozen_intent: st.still >= 4 && !!p.intent && dist(p.pos, m.ball.pos) > 12 && m.ball.owner !== p,
      };
      for (const [k, on] of Object.entries(flags)) {
        const since = st.flags[k];
        if (on && since == null) st.flags[k] = now;
        if (!on && since != null) delete st.flags[k];
        // On n'enregistre un épisode qu'une fois, après une durée minimale.
        if (on && since != null && now - since >= (k === 'blocked' || k === 'frozen_intent' ? 0 : 0.5) && !st[`logged_${k}`]) {
          st[`logged_${k}`] = true;
          this.episodes.push({
            kind: k, t: m.clock(), time: now, player: p.name, id: p.id,
            mode: p.mode, pace: p.pace, intent: p.intent?.kind || null, target: p.target && { ...p.target },
            pos: { ...p.pos }, targetDist: +tgtD.toFixed(1), stunned: p.stunUntil > now,
            hasBall: p.hasBall, owner: m.ball.owner?.id || null, pending: !!p.pendingDecision,
          });
        }
        if (!on) st[`logged_${k}`] = false;
      }
      this.state.set(p.id, st);
    }
  }

  summary() {
    const c = {};
    for (const e of this.episodes) c[e.kind] = (c[e.kind] || 0) + 1;
    return c;
  }
}
