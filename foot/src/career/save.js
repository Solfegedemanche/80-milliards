// Sauvegarde locale (V1) : un seul emplacement, versionné.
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
