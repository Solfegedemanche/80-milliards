// Test de fumée navigateur (Playwright, s'il est installé) :
// charge le prototype en vue ordinateur et smartphone, lance un match,
// répond aux décisions, vérifie l'absence d'erreurs et prend des captures.
//   node tools/smoke-browser.mjs [dossierCaptures]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch {
  console.log('Playwright absent : test de fumée navigateur ignoré.');
  process.exit(0);
}

const here = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.argv[2] || join(here, '..', 'smoke-out');
mkdirSync(outDir, { recursive: true });
const port = 8000 + Math.floor(Math.random() * 900);
const server = spawn(process.execPath, [join(here, 'serve.mjs'), String(port)], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 600));

const errors = [];
const browser = await chromium.launch();
async function run(name, ctxOpts) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  await page.goto(`http://localhost:${port}/index.html`);
  // V1.2 : en portrait, l'invitation à tourner le téléphone se refuse d'un geste.
  if (await page.isVisible('#rotateOk')) await page.click('#rotateOk');
  await page.screenshot({ path: join(outDir, `${name}-home.png`) });
  await page.click('#hQuick'); // V1 : accueil → match rapide
  await page.screenshot({ path: join(outDir, `${name}-setup.png`) });
  await page.click('#startBtn');
  await page.evaluate(() => window.__setSpeed(8));
  let prompts = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 9000) {
    const shown = await page.$('#sheet.show');
    if (shown) {
      prompts++;
      if (prompts === 1) await page.screenshot({ path: join(outDir, `${name}-decision.png`) });
      await page.click('#sheetOptions .opt:nth-child(1)');
    }
    await page.waitForTimeout(250);
  }
  await page.screenshot({ path: join(outDir, `${name}-match.png`) });
  const state = await page.evaluate(() => {
    const S = window.__session;
    return { clock: S.match.clock(), score: S.match.score, rating: S.evaluator.rating, phase: S.match.phase };
  });
  console.log(name, JSON.stringify(state), 'décisions:', prompts);
  if (!(state.clock > 0)) errors.push(`${name}: le match n'avance pas`);
  await ctx.close();
}

try {
  await run('desktop', { viewport: { width: 1366, height: 800 } });
  await run('mobile', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
} finally {
  await browser.close();
  server.kill();
}
if (errors.length) { console.error('ERREURS :\n' + errors.join('\n')); process.exit(1); }
console.log(`OK — captures dans ${outDir}`);
