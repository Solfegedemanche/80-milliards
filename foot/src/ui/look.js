// Apparence des joueurs (V1.2.1) : une seule description sert au portrait
// (art.js) et à la silhouette sur le terrain (view3d.js), pour que le joueur
// reconnaisse « son » joueur partout.
//
// Les carrières existantes n'ont que { skin, hairStyle, hairColor } : les
// champs ajoutés (forme du visage, barbe, sourcils) sont déduits du nom de
// manière stable, sans modifier la sauvegarde.
import { LOOKS } from '../career/player.js';

export const FACES = [
  { id: 'ovale', label: 'Ovale' },
  { id: 'carre', label: 'Carré' },
  { id: 'long', label: 'Allongé' },
  { id: 'rond', label: 'Rond' },
  { id: 'anguleux', label: 'Anguleux' },
];
export const BEARDS = [
  { id: 'aucune', label: 'Aucune' },
  { id: 'ombre', label: 'Ombre de barbe' },
  { id: 'courte', label: 'Barbe courte' },
  { id: 'bouc', label: 'Bouc' },
];

export function hashStr(s) {
  let h = 2166136261;
  for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * Apparence complète d'un profil de carrière (ou d'un joueur généré).
 * `age` sert à l'architecture du vieillissement : stade 0 (16–19 ans),
 * 1 (20–27), 2 (28–32), 3 (33 et plus).
 */
export function resolveLook(profile = {}) {
  const look = profile.look || {};
  const seed = hashStr(`${profile.firstName || ''}${profile.lastName || ''}${profile.name || ''}${profile.id || ''}`);
  const skinI = look.skin ?? seed % LOOKS.skin.length;
  const age = profile.age ?? 16;
  return {
    skinI,
    skin: LOOKS.skin[skinI] ?? LOOKS.skin[2],
    hairStyle: look.hairStyle || LOOKS.hairStyle[(seed >>> 3) % LOOKS.hairStyle.length].id,
    hair: LOOKS.hairColor[look.hairColor ?? (seed >>> 5) % 3] ?? LOOKS.hairColor[0],
    face: look.face || FACES[(seed >>> 7) % FACES.length].id,
    beard: look.beard || (age < 18 ? 'aucune' : BEARDS[(seed >>> 9) % BEARDS.length].id),
    ageStage: age < 20 ? 0 : age < 28 ? 1 : age < 33 ? 2 : 3,
  };
}

/** Apparence stable d'un joueur du moteur (partenaire, adversaire). */
export function lookForPlayer(p) {
  const h = hashStr(p.name || p.id);
  return {
    skin: LOOKS.skin[h % LOOKS.skin.length],
    hair: LOOKS.hairColor[(h >>> 4) % LOOKS.hairColor.length],
    hairStyle: LOOKS.hairStyle[(h >>> 8) % LOOKS.hairStyle.length].id,
  };
}
