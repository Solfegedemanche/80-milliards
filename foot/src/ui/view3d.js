// Vue 2,5D des ateliers (V1.2.1).
//
// Représentation seulement : cette vue lit les positions, orientations et le
// ballon (x, y, hauteur) produits par le moteur et ne modifie rien. Elle ne
// contient aucune physique : la même graine et les mêmes choix donnent le
// même résultat en 2D et en 2,5D.
//
// Rendu : Canvas 2D avec une caméra perspective (aucune bibliothèque, aucune
// texture) : pelouse et lignes projetées, joueurs en silhouettes humaines
// (orientation du corps, foulée), ballon avec ombre au sol et repère de
// hauteur. Trois caméras fixes pendant l'exercice :
//   haute   : lecture tactique, vue de côté plongeante ;
//   oblique : duels et déplacements, plus basse et tournée vers le but ;
//   joueur  : derrière le joueur incarné, vers l'action (gestes techniques).
// Même interface que PitchRenderer (draw, overlay, setWindow, resize) : la
// vue 2D reste disponible à tout moment.
import { PITCH } from '../core/constants.js';
import { lookForPlayer } from './look.js';

const L = PITCH.L, W = PITCH.W;
const NEAR = 0.6;

export const CAMERAS = {
  // fig : agrandissement des silhouettes (convention 2,5D : lisibles même vues de haut).
  haute: { label: 'Haute', title: 'Vue haute : lecture tactique', el: 62, az: 0, fov: 30, fig: 1.9 },
  oblique: { label: 'Oblique', title: 'Vue oblique : duels et déplacements', el: 30, az: 24, fov: 42, fig: 1.3 },
  joueur: { label: 'Joueur', title: 'Derrière le joueur : geste technique', el: 16, fov: 52, fig: 1.05 },
};

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const norm = (a) => { const l = Math.hypot(a.x, a.y, a.z) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; };

export class PitchView3D {
  constructor(canvas, { viewTeam = 0, highlightId = null, humanLook = null } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.viewTeam = viewTeam;
    this.highlightId = highlightId;
    this.humanLook = humanLook;
    this.overlay = null;
    this.cam = 'haute';
    this.dir = 1;
    this.win = { u0: 0, u1: L, v0: 0, v1: W };
    this.focus = null;
    this.looks = new Map();
    this.resize();
  }

  /** Pour l'indication du sens d'attaque : vers le haut avec la caméra « joueur ». */
  get portrait() { return this.cam === 'joueur'; }

  resize() {
    const c = this.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = c.getBoundingClientRect();
    this.w = Math.max(10, r.width); this.h = Math.max(10, r.height);
    c.width = Math.round(this.w * dpr); c.height = Math.round(this.h * dpr);
    this.dpr = dpr;
    this.fit();
  }

  setWindow(u0 = 0, u1 = L, v0 = 0, v1 = W) { this.win = { u0, u1, v0, v1 }; this.fit(); }

  /**
   * Points d'intérêt (repère de l'équipe vue, u vers le but adverse) :
   * human, toward (cible du regard pour la caméra joueur), pts (à cadrer).
   */
  setFocus(f) { this.focus = f; this.fit(); }

  setCamera(name) { if (CAMERAS[name]) { this.cam = name; this.fit(); } }

  // ------------------------------------------------------------ repères
  /** Monde moteur (x, y) → repère 3D (X le long de l'attaque, Y à gauche, Z en haut). */
  w3(x, y, z = 0) {
    const u = this.dir > 0 ? x : L - x, v = this.dir > 0 ? y : W - y;
    return { x: u, y: W - v, z };
  }
  uv3(u, v, z = 0) { return { x: u, y: W - v, z }; }

  camLook(pos, target, fovDeg) {
    const f = norm(sub(target, pos));
    const r = norm(cross(f, { x: 0, y: 0, z: 1 }));
    const up = cross(r, f);
    this.C = { pos, f, r, up, focal: (this.h / 2) / Math.tan((fovDeg * Math.PI) / 360), cx: this.w / 2, cy: this.h / 2 };
  }

  toCam(p) { const d = sub(p, this.C.pos); return { x: dot(d, this.C.r), y: dot(d, this.C.up), z: dot(d, this.C.f) }; }
  camToScreen(c) { const k = this.C.focal / c.z; return { x: this.C.cx + c.x * k, y: this.C.cy - c.y * k, k, z: c.z }; }
  proj(p) { const c = this.toCam(p); return c.z < NEAR ? null : this.camToScreen(c); }

