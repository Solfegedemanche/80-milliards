// Monde footballistique persistant (V1.3).
//
// Le joueur n'est pas seul : son club a quatre effectifs (U17, U19, réserve,
// groupe professionnel) peuplés de joueurs qui ont un âge, un poste, un
// niveau, un potentiel qui évolue, une forme et des statistiques de saison.
// Ils progressent, vieillissent, changent de catégorie, sont libérés ou
// recrutés ; les clubs adverses ont leurs propres « joueurs à suivre ».
//
// Pour rester léger sur iPhone, seules les compétitions du joueur sont
// simulées match par match ; le reste du monde avance en un pas par
// intersaison (et un petit pas à la trêve), au niveau des équipes.
import { createRng, hashSeed } from '../core/rng.js';
import { clamp } from '../core/vec.js';
import { getFormation } from '../tactics/formations.js';
import { ACADEMIES } from './academies.js';

export const CATS = ['U17', 'U19', 'reserve', 'pro'];
export const CAT = {
  U17: { id: 'U17', label: 'U17', long: 'U17', ageMax: 16, ages: [15, 16] },
  U19: { id: 'U19', label: 'U19', long: 'U19', ageMax: 18, ages: [17, 18] },
  reserve: { id: 'reserve', label: 'Réserve', long: 'équipe réserve', ageMax: null, ages: [18, 23] },
  pro: { id: 'pro', label: 'Pros', long: 'groupe professionnel', ageMax: null, ages: [20, 32] },
};
export const nextCat = (c) => CATS[CATS.indexOf(c) + 1] || null;
export const prevCat = (c) => CATS[CATS.indexOf(c) - 1] || null;
/** Âge sportif : l'âge atteint dans l'année civile de début de saison. */
export const ageIn = (by, year) => year - by;
/** Une catégorie de jeunes est ouverte tant que l'âge sportif ne dépasse pas la limite. */
export const eligible = (cat, by, year) => CAT[cat].ageMax == null || ageIn(by, year) <= CAT[cat].ageMax;
/** Catégorie la plus basse encore accessible (jamais de carrière bloquée : la réserve n'a pas de limite d'âge). */
export const lowestEligible = (by, year) => CATS.find((c) => eligible(c, by, year));

const r1 = (x) => Math.round(x * 10) / 10;

// ------------------------------------------------------------------ clubs

