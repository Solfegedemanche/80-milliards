import { upgradeCareer } from './migrate.js';

// Sauvegarde locale. V1 : un seul emplacement, versionné (conservé tel quel).
// V1.1 : plusieurs carrières (voir plus bas).
//
// Le stockage est injectable (tests : objet en mémoire ; navigateur :
// localStorage). Une sauvegarde illisible ou d'une version inconnue est
// ignorée sans casser le jeu.
export const SAVE_KEY = 'couloir-gauche.v1.save';
export const SAVE_VERSION = 1;

/** Stockage en mémoire, compatible avec l'API utilisée de localStorage. */
export function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}

/** localStorage si disponible (navigation privée Safari : peut lever une exception). */
export function defaultStorage() {
  try {
    const ls = globalThis.localStorage;
    const probe = `${SAVE_KEY}.probe`;
    ls.setItem(probe, '1'); ls.removeItem(probe);
    return ls;
  } catch {
    return memoryStorage();
  }
}

export function saveGame(state, storage = defaultStorage()) {
  const data = { version: SAVE_VERSION, savedAt: new Date().toISOString(), state };
  try { storage.setItem(SAVE_KEY, JSON.stringify(data)); return true; } catch { return false; }
}

export function loadGame(storage = defaultStorage()) {
  let raw;
  try { raw = storage.getItem(SAVE_KEY); } catch { return null; }
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    if (!data || data.version !== SAVE_VERSION || !data.state || typeof data.state !== 'object') return null;
    return { ...data.state, savedAt: data.savedAt };
  } catch {
    return null;
  }
}

export function hasSave(storage = defaultStorage()) { return !!loadGame(storage); }
export function clearSave(storage = defaultStorage()) { try { storage.removeItem(SAVE_KEY); } catch { /* rien */ } }

// ------------------------------------------------------------------ V1.1
//
// Plusieurs carrières indépendantes : un index (liste) et une entrée par
// carrière. La sauvegarde unique de la V1 n'est jamais modifiée : elle est
// importée une fois comme carrière à part entière (l'archive foot/v1/ continue
// de l'utiliser telle quelle).
export const INDEX_KEY = 'couloir-gauche.careers';
export const CAREER_PREFIX = 'couloir-gauche.career.';
export const MULTI_VERSION = 2;

