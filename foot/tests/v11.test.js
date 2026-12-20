// Tests V1.1 (adaptés au modèle V1.2 : habilités et jauges) : huit semaines au centre de formation (tous les postes, dont
// les gardiens), sélection, progression, classement, événements, entrée en
// jeu à la mi-temps, sauvegardes multiples et compatibilité V1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRng } from '../src/core/rng.js';
import { ensureSeason } from '../src/career/journey.js';
import { createSession, enterAtHalftime, applyCoachMentality } from '../src/game/session.js';
import { finalizeProfile, randomProfile } from '../src/career/player.js';
import { newCareer, confirmProfile } from '../src/career/career.js';
import { ACADEMIES } from '../src/career/academies.js';
import { skillsFor } from '../src/career/skills.js';
import {
  ALTERNATIVES, EVENTS, SEASON_WEEKS, chooseAlternative, closeWeek, completeSession, computeSelection, confirmPlan, createSeason,
  memberAttrs, recordWeekMatch, resolveEvent, seasonReview, setFocus, simulateTraining, simulateWeek, standings,
  summarizeLeagueMatch, weekMatchConfig, setProgram,
} from '../src/career/season.js';
import {
  SAVE_KEY, deleteCareer, listCareers, loadCareer, loadGame, memoryStorage, migrateV1, saveCareer, saveGame,
} from '../src/career/save.js';

const profileFor = (pos, seed = 3) => finalizeProfile(randomProfile(createRng(seed), pos));
const careerFor = (pos, academyId = 'mirevent', seed = 3, status = 'offre') => ({
  profile: profileFor(pos, seed), detection: { seed }, signed: { academyId, status, contract: 'Convention', playingLabel: '—', season: 1, week: 1 },
});
const clone = (x) => JSON.parse(JSON.stringify(x));

/** Match de championnat simulé dans le moteur (mi-temps courtes pour les tests). */
function engineMatch(season, profile, half = 240) {
  const cfg = weekMatchConfig(season, profile);
  const s = createSession({ homeClub: cfg.homeClub, awayClub: cfg.awayClub, slot: cfg.slot, player: cfg.player, seed: cfg.seed, halfLength: half, level: 'key', headless: true });
  applyCoachMentality(s, cfg.mentality);
  if (cfg.sub) enterAtHalftime(s, cfg.sub);
  s.match.runToEnd();
  return summarizeLeagueMatch(s, { simulated: true });
}

const FAMILIES = [['GK', 'mirevent'], ['CB', 'corvelune'], ['LB', 'hautepierre'], ['DM', 'portaurore'], ['CM', 'sablecourt'], ['AM', 'valdeceze'], ['RW', 'mirevent'], ['ST', 'portaurore']];

for (const [pos, ac] of FAMILIES) {
  test(`Huit semaines simulées — ${pos} au centre ${ac}`, () => {
    const c = careerFor(pos, ac, 5);
    const season = createSeason(c);
    assert.equal(season.squad.filter((m) => m.pos === pos).length >= 2, true, 'concurrence réelle au poste');
    const statuses = [];
    while (season.history.length < SEASON_WEEKS) {
      simulateWeek(season, c.profile, { simulateMatch: (s, p) => engineMatch(s, p) });
      statuses.push(season.history.at(-1).selection.status);
    }
    assert.equal(season.history.length, SEASON_WEEKS);
    const st = season.me.stats;
    assert.equal(st.trainings, SEASON_WEEKS * 3);
    assert.equal(st.apps + st.bench + st.out, SEASON_WEEKS - statuses.filter((x) => x === 'blesse').length);
    assert.ok(st.minutes >= 0 && st.minutes <= SEASON_WEEKS * 95);
    for (const r of st.ratings) assert.ok(r >= 1 && r <= 10);
    if (pos === 'GK') { assert.equal(st.goals, 0); assert.ok(st.cleanSheets <= st.apps); }
    // Progression : réelle mais pas garantie à l'identique ni bornée artificiellement.
    // V1.2 : points d'habilités gagnés depuis l'arrivée.
    const gained = Object.entries(season.me.store.skills).reduce((a, [k, v]) => a + v - season.me.startSkills[k], 0);
    assert.ok(gained >= 1, `${pos} : progression nulle`);
    assert.ok(gained <= 30, `${pos} : progression excessive (${gained})`);
    // Le bilan est cohérent et la saison sérialisable.
    const r = seasonReview(season);
    assert.ok(r.rank >= 1 && r.rank <= 10);
    assert.equal(JSON.stringify(clone(season)), JSON.stringify(season));
  });
}

