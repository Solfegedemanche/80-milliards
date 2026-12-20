// Écran d'exercice (V1.1, refondu en V1.2) : détection et entraînements.
//
// V1.2 : cadre du terrain fixe pendant tout l'exercice (le panneau ne le
// redimensionne plus : aucune déformation), orientation verrouillée à
// l'ouverture, partenaires / adversaires / joueur / ballon distingués,
// étiquettes sans chevauchement, lignes de passe, options lettrées et
// colorées (toucher = aperçu, « Valider » = choix), « Revoir » toujours
// disponible au moment du choix, explication visuelle après le choix.
//
// Lisibilité : zoom sur la zone utile, sens du jeu, ballon souligné et sa
// trajectoire, joueurs concernés nommés, zones des options numérotées,
// « Revoir » (images enregistrées, simulation intacte), explication de la note
// et chronologie des conséquences. Les temps morts sont accélérés (affichage
// seulement : la simulation avance au même pas fixe).
import { DT } from '../core/constants.js';
import { PitchRenderer } from './renderer.js';
import { DrillRun, TEMPLATES } from '../career/drills.js';
import { listOptions } from '../engine/ai/onball.js';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
const short = (p) => (p?.name ? p.name.split(' ').slice(-1)[0] : '?');
export const COLORS = ['#ffd23f', '#3ec7ff', '#ff6fb1', '#b48cff', '#7cf0c5'];
export const LETTERS = ['A', 'B', 'C', 'D', 'E'];

/** Barème expliqué par type de juge. */
const SCALE = {
  def: 'Ballon récupéré ou adversaire contenu : bonne note. Centre ou tir adverse : note basse. But encaissé : 0.',
  gk: 'Ballon capté : 100. Repoussé ou dévié : bonne note. Tir adverse cadré : moyen. But encaissé : 0.',
  att: 'But : 100. Tir cadré ou occasion créée : bonne note. Ballon conservé : neutre (≈ 40). Perte de balle : note basse.',
  poss: 'Passe réussie qui fait progresser : bonne note. Ballon conservé sous pression : correct. Interception : note basse.',
  press: 'Récupération rapide : 100. Relance adverse gênée : bonne note. Relance propre de l’adversaire : moyen.',
  move: 'On mesure l’espace que votre déplacement a offert : passe reçue, solution proposée, danger créé.',
};
const band = (s) => (s >= 0.8 ? 'Issue idéale' : s >= 0.6 ? 'Bonne issue' : s >= 0.4 ? 'Issue neutre' : s >= 0.2 ? 'Issue défavorable' : 'Issue coûteuse');

let D = null;

/** Le joueur incarné reçoit-il l'attaque vers le haut (portrait) ou vers la droite ? */
function dirText(r) { return r.portrait ? '↑ Votre attaque' : 'Votre attaque →'; }

/**
 * Ouvre un exercice.
 * o.templateId, o.profile, o.seed, o.kind ('tech' | 'tactic'), o.kicker, o.attrsOverride
 * o.evaluate(run, choiceId) → Promise<{ score, cf?, choice?, bestLabel? }>
 * o.onContinue(), o.onQuit()
 */
