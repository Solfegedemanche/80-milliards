// Rendu Canvas 2D du terrain, des joueurs et du ballon.
// Orientation automatique : paysage (attaque vers la droite) sur ordinateur,
// portrait (attaque vers le haut) sur smartphone. La vue est toujours celle
// de l'équipe du joueur humain : son latéral gauche est donc toujours à gauche
// de l'écran en portrait, en haut en paysage.
import { PITCH } from '../core/constants.js';

export class PitchRenderer {
  constructor(canvas, { viewTeam = 0, highlightId = null } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.viewTeam = viewTeam;
    this.highlightId = highlightId;
    this.portrait = false;
    this.overlay = null;   // {arrows:[{from,to,color,dash,label}], rings:[...]}
    this.flash = null;
    // Fenêtre de longueur affichée (repère de l'équipe vue) : tout le terrain
    // par défaut ; les ateliers (V1) zooment sur la zone de l'action.
    this.u0 = 0; this.u1 = PITCH.L; this.v0 = 0;
    this.resize();
  }

  resize() {
    const c = this.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const r = c.getBoundingClientRect();
    const w = Math.max(10, r.width), h = Math.max(10, r.height);
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    this.dpr = dpr;
    this.w = w; this.h = h;
    this.portrait = h > w * 1.05;
    const margin = 3.5; // mètres autour du terrain
    const lenPx = this.portrait ? h : w;
    const widPx = this.portrait ? w : h;
    if (this.win) {
      // Fenêtre (ateliers, V1.1) : zoom sur la zone utile dans les deux sens,
      // puis élargie pour remplir l'écran sans trop sortir du terrain.
      const w0 = this.win;
      const m = 2;
      this.s = Math.min(lenPx / (w0.u1 - w0.u0 + m * 2), widPx / (w0.v1 - w0.v0 + m * 2));
      const L = lenPx / this.s, Wd = widPx / this.s;
      const fitRange = (c, size, lo, hi) => {
        if (size >= hi - lo) return [(lo + hi) / 2 - size / 2, (lo + hi) / 2 + size / 2];
        let a = c - size / 2, b = c + size / 2;
        if (a < lo) { b += lo - a; a = lo; }
        if (b > hi) { a -= b - hi; b = hi; }
        return [a, b];
      };
      [this.u0, this.u1] = fitRange((w0.u0 + w0.u1) / 2, L, -3, PITCH.L + 3);
      [this.v0, this.v1] = fitRange((w0.v0 + w0.v1) / 2, Wd, -3, PITCH.W + 3);
      this.ox = 0; this.oy = 0;
      return;
    }
    this.u0 = 0; this.u1 = PITCH.L; this.v0 = 0;
    const len = PITCH.L;
    this.s = Math.min(lenPx / (len + margin * 2), widPx / (PITCH.W + margin * 2));
    const fieldL = len * this.s, fieldW = PITCH.W * this.s;
    if (this.portrait) { this.ox = (w - fieldW) / 2; this.oy = (h - fieldL) / 2; }
    else { this.ox = (w - fieldL) / 2; this.oy = (h - fieldW) / 2; }
  }

  /** Repère monde → repère de l'équipe vue → écran. */
  project(match, x, y) {
    const dir = match.teams[this.viewTeam].dir;
    const u = dir > 0 ? x : PITCH.L - x;
    const v = dir > 0 ? y : PITCH.W - y;
    if (this.portrait) return { x: this.ox + (v - this.v0) * this.s, y: this.oy + (this.u1 - u) * this.s };
    return { x: this.ox + (u - this.u0) * this.s, y: this.oy + (v - this.v0) * this.s };
  }

  /** Limite l'affichage à la bande [u0, u1] du terrain (repère de l'équipe vue). */
  setWindow(u0 = 0, u1 = PITCH.L, v0 = 0, v1 = PITCH.W) {
    this.win = { u0, u1, v0, v1 };
    this.resize();
  }

