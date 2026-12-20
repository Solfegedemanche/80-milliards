// Repère d'équipe.
// u : distance depuis sa propre ligne de but vers le but adverse (0 → 105)
// v : position latérale depuis SA touche gauche (0 → 68), vue en attaquant.
// Le passage repère monde ↔ repère équipe est une symétrie centrale :
// la même fonction sert dans les deux sens.
import { PITCH } from './constants.js';

export function toTeam(dir, p) {
  return dir > 0 ? { x: p.x, y: p.y } : { x: PITCH.L - p.x, y: PITCH.W - p.y };
}
export const toWorld = toTeam;

export const uOf = (dir, x) => (dir > 0 ? x : PITCH.L - x);
export const vOf = (dir, y) => (dir > 0 ? y : PITCH.W - y);
export const xOf = uOf;
export const yOf = vOf;

/** Centre du but que l'équipe attaque (monde). */
export const attackGoal = (dir) => ({ x: dir > 0 ? PITCH.L : 0, y: PITCH.W / 2 });
/** Centre du but que l'équipe défend (monde). */
export const ownGoal = (dir) => ({ x: dir > 0 ? 0 : PITCH.L, y: PITCH.W / 2 });
