// Familles de postes et repère « côté » (V1).
//
// Le moteur raisonne dans le repère d'équipe (u : distance à son propre but,
// v : distance à sa touche gauche). Les situations d'un joueur de couloir
// sont écrites une seule fois, pour le côté gauche : pour un joueur du côté
// droit, la coordonnée v est simplement retournée (v' = 68 − v). Les joueurs
// axiaux utilisent le repère brut.
import { PITCH } from '../core/constants.js';
import { vOf, toWorld } from '../core/frame.js';
import { clamp } from '../core/vec.js';

/** Familles de postes jouables. */
export const FAMILIES = {
  GK: { id: 'GK', label: 'Gardien de but', short: 'Gardien', group: 'GK' },
  CB: { id: 'CB', label: 'Défenseur central', short: 'Défenseur', group: 'DEF' },
  FB: { id: 'FB', label: 'Latéral', short: 'Latéral', group: 'DEF' },
  DM: { id: 'DM', label: 'Milieu défensif', short: 'Sentinelle', group: 'MID' },
  CM: { id: 'CM', label: 'Milieu relayeur', short: 'Relayeur', group: 'MID' },
  AM: { id: 'AM', label: 'Milieu offensif', short: 'Meneur', group: 'MID' },
  W: { id: 'W', label: 'Ailier', short: 'Ailier', group: 'ATT' },
  ST: { id: 'ST', label: 'Attaquant', short: 'Attaquant', group: 'ATT' },
};

/** Postes proposés à la création : poste → famille, formation de l'équipe, créneau. */
export const POSITIONS = {
  GK: { id: 'GK', label: 'Gardien', abbr: 'G', family: 'GK', formation: '4-3-3', slot: 'GK' },
  CB: { id: 'CB', label: 'Défenseur central', abbr: 'DC', family: 'CB', formation: '4-3-3', slot: (foot) => (foot === 'gauche' ? 'LCB' : 'RCB') },
  LB: { id: 'LB', label: 'Latéral gauche', abbr: 'DG', family: 'FB', formation: '4-3-3', slot: 'LB' },
  RB: { id: 'RB', label: 'Latéral droit', abbr: 'DD', family: 'FB', formation: '4-3-3', slot: 'RB' },
  DM: { id: 'DM', label: 'Milieu défensif', abbr: 'MDC', family: 'DM', formation: '4-3-3', slot: 'DM' },
  CM: { id: 'CM', label: 'Milieu relayeur', abbr: 'MC', family: 'CM', formation: '4-3-3', slot: (foot) => (foot === 'gauche' ? 'LCM' : 'RCM') },
  AM: { id: 'AM', label: 'Milieu offensif', abbr: 'MOC', family: 'AM', formation: '4-2-3-1', slot: 'AM' },
  LW: { id: 'LW', label: 'Ailier gauche', abbr: 'AG', family: 'W', formation: '4-3-3', slot: 'LW' },
  RW: { id: 'RW', label: 'Ailier droit', abbr: 'AD', family: 'W', formation: '4-3-3', slot: 'RW' },
  ST: { id: 'ST', label: 'Avant-centre', abbr: 'BU', family: 'ST', formation: '4-3-3', slot: 'ST' },
};

export function positionSlot(posId, foot = 'droit') {
  const pos = POSITIONS[posId];
  return typeof pos.slot === 'function' ? pos.slot(foot) : pos.slot;
}

/** Famille d'un joueur du moteur (d'après le rôle de son créneau). */
export function familyOf(p) {
  const r = p.slot.role;
  return FAMILIES[r] ? r : 'CM';
}

/** Libellé du poste d'un joueur (« latéral gauche », « ailier droit »…). */
export function roleLabel(p) {
  const fam = familyOf(p);
  const side = p.slot.side;
  if (fam === 'FB') return side === 'R' ? 'latéral droit' : 'latéral gauche';
  if (fam === 'W') return side === 'R' ? 'ailier droit' : 'ailier gauche';
  return FAMILIES[fam].label.toLowerCase();
}

/** +1 : côté gauche ou axe, −1 : côté droit. */
export const sideSign = (p) => (p.slot.side === 'R' ? -1 : 1);
/** Coordonnée v relative au côté du joueur (0 = sa touche). */
export const sv = (p, y) => (p.slot.side === 'R' ? PITCH.W - vOf(p.team.dir, y) : vOf(p.team.dir, y));
/** Point monde à partir de (u, v relatif au côté). */
export const sideWorld = (p, u, v) => toWorld(p.team.dir, { x: u, y: p.slot.side === 'R' ? PITCH.W - v : v });
/** Libellés de côté. */
export const sideWord = (p) => (p.slot.side === 'R' ? 'droite' : 'gauche');
export const otherSideWord = (p) => (p.slot.side === 'R' ? 'gauche' : 'droite');

export const clampPitch = (q) => ({ x: clamp(q.x, 0.5, PITCH.L - 0.5), y: clamp(q.y, 0.5, PITCH.W - 0.5) });