  /** Écran → monde (pour les interactions). */
  unproject(match, sx, sy) {
    const dir = match.teams[this.viewTeam].dir;
    let u, v;
    if (this.portrait) { v = (sx - this.ox) / this.s + this.v0; u = this.u1 - (sy - this.oy) / this.s; }
    else { u = (sx - this.ox) / this.s + this.u0; v = (sy - this.oy) / this.s + this.v0; }
    return dir > 0 ? { x: u, y: v } : { x: PITCH.L - u, y: PITCH.W - v };
  }

  // Dessine dans le repère vue (u, v) via une fonction de projection locale.
  pv(u, v) {
    if (this.portrait) return { x: this.ox + (v - this.v0) * this.s, y: this.oy + (this.u1 - u) * this.s };
    return { x: this.ox + (u - this.u0) * this.s, y: this.oy + (v - this.v0) * this.s };
  }

  drawPitch() {
    const ctx = this.ctx, s = this.s;
    const { L, W } = PITCH;
    ctx.save();
    // Fond
    const bg = ctx.createLinearGradient(0, 0, 0, this.h);
    bg.addColorStop(0, '#0d3b24');
    bg.addColorStop(1, '#0a2e1c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.w, this.h);
    // Bandes de tonte
    const n = 14;
    for (let i = 0; i < n; i++) {
      const a = this.pv((L / n) * i, 0), b = this.pv((L / n) * (i + 1), W);
      ctx.fillStyle = i % 2 ? '#1f7a45' : '#22844b';
      ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    }
    // Vignettage léger
    const vg = ctx.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.2, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.28)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, this.w, this.h);

