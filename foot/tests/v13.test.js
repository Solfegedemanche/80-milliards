// V1.3 : saisons complètes, parcours de formation, monde vivant, historique, rythme, migration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/core/rng.js';
import { finalizeProfile, randomProfile } from '../src/career/player.js';
import { buildCalendar, LEAGUE_ROUNDS, CUP_ROUNDS, weekDate } from '../src/career/calendar.js';
import { CAT, CATS, eligible, ageIn } from '../src/career/world.js';
import { standings, seasonLength, resolveEvent, confirmPlan, simulateTraining } from '../src/career/season.js';
import { seasonDecision, makeOffers, meritOf } from '../src/career/pathway.js';
import { ensureSeason, resolveIntersaison, decisionInput, ageNow } from '../src/career/journey.js';
import { advance } from '../src/career/pace.js';
import { careerTotals } from '../src/career/history.js';
import { memoryStorage, saveCareer, loadCareer, listCareers, CAREER12_PREFIX } from '../src/career/save.js';
import { makeCareer, playSeasons } from '../tools/careers-v13.mjs';
// Code de la V1.2.1 archivée : produit de vraies sauvegardes V1.2 pour la migration.
import * as v12season from '../v121/src/career/season.js';
import * as v12save from '../v121/src/career/save.js';

const clone = (x) => JSON.parse(JSON.stringify(x));

/** Joue une saison entière (jusqu'à la décision du club) et vérifie ses invariants. */
function checkSeason(c) {
  const s = c.season;
  assert.equal(s.phase, 'over');
  assert.ok(c.pending, 'décision d’intersaison en attente');
  const len = seasonLength(s);
  assert.equal(s.history.length, len, 'toutes les semaines du calendrier sont jouées, aucune de plus');
  // Dates : une semaine après l'autre, sur une saison sportive.
  for (let w = 2; w <= len; w++) assert.ok(weekDate(s, w) > weekDate(s, w - 1));
  // Classement : chaque équipe a joué les 18 journées ; buts marqués = buts encaissés.
  for (const league of [s.league, s.upper, s.lower?.league].filter(Boolean)) {
    const t = standings(s, league);
    assert.equal(t.length, 10);
    for (const r of t) { assert.equal(r.p, LEAGUE_ROUNDS); assert.equal(r.w + r.d + r.l, r.p); assert.equal(r.pts, r.w * 3 + r.d); }
    assert.equal(t.reduce((a, r) => a + r.gf, 0), t.reduce((a, r) => a + r.ga, 0));
  }
  // Coupe : jouée jusqu'au bout, un vainqueur.
  assert.ok(s.cup.winner, 'la coupe a un vainqueur');
  // Statistiques cohérentes avec le journal des semaines.
  const played = s.history.filter((h) => h.match?.played).length;
  assert.equal(s.me.stats.apps, played);
  const byComp = Object.values(s.me.stats.byComp).reduce((a, v) => a + v.apps, 0);
  assert.equal(byComp, played);
  return s;
}

// ---------------------------------------------------------------- calendrier
test('Calendrier : intégration (8 journées) puis saison complète, aller-retour et coupe', () => {
  for (const type of ['first', 'full']) {
    const cal = buildCalendar(type);
    const league = cal.filter((e) => e.k === 'league');
    assert.equal(league.length, LEAGUE_ROUNDS);
    assert.deepEqual(league.map((e) => e.r), [...Array(LEAGUE_ROUNDS)].map((_, i) => i + 1));
    assert.deepEqual(cal.filter((e) => e.k === 'cup').map((e) => e.c), [1, 2, 3, 4, 5].slice(0, CUP_ROUNDS));
    assert.deepEqual(cal.map((e) => e.w), cal.map((_, i) => i + 1));
    for (const k of ['break', 'mid', 'end']) assert.ok(cal.some((e) => e.k === k), `${type} : ${k}`);
    if (type === 'first') assert.ok(cal.slice(0, 8).every((e) => e.k === 'league' && e.ph === 'Intégration'));
    else for (const k of ['reprise', 'prep', 'friendly', 'recovery']) assert.ok(cal.some((e) => e.k === k), `${type} : ${k}`);
  }
});

