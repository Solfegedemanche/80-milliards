// Interface V1 : accueil, création du joueur, journée de détection,
// propositions des centres, signature, histoires. Les écrans ne portent
// aucune règle : ils affichent l'état de carrière (career/) et appellent ses
// transitions. Le match de détection réutilise l'écran de match existant.
import { openDrill } from './drill-screen.js';
import { avatarSvg, crestSvg, flagSvg, sceneSvg } from './art.js';
import { POSITIONS, FAMILIES } from '../roles/roles.js';
import { roleBriefing } from '../roles/briefing.js';
import { MENTALITIES } from '../tactics/instructions.js';
import {
  ARCHETYPES, ATTR_LABELS, APT_RANGE, HEIGHT_RANGE, LOOKS, NATIONALITIES, aptitudeBalance, aptitudeSet,
  defaultProfile, familyOfPosition, finalizeProfile, randomProfile, stepAptitude, validateProfile, withPosition,
} from '../career/player.js';
import { DETECTION_TEAMS, PROGRAM, TEMPLATES, profileSlot } from '../career/drills.js';
import {
  detectionMatchConfig, matchSummary, recordMatch, recordTactic, recordTech, simulateMatch, simulateTacticRep,
  simulateTechRep, tacticRep,
} from '../career/detection.js';
import { ACADEMIES, DIMENSIONS, academyById } from '../career/academies.js';
import { closeDetection, confirmProfile, newCareer, signOffer } from '../career/career.js';
import { defaultStorage, deleteCareer, listCareers, loadCareer, newCareerId, saveCareer } from '../career/save.js';
import { ensureSeason } from '../career/season.js';
import { initSeasonUI, renderSeason } from './season-ui.js';
import { STORIES } from '../stories/index.js';
import { createRng } from '../core/rng.js';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x) => `${Math.round(x * 100)} %`;
const KIT = [DETECTION_TEAMS.home.colors.secondary, DETECTION_TEAMS.home.colors.primary];
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));

let storage = null;
let career = null;
let careerId = null;
let hooks = { startMatch: () => {} };
let wizStep = 0;