export function openDrill(o) {
  stopDrill();
  const tpl = TEMPLATES[o.templateId];
  const variant = o.variant || 0;
  const probe = new DrillRun({ templateId: o.templateId, profile: o.profile, seed: o.seed, variant });
  while (probe.state === 'build') probe.step();
  const tDec = probe.state === 'decision' ? probe.match.time : null;
  const actorIds = new Set((probe.pending?.actors || []).map((q) => (typeof q === 'object' ? q.id : q)));
  const run = new DrillRun({ templateId: o.templateId, profile: o.profile, seed: o.seed, variant });
  const root = $('#drill');
  root.innerHTML = `
    <header class="drill-top"><button class="icon-btn" id="dQuit" aria-label="Quitter">‹</button>
      <div class="dt-t"><span class="kicker">${esc(o.kicker || '')}</span><b>${esc(tpl.title)}</b></div>
      <span class="drill-dir" id="dDir"></span></header>
    <div class="drill-pitch" id="dPitch"><canvas id="drillCanvas" aria-label="Terrain"></canvas>
      <div class="drill-badge" id="dBadge"></div>
      <div class="drill-legend"><span><i class="lg-me"></i>Vous</span><span><i class="lg-mate"></i>Partenaires</span><span><i class="lg-opp"></i>Adversaires</span><span><i class="lg-ball"></i>Ballon</span><span><i class="lg-lane"></i>Lignes de passe</span></div>
      <div class="drill-tools"><button class="chipbtn" id="dReplay" disabled>⟲ Revoir</button><button class="chipbtn" id="dSkip">⏩ Accélérer</button></div></div>
    <div class="drill-panel" id="dPanel"><p class="brief">${esc(tpl.brief)}</p><p class="fine">Le jeu ralentit avant votre décision.</p></div>`;
  // L'écran doit être visible avant de dimensionner le canevas.
  $$('.screen').forEach((sc) => sc.classList.toggle('active', sc.id === 'drill'));
  document.body.dataset.screen = 'drill';
  const renderer = new PitchRenderer($('#drillCanvas'), { viewTeam: 0, highlightId: run.human.id });
  // Orientation fixée pour tout l'exercice : celle du cadre à l'ouverture.
  const box = $('#dPitch').getBoundingClientRect();
  renderer.lockPortrait = box.height > box.width * 1.05;
  renderer.teamMarks = true;
  renderer.overlay = { showLines: o.kind === 'tactic', arrows: [], rings: [], zones: [], paths: [], tags: [], lanes: [], markers: [] };
  // Cadrage : zone des acteurs, plus le point de décision connu par la sonde.
  const dir = run.match.teams[0].dir;
  const U = (x) => (dir > 0 ? x : 105 - x), V = (y) => (dir > 0 ? y : 68 - y);
  const pts = run.match.teams.flatMap((t) => t.players.filter((q) => !q.sentOff).map((q) => ({ u: U(q.pos.x), v: V(q.pos.y) })));
  // Positions au moment de la décision (sonde) : la zone utile inclut la suite de l'action.
  probe.match.teams.forEach((t) => t.players.forEach((q) => { if (!q.sentOff) pts.push({ u: U(q.pos.x), v: V(q.pos.y) }); }));
  pts.push({ u: U(probe.match.ball.x), v: V(probe.match.ball.y) });
  const us = pts.map((q) => q.u), vs = pts.map((q) => q.v);
  let u0 = Math.min(...us) - 6, u1 = Math.max(...us) + 6, v0 = Math.min(...vs) - 6, v1 = Math.max(...vs) + 6;
  if (u1 - u0 < 30) { const c = (u0 + u1) / 2; u0 = c - 15; u1 = c + 15; }
  if (v1 - v0 < 30) { const c = (v0 + v1) / 2; v0 = c - 15; v1 = c + 15; }
  renderer.setWindow(u0, u1, v0, v1);
  const players = run.match.teams.flatMap((t) => t.players);
  D = { o, run, renderer, players, actorIds, acc: 0, last: performance.now(), tDec, frames: [], replay: null, skip: false, shown: false, resultShown: false, clockAtDec: null, preview: null };
  record();
  $('#dQuit').addEventListener('click', () => { const q = o.onQuit; stopDrill(); q && q(); });
  $('#dReplay').addEventListener('click', toggleReplay);
  $('#dSkip').addEventListener('click', () => { if (D) D.skip = true; });
  window.addEventListener('resize', onResize);
  window.addEventListener('keydown', onKey);
  // Le cadre du terrain peut changer (barre d'adresse, rotation) : le canevas suit, sans déformation.
  if (typeof ResizeObserver !== 'undefined') { D.ro = new ResizeObserver(() => onResize()); D.ro.observe($('#dPitch')); }
  D.raf = requestAnimationFrame(loop);
  window.__drill = D;
}

function onResize() { if (D) D.renderer.resize(); }
export function stopDrill() {
  if (D) { cancelAnimationFrame(D.raf); D.ro?.disconnect(); }
  window.removeEventListener('resize', onResize);
  window.removeEventListener('keydown', onKey);
  D = null;
}

function onKey(e) {
  if (!D || D.run.state !== 'decision') return;
  const sit = D.run.pending;
  const k = e.key.toUpperCase();
  const i = /^[1-5]$/.test(k) ? +k - 1 : LETTERS.indexOf(k);
  if (i >= 0 && sit.options[i]) { previewOption(sit.options[i].id); e.preventDefault(); }
  else if ((e.key === 'Enter' || e.key === ' ') && D.preview) { choose(D.preview); e.preventDefault(); }
  else if (k === 'R') toggleReplay();
}

