// Export / import des carrières (V1.2.1) : fichier JSON portable entre le
// navigateur et l'application iOS.
//
// Le fichier contient les enregistrements de sauvegarde tels quels (format
// V1.2, version 3). L'import n'écrase jamais une carrière existante : une
// carrière identique déjà présente est ignorée ; une carrière au même
// identifiant mais différente est ajoutée sous un nouvel identifiant.
import { CURRENT_PREFIX, CURRENT_VERSION, V12_VERSION, deleteCareer, listCareers, loadCareer, newCareerId, saveCareer } from './save.js';
import { upgradeCareer } from './migrate.js';

export const EXPORT_FORMAT = 'couloir-gauche/carrieres';
export const EXPORT_VERSION = 1;
const MAX_BYTES = 20 * 1024 * 1024;

function rawRecord(storage, id) {
  try { const s = storage.getItem(CURRENT_PREFIX + id); return s ? JSON.parse(s) : null; } catch { return null; }
}

/** Objet d'export de toutes les carrières (ou de celles dont l'id est listé). */
export function exportCareers(storage, { ids = null, app = 'web', game = '1.3.0' } = {}) {
  const list = listCareers(storage).filter((e) => !ids || ids.includes(e.id));
  const careers = [];
  for (const e of list) {
    const rec = rawRecord(storage, e.id);
    if (!rec || rec.version !== V12_VERSION && rec.version !== CURRENT_VERSION || !rec.career) continue;
    careers.push({ id: e.id, name: e.name, savedAt: rec.savedAt, record: rec });
  }
  return { format: EXPORT_FORMAT, version: EXPORT_VERSION, exportedAt: new Date().toISOString(), from: app, game, careers };
}

export function exportFileName(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `couloir-gauche-carrieres-${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}.json`;
}

/**
 * Importe un export (texte JSON ou objet). Retourne
 * { ok, error?, imported: [{id, name, renamed}], skipped: [{name, reason}], invalid }.
 */
export function importCareers(input, storage) {
  const out = { ok: false, imported: [], skipped: [], invalid: 0 };
  let data = input;
  if (typeof input === 'string') {
    if (input.length > MAX_BYTES) return { ...out, error: 'Fichier trop volumineux.' };
    try { data = JSON.parse(input); } catch { return { ...out, error: 'Ce fichier n’est pas un export de Couloir Gauche (JSON illisible).' }; }
  }
  if (!data || data.format !== EXPORT_FORMAT || !Array.isArray(data.careers)) return { ...out, error: 'Ce fichier n’est pas un export de carrières Couloir Gauche.' };
  if (data.version > EXPORT_VERSION) return { ...out, error: 'Export créé par une version plus récente du jeu : mettez le jeu à jour.' };
  for (const c of data.careers) {
    const rec = c && c.record;
    const name = (c && c.name) || 'Carrière';
    if (!rec || rec.version !== V12_VERSION && rec.version !== CURRENT_VERSION || !rec.career || typeof rec.career !== 'object' || typeof c.id !== 'string' || !/^[\w-]{1,64}$/.test(c.id)) { out.invalid++; continue; }
    // Un export V1.2.1 est converti au format courant (aucune donnée perdue).
    if (rec.version === V12_VERSION) { try { c.record = { version: CURRENT_VERSION, savedAt: rec.savedAt, career: upgradeCareer(rec.career) }; } catch { out.invalid++; continue; } }
    const rec2 = c.record;
    const existing = rawRecord(storage, c.id);
    if (existing && JSON.stringify(existing.career) === JSON.stringify(rec2.career)) { out.skipped.push({ name, reason: 'déjà présente' }); continue; }
    const id = existing ? newCareerId() : c.id;
    // Écriture brute puis relecture par le chargeur normal : seules les
    // carrières que le jeu sait ouvrir sont conservées.
    try { storage.setItem(CURRENT_PREFIX + id, JSON.stringify(rec2)); } catch { out.invalid++; continue; }
    let loaded = null;
    try { loaded = loadCareer(id, storage); } catch { loaded = null; }
    if (!loaded) { deleteCareer(id, storage); out.invalid++; continue; }
    saveCareer(id, loaded.career, storage);
    out.imported.push({ id, name, renamed: !!existing });
  }
  out.ok = out.imported.length > 0 || out.skipped.length > 0;
  if (!out.ok && out.invalid) out.error = 'Aucune carrière lisible dans ce fichier.';
  return out;
}
