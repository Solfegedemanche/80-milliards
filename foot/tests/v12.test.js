// Tests V1.2 : migration des sauvegardes V1.1, habilités et jauges
// d'expérience, programmes d'entraînement, exercices variés, notation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/core/rng.js';
import { createSession, enterAtHalftime, applyCoachMentality } from '../src/game/session.js';
import { finalizeProfile, randomProfile, defaultProfile, START_AGE } from '../src/career/player.js';
import { newCareer } from '../src/career/career.js';
import { SKILLS, skillsFor, engineAttrs, SKILL_GROUPS } from '../src/career/skills.js';
import { createStore, grantXp, ratingMultiplier } from '../src/career/progression.js';
import { FAMILY_DRILLS, buildSessions } from '../src/career/training.js';
import { DrillRun, TEMPLATES } from '../src/career/drills.js';
import { findDrillSeed } from '../src/career/detection.js';
import {
  SEASON_WEEKS, seasonLength, closeWeek, computeSelection, confirmPlan, createSeason, recordWeekMatch, setProgram, simulateTraining,
  simulateWeek, startWeek, summarizeLeagueMatch, weekMatchConfig, DAYS,
} from '../src/career/season.js';
import { loadCareer, listCareers, memoryStorage, saveCareer } from '../src/career/save.js';
import * as S11 from '../v11/src/career/season.js';
import * as P11 from '../v11/src/career/player.js';
import * as Save11 from '../v11/src/career/save.js';
import { createRng as createRng11 } from '../v11/src/core/rng.js';

const ACS = ['mirevent', 'corvelune', 'hautepierre', 'portaurore', 'sablecourt', 'valdeceze'];
const POSITIONS = ['GK', 'CB', 'LB', 'RB', 'DM', 'CM', 'AM', 'LW', 'RW', 'ST'];
const profileFor = (pos, seed = 3) => finalizeProfile(randomProfile(createRng(seed), pos));
const careerFor = (pos, academyId = 'mirevent', seed = 3) => ({
  profile: profileFor(pos, seed), detection: { seed }, signed: { academyId, status: 'offre', contract: 'Convention', playingLabel: '—', season: 1, week: 1 },
});
const clone = (x) => JSON.parse(JSON.stringify(x));

function engineSession(season, profile, half = 240, seedShift = 0) {
  const cfg = weekMatchConfig(season, profile);
  const s = createSession({ homeClub: cfg.homeClub, awayClub: cfg.awayClub, slot: cfg.slot, player: cfg.player, seed: cfg.seed + seedShift, halfLength: half, level: 'key', headless: true });
  applyCoachMentality(s, cfg.mentality);
  if (cfg.sub) enterAtHalftime(s, cfg.sub);
  s.match.runToEnd();
  return s;
}
function forceStarter(season, profile) {
  startWeek(season, profile);
  const sel = computeSelection(season);
  sel.status = 'titulaire'; sel.xi[season.slot] = 'me';
  season.cur.step = 'match';
  return sel;
}

// ---------------------------------------------------------------- création
test('Création : âge fixé à 16 ans pour les nouvelles carrières, habilités complètes et sans doublon', () => {
  assert.equal(START_AGE, 16);
  assert.equal(defaultProfile().age, 16);
  for (const pos of POSITIONS) {
    const p = profileFor(pos, 9);
    assert.equal(p.age, 16, pos);
    assert.equal(p.v, 2);
    const keys = Object.keys(p.skills);
    assert.equal(new Set(keys).size, keys.length, 'pas de doublon');
    for (const k of keys) assert.ok(SKILLS[k], `habilité connue : ${k}`);
    // Chaque habilité du poste alimente le moteur (un attribut moteur au moins).
    const a0 = engineAttrs(p.skills, p.traits);
    for (const k of skillsFor(p.family)) {
      const a1 = engineAttrs({ ...p.skills, [k]: Math.min(99, p.skills[k] + 15) }, p.traits);
      assert.ok(Object.keys(a0).some((x) => a1[x] !== a0[x]), `${k} agit sur le moteur`);
    }
  }
  // Groupes demandés : Physique, Technique, Offensive, Défensive, Mentale, Gardien.
  assert.deepEqual(SKILL_GROUPS.map((g) => g.label), ['Physique', 'Technique', 'Offensive', 'Défensive', 'Mentale', 'Gardien']);
});

