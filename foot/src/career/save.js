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

function readIndex(storage) {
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
    academyId: career?.signed?.academyId || null,
    week: career?.season ? (career.season.phase === 'done' ? 'fin' : career.season.week) : null,
    mode: career?.mode || 'libre',
  };
}

export function newCareerId() {
  return `c${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/** Importe la sauvegarde V1 (une seule fois) ; retourne l'id créé ou null. */
export function migrateV1(storage = defaultStorage()) {
  const idx = readIndex(storage);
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

/** Liste des carrières (la plus récente d'abord). */
export function listCareers(storage = defaultStorage()) {
  migrateV1(storage);
  return readIndex(storage).list.slice().sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
}

export function saveCareer(id, career, storage = defaultStorage()) {
  const savedAt = new Date().toISOString();
  if (!writeJson(storage, CAREER_PREFIX + id, { version: MULTI_VERSION, savedAt, career })) return false;
  const idx = readIndex(storage);
  idx.list = idx.list.filter((e) => e.id !== id);
  idx.list.push({ id, savedAt, ...careerSummary(career) });
  return writeJson(storage, INDEX_KEY, idx);
}

export function loadCareer(id, storage = defaultStorage()) {
  const d = readJson(storage, CAREER_PREFIX + id);
  if (!d || d.version !== MULTI_VERSION || !d.career || typeof d.career !== 'object') return null;
  return { career: d.career, savedAt: d.savedAt };
}

export function deleteCareer(id, storage = defaultStorage()) {
  try { storage.removeItem(CAREER_PREFIX + id); } catch { /* rien */ }
  const idx = readIndex(storage);
  idx.list = idx.list.filter((e) => e.id !== id);
  writeJson(storage, INDEX_KEY, idx);
}