/** Affiche un écran (section.screen) et masque les autres. */
export function showScreen(id) {
  $$('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  const el = document.getElementById(id);
  if (el) el.scrollTop = 0;
  window.scrollTo(0, 0);
  document.body.dataset.screen = id;
}

function persist() { if (career && careerId) saveCareer(careerId, career, storage); }

// ================================================================ accueil
function renderHome() {
  const list = listCareers(storage);
  const posLabel = (id) => (id && POSITIONS[id] ? POSITIONS[id].label : 'Poste à choisir');
  $('#home').innerHTML = `
    <div class="scene-head tall">${sceneSvg('stade')}<div class="scene-title">
      <div class="brand-mark">◤</div>
      <h1>Couloir gauche</h1><p>Votre carrière commence à 15 ans. Un poste, un profil, une journée pour convaincre, puis huit semaines pour s’imposer.</p></div></div>
    <div class="wrap home-actions">
      ${list.length ? `<div class="careers"><span class="kicker">Vos carrières</span>${list.map((e) => `<div class="career-row">
        <button class="hero-btn primary" data-open="${esc(e.id)}"><span class="hb-k">Continuer${e.importedFrom === 'v1' ? ' · importée de la V1' : ''}</span><b>${esc(e.name)}</b><small>${esc(posLabel(e.position))} · ${esc(summaryLabel(e))}</small></button>
        <button class="icon-btn del" data-del="${esc(e.id)}" aria-label="Supprimer la carrière ${esc(e.name)}" title="Supprimer">✕</button></div>`).join('')}</div>` : ''}
      <button class="hero-btn" id="hNew"><span class="hb-k">${list.length ? 'Nouvelle carrière' : 'Carrière libre'}</span><b>Créer un joueur</b><small>Tous les postes, du gardien à l’avant-centre. Chaque carrière est indépendante.</small></button>
      <button class="hero-btn" id="hStories"><span class="hb-k">Histoires</span><b>Parcours scénarisés</b><small>Noé Varenne, huit semaines pour s’imposer.</small></button>
      <button class="hero-btn ghosty" id="hQuick"><span class="hb-k">Match rapide</span><b>Moteur de match</b><small>Le latéral gauche de l’Étoile de Mirevent, réglages libres.</small></button>
      <p class="fine">V1.1 · Équipes, centres et joueurs fictifs. Carrières sauvegardées sur cet appareil.</p>
    </div>`;
  $$('#home [data-open]').forEach((b) => b.addEventListener('click', () => openCareer(b.dataset.open)));
  $$('#home [data-del]').forEach((b) => b.addEventListener('click', () => {
    const e = list.find((x) => x.id === b.dataset.del);
    if (!confirm(`Supprimer définitivement la carrière de ${e?.name || 'ce joueur'} ?`)) return;
    deleteCareer(b.dataset.del, storage);
    if (careerId === b.dataset.del) { career = null; careerId = null; }
    renderHome();
  }));
  $('#hNew').addEventListener('click', () => {
    career = newCareer('libre');
    career.draft = defaultProfile();
    careerId = newCareerId();
    wizStep = 0;
    persist();
    route();
  });
  $('#hStories').addEventListener('click', () => { renderStories(); showScreen('stories'); });
  $('#hQuick').addEventListener('click', () => showScreen('setup'));
}

function openCareer(id) {
  const got = loadCareer(id, storage);
  if (!got) { flash('Sauvegarde illisible : cette carrière ne peut pas être reprise.'); return; }
  career = got.career; careerId = id;
  if (career.stage === 'creation' && !career.draft) career.draft = defaultProfile();
  route();
}

function summaryLabel(e) {
  if (e.stage === 'creation') return 'Création du joueur';
  if (e.stage === 'detection') return 'Journée de détection';
  if (e.stage === 'offers') return 'Propositions à étudier';
  const ac = e.academyId ? academyById(e.academyId) : null;
  if (e.stage === 'season') return `${ac ? ac.short : ''} · ${e.week === 'fin' ? 'huit semaines terminées' : `semaine ${e.week}/8`}`;
  return ac ? `${ac.name} · signature` : 'Centre choisi';
}

/** Ouvre l'écran correspondant à l'étape de la carrière. */
function route() {
  if (!career) { renderHome(); showScreen('home'); return; }
  if (career.stage === 'creation') { renderWizard(); showScreen('create'); }
  else if (career.stage === 'detection') { renderHub(); showScreen('hub'); }
  else if (career.stage === 'offers') { renderOffers(); showScreen('offers'); }
  else if (career.stage === 'season' && career.season) { renderSeason(); showScreen('season'); }
  else { renderAcademy(); showScreen('academy'); }
}

// ================================================================ histoires
function renderStories() {
  $('#stories').innerHTML = `
    <div class="scene-head">${sceneSvg('vestiaire', { colors: ['#0f6b5a', '#f1f1e8'], label: 3 })}<div class="scene-title"><h2>Histoires</h2><p>Des parcours écrits, avec un personnage imposé.</p></div></div>
    <div class="wrap">
      ${STORIES.map((st) => `<div class="card story">
        <h3>${esc(st.title)}</h3><p>${esc(st.pitch)}</p>
        <div class="chapters">${st.chapters.map((ch) => `<button class="chapter ${ch.available ? '' : 'soon'}" data-story="${st.id}" data-ch="${ch.id}" ${ch.available ? '' : 'disabled'}>
          <b>${esc(ch.title)}</b><small>${esc(ch.text)}</small>${ch.available ? '<span class="go">Jouer ›</span>' : '<span class="soon-tag">À venir</span>'}</button>`).join('')}</div>
      </div>`).join('')}
      <button class="ghost back" data-home>‹ Accueil</button>
    </div>`;
  $$('#stories .chapter:not(.soon)').forEach((b) => b.addEventListener('click', () => showScreen('setup')));
  bindHome($('#stories'));
}

function bindHome(root) { $$('[data-home]', root).forEach((b) => b.addEventListener('click', () => { renderHome(); showScreen('home'); })); }

// ================================================================ création
const STEPS = [
  { id: 'identite', title: 'Identité' },
  { id: 'apparence', title: 'Apparence' },
  { id: 'poste', title: 'Poste' },
  { id: 'profil', title: 'Profil de jeu' },
  { id: 'aptitudes', title: 'Aptitudes' },
  { id: 'resume', title: 'Fiche' },
];

function draftPreview(d) {
  const ok = validateProfile({ ...d, firstName: d.firstName || 'xx', lastName: d.lastName || 'xx' }).length === 0;
  return ok ? finalizeProfile({ ...d, firstName: d.firstName || '—', lastName: d.lastName || '—' }) : null;
}

function renderWizard() {
  const d = career.draft;
  const step = STEPS[wizStep];
  const fp = draftPreview(d);
  $('#create').innerHTML = `
    <div class="wiz-top">
      <button class="icon-btn" id="wHome" aria-label="Accueil">‹</button>
      <div class="dots">${STEPS.map((s, i) => `<i class="${i < wizStep ? 'done' : i === wizStep ? 'on' : ''}" title="${s.title}"></i>`).join('')}</div>
      <span class="wiz-step">${wizStep + 1}/${STEPS.length}</span>
    </div>
    <div class="wiz-id" id="wizId">${idHeader(d, fp)}</div>
    <div class="wrap wiz-body"><h2 class="step-t">${step.title}</h2>${stepHtml(step.id, d, fp)}</div>
    <div class="wiz-nav">
      <button class="ghost" id="wPrev" ${wizStep === 0 ? 'disabled' : ''}>Retour</button>
      ${step.id === 'resume' ? '<button class="primary" id="wGo">Se présenter à la détection</button>' : '<button class="primary" id="wNext">Suivant</button>'}
    </div>`;
  bindStep(step.id);
  $('#wHome').addEventListener('click', () => { persist(); renderHome(); showScreen('home'); });
  $('#wPrev').addEventListener('click', () => { wizStep = Math.max(0, wizStep - 1); renderWizard(); });
  $('#wNext')?.addEventListener('click', () => {
    const errs = stepErrors(step.id, career.draft);
    if (errs.length) { flash(errs[0]); return; }
    wizStep++; persist(); renderWizard(); window.scrollTo(0, 0);
  });
  $('#wGo')?.addEventListener('click', () => {
    try {
      career = confirmProfile(career, career.draft, Math.floor(Math.random() * 1e5));
    } catch (e) { flash(e.message); return; }
    persist();
    renderHub(); showScreen('hub');
  });
}

function idHeader(d, fp) {
  const fam = familyOfPosition(d.position);
  return `<div class="wiz-av">${avatarSvg({ ...d, number: fp?.number ?? '' }, { kit: KIT, size: 72, id: 'wav' })}</div>
      <div><b>${esc(d.firstName || 'Prénom')} ${esc(d.lastName || 'Nom')}</b>
      <small>${flagSvg(d.nationality, 16)} ${d.age} ans · ${d.height} cm · pied ${d.foot}</small>
      <small>${esc(POSITIONS[d.position].label)} · ${esc(ARCHETYPES[fam].find((a) => a.id === d.archetype)?.label || '')}</small></div>
      ${fp ? `<div class="ovr"><b>${fp.overall}</b><small>niveau</small></div>` : ''}`;
}

/** Met à jour la carte d'identité sans reconstruire l'étape (garde le focus du champ). */
function refreshHeader() { const d = career.draft; $('#wizId').innerHTML = idHeader(d, draftPreview(d)); }

function stepErrors(id, d) {
  if (id === 'identite') return validateProfile({ ...d }).filter((e) => /Prénom|Nom|Nationalité|Âge/.test(e));
  if (id === 'aptitudes' && aptitudeBalance(d) !== 0) return ['Équilibrez vos aptitudes : chaque point gagné doit être pris ailleurs.'];
  return [];
}

function setDraft(patch, rerender = true) {
  career.draft = typeof patch === 'function' ? patch(career.draft) : { ...career.draft, ...patch };
  if (rerender) renderWizard();
}

function stepHtml(id, d, fp) {
  const fam = familyOfPosition(d.position);
  if (id === 'identite') return `
    <label class="fld"><span>Prénom</span><input id="fFirst" maxlength="20" autocomplete="off" value="${esc(d.firstName)}" placeholder="Ex. Lenny"></label>
    <label class="fld"><span>Nom</span><input id="fLast" maxlength="20" autocomplete="off" value="${esc(d.lastName)}" placeholder="Ex. Marceau"></label>
    <div class="fld"><span>Nationalité</span><div class="chips scroll">${NATIONALITIES.map((n) => `<button class="chip ${n.id === d.nationality ? 'on' : ''}" data-nat="${n.id}">${flagSvg(n.id, 18)} ${esc(n.label)}</button>`).join('')}</div></div>
    <div class="fld"><span>Âge</span><div class="seg2">${[15, 16].map((a) => `<button data-age="${a}" class="${d.age === a ? 'on' : ''}"><b>${a} ans</b><small>${a === 15 ? 'Plus de marge de progression' : 'Un peu plus prêt physiquement'}</small></button>`).join('')}</div></div>
    <button class="ghost small" id="fRandom">Surprends-moi</button>`;
  if (id === 'apparence') return `
    <div class="fld"><span>Teint</span><div class="swatches">${LOOKS.skin.map((c, i) => `<button class="sw ${d.look.skin === i ? 'on' : ''}" data-skin="${i}" style="background:${c}" aria-label="Teint ${i + 1}"></button>`).join('')}</div></div>
    <div class="fld"><span>Coiffure</span><div class="chips">${LOOKS.hairStyle.map((h) => `<button class="chip ${d.look.hairStyle === h.id ? 'on' : ''}" data-hair="${h.id}">${esc(h.label)}</button>`).join('')}</div></div>
    <div class="fld"><span>Couleur</span><div class="swatches">${LOOKS.hairColor.map((c, i) => `<button class="sw ${d.look.hairColor === i ? 'on' : ''}" data-hc="${i}" style="background:${c}" aria-label="Couleur ${i + 1}"></button>`).join('')}</div></div>
    <label class="fld"><span>Taille : <b id="hVal">${d.height} cm</b></span><input type="range" id="fHeight" min="${HEIGHT_RANGE.min}" max="${HEIGHT_RANGE.max}" value="${d.height}">
      <small class="hint">Grand : jeu de tête, puissance, envergure du gardien. Petit : appuis, accélération, dribble.</small></label>
    <div class="fld"><span>Pied fort</span><div class="seg2">${['droit', 'gauche'].map((f) => `<button data-foot="${f}" class="${d.foot === f ? 'on' : ''}"><b>${f === 'droit' ? 'Droitier' : 'Gaucher'}</b></button>`).join('')}</div>
      <small class="hint">Pour un défenseur central ou un relayeur, il décide du côté où vous jouez.</small></div>`;
  if (id === 'poste') {
    const rows = [['LW', 'ST', 'RW'], ['AM'], ['CM'], ['DM'], ['LB', 'CB', 'RB'], ['GK']];
    const prog = PROGRAM[fam];
    return `
    <div class="pos-pitch">${rows.map((r) => `<div class="pos-row">${r.map((p) => `<button class="pos ${p === d.position ? 'on' : ''}" data-pos="${p}"><b>${POSITIONS[p].abbr}</b><small>${esc(POSITIONS[p].label)}</small></button>`).join('')}</div>`).join('')}</div>
    <div class="card pos-info"><b>${esc(FAMILIES[fam].label)}</b>
      <p>${esc(POS_TEXT[fam])}</p>
      <small>À la détection : ${prog.tech.concat(prog.tactic).map((t) => esc(TEMPLATES[t].title)).join(' · ')}, puis un match à votre poste.</small></div>`;
  }
  if (id === 'profil') return `<div class="arch-list">${ARCHETYPES[fam].map((a) => {
    const mods = Object.entries(a.mods).sort((x, y) => y[1] - x[1]);
    return `<button class="arch ${a.id === d.archetype ? 'on' : ''}" data-arch="${a.id}"><b>${esc(a.label)}</b><p>${esc(a.text)}</p>
      <span class="mods">${mods.filter(([, v]) => v > 0).slice(0, 3).map(([k]) => `<i class="plus">+ ${esc(ATTR_LABELS[k])}</i>`).join('')}${mods.filter(([, v]) => v < 0).slice(-2).map(([k]) => `<i class="minus">− ${esc(ATTR_LABELS[k])}</i>`).join('')}</span></button>`;
  }).join('')}</div>`;
  if (id === 'aptitudes') {
    const bal = aptitudeBalance(d);
    return `<p class="hint">Chaque cran gagné doit être pris sur une autre aptitude : votre joueur a des points forts <em>et</em> des faiblesses.</p>
    <div class="balance ${bal === 0 ? 'ok' : 'ko'}">${bal === 0 ? 'Équilibre atteint' : bal < 0 ? `${-bal} cran(s) à répartir` : `${bal} cran(s) en trop`}</div>
    <div class="apt-list">${aptitudeSet(d.position).map((a) => {
      const v = d.aptitudes[a.id] || 0;
      return `<div class="apt"><span>${esc(a.label)}<small>${a.attrs.map((k) => esc(ATTR_LABELS[k])).join(', ')}</small></span>
        <button class="stp" data-apt="${a.id}" data-d="-1" ${v <= -APT_RANGE ? 'disabled' : ''} aria-label="Baisser">−</button>
        <span class="pips">${[-2, -1, 0, 1, 2].map((k) => `<i class="${k === 0 ? 'zero' : ''} ${(k < 0 && v <= k) || (k > 0 && v >= k) ? (k > 0 ? 'up' : 'down') : ''}"></i>`).join('')}</span>
        <button class="stp" data-apt="${a.id}" data-d="1" ${v >= APT_RANGE || bal >= 0 ? 'disabled' : ''} aria-label="Monter">+</button></div>`;
    }).join('')}</div>
    ${fp ? swHtml(fp) : ''}`;
  }
  // Fiche finale
  if (!fp) return '<p>Profil incomplet.</p>';
  const keys = KEY_SHOW[fam];
  return `<div class="card sheet-card">
      ${keys.map((k) => `<div class="attr-row"><span>${esc(ATTR_LABELS[k])}</span><div class="track"><i style="width:${fp.attrs[k]}%"></i></div><b>${fp.attrs[k]}</b></div>`).join('')}
    </div>
    ${swHtml(fp)}
    <div class="card"><b>Marge de progression estimée</b><p class="hint">Entre ${fp.potential.low} et ${fp.potential.high} selon votre travail et votre parcours. Ce n’est qu’une estimation : chaque centre jugera par lui-même.</p></div>`;
}

const KEY_SHOW = {
  GK: ['reflexes', 'handling', 'diving', 'positioning', 'kicking', 'decisions', 'composure'],
  CB: ['tackling', 'marking', 'heading', 'positioning', 'strength', 'pace', 'passing'],
  FB: ['pace', 'tackling', 'marking', 'crossing', 'stamina', 'positioning', 'dribbling'],
  DM: ['tackling', 'positioning', 'passing', 'marking', 'decisions', 'vision', 'stamina'],
  CM: ['passing', 'vision', 'technique', 'stamina', 'decisions', 'tackling', 'finishing'],
  AM: ['vision', 'passing', 'technique', 'dribbling', 'finishing', 'decisions', 'accel'],
  W: ['pace', 'dribbling', 'accel', 'crossing', 'technique', 'finishing', 'workRate'],
  ST: ['finishing', 'positioning', 'composure', 'heading', 'strength', 'pace', 'technique'],
};
const POS_TEXT = {
  GK: 'Arrêts, sorties, domination des centres et première relance. Vos décisions : sortir ou rester, capter ou boxer, relancer court ou long.',
  CB: 'Duels, couverture, alignement de la ligne et relance. Vos décisions : sortir sur l’attaquant ou rester, monter la ligne ou reculer.',
  FB: 'Tout le couloir : fermer l’ailier, couvrir le second poteau, dédoubler. Le poste historique du moteur.',
  DM: 'Protéger l’axe, couper les lignes de passe, orienter le jeu. Vos décisions : écran, sortie, décrochage entre les centraux.',
  CM: 'Récupérer, relayer, projeter. Vos décisions : soutien, pressing, course tardive dans la surface.',
  AM: 'Entre les lignes : recevoir, créer, conclure. Vos décisions : décrocher, s’infiltrer, presser la relance.',
  W: 'Percuter, centrer, conclure, mais aussi revenir. Vos décisions : appel en profondeur, rester large, repli sur le latéral.',
  ST: 'Finir les actions, fixer les centraux, peser sur la relance adverse. Vos décisions : appels, premier ou second poteau, pressing.',
};

function swHtml(fp) {
  return `<div class="sw-wrap"><div><span class="lbl-s">Points forts</span>${fp.strengths.map((s) => `<span class="pill good">${esc(s.label)}</span>`).join('') || '<span class="pill">Profil équilibré</span>'}</div>
    <div><span class="lbl-s">Points faibles</span>${fp.weaknesses.map((s) => `<span class="pill bad">${esc(s.label)}</span>`).join('') || '<span class="pill">Aucun marqué</span>'}</div></div>`;
}

function bindStep(id) {
  const root = $('#create');
  if (id === 'identite') {
    $('#fFirst').addEventListener('input', (e) => { setDraft({ firstName: e.target.value }, false); refreshHeader(); });
    $('#fLast').addEventListener('input', (e) => { setDraft({ lastName: e.target.value }, false); refreshHeader(); });
    $$('[data-nat]', root).forEach((b) => b.addEventListener('click', () => setDraft({ nationality: b.dataset.nat })));
    $$('[data-age]', root).forEach((b) => b.addEventListener('click', () => setDraft({ age: +b.dataset.age })));
    $('#fRandom').addEventListener('click', () => {
      const p = randomProfile(createRng(Math.floor(Math.random() * 1e9)));
      setDraft(p);
    });
  }
  if (id === 'apparence') {
    $$('[data-skin]', root).forEach((b) => b.addEventListener('click', () => setDraft((d) => ({ ...d, look: { ...d.look, skin: +b.dataset.skin } }))));
    $$('[data-hair]', root).forEach((b) => b.addEventListener('click', () => setDraft((d) => ({ ...d, look: { ...d.look, hairStyle: b.dataset.hair } }))));
    $$('[data-hc]', root).forEach((b) => b.addEventListener('click', () => setDraft((d) => ({ ...d, look: { ...d.look, hairColor: +b.dataset.hc } }))));
    const h = $('#fHeight');
    h.addEventListener('input', () => { $('#hVal').textContent = `${h.value} cm`; setDraft({ height: +h.value }, false); refreshHeader(); });
    $$('[data-foot]', root).forEach((b) => b.addEventListener('click', () => setDraft({ foot: b.dataset.foot })));
  }
  if (id === 'poste') $$('[data-pos]', root).forEach((b) => b.addEventListener('click', () => setDraft((d) => withPosition(d, b.dataset.pos))));
  if (id === 'profil') $$('[data-arch]', root).forEach((b) => b.addEventListener('click', () => setDraft({ archetype: b.dataset.arch })));
  if (id === 'aptitudes') $$('[data-apt]', root).forEach((b) => b.addEventListener('click', () => setDraft((d) => stepAptitude(d, b.dataset.apt, +b.dataset.d))));
}

function flash(text) {
  let el = $('#flash');
  if (!el) { el = document.createElement('div'); el.id = 'flash'; document.body.appendChild(el); }
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(flash.t);
  flash.t = setTimeout(() => el.classList.remove('show'), 2600);
}

// ================================================================ journée de détection
function renderHub() {
  const p = career.profile, det = career.detection;
  const phaseDone = (ph) => (ph === 'tech' ? det.tech.reps.length >= det.plan.tech.length : ph === 'tactic' ? det.tactic.reps.length >= det.plan.tactic.length : !!det.match);
  const items = (ph) => det.plan[ph].map((st, i) => {
    const r = det[ph].reps[i];
    const sc = r ? (ph === 'tech' ? r.score : r.reading) : null;
    return `<li class="${r ? 'done' : i === det[ph].reps.length && det.phase === ph ? 'cur' : ''}"><span>${esc(st.title)}</span>${r ? `<b class="${sc >= 0.6 ? 'ok' : sc < 0.4 ? 'ko' : ''}">${Math.round(sc * 100)}</b>${r.simulated ? '<em>simulé</em>' : ''}` : '<i></i>'}</li>`;
  }).join('');
  const cur = currentStep();
  $('#hub').innerHTML = `
    <div class="scene-head">${sceneSvg(det.phase === 'match' ? 'vestiaire' : 'terrain', { colors: KIT, label: p.number })}
      <div class="scene-title"><span class="kicker">Journée de détection</span><h2>${esc(p.firstName)} ${esc(p.lastName)}</h2><p>${esc(POSITIONS[p.position].label)} · ${esc(ARCHETYPES[p.family].find((a) => a.id === p.archetype).label)}</p></div></div>
    <div class="wrap">
      <div class="phases">
        <div class="phase ${phaseDone('tech') ? 'done' : det.phase === 'tech' ? 'cur' : ''}"><h4><span>1</span> Ateliers techniques</h4><ul>${items('tech')}</ul></div>
        <div class="phase ${phaseDone('tactic') ? 'done' : det.phase === 'tactic' ? 'cur' : ''}"><h4><span>2</span> Lecture du jeu</h4><ul>${items('tactic')}</ul></div>
        <div class="phase ${det.match ? 'done' : det.phase === 'match' ? 'cur' : ''}"><h4><span>3</span> Match de détection</h4>
          <ul><li class="${det.match ? 'done' : det.phase === 'match' ? 'cur' : ''}"><span>${esc(DETECTION_TEAMS.home.name)} – ${esc(DETECTION_TEAMS.away.name)}</span>${det.match ? `<b>${det.match.rating.toFixed(1)}</b><em>${det.match.score.for}–${det.match.score.against}${det.match.simulated ? ' · simulé' : ''}</em>` : '<i></i>'}</li></ul></div>
      </div>
      ${cur ? stepCard(cur) : `<div class="card next-card"><h3>La journée est terminée</h3><p>Les recruteurs comparent leurs notes. Chaque centre juge selon ses propres critères.</p>
        <button class="primary big" id="toOffers">Découvrir les propositions</button></div>`}
      <button class="ghost back" data-home>‹ Accueil (progression sauvegardée)</button>
    </div>`;
  bindHome($('#hub'));
  $('#toOffers')?.addEventListener('click', () => { career = closeDetection(career); persist(); renderOffers(); showScreen('offers'); });
  $('#playStep')?.addEventListener('click', () => playStep(cur));
  $('#simStep')?.addEventListener('click', () => simulateStep(cur));
  $('#simAll')?.addEventListener('click', () => simulateAll());
}

function currentStep() {
  const det = career.detection;
  if (det.phase === 'tech') return { phase: 'tech', i: det.tech.reps.length, ...det.plan.tech[det.tech.reps.length] };
  if (det.phase === 'tactic') return { phase: 'tactic', i: det.tactic.reps.length, ...det.plan.tactic[det.tactic.reps.length] };
  if (det.phase === 'match') return { phase: 'match' };
  return null;
}

function stepCard(cur) {
  if (cur.phase === 'match') {
    const p = career.profile;
    const coach = roleBriefing(p.family, DETECTION_TEAMS.away, 'leur joueur clé', profileSlot(p).startsWith('R') ? 'droite' : 'gauche');
    return `<div class="card next-card locker"><span class="kicker">Vestiaire · consignes du sélectionneur</span><h3>${esc(coach.title)}</h3>
      <ul>${coach.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      <div class="reco"><span class="pill acc">Posture : ${esc(MENTALITIES[coach.mentality].label)}</span><span class="pill">2 × 10 min · Temps forts</span></div>
      <p class="hint">Les recruteurs regardent votre match à votre poste, pas seulement le score.</p>
      <div class="btn-row"><button class="ghost" id="simStep">Simuler le match</button><button class="primary" id="playStep">Jouer le match</button></div></div>`;
  }
  const tpl = TEMPLATES[cur.templateId];
  return `<div class="card next-card"><span class="kicker">${cur.phase === 'tech' ? 'Atelier technique' : 'Lecture du jeu'} · ${cur.i + 1}/${career.detection.plan[cur.phase].length}</span>
    <h3>${esc(tpl.title)}</h3><p>${esc(tpl.brief)}</p><small class="hint">Évalué : ${esc(tpl.skill)}.</small>
    <div class="btn-row"><button class="ghost" id="simStep">Simuler</button><button class="primary" id="playStep">Jouer</button></div>
    <button class="link" id="simAll">Simuler le reste de la journée</button></div>`;
}

async function simulateStep(cur) {
  busy(true, cur.phase === 'match' ? 'Simulation du match…' : 'Simulation…');
  await nextFrame();
  const det = career.detection, p = career.profile;
  if (cur.phase === 'tech') simulateTechRep(det, p);
  else if (cur.phase === 'tactic') simulateTacticRep(det, p);
  else simulateMatch(det, p);
  persist();
  busy(false);
  renderHub();
}

async function simulateAll() {
  const det = career.detection, p = career.profile;
  while (det.phase !== 'done') {
    busy(true, det.phase === 'match' ? 'Simulation du match…' : `Simulation : ${det.phase === 'tech' ? 'ateliers' : 'lecture du jeu'}…`);
    await nextFrame();
    if (det.phase === 'tech') simulateTechRep(det, p);
    else if (det.phase === 'tactic') simulateTacticRep(det, p);
    else simulateMatch(det, p);
    persist();
  }
  busy(false);
  renderHub();
}

function busy(on, text = '') {
  let el = $('#busy');
  if (!el) { el = document.createElement('div'); el.id = 'busy'; el.innerHTML = '<div class="spin"></div><p></p>'; document.body.appendChild(el); }
  $('p', el).textContent = text;
  el.classList.toggle('show', on);
}

function playStep(cur) {
  if (cur.phase === 'match') {
    const cfg = detectionMatchConfig(career.profile, career.detection);
    hooks.startMatch({
      cfg: { ...cfg, level: 'key' },
      label: 'Retour aux recruteurs',
      onFinish: (session) => {
        recordMatch(career.detection, matchSummary(session, false));
        persist();
        renderHub(); showScreen('hub');
      },
    });
    return;
  }
  startDrill(cur);
}

// ================================================================ atelier (écran partagé, V1.1)
function startDrill(cur) {
  const det = career.detection, p = career.profile;
  openDrill({
    templateId: cur.templateId, profile: p, seed: cur.seed, kind: cur.phase,
    kicker: `${cur.phase === 'tech' ? 'Atelier technique' : 'Lecture du jeu'} · ${cur.i + 1}/${det.plan[cur.phase].length}`,
    evaluate: async (run, choiceId) => {
      if (cur.phase === 'tech') {
        const score = run.result.score ?? 0.4;
        recordTech(det, { templateId: cur.templateId, title: cur.title, score, text: run.result.text, choice: run.choice, simulated: false });
        persist();
        return { score };
      }
      busy(true, 'Les recruteurs rejouent la situation avec les autres options…');
      await nextFrame();
      const rep = tacticRep(det, p, choiceId);
      recordTactic(det, rep);
      persist();
      busy(false);
      return { score: rep.reading, cf: rep.eval, choice: rep.choice, bestLabel: rep.bestLabel };
    },
    onContinue: () => { renderHub(); showScreen('hub'); },
    onQuit: () => { renderHub(); showScreen('hub'); },
  });
  showScreen('drill');
}

// ================================================================ propositions
function renderOffers() {
  const { report, offers, declined } = career.recruitment;
  const p = career.profile, det = career.detection;
  $('#offers').innerHTML = `
    <div class="scene-head">${sceneSvg('recrutement', { colors: KIT })}<div class="scene-title"><span class="kicker">Espace recrutement</span><h2>Les centres ont fait leur choix</h2><p>${offers.length} centre(s) vous ouvrent leur porte. À vous de choisir.</p></div></div>
    <div class="wrap">
      <div class="card report">
        <div class="rep-head">${avatarSvg(p, { kit: KIT, size: 56, id: 'rav' })}<div><b>${esc(p.firstName)} ${esc(p.lastName)}</b><small>${esc(POSITIONS[p.position].label)} · ${p.age} ans · match ${det.match.rating.toFixed(1)} (${det.match.score.for}–${det.match.score.against})</small></div></div>
        <span class="lbl-s">Rapport d’observation</span>
        ${DIMENSIONS.map((d) => `<div class="dim-row"><span>${esc(d.label)}</span><div class="track"><i style="width:${report.dims[d.id]}%"></i></div><b>${report.dims[d.id]}</b></div>`).join('')}
        <p class="hint">Mélange de vos qualités (45 %) et de ce que vous avez montré aujourd’hui (55 %). Le score du match ne compte presque pas.</p>
      </div>
      <div class="offer-list">${offers.map(offerCard).join('')}</div>
      ${declined.length ? `<details class="card declined"><summary>${declined.length} centre(s) n’ont pas donné suite</summary>
        ${declined.map((d) => { const ac = academyById(d.academyId); return `<div class="dec-row">${crestSvg(ac, 26)}<span><b>${esc(ac.name)}</b><small>${esc(d.reason)}</small></span></div>`; }).join('')}</details>` : ''}
      <button class="ghost back" data-home>‹ Accueil (progression sauvegardée)</button>
    </div>
    <div class="confirm" id="confirm"></div>`;
  bindHome($('#offers'));
  $$('#offers [data-sign]').forEach((b) => b.addEventListener('click', () => confirmSign(b.dataset.sign)));
}

function offerCard(o) {
  const ac = academyById(o.academyId);
  return `<article class="offer" style="--c1:${ac.colors[0]};--c2:${ac.colors[1]}">
    <header>${crestSvg(ac, 46)}<div><h3>${esc(ac.name)}</h3><small>${esc(ac.city)} · ${'★'.repeat(ac.prestige)}${'☆'.repeat(5 - ac.prestige)}</small></div>
      <span class="status ${o.status}">${o.status === 'offre' ? 'Proposition' : 'Essai'}</span></header>
    <p class="philo"><b>${esc(ac.philosophy)}.</b> ${esc(ac.pitch)}</p>
    <div class="facts">
      <div><small>Intérêt</small><b>${esc(o.interest)}</b></div>
      <div><small>Temps de jeu</small><b>${esc(o.playingLabel)}</b><span class="bar"><i style="width:${o.playingTime}%"></i></span></div>
      <div><small>Formation</small><b>${'●'.repeat(ac.training)}${'○'.repeat(5 - ac.training)}</b></div>
      <div><small>Compétition</small><b>${esc(ac.competition)}</b></div>
    </div>
    <ul class="why">${o.reasons.map((r) => `<li class="pos">${esc(r)}</li>`).join('')}${o.concerns.map((r) => `<li class="neg">${esc(r)}</li>`).join('')}</ul>
    <blockquote>« ${esc(ac.recruiter.quote)} »<cite>${esc(ac.recruiter.name)}, ${esc(ac.recruiter.role.toLowerCase())}</cite></blockquote>
    <p class="contract">${esc(o.contract)}</p>
    <button class="primary" data-sign="${ac.id}">Choisir ${esc(ac.short)}</button>
  </article>`;
}

function confirmSign(id) {
  const ac = academyById(id);
  const o = career.recruitment.offers.find((x) => x.academyId === id);
  const el = $('#confirm');
  el.innerHTML = `<div class="confirm-card">${crestSvg(ac, 54)}<h3>${o.status === 'offre' ? 'Signer' : 'Accepter l’essai'} au ${esc(ac.name)} ?</h3>
    <p>${esc(o.contract)}. Ce choix est définitif pour cette carrière.</p>
    <div class="btn-row"><button class="ghost" id="cNo">Réfléchir encore</button><button class="primary" id="cYes">Confirmer</button></div></div>`;
  el.classList.add('show');
  $('#cNo').addEventListener('click', () => el.classList.remove('show'));
  $('#cYes').addEventListener('click', () => {
    career = signOffer(career, id);
    persist();
    renderAcademy(); showScreen('academy');
  });
}

// ================================================================ centre de formation
function renderAcademy() {
  const p = career.profile, s = career.signed, ac = academyById(s.academyId);
  const kit = [ac.colors[0], ac.colors[1]];
  $('#academy').innerHTML = `
    <div class="scene-head">${sceneSvg('centre', { colors: kit, label: ac.name })}<div class="scene-title"><span class="kicker">${s.status === 'offre' ? 'Convention signée' : 'Stage d’essai'}</span><h2>Bienvenue au ${esc(ac.name)}</h2></div></div>
    <div class="wrap">
      <div class="card welcome">${avatarSvg({ ...p }, { kit, size: 84, id: 'aav' })}
        <div><b>${esc(p.firstName)} ${esc(p.lastName)}</b><small>${esc(POSITIONS[p.position].label)} · n° ${p.number}</small>
        <blockquote>« ${esc(ac.recruiter.quote)} »<cite>${esc(ac.recruiter.name)}</cite></blockquote></div></div>
      <div class="card facts-card">
        <div><small>Contrat</small><b>${esc(s.contract)}</b></div>
        <div><small>Temps de jeu attendu</small><b>${esc(s.playingLabel)}</b></div>
        <div><small>Compétition</small><b>${esc(ac.competition)}</b></div>
        <div><small>Philosophie</small><b>${esc(ac.philosophy)}</b></div>
        <div><small>Installations</small><b>${esc(ac.facilities)}</b></div>
      </div>
      <div class="card soon-card"><span class="kicker">Saison 1 · Semaine 1</span><h3>Huit semaines pour s’imposer</h3>
        <p>Entraînements, concurrence au poste, sélection du vendredi, matchs du week-end : votre place se gagne semaine après semaine.</p>
        <button class="primary big" id="aStart">Commencer la première semaine</button></div>
      <div class="timeline">${career.log.map((l) => `<div>${esc(l.text)}</div>`).join('')}</div>
      <div class="btn-row"><button class="ghost" data-home>Accueil</button><button class="ghost danger" id="aReset">Effacer la carrière</button></div>
    </div>`;
  bindHome($('#academy'));
  $('#aStart').addEventListener('click', () => { career = ensureSeason(career); persist(); route(); });
  $('#aReset').addEventListener('click', () => {
    if (!confirm('Effacer définitivement cette carrière ?')) return;
    deleteCareer(careerId, storage); career = null; careerId = null; renderHome(); showScreen('home');
  });
}

// ================================================================ démarrage
export function initCareerUI(h) {
  hooks = { ...hooks, ...h };
  storage = defaultStorage();
  const setupBack = document.createElement('button');
  setupBack.className = 'ghost back';
  setupBack.textContent = '‹ Accueil';
  setupBack.addEventListener('click', () => { renderHome(); showScreen('home'); });
  $('#setup .setup-wrap')?.prepend(setupBack);
  initSeasonUI({
    getCareer: () => career, persist, showScreen, flash, busy,
    startMatch: (o) => hooks.startMatch(o),
    goHome: () => { persist(); renderHome(); showScreen('home'); },
  });
  renderHome();
  showScreen('home');
  // Accès pour les tests de fumée.
  window.__career = { get state() { return career; }, get id() { return careerId; }, route, renderHome, storage: () => storage, ACADEMIES };
}
