// Vie au centre de formation (V1.1) : les huit premières semaines.
//
// Tout l'état de la saison est une donnée pure et sérialisable (sauvegarde) ;
// les écrans ne font qu'afficher et appeler les transitions ci-dessous.
//
// Une semaine :
//   lundi    : message du coach, choix de l'axe de progression, gestion
//              rapide (« semaine express ») ou détaillée ;
//   mar–jeu  : trois séances (technique, tactique, opposition) jouables dans
//              le moteur (ateliers) ou simulées, à intensité choisie ;
//   en cours : un événement sportif contextuel, parfois ;
//   vendredi : sélection (titulaire, remplaçant, non retenu), expliquée ;
//   week-end : match de championnat dans le moteur (joué ou simulé) ; sinon
//              une alternative utile (match réserve, séance individuelle,
//              analyse vidéo) ;
//   bilan    : progression, forme, fatigue, confiance, classement.
//
// La progression n'est ni garantie ni bloquée : elle dépend de la qualité des
// séances, de l'intensité, de la fatigue, de la marge de progression et du
// hasard ; un joueur qui ne joue pas progresse quand même s'il travaille.
import { createRng, hashSeed } from '../core/rng.js';
import { clamp } from '../core/vec.js';
import { PROFILES } from '../data/teams.js';
import { getFormation } from '../tactics/formations.js';
import { POSITIONS } from '../roles/roles.js';
import { YOUTH_OFFSET, overall, familyOfPosition, strengthsWeaknesses, ATTR_LABELS } from './player.js';
import { enginePlayer, profileSlot } from './drills.js';
import { SKILLS, SKILL_WEIGHTS, skillsFor, engineAttrs, skillsFromAttrs, traitsFromAttrs } from './skills.js';
import { createStore, grantXp, ratingMultiplier, sessionMultiplier, matchRawXp, ceilingOf } from './progression.js';
import { buildSessions, sessionRawXp, expressIntensity, cleanSkills } from './training.js';
import { ACADEMIES, academyById } from './academies.js';
import {
  INTEGRATION_WEEKS, MATCH_KINDS, KIND_LABEL, CUP_ROUND_LABEL, buildCalendar, completeFixtures, createCup, cupTie, playCupRound,
  leagueTable, seasonStart, simScore as simScoreCal, simulateRound, weekDate,
} from './calendar.js';
import { CAT, nextCat, ageIn, weeklyGrowth, levelsFor, cupTeams, CUP_NAMES } from './world.js';
import { newRep, repAfterMatch, repWeekly, milestone, makeObjectives, meritOf, thresholdOf } from './pathway.js';

/** Huit semaines d'intégration (V1.1–V1.2) : désormais le début d'une saison complète. */
export const SEASON_WEEKS = INTEGRATION_WEEKS;
/** Nombre de semaines du calendrier de la saison. */
export const seasonLength = (season) => season.calendar?.length || SEASON_WEEKS;
/** Semaine du calendrier (type, journée, tour de coupe, phase). */
export const calWeek = (season, w = season.week) => season.calendar?.[w - 1] || { w, k: 'league', r: w, sp: 1, ph: 'Intégration' };
/** Profil du club de la saison (centre de formation ou club amateur). */
export const clubOf = (season) => season.club || academyById(season.academyId);
/** Préfixe des clés d'expérience (une source n'est jamais créditée deux fois, saison après saison). */
const kp = (season) => (season.no > 1 ? `s${season.no}` : '');
export const LEAGUE_HALF = 600; // 2 × 10 min simulées, comme la détection
export const STEPS = ['plan', 'training', 'event', 'selection', 'match', 'review'];

export const INTENSITIES = {
  recup: { id: 'recup', label: 'Récupération', xp: 0.45, fatigue: -10, trust: -0.5, text: 'Séance allégée : on récupère, on progresse peu.' },
  normale: { id: 'normale', label: 'Normale', xp: 1, fatigue: 4, trust: 0, text: 'La charge prévue par le staff.' },
  intense: { id: 'intense', label: 'Intense', xp: 1.45, fatigue: 11, trust: 0.8, text: 'Plus de répétitions, plus de fatigue, un risque de pépin si vous êtes déjà usé.' },
};

const DAYS = ['Mardi', 'Mercredi', 'Jeudi'];
const SESSION_KINDS = {
  tech: { label: 'Séance technique', short: 'Technique' },
  tactic: { label: 'Séance tactique', short: 'Tactique' },
  opposition: { label: 'Opposition', short: 'Opposition' },
  athletic: { label: 'Préparation athlétique', short: 'Athlétique' },
  specific: { label: 'Travail spécifique', short: 'Spécifique' },
};

// ------------------------------------------------------------------ utilitaires

const rngOf = (season, ...k) => createRng(hashSeed(`${season.seed}:${k.join(':')}`));
const round1 = (x) => Math.round(x * 10) / 10;
const clampAttr = (v) => Math.max(20, Math.min(92, Math.round(v)));
export const fullName = (p) => `${p.firstName} ${p.lastName}`;

/** Poste « de carrière » (GK, CB, LB…) d'un créneau du système. */
export function slotPosition(slotId) {
  if (slotId === 'LCB' || slotId === 'RCB') return 'CB';
  if (slotId === 'LDM' || slotId === 'RDM') return 'DM';
  if (slotId === 'LCM' || slotId === 'RCM') return 'CM';
  if (slotId === 'LST' || slotId === 'RST') return 'ST';
  if (slotId === 'LM') return 'LW';
  if (slotId === 'RM') return 'RW';
  return slotId;
}

/** Attributs moteur d'un coéquipier, dérivés de son niveau (déterministe). */
export function memberAttrs(m) {
  const fam = familyOfPosition(m.pos);
  const base = PROFILES[fam];
  const rng = createRng(hashSeed(`attrs:${m.seed}`));
  const d = m.ovr - 60;
  const out = {};
  for (const k of Object.keys(base)) {
    const gkOnly = k === 'reflexes' || k === 'handling' || k === 'diving';
    out[k] = gkOnly && fam !== 'GK' ? base[k] : clampAttr(base[k] + YOUTH_OFFSET + d + rng.gauss(0, 3));
  }
  return out;
}

// ------------------------------------------------------------------ noms

const FIRST = ['Noam', 'Sami', 'Évan', 'Lucas', 'Mattéo', 'Ismaël', 'Tom', 'Yanis', 'Adam', 'Enzo', 'Léo', 'Hugo', 'Nathan', 'Ethan', 'Malik', 'Robin', 'Axel', 'Jonas', 'Aymen', 'Valentin', 'Mohamed', 'Arthur', 'Gabin', 'Liam', 'Kélian', 'Maxence', 'Bryan', 'Loïc', 'Anis', 'Clément', 'Florian', 'Rafaël', 'Teddy', 'Mamadou', 'Paul', 'Diego', 'Erwan', 'Samuel', 'Ilian', 'Victor'];
const LAST = ['Aubriot', 'Belkacem', 'Carrel', 'Dossou', 'Esnault', 'Fabron', 'Gaillac', 'Hérault', 'Issolah', 'Jaunet', 'Kanté', 'Lorieux', 'Maupin', 'Nkoulou', 'Ollier', 'Pagès', 'Quéré', 'Ramel', 'Sauvat', 'Touré', 'Urvoy', 'Vidal', 'Wattier', 'Yildiz', 'Zermani', 'Arnoux', 'Bouvier', 'Chauvel', 'Dembélé', 'Estève', 'Fleury', 'Gomis', 'Huchet', 'Jacquin', 'Lebrun', 'Mabille', 'Nadal', 'Oudin', 'Prigent', 'Roux'];

const OTHER_TEAMS = [
  { id: 'brevannes', name: 'US Brévannes', short: 'USB', colors: ['#1f4e8c', '#ffffff'] },
  { id: 'lorvaux', name: 'FC Lorvaux', short: 'FCL', colors: ['#8c1f3a', '#f2d16b'] },
  { id: 'mirandol', name: 'Stade Mirandol', short: 'STM', colors: ['#2d6a4f', '#e9f5db'] },
  { id: 'quillan', name: 'AS Quillan-sur-Aure', short: 'AQA', colors: ['#e76f51', '#264653'] },
  { id: 'tessieres', name: 'Entente Tessières', short: 'ETS', colors: ['#6d597a', '#f4e1d2'] },
  { id: 'calvignac', name: 'Olympique Calvignac', short: 'OCV', colors: ['#003049', '#fcbf49'] },
  { id: 'rocheblanc', name: 'FC Roche-Blanche', short: 'FRB', colors: ['#f1faee', '#1d3557'] },
  { id: 'saulnay', name: 'Racing Saulnay', short: 'RSY', colors: ['#14213d', '#fca311'] },
  { id: 'vaubrun', name: 'SC Vaubrun', short: 'SCV', colors: ['#9b2226', '#e9d8a6'] },
];
const STYLES = ['balanced', 'wingplay', 'lowblock'];
const FORMS = ['4-3-3', '4-4-2', '4-2-3-1'];
const INSTR = {
  balanced: { pressing: 0.55, lineHeight: 0.5, width: 0.62, tempo: 0.55 },
  wingplay: { pressing: 0.45, lineHeight: 0.45, width: 0.75, tempo: 0.6 },
  lowblock: { pressing: 0.3, lineHeight: 0.3, width: 0.55, tempo: 0.45 },
};
const STYLE_LABEL = { balanced: 'jeu équilibré', wingplay: 'jeu par les côtés', lowblock: 'bloc bas et contres' };

// ------------------------------------------------------------------ création

/** Niveau moyen de l'équipe U17 d'un centre (même échelle que le niveau général du joueur). */
export function academyLevel(ac) { return 57.5 + ac.prestige * 1.3; }

function teamFormation(profile) { return profile.position === 'AM' ? '4-2-3-1' : '4-3-3'; }

/**
 * Effectif persistant : un titulaire et une doublure par créneau, et deux
 * vrais concurrents au poste du joueur (trois au poste à deux créneaux).
 */
function buildSquad(season, profile, ac) {
  const rng = rngOf(season, 'squad');
  const formation = getFormation(season.formation);
  const lvl = academyLevel(ac);
  const used = new Set([fullName(profile)]);
  const usedNum = new Set([profile.number]);
  const name = () => { let n; do n = `${rng.pick(FIRST)} ${rng.pick(LAST)}`; while (used.has(n)); used.add(n); return n; };
  const num = (pref) => { let n = pref; while (!n || usedNum.has(n)) n = rng.int(12, 35); usedNum.add(n); return n; };
  const defNum = { GK: 1, LB: 3, CB: 4, RB: 2, DM: 6, CM: 8, AM: 10, LW: 11, RW: 7, ST: 9 };
  const squad = [];
  const add = (pos, ovr, tag) => {
    const id = `m${squad.length + 1}`;
    squad.push({ id, name: name(), number: num(squad.some((x) => x.pos === pos) ? 0 : defNum[pos]), pos, ovr: round1(ovr), form: 0, fatigue: 0, seed: `${season.seed}:${id}`, tag: tag || null, apps: 0, starts: 0, goals: 0, ratings: [] });
  };
  const myPos = profile.position;
  const perPos = {};
  for (const s of formation.slots) { const p = slotPosition(s.id); perPos[p] = (perPos[p] || 0) + 1; }
  // Concurrence au poste : plus forte dans les centres où le temps de jeu est rare.
  const compet = (0.5 - ac.playingTime) * 7 + (season.status === 'essai' ? 1 : 0);
  for (const [pos, n] of Object.entries(perPos)) {
    if (pos === myPos) {
      const rivals = n + 1; // n titulaires possibles + 1 → le joueur doit gagner sa place
      for (let i = 0; i < rivals; i++) {
        const off = i === 0 ? 1.5 : i === rivals - 1 ? -3.5 : -0.5;
        add(pos, lvl + compet + off + rng.gauss(0, 1.2), i === 0 ? 'rival' : null);
      }
    } else {
      for (let i = 0; i < n; i++) add(pos, lvl + 0.5 + rng.gauss(0, 2.2));
      for (let i = 0; i < Math.max(1, n - 1); i++) add(pos, lvl - 3 + rng.gauss(0, 2));
    }
  }
  // Capitaine : le meilleur joueur de champ hors du poste du joueur.
  const cap = squad.filter((m) => m.pos !== myPos && m.pos !== 'GK').sort((a, b) => b.ovr - a.ovr)[0];
  if (cap) cap.tag = 'capitaine';
  return squad;
}

function buildLeague(season, ac) {
  const rng = rngOf(season, 'league');
  const lvl = academyLevel(ac);
  const others = ACADEMIES.filter((a) => a.id !== ac.id && Math.abs(a.prestige - ac.prestige) <= 1).slice(0, 4);
  const teams = [{ id: ac.id, name: ac.name, short: ac.short, colors: ac.colors, strength: lvl, style: 'balanced', formation: season.formation, me: true }];
  for (const a of others) teams.push({ id: a.id, name: a.name, short: a.short, colors: a.colors, strength: round1(academyLevel(a) + rng.gauss(0, 1)), style: rng.pick(STYLES), formation: rng.pick(FORMS) });
  const pool = OTHER_TEAMS.slice();
  while (teams.length < 10) {
    const t = pool.splice(rng.int(0, pool.length - 1), 1)[0];
    teams.push({ ...t, strength: round1(lvl + rng.gauss(-0.5, 2.2)), style: rng.pick(STYLES), formation: rng.pick(FORMS) });
  }
  // Calendrier : méthode du cercle (aller simple), 8 premières journées.
  const ids = teams.map((t) => t.id);
  const order = ids.slice();
  for (let i = order.length - 1; i > 0; i--) { const j = rng.int(0, i); [order[i], order[j]] = [order[j], order[i]]; }
  const rounds = [];
  const arr = order.slice();
  for (let r = 0; r < SEASON_WEEKS; r++) {
    const games = [];
    for (let i = 0; i < arr.length / 2; i++) {
      const a = arr[i], b = arr[arr.length - 1 - i];
      // Alternance domicile/extérieur : le pivot alterne chaque journée, les autres
      // selon leur rang (ils glissent d'un cran par journée) — au plus 2 de suite.
      games.push((i === 0 ? r % 2 : i % 2) ? { h: b, a } : { h: a, a: b });
    }
    rounds.push(games);
    arr.splice(1, 0, arr.pop());
  }
  return { name: ac.competition, teams, fixtures: rounds, results: [] };
}