  /** Cadrage : caméra fixe pour tout l'exercice, calculée sur les points utiles. */
  fit() {
    if (!this.h) return;
    const cfg = CAMERAS[this.cam];
    const f = this.focus;
    const pts = [];
    const add = (u, v) => { pts.push(this.uv3(u, v, 0), this.uv3(u, v, 1.9)); };
    const list = this.cam === 'joueur' && f?.near?.length ? f.near : f?.pts;
    if (list?.length) for (const q of list) add(q.u, q.v);
    else { const w0 = this.win; add(w0.u0, w0.v0); add(w0.u1, w0.v1); add(w0.u0, w0.v1); add(w0.u1, w0.v0); }
    const cu = pts.reduce((s, q) => s + q.x, 0) / pts.length, cv = pts.reduce((s, q) => s + q.y, 0) / pts.length;
    const el = ((cfg.el + (this.cam === 'joueur' && f?.gk ? 10 : 0)) * Math.PI) / 180;
    let hdir, target;
    if (this.cam === 'joueur' && f?.human) {
      const h = this.uv3(f.human.u, f.human.v);
      const t = f.toward ? this.uv3(f.toward.u, f.toward.v) : { x: h.x + 10, y: h.y, z: 0 };
      const d = norm({ x: t.x - h.x, y: t.y - h.y, z: 0 });
      hdir = { x: -d.x, y: -d.y };
      target = { x: h.x + d.x * 7, y: h.y + d.y * 7, z: 0.8 };
    } else {
      const az = ((cfg.az || 0) * Math.PI) / 180;
      hdir = { x: -Math.sin(az), y: -Math.cos(az) };
      target = { x: cu, y: cv, z: 0 };
    }
    const place = (dist, tgt) => {
      const pos = { x: tgt.x + hdir.x * Math.cos(el) * dist, y: tgt.y + hdir.y * Math.cos(el) * dist, z: tgt.z + Math.sin(el) * dist };
      this.camLook(pos, tgt, cfg.fov);
    };
    const mx = Math.min(56, this.w * 0.09), my = Math.min(48, this.h * 0.13);
    const fits = () => pts.every((p) => {
      const q = this.proj(p);
      return q && q.x >= mx && q.x <= this.w - mx && q.y >= my && q.y <= this.h - my * 0.6;
    });
    const solve = (tgt) => {
      let lo = 4, hi = 320;
      for (let i = 0; i < 26; i++) { const mid = (lo + hi) / 2; place(mid, tgt); if (fits()) hi = mid; else lo = mid; }
      place(hi, tgt);
      return hi;
    };
    if (this.cam === 'joueur' && f && f.human) {
      // Derrière le joueur : distance bornée (on garde le point de vue rapproché).
      let d = solve(target);
      if (d > 26) { d = 26; place(d, target); }
      this.camDist = d;
      // Suivi : la caméra accompagne le joueur (translation seule, sans rotation).
      this.base = { pos: { ...this.C.pos }, target: { ...target }, fov: cfg.fov, human: this.uv3(f.human.u, f.human.v) };
      this.off = { x: 0, y: 0 };
      return;
    }
    this.base = null;
    // Recentrage : on décale la cible vers le centre de l'emprise projetée.
    for (let it = 0; it < 3; it++) {
      solve(target);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of pts) { const q = this.proj(p); if (!q) continue; x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
      const g = this.proj(target);
      if (!g) break;
      const dx = ((x0 + x1) / 2 - this.w / 2) / g.k, dy = ((y0 + y1) / 2 - this.h / 2) / g.k;
      const rh = norm({ x: this.C.r.x, y: this.C.r.y, z: 0 }), fh = norm({ x: this.C.f.x, y: this.C.f.y, z: 0 });
      target = { x: target.x + rh.x * dx - fh.x * dy / Math.max(0.3, Math.sin(el)), y: target.y + rh.y * dx - fh.y * dy / Math.max(0.3, Math.sin(el)), z: 0 };
    }
    solve(target);
  }

  /** Caméra « joueur » : suit le joueur incarné en douceur. */
  follow(match) {
    if (!this.base) return;
    let me = null;
    for (const t of match.teams) for (const p of t.players) if (p.id === this.highlightId) me = p;
    if (!me) return;
    const P = this.w3(me.pos.x, me.pos.y);
    const want = { x: P.x - this.base.human.x, y: P.y - this.base.human.y };
    this.off.x += (want.x - this.off.x) * 0.08; this.off.y += (want.y - this.off.y) * 0.08;
    const b = this.base, o = this.off;
    this.camLook({ x: b.pos.x + o.x, y: b.pos.y + o.y, z: b.pos.z }, { x: b.target.x + o.x, y: b.target.y + o.y, z: b.target.z }, b.fov);
  }

