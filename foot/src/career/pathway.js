// Parcours de formation (V1.3) : catégories, réputation, jalons, décisions.
//
// Rien n'est automatique : l'âge ne fait que fermer une catégorie de jeunes ;
// la place dans la suivante, un surclassement, un premier contrat ou un
// départ se jouent sur le niveau réel, le potentiel, les performances, la
// régularité, la progression, la concurrence, les besoins de l'équipe
// supérieure et la philosophie du club. La réserve n'a pas de limite d'âge :
// aucune carrière n'est bloquée ; un joueur non conservé reçoit toujours au
// moins une proposition (club formateur ou amateur).
//
// La réputation n'est pas une jauge de popularité : ce sont les avis de
// quatre personnes (le coach, le directeur du centre, le coach de la
// catégorie supérieure, les recruteurs), nourris par les performances
// relatives au poste et au niveau de la compétition.
import { createRng, hashSeed } from '../core/rng.js';
import { clamp } from '../core/vec.js';
import { CAT, CATS, nextCat, eligible, lowestEligible, ageIn } from './world.js';

const r1 = (x) => Math.round(x * 10) / 10;

export const REP_LABEL = { coach: 'Votre coach', director: 'Le directeur du centre', upper: 'Le coach de la catégorie supérieure', scouts: 'Les recruteurs' };
export const CONTRACT_LABEL = { aspirant: 'Contrat aspirant', stagiaire: 'Contrat stagiaire', pro: 'Contrat professionnel', amateur: 'Licence amateur', essai: 'Période d’essai' };

export function newRep(trust = 50) { return { coach: Math.round(trust), director: 48, upper: 35, scouts: 28 }; }

// ------------------------------------------------------------------ réputation

/** Poids d'une performance selon la compétition (une note en réserve vaut plus qu'en U17). */
export function compWeight(cat, comp, callUp = false) {
  const base = 1 + 0.15 * CATS.indexOf(cat);
  return base * (comp === 'cup' ? 1.2 : comp === 'friendly' ? 0.45 : 1) * (callUp ? 1.35 : 1);
}

/**
 * Signal de performance, adapté au poste : la note (déjà normée par poste
 * dans le moteur) et, en complément, ce que chaque poste produit (clean
 * sheet d'un gardien ou d'un défenseur, passes, buts). Un défenseur peut
 * attirer autant l'attention qu'un attaquant.
 */
export function perfSignal(res, family) {
  let s = (res.rating - 6.45);
  const def = family === 'GK' || family === 'CB';
  if (res.cleanSheet && res.minutes >= 60) s += def ? 0.3 : family === 'FB' || family === 'DM' ? 0.2 : 0;
  if (family === 'GK') s += Math.min(0.3, (res.saves || 0) * 0.05);
  if (family === 'ST' || family === 'W' || family === 'AM') s += Math.min(0.35, (res.goals || 0) * 0.15 + (res.assists || 0) * 0.1);
  else s += Math.min(0.3, (res.goals || 0) * 0.15 + (res.assists || 0) * 0.15);
  return s;
}

/** Met à jour la réputation après un match joué. Retourne la liste des avis qui bougent. */
export function repAfterMatch(season, res) {
  const rep = season.rep;
  if (!rep) return [];
  const s = perfSignal(res, season.family);
  const w = compWeight(season.cat || 'U17', res.comp, res.callUp);
  const d = { director: 1.5 * s * w, scouts: (s > 0 ? 1.4 : 0.5) * s * w * (0.8 + 0.08 * (season.club?.prestige ?? 3)), upper: res.callUp ? 2.6 * s : s > 0.55 ? 1.3 * s * w : 0.2 * s };
  for (const k of Object.keys(d)) rep[k] = r1(clamp(rep[k] + d[k], 0, 100));
  return Object.entries(d).filter(([, v]) => Math.abs(v) >= 1.2).map(([k, v]) => ({ k, v: r1(v) }));
}

