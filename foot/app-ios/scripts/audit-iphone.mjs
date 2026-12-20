// Audit de l'interface de l'application iOS, en émulation (Chromium) :
//   node scripts/audit-iphone.mjs [url du dossier www] [dossier de sortie] [appareil]
//
// Simule l'application : plein écran (pas de barres Safari), zones de
// sécurité réelles de chaque iPhone en paysage (encoche / Dynamic Island,
// indicateur d'accueil), pont natif Capacitor factice (préférences, fichiers,
// partage). Parcourt les écrans du jeu et relève :
//   - débordement horizontal de la page ;
//   - commandes qui empiètent sur les zones de sécurité ;
//   - textes coupés dans les tuiles ;
//   - commandes qui se chevauchent ;
//   - libellés de navigation affichés en double ;
//   - erreurs JavaScript.
// Ce n'est PAS un test sur iPhone : seulement une émulation de ses dimensions.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require.resolve('playwright', { paths: [process.cwd(), '/usr/lib/node_modules', '/usr/local/lib/node_modules'] }))); }

const BASE = process.argv[2] || 'http://127.0.0.1:8765/foot/app-ios/www/';
const OUT = (process.argv[3] || 'audit-out') + '/';
const ONLY = process.argv[4];
mkdirSync(OUT, { recursive: true });

// Surfaces CSS en paysage, application plein écran, et zones de sécurité
// (gauche / droite / bas) en paysage. Valeurs publiques des appareils.
export const IPHONES = [
  { id: 'iphone-se', label: 'iPhone SE (2e/3e gén.)', w: 667, h: 375, l: 0, r: 0, b: 0 },
  { id: 'iphone-13-mini', label: 'iPhone 12/13 mini', w: 812, h: 375, l: 50, r: 50, b: 21 },
  { id: 'iphone-13', label: 'iPhone 12/13/14', w: 844, h: 390, l: 47, r: 47, b: 21 },
  { id: 'iphone-15', label: 'iPhone 14 Pro/15/16', w: 852, h: 393, l: 59, r: 59, b: 21 },
  { id: 'iphone-16-pro', label: 'iPhone 16 Pro', w: 874, h: 402, l: 62, r: 62, b: 21 },
  { id: 'iphone-pro-max', label: 'iPhone Plus / Pro Max', w: 932, h: 430, l: 59, r: 59, b: 21 },
];
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

// Pont natif factice (préférences en mémoire, fichiers et partage journalisés).
const FAKE_BRIDGE = () => {
  let prefs = new Map();
  try { prefs = new Map(JSON.parse(sessionStorage.getItem('__prefs') || '[]')); } catch { /* page vide */ }
  const keep = () => { try { sessionStorage.setItem('__prefs', JSON.stringify([...prefs])); } catch { /* rien */ } };
  window.__nativeCalls = [];
  window.Capacitor = {
    isNativePlatform: () => true,
    getPlatform: () => 'ios',
    nativePromise: async (plugin, method, o = {}) => {
      window.__nativeCalls.push(`${plugin}.${method}`);
      if (plugin === 'Preferences') {
        if (method === 'set') { prefs.set(o.key, o.value); keep(); return {}; }
        if (method === 'remove') { prefs.delete(o.key); keep(); return {}; }
        if (method === 'get') return { value: prefs.has(o.key) ? prefs.get(o.key) : null };
        if (method === 'keys') return { keys: [...prefs.keys()] };
      }
      if (plugin === 'Filesystem' && method === 'writeFile') { window.__lastExport = o.data; return { uri: `file:///Documents/${o.path}` }; }
      if (plugin === 'Share') return {};
      throw new Error(`${plugin}.${method} non simulé`);
    },
  };
};