/** Démarre la saison d'une carrière signée. */
export function createSeason(career) {
  const profile = career.profile, signed = career.signed;
  if (!profile || !signed) throw new Error('Carrière non signée');
  const ac = academyById(signed.academyId);
  const season = {
    v: 1,
    academyId: ac.id,
    status: signed.status,
    seed: hashSeed(`season:${profile.firstName}:${profile.lastName}:${ac.id}:${career.detection?.seed ?? 1}`) % 1000000 + 1,
    formation: teamFormation(profile),
    week: 1,
    phase: 'season', // 'season' | 'done'
    squad: [],
    league: null,
    me: null,
    cur: null,
    history: [],
    log: [],
  };
  hydrate(season, profile);
  season.squad = buildSquad(season, profile, ac);
  season.league = buildLeague(season, ac);
  const fam = profile.family || familyOfPosition(profile.position);
  const skills = profile.skills || skillsFromAttrs(profile.attrs, fam);
  const traits = profile.traits || traitsFromAttrs(profile.attrs);
  const attrs = engineAttrs(skills, traits);
  season.v = 2;
  season.me = {
    attrs, startAttrs: { ...attrs },
    store: createStore(skills), startSkills: { ...skills }, traits,
    ovr: overall(attrs, fam), startOvr: overall(attrs, fam),
    form: 0, fatigue: 10, injured: 0,
    trust: signed.status === 'offre' ? 50 : 42,
    rel: { captain: 50, rival: 50 },
    focus: null,
    stats: { apps: 0, starts: 0, subs: 0, minutes: 0, goals: 0, assists: 0, saves: 0, cleanSheets: 0, ratings: [], bench: 0, out: 0, trainings: 0, trainingScores: [] },
  };
  season.defaultProgram = { mode: 'coach', skills: [], intensity: 'auto' };
  setupSeason13(season, profile, { year: career.startYear || START_YEAR });
  startWeek(season, profile);
  return season;
}

/** Première saison sportive d'une carrière (2026-2027). */
export const START_YEAR = 2026;

function decorate(season, t, tag) {
  const rng = rngOf(season, 'deco', tag, t.id);
  return { id: t.id, name: t.name, short: t.short, colors: t.colors, strength: t.strength, style: t.style || rng.pick(STYLES), formation: t.formation || rng.pick(FORMS) };
}

/**
 * V1.3 : calendrier complet de la saison, championnat aller-retour, coupe,
 * réputation, objectifs (idempotent ; sert aussi à la migration des
 * carrières V1.1–V1.2, sans toucher aux journées déjà jouées).
 */
export function setupSeason13(season, profile, { year = START_YEAR, type = 'first', no = 1, cat = 'U17', levels = null, club = null } = {}) {
  if (season.calendar) return season;
  if (club) season.club = club;
  const ac = clubOf(season);
  season.no ||= no; season.year ||= year; season.cat ||= cat;
  season.calendar = buildCalendar(type);
  season.start = seasonStart(season.year, type);
  season.levels ||= levels || levelsFor(ac.prestige);
  const ids = season.league.teams.map((t) => t.id);
  if (season.league.fixtures.length < 2 * (ids.length - 1)) season.league.fixtures = completeFixtures(season.league.fixtures, ids);
  if (!season.cup) {
    const rng = rngOf(season, 'cup');
    season.cup = createCup(CUP_NAMES[season.cat], cupTeams(season.league.teams, season.cat, rng, season.levels[season.cat] ?? academyLevel(ac)), season.academyId, season.seed);
  }
  season.rep ||= newRep(season.me?.trust ?? 50);
  season.ms ||= []; season.msSeen ||= [];
  season.injuries ||= [];
  season.friendlies ||= [];
  const st = season.me.stats;
  st.callUps ||= 0; st.byComp ||= {};
  if (!season.objectives) {
    const rank = 1 + season.squad.filter((m) => m.pos === season.position && m.ovr > season.me.ovr + 0.5).length;
    const slots = getFormation(season.formation).slots.filter((x) => slotPosition(x.id) === season.position).length;
    const up = nextCat(season.cat);
    season.objectives = makeObjectives(season, { rank, slots, age: season.pp?.age ?? 16, upperLevel: up ? season.levels[up] : null });
  }
  season.v = 3;
  return season;
}

// ------------------------------------------------------------------ coach

/** Libellés des axes de progression du poste. */
export function axesOf(profile) { return skillsFor(profile.family || familyOfPosition(profile.position)).map((k) => ({ id: k, label: SKILLS[k].label })); }

/**
 * Conseil du coach, adapté au profil : l'axe lié à la plus grosse faiblesse
 * relative du poste (pondérée par l'archétype), et la consigne de match.
 */
export function coachAdvice(season, profile) {
  const fam = familyOfPosition(profile.position);
  const { weaknesses } = strengthsWeaknesses(season.me.attrs, fam, 4);
  const skills = recommendSkills(season, fam);
  const axis = skills[0];
  const t = season.me.trust;
  const ac = clubOf(season);
  const C = CONSIGNES[fam] || CONSIGNES.CM;
  const rs = season.roleShift && season.week <= season.roleShift.until ? season.roleShift : null;
  const arch = rs || C.arch[profile.archetype] || C.base;
  const mentality = t < 40 ? 'prudent' : arch.mentality;
  const prudence = t < 40 ? ' Pour l’instant, joue simple : je veux de la fiabilité avant le reste.' : t > 70 ? ' Tu as ma confiance : prends des initiatives.' : '';
  return {
    axis, skills,
    axisLabel: SKILLS[axis].label,
    why: weaknesses.length ? `Tes manques actuels : ${weaknesses.slice(0, 2).map((w) => w.label.toLowerCase()).join(', ')}.` : 'Profil équilibré : consolide ce qui fait ta force.',
    title: arch.title,
    consigne: arch.text + prudence,
    mentality,
    philosophy: ac.philosophy,
  };
}

/**
 * Trois habilités recommandées : celles qui comptent pour le poste et où la
 * marge de progression est la plus grande (pondérée par l'importance), en
 * variant d'une semaine à l'autre pour ne pas répéter le même programme.
 */
export function recommendSkills(season, fam) {
  const st = season.me.store;
  const pp = season.pp || { family: fam };
  const recent = new Set((season.history || []).slice(-1).flatMap((h) => h.program || []));
  const scored = Object.entries(SKILL_WEIGHTS[fam]).map(([k, w]) => {
    const v = st.skills[k], room = Math.max(0, ceilingOf(pp, k) - v);
    return { k, s: w * (4 + room) * (recent.has(k) ? 0.8 : 1) + (st.sxp[k] || 0) * 0.04 };
  }).sort((a, b) => b.s - a.s);
  return scored.slice(0, 3).map((x) => x.k);
}

const CONSIGNES = {
  GK: { base: { title: 'Rassurer la défense', text: 'Parle à ta défense, prends les ballons que tu es sûr d’avoir.', mentality: 'equilibre' },
    arch: { libero: { title: 'Gardien libéro', text: 'Ligne haute devant toi : couvre la profondeur et relance au sol.', mentality: 'equilibre' },
      surface: { title: 'Maître de la surface', text: 'Commande ta surface sur les centres, sors avec autorité.', mentality: 'equilibre' },
      ligne: { title: 'Gardien de ligne', text: 'Reste sur ta ligne, sois décisif sur les frappes, relance simple.', mentality: 'prudent' } } },
  CB: { base: { title: 'Tenir l’axe', text: 'Reste aligné, gagne tes duels, relance propre.', mentality: 'equilibre' },
    arch: { stoppeur: { title: 'Stoppeur', text: 'Prends leur attaquant au corps, gagne le jeu aérien ; relance simple.', mentality: 'equilibre' },
      relanceur: { title: 'Premier relanceur', text: 'Casse une ligne à la relance quand c’est propre ; ne force pas sous pression.', mentality: 'equilibre' },
      couvreur: { title: 'Couverture', text: 'Couvre la profondeur derrière ton partenaire, anticipe les ballons longs.', mentality: 'prudent' } } },
  FB: { base: { title: 'Couloir', text: 'Défends ton couloir d’abord, monte quand le ballon est sécurisé.', mentality: 'equilibre' },
    arch: { offensif: { title: 'Latéral offensif', text: 'Donne de la largeur et centre, mais pas deux montées sans couverture.', mentality: 'offensif' },
      defensif: { title: 'Latéral défensif', text: 'Ton ailier ne doit pas exister. Les montées, seulement si c’est évident.', mentality: 'prudent' },
      piston: { title: 'Piston', text: 'Répète les courses : un aller, un retour, à chaque action.', mentality: 'equilibre' } } },
  DM: { base: { title: 'Équilibre', text: 'Protège la défense et sois toujours disponible.', mentality: 'prudent' },
    arch: { recuperateur: { title: 'Récupérateur', text: 'Coupe les lignes, gagne les seconds ballons, donne court.', mentality: 'prudent' },
      regulateur: { title: 'Régulateur', text: 'Oriente le jeu, renverse ; garde ta position à la perte.', mentality: 'equilibre' },
      sentinelle: { title: 'Sentinelle', text: 'Ne quitte pas l’axe : couvre, ferme, parle.', mentality: 'prudent' } } },
  CM: { base: { title: 'Relayer', text: 'Fais le lien, presse quand ils reçoivent dos au jeu.', mentality: 'equilibre' },
    arch: { boxtobox: { title: 'Box-to-box', text: 'Sois dans les deux surfaces, mais rentre à la perte.', mentality: 'equilibre' },
      organisateur: { title: 'Organisateur', text: 'Demande le ballon, accélère le jeu ; on compense derrière toi.', mentality: 'equilibre' },
      projection: { title: 'Projection', text: 'Arrive lancé dans la surface sur les centres.', mentality: 'offensif' } } },
  AM: { base: { title: 'Créer', text: 'Entre les lignes, dernière passe ou frappe.', mentality: 'offensif' },
    arch: { meneur: { title: 'Meneur', text: 'Touche beaucoup de ballons, cherche la passe qui casse les lignes.', mentality: 'offensif' },
      second: { title: 'Second attaquant', text: 'Attaque la surface derrière l’avant-centre.', mentality: 'offensif' },
      dribbleur: { title: 'Percussion', text: 'Élimine dans l’axe, mais lâche le ballon au bon moment.', mentality: 'offensif' } } },
  W: { base: { title: 'Couloir offensif', text: 'Fixe ton latéral, centre ou repique.', mentality: 'offensif' },
    arch: { debordement: { title: 'Débordement', text: 'Va jusqu’à la ligne et centre en retrait.', mentality: 'offensif' },
      interieur: { title: 'Repiquer', text: 'Rentre sur ton bon pied et frappe.', mentality: 'offensif' },
      travailleur: { title: 'Ailier travailleur', text: 'Presse leur latéral et fais le repli : l’équipe compte sur ton volume.', mentality: 'equilibre' } } },
  ST: { base: { title: 'Pointe', text: 'Fixe les centraux, sois dans la surface.', mentality: 'offensif' },
    arch: { renard: { title: 'Renard', text: 'Vis dans la surface, attaque le premier poteau.', mentality: 'offensif' },
      pivot: { title: 'Pivot', text: 'Protège, remets, gagne les ballons aériens.', mentality: 'equilibre' },
      profondeur: { title: 'Profondeur', text: 'Attaque l’espace dans le dos à chaque récupération.', mentality: 'offensif' } } },
};

// ------------------------------------------------------------------ semaine

/**
 * Match de la semaine (ou null) : championnat, championnat de la catégorie
 * supérieure (convocation), coupe (tant que le club est qualifié), amical.
 */
export function fixtureOf(season, week, callUp = false) {
  const e = calWeek(season, week);
  const me = season.academyId;
  if (e.k === 'league') {
    const L = callUp && season.upper ? season.upper : season.league;
    const g = L.fixtures[e.r - 1].find((f) => f.h === me || f.a === me);
    const oppId = g.h === me ? g.a : g.h;
    return { comp: callUp && season.upper ? 'upper' : 'league', round: e.r, home: g.h === me, oppId, opp: decorate(season, L.teams.find((t) => t.id === oppId), 'l') };
  }
  if (e.k === 'cup') {
    const t = season.cup ? cupTie(season.cup, e.c) : null;
    if (!t) return null;
    const oppId = t.h === me ? t.a : t.h;
    return { comp: 'cup', round: e.c, home: t.h === me, oppId, opp: decorate(season, season.cup.teams.find((x) => x.id === oppId), 'c') };
  }
  if (e.k === 'friendly') {
    const rng = rngOf(season, 'friendly', week);
    const pool = (season.cup?.teams || season.league.teams).filter((x) => x.id !== me && !season.league.teams.some((l) => l.id === x.id));
    const o = rng.pick(pool.length ? pool : season.league.teams.filter((x) => x.id !== me));
    return { comp: 'friendly', round: null, home: rng.chance(0.5), oppId: o.id, opp: decorate(season, o, 'f') };
  }
  return null;
}