/** Usure hebdomadaire : un avis se construit dans la durée. */
export function repWeekly(season, trainingAvg = null) {
  const rep = season.rep;
  if (!rep) return;
  rep.coach = Math.round(season.me.trust);
  rep.director = r1(rep.director + (50 - rep.director) * 0.02 + (trainingAvg != null ? (trainingAvg - 0.55) * 2.5 : 0));
  rep.upper = r1(rep.upper + (35 - rep.upper) * 0.025);
  rep.scouts = r1(rep.scouts + (28 - rep.scouts) * 0.025);
}

/** Avis en clair (pour l'interface). */
export function repText(k, v) {
  if (k === 'scouts') return v >= 65 ? 'Plusieurs clubs vous suivent de près.' : v >= 45 ? 'Votre nom circule chez quelques recruteurs.' : v >= 30 ? 'Quelques observateurs vous ont noté.' : 'Encore inconnu hors du club.';
  if (k === 'upper') return v >= 65 ? 'Il vous veut avec lui.' : v >= 48 ? 'Il vous a remarqué.' : v >= 35 ? 'Il connaît votre nom.' : 'Il ne vous a pas encore vu.';
  if (k === 'director') return v >= 68 ? 'Vous faites partie de ses priorités.' : v >= 52 ? 'Il est satisfait de votre évolution.' : v >= 40 ? 'Il attend davantage.' : 'Il doute de vous.';
  return v >= 65 ? 'Il vous fait confiance.' : v >= 45 ? 'Il vous juge sur pièces.' : 'Vous devez le convaincre.';
}

// ------------------------------------------------------------------ jalons

export const MILESTONES = {
  first_start: 'Première titularisation',
  first_goal: 'Premier but',
  first_callup: 'Première convocation en catégorie supérieure',
  first_reserve_training: 'Premier entraînement avec la réserve',
  first_reserve_match: 'Premier match avec la réserve',
  first_pro_training: 'Première séance avec les professionnels',
  first_pro_match: 'Premier match avec les professionnels',
  surclassement: 'Premier surclassement',
  interview: 'Entretien de fin de formation',
  first_pro_contract: 'Premier contrat professionnel',
  new_club: 'Nouveau club',
  serious_injury: 'Première blessure sérieuse',
  cup_final: 'Première finale de coupe',
  hundred: 'Cinquante matchs officiels',
};

/** Enregistre un jalon (une seule fois par carrière). `stop` interrompt l'avance rapide. */
export function milestone(season, id, detail = '', { stop = false } = {}) {
  season.msSeen ||= [];
  if (season.msSeen.includes(id)) return false;
  season.msSeen.push(id);
  (season.ms ||= []).push({ id, title: MILESTONES[id] || id, detail, week: season.week, season: season.no || 1, year: season.year });
  if (stop) season.stop = { why: 'milestone', text: `${MILESTONES[id] || id}${detail ? ` : ${detail}` : ''}` };
  return true;
}

// ------------------------------------------------------------------ objectifs

/** Objectifs fixés par le staff en début de saison (selon la catégorie, le rang au poste et l'âge). */
export function makeObjectives(season, { rank = 2, slots = 1, age = 16, upperLevel = null } = {}) {
  const leagueMatches = 18;
  const starter = rank <= slots;
  const list = [
    { id: 'starts', label: starter ? 'Rester titulaire : 12 titularisations' : 'Gagner du temps de jeu : 6 titularisations', target: starter ? 12 : 6 },
    { id: 'avg', label: `Note moyenne d’au moins ${String(6.5).replace('.', ',')}`, target: 6.5 },
    { id: 'prog', label: `Progresser de +${age <= 17 ? 4 : age <= 19 ? 3 : 2} en niveau général`, target: age <= 17 ? 4 : age <= 19 ? 3 : 2 },
  ];
  if (upperLevel != null && season.me.ovr >= upperLevel - 7) list.push({ id: 'callup', label: 'Être appelé en catégorie supérieure', target: 1 });
  return list.map((o) => ({ ...o, of: leagueMatches }));
}

