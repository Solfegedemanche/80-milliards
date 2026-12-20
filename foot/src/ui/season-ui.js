// Interface de carrière (V1.3) : saisons complètes, parcours et historique.
//
// Cinq rubriques, navigation horizontale : Accueil (informations clés et
// reprise immédiate), Mon joueur (habilités et jauges), Entraînement
// (programme du coach, personnalisé ou express), Mon club (effectif,
// relations), Compétitions (classement, calendrier, résultats).
// L'écran de progression après match anime les jauges d'expérience.
// Les écrans n'ont aucune règle : ils affichent l'état de saison
// (career/season.js) et appellent ses transitions.
import { openDrill } from './drill-screen.js';
import { avatarSvg, crestSvg, jerseySvg, kitPattern, tileArt } from './art.js';
import { POSITIONS } from '../roles/roles.js';
import { TEMPLATES, evaluateOptions, readingScore } from '../career/drills.js';
import { findDrillSeed, summarizeEval } from '../career/detection.js';
import { academyById } from '../career/academies.js';
import { createSession, enterAtHalftime, applyCoachMentality } from '../game/session.js';
import { hashSeed } from '../core/rng.js';
import { SKILLS, skillGroupsFor, keySkills, groupOf, TRAIT_LABELS } from '../career/skills.js';
import { VARIANT_LABEL } from '../career/training.js';
import {
  ALTERNATIVES, INTENSITIES, SEASON_WEEKS, SESSION_KINDS, STATUS_LABEL, STYLE_LABEL,
  chooseAlternative, closeWeek, completeSession, confirmPlan, nextSessionIndex, recordWeekMatch, resolveEvent,
  seasonReview, setProgram, simulateTraining, standings, suggestedIntensity, summarizeLeagueMatch, weekMatchConfig,
  alternativesFor, clubOf, oppOf, calWeek, seasonLength, selectionSquad,
} from '../career/season.js';
import { KIND_LABEL, CUP_ROUND_LABEL, weekDate, fmtDate, seasonLabel, leagueTable, cupRunLabel } from '../career/calendar.js';
import { CAT, nextCat, squadOf, ageIn } from '../career/world.js';
import { REP_LABEL, repText, objectiveStatus, prospects, CONTRACT_LABEL, MILESTONES } from '../career/pathway.js';
import { careerTotals, catsLabel, skillLabel, COMP_LABEL } from '../career/history.js';
import { advance, weeksLeft } from '../career/pace.js';
import { endSeason, resolveIntersaison, ageNow, VERDICT_TEXT } from '../career/journey.js';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const f1 = (x) => (x == null ? '—' : (Math.round(x * 10) / 10).toFixed(1).replace('.', ','));
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));

let api = null;   // {getCareer, persist, showScreen, startMatch, goHome, busy, flash}
let view = 'accueil';
let draftSkills = null;   // sélection en cours dans l'éditeur de programme
let saveDefault = false;

export function initSeasonUI(a) { api = a; }

const C = () => api.getCareer();
const S = () => C().season;
const P = () => C().profile;
/** Profil « du moment » : identité de la carrière, attributs de la saison. */
const liveProfile = () => ({ ...P(), attrs: { ...S().me.attrs } });
const AC = () => clubOf(S());
function save() { api.persist(); }

const NAV = [
  ['accueil', 'Accueil', '⌂', 'Accueil'], ['joueur', 'Mon joueur', '◉', 'Joueur'], ['entrainement', 'Entraînement', '◆', 'Entraîn.'],
  ['club', 'Mon club', '▣', 'Club'], ['competitions', 'Compétitions', '☰', 'Compét.'], ['carriere', 'Carrière', '★', 'Carrière'],
];
const V13 = () => !!S().calendar;
/** Libellé d'équipe adverse, quelle que soit la compétition. */
const fixtureOpp = () => oppOf(S());

/** Étape de la semaine, formulée pour la tuile « Continuer ». */
function stepInfo() {
  const season = S(), cur = season.cur;
  if (!cur) return null;
  const opp = fixtureOpp();
  const e = V13() ? calWeek(season) : null;
  const day = (d) => (e && !cur.fixture ? KIND_LABEL[e.k] : d);
  switch (cur.step) {
    case 'plan': return { k: 'Lundi', h: cur.rehab ? 'Soins et réathlétisation' : 'Programme de la semaine', s: cur.rehab ? 'Le staff médical encadre votre retour.' : `Le coach recommande : ${programLabel(cur.advice.skills)}.`, go: 'entrainement' };
    case 'training': { const sx = cur.sessions[nextSessionIndex(season)]; return { k: sx.day, h: sx.title, s: `${SKILLS[sx.skill].label} · ${sx.form}`, go: 'entrainement' }; }
    case 'event': return { k: 'Dans la semaine', h: cur.event.title, s: cur.event.text, go: 'flow' };
    case 'selection': case 'match': {
      const st = cur.selection.status;
      if (!opp) return { k: day('Week-end'), h: 'Week-end sans match', s: 'Choisir une activité pour le week-end.', go: 'flow' };
      const comp = cur.fixture?.comp === 'cup' ? ` · ${CUP_ROUND_LABEL[cur.fixture.round - 1]}` : cur.fixture?.comp === 'friendly' ? ' · amical' : cur.callUp ? ` · avec les ${CAT[nextCat(season.cat)].label}` : '';
      return { k: 'Samedi', h: `${STATUS_LABEL[st]} contre ${opp.short}${comp}`, s: st === 'titulaire' || cur.selection.subOn ? 'Jouer ou simuler le match.' : 'Choisir une activité pour le week-end.', go: 'flow' };
    }
    case 'review': return { k: 'Dimanche', h: e?.k === 'mid' ? 'Bilan de mi-saison' : e?.k === 'end' ? 'Dernière semaine de la saison' : 'Bilan de la semaine', s: cur.match?.played ? `Note ${f1(cur.match.rating)} · progression` : 'Progression et résultats', go: 'progress' };
    default: return null;
  }
}

/** Date sportive, âge et catégorie (en-tête). */
function whenLine() {
  const season = S();
  if (!V13()) return `Semaine ${season.week}/${SEASON_WEEKS}`;
  const e = calWeek(season);
  const d = fmtDate(weekDate(season, Math.min(season.week, seasonLength(season))));
  return `${seasonLabel(season.year)} · S${season.week}/${seasonLength(season)} · ${d} · ${ageNow(C())} ans · ${CAT[season.cat].label}${e ? ` · ${e.ph}` : ''}`;
}

// ================================================================ coque
export function renderSeason() {
  const season = S();
  const el = $('#season');
  const ac = AC();
  el.style.setProperty('--club1', ac.colors[0]);
  el.style.setProperty('--club2', ac.colors[1]);
  if (season.phase === 'done') {
    if (!['joueur', 'club', 'competitions'].includes(view)) view = 'accueil';
    el.innerHTML = shell(view === 'accueil' ? doneHtml() : view === 'joueur' ? playerHtml() : view === 'club' ? clubHtml() : compHtml(), 'Bilan des huit semaines');
    bindShell();
    if (view === 'accueil') bindDone();
    return;
  }
  if (season.phase === 'over') {
    // Fin de saison : bilan, décision du club, réponse du joueur.
    if (!C().pending) { endSeason(C()); save(); }
    if (!['joueur', 'club', 'competitions', 'carriere'].includes(view)) view = 'accueil';
    el.innerHTML = shell(view === 'accueil' ? overHtml() : view === 'joueur' ? playerHtml() : view === 'club' ? clubHtml() : view === 'carriere' ? careerHtml() : compHtml(), `Saison ${seasonLabel(season.year)} terminée`);
    bindShell();
    ({ accueil: bindOver, carriere: bindCareer, competitions: bindComp, club: bindClub }[view] || (() => {}))();
    return;
  }
  if (view === 'flow' && !['event', 'selection', 'match'].includes(season.cur.step)) view = 'accueil';
  if (view === 'progress' && season.cur.step !== 'review') view = 'accueil';
  const body = view === 'joueur' ? playerHtml() : view === 'entrainement' ? trainingHtml() : view === 'club' ? clubHtml()
    : view === 'competitions' ? compHtml() : view === 'carriere' ? careerHtml() : view === 'flow' ? flowHtml() : view === 'progress' ? progressHtml() : homeHtml();
  const keep = view === lastView ? scrollState(el) : null;
  lastView = view;
  el.innerHTML = shell(body);
  if (keep) restoreScroll(el, keep);
  bindShell();
  ({ entrainement: bindTraining, flow: bindFlow, progress: bindProgress, accueil: bindHome, carriere: bindCareer, competitions: bindComp, club: bindClub }[view] || (() => {}))();
}

let lastView = null;
const SCROLLERS = ['.g-view', '.g-pane > .side', '.g-pane > .body', '.prog12 .list', '.g-board'];
function scrollState(el) { return SCROLLERS.map((q) => { const n = el.querySelector(q); return n ? [n.scrollTop, n.scrollLeft] : null; }); }
function restoreScroll(el, st) {
  SCROLLERS.forEach((q, i) => { const n = el.querySelector(q); if (n && st[i]) { n.scrollTop = st[i][0]; n.scrollLeft = st[i][1]; } });
  const v = el.querySelector('.g-view'); v?.classList.remove('g-in'); v?.classList.add('still');
}

function shell(body, sub = null) {
  const season = S(), ac = AC(), me = season.me;
  const d = me.ovr - me.startOvr;
  const info = season.phase === 'done' ? null : stepInfo();
  const navOn = (id) => view === id || (id === 'accueil' && (view === 'flow' || view === 'progress'));
  const pending = season.cur && (season.cur.step === 'plan' || season.cur.step === 'training');
  return `<div class="g-shell season12">
    <header class="g-top"><button class="g-icon" id="sHome" aria-label="Accueil du jeu">‹</button>
      <div class="g-crest">${crestSvg(ac, 34)}</div>
      <div class="g-title"><b>${esc(ac.name)}</b><small>${sub ? esc(sub) : esc(V13() ? whenLine() : `Semaine ${season.week}/${SEASON_WEEKS} · ${info ? `${info.k} — ${info.h}` : ''}`)}</small></div>
      <div class="g-chipline"><span class="g-chip">Niveau <b>${me.ovr}</b>${d ? ` <em class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d}</em>` : ''}</span>
        <span class="g-chip hide-xs">Forme <b>${formTxt(me.form)}</b></span></div></header>
    <main class="g-main" id="sView"><div class="g-view g-in">${body}</div></main>
    <nav class="g-nav" role="tablist">${NAV.map(([id, l, ic, sh]) => `<button role="tab" aria-selected="${navOn(id)}" aria-label="${l}" data-nav="${id}" class="${navOn(id) ? 'on' : ''}"><span><i>${ic}</i> <em class="nl">${l}</em><em class="ns">${sh}</em></span>${id === 'entrainement' && pending ? '<span class="dot"></span>' : ''}</button>`).join('')}</nav>
  </div>`;
}