/** Adversaire du match de la semaine. */
export const oppOf = (season) => season.cur?.fixture?.opp || (season.cur?.fixture ? season.league.teams.find((t) => t.id === season.cur.fixture.oppId) : null);

/** Séances par type de semaine (les trêves allègent la charge). */
const WEEK_DAYS = { league: DAYS, cup: DAYS, friendly: DAYS, prep: DAYS, mid: DAYS, reprise: ['Mardi', 'Jeudi'], recovery: ['Mardi', 'Jeudi'], end: ['Mardi', 'Jeudi'], break: ['Mercredi'] };
const RECOVERY = { break: 0.15, recovery: 0.3, reprise: 0.2, end: 0.35 };

/** Ouvre la semaine courante (lundi). */
export function startWeek(season, profile) {
  const w = season.week;
  const me = season.me;
  const e = calWeek(season, w);
  // Récupération du week-end (plus complète pendant les trêves).
  const rec = RECOVERY[e.k] ?? 0.45;
  me.fatigue = Math.round(me.fatigue * rec);
  // La confiance s'use : elle se regagne chaque semaine.
  if (w > 1 || season.no > 1) me.trust = me.trust + (50 - me.trust) * (season.calendar ? 0.11 : 0.07);
  for (const m of season.squad) m.fatigue = Math.round(m.fatigue * rec);
  if (season.calendar) squadInjuries(season);
  const advice = coachAdvice(season, profile);
  const dp = season.defaultProgram || { mode: 'coach', skills: [] };
  const program = { mode: dp.mode === 'custom' && dp.skills.length ? 'custom' : 'coach', skills: dp.mode === 'custom' && dp.skills.length ? dp.skills.slice() : advice.skills.slice() };
  me.focus = program.skills[0];
  // Convocation en catégorie supérieure : selon le niveau, l'avis de son coach et ses besoins au poste.
  const callUp = season.calendar ? decideCallUp(season, e) : false;
  const fx = season.calendar ? fixtureOf(season, w, callUp) : fixtureOf(season, w);
  const rehab = me.injured > 0 && season.calendar ? true : false;
  const days = rehab ? ['Mardi', 'Jeudi'] : (WEEK_DAYS[e.k] || DAYS);
  const sessions = buildSessions(season.seed, w + 100 * ((season.no || 1) - 1), season.family, program, days);
  if (rehab) for (const x of sessions) { x.rehab = true; x.intensity = 'recup'; x.title = 'Soins et réathlétisation'; }
  else if (['recovery', 'break', 'reprise'].includes(e.k)) for (const x of sessions) x.intensity = 'recup';
  // Invitation à s'entraîner avec la catégorie supérieure (ou les pros).
  const guest = !rehab && season.calendar ? guestSession(season, sessions) : null;
  season.cur = {
    week: w,
    kind: e.k,
    step: 'plan',
    advice,
    fixture: fx ? { comp: fx.comp, round: fx.round, home: fx.home, oppId: fx.oppId, opp: fx.opp } : null,
    callUp: callUp || false,
    rehab,
    guest,
    program,
    sessions,
    progress: [],
    event: pickEvent(season, profile),
    selection: null,
    match: null,
    alt: null,
    notes: [],
    xpWeek: 0,
    trust0: me.trust,
    ovr0: me.ovr,
  };
  if (callUp) {
    me.stats.callUps = (me.stats.callUps || 0) + 1;
    const up = nextCat(season.cat);
    season.cur.notes.push({ type: 'good', text: `Convoqué avec les ${CAT[up].label} ce week-end.` });
    milestone(season, 'first_callup', `${CAT[up].label}, ${fx.opp.name}`, { stop: true });
    if (up === 'reserve') milestone(season, 'first_reserve_training', 'avant la convocation');
    if (up === 'pro') milestone(season, 'first_pro_training', 'avant la convocation');
  }
  if (rehab && me.injury) season.cur.notes.push({ type: 'bad', text: `${me.injury.label} : encore ${me.injured} semaine${me.injured > 1 ? 's' : ''} d’indisponibilité.` });
  return season;
}

/** Blessures et retours des coéquipiers (sans gravité pour la plupart). */
function squadInjuries(season) {
  const rng = rngOf(season, 'sqinj', season.week);
  for (const m of season.squad) {
    if (m.inj > 0) { m.inj--; continue; }
    if (rng.chance(0.012 + Math.max(0, m.fatigue - 60) / 900)) m.inj = rng.weighted([1, 2, 3, 5], (x) => ({ 1: 5, 2: 3, 3: 1.5, 5: 0.6 })[x]);
  }
}

/** Niveau de référence d'une catégorie pour la saison (club du joueur). */
const levelOf = (season, cat) => season.levels?.[cat] ?? null;

function decideCallUp(season, e) {
  if (e.k !== 'league' || !season.upper || !season.upperSquad?.length || season.me.injured) return false;
  const up = nextCat(season.cat);
  const lvl = levelOf(season, up);
  if (lvl == null) return false;
  const last = season.history.at(-1);
  if (last?.callUp && !season.cur?.callUp && season.week === last.week + 1 && (last.match?.rating ?? 6) < 6) return false;
  const me = season.me, rep = season.rep || { upper: 35 };
  // Besoins : joueurs disponibles au poste en catégorie supérieure.
  const avail = season.upperSquad.filter((m) => m.pos === season.position && !(m.inj > 0)).length;
  const slots = 1;
  const need = avail <= slots ? 1.4 : avail === slots + 1 ? 0.4 : 0;
  const x = me.ovr + (rep.upper - 35) * 0.06 + me.form * 0.4 + need - (lvl - 3);
  const p = clamp(0.32 / (1 + Math.exp(-x / 1.3)), 0, 0.32);
  return rngOf(season, 'callup', season.week).chance(p);
}

function guestSession(season, sessions) {
  const up = nextCat(season.cat);
  if (!up) return null;
  const lvl = levelOf(season, up);
  const rep = season.rep || { upper: 35 };
  const pro = up !== 'pro' && levelOf(season, 'pro') != null && season.me.ovr >= levelOf(season, 'pro') - 6 && (season.cat === 'reserve' || season.cat === 'U19');
  const target = pro ? 'pro' : up;
  const p = (season.upperSession === season.week ? 1 : 0) || clamp(0.04 + (season.me.ovr - ((target === 'pro' ? levelOf(season, 'pro') : lvl) - 5)) * 0.025 + (rep.upper - 40) * 0.002, 0, 0.16);
  if (!rngOf(season, 'guest', season.week).chance(p)) return null;
  const s = sessions[sessions.length - 1];
  s.kind = 'opposition'; s.guest = target;
  s.title = target === 'pro' ? 'Séance avec les professionnels' : `Séance avec les ${CAT[target].label}`;
  return target;
}

/** Choix de l'axe de progression de la semaine. */
export function setFocus(season, axisId) {
  return setProgram(season, { mode: 'custom', skills: [axisId] });
}

/**
 * Programme de la semaine : « coach » (recommandé) ou « custom » (1 à 3
 * habilités choisies). saveDefault enregistre le choix comme programme par
 * défaut (utilisé par la semaine express et les semaines suivantes).
 */
export function setProgram(season, { mode = 'custom', skills = [], saveDefault = false, intensity = null } = {}) {
  const cur = season.cur;
  const fam = season.family;
  const list = mode === 'coach' ? cur.advice.skills.slice() : cleanSkills(skills, fam);
  if (!list.length) throw new Error('Programme vide');
  if (cur.step === 'plan' || cur.step === 'training') {
    cur.program = { mode, skills: list };
    season.me.focus = list[0];
    // Les séances non faites suivent le nouveau programme.
    const fresh = buildSessions(season.seed, season.week, fam, cur.program, DAYS);
    cur.sessions = cur.sessions.map((s, i) => (s.done ? s : fresh[i]));
  }
  if (saveDefault) season.defaultProgram = { mode, skills: mode === 'custom' ? list : [], intensity: intensity || season.defaultProgram?.intensity || 'auto' };
  return season;
}

/** Lundi validé : on passe aux séances. */
export function confirmPlan(season) {
  if (season.cur.step !== 'plan') return season;
  season.cur.step = 'training';
  const P = season.cur.program;
  season.cur.followsCoach = P.mode === 'coach' || P.skills.some((k) => season.cur.advice.skills.includes(k));
  return season;
}

/** Intensité conseillée selon la fatigue. */
export function suggestedIntensity(fatigue) { return fatigue >= 58 ? 'recup' : fatigue <= 25 ? 'intense' : 'normale'; }

export const nextSessionIndex = (season) => season.cur.sessions.findIndex((s) => !s.done);

/** Note simulée d'une séance (instinct et attributs ; sans interface). */
export function simulatedScore(season, idx) {
  const rng = rngOf(season, 'sim', season.week, idx);
  const me = season.me;
  const fatiguePen = Math.max(0, me.fatigue - 50) / 120;
  return clamp(0.53 + (me.ovr - 60) / 45 + me.form * 0.025 - fatiguePen + rng.gauss(0, 0.13), 0.1, 0.95);
}

/**
 * Applique le résultat d'une séance.
 * score ∈ [0, 1] : note de l'atelier joué, ou simulée si `played` est faux.
 */
export function completeSession(season, idx, { score = null, played = false, intensity = null } = {}) {
  const s = season.cur.sessions[idx];
  if (!s || s.done) return season;
  if (intensity) s.intensity = intensity;
  const I = INTENSITIES[s.intensity];
  const me = season.me;
  const sc = score == null ? simulatedScore(season, idx) : clamp(score, 0, 1);
  const rng = rngOf(season, 'xp', season.week, idx);
  const ac = clubOf(season);
  // Gain : qualité de la séance × intensité × fatigue × encadrement × hasard ;
  // l'âge, le talent et la marge sont appliqués par la jauge (progression.js).
  const fat = me.fatigue > 70 ? 0.6 : me.fatigue > 55 ? 0.82 : 1;
  const engaged = played ? 1.12 : 1; // jouer la séance soi-même : un peu plus d'apprentissage
  // Soins : on entretient, on progresse peu. Invité plus haut : plus exigeant, plus formateur.
  const special = s.rehab ? 0.3 : s.guest ? 1.25 : 1;
  const mult = sessionMultiplier(sc) * I.xp * fat * engaged * special * (0.86 + 0.04 * (ac.training ?? 3)) * rng.float(0.85, 1.15);
  const raw = sessionRawXp(s, season.cur.program, season.family, XP_SESSION);
  const got = award(season, `${kp(season)}w${season.week}:s${idx}`, raw, mult, `${s.day} · ${s.title}`, 'training');
  const gain = got ? got.total : 0;
  me.fatigue = clamp(me.fatigue + (s.rehab ? -6 : I.fatigue + (s.kind === 'opposition' ? 3 : 0)), 0, 100);
  const trustD = s.rehab ? 0 : (sc - 0.52) * (s.kind === 'opposition' ? 6 : 4) + I.trust;
  me.trust = clamp(me.trust + trustD, 0, 100);
  if (s.guest && season.rep) {
    const d = round1((sc - 0.5) * 14);
    season.rep.upper = clamp(season.rep.upper + d, 0, 100);
    milestone(season, s.guest === 'pro' ? 'first_pro_training' : s.guest === 'reserve' ? 'first_reserve_training' : 'first_callup', s.guest === 'pro' ? 'séance du groupe professionnel' : s.guest === 'reserve' ? 'séance de la réserve' : `séance des ${CAT[s.guest].label}`);
    season.cur.notes.push({ type: d >= 0 ? 'good' : 'bad', text: d >= 0 ? `${s.title} : le staff a apprécié votre séance.` : `${s.title} : le rythme était élevé, vous avez souffert.` });
  }
  me.stats.trainings++; me.stats.trainingScores.push(round1(sc * 100) / 100);
  // Pépin : intensité élevée sur un organisme fatigué.
  let knock = false;
  if (!s.rehab && s.intensity === 'intense' && me.fatigue > 72 && rng.chance((me.fatigue - 72) / 60)) {
    me.injured = Math.max(me.injured || 0, 1); knock = true;
    season.cur.notes.push({ type: 'bad', text: 'Douleur à la cuisse après la séance : le staff médical vous arrête pour le week-end.' });
  }
  Object.assign(s, { done: true, score: Math.round(sc * 100), played, gain: Math.round(gain), trustD: round1(trustD), knock });
  // Les concurrents s'entraînent aussi.
  trainSquad(season, idx);
  if (nextSessionIndex(season) < 0) season.cur.step = season.cur.event ? 'event' : 'selection';
  if (season.cur.step === 'selection') computeSelection(season);
  return season;
}

/**
 * Semaine express : séances restantes simulées avec le programme par défaut
 * (ou celui du coach), à une intensité adaptée à la fatigue et aux pépins
 * (récupération imposée si nécessaire).
 */
export function simulateTraining(season) {
  const pref = season.defaultProgram?.intensity || 'auto';
  let i;
  while ((i = nextSessionIndex(season)) >= 0) completeSession(season, i, { intensity: expressIntensity(season.me, i, pref) });
  return season;
}

// ------------------------------------------------------------------ expérience

/** Échelle des points bruts (calibrée sur des carrières simulées, voir tools/progress-v12.mjs). */
export const XP_SESSION = 17;
/** Points bruts d'un match complet (90′) d'implication moyenne pour le poste. */
export const XP_MATCH = 80;
/**
 * Volume brut moyen du relevé d'actions par poste sur 90′ (mesuré) : le total
 * d'un match est ramené à XP_MATCH × temps joué, modulé de −25 % à +30 % selon
 * l'implication réelle. Un gardien ou un défenseur peu sollicité n'est donc pas
 * pénalisé par rapport à un milieu qui touche beaucoup de ballons ; les actions
 * réalisées décident des habilités qui progressent.
 */