const YOUTH_CLUBS = [
  { id: 'brevannes', name: 'US Brévannes', short: 'USB', colors: ['#1f4e8c', '#ffffff'], p: 2.6 },
  { id: 'lorvaux', name: 'FC Lorvaux', short: 'FCL', colors: ['#8c1f3a', '#f2d16b'], p: 3 },
  { id: 'mirandol', name: 'Stade Mirandol', short: 'STM', colors: ['#2d6a4f', '#e9f5db'], p: 2.4 },
  { id: 'quillan', name: 'AS Quillan-sur-Aure', short: 'AQA', colors: ['#e76f51', '#264653'], p: 2.8 },
  { id: 'tessieres', name: 'Entente Tessières', short: 'ETS', colors: ['#6d597a', '#f4e1d2'], p: 2.2 },
  { id: 'calvignac', name: 'Olympique Calvignac', short: 'OCV', colors: ['#003049', '#fcbf49'], p: 3.4 },
  { id: 'rocheblanc', name: 'FC Roche-Blanche', short: 'FRB', colors: ['#f1faee', '#1d3557'], p: 2.9 },
  { id: 'saulnay', name: 'Racing Saulnay', short: 'RSY', colors: ['#14213d', '#fca311'], p: 3.2 },
  { id: 'vaubrun', name: 'SC Vaubrun', short: 'SCV', colors: ['#9b2226', '#e9d8a6'], p: 2.5 },
];
const PRO_CLUBS = [
  { id: 'arlempont', name: 'Arlempont FC', short: 'AFC', colors: ['#0b3d91', '#f7c548'], p: 4.6 },
  { id: 'belcastel', name: 'Stade de Belcastel', short: 'SDB', colors: ['#7a0f1d', '#f4f1de'], p: 4.2 },
  { id: 'ormesson', name: 'Olympique d’Ormesson', short: 'OLO', colors: ['#1b4332', '#d8f3dc'], p: 3.8 },
  { id: 'vireloup', name: 'Vireloup Athletic', short: 'VLA', colors: ['#3a0ca3', '#f72585'], p: 3.5 },
];
const AMATEUR_CLUBS = [
  ['ES Montclair', 'ESM', '#2a9d8f', '#f1faee'], ['US Pradelles', 'USP', '#e63946', '#f1faee'], ['AS Gerbéviller', 'ASG', '#264653', '#e9c46a'],
  ['FC Sarrance', 'FCS', '#5e548e', '#e0b1cb'], ['JS Coulonges', 'JSC', '#bc6c25', '#fefae0'], ['Stade Lavernose', 'SLV', '#023047', '#8ecae6'],
  ['Entente Rivesaltes-Haut', 'ERH', '#9d0208', '#ffba08'], ['SC Beaumarché', 'SCB', '#386641', '#f2e8cf'], ['AS Fontvieille-Basse', 'AFB', '#3d405b', '#f2cc8f'],
  ['US Escaudain-Plage', 'UEP', '#0077b6', '#caf0f8'], ['Olympique Sermaize', 'OSZ', '#6a040f', '#f8f9fa'], ['FC Pontanevaux', 'FCP', '#283618', '#dda15e'],
];
// Villes pour les adversaires de coupe (équipes de passage, non persistées).
const TOWNS = ['Aubrac', 'Bellegarde', 'Cassagnes', 'Dorlisheim', 'Estagel', 'Fougerolles', 'Gimont', 'Hellemmes', 'Issoire-Bas', 'Jarnac', 'Kerlouan', 'Lamballe-Est', 'Mazamet', 'Nérac', 'Orbec', 'Pontivy-Nord', 'Quimperlé', 'Riom-ès-Bois', 'Saugues', 'Tonnay', 'Uzerche', 'Valréas', 'Wimille', 'Yssingeaux', 'Ambert', 'Briançon-Haut', 'Craon', 'Die', 'Évaux', 'Figeac-Sud', 'Guérande', 'Hasparren'];
const PREFIX = ['US', 'AS', 'FC', 'ES', 'JS', 'SC', 'Stade', 'Entente'];
const PALETTE = [['#1d3557', '#f1faee'], ['#e63946', '#1d3557'], ['#2a9d8f', '#264653'], ['#f4a261', '#264653'], ['#6d597a', '#eaac8b'], ['#3a5a40', '#dad7cd'], ['#003566', '#ffc300'], ['#540b0e', '#fff3b0']];

/** Niveaux des équipes d'un club, par catégorie (même échelle que le niveau du joueur). */
export function levelsFor(prestige, { youth = true, reserve = true, pro = true } = {}) {
  return {
    U17: youth ? r1(57.5 + prestige * 1.3) : null,
    U19: youth ? r1(63 + prestige * 1.3) : null,
    reserve: reserve ? r1(67.5 + prestige * 1.4) : null,
    pro: pro ? r1(72 + prestige * 1.9) : null,
  };
}

function initialClubs() {
  const clubs = {};
  for (const a of ACADEMIES) {
    clubs[a.id] = { id: a.id, name: a.name, short: a.short, colors: a.colors, crest: a.crest, city: a.city, prestige: a.prestige, kind: 'academy', levels: levelsFor(a.prestige) };
  }
  for (const c of YOUTH_CLUBS) clubs[c.id] = { id: c.id, name: c.name, short: c.short, colors: c.colors, prestige: c.p, kind: 'formateur', levels: levelsFor(c.p, { pro: false }) };
  for (const c of PRO_CLUBS) clubs[c.id] = { id: c.id, name: c.name, short: c.short, colors: c.colors, prestige: c.p, kind: 'pro', levels: levelsFor(c.p) };
  AMATEUR_CLUBS.forEach(([name, short, c1, c2], i) => {
    const p = 1.2 + (i % 5) * 0.35;
    clubs[`am${i + 1}`] = { id: `am${i + 1}`, name, short, colors: [c1, c2], prestige: r1(p), kind: 'amateur', levels: { U17: null, U19: null, reserve: r1(65 + p * 1.3), pro: null } };
  });
  return clubs;
}