/** Avancement des objectifs. */
export function objectiveStatus(season) {
  const s = season.me.stats;
  const avg = s.ratings.length ? s.ratings.reduce((a, b) => a + b, 0) / s.ratings.length : null;
  return (season.objectives || []).map((o) => {
    let v = 0, ok = false, txt = '';
    if (o.id === 'starts') { v = s.starts; ok = v >= o.target; txt = `${v}/${o.target}`; }
    else if (o.id === 'avg') { v = avg; ok = avg != null && s.apps >= 5 && avg >= o.target; txt = avg == null ? '—' : String(r1(avg)).replace('.', ','); }
    else if (o.id === 'prog') { v = season.me.ovr - season.me.startOvr; ok = v >= o.target; txt = `${v >= 0 ? '+' : ''}${v}/+${o.target}`; }
    else if (o.id === 'callup') { v = s.callUps || 0; ok = v >= 1; txt = ok ? 'atteint' : 'pas encore'; }
    return { ...o, v, ok, txt };
  });
}

// ------------------------------------------------------------------ évaluation

const TOL = { U17: 3, U19: 1.6, reserve: 1.2, pro: 0 };

/** Mérite du joueur : niveau réel corrigé par les performances, la régularité, la progression, le potentiel et les avis. */
export function meritOf(x) {
  const n = x.ratings?.length || 0;
  const avg = n ? x.ratings.reduce((a, b) => a + b, 0) / n : null;
  const sd = n > 1 ? Math.sqrt(x.ratings.reduce((a, b) => a + (b - avg) ** 2, 0) / n) : null;
  const parts = {
    level: x.ovr,
    perf: n >= 4 ? clamp((avg - 6.45) * 1.6, -2.5, 2) : -0.6,
    consistency: n >= 6 ? clamp(0.7 - sd, -0.6, 0.4) : 0,
    play: x.possible ? clamp(x.starts / x.possible - 0.45, -0.45, 0.4) * 2 : 0,
    progress: clamp((x.delta ?? 0) - 3, -3, 3) * 0.25,
    potential: x.age <= 20 ? clamp((x.pot ?? x.ovr) - x.ovr, 0, 12) * 0.06 : 0,
    opinions: clamp(((x.rep?.director ?? 50) - 50) * 0.02 + ((x.rep?.upper ?? 35) - 35) * 0.015, -1.2, 1.2),
  };
  // Le niveau réel reste déterminant : le reste départage, sans le remplacer.
  const bonus = clamp(Object.entries(parts).filter(([k]) => k !== 'level').reduce((a, [, b]) => a + b, 0), -4, 2);
  return { total: r1(x.ovr + bonus), bonus: r1(bonus), parts, avg, sd };
}

/** Seuil d'accès à une catégorie : niveau de l'équipe, tolérance, besoins au poste, philosophie du club. */
export function thresholdOf(cat, { levels, better = {}, playingTime = 0.5 }) {
  const need = (better[cat] ?? 2) <= 0 ? 1.2 : (better[cat] ?? 2) === 1 ? 0.5 : 0;
  return r1(levels[cat] - TOL[cat] - need - (playingTime - 0.5) * 2);
}

/**
 * Décision de fin de saison (ou demande du joueur). x = {
 *   cat, by, year (saison qui vient), ovr, pot, ratings, starts, possible, delta, rep,
 *   levels (niveaux du club), better {cat: nb de joueurs au poste meilleurs}, playingTime, prestige, age, contract
 * } → { verdict, cat, reasons, merit, proContract, release }.
 */
