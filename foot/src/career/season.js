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

export const SEASON_WEEKS = 8;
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
  startWeek(season, profile);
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
  const ac = academyById(season.academyId);
  const C = CONSIGNES[fam] || CONSIGNES.CM;
  const arch = C.arch[profile.archetype] || C.base;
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

function fixtureOf(season, week) {
  const me = season.academyId;
  const g = season.league.fixtures[week - 1].find((f) => f.h === me || f.a === me);
  const oppId = g.h === me ? g.a : g.h;
  return { home: g.h === me, opp: season.league.teams.find((t) => t.id === oppId) };
}

/** Ouvre la semaine courante (lundi). */
export function startWeek(season, profile) {
  const w = season.week;
  const me = season.me;
  // Récupération du week-end.
  me.fatigue = Math.round(me.fatigue * 0.45);
  // La confiance s'use : elle se regagne chaque semaine.
  if (w > 1) me.trust = me.trust + (50 - me.trust) * 0.07;
  for (const m of season.squad) m.fatigue = Math.round(m.fatigue * 0.45);
  const advice = coachAdvice(season, profile);
  const dp = season.defaultProgram || { mode: 'coach', skills: [] };
  const program = { mode: dp.mode === 'custom' && dp.skills.length ? 'custom' : 'coach', skills: dp.mode === 'custom' && dp.skills.length ? dp.skills.slice() : advice.skills.slice() };
  me.focus = program.skills[0];
  const fx = fixtureOf(season, w);
  season.cur = {
    week: w,
    step: 'plan',
    advice,
    fixture: { home: fx.home, oppId: fx.opp.id },
    program,
    sessions: buildSessions(season.seed, w, season.family, program, DAYS),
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
  return season;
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
  const ac = academyById(season.academyId);
  // Gain : qualité de la séance × intensité × fatigue × encadrement × hasard ;
  // l'âge, le talent et la marge sont appliqués par la jauge (progression.js).
  const fat = me.fatigue > 70 ? 0.6 : me.fatigue > 55 ? 0.82 : 1;
  const engaged = played ? 1.12 : 1; // jouer la séance soi-même : un peu plus d'apprentissage
  const mult = sessionMultiplier(sc) * I.xp * fat * engaged * (0.86 + 0.04 * ac.training) * rng.float(0.85, 1.15);
  const raw = sessionRawXp(s, season.cur.program, season.family, XP_SESSION);
  const got = award(season, `w${season.week}:s${idx}`, raw, mult, `${s.day} · ${s.title}`, 'training');
  const gain = got ? got.total : 0;
  me.fatigue = clamp(me.fatigue + I.fatigue + (s.kind === 'opposition' ? 3 : 0), 0, 100);
  const trustD = (sc - 0.52) * (s.kind === 'opposition' ? 6 : 4) + I.trust;
  me.trust = clamp(me.trust + trustD, 0, 100);
  me.stats.trainings++; me.stats.trainingScores.push(round1(sc * 100) / 100);
  // Pépin : intensité élevée sur un organisme fatigué.
  let knock = false;
  if (s.intensity === 'intense' && me.fatigue > 72 && rng.chance((me.fatigue - 72) / 60)) {
    me.injured = 1; knock = true;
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
  for (const m of season.squad) {
    m.ovr = round1(m.ovr + rng.gauss(0.07, 0.12));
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
];

function eventCtx(season, profile) {
  const last = season.history[season.history.length - 1];
  const rival = season.squad.find((m) => m.tag === 'rival');
  const cap = season.squad.find((m) => m.tag === 'capitaine');
  const fx = season.cur ? season.cur.fixture : fixtureOf(season, season.week);
  const opp = season.league.teams.find((t) => t.id === (fx.oppId || fx.opp?.id));
  return {
    rival: rival?.name, captain: cap?.name, gk: profile.position === 'GK',
    lastStatus: last?.selection?.status, lastRating: last?.match?.rating ?? 0,
    opp: opp?.name, oppStyle: opp?.style || 'balanced',
  };
}

function pickEvent(season, profile) {
  const rng = rngOf(season, 'event', season.week);
  if (season.week > 1 && !rng.chance(0.8)) return null;
  const seen = new Set(season.history.map((h) => h.event?.id).filter(Boolean));
  const tmp = { ...season, cur: { fixture: fixtureOf(season, season.week) } };
  const ctx = eventCtx(tmp, profile);
  const pool = EVENTS.filter((e) => !seen.has(e.id) && e.when(season, ctx));
  if (!pool.length) return null;
  const e = rng.pick(pool);
  return { id: e.id, title: e.title, text: e.text(season, ctx), choices: e.choices.map((c) => ({ id: c.id, label: c.label })), choice: null, result: null };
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
  if (ef.quiz) {
    const opp = season.league.teams.find((t) => t.id === season.cur.fixture.oppId);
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
  if (Object.keys(evRaw).length) award(season, `w${season.week}:event`, evRaw, 1, ev.title, 'event');
  ev.choice = ch.id; ev.result = result;
  season.cur.step = 'selection';
  computeSelection(season);
  return season;
}

// ------------------------------------------------------------------ sélection

function selScore(x, rng) {
  return x.ovr + x.form * 1.4 + (x.trust - 50) * 0.13 - Math.max(0, x.fatigue - 60) * 0.12 + rng.gauss(0, 1.1);
}

/**
 * Sélection du vendredi : titulaires et remplaçants par le coach, selon le
 * niveau, la forme, la confiance et la fraîcheur. Expliquée au joueur.
 */
export function computeSelection(season) {
  const cur = season.cur;
  if (cur.selection) return cur.selection;
  const rng = rngOf(season, 'sel', season.week);
  const me = season.me, myPos = season.position;
  const formation = getFormation(season.formation);
  const mine = { id: 'me', pos: myPos, ovr: me.ovr, form: me.form, trust: me.trust, fatigue: me.fatigue, injured: me.injured };
  const pool = season.squad.map((m) => ({ ...m, trust: 50 + (m.tag === 'rival' ? 4 : 0) })).concat([mine]);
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
    const cand = byPos[slotPosition(id)].find((sc) => !taken.has(sc.x.id) && sc.x.id !== 'me');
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
  const status = me.injured ? 'blesse' : meStarts ? 'titulaire' : bench.includes('me') ? 'remplacant' : 'non_retenu';
  const competitors = byPos[myPos].filter((sc) => sc.x.id !== 'me').map((sc) => {
    const m = season.squad.find((q) => q.id === sc.x.id);
    return { id: m.id, name: m.name, ovr: Math.round(m.ovr), form: round1(m.form), fatigue: Math.round(m.fatigue), starts: Object.values(xi).includes(m.id), bench: bench.includes(m.id) };
  });
  const ahead = byPos[myPos].slice(0, Math.max(0, myRank)).filter((sc) => sc.x.id !== 'me').map((sc) => season.squad.find((q) => q.id === sc.x.id));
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
  const subChance = status === 'remplacant' ? clamp(0.38 + (me.trust - 50) / 90 + (me.form) * 0.04, 0.15, 0.8) : 0;
  const subOn = status === 'remplacant' && rngOf(season, 'subon', season.week).chance(subChance);
  cur.selection = { status, xi, bench, competitors, reasons, subOn, subChance: Math.round(subChance * 100), rank: myRank + 1, slots: nAtPos };
  cur.step = 'match';
  return cur.selection;
}

export const STATUS_LABEL = { titulaire: 'Titulaire', remplacant: 'Remplaçant', non_retenu: 'Non retenu', blesse: 'Forfait' };

// ------------------------------------------------------------------ match

function clubDef(season, profile, opp) {
  const ac = academyById(season.academyId);
  const formation = getFormation(season.formation);
  const sel = season.cur.selection;
  const overrides = {};
  for (const s of formation.slots) {
    const id = sel.xi[s.id];
    if (id === 'me') continue;
    const m = season.squad.find((q) => q.id === id);
    overrides[s.id] = { name: m.name, number: m.number, attrs: memberAttrs(m) };
  }
  const lvl = academyLevel(ac);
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
  const opp = season.league.teams.find((t) => t.id === season.cur.fixture.oppId);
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
    const m = season.squad.find((q) => q.id === id);
    starter = { name: m.name, number: m.number, attrs: memberAttrs(m) };
  }
  const advice = season.cur.advice;
  return {
    homeClub: home, awayClub: away, slot,
    player: starter || player, sub: starter ? player : null,
    seed: hashSeed(`m:${season.seed}:${season.week}`) % 100000 + 1,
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
  const rng = rngOf(season, 'week', season.week);
  const opp = season.league.teams.find((t) => t.id === cur.fixture.oppId);
  let gf, ga;
  if (summary) { gf = summary.gf; ga = summary.ga; }
  else {
    const myStr = teamStrength(season);
    const [a, b] = cur.fixture.home ? simScore(rng, myStr, opp.strength) : simScore(rng, opp.strength, myStr).reverse();
    gf = a; ga = b;
  }
  const res = { week: season.week, oppId: opp.id, home: cur.fixture.home, gf, ga, status: sel.status, played: !!summary };
  if (summary) {
    Object.assign(res, { rating: summary.rating, minutes: summary.minutes, goals: summary.goals, assists: summary.assists, saves: summary.saves, cleanSheet: summary.cleanSheet, simulated: summary.simulated, highlights: summary.highlights, axes: summary.axes, sub: summary.sub });
    const s = me.stats;
    s.apps++; if (sel.status === 'titulaire') s.starts++; else s.subs++;
    s.minutes += summary.minutes; s.goals += summary.goals; s.assists += summary.assists; s.saves += summary.saves;
    if (summary.cleanSheet && (season.family === 'GK' || season.family === 'CB' || season.family === 'FB' || season.family === 'DM')) s.cleanSheets++;
    s.ratings.push(round1(summary.rating));
    me.form = clamp(me.form * 0.5 + (summary.rating - 6.3) * 1.3, -3, 3);
    me.trust = clamp(me.trust + (summary.rating - 6.2) * 4 * (summary.minutes >= 60 ? 1 : 0.6), 0, 100);
    me.fatigue = clamp(me.fatigue + summary.minutes * 0.22, 0, 100);
    // Expérience de match : les actions réelles désignent les habilités, la
    // note fixe le multiplicateur (un mauvais match fait progresser, moins).
    const raw = matchXp(season, summary);
    const mult = ratingMultiplier(summary.rating);
    const got = award(season, `w${season.week}:match`, raw, mult, `Match contre ${opp.name}`, 'match');
    if (got) res.xp = { total: got.total, mult: got.mult, ups: got.ups };
  } else {
    if (sel.status === 'remplacant') me.stats.bench++; else me.stats.out++;
    me.form = clamp(me.form * 0.7, -3, 3);
  }
  // Coéquipiers : forme, fatigue, notes simulées.
  for (const [slotId, id] of Object.entries(sel.xi)) {
    if (id === 'me') continue;
    const m = season.squad.find((q) => q.id === id);
    const r = clamp(rng.gauss(6.2 + (m.ovr - 60) * 0.06 + (gf - ga) * 0.15, 0.6), 3.5, 9.5);
    const mins = sel.status === 'remplacant' && summary?.sub && slotId === season.slot ? 45 : 90;
    m.apps++; m.starts++; m.ratings.push(round1(r));
    m.form = clamp(m.form * 0.5 + (r - 6.3) * 1.3, -3, 3);
    m.fatigue = clamp(m.fatigue + mins * 0.22, 0, 100);
  }
  // Buts des coéquipiers : attribués au hasard pondéré (statistiques d'équipe).
  const myGoals = gf - (summary ? summary.goals : 0);
  const scorers = Object.values(sel.xi).filter((id) => id !== 'me').map((id) => season.squad.find((q) => q.id === id)).filter((m) => m.pos !== 'GK');
  for (let i = 0; i < myGoals; i++) {
    const m = rng.weighted(scorers, (q) => ({ ST: 5, LW: 3, RW: 3, AM: 3, CM: 1.6, DM: 0.6, LB: 0.4, RB: 0.4, CB: 0.6 })[q.pos] || 1);
    if (m) m.goals++;
  }
  cur.match = res;
  // Autres matchs de la journée.
  const results = [];
  for (const f of season.league.fixtures[season.week - 1]) {
    if (f.h === season.academyId || f.a === season.academyId) {
      results.push({ h: f.h, a: f.a, gh: cur.fixture.home ? gf : ga, ga: cur.fixture.home ? ga : gf });
      continue;
    }
    const H = season.league.teams.find((t) => t.id === f.h), A = season.league.teams.find((t) => t.id === f.a);
    const [x, y] = simScore(rng, H.strength, A.strength);
    results.push({ h: f.h, a: f.a, gh: x, ga: y });
  }
  season.league.results[season.week - 1] = results;
  cur.step = 'review';
  return season;
}

/** Niveau de l'équipe alignée (moyenne du onze). */
export function teamStrength(season) {
  const sel = season.cur?.selection;
  if (!sel) return academyLevel(academyById(season.academyId));
  const vals = Object.values(sel.xi).map((id) => (id === 'me' ? season.me.ovr : season.squad.find((q) => q.id === id).ovr));
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

// ------------------------------------------------------------------ alternatives

/** Semaine sans match : trois façons de rester utile (et de progresser). */
export const ALTERNATIVES = [
  { id: 'reserve', label: 'Match avec la réserve', text: 'Une heure de jeu avec les U17 B : du rythme et de la confiance.', fatigue: 14, xp: 0.26, trust: 2 },
  { id: 'individual', label: 'Séance individuelle', text: 'Travail spécifique sur votre axe de progression avec un adjoint.', fatigue: 8, xp: 0.3, trust: 1, focus: true },
  { id: 'video', label: 'Analyse vidéo du match', text: 'Vous analysez le match de l’équipe avec le staff : lecture du jeu et placement.', fatigue: -6, xp: 0.18, trust: 2.5, axis: ['lecture', 'placement'] },
];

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
  award(season, `w${season.week}:alt`, spread(season, keys, total), rating ? ratingMultiplier(rating) : 1, a.label, 'alt');
  me.fatigue = clamp(me.fatigue + a.fatigue, 0, 100);
  me.trust = clamp(me.trust + a.trust, 0, 100);
  cur.alt = { id: a.id, label: a.label, rating, text: a.id === 'reserve' ? `Note en réserve : ${String(rating).replace('.', ',')}.` : a.text };
  return season;
}

// ------------------------------------------------------------------ bilan

/** Clôt la semaine et ouvre la suivante (ou termine les huit semaines). */
export function closeWeek(season, profile) {
  const cur = season.cur;
  if (season.phase === 'done' || !cur) return season; // jamais au-delà de la huitième semaine
  if (cur.step !== 'review') throw new Error('Semaine non terminée');
  const me = season.me;
  if (me.injured) me.injured = 0;
  season.history.push({
    week: cur.week, focus: me.focus, followsCoach: cur.followsCoach, program: cur.program.skills.slice(), programMode: cur.program.mode,
    sessions: cur.sessions.map((s) => ({ kind: s.kind, templateId: s.templateId, intensity: s.intensity, score: s.score, played: s.played })),
    event: cur.event ? { id: cur.event.id, title: cur.event.title, choice: cur.event.choice, result: cur.event.result } : null,
    selection: { status: cur.selection.status, rank: cur.selection.rank },
    match: cur.match, alt: cur.alt,
    ovr: me.ovr, trust: Math.round(me.trust), fatigue: Math.round(me.fatigue), form: round1(me.form),
    xp: Math.round(cur.xpWeek), notes: cur.notes, progress: cur.progress,
  });
  if (cur.followsCoach) me.trust = clamp(me.trust + 0.8, 0, 100);
  if (season.week >= SEASON_WEEKS) { season.phase = 'done'; season.cur = null; return season; }
  season.week++;
  startWeek(season, profile);
  return season;
}

/** Semaine entièrement simulée (tests, « gestion rapide » complète). */
export function simulateWeek(season, profile, { simulateMatch = null, alt = 'individual' } = {}) {
  if (season.phase === 'done' || !season.cur) return season;
  if (season.cur.step === 'plan') confirmPlan(season);
  if (season.cur.step === 'training') simulateTraining(season);
  if (season.cur.step === 'event') resolveEvent(season, profile, season.cur.event.choices[0].id);
  if (season.cur.step === 'selection') computeSelection(season);
  if (season.cur.step === 'match') {
    const sel = season.cur.selection;
    const plays = sel.status === 'titulaire' || (sel.status === 'remplacant' && sel.subOn);
    if (plays && simulateMatch) recordWeekMatch(season, profile, simulateMatch(season, profile));
    else {
      if (!plays) chooseAlternative(season, alt);
      recordWeekMatch(season, profile, null);
    }
  }
  return closeWeek(season, profile);
}

/** Classement à partir des résultats enregistrés. */
export function standings(season) {
  const rows = new Map(season.league.teams.map((t) => [t.id, { id: t.id, name: t.name, short: t.short, colors: t.colors, me: !!t.me, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0, last: [] }]));
  for (const day of season.league.results) {
    if (!day) continue;
    for (const r of day) {
      const H = rows.get(r.h), A = rows.get(r.a);
      H.p++; A.p++; H.gf += r.gh; H.ga += r.ga; A.gf += r.ga; A.ga += r.gh;
      if (r.gh > r.ga) { H.w++; A.l++; H.pts += 3; H.last.push('V'); A.last.push('D'); }
      else if (r.gh < r.ga) { A.w++; H.l++; A.pts += 3; H.last.push('D'); A.last.push('V'); }
      else { H.d++; A.d++; H.pts++; A.pts++; H.last.push('N'); A.last.push('N'); }
    }
  }
  return [...rows.values()].sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf || a.name.localeCompare(b.name));
}

/** Bilan des huit semaines. */
export function seasonReview(season) {
  const me = season.me, s = me.stats;
  const table = standings(season);
  const rank = table.findIndex((r) => r.me) + 1;
  const avg = s.ratings.length ? s.ratings.reduce((a, b) => a + b, 0) / s.ratings.length : null;
  const tAvg = s.trainingScores.length ? s.trainingScores.reduce((a, b) => a + b, 0) / s.trainingScores.length : null;
  const delta = me.ovr - me.startOvr;
  const gains = Object.entries(me.store.skills).map(([k, v]) => [k, v - (me.startSkills?.[k] ?? v)]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  let verdict;
  if (s.starts >= 6) verdict = 'Vous vous êtes imposé dans le onze. Le staff compte sur vous pour la suite.';
  else if (s.starts >= 3) verdict = 'Vous avez gagné du temps de jeu. La place reste à conquérir chaque semaine.';
  else if (s.apps >= 2) verdict = 'Peu de titularisations, mais vous avez montré des choses en entrant en jeu.';
  else verdict = 'La concurrence a été rude. Le travail de la semaine reste la meilleure réponse.';
  if (delta >= 3) verdict += ' Votre progression est nette.';
  else if (delta <= 0) verdict += ' La progression n’est pas encore visible sur le terrain.';
  return { rank, avg, tAvg, delta, gains, verdict, trust: Math.round(me.trust), table };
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