/** Profil « club » utilisé par la saison (centre ou club amateur). */
export function clubProfile(world, clubId, academy = null) {
  const c = world?.clubs?.[clubId];
  const a = academy || ACADEMIES.find((x) => x.id === clubId);
  if (a) return { ...a, prestige: c?.prestige ?? a.prestige };
  return {
    id: c.id, name: c.name, short: c.short, city: c.name.split(' ').slice(1).join(' '), colors: c.colors, crest: 'shield',
    prestige: c.prestige, training: Math.max(1, Math.round(c.prestige)), playingTime: c.kind === 'amateur' ? 0.85 : 0.6,
    competition: '', philosophy: c.kind === 'amateur' ? 'Club amateur ambitieux : du temps de jeu chez les seniors' : 'Club formateur',
  };
}

// ------------------------------------------------------------------ joueurs

const FIRST = ['Noam', 'Sami', 'Évan', 'Lucas', 'Mattéo', 'Ismaël', 'Tom', 'Yanis', 'Adam', 'Enzo', 'Léo', 'Hugo', 'Nathan', 'Ethan', 'Malik', 'Robin', 'Axel', 'Jonas', 'Aymen', 'Valentin', 'Mohamed', 'Arthur', 'Gabin', 'Liam', 'Kélian', 'Maxence', 'Bryan', 'Loïc', 'Anis', 'Clément', 'Florian', 'Rafaël', 'Teddy', 'Mamadou', 'Paul', 'Diego', 'Erwan', 'Samuel', 'Ilian', 'Victor', 'Bastien', 'Cheikh', 'Dylan', 'Elias', 'Fabien', 'Gaëtan', 'Hamza', 'Joris', 'Kylian', 'Lenny', 'Moussa', 'Nolan', 'Oscar', 'Pierre', 'Quentin', 'Rayan', 'Soan', 'Timothée', 'Ugo', 'Wassim', 'Yohan', 'Zinedine'];
const LAST = ['Aubriot', 'Belkacem', 'Carrel', 'Dossou', 'Esnault', 'Fabron', 'Gaillac', 'Hérault', 'Issolah', 'Jaunet', 'Kanté', 'Lorieux', 'Maupin', 'Nkoulou', 'Ollier', 'Pagès', 'Quéré', 'Ramel', 'Sauvat', 'Touré', 'Urvoy', 'Vidal', 'Wattier', 'Yildiz', 'Zermani', 'Arnoux', 'Bouvier', 'Chauvel', 'Dembélé', 'Estève', 'Fleury', 'Gomis', 'Huchet', 'Jacquin', 'Lebrun', 'Mabille', 'Nadal', 'Oudin', 'Prigent', 'Roux', 'Bertin', 'Cissé', 'Daoudi', 'Ferrand', 'Guérin', 'Hamel', 'Kebe', 'Lamy', 'Marsac', 'Ndiaye', 'Perrot', 'Rivière', 'Sylla', 'Tardieu', 'Vasseur', 'Zidi'];

const DEF_NUM = { GK: 1, LB: 3, CB: 4, RB: 2, DM: 6, CM: 8, AM: 10, LW: 11, RW: 7, ST: 9 };

/** Poste « de carrière » d'un créneau du système. */
export function slotPos(slotId) {
  if (slotId === 'LCB' || slotId === 'RCB') return 'CB';
  if (slotId === 'LDM' || slotId === 'RDM') return 'DM';
  if (slotId === 'LCM' || slotId === 'RCM') return 'CM';
  if (slotId === 'LST' || slotId === 'RST') return 'ST';
  if (slotId === 'LM') return 'LW';
  if (slotId === 'RM') return 'RW';
  return slotId;
}

/** Besoins d'un effectif : titulaires par poste + doublures (+1 concurrent au poste du joueur). */
export function squadNeeds(formation, myPos = null) {
  const per = {};
  for (const s of getFormation(formation).slots) { const p = slotPos(s.id); per[p] = (per[p] || 0) + 1; }
  const need = {};
  for (const [p, n] of Object.entries(per)) need[p] = p === myPos ? n + 1 : n + Math.max(1, n - 1);
  return need;
}

