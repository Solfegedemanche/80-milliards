// Calibration V1.3 : le match « simulé rapide » (avance rapide) comparé au moteur complet,
// sur les mêmes semaines et les mêmes états. Objectif : aucune pénalité de simulation.
//   node tools/calibrate-v13.mjs [semaines]
import { createRng } from '../src/core/rng.js';
import { finalizeProfile, randomProfile } from '../src/career/player.js';
import { createSession, enterAtHalftime, applyCoachMentality } from '../src/game/session.js';
import { createSeason, simulateWeek, weekMatchConfig, summarizeLeagueMatch, matchXp, computeSelection, confirmPlan, simulateTraining } from '../src/career/season.js';
import { quickMatch } from '../src/career/pace.js';

const WEEKS = Number(process.argv[2] || 8);
const FAMS = [['GK', 'mirevent'], ['CB', 'corvelune'], ['LB', 'hautepierre'], ['DM', 'portaurore'], ['CM', 'sablecourt'], ['AM', 'valdeceze'], ['RW', 'mirevent'], ['ST', 'portaurore']];
const clone = (x) => JSON.parse(JSON.stringify(x));

function engineMatch(season, profile) {
  const cfg = weekMatchConfig(season, profile);
  const s = createSession({ homeClub: cfg.homeClub, awayClub: cfg.awayClub, slot: cfg.slot, player: cfg.player, seed: cfg.seed, halfLength: cfg.halfLength, level: 'key', headless: true });
  applyCoachMentality(s, cfg.mentality);
  if (cfg.sub) enterAtHalftime(s, cfg.sub);
  s.match.runToEnd();
  return summarizeLeagueMatch(s, { simulated: true });
}
const xpOf = (season, m) => Object.values(matchXp(season, m)).reduce((a, b) => a + b, 0);

export function compare(pos, ac, weeks = WEEKS, seed = 3) {
  const profile = finalizeProfile(randomProfile(createRng(seed * 31 + pos.length), pos));
  const career = { v: 1, model: 3, profile, signed: { academyId: ac }, detection: { seed }, log: [] };
  const season = createSeason(career);
  const E = [], Q = [];
  for (let w = 0; w < weeks; w++) {
    const probe = clone(season);
    if (probe.cur.step === 'plan') confirmPlan(probe);
    if (probe.cur.step === 'training') simulateTraining(probe);
    if (probe.cur.step === 'event') probe.cur.step = 'selection';
    if (!probe.cur.selection) computeSelection(probe);
    const st = probe.cur.selection?.status;
    if (probe.cur.fixture && (st === 'titulaire' || st === 'remplacant')) {
      const e = engineMatch(probe, profile), q = quickMatch(probe);
      e.xp = xpOf(probe, e); q.xp = xpOf(probe, q);
      E.push(e); Q.push(q);
    }
    simulateWeek(season, profile);
  }
  const avg = (l, f) => (l.length ? l.reduce((a, x) => a + f(x), 0) / l.length : NaN);
  return {
    pos, n: E.length,
    engine: { rating: avg(E, (m) => m.rating), xp: avg(E, (m) => m.xp), goals: avg(E, (m) => m.goals || 0) },
    quick: { rating: avg(Q, (m) => m.rating), xp: avg(Q, (m) => m.xp), goals: avg(Q, (m) => m.goals || 0) },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows = [];
  for (const [pos, ac] of FAMS) for (const seed of (process.argv[3] || '3,7').split(',').map(Number)) {
    const r = compare(pos, ac, WEEKS, seed);
    rows.push(r);
    console.log(`${pos} s${seed} n=${r.n} | note moteur ${r.engine.rating.toFixed(2)} rapide ${r.quick.rating.toFixed(2)} | xp moteur ${r.engine.xp.toFixed(2)} rapide ${r.quick.xp.toFixed(2)} | buts ${r.engine.goals.toFixed(2)} / ${r.quick.goals.toFixed(2)}`);
  }
  const all = (k, f) => rows.reduce((a, r) => a + r[k][f] * r.n, 0) / rows.reduce((a, r) => a + r.n, 0);
  console.log(`GLOBAL note ${all('engine', 'rating').toFixed(2)} / ${all('quick', 'rating').toFixed(2)} · xp ${all('engine', 'xp').toFixed(2)} / ${all('quick', 'xp').toFixed(2)}`);
}