export const MATCH_RAW_NORM = { GK: 51, CB: 96, FB: 115, DM: 93, CM: 74, AM: 56, W: 51, ST: 45 };

/** Points bruts d'un match, normalisés par poste et par temps joué. */
export function matchXp(season, summary) {
  const f = clamp((summary.minutes || 0) / 90, 0, 1);
  const raw = summary.xpRaw || spread(season, season.cur.program.skills, 1);
  const tot = Object.values(raw).reduce((a, b) => a + b, 0);
  if (!(tot > 0) || f <= 0) return {};
  const E = (MATCH_RAW_NORM[season.family] || 70) * f;
  const target = XP_MATCH * f * (summary.xpRaw ? clamp(tot / E, 0.75, 1.3) : 1);
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, (v / tot) * target]));
}

/** Habilités associées aux anciens « axes » (événements, alternatives). */
const AXIS_SKILLS = {
  lecture: ['anticipation', 'vision'], placement: ['positioning', 'concentration'],
  mental: ['concentration', 'composure'], physique: ['stamina', 'strength'],
};

/** Répartit des points bruts sur une liste d'habilités du poste. */
function spread(season, keys, total) {
  const ok = keys.filter((k) => skillsFor(season.family).includes(k));
  const list = ok.length ? ok : season.cur.program.skills;
  return Object.fromEntries(list.map((k) => [k, total / list.length]));
}

/**
 * Crédite une source d'expérience (clé unique : jamais deux fois) et met à
 * jour les attributs moteur et le niveau général.
 */
function award(season, key, raw, mult, label, kind) {
  const me = season.me;
  const got = grantXp(me.store, raw, { key, mult, age: season.pp?.age ?? 16, profile: season.pp });
  if (!got) return null;
  me.attrs = engineAttrs(me.store.skills, me.traits);
  me.ovr = overall(me.attrs, season.family);
  if (season.cur) {
    season.cur.xpWeek += got.total;
    season.cur.progress.push({ key, label, kind, mult: got.mult, total: got.total, detail: got.detail.slice(0, 8), ups: got.ups });
    for (const u of got.ups) season.cur.notes.push({ type: 'good', text: `Progrès : ${SKILLS[u.k].label} passe à ${u.to}.` });
  }
  return got;
}

function trainSquad(season, idx) {
  const rng = rngOf(season, 'squadtrain', season.week, idx);
  const n = Math.max(1, season.cur?.sessions?.length || 3);
  for (const m of season.squad) {
    // V1.3 : progression selon l'âge et la marge (sur l'année), répartie sur les séances.
    if (season.calendar && m.by != null) { weeklyGrowth(m, season.year, (season.calendar.length - 4) * n, rng); m.gy = season.year; }
    else m.ovr = round1(m.ovr + rng.gauss(0.07, 0.12));
    m.fatigue = clamp(m.fatigue + rng.float(2, 7), 0, 100);
    m.form = clamp(m.form * 0.9 + rng.gauss(0, 0.35), -3, 3);
  }
}

// ------------------------------------------------------------------ événements

/**
 * Événements sportifs : conditionnés par la situation du joueur, avec des
 * choix aux conséquences sportives (confiance, relations, fatigue, travail).
 */
export const EVENTS = [
  {
    id: 'extra', title: 'Séance supplémentaire',
    text: () => 'Le préparateur propose une séance spécifique mercredi soir, après l’entraînement collectif.',
    when: (s) => s.me.fatigue < 70,
    choices: [
      { id: 'yes', label: 'Y aller', effect: { xpFocus: 0.3, fatigue: 9, trust: 1 }, result: 'Une heure de répétitions de plus. Les jambes piquent, le geste s’affine.' },
      { id: 'no', label: 'Récupérer', effect: { fatigue: -6 }, result: 'Vous gardez de la fraîcheur pour la fin de semaine.' },
    ],
  },
  {
    id: 'rivalTalk', title: 'Le concurrent',
    text: (s, ctx) => `${ctx.rival} vient vous voir après la séance : « Tu veux qu’on travaille ensemble les sorties de balle ? »`,
    when: (s, ctx) => !!ctx.rival,
    choices: [
      { id: 'work', label: 'Travailler avec lui', effect: { rival: 10, xpAxis: ['lecture', 'placement'], xp: 0.18, fatigue: 4 }, result: 'Vous vous poussez mutuellement. La concurrence reste, la méfiance baisse.' },
      { id: 'alone', label: 'Garder vos distances', effect: { rival: -6, xpFocus: 0.1 }, result: 'Vous travaillez seul. Chacun pour sa place.' },
    ],
  },
  {
    id: 'captain', title: 'Le capitaine',
    text: (s, ctx) => `${ctx.captain}, le capitaine, vous demande de rester pour travailler les automatismes avec la ligne.`,
    when: () => true,
    choices: [
      { id: 'stay', label: 'Rester', effect: { captain: 10, xpAxis: ['lecture', 'placement'], xp: 0.15, fatigue: 5 }, result: 'Les automatismes viennent. Le vestiaire le remarque.' },
      { id: 'decline', label: 'Décliner poliment', effect: { captain: -4, fatigue: -3 }, result: 'Il n’insiste pas.' },
    ],
  },
  {
    id: 'video', title: 'Montage vidéo',
    text: () => 'Le staff vidéo vous a préparé un montage de vos dernières actions, bonnes et mauvaises.',
    when: () => true,
    choices: [
      { id: 'watch', label: 'Le regarder avec l’analyste', effect: { trust: 2, xpAxis: ['lecture', 'placement'], xp: 0.2 }, result: 'Trois erreurs de placement reviennent souvent. Vous savez quoi corriger.' },
      { id: 'skip', label: 'Le regarder plus tard', effect: { trust: -1 }, result: 'Le montage attendra.' },
    ],
  },
  {
    id: 'benched', title: 'Sur le banc',
    text: () => 'Vous n’avez pas été titulaire le week-end dernier. Le coach passe près de vous dans le couloir.',
    when: (s, ctx) => ctx.lastStatus && ctx.lastStatus !== 'titulaire',
    choices: [
      { id: 'ask', label: 'Demander ce qu’il attend', effect: { trust: 3 }, result: (s) => `« ${s.cur.advice.consigne} Montre-le-moi à l’entraînement. »` },
      { id: 'silent', label: 'Répondre sur le terrain', effect: { xpFocus: 0.15, trust: 1 }, result: 'Vous mettez de l’intensité dans chaque exercice.' },
      { id: 'sulk', label: 'Montrer votre frustration', effect: { trust: -6, captain: -4 }, result: 'Le coach n’a pas aimé. Le groupe non plus.' },
    ],
  },
  {
    id: 'tired', title: 'Le préparateur s’inquiète',
    text: () => 'Vos données de course baissent. Le préparateur physique propose d’alléger la fin de semaine.',
    when: (s) => s.me.fatigue >= 55,
    choices: [
      { id: 'rest', label: 'Lever le pied', effect: { fatigue: -16, trust: -1 }, result: 'Le coach note que vous êtes à court. Vous serez plus frais samedi.' },
      { id: 'push', label: 'Continuer à fond', effect: { trust: 1, fatigue: 4, risk: 0.18 }, result: 'Vous serrez les dents.' },
    ],
  },
  {
    id: 'noticed', title: 'Remarqué',
    text: () => 'Le directeur du centre a vu votre dernier match et vous félicite devant le groupe.',
    when: (s, ctx) => ctx.lastRating >= 7,
    choices: [
      { id: 'humble', label: 'Rester humble', effect: { captain: 5, trust: 1 }, result: 'Le vestiaire apprécie.' },
      { id: 'ask', label: 'Demander plus de temps de jeu', effect: { trustIf: [7.4, 4, -3] }, result: (s, ok) => (ok ? '« Continue comme ça et tu l’auras. »' : '« Un bon match ne fait pas une saison. »') },
    ],
  },
  {
    id: 'board', title: 'Au tableau',
    text: (s, ctx) => `Le coach vous interroge devant le groupe : comment gêner ${ctx.opp}, qui pratique un ${STYLE_LABEL[ctx.oppStyle]} ?`,
    when: () => true,
    choices: [
      { id: 'balanced', label: 'Presser haut, coupés de leurs relais', effect: { quiz: 'balanced' }, result: '' },
      { id: 'wingplay', label: 'Doubler sur les côtés, gagner la surface', effect: { quiz: 'wingplay' }, result: '' },
      { id: 'lowblock', label: 'Faire circuler vite et attaquer entre les lignes', effect: { quiz: 'lowblock' }, result: '' },
    ],
  },
  {
    id: 'setpiece', title: 'Coups de pied arrêtés',
    text: (s, ctx) => (ctx.gk ? 'Le coach cherche un gardien pour la séance de penalties face aux attaquants.' : 'Le coach cherche un joueur pour travailler les coups de pied arrêtés.'),
    when: () => true,
    choices: [
      { id: 'volunteer', label: 'Se porter volontaire', effect: { setpiece: true }, result: '' },
      { id: 'pass', label: 'Laisser un autre y aller', effect: {}, result: 'Un coéquipier y va.' },
    ],
  },
  {
    id: 'armband', title: 'Le brassard à l’échauffement',
    text: () => 'Le coach vous confie la conduite de l’échauffement d’avant-séance.',
    when: (s) => s.me.trust >= 62,
    choices: [
      { id: 'lead', label: 'Mener le groupe', effect: { captain: 4, trust: 2 }, result: 'Vous donnez le rythme. On vous écoute.' },
      { id: 'decline', label: 'Laisser le capitaine', effect: { captain: 2 }, result: 'Le capitaine apprécie le respect de la hiérarchie.' },
    ],
  },
  // ---------------------------------------------------------------- V1.3 : situations de parcours
  {
    id: 'rivalTakes', title: 'Un concurrent prend votre place', situational: true,
    text: (s, ctx) => `${ctx.aheadName} a été préféré à vous ce week-end, et le coach semble satisfait de lui.`,
    when: (s, ctx) => !!ctx.aheadName && ctx.lostPlace,
    choices: [
      { id: 'respond', label: 'Répondre à l’entraînement', effect: { xpFocus: 0.22, fatigue: 6, trust: 2 }, result: 'Vous mettez chaque séance sous pression. Le coach le voit.' },
      { id: 'talk', label: 'Demander une explication', effect: { trustIf: [6.8, 3, -3] }, result: (s, ok) => (ok ? '« Tu as raison de demander. Tu auras ta chance. »' : '« Les choix se font sur le terrain. Montre-le-moi. »') },
      { id: 'team', label: 'Jouer collectif et attendre', effect: { captain: 6, rival: 4, trust: 1 }, result: 'Le vestiaire apprécie. La place, elle, reste à reprendre.' },
    ],
  },
  {
    id: 'upgradeTalk', title: 'Le coach envisage un surclassement', situational: true, major: true,
    text: (s, ctx) => `Le coach des ${ctx.upperLabel} a parlé de vous au staff : il vous voit terminer la saison avec eux. Rien n’est imposé.`,
    when: (s, ctx) => ctx.canSwitch,
    choices: [
      { id: 'accept', label: `Accepter de monter`, effect: { switchUp: true, trust: 1 }, result: 'Vous rejoindrez le groupe supérieur la semaine prochaine. Il faudra y gagner votre place.' },
      { id: 'wait', label: 'Finir la saison ici', effect: { trust: 3, rep: { upper: -4 } }, result: 'Le coach comprend : vous resterez un cadre de votre catégorie. L’occasion reviendra peut-être.' },
    ],
  },
  {
    id: 'tactic', title: 'Changement tactique', situational: true,
    text: (s, ctx) => `Le coach change d’animation : ${ctx.shift.why} Il attend de vous un rôle différent : « ${ctx.shift.title} ».`,
    when: (s, ctx) => !!ctx.shift,
    choices: [
      { id: 'adapt', label: 'S’adapter au nouveau rôle', effect: { roleShift: true, trust: 3 }, result: 'Vous travaillez les nouveaux repères. Le coach note votre disponibilité.' },
      { id: 'keep', label: 'Défendre votre rôle habituel', effect: { trust: -4 }, result: 'Le coach maintient son choix. Vous partez avec un temps de retard.' },
    ],
  },
  {
    id: 'badRun', title: 'Une mauvaise série', situational: true,
    text: () => 'Vos derniers matchs ne sont pas bons et votre statut se fragilise. Le staff vous observe.',
    when: (s, ctx) => ctx.badRun,
    choices: [
      { id: 'video', label: 'Décortiquer vos matchs en vidéo', effect: { xpAxis: ['lecture', 'placement'], xp: 0.22, trust: 2 }, result: 'Les mêmes erreurs reviennent : vous savez par où reprendre.' },
      { id: 'rest', label: 'Souffler deux jours', effect: { fatigue: -14, form: 0.6 }, result: 'Vous coupez un peu. La tête se libère.' },
      { id: 'harder', label: 'Travailler encore plus', effect: { xpFocus: 0.28, fatigue: 9, risk: 0.08 }, result: 'Vous enchaînez les séances supplémentaires.' },
    ],
  },
  {
    id: 'opening', title: 'Une blessure ouvre une porte', situational: true,
    text: (s, ctx) => `${ctx.injuredAhead} est blessé pour plusieurs semaines. Le poste se libère : le coach va faire des choix.`,
    when: (s, ctx) => !!ctx.injuredAhead,
    choices: [
      { id: 'ready', label: 'Se tenir prêt, à fond', effect: { trust: 3, xpFocus: 0.15, fatigue: 5 }, result: 'Vous signalez au coach que vous êtes prêt.' },
      { id: 'calm', label: 'Rester dans sa routine', effect: { fatigue: -5, trust: 1 }, result: 'Pas de précipitation : vous serez frais si l’occasion vient.' },
    ],
  },
  {
    id: 'scout', title: 'Un recruteur vient vous observer', situational: true,
    text: (s, ctx) => `Un recruteur de ${ctx.scoutClub} sera en tribune ce week-end. Il a demandé à vous voir jouer.`,
    when: (s, ctx) => ctx.scoutable,
    choices: [
      { id: 'natural', label: 'Jouer votre jeu', effect: { scout: 'natural' }, result: 'Vous ne changerez rien : il verra le vrai joueur.' },
      { id: 'show', label: 'Chercher à briller', effect: { scout: 'show' }, result: 'Vous voulez vous montrer. Attention à ne pas forcer.' },
    ],
  },
  {
    id: 'statement', title: 'Une performance qui change votre situation', situational: true,
    text: (s, ctx) => `Votre dernier match n’est pas passé inaperçu : le coach des ${ctx.upperLabel} vous invite à son entraînement la semaine prochaine.`,
    when: (s, ctx) => ctx.lastRating >= 7.5 && !!ctx.upperLabel,
    choices: [
      { id: 'go', label: 'Y aller', effect: { upperSession: true, rep: { upper: 4 } }, result: 'Une séance avec le groupe supérieur est programmée.' },
      { id: 'stay', label: 'Rester concentré sur votre groupe', effect: { trust: 2, rep: { upper: -3 } }, result: 'Votre coach apprécie ; l’autre staff, un peu moins.' },
    ],
  },
  {
    id: 'future', title: 'Le club et votre avenir', situational: true, major: true,
    text: (s, ctx) => (ctx.keep ? 'Le directeur du centre vous reçoit : il veut vous conserver et parle déjà de la saison prochaine.' : 'Le directeur du centre est franc : votre place la saison prochaine n’est pas assurée. Rien n’est décidé.'),
    when: (s, ctx) => ctx.lateSeason,
    choices: [
      { id: 'commit', label: 'S’engager pour la suite', effect: { rep: { director: 5, scouts: -4 }, trust: 2, commit: true }, result: 'Le directeur note votre attachement au projet.' },
      { id: 'fight', label: 'Tout donner jusqu’au bout', effect: { xpFocus: 0.2, fatigue: 5, rep: { director: 3 } }, result: 'Il reste des matchs pour faire changer les avis.' },
      { id: 'look', label: 'Écouter d’autres clubs', effect: { rep: { scouts: 8, director: -4 }, wantsOut: true }, result: 'Des contacts sont pris : à l’intersaison, vous pourrez étudier d’autres propositions.' },
    ],
  },
];

