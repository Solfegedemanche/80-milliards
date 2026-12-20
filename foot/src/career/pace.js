// Rythme de jeu (V1.3) : jouer, simuler, semaine express, avancer de
// plusieurs semaines ou jusqu'au prochain moment important.
//
// L'avance rapide reprend exactement les règles d'une semaine normale
// (programme enregistré, intensité adaptée à la fatigue, sélection,
// réputation, blessures). Le match du joueur y est simulé par un modèle
// statistique calibré sur les matchs du moteur (même note moyenne par
// poste, même expérience) : simuler n'est pas une pénalité. Elle s'arrête
// d'elle-même quand une décision revient au joueur : proposition,
// changement de catégorie, blessure sérieuse, entretien décisif, premier
// moment marquant, fin de saison.
import { createRng, hashSeed } from '../core/rng.js';
import { clamp } from '../core/vec.js';
import { SKILL_WEIGHTS } from './skills.js';
import { simScore } from './calendar.js';
import { EVENTS, MATCH_RAW_NORM, simulateWeek, teamStrength, oppOf, seasonLength, calWeek } from './season.js';
import { endSeason } from './journey.js';

const r1 = (x) => Math.round(x * 10) / 10;

/** Part des buts de l'équipe marqués / passés par le joueur, par famille (sur 90′). */
const SHARE = { GK: [0, 0.01], CB: [0.06, 0.03], FB: [0.03, 0.1], DM: [0.04, 0.07], CM: [0.09, 0.12], AM: [0.15, 0.2], W: [0.17, 0.17], ST: [0.3, 0.12] };
/** Note moyenne de référence d'un titulaire simulé dans le moteur (V1.2, 240 matchs : 6,52 ; par poste 6,13–6,77). */
export const QUICK_BASE = { GK: 6.6, CB: 6.5, FB: 6.6, DM: 6.5, CM: 6.45, AM: 6.4, W: 6.25, ST: 6.35 };

/**
 * Match rapide (statistique) du joueur : même structure qu'un résumé de
 * match du moteur. La note dépend du niveau du joueur par rapport à son
 * équipe et à l'adversaire, de la forme et de la fatigue ; les buts et passes
 * suivent le poste ; l'expérience suit les habilités clés du poste.
 */
export function quickMatch(season) {
  const cur = season.cur, sel = cur.selection, me = season.me, fam = season.family;
  const rng = createRng(hashSeed(`quick:${season.seed}:${season.no || 1}:${season.week}`));
  const sub = sel.status === 'remplacant';
  const minutes = sub ? 45 : 90;
  const f = minutes / 90;
  const team = teamStrength(season);
  const opp = oppOf(season);
  const home = cur.fixture.home;
  const quality = (me.ovr - team) * 0.05 + me.form * 0.12 - Math.max(0, me.fatigue - 60) * 0.012;
  const myStr = team + quality * 2;
  const [h, a] = home ? simScore(rng, myStr, opp.strength) : simScore(rng, opp.strength, myStr);
  const gf = home ? h : a, ga = home ? a : h;
  let goals = 0, assists = 0;
  const [gs, as] = SHARE[fam] || SHARE.CM;
  const boost = Math.exp(quality * 0.8);
  for (let i = 0; i < gf; i++) {
    if (rng.chance(clamp(gs * f * boost, 0, 0.7))) goals++;
    else if (rng.chance(clamp(as * f * boost, 0, 0.6))) assists++;
  }
  const saves = fam === 'GK' ? Math.round(ga * 0.8 + rng.int(1, 4) * f) : 0;
  const cleanSheet = ga === 0 && minutes >= 40;
  // Note : base par poste + niveau relatif + contribution, sans biais « simulé ».
  let rating = (QUICK_BASE[fam] || 6.5) + quality * 1.6 + (opp.strength - team) * 0.012 + rng.gauss(0, 0.55);
  rating += goals * (fam === 'ST' || fam === 'W' ? 0.45 : 0.6) + assists * 0.32;
  if (cleanSheet) rating += fam === 'GK' ? 0.35 : fam === 'CB' || fam === 'FB' || fam === 'DM' ? 0.2 : 0;
  if (fam === 'GK' || fam === 'CB') rating -= Math.max(0, ga - 1) * 0.18;
  rating += (gf - ga) * 0.06;
  if (sub) rating = 6.45 + (rating - 6.45) * 0.8; // une mi-temps : notes moins extrêmes
  rating = r1(clamp(rating, 4.3, 9.6));
  // Expérience : habilités clés du poste, au volume moyen mesuré dans le moteur.
  const w = SKILL_WEIGHTS[fam];
  const tot = Object.values(w).reduce((x, y) => x + y, 0);
  const vol = (MATCH_RAW_NORM[fam] || 70) * f * rng.float(0.9, 1.1);
  const xpRaw = Object.fromEntries(Object.entries(w).map(([k, v]) => [k, r1((v / tot) * vol * 100) / 100]));
  const highlights = [];
  if (goals) highlights.push({ t: rng.int(10, 88), text: goals > 1 ? `${goals} buts` : 'But', delta: 0.5 });
  if (assists) highlights.push({ t: rng.int(10, 88), text: 'Passe décisive', delta: 0.3 });
  return { simulated: true, quick: true, gf, ga, rating, minutes, axes: null, goals, assists, saves, cleanSheet, sub, highlights, decisions: 0, xpRaw, xpCount: null };
}

