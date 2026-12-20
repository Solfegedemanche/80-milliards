// Calendrier sportif et compétitions (V1.3).
//
// Une saison est une suite de semaines typées :
//   reprise   : tests physiques, retour de vacances ;
//   prep      : préparation estivale (pas de match) ;
//   friendly  : match amical (rotation, sans enjeu au classement) ;
//   league    : journée de championnat (aller-retour, 18 journées à 10) ;
//   cup       : tour de coupe (élimination directe, tirs au but) ;
//   recovery  : semaine de récupération (trêve courte, séances allégées) ;
//   break     : trêve (hiver), peu de séances ;
//   mid       : bilan de mi-saison (semaine sans match) ;
//   end       : bilan de fin de saison, puis intersaison.
//
// Certaines semaines couvrent plusieurs semaines réelles (« sp ») : la date
// sportive avance donc d'une saison complète (juillet → juin) sans imposer
// trente-cinq semaines de jeu identiques.
//
// La première saison commence directement par les huit semaines
// d'intégration (comme en V1.1–V1.2), suivies naturellement du reste de la
// saison ; les suivantes commencent à la reprise de juillet.
//
// Tout est déterministe (graine de saison) et sérialisable.
import { createRng, hashSeed } from '../core/rng.js';
import { clamp } from '../core/vec.js';

export const INTEGRATION_WEEKS = 8;
export const LEAGUE_ROUNDS = 18;
export const CUP_ROUNDS = 5;
export const CUP_ROUND_LABEL = ['Seizièmes de finale', 'Huitièmes de finale', 'Quarts de finale', 'Demi-finales', 'Finale'];

export const KIND_LABEL = {
  reprise: 'Reprise', prep: 'Préparation', friendly: 'Match amical', league: 'Championnat', cup: 'Coupe',
  recovery: 'Récupération', break: 'Trêve', mid: 'Bilan de mi-saison', end: 'Fin de saison',
};
/** Semaines avec un match (si l'équipe est encore engagée). */
export const MATCH_KINDS = new Set(['friendly', 'league', 'cup']);

// [type, semaines réelles couvertes, phase]
const FIRST = [
  ...Array.from({ length: 8 }, () => ['league', 1, 'Intégration']),
  ['cup', 1, 'Phase aller'], ['league', 1, 'Phase aller'], ['cup', 1, 'Phase aller'],
  ['mid', 1, 'Mi-saison'], ['break', 3, 'Trêve hivernale'], ['friendly', 1, 'Reprise hivernale'],
  ['league', 1, 'Phase retour'], ['league', 1, 'Phase retour'], ['league', 1, 'Phase retour'], ['cup', 1, 'Phase retour'],
  ['league', 2, 'Phase retour'], ['league', 1, 'Phase retour'], ['recovery', 2, 'Trêve de printemps'],
  ['league', 1, 'Phase retour'], ['cup', 1, 'Phase retour'], ['league', 2, 'Phase retour'], ['league', 1, 'Phase retour'],
  ['cup', 1, 'Sprint final'], ['league', 1, 'Sprint final'], ['end', 2, 'Fin de saison'],
];
const FULL = [
  ['reprise', 1, 'Préparation'], ['prep', 2, 'Préparation'], ['friendly', 1, 'Préparation'], ['prep', 1, 'Préparation'],
  ['friendly', 1, 'Préparation'], ['friendly', 2, 'Préparation'],
  ['league', 1, 'Phase aller'], ['league', 1, 'Phase aller'], ['league', 1, 'Phase aller'], ['cup', 1, 'Phase aller'],
  ['league', 1, 'Phase aller'], ['league', 1, 'Phase aller'], ['recovery', 2, 'Trêve d’automne'],
  ['league', 1, 'Phase aller'], ['league', 1, 'Phase aller'], ['cup', 1, 'Phase aller'], ['league', 1, 'Phase aller'],
  ['league', 1, 'Phase aller'], ['mid', 1, 'Mi-saison'], ['break', 3, 'Trêve hivernale'], ['friendly', 1, 'Reprise hivernale'],
  ['league', 1, 'Phase retour'], ['league', 1, 'Phase retour'], ['league', 1, 'Phase retour'], ['cup', 1, 'Phase retour'],
  ['league', 2, 'Phase retour'], ['league', 1, 'Phase retour'], ['recovery', 2, 'Trêve de printemps'],
  ['league', 1, 'Phase retour'], ['cup', 1, 'Phase retour'], ['league', 2, 'Phase retour'],
  ['league', 2, 'Sprint final'], ['cup', 1, 'Sprint final'], ['league', 1, 'Sprint final'],
  ['end', 3, 'Fin de saison'],
];