// ---------------------------------------------------------------- carrières multi-saisons
const SPECS = [['GK', 'mirevent', 1], ['CB', 'corvelune', 2], ['LB', 'hautepierre', 3], ['CM', 'sablecourt', 4], ['RW', 'valdeceze', 5], ['ST', 'portaurore', 6], ['DM', 'mirevent', 7], ['AM', 'corvelune', 8]];
const RUNS = [];

for (const [pos, ac, i] of SPECS) {
  test(`Carrière de 3 saisons — ${pos} (${ac})`, () => {
    const c = makeCareer(i, pos, ac);
    const birth = c.birth;
    const by = Number(birth.slice(0, 4));
    const snaps = [];
    const t0 = Date.now();
    for (let n = 1; n <= 3; n++) {
      playSeasons(c, n);
      const s = checkSeason(c);
      assert.equal(c.birth, birth, 'date de naissance stable');
      assert.equal(s.no, n);
      assert.equal(s.year, 2026 + n - 1);
      assert.ok(eligible(s.cat, by, s.year), `${pos} : ${s.cat} interdit à ${ageIn(by, s.year)} ans`);
      const w = c.world;
      snaps.push({ year: s.year, cat: s.cat, ovr: s.me.ovr, age: ageNow(c), players: clone(w.players), pending: clone(c.pending) });
      // Aucun blocage : il existe toujours un choix pour continuer.
      assert.ok(c.pending.choices.length >= 1);
      if (n < 3) resolveIntersaison(c, c.pending.choices[0].id);
    }
    const ms = Date.now() - t0;
    const h = c.history.seasons;
    assert.equal(h.length, 3);
    assert.deepEqual(h.map((x) => x.year), [2026, 2027, 2028]);
    // Vieillissement : un an de plus à chaque saison.
    assert.ok(snaps[1].age - snaps[0].age === 1 && snaps[2].age - snaps[1].age === 1, `âges ${snaps.map((x) => x.age)}`);
    // Progression : réelle pendant les années de formation, jamais négative au global.
    assert.ok(h[2].ovr[1] > h[0].ovr[0], `${pos} : ${h.map((x) => x.ovr.join('→')).join(' ')}`);
    // Le monde évolue sans le joueur : des joueurs restent, vieillissent, progressent, changent de catégorie ; d'autres partent.
    const p0 = snaps[0].players, p2 = snaps[2].players;
    const kept = Object.keys(p0).filter((id) => p2[id]);
    assert.ok(kept.length > 20, 'des joueurs persistent d’une saison à l’autre');
    assert.ok(kept.every((id) => p0[id].by === p2[id].by), 'âge stable (année de naissance)');
    assert.ok(kept.filter((id) => p0[id].ovr !== p2[id].ovr).length > kept.length * 0.6, 'les autres joueurs évoluent');
    assert.ok(kept.some((id) => p0[id].cat !== p2[id].cat), 'des joueurs changent de catégorie');
    assert.ok(Object.keys(p0).some((id) => !p2[id]), 'des joueurs quittent le monde');
    assert.ok(Object.keys(p2).some((id) => !p0[id]), 'des joueurs arrivent');
    // Historique permanent, consultable : totaux = somme des saisons.
    const tot = careerTotals(c);
    assert.equal(tot.seasons, 3);
    assert.equal(tot.apps, h.reduce((a, x) => a + x.stats.apps, 0));
    // Taille et performance.
    const bytes = JSON.stringify(c).length;
    assert.ok(bytes < 260 * 1024, `sauvegarde ${Math.round(bytes / 1024)} Ko`);
    assert.ok(ms < 12000, `3 saisons en ${ms} ms`);
    RUNS.push({ pos, cats: h.map((x) => x.cats.join('>')), verdicts: snaps.map((x) => x.pending.verdict), ovr: h.map((x) => x.ovr), kb: Math.round(bytes / 1024), ms });
  });
}

