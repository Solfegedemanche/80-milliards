// Parcours sur plusieurs saisons (V1.3) : enchaînement des saisons, monde,
// intersaison, migration des carrières V1.1–V1.2.
//
// La saison (season.js) vit pendant qu'elle se joue : elle détient
// l'effectif de la catégorie du joueur et celui de la catégorie supérieure
// (convocations, surclassement). À l'intersaison, les effectifs retournent
// au monde, le monde avance d'un an, le club décide, le joueur répond, puis
// la saison suivante est créée à partir du monde.
import { createRng, hashSeed } from '../core/rng.js';
import { clamp } from '../core/vec.js';
import { getFormation } from '../tactics/formations.js';
import { overall } from './player.js';
import { engineAttrs } from './skills.js';
import { ceilingOf } from './progression.js';
import { academyById } from './academies.js';
import { doubleRoundRobin, simulateRound, seasonLabel, weekDate, fmtDate } from './calendar.js';
import {
  CAT, nextCat, ageIn, createWorld, checkout, checkin, advanceWorld, leagueTeams, clubProfile, fillSquad, squadOf, addWatchList,
  adoptLegacySquad, COMP_NAMES, eligible, lowestEligible,
} from './world.js';
import { seasonDecision, makeOffers, contractFor, emptyMarket, meritOf, thresholdOf, CONTRACT_LABEL } from './pathway.js';
import { newHistory, recordSeason, careerTotals } from './history.js';
import { createSeason, setupSeason13, startWeek, hydrate, tagSquad, fixtureOf, START_YEAR, calWeek } from './season.js';

export const MODEL_13 = 3;
const r1 = (x) => Math.round(x * 10) / 10;