/** Changements d'animation possibles, par famille de poste (rôle demandé, habilités à travailler). */
const ROLE_SHIFTS = {
  GK: { why: 'la ligne défensive va jouer plus haut.', title: 'Gardien libéro', consigne: 'Couvre la profondeur derrière ta défense et relance au sol.', mentality: 'equilibre', skills: ['gkRushing', 'kicking', 'anticipation'] },
  CB: { why: 'l’équipe défendra plus haut et relancera court.', title: 'Défenseur relanceur', consigne: 'Ligne haute : anticipe les ballons dans le dos et relance proprement.', mentality: 'equilibre', skills: ['anticipation', 'shortPassing', 'pace'] },
  FB: { why: 'l’équipe jouera à trois derrière en possession.', title: 'Latéral intérieur', consigne: 'En possession, rentre dans l’axe à côté du milieu défensif.', mentality: 'equilibre', skills: ['shortPassing', 'positioning', 'vision'] },
  DM: { why: 'l’équipe pressera beaucoup plus haut.', title: 'Milieu de pressing', consigne: 'Sors sur leur relayeur, coupe les passes vers l’avant.', mentality: 'equilibre', skills: ['tackling', 'interceptions', 'stamina'] },
  CM: { why: 'le coach veut plus de présence dans la surface.', title: 'Relayeur offensif', consigne: 'Projette-toi dans la surface à chaque centre.', mentality: 'offensif', skills: ['finishing', 'stamina', 'anticipation'] },
  AM: { why: 'l’équipe défendra en bloc et contrera.', title: 'Meneur de transition', consigne: 'À la récupération, sois la première passe vers l’avant.', mentality: 'equilibre', skills: ['vision', 'firstTouch', 'pace'] },
  W: { why: 'l’équipe défendra à cinq sans ballon.', title: 'Ailier travailleur', consigne: 'Replie-toi au niveau du latéral, puis lance la contre-attaque.', mentality: 'equilibre', skills: ['stamina', 'marking', 'pace'] },
  ST: { why: 'le coach veut un point d’appui devant.', title: 'Pivot', consigne: 'Dos au but, protège et remets ; attaque la surface ensuite.', mentality: 'equilibre', skills: ['strength', 'firstTouch', 'heading'] },
};

function eventCtx(season, profile) {
  const last = season.history[season.history.length - 1];
  const prev = season.history[season.history.length - 2];
  const rival = season.squad.find((m) => m.tag === 'rival');
  const cap = season.squad.find((m) => m.tag === 'capitaine');
  const fx = season.cur ? season.cur.fixture : (season.calendar ? fixtureOf(season, season.week) : fixtureOf(season, season.week));
  const opp = fx ? (fx.opp || season.league.teams.find((t) => t.id === (fx.oppId || fx.opp?.id))) : null;
  const ctx = {
    rival: rival?.name, captain: cap?.name, gk: profile.position === 'GK',
    lastStatus: last?.selection?.status, lastRating: last?.match?.played ? last.match.rating ?? 0 : 0,
    opp: opp?.name, oppStyle: opp?.style || 'balanced', hasMatch: !!fx,
  };
  if (!season.calendar) return ctx;
  // V1.3 : situations du parcours.
  const me = season.me, up = nextCat(season.cat);
  const len = seasonLength(season);
  const mates = season.squad.filter((m) => m.pos === season.position);
  ctx.upperLabel = up && season.upperSquad?.length ? CAT[up].label : null;
  ctx.lostPlace = prev?.selection?.status === 'titulaire' && last?.selection && last.selection.status !== 'titulaire' && last.selection.status !== 'blesse';
  ctx.aheadName = ctx.lostPlace ? mates.filter((m) => !(m.inj > 0)).sort((a, b) => b.ovr - a.ovr)[0]?.name : null;
  const rated = season.history.slice(-3).map((h) => h.match).filter((m) => m?.played);
  ctx.badRun = rated.length >= 3 && rated.reduce((a, m) => a + m.rating, 0) / rated.length < 6.05;
  const hurt = mates.filter((m) => m.inj >= 2 && m.ovr >= me.ovr - 1).sort((a, b) => b.ovr - a.ovr)[0];
  ctx.injuredAhead = hurt?.name || null;
  ctx.scoutable = (season.rep?.scouts ?? 0) >= 36 && !!fx && fx.comp !== 'friendly';
  ctx.scoutClub = pickScoutClub(season);
  ctx.canSwitch = !!ctx.upperLabel && CAT[season.cat].ageMax != null && season.week >= 6 && season.week <= len - 6 && !season.switched
    && me.ovr >= (levelOf(season, up) ?? 99) - 1 && me.form >= 0.3 && (season.rep?.upper ?? 0) >= 50;
  const shift = ROLE_SHIFTS[season.family];
  ctx.shift = season.week >= 4 && !season.roleShift && (season.no > 1 || season.week >= 10) ? shift : null;
  ctx.lateSeason = season.week >= len - 7 && season.week <= len - 2;
  if (ctx.lateSeason) {
    const cat = season.cat;
    const lv = levelOf(season, cat) ?? me.ovr;
    ctx.keep = me.ovr >= lv - 2 && (season.rep?.director ?? 50) >= 45;
  }
  return ctx;
}

function pickScoutClub(season) {
  const names = ['Arlempont FC', 'Stade de Belcastel', 'Olympique d’Ormesson', 'Vireloup Athletic', ...ACADEMIES.filter((a) => a.id !== season.academyId).map((a) => a.name)];
  return rngOf(season, 'scoutclub', season.week).pick(names);
}

function pickEvent(season, profile) {
  const rng = rngOf(season, 'event', season.week);
  if ((season.week > 1 || season.no > 1) && !rng.chance(0.8)) return null;
  // Jamais deux fois le même événement dans une saison ; les situations du parcours passent en priorité.
  const seen = new Set(season.history.map((h) => h.event?.id).filter(Boolean));
  const tmp = { ...season, cur: season.calendar ? null : { fixture: fixtureOf(season, season.week) } };
  const ctx = eventCtx(tmp, profile);
  const pool = EVENTS.filter((e) => !seen.has(e.id) && e.when(season, ctx) && (ctx.hasMatch || !['board', 'benched', 'scout', 'noticed'].includes(e.id)));
  if (!pool.length) return null;
  const e = season.calendar ? rng.weighted(pool, (x) => (x.situational ? 3.2 : 1)) : rng.pick(pool);
  return { id: e.id, title: e.title, text: e.text(season, ctx), choices: e.choices.map((c) => ({ id: c.id, label: c.label })), choice: null, result: null, major: !!e.major };
}

/** Résout l'événement de la semaine. */
export function resolveEvent(season, profile, choiceId) {
  const ev = season.cur.event;
  if (!ev || ev.choice) return season;
  const def = EVENTS.find((e) => e.id === ev.id);
  const ch = def.choices.find((c) => c.id === choiceId) || def.choices[0];
  const me = season.me, ef = ch.effect;
  const rng = rngOf(season, 'eventres', season.week);
  let ok = null, result = typeof ch.result === 'function' ? null : ch.result;
  if (ef.trust) me.trust = clamp(me.trust + ef.trust, 0, 100);
  if (ef.fatigue) me.fatigue = clamp(me.fatigue + ef.fatigue, 0, 100);
  if (ef.captain) me.rel.captain = clamp(me.rel.captain + ef.captain, 0, 100);
  if (ef.rival) me.rel.rival = clamp(me.rel.rival + ef.rival, 0, 100);
  const evRaw = {};
  const addRaw = (r) => { for (const [k, v] of Object.entries(r)) evRaw[k] = (evRaw[k] || 0) + v; };
  if (ef.xpFocus) addRaw(spread(season, season.cur.program.skills, ef.xpFocus * XP_SESSION * 2.2));
  if (ef.xpAxis) addRaw(spread(season, ef.xpAxis.flatMap((a) => AXIS_SKILLS[a] || []), ef.xp * XP_SESSION * 2.2));
  if (ef.risk && rng.chance(ef.risk + Math.max(0, me.fatigue - 70) / 100)) {
    me.injured = 1; result = 'Vous serrez les dents… jusqu’à la contracture. Forfait ce week-end.';
  }
  if (ef.trustIf) {
    const last = season.history[season.history.length - 1];
    ok = (last?.match?.rating ?? 0) >= ef.trustIf[0];
    me.trust = clamp(me.trust + (ok ? ef.trustIf[1] : ef.trustIf[2]), 0, 100);
  }
  if (ef.form) me.form = clamp(me.form + ef.form, -3, 3);
  if (ef.rep && season.rep) for (const [k, v] of Object.entries(ef.rep)) season.rep[k] = clamp(season.rep[k] + v, 0, 100);
  if (ef.switchUp) season.switchAt = season.week + 1;
  if (ef.roleShift) season.roleShift = { ...ROLE_SHIFTS[season.family], from: season.week, until: season.week + 8 };
  if (ef.scout) season.scoutWatch = { week: season.week, mode: ef.scout };
  if (ef.upperSession) season.upperSession = season.week + 1;
  if (ef.commit) season.committed = true;
  if (ef.wantsOut) season.wantsOut = true;
  if (ef.roleShift) addRaw(spread(season, ROLE_SHIFTS[season.family].skills, 0.2 * XP_SESSION * 2.2));
  if (ef.quiz) {
    const opp = oppOf(season) || season.league.teams.find((t) => t.id !== season.academyId);
    // Réponse adaptée au style adverse (pas de bonne réponse unique).
    const good = { balanced: 'balanced', wingplay: 'wingplay', lowblock: 'lowblock' }[opp.style] === ef.quiz;
    ok = good;
    me.trust = clamp(me.trust + (good ? 4 : -1), 0, 100);
    result = good ? `« Exactement. Contre un ${STYLE_LABEL[opp.style]}, c’est ce qu’on fera. »` : `« Pas tout à fait : ils pratiquent un ${STYLE_LABEL[opp.style]}. Réfléchis à ce que ça implique. »`;
  }
  if (ef.setpiece) {
    const fam = season.family;
    const skill = fam === 'GK' ? (me.attrs.reflexes + me.attrs.diving) / 2 : (me.attrs.technique + me.attrs.crossing + me.attrs.finishing) / 3;
    // Référence : profil type du poste (même échelle que les attributs).
    const base = fam === 'GK' ? PROFILES.GK.reflexes + YOUTH_OFFSET : (PROFILES[fam].technique + PROFILES[fam].crossing + PROFILES[fam].finishing) / 3 + YOUTH_OFFSET;
    ok = skill + rng.gauss(0, 4) >= base;
    me.trust = clamp(me.trust + (ok ? 3 : -1), 0, 100);
    result = ok ? (fam === 'GK' ? 'Vous en arrêtez trois sur huit. Le coach hoche la tête.' : 'Vos ballons arrivent dans la bonne zone. Vous êtes ajouté à la liste des tireurs.') : (fam === 'GK' ? 'Ils marquent presque tout. Il faudra travailler.' : 'Les ballons manquent de précision. Il faudra travailler.');
  }
  if (result == null) result = ch.result(season, ok);
  if (Object.keys(evRaw).length) award(season, `${kp(season)}w${season.week}:event`, evRaw, 1, ev.title, 'event');
  ev.choice = ch.id; ev.result = result;
  season.cur.step = 'selection';
  computeSelection(season);
  return season;
}

