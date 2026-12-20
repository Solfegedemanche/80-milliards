// Historique permanent de la carrière (V1.3).
//
// Chaque saison terminée laisse une fiche compacte : club, catégories,
// compétitions, matchs, buts, passes, notes, statistiques propres au poste,
// évolution des habilités, blessures, distinctions et temps forts. Les
// fiches ne sont jamais réécrites : on peut relire une saison des années
// plus tard. Les semaines détaillées, elles, ne sont gardées que pendant la
// saison en cours (taille des sauvegardes).
import { SKILLS, keySkills } from './skills.js';
import { CAT } from './world.js';
import { cupRunLabel, seasonLabel, CUP_ROUND_LABEL } from './calendar.js';
import { standings } from './season.js';

const r1 = (x) => Math.round(x * 10) / 10;
export const COMP_LABEL = { league: 'Championnat', cup: 'Coupe', friendly: 'Amicaux', upper: 'Catégorie supérieure' };

export function newHistory() { return { seasons: [], milestones: [], skills: [] }; }

/** Distinctions de fin de saison (comparées à l'effectif réel). */
export function seasonAwards(season) {
  const me = season.me, s = me.stats, fam = season.family;
  const out = [];
  const table = standings(season);
  if (table[0]?.me && table[0].p >= 10) out.push(`Champion — ${season.league.name}`);
  if (season.cup?.won) out.push(`Vainqueur — ${season.cup.name}`);
  if (season.lower) {
    const t = standings(season, season.lower.league);
    if (t[0]?.me && t[0].p >= 10) out.push(`Champion — ${season.lower.league.name} (avant le surclassement)`);
  }
  const mates = season.squad.concat(season.lower?.squad || []);
  if (s.goals >= 3 && mates.every((m) => (m.goals || 0) < s.goals)) out.push(`Meilleur buteur de l’équipe (${s.goals} buts)`);
  const avg = s.ratings.length ? s.ratings.reduce((a, b) => a + b, 0) / s.ratings.length : null;
  const mateAvg = (m) => (m.ratings?.length >= 8 ? m.ratings.reduce((a, b) => a + b, 0) / m.ratings.length : 0);
  if (avg != null && s.ratings.length >= 8 && mates.every((m) => mateAvg(m) < avg)) out.push(`Meilleure note moyenne de l’effectif (${String(r1(avg)).replace('.', ',')})`);
  if ((fam === 'GK' || fam === 'CB') && s.cleanSheets >= 7) out.push(`Défense de fer : ${s.cleanSheets} matchs sans encaisser`);
  if (s.assists >= 6) out.push(`Passeur décisif : ${s.assists} passes décisives`);
  if ((s.callUps || 0) >= 3 && !season.lower) out.push(`Appelé ${s.callUps} fois en catégorie supérieure`);
  if (s.starts >= 15 && mates.every((m) => (m.starts || 0) <= s.starts)) out.push('Joueur le plus titularisé de l’effectif');
  return out;
}

/** Statistiques parlantes pour le poste (un défenseur ne se juge pas à ses buts). */
export function positionStats(season) {
  const s = season.me.stats, fam = season.family;
  const list = [];
  if (fam === 'GK') list.push(['Arrêts', s.saves], ['Matchs sans encaisser', s.cleanSheets]);
  else if (fam === 'CB' || fam === 'DM' || fam === 'FB') list.push(['Matchs sans encaisser', s.cleanSheets], ['Buts', s.goals], ['Passes décisives', s.assists]);
  else list.push(['Buts', s.goals], ['Passes décisives', s.assists], ['Buts par match', s.apps ? r1(s.goals / s.apps) : 0]);
  // Critères d'évaluation du moteur (moyennes sur les matchs joués dans le moteur).
  const axes = Object.entries(s.axes || {}).filter(([, v]) => v[1] >= 3).map(([k, v]) => [k, r1(v[0] / v[1])]).slice(0, 5);
  return { list, axes };
}