// ------------------------------------------------------------ enregistrement et revoir
function record() {
  const m = D.run.match, b = m.ball;
  const P = new Float32Array(D.players.length * 3);
  D.players.forEach((q, i) => { P[i * 3] = q.pos.x; P[i * 3 + 1] = q.pos.y; P[i * 3 + 2] = q.facing; });
  D.frames.push({ t: m.time, P, ball: [b.x, b.y, b.z || 0], lineU: m.teams.map((t) => t.tac.lineU), state: D.run.state });
}

function frameView(i, k = 0) {
  if (!D.view) {
    const views = D.players.map((q) => Object.create(q));
    D.view = {
      teams: D.run.match.teams.map((t) => ({ dir: t.dir, tac: { lineU: 0 }, players: views.filter((v) => v.team === t), colors: t.colors })),
      ball: { x: 0, y: 0, z: 0, prev: { x: 0, y: 0, z: 0 } }, views,
    };
  }
  const V = D.view, a = D.frames[i], b = D.frames[Math.min(i + 1, D.frames.length - 1)];
  a.lineU.forEach((l, j) => { V.teams[j].tac.lineU = l; });
  V.views.forEach((v, j) => { v.prev = { x: a.P[j * 3], y: a.P[j * 3 + 1] }; v.pos = { x: b.P[j * 3], y: b.P[j * 3 + 1] }; v.facing = a.P[j * 3 + 2]; });
  V.ball.prev = { x: a.ball[0], y: a.ball[1], z: a.ball[2] };
  V.ball.x = b.ball[0]; V.ball.y = b.ball[1]; V.ball.z = b.ball[2];
  V.alpha = k;
  return V;
}

function toggleReplay() {
  if (!D || D.frames.length < 6) return;
  if (D.replay) { D.replay = null; $('#dReplay').textContent = '⟲ Revoir'; return; }
  // Avant la décision : les 5 dernières secondes ; après : toute l'action autour de la décision.
  const n = D.frames.length;
  const decI = D.frames.findIndex((f) => f.state === 'after');
  const from = D.run.state === 'decision' ? Math.max(0, n - Math.round(5 / DT)) : Math.max(0, (decI < 0 ? n : decI) - Math.round(4 / DT));
  D.replay = { pos: from, end: n - 1, speed: D.run.state === 'decision' ? 0.5 : 0.75 };
  $('#dReplay').textContent = '■ Arrêter';
}

// ------------------------------------------------------------ boucle
function loop(now) {
  if (!D) return;
  D.raf = requestAnimationFrame(loop);
  const { run } = D;
  const realDt = Math.min(0.1, (now - D.last) / 1000);
  D.last = now;
  let view, alpha = 1, badge = '';
  if (D.replay) {
    D.replay.pos += (realDt * D.replay.speed) / DT;
    if (D.replay.pos >= D.replay.end) { D.replay = null; $('#dReplay').textContent = '⟲ Revoir'; }
    else {
      const i = Math.floor(D.replay.pos);
      view = frameView(i, D.replay.pos - i);
      alpha = view.alpha;
      badge = `REVOIR ×${String(D.replay.speed).replace('.', ',')}`;
    }
  }
  if (!view) {
    let speed = 1;
    if (run.state === 'build' && D.tDec != null) {
      // Temps mort accéléré, puis ralentissement progressif jusqu'à la décision.
      const left = D.tDec - run.match.time;
      speed = left > 3 ? 1.8 : left > 1.8 ? 1 : 0.3 + 0.7 * Math.max(0, left / 1.8);
    } else if (run.state === 'after') speed = run.match.time - run.decisionAt < 2.5 ? 0.6 : 1.7;
    if (D.skip && (run.state === 'build' || run.state === 'after')) speed = 6;
    if (run.state === 'build' || run.state === 'after') {
      D.acc += realDt * speed;
      let n = 0;
      while (D.acc >= DT && n++ < 40) {
        run.step(); record();
        D.acc -= DT;
        if (run.state === 'decision' || run.state === 'done') { D.acc = 0; D.skip = false; break; }
      }
    }
    badge = run.state === 'decision' ? 'À VOUS' : speed > 1.2 ? `ACCÉLÉRÉ ×${String(speed).replace('.', ',')}` : speed < 0.95 ? `RALENTI ×${String(Math.round(speed * 10) / 10).replace('.', ',')}` : '';
    view = run.match;
    alpha = run.state === 'build' || run.state === 'after' ? Math.min(1, D.acc / DT) : 1;
    if (run.state === 'decision' && !D.shown) { D.shown = true; showOptions(); }
    if (run.state === 'done' && !D.resultShown) { D.resultShown = true; showResult(); }
  }
  $('#dBadge').textContent = badge;
  $('#dDir').textContent = dirText(D.renderer);
  // « Revoir » : toujours possible au moment du choix et après le verdict.
  $('#dReplay').disabled = D.frames.length < 6 || run.state === 'build' || run.state === 'after';
  $('#dSkip').style.visibility = !D.replay && (run.state === 'build' || run.state === 'after') ? 'visible' : 'hidden';
  overlays(view, alpha);
  D.renderer.draw(view, alpha);
}