/** Potentiel de départ : marge de progression qui diminue avec l'âge. */
export function rollPotential(rng, ovr, age) {
  const head = Math.max(0, 24 - age) * 1.55 + rng.gauss(0, 3);
  return r1(clamp(ovr + head, ovr, 90));
}

/**
 * Progression annuelle d'un joueur du monde : une part de l'écart au
 * potentiel, décroissante avec l'âge ; déclin après 28 ans.
 */
export function annualGrowth(m, age, rng) {
  const gap = Math.max(0, m.pot - m.ovr);
  let g;
  if (age <= 23) g = gap * clamp(0.34 - 0.035 * (age - 16), 0.1, 0.36);
  else if (age <= 27) g = gap * 0.12;
  else g = -0.6 * (age - 27);
  // Le temps de jeu compte : un joueur qui ne joue pas progresse moins vite.
  const play = m.apps != null ? clamp(0.75 + (m.starts || 0) / 40, 0.75, 1.15) : 1;
  return g * (g > 0 ? play : 1) + rng.gauss(0, age <= 22 ? 0.9 : 0.5);
}

function nameFactory(world, rng) {
  const used = new Set(Object.values(world.players || {}).map((p) => p.name));
  for (const n of world.reserved || []) used.add(n);
  return () => { let n, k = 0; do n = `${rng.pick(FIRST)} ${rng.pick(LAST)}`; while (used.has(n) && k++ < 200); used.add(n); return n; };
}

/** Crée un joueur du monde. */
export function makePlayer(world, rng, { pos, ovr, age, club, cat, tag = null, name = null }) {
  const id = `p${(world.nextId = (world.nextId || 0) + 1)}`;
  const nm = name || nameFactory(world, rng)();
  const p = {
    id, name: nm, number: 0, pos, ovr: r1(ovr), pot: rollPotential(rng, ovr, age), by: world.year - age,
    form: r1(rng.gauss(0, 0.4)), fatigue: 0, seed: `${world.seed}:${id}`, tag, club, cat, inj: 0,
    apps: 0, starts: 0, goals: 0, ratings: [],
  };
  return p;
}

function numberSquad(list, reserved = []) {
  const used = new Set(reserved);
  for (const m of list) if (m.number && !used.has(m.number)) used.add(m.number); else m.number = 0;
  for (const m of list) {
    if (m.number) continue;
    let n = DEF_NUM[m.pos] && !used.has(DEF_NUM[m.pos]) ? DEF_NUM[m.pos] : 0;
    for (let k = 12; !n; k++) if (!used.has(k)) n = k;
    m.number = n; used.add(n);
  }
}

/** Complète un effectif jusqu'à ses besoins (recrutement ou formation interne). */
export function fillSquad(world, rng, list, { club, cat, formation, level, myPos = null, year = world.year, news = null, reservedNumbers = [] }) {
  const need = squadNeeds(formation, myPos);
  const [a0, a1] = CAT[cat].ages;
  for (const [pos, n] of Object.entries(need)) {
    let have = list.filter((m) => m.pos === pos).length;
    let k = 0;
    while (have < n) {
      const starter = k < Math.max(1, n - 1 - (pos === myPos ? 1 : 0));
      const ovr = level + (starter ? 0.6 : -2.6) + rng.gauss(0, 1.8);
      const age = rng.int(a0, a1);
      const p = makePlayer(world, rng, { pos, ovr, age, club, cat });
      p.by = year - age;
      list.push(p); have++; k++;
      if (news && cat !== 'U17') news.push({ y: year, t: `${p.name} (${pos}, ${age} ans) rejoint ${cat === 'pro' ? 'le groupe pro' : cat === 'reserve' ? 'la réserve' : `les ${cat}`}.` });
    }
  }
  numberSquad(list, reservedNumbers);
  return list;
}

// ------------------------------------------------------------------ monde