    ctx.strokeStyle = 'rgba(255,255,255,0.82)';
    ctx.lineWidth = Math.max(1, s * 0.12);
    const line = (pts) => { ctx.beginPath(); pts.forEach((p, i) => { const q = this.pv(p[0], p[1]); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); }); ctx.stroke(); };
    line([[0, 0], [L, 0], [L, W], [0, W], [0, 0]]);
    line([[L / 2, 0], [L / 2, W]]);
    const c = this.pv(L / 2, W / 2);
    ctx.beginPath(); ctx.arc(c.x, c.y, PITCH.centerR * s, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.arc(c.x, c.y, Math.max(1.5, s * 0.25), 0, Math.PI * 2); ctx.fill();
    for (const end of [0, L]) {
      const sg = end === 0 ? 1 : -1;
      const by = (W - PITCH.boxW) / 2, sy = (W - PITCH.sixW) / 2;
      line([[end, by], [end + sg * PITCH.boxL, by], [end + sg * PITCH.boxL, W - by], [end, W - by]]);
      line([[end, sy], [end + sg * PITCH.sixL, sy], [end + sg * PITCH.sixL, W - sy], [end, W - sy]]);
      const ps = this.pv(end + sg * PITCH.penSpot, W / 2);
      ctx.beginPath(); ctx.arc(ps.x, ps.y, Math.max(1.5, s * 0.22), 0, Math.PI * 2); ctx.fill();
      // Arc de surface
      ctx.beginPath();
      const steps = 24;
      let started = false;
      for (let i = 0; i <= steps; i++) {
        const a = -Math.PI / 2 + (Math.PI * i) / steps;
        const u = end + sg * (PITCH.penSpot + Math.cos(a) * PITCH.centerR);
        const v = W / 2 + Math.sin(a) * PITCH.centerR;
        if (sg * (u - end) < PITCH.boxL) { started = false; continue; }
        const q = this.pv(u, v);
        if (!started) { ctx.moveTo(q.x, q.y); started = true; } else ctx.lineTo(q.x, q.y);
      }
      ctx.stroke();
      // But
      const g1 = this.pv(end - sg * 1.6, W / 2 - PITCH.goalW / 2), g2 = this.pv(end, W / 2 + PITCH.goalW / 2);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(Math.min(g1.x, g2.x), Math.min(g1.y, g2.y), Math.abs(g2.x - g1.x), Math.abs(g2.y - g1.y));
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.strokeRect(Math.min(g1.x, g2.x), Math.min(g1.y, g2.y), Math.abs(g2.x - g1.x), Math.abs(g2.y - g1.y));
      ctx.strokeStyle = 'rgba(255,255,255,0.82)';
    }
    // Arcs de coin
    for (const [cu, cv, a0] of [[0, 0, 0], [L, 0, Math.PI / 2], [L, W, Math.PI], [0, W, -Math.PI / 2]]) {
      const q = this.pv(cu, cv);
      ctx.beginPath(); ctx.arc(q.x, q.y, s * 1, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  draw(match, alpha = 1) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawPitch();
    // Ligne de hors-jeu de la défense adverse (discrète)
    if (this.overlay?.showLines) this.drawLines(match);
    // V1.1 : zones tactiques et trajectoires sous les joueurs.
    if (this.overlay?.zones) for (const z of this.overlay.zones) this.drawZone(match, z);
    if (this.overlay?.paths) for (const pa of this.overlay.paths) this.drawPath(match, pa);
    if (this.overlay?.arrows) for (const a of this.overlay.arrows) this.drawArrow(match, a);
    const lerp = (p) => ({ x: p.prev.x + (p.pos.x - p.prev.x) * alpha, y: p.prev.y + (p.pos.y - p.prev.y) * alpha });
    const players = [];
    for (const t of match.teams) for (const p of t.players) if (!p.sentOff) players.push(p);
    // Ombres et corps
    // Mise en évidence (V0.2) : halo discret sous les joueurs concernés,
    // légère atténuation des autres, ballon souligné.
    const focus = this.overlay?.focus || null;
    if (focus) for (const p of players) if (focus.ids.has(p.id)) this.drawHalo(match, lerp(p), focus.k, p.id === focus.human);
    for (const p of players) {
      const dim = focus && !focus.ids.has(p.id) && p.id !== this.highlightId;
      if (dim) { this.ctx.save(); this.ctx.globalAlpha = 1 - 0.38 * focus.k; }
      this.drawPlayer(match, p, lerp(p));
      if (dim) this.ctx.restore();
    }
    if (focus?.ball) this.drawBallHalo(match, alpha, focus.k);
    this.drawBall(match, alpha);
    if (this.overlay?.rings) for (const r of this.overlay.rings) this.drawRing(match, r);
    if (this.overlay?.tags) for (const t of this.overlay.tags) this.drawTag(match, t);
  }

  /** Zone tactique : disque ou rectangle translucide (repère monde), avec étiquette. */
  drawZone(match, z) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = z.fill || 'rgba(124,240,197,0.14)';
    ctx.strokeStyle = z.color || 'rgba(124,240,197,0.6)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash(z.dash === false ? [] : [4, 4]);
    let lx, ly;
    if (z.rect) {
      const a = this.project(match, z.rect.x0, z.rect.y0), b = this.project(match, z.rect.x1, z.rect.y1);
      const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
      ctx.beginPath(); ctx.rect(x, y, w, h); ctx.fill(); ctx.stroke();
      lx = x + w / 2; ly = y + h / 2;
    } else {
      const q = this.project(match, z.at.x, z.at.y);
      ctx.beginPath(); ctx.arc(q.x, q.y, (z.radius || 3) * this.s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      lx = q.x; ly = q.y;
    }
    if (z.label) {
      ctx.setLineDash([]);
      ctx.font = '800 11px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = z.color || '#7cf0c5';
      ctx.fillText(z.label, lx, ly);
    }
    ctx.restore();
  }

  /** Trajectoire (ballon, course) : polyligne du repère monde. */
  drawPath(match, pa) {
    if (!pa.pts || pa.pts.length < 2) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = pa.color || 'rgba(255,255,255,0.8)';
    ctx.lineWidth = pa.width || 2;
    ctx.setLineDash(pa.dash ? [2, 5] : []);
    ctx.lineCap = 'round';
    ctx.beginPath();
    pa.pts.forEach((pt, i) => { const q = this.project(match, pt.x, pt.y); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); });
    ctx.stroke();
    const last = this.project(match, pa.pts[pa.pts.length - 1].x, pa.pts[pa.pts.length - 1].y);
    ctx.setLineDash([]);
    ctx.fillStyle = pa.color || '#fff';
    ctx.beginPath(); ctx.arc(last.x, last.y, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  /** Étiquette de joueur (nom, rôle dans l'action). */
  drawTag(match, t) {
    const ctx = this.ctx;
    const q = this.project(match, t.at.x, t.at.y);
    ctx.save();
    ctx.font = '700 10.5px Inter, system-ui, sans-serif';
    const tw = ctx.measureText(t.text).width + 10;
    const y = q.y + Math.max(9, this.s * 1.2) + 2;
    ctx.fillStyle = t.bg || 'rgba(10,14,22,0.82)';
    roundRect(ctx, q.x - tw / 2, y, tw, 16, 7); ctx.fill();
    ctx.fillStyle = t.color || '#fff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(t.text, q.x, y + 8.5);
    ctx.restore();
  }

  drawLines(match) {
    const ctx = this.ctx;
    const t = match.teams[this.viewTeam];
    const lineU = t.tac.lineU;
    const a = this.pv(lineU, 0), b = this.pv(lineU, PITCH.W);
    ctx.save();
    ctx.setLineDash([4, 6]);
    ctx.strokeStyle = 'rgba(120,200,255,0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.restore();
  }

  drawPlayer(match, p, pos) {
    const ctx = this.ctx, s = this.s;
    const q = this.project(match, pos.x, pos.y);
    const r = Math.max(5, s * 0.95);
    const col = p.team.colors;
    const isHuman = p.id === this.highlightId;
    ctx.save();
    // Ombre
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath(); ctx.ellipse(q.x + r * 0.25, q.y + r * 0.35, r * 1.0, r * 0.7, 0, 0, Math.PI * 2); ctx.fill();
    if (isHuman) {
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 260);
      ctx.strokeStyle = `rgba(255,255,255,${0.55 + pulse * 0.4})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(q.x, q.y, r * (1.7 + pulse * 0.25), 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath(); ctx.arc(q.x, q.y, r * 1.7, 0, Math.PI * 2); ctx.fill();
    }
    // Direction du regard
    const dir = match.teams[this.viewTeam].dir;
    let fa = p.facing;
    if (dir < 0) fa += Math.PI;
    const fx = Math.cos(fa), fy = Math.sin(fa);
    const sx = this.portrait ? fy : fx, sy = this.portrait ? -fx : fy;
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.moveTo(q.x + sx * r * 1.55, q.y + sy * r * 1.55);
    ctx.lineTo(q.x - sy * r * 0.55 + sx * r * 0.9, q.y + sx * r * 0.55 + sy * r * 0.9);
    ctx.lineTo(q.x + sy * r * 0.55 + sx * r * 0.9, q.y - sx * r * 0.55 + sy * r * 0.9);
    ctx.fill();
    // Corps
    const g = ctx.createRadialGradient(q.x - r * 0.35, q.y - r * 0.35, r * 0.2, q.x, q.y, r);
    g.addColorStop(0, lighten(p.isGK ? gkColor(p) : col.primary, 0.25));
    g.addColorStop(1, p.isGK ? gkColor(p) : col.primary);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = Math.max(1.2, r * 0.2);
    ctx.strokeStyle = p.stunUntil > match.time ? '#ff5a5a' : col.secondary;
    ctx.stroke();
    // Numéro
    ctx.fillStyle = p.isGK ? '#111' : col.text;
    ctx.font = `700 ${Math.max(7, r * 1.05)}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(p.number), q.x, q.y + 0.5);
    if (isHuman) {
      const label = 'VOUS';
      ctx.font = `800 ${Math.max(9, r * 0.95)}px Inter, system-ui, sans-serif`;
      const tw = ctx.measureText(label).width + 10;
      ctx.fillStyle = 'rgba(10,14,22,0.85)';
      roundRect(ctx, q.x - tw / 2, q.y - r * 3.4 - 8, tw, 16, 8); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText(label, q.x, q.y - r * 3.4);
    }
    if (p.yellow && !p.sentOff) {
      ctx.fillStyle = '#ffd400';
      ctx.fillRect(q.x + r * 0.7, q.y - r * 1.3, r * 0.5, r * 0.7);
    }
    ctx.restore();
  }

  drawHalo(match, pos, k, isHuman) {
    const ctx = this.ctx;
    const q = this.project(match, pos.x, pos.y);
    const r = Math.max(5, this.s * 0.95) * 2.6;
    const g = ctx.createRadialGradient(q.x, q.y, r * 0.2, q.x, q.y, r);
    const c = isHuman ? '124,240,197' : '255,226,122';
    g.addColorStop(0, `rgba(${c},${0.34 * k})`);
    g.addColorStop(1, `rgba(${c},0)`);
    ctx.save();
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  drawBallHalo(match, alpha, k) {
    const ctx = this.ctx, b = match.ball;
    const x = b.prev.x + (b.x - b.prev.x) * alpha, y = b.prev.y + (b.y - b.prev.y) * alpha;
    const q = this.project(match, x, y);
    const r = Math.max(6, this.s * 1.3);
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${0.55 * k})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  drawBall(match, alpha) {
    const ctx = this.ctx, s = this.s, b = match.ball;
    const x = b.prev.x + (b.x - b.prev.x) * alpha;
    const y = b.prev.y + (b.y - b.prev.y) * alpha;
    const z = (b.prev.z ?? 0) + ((b.z ?? 0) - (b.prev.z ?? 0)) * alpha;
    const q = this.project(match, x, y);
    const r = Math.max(3, s * 0.42) * (1 + z * 0.09);
    ctx.save();
    ctx.fillStyle = `rgba(0,0,0,${Math.max(0.12, 0.4 - z * 0.04)})`;
    ctx.beginPath(); ctx.ellipse(q.x + z * s * 0.35, q.y + z * s * 0.45, r * 0.9, r * 0.6, 0, 0, Math.PI * 2); ctx.fill();
    const g = ctx.createRadialGradient(q.x - r * 0.4, q.y - r * 0.4 - z * s * 0.2, r * 0.1, q.x, q.y - z * s * 0.2, r);
    g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#cfd6df');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(q.x, q.y - z * s * 0.2, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
  }

  drawArrow(match, a) {
    const ctx = this.ctx;
    const p = this.project(match, a.from.x, a.from.y), q = this.project(match, a.to.x, a.to.y);
    ctx.save();
    if (a.alpha != null) ctx.globalAlpha = a.alpha;
    ctx.strokeStyle = a.color || 'rgba(255,255,255,0.9)';
    ctx.fillStyle = a.color || 'rgba(255,255,255,0.9)';
    ctx.lineWidth = a.width || 2.5;
    if (a.dash) ctx.setLineDash([6, 5]);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    ctx.setLineDash([]);
    const ang = Math.atan2(q.y - p.y, q.x - p.x);
    const h = 9;
    ctx.beginPath();
    ctx.moveTo(q.x, q.y);
    ctx.lineTo(q.x - Math.cos(ang - 0.45) * h, q.y - Math.sin(ang - 0.45) * h);
    ctx.lineTo(q.x - Math.cos(ang + 0.45) * h, q.y - Math.sin(ang + 0.45) * h);
    ctx.fill();
    if (a.label) {
      ctx.font = '700 11px Inter, system-ui, sans-serif';
      const tw = ctx.measureText(a.label).width + 10;
      ctx.fillStyle = 'rgba(10,14,22,0.85)';
      roundRect(ctx, q.x - tw / 2, q.y - 24, tw, 17, 8); ctx.fill();
      ctx.fillStyle = a.color || '#fff';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(a.label, q.x, q.y - 15.5);
    }
    ctx.restore();
  }

  drawRing(match, r) {
    const ctx = this.ctx;
    const q = this.project(match, r.at.x, r.at.y);
    ctx.save();
    ctx.strokeStyle = r.color || '#ff6b6b';
    ctx.lineWidth = 2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.arc(q.x, q.y, (r.radius || 2) * this.s, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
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

function gkColor(p) { return p.team.index === 0 ? '#8be04e' : '#c77dff'; }

function lighten(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  r = Math.round(r + (255 - r) * k); g = Math.round(g + (255 - g) * k); b = Math.round(b + (255 - b) * k);
  return `rgb(${r},${g},${b})`;
}