/** Calendrier d'une saison : 'first' (intégration) ou 'full' (reprise en juillet). */
export function buildCalendar(type = 'full') {
  const src = type === 'first' ? FIRST : FULL;
  let r = 0, c = 0;
  const cal = src.map(([k, sp, ph], i) => {
    const e = { w: i + 1, k, sp, ph };
    if (k === 'league') e.r = ++r;
    if (k === 'cup') e.c = ++c;
    return e;
  });
  if (r !== LEAGUE_ROUNDS || c !== CUP_ROUNDS) throw new Error(`Calendrier incohérent (${r} journées, ${c} tours)`);
  return cal;
}

// ------------------------------------------------------------------ dates

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const DAY = 86400000;

/** Lundi de la première semaine d'une saison (UTC, ISO aaaa-mm-jj). */
export function seasonStart(year, type = 'full') {
  const d = new Date(Date.UTC(year, type === 'first' ? 8 : 6, type === 'first' ? 7 : 6));
  while (d.getUTCDay() !== 1) d.setTime(d.getTime() + DAY);
  return d.toISOString().slice(0, 10);
}

/** Date (lundi) de la semaine w de la saison. */
export function weekDate(season, w = season.week) {
  const start = Date.parse(`${season.start}T00:00:00Z`);
  let days = 0;
  for (let i = 0; i < w - 1 && i < season.calendar.length; i++) days += 7 * (season.calendar[i].sp || 1);
  return new Date(start + days * DAY);
}

/** « 7 sept. 2026 ». */
export function fmtDate(d) { return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; }
export const seasonLabel = (year) => `${year}-${year + 1}`;

/** Âge (années entières) à une date, à partir d'une date de naissance ISO. */
export function ageAt(birth, date) {
  const b = new Date(`${birth}T00:00:00Z`);
  let a = date.getUTCFullYear() - b.getUTCFullYear();
  if (date.getUTCMonth() < b.getUTCMonth() || (date.getUTCMonth() === b.getUTCMonth() && date.getUTCDate() < b.getUTCDate())) a--;
  return a;
}

// ------------------------------------------------------------------ championnat

/**
 * Championnat aller-retour (méthode du cercle) : 9 journées aller, puis les
 * mêmes affiches inversées. Alternance domicile/extérieur : au plus deux de
 * suite pour l'équipe pivot.
 */
export function doubleRoundRobin(ids, rng) {
  const order = ids.slice();
  for (let i = order.length - 1; i > 0; i--) { const j = rng.int(0, i); [order[i], order[j]] = [order[j], order[i]]; }
  const n = order.length, half = [];
  const arr = order.slice();
  for (let r = 0; r < n - 1; r++) {
    const games = [];
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i], b = arr[n - 1 - i];
      games.push((i === 0 ? r % 2 : i % 2) ? { h: b, a } : { h: a, a: b });
    }
    half.push(games);
    arr.splice(1, 0, arr.pop());
  }
  return half.concat(half.map((g) => g.map((f) => ({ h: f.a, a: f.h }))));
}

/**
 * Complète un calendrier d'aller simple partiel (V1.1–V1.2 : 8 journées) :
 * la 9e journée réunit les affiches restantes, puis viennent les matchs
 * retour. Les journées déjà jouées ne changent pas.
 */