export function seasonDecision(x, seed = 1) {
  const rng = createRng(hashSeed(`decision:${seed}:${x.year}`));
  const m = meritOf(x);
  const M = m.total;
  const th = Object.fromEntries(CATS.filter((c) => x.levels[c] != null).map((c) => [c, thresholdOf(c, x)]));
  const ci = CATS.indexOf(x.cat);
  const le = lowestEligible(x.by, x.year);
  const lo = Math.max(ci, CATS.indexOf(le));
  const reasons = [];
  const avgTxt = m.avg != null ? String(r1(m.avg)).replace('.', ',') : null;
  reasons.push(`Niveau ${Math.round(x.ovr)} pour un seuil de ${Math.round(th[CATS[lo]] ?? x.ovr)} dans la catégorie visée.`);
  if (m.avg != null) reasons.push(`Note moyenne ${avgTxt}${m.sd != null ? (m.sd < 0.45 ? ', très régulière' : m.sd > 0.75 ? ', irrégulière' : '') : ''}.`);
  else reasons.push('Trop peu de matchs pour juger vos performances.');
  if (x.possible) reasons.push(`${x.starts} titularisation${x.starts > 1 ? 's' : ''} sur ${x.possible} matchs officiels.`);
  if ((x.delta ?? 0) >= 4) reasons.push(`Progression nette (+${x.delta}).`); else if ((x.delta ?? 0) <= 1) reasons.push('Progression trop lente cette saison.');
  // Plus haute catégorie accessible (un seul cran de plus que le minimum, sauf cas exceptionnel).
  let best = null;
  for (let i = CATS.length - 1; i >= lo; i--) {
    const c = CATS[i];
    if (th[c] == null) continue;
    const jump = i - lo;
    // Au-dessus de la catégorie de son âge : il faut une marge (surclassement), deux crans : une marge nette.
    const extra = jump >= 2 ? 3 : jump === 1 && CAT[CATS[lo]].ageMax != null ? 1.5 : 0;
    if (M >= th[c] + extra && (c !== 'pro' || x.age >= 18)) { best = c; break; }
  }
  const out = { merit: m, thresholds: th, reasons, proContract: false };
  const stillEligible = eligible(x.cat, x.by, x.year);
  if (best && CATS.indexOf(best) > ci) {
    const bi = CATS.indexOf(best);
    out.verdict = !stillEligible && bi === lo ? 'passage' : bi > CATS.indexOf(le) && CAT[le].ageMax != null ? 'surclassement' : 'montee';
    out.cat = best;
  } else if (stillEligible && th[x.cat] != null) {
    // Rester : les catégories de jeunes gardent leurs joueurs ; la réserve et les pros jugent plus durement.
    const age = x.age;
    let keep = M >= th[x.cat] - (CAT[x.cat].ageMax != null ? 5.5 : 3);
    if (x.cat === 'reserve' && age >= 22 && M < (th.pro ?? 99) - 3.5) keep = keep && rng.chance(0.35);
    if (x.cat === 'pro' && M < th.pro - 2.5) { out.verdict = 'reserve'; out.cat = 'reserve'; reasons.push('Le staff pro préfère vous voir enchaîner les matchs en réserve.'); }
    else if (keep) { out.verdict = 'maintien'; out.cat = x.cat; }
    else { out.verdict = 'liberation'; out.cat = null; }
  } else {
    // La catégorie se ferme : la place au-dessus n'est pas garantie.
    const nx = CATS[lo];
    if (th[nx] != null && M >= th[nx] - 2.2) { out.verdict = 'passage'; out.cat = nx; }
    else if (th[nx] != null && M >= th[nx] - 3.5 && rng.chance(0.5)) { out.verdict = 'passage'; out.cat = nx; reasons.push('Le club vous garde de justesse : la saison prochaine sera décisive.'); }
    else { out.verdict = 'liberation'; out.cat = null; }
  }
  if (out.verdict === 'liberation') reasons.push('Le club ne vous conserve pas : il faudra rebondir ailleurs.');
  // Premier contrat professionnel : jamais garanti.
  const target = out.cat || x.cat;
  if (th.pro != null && (target === 'reserve' || target === 'pro') && x.age >= 17 && x.contract !== 'pro' && M >= th.pro - 0.4) out.proContract = true;
  return out;
}

/**
 * Propositions d'autres clubs (après un départ, ou si le joueur veut partir).
 * Toujours au moins une : un club amateur où jouer chez les seniors.
 */
