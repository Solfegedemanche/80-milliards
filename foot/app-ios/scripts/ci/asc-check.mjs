// Vérification du compte App Store Connect avec la clé API (aucune dépendance externe).
// Variables d'environnement :
//   ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH (fichier .p8), BUNDLE_ID,
//   REGISTER_BUNDLE=1 pour enregistrer l'identifiant s'il manque.
// Écrit dans $GITHUB_OUTPUT : app_ok=true|false, min_build=<plus grand build envoyé + 1>.
// Ne lit et n'affiche jamais le contenu de la clé.
import { createPrivateKey, sign } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';

const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH, BUNDLE_ID, REGISTER_BUNDLE, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
const say = (s) => { console.log(s); if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, s + '\n'); };
const out = (k, v) => { if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `${k}=${v}\n`); };
const fail = (s) => { say(`❌ ${s}`); out('app_ok', 'false'); process.exit(1); };

for (const [k, v] of Object.entries({ ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH, BUNDLE_ID })) if (!v) fail(`Variable manquante : ${k}`);

const b64u = (b) => Buffer.from(b).toString('base64url');
let key;
try { key = createPrivateKey(readFileSync(ASC_KEY_PATH, 'utf8')); } catch { fail('Clé privée (.p8) illisible : vérifiez le secret ASC_PRIVATE_KEY (copier tout le fichier, lignes BEGIN/END comprises).'); }
const now = Math.floor(Date.now() / 1000);
const head = b64u(JSON.stringify({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' }));
const body = b64u(JSON.stringify({ iss: ASC_ISSUER_ID, iat: now, exp: now + 15 * 60, aud: 'appstoreconnect-v1' }));
const jwt = `${head}.${body}.${b64u(sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' }))}`;

async function api(path, init = {}) {
  let r;
  try { r = await fetch(`https://api.appstoreconnect.apple.com${path}`, { ...init, headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json', ...(init.headers || {}) } }); }
  catch (e) { fail(`App Store Connect injoignable (${e.cause?.code || e.message}).`); }
  const j = await r.json().catch(() => ({}));
  return { status: r.status, json: j };
}
const errText = (j) => (j.errors || []).map((e) => `${e.title || ''} ${e.detail || ''}`.trim()).join(' / ');

say('### Compte App Store Connect');
// 1. La clé fonctionne-t-elle ?
const apps = await api('/v1/apps?limit=200&fields[apps]=bundleId,name');
if (apps.status === 401) fail('Clé refusée (401) : vérifiez ASC_KEY_ID, ASC_ISSUER_ID et ASC_PRIVATE_KEY.');
if (apps.status === 403) fail(`Accès refusé (403) : la clé doit avoir le rôle « Admin ». ${errText(apps.json)}`);
if (apps.status !== 200) fail(`Réponse inattendue d'Apple (${apps.status}) : ${errText(apps.json)}`);
say(`✅ Clé API acceptée (${apps.json.data.length} app(s) sur le compte).`);

// 2. Identifiant de l'application (bundle ID).
const ids = await api(`/v1/bundleIds?filter[identifier]=${encodeURIComponent(BUNDLE_ID)}&limit=50`);
let bid = (ids.json.data || []).find((d) => d.attributes.identifier === BUNDLE_ID);
if (!bid && REGISTER_BUNDLE === '1') {
  const r = await api('/v1/bundleIds', { method: 'POST', body: JSON.stringify({ data: { type: 'bundleIds', attributes: { identifier: BUNDLE_ID, name: 'Couloir Gauche', platform: 'IOS' } } }) });
  if (r.status === 201) { bid = r.json.data; say(`✅ Identifiant ${BUNDLE_ID} enregistré chez Apple.`); }
  else fail(`Impossible d'enregistrer l'identifiant ${BUNDLE_ID} (${r.status}) : ${errText(r.json)}. S'il est déjà pris par un autre compte, choisissez-en un autre (variable IOS_BUNDLE_ID, voir le guide).`);
} else if (bid) say(`✅ Identifiant ${BUNDLE_ID} présent.`);
else fail(`Identifiant ${BUNDLE_ID} absent du compte.`);

// 3. Fiche de l'application dans App Store Connect.
const app = apps.json.data.find((a) => a.attributes.bundleId === BUNDLE_ID);
if (!app) {
  say(`⚠️ Aucune app App Store Connect n'utilise ${BUNDLE_ID}. Créez-la (guide, étape 2) puis relancez.`);
  out('app_ok', 'false');
  process.exit(REGISTER_BUNDLE === '1' ? 0 : 1);
}
say(`✅ App « ${app.attributes.name} » trouvée dans App Store Connect.`);

// 4. Builds déjà envoyés : le prochain numéro doit être plus grand.
const builds = await api(`/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=100&fields[builds]=version,uploadedDate,processingState`);
const nums = (builds.json.data || []).map((b) => parseInt(b.attributes.version, 10)).filter(Number.isFinite);
const max = nums.length ? Math.max(...nums) : 0;
say(nums.length ? `ℹ️ Plus grand numéro de build déjà envoyé : ${max}.` : 'ℹ️ Aucun build envoyé pour l’instant.');
out('app_ok', 'true');
out('min_build', String(max + 1));