function bindShell() {
  $('#sHome').addEventListener('click', () => api.goHome());
  $$('#season [data-nav]').forEach((b) => b.addEventListener('click', () => { view = b.dataset.nav; draftSkills = null; renderSeason(); }));
}

const formTxt = (f) => (f >= 1.5 ? 'Excellente' : f >= 0.5 ? 'Bonne' : f > -0.5 ? 'Normale' : f > -1.5 ? 'Moyenne' : 'Mauvaise');
function gauge(label, v, max, color, text) {
  return `<div class="g-gauge"><span>${esc(label)}</span><span class="bar"><i style="width:${Math.max(3, Math.min(100, (v / max) * 100))}%;--gc:${color}"></i></span><b>${esc(text ?? Math.round(v))}</b></div>`;
}
function teamShort(id) { const s = S(); return s.league.teams.find((t) => t.id === id)?.short || s.upper?.teams.find((t) => t.id === id)?.short || s.cup?.teams.find((t) => t.id === id)?.short || s.lower?.league.teams.find((t) => t.id === id)?.short || id; }
function programLabel(list) { return (list || []).map((k) => SKILLS[k]?.label).filter(Boolean).join(', ') || '—'; }
const oppCrest = (opp, size) => crestSvg({ colors: opp.colors, short: opp.short, crest: 'shield' }, size);

// ================================================================ accueil
let lastAdvance = null;   // récapitulatif de la dernière avance rapide

function compTag(fx, season) {
  if (!fx) return '';
  if (fx.comp === 'cup') return `${season.cup?.name || 'Coupe'} · ${CUP_ROUND_LABEL[fx.round - 1]}`;
  if (fx.comp === 'friendly') return 'Match amical';
  if (fx.comp === 'upper') return `Convocation · ${season.upper?.name || ''} · J${fx.round}`;
  return `${season.league.name} · J${fx.round ?? season.week}`;
}

function homeHtml() {
  const season = S(), cur = season.cur, me = season.me, ac = AC(), p = P();
  const info = stepInfo();
  const opp = fixtureOpp();
  const last = season.history.at(-1);
  const lm = last?.match && !last.match.none ? last.match : null;
  const ups = season.history.flatMap((h) => h.progress || []).concat(cur.progress).flatMap((x) => x.ups || []).slice(-4).reverse();
  const table = standings(season);
  const rank = table.findIndex((r) => r.me) + 1;
  const canExpress = cur.step === 'plan' || cur.step === 'training';
  const scene = cur.step === 'review' ? 'vestiaire' : cur.step === 'match' || cur.step === 'selection' ? 'stade' : 'terrain';
  const dp = season.defaultProgram || {};
  const e = V13() ? calWeek(season) : null;
  const matchTile = opp ? `<div class="tile cyan"><span class="t-k">${esc(V13() ? compTag(cur.fixture, season) : 'Prochain match')} · ${cur.fixture.home ? 'domicile' : 'extérieur'}</span>
      <div class="vs">${cur.fixture.home ? `${crestSvg(ac, 40)}<b>${esc(ac.short)}</b><em>–</em><b>${esc(opp.short)}</b>${oppCrest(opp, 40)}` : `${oppCrest(opp, 40)}<b>${esc(opp.short)}</b><em>–</em><b>${esc(ac.short)}</b>${crestSvg(ac, 40)}`}</div>
      <span class="t-s">${esc(opp.name)} · ${esc(STYLE_LABEL[opp.style])}, ${esc(opp.formation)}</span></div>`
    : `<div class="tile cyan"><span class="t-k">${esc(e ? e.ph : '')}</span><span class="t-h">${esc(e ? KIND_LABEL[e.k] : '')}</span>
      <span class="t-s">${esc(e?.k === 'cup' ? `Éliminé de la ${season.cup?.name || 'coupe'} : week-end libre.` : 'Pas de match officiel cette semaine : travail, récupération, préparation.')}</span></div>`;
  return `<div class="g-board">
    ${lastAdvance ? advanceCard() : ''}
    <button class="tile hero span2" id="hGo"><span class="art">${tileArt(scene, ac.colors, scene === 'vestiaire' ? p.number : ac.short)}</span>
      <span class="t-go">Continuer ›</span><span class="t-k">${esc(info.k)} · semaine ${season.week}</span><span class="t-h">${esc(info.h)}</span><span class="t-s">${esc(info.s)}</span></button>
    ${matchTile}
    <div class="tile dark"><span class="t-k">État du joueur</span>
      ${gauge('Forme', me.form + 3, 6, me.form >= 0.5 ? '#6ee7a0' : me.form <= -0.5 ? '#ff7a6b' : '#ffd23f', formTxt(me.form))}
      ${gauge('Fatigue', me.fatigue, 100, me.fatigue >= 60 ? '#ff7a6b' : me.fatigue <= 30 ? '#6ee7a0' : '#ffd23f')}
      ${gauge('Confiance', me.trust, 100, me.trust >= 62 ? '#6ee7a0' : me.trust <= 40 ? '#ff7a6b' : '#3ec7ff')}
      ${me.injured ? `<span class="t-s ko">${esc(me.injury ? `${me.injury.label} : ` : '')}indisponible ${me.injured > 1 ? `${me.injured} semaines` : 'ce week-end'}.</span>` : ''}</div>
    ${V13() ? `<div class="tile lime adv-tile"><span class="t-k">Avancer · programme ${dp.mode === 'custom' && dp.skills?.length ? 'enregistré' : 'du coach'}</span>
      <span class="t-s">Matchs simulés, arrêt avant chaque décision importante.</span>
      <div class="g-row adv-btns">${canExpress ? '<button class="g-btn" id="hExpress">Séances express</button>' : ''}<button class="g-btn" data-adv="1">1 semaine</button><button class="g-btn" data-adv="4">4 semaines</button><button class="g-btn go" data-adv="event">Prochain temps fort</button></div></div>` : ''}
    ${!V13() && canExpress ? `<button class="tile lime" id="hExpress"><span class="t-k">Semaine express</span><span class="t-h">Programme ${dp.mode === 'custom' && dp.skills?.length ? 'enregistré' : 'du coach'}</span>
      <span class="t-s">${esc(programLabel(dp.mode === 'custom' && dp.skills?.length ? dp.skills : cur.advice.skills))} · intensité adaptée à la fatigue</span></button>` : ''}
    <div class="tile pink"><span class="t-k">Dernier match</span>${lm ? `<span class="t-big">${lm.played ? f1(lm.rating) : '—'}</span>
      <span class="t-s">${lm.home ? `${esc(ac.short)} ${lm.gf}–${lm.ga} ${esc(lm.oppShort || teamShort(lm.oppId))}` : `${esc(lm.oppShort || teamShort(lm.oppId))} ${lm.ga}–${lm.gf} ${esc(ac.short)}`} · ${esc(STATUS_LABEL[lm.status])}</span>` : '<span class="t-h">Pas encore de match</span>'}</div>
    <button class="tile violet" data-goto="joueur"><span class="t-k">Progression</span>
      <span class="t-h">${me.ovr - me.startOvr > 0 ? `Niveau +${me.ovr - me.startOvr}` : `Niveau ${me.ovr}`}</span>
      <span class="t-s">${ups.length ? ups.map((u) => `${esc(SKILLS[u.k].label)} ${u.to}`).join(' · ') : 'Chaque match et chaque séance remplissent vos jauges.'}</span></button>
    <button class="tile gold" data-goto="competitions"><span class="t-k">${esc(season.league.name)}</span><span class="t-big">${rank}<small>e</small></span>
      <span class="t-s">${table[rank - 1].pts} pts · ${table[rank - 1].p} J${season.cup ? ` · ${esc(cupRunLabel(season.cup))}` : ''}</span></button>
    ${V13() ? objectivesTile() : ''}
    ${V13() ? hierarchyTile() : ''}
    <div class="tile dark span2-l"><span class="t-k">Calendrier</span>${stripHtml()}</div>
  </div>`;
}

function advanceCard() {
  const a = lastAdvance;
  const res = a.weeks.filter((w) => w.match && !w.match.none && w.match.gf != null).slice(-6);
  return `<div class="tile dark span2 adv-card"><span class="t-k">Avance rapide · ${a.done} semaine${a.done > 1 ? 's' : ''}</span>
    <span class="t-h">${esc(a.stop ? a.stop.text : 'Semaines jouées.')}</span>
    <span class="t-s">${res.length ? res.map((w) => `S${w.week} ${w.match.gf}-${w.match.ga}${w.match.played ? ` (${f1(w.match.rating)})` : ''}`).join(' · ') : 'Pas de match officiel joué.'}</span>
    <button class="g-btn" id="hAdvOk">OK</button></div>`;
}

function objectivesTile() {
  const list = objectiveStatus(S());
  if (!list.length) return '';
  return `<div class="tile dark obj-tile"><span class="t-k">Objectifs de la saison</span>${list.map((o) => `<div class="obj ${o.ok ? 'ok' : ''}"><i>${o.ok ? '✓' : '○'}</i><span>${esc(o.label)}</span><b>${esc(o.txt)}</b></div>`).join('')}</div>`;
}

/** Place dans la hiérarchie du club (au poste, dans sa catégorie et au-dessus). */
function hierarchy() {
  const season = S(), me = season.me, pos = season.position;
  const mine = season.squad.filter((m) => m.pos === pos);
  const rank = 1 + mine.filter((m) => m.ovr > me.ovr).length;
  const up = nextCat(season.cat);
  const upList = (season.upperSquad || []).filter((m) => m.pos === pos);
  const upRank = upList.length ? 1 + upList.filter((m) => m.ovr > me.ovr).length : null;
  return { rank, of: mine.length + 1, up, upRank, upOf: upList.length + 1, upLevel: up ? season.levels?.[up] : null };
}