// ---------------------------------------------------------------- migration
test('Migration : une carrière V1.1 en cours de semaine est importée, convertie, sans toucher à l’original', () => {
  const storage = memoryStorage();
  const p11 = P11.finalizeProfile(P11.randomProfile(createRng11(4), 'CM'));
  const c11 = { id: 'abc', mode: 'libre', stage: 'season', profile: p11, detection: { seed: 4, phase: 'done' }, signed: { academyId: 'corvelune', status: 'offre', contract: 'C', playingLabel: '—', season: 1, week: 1 } };
  c11.season = S11.createSeason(c11);
  S11.confirmPlan(c11.season);
  S11.completeSession(c11.season, 0, { score: 0.7, played: true });
  const age11 = p11.age;
  assert.ok(Save11.saveCareer('abc', c11, storage));
  const raw11 = storage.getItem('couloir-gauche.career.abc');
  const list = listCareers(storage);
  assert.equal(list.length, 1);
  assert.equal(list[0].importedFrom, 'v11');
  const got = loadCareer('abc', storage);
  assert.ok(got, 'carrière importée lisible');
  const c = got.career;
  assert.equal(c.model, 3);
  assert.equal(c.profile.age, age11, 'âge conservé');
  assert.ok(c.profile.skills && c.season.me.store, 'habilités et jauges créées');
  assert.equal(c.season.cur.step, 'training', 'reprise au même moment de la semaine');
  assert.equal(c.season.cur.sessions[0].done, true, 'séance déjà faite conservée');
  for (const v of Object.values(c.season.me.store.sxp)) assert.ok(v >= 0 && v < 100);
  // L'original V1.1 n'est pas modifié, l'import n'a lieu qu'une fois.
  assert.equal(storage.getItem('couloir-gauche.career.abc'), raw11);
  saveCareer('abc', c, storage);
  listCareers(storage);
  assert.equal(listCareers(storage).length, 1);
  // La saison importée se poursuit jusqu'au bout.
  const s = c.season;
  for (let g = 0; g < 12 && s.history.length < SEASON_WEEKS; g++) simulateWeek(s, c.profile);
  assert.equal(s.history.length, SEASON_WEEKS);
  assert.notEqual(s.phase, 'done', 'V1.3 : la saison continue après la période d’intégration');
});

// ---------------------------------------------------------------- tous les postes
for (const pos of POSITIONS) {
  test(`Poste ${pos} : match de championnat jouable, note bornée, expérience de match distribuée`, () => {
    const c = careerFor(pos, ACS[POSITIONS.indexOf(pos) % ACS.length], 7);
    const season = createSeason(c);
    forceStarter(season, c.profile);
    const s = engineSession(season, c.profile, 300);
    const sum = summarizeLeagueMatch(s, { simulated: true });
    assert.ok(Number.isFinite(sum.rating) && sum.rating >= 1 && sum.rating <= 10, `note ${sum.rating}`);
    assert.ok(sum.decisions >= 1, 'au moins une situation');
    recordWeekMatch(season, c.profile, sum);
    const entry = season.cur.progress.find((x) => x.kind === 'match');
    assert.ok(entry && entry.total > 0, 'expérience de match');
    for (const d of entry.detail) assert.ok(skillsFor(season.family).includes(d.k) || SKILLS[d.k], d.k);
  });
}

// ---------------------------------------------------------------- expérience
test('Expérience : une même source n’est jamais créditée deux fois', () => {
  const p = profileFor('CB', 2);
  const store = createStore(p.skills);
  const a = grantXp(store, { tackling: 10 }, { key: 'w1:match', mult: 1, age: 16, profile: p });
  assert.ok(a && a.total > 0);
  const b = grantXp(store, { tackling: 10 }, { key: 'w1:match', mult: 1, age: 16, profile: p });
  assert.equal(b, null);
  // Au niveau de la saison : enregistrer deux fois le match ne change rien.
  const c = careerFor('CB', 'corvelune', 5);
  const season = createSeason(c);
  forceStarter(season, c.profile);
  const sum = summarizeLeagueMatch(engineSession(season, c.profile, 200), { simulated: true });
  recordWeekMatch(season, c.profile, sum);
  const snap = JSON.stringify(season.me.store);
  recordWeekMatch(season, c.profile, sum);
  assert.equal(JSON.stringify(season.me.store), snap);
  // Séance déjà faite : pas de nouveau gain.
  const c2 = createSeason(careerFor('DM', 'mirevent', 6));
  confirmPlan(c2);
  simulateTraining(c2);
  const snap2 = JSON.stringify(c2.me.store);
  simulateTraining(c2);
  assert.equal(JSON.stringify(c2.me.store), snap2);
});

test('Expérience : match simulé = match joué (mêmes actions, même gain) ; un mauvais match fait progresser, moins', () => {
  const c = careerFor('AM', 'valdeceze', 8);
  const base = createSeason(c);
  forceStarter(base, c.profile);
  const s = engineSession(base, c.profile, 240);
  const a = clone(base), b = clone(base);
  recordWeekMatch(a, c.profile, summarizeLeagueMatch(s, { simulated: true }));
  recordWeekMatch(b, c.profile, summarizeLeagueMatch(s, { simulated: false }));
  assert.deepEqual(a.me.store.skills, b.me.store.skills);
  assert.deepEqual(a.me.store.sxp, b.me.store.sxp);
  assert.ok(ratingMultiplier(3.5) > 0, 'un mauvais match rapporte quand même');
  assert.ok(ratingMultiplier(3.5) < ratingMultiplier(6.5) && ratingMultiplier(6.5) < ratingMultiplier(8.5));
});