test('Sélection : titulaire, remplaçant ou non retenu selon la concurrence, expliquée', () => {
  const seen = new Set();
  for (const ac of ACADEMIES) {
    for (const pos of ['GK', 'CB', 'ST', 'CM']) {
      for (const seed of [1, 2, 3]) {
        const c = careerFor(pos, ac.id, seed);
        const s = createSeason(c);
        confirmPlan(s); simulateTraining(s);
        if (s.cur.step === 'event') resolveEvent(s, c.profile, s.cur.event.choices[0].id);
        const sel = computeSelection(s);
        seen.add(sel.status);
        assert.ok(sel.reasons.length >= 1, 'sélection expliquée');
        assert.equal(Object.keys(sel.xi).length, 11);
        assert.ok(sel.bench.length <= 7);
        assert.equal(new Set(Object.values(sel.xi)).size, 11, 'onze sans doublon');
        if (sel.status === 'titulaire') assert.equal(sel.xi[s.slot], 'me');
        assert.ok(!sel.bench.some((id) => Object.values(sel.xi).includes(id)));
      }
    }
  }
  assert.ok(seen.has('titulaire') && seen.has('remplacant') && seen.has('non_retenu'), [...seen].join(','));
});

test('Un remplaçant entre à la mi-temps : ses minutes et ses statistiques sont les siennes', () => {
  // Cherche une semaine où le joueur est remplaçant appelé à entrer.
  let found = null;
  for (let seed = 1; seed < 40 && !found; seed++) {
    const c = careerFor('CB', 'corvelune', seed);
    const s = createSeason(c);
    confirmPlan(s); simulateTraining(s);
    if (s.cur.step === 'event') resolveEvent(s, c.profile, s.cur.event.choices[0].id);
    const sel = computeSelection(s);
    if (sel.status === 'remplacant' && sel.subOn) found = { c, s };
  }
  assert.ok(found, 'aucun cas de remplaçant entrant');
  const { c, s } = found;
  const cfg = weekMatchConfig(s, c.profile);
  assert.ok(cfg.sub && cfg.player.name !== cfg.sub.name, 'le titulaire tient le créneau en première période');
  const sess = createSession({ homeClub: cfg.homeClub, awayClub: cfg.awayClub, slot: cfg.slot, player: cfg.player, seed: cfg.seed, halfLength: 240, level: 'key', headless: true });
  enterAtHalftime(sess, cfg.sub);
  assert.equal(sess.human.name, cfg.sub.name);
  assert.equal(sess.match.half, 2);
  sess.match.runToEnd();
  const sum = summarizeLeagueMatch(sess);
  assert.ok(sum.sub);
  assert.ok(sum.minutes >= 35 && sum.minutes <= 50, `minutes ${sum.minutes}`);
  recordWeekMatch(s, c.profile, sum);
  assert.equal(s.me.stats.subs, 1);
  assert.equal(s.me.stats.starts, 0);
});

test('Semaines sans jouer : alternatives utiles, progression possible, jamais garantie', () => {
  const c = careerFor('ST', 'corvelune', 4);
  const gains = [];
  for (const alt of ALTERNATIVES.filter((a) => a.id !== 'rest')) {
    const s = createSeason(clone(c));
    confirmPlan(s); simulateTraining(s);
    if (s.cur.step === 'event') resolveEvent(s, c.profile, s.cur.event.choices[0].id);
    computeSelection(s);
    s.cur.selection.status = 'non_retenu';
    const trust0 = s.me.trust, xp0 = s.cur.xpWeek;
    chooseAlternative(s, alt.id);
    recordWeekMatch(s, c.profile, null);
    const xp1 = s.cur.xpWeek;
    assert.ok(xp1 > xp0, `${alt.id} : aucun travail`);
    assert.ok(s.me.trust > trust0, `${alt.id} : confiance inchangée`);
    assert.equal(s.me.stats.out, 1);
    assert.ok(s.cur.match && !s.cur.match.played);
    gains.push(xp1 - xp0);
    closeWeek(s, c.profile);
    assert.equal(s.week, 2);
  }
  // Deux carrières identiques sauf l'axe et l'intensité : progression différente.
  const a = createSeason(clone(c)), b = createSeason(clone(c));
  setProgram(b, { mode: 'custom', skills: [skillsFor(b.family).find((k) => !a.cur.program.skills.includes(k))] });
  for (const s of [a, b]) { confirmPlan(s); }
  for (let i = 0; i < 3; i++) { completeSession(a, i, { intensity: 'intense' }); completeSession(b, i, { intensity: 'recup' }); }
  assert.notDeepEqual(a.me.store.sxp, b.me.store.sxp);
  assert.ok(a.me.fatigue > b.me.fatigue);
});

