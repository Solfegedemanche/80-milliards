// Test de fumée navigateur V1.3 : carrières multi-saisons injectées dans le stockage,
// parcours de toutes les rubriques en paysage iPhone, avance rapide, intersaison.
//   node tools/smoke-v13.mjs [dossierCaptures]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { makeCareer, playSeasons } from './careers-v13.mjs';
import { memoryStorage, saveCareer } from '../src/career/save.js';
import { advance } from '../src/career/pace.js';
import { resolveIntersaison } from '../src/career/journey.js';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { console.log('Playwright absent : ignoré.'); process.exit(0); }

const here = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.argv[2] || join(here, '..', 'smoke-out', 'v13');
mkdirSync(outDir, { recursive: true });

// Trois carrières : début de saison 1, saison 2 en cours, fin de saison (intersaison).
const st = memoryStorage();
const store = new Map();
const keep = { getItem: st.getItem, setItem: (k, v) => { store.set(k, v); st.setItem(k, v); }, removeItem: st.removeItem };
const a = makeCareer(1, 'CB', 'corvelune');
saveCareer('fresh', a, keep);
const b = makeCareer(2, 'ST', 'mirevent');
playSeasons(b, 1);
resolveIntersaison(b, b.pending.choices[0].id);
advance(b, { weeks: 14 });
saveCareer('second', b, keep);
const c = makeCareer(3, 'GK', 'portaurore');
playSeasons(c, 1);
advance(c, { weeks: 60, untilEvent: false });
while (c.season.phase !== 'over' && !c.pending) advance(c, { weeks: 60 });
saveCareer('over', c, keep);
const entries = [...store.entries()];
if (process.env.DUMP) { (await import('node:fs')).writeFileSync(process.env.DUMP, JSON.stringify(entries)); process.exit(0); }
console.log('stockage :', entries.map(([k, v]) => `${k} ${(v.length / 1024).toFixed(0)} Ko`).join(' · '));

const port = 8000 + Math.floor(Math.random() * 900);
const server = spawn(process.execPath, [join(here, 'serve.mjs'), String(port)], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 600));
const errors = [];
const browser = await chromium.launch();

async function shot(page, name) { await page.waitForTimeout(450); await page.screenshot({ path: join(outDir, `${name}.png`) }); }
async function overflow(page, label) {
  const bad = await page.evaluate(() => {
    const out = [];
    for (const n of document.querySelectorAll('#season button, #season .t-h, #season .t-k, #season .g-kicker')) {
      const r = n.getBoundingClientRect();
      if (!r.width || !n.offsetParent) continue;
      let sc = n.parentElement, scroll = false;
      while (sc && sc.id !== 'season') { const o = getComputedStyle(sc).overflowX; if ((o === 'auto' || o === 'scroll') && sc.scrollWidth > sc.clientWidth) { scroll = true; break; } sc = sc.parentElement; }
      if (scroll) continue;
      if (r.right > innerWidth + 2 || r.left < -1) out.push(`hors écran: ${n.textContent.trim().slice(0, 40)} [${Math.round(r.left)}-${Math.round(r.right)}/${innerWidth}]`);
    }
    return out.slice(0, 6);
  });
  for (const x of bad) errors.push(`${label}: ${x}`);
}

async function run(name, ctxOpts) {
  const ctx = await browser.newContext(ctxOpts);
  await ctx.addInitScript((list) => { if (!sessionStorage.getItem('seeded')) { for (const [k, v] of list) localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, entries);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  await page.goto(`http://localhost:${port}/index.html`);
  if (await page.isVisible('#rotateOk')) await page.click('#rotateOk');
  await shot(page, `${name}-home`);
  for (const id of ['fresh', 'second', 'over']) {
    await page.goto(`http://localhost:${port}/index.html`);
    if (await page.isVisible('#rotateOk')) await page.click('#rotateOk');
    await page.click(`[data-open="${id}"]`);
    await page.waitForSelector('#season .g-board, #season .g-pane', { timeout: 5000 });
    await shot(page, `${name}-${id}-accueil`);
    await overflow(page, `${name}-${id}-accueil`);
    for (const nav of ['joueur', 'club', 'competitions', 'carriere']) {
      const btn = await page.$(`#season [data-nav="${nav}"]`);
      if (!btn) { errors.push(`${name}-${id}: onglet ${nav} absent`); continue; }
      await btn.click();
      await page.waitForTimeout(120);
      await shot(page, `${name}-${id}-${nav}`);
      await overflow(page, `${name}-${id}-${nav}`);
      const subs = await page.$$eval('#season [data-ptab], #season [data-ctab]', (l) => l.map((n) => (n.dataset.ptab ? `[data-ptab="${n.dataset.ptab}"]` : `[data-ctab="${n.dataset.ctab}"]`)));
      for (const q of subs) {
        const k = q.split('"')[1];
        await page.click(`#season ${q}`); await page.waitForTimeout(80);
        await overflow(page, `${name}-${id}-${nav}-${k}`);
        await shot(page, `${name}-${id}-${nav}-${k}`);
      }
      const hs = await page.$('#season [data-hs]');
      if (hs) { await hs.click(); await page.waitForTimeout(80); await shot(page, `${name}-${id}-${nav}-saison`); }
    }
    await page.click('#season [data-nav="accueil"]');
    if (id === 'fresh') {
      await page.click('#season [data-adv="4"]');
      await page.waitForSelector('#hAdvOk', { timeout: 20000 });
      await shot(page, `${name}-${id}-avance`);
    }
    if (id === 'over') {
      const choice = await page.$('#season [data-inter="accept"]') || await page.$('#season [data-inter^="offer:"]');
      if (!choice) errors.push(`${name}: aucun choix d'intersaison`);
      else {
        await choice.click(); await page.waitForTimeout(300);
        await shot(page, `${name}-${id}-nouvelle-saison`);
        const txt = await page.textContent('#season');
        if (!/S1\//.test(txt)) errors.push(`${name}: la nouvelle saison ne démarre pas`);
      }
    }
  }
  await ctx.close();
}

await run('iphone-paysage', { viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await run('ordinateur', { viewport: { width: 1280, height: 760 } });
await browser.close();
server.kill();
if (errors.length) { console.log('ERREURS :\n' + [...new Set(errors)].join('\n')); process.exit(1); }
console.log('OK : aucune erreur, captures dans', outDir);
