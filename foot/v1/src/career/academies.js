// Centres de formation fictifs (V1).
//
// Chaque centre a sa propre grille de lecture : ce qu'il regarde (weights sur
// les dimensions de l'observation), ses besoins par poste, le profil de jeu
// qu'il apprécie, son exigence. Il n'existe pas de note de recrutement
// universelle : un même joueur peut intéresser vivement un centre et laisser
// un autre indifférent.

export const DIMENSIONS = [
  { id: 'technique', label: 'Technique' },
  { id: 'tactique', label: 'Lecture du jeu' },
  { id: 'physique', label: 'Physique' },
  { id: 'mental', label: 'Mental' },
  { id: 'poste', label: 'Maîtrise du poste' },
  { id: 'potentiel', label: 'Potentiel' },
];

export const ACADEMIES = [
  {
    id: 'corvelune', name: 'Racing Corvelune', short: 'RCV', city: 'Corvelune', region: 'Littoral nord',
    colors: ['#16233f', '#e9c46a'], crest: 'shield',
    prestige: 5, training: 5, competition: 'Championnat national U17 — élite', playingTime: 0.35,
    philosophy: 'Possession et pressing haut',
    pitch: 'Possession patiente, relance au sol depuis le gardien, pressing immédiat à la perte. Le centre forme des joueurs capables de jouer dans des espaces très courts.',
    facilities: 'Six terrains, dont deux hybrides, salle vidéo, internat et lycée sur site.',
    weights: { technique: 1.4, tactique: 1.5, physique: 0.6, mental: 0.9, poste: 1.1, potentiel: 1.2 },
    needs: { GK: 0.7, CB: 0.5, FB: 0.4, DM: 0.6, CM: 0.4, AM: 0.3, W: 0.4, ST: 0.5 },
    likes: ['libero', 'relanceur', 'regulateur', 'organisateur', 'meneur', 'interieur', 'offensif'],
    bar: 68,
    recruiter: { name: 'Hélène Marchetti', role: 'Responsable du recrutement', quote: 'Ici, on joue court et on décide vite. Le talent ne suffit pas : il faut comprendre avant de recevoir.' },
  },
  {
    id: 'mirevent', name: 'Étoile de Mirevent', short: 'EDM', city: 'Mirevent', region: 'Plaine centrale',
    colors: ['#0f6b5a', '#f1f1e8'], crest: 'star',
    prestige: 4, training: 4, competition: 'Championnat national U17', playingTime: 0.5,
    philosophy: 'Jeu de couloirs et transitions',
    pitch: 'Bloc compact, latéraux très hauts, attaques rapides par les côtés. Le staff valorise les joueurs qui répètent les efforts.',
    facilities: 'Quatre terrains, pôle médical réputé, internat en ville.',
    weights: { technique: 1.0, tactique: 1.1, physique: 1.2, mental: 1.1, poste: 1.2, potentiel: 1.0 },
    needs: { GK: 0.4, CB: 0.6, FB: 0.8, DM: 0.5, CM: 0.5, AM: 0.3, W: 0.7, ST: 0.5 },
    likes: ['offensif', 'piston', 'debordement', 'travailleur', 'boxtobox', 'couvreur', 'profondeur'],
    bar: 63,
    recruiter: { name: 'Karim Dessaint', role: 'Coordinateur U17', quote: 'On veut des joueurs qui courent juste, et longtemps. Un couloir, chez nous, ça se gagne à l’effort.' },
  },
  {
    id: 'sablecourt', name: 'Olympique Sablecourt — Pôle Espoirs', short: 'OSC', city: 'Sablecourt', region: 'Côte ouest',
    colors: ['#c0392b', '#f5e6c8'], crest: 'circle',
    prestige: 4, training: 4, competition: 'Championnat national U17', playingTime: 0.45,
    philosophy: 'Intensité et jeu direct',
    pitch: 'Pressing agressif, verticalité, centres nombreux. On y apprend à gagner les duels et à finir les actions.',
    facilities: 'Trois terrains face à l’océan, salle de musculation neuve, famille d’accueil possible.',
    weights: { technique: 0.9, tactique: 0.9, physique: 1.5, mental: 1.3, poste: 1.1, potentiel: 0.9 },
    needs: { GK: 0.5, CB: 0.6, FB: 0.5, DM: 0.6, CM: 0.4, AM: 0.3, W: 0.6, ST: 0.8 },
    likes: ['stoppeur', 'recuperateur', 'boxtobox', 'pivot', 'debordement', 'surface', 'renard'],
    bar: 62,
    recruiter: { name: 'Yvon Le Garrec', role: 'Directeur du pôle', quote: 'Le football de haut niveau, c’est d’abord des duels. Montre-moi que tu ne recules pas.' },
  },
  {
    id: 'hautepierre', name: 'AS Hautepierre-des-Monts', short: 'AHM', city: 'Hautepierre', region: 'Massif est',
    colors: ['#3d4f2e', '#d8d2c0'], crest: 'mountain',
    prestige: 3, training: 3, competition: 'Championnat national U17 — poule B', playingTime: 0.6,
    philosophy: 'Rigueur défensive et bloc bas',
    pitch: 'Organisation stricte, défense de zone, contre-attaques. Les défenseurs et les gardiens y progressent vite.',
    facilities: 'Deux terrains en altitude, encadrement scolaire individualisé.',
    weights: { technique: 0.8, tactique: 1.4, physique: 1.1, mental: 1.3, poste: 1.3, potentiel: 0.8 },
    needs: { GK: 0.8, CB: 0.8, FB: 0.6, DM: 0.8, CM: 0.5, AM: 0.2, W: 0.4, ST: 0.5 },
    likes: ['ligne', 'surface', 'stoppeur', 'couvreur', 'defensif', 'sentinelle', 'recuperateur', 'travailleur', 'pivot'],
    bar: 58,
    recruiter: { name: 'Mathilde Roux', role: 'Entraîneure des U17', quote: 'Je préfère un joueur qui sait où se placer à un joueur qui sait jongler.' },
  },
  {
    id: 'portaurore', name: 'FC Port-Aurore', short: 'FPA', city: 'Port-Aurore', region: 'Estuaire sud',
    colors: ['#f08a24', '#1b2a3a'], crest: 'wave',
    prestige: 3, training: 3, competition: 'Championnat national U17 — poule C', playingTime: 0.75,
    philosophy: 'Jeunesse, prise de risque, temps de jeu',
    pitch: 'Le club lance ses jeunes très tôt. Liberté offensive, dribble encouragé, droit à l’erreur.',
    facilities: 'Deux terrains, un synthétique éclairé, internat partagé avec le lycée du port.',
    weights: { technique: 1.2, tactique: 0.8, physique: 0.9, mental: 0.9, poste: 0.9, potentiel: 1.5 },
    needs: { GK: 0.5, CB: 0.5, FB: 0.6, DM: 0.5, CM: 0.6, AM: 0.8, W: 0.8, ST: 0.6 },
    likes: ['dribbleur', 'meneur', 'second', 'interieur', 'debordement', 'projection', 'offensif', 'profondeur', 'libero'],
    bar: 56,
    recruiter: { name: 'Sami Belkacem', role: 'Recruteur', quote: 'Chez nous, à 17 ans, tu peux jouer avec la réserve. Si tu oses.' },
  },
  {
    id: 'valdeceze', name: 'Union Val-de-Cèze', short: 'UVC', city: 'Val-de-Cèze', region: 'Vallée sud',
    colors: ['#5b3c88', '#f2efe6'], crest: 'diamond',
    prestige: 2, training: 2, competition: 'Championnat régional U17 — ligue 1', playingTime: 0.9,
    philosophy: 'Formation régionale, temps de jeu garanti',
    pitch: 'Petit centre familial, un vrai temps de jeu et un suivi scolaire attentif. Tremplin vers les centres nationaux.',
    facilities: 'Un terrain d’honneur, un synthétique, hébergement en famille.',
    weights: { technique: 1, tactique: 1, physique: 1, mental: 1.1, poste: 1, potentiel: 1 },
    needs: { GK: 0.7, CB: 0.7, FB: 0.7, DM: 0.7, CM: 0.7, AM: 0.6, W: 0.7, ST: 0.7 },
    likes: [],
    bar: 42,
    recruiter: { name: 'Bernard Coste', role: 'Président de la section jeunes', quote: 'On ne te promet pas la lune. On te promet de jouer, chaque week-end.' },
  },
];

export const academyById = (id) => ACADEMIES.find((a) => a.id === id) || null;