test('Progression : rendements décroissants et dépendance à la qualité des séances', () => {
  const c = careerFor('CM', 'mirevent', 6);
  const s1 = createSeason(clone(c)), s2 = createSeason(clone(c));
  confirmPlan(s1); confirmPlan(s2);
  completeSession(s1, 0, { score: 0.95, played: true });
  completeSession(s2, 0, { score: 0.2, played: true });
  assert.ok(s1.cur.xpWeek > s2.cur.xpWeek, 'une bonne séance rapporte plus');
  // Rendements décroissants : la même séance rapporte moins à une habilité déjà haute.
  const s3 = createSeason(clone(c));
  confirmPlan(s3);
  const k = s3.cur.sessions[0].skill;
  s3.me.store.skills[k] = 88;
  completeSession(s3, 0, { score: 0.95, played: true });
  const g = (s) => s.cur.progress[0].detail.find((d) => d.k === k)?.gained || 0;
  assert.ok(g(s3) < g(s1), 'progresser coûte plus près du plafond');
});

test('Fatigue, pépin et récupération', () => {
  const c = careerFor('LW', 'mirevent', 8);
  const s = createSeason(c);
  confirmPlan(s);
  s.me.fatigue = 95;
  let knock = false;
  for (let i = 0; i < 3; i++) { completeSession(s, i, { intensity: 'intense' }); knock ||= s.cur.sessions[i].knock; }
  if (s.cur.step === 'event') resolveEvent(s, c.profile, s.cur.event.choices[0].id);
  if (knock) assert.equal(computeSelection(s).status, 'blesse');
  assert.ok(s.me.fatigue >= 90);
  recordWeekMatch(s, c.profile, null);
  closeWeek(s, c.profile);
  assert.ok(s.me.fatigue < 60, 'récupération du week-end');
  assert.equal(s.me.injured, 0);
});

test('Classement : intégrité des résultats et du calendrier', () => {
  const c = careerFor('DM', 'hautepierre', 9);
  const s = createSeason(c);
  // Chaque équipe joue une fois par journée, jamais contre elle-même ; pas de doublon de rencontre.
  const pairs = new Set();
  // V1.3 : championnat aller-retour (18 journées), chaque rencontre une fois à domicile, une fois à l'extérieur.
  assert.equal(s.league.fixtures.length, 18);
  for (const day of s.league.fixtures) {
    const ids = day.flatMap((f) => [f.h, f.a]);
    assert.equal(new Set(ids).size, 10);
    for (const f of day) { const k = `${f.h}>${f.a}`; assert.ok(!pairs.has(k)); pairs.add(k); }
  }
  assert.equal(pairs.size, 90);
  while (s.history.length < SEASON_WEEKS) simulateWeek(s, c.profile);
  const t = standings(s);
  assert.equal(t.length, 10);
  for (const r of t) { assert.equal(r.p, SEASON_WEEKS); assert.equal(r.w + r.d + r.l, r.p); assert.equal(r.pts, r.w * 3 + r.d); }
  assert.equal(t.reduce((a, r) => a + r.gf, 0), t.reduce((a, r) => a + r.ga, 0));
  for (let i = 1; i < t.length; i++) assert.ok(t[i - 1].pts >= t[i].pts);
  assert.ok(t.some((r) => r.me));
});

test('Événements sportifs : conditions, choix et conséquences', () => {
  assert.ok(EVENTS.length >= 10);
  const ids = new Set();
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const c = careerFor(seed % 2 ? 'GK' : 'ST', 'mirevent', seed);
    const s = createSeason(c);
    while (s.history.length < SEASON_WEEKS) {
      if (s.cur.event) ids.add(s.cur.event.id);
      simulateWeek(s, c.profile);
    }
    for (const h of s.history) if (h.event) { assert.ok(h.event.choice); assert.ok(typeof h.event.result === 'string' && h.event.result.length > 3); }
    // Un même événement ne revient pas dans la même saison.
    const evs = s.history.map((h) => h.event?.id).filter(Boolean);
    assert.equal(new Set(evs).size, evs.length);
  }
  assert.ok(ids.size >= 6, `variété des événements : ${[...ids].join(',')}`);
});

test('Effectif : attributs moteur déterministes, coach adapté au profil (gardien compris)', () => {
  const s = createSeason(careerFor('GK', 'corvelune', 2));
  const m = s.squad[0];
  assert.deepEqual(memberAttrs(m), memberAttrs({ ...m }));
  assert.ok(s.cur.advice.consigne.length > 10);
  // V1.2 : le coach recommande trois habilités du poste.
  assert.equal(s.cur.advice.skills.length, 3);
  for (const k of s.cur.advice.skills) assert.ok(skillsFor('GK').includes(k), k);
  const sCB = createSeason(careerFor('CB', 'corvelune', 2));
  for (const k of sCB.cur.advice.skills) assert.ok(skillsFor('CB').includes(k), k);
  assert.equal(createSeason(careerFor('AM', 'mirevent', 2)).formation, '4-2-3-1');
});