/** Fiche d'une saison terminée (avant le retour des effectifs au monde). */
export function seasonRecord(career) {
  const season = career.season, me = season.me, s = me.stats;
  const table = standings(season);
  const rank = table.findIndex((r) => r.me) + 1;
  const avg = s.ratings.length ? r1(s.ratings.reduce((a, b) => a + b, 0) / s.ratings.length) : null;
  const best = season.history.filter((h) => h.match?.played).sort((a, b) => b.match.rating - a.match.rating)[0];
  const skills = me.store.skills;
  const gains = Object.entries(skills).map(([k, v]) => [k, v - (me.startSkills?.[k] ?? v)]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const highlights = [];
  if (best) highlights.push(`Meilleur match : ${String(r1(best.match.rating)).replace('.', ',')} contre ${best.match.oppShort || best.match.oppId} (semaine ${best.week}).`);
  const braces = season.history.filter((h) => (h.match?.goals || 0) >= 2);
  if (braces.length) highlights.push(`${braces.length} match${braces.length > 1 ? 's' : ''} à plusieurs buts.`);
  for (const m of season.ms || []) highlights.push(`${m.title}${m.detail ? ` (${m.detail})` : ''}.`);
  if (season.cup) highlights.push(`${season.cup.name} : ${cupRunLabel(season.cup).toLowerCase()}.`);
  const cats = season.cats || [season.prevCat, season.cat].filter(Boolean);
  return {
    no: season.no || 1, year: season.year, label: seasonLabel(season.year),
    club: { id: season.academyId, name: season.club?.name || season.league.teams.find((t) => t.me)?.name, short: season.club?.short || season.league.teams.find((t) => t.me)?.short, colors: season.club?.colors || season.league.teams.find((t) => t.me)?.colors },
    cat: season.cat, cats: [...new Set(cats.length ? cats : [season.cat])],
    position: season.position,
    league: { name: season.league.name, rank, of: table.length, pts: table[rank - 1]?.pts ?? 0 },
    lower: season.lower ? { cat: season.lower.cat, name: season.lower.league.name, rank: standings(season, season.lower.league).findIndex((r) => r.me) + 1 } : null,
    cup: season.cup ? { name: season.cup.name, run: cupRunLabel(season.cup), won: !!season.cup.won } : null,
    stats: { apps: s.apps, starts: s.starts, subs: s.subs, minutes: s.minutes, goals: s.goals, assists: s.assists, saves: s.saves, cs: s.cleanSheets, avg, best: best ? r1(best.match.rating) : null, callUps: s.callUps || 0, trainings: s.trainings },
    byComp: Object.fromEntries(Object.entries(s.byComp || {}).map(([k, v]) => [k, { apps: v.apps, starts: v.starts, goals: v.goals, assists: v.assists, cs: v.cs, saves: v.saves, avg: v.n ? r1(v.rsum / v.n) : null }])),
    pos: positionStats(season),
    ovr: [me.startOvr, me.ovr],
    gains,
    keySkills: Object.fromEntries(keySkills(season.family, 8).map((k) => [k, skills[k]])),
    injuries: (season.injuries || []).map((i) => ({ label: i.label, weeks: i.weeks })),
    awards: seasonAwards(season),
    highlights: highlights.slice(0, 10),
    verdict: null, decision: null,
  };
}

/** Ajoute la saison terminée à l'historique de la carrière. */
export function recordSeason(career) {
  const h = (career.history ||= newHistory());
  const rec = seasonRecord(career);
  if (h.seasons.some((x) => x.no === rec.no && x.year === rec.year)) return h.seasons.find((x) => x.no === rec.no && x.year === rec.year);
  h.seasons.push(rec);
  for (const m of career.season.ms || []) if (!h.milestones.some((x) => x.id === m.id)) h.milestones.push(m);
  h.skills.push({ year: rec.year, ovr: rec.ovr[1], skills: rec.keySkills });
  return rec;
}

/** Totaux de carrière (saisons terminées + saison en cours). */
export function careerTotals(career) {
  const t = { seasons: 0, apps: 0, starts: 0, goals: 0, assists: 0, cs: 0, saves: 0, rsum: 0, rn: 0, awards: 0, injuries: 0, clubs: new Set() };
  const add = (st, n, club) => {
    t.apps += st.apps; t.starts += st.starts; t.goals += st.goals; t.assists += st.assists; t.cs += st.cs ?? st.cleanSheets ?? 0; t.saves += st.saves;
    if (st.avg != null && n) { t.rsum += st.avg * n; t.rn += n; }
    if (club) t.clubs.add(club);
  };
  for (const s of career.history?.seasons || []) { t.seasons++; add(s.stats, s.stats.apps, s.club?.id); t.awards += s.awards.length; t.injuries += s.injuries.length; }
  const cur = career.season;
  if (cur && cur.phase !== 'over' && cur.me) {
    const s = cur.me.stats;
    const avg = s.ratings.length ? s.ratings.reduce((a, b) => a + b, 0) / s.ratings.length : null;
    add({ ...s, avg }, s.ratings.length, cur.academyId);
  }
  return { ...t, avg: t.rn ? r1(t.rsum / t.rn) : null, clubs: t.clubs.size };
}

/** Libellé court d'une catégorie de saison (« U17 → U19 »). */
export const catsLabel = (rec) => (rec.cats || [rec.cat]).map((c) => CAT[c]?.label || c).join(' → ');
export const skillLabel = (k) => SKILLS[k]?.label || k;
export { CUP_ROUND_LABEL };
