// Plateforme (application iOS ou navigateur) — code commun web / iOS.
//
// Dans le navigateur, tout reste comme avant : stockage local du navigateur,
// export par téléchargement, import par sélection de fichier.
//
// Dans l'application iOS (Capacitor), le pont natif est appelé directement
// (`Capacitor.nativePromise`), sans compilation ni dépendance côté web :
// - les sauvegardes sont écrites dans le stockage du navigateur intégré ET
//   recopiées dans les préférences natives de l'application (persistantes,
//   non effacées par le système comme peut l'être le stockage web) ; au
//   lancement, ce qui manquerait d'un côté est restauré depuis l'autre ;
// - l'export écrit un fichier dans « Fichiers › Sur mon iPhone › Couloir
//   Gauche » puis ouvre la feuille de partage ;
// - la mise en arrière-plan déclenche une sauvegarde et la pause du match.
//
// Le moteur et les mécaniques de carrière ne sont pas concernés.
import { defaultStorage } from '../career/save.js';

const SAVE_PREFIX = 'couloir-gauche.';

export function capacitor() { return globalThis.Capacitor || null; }
export function isNative() {
  const c = capacitor();
  try { return !!(c && (c.isNativePlatform ? c.isNativePlatform() : c.getPlatform?.() !== 'web')); } catch { return false; }
}
export function platformName() {
  const c = capacitor();
  return isNative() ? (c.getPlatform?.() || 'ios') : 'web';
}

/** Appel d'un plugin natif ; null si indisponible (navigateur, plugin absent). */
export async function native(plugin, method, options = {}) {
  const c = capacitor();
  if (!isNative()) return null;
  if (c.Plugins?.[plugin]?.[method]) return c.Plugins[plugin][method](options);
  if (c.nativePromise) return c.nativePromise(plugin, method, options);
  return null;
}

// ------------------------------------------------------------- stockage
let mirrorQueue = Promise.resolve();
const mirror = (fn) => { mirrorQueue = mirrorQueue.then(fn).catch(() => {}); return mirrorQueue; };

/**
 * Stockage des carrières. Web : celui du navigateur (inchangé). iOS : le même,
 * doublé d'une copie native écrite à chaque sauvegarde.
 */
export function platformStorage() {
  const base = defaultStorage();
  if (!isNative()) return base;
  return {
    getItem: (k) => base.getItem(k),
    setItem: (k, v) => {
      base.setItem(k, v);
      if (String(k).startsWith(SAVE_PREFIX)) mirror(() => native('Preferences', 'set', { key: k, value: String(v) }));
    },
    removeItem: (k) => {
      base.removeItem(k);
      if (String(k).startsWith(SAVE_PREFIX)) mirror(() => native('Preferences', 'remove', { key: k }));
    },
    key: (i) => base.key?.(i) ?? null,
    get length() { return base.length ?? 0; },
  };
}

/** Attend que les copies natives en cours soient écrites. */
export function flushStorage() { return mirrorQueue; }

/**
 * Au lancement (iOS) : réconcilie le stockage web et la copie native.
 * Clé absente du web → restaurée depuis la copie ; clé absente de la copie →
 * recopiée. Retourne le nombre de clés restaurées.
 */
export async function restoreStorage(store = globalThis.localStorage) {
  if (!isNative() || !store) return 0;
  let restored = 0;
  try {
    const res = await native('Preferences', 'keys');
    const keys = (res?.keys || []).filter((k) => k.startsWith(SAVE_PREFIX));
    const have = new Set();
    for (let i = 0; i < store.length; i++) { const k = store.key(i); if (k) have.add(k); }
    for (const k of keys) {
      if (have.has(k)) continue;
      const r = await native('Preferences', 'get', { key: k });
      if (r && r.value != null) { store.setItem(k, r.value); restored++; }
    }
    const nat = new Set(keys);
    for (const k of have) {
      if (k.startsWith(SAVE_PREFIX) && !nat.has(k)) await native('Preferences', 'set', { key: k, value: store.getItem(k) });
    }
  } catch { /* copie native indisponible : le stockage web reste la référence */ }
  return restored;
}