export function completeFixtures(first, ids) {
  const met = new Map(ids.map((id) => [id, new Set()]));
  const homes = new Map(ids.map((id) => [id, 0]));
  for (const day of first) for (const f of day) { met.get(f.h).add(f.a); met.get(f.a).add(f.h); homes.set(f.h, homes.get(f.h) + 1); }
  const rounds = first.map((d) => d.map((f) => ({ h: f.h, a: f.a })));
  const missing = ids.length - 1 - first.length;
  for (let k = 0; k < missing; k++) {
    // Couplage des équipes qui ne se sont pas encore rencontrées (backtracking).
    const left = ids.slice();
    const day = [];
    const solve = () => {
      if (!left.length) return true;
      const a = left[0];
      for (const b of left.slice(1)) {
        if (met.get(a).has(b)) continue;
        left.splice(left.indexOf(a), 1); left.splice(left.indexOf(b), 1);
        day.push([a, b]);
        if (solve()) return true;
        day.pop(); left.push(a, b);
      }
      return false;
    };
    if (!solve()) throw new Error('Calendrier impossible à compléter');
    rounds.push(day.map(([a, b]) => {
      const f = homes.get(a) <= homes.get(b) ? { h: a, a: b } : { h: b, a };
      homes.set(f.h, homes.get(f.h) + 1);
      met.get(a).add(b); met.get(b).add(a);
      return f;
    }));
  }
  const half = rounds.slice();
  return half.concat(half.map((g) => g.map((f) => ({ h: f.a, a: f.h }))));
}

// ------------------------------------------------------------------ résultats

function poisson(rng, lambda) {
  const L = Math.exp(-lambda);
  let k = 0, p = 1;
  do { k++; p *= rng.next(); } while (p > L && k < 12);
  return k - 1;
}
/** Score d'un match simulé : modèle de Poisson sur l'écart de niveau (domicile en premier). */
export function simScore(rng, sH, sA) {
  const lh = clamp(1.35 * Math.exp((sH - sA) / 11) + 0.12, 0.2, 4);
  const la = clamp(1.2 * Math.exp((sA - sH) / 11), 0.2, 4);
  return [poisson(rng, lh), poisson(rng, la)];
}

/** Simule une journée d'un championnat (sauf les matchs déjà fournis). */
export function simulateRound(league, round, rng, given = []) {
  const out = [];
  for (const f of league.fixtures[round - 1]) {
    const g = given.find((x) => x.h === f.h && x.a === f.a);
    if (g) { out.push(g); continue; }
    const H = league.teams.find((t) => t.id === f.h), A = league.teams.find((t) => t.id === f.a);
    const [x, y] = simScore(rng, H.strength, A.strength);
    out.push({ h: f.h, a: f.a, gh: x, ga: y });
  }
  league.results[round - 1] = out;
  return out;
}

/** Classement d'un championnat (points, différence, buts marqués, nom). */
export function leagueTable(league, meId = null) {
  const rows = new Map(league.teams.map((t) => [t.id, { id: t.id, name: t.name, short: t.short, colors: t.colors, me: t.id === meId || (!meId && !!t.me), p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0, last: [] }]));
  for (const day of league.results) {
    if (!day) continue;
    for (const r of day) {
      const H = rows.get(r.h), A = rows.get(r.a);
      if (!H || !A) continue;
      H.p++; A.p++; H.gf += r.gh; H.ga += r.ga; A.gf += r.ga; A.ga += r.gh;
      if (r.gh > r.ga) { H.w++; A.l++; H.pts += 3; H.last.push('V'); A.last.push('D'); }
      else if (r.gh < r.ga) { A.w++; H.l++; A.pts += 3; H.last.push('D'); A.last.push('V'); }
      else { H.d++; A.d++; H.pts++; A.pts++; H.last.push('N'); A.last.push('N'); }
    }
  }
  return [...rows.values()].sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf || a.name.localeCompare(b.name));
}

