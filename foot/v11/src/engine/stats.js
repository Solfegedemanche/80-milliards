// Statistiques d'équipe et individuelles, alimentées uniquement par les événements.

const teamBlank = () => ({
  goals: 0, shots: 0, onTarget: 0, xg: 0, passes: 0, passesOk: 0, crosses: 0,
  tackles: 0, tacklesWon: 0, interceptions: 0, fouls: 0, yellows: 0, reds: 0,
  corners: 0, offsides: 0, possessionTime: 0, saves: 0, clearances: 0,
});

const playerBlank = () => ({
  touches: 0, passes: 0, passesOk: 0, keyPasses: 0, assists: 0, goals: 0, shots: 0,
  crosses: 0, crossesOk: 0, tackles: 0, tacklesWon: 0, interceptions: 0, dribbledPast: 0,
  dribbles: 0, dribblesOk: 0, fouls: 0, clearances: 0, blocks: 0, lost: 0, saves: 0, distance: 0,
  yellow: 0, red: 0,
});

export class Stats {
  constructor(match) {
    this.match = match;
    this.team = [teamBlank(), teamBlank()];
    this.player = new Map();
    for (const t of match.teams) for (const p of t.players) this.player.set(p.id, playerBlank());
    const bus = match.events;
    const ps = (p) => (p ? this.player.get(p.id) : null);
    bus.on('pass', (e) => {
      this.team[e.player.team.index].passes++; ps(e.player).passes++;
      if (e.kind === 'cross') { this.team[e.player.team.index].crosses++; ps(e.player).crosses++; }
    });
    bus.on('pass_complete', (e) => {
      this.team[e.player.team.index].passesOk++; ps(e.player).passesOk++;
      if (e.kind === 'cross') ps(e.player).crossesOk++;
    });
    bus.on('interception', (e) => { this.team[e.player.team.index].interceptions++; ps(e.player).interceptions++; if (e.from) ps(e.from).lost++; });
    bus.on('shot', (e) => {
      const t = this.team[e.player.team.index];
      t.shots++; t.xg += e.xg || 0; ps(e.player).shots++;
      if (e.keyPasser) ps(e.keyPasser).keyPasses++;
    });
    bus.on('shot_on_target', (e) => { this.team[e.player.team.index].onTarget++; });
    bus.on('save', (e) => { this.team[e.player.team.index].saves++; ps(e.player).saves++; });
    bus.on('block', (e) => { ps(e.player).blocks++; });
    bus.on('goal', (e) => {
      this.team[e.team.index].goals++;
      if (e.scorer && !e.ownGoal) ps(e.scorer).goals++;
      if (e.assist) ps(e.assist).assists++;
    });
    bus.on('tackle', (e) => {
      const t = this.team[e.player.team.index];
      t.tackles++; ps(e.player).tackles++;
      if (e.won) { t.tacklesWon++; ps(e.player).tacklesWon++; }
      else ps(e.player).dribbledPast++;
      if (e.won && e.carrier) ps(e.carrier).lost++;
    });
    bus.on('dribble', (e) => {
      ps(e.player).dribbles++;
      if (e.success) { ps(e.player).dribblesOk++; if (e.defender) ps(e.defender).dribbledPast++; }
      else ps(e.player).lost++;
    });
    bus.on('foul', (e) => { this.team[e.player.team.index].fouls++; ps(e.player).fouls++; });
    bus.on('card', (e) => {
      const t = this.team[e.player.team.index];
      if (e.color === 'red') { t.reds++; ps(e.player).red++; } else { t.yellows++; ps(e.player).yellow++; }
    });
    bus.on('restart', (e) => {
      if (e.kind === 'corner') this.team[e.team.index].corners++;
    });
    bus.on('offside', (e) => { this.team[e.player.team.index].offsides++; });
    bus.on('clearance', (e) => { this.team[e.player.team.index].clearances++; ps(e.player).clearances++; });
    bus.on('touch', (e) => { ps(e.player).touches++; });
  }
  tick(dt) {
    const m = this.match;
    if (m.phase === 'play' && m.possession !== null) this.team[m.possession].possessionTime += dt;
    for (const t of m.teams) for (const p of t.players) {
      const s = this.player.get(p.id);
      s.distance += Math.hypot(p.pos.x - p.prev.x, p.pos.y - p.prev.y);
    }
  }
  possessionPct(i) {
    const a = this.team[0].possessionTime, b = this.team[1].possessionTime;
    if (a + b === 0) return 50;
    return Math.round((100 * this.team[i].possessionTime) / (a + b));
  }
}