function hierarchyTile() {
  const h = hierarchy(), season = S();
  return `<button class="tile ghost" data-goto="club"><span class="t-k">Hiérarchie au poste</span>
    <span class="t-h">${h.rank}<small>e</small> sur ${h.of} en ${esc(CAT[season.cat].label)}</span>
    <span class="t-s">${h.up && h.upRank ? `En ${esc(CAT[h.up].label)} : vous seriez ${h.upRank}e sur ${h.upOf} (niveau moyen ${Math.round(h.upLevel)}).` : 'Groupe le plus élevé du club.'}</span></button>`;
}

function bindHome() {
  const info = stepInfo();
  $('#hGo')?.addEventListener('click', () => { lastAdvance = null; view = info.go; renderSeason(); });
  $('#hExpress')?.addEventListener('click', expressWeek);
  $('#hAdvOk')?.addEventListener('click', () => { lastAdvance = null; renderSeason(); });
  $$('#sView [data-adv]').forEach((b) => b.addEventListener('click', () => fastForward(b.dataset.adv)));
  $$('#sView [data-goto]').forEach((b) => b.addEventListener('click', () => { view = b.dataset.goto; renderSeason(); }));
}

/** Avance rapide : n semaines ou jusqu'au prochain temps fort (arrêt automatique avant les décisions). */
async function fastForward(mode) {
  api.busy(true, mode === 'event' ? 'La saison avance jusqu’au prochain temps fort…' : 'Les semaines passent…');
  await nextFrame();
  const r = advance(C(), mode === 'event' ? { untilEvent: true } : { weeks: Number(mode) });
  save();
  api.busy(false);
  lastAdvance = r;
  const season = S();
  if (season.phase === 'over' || C().pending) { view = 'accueil'; renderSeason(); return; }
  const cur = season.cur;
  view = cur?.event && !cur.event.choice && cur.event.major && cur.step === 'event' ? 'flow' : 'accueil';
  if (r.done === 0 && r.stop?.why === 'event' && cur.step !== 'event') {
    api.flash?.('Une décision importante arrive cette semaine : terminez d’abord les séances.');
    view = 'entrainement';
  }
  renderSeason();
}

/** Semaine express : programme par défaut (ou du coach), séances simulées selon la fatigue. */
function expressWeek() {
  const season = S();
  const dp = season.defaultProgram;
  if (season.cur.step === 'plan') {
    if (dp?.mode === 'custom' && dp.skills?.length) setProgram(season, { mode: 'custom', skills: dp.skills });
    else setProgram(season, { mode: 'coach' });
    confirmPlan(season);
  }
  simulateTraining(season);
  save();
  view = ['event', 'selection', 'match'].includes(season.cur.step) ? 'flow' : 'accueil';
  api.flash?.('Séances simulées : la progression est dans « Mon joueur ».');
  renderSeason();
}

const KIND_SHORT = { reprise: 'Rep', prep: 'Prép', friendly: 'Am', league: 'J', cup: 'C', recovery: 'Réc', break: 'Trêve', mid: 'Bilan', end: 'Fin' };

function stripHtml() {
  const season = S();
  const cells = [];
  if (!V13()) {
    for (let w = 1; w <= SEASON_WEEKS; w++) cells.push(stripCell(season, w, `S${w}`));
    return `<div class="week-strip" aria-label="Calendrier">${cells.join('')}</div>`;
  }
  const len = seasonLength(season);
  const from = Math.max(1, Math.min(season.week - 3, len - 11));
  for (let w = from; w <= Math.min(len, from + 11); w++) {
    const e = calWeek(season, w);
    cells.push(stripCell(season, w, e.k === 'league' ? `J${e.r}` : e.k === 'cup' ? `C${e.c}` : KIND_SHORT[e.k], e.k));
  }
  return `<div class="week-strip w12" aria-label="Calendrier">${cells.join('')}</div>`;
}

function stripCell(season, w, label, kind = 'league') {
  const h = season.history[w - 1];
  let cls = `k-${kind}`, top = label, sub = '';
  if (h) {
    const m = h.match;
    if (m && !m.none && m.gf != null) {
      cls += ` done r${m.gf > m.ga ? 'V' : m.gf < m.ga ? 'D' : 'N'}`;
      sub = `${m.gf}-${m.ga}`;
      top = h.selection.status === 'titulaire' ? 'T' : h.selection.status === 'remplacant' ? (m.played ? 'E' : 'R') : '—';
      if (m.callUp) top += '↑';
    } else { cls += ' done'; sub = '·'; }
  } else if (w === season.week) { cls += ' now'; sub = '…'; }
  return `<div class="wk ${cls}" title="Semaine ${w}"><b>${esc(top)}</b><small>${sub ? esc(sub) : '&nbsp;'}</small></div>`;
}

// ================================================================ mon joueur
function playerHtml() {
  const season = S(), me = season.me, p = P(), ac = AC();
  const fam = season.family;
  const st = me.store;
  const key = new Set(keySkills(fam, 6));
  const s = me.stats;
  const avg = s.ratings.length ? s.ratings.reduce((a, b) => a + b, 0) / s.ratings.length : null;
  return `<div class="g-pane"><div class="side">
      ${playerCard(p, me, ac)}
      <div class="g-card"><span class="g-kicker">Saison</span><div class="mini-stats">
        <div><b>${s.apps}</b><small>Matchs</small></div><div><b>${s.starts}</b><small>Titulaire</small></div><div><b>${f1(avg)}</b><small>Note moy.</small></div>
        ${fam === 'GK' ? `<div><b>${s.saves}</b><small>Arrêts</small></div><div><b>${s.cleanSheets}</b><small>Sans encaisser</small></div>` : `<div><b>${s.goals}</b><small>Buts</small></div><div><b>${s.assists}</b><small>Passes déc.</small></div>`}
        <div><b>${s.trainings}</b><small>Séances</small></div></div>
        ${s.ratings.length ? `<div class="ratings">${s.ratings.slice(-14).map((r) => `<span class="${r >= 6.8 ? 'ok' : r < 5.8 ? 'ko' : ''}">${f1(r)}</span>`).join('')}</div>` : ''}
        ${V13() && Object.keys(s.byComp || {}).length ? `<table class="mini-tab"><thead><tr><th></th><th>M</th><th>Tit.</th><th>${fam === 'GK' ? 'Arr.' : 'B'}</th><th>${fam === 'GK' || fam === 'CB' ? 'CS' : 'PD'}</th><th>Note</th></tr></thead><tbody>
          ${Object.entries(s.byComp).map(([k, v]) => `<tr><td>${esc(k === 'upper' ? `${CAT[nextCat(season.cat)]?.label || 'Sup.'} (convoc.)` : COMP_LABEL[k] || k)}</td><td>${v.apps}</td><td>${v.starts}</td><td>${fam === 'GK' ? v.saves : v.goals}</td><td>${fam === 'GK' || fam === 'CB' ? v.cs : v.assists}</td><td>${v.n ? f1(v.rsum / v.n) : '—'}</td></tr>`).join('')}</tbody></table>` : ''}</div>
      <div class="g-card"><span class="g-kicker">Tempérament</span>${Object.entries(me.traits || {}).map(([k, v]) => gauge(TRAIT_LABELS[k] || k, v, 100, '#9fb0cc', Math.round(v))).join('')}
        <p class="fine">Traits de caractère : ils orientent votre jeu (engagement dans les duels, volume de course) et ne s’entraînent pas.</p></div>
    </div>
    <div class="body"><div class="g-card"><span class="g-kicker">Habilités · jauges d’expérience</span>
      <p class="fine">Une habilité gagne +1 quand sa jauge atteint 100 %. ★ habilité clé du poste ; (+n) gain depuis l’arrivée au centre.</p></div>
      <div class="sk-groups">${skillGroupsFor(fam).map((g) => `<div class="sk-group" style="--gc:${g.color}"><h4>${esc(g.label)}</h4>
        ${g.skills.map((k) => { const d = st.skills[k] - (me.startSkills?.[k] ?? st.skills[k]); const x = Math.round(st.sxp[k] || 0); return `<div class="sk ${key.has(k) ? 'key' : ''}" title="${esc(SKILLS[k].fx)}"><span>${esc(SKILLS[k].label)}${d > 0 ? ` <em class="up">+${d}</em>` : ''}</span><b>${st.skills[k]}</b>
          <span class="xp"><i style="width:${x}%"></i></span><small>${x} % · ${esc(SKILLS[k].fx)}</small></div>`; }).join('')}</div>`).join('')}</div>
    </div></div>`;
}

function playerCard(p, me, ac) {
  return `<div class="pcard" style="--club1:${ac.colors[0]};--club2:${ac.colors[1]}">
    <div class="pc-ovr">${me.ovr}<small>Niveau</small></div><div class="pc-pos">${esc(POSITIONS[p.position].abbr)}</div>
    <div class="pc-jersey">${jerseySvg(ac.colors, p.number, { pattern: kitPattern(ac.id), size: 76, id: 'pjs' })}</div>
    <div class="pc-art">${avatarSvg(p, { kit: ac.colors, size: 170, id: 'pav', clubId: ac.id })}</div>
    <div class="pc-name">${esc(p.firstName)} ${esc(p.lastName)}</div>
    <div class="pc-sub">${esc(POSITIONS[p.position].label)} · ${C()?.birth && S()?.start ? ageNow(C()) : p.age} ans · n° ${p.number}</div></div>`;
}