// Contrôles de mise en page, exécutés dans la page.
const AUDIT = ({ l, r, b }) => {
  const W = innerWidth, H = innerHeight;
  const vis = (el) => { const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false; const q = el.getBoundingClientRect(); return q.width > 1 && q.height > 1; };
  const name = (el) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${[...el.classList].slice(0, 2).map((c) => '.' + c).join('')}${el.textContent ? ` « ${el.textContent.trim().replace(/\s+/g, ' ').slice(0, 28)} »` : ''}`;
  const clippedBy = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(s.overflowY + s.overflowX)) return p; } return null; };
  const fixedAnc = (el) => { for (let p = el; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.position === 'fixed' || s.position === 'sticky') return true; } return false; };
  const res = { overflowX: document.documentElement.scrollWidth > W + 1, safe: [], clipped: [], overlap: [], dupNav: [] };
  const screen = document.querySelector('.screen.active') || document.body;
  const ctrls = [...document.querySelectorAll('button, a[href], input, select, [role="button"]')].filter((el) => vis(el) && (screen.contains(el) || fixedAnc(el)));
  for (const el of ctrls) {
    const q = el.getBoundingClientRect();
    // Hors de l'écran (défilé) : ignoré, sauf barres fixes.
    const onScreen = q.bottom > 0 && q.top < H && q.right > 0 && q.left < W;
    if (!onScreen) continue;
    const c = clippedBy(el);
    let vl = q.left, vr = q.right;
    if (c) {
      const cq = c.getBoundingClientRect();
      if (q.bottom <= cq.top || q.top >= cq.bottom || q.right <= cq.left || q.left >= cq.right) continue;
      // Rangée défilante (puces, onglets) : seule la partie visible compte.
      vl = Math.max(vl, cq.left); vr = Math.min(vr, cq.right);
    }
    if (vl < l - 1 || vr > W - r + 1) res.safe.push(`${name(el)} x=${Math.round(q.left)}..${Math.round(q.right)}`);
    else if (b && q.bottom > H - b + 1 && (fixedAnc(el) || !c)) res.safe.push(`${name(el)} bas=${Math.round(q.bottom)} (indicateur d'accueil)`);
  }
  // Chevauchements entre commandes (ni parent ni enfant l'une de l'autre).
  const boxes = ctrls.map((el) => [el, el.getBoundingClientRect()]).filter(([, q]) => q.bottom > 0 && q.top < H);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [a, qa] = boxes[i], [c, qc] = boxes[j];
    if (a.contains(c) || c.contains(a)) continue;
    // Volet ou fenêtre posé au-dessus de l'écran : superposition voulue, pas un chevauchement.
    const layer = (el) => el.closest('#sheet, .sheet, .modal, [role="dialog"]');
    if (layer(a) !== layer(c)) continue;
    const ox = Math.min(qa.right, qc.right) - Math.max(qa.left, qc.left), oy = Math.min(qa.bottom, qc.bottom) - Math.max(qa.top, qc.top);
    if (ox > 4 && oy > 4) {
      // Masqué par un conteneur défilant : ce qui est hors de sa zone ne compte pas.
      const ca = clippedBy(a), cc = clippedBy(c);
      const inside = (q, k) => { if (!k) return true; const z = k.getBoundingClientRect(); return q.top >= z.top - 1 && q.bottom <= z.bottom + 1; };
      if (!inside(qa, ca) || !inside(qc, cc)) continue;
      res.overlap.push(`${name(a)} ↔ ${name(c)}`);
    }
  }
  // Textes coupés dans les tuiles et cartes.
  for (const el of screen.querySelectorAll('.tile .t-h, .tile .t-s, .tile .t-k, .tile b, .g-title b, .g-title small, .opt b, .vsw button, .g-nav button, .chip, .g-btn')) {
    if (!vis(el)) continue;
    const s = getComputedStyle(el);
    const cut = (el.scrollWidth > el.clientWidth + 2 && s.overflowX !== 'visible') || (el.scrollHeight > el.clientHeight + 2 && s.overflowY !== 'visible') || (s.webkitLineClamp && s.webkitLineClamp !== 'none' && el.scrollHeight > el.clientHeight + 2);
    if (cut) res.clipped.push(name(el));
    // Coupé par la tuile elle-même (texte qui sort du cadre visible).
    const tile = el.closest('.tile');
    if (tile && getComputedStyle(tile).overflow !== 'visible') { const q = el.getBoundingClientRect(), t = tile.getBoundingClientRect(); if (q.bottom > t.bottom + 2 || q.right > t.right + 2) res.clipped.push(`${name(el)} (sort de la tuile)`); }
  }
  // Libellés de navigation en double (libellé long et court visibles ensemble, ou texte répété).
  for (const btn of document.querySelectorAll('.g-nav button, nav button')) {
    if (!vis(btn)) continue;
    const parts = [...btn.querySelectorAll('em, span')].filter(vis).map((e) => e.textContent.trim().toLowerCase()).filter(Boolean);
    const nl = btn.querySelector('.nl'), ns = btn.querySelector('.ns');
    if ((nl && ns && vis(nl) && vis(ns)) || new Set(parts).size < parts.length) res.dupNav.push(btn.innerText.replace(/\s+/g, ' ').trim());
  }
  for (const k of ['safe', 'clipped', 'overlap', 'dupNav']) res[k] = [...new Set(res[k])].slice(0, 12);
  return res;
};

