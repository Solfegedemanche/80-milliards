// Interface V1.1 : les huit premières semaines au centre de formation.
// Les écrans n'ont aucune règle : ils affichent l'état de saison
// (career/season.js) et appellent ses transitions.
import { openDrill } from './drill-screen.js';
import { avatarSvg, crestSvg, sceneSvg } from './art.js';
import { POSITIONS } from '../roles/roles.js';
import { ATTR_LABELS, aptitudeSet } from '../career/player.js';
import { TEMPLATES, evaluateOptions, readingScore } from '../career/drills.js';
import { findDrillSeed, summarizeEval } from '../career/detection.js';
import { academyById } from '../career/academies.js';
import { createSession, enterAtHalftime } from '../game/session.js';
import { hashSeed } from '../core/rng.js';
import {
  ALTERNATIVES, INTENSITIES, SEASON_WEEKS, SESSION_KINDS, STATUS_LABEL, STYLE_LABEL,
  chooseAlternative, closeWeek, completeSession, confirmPlan, nextSessionIndex, recordWeekMatch, resolveEvent,
  seasonReview, setFocus, simulateTraining, standings, suggestedIntensity, summarizeLeagueMatch, weekMatchConfig, xpNeeded,
} from '../career/season.js';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const f1 = (x) => (x == null ? '—' : (Math.round(x * 10) / 10).toFixed(1).replace('.', ','));
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));

let api = null;   // {getCareer, persist, showScreen, startMatch, goHome, busy, flash}
let tab = 'semaine';

export function initSeasonUI(a) { api = a; }

const C = () => api.getCareer();
const S = () => C().season;
const P = () => C().profile;
/** Profil « du moment » : identité de la V1, attributs de la saison. */
const liveProfile = () => ({ ...P(), attrs: { ...S().me.attrs } });

function save() { api.persist(); }