test('Programme personnalisé enregistré : repris chaque semaine et par la semaine express, en tenant compte de la fatigue', () => {
  const c = careerFor('ST', 'portaurore', 4);
  const season = createSeason(c);
  const pick = skillsFor('ST').filter((k) => !season.cur.advice.skills.includes(k)).slice(0, 2);
  setProgram(season, { mode: 'custom', skills: pick, saveDefault: true, intensity: 'intense' });
  assert.deepEqual(season.defaultProgram.skills, pick);
  for (const s of season.cur.sessions) assert.ok(pick.includes(s.skill));
  simulateWeek(season, c.profile);
  assert.equal(season.cur.program.mode, 'custom');
  assert.deepEqual(season.cur.program.skills, pick);
  // Express : préférence « intense », sauf fatigue élevée.
  season.me.fatigue = 70;
  confirmPlan(season);
  simulateTraining(season);
  assert.equal(season.cur.sessions[0].intensity, 'recup', 'récupération imposée quand le joueur est usé');
  assert.ok(season.cur.sessions.every((s) => s.intensity !== 'intense'), 'pas de séance intense sur un joueur fatigué');
  // Les habilités du programme progressent plus que les autres.
  for (let g = 0; g < 14 && season.history.length < SEASON_WEEKS; g++) simulateWeek(season, c.profile);
  const gain = (k) => season.me.store.skills[k] - season.me.startSkills[k] + season.me.store.sxp[k] / 100;
  const others = skillsFor('ST').filter((k) => !pick.includes(k));
  const avgOther = others.reduce((a, k) => a + gain(k), 0) / others.length;
  for (const k of pick) assert.ok(gain(k) > avgOther, `${k} progresse plus que la moyenne`);
});

// ---------------------------------------------------------------- exercices
test('Exercices variés : plusieurs ateliers et variantes par famille, chaque atelier mène à une décision', () => {
  const seen = new Set();
  for (const [fam, ids] of Object.entries(FAMILY_DRILLS)) {
    assert.ok(ids.length >= 5, `${fam} : au moins cinq ateliers`);
    const pos = { GK: 'GK', CB: 'CB', FB: 'LB', DM: 'DM', CM: 'CM', AM: 'AM', W: 'RW', ST: 'ST' }[fam];
    const prof = profileFor(pos, 12);
    // Huit semaines : les séances couvrent plusieurs ateliers et variantes.
    const combos = new Set();
    for (let w = 1; w <= 8; w++) for (const s of buildSessions(77, w, fam, { mode: 'coach', skills: skillsFor(fam).slice(0, 3) }, DAYS)) if (s.templateId) combos.add(`${s.templateId}:${s.variant}`);
    for (const id of ids.slice(0, 3)) {
      for (const variant of [0, 2]) {
        const seed = findDrillSeed(id, prof, 1000 + ids.indexOf(id), variant);
        const run = new DrillRun({ templateId: id, profile: prof, seed, variant });
        let n = 0;
        while (run.state !== 'decision' && run.state !== 'done' && n++ < 4000) run.step();
        assert.ok(run.state === 'decision' || run.state === 'done', `${fam}/${id}/v${variant}`);
        seen.add(id);
      }
      assert.ok(TEMPLATES[id], id);
    }
  }
  assert.ok(seen.size >= 12, 'diversité des ateliers');
});

// ---------------------------------------------------------------- notation
test('Notation : pas de double pénalité dans une même séquence, gardien et défenseur peuvent bien noter sans but', () => {
  let goodDef = 0;
  for (const [pos, seed] of [['GK', 11], ['CB', 12], ['GK', 13], ['CB', 14]]) {
    const c = careerFor(pos, 'mirevent', seed);
    const season = createSeason(c);
    forceStarter(season, c.profile);
    const s = engineSession(season, c.profile, 420);
    const rep = s.evaluator.report();
    const neg = rep.highlights.filter((h) => h.delta < 0);
    for (let i = 0; i < neg.length; i++) for (let j = i + 1; j < neg.length; j++) {
      assert.ok(!(neg[i].text === neg[j].text && Math.abs(neg[i].t - neg[j].t) < 0.3), `double pénalité : ${neg[i].text}`);
    }
    const st = s.match.stats.player.get(s.human.id) || {};
    if (rep.rating >= 6.5 && !(st.goals > 0) && !(st.assists > 0)) goodDef++;
  }
  assert.ok(goodDef >= 1, 'une bonne note sans but ni passe décisive est possible');
});

// ---------------------------------------------------------------- huit semaines
test('V1.3 : les huit semaines deviennent une période d’intégration, la saison va jusqu’au bout sans déborder', () => {
  const c = careerFor('LW', 'sablecourt', 21);
  const season = createSeason(c);
  const len = seasonLength(season);
  assert.ok(len > SEASON_WEEKS);
  let guard = 0;
  while (season.phase !== 'over' && guard++ < 60) simulateWeek(season, c.profile);
  assert.equal(season.phase, 'over');
  assert.equal(season.history.length, len);
  const total = season.history.reduce((a, h) => a + (h.xp || 0), 0);
  assert.ok(total > 0);
  closeWeek(season, c.profile);
  simulateWeek(season, c.profile);
  assert.equal(season.history.length, len, 'rien au-delà de la dernière semaine');
});

test('Nouvelle carrière : modèle V1.2', () => {
  assert.equal(newCareer('libre').model, 3);
});
