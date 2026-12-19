// Clubs et joueurs entièrement fictifs.
// Les attributs (1..99) sont générés de manière déterministe à partir
// d'un profil de poste, d'un niveau d'équipe et d'une graine propre au club.
import { createRng, hashSeed } from '../core/rng.js';
import { getFormation } from '../tactics/formations.js';

export const ATTRS = [
  'pace', 'accel', 'stamina', 'strength', 'passing', 'vision', 'technique', 'dribbling',
  'finishing', 'crossing', 'heading', 'tackling', 'marking', 'positioning', 'decisions',
  'composure', 'aggression', 'workRate', 'reflexes', 'handling', 'diving', 'kicking',
];

// Profils moyens par rôle (avant ajustement au niveau de l'équipe).
export const PROFILES = {
  GK: { pace: 45, accel: 50, stamina: 55, strength: 65, passing: 50, vision: 45, technique: 45, dribbling: 25, finishing: 15, crossing: 20, heading: 30, tackling: 20, marking: 20, positioning: 68, decisions: 65, composure: 65, aggression: 35, workRate: 50, reflexes: 72, handling: 70, diving: 70, kicking: 66 },
  CB: { pace: 62, accel: 58, stamina: 68, strength: 76, passing: 60, vision: 50, technique: 55, dribbling: 45, finishing: 30, crossing: 35, heading: 74, tackling: 74, marking: 74, positioning: 72, decisions: 66, composure: 64, aggression: 60, workRate: 66, reflexes: 10, handling: 10, diving: 10, kicking: 50 },
  FB: { pace: 76, accel: 74, stamina: 78, strength: 62, passing: 64, vision: 56, technique: 62, dribbling: 62, finishing: 38, crossing: 68, heading: 58, tackling: 68, marking: 66, positioning: 64, decisions: 63, composure: 60, aggression: 55, workRate: 76, reflexes: 10, handling: 10, diving: 10, kicking: 50 },
  DM: { pace: 62, accel: 62, stamina: 78, strength: 70, passing: 72, vision: 66, technique: 66, dribbling: 56, finishing: 45, crossing: 50, heading: 62, tackling: 72, marking: 70, positioning: 72, decisions: 70, composure: 68, aggression: 62, workRate: 78, reflexes: 10, handling: 10, diving: 10, kicking: 50 },
  CM: { pace: 66, accel: 66, stamina: 78, strength: 64, passing: 74, vision: 72, technique: 72, dribbling: 66, finishing: 58, crossing: 60, heading: 55, tackling: 60, marking: 58, positioning: 64, decisions: 70, composure: 68, aggression: 52, workRate: 76, reflexes: 10, handling: 10, diving: 10, kicking: 50 },
  AM: { pace: 70, accel: 72, stamina: 70, strength: 56, passing: 76, vision: 78, technique: 78, dribbling: 76, finishing: 68, crossing: 62, heading: 48, tackling: 42, marking: 40, positioning: 66, decisions: 72, composure: 72, aggression: 42, workRate: 64, reflexes: 10, handling: 10, diving: 10, kicking: 50 },
  W: { pace: 82, accel: 82, stamina: 72, strength: 54, passing: 66, vision: 64, technique: 74, dribbling: 78, finishing: 66, crossing: 72, heading: 48, tackling: 38, marking: 40, positioning: 64, decisions: 64, composure: 64, aggression: 45, workRate: 66, reflexes: 10, handling: 10, diving: 10, kicking: 50 },
  ST: { pace: 76, accel: 74, stamina: 70, strength: 72, passing: 62, vision: 60, technique: 70, dribbling: 68, finishing: 78, crossing: 48, heading: 72, tackling: 35, marking: 35, positioning: 74, decisions: 66, composure: 72, aggression: 55, workRate: 64, reflexes: 10, handling: 10, diving: 10, kicking: 50 },
};

const FIRST = ['Noé', 'Ilyes', 'Bastien', 'Malo', 'Ewen', 'Sacha', 'Timéo', 'Rayan', 'Lisandro', 'Oumar', 'Joris', 'Elias', 'Anatole', 'Yanis', 'Gaspard', 'Kenzo', 'Marius', 'Silvan', 'Adil', 'Corentin', 'Lenny', 'Thiago', 'Abel', 'Djibril', 'Matis', 'Nolan', 'Swann', 'Aurèle', 'Idriss', 'Tristan', 'Wassim', 'Côme', 'Baptiste', 'Mathéo', 'Soan', 'Ezio', 'Jules', 'Kylian', 'Amadou', 'Léandre'];
const LAST = ['Varenne', 'Duclair', 'Moraldi', 'Kerbellec', 'Sanogo', 'Péricard', 'Lestrade', 'Ambrosi', 'Vasseur', 'Ndiaye', 'Coutelier', 'Rouvray', 'Benhamza', 'Tissandier', 'Falcone', 'Guérande', 'Morvan', 'Delacroix', 'Ilunga', 'Pradel', 'Castagne', 'Ferrand', 'Okafor', 'Lemaire', 'Hautbois', 'Quillet', 'Rocheval', 'Sabatier', 'Traoré', 'Villeneuve', 'Brissac', 'Daoudi', 'Escande', 'Fournel', 'Garnier', 'Jolivet', 'Labbé', 'Marchal', 'Nicolaï', 'Orsini'];