// ================================================================ entraînement
function trainingHtml() {
  const season = S(), cur = season.cur, me = season.me;
  const fam = season.family;
  const editable = cur.step === 'plan' || cur.step === 'training';
  const prog = cur.program;
  const sel = draftSkills ?? (prog.mode === 'custom' ? prog.skills.slice() : null);
  const mode = sel ? 'custom' : 'coach';
  const showSkills = sel && sel.length ? sel : prog.skills;
  const next = nextSessionIndex(season);
  const reco = suggestedIntensity(me.fatigue);
  const lastP = cur.progress.filter((x) => x.kind === 'training').at(-1);
  const dp = season.defaultProgram || { mode: 'coach', skills: [], intensity: 'auto' };
  return `<div class="g-pane"><div class="side">
      <div class="g-card coach-card"><span class="g-kicker">Le coach · ${esc(cur.advice.title)}</span><p>« ${esc(cur.advice.consigne)} »</p>
        <p class="fine">${esc(cur.advice.why)} Recommandé : <b>${esc(programLabel(cur.advice.skills))}</b>.</p></div>
      <div class="mode-tiles">
        <button class="tile cyan ${mode === 'coach' ? 'on' : ''}" data-mode="coach" ${editable ? '' : 'disabled'}><span class="t-k">Mode</span><span class="t-h">Coach</span><span class="t-s">Programme recommandé</span></button>
        <button class="tile violet ${mode === 'custom' ? 'on' : ''}" data-mode="custom" ${editable ? '' : 'disabled'}><span class="t-k">Mode</span><span class="t-h">Perso</span><span class="t-s">1 à 3 habilités</span></button>
        <button class="tile lime" id="tExpress" ${editable ? '' : 'disabled'}><span class="t-k">Mode</span><span class="t-h">Express</span><span class="t-s">Simuler la semaine</span></button>
      </div>
      <div class="g-card"><span class="g-kicker">Programme par défaut</span>
        <p class="fine">${dp.mode === 'custom' && dp.skills?.length ? `Enregistré : <b>${esc(programLabel(dp.skills))}</b>.` : 'Actuellement : le programme recommandé par le coach.'} Il prépare chaque nouvelle semaine et la semaine express.</p>
        <div class="seg" role="group" aria-label="Intensité express">${[['auto', 'Auto'], ['recup', 'Récup.'], ['normale', 'Normale'], ['intense', 'Intense']].map(([id, l]) => `<button data-dint="${id}" class="${(dp.intensity || 'auto') === id ? 'on' : ''}">${l}</button>`).join('')}</div>
        <p class="fine">Auto : le staff adapte chaque séance à la fatigue. Récupération imposée si vous êtes usé ou touché.</p>
        <label class="chk"><input type="checkbox" id="tSaveDef" ${saveDefault ? 'checked' : ''}> Garder le programme de cette semaine comme programme par défaut</label></div>
    </div>
    <div class="body">
      <div class="g-card"><span class="g-kicker">Habilités travaillées · ${mode === 'coach' ? 'programme du coach' : 'programme personnalisé'}</span>
        <div class="g-row chosen">${showSkills.map((k) => `<span class="g-chip" style="border-color:${groupOf(fam, k).color}">${esc(SKILLS[k].label)} <b>${me.store.skills[k]}</b> <small>${Math.round(me.store.sxp[k] || 0)} %</small></span>`).join('')}</div>
      </div>
      <div class="sess12">${cur.sessions.map((s, i) => sessionTile(s, i, editable && i === next, reco)).join('')}</div>
      ${cur.step === 'plan' ? '<div class="g-row"><button class="g-btn go" id="tStart">Commencer la semaine ›</button></div>' : ''}
      ${cur.step === 'training' && next >= 0 ? '<div class="g-row"><button class="g-btn" id="tAll">Simuler les séances restantes</button></div>' : ''}
      ${mode === 'custom' && editable ? `<div class="g-card" id="tPicker"><span class="g-kicker">Programme personnalisé</span><p class="fine">Choisissez une à trois habilités (${sel.length}/3). Elles reçoivent l’essentiel du travail ; chaque atelier sollicite aussi ses habilités naturelles.</p>
          <div class="sk-groups pick">${skillGroupsFor(fam).map((g) => `<div class="sk-group" style="--gc:${g.color}"><h4>${esc(g.label)}</h4>
          ${g.skills.map((k) => `<button class="sk ${sel.includes(k) ? 'on' : ''}" data-sk="${k}" title="${esc(SKILLS[k].fx)}"><span>${esc(SKILLS[k].label)}</span><b>${me.store.skills[k]}</b><span class="xp"><i style="width:${Math.round(me.store.sxp[k] || 0)}%"></i></span></button>`).join('')}</div>`).join('')}</div>
          <div class="g-row"><button class="g-btn go" id="tApply" ${sel.length ? '' : 'disabled'}>Appliquer ce programme</button></div></div>` : ''}
      ${!editable ? '<p class="fine">Les séances de la semaine sont terminées. Le programme par défaut reste modifiable à tout moment.</p>' : ''}
      ${lastP ? progressMini(lastP) : ''}
      ${notesHtml()}
    </div></div>`;
}

function sessionTile(s, i, active, reco) {
  const K = SESSION_KINDS[s.kind] || SESSION_KINDS.tech;
  const tpl = s.templateId ? TEMPLATES[s.templateId] : null;
  const g = groupOf(S().family, s.skill);
  if (s.done) {
    return `<div class="tile dark done ${s.guest ? 'guest' : ''}" style="--tk:${g.color}"><span class="score ${s.score >= 60 ? 'ok' : s.score < 45 ? 'ko' : ''}">${s.score}</span>
      <span class="t-k">${esc(s.day)} · ${esc(K.short)}</span><span class="t-h">${esc(s.title)}</span>
      <span class="t-s">${s.played ? 'Jouée' : 'Simulée'} · ${esc(INTENSITIES[s.intensity].label)} · +${s.gain} % d’expérience${s.knock ? ' · <b class="ko">pépin</b>' : ''}</span></div>`;
  }
  return `<div class="tile ${active ? 'dark on' : 'ghost'} sess-tile ${s.guest ? 'guest' : ''}" style="--tk:${g.color}"><span class="t-k">${esc(s.day)} · ${esc(K.short)} · ${esc(SKILLS[s.skill].label)}</span>
    <span class="t-h">${esc(s.title)}</span><span class="t-s">${esc(s.form || '')}</span>
    ${active ? `<div class="seg intens" role="group" aria-label="Intensité">${Object.values(INTENSITIES).map((I) => `<button data-int="${I.id}" class="${s.intensity === I.id ? 'on' : ''} ${I.id === reco ? 'reco' : ''}">${I.label}</button>`).join('')}</div>
    <div class="g-row">${tpl && !s.rehab ? `<button class="g-btn go" data-play="${i}">Jouer</button>` : ''}<button class="g-btn" data-sim="${i}">${s.rehab ? 'Suivre les soins' : tpl ? 'Simuler' : 'Participer'}</button></div>` : ''}</div>`;
}

function bindTraining() {
  const season = S(), cur = season.cur;
  const editable = cur.step === 'plan' || cur.step === 'training';
  const i = nextSessionIndex(season);
  const intensity = () => season.defaultProgram?.intensity;
  $$('#sView [data-mode]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.mode === 'coach') { draftSkills = null; setProgram(season, { mode: 'coach', saveDefault, intensity: intensity() }); save(); }
    else draftSkills = cur.program.mode === 'custom' ? cur.program.skills.slice() : [];
    renderSeason();
  }));
  $$('#sView [data-sk]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.sk;
    draftSkills = draftSkills.includes(k) ? draftSkills.filter((x) => x !== k) : draftSkills.length >= 3 ? [...draftSkills.slice(1), k] : [...draftSkills, k];
    renderSeason();
  }));
  $('#tApply')?.addEventListener('click', () => {
    setProgram(season, { mode: 'custom', skills: draftSkills, saveDefault, intensity: intensity() });
    draftSkills = null; save(); renderSeason();
  });
  $('#tSaveDef')?.addEventListener('change', (e) => {
    saveDefault = e.target.checked;
    if (saveDefault) setProgram(season, { mode: cur.program.mode, skills: cur.program.skills, saveDefault: true, intensity: intensity() });
    save(); renderSeason();
  });
  $$('#sView [data-dint]').forEach((b) => b.addEventListener('click', () => {
    season.defaultProgram = { ...(season.defaultProgram || { mode: 'coach', skills: [] }), intensity: b.dataset.dint };
    save(); renderSeason();
  }));
  $('#tExpress')?.addEventListener('click', () => { if (editable) expressWeek(); });
  $('#tStart')?.addEventListener('click', () => { confirmPlan(season); save(); renderSeason(); });
  $$('#sView [data-int]').forEach((b) => b.addEventListener('click', () => { if (cur.step === 'plan') confirmPlan(season); cur.sessions[i].intensity = b.dataset.int; save(); renderSeason(); }));
  $('#sView [data-sim]')?.addEventListener('click', () => { if (cur.step === 'plan') confirmPlan(season); completeSession(season, i, {}); save(); afterTraining(); });
  $('#sView [data-play]')?.addEventListener('click', () => { if (cur.step === 'plan') confirmPlan(season); save(); playSession(i); });
  $('#tAll')?.addEventListener('click', () => { simulateTraining(season); save(); afterTraining(); });
}

function afterTraining() {
  const step = S().cur.step;
  if (step !== 'training') view = ['event', 'selection', 'match'].includes(step) ? 'flow' : 'accueil';
  renderSeason();
}

/** Séance jouée : un atelier du moteur, dans sa variante de la semaine. */
function playSession(i) {
  const season = S(), s = season.cur.sessions[i];
  const prof = liveProfile();
  const kind = s.kind === 'tactic' ? 'tactic' : 'tech';
  const variant = s.variant || 0;
  const seed = findDrillSeed(s.templateId, prof, hashSeed(`train:${season.seed}:${season.week}:${i}`) % 100000, variant);
  openDrill({
    templateId: s.templateId, profile: prof, seed, kind, variant,
    kicker: `${s.day} · ${SKILLS[s.skill].label}${variant ? ` · ${VARIANT_LABEL[variant]}` : ''}`,
    evaluate: async (run, choiceId) => {
      if (kind === 'tech') {
        const score = run.result.score ?? 0.4;
        completeSession(season, i, { score, played: true });
        save();
        return { score };
      }
      api.busy(true, 'Le staff rejoue la situation avec les autres options…');
      await nextFrame();
      const evaln = evaluateOptions(s.templateId, prof, seed, 4, variant);
      const reading = evaln ? readingScore(evaln, choiceId) : 0.6;
      const best = evaln ? [...evaln.options].sort((a, b) => b.mean - a.mean)[0] : null;
      completeSession(season, i, { score: reading, played: true });
      save();
      api.busy(false);
      return { score: reading, choice: choiceId, bestLabel: best?.label, cf: summarizeEval(evaln) };
    },
    onContinue: () => { afterTraining(); api.showScreen('season'); },
    onQuit: () => { renderSeason(); api.showScreen('season'); },
  });
  api.showScreen('drill');
}

function notesHtml() {
  const notes = S().cur?.notes || [];
  if (!notes.length) return '';
  return `<div class="g-card wk-notes"><span class="g-kicker">Cette semaine</span>${notes.slice(-6).map((n) => `<p class="fine ${n.type === 'good' ? 'ok' : 'ko'}">${esc(n.text)}</p>`).join('')}</div>`;
}