// ------------------------------------------------------------------ sélection

function selScore(x, rng) {
  return x.ovr + x.form * 1.4 + (x.trust - 50) * 0.13 - Math.max(0, x.fatigue - 60) * 0.12 + (x.bonus || 0) + rng.gauss(0, 1.1);
}

/** Effectif concerné par la sélection de la semaine (le sien, ou celui de la catégorie supérieure en cas de convocation). */
export const selectionSquad = (season) => (season.cur?.callUp && season.upperSquad?.length ? season.upperSquad : season.squad);

/**
 * Sélection du vendredi : titulaires et remplaçants par le coach, selon le
 * niveau, la forme, la confiance et la fraîcheur. Expliquée au joueur.
 */
export function computeSelection(season) {
  const cur = season.cur;
  if (cur.selection) return cur.selection;
  if (season.calendar && !cur.fixture) {
    // Pas de match ce week-end (trêve, préparation, élimination en coupe…).
    const e = calWeek(season);
    const why = e.k === 'cup' ? `Le club est éliminé de la ${season.cup?.name || 'coupe'} : pas de match ce week-end.` : `${KIND_LABEL[e.k]} : pas de match officiel ce week-end.`;
    cur.selection = { status: me0(season).injured ? 'blesse' : 'repos', xi: {}, bench: [], competitors: [], reasons: [why], subOn: false, subChance: 0, rank: 0, slots: 0 };
    cur.step = 'match';
    return cur.selection;
  }
  const rng = rngOf(season, 'sel', season.week);
  const me = season.me, myPos = season.position;
  const formation = getFormation(season.formation);
  const squad = selectionSquad(season);
  const adapt = season.roleShift && season.week <= season.roleShift.until ? 0.8 : 0;
  const mine = { id: 'me', pos: myPos, ovr: me.ovr, form: me.form, trust: cur.callUp ? 44 + ((season.rep?.upper ?? 35) - 35) * 0.4 : me.trust, fatigue: me.fatigue, injured: me.injured, bonus: adapt };
  const friendly = cur.fixture?.comp === 'friendly';
  const pool = squad.map((m) => ({ ...m, injured: m.inj > 0, trust: 50 + (m.tag === 'rival' ? 4 : 0) + (friendly ? rng.gauss(0, 6) : 0) })).concat([mine]);
  const scored = pool.map((x) => ({ x, s: x.injured ? -99 : selScore(x, rng) }));
  const byPos = {};
  for (const sc of scored) (byPos[sc.x.pos] ||= []).push(sc);
  for (const k of Object.keys(byPos)) byPos[k].sort((a, b) => b.s - a.s);
  // Titulaires : créneau par créneau ; le joueur garde son côté (pied fort).
  const xi = {};
  const taken = new Set();
  const slots = formation.slots.map((s) => s.id);
  const mySlot = season.slot;
  const myRank = byPos[myPos].findIndex((sc) => sc.x.id === 'me');
  const nAtPos = slots.filter((id) => slotPosition(id) === myPos).length;
  const meStarts = !me.injured && myRank < nAtPos;
  if (meStarts) { xi[mySlot] = 'me'; taken.add('me'); }
  for (const id of slots) {
    if (xi[id]) continue;
    const cand = (byPos[slotPosition(id)] || []).find((sc) => !taken.has(sc.x.id) && sc.x.id !== 'me' && sc.s > -50)
      || scored.filter((sc) => !taken.has(sc.x.id) && sc.x.id !== 'me' && sc.x.pos !== 'GK' && sc.s > -50).sort((a, b) => b.s - a.s)[0]
      || scored.find((sc) => !taken.has(sc.x.id) && sc.x.id !== 'me');
    xi[id] = cand.x.id; taken.add(cand.x.id);
  }
  // Remplaçants : les meilleurs restants, un par poste d'abord (7 places).
  const bench = [];
  const rest = scored.filter((sc) => !taken.has(sc.x.id) && sc.s > -50);
  const posOrder = [...new Set(['GK', myPos, 'CB', 'CM', 'DM', 'ST', 'LB', 'RB', 'LW', 'RW', 'AM'])];
  for (const p of posOrder) {
    if (bench.length >= 7) break;
    const c = (byPos[p] || []).find((sc) => !taken.has(sc.x.id) && sc.s > -50 && !bench.includes(sc.x.id));
    if (c) bench.push(c.x.id);
  }
  // Places restantes (rare) : les meilleurs, sans dépasser deux par poste.
  rest.sort((a, b) => b.s - a.s);
  for (const sc of rest) {
    if (bench.length >= 7) break;
    if (bench.includes(sc.x.id) || sc.x.pos === 'GK' || bench.filter((id) => pool.find((q) => q.id === id).pos === sc.x.pos).length >= 2) continue;
    bench.push(sc.x.id);
  }
  // Match amical : tout le groupe joue (rotation à la mi-temps).
  if (friendly && !me.injured && !meStarts && !bench.includes('me')) bench.splice(Math.max(0, bench.length - 1), 1, 'me');
  const status = me.injured ? 'blesse' : meStarts ? 'titulaire' : bench.includes('me') ? 'remplacant' : 'non_retenu';
  const competitors = byPos[myPos].filter((sc) => sc.x.id !== 'me').map((sc) => {
    const m = squad.find((q) => q.id === sc.x.id);
    return { id: m.id, name: m.name, ovr: Math.round(m.ovr), form: round1(m.form), fatigue: Math.round(m.fatigue), starts: Object.values(xi).includes(m.id), bench: bench.includes(m.id) };
  });
  const ahead = byPos[myPos].slice(0, Math.max(0, myRank)).filter((sc) => sc.x.id !== 'me').map((sc) => squad.find((q) => q.id === sc.x.id));
  const reasons = [];
  if (me.injured) reasons.push('Le staff médical vous arrête : pas de risque inutile.');
  else {
    if (me.fatigue > 60) reasons.push('Votre fatigue a pesé : le coach veut des joueurs frais.');
    if (me.form >= 1) reasons.push('Votre forme du moment plaide pour vous.');
    if (me.form <= -1) reasons.push('Votre forme est en baisse.');
    if (me.trust >= 65) reasons.push('Le coach vous fait confiance.');
    if (me.trust <= 40) reasons.push('Le coach attend encore de vous voir répondre à ses consignes.');
    if (!meStarts && ahead.length) reasons.push(`Devant vous ce week-end : ${ahead.map((m) => `${m.name} (niveau ${Math.round(m.ovr)}${m.form >= 1 ? ', en forme' : ''})`).join(', ')}.`);
    if (meStarts) {
      const behind = byPos[myPos].filter((sc, i) => i >= nAtPos && sc.x.id !== 'me').map((sc) => sc.x.name).slice(0, 2);
      reasons.push(behind.length ? `Vous êtes passé devant ${behind.join(' et ')}.` : 'Le poste est à vous ce week-end.');
    }
  }
  if (cur.callUp) reasons.unshift(`Convocation avec les ${CAT[nextCat(season.cat)].label} : le groupe est plus fort, chaque minute se gagne.`);
  if (friendly) reasons.unshift('Match amical : le coach fait tourner tout le groupe.');
  if (adapt && !me.injured) reasons.push('Le coach apprécie votre adaptation au nouveau rôle.');
  const subChance = status === 'remplacant' ? (friendly ? 1 : clamp(0.38 + (me.trust - 50) / 90 + (me.form) * 0.04, 0.15, 0.8)) : 0;
  const subOn = status === 'remplacant' && rngOf(season, 'subon', season.week).chance(subChance);
  cur.selection = { status, xi, bench, competitors, reasons, subOn, subChance: Math.round(subChance * 100), rank: myRank + 1, slots: nAtPos };
  cur.step = 'match';
  return cur.selection;
}

export const STATUS_LABEL = { titulaire: 'Titulaire', remplacant: 'Remplaçant', non_retenu: 'Non retenu', blesse: 'Forfait', repos: 'Sans match' };
const me0 = (season) => season.me;

// ------------------------------------------------------------------ match

function clubDef(season, profile, opp) {
  const ac = clubOf(season);
  const formation = getFormation(season.formation);
  const sel = season.cur.selection;
  const squad = selectionSquad(season);
  const overrides = {};
  for (const s of formation.slots) {
    const id = sel.xi[s.id];
    if (id === 'me') continue;
    const m = squad.find((q) => q.id === id);
    overrides[s.id] = { name: m.name, number: m.number, attrs: memberAttrs(m) };
  }
  const lvl = Math.round(teamStrength(season));
  const home = { id: ac.id, name: ac.name, short: ac.short, city: ac.city, colors: { primary: ac.colors[0], secondary: ac.colors[1], text: '#ffffff' }, formation: season.formation, level: lvl, style: 'balanced', instructions: INSTR.balanced, overrides };
  const away = { id: opp.id, name: opp.name, short: opp.short, city: '', colors: { primary: opp.colors[0], secondary: opp.colors[1], text: '#ffffff' }, formation: opp.formation, level: Math.round(opp.strength), style: opp.style, instructions: INSTR[opp.style] };
  return { home, away };
}

/**
 * Configuration du match de la semaine pour le moteur.
 * Titulaire : tout le match. Remplaçant qui entre : le titulaire tient le
 * créneau en première période, puis le joueur entre à la mi-temps
 * (voir game/session.js · enterAtHalftime).
 */
export function weekMatchConfig(season, profile) {
  const sel = season.cur.selection;
  const opp = oppOf(season);
  const { home, away } = clubDef(season, profile, opp);
  const me = season.me;
  const player = { name: fullName(profile), number: profile.number, attrs: { ...me.attrs } };
  // Fatigue : légère baisse d'endurance si le joueur arrive usé.
  if (me.fatigue > 50) player.attrs.stamina = clampAttr(player.attrs.stamina - (me.fatigue - 50) / 5);
  const slot = season.slot;
  let starter = null;
  if (sel.status === 'remplacant') {
    // Le créneau est tenu par le titulaire au poste du joueur.
    const id = season.cur.selection.xi[slot];
    const m = selectionSquad(season).find((q) => q.id === id);
    starter = { name: m.name, number: m.number, attrs: memberAttrs(m) };
  }
  const advice = season.cur.advice;
  return {
    homeClub: home, awayClub: away, slot,
    player: starter || player, sub: starter ? player : null,
    seed: hashSeed(`m:${season.seed}:${season.no > 1 ? `${season.no}:` : ''}${season.week}`) % 100000 + 1,
    halfLength: LEAGUE_HALF,
    mentality: advice.mentality, consigne: `${advice.title} — ${advice.consigne}`,
    home: season.cur.fixture.home, opp,
  };
}

/** Lecture d'une partie terminée (session du moteur) → résumé sérialisable. */
export function summarizeLeagueMatch(session, { simulated = false } = {}) {
  const m = session.match, h = session.human;
  const rep = session.evaluator.report();
  const st = { ...m.stats.player.get(h.id) };
  const before = session.subOn?.statsBefore;
  const d = (k) => (st[k] || 0) - (before ? before[k] || 0 : 0);
  const conceded2 = before ? m.events.log.filter((e) => e.type === 'goal' && e.team !== m.teams[0] && e.t >= 45).length : null;
  const ga = m.score[1];
  return {
    simulated,
    gf: m.score[0], ga,
    rating: rep.rating, minutes: rep.minutes,
    axes: rep.axes,
    goals: d('goals'), assists: d('assists'), saves: d('saves'),
    cleanSheet: (before ? conceded2 === 0 : ga === 0) && rep.minutes >= 40,
    sub: !!before,
    highlights: (rep.highlights || []).slice(0, 6).map((x) => ({ t: Math.round(x.t), text: x.text, delta: x.delta })),
    decisions: session.director.history.length,
    // Expérience : relevé des actions réelles du moteur (identique joué ou simulé).
    xpRaw: session.ledger ? roundRaw(matchRawXp(session.ledger, rep, session.evaluator.family || 'FB')) : null,
    xpCount: session.ledger ? { ...session.ledger.count } : null,
  };
}

function roundRaw(r) { return Object.fromEntries(Object.entries(r).filter(([, v]) => v > 0).map(([k, v]) => [k, Math.round(v * 100) / 100])); }

/** Résultat d'une équipe : modèle de Poisson sur l'écart de niveau. */
function poisson(rng, lambda) {
  const L = Math.exp(-lambda);
  let k = 0, p = 1;
  do { k++; p *= rng.next(); } while (p > L && k < 12);
  return k - 1;
}
function simScore(rng, sH, sA) {
  const lh = clamp(1.35 * Math.exp((sH - sA) / 11) + 0.12, 0.2, 4);
  const la = clamp(1.2 * Math.exp((sA - sH) / 11), 0.2, 4);
  return [poisson(rng, lh), poisson(rng, la)];
}

/**
 * Enregistre le match de la semaine.
 * `summary` : résumé d'une partie jouée ou simulée dans le moteur (le joueur
 * était sur le terrain) ; null si le joueur n'a pas joué (résultat de l'équipe
 * par le modèle de Poisson).
 */