/** Surcouches : ballon, trajectoire, joueurs nommés, zones des options. */
function overlays(view, alpha) {
  const ov = D.renderer.overlay, run = D.run, m = run.match;
  const b = view.ball;
  const bx = b.prev.x + (b.x - b.prev.x) * alpha, by = b.prev.y + (b.y - b.prev.y) * alpha;
  const pulse = 1.4 + 0.4 * Math.sin(performance.now() / 180);
  ov.rings = [{ at: { x: bx, y: by }, color: '#ffe27a', radius: pulse }];
  // Trajectoire : traînée récente du ballon + trajectoire prévue s'il est en l'air.
  const paths = [];
  const endI = D.replay ? Math.floor(D.replay.pos) : D.frames.length - 1;
  const trail = [];
  for (let i = Math.max(0, endI - 30); i <= endI; i += 2) trail.push({ x: D.frames[i].ball[0], y: D.frames[i].ball[1] });
  if (trail.length > 2) paths.push({ pts: trail, color: 'rgba(255,226,122,0.5)', width: 2, dash: true });
  if (!D.replay && m.ball.flight && m.traj?.length) paths.push({ pts: m.traj.filter((_, i) => i % 2 === 0).map((q) => ({ x: q.x, y: q.y })), color: 'rgba(255,255,255,0.75)', width: 2 });
  ov.paths = paths;
  // Joueurs nommés : uniquement les acteurs de la situation et le porteur (pas de surcharge).
  const tags = [];
  const views = D.replay ? D.view.views : D.players;
  const owner = !D.replay ? m.ball.owner : null;
  views.forEach((v, i) => {
    const q = D.players[i];
    if (q.sentOff || q === run.human) return;
    const isOwner = owner && owner.id === q.id;
    if (!D.actorIds.has(q.id) && !isOwner) return;
    const pos = { x: v.prev.x + (v.pos.x - v.prev.x) * alpha, y: v.prev.y + (v.pos.y - v.prev.y) * alpha };
    const mate = q.team === run.human.team;
    tags.push({ at: pos, text: `${short(q)}${isOwner ? ' ●' : ''}`, color: mate ? '#bff8e4' : '#ffd0c2', edge: mate ? 'rgba(124,240,197,0.6)' : 'rgba(255,138,92,0.7)' });
  });
  ov.tags = tags;
  if (run.state !== 'decision' && !D.replay) ov.zones = D.afterZones || [];
  ov.lanes = run.state === 'decision' && !D.replay ? D.lanes || [] : [];
}

/**
 * Lignes de passe au moment du choix : depuis le porteur vers ses partenaires
 * (réussite estimée par le moteur : vert sûr, jaune risqué, rouge très
 * risqué). Si l'adversaire a le ballon, ses lignes dangereuses en tirets.
 */
function computeLanes() {
  const m = D.run.match, c = m.ball.owner;
  if (!c) return [];
  const me = D.run.human;
  const seen = new Map();
  let opts = [];
  try { opts = listOptions(m, c, {}); } catch { return []; }
  for (const o of opts) {
    if (o.type !== 'pass' || !o.target) continue;
    const prev = seen.get(o.target.id);
    if (!prev || o.pSuccess > prev.p) seen.set(o.target.id, { from: { ...c.pos }, to: { ...o.target.pos }, p: o.pSuccess });
  }
  const ours = c.team === me.team;
  return [...seen.values()].map((l) => (ours ? { ...l, width: 2, alpha: 0.55 } : { ...l, color: '255,122,107', dash: true, width: 1.6, alpha: l.p > 0.5 ? 0.6 : 0.3 }));
}

