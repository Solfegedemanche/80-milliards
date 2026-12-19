// Normes des points par poste : moyenne et écart-type attendus sur 90 minutes
// simulées, pour un joueur qui joue « à l'instinct » (IA), mesurées par
// tools/calibrate-roles.mjs (8 graines × 3 adversaires, 2×15′ ramenés à 90′).
// Une note de 6 correspond à cette performance attendue.
export const ROLE_NORMS = {
  GK: { arrets: { mean: 1.08, sd: 1.24 }, surface: { mean: 0.28, sd: 0.34 }, relance: { mean: 1.08, sd: 0.25 } },
  CB: { duels: { mean: 0.5, sd: 0.49 }, lecture: { mean: 1.67, sd: 0.62 }, relance: { mean: 1.25, sd: 0.33 } },
  DM: { recup: { mean: 2.58, sd: 2.21 }, distribution: { mean: 0.48, sd: 0.27 } },
  CM: { recup: { mean: 2.82, sd: 1.88 }, distribution: { mean: 0, sd: 0.34 }, projection: { mean: 0.15, sd: 0.2 } },
  AM: { creation: { mean: 0.7, sd: 0.97 }, finition: { mean: 1.61, sd: 0.46 }, pressing: { mean: 5.29, sd: 3.07 } },
  W: { percussion: { mean: 0.58, sd: 0.71 }, creation: { mean: 0.78, sd: 0.55 }, finition: { mean: 0.58, sd: 0.32 }, repli: { mean: 1.13, sd: 1.56 } },
  ST: { finition: { mean: 2.08, sd: 0.77 }, appels: { mean: 0.81, sd: 0.44 }, appui: { mean: -0.32, sd: 0.42 }, pressing: { mean: 2.05, sd: 1.32 } },
};
