// Interface du prototype : avant-match, match en direct, décisions, rapport.
import { DT } from '../core/constants.js';
import { CLUBS, getClub, buildSquad } from '../data/teams.js';
import { coachBriefing, MENTALITIES } from '../tactics/instructions.js';
import { createSession, callForBall, HUMAN_CLUB, HUMAN_SLOT } from '../game/session.js';
import { PitchRenderer } from './renderer.js';
import { minute } from '../commentary/fr.js';
import { RHYTHMS, Pacer } from '../game/pacing.js';
import { ordersAt, executeBallOrder } from '../control/orders.js';
import { executeOption } from '../engine/ai/onball.js';
import { FAMILY } from '../control/situations.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt1 = (x) => (Math.round(x * 10) / 10).toFixed(1);

// ------------------------------------------------------------------ état
const settings = {
  opponent: 'sablecourt',
  halfLength: 900,
  level: 'key',
  timeLimit: 8,
  rhythm: 'tempsforts',
  hints: true,
  seed: randomSeed(),
};
let S = null;            // session en cours
let renderer = null;
let speed = 2;
let acc = 0;
let lastFrame = 0;
let decision = null;     // {sit, start, hover}
let uiTimer = 0;
let lastRating = 6;
let toastTimer = null;
let pacer = null;        // régulateur du mode Temps forts
let userPaused = false;  // pause demandée par le joueur (tous rythmes)
let menu = null;         // menu d'ordres tactiles ouvert {orders, pt}
let callTimer = null;
let setSpeedUI = () => {};

function randomSeed() { return Math.floor(Math.random() * 1e6); }

// ------------------------------------------------------------------ avant-match
function seg(el, value, onPick) {
  const btns = [...el.querySelectorAll('button')];
  const set = (v) => btns.forEach((b) => b.classList.toggle('on', b.dataset.v === String(v)));
  set(value);
  btns.forEach((b) => b.addEventListener('click', () => { set(b.dataset.v); onPick(b.dataset.v); }));
  return set;
}

function squadPlayer(clubId, slot) {
  return buildSquad(getClub(clubId)).find((p) => p.slotId === slot);
}

function rivalSlot(club) {
  const f = club.formation;
  return f === '4-4-2' ? 'RM' : 'RW';
}