// ------------------------------------------------------------ décision
function showOptions() {
  const sit = D.run.pending;
  for (const a of sit.actors || []) D.actorIds.add(typeof a === 'object' ? a.id : a);
  const tactic = D.o.kind === 'tactic';
  D.lanes = computeLanes();
  $('#dPanel').innerHTML = `<div class="d-sit"><span class="kicker">${esc(sit.title)}</span><p>${esc(sit.text || '')}</p></div>
    <div class="options opt12">${sit.options.map((op, i) => `<button class="opt" data-id="${op.id}" style="--oc:${COLORS[i % COLORS.length]}"><span class="n">${LETTERS[i]}</span>
      <span><b>${esc(op.label)}</b></span></button>`).join('')}</div>
    <div class="opt-detail" id="dDetail"><p class="fine">Touchez une option pour la voir sur le terrain, puis validez.</p></div>
    <p class="fine">${tactic ? 'Chaque option sera ensuite rejouée pour comparer.' : 'Le geste est résolu par vos attributs et la physique du ballon.'}</p>`;
  const arrows = [], zones = [];
  sit.options.forEach((op, i) => {
    const col = COLORS[i % COLORS.length];
    for (const a of op.preview?.arrows || []) {
      arrows.push({ ...a, color: col, label: LETTERS[i], width: 2.5, opt: op.id });
      zones.push({ at: a.to, radius: 2.2, color: col, fill: `${col}22`, label: '', opt: op.id });
    }
  });
  if (sit.focus?.pos) zones.push({ at: sit.focus.pos, radius: 3, color: '#ff6b6b', fill: 'rgba(255,107,107,0.12)', label: '!' });
  D.optArrows = arrows; D.optZones = zones;
  D.renderer.overlay.arrows = arrows;
  D.renderer.overlay.zones = zones;
  $$('#dPanel .opt').forEach((btn) => {
    btn.addEventListener('mouseenter', () => { if (!D.preview) highlight(btn.dataset.id); });
    btn.addEventListener('mouseleave', () => { if (!D.preview) highlight(null); });
    btn.addEventListener('click', () => (D.preview === btn.dataset.id ? choose(btn.dataset.id) : previewOption(btn.dataset.id)));
  });
}

/** Met une option en avant sur le terrain (les autres s'estompent). */
function highlight(id) {
  D.renderer.overlay.arrows = D.optArrows.map((a) => ({ ...a, alpha: !id || a.opt === id ? 1 : 0.18, width: a.opt === id ? 3.5 : 2.2, label: !id || a.opt === id ? a.label : '' }));
  D.renderer.overlay.zones = D.optZones.map((z) => ({ ...z, fill: !id || z.opt === id || !z.opt ? z.fill : 'rgba(0,0,0,0)' }));
}

/** Aperçu d'une option, sans la valider : flèche en avant, détail, bouton « Valider ». */
function previewOption(id) {
  const sit = D.run.pending;
  const i = sit.options.findIndex((x) => x.id === id);
  const op = sit.options[i];
  if (!op) return;
  D.preview = id;
  highlight(id);
  $$('#dPanel .opt').forEach((b) => b.classList.toggle('sel', b.dataset.id === id));
  const risk = op.risk != null ? Math.round(op.risk * 100) : null;
  $('#dDetail').innerHTML = `<div class="od" style="--oc:${COLORS[i % COLORS.length]}"><span class="n">${LETTERS[i]}</span><div><b>${esc(op.label)}</b><small>${esc(op.desc || '')}</small>
    ${risk != null ? `<span class="risk"><i style="width:${Math.max(4, Math.min(100, risk))}%"></i></span><small>Risque estimé ${risk} %</small>` : ''}</div></div>
    <button class="primary big" id="dGo">Valider ${LETTERS[i]}</button>`;
  $('#dGo').addEventListener('click', () => choose(id));
}