/**
 * Crée le monde d'une carrière à partir de sa saison en cours (V1.3, ou
 * migration d'une carrière V1.2) : l'effectif de la saison reste dans la
 * saison ; les autres catégories du club et les joueurs à suivre des clubs
 * adverses sont créés ici.
 */
export function createWorld({ seed, year, clubId, cat = 'U17', formation, myPos, squad = [], league = null, reserved = [] }) {
  const world = { v: 1, seed, year, clubs: initialClubs(), players: {}, nextId: 0, news: [], reserved: reserved.slice() };
  for (const m of squad) world.reserved.push(m.name);
  const rng = createRng(hashSeed(`world:${seed}`));
  const club = world.clubs[clubId];
  for (const c of CATS) {
    if (c === cat || !club.levels[c]) continue;
    const list = fillSquad(world, rng, [], { club: clubId, cat: c, formation: c === 'pro' ? '4-3-3' : formation, level: club.levels[c], myPos, year });
    for (const p of list) world.players[p.id] = p;
  }
  if (league) addWatchList(world, rng, league.teams.filter((t) => !t.me && t.id !== clubId).map((t) => t.id), cat, myPos, year);
  return world;
}

/** Joueurs à suivre des clubs adverses : un au poste du joueur, un autre au hasard. */
export function addWatchList(world, rng, clubIds, cat, myPos, year = world.year) {
  for (const id of clubIds) {
    const c = world.clubs[id];
    const lvl = c?.levels?.[cat];
    if (lvl == null) continue;
    if (Object.values(world.players).some((p) => p.club === id && p.cat === cat && p.tag === 'watch')) continue;
    const [a0, a1] = CAT[cat].ages;
    for (const pos of [myPos, rng.pick(['ST', 'CM', 'CB', 'LW', 'GK', 'AM'])]) {
      const age = rng.int(a0, a1);
      const p = makePlayer(world, rng, { pos, ovr: lvl + 3 + rng.gauss(0, 1.5), age, club: id, cat, tag: 'watch' });
      world.players[p.id] = p;
    }
  }
}

/** Joueurs d'un club et d'une catégorie (hors joueurs à suivre). */
export const squadOf = (world, clubId, cat) => Object.values(world.players).filter((p) => p.club === clubId && p.cat === cat && p.tag !== 'watch');

/** Retire du monde l'effectif d'une catégorie (il vit dans la saison pendant qu'elle se joue). */
export function checkout(world, clubId, cat) {
  const list = squadOf(world, clubId, cat);
  for (const p of list) delete world.players[p.id];
  return list;
}

/** Rend au monde un effectif de saison. */
export function checkin(world, list, clubId, cat) {
  for (const m of list || []) {
    if (!m.id || m.id === 'me') continue;
    const id = m.id.startsWith('p') ? m.id : `p${(world.nextId = (world.nextId || 0) + 1)}`;
    world.players[id] = { ...m, id, club: m.club || clubId, cat: m.cat || cat };
  }
}

/** Remplace les identifiants « m1… » (V1.1–V1.2) par des identifiants du monde. */
export function adoptLegacySquad(world, squad, { clubId, cat, year }) {
  const rng = createRng(hashSeed(`adopt:${world.seed}`));
  const map = {};
  for (const m of squad) {
    if (m.by == null) {
      const age = rng.chance(0.75) ? 16 : 15;
      m.by = year - age;
      m.pot = rollPotential(rng, m.ovr, age);
    }
    m.club ||= clubId; m.cat ||= cat; m.inj ||= 0;
    if (!/^p\d+$/.test(m.id)) { const id = `p${(world.nextId = (world.nextId || 0) + 1)}`; map[m.id] = id; m.id = id; }
  }
  return map;
}

/** Croissance d'un effectif en cours de saison (petit pas hebdomadaire). */
export function weeklyGrowth(m, year, weeks, rng) {
  const age = ageIn(m.by ?? year - 16, year);
  const g = annualGrowth({ ...m, apps: null }, age, rng) / weeks;
  m.ovr = r1(clamp(m.ovr + g, 35, 92));
}

