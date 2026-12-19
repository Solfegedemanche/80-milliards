// Calibrage V1.2 de la progression : huit semaines simulées par poste
// (matchs joués dans le moteur, semaine express), puis mesure des gains.
// Usage : node tools/progress-v12.mjs [carrièresParPoste] [demiTemps]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';

const POS = ['GK', 'CB', 'LB', 'DM', 'CM', 'AM', 'RW', 'ST'];
const ACS = ['mirevent', 'corvelune', 'hautepierre', 'portaurore', 'sablecourt', 'valdeceze'];

async function runOne(pos, i, half) {
  const { createRng } = await import('../src/core/rng.js');
  const { finalizeProfile, randomProfile } = await import('../src/career/player.js');
  const { createSession, enterAtHalftime, applyCoachMentality } = await import('../src/game/session.js');
  const S = await import('../src/career/season.js');
  const profile = finalizeProfile(randomProfile(createRng(500 + i * 13 + POS.indexOf(pos) * 101), pos));
  const c = { profile, detection: { seed: i + 1 }, signed: { academyId: ACS[i % ACS.length], status: 'offre', contract: '', playingLabel: '', season: 1, week: 1 } };
  const season = S.createSeason(c);
  const engine = (s, p) => {
    const cfg = S.weekMatchConfig(s, p);
    const x = createSession({ homeClub: cfg.homeClub, awayClub: cfg.awayClub, slot: cfg.slot, player: cfg.player, seed: cfg.seed, halfLength: half, level: 'key', headless: true });
    applyCoachMentality(x, cfg.mentality);
    if (cfg.sub) enterAtHalftime(x, cfg.sub);
    x.match.runToEnd();
    const sum = S.summarizeLeagueMatch(x, { simulated: true });
    if (sum.xpRaw && sum.minutes > 20) rawPer90.push(Object.values(sum.xpRaw).reduce((a, b) => a + b, 0) / (sum.minutes / 90));
    return sum;
  };
  const rawPer90 = [];
  while (season.phase !== 'done') S.simulateWeek(season, profile, { simulateMatch: engine });
  const me = season.me;
  const by = { training: 0, match: 0, alt: 0, event: 0 };
  let prog = 0, other = 0, progN = 0, otherN = 0;
  const gains = {};
  for (const h of season.history) for (const p of h.progress) by[p.kind] = (by[p.kind] || 0) + p.total;
  for (const [k, v] of Object.entries(me.store.skills)) gains[k] = v - me.startSkills[k] + (me.store.sxp[k] || 0) / 100;
  const progSet = new Set(season.history.flatMap((h) => h.program));
  for (const [k, g] of Object.entries(gains)) { if (progSet.has(k)) { prog += g; progN++; } else if (g > 0 || true) { other += g; otherN++; } }
  return { pos, raw90: rawPer90.length ? rawPer90.reduce((a, b) => a + b, 0) / rawPer90.length : null, dOvr: me.ovr - me.startOvr, by, prog: prog / Math.max(1, progN), other: other / Math.max(1, otherN), max: Math.max(...Object.values(gains)), apps: me.stats.apps, rating: me.stats.ratings.length ? me.stats.ratings.reduce((a, b) => a + b, 0) / me.stats.ratings.length : null };
}

if (!isMainThread) {
  for (const [pos, i] of workerData.jobs) parentPort.postMessage(await runOne(pos, i, workerData.half));
} else {
  const N = Number(process.argv[2] || 4), half = Number(process.argv[3] || 600);
  const jobs = POS.flatMap((p) => Array.from({ length: N }, (_, i) => [p, i]));
  const W = Math.max(1, os.cpus().length);
  const rows = [];
  await Promise.all(Array.from({ length: W }, (_, w) => new Promise((res, rej) => {
    const wk = new Worker(new URL(import.meta.url), { workerData: { jobs: jobs.filter((_, j) => j % W === w), half } });
    wk.on('message', (r) => rows.push(r)); wk.on('error', rej); wk.on('exit', res);
  })));
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  for (const pos of POS) {
    const R = rows.filter((r) => r.pos === pos);
    console.log(`${pos.padEnd(3)} Δniveau ${mean(R.map((r) => r.dOvr)).toFixed(2)} | habilités du programme +${mean(R.map((r) => r.prog)).toFixed(2)} | autres +${mean(R.map((r) => r.other)).toFixed(2)} | max +${mean(R.map((r) => r.max)).toFixed(1)} | XP séances ${Math.round(mean(R.map((r) => r.by.training)))} matchs ${Math.round(mean(R.map((r) => r.by.match)))} autres ${Math.round(mean(R.map((r) => (r.by.alt || 0) + (r.by.event || 0))))} | matchs joués ${mean(R.map((r) => r.apps)).toFixed(1)} | brut/90 ${mean(R.filter((r) => r.raw90 != null).map((r) => r.raw90)).toFixed(0)}`);
  }
  console.log('Moyenne Δniveau', mean(rows.map((r) => r.dOvr)).toFixed(2));
}