function choose(id) {
  if (!D || D.run.state !== 'decision') return;
  if (D.replay) toggleReplay();
  const sit = D.run.pending;
  const op = sit.options.find((x) => x.id === id);
  const i = sit.options.indexOf(op);
  const col = COLORS[i % COLORS.length];
  D.renderer.overlay.arrows = (op.preview?.arrows || []).map((a) => ({ ...a, color: col, width: 3.5, label: LETTERS[i] }));
  D.afterZones = (op.preview?.arrows || []).map((a) => ({ at: a.to, radius: 2.2, color: col, fill: `${col}22` }));
  D.choiceId = op.id;
  D.choiceIdx = i;
  D.choiceLabel = op.label;
  D.choiceArrows = op.preview?.arrows || [];
  D.optionArrows = Object.fromEntries(sit.options.map((x, j) => [x.id, { arrows: x.preview?.arrows || [], i: j }]));
  D.clockAtDec = D.run.match.clock();
  D.decFrame = D.frames.length - 1;
  D.lanes = [];
  D.run.choose(op.id);
  $('#dPanel').innerHTML = `<div class="d-sit"><span class="kicker">Votre choix</span><p><span class="n-pill" style="--oc:${col}">${LETTERS[i]}</span> <b>${esc(op.label)}</b></p><p class="fine">Exécution au ralenti, puis accélération jusqu’au verdict.</p></div>`;
}

// ------------------------------------------------------------ résultat
/** Chronologie des conséquences après la décision (événements du moteur). */
export function consequences(run, clockAtDec, frames = null) {
  const m = run.match, me = run.human, mine = (q) => q?.team === me.team;
  const sec = (t) => `+${(Math.max(0, t - clockAtDec) * m.halfLength / 45).toFixed(1).replace('.', ',')} s`;
  const out = [];
  for (const e of m.events.log.slice(run.logFrom)) {
    const who = e.player === me ? 'Vous' : short(e.player);
    let txt = null, good = null;
    switch (e.type) {
      case 'pass': txt = `${who} ${e.kind === 'cross' ? 'centre' : e.kind === 'through' ? 'tente la passe en profondeur' : 'passe'}${e.intended ? ` vers ${e.intended === me ? 'vous' : short(e.intended)}` : ''}`; break;
      case 'pass_complete': txt = `${e.receiver === me ? 'Vous recevez' : `${short(e.receiver)} reçoit`} le ballon`; good = mine(e.receiver); break;
      case 'interception': txt = `${who} intercepte`; good = mine(e.player); break;
      case 'tackle': txt = e.foul ? `Faute de ${who}` : `${who} ${e.won ? 'récupère le ballon au tacle' : 'manque son tacle'}`; good = mine(e.player) ? e.won && !e.foul : !e.won; break;
      case 'dribble': txt = `${who} ${e.success ? 'élimine' : 'perd son duel face à'} ${short(e.defender)}`; good = mine(e.player) ? e.success : !e.success; break;
      case 'shot': txt = `Frappe de ${who}${e.xg ? ` (${Math.round(e.xg * 100)} % de chances)` : ''}`; good = mine(e.player); break;
      case 'save': txt = `Arrêt de ${who}`; good = mine(e.player); break;
      case 'smother': txt = e.won ? `${who} remporte le duel au pied` : `${who} perd le duel au pied`; good = mine(e.player) === e.won; break;
      case 'clearance': txt = `${who} ${e.punch ? 'repousse des poings' : 'dégage'}`; good = mine(e.player); break;
      case 'block': txt = `${who} contre la frappe`; good = mine(e.player); break;
      case 'recovery': txt = `${who} récupère le ballon`; good = mine(e.player); break;
      case 'offside': txt = 'Hors-jeu'; break;
      case 'goal': txt = `But ${e.team === me.team ? 'pour votre équipe' : 'adverse'}`; good = e.team === me.team; break;
      case 'out': txt = 'Ballon sorti'; break;
      default: break;
    }
    if (txt) {
      // Position du ballon au moment de l'événement (repère visuel numéroté).
      let at = null;
      if (frames?.length) {
        let best = frames[0];
        for (const f of frames) if (Math.abs(f.t - e.t) < Math.abs(best.t - e.t)) best = f;
        at = { x: best.ball[0], y: best.ball[1] };
      }
      out.push({ t: sec(e.t), txt, good, at });
    }
    if (out.length >= 7) break;
  }
  return out;
}