// ------------------------------------------------------------------ coupe

/**
 * Coupe à élimination directe, 32 équipes (5 tours). Les tirages se font au
 * fur et à mesure ; une égalité se règle aux tirs au but.
 */
export function createCup(name, teams, myId, seed) {
  if (teams.length !== 32) throw new Error('Une coupe se joue à 32 équipes');
  const cup = { name, teams, myId, seed, rounds: [], alive: true, out: null, won: false };
  drawCupRound(cup);
  return cup;
}

function cupRng(cup, ...k) { return createRng(hashSeed(`cup:${cup.seed}:${k.join(':')}`)); }

/** Tire le tour suivant parmi les qualifiés. */
export function drawCupRound(cup) {
  const n = cup.rounds.length;
  if (n >= CUP_ROUNDS) return null;
  const ids = n === 0 ? cup.teams.map((t) => t.id) : cup.rounds[n - 1].ties.map((t) => t.w);
  const rng = cupRng(cup, 'draw', n);
  const pool = ids.slice();
  for (let i = pool.length - 1; i > 0; i--) { const j = rng.int(0, i); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const ties = [];
  for (let i = 0; i < pool.length; i += 2) ties.push({ h: pool[i], a: pool[i + 1] });
  cup.rounds.push({ ties, played: false });
  return cup.rounds[n];
}

/** Rencontre du club au tour courant (ou null s'il est éliminé). */
export function cupTie(cup, roundNo) {
  const r = cup.rounds[roundNo - 1];
  if (!r || !cup.alive) return null;
  return r.ties.find((t) => t.h === cup.myId || t.a === cup.myId) || null;
}

/**
 * Joue un tour : le match du club est fourni (gh/ga du point de vue domicile)
 * ou simulé ; les autres sont simulés au niveau des équipes.
 */
export function playCupRound(cup, roundNo, mine = null, strengthOf = null) {
  const r = cup.rounds[roundNo - 1];
  if (!r || r.played) return r;
  const rng = cupRng(cup, 'play', roundNo);
  const str = (id) => (strengthOf ? strengthOf(id) : null) ?? cup.teams.find((t) => t.id === id).strength;
  for (const t of r.ties) {
    const isMine = t.h === cup.myId || t.a === cup.myId;
    let gh, ga;
    if (isMine && mine) ({ gh, ga } = mine);
    else [gh, ga] = simScore(rng, str(t.h), str(t.a));
    t.gh = gh; t.ga = ga;
    if (gh === ga) {
      // Tirs au but : légèrement favorables à l'équipe la plus forte.
      const pH = clamp(0.5 + (str(t.h) - str(t.a)) / 60, 0.3, 0.7);
      const hw = rng.chance(pH);
      const win = 3 + rng.int(0, 2), lose = win - 1 - rng.int(0, 1);
      t.pens = hw ? [win, lose] : [lose, win];
      t.w = hw ? t.h : t.a;
    } else t.w = gh > ga ? t.h : t.a;
    if (isMine && t.w !== cup.myId) { cup.alive = false; cup.out = roundNo; }
  }
  r.played = true;
  if (roundNo === CUP_ROUNDS) { const f = r.ties[0]; cup.winner = f.w; if (f.w === cup.myId) cup.won = true; }
  else drawCupRound(cup);
  return r;
}

/** Parcours du club en coupe, en clair. */
export function cupRunLabel(cup) {
  if (!cup) return '—';
  if (cup.won) return 'Vainqueur';
  if (cup.out) return `Éliminé en ${CUP_ROUND_LABEL[cup.out - 1].toLowerCase()}`;
  const n = cup.rounds.filter((r) => r.played).length;
  return n ? `Qualifié pour les ${CUP_ROUND_LABEL[n]?.toLowerCase() || 'tours suivants'}` : 'Entrée en lice à venir';
}