test('Saison déterministe : même carrière, mêmes choix, même saison', () => {
  const c = careerFor('RB', 'portaurore', 12);
  const a = createSeason(clone(c)), b = createSeason(clone(c));
  for (let w = 0; w < 3; w++) { simulateWeek(a, c.profile); simulateWeek(b, c.profile); }
  assert.deepEqual(a, b);
});

test('Sauvegardes : plusieurs carrières indépendantes, reprise en cours de semaine', () => {
  const st = memoryStorage();
  const c1 = ensureSeason({ ...newCareer('libre'), ...careerFor('GK', 'mirevent', 1), stage: 'signed' });
  const c2 = ensureSeason({ ...newCareer('libre'), ...careerFor('ST', 'valdeceze', 2), stage: 'signed' });
  confirmPlan(c1.season); completeSession(c1.season, 0, {});
  saveCareer('a', c1, st); saveCareer('b', c2, st);
  const list = listCareers(st);
  assert.equal(list.length, 2);
  assert.deepEqual(list.map((e) => e.id).sort(), ['a', 'b']);
  const r1 = loadCareer('a', st).career, r2 = loadCareer('b', st).career;
  assert.equal(r1.season.cur.step, 'training');
  assert.equal(r1.season.cur.sessions[0].done, true);
  assert.equal(r2.profile.position, 'ST');
  // La reprise continue exactement comme sans interruption.
  const cont = clone(c1.season);
  completeSession(cont, 1, {}); completeSession(r1.season, 1, {});
  assert.deepEqual(r1.season, cont);
  deleteCareer('a', st);
  assert.equal(loadCareer('a', st), null);
  assert.equal(listCareers(st).length, 1);
  assert.ok(loadCareer('b', st));
  // Données corrompues ignorées.
  st.setItem('couloir-gauche.v13.career.b', '{oups');
  assert.equal(loadCareer('b', st), null);
});

test('Compatibilité V1 : la sauvegarde V1 est importée sans être modifiée, puis la saison démarre', () => {
  const st = memoryStorage();
  // Sauvegarde produite par la V1 (carrière signée).
  let c = newCareer('libre');
  const d = randomProfile(createRng(4), 'CB');
  c = confirmProfile(c, d, 3);
  c = { ...c, stage: 'signed', detection: { ...c.detection, phase: 'done' }, signed: { academyId: 'hautepierre', status: 'offre', contract: 'Convention', playingLabel: 'Régulier', season: 1, week: 1 } };
  saveGame({ career: c }, st);
  const rawV1 = st.getItem(SAVE_KEY);
  const id = migrateV1(st);
  assert.equal(id, 'v1');
  assert.equal(st.getItem(SAVE_KEY), rawV1, 'la sauvegarde V1 reste intacte (archive foot/v1/)');
  assert.equal(migrateV1(st), null, 'import unique');
  const list = listCareers(st);
  assert.equal(list.length, 1);
  assert.equal(list[0].importedFrom, 'v1');
  const got = loadCareer('v1', st).career;
  assert.deepEqual(got, loadGame(st).career);
  const withSeason = ensureSeason(got);
  assert.equal(withSeason.stage, 'season');
  assert.equal(withSeason.season.academyId, 'hautepierre');
  assert.equal(withSeason.season.week, 1);
  // Une carrière V1 en cours (détection) est aussi reprise telle quelle.
  const st2 = memoryStorage();
  const c2 = confirmProfile(newCareer('libre'), randomProfile(createRng(9), 'GK'), 1);
  saveGame({ career: c2 }, st2);
  migrateV1(st2);
  assert.equal(loadCareer('v1', st2).career.stage, 'detection');
  // Aucune sauvegarde V1 : rien n'est importé.
  const st3 = memoryStorage();
  assert.equal(migrateV1(st3), null);
  assert.equal(listCareers(st3).length, 0);
});

test('Sauvegarde V1 conservée (foot/v1/)', () => {
  const root = new URL('../v1/', import.meta.url);
  for (const f of ['index.html', 'styles.css', 'src/ui/career-ui.js', 'src/career/save.js', 'src/career/detection.js']) assert.ok(existsSync(new URL(f, root)), f);
  assert.match(readFileSync(new URL('index.html', root), 'utf8'), /V1 \(archive\)/);
  assert.ok(!existsSync(new URL('src/career/season.js', root)), 'l’archive ne contient pas la V1.1');
});