/**
 * Intersaison du monde : vieillissement, progression, mouvements entre
 * catégories du club du joueur, départs, recrutement, évolution des clubs.
 * `ctx` : { clubId, myPos, formation, year (nouvelle saison), protect: [ids] }.
 */
export function advanceWorld(world, { clubId, myPos, formation, year }) {
  const rng = createRng(hashSeed(`advance:${world.seed}:${year}`));
  const news = [];
  const old = world.year;
  world.year = year;
  const club = world.clubs[clubId];
  // 1. Progression et bilan de la saison écoulée.
  for (const p of Object.values(world.players)) {
    const age = ageIn(p.by, old);
    if (p.gy !== old) p.ovr = r1(clamp(p.ovr + annualGrowth(p, age, rng), 35, 92));
    // Le potentiel se révise : il suit les progrès réels.
    p.pot = r1(clamp(p.pot + rng.gauss(0, 1.2) + (p.ovr > p.pot - 1 ? 1 : 0), p.ovr, 92));
    const avg = p.ratings?.length ? p.ratings.reduce((a, b) => a + b, 0) / p.ratings.length : null;
    p.ls = { y: old, cat: p.cat, apps: p.apps || 0, starts: p.starts || 0, goals: p.goals || 0, avg: avg == null ? null : r1(avg) };
    p.apps = 0; p.starts = 0; p.goals = 0; p.ratings = []; p.form = 0; p.fatigue = 0; p.inj = 0; delete p.gy;
  }
  // 2. Mouvements dans le club du joueur (du haut vers le bas, pour libérer les places).
  const L = club.levels;
  for (const cat of ['pro', 'reserve', 'U19', 'U17']) {
    for (const p of squadOf(world, clubId, cat)) {
      const age = ageIn(p.by, year);
      const nx = nextCat(cat);
      const gone = (why) => { delete world.players[p.id]; if (p.tag === 'rival' || p.ls?.starts >= 10) news.push({ y: year, t: `${p.name} ${why}.`, who: p.id }); };
      if (cat === 'pro') {
        if (age >= 34 || (age >= 31 && rng.chance(0.35))) gone('met un terme à sa carrière');
        else if (p.ovr < L.pro - 6 && rng.chance(0.6)) gone('quitte le club (fin de contrat)');
        continue;
      }
      if (!eligible(cat, p.by, year)) {
        // Fin de catégorie : la montée n'est pas automatique.
        if (p.ovr >= L[nx] - (cat === 'U17' ? 5 : 4.5) + (p.pot - p.ovr) * 0.15) { p.cat = nx; if (p.tag === 'rival') news.push({ y: year, t: `${p.name}, votre concurrent, passe en ${CAT[nx].label}.`, who: p.id }); }
        else gone(cat === 'reserve' ? 'n’est pas conservé' : `n’est pas conservé à l’issue des ${CAT[cat].label}`);
        continue;
      }
      if (cat === 'reserve') {
        if (p.ovr >= L.pro - 1.2 && rng.chance(0.7)) { p.cat = 'pro'; news.push({ y: year, t: `${p.name} signe professionnel.`, who: p.id }); }
        else if (age >= 23 && p.ovr < L.pro - 3 && rng.chance(0.65)) gone('quitte la réserve');
        continue;
      }
      // Surclassement d'un jeune en avance.
      if (p.ovr >= L[nx] - 0.5 && rng.chance(0.55)) { p.cat = nx; news.push({ y: year, t: `${p.name} est surclassé en ${CAT[nx].label}.`, who: p.id }); }
    }
  }
  // 3. Recrutement et formation : chaque effectif retrouve ses besoins.
  for (const cat of CATS) {
    if (!L[cat]) continue;
    const list = squadOf(world, clubId, cat);
    const before = new Set(list.map((p) => p.id));
    fillSquad(world, rng, list, { club: clubId, cat, formation: cat === 'pro' ? '4-3-3' : formation, level: L[cat], myPos, year, news: cat === 'U17' ? null : news });
    for (const p of list) if (!before.has(p.id)) world.players[p.id] = p;
    trimSquad(world, list, cat === 'pro' ? 26 : 24);
  }
  // 4. Joueurs à suivre des autres clubs : ils avancent eux aussi.
  for (const p of Object.values(world.players)) {
    if (p.tag !== 'watch' || eligible(p.cat, p.by, year)) continue;
    const nx = nextCat(p.cat);
    const lvl = world.clubs[p.club]?.levels?.[nx];
    if (nx && lvl != null && p.ovr >= lvl - 4) p.cat = nx; else delete world.players[p.id];
  }
  // 5. Les clubs évoluent un peu d'une saison à l'autre.
  for (const c of Object.values(world.clubs)) {
    const d = rng.gauss(0, 0.5);
    for (const k of CATS) if (c.levels[k] != null) c.levels[k] = r1(c.levels[k] + d);
  }
  world.news = news.concat(world.news || []).slice(0, 40);
  return news;
}