  // ------------------------------------------------------------ primitives
  /** Polygone au sol (ou en 3D), découpé au plan proche, projeté. */
  polyPath(ptsW) {
    const cam = ptsW.map((p) => this.toCam(p));
    const out = [];
    for (let i = 0; i < cam.length; i++) {
      const a = cam[i], b = cam[(i + 1) % cam.length];
      const ina = a.z >= NEAR, inb = b.z >= NEAR;
      if (ina) out.push(a);
      if (ina !== inb) {
        const t = (NEAR - a.z) / (b.z - a.z);
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: NEAR });
      }
    }
    if (out.length < 3) return false;
    const ctx = this.ctx;
    ctx.beginPath();
    out.forEach((c, i) => { const q = this.camToScreen(c); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); });
    ctx.closePath();
    return true;
  }

  /** Polyligne 3D découpée au plan proche. */
  linePath(ptsW) {
    const ctx = this.ctx;
    ctx.beginPath();
    let prev = null, open = false;
    for (const p of ptsW) {
      const c = this.toCam(p);
      if (prev) {
        let a = prev, b = c;
        if (a.z < NEAR && b.z < NEAR) { open = false; prev = c; continue; }
        if (a.z < NEAR) { const t = (NEAR - a.z) / (b.z - a.z); a = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: NEAR }; open = false; }
        if (b.z < NEAR) { const t = (NEAR - a.z) / (b.z - a.z); b = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: NEAR }; }
        const qa = this.camToScreen(a), qb = this.camToScreen(b);
        if (!open) { ctx.moveTo(qa.x, qa.y); open = true; }
        ctx.lineTo(qb.x, qb.y);
        if (c.z < NEAR) open = false;
      }
      prev = c;
    }
  }

  circleW(cx, cy, r, z = 0, n = 28) {
    const pts = [];
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, z }); }
    return pts;
  }

  // ------------------------------------------------------------ décor
  drawScene() {
    const ctx = this.ctx, C = this.C;
    // Ciel / tribunes au-delà de l'horizon (visible avec les caméras basses).
    const fh = norm({ x: C.f.x, y: C.f.y, z: 0 });
    const hz = C.cy - (C.focal * dot(fh, C.up)) / Math.max(1e-3, dot(fh, C.f));
    const sky = ctx.createLinearGradient(0, 0, 0, Math.max(1, hz));
    sky.addColorStop(0, '#0b1628'); sky.addColorStop(1, '#1c3150');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, this.w, this.h);
    // Pourtour (piste sombre) puis pelouse à bandes.
    ctx.fillStyle = '#123524';
    if (this.polyPath([{ x: -40, y: -40, z: 0 }, { x: L + 40, y: -40, z: 0 }, { x: L + 40, y: W + 40, z: 0 }, { x: -40, y: W + 40, z: 0 }])) ctx.fill();
    // Panneaux et tribune basse le long des lignes (repères de profondeur).
    this.drawStands();
    const n = 14;
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = i % 2 ? '#2a8a4e' : '#2f9656';
      const a = (L / n) * i, b = (L / n) * (i + 1);
      if (this.polyPath([{ x: a, y: -3, z: 0 }, { x: b, y: -3, z: 0 }, { x: b, y: W + 3, z: 0 }, { x: a, y: W + 3, z: 0 }])) ctx.fill();
    }
    // Lignes
    ctx.strokeStyle = 'rgba(255,255,255,0.86)';
    ctx.lineWidth = Math.max(1.2, Math.min(2.4, (this.proj({ x: (this.win.u0 + this.win.u1) / 2, y: W / 2, z: 0 })?.k || 10) * 0.12));
    ctx.lineCap = 'round';
    const G = (pts) => { this.linePath(pts.map(([x, y]) => ({ x, y, z: 0 }))); ctx.stroke(); };
    G([[0, 0], [L, 0], [L, W], [0, W], [0, 0]]);
    G([[L / 2, 0], [L / 2, W]]);
    this.linePath(this.circleW(L / 2, W / 2, PITCH.centerR, 0, 40).concat([{ x: L / 2 + PITCH.centerR, y: W / 2, z: 0 }])); ctx.stroke();
    for (const end of [0, L]) {
      const sg = end === 0 ? 1 : -1;
      const by = (W - PITCH.boxW) / 2, sy = (W - PITCH.sixW) / 2;
      G([[end, by], [end + sg * PITCH.boxL, by], [end + sg * PITCH.boxL, W - by], [end, W - by]]);
      G([[end, sy], [end + sg * PITCH.sixL, sy], [end + sg * PITCH.sixL, W - sy], [end, W - sy]]);
      const arc = [];
      for (let i = 0; i <= 24; i++) {
        const a = -Math.PI / 2 + (Math.PI * i) / 24;
        const u = end + sg * (PITCH.penSpot + Math.cos(a) * PITCH.centerR);
        if (sg * (u - end) >= PITCH.boxL) arc.push({ x: u, y: W / 2 + Math.sin(a) * PITCH.centerR, z: 0 });
      }
      this.linePath(arc); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      if (this.polyPath(this.circleW(end + sg * PITCH.penSpot, W / 2, 0.22, 0, 10))) ctx.fill();
    }
  }

  drawStands() {
    const ctx = this.ctx;
    // Panneaux le long des lignes de touche et de but : verticaux, ils donnent l'échelle.
    const boards = [
      [{ x: -2, y: -5 }, { x: L + 2, y: -5 }], [{ x: L + 2, y: W + 5 }, { x: -2, y: W + 5 }],
      [{ x: -5, y: W + 2 }, { x: -5, y: -2 }], [{ x: L + 5, y: -2 }, { x: L + 5, y: W + 2 }],
    ];
    for (const [a, b] of boards) {
      ctx.fillStyle = '#0f2340';
      if (this.polyPath([{ ...a, z: 0 }, { ...b, z: 0 }, { ...b, z: 0.9 }, { ...a, z: 0.9 }])) ctx.fill();
      ctx.fillStyle = 'rgba(124,240,197,0.55)';
      if (this.polyPath([{ ...a, z: 0.75 }, { ...b, z: 0.75 }, { ...b, z: 0.9 }, { ...a, z: 0.9 }])) ctx.fill();
    }
  }

  drawGoal(end) {
    const ctx = this.ctx;
    const sg = end === 0 ? -1 : 1;
    const y0 = W / 2 - PITCH.goalW / 2, y1 = W / 2 + PITCH.goalW / 2, H = PITCH.goalH, D = 1.8;
    const bx = end + sg * D;
    // Filet (aplat translucide + mailles), puis montants.
    ctx.fillStyle = 'rgba(235,240,248,0.16)';
    if (this.polyPath([{ x: bx, y: y0, z: 0 }, { x: bx, y: y1, z: 0 }, { x: bx, y: y1, z: H * 0.7 }, { x: bx, y: y0, z: H * 0.7 }])) ctx.fill();
    if (this.polyPath([{ x: end, y: y0, z: H }, { x: end, y: y1, z: H }, { x: bx, y: y1, z: H * 0.7 }, { x: bx, y: y0, z: H * 0.7 }])) ctx.fill();
    ctx.strokeStyle = 'rgba(235,240,248,0.32)'; ctx.lineWidth = 0.8;
    for (let i = 1; i < 8; i++) { const y = y0 + ((y1 - y0) * i) / 8; this.linePath([{ x: end, y, z: H }, { x: bx, y, z: H * 0.7 }, { x: bx, y, z: 0 }]); ctx.stroke(); }
    for (const y of [y0, y1]) { this.linePath([{ x: end, y, z: H }, { x: bx, y, z: H * 0.7 }, { x: bx, y, z: 0 }, { x: end, y, z: 0 }]); ctx.stroke(); }
    const k = this.proj({ x: end, y: W / 2, z: H })?.k || 10;
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(2, k * 0.12); ctx.lineCap = 'round';
    this.linePath([{ x: end, y: y0, z: 0 }, { x: end, y: y0, z: H }, { x: end, y: y1, z: H }, { x: end, y: y1, z: 0 }]); ctx.stroke();
  }

  // ------------------------------------------------------------ dessin
  draw(match, alpha = 1) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const dir = match.teams[this.viewTeam].dir;
    if (dir !== this.dir) { this.dir = dir; }
    this.follow(match);
    this.placed = [{ x: 0, y: 0, w: 280, h: 40 }];
    this.drawScene();
    const ov = this.overlay || {};
    const lerp = (p) => ({ x: p.prev.x + (p.pos.x - p.prev.x) * alpha, y: p.prev.y + (p.pos.y - p.prev.y) * alpha });
    // Sous les joueurs : zones, lignes de passe, flèches au sol, trajectoires.
    if (ov.lanes) for (const l of ov.lanes) this.drawLane(l);
    if (ov.showLines) this.drawOffside(match);
    if (ov.zones) for (const z of ov.zones) this.drawZone(z);
    if (ov.paths) for (const pa of ov.paths) this.drawPath(pa, true);
    if (ov.arrows) for (const a of ov.arrows) this.drawArrow(a);
    if (ov.rings) for (const r of ov.rings) if (!r.ball) this.drawRing(r);
    // Objets triés du plus lointain au plus proche : buts, joueurs, ballon.
    const items = [];
    for (const end of [0, L]) {
      const c = this.toCam({ x: end + (end ? 1.8 : -1.8), y: W / 2, z: 1 });
      items.push({ d: c.z, f: () => this.drawGoal(end) });
    }
    const people = [];
    for (const t of match.teams) for (const p of t.players) {
      if (p.sentOff) continue;
      const g = lerp(p);
      const P = this.w3(g.x, g.y);
      const c = this.toCam(P);
      if (c.z < NEAR) continue;
      people.push({ p, P });
      items.push({ d: c.z, f: () => this.drawPerson(match, p, P) });
    }
    for (const { p, P } of people) this.drawGroundMark(p, P);
    const b = match.ball;
    const bx = b.prev.x + (b.x - b.prev.x) * alpha, by = b.prev.y + (b.y - b.prev.y) * alpha;
    const bz = (b.prev.z ?? 0) + ((b.z ?? 0) - (b.prev.z ?? 0)) * alpha;
    const B = this.w3(bx, by, bz);
    this.drawBallShadow(B);
    const bc = this.toCam(B);
    items.push({ d: bc.z - 0.3, f: () => this.drawBall(B) });
    // Fantômes de l'aperçu (course ou ballon), triés avec le reste.
    if (ov.ghosts?.length) {
      const me = people.find((x) => x.p.id === this.highlightId)?.p;
      const t = ((performance.now() / 1500) % 1);
      const e = t < 0.8 ? t / 0.8 : 1;
      const k = e * e * (3 - 2 * e);
      for (const g of ov.ghosts) {
        const x = g.from.x + (g.to.x - g.from.x) * k, y = g.from.y + (g.to.y - g.from.y) * k;
        if (g.kind === 'run' && me) {
          const P = this.w3(x, y);
          const step = 0.3, ang = Math.atan2(g.to.y - g.from.y, g.to.x - g.from.x);
          const ghost = Object.create(me);
          ghost.pos = { x, y }; ghost.prev = { x: x - Math.cos(ang) * step, y: y - Math.sin(ang) * step }; ghost.facing = ang; ghost.id = 'ghost';
          const c = this.toCam(P);
          if (c.z >= NEAR) {
            this.ctx.save(); this.ctx.fillStyle = g.color; this.ctx.globalAlpha = 0.45;
            if (this.polyPath(this.circleW(P.x, P.y, 0.9, 0, 20))) this.ctx.fill();
            this.ctx.restore();
            items.push({ d: c.z, f: () => { this.ctx.save(); this.ctx.globalAlpha = 0.55; this.drawPerson(match, ghost, P, g.color); this.ctx.restore(); } });
          }
          if (g.withBall) { const Bg = this.w3(x + Math.cos(ang) * 0.6, y + Math.sin(ang) * 0.6, 0); items.push({ d: c.z - 0.2, f: () => { this.ctx.save(); this.ctx.globalAlpha = 0.6; this.drawBall(Bg); this.ctx.restore(); } }); }
        } else {
          const len = Math.hypot(g.to.x - g.from.x, g.to.y - g.from.y);
          const z = g.lob ? Math.sin(Math.PI * k) * Math.min(9, len * 0.22) : 0.15;
          const Bg = this.w3(x, y, z);
          const c = this.toCam(Bg);
          if (c.z >= NEAR) items.push({ d: c.z, f: () => { this.ctx.save(); this.ctx.globalAlpha = 0.75; this.drawBallShadow(Bg); this.drawBall(Bg); this.ctx.restore(); } });
        }
      }
    }
    items.sort((a, c) => c.d - a.d);
    for (const it of items) it.f();
    // Au-dessus : trajectoire aérienne, repères, étiquettes.
    if (ov.paths) for (const pa of ov.paths) this.drawPath(pa, false);
    this.drawOffscreenBall(B);
    for (const { p, P } of people) if (p.id === this.highlightId) this.drawYou(P);
    if (ov.markers) for (const mk of ov.markers) this.drawMarker(mk);
    if (ov.tags) for (const t of ov.tags) this.drawTag(t);
    if (ov.arrows) for (const a of ov.arrows) this.drawArrowLabel(a);
  }

  /** Anneau au sol : partenaire (plein, menthe) ou adversaire (tirets, corail). */
  drawGroundMark(p, P) {
    const ctx = this.ctx;
    const isMe = p.id === this.highlightId;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    if (this.polyPath(this.circleW(P.x + 0.15, P.y - 0.15, 0.5, 0, 14))) ctx.fill();
    if (isMe) {
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 260);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      if (this.polyPath(this.circleW(P.x, P.y, 1.25, 0, 30))) ctx.fill();
      ctx.strokeStyle = `rgba(255,255,255,${0.6 + 0.35 * pulse})`; ctx.lineWidth = 2.4;
      if (this.polyPath(this.circleW(P.x, P.y, 1.25 + 0.15 * pulse, 0, 30))) ctx.stroke();
    } else {
      const mate = p.team.index === this.viewTeam;
      ctx.strokeStyle = mate ? 'rgba(191,248,228,0.85)' : 'rgba(255,150,125,0.95)';
      ctx.lineWidth = 1.6;
      if (!mate) ctx.setLineDash([4, 3]);
      if (this.polyPath(this.circleW(P.x, P.y, 0.85, 0, 22))) ctx.stroke();
    }
    // Orientation : pointe au sol devant les pieds.
    const fa = this.facing3(p);
    const fx = Math.cos(fa), fy = Math.sin(fa);
    ctx.setLineDash([]);
    ctx.fillStyle = isMe ? 'rgba(255,255,255,0.85)' : p.team.index === this.viewTeam ? 'rgba(191,248,228,0.4)' : 'rgba(255,190,170,0.4)';
    if (this.polyPath([{ x: P.x + fx * 1.45, y: P.y + fy * 1.45, z: 0 }, { x: P.x + fx * 0.75 - fy * 0.4, y: P.y + fy * 0.75 + fx * 0.4, z: 0 }, { x: P.x + fx * 0.75 + fy * 0.4, y: P.y + fy * 0.75 - fx * 0.4, z: 0 }])) ctx.fill();
    ctx.restore();
  }

  /** Orientation du corps dans le repère 3D. */
  facing3(p) {
    let fa = p.facing || 0;
    if (this.dir < 0) fa += Math.PI;
    return -fa; // Y = W − v : l'axe latéral est inversé
  }

  lookOf(p) {
    if ((p.id === this.highlightId || p.id === 'ghost') && this.humanLook) return this.humanLook;
    let l = this.looks.get(p.id);
    if (!l) { l = lookForPlayer(p); this.looks.set(p.id, l); }
    return l;
  }

  /** Échelle (px par mètre) de la silhouette au point P, et position écran de sa tête. */
  figScale(P) {
    const foot = this.proj(P), head = this.proj({ x: P.x, y: P.y, z: 1.8 });
    if (!foot || !head) return null;
    const s = (Math.max(Math.abs(foot.y - head.y), 1.8 * foot.k * 0.62) / 1.8) * (CAMERAS[this.cam].fig || 1);
    return { foot, s, headY: foot.y - 1.82 * s };
  }

  /** Silhouette humaine : jambes, short, maillot, bras, tête ; foulée et orientation. */
  drawPerson(match, p, P, tint = null) {
    const ctx = this.ctx;
    // Billboard vertical : hauteur projetée, jamais trop écrasée en vue plongeante.
    const F = this.figScale(P);
    if (!F) return;
    const { foot, s } = F;
    if (s < 2) return;
    const fa = this.facing3(p);
    const fd = { x: Math.cos(fa), y: Math.sin(fa), z: 0 };
    const rh = norm({ x: this.C.r.x, y: this.C.r.y, z: 0 }), fh = norm({ x: this.C.f.x, y: this.C.f.y, z: 0 });
    const side = dot(fd, rh), away = dot(fd, fh);
    const sp = Math.min(1, Math.hypot(p.pos.x - p.prev.x, p.pos.y - p.prev.y) / 0.35);
    const ph = (p.pos.x + p.pos.y) * 1.9;
    const sw = Math.sin(ph) * sp;
    const col = p.team.colors;
    const shirt = p.isGK ? (p.team.index === 0 ? '#8be04e' : '#c77dff') : col.primary;
    const trim = p.isGK ? '#1a1f2a' : col.secondary;
    const shorts = p.isGK ? '#1a1f2a' : (col.shorts || shadeHex(col.primary, -0.55));
    const look = this.lookOf(p);
    const X = foot.x, Y = foot.y;
    const pt = (dx, dy) => [X + dx * s, Y - dy * s];
    const wf = 0.6 + 0.4 * Math.abs(away);
    const lean = side * 0.06 * sp;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const limb = (a, b, w, c) => { ctx.strokeStyle = c; ctx.lineWidth = Math.max(1, w * s); ctx.beginPath(); ctx.moveTo(...pt(...a)); ctx.lineTo(...pt(...b)); ctx.stroke(); };
    // Jambes (chaussettes aux couleurs du club, chaussures sombres)
    const hipX = 0.12 * wf;
    for (const sgn of [-1, 1]) {
      const swing = sgn * sw;
      const fx = -hipX * sgn + side * 0.32 * swing, fy = Math.max(0, -swing) * 0.14 * (0.3 + Math.abs(away));
      const kx = -hipX * sgn + side * 0.16 * swing + lean, ky = 0.5;
      limb([-hipX * sgn * 0.9 + lean, 0.9], [kx, ky], 0.19, look.skin);
      limb([kx, ky], [fx, 0.12 + fy], 0.16, trim === '#ffffff' ? shirt : trim);
      limb([fx, 0.06 + fy], [fx + side * 0.12, 0.03 + fy], 0.15, '#121620');
    }
    // Short
    ctx.fillStyle = shorts;
    ctx.beginPath(); ctx.moveTo(...pt(-0.25 * wf + lean, 1.0)); ctx.lineTo(...pt(0.25 * wf + lean, 1.0)); ctx.lineTo(...pt(0.25 * wf + lean, 0.7)); ctx.lineTo(...pt(-0.25 * wf + lean, 0.7)); ctx.closePath(); ctx.fill();
    // Bras (derrière le corps quand on voit de côté)
    const shY = 1.44, shX = 0.27 * wf;
    const arm = (sgn) => { const swing = -sgn * sw; limb([sgn * shX + lean * 1.4, shY], [sgn * (shX + 0.05) + side * 0.26 * swing + lean, 1.02], 0.13, shirt); limb([sgn * (shX + 0.05) + side * 0.26 * swing + lean, 1.02], [sgn * (shX + 0.03) + side * 0.3 * swing + lean, 0.8], 0.105, look.skin); };
    const backArm = side >= 0 ? -1 : 1;
    arm(backArm);
    // Maillot (dégradé latéral : relief)
    const g = ctx.createLinearGradient(...pt(-0.25, 1.2), ...pt(0.25, 1.2));
    g.addColorStop(0, shadeHex(shirt, 0.18)); g.addColorStop(1, shadeHex(shirt, -0.22));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(...pt(-0.3 * wf + lean * 1.4, 1.5)); ctx.lineTo(...pt(0.3 * wf + lean * 1.4, 1.5));
    ctx.lineTo(...pt(0.25 * wf + lean, 0.96)); ctx.lineTo(...pt(-0.25 * wf + lean, 0.96)); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(8,12,20,0.55)'; ctx.lineWidth = Math.max(0.8, s * 0.025); ctx.stroke();
    // Col et numéro (dos visible)
    ctx.strokeStyle = trim; ctx.lineWidth = Math.max(1, s * 0.035);
    ctx.beginPath(); ctx.moveTo(...pt(-0.07 + lean * 1.4, 1.48)); ctx.lineTo(...pt(0.07 + lean * 1.4, 1.48)); ctx.stroke();
    if (away > 0.25 && s * 0.26 > 6) {
      ctx.fillStyle = trim; ctx.font = `800 ${Math.round(s * 0.26)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(p.number), ...pt(lean * 1.2, 1.24));
    }
    arm(-backArm);
    // Cou et tête
    limb([lean * 1.4, 1.48], [lean * 1.5, 1.56], 0.09, shadeHex(look.skin, -0.12));
    const [hx, hy] = pt(lean * 1.5 + side * 0.015, 1.66);
    const hr = 0.125 * s;
    ctx.fillStyle = look.skin;
    ctx.beginPath(); ctx.ellipse(hx, hy, hr * (0.92 + 0.08 * Math.abs(side)), hr * 1.12, 0, 0, Math.PI * 2); ctx.fill();
    // Cheveux : calotte orientée (le dos de la tête est couvert).
    ctx.fillStyle = look.hair;
    const style = look.hairStyle;
    if (style !== 'ras' || away > 0.3) {
      ctx.beginPath();
      if (away > 0.35) ctx.ellipse(hx, hy - hr * 0.1, hr * 1.02, hr * (style === 'long' ? 1.25 : 1.05), 0, Math.PI, Math.PI * 2.0001);
      const top = style === 'boucles' ? 1.32 : style === 'crete' ? 1.45 : 1.15;
      ctx.ellipse(hx - side * hr * 0.15, hy - hr * 0.35, hr * (style === 'crete' ? 0.4 : 1.05), hr * 0.72 * top, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      if (style === 'long' || style === 'tresses') { ctx.fillRect(hx - hr * (0.95 - side * 0.4), hy - hr * 0.3, hr * 1.9 * (away > 0.2 ? 1 : 0.35), hr * 1.25); }
    } else {
      ctx.globalAlpha = 0.45; ctx.beginPath(); ctx.ellipse(hx, hy - hr * 0.45, hr * 0.95, hr * 0.6, 0, Math.PI, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    }
    // Profil : nez du côté du regard (visage ou trois-quarts).
    if (away < 0.6 && s > 14) {
      ctx.fillStyle = shadeHex(look.skin, -0.2);
      ctx.beginPath(); ctx.arc(hx + side * hr * 0.92, hy + hr * 0.12, hr * 0.17, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    if (!tint) this.placed.push({ x: X - 0.32 * s, y: Y - 1.85 * s, w: 0.64 * s, h: 1.85 * s });
  }

  /** Repère « VOUS » au-dessus de la tête du joueur incarné. */
  drawYou(P) {
    const F = this.figScale(P);
    if (!F) return;
    const head = { x: F.foot.x, y: F.headY };
    const ctx = this.ctx;
    const bob = Math.sin(performance.now() / 300) * 2;
    const y = head.y - 6 + bob;
    ctx.save();
    ctx.font = '800 11px Inter, system-ui, sans-serif';
    const tw = ctx.measureText('VOUS').width + 12;
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, head.x - tw / 2, y - 18, tw, 16, 8); ctx.fill();
    ctx.beginPath(); ctx.moveTo(head.x - 5, y - 3); ctx.lineTo(head.x + 5, y - 3); ctx.lineTo(head.x, y + 3); ctx.fill();
    ctx.fillStyle = '#0a0e16'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('VOUS', head.x, y - 9.5);
    this.placed.push({ x: head.x - tw / 2, y: y - 18, w: tw, h: 22 });
    ctx.restore();
  }

  drawBallShadow(B) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = `rgba(0,0,0,${Math.max(0.15, 0.45 - B.z * 0.05)})`;
    if (this.polyPath(this.circleW(B.x, B.y, 0.16 + B.z * 0.03, 0, 12))) ctx.fill();
    // Repère de hauteur : fil vertical du sol au ballon.
    if (B.z > 0.35) {
      ctx.strokeStyle = 'rgba(255,226,122,0.75)'; ctx.lineWidth = 1.3; ctx.setLineDash([3, 3]);
      this.linePath([{ x: B.x, y: B.y, z: 0 }, { x: B.x, y: B.y, z: B.z }]); ctx.stroke();
    }
    ctx.restore();
  }

  /** Ballon hors du cadre : flèche au bord de l'écran, dans sa direction. */
  drawOffscreenBall(B) {
    const c = this.toCam(B);
    const q = c.z > NEAR ? this.camToScreen(c) : null;
    const m = 18;
    if (!Number.isFinite(c.z)) return;
    if (q && q.x > m && q.x < this.w - m && q.y > m && q.y < this.h - m) return;
    // Direction écran du ballon (derrière la caméra : on inverse la profondeur).
    let dx = c.x, dy = -c.y;
    if (c.z <= NEAR) { dx = c.x; dy = Math.abs(c.y) + 1; }
    else { dx = q.x - this.w / 2; dy = q.y - this.h / 2; }
    const l = Math.hypot(dx, dy) || 1;
    dx /= l; dy /= l;
    const sx = (this.w / 2 - m - 6) / Math.max(1e-3, Math.abs(dx)), sy = (this.h / 2 - m - 6) / Math.max(1e-3, Math.abs(dy));
    const t = Math.min(sx, sy);
    const x = this.w / 2 + dx * t, y = this.h / 2 + dy * t;
    const ctx = this.ctx, a = Math.atan2(dy, dx);
    ctx.save();
    ctx.translate(x, y); ctx.rotate(a);
    ctx.fillStyle = 'rgba(10,14,22,0.85)';
    ctx.beginPath(); ctx.arc(-6, 0, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffe27a';
    ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-2, -8); ctx.lineTo(-2, 8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-9, 0, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  drawBall(B) {
    const q = this.proj(B);
    if (!q) return;
    const ctx = this.ctx;
    const r = Math.max(3.2, 0.14 * q.k);
    ctx.save();
    const g = ctx.createRadialGradient(q.x - r * 0.35, q.y - r * 0.4, r * 0.1, q.x, q.y, r);
    g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#c4ccd6');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(q.x, q.y - r * 0.9, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 1; ctx.stroke();
    // Hauteur affichée quand le ballon est clairement en l'air.
    if (B.z > 1.0) {
      const t = `${B.z.toFixed(1).replace('.', ',')} m`;
      ctx.font = '800 10px Inter, system-ui, sans-serif';
      const tw = ctx.measureText(t).width + 8;
      ctx.fillStyle = 'rgba(10,14,22,0.8)';
      roundRect(ctx, q.x + r + 3, q.y - r - 14, tw, 14, 6); ctx.fill();
      ctx.fillStyle = '#ffe27a'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(t, q.x + r + 7, q.y - r - 6.5);
    }
    ctx.restore();
  }

  // ------------------------------------------------------------ surcouches
  drawLane(l) {
    const ctx = this.ctx;
    const p = l.p ?? 0.5;
    const col = l.color || (p >= 0.7 ? '110,231,160' : p >= 0.45 ? '255,226,122' : '255,122,107');
    ctx.save();
    ctx.strokeStyle = `rgba(${col},${(l.alpha ?? 0.5) + 0.1})`;
    ctx.lineWidth = (l.width || 2) + 0.5;
    ctx.setLineDash(l.dash ? [6, 5] : []);
    this.linePath([this.w3(l.from.x, l.from.y), this.w3(l.to.x, l.to.y)]); ctx.stroke();
    ctx.restore();
  }

  drawZone(z) {
    const ctx = this.ctx;
    ctx.save();
    if (z.opt && (!z.fill || z.fill === 'rgba(0,0,0,0)')) ctx.globalAlpha = 0.45;
    // Zone de pression (« ! ») : simple contour, sans aplat.
    if (z.label === '!') { z = { ...z, fill: 'rgba(0,0,0,0)', label: '', radius: (z.radius || 3) * 0.7 }; ctx.globalAlpha = 0.7; }
    ctx.fillStyle = z.fill || 'rgba(124,240,197,0.14)';
    ctx.strokeStyle = z.color || 'rgba(124,240,197,0.6)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash(z.dash === false ? [] : [5, 4]);
    let ok;
    if (z.rect) {
      const a = this.w3(z.rect.x0, z.rect.y0), b = this.w3(z.rect.x1, z.rect.y1);
      ok = this.polyPath([{ x: a.x, y: a.y, z: 0 }, { x: b.x, y: a.y, z: 0 }, { x: b.x, y: b.y, z: 0 }, { x: a.x, y: b.y, z: 0 }]);
    } else {
      const c = this.w3(z.at.x, z.at.y);
      ok = this.polyPath(this.circleW(c.x, c.y, (z.radius || 3) * (z.opt ? 0.6 : z.label === '!' ? 0.75 : 1), 0, 32));
    }
    if (ok) { ctx.fill(); ctx.stroke(); }
    if (z.label) {
      const c = z.rect ? this.w3((z.rect.x0 + z.rect.x1) / 2, (z.rect.y0 + z.rect.y1) / 2) : this.w3(z.at.x, z.at.y);
      const q = this.proj(c);
      if (q) { ctx.setLineDash([]); ctx.font = '900 12px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = z.color || '#7cf0c5'; ctx.fillText(z.label, q.x, q.y); }
    }
    ctx.restore();
  }

  /** Trajectoire : au sol (projection) puis, en l'air, l'arc réel du ballon. */
  drawPath(pa, ground) {
    if (!pa.pts || pa.pts.length < 2) return;
    const ctx = this.ctx;
    const hasZ = pa.pts.some((q) => (q.z || 0) > 0.3);
    ctx.save();
    ctx.lineCap = 'round';
    if (ground) {
      if (!hasZ) {
        ctx.strokeStyle = pa.color || 'rgba(255,255,255,0.8)'; ctx.lineWidth = (pa.width || 2) + 0.5;
        ctx.setLineDash(pa.dash ? [2, 6] : []);
        this.linePath(pa.pts.map((q) => this.w3(q.x, q.y))); ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.lineWidth = 2; ctx.setLineDash([3, 5]);
        this.linePath(pa.pts.map((q) => this.w3(q.x, q.y))); ctx.stroke();
        // Point de chute : premier point redescendu sous 0,4 m après l'apex.
        let apex = 0; pa.pts.forEach((q, i) => { if ((q.z || 0) > (pa.pts[apex].z || 0)) apex = i; });
        const land = pa.pts.slice(apex).find((q) => (q.z || 0) < 0.4) || pa.pts[pa.pts.length - 1];
        const c = this.w3(land.x, land.y);
        ctx.setLineDash([]); ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.6;
        if (this.polyPath(this.circleW(c.x, c.y, 0.9, 0, 20))) ctx.stroke();
      }
    } else if (hasZ) {
      ctx.strokeStyle = pa.color || 'rgba(255,255,255,0.85)'; ctx.lineWidth = (pa.width || 2) + 0.6;
      ctx.setLineDash(pa.dash ? [2, 6] : []);
      this.linePath(pa.pts.map((q) => this.w3(q.x, q.y, q.z || 0))); ctx.stroke();
    }
    ctx.restore();
  }

  drawArrow(a) {
    const ctx = this.ctx;
    const A = this.w3(a.from.x, a.from.y), B = this.w3(a.to.x, a.to.y);
    const dx = B.x - A.x, dy = B.y - A.y, l = Math.hypot(dx, dy) || 1;
    const ux = dx / l, uy = dy / l;
    const hl = Math.min(1.8, l * 0.4), hw = 0.85;
    ctx.save();
    if (a.alpha != null) ctx.globalAlpha = a.alpha;
    ctx.strokeStyle = a.color || '#fff'; ctx.fillStyle = a.color || '#fff';
    ctx.lineWidth = (a.width || 2.5) + 0.8; ctx.lineCap = 'round';
    if (a.dash) ctx.setLineDash([7, 6]);
    // Ombre portée légère : la flèche se lit sur la pelouse claire.
    this.linePath([A, { x: B.x - ux * hl, y: B.y - uy * hl, z: 0 }]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (this.polyPath([{ x: B.x, y: B.y, z: 0 }, { x: B.x - ux * hl - uy * hw, y: B.y - uy * hl + ux * hw, z: 0 }, { x: B.x - ux * hl + uy * hw, y: B.y - uy * hl - ux * hw, z: 0 }])) ctx.fill();
    ctx.restore();
  }

  drawArrowLabel(a) {
    if (!a.label) return;
    const q = this.proj(this.w3(a.to.x, a.to.y));
    if (!q) return;
    const ctx = this.ctx;
    ctx.save();
    if (a.alpha != null) ctx.globalAlpha = Math.max(0.35, a.alpha);
    ctx.font = '900 13px Inter, system-ui, sans-serif';
    const tw = Math.max(22, ctx.measureText(a.label).width + 12);
    const r = this.placeLabel(q.x, q.y, tw, 20, 8);
    ctx.fillStyle = a.color || '#fff';
    roundRect(ctx, r.x, r.y, tw, 20, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(10,14,22,0.7)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#0a0e16'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(a.label, r.x + tw / 2, r.y + 10.5);
    ctx.restore();
  }

  drawRing(r) {
    const ctx = this.ctx;
    const c = this.w3(r.at.x, r.at.y);
    ctx.save();
    ctx.strokeStyle = r.color || '#ff6b6b'; ctx.lineWidth = 2; ctx.setLineDash([3, 3]);
    if (this.polyPath(this.circleW(c.x, c.y, r.radius || 2, 0, 24))) ctx.stroke();
    ctx.restore();
  }

  drawOffside(match) {
    const t = match.teams[this.viewTeam];
    const u = t.tac.lineU;
    const ctx = this.ctx;
    ctx.save(); ctx.setLineDash([5, 6]); ctx.strokeStyle = 'rgba(120,200,255,0.45)'; ctx.lineWidth = 1.5;
    this.linePath([{ x: u, y: 0, z: 0 }, { x: u, y: W, z: 0 }]); ctx.stroke(); ctx.restore();
  }

  drawMarker(mk) {
    const q = this.proj(this.w3(mk.at.x, mk.at.y));
    if (!q) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = mk.color || '#ffe27a'; ctx.strokeStyle = 'rgba(10,14,22,0.9)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(q.x, q.y, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#0a0e16'; ctx.font = '900 11px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(mk.label, q.x, q.y + 0.5);
    this.placed.push({ x: q.x - 11, y: q.y - 11, w: 22, h: 22 });
    ctx.restore();
  }

  drawTag(t) {
    const F = this.figScale(this.w3(t.at.x, t.at.y));
    if (!F) return;
    const q = { x: F.foot.x, y: F.headY + 14 };
    const ctx = this.ctx;
    ctx.save();
    ctx.font = '700 11px Inter, system-ui, sans-serif';
    const tw = ctx.measureText(t.text).width + 10;
    const r = this.placeLabel(q.x, q.y - 20, tw, 17, 0);
    ctx.fillStyle = t.bg || 'rgba(10,14,22,0.82)';
    roundRect(ctx, r.x, r.y, tw, 17, 8); ctx.fill();
    if (t.edge) { ctx.strokeStyle = t.edge; ctx.lineWidth = 1.5; ctx.stroke(); }
    ctx.fillStyle = t.color || '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(t.text, r.x + tw / 2, r.y + 9);
    ctx.restore();
  }

  placeLabel(x, y, w, h, gap = 10) {
    const cands = [[0, -gap - h], [0, gap], [gap + w / 2 + 4, -h / 2], [-gap - w / 2 - 4, -h / 2], [0, -2 * gap - 2 * h], [0, gap + h + 2]];
    let best = null, bestO = Infinity;
    for (const [dx, dy] of cands) {
      const r = { x: x + dx - w / 2, y: y + dy, w, h };
      let o = 0;
      for (const q of this.placed) {
        const ix = Math.max(0, Math.min(r.x + r.w, q.x + q.w) - Math.max(r.x, q.x));
        const iy = Math.max(0, Math.min(r.y + r.h, q.y + q.h) - Math.max(r.y, q.y));
        o += ix * iy;
      }
      if (r.x < 2 || r.x + r.w > this.w - 2 || r.y < 2 || r.y + r.h > this.h - 2) o += w * h * 0.5;
      if (o < bestO) { bestO = o; best = r; }
      if (o === 0) break;
    }
    this.placed.push(best);
    return best;
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function shadeHex(hex, k) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const t = k < 0 ? 0 : 255, a = Math.abs(k);
  r = Math.round(r + (t - r) * a); g = Math.round(g + (t - g) * a); b = Math.round(b + (t - b) * a);
  return `rgb(${r},${g},${b})`;
}
