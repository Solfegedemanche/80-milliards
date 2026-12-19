// Règles : hors-jeu, sorties de balle, buts.
import { PITCH, POST_LOW, POST_HIGH } from '../core/constants.js';
import { uOf } from '../core/frame.js';

/**
 * Un joueur est-il en position de hors-jeu (Loi 11) ?
 * - dans la moitié adverse,
 * - plus près de la ligne de but adverse que le ballon,
 * - et que l'avant-dernier adversaire.
 */
export function isOffsidePosition(match, p, ball = match.ball) {
  const dir = p.team.dir;
  const u = uOf(dir, p.pos.x);
  if (u <= PITCH.L / 2) return false;
  const ballU = uOf(dir, ball.x);
  if (u <= ballU + 0.05) return false;
  const opp = p.team.opponent.active.map((o) => uOf(dir, o.pos.x)).sort((a, b) => b - a);
  const second = opp[1] ?? 0;
  return u > second + 0.05;
}

/**
 * Détecte une sortie du ballon. Retourne null ou
 * {type:'goal'|'throw'|'corner'|'goalkick', team (bénéficiaire), pos, scorerTeam}
 */
export function checkOutOfPlay(match) {
  const b = match.ball;
  if (b.owner) return null;
  const { L, W } = PITCH;
  if (b.x < 0 || b.x > L) {
    const endX = b.x < 0 ? 0 : L;
    // Équipe dont le but est de ce côté.
    const defending = match.teams.find((t) => (t.dir > 0 ? 0 : L) === endX);
    const attacking = defending.opponent;
    if (b.y > POST_LOW && b.y < POST_HIGH && b.z < PITCH.goalH) {
      return { type: 'goal', team: attacking, pos: { x: endX, y: b.y } };
    }
    const last = b.lastTouch?.team;
    if (last === defending) {
      const cy = b.y < W / 2 ? 0.3 : W - 0.3;
      return { type: 'corner', team: attacking, pos: { x: endX === 0 ? 0.3 : L - 0.3, y: cy } };
    }
    const gy = b.y < W / 2 ? W / 2 - 9.16 : W / 2 + 9.16;
    return { type: 'goalkick', team: defending, pos: { x: endX === 0 ? 5.5 : L - 5.5, y: gy } };
  }
  if (b.y < 0 || b.y > W) {
    const last = b.lastTouch?.team || match.teams[0];
    return { type: 'throw', team: last.opponent, pos: { x: Math.min(L - 0.5, Math.max(0.5, b.x)), y: b.y < 0 ? 0.2 : W - 0.2 } };
  }
  return null;
}