function renderSetup() {
  const me = squadPlayer(HUMAN_CLUB, HUMAN_SLOT);
  const club = getClub(HUMAN_CLUB);
  const a = me.attrs;
  $('#meCard').innerHTML = `
    <div class="num" style="background:${club.colors.primary};color:${club.colors.text};border:3px solid ${club.colors.secondary}">${me.number}</div>
    <div>
      <h3>${esc(me.name)}</h3>
      <p>Latéral gauche · ${esc(club.name)} (${club.formation})</p>
      <div class="attrs">
        ${[['Vitesse', a.pace], ['Endurance', a.stamina], ['Tacle', a.tackling], ['Marquage', a.marking], ['Placement', a.positioning], ['Centres', a.crossing], ['Passes', a.passing]]
          .map(([k, v]) => `<span>${k} <b>${v}</b></span>`).join('')}
      </div>
    </div>`;
  const opps = CLUBS.filter((c) => c.id !== HUMAN_CLUB);
  const styleTxt = { wingplay: 'Jeu par les ailes', lowblock: 'Bloc bas, contres', balanced: 'Pressing, jeu équilibré' };
  $('#opponents').innerHTML = opps.map((c) => `
    <button class="opp ${c.id === settings.opponent ? 'on' : ''}" data-id="${c.id}" role="radio" aria-checked="${c.id === settings.opponent}">
      <span class="crest" style="background:${c.colors.primary};border-color:${c.colors.secondary}"></span>
      <span><b>${esc(c.name)}</b><small>${c.formation} · ${styleTxt[c.style] || ''}</small></span>
    </button>`).join('');
  $$('#opponents .opp').forEach((b) => b.addEventListener('click', () => { settings.opponent = b.dataset.id; renderSetup(); }));
  const opp = getClub(settings.opponent);
  const rival = squadPlayer(opp.id, rivalSlot(opp));
  const brief = coachBriefing(opp, rival?.name || 'leur ailier');
  $('#briefing').innerHTML = `
    <div class="sheet-kicker">Consignes du coach</div>
    <h4>${esc(brief.title)}</h4>
    <ul>${brief.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
    <div class="reco">
      <span class="pill acc">Posture : ${MENTALITIES[brief.mentality].label}</span>
      <span class="pill ${brief.tightMarking ? 'acc' : ''}">Marquage serré : ${brief.tightMarking ? 'oui' : 'non'}</span>
      ${rival ? `<span class="pill">Vis-à-vis : #${rival.number} ${esc(rival.name)} · vitesse ${rival.attrs.pace} · dribble ${rival.attrs.dribbling}</span>` : ''}
    </div>`;
}

function initSetup() {
  seg($('#segDuration'), settings.halfLength, (v) => { settings.halfLength = +v; });
  seg($('#segLevel'), settings.level, (v) => { settings.level = v; });
  seg($('#segTimer'), settings.timeLimit, (v) => { settings.timeLimit = +v; });
  const hints = { tempsforts: '90′ en 3 à 5 minutes : accéléré quand le jeu est loin de vous, ralenti dès que vous êtes concerné.',
    immersif: 'Vitesse lente à normale (½× à 4×) : tout le match est montré.', complet: 'Vitesse libre jusqu’à 16× : simulation complète, à votre rythme.' };
  seg($('#segRhythm'), settings.rhythm, (v) => { settings.rhythm = v; $('#rhythmHint').textContent = hints[v]; });
  seg($('#segHints'), settings.hints ? 1 : 0, (v) => { settings.hints = v === '1'; });
  const seedIn = $('#seed');
  seedIn.value = settings.seed;
  seedIn.addEventListener('change', () => { settings.seed = parseInt(seedIn.value, 10) || 1; });
  $('#seedRnd').addEventListener('click', () => { settings.seed = randomSeed(); seedIn.value = settings.seed; });
  $('#startBtn').addEventListener('click', () => { settings.seed = parseInt(seedIn.value, 10) || 1; startMatch(); });
  renderSetup();
}

// ------------------------------------------------------------------ match
function startMatch() {
  $('#setup').classList.remove('active');
  $('#match').classList.add('active');
  $('#feed').innerHTML = '';
  closeModal();
  hideSheet();
  S = createSession({
    opponent: settings.opponent, seed: settings.seed, halfLength: settings.halfLength,
    level: settings.level, timeLimit: settings.timeLimit, hints: settings.hints, onLine: addFeed,
  });
  setRhythm(settings.rhythm);
  setHints(settings.hints);
  closeMenu();
  userPaused = false;
  window.__session = S; // inspection / tests de fumée
  const { match, human } = S;
  const [H, A] = match.teams;
  $('#nameH').textContent = H.short; $('#nameA').textContent = A.short;
  kit($('#kitH'), H.colors); kit($('#kitA'), A.colors);
  renderer = new PitchRenderer($('#pitch'), { viewTeam: 0, highlightId: human.id });
  renderer.overlay = { showLines: true, arrows: [], rings: [] };
  setPostureUI(human.mentality);
  setTightUI(human.tightMarking);
  S.director.on('prompt', (sit) => showSheet(sit));
  S.director.on('outcome', ({ good, text }) => { if (good !== null) toast(text, good ? 'good' : 'bad'); });
  match.events.on('goal', (e) => toast(`BUT ! ${e.team.short}`, 'goal', 2600));
  match.events.on('halftime', () => setTimeout(showHalftime, 300));
  match.events.on('fulltime', () => setTimeout(showReport, 600));
  match.events.on('call_for_ball', (e) => { if (e.player === human) callStatus('pending', 'Appel en cours…'); });
  match.events.on('call_response', (e) => {
    if (e.player !== human) return;
    const who = e.carrier ? e.carrier.name.split(' ').slice(-1)[0] : 'Le porteur';
    if (e.status === 'accepted') callStatus('accepted', `Demande acceptée : ${who} vous la donne`);
    else if (e.status === 'refused') callStatus('refused', `Demande refusée — ${e.reason || who + ' garde le ballon'}`, 2600);
    else callStatus('expired', e.reason ? `Appel sans suite — ${e.reason}` : 'Appel sans suite', 2000);
  });
  match.events.on('call_result', (e) => {
    if (e.player !== human) return;
    const kind = e.result === 'received' ? 'received' : e.result === 'intercepted' ? 'intercepted' : 'lost';
    const label = { received: 'Ballon reçu', intercepted: 'Passe interceptée', lost: 'Ballon perdu' }[kind];
    callStatus(kind, e.text ? `${label} — ${e.text}` : label, 2400);
  });
  match.events.on('rating_note', (e) => { if (e.player === human) ratingNote(e); });
  renderPlan();
  acc = 0; lastRating = 6;
  lastFrame = performance.now();
  updateHud(true);
}

function kit(el, c) { el.style.background = c.primary; el.style.borderColor = c.secondary; }

function loop(now) {
  requestAnimationFrame(loop);
  if (!S) return;
  const realDt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  const m = S.match;
  if (settings.rhythm === 'tempsforts' && !m.finished && !userPaused) {
    if (!m.paused && !decision && !menu && m.phase !== 'halftime') speed = pacer.update(m, S.human, realDt);
    updatePace();
  }
  const running = !m.finished && !m.paused && m.phase !== 'halftime' && !decision && !menu && !userPaused && speed > 0;
  if (running) {
    acc += realDt * speed;
    let n = 0;
    while (acc >= DT && n < 400) {
      m.step(DT);
      acc -= DT; n++;
      if (m.paused || m.finished || m.phase === 'halftime') { acc = 0; break; }
    }
  }
  if (decision) tickDecision(now);
  $('#pausedBadge').classList.toggle('show', (userPaused || speed === 0) && !decision && !m.finished);
  $('#pausedBadge').textContent = menu ? 'ORDRE' : 'PAUSE';
  if (menu) $('#pausedBadge').classList.add('show');
  // Aperçu des intentions du joueur incarné.
  if (!decision && !menu) {
    const h = S.human;
    renderer.overlay.arrows = h.intent && h.intent.until > m.time && h.target && !h.sentOff
      ? [{ from: h.pos, to: h.target, color: 'rgba(124,240,197,0.55)', dash: true, width: 2 }] : [];
    renderer.overlay.rings = [];
  }
  renderer.draw(m, running ? Math.min(1, acc / DT) : 1);
  if (now - uiTimer > 250) { uiTimer = now; updateHud(); }
}

function updateHud(force = false) {
  const m = S.match;
  const sc = m.score;
  $('#scoreH').textContent = sc[0]; $('#scoreA').textContent = sc[1];
  $('#clock').textContent = m.phase === 'halftime' ? 'MT' : m.finished ? 'FIN' : minute(m.clock(), m.half);
  const r = S.evaluator.rating;
  $('#ratingVal').textContent = fmt1(r);
  const tr = $('#ratingTrend');
  if (Math.abs(r - lastRating) >= 0.1) { tr.textContent = r > lastRating ? '▲' : '▼'; tr.className = r > lastRating ? 'up' : 'down'; lastRating = r; }
  const canCall = m.possession === S.human.team.index && m.phase === 'play' && m.ball.owner !== S.human && !S.human.sentOff;
  $('#callBtn').disabled = !canCall;
  $('#callBtn').classList.toggle('pending', !!(m.callForBall && m.callForBall.player === S.human && m.callForBall.status === 'pending'));
  const tab = $('.tabs button.on')?.dataset.tab;
  if (tab === 'you' || force) renderYou();
  if (tab === 'stats' || force) renderStats();
}

// ------------------------------------------------------------------ panneaux
function addFeed(line) {
  const li = document.createElement('li');
  li.className = `${line.kind}${line.important ? ' important' : ''}`;
  li.innerHTML = `<span class="m">${esc(line.clock)}</span><span>${esc(line.text)}</span>`;
  const feed = $('#feed');
  feed.prepend(li);
  while (feed.children.length > 80) feed.lastChild.remove();
}

function renderYou() {
  const rep = S.evaluator.report();
  const h = S.human;
  const s = rep.subscores, st = rep.stats;
  const row = (k, v) => `<div class="sub-row"><span>${k}</span><div class="track"><i style="width:${v * 10}%"></i></div><b>${fmt1(v)}</b></div>`;
  const last = rep.highlights.slice(-6).reverse();
  $('#tab-you').innerHTML = `
    <div class="section-t">Note ${fmt1(rep.rating)} — détail</div>
    ${row('Consignes', s.consignes)}${row('Placement', s.placement)}${row('Défense', s.defense)}${row('Ballon', s.ballon)}
    <div class="section-t">Fraîcheur</div>
    <div class="stamina"><i style="width:${Math.round(h.stamina * 100)}%"></i></div>
    <div class="mini-stats">
      <div><b>${st.passesOk}/${st.passes}</b><small>Passes</small></div>
      <div><b>${st.tacklesWon}/${st.tackles}</b><small>Tacles</small></div>
      <div><b>${st.interceptions}</b><small>Interceptions</small></div>
      <div><b>${st.crossesOk}/${st.crosses}</b><small>Centres</small></div>
      <div><b>${st.dribbledPast}</b><small>Éliminé</small></div>
      <div><b>${(st.distance / 1000).toFixed(1)} km</b><small>Distance</small></div>
    </div>
    <div class="section-t">Respect des consignes</div>
    <div class="mini-stats">
      <div><b>${rep.compliance.posture}%</b><small>Posture</small></div>
      <div><b>${rep.compliance.tight ?? '—'}${rep.compliance.tight != null ? '%' : ''}</b><small>Marquage</small></div>
      <div><b>${rep.compliance.decisions ?? "—"}${rep.compliance.decisions != null ? "%" : ""}</b><small>Décisions</small></div>
    </div>
    <div class="section-t">Derniers faits</div>
    ${last.length ? last.map((x) => `<div class="hl"><span class="d ${x.delta >= 0 ? 'pos' : 'neg'}">${x.delta >= 0 ? '+' : ''}${fmt1(x.delta)}</span><span>${esc(minute(x.t))} ${esc(x.text)}</span></div>`).join('') : '<p class="fine">Rien de marquant pour l’instant.</p>'}`;
}

function teamStatsRows() {
  const m = S.match, [a, b] = m.stats.team;
  const pct = (ok, n) => (n ? Math.round((100 * ok) / n) : 0);
  return [
    ['Possession', `${m.stats.possessionPct(0)}%`, `${m.stats.possessionPct(1)}%`, m.stats.possessionPct(0), m.stats.possessionPct(1)],
    ['Tirs (cadrés)', `${a.shots} (${a.onTarget})`, `${b.shots} (${b.onTarget})`, a.shots, b.shots],
    ['xG', a.xg.toFixed(2), b.xg.toFixed(2), a.xg, b.xg],
    ['Passes réussies', `${pct(a.passesOk, a.passes)}%`, `${pct(b.passesOk, b.passes)}%`, a.passesOk, b.passesOk],
    ['Tacles gagnés', a.tacklesWon, b.tacklesWon, a.tacklesWon, b.tacklesWon],
    ['Interceptions', a.interceptions, b.interceptions, a.interceptions, b.interceptions],
    ['Corners', a.corners, b.corners, a.corners, b.corners],
    ['Hors-jeu', a.offsides, b.offsides, a.offsides, b.offsides],
    ['Fautes', a.fouls, b.fouls, a.fouls, b.fouls],
    ['Cartons', `${a.yellows}J ${a.reds}R`, `${b.yellows}J ${b.reds}R`, a.yellows + a.reds * 2, b.yellows + b.reds * 2],
  ];
}

function statsHtml() {
  const [H, A] = S.match.teams;
  return `<div class="kv"><span class="l">${esc(H.short)}</span><span class="k"></span><span class="r">${esc(A.short)}</span>
    ${teamStatsRows().map(([k, l, r, x, y]) => {
      const t = x + y || 1;
      return `<span class="l">${l}</span><span class="k">${k}</span><span class="r">${r}</span>
      <div class="bar2"><i style="width:${(100 * x) / t}%;background:${H.colors.primary}"></i><i style="width:${(100 * y) / t}%;background:${A.colors.primary}"></i></div>`;
    }).join('')}</div>`;
}

function renderStats() { $('#tab-stats').innerHTML = statsHtml(); }

function renderPlan() {
  const { coach, rival } = S;
  $('#tab-plan').innerHTML = `
    <div class="sheet-kicker">Consignes du coach</div>
    <h4 style="margin:4px 0 6px">${esc(coach.title)}</h4>
    <ul style="margin:0;padding-left:18px;color:#c9d3e3">${coach.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
    <div class="reco" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
      <span class="pill acc">Posture : ${MENTALITIES[coach.mentality].label}</span>
      <span class="pill ${coach.tightMarking ? 'acc' : ''}">Marquage serré : ${coach.tightMarking ? 'oui' : 'non'}</span>
    </div>
    ${rival ? `<div class="section-t">Votre vis-à-vis</div>
    <div class="card" style="padding:10px 12px">#${rival.number} <b>${esc(rival.name)}</b><br><small style="color:var(--muted)">Vitesse ${rival.attrs.pace} · Accélération ${rival.attrs.accel} · Dribble ${rival.attrs.dribbling} · Centres ${rival.attrs.crossing}</small></div>` : ''}
    <div class="section-t">Commandes</div>
    <p class="fine" style="text-align:left">Posture et marquage se règlent à tout moment. « Demander le ballon » lance un appel vers l’espace libre le plus proche : le porteur évalue la demande et peut la refuser si la passe est trop risquée. Touchez le terrain (ou un joueur) pour donner un ordre : passe, appel, placement, marquage. Les situations clés suspendent le match : choisissez, ou laissez votre instinct décider. Rythme « Temps forts » : le jeu accélère loin de vous et ralentit dès que vous êtes concerné. Raccourcis : Espace = pause, 1–5 = choix, +/− = vitesse, Échap = fermer.</p>`;
  $$('#segPosture button').forEach((b) => b.classList.toggle('reco', b.dataset.v === coach.mentality));
}

// ------------------------------------------------------------------ commandes
function setPostureUI(v) { $$('#segPosture button').forEach((b) => b.classList.toggle('on', b.dataset.v === v)); }
function setTightUI(on) { $('#tightBtn').setAttribute('aria-pressed', on ? 'true' : 'false'); }

function initControls() {
  window.__setSpeed = (v) => {
    // Tests de fumée : une vitesse fixe force le rythme manuel « complet ».
    if (settings.rhythm === 'tempsforts') setRhythm('complet', false);
    userPaused = v === 0; if (v > 0) speed = v; setSpeedUI(v);
  };
  $('#rhythmBtn').addEventListener('click', () => {
    const order = ['tempsforts', 'immersif', 'complet'];
    setRhythm(order[(order.indexOf(settings.rhythm) + 1) % order.length]);
    toast(`Rythme : ${RHYTHMS[settings.rhythm].label}`);
  });
  $('#hintsBtn').addEventListener('click', () => { setHints(!settings.hints); toast(settings.hints ? 'Aides à la décision affichées' : 'Aides à la décision masquées'); });
  const pitch = $('#pitch');
  pitch.addEventListener('click', (e) => onPitchTap(e));
  document.addEventListener('pointerdown', (e) => { if (menu && !e.target.closest('#orderMenu') && e.target !== pitch) closeMenu(); });
  $$('#segPosture button').forEach((b) => b.addEventListener('click', () => {
    if (!S) return;
    S.human.mentality = b.dataset.v;
    setPostureUI(b.dataset.v);
    S.match.events.emit({ type: 'posture', t: S.match.clock(), player: S.human, mentality: b.dataset.v });
    toast(`Posture : ${MENTALITIES[b.dataset.v].label}`);
  }));
  $('#tightBtn').addEventListener('click', () => {
    if (!S) return;
    S.human.tightMarking = !S.human.tightMarking;
    setTightUI(S.human.tightMarking);
    toast(S.human.tightMarking ? 'Marquage serré activé' : 'Marquage de zone');
  });
  $('#callBtn').addEventListener('click', () => { if (S && callForBall(S)) toast('Vous demandez le ballon !'); });
  $$('.tabs button').forEach((b) => b.addEventListener('click', () => {
    $$('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
    $$('.tab').forEach((t) => t.classList.toggle('on', t.id === `tab-${b.dataset.tab}`));
    if (S) updateHud(true);
  }));
  window.addEventListener('keydown', (e) => {
    if (!S || e.target.tagName === 'INPUT') return;
    if (e.key === 'Escape' && menu) { closeMenu(); return; }
    if (decision && /^[1-5]$/.test(e.key)) { const o = decision.sit.options[+e.key - 1]; if (o) choose(o.id); return; }
    if (e.key === ' ') { e.preventDefault(); userPaused = !userPaused; setSpeedUI(userPaused ? 0 : speed); }
    const steps = RHYTHMS[settings.rhythm].speeds.filter((x) => x > 0);
    if (steps.length && (e.key === '+' || e.key === '=' || e.key === '-')) {
      let i = 0;
      steps.forEach((x, k) => { if (Math.abs(x - speed) < Math.abs(steps[i] - speed)) i = k; });
      i = e.key === '-' ? Math.max(0, i - 1) : Math.min(steps.length - 1, i + 1);
      speed = steps[i]; userPaused = false; setSpeedUI(speed);
    }
  });
  window.addEventListener('resize', () => renderer && renderer.resize());
}

// ------------------------------------------------------------------ rythme / aides
const SPEED_LABEL = { 0: '❚❚', 0.5: '½×', 1: '1×', 2: '2×', 4: '4×', 8: '8×', 16: '16×' };

/** Change de rythme (avant ou pendant le match) et reconstruit le sélecteur de vitesse. */
function setRhythm(r, announce = true) {
  settings.rhythm = r;
  const R = RHYTHMS[r];
  $('#rhythmBtn').textContent = R.label;
  const el = $('#segSpeed');
  if (R.auto) {
    pacer = new Pacer();
    el.innerHTML = `<button data-v="0" aria-label="Pause">❚❚</button><button data-v="auto" class="auto">Auto</button>`;
  } else {
    if (!R.speeds.includes(speed) || speed === 0) speed = R.default;
    const list = R.speeds.slice();
    if (!list.includes(R.default)) list.splice(list.findIndex((x) => x > R.default), 0, R.default);
    el.innerHTML = list.map((v) => `<button data-v="${v}"${v === 0 ? ' aria-label="Pause"' : ''}>${SPEED_LABEL[v] || `${String(v).replace('.', ',')}×`}</button>`).join('');
  }
  const btns = [...el.querySelectorAll('button')];
  setSpeedUI = (v) => btns.forEach((b) => b.classList.toggle('on', v === 0 || userPaused ? b.dataset.v === '0' : R.auto ? b.dataset.v === 'auto' : b.dataset.v === String(v)));
  btns.forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.v === '0') userPaused = true;
    else { userPaused = false; if (b.dataset.v !== 'auto') speed = +b.dataset.v; }
    setSpeedUI(userPaused ? 0 : speed);
  }));
  setSpeedUI(userPaused ? 0 : speed);
  $('#paceBadge').classList.toggle('show', !!R.auto);
  if (!announce) return;
}

function updatePace() {
  const b = $('#paceBadge');
  if (!pacer) return;
  const sp = speed >= 10 ? Math.round(speed) : String(Math.round(speed * 10) / 10).replace('.', ',');
  const slow = pacer.level !== 'calm';
  b.textContent = slow ? `▶ ×${sp}${pacer.reason ? ` — ${pacer.reason}` : ''}` : `⏩ ×${sp}`;
  b.classList.toggle('slow', slow);
}

function setHints(on) {
  settings.hints = on;
  document.body.classList.toggle('nohints', !on);
  $('#hintsBtn').setAttribute('aria-pressed', on ? 'true' : 'false');
  if (S) S.director.hints = on;
  $('#sheetFoot').textContent = on ? 'Sans choix, vous agirez à l’instinct (option ★). Touches 1–5.' : 'Sans choix, vous agirez à l’instinct. Touches 1–5.';
}

function callStatus(kind, text, ms = 0) {
  const el = $('#callStatus');
  el.textContent = text;
  el.className = `call-status show ${kind}`;
  clearTimeout(callTimer);
  callTimer = setTimeout(() => { el.className = 'call-status'; }, ms || 3400);
}

function ratingNote(e) {
  if (Math.abs(e.delta) < 0.05) return;
  const box = $('#notes');
  const sp = document.createElement('span');
  sp.className = e.delta >= 0 ? 'pos' : 'neg';
  sp.textContent = `${e.delta >= 0 ? '+' : '−'}${Math.abs(e.delta).toFixed(2).replace('.', ',')} · ${e.text}`;
  box.prepend(sp);
  while (box.children.length > 3) box.lastChild.remove();
  setTimeout(() => sp.remove(), 3300);
}

// ------------------------------------------------------------------ ordres tactiles
function onPitchTap(ev) {
  if (!S || !renderer) return;
  const m = S.match;
  if (menu) { closeMenu(); return; }
  const onBallDecision = decision && decision.sit.type === 'ON_BALL';
  if (decision && !onBallDecision) return; // les autres décisions se prennent dans la feuille
  if (m.finished || m.phase !== 'play') return;
  const rect = $('#pitch').getBoundingClientRect();
  const sx = ev.clientX - rect.left, sy = ev.clientY - rect.top;
  const pt = renderer.unproject(m, sx, sy);
  let orders = ordersAt(m, S.human, pt);
  if (onBallDecision) orders = orders.filter((o) => o.option); // pendant un choix : passes uniquement
  if (!orders.length) return;
  menu = { orders, pt };
  const wrap = $('#pitchWrap').getBoundingClientRect();
  const el = $('#orderMenu');
  el.innerHTML = `<div class="om-t">Ordre</div>` + orders.map((o, i) => `
    <button data-i="${i}" ${o.disabled ? 'disabled' : ''}><b>${esc(o.label)}</b><small>${esc(o.desc || '')}</small></button>`).join('');
  el.classList.add('show');
  const w = el.offsetWidth, h = el.offsetHeight;
  let x = ev.clientX - wrap.left + 10, y = ev.clientY - wrap.top + 10;
  if (x + w > wrap.width - 6) x = Math.max(6, ev.clientX - wrap.left - w - 10);
  if (y + h > wrap.height - 6) y = Math.max(6, wrap.height - h - 6);
  el.style.left = `${x}px`; el.style.top = `${y}px`;
  el.querySelectorAll('button[data-i]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); runOrder(orders[+b.dataset.i]); }));
  renderer.overlay.rings = [{ at: pt, color: '#ffe27a', radius: 1.6 }];
  renderer.overlay.arrows = [{ from: S.human.pos, to: pt, color: 'rgba(255,226,122,0.6)', dash: true, width: 2 }];
}

function runOrder(o) {
  if (!o || o.disabled) return;
  const m = S.match, h = S.human;
  closeMenu();
  if (o.option) {
    if (decision && decision.sit.type === 'ON_BALL') {
      decision = null; hideSheet();
      S.director.resolveCustom(o.option);
    } else executeBallOrder(m, h, o.option, executeOption);
    toast(o.label);
  } else if (o.run) { o.run(); toast(o.label); }
}

function closeMenu() {
  if (!menu) { $('#orderMenu').classList.remove('show'); return; }
  menu = null;
  $('#orderMenu').classList.remove('show');
  if (renderer && !decision) { renderer.overlay.arrows = []; renderer.overlay.rings = []; }
  else if (decision) previewDecision();
}

// ------------------------------------------------------------------ décisions
const KICKER = { DUEL_1V1: 'Duel', TWO_V_ONE: '2 contre 1', PRESS_TRIGGER: 'Pressing', LAST_DEFENDER: 'Dernier défenseur', OVERLAP: 'Débordement', BOX_RUN: 'Appel dans la surface', COUNTER: 'Contre-attaque', TRANSITION: 'Transition', DEPTH: 'Profondeur', FAR_SIDE_CROSS: 'Centre adverse', ON_BALL: 'Ballon' };
const COLORS = ['#ffe27a', '#7cf0c5', '#ff9b6b', '#9bb8ff', '#f0a6ff'];

function showSheet(sit) {
  decision = { sit, start: performance.now() };
  closeMenu();
  $('#sheetKicker').textContent = `${FAMILY[sit.type] && FAMILY[sit.type] !== KICKER[sit.type] ? FAMILY[sit.type] + ' · ' : ''}${KICKER[sit.type] || 'Situation'} · ${minute(sit.clock, S.match.half)}`;
  $('#sheetTitle').textContent = sit.title;
  $('#sheetText').innerHTML = esc(sit.text) + (sit.note ? `<span class="sheet-note" style="display:block">${esc(sit.note)}</span>` : '')
    + (sit.type === 'ON_BALL' ? '<span class="sheet-note" style="display:block;color:var(--muted)!important">Ou touchez un coéquipier / une zone pour une autre passe.</span>' : '');
  const riskTag = (r) => (r == null ? '' : r <= 0.25 ? '<span class="tag risk-lo">Sûr</span>' : r < 0.5 ? '<span class="tag risk-mid">Risque modéré</span>' : '<span class="tag risk-hi">Risqué</span>');
  $('#sheetOptions').innerHTML = sit.options.map((o, i) => `
    <button class="opt" data-id="${o.id}">
      <span class="n" style="color:${COLORS[i % COLORS.length]}">${i + 1}</span>
      <span><b>${esc(o.label)}${o.id === sit.defaultId ? ' <span class="tag inst">★ instinct</span>' : ''}</b><small>${esc(o.desc || '')}</small></span>
      <span class="tags">${riskTag(o.risk)}${o.coach > 0 ? '<span class="tag coach">Consigne ✓</span>' : o.coach < 0 ? '<span class="tag coach neg">Hors consigne</span>' : ''}</span>
    </button>`).join('');
  $$('#sheetOptions .opt').forEach((b) => {
    b.addEventListener('click', () => choose(b.dataset.id));
    b.addEventListener('mouseenter', () => { decision && (decision.hover = b.dataset.id); previewDecision(); });
    b.addEventListener('focus', () => { decision && (decision.hover = b.dataset.id); previewDecision(); });
  });
  $('#sheet').classList.add('show');
  previewDecision();
}

function previewDecision() {
  if (!decision) return;
  const arrows = [], rings = [];
  decision.sit.options.forEach((o, i) => {
    if (!o.preview) return;
    const col = COLORS[i % COLORS.length];
    const dim = decision.hover && decision.hover !== o.id;
    for (const a of o.preview.arrows || []) arrows.push({ ...a, color: dim ? 'rgba(255,255,255,0.25)' : col, label: String(i + 1), width: dim ? 1.5 : 3 });
    for (const r of o.preview.rings || []) rings.push({ ...r, color: dim ? 'rgba(255,255,255,0.25)' : col });
  });
  if (decision.sit.focus) rings.push({ at: { ...decision.sit.focus.pos }, color: '#ff6b6b', radius: 2.2 });
  renderer.overlay.arrows = arrows;
  renderer.overlay.rings = rings;
}

function tickDecision(now) {
  const lim = decision.sit.timeLimit;
  if (!lim) { $('#timerBar').style.transform = 'scaleX(1)'; return; }
  if (userPaused || menu) { decision.start += now - (decision.lastNow || now); }
  decision.lastNow = now;
  const k = 1 - (now - decision.start) / (lim * 1000);
  $('#timerBar').style.transform = `scaleX(${Math.max(0, k)})`;
  if (k <= 0) choose(decision.sit.defaultId, true);
}

function choose(id, auto = false) {
  if (!decision) return;
  decision = null;
  hideSheet();
  S.director.resolve(id, { auto });
  renderer.overlay.arrows = []; renderer.overlay.rings = [];
  if (auto) toast('Vous agissez à l’instinct');
}

function hideSheet() { $('#sheet').classList.remove('show'); }

// ------------------------------------------------------------------ toasts / modales
function toast(text, kind = '', ms = 1800) {
  const t = $('#toast');
  t.textContent = text;
  t.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, ms);
}

function openModal(html) { $('#modalCard').innerHTML = html; $('#modal').classList.add('show'); }
function closeModal() { $('#modal').classList.remove('show'); }

function coachTalk(rep) {
  const c = rep.compliance;
  const st = S.match.stats.player.get(S.rival?.id || '') || null;
  if (c.posture < 60) return `« Je t’ai demandé d’être ${MENTALITIES[S.coach.mentality].label.toLowerCase()}. Respecte le plan. »`;
  if (c.tight != null && c.tight < 45) return '« Tu le laisses trop respirer. Colle-le ! »';
  if (st && st.shots + st.keyPasses >= 3) return `« ${S.rival.name} fait trop de dégâts dans ton couloir. Ferme ! »`;
  if (rep.subscores.placement < 5.5) return '« Ton placement n’est pas bon : reste aligné avec la ligne. »';
  if (rep.rating >= 7) return '« Très bien. Continue exactement comme ça. »';
  return '« Correct. Reste concentré, sois juste dans tes choix. »';
}

function showHalftime() {
  if (!S || S.match.phase !== 'halftime') return;
  const m = S.match, rep = S.evaluator.report();
  openModal(`
    <div class="sheet-kicker">Mi-temps</div>
    <div class="final-score">${esc(m.teams[0].short)} ${m.score[0]} – ${m.score[1]} ${esc(m.teams[1].short)}</div>
    <div class="big-rating"><div class="val">${fmt1(rep.rating)}</div><div><b>Votre première période</b><div class="verdict">Consignes ${fmt1(rep.subscores.consignes)} · Placement ${fmt1(rep.subscores.placement)} · Défense ${fmt1(rep.subscores.defense)} · Ballon ${fmt1(rep.subscores.ballon)}</div></div></div>
    <div class="coach-say"><b>Le coach :</b> ${esc(coachTalk(rep))}</div>
    ${statsHtml()}
    <div class="btn-row"><button class="primary" id="resumeBtn">Seconde période</button></div>`);
  $('#resumeBtn').addEventListener('click', () => { closeModal(); S.match.startSecondHalf(); });
}

function verdictOf(r) {
  if (r >= 8.5) return 'Match de très haut niveau.';
  if (r >= 7.5) return 'Très bon match.';
  if (r >= 6.5) return 'Bon match, sérieux.';
  if (r >= 5.5) return 'Match moyen, des choses à corriger.';
  if (r >= 4.5) return 'Match difficile.';
  return 'Soirée à oublier.';
}

function sparkline(tl) {
  if (tl.length < 2) return '';
  const w = 600, h = 60, t0 = tl[0].t, t1 = tl[tl.length - 1].t || 1;
  const X = (t) => ((t - t0) / Math.max(1, t1 - t0)) * w, Y = (r) => h - ((r - 3) / 7) * h;
  const d = tl.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.r).toFixed(1)}`).join('');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><line x1="0" x2="${w}" y1="${Y(6)}" y2="${Y(6)}" stroke="rgba(255,255,255,0.15)" stroke-dasharray="4 4"/><path d="${d}" fill="none" stroke="#7cf0c5" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`;
}

function showReport() {
  if (!S) return;
  const m = S.match, rep = S.evaluator.report();
  const s = rep.subscores, st = rep.stats;
  const row = (k, v) => `<div class="sub-row"><span>${k}</span><div class="track"><i style="width:${v * 10}%"></i></div><b>${fmt1(v)}</b></div>`;
  const hist = S.director.history.slice(-14).reverse();
  openModal(`
    <div class="sheet-kicker">${m.events.log.some((e) => e.type === 'fulltime' && e.abandoned) ? 'Match arrêté' : 'Coup de sifflet final'}</div>
    <div class="final-score">${esc(m.teams[0].short)} ${m.score[0]} – ${m.score[1]} ${esc(m.teams[1].short)}</div>
    <div class="big-rating"><div class="val">${fmt1(rep.rating)}</div><div><b>${esc(S.human.name)}</b> · latéral gauche<div class="verdict">${verdictOf(rep.rating)}</div></div></div>
    ${sparkline(rep.timeline)}
    <div class="section-t">Composantes</div>
    ${row('Consignes', s.consignes)}${row('Placement', s.placement)}${row('Défense', s.defense)}${row('Ballon', s.ballon)}
    <div class="mini-stats">
      <div><b>${rep.compliance.posture}%</b><small>Posture respectée</small></div>
      <div><b>${rep.compliance.tight ?? '—'}${rep.compliance.tight != null ? '%' : ''}</b><small>Marquage serré</small></div>
      <div><b>${rep.compliance.decisions ?? "—"}${rep.compliance.decisions != null ? "%" : ""}</b><small>Choix conformes</small></div>
      <div><b>${st.passesOk}/${st.passes}</b><small>Passes</small></div>
      <div><b>${st.tacklesWon}/${st.tackles}</b><small>Tacles</small></div>
      <div><b>${st.interceptions}</b><small>Interceptions</small></div>
      <div><b>${st.crossesOk}/${st.crosses}</b><small>Centres</small></div>
      <div><b>${st.dribbledPast}</b><small>Fois éliminé</small></div>
      <div><b>${(st.distance / 1000).toFixed(1)} km</b><small>Distance</small></div>
    </div>
    <div class="section-t">Faits marquants</div>
    ${rep.highlights.filter((x) => Math.abs(x.delta) >= 0.25).slice(-10).map((x) => `<div class="hl"><span class="d ${x.delta >= 0 ? 'pos' : 'neg'}">${x.delta >= 0 ? '+' : ''}${fmt1(x.delta)}</span><span>${esc(minute(x.t))} ${esc(x.text)}</span></div>`).join('') || '<p class="fine">Aucun fait marquant.</p>'}
    ${hist.length ? `<div class="section-t">Vos décisions</div><div class="sit-list">${hist.map((h) => `<div><span>${esc(minute(h.t))} ${esc(h.label)}${h.auto ? ' (instinct)' : ''}</span><span class="${h.outcome?.good === true ? 'ok' : h.outcome?.good === false ? 'ko' : ''}">${esc(h.outcome?.text || '…')}</span></div>`).join('')}</div>` : ''}
    <div class="section-t">Statistiques du match</div>
    ${statsHtml()}
    <div class="btn-row">
      <button class="ghost" id="againBtn">Rejouer (même graine)</button>
      <button class="primary" id="newBtn">Nouveau match</button>
    </div>`);
  $('#againBtn').addEventListener('click', () => { closeModal(); startMatch(); });
  $('#newBtn').addEventListener('click', () => {
    closeModal();
    S = null;
    settings.seed = randomSeed();
    $('#seed').value = settings.seed;
    $('#match').classList.remove('active');
    $('#setup').classList.add('active');
  });
}

// ------------------------------------------------------------------ démarrage
initSetup();
initControls();
requestAnimationFrame(loop);
window.__startMatch = (o = {}) => { Object.assign(settings, o); startMatch(); };