// ------------------------------------------------------------- fichiers
/**
 * Exporte un texte dans un fichier. Web : téléchargement. iOS : fichier dans
 * les Documents de l'app (visibles dans l'app Fichiers), puis feuille de
 * partage (AirDrop, Enregistrer dans Fichiers, Mail…).
 * Retourne un message pour l'utilisateur.
 */
export async function exportTextFile(text, filename) {
  if (isNative()) {
    const w = await native('Filesystem', 'writeFile', { path: filename, data: text, directory: 'DOCUMENTS', encoding: 'utf8' });
    const uri = w?.uri;
    try { if (uri) await native('Share', 'share', { title: filename, files: [uri] }); } catch { /* partage annulé */ }
    return `Fichier « ${filename} » enregistré dans Fichiers › Sur mon iPhone › Couloir Gauche.`;
  }
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return `Fichier « ${filename} » téléchargé.`;
}

/** Choix d'un fichier par l'utilisateur ; résout avec son texte, ou null. */
export function pickTextFile(accept = '.json,application/json,text/plain') {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = accept; input.style.display = 'none';
    input.addEventListener('change', () => {
      const f = input.files && input.files[0];
      input.remove();
      if (!f) { resolve(null); return; }
      f.text().then(resolve, () => resolve(null));
    }, { once: true });
    document.body.appendChild(input);
    input.click();
  });
}

// ------------------------------------------------------------- cycle de vie
const bgHandlers = [], fgHandlers = [];
let lifecycleReady = false, hiddenAt = null;
/** fn() appelé à la mise en arrière-plan (sauvegarder, mettre en pause). */
export function onBackground(fn) { bgHandlers.push(fn); initLifecycle(); }
/** fn(ms d'absence) appelé au retour au premier plan. */
export function onForeground(fn) { fgHandlers.push(fn); initLifecycle(); }
function initLifecycle() {
  if (lifecycleReady || typeof document === 'undefined') return;
  lifecycleReady = true;
  const hide = () => { if (hiddenAt != null) return; hiddenAt = performance.now(); for (const f of bgHandlers) { try { f(); } catch { /* rien */ } } };
  const show = () => { if (hiddenAt == null) return; const ms = performance.now() - hiddenAt; hiddenAt = null; for (const f of fgHandlers) { try { f(ms); } catch { /* rien */ } } };
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? hide() : show()));
  addEventListener('pagehide', hide);
  addEventListener('pageshow', show);
  // Application iOS : l'état de l'application (plugin App) double l'événement de visibilité.
  try { capacitor()?.Plugins?.App?.addListener?.('appStateChange', (st) => (st && st.isActive ? show() : hide())); } catch { /* rien */ }
}

// ------------------------------------------------------------- démarrage
/** Classes du document et restauration des sauvegardes, avant l'accueil. */
export async function bootPlatform() {
  const root = document.documentElement;
  if (isNative()) {
    root.classList.add('app-native', `app-${platformName()}`);
    document.body.classList.add('rot-ok'); // orientation gérée par l'application (paysage)
    await restoreStorage();
  } else root.classList.add('app-web');
}

/**
 * Application iOS : repère technique de démarrage (aucun effet sur le jeu ni sur les carrières).
 * Clé « couloir-gauche.app.boot » : nombre de lancements, version, dernière erreur JavaScript.
 * Elle passe par le stockage natif (Preferences) : la compilation automatique la relit dans le
 * simulateur iOS pour vérifier que le jeu a démarré et que la sauvegarde native fonctionne.
 */
export function recordBoot(store, info = {}) {
  if (!isNative() || !store) return null;
  const KEY = `${SAVE_PREFIX}app.boot`;
  let prev = {};
  try { prev = JSON.parse(store.getItem(KEY) || '{}') || {}; } catch { prev = {}; }
  const rec = { launches: (prev.launches || 0) + 1, at: new Date().toISOString(), lastError: null, ...info };
  const save = () => { try { store.setItem(KEY, JSON.stringify(rec)); } catch { /* rien */ } };
  save();
  globalThis.addEventListener?.('error', (e) => { rec.lastError = String(e.message || e.error || 'erreur').slice(0, 300); save(); });
  globalThis.addEventListener?.('unhandledrejection', (e) => { rec.lastError = String(e.reason?.message || e.reason || 'promesse rejetée').slice(0, 300); save(); });
  return rec;
}
