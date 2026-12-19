// Audit V1.2 des notes et des situations, dans les trois contextes de jeu :
//   carrière titulaire (match de championnat, 2 × 10 min simulées),
//   carrière entrée à la mi-temps,
//   Match rapide (latéral gauche, 2 × 15 min).
// Décisions à l'instinct (mode automatique), joueurs créés au hasard.
// Mesure : moyenne, écart-type, part < 5 et > 8 ; doublons de pénalités ;
// nombre et diversité des situations par match.
// Usage : node tools/audit-ratings-v12.mjs [matchsParPosteEtContexte] [graine]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';

const POS = ['GK', 'CB', 'LB', 'RB', 'DM', 'CM', 'AM', 'LW', 'RW', 'ST'];
const ACS = ['mirevent', 'corvelune', 'hautepierre', 'portaurore', 'sablecourt', 'valdeceze'];

function inspect(S) {
  const rep = S.evaluator.report();
  const hl = rep.highlights || [];
  // Double pénalité : même faute nommée, quasi au même instant (t en minutes de jeu affichées).
  let dup = 0;
  for (let i = 0; i < hl.length; i++) for (let j = i + 1; j < hl.length; j++) {
    if (hl[i].delta < 0 && hl[j].delta < 0 && hl[i].text === hl[j].text && Math.abs(hl[i].t - hl[j].t) < 0.25) dup++;
  }
  const hist = S.director.history;
  return { rating: rep.rating, minutes: rep.minutes, dup, n: hist.length, types: hist.map((h) => h.type) };
}

async function runOne(pos, i, base, ctx) {
  const { createRng } = await import('../src/core/rng.js');
  const { randomProfile, finalizeProfile } = await import('../src/career/player.js');
  const { createSession, enterAtHalftime, applyCoachMentality } = await import('../src/game/session.js');
  if (ctx === 'rapide') {
    if (pos !== 'LB') return null;
    const S = createSession({ opponent: 'sablecourt', seed: base + i * 977, halfLength: 900, level: 'key', headless: true });
    S.match.runToEnd();
    return { pos, ctx, ...inspect(S) };
  }
  const Se = await import('../src/career/season.js');
  const profile = finalizeProfile(randomProfile(createRng(base + i * 31 + POS.indexOf(pos) * 7919), pos));
  const c = { profile, detection: { seed: i + 1 }, signed: { academyId: ACS[i % ACS.length], status: 'offre', contract: '', playingLabel: '', season: 1, week: 1 } };
  const season = Se.createSeason(c);
  season.week = 1 + (i % 8);
  Se.startWeek(season, profile);
  const sel = Se.computeSelection(season);
  const slot = season.slot;
  if (ctx === 'titulaire') { sel.status = 'titulaire'; sel.xi[slot] = 'me'; }
  else {
    sel.status = 'remplacant'; sel.subOn = true;
    if (sel.xi[slot] === 'me') sel.xi[slot] = season.squad.find((m) => m.pos === profile.position)?.id || season.squad[0].id;
  }
  const cfg = Se.weekMatchConfig(season, profile);
  const S = createSession({ homeClub: cfg.homeClub, awayClub: cfg.awayClub, slot: cfg.slot, player: cfg.player, seed: cfg.seed + i * 13, halfLength: cfg.halfLength, level: 'key', headless: true });
  applyCoachMentality(S, cfg.mentality);
  if (cfg.sub) enterAtHalftime(S, cfg.sub);
  S.match.runToEnd();
  return { pos, ctx, ...inspect(S) };
}

if (!isMainThread) {
  for (const [pos, i, ctx] of workerData.jobs) {
    try { const r = await runOne(pos, i, workerData.base, ctx); if (r) parentPort.postMessage(r); }
    catch (e) { parentPort.postMessage({ pos, ctx, error: e.message }); }
  }
} else {
  const N = Number(process.argv[2] || 20), base = Number(process.argv[3] || 4242);
  const jobs = [];
  for (const ctx of ['titulaire', 'remplacant']) for (const p of POS) for (let i = 0; i < N; i++) jobs.push([p, i, ctx]);
  for (let i = 0; i < N * 2; i++) jobs.push(['LB', i, 'rapide']);
  const W = Math.max(1, os.cpus().length);
  const rows = [];
  await Promise.all(Array.from({ length: W }, (_, w) => new Promise((res, rej) => {
    const wk = new Worker(new URL(import.meta.url), { workerData: { jobs: jobs.filter((_, j) => j % W === w), base } });
    wk.on('message', (r) => rows.push(r)); wk.on('error', rej); wk.on('exit', res);
  })));
  const errs = rows.filter((r) => r.error);
  if (errs.length) console.log('Erreurs :', errs.slice(0, 5));
  const ok = rows.filter((r) => !r.error);
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
  const sd = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
  const line = (label, R) => {
    const r = R.map((x) => x.rating);
    const types = new Set(R.flatMap((x) => x.types));
    const ns = R.map((x) => x.n);
    return `${label.padEnd(16)} n=${String(R.length).padStart(3)} | note ${mean(r).toFixed(2)} ± ${sd(r).toFixed(2)} | <5 ${(100 * mean(r.map((x) => (x < 5 ? 1 : 0)))).toFixed(0).padStart(2)} % | >8 ${(100 * mean(r.map((x) => (x > 8 ? 1 : 0)))).toFixed(0).padStart(2)} % | min ${Math.min(...r).toFixed(1)} max ${Math.max(...r).toFixed(1)} | situations ${mean(ns).toFixed(1)} (${Math.min(...ns)}–${Math.max(...ns)}), ${types.size} types | doublons ${R.reduce((a, x) => a + x.dup, 0)}`;
  };
  for (const ctx of ['titulaire', 'remplacant']) {
    console.log(`\n== Carrière, ${ctx}`);
    for (const p of POS) console.log(line(p, ok.filter((x) => x.ctx === ctx && x.pos === p)));
    console.log(line('TOUS', ok.filter((x) => x.ctx === ctx)));
  }
  console.log('\n== Match rapide');
  console.log(line('LB (rapide)', ok.filter((x) => x.ctx === 'rapide')));
  console.log(`\nTotal : ${ok.length} matchs, doublons de pénalités : ${ok.reduce((a, x) => a + x.dup, 0)}`);
}