// ================================================================ progression (jauges animées)
function pgCard(d, fam) {
  const g = groupOf(fam, d.k);
  return `<div class="pg ${d.ups ? 'up' : ''}" style="--gc:${g.color}" data-w0="${d.beforeXp}" data-w1="${d.ups ? 100 : d.afterXp}" data-after="${d.afterXp}" data-ups="${d.ups}">
    <div class="pg-h"><b>${esc(SKILLS[d.k].label)}</b><em>${d.ups ? `${d.before} → ${d.after}` : d.after}</em></div>
    <div class="pg-bar"><i class="gain" style="width:${d.beforeXp}%"></i><i class="base" style="width:${d.beforeXp}%"></i></div>
    <small>+${f1(d.gained)} % · jauge ${d.afterXp} %</small>${d.ups ? `<span class="lvl-up">+${d.ups}</span>` : ''}</div>`;
}

function progressMini(entry) {
  const fam = S().family;
  return `<div class="g-card"><span class="g-kicker">${esc(entry.label)} · +${entry.total} % (×${f1(entry.mult)})</span>
    <div class="prog-mini">${entry.detail.slice(0, 4).map((d) => pgCard(d, fam)).join('')}</div></div>`;
}

function progressHtml() {
  const season = S(), cur = season.cur, m = cur.match, ac = AC();
  const fam = season.family;
  const entry = cur.progress.find((x) => x.kind === 'match') || cur.progress.find((x) => x.kind === 'alt') || cur.progress.filter((x) => x.kind === 'training').sort((a, b) => b.total - a.total)[0] || null;
  const week = cur.progress.reduce((a, x) => a + x.total, 0);
  const none = !!m.none;
  const oppS = none ? '' : (m.oppShort || teamShort(m.oppId));
  const res = none ? (cur.alt ? cur.alt.label : 'Week-end sans match') : m.gf > m.ga ? 'Victoire' : m.gf < m.ga ? 'Défaite' : (m.comp === 'cup' ? 'Match nul (tirs au but)' : 'Match nul');
  const score = none ? (V13() ? KIND_LABEL[calWeek(season).k] : '') : m.home ? `${ac.short} ${m.gf}–${m.ga} ${oppS}` : `${oppS} ${m.ga}–${m.gf} ${ac.short}`;
  const last = V13() && season.week >= seasonLength(season);
  const mid = V13() && calWeek(season).k === 'mid' ? seasonReview(season, { mid: true }) : null;
  const ups = cur.progress.flatMap((x) => x.ups);
  const rc = m.played ? (m.rating >= 7.5 ? 'top' : m.rating >= 6.5 ? 'ok' : m.rating >= 5.5 ? 'mid' : 'ko') : 'mid';
  return `<div class="prog12"><div class="rate r-${rc}">
      <span class="g-kicker">${esc(res)} · ${esc(score)}</span>
      <div class="t-big">${m.played ? f1(m.rating) : '—'}</div>
      <p>${m.played ? `${m.sub ? 'Entré à la mi-temps' : 'Titulaire'} · ${m.minutes} min${m.simulated ? ' · simulé' : ''}${m.callUp ? ` · avec les ${esc(CAT[nextCat(season.cat)]?.label || '')}` : ''}` : esc(STATUS_LABEL[cur.selection.status])}</p>
      ${entry ? `<p class="fine">${m.played ? 'Multiplicateur de la note' : 'Activité du week-end'} : ×${f1(entry.mult)} · +${entry.total} %</p>` : ''}
      <p class="fine">Semaine : +${week} % au total${ups.length ? ` · ${ups.length} habilité${ups.length > 1 ? 's' : ''} en hausse` : ''}</p>
      <button class="g-btn go" id="pNext">${last ? 'Bilan de la saison ›' : !V13() && season.week >= SEASON_WEEKS ? 'Bilan des huit semaines ›' : 'Semaine suivante ›'}</button>
      <button class="g-btn" id="pDetail">Détail de la semaine</button></div>
    <div class="list">${mid ? `<div class="g-card mid-card"><span class="g-kicker">Bilan de mi-saison</span><p>${esc(mid.verdict)}</p>
        <p class="fine">${mid.apps} matchs (${mid.starts} titulaire) · note moyenne ${f1(mid.avg)} · niveau ${mid.delta >= 0 ? '+' : ''}${mid.delta} · ${mid.rank}e au classement.</p>
        ${objectiveStatus(season).map((o) => `<p class="fine ${o.ok ? 'ok' : ''}">${o.ok ? '✓' : '○'} ${esc(o.label)} — ${esc(o.txt)}</p>`).join('')}</div>` : ''}
      ${entry ? entry.detail.map((d) => pgCard(d, fam)).join('') : '<div class="g-card"><p>Pas d’expérience de match cette semaine.</p></div>'}
      ${m.played && (m.highlights || []).length ? `<div class="g-card hl"><span class="g-kicker">Moments clés</span>${m.highlights.filter((h) => Math.abs(h.delta) >= 0.2).slice(0, 4).map((h) => `<p class="fine"><span class="${h.delta >= 0 ? 'ok' : 'ko'}">${h.delta >= 0 ? '+' : ''}${f1(h.delta)}</span> ${h.t}′ ${esc(h.text)}</p>`).join('')}</div>` : ''}
    </div></div>
    <div class="prog-detail" id="pWeek" hidden>${weekDetailHtml()}</div>`;
}

function weekDetailHtml() {
  const season = S(), cur = season.cur, me = season.me;
  const e = V13() ? calWeek(season) : null;
  const day = (e ? (e.k === 'league' ? season.league.results[e.r - 1] : null) : season.league.results[season.week - 1]) || [];
  const tr = Math.round(me.trust - cur.trust0);
  return `<div class="g-pane"><div class="side"><div class="g-card"><span class="g-kicker">Semaine ${season.week}</span>
      <div class="mini-stats"><div><b>${me.ovr}</b><small>Niveau</small></div><div><b>${Math.round(me.trust)} <em class="${tr >= 0 ? 'up' : 'down'}">${tr >= 0 ? '+' : ''}${tr}</em></b><small>Confiance</small></div>
      <div><b>${Math.round(me.fatigue)}</b><small>Fatigue</small></div><div><b>+${Math.round(cur.xpWeek)} %</b><small>Expérience</small></div></div></div>
      <div class="g-card"><span class="g-kicker">${e ? (e.k === 'league' ? `Journée ${e.r}` : KIND_LABEL[e.k]) : `Journée ${season.week}`}</span>${day.map((r) => `<div class="res-row ${r.h === season.academyId || r.a === season.academyId ? 'me' : ''}"><span>${esc(teamShort(r.h))}</span><b>${r.gh} – ${r.ga}</b><span>${esc(teamShort(r.a))}</span></div>`).join('')}</div></div>
    <div class="body">${cur.progress.map((x) => `<div class="g-card"><span class="g-kicker">${esc(x.label)} · +${x.total} % (×${f1(x.mult)})</span><p class="fine">${x.detail.slice(0, 5).map((d) => `${esc(SKILLS[d.k].label)} +${f1(d.gained)} %`).join(' · ')}</p></div>`).join('')}${notesHtml()}</div></div>`;
}

/** Animation des jauges : de l'avant au gain ; un +1 remplit la jauge puis la remet au reliquat. */
function animateGauges(root) {
  const cards = $$('.pg', root);
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    cards.forEach((c, k) => {
      const gain = c.querySelector('i.gain'), base = c.querySelector('i.base');
      const end = () => { base.style.transition = 'none'; base.style.width = '0%'; gain.style.width = `${c.dataset.after}%`; c.classList.add('done'); };
      if (reduce) { if (+c.dataset.ups > 0) end(); else gain.style.width = `${c.dataset.w1}%`; return; }
      setTimeout(() => {
        gain.style.width = `${c.dataset.w1}%`;
        if (+c.dataset.ups > 0) setTimeout(() => { c.classList.add('pop'); end(); }, 1150);
      }, 150 + k * 110);
    });
  }));
}

function bindProgress() {
  animateGauges($('#sView'));
  $('#pNext').addEventListener('click', () => { closeWeek(S(), P()); save(); view = 'accueil'; renderSeason(); });
  $('#pDetail').addEventListener('click', () => { const el = $('#pWeek'); el.hidden = !el.hidden; if (!el.hidden) el.scrollIntoView({ behavior: 'smooth' }); });
}

// ================================================================ événement, sélection, match
function flowHtml() { return S().cur.step === 'event' ? eventHtml() : selectionHtml(); }
function bindFlow() {
  if (S().cur.step === 'event') $$('#sView [data-ev]').forEach((b) => b.addEventListener('click', () => { resolveEvent(S(), P(), b.dataset.ev); save(); renderSeason(); }));
  else bindSelection();
}

function eventHtml() {
  const ev = S().cur.event, ac = AC();
  return `<div class="g-pane"><div class="side"><div class="tile violet event-art"><span class="art">${tileArt('vestiaire', ac.colors, P().number)}</span><span class="t-k">Dans la semaine</span><span class="t-h">${esc(ev.title)}</span></div></div>
    <div class="body"><div class="g-card"><p>${esc(ev.text)}</p></div>
      <div class="choices">${ev.choices.map((c, i) => `<button class="tile ${i ? 'dark' : 'cyan'} choice12" data-ev="${c.id}"><span class="t-h">${esc(c.label)}</span></button>`).join('')}</div>${notesHtml()}</div></div>`;
}

