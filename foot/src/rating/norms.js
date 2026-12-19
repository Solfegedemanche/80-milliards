// Normes des points par poste : moyenne et écart-type attendus sur 90 minutes
// simulées, pour un joueur qui joue « à l'instinct » (IA). V1.2 : mesurées par
// tools/calibrate-v12.mjs dans les conditions réelles de la carrière (joueurs
// de 16 ans créés, 60 matchs par poste, adversaires de niveaux variés).
// Une note de 6 correspond à cette performance attendue.
export const ROLE_NORMS = {
  GK: { arrets: { mean: -1.12, sd: 1.64 }, surface: { mean: 0.54, sd: 0.3 }, relance: { mean: 1.11, sd: 0.28 } },
  CB: { duels: { mean: 0.8, sd: 0.74 }, lecture: { mean: 1.44, sd: 0.59 }, relance: { mean: 1.37, sd: 0.37 } },
  DM: { recup: { mean: 4.15, sd: 1.87 }, distribution: { mean: 0.85, sd: 0.37 } },
  CM: { recup: { mean: 3.1, sd: 1.86 }, distribution: { mean: -0.17, sd: 0.3 }, projection: { mean: 0.04, sd: 0.15 } },
  AM: { creation: { mean: 0.64, sd: 0.66 }, finition: { mean: 0.76, sd: 0.35 }, pressing: { mean: 2.71, sd: 1.18 } },
  W: { percussion: { mean: 1.06, sd: 0.85 }, creation: { mean: 0.8, sd: 0.55 }, finition: { mean: 0.65, sd: 0.38 }, repli: { mean: 1.95, sd: 0.83 } },
  ST: { finition: { mean: 2.02, sd: 0.66 }, appels: { mean: 0.47, sd: 0.32 }, appui: { mean: -0.33, sd: 0.35 }, pressing: { mean: 1.87, sd: 1.1 } },
};

/** V1.2 : normes des ratios échantillonnés (placement, mouvement), mesurées par tools/calibrate-v12.mjs. */
export const RATIO_NORMS = {
  GK: { placement: { mean: 0.747, sd: 0.049 } },
  CB: { placement: { mean: 0.912, sd: 0.025 } },
  FB: { placement: { mean: 0.91, sd: 0.028 } },
  DM: { placement: { mean: 0.887, sd: 0.027 } },
  CM: { placement: { mean: 0.889, sd: 0.04 } },
  AM: { placement: { mean: 0.425, sd: 0.128 }, mouvement: { mean: 0.413, sd: 0.026 } },
  W: { placement: { mean: 0.821, sd: 0.065 }, mouvement: { mean: 0.784, sd: 0.059 } },
  ST: { placement: { mean: 0.869, sd: 0.042 }, mouvement: { mean: 0.508, sd: 0.021 } },
};
/** V1.2 : normes Défense / Ballon du latéral dans les conditions réelles (remplacent NORM si présentes). */
export const FB_NORM = { defense: { mean: 8.23, sd: 1.75 }, ballon: { mean: 0.77, sd: 0.45 } };
