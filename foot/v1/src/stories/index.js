// Histoires (V1 : architecture). Une histoire est une suite de chapitres
// scénarisés autour d'un personnage imposé. Un chapitre décrit ce qu'il lance
// (match configuré, journée, scène) et ses conditions de réussite ; seul le
// prologue de Noé Varenne est jouable en V1 (le match V0.2), le reste est
// annoncé.
export const STORIES = [
  {
    id: 'varenne',
    title: 'Noé Varenne — Huit semaines',
    pitch: 'Latéral gauche de 17 ans, Noé est lancé chez les U19 de l’Étoile de Mirevent. Il a huit semaines pour s’imposer avant que le staff ne tranche.',
    hero: { firstName: 'Noé', lastName: 'Varenne', position: 'LB', age: 17, club: 'mirevent' },
    chapters: [
      { id: 'prologue', title: 'Prologue — Premier match', available: true, kind: 'match', text: 'Le match contre Olympique Sablecourt : votre ailier direct est rapide, votre entraîneur exigeant.', config: { opponent: 'sablecourt', slot: 'LB' } },
      { id: 'semaines', title: 'Chapitre 1 — Huit semaines pour convaincre', available: false, kind: 'season', text: 'Entraînements, concurrence et matchs : à venir.' },
    ],
  },
];

export const storyById = (id) => STORIES.find((s) => s.id === id) || null;
