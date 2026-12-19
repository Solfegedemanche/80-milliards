// Calibrage V1.2 des normes de notation, dans les conditions réelles de jeu :
// joueurs créés (16 ans, profils aléatoires), matchs de détection et matchs
// de centre de formation (2 × 10 min simulées), décisions à l'instinct.
// Mesure, par famille de poste : points par 90′ (moyenne, dispersion) et
// ratios échantillonnés (placement, mouvement). Écrit un JSON sur la sortie.
// Usage : node tools/calibrate-v12.mjs [matchsParPoste] [graineDeBase]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';

const POS = ['GK', 'CB', 'LB', 'RB', 'DM', 'CM', 'AM', 'LW', 'RW', 'ST'];

async function runOne(pos, i, base) {
  const { createRng } = await import('../src/core/rng.js');
  const { randomProfile, finalizeProfile } = await import('../src/career/player.js');
  const { createSession } = await import('../src/game/session.js');
  const { detectionHome, profileSlot, enginePlayer, DETECTION_TEAMS } = await import('../src/career/drills.js');
  const prof = finalizeProfile(randomProfile(createRng(base + i * 31 + POS.indexOf(pos) * 7919), pos));
  // Un match sur deux contre une équipe plus forte ou plus faible (écarts de niveau réels).
  const lv = [60, 54, 66][i % 3];
  const away = { ...DETECTION_TEAMS.away, level: lv, instructions: { ...DETECTION_TEAMS.away.instructions, pressing: [0.5, 0.3, 0.65][i % 3] } };
  const S = createSession({ homeClub: detectionHome(prof), awayClub: away, slot: profileSlot(prof), player: enginePlayer(prof), seed: base + i * 101 + 7, halfLength: 600, level: 'key', headless: true });
  S.match.runToEnd();
  const ev = S.evaluator;
  const out = { fam: ev.family || 'FB', f: ev.playTime / 5400, pts: {}, ratios: {}, rating: ev.rating };
  if (ev.family) {
    for (const [a, , kind] of ev.axes) if (kind === 'pts') {
      let raw = ev.pts[a];
      if (ev.family === 'GK' && a === 'arrets') raw += (ev.role.xgFaced - ev.role.conceded) * 0.8;
      out.pts[a] = raw;
    }
    for (const k of ['placement', 'mouvement']) if (ev.acc[k]?.[1] > 0) out.ratios[k] = ev.acc[k][0] / ev.acc[k][1];
  } else {
    out.pts.defense = ev.pts.defense; out.pts.ballon = ev.pts.ballon;
    if (ev.acc.place[1] > 0) out.ratios.placement = ev.acc.place[0] / ev.acc.place[1];
  }
  return out;
}

if (!isMainThread) {
  const { jobs, base } = workerData;
  for (const [pos, i] of jobs) parentPort.postMessage(await runOne(pos, i, base));
} else {
  const N = Number(process.argv[2] || 30);
  const base = Number(process.argv[3] || 7000);
  const jobs = POS.flatMap((p) => Array.from({ length: N }, (_, i) => [p, i]));
  const W = Math.max(1, os.cpus().length);
  const rows = [];
  await Promise.all(Array.from({ length: W }, (_, w) => new Promise((resolve, reject) => {
    const mine = jobs.filter((_, j) => j % W === w);
    const wk = new Worker(new URL(import.meta.url), { workerData: { jobs: mine, base } });
    wk.on('message', (r) => rows.push(r));
    wk.on('error', reject);
    wk.on('exit', resolve);
  })));
  const fams = [...new Set(rows.map((r) => r.fam))];
  const res = { pts: {}, ratios: {} };
  for (const fam of fams) {
    const R = rows.filter((r) => r.fam === fam);
    res.pts[fam] = {}; res.ratios[fam] = {};
    for (const a of Object.keys(R[0].pts)) {
      const per90 = R.map((r) => r.pts[a] / r.f);
      const mean = per90.reduce((x, y) => x + y, 0) / R.length;
      const zs = R.map((r) => (r.pts[a] - mean * r.f) / Math.sqrt(r.f));
      const sd = Math.sqrt(zs.reduce((x, y) => x + y * y, 0) / R.length);
      res.pts[fam][a] = { mean: Math.round(mean * 100) / 100, sd: Math.max(0.15, Math.round(sd * 100) / 100) };
    }
    for (const k of ['placement', 'mouvement']) {
      const xs = R.map((r) => r.ratios[k]).filter((x) => x != null);
      if (!xs.length) continue;
      const mean = xs.reduce((x, y) => x + y, 0) / xs.length;
      const sd = Math.sqrt(xs.reduce((x, y) => x + (y - mean) ** 2, 0) / xs.length);
      res.ratios[fam][k] = { mean: Math.round(mean * 1000) / 1000, sd: Math.max(0.02, Math.round(sd * 1000) / 1000) };
    }
    const rt = R.map((r) => r.rating);
    res[fam + '_rating'] = Math.round((rt.reduce((x, y) => x + y, 0) / rt.length) * 100) / 100;
  }
  console.log(JSON.stringify(res, null, 1));
}