/** Date de naissance (déterministe) cohérente avec l'âge au début de la première saison. */
export function birthDate(profile, year = START_YEAR) {
  const age = profile.age ?? 16;
  const h = hashSeed(`birth:${profile.firstName}:${profile.lastName}`);
  const month = 1 + ((h >>> 0) % 8); // janvier → août : l'âge est atteint avant la rentrée
  const day = 1 + ((h >>> 4) % 28);
  return `${year - age}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Âge du joueur à une semaine donnée de la saison. */
export function ageNow(career, season = career.season, w = season?.week) {
  if (!career.birth || !season?.start) return career.profile?.age ?? 16;
  const d = weekDate(season, w || 1);
  const b = new Date(`${career.birth}T00:00:00Z`);
  let a = d.getUTCFullYear() - b.getUTCFullYear();
  if (d.getUTCMonth() < b.getUTCMonth() || (d.getUTCMonth() === b.getUTCMonth() && d.getUTCDate() < b.getUTCDate())) a--;
  return a;
}

/** Année sportive de naissance (pour les catégories d'âge). */
const birthYear = (career) => Number(String(career.birth || '').slice(0, 4)) || (START_YEAR - (career.profile?.age ?? 16));

/** Championnat et effectif de la catégorie supérieure (convocations, surclassement). */
export function attachUpper(season, world) {
  const up = nextCat(season.cat);
  const club = world.clubs[season.academyId];
  if (!up || club?.levels?.[up] == null) { season.upper = null; season.upperSquad = null; return season; }
  const rng = createRng(hashSeed(`upper:${season.seed}:${season.year}`));
  const list = checkout(world, season.academyId, up);
  season.upperSquad = tagSquad(fillSquad(world, rng, list, { club: season.academyId, cat: up, formation: season.formation, level: club.levels[up], myPos: season.position }), season.position, season.me.ovr);
  const teams = leagueTeams(world, season.academyId, up, rng);
  season.upper = { name: COMP_NAMES[up](club.prestige), cat: up, teams, fixtures: doubleRoundRobin(teams.map((t) => t.id), rng), results: [] };
  // Journées déjà jouées (migration en cours de saison).
  const played = season.league.results.filter(Boolean).length;
  for (let r = 1; r <= played; r++) simulateRound(season.upper, r, createRng(hashSeed(`upr:${season.seed}:${r}`)));
  return season;
}

function newPath(cat, clubId, year, kind = 'academy') {
  return { cat, clubId, contract: contractFor(cat, kind, year), market: emptyMarket(), clubs: [clubId] };
}

/** Démarre la carrière en club d'une carrière signée (idempotent). */
export function ensureSeason(career) {
  if (career.season) return upgradeTo13(career);
  const c = { ...career, startYear: career.startYear || START_YEAR };
  c.birth ||= birthDate(c.profile, c.startYear);
  const season = createSeason(c);
  season.birth = c.birth;
  const world = createWorld({ seed: season.seed, year: season.year, clubId: season.academyId, cat: 'U17', formation: season.formation, myPos: season.position, squad: season.squad, league: season.league, reserved: [`${c.profile.firstName} ${c.profile.lastName}`] });
  adoptLegacySquad(world, season.squad, { clubId: season.academyId, cat: 'U17', year: season.year });
  attachUpper(season, world);
  return {
    ...c, model: MODEL_13, stage: 'season', season, world,
    path: newPath('U17', season.academyId, season.year), history: newHistory(), pending: null,
    log: [...(c.log || []), { type: 'season', text: `Saison ${seasonLabel(season.year)} : huit semaines d’intégration, puis la saison complète.` }],
  };
}

/**
 * Migration V1.2 → V1.3 (carrière déjà en saison) : calendrier complet,
 * championnat aller-retour, coupe, monde, historique. Les semaines jouées et
 * leurs résultats sont conservés ; une carrière qui avait terminé ses huit
 * semaines continue naturellement avec la suite de la saison.
 */
export function upgradeTo13(career) {
  if (!career || career.model >= MODEL_13 || !career.season || !career.profile) return career;
  const c = JSON.parse(JSON.stringify(career));
  const season = c.season, profile = c.profile;
  c.startYear ||= START_YEAR;
  c.birth ||= birthDate(profile, c.startYear);
  season.birth = c.birth;
  setupSeason13(season, profile, { year: c.startYear });
  const world = createWorld({ seed: season.seed, year: season.year, clubId: season.academyId, cat: 'U17', formation: season.formation, myPos: season.position, squad: season.squad, league: season.league, reserved: [`${profile.firstName} ${profile.lastName}`] });
  const map = adoptLegacySquad(world, season.squad, { clubId: season.academyId, cat: 'U17', year: season.year });
  const remap = (id) => map[id] || id;
  if (season.cur?.selection) {
    const sel = season.cur.selection;
    sel.xi = Object.fromEntries(Object.entries(sel.xi || {}).map(([k, v]) => [k, remap(v)]));
    sel.bench = (sel.bench || []).map(remap);
    sel.competitors = (sel.competitors || []).map((x) => ({ ...x, id: remap(x.id) }));
  }
  attachUpper(season, world);
  if (season.phase === 'done' || !season.cur) {
    // Les huit semaines étaient terminées : la saison continue.
    season.phase = 'season';
    season.week = season.history.length + 1;
    startWeek(season, profile);
  } else {
    const fx = fixtureOf(season, season.week);
    season.cur.kind = 'league';
    if (fx) season.cur.fixture = { ...season.cur.fixture, comp: 'league', round: fx.round, opp: fx.opp, oppId: fx.oppId };
  }
  c.world = world;
  c.path = newPath('U17', season.academyId, season.year);
  c.history = newHistory();
  c.pending = null;
  c.model = MODEL_13;
  c.migratedFrom = 'v1.2';
  c.log = [...(c.log || []), { type: 'season', text: 'Passage à la V1.3 : la saison continue après les huit semaines d’intégration.' }];
  return c;
}

/** Nombre de matchs officiels déjà joués dans la carrière. */
const officialApps = (career) => (career.history?.seasons || []).reduce((a, s) => a + Object.entries(s.byComp || {}).filter(([k]) => k !== 'friendly').reduce((x, [, v]) => x + v.apps, 0), 0);

// ------------------------------------------------------------------ intersaison

/** Contexte de décision (mérite) à partir de la saison qui s'achève. */
export function decisionInput(career, year) {
  const season = career.season, me = season.me, s = me.stats;
  const world = career.world;
  const club = world.clubs[season.academyId];
  const official = season.history.filter((h) => h.match && !h.match.none && h.match.comp !== 'friendly' && h.match.comp !== 'upper').length;
  const officialRatings = season.history.filter((h) => h.match?.played && h.match.comp !== 'friendly').map((h) => h.match.rating);
  const by = birthYear(career);
  const better = {};
  for (const cat of ['U17', 'U19', 'reserve', 'pro']) {
    const list = cat === season.cat ? season.squad : season.upperSquad && nextCat(season.cat) === cat ? season.upperSquad : squadOf(world, season.academyId, cat);
    better[cat] = (list || []).filter((m) => m.pos === season.position && m.ovr >= me.ovr - 0.5 && (m.by == null || eligible(cat, m.by, year))).length;
  }
  return {
    cat: season.cat, by, year, age: ageIn(by, year), ovr: me.ovr, pot: season.potentialHigh,
    ratings: officialRatings, starts: Object.entries(s.byComp || {}).filter(([k]) => k !== 'friendly').reduce((a, [, v]) => a + v.starts, 0),
    possible: official, delta: me.ovr - me.startOvr, rep: season.rep, levels: club.levels, better,
    playingTime: season.club?.playingTime ?? academyById(season.academyId)?.playingTime ?? 0.5, prestige: club.prestige,
    contract: career.path?.contract?.type,
  };
}

/**
 * Fin de saison : fiche d'historique, retour des effectifs au monde,
 * intersaison du monde, décision du club. Le joueur doit ensuite répondre
 * (resolveIntersaison).
 */
export function endSeason(career) {
  const season = career.season;
  if (!season || season.phase !== 'over' || career.pending) return career;
  const rec = recordSeason(career);
  const world = career.world;
  const year = season.year + 1;
  // Décision préparée avant que le monde n'avance (mêmes effectifs que ceux du staff).
  const x = decisionInput(career, year);
  // Retour des effectifs au monde.
  checkin(world, season.squad, season.academyId, season.cat);
  if (season.upperSquad) checkin(world, season.upperSquad, season.academyId, nextCat(season.cat));
  if (season.lower) checkin(world, season.lower.squad, season.academyId, season.lower.cat);
  season.squad = []; season.upperSquad = null; if (season.lower) season.lower.squad = [];
  const news = advanceWorld(world, { clubId: season.academyId, myPos: season.position, formation: season.formation, year });
  const decision = seasonDecision(x, season.seed + season.no);
  const isInterview = CAT[x.cat].ageMax != null && !eligible(x.cat, x.by, year) && x.cat === 'U19';
  let offers = [];
  if (decision.verdict === 'liberation' || season.wantsOut) offers = makeOffers(world, x, { exclude: season.academyId, seed: season.seed + season.no });
  else {
    // Recruteurs : un joueur nettement au-dessus de ce que son club peut lui offrir attire des clubs plus ambitieux.
    const here = x.levels[decision.cat] ?? 0;
    const capped = !nextCat(decision.cat) || x.levels[nextCat(decision.cat)] == null;
    if ((capped && x.ovr >= here + 4) || (x.rep?.scouts ?? 0) >= 72) {
      offers = makeOffers(world, x, { exclude: season.academyId, seed: season.seed + season.no + 7, n: 12 })
        .filter((o) => o.kind !== 'amateur' && o.level > here + 1.5).slice(0, 2);
    }
  }
  const choices = [];
  if (decision.verdict !== 'liberation') {
    choices.push({ id: 'accept', label: decision.proContract ? 'Signer le contrat proposé' : 'Accepter la décision du club' });
    const higher = nextCat(decision.cat);
    if (higher && x.levels[higher] != null && meritOf(x).total >= thresholdOf(higher, x) - 2.5 && decision.verdict !== 'surclassement') choices.push({ id: 'ask', label: `Demander à jouer en ${CAT[higher].label}` });
    if (!offers.length) choices.push({ id: 'explore', label: 'Demander à étudier d’autres propositions' });
  }
  for (const o of offers) choices.push({ id: `offer:${o.clubId}`, label: `Rejoindre ${o.name} (${CAT[o.cat].label})`, offer: o });
  career.pending = {
    type: 'intersaison', year, verdict: decision.verdict, cat: decision.cat, proContract: decision.proContract,
    reasons: decision.reasons, merit: decision.merit.total, thresholds: decision.thresholds, offers, choices,
    interview: isInterview || decision.proContract || decision.verdict === 'liberation', news: news.slice(0, 8), input: x,
  };
  rec.verdict = VERDICT_TEXT[decision.verdict](decision, x);
  if (isInterview) addMilestone(career, 'interview', 'Fin des catégories de jeunes');
  return career;
}

export const VERDICT_TEXT = {
  surclassement: (d) => `Surclassé en ${CAT[d.cat].label} pour la saison prochaine.`,
  montee: (d) => `Promu en ${CAT[d.cat].label}.`,
  passage: (d) => `Conservé : passage en ${CAT[d.cat].label}.`,
  maintien: (d) => `Maintenu en ${CAT[d.cat].label}.`,
  reserve: () => 'Renvoyé en réserve pour enchaîner les matchs.',
  liberation: () => 'Non conservé par le club.',
};

function addMilestone(career, id, detail) {
  const h = career.history ||= newHistory();
  if (h.milestones.some((m) => m.id === id)) return;
  h.milestones.push({ id, title: ({ interview: 'Entretien de fin de formation', first_pro_contract: 'Premier contrat professionnel', new_club: 'Nouveau club' })[id] || id, detail, season: career.season?.no || 1, year: career.season?.year, week: career.season?.week });
}

/**
 * Réponse du joueur à l'intersaison : accepter, demander plus, étudier
 * d'autres propositions ou rejoindre un club. Ouvre la saison suivante
 * (sauf « explore », qui ajoute des propositions et attend un nouveau choix).
 */
export function resolveIntersaison(career, choiceId) {
  const p = career.pending;
  if (!p || p.type !== 'intersaison') return career;
  const season = career.season;
  const rec = career.history.seasons.at(-1);
  let clubId = season.academyId, cat = p.cat, kind = career.world.clubs[clubId].kind, note = '';
  if (choiceId === 'explore') {
    const offers = makeOffers(career.world, p.input, { exclude: season.academyId, seed: season.seed + season.no + 17 });
    p.offers = offers;
    p.choices = p.choices.filter((c) => c.id !== 'explore').concat(offers.map((o) => ({ id: `offer:${o.clubId}`, label: `Rejoindre ${o.name} (${CAT[o.cat].label})`, offer: o })));
    if (season.rep) season.rep.director = clamp(season.rep.director - 4, 0, 100);
    return career;
  }
  if (choiceId === 'ask') {
    const higher = nextCat(p.cat);
    const x = p.input;
    const margin = meritOf(x).total - thresholdOf(higher, x);
    const ok = createRng(hashSeed(`ask:${season.seed}:${p.year}`)).chance(clamp(0.5 + margin * 0.22, 0.05, 0.85));
    if (ok) { cat = higher; note = `Le directeur accepte : vous commencerez la saison en ${CAT[higher].label}.`; }
    else { note = `Le directeur refuse : « Montre-le d’abord sur le terrain. »`; if (season.rep) season.rep.director = clamp(season.rep.director - 4, 0, 100); }
  } else if (choiceId.startsWith('offer:')) {
    const o = p.offers.find((x) => `offer:${x.clubId}` === choiceId);
    if (!o) return career;
    clubId = o.clubId; cat = o.cat; kind = o.kind;
    note = `Départ pour ${o.name}.`;
  } else if (p.verdict === 'liberation') return career; // un départ impose de choisir un club
  if (!cat) return career;
  if (p.proContract && clubId === season.academyId && choiceId !== 'ask') {
    career.path.contract = { type: 'pro', until: p.year + 3 };
    addMilestone(career, 'first_pro_contract', `${season.club?.name || ''}, jusqu’en ${p.year + 3}`);
  } else if (clubId !== season.academyId || career.path.contract?.until <= p.year || career.path.contract?.type !== 'pro') {
    if (career.path.contract?.type !== 'pro' || clubId !== season.academyId) career.path.contract = contractFor(cat, kind, p.year);
  }
  if (rec) rec.decision = [rec.verdict, note].filter(Boolean).join(' ');
  career.pending = null;
  return startSeason(career, { clubId, cat, note });
}

/** Ouvre la saison suivante (même club ou nouveau club). */
export function startSeason(career, { clubId, cat, note = '' }) {
  const prev = career.season, profile = career.profile, world = career.world;
  const year = prev.year + 1;
  const no = (prev.no || 1) + 1;
  const changed = clubId !== prev.academyId;
  const club = world.clubs[clubId];
  if (changed) {
    // Un nouveau club : ses effectifs prennent forme dans le monde.
    const rng = createRng(hashSeed(`newclub:${prev.seed}:${clubId}:${year}`));
    for (const c of ['U17', 'U19', 'reserve', 'pro']) {
      if (club.levels[c] == null || squadOf(world, clubId, c).length) continue;
      const list = fillSquad(world, rng, [], { club: clubId, cat: c, formation: prev.formation, level: club.levels[c], myPos: prev.position, year });
      for (const m of list) world.players[m.id] = m;
    }
    career.path.clubs = [...new Set([...(career.path.clubs || []), clubId])];
    addMilestone(career, 'new_club', club.name);
  }
  profile.age = ageIn(birthYear(career), year);
  const seed = hashSeed(`season:${prev.seed}:${year}:${clubId}`) % 1000000 + 1;
  const rng = createRng(hashSeed(`ns:${seed}`));
  const cp = clubProfile(world, clubId);
  const squad = checkout(world, clubId, cat);
  fillSquad(world, rng, squad, { club: clubId, cat, formation: prev.formation, level: club.levels[cat], myPos: prev.position, year, reservedNumbers: [profile.number] });
  const teams = leagueTeams(world, clubId, cat, rng);
  addWatchList(world, rng, teams.filter((t) => !t.me).map((t) => t.id), cat, prev.position, year);
  const pm = prev.me;
  // Croissance physique des plus jeunes (avant 20 ans), dans la limite de leur plafond.
  const store = pm.store;
  const age = profile.age;
  const grown = [];
  if (age <= 19) {
    for (const [k, p] of [['strength', age <= 18 ? 0.9 : 0.5], ['stamina', 0.6], ['pace', age <= 17 ? 0.35 : 0.15], ['jumping', 0.3]]) {
      if (store.skills[k] == null || !rng.chance(p)) continue;
      if (store.skills[k] < ceilingOf(prev.pp, k)) { store.skills[k]++; grown.push(k); }
    }
  }
  const attrs = engineAttrs(store.skills, pm.traits);
  const ovr = overall(attrs, prev.family);
  const sameGroup = !changed && cat === prev.cat;
  const season = {
    v: 3, no, year, academyId: clubId, club: { ...cp, competition: COMP_NAMES[cat](club.prestige) }, status: 'offre', seed,
    formation: prev.formation, week: 1, phase: 'season', cat,
    squad: tagSquad(squad, prev.position, ovr),
    league: { name: COMP_NAMES[cat](club.prestige), teams, fixtures: doubleRoundRobin(teams.map((t) => t.id), rng), results: [] },
    me: {
      attrs, startAttrs: { ...attrs }, store, startSkills: { ...store.skills }, traits: pm.traits,
      ovr, startOvr: ovr, form: 0, fatigue: 20, injured: pm.injured || 0, injury: pm.injury || null,
      trust: sameGroup ? clamp(pm.trust + (50 - pm.trust) * 0.4, 0, 100) : changed ? 45 : 42,
      rel: sameGroup ? pm.rel : { captain: 50, rival: 50 }, focus: null,
      stats: { apps: 0, starts: 0, subs: 0, minutes: 0, goals: 0, assists: 0, saves: 0, cleanSheets: 0, ratings: [], bench: 0, out: 0, trainings: 0, trainingScores: [], callUps: 0, byComp: {} },
    },
    defaultProgram: prev.defaultProgram || { mode: 'coach', skills: [], intensity: 'auto' },
    cur: null, history: [], log: [],
    rep: { ...(prev.rep || {}), coach: 0 },
    msSeen: (career.history?.milestones || []).map((m) => m.id).concat(prev.msSeen || []),
    ms: [], injuries: [], friendlies: [],
    appsBefore: officialApps(career),
    birth: career.birth,
    grown,
  };
  hydrate(season, profile);
  if (changed) season.rep.director = 48;
  setupSeason13(season, profile, { year, type: 'full', no, cat, levels: club.levels });
  season.rep.coach = Math.round(season.me.trust);
  attachUpper(season, world);
  startWeek(season, profile);
  career.season = season;
  career.path.cat = cat; career.path.clubId = clubId;
  career.signed = { ...career.signed, academyId: clubId, season: no, week: 1 };
  career.log = [...(career.log || []), { type: 'season', text: `Saison ${seasonLabel(year)} : ${CAT[cat].long} — ${club.name}.${note ? ` ${note}` : ''}` }].slice(-40);
  return career;
}

/** Résumé « où en est la carrière » (âge, date, catégorie, contrat). */
export function careerStatus(career) {
  const s = career.season;
  if (!s) return null;
  const date = weekDate(s, s.week);
  return {
    date: fmtDate(date), age: ageNow(career), season: seasonLabel(s.year), no: s.no || 1,
    cat: s.cat, catLabel: CAT[s.cat]?.label, club: s.club?.name, contract: career.path?.contract ? CONTRACT_LABEL[career.path.contract.type] : null,
    totals: careerTotals(career),
  };
}