function selectionHtml() {
  const season = S(), cur = season.cur, sel = cur.selection, ac = AC();
  const opp = fixtureOpp();
  const st = sel.status;
  if (!opp) {
    const alts = alternativesFor(season);
    return `<div class="g-pane"><div class="side"><div class="tile hero sel-tile s-repos"><span class="art">${tileArt('terrain', ac.colors)}</span><span class="t-k">Week-end · ${esc(KIND_LABEL[calWeek(season).k])}</span><span class="t-h">${esc(STATUS_LABEL[st])}</span>
        <span class="t-s">${esc(calWeek(season).ph)}</span></div></div>
      <div class="body"><div class="g-card">${sel.reasons.map((r) => `<p class="fine">${esc(r)}</p>`).join('')}<p>Ce week-end peut quand même compter :</p>
        <div class="choices">${alts.map((a) => `<button class="tile dark choice12" data-alt="${a.id}"><span class="t-h">${esc(a.label)}</span><span class="t-s">${esc(a.text)}</span></button>`).join('')}</div></div>${notesHtml()}</div></div>`;
  }
  let actions;
  if (st === 'titulaire' || (st === 'remplacant' && sel.subOn)) {
    actions = `${st === 'remplacant' ? '<p>Le coach vous prévient : vous entrerez à la mi-temps. La première période se joue sans vous.</p>' : ''}
      <p class="fine">Consigne : <b>${esc(cur.advice.title)}</b> — ${esc(cur.advice.consigne)}</p>
      <div class="g-row"><button class="g-btn go" data-mplay>${st === 'remplacant' ? 'Jouer la seconde période' : 'Jouer le match'} ›</button><button class="g-btn" data-msim>Simuler</button></div>
      <p class="fine">Joué ou simulé, l’expérience vient des mêmes actions du moteur : simuler n’est pas pénalisé.</p>`;
  } else {
    const alts = V13() ? alternativesFor(season) : ALTERNATIVES.filter((a) => (st === 'blesse' ? a.id === 'video' : st === 'remplacant' ? a.id !== 'reserve' : true) && a.id !== 'rest');
    actions = `<p>${st === 'remplacant' ? 'Vous resterez sur le banc tout le match. Il y a autre chose à faire de ce week-end :' : st === 'blesse' ? 'Pas de match pour vous. Le staff vous propose :' : 'Vous n’êtes pas dans le groupe. Ce week-end peut quand même compter :'}</p>
      <div class="choices">${alts.map((a) => `<button class="tile dark choice12" data-alt="${a.id}"><span class="t-h">${esc(a.label)}</span><span class="t-s">${esc(a.text)}</span></button>`).join('')}</div>`;
  }
  const evDone = cur.event?.choice ? `<div class="g-card"><span class="g-kicker">${esc(cur.event.title)}</span><p class="fine">${esc(cur.event.result)}</p></div>` : '';
  return `<div class="g-pane"><div class="side">
      <div class="tile hero sel-tile s-${st}"><span class="art">${tileArt('stade', ac.colors)}</span><span class="t-k">${esc(V13() ? compTag(cur.fixture, season) : 'Vendredi · la liste du coach')}</span><span class="t-h">${esc(STATUS_LABEL[st])}</span>
        <div class="vs">${cur.fixture.home ? `${crestSvg(ac, 36)}<b>${esc(ac.short)}</b><em>–</em><b>${esc(opp.short)}</b>${oppCrest(opp, 36)}` : `${oppCrest(opp, 36)}<b>${esc(opp.short)}</b><em>–</em><b>${esc(ac.short)}</b>${crestSvg(ac, 36)}`}</div>
        <span class="t-s">${cur.fixture.home ? 'À domicile' : 'À l’extérieur'} · ${esc(STYLE_LABEL[opp.style])}, ${esc(opp.formation)}</span></div>
      ${evDone}</div>
    <div class="body"><div class="g-card">${sel.reasons.map((r) => `<p class="fine">${esc(r)}</p>`).join('')}${actions}</div>
      <div class="g-card"><span class="g-kicker">Concurrence au poste (${esc(POSITIONS[season.position].label)}${cur.callUp ? ` · ${esc(CAT[nextCat(season.cat)].label)}` : ''})</span>
      ${sel.competitors.map((c) => `<div class="comp"><b>${esc(c.name)}</b><span class="${c.starts ? 'ok' : ''}">${c.starts ? 'titulaire' : c.bench ? 'remplaçant' : 'non retenu'}</span><small>niveau ${c.ovr} · ${c.form >= 1 ? 'en forme' : c.form <= -1 ? 'en méforme' : 'forme normale'} · fatigue ${c.fatigue}</small></div>`).join('')}</div></div></div>`;
}

function bindSelection() {
  $('#sView [data-mplay]')?.addEventListener('click', playMatch);
  $('#sView [data-msim]')?.addEventListener('click', simulateMatchUI);
  $$('#sView [data-alt]').forEach((b) => b.addEventListener('click', () => {
    chooseAlternative(S(), b.dataset.alt);
    recordWeekMatch(S(), P(), null);
    save(); view = 'progress'; renderSeason();
  }));
}

function prepare(cfg) {
  return (sess) => {
    applyCoachMentality(sess, cfg.mentality);
    if (cfg.sub) enterAtHalftime(sess, cfg.sub);
  };
}

function playMatch() {
  const cfg = weekMatchConfig(S(), liveProfile());
  api.startMatch({
    cfg: { homeClub: cfg.homeClub, awayClub: cfg.awayClub, slot: cfg.slot, player: cfg.player, seed: cfg.seed, halfLength: cfg.halfLength, level: 'key', prepare: prepare(cfg) },
    label: 'Voir ma progression',
    onFinish: (sess) => {
      recordWeekMatch(S(), P(), summarizeLeagueMatch(sess, { simulated: false }));
      save(); view = 'progress'; renderSeason(); api.showScreen('season');
    },
  });
}

async function simulateMatchUI() {
  api.busy(true, 'Le match se joue…');
  await nextFrame();
  const cfg = weekMatchConfig(S(), liveProfile());
  const sess = createSession({ homeClub: cfg.homeClub, awayClub: cfg.awayClub, slot: cfg.slot, player: cfg.player, seed: cfg.seed, halfLength: cfg.halfLength, level: 'key', headless: true });
  prepare(cfg)(sess);
  sess.match.runToEnd();
  recordWeekMatch(S(), P(), summarizeLeagueMatch(sess, { simulated: true }));
  save();
  api.busy(false);
  view = 'progress';
  renderSeason();
}

// ================================================================ mon club
let clubTab = 'mine';
function squadRows(list, withMe) {
  const season = S(), me = season.me, p = P();
  const order = ['GK', 'RB', 'CB', 'LB', 'DM', 'CM', 'AM', 'RW', 'LW', 'ST'];
  const rows = list.map((m) => ({ ...m, me: false }));
  if (withMe) rows.push({ id: 'me', name: `${p.firstName} ${p.lastName}`, number: p.number, pos: p.position, ovr: me.ovr, form: me.form, fatigue: me.fatigue, apps: me.stats.apps, goals: me.stats.goals, tag: null, me: true, by: C().birth ? Number(C().birth.slice(0, 4)) : null });
  rows.sort((a, b) => order.indexOf(a.pos) - order.indexOf(b.pos) || b.ovr - a.ovr);
  const formIc = (f) => (f >= 1 ? '▲' : f <= -1 ? '▼' : '•');
  return rows.map((m) => `<div class="sq a13 ${m.me ? 'me' : ''} ${m.pos === season.position && !m.me ? 'rival' : ''}">
        <span class="n">${m.number}</span><span class="pos">${esc(POSITIONS[m.pos]?.abbr || m.pos)}</span><span class="nm">${esc(m.name)}${m.tag === 'capitaine' ? ' <em>(C)</em>' : ''}${m.inj > 0 ? ' <em class="ko">✚</em>' : ''}</span>
        <span class="ag">${m.by != null && V13() ? `${ageIn(m.by, season.year)} a` : ''}</span><span class="lv">${Math.round(m.ovr)}</span><span class="fm ${m.form >= 1 ? 'ok' : m.form <= -1 ? 'ko' : ''}">${formIc(m.form)}</span><span class="ap">${m.apps} m · ${m.goals} b</span></div>`).join('');
}

