// Calibrage : simule N matchs IA contre IA (en parallèle) et affiche les moyennes.
// Usage : node tools/calibrate.mjs [N] [minutesParMiTemps] [graineDeBase]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import { Match } from '../src/engine/match.js';
import { CLUBS } from '../src/data/teams.js';

const KEYS = ['goals', 'shots', 'onTarget', 'xg', 'passes', 'passesOk', 'crosses', 'tackles', 'tacklesWon', 'interceptions', 'fouls', 'yellows', 'reds', 'corners', 'offsides', 'saves'];

function runOne(i, half, base) {
  const home = CLUBS[0];
  const away = CLUBS[1 + (i % (CLUBS.length - 1))];
  const t0 = Date.now();
  const ov = process.env.CAL_INSTR ? JSON.parse(process.env.CAL_INSTR) : null;
  const h = ov ? { ...home, instructions: { ...home.instructions, ...ov } } : home;
  const a = ov ? { ...away, instructions: { ...away.instructions, ...ov } } : away;
  const m = new Match({ home: h, away: a, seed: base + i, halfLength: half * 60 });
  m.runToEnd();
  const s = m.stats.team;
  const tot = {};
  for (const k of KEYS) tot[k] = s[0][k] + s[1][k];
  return {
    i, ms: Date.now() - t0, tot, score: m.score, poss: m.stats.possessionPct(0),
    line: `#${i} ${home.short} ${m.score[0]}-${m.score[1]} ${away.short} | tirs ${s[0].shots}-${s[1].shots} cadrés ${s[0].onTarget}-${s[1].onTarget} xG ${s[0].xg.toFixed(2)}-${s[1].xg.toFixed(2)} | passes ${s[0].passesOk}/${s[0].passes} ${s[1].passesOk}/${s[1].passes} | poss ${m.stats.possessionPct(0)}% | fautes ${s[0].fouls + s[1].fouls} corners ${s[0].corners + s[1].corners} HJ ${s[0].offsides + s[1].offsides}`,
  };
}

if (!isMainThread) {
  const { ids, half, base } = workerData;
  for (const i of ids) parentPort.postMessage(runOne(i, half, base));
} else {
  const N = Number(process.argv[2] || 12);
  const half = Number(process.argv[3] || 45);
  const base = Number(process.argv[4] || 1000);
  const W = Math.max(1, Math.min(N, os.cpus().length));
  const results = [];
  await Promise.all(Array.from({ length: W }, (_, w) => new Promise((resolve, reject) => {
    const ids = [];
    for (let i = w; i < N; i += W) ids.push(i);
    const worker = new Worker(new URL(import.meta.url), { workerData: { ids, half, base } });
    worker.on('message', (r) => results.push(r));
    worker.on('error', reject);
    worker.on('exit', resolve);
  })));
  results.sort((a, b) => a.i - b.i);
  if (!process.env.QUIET) for (const r of results) console.log(r.line);
  const sum = Object.fromEntries(KEYS.map((k) => [k, 0]));
  let draws = 0, homeW = 0, ms = 0;
  for (const r of results) {
    for (const k of KEYS) sum[k] += r.tot[k];
    if (r.score[0] === r.score[1]) draws++; else if (r.score[0] > r.score[1]) homeW++;
    ms += r.ms;
  }
  console.log(`\nMoyennes par match (deux équipes cumulées), ${N} matchs de 2×${half} min :`);
  console.log('  ' + KEYS.map((k) => `${k} ${(sum[k] / N).toFixed(1)}`).join(' | '));
  console.log(`  réussite passes ${(100 * sum.passesOk / sum.passes).toFixed(1)}% | tirs cadrés ${(100 * sum.onTarget / sum.shots).toFixed(0)}% | buts/xG ${(sum.goals / sum.xg).toFixed(2)}`);
  console.log(`  nuls ${draws}/${N}, victoires domicile ${homeW}/${N}, calcul moyen ${(ms / N).toFixed(0)} ms/match`);
}