const browser = await chromium.launch();
const report = { base: BASE, date: new Date().toISOString(), devices: {} };
const errors = [];
for (const d of IPHONES) {
  if (ONLY && d.id !== ONLY) continue;
  const ctx = await browser.newContext({ viewport: { width: d.w, height: d.h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA });
  await ctx.addInitScript(FAKE_BRIDGE);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left: d.l, right: d.r, bottom: d.b } });
  page.on('pageerror', (e) => errors.push(`${d.id} : ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${d.id} console : ${m.text()}`); });
  const rep = {};
  report.devices[d.id] = { label: d.label, size: `${d.w}×${d.h}`, insets: { l: d.l, r: d.r, b: d.b }, screens: rep };
  const shot = (n) => page.screenshot({ path: `${OUT}${d.id}-${n}.png` });
  const audit = async (n) => { rep[n] = await page.evaluate(AUDIT, d); await shot(n); };
  const click = async (sel) => { await page.waitForSelector(sel, { timeout: 30000 }); await page.click(sel); };
  try {
    await page.goto(BASE); await page.waitForSelector('#home .tile');
    rep.native = await page.evaluate(() => ({ cls: document.documentElement.className, rotateShown: getComputedStyle(document.getElementById('rotate')).display !== 'none', installHint: !!document.querySelector('.install-hint') }));
    await audit('01-accueil-vide');
    await click('#hNew'); await page.waitForTimeout(300); await audit('02-creation-1');
    for (let k = 2; k <= 4; k++) { const next = await page.$('#wNext'); if (!next) break; await page.fill('#fFirst', 'Ilan').catch(() => {}); await page.fill('#fLast', 'Ferrand').catch(() => {}); await next.click(); await page.waitForTimeout(300); await audit(`02-creation-${k}`); }
    // Carrière de démonstration (comme une carrière importée du navigateur).
    await page.evaluate(async () => {
      const { createRng } = await import('./src/core/rng.js');
      const { randomProfile } = await import('./src/career/player.js');
      const { newCareer, confirmProfile } = await import('./src/career/career.js');
      const { saveCareer } = await import('./src/career/save.js');
      let c = newCareer('libre');
      c = confirmProfile(c, { ...randomProfile(createRng(31), 'ST'), firstName: 'Ilan', lastName: 'Ferrand' }, 5);
      c = { ...c, stage: 'signed', detection: { ...c.detection, phase: 'done' }, signed: { academyId: 'hautepierre', status: 'offre', contract: 'Convention de formation', playingLabel: 'À gagner', season: 1, week: 1 } };
      saveCareer('z1', c, window.__career.storage());
      let c2 = newCareer('libre');
      c2 = confirmProfile(c2, { ...randomProfile(createRng(8), 'GK'), firstName: 'Maëlys-Antoinette', lastName: 'Delacroix-Vasseur' }, 5);
      saveCareer('z2', c2, window.__career.storage());
    });
    await page.goto(BASE); await page.waitForSelector('#home .tile'); await page.waitForTimeout(300);
    await audit('03-accueil');
    // Export (pont simulé) puis vérification du contenu exporté.
    await click('#hExport'); await page.waitForTimeout(400);
    rep.export = await page.evaluate(() => { try { const d = JSON.parse(window.__lastExport || 'null'); return { calls: window.__nativeCalls.filter((c) => !c.startsWith('Preferences')), careers: d?.careers?.length || 0 }; } catch { return null; } });
    await click('[data-open="z1"]');
    await page.waitForSelector('#academy.active'); await page.waitForTimeout(300); await audit('04-arrivee'); await click('#aStart');
    await page.waitForSelector('#season.active'); await page.waitForTimeout(600);
    await audit('05-accueil-carriere');
    for (const v of ['joueur', 'entrainement', 'club', 'competitions']) { await click(`[data-nav="${v}"]`); await page.waitForTimeout(500); await audit(`06-${v}`); }
    // Exercice (2,5D) : choix, aperçu, résultat.
    await page.evaluate(async () => {
      const { createRng } = await import('./src/core/rng.js');
      const { randomProfile } = await import('./src/career/player.js');
      const { openDrill } = await import('./src/ui/drill-screen.js');
      const prof = { ...randomProfile(createRng(31), 'ST'), firstName: 'Ilan', lastName: 'Ferrand', number: 9 };
      openDrill({ templateId: 'stCross', profile: prof, seed: 77, variant: 0, kind: 'tech', kicker: 'Atelier', evaluate: async (run) => ({ score: run.result?.score ?? 0.5 }), onContinue: () => {}, onQuit: () => {} });
    });
    await page.waitForSelector('#dPanel .opt', { timeout: 60000 }); await page.waitForTimeout(400);
    await audit('07-exercice-choix');
    await page.click('#dPanel .opt >> nth=2'); await page.waitForTimeout(300); await audit('07-exercice-apercu');
    await page.click('#dGo'); await page.click('#dSkip').catch(() => {});
    await page.waitForSelector('#dNext', { timeout: 60000 }); await page.waitForTimeout(400); await audit('07-exercice-resultat');
    // Match rapide : réglages puis feuille de décision.
    await page.goto(BASE); await page.waitForSelector('#home .tile');
    await click('#hQuick'); await page.waitForTimeout(400); await audit('08-match-reglages');
    await click('#startBtn'); await page.waitForSelector('#sheet.show', { timeout: 90000 }); await page.waitForTimeout(400);
    await audit('09-match-decision');
    // Arrière-plan : le match se met en pause, la décision ne s'écoule pas.
    rep.background = await page.evaluate(async () => {
      const bar = () => getComputedStyle(document.getElementById('timerBar')).transform;
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      const before = bar();
      await new Promise((r) => setTimeout(r, 1500));
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((r) => setTimeout(r, 300));
      return { paused: document.querySelector('#match button[data-v="0"]')?.classList.contains('on') ?? null, sheetStillOpen: document.getElementById('sheet').classList.contains('show'), timerBefore: before, timerAfter: bar() };
    });
    await page.goto(BASE); await page.waitForSelector('#home .tile');
    await click('#hStories'); await page.waitForTimeout(400); await audit('10-histoires');
  } catch (e) { errors.push(`${d.id} script : ${e.message.split('\n')[0]}`); await shot('zz-erreur'); }
  await ctx.close();
}
report.errors = errors;
writeFileSync(`${OUT}report.json`, JSON.stringify(report, null, 1));
// Résumé
let issues = 0;
for (const [id, dv] of Object.entries(report.devices)) {
  for (const [scr, r] of Object.entries(dv.screens)) {
    if (!r || typeof r !== 'object' || !('safe' in r)) continue;
    const n = r.safe.length + r.clipped.length + r.overlap.length + r.dupNav.length + (r.overflowX ? 1 : 0);
    if (n) { issues += n; console.log(`${id} ${scr} :`, JSON.stringify({ ...r, overflowX: r.overflowX || undefined })); }
  }
  console.log(`${id} natif :`, JSON.stringify(dv.screens.native), 'export :', JSON.stringify(dv.screens.export), 'arrière-plan :', JSON.stringify(dv.screens.background));
}
console.log(errors.length ? `ERREURS :\n${errors.join('\n')}` : 'Aucune erreur JavaScript.');
console.log(`${issues} problème(s) de mise en page relevé(s).`);
await browser.close();
