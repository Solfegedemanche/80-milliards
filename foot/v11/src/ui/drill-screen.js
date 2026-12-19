// Écran d'exercice (V1.1) : détection et entraînements au centre.
//
// Lisibilité : zoom sur la zone utile, sens du jeu, ballon souligné et sa
// trajectoire, joueurs concernés nommés, zones des options numérotées,
// « Revoir » (images enregistrées, simulation intacte), explication de la note
// et chronologie des conséquences. Les temps morts sont accélérés (affichage
// seulement : la simulation avance au même pas fixe).
import { DT } from '../core/constants.js';
import { PitchRenderer } from './renderer.js';
import { DrillRun, TEMPLATES } from '../career/drills.js';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
const short = (p) => (p?.name ? p.name.split(' ').slice(-1)[0] : '?');
export const COLORS = ['#ffe27a', '#7cf0c5', '#ff9b6b', '#9bb8ff', '#f0a6ff'];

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
  const probe = new DrillRun({ templateId: o.templateId, profile: o.profile, seed: o.seed });
  while (probe.state === 'build') probe.step();
  const tDec = probe.state === 'decision' ? probe.match.time : null;
  const actorIds = new Set((probe.pending?.actors || []).map((q) => (typeof q === 'object' ? q.id : q)));
  const run = new DrillRun({ templateId: o.templateId, profile: o.profile, seed: o.seed });
  const root = $('#drill');
  root.innerHTML = `
    <header class="drill-top"><button class="icon-btn" id="dQuit" aria-label="Quitter">‹</button>
      <div><span class="kicker">${esc(o.kicker || '')}</span><b>${esc(tpl.title)}</b></div></header>
    <div class="drill-pitch"><canvas id="drillCanvas" aria-label="Terrain"></canvas>
      <div class="drill-badge" id="dBadge"></div></div>
    <div class="drill-bar"><span class="drill-dir" id="dDir"></span><button class="chipbtn" id="dReplay" disabled>⟲ Revoir</button><button class="chipbtn" id="dSkip">⏩ Accélérer</button>
      <div class="drill-legend"><span><i class="lg-ball"></i>Ballon</span><span><i class="lg-traj"></i>Trajectoire</span><span><i class="lg-zone"></i>Choix</span></div></div>
    <div class="drill-panel" id="dPanel"><p class="brief">${esc(tpl.brief)}</p><p class="fine">Les joueurs concernés sont nommés ; le jeu ralentit avant votre décision.</p></div>`;
  // L'écran doit être visible avant de dimensionner le canevas.
  $$('.screen').forEach((sc) => sc.classList.toggle('active', sc.id === 'drill'));
  document.body.dataset.screen = 'drill';
  const renderer = new PitchRenderer($('#drillCanvas'), { viewTeam: 0, highlightId: run.human.id });
  renderer.overlay = { showLines: o.kind === 'tactic', arrows: [], rings: [], zones: [], paths: [], tags: [] };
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
  D = { o, run, renderer, players, actorIds, acc: 0, last: performance.now(), tDec, frames: [], replay: null, skip: false, shown: false, resultShown: false, clockAtDec: null };
  record();
  $('#dQuit').addEventListener('click', () => { const q = o.onQuit; stopDrill(); q && q(); });
  $('#dReplay').addEventListener('click', toggleReplay);
  $('#dSkip').addEventListener('click', () => { if (D) D.skip = true; });
  window.addEventListener('resize', onResize);
  D.raf = requestAnimationFrame(loop);
  window.__drill = D;
}

function onResize() { if (D) D.renderer.resize(); }
export function stopDrill() { if (D) cancelAnimationFrame(D.raf); window.removeEventListener('resize', onResize); D = null; }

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
  if (!D || D.frames.length < 10) return;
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
  $('#dReplay').disabled = D.frames.length < 20 || run.state === 'build';
  $('#dSkip').style.visibility = !D.replay && (run.state === 'build' || run.state === 'after') ? 'visible' : 'hidden';
  overlays(view, alpha);
  D.renderer.draw(view, alpha);
}