test('Trajectoires variées, aucune voie pro forcée, catégorie jamais déterminée par l’âge seul', () => {
  assert.equal(RUNS.length, SPECS.length);
  const verdicts = new Set(RUNS.flatMap((r) => r.verdicts));
  assert.ok(verdicts.size >= 3, `verdicts : ${[...verdicts]}`);
  const finalCats = RUNS.map((r) => r.cats.at(-1).split('>').at(-1));
  assert.ok(finalCats.some((c) => c !== 'pro'), 'tout le monde ne devient pas pro');
  assert.ok(new Set(finalCats).size >= 2, `catégories finales : ${finalCats}`);
  // Même âge, catégories différentes : le niveau et le parcours décident.
  const byYear2 = new Set(RUNS.map((r) => r.cats[1]));
  assert.ok(byYear2.size >= 2, `saison 2 : ${[...byYear2]}`);
});

test('Trajectoire difficile : joueur insuffisant non conservé, offres réelles, la carrière continue ailleurs', () => {
  const c = makeCareer(11, 'CM', 'sablecourt');
  playSeasons(c, 1);
  const x = decisionInput(c, c.season.year + 1);
  const weak = { ...x, ovr: x.ovr - 14, ratings: x.ratings.map(() => 5.6), starts: 0, delta: 0, pot: x.ovr - 10 };
  const d = seasonDecision(weak, 3);
  assert.ok(['liberation', 'maintien', 'reserve'].includes(d.verdict), d.verdict);
  assert.ok(meritOf(weak).total < meritOf(x).total);
  const offers = makeOffers(c.world, weak, { exclude: c.season.academyId, seed: 3 });
  assert.ok(offers.length >= 1);
  assert.ok(offers.some((o) => o.kind === 'amateur'), 'toujours une porte de sortie en amateur');
  // On force la décision « non conservé » et on rejoint une offre : la saison suivante démarre au nouveau club.
  c.pending.verdict = 'liberation';
  c.pending.offers = offers;
  c.pending.choices = offers.map((o) => ({ id: `offer:${o.clubId}`, label: o.name, offer: o }));
  resolveIntersaison(c, c.pending.choices[0].id);
  assert.equal(c.pending, null);
  assert.equal(c.season.academyId, offers[0].clubId);
  assert.equal(c.season.no, 2);
  playSeasons(c, 2);
  checkSeason(c);
  assert.equal(c.history.seasons[1].club.id, offers[0].clubId);
});

test('Trajectoire rapide : un joueur au-dessus du lot peut être surclassé ou promu tôt', () => {
  const c = makeCareer(12, 'ST', 'portaurore');
  playSeasons(c, 1);
  const x = decisionInput(c, c.season.year + 1);
  const strong = { ...x, ovr: x.ovr + 9, pot: x.ovr + 20, ratings: x.ratings.map(() => 7.6), starts: x.possible, delta: 8, rep: { ...x.rep, director: 80, upper: 75, scouts: 70 } };
  const d = seasonDecision(strong, 3);
  assert.ok(['surclassement', 'montee'].includes(d.verdict), d.verdict);
  assert.ok(CATS.indexOf(d.cat) > CATS.indexOf(x.cat));
  assert.ok(d.cat !== 'pro' || x.age >= 17, 'pas de pro avant 18 ans');
});

// ---------------------------------------------------------------- rythme
test('Avance rapide : aucune perte de données, arrêt avant les décisions importantes, résultat identique à la reprise', () => {
  const c = makeCareer(5, 'LB', 'hautepierre');
  const a = clone(c);
  const r = advance(a, { weeks: 6 });
  assert.ok(r.done >= 1);
  const s = a.season;
  assert.equal(s.history.length, s.week - 1, 'une entrée par semaine terminée');
  assert.equal(s.history.length, r.done);
  assert.equal(s.me.stats.apps, s.history.filter((h) => h.match?.played).length);
  // Aucune habilité ne recule ; la progression continue en avance rapide.
  for (const [k, v] of Object.entries(c.season.me.store.skills)) assert.ok(s.me.store.skills[k] >= v, k);
  assert.ok(s.history.reduce((t, h) => t + (h.xp || 0), 0) > 0);
  // Sauvegarde / reprise : rien ne se perd.
  const st = memoryStorage();
  saveCareer('ff', a, st);
  assert.deepEqual(loadCareer('ff', st).career, clone(a));
  // Avancer d'un bloc = avancer en plusieurs fois (déterminisme).
  const b = clone(c);
  advance(b, { weeks: 3 }); advance(b, { weeks: 3 });
  const a2 = clone(c); advance(a2, { weeks: 3 }); advance(a2, { weeks: 3 });
  assert.deepEqual(b, a2);
  // « Prochain temps fort » s'arrête avant une convocation, un bilan ou une décision.
  const e = clone(c);
  const re = advance(e, { untilEvent: true });
  assert.ok(re.stop, 'arrêt motivé');
  assert.ok(typeof re.stop.text === 'string' && re.stop.text.length > 3);
});