/** Définitions des clubs. `overrides` permet d'imposer certains joueurs. */
export const CLUBS = [
  {
    id: 'mirevent', name: 'Étoile de Mirevent', short: 'EDM', city: 'Mirevent',
    colors: { primary: '#f2c14e', secondary: '#1b2a41', text: '#10141c' },
    formation: '4-3-3', level: 74, style: 'balanced',
    instructions: { pressing: 0.6, lineHeight: 0.55, width: 0.65, tempo: 0.55 },
    overrides: {
      LB: { name: 'Noé Varenne', number: 3, attrs: { pace: 80, accel: 78, stamina: 82, tackling: 70, marking: 68, positioning: 66, crossing: 70, passing: 66, decisions: 64 } },
    },
  },
  {
    id: 'sablecourt', name: 'Olympique Sablecourt', short: 'OSC', city: 'Sablecourt',
    colors: { primary: '#d64545', secondary: '#ffffff', text: '#ffffff' },
    formation: '4-4-2', level: 74, style: 'wingplay',
    instructions: { pressing: 0.45, lineHeight: 0.45, width: 0.75, tempo: 0.6 },
    overrides: {
      RM: { name: 'Kylian Rocheval', number: 7, attrs: { pace: 88, accel: 87, dribbling: 82, crossing: 78 } },
    },
  },
  {
    id: 'corvelune', name: 'Racing Corvelune', short: 'RCV', city: 'Corvelune',
    colors: { primary: '#3d7dd8', secondary: '#0b1a33', text: '#ffffff' },
    formation: '4-2-3-1', level: 75, style: 'balanced',
    instructions: { pressing: 0.7, lineHeight: 0.65, width: 0.6, tempo: 0.5 },
    overrides: {
      RW: { name: 'Thiago Ambrosi', number: 11, attrs: { pace: 84, dribbling: 80, finishing: 72 } },
    },
  },
  {
    id: 'hautepierre', name: 'AS Hautepierre-des-Monts', short: 'AHM', city: 'Hautepierre',
    colors: { primary: '#2f9e6b', secondary: '#f4f1e8', text: '#ffffff' },
    formation: '4-4-2', level: 72, style: 'lowblock',
    instructions: { pressing: 0.3, lineHeight: 0.3, width: 0.55, tempo: 0.45 },
    overrides: {
      RM: { name: 'Djibril Okafor', number: 17, attrs: { pace: 86, accel: 85, dribbling: 72 } },
    },
  },
];

export function getClub(id) {
  const c = CLUBS.find((k) => k.id === id);
  if (!c) throw new Error(`Club inconnu : ${id}`);
  return c;
}

const clamp99 = (v) => Math.max(1, Math.min(99, Math.round(v)));

/**
 * Construit l'effectif (11 titulaires) d'un club : un joueur par poste du système.
 * Déterministe : un club donne toujours le même effectif.
 */
export function buildSquad(club) {
  const rng = createRng(hashSeed(club.id));
  const formation = getFormation(club.formation);
  const usedNames = new Set();
  const usedNumbers = new Set();
  const defaultNumbers = { GK: 1, LB: 3, LCB: 4, RCB: 5, RB: 2, DM: 6, LDM: 6, RDM: 8, LCM: 8, RCM: 10, LM: 11, RM: 7, LW: 11, RW: 7, AM: 10, ST: 9, LST: 9, RST: 14 };
  const players = formation.slots.map((slot) => {
    const ov = club.overrides?.[slot.id] || {};
    const base = PROFILES[slot.role];
    const attrs = {};
    for (const k of ATTRS) {
      const delta = club.level - 72;
      attrs[k] = clamp99(base[k] + delta + rng.gauss(0, 5));
    }
    Object.assign(attrs, ov.attrs || {});
    let name = ov.name;
    while (!name || usedNames.has(name)) name = `${rng.pick(FIRST)} ${rng.pick(LAST)}`;
    usedNames.add(name);
    let number = ov.number ?? defaultNumbers[slot.id] ?? rng.int(12, 30);
    while (usedNumbers.has(number)) number = rng.int(12, 30);
    usedNumbers.add(number);
    return { name, number, slotId: slot.id, attrs, foot: ov.foot || null };
  });
  return players;
}