export function recordWeekMatch(season, profile, summary = null) {
  const cur = season.cur;
  if (cur.match) return season;
  const sel = cur.selection;
  const me = season.me;
  const rng = rngOf(season, 'week', season.no > 1 ? `${season.no}:${season.week}` : season.week);
  const fx = season.calendar ? cur.fixture : (cur.fixture || {});
  if (season.calendar && !fx) {
    // Week-end sans match : les autres compétitions avancent quand même.
    cur.match = { week: season.week, comp: null, none: true, status: sel?.status || 'repos', played: false };
    playOtherRounds(season, rng, null);
    cur.step = 'review';
    return season;
  }
  const opp = oppOf(season);
  const squad = selectionSquad(season);
  let gf, ga;
  if (summary) { gf = summary.gf; ga = summary.ga; }
  else {
    const myStr = teamStrength(season);
    const [a, b] = fx.home ? simScore(rng, myStr, opp.strength) : simScore(rng, opp.strength, myStr).reverse();
    gf = a; ga = b;
  }
  const res = { week: season.week, comp: fx.comp || 'league', round: fx.round ?? season.week, oppId: opp.id, oppShort: opp.short, home: fx.home, gf, ga, status: sel.status, played: !!summary, callUp: !!cur.callUp };
  if (summary) {
    Object.assign(res, { rating: summary.rating, minutes: summary.minutes, goals: summary.goals, assists: summary.assists, saves: summary.saves, cleanSheet: summary.cleanSheet, simulated: summary.simulated, quick: !!summary.quick, highlights: summary.highlights, axes: summary.axes, sub: summary.sub });
    const s = me.stats;
    s.apps++; if (sel.status === 'titulaire') s.starts++; else s.subs++;
    s.minutes += summary.minutes; s.goals += summary.goals; s.assists += summary.assists; s.saves += summary.saves;
    const csFam = season.family === 'GK' || season.family === 'CB' || season.family === 'FB' || season.family === 'DM';
    if (summary.cleanSheet && csFam) s.cleanSheets++;
    s.ratings.push(round1(summary.rating));
    if (season.calendar) {
      const bc = (s.byComp[res.comp] ||= { apps: 0, starts: 0, minutes: 0, goals: 0, assists: 0, saves: 0, cs: 0, rsum: 0, n: 0 });
      bc.apps++; if (sel.status === 'titulaire') bc.starts++; bc.minutes += summary.minutes; bc.goals += summary.goals; bc.assists += summary.assists;
      bc.saves += summary.saves; if (summary.cleanSheet && csFam) bc.cs++; bc.rsum = round1(bc.rsum + summary.rating); bc.n++;
      if (summary.axes) { s.axes ||= {}; for (const [k, v] of Object.entries(summary.axes)) { const x = (s.axes[k] ||= [0, 0]); if (typeof v === 'number') { x[0] = round1(x[0] + v); x[1]++; } } }
    }
    me.form = clamp(me.form * 0.5 + (summary.rating - 6.3) * 1.3, -3, 3);
    const trustW = res.comp === 'friendly' ? 0.4 : res.callUp ? 0.5 : 1;
    me.trust = clamp(me.trust + (summary.rating - 6.2) * 4 * (summary.minutes >= 60 ? 1 : 0.6) * trustW, 0, 100);
    me.fatigue = clamp(me.fatigue + summary.minutes * 0.22, 0, 100);
    // Expérience de match : les actions réelles désignent les habilités, la
    // note fixe le multiplicateur (un mauvais match fait progresser, moins).
    // V1.3 : affronter plus fort que soi fait progresser un peu plus.
    const raw = matchXp(season, summary);
    const lvl = season.calendar ? (levelOf(season, cur.callUp ? nextCat(season.cat) : season.cat) ?? teamStrength(season)) : null;
    const lvlF = lvl != null ? clamp(1 + (lvl - me.ovr) * 0.025, 0.9, 1.2) : 1;
    const mult = ratingMultiplier(summary.rating) * lvlF;
    const got = award(season, `${kp(season)}w${season.week}:match`, raw, mult, `Match contre ${opp.name}`, 'match');
    if (got) res.xp = { total: got.total, mult: got.mult, ups: got.ups };
    if (season.calendar) afterPlayed(season, res, summary, rng);
  } else {
    if (sel.status === 'remplacant') me.stats.bench++; else if (sel.status !== 'blesse' || !season.calendar) me.stats.out++;
    me.form = clamp(me.form * 0.7, -3, 3);
  }
  // Coéquipiers : forme, fatigue, notes simulées.
  for (const [slotId, id] of Object.entries(sel.xi)) {
    if (id === 'me') continue;
    const m = squad.find((q) => q.id === id);
    const r = clamp(rng.gauss(6.2 + (m.ovr - 60) * 0.06 + (gf - ga) * 0.15, 0.6), 3.5, 9.5);
    const mins = sel.status === 'remplacant' && summary?.sub && slotId === season.slot ? 45 : 90;
    m.apps++; m.starts++; m.ratings.push(round1(r));
    m.form = clamp(m.form * 0.5 + (r - 6.3) * 1.3, -3, 3);
    m.fatigue = clamp(m.fatigue + mins * 0.22, 0, 100);
  }
  // Buts des coéquipiers : attribués au hasard pondéré (statistiques d'équipe).
  const myGoals = gf - (summary ? summary.goals : 0);
  const scorers = Object.values(sel.xi).filter((id) => id !== 'me').map((id) => squad.find((q) => q.id === id)).filter((m) => m.pos !== 'GK');
  for (let i = 0; i < myGoals; i++) {
    const m = rng.weighted(scorers, (q) => ({ ST: 5, LW: 3, RW: 3, AM: 3, CM: 1.6, DM: 0.6, LB: 0.4, RB: 0.4, CB: 0.6 })[q.pos] || 1);
    if (m) m.goals++;
  }
  cur.match = res;
  if (!season.calendar) {
    // V1.1–V1.2 (saison sans calendrier) : la journée se joue comme avant.
    const results = [];
    for (const f of season.league.fixtures[season.week - 1]) {
      if (f.h === season.academyId || f.a === season.academyId) { results.push({ h: f.h, a: f.a, gh: fx.home ? gf : ga, ga: fx.home ? ga : gf }); continue; }
      const H = season.league.teams.find((t) => t.id === f.h), A = season.league.teams.find((t) => t.id === f.a);
      const [x, y] = simScore(rng, H.strength, A.strength);
      results.push({ h: f.h, a: f.a, gh: x, ga: y });
    }
    season.league.results[season.week - 1] = results;
  } else {
    const mine = { h: fx.home ? season.academyId : opp.id, a: fx.home ? opp.id : season.academyId, gh: fx.home ? gf : ga, ga: fx.home ? ga : gf };
    if (res.comp === 'friendly') season.friendlies.push({ w: season.week, oppId: opp.id, name: opp.name, short: opp.short, home: fx.home, gf, ga });
    playOtherRounds(season, rng, { comp: res.comp, round: res.round, mine });
  }
  cur.step = 'review';
  return season;
}

/** Les compétitions de la semaine se jouent (championnat, catégorie supérieure, coupe). */
function playOtherRounds(season, rng, done) {
  const e = calWeek(season);
  if (e.k === 'league') {
    if (done?.comp === 'league') simulateRound(season.league, e.r, rng, [done.mine]);
    else if (!season.league.results[e.r - 1]) {
      // Le joueur était convoqué plus haut : son équipe joue sans lui.
      const myStr = squadLevel(season.squad, season.levels?.[season.cat] ?? 60);
      const f = season.league.fixtures[e.r - 1].find((x) => x.h === season.academyId || x.a === season.academyId);
      const [x, y] = f.h === season.academyId ? simScoreCal(rng, myStr, season.league.teams.find((t) => t.id === f.a).strength) : simScoreCal(rng, season.league.teams.find((t) => t.id === f.h).strength, myStr);
      simulateRound(season.league, e.r, rng, [{ h: f.h, a: f.a, gh: x, ga: y }]);
    }
    if (season.upper) {
      if (done?.comp === 'upper') simulateRound(season.upper, e.r, rng, [done.mine]);
      else if (!season.upper.results[e.r - 1]) simulateRound(season.upper, e.r, rng);
    }
    // Surclassé en cours de saison : l'ancienne équipe termine son championnat sans le joueur.
    if (season.lower?.league && !season.lower.league.results[e.r - 1]) simulateRound(season.lower.league, e.r, rng);
  }
  if (e.k === 'cup' && season.cup && !season.cup.rounds[e.c - 1]?.played) {
    playCupRound(season.cup, e.c, done?.comp === 'cup' ? { gh: done.mine.gh, ga: done.mine.ga } : null);
    if (season.cup.rounds[e.c - 1]?.played && done?.comp === 'cup' && e.c === 5) milestone(season, 'cup_final', season.cup.won ? 'trophée remporté' : 'finale perdue');
  }
}

const INJURIES = [
  { w: 1, label: 'Contusion', p: 45 }, { w: 2, label: 'Élongation', p: 25 }, { w: 3, label: 'Entorse de la cheville', p: 12 },
  { w: 5, label: 'Lésion musculaire', p: 9 }, { w: 9, label: 'Déchirure musculaire', p: 6 }, { w: 16, label: 'Lésion ligamentaire du genou', p: 3 },
];

/** Après un match joué : réputation, jalons, risque de blessure. */
function afterPlayed(season, res, summary, rng) {
  const me = season.me;
  const watch = season.scoutWatch?.week === season.week ? season.scoutWatch : null;
  const moved = repAfterMatch(season, { ...res, comp: res.comp, callUp: res.callUp });
  if (watch && season.rep) {
    const sig = (summary.rating - 6.45) * (watch.mode === 'show' ? 1.25 : 1);
    season.rep.scouts = clamp(season.rep.scouts + sig * 6, 0, 100);
    season.cur.notes.push({ type: sig >= 0 ? 'good' : 'bad', text: sig >= 0 ? 'Le recruteur a pris beaucoup de notes.' : 'Le recruteur est reparti à la mi-temps.' });
    if (watch.mode === 'show' && summary.rating < 6.3) me.trust = clamp(me.trust - 3, 0, 100);
  }
  for (const m of moved) season.cur.notes.push({ type: m.v > 0 ? 'good' : 'bad', text: `${({ director: 'Le directeur du centre', scouts: 'Les recruteurs', upper: 'Le coach de la catégorie supérieure' })[m.k]} ${m.v > 0 ? 'a apprécié' : 'a été déçu par'} ce match.` });
  if (res.status === 'titulaire' && res.comp !== 'friendly') milestone(season, 'first_start', `contre ${res.oppShort}`);
  if (summary.goals > 0) milestone(season, 'first_goal', `contre ${res.oppShort}`);
  const up = nextCat(season.cat);
  if (res.callUp && up === 'reserve') milestone(season, 'first_reserve_match', `contre ${res.oppShort}, note ${String(round1(summary.rating)).replace('.', ',')}`);
  if ((res.callUp && up === 'pro') || (season.cat === 'pro' && res.comp !== 'friendly')) milestone(season, 'first_pro_match', `contre ${res.oppShort}`);
  if (season.cat === 'reserve' && res.comp !== 'friendly') milestone(season, 'first_reserve_match', `contre ${res.oppShort}`);
  const official = (season.appsBefore || 0) + Object.entries(me.stats.byComp).filter(([k]) => k !== 'friendly').reduce((a, [, v]) => a + v.apps, 0);
  if (official >= 50) milestone(season, 'hundred', `${official} matchs`);
  // Blessure : rare, plus fréquente sur un organisme fatigué.
  const p = (0.012 + Math.max(0, me.fatigue - 55) / 800) * clamp(summary.minutes / 90, 0.3, 1);
  if (rng.chance(p)) {
    const inj = rng.weighted(INJURIES, (x) => x.p);
    me.injured = Math.max(me.injured || 0, inj.w + 1);
    me.injury = { label: inj.label, weeks: inj.w, serious: inj.w >= 3, week: season.week };
    season.injuries.push({ week: season.week, label: inj.label, weeks: inj.w });
    season.cur.notes.push({ type: 'bad', text: `${inj.label} : ${inj.w} semaine${inj.w > 1 ? 's' : ''} d’arrêt.` });
    if (inj.w >= 3) { milestone(season, 'serious_injury', `${inj.label}, ${inj.w} semaines`); season.stop = { why: 'injury', text: `${inj.label} : ${inj.w} semaines d’arrêt.` }; }
  }
}