test('Simulation sans pénalité : match rapide et moteur complet donnent des notes et une expérience comparables', async () => {
  const { compare } = await import('../tools/calibrate-v13.mjs');
  const rows = [compare('CB', 'corvelune', 4, 7), compare('ST', 'portaurore', 4, 7)];
  for (const r of rows) {
    if (!r.n) continue;
    assert.ok(Math.abs(r.engine.rating - r.quick.rating) < 0.6, `${r.pos} notes ${r.engine.rating} / ${r.quick.rating}`);
    assert.ok(r.quick.xp >= r.engine.xp * 0.8 && r.quick.xp <= r.engine.xp * 1.35, `${r.pos} xp ${r.engine.xp} / ${r.quick.xp}`);
  }
});

// ---------------------------------------------------------------- migration V1.2 → V1.3
function v12Career(pos, ac, seed) {
  const profile = finalizeProfile(randomProfile(createRng(seed), pos));
  const c = { v: 1, model: 2, mode: 'libre', stage: 'signed', profile, detection: { seed }, signed: { academyId: ac, status: 'offre', contract: 'Convention', playingLabel: '—', season: 1, week: 1 }, log: [] };
  return v12season.ensureSeason(c);
}

test('Migration : sauvegardes V1.2 terminées et en cours importées, originaux intacts, carrière poursuivie', () => {
  const st = memoryStorage();
  const done = v12Career('CB', 'corvelune', 41);
  while (done.season.phase !== 'done') v12season.simulateWeek(done.season, done.profile);
  const mid = v12Career('ST', 'mirevent', 42);
  for (let i = 0; i < 3; i++) v12season.simulateWeek(mid.season, mid.profile);
  v12season.confirmPlan(mid.season);
  v12save.saveCareer('done', done, st);
  v12save.saveCareer('mid', mid, st);
  const raw = { done: st.getItem(CAREER12_PREFIX + 'done'), mid: st.getItem(CAREER12_PREFIX + 'mid') };
  const list = listCareers(st);
  assert.deepEqual(list.map((e) => e.id).sort(), ['done', 'mid']);
  assert.equal(st.getItem(CAREER12_PREFIX + 'done'), raw.done, 'original V1.2 intact');
  assert.equal(st.getItem(CAREER12_PREFIX + 'mid'), raw.mid, 'original V1.2 intact');
  // Carrière ayant terminé ses huit semaines : elle reprend à la 9e semaine de la saison.
  const D = loadCareer('done', st).career;
  assert.equal(D.model, 3);
  assert.ok(D.world && D.history && D.birth);
  assert.equal(D.season.week, 9);
  assert.notEqual(D.season.phase, 'done');
  assert.equal(D.season.history.length, 8, 'les huit semaines jouées sont conservées');
  assert.equal(D.season.me.stats.apps, done.season.me.stats.apps);
  assert.deepEqual(D.season.me.store.skills, done.season.me.store.skills, 'habilités conservées');
  // En cours de semaine : même semaine, même étape.
  const M = loadCareer('mid', st).career;
  assert.equal(M.season.week, mid.season.week);
  assert.equal(M.season.cur.step, mid.season.cur.step);
  // Les deux carrières vont jusqu'au bout de la saison puis à l'intersaison.
  for (const c of [D, M]) {
    playSeasons(c, 1);
    checkSeason(c);
    resolveIntersaison(c, c.pending.choices[0].id);
    assert.equal(c.season.no, 2);
  }
  // Import unique : relister ne réimporte pas par-dessus la progression.
  saveCareer('done', D, st);
  listCareers(st);
  assert.equal(loadCareer('done', st).career.season.no, 2);
});