// ================================================================ écran
export function renderSeason() {
  const season = S();
  const el = $('#season');
  if (season.phase === 'done') { el.innerHTML = doneHtml(); bindDone(); return; }
  const ac = academyById(season.academyId);
  const cur = season.cur;
  const opp = season.league.teams.find((t) => t.id === cur.fixture.oppId);
  el.innerHTML = `
    <div class="scene-head season-head">${sceneSvg('centre', { colors: ac.colors, label: ac.short })}
      <div class="scene-title"><span class="kicker">Semaine ${season.week}/${SEASON_WEEKS} · ${esc(ac.competition)}</span>
      <h2>${esc(ac.name)}</h2><p>Ce week-end : ${cur.fixture.home ? 'réception de' : 'déplacement à'} <b>${esc(opp.name)}</b> <small>(${esc(STYLE_LABEL[opp.style])})</small></p></div>
      <div class="sh-crest">${crestSvg(ac, 46)}</div></div>
    ${stripHtml()}
    <div class="wrap season-wrap">
      ${gaugesHtml()}
      <div class="tabs season-tabs" role="tablist">${[['semaine', 'Semaine'], ['effectif', 'Effectif'], ['classement', 'Classement'], ['stats', 'Mes stats']]
        .map(([id, l]) => `<button role="tab" data-tab="${id}" class="${tab === id ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div id="sBody">${bodyHtml()}</div>
      <div class="btn-row season-foot"><button class="ghost" id="sHome">‹ Accueil</button></div>
    </div>`;
  $$('#season [data-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; renderSeason(); }));
  $('#sHome').addEventListener('click', () => api.goHome());
  bindBody();
}

function stripHtml() {
  const season = S();
  const cells = [];
  for (let w = 1; w <= SEASON_WEEKS; w++) {
    const h = season.history[w - 1];
    let cls = '', top = `S${w}`, sub = '';
    if (h) {
      const m = h.match;
      const r = m.gf > m.ga ? 'V' : m.gf < m.ga ? 'D' : 'N';
      cls = `done r${r}`;
      sub = `${m.gf}-${m.ga}`;
      top = h.selection.status === 'titulaire' ? 'T' : h.selection.status === 'remplacant' ? (m.played ? 'E' : 'R') : '—';
    } else if (w === season.week) { cls = 'now'; sub = '…'; }
    cells.push(`<div class="wk ${cls}" title="Semaine ${w}"><b>${top}</b><small>${sub}</small></div>`);
  }
  return `<div class="week-strip" aria-label="Calendrier">${cells.join('')}</div>`;
}

function gauge(label, v, max, cls = '', text = '') {
  return `<div class="gauge ${cls}"><small>${label}</small><span class="bar"><i style="width:${Math.max(3, Math.min(100, (v / max) * 100))}%"></i></span><b>${text || Math.round(v)}</b></div>`;
}

function gaugesHtml() {
  const me = S().me, p = P();
  const formTxt = me.form >= 1.5 ? 'Excellente' : me.form >= 0.5 ? 'Bonne' : me.form > -0.5 ? 'Normale' : me.form > -1.5 ? 'Moyenne' : 'Mauvaise';
  const d = me.ovr - me.startOvr;
  return `<div class="card season-me">
    <div class="me-id">${avatarSvg(p, { kit: academyById(S().academyId).colors, size: 54, id: 'sav' })}
      <div><b>${esc(p.firstName)} ${esc(p.lastName)}</b><small>${esc(POSITIONS[p.position].label)} · n° ${p.number}</small>
      <div class="me-ovr">Niveau <b>${me.ovr}</b>${d ? ` <span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d}</span>` : ''}</div></div></div>
    <div class="gauges">
      ${gauge('Forme', me.form + 3, 6, me.form >= 0.5 ? 'good' : me.form <= -0.5 ? 'bad' : '', formTxt)}
      ${gauge('Fatigue', me.fatigue, 100, me.fatigue >= 60 ? 'bad' : me.fatigue <= 30 ? 'good' : 'warn', `${Math.round(me.fatigue)}`)}
      ${gauge('Confiance du coach', me.trust, 100, me.trust >= 62 ? 'good' : me.trust <= 40 ? 'bad' : '')}
      ${gauge('Relation capitaine', me.rel.captain, 100)}
      ${gauge('Relation concurrent', me.rel.rival, 100)}
    </div>${me.injured ? '<p class="warn-line">Blessé : forfait ce week-end.</p>' : ''}</div>`;
}

function bodyHtml() {
  if (tab === 'effectif') return squadHtml();
  if (tab === 'classement') return tableHtml();
  if (tab === 'stats') return statsHtml();
  const step = S().cur.step;
  if (step === 'plan') return planHtml();
  if (step === 'training') return trainingHtml();
  if (step === 'event') return eventHtml();
  if (step === 'match' || step === 'selection') return selectionHtml();
  return reviewHtml();
}

function bindBody() {
  if (tab !== 'semaine') return;
  const step = S().cur.step;
  if (step === 'plan') bindPlan();
  else if (step === 'training') bindTraining();
  else if (step === 'event') bindEvent();
  else if (step === 'match' || step === 'selection') bindSelection();
  else bindReview();
}

// ================================================================ lundi
function planHtml() {
  const season = S(), cur = season.cur, me = season.me, a = cur.advice;
  const set = aptitudeSet(P().position);
  return `<div class="card coach-card"><span class="kicker">Lundi · le coach</span>
      <h3>${esc(a.title)}</h3><p>« ${esc(a.consigne)} »</p>
      <p class="fine">${esc(a.why)} Axe conseillé : <b>${esc(a.axisLabel)}</b>.</p></div>
    <div class="card"><span class="kicker">Votre axe de progression</span>
      <p class="fine">L’axe choisi reçoit l’essentiel du travail de la semaine. Insister toujours sur le même rapporte de moins en moins.</p>
      <div class="axes">${set.map((x) => {
        const need = xpNeeded(season, x.id), have = me.xp[x.id];
        return `<button class="axis ${me.focus === x.id ? 'on' : ''}" data-axis="${x.id}">
          <b>${esc(x.label)}${x.id === a.axis ? ' <em>conseillé</em>' : ''}</b>
          <small>${x.attrs.map((k) => `${esc(ATTR_LABELS[k] || k)} ${me.attrs[k]}`).join(' · ')}</small>
          <span class="bar"><i style="width:${Math.round((have / need) * 100)}%"></i></span>
          <small class="gain">${me.gains[x.id] ? `+${me.gains[x.id]} cran(s) depuis l’arrivée` : 'Pas encore de cran'}</small></button>`;
      }).join('')}</div></div>
    <div class="card"><span class="kicker">Organisation</span>
      <p class="fine">Semaine détaillée : vous jouez ou simulez chaque séance, et vous réglez l’intensité. Semaine express : le staff gère les séances selon votre fatigue ; il ne reste que l’événement, la sélection et le match.</p>
      <div class="btn-row"><button class="ghost" id="pExpress">Semaine express</button><button class="primary" id="pDetail">Semaine détaillée</button></div></div>`;
}

function bindPlan() {
  $$('#sBody [data-axis]').forEach((b) => b.addEventListener('click', () => { setFocus(S(), b.dataset.axis); save(); renderSeason(); }));
  $('#pDetail').addEventListener('click', () => { confirmPlan(S()); save(); renderSeason(); });
  $('#pExpress').addEventListener('click', () => { confirmPlan(S()); simulateTraining(S()); save(); renderSeason(); });
}

// ================================================================ séances
function trainingHtml() {
  const season = S(), cur = season.cur, me = season.me;
  const next = nextSessionIndex(season);
  const reco = suggestedIntensity(me.fatigue);
  return `<div class="card"><span class="kicker">Mardi – jeudi · entraînements</span>
      <p class="fine">Axe de la semaine : <b>${esc(aptitudeSet(P().position).find((x) => x.id === me.focus).label)}</b>. Jouer une séance vous-même apprend un peu plus que la simuler. Intensité conseillée selon votre fatigue : <b>${INTENSITIES[reco].label}</b>.</p></div>
    ${cur.sessions.map((s, i) => sessionCard(s, i, i === next, reco)).join('')}
    ${next >= 0 ? '<div class="btn-row"><button class="ghost" id="tAll">Simuler les séances restantes</button></div>' : ''}
    ${notesHtml()}`;
}

function sessionCard(s, i, active, reco) {
  const K = SESSION_KINDS[s.kind];
  const tpl = s.templateId ? TEMPLATES[s.templateId] : null;
  const title = tpl ? tpl.title : 'Opposition à onze contre onze';
  const skill = tpl ? tpl.skill : 'Mise en place du match du week-end : le coach observe qui applique ses consignes.';
  if (s.done) {
    return `<div class="card sess done"><div class="sess-h"><span class="kicker">${esc(s.day)} · ${esc(K.short)}</span><span class="sess-score ${s.score >= 60 ? 'ok' : s.score < 45 ? 'ko' : ''}">${s.score}</span></div>
      <b>${esc(title)}</b><small>${s.played ? 'Jouée' : 'Simulée'} · ${esc(INTENSITIES[s.intensity].label)} · confiance ${s.trustD >= 0 ? '+' : ''}${f1(s.trustD)}${s.knock ? ' · <span class="ko">pépin physique</span>' : ''}</small></div>`;
  }
  return `<div class="card sess ${active ? 'active' : 'later'}"><div class="sess-h"><span class="kicker">${esc(s.day)} · ${esc(K.short)}</span></div>
    <b>${esc(title)}</b><small>${esc(skill)}</small>
    ${active ? `<div class="seg intens" role="group" aria-label="Intensité">${Object.values(INTENSITIES).map((I) => `<button data-int="${I.id}" class="${s.intensity === I.id ? 'on' : ''} ${I.id === reco ? 'reco' : ''}">${I.label}</button>`).join('')}</div>
    <p class="fine">${esc(INTENSITIES[s.intensity].text)}</p>
    <div class="btn-row">${tpl ? `<button class="primary" data-play="${i}">Jouer l’atelier</button>` : ''}<button class="${tpl ? 'ghost' : 'primary'}" data-sim="${i}">${tpl ? 'Simuler' : 'Participer (simulé)'}</button></div>` : ''}</div>`;
}

function bindTraining() {
  const season = S();
  const i = nextSessionIndex(season);
  $$('#sBody [data-int]').forEach((b) => b.addEventListener('click', () => { season.cur.sessions[i].intensity = b.dataset.int; save(); renderSeason(); }));
  $('#sBody [data-sim]')?.addEventListener('click', () => { completeSession(season, i, {}); save(); afterSession(); });
  $('#sBody [data-play]')?.addEventListener('click', () => playSession(i));
  $('#tAll')?.addEventListener('click', () => { simulateTraining(season); save(); renderSeason(); });
}

function afterSession() { renderSeason(); }

/** Séance jouée : un atelier du moteur, comme à la détection. */
function playSession(i) {
  const season = S(), s = season.cur.sessions[i];
  const prof = liveProfile();
  const kind = s.kind === 'tactic' ? 'tactic' : 'tech';
  const seed = findDrillSeed(s.templateId, prof, hashSeed(`train:${season.seed}:${season.week}:${i}`) % 100000);
  openDrill({
    templateId: s.templateId, profile: prof, seed, kind,
    kicker: `${s.day} · ${SESSION_KINDS[s.kind].label}`,
    evaluate: async (run, choiceId) => {
      if (kind === 'tech') {
        const score = run.result.score ?? 0.4;
        completeSession(season, i, { score, played: true });
        save();
        return { score };
      }
      api.busy(true, 'Le staff rejoue la situation avec les autres options…');
      await nextFrame();
      const evaln = evaluateOptions(s.templateId, prof, seed);
      const reading = evaln ? readingScore(evaln, choiceId) : 0.6;
      const best = evaln ? [...evaln.options].sort((a, b) => b.mean - a.mean)[0] : null;
      completeSession(season, i, { score: reading, played: true });
      save();
      api.busy(false);
      return {
        score: reading, choice: choiceId, bestLabel: best?.label,
        cf: summarizeEval(evaln),
      };
    },
    onContinue: () => { renderSeason(); api.showScreen('season'); },
    onQuit: () => { renderSeason(); api.showScreen('season'); },
  });
  api.showScreen('drill');
}

function notesHtml() {
  const notes = S().cur.notes;
  if (!notes.length) return '';
  return `<div class="card wk-notes"><span class="kicker">Cette semaine</span>${notes.map((n) => `<p class="${n.type === 'good' ? 'ok' : 'ko'}">${esc(n.text)}</p>`).join('')}</div>`;
}

// ================================================================ événement
function eventHtml() {
  const ev = S().cur.event;
  return `<div class="card event-card"><span class="kicker">Dans la semaine</span><h3>${esc(ev.title)}</h3><p>${esc(ev.text)}</p>
    <div class="choices">${ev.choices.map((c) => `<button class="choice" data-ev="${c.id}"><b>${esc(c.label)}</b></button>`).join('')}</div></div>${notesHtml()}`;
}
function bindEvent() {
  $$('#sBody [data-ev]').forEach((b) => b.addEventListener('click', () => { resolveEvent(S(), P(), b.dataset.ev); save(); renderSeason(); }));
}

// ================================================================ sélection et match
function selectionHtml() {
  const season = S(), cur = season.cur, sel = cur.selection;
  const ev = cur.event?.choice ? `<div class="card event-card done"><span class="kicker">${esc(cur.event.title)}</span><p>${esc(cur.event.result)}</p></div>` : '';
  const opp = season.league.teams.find((t) => t.id === cur.fixture.oppId);
  const st = sel.status;
  let actions = '';
  if (st === 'titulaire') {
    actions = `<p class="fine">Consigne : <b>${esc(cur.advice.title)}</b> — ${esc(cur.advice.consigne)}</p>
      <div class="btn-row"><button class="ghost" data-msim>Simuler le match</button><button class="primary" data-mplay>Jouer le match</button></div>`;
  } else if (st === 'remplacant' && sel.subOn) {
    actions = `<p>Le coach vous prévient : vous entrerez à la mi-temps.</p><p class="fine">La première période se joue sans vous ; vous vivez la seconde.</p>
      <div class="btn-row"><button class="ghost" data-msim>Simuler</button><button class="primary" data-mplay>Jouer la seconde période</button></div>`;
  } else {
    const alts = ALTERNATIVES.filter((a) => (st === 'blesse' ? a.id === 'video' : st === 'remplacant' ? a.id !== 'reserve' : true));
    actions = `<p>${st === 'remplacant' ? 'Vous resterez sur le banc tout le match. Il y a autre chose à faire de ce week-end :' : st === 'blesse' ? 'Pas de match pour vous. Le staff vous propose :' : 'Vous n’êtes pas dans le groupe. Ce week-end peut quand même compter :'}</p>
      <div class="choices">${alts.map((a) => `<button class="choice" data-alt="${a.id}"><b>${esc(a.label)}</b><small>${esc(a.text)}</small></button>`).join('')}</div>`;
  }
  return `${ev}<div class="card sel-card s-${st}"><span class="kicker">Vendredi · la liste du coach</span>
      <div class="sel-status">${esc(STATUS_LABEL[st])}</div>
      ${sel.reasons.map((r) => `<p class="fine">${esc(r)}</p>`).join('')}
      ${st === 'remplacant' && !sel.subOn ? '' : ''}
      <div class="compet"><small>Concurrence au poste (${esc(POSITIONS[season.position].label)}) :</small>
      ${sel.competitors.map((c) => `<div class="comp"><b>${esc(c.name)}</b><span class="${c.starts ? 'ok' : ''}">${c.starts ? 'titulaire' : c.bench ? 'remplaçant' : 'non retenu'}</span><small>niveau ${c.ovr} · ${c.form >= 1 ? 'en forme' : c.form <= -1 ? 'en méforme' : 'forme normale'} · fatigue ${c.fatigue}</small></div>`).join('')}</div></div>
    <div class="card match-card"><span class="kicker">Samedi · ${cur.fixture.home ? 'à domicile' : 'à l’extérieur'}</span>
      <h3>${esc(academyById(season.academyId).short)} – ${esc(opp.short)}</h3><p class="fine">${esc(opp.name)} : ${esc(STYLE_LABEL[opp.style])}, système ${esc(opp.formation)}.</p>${actions}</div>`;
}

function bindSelection() {
  $('#sBody [data-mplay]')?.addEventListener('click', playMatch);
  $('#sBody [data-msim]')?.addEventListener('click', simulateMatchUI);
  $$('#sBody [data-alt]').forEach((b) => b.addEventListener('click', () => {
    chooseAlternative(S(), b.dataset.alt);
    recordWeekMatch(S(), P(), null);
    save(); renderSeason();
  }));
}

function prepare(cfg) {
  return (sess) => {
    sess.human.mentality = cfg.mentality;
    if (cfg.sub) enterAtHalftime(sess, cfg.sub);
  };
}

function playMatch() {
  const cfg = weekMatchConfig(S(), liveProfile());
  api.startMatch({
    cfg: { homeClub: cfg.homeClub, awayClub: cfg.awayClub, slot: cfg.slot, player: cfg.player, seed: cfg.seed, halfLength: cfg.halfLength, level: 'key', prepare: prepare(cfg) },
    label: 'Retour au centre',
    onFinish: (sess) => {
      recordWeekMatch(S(), P(), summarizeLeagueMatch(sess, { simulated: false }));
      save(); tab = 'semaine'; renderSeason(); api.showScreen('season');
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
  renderSeason();
}

// ================================================================ bilan
function reviewHtml() {
  const season = S(), cur = season.cur, m = cur.match, me = season.me;
  const opp = season.league.teams.find((t) => t.id === m.oppId);
  const ac = academyById(season.academyId);
  const res = m.gf > m.ga ? 'Victoire' : m.gf < m.ga ? 'Défaite' : 'Match nul';
  const day = season.league.results[season.week - 1] || [];
  const name = (id) => season.league.teams.find((t) => t.id === id).short;
  const tr = Math.round(me.trust - cur.trust0), dv = me.ovr - cur.ovr0;
  return `<div class="card review-card"><span class="kicker">Dimanche · bilan de la semaine</span>
      <h3>${res} ${m.home ? `${esc(ac.short)} ${m.gf}–${m.ga} ${esc(opp.short)}` : `${esc(opp.short)} ${m.ga}–${m.gf} ${esc(ac.short)}`}</h3>
      ${m.played ? `<div class="rv-rate"><b>${f1(m.rating)}</b><div><small>${m.sub ? 'Entré à la mi-temps' : 'Titulaire'} · ${m.minutes} min${m.simulated ? ' · simulé' : ''}</small>
        <small>${[m.goals ? `${m.goals} but(s)` : '', m.assists ? `${m.assists} passe(s) décisive(s)` : '', m.saves ? `${m.saves} arrêt(s)` : '', m.cleanSheet && (season.family === 'GK' || season.family === 'CB' || season.family === 'FB' || season.family === 'DM') ? 'aucun but encaissé' : ''].filter(Boolean).join(' · ') || 'Pas de statistique décisive'}</small></div></div>
        ${(m.highlights || []).filter((h) => Math.abs(h.delta) >= 0.25).slice(0, 4).map((h) => `<p class="fine"><span class="${h.delta >= 0 ? 'ok' : 'ko'}">${h.delta >= 0 ? '+' : ''}${f1(h.delta)}</span> ${esc(h.text)}</p>`).join('')}`
    : `<p class="fine">${esc(STATUS_LABEL[cur.selection.status])}${cur.alt ? ` · ${esc(cur.alt.label)} : ${esc(cur.alt.text)}` : ''}</p>`}
      <div class="rv-grid">
        <div><small>Niveau</small><b>${me.ovr}${dv ? ` (${dv > 0 ? '+' : ''}${dv})` : ''}</b></div>
        <div><small>Confiance</small><b>${Math.round(me.trust)} (${tr >= 0 ? '+' : ''}${tr})</b></div>
        <div><small>Fatigue</small><b>${Math.round(me.fatigue)}</b></div>
        <div><small>Travail</small><b>${f1(cur.xpWeek)}</b></div>
      </div></div>
    ${notesHtml()}
    <div class="card"><span class="kicker">Journée ${season.week}</span>${day.map((r) => `<div class="res-row ${r.h === season.academyId || r.a === season.academyId ? 'me' : ''}"><span>${esc(name(r.h))}</span><b>${r.gh} – ${r.ga}</b><span>${esc(name(r.a))}</span></div>`).join('')}</div>
    <div class="btn-row"><button class="primary" id="rNext">${season.week >= SEASON_WEEKS ? 'Bilan des huit semaines' : 'Semaine suivante'}</button></div>`;
}
function bindReview() {
  $('#rNext').addEventListener('click', () => { closeWeek(S(), P()); save(); tab = 'semaine'; renderSeason(); window.scrollTo(0, 0); });
}

// ================================================================ onglets
function squadHtml() {
  const season = S(), me = season.me, p = P();
  const order = ['GK', 'RB', 'CB', 'LB', 'DM', 'CM', 'AM', 'RW', 'LW', 'ST'];
  const rows = season.squad.map((m) => ({ ...m, me: false })).concat([{ id: 'me', name: `${p.firstName} ${p.lastName}`, number: p.number, pos: p.position, ovr: me.ovr, form: me.form, fatigue: me.fatigue, apps: me.stats.apps, goals: me.stats.goals, tag: null, me: true }]);
  rows.sort((a, b) => order.indexOf(a.pos) - order.indexOf(b.pos) || b.ovr - a.ovr);
  const formIc = (f) => (f >= 1 ? '▲' : f <= -1 ? '▼' : '•');
  return `<div class="card"><span class="kicker">Effectif U17 · ${season.formation}</span>
    <p class="fine">Les niveaux évoluent chaque semaine. Vos concurrents directs sont signalés.</p>
    <div class="squad">${rows.map((m) => `<div class="sq ${m.me ? 'me' : ''} ${m.pos === season.position && !m.me ? 'rival' : ''}">
      <span class="n">${m.number}</span><span class="pos">${esc(POSITIONS[m.pos]?.abbr || m.pos)}</span><span class="nm">${esc(m.name)}${m.tag === 'capitaine' ? ' <em>(C)</em>' : ''}</span>
      <span class="lv">${Math.round(m.ovr)}</span><span class="fm ${m.form >= 1 ? 'ok' : m.form <= -1 ? 'ko' : ''}">${formIc(m.form)}</span><span class="ap">${m.apps} m · ${m.goals} b</span></div>`).join('')}</div></div>`;
}

function tableHtml() {
  const season = S();
  const t = standings(season);
  const name = (id) => season.league.teams.find((x) => x.id === id);
  return `<div class="card"><span class="kicker">${esc(season.league.name)}</span>
    <table class="standings"><thead><tr><th></th><th>Équipe</th><th>J</th><th>G</th><th>N</th><th>P</th><th>Diff</th><th>Pts</th></tr></thead><tbody>
    ${t.map((r, i) => `<tr class="${r.me ? 'me' : ''}"><td>${i + 1}</td><td>${esc(r.name)}</td><td>${r.p}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td>${r.gf - r.ga > 0 ? '+' : ''}${r.gf - r.ga}</td><td><b>${r.pts}</b></td></tr>`).join('')}
    </tbody></table></div>
    <div class="card"><span class="kicker">Calendrier</span>${season.league.fixtures.map((day, w) => {
      const g = day.find((f) => f.h === season.academyId || f.a === season.academyId);
      const r = season.league.results[w]?.find((x) => x.h === g.h && x.a === g.a);
      return `<div class="res-row me ${w + 1 === season.week ? 'now' : ''}"><small>J${w + 1}</small><span>${esc(name(g.h).short)}</span><b>${r ? `${r.gh} – ${r.ga}` : '–'}</b><span>${esc(name(g.a).short)}</span></div>`;
    }).join('')}</div>`;
}

function statsHtml() {
  const season = S(), me = season.me, s = me.stats;
  const avg = s.ratings.length ? s.ratings.reduce((a, b) => a + b, 0) / s.ratings.length : null;
  const tAvg = s.trainingScores.length ? Math.round((s.trainingScores.reduce((a, b) => a + b, 0) / s.trainingScores.length) * 100) : null;
  const gk = season.family === 'GK';
  const changed = Object.keys(me.attrs).filter((k) => me.attrs[k] !== me.startAttrs[k]).map((k) => ({ k, d: me.attrs[k] - me.startAttrs[k] })).sort((a, b) => b.d - a.d);
  return `<div class="card"><span class="kicker">Statistiques individuelles</span>
    <div class="mini-stats">
      <div><b>${s.apps}</b><small>Matchs</small></div><div><b>${s.starts}</b><small>Titularisations</small></div>
      <div><b>${s.minutes}</b><small>Minutes</small></div><div><b>${f1(avg)}</b><small>Note moyenne</small></div>
      ${gk ? `<div><b>${s.saves}</b><small>Arrêts</small></div><div><b>${s.cleanSheets}</b><small>Sans encaisser</small></div>`
    : `<div><b>${s.goals}</b><small>Buts</small></div><div><b>${s.assists}</b><small>Passes déc.</small></div>`}
      <div><b>${s.bench}</b><small>Banc sans jouer</small></div><div><b>${s.out}</b><small>Non retenu</small></div>
      <div><b>${s.trainings}</b><small>Séances</small></div><div><b>${tAvg ?? '—'}</b><small>Note moy. séances</small></div>
    </div>
    ${s.ratings.length ? `<div class="ratings">${s.ratings.map((r) => `<span class="${r >= 6.8 ? 'ok' : r < 5.8 ? 'ko' : ''}">${f1(r)}</span>`).join('')}</div>` : ''}</div>
    <div class="card"><span class="kicker">Progression des aptitudes</span>
    ${aptitudeSet(P().position).map((x) => `<div class="sub-row"><span>${esc(x.label)}${me.focus === x.id ? ' ◆' : ''}</span><div class="track"><i style="width:${Math.round((me.xp[x.id] / xpNeeded(season, x.id)) * 100)}%"></i></div><b>+${me.gains[x.id] || 0}</b></div>`).join('')}
    <p class="fine">${changed.length ? `Attributs en hausse depuis l’arrivée : ${changed.slice(0, 8).map((c) => `${esc(ATTR_LABELS[c.k] || c.k)} ${c.d > 0 ? '+' : ''}${c.d}`).join(', ')}.` : 'Aucun attribut n’a encore bougé : la progression prend du temps.'}</p></div>`;
}

// ================================================================ fin des huit semaines
function doneHtml() {
  const season = S(), me = season.me, p = P(), ac = academyById(season.academyId);
  const r = seasonReview(season);
  const s = me.stats;
  return `<div class="scene-head">${sceneSvg('stade', { colors: ac.colors, label: 'Bilan' })}<div class="scene-title"><span class="kicker">Huit semaines au ${esc(ac.name)}</span><h2>Premier bilan</h2></div></div>
    <div class="wrap season-wrap">
      <div class="card"><div class="me-id">${avatarSvg(p, { kit: ac.colors, size: 64, id: 'dav' })}<div><b>${esc(p.firstName)} ${esc(p.lastName)}</b><small>${esc(POSITIONS[p.position].label)}</small></div></div>
        <p>${esc(r.verdict)}</p>
        <div class="rv-grid">
          <div><small>Niveau</small><b>${me.startOvr} → ${me.ovr}</b></div>
          <div><small>Matchs (titulaire)</small><b>${s.apps} (${s.starts})</b></div>
          <div><small>Note moyenne</small><b>${f1(r.avg)}</b></div>
          <div><small>Confiance du coach</small><b>${r.trust}</b></div>
          <div><small>Classement de l’équipe</small><b>${r.rank}e</b></div>
          <div><small>${season.family === 'GK' ? 'Arrêts' : 'Buts / passes'}</small><b>${season.family === 'GK' ? s.saves : `${s.goals} / ${s.assists}`}</b></div>
        </div>
        <p class="fine">Aptitudes travaillées : ${r.gains.length ? r.gains.map(([id, v]) => `${esc(aptitudeSet(p.position).find((x) => x.id === id).label)} +${v}`).join(', ') : 'aucun cran franchi'}.</p></div>
      ${tableHtml()}
      <div class="card"><span class="kicker">La suite</span><p class="fine">La suite de la saison arrivera dans une prochaine version. Votre carrière est sauvegardée telle quelle.</p></div>
      <div class="btn-row"><button class="primary" id="dHome">Accueil</button></div>
    </div>`;
}
function bindDone() { $('#dHome').addEventListener('click', () => api.goHome()); }