function readJson(storage, key) {
  try { const raw = storage.getItem(key); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function writeJson(storage, key, value) {
  try { storage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

function readIndex11(storage) {
  const idx = readJson(storage, INDEX_KEY);
  if (!idx || idx.version !== MULTI_VERSION || !Array.isArray(idx.list)) return { version: MULTI_VERSION, list: [], importedV1: false };
  return idx;
}

/** Résumé affiché dans la liste des carrières. */
export function careerSummary(career) {
  const p = career?.profile || career?.draft || {};
  return {
    name: [p.firstName, p.lastName].filter(Boolean).join(' ') || 'Nouveau joueur',
    position: p.position || null,
    stage: career?.stage || 'creation',
    academyId: career?.season?.academyId || career?.signed?.academyId || null,
    club: career?.season?.club?.short || null,
    week: career?.season ? (career.season.phase === 'done' ? 'fin' : career.season.week) : null,
    seasonNo: career?.season?.no || (career?.season ? 1 : null),
    year: career?.season?.year || null,
    cat: career?.season?.cat || null,
    weeks: career?.season?.calendar?.length || null,
    over: career?.season?.phase === 'over' || !!career?.pending,
    mode: career?.mode || 'libre',
  };
}

export function newCareerId() {
  return `c${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/** Importe la sauvegarde V1 (une seule fois) ; retourne l'id créé ou null. */
export function migrateV1(storage = defaultStorage()) {
  const idx = readIndex11(storage);
  if (idx.importedV1) return null;
  const v1 = loadGame(storage);
  idx.importedV1 = true;
  let id = null;
  if (v1?.career && typeof v1.career === 'object' && v1.career.stage) {
    id = 'v1';
    writeJson(storage, CAREER_PREFIX + id, { version: MULTI_VERSION, savedAt: v1.savedAt || new Date().toISOString(), career: v1.career });
    idx.list = idx.list.filter((e) => e.id !== id);
    idx.list.unshift({ id, savedAt: v1.savedAt || new Date().toISOString(), importedFrom: 'v1', ...careerSummary(v1.career) });
  }
  writeJson(storage, INDEX_KEY, idx);
  return id;
}

// ------------------------------------------------------------------ V1.2
//
// Nouvel espace de sauvegarde : les carrières V1.1 (et la sauvegarde V1, via
// migrateV1) y sont importées une fois, converties au modèle V1.2 (habilités
// et jauges, voir career/migrate.js). Les originaux ne sont jamais modifiés :
// les archives foot/v1/ et foot/v11/ continuent de fonctionner.
export const INDEX12_KEY = 'couloir-gauche.v12.careers';
export const CAREER12_PREFIX = 'couloir-gauche.v12.career.';
export const V12_VERSION = 3;

function readIndex(storage) {
  const idx = readJson(storage, INDEX12_KEY);
  if (!idx || idx.version !== V12_VERSION || !Array.isArray(idx.list)) return { version: V12_VERSION, list: [], imported: [] };
  idx.imported ||= [];
  return idx;
}

/** Importe (une fois chacune) les carrières V1.1, converties ; retourne les ids importés. */
export function importV11(storage = defaultStorage()) {
  migrateV1(storage);
  const old = readIndex11(storage);
  const idx = readIndex(storage);
  const done = [];
  for (const e of old.list) {
    if (idx.imported.includes(e.id)) continue;
    idx.imported.push(e.id);
    const d = readJson(storage, CAREER_PREFIX + e.id);
    if (!d || d.version !== MULTI_VERSION || !d.career || typeof d.career !== 'object') continue;
    let career;
    try { career = upgradeCareer(d.career); } catch { continue; }
    if (!writeJson(storage, CAREER12_PREFIX + e.id, { version: V12_VERSION, savedAt: d.savedAt, career })) continue;
    idx.list = idx.list.filter((x) => x.id !== e.id);
    idx.list.push({ id: e.id, savedAt: d.savedAt, importedFrom: e.importedFrom || 'v11', ...careerSummary(career) });
    done.push(e.id);
  }
  writeJson(storage, INDEX12_KEY, idx);
  return done;
}

// ------------------------------------------------------------------ V1.3
//
// Nouvel espace de sauvegarde : les carrières V1.2 (et, à travers elles,
// V1.1 et V1) y sont importées une fois et converties au modèle V1.3
// (saisons complètes, monde, historique ; voir career/journey.js). Les
// originaux ne sont jamais modifiés : l'archive foot/v121/ continue de lire
// l'espace V1.2. Une carrière qui avait terminé ses huit semaines reprend
// avec la suite de la saison.
export const INDEX13_KEY = 'couloir-gauche.v13.careers';
export const CAREER13_PREFIX = 'couloir-gauche.v13.career.';
export const V13_VERSION = 4;
/** Espace courant (utilisé par l'export / import). */
export const CURRENT_PREFIX = CAREER13_PREFIX;
export const CURRENT_VERSION = V13_VERSION;

function readIndex13(storage) {
  const idx = readJson(storage, INDEX13_KEY);
  if (!idx || idx.version !== V13_VERSION || !Array.isArray(idx.list)) return { version: V13_VERSION, list: [], imported: [] };
  idx.imported ||= [];
  return idx;
}

/** Importe (une fois chacune) les carrières de l'espace V1.2, converties ; retourne les ids importés. */
export function importV12(storage = defaultStorage()) {
  importV11(storage);
  const old = readIndex(storage);
  const idx = readIndex13(storage);
  const done = [];
  for (const e of old.list) {
    if (idx.imported.includes(e.id)) continue;
    idx.imported.push(e.id);
    const d = readJson(storage, CAREER12_PREFIX + e.id);
    if (!d || d.version !== V12_VERSION || !d.career || typeof d.career !== 'object') continue;
    let career;
    try { career = upgradeCareer(d.career); } catch { continue; }
    if (!writeJson(storage, CAREER13_PREFIX + e.id, { version: V13_VERSION, savedAt: d.savedAt, career })) continue;
    idx.list = idx.list.filter((x) => x.id !== e.id);
    idx.list.push({ id: e.id, savedAt: d.savedAt, importedFrom: e.importedFrom || 'v12', ...careerSummary(career) });
    done.push(e.id);
  }
  if (done.length || !readJson(storage, INDEX13_KEY)) writeJson(storage, INDEX13_KEY, idx);
  else writeJson(storage, INDEX13_KEY, idx);
  return done;
}

/** Liste des carrières (la plus récente d'abord). */
export function listCareers(storage = defaultStorage()) {
  importV12(storage);
  return readIndex13(storage).list.slice().sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
}

export function saveCareer(id, career, storage = defaultStorage()) {
  const savedAt = new Date().toISOString();
  if (!writeJson(storage, CAREER13_PREFIX + id, { version: V13_VERSION, savedAt, career })) return false;
  const idx = readIndex13(storage);
  idx.list = idx.list.filter((e) => e.id !== id);
  idx.list.push({ id, savedAt, ...careerSummary(career) });
  return writeJson(storage, INDEX13_KEY, idx);
}

export function loadCareer(id, storage = defaultStorage()) {
  importV12(storage);
  const d = readJson(storage, CAREER13_PREFIX + id);
  if (!d || d.version !== V13_VERSION || !d.career || typeof d.career !== 'object') return null;
  return { career: upgradeCareer(d.career), savedAt: d.savedAt };
}

export function deleteCareer(id, storage = defaultStorage()) {
  try { storage.removeItem(CAREER13_PREFIX + id); } catch { /* rien */ }
  const idx = readIndex13(storage);
  idx.list = idx.list.filter((e) => e.id !== id);
  idx.imported = [...new Set([...(idx.imported || []), id])];
  writeJson(storage, INDEX13_KEY, idx);
}

/** Taille (octets) de la sauvegarde d'une carrière. */
export function careerBytes(id, storage = defaultStorage()) {
  try { return (storage.getItem(CAREER13_PREFIX + id) || '').length; } catch { return 0; }
}
