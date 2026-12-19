// Mesure des normes de points par poste : matchs IA (aucune décision
// interactive, le joueur incarné joue « à l'instinct »), points ramenés à 90′.
// Usage : node tools/calibrate-roles.mjs [familles] [graines] [mi-temps]
import { createSession } from '../src/game/session.js';
import { getClub } from '../src/data/teams.js';
import { ROLE_AXES } from '../src/rating/role-evaluator.js';

const SLOT = { GK: 'GK', CB: 'LCB', DM: 'DM', CM: 'LCM', AM: 'AM', W: 'LW', ST: 'ST' };
const fams = (process.argv[2] || Object.keys(SLOT).join(',')).split(',');
const nSeeds = +(process.argv[3] || 12);
const half = +(process.argv[4] || 900);
const out = {};
for (const fam of fams) {
  const homeClub = fam === 'AM' ? { ...getClub('mirevent'), formation: '4-2-3-1' } : getClub('mirevent');
  const rows = [];
  for (let seed = 101; seed < 101 + nSeeds; seed++) {
    for (const opponent of ['sablecourt', 'corvelune', 'hautepierre']) {
      const s = createSession({ seed, opponent, halfLength: half, level: 'off', headless: true, slot: SLOT[fam], homeClub });
      s.match.runToEnd();
      const ev = s.evaluator;
      const k = 5400 / Math.max(1, ev.playTime);
      const r = {};
      for (const [a, , kind] of ROLE_AXES[fam]) if (kind === 'pts') {
        let raw = ev.pts[a];
        if (fam === 'GK' && a === 'arrets') raw += (ev.role.xgFaced - ev.role.conceded) * 0.8;
        r[a] = { per90: raw * k, raw, f: ev.playTime / 5400 };
      }
      rows.push(r);
    }
  }
  out[fam] = {};
  for (const [a, , kind] of ROLE_AXES[fam]) if (kind === 'pts') {
    const xs = rows.map((r) => r[a].per90);
    const mean = xs.reduce((x, y) => x + y, 0) / xs.length;
    // Écart-type ramené à 90′ : la variance des points croît comme le temps joué.
    const zs = rows.map((r) => (r[a].raw - mean * r[a].f) / Math.sqrt(r[a].f));
    const sd = Math.sqrt(zs.reduce((x, y) => x + y * y, 0) / zs.length);
    out[fam][a] = { mean: Math.round(mean * 100) / 100, sd: Math.max(0.2, Math.round(sd * 100) / 100) };
  }
  console.log(fam, JSON.stringify(out[fam]));
}