export function makeOffers(world, x, { exclude = null, seed = 1, n = 3 } = {}) {
  const rng = createRng(hashSeed(`offers:${seed}:${x.year}`));
  const M = meritOf(x).total;
  const out = [];
  for (const c of Object.values(world.clubs)) {
    if (c.id === exclude) continue;
    let cat = null;
    for (let i = CATS.length - 1; i >= 0; i--) {
      const k = CATS[i];
      if (c.levels[k] == null || !eligible(k, x.by, x.year)) continue;
      if (M >= c.levels[k] - TOL[k] - 0.5) { cat = k; break; }
    }
    if (!cat) continue;
    const interest = (x.rep?.scouts ?? 28) / 20 + (M - (c.levels[cat] - TOL[cat])) * 0.6 + rng.gauss(0, 1) + (c.kind === 'amateur' ? -0.6 : 0.4);
    out.push({ clubId: c.id, name: c.name, short: c.short, colors: c.colors, kind: c.kind, cat, level: c.levels[cat], interest: r1(interest) });
  }
  out.sort((a, b) => b.interest - a.interest);
  let list = out.filter((o) => o.kind !== 'amateur').slice(0, n);
  // Un filet de sécurité : jouer chez les seniors d'un club amateur.
  const amateur = out.find((o) => o.kind === 'amateur')
    || Object.values(world.clubs).filter((c) => c.kind === 'amateur').map((c) => ({ clubId: c.id, name: c.name, short: c.short, colors: c.colors, kind: c.kind, cat: 'reserve', level: c.levels.reserve, interest: 0 }))
      .sort((a, b) => a.level - b.level)[0];
  if (amateur && !list.some((o) => o.clubId === amateur.clubId)) list = list.concat([{ ...amateur, cat: 'reserve' }]);
  return list.map((o) => ({ ...o, contract: o.kind === 'amateur' ? 'amateur' : o.cat === 'pro' ? 'pro' : o.cat === 'U17' ? 'aspirant' : 'stagiaire', text: offerText(o) }));
}

function offerText(o) {
  const where = o.cat === 'pro' ? 'le groupe professionnel' : o.cat === 'reserve' ? (o.kind === 'amateur' ? 'l’équipe première (seniors amateurs)' : 'la réserve') : `les ${CAT[o.cat].label}`;
  return `${o.name} vous propose ${where} (niveau ${Math.round(o.level)}).`;
}

/** Perspectives d'évolution, en clair. */
export function prospects({ cat, ovr, by, year, levels, rep, contract }) {
  const out = [];
  const nx = nextCat(cat);
  const age = ageIn(by, year);
  if (nx && levels[nx] != null) {
    const gap = Math.round(levels[nx] - TOL[nx] - ovr);
    out.push(gap <= 0 ? `Votre niveau suffit pour viser les ${CAT[nx].label} : il faut maintenant le confirmer en match.` : `Il vous manque environ ${gap} point${gap > 1 ? 's' : ''} de niveau pour prétendre aux ${CAT[nx].label}.`);
  }
  if (CAT[cat].ageMax != null) {
    const left = CAT[cat].ageMax - age;
    out.push(left <= 0 ? `Dernière saison possible en ${CAT[cat].label} : la suite se décidera à l’intersaison.` : `Encore ${left + 1} saison${left ? 's' : ''} possible${left ? 's' : ''} en ${CAT[cat].label}.`);
  }
  if (levels.pro != null && contract !== 'pro') {
    const g = Math.round(levels.pro - TOL.pro - ovr);
    out.push(g <= 0 ? 'Un premier contrat professionnel est à portée : rien n’est acquis.' : `Contrat professionnel : environ ${g} points de niveau d’écart avec le groupe pro.`);
  }
  if ((rep?.scouts ?? 0) >= 50) out.push('D’autres clubs s’intéressent à vous : votre avenir ne dépend pas que de ce club.');
  return out;
}

// ------------------------------------------------------------------ V1.4 (préparé)

/**
 * Architecture des mouvements, développée en V1.4 : contrats détaillés,
 * prêts et transferts. En V1.3, les champs existent et sont sauvegardés,
 * mais seuls les changements de club après un départ (ou une demande du
 * joueur à l'intersaison) sont jouables.
 */
export function emptyMarket() { return { loans: [], transfers: [], interest: [] }; }
export function contractFor(cat, kind = 'academy', year = 2026) {
  const type = kind === 'amateur' ? 'amateur' : cat === 'pro' ? 'pro' : cat === 'U17' ? 'aspirant' : 'stagiaire';
  return { type, until: year + (type === 'pro' ? 3 : type === 'amateur' ? 1 : 2) };
}
