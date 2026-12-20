// Tests de l'application iOS (V1.2.1) : export / import des carrières entre
// navigateur et application, copie native des sauvegardes, plateforme web
// inchangée. Le pont natif est simulé : ces tests ne remplacent pas un essai
// sur iPhone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/core/rng.js';
import { finalizeProfile, randomProfile } from '../src/career/player.js';
import { newCareer } from '../src/career/career.js';
import { listCareers, loadCareer, memoryStorage, saveCareer, CAREER12_PREFIX } from '../src/career/save.js';
import { EXPORT_FORMAT, exportCareers, exportFileName, importCareers } from '../src/career/transfer.js';

const careerFor = (pos, seed) => {
  const c = newCareer('libre');
  c.profile = finalizeProfile(randomProfile(createRng(seed), pos));
  return c;
};

test('export → import : les carrières du navigateur se retrouvent dans l’application', () => {
  const web = memoryStorage();
  saveCareer('cA', careerFor('ST', 3), web);
  saveCareer('cB', careerFor('GK', 4), web);
  const file = JSON.stringify(exportCareers(web, { app: 'web' }));
  const app = memoryStorage();
  const r = importCareers(file, app);
  assert.equal(r.imported.length, 2);
  assert.equal(r.error, undefined);
  const ids = listCareers(app).map((e) => e.id).sort();
  assert.deepEqual(ids, ['cA', 'cB']);
  for (const id of ids) assert.deepEqual(loadCareer(id, app).career, loadCareer(id, web).career);
  // Et dans l'autre sens (application → navigateur), même format.
  const back = importCareers(exportCareers(app, { app: 'ios' }), memoryStorage());
  assert.equal(back.imported.length, 2);
});

test('import : jamais d’écrasement ; doublon identique ignoré, version différente ajoutée à côté', () => {
  const a = memoryStorage();
  saveCareer('c1', careerFor('CM', 5), a);
  const file = exportCareers(a);
  assert.equal(importCareers(file, a).skipped.length, 1);
  const b = memoryStorage();
  const other = careerFor('LB', 9);
  saveCareer('c1', other, b);
  const r = importCareers(file, b);
  assert.equal(r.imported.length, 1);
  assert.ok(r.imported[0].renamed);
  assert.equal(listCareers(b).length, 2);
  assert.deepEqual(loadCareer('c1', b).career, loadCareer('c1', saveAndGet(other)).career);
});
function saveAndGet(c) { const s = memoryStorage(); saveCareer('c1', c, s); return s; }

test('import : fichiers invalides refusés sans rien modifier', () => {
  const s = memoryStorage();
  saveCareer('c1', careerFor('ST', 3), s);
  const before = JSON.stringify([...Array(10)].map((_, i) => s.getItem(CAREER12_PREFIX + 'c1')));
  for (const bad of ['pas du json', '{}', JSON.stringify({ format: 'autre', careers: [] }), JSON.stringify({ format: EXPORT_FORMAT, version: 99, careers: [] })]) {
    const r = importCareers(bad, s);
    assert.ok(r.error, bad);
  }
  const r = importCareers({ format: EXPORT_FORMAT, version: 1, careers: [{ id: '../x', record: {} }, { id: 'ok1', record: { version: 3, career: 'x' } }] }, s);
  assert.equal(r.invalid, 2);
  assert.equal(listCareers(s).length, 1);
  assert.equal(JSON.stringify([...Array(10)].map(() => s.getItem(CAREER12_PREFIX + 'c1'))), before);
  assert.match(exportFileName(new Date(2026, 11, 20, 9, 5)), /^couloir-gauche-carrieres-20261220-0905\.json$/);
});

test('application : chaque sauvegarde est recopiée dans les préférences natives et restaurée si le stockage web est vidé', async () => {
  const prefs = new Map();
  const ls = memoryStorage();
  const keysOf = (st) => { const out = []; for (let i = 0; i < st.length; i++) out.push(st.key(i)); return out; };
  // memoryStorage n'expose pas key/length : on les ajoute pour le test.
  const backing = new Map();
  Object.assign(ls, { getItem: (k) => (backing.has(k) ? backing.get(k) : null), setItem: (k, v) => backing.set(k, String(v)), removeItem: (k) => backing.delete(k), key: (i) => [...backing.keys()][i] ?? null });
  Object.defineProperty(ls, 'length', { get: () => backing.size });
  globalThis.localStorage = ls;
  globalThis.Capacitor = {
    isNativePlatform: () => true, getPlatform: () => 'ios',
    nativePromise: async (plugin, method, o) => {
      assert.equal(plugin, 'Preferences');
      if (method === 'set') { prefs.set(o.key, o.value); return {}; }
      if (method === 'remove') { prefs.delete(o.key); return {}; }
      if (method === 'get') return { value: prefs.has(o.key) ? prefs.get(o.key) : null };
      if (method === 'keys') return { keys: [...prefs.keys()] };
      throw new Error(method);
    },
  };
  try {
    const P = await import('../src/platform/platform.js');
    assert.equal(P.isNative(), true);
    const st = P.platformStorage();
    saveCareer('cX', careerFor('RW', 7), st);
    await P.flushStorage();
    assert.ok([...prefs.keys()].some((k) => k.endsWith('cX')));
    // Le système vide le stockage web : au lancement suivant, tout revient.
    backing.clear();
    const n = await P.restoreStorage(ls);
    assert.ok(n >= 2);
    assert.equal(listCareers(st)[0].id, 'cX');
    assert.ok(loadCareer('cX', st));
    await P.flushStorage();
    assert.deepEqual(keysOf(ls).sort(), [...prefs.keys()].sort());
    // Repère technique de démarrage (lu par la compilation automatique) : compte les lancements,
    // passe par la copie native, ne touche pas aux carrières.
    assert.equal(P.recordBoot(st, { tiles: 9 }).launches, 1);
    await P.flushStorage();
    backing.clear();
    await P.restoreStorage(ls);
    assert.equal(P.recordBoot(st).launches, 2);
    await P.flushStorage();
    assert.ok(prefs.get('couloir-gauche.app.boot').includes('"launches":2'));
    assert.deepEqual(listCareers(st).map((e) => e.id), ['cX']);
  } finally { delete globalThis.Capacitor; delete globalThis.localStorage; }
});

test('navigateur : la plateforme est « web » et le stockage reste celui du navigateur', async () => {
  const P = await import('../src/platform/platform.js');
  assert.equal(P.isNative(), false);
  assert.equal(P.platformName(), 'web');
  assert.equal(await P.native('Preferences', 'keys'), null);
});