function clubHtml() {
  const season = S(), me = season.me, ac = AC();
  const world = C().world;
  const up = V13() ? nextCat(season.cat) : null;
  const tabs = V13() ? [['mine', `Mon groupe (${CAT[season.cat].label})`], ...(season.upperSquad?.length ? [['upper', CAT[up].label]] : []), ['world', 'Le monde']] : [];
  if (!tabs.some((t) => t[0] === clubTab)) clubTab = 'mine';
  let body;
  if (clubTab === 'upper') {
    body = `<div class="g-card"><span class="g-kicker">${esc(CAT[up].long)} · niveau moyen ${Math.round(season.levels?.[up] ?? 0)}</span>
      <p class="fine">Le groupe au-dessus du vôtre : ceux qu’il faudra dépasser pour une convocation ou un surclassement.</p>
      <div class="squad">${squadRows(season.upperSquad, false)}</div></div>`;
  } else if (clubTab === 'world') {
    const watch = Object.values(world?.players || {}).filter((x) => x.tag === 'watch' && x.cat === season.cat).sort((a, b) => b.ovr - a.ovr).slice(0, 12);
    const news = (world?.news || []).slice(0, 10);
    body = `<div class="g-card"><span class="g-kicker">Joueurs à suivre · ${esc(CAT[season.cat].label)}</span>
      <p class="fine">Les meilleurs jeunes des clubs adverses : ils progressent, changent de catégorie et vous retrouveront.</p>
      ${watch.map((x) => `<div class="sq w13"><span class="pos">${esc(POSITIONS[x.pos]?.abbr || x.pos)}</span><span class="nm">${esc(x.name)}</span><span class="ag">${ageIn(x.by, season.year)} a</span><span class="ap">${esc(world.clubs[x.club]?.short || '')}</span><span class="lv">${Math.round(x.ovr)}</span></div>`).join('') || '<p class="fine">—</p>'}</div>
      <div class="g-card"><span class="g-kicker">Dans votre club</span>${news.length ? news.map((n) => `<p class="fine">${esc(n.t)}</p>`).join('') : '<p class="fine">Les mouvements du club apparaîtront à l’intersaison.</p>'}</div>`;
  } else if (season.phase === 'over') {
    body = `<div class="g-card"><span class="g-kicker">Intersaison</span><p class="fine">Les effectifs se recomposent : départs, promotions, recrues. Votre groupe de la saison prochaine dépendra de la décision du club.</p>
      ${(world?.news || []).filter((n) => n.y >= season.year).slice(0, 12).map((n) => `<p class="fine">${esc(n.t)}</p>`).join('')}</div>`;
  } else {
    body = `<div class="g-card"><span class="g-kicker">Effectif ${esc(V13() ? CAT[season.cat].label : 'U17')} · ${esc(season.formation)}</span>
      <p class="fine">Âges, niveaux et formes évoluent chaque semaine. Vos concurrents directs sont surlignés ; ✚ blessé.</p>
      <div class="squad">${squadRows(season.squad, true)}</div></div>`;
  }
  const h = V13() && season.phase !== 'over' ? hierarchy() : null;
  const rep = season.rep;
  return `<div class="g-pane"><div class="side">
      <div class="tile hero club-tile"><span class="art">${tileArt('centre', ac.colors, ac.short)}</span><span class="t-k">${esc(ac.city || '')} · ${esc(season.league.name)}</span><span class="t-h">${esc(ac.name)}</span>
        <span class="t-s">${esc(ac.philosophy || '')}</span></div>
      ${h ? `<div class="g-card"><span class="g-kicker">Hiérarchie au poste</span><p class="fine">${h.rank}e sur ${h.of} en ${esc(CAT[season.cat].label)}${h.up && h.upRank ? ` · ${h.upRank}e sur ${h.upOf} en ${esc(CAT[h.up].label)}` : ''}.</p></div>` : ''}
      <div class="g-card"><span class="g-kicker">Relations</span>
        ${gauge('Coach', me.trust, 100, '#3ec7ff')}${gauge('Capitaine', me.rel.captain, 100, '#c6ff3d')}${gauge('Concurrent', me.rel.rival, 100, '#ff4f81')}
        ${season.cur ? `<p class="fine">Consigne du coach : <b>${esc(season.cur.advice.title)}</b> — ${esc(season.cur.advice.consigne)}</p>` : ''}</div>
      ${rep ? `<div class="g-card"><span class="g-kicker">Ce qu’ils pensent de vous</span>${['director', 'upper', 'scouts'].map((k) => `<p class="fine"><b>${esc(REP_LABEL[k])}</b> : ${esc(repText(k, rep[k]))}</p>`).join('')}</div>` : ''}
    </div>
    <div class="body">${tabs.length ? `<div class="sub13" role="tablist">${tabs.map(([id, l]) => `<button data-ctab="${id}" class="${clubTab === id ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>` : ''}${body}</div></div>`;
}
function bindClub() { $$('#sView [data-ctab]').forEach((b) => b.addEventListener('click', () => { clubTab = b.dataset.ctab; renderSeason(); })); }

// ================================================================ compétitions
let compTab = 'league';
function tableHtml(league, title) {
  const t = leagueTable(league, S().academyId);
  return `<div class="g-card"><span class="g-kicker">${esc(title)}</span>
      <table class="standings"><thead><tr><th></th><th>Équipe</th><th>J</th><th>G</th><th>N</th><th>P</th><th>Diff</th><th>Pts</th><th>Forme</th></tr></thead><tbody>
      ${t.map((r, i) => `<tr class="${r.me ? 'me' : ''}"><td>${i + 1}</td><td><i class="kit" style="background:${r.colors[0]};border-color:${r.colors[1]}"></i> ${esc(r.name)}</td><td>${r.p}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td>${r.gf - r.ga > 0 ? '+' : ''}${r.gf - r.ga}</td><td><b>${r.pts}</b></td><td class="frm">${r.last.slice(-3).map((x) => `<i class="f${x}">${x}</i>`).join('')}</td></tr>`).join('')}
      </tbody></table></div>`;
}

function cupHtml(cup) {
  const name = (id) => cup.teams.find((t) => t.id === id)?.short || id;
  return `<div class="g-card"><span class="g-kicker">${esc(cup.name)} · ${esc(cupRunLabel(cup))}</span>
    ${cup.rounds.map((r, i) => {
      const ties = r.ties.filter((t) => i >= 2 || t.h === cup.myId || t.a === cup.myId);
      return `<p class="fine"><b>${esc(CUP_ROUND_LABEL[i])}</b>${r.played ? '' : ' (à venir)'}</p>${ties.map((t) => `<div class="res-row ${t.h === cup.myId || t.a === cup.myId ? 'me' : ''}"><span>${esc(name(t.h))}</span><b>${t.gh != null ? `${t.gh} – ${t.ga}${t.pens ? ` (${t.pens[0]}-${t.pens[1]} tab)` : ''}` : '–'}</b><span>${esc(name(t.a))}</span></div>`).join('')}`;
    }).join('')}</div>`;
}

function calendarHtml() {
  const season = S();
  const rows = season.calendar.map((e) => {
    const h = season.history[e.w - 1];
    const m = h?.match;
    const d = fmtDate(weekDate(season, e.w));
    let what = KIND_LABEL[e.k], res = '';
    if (e.k === 'league') {
      const f = season.league.fixtures[e.r - 1].find((x) => x.h === season.academyId || x.a === season.academyId);
      what = `J${e.r} · ${f.h === season.academyId ? `${teamShort(f.a)} (dom.)` : `${teamShort(f.h)} (ext.)`}`;
      const r = season.league.results[e.r - 1]?.find((x) => x.h === f.h && x.a === f.a);
      if (r) res = `${r.gh}–${r.ga}`;
    } else if (e.k === 'cup') {
      what = `${CUP_ROUND_LABEL[e.c - 1]}`;
      if (m && !m.none) res = `${m.home ? m.gf : m.ga}–${m.home ? m.ga : m.gf}`;
      else if (season.cup?.out && e.c > season.cup.out) res = 'éliminé';
    } else if (m && !m.none) res = `${m.home ? m.gf : m.ga}–${m.home ? m.ga : m.gf}`;
    const mine = m && !m.none ? (m.played ? f1(m.rating) : m.status === 'titulaire' ? 'T' : STATUS_LABEL[m.status]?.slice(0, 3)) : '';
    return `<div class="res-row cal ${e.w === season.week && season.phase !== 'over' ? 'now' : ''} k-${e.k}"><small>S${e.w}</small><small class="d">${esc(d)}</small><span>${esc(what)}${m?.callUp ? ' ↑' : ''}</span><b>${esc(res || '')}</b><em>${esc(mine || '')}</em></div>`;
  });
  return `<div class="g-card"><span class="g-kicker">Calendrier ${esc(seasonLabel(season.year))} · ${season.calendar.length} semaines</span>${rows.join('')}</div>`;
}

function compHtml() {
  const season = S();
  if (!V13()) return compHtmlLegacy();
  const tabs = [['league', 'Championnat'], ['calendar', 'Calendrier'], ['cup', 'Coupe'], ...(season.upper ? [['upper', CAT[nextCat(season.cat)].label]] : []), ...(season.lower ? [['lower', CAT[season.lower.cat].label]] : [])];
  if (!tabs.some((t) => t[0] === compTab)) compTab = 'league';
  const body = compTab === 'calendar' ? calendarHtml() : compTab === 'cup' ? cupHtml(season.cup)
    : compTab === 'upper' ? tableHtml(season.upper, season.upper.name) : compTab === 'lower' ? tableHtml(season.lower.league, season.lower.league.name) : tableHtml(season.league, season.league.name);
  const e = calWeek(season);
  const lastR = [...season.league.results].reverse().find(Boolean);
  const lastNo = season.league.results.lastIndexOf(lastR) + 1;
  return `<div class="g-pane"><div class="side">
      <div class="g-card"><span class="g-kicker">Cette semaine</span><p class="fine">${esc(e.ph)} · ${esc(KIND_LABEL[e.k])}${e.k === 'league' ? ` · journée ${e.r}` : e.k === 'cup' ? ` · ${CUP_ROUND_LABEL[e.c - 1].toLowerCase()}` : ''}</p></div>
      ${lastR ? `<div class="g-card"><span class="g-kicker">Journée ${lastNo}</span>${lastR.map((r) => `<div class="res-row ${r.h === season.academyId || r.a === season.academyId ? 'me' : ''}"><span>${esc(teamShort(r.h))}</span><b>${r.gh} – ${r.ga}</b><span>${esc(teamShort(r.a))}</span></div>`).join('')}</div>` : ''}
    </div><div class="body"><div class="sub13" role="tablist">${tabs.map(([id, l]) => `<button data-ptab="${id}" class="${compTab === id ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>${body}</div></div>`;
}
function bindComp() { $$('#sView [data-ptab]').forEach((b) => b.addEventListener('click', () => { compTab = b.dataset.ptab; renderSeason(); })); }

function compHtmlLegacy() {
  const season = S();
  const t = standings(season);
  const team = (id) => season.league.teams.find((x) => x.id === id);
  const lastDay = season.league.results.filter(Boolean).length;
  const day = season.league.results[lastDay - 1] || [];
  return `<div class="g-pane"><div class="side">
      <div class="g-card"><span class="g-kicker">Calendrier</span>${season.league.fixtures.slice(0, SEASON_WEEKS).map((d, w) => {
        const g = d.find((f) => f.h === season.academyId || f.a === season.academyId);
        const r = season.league.results[w]?.find((x) => x.h === g.h && x.a === g.a);
        return `<div class="res-row me ${w + 1 === season.week && season.phase !== 'done' ? 'now' : ''}"><small>J${w + 1}</small><span>${esc(team(g.h).short)}</span><b>${r ? `${r.gh} – ${r.ga}` : '–'}</b><span>${esc(team(g.a).short)}</span></div>`;
      }).join('')}</div>
      ${day.length ? `<div class="g-card"><span class="g-kicker">Journée ${lastDay}</span>${day.map((r) => `<div class="res-row ${r.h === season.academyId || r.a === season.academyId ? 'me' : ''}"><span>${esc(team(r.h).short)}</span><b>${r.gh} – ${r.ga}</b><span>${esc(team(r.a).short)}</span></div>`).join('')}</div>` : ''}</div>
    <div class="body">${tableHtml(season.league, season.league.name)}</div></div>`;
}

// ================================================================ carrière
function careerHtml() {
  const c = C(), season = S();
  const t = careerTotals(c);
  const h = c.history || { seasons: [], milestones: [], skills: [] };
  const ms = h.milestones.concat((season.ms || []).filter((m) => !h.milestones.some((x) => x.id === m.id)));
  const pr = V13() ? prospects({ cat: season.cat, ovr: season.me.ovr, by: Number(String(c.birth).slice(0, 4)), year: season.year, levels: season.levels || {}, rep: season.rep, contract: c.path?.contract?.type }) : [];
  const evo = h.skills.concat([{ year: season.year, ovr: season.me.ovr, cur: true }]);
  const maxO = Math.max(...evo.map((x) => x.ovr)), minO = Math.min(...evo.map((x) => x.ovr), season.me.startOvr) - 3;
  return `<div class="g-pane"><div class="side">
      <div class="g-card"><span class="g-kicker">Carrière · ${t.seasons + (season.phase === 'over' ? 0 : 1)} saison${t.seasons ? 's' : ''}</span><div class="mini-stats">
        <div><b>${t.apps}</b><small>Matchs</small></div><div><b>${t.starts}</b><small>Titulaire</small></div><div><b>${f1(t.avg)}</b><small>Note moy.</small></div>
        ${season.family === 'GK' ? `<div><b>${t.saves}</b><small>Arrêts</small></div><div><b>${t.cs}</b><small>Sans encaisser</small></div>` : `<div><b>${t.goals}</b><small>Buts</small></div><div><b>${t.assists}</b><small>Passes déc.</small></div>`}
        <div><b>${t.clubs}</b><small>Club${t.clubs > 1 ? 's' : ''}</small></div></div>
        ${c.path?.contract ? `<p class="fine">${esc(CONTRACT_LABEL[c.path.contract.type])} jusqu’en ${c.path.contract.until}.</p>` : ''}</div>
      <div class="g-card"><span class="g-kicker">Niveau général, saison après saison</span><div class="evo">${evo.map((x) => `<div class="ev ${x.cur ? 'cur' : ''}"><i style="height:${Math.max(8, ((x.ovr - minO) / Math.max(1, maxO - minO)) * 100)}%"></i><b>${x.ovr}</b><small>${String(x.year).slice(2)}-${String(x.year + 1).slice(2)}</small></div>`).join('')}</div></div>
      ${pr.length ? `<div class="g-card"><span class="g-kicker">Perspectives</span>${pr.map((x) => `<p class="fine">${esc(x)}</p>`).join('')}</div>` : ''}
      ${season.rep ? `<div class="g-card"><span class="g-kicker">Réputation</span>${['coach', 'director', 'upper', 'scouts'].map((k) => gauge(REP_LABEL[k].replace('Le coach de la catégorie supérieure', 'Coach sup.').replace('Le directeur du centre', 'Directeur').replace('Les recruteurs', 'Recruteurs').replace('Votre coach', 'Coach'), season.rep[k], 100, '#9fb0cc', Math.round(season.rep[k]))).join('')}<p class="fine">Des avis, pas une popularité : ils reposent sur vos performances, rapportées à votre poste et au niveau de la compétition.</p></div>` : ''}
    </div>
    <div class="body">
      <div class="g-card"><span class="g-kicker">Saisons</span>${h.seasons.length ? `<table class="mini-tab hist"><thead><tr><th>Saison</th><th>Club</th><th>Cat.</th><th>M</th><th>Tit.</th><th>${season.family === 'GK' ? 'CS' : 'B'}</th><th>PD</th><th>Note</th><th>Niv.</th><th>Cl.</th></tr></thead><tbody>
        ${h.seasons.map((x, i) => `<tr data-hs="${i}"><td>${esc(x.label)}</td><td>${esc(x.club.short || '')}</td><td>${esc(catsLabel(x))}</td><td>${x.stats.apps}</td><td>${x.stats.starts}</td><td>${season.family === 'GK' ? x.stats.cs : x.stats.goals}</td><td>${x.stats.assists}</td><td>${f1(x.stats.avg)}</td><td>${x.ovr[0]}→${x.ovr[1]}</td><td>${x.league.rank}e</td></tr>`).join('')}</tbody></table><p class="fine">Touchez une saison pour la relire.</p>` : '<p class="fine">Votre première saison s’écrit en ce moment.</p>'}</div>
      <div id="hsDetail">${histSeason != null && h.seasons[histSeason] ? seasonCard(h.seasons[histSeason]) : ''}</div>
      <div class="g-card"><span class="g-kicker">Moments marquants</span>${ms.length ? ms.map((m) => `<p class="fine"><b>${esc(m.title)}</b>${m.detail ? ` — ${esc(m.detail)}` : ''} <small>(${esc(seasonLabel(m.year || season.year))}${m.week ? `, semaine ${m.week}` : ''})</small></p>`).join('') : '<p class="fine">À venir : première titularisation, premier but, première convocation…</p>'}</div>
    </div></div>`;
}
let histSeason = null;
function bindCareer() { $$('#sView [data-hs]').forEach((r) => r.addEventListener('click', () => { histSeason = Number(r.dataset.hs); renderSeason(); })); }

/** Fiche d'une saison terminée (relisible des années plus tard). */
function seasonCard(x) {
  return `<div class="g-card season-card"><span class="g-kicker">${esc(x.label)} · ${esc(x.club.name || '')} · ${esc(catsLabel(x))}</span>
    <p class="fine">${esc(x.league.name)} : ${x.league.rank}e sur ${x.league.of} (${x.league.pts} pts)${x.lower ? ` · avant le surclassement : ${x.lower.rank}e en ${esc(CAT[x.lower.cat]?.label || '')}` : ''}${x.cup ? ` · ${esc(x.cup.name)} : ${esc(x.cup.run.toLowerCase())}` : ''}.</p>
    <div class="mini-stats"><div><b>${x.stats.apps}</b><small>Matchs</small></div><div><b>${x.stats.starts}</b><small>Titulaire</small></div><div><b>${f1(x.stats.avg)}</b><small>Note moy.</small></div><div><b>${f1(x.stats.best)}</b><small>Meilleure</small></div>
      ${x.pos.list.map(([l, v]) => `<div><b>${esc(String(v).replace('.', ','))}</b><small>${esc(l)}</small></div>`).join('')}</div>
    <p class="fine">Niveau ${x.ovr[0]} → ${x.ovr[1]}${x.gains.length ? ` · ${x.gains.map(([k, v]) => `${esc(skillLabel(k))} +${v}`).join(', ')}` : ''}.</p>
    ${x.awards.length ? `<p class="fine ok">🏅 ${x.awards.map(esc).join(' · ')}</p>` : ''}
    ${x.injuries.length ? `<p class="fine ko">Blessures : ${x.injuries.map((i) => `${esc(i.label)} (${i.weeks} sem.)`).join(', ')}</p>` : ''}
    ${x.highlights.map((l) => `<p class="fine">• ${esc(l)}</p>`).join('')}
    ${x.decision || x.verdict ? `<p class="fine"><b>Intersaison :</b> ${esc(x.decision || x.verdict)}</p>` : ''}</div>`;
}

// ================================================================ fin de saison
function overHtml() {
  const c = C(), season = S(), p = P(), ac = AC();
  const rec = c.history?.seasons.at(-1);
  const pd = c.pending;
  if (!rec) return '<div class="g-card"><p>Bilan en préparation…</p></div>';
  const offers = (pd?.choices || []).filter((x) => x.offer);
  const plain = (pd?.choices || []).filter((x) => !x.offer);
  return `<div class="g-pane"><div class="side">${playerCard(p, season.me, ac)}</div>
    <div class="body">
      <div class="g-card over-head"><span class="g-kicker">Bilan de la saison ${esc(rec.label)}</span><p>${esc(seasonReview(season).verdict)}</p></div>
      <div class="g-board done-board">
        <div class="tile cyan"><span class="t-k">Niveau</span><span class="t-big">${rec.ovr[0]} → ${rec.ovr[1]}</span></div>
        <div class="tile pink"><span class="t-k">Note moyenne</span><span class="t-big">${f1(rec.stats.avg)}</span><span class="t-s">${rec.stats.apps} matchs (${rec.stats.starts} titulaire)</span></div>
        <div class="tile gold"><span class="t-k">${esc(rec.league.name)}</span><span class="t-big">${rec.league.rank}<small>e</small></span><span class="t-s">${rec.cup ? esc(`${rec.cup.name} : ${rec.cup.run}`) : ''}</span></div>
        <div class="tile violet"><span class="t-k">${season.family === 'GK' ? 'Sans encaisser' : 'Buts · passes'}</span><span class="t-big">${season.family === 'GK' ? rec.stats.cs : `${rec.stats.goals} · ${rec.stats.assists}`}</span></div>
      </div>
      ${seasonCard(rec)}
      ${pd ? `<div class="g-card decision-card"><span class="g-kicker">${pd.interview ? 'Entretien avec le directeur' : 'Décision du club'} · saison ${esc(seasonLabel(pd.year))}</span>
        <p><b>${esc(VERDICT_TEXT[pd.verdict]({ cat: pd.cat }, pd.input))}</b>${pd.proContract ? ' Le club vous propose votre premier contrat professionnel.' : ''}</p>
        ${pd.reasons.map((r) => `<p class="fine">${esc(r)}</p>`).join('')}
        ${pd.news?.length ? `<p class="fine"><b>Dans le club :</b> ${pd.news.slice(0, 4).map((n) => esc(n.t)).join(' ')}</p>` : ''}
        <div class="choices">${plain.map((x) => `<button class="tile ${x.id === 'accept' ? 'cyan' : 'dark'} choice12" data-inter="${esc(x.id)}"><span class="t-h">${esc(x.label)}</span></button>`).join('')}
          ${offers.map((x) => `<button class="tile dark choice12 offer" data-inter="${esc(x.id)}"><span class="t-k">${esc(CAT[x.offer.cat].label)} · niveau ${Math.round(x.offer.level)}</span><span class="t-h">${esc(x.offer.name)}</span><span class="t-s">${esc(x.offer.text)}</span></button>`).join('')}</div></div>` : ''}
    </div></div>`;
}
function bindOver() {
  $$('#sView [data-inter]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.inter;
    const before = C().pending;
    resolveIntersaison(C(), id);
    save();
    if (C().pending && C().pending === before && id !== 'explore') { api.flash?.('Choisissez un club pour continuer.'); }
    view = 'accueil'; histSeason = null; lastAdvance = null;
    renderSeason();
  }));
}

// ================================================================ fin des huit semaines
function doneHtml() {
  const season = S(), me = season.me, p = P(), ac = AC();
  const r = seasonReview(season);
  const s = me.stats;
  return `<div class="g-pane"><div class="side">${playerCard(p, me, ac)}</div>
    <div class="body"><div class="g-card"><span class="g-kicker">Huit semaines au ${esc(ac.name)}</span><p>${esc(r.verdict)}</p></div>
      <div class="g-board done-board">
      <div class="tile cyan"><span class="t-k">Niveau</span><span class="t-big">${me.startOvr} → ${me.ovr}</span></div>
      <div class="tile pink"><span class="t-k">Note moyenne</span><span class="t-big">${f1(r.avg)}</span><span class="t-s">${s.apps} matchs (${s.starts} titulaire)</span></div>
      <div class="tile gold"><span class="t-k">Classement</span><span class="t-big">${r.rank}<small>e</small></span></div>
      <div class="tile violet"><span class="t-k">Confiance du coach</span><span class="t-big">${r.trust}</span></div>
      <div class="tile dark span2"><span class="t-k">Habilités en hausse</span><span class="t-s">${r.gains.length ? r.gains.map(([k, v]) => `${esc(SKILLS[k]?.label || k)} +${v}`).join(' · ') : 'Aucune habilité n’a encore franchi un cran.'}</span></div>
      <div class="tile ghost span2"><span class="t-k">La suite</span><span class="t-s">La suite de la saison arrivera dans une prochaine version. Votre carrière est sauvegardée telle quelle.</span></div>
    </div><div class="g-row"><button class="g-btn go" id="dHome">Accueil du jeu</button></div></div></div>`;
}
function bindDone() { $('#dHome').addEventListener('click', () => api.goHome()); }
