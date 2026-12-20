// Prépare le dossier www/ embarqué dans l'application iOS, à partir des
// fichiers du jeu web (../) : un seul code pour le web et pour iOS.
//
// Seul le jeu actuel est copié : pas les archives (v0 … v12), la doc, les
// tests ni les outils. Aucune transformation du code : les fichiers sont
// identiques à ceux servis sur le site.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '..');
const game = join(app, '..');
const out = join(app, 'www');

const FILES = ['index.html', 'styles.css', 'ui12.css', 'ui121.css', 'ui13.css', 'manifest.webmanifest'];
const DIRS = ['src', 'icons'];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of FILES) cpSync(join(game, f), join(out, f));
for (const d of DIRS) cpSync(join(game, d), join(out, d), { recursive: true });

// Contrôles : tous les imports relatifs des modules doivent exister dans www/
// (le jeu doit fonctionner hors connexion, sans rien chercher sur le réseau).
let files = 0, bytes = 0;
const missing = [], remote = [];
const walk = (d) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n), s = statSync(p);
    if (s.isDirectory()) { walk(p); continue; }
    files++; bytes += s.size;
    if (!/\.(js|html|css)$/.test(n)) continue;
    const txt = readFileSync(p, 'utf8');
    for (const m of txt.matchAll(/(?:import\s[^'"]*?from\s*|import\(\s*|href=|src=)['"]([^'"]+)['"]/g)) {
      const u = m[1];
      if (/^(https?:)?\/\//.test(u)) { remote.push(`${relative(out, p)} → ${u}`); continue; }
      if (!u.startsWith('.') || u.includes('${')) continue;
      const target = join(dirname(p), u.split('#')[0].split('?')[0]);
      if (!existsSync(target)) missing.push(`${relative(out, p)} → ${u}`);
    }
  }
};
walk(out);
const gamePkg = JSON.parse(readFileSync(join(game, 'package.json'), 'utf8'));
const info = { version: gamePkg.version, build: process.env.BUILD_NUMBER || null, commit: process.env.GITHUB_SHA || null, builtAt: new Date().toISOString(), files, bytes };
writeFileSync(join(out, 'build-info.json'), JSON.stringify(info, null, 1));
console.log(`www/ : ${files} fichiers, ${(bytes / 1024).toFixed(0)} Ko`);
if (remote.length) { console.error('Ressources distantes (interdites hors connexion) :\n  ' + remote.join('\n  ')); process.exit(1); }
if (missing.length) { console.error('Fichiers manquants :\n  ' + missing.join('\n  ')); process.exit(1); }
