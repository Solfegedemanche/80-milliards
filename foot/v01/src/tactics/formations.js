// Systèmes tactiques, exprimés dans le repère d'équipe (u, v) — voir core/frame.js.
//
// Chaque poste (slot) possède :
//  - line : 'G' gardien, 'D' défense, 'M' milieu, 'F' attaque
//  - role : comportement (voir roles.js)
//  - def  : bloc défensif. du = décalage en profondeur par rapport à la ligne
//           défensive de l'équipe, v = position latérale de référence.
//  - att  : forme offensive quand le ballon est au rond central.
//  - side : 'L' | 'C' | 'R' (côté naturel)
//
// Ajouter un système = ajouter une entrée ici ; le moteur n'a rien d'autre à connaître.

const S = (id, line, role, side, def, att) => ({ id, line, role, side, def, att });

export const FORMATIONS = {
  '4-3-3': {
    id: '4-3-3',
    label: '4-3-3',
    slots: [
      S('GK', 'G', 'GK', 'C', { du: 0, v: 34 }, { u: 8, v: 34 }),
      S('LB', 'D', 'FB', 'L', { du: 0, v: 10 }, { u: 50, v: 5 }),
      S('LCB', 'D', 'CB', 'L', { du: 0, v: 26.5 }, { u: 33, v: 23 }),
      S('RCB', 'D', 'CB', 'R', { du: 0, v: 41.5 }, { u: 33, v: 45 }),
      S('RB', 'D', 'FB', 'R', { du: 0, v: 58 }, { u: 50, v: 63 }),
      S('DM', 'M', 'DM', 'C', { du: 8, v: 34 }, { u: 45, v: 34 }),
      S('LCM', 'M', 'CM', 'L', { du: 15, v: 23 }, { u: 60, v: 23 }),
      S('RCM', 'M', 'CM', 'R', { du: 15, v: 45 }, { u: 60, v: 45 }),
      S('LW', 'F', 'W', 'L', { du: 25, v: 11 }, { u: 77, v: 8 }),
      S('ST', 'F', 'ST', 'C', { du: 31, v: 34 }, { u: 84, v: 34 }),
      S('RW', 'F', 'W', 'R', { du: 25, v: 57 }, { u: 77, v: 60 }),
    ],
  },
  '4-4-2': {
    id: '4-4-2',
    label: '4-4-2',
    slots: [
      S('GK', 'G', 'GK', 'C', { du: 0, v: 34 }, { u: 8, v: 34 }),
      S('LB', 'D', 'FB', 'L', { du: 0, v: 10 }, { u: 47, v: 6 }),
      S('LCB', 'D', 'CB', 'L', { du: 0, v: 26.5 }, { u: 32, v: 24 }),
      S('RCB', 'D', 'CB', 'R', { du: 0, v: 41.5 }, { u: 32, v: 44 }),
      S('RB', 'D', 'FB', 'R', { du: 0, v: 58 }, { u: 47, v: 62 }),
      S('LM', 'M', 'W', 'L', { du: 14, v: 10 }, { u: 68, v: 7 }),
      S('LCM', 'M', 'CM', 'L', { du: 12, v: 27 }, { u: 54, v: 27 }),
      S('RCM', 'M', 'CM', 'R', { du: 12, v: 41 }, { u: 54, v: 41 }),
      S('RM', 'M', 'W', 'R', { du: 14, v: 58 }, { u: 68, v: 61 }),
      S('LST', 'F', 'ST', 'L', { du: 29, v: 29 }, { u: 82, v: 28 }),
      S('RST', 'F', 'ST', 'R', { du: 29, v: 39 }, { u: 80, v: 41 }),
    ],
  },
  '4-2-3-1': {
    id: '4-2-3-1',
    label: '4-2-3-1',
    slots: [
      S('GK', 'G', 'GK', 'C', { du: 0, v: 34 }, { u: 8, v: 34 }),
      S('LB', 'D', 'FB', 'L', { du: 0, v: 10 }, { u: 49, v: 5 }),
      S('LCB', 'D', 'CB', 'L', { du: 0, v: 26.5 }, { u: 33, v: 23 }),
      S('RCB', 'D', 'CB', 'R', { du: 0, v: 41.5 }, { u: 33, v: 45 }),
      S('RB', 'D', 'FB', 'R', { du: 0, v: 58 }, { u: 49, v: 63 }),
      S('LDM', 'M', 'DM', 'L', { du: 9, v: 28 }, { u: 48, v: 28 }),
      S('RDM', 'M', 'DM', 'R', { du: 9, v: 40 }, { u: 48, v: 40 }),
      S('LW', 'M', 'W', 'L', { du: 20, v: 11 }, { u: 74, v: 8 }),
      S('AM', 'M', 'AM', 'C', { du: 21, v: 34 }, { u: 70, v: 34 }),
      S('RW', 'M', 'W', 'R', { du: 20, v: 57 }, { u: 74, v: 60 }),
      S('ST', 'F', 'ST', 'C', { du: 31, v: 34 }, { u: 85, v: 34 }),
    ],
  },
};

export function getFormation(id) {
  const f = FORMATIONS[id];
  if (!f) throw new Error(`Système inconnu : ${id}`);
  return f;
}
