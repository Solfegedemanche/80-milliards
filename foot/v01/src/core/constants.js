// Constantes physiques et réglementaires. Toutes les distances sont en mètres,
// les temps en secondes, les vitesses en m/s.

export const PITCH = Object.freeze({
  L: 105,            // longueur
  W: 68,             // largeur
  goalW: 7.32,       // largeur du but
  goalH: 2.44,       // hauteur de la transversale
  boxL: 16.5,        // profondeur de la surface de réparation
  boxW: 40.32,       // largeur de la surface de réparation
  sixL: 5.5,
  sixW: 18.32,
  penSpot: 11,
  centerR: 9.15,
});

export const HALF_L = PITCH.L / 2;
export const HALF_W = PITCH.W / 2;
export const POST_LOW = HALF_W - PITCH.goalW / 2;
export const POST_HIGH = HALF_W + PITCH.goalW / 2;

/** Pas de simulation fixe (20 Hz). */
export const DT = 0.05;

export const PHYS = Object.freeze({
  g: 9.81,
  // Roulement : dv/dt = -(rollA + rollC * v)  (résolution analytique exacte)
  rollA: 1.0,
  rollC: 0.25,
  bounce: 0.45,          // restitution verticale au rebond
  bounceFriction: 0.62,  // conservation horizontale au rebond
  maxKick: 32,
});

export const PLAYER = Object.freeze({
  reach: 0.95,           // rayon de contrôle au pied
  gkReach: 1.35,         // rayon de prise de balle du gardien
  headMin: 1.25,
  headMax: 2.75,
  gkHandsMax: 2.95,
  chestMax: 1.75,
  tackleRange: 1.7,
  radius: 0.45,
});