/** Surcouches : ballon, trajectoire, joueurs nommés, zones des options. */
function overlays(view, alpha) {
  const ov = D.renderer.overlay, run = D.run, m = run.match;
  const b = view.ball;
  const bx = b.prev.x + (b.x - b.prev.x) * alpha, by = b.prev.y + (b.y - b.prev.y) * alpha;
  const pulse = 1.6 + 0.5 * Math.sin(performance.now() / 180);
  ov.rings = [{ at: { x: bx, y: by }, color: '#ffe27a', radius: pulse }];
  // Trajectoire : traînée récente du ballon + trajectoire prévue s'il est en l'air.
  const paths = [];
  const endI = D.replay ? Math.floor(D.replay.pos) : D.frames.length - 1;
  const trail = [];
  for (let i = Math.max(0, endI - 30); i <= endI; i += 2) trail.push({ x: D.frames[i].ball[0], y: D.frames[i].ball[1] });
  if (trail.length > 2) paths.push({ pts: trail, color: 'rgba(255,226,122,0.55)', width: 2, dash: true });
  if (!D.replay && m.ball.flight && m.traj?.length) paths.push({ pts: m.traj.filter((_, i) => i % 2 === 0).map((q) => ({ x: q.x, y: q.y })), color: 'rgba(255,255,255,0.75)', width: 2 });
  ov.paths = paths;
  // Joueurs nommés : acteurs de la situation et porteur du ballon.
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
    tags.push({ at: pos, text: `${short(q)}${isOwner ? ' · ballon' : ''}`, color: mate ? '#bff8e4' : '#ffd0c2' });
  });
  ov.tags = tags;
  if (run.state !== 'decision' && !D.replay) ov.zones = D.afterZones || [];
}

// ------------------------------------------------------------ décision
function showOptions() {
  const sit = D.run.pending;
  for (const a of sit.actors || []) D.actorIds.add(typeof a === 'object' ? a.id : a);
  const tactic = D.o.kind === 'tactic';
  $('#dPanel').innerHTML = `<div class="d-sit"><span class="kicker">${esc(sit.title)}</span><p>${esc(sit.text || '')}</p></div>
    <div class="options">${sit.options.map((op, i) => `<button class="opt" data-id="${op.id}"><span class="n" style="color:${COLORS[i % COLORS.length]}">${i + 1}</span>
      <span><b>${esc(op.label)}</b><small>${esc(op.desc || '')}</small></span></button>`).join('')}</div>
    <p class="fine">${tactic ? 'Les zones numérotées montrent où mène chaque choix. Chaque option sera rejouée pour comparer.' : 'Le geste est résolu par vos attributs et la physique du ballon.'} « Revoir » rejoue les secondes précédentes.</p>`;
  const arrows = [], zones = [];
  sit.options.forEach((op, i) => {
    const col = COLORS[i % COLORS.length];
    for (const a of op.preview?.arrows || []) {
      arrows.push({ ...a, color: col, label: String(i + 1), width: 2.5 });
      zones.push({ at: a.to, radius: 2.4, color: col, fill: `${col}22`, label: '' });
    }
  });
  if (sit.focus?.pos) zones.push({ at: sit.focus.pos, radius: 3, color: '#ff6b6b', fill: 'rgba(255,107,107,0.12)', label: '!' });
  D.renderer.overlay.arrows = arrows;
  D.renderer.overlay.zones = zones;
  const hover = (id) => {
    D.renderer.overlay.arrows = arrows.map((a) => ({ ...a, alpha: !id || a.label === String(sit.options.findIndex((x) => x.id === id) + 1) ? 1 : 0.25 }));
  };
  $$('#dPanel .opt').forEach((btn) => {
    btn.addEventListener('mouseenter', () => hover(btn.dataset.id));
    btn.addEventListener('focus', () => hover(btn.dataset.id));
    btn.addEventListener('click', () => choose(btn.dataset.id));
  });
}