async function showResult() {
  const d = D, run = d.run;
  const res = run.result;
  const evs = consequences(run, d.clockAtDec ?? run.match.clock(), d.frames);
  $('#dPanel').innerHTML = `<div class="result"><div class="res-score">…</div><div><span class="kicker">Ce qui s’est passé</span><p>${esc(res.text)}</p></div></div>`;
  await nextFrame();
  const ev = await d.o.evaluate(run, d.choiceId ?? run.choice?.id);
  if (D !== d) return;
  const score = ev.score;
  const judge = TEMPLATES[d.o.templateId].judge;
  const cf = ev.cf;
  const bestId = cf ? [...cf.options].sort((a, b) => b.mean - a.mean)[0].id : null;
  // Explication visuelle : votre choix (couleur de l'option), la meilleure
  // option si elle diffère (vert, tirets), les conséquences numérotées.
  const ov = d.renderer.overlay;
  const mineCol = COLORS[(d.choiceIdx ?? 0) % COLORS.length];
  const arrows = (d.choiceArrows || []).map((a) => ({ ...a, color: mineCol, width: 3.5, label: LETTERS[d.choiceIdx ?? 0] }));
  if (bestId && bestId !== (ev.choice ?? d.choiceId) && d.optionArrows?.[bestId]) {
    for (const a of d.optionArrows[bestId].arrows) arrows.push({ ...a, color: '#6ee7a0', dash: true, width: 3, label: `${LETTERS[d.optionArrows[bestId].i]} ✓` });
  }
  ov.arrows = arrows;
  ov.markers = evs.filter((x) => x.at).slice(0, 5).map((x, k) => ({ at: x.at, label: String(k + 1), color: x.good === true ? '#6ee7a0' : x.good === false ? '#ff7a6b' : '#ffe27a' }));
  d.afterZones = [];
  $('#dPanel').innerHTML = `<div class="result"><div class="res-score ${score >= 0.6 ? 'ok' : score < 0.4 ? 'ko' : ''}">${Math.round(score * 100)}</div>
      <div><span class="kicker">${d.o.kind === 'tactic' ? 'Lecture du jeu' : 'Résultat'} · ${band(d.o.kind === 'tactic' ? (res.score ?? 0.4) : score)}</span><p>${esc(res.text)}</p></div></div>
    ${evs.length ? `<span class="lbl-s">Conséquences de votre choix${d.choiceLabel ? ` (« ${esc(d.choiceLabel)} »)` : ''}</span><ol class="conseq">${evs.map((x, k) => `<li class="${x.good === true ? 'ok' : x.good === false ? 'ko' : ''}">${x.at && k < 5 ? `<span class="mk">${k + 1}</span>` : ''}<em>${x.t}</em>${esc(x.txt)}</li>`).join('')}</ol>` : ''}
    <details class="why"><summary>Comment cette note est calculée</summary><p>${esc(SCALE[judge] || '')}</p>
      ${d.o.kind === 'tactic' ? '<p>En lecture du jeu, la note compare votre choix aux autres options, rejouées sur plusieurs suites aléatoires : 100 = meilleure option, 25 = pire option. Si toutes se valent, tout choix vaut 80.</p>' : ''}</details>
    ${cf ? `<div class="cf"><span class="lbl-s">Même situation, autres choix (moyenne de plusieurs suites)</span>
      ${cf.options.map((x) => `<div class="cf-row ${x.id === ev.choice ? 'mine' : ''}"><span>${esc(x.label)}${x.id === ev.choice ? ' · vous' : ''}<small>${esc(x.text || '')}</small></span><div class="track"><i style="width:${Math.round(x.mean * 100)}%"></i></div><b>${Math.round(x.mean * 100)}</b></div>`).join('')}
      <p class="hint">${cf.best - cf.worst < 0.08 ? 'Les options se valaient : situation peu décisive.' : ev.choice === bestId ? 'Vous avez trouvé la meilleure réponse.' : `Meilleure réponse ici : ${esc(ev.bestLabel || '')}.`}</p></div>` : ''}
    <div class="btn-row"><button class="ghost" id="dAgain">⟲ Revoir l’action</button><button class="primary" id="dNext">Continuer</button></div>`;
  $('#dAgain').addEventListener('click', () => { if (D && !D.replay) toggleReplay(); });
  $('#dNext').addEventListener('click', () => { const c = d.o.onContinue; stopDrill(); c && c(ev); });
}