/** Choix automatique d'un événement mineur pendant l'avance rapide. */
export function autoChoice(ev) {
  const def = EVENTS.find((e) => e.id === ev.id);
  return def?.auto || ev.choices[0].id;
}

/** Ce qui interrompt l'avance rapide avant de jouer la semaine courante. */
export function stopBefore(career, { untilEvent = false, first = false } = {}) {
  if (career.pending) return { why: 'decision', text: career.pending.type === 'intersaison' ? 'L’intersaison : le club a pris sa décision.' : 'Une décision vous attend.' };
  const s = career.season;
  if (!s || s.phase === 'over') return null;
  const cur = s.cur;
  if (cur?.event && !cur.event.choice && cur.event.major) return { why: 'event', text: cur.event.title };
  if (first) return null;
  if (s.stop) return s.stop;
  if (untilEvent) {
    if (cur?.callUp) return { why: 'callup', text: 'Convocation en catégorie supérieure cette semaine.' };
    if (cur?.kind === 'mid') return { why: 'review', text: 'Bilan de mi-saison.' };
    if (cur?.fixture?.comp === 'cup' && cur.fixture.round >= 4) return { why: 'cup', text: cur.fixture.round === 5 ? 'Finale de coupe ce week-end.' : 'Demi-finale de coupe ce week-end.' };
    if (cur?.guest) return { why: 'guest', text: 'Séance avec la catégorie supérieure cette semaine.' };
    if (s.switchAt && s.switchAt === s.week) return { why: 'switch', text: 'Premiers jours dans la catégorie supérieure.' };
  }
  return null;
}

/**
 * Avance de `weeks` semaines (ou jusqu'au prochain moment important avec
 * untilEvent). Retourne { done, stop, weeks: [résumés] }.
 * simulateMatch : (season, profile) → résumé ; par défaut, le match rapide.
 */
export function advance(career, { weeks = 1, untilEvent = false, simulateMatch = null, max = 60 } = {}) {
  const out = { done: 0, stop: null, weeks: [] };
  const sim = simulateMatch || ((season) => quickMatch(season));
  for (let i = 0; i < max; i++) {
    const s = career.season;
    if (s.phase === 'over') {
      endSeason(career);
      out.stop = { why: 'end', text: 'Fin de saison : bilan et décision du club.' };
      break;
    }
    const st = stopBefore(career, { untilEvent, first: i === 0 });
    if (st) { out.stop = st; break; }
    s.stop = null;
    const w = s.week;
    simulateWeek(s, career.profile, { simulateMatch: sim, choose: (ev) => autoChoice(ev) });
    const h = s.history.at(-1);
    out.weeks.push({ week: w, kind: h?.kind, status: h?.selection?.status, match: h?.match ? { comp: h.match.comp, gf: h.match.gf, ga: h.match.ga, rating: h.match.rating ?? null, played: h.match.played } : null });
    out.done++;
    if (s.phase === 'over') { endSeason(career); out.stop = { why: 'end', text: 'Fin de saison : bilan et décision du club.' }; break; }
    if (s.stop) { out.stop = s.stop; break; }
    if (!untilEvent && out.done >= weeks) break;
  }
  return out;
}

/** Semaines restantes avant la fin de la saison. */
export const weeksLeft = (season) => Math.max(0, seasonLength(season) - season.week + 1);
export { calWeek };