function trimSquad(world, list, max) {
  if (list.length <= max) return;
  const sorted = list.slice().sort((a, b) => a.ovr - b.ovr);
  for (const p of sorted.slice(0, list.length - max)) delete world.players[p.id];
}

// ------------------------------------------------------------------ compétitions

const STYLES = ['balanced', 'wingplay', 'lowblock'];
const FORMS = ['4-3-3', '4-4-2', '4-2-3-1'];

export function teamOf(world, clubId, cat, rng, me = false) {
  const c = world.clubs[clubId];
  return { id: clubId, name: c.name, short: c.short, colors: c.colors, strength: c.levels[cat], style: me ? 'balanced' : rng.pick(STYLES), formation: rng.pick(FORMS), ...(me ? { me: true } : {}) };
}

export const COMP_NAMES = {
  U17: (prestige) => (prestige >= 4.5 ? 'Championnat national U17 — élite' : prestige >= 2.5 ? 'Championnat national U17' : 'Championnat régional U17 — ligue 1'),
  U19: (prestige) => (prestige >= 4.5 ? 'Championnat national U19 — élite' : prestige >= 2.5 ? 'Championnat national U19' : 'Championnat régional U19'),
  reserve: (prestige) => (prestige >= 3 ? 'National amateur — groupe B' : 'Régional seniors — division 1'),
  pro: (prestige) => (prestige >= 3.5 ? 'Division d’élite' : 'Deuxième division'),
};
export const CUP_NAMES = { U17: 'Coupe nationale des jeunes U17', U19: 'Coupe nationale des jeunes U19', reserve: 'Coupe régionale seniors', pro: 'Coupe nationale' };

/** Les neuf adversaires les plus proches du niveau de l'équipe du club, dans la catégorie. */
export function leagueTeams(world, clubId, cat, rng) {
  const mine = world.clubs[clubId];
  const lvl = mine.levels[cat];
  const pool = Object.values(world.clubs).filter((c) => c.id !== clubId && c.levels[cat] != null);
  pool.sort((a, b) => Math.abs(a.levels[cat] - lvl) - Math.abs(b.levels[cat] - lvl) || a.id.localeCompare(b.id));
  const teams = [teamOf(world, clubId, cat, rng, true)];
  for (const c of pool.slice(0, 9)) teams.push(teamOf(world, c.id, cat, rng));
  return teams;
}

/** Les 32 équipes d'une coupe : le championnat, puis des clubs de passage de niveaux variés. */
export function cupTeams(leagueTeamsList, cat, rng, lvl) {
  const teams = leagueTeamsList.map((t) => ({ id: t.id, name: t.name, short: t.short, colors: t.colors, strength: t.strength }));
  const towns = TOWNS.slice();
  let k = 0;
  while (teams.length < 32) {
    const town = towns.splice(rng.int(0, towns.length - 1), 1)[0];
    const pre = rng.pick(PREFIX);
    const col = PALETTE[(k++) % PALETTE.length];
    teams.push({ id: `cup-${cat}-${town.toLowerCase().replace(/[^a-z]/g, '')}`, name: `${pre} ${town}`, short: (pre.slice(0, 1) + town.replace(/[^A-Za-zÀ-ÿ]/g, '').slice(0, 2)).toUpperCase(), colors: col, strength: r1(lvl + rng.gauss(-1.5, 3.2)) });
  }
  return teams;
}