function choose(id) {
  if (!D || D.run.state !== 'decision') return;
  if (D.replay) toggleReplay();
  const sit = D.run.pending;
  const op = sit.options.find((x) => x.id === id);
  const i = sit.options.indexOf(op);
  const col = COLORS[i % COLORS.length];
  D.renderer.overlay.arrows = (op.preview?.arrows || []).map((a) => ({ ...a, color: col, width: 3 }));
  D.afterZones = (op.preview?.arrows || []).map((a) => ({ at: a.to, radius: 2.4, color: col, fill: `${col}22` }));
  D.choiceId = op.id;
  D.choiceLabel = op.label;
  D.clockAtDec = D.run.match.clock();
  D.run.choose(op.id);
  $('#dPanel').innerHTML = `<div class="d-sit"><span class="kicker">Votre choix</span><p><b>${esc(op.label)}</b></p><p class="fine">Exécution au ralenti, puis accélération jusqu’au verdict.</p></div>`;
}

// ------------------------------------------------------------ résultat
/** Chronologie des conséquences après la décision (événements du moteur). */
export function consequences(run, clockAtDec) {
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
    if (txt) out.push({ t: sec(e.t), txt, good });
    if (out.length >= 7) break;
  }
  return out;
}

async function showResult() {
  const d = D, run = d.run;
  const res = run.result;
  const evs = consequences(run, d.clockAtDec ?? run.match.clock());
  $('#dPanel').innerHTML = `<div class="result"><div class="res-score">…</div><div><span class="kicker">Ce qui s’est passé</span><p>${esc(res.text)}</p></div></div>`;
  await nextFrame();
  const ev = await d.o.evaluate(run, d.choiceId ?? run.choice?.id);
  if (D !== d) return;
  const score = ev.score;
  const judge = TEMPLATES[d.o.templateId].judge;
  const cf = ev.cf;
  const bestId = cf ? [...cf.options].sort((a, b) => b.mean - a.mean)[0].id : null;
  $('#dPanel').innerHTML = `<div class="result"><div class="res-score ${score >= 0.6 ? 'ok' : score < 0.4 ? 'ko' : ''}">${Math.round(score * 100)}</div>
      <div><span class="kicker">${d.o.kind === 'tactic' ? 'Lecture du jeu' : 'Résultat'} · ${band(d.o.kind === 'tactic' ? (res.score ?? 0.4) : score)}</span><p>${esc(res.text)}</p></div></div>
    ${evs.length ? `<span class="lbl-s">Conséquences de votre choix${d.choiceLabel ? ` (« ${esc(d.choiceLabel)} »)` : ''}</span><ol class="conseq">${evs.map((x) => `<li class="${x.good === true ? 'ok' : x.good === false ? 'ko' : ''}"><em>${x.t}</em>${esc(x.txt)}</li>`).join('')}</ol>` : ''}
    <details class="why"><summary>Comment cette note est calculée</summary><p>${esc(SCALE[judge] || '')}</p>
      ${d.o.kind === 'tactic' ? '<p>En lecture du jeu, la note compare votre choix aux autres options, rejouées sur plusieurs suites aléatoires : 100 = meilleure option, 25 = pire option. Si toutes se valent, tout choix vaut 80.</p>' : ''}</details>
    ${cf ? `<div class="cf"><span class="lbl-s">Même situation, autres choix (moyenne de plusieurs suites)</span>
      ${cf.options.map((x) => `<div class="cf-row ${x.id === ev.choice ? 'mine' : ''}"><span>${esc(x.label)}${x.id === ev.choice ? ' · vous' : ''}<small>${esc(x.text || '')}</small></span><div class="track"><i style="width:${Math.round(x.mean * 100)}%"></i></div><b>${Math.round(x.mean * 100)}</b></div>`).join('')}
      <p class="hint">${cf.best - cf.worst < 0.08 ? 'Les options se valaient : situation peu décisive.' : ev.choice === bestId ? 'Vous avez trouvé la meilleure réponse.' : `Meilleure réponse ici : ${esc(ev.bestLabel || '')}.`}</p></div>` : ''}
    <div class="btn-row"><button class="ghost" id="dAgain">⟲ Revoir l’action</button><button class="primary" id="dNext">Continuer</button></div>`;
  $('#dAgain').addEventListener('click', () => { if (D && !D.replay) toggleReplay(); });
  $('#dNext').addEventListener('click', () => { const c = d.o.onContinue; stopDrill(); c && c(ev); });
}
