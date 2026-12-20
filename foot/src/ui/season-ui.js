// Interface de carrière (V1.2) : les huit premières semaines au centre.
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
} from '../career/season.js';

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
const AC = () => academyById(S().academyId);
function save() { api.persist(); }

const NAV = [
  ['accueil', 'Accueil', '⌂', 'Accueil'], ['joueur', 'Mon joueur', '◉', 'Joueur'], ['entrainement', 'Entraînement', '◆', 'Entraîn.'],
  ['club', 'Mon club', '▣', 'Club'], ['competitions', 'Compétitions', '☰', 'Compét.'],
];

/** Étape de la semaine, formulée pour la tuile « Continuer ». */
function stepInfo() {
  const season = S(), cur = season.cur;
  if (!cur) return null;
  const opp = season.league.teams.find((t) => t.id === cur.fixture.oppId);
  switch (cur.step) {
    case 'plan': return { k: 'Lundi', h: 'Programme de la semaine', s: `Le coach recommande : ${programLabel(cur.advice.skills)}.`, go: 'entrainement' };
    case 'training': { const sx = cur.sessions[nextSessionIndex(season)]; return { k: sx.day, h: sx.title, s: `${SKILLS[sx.skill].label} · ${sx.form}`, go: 'entrainement' }; }
    case 'event': return { k: 'Dans la semaine', h: cur.event.title, s: cur.event.text, go: 'flow' };
    case 'selection': case 'match': {
      const st = cur.selection.status;
      return { k: 'Samedi', h: `${STATUS_LABEL[st]} contre ${opp.short}`, s: st === 'titulaire' || cur.selection.subOn ? 'Jouer ou simuler le match.' : 'Choisir une activité pour le week-end.', go: 'flow' };
    }
    case 'review': return { k: 'Dimanche', h: 'Bilan de la semaine', s: cur.match?.played ? `Note ${f1(cur.match.rating)} · progression` : 'Progression et résultats', go: 'progress' };
    default: return null;
  }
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
  if (view === 'flow' && !['event', 'selection', 'match'].includes(season.cur.step)) view = 'accueil';
  if (view === 'progress' && season.cur.step !== 'review') view = 'accueil';
  const body = view === 'joueur' ? playerHtml() : view === 'entrainement' ? trainingHtml() : view === 'club' ? clubHtml()
    : view === 'competitions' ? compHtml() : view === 'flow' ? flowHtml() : view === 'progress' ? progressHtml() : homeHtml();
  const keep = view === lastView ? scrollState(el) : null;
  lastView = view;
  el.innerHTML = shell(body);
  if (keep) restoreScroll(el, keep);
  bindShell();
  ({ entrainement: bindTraining, flow: bindFlow, progress: bindProgress, accueil: bindHome }[view] || (() => {}))();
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
      <div class="g-title"><b>${esc(ac.name)}</b><small>${sub ? esc(sub) : `Semaine ${season.week}/${SEASON_WEEKS} · ${esc(info ? `${info.k} — ${info.h}` : '')}`}</small></div>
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
function teamShort(id) { return S().league.teams.find((t) => t.id === id)?.short || id; }
function programLabel(list) { return (list || []).map((k) => SKILLS[k]?.label).filter(Boolean).join(', ') || '—'; }
const oppCrest = (opp, size) => crestSvg({ colors: opp.colors, short: opp.short, crest: 'shield' }, size);

// ================================================================ accueil
function homeHtml() {
  const season = S(), cur = season.cur, me = season.me, ac = AC(), p = P();
  const info = stepInfo();
  const opp = season.league.teams.find((t) => t.id === cur.fixture.oppId);
  const last = season.history.at(-1);
  const lm = last?.match;
  const ups = season.history.flatMap((h) => h.progress || []).concat(cur.progress).flatMap((x) => x.ups || []).slice(-4).reverse();
  const table = standings(season);
  const rank = table.findIndex((r) => r.me) + 1;
  const canExpress = cur.step === 'plan' || cur.step === 'training';
  const scene = cur.step === 'review' ? 'vestiaire' : cur.step === 'match' || cur.step === 'selection' ? 'stade' : 'terrain';
  const dp = season.defaultProgram || {};
  return `<div class="g-board">
    <button class="tile hero span2" id="hGo"><span class="art">${tileArt(scene, ac.colors, scene === 'vestiaire' ? p.number : ac.short)}</span>
      <span class="t-go">Continuer ›</span><span class="t-k">${esc(info.k)} · semaine ${season.week}</span><span class="t-h">${esc(info.h)}</span><span class="t-s">${esc(info.s)}</span></button>
    <div class="tile cyan"><span class="t-k">Prochain match · ${cur.fixture.home ? 'domicile' : 'extérieur'}</span>
      <div class="vs">${cur.fixture.home ? `${crestSvg(ac, 40)}<b>${esc(ac.short)}</b><em>–</em><b>${esc(opp.short)}</b>${oppCrest(opp, 40)}` : `${oppCrest(opp, 40)}<b>${esc(opp.short)}</b><em>–</em><b>${esc(ac.short)}</b>${crestSvg(ac, 40)}`}</div>
      <span class="t-s">${esc(opp.name)} · ${esc(STYLE_LABEL[opp.style])}, ${esc(opp.formation)}</span></div>
    <div class="tile dark"><span class="t-k">État du joueur</span>
      ${gauge('Forme', me.form + 3, 6, me.form >= 0.5 ? '#6ee7a0' : me.form <= -0.5 ? '#ff7a6b' : '#ffd23f', formTxt(me.form))}
      ${gauge('Fatigue', me.fatigue, 100, me.fatigue >= 60 ? '#ff7a6b' : me.fatigue <= 30 ? '#6ee7a0' : '#ffd23f')}
      ${gauge('Confiance', me.trust, 100, me.trust >= 62 ? '#6ee7a0' : me.trust <= 40 ? '#ff7a6b' : '#3ec7ff')}
      ${me.injured ? '<span class="t-s ko">Blessé : forfait ce week-end.</span>' : ''}</div>
    ${canExpress ? `<button class="tile lime" id="hExpress"><span class="t-k">Semaine express</span><span class="t-h">Programme ${dp.mode === 'custom' && dp.skills?.length ? 'enregistré' : 'du coach'}</span>
      <span class="t-s">${esc(programLabel(dp.mode === 'custom' && dp.skills?.length ? dp.skills : cur.advice.skills))} · intensité adaptée à la fatigue</span></button>`
      : `<div class="tile pink"><span class="t-k">Dernier match</span>${lm ? `<span class="t-big">${lm.played ? f1(lm.rating) : '—'}</span>
      <span class="t-s">${lm.home ? `${esc(ac.short)} ${lm.gf}–${lm.ga} ${esc(teamShort(lm.oppId))}` : `${esc(teamShort(lm.oppId))} ${lm.ga}–${lm.gf} ${esc(ac.short)}`} · ${esc(STATUS_LABEL[lm.status])}</span>` : '<span class="t-h">Premier match ce week-end</span>'}</div>`}
    <button class="tile violet" data-goto="joueur"><span class="t-k">Progression</span>
      <span class="t-h">${me.ovr - me.startOvr > 0 ? `Niveau +${me.ovr - me.startOvr}` : `Niveau ${me.ovr}`}</span>
      <span class="t-s">${ups.length ? ups.map((u) => `${esc(SKILLS[u.k].label)} ${u.to}`).join(' · ') : 'Chaque match et chaque séance remplissent vos jauges.'}</span></button>
    <button class="tile gold" data-goto="competitions"><span class="t-k">${esc(season.league.name)}</span><span class="t-big">${rank}<small>e</small></span>
      <span class="t-s">${table[rank - 1].pts} pts · ${table[rank - 1].p} J</span></button>
    <div class="tile dark"><span class="t-k">Calendrier</span>${stripHtml()}</div>
  </div>`;
}

function bindHome() {
  const info = stepInfo();
  $('#hGo')?.addEventListener('click', () => { view = info.go; renderSeason(); });
  $('#hExpress')?.addEventListener('click', expressWeek);
  $$('#sView [data-goto]').forEach((b) => b.addEventListener('click', () => { view = b.dataset.goto; renderSeason(); }));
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

function stripHtml() {
  const season = S();
  const cells = [];
  for (let w = 1; w <= SEASON_WEEKS; w++) {
    const h = season.history[w - 1];
    let cls = '', top = `S${w}`, sub = '';
    if (h) {
      const m = h.match;
      cls = `done r${m.gf > m.ga ? 'V' : m.gf < m.ga ? 'D' : 'N'}`;
      sub = `${m.gf}-${m.ga}`;
      top = h.selection.status === 'titulaire' ? 'T' : h.selection.status === 'remplacant' ? (m.played ? 'E' : 'R') : '—';
    } else if (w === season.week) { cls = 'now'; sub = '…'; }
    cells.push(`<div class="wk ${cls}" title="Semaine ${w}"><b>${top}</b><small>${sub}</small></div>`);
  }
  return `<div class="week-strip" aria-label="Calendrier">${cells.join('')}</div>`;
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
        ${s.ratings.length ? `<div class="ratings">${s.ratings.map((r) => `<span class="${r >= 6.8 ? 'ok' : r < 5.8 ? 'ko' : ''}">${f1(r)}</span>`).join('')}</div>` : ''}</div>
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
    <div class="pc-sub">${esc(POSITIONS[p.position].label)} · ${p.age} ans · n° ${p.number}</div></div>`;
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
    return `<div class="tile dark done" style="--tk:${g.color}"><span class="score ${s.score >= 60 ? 'ok' : s.score < 45 ? 'ko' : ''}">${s.score}</span>
      <span class="t-k">${esc(s.day)} · ${esc(K.short)}</span><span class="t-h">${esc(s.title)}</span>
      <span class="t-s">${s.played ? 'Jouée' : 'Simulée'} · ${esc(INTENSITIES[s.intensity].label)} · +${s.gain} % d’expérience${s.knock ? ' · <b class="ko">pépin</b>' : ''}</span></div>`;
  }
  return `<div class="tile ${active ? 'dark on' : 'ghost'} sess-tile" style="--tk:${g.color}"><span class="t-k">${esc(s.day)} · ${esc(K.short)} · ${esc(SKILLS[s.skill].label)}</span>
    <span class="t-h">${esc(s.title)}</span><span class="t-s">${esc(s.form || '')}</span>
    ${active ? `<div class="seg intens" role="group" aria-label="Intensité">${Object.values(INTENSITIES).map((I) => `<button data-int="${I.id}" class="${s.intensity === I.id ? 'on' : ''} ${I.id === reco ? 'reco' : ''}">${I.label}</button>`).join('')}</div>
    <div class="g-row">${tpl ? `<button class="g-btn go" data-play="${i}">Jouer</button>` : ''}<button class="g-btn" data-sim="${i}">${tpl ? 'Simuler' : 'Participer'}</button></div>` : ''}</div>`;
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
  const entry = cur.progress.find((x) => x.kind === 'match') || cur.progress.find((x) => x.kind === 'alt') || null;
  const week = cur.progress.reduce((a, x) => a + x.total, 0);
  const opp = season.league.teams.find((t) => t.id === m.oppId);
  const res = m.gf > m.ga ? 'Victoire' : m.gf < m.ga ? 'Défaite' : 'Match nul';
  const score = m.home ? `${ac.short} ${m.gf}–${m.ga} ${opp.short}` : `${opp.short} ${m.ga}–${m.gf} ${ac.short}`;
  const ups = cur.progress.flatMap((x) => x.ups);
  const rc = m.played ? (m.rating >= 7.5 ? 'top' : m.rating >= 6.5 ? 'ok' : m.rating >= 5.5 ? 'mid' : 'ko') : 'mid';
  return `<div class="prog12"><div class="rate r-${rc}">
      <span class="g-kicker">${esc(res)} · ${esc(score)}</span>
      <div class="t-big">${m.played ? f1(m.rating) : '—'}</div>
      <p>${m.played ? `${m.sub ? 'Entré à la mi-temps' : 'Titulaire'} · ${m.minutes} min${m.simulated ? ' · simulé' : ''}` : esc(STATUS_LABEL[cur.selection.status])}</p>
      ${entry ? `<p class="fine">${m.played ? 'Multiplicateur de la note' : 'Activité du week-end'} : ×${f1(entry.mult)} · +${entry.total} %</p>` : ''}
      <p class="fine">Semaine : +${week} % au total${ups.length ? ` · ${ups.length} habilité${ups.length > 1 ? 's' : ''} en hausse` : ''}</p>
      <button class="g-btn go" id="pNext">${season.week >= SEASON_WEEKS ? 'Bilan des huit semaines ›' : 'Semaine suivante ›'}</button>
      <button class="g-btn" id="pDetail">Détail de la semaine</button></div>
    <div class="list">${entry ? entry.detail.map((d) => pgCard(d, fam)).join('') : '<div class="g-card"><p>Pas d’expérience de match cette semaine.</p></div>'}
      ${m.played && (m.highlights || []).length ? `<div class="g-card hl"><span class="g-kicker">Moments clés</span>${m.highlights.filter((h) => Math.abs(h.delta) >= 0.2).slice(0, 4).map((h) => `<p class="fine"><span class="${h.delta >= 0 ? 'ok' : 'ko'}">${h.delta >= 0 ? '+' : ''}${f1(h.delta)}</span> ${h.t}′ ${esc(h.text)}</p>`).join('')}</div>` : ''}
    </div></div>
    <div class="prog-detail" id="pWeek" hidden>${weekDetailHtml()}</div>`;
}

function weekDetailHtml() {
  const season = S(), cur = season.cur, me = season.me;
  const day = season.league.results[season.week - 1] || [];
  const tr = Math.round(me.trust - cur.trust0);
  return `<div class="g-pane"><div class="side"><div class="g-card"><span class="g-kicker">Semaine ${season.week}</span>
      <div class="mini-stats"><div><b>${me.ovr}</b><small>Niveau</small></div><div><b>${Math.round(me.trust)} <em class="${tr >= 0 ? 'up' : 'down'}">${tr >= 0 ? '+' : ''}${tr}</em></b><small>Confiance</small></div>
      <div><b>${Math.round(me.fatigue)}</b><small>Fatigue</small></div><div><b>+${Math.round(cur.xpWeek)} %</b><small>Expérience</small></div></div></div>
      <div class="g-card"><span class="g-kicker">Journée ${season.week}</span>${day.map((r) => `<div class="res-row ${r.h === season.academyId || r.a === season.academyId ? 'me' : ''}"><span>${esc(teamShort(r.h))}</span><b>${r.gh} – ${r.ga}</b><span>${esc(teamShort(r.a))}</span></div>`).join('')}</div></div>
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
  const opp = season.league.teams.find((t) => t.id === cur.fixture.oppId);
  const st = sel.status;
  let actions;
  if (st === 'titulaire' || (st === 'remplacant' && sel.subOn)) {
    actions = `${st === 'remplacant' ? '<p>Le coach vous prévient : vous entrerez à la mi-temps. La première période se joue sans vous.</p>' : ''}
      <p class="fine">Consigne : <b>${esc(cur.advice.title)}</b> — ${esc(cur.advice.consigne)}</p>
      <div class="g-row"><button class="g-btn go" data-mplay>${st === 'remplacant' ? 'Jouer la seconde période' : 'Jouer le match'} ›</button><button class="g-btn" data-msim>Simuler</button></div>
      <p class="fine">Joué ou simulé, l’expérience vient des mêmes actions du moteur : simuler n’est pas pénalisé.</p>`;
  } else {
    const alts = ALTERNATIVES.filter((a) => (st === 'blesse' ? a.id === 'video' : st === 'remplacant' ? a.id !== 'reserve' : true));
    actions = `<p>${st === 'remplacant' ? 'Vous resterez sur le banc tout le match. Il y a autre chose à faire de ce week-end :' : st === 'blesse' ? 'Pas de match pour vous. Le staff vous propose :' : 'Vous n’êtes pas dans le groupe. Ce week-end peut quand même compter :'}</p>
      <div class="choices">${alts.map((a) => `<button class="tile dark choice12" data-alt="${a.id}"><span class="t-h">${esc(a.label)}</span><span class="t-s">${esc(a.text)}</span></button>`).join('')}</div>`;
  }
  const evDone = cur.event?.choice ? `<div class="g-card"><span class="g-kicker">${esc(cur.event.title)}</span><p class="fine">${esc(cur.event.result)}</p></div>` : '';
  return `<div class="g-pane"><div class="side">
      <div class="tile hero sel-tile s-${st}"><span class="art">${tileArt('stade', ac.colors)}</span><span class="t-k">Vendredi · la liste du coach</span><span class="t-h">${esc(STATUS_LABEL[st])}</span>
        <div class="vs">${cur.fixture.home ? `${crestSvg(ac, 36)}<b>${esc(ac.short)}</b><em>–</em><b>${esc(opp.short)}</b>${oppCrest(opp, 36)}` : `${oppCrest(opp, 36)}<b>${esc(opp.short)}</b><em>–</em><b>${esc(ac.short)}</b>${crestSvg(ac, 36)}`}</div>
        <span class="t-s">${cur.fixture.home ? 'À domicile' : 'À l’extérieur'} · ${esc(STYLE_LABEL[opp.style])}, ${esc(opp.formation)}</span></div>
      ${evDone}</div>
    <div class="body"><div class="g-card">${sel.reasons.map((r) => `<p class="fine">${esc(r)}</p>`).join('')}${actions}</div>
      <div class="g-card"><span class="g-kicker">Concurrence au poste (${esc(POSITIONS[season.position].label)})</span>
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
function clubHtml() {
  const season = S(), me = season.me, p = P(), ac = AC();
  const order = ['GK', 'RB', 'CB', 'LB', 'DM', 'CM', 'AM', 'RW', 'LW', 'ST'];
  const rows = season.squad.map((m) => ({ ...m, me: false })).concat([{ id: 'me', name: `${p.firstName} ${p.lastName}`, number: p.number, pos: p.position, ovr: me.ovr, form: me.form, fatigue: me.fatigue, apps: me.stats.apps, goals: me.stats.goals, tag: null, me: true }]);
  rows.sort((a, b) => order.indexOf(a.pos) - order.indexOf(b.pos) || b.ovr - a.ovr);
  const formIc = (f) => (f >= 1 ? '▲' : f <= -1 ? '▼' : '•');
  return `<div class="g-pane"><div class="side">
      <div class="tile hero club-tile"><span class="art">${tileArt('centre', ac.colors, ac.short)}</span><span class="t-k">${esc(ac.city || '')} · ${esc(ac.competition)}</span><span class="t-h">${esc(ac.name)}</span>
        <span class="t-s">${esc(ac.philosophy || '')}</span></div>
      <div class="g-card"><span class="g-kicker">Relations</span>
        ${gauge('Coach', me.trust, 100, '#3ec7ff')}${gauge('Capitaine', me.rel.captain, 100, '#c6ff3d')}${gauge('Concurrent', me.rel.rival, 100, '#ff4f81')}
        ${season.cur ? `<p class="fine">Consigne du coach : <b>${esc(season.cur.advice.title)}</b> — ${esc(season.cur.advice.consigne)}</p>` : ''}</div>
    </div>
    <div class="body"><div class="g-card"><span class="g-kicker">Effectif U17 · ${esc(season.formation)}</span>
      <p class="fine">Les niveaux évoluent chaque semaine. Vos concurrents directs sont surlignés.</p>
      <div class="squad">${rows.map((m) => `<div class="sq ${m.me ? 'me' : ''} ${m.pos === season.position && !m.me ? 'rival' : ''}">
        <span class="n">${m.number}</span><span class="pos">${esc(POSITIONS[m.pos]?.abbr || m.pos)}</span><span class="nm">${esc(m.name)}${m.tag === 'capitaine' ? ' <em>(C)</em>' : ''}</span>
        <span class="lv">${Math.round(m.ovr)}</span><span class="fm ${m.form >= 1 ? 'ok' : m.form <= -1 ? 'ko' : ''}">${formIc(m.form)}</span><span class="ap">${m.apps} m · ${m.goals} b</span></div>`).join('')}</div></div></div></div>`;
}

// ================================================================ compétitions
function compHtml() {
  const season = S();
  const t = standings(season);
  const team = (id) => season.league.teams.find((x) => x.id === id);
  const lastDay = season.league.results.filter(Boolean).length;
  const day = season.league.results[lastDay - 1] || [];
  return `<div class="g-pane"><div class="side">
      <div class="g-card"><span class="g-kicker">Calendrier</span>${season.league.fixtures.map((d, w) => {
        const g = d.find((f) => f.h === season.academyId || f.a === season.academyId);
        const r = season.league.results[w]?.find((x) => x.h === g.h && x.a === g.a);
        return `<div class="res-row me ${w + 1 === season.week && season.phase !== 'done' ? 'now' : ''}"><small>J${w + 1}</small><span>${esc(team(g.h).short)}</span><b>${r ? `${r.gh} – ${r.ga}` : '–'}</b><span>${esc(team(g.a).short)}</span></div>`;
      }).join('')}</div>
      ${day.length ? `<div class="g-card"><span class="g-kicker">Journée ${lastDay}</span>${day.map((r) => `<div class="res-row ${r.h === season.academyId || r.a === season.academyId ? 'me' : ''}"><span>${esc(team(r.h).short)}</span><b>${r.gh} – ${r.ga}</b><span>${esc(team(r.a).short)}</span></div>`).join('')}</div>` : ''}</div>
    <div class="body"><div class="g-card"><span class="g-kicker">${esc(season.league.name)}</span>
      <table class="standings"><thead><tr><th></th><th>Équipe</th><th>J</th><th>G</th><th>N</th><th>P</th><th>Diff</th><th>Pts</th><th>Forme</th></tr></thead><tbody>
      ${t.map((r, i) => `<tr class="${r.me ? 'me' : ''}"><td>${i + 1}</td><td><i class="kit" style="background:${r.colors[0]};border-color:${r.colors[1]}"></i> ${esc(r.name)}</td><td>${r.p}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td>${r.gf - r.ga > 0 ? '+' : ''}${r.gf - r.ga}</td><td><b>${r.pts}</b></td><td class="frm">${r.last.slice(-3).map((x) => `<i class="f${x}">${x}</i>`).join('')}</td></tr>`).join('')}
      </tbody></table></div></div></div>`;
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