/** Niveau de l'équipe alignée (moyenne du onze). */
export function teamStrength(season) {
  const sel = season.cur?.selection;
  if (!sel || !Object.keys(sel.xi).length) return squadLevel(season.squad, season.levels?.[season.cat] ?? academyLevel(clubOf(season)));
  const squad = selectionSquad(season);
  const vals = Object.values(sel.xi).map((id) => (id === 'me' ? season.me.ovr : squad.find((q) => q.id === id).ovr));
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

/** Niveau d'un effectif : moyenne des onze meilleurs joueurs disponibles. */
export function squadLevel(list, fallback = 60) {
  const v = (list || []).filter((m) => !(m.inj > 0)).map((m) => m.ovr).sort((a, b) => b - a).slice(0, 11);
  return v.length >= 8 ? v.reduce((a, b) => a + b, 0) / v.length : fallback;
}

// ------------------------------------------------------------------ alternatives

/** Semaine sans match : trois façons de rester utile (et de progresser). */
export const ALTERNATIVES = [
  { id: 'reserve', label: 'Match avec la réserve', text: 'Une heure de jeu avec les U17 B : du rythme et de la confiance.', fatigue: 14, xp: 0.26, trust: 2 },
  { id: 'individual', label: 'Séance individuelle', text: 'Travail spécifique sur votre axe de progression avec un adjoint.', fatigue: 8, xp: 0.3, trust: 1, focus: true },
  { id: 'video', label: 'Analyse vidéo du match', text: 'Vous analysez le match de l’équipe avec le staff : lecture du jeu et placement.', fatigue: -6, xp: 0.18, trust: 2.5, axis: ['lecture', 'placement'] },
  { id: 'rest', label: 'Repos complet', text: 'Deux jours sans ballon : le corps récupère, la tête aussi.', fatigue: -18, xp: 0, trust: 0, form: 0.3 },
];

/** Activités proposées selon le week-end (statut, type de semaine). */
export function alternativesFor(season) {
  const st = season.cur?.selection?.status;
  const k = season.cur?.kind;
  if (st === 'blesse') return ALTERNATIVES.filter((a) => a.id === 'video' || a.id === 'rest');
  if (st === 'repos') {
    if (k === 'break' || k === 'recovery' || k === 'end' || k === 'mid') return ALTERNATIVES.filter((a) => a.id !== 'reserve');
    return ALTERNATIVES.filter((a) => a.id !== 'rest');
  }
  if (st === 'remplacant') return ALTERNATIVES.filter((a) => a.id !== 'reserve' && a.id !== 'rest');
  return ALTERNATIVES.filter((a) => a.id !== 'rest');
}

const RESERVE_SKILLS = { GK: ['reflexes', 'positioning', 'handling', 'kicking'], CB: ['tackling', 'heading', 'positioning', 'marking'], FB: ['stamina', 'crossing', 'marking', 'pace'],
  DM: ['interceptions', 'shortPassing', 'positioning', 'tackling'], CM: ['shortPassing', 'stamina', 'vision', 'firstTouch'], AM: ['vision', 'firstTouch', 'creativity', 'dribbling'],
  W: ['dribbling', 'pace', 'crossing', 'finishing'], ST: ['finishing', 'anticipation', 'strength', 'firstTouch'] };

export function chooseAlternative(season, altId) {
  const cur = season.cur;
  if (cur.alt) return season;
  const a = ALTERNATIVES.find((x) => x.id === altId) || ALTERNATIVES[0];
  const me = season.me;
  const rng = rngOf(season, 'alt', season.week);
  const q = rng.float(0.7, 1.3);
  let rating = null;
  if (a.id === 'reserve') {
    rating = round1(clamp(rng.gauss(6.3 + (me.ovr - 60) * 0.08 + me.form * 0.1, 0.6), 4, 9));
    me.form = clamp(me.form * 0.7 + (rating - 6.3) * 0.6, -3, 3);
  }
  const total = a.xp * XP_SESSION * 2.2 * q;
  const keys = a.focus ? season.cur.program.skills : a.axis ? a.axis.flatMap((x) => AXIS_SKILLS[x] || []) : RESERVE_SKILLS[season.family];
  if (total > 0) award(season, `${kp(season)}w${season.week}:alt`, spread(season, keys, total), rating ? ratingMultiplier(rating) : 1, a.label, 'alt');
  if (a.form) me.form = clamp(me.form + a.form, -3, 3);
  me.fatigue = clamp(me.fatigue + a.fatigue, 0, 100);
  me.trust = clamp(me.trust + a.trust, 0, 100);
  cur.alt = { id: a.id, label: a.label, rating, text: a.id === 'reserve' ? `Note en réserve : ${String(rating).replace('.', ',')}.` : a.text };
  return season;
}

// ------------------------------------------------------------------ bilan

/** Clôt la semaine et ouvre la suivante (ou termine la saison). */
export function closeWeek(season, profile) {
  const cur = season.cur;
  if (season.phase === 'done' || season.phase === 'over' || !cur) return season; // jamais au-delà de la fin de saison
  if (cur.step !== 'review') throw new Error('Semaine non terminée');
  const me = season.me;
  if (season.calendar) { if (me.injured > 0) me.injured--; if (!me.injured) me.injury = null; }
  else if (me.injured) me.injured = 0;
  season.history.push({
    week: cur.week, kind: cur.kind, callUp: cur.callUp || undefined, focus: me.focus, followsCoach: cur.followsCoach, program: cur.program.skills.slice(), programMode: cur.program.mode,
    sessions: cur.sessions.map((s) => ({ kind: s.kind, templateId: s.templateId, intensity: s.intensity, score: s.score, played: s.played, ...(s.guest ? { guest: s.guest } : {}) })),
    event: cur.event ? { id: cur.event.id, title: cur.event.title, choice: cur.event.choice, result: cur.event.result } : null,
    selection: { status: cur.selection.status, rank: cur.selection.rank },
    match: cur.match, alt: cur.alt,
    ovr: me.ovr, trust: Math.round(me.trust), fatigue: Math.round(me.fatigue), form: round1(me.form),
    xp: Math.round(cur.xpWeek), notes: season.calendar ? cur.notes.filter((n) => !/^Progrès/.test(n.text)).slice(-4) : cur.notes,
    // V1.3 : le détail par habilité reste dans la semaine en cours ; l'historique garde l'essentiel (taille des sauvegardes).
    progress: season.calendar ? cur.progress.filter((x) => x.ups?.length).map((x) => ({ kind: x.kind, total: x.total, ups: x.ups })) : cur.progress,
  });
  if (cur.followsCoach) me.trust = clamp(me.trust + 0.8, 0, 100);
  if (!season.calendar) {
    if (season.week >= SEASON_WEEKS) { season.phase = 'done'; season.cur = null; return season; }
    season.week++;
    startWeek(season, profile);
    return season;
  }
  const sc = cur.sessions.filter((x) => x.done && x.score != null).map((x) => x.score / 100);
  repWeekly(season, sc.length ? sc.reduce((a, b) => a + b, 0) / sc.length : null);
  if (me.store.log.length > 90) me.store.log = me.store.log.slice(-60);
  if (cur.kind === 'mid') season.midReview = seasonReview(season, { mid: true });
  // Âge du jour (anniversaire en cours de saison).
  if (season.birth && season.pp) season.pp.age = ageAtDate(season.birth, weekDate(season, Math.min(season.week + 1, seasonLength(season))));
  if (season.week >= seasonLength(season)) {
    season.phase = 'over'; season.cur = null;
    season.stop = { why: 'end', text: 'Fin de saison : bilan et intersaison.' };
    return season;
  }
  season.week++;
  if (season.switchAt === season.week) switchCategory(season);
  startWeek(season, profile);
  return season;
}

function ageAtDate(birth, date) {
  const b = new Date(`${birth}T00:00:00Z`);
  let a = date.getUTCFullYear() - b.getUTCFullYear();
  if (date.getUTCMonth() < b.getUTCMonth() || (date.getUTCMonth() === b.getUTCMonth() && date.getUTCDate() < b.getUTCDate())) a--;
  return a;
}

/** Marque le capitaine et le concurrent direct d'un effectif. */
export function tagSquad(list, myPos, myOvr = 0) {
  for (const m of list) if (m.tag === 'rival' || m.tag === 'capitaine') m.tag = null;
  const rival = list.filter((m) => m.pos === myPos).sort((a, b) => Math.abs(a.ovr - myOvr) - Math.abs(b.ovr - myOvr) || b.ovr - a.ovr)[0];
  if (rival) rival.tag = 'rival';
  const cap = list.filter((m) => m.pos !== myPos && m.pos !== 'GK' && m.tag !== 'rival').sort((a, b) => b.ovr - a.ovr)[0];
  if (cap) cap.tag = 'capitaine';
  return list;
}

/**
 * Surclassement en cours de saison : le joueur rejoint la catégorie
 * supérieure (son effectif, son championnat, sa coupe). L'ancien effectif
 * reste dans la saison et retourne au monde à l'intersaison.
 */
export function switchCategory(season) {
  const up = nextCat(season.cat);
  if (!up || !season.upperSquad?.length || !season.upper) return season;
  season.lower = { cat: season.cat, squad: season.squad, league: season.league, cup: season.cup };
  season.squad = tagSquad(season.upperSquad, season.position, season.me.ovr);
  season.upperSquad = null;
  season.league = season.upper;
  season.upper = null;
  const played = season.cup ? season.cup.rounds.filter((r) => r.played).length : 0;
  const rng = rngOf(season, 'cupup');
  season.cup = createCup(CUP_NAMES[up], cupTeams(season.league.teams, up, rng, season.levels[up]), season.academyId, season.seed + 7);
  for (let i = 1; i <= played; i++) playCupRound(season.cup, i, null);
  season.cats = [...new Set([...(season.cats || [season.cat]), up])];
  season.prevCat = season.cat;
  season.cat = up;
  season.switched = season.week;
  season.switchAt = null;
  season.me.trust = clamp(season.me.trust - 6, 0, 100); // il faut tout reprendre avec un nouveau coach
  milestone(season, 'surclassement', `${CAT[up].label} en cours de saison`);
  if (up === 'reserve') milestone(season, 'first_reserve_training', 'à son arrivée');
  if (up === 'pro') milestone(season, 'first_pro_training', 'à son arrivée');
  return season;
}

/** Semaine entièrement simulée (tests, « gestion rapide » complète). */
export function simulateWeek(season, profile, { simulateMatch = null, alt = 'individual', choose = null } = {}) {
  if (season.phase === 'done' || season.phase === 'over' || !season.cur) return season;
  if (season.cur.step === 'plan') confirmPlan(season);
  if (season.cur.step === 'training') simulateTraining(season);
  if (season.cur.step === 'event') resolveEvent(season, profile, (choose && choose(season.cur.event, season)) || season.cur.event.choices[0].id);
  if (season.cur.step === 'selection') computeSelection(season);
  if (season.cur.step === 'match') {
    const sel = season.cur.selection;
    const plays = sel.status === 'titulaire' || (sel.status === 'remplacant' && sel.subOn);
    if (plays && simulateMatch) recordWeekMatch(season, profile, simulateMatch(season, profile));
    else {
      if (!plays) {
        const opts = season.calendar ? alternativesFor(season) : ALTERNATIVES;
        const pick = opts.find((a) => a.id === alt) || (sel.status === 'blesse' ? ALTERNATIVES.find((a) => a.id === 'video') : opts[0]);
        chooseAlternative(season, (season.cur.kind === 'break' && opts.some((a) => a.id === 'rest')) ? 'rest' : pick.id);
      }
      recordWeekMatch(season, profile, null);
    }
  }
  return closeWeek(season, profile);
}

/** Classement à partir des résultats enregistrés. */
export function standings(season, league = season.league) {
  return leagueTable(league, season.academyId);
}

/** Bilan (huit semaines, mi-saison ou saison complète). */
export function seasonReview(season, { mid = false } = {}) {
  const me = season.me, s = me.stats;
  const table = standings(season);
  const rank = table.findIndex((r) => r.me) + 1;
  const avg = s.ratings.length ? s.ratings.reduce((a, b) => a + b, 0) / s.ratings.length : null;
  const tAvg = s.trainingScores.length ? s.trainingScores.reduce((a, b) => a + b, 0) / s.trainingScores.length : null;
  const delta = me.ovr - me.startOvr;
  const gains = Object.entries(me.store.skills).map(([k, v]) => [k, v - (me.startSkills?.[k] ?? v)]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const played = season.calendar ? season.history.filter((h) => h.match && !h.match.none && h.match.comp !== 'friendly').length : season.history.length;
  const ratio = played ? s.starts / played : 0;
  let verdict;
  if (!season.calendar) {
    if (s.starts >= 6) verdict = 'Vous vous êtes imposé dans le onze. Le staff compte sur vous pour la suite.';
    else if (s.starts >= 3) verdict = 'Vous avez gagné du temps de jeu. La place reste à conquérir chaque semaine.';
    else if (s.apps >= 2) verdict = 'Peu de titularisations, mais vous avez montré des choses en entrant en jeu.';
    else verdict = 'La concurrence a été rude. Le travail de la semaine reste la meilleure réponse.';
  } else if (ratio >= 0.65) verdict = mid ? 'Une première partie de saison pleine : vous êtes un titulaire.' : 'Une saison de titulaire : vous avez tenu votre place dans la durée.';
  else if (ratio >= 0.35) verdict = mid ? 'Vous alternez : la place se joue encore chaque semaine.' : 'Une saison en alternance : vous avez compté, sans vous installer.';
  else if (s.apps >= 4) verdict = mid ? 'Peu de titularisations : la seconde partie de saison doit changer la donne.' : 'Une saison difficile en temps de jeu, sauvée par quelques entrées.';
  else verdict = mid ? 'Une première partie de saison dans l’ombre : la concurrence est rude.' : 'Une saison dans l’ombre : il faudra se relancer.';
  if (delta >= 3) verdict += ' Votre progression est nette.';
  else if (delta <= 0) verdict += ' La progression n’est pas encore visible sur le terrain.';
  return { rank, avg, tAvg, delta, gains, verdict, trust: Math.round(me.trust), table, played, starts: s.starts, apps: s.apps, week: season.week };
}

// ------------------------------------------------------------------ intégration

/** Démarre la saison d'une carrière signée (idempotent). */
export function ensureSeason(career) {
  if (career.season) return career;
  const season = createSeason(career);
  return { ...career, stage: 'season', season, log: [...career.log, { type: 'season', text: 'Début des huit premières semaines au centre.' }] };
}

/** Champs dérivés stockés pour éviter de les recalculer partout. */
export function hydrate(season, profile) {
  season.position = profile.position;
  season.family = familyOfPosition(profile.position);
  season.isGK = season.family === 'GK';
  season.pp = { family: season.family, talent: profile.talent ?? 1, firstName: profile.firstName, lastName: profile.lastName, age: profile.age ?? 16 };
  season.slot = profileSlot(profile);
  season.potentialHigh = profile.potential?.high ?? (profile.overall ?? 60) + 18;
  return season;
}

export { SESSION_KINDS, DAYS, STYLE_LABEL, POSITIONS, enginePlayer };
